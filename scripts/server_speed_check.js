// The server with a full NFL slate on its boards (Max, 12-13, a screen recording, the Kalshi NFL tab on "Starting…"
// for 21 seconds: "Very slow this morning with a full NFL slate"). Railway's log for that minute: the server held 2 to
// 4 s at a time, every request (a 600-byte one too) answered seconds late, eight reads of the 1 MB board on their way
// from one phone. What held it: each read of a board priced every slip again at its legs' newest reads, a 30-step
// search and up to 400 integrals a slip, 5,250 slips on the Kalshi NFL tab, every 4 seconds a device.
// Three parts, no network, no real key:
//   1. legFair's kept answers are the sums themselves: moveJoint against the search written out here in full (two
//      legs, a forced three, three legs with their r's), to the last digit, asked twice; triWanted lists a three-leg
//      slip's joints not kept yet and nothing once they are put back.
//   2. A real server.js on a made-up slate (the builders' golden slips copied out to 5,250 on the Kalshi NFL boards,
//      770 on Novig's, 2,700 on Polymarket's, 1,500 on ProphetX's; the stand-in leg refresh moves every leg): three
//      devices read the Kalshi NFL tab, Compare NFL and the Novig NFL tab every 4 s, and a small request beside them
//      every 100 ms must not wait (median under 100 ms, worst under 1.5 s; before: 5.7 s and 23 s on this machine),
//      and the server is never "held" a second. The same boards read with TRI_WORKERS=0 give the same numbers.
//   3. The pages in Chromium: Compare, Synth and the Scanner page do not read while their tab is not the one on
//      screen and read at once when it is again; a book tab does not start a second read behind one still on its way.
// Expected final line: "ALL SERVER SPEED CHECKS PASS". About a minute and a half.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), { spawn } = require('child_process');
const F = require('../legFair.js');

const ROOT = path.join(__dirname, '..'), PUB = path.join(ROOT, 'public');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
let seed = 11;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

// ---- 1. the numbers ----------------------------------------------------------------------------------------------
// legFair's sums as they were before anything was kept (12-12), written out: ncdf, nppf's 100 halvings, joint.
function ncdf(x) {
  const z = Math.abs(x) / Math.SQRT2, t = 1 / (1 + 0.3275911 * z);
  const y = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-z * z);
  return x >= 0 ? 1 - y / 2 : y / 2;
}
function nppf(p) { let lo = -10, hi = 10; for (let n = 0; n < 100; n++) { const mid = (lo + hi) / 2; if (ncdf(mid) < p) lo = mid; else hi = mid; } return (lo + hi) / 2; }
function joint(r, a, b) {
  const x = nppf(a), y = nppf(b), n = 200, h = r / n;
  let tot = 0;
  for (let i = 0; i <= n; i++) {
    const rho = i * h, q = 1 - rho * rho;
    const f = Math.exp(-(x * x - 2 * rho * x * y + y * y) / (2 * q)) / (2 * Math.PI * Math.sqrt(q));
    tot += f * (i === 0 || i === n ? 1 : i % 2 ? 4 : 2);
  }
  return Math.min(Math.max(a * b + tot * h / 3, 0, a + b - 1), a, b);
}
const pairMove = (oa, ob, j, na, nb) => { let a = -0.99, b = 0.99; for (let n = 0; n < 30; n++) { const mid = (a + b) / 2; if (joint(mid, oa, ob) < j) a = mid; else b = mid; } return joint((a + b) / 2, na, nb); };
function numbers() {
  const p4 = () => Math.round((0.15 + rnd() * 0.7) * 1e4) / 1e4;
  let same = 0, n = 0, again = 0;
  for (let i = 0; i < 400; i++) {
    const old = [p4(), p4()], now = [p4(), p4()], j = joint(0.1 + rnd() * 0.7, old[0], old[1]);
    const row = { j, legs: [{ stat: 'rec' }, { stat: 'ryds' }] };
    const got = F.moveJoint(row, old, now), want = pairMove(old[0], old[1], j, now[0], now[1]);
    n++; if (got === want) same++;
    if (F.moveJoint(row, old, now) === got) again++;
    if (i < 40) { if (F.joint(0.3, old[0], old[1]) !== joint(0.3, old[0], old[1])) same = -1e9; }   // joint itself (nppf's early stop)
  }
  ok(same === n && again === n, `two legs: moveJoint is the 30-step search and the joint, to the last digit (${same} of ${n}), and the same asked again`);
  same = 0; n = 0;
  for (let i = 0; i < 200; i++) {
    const old = [p4(), p4(), p4()], now = [p4(), p4(), p4()], j = joint(0.4, old[1], old[2]);
    const row = { j, forced: true, legs: [{ stat: 'pts' }, { stat: 'tpm' }, { stat: 'reb' }] };   // points beside threes: the points leg does not count
    n++; if (F.moveJoint(row, old, now) === pairMove(old[1], old[2], j, now[1], now[2])) same++;
  }
  ok(same === n, `a forced three-leg slip: the two legs that count, the same way (${same} of ${n})`);
  // three legs with their r's: the joints wanted are listed and not worked out; put back, none is wanted, and reprice gives triSafe's own
  const rs = [0.31, 0.22, 0.18], legs = [0.52, 0.41, 0.36].map((p, i) => ({ id: 'L' + i, stat: ['rec', 'yds', 'td'][i], line: [4.5, 49.5, 0.5][i], side: 'over', p, fair: 100 }));
  const row = { key: 'tri', player: 'Made Up', legs, rs, j: 0.14, slip_x: 8, at: 1000, starts: Date.now() + 3600e3 };
  const items = [{ league: 'kalshinfltri', sport: 'nfl', row, wide: false }];
  const idx = F.build(items);
  F.addReads(idx, { ['nfl|made up|rec|4.5|' + F.gameDay(row.starts)]: { over: 0.5512 } }, 2000);
  const t0 = Date.now(), want = F.triWanted(items, idx), took = Date.now() - t0;
  ok(want.length === 2 && want.every(w => typeof w[0] === 'string' && w[1].length === 3 && w[2].length === 3) && took < 50, `a three-leg slip whose leg moved: its two joints (old legs, new legs) are listed, not worked out (${want.length}, ${took} ms)`);
  for (const [k, ps, r3] of want) F.triPut(k, F.triSafe(ps, r3));   // (what legFairWorker.js sends back)
  ok(F.triWanted(items, idx).length === 0, 'put back, none is wanted');
  const out = F.reprice('nfl', row, idx).row, by = Object.fromEntries(want.map(w => [w[1].join(), F.triSafe(w[1], w[2])]));
  const wantJ = Math.min(by['0.5512,0.41,0.36'] * 0.14 / by['0.52,0.41,0.36'], 0.36);
  ok(out.j === wantJ && out.legs[0].p === 0.5512, `and the slip is priced at them (joint ${out.j.toFixed(6)})`);
}

