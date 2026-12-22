// A name search shows that game's or player's slips under Min EV on the All tab too (Max, 12-12: "Search should always
// show that game/player, even if less than max EV", a screenshot of the Novig All tab: "PSG" at Min EV 4, "No combo for
// that name."). The All tab is sent only rows at Min EV; with a search it sends q and the server adds the name's rows
// under it (server.js nvNameHit). Part 1: nvNameHit, lifted out of server.js. Part 2: public/nba_scan.html's All tab in
// Chromium against a stand-in server that answers q the same way. No server.js run, no network, no key.
// Expected final line: "ALL SEARCH BELOW CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), vm = require('vm');
const { chromium } = require('playwright');

const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

// 1. nvNameHit
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const a = src.indexOf("const NV_TEAMS = require('./public/utils/teamnames.js');"), b = src.indexOf("app.get('/api/nba/novig-scan'", a);
ok(a > 0 && b > a, 'nvNameHit found in server.js');
const ctx = { require: m => require(m.startsWith('./') ? path.join(__dirname, '..', m) : m), nvGameName: () => '', nvServeGame: (lg, r) => r.game || '', Object, Set, Map, String, Array, Math };
vm.createContext(ctx);
vm.runInContext(src.slice(a, b) + '\nthis.nvNameHit = nvNameHit; this.nvGameRows = nvGameRows;', ctx);
const hit = (r, q) => ctx.nvNameHit('nba', r, q);
ok(hit({ player: 'Paris FC v PSG', label: 'PSG win · Over 2.5' }, 'psg'), 'a soccer game by its team');
ok(hit({ player: 'Jayson Tatum', team: 'BOS', label: '25+ PTS · 3+ 3PM' }, 'celtics'), 'a player by his team in full');
ok(hit({ player: 'Kevin Fiala', team: 'LAK', label: '1+ PTS' }, 'los angeles'), 'by the city');
ok(hit({ player: 'Jayson Tatum', team: 'BOS', label: '25+ PTS' }, 'tatum bos'), 'every word');
ok(!hit({ player: 'Jayson Tatum', team: 'BOS', label: '25+ PTS' }, 'tatum knicks'), 'not where a word is missing');
{ // the whole game (12-12: "Always show game"): Young finds his game, Kelce through it; not another game at the same time
  const t = Date.now() + 3600e3, L = [{ league: 'nfl', r: { player: 'Bryce Young', team: 'CAR', game: 'CAR @ KC', starts: t } },
    { league: 'nfl', r: { player: 'Travis Kelce', team: 'KC', game: 'CAR @ KC', starts: t } },
    { league: 'nfl', r: { player: 'CAR @ KC', team: 'NFL', starts: t } },
    { league: 'nfl', r: { player: 'Baker Mayfield', team: 'TB', game: 'TB @ NO', starts: t } }];
  const g = ctx.nvGameRows(L, 'young');
  ok(g.size === 3 && !g.has(L[3].r), 'nvGameRows: Young\'s game, three rows, not Mayfield\'s');
}

// 2. The All tab
const now = Date.now(), starts = now + 3 * 3600e3;
let n = 0;
const row = (board, player, team, ev) => ({ board, book: 'novig', key: 'k' + (++n), id: player.replace(/[^A-Za-z]/g, '').toLowerCase(), player, team,
  label: player + ' leg ' + n + ' · leg two', tier: 1, kind: 'game',
  legs: [{ id: 'L' + n + 'a', text: 'leg ' + n, p: 0.45, fair: 122 }, { id: 'L' + n + 'b', text: 'leg two', p: 0.4, fair: 150 }],
  ev, qk: ev > 0 ? 0.3 : 0, slip_x: 4, j: (1 + ev) / 4, r: 0.3, starts, at: now / 1000 });
