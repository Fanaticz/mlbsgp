// server.js and Novig's live feed: with NOVIG_READ_KEY_ID / NOVIG_READ_KEY set, the server starts novig_live.py,
// keeps it going (started again after it dies), and the Scanner page reports it; the key's private half goes to
// that process alone and is never logged. Without a key, nothing starts and the page says it is off.
// A fake Novig (fixtures/fake_novig_run.py) and the real python (through fixtures/py_envlog.sh, which notes the
// scripts run and whether each was handed the key). Expected final line: "ALL NOVIG LIVE SERVER CHECKS PASS"
const fs = require('fs'), os = require('os'), path = require('path'), { spawn, execSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const V = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'novig_signing_vectors.json'), 'utf8'));
const PEM = V.keypairs['ed25519-test-1'].private_key_pkcs8_pem, KID = '11111111-2222-3333-4444-555555555555';
const SCAN = 'scan-pass', OWNER = 'owner-pass';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

function boot(port, dir, extra) {
  const env = Object.assign({}, process.env, { PORT: String(port), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: path.join(__dirname, 'fixtures', 'py_envlog.sh'),
    ENVLOG: path.join(dir, 'env.log'), NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem',
    DATABASE_URL: '' }, extra);
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = '';
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up(port) { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${port}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); }
async function scanner(port) {
  const r = await fetch(`http://127.0.0.1:${port}/api/nba/scanner`, { headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER } });
  return r.json();
}
async function until(f, secs) { const end = Date.now() + secs * 1000; while (Date.now() < end) { try { const v = await f(); if (v) return v; } catch (_) {} await sleep(300); } return null; }

(async () => {
  const fake = spawn('python3', [path.join(__dirname, 'fixtures', 'fake_novig_run.py'), KID], { stdio: ['pipe', 'pipe', 'inherit'] });
  const fport = await new Promise(r => fake.stdout.once('data', d => r(parseInt(String(d), 10))));
  const servers = [];
  try {
    // ---- with a key
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nvlive-srv-')), port = 21000 + Math.floor(Math.random() * 15000);
    const s = boot(port, dir, { NOVIG_HOST: `http://127.0.0.1:${fport}`, NOVIG_READ_KEY_ID: KID, NOVIG_READ_KEY: Buffer.from(PEM).toString('base64'),
      NOVIG_STREAM_LEAGUES: 'NBA', NOVIG_STREAM_REFRESH_S: '5' });
    servers.push(s);
    await up(port);
    // (live with every market in: since 12-19 the feed says "live" once its list is written, before the last subscribe)
    const live = await until(async () => { const j = await scanner(port); return j.live && j.live.state === 'live' && j.live.live === 40 && j.live; }, 40);
    ok(!!live, 'the server starts the feed and the Scanner state says it is live');
    ok(live && live.live === 40 && live.cover.join() === 'NBA', `... with its markets and leagues (${live && live.live}, ${live && live.cover})`);
    ok(fs.existsSync(path.join(dir, 'novig_live.json')), 'the feed writes beside the boards (NBA_DATA_DIR)');
    // a python the server runs for something else: it must not be handed the key
    await fetch(`http://127.0.0.1:${port}/api/nba/novig-games?league=nba`, { headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER } }).catch(() => null);
    await sleep(1500);
    const runs = fs.readFileSync(path.join(dir, 'env.log'), 'utf8').trim().split('\n');
    const feedRuns = runs.filter(l => l.startsWith('novig_live.py')), other = runs.filter(l => !l.startsWith('novig_live.py'));
    ok(feedRuns.length >= 1 && feedRuns.every(l => l.endsWith('key=yes')), 'novig_live.py is given the key');
    ok(other.length >= 1 && other.every(l => l.endsWith('key=')), `no other script is (${other.map(l => l.split(' ')[0]).join(', ')})`);
    // the feed dies: the server starts it again
    const pid = JSON.parse(fs.readFileSync(path.join(dir, 'novig_live_status.json'), 'utf8')).pid;
    try { process.kill(pid, 'SIGKILL'); } catch (_) {}
    const again = await until(async () => { const st = JSON.parse(fs.readFileSync(path.join(dir, 'novig_live_status.json'), 'utf8')); return st.pid !== pid && st.state === 'live'; }, 40);
    ok(!!again, 'a feed that dies is started again, and comes back live');
    const b64 = Buffer.from(PEM).toString('base64');
    ok(!s.out.includes(PEM.split('\n')[1]) && !s.out.includes(b64.slice(10, 50)), 'the server log never shows the key');
    ok(/\[novig-live\] novig_live: watching NBA/.test(s.out), 'the server log says what the feed watches');
    s.kill('SIGTERM');
    await sleep(1500);
    // the feed goes when the server goes
    const left = await until(async () => { try { process.kill(JSON.parse(fs.readFileSync(path.join(dir, 'novig_live_status.json'), 'utf8')).pid, 0); return false; } catch (_) { return true; } }, 15);
    ok(!!left, 'when the server stops, the feed stops too');

    // ---- without a key
    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'nvlive-srv2-')), port2 = port + 1;
    const s2 = boot(port2, dir2, { NOVIG_HOST: `http://127.0.0.1:${fport}` });
    servers.push(s2);
    await up(port2);
    await sleep(4000);
    const j2 = await scanner(port2);
    ok(j2.live && j2.live.on === false, 'with no key the Scanner state says the feed is off');
    const runs2 = fs.existsSync(path.join(dir2, 'env.log')) ? fs.readFileSync(path.join(dir2, 'env.log'), 'utf8') : '';
    ok(!runs2.includes('novig_live.py'), '... and the feed is not started');
  } finally {
    for (const s of servers) try { s.kill('SIGKILL'); } catch (_) {}
    try { fake.stdin.end(); fake.kill(); } catch (_) {}
  }
  console.log(fails ? `${fails} NOVIG LIVE SERVER CHECK(S) FAILED` : 'ALL NOVIG LIVE SERVER CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