// ---- 2. the server -----------------------------------------------------------------------------------------------
const GOLD = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'builders', 'golden.json'), 'utf8')).runs;
const WANT = { 'novig:nfl': ['nfl', 770], 'kalshi:nfl': ['kalshinfl', 2900], 'kalshi:nflline': ['kalshinflline', 1300], 'kalshi:nfltri': ['kalshinfltri', 900], 'kalshi:nflq1': ['kalshinflq1', 150],
  'polymarket:nfl': ['kalshipolynfl', 1500], 'polymarket:nflline': ['kalshipolynflline', 700], 'polymarket:nfltri': ['kalshipolynfltri', 400], 'polymarket:nflq1': ['kalshipolynflq1', 100],
  'prophetx:nfl': ['pxnfl', 1500] };
// The golden slips copied out: copy c is another game and another player (its tickers, outcome ids and name carry c).
function slate(now) {
  const out = {};
  for (const [g, [board, n]] of Object.entries(WANT)) {
    // (the golden file has no Polymarket NFL 1Q slip since 12-16: Kalshi's of the same board stand in, so the slate is as big)
    const src = GOLD[g].rows.length ? GOLD[g].rows : GOLD[g.replace(/^polymarket:/, 'kalshi:')].rows, rows = [];
    for (let i = 0; rows.length < n; i++) {
      const c = Math.floor(i / src.length), r0 = src[i % src.length];
      let t = JSON.stringify(r0);
      if (c) t = t.replace(/26DEC(\d\d)/g, `26DEC$1X${c}`).replace(/"nv-/g, `"nv${c}-`);
      const r = JSON.parse(t);
      if (c) { if (r.player) r.player = r.player + ' ' + c; if (String(r.key) === String(r0.key)) { r.key = String(r.key) + '#' + c; for (const L of r.legs || []) if (L && L.id != null) L.id = String(L.id) + '-' + c; } }
      const fx = r.j > 0 ? 1 / r.j : 3, x = fx * (0.9 + rnd() * 0.25), b = x - 1, qk = Math.max(0, (r.j * b - (1 - r.j)) / b) * 25;
      Object.assign(r, { type: 'row', slip_x: x, fair_x: fx, ev: r.j * x - 1, qk, wager: qk * 2.5, at: now / 1000 - 60 - rnd() * 3000, starts: now + (3 + (c % 8)) * 3600e3 });
      rows.push(r);
    }
    out[board + ':0'] = { started: now - 600e3, finished: now - 60e3, total: n, done: n, rows };
  }
  return out;
}
function boot(dir, port, extra) {
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(port), INJURY_REPORT: '0', NBA_DATA_DIR: dir, NOVIG_LIVE_DIR: '', PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'), STUB_SECS: '1',
    STUB_LEGFV: path.join(dir, 'moves.json'), LEG_REFRESH_S: '5', LEG_FAST: '0', PUSH: '0',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', PROPHETX_ACCESS_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', NOVIG_READ_KEY_ID: '' }, extra || {});
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = '';
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
const H = { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER };
async function get(port, url) { const t0 = performance.now(), r = await fetch(`http://127.0.0.1:${port}${url}`, { headers: H }), t = await r.text(); return { s: r.status, ms: performance.now() - t0, t }; }
async function up(port) { for (let i = 0; i < 150; i++) { try { await fetch(`http://127.0.0.1:${port}/healthz`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); }
const KTAB = '/api/nba/novig-scan?league=kalshinflall&min=-100', CMP = '/api/nba/best?sport=nfl', NTAB = '/api/nba/novig-scan?league=nfl';
// the numbers a page shows of each slip, by its key
const shownOf = t => { const m = {}; for (const r of JSON.parse(t).rows) m[r.board + '|' + r.key] = [r.j, r.fair, r.ev, r.qk, r.wager, (r.legs || []).map(L => L.p)]; return m; };
// wait until the stand-in refresh's reads are in: a known slip's first leg is served at the refresh's value for it
async function moved(port, key, p) {
  for (let i = 0; i < 80; i++) {
    const r = await get(port, KTAB), row = r.s === 200 ? JSON.parse(r.t).rows.find(x => x.key === key) : null;
    if (row && row.legs[0].p === p) return r;
    await sleep(500);
  }
  return null;
}

async function server() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speed-')), now = Date.now(), boards = slate(now);
  fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify(boards));
  // the stand-in refresh's answers: every watched leg at another value (so every slip is priced again), the same each run
  const items = [];
  for (const [k, b] of Object.entries(boards)) for (const row of b.rows) items.push({ league: k.split(':')[0], sport: 'nfl', row, wide: false, book: 'kalshi' });
  const moves = {};
  for (const [k, v] of Object.entries(F.watch(items))) { moves[k] = {}; for (const sd of v.sides) moves[k][sd] = Math.round((0.3 + rnd() * 0.4) * 1e4) / 1e4; }
  fs.writeFileSync(path.join(dir, 'moves.json'), JSON.stringify(moves));
  const row0 = boards['kalshinfl:0'].rows[0], k0 = F.legKey('nfl', row0.legs[0], row0, 0), p0 = moves[k0][F.keySide(k0, row0.legs[0])];
  const tri = items.filter(it => it.row.legs.length === 3 && Array.isArray(it.row.rs)).length;
  const port = require('./_port')();
  let srv = boot(dir, port), plain = null;
  try {
    await up(port);
    const first = await moved(port, row0.key, p0);
    ok(!!first, 'the Kalshi NFL tab answers with its slips priced at the refresh\'s reads');
    const n = first ? JSON.parse(first.t).rows.length : 0;
    // (5,250 on the boards; a few hundred are held back once the refresh has moved their legs, as on any read)
    ok(n >= 4500, `the four Kalshi NFL boards' slips are in the answer (${n} of 5,250; ${tri} three-leg slips with their r's on the boards)`);
    // three devices for 20 s, each reading its board every 4 s as the pages do, and a small request every 100 ms
    const T = { small: [], [KTAB]: [], [CMP]: [], [NTAB]: [] }, bad = [];
    const ask = (k, url) => get(port, url).then(r => { T[k].push(r.ms); if (r.s !== 200) bad.push(url + ' ' + r.s); }, e => bad.push(url + ' ' + e.message));
    const timers = [setInterval(() => ask('small', '/api/nba/kalshi-alt'), 100)], waits = [];
    [[KTAB, 0], [CMP, 1300], [NTAB, 2600]].forEach(([u, d]) => waits.push(setTimeout(() => { ask(u, u); timers.push(setInterval(() => ask(u, u), 4000)); }, d)));
    await sleep(20000);
    timers.forEach(clearInterval); waits.forEach(clearTimeout);
    await sleep(4000);
    const q = (a, p) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))], ms = v => Math.round(v) + ' ms';
    ok(!bad.length, 'every request answered' + (bad.length ? ': ' + bad.slice(0, 3).join('; ') : ''));
    console.log(`     a small request: ${T.small.length} asks, median ${ms(q(T.small, 0.5))}, worst ${ms(Math.max(...T.small))}; the Kalshi NFL tab median ${ms(q(T[KTAB], 0.5))}, Compare NFL ${ms(q(T[CMP], 0.5))}, the Novig NFL tab ${ms(q(T[NTAB], 0.5))}`);
    ok(T.small.length >= 150 && q(T.small, 0.5) < 100, `a small request beside them does not wait: median ${ms(q(T.small, 0.5))} (under 100 ms; it was 5.7 s)`);
    ok(Math.max(...T.small) < 1500, `and never long: worst ${ms(Math.max(...T.small))} (under 1.5 s; it was 23 s)`);
    ok(T[KTAB].length >= 5 && Math.max(...T[KTAB]) < 3000 && Math.max(...T[CMP]) < 4000, `the Kalshi NFL tab and Compare are answered each time (worst ${ms(Math.max(...T[KTAB]))} and ${ms(Math.max(...T[CMP]))})`);
    const held = (srv.out.match(/\[lag\] the server was held \d+ ms/g) || []);
    ok(!held.length, `the server was never held a second (${held.length ? held.slice(0, 3).join(', ') : 'no [lag] line'})`);
    ok(!/\[tri\] (the worker stopped|no worker)/.test(srv.out), 'the three-leg joints were worked out on the worker threads');
    // a list is worked out in pieces (nvPieces, 1-1): the longest a small request waits while one is read, as a share of
    // the read itself (so a slow machine does not matter), the middle of seven reads
    for (const [name, url] of [['the Kalshi NFL tab', KTAB.replace('min=-100', 'min=8')], ['Compare NFL', CMP]]) {
      const share = [], most = [];
      for (let i = 0; i < 7; i++) {
        let done = false, worst = 0;
        const big = get(port, url).then(r => { done = true; return r.ms; });
        while (!done) { const r = await get(port, '/healthz'); worst = Math.max(worst, r.ms); }
        share.push(worst / (await big)); most.push(worst);
      }
      ok(q(share, 0.5) < 0.5, `small requests get through while ${name} is worked out: the longest waits ${Math.round(q(share, 0.5) * 100)}% of the read, ${ms(q(most, 0.5))} (under 50%)`);
    }
    const withW = shownOf((await get(port, KTAB)).t), cmpW = shownOf((await get(port, CMP)).t);
    srv.kill('SIGKILL'); srv = null;
    await sleep(500);
    // the same boards with no worker thread: a read works the joints out itself, and the numbers are the same
    const port2 = port + 1;
    plain = boot(dir, port2, { TRI_WORKERS: '0' });
    await up(port2);
    const p1 = await moved(port2, row0.key, p0);
    const noW = p1 ? shownOf(p1.t) : {}, cmpN = shownOf((await get(port2, CMP)).t);
    const diff = (a, b) => Object.keys(a).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])).length + Object.keys(b).filter(k => !(k in a)).length;
    ok(Object.keys(withW).length >= 4500 && diff(withW, noW) === 0, `with TRI_WORKERS=0 the Kalshi NFL tab's ${Object.keys(noW).length} slips have the same joint, fair value, EV, stake and legs (${diff(withW, noW)} differ)`);
    ok(Object.keys(cmpW).length > 1000 && diff(cmpW, cmpN) === 0, `and Compare NFL's ${Object.keys(cmpN).length} (${diff(cmpW, cmpN)} differ)`);
  } catch (e) { fails++; console.log('FAIL ' + (e && e.stack ? e.stack : e)); if (srv) console.log(srv.out.slice(-1500)); }
  finally { for (const p of [srv, plain]) if (p) p.kill('SIGKILL'); try { require('./_rmdir')(dir); } catch (_) {} }
}

