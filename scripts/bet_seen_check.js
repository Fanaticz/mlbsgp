// The Kalshi tab and Compare agree on one NHL line (Max, 12-10: "Not consistent"). LA's F1 line was "line max $133" on
// the Kalshi tab and "$856" on Compare, and Compare had Laferriere 1+ PTS · Panarin 2+ PTS at Kalshi +286, +31.4%,
// $685: the price the scans' pooled key was offered, while his own Bets had been offered 2.73x and 2.84x.
// A real server.js, a stand-in for every Python script (scripts/fixtures/kalshi_group_stub.py: STUB_BETREFUSE, the Bet
// refused at 2.84x; STUB_LOG.requote, a ↻ priced at 3.86x again), three LA F1 slips on Novig's and Kalshi's NHL boards.
// No network, no real key. Checked:
//   - every NHL row, on Compare and on the Kalshi tab, carries the same line_cap (server.js nvLineCaps), which is
//     LINE_CAP x the line's largest QK $ at each slip's best price;
//   - the newest price for the legs on a book shows on every board (nvSeenCap): a ↻ of the Novig board's row that asked
//     Kalshi moves the Kalshi tab's row; a Bet refused at 2.84x moves both; a later ↻ at 3.86x moves both again, with
//     the Bet's 2.84x said under the slip (bet_seen / seen), after a restart too.
// Expected final line: "ALL BET SEEN CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bet-seen-'));
const LOG = path.join(dir, 'stub.log');
const PORT = 20000 + Math.floor(Math.random() * 12000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const now = Date.now(), starts = now + 3 * 3600e3, at = now / 1000 - 60;
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const leg = (n, who, stat, line, p) => ({ id: U(n), nv: U(n), event: 'E1', player: who, stat, line, side: 'over', yes: true, p, fair: Math.round(p > 0.5 ? -100 * p / (1 - p) : 100 * (1 - p) / p) });
const line = { nhl_line: 'LA F1', nhl_line_names: ['Artemi Panarin', 'Alex Laferriere', 'Adrian Kempe'], team: 'LA', starts };
// fair, then the slips: [player, label, legs, j, Kalshi's x, Novig's x]
const slips = [
  ['Alex Laferriere + Artemi Panarin', 'Laferriere 1+ PTS · Panarin 2+ PTS', [leg(1, 'Alex Laferriere', 'pts', 0.5, 0.55), leg(2, 'Artemi Panarin', 'pts', 1.5, 0.42)], 1 / 2.94, 3.86, 2.70],
  ['Artemi Panarin + Adrian Kempe', 'Panarin 2+ PTS · Kempe 2+ PTS', [leg(2, 'Artemi Panarin', 'pts', 1.5, 0.42), leg(3, 'Adrian Kempe', 'pts', 1.5, 0.35)], 1 / 4.51, 4.67, 4.90],
  ['Artemi Panarin + Alex Laferriere', 'Panarin 1+ G · Laferriere 1+ AST', [leg(4, 'Artemi Panarin', 'g', 0.5, 0.38), leg(5, 'Alex Laferriere', 'ast', 0.5, 0.40)], 1 / 4.03, 4.10, 3.90],   // (+1.7% on Kalshi: under Min EV 3, with $99.96 in on it)
];
const row = (book, i, [player, label, legs, j, kx, nx]) => {
  const x = book === 'kalshi' ? kx : nx, p = j, b = x - 1, qk = Math.max(0, (p * b - (1 - p)) / b) * 25;
  return Object.assign({ key: `${book}-${i}`, type: 'row', book, player, label, r: 0.6, j, fair: Math.round(100 * (1 / j - 1)), fair_x: 1 / j,
    slip_x: x, ev: j * x - 1, qk, wager: qk * 2.5, at, legs: legs.map(L => Object.assign({}, L)) }, line,
    book === 'kalshi' ? { combo: `KXMVE-LAF1-${i}`, quote: 1 / x } : {});
};
const kal = slips.map((s, i) => row('kalshi', i, s)), nov = slips.map((s, i) => row('novig', i, s));
fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({
  'kalshinhl:0': { started: now, finished: now, total: 3, done: 3, rows: kal },
  'nhl:0': { started: now, finished: now, total: 3, done: 3, rows: nov } }));

