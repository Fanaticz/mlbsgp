// The Bet buttons' queue (public/utils/betqueue.js; Max, 12-4: "queue taking bets for poly and Kalshi ... Why can't
// they do it at the same time"). Two parts, no network, no real key:
//  1. the queue alone: a lane a book (Kalshi and Polymarket at once, one book one at a time), a slip queued once,
//     taking a queued slip out, a bet that fails not stalling its lane, and BetQueue.post asking again only on the
//     server's 429 { busy: true }.
//  2. a real server.js with the stand-in scripts (scripts/fixtures/kalshi_group_stub.py, each bet taking 2 seconds):
//     a Kalshi bet and a Polymarket bet sent together both go in, at the same time; two Kalshi bets sent together,
//     the second gets 429 { busy: true }; through BetQueue.post the second waits and goes in after the first.
// Expected final line: "ALL BET QUEUE CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const BetQueue = require('../public/utils/betqueue.js');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

async function queueAlone() {
  let changes = 0;
  const Q = BetQueue.make(() => { changes++; });
  const log = [];
  const job = (name, ms, fail) => async () => { log.push('start ' + name); await sleep(ms); log.push('end ' + name); if (fail) throw new Error('refused'); };
  ok(Q.add('kalshi', 'k1', job('k1', 80)) === 0, 'a first Kalshi bet goes at once (0 ahead)');
  ok(Q.add('polymarket', 'p1', job('p1', 80)) === 0, 'a Polymarket bet goes at once too: its own lane');
  ok(Q.add('kalshi', 'k2', job('k2', 30, true)) === 1, 'a second Kalshi bet is queued, 1 ahead');
  ok(Q.add('kalshi', 'k3', job('k3', 30)) === 2, 'a third, 2 ahead');
  ok(Q.add('kalshi', 'k4', job('k4', 30)) === 3, 'a fourth, 3 ahead');
  ok(Q.add('kalshi', 'k2', job('k2 again', 30)) === false && Q.add('polymarket', 'k2', job('k2 elsewhere', 30)) === false, 'a slip already queued is not queued twice');
  ok(Q.state('k2') === 'queued' && Q.ahead('k3') === 2 && Q.waiting() === 3, 'state, ahead and waiting before anything has run');
  await sleep(10);
  ok(log.join() === 'start k1,start p1', 'Kalshi\'s and Polymarket\'s first bets are both being placed');
  ok(Q.state('k1') === 'running' && Q.state('p1') === 'running', 'both read as running');
  ok(Q.cancel('k1') === false, 'a bet being placed can\'t be taken out');
  ok(Q.cancel('k3') === true && Q.state('k3') === null && Q.ahead('k4') === 2, 'a queued one is taken out; the one behind it moves up');
  await sleep(250);
  const kal = log.filter(l => / k/.test(l)).join();
  ok(kal === 'start k1,end k1,start k2,end k2,start k4,end k4' && log.includes('end p1'), 'Kalshi\'s lane ran one at a time, the refused bet did not stall it, the one taken out never ran (' + kal + ')');
  ok(Q.waiting() === 0 && Q.state('k4') === null && changes > 0, 'all done; the page was told each time');
  ok(Q.add('kalshi', 'k1', job('k1 later', 1)) === 0, 'a slip can be bet again once its bet is done');
  await sleep(20);

  // BetQueue.post: asks again only on 429 busy
  const fake = answers => { let n = 0; const f = async () => { const a = answers[Math.min(n++, answers.length - 1)]; return { ok: a[0] < 300, status: a[0], json: async () => a[1] }; }; f.n = () => n; return f; };
  let f = fake([[429, { error: 'another bet is being placed', busy: true }], [429, { error: 'another bet is being placed', busy: true }], [200, { bet: { side: 'yes' } }]]);
  let waits = 0, r = await BetQueue.post('/x', {}, { fetch: f, every: 5, onWait: () => waits++ });
  ok(r.ok && r.j.bet && f.n() === 3 && waits === 2, 'post: two "another bet is being placed" answers waited out, then the bet');
  f = fake([[429, { error: 'Too many wrong passcodes' }]]);
  r = await BetQueue.post('/x', {}, { fetch: f, every: 5 });
  ok(r.status === 429 && f.n() === 1, 'post: a 429 that is not busy (passcodes) is not asked again');
  f = fake([[429, { busy: true }]]);
  r = await BetQueue.post('/x', {}, { fetch: f, every: 5, wait: 40 });
  ok(r.status === 429 && r.j.busy && f.n() >= 2 && f.n() < 20, 'post: gives up after its wait and returns the 429');
  f = fake([[409, { error: 'not bet: -0.5%' }]]);
  r = await BetQueue.post('/x', {}, { fetch: f, every: 5 });
  ok(r.status === 409 && f.n() === 1, 'post: a refusal is returned at once');
}

