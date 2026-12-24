// What goes out off a pass's row is its fair value now, not the pass's start (12-22; Max: "Fix and then do study").
// A Kalshi, Polymarket or ProphetX pass reads its legs at its start and asks for prices for many minutes after. Each
// row was stamped with the time of its quote alone, so its legs looked as new as the quote: the minute refresh's newer
// read of a leg was passed over, and a phone alert, a Discord alert, the paper account and the database's reading all
// used the old fair value (one row said +3.4% where the page said -5.6% a minute later).
//   1. The scanners' real main() (scanner_main_check.py's stand-ins, a made-up clock): every leg of a Kalshi,
//      Polymarket and ProphetX pass carries read_at, from the pass's start, while the rows' "at" run on.
//   2. A real server.js, a phone with alerts on (PUSH_DRY_RUN), a stand-in pass on each of the four books: a slip above
//      fair at the pass's legs and under it at the refresh's is not pushed, not taken by the paper account and kept in
//      the database at the refresh's fair value; one the other way round is pushed and taken. The board's stored row is
//      not changed, and its "at" stays the quote's.
// No network, no real key. Expected final line: "ALL ALERT FRESH CHECKS PASS". About half a minute.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), { spawn, spawnSync } = require('child_process');
const F = require('../legFair.js');
const ROOT = path.join(__dirname, '..'), STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const tmp = n => fs.mkdtempSync(path.join(os.tmpdir(), n));

