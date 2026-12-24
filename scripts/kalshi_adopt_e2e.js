// End to end: a Kalshi price asked off another book's NBA slip goes on Kalshi's NBA board, so the Kalshi tab lists it and
// Compare's Bet can buy it (Max, 12-10: Klay Thompson 15+ PTS · 4+ 3PM at Kalshi +183 from a Rescan, "Not showing up on
// Kalshi tab. And no Kalshi bet button"). The twin of poly_adopt_e2e.js. A real server.js, a stand-in for every Python
// script (scripts/fixtures/kalshi_group_stub.py), a Novig NBA board saved in a temporary state directory. No network,
// no real key. Fetch PM on the Novig slip gets a Kalshi price with its markets: the slip goes on the Kalshi NBA board
// (nvKalshiAdopt), Compare's line for it names that board, and Kalshi's Bet buys that row's markets. A slip of two
// teammates is left as it was. A slip of one game's lines (a team total and a first-half total) is adopted too (12-10).
// Expected final line: "ALL KALSHI ADOPT CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kalshi-adopt-'));
const LOG = path.join(dir, 'stub.log');
const PORT = 20000 + Math.floor(Math.random() * 12000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const now = Date.now(), starts = now + 3 * 3600e3;
const U = n => `0000000${n}-aaaa-4bbb-8ccc-00000000000${n}`;
const nvRow = (key, player, n, extra) => Object.assign({ key, type: 'row', player, team: 'MIA', label: '15+ PTS · 4+ 3PM', j: 0.386, fair_x: 2.59, r: 0.89,
  slip_x: 2.82, ev: 0.09, qk: 0.5, wager: 125, at: now / 1000, starts,
  legs: [{ id: U(n), stat: 'pts', line: 14.5, side: 'over', p: 0.472, fair: 112, text: '15+ PTS' },
         { id: U(n + 1), stat: 'tpm', line: 3.5, side: 'over', p: 0.452, fair: 121, text: '4+ 3PM' }] }, extra || {});
fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({
  'nba:0': { started: now, finished: now, total: 3, done: 3, rows: [nvRow('klay', 'Klay Thompson', 1), nvRow('mates1', 'A One + B Two', 3, { kind: 'mates' }),
    // a slip of one game's own lines (Max, 12-10: a Novig DAL team total + 1H total at Kalshi +209 with "Open on Kalshi")
    nvRow('dalgame', 'POR @ DAL', 5, { kind: 'game', build: 'game', team: 'NBA', label: 'DAL team total Over 112.5 · POR @ DAL 1H Under 116.5', r: 0.55,
      legs: [{ id: U(5), stat: 'tt', line: 112.5, side: 'over', p: 0.535, fair: -115, text: 'DAL team total Over 112.5', lk: 'tt|DAL|112.5' },
             { id: U(6), stat: 'h1tot', line: 116.5, side: 'under', p: 0.52, fair: -108, text: 'POR @ DAL 1H Under 116.5', lk: 'h1over||116.5~n' }] })] } }));
const T1 = 'KXNBAPTS-26DEC10MIATOR-KTHOMPSON-15', T2 = 'KXNBA3PT-26DEC10MIATOR-KTHOMPSON-4', EV1 = 'KXNBAPTS-26DEC10MIATOR', EV2 = 'KXNBA3PT-26DEC10MIATOR';
const books = () => JSON.stringify({ books: { kalshi: { x: 2.83, yes: 0.345, combo: 'KXMVE-STUB-1', at: now / 1000,
  legs: [{ id: T1, event: EV1, yes: true }, { id: T2, event: EV2, yes: true }] } } });

function boot() {
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: LOG, STUB_SECS: '1', STUB_BETOK: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: 'owner-poly', POLYMARKET_SECRET_KEY: 'owner-secret', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '' });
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
  let j = null; try { j = JSON.parse(t); } catch (_) { j = { text: t }; }
  return { s: r.status, j, t };
}
const runs = () => fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
const line = (b, who) => b.j.rows.find(r => r.player === who);

