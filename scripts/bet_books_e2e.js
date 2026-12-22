// End to end: each account's own bets (12-4: "let people log in to their own Pikkit as well. Some of them like the
// tracking"; "We need to add user id in bet database"). A real server.js with a stand-in for every Python script
// (scripts/fixtures/kalshi_group_stub.py), a stand-in Pikkit (below: one bet per session) and, where one runs here, a
// Postgres for the bets table (BETBOOKS_PG=postgres://..., else the database part is skipped and said so).
// Covers: the owner and two members each connect their own Pikkit (or not), sync, and see only their own bets; a
// session ID is never in an answer or the log; "I bet" notes, a Bet button buy and the Kalshi account's history go
// in the caller's own ledger, read with the caller's own key; each ledger is its own file; the database keeps every
// bet under its account; a member taken out takes their files and their bets with them.
// Expected final line: "ALL BET BOOK E2E CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'betbooks-e2e-'));
const LOG = path.join(dir, 'stub.log');
const PORT = 20000 + Math.floor(Math.random() * 20000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const PEM = '-----BEGIN RSA PRIVATE KEY-----\n' + crypto.randomBytes(300).toString('base64') + '\n-----END RSA PRIVATE KEY-----';
const PG = process.env.BETBOOKS_PG || '';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

// ---- a stand-in Pikkit: each session has its own bets ----
const SID = { owner: 'owner-session-' + crypto.randomBytes(12).toString('hex'), amy: 'amy-session-' + crypto.randomBytes(12).toString('hex') };
const hex24 = (t, n) => Math.floor(t / 1000).toString(16).padStart(8, '0') + crypto.createHash('md5').update(String(n)).digest('hex').slice(0, 16);
const NBA = '5fc19b4e542917b3cedce72d';
const pick = (name, ev) => ({ pick_name: name, pick_context: [{ type: 'string', value: 'NYK' }, { type: 'string', value: 'BOS' }, { type: 'time', value: new Date(Date.now() + 3 * 3600000).toISOString() }],
  linking_context: { league: NBA, event: ev } });
const PK_BETS = {
  [SID.owner]: [{ _id: hex24(Date.now() - 3600000, 'o1'), type: 'parlay', institution_id: 'inst-novig', odds: 3.4, is_sgp: true, status: 'PLACED', amount: 10, profit: null,
    picks: [pick('Over 20.5 · Jalen Brunson Points', 'ev1'), pick('Over 2.5 · Jalen Brunson Threes', 'ev1')] }],
  [SID.amy]: [{ _id: hex24(Date.now() - 7200000, 'a1'), type: 'parlay', institution_id: 'inst-novig', odds: 4.1, is_sgp: true, status: 'PLACED', amount: 25, profit: null,
    picks: [pick('Over 24.5 · Jayson Tatum Points', 'ev2'), pick('Over 3.5 · Jayson Tatum Threes', 'ev2')] }],
};
const PK_SEEN = [];   // the Authorization of each ask
const pk = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), sid = req.headers.authorization || '';
  PK_SEEN.push(sid);
  const send = (st, j) => { res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
  if (!PK_BETS[sid]) return send(401, { message: 'Unauthorized' });
  if (u.pathname === '/login/validate') return send(200, { isWebsiteEligible: true, region_code: 'KS' });
  if (u.pathname === '/user/bets/filters') return send(200, [{ _id: 'f1', display_value: 'Bet Status', options: [{ _id: 'o1', display_value: 'Open' }] }]);
  if (u.pathname === '/user/bets') return send(200, Number(u.searchParams.get('offset')) > 0 ? [] : PK_BETS[sid]);
  if (u.pathname.startsWith('/bet/')) return send(200, { bet_details: [{ value: 'institution', display_name: 'Novig' }], bet_info: { events: [{ event_info: { league: 'NBA' }, picks: [{ linking_context: { league: NBA } }] }] } });
  send(404, { message: 'not here' });
});

