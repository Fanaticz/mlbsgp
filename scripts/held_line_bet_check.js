// A held Kalshi bet on a game's own lines that no board has a row of (Max, 2027-01-01, "Weird match": PHI -11.5 with the
// 1Q Over 60.5, listed on the 76ers card as "Philadelphia wins by 12+ PTS / 61+ PTS", no quarter, no fair, no EV, between
// two bets of his that read right; the board had 1Q Over 58.5 with PHI -11.5).
// Part 1: server.js nvKline / nvKlineWords (the market's ticker in the boards' words, every league, both sides),
// nvKposWords with a game line beside a player's leg, nvLineTwin and nvLineTwinAt (the same game's slip at other
// numbers, its joint moved to the bet's own markets), lifted out with vm.
// Part 2: a real server.js with the stand-in for every Python script (scripts/fixtures/kalshi_group_stub.py): My bets and
// the cards' list of a game's bets both have the bet in words with its fair value.
// No network, no real key. Expected final line: "ALL HELD LINE BET CHECKS PASS"
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
let fails = 0;
const ok = (c, what, got) => { if (!c) fails++; console.log((c ? 'ok   ' : 'FAIL ') + what + (c || got === undefined ? '' : ': ' + JSON.stringify(got))); };
const LEG_FAIR = require('../legFair.js');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error('not found: ' + a); return src.slice(i, j); };
const line = a => cut(a, '\n') + '\n', BOARDS = new Map();
const ctx = { NV_BOARDS: BOARDS, LEG_FAIR, nvKalshi: l => String(l).startsWith('kalshi'), nvPoly: l => String(l).startsWith('kalshipoly'), NV_PY_LEAGUE: l => l };
vm.createContext(ctx);
vm.runInContext(cut('const NV_KSTAT = ', '// The same for a tracker') + line('const nvKLeague = ') + line('const nvAmerOf = ') + line('const nvLastCode = ') + line('const nvKevent = ') +
  cut('// A Kalshi combo in words', '// A player combo nvKposWords') + '\nObject.assign(this, { nvKline, nvKlineWords, nvKposWords, nvLineTwin, nvLineTwinAt });', ctx);

console.log('1. words');
const EV = '27JAN01PHIMIL', w = (id, side, said) => (ctx.nvKline({ id, side: side || 'yes' }, said) || {}).text || null;
for (const [id, side, want] of [
  [`KXNBASPREAD-${EV}-PHI12`, 'yes', 'PHI -11.5'], [`KXNBASPREAD-${EV}-PHI12`, 'no', 'MIL +11.5'], [`KXNBA1QTOTAL-${EV}-61`, 'yes', 'Over 60.5 1Q'], [`KXNBA1HTOTAL-${EV}-116`, 'no', 'Under 115.5 1H'],
  [`KXNBATOTAL-${EV}-225`, 'yes', 'Over 224.5'], [`KXNBATEAMTOTAL-${EV}-MIL110`, 'yes', 'MIL team total Over 109.5'], [`KXNBA1HSPREAD-${EV}-PHI6`, 'no', 'MIL +5.5 1H'],
  [`KXNBAGAME-${EV}-PHI`, 'yes', 'PHI moneyline'], [`KXNBAGAME-${EV}-PHI`, 'no', 'MIL moneyline'], [`KXNBA1H-${EV}-PHI`, 'yes', 'PHI 1H moneyline'], [`KXNBA1H-${EV}-PHI`, 'no', 'PHI not to win 1H'],
  ['KXNFLGAME-27JAN02WASJAC-JAC', 'yes', 'JAX moneyline'], ['KXNFLSPREAD-27JAN02WASJAC-JAC4', 'no', 'WSH +3.5'], ['KXNFL1QTOTAL-27JAN02WASJAC-10', 'yes', 'Over 9.5 1Q'],
  ['KXNHLSPREAD-27JAN02DETNJ-DET2', 'yes', 'DET -1.5'], ['KXNHLTOTAL-27JAN02DETNJ-6', 'no', 'Under 5.5'], ['KXNCAAMBSPREAD-27JAN02DUKEUNC-DUKE5', 'no', 'UNC +4.5'], ['KXNCAAF1HTOTAL-27JAN01FLANEB-28', 'yes', 'Over 27.5 1H'],
  [`KXNBAPTS-${EV}-PHITMAXEY0-25`, 'yes', null], [`KXNBA2D-${EV}-PHIJEMBIID21`, 'yes', null], ['KXNFLFIRSTTDTEAM-27JAN02WASJAC-JAC', 'yes', null], ['KXBTC15M-27JAN01-50', 'yes', null]])
  ok(w(id, side) === want, `${id} ${side}: ${want}`, w(id, side));