const ROWS = [row('soccer', 'Paris FC v PSG', 'SOCCER', 0.01), row('soccer', 'Paris FC v PSG', 'SOCCER', -0.03), row('nba', 'Jayson Tatum', 'BOS', 0.08)];
const asked = [];
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/novig-scan') {
    const lg = u.searchParams.get('league'), min = parseFloat(u.searchParams.get('min')) / 100, q = (u.searchParams.get('q') || '').toLowerCase();
    asked.push(lg + '|' + (u.searchParams.get('q') || ''));
    if (lg === 'nfl') return json({ now, league: 'nfl', wide: false, scanning: false, busy: null, started: now - 60e3, finished: now - 30e3, stopped: 0, total: 2, done: 2, out: 0, events: [], why: {}, oldH: 1,
      rows: [Object.assign(row('nfl', 'Bryce Young', 'CAR', 0.11), { game: 'CAR @ KC' }), Object.assign(row('nfl', 'Travis Kelce', 'KC', 0.06), { key: 'old1', game: 'CAR @ KC', at: now / 1000 - 7200 })] });
    if (lg !== 'all') return json({ now, league: lg, wide: false, rows: [], boards: [], events: [], why: {} });
    const rows = ROWS.filter(r => r.ev >= min || (q && hit(r, q)));
    return json({ now, league: 'all', wide: false, scanning: false, busy: null, rows, out: 0, oldH: 1,
      boards: [{ league: 'soccer', scanning: false, started: now - 60e3, finished: now - 30e3, total: 2, done: 2, priced: 2 },
               { league: 'nba', scanning: false, started: now - 60e3, finished: now - 30e3, total: 1, done: 1, priced: 1 }] });
  }
  if (u.pathname.startsWith('/api/')) return json({});
  const f = path.join(PUB, decodeURIComponent(u.pathname === '/' ? '/nba_scan.html' : u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 1400 } });
    await page.addInitScript(() => { localStorage.setItem('cardsOpen', 'all'); localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaNovigScan', JSON.stringify({ league: 'all', minev: 4 })); });
    const errs = [];
    page.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 600)));
    await page.goto(base + '/nba_scan.html');
    await page.waitForSelector('.pc', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1000);
    ok(!errs.length, 'no page error ' + errs.join(' '));
    const keys = () => page.$$eval('[data-k]', els => [...new Set(els.map(e => e.dataset.k))].sort());
    const k0 = await keys();
    ok(k0.some(k => /k3$/.test(k)) && !k0.some(k => /k1$|k2$/.test(k)), 'no search, Min EV 4: Tatum alone: ' + JSON.stringify(k0));
    await page.fill('#search', 'PSG');
    await page.waitForTimeout(1500);
    ok(asked.some(a => a === 'all|PSG'), 'the search is sent with the All tab\'s ask: ' + JSON.stringify(asked.slice(-3)));
    const text = await page.$eval('#rows', e => e.innerText);
    ok(!/No combo for that name/.test(text), 'not "No combo for that name."');
    const k1 = await keys();
    ok(k1.some(k => /k1$/.test(k)) && k1.some(k => /k2$/.test(k)) && !k1.some(k => /k3$/.test(k)), 'PSG\'s +1% and −3% slips shown, under Min EV 4: ' + JSON.stringify(k1));
    await page.close();

    // 3. The NFL tab: a player's card says his game in full; a slip priced over an hour ago only while searching
    const p3 = await browser.newPage({ viewport: { width: 900, height: 1400 } });
    await p3.addInitScript(() => { localStorage.setItem('cardsOpen', 'all'); localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaNovigScan', JSON.stringify({ league: 'nfl', minev: 3 })); });
    p3.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 600)));
    await p3.goto(base + '/nba_scan.html');
    await p3.waitForSelector('.pc', { timeout: 15000 }).catch(() => {});
    await p3.waitForTimeout(1000);
    const who = await p3.$$eval('.pc .pwho', els => els.map(e => e.innerText.replace(/\s+/g, ' ')));
    ok(who.some(w => /Bryce Young/.test(w) && /CAR @ KC/.test(w)), 'Young\'s card: "CAR @ KC" (codes beside the logos since 12-16): ' + JSON.stringify(who));
    const has = async k => (await p3.$$eval('[data-k]', els => els.map(e => e.dataset.k))).some(x => x.endsWith('|' + k));
    const cbb = await p3.evaluate(() => gameLine({ game: 'LSU @ FLA', player: 'Jane Doe', team: 'FLA', team_names: { FLA: 'Florida' }, board: 'cbb' }, 'cbb'));
    ok(cbb === 'LSU @ Florida', 'college by its school: ' + cbb);
    ok(await p3.evaluate(() => gameLine({ player: 'Jane Doe', team: 'NYK' }, 'nba')) === 'NYK', 'no game known: his team, as before');
    ok(!(await has('old1')), 'no search: the 2-hour-old Kelce slip is hidden');
    await p3.fill('#search', 'Young');
    await p3.waitForTimeout(800);
    ok(await has('old1'), 'searching Young: his game, the 2-hour-old Kelce slip too');
    // 4. A name left in the box (Max, 12-15: "Morehead" from CBB on the NHL tab, "No combo for that name", while the
    // tab had 14 plays; "Clear out search when you switch tabs"): the empty list names it and clears it; no tab switch
    // takes the name along.
    await p3.fill('#search', 'Morehead');
    await p3.waitForTimeout(800);
    const empty = await p3.$eval('#rows', e => e.innerText);
    ok(/No combo for “Morehead” on this tab/.test(empty) && /Clear the name/.test(empty), 'the empty list names the search: ' + JSON.stringify(empty));
    await p3.click('#rows .qclear');
    await p3.waitForTimeout(500);
    ok(await p3.$eval('#search', e => e.value) === '' && (await p3.$$('.pc')).length > 0, 'Clear the name: the box empty, the plays back');
    await p3.fill('#search', 'Young');
    await p3.waitForTimeout(400);
    await p3.evaluate(() => document.querySelector('#league button[data-league="nhl"]').click());
    await p3.waitForTimeout(400);
    ok(await p3.$eval('#search', e => e.value) === '', 'NFL to NHL: the name is not carried');
    await p3.evaluate(() => document.querySelector('#league button[data-league="all"]').click());
    await p3.waitForTimeout(400);
    await p3.fill('#search', 'Young');
    await p3.waitForTimeout(400);
    await p3.evaluate(() => document.querySelector('#league button[data-league="nfl"]').click());
    await p3.waitForTimeout(400);
    ok(await p3.$eval('#search', e => e.value) === '', 'All to NFL: the name is not carried either');
    ok(!errs.length, 'no page error ' + errs.join(' '));
    await p3.close();
  } finally { await browser.close(); srv.close(); }
  console.log(fails ? `${fails} SEARCH BELOW CHECK(S) FAILED` : 'ALL SEARCH BELOW CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
