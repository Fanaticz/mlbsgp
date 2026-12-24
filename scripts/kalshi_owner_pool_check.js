// End to end: the owner's Kalshi key taken out of the scans' pool (Max, 12-6: "Turn my scans off too. Just use the
// ones that have been added"; "For Kalshi"). A real server.js with a stand-in for every Python script
// (scripts/fixtures/kalshi_group_stub.py) and one group member.
// Covers: in the pool (as before), a Fetch runs on both keys; out of it, a Fetch and a row's refresh run on the
// member's key alone and the tab's line counts one key; the owner's Bet is still on the owner's key; the switch
// outlives a restart; a member can't press it; with the member's key out of the pool too, the owner's is used again.
// Expected final line: "ALL KALSHI OWNER POOL CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kopool-'));
const LOG = path.join(dir, 'stub.log');
const PORT = 20000 + Math.floor(Math.random() * 12000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1', MEM = 'kshock-pass';
const PEM = '-----BEGIN RSA PRIVATE KEY-----\n' + crypto.randomBytes(300).toString('base64') + '\n-----END RSA PRIVATE KEY-----';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

function boot() {
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: LOG, STUB_SECS: '1', STUB_BETOK: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_OWNER_NAME: 'Max', KALSHI_VAULT_KEY: 'v'.repeat(40),
    DATABASE_URL: '', KALSHI_LIVE: '0', POLY_LIVE: '0', LEG_REFRESH: '0' });
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'POLYMARKET_KEY_ID', 'POLYMARKET_SECRET_KEY']) delete env[k];
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = '';
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
const base = `http://127.0.0.1:${PORT}`;
async function up() { for (let i = 0; i < 100; i++) { try { await fetch(base + '/'); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); }
async function call(method, url, k, body) {
  const h = { 'X-Scan-Key': SCAN };
  if (k) h['X-Kalshi-Key'] = k;
  if (body) h['Content-Type'] = 'application/json';
  const r = await fetch(base + url, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch (_) { j = { text: t }; }
  return { s: r.status, j, t };
}
async function until(f, ms) { const t = Date.now(); while (Date.now() - t < (ms || 15000)) { const v = await f(); if (v) return v; await sleep(300); } return null; }
const runs = () => { try { return fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch (_) { return []; } };
const TAB = '/api/nba/novig-scan?league=kalshinbaall&min=-100';
// a Fetch of the Kalshi NBA tab, run to its end: the Kalshi keys its processes ran on, and the tab's answer
async function fetchTab() {
  const n = runs().length;
  await call('GET', TAB + '&now=1', OWNER);
  await sleep(600);
  const t = await until(async () => { const x = await call('GET', TAB, OWNER); return !x.j.scanning && x.j.rows && x.j.rows.length && x.j; }, 40000);
  return { kids: [...new Set(runs().slice(n).map(x => x.kid))].sort(), t };
}

(async () => {
  let srv = null;
  try {
    srv = boot(); await up();
    const inv = await call('POST', '/api/kalshi/group/invite', OWNER, { name: 'kshock' });
    let r = await call('POST', '/api/kalshi/group/join', null, { code: inv.j.code, name: 'kshock', pass: MEM, keyId: 'KEY-AAAA-1111', pem: PEM });
    ok(r.s === 200 && r.j.member, 'kshock joins with a key of his own');
    r = await call('GET', '/api/kalshi/group/members', OWNER);
    // (Max, 12-6: "Keep owner (me) off scans": out unless the owner turns it on)
    ok(r.j.owner && r.j.owner.pool === false && r.j.owner.pooled === false, 'the owner\'s key starts out of the pool');
    let f = await fetchTab();
    ok(f.kids.length === 1 && f.kids[0] === 'KEY-AAAA-1111', 'out of it from the start: a Fetch runs on the member\'s key alone (' + f.kids.join(', ') + ')');
    r = await call('POST', '/api/kalshi/group/owner-pool', OWNER, { pool: true });
    ok(r.s === 200 && r.j.pool === true && r.j.pooled === true, 'the owner can put it in');
    f = await fetchTab();
    ok(f.kids.includes('OWNERKEY-1234') && f.kids.includes('KEY-AAAA-1111'), 'in the pool: a Fetch runs on both keys (' + f.kids.join(', ') + ')');

    r = await call('POST', '/api/kalshi/group/owner-pool', MEM, { pool: false });
    ok(r.s === 403, 'a member can\'t switch it');
    r = await call('POST', '/api/kalshi/group/owner-pool', OWNER, { pool: false });
    ok(r.s === 200 && r.j.pool === false && r.j.pooled === false, 'the owner takes their key out');
    f = await fetchTab();
    ok(f.kids.length === 1 && f.kids[0] === 'KEY-AAAA-1111', 'out of it: a Fetch runs on the member\'s key alone (' + f.kids.join(', ') + ')');
    ok(f.t && f.t.tab && f.t.tab.keys === 1 && f.t.tab.mine === null && JSON.stringify(f.t.tab.split) === '["kshock"]', 'the tab\'s line: one key, the next pass on kshock');
    const row = f.t.rows[0];
    let n = runs().length;
    r = await call('POST', '/api/nba/novig-requote', OWNER, { league: 'kalshinbaall', wide: false, key: row.key });
    await sleep(300);
    ok(runs().slice(n).length > 0 && runs().slice(n).every(x => x.kid === 'KEY-AAAA-1111'), 'the owner\'s refresh of a row asks on the member\'s key');
    n = runs().length;
    r = await call('POST', '/api/nba/kalshi-bet', OWNER, { league: 'kalshinbaall', wide: false, key: row.key, stake: 5, x: 3.5 });
    const b = runs().slice(n).filter(x => x.args.includes('--bet'));
    ok(r.s === 200 && r.j.bet && r.j.bet.ticker === 'KXMVE-owner-B1' && b.length === 1 && b[0].kid === 'OWNERKEY-1234', 'the owner\'s Bet is still bought on the owner\'s key');

    srv.kill(); await sleep(400);
    srv = boot(); await up();
    r = await call('GET', '/api/kalshi/group/members', OWNER);
    ok(r.j.owner && r.j.owner.pool === false && r.j.owner.pooled === false, 'the switch outlives a restart');
    f = await fetchTab();
    ok(f.kids.length === 1 && f.kids[0] === 'KEY-AAAA-1111', '... and the next Fetch is still on the member\'s key alone');

    r = await call('POST', '/api/kalshi/group/me', MEM, { pool: false });
    r = await call('GET', '/api/kalshi/group/members', OWNER);
    ok(r.j.members[0].pool === false && r.j.owner.pool === false && r.j.owner.pooled === true, 'no member\'s key in the pool: the owner\'s is used after all');
    f = await fetchTab();
    ok(f.kids.length === 1 && f.kids[0] === 'OWNERKEY-1234', '... a Fetch then runs on the owner\'s key (' + f.kids.join(', ') + ')');
    r = await call('POST', '/api/kalshi/group/owner-pool', OWNER, { pool: true });
    ok(r.s === 200 && r.j.pool === true, 'and the owner can put it back');
  } catch (e) { fails++; console.log('FAIL threw: ' + (e && e.stack || e)); if (srv) console.log(srv.out.slice(-1500)); }
  finally {
    if (srv) srv.kill();
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); } catch (_) { /* left */ }
  }
  console.log(fails ? fails + ' FAILED' : 'ALL KALSHI OWNER POOL CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
