// A Rescan pressed again while it runs is off (Max, 12-21: "when i hit rescan, and then hit it again, turn the rescan
// off"). 1: the server's queue (server.js nvRescan*, POST /api/nba/rescan), its own lines run here with a stand-in for
// nvBooksFetch. 2: Compare (best.html rsStop) and the Novig tab (nba_scan.html letGo) in Chromium on that queue and a
// slow ↻, every /api/ call answered here: no server.js, no network, no key.
// Expected final line: "ALL RESCAN STOP CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), vm = require('vm');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..'), PUB = path.join(ROOT, 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const wait = ms => new Promise(r => setTimeout(r, ms));

// the server's own lines
const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const a = src.indexOf('let NV_RESCAN = null;'), z = src.indexOf("\n});\n", src.indexOf("app.post('/api/nba/rescan'")) + 5;
let route = null, group = 0;
const asked = [], ctx = { console: { log() {} }, setTimeout, Date, process: { env: {} }, NV_BFETCH: null, NV_LEAGUES: ['kalshinba'],
  KA: { owner: { id: 'max' }, count: () => group, nameOf: x => x }, nvBetsAuth: () => true, nvDeny() {},
  nvCheck: req => ({ ok: true, acct: req.acct || { id: 'max', owner: true } }),
  app: { post: (p, f) => { route = f; } } };
vm.createContext(ctx);
ctx.nvBooksFetch = (league, wide, key, reply) => { ctx.NV_BFETCH = key; asked.push(key); ctx.answer = () => { ctx.NV_BFETCH = null; ctx.answer = null; reply(200, {}); }; };
vm.runInContext(src.slice(a, z), ctx);
const post = (body, acct) => { let out, code = 200; route({ body, acct }, { status(c) { code = c; return this; }, json(o) { out = o; } }); return Object.assign({ code }, JSON.parse(JSON.stringify(out))); };
const it = (...ks) => ks.map(k => ({ league: 'nba', key: k, who: k }));
const state = () => vm.runInContext('nvRescanState()', ctx);

async function server() {
  let r = post({ items: it('a', 'b', 'c'), label: 'A', card: 'A' }).rescan;
  ok(r.cur === 'nba|a' && r.cards.A === 3 && r.queued.length === 2, 'server: three slips queued, the first being fetched');
  post({ items: it('x', 'y'), label: 'X', card: 'X' });
  r = post({ stop: true, items: it('a', 'b'), card: 'A' }).rescan;   // (c, not on the card any more, goes by the card's name)
  ok(!r.done && !r.cur && !r.cards.A && r.queued.join() === 'nba|x,nba|y', "one card stopped: its slips are out, the other card's go on: " + JSON.stringify(r));
  ctx.answer(); await wait(500);
  ok(asked.join() === 'a,x', 'the other card is next: ' + asked);
  r = post({ stop: true }).rescan;
  ok(r.done && r.stopped && !r.cur && !r.queued.length, 'Stop rescan: over at once, with a slip still being fetched');
  r = post({ items: it('q', 'w'), label: 'Q', card: 'Q' }).rescan;
  ok(!r.done && r.queued.join() === 'nba|q,nba|w', 'pressed again before that slip answers: a new run waits for it');
  ctx.answer(); await wait(2400);
  ok(asked.join() === 'a,x,q', 'the stopped run goes no further, the new one starts: ' + asked);
  ctx.answer(); await wait(500);
  ok(asked.join() === 'a,x,q,w', 'one slip at a time, each once: ' + asked);
  post({ stop: true, items: it('w'), card: 'Q' }); ctx.answer(); await wait(500);
  ok(state().done && asked.length === 4, "a card's last slip stopped: the run is over");
  post({ items: it('g', 'h'), label: 'G', card: 'G' });
  post({ stop: true, items: it('g') }); r = post({ items: it('g'), label: 'g' }).rescan;
  ok(r.cur === 'nba|g', 'a slip let go and asked for again while its answer is on the way: running again');
  group = 1;
  r = post({ stop: true, items: it('g', 'h'), card: 'G' }, { id: 'jo' });
  ok(r.code === 409 && !state().done, "a group member does not stop someone else's");
  ok(post({ stop: true }, { id: 'jo' }).code === 409, 'nor the whole run');
  group = 0; post({ stop: true }); ctx.answer(); await wait(400);
  asked.length = 0;
}

const now = Date.now();
let n = 0;
const row = (player, ev) => ({ board: 'nba', book: 'novig', key: 'k' + (++n), id: player.replace(/[^A-Za-z]/g, '').toLowerCase(), player, team: 'BOS',
  label: player + ' ' + (20 + n) + '+ PTS · 3+ 3PM', tier: 1, kind: 'pts3', legs: [{ id: 'L' + n + 'a', text: (20 + n) + '+ PTS', p: 0.45, fair: 122 }, { id: 'L' + n + 'b', text: '3+ 3PM', p: 0.4, fair: 150 }],
  ev, qk: 0.3, slip_x: 4, j: (1 + ev) / 4, r: 0.3, starts: now + 3 * 3600e3, at: now / 1000 });