ok(w(`KXNBASPREAD-${EV}-PHI12`, 'yes', 'yes Philadelphia wins by over 11 Points') === 'PHI -11' && w(`KXNBASPREAD-${EV}-PHI12`, 'yes', 'yes Philadelphia wins by over 3.5 Points') === 'PHI -11.5', 'the title’s own number where it is the ticker’s line, else the ticker’s');
const leg = (id, side) => ({ id, side: side || 'yes' }), SP = `KXNBASPREAD-${EV}-PHI12`, T = n => `KXNBA1QTOTAL-${EV}-${n}`;
const HELD = { ticker: 'KXMVE-PHI', contracts: 487.87, cost: 94.9, fees: 5.07, title: 'yes Philadelphia wins by over 11.5 Points,yes Over 60.5 points', legs: [leg(SP), leg(T(61))] };
ok(ctx.nvKlineWords(HELD) === 'PHI -11.5 · Over 60.5 1Q', 'his bet: PHI -11.5 · Over 60.5 1Q', ctx.nvKlineWords(HELD));
ok(ctx.nvKposWords(HELD) === '', 'a combo of game lines alone is not sent to the pages in those words (they name no game)');
const MIX = { title: 'no Daniss Jenkins: 25+,yes San Antonio wins by over 9.5 points', legs: [leg('KXNBAPRA-27JAN01SASDET-DETDJENKINS24-25', 'no'), leg('KXNBASPREAD-27JAN01SASDET-SAS10')] };
ok(ctx.nvKposWords(MIX) === 'Daniss Jenkins under 25 PRA · SAS -9.5', 'a player’s leg beside a game line: both in words', ctx.nvKposWords(MIX));

console.log('2. the slip at other numbers');
const now = Date.now(), starts = now + 5 * 3600e3, L = (id, text, lk, stat, ln, p, more) => Object.assign({ id, text, lk, stat, line: ln, side: 'over', yes: true, p, event: id.slice(0, id.lastIndexOf('-')), nv: 'nv-' + id, ex: { polymarket: { id: 'pm-' + id, yes: true } }, read_at: now / 1000 }, more);
const phi = p => L(SP, 'PHI -11.5', 'cover|PHI|11.5', 'cover', -11.5, p), q1 = (n, p) => L(T(n), `Over ${n - 0.5} 1Q`, `q1over||${n - 0.5}`, 'q1tot', n - 0.5, p);
const row = (key, legs, j, more) => Object.assign({ key, book: 'kalshi', kind: 'game', player: 'PHI @ MIL', team: 'game', game: 'PHI @ MIL', label: legs.map(x => x.text).join(' · '), legs, j, fair_x: 1 / j, r: 0.2, at: now / 1000 - 60, starts, slip_x: 3.9, combo: 'KXMVE-' + key, ev: 0.1 }, more);
const R59 = row('r59', [q1(59, 0.5), phi(0.5)], 0.29), R55 = row('r55', [q1(55, 0.66), phi(0.5)], 0.36, { at: now / 1000 });
const OTHER = row('dal', [L('KXNBA1QTOTAL-27JAN01DALHOU-61', 'Over 60.5 1Q', 'q1over||60.5', 'q1tot', 60.5, 0.5), L('KXNBASPREAD-27JAN01DALHOU-HOU12', 'HOU -11.5', 'cover|HOU|11.5', 'cover', -11.5, 0.5)], 0.3, { player: 'DAL @ HOU' });
const put = (...rs) => { BOARDS.clear(); BOARDS.set('kalshinbagame:0', { rows: new Map(rs.map(r => [r.key, r])) }); };
put(R55, R59, OTHER);
let t = ctx.nvLineTwin(HELD);
ok(t && t.row.twin === 'r59' && t.league === 'kalshinbagame', 'the nearest numbers, not the newest row nor another game’s', t && t.row.twin);
const M = t && t.row.legs[0];
ok(M && M.id === T(61) && M.line === 60.5 && M.text === 'Over 60.5 1Q' && M.lk === 'q1over||60.5' && M.twin === T(59) && !('nv' in M) && !('ex' in M), 'no slip has the 1Q Over 60.5: the leg moved to it, no other book’s 58.5 market left on it', M);
ok(t && t.row.legs[1].nv === 'nv-' + SP && t.row.label === 'Over 60.5 1Q · PHI -11.5' && t.row.combo === undefined && t.row.slip_x === undefined && R59.legs[0].line === 58.5, 'PHI -11.5 as the board has it; no price of the other slip’s; the board’s row untouched');
const xf = (a, b) => new Map([[T(61) + ':yes', { p: a }], [SP + ':yes', { p: b }]]);
let at = ctx.nvLineTwinAt(t, xf(0.42, 0.5));
// (r that gives 0.29 at 0.50 / 0.50 is 0.2487; the joint at it, 0.42 / 0.50, off price.py: 0.2492)
ok(at && Math.abs(at.row.j - 0.2492) < 0.0005 && at.row.legs[0].p === 0.42 && at.row.fair === Math.round(100 * (1 - at.row.j) / at.row.j), 'its fair: the joint moved to the legs’ own chances at the same correlation', at && at.row.j);
ok(ctx.nvLineTwinAt(t, xf(undefined, 0.5)) === null, 'a leg with no fair: none for the bet');
put(R59, row('r61', [q1(61, 0.42), L(`KXNBASPREAD-${EV}-PHI13`, 'PHI -12.5', 'cover|PHI|12.5', 'cover', -12.5, 0.46)], 0.23));
t = ctx.nvLineTwin(HELD);
ok(t && t.row.legs.every(x => x.nv) && t.row.legs.some(x => x.id === T(61)) && t.row.legs.some(x => x.id === SP), 'a market another slip has: that slip’s leg, with every book it is priced off', t && t.row.legs.map(x => [x.id, x.nv]));
ok(ctx.nvLineTwin({ legs: [leg(SP, 'no'), leg(T(61))] }) === null && ctx.nvLineTwin({ legs: [leg(SP), leg(T(61), 'no')] }) === null && ctx.nvLineTwin({ legs: [leg(SP), leg(`KXNBA1HTOTAL-${EV}-116`)] }) === null, 'the other side, or another kind of line: no twin');
put(R59);
BOARDS.set('kalshipolynbagame:0', { rows: new Map([['p', Object.assign({}, R59, { book: 'polymarket' })]]) });
ok(ctx.nvLineTwin(HELD).row.twin === 'r59', 'a Polymarket board is not looked at');

