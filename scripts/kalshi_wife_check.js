// End to end: the owner's second Kalshi account on the Bet button (Max, 12-6: "my wife wants me to set up her on the
// scanner too ... a button that says Wife at the top and a toggle it on and then can place a bet that way. Just
// Kalshi. I don't want to ever scan with it"; "I don't care about results or positions for hers").
// A real server.js with a stand-in for every Python script (scripts/fixtures/kalshi_group_stub.py), no group member.
// Covers: the server names the account to the owner only; a Bet press that names it buys on its key; no other run of
// any script ever carries its key (a Fetch, a row's refresh, the positions, the ledger); the buy is in no ledger; its
// dollars are in the login's bets by leg (p2_open.json); a press without the name buys on the owner's key as before; Polymarket refuses the name; a wrong
// name buys nothing; with no KALSHI_WIFE_* set there is no button and the name buys nothing.
// Expected final line: "ALL KALSHI WIFE CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

function boot(dir, port, extra) {
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(port), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'), STUB_SECS: '1', STUB_BETOK: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_OWNER_NAME: 'Max',
    POLYMARKET_KEY_ID: 'owner-poly', POLYMARKET_SECRET_KEY: 'owner-secret', DATABASE_URL: '', KALSHI_VAULT_KEY: '', KALSHI_LIVE: '0', POLY_LIVE: '0', LEG_REFRESH: '0' }, extra);
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = '';
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
const mk = port => {
  const base = `http://127.0.0.1:${port}`;
  const call = async (method, url, k, body, as) => {
    const h = { 'X-Scan-Key': SCAN };
    if (k) h['X-Kalshi-Key'] = k;
    if (as) h['X-Kalshi-As'] = as;
    if (body) h['Content-Type'] = 'application/json';
    const r = await fetch(base + url, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
    const t = await r.text();
    let j = null; try { j = JSON.parse(t); } catch (_) { j = { text: t }; }
    return { s: r.status, j, t };
  };
  const up = async () => { for (let i = 0; i < 100; i++) { try { await fetch(base + '/'); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); };
  return { call, up };
};
async function until(f, ms) { const t = Date.now(); while (Date.now() - t < (ms || 15000)) { const v = await f(); if (v) return v; await sleep(300); } return null; }
const runsOf = dir => { try { return fs.readFileSync(path.join(dir, 'stub.log'), 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch (_) { return []; } };

(async () => {
  let srv = null;
  const dirs = [];
  try {
    // ---- with her key on the server ----
    let dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kwife-')); dirs.push(dir);
    let port = 20000 + Math.floor(Math.random() * 12000), { call, up } = mk(port);
    srv = boot(dir, port, { KALSHI_WIFE_KEY_ID: 'WIFEKEY-5678', KALSHI_WIFE_PRIVATE_KEY: 'wife pem' });
    await up();
    ok(/second account for the Bet button: P2/.test(srv.out) && !srv.out.includes('wife pem') && !srv.out.includes('WIFEKEY-5678'), 'the server says at boot that there is one, and not its key');
    let r = await call('GET', '/api/nba/kalshi-alt', OWNER);
    ok(r.s === 200 && r.j.name === 'P2' && r.j.id === 'spouse', 'the owner is told its name');
    r = await call('GET', '/api/nba/kalshi-alt', 'not-the-passcode');
    ok(r.s === 200 && r.j.name === '', 'anyone else is told nothing');
    r = await call('GET', '/api/kalshi/group/me', OWNER);
    ok(r.s === 200 && r.j.members === 0, 'it is no member of a group');

    // a Kalshi board to buy from, fetched with the button's name on every ask (it must change nothing but the bet)
    await call('GET', '/api/nba/novig-scan?league=kalshinbaall&min=-100&now=1', OWNER, null, 'spouse');
    const rows = await until(async () => { const t = await call('GET', '/api/nba/novig-scan?league=kalshinbaall&min=-100', OWNER, null, 'spouse'); return !t.j.scanning && t.j.rows && t.j.rows.length && t.j.rows; }, 30000);
    const row = rows && rows.find(x => x.build === 'pts3') || (rows || [])[0];
    ok(!!row, 'a Kalshi row is on the board');
    await call('POST', '/api/nba/novig-requote', OWNER, { league: 'kalshinbaall', wide: false, key: row && row.key }, 'spouse');
    await call('GET', '/api/nba/kalshi-positions', OWNER, null, 'spouse');
    await call('POST', '/api/nba/open-bets', OWNER, { bets: [] }, 'spouse');
    const bet = { league: 'kalshinbaall', wide: false, key: row && row.key, stake: 5, x: 3.5 };

    r = await call('POST', '/api/nba/kalshi-bet', OWNER, bet, 'someone');
    ok(r.s === 403 && !r.j.bet, 'a name that is not hers buys nothing');
    r = await call('POST', '/api/nba/kalshi-bet', OWNER, bet, 'spouse');
    ok(r.s === 200 && r.j.bet && r.j.bet.ticker === 'KXMVE-spouse-B1', 'the Bet press with the button on buys on her account');
    let runs = runsOf(dir);
    const hers = runs.filter(x => x.kid === 'WIFEKEY-5678' || x.account === 'spouse');
    ok(hers.length === 1 && hers[0].args.includes('--bet') && hers[0].kid === 'WIFEKEY-5678' && hers[0].account === 'spouse', 'her key ran one thing: that bet');
    ok(hers.length === 1 && !hers[0].poly, '... with no Polymarket key beside it');
    ok(runs.length > 1 && runs.filter(x => x !== hers[0]).every(x => x.kid === 'OWNERKEY-1234' && x.account === ''), 'the Fetch, the refresh, the positions and the review all ran on the owner\'s key');
    let led = (await call('GET', '/api/nba/bet-ledger', OWNER)).j.bets || [];
    ok(!led.some(b => /^kb:/.test(b.id)), 'her buy is not in the owner\'s ledger');
    ok(!fs.readdirSync(dir).some(f => /spouse/.test(f) && f !== 'stub.log'), 'no file of hers is made (no ledger, no session)');
    // her open bets are in the login's bets by leg (Max, 12-21: "Bring in p2 bets"): the notes answer's dollars
    const sumOf = j => ({ legs: Object.values((j && j.legs) || {}).reduce((m, v) => Math.max(m, v), 0), games: ((j && j.games) || []).reduce((m, g) => m + g.usd, 0) });
    let capN = sumOf((await call('GET', '/api/nba/bet-ledger?notes=1', OWNER)).j);
    // (the stand-in's row names no team, so no game: the game's dollars come off the same loop, scripts/leg_cap_check.js)
    ok(capN.legs > 0, `her bet's dollars are on its legs for the caps: ${JSON.stringify(capN)}`);
    const p2 = (() => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'p2_open.json'), 'utf8')); } catch (_) { return null; } })();
    ok(Array.isArray(p2) && p2.length === 1 && p2[0].stake === capN.legs && !JSON.stringify(p2).includes('WIFEKEY') && !JSON.stringify(p2).includes('wife pem'), 'kept in p2_open.json alone: the slip and its dollars, no key');
    ok(!/"kalshi_bet_rows|m:spouse/.test((() => { try { return fs.readFileSync(path.join(dir, 'kalshi_bet_rows.json'), 'utf8'); } catch (_) { return ''; } })()), 'and no row kept for Open bets');

    r = await call('POST', '/api/nba/kalshi-bet', OWNER, bet);
    ok(r.s === 200 && r.j.bet && r.j.bet.ticker === 'KXMVE-owner-B1', 'the same press with the button off buys on the owner\'s account');
    led = (await call('GET', '/api/nba/bet-ledger', OWNER)).j.bets || [];
    ok(led.some(b => b.id.startsWith('kb:KXMVE-owner')), '... and is in the owner\'s ledger, as before');
    const capB = sumOf((await call('GET', '/api/nba/bet-ledger?notes=1', OWNER)).j);
    ok(capB.legs > capN.legs, `his own bet on the slip is added to hers, not in place of it: ${JSON.stringify(capB)}`);
    r = await call('POST', '/api/nba/poly-bet', OWNER, { league: 'polynbaall', wide: false, key: 'x', stake: 5, x: 3 }, 'spouse');
    ok(r.s === 409 && /Kalshi only/.test(r.j.error || ''), 'Polymarket refuses a press with the button on');
    const n = runsOf(dir).filter(x => x.kid === 'WIFEKEY-5678' && !x.args.includes('--settlements')).length;   // (her history's read, nvWifeHistory, may have run by now: it only reads)
    ok(n === 1, 'still one bet on her key, and nothing else but her history read');
    ok(!srv.out.includes('wife pem') && !srv.out.includes('WIFEKEY-5678'), 'her key is nowhere in the log');
    srv.kill(); srv = null; await sleep(300);

    // ---- with none: as before ----
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kwife-')); dirs.push(dir);
    port = 20000 + Math.floor(Math.random() * 12000); ({ call, up } = mk(port));
    srv = boot(dir, port, {});
    await up();
    r = await call('GET', '/api/nba/kalshi-alt', OWNER);
    ok(r.s === 200 && r.j.name === '' && r.j.id === '', 'no KALSHI_WIFE_* on the server: no button');
    await call('GET', '/api/nba/novig-scan?league=kalshinbaall&min=-100&now=1', OWNER);
    const rows2 = await until(async () => { const t = await call('GET', '/api/nba/novig-scan?league=kalshinbaall&min=-100', OWNER); return !t.j.scanning && t.j.rows && t.j.rows.length && t.j.rows; }, 30000);
    const row2 = rows2 && rows2[0];
    r = await call('POST', '/api/nba/kalshi-bet', OWNER, { league: 'kalshinbaall', wide: false, key: row2 && row2.key, stake: 5, x: 3.5 }, 'spouse');
    ok(r.s === 403 && !runsOf(dir).some(x => x.args.includes('--bet')), '... and a press that names one buys nothing');
    r = await call('POST', '/api/nba/kalshi-bet', OWNER, { league: 'kalshinbaall', wide: false, key: row2 && row2.key, stake: 5, x: 3.5 });
    ok(r.s === 200 && r.j.bet && r.j.bet.ticker === 'KXMVE-owner-B1', 'the owner\'s own press is as it was');
  } catch (e) { fails++; console.log('FAIL threw: ' + (e && e.stack || e)); if (srv) console.log(srv.out.slice(-1500)); }
  finally {
    if (srv) srv.kill();
    for (const d of dirs) try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); } catch (_) { /* left */ }
  }
  console.log(fails ? fails + ' FAILED' : 'ALL KALSHI WIFE CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
