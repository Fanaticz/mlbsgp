// Compare with Wide books ticked (Max, 12-17, Compare CBB with 1 play at +5% beside his Novig CBB tab, Wide books on,
// with 8: "Inconsistencies"). Compare read the regular boards alone; the book tabs with the box ticked read the wide
// board and the regular board together (server.js nvViewRows). Now Compare has the same box, the same switch on the
// device as the Novig tab's, and reads the boards the same way.
// Part 1: a real server.js, boards saved as a pass leaves them (soccer: its rows keep their own fair values), no
// network, no key's value:
//  - with no wide=1, Compare lists the regular boards alone, as before;
//  - with wide=1, the regular board's slip and the wide board's slip are both listed, each marked with the board it is
//    kept on (row.wide, books[b].wide), and a slip on both boards is one line;
//  - the Novig chip's age on a wide read is the newer pass of the two (nvViewEnd).
// Part 2: public/best.html in Chromium against that server: the Novig tab's box ticked on the device, Compare asks
// with wide=1 and its box is ticked; unticked on Compare, it asks without, and an open Novig tab follows.
// Expected final line: "ALL COMPARE WIDE CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'compare-wide-'));
const PORT = 20000 + Math.floor(Math.random() * 20000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const now = Date.now(), starts = now + 20 * 3600e3, at = now / 1000 - 600;
const U = i => `01a23405-dad3-7032-9970-c0c98575762${i}`;
const gLegs = [{ stat: 'ml', side: 'over', line: 0, p: 0.62, text: 'Arsenal win' }, { stat: 'tot', side: 'over', line: 2.5, p: 0.55, text: 'Over 2.5' }];
const mk = (ids, label, x, t) => ({ type: 'row', book: 'novig', key: ids.join(','), player: 'Arsenal v Fulham', id: 'ev1', team: 'EPL', tier: 5, kind: 'fw_o25',
  starts, at: t, label, j: 0.40, fair: 150, slip_x: x, ev: 0.40 * x - 1, pair_rs: [0.42], rough: false,
  legs: gLegs.map((L, i) => Object.assign({}, L, { id: ids[i], fair: 0, sharp: true, text: label.split(' · ')[i] })) });
const tight = mk([U(1), U(2)], 'Arsenal win · Over 2.5', 2.7, at);                    // the regular board's
const wideOnly = mk([U(3), U(4)], 'Arsenal win · Over 3.5', 3.6, at);                 // a leg on a wide book: the wide board's alone
const both = mk([U(5), U(6)], 'Arsenal win · Over 1.5', 1.9, at);                     // on both: the wide board priced it later
const bothW = Object.assign({}, both, { at: at + 120, slip_x: 2.0, ev: 0.40 * 2.0 - 1 });
const board = (rows, end) => ({ started: end, finished: end, total: rows.length, done: rows.length, rows });
fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({
  'soccer:0': board([tight, both], now - 5 * 60e3), 'soccer:1': board([wideOnly, bothW], now - 7 * 3600e3) }));

function boot() {
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'), STUB_SECS: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', LEG_REFRESH: '0',
    KALSHI_LIVE: '0', POLY_LIVE: '0' });
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = '';
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up() { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); }
const H = { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER };
const best = async q => (await fetch(`http://127.0.0.1:${PORT}/api/nba/best?sport=soccer${q || ''}`, { headers: H, cache: 'no-store' })).json();

(async () => {
  let srv, browser;
  try {
    srv = boot();
    await up();
    // Part 1
    const a = await best(), ar = a.rows || [];
    ok(ar.length === 2 && ar.every(c => !c.wide), `no wide=1: the regular board's two slips alone, none marked wide (${ar.map(c => c.label)})`);
    ok(!ar.some(c => c.label === wideOnly.label), 'the wide board\'s own slip is not listed');
    const b = await best('&wide=1'), br = b.rows || [];
    for (const c of br) console.log('  ' + c.label + '  wide ' + c.wide + '  ' + Object.entries(c.books || {}).map(([k, e]) => `${k} ${e.x} (wide ${e.wide})`).join(', '));
    ok(b.wide === true && br.length === 3, `wide=1: three slips, the two boards together (${br.length})`);
    const t = br.find(c => c.label === tight.label), w = br.find(c => c.label === wideOnly.label), o = br.filter(c => c.label === both.label);
    ok(t && t.wide === false && t.books.novig && t.books.novig.wide === false && t.books.novig.x === 2.7, 'the regular board\'s slip: marked as the regular board\'s');
    ok(w && w.wide === true && w.books.novig && w.books.novig.wide === true && w.books.novig.x === 3.6, 'the wide board\'s slip: marked wide, so its Fetch PM and Bet ask the wide board');
    ok(o.length === 1 && o[0].books.novig.x === 2.0 && o[0].wide === true, `a slip on both boards: one line, the one priced later (${o.length}, ${o[0] && o[0].books.novig.x})`);
    const st = (b.status || []).find(s => s.book === 'novig') || {};
    ok(Math.abs(st.finished - (now - 5 * 60e3)) < 2000, `the Novig chip on a wide read: the regular board's newer pass, not the wide board's 7 h (${Math.round((Date.now() - st.finished) / 60e3)} min)`);
    // Part 2
    browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
    await ctx.addInitScript(([s, k]) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('nbaScanKey', s); localStorage.setItem('nbaScanKalshiKey', k);
      localStorage.setItem('nbaNovigScan', JSON.stringify({ league: 'soccer', minev: -100, wide: true }));
    }, [SCAN, OWNER]);
    const page = await ctx.newPage(), asked = [];
    page.on('request', r => { if (r.url().includes('/api/nba/best')) asked.push(r.url()); });
    await page.goto(`http://127.0.0.1:${PORT}/best.html`);
    await page.waitForTimeout(1500);
    ok(asked.length && asked.every(u => u.includes('wide=1')), `the Novig tab's box ticked on the device: Compare asks with wide=1 (${asked.length} asks)`);
    ok(await page.$eval('#wide', e => e.checked), 'and Compare\'s Wide books box is ticked');
    const tab = await ctx.newPage();
    await tab.goto(`http://127.0.0.1:${PORT}/nba_scan.html`);
    await tab.waitForTimeout(800);
    ok(await tab.$eval('#wide', e => e.checked), 'the Novig tab opens with its box ticked');
    asked.length = 0;
    await page.$eval('#wide', e => { e.checked = false; e.dispatchEvent(new Event('change')); });
    await page.waitForTimeout(1200);
    ok(asked.length && asked.every(u => !u.includes('wide=1')), `unticked on Compare: it asks without wide=1 (${asked.length} asks)`);
    ok(JSON.parse(await page.evaluate(() => localStorage.getItem('nbaNovigScan'))).league === 'soccer', 'the Novig tab\'s other settings kept');
    await tab.waitForTimeout(500);
    ok(!(await tab.$eval('#wide', e => e.checked)), 'and the open Novig tab unticks too');
  } catch (e) {
    fails++; console.log('FAIL ' + (e && e.stack || e));
    if (srv) console.log(srv.out.slice(-2000));
  } finally {
    if (browser) await browser.close();
    if (srv) srv.kill();
  }
  console.log('\n' + (fails ? `${fails} COMPARE WIDE CHECK(S) FAILED` : 'ALL COMPARE WIDE CHECKS PASS'));
  process.exit(fails ? 1 : 0);
})();