async function onServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'betq-'));
  const LOG = path.join(dir, 'stub.log'), PORT = 20000 + Math.floor(Math.random() * 20000);
  const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: LOG, STUB_SECS: '0', STUB_BETOK: '1', STUB_BETSECS: '2',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem',
    POLYMARKET_KEY_ID: 'owner-poly', POLYMARKET_SECRET_KEY: 'owner-secret', KALSHI_VAULT_KEY: '', DATABASE_URL: '' });
  // the first bets would stake $2 (the button's test): said to have landed right already
  fs.writeFileSync(path.join(dir, 'poly_bet_state.json'), JSON.stringify({ ok: true, off: '' }));
  const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.out = ''; srv.stdout.on('data', c => { srv.out += c; }); srv.stderr.on('data', c => { srv.out += c; });
  const base = `http://127.0.0.1:${PORT}`, hdr = { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER, 'Content-Type': 'application/json' };
  const get = async u => (await fetch(base + u, { headers: hdr })).json();
  const bet = (book, league, key, stake) => fetch(`${base}/api/nba/${book}-bet`, { method: 'POST', headers: hdr, body: JSON.stringify({ league, wide: false, key, stake, x: 3.5 }) })
    .then(async r => ({ s: r.status, j: await r.json().catch(() => ({})) }));
  const bets = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : []).filter(x => x.args.includes('--bet'));
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(base + '/'); break; } catch (_) { await sleep(200); } }
    // a pass on each book, so each board has rows to bet
    const rowsOf = async (group, board) => {
      await get(`/api/nba/novig-scan?league=${group}&min=-100&now=1`);
      for (let i = 0; i < 60; i++) { const j = await get(`/api/nba/novig-scan?league=${group}&min=-100`); if (!j.scanning && (j.rows || []).length) return j.rows.filter(r => r.board === board); await sleep(250); }
      return [];
    };
    const krows = await rowsOf('kalshinbaall', 'kalshinba3'), prows = await rowsOf('kalshipolynbaall', 'kalshipolynba3');
    ok(krows.length >= 2 && prows.length >= 1, 'rows to bet on both books (' + krows.length + ' Kalshi, ' + prows.length + ' Polymarket)');

    // Kalshi and Polymarket at once
    fs.writeFileSync(LOG, '');
    let t = Date.now();
    const [a, b] = await Promise.all([bet('kalshi', 'kalshinba3', krows[0].key, 10), bet('poly', 'kalshipolynba3', prows[0].key, 11)]);
    const took = Date.now() - t;
    ok(a.s === 200 && a.j.bet && b.s === 200 && b.j.bet, 'a Kalshi bet and a Polymarket bet sent together: both bought (' + a.s + ', ' + b.s + ')');
    const [x, y] = bets();
    ok(x && y && Math.max(x.t0, y.t0) < Math.min(x.t1, y.t1) && took < 3800, 'and placed at the same time on the server (' + took + ' ms for two 2-second bets)');

    // two on Kalshi at once: the second is told busy
    const [c, d] = await Promise.all([bet('kalshi', 'kalshinba3', krows[0].key, 12), (async () => { await sleep(300); return bet('kalshi', 'kalshinba3', krows[1].key, 13); })()]);
    ok(c.s === 200 && d.s === 429 && d.j.busy === true && /another bet/.test(d.j.error), 'two Kalshi bets together: the second is refused with 429 busy (nothing placed)');

    // through the queue's post: the second waits and goes in
    fs.writeFileSync(LOG, '');
    let waited = 0;
    const post = (key, stake) => BetQueue.post(`${base}/api/nba/kalshi-bet`, { method: 'POST', headers: hdr, body: JSON.stringify({ league: 'kalshinba3', wide: false, key, stake, x: 3.5 }) },
      { fetch, every: 500, onWait: () => waited++ });
    t = Date.now();
    const [e, g] = await Promise.all([post(krows[0].key, 14), (async () => { await sleep(300); return post(krows[1].key, 15); })()]);
    const one = bets();
    ok(e.ok && e.j.bet && g.ok && g.j.bet && waited > 0, 'through BetQueue.post the second Kalshi bet waited and was bought (asked again ' + waited + ' times)');
    ok(one.length === 2 && one[1].t0 >= one[0].t1 - 0.05 && one.map(b => b.stdin).join() === '14,15', 'one after the other on the server, each at its own stake');
    ok(!/TypeError|ReferenceError/.test(srv.out), 'no error in the server log');
  } finally {
    srv.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

(async () => {
  await queueAlone();
  await onServer();
  console.log(fails ? `${fails} BET QUEUE CHECK(S) FAILED` : 'ALL BET QUEUE CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
