// Wide books ticked shows the regular (tight) board's slips too (Max, 12-13, 11:24 PM CT: a phone alert for Cooper Flagg
// 28+ PTS, 7+ REB, 8+ AST at +11.8% off Auto-scan's tight NBA pass, and his Novig NBA tab, Wide books ticked, showing
// only the wide board's 27-minute-old Fetch: "Notification but no play").
// Part 1: server.js nvViewRows / nvViewServe, lifted out with vm: a wide read is both boards, a slip on both the one
// priced last, the tight board's rows marked tight; a tight read is the tight board alone, as before.
// Part 2: public/nba_scan.html in Chromium with Wide ticked, against a stand-in server: the header says wide books are
// on, and a tight row's ↻ asks with wide false (wideOf), a wide row's with wide true; the mark survives the ↻.
// No server.js run, no network, no key. Expected final line: "ALL WIDE VIEW CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), vm = require('vm');
const { chromium } = require('playwright');

const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

// 1. nvViewRows
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const a = src.indexOf('function nvViewRows('), b = src.indexOf('// Rows a pass took off a board', a);
ok(a > 0 && b > a, 'nvViewRows found in server.js');
const BOARDS = new Map();
const ctx = { NV_BOARDS: BOARDS, nvServe: (lg, r) => Object.assign({}, r, { served: true }), Object, Map, Number };
vm.createContext(ctx);
vm.runInContext(src.slice(a, b) + '\nthis.nvViewRows = nvViewRows; this.nvViewServe = nvViewServe; this.nvViewEnd = nvViewEnd;', ctx);
const board = rows => ({ rows: new Map(rows.map(r => [r.key, r])) });
const t0 = 1765690000;
BOARDS.set('nba:0', board([{ key: 'flagg', ev: 0.118, at: t0 + 1600 }, { key: 'both', ev: 0.05, at: t0 + 1600 }, { key: 'oldboth', ev: 0.02, at: t0 }]));
BOARDS.set('nba:1', board([{ key: 'wideonly', ev: 0.04, at: t0 }, { key: 'both', ev: 0.03, at: t0 }, { key: 'oldboth', ev: 0.06, at: t0 + 60 }]));
{
  const v = ctx.nvViewRows('nba', true), by = new Map(v.map(x => [x.r.key, x]));
  ok(v.length === 4, `wide read: four slips (${[...by.keys()]})`);
  ok(by.get('flagg') && by.get('flagg').tight, 'wide read: the tight board\'s Flagg slip is there, marked tight');
  ok(by.get('wideonly') && !by.get('wideonly').tight, 'wide read: the wide board\'s own slip, not marked');
  ok(by.get('both').tight && by.get('both').r.ev === 0.05, 'a slip on both: the tight one, priced later');
  ok(!by.get('oldboth').tight && by.get('oldboth').r.ev === 0.06, 'a slip on both: the wide one, priced later');
  ok(by.get('flagg').r === BOARDS.get('nba:0').rows.get('flagg'), 'the stored row itself, not a copy');
  const s = ctx.nvViewServe('nba', by.get('flagg'));
  ok(s.tight === true && s.served && !('tight' in BOARDS.get('nba:0').rows.get('flagg')), 'served with tight: true; the stored row untouched');
  ok(!('tight' in ctx.nvViewServe('nba', by.get('wideonly'))), 'a wide row served with no mark');
  const t = ctx.nvViewRows('nba', false);
  ok(t.length === 3 && t.every(x => !x.tight), 'tight read: the tight board alone, as before');
  // The board's age on a wide read is the newer pass's (Max, 12-15: "83 minutes? 7 hours?")
  BOARDS.get('nba:0').finished = t0 + 7 * 3600; BOARDS.get('nba:1').finished = t0;
  ok(ctx.nvViewEnd('nba', true, BOARDS.get('nba:1')).finished === t0 + 7 * 3600, "wide read: the tight board's newer pass is the board's age");
  BOARDS.get('nba:1').stopped = t0 + 8 * 3600;
  const e = ctx.nvViewEnd('nba', true, BOARDS.get('nba:1'));
  ok(e.finished === t0 && e.stopped === t0 + 8 * 3600, "wide read: the wide board's own pass where it is newer");
  BOARDS.get('nba:1').stopped = 0;
  ok(ctx.nvViewEnd('nba', false, BOARDS.get('nba:1')).finished === t0, 'tight read: its own board, as before');
  ok(ctx.nvViewRows('nhl', true).length === 0 && ctx.nvViewRows('nhl', false).length === 0, 'no board: nothing');
}