(async () => {
  try { await e2e(); } catch (e) { fails++; console.log('FAIL ' + e.stack); }
  console.log(fails ? fails + ' FAILED' : 'ALL HELD LINE BET CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
async function e2e() {
  console.log('3. a running server');
  const os = require('os'), { spawn } = require('child_process'), sleep = ms => new Promise(r => setTimeout(r, ms));
  const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py'), SCAN = 'scan-pass-1', OWNER = 'owner-pass-1', dir = fs.mkdtempSync(path.join(os.tmpdir(), 'held-line-'));
  // (no twin for the second: words alone)
  const LONE = { ticker: 'KXMVE-LONE', contracts: 300, cost: 95, fees: 5, title: 'yes Milwaukee over 109.5 points,no Over 224.5 points', legs: [leg(`KXNBATEAMTOTAL-${EV}-MIL110`), leg(`KXNBATOTAL-${EV}-225`, 'no')] };
  fs.chmodSync(STUB, 0o755);
  fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({ 'kalshinbagame:0': { started: now, finished: now, total: 1, done: 1, rows: [R59] } }));
  const port = require('./_port')();
  const env = Object.assign({}, process.env, { PORT: String(port), INJURY_REPORT: '0', NBA_DATA_DIR: dir, NOVIG_LIVE_DIR: '', PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'),
    STUB_SECS: '1', STUB_REVIEW: '1', STUB_LEGFAIR: '0.42', STUB_POS: JSON.stringify([HELD, LONE]), LEG_REFRESH: '0', NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', PIKKIT_SYNC_MIN: '', POS_REVIEW: '0' });
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const p = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; p.stdout.on('data', c => { log += c; }); p.stderr.on('data', c => { log += c; });
  const H = { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER, 'Content-Type': 'application/json' }, base = `http://127.0.0.1:${port}`;
  try {
    let up = false;
    for (let i = 0; i < 100 && !up; i++) { try { await fetch(base + '/'); up = true; } catch (_) { await sleep(200); } }
    ok(up, 'the server started');
    let bets = [];
    for (let i = 0; i < 20 && !bets.some(b => b.fresh); i++) {
      bets = (await (await fetch(base + '/api/nba/open-bets', { method: 'POST', headers: H, body: '{"bets":[]}' })).json().catch(() => ({}))).bets || [];
      if (!bets.some(b => b.fresh)) await sleep(700);
    }
    const b = bets.find(x => x.ticker === HELD.ticker), l = bets.find(x => x.ticker === LONE.ticker);
    if (!b) console.log(log.slice(-1500));
    ok(b && b.fresh && Math.abs(b.p - 0.2492) < 0.0005 && b.player === 'PHI @ MIL' && b.label === 'Over 60.5 1Q · PHI -11.5', 'My bets: his bet under PHI @ MIL with a fair value', b && [b.label, b.player, b.p, b.why]);
    ok(l && l.p === null && l.label === 'MIL team total Over 109.5 · Under 224.5', 'no slip of its kind on the boards: in words, no fair value made up', l && [l.label, l.p]);
    const g = ((await (await fetch(base + '/api/nba/bet-ledger?notes=1', { headers: H })).json()).games || []).find(x => x.t.includes('PHI')) || { bets: [] };
    const c = g.bets.find(x => x.tk === HELD.ticker), d = g.bets.find(x => x.tk === LONE.ticker);
    ok(c && c.l === 'Over 60.5 1Q · PHI -11.5' && Math.abs(c.p - 0.2492) < 0.0005 && c.usd === 99.97 && Math.abs(c.x - 4.88) < 0.005 && c.gm === 1 && c.ks === 'lk:cover|PHI|11.5\nlk:q1over||60.5', 'the card: the same words, fair, $99.97 at 4.88x', c);
    ok(d && d.l === 'MIL team total Over 109.5 · Under 224.5', 'the card: the other in words', g.bets);
  } finally { p.kill(); require('./_rmdir')(dir); }
}