const ROWS = [row('Jayson Tatum', 0.06), row('Jayson Tatum', 0.05), row('Jayson Tatum', 0.045), row('Jalen Brunson', 0.04)];
const re = [];   // the ↻s asked: { key, end }
let slow = 0;
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = (o, c) => { res.writeHead(c || 200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  const body = f => { let b = ''; req.on('data', d => (b += d)); req.on('end', () => f(JSON.parse(b || '{}'))); };
  if (u.pathname === '/api/nba/novig-scan') return json({ now: Date.now(), league: 'nba', wide: false, scanning: false, busy: null, started: now - 60e3, finished: now - 30e3, stopped: 0, total: 4, done: 4, rows: ROWS, out: 0, events: [], why: {} });
  if (u.pathname === '/api/nba/novig-requote') return body(j => re.push({ key: j.key, end: () => json({ row: ROWS.find(r => r.key === j.key), now: Date.now() }) }));
  if (u.pathname === '/api/nba/best') return json({ sport: 'nba', now: Date.now(), books: ['novig', 'kalshi', 'prophetx'], status: [], rescan: state(), rows: ROWS.map(r => Object.assign({}, r, { books: { novig: { x: 4, at: now, board: 'nba', key: r.key } } })) });
  if (u.pathname === '/api/nba/rescan') return body(j => setTimeout(() => { const o = post(j); json(o, o.code); }, slow));
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions: [], file: [], synced: {}, at: now, now });
  if (u.pathname.startsWith('/api/')) return json({});
  const f = path.join(PUB, decodeURIComponent(u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

(async () => {
  await server();
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`, browser = await chromium.launch();
  try {
    const open = async (url, w) => {
      const page = await browser.newPage({ viewport: { width: w, height: 1200 } });
      await page.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
        localStorage.setItem('nbaNovigScan', JSON.stringify({ league: 'nba', minev: 3 })); localStorage.setItem('bestBoard', JSON.stringify({ sport: 'nba', minev: 3 })); });
      page.on('pageerror', e => ok(false, 'page error: ' + String(e.stack || e).slice(0, 400)));
      await page.goto(base + url); await page.waitForSelector('.pc', { timeout: 15000 }); await page.waitForTimeout(800);
      page.txt = s => page.$eval(s, e => e.textContent.trim());
      return page;
    };
    // The Novig tab: a card's Rescan, twice; the slip in hand has not answered
    let p = await open('/nba_scan.html', 900);
    const T = 'button[data-rp="n|jayson tatum"]', B = 'button[data-rp="n|jalen brunson"]';
    await p.click(T); await p.waitForTimeout(200);
    ok(await p.txt(T) === '1/3…' && re.length === 1, 'Novig tab: a card running, ' + await p.txt(T));
    await p.click(T); await p.waitForTimeout(200);
    ok(await p.txt(T) === 'Rescan' && await p.isEnabled(T) && await p.isEnabled(B), 'pressed again: off at once, every Rescan can be pressed');
    await p.click(B); await p.waitForTimeout(200);
    ok(await p.txt(B) === '1/1…' && re.length === 1, 'another card pressed: it waits for the slip in hand');
    re[0].end(); await p.waitForTimeout(300);
    ok(re.map(r => r.key).join() === 'k1,k4', "then asks its own; none of the stopped card's: " + re.map(r => r.key));
    re[1].end(); await p.waitForTimeout(300);
    ok(await p.txt(B) === 'Rescan' && re.length === 2, 'and ends');
    // Rescan top 10
    re.length = 0;
    const t10 = '#top10';
    await p.click(t10); await p.waitForTimeout(200);
    ok(/stop/.test(await p.txt(t10)), 'Rescan top 10 running: ' + await p.txt(t10));
    await p.click(t10); await p.waitForTimeout(200);
    ok(await p.txt(t10) === 'Rescan top 10', 'pressed again: off at once');
    re[0].end(); await p.waitForTimeout(400);
    ok(re.length === 1, 'nothing more is asked');
    await p.close();
    // one slip's own, in the PC's ticket
    re.length = 0;
    p = await open('/nba_scan.html', 1300);
    const one = '.tkp [data-re]';
    await p.click(one); await p.waitForTimeout(200);
    ok(await p.txt(one) === 'Pricing…' && re.length === 1, "a slip's own Rescan: running");
    await p.click(one); await p.waitForTimeout(200);
    ok(await p.txt(one) === 'Rescan', 'pressed again: off');
    re[0].end();
    await p.close();

    // Compare, a phone and a PC; the second tap comes before the first one's answer
    for (const w of [402, 1300]) {
      asked.length = 0; slow = 700;
      p = await open('/best.html', w);
      const C = 'button[data-rs="Jayson Tatum"]';
      await p.click(C); await p.waitForTimeout(80);
      ok(/^3 left/.test(await p.txt(C)), `Compare ${w}: running at once: ` + await p.txt(C));
      await p.click(C); await p.waitForTimeout(80);
      ok(await p.txt(C) === 'Rescan', 'a second tap before the server answered: off at once');
      await p.waitForTimeout(2200);
      ok(await p.txt(C) === 'Rescan' && state().done && asked.length === 1, 'and off on the server, one slip asked: ' + asked);
      ok(/stopped/.test(await p.txt('#status')), 'the line on top says stopped');
      if (ctx.answer) ctx.answer();
      slow = 0;
      if (w > 1000) {
        await p.click('.tkp [data-rsk]'); await p.waitForTimeout(2600);
        ok(/Rescanning/.test(await p.txt('.tkp [data-rsk]')), "a slip's own Rescan: running");
        await p.click('.tkp [data-rsk]'); await p.waitForTimeout(300);
        ok(await p.txt('.tkp [data-rsk]') === 'Rescan' && state().done, 'pressed again: off');
        if (ctx.answer) ctx.answer();
      }
      await p.close();
    }
  } finally { await browser.close(); srv.close(); }
  console.log(fails ? `${fails} RESCAN STOP CHECK(S) FAILED` : 'ALL RESCAN STOP CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
