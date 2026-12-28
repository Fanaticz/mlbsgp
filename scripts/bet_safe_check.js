// Two ways a Bet went wrong with nothing said (the 12-28 audit; Max: "Fix all"). A real server.js and a stand-in for every
// Python script (each bet 1 s or 3 s); a full disk is made by a preload. No network, no real key.
//   - one press (one ticket) delivered twice, at once and later: one buy, the second answered as the first was, on Kalshi
//     and Polymarket, sent with soon or without; two tickets on one combo are two buys (Max, 12-26: "Open it all up")
//   - the state's disk full: a Bet is turned away before any money moves; room again, it goes in; a save that failed is in
//     the log once and in /api/nba/health until it goes in
// Expected final line: "ALL BET SAFE CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bet-safe-')), state = path.join(dir, 'state');
fs.mkdirSync(state);
const LOG = path.join(dir, 'stub.log'), CTL = path.join(dir, 'ctl.json'), PRE = path.join(dir, 'pre.js');
const PORT = 20000 + Math.floor(Math.random() * 12000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const ctl = o => { fs.writeFileSync(CTL + '.t', JSON.stringify(o)); fs.renameSync(CTL + '.t', CTL); };
const now = Date.now(), starts = now + 20 * 3600e3, j = 1 / 3;

// with CTL's full on, every write under the state directory ends ENOSPC ('some': the big ones alone, as on a disk nearly full)
fs.writeFileSync(PRE, `const fs = require('fs'), dir = process.env.NBA_DATA_DIR; const how = () => { try { return JSON.parse(rf(process.env.CTL, 'utf8')).full; } catch (_) { return null; } }, rf = fs.readFileSync;
const no = (f, t) => String(f).startsWith(dir) && (how() === 'all' || (how() === 'some' && /ledger/.test(f))), E = () => Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' });
const wf = fs.writeFile, ws = fs.writeFileSync, st = fs.statfsSync;
fs.writeFile = (f, t, o, cb) => { cb = cb || o; return no(f, t) ? setImmediate(() => cb(E())) : wf(f, t, typeof o === 'function' ? undefined : o, cb); };
fs.writeFileSync = (f, t, o) => { if (no(f, t)) throw E(); return ws(f, t, o); };
fs.statfsSync = (d, o) => (how() === 'room' ? Object.assign(st(d, o), { bavail: 3 }) : st(d, o));
globalThis.fetch = async () => { throw new Error('no network in a check'); };
`);
const mk = (book, n) => ({ key: `${book}-${n}`, type: 'row', book, id: 7, player: 'Jayden Daniels', team: 'WSH', label: `30+ att · ${20 + n}+ cmp`, r: 0.68, j, fair: 200, fair_x: 3, quote: 1 / 3.5, slip_x: 3.5,
  ev: j * 3.5 - 1, qk: 1.67, wager: 417, at: now / 1000 - 30, starts, combo: `${book}-C${n}`,
  legs: [['att', 29.5], ['cmp', 19.5 + n]].map(([stat, line]) => ({ id: `${book}-D-${stat}-${line}`, event: 'E1', stat, line, side: 'over', yes: true, p: 0.58, fair: -138, text: `${line + 0.5}+ ${stat}` })) });
const B = rows => ({ started: now, finished: now, total: rows.length, done: rows.length, rows });
fs.writeFileSync(path.join(state, 'novig_scan_boards.json'), JSON.stringify({ 'kalshinfl:0': B([0, 1, 2].map(n => mk('kalshi', n))), 'kalshipolynfl:0': B([0, 1, 2].map(n => mk('polymarket', n))) }));
fs.chmodSync(STUB, 0o755);
let srv, out = '';
async function start(extra) {
  out = '';
  srv = spawn(process.execPath, ['-r', PRE, 'server.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, { PORT: String(PORT), CTL, NBA_DATA_DIR: state, PYTHON: STUB,
    STUB_LOG: LOG, STUB_SECS: '1', STUB_BETOK: '1', NV_WARM: '0', NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: 'poly-key', POLYMARKET_SECRET_KEY: 'poly-secret', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', LEG_REFRESH: '0', NOVIG_LIVE: '0', KALSHI_LIVE: '0', POLY_LIVE: '0', PX_LIVE: '0' }, extra) });
  srv.stdout.on('data', c => { out += c; }); srv.stderr.on('data', c => { out += c; });
  for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/healthz`); return; } catch (_) { await sleep(100); } }
}
const stop = () => new Promise(r => { srv.on('exit', r); srv.kill(); });
async function call(url, body) {
  const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method: body ? 'POST' : 'GET', headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  return { s: r.status, j: await r.json().catch(() => ({})) };
}
const bets = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').split('\n').filter(l => /"--bet"/.test(l)).length : 0);
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < (ms || 5000)) { if (await f()) return true; await sleep(100); } return false; };
const guard = async () => (await call('/api/nba/health')).j.guard;

(async () => {
  try {
    ctl({}); fs.writeFileSync(LOG + '.slowbet', '');
    await start({ INJURY_REPORT: '0' });
    let T = 0;
    for (const [url, league, book] of [['/api/nba/kalshi-bet', 'kalshinfl', 'kalshi'], ['/api/nba/poly-bet', 'kalshipolynfl', 'polymarket']]) for (const soon of [true, false]) {
      const press = (n, t) => call(url, { league, wide: false, key: `${book}-${n}`, stake: 100, x: 3.5, soon, ticket: 'ticket-number-' + t }), say = `${book}${soon ? '' : ', without soon'}`;
      let b0 = bets(), t = ++T;
      const two = await Promise.all([press(0, t), sleep(300).then(() => press(0, t))]);
      ok(bets() - b0 === 1 && two.every(r => r.s === 200 && r.j.bet) && JSON.stringify(two[0].j) === JSON.stringify(two[1].j), `${say}: one press delivered twice buys once, both told the same (${bets() - b0} bought)`);
      const late = await press(0, t);
      ok(bets() - b0 === 1 && late.s === 200 && late.j.bet, `${say}: and once more after it has ended: still one`);
      b0 = bets();
      const both = await Promise.all([press(1, ++T), press(1, ++T)]);
      ok(bets() - b0 === 2 && both.every(r => r.s === 200 && r.j.bet), `${say}: two presses on one combo are two bets`);
    }
    const r404 = [await call('/api/nba/kalshi-bet', { league: 'kalshinfl', key: 'gone', stake: 9, x: 3, ticket: 'ticket-for-nothing' }), await call('/api/nba/kalshi-bet', { league: 'kalshinfl', key: 'gone', stake: 9, x: 3, ticket: 'ticket-for-nothing' })];
    ok(r404.every(r => r.s === 404 && r.j.error), 'a press turned away is turned away the same the second time');
    fs.rmSync(LOG + '.slowbet');
    ok((await guard()).saveFail === null, 'health: no failed save');

    const bet = (book, n) => call(`/api/nba/${book === 'kalshi' ? 'kalshi' : 'poly'}-bet`, { league: book === 'kalshi' ? 'kalshinfl' : 'kalshipolynfl', wide: false, key: `${book}-${n}`, stake: 100, x: 3.5 });
    for (const [full, what] of [['all', 'nothing can be written'], ['room', 'no room left for the ledger']]) {
      ctl({ full });
      const b0 = bets();
      for (const book of ['kalshi', 'polymarket']) { const r = await bet(book, 2); ok(r.s === 409 && /disk is full.*Nothing was bought/.test(r.j.error) && bets() === b0, `${what}: a ${book} Bet is turned away (${r.j.error})`); }
      if (full === 'all') ok((await guard()).saveFail && (await guard()).saveFail.why === 'ENOSPC', 'health: the failed save is given');
      ctl({});
      ok((await bet('kalshi', 2)).s === 200, '... room again: it goes in');
      ok(await until(async () => (await guard()).saveFail === null), '... and health has no failed save');
    }
    ctl({ full: 'some' });   // the ledger's own save fails, with room for a small file
    await bet('kalshi', 2);
    ok(await until(async () => ((await guard()).saveFail || {}).file === 'bet_ledger.json'), 'a ledger not saved is given by name');
    const b1 = bets(), r = await bet('kalshi', 2), r2 = await bet('kalshi', 2);
    ok(r.s === 409 && r2.s === 409 && /bet_ledger\.json/.test(r.j.error) && bets() === b1, `... and the next Bets are turned away (${r.j.error})`);
    ok((out.match(/NOT SAVED: bet_ledger\.json/g) || []).length === 1, '... said in the log once');
    ctl({});
    await bet('kalshi', 2);   // turned away or in: it has the ledger saved again
    ok(await until(async () => (await guard()).saveFail === null) && (await bet('kalshi', 2)).s === 200, '... the disk well again: the ledger is saved and Bets go in');
    ok(Object.keys(JSON.parse(fs.readFileSync(path.join(state, 'bet_ledger.json'), 'utf8'))).length > 0, 'the ledger on disk has the bets');
  } catch (e) { fails++; console.log('FAIL ' + e.stack); }
  finally {
    if (fails) console.log(out.slice(-2500));
    srv.kill();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
  console.log(fails ? `${fails} BET SAFE CHECK(S) FAILED` : 'ALL BET SAFE CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
