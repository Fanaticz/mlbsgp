// A Kalshi bet cashed out before its game is closed at what it sold for (Max, 12-21, three Keaton Wagler Unders still
// open in the ledger after he sold one: "i cashed out on a bet. i would like those to cancel out. i really only lost
// $10 or whatever it was"). server.js nvKalshiSold: a kept bet whose combo the account no longer holds, its game not
// played, takes Kalshi's realized P&L less fees (scan_kalshi.py --sold) as res "sold". It is then out of the bets by leg,
// the game's list of bets and My bets, and Bet history says "Sold". A real server.js, a stand-in for the Python scripts
// (scripts/fixtures/kalshi_group_stub.py), no network, no key.
// Expected final line: "ALL KALSHI SOLD CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksold-')), PORT = 20000 + Math.floor(Math.random() * 12000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1', sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what, got) => { if (!c) { fails++; console.log('FAIL ' + what + (got !== undefined ? ': ' + JSON.stringify(got) : '')); } else console.log('ok   ' + what); };
const now = Date.now(), H = 3600e3, W = 'Keaton Wagler';
const mk = (t, stake, n, legs, at, starts) => ({ id: 'kb:' + t + ':' + at, via: 'button', book: 'kalshi', board: 'kalshinbaall', lg: 'nba', team: 'LAC', game: '26DEC21DENLAC', player: W, ticker: t, stake, x: 3, contracts: n, at,
  starts: starts || now + 3 * H, p0: 0.35, label: legs.map(L => L.text).join(' · '), legs });
const P = l => ({ stat: 'pts', line: l, side: 'under', text: 'under ' + (l + 0.5) + ' points' }), A = { stat: 'ast', line: 3.5, side: 'under', text: 'under 4 assists' }, T = { stat: 'tpm', line: 2.5, side: 'under', text: 'under 3 threes' };
const bets = [mk('KXMVE-A', 250, 640, [P(14.5), A], now - H), mk('KXMVE-B', 250, 880, [P(9.5), T], now - H), mk('KXMVE-C', 100, 460, [P(9.5), A], now - H),
  mk('KXMVE-D', 60, 200, [P(9.5), T], now - 2 * H), mk('KXMVE-D', 40, 130, [P(9.5), T], now - H),   // one combo bought twice, sold
  mk('KXMVE-E', 80, 200, [P(20.5), A], now - 9 * H, now - 3 * H)];                                    // its game played: the settlements' to say
fs.writeFileSync(path.join(dir, 'bet_ledger.json'), JSON.stringify(Object.fromEntries(bets.map(b => [b.id, b]))));
const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'), STUB_SECS: '1',
  NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', LEG_REFRESH: '0', PUSH: '0', BOOK_PRICES: '0',
  STUB_POS: JSON.stringify([{ ticker: 'KXMVE-A', contracts: 640, cost: 250, fees: 2, title: 'a', legs: [] }]),
  // B: sold for $8.50 less than it cost, $1.50 of fees. D: both buys together. C: off the account, but Kalshi lists no sale of it.
  STUB_SOLD: JSON.stringify([{ ticker: 'KXMVE-B', pnl: -8.5, fees: 1.5 }, { ticker: 'KXMVE-D', pnl: 12, fees: 2 }, { ticker: 'KXMVE-E', pnl: -30, fees: 1 }, { ticker: 'KXMVE-Z', pnl: 5, fees: 0 }]) });
for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'DATABASE_URL']) delete env[k];
fs.chmodSync(STUB, 0o755);
const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; srv.stdout.on('data', c => { log += c; }); srv.stderr.on('data', c => { log += c; });
const get = async u => { const r = await fetch(`http://127.0.0.1:${PORT}${u}`, { headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER } }); return r.json(); };
(async () => {
  for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); break; } catch (_) { await sleep(200); } }
  const before = await get('/api/nba/bet-ledger?notes=1');
  ok(before.legs['keatonwagler|pts|under'] === 780, 'before the account is read: every bet counts on his points Under, $780', before.legs);
  await get('/api/nba/kalshi-positions');            // the account's list: only A is held
  const mid = await get('/api/nba/bet-ledger?notes=1');   // out of the caps at once (nvKHeldShare), and the sale is asked for
  ok(mid.legs['keatonwagler|pts|under'] === 250, 'the list read: only the held bet counts, $250', mid.legs);
  let led = null;
  for (let i = 0; i < 40; i++) { await sleep(300); led = JSON.parse(fs.readFileSync(path.join(dir, 'bet_ledger.json'), 'utf8')); if (Object.values(led).some(b => b.res === 'sold')) break; }
  const by = t => Object.values(led).filter(b => b.ticker === t);
  const B = by('KXMVE-B')[0], D = by('KXMVE-D'), C = by('KXMVE-C')[0], A0 = by('KXMVE-A')[0], E = by('KXMVE-E')[0];
  ok(B.res === 'sold' && B.pnl === -10 && B.graded === 'kalshi' && B.settled > 0, 'the sold bet is closed at what it sold for: -$10 (Kalshi\'s -$8.50 less $1.50 of fees)', B);
  ok(D.every(b => b.res === 'sold') && D.map(b => b.pnl).sort((a, b) => a - b).join() === '4,6', 'a combo bought twice and sold: +$10 split by stake, $6 and $4', D.map(b => b.pnl));
  ok(!A0.res && !A0.settled, 'the bet still held is left open');
  ok(!C.res, 'a bet off the account that Kalshi lists no sale of is left as it is (out of the caps all the same)');
  ok(!E.res, 'a bet whose game was played is the settlements\' to grade, not this');
  const after = await get('/api/nba/bet-ledger?notes=1');
  ok(after.legs['keatonwagler|pts|under'] === 250 && after.legs['keatonwagler|ast|under'] === 250 && !after.legs['keatonwagler|tpm|under'], 'the caps after: $250 on his points and assists Unders, nothing on the threes', after.legs);
  ok(/\[ledger\] sold on Kalshi: 4 kept bets off the account, 3 closed/.test(log), 'said in the log', log.split('\n').filter(l => /sold/.test(l)));
  const page = fs.readFileSync(path.join(ROOT, 'public', 'bet_review.html'), 'utf8');
  ok(/b\.res === "sold" \? `<span class="\$\{b\.pnl >= 0 \? "pos" : "neg"\}"[^`]*>Sold \$\{sgn\(b\.pnl \|\| 0\)\}/.test(page) && /if \(b\.res === "sold"\) \{ s\.sn\+\+; s\.sin \+= b\.stake; s\.pnl \+= b\.pnl \|\| 0; \}/.test(page), 'Bet history says "Sold" with the dollars, and counts them in the total, no win or loss');
  ok(!/owner pem|OWNERKEY-1234/.test(log), 'no key in the log');
  srv.kill(); try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); } catch (_) { /* a temp dir */ }
  console.log(fails ? `${fails} FAILED` : 'ALL KALSHI SOLD CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); srv.kill(); process.exit(1); });
