// Compare's All tab (Max, 12-17: "On compare tab, add an all button like the other tabs have"): every sport's Compare
// rows in one list, read only as each book's All tab (server.js nvBestAll; public/best.html ALLTAB, spOf).
// Part 1: a real server.js, a soccer board and an NHL board saved as a pass leaves them, no network, no key's value:
//  - sport=all lists both sports' slips, each row marked with its sport; each sport's own tab lists its own alone;
//  - the books are every sport's books; a book's chip is its newest pass across the sports;
//  - now=1 on the All tab starts no pass (read only).
// Part 2: public/best.html in Chromium: the All pill first, its list has both sports' cards, Fetch all and Clear all
// are not offered there, and they come back on a sport's tab.
// Expected final line: "ALL COMPARE ALL TAB CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'compare-all-'));
const PORT = 20000 + Math.floor(Math.random() * 20000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const now = Date.now(), starts = now + 20 * 3600e3, at = now / 1000 - 600;
const U = i => `01a23405-dad3-7032-9970-c0c98575762${i}`;
const gLegs = [{ stat: 'ml', side: 'over', line: 0, p: 0.62, text: 'Arsenal win' }, { stat: 'tot', side: 'over', line: 2.5, p: 0.55, text: 'Over 2.5' }];
const mk = (ids, player, label, x) => ({ type: 'row', book: 'novig', key: ids.join(','), player, id: 'ev' + ids[0].slice(-1), team: 'T', tier: 5, kind: 'fw_o25',
  starts, at, label, j: 0.40, fair: 150, slip_x: x, ev: 0.40 * x - 1, pair_rs: [0.42], rough: false,
  legs: gLegs.map((L, i) => Object.assign({}, L, { id: ids[i], fair: 0, sharp: true, text: label.split(' · ')[i] })) });
const soc = mk([U(1), U(2)], 'Arsenal v Fulham', 'Arsenal win · Over 2.5', 2.7);
const ten = mk([U(3), U(4)], 'Sinner v Alcaraz', 'Sinner win · Over 22.5', 2.9);
const board = (rows, end) => ({ started: end, finished: end, total: rows.length, done: rows.length, rows });
fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({
  'soccer:0': board([soc], now - 5 * 60e3), 'tennis:0': board([ten], now - 20 * 60e3) }));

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
const best = async q => (await fetch(`http://127.0.0.1:${PORT}/api/nba/best?${q}`, { headers: H, cache: 'no-store' })).json();

(async () => {
  let srv, browser;
  try {
    srv = boot();
    await up();
    // Part 1
    const a = await best('sport=all'), ar = a.rows || [];
    ok(a.sport === 'all' && ar.length === 2, `sport=all: both sports' slips (${ar.map(c => c.label)})`);
    ok(ar.some(c => c.label === soc.label && c.sport === 'soccer') && ar.some(c => c.label === ten.label && c.sport === 'tennis'), 'each row marked with its sport');
    const s = await best('sport=soccer'), t = await best('sport=tennis');
    ok(s.rows.length === 1 && s.rows[0].label === soc.label && !s.rows[0].sport, 'the soccer tab: its own slip alone, as before');
    ok(t.rows.length === 1 && t.rows[0].label === ten.label, 'the tennis tab: its own slip alone');
    ok(['novig', 'kalshi', 'polymarket', 'prophetx'].every(b => a.books.includes(b)), `the books: every sport's (${a.books})`);
    const nv = (a.status || []).find(x => x.book === 'novig') || {};
    ok(Math.abs(nv.finished - (now - 5 * 60e3)) < 2000, `the Novig chip: the newest pass across the sports (${Math.round((Date.now() - nv.finished) / 60e3)} min)`);
    const n = await best('sport=all&now=1');
    ok(!(n.started || []).length && !(n.status || []).some(x => x.scanning), 'now=1 on the All tab starts no pass');
    // Part 2
    browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
    await ctx.addInitScript(([s, k]) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('nbaScanKey', s); localStorage.setItem('nbaScanKalshiKey', k);
      localStorage.setItem('bestBoard', JSON.stringify({ sport: 'nba', minev: -100 }));
    }, [SCAN, OWNER]);
    const page = await ctx.newPage(), errs = [];
    page.on('pageerror', e => errs.push(String(e)));
    await page.goto(`http://127.0.0.1:${PORT}/best.html`);
    await page.waitForTimeout(1200);
    ok(await page.$eval('#sport button', b => b.dataset.sport === 'all' && /All/.test(b.textContent)), 'the All pill is first');
    await page.click('#sport button[data-sport="all"]');
    await page.waitForTimeout(1500);
    const txt = await page.$eval('#rows', e => e.innerText);
    ok(/Arsenal/.test(txt) && /Sinner/.test(txt), 'the All tab lists the soccer and the tennis cards');
    ok(await page.$eval('#fetch', e => getComputedStyle(e).visibility === 'hidden'), 'Fetch all is not offered on All (held in place)');
    ok(await page.$eval('#clearall', e => getComputedStyle(e).display === 'none'), 'nor Clear all');
    ok(JSON.parse(await page.evaluate(() => localStorage.getItem('bestBoard'))).sport === 'all', 'the All tab kept on the device');
    await page.screenshot({ path: path.join(dir, 'all.png') });
    console.log('  screenshot ' + path.join(dir, 'all.png'));
    await page.click('#sport button[data-sport="soccer"]');
    await page.waitForTimeout(1200);
    const txt2 = await page.$eval('#rows', e => e.innerText);
    ok(/Arsenal/.test(txt2) && !/Sinner/.test(txt2), 'the soccer tab: its own card alone');
    ok(await page.$eval('#fetch', e => getComputedStyle(e).visibility !== 'hidden') && await page.$eval('#clearall', e => getComputedStyle(e).display !== 'none'), 'Fetch all and Clear all back on a sport\'s tab');
    ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  } catch (e) {
    fails++; console.log('FAIL ' + (e && e.stack || e));
    if (srv) console.log(srv.out.slice(-2000));
  } finally {
    if (browser) await browser.close();
    if (srv) srv.kill();
  }
  console.log('\n' + (fails ? `${fails} COMPARE ALL TAB CHECK(S) FAILED` : 'ALL COMPARE ALL TAB CHECKS PASS'));
  process.exit(fails ? 1 : 0);
})();
