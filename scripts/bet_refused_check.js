// A Kalshi Bet that Kalshi turns down because the price moved (Max, 12-6: "'Now pays'. Change the slip then. Don't
// just leave it"): Compare showed "not bet: Kalshi now pays 3.71x for $150, under the 5.44x asked for" under a slip
// still at 5.43x and +41.6%. A real server.js, a stand-in for every Python script (scripts/fixtures/kalshi_group_stub.py
// with STUB_BETREFUSE: the bet refused and the row sent back at the new price), one Kalshi NFL slip saved at 5.43x.
// No network, no real key. After the refusal the slip must read Kalshi's new price on Compare and on the Kalshi tab,
// its EV and stake with it, and keep it on the next read.
// Expected final line: "ALL BET REFUSED CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bet-refused-'));
const LOG = path.join(dir, 'stub.log');
const PORT = 20000 + Math.floor(Math.random() * 12000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const now = Date.now(), starts = now + 20 * 3600e3, j = 1 / 3.84;   // +284 fair
const legs = [['KXNFLPASSATT-26DEC06TENWAS-WASJDANIELS5-30', 'att', 29.5], ['KXNFLCMP-26DEC06TENWAS-WASJDANIELS5-20', 'cmp', 19.5],
  ['KXNFLPASSYDS-26DEC06TENWAS-WASJDANIELS5-200', 'yds', 199.5]]
  .map(([id, stat, line]) => ({ id, event: 'E1', stat, line, side: 'over', yes: true, p: 0.62, fair: -163, text: `${line + 0.5}+ ${stat}` }));
const kal = { key: 'KXMVE-DANIELS', type: 'row', book: 'kalshi', player: 'Jayden Daniels', team: 'WSH', label: '30+ PASS ATT · 20+ CMP · 200+ PASS YDS',
  r: 0.68, j, fair: 284, fair_x: 1 / j, quote: 1 / 5.43, slip_x: 5.43, ev: j * 5.43 - 1, qk: 2.35, wager: 586, at: now / 1000 - 180, starts,
  combo: 'KXMVENFLSINGLEGAME-DANIELS', legs };
fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({ 'kalshinfl:0': { started: now, finished: now, total: 1, done: 1, rows: [kal] } }));

function boot() {
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: LOG, STUB_SECS: '1', STUB_BETREFUSE: '3.71', BET_SEEN_MIN: '0',   // (the later price winning: with no hold of the refused price, nvSeenCap; scripts/bet_seen_check.js has the hold)
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', LEG_REFRESH: '0' });
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = '';
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up() { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); }
async function call(method, url, body) {
  const h = { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER };
  if (body) h['Content-Type'] = 'application/json';
  const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let o = null; try { o = JSON.parse(t); } catch (_) { o = { text: t }; }
  return { s: r.status, j: o };
}
const slip = rs => (rs || []).find(x => x.player === 'Jayden Daniels');

(async () => {
  let srv;
  try {
    srv = boot();
    await up();
    let r = await call('GET', '/api/nba/best?sport=nfl');
    let c = slip(r.j.rows);
    ok(c && c.books.kalshi && c.books.kalshi.x === 5.43, `Compare shows the slip at Kalshi's 5.43x (${c && c.books.kalshi && c.books.kalshi.x})`);

    r = await call('POST', '/api/nba/kalshi-bet', { league: 'kalshinfl', wide: false, key: kal.key, stake: 150, x: 5.43 });
    ok(r.s === 409 && /now pays 3\.71x/.test(r.j.error || ''), `the bet is refused: ${r.s} ${r.j.error}`);
    ok(r.j.row && r.j.row.slip_x === 3.71, `and the row comes back at the new price (${r.j.row && r.j.row.slip_x})`);

    for (const when of ['right after', 'a second later']) {
      if (when !== 'right after') await sleep(1000);
      r = await call('GET', '/api/nba/best?sport=nfl');
      c = slip(r.j.rows);
      const e = c && c.books.kalshi;
      ok(e && e.x === 3.71, `${when}, Compare's slip pays Kalshi's new 3.71x (${e && e.x})`);
      ok(c && c.ev !== undefined ? Math.abs(c.ev - (j * 3.71 - 1)) < 1e-6 : true, `its EV with it (${c && c.ev})`);
    }
    r = await call('GET', '/api/nba/novig-scan?league=kalshinflall&min=-100');
    const kb = (r.j.rows || []).find(x => x.key === kal.key);
    ok(kb && kb.slip_x === 3.71 && Math.abs(kb.ev - (j * 3.71 - 1)) < 1e-6, `the Kalshi NFL tab too: ${kb && kb.slip_x}x, ${kb && (100 * kb.ev).toFixed(1)}%`);

    // The page: Compare in Chromium. The press is refused, the card shows the new price with the refusal under it; a
    // later pass (here the row's ↻, priced at 5.43x again) puts a newer price on the card and the refusal goes.
    fs.writeFileSync(LOG + '.requote', '5.43');   // (the slip back at 5.43x, as before the press above)
    r = await call('POST', '/api/nba/novig-requote', { league: 'kalshinfl', wide: false, key: kal.key });
    ok(r.s === 200 && r.j.row && r.j.row.slip_x === 5.43, `the slip back at 5.43x for the page (${r.s} ${r.j.error || ''})`);
    fs.rmSync(LOG + '.requote');
    const { chromium } = require('playwright');
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.addInitScript(([s, o]) => { localStorage.setItem('cardsOpen', 'all'); localStorage.setItem('nbaScanKey', s); localStorage.setItem('nbaScanKalshiKey', o);
        localStorage.setItem('bestBoard', JSON.stringify({ sport: 'nfl', minev: -100 })); }, [SCAN, OWNER]);
      await page.goto(`http://127.0.0.1:${PORT}/best.html`);
      await page.waitForSelector('.slip');
      await page.click('.slip .slab');
      await page.waitForSelector('[data-bet]');
      await page.click('[data-bet]'); await sleep(500); await page.click('[data-bet]');
      await page.waitForFunction(() => /now pays/.test(document.body.innerText), null, { timeout: 15000 });
      let txt = await page.innerText('body');
      ok(/now pays 3\.71x/.test(txt) && /3\.71x/.test(txt.replace(/now pays 3\.71x/g, '')) && !/5\.43x/.test(txt) && !(await page.$('[data-bet]')),
        'the page: the refusal, the card at the new 3.71x (5.43x gone), and no Bet button on a slip now under fair');
      fs.writeFileSync(LOG + '.requote', '5.43');
      r = await call('POST', '/api/nba/novig-requote', { league: 'kalshinfl', wide: false, key: kal.key });
      ok(r.s === 200 && r.j.row && r.j.row.slip_x === 5.43, `a later price: 5.43x (${r.s} ${r.j.error || ''})`);
      await page.waitForFunction(() => !/now pays/.test(document.body.innerText), null, { timeout: 20000 }).catch(() => {});
      txt = await page.innerText('body');
      ok(!/now pays/.test(txt) && /5\.43x/.test(txt), 'once the slip is priced again, the refusal of the older price is gone');
    } finally { await browser.close(); }
  } catch (e) {
    fails++; console.log('FAIL ' + e.stack);
  } finally {
    if (srv) { if (fails) console.log(srv.out.slice(-3000)); srv.kill(); }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
  console.log(fails ? `${fails} BET REFUSED CHECK(S) FAILED` : 'ALL BET REFUSED CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