(async () => {
  let srv;
  try {
    srv = boot();
    await up();
    let r = await call('GET', '/api/nba/best?sport=nba');
    ok(r.s === 200 && line(r, 'Klay Thompson') && !line(r, 'Klay Thompson').books.kalshi, 'Compare: Klay\'s slip, no Kalshi price yet');

    // ---- 1. Fetch PM: a Kalshi price with its markets goes on the Kalshi NBA board ----
    fs.writeFileSync(LOG + '.books', books());
    r = await call('POST', '/api/nba/books-fetch', { league: 'nba', wide: false, key: 'klay' });
    ok(r.s === 200, 'Fetch PM on the Novig slip answered (' + r.s + ' ' + (r.j.error || '') + ')');
    r = await call('GET', '/api/nba/best?sport=nba');
    const k = line(r, 'Klay Thompson') && line(r, 'Klay Thompson').books.kalshi;
    const KEY = `${T1}:yes,${T2}:yes`;
    ok(k && k.x === 2.83 && k.board === 'kalshinbaall' && k.key === KEY,
      'Compare\'s Kalshi price now names the Kalshi board\'s row (the Bet button\'s board and key): ' + JSON.stringify(k && { board: k.board, key: k.key }));
    ok(line(r, 'Klay Thompson').board === 'nba', 'the line\'s fair value is still the Novig row\'s');
    r = await call('GET', '/api/nba/novig-scan?league=kalshinbaall&min=-100');
    const row = (r.j.rows || []).find(x => x.key === KEY);
    ok(row && row.book === 'kalshi' && row.legs[0].id === T1 && row.legs[1].event === EV2 && row.legs.every(L => L.yes === true) && row.legs[0].nv === U(1) &&
      Math.abs(row.ev - (0.386 * 2.83 - 1)) < 1e-9 && row.quote === 0.345,
      'the row on the Kalshi tab: Kalshi\'s markets, Novig\'s ids, EV at the Novig fair value');

    // ---- 2. Bet: Kalshi's markets are what is bought ----
    fs.writeFileSync(LOG, '');
    r = await call('POST', '/api/nba/kalshi-bet', { league: k.board, wide: false, key: k.key, stake: 50, x: k.x });
    const bet = runs().find(x => x.args.includes('--bet'));
    ok(r.s === 200 && r.j.bet && r.j.bet.side === 'yes', 'Kalshi\'s Bet on it went through (' + r.s + ' ' + (r.j.error || '') + ')');
    ok(bet && bet.script === 'scan_kalshi.py' && JSON.stringify(bet.legs.map(x => x[0])) === JSON.stringify([T1, T2]),
      'scan_kalshi.py --bet was given the Kalshi markets: ' + JSON.stringify(bet && bet.legs));

    // ---- 3. two teammates' slip is not put on the board (the Bet re-reads one player's props) ----
    r = await call('POST', '/api/nba/books-fetch', { league: 'nba', wide: false, key: 'mates1' });
    r = await call('GET', '/api/nba/novig-scan?league=kalshinbaall&min=-100');
    ok((r.j.rows || []).filter(x => x.adopted).length === 1, 'a teammates slip: no board row made for it');

    // ---- 4. a slip of one game's lines: on the Kalshi board too, keyed as Kalshi's pass keys it, and bought ----
    const G1 = 'KXNBATEAMTOTAL-26DEC10PORDAL-DAL112', G2 = 'KXNBA1HTOTAL-26DEC10PORDAL-116', GE1 = 'KXNBATEAMTOTAL-26DEC10PORDAL', GE2 = 'KXNBA1HTOTAL-26DEC10PORDAL';
    fs.writeFileSync(LOG + '.books', JSON.stringify({ books: { kalshi: { x: 3.09, yes: 0.31, combo: 'KXMVE-STUB-2', at: now / 1000,
      legs: [{ id: G1, event: GE1, yes: true }, { id: G2, event: GE2, yes: false }] } } }));
    r = await call('POST', '/api/nba/books-fetch', { league: 'nba', wide: false, key: 'dalgame' });
    ok(r.s === 200, 'Fetch PM on the Novig game slip answered (' + r.s + ' ' + (r.j.error || '') + ')');
    const GKEY = `${G1},${G2}:n`;
    r = await call('GET', '/api/nba/best?sport=nba');
    const gk = line(r, 'POR @ DAL') && line(r, 'POR @ DAL').books.kalshi;
    ok(gk && gk.x === 3.09 && gk.board === 'kalshinbaall' && gk.key === GKEY,
      'Compare\'s Kalshi price on the game slip names the Kalshi row (Bet, not "Open on Kalshi"): ' + JSON.stringify(gk && { board: gk.board, key: gk.key }));
    r = await call('GET', '/api/nba/novig-scan?league=kalshinbaall&min=-100');
    const grow = (r.j.rows || []).find(x => x.key === GKEY);
    ok(grow && grow.kind === 'game' && grow.legs[0].nv === U(5) && grow.legs[1].yes === false && grow.legs[1].side === 'under' && grow.legs[1].lk === 'h1over||116.5~n' &&
      Math.abs(grow.ev - (0.386 * 3.09 - 1)) < 1e-9, 'the game row on the Kalshi tab: Kalshi\'s markets, Novig\'s outcome ids, the line keys kept');
    fs.writeFileSync(LOG, '');
    r = await call('POST', '/api/nba/kalshi-bet', { league: gk.board, wide: false, key: gk.key, stake: 50, x: gk.x });
    const gbet = runs().find(x => x.args.includes('--bet'));
    ok(r.s === 200 && gbet && JSON.stringify(gbet.legs.map(x => x[0])) === JSON.stringify([G1, G2]),
      'Kalshi\'s Bet on the game slip buys its Kalshi markets (' + r.s + ' ' + (r.j.error || '') + '): ' + JSON.stringify(gbet && gbet.legs));
    fs.unlinkSync(LOG + '.books');

    ok(!/owner-secret|owner pem/.test(srv.out), 'the server log shows no key');
  } catch (e) {
    fails++; console.log('FAIL ' + (e && e.stack || e));
    if (srv) console.log('--- server log (tail) ---\n' + srv.out.split('\n').slice(-30).join('\n'));
  } finally {
    if (srv) srv.kill();
    await sleep(300);
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); } catch (_) {}
  }
  console.log(fails ? `\n${fails} KALSHI ADOPT CHECK(S) FAILED` : '\nALL KALSHI ADOPT CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