function boot(extra) {
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: LOG, STUB_SECS: '1', STUB_BETOK: '1', STUB_POS: JSON.stringify([{ ticker: 'KXMVE-HELD-OPEN', contracts: 10, cost: 3.0, fees: 0.1, title: 'stub', legs: [] }]),
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_OWNER_NAME: 'Max', KALSHI_VAULT_KEY: 'v'.repeat(40),
    POLYMARKET_KEY_ID: 'owner-poly', POLYMARKET_SECRET_KEY: 'owner-secret', DATABASE_URL: PG, PIKKIT_API: 'http://127.0.0.1:' + pk.address().port, PIKKIT_GAP_MS: '100', PIKKIT_BG_GAP_MS: '100' }, extra);
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = '';
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up() { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); }
async function call(method, url, k, body) {
  const h = { 'X-Scan-Key': SCAN };
  if (k) h['X-Kalshi-Key'] = k;
  if (body) h['Content-Type'] = 'application/json';
  const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch (_) { j = { text: t }; }
  return { s: r.status, j, t };
}
async function until(f, ms) { const t = Date.now(); while (Date.now() - t < (ms || 15000)) { const v = await f(); if (v) return v; await sleep(300); } return null; }
async function join(name, pass, keyId) {
  const inv = await call('POST', '/api/kalshi/group/invite', OWNER, { name });
  const r = await call('POST', '/api/kalshi/group/join', null, { code: inv.j.code, name, pass, keyId, pem: PEM });
  return r.j.member && r.j.member.id;
}
const ledger = async k => (await call('GET', '/api/nba/bet-ledger', k)).j.bets || [];
const all = [];   // every answer's text, to look for a session ID in