// ---- 1. the scanners' own stamp ----
function scanners() {
  const py = `
import sys, json, tempfile
sys.path.insert(0, sys.argv[1])
import scanner_main_check as S
for name, book, args in (("kalshi", "kalshi", ["--league", "nbaall"]), ("polymarket", "polymarket", ["--league", "polynflall"]), ("prophetx", "prophetx", ["--league", "nfl"])):
    case = {"name": name, "book": book, "args": ["--json"] + args, "env": {}, "passes": 1}
    r = S.finish(S.start(S.SKILL, case, tempfile.mkdtemp(prefix="af-"), tempfile.mkdtemp(prefix="af-")), name)
    rows = [json.loads(l) for l in r["out"].splitlines() if l.startswith("{") and '"type": "row"' in l]
    legs = [(c["at"], L.get("read_at")) for c in rows for L in c["legs"] if L.get("from") is None]
    print("R " + json.dumps({"book": name, "start": S.NOW, "code": r["code"], "rows": len(rows), "none": sum(1 for a, t in legs if not t),
          "late": sum(1 for a, t in legs if t and t > min(c["at"] for c in rows) + 1e-6), "last": max([c["at"] for c in rows] or [0]), "read": max([t or 0 for a, t in legs] or [0])}))
`;
  const r = spawnSync('python3', ['-c', py, __dirname], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const got = (r.stdout || '').split('\n').filter(l => l.startsWith('R ')).map(l => JSON.parse(l.slice(2)));
  if (got.length !== 3) return ok(false, 'the scanners ran: ' + (r.stderr || '').slice(-600));
  for (const g of got) ok(g.code === 0 && g.rows > 5 && g.none === 0 && g.late === 0 && g.last - g.read > 5,
    `${g.book}: ${g.rows} rows, every leg carries when it was read (${g.none} without), none after the first quote; the last row was quoted ${Math.round(g.last - g.read)} s after its legs were read`);
}

// ---- 2. the server ----
const now = Date.now(), starts = now + 5 * 3600e3, X = 3.05, R = 0.3;
const K = (k, st = starts) => k + '|' + require(require('path').join(__dirname, '..', 'legFair.js')).gameDay(st);   // a prop's key has its game's day (12-22)
// Sam's points leg read .60 on the pass and is .52 now (above fair, then under); Rob's the other way round
const SAM = 'Stale Sam', ROB = 'Rising Rob', HI = 0.60, LO = 0.52;
const id = n => `0000000${n}-aaaa-4bbb-8ccc-00000000000${n}`;
function row(who, p, key, more) {
  const j = F.joint(R, p, 0.5), n = who === SAM ? 1 : 3;
  return Object.assign({ type: 'row', key, player: who, team: who === SAM ? 'BOS' : 'DEN', game: who === SAM ? 'BOS @ NYK' : 'DEN @ LAL', event: 'g-' + who, label: '21+ PTS · 3+ 3PM', r: R, j, fair: 200, fair_x: 1 / j,
    slip_x: X, ev: j * X - 1, qk: 1, wager: 250, starts, build: 'pairs',
    legs: [{ id: id(n), stat: 'pts', side: 'over', line: 20.5, p, fair: 100, text: '21+ PTS' }, { id: id(n + 1), stat: 'tpm', side: 'over', line: 2.5, p: 0.5, fair: 100, text: '3+ 3PM' }] }, more || {});
}
const BOARDS = [['kalshinbaall', 'kalshi'], ['kalshipolynbaall', 'polymarket'], ['pxnba', 'prophetx'], ['nba', 'novig']];
async function server() {
  const dir = tmp('alert-fresh-'), PORT = 20000 + Math.floor(Math.random() * 12000), base = `http://127.0.0.1:${PORT}`, SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
  // a slip of each player on a board already, so the refresh watches their legs
  fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({ 'nba:0': { started: now - 700e3, finished: now - 600e3, total: 2, done: 2,
    rows: [row(SAM, HI, 'seed-sam', { at: now / 1000 - 900 }), row(ROB, LO, 'seed-rob', { at: now / 1000 - 900 })] } }));
  fs.writeFileSync(path.join(dir, 'moves.json'), JSON.stringify({ [K('nba|stale sam|pts|20.5')]: { over: LO }, [K('nba|rising rob|pts|20.5')]: { over: HI } }));
  fs.writeFileSync(path.join(dir, 'rows.json'), JSON.stringify([row(SAM, HI, 'sam'), row(ROB, LO, 'rob')]));
  // the pass: its legs read ten minutes ago, its prices now (Novig's rows say so by fv_at, the others on each leg)
  fs.writeFileSync(path.join(dir, 'py.py'), `#!/usr/bin/env python3
import json, os, sys, time
s, args = os.path.basename(sys.argv[1]) if len(sys.argv) > 1 else "", sys.argv[2:]
if "--json" in args and s.startswith("scan"):
    rows = json.load(open(os.path.join(${JSON.stringify(dir)}, "rows.json")))
    print(json.dumps({"type": "start", "total": 2, "players": 2, "data": "2026-12-22"}), flush=True)
    for r in rows:
        r["at"] = time.time()
        if s == "scan.py":
            r["fv_at"] = r["at"] - 600
        else:
            for L in r["legs"]:
                L["read_at"] = r["at"] - 600
        print(json.dumps(r), flush=True)
    time.sleep(0.3)
    print(json.dumps({"type": "done", "quoted": 2, "priced": 2, "seconds": 1}), flush=True)
else:
    os.execv(sys.executable, [sys.executable, ${JSON.stringify(STUB)}] + sys.argv[1:])
`);
  fs.chmodSync(path.join(dir, 'py.py'), 0o755);
  // what the database and the paper account are handed, noted (the real modules otherwise)
  fs.writeFileSync(path.join(dir, 'spy.js'), `'use strict';
const M = require('module'), fs = require('fs'), load = M._load, put = (k, o) => fs.appendFileSync(${JSON.stringify(path.join(dir, 'spy.log'))}, JSON.stringify(Object.assign({ k }, o)) + '\\n');
M._load = function (id) {
  const m = load.apply(this, arguments);
  if (/^\\.\\/scanDb(\\.js)?$/.test(id)) return Object.assign({}, m, { on: true, scan: n => put('db', { board: n.board, player: n.player, p: n.p, legs_p: n.legs_p, at: n.at, x: n.x }) });
  if (/^\\.\\/paperTrade(\\.js)?$/.test(id)) return Object.assign({}, m, { create: o => { const P = m.create(o), on = P.onPass; P.onPass = (p, t) => { const rec = on.call(P, p, t); put('paper', { board: p.board, evs: p.rows.map(c => [c.row.player, c.row.ev]), took: rec && rec.took.map(k => k.player) }); return rec; }; return P; } });
  return m;
};`);
  const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, NOVIG_LIVE_DIR: '', PYTHON: path.join(dir, 'py.py'), STUB_LOG: path.join(dir, 'stub.log'), STUB_LEGFV: path.join(dir, 'moves.json'),
    LEG_REFRESH_S: '1', NODE_OPTIONS: '--require ' + path.join(dir, 'spy.js'), PUSH_DRY_RUN: '1', PUSH_BATCH_S: '0', PUSH_MAX_HOUR: '100', NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem',
    POLYMARKET_KEY_ID: 'poly', POLYMARKET_SECRET_KEY: 'c2VjcmV0', PROPHETX_ACCESS_KEY: 'px', PROPHETX_SECRET_KEY: 'px', KALSHI_VAULT_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', BOOK_PRICES: '0', KALSHI_LIVE: '0', POLY_LIVE: '0', PX_LIST: '0' });
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = ''; p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  const call = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { s: r.status, j: await r.json().catch(() => ({})) };
  };
  try {
    for (let i = 0; ; i++) { try { await fetch(base + '/'); break; } catch (_) { if (i > 100) throw new Error('server did not start'); await sleep(200); } }
    const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
    const s = await call('POST', '/api/push/subscribe', { sub: { endpoint: 'https://push.example.invalid/1', keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } }, minEv: 4, books: [], sports: ['nba'] });
    ok(s.s === 200 && s.j.minEv === 4, 'a phone is on at 4% EV');
    let live = false;
    for (let i = 0; i < 60 && !live; i++) { const r = await call('GET', '/api/nba/novig-scan?league=nba&min=-100'); const q = (r.j.rows || []).find(x => x.player === SAM); live = !!q && Math.abs(q.legs[0].p - LO) < 1e-9; if (!live) await sleep(250); }
    ok(live, 'the refresh has read Sam\'s points leg at .52');
    const spy = () => { try { return fs.readFileSync(path.join(dir, 'spy.log'), 'utf8').trim().split('\n').map(l => JSON.parse(l)); } catch (_) { return []; } };
    const evOf = q => X / (1 + Math.round(100 * (1 / F.joint(R, q, 0.5) - 1)) / 100) - 1,   // (at the fair as shown, in whole American odds)
      near = (a, b) => Math.abs(a - b) < 0.004;
    for (const [bd, book] of BOARDS) {
      const from = p.out.length, had = spy().length;
      await call('GET', `/api/nba/novig-scan?league=${bd}&min=-100&now=1`);
      let r = null;
      for (let i = 0; i < 60; i++) { await sleep(250); r = await call('GET', `/api/nba/novig-scan?league=${bd}&min=-100`); if ((r.j.rows || []).some(x => x.key === 'rob') && !r.j.running) break; }
      await sleep(600);
      const said = p.out.slice(from).split('\n').filter(l => l.includes('[push dry]')), notes = spy().slice(had);
      ok(!said.some(l => l.includes('BOS @ NYK')), `${book}: Sam's slip, ${(100 * evOf(HI)).toFixed(1)}% at the pass's legs and ${(100 * evOf(LO)).toFixed(1)}% now, is not pushed`);
      ok(said.some(l => l.includes('DEN @ LAL') && l.includes(`+${(100 * evOf(HI)).toFixed(1)}%`)), `${book}: Rob's, under fair on the pass and ${(100 * evOf(HI)).toFixed(1)}% now, is, at that EV (${said.join(' ').slice(0, 140)})`);
      const db = who => notes.filter(n => n.k === 'db' && n.board === bd && n.player === who).pop();
      const a = db(SAM), b = db(ROB);
      ok(a && b && near(a.p, F.joint(R, LO, 0.5)) && near(b.p, F.joint(R, HI, 0.5)) && a.legs_p[0] === LO && a.legs_p[1] === 0.5 && a.x === X && Math.abs(a.at - Date.now()) < 30000,
        `${book}: the database's reading is the fair now, its legs in the slip's order, at the quote's time (${a && a.p}, ${a && a.legs_p})`);
      if (book === 'kalshi' || book === 'polymarket') {
        const t = notes.filter(n => n.k === 'paper' && n.board === bd).pop(), ev = who => t && (t.evs.find(e => e[0] === who) || [])[1];
        ok(t && near(ev(SAM), evOf(LO)) && near(ev(ROB), evOf(HI)) && !t.took.includes(SAM), `${book}: the paper account decides on the EV now and does not take Sam's (took ${t && t.took.join(', ')})`);
        if (book === 'kalshi') ok(t && t.took.includes(ROB), 'kalshi: it takes Rob\'s');
      }
    }
    await sleep(6500);   // the boards' save
    const disk = JSON.parse(fs.readFileSync(path.join(dir, 'novig_scan_boards.json'), 'utf8'))['kalshinbaall:0'], d = disk && (disk.rows || []).find(x => x.key === 'sam');
    ok(d && d.legs[0].p === HI && !d.legfair && d.at - d.legs[0].read_at > 599, 'the stored row is the pass\'s own: its legs as read, "at" the quote\'s');
    ok(!/pass not decided|a reading not kept|\[legfair\]/.test(p.out), 'nothing failed on the way');
  } catch (e) { fails++; console.log('FAIL ' + e.stack + '\n' + p.out.slice(-2500)); }
  finally { p.kill(); await sleep(300); try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); } catch (_) {} }
}

(async () => {
  scanners();
  await server();
  console.log(fails ? `\n${fails} ALERT FRESH CHECK(S) FAILED` : '\nALL ALERT FRESH CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
