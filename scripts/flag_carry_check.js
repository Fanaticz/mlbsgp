// An "I bet" flag is the slip's, not a book's (Max, 12-8: "\"I bet this\" flag not carrying over to compare"; "I don't
// care what book I bet it on. Tag it as both"): a slip flagged on the Novig tab shows on Compare's row for the same legs
// and on the ProphetX tab's row of them (the green bar and tint, "In: ✓ flagged · $ from Pikkit", the button "I bet ✓");
// "I bet ✓" pressed on Compare takes it off everywhere. And the reverse: a flag made on Compare shows on both tabs.
// Both pages read flags with utils/fmt.js flagsOn (slipSig: the player and each leg's stat, line and side).
// public/nba_scan.html and public/best.html in Chromium, served from public/, every /api/ call answered here: no
// server.js, no network, no key. And the two pages agree on which slips there are (Max, 12-8: "One app. One rule"):
// a slip swiped away on a tab is hidden on Compare and on the other book's tab, Compare's Unhide brings it back; the
// tabs drop a slip at Compare's age limit (the server's oldH), and say how many, in Compare's words.
// Expected final line: "ALL FLAG CARRY CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const now = Date.now(), starts = now + 3 * 3600e3;
const legs = [{ id: 'P', stat: 'pts', line: 13.5, side: 'over', text: '14+ PTS', p: 0.5, fair: 100 }, { id: 'R', stat: 'reb', line: 3.5, side: 'over', text: '4+ REB', p: 0.5, fair: 100 }];
// the Novig tab's row (board nba, key nv1), and Compare's row of the same legs, with each book's board and key
const TAB = { book: 'novig', key: 'nv1', id: 'aaronwiggins', player: 'Aaron Wiggins', team: 'OKC', label: '14+ PTS · 4+ REB',
  tier: 1, kind: 'player', legs, ev: 0.12, qk: 0.4, slip_x: 4.6, j: 1.12 / 4.6, r: 0.3, fair: 311, starts, at: now / 1000 };
// the same slip on ProphetX's board, its legs its own way round
const PXR = Object.assign({}, TAB, { book: 'prophetx', key: 'px1', legs: [legs[1], legs[0]].map(L => Object.assign({}, L, { id: 'PX' + L.id })), slip_x: 4.4 });
// two more Novig rows: one priced 2 hours ago (kept, dimmed), one 4 hours ago (past the 3-hour limit: hidden, counted)
const OLD2 = Object.assign({}, TAB, { key: 'nv2', player: 'Jalen Williams', id: 'jalenwilliams', at: now / 1000 - 7200 });
const OLD4 = Object.assign({}, TAB, { key: 'nv3', player: 'Cason Wallace', id: 'casonwallace', at: now / 1000 - 4 * 3600 });
const BEST = { board: 'nba', key: 'nv1', player: 'Aaron Wiggins', team: 'OKC', label: '14+ PTS · 4+ REB', j: 1.12 / 4.6, r: 0.3, fair: 311, starts,
  at: now / 1000, build: 'player', legs, books: { novig: { x: 4.6, at: now, board: 'nba', key: 'nv1' }, kalshi: { x: 4.0, at: now, board: 'kalshinbaall', key: 'kk1' } } };