function boot() {
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: LOG, STUB_SECS: '1', STUB_BETREFUSE: '2.84',
    STUB_POS: JSON.stringify([{ ticker: 'KXMVE-LAF1-2', contracts: 410, cost: 99.96, fees: 0, title: 'yes Artemi Panarin: 1+ goals, yes Alex Laferriere: 1+ assists', legs: [{ id: U(4), side: 'yes' }, { id: U(5), side: 'yes' }] }]),
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', LEG_REFRESH: '0', PUSH: '0', BOOK_PRICES: '0' });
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
// the line's cap as Compare's page works it out: LINE_CAP x the largest QK $ at each slip's best price
const qk$ = (p, x) => Math.max(1, Math.round(Math.max(0, (p * (x - 1) - (1 - p)) / (x - 1)) * 25 * 250));
const capOf = prices => Math.round(1.25 * Math.max(...slips.map(([, , , j], i) => { const x = Math.max(...prices[i]); return j * x - 1 > 0 ? qk$(j, x) : 0; })));
async function both() {
  const c = await call('GET', '/api/nba/best?sport=nhl'), t = await call('GET', '/api/nba/novig-scan?league=kalshinhl&min=-100');
  return { cmp: c.j.rows || [], tab: t.j.rows || [] };
}
const capsOf = rs => [...new Set(rs.filter(r => r.nhl_line === 'LA F1').map(r => r.line_cap))];

(async () => {
  let srv;
  try {
    srv = boot();
    await up();
    let { cmp, tab } = await both();
    const want0 = capOf(slips.map(s => [s[4], s[5]]));
    ok(cmp.length === 3 && tab.length === 3, `Compare lists the 3 slips (${cmp.length}), the Kalshi tab its 3 (${tab.length})`);
    ok(capsOf(cmp).length === 1 && capsOf(tab).length === 1 && capsOf(cmp)[0] === capsOf(tab)[0],
      `one line max for LA F1 on both pages: Compare ${capsOf(cmp)}, Kalshi tab ${capsOf(tab)}`);
    ok(capsOf(cmp)[0] === want0, `it is 1.25x the line's largest QK $ at the best prices: $${capsOf(cmp)[0]} (want $${want0})`);
    ok(tab.every(r => r.line_pairs === 3), `with 3 pairs on the line (${tab.map(r => r.line_pairs)})`);

    const get = async () => { ({ cmp, tab } = await both());
      return { c: cmp.find(x => x.label === slips[0][1]), k: tab.find(x => x.key === 'kalshi-0') }; };
    const evAt = x => slips[0][3] * x - 1;
    let r, g;

    // Any rescan anywhere changes the price on every board (Max, 12-10: "Basically any rescan anywhere should change it
    // on all the boards"): a ↻ of the Novig board's row that asked Kalshi too (3.50x) moves the Kalshi tab's row
    fs.writeFileSync(LOG + '.requote', '2.70'); fs.writeFileSync(LOG + '.requote_kx', '3.50');
    await sleep(1100);
    r = await call('POST', '/api/nba/novig-requote', { league: 'nhl', wide: false, key: 'novig-0' });
    fs.unlinkSync(LOG + '.requote_kx');
    ok(r.s === 200, `a ↻ on the Novig board's row (${r.s} ${r.j.error || ''})`);
    g = await get();
    ok(g.c && g.c.books.kalshi && g.c.books.kalshi.x === 3.5, `Compare's Kalshi price is the newest, 3.50x (${g.c && g.c.books.kalshi && g.c.books.kalshi.x})`);
    ok(g.k && g.k.slip_x === 3.5 && g.k.price_from === 'nhl' && Math.abs(g.k.ev - evAt(3.5)) < 1e-9,
      `the Kalshi tab's row too: ${g.k && g.k.slip_x}x from ${g.k && g.k.price_from}, ${g.k && (100 * g.k.ev).toFixed(1)}%`);

    // the Bet on it refused: Kalshi offered this account 2.84x, the newest price, so every board shows it
    await sleep(1100);
    r = await call('POST', '/api/nba/kalshi-bet', { league: 'kalshinhl', wide: false, key: 'kalshi-0', stake: 500, x: 3.5 });
    ok(r.s === 409 && /now pays 2\.84x/.test(r.j.error || ''), `the Bet is refused: ${r.s} ${r.j.error}`);
    g = await get();
    const want1 = capOf([[2.84, 2.70], [slips[1][4], slips[1][5]], [slips[2][4], slips[2][5]]]);
    ok(g.c && g.c.books.kalshi.x === 2.84 && g.k && g.k.slip_x === 2.84 && Math.abs(g.k.ev - evAt(2.84)) < 1e-9,
      `then the Bet's 2.84x on both: Compare ${g.c && g.c.books.kalshi.x}x, the Kalshi tab ${g.k && g.k.slip_x}x`);
    ok(capsOf(cmp).length === 1 && capsOf(cmp)[0] === capsOf(tab)[0] && capsOf(cmp)[0] === want1,
      `one line max on both, from the slips still above fair: Compare $${capsOf(cmp)}, Kalshi tab $${capsOf(tab)} (want $${want1})`);
    const o = cmp.find(x => x.label === slips[1][1]);
    ok(o && o.books.kalshi && o.books.kalshi.x === slips[1][4] && !o.books.kalshi.seen, `another slip's Kalshi price is its own (${o && o.books.kalshi && o.books.kalshi.x})`);

    // a later ↻ on the scans' key at 3.86x is the newest: both show it, with the Bet's 2.84x said under it
    await sleep(1100);
    fs.writeFileSync(LOG + '.requote', '3.86');
    r = await call('POST', '/api/nba/novig-requote', { league: 'kalshinhl', wide: false, key: 'kalshi-0' });
    ok(r.s === 200 && r.j.row && r.j.row.slip_x === 3.86 && r.j.row.bet_seen && r.j.row.bet_seen.x === 2.84,
      `the ↻ answers 3.86x, the Bet's 2.84x beside it (${r.s} ${r.j.row && r.j.row.slip_x} ${JSON.stringify(r.j.row && r.j.row.bet_seen)})`);
    await sleep(5200);   // (the line caps are kept 5 seconds)
    const seenOk = e => !!e && e.x === 2.84 && e.scan_x === 3.86;
    for (const when of ['after it', 'after a restart']) {
      if (when === 'after a restart') {   // the Bet's offer is kept in the state directory (bet_seen.json)
        await sleep(500); srv.kill(); await sleep(500); srv = boot(); await up();
      }
      g = await get();
      ok(g.c && g.c.books.kalshi.x === 3.86 && seenOk(g.c.books.kalshi.seen), `${when}: Compare at 3.86x, the Bet's offer marked (${g.c && JSON.stringify(g.c.books.kalshi)})`);
      ok(g.k && g.k.slip_x === 3.86 && seenOk(g.k.bet_seen), `${when}: the Kalshi tab at 3.86x, marked (${g.k && JSON.stringify(g.k.bet_seen)})`);
      ok(capsOf(cmp)[0] === capsOf(tab)[0] && capsOf(cmp)[0] === want0, `${when}: one line max on both: $${capsOf(cmp)} / $${capsOf(tab)} (want $${want0})`);
    }
    // The pages in Chromium: the same "line max $174" on Compare and on the Kalshi NHL tab, and the Bet's price said
    // under the slip on both
    const { chromium } = require('playwright');
    const browser = await chromium.launch();
    try {
      for (const [name, url, ls, held] of [['Compare', '/best.html', ['bestBoard', { sport: 'nhl', minev: -100 }]],
                                     ['the Kalshi tab', '/nba_scan.html?kalshi', ['nbaKalshiScan', { league: 'kalshinhl', minev: -100 }]],
                                     ['Compare at Min EV 3', '/best.html', ['bestBoard', { sport: 'nhl', minev: 3 }], true],
                                     ['the Kalshi tab at Min EV 3', '/nba_scan.html?kalshi', ['nbaKalshiScan', { league: 'kalshinhl', minev: 3 }], true]]) {
        const page = await browser.newPage();
        const errs = [];
        page.on('pageerror', e => errs.push(e.message));
        await page.addInitScript(([sk, ok_, k, v]) => { localStorage.setItem('cardsOpen', 'all'); localStorage.setItem('nbaScanKey', sk); localStorage.setItem('nbaScanKalshiKey', ok_);
          localStorage.setItem(k, JSON.stringify(v)); }, [SCAN, OWNER, ls[0], ls[1]]);
        await page.goto(`http://127.0.0.1:${PORT}${url}`);
        await page.waitForFunction(() => /line max/.test(document.body.innerText), null, { timeout: 20000 }).catch(() => {});
        if (held) {
          // a slip with money on it, under Min EV, on a card with plays: listed on both pages, not folded away (Max, 12-10:
          // the Kalshi tab had "In: $99.96 at +322" on it, Compare had folded it; 12-15: "I want to know my play vs these")
          await page.waitForFunction(() => /In: \$99\.96/.test(document.body.innerText), null, { timeout: 20000 }).catch(() => {});
          const t = await page.innerText('body');
          ok(/Panarin 1\+ G\s*·?\s*Laferriere 1\+ AST/i.test(t) && /In: \$99\.96/.test(t),   // (the legs a line each now, no dot between)
             `${name}: the slip with $99.96 in on it is on the card, unfolded`);
          ok(!errs.length, `${name}: no page error ${errs.join(' | ')}`);
          await page.close();
          continue;
        }
        for (const b of await page.$$('.belowtg')) await b.click().catch(() => {});   // the slips under Min EV shown
        await sleep(500);
        const txt = await page.innerText('body');
        // the page is the owner's: his unit ($250, the server's cap's own; utils/fmt.js unitNow)
        const wantP = Math.round(want0 * 250 / 250).toLocaleString('en-US');
        ok(new RegExp('line max \\$' + wantP + '\\b').test(txt), `${name}: line max $${wantP}, the owner's unit (${(txt.match(/line max \$[\d,]+/g) || []).join(', ')})`);
        ok(/⚠ Bet offered \+184/.test(txt) && /scan \+286/.test(txt), `${name}: "⚠ Bet offered +184 … · scan +286" under the slip`);
        ok(!errs.length, `${name}: no page error ${errs.join(' | ')}`);
        await page.close();
      }
    } finally { await browser.close(); }
  } catch (e) {
    fails++; console.log('FAIL ' + e.stack);
  } finally {
    if (srv) { if (fails) console.log(srv.out.slice(-3000)); srv.kill(); }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
  console.log(fails ? `${fails} BET SEEN CHECK(S) FAILED` : 'ALL BET SEEN CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
