// Compare's sport tabs (Max, 12-8, a screen recording of Compare: "Still some weird lag. Jumping"). Switching sport
// used to blank the list, so the page's text jumped up into its place, and left the last sport's header (its slip
// count, its books) until the new answer came. Now a sport not loaded yet says "Loading" at once and the list keeps
// its height; a sport loaded in the last 5 minutes shows its last list at once, and the new answer replaces it.
// public/best.html in Chromium, served from public/, with every /api/ call answered here 0.8 s late: no server.js, no
// network, no key. Expected final line: "ALL COMPARE SWITCH CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const now = Date.now(), starts = now + 3 * 3600e3, DELAY = 800;
let n = 0;
const row = (board, player, x) => ({ board, key: 'k' + (++n), player, team: 'NYK', label: 'A 1+ · B 1+', j: 0.2, r: 0.3, starts, at: now / 1000,
  legs: [{ id: 'L' + n + 'a', text: 'A 1+', fair: 200 }, { id: 'L' + n + 'b', text: 'B 1+', fair: 200 }],
  books: { kalshi: { x, at: now, board, key: 'k' + n } } });
const ROWS = { nba: [row('kalshinba', 'Jalen Brunson', 6), row('kalshinba', 'Josh Hart', 6.2)],
               nhl: [row('kalshinhl', 'Brayden Point', 7), row('kalshinhl', 'Jake Guentzel', 7.1), row('kalshinhl', 'Nikita Kucherov', 7.2)] };
let asked = [];

const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => setTimeout(() => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); }, DELAY);
  if (u.pathname === '/api/nba/best') {
    const sport = u.searchParams.get('sport');
    asked.push(sport);
    // each sport's header as on the phone in the recordings: NBA four books and a count of old slips, NHL three and none
    const books = sport === 'nhl' ? ['novig', 'kalshi', 'prophetx'] : ['novig', 'kalshi', 'polymarket', 'prophetx'];
    const status = books.map((book, i) => ({ book, finished: now - (i + 1) * 47 * 60000 }));
    return json({ sport, now, books, status, old: sport === 'nhl' ? 0 : 70, oldH: 3, rows: JSON.parse(JSON.stringify(ROWS[sport] || [])) });
  }
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions: [], file: [], synced: {}, at: now, now });
  if (u.pathname === '/api/nba/poly-positions') return json({ positions: [], at: now, now });
  if (u.pathname === '/api/nba/kalshi-alt') return json({ name: 'Wife', id: 'w' });   // the Wife button in the header
  if (u.pathname.startsWith('/api/')) return json({});
  const f = path.join(PUB, decodeURIComponent(u.pathname === '/' ? '/best.html' : u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(String(e)));
    await page.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
      localStorage.setItem('bestBoard', JSON.stringify({ sport: 'nba', minev: -100 })); });
    await page.goto(base + '/best.html');
    await page.waitForFunction(() => /2 slips/.test(document.getElementById('status').textContent), null, { timeout: 10000 });
    const status = () => page.$eval('#status', e => e.textContent);
    const rows = () => page.$eval('#rows', e => e.textContent);
    const h0 = await page.$eval('#rows', e => e.offsetHeight);
    ok(/Brunson/.test(await rows()), 'NBA opens with its slips');

    // a sport not loaded yet: "Loading" at once, not NBA's header; the list holds its height
    await page.click('#sport button[data-sport="nhl"]');
    await page.waitForTimeout(100);
    const s1 = await status(), r1 = await rows(), h1 = await page.$eval('#rows', e => e.offsetHeight);
    ok(/Loading NHL/.test(s1) && !/2 slips/.test(s1), `NHL tapped: the header says it is loading, not NBA's count ("${s1}")`);
    ok(/Loading/.test(r1) && !/Brunson/.test(r1), 'and the list too, with no NBA slip left in it');
    ok(h1 >= h0 - 1, `the list keeps its height while it loads (${h1}px, was ${h0}px): the text under it doesn't jump`);
    await page.waitForFunction(() => /3 slips/.test(document.getElementById('status').textContent), null, { timeout: 5000 });
    ok(/Kucherov/.test(await rows()), 'then NHL\'s slips, 3 in its header');
    const hmin = await page.$eval('#rows', e => e.style.minHeight);
    ok(hmin === '', `the held height is let go once the answer is in ("${hmin}")`);

    // a sport loaded a moment ago: its last list at once, then the new answer
    asked = [];
    await page.click('#sport button[data-sport="nba"]');
    await page.waitForTimeout(100);
    const s2 = await status(), r2 = await rows();
    ok(/2 slips/.test(s2) && /Brunson/.test(r2) && !/Kucherov/.test(r2), `NBA tapped again: its list and header at once ("${s2}")`);
    ok(asked.includes('nba'), 'and a new answer is asked for all the same');
    await page.waitForTimeout(DELAY + 400);
    ok(/Brunson/.test(await rows()) && /2 slips/.test(await status()), 'the new answer replaces it');

    // quick taps: the last tab tapped is the one shown
    await page.click('#sport button[data-sport="nhl"]');
    await page.click('#sport button[data-sport="nba"]');
    await page.click('#sport button[data-sport="nhl"]');
    await page.waitForTimeout(DELAY * 2 + 400);
    const on = await page.$eval('#sport button.on', e => e.dataset.sport);
    ok(on === 'nhl' && /Kucherov/.test(await rows()) && /3 slips/.test(await status()), `three quick taps: NHL's tab, list and header (${on})`);

    // On a phone (Max, 12-8, a second recording: "Still jumps. Really bugs me"): the sport tabs and the list don't
    // move on a switch, whatever each sport's header holds, loaded or still loading. NHL's header was a line shorter
    // (the Wife button fit beside it), and NBA's two menus pushed the buttons down a row.
    const ph = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await ph.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
      localStorage.setItem('bestBoard', JSON.stringify({ sport: 'nba', minev: -100 })); });
    ph.on('pageerror', e => errs.push(String(e)));
    await ph.goto(base + '/best.html');
    await ph.waitForFunction(() => /2 slips/.test(document.getElementById('status').textContent) && document.getElementById('kaltBtn'), null, { timeout: 10000 });
    const at = () => ph.evaluate(() => ['#sport', '#search', '#build', '#side', '#fetch', '#rescan', '#clearall', '#foldall', '#hidebets', '#minevl', '#rows'].map(q => document.querySelector(q).getBoundingClientRect()).map(r => [r.left, r.top, r.width].map(Math.round).join('/')).join(','));
    const a0 = await at(), seen = [];
    for (const sp of ['nfl', 'nhl', 'cbb', 'nba', 'nhl', 'nfl']) {
      await ph.click(`#sport button[data-sport="${sp}"]`);
      seen.push(sp + ' at once ' + await at());
      await ph.waitForTimeout(DELAY + 400);
      seen.push(sp + ' loaded ' + await at());
    }
    ok(seen.every(x => x.endsWith(' ' + a0)), `phone: tabs, search box, menus, every button and the list stay put (${a0}) on every switch (${seen.filter(x => !x.endsWith(' ' + a0)).join('; ') || 'all'})`);
    ok(await ph.$eval('#status', e => e.querySelectorAll('.ln').length === 2), 'phone: the header is the books, then the count');
    ok(!errs.length, `no page error (${errs.join(' | ')})`);
  } catch (e) {
    fails++; console.log('FAIL ' + e.stack);
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(fails ? `${fails} COMPARE SWITCH CHECK(S) FAILED` : 'ALL COMPARE SWITCH CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