const DELS = [];
let SYNC = {};   // the dollars Pikkit's sync gave a note (kalshi-positions' `synced`), by its id
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/bet-ledger' && req.method === 'POST') {
    let b = ''; req.on('data', d => b += d); req.on('end', () => { try { const j = JSON.parse(b); if (j.del) DELS.push(j.del); } catch (_) {} json({ ok: true }); });
    return;
  }
  if (u.pathname === '/api/nba/novig-scan') return json({ now, league: u.searchParams.get('league'), wide: false, scanning: false, busy: null,
    started: now - 60e3, finished: now - 30e3, stopped: 0, total: 1, done: 1, rows: u.searchParams.get('league') === 'nba' ? [TAB, OLD2, OLD4] : u.searchParams.get('league') === 'pxnba' ? [PXR] : [], out: 0, events: [], why: {}, oldH: 3 });
  if (u.pathname === '/api/nba/best') return json({ sport: u.searchParams.get('sport'), now, books: ['novig', 'kalshi', 'polymarket', 'prophetx'], status: [],
    rows: u.searchParams.get('sport') === 'nba' ? [BEST] : [] });
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions: [], file: [], synced: SYNC, at: now, now });
  if (u.pathname === '/api/nba/poly-positions') return json({ positions: [], at: now, now });
  if (u.pathname.startsWith('/api/')) return json({});
  const f = path.join(PUB, decodeURIComponent(u.pathname === '/' ? '/best.html' : u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const errs = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(() => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
      localStorage.setItem('cardsOpen', 'all'); localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k'); localStorage.setItem('nvFlagged1', '1');
      localStorage.setItem('nbaNovigScan', JSON.stringify({ league: 'nba', minev: 0 })); localStorage.setItem('nbaPxScan', JSON.stringify({ league: 'pxnba', minev: 0 })); localStorage.setItem('bestBoard', JSON.stringify({ sport: 'nba', minev: 0 })); });
    const flags = p => p.evaluate(() => JSON.parse(localStorage.getItem('nbaScanMyBets') || '[]').filter(b => b.flag));
    // the Novig tab, its slip opened (its own page on a phone since 12-10: #sheet)
    const tab = async q => {
      const p = await ctx.newPage(); p.on('pageerror', e => errs.push('tab: ' + String(e).slice(0, 300)));
      await p.goto(base + '/nba_scan.html' + (q || ''));
      await p.waitForSelector('#status .ln', { timeout: 15000 }); await p.waitForTimeout(300);
      if (!(await p.$('.row.slip'))) return p;   // (none: a slip swiped away)
      if (!(await p.$('#sheet [data-nadd]'))) { await p.click('.row.slip .slab'); await p.waitForSelector('#sheet [data-nadd]', { timeout: 5000 }); }
      return p;
    };
    const tabState = p => p.$eval('.row.slip', e => ({ has: e.classList.contains('has'), mine: ((e.querySelector('.mine') || {}).textContent || '').trim(),
      btn: ((document.querySelector('#sheet [data-nadd]') || {}).textContent || '').trim() }));
    const cmp = async () => {
      const p = await ctx.newPage(); p.on('pageerror', e => errs.push('compare: ' + String(e).slice(0, 300)));
      await p.goto(base + '/best.html');
      await p.waitForSelector('.slip[data-k]', { timeout: 15000 });
      if (!(await p.$('#sheet [data-note]'))) { await p.click('.slip[data-k] .slab'); await p.waitForSelector('#sheet [data-note]', { timeout: 5000 }); }
      return p;
    };
    const cmpState = p => p.$eval('.slip[data-k]', e => ({ has: e.classList.contains('has'), mine: ((e.querySelector('.mine') || {}).textContent || '').trim(),
      btn: ((document.querySelector('#sheet [data-note]') || {}).textContent || '').trim() }));

    // the card's header: a small green check in place of "No bets" while Pikkit's dollars are not in (Max, 12-15)
    const chip = p => p.$$eval('.mrow.mflag .mck', els => els.map(e => e.textContent.trim()).join('|'));
    const noBets = p => p.$$eval('.mrow.mnone .mno', els => els.length);

    // 1. flagged on the Novig tab
    let t = await tab();
    await t.click('#sheet [data-nadd]'); await t.waitForTimeout(400);
    let fl = await flags(t), s = await tabState(t);
    ok(fl.length === 1 && fl[0].key === 'nv1' && fl[0].board === 'nba', 'the tab keeps one flag on nba/nv1: ' + JSON.stringify(fl.map(b => [b.board, b.key])));
    ok(s.has && s.btn === 'I bet ✓' && s.mine === 'In: ✓ flagged · $ from Pikkit', 'the tab shows it: ' + JSON.stringify(s));
    await t.close();
    t = await tab();
    ok(await chip(t) === '✓', 'the tab\'s card shows the green check: ' + await chip(t));
    await t.close();

    // 2. Compare's row of the same legs shows it, as the tab does
    let c = await cmp();
    s = await cmpState(c);
    ok(s.has, 'Compare: the green bar and tint (.has)');
    ok(s.mine === 'In: ✓ flagged · $ from Pikkit', 'Compare: the In line, no book named: ' + s.mine);
    ok(s.btn === 'I bet ✓', 'Compare: the button reads "I bet ✓": ' + s.btn);
    ok(await chip(c) === '✓', 'Compare\'s card shows the green check: ' + await chip(c));
    // and on the ProphetX tab's row of the same legs
    let x = await tab('?px=1'); s = await tabState(x);
    ok(s.has && s.btn === 'I bet ✓' && s.mine === 'In: ✓ flagged · $ from Pikkit', 'the ProphetX tab shows the Novig tab\'s flag: ' + JSON.stringify(s));
    ok(await chip(x) === '✓', 'the ProphetX tab\'s card shows the green check: ' + await chip(x));
    await x.close();
    await c.screenshot({ path: process.env.FLAG_SHOT || path.join(require('os').tmpdir(), 'flag_compare_phone.png') }).catch(() => {});

    // 3. taken off on Compare: gone from the device's list, the ledger told, the row plain
    const id = fl[0].id;
    await c.click('#sheet [data-note]'); await c.waitForTimeout(400);
    fl = await flags(c); s = await cmpState(c);
    ok(!fl.length, 'Compare: the flag is gone from the list');
    ok(DELS.includes(String(id)), 'Compare: the ledger is asked to drop it: ' + JSON.stringify(DELS));
    ok(!s.has && !s.mine && s.btn === 'I bet', 'Compare: the row is plain again: ' + JSON.stringify(s));

    // 4. and the tab shows it gone
    t = await tab(); s = await tabState(t);
    ok(!s.has && !s.mine && s.btn === 'I bet', 'the tab: no flag after Compare took it off: ' + JSON.stringify(s));
    ok(await chip(t) === '' && await noBets(t) > 0, 'the tab\'s card says "No bets" again');
    await t.close();
    x = await tab('?px=1'); s = await tabState(x);
    ok(!s.has && s.btn === 'I bet', 'the ProphetX tab: none either: ' + JSON.stringify(s));
    await x.close();

    // 5. the reverse: flagged on Compare, shown on the tab, taken off on the tab
    await c.click('#sheet [data-note]'); await c.waitForTimeout(400);
    fl = await flags(c);
    ok(fl.length === 1 && fl[0].key === 'nv1' && fl[0].board === 'nba', 'Compare flags the best book\'s row (Novig nba/nv1): ' + JSON.stringify(fl.map(b => [b.board, b.key])));
    await c.close();
    // 5b. Pikkit's sync gives the flag its dollars: the button stays "I bet ✓" on Compare and both tabs (Max, 12-15:
    // "Says not kept but pretty sure I hit I bet when I bet it earlier": Compare's went back to plain "I bet")
    SYNC = { [fl[0].id]: { stake: 250, x: 2.61, book: 'novig' } };
    c = await cmp(); await c.waitForFunction(() => /\$250/.test((document.querySelector('.slip[data-k] .mine') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});
    s = await cmpState(c);
    ok(s.btn === 'I bet ✓' && /\$250/.test(s.mine), 'Compare: a flag with Pikkit\'s dollars still reads "I bet ✓": ' + JSON.stringify(s));
    await c.close();
    x = await tab('?px=1'); s = await tabState(x);
    ok(s.btn === 'I bet ✓', 'the ProphetX tab: the same: ' + JSON.stringify(s));
    await x.close();
    SYNC = {};
    // (the page starts from the last account read this device kept, the $250, until its own read comes in: Max, 12-15,
    // "Takes a second to load". Waited for here.)
    t = await tab(); await t.waitForFunction(() => !/\$250/.test((document.querySelector('.row.slip .mine') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});
    s = await tabState(t);
    ok(s.has && s.btn === 'I bet ✓' && s.mine === 'In: ✓ flagged · $ from Pikkit', 'the tab shows Compare\'s flag: ' + JSON.stringify(s));
    await t.click('#sheet [data-nadd]'); await t.waitForTimeout(400);
    ok(!(await flags(t)).length, 'the tab takes it off');
    await t.close();
    // flagged on the ProphetX tab: green on the Novig tab too
    x = await tab('?px=1'); await x.click('#sheet [data-nadd]'); await x.waitForTimeout(400); await x.close();
    t = await tab(); s = await tabState(t);
    ok(s.has && s.btn === 'I bet ✓', 'flagged on ProphetX\'s tab, the Novig tab shows it: ' + JSON.stringify(s));
    await t.click('#sheet [data-nadd]'); await t.waitForTimeout(400);
    ok(!(await flags(t)).length, 'the Novig tab takes the ProphetX tab\'s flag off');
    await t.close();
    c = await cmp(); s = await cmpState(c);
    ok(!s.has && s.btn === 'I bet', 'Compare: plain again: ' + JSON.stringify(s));
    await c.close();

    // 6. Compare's age limit on the tab: the 2-hour-old row is on the board (its age in amber; the tab has no
    // 30-minute divider since the redesign, Max: "Remove the 'Priced over 30 minutes ago' divider line"),
    // the 4-hour-old one is not, and the status line counts it as Compare's does
    t = await tab();
    const seen = await t.$$eval('.row.slip', els => els.map(e => e.textContent));
    ok(seen.some(x => /2h ago/.test(x)) && !seen.some(x => /4h ago/.test(x)), 'the tab keeps the 2-hour-old row, drops the 4-hour-old one');
    ok(await t.$eval('#status', e => /1 hidden \(3h\+ old\)/.test(e.textContent)), 'the tab says "1 hidden (3h+ old)"');
    ok(await t.$('.oldcut') === null && await t.$$eval('.row.slip', els => els.some(e => /2h ago/.test(e.textContent) && !!e.querySelector('.csub .stale'))),
      'no 30-minute divider on the tab; the 2-hour-old row\'s age is amber');
    // 7. swiped away on the Novig tab (as the swipe does: hideSlip): gone from Compare and from the ProphetX tab
    await t.evaluate(() => { hideSlip(HIDDEN, S.rows.find(r => r.key === 'nv1')); render(); });
    ok(!(await t.$('.row.slip[data-k="nv1"]')), 'swiped away on the Novig tab');
    await t.close();
    c = await cmp().catch(() => null);
    if (!c) { c = await ctx.newPage(); await c.goto(base + '/best.html'); await c.waitForTimeout(1500); }
    ok(!(await c.$('.slip[data-k]')), 'Compare hides the slip swiped away on the tab');
    ok(await c.$('#unhide') !== null && /Unhide 1/.test(await c.$eval('#unhide', e => e.textContent)), 'Compare offers "Unhide 1"');
    x = await tab('?px=1');
    ok(!(await x.$('.row.slip')), 'the ProphetX tab hides the same slip');
    await x.close();
    await c.click('#unhide'); await c.waitForSelector('.slip[data-k]', { timeout: 5000 }).catch(() => {});
    ok(!!(await c.$('.slip[data-k]')), 'Compare\'s Unhide brings it back');
    await c.close();
    x = await tab('?px=1');
    ok(!!(await x.$('.row.slip')), 'and on the ProphetX tab');
    await x.close();
    ok(!errs.length, 'no page error ' + errs.join(' | '));
  } catch (e) { fails++; console.log('FAIL ' + (e.stack || e)); }
  await browser.close(); srv.close();
  console.log(fails ? `${fails} FAILED` : 'ALL FLAG CARRY CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