(async () => {
  await new Promise(r => pk.listen(0, '127.0.0.1', r));
  let srv, pg = null;
  if (PG) { const { Client } = require('pg'); pg = new Client({ connectionString: PG }); await pg.connect(); await pg.query('DROP TABLE IF EXISTS bets CASCADE'); }
  try {
    srv = boot();
    await up();
    const amy = await join('amy', 'amy-pass-1', 'KEY-AAAA-1111'), ben = await join('ben', 'ben-pass-1', 'KEY-BBBB-2222');
    ok(amy && ben, 'two members join (amy ' + amy + ', ben ' + ben + ')');

    // ---- Pikkit: each their own ----
    let r = await call('POST', '/api/nba/pikkit-connect', OWNER, { session: SID.owner }); all.push(r.t);
    ok(r.s === 200 && r.j.ok, 'the owner connects their Pikkit');
    r = await call('POST', '/api/nba/pikkit-connect', 'amy-pass-1', { session: SID.amy }); all.push(r.t);
    ok(r.s === 200 && r.j.ok, 'amy connects her own Pikkit');
    r = await call('POST', '/api/nba/pikkit-connect', 'ben-pass-1', { session: 'not-a-real-session-' + 'x'.repeat(20) }); all.push(r.t);
    ok(r.s === 400, 'a session Pikkit refuses is not kept (ben)');
    const conn = async k => { const x = await call('GET', '/api/nba/pikkit-connect', k); all.push(x.t); return x.j.connected; };
    ok(await conn(OWNER) === true && await conn('amy-pass-1') === true && await conn('ben-pass-1') === false, 'each sees only their own connection (owner yes, amy yes, ben no)');
    r = await call('POST', '/api/nba/pikkit-sync', 'ben-pass-1'); all.push(r.t);
    ok(r.s === 409, 'ben has no Pikkit to sync');
    PK_SEEN.length = 0;
    r = await call('POST', '/api/nba/pikkit-sync', OWNER); all.push(r.t);
    ok(r.s === 200 && r.j.saved === 1, 'the owner\'s sync keeps their bet (' + r.j.saved + ')');
    ok(PK_SEEN.length && PK_SEEN.every(s => s === SID.owner), '... asked on the owner\'s session only');
    PK_SEEN.length = 0;
    r = await call('POST', '/api/nba/pikkit-sync', 'amy-pass-1'); all.push(r.t);
    ok(r.s === 200 && r.j.saved === 1, 'amy\'s sync keeps hers');
    ok(PK_SEEN.length && PK_SEEN.every(s => s === SID.amy), '... asked on amy\'s session only');
    const lo = await ledger(OWNER), la = await ledger('amy-pass-1'), lb = await ledger('ben-pass-1');
    ok(lo.some(b => b.src === 'pikkit' && b.stake === 10) && !lo.some(b => b.stake === 25), 'the owner\'s ledger: their Pikkit bet, not amy\'s');
    ok(la.length === 1 && la[0].stake === 25 && la[0].book === 'novig', 'amy\'s ledger: hers alone');
    ok(lb.length === 0, 'ben\'s ledger: empty');

    // ---- notes, a Bet button buy, the Kalshi account's history: the caller's own ----
    r = await call('POST', '/api/nba/bet-ledger', 'ben-pass-1', { notes: [{ id: 'bennote01', board: 'nba', key: 'k1', player: 'Ben Player', label: 'Pts o20.5', stake: 12, x: 3, fair: 150, at: Date.now() - 60000 }] });
    ok(r.s === 200 && r.j.changed === 1, 'ben\'s "I bet" note is kept');
    ok((await ledger('ben-pass-1')).some(b => b.id === 'n:bennote01') && !(await ledger(OWNER)).some(b => b.id === 'n:bennote01'), '... in ben\'s ledger, not the owner\'s');
    // a Kalshi row to buy
    await call('GET', '/api/nba/novig-scan?league=kalshinbaall&min=-100&now=1', OWNER);
    const rows = await until(async () => { const t = await call('GET', '/api/nba/novig-scan?league=kalshinbaall&min=-100', OWNER); return !t.j.scanning && t.j.rows && t.j.rows.length && t.j.rows; }, 30000);
    const row = rows && rows.find(x => x.build === 'pts3');   // (one NBA board since 12-4: a row names its build)
    r = await call('POST', '/api/nba/kalshi-bet', 'ben-pass-1', { league: 'kalshinbaall', wide: false, key: row && row.key, stake: 5, x: 3.5 });
    ok(r.s === 200 && r.j.bet && r.j.bet.ticker === 'KXMVE-' + ben + '-B1', 'ben buys on Kalshi (his own key)');
    ok((await ledger('ben-pass-1')).some(b => b.id.startsWith('kb:KXMVE-' + ben)) && !(await ledger(OWNER)).some(b => /^kb:/.test(b.id)), '... the buy is in ben\'s ledger, not the owner\'s');
    // the history is read when the page opens (hourly): each with their own key
    await ledger(OWNER); await ledger('amy-pass-1');
    const hist = await until(async () => { const a = await ledger('amy-pass-1'), o = await ledger(OWNER); return a.some(b => b.via === 'history') && o.some(b => b.via === 'history') && { a, o }; }, 20000);
    ok(hist && hist.a.some(b => b.id === 'ks:KXMVE-' + amy + '-H1') && !hist.a.some(b => b.id === 'ks:KXMVE-owner-H1'), 'amy\'s Kalshi history is her account\'s');
    ok(hist && hist.o.some(b => b.id === 'ks:KXMVE-owner-H1') && !hist.o.some(b => b.id.includes(amy)), 'the owner\'s is the owner\'s');
    const runs = fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(x => x.args.includes('--settlements'));
    ok(runs.some(x => x.account === amy && x.kid === 'KEY-AAAA-1111') && runs.some(x => x.account === '' && x.kid === 'OWNERKEY-1234'), 'each read on its own Kalshi key');
    r = await call('POST', '/api/nba/open-bets', 'amy-pass-1', { bets: [] }); all.push(r.t);
    ok(r.s === 200 && r.j.kalshi && r.j.kalshi.asked && r.j.bets.some(b => b.pk) && !r.j.bets.some(b => b.in === 10), 'amy\'s Open bets: her Pikkit bet, her account, none of the owner\'s');

    // ---- "I bet" notes on a Kalshi card, matched to the Kalshi account: one on neither its positions nor its settlements is let go ----
    {
      const H = 3600000, t = Date.now(), kn = (id, ago, combo) => ({ id, board: 'kalshinbaall', key: 'kk-' + id, player: 'Kal Player', label: '15+ points · 4+ assists', stake: 10, x: 5.32, fair: 369, at: t - ago * H, starts: t + (4 - ago) * H, row: combo ? { combo } : {} });
      r = await call('POST', '/api/nba/bet-ledger', OWNER, { notes: [kn('kalgone01', 30, 'KXMVE-NOT-ON-THE-ACCOUNT'), kn('kalgone02', 30, null), kn('kalgone03', 1, 'KXMVE-NOT-ON-THE-ACCOUNT-2'),
        kn('kalsettled', 30, 'KXMVE-owner-H1'), kn('kalheld01', 1, 'KXMVE-HELD-OPEN'), kn('kalnew001', 0.05, 'KXMVE-NOT-ON-THE-ACCOUNT-3')] });
      ok(r.s === 200 && r.j.changed === 6, 'six "I bet" notes made on a Kalshi card are kept (' + r.j.changed + ')');
      await call('GET', '/api/nba/bet-ledger?settle=1', OWNER);
      const l2 = await ledger(OWNER), has = id => l2.some(b => b.id === 'n:' + id);
      ok(!has('kalgone01') && !has('kalgone02'), 'two from yesterday that the Kalshi account never had are let go');
      ok(!has('kalgone03'), 'one made an hour ago, its game still to come, is let go too (no 24 hours)');
      ok(l2.some(b => b.id === 'n:kalsettled' && b.res === 'won' && b.graded === 'kalshi'), 'the one whose combo Kalshi settled stays, with Kalshi\'s result');
      ok(has('kalheld01'), 'the one the account holds as an open position stays');
      ok(has('kalnew001'), 'the one made three minutes ago stays (ten minutes for a buy to show)');
      ok((await ledger('ben-pass-1')).some(b => b.id.startsWith('kb:')), 'ben\'s Bet button buy is still in his ledger');
      r = await call('POST', '/api/nba/bet-ledger', OWNER, { notes: [kn('kalgone01', 30, 'KXMVE-NOT-ON-THE-ACCOUNT')] });
      ok(r.s === 200 && !(await ledger(OWNER)).some(b => b.id === 'n:kalgone01'), 'sent again by the device, a note let go does not come back');
      ok(fs.existsSync(path.join(dir, 'bet_unbet.json')), '... and it is remembered in its own file');
    }

    // ---- the files ----
    const fo = path.join(dir, 'bet_ledger.json'), fa = path.join(dir, 'bet_ledger.m_' + amy + '.json'), sa = path.join(dir, 'pikkit_session.m_' + amy + '.json');
    await sleep(500);
    ok(fs.existsSync(fo) && fs.existsSync(fa) && fs.existsSync(sa), 'each ledger and session is its own file');
    ok((fs.statSync(sa).mode & 0o777) === 0o600 && (fs.statSync(fa).mode & 0o777) === 0o600, 'a member\'s files are the server\'s alone (600)');
    ok(JSON.parse(fs.readFileSync(sa, 'utf8')).sid === SID.amy && JSON.parse(fs.readFileSync(path.join(dir, 'pikkit_session.json'), 'utf8')).sid === SID.owner, 'the sessions are kept apart');
    r = await call('GET', '/api/nba/bet-ledger', null);
    ok(r.s === 423, 'no Kalshi passcode: no ledger');
    r = await call('GET', '/api/nba/db', 'amy-pass-1');
    ok(r.s === 403, 'the database\'s numbers are the owner\'s');

    // ---- the database: every bet under its account ----
    if (pg) {
      // (the owner's settled combo is folded into their note of it, so it is kept under either id: 12-22, the check went by when the copy was made)
      const ownH1 = o => o.acct === 'owner' && ['ks:KXMVE-owner-H1', 'n:kalsettled'].includes(o.id) && o.combo && o.res === 'won';
      const q = await until(async () => { const x = await pg.query('SELECT acct, id, res, data::text LIKE '%KXMVE-owner-H1%' AS combo FROM bets'); return x.rows.some(o => o.acct === amy) && x.rows.some(o => o.acct === ben) && x.rows.some(ownH1) && x.rows; }, 15000);
      ok(q && q.some(ownH1) && q.some(o => o.acct === amy && o.id === 'ks:KXMVE-' + amy + '-H1'), 'the database keeps each bet under its account');
      ok(q && q.some(o => o.acct === ben && o.id === 'n:bennote01') && q.some(o => o.acct === ben && o.id.startsWith('kb:KXMVE-' + ben)) && !q.some(o => o.acct !== ben && (o.id === 'n:bennote01' || o.id.includes(ben))), '... ben\'s note and buy under ben, and only there');
    } else console.log('skip the database part (no BETBOOKS_PG)');

    // ---- a member taken out: their bets go ----
    r = await call('DELETE', '/api/kalshi/group/members/' + amy, OWNER);
    ok(r.s === 200, 'the owner takes amy out');
    ok(!fs.existsSync(fa) && !fs.existsSync(sa), 'her ledger and her Pikkit session are deleted');
    if (pg) ok(!!(await until(async () => (await pg.query('SELECT count(*)::int AS n FROM bets WHERE acct = $1', [amy])).rows[0].n === 0, 8000)), 'and her bets in the database');
    ok((await ledger(OWNER)).some(b => b.stake === 10), 'the owner\'s are still there');

    // ---- no session ID anywhere ----
    ok(!all.some(t => t.includes(SID.owner) || t.includes(SID.amy)), 'no answer carries a session ID');
    ok(!srv.out.includes(SID.owner) && !srv.out.includes(SID.amy), 'the server log shows none');
  } catch (e) { fails++; console.log('FAIL ' + (e && e.stack || e)); }
  finally {
    if (srv) srv.kill();
    pk.close();
    if (pg) await pg.end();
    if (fails && srv) console.log('--- server log ---\n' + srv.out.split('\n').slice(-40).join('\n'));
  }
  console.log(fails ? fails + ' BET BOOK E2E CHECK(S) FAILED' : 'ALL BET BOOK E2E CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