// 2. The page, Wide ticked
const now = Date.now(), starts = now + 18 * 3600e3;
const row = (key, player, ev, tight) => Object.assign({ board: 'nba', book: 'novig', key, id: player.replace(/ /g, '').toLowerCase(), player, team: 'DAL',
  label: '28+ PTS · 7+ REB · 8+ AST', tier: 1, kind: 'three',
  legs: [{ id: key + 'a', text: '28+ PTS', p: 0.4, fair: 150 }, { id: key + 'b', text: '7+ REB', p: 0.6, fair: -150 }, { id: key + 'c', text: '8+ AST', p: 0.3, fair: 233 }],
  ev, qk: 0.6, slip_x: 5.89, j: (1 + ev) / 5.89, r: 0.3, starts, at: now / 1000 }, tight ? { tight: true } : {});
let ROWS = [row('kf', 'Cooper Flagg', 0.118, true), row('kb', 'Brayden Burries', 0.035, false)];
const asked = [];
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/novig-scan') {
    const rows = u.searchParams.get('league') === 'nba' && u.searchParams.get('wide') === '1' ? ROWS : [];
    return json({ now: Date.now(), league: 'nba', wide: u.searchParams.get('wide') === '1', scanning: false, busy: null, started: now - 60e3, finished: now - 30e3, stopped: 0, total: rows.length, done: rows.length, rows, out: 0, events: [], why: {} });
  }
  if (u.pathname === '/api/nba/novig-requote') {
    let body = ''; req.on('data', d => body += d);
    return req.on('end', () => {
      const q = JSON.parse(body); asked.push(q);
      const r = ROWS.find(x => x.key === q.key), back = Object.assign({}, r, { at: Date.now() / 1000 }); delete back.tight;   // (the server's answer carries no mark)
      json({ row: back, now: Date.now() });
    });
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
    const page = await browser.newPage({ viewport: { width: 400, height: 900 } });
    await page.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaNovigScan', JSON.stringify({ league: 'nba', minev: 3, wide: true })); });
    const errs = [];
    page.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 600)));
    await page.goto(base + '/nba_scan.html');
    await page.waitForSelector('.pc', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1000);
    const status = await page.$eval('#status', e => e.textContent).catch(() => '');
    ok(/wide books on/.test(status), `the header says wide books are on: "${status.replace(/\s+/g, ' ').slice(0, 120)}"`);
    const cards = await page.$$eval('[data-rp]', els => els.map(e => e.dataset.rp));
    ok(cards.some(c => /flagg/.test(c)), `Flagg's card is listed: ${cards}`);
    const rkOf = key => page.evaluate(k => rk(S.rows.find(r => r.key === k)), key);
    await page.evaluate(k => requote(k), await rkOf('kf'));
    await page.waitForTimeout(300);
    ok(asked.length === 1 && asked[0].wide === false, `a tight row's ↻ asks the tight board (wide ${asked[0] && asked[0].wide})`);
    ok(await page.evaluate(() => S.rows.find(r => r.key === 'kf').tight === true), 'the row keeps its tight mark after the ↻');
    await page.evaluate(k => requote(k), await rkOf('kf'));
    await page.waitForTimeout(300);
    ok(asked[1] && asked[1].wide === false, 'and its next ↻ too');
    await page.evaluate(k => requote(k), await rkOf('kb'));
    await page.waitForTimeout(300);
    ok(asked[2] && asked[2].wide === true, `a wide row's ↻ asks the wide board (wide ${asked[2] && asked[2].wide})`);
    ok(!errs.length, 'no page error ' + errs.join(' '));
  } finally { await browser.close(); srv.close(); }
  console.log(fails ? `${fails} WIDE VIEW CHECK(S) FAILED` : 'ALL WIDE VIEW CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