// ---- 3. the pages ------------------------------------------------------------------------------------------------
async function pages() {
  const { chromium } = require('playwright');
  const now = Date.now(), asked = [];
  let slow = 0;   // ms a board read takes to answer
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const json = (o, d) => setTimeout(() => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); }, d || 0);
    if (u.pathname === '/tabs.html') {   // the site's tab bar, cut down: each page in a frame, one frame displayed
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end('<!doctype html><body>' + ['best.html', 'synth.html', 'scanner.html', 'nba_scan.html?kalshi=1'].map((s, i) =>
        `<div class="tab" id="t${i}" style="display:${i === 3 ? 'block' : 'none'}"><iframe src="${s}" style="width:400px;height:600px"></iframe></div>`).join('') +
        '<script>function show(n){document.querySelectorAll(".tab").forEach((d,i)=>d.style.display=i===n?"block":"none")}</script></body>');
    }
    if (u.pathname.startsWith('/api/')) asked.push({ p: u.pathname, at: Date.now() });
    if (u.pathname === '/api/nba/best') return json({ sport: u.searchParams.get('sport'), now, books: ['novig', 'kalshi'], status: [{ book: 'kalshi', scanning: true, finished: now }], old: 0, oldH: 1, out: 0, rows: [] });
    if (u.pathname === '/api/nba/novig-scan') return json({ now, league: u.searchParams.get('league'), wide: false, scanning: false, busy: null, boards: [], rows: [], out: 0, started: now, finished: now, total: 0, done: 0, oldH: 1, why: {}, events: [] }, slow);
    if (u.pathname === '/api/nba/synth') return json({ sport: u.searchParams.get('sport') || 'nba', now, rows: [], books: [] });
    if (u.pathname === '/api/nba/scanner') return json({ now, books: [], boards: [] });
    if (u.pathname === '/api/nba/kalshi-positions') return json({ positions: [], file: [], synced: {}, at: now, now });
    if (u.pathname === '/api/nba/poly-positions') return json({ positions: [], at: now, now });
    if (u.pathname.startsWith('/api/')) return json({});
    const f = path.join(PUB, decodeURIComponent(u.pathname));
    if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k'); });
    await page.goto(base + '/tabs.html');
    const count = (p, since) => asked.filter(a => a.p === p && a.at >= since).length;
    // the Kalshi tab is the one on screen; Compare, Synth and Scanner are loaded in frames that are not displayed
    await page.waitForTimeout(7000);
    ok(count('/api/nba/best', 0) === 0 && count('/api/nba/synth', 0) === 0 && count('/api/nba/scanner', 0) === 0,
      `Compare, Synth and Scanner, not on screen for 7 s: no read (${count('/api/nba/best', 0)}, ${count('/api/nba/synth', 0)}, ${count('/api/nba/scanner', 0)})`);
    ok(count('/api/nba/novig-scan', 0) >= 2, `the tab on screen reads every 4 s (${count('/api/nba/novig-scan', 0)} reads)`);
    for (const [i, p, name] of [[0, '/api/nba/best', 'Compare'], [1, '/api/nba/synth', 'Synth'], [2, '/api/nba/scanner', 'Scanner']]) {
      const t = Date.now();
      await page.evaluate(n => show(n), i);
      await page.waitForTimeout(900);
      ok(count(p, t) >= 1, `${name} shown: read at once (${count(p, t)} in 0.9 s)`);
    }
    // Compare's scan is "running" (4-second reads): left again, it stops reading
    await page.evaluate(() => show(3));
    const t1 = Date.now();
    await page.waitForTimeout(300);
    ok(count('/api/nba/novig-scan', t1) >= 1, 'the Kalshi tab tapped again: read at once, not at its next 4-second turn');
    await page.waitForTimeout(6000);
    ok(count('/api/nba/best', t1 + 300) === 0, `Compare, left with a scan running: no read in the next 6 s (${count('/api/nba/best', t1 + 300)})`);
    // a slow server: the read takes 11 s to answer; the 4-second turn does not send more behind it
    slow = 11000;
    await page.waitForTimeout(4500);   // (the next turn's read is now on its way, and slow)
    const t2 = Date.now();
    await page.waitForTimeout(9000);
    ok(count('/api/nba/novig-scan', t2) === 0, `a read 11 s on its way: no second read behind it (${count('/api/nba/novig-scan', t2)} more in 9 s; there were two)`);
    slow = 0;
    await page.waitForTimeout(6500);
    ok(count('/api/nba/novig-scan', t2 + 9000) >= 1, 'answered, the turns go on');
  } catch (e) { fails++; console.log('FAIL ' + (e && e.stack ? e.stack : e)); }
  finally { await browser.close(); srv.close(); }
}

(async () => {
  numbers();
  await server();
  await pages();
  console.log(fails ? `${fails} SERVER SPEED CHECK(S) FAILED` : 'ALL SERVER SPEED CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
