// Polymarket's results onto kept bets (nvPolySync), against a stand-in for scan_polymarket.py --history
// (scripts/fixtures/poly_history_stub.py). No network, no real key. Max, 12-4: "Poly not auto grading".
const { spawn } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const ROOT = path.join(__dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-')), PORT = 3917, SCAN = 'scanpass1', OWNER = 'ownerpass1';
const at = Date.now() - 86400000, starts = Date.now() - 6 * 3600000;
const bet = (id, o) => Object.assign({ id, book: 'polymarket', via: 'button', board: 'polynfl', lg: 'nfl', at, stake: 50, x: 3.47, starts, legs: [], player: 'P', label: 'L', row: null }, o);
const L0 = {
  'pb:caoc-A:1': bet('pb:caoc-A:1', { combo: 'caoc-A', res: 'lost', pnl: -50, settled: Date.now(), graded: 'hand' }),          // hand Lost, account won
  'n:abc12345': bet('n:abc12345', { via: 'note', combo: 'caoc-OLD', row: { book: 'polymarket', legs: [{ id: 'm-1' }, { id: 'm-2', sell: true }] } }),   // other symbol, same markets
  'pb:caoc-C:1': bet('pb:caoc-C:1', { combo: 'caoc-C', res: 'won', pnl: 123.5, graded: 'hand' }),                              // sold first: the hand result stands
  'pb:caoc-D:1': bet('pb:caoc-D:1', { combo: 'caoc-D', res: 'lost', pnl: -50, graded: 'export' }),                             // the file's result stands
  'pb:caoc-F:1': bet('pb:caoc-F:1', { combo: 'caoc-F', res: 'void', pnl: 0, graded: 'polymarket' }),                       // a wrong Void from the account: now lost
  'pb:caoc-G:1': bet('pb:caoc-G:1', { combo: 'caoc-G', res: 'void', pnl: 0, graded: 'polymarket' }),                       // a Void the account no longer gives: taken off
  'pb:caoc-E:1': bet('pb:caoc-E:1', { combo: 'caoc-E' }),                                                                     // waiting: lost
};
fs.writeFileSync(path.join(dir, 'bet_ledger.json'), JSON.stringify(L0));
const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: path.join(__dirname, 'fixtures', 'poly_history_stub.py'), NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER,
  KALSHI_KEY_ID: 'K-1234', KALSHI_PRIVATE_KEY: 'pem', POLYMARKET_KEY_ID: 'p', POLYMARKET_SECRET_KEY: 's' });
for (const k of ['DATABASE_URL', 'HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'KALSHI_VAULT_KEY']) delete env[k];
const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; p.stdout.on('data', c => { out += c; }); p.stderr.on('data', c => { out += c; });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const get = async q => (await (await fetch(`http://127.0.0.1:${PORT}/api/nba/bet-ledger${q}`, { headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER } })).json());
(async () => {
  let fail = 0;
  const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };
  for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); break; } catch (_) { await sleep(200); } }
  await get('?settle=1'); await sleep(500);
  const B = Object.fromEntries(((await get('')).bets || []).map(b => [b.id, b]));
  const s = id => B[id] ? `${B[id].res} ${B[id].graded} ${B[id].pnl}` : 'missing';
  ok(B['pb:caoc-A:1'] && B['pb:caoc-A:1'].res === 'won' && B['pb:caoc-A:1'].graded === 'polymarket' && B['pb:caoc-A:1'].pnl === 123.5, 'hand Lost replaced by the account\'s win: ' + s('pb:caoc-A:1'));
  ok(B['n:abc12345'] && B['n:abc12345'].res === 'lost' && B['n:abc12345'].graded === 'polymarket', 'note with another symbol matched by its markets: ' + s('n:abc12345'));
  ok(!B['ps:caoc-B'], 'no second entry for that combo');
  ok(B['pb:caoc-C:1'] && B['pb:caoc-C:1'].res === 'won' && B['pb:caoc-C:1'].graded === 'hand', 'sold combo keeps the hand result: ' + s('pb:caoc-C:1'));
  ok(B['pb:caoc-D:1'] && B['pb:caoc-D:1'].res === 'lost' && B['pb:caoc-D:1'].graded === 'export', 'export result stands: ' + s('pb:caoc-D:1'));
  ok(B['pb:caoc-F:1'] && B['pb:caoc-F:1'].res === 'lost' && B['pb:caoc-F:1'].graded === 'polymarket' && B['pb:caoc-F:1'].pnl === -50, 'a Void the account gave before follows its result now: ' + s('pb:caoc-F:1'));
  ok(B['pb:caoc-G:1'] && !B['pb:caoc-G:1'].res && !B['pb:caoc-G:1'].graded, 'a Void with no result from the account any more is taken off: ' + s('pb:caoc-G:1'));
  ok(B['pb:caoc-E:1'] && B['pb:caoc-E:1'].res === 'lost' && B['pb:caoc-E:1'].graded === 'polymarket', 'waiting bet graded: ' + s('pb:caoc-E:1'));
  console.log((out.match(/\[ledger\] Polymarket history read.*/g) || []).join('\n'));
  p.kill(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  console.log(fail ? `FAIL (${fail})` : 'PASS');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAIL ' + e.message + '\n' + out.slice(-2000)); p.kill(); process.exit(1); });
