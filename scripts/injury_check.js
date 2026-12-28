// The injury lists (the 12-28 audit; Max: "Fix all"). A real server.js, ESPN answered by a stand-in (a preload), and a
// stand-in for every Python script. No network, no real key. The NHL's answer is made up in the NFL's shape.
//   - a ruled-out player is off the board, in the NFL, the NBA and the NHL, and a Bet on him is turned away on Kalshi and
//     Polymarket with nothing bought; a questionable one is still bought
//   - an error sent as a 200, and a list that falls under half, leave the last list; the short one is taken on its third read
//   - after a restart with ESPN down he is still off the board, from its first read; a list over 12 hours old is not used
//   - /api/nba/health gives each list's state
// Expected final line: "ALL INJURY CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'injury-')), state = path.join(dir, 'state');
fs.mkdirSync(state);
const LOG = path.join(dir, 'stub.log'), CTL = path.join(dir, 'ctl.json'), PRE = path.join(dir, 'pre.js');
const PORT = 20000 + Math.floor(Math.random() * 12000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const ctl = o => { fs.writeFileSync(CTL + '.t', JSON.stringify(o)); fs.renameSync(CTL + '.t', CTL); };
const now = Date.now(), starts = now + 20 * 3600e3, j = 1 / 3;

// the page ESPN's injuries come from answers what CTL says, the clock moves on by CTL's skew, and nothing else is reached
fs.writeFileSync(PRE, `const fs = require('fs'); let c = {}; const rd = () => { try { c = JSON.parse(fs.readFileSync(process.env.CTL, 'utf8')); } catch (_) {} }; rd(); setInterval(rd, 50).unref();
const D0 = Date.now.bind(Date); Date.now = () => D0() + (c.skew || 0);
const real = globalThis.fetch, R = b => new Response(typeof b === 'string' ? b : JSON.stringify(b), { status: 200 });
const man = (displayName, status, abbreviation) => ({ status, athlete: { displayName, lastName: displayName.split(' ').pop(), team: { abbreviation } } });
const OUT = { nfl: ['Jayden Daniels', 'Out', 'WSH'], nba: ['Jalen Johnson', 'Out', 'ATL'], nhl: ['Nikita Kucherov', 'Injured Reserve', 'TB'] };
globalThis.fetch = async (u, o) => { u = String((u && u.url) || u); if (/^http:\\/\\/127\\.0\\.0\\.1/.test(u)) return real(u, o);
  const m = u.match(/(nfl|nba|nhl)\\/injuries/);
  if (!m || c.mode === 'down') throw new Error('no network in a check');
  if (c.mode === 'err200') return R({ code: 500, message: 'upstream' });
  const l = [man('Joe Maybe', 'Questionable', 'WSH')];
  if (c.mode !== 'short') { l.push(man(...OUT[m[1]])); for (let i = 0; i < 30; i++) l.push(man('Other Man' + 'abcdefghijklmnopqrstuvwxyzabcdef'[i] + (i > 25 ? 'x' : ''), 'Out', 'ZZZ')); }
  else l.push(man('New Name', 'Out', 'ZZZ'));
  return R({ injuries: [{ injuries: l }] }); };
`);
const mk = (key, book, player, team, legs) => ({ key, type: 'row', book, id: 7, player, team, label: legs.map(L => L[2]).join(' · '), r: 0.68, j, fair: 200, fair_x: 3, quote: 1 / 3.5, slip_x: 3.5, ev: j * 3.5 - 1,
  qk: 1.67, wager: 417, at: now / 1000 - 30, starts, combo: 'C-' + key, legs: legs.map(([stat, line, text], i) => ({ id: `${key}-${i}`, event: 'E1', stat, line, side: 'over', yes: true, p: 0.58, fair: -138, text })) });
const B = rows => ({ started: now, finished: now, total: rows.length, done: rows.length, rows });
const Q = [['att', 29.5, '30+ att'], ['cmp', 19.5, '20+ cmp']];
fs.writeFileSync(path.join(state, 'novig_scan_boards.json'), JSON.stringify({
  'kalshinfl:0': B([mk('k-out', 'kalshi', 'Jayden Daniels', 'WSH', Q), mk('k-leg', 'kalshi', 'Terry McLaurin', 'WSH', [['yds', 59.5, '60+ yds'], ['att', 29.5, 'Daniels 30+ att']]), mk('k-maybe', 'kalshi', 'Joe Maybe', 'WSH', Q), mk('k-fit', 'kalshi', 'Joe Healthy', 'WSH', Q)]),
  'kalshipolynfl:0': B([mk('p-out', 'polymarket', 'Jayden Daniels', 'WSH', Q), mk('p-fit', 'polymarket', 'Joe Healthy', 'WSH', Q)]),
  'kalshinhl:0': B([mk('h-out', 'kalshi', 'Brayden Point + Nikita Kucherov', 'TB', [['pts', 0.5, 'Point 1+ PTS'], ['pts', 0.5, 'Kucherov 1+ PTS']]), mk('h-fit', 'kalshi', 'Jake Guentzel', 'TB', [['g', 0.5, '1+ G'], ['pts', 0.5, '1+ PTS']])]),
  'kalshinbaall:0': B([mk('n-out', 'kalshi', 'Jalen Johnson', 'ATL', [['pts', 19.5, '20+ PTS'], ['reb', 9.5, '10+ REB']]), mk('n-fit', 'kalshi', 'Joe Healthy', 'ATL', [['pts', 19.5, '20+ PTS'], ['reb', 9.5, '10+ REB']])]) }));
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
const shown = async league => ((await call('/api/nba/novig-scan?league=' + league)).j.rows || []).map(r => r.key).sort().join(' ');
const guard = async () => (await call('/api/nba/health')).j.guard;
const bet = (book, league, key) => call(`/api/nba/${book}-bet`, { league, wide: false, key, stake: 100, x: 3.5 });

(async () => {
  try {
    ctl({ mode: 'good', skew: 0 });
    await start();
    ok(await until(async () => { const g = await guard(); return ['nfl', 'nba', 'nhl'].every(l => g.injuries[l].ok && g.injuries[l].n === 31); }), 'health: the three lists are read at start, 31 out on each');
    ok(await shown('kalshinfl') === 'k-fit k-maybe', 'NFL: the player out, and a slip with his leg on it, are off the board: ' + await shown('kalshinfl'));
    ok(await shown('kalshinbaall') === 'n-fit', 'NBA: the player out is off the board');
    ok(await shown('kalshinhl') === 'h-fit', 'NHL: a pair with a player on injured reserve is off the board');
    for (const [book, league, key] of [['kalshi', 'kalshinfl', 'k-out'], ['kalshi', 'kalshinfl', 'k-leg'], ['poly', 'kalshipolynfl', 'p-out'], ['kalshi', 'kalshinhl', 'h-out'], ['kalshi', 'kalshinbaall', 'n-out']]) {
      const r = await bet(book, league, key);
      ok(r.s === 409 && /is out \(.*Nothing was bought/.test(r.j.error) && bets() === 0, `a Bet on ${key} is turned away: ${r.s} ${r.j.error}`);
    }
    for (const [book, league, key] of [['kalshi', 'kalshinfl', 'k-maybe'], ['kalshi', 'kalshinfl', 'k-fit'], ['poly', 'kalshipolynfl', 'p-fit']]) ok((await bet(book, league, key)).s === 200, `a Bet on ${key} goes in`);

    const next = async (mode, min) => { ctl({ mode, skew: min * 60000 }); await sleep(200); await shown('kalshinfl'); };   // ESPN's next read, that many minutes on
    await next('err200', 11);
    ok(await until(async () => /no list/.test((await guard()).injuries.nhl.err || '')), 'an error sent as a 200 is seen as one');
    ok(await shown('kalshinfl') === 'k-fit k-maybe', '... and he stays off the board');
    for (const [min, n] of [[22, 1], [33, 2]]) {
      await next('short', min);
      ok(await until(async () => /only 1 players out/.test((await guard()).injuries.nhl.err || '')) && await shown('kalshinfl') === 'k-fit k-maybe', `a list of 1 where 31 were, read ${n}: the last one is kept`);
      ok((await guard()).injuries.nfl.n === 32, '... with the new name on it');
      await sleep(100);
    }
    await next('short', 44);
    ok(await until(async () => (await guard()).injuries.nhl.n === 1) && await shown('kalshinfl') === 'k-fit k-leg k-maybe k-out', 'the third read in a row that says so is taken');
    await next('good', 55);
    ok(await until(async () => (await guard()).injuries.nhl.n === 31), 'the whole list again is taken at once');
    await sleep(300); await stop();

    ctl({ mode: 'down', skew: 60 * 60000 });
    await start();
    ok(await shown('kalshinfl') === 'k-fit k-maybe' && await shown('kalshinhl') === 'h-fit', 'a restart with ESPN down: he is off the board from its first read');
    ok((await bet('kalshi', 'kalshinfl', 'k-out')).s === 409, '... and a Bet on him is turned away');
    ok(await until(async () => { const g = (await guard()).injuries.nfl; return g.n === 31 && !g.ok && !!g.err; }), '... and health says the last read failed');
    await stop();
    ctl({ mode: 'down', skew: 14 * 3600000 });
    await start();
    ok((await guard()).injuries.nfl.n === 0 && await shown('kalshinfl') === 'k-fit k-leg k-maybe k-out', 'a list over 12 hours old is not used');
  } catch (e) { fails++; console.log('FAIL ' + e.stack); }
  finally {
    if (fails) console.log(out.slice(-2500));
    srv.kill();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
  console.log(fails ? `${fails} INJURY CHECK(S) FAILED` : 'ALL INJURY CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
