// Bets placed at the same time (Max, 12-26: "Is there something preventing Kalshi from 2 bets at one time?", then "No. Open
// it all up"). Until then an account's second Bet was turned away while one was being placed ("another bet is being
// placed"), and the pages dropped the press with nothing said. A real server.js and a stand-in for every Python script
// (scripts/fixtures/kalshi_group_stub.py, each bet 3 s). No network, no real key.
//   - Kalshi and Polymarket: three slips of ONE player sent together all go in, side by side
//   - the same combo twice (once off another board's row of it, its legs in the other order): both go in, one after the other
//   - the Kalshi tab and Compare: two slips pressed one after the other both go out, and each says what it bought
// Expected final line: "ALL BETS AT ONCE CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bets-at-once-'));
const LOG = path.join(dir, 'stub.log');
const PORT = 20000 + Math.floor(Math.random() * 12000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const now = Date.now(), starts = now + 20 * 3600e3, j = 1 / 3;
const mk = (book, n, flip) => {
  let legs = [['att', 29.5], ['cmp', 19.5 + n]].map(([stat, line]) => ({ id: `${book}-DANIELS-${stat}-${line}`, event: 'E1', stat, line, side: 'over', yes: true, p: 0.58, fair: -138, text: `${line + 0.5}+ ${stat}` }));
  if (flip) legs = legs.reverse();
  return { key: `${book}-${n}${flip ? '-flip' : ''}`, type: 'row', book, id: 7, player: 'Jayden Daniels', team: 'WSH', label: legs.map(L => L.text).join(' · '), r: 0.68, j, fair: 200, fair_x: 3,
    quote: 1 / 3.5, slip_x: 3.5, ev: j * 3.5 - 1, qk: 1.67, wager: 417, at: now / 1000 - 30, starts, combo: `${book}-C${n}`, legs };
};
const B = rows => ({ started: now, finished: now, total: rows.length, done: rows.length, rows });
fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({ 'kalshinfl:0': B([0, 1, 2].map(n => mk('kalshi', n))), 'kalshinfl:1': B([mk('kalshi', 0, true)]),
  'kalshipolynfl:0': B([0, 1, 2].map(n => mk('polymarket', n))) }));

fs.chmodSync(STUB, 0o755);
fs.writeFileSync(LOG + '.slowbet', '');
const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB,
  STUB_LOG: LOG, STUB_SECS: '1', STUB_BETOK: '1', NV_WARM: '0', NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
  POLYMARKET_KEY_ID: 'poly-key', POLYMARKET_SECRET_KEY: 'poly-secret', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', LEG_REFRESH: '0' }) });
let out = '';
srv.stdout.on('data', c => { out += c; }); srv.stderr.on('data', c => { out += c; });
async function call(url, body) {
  const t0 = Date.now(), r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method: 'POST', headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const o = await r.json().catch(() => ({}));
  return { s: r.status, j: o, ms: Date.now() - t0, end: Date.now() };
}
const say = rs => rs.map(r => `${r.s} ${r.j.error || ''} ${(r.ms / 1000).toFixed(1)} s`).join(', ');

(async () => {
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); break; } catch (_) { await sleep(200); } }
    for (const [url, league, book, name] of [['/api/nba/kalshi-bet', 'kalshinfl', 'kalshi', 'Kalshi'], ['/api/nba/poly-bet', 'kalshipolynfl', 'polymarket', 'Polymarket']]) {
      const t0 = Date.now();
      const rs = await Promise.all([0, 1, 2].map(n => call(url, { league, wide: false, key: `${book}-${n}`, stake: 100, x: 3.5 })));
      ok(rs.every(r => r.s === 200 && r.j.bet) && Date.now() - t0 < 6000, `${name}: three slips of one player sent together all go in, side by side (${say(rs)})`);
      const two = await Promise.all([[false, `${book}-0`], book === 'kalshi' ? [true, 'kalshi-0-flip'] : [false, `${book}-0`]].map(([wide, key]) => call(url, { league, wide, key, stake: 100, x: 3.5 })));
      ok(two.every(r => r.s === 200 && r.j.bet) && Math.abs(two[0].end - two[1].end) > 2500, `${name}: the same combo twice: both go in, the second after the first (${say(two)})`);
    }
    const { chromium } = require('playwright');
    const browser = await chromium.launch();
    try {
      for (const [file, name, btn, slip] of [['nba_scan.html?kalshi', 'the Kalshi tab', 'data-kbet', '.row.slip'], ['best.html', 'Compare', 'data-bet', '.slip .slab']]) {
        const page = await browser.newPage({ viewport: { width: 1300, height: 1000 } });
        page.setDefaultTimeout(8000);
        const keys = [];
        let asked = 0, most = 0, going = 0;
        page.on('request', q => { if (/kalshi-bet|poly-bet/.test(q.url())) { asked++; keys.push(q.postDataJSON().key); going++; most = Math.max(most, going); } });
        page.on('requestfinished', q => { if (/kalshi-bet|poly-bet/.test(q.url())) going--; });
        await page.addInitScript(([s, o]) => { localStorage.setItem('cardsOpen', 'all'); localStorage.setItem('nbaScanKey', s); localStorage.setItem('nbaScanKalshiKey', o);
          localStorage.setItem('nbaKalshiScan', JSON.stringify({ league: 'kalshinflall', minev: -100 }));
          localStorage.setItem('bestBoard', JSON.stringify({ sport: 'nfl', minev: -100 })); }, [SCAN, OWNER]);
        await page.goto(`http://127.0.0.1:${PORT}/${file}`);
        await page.waitForSelector(slip, { timeout: 15000 });
        const press = async n => {   // the n-th slip opened, a stake typed, Bet and Confirm
          await page.locator(slip).nth(n).click({ timeout: 5000 });
          await page.waitForSelector(`[${btn}]`);
          const b = page.locator(`[${btn}]`).first(), box = page.locator('input.stake, input.stk').first();
          if (await box.count()) await box.fill('50');
          await b.click(); await sleep(500); await page.locator(`[${btn}]`).first().click();
        };
        await press(0); await sleep(300); await press(1); await sleep(300);
        ok(asked === 2 && most === 2 && keys[0] !== keys[1], `${name}: a second slip pressed while the first is being placed goes out at once (${asked} sent, ${most} at the same time)`);
        await press(1); await sleep(300);   // the same slip again, its first bet still going: it goes out too, and the slip says so until both are in
        ok(asked === 3 && keys[2] === keys[1], `${name}: the same slip pressed again goes out too (${asked} sent)`);
        await page.waitForFunction(() => /placing another/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
        ok(/Bought: \$50.*placing another/.test(await page.innerText('body')), `${name}: the first of the two is in, "placing another" beside it`);
        await page.waitForFunction(() => !/placing/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
        ok(!/placing/.test(await page.innerText('body')), `${name}: nothing is left as being placed`);
        await page.waitForFunction(() => /Bought: \$50/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
        ok(/Bought: \$50/.test(await page.innerText('body')), `${name}: and it says what was bought`);
        await page.close();
      }
    } finally { await browser.close(); }
  } catch (e) { fails++; console.log('FAIL ' + e.stack); }
  finally {
    if (fails) console.log(out.slice(-2500));
    srv.kill();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
  console.log(fails ? `${fails} BETS AT ONCE CHECK(S) FAILED` : 'ALL BETS AT ONCE CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
