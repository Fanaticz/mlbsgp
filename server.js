// Express server: serves /public, the scan boards, the bet ledgers and the Kalshi group.
// Keys stay server-side in the environment (see CLAUDE.md).

const express = require('express');
const compression = require('compression');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
// Railway's edge is the one proxy in front: req.ip is the caller's address as the edge saw it,
// not what the caller wrote in X-Forwarded-For. The passcode lockout below counts by it.
app.set('trust proxy', 1);

app.use(compression());
app.use(express.json({ limit: '25mb' }));
// The tab bar page (public/index.html) is never kept by a phone (Max, 12-19, a screenshot of the Polymarket tab inside
// the tab bar of before 12-16, words along the top and no logos at the foot: "Sometimes when I load app, the old format
// shows up. It's hidden somewhere"). `no-cache` below makes a normal load ask again, but a phone bringing the saved app
// back after closing it restores its last address (/?sport=polyscan ...) from its own copy without asking, and it had one
// copy an address, some of them days old. So this page goes out `no-store`, and carries a stamp of its own bytes
// (data-v on <html>); /api/app-version says the stamp now. The page asks when it is shown, and each board in it asks
// for its tab bar (utils/fmt.js appFresh): a tab bar with another stamp, or with none (a copy from before today), is
// loaded again, once.
const APP_PAGE = path.join(__dirname, 'public', 'index.html');
let APP_PAGE_AT = null;   // { mtime, v, html }
function appPage() {
  const fsx = require('fs'), st = fsx.statSync(APP_PAGE);
  if (!APP_PAGE_AT || APP_PAGE_AT.mtime !== st.mtimeMs) {
    const raw = fsx.readFileSync(APP_PAGE, 'utf8');
    const v = require('crypto').createHash('sha256').update(raw).digest('hex').slice(0, 12);
    APP_PAGE_AT = { mtime: st.mtimeMs, v, html: raw.replace('<html lang="en">', `<html lang="en" data-v="${v}">`) };
  }
  return APP_PAGE_AT;
}
app.get(['/', '/index.html'], (req, res, next) => {
  let p; try { p = appPage(); } catch (_) { return next(); }
  res.set('Cache-Control', 'no-store');
  res.type('html').send(p.html);
});
app.get('/api/app-version', (req, res) => {
  res.set('Cache-Control', 'no-store');
  try { res.json({ v: appPage().v }); } catch (_) { res.json({ v: null }); }
});
app.use(express.static(path.join(__dirname, 'public'), {
  /* Default per-file cache window. Keeps the big public/data/*.json
     aggregates (~30 MB) cacheable for an hour — they only change on
     aggregator rebuilds and aren't iteration-sensitive. */
  maxAge: '1h',
  /* Override for the three iteration-sensitive asset classes.
     Under the blanket 1h maxAge a phone kept serving the old pages
     and /utils/*.js for about an hour after a deploy (2026-04-20).
     `no-cache` means every page load revalidates
     against the server via ETag/Last-Modified. If the file hasn't
     changed, Express returns 304 and the client uses its local copy
     (fast). If it has, the new bytes go out immediately (correct).
     The revalidate cost is small beside the stale pages it prevents. */
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html') || filePath.endsWith('.js') || filePath.endsWith('.css')) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  },
}));

// Which interpreter runs the Python helpers (scans, feeds, Pinnacle).
// image) `python3` is right; on Windows the launcher is usually `python` and
// `python3` either doesn't exist or is the Store stub that opens a web page —
// which surfaced as an opaque "exited with code 9009". Resolve it
// once at boot: PYTHON env wins, else the platform default, and fall back to
// whichever of python3/python actually answers --version.
const PYTHON = (function resolvePython() {
  const explicit = (process.env.PYTHON || '').trim();
  if (explicit) return explicit;
  const candidates = process.platform === 'win32'
    ? ['python', 'python3', 'py']
    : ['python3', 'python'];
  for (const cmd of candidates) {
    try {
      const probe = require('child_process').spawnSync(cmd, ['--version'], { timeout: 5000 });
      // A Windows Store stub exits non-zero (or errors) instead of printing a
      // version, so status===0 is the real check, not merely "no error".
      if (!probe.error && probe.status === 0) return cmd;
    } catch (_) { /* try the next candidate */ }
  }
  return candidates[0];   // nothing answered; let the spawn fail loudly
})();
console.log('Python interpreter: ' + PYTHON + ' (override with PYTHON=...)');

// GET /api/pinnacle/nba-props — today's NBA main lines from Pinnacle (player
// props with both prices, game and team totals). The NBA dashboard prices its
// plug-in r at these lines and opens the prop builder on them. Two league-wide
// calls through pinnacle.py (pinnacle.nba_props); cached two minutes.
const PIN_PY = path.join(__dirname, '.claude', 'skills', 'nba-sgp-fv', 'pinnacle.py');
let PIN_NBA_CACHE = null;
const PIN_NBA_TTL_MS = 2 * 60 * 1000;

app.get('/api/pinnacle/nba-props', (req, res) => {
  if (PIN_NBA_CACHE && Date.now() - PIN_NBA_CACHE.ts < PIN_NBA_TTL_MS) {
    return res.json(Object.assign({}, PIN_NBA_CACHE.body, { cached: true }));
  }
  nvPyFile([PIN_PY, '--nba-props'], { timeout: 60000, maxBuffer: 16e6 }, (e, out, err) => {
    let result = null;
    try { result = JSON.parse(String(out || '').trim().split('\n').pop() || 'null'); } catch (_) { /* below */ }
    if (!result) return res.status(500).json({ error: 'Pinnacle NBA props failed: ' + ((e && e.message) || String(err || '').slice(-200) || 'no output') });
    if (!result.error) PIN_NBA_CACHE = { ts: Date.now(), body: result };
    return res.json(result);
  });
});

// Boards, ledgers and the rest of what outlives a redeploy are kept in NBA_DATA_DIR (a Railway volume).
const fs = require('fs');
// The scans make way for a pressed Fetch PM (Max, 12-5: "When a fetch pm is pressed, can all the other scans pause for 5
// seconds then fetch"): Auto-scan's passes on the same keys and address had the books turn the Fetch PM away (Polymarket's
// 429, ProphetX's refused quote). nvHold(true) writes a time into NV_HOLD_FILE; every request a pass makes to a book
// waits while that time is ahead (hold.py: Kalshi's, Polymarket's and ProphetX's calls, Novig's quote gate). The
// Fetch PM starts NV_HOLD_MS later and its own scripts never wait there (only the passes are given the file's name).
// nvHold(false) takes the file away when it ends, and the passes go on from where they were. The time written is
// NV_HOLD_MAX_MS ahead, so a server that stops mid-fetch holds no pass for longer. The button's Fetch PM only: Compare's
// rescans, one slip after another, run as before.
const NV_HOLD_FILE = path.join(require('os').tmpdir(), `nv_scan_hold_${process.pid}`);
const NV_HOLD_MS = Math.max(0, Number(process.env.NV_HOLD_MS) || 5000);
const NV_HOLD_MAX_MS = 150 * 1000;
function nvHold(on) {
  try {
    if (on) fs.writeFileSync(NV_HOLD_FILE, String((Date.now() + NV_HOLD_MAX_MS) / 1000));
    else fs.rmSync(NV_HOLD_FILE, { force: true });
  } catch (e) { console.log('[hold] ' + e.message); }
}
nvHold(false);   // (one left by a server that stopped mid-fetch)
const NBA_DATA_DIR = process.env.NBA_DATA_DIR || '/data/nba';

// GET /api/nba/scoreboard?dates=YYYYMMDD — ESPN's NBA scoreboard, relayed for
// browsers that can't reach ESPN themselves (nba.html tries ESPN first).
const NBA_SB_CACHE = new Map();  // dates -> { ts, body }
app.get('/api/nba/scoreboard', async (req, res) => {
  const dates = String(req.query.dates || '');
  if (!/^\d{8}$/.test(dates)) return res.status(400).json({ error: 'dates=YYYYMMDD' });
  const hit = NBA_SB_CACHE.get(dates);
  if (hit && Date.now() - hit.ts < 60 * 1000) return res.json(hit.body);
  try {
    const r = await fetch(`https://site.web.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${dates}`);
    if (!r.ok) return res.status(502).json({ error: `ESPN answered ${r.status}` });
    const body = await r.json();
    if (NBA_SB_CACHE.size > 20) NBA_SB_CACHE.clear();
    NBA_SB_CACHE.set(dates, { ts: Date.now(), body });
    return res.json(body);
  } catch (e) {
    return res.status(502).json({ error: 'ESPN scoreboard failed: ' + e.message });
  }
});

// ---- NBA: Novig SGP scanner (public/nba_scan.html) -------------------------
// .claude/skills/nba-sgp-fv/scan.py quotes every same-player combo worth
// asking Novig about and streams one JSON event per line. Novig's quote limit
// is per IP (one a second), so one pass runs at a time, here on the server.
// The page polls this route for the board. A pass starts when the Fetch
// button is pressed, or from the auto-scan cycle below while it is switched on.
const NV_SCAN_PY = path.join(__dirname, '.claude', 'skills', 'nba-sgp-fv', 'scan.py');

// BOOK TABLE BEGIN
// The four books in one table (Max, 12-8: "We had a Novig scanner, then a Poly scanner, and then we added on a Kalshi
// scanner. It just felt very patchworky"). Per book: its name as the pages and log say it, its scanner script (a Novig
// board runs scan.py; the others their own: NV_BOOK_SCRIPT), the NAMES of the variables its keys are in (never their
// values), its live feed or list reader (feed: the script, the log tag, the variable that turns it off, and whether
// it waits on a Fetch PM's hold), and what its own routes need: the Bet's time box (betS), the positions read's
// (positions), the week's combo allowance (comboCap) and what Auto-scan leaves of it (cycleRoom). scanArgs: the
// --league its script is given for one of its boards. The tables and routes below read this one.
const NV_PY_DIR = path.join(__dirname, '.claude', 'skills', 'nba-sgp-fv');
const NV_BOOKS = {
  novig: { name: 'Novig', script: NV_SCAN_PY, keys: ['NOVIG_READ_KEY_ID', 'NOVIG_READ_KEY'],   // (the live feed's alone: the scans quote keyless)
    feed: { py: 'novig_live.py', tag: 'novig-live', off: 'NOVIG_LIVE' } },
  kalshi: { name: 'Kalshi', script: path.join(NV_PY_DIR, 'scan_kalshi.py'), keys: ['KALSHI_KEY_ID', 'KALSHI_PRIVATE_KEY'],
    feed: { py: 'kalshi_live.py', tag: 'kalshi-live', off: 'KALSHI_LIVE', hold: false },
    scanArgs: board => ['--league', board.slice(6)], betS: 60, positions: { timeout: 45 * 1000, maxBuffer: 4 << 20 },
    comboCap: 5000, cycleRoom: 300 },
  // (a Polymarket board is 'kalshipoly...': its --league is the name past 'kalshi', as a Kalshi board's)
  polymarket: { name: 'Polymarket', script: path.join(NV_PY_DIR, 'scan_polymarket.py'), keys: ['POLYMARKET_KEY_ID', 'POLYMARKET_SECRET_KEY'],
    feed: { py: 'poly_live.py', tag: 'poly-live', off: 'POLY_LIVE', hold: true },
    scanArgs: board => ['--league', board.slice(6)], betS: 75, positions: { timeout: 60 * 1000, maxBuffer: 8 << 20 },
    comboCap: Math.max(1, Number(process.env.POLY_COMBO_CAP) || 3000), cycleRoom: 200 },
  // (ProphetX's lists of markets read once a minute, and its live books off its websocket in the same process since
  // 12-24: px_list.py, px_live.py. ProphetX NBA's script takes no --league)
  prophetx: { name: 'ProphetX', script: path.join(NV_PY_DIR, 'scan_prophetx.py'), keys: ['PROPHETX_ACCESS_KEY', 'PROPHETX_SECRET_KEY'],
    feed: { py: 'px_list.py', tag: 'px-list', off: 'PX_LIST', hold: true },
    scanArgs: board => (board !== 'pxnba' ? ['--league', board.slice(2)] : []) },
};
// Every one of a book's key variables set (and not blank).
const nvBookKeyed = book => NV_BOOKS[book].keys.every(k => (process.env[k] || '').trim());
// Every Python script the server runs is started through these two: the interpreter, then argv (the script first).
// nvPy is child_process.spawn, nvPyFile is execFile, with the options as given (no env: the server's own).
const nvPy = (argv, opts) => require('child_process').spawn(PYTHON, argv, opts);
const nvPyFile = (argv, opts, cb) => require('child_process').execFile(PYTHON, argv, opts, cb);
// A script's answer: its last line of output, as JSON (null when it is not).
const nvJsonLast = out => { try { return JSON.parse(String(out).trim().split('\n').pop()); } catch (_) { return null; } };
// A script's output one JSON event a line (a scan pass): onEvent gets each; a line that is not JSON, or an event
// onEvent throws on, is passed over.
function nvJsonLines(stream, onEvent) {
  let buf = '';
  stream.on('data', chunk => {
    buf += chunk;
    for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
      try { onEvent(JSON.parse(buf.slice(0, i))); } catch (_) { /* not an event line */ }
    }
  });
}
// One question to a script: input (JSON) on its stdin, its answer the last line it prints. o: { env, input, ms (killed
// after, none: never), stderr ('ignore': not read), spawn (starts it, for the Bet's warm spare) }. done is called once:
// { start: message } (it could not start), { timeout: true } (killed at ms), or { r, err } (r its answer or null, err
// the last line it wrote to stderr, or ''). Returns the process (null when it could not start).
function nvPyAsk(argv, o, done) {
  let out = '', err = '', over = false, timer = null, proc;
  const end = v => { if (over) return; over = true; clearTimeout(timer); done(v); };
  try { proc = o.spawn ? o.spawn() : nvPy(argv, { stdio: ['pipe', 'pipe', o.stderr || 'pipe'], env: o.env }); }
  catch (e) { end({ start: e.message }); return null; }
  if (o.ms) timer = setTimeout(() => { proc.kill(); end({ timeout: true }); }, o.ms);
  proc.stdout.on('data', c => { out += c; });
  if (proc.stderr && o.stderr !== 'ignore') proc.stderr.on('data', c => { err = (err + c).slice(-2000); });
  proc.on('error', e => end({ start: e.message }));
  proc.on('close', () => end({ r: nvJsonLast(out), err: err.trim().split('\n').pop() || '' }));
  proc.stdin.on('error', () => {});
  proc.stdin.end(JSON.stringify(o.input));
  return proc;
}
// A feed that runs as long as the server does (Novig's, Kalshi's and Polymarket's websockets, ProphetX's list reader):
// F is its state ({ tag, proc, wait, timer }), started again by again() with a backoff when it stops.
function nvFeedRun(F, script, env, again) {
  const t0 = Date.now();
  let p;
  try { p = nvPy([script, '--stream'], { stdio: ['ignore', 'ignore', 'pipe'], env }); }
  catch (e) { console.log(`[${F.tag}] could not start: ${e.message}`); F.timer = setTimeout(again, 60000); return; }
  F.proc = p;
  p.stderr.on('data', d => { for (const l of String(d).split('\n')) if (l.trim()) console.log(`[${F.tag}] ` + l.trim().slice(0, 300)); });
  // (a process that can't be started sends 'error' and no 'exit': the feed then stayed off until a redeploy, 12-22)
  let over = false;
  const stopped = code => {
    if (over) return;
    over = true;
    F.proc = null;
    F.wait = Date.now() - t0 > 120000 ? 5000 : Math.min(300000, F.wait * 2);
    console.log(`[${F.tag}] stopped (${code}); again in ${Math.round(F.wait / 1000)} s`);
    if (!F.timer) F.timer = setTimeout(again, F.wait);
  };
  p.on('error', e => { console.log(`[${F.tag}] ` + e.message); if (p.pid === undefined) stopped('not started'); });
  p.on('exit', stopped);
}
// BOOK TABLE END

// Novig's live feed (novig_live.py; Max, 12-4: "Let's use websocket"). With a read key set, one process holds
// Novig's websocket for the whole server and keeps every watched market's best bids in a file beside the boards;
// novig.catalog() answers from it, so a pass's legs are Novig's as of a second ago and no catalog request is made
// for them. It does not make slip quotes faster (Novig's keyless parlay quote, 10 then 1 a second, per IP).
//   NOVIG_READ_KEY_ID, NOVIG_READ_KEY (a `trading::read` key: scripts/novig_read_key.py makes one)
//   NOVIG_LIVE=0 turns it off; NOVIG_STREAM_LEAGUES (NBA,NHL,NFL,NCAAB,NCAAF) says what it watches, in that order.
// The private half is kept here and given to that process alone: the other scripts never see it.
const NV_LIVE_PY = path.join(NV_PY_DIR, NV_BOOKS.novig.feed.py);
const NV_LIVE_KEY = { id: (process.env.NOVIG_READ_KEY_ID || '').trim(), pem: process.env.NOVIG_READ_KEY || '', file: process.env.NOVIG_READ_KEY_FILE || '' };
delete process.env.NOVIG_READ_KEY; delete process.env.NOVIG_READ_KEY_FILE;
const NV_LIVE_DIR = (() => {
  const d = process.env.NOVIG_LIVE_DIR || NBA_DATA_DIR;
  try { if (fs.statSync(d).isDirectory()) return d; } catch (_) {}
  return require('os').tmpdir();
})();
process.env.NOVIG_LIVE_DIR = NV_LIVE_DIR;   // (every script reads the feed's files from here)
const NV_LIVE = { tag: NV_BOOKS.novig.feed.tag, proc: null, wait: 5000, timer: null };
const nvLiveOn = () => !!(NV_LIVE_KEY.id && (NV_LIVE_KEY.pem.trim() || NV_LIVE_KEY.file) && process.env[NV_BOOKS.novig.feed.off] !== '0');
function nvLiveStart() {
  NV_LIVE.timer = null;
  if (!nvLiveOn() || NV_LIVE.proc) return;
  const env = Object.assign({}, process.env, { NOVIG_READ_KEY_ID: NV_LIVE_KEY.id, NOVIG_READ_KEY: NV_LIVE_KEY.pem, NOVIG_READ_KEY_FILE: NV_LIVE_KEY.file, PYTHONUNBUFFERED: '1' });
  nvFeedRun(NV_LIVE, NV_LIVE_PY, env, nvLiveStart);
}
process.on('exit', () => { if (NV_LIVE.proc) try { NV_LIVE.proc.kill('SIGTERM'); } catch (_) {} });
// The feed as the Scanner page shows it (its small status file; the bids stay with the scripts).
function nvLiveStatus() {
  if (!nvLiveOn()) return { on: false };
  let j = null;
  try { j = JSON.parse(fs.readFileSync(path.join(NV_LIVE_DIR, 'novig_live_status.json'), 'utf8')); } catch (_) {}
  if (!j) return { on: true, state: NV_LIVE.proc ? 'starting' : 'down' };
  const age = Date.now() - (j.at || 0);
  return { on: true, state: age > 15000 ? 'stale' : j.state, why: j.why || null, watched: j.watched || 0, live: j.live || 0,
           cover: Object.keys(j.cover || {}), up: j.up || null, age };
}
setTimeout(nvLiveStart, 3000);
// The account's Novig taker rebate tier, read with the same key and written to the log (Max, 12-11: "Can you go see
// my tier?"): a minute after boot, then once a day (Novig sets it at 6:00 AM ET). Read only; nothing prices off it.
// The line is "[novig-rebate] {status, reply: {tier, trailingEffectiveVolume, nextTier, parlayRebate, ...}}".
function nvRebateRead() {
  if (!nvLiveOn()) return;
  const env = Object.assign({}, process.env, { NOVIG_READ_KEY_ID: NV_LIVE_KEY.id, NOVIG_READ_KEY: NV_LIVE_KEY.pem, NOVIG_READ_KEY_FILE: NV_LIVE_KEY.file });
  nvPyFile([NV_LIVE_PY, '--rebate'], { env, timeout: 40000 }, (err, out, errOut) => {
    const line = String(out || '').trim() || String(errOut || err || '').trim().slice(0, 300);
    console.log(`[novig-rebate] ${line}`);
  });
}
setTimeout(nvRebateRead, 60000);
setInterval(nvRebateRead, 24 * 3600 * 1000).unref();
// Kalshi's and Polymarket's live feeds (kalshi_live.py, poly_live.py; docs/live_books_plan.md). Max, 12-5: "I think we
// could just do Kalshi and Novig. Those are the 2 largest PMs", then "I guess add poly websocket". One process a book
// keeps its order books in files beside Novig's (NOVIG_LIVE_DIR); scan.two_books weighs them beside Novig's book on
// every board. Started as novig_live.py is: 3 s after boot, again with backoff when it stops, killed on exit.
//   Kalshi: KALSHI_KEY_ID and KALSHI_PRIVATE_KEY set; KALSHI_LIVE=0 turns it off.
//   Polymarket: POLYMARKET_KEY_ID and POLYMARKET_SECRET_KEY set; POLY_LIVE=0 turns it off.
//   ProphetX (Max, 12-24: "Let's add prophetX to FVs"): inside px_list.py; PX_LIVE=0 turns its books off and leaves its
//   lists, PX_LIST=0 both.
// With the keys unset nothing starts, and every board reads each book as it did before (REST).
// Each book's feed state, read off NV_BOOKS (its script, tag, keys and off switch).
const BOOK_LIVE = Object.fromEntries(['kalshi', 'polymarket', 'prophetx'].map(book => {
  const L = NV_BOOKS[book].feed;
  return [book, { py: L.py, tag: L.tag, hold: L.hold, proc: null, wait: 5000, timer: null, on: () => !!(nvBookKeyed(book) && process.env[L.off] !== '0') }];
}));
function bookLiveStart(book) {
  const F = BOOK_LIVE[book];
  F.timer = null;
  if (!F.on() || F.proc) return;
  // Polymarket's feed reads its games every two minutes on the address Fetch PM asks from: it waits while one runs
  // (NV_HOLD_FILE, hold.py), as the passes do. Its listing runs in a thread of its own, so the websocket doesn't wait.
  const extra = F.hold ? { NV_HOLD_FILE } : {};   // (ProphetX's reader too: the same address)
  nvFeedRun(F, path.join(NV_PY_DIR, F.py), Object.assign({}, process.env, { PYTHONUNBUFFERED: '1' }, extra), () => bookLiveStart(book));
}
process.on('exit', () => { for (const F of Object.values(BOOK_LIVE)) if (F.proc) try { F.proc.kill('SIGTERM'); } catch (_) {} });
// A book's feed as the Scanner page shows it, beside Novig's (its status file: <book>_live_status.json).
function bookLiveStatus(book) {
  const F = BOOK_LIVE[book];
  if (!F.on() || (book === 'prophetx' && process.env.PX_LIVE === '0')) return { on: false };
  let j = null;
  try { j = JSON.parse(fs.readFileSync(path.join(NV_LIVE_DIR, `${book}_live_status.json`), 'utf8')); } catch (_) {}
  if (!j) return { on: true, state: F.proc ? 'starting' : 'down' };
  const at = Number(j.at) > 1e11 ? Number(j.at) : Number(j.at) * 1000 || 0;   // (seconds, as the feeds write it)
  const age = Date.now() - at;
  return { on: true, state: age > 15000 ? 'stale' : j.state, why: j.why || null, n: Number(j.n) || 0, age };
}
setTimeout(() => { for (const b of Object.keys(BOOK_LIVE)) bookLiveStart(b); }, 3000);
// Every quote is a live auction sent to all of Novig's parlay pricers, so
// nothing here scans on its own unless auto-scan is on: a pass runs when the
// page's Fetch button asks for one (?now=1), at most once a minute for the
// same board.
const NV_SCAN_NOW_MS = 60 * 1000;
// A pass stuck this long is killed (the NFL tab on a full board, Unders included, ran about 50 minutes). 150 minutes
// since 12-8 (90 before; NV_SCAN_MAX_MIN sets it): the boards have no count of slips now (Max, 12-8: "as many slips as
// possible on every board"), so an uncapped Novig NBA board at one quote a second, or a Kalshi pass re-asking every
// combo its key has made (kept 4 days) beside 1,000 new, can run past 90 minutes and still be working.
const NV_SCAN_MAX_MS = Math.max(10, Number(process.env.NV_SCAN_MAX_MIN) || 150) * 60 * 1000;
// One board per league and book width ("nba:0", "nfl:1", ...). The last pass
// of each is kept, in memory and on disk, until the next Fetch replaces it:
// leaving the page, switching league or a redeploy doesn't lose it (the disk
// copy survives a redeploy only where NBA_DATA_DIR / /data is a volume).
const NV_BOARDS = new Map();
// A pass asks first the rows its board's last pass left at this EV or better
// (a little under fair: those are the ones that cross it), best first.
const NV_LEAD_EV = -0.02, NV_LEAD_MAX = 400;
let NV_RUN = null;   // { proc, key, stop, auto } while a pass is running
let NV_KRUN = null;  // the same for a Kalshi board: its own slot, so it runs beside a Novig pass
// And one for the Polymarket boards (Max, 12-1: why can't Polymarket and Kalshi go at the same time): a Polymarket
// pass asks nothing of Kalshi since the same day, so the two run side by side. kRun / kSet: a board's slot of the two.
let NV_PRUN = null;
// And one for ProphetX NBA (Max, 12-2: why can't I run Novig and ProphetX at the same time): it was on Novig's slot, which
// Auto-scan keeps busy, so its Fetch always read "Stop CBB and fetch". Its pass reads Novig's lines once at the start, then
// asks ProphetX for each slip and Novig for one keyless quote beside it, as a Kalshi or Polymarket pass does, so it runs
// beside a Novig pass, Auto-scan's included, and neither stops the other.
let NV_XRUN = null;
// The ProphetX boards: NBA, and NFL (Max, 12-3: add NFL to ProphetX). One slot for the two, as Kalshi's boards share one.
// And NHL (Max, 12-4: "Add nhl to prophetx too"): the Kalshi NHL board's linemate slips on ProphetX's NHL markets.
// And CFB (Max, 12-4: "Add cfb everywhere and to compare tab"): the Novig CFB board's slips on ProphetX's college lines.
// (read off the board registry below, NV_BOARD_DEFS: its ProphetX boards, by their exact name)
const nvPx = league => typeof league === 'string' && Object.prototype.hasOwnProperty.call(NV_BOARD_DEFS, league) && NV_BOARD_DEFS[league].book === 'prophetx';
const nvOwnSlot = league => String(league).startsWith('kalshi') || nvPx(league);   // a board off Novig's slot: kRun / kSet hold its pass
// What Kalshi's rate limit cost the last Kalshi pass (scan_kalshi.py's "limits" events), for the page's status line.
let NV_KLIMIT = null;
const kRun = league => (nvPx(league) ? NV_XRUN : String(league).startsWith('kalshipoly') ? NV_PRUN : NV_KRUN);
const kSet = (league, run) => { if (nvPx(league)) NV_XRUN = run; else if (String(league).startsWith('kalshipoly')) NV_PRUN = run; else NV_KRUN = run; };
// The Kalshi NBA tab's Fetch (Max, 11-26: hard to tell which board to run): the four NBA boards
// priced one after another in the order listed, on the one Kalshi slot. NV_KQUEUE holds the ones still to
// come, as { league, wide }. A pass that fails or times out moves on to the next; Stop ends the lot.
// The Kalshi NFL tab is the same over its three boards (Max, 11-26: let's combine NFL too).
// 'kalshinbagame' / 'kalshipolynbagame': a game's own lines with each other (Max, 12-4: "Do these plays find their way to the
// main page? I think we might need to add new scans to all the books"): scan_kalshi.py --league nbagame, on each book's markets.
// The NBA tabs were groups of boards here until 12-4 (Kalshi: Pts + 3s, Pairs, 3-Leg, Game lines; Polymarket: Pts + 3s,
// Pairs, Game lines). Since then each book's NBA scan is one board, 'kalshinbaall' and 'kalshipolynbaall', every build
// in one list (nba_builds.py; Max, 12-4: "They should be builds. We don't really need to treat them that different"):
// --league nbaall on scan_kalshi.py and scan_polymarket.py asks every build's slips, best expected value first, up to
// the scan's allowance. Its rows carry their build ("build"), not a board. The old board keys stay readable for the
// rows and bets saved under them.
const NV_ONE_NBA = ['kalshinbaall', 'kalshipolynbaall'];
// 'kalshinflq1' / 'kalshipolynflq1': NFL quarters and halves (Max, 12-7: "can you model this build", "add this build to
// scans", "build these into the scanner", "here are all the props on poly"): pairs of a game's quarter and half winner,
// spread and totals, a team's half and game points, touchdowns and yards, and the team to score first (Polymarket has
// all of them; Kalshi's combos only the first quarter's and half's and the first TD team). scan_kalshi.py --league nflq1, on each book's markets, at
// nflverse's r (public/data/nfl_q1_td.json). Priced with the NFL tab's other boards, on Fetch and in Auto-scan.
const NV_KGROUPS = { kalshinflall: ['kalshinfl', 'kalshinflline', 'kalshinfltri', 'kalshinflq1'],
                     // The Polymarket boards (Max, 12-1: make it a board like the Kalshi tabs), priced by scan_polymarket.py.
                     // Named kalshi... so they sit behind the Kalshi passcode and on the Kalshi slot (one priced board at a
                     // time on the owner's keys); nvPoly tells them apart.
                     // And its NFL tab (Max, 12-1: add NFL and CBB to Polymarket): the Kalshi NFL tab's three boards.
                     // Polymarket CBB ('kalshipolycbb') and CFB ('kalshipolycfb', 12-4) are one board each, with no group.
                     kalshipolynflall: ['kalshipolynfl', 'kalshipolynflline', 'kalshipolynfltri', 'kalshipolynflq1'] };
let NV_KQUEUE = [];
function nvKNext() { while (!NV_KRUN && NV_KQUEUE.length) { const q = NV_KQUEUE.shift(); startNovigScan(q.league, q.wide, [], false, 0, 0, q.who); } }
let NV_LAST_END = 0; // when the last pass ended, however it ended
const NV_SCAN_FILE = (() => {
  const fsx = require('fs'), os = require('os');
  for (const dir of [process.env.NBA_DATA_DIR, '/data/nba', os.tmpdir()]) {
    if (!dir) continue;
    try { fsx.mkdirSync(dir, { recursive: true }); fsx.accessSync(dir, fsx.constants.W_OK); return path.join(dir, 'novig_scan_boards.json'); } catch (_) { /* next */ }
  }
  return null;
})();
// A state file is written beside itself and renamed into place: a redeploy in the middle of a write leaves the
// last good copy, not half a file (the Bet button's off switch is one of these files).
let NV_TMP_N = 0;   // two saves of one file in the same millisecond each get a tmp of their own
// Two saves of one file close together can finish in either order. An older one that finishes last is thrown away: until
// 12-29 it was put over the newer (three injury lists read at once: the file kept two, and the third's ruled-out players
// were back on the boards after a restart). The rename waits (Sync), so two of them can't change places either.
const NV_SAVED_N = {};   // file -> the number of the newest save of it that is in place
const nvWriteWhole = (file, text) => {
  const fsx = require('fs'), n = NV_TMP_N++, tmp = file + '.' + process.pid + '.' + Date.now() + '.' + n + '.tmp';
  fsx.writeFile(tmp, text, e => {
    if (e) nvSaveNote(file, e);
    if (e || n < NV_SAVED_N[file]) return fsx.unlink(tmp, () => {});
    try { fsx.renameSync(tmp, file); NV_SAVED_N[file] = n; nvSaveNote(file, null); } catch (e2) { nvSaveNote(file, e2); }
  });
};
// A save that failed was dropped without a word: with the volume full a Bet was bought, answered 200, and its ledger was
// gone at the next restart (the 12-28 audit; Max: "Fix all"). A file's failed save is said in the log once, kept here
// until a save of it goes through (said too), and given by /api/nba/health. e: the save's error, or null when it went in.
const NV_SAVE_FAIL = new Map();   // file -> { why, at }, at: when this spell of failures began
function nvSaveNote(file, e) {
  const had = NV_SAVE_FAIL.get(file);
  if (e) {
    if (had) return;
    NV_SAVE_FAIL.set(file, { why: String(e.code || e.message || e).slice(0, 120), at: Date.now() });
    console.error(`[state] NOT SAVED: ${path.basename(file)} (${e.message || e})`);
  } else if (had) { NV_SAVE_FAIL.delete(file); console.log(`[state] saved again: ${path.basename(file)}`); }
}
// What a redeploy in the middle of something left behind goes at start, and once an hour what a killed scan left
// (12-23, Railway: "Volume of mlbsgp is 81% full"): half-written files (.tmp, and the scripts' own <file>.<pid>), and a
// split pass's lists and slate (shard_<token>_*, startKalshiGroup), which only the end of the pass removed: a redeploy
// in the middle of one left its slate for good. At start nothing is running, so all of them go; later only those older
// than the longest a pass may run. Nothing else is touched.
const NV_LEFT = /\.tmp$|\.(json|pkl)\.\d+$|^shard_[0-9a-f]+_(\d+\.json|slate\.pkl)$/;
function nvStateSweep(olderMs) {
  if (!NV_SCAN_FILE) return;
  const fsx = require('fs'), dir = path.dirname(NV_SCAN_FILE), now = Date.now(), kinds = new Map();
  let gone = 0, freed = 0, total = 0, names = [];
  try { names = fsx.readdirSync(dir); } catch (_) { return; }
  for (const n of names) {
    try {
      const f = path.join(dir, n), st = fsx.statSync(f);
      if (!st.isFile()) continue;
      if (NV_LEFT.test(n) && now - st.mtimeMs >= olderMs) { fsx.unlinkSync(f); gone++; freed += st.size; continue; }
      const kind = n.replace(/^shard_[0-9a-f]+_/, 'shard_*_').replace(/\.\d+(?=\.|$)/g, '.*'), k = kinds.get(kind) || { n: 0, size: 0 };
      k.n++; k.size += st.size; total += st.size; kinds.set(kind, k);
    } catch (_) { /* gone meanwhile */ }
  }
  const mb = b => (b / 1048576).toFixed(1) + ' MB';
  if (gone) console.log(`[state] ${gone} left-over file(s) removed, ${mb(freed)}`);
  // what is on the volume, the biggest first: at start and every hour, so a file that grows is seen in the log
  const big = [...kinds].sort((a, b) => b[1].size - a[1].size).slice(0, 12).map(([k, v]) => `${k}${v.n > 1 ? ` x${v.n}` : ''} ${mb(v.size)}`);
  let disk = '';
  try { const d = fsx.statfsSync(dir); disk = ` (the disk: ${mb((d.blocks - d.bfree) * d.bsize)} of ${mb(d.blocks * d.bsize)})`; } catch (_) { /* an older Node */ }
  console.log(`[state] ${mb(total)} kept${disk}: ${big.join(', ')}`);
}
nvStateSweep(0);
setInterval(() => nvStateSweep(NV_SCAN_MAX_MS + 3600e3), 3600e3).unref();
// Said at start, so the log shows whether the boards, the Kalshi bet log, the Bet button's off switch, the
// combos already made and the alerts already sent outlive a redeploy: they do only on a volume (/data).
const NV_STATE_KEPT = (() => {   // is the state directory on a disk of its own (a mounted volume), not the container's?
  try { const fsx = require('fs'); return !!NV_SCAN_FILE && fsx.statSync(path.dirname(NV_SCAN_FILE)).dev !== fsx.statSync('/').dev; } catch (_) { return false; }
})();
console.log('State kept in: ' + (NV_SCAN_FILE ? path.dirname(NV_SCAN_FILE) : 'nowhere (no writable directory)') +
  (NV_STATE_KEPT ? ' (a volume: it outlives a redeploy)' : ' — NOT a volume: it is lost on every redeploy (mount one at /data)'));
function nvBoard(key) {
  if (!NV_BOARDS.has(key)) {
    NV_BOARDS.set(key, { started: 0, finished: 0, total: 0, done: 0, players: 0, data: null, seconds: 0,
                         error: null, rows: new Map(), seen: new Set() });
  }
  return NV_BOARDS.get(key);
}
// The rows a page sees on a board. With Wide books ticked it read the wide board alone, which fills only from a Fetch
// with the box ticked, while Auto-scan and the phone alerts run on the tight board (Max, 12-13, 11:24 PM CT: a push for
// Cooper Flagg 28+ PTS, 7+ REB, 8+ AST at +11.8% off the 11:14 Auto-scan pass, and his Novig NBA tab, Wide ticked,
// showing the wide board's 27-minute-old Fetch without it: "Notification but no play"). Now a wide read is the wide
// board and the tight board together: a slip on both is the one priced last, and a tight board's row goes out marked
// tight, so its ↻, Bet and Fetch PM ask on the tight board where it is kept (nba_scan.html wideOf).
// Each is { r, tight } (the stored row itself, not a copy: its kept joints are found by it).
function nvViewRows(league, wide) {
  const T = NV_BOARDS.get(`${league}:0`);
  if (!wide) return T ? [...T.rows.values()].map(r => ({ r, tight: false })) : [];
  const W = NV_BOARDS.get(`${league}:1`), out = new Map();
  for (const r of (W ? W.rows.values() : [])) out.set(r.key, { r, tight: false });
  for (const r of (T ? T.rows.values() : [])) {
    const w = out.get(r.key);
    if (!w || (Number(r.at) || 0) > (Number(w.r.at) || 0)) out.set(r.key, { r, tight: true });
  }
  return [...out.values()];
}
// A board's last pass as a wide read shows it: the newer of the wide board's and the tight board's, since its rows are
// both (Max, 12-15: "83 minutes? 7 hours?": with Wide books ticked the Novig NBA tab's chip said the wide board's 7 h
// while Auto-scan, on the tight board, had priced NBA 83 minutes before, as the Scanner tab said).
function nvViewEnd(league, wide, B) {
  B = B || {};
  const T = wide ? NV_BOARDS.get(`${league}:0`) : null, end = X => Math.max(X.finished || 0, X.stopped || 0);
  const X = T && end(T) > end(B) ? T : B;
  return { finished: X.finished || 0, stopped: X.stopped || 0, total: X.total || 0, done: X.done || 0 };
}
// A row as served, marked tight where it is the tight board's on a wide read (nvViewRows).
const nvViewServe = (league, v, all, P) => (v.tight ? Object.assign({}, nvServe(league, v.r, all, P), { tight: true }) : nvServe(league, v.r, all, P));
// Rows a pass took off a board (the board emptied at its start, a slip with no price this time, one not priced
// again), kept 30 minutes by board and key: a member of the Kalshi group still reading the list from before another
// member's Fetch (the page keeps it until they tap Show) can still bet on a row or refresh it. Memory only.
const NV_GONE = new Map(), NV_GONE_MS = 30 * 60 * 1000;
function nvGone(bkey, row) {
  if (!row || row.key == null) return;
  const now = Date.now();
  NV_GONE.set(bkey + '|' + row.key, { row, at: now });
  if (NV_GONE.size > 20000) for (const [k, v] of NV_GONE) if (now - v.at > NV_GONE_MS || NV_GONE.size > 15000) NV_GONE.delete(k);
}
const nvGoneAll = (bkey, B) => { for (const r of B.rows.values()) nvGone(bkey, r); };
// One row a slip on a board, whatever the order of its legs (Max, 12-18, the Kalshi NBA tab's Cavaliers @ Pistons card
// with DET TT o111.5 + CLE TT o112.5 and CLE TT o112.5 + DET TT o111.5 one under the other: "Showed up twice"). A row's
// key is its legs in the order its build put them, and a game's legs go favourite first: with the spread near even the
// favourite flipped between two passes, and a Kalshi group's board keeps the rows a pass doesn't reach, so the slip
// stood twice. A Fetch PM's row (nvKalshiAdopt, nvPolyAdopt) takes the asking book's order too. nvLegSet: the legs'
// markets and sides, sorted ('' where a leg has no id); nvRowPut: a row on its board, and any other row of the same
// legs off it (the newer is kept: it has the newest price). The index is kept beside each board, rebuilt when missing.
const nvLegSet = r => (r && Array.isArray(r.legs) && r.legs.length > 1 && r.legs.every(L => L && L.id != null && String(L.id) !== '')
  ? r.legs.map(L => String(L.id) + ':' + (typeof L.yes === 'boolean' ? (L.yes ? 'y' : 'n') : (L.sell || L.side === 'under' ? 'n' : 'y')) + (L.implied ? ':i' : '')).sort().join('|') : '');
const NV_LEGSETS = new WeakMap();   // board -> Map(nvLegSet -> key)
function nvLegSets(B) {
  let m = NV_LEGSETS.get(B);
  if (!m) { m = new Map(); for (const [k, r] of B.rows) { const s = nvLegSet(r); if (s) m.set(s, k); } NV_LEGSETS.set(B, m); }
  return m;
}
// The other row of a row's legs on its board (null: none)
function nvTwinOf(B, row) {
  const s = nvLegSet(row), k = s ? nvLegSets(B).get(s) : null, o = k != null && k !== row.key ? B.rows.get(k) : null;
  return o && nvLegSet(o) === s ? o : null;
}
function nvRowPut(bkey, B, row) {
  const o = nvTwinOf(B, row);
  if (o) { nvGone(bkey, o); B.rows.delete(o.key); }
  B.rows.set(row.key, row);
  const s = nvLegSet(row);
  if (s) nvLegSets(B).set(s, row.key);
}
// The boards as saved: a slip on one twice keeps its newer row (at boot, once).
function nvDropTwins() {
  let n = 0;
  for (const B of NV_BOARDS.values()) {
    const best = new Map();
    for (const [k, r] of B.rows) {
      const s = nvLegSet(r);
      if (!s) continue;
      const o = best.get(s);
      if (!o) { best.set(s, r); continue; }
      const drop = (o.at || 0) > (r.at || 0) ? r : o;
      B.rows.delete(drop.key); n++;
      best.set(s, drop === r ? o : r);
    }
    NV_LEGSETS.delete(B);
  }
  if (n) console.log(`[boards] ${n} row(s) of a slip already on its board in another order taken off`);
  return n;
}
// A Kalshi group's boards are shared and only grow (Max, 12-4: "it just keeps every combo and shows all of them,
// filtered by the min EV. People only update plays, they can't delete. If someone is updating the board, that can
// only be a good thing"): a pass adds rows and prices them again, and leaves the rows it didn't reach. A slip it
// asked and got no price for comes off (Max: "if they got no price on their last ask, just remove from board"), and
// so do games that have started. With no member, a pass empties and prunes its board as before.
// A pass that runs to its end also takes off the rows in its reach that it didn't price (Max, 12-4: "why are we still
// showing old ones? ... they should go away after one scan if no odds"): a slip the scanner no longer builds (its line
// moved, its alt is gone) is never asked, so it got no miss and sat on the board at hours-old prices until tip-off.
// A pass stopped part-way, or with a key's share failed, still keeps what it didn't reach.
const nvShared = () => KA.count() > 0;
const nvDropStarted = (bkey, B) => { const now = Date.now(); for (const [k, r] of [...B.rows]) if (r.starts && r.starts <= now) { nvGone(bkey, r); B.rows.delete(k); } };
// A pass's start: empty the board, or (shared) only drop the games that have started.
const nvPassClear = (bkey, B) => { if (nvShared()) return nvDropStarted(bkey, B); nvGoneAll(bkey, B); B.rows.clear(); };
// A slip the pass asked and got no price for: off the board (kept a while in NV_GONE for a Bet or ↻ already open).
// A Novig pass's start lists every slip it will ask (scan.py's "built", on the boards where none is added later): a row
// of the games it prices that is not on the list is not built any more (a leg's book gone wide, tonight's line changed)
// and comes off the board now, not when the pass ends, up to a whole pass later (Max, 12-17, a Leafs three-forward slip
// at +11.4%, dimmed and 56 minutes old while the NHL pass ran: "If no play, why is this shown?", "But it's old. 56
// minutes"). The same games as the end of a pass takes rows off for (events, before, full).
function nvNotBuilt(bkey, B, built, events, before, full) {
  for (const [k, r] of [...B.rows]) {
    if (built.has(k) || (events.length && !events.includes(r.event)) || (before && r.starts && r.starts >= before) || (full && r.starts && r.starts >= full)) continue;
    nvGone(bkey, r); B.rows.delete(k);
  }
}
const nvMiss = (bkey, B, key) => { const r = B.rows.get(key); if (r) { nvGone(bkey, r); B.rows.delete(key); } };
// A board's row by its key, or the copy kept of it since it went (null).
function nvRowOf(league, wide, key) {
  const k = `${league}:${wide ? 1 : 0}`, B = NV_BOARDS.get(k), r = B && B.rows.get(String(key));
  if (r) return r;
  const g = NV_GONE.get(k + '|' + String(key));
  return g && Date.now() - g.at < NV_GONE_MS ? g.row : null;
}
// The boards file is every board of every sport in one JSON. Turning it into text holds the server: nothing else is
// answered meanwhile. It was done at every call (each pass's start and end, each Bet, ↻ and Fetch PM price, once a
// book a row in a Fetch PM), so when a few Kalshi parts ended together the pages waited 4–6 s (Max, 12-6: "I feel like
// board is slow today. Esp nba"; Railway's log at 18:42 UTC: a dozen requests answered together after 4–6 s). Now a
// call asks for a save, and one is made at most every NV_SAVE_MS (2 s). The boards in memory are as before; only the
// copy on disk can be up to 2 s behind, and a redeploy's SIGTERM saves first (nvSaveBoardsNow).
// A save is also never made sooner than 20 times as long as the last one took (15 s at most): on an NFL Sunday the file
// is 19 MB and a save holds the server 0.3 to 0.6 s, which every 2 s through a pass was a fifth of its time (Max, 12-13:
// "Very slow this morning"). So a save of 0.3 s is made every 6 s; a small file every 2 s as before.
const NV_SAVE_MS = 2000;
let NV_SAVE_T = null, NV_SAVE_TOOK = 0;
function nvSaveBoardsNow(sync) {
  if (NV_SAVE_T) { clearTimeout(NV_SAVE_T); NV_SAVE_T = null; }
  if (!NV_SCAN_FILE) return;
  const t0 = Date.now(), out = {};
  for (const [k, b] of NV_BOARDS) out[k] = Object.assign({}, b, { rows: [...b.rows.values()], seen: undefined, rest: undefined });
  const text = JSON.stringify(out);
  const ms = Date.now() - t0;
  NV_SAVE_TOOK = ms;
  if (ms > 250) console.log(`[boards] saved: ${(text.length / 1e6).toFixed(1)} MB in ${ms} ms`);
  if (sync) { try { const fsx = require('fs'); fsx.writeFileSync(NV_SCAN_FILE + '.tmp', text); fsx.renameSync(NV_SCAN_FILE + '.tmp', NV_SCAN_FILE); nvSaveNote(NV_SCAN_FILE, null); } catch (e) { nvSaveNote(NV_SCAN_FILE, e); } }
  else nvWriteWhole(NV_SCAN_FILE, text);
}
function nvSaveBoards() {
  if (!NV_SCAN_FILE || NV_SAVE_T) return;
  NV_SAVE_T = setTimeout(() => { NV_SAVE_T = null; nvSaveBoardsNow(false); }, Math.min(15000, Math.max(NV_SAVE_MS, 20 * NV_SAVE_TOOK)));
}
// A Novig pass a redeploy ends, in the log (12-22): it left no line, so the time looked like a gap between passes.
function nvCutOff() {
  if (!NV_RUN) return;
  const B = NV_BOARDS.get(NV_RUN.key) || {};
  console.log('[novig] cut off by a restart', JSON.stringify({ board: NV_RUN.key, auto: !!NV_RUN.auto, done: B.done || 0, total: B.total || 0, seconds: Math.round((Date.now() - (B.started || Date.now())) / 1000) }));
}
// Railway stops the old server with SIGTERM on a redeploy: a save still waiting is made first.
for (const sig of ['SIGTERM', 'SIGINT']) process.once(sig, () => { nvCutOff(); if (NV_SAVE_T) nvSaveBoardsNow(true); try { nvPkLinesFlush(); } catch (_) { /* nothing waiting */ } process.exit(0); });
// The server held up for over a second is said in the log, with how long, so a slow spell shows when it happened.
(() => { let last = Date.now(); setInterval(() => { const now = Date.now(), lag = now - last - 500; last = now; if (lag > 1000) console.log(`[lag] the server was held ${lag} ms`); }, 500).unref(); })();
// And by what: the functions it was in, read by a second thread while it is held (lagWatch.js). LAG_WATCH=0 turns it off.
if (process.env.LAG_WATCH !== '0') { try { require('./lagWatch.js')(); } catch (e) { console.log('[lag] no watch: ' + e.message); } }
try {
  const saved = JSON.parse(require('fs').readFileSync(NV_SCAN_FILE, 'utf8'));
  for (const [k, b] of Object.entries(saved)) {
    if (/^(ladder|nflladder):/.test(k)) continue;   // a Ladder board saved before they were taken out (12-9): not loaded
    NV_BOARDS.set(k, Object.assign(b, { rows: new Map((b.rows || []).map(r => [r.key, r])), seen: new Set() }));
  }
} catch (_) { /* no saved boards yet */ }
// A leg whose fair was moved off another line (builds.shift_leg: L.from, a number) on a 0.5 line, or taken as an
// Under: a guess Max said not to make (12-16: "Don't guess on lines this low"; Kalshi's U0.5 threes at +164 "from
// Novig 1.5"). The scanners build none since 8326379; a row from before then, or one a price-only ↻ kept, comes off
// every board here, at boot and each minute, so no tab, Compare, alert or Bet shows it.
const nvGuessLeg = L => !!L && typeof L.from === 'number' && (Number(L.line) < 1 || L.yes === false || !!L.sell || L.side === 'under');
const nvGuessed = r => !!r && Array.isArray(r.legs) && r.legs.some(nvGuessLeg);
function nvDropGuessed() {
  let n = 0;
  for (const B of NV_BOARDS.values()) for (const [key, r] of B.rows) if (nvGuessed(r)) { B.rows.delete(key); n++; }
  if (n) { console.log(`[boards] ${n} slip(s) with a leg's fair guessed off another line taken off`); nvSaveBoards(); }
  return n;
}
nvDropGuessed();
if (nvDropTwins()) nvSaveBoards();
setInterval(nvDropGuessed, 60e3).unref();
// A Novig NHL teammates row saved before 12-4's change (scan.py nhl_mate_candidates) has the first skater's leg
// unnamed ("1+ G · Holloway 1+ AST"), which the pages show as "Holloway 1+ AST · 1+ G" (Max, 12-4: "Same here").
// It gets his last name now, as a new pass would give it, so it need not wait for one.
// The Kalshi and ProphetX NHL rows' legs had no name either ("1+ goal", Max, 12-4: Compare's chips "1+ G", "1+ AST" under
// the Novig row's "Snuggerud 1+ G"); their labels did. Each unnamed leg gets its skater's last name; a label is
// rewritten only on the Novig board (kind 'mate'): Kalshi's and ProphetX's already name both.
function nvNameNhlMate(r) {
  const who = String((r && r.player) || '').split(' + ');
  if (!r || !['mate', 'mates'].includes(r.kind) || who.length !== 2 || !Array.isArray(r.legs) || r.legs.length !== 2) return false;
  let did = false;
  r.legs.forEach((L, i) => {
    const last = who[i].trim().split(/\s+/).pop();
    if (!L || typeof L.text !== 'string' || !/^[U\d]/.test(L.text) || !last) return;
    L.text = `${last} ${L.text}`; did = true;
  });
  if (did && r.kind === 'mate') r.label = r.legs.map(x => x.text).join(' · ');
  return did;
}
for (const [k, b] of NV_BOARDS) if (['nhl', 'kalshinhl', 'pxnhl'].includes(k.split(':')[0])) for (const r of b.rows.values()) nvNameNhlMate(r);

// Every board but 'nba' (the default). 'nbateam' is the NBA Team board:
// scan.py --league nba --kind team. 'nbastk' is the NBA Steals + Blocks board (Max, 12-1): scan.py --league nba
// --kind stocks, a player's steals, blocks or steals + blocks with another of his stats. Fetch only: it is not
// in Auto-scan's cycle or the All tab. 'kalshinbastk' and 'kalshipolynbastk' are the same slips on Kalshi and Polymarket.
// The Kalshi boards: slips asked as Kalshi combos (scan_kalshi.py; 'kalshinba3' is Points + Threes
// alone, 'kalshinba' the other pairs and teammates: split 11-18; 'kalshinbatri' three legs on the
// high scorers, 11-21; 'kalshinfltri' the NFL three-leg slips, 11-23), signed with
// KALSHI_KEY_ID / KALSHI_PRIVATE_KEY. In Auto-scan too (NV_AUTO_SPORTS).
// The ProphetX NBA board (Max, 12-2): the NBA slips priced as ProphetX parlays (scan_prophetx.py). Lines with
// PROPHETX_ACCESS_KEY / PROPHETX_SECRET_KEY, the price from its website's public quote. In Auto-scan too (NV_AUTO_SPORTS).
// ProphetX NFL (Max, 12-3): the Kalshi NFL boards' slips (props and stacks, a prop + a game line, three legs) read off
// ProphetX's public NFL markets, priced the same way (scan_prophetx.py --league nfl). Needs no key.
const NV_KALSHI_PY = NV_BOOKS.kalshi.script;
// The Polymarket boards: the Kalshi NBA, NFL and CBB slips asked as Polymarket US combos (scan_polymarket.py), signed with
// POLYMARKET_KEY_ID / POLYMARKET_SECRET_KEY. A pass buys nothing; the Bet button on a Polymarket row does (POST /api/nba/poly-bet, scan_polymarket.py --bet).
const PM_PY = NV_BOOKS.polymarket.script;
const nvPoly = league => String(league).startsWith('kalshipoly');
// BOARD REGISTRY BEGIN
// One row for every board the routes accept (not 'nba', the default, nor the Kalshi and Polymarket NFL group tabs
// in NV_KGROUPS). book is whose prices the board is for. sport is the league the Python scripts and the saved bets
// know it by ('nbateam' is NBA's). A Kalshi, Polymarket or ProphetX
// board runs its book's own script (NV_BOOK_SCRIPT), with its book's --league (NV_BOOKS scanArgs); a Novig board has
// none and falls to scan.py, with args (--league and the board, else --league and its name). The tables below are
// read off this one, so a new board is one line here. The order is the order NV_LEAGUES lists them in.
const NV_BOARD_DEFS = {
  nfl              : { book: 'novig', sport: 'nfl' },
  nhl              : { book: 'novig', sport: 'nhl' },
  nhllines         : { book: 'novig', sport: 'nhl', args: ['--league', 'nhl', '--kind', 'lines'] },
  soccer           : { book: 'novig', sport: 'soccer' },
  // tennis: Max, 12-11: "Let's add a tennis scanner ... Use pinny as sharp", "Just Novig for now" (scan.tennis_candidates)
  tennis           : { book: 'novig', sport: 'tennis' },
  cfb              : { book: 'novig', sport: 'cfb' },
  cbb              : { book: 'novig', sport: 'cbb' },
  nbateam          : { book: 'novig', sport: 'nba', args: ['--league', 'nba', '--kind', 'team'] },
  nbastk           : { book: 'novig', sport: 'nba', args: ['--league', 'nba', '--kind', 'stocks'] },
  kalshinbastk     : { book: 'kalshi', sport: 'nba' },
  kalshipolynbastk : { book: 'polymarket', sport: 'nba' },
  pxnba            : { book: 'prophetx', sport: 'nba' },
  pxnfl            : { book: 'prophetx', sport: 'nfl' },
  pxnhl            : { book: 'prophetx', sport: 'nhl' },
  pxcfb            : { book: 'prophetx', sport: 'cfb' },
  pxcbb            : { book: 'prophetx', sport: 'cbb' },
  pxsoccer         : { book: 'prophetx', sport: 'soccer' },   // the soccer goals slips ProphetX lists, and the draw + Under 2.5 (12-8)
  kalshinbaall     : { book: 'kalshi', sport: 'nba' },
  kalshipolynbaall : { book: 'polymarket', sport: 'nba' },
  kalshinba3       : { book: 'kalshi', sport: 'nba' },
  kalshinba        : { book: 'kalshi', sport: 'nba' },
  kalshinbatri     : { book: 'kalshi', sport: 'nba' },
  kalshinbagame    : { book: 'kalshi', sport: 'nba' },
  kalshinbaline    : { book: 'kalshi', sport: 'nba' },
  kalshinfl        : { book: 'kalshi', sport: 'nfl' },
  kalshinflline    : { book: 'kalshi', sport: 'nfl' },
  kalshinfltri     : { book: 'kalshi', sport: 'nfl' },
  kalshinflq1      : { book: 'kalshi', sport: 'nfl' },
  kalshicbb        : { book: 'kalshi', sport: 'cbb' },
  kalshicfb        : { book: 'kalshi', sport: 'cfb' },
  kalshisoccer     : { book: 'kalshi', sport: 'soccer' },
  kalshinhl        : { book: 'kalshi', sport: 'nhl' },
  kalshipolynba3   : { book: 'polymarket', sport: 'nba' },
  kalshipolynba    : { book: 'polymarket', sport: 'nba' },
  kalshipolynbatri : { book: 'polymarket', sport: 'nba' },
  kalshipolynbagame: { book: 'polymarket', sport: 'nba' },
  kalshipolynfl    : { book: 'polymarket', sport: 'nfl' },
  kalshipolynflline: { book: 'polymarket', sport: 'nfl' },
  kalshipolynfltri : { book: 'polymarket', sport: 'nfl' },
  kalshipolynflq1  : { book: 'polymarket', sport: 'nfl' },
  kalshipolycbb    : { book: 'polymarket', sport: 'cbb' },
  kalshipolycfb    : { book: 'polymarket', sport: 'cfb' },
};
// (Novig's script is scan.py, the default: it is not in this one)
const NV_BOOK_SCRIPT = Object.fromEntries(Object.entries(NV_BOOKS).filter(([, b]) => b.script !== NV_SCAN_PY).map(([k, b]) => [k, b.script]));
// The Ladder boards are gone (Max, 12-9: "We don't use ladder board"). A bet made on one is still in the ledgers
// under its board, so its sport is kept here: My bets prices it again as the NBA or NFL slip it is.
const NV_OLD_BOARDS = { ladder: 'nba', nflladder: 'nfl' };
const NV_PY_SPORT = Object.assign(Object.fromEntries(Object.entries(NV_BOARD_DEFS).map(([k, d]) => [k, d.sport])), NV_OLD_BOARDS);
const NV_PY_LEAGUE = league => NV_PY_SPORT[league] || league;
// Only the boards with a script of their own are here: a lookup of any other is undefined, as it always was.
const NV_OWN_SCRIPT = Object.fromEntries(Object.entries(NV_BOARD_DEFS).filter(([, d]) => NV_BOOK_SCRIPT[d.book]).map(([k, d]) => [k, NV_BOOK_SCRIPT[d.book]]));
const NV_LEAGUES = Object.keys(NV_BOARD_DEFS);
// A pass's arguments past the script and --json: an own-script board's --league, else scan.py's board.
// (a name that is not a board's own key, 'constructor' say, gets none, as before the table)
const nvScanArgs = league => { const d = Object.prototype.hasOwnProperty.call(NV_BOARD_DEFS, league) ? NV_BOARD_DEFS[league] : null;
  return NV_OWN_SCRIPT[league] ? (d ? NV_BOOKS[d.book].scanArgs(league) : []) : (d && d.args) || ['--league', league]; };
// BOARD REGISTRY END
const nvKalshi = league => String(league).startsWith('kalshi');
// Boards that are not Kalshi's but sit behind the Kalshi passcode: ProphetX's (Max, 12-2).
const nvKGated = league => nvPx(league);
// The four books (Max, 12-2: "add all 4 books under all scans. Basically every scan needs to be saved - and show
// on the other tabs. So that I know I'm taking the highest book"). Every price a pass, a refresh or a "Fetch all
// 4 books" gets is kept here by the slip it is for, whichever board asked, and goes out on every board's row of
// the same slip as row.books: { novig, kalshi, polymarket, prophetx }, each { x, at } (what $1 pays there after
// its fee, and when it was asked) or { why, at }. A slip is the same on two boards when its legs are (nvSigs):
//   n:<Novig outcome ids>  every leg has Novig's id for it (a Novig row's own; "nv" on the other books' legs)
//   p:<player>:<legs>      one NBA player's own props, by stat, line and side
// A row can have both, and a price kept under either is its price. Kept until the game starts, on disk beside
// the boards, so a Kalshi board emptied by its next Fetch still has its last prices on the other tabs.
const NV_BOOKS4 = ['novig', 'kalshi', 'polymarket', 'prophetx'];
const nvBook4 = league => (nvPoly(league) ? 'polymarket' : nvKalshi(league) ? 'kalshi' : nvPx(league) ? 'prophetx' : 'novig');
const NV_UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
// A board row's slip as any board words it: the player, and each leg's stat, line and side. '' where a leg has no
// stat and line to say it by. The same slip on two books' boards has the same one.
const nvLegSig = L => { const st = NV_STAT1[L.stat] || L.stat, ln = Number(L.line); return st + '|' + (Number.isFinite(ln) ? ln : '') + '|' + (L.side === 'under' || L.yes === false ? 'under' : 'over'); };
const nvSlipSig = row => (row && row.player && Array.isArray(row.legs) && row.legs.length && row.legs.every(L => L && L.stat && (Number.isFinite(Number(L.line)) || L.stat === 'dd'))
  ? nvNorm(String(row.player)) + ':' + row.legs.map(nvLegSig).sort().join(',') : '');
const NV_XPROPS = new Set(['pts', 'reb', 'ast', 'tpm', 'pra', 'pr', 'pa', 'ra', 'stl', 'blk', 'stk']);
const NV_XSAME_MS = 12 * 3600 * 1000;   // two books' start times for one game are within this (Kalshi's is worked out)
// novig.norm in novig.py: "P.J. Washington" and "PJ Washington Jr." are one key. NV_ALIAS is novig.py's ALIAS
// (Novig's full name -> the short one the other books and the data use: "Kevin Concepcion" is "KC Concepcion").
const NV_ALIAS = { alexandresarr: 'alexsarr', kevinconcepcion: 'kcconcepcion', kennethgainwell: 'kennygainwell', irvincharles: 'irvcharles' };
const NV_NORMS = new Map();   // (a few thousand names, read hundreds of thousands of times a minute: each worked out once)
const nvNorm = name => { const s = String(name || ''); let k = NV_NORMS.get(s); if (k === undefined) { k = nvNormOf(s); if (NV_NORMS.size >= 20000) NV_NORMS.clear(); NV_NORMS.set(s, k); } return k; };
const nvNormOf = name => { const k = name.normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase().replace(/['.]/g, '').replace(/[^a-z0-9 ]/g, ' ')
  .split(/\s+/).filter(w => w && !['jr', 'sr', 'ii', 'iii', 'iv', 'v'].includes(w)).join(''); return NV_ALIAS[k] || k; };
const nvLegSide = L => L.side || (L.yes === false || L.sell ? 'under' : 'over');
const NV_SIGS = new WeakMap();   // row -> its signatures (a row is replaced, not changed, when its legs change)
function nvSigs(league, row) {
  const book = nvBook4(league), legs = (row && row.legs) || [];
  if (!book || !legs.length) return [];
  const had = NV_SIGS.get(row);
  if (had && had.league === league) return had.out;   // (by board too: a row asked about under another board's name gets that board's)
  const out = [], ids = legs.map(L => (book === 'novig' ? L.id : L.nv));
  // (not a slip with a three-way first-half winner, a tied half a loss: Kalshi's and Polymarket's college "1H winner". Its
  // leg carries the Novig outcome its fair is worked out of, Novig's two-way 1H ML, where a tied half is no bet. That is
  // another bet, so the two are not one line on Compare: Max, 12-15, TLSA 1H ML + ML at Kalshi +109 against Novig's
  // two-way fair, "I think these are different markets")
  if (ids.every(i => NV_UUID.test(i || '')) && !(book !== 'novig' && legs.some(L => L && L.tie_loses))) out.push('n:' + ids.slice().sort().join(','));
  const who = String(row.player || '');
  if (NV_PY_LEAGUE(league) === 'nba' && who && !who.includes(' + ') && !['mates', 'mate', 'game'].includes(row.kind) &&
      legs.every(L => NV_XPROPS.has(L.stat) && Number.isFinite(L.line))) {
    out.push('p:' + nvNorm(who) + ':' + legs.map(L => `${L.stat}|${L.line}|${nvLegSide(L)}`).sort().join(','));
  }
  // A slip across one game's own lines, by the game, its day and each leg's line key (L.lk, game_lines.py: "tt|DAL|108.5",
  // "cover|SAS|8.5~n"): the same bet on every book's board is one line on Compare, whatever each book calls it (Max, 12-4:
  // "we need a key to match all books wording")
  if (legs.length && legs.every(L => L && typeof L.lk === 'string' && L.lk) && Number(row.starts) > 0) {
    const day = new Date(Number(row.starts) - 5 * 3600e3).toISOString().slice(0, 10);
    // the teams by the key's codes, whatever the board calls the game ("SAS @ DAL", Novig's "Spurs @ Mavericks")
    const LK = require('./lineKey'), two = who.split(' @ ').map(x => LK.code(x.trim()) || LK.teamIn(x));   // (required here: LINE_KEY is set further down, and boards read at boot are signed before it)
    if (two.length === 2 && two.every(Boolean)) out.push('g:' + two.sort().join('@') + ':' + day + ':' + legs.map(L => L.lk).sort().join(','));
  }
  // An NFL quarters and halves slip (scan_kalshi.nflq1_candidates: "SEA wins 1Q · SEA scores first TD"), by its team or
  // game ("SEA vs DAL", "DAL @ SEA"), the game's day and each leg's kind, line and side: the same bet on Kalshi's and
  // Polymarket's boards is one line on Compare. Its legs carry no line key.
  if ((row.shape === 'q1ftd' || String(row.shape || '').startsWith('nfl:')) && who && Number(row.starts) > 0) {
    const day = new Date(Number(row.starts) - 5 * 3600e3).toISOString().slice(0, 10);
    out.push('q:' + nvNorm(who) + ':' + day + ':' + legs.map(L => `${L.stat}|${Number(L.line) || 0}|${L.yes === false ? 'n' : 'y'}`).sort().join(','));
  }
  // An NHL two-skater slip, by its skaters, legs and game day (Max, 12-4, Compare: "Snuggerud 1+ G · Holloway 1+ AST"
  // on two lines, the Kalshi row's legs without Novig's ids, so it was not joined to the Novig row: "Why would they
  // have different FVs. Looks like the same bet"). Each board's row lists the first skater's leg first, the player
  // "A + B" in that order. The day is the game's in New York (a 7 PM start is past midnight in UTC).
  if (NV_PY_LEAGUE(league) === 'nhl' && ['mate', 'mates'].includes(row.kind) && legs.length === 2 && Number(row.starts) > 0) {
    const two = who.split(' + ').map(nvNorm);
    if (two.length === 2 && two.every(Boolean) && legs.every(L => L.stat && Number.isFinite(Number(L.line)))) {
      const day = new Date(Number(row.starts) - 5 * 3600e3).toISOString().slice(0, 10);
      out.push('h:' + day + ':' + legs.map((L, i) => `${two[i]}|${L.stat}|${Number(L.line)}|${nvLegSide(L)}`).sort().join(','));
    }
  }
  NV_SIGS.set(row, { league, out });
  return out;
}
const SCAN_DB = require('./scanDb');   // Postgres (DATABASE_URL): every scan's readings, every bet. Does nothing without it.
// Which pricing this server runs, on every reading it keeps and in the log (pricingVersion.js, 12-24).
const NV_PRICING = require('./pricingVersion').version(__dirname);
SCAN_DB.pricing(NV_PRICING);
console.log('[pricing] version ' + NV_PRICING.id + (NV_PRICING.commit ? ', commit ' + NV_PRICING.commit : ''));
const NV_XB = new Map();   // signature -> { book: { x | why, at, starts, league, key, ...what its link needs } }
const NV_XB_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'novig_books.json') : null;
let NV_XB_DIRTY = false;
let NV_FAIR_ON = false;   // nvFairNote is ready (it is set up below the ledger, whose helpers it uses)
function nvBookPut(sigs, book, e, soft) {
  for (const s of sigs) {
    const m = NV_XB.get(s) || {};
    if (m[book] && m[book].at > e.at) continue;
    if (soft && m[book] && m[book].x > 1) continue;   // a book that was not asked, or did not answer, keeps its last price
    m[book] = e; NV_XB.set(s, m); NV_XB_DIRTY = true;
  }
}
// A row a board has just priced: its own book's price, and any other book's it carries (a Kalshi, Polymarket or
// ProphetX row's Novig price; a Polymarket or ProphetX row's Kalshi price).
function nvBookNote(league, row) {
  const book = nvBook4(league);
  if (!book || !row || !Array.isArray(row.legs)) return;
  if (NV_FAIR_ON) { const f = nvFreshRow(league, row); nvFairNote(league, f); try { nvDbNote(league, f); } catch (e) { console.log('[db] a reading not kept: ' + e.message); } }
  const sigs = nvSigs(league, row);
  if (!sigs.length) return;
  const at = Math.round((row.at || Date.now() / 1000) * 1000), base = { at, starts: row.starts || 0, league, key: row.key };
  const nv = row.legs.map(L => (book === 'novig' ? L.id : L.nv));
  const link = { novig: { ids: nv }, kalshi: { combo: row.combo, url: row.url }, polymarket: { url: row.url }, prophetx: { ids: row.legs.map(L => L.id) } };
  if (row.slip_x > 1) nvBookPut(sigs, book, Object.assign({ x: row.slip_x }, base, link[book]));
  if (book !== 'novig' && row.novig_x > 1) nvBookPut(sigs, 'novig', Object.assign({ x: row.novig_x }, base, nv.every(Boolean) ? { ids: nv } : {}));
  if (book !== 'kalshi' && row.kalshi_x > 1) nvBookPut(sigs, 'kalshi', Object.assign({ x: row.kalshi_x }, base, { at: row.kalshi_at ? Math.round(row.kalshi_at * 1000) : at, url: row.kalshi_url }));
}
// What the other books last paid for this row's slip. all: the request carried the Kalshi passcode; without it
// only Novig's is given (the Kalshi, Polymarket and ProphetX boards are behind that passcode).
// A kept price whose board has since run a pass to its end without the slip on it is not given (Max, 12-4: "why are we
// still showing old ones? ... they should go away after one scan if no odds"): the row it came from was priced again or
// taken off, so a price older than that pass is one the book no longer offers. A pass stopped part-way says nothing.
function nvKeptGone(e) {
  if (!e || !e.league || e.key == null) return false;
  const Bs = [0, 1].map(w => NV_BOARDS.get(`${e.league}:${w}`)).filter(Boolean);
  return Bs.length > 0 && Bs.every(B => (B.finished || 0) > e.at && !B.rows.has(e.key) && !B.rows.has(String(e.key)));
}
// A kept price from a row with a three-way first-half winner (a tied half loses it). Until 12-15 such a row was signed
// by the Novig ids its legs carry, so its price was kept beside Novig's two-way slip's; those are not given out.
function nvTieLoses(e) {
  if (!e || !e.league || e.key == null || e.league === 'novig' || nvBook4(e.league) === 'novig') return false;
  for (const w of [0, 1]) {
    const B = NV_BOARDS.get(`${e.league}:${w}`), r = B && (B.rows.get(e.key) || B.rows.get(String(e.key)));
    if (r && Array.isArray(r.legs)) return r.legs.some(L => L && L.tie_loses);
  }
  return false;
}
function nvBooksOf(league, row, all) {
  const own = nvBook4(league), out = {};
  for (const s of nvSigs(league, row)) {
    const m = NV_XB.get(s);
    if (!m) continue;
    for (const b of NV_BOOKS4) {
      const e = m[b];
      if (!e || b === own || (b !== 'novig' && !all)) continue;
      if (row.starts && e.starts && Math.abs(row.starts - e.starts) > NV_XSAME_MS) continue;   // another day's game
      if (nvKeptGone(e)) continue;
      if (s.startsWith('n:') && nvTieLoses(e)) continue;   // kept before 12-15 under Novig's ids: a three-way 1H winner's (nvSigs)
      if (!out[b] || e.at > out[b].at) out[b] = e;
    }
  }
  for (const b of Object.keys(out)) { const e = out[b]; out[b] = { x: e.x, why: e.why, again: e.again || undefined, at: e.at, ids: e.ids, combo: e.combo, url: e.url, from: e.league }; }
  return NV_SEEN.size ? nvSeenBooks(nvSigs(league, row), out) : out;
}
function nvBooksTrim() {
  const now = Date.now();
  for (const [s, m] of NV_XB) {
    for (const b of Object.keys(m)) if ((m[b].starts && m[b].starts <= now) || m[b].at < now - 36 * 3600 * 1000) { delete m[b]; NV_XB_DIRTY = true; }
    if (!Object.keys(m).length) NV_XB.delete(s);
  }
}
try { for (const [s, m] of Object.entries(JSON.parse(require('fs').readFileSync(NV_XB_FILE, 'utf8')))) NV_XB.set(s, m); } catch (_) { /* none kept yet */ }
for (const [k, B] of NV_BOARDS) for (const r of B.rows.values()) nvBookNote(k.split(':')[0], r);   // the boards as they were saved
nvBooksTrim();
setInterval(() => {
  nvBooksTrim();
  if (NV_XB_DIRTY && NV_XB_FILE) { NV_XB_DIRTY = false; nvWriteWhole(NV_XB_FILE, JSON.stringify(Object.fromEntries(NV_XB))); }
}, 20 * 1000).unref();
// One fair value a leg (legFair.js; Max, 12-5: "We should be pretty tight on how we are calcing FV of individual
// legs"): every leg the Compare boards have priced, by sport, player, stat, line and side, the newest read winning. A
// row served with a leg older than that read is priced again at it (nvServe, and the Bet routes: nvBetRow). Nothing
// is held or flagged (Max, 12-5: "I don't like the yellow leg moved. Why can't we just update it if the FV changes?").
const LEG_FAIR = require('./legFair.js');
let NV_LEGSPORT = null, NV_LEGIDX = { at: 0, idx: null };
// The last minute's refresh of every leg (nvLegRefresh, below): its answers (reads), when it began (at, seconds), each
// leg's start (starts, ms, from its watch) and its summary line (last, for the Scanner page).
// read: when each leg was last read off a tight book (seconds; leg_fv.json's "read", for the Bet's read_at: nvBetRow).
const NV_LEGLIVE = { proc: null, reads: null, at: 0, read: null, starts: {}, last: null, ran: 0 };
// The sport of a board on Compare (NV_BEST), or null: the other boards keep their own fair values. A sport
// in NV_BEST_OWN_FAIR (soccer) is on Compare but keeps its boards' own fair values too: null here as well.
function nvLegSport(league) {
  if (!NV_LEGSPORT) { NV_LEGSPORT = new Map(); for (const [sp, v] of Object.entries(NV_BEST)) if (!NV_BEST_OWN_FAIR.has(sp)) for (const l of nvBestBoards(v)) NV_LEGSPORT.set(l, sp); }
  return NV_LEGSPORT.get(league) || null;
}
// The Compare boards' rows whose game hasn't started, as legFair reads them.
function nvLegItems(now) {
  const items = [];
  for (const [k, B] of NV_BOARDS) {
    const [league, w] = k.split(':'), sport = nvLegSport(league);
    if (!sport || !B || !B.rows) continue;
    for (const r of B.rows.values()) if (!(r.starts && r.starts <= now)) items.push({ league, sport, row: r, wide: w === '1', book: nvBook4(league) });
  }
  return items;
}
// The newest read of every leg, built again at most every 3 seconds (a page asks a few times a minute), with the
// last minute's refresh (NV_LEGLIVE) put in after: its reads are kept across the rebuilds, not lost in them.
function nvLegIdx() {
  const now = Date.now();
  if (NV_LEGIDX.idx && now - NV_LEGIDX.at < 3000) return NV_LEGIDX.idx;
  const idx = LEG_FAIR.build(nvLegItems(now));
  if (NV_LEGLIVE.reads) {
    const keep = {};   // a leg whose game has started is not repriced from the refresh
    for (const [k, v] of Object.entries(NV_LEGLIVE.reads)) { const st = NV_LEGLIVE.starts[k]; if (!(st > 0 && st <= now)) keep[k] = v; }
    LEG_FAIR.addReads(idx, keep, NV_LEGLIVE.at, 'live', NV_LEGLIVE.read);
  }
  NV_LEGIDX = { at: now, idx };
  return NV_LEGIDX.idx;
}
// Every leg priced again every minute (leg_refresh.py; Max, 12-5: "What if we just updated every FV every 1 minute?").
// While a board has rows, the server writes their distinct legs to leg_watch.json (beside the feeds), runs
// leg_refresh.py --once (one at a time), and puts what it writes back (leg_fv.json) into legFair's index as the newest
// reads, board "live". So every served row, Compare and the Bet button price a leg off its books as of the last
// minute. The refresh never changes a stored row (a ↻ stores the row it priced, which starts from these reads:
// nvPriceOnly). A leg the run can't price keeps the boards' own read.
//   LEG_REFRESH_S: how often (60). LEG_REFRESH=0 turns it off. LEG_REFRESH_BUDGET_S: a run's time box (40).
const LEG_REFRESH_PY = path.join(NV_PY_DIR, 'leg_refresh.py');
const LEG_REFRESH_MS = Math.max(1, Number(process.env.LEG_REFRESH_S) || 60) * 1000;
function nvLegRefresh(fast) {
  if (process.env.LEG_REFRESH === '0' || NV_LEGLIVE.proc) return;
  const now = Date.now(), legs = LEG_FAIR.watch(nvLegItems(now));
  if (!Object.keys(legs).length) return;
  // (nvLegRefreshWatch: since when the boards have had legs to read without a break)
  if (!(now - (NV_LEGLIVE.wanted || 0) < 3 * LEG_REFRESH_MS)) NV_LEGLIVE.wantedSince = now;
  NV_LEGLIVE.wanted = now;
  NV_LEGLIVE.watched = new Set(Object.keys(legs));   // (nvStaleLeg: only a leg the refresh is asked to read)
  const wfile = path.join(NV_LIVE_DIR, 'leg_watch.json'), ffile = path.join(NV_LIVE_DIR, 'leg_fv.json');
  try {
    const tmp = wfile + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ at: now / 1000, legs }));
    fs.renameSync(tmp, wfile);
  } catch (e) { console.log('[leg-refresh] could not write the watch: ' + e.message); return; }
  const starts = {};
  for (const [k, v] of Object.entries(legs)) if (v.starts) starts[k] = v.starts;
  const env = Object.assign({}, process.env, { PYTHONUNBUFFERED: '1' });
  delete env.NV_QUOTES;
  let p, out = '', err = '';
  // A full run after a slow one (LEG_FAST_MAX_S or more: the fast runs are stopped) is profiled, once in ten minutes:
  // the log then says where its time went ("[leg-refresh] slow run: ..."), and the Scanner state's last.hot.
  const L0 = NV_LEGLIVE.last, prof = fast !== true && L0 && Number(L0.seconds) >= LEG_FAST_MAX_S && now - (NV_LEGLIVE.profAt || 0) > 600000;
  if (prof) NV_LEGLIVE.profAt = now;
  try { p = nvPy([LEG_REFRESH_PY, '--once'].concat(fast === true ? ['--live-only'] : [], prof ? ['--profile'] : []), { stdio: ['ignore', 'pipe', 'pipe'], env }); }
  catch (e) { console.log('[leg-refresh] could not start: ' + e.message); return; }
  NV_LEGLIVE.proc = p;
  NV_LEGLIVE.began = Date.now();
  if (fast !== true) NV_LEGLIVE.fullBegan = NV_LEGLIVE.began;
  // a run is time-boxed in itself (40 s); one that hangs is stopped before the next is due
  const kill = setTimeout(() => { try { p.kill('SIGKILL'); } catch (_) {} }, Math.max(LEG_REFRESH_MS * 1.5, 90000));
  p.stdout.on('data', d => { out = (out + d).slice(-20000); });
  p.stderr.on('data', d => { err = (err + d).slice(-2000); });
  p.on('error', e => console.log('[leg-refresh] ' + e.message));
  p.on('close', code => {
    clearTimeout(kill);
    NV_LEGLIVE.proc = null;
    NV_LEGLIVE.ran = Date.now();
    const line = out.trim().split('\n').reverse().find(l => l.trim().startsWith('{'));
    let sum = null;
    try { sum = line ? JSON.parse(line) : null; } catch (_) {}
    NV_LEGLIVE.last = sum ? Object.assign({ code, ran: NV_LEGLIVE.ran }, sum) : { code, ran: NV_LEGLIVE.ran, errors: [err.trim().split('\n').pop() || 'no answer'] };
    if (sum && fast !== true) NV_LEGLIVE.apart = sum.apart;   // (a quick run reads a few legs: the count is the full one's, nvGuard)
    if (code !== 0) console.log(`[leg-refresh] exited ${code}: ${err.trim().split('\n').pop() || ''}`.slice(0, 300));
    if (sum && Array.isArray(sum.hot)) {
      NV_LEGLIVE.hot = { at: NV_LEGLIVE.ran, seconds: sum.seconds, rows: sum.hot };
      console.log(`[leg-refresh] slow run: ${sum.seconds} s profiled (about twice a plain run). Most time in: ` + sum.hot.slice(0, 8).map(r => `${r[0]} ${r[2]} s x${r[1]}`).join('; '));
    }
    nvLegRefreshSay(NV_LEGLIVE.last, fast === true);
    let fv = null;
    try { fv = JSON.parse(fs.readFileSync(ffile, 'utf8')); } catch (_) {}
    // this run's answers only (begun after it was started): an old file left by a run that failed is not taken
    if (fv && fv.legs && Number(fv.at) >= now / 1000 - 1 && Number(fv.at) > NV_LEGLIVE.at) {
      Object.assign(NV_LEGLIVE, { reads: fv.legs, at: Number(fv.at), read: fv.read && typeof fv.read === 'object' ? fv.read : null, starts,
                                  src: fv.src && typeof fv.src === 'object' ? fv.src : null,
                                  books: fv.books && typeof fv.books === 'object' ? fv.books : null });   // (the Live FVs page only: nvLiveFv)
      NV_LEGIDX.at = 0;   // the index is built again on its next read, with these in it
      if (fast !== true) { try { nvDepthStudy(fv, legs); } catch (e) { console.log('[depth-study] ' + e.message); } }
      setImmediate(() => { try { nvTriWarm(); } catch (_) { /* a read works them out */ } });
    }
  });
}
setInterval(nvLegRefresh, LEG_REFRESH_MS).unref();
// The depth study (Max, 12-19: "Do you think the walk is to much? Just looking at the top", then "Sure" to keeping a
// record). leg_refresh.py writes each leg's fair with its counted books at the top, $250, $500 and $1,000, and as priced now (leg_fv.json
// "study"); a minute's full run hands them here and each leg's row is kept (scanDb.depthStudy, Postgres) at most every
// DEPTH_STUDY_STEP_S (1800; every 5 minutes in the last hour before the start), only where a number moved by 0.002 or more since the row last kept, and only in the
// DEPTH_STUDY_AHEAD_H (24) hours before its start. A leg's last row before the start is its close. Nothing is priced
// off it and no page shows it. DEPTH_STUDY=0 turns it off; with no database nothing is kept.
const DEPTH_STUDY_ON = process.env.DEPTH_STUDY !== '0';
const DEPTH_STUDY_STEP_MS = Math.max(60, Number(process.env.DEPTH_STUDY_STEP_S) || 1800) * 1000;
const DEPTH_STUDY_AHEAD_MS = Math.max(1, Number(process.env.DEPTH_STUDY_AHEAD_H) || 24) * 3600 * 1000;
const NV_DEPTHSTUDY = { last: new Map(), said: 0 };   // key -> { at, f } last kept
function nvDepthStudy(fv, legs) {
  if (!DEPTH_STUDY_ON || !SCAN_DB.on || !fv || !fv.study || typeof fv.study !== 'object') return 0;
  const now = Date.now(), rows = [], M = NV_DEPTHSTUDY.last;
  for (const [key, f] of Object.entries(fv.study)) {
    if (!Array.isArray(f) || f.length < 4 || !f.every(x => x > 0 && x < 1)) continue;
    const leg = legs[key] || {}, st = Number(leg.starts) || 0;
    if (st && (st <= now || st - now > DEPTH_STUDY_AHEAD_MS)) continue;
    const was = M.get(key);
    const step = st && st - now < 3600 * 1000 ? Math.min(300000, DEPTH_STUDY_STEP_MS) : DEPTH_STUDY_STEP_MS;
    if (was && (now - was.at < step || !f.some((x, i) => Math.abs(x - was.f[i]) >= 0.002))) continue;
    const p = fv.legs && fv.legs[key], fair = p ? (p.over != null ? p.over : p.x) : null;
    M.set(key, { at: now, f });
    rows.push({ at: Number(fv.at) || now / 1000, sport: leg.sport || String(key).split('|')[0], key, starts: st || null, fair: fair == null ? null : Number(fair), f });
  }
  if (M.size > 50000) for (const [k, v] of M) if (now - v.at > 2 * DEPTH_STUDY_AHEAD_MS) M.delete(k);
  const n = SCAN_DB.depthStudy(rows);
  if (n && now - NV_DEPTHSTUDY.said > 3600 * 1000) { NV_DEPTHSTUDY.said = now; console.log(`[depth-study] ${n} legs kept this run (of ${Object.keys(fv.study).length} with every counted book's walks)`); }
  return n;
}
// The book study (Max, 12-21: "Should we use book fair value in the morning weighted with PM?", then "Yes add that
// record"). Every BOOK_STUDY_TICK_S (300) each distinct leg on the boards with a sportsbook price on its own line
// (nvLegNote: Pikkit's read, the same one shown under the leg) is kept (scanDb.bookStudy, Postgres): the leg's own
// side at the app's newest fair, the exchanges that priced it and the dollars behind them, the books' average no-vig
// price, how many books, each book's, and how old the read is. A row at most every BOOK_STUDY_STEP_S (1800; every
// 5 minutes in the last hour), only where the fair or the books' price moved by 0.002 or more, only in the
// BOOK_STUDY_AHEAD_H (24) hours before the start. A leg's last row before the start is its close. Nothing is priced
// off it and no page shows it (GET /api/book-study reads it). BOOK_STUDY=0 turns it off, BOOK_PRICES=0 too; with no
// database nothing is kept.
const BOOK_STUDY_ON = process.env.BOOK_STUDY !== '0';
const BOOK_STUDY_STEP_MS = Math.max(60, Number(process.env.BOOK_STUDY_STEP_S) || 1800) * 1000;
const BOOK_STUDY_AHEAD_MS = Math.max(1, Number(process.env.BOOK_STUDY_AHEAD_H) || 24) * 3600 * 1000;
const BOOK_STUDY_TICK_MS = Math.max(1, Number(process.env.BOOK_STUDY_TICK_S) || 300) * 1000;
const NV_BOOKSTUDY = { last: new Map(), said: 0 };   // key|side -> { at, fair, bk } last kept
function nvBookStudyRows(now) {
  const rows = [], seen = new Set(), M = NV_BOOKSTUDY.last, idx = nvLegIdx(), src = NV_LEGLIVE.src || {}, bks = NV_LEGLIVE.books || {};
  for (const { league, sport, row, wide } of nvLegItems(now)) {
    const st = Number(row && row.starts) || 0;
    if (wide || !row || !Array.isArray(row.legs) || !st || st - now > BOOK_STUDY_AHEAD_MS) continue;
    row.legs.forEach((L, i) => {
      if (!L || typeof L !== 'object' || L.from != null || L.src === 'held') return;
      let k = '';
      try { k = LEG_FAIR.legKey(sport, L, row, i); } catch (_) { /* a leg with no key */ }
      const side = nvLegSide(L), id = k + '|' + side + '|' + st;
      if (!k || seen.has(id)) return;
      seen.add(id);
      const was = M.get(id), step = st - now < 3600 * 1000 ? Math.min(300000, BOOK_STUDY_STEP_MS) : BOOK_STUDY_STEP_MS;
      if (was && now - was.at < step) return;   // (kept not long ago: before the books' prices are worked out, which held the server 0.8 s, 1-2)
      let note = null;
      try { note = nvLegNote(league, L, row, i); } catch (_) { /* no price of the books' */ }
      if (!note || !note.fv) return;   // (the books on a nearer line alone: another line's price, not kept)
      const j = side === 'under' ? 1 : 0, bk = j ? note.bu : note.bk, e = idx.get(k), r = e && e[LEG_FAIR.keySide(k, L)];
      const fair = r && r.p > 0 && r.p < 1 ? r.p : Number(L.p);
      if (!(fair > 0 && fair < 1) || !(bk > 0 && bk < 1)) return;
      if (was && Math.abs(fair - was.fair) < 0.002 && Math.abs(bk - was.bk) < 0.002) return;
      M.set(id, { at: now, fair, bk });
      let liq = 0, nl = 0;
      for (const b of Object.values(bks[k] && typeof bks[k] === 'object' ? bks[k] : {})) if (Array.isArray(b) && b[5] != null && Number.isFinite(b[6]) && b[6] >= 0) { liq += b[6]; nl++; }
      const ex = src[k] ? String(src[k]).split('+').filter(x => NV_FVB.has(x)).sort().join('+') : (Array.isArray(L.fvb) ? L.fvb.filter(x => NV_FVB.has(x)).sort().join('+') : '');
      rows.push({ at: now / 1000, sport, key: k, side, starts: st, fair: Math.round(fair * 1e5) / 1e5, ex, liq: nl ? Math.round(liq) : null, bk, nb: Object.keys(note.fv).length,
        age: note.at > 0 ? Math.max(0, Math.round((now - note.at) / 1000)) : null, books: Object.fromEntries(Object.entries(note.fv).map(([b, f]) => [b, f[j]])) });
    });
  }
  if (M.size > 50000) for (const [k, v] of M) if (now - v.at > 2 * BOOK_STUDY_AHEAD_MS) M.delete(k);
  return rows;
}
function nvBookStudy() {
  if (!BOOK_STUDY_ON || !NV_BOOK_PRICES || !SCAN_DB.on || (!NV_PKL.size && !NV_PKG.size && !(NV_BB && NV_BB.size()))) return 0;
  if (process.env.LEG_REFRESH !== '0' && !NV_LEGLIVE.reads) return 0;   // (after a restart: not before the minute's refresh has read the legs once)
  const now = Date.now(), n = SCAN_DB.bookStudy(nvBookStudyRows(now));
  if (n && now - NV_BOOKSTUDY.said > 3600 * 1000) { NV_BOOKSTUDY.said = now; console.log(`[book-study] ${n} legs kept this run (each with a sportsbook's price on its own line)`); }
  return n;
}
setInterval(() => { try { nvBookStudy(); } catch (e) { console.log('[book-study] ' + e.message); } }, BOOK_STUDY_TICK_MS).unref();
// A run's trouble in the log (12-19; until now only a run that exited non-zero was): its errors, a timeout, a sport
// whose Novig catalog could not be read (novig_unread: its legs kept their last read), and how many legs' fair counted
// a Novig book off its top, not walked to $1,000 (top: the live feed does not hold the market, so the catalog's best
// bid is all there is). Not every 5 seconds: at once when the state changes (an error comes or goes, top from 0 or
// back), then once a minute while the trouble stays. The minute's full runs and the fast ones keep their own state:
// a full run reads the catalog and a fast one does not, so their errors differ run to run.
const NV_LEGSAY = { full: '', fast: '', at: 0 };
function nvLegRefreshLine(L) {
  const n = v => (Number(v) || 0).toLocaleString('en-US');
  const errs = Array.isArray(L.errors) ? L.errors : [], un = Array.isArray(L.novig_unread) ? L.novig_unread : [];
  const bits = [`${n(L.priced)} priced` + (L.kept ? `, ${n(L.kept)} kept at their last read` : '')];
  bits.push(L.top > 0 ? `${n(L.top)} with Novig off its top (not walked)` : 'no Novig book off its top');
  let s = bits.join(', ');
  if (un.length) s += `; Novig unread: ${un.join(', ')} (those legs keep their last read)`;
  if (L.timed_out) s += '; out of time';
  if (errs.length) s += `; errors: ${errs.slice(0, 3).map(e => String(e).slice(0, 120)).join(' | ')}${errs.length > 3 ? ` (+${errs.length - 3})` : ''}`;
  return s;
}
function nvLegRefreshSay(L, fast) {
  if (!L) return;
  const errs = Array.isArray(L.errors) ? L.errors.length : 0, un = Array.isArray(L.novig_unread) ? L.novig_unread.join(',') : '';
  const bad = errs > 0 || !!L.timed_out || !!un || L.top > 0;
  const state = bad ? [L.top > 0 ? 'top' : '', errs ? 'err' : '', L.timed_out ? 'time' : '', un].join('|') : '';
  const kind = fast ? 'fast' : 'full', was = NV_LEGSAY[kind], now = Date.now();
  if (state === was && !(bad && now - NV_LEGSAY.at >= 60000)) return;
  NV_LEGSAY[kind] = state;
  if (!bad && NV_LEGSAY[fast ? 'full' : 'fast']) return;   // (the other kind of run still has trouble: not "fine again" yet)
  NV_LEGSAY.at = now;
  console.log(`[leg-refresh] ${fast ? 'fast run' : 'full run'}: ${nvLegRefreshLine(L)}`.slice(0, 700));
}
// The refresh stopped (12-19). nvStaleLeg hides a slip with a leg no book has read for 20 minutes only while the refresh
// runs: with no run in LEG_LIVE_MAX_S it hides nothing, and the boards show their passes' own reads however old.
// That is said here, once when it starts and once when a run is in again. Nothing shown is changed. Only while the
// boards have legs to read (with none, no run is due).
function nvLegRefreshWatch() {
  if (process.env.LEG_REFRESH === '0') return;
  const now = Date.now(), wanted = !!NV_LEGLIVE.proc || now - (NV_LEGLIVE.wanted || 0) < 3 * LEG_REFRESH_MS;
  const since = Math.max(Number(NV_LEGLIVE.at) || 0, (NV_LEGLIVE.wantedSince || now) / 1000), age = now / 1000 - since;
  const stopped = wanted && age > LEG_LIVE_MAX_S;
  if (stopped && !NV_LEGLIVE.stopped) {
    NV_LEGLIVE.stopped = true;
    console.log(`[leg-refresh] no run in ${Math.round(age)} s: the boards show their passes' own reads`);
  } else if (NV_LEGLIVE.stopped && NV_LEGLIVE.at && now / 1000 - NV_LEGLIVE.at <= LEG_LIVE_MAX_S) {
    NV_LEGLIVE.stopped = false;
    console.log('[leg-refresh] running again: the boards show its reads');
  }
}
setInterval(nvLegRefreshWatch, 15000).unref();
// Faster while Novig's live feed is up (Max, 12-8: "speed everything up"). A run then reads every book off the
// feeds' files (Novig's, Kalshi's, Polymarket's, each rewritten every second) and asks nothing over the network, so
// it can run again as soon as the last one ends: every LEG_FAST_S (5) at most, and never sooner than three times
// the last run's own length, so a slow run holds the next (CPU for the scans). A leg's fair value is then seconds
// old, not up to a minute. Without a fresh novig_live.json (no read key, the feed down), a run would read Novig's
// catalog over the network, which is rate limited per IP: it stays on the minute. A league or market type the feed doesn't
// watch (CBB, CFB) is not read on a fast run (leg_refresh.py --live-only): it keeps its last read until the minute's
// full run. A run that timed out, or took
// LEG_FAST_MAX_S (8) or more, stops the fast runs until one is quick again (the minute's runs go on).
// LEG_FAST=0 turns this off.
const LEG_FAST_MS = Math.max(1, Number(process.env.LEG_FAST_S) || 5) * 1000, LEG_FAST_MAX_S = Number(process.env.LEG_FAST_MAX_S) || 8;
function nvLegFastTick() {
  if (process.env.LEG_REFRESH === '0' || process.env.LEG_FAST === '0' || NV_LEGLIVE.proc) return;
  const L = NV_LEGLIVE.last;
  if (L && (L.code !== 0 || L.timed_out || !(Number(L.seconds) < LEG_FAST_MAX_S))) return;
  if (Date.now() - (NV_LEGLIVE.began || 0) < Math.max(LEG_FAST_MS, 3000 * (L ? Number(L.seconds) : 0))) return;
  let fresh = false;
  try { fresh = Date.now() - fs.statSync(path.join(NV_LIVE_DIR, 'novig_live.json')).mtimeMs < 10000; } catch (_) { /* no feed */ }
  // A fast run reads only the feeds (--live-only): a leg they don't hold keeps its last read. The full run, which
  // reads Novig's catalog for those, is the minute's: started here when it is due, since a fast run in progress
  // would make the minute's timer pass it by.
  if (fresh) nvLegRefresh(Date.now() - (NV_LEGLIVE.fullBegan || 0) < LEG_REFRESH_MS);
}
setInterval(nvLegFastTick, 1000).unref();
// The refresh as the Scanner page shows it.
function nvLegRefreshState() {
  if (process.env.LEG_REFRESH === '0') return { on: false };
  const L = NV_LEGLIVE.last;
  return { on: true, every: LEG_REFRESH_MS / 1000, fast: process.env.LEG_FAST !== '0' ? LEG_FAST_MS / 1000 : null, running: !!NV_LEGLIVE.proc, at: NV_LEGLIVE.at || null,
           last: L ? { ran: L.ran, legs: L.legs || 0, priced: L.priced || 0, seconds: L.seconds || null, timed_out: !!L.timed_out,
                       errors: (L.errors || []).slice(0, 3), code: L.code,
                       top: Number(L.top) || 0, novig_unread: Array.isArray(L.novig_unread) ? L.novig_unread : [],
                       read_s: L.read_s == null ? null : Number(L.read_s), cpu_s: L.cpu_s == null ? null : Number(L.cpu_s), hot: NV_LEGLIVE.hot || null } : null };
}
// The Live FVs tab (public/live_fv.html; Max, 12-15: "Do 1", after the mockup): every leg on a sport's boards, one line
// a leg and side, with its fair now (the minute refresh's read, else the boards' newest), the fair its newest pass gave
// it, when a book last read it, the books its fair came from, and each book's book on it as the refresh read it
// (leg_fv.json "books": top bid / ask, walked bid / ask, size, share of the weight, dollars, and whether it was walked
// or is the top of its book alone, 12-19: b[7], the answer's "top" counts this sport's legs whose fair counted a Novig
// book off its top; on the leg's own side here). Read
// only: nothing is priced off this. A leg the refresh doesn't read (a shifted rung, a curve or race leg: L.from, a held
// leg) is not listed. Kept for 3 seconds a sport (a page asks every few seconds).
const NV_LIVEFV_SPORTS = ['nba', 'nfl', 'cbb', 'cfb', 'nhl'];
const NV_LIVEFV = new Map();
function nvLiveFv(sport) {
  const now = Date.now(), had = NV_LIVEFV.get(sport);
  if (had && now - had.made < 3000 && had.legAt === NV_LEGLIVE.at) return had.out;
  const items = nvLegItems(now).filter(it => it.sport === sport && !it.wide);
  const idx = nvLegIdx(), pass = LEG_FAIR.build(items);   // pass: the boards' own reads, the refresh's left out
  const books = NV_LEGLIVE.books || {}, src = NV_LEGLIVE.src || {};
  const legs = new Map();
  for (const { league, row } of items) {
    if (!row || !Array.isArray(row.legs)) continue;
    const game = typeof row.game === 'string' && / @ /.test(row.game) ? row.game : / @ /.test(String(row.player || '')) ? String(row.player) : '';
    row.legs.forEach((L, i) => {
      if (!L || L.from != null || L.src === 'held') return;
      const k = LEG_FAIR.legKey(sport, L, row, i);
      if (!k) return;
      const sd = LEG_FAIR.keySide(k, L), id = k + '#' + sd;
      let e = legs.get(id);
      if (!e) {
        const who = sd === 'x' ? '' : LEG_FAIR.legPlayer(L, row, i) || '';
        e = { key: k, side: sd, text: String(L.text || ''), who, team: sd === 'x' ? '' : String(row.team || ''), game, starts: Number(row.starts) || 0,
              stat: String(L.stat || ''), line: Number(L.line), slips: 0, top: [] };
        legs.set(id, e);
      }
      if (!e.game && game) e.game = game;
      e.slips++;
      if (Number.isFinite(Number(row.ev))) e.top.push({ label: String(row.label || ''), ev: Number(row.ev), board: league });
    });
  }
  // a leg whose rows don't name the game (a Kalshi slip's) takes it from another row of its team's (12-15: an "SA" card)
  const teamGame = new Map();
  // (by start time, the team's code one book's or another's: a player's "SA" is the game line's "SAS")
  for (const e of legs.values()) if (e.game) { const t = teamGame.get(e.starts) || new Set(); t.add(e.game); teamGame.set(e.starts, t); }
  for (const { row } of items) { const g = row && typeof row.game === 'string' && / @ /.test(row.game) ? row.game : ''; if (g) { const st = Number(row.starts) || 0, t = teamGame.get(st) || new Set(); t.add(g); teamGame.set(st, t); } }
  const codeHit = (a, b) => { a = String(a || '').toUpperCase(); b = String(b || '').toUpperCase(); return !!a && !!b && (a === b || (a.length >= 2 && b.startsWith(a)) || (b.length >= 2 && a.startsWith(b))); };
  for (const e of legs.values()) {
    if (e.game || !e.team) continue;
    const gs = [...(teamGame.get(e.starts) || [])].filter(g => g.split(' @ ').some(t => codeHit(t.trim(), e.team)));
    if (gs.length === 1) e.game = gs[0];
  }
  const flip = b => [1 - b[1], 1 - b[0], 1 - b[3], 1 - b[2], b[4], b[5]].concat(b.length > 6 ? b.slice(6) : []);   // (dollars, walked: the same on either side)
  const out = [];
  let top = 0;
  for (const e of legs.values()) {
    const live = (idx.get(e.key) || {})[e.side], was = (pass.get(e.key) || {})[e.side];
    const fromLive = live && live.board === 'live';
    const bk = {};
    for (const [name, b] of Object.entries(books[e.key] || {})) if (Array.isArray(b) && b.length >= 6) bk[name] = e.side === 'under' ? flip(b) : b;
    if (fromLive && bk.novig && bk.novig[5] != null && bk.novig[7] === false) top++;
    e.top.sort((a, b) => b.ev - a.ev);
    out.push({ key: e.key, side: e.side, text: e.text, who: e.who, team: e.team, game: e.game, starts: e.starts, stat: e.stat, line: e.line,
               slips: e.slips, top: e.top.slice(0, 5),
               p: live ? live.p : null, at: live ? live.at : null, live: !!fromLive, tr: live ? nvLegTrend(e.key + '#' + e.side, live.p, now / 1000) : null,
               read: fromLive ? Number(live.read != null ? live.read : live.at) || null : (live ? live.at : null),
               pass: was ? { p: was.p, at: was.at, board: was.board } : null,
               src: fromLive && typeof src[e.key] === 'string' ? src[e.key].split('+').filter(Boolean) : [], books: fromLive ? bk : {} });
  }
  out.sort((a, b) => (a.starts - b.starts) || a.game.localeCompare(b.game) || (b.slips - a.slips) || a.text.localeCompare(b.text));
  const res = { now: now / 1000, sport, legs: out, top, stale: NV_LEG_STALE_S, refresh: nvLegRefreshState(),
                feeds: { novig: nvLiveStatus(), kalshi: bookLiveStatus('kalshi'), polymarket: bookLiveStatus('polymarket'), prophetx: bookLiveStatus('prophetx') } };
  NV_LIVEFV.set(sport, { made: now, legAt: NV_LEGLIVE.at, out: res });
  return res;
}
// A leg's trend for the Live FVs page: { p, m } as a row's leg carries it (nvTrend), or null.
function nvLegTrend(id, p, nowS) {
  if (!NV_TREND_ON || !NV_TRAIL.T.ticks.length || !(p > 0 && p < 1)) return null;
  const was = LEG_TRAIL.was(NV_TRAIL.T, id, NV_TREND_LEG_S, nowS);
  return was != null && Math.abs(p - was) >= NV_TREND_LEG ? { p: was, m: NV_TREND_LEG_S / 60 } : null;
}
// A row at its legs' newest reads (the row itself where none is newer). opt: legFair.reprice's (stamp: the Bet's).
function nvLegFresh(league, row, opt, idx) {   // idx: a board read's own (req.legIdx), else the newest
  const sport = nvLegSport(league);
  if (!sport || !row) return row;
  try { return LEG_FAIR.reprice(sport, row, idx || nvLegIdx(), opt).row; } catch (e) { console.log('[legfair] ' + e.message); return row; }
}
// A row just priced, at its legs' newest reads, for what is decided or written down once off it: the alerts,
// the database's reading, the fair value a bet is matched to. A pass reads its legs at its start and asks for
// prices for minutes after, so the row as it came has the start's fair value: the page showed the new one within a
// minute, the alert had gone out on the old (12-22; Max: "Fix"). The row itself where nothing newer is read. The price
// is the one asked, and its time (at); the stored row is not changed.
function nvFreshRow(league, row) {
  const f = nvLegFresh(league, row);
  if (f !== row) delete f.legfair;   // (f is nvLegFresh's own copy; the note of what moved is for the pages)
  return f;
}
// Which way a fair value is moving (legTrail.js; Max, 12-16: "Do you think we should show a trend of what the FV is
// doing? Like if it's going up or down?", 12-17 after the mock-up: "Sure. Let's do it"). Every FV_TREND_STEP_S (300)
// the newest fair of every leg (nvLegIdx) is kept, for two hours, in leg_trail.json beside the boards (a redeploy
// keeps it where that is a volume). A row that goes to a page then carries, for the page only:
//   L.tr = { p, m }  on a leg whose chance has moved FV_TREND_LEG_PTS (1.5) points or more in the last 30 minutes:
//                    its chance then (p) and how long ago (m, minutes);
//   row.tr = { j, m } where the slip's chance is FV_TREND_SLIP_PCT (2) percent or more off what it was an hour ago:
//                    the slip priced at its legs' fairs of an hour ago (legFair.reprice on the trail's index: the same
//                    sums as the live repricing). Only where every leg with a key has a fair from then.
// Nothing is priced off these: p, fair, j, ev and the stake are what they were, and a stored row and the row a Bet is
// sent never carry them. FV_TREND=0 turns it off. A new deploy with no file shows nothing for the first half hour.
const LEG_TRAIL = require('./legTrail.js');
const NV_TREND_ON = process.env.FV_TREND !== '0';
const NV_TREND_LEG = (Number(process.env.FV_TREND_LEG_PTS) > 0 ? Number(process.env.FV_TREND_LEG_PTS) : 1.5) / 100;
const NV_TREND_SLIP = (Number(process.env.FV_TREND_SLIP_PCT) > 0 ? Number(process.env.FV_TREND_SLIP_PCT) : 2) / 100;
const NV_TREND_LEG_S = 1800, NV_TREND_SLIP_S = 3600;
const NV_TRAIL_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'leg_trail.json') : null;
const NV_TRAIL = { T: LEG_TRAIL.make(), idx: null, idxAt: 0, memo: new Map() };
if (NV_TREND_ON && NV_TRAIL_FILE) try { NV_TRAIL.T = LEG_TRAIL.load(fs.readFileSync(NV_TRAIL_FILE, 'utf8'), Date.now() / 1000); } catch (_) { /* none yet */ }
function nvTrailTick() {
  if (!NV_TREND_ON) return;
  const T = NV_TRAIL.T, nowS = Date.now() / 1000, last = T.ticks.length ? T.ticks[T.ticks.length - 1] : 0;
  if (nowS - last < LEG_TRAIL.STEP - 1) return;
  let idx = null;
  try { idx = nvLegIdx(); } catch (_) { return; }
  if (!idx || !idx.size) return;
  LEG_TRAIL.sample(T, idx, nowS);
  NV_TRAIL.idxAt = 0;
  if (NV_TRAIL_FILE) nvWriteWhole(NV_TRAIL_FILE, LEG_TRAIL.dump(T));
  setImmediate(() => { try { nvTriWarm(); } catch (_) { /* a read works them out */ } });
}
if (NV_TREND_ON) setInterval(nvTrailTick, 15000).unref();
// Every leg as it was an hour ago (legFair's index), built again when the tick an hour back is another one.
function nvTrailIdx() {
  const now = Date.now();
  if (NV_TRAIL.idx && now - NV_TRAIL.idxAt < 20000) return NV_TRAIL.idx;
  NV_TRAIL.idxAt = now;
  NV_TRAIL.memo.clear();   // (the legs' 30 minutes ago moves on with the clock too)
  const i = LEG_TRAIL.tickAt(NV_TRAIL.T, NV_TREND_SLIP_S, now / 1000), t = i >= 0 ? NV_TRAIL.T.ticks[i] : 0;
  if (!NV_TRAIL.idx || t !== NV_TRAIL.tick) { NV_TRAIL.idx = LEG_TRAIL.index(NV_TRAIL.T, NV_TREND_SLIP_S, now / 1000); NV_TRAIL.tick = t; }
  return NV_TRAIL.idx;
}
// base: the row as kept (its own legs); f: the same row at its legs' newest reads (nvLegFresh). f with the notes.
function nvTrend(league, base, f) {
  if (!NV_TREND_ON || !base || !f || !Array.isArray(base.legs) || !Array.isArray(f.legs) || f.legs.length !== base.legs.length || !NV_TRAIL.T.ticks.length) return f;
  const sport = nvLegSport(league);
  if (!sport) return f;
  try {
    const widx = nvTrailIdx(), mk = base.key != null ? league + '|' + base.key + '|' + base.at + '|' + base.j : null;
    let w = mk ? NV_TRAIL.memo.get(mk) : null;
    if (!w) {
      // what the slip's legs were: each leg's chance 30 minutes ago (lw), and the slip an hour ago (jw)
      const nowS = Date.now() / 1000, lw = [];
      let all = widx.size > 0, keyed = 0;
      base.legs.forEach((L, i) => {
        const k = L && typeof L === 'object' && L.from == null && L.src !== 'held' ? LEG_FAIR.legKey(sport, L, base, i) : '';
        if (!k) { lw.push(null); return; }
        keyed++;
        const sd = LEG_FAIR.keySide(k, L);
        lw.push(LEG_TRAIL.was(NV_TRAIL.T, k + '#' + sd, NV_TREND_LEG_S, nowS));
        if (all && !(widx.get(k) || {})[sd]) all = false;
      });
      let jw = null;
      if (all && keyed) { const r = LEG_FAIR.reprice(sport, base, widx).row; jw = Number(r.j) > 0 && Number(r.j) < 1 ? Number(r.j) : null; }
      w = { lw, jw };
      if (mk) { if (NV_TRAIL.memo.size > 60000) NV_TRAIL.memo.clear(); NV_TRAIL.memo.set(mk, w); }
    }
    let legs = null;
    f.legs.forEach((L, i) => {
      const p = L && Number(L.p), was = w.lw[i];
      if (was == null || !(p > 0 && p < 1) || Math.abs(p - was) < NV_TREND_LEG) return;
      if (!legs) legs = f.legs.slice();
      legs[i] = Object.assign({}, L, { tr: { p: was, m: NV_TREND_LEG_S / 60 } });
    });
    const j = Number(f.j), slip = w.jw != null && j > 0 && j < 1 && Math.abs(j / w.jw - 1) >= NV_TREND_SLIP ? { j: w.jw, m: NV_TREND_SLIP_S / 60 } : null;
    return legs || slip ? Object.assign({}, f, legs ? { legs } : {}, slip ? { tr: slip } : {}) : f;
  } catch (e) { console.log('[trend] ' + e.message); return f; }
}
// The three-leg joints, worked out before a board is read and off this thread (Max, 12-13, a full NFL slate: "Very
// slow this morning"; Railway's log: the server held 2 to 4 s at a time, every page waiting behind one read). A read of
// a board prices each three-leg slip at its legs' newest reads (legFair.moveJoint: triSafe, about a millisecond each),
// and an NFL Sunday has thousands, new after every refresh of the legs. Here the joints the boards' rows need at the
// current index (legFair.triWanted) are sent to two worker threads (legFairWorker.js) and their answers put back
// (triPut); the board routes wait for that (below), and meanwhile the server answers everything else. The numbers are
// triSafe's own, so nothing a page shows changes; with no worker (TRI_WORKERS=0, a thread that fails, 20 s without an
// answer) a read works them out itself, as it always did.
const NV_TRI = { idx: null, wait: null, pool: null, off: process.env.TRI_WORKERS === '0', n: 0, jobs: new Map() };
function nvTriPool() {
  if (NV_TRI.off) return null;
  if (NV_TRI.pool) return NV_TRI.pool;
  try {
    const { Worker } = require('worker_threads');
    const size = Math.max(1, Math.min(4, Number(process.env.TRI_WORKERS) || 2));
    NV_TRI.pool = Array.from({ length: size }, () => {
      const w = new Worker(path.join(__dirname, 'legFairWorker.js'));
      w.unref();
      w.on('message', m => { const done = NV_TRI.jobs.get(m && m.id); if (done) { NV_TRI.jobs.delete(m.id); done(m.out || []); } });
      const fail = e => { if (!NV_TRI.off) console.log('[tri] the worker stopped, a read works its joints out itself: ' + (e && e.message ? e.message : e)); NV_TRI.off = true; NV_TRI.pool = null; for (const d of NV_TRI.jobs.values()) d([]); NV_TRI.jobs.clear(); };
      w.on('error', fail);
      w.on('exit', code => { if (code !== 0) fail('exit ' + code); });
      return w;
    });
  } catch (e) { console.log('[tri] no worker thread: ' + e.message); NV_TRI.off = true; NV_TRI.pool = null; }
  return NV_TRI.pool;
}
// Resolves once the current index's three-leg joints are kept (at once where they are). Never rejects.
function nvTriWarm() {
  let idx = null;
  try { idx = nvLegIdx(); } catch (_) { return Promise.resolve(); }
  // (and the same slips at their legs of an hour ago, for the trend a row carries: nvTrend)
  let widx = null;
  try { widx = NV_TREND_ON && NV_TRAIL.T.ticks.length ? nvTrailIdx() : null; } catch (_) { widx = null; }
  if (widx && !widx.size) widx = null;
  if (NV_TRI.off || !idx || (NV_TRI.idx === idx && NV_TRI.widx === widx)) return NV_TRI.wait || Promise.resolve();
  let jobs = [];
  try {
    const items = nvLegItems(Date.now());
    if (NV_TRI.idx !== idx) jobs = LEG_FAIR.triWanted(items, idx);
    if (widx && NV_TRI.widx !== widx) jobs = jobs.concat(LEG_FAIR.triWanted(items, widx));
  } catch (e) { console.log('[tri] ' + e.message); }
  NV_TRI.idx = idx; NV_TRI.widx = widx;
  const pool = jobs.length ? nvTriPool() : null;
  if (!pool) return NV_TRI.wait || Promise.resolve();
  const t0 = Date.now(), per = Math.ceil(jobs.length / pool.length);
  const parts = pool.map((w, i) => new Promise(done => {
    const mine = jobs.slice(i * per, (i + 1) * per);
    if (!mine.length) return done();
    const id = ++NV_TRI.n, t = setTimeout(() => { NV_TRI.jobs.delete(id); done(); }, 20000);
    NV_TRI.jobs.set(id, out => { clearTimeout(t); for (const [k, j] of out) LEG_FAIR.triPut(k, j); done(); });
    try { w.postMessage({ id, jobs: mine }); } catch (_) { clearTimeout(t); NV_TRI.jobs.delete(id); done(); }
  }));
  const prev = NV_TRI.wait || Promise.resolve();
  const mine = NV_TRI.wait = Promise.all(parts.concat(prev)).then(() => {
    if (NV_TRI.wait === mine) NV_TRI.wait = null;
    const ms = Date.now() - t0;
    if (ms > 1500) console.log(`[tri] ${jobs.length} three-leg joints in ${ms} ms, off the server's thread`);
  }, () => {});
  return mine;
}
// The routes that read a whole board wait for them; a timer (the alerts, the leg refresh) does not, and works out what it finds missing.
app.use(['/api/nba/novig-scan', '/api/nba/best', '/api/nba/synth'], (req, res, next) => {
  const kept = nvTriWarm(), idx = NV_TRI.off ? null : NV_TRI.idx;
  const go = () => { req.legIdx = idx; next(); };   // (the reads whose joints are kept: novig-scan prices its whole list at these, nvPriced)
  kept.then(go, go);
});
// ... and they are started as soon as a refresh of the legs is in (nvLegRefresh's close), before a page asks.
// A slip as a bet process gets it: at its legs' newest reads, without the page's notes on what moved. A leg the live
// refresh read since the row's own read carries that read's time as read_at, so the Bet's hold (HELD_S, where no book
// is tight at the press) counts from it, not from the pass (Max, 12-8: "I thought FV was updated all the time with
// the websockets"). The stored row is not changed.
function nvBetRow(league, row) {
  const f = nvLegFresh(league, row, { stamp: true });
  if (f === row) return row;
  const out = Object.assign({}, f, { legs: f.legs.map(L => { const M = Object.assign({}, L); delete M.was; return M; }) });
  delete out.legfair;
  return out;
}
// ↻ pulls a new price from the book and nothing else (Max, 12-8: "Refresh button should just pull new quote form the
// PMs"; "PMs is all 4"), where the live refresh has the row's legs: the row goes to Python at its legs' newest reads, as
// the Bet gets it (nvBetRow, stamped), with --price-only, and only the book is asked. Else the scanner reads every leg
// again itself, as before. This is the one place the choice is made (nvRequote). Price only when all of these hold:
//   - the refresh is on (not LEG_REFRESH=0) and its last run's answers began within LEG_LIVE_MAX_S (3 runs, at least
//     3 minutes: LEG_REFRESH_S 60 gives 180 s). A run that fails or hangs writes nothing, so its time goes stale.
//   - the board's sport is on Compare (nvLegSport) and it is not a wide-book board: the refresh watches those rows'
//     legs only (legFair.watch). A board not on Compare, or soccer's (NV_BEST_OWN_FAIR), keeps the old path.
//   - every leg legFair keys is of a kind leg_refresh.py prices (a prop in NBA, NFL or NHL; a game line in NBA, NFL,
//     CBB or CFB), and there is at least one. An NHL game line, say, is not, and the row keeps the old path. A leg
//     legFair does not key (read off another line: from; held; a double-double) keeps the row's value, as it does on
//     every page.
// opt.reread (the Pikkit button: Max, 12-3, "i think pikkit button should do that") always reads the legs again.
const LEG_LIVE_MAX_S = Number(process.env.LEG_LIVE_MAX_S) > 0 ? Number(process.env.LEG_LIVE_MAX_S) : Math.max(180, 3 * LEG_REFRESH_MS / 1000);
const LEG_LIVE_PROPS = ['nba', 'nfl', 'nhl'], LEG_LIVE_LINES = ['nba', 'nfl', 'nhl', 'cbb', 'cfb'];   // leg_refresh.py: LEAGUE; EXCHANGE_LINES + COLLEGE (NHL's lines since 12-12)
// A leg's own last read (seconds): its read_at, else the row's fv_at or "at" (legFair's legAt).
const NV_LEG_STALE_S = Math.max(60, Number(process.env.LEG_STALE_S) || 20 * 60);
const nvLegReadAt = LEG_FAIR.legAt;
function nvPriceOnly(league, wide, row, opt) {
  if (opt && opt.reread) return { on: false, why: 'the legs asked for again' };
  if (process.env.LEG_REFRESH === '0') return { on: false, why: 'the live leg refresh is off' };
  const sport = nvLegSport(league);
  if (!sport || wide) return { on: false, why: 'the live leg refresh does not watch this board' };
  const age = Date.now() / 1000 - (Number(NV_LEGLIVE.at) || 0);
  if (!NV_LEGLIVE.reads || !NV_LEGLIVE.at) return { on: false, why: 'the live leg refresh has not run yet' };
  if (!(age <= LEG_LIVE_MAX_S)) return { on: false, why: `the live leg refresh is ${Math.round(age)} s old` };
  // a leg guessed off another line (nvGuessed): read again, so the scanner refuses it with the reason
  if (nvGuessed(row)) return { on: false, why: 'a leg priced off another line' };
  let keyed = 0;
  for (const [i, L] of (row && Array.isArray(row.legs) ? row.legs : []).entries()) {
    if (!L || L.from != null || L.src === 'held') continue;
    const k = LEG_FAIR.legKey(sport, L, row, i);
    if (!k) continue;
    const line = k.includes('|o|');
    if (!(line ? LEG_LIVE_LINES : LEG_LIVE_PROPS).includes(sport)) return { on: false, why: `the live leg refresh does not price ${sport.toUpperCase()} ${line ? 'game lines' : 'props'}` };
    // A line keyed by its exchange market (no Novig outcome: an NFL quarter, the first TD) with no other exchange's
    // market on it (L.ex): read again, so the builder puts the other book's market on it and the refresh reads both
    // (12-12, Max on TEN wins 1Q off Kalshi alone after the fix: "I did a rescan. Didn't work")
    if (line && /\|o\|[kp]:/.test(k) && !(L.ex && typeof L.ex === 'object' && Object.keys(L.ex).length)) return { on: false, why: `${String(L.text || k)} has no other exchange's market on it yet` };
    // A leg the refresh could not price (no tight book on it now) has no live read: priced only, it kept the pass's
    // read however old, and each ↻ stamped the slip "priced just now" (12-10: Embiid U29.5 PRA held at -107 for
    // hours while Polymarket's 30+ sat at 86%, its No side empty, and Novig's book on 29.5 was wide). Past
    // NV_LEG_STALE_S (20 minutes, the Bet's own hold) since its last read, its legs are asked for again instead.
    const e = NV_LEGLIVE.reads && NV_LEGLIVE.reads[k];
    if (!e && Date.now() / 1000 - nvLegReadAt(L, row) > NV_LEG_STALE_S) return { on: false, why: `${String(L.text || k)} has had no live read for over ${Math.round(NV_LEG_STALE_S / 60)} min` };
    keyed++;
  }
  if (!keyed) return { on: false, why: 'no leg of this slip is one the live leg refresh prices' };
  return { on: true, age };
}
// Which books each leg's fair value came from, for the page (Max, 12-9: "Can we add to site where FV is coming from.
// What exchanges"; "add with their logos like we do for the other books fair value?"): L.fvb, a list of names
// ("novig", "kalshi", "polymarket", "pinnacle"). The live refresh's own answer for the leg where it priced it
// (leg_fv.json's src: the books it counted at the leg's newest read); else what the pass wrote on the leg (L.src:
// one book's name, or game_lines.price's "kalshi+polymarket"; "both" names none, and then L.fvb, the books a pass or a
// ↻ counted, is read: line_books, line_price, q1_price and game_lines.price write it since 12-10). Only on the copy
// that goes to a page: a stored row, and the row a Bet is sent, are not changed.
const NV_FVB = new Set(['novig', 'kalshi', 'polymarket', 'prophetx', 'pinnacle', 'books']);   // 'books': the sportsbooks' price on a college line (nvBookFvWrite, 12-17)
function nvLegBooks(league, row) {
  if (!row || !Array.isArray(row.legs)) return row;
  // The dollars behind a leg's fair value, for the play rating only (Max, 12-18: "Can we add liquidity $$ as adjustment";
  // utils/grade.js). bk: the leg's books as the refresh read them (leg_fv.json "books": { name: [top bid, top ask, walked
  // bid, walked ask, size, share] }). Each book counted in the fair (it has a share) gives the contracts on its thinner
  // side (walked to LEG_DEPTH_USD at most) times the cheaper side's price: about what a taker could stake there. Their
  // sum, in whole dollars; null where no counted book says its size. Nothing is priced off it.
  const nvLegLiq = bk => {
    if (!bk || typeof bk !== 'object') return null;
    let sum = 0, n = 0;
    for (const b of Object.values(bk)) {
      if (!Array.isArray(b) || b.length < 6 || b[5] == null || !(b[4] > 0)) continue;
      // b[6]: the dollars on its thinner side, the whole book within 15c of its top (depth.side_usd; Max, 12-18: "Count
      // deeper, the whole thing"). A read from before that has none: the walk's contracts at the cheaper side's price.
      if (Number.isFinite(b[6]) && b[6] >= 0) { sum += b[6]; n++; continue; }
      const mid = (Number(b[2]) + Number(b[3])) / 2;
      if (!(mid > 0 && mid < 1)) continue;
      sum += b[4] * Math.min(mid, 1 - mid); n++;
    }
    return n ? Math.round(sum) : null;
  };
  const sport = nvLegSport(league), src = NV_LEGLIVE.src || {};
  let any = false;
  const legs = row.legs.map((L, i) => {
    if (!L || typeof L !== 'object') return L;
    let b = null, liq = null, top = false;
    if (sport && L.from == null && L.src !== 'held') {
      let k = null;
      try { k = LEG_FAIR.legKey(sport, L, row, i); } catch (_) { /* a leg with no key */ }
      const s = k && src[k];
      if (s) b = String(s).split('+').filter(x => NV_FVB.has(x));
      if (s) liq = nvLegLiq((NV_LEGLIVE.books || {})[k]);
      // L.fvtop (12-19): Novig's book is in this fair off its top, not walked to $1,000 (leg_refresh.py's "walked",
      // b[7] false: Novig's live feed does not hold the market). The pages put a small "top" after the logos.
      const nb = s && ((NV_LEGLIVE.books || {})[k] || {}).novig;
      top = Array.isArray(nb) && nb[5] != null && nb[7] === false;
    }
    // (L.sharp false: a soccer leg Pinnacle doesn't price, kept at Novig's own book)
    // (L.src "kalshi+polymarket": game_lines.price's names, joined; it showed no logo, 12-10: CLE @ MIA Under 112.5 1H
    // on Kalshi and Polymarket's books, Novig listing no such line. "both" names none: the leg's fvb says which.)
    const own = typeof L.src === 'string' ? L.src.split('+').filter(x => NV_FVB.has(x)) : [];
    if (!b || !b.length) b = L.sharp === true || L.src === 'pinnacle' ? ['pinnacle'] : L.sharp === false ? ['novig'] : own.length ? own : null;
    // the pass's own list (scan.leg: the Novig boards' props): a leg the refresh doesn't price, on a book wider than it
    // reads (the second threes milestone), showed no logo (12-10: Isaiah Joe 3PM o2.5, fair -176)
    if ((!b || !b.length) && Array.isArray(L.fvb)) b = L.fvb.filter(x => NV_FVB.has(x));
    if (!b || !b.length) return L;
    any = true;
    return Object.assign({}, L, { fvb: b }, liq != null ? { liq } : null, top ? { fvtop: true } : null);
  });
  return any ? Object.assign({}, row, { legs }) : row;
}
// ---- The sportsbooks' prices under a leg (L.sharp), for the page only (Max, 12-9: "i liked showing the FVs from the
// other books. i just dont know if i want them used"). Written here, on the copy of a row that goes to a page, from
// what is held of the sportsbooks' prices: BestBook's (NV_BB, with BESTBOOK_KEY; Max, 12-24: "Let's add FVs into app
// though instead of using Pikkit"), else Pikkit's read-ahead (NV_PKL a player's lines, NV_PKG a game's; further down). Nothing else of
// the row is read or changed: its p, fair, j, ev, stake and fvb are what they were, and a stored row, the row a Bet is
// sent and every scanner never see a note. The note, as utils/legbooks.js reads it (Over first, then Under; for a
// game line the leg's own side first unless the leg is an Under or a No, as the page picks the side):
//   { bk, bu: the books' average fair Over / Under (each book's vig out, worst case, as sgp.devig_worst),
//     fv: { book: [Over, Under] fair }, books: { book: [Over, Under] American as posted }, nm: { book: its name }, at }
//   or, where no book posts the leg's own line: { near: { book: { line, fv } } (its nearest within 3), nm, at }.
// A leg whose L.sharp is true or false is soccer's (priced off Pinnacle, or not): left as it is. An object there on a
// row saved before 12-9 is the old blend's note: taken off the copy.
function nvDevigWorst(po, pu) {   // sgp.devig_worst: each side the lowest of the multiplicative, additive, power and Shin devigs
  const s = po + pu;
  if (s <= 1 + 1e-9) return [po, pu];
  const c = [[po / s, pu / s], [po - (s - 1) / 2, pu - (s - 1) / 2]];
  let lo = 1, hi = 20, k = 1;
  for (let i = 0; i < 100; i++) { k = (lo + hi) / 2; if (Math.pow(po, k) + Math.pow(pu, k) > 1) lo = k; else hi = k; }
  c.push([Math.pow(po, k), Math.pow(pu, k)]);
  const shin = (z, q) => (Math.sqrt(z * z + 4 * (1 - z) * q * q / s) - z) / (2 * (1 - z));
  let z = 0; lo = 0; hi = 0.5;
  for (let i = 0; i < 100; i++) { z = (lo + hi) / 2; if (shin(z, po) + shin(z, pu) > 1) lo = z; else hi = z; }
  c.push([shin(z, po), shin(z, pu)]);
  return [Math.min(...c.map(x => x[0])), Math.min(...c.map(x => x[1]))];
}
const NV_NOTE_NEAR = 3;   // how far from the leg's line a book's line is still shown beside it
const nvNoteOk = q => Array.isArray(q) && q[0] > 0 && q[0] < 1 && q[1] > 0 && q[1] < 1 && q[0] + q[1] >= 1;
const nvNoteAm = q => (q >= 0.5 ? Math.round(-100 * q / (1 - q)) : Math.round(100 * (1 - q) / q));
const nvNote4 = f => [Math.round(f[0] * 1e4) / 1e4, Math.round(f[1] * 1e4) / 1e4];
// The note of one line's books ({ book: [q first side, q second side] }, vig in), or null. flip: the leg is the second side.
function nvNoteOf(got, names, at, flip) {
  const fv = {}, books = {}, nm = {};
  let bo = 0, bu = 0, n = 0;
  for (const [b, q0] of Object.entries(got || {})) {
    if (!nvNoteOk(q0)) continue;
    const q = flip ? [q0[1], q0[0]] : q0, f = nvDevigWorst(q[0], q[1]);
    fv[b] = nvNote4(f); books[b] = [nvNoteAm(q[0]), nvNoteAm(q[1])]; nm[b] = (names || {})[b] || b;
    bo += f[0]; bu += f[1]; n++;
  }
  return n ? { bk: Math.round(bo / n * 1e4) / 1e4, bu: Math.round(bu / n * 1e4) / 1e4, fv, books, nm, at } : null;
}
// A book whose no-vig price on the leg's own line is this far (in chance) from the leg's fair value is left off the
// note: that is a wrong read, not a price (Max, 12-15, North Texas @ Buffalo: FD +991 on "North Texas TT o35.5" at fair
// +106, +280 on "North Texas -12.5" at -105. Pikkit has this game's two teams the wrong way round on some markets: the
// same day it named his North Texas bets "BUFF -13.5 · Spread" and "Team Total - BUFF". +991 is Buffalo's o35.5.)
// BOOK_PRICES_FAR (0.15); 0 keeps every book. A note of other lines (near) is not checked: another line, another price.
const NV_NOTE_FAR = process.env.BOOK_PRICES_FAR != null && process.env.BOOK_PRICES_FAR !== '' && Number.isFinite(Number(process.env.BOOK_PRICES_FAR)) ? Math.max(0, Number(process.env.BOOK_PRICES_FAR)) : 0.15;
function nvNoteNear(note, L) {
  const p = Number(L && L.p);
  if (!note || !note.fv || !NV_NOTE_FAR || !(p > 0 && p < 1)) return note;
  const i = nvLegSide(L) === 'under' ? 1 : 0, keep = Object.keys(note.fv).filter(b => Math.abs(note.fv[b][i] - p) <= NV_NOTE_FAR);
  if (keep.length === Object.keys(note.fv).length) return note;
  if (!keep.length) return null;
  const pick = o => Object.fromEntries(keep.map(b => [b, o[b]]));
  const avg = j => Math.round(keep.reduce((a, b) => a + note.fv[b][j], 0) / keep.length * 1e4) / 1e4;
  return Object.assign({}, note, { bk: avg(0), bu: avg(1), fv: pick(note.fv), books: pick(note.books), nm: pick(note.nm) });
}
// where the note's prices were read, for the page's words (utils/legbooks.js): BestBook's say so, Pikkit's have no src
const nvNoteFrom = (note, e) => (note && e && e.src ? Object.assign({}, note, { src: e.src }) : note);
function nvLegNote(league, L, row, i) {
  const now = Date.now();
  // a game line, any sport (nvPkLineKey): its game's books (NV_PKG, the line round's; an NBA game's under its old key
  // too), the page reading an Under's second, so a No that is not an Under is turned round
  const hw = nvHalfWin(league, L), solo = nvNoteOnly(L);
  if (hw || solo || (typeof L.lk === 'string' && L.lk) || NV_PK_LINE_STATS.has(String(L.stat || ''))) {
    const G = nvPkGameOf(league, row), k = G && (hw ? nvHalfWinKey(G, L, hw) : solo ? nvNoteOnlyKey(G, L, solo) : nvPkLineKey(G, L));
    if (!k) return null;
    const ok = e => e && e.lines && now - e.at <= NV_PKL_OLD && e.lines[k.key];
    const e = (nvBbHas(G.lg) ? [NV_BB.game(G, Number(row.starts) || 0)] : [NV_PKG.get(nvPkGameKey(G)), G.lg === 'nba' ? NV_PKG.get(G.away + '@' + G.home) : null]).find(ok);
    const note = e ? nvNoteFrom(nvNoteNear(nvNoteOf(e.lines[k.key], e.names, (e.lat && e.lat[k.key]) || e.at, k.no !== (nvLegSide(L) === 'under')), L), e) : null;   // the line's own read (lat): a game's newest read is not this line's
    return note && k.as ? Object.assign({}, note, { as: k.as }) : note;
  }
  const lg = nvPkLeague(league), st = NV_STAT1[L.stat] || String(L.stat || ''), ln = Number(L.line);
  if (!lg || L.line == null || !Number.isFinite(ln) || !(NV_PKL_STATS.has(st) || (nvBbHas(lg) && NV_BB_STATS.has(st)))) return null;
  let who = null; try { who = LEG_FAIR.legPlayer(L, row, i); } catch (_) { /* a leg with no player */ }
  if (!who) { const last = nvPkMateLast(L, row); who = last ? nvPkMateName(lg, last, Number(row.starts) || 0) : null; }
  const bb = nvBbHas(lg), e0 = !who ? null : bb ? NV_BB.player(lg, who, Number(row.starts) || 0) : NV_PKL.get(nvNorm(who)), e = e0 && (lg === 'nhl' ? e0.lg === 'nhl' : e0.lg !== 'nhl') ? e0 : null;   // a read of the leg's own league (one before 12-9 is the NBA's or NFL's)
  const ls = e && e.lines && now - e.at <= NV_PKL_OLD ? e.lines[st] : null;
  if (!ls) return null;
  const own0 = nvNoteOf(ls[ln], e.names, e.at, false), own = nvNoteNear(own0, L);
  if (own) return nvNoteFrom(own, e);
  if (own0) return null;   // every book on the leg's own line was far off: no nearer line in its place
  const near = {}, nm = {};
  for (const [l2, bk] of Object.entries(ls)) {
    const d = Math.abs(Number(l2) - ln);
    if (!(d > 0 && d <= NV_NOTE_NEAR)) continue;
    for (const [b, q] of Object.entries(bk)) if (nvNoteOk(q) && (!near[b] || d < Math.abs(near[b].line - ln))) { near[b] = { line: Number(l2), fv: nvNote4(nvDevigWorst(q[0], q[1])) }; nm[b] = (e.names || {})[b] || b; }
  }
  return Object.keys(near).length ? nvNoteFrom({ near, nm, at: e.at }, e) : null;
}
function nvLegNotes(league, row) {
  if (!row || !Array.isArray(row.legs)) return row;
  let any = false;
  const legs = row.legs.map((L, i) => {
    if (!L || typeof L !== 'object') return L;
    let note = null;
    if (NV_BOOK_PRICES) try { if (NV_PKL.size || NV_PKG.size || (NV_BB && NV_BB.size())) note = nvLegNote(league, L, row, i); } catch (_) { /* never between a row and its page */ }
    // soccer's sharp true / false is Pinnacle's mark, kept: its books' note goes beside it, in obk (utils/legbooks.js reads either)
    if (typeof L.sharp === 'boolean') { if (!note && L.obk === undefined) return L; any = true; const out = Object.assign({}, L); if (note) out.obk = note; else delete out.obk; return out; }
    if (!note && L.sharp === undefined) return L;
    any = true;
    const out = Object.assign({}, L);
    if (note) out.sharp = note; else delete out.sharp;
    return out;
  });
  return any ? Object.assign({}, row, { legs }) : row;
}
// A row as it goes to the page: the injury flag (nvFlag), its legs at their newest reads (nvLegFresh), which way its fair is moving (nvTrend: shown only), the books each leg's fair value came from (nvLegBooks), the sportsbooks' prices under each leg (nvLegNotes: shown only) and the other books' last prices.
// nvPriced: the row at its newest price and its legs' newest reads, the first step of nvServe. A list with a floor works it
// out to hold the floor to it and hands it on (P), so a slip is not priced twice a read (1-1).
// idx: the legs' reads this board read began with (req.legIdx). The index is made again every 3 seconds, and one made
// while a list was being worked out had its three-leg joints not kept yet, a millisecond each on the server's thread.
function nvPriced(league, row, idx) { const pre = nvSeenCap(league, nvFlag(league, row)); return { pre, fresh: nvLegFresh(league, pre, null, idx) }; }
function nvServe(league, row, all, P) {
  const { pre, fresh } = P || nvPriced(league, row);
  const f = nvLineTag(league, nvLegNotes(league, nvLegBooks(league, nvTrend(league, pre, fresh)))), b = nvBooksOf(league, row, all), pk = all && typeof nvPkOf === 'function' ? nvPkOf(league, row) : null;
  // game: a player's game, "CAR @ KC" (Max, 12-12: "Always show game. CAR panthers @ KC Chiefs"), for the card's line
  // under his name (nvGameName: Novig's games as last read, else the row's own Kalshi or Polymarket game code)
  const gm = nvServeGame(league, row);
  const fd = nvFound(league, row, f.ev);   // when it became a play (the Newest sort, nba_scan.html)
  return Object.keys(b).length || pk || gm || fd ? Object.assign({}, f, Object.keys(b).length ? { books: b } : {}, pk ? { pikkit: pk } : {}, gm ? { game: gm } : {}, fd ? { found: fd } : {}) : f;
}
// When a slip became a play: the first time it was priced above fair since it last was not (ms). The book tabs' Newest
// sort lists slips by it, newest first (Max, 12-14: "Can we make a view (or a button) that list more recent plays at the
// top. Don't group by player. Just more a scanner"). Each pass's rows are noted as they come (nvAlert), and a row read
// before a pass noted it is stamped with when it was priced. A slip at fair or under is forgotten, so it is new again
// when it comes back over. The stamp is kept on the stored row too, so the boards file carries it over a redeploy.
const NV_FOUND = new Map(), NV_FOUND_MS = 36 * 3600 * 1000;
function nvFound(league, row, ev) {
  if (!row || row.key == null) return 0;
  const k = league + '|' + row.key;
  if (!(Number(ev) > 0)) { NV_FOUND.delete(k); if (row.found) delete row.found; return 0; }
  let t = NV_FOUND.get(k);
  if (!t) {
    t = Number(row.found) || Math.round((Number(row.at) || Date.now() / 1000) * 1000);
    NV_FOUND.set(k, t);
    if (NV_FOUND.size > 50000) { const old = Date.now() - NV_FOUND_MS; for (const [x, v] of NV_FOUND) if (v < old) NV_FOUND.delete(x); }
  }
  row.found = t;
  return t;
}
function nvServeGame(league, row) {
  if (!row || row.game || / @ | v /.test(String(row.player || ''))) return '';
  let g = '';
  try { g = nvGameName(league, row) || ''; } catch (_) { g = ''; }
  if (!g) nvGamesWant(league, row);
  return g;
}
// A player's row with no game to name (Max, 12-16, Omarion Hampton's card with "LAC" alone under his name: "say SF @
// LAC"): Novig's list of the league's games was only read by a pass's plan or the game picker, so after a redeploy the
// cards said the team alone until one ran. Now a row served with no game asks for the list in the background, at most
// once every 5 minutes a league and only for a game still to start; the next read of the board names it.
const NV_GAMES_ASKED = new Map();   // python league -> when the list was last asked for a row with no game
function nvGamesWant(league, row) {
  if (!row.team || !(Number(row.starts) > Date.now())) return;
  let lg = '';
  try { lg = NV_PY_LEAGUE(league); } catch (_) { return; }
  if (!['nba', 'nfl', 'nhl'].includes(lg) || Date.now() - (NV_GAMES_ASKED.get(lg) || 0) < 300000) return;   // (the boards with players)
  const hit = NV_GAMES.get(lg);
  if (hit && Date.now() - hit.at < 300000) return;   // just read, and his game is not on it: asking again won't help
  NV_GAMES_ASKED.set(lg, Date.now());
  try { nvGames(lg, () => {}); } catch (_) { /* the card keeps the team alone */ }
}
// ---- The price a Bet was offered, over the price the scans were offered (Max, 12-10: "Not consistent", Panarin 2+ PTS ·
// Laferriere 1+ PTS on Compare at Kalshi +286 and +31.4%, $685, while his Bet had been refused twice that evening at
// 2.73x and 2.84x, under fair). The passes and every Fetch PM ask Kalshi on the group's pooled keys (nvPriceEnv); a Bet
// asks on the bettor's own key, and the makers do not answer both alike: the pooled key was offered 3.86x on every
// rescan from 6:47 to 8:41 PM while the owner's and the Wife account's Bets were offered 2.7x to 2.8x for the same $100.
// So a Bet turned down for its price ("now pays 2.84x") holds that price on the slip, on that book, for BET_SEEN_MIN
// (30) minutes: every page shows the slip at the lower of the two (its EV, QK $ and the NHL line's cap with it) and
// says so under the slip (bet_seen, a book's seen). A Bet that goes in, on any account, ends the hold. Not kept over a
// restart. BET_SEEN_MIN=0 turns it off. The stored rows are not changed: the hold is on what is served.
const NV_SEEN = new Map();   // nvSigs signature + '|' + book -> { x, at, scan }
// kept in the state directory, so a redeploy inside the 30 minutes does not lift a hold (Max, 12-10: "Fix that", the
// 12-10 deploy having wiped the hold on the slip it was made for)
const NV_SEEN_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'bet_seen.json') : null;
try { for (const [k, e] of Object.entries(JSON.parse(fs.readFileSync(NV_SEEN_FILE, 'utf8')))) if (e && e.x > 1 && Date.now() - e.at <= NV_SEEN_MS_0()) NV_SEEN.set(k, e); } catch (_) { /* none kept yet */ }
function nvSeenSave() { if (NV_SEEN_FILE) nvWriteWhole(NV_SEEN_FILE, JSON.stringify(Object.fromEntries(NV_SEEN))); }
function NV_SEEN_MS_0() { return (process.env.BET_SEEN_MIN != null && process.env.BET_SEEN_MIN !== '' && Number(process.env.BET_SEEN_MIN) >= 0 ? Number(process.env.BET_SEEN_MIN) : 30) * 60000; }
const NV_SEEN_MS = NV_SEEN_MS_0();
function nvSeenSet(league, row, x, scan) {
  const b = nvBook4(league);
  if (!NV_SEEN_MS || !b || !row || !(x > 1)) return;
  const e = { x: Number(x), at: Date.now(), scan: scan > 1 ? Number(scan) : null };
  for (const s of nvSeenSigs(league, row)) NV_SEEN.set(s + '|' + b, e);
  NV_LCAPS.at = 0;   // the NHL lines' caps worked out again at it
  nvSeenSave();
}
// the slip's signatures (the same legs on every board) and its own row's key on its board (a slip with no signature)
const nvSeenSigs = (league, row) => nvSigs(league, row).concat(row && row.key != null ? ['k:' + league + '|' + row.key] : []);
function nvSeenClear(league, row) {
  const b = nvBook4(league);
  if (!b || !row || !NV_SEEN.size) return;
  let gone = 0;
  for (const s of nvSeenSigs(league, row)) gone += NV_SEEN.delete(s + '|' + b) ? 1 : 0;
  NV_LCAPS.at = 0;
  if (gone) nvSeenSave();
}
// the newest hold on any of these signatures for the book, or null
function nvSeenOf(sigs, book) {
  if (!NV_SEEN.size || !book) return null;
  const now = Date.now();
  let best = null;
  for (const s of sigs) {
    const k = s + '|' + book, e = NV_SEEN.get(k);
    if (!e) continue;
    if (now - e.at > NV_SEEN_MS) { NV_SEEN.delete(k); continue; }
    if (!best || e.at > best.at) best = e;
  }
  return best;
}
// A row at the newest price any board has for the same legs on its book (Max, 12-10: "Basically any rescan anywhere
// should change it on all the boards"): its own price, a newer one kept from another board's ask (NV_XB: a Fetch PM or
// a Rescan on Compare of the Novig board's row asks Kalshi too), or a Bet's offer (NV_SEEN), the newest winning. slip_x,
// at, ev, qk and wager at it, as legFair.reprice works them; price_from says which board's it is ("bet": a Bet's).
// Where a Bet was offered less than the price shown in the last BET_SEEN_MIN minutes, bet_seen says so.
function nvSeenCap(league, row) {
  if (!row || !(row.slip_x > 1) || !Array.isArray(row.legs)) return row;
  const book = nvBook4(league);
  if (!book) return row;
  let best = { x: Number(row.slip_x), at: Math.round((Number(row.at) || 0) * 1000), from: null };
  for (const sg of nvSigs(league, row)) {
    const e = (NV_XB.get(sg) || {})[book];
    if (!e || !(e.x > 1) || (row.starts && e.starts && Math.abs(row.starts - e.starts) > NV_XSAME_MS) || nvKeptGone(e)) continue;
    if (e.at > best.at + 1000) best = { x: Number(e.x), at: e.at, from: e.league || 'kept' };
  }
  const seen = NV_SEEN.size ? nvSeenOf(nvSeenSigs(league, row), book) : null, ask = best;
  if (seen && seen.at > best.at) best = { x: seen.x, at: seen.at, from: 'bet' };
  const note = seen && seen.x < ask.x - 1e-9 ? { bet_seen: { x: seen.x, at: seen.at, scan_x: ask.x } } : null;
  if (best.from === null || Math.abs(best.x - Number(row.slip_x)) < 1e-9) return note ? Object.assign({}, row, note) : row;
  const out = Object.assign({}, row, { slip_x: best.x, at: best.at / 1000, price_from: best.from }, note || {});
  const p = row.j > 0 && row.j < 1 ? Number(row.j) : row.fair_x > 1 ? 1 / Number(row.fair_x) : null, b = best.x - 1;
  if (p && b > 0) {
    const qk = Math.max(0, (p * b - (1 - p)) / b) * 0.25 * 100, unit = row.qk > 0 && row.wager > 0 ? row.wager / row.qk : 2.5;
    Object.assign(out, { ev: p * best.x - 1, qk, wager: qk * unit });
  }
  return out;
}
// The books' prices of a slip (a row's books, Compare's): a Bet's offer where it is newer than the price kept, and
// the note where a Bet was offered less than the price shown.
function nvSeenBooks(sigs, books) {
  if (!NV_SEEN.size || !books) return books;
  for (const b of Object.keys(books)) {
    const e = books[b], s = e && e.x > 1 ? nvSeenOf(sigs, b) : null;
    if (!s) continue;
    if (s.at > (e.at || 0)) { if (Math.abs(s.x - e.x) > 1e-9) books[b] = Object.assign({}, e, { x: s.x, at: s.at }); }
    else if (s.x < e.x - 1e-9) books[b] = Object.assign({}, e, { seen: { x: s.x, at: s.at, scan_x: e.x } });
  }
  return books;
}
// ---- One cap a NHL line, on every page (Max, 12-10: "Not consistent": LA's F1 line was "line max $133" on the Kalshi
// tab and "line max $856" on Compare). Each page worked it out from its own slips: the Kalshi tab from the Kalshi
// board's at Kalshi's prices, Compare from every board's at the best price. Now the server works it out once, as Compare
// did (LINE_CAP x the line's largest QK $ at each slip's best price asked in the last 30 minutes, a pair's own QK where
// the line has one pair; only slips above fair), from the sport's Compare rows, and puts it on each NHL row as line_cap
// (with line_pairs); the pages draw that. Kept 5 seconds.
const NV_LINE_CAP = 1.25, NV_LCAPS = { at: 0, caps: null };   // (utils/fmt.js LINE_CAP)
let NV_LCAP_BUSY = false;
function nvLineCaps() {
  const now = Date.now();
  if (NV_LCAPS.caps && now - NV_LCAPS.at < 5000) return NV_LCAPS.caps;
  const caps = new Map(), by = new Map();
  NV_LCAP_BUSY = true;
  try {
    for (const r of nvBestRows('nhl', false, now).rows) {
      if (!r.nhl_line || !String(r.player || '').includes(' + ')) continue;
      const p = r.j > 0 && r.j < 1 ? Number(r.j) : r.fair_x > 1 ? 1 / Number(r.fair_x) : null;
      const es = Object.values(r.books || {}).filter(e => e && e.x > 1).sort((a, b) => b.x - a.x);
      const e = es.find(x => now - x.at <= 30 * 60000) || es[0];
      if (!p || !e || !(p * e.x - 1 > 0)) continue;
      const q = Math.max(1, Math.round(Math.max(0, (p * (e.x - 1) - (1 - p)) / (e.x - 1)) * 25 * 250));
      const g = by.get(r.nhl_line) || { top: 0, pairs: new Set() };
      g.top = Math.max(g.top, q); g.pairs.add(String(r.player)); by.set(r.nhl_line, g);
    }
  } catch (err) { console.log('[line-cap] ' + err.message); }
  finally { NV_LCAP_BUSY = false; }
  for (const [k, g] of by) caps.set(k, { cap: Math.round(g.top * (g.pairs.size > 1 ? NV_LINE_CAP : 1)), pairs: g.pairs.size });
  Object.assign(NV_LCAPS, { at: now, caps });
  return caps;
}
function nvLineTag(league, row) {
  if (NV_LCAP_BUSY || !row || !row.nhl_line || nvLegSport(league) !== 'nhl') return row;
  const c = nvLineCaps().get(row.nhl_line);
  return c ? Object.assign({}, row, { line_cap: c.cap, line_pairs: c.pairs }) : row;
}

// GET /api/nba/novig-games?league= — the league's open pregame games for the
// page's game picker: [{ id, name, starts }]. One catalog read, kept 2 minutes.
const NV_GAMES = new Map();   // python league -> { at, games }
// Kept on the volume and read back at boot (Max, 12-17, a card that said "SEA" alone on its first draw after a redeploy,
// then the game: "it first rendered in the old code"): a redeploy emptied the list, so a card had its team alone until
// the list was read again. The kept list is marked old (at 0), so the next ask reads Novig; a game's name needs no
// fresh read.
const NV_GAMES_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'novig_games.json') : null;
try {
  const kept = NV_GAMES_FILE && fs.existsSync(NV_GAMES_FILE) ? JSON.parse(fs.readFileSync(NV_GAMES_FILE, 'utf8')) : {};
  for (const lg of Object.keys(kept || {})) if (Array.isArray(kept[lg])) NV_GAMES.set(lg, { at: 0, games: kept[lg] });
} catch (_) { /* none kept: read when first asked */ }
function nvGamesKeep() {
  if (!NV_GAMES_FILE) return;
  const o = {}; for (const [lg, v] of NV_GAMES) o[lg] = v.games;
  fs.writeFile(NV_GAMES_FILE, JSON.stringify(o), () => {});
}
app.get('/api/nba/novig-games', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const lg = NV_PY_LEAGUE(NV_LEAGUES.includes(req.query.league) ? req.query.league : 'nba');
  nvGames(lg, games => (games ? res.json({ games }) : res.status(502).json({ error: 'could not read Novig\'s games' })));
});
// The league's open pregame games, soonest first (null if Novig couldn't be read).
function nvGames(lg, cb) {
  const hit = NV_GAMES.get(lg);
  if (hit && Date.now() - hit.at < 120000) return cb(hit.games);
  nvPyFile([NV_SCAN_PY, '--games', '--league', lg], { timeout: 60000, maxBuffer: 4e6 }, (e, out) => {
    let games = null;
    try { games = JSON.parse(String(out).trim().split('\n').pop()); } catch (_) { /* not JSON */ }
    if (e || !Array.isArray(games)) return cb(null);
    NV_GAMES.set(lg, { at: Date.now(), games });
    nvGamesKeep();
    cb(games);
  });
}

// events: Novig event ids picked on the page (the game picker); empty = the whole board.
// before: only games starting before this time (ms); Auto-scan's end of today.
// full: games starting at or after this time (ms) get one slip only (scan.py --full-before).
// who: { acct, by } with a Kalshi group: the account whose key a Kalshi pass runs on
// (the pool's pick when not given), and the member who pressed Fetch (none for Auto-scan).
// The Wide books option (the page's More panel): the widest Novig book a leg is priced off on a wide board, a pass's
// and a ↻'s. 8c (10c for the second threes milestone) until 12-14, then 12c for both (Max, 12-14: "Can we add a
// \"wide\" leg option on novig? Maybe like 12", "Make it under More"). NV_WIDE_SPREAD (in cents) changes it.
const NV_WIDE_SPREAD = String((Number(process.env.NV_WIDE_SPREAD) || 12) / 100);
function startNovigScan(league, wide, events, auto, before, full, who) {
  const onKalshi = String(league).startsWith('kalshi'), own = nvOwnSlot(league);
  if (own ? kRun(league) : NV_RUN) return;
  events = events || [];
  const key = `${league}:${wide ? 1 : 0}`, B = nvBoard(key);
  // wide: also price legs on Novig books up to NV_WIDE_SPREAD (12c; the second threes milestone too); the page
  // flags those rows as rough.
  const args = NV_OWN_SCRIPT[league] ? [NV_OWN_SCRIPT[league], '--json'].concat(nvScanArgs(league)).concat(before ? ['--before', String(before)] : []) : [NV_SCAN_PY, '--json'].concat(nvScanArgs(league)).concat(wide ? ['--max-spread', NV_WIDE_SPREAD, '--alt-spread', NV_WIDE_SPREAD] : [])
    .concat(events.length ? ['--events', ...events] : []).concat(before ? ['--before', String(before)] : [])
    .concat(full ? ['--full-before', String(full)] : []);
  // the key it asks with: a Kalshi or Polymarket board's (the pool's pick for its book)
  const keyed = onKalshi;
  const acct = keyed ? (who && who.acct) || nvPassAcct(0, nvPoly(league) ? 'polymarket' : 'kalshi') || KA.owner : null, by = (who && who.by) || null;
  const kenv = keyed ? nvAcctEnv(acct) : process.env;
  if (!kenv) { B.error = `${acct.name}'s Kalshi key can't be read: they add it again on the Group page`; return; }   // a Polymarket pass does not ask Kalshi (Max, 12-1: stick with Novig as the compare)
  // The last pass's best rows are asked first (scan.py --first), so the top
  // of the board is fresh minutes into a pass instead of whenever the pass
  // reaches each row (an NFL pass is about 50 minutes).
  const lead = [...B.rows.values()].filter(r => r.ev >= NV_LEAD_EV).sort((x, y) => y.ev - x.ev).slice(0, NV_LEAD_MAX).map(r => r.key);
  if (lead.length && NV_SCAN_FILE && !NV_OWN_SCRIPT[league]) {
    const f = path.join(path.dirname(NV_SCAN_FILE), `novig_first_${league}_${wide ? 1 : 0}.json`);
    try { require('fs').writeFileSync(f, JSON.stringify(lead)); args.push('--first', f); } catch (_) { /* the pass runs in its usual order */ }
  }
  let proc;
  try {
    // NV_REST: a Novig Auto-scan pass rests its known losers (scan.py, rules.py NOVIG_REST_*; Max, 12-22); a Fetch asks all.
    const env = Object.assign({}, kenv, { NV_QUOTES: '1', NV_HOLD_FILE, NV_REST: auto && !NV_OWN_SCRIPT[league] ? '1' : '' });
    proc = nvPy(args, { stdio: ['ignore', 'pipe', 'pipe'], env });
  } catch (e) {
    B.error = 'scan could not start: ' + e.message;
    return;
  }
  let live = true;   // false once the pass has ended or been stopped
  Object.assign(B, { started: Date.now(), total: 0, done: 0, error: null, stopped: 0, seen: new Set(), rest: new Set(), events, before: before || 0, why: {},
                     pass: { by: by ? by.id : null, auto: !!auto, via: acct ? acct.id : null } });
  // Kept at once: a restart part-way through the pass still knows it began, so Auto-scan doesn't run this board again first.
  nvSaveBoards();
  // A Kalshi board starts each pass empty (Max, 11-20): only what this
  // Fetch priced is on it. A pass stopped part-way keeps the rows it reached.
  if (onKalshi) nvPassClear(key, B);
  const timer = setTimeout(() => { const R = own ? kRun(league) : NV_RUN; if (R && R.proc === proc) proc.kill(); }, NV_SCAN_MAX_MS);
  let err = '', ok = false, firstAt = 0, cache = null, rested = null;   // firstAt: when the first slip came back (the log line's build_seconds)
  const onEvent = e => {
    if (!live) return;
    if (!firstAt && (e.type === 'row' || e.type === 'miss')) firstAt = Date.now();
    if (e.type === 'start') { B.total = e.total; B.players = e.players; B.data = e.data; B.books = e.books || null; if (Array.isArray(e.built)) nvNotBuilt(key, B, new Set(e.built), events, before, full); }
    else if (e.type === 'more') { B.total += e.add; if (e.players) B.players = e.players; }
    else if (e.type === 'rest') { for (const k of e.keys || []) B.rest.add(k); }   // built, not asked this pass: their rows stay
    else if (e.type === 'row') { B.done++; B.seen.add(e.key); if (keyed && KA.count()) e.via = acct.id; nvRowPut(key, B, e); nvBookNote(league, e); nvAlert(league, wide, e); }
    // why a slip got no price, counted for the page (Max, 11-21: am I out of scans?)
    else if (e.type === 'miss') { B.done++; nvMiss(key, B, e.key); const w = String(e.why || 'no reason given').slice(0, 120); B.why = B.why || {}; B.why[w] = (B.why[w] || 0) + 1; }
    else if (e.type === 'limits') { if (onKalshi && !nvPoly(league)) NV_KLIMIT = e; }
    else if (e.type === 'quotes') SCAN_DB.quotes(NV_PY_LEAGUE(league), e.rows);
    else if (e.type === 'builds') B.builds = { at: B.started, counts: e.counts || {} };   // NBA: { build: [asked, built] } (nba_builds.py)
    else if (e.type === 'done') { ok = true; B.seconds = e.seconds; cache = e.novig_cache || null; rested = { resting: e.resting || 0, moved: e.moved || 0, reread: e.reread || null };   /* reread: what the re-checks of +EV slips' legs took */ if (nvPx(league)) B.pxDone = { asked: e.quoted, novig: e.novig, times: e.times }; if (onKalshi) console.log('[kalshi] pass', JSON.stringify({ league, quoted: e.quoted, priced: e.priced, seconds: Math.round(e.seconds), waited_429: e.waited_429, limits: NV_KLIMIT })); }
  };
  nvJsonLines(proc.stdout, onEvent);
  // A pass's word that a book was priced off its top, not walked to $1,000, or not read (12-19: novig.py _served,
  // kalshi_api.tops_say, scan_polymarket.unread_say). They are on stderr, which the log showed only as the last line
  // of a pass that failed. Each distinct line once a pass, 8 at most, as "[fv-top] <board>: ...".
  const tops = new Set();
  proc.stderr.on('data', c => {
    err = (err + c).slice(-4000);
    for (const l of String(c).split('\n')) if (tops.size < 8 && /off the catalog's top|off the top of the book|could not be read \(/.test(l)) tops.add(l.trim().slice(0, 300));
  });
  const end = (why, stopped) => {
    if (!live) return;
    live = false;
    clearTimeout(timer);
    for (const l of tops) console.log(`[fv-top] ${league}: ${l}`);
    if (own) kSet(league, null); else { NV_RUN = null; NV_LAST_END = Date.now(); }
    nvFarEnd(B, ok);   // a whole Auto-scan pass counts only if it ran to its end
    if (onKalshi && !nvPoly(league) && stopped) NV_KQUEUE = [];   // Stop ends the boards still queued behind this one
    if (stopped && !ok) {
      // Stopped from the page: rows it priced are kept, and rows it didn't
      // reach stay at their earlier prices (each row carries its own age).
      B.stopped = Date.now();
    } else if (ok) {
      B.finished = Date.now();
      // A combo this pass didn't price is gone: its line moved or closed.
      // A pass of picked games says nothing about the other games' rows.
      // Nor does a pass of today's games about later days' rows.
      // (with a Kalshi group too: the board isn't emptied at the start, so this is where its old rows go)
      for (const [k, r] of [...B.rows]) {
        if (!B.seen.has(k) && !B.rest.has(k) && (!events.length || events.includes(r.event)) && (!before || !r.starts || r.starts < before) && (!full || !r.starts || r.starts < full)) { nvGone(key, r); B.rows.delete(k); }   // (full: the later games got one slip type only, so their other rows were not asked, not lost)
      }
    } else {
      B.error = (why || err.trim().split('\n').pop() || 'scan stopped early').slice(0, 500);
    }
    nvSaveBoards();
    // A ProphetX pass in the log, as a Kalshi pass is (Max, 12-6: "seems like prophetX isn't getting any plays", and
    // nothing in the log said whether its passes ran, priced, or were turned away): slips priced, how many +EV, the
    // commonest reasons a slip got no price, and the error a pass ended on.
    if (nvPx(league)) {
      const mine = [...B.rows.values()].filter(r => B.seen.has(r.key));
      console.log('[prophetx] pass', JSON.stringify({ league, auto: !!auto, total: B.total, priced: mine.length, plus: mine.filter(r => r.ev > 0).length,
        seconds: Math.round((Date.now() - B.started) / 1000), why: Object.entries(B.why || {}).sort((a, b) => b[1] - a[1]).slice(0, 4),
        // (12-17) slips asked, Novig's thread, and where the workers' time went (scan_prophetx.TIMES)
        ...(ok && B.pxDone ? B.pxDone : {}),
        ...(ok ? {} : stopped ? { stopped: true } : { error: B.error }) }));
      B.pxDone = null;
    }
    // A Novig pass in the log too (12-10): its slips, how long it took, and how long before its first slip was asked
    // (reading Novig's lines and building the slips: time the quote limit is not used).
    if (!onKalshi && !nvPx(league)) {
      const mine = [...B.rows.values()].filter(r => B.seen.has(r.key));
      console.log('[novig] pass', JSON.stringify({ league, auto: !!auto, total: B.total, priced: mine.length, plus: mine.filter(r => r.ev > 0).length,
        seconds: Math.round((Date.now() - B.started) / 1000), build_seconds: firstAt ? Math.round((firstAt - B.started) / 1000) : null, novig_cache: cache, ...(rested || {}),
        ...(B.window && events.length ? { window: new Date(B.window).toISOString(), games: events.length } : {}),
        ...(ok ? {} : stopped ? { stopped: true } : { error: B.error }) }));
    }
    if (onKalshi) nvKNext();
    setImmediate(nvResume);   // a pass Compare's Fetch stopped on this slot starts again
    // Auto-scan's next board at once (after the gap), not at the next 15-second tick.
    if (!own && nvAutoOn('novig')) setTimeout(nvCycleTick, NV_CYCLE_GAP_MS + 50).unref();
  };
  proc.on('error', e => end('scan could not start: ' + e.message));
  proc.on('close', () => end(''));
  // Frees the scanner at once, so another pass can start in the same request.
  // by / own: who pressed Fetch, and whether only they (or the owner) may stop it (a pass on a Kalshi group's key).
  // args: how it was started, for nvResume to start it again after Compare's Fetch has had the slot (who included).
  const run = { proc, key, auto: !!auto, by: by ? by.id : null, own: keyed || own, acct: acct ? acct.id : null,
                args: [league, wide, events, auto, before, full, who], stop: () => { end('', true); proc.kill(); } };
  if (own) kSet(league, run); else NV_RUN = run;
}

// A Kalshi tab's Fetch (Max, 11-27: it looks like we do 3s first, then other plays; do everything at
// the same time): one pass over every board of the group (scan_kalshi.py --league nbaall / nflall),
// asked player by player, so a player's slips on all its boards are priced seconds apart. Each event
// names its board and is filed under that board, which is read and bet on as before. It holds the one
// Kalshi slot; run.keys are the boards it is pricing.
// With a Kalshi group (Max, 12-4: "let's say we have 5 accounts. Make it so it divides up games ... Don't want to
// scan same thing from multiple accounts"), the tab's games are split between the pooled keys of its book (Kalshi's,
// or the members' Polymarket keys on a Polymarket tab): one pass a key, side by side, each with --shard i/n, and
// the scripts agree which games are whose (scan_kalshi.shard_take), so no slip is asked on two keys and a Fetch takes
// about 1/n of the time. The pass is one run on the slot: Stop ends every part, and the boards are done when every
// part is. who: { by: the member who pressed Fetch, accts: the keys (default: every pooled key with room left) }.
// A tab of one board (Kalshi CBB, Kalshi NHL, Polymarket CBB, ...; Max, 12-4: "we have 3-4 members now so can have more
// scans") is split between the keys the same way: its script's events then name no board, and are filed under that one.
const NV_REST_N = {};   // tab -> how many Auto-scan Kalshi passes it has started since the server did
function startKalshiGroup(name, wide, auto, who) {
  if (kRun(name)) return;
  const leagues = nvTabBoards(name), single = !NV_KGROUPS[name], keyOf = l => `${l}:${wide ? 1 : 0}`, poly = nvPoly(name), book = poly ? 'polymarket' : 'kalshi';
  const Bs = new Map(leagues.map(l => [l, nvBoard(keyOf(l))]));
  const by = (who && who.by) || null;
  // (Kalshi: every pooled key, those out of the week's new combos too: they ask the combos already made, at their own
  // RFQ cost, and the keys with combos left make the new ones: scan_kalshi.shard_take, 12-17)
  let accts = (who && who.accts) || (who && who.acct ? [who.acct] : null) || nvPassAccts(book, poly ? 1 : -Infinity);
  if (!accts.length) accts = [nvPassAcct(0, book) || KA.owner];   // every key at the week's limit: the one with the most left still asks (its combos already made cost nothing)
  const parts = [], unread = [];
  for (const acct of accts) { const env = nvAcctEnv(acct); if (env) parts.push({ acct, env, err: '', ok: false, closed: false }); else unread.push(acct.name); }
  if (!parts.length) { for (const B of Bs.values()) B.error = `${unread.join(', ')}'s key can't be read: they add it again on the Group page`; return; }
  const n = parts.length, token = n > 1 ? require('crypto').randomBytes(6).toString('hex') : null;
  // An Auto-scan Kalshi pass's number, the same for every key's part (scan_kalshi.queue, book_util.rested: an NBA slip
  // last priced at -5% EV or worse is asked one pass in three; Max, 12-16: "This seems like a lot of scans").
  const restN = auto && !poly ? (NV_REST_N[name] = (NV_REST_N[name] || 0) + 1) : 0;
  try {
    parts.forEach((P, i) => {
      const args = [NV_BOOKS[book].script].concat(['--json', '--league', name.slice(6)], n > 1 ? ['--shard', `${i + 1}/${n}`, '--shard-id', token] : []);
      // Auto-scan's Polymarket pass keeps the week's last new combos for Fetch PM (scan_polymarket.kept_back)
      // and every Polymarket scan pauses new combos once the week's are used (scan_polymarket.pause: NV_POLY_PASS)
      // Auto-scan's Kalshi pass makes no new combo past the week's 5,000 less NV_CYCLE_ROOM (scan_kalshi.new_allowed, 12-8):
      // the room is Fetch's, as the cycle's own hold keeps it (nvCycleHeld)
      const room = Object.assign(poly ? { NV_POLY_PASS: '1' } : {}, auto && poly ? { NV_POLY_ROOM: String(NV_CYCLE_ROOM.polymarket), NV_POLY_CAP: String(NV_COMBO_CAP.polymarket) } : {},
        auto && !poly ? { NV_KALSHI_ROOM: String(NV_CYCLE_ROOM.kalshi), NV_REST_N: String(restN) } : {});
      P.proc = nvPy(args, { stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, P.env, { NV_QUOTES: '1', NV_HOLD_FILE }, room) });
      delete P.env;
    });
  } catch (e) {
    for (const P of parts) if (P.proc) P.proc.kill();
    for (const B of Bs.values()) B.error = 'scan could not start: ' + e.message;
    return;
  }
  let live = true;
  const vias = parts.map(P => P.acct.id);
  for (const [l, B] of Bs) {
    Object.assign(B, { started: Date.now(), total: 0, done: 0, players: 0, seconds: 0, error: null, stopped: 0, seen: new Set(), events: [], before: 0, why: {},
                       pass: { by: by ? by.id : null, auto: !!auto, via: vias[0], vias } });
    nvPassClear(keyOf(l), B);
  }
  const killAll = () => { for (const P of parts) if (!P.closed) P.proc.kill(); };
  const timer = setTimeout(() => { if (live) killAll(); }, NV_SCAN_MAX_MS);
  const onEvent = (e, P) => {
    if (!live) return;
    if (e.type === 'quotes') { SCAN_DB.quotes(name.slice(6), e.rows); return; }
    // (a single board's pass: its events name no board; its one "done" and its "limits" are the pass's own)
    const B = Bs.get(e.board || (single && e.type !== 'done' && e.type !== 'limits' ? name : ''));
    // the board an event is for: a single board's events name none (Max, 12-4: Compare's Kalshi NHL rows never joined
    // the Novig row of the same slip, and so had no Bet button there: their book and signatures were worked out for
    // no board, as Novig's, and kept)
    const bd = e.board || (single ? name : '');
    if (!B) {
      if (e.type === 'limits') { P.limits = e; if (!poly) NV_KLIMIT = e; }   // (its own part's, for its log line)
      if (e.type === 'done' && single) { const B1 = Bs.get(name); B1.seconds = Math.max(B1.seconds || 0, e.seconds || 0); }
      if (e.type === 'done') { P.ok = true; console.log('[kalshi] pass', JSON.stringify({ league: name, ...(n > 1 ? { part: `${parts.indexOf(P) + 1}/${n}`, key: P.acct.name } : {}), games: e.games, quoted: e.quoted, priced: e.priced, seconds: Math.round(e.seconds), ask_seconds: e.ask_seconds, waited_429: e.waited_429, limits: P.limits || NV_KLIMIT })); }
      return;
    }
    if (e.type === 'start') { B.total += e.total || 0; B.players = (B.players || 0) + (e.players || 0); B.data = e.data; B.books = null; }   // (each part says its own share)
    else if (e.type === 'row') {
      // filed without its board: a board's own rows carry none (the page keys a row by it only on a tab of several boards)
      const row = Object.assign({}, e); delete row.board;
      if (KA.count()) row.via = P.acct.id;   // whose key priced it (a Kalshi group)
      B.done++; B.seen.add(row.key); nvRowPut(keyOf(bd), B, row); nvBookNote(bd, row); nvAlert(bd, wide, row);
    }
    else if (e.type === 'miss') { B.done++; nvMiss(keyOf(bd), B, e.key); const w = String(e.why || 'no reason given').slice(0, 120); B.why[w] = (B.why[w] || 0) + 1; }
    else if (e.type === 'builds') {   // the NBA scan: { build: [asked, built] } on each key's share, added up
      const c = B.builds && B.builds.at === B.started ? B.builds.counts : {};
      for (const [b, [k, n]] of Object.entries(e.counts || {})) { const o = c[b] || [0, 0]; c[b] = [o[0] + (k || 0), o[1] + (n || 0)]; }
      B.builds = { at: B.started, counts: c };
    }
    else if (e.type === 'done') { B.seconds = Math.max(B.seconds || 0, e.seconds || 0); }   // (the slowest part's)
  };
  const end = (why, stopped) => {
    if (!live) return;
    live = false;
    clearTimeout(timer);
    kSet(name, null);
    if (stopped && !poly) NV_KQUEUE = [];
    const okAll = parts.every(P => P.ok), okSome = parts.some(P => P.ok);
    const failed = parts.filter(P => !P.ok).map(P => (n > 1 ? `${P.acct.name}'s share: ` : '') + (why || P.err.trim().split('\n').pop() || 'scan stopped early')).join(' · ');
    // (12-12: two keys' shares of the NFL pass went unfinished for an hour and the log said nothing)
    if (failed) console.log(`[${book}] pass ${name} not finished${stopped ? ' (stopped)' : ''}: ${failed.slice(0, 400)}`);
    for (const [l, B] of Bs) {
      if (stopped && !okAll) B.stopped = Date.now();   // the rows it reached are kept
      else if (okAll) {
        B.finished = Date.now();
        // Every part ran to its end, so the pass asked the whole tab: a row it didn't price is gone (with a group the
        // board isn't emptied at the start; with none it was, and this finds nothing).
        for (const [k, r] of [...B.rows]) if (!B.seen.has(k)) { nvGone(keyOf(l), r); B.rows.delete(k); }
      }
      else if (okSome) { B.finished = Date.now(); B.error = ('part of the games were not priced: ' + failed).slice(0, 500); }
      else B.error = failed.slice(0, 500);
    }
    if (token && NV_SCAN_FILE) { const fsx = require('fs'), dir = path.dirname(NV_SCAN_FILE); for (let i = 1; i <= n; i++) fsx.unlink(path.join(dir, `shard_${token}_${i}.json`), () => {}); fsx.unlink(path.join(dir, `shard_${token}_slate.pkl`), () => {}); }
    nvSaveBoards();
    nvKNext();
    setImmediate(nvResume);
  };
  for (const P of parts) {
    nvJsonLines(P.proc.stdout, e => onEvent(e, P));
    P.proc.stderr.on('data', c => { P.err = (P.err + c).slice(-4000); });
    P.proc.on('error', e => { P.err = 'scan could not start: ' + e.message; P.closed = true; if (parts.every(x => x.closed)) end(''); });
    P.proc.on('close', () => { P.closed = true; if (parts.every(x => x.closed)) end(''); });
  }
  // group, wide, who: for nvResume to start it again after Compare's Fetch has had the slot (by whom it was started)
  kSet(name, { proc: parts[0].proc, procs: parts.map(P => P.proc), key: `${name}:${wide ? 1 : 0}`, keys: leagues.map(keyOf), auto: !!auto, by: by ? by.id : null, own: true,
               acct: vias[0], accts: vias, group: name, wide: !!wide, who: by ? { by } : null, stop: () => { end('', true); killAll(); } });
}

// Players who are out: ESPN's injury report for the NFL and the NBA, read
// again every ten minutes while the boards are being looked at or auto-scan
// is on. Novig keeps a ruled-out player's props open for hours (11-14: T.J.
// Hockenson, out since Friday afternoon, still headed the board that night),
// so his rows are left off the page. They
// stay in the saved board and come back if the report changes.
// Out = ESPN's Out, Injured Reserve, Suspension or Doubtful.
// The NHL too since 12-28 (the audit: a scratched skater's slips stayed up; Max: "Fix all"), off the same ESPN page for
// hockey. Its answer could not be read where this was written, so its shape is taken to be the other two's; one it
// can't read leaves the NHL's boards as they were before.
// at: the last try; good: when a list was last taken; err: what was wrong with the last read; short: reads in a row whose list had shrunk
const nvOutNew = () => ({ at: 0, good: 0, err: null, short: 0, names: new Map(), last: new Map(), maybe: new Map() });
const NV_OUT = { nfl: nvOutNew(), nba: nvOutNew(), nhl: nvOutNew() };
const NV_OUT_EVERY_MS = 10 * 60 * 1000;
const nvName = n => String(n || '').toLowerCase().normalize('NFD').replace(/[^a-z ]/g, '').replace(/ (jr|sr|ii|iii|iv|v)$/, '').replace(/\s+/g, ' ').trim();
let NV_OUT_BUSY = false;
// INJURY_REPORT=0: neither report is read (ESPN's here, the NBA's own below). For the checks, which must need no
// network: on 12-17 two of them failed because their made-up board's Jalen Johnson was really out that day.
const NV_OUT_READ = process.env.INJURY_REPORT !== '0';
// The lists are kept beside the boards and read back at start: until 12-28 a restart began with none, and every
// ruled-out player was back on the boards until ESPN was read (for good, with ESPN down). A list kept for over 12 hours
// is not used: it is from another day's games, and a player out last night may play tonight. The NBA's own report
// keeps its own six hours (nvNbaRefresh).
const NV_OUT_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'injuries.json') : null, NV_OUT_KEEP_MS = 12 * 3600000, NV_NBA_KEEP_MS = 6 * 3600000;
function nvOutSave() {
  if (!NV_OUT_FILE) return;
  const o = {};
  for (const [lg, O] of Object.entries(NV_OUT)) {
    o[lg] = { good: O.good, names: [...O.names], last: [...O.last], maybe: [...O.maybe] };
    if (O.league) o[lg].league = { out: [...O.league.out], maybe: [...O.league.maybe], stamp: O.league.stamp, slot: O.league.slot, at: O.leagueAt };
  }
  nvWriteWhole(NV_OUT_FILE, JSON.stringify(o));
}
if (NV_OUT_READ && NV_OUT_FILE) try {
  const o = JSON.parse(fs.readFileSync(NV_OUT_FILE, 'utf8')), now = Date.now();
  for (const [lg, O] of Object.entries(NV_OUT)) {
    const k = o[lg];
    if (!k) continue;
    if (now - k.good < NV_OUT_KEEP_MS) Object.assign(O, { good: k.good, names: new Map(k.names), last: new Map(k.last), maybe: new Map(k.maybe) });
    if (k.league && now - k.league.at < NV_NBA_KEEP_MS) { O.league = { out: new Map(k.league.out), maybe: new Map(k.league.maybe), stamp: k.league.stamp, slot: k.league.slot }; O.leagueAt = k.league.at; }
  }
} catch (_) { /* none kept yet */ }
// A list that falls under half of the last one is ESPN's trouble, not thirty players healed at once: the old one is
// kept (with any new name added) until three reads in a row, 20 minutes, say the same. Only where the last list was a real one.
const NV_OUT_REAL = 20, NV_OUT_SHORT_READS = 3;
async function nvOutRefresh() {
  if (NV_OUT_BUSY || !NV_OUT_READ) return;
  NV_OUT_BUSY = true;
  for (const [lg, sport] of [['nfl', 'football/nfl'], ['nba', 'basketball/nba'], ['nhl', 'hockey/nhl']]) {
    if (Date.now() - NV_OUT[lg].at < NV_OUT_EVERY_MS) continue;
    NV_OUT[lg].at = Date.now();   // a failed read waits its ten minutes too; the last good list stays
    try {
      const r = await fetch(`https://site.web.api.espn.com/apis/site/v2/sports/${sport}/injuries`, { signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error('ESPN answered ' + r.status);
      const names = new Map(), last = new Map(), maybe = new Map();
      // ESPN's NBA report has no Doubtful or Questionable status: both are
      // "Day-To-Day", and the word is in the note ("Tyson (ankle) has been
      // downgraded to doubtful for Monday's game", 11-16: he headed the board
      // at +22% an hour after that). So a Day-To-Day note about today's game
      // is read: doubtful or out hides the player.
      const today = new Intl.DateTimeFormat('en-US', { timeZone: NV_TZ, weekday: 'long' }).format(Date.now());
      const list = (await r.json() || {}).injuries;
      if (!Array.isArray(list)) throw new Error('its answer has no list of injuries');   // (an error sent as a 200: it had emptied the list)
      for (const t of list) {
        for (const i of t.injuries || []) {
          let status = i.status || '';
          const note = String(i.shortComment || '');
          if (/^day-to-day$/i.test(status)) {
            const day = (note.match(/\b(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)'s\b/) || [])[1];
            // Any other Day-To-Day player is a game-time decision and is
            // flagged, whatever day his note is about (11-17: Kuminga left
            // Monday's game hurt, the note only described Monday, and he
            // headed Tuesday's board unflagged).
            if (day === today && /\b(doubtful|ruled out|is out|out for|won't play|will not play|will miss|will sit)\b/i.test(note) && !/\bupgraded\b/i.test(note)) status = 'Doubtful';
            else status = 'Questionable';
          }
          if (/^questionable$/i.test(status)) { maybe.set(nvName((i.athlete || {}).displayName), note || 'Questionable'); continue; }
          if (!/^(out|injured reserve|suspension|doubtful)$/i.test(status)) continue;
          const a = i.athlete || {}, team = String((a.team || {}).abbreviation || '').toUpperCase();
          names.set(nvName(a.displayName), status);
          const l = nvName(a.lastName);   // "Stroud 21+ CMP": a leg on another player names him by last name
          if (l) last.set(l, (last.get(l) || []).concat(team));
        }
      }
      const O = NV_OUT[lg];
      if (O.names.size >= NV_OUT_REAL && names.size < O.names.size / 2 && ++O.short < NV_OUT_SHORT_READS) {
        for (const [n, v] of names) O.names.set(n, v);
        for (const [n, v] of last) O.last.set(n, [...new Set((O.last.get(n) || []).concat(v))]);
        throw new Error(`only ${names.size} players out where ${O.names.size} were: the last list is kept`);
      }
      Object.assign(O, { names, last, maybe, good: Date.now(), err: null, short: 0 });
      nvOutSave();
    } catch (e) { NV_OUT[lg].err = String(e.message).slice(0, 160); console.warn(`Novig scan: could not read ESPN's ${lg.toUpperCase()} injury report: ${e.message}`); }
  }
  NV_OUT_BUSY = false;
}
// Kept current by itself since 12-28: it was read only when a page or Auto-scan asked, and the Bet buttons look at it now.
setInterval(nvOutRefresh, 60000).unref();
setImmediate(nvOutRefresh);
// The NBA's own injury report (Max, 11-27: Dean Wade, downgraded to questionable at noon, headed the
// board at +31% ninety minutes later with no tag; ESPN's report and Rotowire's page still had no line
// on him). The league posts it as a PDF (ak-static.cms.nba.com/referee/injury/
// Injury-Report_2026-11-27_02_30PM.pdf, Eastern time), and it is where the news accounts read a
// downgrade from. Read beside ESPN's: Out or Doubtful hides a player, Questionable flags him.
// Its text has no spaces ("Wade,DeanQuestionable", "Philadelphia76ersBrown,JaylenOut"), so players
// are keyed by their names with the spaces out.
const NV_NBA_TEAMS = ['AtlantaHawks', 'BostonCeltics', 'BrooklynNets', 'CharlotteHornets', 'ChicagoBulls', 'ClevelandCavaliers', 'DallasMavericks', 'DenverNuggets',
  'DetroitPistons', 'GoldenStateWarriors', 'HoustonRockets', 'IndianaPacers', 'LAClippers', 'LosAngelesClippers', 'LosAngelesLakers', 'MemphisGrizzlies', 'MiamiHeat',
  'MilwaukeeBucks', 'MinnesotaTimberwolves', 'NewOrleansPelicans', 'NewYorkKnicks', 'OklahomaCityThunder', 'OrlandoMagic', 'Philadelphia76ers', 'PhoenixSuns',
  'PortlandTrailBlazers', 'SacramentoKings', 'SanAntonioSpurs', 'TorontoRaptors', 'UtahJazz', 'WashingtonWizards'];
const nvKeyX = n => nvName(n).replace(/ /g, '');
// { out: Map(key -> status), maybe: Map(key -> note), stamp } from the report's text
function nvNbaReportParse(text, stamp) {
  const out = new Map(), maybe = new Map();
  const teamRe = new RegExp('^.*?(?:' + NV_NBA_TEAMS.join('|') + ')');
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim().replace(teamRe, '');
    const m = line.match(/^([A-Za-z'.\- ]+?),([A-Za-z'.\- ]+?)(Out|Questionable|Doubtful|Probable|Available)(.*)$/);
    if (!m) continue;
    const key = nvKeyX(m[2] + ' ' + m[1].replace(/(Jr\.?|Sr\.?|III|II|IV)$/, ''));
    if (!key || out.has(key) || maybe.has(key)) continue;   // the first line on a player is his next game
    const why = m[4].replace(/^Injury\/Illness-/, '').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
    if (m[3] === 'Out' || m[3] === 'Doubtful') out.set(key, m[3]);
    else if (m[3] === 'Questionable') maybe.set(key, `Questionable${why ? ': ' + why : ''} (NBA injury report, ${stamp} ET)`);
  }
  return { out, maybe, stamp };
}
// The league posts one every fifteen minutes (Max, 12-2: Jalen Green went on the 2:30 report and
// the app, reading on the half hour inside ESPN's ten minutes, still had no line on him). So the
// report has a clock of its own: a minute past each quarter hour (:01, :16, :31, :46) the new one
// is asked for, and again every minute until it is posted. Only reports newer than the one held
// are asked for.
const NV_NBA_SLOT_MS = 15 * 60 * 1000;
async function nvNbaReport(newerThan) {
  // the newest report: this quarter hour's, or the ones before it, back three hours
  for (let back = 0; back < 12; back++) {
    const slot = Math.floor(Date.now() / NV_NBA_SLOT_MS) * NV_NBA_SLOT_MS - back * NV_NBA_SLOT_MS;
    if (slot <= (newerThan || 0)) return null;   // nothing newer than the one held
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: true }).formatToParts(new Date(slot)).map(x => [x.type, x.value]));
    const url = `https://ak-static.cms.nba.com/referee/injury/Injury-Report_${p.year}-${p.month}-${p.day}_${p.hour}_${p.minute}${p.dayPeriod.toUpperCase()}.pdf`;
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) continue;   // not posted yet (403 until it is)
    const data = await require('pdf-parse')(Buffer.from(await r.arrayBuffer()));
    const got = nvNbaReportParse(data.text, `${Number(p.hour)}:${p.minute} ${p.dayPeriod.toUpperCase()}`);
    if (got.out.size + got.maybe.size === 0) throw new Error('no player line read in ' + url);
    got.slot = slot;
    return got;
  }
  throw new Error('no report posted in the last three hours');
}
let NV_NBA_BUSY = false, NV_NBA_TRIED = 0, NV_NBA_WAIT_MS = 60000;
async function nvNbaRefresh() {
  const now = Date.now(), slot = Math.floor(now / NV_NBA_SLOT_MS) * NV_NBA_SLOT_MS, held = NV_OUT.nba.league;
  if (!NV_OUT_READ || NV_NBA_BUSY || now - NV_NBA_TRIED < NV_NBA_WAIT_MS) return;
  if (held && (held.slot >= slot || now - slot < 60000)) return;   // this quarter hour's is held, or it is not a minute old yet
  NV_NBA_BUSY = true; NV_NBA_TRIED = now; NV_NBA_WAIT_MS = 60000;
  try {
    const got = await nvNbaReport(held ? held.slot : 0);
    if (got) { NV_OUT.nba.league = got; NV_OUT.nba.leagueAt = Date.now(); nvOutSave(); }
  } catch (e) {
    console.warn(`Novig scan: could not read the NBA's injury report: ${e.message}`);
    if (!held) NV_NBA_WAIT_MS = NV_NBA_SLOT_MS;   // none in three hours (the off-season): asked again next quarter hour
  }
  // A report that can't be read again is yesterday's after six hours: its Outs were for a game that has been played.
  if (NV_OUT.nba.league && Date.now() - (NV_OUT.nba.leagueAt || 0) > NV_NBA_KEEP_MS) NV_OUT.nba.league = null;
  NV_NBA_BUSY = false;
}
setInterval(nvNbaRefresh, 15000).unref();
nvNbaRefresh();
// Is this row's player (either one of a two-player slip, or a quarterback a
// leg names) out?
// The NBA prop boards of Kalshi, Polymarket and ProphetX show no slip with a leg under 30% (Max, 11-18, Kalshi's; 12-8,
// every book's: "yes"). Their scanners' --leg-min stops asking them; this hides rows from older passes and rows a refresh
// moved under it. Read off NV_BOARD_DEFS: every NBA board of those books but the game-line ones (nbagame, nbaline),
// which this never covered. Novig's own NBA boards have no leg floor (rules.py), so none here. A whole board's rows,
// as on Kalshi's NBA scan (kalshinbaall). Not a slip of two game lines (kind "game") on a mixed board: the floor is
// for a player's prop, and an underdog's moneyline under 30% with the total is a play to see (Max, 12-8, on BKN
// moneyline · Under 224.5 at +12%: "Just don't want to miss plays like this"). kalshinbaall hid those until now.
const NV_LEG_FLOOR = new Set(Object.keys(NV_BOARD_DEFS).filter(k => NV_BOARD_DEFS[k].sport === 'nba' && NV_BOARD_DEFS[k].book !== 'novig' && !/nba(game|line)$/.test(k)));
const nvLong = (league, row) => NV_LEG_FLOOR.has(league) && row.kind !== 'game' && (row.legs || []).some(L => L.p < (L.stat === 'dd' ? 0.25 : 0.30) - 1e-9);   // a double-double leg has its own floor (scan_kalshi.py --dd-min)
// ... but one somebody has an open bet on stays (Max, 1-2, Fears' 20+ points · 4+ assists and 4+ rebounds, bet at +14% and
// +12%: the Bet read the legs again, 20+ points had gone from 30.0% to 29.98%, and both slips left the board at once, "not on
// the board now" in his card. "I bet them normal"). The lists read this one; alerts and Synth keep the floor as it is.
const nvLongHid = (league, row) => nvLong(league, row) && !nvBetHeld(row);
// A slip with a leg no book has read for NV_LEG_STALE_S (20 minutes) is not shown (Max, 12-10: "All FVs should be
// live form websocket"): Embiid U29.5 PRA sat on Compare at -107 and +36% for hours off a pass's read, Polymarket's
// 30+ having no No side and Novig's 29.5 book being wide, so the minute refresh found no tight book and wrote no read.
// Only a leg the refresh watches (a narrow board's, a sport it prices: nvPriceOnly's rule), and only while the refresh
// is running; its newest read from any board or the refresh counts (legFair's index). It comes back with a read.
function nvStaleLeg(league, row, wide) {
  if (wide || process.env.LEG_REFRESH === '0' || !row || !Array.isArray(row.legs)) return false;
  if (!NV_LEGLIVE.at || !(Date.now() / 1000 - NV_LEGLIVE.at <= LEG_LIVE_MAX_S)) return false;
  const sport = nvLegSport(league), now = Date.now() / 1000;
  if (!sport) return false;
  let idx = null;
  return row.legs.some((L, i) => {
    if (!L || L.from != null || L.src === 'held') return false;
    let k = null;
    try { k = LEG_FAIR.legKey(sport, L, row, i); } catch (_) { return false; }
    if (!k || !(k.includes('|o|') ? LEG_LIVE_LINES : LEG_LIVE_PROPS).includes(sport)) return false;
    // A line keyed by its exchange market (an NFL quarter, the first TD: no Novig outcome) is not hidden for want of a
    // read: on 12-12 every NFL 1Q slip went off the boards within 20 minutes of the refresh taking them on (Max: "All of
    // the 1st q"). It is priced live where a book is tight, and keeps its last read where none is, as before 12-12.
    if (/\|o\|[kp]:/.test(k)) return false;
    // The same for the other legs first priced live on 12-12 (Max: "Would hate to hide other really good plays"):
    // NHL game lines, a double-double, and a QB's leg on another player's slip (L.pl on an NFL row) were never hidden before.
    if ((sport === 'nhl' && k.includes('|o|')) || L.stat === 'dd' || (sport === 'nfl' && L.pl)) return false;
    if (!NV_LEGLIVE.watched || !NV_LEGLIVE.watched.has(k)) return false;
    idx = idx || nvLegIdx();
    const e = (idx.get(k) || {})[LEG_FAIR.keySide(k, L)];
    return now - Math.max(nvLegReadAt(L, row), e ? Number(e.read != null ? e.read : e.at) || 0 : 0) > NV_LEG_STALE_S;
  });
}
function nvOut(league, row) {
  if (nvStaleLeg(league, row)) return true;   // (not an injury: a leg with no read for 20 minutes, nvStaleLeg)
  return !!nvHurt(league, row);
}
// Who is out on this row and by which report ("Jayden Daniels is out (ESPN: Out)"), or null.
function nvHurt(league, row) {
  const O = NV_OUT[NV_PY_LEAGUE(league)], who = String(row.player || '').split(' + ');
  if (!O) return null;
  const own = O.league && who.find(n => O.league.out.has(nvKeyX(n)));   // the NBA's own report
  if (own) return `${own} is out (NBA injury report: ${O.league.out.get(nvKeyX(own))})`;
  if (!O.names.size) return null;
  const n = who.find(x => O.names.has(nvName(x)));
  if (n) return `${n} is out (ESPN: ${O.names.get(nvName(n))})`;
  const team = String(row.team || '').toUpperCase();
  const leg = (row.legs || []).find(L => {
    const teams = L.text && O.last.get(nvName(String(L.text).split(' ')[0]));
    return !!teams && teams.includes(team) && /^[A-Z][a-z'.-]+ \d/.test(L.text);
  });
  return leg ? `${String(leg.text).split(' ')[0]} is out (ESPN)` : null;
}

// A row whose player is questionable goes out with the report's note on it
// (gtd), for the page to flag: he may sit, and the price may know it.
function nvFlag(league, row) {
  const O = NV_OUT[NV_PY_LEAGUE(league)];
  if (!O || !(O.maybe.size || O.league)) return row;
  const note = String(row.player || '').split(' + ').map(n => (O.league && O.league.maybe.get(nvKeyX(n))) || O.maybe.get(nvName(n))).find(Boolean);
  return note ? Object.assign({}, row, { gtd: note }) : row;
}

// Discord alerts (novigAlerts.js): while Auto-scan is on, every row a pass or
// a refresh prices is offered to it, and it sends the ones worth a message. Nothing is priced
// there and nothing is ever bet: a row carries its own fair value, EV and stake.
// Wide-book passes are not offered here, nor is a board with a scanner of its own (NV_OWN_SCRIPT: nvAlert).
const NV_ALERTS = require('./novigAlerts.js').create({ dir: NV_SCAN_FILE ? path.dirname(NV_SCAN_FILE) : null });
// One button for the page and for Discord (Max, 11-20): alerts go out only
// while Auto-scan is on. With it off nothing is sent, a Fetch's or a
// refresh's rows included.
function nvAlert(league, wide, row) {
  const f = nvFreshRow(league, row);   // at its legs' newest reads, not the pass's start (12-22)
  nvFound(league, row, f && f.ev);   // a new play noted when it is priced (the Newest sort), on the stored row
  row = f;
  row = nvSeenCap(league, row);   // at a Bet's held price where that is lower (a slip a Bet was just refused on is not pushed at the scan's price)
  nvPhoneAlert(league, wide, row);   // phone alerts first: every book's board, whatever Auto-scan (pushAlerts.js)
  if (!nvAutoOn('novig') || wide || NV_OWN_SCRIPT[league]) return;
  try {
    NV_ALERTS.consider(league, nvFlag(league, row), { out: nvLong(league, row) || nvOut(league, row), game: nvGameName(league, row) });
  } catch (e) { console.warn('Novig alert: ' + e.message); }
}
// Phone alerts (pushAlerts.js; Max, 12-10: "The push notifications is what I want"; asked what should send one, he
// picked "New slip over my EV bar, any book"). Every row any book's board prices is offered; each phone that switched
// alerts on (the bell in the tab bar, public/utils/push.js) gets the new slips at its own Min EV, on the books and
// sports it picked, once each. Wide-book rows are not. Unlike Discord this is not tied to Auto-scan: a Fetch's rows
// count too. PUSH=0 turns it off.
const NV_PUSH = require('./pushAlerts.js').create({ dir: NV_SCAN_FILE ? path.dirname(NV_SCAN_FILE) : null });
function nvPhoneAlert(league, wide, row) {
  if (!NV_PUSH.on || wide || !row) return;
  try {
    NV_PUSH.consider(row, { book: nvBook4(league), sport: NV_PY_LEAGUE(league), wide, out: nvOut(league, row),
                            heading: NV_ALERTS.heading(row), game: nvGameName(league, row), bet: () => nvBetEnough(league, row),
                            board: league });
  } catch (e) { console.warn('Phone alert: ' + e.message); }
}
// Is this slip already bet, enough not to push it? (Max, 12-10: "If I have already bet it at QK, (or within like 90%,
// don't push it.") The owner's ledger: his open bets on the same slip, by its board and key or by its legs on any book
// (nvBetSig, as Pikkit's sync matches them), within 12 hours of its start. A flag ("I bet" with no dollars yet) is
// taken as bet. Else his dollars in against the slip's QK $ (row.qk x his unit, NV_OWNER_UNIT, at its price now): PUSH_BET_SHARE (0.9) or
// more of it is enough. Asked only for a slip that would otherwise be pushed; the index is built at most every 30 s.
const NV_PUSH_SHARE = Number.isFinite(parseFloat(process.env.PUSH_BET_SHARE)) ? parseFloat(process.env.PUSH_BET_SHARE) : 0.9;
let NV_PUSH_BETS = { at: 0, byKey: new Map(), bySig: new Map() };
const nvRowSig = row => (row && row.player && Array.isArray(row.legs) && row.legs.length
  ? nvBetSig({ player: row.player, legs: row.legs.map(L => ({ stat: L.stat, line: Number(L.line), side: nvLegSide(L), text: nvLegText(L) })) }) : '');
function nvPushBets() {
  const now = Date.now();
  if (now - NV_PUSH_BETS.at < 30000) return NV_PUSH_BETS;
  const byKey = new Map(), bySig = new Map(), add = (m, k, b) => { if (k) (m.get(k) || m.set(k, []).get(k)).push(b); };
  for (const b of Object.values(nvLbGet('owner').ledger || {})) {
    if (!b || b.res || !(b.at > now - 3 * 86400000)) continue;
    if (b.starts && b.starts < now - 6 * 3600000) continue;
    const e = { id: b.id, stake: Number(b.stake) || 0, flag: !!b.flag && !(Number(b.stake) > 0), starts: Number(b.starts) || 0 };
    if (!(e.stake > 0) && !e.flag) continue;
    add(byKey, b.key && b.board ? b.board + '|' + b.key : '', e);
    add(bySig, nvBetSig(b) || (b.row ? nvRowSig(Object.assign({}, b.row, { player: b.row.player || b.player })) : ''), e);
  }
  return (NV_PUSH_BETS = { at: now, byKey, bySig });
}
function nvBetEnough(league, row) {
  const I = nvPushBets(), starts = Number(row.starts) || 0, seen = new Map();
  for (const e of [...(I.byKey.get(league + '|' + row.key) || []), ...(I.bySig.get(nvRowSig(row)) || [])]) {
    if (starts && e.starts && Math.abs(e.starts - starts) > 12 * 3600000) continue;   // another day's game
    seen.set(e.id, e);
  }
  if (!seen.size) return false;
  if ([...seen.values()].some(e => e.flag)) return true;
  const inn = [...seen.values()].reduce((t, e) => t + e.stake, 0), qk = (Number(row.qk) || 0) * NV_OWNER_UNIT;
  return qk > 0 ? inn >= NV_PUSH_SHARE * qk : inn > 0;
}
{
  const p = NV_PUSH.status();
  console.log(p.on ? `Phone alerts: on, ${p.phones} phone(s); push keys ${p.keys === 'env' ? 'from VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY' : p.keys === 'new' ? 'made now and kept in the state directory' : 'kept in the state directory'}`
                   : 'Phone alerts: off' + (NV_PUSH.S.on ? ' (no web-push package)' : ' (PUSH=0)'));
}
// The bell's routes: the owner's only (Max, 12-10: "Hide this for everyone but owner"): the scanner passcode and the
// owner's Kalshi passcode; a group member's is refused (nvOwnerAuth). A phone is named by its push address (endpoint).
//   GET  /api/push/key                      { on, key } the public key a phone subscribes with
//   POST /api/push/me { endpoint }          this phone's settings, or { on: false }
//   POST /api/push/subscribe { sub, minEv, books, sports }   switch on, or change the bar
//   POST /api/push/unsubscribe { endpoint } switch off
//   POST /api/push/test { endpoint }        one notification now
const nvPushAuth = (req, res) => nvBetsAuth(req, res) && nvOwnerAuth(req, res);
app.get('/api/push/key', (req, res) => { if (nvPushAuth(req, res)) res.json({ on: NV_PUSH.on, key: NV_PUSH.publicKey(), books: NV_PUSH.BOOKS, sports: NV_PUSH.SPORTS, minEv: NV_PUSH.S.minEv }); });
app.post('/api/push/me', (req, res) => { if (nvPushAuth(req, res)) res.json(NV_PUSH.mine(String((req.body || {}).endpoint || '')) || { on: false }); });
app.post('/api/push/subscribe', (req, res) => {
  if (!nvPushAuth(req, res)) return;
  try { res.json(NV_PUSH.subscribe((req.body || {}).sub, req.body || {}, { name: KA.owner.name || 'owner' })); } catch (e) { res.status(400).json({ error: e.message }); }
});
app.post('/api/push/unsubscribe', (req, res) => { if (nvPushAuth(req, res)) res.json(NV_PUSH.unsubscribe(String((req.body || {}).endpoint || ''))); });
app.post('/api/push/test', async (req, res) => {
  if (!nvPushAuth(req, res)) return;
  try { res.json(await NV_PUSH.test(String((req.body || {}).endpoint || ''))); } catch (e) { res.status(400).json({ error: e.message }); }
});
// The game a row is on, for a message's first line ("LAL @ NOP"; novigAlerts.js gameName): from Novig's
// games as last read, else from the row itself (a Kalshi or Polymarket row's own game code). '' when neither says.
const nvGameName = (league, row) => NV_ALERTS.gameName(row, (NV_GAMES.get(NV_PY_LEAGUE(league)) || {}).games);
// The same for the Discord button, which can wait: when nothing at hand names the game (the server has
// just restarted and Novig's games have not been read since), they are read first, for eight seconds at most.
async function nvGameNameNow(league, row) {
  const had = nvGameName(league, row);
  if (had) return had;
  const games = await new Promise(done => {
    const t = setTimeout(() => done(null), 8000);
    nvGames(NV_PY_LEAGUE(league), g => { clearTimeout(t); done(g); });
  });
  return NV_ALERTS.gameName(row, games || []);
}
{
  const a = NV_ALERTS.status();
  if (a.enabled && a.auto) console.log(`Novig alerts: on${a.dry ? ' (dry run: nothing is posted)' : a.webhook ? '' : ' but DISCORD_WEBHOOK_URL is not set'}; boards ${a.sports.join(', ')}; sent only while Auto-scan is on`);
  else console.log(`Novig alerts: nothing is sent by itself (ALERTS_AUTO is not on); the page's Discord button posts${a.webhook ? '' : ' once DISCORD_WEBHOOK_URL is set'}`);
}
// POST /api/nba/novig-alert-test — one message marked TEST (the page's button
// for it was taken off 11-19; the route is kept for a check by hand), with the numbers of the best row on the alert boards
// when there is one. GET /api/nba/novig-alerts — the settings in force (never the webhook).
app.get('/api/nba/novig-alerts', (req, res) => { if (nvBetsAuth(req, res)) res.json(NV_ALERTS.status()); });
app.post('/api/nba/novig-alert-test', async (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  let best = null, board = null;
  for (const lg of NV_ALERTS.S.sports) {
    for (const r of ((NV_BOARDS.get(lg + ':0') || {}).rows || new Map()).values()) {
      if ((!r.starts || r.starts > Date.now()) && (!best || r.ev > best.ev)) { best = r; board = lg; }
    }
  }
  try {
    res.json(await NV_ALERTS.test(board, best, best ? await nvGameNameNow(board, best) : ''));
  } catch (e) { res.status(502).json({ error: e.message }); }
});

// Auto-scan: while switched on (the page's Auto-scan button), the server runs
// whole-board passes of NBA, NBA Team, NFL, CBB, CFB and soccer one after another, with or
// without the page open. Still one pass at a time: a pass asked for with
// Fetch runs first and the cycle carries on after it.
// It prices each board's next day of games only (Max, 11-16: today's games;
// 11-17: once today's are gone, the next ones, e.g. the NBA's tomorrow and
// the NFL's Thursday): the games starting before the midnight that follows
// the board's soonest open game, in the time zone of the page that switched
// it on (Eastern if the page sent none). Later games are priced with Fetch.
// Football runs through its main day (Max, 11-19: the NFL's full Sunday, not
// just the Thursday game, and CFB's Saturday): from the soonest open game to
// the end of that Sunday (NFL), when it is at most (CFB ran through Saturday until 12-7; now NV_CYCLE_OPEN)
// NV_CYCLE_REACH days on. A Monday night game is still priced alone.
// Soccer ran through the weekend the same way (Max, 11-19): to the end of
// Sunday, from Thursday on. Since 12-7 it looks 48 hours ahead instead
// (NV_CYCLE_AHEAD).
// Novig's CFB board was off from 11-27 (Max: turn off CFB until I tell you, they aren't very good) to 12-4 (Max: "Let's
// add cfb back too"): in Auto-scan (a sport of its own on Novig), the All tab and its tab again. Then on every book
// (12-4: "Add cfb everywhere and to compare tab"): Kalshi CFB in Auto-scan, Polymarket CFB and ProphetX CFB (NV_CYCLE_MARKETS).
// NHL (Max, 12-4: "Add auto scan"): its props and teammates board on Novig, and Kalshi NHL. NHL Lines stays Fetch only.
// NBA is one board since 12-4: Novig's NBA scan runs every build (nba_builds.py), NBA Team's and Steals + Blocks' among
// them, so NBA Team is no longer a turn of its own.
// Tennis (Max, 12-11: "Let's add a tennis scanner"): Novig's tennis board, a sport of its own on Novig only, last in the turn.
const NV_CYCLE_BOARDS = ['nba', 'nfl', 'cbb', 'cfb', 'soccer', 'nhl', 'tennis'];
// Auto-scan's sports (Max, 12-3: "turn on auto scan for everything ... whatever i turn on via the main tab. NBA vs
// NFL"): the chips beside the Auto-scan button pick them, and each picked sport's Novig boards, Kalshi tab and
// Polymarket tab are priced over and over. Kalshi and Polymarket are run only when the request that switched it
// on carried the Kalshi passcode, each on its own slot beside Novig's.
const NV_CYCLE_SPORTS = ['nba', 'nfl', 'cbb', 'cfb', 'nhl', 'soccer', 'tennis'];
const NV_CYCLE_SPORT = { nba: 'nba', nbateam: 'nba', nfl: 'nfl', cbb: 'cbb', cfb: 'cfb', nhl: 'nhl', soccer: 'soccer', tennis: 'tennis' };
// CFB on every book (Max, 12-4: "Add cfb everywhere and to compare tab"): Kalshi CFB, Fetch only until then, and the
// new Polymarket CFB and ProphetX CFB boards (the Novig CFB board's slips, on each book's college lines).
// Kalshi Soccer since 12-9 (Max: "Add Kalshi to auto scan"): Fetch only until then, though on Compare since 12-8.
const NV_CYCLE_MARKETS = { kalshi: { nba: 'kalshinbaall', nfl: 'kalshinflall', cbb: 'kalshicbb', cfb: 'kalshicfb', nhl: 'kalshinhl', soccer: 'kalshisoccer' },
                           polymarket: { nba: 'kalshipolynbaall', nfl: 'kalshipolynflall', cbb: 'kalshipolycbb', cfb: 'kalshipolycfb' },
                           prophetx: { nba: 'pxnba', nfl: 'pxnfl', cbb: 'pxcbb', cfb: 'pxcfb', nhl: 'pxnhl', soccer: 'pxsoccer' } };
// Auto-scan by book (Max, 12-4: "a scanner page where I turn what all 4 are scanning and if it's on auto"): each of the
// four books has its own switch and its own sports, set on the Scanner tab. The sports each can run.
const NV_AUTO_BOOKS = ['novig', 'kalshi', 'polymarket', 'prophetx'];
const NV_AUTO_SPORTS = { novig: NV_CYCLE_SPORTS, kalshi: ['nba', 'nfl', 'cbb', 'cfb', 'nhl', 'soccer'], polymarket: ['nba', 'nfl', 'cbb', 'cfb'], prophetx: ['nba', 'nfl', 'cbb', 'cfb', 'nhl', 'soccer'] };
// The weekly combo allowance of each (Kalshi 5,000, Polymarket US 3,000): Auto-scan starts no Kalshi pass once the
// last 7 days' new combos are within NV_CYCLE_ROOM of it, so Fetch keeps what is left.
// Polymarket (Max, 12-6: its own app's "Quote failed" on a new combo, "That's for sure it"; "Let's stick to 3,000"):
// 3,000 new combos a week, counted from Monday 00:00 UTC as Polymarket counts them (it was 7 days back here). Its
// Auto-scan passes are not stopped near it: they run with NV_POLY_ROOM and price only the slips whose combo they have
// had before, making no new one (scan_polymarket.kept_back), so the boards stay filled and the last 200 are kept for
// Fetch PM and Max's own bets in the app. Once Polymarket says the week's are used, every Polymarket scan pauses new
// combos until Monday (scan_polymarket.pause; nvPolyPaused shows it). POLY_COMBO_CAP sets another allowance.
const NV_COMBO_CAP = { kalshi: NV_BOOKS.kalshi.comboCap, polymarket: NV_BOOKS.polymarket.comboCap }, NV_CYCLE_ROOM = { kalshi: NV_BOOKS.kalshi.cycleRoom, polymarket: NV_BOOKS.polymarket.cycleRoom };
// Until when Polymarket's scans make no new combo (ms; scan_polymarket.pause after Polymarket said the week's are used),
// any key's, or 0.
function nvPolyPaused() {
  if (!NV_SCAN_FILE) return 0;
  const dir = path.dirname(NV_SCAN_FILE);
  let u = 0, names = [];
  try { names = fs.readdirSync(dir).filter(n => /^polymarket_paused(\.[a-z0-9]{6,24})?\.json$/.test(n)); } catch (_) {}
  for (const n of names) { try { u = Math.max(u, Number(JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')).until) * 1000 || 0); } catch (_) {} }
  return u > Date.now() ? u : 0;
}
// Monday 00:00 UTC of this week (ms): where Polymarket's week of new combos starts.
const nvPolyWeek = now => { const d = new Date(now || Date.now()); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - (d.getUTCDay() + 6) % 7); };
const nvCycleBoards = () => (nvAutoOn('novig') ? NV_CYCLE_BOARDS.filter(b => NV_AUTO.books.novig.sports.includes(NV_CYCLE_SPORT[b])) : []);
// The boards of a Kalshi or Polymarket tab (a group's boards, or the one board).
const nvTabBoards = name => NV_KGROUPS[name] || [name];
// New combos made on the account in the last 7 days, read from the scripts' ledgers (note_created in scan_kalshi.py)
// and, for Kalshi, the combos it keeps for reuse (kalshi_combos.json, ticker and when made), read at most every 30 s.
// byAcct: Kalshi's by the account whose key made them ('owner', or a member of the Kalshi group: kalshi_created.<id>.json,
// and the combo cache's third field), each against its own 5,000; kalshi is all of them.
let NV_CREATED = { at: 0, kalshi: null, polymarket: null, byAcct: {}, byPoly: {} };
function nvCreated() {
  const now = Date.now();
  if (now - NV_CREATED.at < 30000 || !NV_SCAN_FILE) return NV_CREATED;
  const fsx = require('fs'), dir = path.dirname(NV_SCAN_FILE), cut7 = now / 1000 - 7 * 86400;
  const read = f => { try { return JSON.parse(fsx.readFileSync(path.join(dir, f), 'utf8')) || {}; } catch (_) { return {}; } };
  const count = book => {
    const seen = new Set(), cut = book === 'polymarket' ? nvPolyWeek(now) / 1000 : cut7;
    for (const [t, at] of Object.entries(read(book + '_created.json'))) if (Number(at) > cut) seen.add(t);
    if (book === 'kalshi') for (const v of Object.values(read('kalshi_combos.json'))) if (Array.isArray(v) && Number(v[1]) > cut7) seen.add(v[0]);
    return seen.size;
  };
  const byAcct = require('./kalshiAccounts').createdByAccount(dir, now), byPoly = require('./kalshiAccounts').createdByAccount(dir, now, 'polymarket', nvPolyWeek(now) / 1000);
  // With no member: the one key's count, as before (its tickers across both files, once each).
  NV_CREATED = { at: now, kalshi: KA.count() ? Object.values(byAcct).reduce((s, n) => s + n, 0) : count('kalshi'), polymarket: KA.count() ? Object.values(byPoly).reduce((s, n) => s + n, 0) : count('polymarket'), byAcct, byPoly };
  return NV_CREATED;
}
const nvBook = name => (nvPoly(name) ? 'polymarket' : 'kalshi');
const NV_CYCLE_THROUGH = { nfl: 0 };   // board -> the weekday its window runs through (0 = Sunday)
// Boards Auto-scan prices whole, every open game however far off. CFB in bowl season (Max, 12-7: "Don't do just next
// game or whatever. It's bowl season. So open it all the away up"): bowls are spread over a month, not one Saturday. It
// ran through Saturday (NV_CYCLE_THROUGH 6) before.
const NV_CYCLE_OPEN = ['cfb'];
const NV_CYCLE_REACH_DAYS = {}, NV_CYCLE_REACH = 4;
// Boards whose Auto-scan window is a fixed look-ahead, not a day (Max, 12-7: "for soccer, turn on a 48 hour look
// ahead"): every match starting in the next 48 hours. When the soonest open match is further off than that (a quiet
// midweek), the 48 hours run from its start, so the board is never left with nothing, as the day windows do.
// Tennis: the next 24 hours (matches run round the clock and round the world; a day in Eastern time cuts Asia's off).
const NV_CYCLE_AHEAD = { soccer: 48 * 3600e3, kalshisoccer: 48 * 3600e3, tennis: 24 * 3600e3 };
// Boards priced in full only from the day before a game (Max, 11-20: Novig's
// NFL limits are too small earlier): a game starting after tomorrow's
// midnight gets its QB 2+ passing TDs + teammate TD slip and nothing else.
// A Fetch prices everything, unless Novig's Auto-scan runs the board (nvFetchWindow, 12-15).
const NV_CYCLE_DAY_BEFORE = ['nfl'];
// Pause between two Auto-scan passes. It was a minute; Novig's quote limit (one a second an IP, novig.gate) is what
// sets a pass's pace, and a minute between passes was a minute of that limit unused, five or six a round of the boards
// (Max, 12-10: "Novig seems to be going slow"). NV_CYCLE_GAP_S changes it.
const NV_CYCLE_GAP_MS = Math.max(0, Number(process.env.NV_CYCLE_GAP_S ?? 5)) * 1000 || 0;
// Novig's near and whole passes (nvCycleTick): games starting in the next NV_NEAR_H hours (8) each round; the whole
// window every NV_FAR_MIN minutes (90).
const NV_NEAR_MS = Math.max(1, Number(process.env.NV_NEAR_H) || 8) * 3600e3;
const NV_FAR_MS = Math.max(1, Number(process.env.NV_FAR_MIN) || 90) * 60e3;
// Today's games are in every pass, however far past the 8 hours they start (Max, 12-15: "For Novig, if auto run is
// on, keep it running. Don't do the 8 hour scan thing for games today."): the near cut is the later of now + NV_NEAR_H
// and Auto-scan's midnight (nvDayEnd), so a board with a game today never rests and its later games are not left to
// the 90-minute whole pass. Tomorrow's games and later keep the 8-hour rule. NV_NEAR_TODAY=0 turns this off.
const NV_NEAR_TODAY = process.env.NV_NEAR_TODAY !== '0';
const NV_CYCLE_REST_MS = 10 * 60 * 1000;       // a board is not asked again sooner than this after its last pass began or ended
// It runs until it is switched off: no time limit and no hours it rests (Max, 11-14).
let NV_CYCLE_ASK = false;   // true while the tick is reading a board's games
// { since, wide, tz, gen, books: { novig|kalshi|polymarket|prophetx: { on, sports } } }. A book keeps its sports while
// it is off. since: when the first book went on (0 while all are off). gen: counts changes, for a tick that waited.
const nvAutoBlank = () => ({ since: 0, wide: false, tz: NV_TZ, gen: 0, v: 3,   // v: the saved file's version (2: Kalshi has soccer; 3: Novig has tennis)
  books: Object.fromEntries(NV_AUTO_BOOKS.map(b => [b, { on: false, sports: NV_AUTO_SPORTS[b].slice() }])) });
let NV_AUTO = null;   // set below, from disk
const nvAutoOn = book => !!(NV_AUTO && NV_AUTO.books[book] && NV_AUTO.books[book].on && NV_AUTO.books[book].sports.length);
const nvAnyAuto = () => NV_AUTO_BOOKS.some(nvAutoOn);
const NV_TZ = 'America/New_York';
const nvTz = tz => { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return String(tz); } catch (_) { return NV_TZ; } };
// The next midnight in that time zone, in ms (an hour out on the two nights the clocks change).
function nvDayEnd(tz, now) {
  const p = {};
  for (const x of new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(now)) p[x.type] = Number(x.value);
  return Math.floor(now / 1000) * 1000 + (86400 - (p.hour * 3600 + p.minute * 60 + p.second)) * 1000;
}
// Where a board's auto-scan pass ends: the midnight after its soonest game's
// day, or after its main day (NV_CYCLE_THROUGH) when that is near enough.
function nvCycleEnd(league, tz, t) {
  if (NV_CYCLE_AHEAD[league]) return t + NV_CYCLE_AHEAD[league];   // t: now, or the soonest match when that is later
  const end = nvDayEnd(tz, t), through = NV_CYCLE_THROUGH[league];
  if (through === undefined) return end;
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }).format(t));
  const on = (through - day + 7) % 7;
  return on <= (NV_CYCLE_REACH_DAYS[league] || NV_CYCLE_REACH) ? end + on * 86400000 : end;
}
// Kept on disk beside the boards, so a redeploy or restart doesn't switch
// auto-scan off (where that directory is a volume; elsewhere it is lost with
// the disk, as the boards are).
const NV_CYCLE_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'novig_cycle.json') : null;
function nvSaveCycle() {
  NV_AUTO.gen++;
  if (!nvAnyAuto()) NV_AUTO.since = 0; else if (!NV_AUTO.since) NV_AUTO.since = Date.now();
  if (NV_CYCLE_FILE) nvWriteWhole(NV_CYCLE_FILE, JSON.stringify(NV_AUTO));   // whole or not at all: cut short by a redeploy, Auto-scan came back off
}
NV_AUTO = nvAutoBlank();
try {
  const c = JSON.parse(require('fs').readFileSync(NV_CYCLE_FILE, 'utf8')) || {};
  const pick = (book, list) => (Array.isArray(list) ? NV_AUTO_SPORTS[book].filter(x => list.includes(x)) : NV_AUTO_SPORTS[book].slice());
  Object.assign(NV_AUTO, { since: Number(c.since) || 0, wide: !!c.wide, tz: nvTz(c.tz || NV_TZ) });
  if (c.books) {
    for (const b of NV_AUTO_BOOKS) if (c.books[b]) NV_AUTO.books[b] = { on: !!c.books[b].on, sports: pick(b, c.books[b].sports) };
    // a file saved before Kalshi had soccer (no v): soccer is picked for it, once; unticked after that, it stays off
    if (!(Number(c.v) >= 2) && !NV_AUTO.books.kalshi.sports.includes('soccer')) NV_AUTO.books.kalshi.sports.push('soccer');
    // ... and before Novig had tennis (v under 3): tennis is picked for Novig, once, the same way
    if (!(Number(c.v) >= 3) && !NV_AUTO.books.novig.sports.includes('tennis')) NV_AUTO.books.novig.sports.push('tennis');
  } else if (Number(c.since) > 0) {
    // the file from before the books had their own switches: Novig on, Kalshi and Polymarket with it if they were
    for (const b of ['novig', 'kalshi', 'polymarket']) NV_AUTO.books[b] = { on: b === 'novig' || !!c.markets, sports: pick(b, c.sports) };
  }
  if (nvAnyAuto()) console.log('Novig auto-scan: still on from before the restart (' + NV_AUTO_BOOKS.filter(nvAutoOn).join(', ') + ')');
} catch (_) { /* it was off */ }
// The Auto-scan button is the only thing that starts passes by itself (Max,
// 11-20). The alert job used to keep its boards priced with Auto-scan off
// (11-19): the page showed boards scanning with the button off, and those
// passes asked Novig for the slips Max was about to build in the app. Alerts
// go out only while Auto-scan is on (nvAlert).
// A pass Compare's Fetch stopped, to start again once Compare's pass on that book is done (Max, 12-4: "if I hit fetch
// nba, I want all 4 to stop what they are doing and do nba, then go back to what they were doing"). By book, the most
// recently stopped first: { group, wide, auto } (a Kalshi or Polymarket tab) or { args } (startNovigScan's), with key.
const NV_RESUME = { novig: [], kalshi: [], polymarket: [], prophetx: [] };
// The book whose slot a board's pass runs on, and that slot's run.
const nvSlotRun = book => (book === 'novig' ? NV_RUN : book === 'kalshi' ? NV_KRUN : book === 'polymarket' ? NV_PRUN : NV_XRUN);
// What Auto-scan runs of that book: Novig's boards, or the others' tabs.
const nvAutoRuns = book => (book === 'novig' ? nvCycleBoards() : nvCycleTabs(book));
function nvStash(book, R) {
  if (!R) return;
  const e = R.group ? { group: R.group, wide: R.wide, auto: R.auto, key: R.key, who: R.who || null } : R.args ? { args: R.args, auto: R.auto, key: R.key } : null;
  if (!e) return;
  NV_RESUME[book] = [e].concat(NV_RESUME[book].filter(x => x.key !== e.key));
}
// Starts the passes waiting to be resumed, on each book whose slot is free. One that Auto-scan began is dropped if
// Auto-scan no longer runs that board.
function nvResume() {
  for (const book of NV_AUTO_BOOKS) {
    while (NV_RESUME[book].length && !nvSlotRun(book)) {
      const e = NV_RESUME[book].shift();
      if (e.auto && !nvAutoRuns(book).includes(e.key.split(':')[0])) continue;
      if (e.group) startKalshiGroup(e.group, e.wide, e.auto, e.who);   // (who: whose Fetch it was, in a Kalshi group)
      else startNovigScan(...e.args);
      const R = nvSlotRun(book);
      if (R) R.resumed = true;
    }
  }
}
// After a change of what Auto-scan runs: a pass it began on a board it no longer runs is stopped, and not resumed.
function nvAutoPrune() {
  for (const book of NV_AUTO_BOOKS) {
    const R = nvSlotRun(book), runs = nvAutoRuns(book);
    if (R && R.auto && !runs.includes(R.key.split(':')[0])) R.stop();
    NV_RESUME[book] = NV_RESUME[book].filter(e => !e.auto || runs.includes(e.key.split(':')[0]));
  }
}
// When a board's last Auto-scan turn began or ended (ms): its pass started, finished or stopped, or it was found with no games.
const nvCycleLast = B => Math.max(B.started || 0, B.finished || 0, B.stopped || 0, B.idle || 0);
// What a Novig board's Auto-scan turn does (nvCycleTick): { whole: true, before: end } prices its whole window (end:
// the window's end, 0 for none), { before: near } only the games starting before now + nearMs, { rest: true } nothing
// (no game that near, and its whole pass not due). farAt: when its last whole pass began; games: Novig's open games
// ({ starts } in ms), null when they could not be read (then the whole window, as before). Checked by
// scripts/novig_near_check.js.
// A Novig board's pass has ended (ok: ran to its end): a whole pass (B.farTry, its start) now counts as the board's
// last whole pass. Stopped, killed or failed, it doesn't, and the board's next Auto-scan turn prices the whole window.
function nvFarEnd(B, ok) {
  if (B.farTry && ok) B.farAt = B.farTry;
  B.farTry = 0;
}
function nvNearPlan(farAt, games, end, now, nearMs, farMs, today) {
  const near = Math.max(now + nearMs, Number(today) || 0);   // today: Auto-scan's midnight (NV_NEAR_TODAY), else 0
  if (!games || now - (Number(farAt) || 0) >= farMs || (end && end <= near)) return { whole: true, before: end };
  if (!games.some(g => g.starts < near)) return { rest: true };
  return { before: near };
}
// Sunday mornings: the NFL's kickoff windows (Max, 12-13: "Just on Sunday mornings, change the scans to focus on the 3
// game windows. To many scans this morning."). That morning Novig's NFL pass was 5,311 slips, every Sunday game at
// once (the 8-hour near cut takes in the 1 PM and 4 PM games by 10 AM), about 90 minutes at Novig's one quote a second,
// and the other boards waited behind it. From midnight to NV_SUNDAY_END_H (13: 1 PM, the first kickoff) in Auto-scan's
// time zone, a Novig NFL pass prices one window: the early games, the late afternoon's, or the night game. The earliest
// comes round every other pass (1 PM, 4 PM, 1 PM, night, ...), and the NFL board goes ahead of the other boards
// whenever its ten minutes' rest is over, so a smaller pass on each window in turn takes the slot. After the morning
// it is as before (the near and whole passes). NV_SUNDAY_NFL=0 turns it off. Fetch is not changed: it prices the
// whole board, or the game picked. Checked by scripts/sunday_windows_check.js.
const NV_SUNDAY_NFL = process.env.NV_SUNDAY_NFL !== '0';
const NV_SUNDAY_END_H = Math.min(24, Math.max(0, Number(process.env.NV_SUNDAY_END_H ?? 13) || 0));
const NV_WINDOW_GAP_MS = 90 * 60e3;   // kickoffs closer than this are one window (4:05 and 4:25 PM)
function nvSundayMorning(tz, now) {
  const p = {};
  for (const x of new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hourCycle: 'h23', hour: 'numeric' }).formatToParts(now)) p[x.type] = x.value;
  return p.weekday === 'Sun' && Number(p.hour) < NV_SUNDAY_END_H;
}
// The day's kickoff windows: the games ({ id, starts }) not yet started and starting before end, in groups of kickoffs
// less than NV_WINDOW_GAP_MS apart, soonest first.
function nvKickWindows(games, now, end) {
  const out = [];
  for (const g of (games || []).filter(g => g.starts > now && g.starts < end).sort((a, b) => a.starts - b.starts)) {
    const w = out[out.length - 1];
    if (w && g.starts - w.last < NV_WINDOW_GAP_MS) { w.ids.push(g.id); w.last = g.starts; } else out.push({ starts: g.starts, last: g.starts, ids: [g.id] });
  }
  return out;
}
// Which window a pass takes (turn: the board's count of Sunday passes): the earliest every other turn, the later ones
// in order between (three windows: 0, 1, 0, 2).
function nvWindowTurn(n, turn) {
  if (n <= 1) return 0;
  const seq = [];
  for (let k = 1; k < n; k++) seq.push(0, k);
  return seq[((turn % seq.length) + seq.length) % seq.length];
}
// A Novig board's Auto-scan window: the games starting before this (ms; 0: every listed game). games: Novig's open
// games ({ starts }), null when not read.
function nvCycleWindow(league, tz, games, now) {
  const first = games ? games.find(g => g.starts > now) || games[0] : null;
  return NV_CYCLE_OPEN.includes(league) ? 0 : nvCycleEnd(league, tz, Math.max(now, first ? first.starts : 0));
}
// A Fetch on a Novig board while Novig's Auto-scan runs that board prices Auto-scan's window, not every listed game
// (Max, 12-15, picked "Fetch prices today only": a Fetch on CBB at 1:10 PM ET priced every listed CBB game, 3,952
// slips, about 70 minutes at Novig's one quote a second, and Auto-scan waited behind it: NBA went 83 minutes
// unpriced). cb(before, full) as startNovigScan takes them; (0, 0), the whole board as before, with Auto-scan off for
// it, a game picked, or Novig's games not read. Checked by scripts/novig_near_check.js.
function nvFetchWindow(league, events, cb) {
  if (events.length || !nvCycleBoards().includes(league)) return cb(0, 0);
  const tz = NV_AUTO.tz;
  nvGames(NV_PY_LEAGUE(league), games => {
    if (!games || !games.length) return cb(0, 0);
    const now = Date.now();
    cb(nvCycleWindow(league, tz, games, now), NV_CYCLE_DAY_BEFORE.includes(league) ? nvDayEnd(tz, now) + 86400000 : 0);
  });
}
function nvCycleTick(first) {
  nvResume();
  if (!nvAnyAuto()) return;
  const C = NV_AUTO, gen = C.gen;
  const boards = nvCycleBoards();
  nvOutRefresh();   // the injury report, kept current while auto-scan runs
  nvCycleMarkets();
  if (!boards.length) return;
  const now = Date.now();
  if (NV_RUN || NV_CYCLE_ASK || NV_RESUME.novig.length || (!first && now - NV_LAST_END < NV_CYCLE_GAP_MS)) return;
  // The board that has gone longest without a pass goes first (Max, 12-3: "Cbb skipped?"). It used to be the next in
  // a fixed order (NBA, NBA Team, NFL, CBB, soccer), which a restart put back at NBA: on a day of deploys every few minutes the cycle priced
  // NBA, NBA Team and NFL over and over and CBB (7 h) and soccer (4 h) never came up.
  const due = boards.map(league => ({ league, B: nvBoard(`${league}:${C.wide ? 1 : 0}`) }))
    .map(x => Object.assign(x, { last: nvCycleLast(x.B) })).filter(x => now - x.last >= NV_CYCLE_REST_MS)
    .sort((a, b) => a.last - b.last);
  if (!due.length) return;
  // Sunday mornings the NFL board goes first once it has rested (nvSundayMorning, above).
  const sun = NV_SUNDAY_NFL && nvSundayMorning(C.tz, now);
  if (sun) due.sort((a, b) => (b.league === 'nfl') - (a.league === 'nfl'));
  const { league, B } = due[0];
  NV_CYCLE_ASK = true;
  nvGames(NV_PY_LEAGUE(league), games => {
    NV_CYCLE_ASK = false;
    if (C.gen !== gen || NV_RUN || NV_RESUME.novig.length) return;
    // No open game at all: the board rests like one just priced. Novig not
    // read: today's games, as before.
    if (games && !games.length) { B.idle = Date.now(); B.rest = false; return; }
    const now2 = Date.now(), end = nvCycleWindow(league, C.tz, games, now2);
    // Sunday morning: one NFL kickoff window a pass (nvKickWindows, nvWindowTurn). B.sunTurn counts them.
    if (league === 'nfl' && sun && games && nvSundayMorning(C.tz, now2)) {
      const wins = nvKickWindows(games, now2, nvDayEnd(C.tz, now2));
      if (wins.length) {
        const w = wins[nvWindowTurn(wins.length, B.sunTurn || 0)];
        B.sunTurn = (B.sunTurn || 0) + 1;
        B.farTry = 0;   // not a whole pass
        B.window = w.starts;
        startNovigScan(league, C.wide, w.ids, true, 0, 0);
        return;
      }
    }
    B.window = 0;
    // Sooner games more often (Max, 12-10, picked "Scan sooner games more often": tonight's games get rounds more
    // often, later games such as soccer 48 hours out less often). A pass prices only the games starting in the next
    // NV_NEAR_H hours; the whole window as before once every NV_FAR_MIN minutes (B.farAt: when the last whole pass
    // began). A board with nothing that near and its whole pass not due rests (B.idle), so the quotes go to the
    // boards that have. Rows past the near cut are left as they are by a near pass (startNovigScan's `before`).
    // Today's games are near whatever their hour (NV_NEAR_TODAY, Max 12-15).
    const plan = nvNearPlan(B.farAt, games, end, now2, NV_NEAR_MS, NV_FAR_MS, NV_NEAR_TODAY ? nvDayEnd(C.tz, now2) : 0);
    if (plan.rest) { B.idle = now2; B.rest = true; return; }
    // A whole pass counts (B.farAt) only once it has run to its end (nvFarEnd). It used to count at its start, so one
    // stopped part-way (Stop, a change of Auto-scan's sports, a redeploy) left the slips it hadn't reached at their
    // last whole pass's prices for 90 more minutes: near passes don't reach a game 8+ hours out (Max, 12-12, Curry's
    // 7 PM slips "6h ago" while NBA said "3m ago": the 13:06 UTC whole pass was stopped at 638 of 1,243 slips).
    B.farTry = plan.whole ? now2 : 0;
    startNovigScan(league, C.wide, [], true, plan.before, NV_CYCLE_DAY_BEFORE.includes(league) ? nvDayEnd(C.tz, now2) + 86400000 : 0);
  });
}
setInterval(nvCycleTick, 15000).unref();
// When a Kalshi or Polymarket tab is next due under Auto-scan (ms from now; 0: now or running), its last pass's
// end, and why it is held (the week's combos).
function nvTabDue(name, wide) {
  let last = 0, ended = 0;
  for (const l of nvTabBoards(name)) { const B = NV_BOARDS.get(`${l}:${wide ? 1 : 0}`) || {}; last = Math.max(last, B.started || 0, B.finished || 0, B.stopped || 0); ended = Math.max(ended, B.finished || 0, B.stopped || 0); }
  return { last: ended, due: last + nvTabRest(name) - Date.now() };
}
// How long a tab rests between Auto-scan passes. Kalshi's, when Auto-scan would split it between two or more pooled keys:
// three minutes (Max, 12-4: "is there a reason to ever stop scanning?"). A repeat pass reuses the combos already made
// (0-6 new a pass in the logs), and its asks are spread over the keys. Everything else, and Kalshi on one key: ten.
const NV_CYCLE_REST_POOLED_MS = 3 * 60 * 1000;
const nvTabRest = name => (nvKalshi(name) && !nvPoly(name) && KA.count() && nvPassAccts('kalshi', NV_CYCLE_ROOM.kalshi).length >= 2 ? NV_CYCLE_REST_POOLED_MS : NV_CYCLE_REST_MS);
// A Kalshi or Polymarket tab's header line: the account's new combos this week against its allowance, when the tab
// was last priced, and when Auto-scan prices it next (auto: null when Auto-scan doesn't run it).
// With a Kalshi group (acct: the caller): the pool's keys together (created / cap across keys), the caller's own
// key's week (mine), and whose key the next pass runs on (next).
function nvTabState(name, wide, acct) {
  const book = nvBook(name), d = nvTabDue(name, wide), on = nvCycleTabs(book).includes(name) && NV_AUTO.wide === !!wide;
  const t = { book, created: nvCreated()[book], cap: NV_COMBO_CAP[book], last: d.last,
              auto: on ? { in: kRun(name) ? 0 : Math.max(0, d.due), held: nvCycleHeld(book) } : null };
  if (KA.enabled) t.group = true;   // the page's Group link (the owner's invites, before anyone has joined)
  if (KA.count() && NV_COMBO_CAP[book]) {
    const cap = NV_COMBO_CAP[book], by = book === 'polymarket' ? nvCreated().byPoly : nvCreated().byAcct;
    const pool = KA.pool(book === 'polymarket' ? nvPolyKeyed() : nvOwnerPooled(), book), next = nvPassAccts(book, 1);
    Object.assign(t, { created: pool.reduce((s, a) => s + (by[a.id] || 0), 0), cap: cap * pool.length, keys: pool.length,
                       mine: acct && pool.some(a => a.id === acct.id) ? { created: by[acct.id] || 0, cap } : null,
                       split: next.map(a => a.name) });   // the keys the next pass is split between
  }
  return t;
}
// Auto-scan holds a book's passes near the week's limit: with a Kalshi group, until a pooled key has NV_CYCLE_ROOM left.
const nvCycleHeld = book => {
  if (!NV_COMBO_CAP[book] || book === 'polymarket') return false;   // (Polymarket's passes hold back new combos themselves)
  if (KA.count()) return !nvPassAccts(book, NV_CYCLE_ROOM[book]).length;
  const n = nvCreated()[book]; return n != null && n >= NV_COMBO_CAP[book] - NV_CYCLE_ROOM[book];
};
// The tabs Auto-scan runs on Kalshi, Polymarket and ProphetX, in the order of the book's sports.
const nvCycleTabs = book => (book !== 'novig' && nvAutoOn(book) ? NV_AUTO.books[book].sports.map(sp => NV_CYCLE_MARKETS[book][sp]).filter(Boolean) : []);
// Kalshi and Polymarket under Auto-scan: on each slot, when nothing runs there, the tab of the picked sports that has
// rested longest past its ten minutes. Its pass is the one Fetch starts (the whole tab), marked auto so switching
// Auto-scan off stops it.
function nvCycleMarkets() {
  const C = NV_AUTO;
  for (const book of ['kalshi', 'polymarket', 'prophetx']) {
    const tabs = nvCycleTabs(book);
    if (!tabs.length || kRun(tabs[0]) || nvCycleHeld(book) || NV_RESUME[book].length) continue;
    if (book === 'kalshi' && NV_KQUEUE.length) continue;
    const pick = tabs.map(t => ({ t, d: nvTabDue(t, C.wide).due })).filter(x => x.d <= 0).sort((a, b) => a.d - b.d)[0];
    if (!pick) continue;
    // on the pooled key with the most of its week left (a Kalshi group), the owner's otherwise
    // (a Kalshi group: split between every pooled key with Auto-scan's room left; one of them for a single board)
    // (Kalshi: every pooled key, as a Fetch; the pass waits above, nvCycleHeld, until one key has Auto-scan's room)
    let accts = book === 'prophetx' ? [] : nvPassAccts(book, book === 'kalshi' ? -Infinity : NV_CYCLE_ROOM[book]);
    if (book === 'polymarket' && !accts.length) accts = nvPassAccts(book, -Infinity);   // every key near its week: they still price the combos they have
    const who = book === 'prophetx' ? null : { accts, acct: accts[0], by: null };   // (ProphetX asks with no key)
    if (NV_KGROUPS[pick.t] || nvKalshi(pick.t)) startKalshiGroup(pick.t, C.wide, true, who);   // (a single Kalshi or Polymarket board is split between the keys too)
    else startNovigScan(pick.t, C.wide, [], true, 0, 0, who);
  }
}
// next: the board the cycle will price next and how long until then (ms; 0
// while a pass runs). Between rounds every board can be inside its ten
// minutes' rest, and the page said "next: NBA" with nothing to show it was waiting.
function nvCycleState() {
  if (!nvAnyAuto()) return { on: false, boards: NV_CYCLE_BOARDS, sports: NV_CYCLE_SPORTS, all: NV_CYCLE_SPORTS };
  const now = Date.now(), CB = nvCycleBoards(), A = NV_AUTO;
  // the tick takes the board that has waited longest, which is also the one due soonest
  let next = CB[0], wait = Infinity, oldest = Infinity;
  for (const league of CB) {
    const last = nvCycleLast(NV_BOARDS.get(`${league}:${A.wide ? 1 : 0}`) || {});
    if (last < oldest) { oldest = last; next = league; }
  }
  // Sunday mornings the NFL board is next whenever it has rested (nvCycleTick)
  if (NV_SUNDAY_NFL && CB.includes('nfl') && nvSundayMorning(A.tz, now) && now - nvCycleLast(NV_BOARDS.get(`nfl:${A.wide ? 1 : 0}`) || {}) >= NV_CYCLE_REST_MS) { next = 'nfl'; oldest = 0; }
  if (CB.length) wait = Math.max(oldest + NV_CYCLE_REST_MS, NV_LAST_END + NV_CYCLE_GAP_MS) - now;
  // sports: Novig's while it runs (the chips beside a scanner tab's Auto-scan button), else every sport a book runs
  const sports = nvAutoOn('novig') ? A.books.novig.sports : NV_CYCLE_SPORTS.filter(sp => NV_AUTO_BOOKS.some(b => nvAutoOn(b) && A.books[b].sports.includes(sp)));
  return { on: true, wide: A.wide, tz: A.tz, boards: CB, next, wait: NV_RUN ? 0 : Math.max(0, wait), since: A.since,
           sports, all: NV_CYCLE_SPORTS, markets: nvAutoOn('kalshi') || nvAutoOn('polymarket'),
           tabs: nvCycleTabs('kalshi').concat(nvCycleTabs('polymarket'), nvCycleTabs('prophetx')) };
}

// GET /api/nba/novig-scan?league=nba|nbateam|nfl|nhl|nhllines|soccer|cfb|cbb[&wide=1][&now=1][&stop=1][&events=id,id] — that
// board's last pass (or the one running), and what else is running.
// stop=1 ends the pass that is running, whichever board it is on; with now=1
// this board's pass then starts in its place.
// Private: the scanner answers only to the passcode in NOVIG_SCAN_KEY (sent
// as X-Scan-Key; the page asks for it once and keeps it on that device).
// With no NOVIG_SCAN_KEY set, the scanner is off for everyone.
const NV_SCAN_KEY = (process.env.NOVIG_SCAN_KEY || '').trim();
// The Kalshi boards' own passcode: KALSHI_TAB_KEY on the server. It stands in front of the Bet
// button, so there is no built-in one (it was 'yyy' until 11-23, readable in this file): with
// none set, one under 8 characters, or the scanner's own, the Kalshi boards are off for everyone.
const NV_KALSHI_KEY = (process.env.KALSHI_TAB_KEY || '').trim();
const NV_KALSHI_ON = NV_KALSHI_KEY.length >= 8 && NV_KALSHI_KEY !== NV_SCAN_KEY;
if (!NV_KALSHI_ON) console.log('[kalshi] boards off: ' + (NV_KALSHI_KEY ? 'KALSHI_TAB_KEY must be 8 characters or more and not the scanner\'s passcode' : 'no KALSHI_TAB_KEY set'));
// The Kalshi group (Max, 12-4: "a group of us are all using the tool. We must share scans"; docs/kalshi_group_plan.md).
// Each member has a Kalshi passcode of their own and their own Kalshi key (kalshiAccounts.js): a Kalshi pass runs on
// the pooled key with the most of its week left, and a bet, the positions and the API tier use the
// caller's own key. KALSHI_TAB_KEY is the owner, with the server's own key. With no member, nothing changes.
// KALSHI_VAULT_KEY (16+ characters) encrypts the members' keys; without it there is no group.
const KA = require('./kalshiAccounts').create({ dir: NV_SCAN_FILE ? path.dirname(NV_SCAN_FILE) : null, vaultKey: process.env.KALSHI_VAULT_KEY,
  ownerPass: NV_KALSHI_KEY, scanPass: NV_SCAN_KEY, ownerName: (process.env.KALSHI_OWNER_NAME || 'Owner').trim(), ownerKeyId: process.env.KALSHI_KEY_ID || '',
  ownerPolyKeyId: process.env.POLYMARKET_KEY_ID || '', ownerPolyKeyed: !!(process.env.POLYMARKET_KEY_ID && process.env.POLYMARKET_SECRET_KEY),
  // The owner's second Kalshi account (Max, 12-6: "a button that says Wife at the top ... Just Kalshi. I don't want to
  // ever scan with it"): only /api/nba/kalshi-bet uses its key, when the owner's press names it (X-Kalshi-As).
  alt: { keyId: process.env.KALSHI_WIFE_KEY_ID, pem: process.env.KALSHI_WIFE_PRIVATE_KEY, name: process.env.KALSHI_WIFE_NAME },
  // KALSHI_POOL_UNTIL (a time, e.g. 2026-12-20T06:00:00Z): until then the owner's key and the second account's are in
  // the Kalshi scans' pool (Max, 12-19: "let's turn my [key] and my p2 scanners on for today").
  poolUntil: Date.parse(process.env.KALSHI_POOL_UNTIL || '') || 0 });
if (KA.alt) console.log('[kalshi] second account for the Bet button: ' + KA.alt.name);
if (KA.poolDay()) console.log('[kalshi] group: the owner\'s key' + (KA.alt ? ' and ' + KA.alt.name + '\'s' : '') + ' in the scans\' pool until ' + new Date(KA.poolUntil).toISOString() + ' (KALSHI_POOL_UNTIL)');
// Dollars a unit: the owner's OWNER_UNIT, every Kalshi group member's $250. The owner's was $500 from 12-17 (Max:
// "Change my units to $500. Just mine") and is $250 again from 12-18 (Max: "Change my [unit] back to $250"); setting
// OWNER_UNIT moves his alone. A row's qk is in units; each page multiplies it by its
// viewer's unit (/api/kalshi/group/me says which: utils/fmt.js unitNow, unitAsk). Rows' own wager and the NHL line
// caps stay at $250 a unit on the server; the pages scale a line cap by their unit over $250.
const NV_UNIT = 250, NV_OWNER_UNIT = parseFloat(process.env.OWNER_UNIT) > 0 ? parseFloat(process.env.OWNER_UNIT) : 250;
const nvUnitOf = acct => (acct && acct.owner ? NV_OWNER_UNIT : NV_UNIT);
console.log(`[kalshi] group: ${KA.enabled ? 'on' : 'off, ' + KA.vaultWhy}; ${KA.count()} member(s)`);
const nvOwnerKeyed = () => nvBookKeyed('kalshi');   // (KALSHI_KEY_ID and KALSHI_PRIVATE_KEY: NV_BOOKS)
// Is the owner's Kalshi key one the scans run on? Not once the owner has taken it out of the pool on the Group page
// (Max, 12-6: "Turn my scans off too. Just use the ones that have been added"; "For Kalshi"): the passes and the
// price asks then run on the members' pooled keys. It stays in while no member's key is in the pool, so the boards
// are never left with no key at all. Polymarket's pool is not changed by it.
const nvOwnerPooled = () => nvOwnerKeyed() && (KA.ownerPool() || !KA.pool(false, 'kalshi').length);
// A child process asking Kalshi as this account: its environment (the owner's is the server's own), or null when a
// member's key can't be read.
const nvAcctEnv = (acct, extra) => { const e = KA.env(acct || KA.owner); return e ? Object.assign(e, extra || {}) : null; };
// The key a Kalshi pass runs on: the pool's with the most of its week left (room: what it must have left, for
// Auto-scan). The owner's when there is no member.
const nvPassAcct = (room, book) => (!KA.count() ? KA.owner : book === 'polymarket'
  ? KA.pick(nvCreated().byPoly, NV_COMBO_CAP.polymarket, nvPolyKeyed(), room || 0, 'polymarket')
  : KA.pick(nvCreated().byAcct, NV_COMBO_CAP.kalshi, nvOwnerPooled(), room || 0));
// The keys a price-only ask runs on (a row's ↻, Fetch all 4 books, rescans, the Pikkit button's ↻; Max, 12-4: "why
// can't fetch all 4 books use everyone's keys?"): nothing is bought, so any key gives the same price. Kalshi's from
// the pooled key with the most of its week left, Polymarket's from the pooled Polymarket key with the most left (a
// combo any key made is never made again). acct: the caller, when the pool has none. With no member: the owner's.
// { env, k, p } (k, p: the accounts asked; p null when no key of the group has Polymarket), or null (no key reads).
// via: the account whose key priced the row last (row.via). While it is still in the pool a ↻ of a Kalshi row asks
// on it again (Max, 12-12: "A rescan should use whatever key was used last time so we don't go through them").
function nvPriceEnv(acct, via) {
  if (!KA.count()) return { env: nvAcctEnv(KA.owner), k: KA.owner, p: nvPolyKeyed() ? KA.owner : null };
  const same = via ? nvPassAccts('kalshi', -Infinity).find(a => a.id === via) : null;
  const k = same || nvPassAcct(0, 'kalshi') || acct || KA.owner, p = nvPassAcct(0, 'polymarket') || (KA.hasPoly(acct) ? acct : null);
  const env = nvAcctEnv(k);
  if (!env) return null;
  const pe = p ? nvAcctEnv(p) : null;
  if (pe && pe.POLYMARKET_KEY_ID) Object.assign(env, { POLYMARKET_KEY_ID: pe.POLYMARKET_KEY_ID, POLYMARKET_SECRET_KEY: pe.POLYMARKET_SECRET_KEY });
  else { delete env.POLYMARKET_KEY_ID; delete env.POLYMARKET_SECRET_KEY; }
  return { env, k, p: pe ? p : null };
}
// Every pooled key of a book with at least `room` of its week left, the most left first: the keys a group tab's pass
// is split between. The owner's alone when there is no member.
const nvPassAccts = (book, room) => (!KA.count() ? [KA.owner] : book === 'polymarket'
  ? KA.pickAll(nvCreated().byPoly, NV_COMBO_CAP.polymarket, nvPolyKeyed(), room || 0, 'polymarket')
  : KA.pickAll(nvCreated().byAcct, NV_COMBO_CAP.kalshi, nvOwnerPooled(), room || 0));
// May this caller stop this pass? Anyone, as before, when there is no member; else the one who started it, or the owner.
const nvMayStop = (R, acct) => !KA.count() || !R || !R.own || (!!acct && (acct.owner || (!!R.by && R.by === acct.id)));
// Wrong passcodes are counted per caller address and per passcode: after 5 in 15 minutes that
// address is refused for 15 minutes, right passcode or not (429). A request with no passcode
// on it is not a guess. The 0.8 s wait on a wrong answer stays.
const NV_GUESS = new Map(), NV_GUESS_MAX = 5, NV_GUESS_MS = 15 * 60 * 1000;   // 'scan:ip' -> { n, since, until }
const nvSame = (a, b) => { const h = x => require('crypto').createHash('sha256').update(String(x)).digest(); return require('crypto').timingSafeEqual(h(a), h(b)); };
// { ok: true } or { ok: false, code, body, slow } for the scanner's passcode ('scan') or the Kalshi one ('kalshi').
function nvCheck(req, kind, quiet, header) {   // quiet: a wrong passcode is refused but not counted (a request that had no need of it)
  const want = kind === 'kalshi' ? NV_KALSHI_KEY : NV_SCAN_KEY, got = String(req.get(header || (kind === 'kalshi' ? 'X-Kalshi-Key' : 'X-Scan-Key')) || '');
  const no = kind === 'kalshi' ? { code: 423, body: { error: 'locked' } } : { code: 403, body: { error: 'wrong passcode' } };
  if (kind === 'kalshi' && !NV_KALSHI_ON) return { ok: false, code: 423, body: { error: 'the Kalshi boards are off on the server (no KALSHI_TAB_KEY set)', off: true } };
  const k = kind + ':' + (req.ip || ''), now = Date.now(), g = NV_GUESS.get(k);
  if (g && g.until > now) return { ok: false, code: 429, body: { error: 'too many wrong passcodes: try again in ' + Math.ceil((g.until - now) / 60000) + ' min', kind, wait: g.until - now } };
  if (!got) return Object.assign({ ok: false }, no);
  if (nvSame(got, want)) { NV_GUESS.delete(k); return { ok: true, acct: kind === 'kalshi' ? KA.owner : null }; }
  if (kind === 'kalshi') { const m = KA.identify(got); if (m) { NV_GUESS.delete(k); return { ok: true, acct: m }; } }   // a member of the group
  if (quiet) return Object.assign({ ok: false }, no);
  const n = g && now - g.since < NV_GUESS_MS ? g : { n: 0, since: now, until: 0 };
  if (++n.n >= NV_GUESS_MAX) { n.until = now + NV_GUESS_MS; n.n = 0; n.since = now; console.log('[passcode] ' + kind + ': ' + NV_GUESS_MAX + ' wrong from ' + req.ip + ', refused for 15 min'); }
  if (NV_GUESS.size > 5000) for (const [x, v] of NV_GUESS) if (v.until < now && now - v.since > NV_GUESS_MS) NV_GUESS.delete(x);
  NV_GUESS.set(k, n);
  return Object.assign({ ok: false, slow: true }, no);
}
const nvDeny = (res, c) => { const go = () => res.status(c.code).json(c.body); if (c.slow) setTimeout(go, 800); else go(); return false; };
// The caller's account ({ id, name, owner }) behind the Kalshi passcode, or false (refused).
const nvKalshiAuth = (req, res) => { const c = nvCheck(req, 'kalshi'); return c.ok ? c.acct : nvDeny(res, c); };
// The same, for what only the owner's account does (bet history, Pikkit, Polymarket bets): a member is refused.
const nvOwnerAuth = (req, res) => {
  const a = nvKalshiAuth(req, res);
  if (!a || a.owner) return a;
  res.status(403).json({ error: 'Only the owner can use this: it runs on the owner\'s own account.', owner: false });
  return false;
};
// What a board's answer says for the Kalshi group (only with a member; nothing otherwise, so the page is as before):
//   me    the caller ({ id, name, owner })
//   pass  the tab's last pass: when it started, who pressed Fetch (by, byName; none for Auto-scan) and whose key it ran on
//   run   the pass running on this tab's slot: who started it, and whether the caller may stop it
//   stopRefused / ownerOnly  a Stop or a Fetch this request asked for and didn't get, and why
function nvGroupBits(keys, R, acct, stopRefused, ownerOnly) {
  if (!KA.count() || !acct) return {};
  let P = null;
  for (const k of keys) { const B = NV_BOARDS.get(k); if (B && B.started && (!P || B.started > P.started)) P = { started: B.started, p: B.pass || {} }; }
  const out = { me: { id: acct.id, name: acct.owner ? KA.owner.name : acct.name, owner: !!acct.owner } };
  if (P) out.pass = { started: P.started, by: P.p.by || null, byName: KA.nameOf(P.p.by) || null, auto: !!P.p.auto, via: P.p.via || null,
                      viaName: (P.p.vias || (P.p.via ? [P.p.via] : [])).map(KA.nameOf).filter(Boolean).join(', ') || null };
  if (R && keys.some(k => R.key === k || (R.keys || []).includes(k))) out.run = { by: R.by || null, byName: KA.nameOf(R.by) || (R.auto ? 'Auto-scan' : null), auto: !!R.auto, canStop: nvMayStop(R, acct) };
  else if (R) out.run = { other: true, byName: KA.nameOf(R.by) || (R.auto ? 'Auto-scan' : null), canStop: nvMayStop(R, acct) };
  if (stopRefused) out.stopRefused = stopRefused;
  if (ownerOnly) out.ownerOnly = ownerOnly;
  return out;
}
// A row's names, small letters, for the All tab's name filter (q): its player or game, label, team, the legs' words, the
// game's name, and each team code's names in full and city (utils/teamnames.js). More than the page's slipFind reads,
// never less, so the page's own filter finds nothing the server left out.
const NV_TEAMS = require('./public/utils/teamnames.js');
const NV_CODE_NAMES = (() => { const m = new Map();
  for (const lg of Object.keys(NV_TEAMS)) { if (typeof NV_TEAMS[lg] !== 'object' || lg === 'TEAM_CITY') continue;
    for (const [codes, name] of Object.entries(NV_TEAMS[lg])) for (const c of codes.split(' ')) {
      const city = (NV_TEAMS.TEAM_CITY || {})[String(name).split(' ')[0]] || '';
      m.set(c, (m.get(c) || '') + ' ' + name + ' ' + city); } }
  return m; })();
function nvNameHit(league, r, q) {
  let hay = r._names;
  if (hay == null) {
    const legs = Array.isArray(r.legs) ? r.legs.map(L => [L && L.text, L && L.name, L && L.player, L && L.team].join(' ')).join(' ') : '';
    const base = [r.player, r.label, r.team, r.game, legs, Array.isArray(r.teams) ? r.teams.join(' ') : '', Object.values(r.team_names || {}).join(' '),
      (() => { try { return nvGameName(league, r); } catch (_) { return ''; } })()].join(' ');
    const codes = new Set(base.match(/\b[A-Z]{2,4}\b/g) || []);
    hay = (base + ' ' + [...codes].map(c => NV_CODE_NAMES.get(c) || '').join(' ')).toLowerCase();
    try { Object.defineProperty(r, '_names', { value: hay, enumerable: false, writable: true, configurable: true }); } catch (_) {}
  }
  return q.split(/\s+/).filter(Boolean).every(w => hay.includes(w));
}
// A search shows the whole game (Max, 12-12: "Always show game", "I like the whole game"): the rows on the same game as
// any row the name finds. The same rule as the pages' utils/slipview.js slipTeams / gameSlips: a row's teams are its game's
// ("LAL @ BOS", "PSG v Paris FC", row.teams, the game nvServeGame names), else its player's team; one game where they share
// a team and start within 6 hours. list: [{ league, r }]; the answer, a Set of r.
const NV_GAME_SPLIT = / @ | v | vs\.? /;
function nvSlipTeams(league, r) {
  const out = new Set(), add = t => { t = String(t == null ? '' : t).trim(); if (t) out.add(t.toUpperCase()); };
  const g = [r.game, r.player, nvServeGame(league, r)].map(x => String(x || '')).find(x => NV_GAME_SPLIT.test(x));
  if (g) g.split(NV_GAME_SPLIT).forEach(add);
  if (Array.isArray(r.teams)) r.teams.forEach(add);
  if (!out.size) add(r.team);
  return out;
}
function nvGameRows(list, q) {
  const at = new Map(), T = new Map(), teams = o => { if (!T.has(o.r)) T.set(o.r, nvSlipTeams(o.league, o.r)); return T.get(o.r); };
  const note = o => { for (const t of teams(o)) (at.get(t) || at.set(t, []).get(t)).push(o.r.starts || 0); };
  const near = (t, s) => (at.get(t) || []).some(x => !x || !s || Math.abs(x - s) < 6 * 3600e3);
  const inGame = o => { for (const t of teams(o)) if (near(t, o.r.starts || 0)) return true; return false; };
  const hits = list.filter(o => nvNameHit(o.league, o.r, q));
  hits.forEach(note);
  for (const o of list) if (teams(o).size > 1 && inGame(o)) note(o);
  const out = new Set(list.filter(inGame).map(o => o.r));
  for (const o of hits) out.add(o.r);
  return out;
}
// A long list is worked out in pieces of 25 ms, everything else the server does getting its turn in between (1-1: with a
// board open through a big pass, each of its reads held the server 1 to 2 seconds, every 4 seconds, "[lag]" in the log;
// taps, the feeds and the bets going in all waited). const w = pause(); if (w) await w;
const NV_PIECE_MS = 25;
function nvPieces() {
  let t = performance.now();
  return () => (performance.now() - t < NV_PIECE_MS ? null : new Promise(go => setImmediate(() => { t = performance.now(); go(); })));
}
app.get('/api/nba/novig-scan', (req, res, next) => { nvScanRead(req, res).catch(next); });
async function nvScanRead(req, res) {
  res.set('Cache-Control', 'no-store');
  if (!NV_SCAN_KEY) return res.status(503).json({ error: 'scanner off' });
  const sc = nvCheck(req, 'scan');
  if (!sc.ok) return nvDeny(res, sc);
  const wide = req.query.wide === '1';
  const league = NV_LEAGUES.includes(req.query.league) ? req.query.league : 'nba';
  const now = Date.now();
  // The Kalshi board asks with the owner's own Kalshi key, so it has a second
  // passcode (X-Kalshi-Key). Without it the board can't be read or started,
  // its rows stay off the All tab, and a pass on it shows as no board's.
  // On a plain Novig board the Kalshi passcode opens nothing, so a wrong one there is not counted as a guess:
  // a device holding an old Kalshi passcode was locked out by its own polls. Everywhere it does open
  // something (a Kalshi, ProphetX or group board, the All tab) a wrong one counts, as before.
  // combo: a book's own All tab (Kalshi's, Polymarket's, ProphetX's: NV_BOOK_ALLS), behind the Kalshi passcode as its boards are.
  const combo = Object.prototype.hasOwnProperty.call(NV_BOOK_ALLS, req.query.league) ? NV_BOOK_ALLS[req.query.league] : null;
  const kNeeded = nvKalshi(league) || nvKGated(league) || req.query.league === 'all' || !!combo || Object.prototype.hasOwnProperty.call(NV_KGROUPS, req.query.league);
  const kc = nvCheck(req, 'kalshi', !kNeeded), kalshiOk = kc.ok, acct = kc.ok ? kc.acct : null;
  if (nvKalshi(league) && !kalshiOk) return nvDeny(res, kc);
  // The other books' prices on a row (row.books) are behind the Kalshi passcode, as their boards are. The Novig
  // page holds it without opening those boards and sends it as X-Kalshi-Peek, for the prices alone: the All tab
  // there keeps to the Novig boards. A wrong one is counted as any wrong Kalshi passcode is, and the answer says
  // so (peek: false) for the page to stop sending it.
  const peek = !kalshiOk && req.get('X-Kalshi-Peek') ? nvCheck(req, 'kalshi', false, 'X-Kalshi-Peek').ok : null;
  const booksAll = kalshiOk || peek === true;
  // ProphetX's boards are behind the Kalshi passcode too.
  if (nvKGated(league) && !kalshiOk) return nvDeny(res, kc);
  // A Kalshi board looks at the Kalshi slot, a Polymarket board at Polymarket's, ProphetX NBA at its own, every other board at Novig's.
  // league=kalshinbaall or kalshinflall: the Kalshi NBA or NFL tab, its boards as one list with one Fetch.
  const group = Object.prototype.hasOwnProperty.call(NV_KGROUPS, req.query.league) ? NV_KGROUPS[req.query.league] : null;
  if ((group || combo) && !kalshiOk) return nvDeny(res, kc);
  let RUN = group ? kRun(req.query.league) : nvOwnSlot(league) && req.query.league !== 'all' ? kRun(league) : NV_RUN;
  const busyName = () => (RUN ? RUN.key.split(':')[0] : null);
  // One pass at a time (Novig's limit is per IP), and only when asked.
  // With a Kalshi group, only the member who started a pass, or the owner, stops it (kshock, 12-4: someone else's
  // Fetch shouldn't pull the list out from under you); anyone else's Stop is not done, and the answer says whose it is.
  let stopRefused = null;
  if (req.query.stop === '1' && RUN && !nvMayStop(RUN, acct)) { stopRefused = KA.nameOf(RUN.by) || 'Auto-scan'; req.query.now = '0'; }
  else if (req.query.stop === '1' && RUN) { RUN.stop(); RUN = null; }   // (null: "Stop X and fetch" starts its pass in this same request)
  // A Polymarket pass runs on the group's Polymarket keys: a member Fetches there once they have added one of their own.
  let ownerOnly = null;
  if (req.query.now === '1' && nvPoly(req.query.league) && acct && !acct.owner && !KA.hasPoly(acct)) { ownerOnly = 'Polymarket scans run on the group\'s Polymarket keys: add your own Polymarket key on the Group page to Fetch here.'; req.query.now = '0'; }
  nvOutRefresh();
  // league=all[&min=EV%]: the page's All tab. Every board's rows at that EV
  // or better whose game hasn't started, each tagged with its board, and
  // where each board's last pass stands. Never starts a pass.
  // A book's own All tab (combo: league=kalshiall, kalshipolyall or pxall) is the same over that book's boards alone.
  if (req.query.league === 'all' || group || combo) {
    // A Kalshi NBA or NFL tab does start passes: all its boards, queued. It waits for a pass on
    // another Kalshi board unless that one was stopped just above.
    // Every board in it is emptied at the press, not when its turn comes (Max, 11-27: old ones
    // don't go away when you hit Fetch): the list holds only what this Fetch has priced.
    if (group && req.query.now === '1' && !kRun(req.query.league)) {
      for (const league of group) { const B = nvBoard(`${league}:${wide ? 1 : 0}`); nvPassClear(`${league}:${wide ? 1 : 0}`, B); }
      nvSaveBoards();
      startKalshiGroup(req.query.league, wide, false, { by: acct && KA.count() ? acct : null });   // one pass over all of them, player by player (it was one board after another)
    }
    const floor = Number.isFinite(parseFloat(req.query.min)) ? parseFloat(req.query.min) / 100 : 0;
    // q: the page's name filter (Max, 12-12: "Search should always show that game/player, even if less than max EV"):
    // a row under the floor is sent too where its names hold every word of q (nvNameHit). The page filters again by its
    // own rule (utils/fmt.js slipHit); this only keeps the answer small. Every row of that game is sent too (nvGameRows;
    // 12-12: "Always show game").
    const q = String(req.query.q || '').trim().toLowerCase().slice(0, 80);
    const boards = [], rows = [], pause = nvPieces();
    let out = 0;
    // A slip with an open bet on it is sent under the floor too: the page lists it under its card's plays (Max, 12-15, the
    // All tab's Wembanyama card with $500 in and neither slip he bet on it: "Again. Not showing plays under player").
    const bets = nvBetRowKeys();
    // q: the whole game of every row the name finds (nvGameRows), worked out over every board's rows first
    let game = null;
    if (q) {
      const list = [];
      for (const league of group || combo || NV_ALL_BOARDS) {
        if (nvKalshi(league) && !kalshiOk) continue;
        for (const { r } of nvViewRows(league, wide)) if (!(r.starts && r.starts <= now) && !nvLongHid(league, r) && !nvOut(league, r)) list.push({ league, r });
      }
      game = nvGameRows(list, q);
    }
    for (const league of group || combo || NV_ALL_BOARDS) {
      if (nvKalshi(league) && !kalshiOk) continue;
      const k = `${league}:${wide ? 1 : 0}`, B = NV_BOARDS.get(k) || {};
      let priced = 0;
      for (const v of nvViewRows(league, wide)) {   // (a wide read: the tight board's rows too)
        const w = pause(); if (w) await w;
        const r = v.r;
        if (r.starts && r.starts <= now) continue;
        if (nvLongHid(league, r)) continue;
        if (nvOut(league, r)) { out++; continue; }
        priced++;
        // The floor is on the row as it is served, at its legs' newest reads, not as it was last priced: a slip the
        // refresh has moved above the floor was left off All while Compare showed it (Max, 12-8: "Slip gets lost on
        // novig page": a three-leg slip stored at +2%, served at +5.7%, under a floor of 3). And at the newest price kept for
        // its legs, as nvServe gives it (nvSeenCap): a slip its pass stored at +1% and a Rescan since at +5.4% was on the
        // NHL tab and not on All (Max, 12-15: "Why is hockey play not on newest tab", Kings @ Red Wings team totals).
        const P = nvPriced(league, r, req.legIdx);
        if ((game && game.has(r)) || (bets && bets.has(r.key)) || P.fresh.ev >= floor) rows.push(Object.assign({}, nvViewServe(league, v, booksAll, P), { board: league }));
      }
      const R = nvOwnSlot(league) ? kRun(league) : NV_RUN;
      const scanning = !!R && (R.key === k || (R.keys || []).includes(k));
      boards.push({ league, scanning, started: B.started || 0, ...(scanning ? { finished: B.finished || 0, stopped: B.stopped || 0, total: B.total || 0, done: B.done || 0 } : nvViewEnd(league, wide, B)),
                    error: B.error || null, priced,
                    queued: !!group && NV_KQUEUE.some(q => q.league === league && q.wide === wide) });
    }
    if (group) {
      const mine = boards.some(b => b.scanning || b.queued);
      return res.json({ now, league: req.query.league, wide, klimit: nvPoly(req.query.league) ? null : NV_KLIMIT, scanning: mine, tab: nvTabState(req.query.league, wide, acct), busy: kRun(req.query.league) && !mine ? kRun(req.query.league).key.split(':')[0] : null,
                        boards, rows, out, cycle: nvCycleState(), late: nvLateNow(), oldH: NV_BEST_OLD_H, ...nvGroupBits(group.map(l => `${l}:${wide ? 1 : 0}`), kRun(req.query.league), acct, stopRefused, ownerOnly) });
    }
    // a book's All tab: busy is the board its book's slot is pricing now, if any (the tab itself never starts a pass)
    if (combo) return res.json({ now, league: req.query.league, wide, scanning: false, busy: kRun(combo[0]) ? kRun(combo[0]).key.split(':')[0] : null,
                                 boards, rows, out, cycle: nvCycleState(), late: nvLateNow(), oldH: NV_BEST_OLD_H });
    return res.json({ now, league: 'all', wide, scanning: false, busy: busyName(),
                      boards, rows, out, cycle: nvCycleState(), late: nvLateNow(), oldH: NV_BEST_OLD_H, ...(peek === null ? {} : { peek }) });
  }
  // events=id,id: only those games (the page's game picker).
  const events = String(req.query.events || '').split(',').filter(x => /^[0-9a-f-]{16,40}$/i.test(x)).slice(0, 40);
  const key = `${league}:${wide ? 1 : 0}`, B = nvBoard(key);
  const other = events.join() !== (B.events || []).join();   // other games than the last pass: no minute's wait
  // (the NBA scan on Kalshi and Polymarket starts on every press, as their NBA tabs did when they were groups of boards)
  if (req.query.now === '1' && !RUN && (B.stopped || other || NV_ONE_NBA.includes(league) || now - Math.max(B.finished, B.started) > NV_SCAN_NOW_MS)) {
    // A Kalshi or Polymarket board (Kalshi CBB, NHL, ...) is split between the group's pooled keys, as a group tab is.
    if (nvKalshi(league) && !events.length) startKalshiGroup(league, wide, false, { by: acct && KA.count() ? acct : null });
    else if (nvOwnSlot(league)) startNovigScan(league, wide, events, false, 0, 0, { by: acct && KA.count() ? acct : null });
    else nvFetchWindow(league, events, (before, full) => startNovigScan(league, wide, events, false, before, full, { by: acct && KA.count() ? acct : null }));
  }
  // read again: the pass this request has just started is running (the page drops its Fetch on "scanning")
  if (!group && req.query.league !== 'all') RUN = nvOwnSlot(league) ? kRun(league) : NV_RUN;
  const mine = !!RUN && (RUN.key === key || (RUN.keys || []).includes(key));
  const view = nvViewRows(league, wide);   // (a wide read: the tight board's rows too)
  const shown = [], pause = nvPieces();
  for (const v of view) { const w = pause(); if (w) await w; if (!nvLongHid(league, v.r) && !nvOut(league, v.r)) shown.push(nvViewServe(league, v, booksAll, nvPriced(league, v.r, req.legIdx))); }
  res.json({
    now, league, wide, scanning: mine, busy: RUN && !mine ? busyName() : null,
    started: B.started, ...(mine ? { finished: B.finished, stopped: B.stopped || 0, total: B.total, done: B.done } : nvViewEnd(league, wide, B)), players: B.players, data: B.data,
    seconds: B.seconds, error: B.error, books: B.books || null, builds: B.builds && B.builds.at === B.started ? B.builds.counts : null, events: B.events || [], before: B.before || 0, rows: shown,
    // oldH: the hours a book's price is shown for (COMPARE_MAX_AGE_H), the one rule Compare and these tabs use
    out: view.length - shown.length, cycle: nvCycleState(), late: nvLateNow(), why: B.why || {}, oldH: NV_BEST_OLD_H, ...(peek === null ? {} : { peek }),
    ...(nvKalshi(league) && !nvPoly(league) ? { klimit: NV_KLIMIT } : {}),
    ...(nvKalshi(league) ? { tab: nvTabState(league, wide, acct) } : {}),
    ...(kalshiOk ? nvGroupBits([key], RUN, acct, stopRefused, ownerOnly) : {}),
  });
}
// The Compare board (Max, 12-3: "an aggregate board where all of them feed to ... 4 columns, highlights the best
// ... a button that starts the scan for all of them"). One sport's slips from every book's boards: Novig's, Kalshi's,
// Polymarket's and ProphetX's. A slip on several boards (the same legs: nvSigs) is one line, with each book's last
// price for it, from its own board's row or from the price kept for those legs (NV_XB: a Fetch PM, another board's
// pass). Only slips some book has priced are listed (Max, 12-3: "just list the ones that fetched"); a book with no
// price for them is a dash until Fetch PM on the slip asks it. now=1 starts all four books' passes at once, each in
// its own slot (Novig's, Kalshi's, Polymarket's, ProphetX's); stop=1 stops them.
// CBB and NHL (Max, 12-4: "on compare page, let's add CBB and NHL. We have 3-4 members now so can have more scans"): a
// book with no board for the sport is null, and is left out of the page's columns and of the Fetch (ProphetX has no
// CBB; Polymarket no NHL). NHL's Novig board is its props and teammates (the NHL Lines board is left out: Kalshi
// NHL is linemates' pairs).
const NV_BEST = {
  // NBA: each book's one NBA scan, every build in it (nba_builds.py, 12-4). NBA Team's board was listed beside Novig's
  // NBA until then (its builds are in NBA's now).
  nba: { novig: ['nba'], kalshi: 'kalshinbaall', polymarket: 'kalshipolynbaall', prophetx: 'pxnba' },
  nfl: { novig: ['nfl'], kalshi: 'kalshinflall', polymarket: 'kalshipolynflall', prophetx: 'pxnfl' },
  // ProphetX CBB (Max, 12-5: "Add px for cbb. Same scans"): the Novig CBB board's slips on ProphetX's lines.
  cbb: { novig: ['cbb'], kalshi: 'kalshicbb', polymarket: 'kalshipolycbb', prophetx: 'pxcbb' },
  nhl: { novig: ['nhl'], kalshi: 'kalshinhl', polymarket: null, prophetx: 'pxnhl' },
  // CFB (Max, 12-4: "Add cfb everywhere and to compare tab"): one board a book, each the Novig CFB board's slips.
  cfb: { novig: ['cfb'], kalshi: 'kalshicfb', polymarket: 'kalshipolycfb', prophetx: 'pxcfb' },
  // Soccer (Max, 12-8: "lets add Soccer to main tab. all books that have it"): Novig's soccer board and Kalshi Soccer,
  // the same corner slips (favourite to win + his corners Under + the underdog's corners Over, with goals Over 1.5 or
  // 2.5; the mirror in a close game). Kalshi's legs carry Novig's outcome ids, so one slip on both boards is one line.
  // Polymarket is left out (Max, 12-8: "lets just do kalshi, px and novig. no poly right now"). ProphetX lists no
  // corners market, so its board (pxsoccer, 12-8) asks the two-leg goals slips (scan.soccer_goal_slips) on the markets
  // it lists: the 3-way winner in 90 minutes, total goals, both teams to score, and the draw. Its legs carry Novig's
  // outcome ids as Kalshi's do, so one slip on the three boards is one line.
  soccer: { novig: ['soccer'], kalshi: 'kalshisoccer', polymarket: null, prophetx: 'pxsoccer' },
  // Tennis (Max, 12-11: "Just Novig for now"): Novig's tennis board alone.
  tennis: { novig: ['tennis'], kalshi: null, polymarket: null, prophetx: null },
};
// Sports on Compare whose rows keep the fair values their own boards priced (nvLegSport: not in legFair's index, not
// in the live leg refresh, ↻ reads the legs again as on the soccer tabs). Soccer's legs are Pinnacle's no-vig price
// as read on the pass, and its joint the corner correlations' (scan.soccer_candidates); the live refresh prices no
// soccer leg, so Compare shows each slip at exactly what its board priced.
// Tennis the same: every leg is Pinnacle's no-vig price and its joint tennis.py's score model (scan.tennis_candidates).
const NV_BEST_OWN_FAIR = new Set(['soccer', 'tennis']);
// A book's boards for the sport ([] where it has none).
const nvBestOf = (sp, b) => (b === 'novig' ? sp.novig : !sp[b] ? [] : b === 'prophetx' ? [sp.prophetx] : nvTabBoards(sp[b]));
const nvBestBoards = sp => NV_BOOKS4.flatMap(b => nvBestOf(sp, b));
// Compare does not list a price over 3 hours old (Max, 12-6, a Novig price "8h ago" still under a fresh one: "Old bets
// are hanging out"). A row leaves its board only when a pass runs to its end without it, and a pass that is stopped
// (Compare's Fetch on another sport, Stop, a redeploy) takes nothing off, so a row no pass reaches again can stay for
// hours. A slip with no newer price from any book is left off; the page says how many. The book tabs drop theirs at the
// same age (oldH). An hour since 12-10 (Max: "if a bet is older than an hour, we can remove it from the board, no need
// to show it until next refresh"); it was 3. COMPARE_MAX_AGE_H changes the 1.
const NV_BEST_OLD_H = Number(process.env.COMPARE_MAX_AGE_H) > 0 ? Number(process.env.COMPARE_MAX_AGE_H) : 1;
// Clear all (Max, 12-3: "can we add a 'clear all bets' button that removes all fetched bets"): empties the priced slips
// of Compare's sport (all four books' boards) or of one scanner tab (its board, or a group's boards). A board whose
// pass is running keeps what this pass has priced. Bets are not touched: they are kept on the device and in the
// accounts, and a slip with money on it comes back as its bet's row.
app.post('/api/nba/clear-rows', (req, res) => {
  if (!NV_SCAN_KEY) return res.status(503).json({ error: 'scanner off' });
  const sc = nvCheck(req, 'scan');
  if (!sc.ok) return nvDeny(res, sc);
  const b = req.body || {}, wide = b.wide ? 1 : 0;
  let leagues;
  if (b.sport) {
    if (!NV_BEST[b.sport]) return res.status(400).json({ error: 'unknown sport' });
    leagues = nvBestBoards(NV_BEST[b.sport]);
  } else {
    const l = String(b.league || '');
    leagues = l === 'all' ? NV_ALL_BOARDS.filter(x => !nvKalshi(x)) : Object.prototype.hasOwnProperty.call(NV_BOOK_ALLS, l) ? NV_BOOK_ALLS[l] : Object.prototype.hasOwnProperty.call(NV_KGROUPS, l) ? NV_KGROUPS[l] : l === 'nba' || NV_LEAGUES.includes(l) ? [l] : null;
    if (!leagues) return res.status(400).json({ error: 'unknown board' });
  }
  if (leagues.some(l => nvKalshi(l) || nvKGated(l))) {
    const kc = nvCheck(req, 'kalshi'); if (!kc.ok) return nvDeny(res, kc);
    // the boards are everyone's in a Kalshi group: only the owner empties them
    if (KA.count() && !kc.acct.owner) return res.status(403).json({ error: 'Clear all empties these boards for the whole group: only the owner can.' });
  }
  let cleared = 0;
  for (const l of leagues) {
    const k = `${l}:${wide}`, B = NV_BOARDS.get(k);
    if (!B || !B.rows) continue;
    const R = nvOwnSlot(l) ? kRun(l) : NV_RUN, live = !!R && (R.key === k || (R.keys || []).includes(k));
    for (const [key, r] of [...B.rows]) {
      if (live && B.started && r.at * 1000 >= B.started) continue;   // priced by the pass running now
      nvGone(k, r); B.rows.delete(key); cleared++;
    }
    if (!live) B.why = {};
  }
  nvSaveBoards();
  res.json({ cleared });
});
// Every live row of a sport's Compare boards, one line a slip, each with every book's price (Compare's list; also what
// the NHL lines' caps are worked out from: nvLineCaps). out: rows of a player out; old: slips with no price under NV_BEST_OLD_H.
// nvBestSteps is the work, stopping after each slip; nvBestRows does it in one go, nvBestPieces with the server's other
// work let in between (nvPieces; idx: the legs' reads the page's read began with, nvPriced).
function nvBestRows(sport, wide, now, q) { const G = nvBestSteps(sport, wide, now, q); let s = G.next(); while (!s.done) s = G.next(); return s.value; }
async function nvBestPieces(sport, wide, now, q, idx) {
  const G = nvBestSteps(sport, wide, now, q, idx), pause = nvPieces();
  for (;;) { const s = G.next(); if (s.done) return s.value; const w = pause(); if (w) await w; }
}
function* nvBestSteps(sport, wide, now, q, idx) {
  const sp = NV_BEST[sport];
  const groups = [], bySig = new Map();
  let out = 0, old = 0;
  // Wide books ticked (Max, 12-17, Compare CBB with 1 play at +5% beside his Novig CBB tab, Wide books on, with 8:
  // "Inconsistencies"): Compare read the wide boards alone, and before that never asked for them, while the book tabs
  // read the wide board and the tight board together (nvViewRows). Now Compare reads them as the tabs do. A tight
  // board's row on a wide read is marked tight, so its Fetch PM, Bet and Discord ask on the board it is kept on.
  for (const league of nvBestBoards(sp)) {
    for (const v of nvViewRows(league, wide)) {
      yield;
      const r = v.r;
      if (r.starts && r.starts <= now) continue;
      if (nvLongHid(league, r)) continue;
      if (nvOut(league, r)) { out++; continue; }
      if (!(r.slip_x > 1)) continue;
      const sigs = nvSigs(league, r);
      let g = sigs.map(x => bySig.get(x)).find(Boolean);
      if (!g) { g = { rows: [] }; groups.push(g); }
      g.rows.push({ league, r, wide: wide && !v.tight });
      for (const x of sigs) bySig.set(x, g);
    }
  }
  // q, Compare's search: the game of every slip it finds keeps its prices over NV_BEST_OLD_H old (Max, 12-12: "Always show
  // game"; nvGameRows). The page marks them stale, as any price over 30 minutes old.
  const baseOf = g => g.rows.find(o => nvBook4(o.league) === 'novig') || g.rows[0];
  const bets = nvBetRowKeys();
  const game = q ? nvGameRows(groups.map(baseOf), q) : null;
  const rows = [];
  for (const g of groups) {
    yield;
    // the fair value: the Novig board's row's where there is one (the Novig scanner's model), else the first's
    const base = baseOf(g);
    const books = {};
    // the prices kept for these legs, then each board's own row (newer wins)
    for (const o of g.rows) {
      for (const [b, e] of Object.entries(nvBooksOf(o.league, o.r, true))) {
        if (e.x > 1) { if (!books[b] || !(books[b].x > 1) || e.at > books[b].at) books[b] = Object.assign({}, e); }
        // a book that has the legs but turned the last ask away (again: a 429, a refusal) is "busy" on the line, not the
        // plain dash that reads as "doesn't have it" (Max, 12-5: "Px has it"); any price kept for it comes first
        else if (e.again && !books[b]) books[b] = { why: e.why, again: true, at: e.at };
      }
    }
    for (const o of g.rows) {
      const b = nvBook4(o.league), at = Math.round((o.r.at || 0) * 1000);
      if (!b) continue;
      if (!b || (books[b] && books[b].board && books[b].at >= at)) continue;
      // a newer price kept for these legs (a Fetch PM since the pass) keeps its price; the row gives what a bet needs
      const kept = books[b] && books[b].x > 1 && books[b].at > at ? books[b] : { x: o.r.slip_x, at };
      books[b] = Object.assign({}, kept, { board: o.league, key: o.r.key, wide: !!o.wide, combo: o.r.combo || kept.combo, url: o.r.url || kept.url },
        b === 'novig' || b === 'prophetx' ? { ids: o.r.legs.map(L => L.id) } : {},
        // lk: the row's markets, so Compare can put a Kalshi or Polymarket position on its own slip (Max, 12-4)
        b === 'kalshi' && nvRowLegKey(o.r) ? { lk: nvRowLegKey(o.r) } : b === 'polymarket' && nvPolyLegKey(o.r) ? { lk: nvPolyLegKey(o.r) } : {});
    }
    // a price over NV_BEST_OLD_H hours old is not given, and a slip left with none is not listed
    // (nor of a slip with an open bet on it: Compare lists it under its card's plays, its age in amber; Max, 12-15,
    // Clemson @ South Carolina with $250 in and no slip of his listed: "Doesn't show bets I have on this game")
    if (!(game && game.has(base.r)) && !g.rows.some(o => bets.has(o.r.key))) for (const b of Object.keys(books)) if (books[b].x > 1 && books[b].at < now - NV_BEST_OLD_H * 3600e3) delete books[b];
    nvSeenBooks(nvSigs(base.league, base.r), books);   // a Bet's own price held over the scans' (nvSeenCap)
    if (!Object.values(books).some(e => e.x > 1)) { old++; continue; }
    rows.push(Object.assign({}, nvServe(base.league, base.r, true, nvPriced(base.league, base.r, idx)), { board: base.league, wide: !!base.wide, books, boards: g.rows.map(o => o.league) }));
  }
  return { rows, out, old };
}
// The Live FVs tab's read (nvLiveFv): behind both passcodes, as Compare.
app.get('/api/nba/live-fv', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!NV_SCAN_KEY) return res.status(503).json({ error: 'scanner off' });
  // The read key (PAPER_READ_KEY, x-paper-key) reads this too (Max, 12-17: "i'm fine claude reading the FVs"): a
  // second scanner outside the server prices its legs at the app's fair. A read: no quote is asked, nothing is bet.
  const rk = req.get('x-paper-key');
  if (!(PAPER_READ_KEY.length >= 16 && rk && nvSame(rk, PAPER_READ_KEY))) {
    const sc = nvCheck(req, 'scan');
    if (!sc.ok) return nvDeny(res, sc);
    const kc = nvCheck(req, 'kalshi');
    if (!kc.ok) return nvDeny(res, kc);
  }
  const sport = NV_LIVEFV_SPORTS.includes(req.query.sport) ? req.query.sport : 'nba';
  try { res.json(nvLiveFv(sport)); } catch (e) { console.log('[live-fv] ' + e.message); res.status(500).json({ error: e.message }); }
});
// The Parlays tab (Max, 12-31: "How can we find popular parlays or big $ parlays?", then "Just add a tab or something"):
// the Kalshi combos people are buying, off the tracker (parlay-tracker/tracker.ts, a Railway function of its own: it reads
// every trade on Kalshi, which from this server's address would take from the live feeds' reads). PARLAY_URL is its
// address; unset, the tab says so and nothing runs. Its answer is read every 18 seconds at most (a minute with nobody looking) and passed on as it came.
// Behind both passcodes. Its alerts go to the phones that have alerts on (nvParlayPush), PARLAY_PUSH_HOUR (4) an hour at
// most; PARLAY_PUSH=0 stops them. Shown only: no price, fair or bet reads it.
// Each open parlay goes out with our fair on it (nvParlayFv; Max, 12-31: "Can we add FV and EV% if we can").
const NV_PARLAY_URL = String(process.env.PARLAY_URL || '').trim().replace(/\/+$/, '');
// Polymarket's beside Kalshi's (Max, 12-31: "Can we add poly to this as well??"): poly_combos.py, a process of its own as the
// feeds are, counts the parlays bought on Polymarket US (the key is the app's, the trades have a limit of their own) and
// writes poly_combos.json in the tracker's shape. nvParlayPoly puts them in the tracker's answer, each list and total the
// two together; "poly" says how far Polymarket's is read. POLY_COMBOS=0 turns it off; off, or with no key, the tab is Kalshi's alone.
const NV_POLYCOMBOS = { tag: 'poly-combos', proc: null, wait: 5000, timer: null, legs: {} };
const nvPolyCombosOn = () => !!(NV_PARLAY_URL && nvBookKeyed('polymarket') && process.env.POLY_COMBOS !== '0');
function nvPolyCombosStart() {
  const F = NV_POLYCOMBOS;
  F.timer = null;
  if (!nvPolyCombosOn() || F.proc) return;
  nvFeedRun(F, path.join(NV_PY_DIR, 'poly_combos.py'), Object.assign({}, process.env, { PYTHONUNBUFFERED: '1', NV_HOLD_FILE }), nvPolyCombosStart);
}
setTimeout(nvPolyCombosStart, 60000);   // (after the feeds: they read their lists first)
process.on('exit', () => { if (NV_POLYCOMBOS.proc) try { NV_POLYCOMBOS.proc.kill('SIGTERM'); } catch (_) {} });
// Can Kalshi's and Polymarket's parlay bettors be told apart by the anonymous ID on their price requests? (Max, 12-31: "Are you able to see who bet
// these?", then "Yes. Let's see how close we can get it" and "And poly. Both".) combo_ids.py only listens, for COMBO_IDS_HOURS from its first start, and
// writes its report to combo_ids.json and the log. Unset, it is off; once "done" is in the file it is not started again.
const NV_COMBO_IDS = { tag: 'combo-ids', proc: null, wait: 5000, timer: null };
function nvComboIdsStart() {
  const F = NV_COMBO_IDS, h = Number(process.env.COMBO_IDS_HOURS) || 0;
  F.timer = null;
  if (!(h > 0) || !(nvBookKeyed('kalshi') || nvBookKeyed('polymarket')) || F.proc) return;
  try { const r = JSON.parse(fs.readFileSync(path.join(NV_LIVE_DIR, 'combo_ids.json'), 'utf8')); if (r.done && r.until >= h) return; } catch (_) {}
  nvFeedRun(F, path.join(NV_PY_DIR, 'combo_ids.py'), Object.assign({}, process.env, { PYTHONUNBUFFERED: '1', NV_HOLD_FILE }), nvComboIdsStart);
}
setTimeout(nvComboIdsStart, 8000);   // (soon: bets made before it listens are heard by nobody. It was 90 s, after the feeds, and a restart cost 100 s of bets: 1-1)
process.on('exit', () => { if (NV_COMBO_IDS.proc) try { NV_COMBO_IDS.proc.kill('SIGTERM'); } catch (_) {} });
function nvParlayPoly(j) {
  if (!nvPolyCombosOn() || !j.lists || !j.combos) return j;
  let p = null;
  try { p = JSON.parse(fs.readFileSync(path.join(NV_LIVE_DIR, 'poly_combos.json'), 'utf8')); } catch (_) {}
  if (!p || !p.lists) { j.poly = { through: 0, started: 0, error: '' }; return j; }
  NV_POLYCOMBOS.legs = p.legs || {};
  j.poly = { through: p.through, started: p.started, error: p.error || '' };
  for (const c of Object.values(p.combos)) { const T = String(c.tk || '').split(','); if (c.L && c.L.length === T.length) c.L = c.L.map((x, i) => Object.assign({}, x, { text: POLY_LEG.words(T[i], x.text), lg: POLY_LEG.tag(T[i], x.lg) })); }
  Object.assign(j.combos, p.combos);
  for (const k of Object.keys(j.lists)) j.lists[k] = j.lists[k].concat(p.lists[k] || []);
  const by = (l, m, f, n) => (l || []).concat(m || []).sort((a, b) => f(b) - f(a)).slice(0, n), c = t => j.combos[t];
  j.settled = by(j.settled, p.settled, t => c(t).settled, 150); j.won = by(j.won, p.won, t => c(t).pays * c(t).settle, 40); j.alerts = by(j.alerts, p.alerts, a => a.ts, 90);
  j.gaps = (j.gaps || 0) + (p.gaps || 0);
  if (j.total) j.total = Object.fromEntries(Object.keys(j.total).map(k => [k, j.total[k] + (p.total[k] || 0)]));
  return j;
}
const NV_PARLAY = { at: 0, text: null, j: null, err: '', reading: null };
function nvParlayRead() {
  if (Date.now() - NV_PARLAY.at < 18 * 1000) return Promise.resolve();
  return NV_PARLAY.reading || (NV_PARLAY.reading = (async () => {
    try {
      const r = await fetch(NV_PARLAY_URL + '/data', { signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error('it answered ' + r.status);
      const text = await r.text(); NV_PARLAY.j = nvParlayPoly(JSON.parse(text)); nvParlayGames(NV_PARLAY.j); NV_PARLAY.text = JSON.stringify(NV_PARLAY.j); NV_PARLAY.err = ''; nvParlayFvPut();
    } catch (e) { NV_PARLAY.err = e.message; }
    NV_PARLAY.at = Date.now(); NV_PARLAY.reading = null;
  })());
}
// The open parlays' legs priced off the live feeds (combo_fv.py: no request, one short run at a time), every PARLAY_FV_S (120), each
// minute while somebody has the tab open. A parlay's fair is comboFair.js's, "fv" on it, or "why" there is none. Fairs
// over 6 minutes old are not shown. PARLAY_FV=0 turns it off. The boards' own fairs do not read it.
const COMBO_FAIR = require('./comboFair.js');
const nvTally = l => { const n = {}; for (const x of l) n[x] = (n[x] || 0) + 1; return Object.fromEntries(Object.entries(n).sort((a, b) => b[1] - a[1]).slice(0, 14)); };
const NV_PARLAYFV = { legs: null, at: 0, ran: 0, busy: false, looked: 0, said: 0 };
function nvParlayFv() {
  const F = NV_PARLAYFV, j = NV_PARLAY.j, now = Date.now();
  if (process.env.PARLAY_FV === '0' || F.busy || !j || !j.lists || now - F.ran < (now - F.looked < 180000 ? 55 : Math.max(55, Number(process.env.PARLAY_FV_S) || 120)) * 1000) return;
  const legs = new Set();
  for (const l of Object.values(j.lists)) for (const r of l) for (const t of String((j.combos[r[0]] || {}).tk || '').split(',')) if (t) legs.add(t);
  if (!legs.size) return;
  F.busy = true; F.ran = now;
  nvPyAsk([path.join(NV_PY_DIR, 'combo_fv.py')], { input: { legs: [...legs], poly: Object.fromEntries([...legs].filter(t => NV_POLYCOMBOS.legs[t]).map(t => [t, NV_POLYCOMBOS.legs[t]])) }, ms: 60000 }, a => {
    F.busy = false;
    const r = a.r;
    if (!r || !r.legs) return console.log('[parlays] fairs not read: ' + (a.start || (a.timeout ? 'over a minute' : a.err) || 'no answer').slice(0, 200));
    // (a restart: Kalshi's feed is not back yet. The last read stands, and it is asked again in 10 seconds, for 3 minutes at most)
    if (!r.ready && (F.waits || 0) < 18) { F.ran = 0; F.waits = (F.waits || 0) + 1; if (F.waits % 6 === 1) console.log('[parlays] fairs: waiting for Kalshi\'s live prices'); return void setTimeout(nvParlayFv, 10000).unref(); }
    if (F.waits) F.said = 0;
    // (Novig's feed takes some minutes after a restart to hold every prop: what has a fair is shown, the rest asked again in 15 seconds)
    if (r.novig === false && process.uptime() < 1200) { F.ran = 0; setTimeout(nvParlayFv, 15000).unref(); }
    F.waits = 0; F.legs = r.legs; F.why = r.why || {}; F.at = Number(r.at) * 1000;
    try { nvParlayFvPut(); } catch (e) { console.log('[parlays] fairs not put: ' + e.message); }
    if (now - F.said > (process.uptime() < 1200 ? 300000 : 1800000)) { F.said = now; console.log(`[parlays] fairs: ${Object.keys(r.legs).length} of ${r.asked} legs, ${F.n} of ${F.of} parlays, ${r.seconds} s; without: ${JSON.stringify(F.whys)}; legs: ${JSON.stringify(nvTally(Object.entries(r.why || {}).map(([t, w]) => w === 'no tight book on it' || /^Novig/.test(w) ? w + ' ' + t.replace(/^-/, '').split('-')[0] : w)))}` + (r.errors.length ? ': ' + r.errors.join('; ').slice(0, 300) : '')); }
  });
}
function nvParlayFvPut() {
  const F = NV_PARLAYFV, j = NV_PARLAY.j;
  if (!j || !j.lists) return;
  if (!F.legs) { j.fvWait = process.env.PARLAY_FV !== '0'; NV_PARLAY.text = JSON.stringify(j); return; }   // (none read yet: the page says "…")
  delete j.fvWait;
  const old = Date.now() - F.at > 360000;
  if (!old && F.rsAt !== F.at) { F.rsAt = F.at; F.rs = LEG_FAIR.pairRs(nvLegItems(Date.now())); }   // (the r's are looked up once a run of the fairs)
  const rOf = F.rs;
  const open = new Set(Object.values(j.lists).flatMap(l => l.map(r => r[0])));
  F.n = 0; F.of = open.size; F.whys = {};
  for (const t of open) {
    const c = j.combos[t]; if (!c) continue;
    delete c.fv; delete c.why;
    const f = old ? { why: 'the live prices are not being read' } : COMBO_FAIR(c, F.legs, rOf, F.why);
    if (f.p) { c.fv = Number(f.p.toPrecision(5)); F.n++; } else { c.why = f.why; const w = f.why.replace(/^\d+ of its \d+ legs ha(ve|s) no fair.*/, 'a leg with no fair').replace(/^\d+ legs/, '4+ legs'); F.whys[w] = (F.whys[w] || 0) + 1; }
  }
  NV_PARLAY.text = JSON.stringify(j);
}
// The Bettors page (Max, 12-31: "Then let me click into a id and see what they have bet/pending"): the anonymous IDs combo_ids.py gave bets to, off
// its files (combo_ids.py --list, --who), a leg in the Parlays tab's words. ?book=&id= is one of them. Behind both passcodes; a list is read once a minute at most.
const NV_BETTORS = { at: 0, j: null, reading: null };
const nvBettorsRun = args => new Promise((done, fail) => nvPyFile([path.join(NV_PY_DIR, 'combo_ids.py')].concat(args), { maxBuffer: 64 << 20, timeout: 60000 },
  (e, out) => { const j = e ? null : nvJsonLast(out); if (j) done(j); else fail(new Error(e && e.killed ? 'it took over a minute' : 'the bettors could not be read')); if (e) console.log('[bettors] ' + String(e.message).slice(-200)); }));
// A leg as the Bettors page says it. One whose title is not read yet: what its ticker says and never the ticker (Max, 12-31: "Fix this")
const POLY_LEG = require('./polyLeg.js');   // a bowl's winner is that team's ML; the legs in one order on both books
// Who plays in each game: the tracker's names, which are only of the parlays it lists now, and those off the legs' own games (combo_ids.py "game"). "+10.5 vs Arizona" and "ARIZISU o140.5" named
// no team or one for any other game (1-2). The tracker's first: it reads each side's own market.
const NV_GAMENAMES = { own: {}, n: 0, of: null, all: {} };
function nvWhaleGame(tk, title) {
  const k = PARLAY_LEGS.names(tk, title), G = NV_GAMENAMES; if (!k) return;
  const side = tk.split('-').pop().replace(/\d+$/, ''), was = G.own[k.key];
  if (was && (was[side] || !k.T[side])) return;   // (one cut by a leg's own side stands over a guess)
  if (!was && ++G.n > 6000) { G.own = {}; G.n = 1; }
  G.own[k.key] = k.T; G.of = null;
}
function nvGameNames() {
  const G = NV_GAMENAMES, t = (NV_PARLAY.j && NV_PARLAY.j.games) || {};
  if (G.of !== t) { G.of = t; G.all = Object.assign({}, G.own); for (const k in t) if (Object.keys(t[k]).length > 1) G.all[k] = t[k]; }
  return G.all;
}
function nvBetLeg(book, x) {
  const said = x.no ? x.no_title : x.title, tk = (x.no ? '-' : '') + x.tk;
  if (book !== 'poly' && x.game) nvWhaleGame(tk, x.game);
  const games = nvGameNames();
  const m = book === 'poly' && !said && /^[a-z]+-([a-z0-9]+)-([a-z0-9]+)-([a-z0-9]+)-\d{4}/.exec(x.tk);
  const own = book !== 'poly' ? (x.title ? PARLAY_LEGS((x.no ? 'no ' : 'yes ') + x.title, tk, games)[0] : PARLAY_LEGS.unread(tk, games))
    : said ? { text: POLY_LEG.words(tk, said), lg: POLY_LEG.tag(tk, x.lg) } : m ? { text: `${m[2]}/${m[3]}`.toUpperCase() + ', name loading', lg: m[1].toUpperCase() } : { text: 'Name loading', lg: '' };
  return own.prot ? { text: own.text, lg: own.lg, prot: true } : { text: own.text, lg: own.lg };
}
// Following the sharp ones (Max, 12-31: "Follow sharp bettors"): bettorViews.js, off bettor_fv.py: their open bets at our fair, the legs several agree on, each bettor's
// score, who is followed and the phone alert when one bets. Every minute while combo_ids.py is on; BETTOR_FV=0 turns it off, and the page is the list alone.
const NV_BETVIEW = require('./bettorViews.js').create({
  file: NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'bettor_follows.json') : null,
  ask: (script, args, input, ms) => new Promise(done => nvPyAsk([path.join(NV_PY_DIR, script)].concat(args), { input: input === undefined ? {} : input, ms }, a => {
    if (!a.r) console.log(`[bettors] ${script} ${args.join(' ')}: ` + String(a.start || (a.timeout ? 'over a minute' : a.err) || 'no answer').slice(0, 200));
    done(a.r);
  })),
  fair: (c, legs, rOf, whys) => COMBO_FAIR(c, legs, rOf, whys),
  rOf: () => LEG_FAIR.pairRs(nvLegItems(Date.now())),
  legText: nvBetLeg,
  last: t => { const c = NV_PARLAY.j && NV_PARLAY.j.combos && NV_PARLAY.j.combos[t]; return c && c.price && c.last ? { price: c.price, last: c.last } : null; },
  tell: (key, msg, always) => NV_PUSH.tell(key, msg, Math.max(1, Number(process.env.BETTOR_PUSH_HOUR) || 8), always),
  bigAlert: process.env.BETTOR_BIG_ALERT === undefined || process.env.BETTOR_BIG_ALERT === '' ? 10000 : Number(process.env.BETTOR_BIG_ALERT) || 0,   // (dollars: anybody's bet from here up is told; 0 for none)
  held: () => nvBetViewHeld(),
  heldAlso: (legs, L) => nvHeldAlso(legs, L),
  score: (legs, ts) => require('./gameScore').at(legs, ts),   // (the score of each started game when they cashed out: ESPN's play-by-play)
});
const nvKalshiMarkets = async tickers => {
  const r = await fetch((process.env.KALSHI_HOST || 'https://api.elections.kalshi.com') + '/trade-api/v2/markets?limit=1000&tickers=' + tickers.join(','), { signal: AbortSignal.timeout(6000) }), j = await r.json().catch(() => null);
  if (!r.ok || !j || !Array.isArray(j.markets)) throw new Error('Kalshi answered ' + r.status);
  return j.markets;
};
// A live FV for Big bets' parlays with a game on (liveFair.js): Kalshi's own price on each leg this moment. Asked for by the page every ten seconds while Big bets is on screen; WHALE_LIVE_FV=0 turns it off.
const NV_WHALEFV = require('./liveFair.js').create({ devig: nvDevigWorst, log: s => console.log('[bettors] ' + s), get: nvKalshiMarkets });
// The parlays the owner's own account holds, each its legs sorted and joined, for the alert when a bettor cashes out of the same one. As they were last read (a Bets page, a bet, or
// here every five minutes): nothing is asked of a book more often for this.
async function nvBetViewHeld() {
  const keyOf = h => (h.legs || []).map(L => (L.side === 'no' ? '-' : '') + L.id).sort().join(','), out = [];
  try { if (nvBookKeyed('kalshi')) { await nvKposRead(null, 5 * 60000); out.push(...(NV_KPOS.list || []).filter(h => h.contracts > 0 && (h.legs || []).length).map(keyOf)); } } catch (_) {}
  try { if (nvPolyKeyed()) { await nvPposRead(5 * 60000); out.push(...(NV_PPOS.list || []).filter(h => h.contracts > 0 && (h.legs || []).length).map(keyOf)); } } catch (_) {}
  return out;
}
// The same parlay held on another book than the bettor's, by its words (utils/mybets.js): that book's name, or ''.
const NV_MYB = require('./public/utils/mybets.js');
async function nvHeldAlso(legs, L) {
  const keys = NV_MYB.keysOf(L, legs), b = nvMineOut('kalshi', NV_KPOS.list).concat(nvMineOut('poly', NV_PPOS.list), nvMinePikkit(KA.owner)).find(b => NV_MYB.sameParlay(NV_MYB.ready(b), keys));
  return b ? NV_MYB.BOOK[b.book] : '';
}
// The game of each leg, for the slips' logos, scores and pictures (betGames.js; Max, 1-1: "logos. Etc."): on each leg g, on and head, and the games themselves beside the bets. Shown only.
const NV_BETGAMES = require('./betGames.js').create({ names: nvGameNames, board: require('./gameScore').board, ids: (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'public', 'data', 'player_ids.json'), 'utf8')); } catch (_) { return {}; } })() });
const nvBetGames = bets => { try { return NV_BETGAMES.put(bets.flatMap(b => { const T = String(b.lk || '').split(','); return T.length === (b.L || []).length ? b.L.map((leg, i) => ({ book: b.book, tk: T[i], leg })) : []; })); } catch (e) { console.log('[bettors] the legs\' games: ' + e.message); return {}; } };
// The same on the Parlays tab: slipGames beside the parlays, and on each parlay gs, a leg's [game, side, player] in the order of its tickers (the page words the legs itself).
// Each game's own start, off Kalshi's list of games (combo_ids.py read_games writes it every ten minutes). On the Parlays tab each leg gets its own ("ls", in the order of its tickers), and a parlay's "st" is
// theirs where every leg is on the list: the tracker's are an hour late on a soccer total and hours early in tennis (1-2).
const NV_KGAMES = { at: 0, g: {}, day: {} };
function nvKalshiGames() {
  const G = NV_KGAMES; if (Date.now() - G.at < 300000) return G;
  G.at = Date.now();
  fs.readFile(path.join(NV_LIVE_DIR, 'kalshi_games.json'), 'utf8', (e, t) => { try { const j = JSON.parse(t); if (Date.now() / 1000 - j.at < 6 * 3600) G.g = j.games || {}; else G.g = {}; } catch (_) { if (!e) G.g = {}; } });
  return G;
}
function nvKalshiStart(tk) { const e = tk.replace(/^-/, '').split('-').slice(0, 2).join('-'), g = nvKalshiGames().g, x = g[e] || g[e.slice(e.indexOf('-') + 1)]; return x || 0; }
// How each leg of an open parlay ended, for the Parlays tab ("lw", in the order of its tickers: 1 its side won, 0 it lost, null not over). Kalshi's are asked for here, those begun
// alone, a hundred to a read, no more often than every two minutes and only while somebody reads the tab; a result is kept. Polymarket's are poly_combos.py's own. (1-2: a tennis
// leg won two hours before still said Live, as no scoreboard has it.)
const NV_LEGWON = { at: 0, v: new Map(), busy: false };
async function nvLegWonRead(T) {
  const W = NV_LEGWON; if (W.busy || Date.now() - W.at < 120000 || !T.length) return;
  W.busy = true; W.at = Date.now();
  try {
    for (let i = 0; i < T.length && i < 600; i += 100) for (const m of await nvKalshiMarkets(T.slice(i, i + 100))) {
      const s = m.settlement_value_dollars !== undefined && m.settlement_value_dollars !== '' && m.settlement_value_dollars !== null ? Number(m.settlement_value_dollars) : m.result === 'yes' ? 1 : m.result === 'no' ? 0 : null;
      if (s !== null && Number.isFinite(s) && (m.result || /^(settled|finalized)$/.test(m.status))) W.v.set(m.ticker, s);
    }
    while (W.v.size > 5000) W.v.delete(W.v.keys().next().value);
  } catch (e) { console.log('[parlays] the legs\' results: ' + e.message); }
  W.busy = false;
}
function nvParlayGames(j) {
  try {
    const ask = new Set(), now = Date.now() / 1000;
    for (const c of Object.values(j.combos || {})) if (c.settle === undefined && c.tk) {
      const T = c.tk.split(','), P = t => NV_POLYCOMBOS.legs[t] || NV_POLYCOMBOS.legs[t.replace(/^-/, '')] || {}, poly = c.book === 'poly', ls = T.map(t => poly ? Math.floor((P(t).starts || 0) / 1000) : nvKalshiStart(t));
      if (ls.some(Boolean)) c.ls = ls;
      const lw = T.map((t, i) => {
        if (poly) return NV_POLYCOMBOS.legs[t] && NV_POLYCOMBOS.legs[t].won !== undefined ? NV_POLYCOMBOS.legs[t].won : null;
        const k = t.replace(/^-/, ''), s = NV_LEGWON.v.get(k);
        if (s === undefined) { if (ls[i] ? ls[i] < now - 900 : (c.st || []).some(x => x < now - 900)) ask.add(k); return null; }
        return t[0] === '-' ? 1 - s : s;
      });
      if (lw.some(x => x !== null)) c.lw = lw;
      // (over as soon as its legs say so, not when the book has closed the parlay itself: 1-2, one with a leg lost half an hour before was still listed, with Copy bet on it)
      if (!c.misses && (lw.some(x => x !== null && x <= 0.01) || lw.every(x => x !== null && x >= 0.99))) { c.settle = lw.every(x => x !== null && x >= 0.99) ? 1 : 0; c.settled = Math.floor(now); }
      if (c.book !== 'poly' && ls.every(Boolean)) c.st = [...new Set(ls)].sort((a, b) => a - b);
    }
    const all = Object.values(j.combos || {}).map(c => { const T = String(c.tk || '').split(','), L = (c.L || PARLAY_LEGS(c.title, c.tk, j.games)).map(x => ({ text: x.text, lg: x.lg })); return { c, book: c.book === 'poly' ? 'poly' : 'kalshi', lk: c.tk, L: T.length === L.length ? L : [] }; });
    nvLegWonRead([...ask]);   // (not waited for: on the page at its next read)
    j.slipGames = nvBetGames(all);
    for (const { c, L } of all) if (L.some(x => x.g || x.head)) c.gs = L.map(x => [x.g || 0, x.on || 0, x.head || 0]);
  } catch (e) { console.log('[parlays] the legs\' games: ' + e.message); }
}
// The Novig and ProphetX bets still open, off the last Pikkit read, in the legs' words (heldBets.js)
const NV_HELDBETS = require('./heldBets.js').create({ games: NV_BETGAMES.games, same: NV_BETGAMES.same });
let NV_HELD_AT = 0;
function nvMinePikkit(acct) {
  if (Date.now() - NV_HELD_AT > 60000) { NV_HELD_AT = Date.now(); try { nvBetGames(NV_BETVIEW.view(true).bets); } catch (_) {} }   // (the big bettors' games, whether or not a page has asked for them yet)
  const lb = nvLbFor(acct);
  try { return lb ? nvLbRun(lb, () => NV_HELDBETS.of(Object.values(nvLb().ledger).concat(nvOthersOut()).filter(b => b && b.at > Date.now() - 21 * 86400000))) : []; } catch (e) { console.log('[bettors] the Pikkit bets held: ' + e.message); return []; }
}
const nvBetViewOn = () => Number(process.env.COMBO_IDS_HOURS) > 0 && process.env.BETTOR_FV !== '0';
if (nvBetViewOn()) { setTimeout(NV_BETVIEW.tick, Number(process.env.BETTOR_FV_FIRST_MS) || 100000).unref(); setInterval(NV_BETVIEW.tick, 60 * 1000).unref(); }
app.post('/api/bettors/follow', (req, res) => {
  if (!nvBetsAuth(req, res) || !nvOwnerAuth(req, res)) return;
  const { book, id, on } = req.body || {};
  try { res.json({ follows: NV_BETVIEW.follow(book, id, !!on) }); } catch (e) { res.status(400).json({ error: e.message }); }
});
// POST /api/bettors/copy { book, t, stake } — a bettor's open parlay, bought for ourselves (Max, 12-31: "Also need. Way to copy bets on bettor page"). It takes two presses, always:
// the first asks the book what it pays for that stake now and buys nothing; the second, { ..., x, buy: true, ticket }, buys at that price less BET_SLIP_PCT or not at all, and only
// within a minute and a half of an answer to the first. Never bought by itself: nothing but these presses calls copy_bet.py. The legs are the recorder's (bettorViews.js copy()), the
// money the caller's own account's, with the Bet button's off switches, caps, turns and side check. Our fair stops a buy only where the price shown was +EV by it; one shown at -EV or
// with no FV is Max's own call, held to its price. The bet reaches My bets with the account's own bets, as one made in the book's app does.
// A parlay to buy: off the big bettors' open bets, else off the Parlays tab's own list (Max, 12-31: "Just let me bet inside app"), as bettorViews.js copy() gives one: { no } or its legs
// Two things a parlay can be (Max, 1-2, on the card "Fix when Copy bet treats a parlay as live?": "Fix it"). live: a game of it has begun, so our pregame FV is no longer its. on: a game is being
// played with its leg not decided, and only then is a price good for ten seconds. A leg won at noon and the next game at 7 PM is live and not on. A leg with no start known counts as on.
const nvCopyOn = c => !!c.live && c.legs.some(L => !L.over && !(L.start > Date.now()));
const NV_COPY_WHY = on => (on ? 'a game in it has started' : 'one of its games is already over') + ', and our FV is for before the games';
function nvCopyOf(book, t) { const c = nvCopyRead(book, t); if (!c.no) { c.on = nvCopyOn(c); if (c.live) c.why = NV_COPY_WHY(c.on); } return c; }
function nvCopyRead(book, t) {
  const own = nvBetViewOn() ? NV_BETVIEW.copy(book, t) : { no: 'it is not on the list of open parlays' };
  const c = own.no && NV_PARLAY.j && NV_PARLAY.j.combos && Object.prototype.hasOwnProperty.call(NV_PARLAY.j.combos, t) ? NV_PARLAY.j.combos[t] : null;
  if (!c || (c.book === 'poly') !== (book === 'poly')) return own;
  const tk = String(c.tk || '').split(',').filter(Boolean), F = NV_PARLAYFV, now = Date.now() / 1000;
  if (c.settle !== undefined) return { no: 'it has ended' };
  if (tk.length < 2 || tk.length !== c.legs) return { no: tk.length ? 'it is a single leg' : 'its legs are not read yet' };
  if (c.misses) return { no: 'it pays with a leg missed, and only the book sells that kind' };
  // (each leg's own start: Polymarket's off its legs, Kalshi's off its schedule, "ls". A Kalshi game not on it is looked at again by copy_bet.py, off the leg's own market. nvParlayGames puts ls and lw there)
  const own1 = book === 'poly' ? tk.map(x => ((NV_POLYCOMBOS.legs || {})[x] || {}).starts / 1000 || 0) : tk.map(x => nvKalshiStart(x) || 0), st = book === 'poly' || own1.every(Boolean) ? own1 : c.st || [], won = c.lw || [];
  const live = st.some(s => s <= now && s > 0) || won.some(w => w !== null);   // (a game on is fine: Max, 1-1, "I can take live bets")
  if (!live && (!st.length || !st.every(s => s > 0))) return { no: "a game's start time is not known yet" };
  const fresh = Date.now() - F.at < 180000, L = c.L || PARLAY_LEGS(c.title, c.tk, NV_PARLAY.j.games), said = String(c.title || '').split(/,(?=(?:yes|no) )/);
  const who = tk.map((x, i) => ({ name: c.who ? c.who[i] : ((said.length === tk.length && /^(?:yes|no) (.+?): \d+\+$/.exec(said[i])) || [])[1] || '', sport: ((F.legs || {})[x] || {}).sport || String((L[i] || {}).lg || '').toLowerCase() })).filter(x => x.name);
  return { legs: tk.map((x, i) => ({ tk: x.replace(/^-/, ''), no: x[0] === '-', start: own1[i] * 1000, over: won[i] !== undefined && won[i] !== null })), live, starts: st.some(s => s > 0) ? Math.min(...st.filter(s => s > 0)) * 1000 : 0, fv: fresh && !live ? c.fv || null : null, why: fresh && c.fv ? '' : (fresh && c.why) || 'our FV is not fresh', text: L.map(x => x.text), who };
}
const NV_COPY_LIVE_MS = 10 * 1000;   // (with a game on a price is good for ten seconds; copy_bet.py --buy then also turns away one that now pays a good deal more)
const NV_COPY_Q = new Map(), NV_COPY_MS = 90 * 1000;   // account | book | parlay | stake -> { x, ev, at }: the price last shown
app.post('/api/bettors/copy', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const acct = nvKalshiAuth(req, res);
  if (!acct) return;
  const q = req.body || {}, buy = q.buy === true, id = buy ? nvBetTicket(q.ticket) : null, poly = q.book === 'poly', BK = poly ? NV_BOOKS.polymarket : NV_BOOKS.kalshi;
  if (buy && !id) return res.status(400).json({ error: 'Not bet: the press has no ticket. Nothing was bought.' });
  if (nvBetAgain(res, id)) return;   // this very press, delivered twice
  if (buy) nvSoonRes(req, res, id, true);
  const no = (code, why) => res.status(code).json({ error: why });
  if (req.get('X-Kalshi-As')) return no(409, 'The second account does not copy bets. Nothing was bought.');
  if (!['kalshi', 'poly'].includes(q.book) || !/^[A-Za-z0-9][A-Za-z0-9._-]{2,150}$/.test(String(q.t))) return no(400, 'No such parlay.');
  const mem = !acct.owner, offNow = () => poly ? (mem ? KA.betOff(acct, 'polymarket') : NV_PBET.off) : (mem ? KA.betOff(acct) : NV_KBET.off);
  if (poly && (mem ? !KA.hasPoly(acct) : !nvPolyKeyed())) return no(409, mem ? 'Add your own Polymarket key on the Group page to bet on Polymarket from here.' : 'Polymarket key not set on the server.');
  if (offNow()) return no(409, `${BK.name} betting is off: ` + offNow());
  const env = nvAcctEnv(acct);
  if (!env) return no(409, 'Your key can\'t be read: add it again on the Group page.');
  let stake = Math.round(Number(q.stake) * 100) / 100;
  if (!(stake >= 1)) return no(400, 'A stake of $1 or more is needed.');
  const first = !mem && !(poly ? NV_PBET.ok : NV_KBET.ok), max = poly ? NV_PBET_MAX : NV_KBET_MAX;
  if (first) stake = Math.min(stake, 2);   // (as the Bet button: $2 until one bet is seen on the right side)
  if (stake > max) return no(400, `The most one bet can be is $${max}.`);
  const c = nvCopyOf(q.book, q.t);
  if (c.no) return no(409, `Can't be bought from here: ${c.no}.`);
  const hurt = c.who.map(w => nvHurt(w.sport, { player: w.name, team: '', legs: [] })).find(Boolean);
  if (hurt) return no(409, `Not bet: ${hurt}. Nothing was bought.`);
  const k = [acct.id, q.book, q.t, stake].join('|'), said = { book: q.book, t: q.t, live: !!c.live, on: c.on, legs: c.legs, starts: c.starts, stake, fv: c.fv }, argv = a => [path.join(NV_PY_DIR, 'copy_bet.py'), a];
  if (!buy) {
    const score = poly ? Promise.resolve([]) : Promise.race([require('./gameScore').at(c.legs, Date.now() / 1000 + 60), new Promise(ok => setTimeout(() => ok([]), 4000))]).catch(() => []);   // (read while the book is asked; only said with a game on)
    nvPyAsk(argv('--price'), { ms: 45000, input: said, env }, async A => {
      const r = A.r, live = !!(r && r.live), on = live && r.on !== false;
      if (!r || r.error || !(r.x > 1)) return no(A.r ? 409 : 502, (r && r.error) || (A.timeout ? 'No answer in 45 seconds. Nothing was bought.' : 'The price could not be asked. Nothing was bought.'));
      if (r.asked < stake - 0.005) return no(409, `${BK.name} priced only $${r.asked} of it: the account may not hold $${stake}. Try a smaller stake.`);
      const sc = on ? await score : [], now = Date.now();
      for (const [i, v] of NV_COPY_Q) if (now - v.at > NV_COPY_MS) NV_COPY_Q.delete(i);
      NV_COPY_Q.set(k, { x: r.x, ev: r.fv ? r.ev : null, live, on, at: now });
      res.json({ x: r.x, fv: r.fv || null, ev: r.fv ? r.ev : null, qk: r.fv ? r.qk : null, why: live ? NV_COPY_WHY(on) : c.why, makers: r.makers || null, stake, first, good: on ? NV_COPY_LIVE_MS : NV_COPY_MS, ...(live ? { begun: true } : {}), ...(on ? { live: true, score: sc } : {}) });
    });
    return;
  }
  const seen = NV_COPY_Q.get(k);
  if (!seen || Date.now() - seen.at > (seen.on ? NV_COPY_LIVE_MS : NV_COPY_MS) || Math.abs(seen.x - Number(q.x)) > 1e-6) return no(409, 'Not bet: that price is too old. Get the price again. Nothing was bought.');
  NV_COPY_Q.delete(k);   // one price, one buy
  if ((c.live && !seen.live) || (!seen.on && c.legs.some(L => !L.over && L.start > 0 && L.start <= Date.now()))) return no(409, 'Not bet: a game in it has started since that price. Get the price again. Nothing was bought.');
  said.live = seen.live; said.on = seen.on;
  if (seen.ev !== null && seen.ev >= 0 && !c.fv) return no(409, 'Not bet: our FV on it was lost since the price was shown. Get the price again. Nothing was bought.');
  const row = { legs: c.legs.map(L => ({ id: L.tk, yes: poly ? true : !L.no, sell: poly && L.no })) }, stale = () => (poly ? nvPposStale : nvKposStale)(acct);
  nvBetTurn(acct, poly ? 'polymarket' : 'kalshi', row, end => {
    let done = false;
    const finish = (code, body) => { if (done) return; done = true; end(); res.status(code).json(body); };
    if (offNow()) return finish(409, { error: `${BK.name} betting is off: ${offNow()}` });
    nvPyAsk(argv('--buy'), { ms: BK.betS * 1000, env, input: Object.assign(said, { x: seen.x, min_x: nvBetMinX(seen.x), min_ev: seen.ev !== null && seen.ev >= 0 ? 0 : -1 }) }, A => {
      const maybe = `The bet may or may not have gone in: look at your ${BK.name} positions before trying again.`, r = A.r;
      stale();
      if (A.start) return finish(502, { error: 'Could not start: ' + A.start + '. Nothing was bought.' });
      if (A.timeout) return finish(504, { error: `No answer in ${BK.betS} seconds. ${maybe}` });
      if (!r) { console.log('[copy-bet] no answer', JSON.stringify({ book: q.book, t: q.t, err: A.err })); return finish(502, { error: (A.err || 'no answer') + '. ' + maybe }); }
      if (r.error || !r.bet) { console.log('[copy-bet] refused', JSON.stringify({ book: q.book, t: q.t, stake, why: r.error })); return finish(409, { error: r.error || 'no answer' }); }
      if (r.bet.side === 'no') {
        const wrong = `the last bet landed on the wrong side of the combo. Close it on ${BK.name}; the button stays off until this is fixed in the code.`;
        if (mem) KA.setBetOff(acct, wrong, poly ? 'polymarket' : undefined); else if (poly) NV_PBET.off = wrong; else NV_KBET.off = wrong;
      } else if (r.bet.side === 'yes' && !mem) { if (poly) NV_PBET.ok = true; else NV_KBET.ok = true; }
      if (!mem) (poly ? nvPbetSave : nvKbetSave)();
      nvLbRun(nvLbFor(acct), () => { const k = poly ? r.bet.combo && 'p:' + r.bet.combo : r.bet.ticker && 'k:' + r.bet.ticker; if (k) { nvLb().tags.copy[k] = Date.now(); nvTagSave(); } });   // (its Whale tag)
      console.log('[copy-bet]', JSON.stringify({ book: q.book, t: q.t, bet: r.bet, from: req.ip, ...(mem ? { who: acct.name } : {}) }));
      finish(200, { bet: r.bet, off: offNow() });
    });
  });
});
// GET /api/bettors/mine -> { bets: [{ book, t, legs, L, usd, pays, prot }], err: { kalshi, poly } }: the parlays the caller's own account holds, for "You have $100 at 1.88x" on every parlay listed
// (Max, 12-31: "If I have a bet, indicate it already with how much"; public/utils/mybets.js). The account's positions, so a bet made in the book's own app is in it. usd is after the fee.
// The read key (PAPER_READ_KEY, x-paper-key) opens this and GET /api/bettors as the owner sees them, so Claude can look at the page with real bets (Max, 12-31: "Yes"). Views alone:
// following and Copy bet are POSTs of their own, and take the passcodes only.
const nvPageKey = req => { const k = req.get('x-paper-key'); return PAPER_READ_KEY.length >= 16 && !!k && nvSame(k, PAPER_READ_KEY); };
const nvMineOut = (book, list) => (list || []).filter(h => h.contracts > 0 && h.cost > 0).map(h => ({ book, t: h.ticker, legs: (h.legs || []).map(L => (L.side === 'no' ? '-' : '') + L.id), usd: Math.round((h.cost + (Number(h.fees) || 0)) * 100) / 100, pays: h.contracts, prot: (h.legs || []).some(L => L.prot),
  L: book === 'poly' ? (h.legs || []).map(L => ({ text: POLY_LEG.words((L.side === 'no' ? '-' : '') + L.id, L.said || ''), lg: POLY_LEG.tag(L.id, L.lg) })) : PARLAY_LEGS(h.title, (h.legs || []).map(L => (L.side === 'no' ? '-' : '') + L.id).join(','), nvGameNames()).map(x => ({ text: x.text, lg: x.lg })) }));   // L: its legs' words, for the same parlay in another version or on the other book
// ?sync=1, as a page is opened or come back to: Novig's and ProphetX's bets read again from Pikkit, at most once a minute, in the background (Max, 1-1: "Make sure this would get pickuped
// after a refresh"). Never on a timer (Max, 12-8: "i rather tell it when to refresh"). syncing: it is under way, so ask again shortly.
function nvMineSync(acct, ask) {
  const lb = nvLbFor(acct); if (!lb) return false;
  return nvLbRun(lb, () => {
    const pk = nvLb().pikkit; if (!pk || !NV_LEDGER_FILE || nvPkDownState()) return false;
    if (ask && !nvLb().pkBusy && !(pk.synced && Date.now() - pk.synced < 60000)) nvPikkitSyncRun().catch(e => console.log('[pikkit] not synced' + nvPkWho() + ': ' + e.message));
    return !!nvLb().pkBusy;
  });
}
app.get('/api/bettors/mine', async (req, res) => {
  const look = nvPageKey(req);
  res.set('Cache-Control', 'no-store');
  if (!look && !nvBetsAuth(req, res)) return;
  const acct = look ? KA.owner : nvKalshiAuth(req, res);
  if (!acct) return;
  const mem = !acct.owner, poly = mem ? KA.hasPoly(acct) : nvPolyKeyed(), ttl = nvPosTtl(req);
  const syncing = nvMineSync(acct, req.query.sync === '1');
  const [, P] = await Promise.all([nvKposRead(acct, ttl), poly ? (mem ? nvPposReadM(acct, ttl) : nvPposRead(ttl).then(() => NV_PPOS)) : null]), K = nvKposOf(acct);
  res.json({ bets: nvMineOut('kalshi', K.list).concat(P ? nvMineOut('poly', P.list) : [], nvMinePikkit(acct)), syncing, err: { kalshi: !!K.error, poly: !!(P && P.error) } });
});
// A listed parlay's legs as Novig's outcome ids, for the Bet on Novig button (novigLegs.js; Max, 1-2: "Can we have a bet on novig button where it opens it up in Novig?"): { ids } where Novig has every
// leg, { miss } with the words of the ones it has not. Novig's public catalog alone is read (ten minutes kept); no bet and no price is asked for. legs: [[ticker, words, league, start], ...]
const NV_NOVIGLEGS = require('./novigLegs.js').create({ norm: nvNorm, get: async p => { const r = await fetch((process.env.NOVIG_HOST || 'https://api.novig.com') + '/v3/public/catalog/' + p, { headers: { Accept: 'application/json', 'User-Agent': 'nba-sgp-fv' }, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error('Novig answered ' + r.status); return r.json(); } });
app.get('/api/bettors/novig', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!nvPageKey(req) && !nvBetsAuth(req, res)) return;
  let l = null; try { l = JSON.parse(String(req.query.legs || '')); } catch (_) {}
  if (!Array.isArray(l) || !l.length || l.length > 30 || !l.every(x => Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'string' && x[0].length < 120 && x[1].length < 160)) return res.status(400).json({ error: 'which legs?' });
  const L = l.map(x => ({ text: x[1], lg: String(x[2] || ''), start: Number(x[3]) || 0, day: require('./public/utils/mybets.js').day(x[0]) }));
  const games = nvBetGames([{ book: req.query.book === 'poly' ? 'poly' : 'kalshi', lk: l.map(x => x[0]).join(','), L }]);
  try { res.json(await NV_NOVIGLEGS.find(L, games)); } catch (e) { console.log('[novig legs] ' + e.message); res.status(502).json({ error: 'Novig could not be read' }); }
});
// A bettor's letter grade off the money alone (bettorGrade.js). Shown only. "Wait": the first read after a restart is not in, so how many parlays have finished is not known.
const nvGradeOf = (book, id, r) => { if (r && !NV_BETVIEW.scored()) return { g: 'Wait', n: 0 }; const b = NV_BETTORS.j && NV_BETTORS.j.books && NV_BETTORS.j.books[book]; return require('./bettorGrade').of(r, NV_BETVIEW.scoreOf(book + '/' + id), b && b.started ? (Date.now() / 1000 - b.started) / 86400 : 1); };
const nvScoreWith = (s, tot) => s && tot && tot.best > (s.best || 0) ? Object.assign({}, s, { best: tot.best }) : s;   // (the best win the totals know of: a cash-out's, or one just over)
const nvBettorList = () => { const B = NV_BETTORS; return B.j && Date.now() - B.at <= 60000 ? Promise.resolve() : B.reading || (B.reading = nvBettorsRun(['--list']).then(j => { B.j = j; B.at = Date.now(); }).finally(() => { B.reading = null; })); };
const nvLean = s => { if (!s) return s; const { sp, od, copy, ...x } = s; return x; };   // (the list has no use for the splits)
app.get('/api/bettors', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!NV_SCAN_KEY) return res.status(503).json({ error: 'scanner off' });
  let owner = nvPageKey(req);
  if (!owner) {
    const sc = nvCheck(req, 'scan');
    if (!sc.ok) return nvDeny(res, sc);
    const kc = nvCheck(req, 'kalshi');
    if (!kc.ok) return nvDeny(res, kc);
    owner = kc.acct.owner;
  }
  const { book, id, combo } = req.query, B = NV_BETTORS;
  try {
    if (req.query.view === 'open') {
      const v = NV_BETVIEW.view(owner), who = new Set(v.bets.map(b => b.book + '/' + b.id)), grades = {};
      nvBettorList().catch(() => {});   // (the grades are off the newest list read; the slips do not wait for it)
      for (const r of B.j ? B.j.rows.concat(B.j.rest || []) : []) if (who.has(r.book + '/' + r.id)) { const g = nvGradeOf(r.book, r.id, r); if (g && g.at) grades[r.book + '/' + r.id] = g.g; }
      return res.json(Object.assign({ on: nvBetViewOn() }, v, { scored: !nvBetViewOn() || NV_BETVIEW.scored(), grades, games: nvBetGames(v.bets.concat(v.legs.map(g => ({ book: /^-?KX/.test(g.tks[0]) ? 'kalshi' : 'poly', lk: g.tks[0], L: [g] })))) })); }
    if (req.query.view === 'live') {
      if (!nvBetViewOn() || process.env.WHALE_LIVE_FV === '0') return res.json({ off: true, fv: {}, why: {} });
      return res.json(await NV_WHALEFV.of(NV_BETVIEW.liveOnes(1000, String(req.query.w || '').split(',').slice(0, 20))));
    }
    if (combo !== undefined) {   // who bet one parlay, for the Parlays tab (Max, 12-31: "If i click this, let me go see the bettors profile")
      if (!['kalshi', 'poly'].includes(book) || !/^[A-Za-z0-9][A-Za-z0-9._-]{2,150}$/.test(combo)) return res.status(400).json({ error: 'No such parlay.' });
      return res.json(await nvBettorsRun(['--combo', book, combo]));
    }
    if (id !== undefined) {
      if (!['kalshi', 'poly'].includes(book) || !/^[0-9a-f]{16}$/.test(id)) return res.status(400).json({ error: 'No such bettor.' });
      const [j, marks] = await Promise.all([nvBettorsRun(['--who', book, id]), nvBetViewOn() ? new Promise(done => nvPyAsk([path.join(NV_PY_DIR, 'bettor_fv.py'), '--marks', book, id], { input: {}, ms: 60000 }, a => done(a.r || []))) : []]);
      const mark = new Map(marks.map(m => [m.t + '|' + m.ts, m]));
      const pause = nvPieces();   // (a busy one has 400 parlays and more)
      for (const b of j.bets.concat(j.asks || [])) { const w = pause(); if (w) await w; const L = POLY_LEG.inOrder(b.L.map(x => Object.assign(nvBetLeg(book, x), { start: x.start, won: x.won, tk: (x.no ? '-' : '') + x.tk }))); b.lk = L.map(x => x.tk).join(','); b.L = L.map(({ tk, ...x }) => x); }
      for (const b of j.bets) { const m = mark.get(b.t + '|' + b.ts); if (m) { b.fv0 = m.fv0; b.fv1 = m.fv1; b.strong = m.strong; b.sure = m.sure; } }
      for (const b of j.bets) if (b.k > 0 && b.v === null && !b.sold) { const w = pause(); if (w) await w; const c = nvCopyOf(book, b.t); if (c.no) b.nocopy = b.price >= 0.95 ? 'it is all but certain' : Date.now() / 1000 - b.ts < 240 ? 'it just came in, so look again in a minute' : c.no; else b.copy = { fv: c.fv, live: c.on }; }
      { const both = NV_BETVIEW.bothSides(), paid = {}; for (const b of j.bets) if (b.k > 0) paid[b.t] = (paid[b.t] || 0) + b.cost;   // (the other side of a leg held too: a label, as in Big bets)
        const said = new Map();   // (a parlay bought in many pieces is looked up once, and the rest in pieces: a bettor with thousands open held the server 2.7 s, 1-2)
        for (const b of j.bets) if (b.k > 0 && b.v === null) { if (!said.has(b.t)) { const w = pause(); if (w) await w; said.set(b.t, both(book, b.t, id, paid[b.t], b.lk)); } const x = said.get(b.t); if (x) b.both = x; } }
      // The score when they cashed out (Max, 1-1: "what was the score or something"): the newest twelve cash-outs, and the page does not wait on ESPN past four seconds.
      { const outs = j.bets.filter(b => b.k < 0 && b.ts && b.lk).sort((x, y) => y.ts - x.ts).slice(0, 12), S = require('./gameScore');
        await Promise.race([Promise.all(outs.map(async b => { const s = await S.at(b.lk.split(',').map(tk => ({ tk })), b.ts); if (s.length) b.scoreThen = s; })), new Promise(done => setTimeout(done, 4000))]); }
      j.games = nvBetGames(j.bets.concat(j.asks || []).map(b => ({ book, lk: b.lk, L: b.L })));
      return res.json(Object.assign(j, { score: nvScoreWith(NV_BETVIEW.scoreOf(book + '/' + id), j.tot), grade: nvGradeOf(book, id, j.tot), scored: !nvBetViewOn() || NV_BETVIEW.scored(), follow: owner ? NV_BETVIEW.follows().includes(book + '/' + id) : null }));
    }
    await nvBettorList();
    // (and the best graded of the others, so a sort by grade misses none of those)
    const { rest = [], ...list } = B.j, also = rest.map(r => [r, nvGradeOf(r.book, r.id, r)]).filter(x => x[1] && x[1].at).sort((a, b) => b[1].at - a[1].at).slice(0, 200).map(x => x[0]);
    res.json(Object.assign(list, { rows: list.rows.concat(also).map(r => Object.assign({}, r, { score: nvLean(NV_BETVIEW.scoreOf(r.book + '/' + r.id)), grade: nvGradeOf(r.book, r.id, r) })), scored: !nvBetViewOn() || NV_BETVIEW.scored(), follows: owner ? NV_BETVIEW.follows() : null }));
  } catch (e) { res.status(502).json({ error: e.message }); }
});
app.get('/api/parlays', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!NV_SCAN_KEY) return res.status(503).json({ error: 'scanner off' });
  const sc = nvCheck(req, 'scan');
  if (!sc.ok) return nvDeny(res, sc);
  const kc = nvCheck(req, 'kalshi');
  if (!kc.ok) return nvDeny(res, kc);
  if (!NV_PARLAY_URL) return res.status(503).json({ error: 'The parlay tracker is not set up: PARLAY_URL is not set on the server.' });
  await nvParlayRead();
  NV_PARLAYFV.looked = Date.now(); nvParlayFv();
  if (!NV_PARLAY.text) return res.status(502).json({ error: 'The parlay tracker did not answer: ' + NV_PARLAY.err });
  res.type('json').send(NV_PARLAY.text);   // (its own "through" says how old it is)
});
const PARLAY_LEGS = require('./public/utils/parlaylegs.js');   // a leg as the page has it: "Lakers -3.5"
const NV_PARLAY_WHY = { buys: 'Crowd parlay', usd: 'Big money parlay', one: 'One huge parlay bet' };
async function nvParlayPush() {
  await nvParlayRead();
  const j = NV_PARLAY.j, usd = v => '$' + Math.round(Number(v) || 0).toLocaleString('en-US');
  if (!j || !Array.isArray(j.alerts) || NV_PARLAY.err) return;
  for (const a of j.alerts) {
    const c = (j.combos || {})[a.t];
    if (!c || c.settle !== undefined || !(a.ts * 1000 > Date.now() - 15 * 60000) || !NV_PARLAY_WHY[a.kind]) continue;
    const what = a.kind === 'buys' ? Number(a.value).toLocaleString('en-US') + ' bets in an hour' : usd(a.value) + (a.kind === 'usd' ? ' in an hour' : ' at once');
    await NV_PUSH.tell(`${a.t}|${a.kind}|${a.level}`, { title: `${NV_PARLAY_WHY[a.kind]}: ${what}`, topic: 'parlay' + a.kind, url: '/?sport=parlays',
      body: `${c.legs || '?'} legs at ${(100 * c.price).toFixed(c.price < 0.1 ? 1 : 0)}¢ · ${((c.L || PARLAY_LEGS(c.title, c.tk, j.games)).map(l => l.text).join(' · ') || a.t).slice(0, 140)}` }, Math.max(1, Number(process.env.PARLAY_PUSH_HOUR) || 4));
  }
}
if (NV_PARLAY_URL && process.env.PARLAY_FV !== '0') setInterval(() => { nvParlayRead().then(nvParlayFv).catch(e => console.warn('[parlays] ' + e.message)); }, 60 * 1000).unref();
if (NV_PARLAY_URL && String(process.env.PARLAY_PUSH || '').trim() !== '0')
  setInterval(() => { nvParlayPush().catch(e => console.warn('[parlays] ' + e.message)); }, 60 * 1000).unref();

// The Live FVs tab's pick-two pricer (Max, 12-16: "Can we add something somewhere where I can select 2 legs and it
// prices out FV?"). Two legs off the tab's list (key#side), each at its fair now (nvLiveFv's p), joined at an r:
//   the page's own r where Max typed one (r=);
//   else 0 where the two are in different games (nothing ties them);
//   else the r a board slip with the two legs was priced at (legFair.pairR: the same slip, the same lines with a side
//   the other way, or the same two stats at other lines);
//   else, for one NBA player's two props, price.py's own r (game logs shrunk to his role, as the nba-sgp-fv skill);
//   else none: the page says so and asks for one.
// Then the joint (legFair.joint, the boards' copula), its fair odds, and at a payout (x=, decimal) the EV and the
// quarter-Kelly stake at the caller's unit (nvUnitOf). Read only: nothing is asked of a book and nothing is kept.
const NV_PAIR_PY = new Map();
const NV_PAIR_PY_STATS = new Set(['pts', 'reb', 'ast', 'tpm', 'stl', 'blk', 'stk']);
function nvPairPyR(A, B, done) {
  const am = p => { const a = p >= 0.5 ? -Math.round(100 * p / (1 - p)) : Math.round(100 * (1 - p) / p); return (a > 0 ? '+' : '') + a; };
  const leg = x => `${x.stat} ${x.side} ${x.line} odds ${am(x.side === 'under' ? 1 - x.p : x.p)}`;
  nvPyFile([path.join(NV_PY_DIR, 'price.py'), A.who, leg(A), leg(B)], { cwd: NV_PY_DIR, timeout: 20000 }, (err, out) => {
    const m = String(out || '').match(/^\s*r (\w+)-(\w+) ([+-]?\d*\.\d+) \(([^)]*)\)/m);
    if (err || !m) return done(null);
    // price.py's r is between the two stats' Overs; the copula's has a minus for an Over with an Under
    const r = Number(m[3]) * (A.side === B.side ? 1 : -1);
    done(Number.isFinite(r) ? { r, from: 'game logs', label: m[4] } : null);
  });
}
function nvPairFv(q, done, unit) {
  const sport = NV_LIVEFV_SPORTS.includes(q.sport) ? q.sport : 'nba';
  const legs = nvLiveFv(sport).legs || [];
  const find = id => legs.find(x => x.key + '#' + x.side === id);
  const A = find(String(q.a || '')), B = find(String(q.b || ''));
  if (!A || !B) return done({ error: 'That leg is not on the boards any more.' });
  if (A.key === B.key) return done({ error: 'Two sides of one line.' });
  if (!(A.p > 0 && A.p < 1) || !(B.p > 0 && B.p < 1)) return done({ error: 'A leg has no fair value now.' });
  const finish = R => {
    const out = { sport, a: { id: q.a, p: A.p, live: A.live }, b: { id: q.b, p: B.p, live: B.live }, indep: A.p * B.p, r: null, from: null };
    if (R) Object.assign(out, { r: R.r, from: R.from, label: R.label || '', board: R.board || '' });
    if (out.r == null) return done(out);
    const j = LEG_FAIR.joint(out.r, A.p, B.p);
    if (!(j > 0 && j < 1)) return done(out);
    const fair = j >= 0.5 ? -Math.round(100 * j / (1 - j)) : Math.round(100 * (1 - j) / j);
    Object.assign(out, { j, fair, fair_x: 1 / j });
    const x = Number(q.x);
    if (x > 1) {
      const b = x - 1, qk = Math.max(0, (j * b - (1 - j)) / b) * 0.25 * 100;
      Object.assign(out, { x, ev: j * x - 1, qk, wager: qk * (unit || NV_UNIT) });   // (the caller's unit: nvUnitOf)
    }
    done(out);
  };
  const typed = q.r != null && q.r !== '' ? Number(q.r) : NaN;
  if (Number.isFinite(typed) && Math.abs(typed) < 1) return finish({ r: typed, from: 'typed' });
  if (A.game && B.game && A.game !== B.game) return finish({ r: 0, from: 'other game' });
  const R = LEG_FAIR.pairR(nvLegItems(Date.now()), sport, q.a, q.b);
  if (R) return finish(R);
  if (sport === 'nba' && A.who && A.who === B.who && A.stat !== B.stat && NV_PAIR_PY_STATS.has(A.stat) && NV_PAIR_PY_STATS.has(B.stat) &&
      A.side !== 'x' && B.side !== 'x') {
    // kept 5 minutes a pair (the page asks again every few seconds while two legs are picked; the r barely moves
    // with the legs' prices)
    const ck = q.a + '|' + q.b + '|' + Math.round(A.p * 50) + '|' + Math.round(B.p * 50), had = NV_PAIR_PY.get(ck);
    if (had && Date.now() - had.at < 300000) return finish(had.R);
    return nvPairPyR(A, B, R => { if (NV_PAIR_PY.size > 500) NV_PAIR_PY.clear(); NV_PAIR_PY.set(ck, { at: Date.now(), R }); finish(R); });
  }
  finish(null);
}
app.get('/api/nba/pair-fv', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!NV_SCAN_KEY) return res.status(503).json({ error: 'scanner off' });
  const sc = nvCheck(req, 'scan');
  if (!sc.ok) return nvDeny(res, sc);
  const kc = nvCheck(req, 'kalshi');
  if (!kc.ok) return nvDeny(res, kc);
  try { nvPairFv(req.query, out => res.status(out.error ? 400 : 200).json(out), nvUnitOf(kc.acct)); }
  catch (e) { console.log('[pair-fv] ' + e.message); res.status(500).json({ error: e.message }); }
});
// GET /api/nba/novig-slips?sport=nfl&game=SF: the Novig boards' slips of a sport whose games have not started, each at its
// legs' newest reads (nvLegFresh): its legs (Novig's outcome ids), joint fair chance j, r, the price it was last asked
// at and when. For the promo finder (.claude/skills/novig-promo/promo.py; Max, 12-17: "novig just added promos. want to
// make a project to help me find plays for it"), which asks Novig for today's price itself. The read key reads it, as
// Live FVs, or both passcodes. A read: no quote is asked, nothing is bet, nothing is stored.
function nvNovigSlips(sport, game) {
  const now = Date.now(), out = [], want = String(game || '').toUpperCase().split(/[^A-Z0-9]+/).filter(t => t && t !== 'AT' && t !== 'VS');
  for (const it of nvLegItems(now)) {
    if (it.sport !== sport || it.wide || it.book !== 'novig' || !it.row || !Array.isArray(it.row.legs) || it.row.legs.length < 2) continue;
    const row = nvLegFresh(it.league, it.row), j = Number(row.j);
    if (!(j > 0 && j < 1)) continue;
    const g = typeof row.game === 'string' && / @ /.test(row.game) ? row.game : / @ /.test(String(row.player || '')) ? String(row.player) : '';
    const hay = (g + ' ' + String(row.team || '')).toUpperCase().split(/[^A-Z0-9]+/);
    if (want.length && !want.some(t => hay.includes(t))) continue;
    out.push({ board: it.league, label: String(row.label || ''), game: g, team: String(row.team || ''), starts: Number(row.starts) || 0,
               kind: row.build || row.kind || '', r: Number.isFinite(Number(row.r)) ? Number(row.r) : null, j,
               x: Number(row.slip_x) || null, ev: Number.isFinite(Number(row.ev)) ? Number(row.ev) : null, at: Number(row.at) || null,
               legs: row.legs.map((L, i) => { const k = L.from == null ? LEG_FAIR.legKey(sport, L, row, i) : null;
                 return { id: L.id || null, key: k, side: k ? LEG_FAIR.keySide(k, L) : (L.side || null), who: LEG_FAIR.legPlayer(L, row, i) || '',
                          text: String(L.text || ''), stat: String(L.stat || ''), line: Number(L.line), p: Number(L.p) }; }) });
  }
  return { now: now / 1000, sport, slips: out };
}
app.get('/api/nba/novig-slips', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!NV_SCAN_KEY) return res.status(503).json({ error: 'scanner off' });
  const rk = req.get('x-paper-key');
  if (!(PAPER_READ_KEY.length >= 16 && rk && nvSame(rk, PAPER_READ_KEY))) {
    const sc = nvCheck(req, 'scan');
    if (!sc.ok) return nvDeny(res, sc);
    const kc = nvCheck(req, 'kalshi');
    if (!kc.ok) return nvDeny(res, kc);
  }
  const sport = NV_LIVEFV_SPORTS.includes(req.query.sport) ? req.query.sport : 'nba';
  try { res.json(nvNovigSlips(sport, req.query.game)); } catch (e) { console.log('[novig-slips] ' + e.message); res.status(500).json({ error: e.message }); }
});
// Each book's pass on Compare: the run in its slot, if it is one of this sport's.
function nvBestRuns(sp, wide) {
  return { novig: () => (NV_RUN && sp.novig.some(l => NV_RUN.key === `${l}:${wide ? 1 : 0}`) ? NV_RUN : null),
           kalshi: () => (sp.kalshi && kRun(sp.kalshi) && (kRun(sp.kalshi).keys || [kRun(sp.kalshi).key]).some(k => nvTabBoards(sp.kalshi).includes(k.split(':')[0])) ? kRun(sp.kalshi) : null),
           polymarket: () => (sp.polymarket && kRun(sp.polymarket) && (kRun(sp.polymarket).keys || [kRun(sp.polymarket).key]).some(k => nvTabBoards(sp.polymarket).includes(k.split(':')[0])) ? kRun(sp.polymarket) : null),
           prophetx: () => (sp.prophetx && kRun(sp.prophetx) && kRun(sp.prophetx).key === `${sp.prophetx}:${wide ? 1 : 0}` ? kRun(sp.prophetx) : null) };
}
// Each book's chip on Compare for a sport: pricing now, busy with another board, its last pass.
function nvBestStatus(sp, wide, runs) {
  return NV_BOOKS4.filter(b => nvBestOf(sp, b).length).map(b => {
    const boards = nvBestOf(sp, b);
    const R = runs[b](), slot = b === 'novig' ? NV_RUN : kRun(sp[b]);
    // (a wide read: each board's newer pass of the two, as the book tabs' chips: nvViewEnd; a book pricing now, its own)
    const Bs = boards.map(l => { const B = NV_BOARDS.get(`${l}:${wide ? 1 : 0}`) || {}; return wide && !R ? Object.assign({}, B, nvViewEnd(l, wide, B)) : B; });
    return { book: b, scanning: !!R, mine: !!(R && R.prio), busy: !R && slot ? slot.key.split(':')[0] : null,
             after: NV_RESUME[b].length ? NV_RESUME[b][0].key.split(':')[0] : null,   // what it goes back to after Compare's pass
             done: Bs.reduce((t, B) => t + (B.done || 0), 0), total: Bs.reduce((t, B) => t + (B.total || 0), 0),
             finished: Math.max(0, ...Bs.map(B => B.finished || 0)), error: Bs.map(B => B.error).find(Boolean) || null };
  });
}
// Compare's All tab (Max, 12-17: "On compare tab, add an all button like the other tabs have"): every sport's Compare
// rows in one list, each row with its sport (the page draws each by its own). Read only, as the book tabs' All: no
// Fetch or Clear all here, those stay on each sport's tab. A book's chip is its chips across the sports put together:
// pricing if it prices any of them, its newest pass.
async function nvBestAll(wide, now, q, idx) {
  let rows = [], out = 0, old = 0;
  const per = new Map();
  for (const sport of Object.keys(NV_BEST)) {
    const sp = NV_BEST[sport], got = await nvBestPieces(sport, wide, now, q, idx);
    for (const r of got.rows) r.sport = sport;
    rows = rows.concat(got.rows); out += got.out; old += got.old;
    for (const s of nvBestStatus(sp, wide, nvBestRuns(sp, wide))) { if (!per.has(s.book)) per.set(s.book, []); per.get(s.book).push(s); }
  }
  const status = NV_BOOKS4.filter(b => per.has(b)).map(b => {
    const ss = per.get(b), R = ss.find(s => s.scanning);
    return { book: b, scanning: !!R, mine: false, busy: R ? null : ss.every(s => s.busy) ? ss[0].busy : null, after: R ? R.after : null,
             done: R ? R.done : 0, total: R ? R.total : 0,
             finished: Math.max(0, ...ss.map(s => s.finished || 0)), error: ss.every(s => s.error) ? ss[0].error : null };
  });
  return { rows, out, old, status, books: NV_BOOKS4.filter(b => per.has(b)) };
}
app.get('/api/nba/best', (req, res, next) => { nvBestRead(req, res).catch(next); });
async function nvBestRead(req, res) {
  res.set('Cache-Control', 'no-store');
  if (!NV_SCAN_KEY) return res.status(503).json({ error: 'scanner off' });
  const sc = nvCheck(req, 'scan');
  if (!sc.ok) return nvDeny(res, sc);
  const kc = nvCheck(req, 'kalshi');
  if (!kc.ok) return nvDeny(res, kc);
  const acct = kc.acct, grp = KA.count() > 0;
  const wide0 = req.query.wide === '1';
  if (req.query.sport === 'all') {   // Compare's All tab: every sport, read only (nvBestAll)
    nvOutRefresh();
    const A = await nvBestAll(wide0, Date.now(), String(req.query.q || '').trim().toLowerCase().slice(0, 80), req.legIdx);
    return res.json({ now: Date.now(), sport: 'all', wide: wide0, books: A.books, rows: A.rows, out: A.out, old: A.old, oldH: NV_BEST_OLD_H, status: A.status, started: [], rescan: nvRescanState(), late: nvLateNow() });
  }
  const sport = NV_BEST[req.query.sport] ? req.query.sport : 'nba', sp = NV_BEST[sport], wide = req.query.wide === '1', now = Date.now();
  // the injury report, read again here too (Max, 12-3: "Injuries isn't coming in": Harden questionable, no GTD on Compare,
  // which never asked for ESPN's list, so it was whatever another tab or Auto-scan last read)
  nvOutRefresh();
  const runs = nvBestRuns(sp, wide);
  const has = b => nvBestOf(sp, b).length > 0;   // the books with a board for this sport
  // Stop: the passes Compare's Fetch started end (Auto-scan's own pass on this sport runs on), and each book goes back
  // to what it was doing before the Fetch (nvResume). A Kalshi group: only the starter's or the owner's.
  if (req.query.stop === '1') for (const b of NV_BOOKS4) { const R = runs[b](); if (R && R.prio && nvMayStop(R, acct)) R.stop(); }
  const started = [], held = {};
  if (req.query.now === '1') {
    // Compare's Fetch goes first on all four books (Max, 12-4: "I want all 4 to stop what they are doing and do nba,
    // then go back to what they were doing"): a book busy with another board (Auto-scan's or a Fetch's) is stopped,
    // and that pass is kept to start again (from the top) once Compare's pass there ends. A book already on this
    // sport's boards is left to finish. A Kalshi group: someone else's own Fetch is not put aside (only Auto-scan's,
    // the caller's, or anything for the owner); that book is said to be busy (held) and its board is left as it is.
    const mayTake = book => { const R = nvSlotRun(book); return !R || R.auto || nvMayStop(R, acct); };   // (Auto-scan's pass is always put aside: it comes back after)
    const take = book => { const R = nvSlotRun(book); if (R) { nvStash(book, R); R.stop(); } };
    const mark = book => { const R = nvSlotRun(book); if (R) { R.prio = sport; if (grp) R.by = acct.id; } };
    const by = grp ? { by: acct } : null;
    if (!runs.novig()) { if (mayTake('novig')) { take('novig'); startNovigScan(sp.novig[0], wide, [], false, 0, 0, by); mark('novig'); started.push('novig'); } else held.novig = KA.nameOf(nvSlotRun('novig').by); }
    // (a member of a Kalshi group starts Polymarket only with a Polymarket key of their own in the group)
    // (a tab of one board, Kalshi CBB or NHL, is split between the pooled keys as a group's is: startKalshiGroup)
    for (const b of ['kalshi', 'polymarket']) if (has(b) && !runs[b]() && !(b === 'polymarket' && grp && !acct.owner && !KA.hasPoly(acct))) {
      if (!mayTake(b)) { held[b] = KA.nameOf(nvSlotRun(b).by); continue; }
      take(b);
      for (const l of nvTabBoards(sp[b])) { const B = nvBoard(`${l}:${wide ? 1 : 0}`); nvPassClear(`${l}:${wide ? 1 : 0}`, B); }
      startKalshiGroup(sp[b], wide, false, by); mark(b); started.push(b);
    }
    if (has('prophetx') && !runs.prophetx()) { if (mayTake('prophetx')) { take('prophetx'); startNovigScan(sp.prophetx, wide, [], false, 0, 0, by); mark('prophetx'); started.push('prophetx'); } else held.prophetx = KA.nameOf(nvSlotRun('prophetx').by); }
    nvSaveBoards();
  }
  const { rows, out, old } = await nvBestPieces(sport, wide, now, String(req.query.q || '').trim().toLowerCase().slice(0, 80), req.legIdx);
  const status = nvBestStatus(sp, wide, runs);
  res.json({ now, sport, wide, books: NV_BOOKS4.filter(has), rows, out, old, oldH: NV_BEST_OLD_H, status, started, rescan: nvRescanState(), late: nvLateNow(), ...(Object.keys(held).length ? { held } : {}) });   // held: a book busy with another member's Fetch (a Kalshi group)
}
// Synth (Max, 12-7: "Make a synth tab. Would need 2 columns with the 2 bets and then a 3rd showing the focused single vs
// FV of it ... It doesn't have to be the same book"): two slips the same but for one leg, Over on one and Under on the
// other, bet together as the legs they share (synth.js has the arithmetic). Each piece's price is its best book's, from
// the sport's Compare boards (each row's own price and the other books' kept prices: nvServe) and from the Synth tab's
// own Fetches (NV_SYNTH: a piece no board builds, asked of all four books by scan_books.py, as Fetch PM asks them).
// Nothing is bought here. Page: public/synth.html. Behind both passcodes, as Compare is.
const SYNTH = require('./synth');
const NV_SYNTH = new Map();   // SYNTH.sig -> { sport, player, team, starts, legs, books: { book: { x | why, at, ids?, combo?, url?, again? } } }
const NV_SYNTH_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'novig_synth.json') : null;
let NV_SYNTH_DIRTY = false;
try { for (const [s, m] of Object.entries(JSON.parse(fs.readFileSync(NV_SYNTH_FILE, 'utf8')))) NV_SYNTH.set(s, m); } catch (_) { /* none kept yet */ }
setInterval(() => {
  const now = Date.now();
  for (const [s, m] of NV_SYNTH) if ((m.starts && m.starts <= now) || Math.max(0, ...Object.values(m.books || {}).map(e => e.at || 0)) < now - 36 * 3600e3) { NV_SYNTH.delete(s); NV_SYNTH_DIRTY = true; }
  if (NV_SYNTH_DIRTY && NV_SYNTH_FILE) { NV_SYNTH_DIRTY = false; nvWriteWhole(NV_SYNTH_FILE, JSON.stringify(Object.fromEntries(NV_SYNTH))); }
}, 20 * 1000).unref();
// The sports Synth pairs, and their stats: one player's own props, which scan_books.py looks up on every book by name.
const nvSynthStats = sport => (sport === 'nba' ? NV_XPROPS : sport === 'nfl' ? NV_NFL_PROPS : null);
// Where a piece's price can be bet: Novig's slip link, Kalshi's combo, Polymarket's game page.
function nvSynthLink(book, e) {
  if (!e) return null;
  if (book === 'novig' && Array.isArray(e.ids) && e.ids.length && e.ids.every(i => NV_UUID.test(i || ''))) return '/n/' + e.ids.join(',');
  if (book === 'kalshi') return e.combo ? 'https://kalshi.com/s/m/' + String(e.combo).replace(/-([A-Z0-9]+)$/, '/$1') : e.url || null;   // the app's own share address, a phone and a computer (utils/fmt.js kalshiCombo)
  if (book === 'polymarket') return e.url || null;
  return null;
}
// Every two-leg, one-player slip of the sport on its Compare boards, and every piece the Synth tab has fetched, as
// synth.pairs reads them.
function nvSynthEntries(sport, now) {
  const sp = NV_BEST[sport], props = nvSynthStats(sport), by = new Map();
  if (!sp || !props) return [];
  const newer = (had, x) => !had || (x.x > 1 && !(had.x > 1)) || ((x.x > 1) === (had.x > 1) && (x.at || 0) > (had.at || 0));
  for (const league of nvBestBoards(sp)) {
    const B = NV_BOARDS.get(`${league}:0`), own = nvBook4(league);
    if (!B || !own) continue;
    for (const r of B.rows.values()) {
      if ((r.starts && r.starts <= now) || nvLong(league, r) || nvOut(league, r)) continue;
      const legs = r.legs || [], who = String(r.player || '');
      if (legs.length !== 2 || !who || who.includes(' + ') || ['mates', 'mate', 'game'].includes(r.kind)) continue;
      if (!legs.every(L => props.has(L.stat) && Number.isFinite(Number(L.line)) && !SYNTH.owner(L))) continue;
      const s = SYNTH.sig(nvNorm, who, r.starts, legs), f = nvServe(league, r, true), at = Math.round((r.at || 0) * 1000);
      const books = {};
      if (r.slip_x > 1) books[own] = { x: r.slip_x, at, ids: own === 'novig' ? legs.map(L => L.id) : undefined, combo: r.combo, url: r.url };
      for (const [b, e] of Object.entries(f.books || {})) if (e.x > 1 || e.why) books[b] = e;
      const e = by.get(s) || { sig: s, books: {}, rows: [] };
      if (!e.legs || at > (e.at || 0)) Object.assign(e, { player: who, team: r.team || '', starts: r.starts || 0, legs: f.legs, j: f.j, at, gtd: f.gtd || null });
      for (const [b, x] of Object.entries(books)) if (newer(e.books[b], x)) e.books[b] = x;
      e.rows.push({ league, key: r.key });
      by.set(s, e);
    }
  }
  for (const [s, m] of NV_SYNTH) {
    if (m.sport !== sport || (m.starts && m.starts <= now)) continue;
    const e = by.get(s);
    if (e) { for (const [b, x] of Object.entries(m.books || {})) if (newer(e.books[b], x)) e.books[b] = x; }
    else by.set(s, { sig: s, player: m.player, team: m.team || '', starts: m.starts || 0, legs: m.legs, j: null, books: Object.assign({}, m.books), rows: [], fetched: true });
  }
  return [...by.values()];
}
const nvSynthPairs = (sport, now) => SYNTH.pairs(nvSynthEntries(sport, now), { norm: nvNorm, now, oldMs: NV_BEST_OLD_H * 3600e3 });
// The Fetches: pairs queued and asked one after another (both pieces at once, on all four books), so a run goes on with
// the phone locked, as Compare's rescans do. One at a time with Fetch PM (NV_BFETCH), and the scans make way (nvHold).
let NV_SYNTH_RUN = null;   // { sport, items: [pair key], i, cur, ok, fail, why: [], started, done, stop, acct }
const NV_SYNTH_MAX = 20;
function nvSynthState() {
  const R = NV_SYNTH_RUN;
  if (!R || (R.done && Date.now() - R.done > 10 * 60000)) return null;
  return { sport: R.sport, total: R.items.length, i: R.i, ok: R.ok, fail: R.fail, why: R.why.slice(-3), cur: R.cur, done: R.done || null,
           queued: R.done ? [] : R.items.slice(R.i + (R.cur ? 1 : 0)), by: KA.count() && R.acct ? KA.nameOf(R.acct.id) : null };
}
function nvSynthNext() {
  const R = NV_SYNTH_RUN;
  if (!R || R.done) return;
  if (R.stop || R.i >= R.items.length) { R.done = Date.now(); R.cur = null; console.log(`[synth] ${R.ok} fetched, ${R.fail} not${R.stop ? ' (stopped)' : ''}`); return; }
  if (NV_BFETCH) { R.cur = null; return setTimeout(nvSynthNext, 2000); }   // a Fetch PM goes first
  const key = R.items[R.i];
  R.cur = key;
  nvSynthFetch(R.sport, key, R.acct, why => {
    if (why) { R.fail++; R.why.push(why); } else R.ok++;
    R.i++; R.cur = null;
    setTimeout(nvSynthNext, 300);
  });
}
// One pair's two pieces, each asked of every book (scan_books.py, as Fetch PM asks the other books: by the player's
// name, stat, line and side). done(why or null).
function nvSynthFetch(sport, key, acct, done) {
  const P = nvSynthPairs(sport, Date.now()).find(p => p.key === key);
  if (!P) return done('that pair is no longer listed');
  if (P.starts && P.starts <= Date.now()) return done('the game has started');
  const PE = nvPriceEnv(acct), env = PE && PE.env;
  if (!env) return done('no key of the group can be read: add one again on the Group page');
  const ask = NV_BOOKS4.filter(b => !(KA.count() > 0 && !PE.p && b === 'polymarket'));
  NV_BFETCH = 'synth|' + key;
  nvHold(true);
  const procs = [];
  let over = false;
  const end = why => { if (over) return; over = true; clearTimeout(timer); procs.forEach(p => { try { p.kill(); } catch (_) {} }); NV_BFETCH = null; nvHold(false); done(why); };
  const timer = setTimeout(() => end('the books did not answer'), NV_HOLD_MS + 100 * 1000);
  const run = piece => new Promise(ok => {
    const row = { player: P.player, team: P.team, starts: P.starts, legs: piece.legs.map(L => ({ stat: L.stat, line: Number(L.line), side: SYNTH.sideOf(L) })) };
    // book "synth": no book's own markets are on these legs, so every book is looked up by name
    const proc = nvPyAsk([NV_BOOKS_PY], { env, input: { row, book: 'synth', league: sport, ask } }, A => {
      if (A.start) return ok({ piece, row, err: 'could not start: ' + A.start });
      const r = A.r;
      ok(r && r.books ? { piece, row, r } : { piece, row, err: A.err || 'no answer' });
    });
    if (proc) procs.push(proc);
  });
  setTimeout(() => {
    if (over) return;
    Promise.all([P.a, P.b].map(run)).then(outs => {
      if (over) return;
      const whys = [];
      for (const o of outs) {
        if (!o.r) { whys.push(o.err); continue; }
        const m = NV_SYNTH.get(o.piece.sig) || { sport, player: P.player, team: P.team, starts: P.starts, legs: o.row.legs, books: {} };
        for (const b of ask) {
          const e = o.r.books[b];
          if (!e) continue;
          const at = Math.round((e.at || Date.now() / 1000) * 1000);
          if (e.x > 1) m.books[b] = { x: e.x, at, ids: e.ids, combo: e.combo, url: e.url };
          else if (!(e.soft && m.books[b] && m.books[b].x > 1)) m.books[b] = Object.assign({ why: String(e.why || 'no price').slice(0, 200), at }, e.again ? { again: true } : {});
        }
        NV_SYNTH.set(o.piece.sig, m); NV_SYNTH_DIRTY = true;
        console.log(`[synth] ${P.player} ${o.row.legs.map(L => `${L.side} ${L.line} ${L.stat}`).join(' + ')}: ` +
          ask.map(b => b + ' = ' + (o.r.books[b] ? (o.r.books[b].x > 1 ? o.r.books[b].x.toFixed(2) + 'x' : String(o.r.books[b].why || 'no price')) : 'no answer')).join(' | '));
      }
      end(whys.length === outs.length ? `${P.player}: ${whys[0]}` : null);
    }).catch(e => end('the fetch stopped: ' + String((e && e.message) || e).slice(0, 160)));
  }, NV_HOLD_MS);
}
// The tab is the owner's alone (Max, 12-7: "Keep this tab owner only"): a Kalshi group member's passcode is refused. With
// no member, the Kalshi passcode is the owner's, as everywhere.
const NV_SYNTH_OWNER = 'The Synth tab is the owner\'s only.';
const nvSynthMay = acct => !KA.count() || !!(acct && acct.owner);
app.get('/api/nba/synth', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!NV_SCAN_KEY) return res.status(503).json({ error: 'scanner off' });
  const sc = nvCheck(req, 'scan');
  if (!sc.ok) return nvDeny(res, sc);
  const kc = nvCheck(req, 'kalshi');
  if (!kc.ok) return nvDeny(res, kc);
  if (!nvSynthMay(kc.acct)) return res.status(403).json({ error: NV_SYNTH_OWNER });
  const sport = nvSynthStats(req.query.sport) ? req.query.sport : 'nba', now = Date.now();
  nvOutRefresh();
  const piece = x => ({ sig: x.sig, side: x.side, have: x.have, j: x.j, fair: x.fair, legs: x.legs,
    books: Object.fromEntries(Object.entries(x.books).map(([b, e]) => [b, e.x > 1 ? { x: e.x, at: e.at, link: nvSynthLink(b, e) } : { why: e.why, at: e.at, again: e.again || undefined }])),
    best: x.best ? { book: x.best.book, x: x.best.x, at: x.best.at, link: nvSynthLink(x.best.book, x.best) } : null });
  const rows = nvSynthPairs(sport, now).map(p => Object.assign({}, p, { a: piece(p.a), b: piece(p.b) }));
  res.json({ now, sport, books: NV_BOOKS4.filter(b => nvBestOf(NV_BEST[sport], b).length), rows, run: nvSynthState(), oldH: NV_BEST_OLD_H });
});
// POST /api/nba/synth-fetch { sport, keys: [pair key] } queues pairs (a run already going takes them at its end);
// { stop: true } ends the run after the pair being asked. The same passcodes as Fetch PM.
app.post('/api/nba/synth-fetch', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const k0 = nvCheck(req, 'kalshi'), kc = k0.ok ? k0 : nvCheck(req, 'kalshi', false, 'X-Kalshi-Peek');
  if (!kc.ok) return nvDeny(res, kc);
  if (!nvSynthMay(kc.acct)) return res.status(403).json({ error: NV_SYNTH_OWNER });
  const b = req.body || {}, acct = kc.acct || KA.owner;
  if (b.stop) { if (NV_SYNTH_RUN && !NV_SYNTH_RUN.done) NV_SYNTH_RUN.stop = true; return res.json({ run: nvSynthState() }); }
  const sport = nvSynthStats(b.sport) ? b.sport : null;
  const keys = Array.isArray(b.keys) ? b.keys.map(String).filter(k => k && k.length < 300).slice(0, NV_SYNTH_MAX) : [];
  if (!sport || !keys.length) return res.status(400).json({ error: 'no pairs to fetch' });
  const R = NV_SYNTH_RUN;
  if (R && !R.done && R.sport === sport) {
    const have = new Set(R.items.slice(R.i));
    for (const k of keys) if (!have.has(k) && R.items.length - R.i < NV_SYNTH_MAX) R.items.push(k);
    return res.json({ run: nvSynthState() });
  }
  if (R && !R.done) return res.status(409).json({ error: `Synth is fetching ${R.sport.toUpperCase()} pairs: wait for it or stop it` });
  NV_SYNTH_RUN = { sport, items: [...new Set(keys)], i: 0, cur: null, ok: 0, fail: 0, why: [], started: Date.now(), done: 0, stop: false, acct };
  nvSynthNext();
  res.json({ run: nvSynthState() });
});

// The boards the All tab gathers (NHL Lines is hidden and left out).
// NHL is in since 12-7 (Max: "Add nhl to the Novig tab").
const NV_ALL_BOARDS = ['nba', 'nfl', 'nhl', 'soccer', 'cbb', 'cfb', 'kalshinbaall', 'kalshinfl', 'kalshinflline', 'kalshinfltri', 'kalshinflq1', 'kalshicbb', 'kalshicfb'];   // DK NBA's tab was removed 11-18
// Each other book's All tab (Max, 12-14: "Novig is a combined tab. Make the other 3 books have one as well"): the
// boards of that book's sport tabs in one list, as Novig's All is, in the order of its tabs. Like Novig's, it only
// reads: Fetch is on each sport's tab. The Fetch-only boards with no tab (Stl + Blk, the old NBA boards) are left out.
const NV_BOOK_ALLS = {
  kalshiall: ['kalshinbaall', 'kalshinfl', 'kalshinflline', 'kalshinfltri', 'kalshinflq1', 'kalshicbb', 'kalshicfb', 'kalshinhl', 'kalshisoccer'],
  kalshipolyall: ['kalshipolynbaall', 'kalshipolynfl', 'kalshipolynflline', 'kalshipolynfltri', 'kalshipolynflq1', 'kalshipolycbb', 'kalshipolycfb'],
  pxall: ['pxnba', 'pxnfl', 'pxnhl', 'pxcfb', 'pxcbb', 'pxsoccer'],
};

// GET /n/<outcome id,outcome id,...> — a slip's link into Novig, for the
// scanner's rows (and for alerts sent off the page). Novig's own app routes
// /events/<outcome ids> to the board with those legs on the slip (read from
// its web bundle 11-16: path 'events/:orderslip_outcomes?/:partner_id?/:amount?',
// link prefixes novigapp:// and novig.onelink.me/JHQQ). A computer goes
// straight to novig.com. A phone gets a page with a button to the app, by
// Novig's universal-link address (novig.onelink.me/JHQQ/events/...: iOS opens
// the app on the tap without asking, Max 11-19), and one to novig.com. The
// page no longer opens novigapp:// by itself: that is what made Safari ask
// "Open this page in Novig?". Nothing here needs the
// passcode: the page only redirects, and takes nothing but outcome ids.
app.get('/n/:ids', (req, res) => {
  const ids = String(req.params.ids).split(',');
  if (ids.length > 8 || !ids.every(i => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(i))) return res.status(404).send('not a slip');
  const tail = 'events/' + ids.join(','), web = 'https://novig.com/' + tail;
  res.set('Cache-Control', 'no-store');
  if (!/iphone|ipad|ipod|android/i.test(req.get('User-Agent') || '')) return res.redirect(302, web);
  res.type('html').send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Open in Novig</title>
<style>body{margin:0;background:#0b0d10;color:#e8eaed;font:16px -apple-system,system-ui,sans-serif;display:flex;flex-direction:column;gap:14px;align-items:center;justify-content:center;height:100vh}
a{display:block;width:240px;text-align:center;padding:14px 0;border-radius:10px;text-decoration:none;font-weight:600}
.a{background:#179be7;color:#fff}.w{border:1px solid #3a3f47;color:#e8eaed}</style>
<a class="a" href="https://novig.onelink.me/JHQQ/${tail}">Open in the Novig app</a><a class="w" href="${web}">Open on novig.com</a><a class="w" href="/">Back to the scanner</a>`);
});

// GET /k/<combo ticker> — a Kalshi slip's built combo, in a browser (Max, 11-30). Kalshi's website
// opens kalshi.com/combos?marketTicker=<ticker> with the legs on the slip and a Buy Combo button; its
// phone app opens the same address on an empty combo builder, and a phone hands any kalshi.com link it
// is tapped on to the app. This address was a Discord message's second link for a day, to keep a phone in
// its browser. Nothing links here now (kalshi.com/s/m/<event>/<market> since 12-23, utils/fmt.js kalshiCombo);
// it is kept for the messages already sent. Needs no passcode: it only redirects, and takes nothing but a combo's
// ticker.
app.get('/k/:ticker', (req, res) => {
  const t = String(req.params.ticker).toUpperCase();
  if (!/^KXMVE[A-Z0-9-]{1,120}$/.test(t)) return res.status(404).send('not a combo');
  res.set('Cache-Control', 'no-store');
  res.redirect(302, 'https://kalshi.com/combos?marketTicker=' + t);
});

// The Scanner tab (Max, 12-4: "a scanner page where I turn what all 4 are scanning and if it's on auto"; "we can remove
// auto scan from individual pages"): the one place Auto-scan is switched, book by book, each with its own sports.
// GET: each book's switch and sports, what its slot is running, what Auto-scan runs next there, what waits to be
// resumed, and each of its sports' boards (last pass, error). POST { book, on?, sports?, stop?, tz? }: switch a book,
// pick its sports, or stop what its slot is running (and drop what was waiting to be resumed on it). Behind both
// passcodes, as Compare is.
function nvRunInfo(R, acct) {
  if (!R) return null;
  const keys = R.keys || [R.key], Bs = keys.map(k => NV_BOARDS.get(k) || {});
  return Object.assign({ league: R.key.split(':')[0], boards: keys.map(k => k.split(':')[0]), auto: !!R.auto, prio: R.prio || null, resumed: !!R.resumed,
           done: Bs.reduce((t, B) => t + (B.done || 0), 0), total: Bs.reduce((t, B) => t + (B.total || 0), 0),
           started: Math.max(0, ...Bs.map(B => B.started || 0)) },
           // a Kalshi group: whose Fetch it is, and whether the caller may stop it
           KA.count() ? { byName: R.by ? KA.nameOf(R.by) : null, canStop: nvMayStop(R, acct) } : {});
}
// A Kalshi group: a book's week across the pooled keys (as the scanner tabs' line), or null.
function nvPoolWeek(book) {
  if (!KA.count() || !NV_COMBO_CAP[book]) return null;
  const by = book === 'polymarket' ? nvCreated().byPoly : nvCreated().byAcct, pool = KA.pool(book === 'polymarket' ? nvPolyKeyed() : nvOwnerPooled(), book);
  return { created: pool.reduce((t, a) => t + (by[a.id] || 0), 0), cap: NV_COMBO_CAP[book] * pool.length, keys: pool.length };
}
function nvScannerState(acct) {
  const A = NV_AUTO, w = A.wide ? 1 : 0, now = Date.now(), cyc = nvCycleState();
  const books = NV_AUTO_BOOKS.map(book => {
    const R = nvSlotRun(book), on = nvAutoOn(book);
    const sports = NV_AUTO_SPORTS[book].map(sp => {
      const leagues = book === 'novig' ? NV_CYCLE_BOARDS.filter(b => NV_CYCLE_SPORT[b] === sp) : nvTabBoards(NV_CYCLE_MARKETS[book][sp]);
      return { sport: sp, picked: A.books[book].sports.includes(sp), tab: book === 'novig' ? null : NV_CYCLE_MARKETS[book][sp],
               boards: leagues.map(l => { const B = NV_BOARDS.get(`${l}:${w}`) || {};
                 return { league: l, started: B.started || 0, finished: B.finished || 0, stopped: B.stopped || 0, idle: B.idle || 0, rest: !!B.rest, error: B.error || null }; }) };
    });
    let next = null;
    if (on && !R && !NV_RESUME[book].length) {
      if (book === 'novig') { if (cyc.boards && cyc.boards.length) next = { league: cyc.next, in: cyc.wait }; }
      else {
        const t = nvCycleTabs(book).map(x => ({ league: x, in: Math.max(0, nvTabDue(x, A.wide).due) })).sort((a, b) => a.in - b.in)[0];
        if (t) next = t;
      }
    }
    const pw = nvPoolWeek(book);
    return Object.assign({ book, on, sports, all: NV_AUTO_SPORTS[book], running: nvRunInfo(R, acct), next, held: nvCycleHeld(book),
             created: book === 'kalshi' || book === 'polymarket' ? nvCreated()[book] : null, cap: NV_COMBO_CAP[book] || null,
             paused: book === 'polymarket' ? nvPolyPaused() || null : null,
             resume: NV_RESUME[book].map(e => ({ league: e.key.split(':')[0], auto: !!e.auto })) }, pw || {});
  });
  // me: a Kalshi group's caller (only the owner switches Auto-scan: it runs on everyone's keys)
  return Object.assign({ now, wide: A.wide, tz: A.tz, since: A.since, books, live: nvLiveStatus(),
    feeds: { kalshi: bookLiveStatus('kalshi'), polymarket: bookLiveStatus('polymarket'), prophetx: bookLiveStatus('prophetx') }, legs: nvLegRefreshState() },
    KA.count() && acct ? { me: { id: acct.id, name: acct.owner ? KA.owner.name : acct.name, owner: !!acct.owner } } : {});
}
// What a page can't show of the server's own trouble (12-28, Max: "Fix all"), for the verify skill:
//   feeds: seconds since a book's feed last got anything about a market (its status file's moved), null where it doesn't say
//   injuries: at, when ESPN's list was last taken; ok, whether the last read was good; n, the players out; err, its error
//   apart: legs where one book is 5c or more from the others (the minute refresh's count), null where it doesn't say
//   saveFail: the state file whose save has failed the longest; commit: the code running
function nvGuard() {
  const feeds = {}, injuries = {}, now = Date.now(), ap = NV_LEGLIVE.apart;
  for (const b of ['novig', 'kalshi', 'polymarket', 'prophetx']) {
    let m = 0;
    try { m = Number(JSON.parse(fs.readFileSync(path.join(NV_LIVE_DIR, `${b}_live_status.json`), 'utf8')).moved) || 0; } catch (_) { /* no feed */ }
    feeds[b] = { quiet: m > 0 ? Math.max(0, Math.round((now - m) / 1000)) : null };
  }
  for (const [lg, O] of Object.entries(NV_OUT)) injuries[lg] = { at: O.good || null, ok: O.good > 0 && !O.err, n: O.names.size, err: O.err };
  const bad = [...NV_SAVE_FAIL].sort((a, b) => a[1].at - b[1].at)[0];
  return { feeds, injuries, apart: Array.isArray(ap) ? ap.length : Number.isFinite(ap) ? ap : null,
           saveFail: bad ? { file: path.basename(bad[0]), why: bad[1].why, at: bad[1].at } : null, commit: NV_PRICING.commit };
}
// The verify skill's read (.claude/skills/verify): each book's boards, when each last finished and its error, whether
// Auto-scan has the book on, holds it or is pausing it. Behind the read key as Live FVs is, or both passcodes. A read:
// nothing is started.
app.get('/api/nba/health', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!NV_SCAN_KEY) return res.status(503).json({ error: 'scanner off' });
  const rk = req.get('x-paper-key');
  if (!(PAPER_READ_KEY.length >= 16 && rk && nvSame(rk, PAPER_READ_KEY))) {
    const sc = nvCheck(req, 'scan');
    if (!sc.ok) return nvDeny(res, sc);
    const kc = nvCheck(req, 'kalshi');
    if (!kc.ok) return nvDeny(res, kc);
  }
  const s = nvScannerState(null);
  res.json({ now: s.now, up: Math.round(process.uptime()), books: s.books.map(b => ({ book: b.book, on: b.on, running: !!b.running, held: b.held || null, paused: b.paused || null,
    boards: b.sports.flatMap(x => x.boards.map(o => ({ sport: x.sport, picked: x.picked, league: o.league, finished: o.finished, rest: o.rest, error: o.error }))) })), guard: nvGuard() });
});
app.get('/api/nba/scanner', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!NV_SCAN_KEY) return res.status(503).json({ error: 'scanner off' });
  const sc = nvCheck(req, 'scan');
  if (!sc.ok) return nvDeny(res, sc);
  const kc = nvCheck(req, 'kalshi');
  if (!kc.ok) return nvDeny(res, kc);
  res.json(nvScannerState(kc.acct));
});
app.post('/api/nba/scanner', (req, res) => {
  if (!NV_SCAN_KEY) return res.status(503).json({ error: 'scanner off' });
  const sc = nvCheck(req, 'scan');
  if (!sc.ok) return nvDeny(res, sc);
  const kc = nvCheck(req, 'kalshi');
  if (!kc.ok) return nvDeny(res, kc);
  const b = req.body || {}, book = String(b.book || '');
  if (!NV_AUTO_BOOKS.includes(book)) return res.status(400).json({ error: 'unknown book' });
  const acct = kc.acct;
  if (b.stop) {
    const R = nvSlotRun(book);
    // a Kalshi group: only the person who started the pass, or the owner (Auto-scan's: the owner)
    if (R && !nvMayStop(R, acct)) return res.status(403).json({ error: `${R.by ? KA.nameOf(R.by) + '’s' : 'Auto-scan’s'} pass: only ${R.by ? 'they or ' : ''}the owner can stop it.` });
    NV_RESUME[book] = [];
    if (R) R.stop();
    return res.json(nvScannerState(acct));
  }
  if (KA.count() && !acct.owner) return res.status(403).json({ error: 'Auto-scan runs on everyone’s keys: only the owner switches it and picks its sports.' });
  const cur = NV_AUTO.books[book];
  if (Array.isArray(b.sports)) cur.sports = NV_AUTO_SPORTS[book].filter(x => b.sports.includes(x));
  if (typeof b.on === 'boolean') cur.on = b.on;
  if (b.tz) NV_AUTO.tz = nvTz(b.tz);
  nvSaveCycle();
  nvAutoPrune();   // a book switched off, or a sport taken off: the pass Auto-scan began there stops
  nvCycleTick(true);
  res.json(nvScannerState(acct));
});

// Both passcodes, as the Scanner tab: the caller's account, or false with the refusal sent.
function nvBothAuth(req, res) {
  res.set('Cache-Control', 'no-store');
  if (!NV_SCAN_KEY) { res.status(503).json({ error: 'scanner off' }); return false; }
  const sc = nvCheck(req, 'scan');
  if (!sc.ok) return nvDeny(res, sc);
  const kc = nvCheck(req, 'kalshi');
  return kc.ok ? kc.acct : nvDeny(res, kc);
}
// GET /api/bets/history, /api/slips/history?days=: the database read back, to look at what was taken and how it went
// (Max, 12-7: "Can you get every trade?"). Reads only. Behind both passcodes, or PAPER_READ_KEY (16+ chars) in an
// x-paper-key header: a key that reads these and nothing else, for a look from outside the browser ("You may do it.
// Always.") (12-17: it also reads /api/nba/live-fv, for the wide scan.) The key and its header keep the name of the
// paper account, taken out 12-26: it is set on Railway and in the sessions that read the app.
//   bets: every real bet in the ledgers, every account's for the owner and the read key, a member's own for him
//   ({ acct, name, ... }; name: the group's name for the account).
//   others: the owner's bets outside the tool (12-29, Max: "connect Claude to the database so it can see all of my
//   bets"), for the owner and the read key alone; Bet history's total is his bets and these.
//   slips: every slip the scans priced and the box scores settled in the last days (7; at most 60), each board's last
//   reading before the start.
const PAPER_READ_KEY = process.env.PAPER_READ_KEY || '';
const nvHistory = read => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const k = req.get('x-paper-key');
  const byKey = PAPER_READ_KEY.length >= 16 && k && nvSame(k, PAPER_READ_KEY);
  const me = byKey ? null : nvBothAuth(req, res);
  if (!byKey && !me) return;
  if (!SCAN_DB.on) return res.status(503).json({ error: 'no database' });
  const h = await read(req, me);
  if (!h) return res.status(503).json({ error: 'the database did not answer' });
  res.json(Object.assign({ now: Date.now() }, h));
};
// bets: a group member is given his own account's alone. Every account's went to any member with both passcodes,
// where every other ledger route is the caller's own or the owner's (found 12-9). The owner and the read key: all.
app.get('/api/bets/history', nvHistory(async (req, me) => {
  const b = await SCAN_DB.betsHistory(), mine = me && KA.count() && !me.owner ? me.id : null;
  // others: the owner's bets the tool did not make (singles, parlays across games), kept in a file beside the ledger
  // (nvOthersOut). They are not in the database, so a day added up off `bets` alone is short of the page's.
  const others = mine ? undefined : nvLbRun(nvLbGet('owner'), nvOthersOut);
  // (tag: Scanner, Whale or Other, as My bets and Bet history show it: betTags.js)
  const tagged = (x, acct) => (acct === 'owner' || KA.byId(acct) ? nvLbRun(nvLbGet(acct), () => nvTagged(x)) : {});
  return b && { bets: b.filter(x => !mine || x.acct === mine).map(x => Object.assign({ name: KA.nameOf(x.acct) }, x, tagged(x, x.acct))), others: others && others.map(o => Object.assign({ words: nvWordsOnly(nvOtherWords(o)) }, o, tagged(o, 'owner'))) };
}));
app.get('/api/slips/history', nvHistory(async req => { const s = await SCAN_DB.slipsHistory(req.query.days, req.query.ago); return s && { slips: s }; }));
// GET /api/nhl/line-study?days=: nhlLineStudy.js's table and every pair in it (12-18). Reads only.
app.get('/api/nhl/line-study', nvHistory(async req => {
  const rows = await SCAN_DB.nhlLineRows(req.query.days);
  if (!rows) return null;
  const rd = f => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'public', 'data', f), 'utf8')); } catch (_) { return null; } };
  const tm = rd('nhl_teammate_correlations.json');
  return require('./nhlLineStudy').study(rows, rd('nhl_shift_shares.json'), tm && tm.skaters);
}));
// GET /api/builds/stats?days=7&lg=nba: each build's slips, +3% and +8% counts, average EV and results on each book
// (scanDb.buildStats; Max, 12-10: "Any other builds we should remove?"). Page: public/builds.html, from My bets.
// Each pricing version the readings carry: when it first and last ran, its commit and its files' hashes.
app.get('/api/pricing/versions', nvHistory(async () => { const v = await SCAN_DB.pricingVersions(); return v && { now: NV_PRICING.id, versions: v }; }));
app.get('/api/builds/stats', nvHistory(async req => { const b = await SCAN_DB.buildStats(req.query.days, req.query.lg); return b && { builds: b }; }));
// GET /api/calibration?days=14&lg=all: our chances against what happened (calibration.js; Max, 12-18: "What else can
// we add", "1) yes"): every slip the box scores settled, at its last reading before the start, by chance band, sport,
// build, legs, r and the EV shown; each leg by itself. Kept 10 minutes a window. Page: public/calibration.html, from My bets.
const NV_CALIB = new Map();   // days|lg -> { at, out }
app.get('/api/calibration', nvHistory(async req => {
  const days = Math.max(1, Math.min(60, Math.round(Number(req.query.days) || 14))), lg = String(req.query.lg || 'all').toLowerCase().replace(/[^a-z]/g, '') || 'all';
  const k = days + '|' + lg, had = NV_CALIB.get(k);
  if (had && Date.now() - had.at < 600000) return had.out;
  const rows = await SCAN_DB.calibRows(days, lg);
  if (!rows) return null;
  const out = Object.assign({ days, lg, first: rows.first || null }, require('./calibration').calibrate(rows));
  NV_CALIB.set(k, { at: Date.now(), out });
  return out;
}));
// GET /api/book-study?days=14: what the book study's record says (scanDb.bookStudyStats; reads only, as the routes above).
app.get('/api/book-study', nvHistory(async req => SCAN_DB.bookStudyStats(req.query.days)));
// GET /api/depth-study?days=14: the depth study's record, each started leg's last fairs before its start and 3 hours
// before (scanDb.depthStudyRows; 12-22, Max: "Fix and then do study"). Reads only, as the routes above.
app.get('/api/depth-study', nvHistory(async req => SCAN_DB.depthStudyRows(req.query.days)));
// GET /api/side-study?days=14&lg=nba: Overs against Unders, every prop line's fair at 8, 10, noon and 3 (Chicago) against its
// close (sideStudy.js, scanDb.sideStudyRows; 12-23, Max: "Can you see if unders or overs are sharper early in morning??").
// Kept 10 minutes a window. Reads only, as the routes above. Page: the end of public/calibration.html.
const NV_SIDES = new Map();   // days|lg -> { at, out }
app.get('/api/side-study', nvHistory(async req => {
  const days = Math.max(1, Math.min(30, Math.round(Number(req.query.days) || 14))), lg = String(req.query.lg || 'all').toLowerCase().replace(/[^a-z]/g, '') || 'all';
  const k = days + '|' + lg, had = NV_SIDES.get(k);
  if (had && Date.now() - had.at < 600000) return had.out;
  const rows = await SCAN_DB.sideStudyRows(days, lg);
  if (!rows) return null;
  const out = Object.assign({ days, lg }, require('./sideStudy').sideStudy(rows));
  NV_SIDES.set(k, { at: Date.now(), out });
  return out;
}));
// My bets on the scanner page are kept in each browser only (Max, 11-16:
// other people look at the scanner too). They used to be saved here and
// shown to every device with the passcode; that file is set aside at start.
// (renamed, not deleted, so the old list can be read back by hand if a device lost its copy)
if (NV_SCAN_FILE) require('fs').rename(path.join(path.dirname(NV_SCAN_FILE), 'novig_bets.json'), path.join(path.dirname(NV_SCAN_FILE), 'novig_bets.old.json'), () => {});
function nvBetsAuth(req, res) {
  res.set('Cache-Control', 'no-store');
  if (!NV_SCAN_KEY) { res.status(503).json({ error: 'scanner off' }); return false; }
  const c = nvCheck(req, 'scan');
  return c.ok || nvDeny(res, c);
}
// POST /api/nba/novig-requote { league, wide, key } — price one row of a
// board again (the refresh button on a row): the board's scanner --requote asks
// its book for a new price on that one slip. With the live leg refresh fresh
// (nvPriceOnly) the row is sent at its legs' newest reads with --price-only and
// nothing else is read; else the scanner re-reads the legs' books first, as
// before. One at a time; it may run beside a pass (one more quote inside Novig's per-IP limit).
let NV_REQUOTE = false;
// cb(error text or null, the new row, http status for the error)
// acct: the caller (a Kalshi group): a Kalshi or Polymarket row is asked on their key.
// opt: { reread } reads the legs again whatever the live refresh (nvPriceOnly; the Pikkit button).
function nvRequote(league, wide, key, cb, acct, opt) {
  const B = NV_BOARDS.get(`${league}:${wide ? 1 : 0}`), row = nvRowOf(league, wide, key);   // (a row since taken off: its kept copy, for a list someone is still reading)
  if (!row) return cb('that slip is no longer on the board', null, 404);
  const onKalshi = nvKalshi(league), onPx = nvPx(league);   // ProphetX too since 12-3 (Max: "dont treat any board different than the other")
  if (NV_OWN_SCRIPT[league] && !onKalshi && !onPx) return cb('one slip can\'t be re-priced on this board: press Fetch', null, 400);
  if (NV_REQUOTE) return cb('another slip is being refreshed', null, 429);
  NV_REQUOTE = true;
  const lg = NV_PY_LEAGUE(league);
  const po = nvPriceOnly(league, wide, row, opt);
  // the board's book's own script (NV_BOOKS: a Novig board's is scan.py)
  const BK = NV_BOOKS[nvBook4(league)];
  const args = [BK.script, '--requote', '--league', lg].concat(wide ? ['--max-spread', NV_WIDE_SPREAD] : [])
    .concat(po.on ? ['--price-only'] : []);
  console.log(`[requote] ${league} ${String(row.player || '')} · ${String(row.label || '')}: ` +
    (po.on ? `price only, the legs at the live refresh's reads (${Math.round(po.age)} s old)` : `legs read again (${po.why})`));
  let done = false;
  const finish = (why, r, code) => { if (done) return; done = true; NV_REQUOTE = false; cb(why, r, code); };
  // (a price-only ask: the group's pooled keys, nvPriceEnv)
  const PE = onKalshi ? nvPriceEnv(acct, nvPoly(league) ? null : row.via) : null, env = PE ? PE.env : process.env;
  if (!env) return finish('no key of the group can be read: add one again on the Group page', null, 409);
  if (KA.count() && nvPoly(league) && !PE.p) return finish('nobody in the group has added a Polymarket key', null, 409);
  // price only: the row as the Bet would get it (nvBetRow: its legs' newest reads, read_at stamped). What comes back is
  // stored as it is, so the stored row then starts from those reads (legFair moves a leg only to a newer read, and to a
  // value, not by a difference: a page read after it moves nothing twice).
  // price only: a leg with no newer read keeps its own read's time (read_at), so the stored row, whose "at" is now,
  // does not make an old read look new to the next ↻ (nvPriceOnly's NV_LEG_STALE_S)
  const keepAt = r => Object.assign({}, r, { legs: (r.legs || []).map(L => (L && typeof L === 'object' && !L.read_at && L.from == null
    ? Object.assign({}, L, { read_at: nvLegReadAt(L, row) }) : L)) });
  const began = Date.now() / 1000;
  nvPyAsk(args, { env, ms: 90 * 1000, input: po.on ? keepAt(nvBetRow(league, row)) : row }, A => {
    if (A.start) return finish('could not start: ' + A.start, null, 502);
    if (A.timeout) return finish(BK.name + ' did not answer', null, 504);
    const r = A.r;
    if (!r || r.error || !r.key) return finish((r && r.error) || A.err || 'no answer', null, r && r.error ? 409 : 502);   // the script's own refusal is not a gateway error
    r.type = 'row';
    // Novig's legs read again carry no time of their own (scan.refair; the other scanners stamp theirs): all of them
    // where the row says every leg was read (fv_at), else the ones that moved. Else a leg read now would count as old.
    if (!po.on && nvBook4(league) === 'novig' && Array.isArray(r.legs)) {
      const all = Number(r.fv_at) >= began - 1;
      r.legs = r.legs.map((L, i) => (L && L.from == null && (all || !(row.legs[i] && row.legs[i].p === L.p)) ? Object.assign({}, L, { read_at: began }) : L));
    }
    if (B && B.rows.has(r.key)) { if (KA.count() && PE) r.via = (nvPoly(league) ? PE.p : PE.k).id; B.rows.set(r.key, r); B.seen.add(r.key); nvSaveBoards(); }
    else { const g = NV_GONE.get(`${league}:${wide ? 1 : 0}|${r.key}`); if (g) g.row = r; }
    nvBookNote(league, r);
    nvAlert(league, wide, r);
    finish(null, r);
  });
}
// POST /api/nba/kalshi-bet { league, wide, key, stake, x } — the Bet button on
// a Kalshi row: scan_kalshi.py --bet re-prices the legs, asks Kalshi for
// `stake` dollars and accepts the best answer if the slip still pays within
// 1% of x (the price on the row) and is not under today's fair value. Needs
// both passcodes. Any number at once (nvBetTurn). There is no cap on a stake unless
// KALSHI_BET_MAX is set; it is $2 until one bet has been seen to land on the Yes side of
// the combo (the account's position is read after every bet); a bet seen on
// the No side turns the button off until the server is told otherwise.
// No cap on one bet (Max, 11-24: don't cap at $250): the page stakes a row's QK $. KALSHI_BET_MAX on the server, if set, is still a cap.
const NV_KBET_MAX = parseFloat(process.env.KALSHI_BET_MAX) >= 1 ? parseFloat(process.env.KALSHI_BET_MAX) : Infinity;
const NV_KBET_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'kalshi_bet_state.json') : null;
// ok: the button's side was seen right on the real exchange 11-16 (a $2 bet, $1.88 in, on the Yes side),
// so no $2 test is asked for any more. The position is still read after every bet.
let NV_KBET = { ok: true, off: '' };
// A Kalshi group: a member's bet is on their own key, and their Bet button's off switch is kept with them
// (kalshiAccounts setBetOff).
// Bets go at the same time, any number of them, on one player or game too (Max, 12-26: "Is there something preventing
// Kalshi from 2 bets at one time?", then "No. Open it all up"; until then one an account, the next turned away). Only a
// second bet of an account on the very same combo takes its turn: it goes in as soon as the first has ended, and is not
// turned away. Kalshi takes no second request on a combo that has one open, and a bet is told by its combo's position
// having grown, so two at once on one combo could each take the other's for its own.
const NV_BET_TURNS = new Map();   // account | book | the combo's legs -> the last bet's end (a promise)
function nvBetTurn(acct, book, row, run) {
  const legs = (row.legs || []).map(L => `${L.id}:${L.yes === false || L.sell ? 'n' : 'y'}`).sort().join('|');
  const k = `${acct.id}|${book}|${legs}`, before = NV_BET_TURNS.get(k);
  let end;
  const mine = new Promise(ok => { end = () => { if (NV_BET_TURNS.get(k) === mine) NV_BET_TURNS.delete(k); ok(); }; });
  NV_BET_TURNS.set(k, mine);
  const go = () => { try { run(end); } catch (e) { end(); throw e; } };   // (a bet that breaks lets the next one through)
  if (before) before.then(go); else go();
}
try { if (NV_KBET_FILE) NV_KBET = Object.assign(NV_KBET, JSON.parse(require('fs').readFileSync(NV_KBET_FILE, 'utf8'))); } catch (_) { /* no bet placed yet */ }
const nvKbetSave = () => { if (NV_KBET_FILE) nvWriteWhole(NV_KBET_FILE, JSON.stringify(NV_KBET)); };
// The second account's open bets, for the dollars by leg and the game's list of bets alone (Max, 12-21: "Bring in p2 bets"): what a
// Bet with the Wife button on bought, kept until its game is over (p2_open.json). In no ledger, not on My bets, no
// result: they count its dollars with the owner's own (nvLegsOn), nothing else reads it.
const NV_P2_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'p2_open.json') : null;
let NV_P2 = [];
try { if (NV_P2_FILE) { const l = JSON.parse(require('fs').readFileSync(NV_P2_FILE, 'utf8')); if (Array.isArray(l)) NV_P2 = l; } } catch (_) { /* none bought yet */ }
function nvP2Open(now) {
  const n = NV_P2.length;
  NV_P2 = NV_P2.filter(b => b && Number(b.stake) > 0 && nvBetOpen(b, now));
  if (NV_P2.length !== n && NV_P2_FILE) nvWriteWhole(NV_P2_FILE, JSON.stringify(NV_P2));
  return NV_P2;
}
function nvP2Add(bet, league, row) {
  if (!bet || bet.side === 'no' || !(bet.x > 1) || !row) return;
  const at = Math.round((bet.at || Date.now() / 1000) * 1000), stake = Math.round((bet.contracts > 0 ? bet.contracts / bet.x : Number(bet.stake)) * 100) / 100;
  if (!(stake > 0)) return;
  const slip = nvLedgerSlip(row);
  NV_P2.push({ at, stake, board: String(league), lg: NV_PY_LEAGUE(league), player: String(row.player || ''), team: String(row.team || ''),
    starts: Number(row.starts) > 0 ? Number(row.starts) : null, legs: slip.legs, row: slip.row });
  nvP2Open(Date.now());
  if (NV_P2_FILE) nvWriteWhole(NV_P2_FILE, JSON.stringify(NV_P2));
}
// A Bet press used to start Python from nothing: about a third of a second loading scan_kalshi.py or
// scan_polymarket.py before the first call to the book (Max, 12-8: "speed everything up"). After a press, a spare
// of the same process, the same book, sport and key, is started and left waiting on its input; the next press
// takes it. Only the owner's keys (the owner's own and the Wife button's): a member's decrypted key is not kept in
// a process that sits waiting. A spare not used within NV_WARM_MS is stopped. NV_WARM=0 turns this off.
const NV_WARM = new Map(), NV_WARM_MS = 15 * 60 * 1000, NV_WARM_ON = process.env.NV_WARM !== '0';
function nvBetSpawn(script, args, env, warm) {
  const spawn = () => nvPy([script, ...args], { stdio: ['pipe', 'pipe', 'pipe'], env });
  if (!warm || !NV_WARM_ON) return spawn();
  const key = require('crypto').createHash('sha256').update(JSON.stringify([script, args, Object.entries(env || {}).sort()])).digest('hex');
  const w = NV_WARM.get(key);
  let proc = null;
  if (w) {
    NV_WARM.delete(key); clearTimeout(w.timer);
    if (w.proc.pid && w.proc.exitCode === null && w.proc.signalCode === null) { proc = w.proc; proc.ref(); for (const io of [proc.stdin, proc.stdout, proc.stderr]) if (io && io.ref) io.ref(); }
    else { try { w.proc.kill(); } catch (_) { /* gone */ } }
  }
  if (!proc) proc = spawn();
  setImmediate(() => {   // the spare for the next press
    let p;
    try { p = spawn(); } catch (_) { return; }
    p.on('error', () => { if (NV_WARM.get(key) && NV_WARM.get(key).proc === p) NV_WARM.delete(key); });
    p.on('exit', () => { if (NV_WARM.get(key) && NV_WARM.get(key).proc === p) NV_WARM.delete(key); });
    p.stderr.resume();   // a warning while it waits is not kept: the press that takes it reads its own
    p.unref(); for (const io of [p.stdin, p.stdout, p.stderr]) if (io && io.unref) io.unref();   // a spare holds no check or shutdown open
    const old = NV_WARM.get(key);
    if (old) { clearTimeout(old.timer); try { old.proc.kill(); } catch (_) { /* gone */ } }
    const timer = setTimeout(() => { if (NV_WARM.get(key) && NV_WARM.get(key).proc === p) NV_WARM.delete(key); try { p.kill(); } catch (_) { /* gone */ } }, NV_WARM_MS);
    timer.unref();
    NV_WARM.set(key, { proc: p, timer });
  });
  return proc;
}
// The least a Kalshi or Polymarket Bet takes: the price on the page less BET_SLIP_PCT (3%; 1% until 12-18). A maker's
// answer a tick under the page's price was turned down (Max, 12-18, "not bet: Kalshi now pays 6.25x for $100, under
// the 6.27x asked for" on a +24% slip: "Can we accept this small of a slip??"). The bet is still never taken under
// today's fair value (min_ev 0), so a thin play keeps its floor where a slip of the price would make it -EV.
const NV_BET_SLIP = (() => { const v = Number(process.env.BET_SLIP_PCT); return Number.isFinite(v) && v >= 0 && v < 50 ? v / 100 : 0.03; })();
function nvBetMinX(x) { return Math.max(1, x * (1 - NV_BET_SLIP)); }
app.post('/api/nba/kalshi-bet', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  if (nvBetAgain(res, nvBetTicket((req.body || {}).ticket))) return;   // this very press, delivered twice
  nvSoonRes(req, res, nvBetTicket((req.body || {}).ticket), true);
  const { league, wide, key } = req.body || {};
  let stake = Math.round(Number((req.body || {}).stake) * 100) / 100;
  const x = Number((req.body || {}).x);
  if (!nvKalshi(league)) return res.status(423).json({ error: 'locked' });
  if (nvPoly(league)) return res.status(400).json({ error: 'A Polymarket slip is not bought from here: open it on Polymarket.' });
  let acct = nvKalshiAuth(req, res);
  if (!acct) return;
  // The owner's press with the Wife button on (X-Kalshi-As): bought on the second account's key. Nothing else uses
  // that key: no pass, no price ask, no positions, no results (Max, 12-6: "I don't care about results or positions
  // for hers"), and the bet is kept in no ledger.
  const as = String(req.get('X-Kalshi-As') || '');
  if (as) {
    if (!acct.owner || !KA.alt || as !== KA.alt.id) return res.status(403).json({ error: 'There is no second Kalshi account to bet on here: nothing was bought.' });
    acct = KA.alt;
  }
  const alt = !!acct.alt;
  const mem = !acct.owner;   // a member of the Kalshi group (or the second account): bought on their own account
  const off = mem ? KA.betOff(acct) : NV_KBET.off;
  if (off) return res.status(409).json({ error: 'Betting is off: ' + off });
  const benv = nvAcctEnv(acct);
  if (!benv) return res.status(409).json({ error: 'Your Kalshi key can\'t be read: add it again on the Group page.' });
  // (a row since taken off by someone else's Fetch: its kept copy, for a list still being read; the price is asked again anyway)
  const B = NV_BOARDS.get(`${league}:${wide ? 1 : 0}`), row = nvRowOf(league, wide, key);
  if (!row) return res.status(404).json({ error: 'that slip is no longer on the board' });
  if (!(stake >= 1) || !(x > 1)) return res.status(400).json({ error: 'a stake of $1 or more and the row\'s price are needed' });
  // A ruled-out player is hidden on the boards, but a page opened before the news could still buy him (the 12-28 audit;
  // Max: "Fix all"). A questionable one is not turned away.
  const hurt = nvHurt(league, row);
  if (hurt) return res.status(409).json({ error: `Not bet: ${hurt}. Nothing was bought.` });
  const cant = nvCantSave(nvLbFor(acct.alt ? null : acct));
  if (cant) return res.status(409).json({ error: nvNoSaveSay(cant) });
  // Until one bet has been seen on the Yes side, a press stakes $2 whatever was asked for.
  const first = !mem && !NV_KBET.ok;
  if (first) stake = Math.min(stake, 2);
  if (stake > NV_KBET_MAX) return res.status(400).json({ error: `the most one bet can be is $${NV_KBET_MAX}` });
  nvBetTurn(acct, 'kalshi', row, end => {
  let done = false;
  const finish = (code, body) => { if (done) return; done = true; end(); res.status(code).json(body); };
  // (it may have waited for a bet on the same combo, and that one may have turned the button off)
  const offNow = mem ? KA.betOff(acct) : NV_KBET.off;
  if (offNow) return finish(409, { error: 'Betting is off: ' + offNow });
  // the slip at its legs' newest reads (nvBetRow): the bet process reads each leg again off the books; one it holds
  // where no book is tight now keeps the newest fair value any board has for it, not this row's older one
  const betRow = nvBetRow(league, row);
  const BK = NV_BOOKS.kalshi, bargs = ['--bet', '--league', NV_PY_LEAGUE(league)];
  nvPyAsk([BK.script].concat(bargs), { ms: BK.betS * 1000, input: { row: betRow, stake, min_x: nvBetMinX(x), want_x: x * 0.99, min_ev: 0 },
    spawn: () => nvBetSpawn(BK.script, bargs, benv, !mem || alt) }, A => {   // the Wife button's key is the owner's too
    if (A.start) return finish(502, { error: 'could not start: ' + A.start });
    if (A.timeout) { nvKposStale(acct); return finish(504, { error: `No answer in ${BK.betS} seconds. The bet may or may not have gone in: look at your ${BK.name} positions before trying again.` }); }
    const r = A.r;
    // The script's own "not bet: ..." is a refusal (409), said in the log: it was a 502, which is also what
    // Railway answers when the server is down, and left no trace. No JSON at all is the script failing (502).
    if (!r) { console.log('[kalshi-bet] no answer', JSON.stringify({ label: row.label, player: row.player, err: A.err })); return finish(502, { error: (A.err || 'no answer') + '. The bet may or may not have gone in: look at your Kalshi positions before trying again.' }); }
    if (r.error || !r.bet) {
      console.log('[kalshi-bet] refused', JSON.stringify({ label: row.label, player: row.player, stake, why: r.error, ...(mem ? { who: acct.name } : {}) })); nvKposStale(acct);
      // The press read the legs again (Max, 12-3: the row stayed at +9.7% with BET $115 under "not bet: ... -0.5%"):
      // that row goes on the board and back to the page, so the row shows what the refusal says.
      const fresh = r.row && r.row.key != null && B && B.rows.has(String(r.row.key)) && r.row.slip_x > 1 ? r.row : null;
      if (fresh) { fresh.type = 'row'; B.rows.set(String(fresh.key), fresh); nvSaveBoards(); }
      // turned down for its price: that price is held on the slip over the scans' for a while (nvSeenCap)
      if (r.row && r.row.slip_x > 1 && / now pays /.test(String(r.error || ''))) nvSeenSet(league, r.row, r.row.slip_x, row.slip_x);
      return finish(409, fresh ? { error: r.error || 'no answer', row: fresh, now: Date.now() } : { error: r.error || 'no answer' });
    }
    const noSide = 'the last bet landed on the No side of the combo. Close that position on Kalshi; the button stays off until this is fixed in the code.';
    if (mem) { if (r.bet.side === 'no') KA.setBetOff(acct, noSide); }
    else {
      if (r.bet.side === 'yes') NV_KBET.ok = true;
      else if (r.bet.side === 'no') NV_KBET.off = noSide;
      nvKbetSave();
    }
    nvKposStale(acct);   // the next read of positions is fresh
    nvSeenClear(league, row);   // a Bet went in: the held price (nvSeenCap) is over
    console.log('[kalshi-bet]', JSON.stringify({ label: row.label, player: row.player, bet: r.bet, from: req.ip, ...(mem ? { who: acct.name } : {}) }));
    // The Open bets and Bet history pages are each account's own: a member's bet goes in their own book.
    if (alt) nvP2Add(r.bet, league, r.row || row);   // hers: for the dollars by leg and the game's list of bets alone
    if (!alt) nvKlogAdd(r.bet, league, r.row || row, acct);   // for the Open bets page: the slip as it was priced when bought (by its ticker)
    if (!alt) nvLbRun(nvLbFor(acct), () => nvLedgerKalshi(r.bet, league, r.row || row));   // and for the Bet history page: kept for good
    if (r.row && B && B.rows.has(r.row.key)) { r.row.type = 'row'; if (KA.count() && !alt) r.row.via = acct.id; B.rows.set(r.row.key, r.row); nvSaveBoards(); }
    finish(200, { bet: r.bet, row: r.row, first, off: mem ? KA.betOff(acct) : NV_KBET.off, now: Date.now() });
  });
  });
});
// POST /api/nba/poly-bet { league, wide, key, stake, x } — the Bet button on a Polymarket row (Max, 12-2:
// "go for polymarket", the Kalshi button's twin). scan_polymarket.py --bet re-prices the legs, asks
// Polymarket for `stake` dollars and accepts the lowest answer if the slip still pays within BET_SLIP_PCT (3%) of x (the
// price on the row) and is not under today's fair value; what was bought is read off the account's position
// in the combo. Both passcodes (the Polymarket boards sit behind the Kalshi one). Any number at once (nvBetTurn).
// Until one bet has been seen to land on the bought side of the combo a press stakes $2 whatever was asked
// (NV_PBET.ok, kept in poly_bet_state.json); a bet seen on the other side turns the button off.
// POLY_BET_MAX on the server, if set, caps one bet.
const NV_PBET_MAX = parseFloat(process.env.POLY_BET_MAX) >= 1 ? parseFloat(process.env.POLY_BET_MAX) : Infinity;
const NV_PBET_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'poly_bet_state.json') : null;
let NV_PBET = { ok: false, off: '' };
try { if (NV_PBET_FILE) NV_PBET = Object.assign(NV_PBET, JSON.parse(require('fs').readFileSync(NV_PBET_FILE, 'utf8'))); } catch (_) { /* no bet placed yet */ }
const nvPbetSave = () => { if (NV_PBET_FILE) nvWriteWhole(NV_PBET_FILE, JSON.stringify(NV_PBET)); };
app.post('/api/nba/poly-bet', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  if (nvBetAgain(res, nvBetTicket((req.body || {}).ticket))) return;   // this very press, delivered twice
  nvSoonRes(req, res, nvBetTicket((req.body || {}).ticket), true);
  const { league, wide, key } = req.body || {};
  let stake = Math.round(Number((req.body || {}).stake) * 100) / 100;
  const x = Number((req.body || {}).x);
  if (req.get('X-Kalshi-As')) return res.status(409).json({ error: 'The second account is Kalshi only: switch it off to bet on Polymarket. Nothing was bought.' });
  if (!nvPoly(league)) return res.status(400).json({ error: 'not a Polymarket board' });
  const acct = nvKalshiAuth(req, res);
  if (!acct) return;
  // A member of the Kalshi group buys on their own Polymarket account, never the owner's.
  const mem = !acct.owner;
  if (mem ? !KA.hasPoly(acct) : !nvPolyKeyed()) return res.status(mem ? 409 : 503).json({ error: mem ? 'Add your own Polymarket key on the Group page to bet on Polymarket from here.' : 'Polymarket key not set on the server' });
  const poff = mem ? KA.betOff(acct, 'polymarket') : NV_PBET.off;
  if (poff) return res.status(409).json({ error: 'Polymarket betting is off: ' + poff });
  const penv = nvAcctEnv(acct);
  if (!penv) return res.status(409).json({ error: 'Your key can\'t be read: add it again on the Group page.' });
  const B = NV_BOARDS.get(`${league}:${wide ? 1 : 0}`), row = nvRowOf(league, wide, key);
  if (!row) return res.status(404).json({ error: 'that slip is no longer on the board' });
  if (!(stake >= 1) || !(x > 1)) return res.status(400).json({ error: 'a stake of $1 or more and the row\'s price are needed' });
  const hurt = nvHurt(league, row);
  if (hurt) return res.status(409).json({ error: `Not bet: ${hurt}. Nothing was bought.` });
  const cant = nvCantSave(nvLbFor(acct));
  if (cant) return res.status(409).json({ error: nvNoSaveSay(cant) });
  const first = !mem && !NV_PBET.ok;
  if (first) stake = Math.min(stake, 2);
  if (stake > NV_PBET_MAX) return res.status(400).json({ error: `the most one bet can be is $${NV_PBET_MAX}` });
  nvBetTurn(acct, 'polymarket', row, end => {
  let done = false;
  const finish = (code, body) => { if (done) return; done = true; end(); res.status(code).json(body); };
  const offNow = mem ? KA.betOff(acct, 'polymarket') : NV_PBET.off;   // (as the Kalshi route's)
  if (offNow) return finish(409, { error: 'Polymarket betting is off: ' + offNow });
  const BK = NV_BOOKS.polymarket, bargs = ['--bet', '--league', NV_PY_LEAGUE(league)];
  nvPyAsk([BK.script].concat(bargs), { ms: BK.betS * 1000, input: { row: nvBetRow(league, row), stake, min_x: nvBetMinX(x), want_x: x * 0.99, min_ev: 0 },   // at its legs' newest reads
    spawn: () => nvBetSpawn(BK.script, bargs, penv, !mem) }, A => {
    if (A.start) return finish(502, { error: 'could not start: ' + A.start });
    if (A.timeout) { nvPposStale(acct); return finish(504, { error: `No answer in ${BK.betS} seconds. The bet may or may not have gone in: look at your ${BK.name} positions before trying again.` }); }
    const r = A.r;
    if (!r) { console.log('[poly-bet] no answer', JSON.stringify({ label: row.label, player: row.player, err: A.err })); return finish(502, { error: (A.err || 'no answer') + '. The bet may or may not have gone in: look at your Polymarket positions before trying again.' }); }
    if (r.error || !r.bet) {
      console.log('[poly-bet] refused', JSON.stringify({ label: row.label, player: row.player, stake, why: r.error, ...(mem ? { who: acct.name } : {}) })); nvPposStale(acct);
      // The press read the legs again (Max, 12-3: the row stayed at +9.7% with BET $115 under "not bet: ... -0.5%"):
      // that row goes on the board and back to the page, so the row shows what the refusal says.
      const fresh = r.row && r.row.key != null && B && B.rows.has(String(r.row.key)) && r.row.slip_x > 1 ? r.row : null;
      if (fresh) { fresh.type = 'row'; B.rows.set(String(fresh.key), fresh); nvSaveBoards(); }
      // turned down for its price: that price is held on the slip over the scans' for a while (nvSeenCap)
      if (r.row && r.row.slip_x > 1 && / now pays /.test(String(r.error || ''))) nvSeenSet(league, r.row, r.row.slip_x, row.slip_x);
      return finish(409, fresh ? { error: r.error || 'no answer', row: fresh, now: Date.now() } : { error: r.error || 'no answer' });
    }
    const wrong = 'the last bet landed on the wrong side of the combo (a negative position). Close it on Polymarket; the button stays off until this is fixed in the code.';
    if (mem) { if (r.bet.side === 'no') KA.setBetOff(acct, wrong, 'polymarket'); }
    else {
      if (r.bet.side === 'yes') NV_PBET.ok = true;
      else if (r.bet.side === 'no') NV_PBET.off = wrong;
      nvPbetSave();
    }
    nvSeenClear(league, row);   // a Bet went in: the held price (nvSeenCap) is over
    console.log('[poly-bet]', JSON.stringify({ label: row.label, player: row.player, bet: r.bet, from: req.ip, ...(mem ? { who: acct.name } : {}) }));
    nvPposStale(acct);   // the next read of the account is fresh
    nvLbRun(nvLbFor(acct), () => nvLedgerPoly(r.bet, league, r.row || row));   // for the Bet history page (the caller's own): kept for good
    if (r.row && B && B.rows.has(r.row.key)) { r.row.type = 'row'; B.rows.set(r.row.key, r.row); nvSaveBoards(); }
    finish(200, { bet: r.bet, row: r.row, first, off: mem ? KA.betOff(acct, 'polymarket') : NV_PBET.off, now: Date.now() });
  });
  });
});
// GET /api/nba/poly-positions — the Polymarket account's open combo positions (scan_polymarket.py --positions),
// for the Polymarket tab's player cards and row lines as kalshi-positions is the Kalshi tab's (Max, 12-2: "Poly
// should just match Kalshi ... And pull my bets as well"). Both passcodes. Read once a minute at most; a bet
// clears the copy so the next read is fresh.
let NV_PPOS = { at: 0, list: [], error: null, busy: null };
let NV_PPOS_GEN = 0;
// How old an account's last read of its positions may be (Max, 12-23, a bet made in Kalshi's own app on the board two
// minutes later: "Can we make it faster"): half a minute (a minute until then), and ten seconds where the page has just come
// back on screen, as from the book's app (?fresh=1).
const NV_POS_TTL = 30 * 1000, NV_POS_FRESH = 10 * 1000;
const nvPosTtl = req => (String(req.query.fresh || '') === '1' ? NV_POS_FRESH : NV_POS_TTL);
// A member of the Kalshi group: their own Polymarket account, read with their own key (one state each).
const NV_PPOS_M = new Map();
const nvPposStale = acct => { if (acct && !acct.owner) { const P = NV_PPOS_M.get(acct.id); if (P) { P.gen++; P.at = 0; } return; } NV_PPOS_GEN++; NV_PPOS.at = 0; };
function nvPposReadM(acct, ttl) {
  if (!NV_PPOS_M.has(acct.id)) NV_PPOS_M.set(acct.id, { at: 0, list: [], error: null, busy: null, gen: 0 });
  const P = NV_PPOS_M.get(acct.id), env = KA.hasPoly(acct) ? nvAcctEnv(acct) : null;
  if (!env) { Object.assign(P, { at: Date.now(), list: [], error: 'no Polymarket key of yours in the group', busy: null }); return Promise.resolve(P); }
  if (Date.now() - P.at < (ttl || NV_POS_TTL)) return Promise.resolve(P);
  if (P.busy && P.busyGen !== P.gen) return P.busy.then(() => nvPposReadM(acct, ttl));   // begun before a bet: read again (as nvKposRead)
  if (!P.busy) {
    const gen = P.gen;
    P.busyGen = gen;
    P.busy = new Promise(done => {
      nvPyFile([PM_PY, '--positions'], Object.assign({}, NV_BOOKS.polymarket.positions, { env }), (e, out, err) => {
        let list = null;
        try { list = JSON.parse(String(out).trim().split('\n').pop()); } catch (_) { /* not JSON */ }
        if (Array.isArray(list)) Object.assign(P, { at: gen === P.gen ? Date.now() : 0, list: list.filter(h => h && !h.single), singles: list.filter(h => h && h.single), error: null, busy: null });
        if (Array.isArray(list) && gen === P.gen) nvHeldKeep(acct, 'polymarket', list);
        if (!Array.isArray(list)) Object.assign(P, { at: Date.now(), error: String(err || (e && e.message) || 'no answer').trim().split('\n').pop().slice(0, 200), busy: null });
        done(P);
      });
    });
  }
  return P.busy;
}
const nvPolyKeyed = () => !!(process.env.POLYMARKET_KEY_ID && process.env.POLYMARKET_SECRET_KEY);
function nvPposRead(ttl) {
  if (!nvPolyKeyed()) { NV_PPOS = { at: Date.now(), list: [], error: 'Polymarket key not set on the server', busy: null }; return Promise.resolve(); }
  if (Date.now() - NV_PPOS.at < (ttl || NV_POS_TTL)) return Promise.resolve();
  if (NV_PPOS.busy && NV_PPOS.busyGen !== NV_PPOS_GEN) return NV_PPOS.busy.then(() => nvPposRead(ttl));   // begun before a bet: read again (as nvKposRead)
  if (!NV_PPOS.busy) {
    const gen = NV_PPOS_GEN;
    NV_PPOS.busyGen = gen;
    NV_PPOS.busy = new Promise(done => {
      nvPyFile([PM_PY, '--positions'], Object.assign({}, NV_BOOKS.polymarket.positions), (e, out, err) => {
        let list = null;
        try { list = JSON.parse(String(out).trim().split('\n').pop()); } catch (_) { /* not JSON */ }
        if (Array.isArray(list)) NV_PPOS = { at: gen === NV_PPOS_GEN ? Date.now() : 0, list: list.filter(h => h && !h.single), singles: list.filter(h => h && h.single), error: null, busy: null };
        if (Array.isArray(list) && gen === NV_PPOS_GEN) nvHeldKeep(KA.owner, 'polymarket', list);
        if (!Array.isArray(list)) NV_PPOS = { at: Date.now(), list: NV_PPOS.list, singles: NV_PPOS.singles, error: String(err || (e && e.message) || 'no answer').trim().split('\n').pop().slice(0, 200), busy: null };
        done();
      });
    });
  }
  return NV_PPOS.busy;
}
app.get('/api/nba/poly-positions', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const acct = nvKalshiAuth(req, res);
  if (!acct) return;
  // (each with its fair chance now, as My bets prices it: nvPosFair; the bet ledger is the account's own)
  const fair = () => (nvLb() === nvLbFor(acct) ? nvPosFair(acct) : new Map());
  if (!acct.owner) return nvPposReadM(acct, nvPosTtl(req)).then(P => res.json({ positions: nvPosOut(P.list, 'p:', fair()), error: P.error, at: P.at, now: Date.now() }));
  nvPposRead(nvPosTtl(req)).then(() => res.json({ positions: nvPosOut(NV_PPOS.list, 'p:', fair()), error: NV_PPOS.error, at: NV_PPOS.at, now: Date.now() }));
});
// The markets a Polymarket row is on, and the side of each (a sell leg is "no"), as a held combo's legs are keyed.
const nvPolyLegKey = row => (row && row.book === 'polymarket' && Array.isArray(row.legs) && row.legs.length ? nvLegKey(row.legs.map(L => ({ id: L.id, side: L.sell ? 'no' : 'yes' }))) : '');
// GET /api/nba/kalshi-positions — the account's open combo positions on
// Kalshi (scan_kalshi.py --positions), for the Kalshi page's "On Kalshi"
// strip and row lines. Both passcodes. Read once a minute at most; a bet
// clears the copy so the next read is fresh.
// NV_KPOS is the owner's account. A Kalshi group's members each have theirs (nvKposOf), read with their own key.
let NV_KPOS = { at: 0, list: [], error: null, busy: null };
const NV_KPOS_M = new Map();   // member id -> the same, and its gen
// Counted up by every bet (nvKposStale): a read of the account that began before a bet holds the list from
// before it, and is not kept as a fresh one (the page's read 2.5 s after a bet got the old list for a minute).
let NV_KPOS_GEN = 0;
const nvKposOf = acct => {
  if (!acct || acct.owner) return NV_KPOS;
  if (!NV_KPOS_M.has(acct.id)) NV_KPOS_M.set(acct.id, { at: 0, list: [], error: null, busy: null, gen: 0 });
  return NV_KPOS_M.get(acct.id);
};
const nvKposStale = acct => { if (!acct || acct.owner) { NV_KPOS_GEN++; NV_KPOS.at = 0; } else { const P = nvKposOf(acct); P.gen++; P.at = 0; } };
// Resolves once the account's positions are no more than a minute old (one read at a time). acct: the owner's when none.
// A read already under way that began before the latest bet is waited out and the account read again: the page's
// read 2.5 s after a bet joined it, got the list from before the bet and showed "Nothing in yet" for a minute
// (Max, 12-4, Compare after a Kalshi Bet: "This takes a while to sync").
// A Kalshi position with no fair value kept when bought (bought in Kalshi's app, or by a Bet that logged none: Max,
// 12-15, his Murray + Jokić combo, "no fair value kept when bet": "Can you guess when I placed them? Match with closest
// bet on database ... Combo of bet time and odds"). Kalshi does not say when a position was bought: the first time this
// server saw it is the latest it can have been. Of its slip's readings in the database (its row's, by the board's key)
// up to then, the one nearest in price (what it cost a contract, with and without the fee) and time together, 3% off
// weighed as an hour. Read in the background, kept a ticker; a miss is asked again after 10 minutes.
const NV_KSEEN = new Map(), NV_KGUESS = new Map();   // ticker -> first seen (ms); ticker -> { p, at } | { miss: ms }
function nvKposGuess(h, league, row) {
  if (!NV_KSEEN.has(h.ticker)) NV_KSEEN.set(h.ticker, Date.now());
  const g = NV_KGUESS.get(h.ticker);
  if (g && g.p > 0) return g.p;
  if (!SCAN_DB.on || !row || !row.key || !league || (g && (g.busy || Date.now() - g.miss < 10 * 60000))) return null;
  NV_KGUESS.set(h.ticker, { busy: true });
  const seen = NV_KSEEN.get(h.ticker), n = Math.abs(Number(h.contracts)), xs = [h.cost, h.cost + (Number(h.fees) || 0)].filter(c => c > 0 && n > 0).map(c => n / c);
  const sig = nvBookOf(league) + ':' + league + ':' + row.key, starts = Number(row.starts) > 0 ? Number(row.starts) : seen;
  SCAN_DB.readings([sig], Math.min(seen, starts) - 2 * 86400000, Math.min(seen + 5 * 60000, starts)).then(list => {
    const off = o => (o.x > 1 && xs.length ? Math.min(...xs.map(v => Math.abs(Math.log(o.x / v)))) / 0.03 : 3) + Math.abs(seen - o.at) / 3600000;
    const best = list.filter(o => o.p > 0 && o.p < 1).sort((a, b) => off(a) - off(b))[0];
    NV_KGUESS.set(h.ticker, best ? { p: best.p, at: best.at, x: best.x || null } : { miss: Date.now() });
    if (best) console.log('[ledger] Kalshi ' + h.ticker + ': no fair value kept when bought; taken from the scans at ' + new Date(best.at).toISOString() + ' (' + (best.x || '?') + 'x)');
  }, () => NV_KGUESS.set(h.ticker, { miss: Date.now() }));
  return null;
}
function nvKposRead(acct, ttl) {
  const mem = !!acct && !acct.owner, P0 = nvKposOf(acct), cur = mem ? P0.gen : NV_KPOS_GEN;
  if (Date.now() - P0.at < (ttl || NV_POS_TTL)) return Promise.resolve();
  if (P0.busy && P0.busyGen !== cur) return P0.busy.then(() => nvKposRead(acct, ttl));
  if (!P0.busy) {
    const gen = cur, env = nvAcctEnv(acct);
    P0.busyGen = gen;
    const set = v => { if (mem) Object.assign(P0, v); else NV_KPOS = v; };
    P0.busy = new Promise(done => {
      if (!env) { set({ at: Date.now(), list: [], error: 'your Kalshi key can\'t be read: add it again on the Group page', busy: null }); return done(); }
      nvPyFile([NV_KALSHI_PY, '--positions'], Object.assign({}, NV_BOOKS.kalshi.positions, { env }), (e, out, err) => {
        let list = null;
        try { list = JSON.parse(String(out).trim().split('\n').pop()); } catch (_) { /* not JSON */ }
        const fresh = gen === (mem ? P0.gen : NV_KPOS_GEN);
        // (singles: markets that are no combo, for My bets and Bet history alone; every other reader has the combos)
        const combos = Array.isArray(list) ? list.filter(h => h && !h.single) : null;
        if (combos) nvKposUnread(combos);
        if (combos) set({ at: fresh ? Date.now() : 0, list: combos, singles: list.filter(h => h && h.single), error: null, busy: null });
        else set({ at: Date.now(), list: nvKposOf(acct).list, singles: nvKposOf(acct).singles, error: String(err || (e && e.message) || 'no answer').trim().split('\n').pop().slice(0, 200), busy: null });
        if (combos && fresh) nvHeldKeep(acct, 'kalshi', list);
        done();
      });
    });
  }
  return P0.busy;
}
// GET /api/nba/kalshi-tier — the Kalshi key's API usage tier and token budgets (scan_kalshi.py --tier).
// POST the same — asks Kalshi for the permanent Advanced tier first (--upgrade; Max, 12-1: the pass is
// held to Basic's 100 write tokens a second). Both behind the Kalshi passcode.
const nvKTier = upgrade => (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const acct = nvKalshiAuth(req, res);   // the caller's own key (a Kalshi group)
  if (!acct) return;
  const env = nvAcctEnv(acct);
  if (!env) return res.status(409).json({ error: 'your Kalshi key can\'t be read: add it again on the Group page' });
  // ?order=1: one 1-cent resting order is placed through the API first and left on the book (scan_kalshi.py --api-order); the page asks before sending it.
  nvPyFile([NV_KALSHI_PY, upgrade ? '--upgrade' : '--tier'].concat(upgrade && req.query.order === '1' ? ['--api-order'] : []), { timeout: 45 * 1000, maxBuffer: 1 << 20, env }, (e, out, err) => {
    let d = null;
    try { d = JSON.parse(String(out).trim().split('\n').pop()); } catch (_) { /* said below */ }
    if (upgrade) console.log('[kalshi] tier upgrade asked', JSON.stringify({ order: d && d.order, answer: d && d.upgrade, tier: d && d.tier, from: req.ip }));
    res.status(d ? 200 : 502).json(d || { error: (String(err || (e && e.message) || 'no answer').trim().split('\n').pop()).slice(0, 300) });
  });
};
// GET /api/nba/kalshi-alt — the name of the owner's second Kalshi account ('' with none, or for anyone else): the
// pages show its button with it. The Bet press sends its id back as X-Kalshi-As.
app.get('/api/nba/kalshi-alt', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const c = nvCheck(req, 'kalshi', true), a = c.ok && c.acct.owner ? KA.alt : null;
  res.json({ name: a ? a.name : '', id: a ? a.id : '' });
});
app.get('/api/nba/kalshi-tier', nvKTier(false));
app.post('/api/nba/kalshi-tier', nvKTier(true));

// ---- The Kalshi group (docs/kalshi_group_plan.md): who you are, invites, joining, your key, the members ----
// Every route is behind the scanner passcode (X-Scan-Key). A member's keys are never sent back.
// A key as pasted, asked of Kalshi (and of Polymarket, when one is given) before anything is kept: { tier } or { error }.
let NV_GJOIN = 0;
function nvKeyTry(f) {
  const base = Object.assign({}, process.env, { KALSHI_KEY_ID: String(f.keyId || '').trim(), KALSHI_PRIVATE_KEY: String(f.pem || '').trim(), KALSHI_ACCOUNT: '' });
  delete base.POLYMARKET_KEY_ID; delete base.POLYMARKET_SECRET_KEY;
  const run = (script, args, env) => new Promise(ok => nvPyFile([script].concat(args), { timeout: 45 * 1000, maxBuffer: 1 << 20, env }, (e, out, err) => {
    const last = String(out || '').trim().split('\n').pop();
    ok({ e, last, err: String(err || (e && e.message) || '').trim().split('\n').pop().slice(0, 300) });
  }));
  const kalshi = f.keyId == null && f.pem == null ? Promise.resolve({ tier: null, skip: true }) : run(NV_KALSHI_PY, ['--tier'], base).then(r => {
    let d = null; try { d = JSON.parse(r.last); } catch (_) { /* below */ }
    if (d && d.tier && !d.error) return { tier: d.tier };
    return { error: 'Kalshi did not accept that key: ' + ((d && d.error) || r.err || 'no answer').slice(0, 200) };
  });
  const poly = !f.polyKeyId ? Promise.resolve({}) : run(PM_PY, ['--check'], Object.assign({}, base, { POLYMARKET_KEY_ID: String(f.polyKeyId).trim(), POLYMARKET_SECRET_KEY: String(f.polySecret || '').trim() }))
    .then(r => (/key accepted/.test(r.last) ? {} : { error: 'Polymarket did not accept that key: ' + (r.err || r.last || 'no answer').slice(0, 200) }));
  return Promise.all([kalshi, poly]).then(([k, p]) => (k.error || p.error ? { error: k.error || p.error } : { tier: k.tier }));
}
// The pasted fields a join or a change may carry (nothing else is read).
const nvGroupFields = b => {
  const f = {};
  for (const k of ['name', 'pass', 'keyId', 'pem', 'polyKeyId', 'polySecret']) if (b && b[k] != null) f[k] = String(b[k]).slice(0, 10000);
  if (b && b.pool != null) f.pool = !!b.pool;
  return f;
};
const nvGroupOff = res => (KA.enabled ? false : (res.status(409).json({ error: 'the group is off: ' + KA.vaultWhy, enabled: false }), true));
// GET /api/kalshi/group/me — who the Kalshi passcode is, and this week's count on their key.
app.get('/api/kalshi/group/me', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const acct = nvKalshiAuth(req, res);
  if (!acct) return;
  const C = nvCreated(), mine = acct.owner ? null : KA.list().find(m => m.id === acct.id);
  res.json({ enabled: KA.enabled, why: KA.vaultWhy, members: KA.count(), cap: NV_COMBO_CAP.kalshi, polyCap: NV_COMBO_CAP.polymarket,
    me: Object.assign({ id: acct.id, name: acct.owner ? KA.owner.name : acct.name, owner: !!acct.owner, unit: nvUnitOf(acct),
      created: KA.count() ? (C.byAcct[acct.id] || 0) : C.kalshi, polyCreated: KA.count() ? (C.byPoly[acct.id] || 0) : C.polymarket,
      keyOk: acct.owner ? nvOwnerKeyed() : !!(mine && mine.keyOk), polyOk: KA.hasPoly(acct) },
      mine ? { pool: mine.pool, tier: mine.tier, joined: mine.joined, checked: mine.checked, betOff: mine.betOff } : {}) });
});
// GET /api/kalshi/group/invite?code= — who an invite is for (the join page); POST { name } makes one (the owner).
app.get('/api/kalshi/group/invite', (req, res) => {
  if (!nvBetsAuth(req, res) || nvGroupOff(res)) return;
  const name = KA.inviteName(String(req.query.code || ''));
  if (!name) return res.status(404).json({ error: 'that invite is spent or out of date: ask the owner for a new one' });
  res.json({ name });
});
app.post('/api/kalshi/group/invite', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const acct = nvOwnerAuth(req, res);
  if (!acct || nvGroupOff(res)) return;
  const r = KA.invite((req.body || {}).name);
  if (r.error) return res.status(400).json(r);
  console.log('[kalshi] group: invite made for ' + r.name);
  res.json(Object.assign(r, { link: '/kalshi_group.html?invite=' + encodeURIComponent(r.code) }));
});
// POST /api/kalshi/group/join { code, name, pass, keyId, pem, polyKeyId?, polySecret?, pool } — the key is asked of
// Kalshi first; nothing is kept unless it answers. One join at a time.
app.post('/api/kalshi/group/join', (req, res) => {
  if (!nvBetsAuth(req, res) || nvGroupOff(res)) return;
  const b = req.body || {}, f = nvGroupFields(b), code = String(b.code || '');
  if (!KA.inviteName(code)) return res.status(404).json({ error: 'that invite is spent or out of date: ask the owner for a new one' });
  if (!f.keyId || !f.pem) return res.status(400).json({ error: 'paste your Kalshi key ID and private key' });
  if (f.polyKeyId && !f.polySecret) return res.status(400).json({ error: 'paste the Polymarket secret key too, or leave both Polymarket boxes empty' });
  const why = KA.passWhy(f.pass) || KA.keyWhy(f.keyId, f.pem) || (f.polyKeyId ? KA.polyWhy(f.polyKeyId, f.polySecret) : '');
  if (why) return res.status(400).json({ error: why });
  if (NV_GJOIN > Date.now()) return res.status(429).json({ error: 'another key is being checked: try again in a moment' });
  NV_GJOIN = Date.now() + 60 * 1000;
  nvKeyTry(f).then(t => {
    NV_GJOIN = 0;
    if (t.error) return res.status(400).json({ error: t.error });
    const r = KA.join(code, Object.assign(f, { tier: t.tier }));
    if (r.error) return res.status(400).json(r);
    NV_CREATED.at = 0;
    console.log('[kalshi] group: ' + r.member.name + ' joined (' + (f.polyKeyId ? 'Kalshi and Polymarket keys' : 'Kalshi key') + ', tier ' + t.tier + ')');
    res.json({ member: r.member, tier: t.tier });
  });
});
// GET /api/kalshi/group/members — the owner's list: each member's name, whether the key reads, the pool, this week's count.
app.get('/api/kalshi/group/members', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const acct = nvOwnerAuth(req, res);
  if (!acct) return;
  const C = nvCreated();
  res.json({ enabled: KA.enabled, cap: NV_COMBO_CAP.kalshi, polyCap: NV_COMBO_CAP.polymarket,
    owner: { id: 'owner', name: KA.owner.name, keyOk: nvOwnerKeyed(), pool: KA.ownerPool(), pooled: nvOwnerPooled(), polyOk: nvPolyKeyed(), created: C.byAcct.owner || 0, polyCreated: C.byPoly.owner || 0 },
    members: KA.list(C.byAcct).map(m => Object.assign(m, { polyCreated: C.byPoly[m.id] || 0 })) });
});
// POST /api/kalshi/group/owner-pool { pool } — the owner's own Kalshi key in or out of the scans' pool.
app.post('/api/kalshi/group/owner-pool', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const acct = nvOwnerAuth(req, res);
  if (!acct) return;
  KA.setOwnerPool(!!(req.body || {}).pool);
  NV_CREATED.at = 0;
  console.log('[kalshi] group: the owner\'s Kalshi key is ' + (KA.ownerPool() ? 'in' : 'out of') + ' the scans\' pool');
  res.json({ pool: KA.ownerPool(), pooled: nvOwnerPooled() });
});
// DELETE /api/kalshi/group/members/:id — the owner takes a member out (their keys are deleted).
app.delete('/api/kalshi/group/members/:id', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const acct = nvOwnerAuth(req, res);
  if (!acct) return;
  const id = String(req.params.id || ''), name = KA.nameOf(id);
  if (!KA.ID_RE.test(id) || !KA.remove(id)) return res.status(404).json({ error: 'no such member' });
  NV_KPOS_M.delete(id); NV_PPOS_M.delete(id); nvLbDrop(id);   // (their positions, and their bets and Pikkit session)
  NV_CREATED.at = 0;
  console.log('[kalshi] group: ' + name + ' removed by the owner');
  res.json({ removed: id });
});
// POST /api/kalshi/group/me { pool?, name?, pass?, keyId?+pem?, polyKeyId?+polySecret? (both '' takes it off) } — a member's own changes.
app.post('/api/kalshi/group/me', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const acct = nvKalshiAuth(req, res);
  if (!acct || nvGroupOff(res)) return;
  if (acct.owner) return res.status(400).json({ error: 'the owner\'s keys are the server\'s own (KALSHI_KEY_ID, POLYMARKET_KEY_ID)' });
  const f = nvGroupFields(req.body);
  if ((f.keyId != null) !== (f.pem != null)) return res.status(400).json({ error: 'paste both the key ID and the private key' });
  if (f.polyKeyId && !f.polySecret) return res.status(400).json({ error: 'paste the Polymarket secret key too' });
  const ask = f.keyId != null || f.polyKeyId;
  if (ask && NV_GJOIN > Date.now()) return res.status(429).json({ error: 'another key is being checked: try again in a moment' });
  if (ask) NV_GJOIN = Date.now() + 60 * 1000;
  (ask ? nvKeyTry(f) : Promise.resolve({})).then(t => {
    if (ask) NV_GJOIN = 0;
    if (t.error) return res.status(400).json({ error: t.error });
    const r = KA.update(acct.id, Object.assign(f, t.tier ? { tier: t.tier } : {}));
    if (r.error) return res.status(400).json(r);
    if (f.keyId != null) NV_KPOS_M.delete(acct.id);
    if (f.polyKeyId != null) NV_PPOS_M.delete(acct.id);
    NV_CREATED.at = 0;
    res.json({ member: r.member, tier: t.tier || null });
  });
});
// DELETE /api/kalshi/group/me — a member leaves (their keys are deleted).
app.delete('/api/kalshi/group/me', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const acct = nvKalshiAuth(req, res);
  if (!acct) return;
  if (acct.owner) return res.status(400).json({ error: 'the owner can\'t leave: take members out instead' });
  KA.remove(acct.id);
  NV_KPOS_M.delete(acct.id); NV_PPOS_M.delete(acct.id); nvLbDrop(acct.id);
  NV_CREATED.at = 0;
  console.log('[kalshi] group: ' + acct.name + ' left');
  res.json({ left: true });
});
// The bets' routes: the request is answered in its caller's book (the Kalshi passcode's account; the owner's with
// none, and the route's own check then refuses what needs one). Asked quietly here: the route's own check counts a wrong one.
app.use(['/api/nba/bet-ledger', '/api/nba/tracker', '/api/nba/open-bets', '/api/nba/kalshi-positions', '/api/nba/pikkit-sync', '/api/nba/pikkit-connect', '/api/nba/pikkit-history', '/api/nba/pikkit-probe'], (req, res, next) => {
  const c = req.get('X-Kalshi-Key') ? nvCheck(req, 'kalshi', true) : null;
  nvLbRun(nvLbFor(c && c.ok ? c.acct : null), next);
});
// Each open bet's fair chance now as My bets prices it, by its My bets id ('k:' + a Kalshi combo, 'p:' + a Polymarket
// one, 'x:' + an export bet, 'n:' + a note): the cards show it under a bet no slip of theirs is (Max, 12-15, his Usage
// swap bets on Compare with "—" for fair: My bets had not been opened within the hour, and the cards took the fair value
// from its last review alone). The newer of My bets' review (up to an hour old) and the cards' own (nvPosReview): a run
// of the same review in the background, with no device's notes (a device's own notes come from My bets' review), at
// most every NV_POSREV_MS and only while My bets' is older than that. Map id -> { p, at }.
const NV_POSREV_MS = 5 * 60 * 1000;
// (nvPosFairNow: the two reviews as they stand, nothing started; the notes' answer lists each game's bets with it, nvLegsOn)
function nvPosFairNow() {
  const lb = nvLb(), RV = lb.review, PR = lb.posRev || (lb.posRev = { at: 0, body: null, busy: null }), out = new Map(), now = Date.now();
  const put = (body, at) => { if (body && now - at < 3600000) for (const x of body.bets || []) if (x && x.p > 0 && x.p < 1 && !(out.get(x.id) && out.get(x.id).at >= at)) out.set(x.id, { p: x.p, at }); };
  put(RV && RV.body, RV ? RV.at : 0);
  put(PR.body, PR.at);
  return out;
}
function nvPosFair(acct, fresh) {
  const lb = nvLb(), RV = lb.review, out = nvPosFairNow(), PR = lb.posRev, now = Date.now();
  if (process.env.POS_REVIEW !== '0' && !PR.busy && (fresh ? now - PR.at > 15000 : now - PR.at > NV_POSREV_MS && !(RV && RV.body && now - RV.at < NV_POSREV_MS))) {
    PR.busy = nvOpenBets([], true, acct).then(body => { Object.assign(PR, { at: Date.now(), body, busy: null }); }, e => { Object.assign(PR, { at: Date.now(), busy: null }); console.log('[cards review] ' + (e && e.message)); });
  }
  return out;
}
// A positions list for a page: each a copy with its words (Kalshi: words(h), its title kept as kt) and its fair chance
// now (fair: nvPosFair's, by pre + its ticker)
const nvPosOut = (list, pre, fair, words) => (Array.isArray(list) ? list : []).map(h => {
  const w = words ? words(h) : '', f = fair.get(pre + h.ticker);
  return Object.assign({}, h, w ? { title: w, kt: h.title } : {}, f ? { p: f.p, pAt: f.at } : {});
});
app.get('/api/nba/kalshi-positions', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const acct = nvKalshiAuth(req, res);
  if (!acct) return;
  // A member of the Kalshi group: their own account's positions, and their own bets' records (their book).
  if (nvLb() !== nvLbFor(acct)) return res.status(500).json({ error: 'the request is not in your own bets: try again' });
  // `file`: the open bets a tracker's picture or export file brought in that are no note of a device and not on
  // Kalshi (Max, 12-2, a player's header short of his picture's Novig bets: "Not adding all the bets together
  // for a player"). The page counts them on their player with the positions and its own notes.
  const now = Date.now();
  // And a device's own notes of Novig and ProphetX bets, each with its id (nid): the device that made the note leaves
  // it out (it counts its own), another device counts it (Max, 12-8, of two Novig bets made the night before and
  // nothing in on the player: "i just dont know why these arent coming over"). A note lived only on its device before.
  // (a soccer bet Pikkit names no player for, "ALA · Moneyline · ...": the name of the board's slip with its legs,
  // "Deportivo Alavés v Levante", so its dollars count on that card; Max, 12-11)
  // (a game-line bet Pikkit names no player for, "UNT -12.5 · Spread · ...": the board's slip of its legs, "North Texas @
  // Buffalo", and its key, so the card counts it and lists it on that slip; Max, 12-15, two North Texas bets on no slip)
  const rowOf = b => (b.via === 'export' && !b.player && (b.lg === 'soccer' || NV_GAME_LG.has(b.lg)) ? (b.row && b.row.key ? b.row : (nvExportRow(b) || {}).row) : null) || null;
  const whoOf = b => b.player || ((rowOf(b) || {}).player || '');
  // each bet's fair chance now as My bets last priced it (its review, kept a minute; up to an hour old here), so a bet with
  // no slip on the board shows its fair value and EV on the cards (Max, 12-15: "Why are these not consistent")
  // (or the cards' own review, nvPosReview: My bets not opened within the hour left every such bet at "—")
  const rv = nvPosFair(acct);
  const pNow = b => { const x = rv.get(b.via === 'export' ? 'x:' + b.xid : String(b.id || '').startsWith('n:') ? b.id : 'n:' + b.id); return x ? { p: x.p, pAt: x.at } : {}; };
  const file = Object.values(nvLb().ledger).filter(b => b && (b.via === 'export' ? b.book !== 'kalshi' : b.via === 'note' && String(b.id || '').startsWith('n:') && (b.book === 'novig' || b.book === 'prophetx')) &&
      !b.res && b.stake > 0 && (b.starts ? b.starts + 5 * 3600000 : b.at + 36 * 3600000) > now && whoOf(b))
    .map(b => Object.assign({ player: whoOf(b), stake: b.stake, x: b.x || null, label: b.label || '', book: b.book, starts: b.starts || null }, b.via === 'note' ? { nid: b.id.slice(2) } : {},
      // (a player's bet too, off the slip found for it by its legs, nvExportAttach: Max, 12-30, "Not matching", a bet on Mahomes
      // and Kelce beside its own slip on Kelce's card)
      rowOf(b) && rowOf(b).key ? { key: rowOf(b).key } : b.via === 'export' && b.player && b.row && b.key ? { key: b.key } : {}, pNow(b)));
  // `synced`: each device note the book's own record (Pikkit, an export file) has since given its dollars and price,
  // by the note's id: a flagged "I bet" holds $0 on the device until then.
  const synced = {};
  // (and its book: a flagged slip is bet wherever Max chose, and Pikkit's record says which)
  for (const b of Object.values(nvLb().ledger)) if (b && b.via === 'note' && b.xid && b.stake > 0 && !b.res && String(b.id || '').startsWith('n:')) synced[b.id.slice(2)] = { stake: b.stake, x: b.x || null, book: b.book };
  // each position in words (nvKposWords: Kalshi's title has no stat) and with its fair chance now, as a bet in the file
  nvKposRead(acct, nvPosTtl(req)).then(() => { const P = nvKposOf(acct); res.json({ positions: nvPosOut(P.list.map(nvKposOnSlip), 'k:', rv, h => nvKposWords(h)), error: P.error, at: P.at, now: Date.now(), file, synced }); });
});

// ---- Open bets (public/open_bets.html) --------------------------------------
// POST /api/nba/open-bets { bets } — every open bet at today's fair value, for
// the Open bets page (Max, 11-29: a dashboard that reviews all open bets vs
// current lines and gives an expected profit). Two lists make up "open bets":
//   Kalshi   the account's open combo positions (read with the owner's key, so
//            only when the request carries the Kalshi passcode too);
//   Novig    Novig has no account to read: the "I bet" notes the scanner page
//            keeps on each device, which the page sends here as `bets`. Nothing
//            about them is kept on the server.
// Each bet needs the slip's row (its legs and the correlation behind its fair
// value) to be priced again: the row a Kalshi bet was bought on (NV_KLOG), the
// copy a note carries, or a board's row with the same legs, the board's own
// copy first as the most recently priced. Rows are then re-priced without
// asking anyone for a quote (scan.py / scan_kalshi.py --review): NBA, NFL and
// NHL legs are re-read off Novig's catalog, Kalshi NBA and NFL legs off
// Kalshi's public books, and the joint rebuilt at the row's own correlation.
// A row that can't be re-read (soccer and college fair values, a game under
// way, a closed line) keeps the fair value it was last priced at, with when.
// Nothing here trades, and no pass is started.
// One review at a time; the same question inside a minute gets the same answer.
const NV_KLOG_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'kalshi_bet_rows.json') : null;
let NV_KLOG = {};   // combo ticker -> { league, row, bets: [{ stake, x, p, at }] }: the row each Kalshi bet was bought on
try { if (NV_KLOG_FILE) NV_KLOG = JSON.parse(require('fs').readFileSync(NV_KLOG_FILE, 'utf8')) || {}; } catch (_) { /* no bet logged yet */ }
// (a member's buys under their own key: two accounts can hold the same combo)
const nvKlogKey = (acct, ticker) => (acct && !acct.owner ? 'm:' + acct.id + ':' : '') + ticker;
function nvKlogAdd(bet, league, row, acct) {
  if (!bet || !bet.ticker || bet.side === 'no' || !row) return;
  const k = nvKlogKey(acct, bet.ticker), e = NV_KLOG[k] || (NV_KLOG[k] = { bets: [] });
  e.league = league;
  e.row = JSON.parse(JSON.stringify(row));
  e.bets.push({ stake: bet.stake, x: bet.x, p: row.fair_x > 1 ? 1 / row.fair_x : row.j, at: Date.now() });
  for (const [t, v] of Object.entries(NV_KLOG)) if (!v.bets.some(b => b.at > Date.now() - 14 * 86400000)) delete NV_KLOG[t];
  if (NV_KLOG_FILE) nvWriteWhole(NV_KLOG_FILE, JSON.stringify(NV_KLOG));
}
const nvLegKey = legs => legs.map(L => `${L.id}:${L.side}`).sort().join('|');
// The Kalshi markets a row is held through: a Kalshi row's own legs (kalshi_legs: an old Ladder row's Kalshi look,
// on a bet kept from before the Ladder boards went, 12-9).
// (kept with the row: My bets looks for each position among every row of every board. Made again if the row is given other legs)
const NV_ROWKEYS = new WeakMap();
const nvRowLegKey = row => { if (!row) return ''; const c = NV_ROWKEYS.get(row), a = row.legs, b = row.kalshi_legs; if (c && c.a === a && c.b === b && c.n === (a ? a.length : 0)) return c.k;
  const k = nvRowLegKeyOf(row); NV_ROWKEYS.set(row, { a, b, n: a ? a.length : 0, k }); return k; };
const nvRowLegKeyOf = row => !row ? '' : row.book === 'kalshi' && Array.isArray(row.legs) && row.legs.length ? nvLegKey(row.legs.map(L => ({ id: L.id, side: L.yes === false ? 'no' : 'yes' })))
  : Array.isArray(row.kalshi_legs) && row.kalshi_legs.length ? nvLegKey(row.kalshi_legs.map(L => ({ id: L.id, side: 'yes' }))) : '';
const nvAgo = ms => { const m = Math.max(0, Math.round((Date.now() - ms) / 60000)); return m < 90 ? m + ' min ago' : m < 2880 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
const nvProbOf = fair => (Number.isFinite(fair) && fair !== 0 ? (fair > 0 ? 100 / (fair + 100) : -fair / (100 - fair)) : null);
// Which script re-prices a board's rows, and as which league: null where the fair value can't be re-read.
function nvReviewer(board, row) {
  const lg = NV_PY_LEAGUE(board);
  // (a college or soccer row is not read again off its own book, but is held to Kalshi's book on the markets the bet is on)
  if (nvPoly(board) || row.book === 'polymarket') return null;   // a Polymarket row's legs are not Kalshi markets
  if (row.book === 'kalshi' || nvKalshi(board)) return ['nba', 'nfl', 'nhl', 'cbb', 'cfb', 'soccer'].includes(lg) ? { py: NV_KALSHI_PY, lg } : null;
  // Soccer on Novig and ProphetX: the legs are Pinnacle's no-vig prices, read again off Pinnacle (scan.soccer_repin, as a
  // ↻ does). College on Novig: its legs off Novig's book (scan.REFAIR has cbb and cfb since 12-9; this list did not, so
  // My bets held every college bet at the fair value it was bet at: Max, 12-17, "Why can't these be matched").
  if (lg === 'soccer') return { py: NV_SCAN_PY, lg };
  if (NV_OWN_SCRIPT[board]) return null;
  return ['nba', 'nfl', 'nhl', 'cbb', 'cfb'].includes(lg) ? { py: NV_SCAN_PY, lg } : null;
}
function nvReviewRun(py, lg, rows) {
  return new Promise(done => {
    nvPyAsk([py, '--review', '--league', lg], { ms: 90 * 1000, input: rows }, A => {
      if (A.start) return done({ error: 'could not start: ' + A.start });
      if (A.timeout) return done({ error: 'no answer in 90 seconds' });
      const list = A.r;
      done(Array.isArray(list) && list.length === rows.length ? list : { error: A.err || 'no answer' });
    });
  });
}
const NV_KSTAT = { KXNBAPTS: 'points', KXNBAREB: 'rebounds', KXNBAAST: 'assists', KXNBA3PT: 'threes', KXNBAPRA: 'PRA', KXNBAPR: 'pts + reb', KXNBAPA: 'pts + ast', KXNBARA: 'reb + ast', KXNBASTL: 'steals', KXNBABLK: 'blocks', KXNBASTOCK: 'steals + blocks',
  KXNFLREC: 'receptions', KXNFLRECYDS: 'rec yards', KXNFLTD: 'TD', KXNFLPASSATT: 'pass att', KXNFLPASSCOMP: 'completions', KXNFLPASSYDS: 'pass yards', KXNFLPASSTDS: 'pass TD',
  KXNFLRSHATT: 'carries', KXNFLRSHYDS: 'rush yards', KXNFLRRYDS: 'rush + rec yards', KXNFLPASSINT: 'INT', KXNFLLONGREC: 'longest reception',
  KXNHLGOAL: 'goals', KXNHLAST: 'assists', KXNHLPTS: 'points' };
const nvLegText = L => String(L.text || (L.stat && L.line != null ? `${L.side === 'under' ? 'under' : 'over'} ${L.line} ${L.stat}` : '') || '');
// The same for a tracker's bet, whose legs are in its own words and order (Max, 12-20, a Pikkit NHL bet's card: "Not
// showing which EV moved"): each of the row's legs' fair chance when bet, off the bet's legs (the scans' reading,
// nvLedgerFill), matched by the game's lines (nvGameLegOrder) or by stat, line and side (nvLegOrder). Every leg or none.
function nvExportWas(b, row) {
  if (!b || !row || !Array.isArray(b.legs) || !Array.isArray(row.legs) || !b.legs.length || !b.legs.every(L => L && L.p > 0 && L.p < 1)) return null;
  // (a lower game Over beside both team totals is on the board's slip at a higher one: nvForcedTotal, 12-22)
  const ord = (b.legs.every(L => L.pick) && (nvGameLegOrder(row, b.legs) || nvGameLegOrder(row, nvForcedTotal(b.legs)))) || nvLegOrder(b.legs, row.legs);
  return ord ? { of: (text, i) => { const j = ord.indexOf(i); return j >= 0 ? b.legs[j].p : null; } } : null;
}
// Each leg's fair chance when the bet was made (Max, 12-1: save the FV of each line so we can track which ones
// move). The ledger keeps every bet's slip as it was bought, each leg with its fair chance (nvLedgerSlip); a
// slip bought more than once is its bets' own, by stake. Returned as a lookup by the leg's words, and in order.
function nvLegsWhenBet(entries) {
  const by = new Map(), first = [];
  for (const b of entries) {
    const w = b.stake > 0 ? Number(b.stake) : 1;
    const ls = Array.isArray(b.legs) ? b.legs : [], same = new Set(ls.map(L => String((L || {}).text || '').slice(0, 80))).size < ls.length;
    // (two legs with the same words, as two teammates' "25+ points": told apart by their place, Max, 12-1)
    ls.forEach((L, i) => {
      if (!(L && L.p > 0 && L.p < 1)) return;
      const t = (same ? i + '|' : '') + String(L.text || '').slice(0, 80), o = by.get(t) || by.set(t, { w: 0, s: 0 }).get(t);
      o.w += w; o.s += w * L.p;
      if (b === entries[0]) first[i] = L.p;
    });
  }
  return entries.length ? { of: (text, i, n) => { const o = by.get(String(text || '').slice(0, 80)) || by.get(i + '|' + String(text || '').slice(0, 80)); return o ? o.s / o.w : entries.length === 1 && entries[0].legs.length === n && first[i] ? first[i] : null; } } : null;
}
// A started bet's fair value: the ledger's close (nvLedgerClose: the slip priced again in the last quarter hour
// before its game), the bets' own by stake where a slip was bought more than once, each leg's by its market.
// null where no entry has one (a board that is not read again, a bet from before the ledger).
function nvCloseOf(entries) {
  const had = (entries || []).filter(b => b && b.close && b.close.p > 0 && b.close.p < 1);
  if (!had.length) return null;
  const w = b => (b.stake > 0 ? Number(b.stake) : 1), last = had.reduce((a, b) => (b.close.at > a.close.at ? b : a));
  const legs = new Map();
  ((last.row && last.row.legs) || []).forEach((L, i) => { const q = (last.close.legs || [])[i]; if (L && L.id && q > 0 && q < 1) legs.set(String(L.id), q); });
  return { p: had.reduce((t, b) => t + w(b) * b.close.p, 0) / had.reduce((t, b) => t + w(b), 0), at: last.close.at, legs };
}
const nvLegsOfRow = row => (row && Array.isArray(row.legs) ? [{ stake: 1, legs: row.legs.map(L => ({ text: nvLegText(L), p: L.p })) }] : []);
// My bets' "now", leg by leg, at the same reads the boards show (Max, 12-14: "I'm getting a lot of bad Down EV movement").
// The review (scan.py / scan_kalshi.py --review) reads each leg again itself: Novig's off its catalog, the top of its
// book, where the boards and the Bet price a Novig leg off each side walked to $1,000 (depth.py, 12-10) and the
// minute's refresh (leg_refresh.py) blends the three exchanges the same way. A bet's fair value when bet was the
// board's, so its move to "now" was partly the change of ruler. Here each leg the boards have a read of in the last
// LEG_LIVE_MAX_S (the minute's refresh, or a board's own newer read) takes that read, and the slip's joint is moved to
// it as the boards move a row (legFair.moveJoint, at the r the review's joint implies). A leg with no such read keeps
// the review's. The fair value when bet (j0) is the review's: the same r, so it stands. null: nothing to change.
// LEG_REFRESH=0 or a stale refresh: the review alone, as before.
function nvOpenLegsLive(league, row, got) {
  if (process.env.LEG_REFRESH === '0' || !row || !Array.isArray(row.legs) || !got || !Array.isArray(got.legs) || got.legs.length !== row.legs.length) return null;
  const sport = nvLegSport(league);
  if (!sport) return null;
  const nowS = Date.now() / 1000;
  if (!NV_LEGLIVE.at || !(nowS - Number(NV_LEGLIVE.at) <= LEG_LIVE_MAX_S)) return null;
  let idx;
  try { idx = nvLegIdx(); } catch (_) { return null; }
  const old = got.legs.map(g => Number(g && g.p)), now = old.slice(), took = [];
  row.legs.forEach((L, i) => {
    if (!L || L.from != null || L.src === 'held') return;
    let k = '';
    try { k = LEG_FAIR.legKey(sport, L, row, i); } catch (_) { return; }
    const e = k && (idx.get(k) || {})[LEG_FAIR.keySide(k, L)];
    if (!e || !(e.p > 0 && e.p < 1) || !(nowS - Number(e.at) <= LEG_LIVE_MAX_S)) return;
    if (Math.abs(e.p - old[i]) > 1e-9) { now[i] = e.p; took.push(i); }
  });
  if (!took.length || !old.every(p => p > 0 && p < 1)) return null;
  const j = LEG_FAIR.moveJoint(Object.assign({}, row, { j: got.j }), old, now);
  if (!(j > 1e-6 && j < 1 - 1e-6)) return null;
  return { j, legs: got.legs.map((g, i) => (took.includes(i) ? Object.assign({}, g, { p: now[i], read: true, live: true }) : g)), took };
}
// A Kalshi combo in words (Max, 12-15, Compare: "no Jamal Murray: 6+,yes Nikola Jokić: 10+,..." shown as it came):
// Kalshi's title names each leg's player and milestone but not the stat, which is in the leg's market ticker
// (KXNBAAST-...-DENJMURRAY-6 is assists). "Jamal Murray under 6 assists · Nikola Jokić 10+ assists · ...", in the
// board's words, which the pages shorten (legtext.js: "Jamal Murray U5.5 AST"). '' where a leg can't be read so.
// A game line beside a player's leg is in words too (nvKline: "Daniss Jenkins under 25 PRA · SAS -9.5"; 2027-01-01).
// A combo of game lines alone is '' here: a page matches these words to its slips, and "Over 58.5 1Q" names no game
// (nvKlineWords has them, for a list that knows the game).
function nvKposWords(h) {
  const legs = h && Array.isArray(h.legs) ? h.legs : [], parts = String((h && h.title) || '').split(',').map(s => s.trim());
  if (!legs.length || parts.length !== legs.length) return '';
  // (a double-double's part is the player's name alone, "yes Alperen Sengun", its market KXNBA2D-...-HOUASENGUN28; 12-23)
  const lines = legs.map((L, i) => nvKline(L, parts[i]));
  if (lines.every(Boolean)) return '';
  const got = parts.map((s, i) => (lines[i] ? null : /^(yes|no) (.+?): (\d+)\+$/.exec(s) || /^(yes|no) ([^:\d]+)$/.exec(s)));
  if (!got.every((m, i) => m || lines[i])) return '';
  const used = new Set(lines.map((x, i) => (x ? i : -1)));
  const out = legs.map((L, at) => {
    if (lines[at]) return lines[at].text;
    const t = String(L.id || '').split('-'), st = NV_KSTAT[t[0]], n = t[t.length - 1], code = String(t[t.length - 2] || '');
    if (t[0] === 'KXNBA2D') {
      const i = got.findIndex((m, k) => !used.has(k) && !m[3] && m[1] === L.side && n.includes(nvLastCode(m[2])));
      if (i < 0) return null;
      used.add(i);
      return got[i][2] + (L.side === 'no' ? ' no double-double' : ' double-double');
    }
    if (!st || !/^\d+$/.test(n)) return null;
    // the title's part for this leg: the same side and milestone, and the player's last name in the market's code
    const i = got.findIndex((m, k) => !used.has(k) && m[1] === L.side && m[3] === n && code.includes(nvLastCode(m[2])));
    if (i < 0) return null;
    used.add(i);
    return got[i][2] + ' ' + (L.side === 'no' ? 'under ' + n + ' ' : n + '+ ') + st;
  });
  return out.every(Boolean) ? out.join(' · ') : '';
}
// A Kalshi game-line market as the boards read it, off its ticker and the side held (Max, 2027-01-01, "Weird match": a bet
// of PHI -11.5 with the 1Q Over 60.5 listed as "Philadelphia wins by 12+ PTS / 61+ PTS", Kalshi's title, which names no
// quarter). "KXNBASPREAD-27JAN01PHIMIL-PHI12" is PHI -11.5 and its No MIL +11.5; "KXNBA1QTOTAL-...-61" is Over 60.5 1Q.
// said: the title's own part for the leg, whose number is taken where it is the ticker's line. null: not a game line.
const NV_KTEAM = { nfl: { JAC: 'JAX', WAS: 'WSH' } };   // Kalshi's code -> the boards' (scan_kalshi.py NFL_TEAM)
function nvKline(L, said) {
  const id = String((L && L.id) || ''), t = id.split('-'), m = /^KX([A-Z]+?)(1H|2H|[1-4]Q|[1-3]P)?(GAME|SPREAD|TEAMTOTAL|TOTAL)?$/.exec(t[0]);
  if (!m || !(m[2] || m[3]) || t.length !== 3 || NV_KSTAT[t[0]]) return null;
  const lg = nvKLeague(id), kind = m[3] || 'GAME', per = m[2] ? ' ' + m[2] : '', yes = L.side !== 'no', c = /^([A-Z]*)(\d*)$/.exec(t[2]);
  if (lg === 'other' || !c || (kind === 'TOTAL' ? !c[2] : !c[1]) || (kind !== 'GAME' && !c[2])) return null;
  const nm = x => ((NV_KTEAM[lg] || {})[x] || x), g = t[1].replace(/^\d\d[A-Z]{3}\d\d(\d{4})?/, '');
  const team = nm(c[1]), other = g.startsWith(c[1]) ? nm(g.slice(c[1].length)) : g.endsWith(c[1]) ? nm(g.slice(0, -c[1].length)) : '';
  const was = /(?:over|than) (\d+(?:\.\d+)?)/i.exec(String(said || '')), n = kind === 'GAME' ? 0 : was && Math.abs(was[1] - c[2]) <= 1 ? Number(was[1]) : c[2] - 0.5;
  const text = kind === 'TOTAL' ? (yes ? 'Over ' : 'Under ') + n + per
    : kind === 'TEAMTOTAL' ? team + per + ' team total ' + (yes ? 'Over ' : 'Under ') + n
    : kind === 'SPREAD' ? (yes ? team + ' -' + n : other ? other + ' +' + n : 'no ' + team + ' -' + n) + per
    : c[1] === 'TIE' ? (yes ? '' : 'no ') + 'tie' + per
    : yes ? team + per + ' moneyline' : !per && other && lg !== 'nfl' && lg !== 'soccer' ? other + ' moneyline' : team + ' not to win' + per;
  return { id, ev: t[1], yes, who: t[0] + '|' + c[1], n, text };
}
// A combo of one game's lines in the boards' words, "PHI -11.5 · Over 60.5 1Q"; '' where a leg is not a game line.
function nvKlineWords(h) {
  const legs = h && Array.isArray(h.legs) ? h.legs : [], parts = String((h && h.title) || '').split(',').map(s => s.trim());
  const out = legs.map((L, i) => nvKline(L, parts.length === legs.length ? parts[i] : ''));
  return out.length && out.every(Boolean) ? out.map(x => x.text).join(' · ') : '';
}
// A held combo with a game line that no board has a row of, put on its twin: the Kalshi boards' slip of the same game's
// markets, teams and sides at other numbers (nvTwinRow's rule, which is for players' props). The nearest by its
// numbers, then the newest. Its legs are the bet's own markets: a market another slip has is that slip's leg, with every
// book it is priced off; else the twin's leg moved to it, with no other book's market left on it. { league, row, old
// (the twin's legs' chances, which its joint stands on) }; nvLineTwinAt prices it. null: no such slip.
function nvLineTwin(h) {
  const held = h && Array.isArray(h.legs) ? h.legs : [], parts = String((h && h.title) || '').split(',').map(s => s.trim());
  if (held.length < 2) return null;
  // one leg as { who (series | team, or a player's code), n, yes, line }
  const read = (L, said) => { const g = nvKline(L, said), t = String((L && L.id) || '').split('-'); if (g) return Object.assign(g, { line: true });
    return NV_KSTAT[t[0]] && t.length === 4 && /^\d+$/.test(t[3]) ? { id: L.id, ev: t[1], yes: L.side !== 'no', who: t[0] + '|' + t[2], n: t[3] - 0.5 } : null; };
  const want = held.map((L, i) => read(L, parts.length === held.length ? parts[i] : ''));
  if (!want.every(Boolean) || !want.some(w => w.line) || want.some(w => w.ev !== want[0].ev)) return null;
  const has = new Map();   // "id|yes" -> the newest board leg on that very market and side
  let best = null;
  for (const [k, B] of NV_BOARDS) {
    const league = k.split(':')[0];
    if (!nvKalshi(league) || nvPoly(league)) continue;
    for (const r of B.rows.values()) {
      if (r.book !== 'kalshi' || !Array.isArray(r.legs) || !r.legs.some(L => L && nvKevent(L) === want[0].ev)) continue;
      for (const L of r.legs) if (L && L.from == null) { const q = L.id + '|' + (L.yes !== false), o = has.get(q); if (!o || (r.at || 0) > o.at) has.set(q, { at: r.at || 0, L }); }
      if (r.legs.length !== want.length || r.kind === 'dd' || r.forced || !(r.j > 0 && r.j < 1) || !r.legs.every(L => L && L.from == null && L.p > 0 && L.p < 1)) continue;
      const used = new Set(), map = r.legs.map(L => {
        const g = read({ id: L.id, side: L.yes === false ? 'no' : 'yes' }), i = g ? want.findIndex((w, q) => !used.has(q) && w.ev === g.ev && w.who === g.who && w.yes === g.yes) : -1;
        if (i >= 0) used.add(i);
        return i;
      });
      if (!map.every(i => i >= 0)) continue;
      const far = r.legs.reduce((t, L, i) => t + Math.abs(Math.abs(Number(L.line) || 0) - want[map[i]].n), 0);
      if (!best || far < best.far || (far === best.far && (r.at || 0) > (best.row.at || 0))) best = { league, row: r, map, far };
    }
  }
  if (!best) return null;
  const r = best.row, legs = r.legs.map((L, i) => {
    const w = want[best.map[i]], own = L.id === w.id ? { L } : has.get(w.id + '|' + w.yes);
    if (own) return Object.assign({}, own.L);
    const a = String(Math.abs(Number(L.line) || 0)), n = Math.round(w.n + 0.5), st = NV_KSTAT[String(w.id).split('-')[0]] || L.stat;
    const M = Object.assign({}, L, { id: w.id, line: Number(L.line) < 0 ? -w.n : w.n, twin: L.id, text: w.line ? w.text : w.yes ? n + '+ ' + st : 'under ' + n + ' ' + st });
    if (typeof L.lk === 'string') M.lk = L.lk.split('|').map(x => x.replace(/^[\d.]+/, v => (v === a ? String(w.n) : v))).join('|');
    for (const f of ['nv', 'nv_u', 'nv_unread', 'ex', 'fvb', 'src', 'read_at', 'sharp', 'fair', 'no', 'width']) delete M[f];
    return M;
  });
  const row = Object.assign({}, r, { key: legs.map(L => L.id + (L.yes === false ? ':n' : '')).join(','), legs, label: legs.map(nvLegText).join(' · '), twin: r.key });
  for (const f of ['combo', 'slip_x', 'kalshi_x', 'quote', 'raw_x', 'books', 'ev', 'qk', 'wager', 'legfair']) row[f] = undefined;
  return { league: best.league, row, old: r.legs.map(L => L.p), want: best.map.map(i => held[i]) };
}
// ... at its own legs' fair chances now (xf: nvXtraFair's, by market and side): the twin's joint moved to them
// (legFair.moveJoint, as every refresh moves a slip). null where a leg has none: the bet is then shown with no fair value.
function nvLineTwinAt(tw, xf) {
  const now = tw.want.map(L => (xf.get(String(L.id) + ':' + (L.side === 'no' ? 'no' : 'yes')) || {}).p);
  if (!now.every(p => p > 0 && p < 1)) return null;
  const j = LEG_FAIR.moveJoint(tw.row, tw.old, now), at = Date.now() / 1000;
  if (!(j > 1e-6 && j < 1 - 1e-6)) return null;
  return { league: tw.league, row: Object.assign({}, tw.row, { j, fair_x: 1 / j, fair: nvAmerOf(j), legs_x: 1 / now.reduce((a, b) => a * b, 1), at, fv_at: at,
    legs: tw.row.legs.map((L, i) => Object.assign({}, L, { p: now[i], fair: nvAmerOf(now[i]), read_at: at })) }) };
}
// A player combo nvKposWords can't read is said in the log once, with its legs as Kalshi gave them (Max, 12-23, his
// Henderson bet under his card as "yes Scoot Henderson: 15+,yes Scoot Henderson: 4+": "These show weird").
const NV_KUNREAD = new Set();
function nvKposUnread(list) {
  for (const h of list) {
    if (!h || NV_KUNREAD.has(h.ticker)) continue;
    const w = nvKposWords(h), prot = (h.legs || []).some(L => L.prot);
    if (prot || h.alone) console.log('[kalshi] a bet ' + (prot ? 'with protection on' : 'the list gave no legs for, asked by itself') + ': ' + h.ticker + ' ' + (w || h.title));
    else if (w || !/(yes|no) [^,]+?: \d+\+/.test(String(h.title || ''))) continue;
    NV_KUNREAD.add(h.ticker);
    if (!w) console.log('[kalshi] a bet\'s legs not read: ' + h.ticker + ' "' + h.title + '" legs ' + JSON.stringify(h.legs || null));
  }
}
// A player's last name as Kalshi's market codes spell it (DENNJOKIC: Nikola Jokić)
const nvLastCode = name => String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().split(/\s+/).pop().toUpperCase().replace(/[^A-Z]/g, '');
// Polymarket's stats as Kalshi's NBA series
const NV_POLY_SERIES = { pts: 'KXNBAPTS', reb: 'KXNBAREB', ast: 'KXNBAAST', tpm: 'KXNBA3PT', pra: 'KXNBAPRA' };
// A bet no board has a row of, priced as its build's slip on the Kalshi boards at its own lines (Max, 12-15: his Usage
// swap bets on Murray and Jokić, Kalshi's at Jokić 10+ assists and Polymarket's the same legs, "not on the board now"
// with no fair value, the board's swap slip at Jokić 8+). The slip of the same players, stats and sides at other
// milestones, the newest, is its twin: its legs are put on the bet's markets and the review reads them again off the
// books (scan_kalshi.reprice, as a ↻ does), the joint moved with them at the twin's correlation. want: one per leg,
// { series, code (the market's player code, or a last name in it), n (the milestone), yes }. null: no twin.
function nvTwinRow(want) {
  if (!Array.isArray(want) || want.length < 2 || !want.every(w => w && w.series && w.code && /^\d+$/.test(String(w.n)))) return null;
  let best = null;
  for (const [k, B] of NV_BOARDS) {
    const league = k.split(':')[0];
    if (!nvKalshi(league) || nvPoly(league) || NV_PY_LEAGUE(league) !== 'nba') continue;
    for (const r of B.rows.values()) {
      if (r.book !== 'kalshi' || !Array.isArray(r.legs) || r.legs.length !== want.length || r.kind === 'dd' || r.forced || !(r.j > 0 && r.j < 1)) continue;
      if (best && (best.row.at || 0) >= (r.at || 0)) continue;
      const used = new Set(), map = r.legs.map(L => {
        if (!L || L.from != null) return -1;
        const t = String(L.id || '').split('-'), code = String(t[t.length - 2] || ''), yes = L.yes !== false;
        const i = want.findIndex((w, q) => !used.has(q) && w.series === t[0] && w.yes === yes && code.includes(w.code));
        if (i >= 0) used.add(i);
        return i;
      });
      if (map.every(i => i >= 0)) best = { league, row: r, map };
    }
  }
  if (!best) return null;
  const r = best.row;
  const names = String(r.player || '').split(' + ');
  const legs = r.legs.map((L, i) => {
    const w = want[best.map[i]], t = String(L.id).split('-'), n = Number(w.n), st = NV_KSTAT[t[0]] || L.stat;
    const id = w.id || t.slice(0, -1).concat(String(n)).join('-');
    const M = Object.assign({}, L, { id, line: n - 0.5, text: w.yes ? n + '+ ' + st : 'under ' + n + ' ' + st, twin: L.id });
    for (const f of ['nv', 'nv_u', 'nv_unread', 'fvb', 'src', 'read_at', 'sharp', 'fair', 'no', 'width']) delete M[f];
    return M;
  });
  // each leg's player, for the label: the twin's own label's word before the leg ("Murray 25+ points")
  const lab = String(r.label || '').split(' · ');
  const label = legs.map((L, i) => { const who = names.length > 1 && lab.length === legs.length ? lab[i].split(' ')[0] : ''; return (who && !/^(\d|under$)/.test(who) ? who + ' ' : '') + L.text; }).join(' · ');
  return { league: best.league, row: Object.assign({}, r, { key: legs.map(L => L.id + (L.yes === false ? ':n' : '')).join(','), legs, label, twin: r.key, combo: undefined, slip_x: undefined, quote: undefined, books: undefined }) };
}
// The want of a Kalshi combo's legs (nvTwinRow), off its market tickers
const nvKposWant = h => (h && Array.isArray(h.legs) ? h.legs.map(L => { const t = String(L.id || '').split('-');
  return t.length >= 4 ? { series: t[0], code: t[t.length - 2], n: t[t.length - 1], yes: L.side !== 'no', id: String(L.id) } : null; }) : []);
// ... and of a Polymarket combo's (its players' props: the stat as Kalshi's series, the player by last name)
const nvPposWant = h => (h && Array.isArray(h.legs) ? h.legs.map(L => (L && NV_POLY_SERIES[L.stat] && L.player && Number.isFinite(Number(L.line))
  ? { series: NV_POLY_SERIES[L.stat], code: nvLastCode(L.player), n: String(Math.round(Number(L.line) + 0.5)), yes: L.side !== 'no' } : null)) : []);
// A Kalshi combo of a board's slip and legs from other games (Max, 12-16: the Heat +1.5 1H and Over 118.5 1H slip
// bought with the Rockets to win added, a leg Kalshi needed: "I had to add dummy line. Price it out", then "I want the
// app to match it. So I don't bet it again"). Its legs are split by game (the market ID's middle part, 26DEC16MIAMEM);
// where one game's legs are a board's slip, on any board (nvRowLegKey), that is its slip: { key (the slip's markets,
// as a row's lk), core (those legs), extra (the other games' legs) }. null where it is one game, or no board has such
// a slip. Worked out once a minute a combo; only a combo of three or more legs over two or more games is looked at.
const NV_KSPLIT = new Map();   // ticker -> { at, v }
const nvKevent = L => String((L && L.id) || '').split('-')[1] || '';
function nvKposSplit(h) {
  if (!h || !h.ticker || !Array.isArray(h.legs) || h.legs.length < 3) return null;
  const c = NV_KSPLIT.get(h.ticker), now = Date.now();
  if (c && now - c.at < 60 * 1000) return c.v;
  const groups = new Map();
  for (const L of h.legs) { const e = nvKevent(L); if (!e) { groups.clear(); break; } (groups.get(e) || groups.set(e, []).get(e)).push(L); }
  let v = null;
  if (groups.size >= 2) {
    const want = new Map();
    for (const [e, ls] of groups) if (ls.length >= 2) want.set(nvLegKey(ls), e);
    let best = null;
    if (want.size) for (const B of NV_BOARDS.values()) for (const r of B.rows.values()) {
      const rk = Array.isArray(r.legs) && r.legs.length >= 2 && r.legs.length < h.legs.length ? nvRowLegKey(r) : '', e = rk && want.get(rk);
      if (e && (!best || groups.get(e).length > groups.get(best).length)) best = e;
    }
    if (best) v = { key: nvLegKey(groups.get(best)), core: groups.get(best), extra: h.legs.filter(L => nvKevent(L) !== best) };
  }
  if (NV_KSPLIT.size > 500) NV_KSPLIT.clear();
  NV_KSPLIT.set(h.ticker, { at: now, v });
  return v;
}
// A position as the pages match it to a slip: a combo with legs from other games (nvKposSplit) is held on its slip,
// legs its slip's markets alone (allLegs: every leg Kalshi lists; extra: the other games' legs in words). The pages'
// flags, their cards' dollars and Compare all match a position by its legs: the slip then shows it was bet.
const nvKposOnSlip = h => { const sp = nvKposSplit(h); return sp ? Object.assign({}, h, { legs: sp.core, allLegs: h.legs, extra: sp.extra.map(nvKlegWords) }) : h; };
// A Kalshi game-line market in words, off its ticker: "HOU to win", "no MEM spread 2", "total 119" (KXNBAGAME-26DEC16MILHOU-HOU)
function nvKlegWords(L) {
  const t = String((L && L.id) || '').split('-'), code = t.length >= 3 ? t[t.length - 1] : '', k = t[0] || '';
  const kind = (typeof NV_KLINE !== 'undefined' && NV_KLINE[k]) || NV_KSTAT[k] || '';
  const w = /GAME$/.test(k) && code ? code + ' to win' : kind && code ? (NV_KSTAT[k] && /^\d+$/.test(code) ? code + '+ ' + kind : code + ' ' + kind) : String((L && L.id) || '');
  return (L && L.side === 'no' ? 'no ' : '') + w;
}
// Each leg from another game priced on its own (its game is not the slip's, so nothing joins them; the combo's fair
// is the slip's times each). A board's row with the same Kalshi market (its own leg, or the market its leg was priced
// beside: L.ex) gives the leg its fair as every board has it (the newest read, legFair's); else Kalshi's own book on the
// market (scan_kalshi.py --leg-fair: the feed, else the listing; the one rule for a line). Kept a minute; once the
// market's game has started its last fair before the start is kept (a started game's book is the score so far).
// Map "id:side" -> { p, why, src }.
const NV_KXFAIR = new Map();   // "id:side" -> { at, p, why, starts, src }
async function nvXtraFair(legs) {
  const now = Date.now(), out = new Map(), ask = [];
  let idx = null;
  try { idx = nvLegIdx(); } catch (_) { /* the rows' own reads */ }
  for (const L of legs) {
    const k = String(L.id) + ':' + (L.side === 'no' ? 'no' : 'yes'), yes = L.side !== 'no', had = NV_KXFAIR.get(k);
    if (had && had.p > 0 && had.starts > 0 && had.starts <= now) { out.set(k, had); continue; }   // (held at its last read before the start)
    if (had && now - had.at < 60 * 1000) { out.set(k, had); continue; }
    let best = null;
    for (const [bk, B] of NV_BOARDS) {
      const league = bk.split(':')[0], sport = nvLegSport(league);
      for (const r of B.rows.values()) {
        if (!Array.isArray(r.legs)) continue;
        r.legs.forEach((M, i) => {
          if (!M || !(M.p > 0 && M.p < 1)) return;
          const own = r.book === 'kalshi' && M.id === L.id, ex = M.ex && M.ex.kalshi && M.ex.kalshi.id === L.id;
          if (!own && !ex) return;
          const mYes = own ? M.yes !== false : M.ex.kalshi.yes !== false;
          let p = M.p, at = r.at || 0;
          if (idx && sport) { const lk = LEG_FAIR.legKey(sport, M, r, i), e = lk && (idx.get(lk) || {})[LEG_FAIR.keySide(lk, M)]; if (e && e.p > 0 && e.p < 1 && (e.at || 0) >= at) { p = e.p; at = e.at; } }
          if (mYes !== yes) p = 1 - p;
          if (!best || at > best.at) best = { p, at, starts: Number(r.starts) || 0 };
        });
      }
    }
    if (best && !(best.starts > 0 && best.starts <= now && !had)) { const v = { at: now, p: best.p, starts: best.starts, src: 'board' }; NV_KXFAIR.set(k, v); out.set(k, v); continue; }
    ask.push({ id: String(L.id), yes, k });
  }
  if (ask.length) {
    const got = await new Promise(done => nvPyAsk([NV_KALSHI_PY, '--leg-fair'], { ms: 45 * 1000, input: ask.map(a => ({ id: a.id, yes: a.yes })) }, A => done(Array.isArray(A.r) ? A.r : { error: A.start || (A.timeout ? 'no answer in 45 seconds' : A.err || 'no answer') })));
    ask.forEach((a, i) => {
      const g = Array.isArray(got) ? got[i] || {} : { why: 'Kalshi\'s book was not read: ' + got.error }, had = NV_KXFAIR.get(a.k), starts = Number(g.starts) || 0;
      // (a started game's book: the last fair before the start, else none)
      const v = starts > 0 && starts <= now ? (had && had.p > 0 ? had : { at: now, why: 'its game has started', starts })
        : g.p > 0 && g.p < 1 ? { at: now, p: g.p, starts, src: 'kalshi' } : { at: now, why: String(g.why || 'no fair value'), starts };
      NV_KXFAIR.set(a.k, v); out.set(a.k, v);
    });
  }
  if (NV_KXFAIR.size > 500) for (const [k, v] of NV_KXFAIR) if (now - v.at > 86400000) NV_KXFAIR.delete(k);
  return out;
}
async function nvOpenBets(notes, kalshiOk, acct) {   // acct: the Kalshi passcode's account (kalshiOk): its own positions, in its own book
  const now = Date.now(), items = [];
  // every board's rows, to find a bet's slip as the boards have it now
  const board = [];
  for (const [k, B] of NV_BOARDS) { const [league, wide] = k.split(':'); for (const row of B.rows.values()) board.push({ league, wide, row }); }
  // The same slip on any board (the same player, and each leg's stat, line and side), the newest copy: a board not
  // scanned for a while (a Polymarket board is fetched by hand) holds a fair value the boards on Auto-scan have
  // moved on from (Max, 12-3: My bets at +194 off the Polymarket board two hours old, the Novig board at +180).
  const legSig = nvLegSig, slipSig = nvSlipSig;
  const newestOf = new Map();
  for (const x of board) { const k = slipSig(x.row), had = k && newestOf.get(k); if (k && (x.row.fair_x > 1 || (x.row.j > 0 && x.row.j < 1)) && (!had || (x.row.at || 0) > (had.row.at || 0))) newestOf.set(k, x); }
  const onBoard = (league, key) => { const hit = board.filter(x => x.league === league && x.row.key === key).sort((a, b) => (b.row.at || 0) - (a.row.at || 0))[0]; return hit ? hit.row : null; };
  // A note is open until about five hours after its game starts (a day after it was saved where it has no start), as on the scanner page.
  const live = (Array.isArray(notes) ? notes : []).filter(b => b && typeof b === 'object' && Number(b.stake) > 0 && !nvUnbetHas('n:' + b.id) &&   // (a note let go: nvPikkitUnbet, nvKalshiUnbet)
   
    (Number(b.starts) > 0 ? Number(b.starts) + 5 * 3600000 : Number(b.at) + 86400000) > now).slice(0, 400);
  let kalshi = { read: false, error: null, at: 0 };
  const taken = new Set();   // notes that are a Kalshi position's own record
  if (kalshiOk) {
    await nvKposRead(acct);
    const KP = nvKposOf(acct);
    kalshi = { read: !KP.error, error: KP.error, at: KP.at };
    // (a combo of a slip and legs from other games: matched and priced as its slip, the other legs each on its own: nvKposSplit)
    const splits = new Map(KP.list.map(h => [h, nvKposSplit(h)]).filter(x => x[1]));
    // (a combo with a game line, on no board and not bought here: its slip at the nearest numbers, nvLineTwin, each leg priced on its own market)
    const rowed = new Map();   // a row's markets -> its newest copy
    for (const x of board) { const k = nvRowLegKey(x.row), had = k && rowed.get(k); if (k && (!had || (x.row.at || 0) > (had.row.at || 0))) rowed.set(k, x); }
    const ltw = new Map(KP.list.filter(h => h && Array.isArray(h.legs) && h.legs.length && !splits.has(h) && !rowed.has(nvLegKey(h.legs))).map(h => [h, nvLineTwin(h)]).filter(x => x[1]));
    const ask = [].concat(...[...splits.values()].map(sp => sp.extra), ...[...ltw.values()].map(t => t.want));
    const xf = ask.length ? await nvXtraFair(ask) : new Map();
    const pause = nvPieces();
    for (const h of KP.list) {
      const wait = pause(); if (wait) await wait;
      const sp = splits.get(h) || null;
      const extra = sp ? sp.extra.map(L => Object.assign({ text: nvKlegWords(L) + ' (another game)' }, xf.get(String(L.id) + ':' + (L.side === 'no' ? 'no' : 'yes')) || { why: 'no fair value' })) : null;
      const xp = extra && extra.every(e => e.p > 0) ? extra.reduce((t, e) => t * e.p, 1) : null;
      const hk = sp ? sp.key : h.legs && h.legs.length ? nvLegKey(h.legs) : '';
      const log = NV_KLOG[nvKlogKey(acct, h.ticker)];
      const mine = hk ? live.filter(b => b.row && nvRowLegKey(b.row) === hk) : [];
      mine.forEach(b => taken.add(b));
      const seen = (hk && rowed.get(hk)) || null;
      // (no row of these markets anywhere: its build's slip at other milestones, put on these, nvTwinRow)
      const twin = !seen && !(log && log.row) && !(mine[0] && mine[0].row) ? nvTwinRow(nvKposWant(sp ? { legs: sp.core } : h)) || (ltw.has(h) ? nvLineTwinAt(ltw.get(h), xf) : null) : null;
      const league = (seen && seen.league) || (log && log.league) || (mine[0] && String(mine[0].board)) || (twin && twin.league) || '';
      const row = (seen && seen.row) || (log && log.row) || (mine[0] && mine[0].row) || (twin && twin.row) || null;
      // the fair value when it was bought: the bets' own, by stake
      const was = log && log.bets.length ? log.bets : mine.map(b => ({ stake: Number(b.stake), p: nvProbOf(Number(b.fair)) })).filter(b => b.p);
      const wsum = was.reduce((t, b) => t + (b.p ? b.stake : 0), 0);
      const fees = Number(h.fees) > 0 ? Number(h.fees) : 0;
      // the legs when bought: the ledger's entries for this combo, or the row the Bet button bought it on
      const kept = Object.values(nvLb().ledger).filter(b => b && b.book === 'kalshi' && b.via !== 'history' && !b.res && Array.isArray(b.legs) && ((b.ticker && b.ticker === h.ticker) || (hk && b.legkey === hk)));
      const aw = row || (new Set((h.legs || []).map(L => String(L.id || '').split('-')[1])).size < 2 && (nvKposWords(h) || nvKlineWords(h))) ? null : nvAcctWords('kalshi', h);   // (on no board: a parlay across games, a mix of props and lines)
      items.push({ id: 'k:' + h.ticker, book: 'kalshi', ticker: h.ticker, board: league, row, live: !!seen, was: nvLegsWhenBet(kept.length ? kept : nvLegsOfRow(log && log.row)), close: nvCloseOf(kept),
        player: row ? row.player : aw ? aw.title : '', team: row ? row.team || '' : '', label: (row ? row.label : aw ? aw.label : nvKposWords(h) || nvKlineWords(h) || h.title || h.ticker) + (row && extra ? ' + ' + extra.map(e => e.text).join(' + ') : ''), title: h.title || '',
        starts: (row && Number(row.starts) > 0 ? Number(row.starts) : null) || (kept.map(b => Number(b.starts)).find(v => v > 0) || null), in: h.cost + fees, fees, pays: Math.abs(h.contracts), no: h.contracts < 0,
        // (with legs from other games: the slip's fair when bet times theirs now; the scans' guess at the slip's price, the
        // combo's less what the other legs cost at their fair)
        p0: wsum > 0 ? (extra && !xp ? null : was.reduce((t, b) => t + (b.p ? b.p * b.stake : 0), 0) / wsum * (xp || 1)) : extra ? (xp ? (v => (v > 0 ? v * xp : null))(nvKposGuess(Object.assign({}, h, { cost: h.cost / xp, fees: (Number(h.fees) || 0) / xp }), league, row)) : null) : nvKposGuess(h, league, row),
        guess: !(wsum > 0) && (NV_KGUESS.get(h.ticker) || {}).p > 0 ? true : undefined, extra: row ? extra : null,
        legs0: aw ? aw.said : !row && h.legs ? h.legs.map(L => { const t = String(L.id || '').split('-'), st = NV_KSTAT[t[0]], n = t[t.length - 1]; if (t[0] === 'KXNBA2D') return L.side === 'no' ? 'no double-double' : 'double-double'; return st && /^\d+$/.test(n) ? (L.side === 'no' ? 'under ' + n + ' ' : n + '+ ') + st : String(L.id || ''); }) : null });
    }
  }
  // The Polymarket account's open combos (Max, 12-2: "Poly should just match Kalshi ... And pull my bets as well"),
  // as Kalshi's above: each with the row it was bought on where one is known (a board's row on the same markets,
  // the Bet button's ledger entry, a note's row), else Polymarket's words for its legs.
  let poly = { read: false, error: null, at: 0 };
  const mem = !!acct && !acct.owner;
  if (kalshiOk && (mem ? KA.hasPoly(acct) : nvPolyKeyed())) {
    const PP = mem ? await nvPposReadM(acct) : (await nvPposRead(), NV_PPOS);
    poly = { read: !PP.error, error: PP.error, at: PP.at };
    for (const h of PP.list) {
      const hk = h.legs && h.legs.length ? nvLegKey(h.legs) : '';
      const mine = live.filter(b => nvPoly(String(b.board)) && b.row && ((b.row.combo && b.row.combo === h.ticker) || (hk && nvPolyLegKey(b.row) === hk)));
      mine.forEach(b => taken.add(b));
      const kept = Object.values(nvLb().ledger).filter(b => b && b.book === 'polymarket' && b.via !== 'history' && !b.res && b.combo === h.ticker);
      const krow = (kept.find(b => b.row && Array.isArray(b.row.legs)) || {}).row || null;
      // The board's row now: by the legs Polymarket says the combo holds, else by the legs of the row it was bought
      // on, else by that row's key on its board (Max, 12-3: My bets at the fair value of two hours before, the
      // board at a newer one: "Why different FVs"). The newest copy.
      const newest = f => board.filter(f).sort((a, b) => (b.row.at || 0) - (a.row.at || 0))[0] || null;
      const kk = nvPolyLegKey(krow), kb = kept[0] && kept[0].board;
      const seen = (hk && newest(x => nvPolyLegKey(x.row) === hk)) || (kk && kk !== hk && newest(x => nvPolyLegKey(x.row) === kk)) ||
        (krow && krow.key && kb ? newest(x => x.league === kb && x.row.key === krow.key) : null);
      // (none: its build's slip on the Kalshi boards at the same players' milestones, on Kalshi's markets of these legs:
      // nvTwinRow; the review reads Kalshi's and the other exchanges' books on them, the fair rule of every board)
      const twin = !seen && !krow && !(mine[0] && mine[0].row) ? nvTwinRow(nvPposWant(h)) : null;
      const row = (seen && seen.row) || krow || (mine[0] && mine[0].row) || (twin && twin.row) || null;
      const league = (seen && seen.league) || (kept[0] && kept[0].board) || (mine[0] && String(mine[0].board)) || (twin && twin.league) || '';
      const was = kept.length ? kept.map(b => ({ stake: b.stake, p: b.p0 })) : mine.map(b => ({ stake: Number(b.stake), p: nvProbOf(Number(b.fair)) }));
      const wsum = was.reduce((t, b) => t + (b.p ? b.stake : 0), 0), fees = Number(h.fees) > 0 ? Number(h.fees) : 0;
      const aw = row ? null : nvAcctWords('polymarket', h);
      items.push({ id: 'p:' + h.ticker, book: 'polymarket', ticker: h.ticker, board: league, row, live: !!seen, was: kept.length ? nvLegsWhenBet(kept) : null, close: nvCloseOf(kept),
        player: row ? row.player : aw ? aw.title : (h.legs || []).map(L => L.player).filter(Boolean)[0] || '', team: row ? row.team || '' : '', label: row ? row.label : aw ? aw.label : h.title || h.ticker, title: h.title || '',
        starts: (row && Number(row.starts) > 0 ? Number(row.starts) : null) || (kept.map(b => Number(b.starts)).find(v => v > 0) || null), in: h.cost + fees, fees, pays: Math.abs(h.contracts), no: h.contracts < 0,
        p0: wsum > 0 ? was.reduce((t, b) => t + (b.p ? b.p * b.stake : 0), 0) / wsum : null, legs0: aw ? aw.said : !row && h.legs ? h.legs.map(L => String(L.text || L.id)) : null });
    }
  }
  const fromFile = new Set();   // the export file's bets that are a note of this device
  const rest = nvPieces();
  for (const b of live) {
    const wait = rest(); if (wait) await wait;
    if (taken.has(b)) continue;
    const onK = nvKalshi(String(b.board)) && !nvPoly(String(b.board));   // a Polymarket bet is a note on the device, not a Kalshi position
    // Kalshi's own list was read and holds no such position: the combo has settled or was sold. Kept only while the list may not have caught up.
    if (onK && kalshi.read && Number(b.at) < now - 5 * 60 * 1000) continue;
    // The same for a Polymarket Bet button buy: the account is its record. A typed note on a Polymarket board is kept
    // (it may be a bet built by hand on Polymarket that no row's markets match).
    if (nvPoly(String(b.board)) && b.via === 'button' && poly.read && Number(b.at) < now - 5 * 60 * 1000) continue;
    // (a Kalshi or ProphetX board's row only with the Kalshi passcode, as everywhere else: a note names any board and key it likes)
    const mayRead = kalshiOk || !(nvKalshi(String(b.board)) || nvKGated(String(b.board)));
    const onNow = mayRead && onBoard(String(b.board), String(b.key));
    const row = onNow || (b.row && Array.isArray(b.row.legs) && b.row.legs.length ? b.row : null);
    // (the ledger is the owner's: read only with the Kalshi passcode, as it is kept)
    const led = kalshiOk && /^[a-z0-9]{6,40}$/.test(String(b.id || '')) ? nvLb().ledger['n:' + b.id] : null;
    // The dollars and the price are the export file's where it has this bet (Max, 12-2: the typed ones are
    // sometimes rounded): the note's ledger entry once the file was folded into it, or, for a note the ledger
    // has not been sent yet, the file's bet with its legs (which is then not listed a second time, below).
    let truth = led && led.xid ? led : null;
    if (!truth && kalshiOk && !onK) {
      const me = Object.assign({ book: nvBookOf(String(b.board || '')), lg: NV_PY_LEAGUE(String(b.board || '')), at: Number(b.at), x: Number(b.x), stake: Number(b.stake), player: String(b.player || ''), starts: Number(b.starts) > 0 ? Number(b.starts) : null }, nvLedgerSlip(b.row));
      truth = Object.values(nvLb().ledger).filter(o => o.via === 'export' && !o.res && !fromFile.has(o) && nvSameBet(me, o)).sort((p, q) => Math.abs(p.at - me.at) - Math.abs(q.at - me.at))[0] || null;
      if (truth) fromFile.add(truth);
    }
    const stake = truth && truth.stake > 0 ? truth.stake : Number(b.stake), x = truth && truth.x > 1 ? truth.x : Number(b.x) > 1 ? Number(b.x) : null;
    if (!(stake > 0)) continue;   // a flagged "I bet" the book's record has not given its dollars yet: listed once it has
    items.push({ id: 'n:' + String(b.id || b.key), book: nvPoly(String(b.board || '')) ? 'polymarket' : onK ? 'kalshi' : row && row.book === 'prophetx' ? 'prophetx' : 'novig', note: true, board: String(b.board || ''), row, live: !!onNow, was: led && Array.isArray(led.legs) ? nvLegsWhenBet([led]) : null, close: led ? nvCloseOf([led]) : null,
      player: String(b.player || ''), team: String(b.team || ''), label: String(b.label || ''), starts: Number(b.starts) > 0 ? Number(b.starts) : null,
      in: stake, fees: 0, pays: x ? stake * x : null, no: false, p0: nvProbOf(Number(b.fair)), legs0: null, typed: truth && Number(b.stake) !== stake ? Number(b.stake) : null, got: (truth && truth.got) || (led && led.got) || null });
  }
  // The open bets an export file brought in (nvLedgerImport; the ledger is the owner's, so with the Kalshi passcode
  // only). Open: no result in the file, and its game not five hours gone (a day and a half after it was made
  // where no start is known: the next file gives its result). One that is a note of this device not yet in the
  // ledger is the note's, above. Priced where a board has a row with its legs, the board's own copy first.
  if (kalshiOk) {
    try { await nvExportPrice(); } catch (_) { /* listed without a price */ }   // a bet no board has a row of: built off Novig's book
    for (const b of Object.values(nvLb().ledger)) {
      if (!b || b.via !== 'export' || b.res || b.book === 'kalshi' || !(b.stake > 0) || fromFile.has(b)) continue;
      if (!((b.starts ? b.starts + 5 * 3600000 : b.at + 36 * 3600000) > now)) continue;
      const wait = rest(); if (wait) await wait;
      const seen = nvExportRow(b), row = (seen && seen.row) || b.row || null;
      items.push({ id: 'x:' + b.xid, book: b.book, bookName: b.bookName || '', file: true, pic: !!b.pic, pk: b.src === 'pikkit', board: (seen && seen.league) || b.board || '', row, live: !!seen, was: nvExportWas(b, row), close: nvCloseOf([b]),
        player: b.player || '', team: (row && row.team) || b.team || '', label: b.label || '', starts: (row && Number(row.starts) > 0 ? Number(row.starts) : null) || b.starts || null,
        in: b.stake, fees: 0, pays: b.x > 1 ? b.stake * b.x : null, no: false, p0: b.p0 > 0 ? b.p0 : null, guess: b.p0 > 0 && b.p0guess ? true : undefined, noRow: b.noRow || '', legsPk: b.legs || [], game: b.game || '', legs0: (b.legs || []).map(L => String(L.text || '')).filter(Boolean), got: b.got || null });
    }
  }
  // The ledger's own "I bet" notes on Novig and ProphetX that this device did not send (Max, 12-8: "i only see 3
  // bets"; Pikkit had 40 open Novig bets, most of them made with I bet on the phone, so on the PC the page showed
  // only Pikkit's plain imports). Pikkit's copy of such a bet was folded into the note (nvLedgerNoteOfExport), so
  // the note is the only record of it. Open as an export bet is: no result, game not five hours gone.
  if (kalshiOk) {
    const have = new Set(items.map(it => it.id));
    for (const b of Object.values(nvLb().ledger)) {
      if (!b || b.via !== 'note' || b.res || !NV_PK_SYNC.has(b.book) || !(b.stake > 0) || have.has(b.id) || have.has('n:' + b.id)) continue;
      if (!((b.starts ? b.starts + 5 * 3600000 : b.at + 36 * 3600000) > now)) continue;
      const onNow = b.board && b.key ? onBoard(String(b.board), String(b.key)) : null, row = onNow || (b.row && Array.isArray(b.row.legs) && b.row.legs.length ? b.row : null);
      items.push({ id: String(b.id).startsWith('n:') ? b.id : 'n:' + b.id, book: b.book, note: true, board: String(b.board || ''), row, live: !!onNow, was: Array.isArray(b.legs) ? nvLegsWhenBet([b]) : null, close: nvCloseOf([b]),
        player: b.player || '', team: (row && row.team) || b.team || '', label: b.label || '', starts: (row && Number(row.starts) > 0 ? Number(row.starts) : null) || b.starts || null,
        in: b.stake, fees: 0, pays: b.x > 1 ? b.stake * b.x : null, no: false, p0: b.p0 > 0 ? b.p0 : null, legs0: (b.legs || []).map(L => String(L.text || '')).filter(Boolean), got: b.got || null });
    }
  }
  // Every other open bet of the four books (Max, 1-1: "Make it bring in all plays from the 4 PMs"): a single the Kalshi or
  // Polymarket account holds, and Pikkit's singles and parlays across games on Novig and ProphetX (nvOthersKeep). Listed
  // with no fair value: the app prices parlays of one game.
  if (kalshiOk) {
    const why = o => (o.outside === 'single' ? 'a single: the app prices same-game parlays' : o.outside === 'not one game' ? 'a parlay across games: the app prices same-game parlays' : 'not a bet the app prices (' + o.outside + ')');
    for (const [book, list] of [['kalshi', nvKposOf(acct).singles], ['polymarket', (mem ? NV_PPOS_M.get(acct.id) || {} : NV_PPOS).singles]]) for (const h of list || []) {
      const o = nvLb().others[(book === 'kalshi' ? 'ks:' : 'ps:') + h.ticker], w = o && nvOtherWords(o), fees = Number(h.fees) > 0 ? Number(h.fees) : 0;
      items.push({ id: (book === 'kalshi' ? 'k:' : 'p:') + h.ticker, book, ticker: h.ticker, board: '', row: null, live: false, was: null, close: null, player: '', team: '', label: (w && w.title) || h.title || h.ticker, title: '', starts: null,
        in: h.cost + fees, fees, pays: Math.abs(h.contracts), no: false, p0: null, single: why({ outside: 'single' }), legs0: [(w && w.title) || h.title || h.ticker] });
    }
    const have = new Set(items.map(it => it.id));
    for (const o of nvOthersOut()) {
      if (o.src !== 'pikkit' || o.res || have.has('x:' + o.id.slice(3)) || !((o.starts ? (o.last || o.starts) + 5 * 3600000 : o.at + 36 * 3600000) > now)) continue;
      const w = nvOtherWords(o);
      items.push({ id: 'x:' + o.id.slice(3), book: o.book, file: true, pk: true, board: '', row: null, live: false, was: null, close: null, player: w ? w.title : o.player || '', team: '', label: w ? w.label : o.label || '', starts: o.starts || null,
        in: o.stake, fees: 0, pays: o.x > 1 ? o.stake * o.x : null, no: false, p0: null, noRow: why(o), legsPk: w ? [] : o.legs, game: o.outside === 'not one game' ? '' : o.game || '', legs0: w && o.legs.length > 1 ? w.label.split(' · ') : o.legs.map(L => String(L.text || '')).filter(Boolean) });
    }
  }
  // one review per script and league
  // A bet whose game has started is not priced again (Max, 12-1, the page at 7:21 PM with the evening's games
  // on: "Really bad"). Kalshi keeps a game's markets open while it is played, many with a tight book, and the
  // review read them as lines: a bet's "fair value now" was the score so far, which put some far over fair
  // ("not counted": over twice the fair payout), others far under, and called a college bet's market the wrong
  // one once its live price had left the fair value. It is held at its close (nvCloseOf), else as last priced.
  for (const it of items) it.begun = it.starts > 0 && it.starts <= now;
  const groups = new Map();
  for (const it of items) {
    if (it.begun) continue;
    const rv = it.row && !it.no && Array.isArray(it.row.legs) && it.row.legs.length ? nvReviewer(it.board, it.row) : null;
    if (!rv) continue;
    const k = rv.py + '|' + rv.lg, g = groups.get(k) || groups.set(k, { py: rv.py, lg: rv.lg, its: [] }).get(k);
    g.its.push(it);
  }
  await Promise.all([...groups.values()].map(async g => {
    // (was: each leg's fair chance when bet, where every leg has one: the review gives back the slip's fair value
    // when bet at today's correlation, j0)
    const wasOf = it => { const n = it.row.legs.length, w = it.was ? it.row.legs.map((L, i) => it.was.of(nvLegText(L), i, n)) : []; return w.length && w.every(x => x > 0 && x < 1) ? w : null; };
    const got = await nvReviewRun(g.py, g.lg, g.its.map(it => { const w = wasOf(it); return w ? Object.assign({}, it.row, { was: w }) : it.row; }));
    g.its.forEach((it, i) => { it.got = Array.isArray(got) ? got[i] : { why: got.error }; });
  }));
  return { now, kalshi, poly, bets: items.map(it => {
    const got = it.got;
    const fresh = !it.begun && got && got.j >= 0 && got.j <= 1 && Array.isArray(got.legs);
    // (the legs the boards have a newer read of: at that read, the joint moved with them)
    const lv = fresh && !got.note && !got.held ? nvOpenLegsLive(it.board, it.row, got) : null;
    const gj = lv ? lv.j : fresh ? got.j : null, gl = lv ? lv.legs : fresh ? got.legs : null;
    // not priced again: the newest copy of the same slip on any board, where it is ten minutes newer than this one's
    const nb = !fresh && !it.begun && it.row ? newestOf.get(slipSig(it.row)) : null;
    const newer = nb && nb.row !== it.row && (nb.row.at || 0) > (it.row.at || 0) + 600 ? nb : null;
    const row0 = newer ? Object.assign({}, newer.row, { legs: it.row.legs.map(L => Object.assign({}, L, { p: ((newer.row.legs || []).find(M => legSig(M) === legSig(L)) || {}).p || L.p })) }) : it.row;
    // Not priced again by a review (a ProphetX college row, a review that failed): at the boards' newest read of each
    // leg, the joint moved with them, as every board serves its rows (nvLegFresh; Max, 12-17: college bets on My bets
    // at +0.0 since they were bet, the boards' fair values moving on). A sport not in legFair's index (soccer) is unchanged.
    const row = !fresh && !it.begun && row0 && !it.no ? nvLegFresh(it.board, row0) : row0;
    const legMoved = row !== row0 && row && row.legfair && row.legfair.moved && row.legfair.moved.length ? row.legfair.moved.length : 0;
    // (a started bet's close: only with the slip's row, whose legs it is read by)
    const close = it.begun && (row || it.file) && !it.no ? it.close : null;
    // today's fair value, the close of a bet whose game has started, or the row's as it was last priced
    // (a note saved without its legs: the fair value it was bet at)
    const p1 = fresh ? gj : close ? close.p : row ? (row.fair_x > 1 ? 1 / row.fair_x : row.j > 0 && row.j < 1 ? row.j : null) : it.note || it.file ? it.p0 : null;   // (a bet off Pikkit with no row: what it was worth when bet, 12-22)
    // (a combo with legs from other games: the slip's fair times each of theirs, priced on its own: nvXtraFair)
    const xp = it.extra ? (it.extra.every(e => e.p > 0 && e.p < 1) ? it.extra.reduce((t, e) => t * e.p, 1) : null) : 1;
    const p = p1 != null && xp != null ? p1 * xp : it.extra ? null : p1;
    const xwhy = it.extra ? (xp != null ? 'with ' + it.extra.map(e => e.text + ' priced on its own at ' + (v => (v > 0 ? '+' : '') + v)(nvAmerOf(e.p)) + ' (' + (1 / e.p).toFixed(2) + 'x)').join(' and ') + ': the combo\'s fair value is the slip\'s times ' + (it.extra.length > 1 ? 'theirs' : 'its')
      : 'not priced: ' + it.extra.filter(e => !(e.p > 0)).map(e => e.text + ' has ' + (e.why || 'no fair value')).join('; ')) : null;
    // (legs with the same words, two teammates' "25+ points": each is named as the label names it, "Maxey 25+ points")
    const parts = row && Array.isArray(row.legs) ? String(it.label || row.label || '').split(' · ') : [];
    const named = row && Array.isArray(row.legs) && parts.length === row.legs.length && new Set(row.legs.map(nvLegText)).size < row.legs.length;
    const legs = row && Array.isArray(row.legs) ? row.legs.map((L, i) => ({ text: fresh && got.note && got.legs[i] && got.legs[i].kalshi ? String(got.legs[i].kalshi) : named ? parts[i] : nvLegText(L), p: fresh && gl[i] ? gl[i].p : close && close.legs.get(String(L.id)) ? close.legs.get(String(L.id)) : L.p, p0: it.was ? it.was.of(nvLegText(L), i, row.legs.length) : null, read: !!(fresh && gl[i] && gl[i].read), live: !!(fresh && gl[i] && gl[i].live) || undefined }))
      : (it.legs0 || []).map((t, i) => ({ text: t, p: it.file && p1 != null && (it.legsPk || [])[i] && it.legsPk[i].p > 0 ? it.legsPk[i].p : null, read: false }));
    if (it.extra && row) for (const e of it.extra) legs.push({ text: e.text, p: e.p > 0 ? e.p : null, p0: null, read: e.src === 'kalshi' || undefined, other: true });
    const why = it.no ? 'on the No side of the combo: not priced here' : !row && it.file && p1 != null ? (close ? 'the game has started: held at its closing fair value' : 'shown at the fair value it was bet at' + (it.begun ? ': the game has started' : ': no slip on the boards has these legs now')) : !row ? (it.file ? (it.pk ? 'synced from Pikkit' : 'from the tracker\'s ' + (it.pic ? 'picture' : 'export')) + ', and not priced: ' + (it.noRow || 'no slip on the boards has these legs') : (it.book === 'kalshi' || it.book === 'polymarket') && !it.note ? (it.single || 'no slip on the boards has these legs, so there is no correlation to price it with') : 'saved without its legs, so it can\'t be priced again: shown at the fair value it was bet at')
      : it.begun ? (close ? 'the game has started: held at its closing fair value (read ' + Math.max(0, Math.round((it.starts - close.at) / 60000)) + ' min before the start), and not priced off the live lines'
          : 'the game has started: held at the fair value it was last priced at before the start, and not priced off the live lines')
      : fresh ? (got.note ? String(got.note) : got.held ? 'this board\'s fair values are not read again off their own book: last priced ' + nvAgo(row.at * 1000) + ', and checked just now against Kalshi\'s book on the markets held' : null)
      : legMoved && !newer ? 'priced at the boards\' newest read of ' + (legMoved === 1 ? 'one leg, the joint moved with it' : legMoved + ' legs, the joint moved with them') + (got && got.why ? ' (' + String(got.why) + ')' : '')
      : newer ? 'the fair value of the same slip on the ' + (/^kalshipoly/.test(newer.league) ? 'Polymarket' : /^kalshi/.test(newer.league) ? 'Kalshi' : /^px/.test(newer.league) ? 'ProphetX' : /^dk/.test(newer.league) ? 'DraftKings' : 'Novig') + ' board, read ' + nvAgo((newer.row.at || 0) * 1000) + ' (this bet\'s own board was last scanned ' + nvAgo((it.row.at || 0) * 1000) + ')'
      : got ? String(got.why || 'not priced') : 'this board\'s fair values are not re-read: shown as last priced';
    // The scanner's own rule (scan_kalshi.too_good): a price over twice our fair payout says the fair value is wrong, not that the bet is that good.
    const why1 = xwhy ? (why ? why + '. ' + xwhy[0].toUpperCase() + xwhy.slice(1) : xwhy[0].toUpperCase() + xwhy.slice(1)) : why;
    const tooGood = !it.no && p > 0 && it.pays > 0 && it.in > 0 && p * it.pays / it.in - 1 > 1
      ? `not counted: at this fair value the bet would be ${Math.round(100 * (p * it.pays / it.in - 1))}% above fair. A price over twice the fair payout means the fair value is wrong (a mismatched market or a stale line), as on the scanner` : null;
    // (a bet off Pikkit in a board's words, its game and its legs: utils/betwords.js)
    const kb = it.file ? nvLb().ledger['px:' + String(it.id).slice(2)] : it.note && kalshiOk ? nvLb().ledger[it.id] : null, dm = (kb && kb.dummy) || undefined;   // a dummy leg of another game beside the slip (nvExportOnto, nvDummyOn)
    const dmWhy = dm && !(it.pays > 0) ? 'a dummy leg (' + dm + ') is in the price Pikkit has, and what this parlay alone paid when bet is not known: no EV is counted' : null;
    const bw = it.file ? BET_WORDS.betWords({ player: it.player, row: it.row, legs: it.legsPk, game: it.game }) : null;
    if (bw && !row) bw.label.split(' · ').forEach((t, i, all) => { if (all.length === legs.length) legs[i].text = t; });
    const out = { id: it.id, book: it.book, bookName: it.bookName || undefined, file: !!it.file, pic: !!it.pic || undefined, pk: !!it.pk || undefined, typed: it.typed || undefined, note: !!it.note, board: it.board, ticker: it.ticker || null, player: (bw && bw.title) || it.player, team: it.team, label: bw ? bw.label : it.label, title: it.title || '',
      game: (it.row && nvGameName(it.board, it.row)) || it.game || undefined,   // the game it is on, "DEN @ LAC": My bets lists the bets by game
      starts: it.starts, in: it.in, fees: it.fees, pays: it.pays, p0: it.p0, guess: it.guess, p: it.no ? null : p, fresh: !!fresh, begun: !!it.begun, closed: !!close, at: fresh ? got.at * 1000 : close ? close.at : row && row.at ? row.at * 1000 : null, why: tooGood ? (why1 ? why1 + '. ' : '') + tooGood[0].toUpperCase() + tooGood.slice(1) : dmWhy || why1, legs,
      warn: !!(tooGood || (fresh && got.note)), skip: !!tooGood,
      // A game that is over, its legs' numbers read off the box score while the book has not settled the bet yet
      // (Max, 12-3: "A lot are settled"): 'won' or 'lost' as the box score has it, and the legs' numbers.
      // (every leg in with a dummy leg beside them is not won: the dummy may have lost)
      done: it.begun && Array.isArray(it.got) && !(dm && BOX.resOf(it.got) === 'won') ? BOX.resOf(it.got) || undefined : (nvScoredFor({ id: it.id, ticker: it.ticker }) || {}).res, dummy: dm, all: dm && kb.xAll > 1 ? it.in * kb.xAll : undefined, got: it.begun && Array.isArray(it.got) ? it.got : undefined,
      // The slip's price now ("Book's price now" on an opened bet in My bets): what
      // the book last answered for these legs, on a board's own row (a pass asks it; the row a bet carries holds the
      // price it was bought at), with when. No quote is asked here.
      // The fair chance when bet as today's correlation has it (Max, 12-1: we changed the correlation on this, not
      // right to show EV that went down): the legs' fair chances when bet, joined at the r today's fair value is
      // built with. p0 stays the fair value the bet was made at.
      p0r: fresh && got.j0 > 0 && got.j0 < 1 && !it.no && xp != null ? got.j0 * xp : null,
      x_now: it.live && !it.no && it.row && it.row.slip_x > 1 && xp ? it.row.slip_x / xp : null,   // (legs from other games: at their fair)
      x_at: it.live && it.row && it.row.at ? it.row.at * 1000 : null,
      // the board's name for a bet it put on the wrong market: the card names the bet as Kalshi does, and says what the board called it
      called: fresh && got.note ? [it.player, it.label].filter(Boolean).join(' · ') : null,
      r: row && typeof row.r === 'number' ? row.r : null, rough: !!(row && (row.rough || row.model)) };
    Object.defineProperty(out, 'raw', { value: it });   // (the Today tab reads the legs off it, betTracker.js; never in an answer: not enumerable)
    return out;
  }) };
}
app.post('/api/nba/open-bets', async (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  // (Max, 12-5: "Fix everywhere": the phone gave up on this one at 7 to 34 s) with soon, pending at 25 s; the page asks
  // again, and the pricing under way is the one it waits on (review.busy), or its answer, kept a minute
  nvSoonRes(req, res, (req.body || {}).soon ? 'ob|' + require('crypto').randomBytes(6).toString('hex') : null);
  const kc0 = nvCheck(req, 'kalshi');   // refused (even for too many guesses): the notes are still priced, without the Kalshi account
  // The Kalshi account on this page is the caller's: the owner's, or a Kalshi group member's own (their positions
  // and their own bets, in their book: nvLbRoute put the request there).
  const kc = kc0.ok && nvLb() !== nvLbFor(kc0.acct) ? { ok: false } : kc0;
  if (kc.ok) nvLedgerGrade().catch(() => {});   // a finished game's bets read off the box score (shown at the next load)
  const notes = (req.body || {}).bets;
  const key = require('crypto').createHash('sha256').update(JSON.stringify([kc.ok, notes || null])).digest('hex');
  nvTagWhales();
  const send = () => res.json(Object.assign({}, nvLb().review.body, { bets: nvTagOpen(nvLb().review.body.bets || []), kalshi: Object.assign({}, nvLb().review.body.kalshi, { asked: kc.ok, off: !NV_KALSHI_ON, wrong: !kc0.ok && !!req.get('X-Kalshi-Key') && NV_KALSHI_ON }), priced: nvLb().review.at }));
  if (nvLb().review.key === key && nvLb().review.body && Date.now() - nvLb().review.at < 60 * 1000) return send();
  if (nvLb().review.busy) {
    if (nvLb().review.busyKey !== key) return res.status(429).json({ error: 'another review is running: try again in a moment' });
  } else {
    nvLb().review.busyKey = key;
    nvLb().review.busy = nvOpenBets(notes, kc.ok, kc.ok ? kc0.acct : null).then(body => { nvLb().review = { key, at: Date.now(), body, busy: null }; },
      e => { nvLb().review.busy = null; throw e; });
  }
  try { await nvLb().review.busy; } catch (e) { return res.status(502).json({ error: 'the bets could not be priced: ' + e.message }); }
  if (nvLb().review.key !== key || !nvLb().review.body) return res.status(502).json({ error: 'the bets could not be priced' });
  send();
});
// ---- Today's bets, scored live (public/bet_review.html, its Today tab; betTracker.js) ----
// GET /api/nba/tracker?from= : the open bets and the day's settled ones, each leg with its number so far and its chance now (Max, 1-1: "Let's
// make a Pikkit inside the tool instead of our bet history now"). from: midnight on the phone that asks. The open bets are My bets' last pricing
// or the cards' (nvPosFair starts one where both are over five minutes old); the scores are ESPN's, read only for the leagues with a bet.
// Nothing here trades, asks a book for a price, or changes a bet.
const TRACK = require('./betTracker'), LIVE_GAMES = require('./liveGames');
// A bet no board has a row of, as legs the scores can read: each Kalshi market's ticker, or Polymarket's own words for its market, says the
// stat, the number and the player or team. A leg: as a board's, with lg and ev (the game's own id there, for nvTrackSpot). Kalshi's h: { title,
// legs: [{ id, side }] }; Polymarket's legs have player, stat, line, said, lg and game too. null where there are none.
function nvTrackLegs(book, h) {
  if (!h || !Array.isArray(h.legs) || !h.legs.length) return null;
  const KIND = { SPREAD: 'cover', TOTAL: 'tot', TEAMTOTAL: 'tt', GAME: 'ml' };
  if (book === 'polymarket') return h.legs.map(L => {
    const lg0 = String(L.lg || '').toLowerCase(), t = String(L.said || L.text || ''), base = { id: L.id, text: t, side: L.side === 'no' ? 'under' : 'over', lg: NV_KEEP_KLG.has(lg0) ? lg0 : 'other', ev: L.game || undefined };
    if (L.player && L.stat) return Object.assign(base, { who: L.player, stat: L.stat, line: Number.isFinite(L.line) ? L.line : null });
    // (its game lines are worded for the side held: "Giants +6.5", "Rockets ML", "Giants/Lions o44.5")
    let m = /^(.+) ([+-]\d+(?:\.\d+)?)$/.exec(t);
    if (m) return Object.assign(base, { stat: 'cover', side: 'over', line: Number(m[2]) });
    if ((m = /^(.+) ML$/.exec(t)) && !/\//.test(t)) return Object.assign(base, { stat: 'ml', side: 'over', line: null });
    if ((m = /^[^/]+\/[^/]+ ([ou])(\d+(?:\.\d+)?)$/.exec(t))) return Object.assign(base, { stat: 'tot', side: m[1] === 'u' ? 'under' : 'over', line: Number(m[2]) });
    return base;
  });
  const parts = String(h.title || '').split(/,(?=(?:yes|no) )/).map(x => x.trim()), one = parts.length === h.legs.length;
  return h.legs.map((L, i) => {
    const K = nvKline(L, one ? parts[i] : ''), t = String(L.id || '').split('-'), yes = L.side !== 'no', base = { id: L.id, kx: { id: String(L.id || ''), yes }, lg: nvKLeague(String(L.id || '')), ev: t[1] };
    if (K) {
      const m = /^KX[A-Z]+?(1H|2H|[1-4]Q)?(GAME|SPREAD|TEAMTOTAL|TOTAL)?$/.exec(t[0]) || [], k = KIND[m[2] || 'GAME'], per = m[1] || '';
      const stat = per === '1H' ? (k === 'tt' ? 'tt' : 'h1' + k) : per === '1Q' ? { cover: 'q1cover', tot: 'q1tot', ml: 'q1win', tt: 'tt' }[k] : per ? (per[1] === 'H' ? 'h' + per[0] : 'q' + per[0]) + { cover: 'cov', tot: 'tot', ml: 'win', tt: 'tt' }[k] : k;
      const sp = k === 'cover' && / ([+-]\d+(?:\.\d+)?)/.exec(K.text), not = /^no |not to win/.test(K.text);
      return Object.assign(base, { text: K.text, stat, side: yes || k === 'cover' || (k === 'ml' && !not) ? 'over' : 'under', line: sp ? Number(sp[1]) : k === 'ml' ? null : K.n, yes: k === 'ml' ? !not : undefined });
    }
    const st = t[0] === 'KXNBA2D' ? 'dd' : NV_KSTAT[t[0]], n = Number(t[t.length - 1]), who = ((one && /^(?:yes|no) (.+?)(?:: \d+\+|:? (?:records? a )?double.double.*)$/i.exec(parts[i])) || [])[1];
    return st && who && (st === 'dd' || n > 0) ? Object.assign(base, { text: st === 'dd' ? `${who} ${yes ? '' : 'no '}double-double` : `${who} ${yes ? n + '+' : 'under ' + n} ${st}`, stat: st, side: yes ? 'over' : 'under', line: st === 'dd' ? null : n - 0.5, who }) : base;
  });
}
// The game of a leg off its market's own ID: Kalshi's "27JAN01PHIMIL" (the teams run together: split where ESPN has such a game that day),
// Polymarket's "nba-hou-dal-2027-01-01". { game: "PHI @ MIL", starts }, or null.
// The day in a market's ID ("27JAN01BOSUTA", "nba-hou-dal-2027-01-01"), noon in New York, or null
const nvIdDay = s => { const p = /(?:^|-)(20\d\d)-(\d\d)-(\d\d)(?!\d)/.exec(s || ''), k = /(?:^|-)(\d\d)(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d\d)(?=\d{0,4}[A-Z])/.exec(s || '');
  return p ? Date.UTC(+p[1], p[2] - 1, +p[3], 17) : k ? Date.UTC(2000 + +k[1], 'JANFEBMARAPRMAYJUNJULAUGSEPOCTNOVDEC'.indexOf(k[2]) / 3, +k[3], 17) : null; };
// The day of a bet's last game off its markets' IDs (Max, 1-1: "Friday should just be Friday bets. This is a later bet"), held: its position, with its legs.
// undefined where its start (b.starts) says it, or nothing does.
function nvGameDay(b, held) {
  const ids = [b.ticker, b.legkey && b.legkey.split('|')].concat((b.legs || []).map(L => L && L.text), ((held && held.legs) || []).map(L => (L && (L.game || L.id)))).flat();
  const at = Math.max(0, ...ids.map(s => nvIdDay(String(s || '')) || 0), ...(b.legs || []).map(L => Number(L && L.st) || 0));   // (st: Pikkit's own start of a leg, a parlay across games)
  return at && !(b.starts && BOX.etDay(b.starts) >= BOX.etDay(at)) ? at : b.last || undefined;
}
async function nvTrackSpot(L) {
  const p = /^[a-z0-9]+-([a-z0-9]+)-([a-z0-9]+)-(\d{4})-(\d\d)-(\d\d)/.exec(L.ev || ''), k = /^(\d\d)([A-Z]{3})(\d\d)(?:\d{4})?([A-Z]{4,10})$/.exec(L.ev || '');
  const at = p ? Date.UTC(+p[3], p[4] - 1, +p[5], 17) : k ? Date.UTC(2000 + Number(k[1]), 'JANFEBMARAPRMAYJUNJULAUGSEPOCTNOVDEC'.indexOf(k[2]) / 3, +k[3], 17) : NaN;
  if (!Number.isFinite(at)) return null;
  const two = p ? [[p[1].toUpperCase(), p[2].toUpperCase()]] : [3, 2, 4, 5].filter(n => n < k[4].length - 1).map(n => [k[4].slice(0, n), k[4].slice(n)]);
  for (const [a, b] of two) {
    const game = a + ' @ ' + b, g = await LIVE_GAMES.gameOf(L.lg, { player: '', label: '', legs: [], game, starts: at });
    if (g) return { game, starts: g.starts };
  }
  return null;
}
// ---- A live leg's price on Kalshi (live_odds.py; Max, 1-2: "Are you using live odds to calc projection?", and "Sure" to a leg's live price where its market
// is tight, the stats for the rest) ----
// The tracker names the legs on now (nvLiveOdds.ask); they are read together, one run at a time, at most every 15 seconds and only while a page asks.
// A read stands for 75 seconds. Used by the tracker alone: no board, fair value, stake or bet reads it. LIVE_ODDS=0 turns it off.
const NV_ODDS = { wants: new Map(), reads: new Map(), ids: new Map(), at: 0, busy: null, why: null };
const NV_ODDS_PRE = { nba: 'KXNBA', nfl: 'KXNFL', nhl: 'KXNHL', cbb: 'KXNCAAMB', cfb: 'KXNCAAF' }, NV_ODDS_KIND = { tot: 'TOTAL', tt: 'TEAMTOTAL', cover: 'SPREAD', cov: 'SPREAD', ml: 'GAME', win: 'GAME' };
// What to look a leg up by on Kalshi where its market is not known (a bet on another book): { yes, find }, or null
function nvOddsFind(lg, a) {
  const pre = NV_ODDS_PRE[lg], g = a && a.g, half = v => Number.isFinite(v) && Math.abs(v % 1) === 0.5;
  if (!pre || !g || !g.starts) return null;
  const d = String(BOX.etDay(g.starts)).replace(/\D/g, ''), day = d.slice(2, 4) + 'JANFEBMARAPRMAYJUNJULAUGSEPOCTNOVDEC'.substr(3 * (Number(d.slice(4, 6)) - 1), 3) + d.slice(6, 8);
  const per = a.per || '', st = String(a.st || '').replace(/^(h[12]|q[1-4])/, ''), kind = NV_ODDS_KIND[st], over = a.side !== 'under';
  if (!kind) {
    const s = !per && a.name && half(a.line) && Object.keys(NV_KSTAT).find(k => k.startsWith(pre) && BOX.canon(NV_KSTAT[k]) === a.st);
    return s ? { yes: over, find: { series: s, day, who: a.name, n: a.line + 0.5 } } : null;
  }
  const codes = t => [t.abbr.toUpperCase()].concat(Object.keys(BOX.ESPN_CODE).filter(k => BOX.ESPN_CODE[k] === t.abbr.toLowerCase()).map(k => k.toUpperCase())), P = per ? per[1] + per[0].toUpperCase() : '';
  const f = { series: pre + P + (kind === 'GAME' && P ? '' : kind), day, teams: [codes(g.away), codes(g.home)] }, own = a.own && codes(g[a.own]), other = a.own && codes(g[a.own === 'home' ? 'away' : 'home']);
  if (kind === 'TOTAL') return half(a.line) ? { yes: over, find: Object.assign(f, { n: a.line + 0.5 }) } : null;
  if (!own) return null;
  if (kind === 'GAME') return { yes: over, find: Object.assign(f, { code: own }) };
  if (!half(a.line)) return null;
  if (kind === 'TEAMTOTAL') return { yes: over, find: Object.assign(f, { code: own, n: a.line + 0.5 }) };
  return { yes: a.line < 0, find: Object.assign(f, { code: a.line < 0 ? own : other, n: Math.abs(a.line) + 0.5 }) };   // (+11.5: the other side not by 12)
}
const nvLiveOdds = {
  ask(w) {
    if (process.env.LIVE_ODDS === '0' || !NV_KALSHI_ON) return null;
    const q = w.kx ? { id: w.kx.id, yes: w.kx.yes } : nvOddsFind(w.lg, w.at);
    if (!q) return null;
    const k = JSON.stringify(q), R = NV_ODDS.reads.get(k), now = Date.now();
    NV_ODDS.wants.set(k, { q, at: now });
    return R && R.p > 0 && now - R.at < 75000 ? R.p : null;
  },
  // Whether a leg asked for in the last minute has not been read once yet
  waiting() { return [...NV_ODDS.wants].some(([k, w]) => !NV_ODDS.reads.has(k) && Date.now() - w.at < 60000); },
  // The legs asked for, read again; resolves when they are in
  read() {
    const now = Date.now(), O = NV_ODDS;
    if (O.busy) return O.busy;
    for (const [k, w] of O.wants) if (now - w.at > 60000) O.wants.delete(k);
    for (const [k, v] of O.reads) if (now - v.at > 3600000) O.reads.delete(k);
    if (O.ids.size > 2000) O.ids.clear();
    // (a market Kalshi does not have is looked for again after ten minutes, not each time)
    let list = [...O.wants].filter(([k]) => { const R = O.reads.get(k); return !(R && R.none && now - R.at < 600000); }).slice(0, 200);
    // (the legs whose market is known first, one call: looking the others up reads whole lists)
    const known = list.filter(([k, w]) => w.q.id || O.ids.has(k));
    if (known.length && known.some(([k]) => !O.reads.has(k))) list = known;
    // (a leg not read before does not wait the 15 seconds)
    if (!list.length || now - O.at < (list.some(([k]) => !O.reads.has(k)) ? 2500 : 15000)) return null;
    O.at = now;
    return (O.busy = new Promise(done => nvPyAsk([path.join(NV_PY_DIR, 'live_odds.py')], { ms: 30000, input: list.map(([k, w]) => (w.q.id || !O.ids.has(k) ? w.q : { id: O.ids.get(k), yes: w.q.yes })) }, A => {
      O.busy = null;
      if (Array.isArray(A.r)) list.forEach(([k], i) => { const g = A.r[i] || {}; if (g.id) O.ids.set(k, g.id); O.reads.set(k, { at: now, p: Number(g.p) || null, none: !g.id && g.why === 'not on Kalshi' }); });
      else { const why = A.timeout ? 'no answer in 30 seconds' : A.start || A.err || 'no answer'; if (why !== O.why) console.log('[live-odds] not read: ' + why); O.why = why; for (const [k] of list) if (!O.reads.has(k)) O.reads.set(k, { at: now, p: null }); }
      done();
    })));
  },
};
// What the final scores say of the bets with no result yet (betTracker.js build, scored): kept in a file, so History has Friday's Novig bets right after a restart,
// and after Today has moved on. Each is worked out again while Today still reads the bet; gone once the book's own result is in and 60 days on.
function nvScoredOf(lb) {
  if (lb.scored) return lb.scored;
  lb.scored = new Map(); lb.scoredText = ''; lb.scoredFile = lb.file ? lb.file.replace(/bet_ledger([^/]*)$/, 'bet_scored$1') : null;
  try { const t = fs.readFileSync(lb.scoredFile, 'utf8'); for (const [k, v] of JSON.parse(t)) lb.scored.set(k, v); lb.scoredText = t; } catch (_) { /* none kept yet */ }
  return lb.scored;
}
// A result kept is changed or cleared only by a read of the bet's own games (unread: they were not; ESPN down after a restart emptied them all).
function nvScoredKeep(lb, got) {
  const S = nvScoredOf(lb), old = Date.now() - 60 * 86400000;
  for (const [k, { unread, ...v }] of got) {
    const had = S.get(k);
    if (had && unread && !v.res && (had.res || (had.got || []).some(Boolean))) continue;
    if (had && had.starts && !v.starts) v.starts = had.starts;
    if (had && had.on && (!v.on || (unread && v.on.length === had.on.length))) v.on = v.on ? v.on.map((x, i) => x || had.on[i]) : had.on;
    S.set(k, v);
  }
  for (const [k, v] of S) if (!(v.at > old)) S.delete(k);
  const now = JSON.stringify([...S]);
  // (against what was last written: a write that failed is tried again. Nor for a member taken out meanwhile: nvLbDrop)
  if (now === lb.scoredText || !lb.scoredFile || NV_LBS.get(lb.id) !== lb) return;
  try { fs.writeFileSync(lb.scoredFile + '.tmp', now, { mode: 0o600 }); fs.renameSync(lb.scoredFile + '.tmp', lb.scoredFile); lb.scoredText = now; } catch (e) { console.log('[tracker] results by score not saved: ' + e.message); }
}
const nvScoredFor = b => { const S = nvScoredOf(nvLb()), L = [b.id, b.ticker, b.combo].map(k => k && S.get(k)).filter(Boolean); return L.find(v => v.res) || L[0] || null; };
// What History adds to a bet of the ledger, and Today's count of the day before with it: last, the day of its last game, where its start does not say; byScore, over by
// the box score's numbers (got) and the book's own result not in yet, shown as won or lost (Max, 1-1: "It has settled already on novig"); starts, its first game's, where
// the bet has none. The ledger itself keeps the book's word alone. held: its position, with its legs.
// (the dollars are the bet's own, at its own price: two bets on one combo each had the whole position's)
function nvScoreMore(b, held) {
  const S = nvScoredFor(b), x = b.xAll > 1 ? b.xAll : b.x, at = Object.assign(S && S.starts && !(b.starts > 0) ? { starts: S.starts } : {}, S && S.on && S.on.length === (b.legs || []).length ? { on: S.on } : {});   // (on: each leg's game, for its card)
  const by = (res, pnl) => ({ res, pnl: res === 'lost' ? -b.stake : x > 1 ? Math.round(b.stake * (x - 1) * 100) / 100 : pnl, byScore: true });
  if (S && S.res && !b.res) return Object.assign(at, { last: S.at || undefined }, by(S.res, S.pnl), b.got ? {} : { got: S.got });   // (as Today has it)
  if (S && S.res && S.res === b.res && S.at) return Object.assign(at, { last: S.at });   // (the book's own result since: on the same day still, a parlay lost Friday that Kalshi settled on Saturday too)
  const last = nvGameDay(b, held);
  if (S && !b.res && !b.got && S.got && S.got.some(Boolean)) return Object.assign(at, { last: last || S.at || undefined, got: S.got });   // (open, a leg of it already in)
  const res = !b.res && !b.dummy && Array.isArray(b.got) && b.got.length === (b.legs || []).length && b.stake > 0 ? BOX.resOf(b.got) : null;
  return Object.assign(at, last ? { last } : {}, res === 'lost' || (res === 'won' && x > 1) ? by(res) : {});
}
app.get('/api/nba/tracker', async (req, res) => {
  const acct = nvLedgerAuth(req, res);
  if (!acct) return;
  const q = Number(req.query.from), now = Date.now(), own = q > now - 48 * 3600000 && q <= now, hrs = (Number(req.query.to) - q) / 3600000;
  try { res.json(await nvTrackDay(acct, own ? q : now - 24 * 3600000, req.query.now === '1', own && hrs >= 20 && hrs <= 28 ? Number(req.query.to) : 0)); }
  catch (e) { console.log('[tracker] ' + (e && e.stack)); res.status(502).json({ error: 'today\'s bets could not be put together: ' + e.message }); }
});
// Today's answer, from a time of day on. fresh: the refresh button's, the accounts read again now rather than every five minutes. upto: the day's
// end as the phone has it (23 or 25 hours on, the day the clocks change), else 24 hours on.
async function nvTrackDay(acct, from, fresh, upto) {
  const lb = nvLb(), now = Date.now(), to = upto || from + 24 * 3600000;
  nvLedgerSettle(false); nvPolySync(false); nvLedgerGrade().catch(() => {});   // the results the accounts have, for the next ask
  nvPosFair(acct, fresh);
  const PR = lb.posRev, RV = lb.review;
  const pick = () => [RV && RV.body && RV.body.kalshi.read !== undefined && RV.body.kalshi.at ? lb.review : null, PR.body ? PR : null].filter(Boolean).sort((a, b) => b.at - a.at)[0] || null;
  const best = pick();
  // (Max, 1-1: "Long load time": nothing is waited on. The first ask after a restart sends the ledger's own bets, busy, and the page asks again in a few seconds)
    const mem = acct && !acct.owner && nvLb() === nvLbFor(acct), KP = nvKposOf(acct) || {}, PP = mem ? NV_PPOS_M.get(acct.id) || {} : NV_PPOS, others = nvOthersOut();
    const held = it => (it.row ? null : ((it.book === 'kalshi' ? KP : it.book === 'polymarket' ? PP : {}).list || []).concat((it.book === 'kalshi' ? KP : it.book === 'polymarket' ? PP : {}).singles || []).find(h => h.ticker === it.ticker) || null);
    const klegs = it => (it.ticker ? nvTrackLegs(it.book, held(it)) : null), open = best ? best.body.bets : null;
    const lgOf = (o, it) => { const l = (!o.board && klegs(it)) || [], g = [...new Set(l.map(L => L.lg))]; return g.length ? (g.length === 1 ? g[0] : 'other') : NV_PY_LEAGUE(String(o.board || '')); };
    // (a bet kept off an account, settled: its legs are its markets' own IDs, its title the account's)
    const raw = b => !b.row && (b.legs || []).length && b.legs.every(L => /^KX[A-Z0-9]+-/.test(String((L && L.text) || '')));
    const legsOf = b => (raw(b) ? nvTrackLegs('kalshi', { title: b.label, legs: b.legs.map(L => ({ id: L.text, side: L.side === 'under' ? 'no' : 'yes' })) }) : null);
    const words = b => {
      const w = b.via === 'export' ? BET_WORDS.betWords(b) : b.outside ? nvOtherWords(b) : b.words || null, n = (b.legs || []).length, p = !w ? [] : n === 1 ? [w.label === 'Single' ? w.title : w.label] : String(w.label || '').split(' · ');
      return w ? { title: w.title, label: w.label, said: p.length === n ? p : null } : null;
    };
    nvTagWhales();
    const tags = new Map(nvTagOpen(open || []).map(x => [x.id, { tag: x.tag, tagBy: x.tagBy }])), spots = new Map();
    const spot = L => { const k = L.lg + '|' + L.ev; if (!spots.has(k)) spots.set(k, nvTrackSpot(L)); return spots.get(k); };
    const want = { now, from, to, open, ledger: lb.ledger, others, lgOf, klegs, legsOf, words, spot, odds: nvLiveOdds.ask, dayOf: nvIdDay, lastOf: nvGameDay, tagOf: (id, b) => (b ? nvTagged(b) : tags.get(id)), kept: nvScoredFor, more: nvScoreMore, keep: got => nvScoredKeep(lb, got) };
    const T = await TRACK.build(want);
    // (the live legs' prices: read beside the answer, for the page's next ask, a few seconds on where these are the first)
    nvLiveOdds.read();
    const more = T.late || nvLiveOdds.waiting();   // (a bet whose scores were not in in time too)
    lb.track = T.slips; lb.trackAt = Date.now();
    const errs = [], B = best && best.body;
    if (B && B.kalshi && B.kalshi.error) errs.push('Kalshi not read: ' + B.kalshi.error);
    if (B && B.poly && B.poly.error) errs.push('Polymarket not read: ' + B.poly.error);
    return { now: Date.now(), from, priced: best ? best.at : null, busy: !best || !!PR.busy, more, errs, prev: T.prev, bets: T.bets, games: T.games };
}
// GET /api/nba/tracker/series?id=&leg= : how one leg's number moved through its game (ESPN's play-by-play), for the bet's sheet. null where it can't be told.
app.get('/api/nba/tracker/series', async (req, res) => {
  if (!nvLedgerAuth(req, res)) return;
  const t = (nvLb().track && nvLb().track.get(String(req.query.id))) || [], n = Number(req.query.leg), P = t.find(x => x.at.includes(n));
  if (!P) return res.json(null);
  try { res.json((await LIVE_GAMES.series(P.lg, P.slip, P.at.indexOf(n))) || null); } catch (e) { res.json(null); }
});
// ---------------------------------------------------------------------------
// The bet ledger (Max, 12-1: save all the Kalshi and Novig bets, then review them to understand the edges).
// Every bet is kept for good in bet_ledger.json beside the boards (on the volume), each with the slip as it
// was priced when bought: legs, fair value, correlation, price taken, dollars in. Three things are added later:
//   close: the slip's fair value in the last quarter hour before its game (nvLedgerClose), the measure of
//          whether the price taken beat the closing line;
//   res:   won / lost / void — a Kalshi bet's from the account's settlements (nvLedgerSettle), any other
//          by hand on the page (Novig has no account to read);
//   pnl:   dollars won or lost.
// Where the bets come from: the Bet button (nvLedgerKalshi), and the "I bet" notes of a device that holds
// the Kalshi passcode, which the scanner page sends here as they are made (POST /api/nba/bet-ledger). The
// notes of a device with the scanner's passcode alone are not kept: other people use the scanner, and the
// ledger is the owner's.
// GET /api/nba/bet-ledger is what public/bet_review.html reads. Both passcodes.
const NV_LEDGER_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'bet_ledger.json') : null;
// ---- Each account's own bets (Max, 12-4: "let people log in to their own Pikkit as well. Some of them like the tracking") ----
// The ledger, the Pikkit session and what goes with them are a book: the owner's (bet_ledger.json and
// pikkit_session.json, as before) and each Kalshi group member's (bet_ledger.m_<id>.json and pikkit_session.m_<id>.json).
// A bets route answers in the caller's book (nvLbRoute sets it for the request); the background jobs go round every
// book (nvLbEach). Pikkit's budget and pacing stay one for the server, whose address Pikkit limits; a session's
// refusal is its own book's. The boards' Pikkit prices (the Sportsbooks button, the read-ahead) use the owner's
// session. Every book's ledger goes to the database, under its account (bets.acct: 'owner' or the member's id).
const NV_LB_ALS = new (require('async_hooks').AsyncLocalStorage)();
const NV_LB_DIR = NV_LEDGER_FILE ? path.dirname(NV_LEDGER_FILE) : null;
const BET_TAGS = require('./betTags');
// The parlays bought with Copy bet before a copy was kept with its bet (the server's log, 12-31 and 1-1)
const NV_COPIED = ['crossd-c111732a70c23829', 'crossd-0d805e86ee0dd90a', 'crossd-ed1e5af0f66933d2', 'crossd-9928a2ca01adf198', 'crossd-89dbdaa33b307c37', 'crossd-47d0c94f875dbe70'];
const NV_LBS = new Map();   // 'owner' | member id -> book
function nvLbLoad(id) {
  const owner = id === 'owner', sfx = owner ? '' : '.m_' + id;
  const lb = { id, owner, ledger: Object.create(null),   // id -> bet (no prototype: an id sent by the page, "__proto__" say, finds nothing)
    file: NV_LB_DIR ? path.join(NV_LB_DIR, 'bet_ledger' + sfx + '.json') : null, pkFile: NV_LB_DIR ? path.join(NV_LB_DIR, 'pikkit_session' + sfx + '.json') : null,
    unbetFile: NV_LB_DIR ? path.join(NV_LB_DIR, 'bet_unbet' + sfx + '.json') : null, unbet: {},   // unbet: Kalshi notes let go (nvKalshiUnbet), id -> when
    // others: the bets outside the tool, kept for Bet history's totals alone (nvOthersKeep; Max, 12-15: "Let's match them all")
    othersFile: NV_LB_DIR ? path.join(NV_LB_DIR, 'bet_others' + sfx + '.json') : null, others: Object.create(null),
    tagFile: NV_LB_DIR ? path.join(NV_LB_DIR, 'bet_tags' + sfx + '.json') : null, tags: BET_TAGS.blank(), tagAsked: new Map(), tagAt: 0,   // each bet's Scanner / Whale / Other (betTags.js)
    write: Promise.resolve(), dirty: false, pikkit: null, pkBusy: null,   // pikkit: { sid, at, ... } (never sent to a page)
    review: { key: '', at: 0, body: null, busy: null }, hist: { at: 0, busy: null, last: null }, psync: { busy: false, at: 0 },
    settling: false, settleAt: 0, backfilling: false, grading: false, filling: false, closing: false,
    down: null, downN: 0, downAt: 0, downT: null };   // down: { sid, at, status, route, body, retry }, the session refused
  try { if (lb.file) Object.assign(lb.ledger, JSON.parse(fs.readFileSync(lb.file, 'utf8')) || {}); } catch (_) { /* no bet kept yet */ }
  try { if (lb.pkFile) { const j = JSON.parse(fs.readFileSync(lb.pkFile, 'utf8')); if (j && typeof j.sid === 'string') lb.pikkit = j; } } catch (_) { /* not connected */ }
  try { if (lb.unbetFile) { const j = JSON.parse(fs.readFileSync(lb.unbetFile, 'utf8')); if (j && typeof j === 'object') Object.assign(lb.unbet, j); } } catch (_) { /* none let go */ }
  try { if (lb.othersFile) { const j = JSON.parse(fs.readFileSync(lb.othersFile, 'utf8')); if (j && typeof j === 'object') Object.assign(lb.others, j); } } catch (_) { /* none kept yet */ }
  try { if (lb.tagFile) lb.tags = BET_TAGS.clean(JSON.parse(fs.readFileSync(lb.tagFile, 'utf8'))); } catch (_) { /* none yet */ }
  if (owner) for (const t of NV_COPIED) if (!lb.tags.copy['p:' + t]) lb.tags.copy['p:' + t] = 1;
  // Novig's bets kept off Pikkit with its fee taken off twice (nvLedgerImport, until 12-22): back to the price paid, once
  { const n = Object.values(lb.ledger).filter(b => b && b.book === 'novig' && b.via === 'export' && b.res !== 'won' && !b.dummy && b.x > 1 && b.rawX > 1 && b.x < b.rawX * 0.999).map(b => { b.x = b.rawX; }).length;
    const nd = Object.values(lb.ledger).filter(b => b && b.via === 'export' && b.dummy && b.xAll > 1 && nvDummyOn(b, b.dummy, b.xAll)).length;   // (its rule as it stands now)
    if (nd) setImmediate(() => NV_LB_ALS.run(lb, nvLedgerSave));
    if (n) { console.log('[ledger] ' + (owner ? 'owner' : 'member ' + id) + ': ' + n + ' Novig bets put back to the price Pikkit has'); setImmediate(() => NV_LB_ALS.run(lb, nvLedgerSave)); } }
  // Pikkit's bets kept with a receiving-yards leg not read (betExport.js recAgain; Max, 12-22, on his Ayomanor and Meyers flags left
  // with no result beside their own bets): read now, looked up in the scans again, and the flags matched to them.
  // (once the file is read whole: the owner's ledger is loaded before BET_EXPORT is there)
  setImmediate(() => NV_LB_ALS.run(lb, () => {
    const again = Object.values(lb.ledger).filter(b => b && b.via === 'export' && BET_EXPORT.recAgain(b));
    if (!again.length) return;
    for (const b of again) { b.p0tries = 0; delete b.p0try; if (b.fill === 2) delete b.fill; }
    console.log('[ledger] ' + (owner ? 'owner' : 'member ' + id) + ': ' + again.length + ' Pikkit bets\' receiving-yards legs read');
    lb.review.at = 0; nvLedgerSave(); nvPikkitNotes();
  }));
  NV_LBS.set(id, lb);
  // A member's ledger with no file (a rebuild with no volume): read back from the database, as the owner's is (below)
  if (!owner && SCAN_DB.on && !Object.keys(lb.ledger).length) SCAN_DB.loadBets(id).then(list => nvLbRun(lb, () => {
    let n = 0;
    for (const b of list) if (b && b.id && !lb.ledger[b.id]) { lb.ledger[b.id] = b; n++; }
    if (n) { console.log('[db] member ' + id + ': ' + n + ' bets read back from the database'); nvLedgerSave(); }
  })).catch(() => {});
  if (lb.pikkit) setImmediate(() => NV_LB_ALS.run(lb, nvPkDownRestore));   // a refusal a redeploy left, checked again when its time comes
  return lb;
}
const nvLbGet = id => NV_LBS.get(id) || nvLbLoad(id);
const nvLbFor = acct => nvLbGet(!acct || acct.owner ? 'owner' : acct.id);
const nvLb = () => NV_LB_ALS.getStore() || nvLbGet('owner');   // the book this request or job is in (the owner's outside one)
const nvLbAcct = lb => (lb.owner ? KA.owner : KA.byId(lb.id));   // null: a member since removed
const nvLbRun = (lb, fn) => NV_LB_ALS.run(lb, fn);
// fn in every book: the owner's and each member's (a member's is read from its files the first time)
function nvLbEach(fn) {
  for (const id of ['owner'].concat(KA.list().map(m => m.id))) { const lb = nvLbGet(id); try { nvLbRun(lb, fn); } catch (e) { console.log('[ledger] ' + (lb.owner ? 'owner' : 'member ' + id) + ': ' + e.message); } }
}
// A member taken out of the group, or gone: their book's files, and their bets in the database, go with their keys.
function nvLbDrop(id) {
  const lb = NV_LBS.get(id);
  if (lb) { clearTimeout(lb.downT); NV_LBS.delete(id); }
  if (!KA.ID_RE.test(String(id))) return;
  SCAN_DB.dropAcct(id).then(n => { if (n) console.log('[db] member ' + id + ': ' + n + ' bets removed with them'); });
  if (!NV_LB_DIR) return;
  for (const f of ['bet_ledger.m_' + id + '.json', 'pikkit_session.m_' + id + '.json', 'bet_unbet.m_' + id + '.json', 'bet_others.m_' + id + '.json', 'bet_tags.m_' + id + '.json', 'bet_scored.m_' + id + '.json']) try { fs.rmSync(path.join(NV_LB_DIR, f), { force: true }); } catch (_) { /* gone */ }
}
for (const b of Object.values(nvLb().ledger)) if (b && b.row && !b.legkey && b.book === 'kalshi') { const k = nvRowLegKey(b.row); if (k) b.legkey = k; }
// The ledger as it is written, made in pieces (1-2: thousands of bets at once held the server a second at a time). Each bet whole; one added or taken out meanwhile is as it is at the end.
async function nvLedgerText(ledger) {
  const out = new Map(), pause = nvPieces(), put = id => { const t = JSON.stringify(ledger[id]); if (t !== undefined) out.set(id, JSON.stringify(id) + ':' + t); };
  for (const id of Object.keys(ledger)) { const w = pause(); if (w) await w; if (id in ledger) put(id); }
  for (const id of Object.keys(ledger)) if (!out.has(id)) put(id);
  for (const id of out.keys()) if (!(id in ledger)) out.delete(id);
  return '{' + [...out.values()].join(',') + '}';
}
// Written whole, to a second file that then takes the first one's place, one write at a time: a redeploy
// in the middle of a write leaves the last good copy.
function nvLedgerSave() {
  const lb = nvLb();
  if (!lb.file || lb.dirty) return;
  lb.dirty = true;
  lb.write = lb.write.then(() => { lb.dirty = false; return nvLedgerText(lb.ledger); }).then(text => new Promise(done => {
    const fsx = require('fs'), tmp = lb.file + '.tmp';
    fsx.writeFile(tmp, text, { mode: 0o600 }, e => { if (e) { nvSaveNote(lb.file, e); fsx.unlink(tmp, () => done()); } else fsx.rename(tmp, lb.file, e2 => { nvSaveNote(lb.file, e2); done(); }); });
  }));
  SCAN_DB.syncBets(lb.ledger, nvBetSig, lb.id);   // and to the database, a few seconds on: the changed bets only, under whose they are
}
// Why a bet made now could not be kept, or null: asked by the Bet buttons before any money moves (12-28, Max: "Fix all").
// The state's disk is tried itself, so it needs no failed save first and opens again by itself: a small file is
// written and taken away, and there must be room for the book's ledger once more (a save writes it whole beside the old
// one). A ledger or a Bet switch whose last save failed is saved again here, and the press is turned away until it is in.
const NV_SAVE_ROOM = 256 * 1024;   // and this much over, for the small files beside it
function nvCantSave(lb) {
  if (!NV_LB_DIR) return null;   // nowhere to keep anything, said at start: as before
  const probe = path.join(NV_LB_DIR, `bet_probe.${process.pid}.tmp`);
  try { fs.writeFileSync(probe, 'x'.repeat(4096)); fs.unlinkSync(probe); }
  catch (e) { nvSaveNote(probe, e); try { fs.unlinkSync(probe); } catch (_) { /* never made */ } return e.code === 'ENOSPC' ? 'its disk is full' : String(e.code || e.message); }
  nvSaveNote(probe, null);
  try {
    let size = 0;
    try { size = fs.statSync(lb.file).size; } catch (_) { /* no bet kept yet */ }
    const d = fs.statfsSync(NV_LB_DIR);
    if (d.bavail * d.bsize < size + NV_SAVE_ROOM) return 'its disk is full';
  } catch (_) { /* an older Node, or a disk that does not say: the small file went in */ }
  let bad = null;
  for (const [f, again] of [[lb.file, () => nvLbRun(lb, nvLedgerSave)], [NV_KBET_FILE, nvKbetSave], [NV_PBET_FILE, nvPbetSave]]) {
    const e = f && NV_SAVE_FAIL.get(f);
    if (e) { bad = `${path.basename(f)}: ${e.why}`; again(); }
  }
  return bad;
}
const nvNoSaveSay = why => `Not bet: the server can't save its bets right now (${why}), so this one would not be kept. Nothing was bought. Try again in a minute.`;
// The bets outside the tool (Max, 12-15, Bet history 126 bets +$8,279 against Pikkit's 138 +$11,403: "Let's match
// them all"): a single, a parlay across games, a league the tool does not bet (tennis), a Kalshi combo bought again or held
// on both sides, the Wife account's. The ledger holds the tool's bets alone (the flags and the boards' "already bet" read
// it); these are kept apart, by id, and shown on Bet history and, while open, on My bets. They count in the bets, the
// dollars in and the results, never in an edge (no fair value).
// Singles and parlays across games are in since 1-1 (Max: "Make it bring in all plays from the 4 PMs"), which replaces his
// 12-23 "just SGPs"; the ones left in the file since then count again. Still only Novig, ProphetX, Kalshi and Polymarket.
const nvOthersOut = () => { const lb = nvLb(); return Object.values(lb.others).filter(o => o && !lb.ledger[o.id]); };
// A bet read off an account in the pages' words (Max, 1-1, of a parlay titled "Will the total in BRI vs WHU be more than
// 1.5? · ..." over "? · ? · ? · ?": "We need to fix some naming"): { title, label, said }. said is each leg as the Parlays
// tab words it. The title is the player, or the players, of a slip of props alone; else the game; else "4-leg parlay".
// h: { title, legs: [{ id, side, said?, player?, game? }] }, as the account reads give it. null: legs not read.
function nvAcctWords(book, h) {
  const legs = Array.isArray(h.legs) ? h.legs : [], K = book === 'kalshi', games = (NV_PARLAY.j && NV_PARLAY.j.games) || {};
  if (!legs.length) return null;
  const tks = legs.map(L => (L.side === 'no' ? '-' : '') + L.id), parts = String(h.title || '').split(/,(?=(?:yes|no) )/);
  // (a total whose title leaves its number out, "Under": off the market's ID, -57 is 56.5)
  const bare = (t, tk) => { const u = /TOTAL(?:PROT)?-/.test(tk) && !/\d/.test(t) ? PARLAY_LEGS.unread(tk, games).text : ''; const n = /(\d+(?:\.\d+)?)$/.exec(u); return !n ? t : /^(over|under)$/i.test(t) ? t + ' ' + n[1] : u; };
  const said = K ? (parts.length === legs.length ? PARLAY_LEGS(h.title, tks.join(','), games).map((L, i) => bare(L.text, tks[i])) : tks.map(t => PARLAY_LEGS.unread(t, games).text)) : legs.map(nvPolyWords);
  if (said.length !== legs.length || said.some(t => !t || /name loading/i.test(t))) return null;
  if (legs.length === 1) return { title: said[0], label: h.ask || 'Single', said };
  const who = legs.map((L, i) => (K ? (parts.length === legs.length && /^(?:yes|no) (.+?): \d+\+$/.exec(parts[i]) || [])[1] : L.player) || ''), names = [...new Set(who)];
  const evs = [...new Set(legs.map(L => (K ? String(L.id).split('-')[1] : L.game) || '?'))], one = evs.length === 1 && evs[0] !== '?';
  if (one && !names.includes('') && names.length <= 3) return { title: names.join(' + '), label: said.map((t, i) => (names.length === 1 && t.startsWith(who[i] + ' ') ? t.slice(who[i].length + 1) : t)).join(' · '), said };
  let game = '';
  if (one) { const g = K ? [] : /^([a-z0-9]+)-([a-z0-9]+)-([a-z0-9]+)-\d{4}-/.exec(evs[0]) || []; game = K ? PARLAY_LEGS.game(tks[0], games) : g[3] ? `${g[2]} ${/^(nba|nfl|nhl|cbb|cfb|wcbb|wnba|mlb)$/.test(g[1]) ? '@' : 'vs'} ${g[3]}`.toUpperCase().replace('VS', 'vs') : ''; }
  return { title: one ? game || 'Same-game parlay' : `${legs.length}-leg parlay`, label: said.join(' · '), said };
}
const nvWordsOnly = w => (w ? { title: w.title, label: w.label } : undefined);
// One kept beside the ledger, as the pages say it, or null where its own player and label do. Pikkit's as a slip's
// (utils/betwords.js).
function nvOtherWords(o) {
  const legs = o.legs || [];
  if (o.src === 'kalshi') return !legs.length || !legs.every(L => /^[A-Z0-9]+-/.test(String(L.text || ''))) ? null : nvAcctWords('kalshi', { title: o.label, ask: o.ask, legs: legs.map(L => ({ id: L.text, side: L.side === 'under' ? 'no' : 'yes' })) });
  if (o.src === 'polymarket') return { title: String((legs[0] && legs[0].text) || o.label), label: o.ask || 'Single' };
  const many = o.outside === 'not one game' ? `${legs.length}-leg parlay` : '', w = BET_WORDS.betWords(o);
  if (o.player) return many ? { title: many, label: legs.map(L => (L.who && !String(L.text).includes(L.who) ? L.who + ' ' : '') + L.text).join(' · ') } : null;
  return !w ? null : legs.length === 1 ? { title: w.label, label: w.title || 'Single' } : { title: many || w.title, label: w.label };
}
function nvOthersKeep(list, gone) {
  const lb = nvLb();
  let n = 0;
  for (const id of gone || []) if (lb.others[id]) { delete lb.others[id]; n++; }
  for (const b of list) {
    if (!b || !b.id || !(b.stake > 0) || lb.ledger[b.id]) continue;
    const o = lb.others[b.id];
    // (a market Kalshi gave no words for this time: the words kept before)
    const said = o && o.label && /^(yes|no) KX[A-Z0-9]+-\S+$/.test(String(b.label)) ? o.label : b.label;
    const k = { id: b.id, outside: b.outside, book: b.book, lg: b.lg || '', at: b.at, stake: b.stake, x: b.x || null, res: b.res || undefined,
      pnl: b.pnl, label: String(said || '').slice(0, 200), player: String(b.player || '').slice(0, 80), legs: (b.legs || []).map((L, i) => ({ text: L.text, stat: L.stat, side: L.side, line: Number.isFinite(L.line) ? L.line : undefined, who: L.who, pick: L.pick, codes: L.codes, game: L.game || undefined, lg: L.lg || undefined, st: b.legSt && b.legSt[i] || L.st || undefined })),
      starts: b.starts || null, last: b.last || undefined, game: b.game || undefined, ask: b.ask || (o && o.ask) || undefined, settled: b.settled || undefined, src: b.src, acct: b.acct || undefined };
    if (o && JSON.stringify(o) === JSON.stringify(k)) continue;
    lb.others[b.id] = k; n++;
  }
  if (n) nvOthersSave();
  return n;
}
function nvOthersSave() {
  const lb = nvLb();
  if (!lb.othersFile) return;
  try { fs.writeFileSync(lb.othersFile + '.tmp', JSON.stringify(lb.others), { mode: 0o600 }); fs.renameSync(lb.othersFile + '.tmp', lb.othersFile); } catch (e) { console.log('[ledger] bets outside the tool not saved: ' + e.message); }
}
// What an account holds that the ledger does not (Max, 1-1: "Make it bring in all plays from the 4 PMs"): a single, or a
// Kalshi combo bought in Kalshi's own app, kept from the first read that has it, open, under the ID its settled copy will
// have (ks: and ps:, nvLedgerBackfill and nvPolySync), so a tag put on it stays. Polymarket's combos come in by
// nvPolySync already. One no longer held was sold (nvKalshiSold) or has settled: Kalshi's history is read, at most hourly.
function nvHeldKeep(acct, book, list) {
  const lb = nvLbFor(acct), K = book === 'kalshi', pre = K ? 'ks:' : 'ps:';
  nvLbRun(lb, () => {
    const mine = Object.values(lb.ledger).filter(b => b && b.book === book), have = new Set(mine.map(b => b.ticker || b.combo).filter(Boolean)),
      lks = new Set(mine.filter(b => K && !b.ticker && b.legkey && !b.res).map(b => b.legkey)), held = new Set(), keep = [], gone = [];
    for (const h of list) {
      if (!h || !h.ticker || !Number(h.contracts)) continue;
      held.add(h.ticker);
      if (!K && !h.single) continue;
      const id = pre + h.ticker, was = lb.others[id], L = Array.isArray(h.legs) ? h.legs : [], stake = Math.round(((Number(h.cost) || 0) + (Number(h.fees) || 0)) * 100) / 100;
      if (have.has(h.ticker) || (L.length && lks.has(nvLegKey(L)))) { if (was && !was.res) gone.push(id); continue; }
      if (!(stake > 0) || (was && was.res && was.res !== 'sold')) continue;
      // (dated when first read, 1-1: a big bettor after him read as before him, so the Whale Watcher is asked again)
      if (was && !was.res && Number(h.at) > 0 && was.at - h.at > 60000) { const k = (K ? 'k:' : 'p:') + h.ticker; if (lb.tags.had[k]) { delete lb.tags.had[k]; nvTagSave(); } lb.tagAsked.delete(k); }
      const evs = new Set(L.map(x => String(x.id || '').split('-')[1] || '?'));
      keep.push({ id, outside: h.single ? 'single' : evs.size === 1 && !evs.has('?') ? 'bought on Kalshi' : 'not one game', book, lg: K ? nvKLgOf(L.length ? L.map(x => x.id) : [h.ticker]) : nvPolyLg(L), at: Math.min(was && !was.res ? was.at : Date.now(), Number(h.at) || Infinity), stake, ask: h.ask,
        x: Math.round(Math.abs(h.contracts) / stake * 10000) / 10000, label: K || !L[0] ? String(h.title || h.ticker) : nvPolyWords(L[0]), legs: L.map(x => ({ text: K ? String(x.id || '') : nvPolyWords(x), stat: '', side: x.side === 'no' ? 'under' : 'over' })), src: book });
    }
    if (nvOthersKeep(keep, gone)) lb.review.at = 0;
    if (K && Object.values(lb.others).some(o => o && !o.res && /^ks:/.test(o.id) && !held.has(o.id.slice(3)) && o.at > Date.now() - 60 * 86400000)) { nvKalshiSold(); nvLedgerHistory(false); }
  });
}
// A Polymarket leg in the Parlays tab's words ("Lakers -3.5"), else the market's own question; the league its legs share.
const nvPolyWords = L => String((L.said && POLY_LEG.bowl((L.side === 'no' ? '-' : '') + L.id, L.said)) || L.text || L.id || '').slice(0, 80);
// A Kalshi bet's league, "other" where its legs are of more than one
const nvKLgOf = ids => { const g = [...new Set(ids.map(x => nvKLeague(String(x || ''))))]; return g.length === 1 ? g[0] : 'other'; };
const nvPolyLg = legs => { const g = [...new Set((legs || []).map(L => String(L.lg || '').toLowerCase()))]; return g.length === 1 && NV_KEEP_KLG.has(g[0]) ? g[0] : 'other'; };
// ---- Scanner, Whale, Other (betTags.js; Max, 1-1: "Can we tag plays?") ----
function nvTagSave() {
  const lb = nvLb();
  if (!lb.tagFile) return;
  try { fs.writeFileSync(lb.tagFile + '.tmp', JSON.stringify(lb.tags), { mode: 0o600 }); fs.renameSync(lb.tagFile + '.tmp', lb.tagFile); } catch (e) { console.log('[tags] not saved: ' + e.message); }
}
const nvTagged = b => { const t = BET_TAGS.tagOf(b, nvLb().tags); return { tag: t.tag, tagBy: t.by }; };
// The ledger's bets and the ones beside it, by every ID each goes by (a bet of the button or a note first).
function nvTagIndex() {
  const lb = nvLb(), by = new Map(), own = b => b.via === 'button' || b.via === 'note';
  for (const b of Object.values(lb.ledger).concat(Object.values(lb.others))) if (b) for (const k of BET_TAGS.keys(b).concat(b.id)) { const had = by.get(k); if (!had || (own(b) && !own(had))) by.set(k, b); }
  return by;
}
// My bets' rows with their tags. One the ledger has no fair value for, found on a board while open (nvKposGuess), is kept as
// the scanner's: its settled copy has nothing to tell it by.
function nvTagOpen(items) {
  const T = nvLb().tags, by = nvTagIndex();
  let n = 0;
  const out = items.map(it => {
    const b = by.get(it.id) || { id: it.id, book: it.book, note: it.note, at: Date.now(), p0: it.p0 };
    if (!(b.p0 > 0) && it.p0 > 0 && /^[kp]:/.test(it.id) && !T.scan[it.id]) { T.scan[it.id] = 1; n++; }
    return Object.assign({}, it, nvTagged(b));
  });
  if (n) nvTagSave();
  return out;
}
// The parlays a big bettor on Whale Watcher had bet first (combo_ids.py --had): one not asked about yet at once (ten seconds
// apart), each again every five minutes for three days (that list can run behind), then once a start.
function nvTagWhales() {
  const lb = nvLb(), now = Date.now();
  if (lb.tagBusy || now - lb.tagAt < 10000) return;
  const done = new Set([...lb.tagAsked].filter(([, at]) => now - at > 3 * 86400000).map(([k]) => k)), ask = BET_TAGS.toAsk(Object.values(lb.ledger).concat(nvOthersOut()), lb.tags, done);
  const fresh = ask.kalshi.some(([t]) => !lb.tagAsked.has('k:' + t)) || ask.poly.some(([t]) => !lb.tagAsked.has('p:' + t));
  if (!(ask.kalshi.length || ask.poly.length) || (!fresh && now - lb.tagAt < 5 * 60000)) return;
  lb.tagAt = now;
  lb.tagBusy = true;
  nvPyAsk([path.join(NV_PY_DIR, 'combo_ids.py'), '--had'], { ms: 60000, input: ask }, A => nvLbRun(lb, () => {
    lb.tagBusy = false;
    if (!A.r || A.r.error) { console.log('[tags] Whale Watcher not asked: ' + (A.err || A.start || 'no answer')); return; }
    let n = 0;
    for (const [book, p] of [['kalshi', 'k:'], ['poly', 'p:']]) {
      for (const [t, at] of ask[book]) lb.tagAsked.set(p + t, at * 1000);
      for (const t of A.r[book] || []) if (!lb.tags.had[p + t]) { lb.tags.had[p + t] = 1; n++; }
    }
    if (n) nvTagSave();
    if (n || fresh) console.log('[tags] Whale Watcher asked of ' + ['kalshi', 'poly'].map(b => ask[b].length + ' ' + b + (ask[b].length && !A.r[b] ? ' (no answer: our own ID there is not known yet)' : '')).join(', ') + '; ' + n + ' a big bettor had first: Whale');
  }));
}
// A bet let go from the database too (this book's)
const nvDbDrop = ids => { if (ids.length) SCAN_DB.dropBets(ids, nvLb().id); };
// A note let go, which the device sending it again does not bring back: Pikkit never had it (nvPikkitUnbet), or
// the Kalshi account never had its combo (nvKalshiUnbet).
const nvUnbetHas = id => { const lb = nvLb(); return !!((lb.pikkit && lb.pikkit.unbet && lb.pikkit.unbet[id]) || (lb.unbet && lb.unbet[id])); };
// The environment a book's account reads run with: the server's own for the owner (undefined), a member's own keys
// (nvAcctEnv), or null where a member's key can't be read (then nothing is asked).
const nvLbEnv = () => { const lb = nvLb(); if (lb.owner) return undefined; const a = nvLbAcct(lb); return a ? nvAcctEnv(a) : null; };
const nvLbPoly = () => { const lb = nvLb(); return lb.owner ? nvPolyKeyed() : KA.hasPoly(nvLbAcct(lb)); };
const nvBookOf = nvBook4;
const nvRowP = row => (!row ? null : row.fair_x > 1 ? 1 / row.fair_x : row.j > 0 && row.j < 1 ? row.j : nvProbOf(Number(row.fair)));
// What a bet is reviewed by the day after (Max, 12-3: "What else do you need saved in database to do this type of
// analysis"), kept as it was when bought, off the row bet: the game (so a night's bets on one game are seen as one
// risk), when the slip's legs were last read off a book (fvAt: a fair value read long before the bet is the first
// suspect where a board's edge is gone by the close), the price the board showed, and what its correlation was
// built from (the r the books' own prices imply, a three-leg slip's pair r's, the nest's r's, the model).
function nvBetCtx(row) {
  if (!row || typeof row !== 'object') return {};
  const num = v => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);
  const game = row.event || row.game || (Array.isArray(row.legs) && row.legs[0] && row.legs[0].event) || undefined;
  const fv = num(row.fv_at) || num(row.at);
  const rIn = {};
  for (const k of ['devig_r', 'fit_r', 'nest_r', 'nest_league_r', 'dd_r', 'tri_fix', 'model']) if (row[k] !== undefined && row[k] !== null && typeof row[k] !== 'object') rIn[k] = row[k];
  if (Array.isArray(row.rs) && row.rs.length <= 6) rIn.rs = row.rs;
  // (a Kalshi event names a stat's markets on a game, KXNBAPTS-26DEC02DENPHI: the game is what is after the series)
  const g = game ? String(game).replace(/^KX[A-Z0-9]+-(?=\d\d[A-Z]{3}\d\d)/, '') : '';
  return { game: g ? g.slice(0, 120) : undefined, fvAt: fv ? Math.round(fv * (fv < 1e11 ? 1000 : 1)) : undefined,
    shownX: num(row.slip_x) > 1 ? num(row.slip_x) : undefined, rIn: Object.keys(rIn).length ? rIn : undefined };
}
// The slip as the ledger keeps it: what the review needs to group bets by, and the row itself to price it again.
function nvLedgerSlip(row) {
  if (!row || typeof row !== 'object') return { legs: [], r: null, row: null };
  const legs = (Array.isArray(row.legs) ? row.legs : []).map(L => ({ text: nvLegText(L).slice(0, 80), stat: String(L.stat || '').slice(0, 40), side: L.side === 'under' || L.yes === false ? 'under' : 'over',
    line: Number.isFinite(Number(L.line)) ? Number(L.line) : null, p: L.p > 0 && L.p < 1 ? L.p : null }));
  let copy = null;
  try { const t = JSON.stringify(row); if (t.length < 20000) copy = JSON.parse(t); } catch (_) { /* kept without its row */ }
  // legkey: the Kalshi markets the slip is on and the side of each (nvRowLegKey), '' off Kalshi. A bet noted before
  // rows carried their combo's ticker has no ticker to settle by: Kalshi's settled combos are matched to it by these.
  return { legs, r: typeof row.r === 'number' ? row.r : null, rough: !!(row.rough || row.model), row: copy, legkey: nvRowLegKey(row) || undefined };
}
function nvLedgerKalshi(bet, league, row) {
  if (!bet || !bet.ticker || bet.side === 'no' || !(bet.x > 1)) return;
  const at = Math.round((bet.at || Date.now() / 1000) * 1000), p0 = nvRowP(row);
  // dollars in, fees with them: what the contracts cost at the price taken (x is the payout after the fee)
  const stake = bet.contracts > 0 ? bet.contracts / bet.x : Number(bet.stake);
  nvLb().ledger['kb:' + bet.ticker + ':' + at] = Object.assign({ id: 'kb:' + bet.ticker + ':' + at, book: 'kalshi', via: 'button', board: String(league), lg: NV_PY_LEAGUE(league), at,
    stake: Math.round(stake * 100) / 100, asked: Number(bet.stake), x: bet.x, p0, ticker: bet.ticker, contracts: bet.contracts > 0 ? bet.contracts : null, unsure: bet.side !== 'yes',
    key: row ? String(row.key || '') : '', player: row ? String(row.player || '') : '', team: row ? String(row.team || '') : '', label: row ? String(row.label || '') : '',
    starts: row && Number(row.starts) > 0 ? Number(row.starts) : null }, nvLedgerSlip(row), nvBetCtx(row));
  nvHeldStale();
  nvLedgerSave();
}
// A Polymarket Bet button buy (POST /api/nba/poly-bet), as nvLedgerKalshi keeps Kalshi's. Its result comes
// from the account's settlements (nvPolySync), by the combo's symbol.
function nvLedgerPoly(bet, league, row) {
  if (!bet || !bet.combo || bet.side === 'no' || !(bet.x > 1)) return;
  const at = Math.round((bet.at || Date.now() / 1000) * 1000), p0 = nvRowP(row);
  const stake = bet.contracts > 0 ? bet.contracts / bet.x : Number(bet.stake);
  nvLb().ledger['pb:' + bet.combo + ':' + at] = Object.assign({ id: 'pb:' + bet.combo + ':' + at, book: 'polymarket', via: 'button', board: String(league), lg: NV_PY_LEAGUE(league), at,
    stake: Math.round(stake * 100) / 100, asked: Number(bet.stake), x: bet.x, p0, combo: bet.combo, contracts: bet.contracts > 0 ? bet.contracts : null, unsure: bet.side !== 'yes',
    key: row ? String(row.key || '') : '', player: row ? String(row.player || '') : '', team: row ? String(row.team || '') : '', label: row ? String(row.label || '') : '',
    starts: row && Number(row.starts) > 0 ? Number(row.starts) : null }, nvLedgerSlip(row), nvBetCtx(row));
  delete nvLb().ledger['ps:' + bet.combo];   // the account's history of the same combo: this entry is the bet, with its fair value
  nvHeldStale();
  nvLedgerSave();
}
// ---- The "I bet" notes on every device of a login (Max, 12-9: "can you make \"bets i flagged\" same on phone and PC?
// we have logins, so should be able to save them that way vs locally") ----
// A device sends its notes here (POST { notes }), and has done since 12-1; now it also reads them back
// (GET /api/nba/bet-ledger?notes=1, utils/fmt.js pullNotes), so a flag made on the phone shows on the PC and one taken
// off on either is off on both. The answer is in the shape the pages keep a note in (nba_scan.html bets()), and `gone`
// is each note taken off on a device (POST { del }), or let go by Pikkit's sync or the Kalshi account: the pages drop
// those. A note taken off is kept as gone two weeks (lb.unbet, bet_unbet*.json), so a device that still holds it
// does not bring it back. The login is the one the ledger already is: the Kalshi passcode's account (the owner's, or a group member's).
function nvNoteGone(id) {
  const lb = nvLb();
  lb.unbet[id] = Date.now();
  if (lb.unbetFile) try { fs.writeFileSync(lb.unbetFile, JSON.stringify(lb.unbet), { mode: 0o600 }); } catch (_) { /* kept in memory */ }
}
// ---- What rides on each leg. The $500 a leg this was made for went 12-23 (Max: "Remove the $500 leg cap"): no stake is held by
// it, and the pages read only the bets by game beside it (gameOff). From 12-20 (Max: "Cap the dollars on one leg across all books", "yes. Add that"). On 12-20 he had $625 on
// Anthony Richardson's 28+ attempts over six slips on Kalshi and Polymarket, and $498 on his 200 passing yards over
// four; each slip was sized as if it stood alone. This is the login's open bets by leg, every book and account: a player's
// leg by his name, the stat and the side, whatever the line (28+ and 29+ attempts are one bet); a game's leg by its line
// key, else its words. The pages make the same keys (utils/fmt.js legKeys) with the stat names sent here (canon).
const nvLegOnText = t => String(t || '').toLowerCase().replace(/[^a-z0-9.]+/g, ' ').trim();
function nvLegOnKeys(player, legs) {
  const who = String(player || '').split(' + ').map(nvNorm), n = (legs || []).length;
  return (legs || []).map((L, i) => {
    if (!L) return null;
    if (typeof L.lk === 'string' && L.lk) return 'lk:' + L.lk;
    const st = BOX.canon(L.stat) || String(L.stat || '').toLowerCase();
    if (!st) return null;
    if (BOX.GAME.has(st)) return who.join('+') + '|' + st + '|' + nvLegOnText(L.text || L.pick || (nvLegSide(L) + ' ' + L.line));
    const w = L.who ? nvNorm(L.who) : who.length === 1 ? who[0] : who.length === n ? who[i] : '';
    return w ? w + '|' + st + '|' + (nvLegSide(L) === 'under' ? 'under' : 'over') : null;
  });
}
const nvBetOpen = (b, now) => !b.res && !b.settled && (b.starts ? b.starts + 5 * 3600000 : b.at + 86400000) > now;
// The same bets by game beside it, for the list under a game's card (utils/fmt.js gameOff). The $1,000 cap on a game's
// dollars went 12-21 (Max: "Remove game cap from everything"). A game is its sport
// and its teams, as each book codes them: the game's name where the bet's row or the day's list gives one ("CIN @ CAR"),
// Pikkit's two codes, else the bet's own team alone. The pages match a slip to these by any team they share
// (utils/fmt.js gameBets): a team plays one game while a bet on it is open.
const NV_CAP_SPORTS = ['nba', 'nfl', 'nhl', 'cbb', 'cfb', 'soccer', 'tennis'];
const nvCapSport = s => NV_CAP_SPORTS.find(k => String(s || '').toLowerCase().includes(k)) || '';
// ("Anthony Richardson Sr. + IND @ TEN": the game is the part with the teams)
const nvCapGame = name => String(name || '').split(' + ').find(p => / @ | vs\.? | v /.test(p)) || '';
const nvCapTeams = name => nvCapGame(name).split(/ @ | vs\.? | v /).map(t => t.trim().toUpperCase()).filter(Boolean);
function nvBetTeams(b) {
  const row = b.row && typeof b.row === 'object' ? b.row : {};
  let name = '';
  try { name = nvGameName(b.board || b.lg || '', Object.assign({}, row, { player: b.player || row.player, team: b.team || row.team, starts: b.starts || row.starts, event: row.event || b.game || (row.legs && row.legs[0] && row.legs[0].event) })); } catch (_) { /* a board the list does not know */ }
  if (nvCapGame(name) || nvCapGame(b.player)) return nvCapTeams(nvCapGame(name) ? name : b.player);
  const codes = [...new Set((b.legs || []).flatMap(L => (L && Array.isArray(L.codes) ? L.codes : [])).map(c => String(c || '').trim().toUpperCase()).filter(Boolean))];
  if (codes.length) return codes.slice(0, 2);
  return b.team || row.team ? [String(b.team || row.team).trim().toUpperCase()] : [];
}
const NV_BET_BOOK = { kalshi: 'Kalshi', polymarket: 'Polymarket', prophetx: 'ProphetX', novig: 'Novig' };
// a ledger bet's id on My bets (nvPosFair's key). A Polymarket bet's symbol is kept as `combo`, not `ticker`: looked up by
// `ticker` alone it had no fair value now, and its card showed the one from when it was bet (12-22).
const nvBetFairId = b => (b.via === 'export' ? 'x:' + b.xid : b.book === 'kalshi' && b.ticker ? 'k:' + b.ticker : b.book === 'polymarket' && (b.combo || b.ticker) ? 'p:' + (b.combo || b.ticker) : String(b.id || '').startsWith('n:') ? b.id : 'n:' + b.id);
// A Kalshi bet cashed out (Max, 12-21, of three Keaton Wagler Unders still counted: "i cashed out on one of his"): the
// ledger keeps it open until its game, so the caps went on counting money no longer on the leg. The account's last list
// of positions says what is held: a bet whose combo is not on it counts nothing, one sold in part counts the share
// still held (contracts held over contracts bought, every kept bet on the combo together). Only a list read with no
// error, and only bets five minutes older than it, as My bets drops them (nvOpenBets): a buy may not show at once.
// Returns bet -> the share of its stake still on (1: all of it, or not known).
function nvKHeldShare() {
  const lb = nvLb(), acct = nvLbAcct(lb), P = acct ? nvKposOf(acct) : null, one = () => 1;
  if (!P || !(P.at > 0) || P.error || !Array.isArray(P.list)) return one;
  const held = new Map(), sums = new Map(), now = Date.now();
  for (const h of P.list) if (h && h.ticker && h.contracts > 0) held.set(h.ticker, (held.get(h.ticker) || 0) + Number(h.contracts));
  const mine = b => b && b.book === 'kalshi' && b.ticker && String(b.ticker).startsWith('KXMVE') && b.via !== 'history' && Number(b.contracts) > 0 && nvBetOpen(b, now);
  for (const b of Object.values(lb.ledger)) {
    if (!mine(b)) continue;
    const g = sums.get(b.ticker) || { n: 0, late: false };
    g.n += Number(b.contracts); if (!(Number(b.at) < P.at - 5 * 60 * 1000)) g.late = true;   // (bought since the list, or just before: not judged)
    sums.set(b.ticker, g);
  }
  return b => { const g = mine(b) && sums.get(b.ticker);
    if (!g || g.late) return 1;
    const sh = (held.get(b.ticker) || 0) / g.n;
    return sh >= 0.98 ? 1 : sh <= 0.02 ? 0 : sh; };
}
// The result of a Kalshi bet cashed out (Max, 12-21: "i cashed out on a bet. i would like those to cancel out. i really
// only lost $10 or whatever it was"). A kept bet whose combo the account's list no longer holds, its game not yet
// played, was sold: the account says what the combo made or lost (scan_kalshi.py --sold: Kalshi's realized P&L less its
// fees), and the bet is closed at that: res "sold", its pnl the dollars, split by stake where the combo was bought
// twice. It is then no open bet anywhere (nvBetOpen), and Bet history says "Sold -$10.00". Asked at most every two
// minutes, and only while such a bet is waiting. A combo Kalshi does not list as closed is left as it is.
function nvKalshiSold() {
  const lb = nvLb(), acct = nvLbAcct(lb), P = acct ? nvKposOf(acct) : null, now = Date.now();
  if (!NV_KALSHI_ON || !P || !(P.at > 0) || P.error || lb.selling || now - (lb.soldAt || 0) < 2 * 60 * 1000) return;
  const held = new Set(P.list.concat(P.singles || []).filter(h => h && h.ticker && h.contracts).map(h => h.ticker));
  const aside = Object.values(lb.others).filter(o => o && !o.res && /^ks:/.test(o.id) && o.at < P.at - 5 * 60 * 1000 && !held.has(o.id.slice(3)));   // (and one beside the ledger: nvHeldKeep)
  const gone = Object.values(lb.ledger).filter(b => b && b.book === 'kalshi' && b.ticker && String(b.ticker).startsWith('KXMVE') && b.via !== 'history' && !b.res && !b.settled &&
    Number(b.stake) > 0 && Number(b.at) < P.at - 5 * 60 * 1000 && !held.has(b.ticker) && (b.starts ? Number(b.starts) > now : true));
  const env = nvLbEnv();
  if (!(gone.length || aside.length) || env === null) return;
  lb.selling = true; lb.soldAt = now;
  nvLbRun(lb, () => nvPyFile([NV_KALSHI_PY, '--sold'], { timeout: 60 * 1000, maxBuffer: 16 << 20, env }, (e, out, err) => {
    lb.selling = false;
    let list = null;
    try { list = JSON.parse(String(out).trim().split('\n').pop()); } catch (_) { /* said below */ }
    if (!Array.isArray(list)) { console.log('[ledger] sold combos not read: ' + String(err || (e && e.message) || 'no answer').trim().split('\n').pop().slice(0, 200)); return; }
    const by = new Map(list.filter(s => s && s.ticker && Number.isFinite(s.pnl)).map(s => [s.ticker, s]));
    let n = 0;
    for (const t of new Set(gone.map(b => b.ticker))) {
      const s = by.get(t), mine = gone.filter(b => b.ticker === t && !b.res), sum = mine.reduce((a, b) => a + Number(b.stake), 0);
      if (!s || !(sum > 0)) continue;
      const net = s.pnl - (Number.isFinite(s.fees) ? s.fees : 0);
      for (const b of mine) { b.res = 'sold'; b.pnl = Math.round(net * Number(b.stake) / sum * 100) / 100; b.settled = Date.now(); b.graded = 'kalshi'; b.gradeNote = 'sold on Kalshi before its game'; n++; }
    }
    if (n) nvLedgerSave();
    let m = 0;
    for (const o of aside) {
      const s = by.get(o.id.slice(3));
      if (!s || o.res) continue;
      Object.assign(o, { res: 'sold', pnl: Math.round((s.pnl - (Number.isFinite(s.fees) ? s.fees : 0)) * 100) / 100, settled: Date.now() }); m++;
    }
    if (m) { nvOthersSave(); lb.review.at = 0; console.log('[ledger] sold on Kalshi: ' + m + ' bets beside the ledger'); }
    if (gone.length) console.log('[ledger] sold on Kalshi: ' + gone.length + ' kept bets off the account, ' + n + ' closed at what they sold for');
  }));
}
// What the login's Kalshi and Polymarket accounts hold, each combo at the dollars the account says (its cost and fees).
// (Max, 12-23, "Not Matching": Compare had $100 on Warriors @ Clippers where the Kalshi tab had $299.94. The other $199.94
// was bet in Kalshi's own app, so the ledger never had it, and a game-line combo's title names no game: with its slip an
// hour old and off Compare, nothing there counted it.) Only an account's list read with no error.
function nvPosHeld() {
  const lb = nvLb(), acct = nvLbAcct(lb), out = [];
  if (!acct) return out;
  for (const [book, P] of [['kalshi', nvKposOf(acct)], ['polymarket', acct.owner ? NV_PPOS : NV_PPOS_M.get(acct.id)]]) {
    if (!P || !(P.at > 0) || P.error || !Array.isArray(P.list)) continue;
    for (const h of P.list) {
      const usd = h ? Math.round(((Number(h.cost) || 0) + (Number(h.fees) || 0)) * 100) / 100 : 0;
      if (h && h.ticker && Number(h.contracts) > 0 && usd > 0) out.push({ book, tk: String(h.ticker), usd, x: Number(h.contracts) / usd, at: P.at, h: book === 'kalshi' ? nvKposOnSlip(h) : h });
    }
  }
  return out;
}
// A held combo the ledger does not have, as nvLegsOn reads a bet: on the newest row any board has of its markets (kept
// once found: the bet outlives the row), else a Kalshi combo of one game's own lines in the boards' words. null: neither.
const NV_POSROW = new Map();   // ticker -> { board, row }
function nvPosBets(list) {
  const want = new Map();
  for (const o of list) if (Array.isArray(o.h.legs) && o.h.legs.length) want.set(o.book + '|' + nvLegKey(o.h.legs), o);
  if (want.size) for (const [k, B] of NV_BOARDS) {
    const board = k.split(':')[0], poly = nvPoly(board);
    if (!poly && !nvKalshi(board)) continue;
    for (const r of B.rows.values()) {
      const o = want.get((poly ? 'polymarket|' + nvPolyLegKey(r) : 'kalshi|' + nvRowLegKey(r))), had = o && NV_POSROW.get(o.tk);
      if (o && !(had && (had.row.at || 0) > (r.at || 0))) NV_POSROW.set(o.tk, { board, row: r });
    }
  }
  if (NV_POSROW.size > 500) for (const t of NV_POSROW.keys()) if (!list.some(o => o.tk === t)) NV_POSROW.delete(t);
  return list.map(o => {
    const got = NV_POSROW.get(o.tk), b = { book: o.book, ticker: o.tk, stake: o.usd, x: o.x, at: o.at };
    if (got) return Object.assign(b, { board: got.board, lg: NV_PY_LEAGUE(got.board), row: got.row, player: got.row.player, team: got.row.team, label: got.row.label, key: got.row.key, starts: Number(got.row.starts) > 0 ? Number(got.row.starts) : null });
    const legs = o.book === 'kalshi' && Array.isArray(o.h.legs) ? o.h.legs : [], ev = nvKevent(legs[0]);
    // (a game's own market is series-game-side; a player's has his code in it too)
    if (!ev || !legs.every(L => nvKevent(L) === ev && String(L.id).split('-').length === 3 && !NV_KSTAT[String(L.id).split('-')[0]] && !/^KX[A-Z]+2D/.test(String(L.id)))) return null;
    const lg = nvKLeague(String(legs[0].id));
    // (no row of these very markets: the legs, words and game of its slip at other numbers, nvLineTwin; its fair value is My bets')
    const tw = nvLineTwin(o.h);
    if (tw) return Object.assign(b, { board: tw.league, lg: NV_PY_LEAGUE(tw.league), row: tw.row, player: tw.row.player, team: tw.row.team, label: tw.row.label, key: tw.row.key, starts: Number(tw.row.starts) > 0 ? Number(tw.row.starts) : null });
    return Object.assign(b, { board: 'kalshi' + lg, lg, game: ev, player: '', gm: 1, legs: [], label: nvKlineWords(o.h) || String(o.h.title || '').split(',').map(t => t.trim().replace(/^yes /, '')).filter(Boolean).join(' · ') || legs.map(nvKlegWords).join(' · ') });
  }).filter(Boolean);
}
// pos: what the accounts hold (nvPosHeld): a held combo is listed under its game once, at the account's dollars, whether the
// ledger has it or not. A bet the ledger got in the last five minutes before the account's list stays as the ledger has it.
function nvLegsOn(games, fair, share, pos) {
  const now = Date.now(), out = {}, by = new Map();
  const tkOf = b => String((b.book === 'polymarket' ? b.combo || b.ticker : b.ticker) || ''), held = new Map((pos || []).map(o => [o.tk, o])), told = new Set(), late = new Set();
  // (the owner's: the second account's open bets with his own)
  const p2 = nvLb().owner ? nvP2Open(now).filter(Boolean).map(b => Object.assign({ book: 'kalshi' }, b)) : [], isP2 = new Set(p2);
  const bets = Object.values(nvLb().ledger).concat(p2);
  for (const b of bets) if (b && held.has(tkOf(b)) && !isP2.has(b) && nvBetOpen(b, now)) { told.add(tkOf(b)); if (!(Number(b.at) < held.get(tkOf(b)).at - 5 * 60 * 1000)) late.add(tkOf(b)); }
  const more = new Set(games && held.size > told.size ? nvPosBets([...held.values()].filter(o => !told.has(o.tk))) : []), listed = new Set();
  for (const b0 of bets.concat([...more])) {
    if (!b0 || b0.flag || !(Number(b0.stake) > 0) || !nvBetOpen(b0, now)) continue;
    // (what is still held of a Kalshi bet: nvKHeldShare; her account's bets are not on his list, so never judged by it)
    const sh = share && !isP2.has(b0) ? share(b0) : 1;
    if (!(sh > 0)) continue;
    const b = sh < 1 ? Object.assign({}, b0, { stake: Math.round(Number(b0.stake) * sh * 100) / 100 }) : b0;
    const legs = b.row && Array.isArray(b.row.legs) && b.row.legs.length ? b.row.legs : b.legs;
    const teams = nvBetTeams(b);
    if (!more.has(b0)) for (const k of new Set(nvLegOnKeys(b.player || (b.row && b.row.player), legs).filter(Boolean))) out[k] = Math.round(((out[k] || 0) + Number(b.stake)) * 100) / 100;
    const lg = nvCapSport(b.lg) || nvCapSport(b.board), t = teams.slice().sort();
    if (!games || !lg || !t.length) continue;
    // (a combo bought twice is one holding: listed once, at the account's dollars and price)
    const tk = isP2.has(b0) ? '' : tkOf(b), H = tk && !late.has(tk) ? held.get(tk) : null, usd = H ? H.usd : Math.round(Number(b.stake) * 100) / 100;
    if (H && listed.has(tk)) continue;
    if (H) listed.add(tk);
    const k = lg + '|' + t.join('|'), g = by.get(k) || { lg, t, usd: 0, bets: [] };
    g.usd = Math.round((g.usd + usd) * 100) / 100; by.set(k, g);
    // each bet itself, for the game's card to list under its slips where no slip there is it (Max, 12-21: "Like if I have
    // the nuggets -9.5 and over, show it here. Even if combo isn't priced this pass"; utils/fmt.js gameOff). gm: a bet on
    // the game's own lines (no leg is a player's); p: its fair chance now as My bets last priced it, else when bet.
    const keys = nvLegOnKeys(b.player || (b.row && b.row.player), legs), f = fair && fair.get(nvBetFairId(b));
    const mine = keys.some((x, i) => x && !x.startsWith('lk:') && !BOX.GAME.has(BOX.canon(legs[i].stat) || String(legs[i].stat || '').toLowerCase()));
    const p = f && f.p > 0 && f.p < 1 ? f.p : b.p0 > 0 && b.p0 < 1 ? Number(b.p0) : null;
    if (g.bets.length < 40) g.bets.push({ l: String((b.via === 'export' && (BET_WORDS.betWords(b) || {}).label) || b.label || (legs || []).map(L => (L && L.text) || '').filter(Boolean).join(' · ') || '').slice(0, 200), usd,
      x: H ? H.x : b.x > 1 ? Number(b.x) : null, bk: NV_BET_BOOK[b.book] || String(b.bookName || b.book || ''), p, key: String(b.key || ''), ks: keys.filter(Boolean).sort().join('\n'), gm: mine ? undefined : 1,
      // tk: the account's combo; pl: whose slips it is ("SF vs LAR", else the game's own); p2: the second account's
      tk: tk || undefined, pl: String(b.player || (b.row && b.row.player) || '') || undefined, p2: isP2.has(b0) ? 1 : undefined });
  }
  if (games) games.push(...by.values());
  return out;
}
const nvAmerOf = p => (p > 0 && p < 1 ? Math.round(p >= 0.5 ? -100 * p / (1 - p) : 100 * (1 - p) / p) : null);
function nvLedgerNotesOut() {
  const lb = nvLb(), now = Date.now(), notes = [];
  for (const b of Object.values(lb.ledger)) {
    if (!b || b.via !== 'note' || !String(b.id || '').startsWith('n:') || !((b.starts || b.at) > now - 3 * 86400000)) continue;
    // (the note as the device made it: a flag stays a flag at $0 here, and the dollars Pikkit's sync gave it come in
    // `synced` of /api/nba/kalshi-positions, as for the device that made it)
    const was = b.noted || b, row = b.row && typeof b.row === 'object' ? b.row : null;
    notes.push({ id: b.id.slice(2), at: b.at, key: b.key || '', board: b.board || '', player: b.player, team: b.team || '', label: b.label || '',
      stake: b.flag ? 0 : Number(was.stake) || 0, flag: b.flag ? true : undefined, x: was.x > 1 ? was.x : null,
      fair: row && Number.isFinite(Number(row.fair)) ? Number(row.fair) : nvAmerOf(b.p0), starts: b.starts || null, row });
  }
  const gone = new Set();
  for (const m of [lb.unbet, lb.pikkit && lb.pikkit.unbet]) for (const k of Object.keys(m || {})) if (k.startsWith('n:')) gone.add(k.slice(2));
  const games = [];
  nvKalshiSold();   // (a bet cashed out: closed at what it sold for, for the next read)
  return { now, notes, gone: [...gone], legs: nvLegsOn(games, nvPosFairNow(), nvKHeldShare(), nvPosHeld()), games, canon: BOX.CANON };
}
// An "I bet" note from the scanner page. A note the Bet button made is the button's own entry already.
function nvLedgerNote(b) {
  if (!b || typeof b !== 'object' || !/^[a-z0-9]{6,40}$/.test(String(b.id || '')) || b.via === 'button') return false;
  const stake = Number(b.stake), x = Number(b.x), at = Number(b.at), id = 'n:' + b.id;
  // flag: "I bet" pressed with no dollars (Max, 12-3: "that doesn't mean I did for $200. I don't want that saved.
  // More just flagged so it can sync later"): the slip, its price and fair value at that moment, and $0 until the
  // Pikkit sync finds the bet by its legs and gives it Pikkit's dollars and price (nvExportOnto).
  const flag = b.flag === true && stake === 0;
  if (!((stake > 0 || flag) && stake < 1e6) || !(at > 1.6e12 && at < Date.now() + 60000) || !b.player) return false;
  const had = nvLb().ledger[id];
  if (!had && nvUnbetHas(id)) return false;   // let go: Pikkit never had it (nvPikkitUnbet), or the Kalshi account (nvKalshiUnbet)
  // a Bet button note from before the notes said so: the same bet, to the minute, is already in from the button
  // (on any board)
  if (!had && Object.values(nvLb().ledger).some(o => o.via === 'button' && o.key === String(b.key || '') && Math.abs(o.at - at) < 90000)) return false;
  if (had) {   // the page keeps the note's row up to date; the ledger keeps the bet as it was made
    let changed = false;
    // (a bet kept before the ledger held these: the note still carries its row, which names the markets it is on)
    const r0 = b.row && typeof b.row === 'object' ? b.row : null;
    if (r0 && !had.legkey && had.book === 'kalshi' && nvRowLegKey(r0)) { had.legkey = nvRowLegKey(r0); changed = true; }
    if (r0 && !had.ticker && had.book === 'kalshi' && /^KXMVE[\w.-]{4,120}$/.test(String(r0.combo || ''))) { had.ticker = String(r0.combo); changed = true; }
    if (r0 && !had.combo && had.book === 'polymarket' && /^(caoc|crossd)-[\w.-]{4,160}$/.test(String(r0.combo || ''))) { had.combo = String(r0.combo); changed = true; }
    // (a note an export file has since given the book's own dollars and price keeps those: had.xid)
    if (!had.xid && (had.stake !== stake || had.x !== (x > 1 ? x : null))) { had.stake = stake; had.x = x > 1 ? x : null; changed = true; }
    if (!had.xid && flag && !had.flag) { had.flag = true; delete had.res; delete had.pnl; changed = true; }   // a note made a flag on the device: $0 until the book's record gives its dollars
    return changed;
  }
  // The note of a bet an export file already brought in is not there twice: see nvLedgerNoteOfExport, below.
  const board = String(b.board || '').slice(0, 40), row = b.row && typeof b.row === 'object' ? b.row : null;
  const fair = nvProbOf(Number(b.fair));
  // A note on a Kalshi board carries its combo's ticker, so Kalshi's settlement gives it its result and the
  // account's history does not bring the same combo in a second time.
  const ticker = nvBookOf(board) === 'kalshi' && row && /^KXMVE[\w.-]{4,120}$/.test(String(row.combo || '')) ? String(row.combo) : undefined;
  // (and one on a Polymarket board its combo's symbol, which the account's history settles it by: nvPolySync)
  const combo = nvBookOf(board) === 'polymarket' && row && /^(caoc|crossd)-[\w.-]{4,160}$/.test(String(row.combo || '')) ? String(row.combo) : undefined;
  nvLb().ledger[id] = Object.assign({ id, book: nvBookOf(board), via: 'note', board, lg: NV_PY_LEAGUE(board), at, stake, flag: flag || undefined, ticker, combo, x: x > 1 ? x : null, p0: fair || nvRowP(row),
    key: String(b.key || '').slice(0, 300), player: String(b.player).slice(0, 80), team: String(b.team || '').slice(0, 20), label: String(b.label || '').slice(0, 200),
    starts: Number(b.starts) > 0 ? Number(b.starts) : null }, nvLedgerSlip(row), nvBetCtx(row));
  if (ticker) delete nvLb().ledger['ks:' + ticker];   // the same combo from Kalshi's history: this one has its fair value, and settles by its ticker
  if (combo) delete nvLb().ledger['ps:' + combo];   // the same for Polymarket's
  nvLedgerNoteOfExport(nvLb().ledger[id]);
  return true;
}
// ---- The bets of an export file: a bet, a note and a board's slip known as the same one by their legs (betFile.js) ----
const BET_EXPORT = require('./betExport');
const BET_WORDS = require('./public/utils/betwords');   // a bet off Pikkit in a board's words (the pages' own file)
const { NV_STAT1, NV_NFL_PROPS, NV_NFL_NICK, nvNflTeam, nvLastName, nvNflLegKey, nvNflSig, nvSigLeg, nvBetSig,
  nvSoccerBoard, nvSoccerSame, nvIsSoccer, nvPairSig, NV_EXPORT_SAME_MS, NV_SAME_LG, nvNamesPlayer } = require('./betFile').create({ NV_PY_LEAGUE, nvNorm, nvLegSide });
// ---- A slip of a game's lines, known by its legs (Max, 12-15, his North Texas -12.5 + 1H -7.5 flag and Pikkit's
// "UNT -12.5 · Spread", "UNT -7.5 · 1st Half Spread": "Not matching"). Before, such a bet was matched to a note only by
// its game's start and a price within 3% (the flag's 3.66x against Pikkit's +263 missed) and to no board's slip at
// all, so it sat under "Can't price". A board's leg and Pikkit's are each read as kind|team|line ("cov|North Texas|12.5",
// "h1tot||28.5", "tt|Buffalo|35.5", "ml|Buffalo" for the home side; "~n" on a line's other side). Pikkit names the
// teams by its own codes (UNT, BUFF); each is matched to the row's two teams by its name where the code reads as one
// ("BUFF" Buffalo), else both ways round are tried.
const NV_GAME_LG = new Set(['nba', 'nhl', 'cbb', 'cfb']);
function nvRowGame(row) {
  const m = row && Array.isArray(row.legs) && row.legs.length ? String(row.player || '').match(/^(.+?) @ (.+)$/) : null;
  if (!m) return null;
  const away = m[1].trim(), home = m[2].trim(), full = row.team_names && typeof row.team_names === 'object' ? row.team_names : {};
  return { away, home, names: { [away]: [away, full[away]].filter(Boolean), [home]: [home, full[home]].filter(Boolean) } };
}
function nvRowGameLeg(G, L) {
  if (!L) return null;
  const st = String(L.stat || ''), h = L.half ? 'h1' : '', ln = Number(L.line);
  // (an NHL moneyline leg, "CAR ML": its team is the side picked, and its side only says which of Novig's two names it
  // was, scan.py nhl_game_legs, so the home team's read "under": not the other team. Max, 12-15, unmatched NHL bets)
  const named = st === 'win' && L.yes === undefined && L.team && String(L.text || '').trim() === L.team + ' ML';
  const under = !named && (L.side === 'under' || L.yes === false);
  const other = t => (t === G.away ? G.home : G.away);
  if ((st === 'tot' || st === 'over' || st === 'total') && Number.isFinite(ln)) return h + 'tot||' + Math.abs(ln) + (under ? '~n' : '');
  if (!L.team || ![G.away, G.home].includes(L.team)) return null;
  if (st === 'tt' && Number.isFinite(ln)) return h + 'tt|' + L.team + '|' + Math.abs(ln) + (under ? '~n' : '');
  let k = null, no = false;
  if ((st === 'cover' || st === 'spr') && Number.isFinite(ln) && ln !== 0) { if (ln < 0) k = h + 'cov|' + L.team + '|' + (-ln); else { k = h + 'cov|' + other(L.team) + '|' + ln; no = true; } }
  else if (st === 'ml' || st === 'win') { k = h + 'ml|' + G.home; no = L.team !== G.home; }
  return k ? k + ((no !== under) ? '~n' : '') : null;
}
// Each of these is read again for every row of every board while a bet's slip is looked for, so what it says is kept (1-2).
function nvKept(map, key, make) { let v = map.get(key); if (v === undefined) { v = make(); if (map.size >= 20000) map.clear(); map.set(key, v); } return v; }
const NV_PKLEGS = new Map(), NV_CODEIS = new Map(), NV_ROWGAMES = new WeakMap();
// A row of a game's lines: its game and its legs' keys (rk), or null
function nvRowLines(row) {
  const c = NV_ROWGAMES.get(row);
  if (c && c.legs === row.legs && c.player === row.player && c.full === row.team_names) return c.v;
  const G = nvRowGame(row), v = G && { G, rk: row.legs.map(L => nvRowGameLeg(G, L)) };
  if (row && typeof row === 'object') NV_ROWGAMES.set(row, { legs: row.legs, player: row.player, full: row.team_names, v });
  return v;
}
const nvPkGameLeg = L => nvKept(NV_PKLEGS, String((L && L.pick) || ''), () => nvPkGameLegOf(L));
function nvPkGameLegOf(L) {
  const t = String((L && L.pick) || '').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  const h = /\b(1st half|first half|1h)\b/i.test(t) ? 'h1' : '';
  let m;
  if ((m = t.match(/^(over|under)\s+(?:1st half\s+)?(\d+(?:\.\d+)?)\b.*\bteam total\b\s*-?\s*([A-Z][A-Z0-9&' -]{1,6}?)\s*$/i))) return { k: h + 'tt', code: m[3].toUpperCase(), ln: Number(m[2]), no: /^u/i.test(m[1]) };
  // (the team before the words, "Under 1.5 · LA Team Total": as NHL's may be worded)
  if ((m = t.match(/^([Oo]ver|[Uu]nder)\s+(?:1st [Hh]alf\s+)?(\d+(?:\.\d+)?)\s*·\s*([A-Z][A-Z0-9&]{1,5})\s+[Tt]eam [Tt]otal\b/))) return { k: h + 'tt', code: m[3].toUpperCase(), ln: Number(m[2]), no: /^u/i.test(m[1]) };
  if (!/team total/i.test(t) && (m = t.match(/^(over|under)\s+(?:1st half\s+)?(\d+(?:\.\d+)?)\b.*\btotal\b/i))) return { k: h + 'tot', ln: Number(m[2]), no: /^u/i.test(m[1]) };
  if ((m = t.match(/^([A-Z][A-Z0-9&' -]{1,6}?)\s+([+-]\d+(?:\.\d+)?)\s*·.*\b(spread|handicap)\b/i))) return { k: h + 'cov', code: m[1].toUpperCase(), ln: Number(m[2]) };
  if ((m = t.match(/^([A-Z][A-Z0-9&' -]{1,6}?)\s*·.*\b(moneyline|winner)\b/i))) return { k: h + 'ml', code: m[1].toUpperCase() };
  return null;
}
// Whether a book's code reads as a team's name: its start ("BUFF", "FRES"), or its words' first letters.
function nvCodeIs(code, names) {
  const c = String(code || '').toLowerCase();
  return !!c && (names || []).some(n => nvKept(NV_CODEIS, c + '|' + n, () => { const w = require('./lineKey').cnorm(n).trim().split(' ').filter(Boolean); return w.length && (w.join('').startsWith(c) || w.map(x => x[0]).join('') === c); }));
}
// true / false where a board row of a game's lines and Pikkit's legs can both be read, else null.
// nvGameLegOrder: the row's leg index of each of the bet's legs where they are the same slip (true or 'price'), else
// null: Pikkit's "SEA · Moneyline", "Under 3.5 · Team Total - COL" against the row's "COL TT u3.5", "SEA ML" (Max,
// 12-20, of that bet on My bets: "Not showing which EV moved"; the legs' own words and stats never matched).
const nvGameSlipSame = (row, legs) => { const m = nvGameSlipMatch(row, legs); return m && typeof m === 'object' ? m.same : m; };
const nvGameLegOrder = (row, legs) => { const m = nvGameSlipMatch(row, legs); return m && typeof m === 'object' ? m.order : null; };
function nvGameSlipMatch(row, legs) {
  const order = (keys, rks) => { const used = new Set(), out = keys.map(k => { const j = rks.findIndex((r, x) => !used.has(x) && r === k); if (j >= 0) used.add(j); return j; }); return out.includes(-1) ? null : out; };
  const lines = nvRowLines(row);
  if (!lines || !Array.isArray(legs) || !legs.length) return null;
  const { G, rk } = lines, pk = legs.map(nvPkGameLeg);
  if (rk.includes(null) || pk.includes(null)) return null;
  if (rk.length !== pk.length || !pk.every(P => rk.some(k => k.startsWith(P.k + '|')))) return false;   // (a leg of a kind the row has none of: no need to read the teams)
  const codes = (legs.find(L => Array.isArray(L.codes) && L.codes.length === 2) || {}).codes;
  const ways = codes ? [[codes[0], codes[1]], [codes[1], codes[0]]].map(([a, h]) => ({ [a]: G.away, [h]: G.home }))
    .filter(M => !Object.entries(M).some(([c, t]) => !nvCodeIs(c, G.names[t]) && nvCodeIs(c, G.names[t === G.away ? G.home : G.away]))) : [{}];
  // Codes that read as neither of the row's teams say nothing of which game this is (Max, 12-20, "What are these -EV%?":
  // his LA moneyline + BUF team total Under 3.5 and NSH moneyline + NJ Under 3.5 were each taken for the board's SEA ML
  // + COL team total Under 3.5, "both ways round" fitting any game's slip of the same shape). Then the legs' match is
  // the same slip only at the same price ('price'), as a wrongly named team's is below.
  const known = !codes || codes.some(c => nvCodeIs(c, G.names[G.away]) || nvCodeIs(c, G.names[G.home]));
  const want = rk.slice().sort().join(',');
  for (const M of ways) {
    const got = pk.map(P => {
      if (P.k.endsWith('tot')) return P.k + '||' + P.ln + (P.no ? '~n' : '');
      const t = M[P.code];
      if (!t) return null;
      if (P.k.endsWith('tt')) return P.k + '|' + t + '|' + P.ln + (P.no ? '~n' : '');
      if (P.k.endsWith('cov')) return !(P.ln !== 0) ? null : P.ln < 0 ? P.k + '|' + t + '|' + (-P.ln) : P.k + '|' + (t === G.away ? G.home : G.away) + '|' + P.ln + '~n';
      return P.k + '|' + G.home + (t === G.home ? '' : '~n');
    });
    if (!got.includes(null) && got.slice().sort().join(',') === want) return { same: known ? true : 'price', order: order(got, rk) };
  }
  // Pikkit names the wrong team on some of Novig's alt lines (Max, 12-15, North Texas @ Buffalo: "BUFF -13.5 · Spread"
  // and "Over 35.5 · Team Total - BUFF" on two bets at +364 and +355, the board's North Texas -13.5 and North Texas TT
  // o35.5 slips at 4.64x and 4.55x to the cent; Buffalo is the 13-point underdog). The same kinds, lines and sides with
  // the teams left out: the same slip only at the same price ('price', for the caller to check).
  const blind = k => k.replace(/\|[^|]*\|/, '||');
  const pb = pk.map(P => P.k.endsWith('tot') ? P.k + '||' + P.ln + (P.no ? '~n' : '') : P.k.endsWith('tt') ? P.k + '||' + P.ln + (P.no ? '~n' : '') :
    P.k.endsWith('cov') ? (P.ln < 0 ? P.k + '||' + (-P.ln) : P.ln > 0 ? P.k + '||' + P.ln + '~n' : null) : null);
  if (!pb.includes(null) && pb.slice().sort().join(',') === rk.map(blind).sort().join(',')) return { same: 'price', order: order(pb, rk.map(blind)) };
  return false;
}
// A board's price and a Pikkit bet's within 3%.
const nvNearX = (x, e) => x > 1 && [e && e.rawX, e && e.x].some(v => v > 1 && Math.abs(x / v - 1) <= 0.03);
// A note whose legs the box scores settled and a Pikkit bet whose result they rule out: Pikkit has it won and a leg of
// the note's lost, or lost with every leg won and no dummy leg to lose it. They are not one bet where only the game and
// the price say so (12-22: nine Novig wins of 12-6 to 12-13 sat on slips that lost). Where the legs say so, Pikkit stands.
const nvBoxNo = (n, e) => !!n && !!e && n.via === 'note' && n.gotSrc !== 'pikkit' && Array.isArray(n.got) && n.got.length > 0 &&
  ((e.res === 'won' && n.got.some(g => g && g.hit === false && !g.dnp)) ||
   (e.res === 'lost' && !n.dummy && !e.dummy && n.got.length === (n.legs || []).length && n.got.every(g => g && g.hit === true)));
// A note (its row) and Pikkit's bet (its legs' own words): the same slip of a game's lines or not, else null.
function nvGameSame(a, b) {
  for (const [n, e] of [[a, b], [b, a]]) {
    if (n && e && !n.row && n.via === 'note' && e.via !== 'note') { const w = nvNoteLegsSame(n, e); if (w !== null) return w; }
    if (!n || !e || !n.row || !Array.isArray(e.legs) || !e.legs.length || !e.legs.every(L => L && L.pick)) continue;
    const r = nvGameSlipSame(n.row, e.legs);
    if (r === 'price') return !nvBoxNo(n, e) && (nvNearX(n.x, e) || nvNearX(n.row.slip_x, e));
    if (r !== null) return r;
  }
  return null;
}
// The same for an old note, whose board row is no longer kept (nvLedgerTrim): off the words of its own legs ("1H UNT -9.5",
// "UNT team total Over 35.5", "Over 146.5"), its game's teams in `player`. true: the same kinds, lines, sides and teams on the
// same game. false: other lines. null: can't be read, or a team that reads as neither (the price says). (12-22, the re-read:
// UNT @ BUFF, 1H UNT -9.5 · UNT -12.5, let go of its own $300 bet, its row gone and the two prices 6% apart.)
function nvNoteLeg(L) {
  const t = String((L && L.text) || '').replace(/\s+/g, ' ').trim(), h = /\b1H\b/.test(t) || /^h1/.test(String((L && L.stat) || '')) ? 'h1' : '', u = t.replace(/\b1H\b ?/, '').trim();
  let m;
  if ((m = u.match(/^(?:.+ @ .+ )?(over|under) (\d+(?:\.\d+)?)$/i)) && !/team total/i.test(u)) return { k: h + 'tot', ln: Number(m[2]), no: /^u/i.test(m[1]) };
  if ((m = u.match(/^(.+?) team total (over|under) (\d+(?:\.\d+)?)$/i))) return { k: h + 'tt', code: m[1], ln: Number(m[3]), no: /^u/i.test(m[2]) };
  if ((m = u.match(/^(.+?) ([+-]\d+(?:\.\d+)?)$/))) return { k: h + 'cov', code: m[1], ln: Number(m[2]) };
  if ((m = u.match(/^(.+?) ML$/))) return { k: h + 'ml', code: m[1] };
  return null;
}
function nvNoteLegsSame(n, e) {
  const g = String((n && n.player) || '').split(' @ ');
  if (g.length !== 2 || n.row || !Array.isArray(n.legs) || !n.legs.length || !Array.isArray(e.legs) || !e.legs.length || !e.legs.every(L => L && L.pick)) return null;
  const A = n.legs.map(nvNoteLeg), B = e.legs.map(nvPkGameLeg);
  if (A.includes(null) || B.includes(null)) return null;
  const blind = P => P.k + '|' + (P.k.endsWith('ml') ? '' : P.ln) + (P.no ? '~n' : ''), srt = l => l.map(blind).sort().join(',');
  if (srt(A) !== srt(B)) return false;
  // (which of the note's two teams a code is: 0 or 1, else null)
  const side = c => { const x = String(c || '').toUpperCase(), hit = g.map(t => t.toUpperCase() === x || nvCodeIs(x, [t]) || nvCodeIs(t, [c])); return hit[0] !== hit[1] ? (hit[0] ? 0 : 1) : null; };
  const codes = (e.legs.find(L => Array.isArray(L.codes) && L.codes.length === 2) || {}).codes;
  if (!codes || side(codes[0]) === null || side(codes[1]) === null || side(codes[0]) === side(codes[1])) return null;
  const full = P => blind(P) + (P.code ? '|' + side(P.code) : ''), all = l => l.map(full).sort().join(',');
  if ([...A, ...B].some(P => P.code && side(P.code) === null)) return null;
  return all(A) === all(B) ? true : null;   // (the other team's name: Pikkit has it wrong at times, so the price says)
}
const nvFlagCross = (a, b) => (a.flag && !b.flag && NV_PK_SYNC.has(b.book)) || (b.flag && !a.flag && NV_PK_SYNC.has(a.book));
const NV_SAME_FAR_MS = Math.max(NV_EXPORT_SAME_MS, 12 * 3600 * 1000);
function nvSameBet(a, b) {
  if (!a || !b) return false;
  const cross = a.book !== b.book;
  if (cross && !nvFlagCross(a, b)) return false;
  // (no rule below joins two bets made more than twelve hours apart: said before either's legs are read, 1-2: each Pikkit
  // sync reads every bet kept against every note with no result, and held the server 1.9 seconds on legs of other weeks)
  if (Math.abs(a.at - b.at) > NV_SAME_FAR_MS) return false;
  const dt = Math.abs(a.at - b.at), when = () => dt <= NV_EXPORT_SAME_MS || (a.starts > 0 && b.starts > 0 && Math.abs(a.starts - b.starts) <= NV_EXPORT_SAME_MS && dt <= 12 * 3600 * 1000);
  // a soccer slip by its legs (nvSoccerSame), as a player's props are by theirs; on another game, not the same bet
  const so = nvIsSoccer(a) && nvIsSoccer(b) ? nvSoccerSame(a, b) : null;
  if (so !== null) return so && when() && !(a.starts > 0 && b.starts > 0 && Math.abs(a.starts - b.starts) > NV_EXPORT_SAME_MS);
  const sa = nvBetSig(a), sb = nvBetSig(b);
  // a slip of a game's lines, by its legs where both can be read (nvGameSame), as a player's props are by theirs
  // (a board's game slip has a "sig" too, its player being "North Texas @ Buffalo": Pikkit's copy has none)
  const gs = !(NV_SAME_LG.has(a.lg) && NV_SAME_LG.has(b.lg) && a.lg !== b.lg) ? nvGameSame(a, b) : null;
  if (gs !== null) return gs && when();
  if (cross && !(sa && sb)) return false;   // (another book's bet is known by its legs only, never by game and price)
  if (sa && sb) return sa === sb && when();
  // Two sports are never one bet (Max, 12-15, his Clingan 13+ PTS · 13+ REB flag at 3.66x took his $344 North Texas
  // -12.5 + 1H -7.5 at +263 from Pikkit: the games two hours apart, the prices within 3%: "Why 2 of these").
  if (NV_SAME_LG.has(a.lg) && NV_SAME_LG.has(b.lg) && a.lg !== b.lg) return false;
  // A player's props on one side (its legs read) and legs that can't be read on the other: the other must name him
  // (its player, or a leg's: Pikkit's "who"), as a star + line slip's prop leg does. A game's lines alone never.
  // (A board's game slip, "North Texas @ Buffalo", reads as a sig too: left to the rule below where nvGameSame can't tell.)
  if (sa || sb) { const [p, q] = sa ? [a, b] : [b, a]; if (!/ @ | v /.test(String(p.player || '')) && !nvNamesPlayer(q, p.player)) return false; }
  // Legs that can't be compared (a game line, a team total: Max, 12-3, a night of Novig CBB team-total notes
  // left with no result beside Pikkit's settled copies): the same game (starts within three hours), made within
  // six hours of each other (Pikkit records a bet when it syncs the book, after it was made), at the same price
  // to 3%. With no start on either, made within half an hour.
  const near = (u, v) => u > 1 && v > 1 && Math.abs(u / v - 1) <= 0.03;
  // (a dummy leg of another game is in Pikkit's price and not in the note's: the game and the hours alone, betExport.js)
  const px = !!(a.dummy || b.dummy) || near(a.x, b.x) || near(a.x, b.rawX) || near(a.rawX, b.x);
  if (!px || nvBoxNo(a, b) || nvBoxNo(b, a)) return false;
  if (a.starts > 0 && b.starts > 0) return Math.abs(a.starts - b.starts) <= NV_EXPORT_SAME_MS && dt <= 6 * 3600 * 1000;
  return dt <= 30 * 60 * 1000;
}
// The keys of the board slips the owner's open bets are on: a note's own slip, and the slip of each Pikkit bet's legs
// (nvExportRow). Kept a minute: an All tab sends these rows under its Min EV floor (the page shows them under a card
// with a play, nba_scan.html betOnSlip).
let NV_BET_KEYS = { at: 0, keys: null };
function nvBetRowKeys() {
  const now = Date.now();
  if (NV_BET_KEYS.keys && now - NV_BET_KEYS.at < 60000) return NV_BET_KEYS.keys;
  const keys = new Set();
  try {
    for (const b of Object.values(nvLbGet('owner').ledger || {})) {
      if (!b || b.res || b.book === 'kalshi' || (b.starts ? b.starts + 5 * 3600000 : b.at + 36 * 3600000) <= now) continue;
      if (b.key) keys.add(b.key);
      if (b.row && b.row.key) keys.add(b.row.key);
      if (b.via === 'export' && b.stake > 0) { const h = nvExportRow(b); if (h && h.row && h.row.key) keys.add(h.row.key); }
    }
  } catch (e) { console.log('[bet-keys] ' + String(e && e.message || e).slice(0, 200)); }
  NV_BET_KEYS = { at: now, keys };
  return keys;
}
// Whether a board's row is a slip with an open bet on it, anyone's in the group (the boards are shared): by the slip's key, or
// by its Kalshi markets for a bet read off the account. Kept a minute, and made again at once after a Bet (nvHeldStale).
let NV_HELD = { at: 0, keys: new Set(), legs: new Set() };
const nvHeldStale = () => { NV_HELD.at = 0; };
function nvBetHeld(row) {
  const now = Date.now();
  if (now - NV_HELD.at >= 60000) {
    const keys = new Set(nvBetRowKeys()), legs = new Set();
    nvLbEach(() => { for (const b of Object.values(nvLb().ledger || {})) {
      if (!b || b.res || !(b.stake > 0) || (b.starts ? b.starts + 5 * 3600000 : b.at + 36 * 3600000) <= now) continue;
      if (b.key) keys.add(String(b.key));
      if (b.row && b.row.key) keys.add(String(b.row.key));
      if (b.book === 'kalshi' && b.legkey) legs.add(b.legkey);
    } });
    NV_HELD = { at: now, keys, legs };
  }
  if (NV_HELD.keys.has(String(row.key))) return true;
  const k = NV_HELD.legs.size ? nvRowLegKey(row) : '';
  return !!k && NV_HELD.legs.has(k);
}
// Of the bets a note may be, the nearest: by legs, the nearest in time; by game and price alone (two like bets
// on one game: Belmont @ WKU, $100 and $50), the nearest dollars first.
const nvSameOrder = (n, e) => (p, q) => {
  const bySig = nvBetSig(n || p) && nvBetSig(e || q);
  const dt = Math.abs((n || p).at - (e || p).at) - Math.abs((n || q).at - (e || q).at), ds = Math.abs((n || p).stake - (e || p).stake) - Math.abs((n || q).stake - (e || q).stake);
  return bySig ? dt || ds : ds || dt;
};
// A note takes the file's own numbers for its bet: the dollars, the price and the result are the book's.
// Pikkit's legs' numbers put in a kept bet's legs' order (the note's or the Kalshi buy's legs may be worded and
// ordered their own way): each by its line and side. Fits only where every leg is found once; e.got is then reordered.
function nvGotFits(bet, e) {
  const A = Array.isArray(bet.legs) ? bet.legs : [], B = Array.isArray(e.legs) ? e.legs : [];
  if (!A.length || A.length !== B.length || !Array.isArray(e.got)) return false;
  const used = new Set(), order = A.map(L => { const j = B.findIndex((M, k) => !used.has(k) && Number(M.line) === Number(L.line) && (M.side || 'over') === (L.side || 'over')); if (j >= 0) used.add(j); return j; });
  if (order.includes(-1)) return false;
  e.got = order.map(j => e.got[j]);
  return true;
}
function nvExportOnto(note, e) {
  let changed = false;
  const set = (k, v) => { if (v !== undefined && v !== null && note[k] !== v) { note[k] = v; changed = (changed ? changed + '+' : '') + k; } };
  if (!note.xid) { note.noted = { stake: note.stake, x: note.x, book: note.book }; note.xid = e.xid; changed = 'xid'; }
  // (a Novig parlay: the note's own, the slip's
  // multiplier as Novig showed it, is the price where the note has one, and was made on that book's board)
  // (several bets Pikkit has as one, nvPkGrew: its price is their average, not the one the note was made at)
  let x = e.rawX && note.x > 1 && note.book === e.book && !note.merged ? note.x : e.x;
  // A dummy leg (betExport.js readPikkit; Max, 12-9, Over 130.5 + Robert Morris O 60.5 with GTWN to win beside
  // them, 3.66x: "Do bets with dummy legs map to main SGP?"): Pikkit's price is the whole parlay's, the dummy in it,
  // and the note's fair value is the same-game parlay's alone. The note keeps the price its board showed for that
  // parlay, so its EV and Kelly are the slip's own; the dummy is taken as a fair bet at what it added
  // (dummyX: Pikkit's price over the note's, up to 2x for a heavy favourite; from 0.97x). Only a price the same book showed: a flag pressed on another book's board
  // showed that board's. Pikkit's whole price is xAll, and the dollars won or lost are Pikkit's. With no price on
  // the note, or a ratio outside that, Pikkit's price stands.
  if (e.dummy) {
    set('dummy', e.dummy);
    const own = note.noted && (note.noted.book || note.book) === e.book && note.noted.x > 1 ? note.noted.x : null, d = own && e.x > 1 ? e.x / own : null;
    if (d >= 0.97 && d <= 2) { x = own; set('xAll', e.x); set('dummyX', Math.round(d * 1000) / 1000); }
  }
  // A flag pressed on another book's board takes the book it was really bet on (nvSameBet): the ledger says where.
  if (note.flag && e.book) set('book', e.book);
  set('stake', e.stake); set('x', x); set('closeX', e.closeX);
  if (e.got && nvGotFits(note, e) && JSON.stringify(note.got) !== JSON.stringify(e.got)) { note.got = e.got; note.gotSrc = 'pikkit'; changed = (changed ? changed + '+' : '') + 'got'; }
  if (e.res) { set('res', e.res); set('pnl', Number.isFinite(e.pnl) ? e.pnl : e.res === 'won' && (note.xAll || x) > 1 ? Math.round(e.stake * ((note.xAll || x) - 1) * 100) / 100 : e.pnl); if (!note.settled) set('settled', e.settled || Date.now());   /* (kept once: readPikkit stamps a settled bet with the time it was read, 12-8, and every sync moved 13 notes' times) */ set('graded', 'export'); if (note.gradeNote) { delete note.gradeNote; changed = (changed ? changed + '+' : '') + 'gradeNote'; } }
  return changed;
}
// The same for a bet Pikkit has and no flag does (Max, 12-22: "Make sure you account for dummy legs"; the dummy was not
// kept, and the whole parlay's price was set against the same-game parlay's fair chance: CONN @ FAU with Texas to win
// read +69%). dummy: its words; xAll: Pikkit's whole price; xOwn: the parlay's own price on that book when bet, off the
// scans' readings (nvLedgerFill); x: that one, or none while it is not known, so no EV is counted off the whole price.
// Not past 1.4x for the dummy: beside one Novig can price the parlay as if its legs had no correlation (12-18, SMC -19.5 · 1H
// -12.5: 2.35x by itself, 3.5x to 4x beside UCSB, WICH, FLA or STAN to win), so the board's price is not the one he got.
function nvDummyOn(b, dummy, whole) {
  const was = JSON.stringify([b.dummy, b.xAll, b.x, b.dummyX]);
  if (!b.dummy) { b.p0tries = 0; delete b.p0try; if (b.fill === 2) delete b.fill; }   // (looked up again, for its own price)
  b.dummy = dummy;
  if (whole > 1) b.xAll = whole;
  const d = b.xOwn > 1 && b.xAll > 1 ? b.xAll / b.xOwn : null, fits = d >= 0.97 && d <= 1.4;
  b.x = fits ? b.xOwn : null;
  if (fits) b.dummyX = Math.round(d * 1000) / 1000; else delete b.dummyX;
  return JSON.stringify([b.dummy, b.xAll, b.x, b.dummyX]) !== was;
}
// Undo nvExportOnto: the note back to what it was noted at, with no bet of the file's numbers on it.
// A Pikkit bet with the note's start where Pikkit gives none: it leaves the time off once a game is over, and a note made
// well before Pikkit saw its bet then read as another bet (12-22: WMU @ TXST, the same three legs, 84 minutes apart, was let
// go of at one sync and taken back at the next). For a pair already joined, or before a note is dropped: never to join one.
const nvWithStart = (e, note) => (e.starts > 0 || !(note.starts > 0) ? e : Object.assign({}, e, { starts: note.starts }));
function nvNoteUnjoin(note) {
  const n = note.noted || {};
  note.stake = Number(n.stake) || 0; note.x = n.x > 1 ? n.x : null; if (n.book) note.book = n.book;
  for (const k of ['xid', 'noted', 'dummy', 'xAll', 'dummyX', 'closeX']) delete note[k];
  if (note.gotSrc === 'pikkit') { delete note.got; delete note.gotSrc; }
  if (note.graded === 'export') { for (const k of ['res', 'pnl', 'settled', 'graded']) delete note[k]; }
  console.log('[ledger] note ' + note.id + ' (' + [note.player, note.label].filter(Boolean).join(' · ') + ') let go of a Pikkit bet that was not its own');
}
function nvLedgerNoteOfExport(note, list) {   // list: the ledger's Pikkit and file bets, where many notes are looked up at once (nvPikkitNotes)
  if (!note || note.xid) return;
  const exps = (list || Object.values(nvLb().ledger)).filter(o => o.via === 'export' && (!list || nvLb().ledger[o.id] === o));
  let hit = exps.filter(o => nvSameBet(note, o)).sort(nvSameOrder(note, null))[0];
  // a picture's bet (Novig's: the picture names no book): the same legs on the same game, at dollars or a price near the note's
  if (!hit && note.book === 'novig') hit = exps.filter(o => o.pic && !o.res && nvPicNote(note, o) !== null).sort((p, q) => nvPicNote(note, p) - nvPicNote(note, q))[0];
  if (!hit) return;
  nvExportOnto(note, hit.dummy && hit.xAll > 1 ? Object.assign({}, hit, { x: hit.xAll }) : hit);
  delete nvLb().ledger[hit.id];
  return hit.id;
}
// The board row with a bet's legs, for a bet that came with none: one NBA player's own props, on a board of the
// bet's own book, for a game that starts after the bet was made and inside three days of it.
function nvExportRow(b) {
  const hit = nvExportRowOf(b), F = !hit && b && Array.isArray(b.legs) ? nvForcedTotal(b.legs) : null;
  return hit || (F ? nvExportRowOf(Object.assign({}, b, { legs: F })) : null);
}
// Both teams' totals Over with the game Over at any line under what they add to: the game Over is always in with them, so
// it is the board's slip at the highest such line (Max, 12-22: ASU TT o20.5 · WASH TT o30.5 · o50.5 with no fair value,
// the same with o51.5 beside it at +330: 21 and 31 is 52). The legs with the total at that line, or null. Only to price it.
function nvForcedTotal(legs) {
  if (!Array.isArray(legs) || legs.length !== 3) return null;
  const P = legs.map(nvPkGameLeg), tt = P.filter(p => p && p.k === 'tt' && !p.no), i = P.findIndex(p => p && p.k === 'tot' && !p.no);
  if (i < 0 || tt.length !== 2 || tt[0].code === tt[1].code) return null;
  const top = Math.floor(tt[0].ln) + Math.floor(tt[1].ln) + 1.5;
  return P[i].ln < top ? legs.map((L, n) => (n === i ? Object.assign({}, L, { line: top, pick: 'Over ' + top + ' · Total', text: 'Over ' + top + ' · Total' }) : L)) : null;
}
// A row's legs as a bet's are known by (nvBetSig), kept with the row: every bet with no row of its own looks through every board (1-2). Made again if the row is given other legs.
const NV_ROWBETSIGS = new WeakMap();
function nvRowBetSig(row, nfl) {
  const c = NV_ROWBETSIGS.get(row);
  if (c && c.legs === row.legs && c.n === row.legs.length && c.nfl === nfl && c.player === row.player) return c.sig;
  const sig = nvBetSig({ player: row.player, legs: row.legs.map(L => ({ stat: L.stat, line: Number(L.line), side: nvLegSide(L), text: nfl ? nvLegText(L) : undefined })) });
  NV_ROWBETSIGS.set(row, { legs: row.legs, n: row.legs.length, nfl, player: row.player, sig });
  return sig;
}
function nvExportRowOf(b) {
  if (b && b.lg === 'soccer') return nvExportRowBy(b, nvSoccerBoard, row => nvSoccerSame(b, row) === true);
  if (b && b.lg === 'nhl' && String(b.player || '').includes(' + ')) {
    const ps = nvPairSig(b);
    return ps ? nvExportRowBy(b, l => NV_PY_LEAGUE(l) === 'nhl', row => nvPairSig(row) === ps) : null;
  }
  // a slip of a game's lines (Max, 12-15, North Texas -12.5 + 1H -7.5 under "Can't price"): a board's row of the same lines
  if (b && NV_GAME_LG.has(b.lg) && !b.player && Array.isArray(b.legs) && b.legs.length && b.legs.every(L => L && L.pick))
    return nvExportRowBy(b, l => NV_PY_LEAGUE(l) === b.lg, row => nvGameSlipSame(row, b.legs) === true) ||
      nvExportRowBy(b, l => NV_PY_LEAGUE(l) === b.lg, row => nvGameSlipSame(row, b.legs) === 'price' && nvNearX(row.slip_x, b));
  const sig = nvBetSig(b), nfl = sig.startsWith('nfl:');
  if (!sig || (b.lg !== 'nba' && !nfl) || (!nfl && String(b.player).includes(' + '))) return null;
  let best = null;
  for (const [k, B] of NV_BOARDS) {
    const league = k.split(':')[0];
    // (a picture's bet: any book's board has its legs and its game; its own book's board first, below. An NFL
    // bet: any book's NFL board, its own first: the slip's fair value is the same whoever lists it)
    if ((!b.pic && !nfl && nvBookOf(league) !== b.book) || NV_PY_LEAGUE(league) !== (nfl ? 'nfl' : 'nba')) continue;
    for (const row of B.rows.values()) {
      const starts = Number(row.starts) || 0;
      if (!Array.isArray(row.legs) || !row.legs.length || !(starts > b.at - 3600000) || starts - b.at > 3 * 86400000) continue;
      if (b.starts > 0 && Math.abs(starts - b.starts) > 3 * 3600000) continue;   // the picture's own start time: that game, not the next
      if (!nfl && (['mates', 'mate', 'game'].includes(row.kind) || String(row.player || '').includes(' + '))) continue;
      const rs = nvRowBetSig(row, nfl);
      const own = nvBookOf(league) === b.book;
      if (rs === sig && (!best || (own && !best.own) || (own === best.own && (row.at || 0) > (best.row.at || 0)))) best = { league, row, own };
    }
  }
  return best;
}
// The same for a soccer slip or an NHL pair (nvSoccerSame, nvPairSig): a board of the sport (onBoard) whose row is
// the bet (same), on a game that starts after the bet was made and inside three days of it (the bet's own start where
// it has one, to three hours); the bet's own book's board first, then the newest.
function nvExportRowBy(b, onBoard, same) {
  let best = null;
  for (const [k, B] of NV_BOARDS) {
    const league = k.split(':')[0];
    if (!onBoard(league)) continue;
    for (const row of B.rows.values()) {
      const starts = Number(row.starts) || 0;
      if (!Array.isArray(row.legs) || !row.legs.length || !(starts > b.at - 3600000) || starts - b.at > 3 * 86400000) continue;
      if (b.starts > 0 && Math.abs(starts - b.starts) > 3 * 3600000) continue;
      if (!same(row)) continue;
      const own = nvBookOf(league) === b.book;
      if (!best || (own && !best.own) || (own === best.own && (row.at || 0) > (best.row.at || 0))) best = { league, row, own };
    }
  }
  return best;
}
// ---- Every scan's fair value, kept by the slip ----
// Max, 12-2, of a picture's bets that read "no fair value saved": "aren't we saving every scan? So it should know
// old EV when I bet it and new EV?" Until now a board kept only its current rows (a pass replaces them), and
// NV_XB only each book's last price. Now every row a pass or a refresh prices for one NBA player's own props
// leaves its fair chance and its price here, by the slip (nvBetSig), until the game is five hours old: the last
// 40 readings a slip, and the row itself as last priced (to price the slip again). On disk as novig_fair.json.
// A bet that comes with no fair value (a tracker's picture or file) takes the reading whose price is nearest
// the bet's own: that is when it was bet, as near as can be told.
const NV_FV = new Map();   // slip -> { starts, league, row, obs: [{ at, book, x, p }] }
const NV_FV_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'novig_fair.json') : null;
let NV_FV_DIRTY = false;
function nvFairNote(league, row) {
  if (!row || !Array.isArray(row.legs) || !row.legs.length || NV_PY_LEAGUE(league) !== 'nba' || !row.player || String(row.player).includes(' + ') || ['mates', 'mate', 'game'].includes(row.kind)) return;
  const sig = nvBetSig({ player: row.player, legs: row.legs.map(L => ({ stat: L.stat, line: Number(L.line), side: nvLegSide(L) })) }), p = nvRowP(row);
  if (!sig || !(p > 0 && p < 1)) return;
  const starts = Number(row.starts) || 0, book = nvBookOf(league), at = Math.round((row.at || Date.now() / 1000) * 1000), x = row.slip_x > 1 ? row.slip_x : null;
  let e = NV_FV.get(sig);
  if (!e || (starts && e.starts && Math.abs(starts - e.starts) > 3 * 3600000)) { if (e && starts < e.starts) return; e = { starts, league, row: null, obs: [] }; NV_FV.set(sig, e); }
  const last = e.obs.filter(o => o.book === book).pop();
  if (last && (at <= last.at || (last.x === x && Math.abs(last.p - p) < 0.002))) { if (last && at > last.at) last.to = at; }
  else { e.obs.push({ at, book, x, p: Math.round(p * 10000) / 10000 }); if (e.obs.length > 40) e.obs.shift(); NV_FV_DIRTY = true; }
  // the row to price the slip again with: Novig's own where there is one, else the latest
  if (!e.row || book === 'novig' || nvBookOf(e.league) !== 'novig') { try { const t = JSON.stringify(row); if (t.length < 20000) { e.row = JSON.parse(t); e.league = league; e.starts = starts || e.starts; NV_FV_DIRTY = true; } } catch (_) { /* kept without it */ } }
}
// The reading a bet was made at: its own book's (any book's where it has none), from before the bet was seen,
// the one priced nearest the bet.
function nvFairOf(b) {
  const e = NV_FV.get(nvBetSig(b));
  if (!e || (b.starts > 0 && e.starts > 0 && Math.abs(b.starts - e.starts) > 3 * 3600000)) return null;
  const upTo = (b.at || Date.now()) + 5 * 60000;
  let obs = e.obs.filter(o => o.at <= upTo);
  if (obs.some(o => o.book === b.book)) obs = obs.filter(o => o.book === b.book);
  const best = obs.sort((p, q) => (b.x > 1 ? nvNear(p.x, b.x) - nvNear(q.x, b.x) : 0) || q.at - p.at)[0] || null;
  return { e, obs: best };
}
try { for (const [k, e] of Object.entries(JSON.parse(require('fs').readFileSync(NV_FV_FILE, 'utf8')))) NV_FV.set(k, e); } catch (_) { /* none kept yet */ }
setInterval(() => {
  const now = Date.now();
  for (const [k, e] of NV_FV) { const last = e.obs[e.obs.length - 1]; if ((e.starts && e.starts + 5 * 3600000 < now) || !last || last.at < now - 4 * 86400000) { NV_FV.delete(k); NV_FV_DIRTY = true; } }
  if (NV_FV_DIRTY && NV_FV_FILE) { NV_FV_DIRTY = false; nvWriteWhole(NV_FV_FILE, JSON.stringify(Object.fromEntries(NV_FV))); }
}, 60 * 1000).unref();
// A bet of the file that has no slip yet takes its board's row, where a board has one (at the import, and again
// while it is open: the board may not have had the slip when the file was read).
function nvExportAttach(b) {
  if (!b || b.via !== 'export' || b.res || b.row || (b.starts && b.starts <= Date.now() && !b.pic) || b.at < Date.now() - 4 * 86400000) return false;
  // the board's row now; else the slip as a scan last priced it. Its fair value when bet: the scans' reading (nvFairOf).
  const fair = nvFairOf(b);
  const hit = nvExportRow(b) || (fair && fair.e.row ? { league: fair.e.league, row: fair.e.row } : null);
  if (!hit) return false;
  const slip = nvLedgerSlip(hit.row);
  if (!slip.row) return false;
  if (fair && fair.obs && !(b.p0 > 0)) { b.p0 = fair.obs.p; b.p0at = fair.obs.at; }
  b.row = slip.row; b.board = hit.league; delete b.boardGuess; b.key = String(hit.row.key || ''); b.team = String(hit.row.team || '');
  b.starts = Number(hit.row.starts) > 0 ? Number(hit.row.starts) : b.starts || null; b.r = slip.r; b.rough = slip.rough;
  { const g = nvBetCtx(hit.row).game; if (g) b.game = g; }   // (the game only: the rest of the row is today's, not the bet's)
  // (the legs stay the file's, without a fair chance: the row's are today's, not the bet's)
  return true;
}
// A bet of the file that no board has a row of (Max, 12-2, of a picture's Simons 16+ points with 4+ threes:
// "Current EV isn't being shown"; the boards ask a player's main lines and a band of higher ones, and he bet
// another; 12-22, two teammates' props, or a prop with a game line, that no build makes). Its row is built off Novig's own book (scan.py --price: the legs' fair values there, the pair's r
// from the data, nothing quoted), and kept on the bet as a board's row is: priced again from then on as any
// other, and built again every two minutes the page is read (a leg modelled from his main line is not one a
// review reads again). Asked once every two minutes a bet at most, before its game starts. NBA, two legs.
// Asked as soon as the bet is read off Pikkit too, not only when My bets is open (Max, 12-22: "These should priced when app
// first sees [it]"), and what it reads then is the fair value when bet where none is kept (a guess, marked so, past 15
// minutes after the bet). A bet first seen after its game began: two teammates' props at the fair values kept for their
// legs near the time of the bet (scanDb.depthAt); a game line's is not kept by its words, so that one stays unpriced.
let NV_XPRICE_BUSY = null;
function nvPriceAsk(b) {
  if (!b || b.lg !== 'nba' || !Array.isArray(b.legs) || b.legs.length !== 2) return null;
  if (nvBetSig(b) && !String(b.player).includes(' + ')) return { player: b.player, legs: b.legs.map(L => ({ stat: NV_STAT1[L.stat] || L.stat, line: L.line, side: L.side === 'under' ? 'under' : 'over' })) };
  const legs = b.legs.map(L => {
    const P = L && nvPkGameLeg(L);
    if (P) return P.ln == null ? null : { k: P.k, code: P.code, line: P.ln, side: P.no ? 'under' : 'over' };
    return L && L.who && Number.isFinite(L.line) && L.stat ? { player: L.who, stat: NV_STAT1[L.stat] || L.stat, line: L.line, side: L.side === 'under' ? 'under' : 'over' } : null;
  });
  if (legs.includes(null) || !legs.some(L => L.player)) return null;
  const codes = (b.legs.find(L => Array.isArray(L.codes) && L.codes.length === 2) || {}).codes || String(b.game || '').split(' @ ');
  return { legs, codes };
}
// The bets of two props first seen once their game began, or with no start: their legs as kept when bet (above).
async function nvExportLate() {
  if (!SCAN_DB.on || !SCAN_DB.depthAt) return 0;
  const now = Date.now(), want = Object.values(nvLb().ledger).filter(b => b && b.via === 'export' && !b.row && !(b.p0 > 0) && b.stake > 0 && b.book !== 'kalshi' && b.at > now - 4 * 86400000 &&
    !(b.starts > now) && !(b.lateTry > now - 10 * 60000) && (b.lateTries || 0) < 3).map(b => [b, nvPriceAsk(b)]).filter(([, a]) => a && a.legs.every(L => L.player)).slice(0, 40);
  const got = [];
  for (const [b, a] of want) {
    b.lateTry = now; b.lateTries = (b.lateTries || 0) + 1;
    const keys = a.legs.map(L => LEG_FAIR.legKey('nba', { stat: L.stat, line: L.line }, { player: L.player }, 0)), K = await SCAN_DB.depthAt(keys, b.at), R = keys.map(k => K[k]);
    if (!R.every(Boolean) || Math.abs(R[0].starts - R[1].starts) > 3600000 || R[0].starts > now) continue;
    a.legs.forEach((L, i) => { L.p = L.side === 'under' ? 1 - R[i].p : R[i].p; });
    got.push([b, a, R]);
  }
  if (!got.length) return 0;
  const rows = await new Promise(done => nvPyAsk([NV_SCAN_PY, '--price', '--league', 'nba'], { ms: 60 * 1000, stderr: 'ignore', input: got.map(g => g[1]) }, A => done(Array.isArray(A.r) ? A.r : [])));
  let n = 0;
  got.forEach(([b, a, R], i) => {
    const row = rows[i];
    if (!row || !(row.j > 0 && row.j < 1) || b.p0 > 0) return;
    b.p0 = row.j; b.p0at = Math.min(...R.map(r => r.at)); b.p0src = 'seen'; b.r = row.r; if (!b.starts) b.starts = R[0].starts;
    b.legs.forEach((L, k) => { L.p = a.legs[k].p; L.psrc = 'seen'; });
    n++;
  });
  if (n) { nvLedgerSave(); console.log('[ledger] ' + n + ' bet(s) first seen after the start priced at their legs when bet'); }
  return n;
}
// Every bet just read, or still with no fair value: priced now (the import, and every 4 minutes).
function nvExportPriceSoon() { nvExportPrice(true).then(() => nvExportLate()).catch(e => console.log('[ledger] new bets not priced: ' + e.message)); }
function nvExportPrice(fresh) {   // fresh: only the bets with no row yet, five times at most
  if (NV_XPRICE_BUSY) return NV_XPRICE_BUSY;
  const now = Date.now();
  const want = Object.values(nvLb().ledger).filter(b => b && b.via === 'export' && !b.res && (!b.row || (b.built && !fresh)) && b.book !== 'kalshi' && b.stake > 0 && nvPriceAsk(b) && !(fresh && (b.tried || 0) >= 5) &&
    !(b.starts > 0 && b.starts <= now) && b.at > now - 4 * 86400000 && !(b.triedAt > now - 120000) && (b.built || !nvExportRow(b))).slice(0, 40);
  if (!want.length) return Promise.resolve(0);
  want.forEach(b => { b.triedAt = now; b.tried = (b.tried || 0) + 1; });
  const ask = want.map(nvPriceAsk);
  NV_XPRICE_BUSY = new Promise(done => {
    const end = list => {
      NV_XPRICE_BUSY = null;
      let n = 0;
      want.forEach((b, i) => {
        const row = Array.isArray(list) ? list[i] : null;
        if (b.row && !(row && Array.isArray(row.legs) && row.j > 0 && row.j < 1)) return;   // built before, and not read now: as last built
        if (!row || !Array.isArray(row.legs) || !(row.j > 0 && row.j < 1)) { b.noRow = row && row.why ? String(row.why).slice(0, 200) : 'Novig\'s lines could not be read just now'; return; }
        // (the picture's own start time: that game, not his next)
        if (b.starts > 0 && Number(row.starts) > 0 && Math.abs(Number(row.starts) - b.starts) > 3 * 3600000) { b.noRow = 'Novig\'s open lines for him are another game\'s'; return; }
        const slip = nvLedgerSlip(row);
        if (!slip.row) return;
        delete b.noRow;
        b.row = slip.row; b.board = 'nba'; delete b.boardGuess; b.key = String(row.key || ''); b.team = String(row.team || '');
        if (Number(row.starts) > 0) b.starts = Number(row.starts);
        b.r = slip.r; b.rough = slip.rough; b.built = true;
        if (!(b.p0 > 0)) {   // (what it was worth when the app first saw it)
          b.p0 = row.j; b.p0at = Date.now(); b.p0src = 'seen'; if (Date.now() - b.at > 15 * 60000) b.p0guess = true;
          const ord = ask[i].player ? nvLegOrder(b.legs, row.legs) : b.legs.map((_, k) => k);
          if (ord) b.legs.forEach((L, k) => { if (!(L.p > 0)) { L.p = row.legs[ord[k]].p; L.psrc = 'seen'; } });
        }
        nvFairNote('nba', row);
        n++;
      });
      if (n) nvLedgerSave();
      done(n);
    };
    // (nvPyAsk answers once, a script that could not start included: before, that path threw on a timer not yet made,
    // and the ask stayed busy until a redeploy)
    nvPyAsk([NV_SCAN_PY, '--price', '--league', 'nba'], { ms: 60 * 1000, stderr: 'ignore', input: ask },
      A => end(Array.isArray(A.r) && A.r.length === want.length ? A.r : null));
  });
  return NV_XPRICE_BUSY;
}
const nvPolyBtn = b => !!b && b.via === 'button' && b.book === 'polymarket';
function nvLedgerImport(text, tz, pre) {   // pre: bets already read ({ bets, bad }: Pikkit's API, nvPikkitSync)
  const read = pre || { bets: [], bad: [] };   // (the export file's own reader is gone, 12-9: every caller hands the bets in)
  const out = { rows: read.bets.length + read.bad.length, saved: 0, updated: 0, same: 0, notes: 0, changed: 0, kalshi: 0, kalshiIn: 0, kalshiHad: 0, open: 0, slips: 0, loose: 0, bad: read.bad.slice(0, 20), nbad: read.bad.length, books: {} };
  if (!read.bets.length) return out;
  const byXid = new Map(Object.values(nvLb().ledger).filter(b => b.xid).map(b => [b.xid, b]));
  // The bets already kept that a bet of the file may be: each is one bet of the file at most. A typed note on any
  // book; on Kalshi, the Bet button's buys too (the account's own fills: known as the file's bet, and left as they are).
  // A Polymarket Bet button buy is one too, and takes the file's numbers and result as a note does (Polymarket's
  // settlements are not read here): nvPolyBtn.
  // And a combo of the Polymarket account's history (ps:): known as the file's bet, and left as the account has it.
  const notes = new Set(Object.values(nvLb().ledger).filter(b => !b.xid && (b.via === 'note' || (b.via === 'button' && (b.book === 'kalshi' || b.book === 'polymarket')) || (b.via === 'history' && b.book === 'polymarket'))));
  const nearest = e => [...notes].filter(n => nvSameBet(n, e)).sort(nvSameOrder(null, e))[0];
  const span = {};   // book -> the file's first and last bet on it
  for (const e of read.bets.sort((a, b) => a.at - b.at)) {
    // The owner's DraftKings bets are not kept (Max, 12-8: "I don't need my old DK bets"): the file's or Pikkit's are skipped.
    if (e.book === 'dk' && nvLb().owner) { out.dk = (out.dk || 0) + 1; continue; }
    // Novig's parlays: Pikkit's price is the slip's own, Novig's fee already in it (12-22: of 124 won bets with the price
    // their board showed, after the fee, Pikkit's was the same, to 1.5% at each day's median, from 11-28 on). Until 12-22 the fee was
    // taken off it again: wins were put right on 12-3 (Max: Pikkit's +$29.6k sat by Novig's own $28k, the tool's $15.7k), and
    // open and lost bets read about 7% short (Max, 12-22, +21% on the board and +5.6% on My bets). rawX: Pikkit's, kept beside
    // a note's own price (nvExportOnto).
    if (e.book === 'novig' && e.legs.length >= 2 && e.x > 1) {
      e.rawX = e.x;
      if (e.res === 'won') {
        if (Number.isFinite(e.pnl) && e.pnl > 0 && e.stake > 0) e.x = Math.round((1 + e.pnl / e.stake) * 10000) / 10000;
        else e.pnl = Math.round(e.stake * (e.x - 1) * 100) / 100;
      }
    }
    const sp = span[e.book] || (span[e.book] = [e.at, e.at]); sp[1] = e.at;
    out.books[e.book] = (out.books[e.book] || 0) + 1;
    if (e.open) out.open++;
    let had = byXid.get(e.xid);
    // A note joined to this bet by a rule since found too loose (nvSameBet; Max, 12-15: his Clingan flag held his North
    // Texas bet): let go of it, put back as it was noted, and the bet read again as new (the note finds its own below).
    // (bets on one slip Pikkit now has as one: at their average price, so the note's own price is no test of it)
    if (had) nvPkGrew(had, e);
    if (had && had.via === 'note' && had.noted && !nvSameBet(Object.assign({}, had, had.noted), nvWithStart(had.merged ? Object.assign({}, e, { x: had.noted.x, rawX: undefined }) : e, had))) {
      nvNoteUnjoin(had); byXid.delete(e.xid); notes.add(had); had = null; out.unjoined = (out.unjoined || 0) + 1;
    }
    if (had) {
      // The bet again. The file is the record (Max, 12-2: "Sometimes I round on the bot. So make this the source
      // of truth always"): a bet of the file, or a note known as one, follows the file's numbers at every read.
      let changed = false;
      if (had.via === 'export') {
        // (a bet given a board's row, nvExportAttach or nvExportPrice, takes that row's start and game: Pikkit's are not
        // put back over them, 12-8: the two wrote over each other and every sync said "13 brought up to date")
        for (const k of ['stake', 'x', 'closeX', 'rawX', 'lg', 'label', 'player', 'game', 'starts']) if (!(had.row && (k === 'game' || k === 'starts')) && !(k === 'x' && e.dummy) && e[k] !== undefined && e[k] !== null && e[k] !== '' && had[k] !== e[k]) { (out.why || (out.why = {}))[k] = ((out.why || {})[k] || 0) + 1; had[k] = e[k]; changed = true; }
        if (e.dummy && nvDummyOn(had, e.dummy, e.x)) { changed = true; (out.why || (out.why = {})).dummy = ((out.why || {}).dummy || 0) + 1; }
        // (Pikkit's legs have no fair value: the ones the bet has are kept on them, nvLegsKept)
        const legs = nvLegsKept(had.legs, e.legs);
        if (!had.row && JSON.stringify(had.legs) !== JSON.stringify(legs)) { had.legs = legs; changed = true; out.why = Object.assign(out.why || {}, { legs: ((out.why || {}).legs || 0) + 1 }); }
        if (e.got && JSON.stringify(had.got) !== JSON.stringify(e.got)) { had.got = e.got; had.gotSrc = 'pikkit'; changed = true; out.why = Object.assign(out.why || {}, { got: ((out.why || {}).got || 0) + 1 }); }
        if (e.res && (had.res !== e.res || had.pnl !== e.pnl || had.graded !== 'export')) { out.why = Object.assign(out.why || {}, { res: ((out.why || {}).res || 0) + 1 }); had.res = e.res; had.pnl = e.pnl; had.settled = e.settled || had.settled || Date.now(); had.graded = 'export'; delete had.gradeNote; changed = true; }
      } else if (had.via === 'note' || nvPolyBtn(had)) { changed = nvExportOnto(had, e); if (changed) (out.why || (out.why = {}))['note:' + changed] = ((out.why || {})['note:' + changed] || 0) + 1; }
      else if (e.got && had.gotSrc !== 'pikkit' && nvGotFits(had, e)) { had.got = e.got; had.gotSrc = 'pikkit'; changed = true; out.why = Object.assign(out.why || {}, { ['got ' + had.via + ' ' + had.book]: ((out.why || {})['got ' + had.via + ' ' + had.book] || 0) + 1 }); }   // a Kalshi buy known by its Pikkit row: Pikkit's legs' numbers
      out[changed ? 'updated' : 'same']++;
      continue;
    }
    const note = nearest(e);
    if (note) {
      notes.delete(note); byXid.set(e.xid, note);
      if (note.via === 'note' || nvPolyBtn(note)) { const was = [note.stake, note.x]; nvPkGrew(note, e); nvExportOnto(note, e); out.notes++; if (was[0] !== note.stake || was[1] !== note.x) out.changed++; }
      else { note.xid = e.xid; out.kalshiHad++; if (e.got && nvGotFits(note, e)) { note.got = e.got; note.gotSrc = 'pikkit'; } }
      continue;
    }
    // A Kalshi bet the ledger does not have is not taken from the file: the account is read for those, and a
    // combo that came in from both would be counted twice.
    if (e.book === 'kalshi') { out.kalshi++; out.kalshiIn += e.stake; continue; }
    const id = 'px:' + e.xid;
    const b = nvLb().ledger[id] = { id, book: e.book, bookName: e.bookName || undefined, via: 'export', board: '', lg: e.lg, at: e.at, stake: e.stake, x: e.x, p0: null, xid: e.xid,
      key: '', player: e.player, team: '', game: e.game || undefined, label: e.label, starts: e.starts || null, src: e.src || undefined, legs: e.legs, r: null, rough: false, row: null, type: e.type || undefined, closeX: e.closeX || undefined, rawX: e.rawX || undefined };
    if (pre) { b.pkAdd = e.stake; b.pkAddAt = Date.now(); }   // (nvPkGrew: it may be bets kept before, under an ID of its own)
    if (e.dummy) nvDummyOn(b, e.dummy, e.x);
    if (e.got) { b.got = e.got; b.gotSrc = 'pikkit'; }
    if (e.res) { b.res = e.res; b.pnl = e.pnl; b.settled = e.settled || Date.now(); b.graded = 'export'; }
    byXid.set(e.xid, b);
    out.saved++;
  }
  // Typed notes on the file's books, made between its first and last bet there, that are no bet of the file:
  // left as they are (the file may not be every bet), and said.
  for (const n of notes) { const sp = span[n.book]; if (n.via === 'note' && n.book !== 'kalshi' && sp && n.at > sp[0] && n.at < sp[1]) out.loose++; }
  for (const b of Object.values(nvLb().ledger)) if (nvExportAttach(b)) out.slips++;
  if (nvExportBoards()) out.boards = true;
  out.kalshiIn = Math.round(out.kalshiIn * 100) / 100;
  if (out.saved || out.updated || out.notes || out.kalshiHad || out.slips || out.boards || out.unjoined) nvLedgerSave();
  nvLb().review.at = 0;   // the Open bets page prices the new list, not the last minute's
  if (pre) setImmediate(nvExportPriceSoon);
  console.log('[ledger] ' + (pre ? 'Pikkit' : 'export file') + ' read: ' + out.rows + ' rows, ' + out.saved + ' kept, ' + out.updated + ' brought up to date' + (out.why ? ' (' + Object.entries(out.why).map(([k, n]) => k + ' ' + n).join(', ') + ')' : '') + ', ' + out.same + ' already kept, ' + out.notes + ' were notes (' + out.changed + ' given the file\'s numbers), ' +
    out.kalshiHad + ' Kalshi buys already kept, ' + out.kalshi + ' Kalshi rows left out, ' + out.nbad + ' not read' + (out.unjoined ? ', ' + out.unjoined + ' let go of a note not theirs' : ''));
  return out;
}
const nvLegPart = L => { const st = NV_STAT1[L.stat] || L.stat; return `${st}|${st !== 'dd' && Number.isFinite(L.line) ? L.line : ''}|${L.side === 'under' ? 'under' : 'over'}`; };
const nvNear = (a, b) => (a > 0 && b > 0 ? Math.abs(Math.log(a / b)) : Infinity);
// How far a typed note is from a picture's bet, null where it is not that bet: the same legs, on the same game
// (or, with no start on one of them, noted in the last day and a half), and dollars within about 1.6x or a price
// within 5% (the picture's own).
function nvPicNote(n, e) {
  if (n.starts > 0 && e.starts > 0 ? Math.abs(n.starts - e.starts) > 3 * 3600000 : Math.abs(n.at - (e.seen || e.at)) > 36 * 3600000) return null;   // (the hours first: quicker than the legs)
  const sn = nvBetSig(n), se = nvBetSig(e);
  if (!sn || sn !== se) return null;
  const q = e.rawX || e.x;   // the card's own price: Pikkit's, where a note's own is kept beside it
  const ds = nvNear(n.stake, e.stake), dx = nvNear(n.x, q);
  return ds <= 0.5 || dx <= 0.05 ? ds + Math.min(dx, 1) : null;
}
NV_FAIR_ON = true;
for (const [k, B] of NV_BOARDS) for (const r of B.rows.values()) nvFairNote(k.split(':')[0], r);   // the boards as they were saved
// The fair value at the close: every kept bet whose game starts in the next quarter hour is priced again,
// as the Open bets page prices (nvReviewer / nvReviewRun: the legs' books re-read, no quote asked), and
// the last answer before the start stands. A board whose fair values can't be re-read gets no close.
const NV_CLOSE_MS = 15 * 60 * 1000;
async function nvLedgerClose() {
  if (nvLb().closing) return;
  const now = Date.now(), groups = new Map();
  for (const b of Object.values(nvLb().ledger)) {
    if (!b.starts || b.res || b.starts <= now || b.starts - now > NV_CLOSE_MS) continue;
    // A Pikkit bet seen before its game keeps no row (nvExportAttach leaves a bet with a start alone), so it had no
    // close here: 177 of 260 in a week (Max, 12-20: "They should for everything"). The board's row of its legs now,
    // as My bets prices it (nvExportRow), is read for the close; the bet itself keeps no row.
    const hit = !b.row && b.via === 'export' ? nvExportRow(b) : null;
    const row = b.row || (hit && hit.row && nvLedgerSlip(hit.row).row), board = b.row ? b.board : hit && hit.league;
    if (!row || !Array.isArray(row.legs) || !row.legs.length) continue;
    const rv = nvReviewer(board, row);
    if (!rv) continue;
    const k = rv.py + '|' + rv.lg, g = groups.get(k) || groups.set(k, { py: rv.py, lg: rv.lg, its: [], rows: [], at: [] }).get(k);
    if (g.its.length < 200) { g.its.push(b); g.rows.push(row); g.at.push({ board, key: b.row ? b.key : hit.row.key, own: !!b.row }); }
  }
  if (!groups.size) return;
  nvLb().closing = true;
  try {
    for (const g of groups.values()) {
      const got = await nvReviewRun(g.py, g.lg, g.rows);
      if (!Array.isArray(got)) continue;
      g.its.forEach((b, i) => {
        const v = got[i];
        // (held: the board's fair values are not read again, the answer is the bet's own number back: not a close)
        if (b.starts <= Date.now()) return;
        if (!v || !(v.j > 0 && v.j < 1) || !Array.isArray(v.legs) || v.note || v.held) {
          // Not read again (12-3: Isaiah Joe's two 25+ PRA slips and every Kalshi NFL note had no close, and nothing
          // said why): the reason is kept, and the close is then the scans' last reading before the start (nvLedgerFill).
          b.closeMiss = { why: String((v && (v.why || v.note)) || (v && v.held ? 'held: the fair values are not read again off their own book' : 'no answer')).slice(0, 200), at: Date.now() };
          return;
        }
        const w = g.at[i], lp = v.legs.map(L => (L && L.p > 0 && L.p < 1 ? L.p : null));
        // (a row found for the bet: its legs' fair values in the bet's own legs' order, or left out where they can't be told apart)
        const ord = w.own ? null : nvLegOrder(b.legs, g.rows[i].legs);
        b.close = { p: v.j, at: Date.now(), legs: w.own ? lp : ord ? ord.map(j => lp[j]) : undefined, src: 'review' };
        // the book's price for the slip at the close, where its board has the slip now (the last price a pass or a refresh asked)
        const on = NV_BOARDS.get(`${w.board}:0`) || NV_BOARDS.get(`${w.board}:1`), now = on && w.key ? on.rows.get(String(w.key)) : null;
        if (now && now.slip_x > 1) { b.close.x = now.slip_x; b.close.xAt = now.at ? Math.round(now.at * 1000) : null; }
        delete b.closeMiss;
      });
    }
    nvLedgerSave();
  } catch (e) { console.log('[ledger] close not read: ' + e.message); }
  nvLb().closing = false;
}
// What a settled Kalshi market says of a Yes: { res, v }, v the dollars a Yes contract paid, or null where Kalshi has
// not said yet (12-23: a settlement read before its result was in was kept as a void at $0 for good: three bets on one
// combo, $499.93, that Kalshi settled No). "scalar" is a combo with a leg voided (a player who sat out): it pays part of
// a dollar, kept as a void with what it really made or lost. No result and nothing paid is waited on for a day, then it
// is taken as what was paid.
function nvKRes(h) {
  if (h.result === 'yes') return { res: 'won', v: 1 };
  if (h.result === 'no') return { res: 'lost', v: 0 };
  const said = typeof h.value === 'number' && (h.result || h.value > 0);
  if (!said && !h.result && !(h.revenue > 0) && !(h.at && Date.now() - h.at * 1000 > 86400000)) return null;
  const v = said ? h.value : h.yes > 0 && !(h.no > 0) ? (Number(h.revenue) || 0) / h.yes : null;
  return v === null ? { res: 'void', v } : { res: v > 0.9999 ? 'won' : v < 0.0001 ? 'lost' : 'void', v };
}
// A kept bet given that result: a won bet at its own price, a part paid at its own contracts.
function nvKGrade(b, r) {
  const n = b.contracts > 0 ? b.contracts : b.x > 0 ? b.stake * b.x : 0;
  b.res = r.res;
  b.pnl = r.res === 'won' ? Math.round((b.stake * b.x - b.stake) * 100) / 100 : r.res === 'lost' ? -b.stake : r.v !== null && n > 0 ? Math.round((n * r.v - b.stake) * 100) / 100 : 0;
}
// A Kalshi bet's result: the account's settlements (scan_kalshi.py --settlements), read while a kept Kalshi
// bet has a game two hours or more behind it and no result. A combo that settled Yes won.
function nvLedgerSettle(force, recon) {
  const now = Date.now();
  // (three weeks at most: a position sold before its game never settles, and is not asked about for good)
  const open = Object.values(nvLb().ledger).filter(b => b.book === 'kalshi' && (b.ticker || b.legkey) && (!b.res || b.graded === 'box') && b.via !== 'history' && b.at > now - 21 * 86400000 && (b.starts ? b.starts + 2 * 3600000 : b.at + 6 * 3600000) < now);
  // recon (each night, and the page's own read): every "I bet" note on a Kalshi board with no result is checked
  // against the account, whenever its game is (nvKalshiUnbet). Ten minutes' grace, for a buy to show.
  const notes = recon ? Object.values(nvLb().ledger).filter(b => b.book === 'kalshi' && b.via === 'note' && !b.res && !b.xid && b.at > now - 21 * 86400000 && b.at < now - NV_KUNBET_GRACE) : [];
  const env = nvLbEnv();
  if (nvLb().settling || !(open.length || notes.length) || !NV_KALSHI_ON || env === null || (!force && now - nvLb().settleAt < 10 * 60 * 1000)) return Promise.resolve();
  nvLb().settling = true; nvLb().settleAt = now;
  const since = Math.floor(Math.min(...open.concat(notes).map(b => b.at)) / 1000) - 3600;
  // the account's open positions, read first: a note is let go only when the read is a fresh one that did not fail
  const lb0 = nvLb(), acct = nvLbAcct(lb0);
  const heldRead = !notes.length || !acct ? Promise.resolve(null) : nvKposRead(acct).then(() => { const P = nvKposOf(acct); return !P.error && Date.now() - P.at < 5 * 60 * 1000 ? P.list : null; }, () => null);
  return heldRead.then(held => new Promise(done => nvLbRun(lb0, () => {
    // --legs: each settled combo with the markets it was on, for the bets that have no ticker of their own
    nvPyFile([NV_KALSHI_PY, '--settlements', '--legs', '--since', String(since)], { timeout: 150 * 1000, maxBuffer: 64 << 20, env }, (e, out, err) => {
      nvLb().settling = false;
      let list = null;
      try { list = JSON.parse(String(out).trim().split('\n').pop()); } catch (_) { /* said below */ }
      if (!Array.isArray(list)) { console.log('[ledger] settlements not read: ' + String(err || (e && e.message) || 'no answer').trim().split('\n').pop().slice(0, 200)); return done(); }
      const by = new Map(list.filter(s => s && s.ticker).map(s => [s.ticker, s]));
      const byLegs = new Map(list.filter(s => s && Array.isArray(s.legs) && s.legs.length).map(s => [nvLegKey(s.legs), s]));
      let n = 0, sold = 0, same = 0;
      // Every kept Kalshi bet, not only the ones waiting: one already graded off the box score, or noted with no
      // ticker, is still the same combo as an entry of Kalshi's history, which is then not a second bet.
      const mine = Object.values(nvLb().ledger).filter(b => b.book === 'kalshi' && b.via !== 'history' && (b.ticker || b.legkey));
      for (const b of mine) {
        const s = (b.ticker && by.get(b.ticker)) || (b.legkey && byLegs.get(b.legkey));
        if (!s) continue;
        if (!b.ticker && s.ticker) b.ticker = s.ticker;
        if (s.ticker && nvLb().ledger['ks:' + s.ticker]) { delete nvLb().ledger['ks:' + s.ticker]; same++; }
        // Kalshi's result or one set by hand stands; a box-score one gives way to Kalshi's, and Kalshi's void is read again
        const again = b.res === 'void' && b.graded === 'kalshi';
        if (b.res && b.graded !== 'box' && !again) continue;
        // Nothing held on the Yes side when it settled: it was sold first, and what it sold for is not in a settlement.
        if (!(s.yes > 0)) { if (again) continue; if (!b.gradeNote) { b.gradeNote = 'sold on Kalshi before it settled: mark it by hand'; sold++; } continue; }
        const r = nvKRes(s);
        if (!r || (again && (s.no > 0 || r.v === null))) continue;   // (no result yet: the next read; both sides held: the history's to say)
        const was = b.res + ' ' + b.pnl;
        nvKGrade(b, r);
        if (again && was === b.res + ' ' + b.pnl) continue;
        b.settled = s.at ? s.at * 1000 : now; b.graded = 'kalshi'; delete b.gradeNote; n++;
      }
      const gone = held ? nvKalshiUnbet(notes, by, byLegs, held, now) : 0;
      if (n || sold || same || gone) nvLedgerSave();
      console.log('[ledger] settlements read: ' + list.length + ' settled on Kalshi, ' + open.length + ' bets waiting, ' + n + ' given a result' + (notes.length ? ', ' + notes.length + ' "I bet" notes checked against the account' + (held ? ' (' + gone + ' not on it, let go)' : ' (its positions not read: none let go)') : '') + (sold ? ', ' + sold + ' sold before settling' : '') + (same ? ', ' + same + ' of Kalshi\'s history were bets already kept' : ''));
      done();
    });
  })));
}
// "I bet" notes the Kalshi account never had. A note is the book of the board it was pressed on, and a Kalshi one
// only gets a result from the account. (Max, 12-6, of five Isaiah Joe notes made on a Kalshi card that sat at "no
// result yet": "I don't see that bet in Kalshi", then "I don't think we need the 24 hour rule. You shouldn't see
// them pending because they aren't there. Every night, just pull all open/closed Kalshi bets and match them".)
// So each night (NV_KRECON_HOUR), and when Bet history asks for the results itself, every Kalshi note with no
// result is matched to the account: its open positions (`held`) and its settlements since an hour before the
// note. One on neither is let go from the ledger and the database, whenever its game is. A Bet button buy is never
// let go: the account has it. The id is kept two weeks (bet_unbet*.json), so the device sending the note again
// does not bring it back.
const NV_KUNBET_GRACE = 10 * 60 * 1000, NV_KRECON_HOUR = 10;   // 10:00 UTC: the night's games are over everywhere
function nvKalshiUnbet(notes, by, byLegs, held, now) {
  const lb = nvLb(), un = lb.unbet, ids = [];
  let aged = false;
  for (const k of Object.keys(un)) if (!(un[k] > now - NV_UNBET_KEEP)) { delete un[k]; aged = true; }
  const heldT = new Set(held.map(h => h && h.ticker).filter(Boolean)), heldL = new Set(held.filter(h => h && Array.isArray(h.legs) && h.legs.length).map(h => nvLegKey(h.legs)));
  for (const h of held) { const sp = nvKposSplit(h); if (sp) heldL.add(sp.key); }   // (a slip held with legs from other games)
  for (const b of notes) {
    if (lb.ledger[b.id] !== b || b.res) continue;   // (given a result by this read)
    // A flag may have been bet on another book (Max, 12-8: "I don't care what book I bet it on"): Pikkit's sync gets the
    // same day to find it that its own notes get (NV_UNBET_MS) before the Kalshi account's word is final.
    if (b.flag && b.at >= now - NV_UNBET_MS) continue;
    if ((b.ticker && (heldT.has(b.ticker) || by.get(b.ticker))) || (b.legkey && (heldL.has(b.legkey) || byLegs.get(b.legkey)))) continue;   // held, or settled (sold first, say)
    console.log('[ledger] "I bet" note not on the Kalshi account, let go' + (lb.owner ? '' : ' (member ' + lb.id + ')') + ': ' + b.player + ' · ' + (b.label || '') + ' · $' + b.stake + ' · ' + new Date(b.at).toISOString());
    un[b.id] = now; ids.push(b.id);
    delete lb.ledger[b.id];
  }
  if (ids.length) { nvDbDrop(ids); lb.review.at = 0; }
  if ((ids.length || aged) && lb.unbetFile) try { fs.writeFileSync(lb.unbetFile, JSON.stringify(un), { mode: 0o600 }); } catch (_) { /* kept in memory */ }
  return ids.length;
}
// The bets made before the ledger was kept (Max, 12-1): every combo the Kalshi account has had settled, with
// Kalshi's own words for it and its legs (scan_kalshi.py --settlements --legs). One entry a combo, as Kalshi
// has it: dollars in with fees, contracts, the result and the dollars back. There is no fair value for
// these (the scanner's was not kept), so they count in the results and not in the edges, and their time
// is when they settled, not when they were bought. A combo the ledger already has from the Bet button is left.
const NV_KLINE = { KXNBASPREAD: 'spread', KXNBATEAMTOTAL: 'team total', KXNBATOTAL: 'total', KXNBAGAME: 'moneyline', KXNBA2D: 'double-double', KXNFLSPREAD: 'spread', KXNFLTEAMTOTAL: 'team total', KXNFLTOTAL: 'total', KXNFLGAME: 'moneyline', KXNFL1Q: '1st quarter winner', KXNFLFIRSTTDTEAM: 'first TD team', KXNFL1H: '1st half winner',
                   KXNFL1QSPREAD: '1st quarter spread', KXNFL1HSPREAD: '1st half spread', KXNFL1QTOTAL: '1st quarter total', KXNFL1HTOTAL: '1st half total',
                   KXNFL1HTEAMTOTAL: '1st half team total' };
const nvKLeague = id => (/^KXNBA/.test(id) ? 'nba' : /^KXNFL/.test(id) ? 'nfl' : /^KX(NCAAMB|NCAAB|CBB)/.test(id) ? 'cbb' : /^KX(NCAAF|CFB)/.test(id) ? 'cfb' : /^KXNHL/.test(id) ? 'nhl' : /^KX(EPL|UCL|UEL|UECL|MLS|LALIGA|SERIEA|BUNDESLIGA|LIGUE1|EFL|SOCCER)/.test(id) ? 'soccer' : 'other');
// The board a combo of Kalshi's history would have been bet from (Max, 12-1: why is $49k under "Kalshi" with no
// grouping), worked out from its legs: the league by the markets' series, then a game line among the legs
// (Lines), three legs (3-Leg), points with threes (Pts + 3s), else the pairs board. So the history sits in the
// same rows as the bets kept since, on the Bet history page's By board.
function nvHistoryBoard(lg, legs) {
  if (!Array.isArray(legs) || !legs.length) return '';
  if (lg === 'cbb' || lg === 'cfb' || lg === 'nhl') return 'kalshi' + lg;   // NHL: the Kalshi NHL board's teammates
  if (lg !== 'nba' && lg !== 'nfl') return '';
  const props = new Set(Object.values(NV_KSTAT).concat('double-double')), stats = legs.map(L => String(L.stat || ''));
  // the quarters and halves board's markets alone (12-7)
  const NV_Q1H = ['1st quarter winner', 'first TD team', '1st half winner', '1st quarter spread', '1st half spread', '1st quarter total', '1st half total', '1st half team total'];
  if (lg === 'nfl' && stats.length && stats.every(t => NV_Q1H.includes(t))) return 'kalshinflq1';
  if (stats.some(t => !props.has(t))) return lg === 'nba' ? 'kalshinbaline' : 'kalshinflline';
  if (legs.length >= 3) return lg === 'nba' ? 'kalshinbatri' : 'kalshinfltri';
  if (lg === 'nfl') return 'kalshinfl';
  return stats.includes('points') && stats.includes('threes') ? 'kalshinba3' : 'kalshinba';
}
for (const b of Object.values(nvLb().ledger)) if (b && b.via === 'history' && !b.board) b.board = nvHistoryBoard(b.lg, b.legs);   // the ones brought in before this
// An export file's or a picture's bet that no note or scanner row claimed (Max, 12-2: "how can we make it put
// everything in a category?"): its board worked out from its book, league and legs, as a Kalshi history bet's is
// above. A ProphetX slip is its ProphetX board's; an NBA slip with a team leg (spread, total, team total,
// moneyline) is NBA Team's, one with steals or blocks NBA Stl + Blk's, one player's one stat at two lines a
// Ladder's (the Ladder boards went 12-9; the name is still the ledger's for that shape, old bets and new);
// NHL props are NHL's and its lines NHL Lines'. A league with no board of its own is filed under it.
// `boardGuess` says the board was worked out, so a scanner row found later (nvExportAttach) still takes its place.
const NV_TEAM_STATS = new Set(['spread', 'moneyline', 'total', 'team total', '']);
function nvExportBoard(b) {
  const lg = String(b.lg || 'other'), legs = Array.isArray(b.legs) ? b.legs : [];
  if (lg === 'nba' && b.book === 'prophetx') return 'pxnba';
  if (lg === 'nfl' && b.book === 'prophetx') return 'pxnfl';
  if (lg === 'nhl' && b.book === 'prophetx') return 'pxnhl';
  if (lg === 'cfb' && b.book === 'prophetx') return 'pxcfb';
  if (lg === 'cbb' && b.book === 'prophetx') return 'pxcbb';
  if (lg === 'soccer' && b.book === 'prophetx') return 'pxsoccer';
  const props = legs.length > 0 && legs.every(L => L && L.who && !NV_TEAM_STATS.has(String(L.stat || '')));
  const ladder = props && legs.length >= 2 && new Set(legs.map(L => L.who + '|' + L.stat)).size === 1;
  if (lg === 'nba') return !props ? 'nbateam' : legs.some(L => ['stl', 'blk', 'stk'].includes(L.stat)) ? 'nbastk' : ladder ? 'ladder' : 'nba';
  if (lg === 'nfl') return ladder ? 'nflladder' : 'nfl';
  if (lg === 'nhl') return props ? 'nhl' : 'nhllines';
  return lg;
}
function nvExportBoards() {
  let n = 0;
  for (const b of Object.values(nvLb().ledger)) {
    if (!b || b.via !== 'export' || b.book === 'kalshi' || (b.board && !b.boardGuess)) continue;
    const want = nvExportBoard(b);
    if (want && want !== b.board) { b.board = want; b.boardGuess = true; n++; }
  }
  return n;
}
if (nvExportBoards()) nvLedgerSave();   // the ones brought in before this
// When a combo of Kalshi's history was bought: its first buy in the account's fills (kalshi_api.settled_legs, the
// combos settled in the last 12 days), in ms, or null.
// What a settled Kalshi market paid the account: its revenue at settlement, and a dollar for each Yes and No contract
// held together (12-17: a combo bought on Yes and then on No, $1,324.53 in, settled with no revenue, read as a loss of
// it all, where Pikkit has -$18.37: Kalshi nets a Yes and a No to a dollar when the second side is bought, so that
// dollar is paid then, not at settlement).
const nvKPaid = h => (Number(h && h.revenue) || 0) + Math.min(Number(h && h.yes) || 0, Number(h && h.no) || 0);
const nvBought = h => (Array.isArray(h && h.buys) && h.buys.length && h.buys[0][0] > 0 ? h.buys[0][0] * 1000 : null);
function nvLedgerBackfill() {
  const env = nvLbEnv();
  if (env === null) return Promise.resolve({ error: 'your Kalshi key can\'t be read: add it again on the Group page' });
  if (nvLb().backfilling || !NV_KALSHI_ON) return Promise.resolve({ error: NV_KALSHI_ON ? 'already reading' : 'the Kalshi boards are off' });
  nvLb().backfilling = true;
  return new Promise(done => {
    nvPyFile([NV_KALSHI_PY, '--settlements', '--legs'], { timeout: 150 * 1000, maxBuffer: 64 << 20, env }, (e, out, err) => {
      nvLb().backfilling = false;
      let list = null;
      try { list = JSON.parse(String(out).trim().split('\n').pop()); } catch (_) { /* said below */ }
      if (!Array.isArray(list)) return done({ error: String(err || (e && e.message) || 'no answer').trim().split('\n').pop().slice(0, 200) });
      const have = new Set(Object.values(nvLb().ledger).filter(b => b.ticker && b.via !== 'history').map(b => b.ticker));
      const haveLegs = new Set(Object.values(nvLb().ledger).filter(b => b.legkey && b.via !== 'history' && b.book === 'kalshi').map(b => b.legkey));   // kept with no ticker: known by its markets
      let n = 0;
      const notSgp = [], outside = [];
      // (a combo let go below, as the tool's bet, is kept outside it: Bet history counts it)
      const keepOut = (h, why) => { const stake = Math.round(((h.cost || 0) + (h.fees || 0)) * 100) / 100; if (!(stake > 0)) return;
        if (!(Array.isArray(h.legs) && h.legs.length) && nvLb().others['ks:' + h.ticker]) return;   // (its legs not read this time: kept as it was)
        const at = nvBought(h) || (nvLb().others['ks:' + h.ticker] || {}).at || (h.at ? h.at * 1000 : Date.now()), legs = (Array.isArray(h.legs) ? h.legs : []).map(L => ({ text: String(L.id || ''), stat: '', side: L.side === 'no' ? 'under' : 'over' }));
        const pnl = Math.round((nvKPaid(h) - stake) * 100) / 100, both = h.no > 0, no = both && !(h.yes > 0);   // (No held too, a hedge: the dollars in and out are the account's, its price none)
        outside.push({ id: 'ks:' + h.ticker, outside: why, book: 'kalshi', lg: legs.length ? nvKLgOf(h.legs.map(L => L.id)) : '', at, stake, x: no ? Math.round(h.no / stake * 10000) / 10000 : both ? null : Math.round(h.yes / stake * 10000) / 10000,
          res: both ? (pnl > 0.005 ? 'won' : pnl < -0.005 ? 'lost' : 'void') : nvKRes(h).res, pnl, label: String(h.title || h.ticker), legs, src: 'kalshi', settled: h.at ? h.at * 1000 : undefined }); };
      // A combo the ledger has (the Bet button's buy, a note) that the account holds more of: bought again, on Kalshi's
      // app or with the button once more (Max, 12-17, Pikkit's 12-16 against Bet history's: a combo with $499.96 in on
      // Kalshi and $249.98 in the ledger). The rest is kept outside the tool, so Bet history's dollars in and result on
      // the combo are the account's: what Kalshi took less the ledger's stakes, what it paid less the ledger's results.
      const rest = [], restGone = [], restWait = [], fixed = [];
      const keepRest = (h, mine) => {
        // A bet cashed out is closed at what it sold for (nvKalshiSold), and a row with nothing held says nothing of how a
        // bet went: this wrote over the sale with won or lost, and the sale's other side counted as more staked (12-22).
        if (mine.some(b => b.res === 'sold') || !(h.yes > 0 || h.no > 0)) return;
        const id = 'ks+:' + h.ticker, C = Math.round(((h.cost || 0) + (h.fees || 0)) * 100) / 100, S = mine.reduce((a, b) => a + (b.stake || 0), 0);
        // One bet of the ledger's on the combo: it takes the account's dollars in, price and result (Max, 12-17: "Overwrite
        // any odds and amount that match legs"); what it was kept with stays as stake0, x0. Its fair value stays.
        if (mine.length === 1 && C > 0) {
          const b = mine[0], paid = nvKPaid(h), x = h.no > 0 ? null : h.yes > 0 ? Math.round(h.yes / C * 10000) / 10000 : null;
          const res = h.no > 0 ? (paid - C > 0.005 ? 'won' : paid - C < -0.005 ? 'lost' : 'void') : nvKRes(h).res, pnl = Math.round((paid - C) * 100) / 100;
          if (b.stake !== C || (x && b.x !== x) || b.res !== res || b.pnl !== pnl) {
            if (b.stake0 === undefined) { b.stake0 = b.stake; b.x0 = b.x; }
            fixed.push(String(h.ticker).slice(-12) + ' $' + b.stake + ' x' + b.x + ' → $' + C + ' x' + x + ' ' + res + ' ' + pnl);
            Object.assign(b, { stake: C, res, pnl, graded: 'kalshi', settled: b.settled || (h.at ? h.at * 1000 : Date.now()) }, x ? { x, contracts: h.yes } : {}, b.ticker ? {} : { ticker: h.ticker });
          }
          if (nvLb().others[id]) restGone.push(id);
          return;
        }
        // Several bets on the combo, one kept as a void: each read again (12-23: only a combo's one bet was put right).
        const r = nvKRes(h);
        if (!(h.no > 0) && r.v !== null) for (const b of mine) if (b.res === 'void' && b.graded === 'kalshi') {
          const was = b.pnl; nvKGrade(b, r);
          if (b.res !== 'void' || b.pnl !== was) fixed.push(String(h.ticker).slice(-12) + ' $' + b.stake + ' void ' + was + ' → ' + b.res + ' ' + b.pnl);
        }
        if (!(C - S > Math.max(1, 0.02 * C))) { if (nvLb().others[id]) restGone.push(id); return; }
        if (mine.some(b => !b.res || typeof b.pnl !== 'number')) { restWait.push(String(h.ticker).slice(-12)); return; }   // (the ledger's own not graded yet: next read)
        const stake = Math.round((C - S) * 100) / 100, pnl = Math.round((nvKPaid(h) - C - mine.reduce((a, b) => a + b.pnl, 0)) * 100) / 100;
        // (no bet of the ledger's with dollars on it, a flag alone: the whole combo, dated by its first buy)
        const last = mine.length ? Math.max(...mine.map(b => b.at || 0)) : (nvBought(h) || (h.at ? h.at * 1000 : Date.now())) - 61000, later = (Array.isArray(h.buys) ? h.buys : []).find(B => B[0] * 1000 > last + 60000);
        const won = pnl > 0.005, left = (h.yes || 0) - mine.reduce((a, b) => a + (b.contracts || 0), 0);
        const legs = (Array.isArray(h.legs) ? h.legs : []).map(L => ({ text: String(L.id || ''), stat: '', side: L.side === 'no' ? 'under' : 'over' }));
        rest.push({ id, outside: mine.length ? 'bought again on Kalshi' : 'on Kalshi, flagged with no dollars', book: 'kalshi', lg: (mine[0] && mine[0].lg) || (legs.length ? nvKLeague(String(h.legs[0].id || '')) : ''), at: later ? later[0] * 1000 : last, stake,
          x: won ? Math.round((1 + pnl / stake) * 10000) / 10000 : h.no > 0 || !(left > 0) ? null : Math.round(left / stake * 10000) / 10000,
          res: won ? 'won' : pnl < -0.005 ? 'lost' : 'void', pnl, label: String((mine[0] && mine[0].label) || h.title || h.ticker), player: (mine[0] && mine[0].player) || '', legs: (mine[0] && mine[0].legs) || legs, src: 'kalshi', starts: (mine[0] && mine[0].starts) || undefined, settled: h.at ? h.at * 1000 : undefined }); };
      // The ledger's own bets by combo, looked up for each settled one (1-2: the whole ledger was gone through for each, and held the server for up to 3 seconds)
      const own = new Map(), ownBet = b => b && b.via !== 'history' && b.book === 'kalshi' && b.stake > 0;
      for (const b of Object.values(nvLb().ledger)) if (ownBet(b)) for (const k of [b.ticker && 't|' + b.ticker, !b.ticker && b.legkey && 'l|' + b.legkey]) if (k) { const l = own.get(k); if (l) l.push(b); else own.set(k, [b]); }
      // Each combo settled in the last two days that the ledger does not have at the account's dollars, and what was made
      // of it, in the log (Max, 12-17: Pikkit had five of his Kalshi bets of 12-16 Bet history did not).
      const seen = [];
      let picd = null; const pics = () => picd || (picd = Object.values(nvLb().ledger).filter(o => o.via === 'export' && o.pic));   // (looked for once, not at every combo: 0.8 s at each restart)
      for (const h of list) {
        if (!h || !h.ticker) continue;
        if (!/^KXMVE/.test(String(h.ticker))) { if (nvKRes(h) && (h.yes > 0 || h.no > 0)) keepOut(h, 'single'); continue; }   // (Max, 1-1: "bring in all plays")
        if (!nvKRes(h)) continue;   // (settled, its result not in yet: the next read)
        const lk = Array.isArray(h.legs) && h.legs.length ? nvLegKey(h.legs) : '';
        if (have.has(h.ticker) || (lk && haveLegs.has(lk))) {
          // (the ledger's bets on this combo: by its ticker; by its legs only where the ledger has no bet with the ticker,
          // and then only bets kept with no ticker: one with another ticker is another combo's)
          keepRest(h, (own.get(have.has(h.ticker) ? 't|' + h.ticker : 'l|' + lk) || []).filter(b => ownBet(b) &&
            (have.has(h.ticker) ? b.ticker === h.ticker : !b.ticker && lk && b.legkey === lk)));
          if (!have.has(h.ticker)) delete nvLb().ledger['ks:' + h.ticker];
          continue;
        }
        if (nvLb().others['ks+:' + h.ticker]) restGone.push('ks+:' + h.ticker);
        // Held on both sides (Yes and No: a hedge), or on No alone: not the tool's bet, and kept outside it, as the
        // account has it (12-17: such a combo was left out of Bet history altogether, Pikkit counts it).
        if (h.no > 0) { if (nvLb().ledger['ks:' + h.ticker]) { delete nvLb().ledger['ks:' + h.ticker]; notSgp.push('ks:' + h.ticker); } keepOut(h, h.yes > 0 ? 'Yes and No both held' : 'the No side'); continue; }
        if (!(h.yes > 0)) continue;
        // Same-game combos only (Max, 12-3: "all of the tools bets should be SGPs. if they aren't, i dont want
        // them"): every leg on one event (the market ID's middle part: KXNFLRECYDS-25DEC04KCLAR-...), two or more.
        // (its legs not read this time, Kalshi's list and its archive both without it: one already kept stays as it is)
        if (!(Array.isArray(h.legs) && h.legs.length) && nvLb().ledger['ks:' + h.ticker]) continue;
        const evs = new Set((Array.isArray(h.legs) ? h.legs : []).map(L => String(L.id || '').split('-')[1] || '?'));
        if (!(Array.isArray(h.legs) && h.legs.length >= 2 && evs.size === 1 && !evs.has('?'))) { if (nvLb().ledger['ks:' + h.ticker]) { delete nvLb().ledger['ks:' + h.ticker]; notSgp.push('ks:' + h.ticker); } keepOut(h, 'not one game'); continue; }
        const stake = Math.round(((h.cost || 0) + (h.fees || 0)) * 100) / 100;
        if (!(stake > 0)) continue;
        const legs = (Array.isArray(h.legs) ? h.legs : []).map(L => {
          const t = String(L.id || '').split('-'), st = NV_KSTAT[t[0]] || NV_KLINE[t[0]] || t[0].replace(/^KX/, '').toLowerCase(), num = t[t.length - 1], under = L.side === 'no';
          return { text: (/^\d+$/.test(num) && NV_KSTAT[t[0]] ? (under ? 'under ' + num + ' ' : num + '+ ') : under ? 'no ' : '') + st, stat: st, side: under ? 'under' : 'over', line: /^\d+$/.test(num) ? Number(num) - 0.5 : null, p: null };
        });
        const res = nvKRes(h).res, settledAt = h.at ? h.at * 1000 : Date.now();
        // Dated when it was bought, as Pikkit and the Bet button's bets are (12-17: dated when it settled, a combo bet on
        // the 15th that settled after midnight counted on the 16th); the time of a combo settled before the buys were
        // read is kept, else when it settled.
        const was = nvLb().ledger['ks:' + h.ticker], at = nvBought(h) || (was && was.boughtAt) || settledAt;
        const lg_ = legs.length ? nvKLeague(String(h.legs[0].id || '')) : 'other';
        if (!NV_KEEP_KLG.has(lg_)) { if (nvLb().ledger['ks:' + h.ticker]) { delete nvLb().ledger['ks:' + h.ticker]; notSgp.push('ks:' + h.ticker); } keepOut(h, 'league ' + (lg_ || '?')); continue; }   // (the leagues the tool bets: NV_KEEP_KLG: Kalshi's NHL too)
        restGone.push('ks:' + h.ticker);   // (kept beside the ledger while it was open: nvHeldKeep)
        nvLb().ledger['ks:' + h.ticker] = { id: 'ks:' + h.ticker, book: 'kalshi', via: 'history', board: nvHistoryBoard(lg_, legs), lg: lg_, at,
          stake, x: Math.round(h.yes / stake * 10000) / 10000, p0: null, ticker: h.ticker, contracts: h.yes, key: '', player: '', team: '',
          label: String(h.title || legs.map(L => L.text).join(' · ') || h.ticker).slice(0, 200), words: nvWordsOnly(nvAcctWords('kalshi', h)), starts: null, legs, r: null, rough: false, row: null,
          res, pnl: Math.round(((h.revenue || 0) - stake) * 100) / 100, settled: settledAt, boughtAt: at !== settledAt ? at : undefined, graded: 'kalshi' };
        // A picture's bet that is this combo, kept as Novig's because the account could not be read when the picture
        // was (nvLedgerPicture leaves out what is held on Kalshi): the same legs and dollars, kept once, as Kalshi's.
        const parts = legs.map(nvLegPart).sort().join(',');
        for (const o of pics()) if (nvLb().ledger[o.id] === o && Math.abs(o.at - at) < 4 * 86400000 && nvNear(o.stake, stake) <= 0.08 && o.legs.map(nvLegPart).sort().join(',') === parts) { delete nvLb().ledger[o.id]; break; }
        n++;
      }
      if (notSgp.length) { nvDbDrop(notSgp); nvLb().review.at = 0; console.log('[ledger] ' + notSgp.length + ' Kalshi history combos let go: not one game'); }
      // (a combo kept outside before, held on one side now, and the other way round: each kept once)
      for (const o of outside) if (nvLb().ledger[o.id] && nvLb().ledger[o.id].via === 'history') { delete nvLb().ledger[o.id]; notSgp.push(o.id); }
      nvOthersKeep(outside.concat(rest), restGone);
      if (fixed.length) { nvLb().review.at = 0; nvLedgerSave(); console.log('[ledger] Kalshi bets given the account\'s dollars, price and result: ' + fixed.join(', ')); }
      if (rest.length || restWait.length) console.log('[ledger] Kalshi combos bought again, the rest kept: ' + rest.map(r => String(r.id).slice(-12) + ' $' + r.stake + ' ' + r.res + ' ' + r.pnl + ' ' + new Date(r.at).toISOString().slice(5, 16)).join(', ') +
        (restWait.length ? ' · waiting on the ledger\'s result: ' + restWait.join(', ') : ''));
      if (n || notSgp.length) nvLedgerSave();
      console.log('[ledger] Kalshi history read: ' + list.length + ' settled markets, ' + n + ' combos kept');
      const said = () => { for (const h of list) {
        if (h && /^KXMVE/.test(String(h.ticker || '')) && h.at && Date.now() - h.at * 1000 < 2 * 86400000) {
          const lk = Array.isArray(h.legs) && h.legs.length ? nvLegKey(h.legs) : '', twin = lk && haveLegs.has(lk) ? Object.values(nvLb().ledger).find(b => b.legkey === lk && b.via !== 'history' && b.book === 'kalshi') : null;
          const btn = have.has(h.ticker) ? Object.values(nvLb().ledger).find(b => b.ticker === h.ticker && b.via !== 'history') : null;
          const C = (h.cost || 0) + (h.fees || 0);
          if (btn && Math.abs(btn.stake - C) <= Math.max(1, 0.02 * C)) continue;   // (the ledger's own at the account's dollars: nothing to say)
          seen.push(String(h.ticker).slice(-12) + ' $' + Math.round(((h.cost || 0) + (h.fees || 0)) * 100) / 100 + ' yes ' + h.yes + ' no ' + h.no + ' ' + (h.result || '?') + ' ' + new Date(h.at * 1000).toISOString().slice(5, 16) +
            ' legs ' + (Array.isArray(h.legs) ? h.legs.length : '?') + ' → ' + (btn ? 'the bet ' + btn.id + ' ($' + btn.stake + ', ' + new Date(btn.at).toISOString().slice(5, 16) + ')' : twin ? 'same legs as ' + twin.id + ' ($' + twin.stake + ', ' + new Date(twin.at).toISOString().slice(5, 16) + ')' : nvLb().ledger['ks:' + h.ticker] ? 'kept' : nvLb().others['ks:' + h.ticker] ? 'outside' : 'not kept'));
        }
      } };
      said();
      if (seen.length) console.log('[ledger] Kalshi combos settled in two days, not at the ledger\'s dollars: ' + seen.join(' | '));
      done({ settled: list.length, kept: n });
    });
  });
}
// The Polymarket account's bets (Max, 12-2: "Poly should just match Kalshi ... And pull my bets as well"):
// every combo it has bought and what became of it (scan_polymarket.py --history: the account's trades and
// settlements). A combo the ledger already has (the Bet button's buy, or an "I bet" note whose row carries the
// combo) is that bet, given its result here; any other is kept as one entry of the account's history (ps:),
// dollars in with the fee, contracts, and the result once it has settled. Read at most every ten minutes, the
// last 30 days of activity; the Bet history page's "Bring in the history" reads all of it.
function nvPolySync(full) {
  const env = nvLbEnv();
  if (nvLb().psync.busy || !nvLbPoly() || env === null || (!full && Date.now() - nvLb().psync.at < 10 * 60 * 1000)) return Promise.resolve({ error: nvLb().psync.busy ? 'already reading' : !nvLbPoly() ? (nvLb().owner ? 'Polymarket key not set on the server' : 'no Polymarket key of yours in the group') : null, skipped: true });
  nvLb().psync = { busy: true, at: Date.now() };
  const args = [PM_PY, '--history'].concat(full ? [] : ['--since', String(Math.floor(Date.now() / 1000) - 30 * 86400)]);
  return new Promise(done => {
    nvPyFile(args, { timeout: 180 * 1000, maxBuffer: 64 << 20, env }, (e, out, err) => {
      nvLb().psync.busy = false;
      let list = null;
      try { list = JSON.parse(String(out).trim().split('\n').pop()); } catch (_) { /* said below */ }
      if (!Array.isArray(list)) { const why = String(err || (e && e.message) || 'no answer').trim().split('\n').pop().slice(0, 200); console.log('[ledger] Polymarket history not read: ' + why); return done({ error: why }); }
      let graded = 0, kept = 0, same = 0;
      const res2 = h => (h.result === 'won' || h.result === 'lost' || h.result === 'void' ? h.result : null);
      const alone = [];
      for (const h of list) {
        if (h && h.single && h.ticker && h.result && h.cost > 0) {   // (a market that is no combo: Max, 1-1, "bring in all plays")
          const was = nvLb().others['ps:' + h.ticker], L = (h.legs || [])[0] || { id: h.ticker };
          alone.push({ id: 'ps:' + h.ticker, outside: 'single', book: 'polymarket', lg: nvPolyLg(h.legs), at: h.at ? h.at * 1000 : (was && was.at) || (h.settled ? h.settled * 1000 : Date.now()), stake: Math.round(h.cost * 100) / 100,
            x: h.part || !(h.contracts > 0) ? null : Math.round(h.contracts / h.cost * 10000) / 10000, res: h.result, pnl: Math.round((h.result === 'sold' ? Number(h.pnl) || 0 : (h.revenue || 0) - h.cost) * 100) / 100,
            label: nvPolyWords(L), legs: [{ text: nvPolyWords(L), stat: '', side: L.side === 'no' ? 'under' : 'over' }], src: 'polymarket', settled: h.settled ? h.settled * 1000 : undefined });
          continue;
        }
        if (!h || !/^(caoc|crossd)-/.test(String(h.ticker || ''))) continue;
        const legs = (Array.isArray(h.legs) ? h.legs : []).map(L => ({ text: L.stat ? String(L.text || L.id || '').slice(0, 80) : nvPolyWords(L), stat: String(L.stat || ''), side: L.side === 'no' ? 'under' : 'over',
          line: Number.isFinite(Number(L.line)) && L.line !== null ? Number(L.line) : null, p: null }));
        const lk = Array.isArray(h.legs) && h.legs.length ? nvLegKey(h.legs) : '';
        // the ledger's own bets on this combo: by its symbol, or (a note from before rows carried it) by its markets
        // (Max, 12-4: "Poly not auto grading"): by the legs too when the bet carries a symbol of its own, as Kalshi's
        // settlements match a bet by its markets (legkey) as well as its ticker
        const mine = Object.values(nvLb().ledger).filter(b => b && b.book === 'polymarket' && b.via !== 'history' && (b.combo === h.ticker || (lk && b.row && nvPolyLegKey(b.row) === lk)));
        const settled = res2(h), at = h.settled ? h.settled * 1000 : Date.now();
        if (mine.length) {
          if (nvLb().ledger['ps:' + h.ticker]) { delete nvLb().ledger['ps:' + h.ticker]; same++; }
          for (const b of mine) {
            if (!b.combo) b.combo = h.ticker;
            // The account is the record (Max, 12-4: graded by hand as the combos settled, so Polymarket's results,
            // a win among them, never landed): its result replaces a box-score or hand one. The export file's stands,
            // and so does a hand result on a combo sold before it settled (the account has no result for it).
            // A result the account gave before follows the account (Max, 12-4: "These did not void": the read gave
            // every settled combo Void; one it can no longer tell is taken off, not left wrong).
            const sold = h.sold > 0 && h.sold >= h.contracts - 1e-6;
            if (b.graded === 'polymarket' && b.res !== settled) {
              if (!settled) { delete b.res; delete b.pnl; delete b.settled; delete b.graded; graded++; continue; }
            } else if (b.res && b.graded !== 'box' && (b.graded !== 'hand' || sold || !settled)) continue;
            if (!settled) { if (sold && !b.gradeNote) b.gradeNote = 'sold on Polymarket before it settled: mark it by hand'; continue; }
            b.res = settled;
            b.pnl = settled === 'won' ? Math.round((b.stake * b.x - b.stake) * 100) / 100 : settled === 'lost' ? -b.stake : 0;
            b.settled = at; b.graded = 'polymarket'; delete b.gradeNote; graded++;
          }
          continue;
        }
        if (!(h.contracts > 0)) continue;   // a settlement whose buy is older than the read: the bet is kept already, or was never seen
        const stake = Math.round(((h.cost || 0) + (h.fees || 0)) * 100) / 100;
        if (!(stake > 0)) continue;
        const who = [...new Set((h.legs || []).map(L => L.player).filter(Boolean))];
        // NHL by its markets' slugs (aec-nhl-bos-tor-...): the script has no NHL stat words, so its legs carry none
        const nhl = (h.legs || []).some(L => /(^|-)nhl-/.test(String(L.id || '')));
        const lg = nhl ? 'nhl' : legs.some(L => ['pts', 'reb', 'ast', 'tpm', 'pra', 'stl', 'blk'].includes(L.stat)) ? 'nba' : legs.some(L => L.stat) ? 'nfl' : nvPolyLg(h.legs);
        const was = nvLb().ledger['ps:' + h.ticker];
        const e = { id: 'ps:' + h.ticker, book: 'polymarket', via: 'history', board: '', lg, at: h.at ? h.at * 1000 : Date.now(),
          stake, x: Math.round(h.contracts / stake * 10000) / 10000, p0: null, combo: h.ticker, contracts: h.contracts, key: '', player: who.join(' + '), team: '',
          label: String(((h.legs || []).some(L => L.said) && legs.map(L => L.text).join(' · ')) || h.title || legs.map(L => L.text).join(' · ') || h.ticker).slice(0, 200), words: nvWordsOnly(nvAcctWords('polymarket', h)), starts: null, legs, r: null, rough: false, row: null };
        if (settled) Object.assign(e, { res: settled, pnl: Math.round(((h.revenue || 0) - stake) * 100) / 100, settled: at, graded: 'polymarket' });
        else if (h.sold > 0 && h.sold >= h.contracts - 1e-6) e.gradeNote = 'sold on Polymarket before it settled: mark it by hand';
        if (was) { for (const k of ['xid', 'noted']) if (was[k] !== undefined) e[k] = was[k]; if (was.res && was.graded !== 'polymarket' && !e.res) Object.assign(e, { res: was.res, pnl: was.pnl, settled: was.settled, graded: was.graded }); }
        else {
          // A bet of a tracker's export that is this combo: the account is the record, the file's entry is folded into it.
          const twin = Object.values(nvLb().ledger).filter(o => o.via === 'export' && o.book === 'polymarket' && nvSameBet(o, e)).sort((p, q) => Math.abs(p.at - e.at) - Math.abs(q.at - e.at))[0];
          if (twin) { e.xid = twin.xid; delete nvLb().ledger[twin.id]; }
        }
        if (JSON.stringify(was) !== JSON.stringify(e)) { nvLb().ledger[e.id] = e; kept++; }
      }
      if (graded || kept || same) nvLedgerSave();
      nvOthersKeep(alone);
      console.log('[ledger] Polymarket history read: ' + list.length + ' combos, ' + graded + ' bets given a result, ' + kept + ' kept from the account' + (same ? ', ' + same + ' were bets already kept' : ''));
      done({ combos: list.length, graded, kept });
    });
  });
}
// Each bet's legs' own numbers off ESPN (boxScores.js: NBA, WNBA, NFL, college football and basketball, NHL; player
// props and game lines), for the review of the legs' fair values (Max, 12-3: "Fix #2"). No result is set here (Max,
// 12-3: "We don't need a grader ... everything is via api now"): the books' accounts give those.
const BOX = require('./boxScores');
const nvEtDay = BOX.etDay;

async function nvLedgerGrade() {
  if (nvLb().grading) return;
  const now = Date.now();
  const open = Object.values(nvLb().ledger).filter(b => !b.got && BOX.SPORT[b.lg] && b.starts && b.starts + 2 * 3600000 < now && b.starts > now - 10 * 86400000 && BOX.gradable(b.legs));
  if (!open.length) return;
  nvLb().grading = true;
  let n = 0;
  try {
    for (const b of open) {
      let g;
      try { g = await BOX.got(b.lg, { player: b.player, label: b.label, legs: b.legs, starts: b.starts }); } catch (e) { console.log('[ledger] box scores not read: ' + e.message); break; }
      if (g.got) { b.got = g.got; n++; }   // (not final yet, or nothing of it found: nothing)
    }
    if (n) { nvLedgerSave(); nvLb().review.at = 0; console.log('[ledger] ' + n + ' bet(s) given their legs\' box-score numbers'); }
  } catch (e) { console.log('[ledger] box scores stopped: ' + e.message); }
  nvLb().grading = false;
  return n;
}
// The scans' readings put on the bets (12-3: 1,800 of 2,300 bets had no fair value when bet, and 110 a close). Once
// a bet's game has started, its slip's readings in the database (by the legs, nvBetSig, or by its board's key, as
// nvDbNote keeps them) give it:
//   closeScan  the last reading before the start, its own book's where there is one: the fair value and the book's
//              price then. The same measure on every board; and the close (src 'scan') where the review gave none.
//   p0         where none was kept (an export's bet, Kalshi's history): the reading nearest before the bet, on its
//              own book where there is one, within six hours (p0src 'scan').
//   legs       each leg's fair value at the bet (L.p, psrc 'scan') and at the close (closeScan.legs), where a leg had none.
// A bet no sig finds is matched to the day's slips by its legs and players. Read once a bet (fill 2), an hour into its game.
// A bet's legs as Pikkit words them now, each with the fair value when bet it already had (p, psrc). A bet once settled has no
// board row (nvLedgerTrim), and the next sync wrote Pikkit's bare legs over it: 188 of the 198 settled bets with a fair value and
// none on their legs (Max, 12-22: "Fix the settled bets missing leg fairs too"). Other legs than before: Pikkit's as they are.
function nvLegsKept(had, legs) {
  const same = (a, b) => !!a && !!b && a.stat === b.stat && (a.line ?? null) === (b.line ?? null) && a.side === b.side && !(a.who && b.who && a.who !== b.who);
  if (!Array.isArray(had) || !Array.isArray(legs) || had.length !== legs.length || !legs.every((L, i) => same(had[i], L))) return legs;
  return legs.map((L, i) => (had[i].p > 0 && !(L.p > 0) ? Object.assign({}, L, { p: had[i].p }, had[i].psrc ? { psrc: had[i].psrc } : {}) : L));
}
// A bet's legs matched to a slip's legs (stat, line and side, a spread's line either way round): the slip's leg
// index of each of the bet's, or null where any is missing.
const nvLegK = L => { const st = BOX.canon(L.stat) || String(L.stat || ''); const ln = Number(L.line); return st + '|' + (st === 'cover' || st === 'h1cover' ? Math.abs(ln) : ['ml', 'h1ml'].includes(st) ? '' : ln) + '|' + (['cover', 'h1cover', 'ml', 'h1ml'].includes(st) ? '' : L.side === 'under' ? 'under' : 'over'); };
function nvLegOrder(betLegs, slipLegs) {
  if (!Array.isArray(betLegs) || !Array.isArray(slipLegs) || betLegs.length !== slipLegs.length || !betLegs.length) return null;
  const used = new Set(), out = betLegs.map(L => { const k = nvLegK(L), j = slipLegs.findIndex((M, x) => !used.has(x) && nvLegK(M) === k); if (j >= 0) used.add(j); return j; });
  return out.includes(-1) ? null : out;
}
// The players a bet or a slip names (nvBoxName's spelling): its player(s), and each leg's own "who"
const nvNamesOf = o => new Set([...String(o.player || '').split(' + '), ...(Array.isArray(o.legs) ? o.legs.map(L => L && L.who) : [])].filter(n => n && !String(n).includes(' @ ')).map(n => BOX.nm(n)));
// The day's slips that are a bet's: by its legs and players, or a game's lines by the slip's row. sure false: matched
// with the teams left out (nvGameSlipSame 'price'), the caller's to take only at the bet's price.
function nvSlipsOfBet(b, slips, days) {
  const m = nvSlipsOfBetAt(b, slips, days), F = m.hits.length ? null : nvForcedTotal(b.legs);
  return F ? nvSlipsOfBetAt(Object.assign({}, b, { legs: F }), slips, days) : m;
}
function nvSlipsOfBetAt(b, slips, days) {
  const mine = nvNamesOf(b), on = s => days.includes(s.day) && s.lg === b.lg;
  // (an NFL slip: by its game lines' teams too, which the legs' match leaves out: KC moneyline is not LAR's)
  const nfl = b.lg === 'nfl' ? nvNflSig(b) : '';
  const same = slips.filter(s => on(s) && nvLegOrder(b.legs, s.legs) && (!nfl || !nvNflSig(s) || nvNflSig(s) === nfl));
  // a slip naming players: every one of them is the bet's; a slip of game lines only: taken only where it is the one such slip with these legs
  let hits = same.filter(s => { const theirs = nvNamesOf(s); return theirs.size > 0 && [...theirs].every(n => mine.has(n)); });
  if (!hits.length) { const games = same.filter(s => nvNamesOf(s).size === 0); hits = new Set(games.map(s => s.sig)).size === 1 ? games : []; }
  // A game's lines from Pikkit ("CAR · Moneyline", "Under 2.5 · Team Total - LA", "MORE · 1st Half Moneyline"):
  // by the slip's row, as My bets and the flags match them (nvGameSlipSame), every book's slip of those legs.
  if (!hits.length && NV_GAME_LG.has(b.lg) && b.legs.every(L => L && L.pick)) {
    const g = slips.filter(s => on(s) && s.row && nvGameSlipSame(s.row, b.legs));
    const sure = g.filter(s => nvGameSlipSame(s.row, b.legs) === true);
    return { hits: sure.length ? sure : g, sure: sure.length > 0 };
  }
  return { hits, sure: true };
}
// A bet with no start time (Max, 12-20: "see why they don't have closing FVs. They should for everything"). Pikkit
// gives a pick's start only before the game; a bet it first shows after that (its sync is asked for, and paced) has
// none, and so do Kalshi's and Polymarket's history bets. With none, nothing below looked the bet up: 245 of his 498
// Pikkit bets in 14 days had no fair value when bet and no close. The start is the bet's slip's: the scans' slips
// of its league on the days from the bet on (three; a week for football), matched as below, surely only, the first
// game after the bet. Tried every 20 minutes, eight times.
async function nvLedgerStarts(now) {
  const lone = Object.values(nvLb().ledger).filter(b => b && !b.starts && b.at > now - 6 * 86400000 && b.at < now - 60000 && b.lg &&
    Array.isArray(b.legs) && b.legs.length && !(b.startTry > now - 20 * 60000) && (b.startTries || 0) < 8).slice(0, 300);
  if (!lone.length) return 0;
  const daysOf = b => { const out = []; for (let i = 0; i <= (b.lg === 'nfl' || b.lg === 'cfb' ? 7 : 3); i++) { const d = nvEtDay(b.at + i * 86400000); if (!out.includes(d)) out.push(d); } return out; };
  const slips = await SCAN_DB.slipsOn([...new Set(lone.flatMap(daysOf))], [...new Set(lone.map(b => b.lg))]);
  let n = 0;
  const pause = nvPieces();   // (300 bets, each against days of slips)
  for (const b of lone) {
    const w = pause(); if (w) await w;
    b.startTry = now; b.startTries = (b.startTries || 0) + 1;
    const m = nvSlipsOfBet(b, slips, daysOf(b));
    const at = m.sure ? m.hits.map(s => Number(s.starts)).filter(t => t > b.at - 3600000).sort((p, q) => p - q)[0] : 0;
    if (!(at > 0)) continue;
    b.starts = at; b.startsSrc = 'scan'; delete b.startTry; delete b.startTries;
    if (b.fill === 2) delete b.fill;
    n++;
  }
  nvLedgerSave();
  if (n) console.log('[ledger] ' + n + ' bet(s) with no start time given their slip\'s (of ' + lone.length + ' looked up)');
  return n;
}
async function nvLedgerFill() {
  if (!SCAN_DB.on || nvLb().filling) return;
  const now = Date.now();
  nvLb().filling = true;
  try { await nvLedgerStarts(now); } catch (e) { console.log('[ledger] start times not looked up: ' + e.message); }
  nvLb().filling = false;
  // (fill 2: the legs' fair values with them, and a bet matched by its legs where no sig of a scan's is its own)
  // An open bet with no fair value when bet (a Pikkit bet of any kind: NFL, a game line, two players; Max, 12-3:
  // "Yes. All sorts") is looked up too, for that alone, every few minutes for its first hour or until one is found:
  // its close waits for its game.
  const isDone = b => b.starts + 3600000 < now;
  // (12-15, Max, seven open bets with "no fair value kept when bet": "Can you guess when I placed them? Match with closest
  // bet on database ... Combo of bet time and odds". A bet with no fair value is looked up once more by the rules below,
  // its tries and its done mark put back: fillv 3.)
  for (const b of Object.values(nvLb().ledger)) if (b && !(b.fillv >= 3) && !(b.p0 > 0) && b.starts > now - 5 * 86400000) { b.fillv = 3; b.p0tries = 0; delete b.p0try; if (b.fill === 2) delete b.fill; }
  // (12-20: a Pikkit bet of a game's lines given another game's slip's fair value, above nvGameSlipSame's `known`: fillv 4.
  // Then one given a fair value with none on its legs, a game's lines never matched leg for leg, so My bets could not
  // say which leg moved: fillv 5. Each such bet's looked-up fair value, r and close are dropped and looked up again.)
  for (const b of Object.values(nvLb().ledger)) {
    if (!b || b.fillv === 5 || !(b.starts > now - 5 * 86400000)) continue;
    if (b.p0src === 'scan' && b.via === 'export' && !b.row && Array.isArray(b.legs) && b.legs.length && (b.fillv !== 4 ? NV_GAME_LG.has(b.lg) && b.legs.every(L => L && L.pick) : b.legs.some(L => !(L && L.p > 0)))) {
      delete b.p0; delete b.p0at; delete b.p0src; delete b.p0guess; delete b.r; delete b.closeScan;
      if (b.close && b.close.src === 'scan') delete b.close;
      for (const L of b.legs) if (L.psrc === 'scan') { L.p = null; delete L.psrc; }
      b.p0tries = 0; delete b.p0try; if (b.fill === 2) delete b.fill;
    }
    b.fillv = 5;
  }
  // (12-22, Max, of ASU TT o20.5 · WASH TT o30.5 · o51.5, +12.1% when bet and -0.9% now: "Why doesn't it show why the EV went
  // down". A bet of a game's lines that has its board's row is found by the row's key, not by its legs, and its legs were
  // left with no fair value. An open one with a leg still without is looked up again, its fair value kept meanwhile.)
  const bare = b => b.p0src === 'scan' && b.via === 'export' && !!b.row && Array.isArray(b.legs) && b.legs.length > 0 && b.legs.every(L => L && L.pick) && b.legs.some(L => !(L.p > 0));
  // (its tries put back once: the o50.5 bet of that game had used its 15 before it had a fair value at all)
  for (const b of Object.values(nvLb().ledger)) if (b && !b.bareAgain && bare(b)) { b.bareAgain = true; b.p0tries = 0; delete b.p0try; }
  const want = Object.values(nvLb().ledger).filter(b => b && b.starts && b.at && b.starts > now - 5 * 86400000 && (isDone(b)
    ? b.fill !== 2
    : !b.res && (!(b.p0 > 0) || bare(b) || (b.dummy && b.via === 'export' && !(b.x > 1))) && b.at < now - 60000 && b.at > now - 3 * 86400000 && !(b.p0try > now - 4 * 60000) && (b.p0tries || 0) < 15));
  if (!want.length) return;
  nvLb().filling = true;
  try {
    const sigsOf = b => [nvBetSig(b), b.key && b.board ? nvBookOf(b.board) + ':' + b.board + ':' + b.key : ''].filter(Boolean);
    const sigs = [...new Set(want.flatMap(sigsOf))];
    // (to the start: a reading after the bet's time is a guess at it too, by its price: below)
    const from = Math.min(...want.map(b => Math.min(b.at, b.starts))) - 6 * 3600000, to = Math.max(...want.map(b => Math.min(b.starts, now)));
    const all = sigs.length ? await SCAN_DB.readings(sigs, from, to) : [];
    const bySig = new Map(), bySlip = new Map();
    for (const o of all) { (bySig.get(o.sig) || bySig.set(o.sig, []).get(o.sig)).push(o); }
    // the bets no sig found: the day's slips of their leagues, matched by the legs and the players (a Pikkit or export
    // bet of a game line, a two-player slip, an NFL slip: kept under its board's key, which the bet does not have)
    const lost = want.filter(b => !sigsOf(b).some(k => bySig.has(k)) && Array.isArray(b.legs) && b.legs.length);
    const slipOf = new Map(), slipLegs = new Map(), slipRow = new Map(), byPrice = new Set();   // byPrice: a slip matched with its teams left out, taken only at the bet's price
    if (lost.length) {
      const days = [...new Set(lost.map(b => nvEtDay(b.starts)))], lgs = [...new Set(lost.map(b => b.lg).filter(Boolean))];
      const slips = await SCAN_DB.slipsOn(days, lgs);
      for (const b of lost) {
        const m = nvSlipsOfBet(b, slips, [nvEtDay(b.starts)]), hits = m.hits;
        if (!m.sure) for (const s of hits) byPrice.add(s.id);
        if (hits.length) { slipOf.set(b.id, hits.map(s => s.id)); for (const s of hits) { slipLegs.set(s.id, s.legs); if (s.row) slipRow.set(s.id, s.row); } }
      }
      const ids = [...new Set([...slipOf.values()].flat())];
      for (const o of ids.length ? await SCAN_DB.readingsOf(ids, from, to) : []) (bySlip.get(o.slip) || bySlip.set(o.slip, []).get(o.slip)).push(o);
    }
    let n = 0, got = 0;
    for (const b of want) {
      const obs = [...sigsOf(b).flatMap(k => bySig.get(k) || []), ...(slipOf.get(b.id) || []).flatMap(id => bySlip.get(id) || [])]
        .filter(o => o.p > 0 && o.p < 1 && (Math.abs(o.at - b.starts) < 12 * 3600000 || (o.at <= b.at + 5 * 60000 && o.at >= b.at - 6 * 3600000)))   // (an NFL bet is made days before)
        .filter(o => !byPrice.has(o.slip) || nvNearX(o.x, b));
      const mine = list => (list.some(o => o.book === b.book) ? list.filter(o => o.book === b.book) : list);
      // a reading's legs' fair values in the bet's legs' order (the slip's legs, where the reading came by the slip; by the
      // bet's own board row where it came by that row's key: the same legs in the same order)
      const legsP = o => { if (!Array.isArray(o.legs_p)) return null; const sl = slipLegs.get(o.slip) || (Array.isArray(o.legs) ? o.legs : null), sr = slipRow.get(o.slip) || (o.sig && b.key && b.row && o.sig === nvBookOf(b.board) + ':' + b.board + ':' + b.key ? b.row : null); const ord = sl ? (sr && b.legs.every(L => L && L.pick) && (nvGameLegOrder(sr, b.legs) || nvGameLegOrder(sr, nvForcedTotal(b.legs)))) || nvLegOrder(b.legs, sl) : b.legs.map((_, i) => i); return ord ? ord.map(j => (o.legs_p[j] > 0 ? o.legs_p[j] : null)) : null; };
      const done = isDone(b);
      const pre = done && mine(obs.filter(o => o.at <= b.starts)).sort((p, q) => q.at - p.at)[0];
      if (pre) {
        b.closeScan = { p: pre.p, x: pre.x || null, at: pre.at, board: pre.board, legs: legsP(pre) || undefined };
        if (!b.close || b.close.src === 'scan') b.close = { p: pre.p, at: pre.at, x: pre.x || null, src: 'scan', legs: legsP(pre) || undefined };
      }
      // when bet: the reading nearest before it (a Pikkit bet's time is when Pikkit saw it, seconds to minutes after: close enough).
      // With none there, a guess at when it was bet (Max, 12-15: "Combo of bet time and odds"): of the slip's readings
      // before its start, the one nearest the bet in time and in price together, 3% off the bet's price weighed as an hour.
      let at0 = mine(obs.filter(o => o.at <= b.at + 5 * 60000 && o.at >= b.at - 6 * 3600000)).sort((p, q) => q.at - p.at)[0];
      let guess = false;
      if (!at0) {
        const xs = b.dummy && !(b.x > 1) ? [] : [b.x, b.rawX].filter(v => v > 1);   // (a dummy leg's price is no slip's)
        const off = o => (o.x > 1 && xs.length ? Math.min(...xs.map(v => Math.abs(Math.log(o.x / v)))) / 0.03 : 3) + Math.abs(o.at - b.at) / 3600000;
        at0 = mine(obs.filter(o => o.at <= b.starts)).sort((p, q) => off(p) - off(q))[0];
        guess = !!at0;
      }
      // (a dummy leg beside it: the parlay's own price on that book, the reading nearest the bet within the hour)
      if (b.dummy && b.via === 'export' && !(b.xOwn > 1)) {
        const o = obs.filter(o => o.book === b.book && o.x > 1 && Math.abs(o.at - b.at) <= 3600000 && o.at <= b.starts).sort((p, q) => Math.abs(p.at - b.at) - Math.abs(q.at - b.at))[0];
        if (o) { b.xOwn = o.x; nvDummyOn(b, b.dummy, b.xAll); }
      }
      if (at0) {
        if (!(b.p0 > 0) || b.p0src === 'scan') { b.p0 = at0.p; b.p0at = at0.at; b.p0src = 'scan'; if (guess) b.p0guess = true; else delete b.p0guess; }
        const lp = legsP(at0);
        if (lp && Array.isArray(b.legs)) b.legs.forEach((L, i) => { if (!(L.p > 0) && lp[i]) { L.p = lp[i]; L.psrc = 'scan'; } });
        if (!b.r && Number.isFinite(at0.r)) b.r = at0.r;
      }
      if (!done) { b.p0try = now; b.p0tries = (b.p0tries || 0) + 1; if (at0) got++; n++; continue; }
      if (obs.length) got++;
      b.fill = 2; b.filled = obs.length ? now : 'none';
      n++;
    }
    if (n) { nvLedgerSave(); console.log('[ledger] ' + n + ' bet(s) looked up in the scans\' readings: ' + got + ' found (' + slipOf.size + ' by their legs)'); }
  } catch (e) { console.log('[ledger] the scans\' readings not read: ' + e.message); }
  nvLb().filling = false;
}
// The settled bets that lost their legs' fair values (nvLegsKept), given them back off the scans; p0, the EV and the close are
// not touched. In turn (Max, 12-22: "fill in the 35 still blank ones"):
//   1. the very reading the bet's own fair value came from (its time and its chance): psrc 'scan';
//   2. another reading of the same slip, the nearest in time, whose legs come to the bet's chance within 0.4 points: 'near';
//   3. the slip's legs as first scanned, where they do (readings before 12-3 kept no legs): 'near'.
// Legs that could not make the bet's chance are never taken. A bet priced off its legs' kept fairs (p0src 'seen') takes those
// again, where they come to its chance. Three tries a bet (the database may not answer); legv 2: tried again by these rules.
// The order: until 12-22 a reading's legs were in its own board's order, not the stored one. Of 72,540 readings where the two
// can be told apart by the legs as first scanned, 72,405 are in the stored order; one that reads the other way round is not taken.
const NV_LEGS_ORDERED = Date.parse('2026-12-22T04:15:00Z');
const nvLegsFit = (ps, p0) => ps.every(p => p > 0 && p < 1) && p0 <= Math.min(...ps) + 0.01 && p0 >= ps.reduce((a, p) => a + p, 0) - (ps.length - 1) - 0.01;
const nvLegsTurned = (ps, legs) => ps.length === 2 && legs.every(L => L.p > 0) && Math.abs(ps[0] - legs[1].p) + Math.abs(ps[1] - legs[0].p) + 0.06 < Math.abs(ps[0] - legs[0].p) + Math.abs(ps[1] - legs[1].p);
// A bet's legs on a slip's where the two word a stat their own way (Pikkit's "Over 4.5 · AUX Team Total Corners", a 1H moneyline):
// the same stat first, then the only leg left of that line and side, then a moneyline with the one moneyline left.
function nvLegOrderLoose(betLegs, slipLegs) {
  if (!Array.isArray(betLegs) || !Array.isArray(slipLegs) || betLegs.length !== slipLegs.length || !betLegs.length) return null;
  const out = betLegs.map(() => -1), used = new Set(), num = v => (v === null || v === undefined || v === '' ? null : Number(v)), side = L => (L.side === 'under' ? 'under' : 'over');
  const pass = same => betLegs.forEach((L, i) => {
    if (out[i] >= 0) return;
    const c = slipLegs.map((M, x) => x).filter(x => !used.has(x) && same(L, slipLegs[x])), rivals = betLegs.filter((K, k) => out[k] < 0 && k !== i && c.some(x => same(K, slipLegs[x])));
    if (c.length === 1 && !rivals.length) { out[i] = c[0]; used.add(c[0]); }
  });
  const ml = L => /^(ml|h1ml|win|h1win|moneyline)$/.test(String(L.stat || ''));
  pass((L, M) => nvLegK(L) === nvLegK(M));
  pass((L, M) => !ml(L) && !ml(M) && num(L.line) !== null && num(L.line) === num(M.line) && side(L) === side(M));
  pass((L, M) => ml(L) && ml(M));
  return out.includes(-1) ? null : out;
}
async function nvLedgerLegs() {
  const L0 = nvLb();
  if (!SCAN_DB.on || L0.legging) return 0;
  const lost = b => b && b.res && b.via === 'export' && b.p0 > 0 && b.p0at && b.starts && Array.isArray(b.legs) && b.legs.length > 0 && b.legs.every(L => L && !(L.p > 0));
  for (const b of Object.values(L0.ledger)) if (lost(b) && b.legv !== 2) { b.legv = 2; delete b.legTries; }
  const want = Object.values(L0.ledger).filter(b => lost(b) && !((b.legTries || 0) >= 3));
  if (!want.length) return 0;
  L0.legging = true;
  let n = 0;
  const put = (b, ps, src) => { b.legs = b.legs.map((L, i) => Object.assign({}, L, { p: ps[i], psrc: src })); delete b.legTries; n++; };
  try {
    const by = new Map();
    for (const b of want) { b.legTries = (b.legTries || 0) + 1; const k = nvEtDay(b.starts) + '|' + b.lg; (by.get(k) || by.set(k, []).get(k)).push(b); }
    for (const [k, list] of by) {
      const [day, lg] = k.split('|');
      for (const b of list.filter(b => b.p0src === 'seen')) {
        const a = nvPriceAsk(b);
        if (!a || !a.legs.every(L => L.player) || !Number.isFinite(b.r)) continue;
        const keys = a.legs.map(L => LEG_FAIR.legKey('nba', { stat: L.stat, line: L.line }, { player: L.player }, 0)), K = await SCAN_DB.depthAt(keys, b.at);
        if (!keys.every(x => K[x])) continue;
        const ps = a.legs.map((L, i) => (L.side === 'under' ? 1 - K[keys[i]].p : K[keys[i]].p));
        if (Math.abs(LEG_FAIR.joint(b.r, ps[0], ps[1]) - b.p0) <= 0.004) put(b, ps, 'seen');
      }
      const scan = list.filter(b => b.p0src !== 'seen');
      if (!scan.length) continue;
      const slips = await SCAN_DB.slipsOn([day], [lg]);
      for (const b of scan) {
        const pick = b.legs.every(L => L.pick), mine = nvNamesOf(b), known = !!b.game || b.legs.some(L => Array.isArray(L.codes));
        const order = s => (s.row && pick && (nvGameLegOrder(s.row, b.legs) || nvGameLegOrder(s.row, nvForcedTotal(b.legs)))) || nvLegOrder(b.legs, s.legs) || nvLegOrderLoose(b.legs, s.legs);
        const legsOf = (s, ps) => { const o = Array.isArray(ps) && ps.length === s.legs.length ? order(s) : null, q = o && o.map(j => ps[j]); return q && nvLegsFit(q, b.p0) ? q : null; };
        // the slips that are the bet's, surely; then those of its lines and players (a game's lines alone only where the bet
        // does not say its game: another game's slip is never one), taken only by the bet's own reading
        const m = nvSlipsOfBet(b, slips, [day]), sure = new Map([...(m.sure ? m.hits : []), ...(b.key && b.board ? slips.filter(s => s.sig === nvBookOf(b.board) + ':' + b.board + ':' + b.key) : [])].map(s => [s.id, s]));
        const maybe = new Map(slips.filter(s => !sure.has(s.id) && [...nvNamesOf(s)].every(x => mine.has(x)) && nvLegOrderLoose(b.legs, s.legs) && (nvNamesOf(s).size > 0 || !known)).map(s => [s.id, s]));
        const all = new Map([...sure, ...maybe]), got = [];
        const reads = all.size ? await SCAN_DB.readingsOf([...all.keys()], b.p0at - 1000, b.p0at + 1000) : [];
        for (const o of reads) {
          const s = all.get(o.slip);
          if (!s || Math.abs(o.at - b.p0at) > 5 || Math.abs(o.p - b.p0) > 0.0006 || (o.at < NV_LEGS_ORDERED && Array.isArray(o.legs_p) && nvLegsTurned(o.legs_p, s.legs))) continue;
          const ps = legsOf(s, o.legs_p);
          if (ps) got.push({ ps, sure: sure.has(s.id) });
        }
        // (two other slips' readings at that very time and chance, with other legs: neither)
        const own = got.find(g => g.sure) || (got.length && got.every(g => String(g.ps) === String(got[0].ps)) ? got[0] : null);
        if (own) { put(b, own.ps, 'scan'); continue; }
        const makes = (ps, p) => (ps.length === 2 && Number.isFinite(b.r) ? Math.abs(LEG_FAIR.joint(b.r, ps[0], ps[1]) - b.p0) <= 0.004 : p > 0 && Math.abs(p - b.p0) <= 0.004);
        const near = sure.size ? (await SCAN_DB.readingsOf([...sure.keys()], b.p0at - 12 * 3600000, Math.min(b.starts, b.p0at + 12 * 3600000))).sort((p, q) => Math.abs(p.at - b.p0at) - Math.abs(q.at - b.p0at)) : [];
        let ps = null;
        for (const o of near) { const s = sure.get(o.slip), q = s && !(Array.isArray(o.legs_p) && o.at < NV_LEGS_ORDERED && nvLegsTurned(o.legs_p, s.legs)) && legsOf(s, o.legs_p); if (q && makes(q, o.p)) { ps = q; break; } }
        if (!ps) for (const s of sure.values()) { const q = legsOf(s, s.legs.map(L => L.p)); if (q && q.length === 2 && makes(q)) { ps = q; break; } }
        if (ps) { put(b, ps, 'near'); continue; }
        console.log('[ledger] no legs\' fair values for ' + b.id + ' (' + String(b.label || '').slice(0, 80) + ', ' + b.p0 + '): ' + sure.size + ' slip(s) its own, ' + maybe.size + ' of its lines, ' + reads.filter(o => Math.abs(o.at - b.p0at) <= 5).length + ' reading(s) then' +
          near.slice(0, 1).map(o => ', nearest ' + JSON.stringify([o.p, o.r, o.legs_p])).join('') + [...sure.values()].slice(0, 1).map(s => ', first scanned ' + JSON.stringify(s.legs.map(L => [L.stat, L.line, L.p]))).join(''));
      }
    }
  } catch (e) { console.log('[ledger] settled bets\' legs not looked up: ' + e.message); }
  L0.legging = false;
  nvLedgerSave();
  console.log('[ledger] settled bets with no fair value on their legs: ' + n + ' of ' + want.length + ' given them back');
  return n;
}
if (NV_LEDGER_FILE) {
  // every book: the owner's and each member's (nvLbEach)
  setInterval(() => nvLbEach(() => {
    // (a bet of an export file that had no slip on a board when the file was read: looked for again while it is open)
    let n = 0;
    for (const b of Object.values(nvLb().ledger)) if (nvExportAttach(b)) n++;
    if (n) nvLedgerSave();
    nvExportPriceSoon();
    nvLedgerClose().catch(() => {});
    nvLedgerFill().catch(() => {});   // (an open bet's fair value when bet, from the scans' readings)
  }), 4 * 60 * 1000).unref();
  const nvLedgerResults = () => nvLbEach(() => { nvLedgerSettle(false); nvPolySync(false); nvLedgerGrade().catch(() => {}); nvLedgerFill().catch(() => {}); nvLedgerLegs().catch(() => {}); nvLedgerTrim(); });
  setInterval(nvLedgerResults, 30 * 60 * 1000).unref();
  // Each night, every Kalshi "I bet" note against the account (nvKalshiUnbet): once a day, in the hour after NV_KRECON_HOUR.
  let nvReconDay = '';
  setInterval(() => { const d = new Date(); if (d.getUTCHours() !== NV_KRECON_HOUR || nvReconDay === d.toISOString().slice(0, 10)) return; nvReconDay = d.toISOString().slice(0, 10); nvLbEach(() => { nvLedgerSettle(true, true); }); }, 10 * 60 * 1000).unref();
  // ... and a minute after start: on a day of many deploys the half hour never came round, and no bet got its result (12-1).
  setTimeout(nvLedgerResults, 60 * 1000).unref();
}
// The row kept with a bet is there to price its close. A day after the game (or once it has a result) it has no
// more use, and the ledger is written whole on every change: it is dropped, the legs and numbers stay.
function nvLedgerTrim() {
  const now = Date.now();
  let n = 0;
  // DraftKings bets are dropped from the owner's ledger (Max, 12-8: "I don't need my old DK bets"; the DK board is
  // gone). His own: a group member's DraftKings bets stay theirs.
  const dk = nvLb().owner ? Object.entries(nvLb().ledger).filter(([, b]) => b && b.book === 'dk').map(([id]) => id) : [];
  for (const id of dk) delete nvLb().ledger[id];
  nvDbDrop(dk);   // and out of the database's copy (Postgres), whoever sent them there
  n += dk.length;
  for (const b of Object.values(nvLb().ledger)) if (b.row && (b.res || (b.starts ? b.starts : b.at) < now - 86400000)) { delete b.row; n++; }
  if (n) nvLedgerSave();
}
// The caller's own bets: the owner's, or a Kalshi group member's own (their book, which nvLbRoute put the request in).
const nvLedgerAuth = (req, res) => {
  const a = nvBetsAuth(req, res) && nvKalshiAuth(req, res);
  if (!a) return false;
  if (nvLb() !== nvLbFor(a)) { res.status(500).json({ error: 'the request is not in your own bets: try again' }); return false; }
  return a;
};
// ---- The database (scanDb.js) ----
// Max, 12-2: "saving every scan into database and matching those up against bets and winners will help ... I want
// everyone to survive a rebuild. Make a database with all my bets." Every row a pass or a refresh prices, on any
// board, leaves a reading there (nvDbNote: its fair chance, its price, the other books' prices), under its slip:
// one player's own NBA props by the legs (nvBetSig, the same on every book, and what a bet is known by), any
// other slip by its board's own key. A slip is one a game day. NBA slips of one player's box-score stats get
// their result off ESPN's box scores once the game is over (nvDbGrade), bet or not: that is every slip the
// scanner ever showed, with the EV it showed and whether it won.
SCAN_DB.legWords(L => (L && typeof L === 'object' ? nvSigLeg(L) : ''));   // (each reading's legs_p in the stored slip's leg order)
function nvDbNote(league, row) {
  if (!SCAN_DB.on || !row || !Array.isArray(row.legs) || !row.legs.length) return;
  const p = nvRowP(row);
  if (!(p > 0 && p < 1)) return;
  const lg = NV_PY_LEAGUE(league), book = nvBookOf(league), starts = Number(row.starts) || 0, at = Math.round((row.at || Date.now() / 1000) * 1000);
  const legs = row.legs.map(L => ({ stat: L.stat, line: Number.isFinite(Number(L.line)) && L.line !== null && L.line !== '' ? Number(L.line) : null, side: nvLegSide(L), p: L.p, text: nvLegText(L), id: typeof L.id === 'string' ? L.id : undefined, src: typeof L.src === 'string' ? L.src : undefined, w: Number.isFinite(L.width) ? Math.round(L.width * 10000) / 10000 : undefined }));
  const own = lg === 'nba' && row.player && !String(row.player).includes(' + ') && !['mates', 'mate', 'game'].includes(row.kind);
  const sig = (own && nvBetSig({ player: row.player, legs })) || (row.key ? book + ':' + league + ':' + row.key : '');
  if (!sig) return;
  let kept = null;
  try { const t = JSON.stringify(row); if (t.length < 20000) kept = JSON.parse(t); } catch (_) { /* kept without it */ }
  SCAN_DB.scan({ sig, day: nvEtDay(starts || at), lg, player: String(row.player || ''), team: String(row.team || ''), label: String(row.label || ''), kind: String(row.kind || ''), legs, starts, row: kept,
    at, board: league, book, p: Math.round(p * 10000) / 10000, x: row.slip_x > 1 ? row.slip_x : null, r: Number(row.r), novig_x: row.novig_x > 1 ? row.novig_x : null, kalshi_x: row.kalshi_x > 1 ? row.kalshi_x : null,
    legs_p: legs.map(L => (L.p > 0 && L.p < 1 ? Math.round(L.p * 10000) / 10000 : null)) });
}
// Every scanned slip's legs' numbers (and the slip's result off them), bet or not: what the legs' fair values and the
// correlations are checked against. A slip ESPN can't give (soccer, tennis, a leg of another kind) is marked 'n/a'.
let NV_DB_GRADING = false;
async function nvDbGrade() {
  if (!SCAN_DB.on || NV_DB_GRADING) return;
  NV_DB_GRADING = true;
  let n = 0;
  try {
    for (const lg of Object.keys(BOX.SPORT)) {
      const done = [];
      for (const s of await SCAN_DB.ungraded(lg)) {
        if (!BOX.gradable(s.legs)) { done.push({ id: s.id, res: 'n/a', note: 'not a leg ESPN gives', got: null }); continue; }
        let g;
        try { g = await BOX.got(lg, s); } catch (e) { console.log('[db] ' + lg + ' box scores not read: ' + e.message); break; }
        if (g.wait) continue;
        if (!g.got) { done.push({ id: s.id, res: 'n/a', note: g.why || 'not found in a final game', got: null }); continue; }
        const res = g.dnp ? 'void' : BOX.resOf(g.got) || 'push';
        done.push({ id: s.id, res, note: res === 'push' ? 'a leg pushed or was not found' : null, got: g.got });
      }
      for (let i = 0; i < done.length; i += 2000) await SCAN_DB.grade(done.slice(i, i + 2000));
      n += done.length;
    }
    if (n) console.log('[db] ' + n + ' scanned slip(s) given their legs\' numbers off the box scores');
  } catch (e) { console.log('[db] box scores stopped: ' + e.message); }
  NV_DB_GRADING = false;
}
if (SCAN_DB.on) {
  // The ledger is the file's where there is one. Where it is gone (a rebuild with no volume), it is read back from the database.
  SCAN_DB.init().then(async ok => {
    if (!ok) return;
    if (!Object.keys(nvLb().ledger).length) {
      const list = await SCAN_DB.loadBets('owner');
      for (const b of list) if (b && b.id && !nvLb().ledger[b.id]) nvLb().ledger[b.id] = b;
      nvExportBoards();
      if (list.length) { console.log('[db] the ledger file was empty: ' + list.length + ' bets read back from the database'); nvLedgerSave(); }
    }
    SCAN_DB.syncBets(nvLb().ledger, nvBetSig, 'owner');
  });
  setInterval(() => { nvDbGrade(); }, 30 * 60 * 1000).unref();
  // the pushes graded before the box scores read a stack's QB leg (12-7), graded again first
  setTimeout(() => { SCAN_DB.reopenPushes().then(n => { if (n) console.log(`[db] ${n} slip(s) put down as a push graded again`); }).catch(() => {}).then(() => nvDbGrade()); }, 90 * 1000).unref();
  // Each build's totals written to the log, 5 minutes after a start and once a day (Max, 12-15: "Can we study plays that
  // are never EV?"): the Builds page's numbers (scanDb.buildStats) over BUILD_STATS_DAYS (30), every sport, so they can be
  // read off Railway's log where the site can't be reached. Reads only. BUILD_STATS_LOG=0 turns it off.
  // A line: [builds] <days>d <lg> <part>/<parts> [[book, build, slips, +3%, +8%, avg EV %, best EV %, won, lost], ...]
  // Daily Faceoff's lines against who really played together (12-18, nhlLineStudy.js), to the log with the builds:
  // [nhl-lines] <days>d pairs <n> matched <n> [[group, pairs, priced share, real share, median, range floor, middle, share under the floor], ...]
  // and [nhl-lines] floor [...]: the pairs priced at the floor alone. NHL_LINE_STUDY=0 turns it off.
  const nvNhlLineLog = async () => {
    if (process.env.NHL_LINE_STUDY === '0') return;
    const rows = await SCAN_DB.nhlLineRows(Number(process.env.NHL_LINE_STUDY_DAYS) || 30);
    if (!rows) return;
    const rd = f => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'public', 'data', f), 'utf8')); } catch (_) { return null; } };
    const sh = rd('nhl_shift_shares.json'), tm = rd('nhl_teammate_correlations.json');
    const s = require('./nhlLineStudy').study(rows, sh, tm && tm.skaters);
    const line = a => a.map(g => [g.k, g.n, g.priced, g.real, g.median, g.floor, g.mid, g.under]);
    console.log(`[nhl-lines] ${Number(process.env.NHL_LINE_STUDY_DAYS) || 30}d pairs ${s.pairs} matched ${s.matched}${sh && sh.dates ? '' : ' (the shift file has no game dates yet)'} ${JSON.stringify(line(s.by))}`);
    console.log(`[nhl-lines] floor ${JSON.stringify(line(s.floor))}`);
  };
  setTimeout(() => { nvNhlLineLog().catch(e => console.log('[nhl-lines] not read: ' + e.message)); }, 6 * 60 * 1000).unref();
  setInterval(() => { nvNhlLineLog().catch(e => console.log('[nhl-lines] not read: ' + e.message)); }, 24 * 3600 * 1000).unref();
  if (process.env.BUILD_STATS_LOG !== '0') {
    const nvBuildStatsLog = async () => {
      const days = Math.max(1, Math.min(30, Number(process.env.BUILD_STATS_DAYS) || 30));
      for (const lg of ['nba', 'nfl', 'nhl', 'cbb', 'cfb', 'soccer', 'tennis']) {
        const rows = await SCAN_DB.buildStats(days, lg).catch(() => null);
        if (!rows || !rows.length) continue;
        const all = rows.map(r => [r.book, r.build, r.slips, r.at3, r.at8, r.avg_ev, r.best_ev, r.won, r.lost]), parts = [];
        for (let i = 0; i < all.length; i += 25) parts.push(all.slice(i, i + 25));
        parts.forEach((p, i) => console.log(`[builds] ${days}d ${lg} ${i + 1}/${parts.length} ${JSON.stringify(p)}`));
      }
      // NBA's game lines by shape and how far their legs sit from even (scanDb.shapeStats):
      // [shapes] <days>d nba <part>/<parts> [[book, shape, far (a under 5 pts, b 5-9, c 9+), slips, +3%, +8%, best EV %], ...]
      const sh = await SCAN_DB.shapeStats(days, 'nba').catch(() => null);
      if (sh && sh.length) {
        const all = sh.map(r => [r.book, r.shape, r.far, r.slips, r.at3, r.at8, r.best_ev]), parts = [];
        for (let i = 0; i < all.length; i += 40) parts.push(all.slice(i, i + 40));
        parts.forEach((p, i) => console.log(`[shapes] ${days}d nba ${i + 1}/${parts.length} ${JSON.stringify(p)}`));
      }
    };
    setTimeout(() => { nvBuildStatsLog().catch(e => console.log('[builds] not read: ' + e.message)); }, 5 * 60 * 1000).unref();
    setInterval(() => { nvBuildStatsLog().catch(e => console.log('[builds] not read: ' + e.message)); }, 24 * 3600 * 1000).unref();
  }
}
// GET /api/nba/db — what the database holds: bets, slips (and how many have a result), readings. Both passcodes.
app.get('/api/nba/db', async (req, res) => {
  if (!(nvBetsAuth(req, res) && nvOwnerAuth(req, res))) return;   // (the owner's passcode: the database holds every account's bets, each under its acct)
  try { res.json(await SCAN_DB.stats()); } catch (e) { res.status(502).json({ error: 'the database did not answer: ' + e.message }); }
});
// The Wife account's Kalshi bets on Bet history (Max, 12-17: "Can you add wife's P&L to app? All in one view"): every
// market her account settled, read with her key (KALSHI_WIFE_*; read only, as the Bet button's buys are hers), each
// kept outside the tool (kw:<ticker>, acct 'wife'), her dollars in and out as Kalshi has them, dated by its first
// buy where the fills were read, else when it settled. The owner's ledger alone; nothing of hers on My bets or the
// boards (Max, 12-6: positions and results of hers are not wanted there).
function nvWifeHistory() {
  if (!nvLb().owner || !KA.alt) return Promise.resolve(null);
  const env = nvAcctEnv(KA.alt);
  if (!env) return Promise.resolve({ error: 'her key can\'t be read' });
  return new Promise(done => nvPyFile([NV_KALSHI_PY, '--settlements', '--legs'], { timeout: 150 * 1000, maxBuffer: 64 << 20, env }, (e, out, err) => {
    let list = null;
    try { list = JSON.parse(String(out).trim().split('\n').pop()); } catch (_) { /* said below */ }
    if (!Array.isArray(list)) { const why = String(err || (e && e.message) || 'no answer').trim().split('\n').pop().slice(0, 200); console.log('[ledger] ' + KA.alt.name + '\'s Kalshi history not read: ' + why); return done({ error: why }); }
    const keep = [];
    for (const h of list) {
      if (!h || !h.ticker || !nvKRes(h)) continue;
      if (!(Array.isArray(h.legs) && h.legs.length) && ((nvLb().others['kw:' + h.ticker] || {}).legs || []).length) continue;   // (its legs not read this time)
      const stake = Math.round(((h.cost || 0) + (h.fees || 0)) * 100) / 100;
      if (!(stake > 0)) continue;
      const pnl = Math.round((nvKPaid(h) - stake) * 100) / 100, one = h.yes > 0 && !(h.no > 0) ? h.yes : h.no > 0 && !(h.yes > 0) ? h.no : 0;
      const legs = (Array.isArray(h.legs) ? h.legs : []).map(L => ({ text: String(L.id || ''), stat: '', side: L.side === 'no' ? 'under' : 'over' }));
      const lg = nvKLeague(String((legs[0] && legs[0].text) || h.ticker));
      keep.push({ id: 'kw:' + h.ticker, outside: KA.alt.name + '\'s account', acct: 'wife', book: 'kalshi', lg: lg || '', at: nvBought(h) || (h.at ? h.at * 1000 : Date.now()), stake,
        x: one ? Math.round(one / stake * 10000) / 10000 : null, res: pnl > 0.005 ? 'won' : pnl < -0.005 ? 'lost' : 'void', pnl, label: String(h.title || h.ticker), legs, src: 'kalshi', settled: h.at ? h.at * 1000 : undefined });
    }
    nvOthersKeep(keep);
    console.log('[ledger] ' + KA.alt.name + '\'s Kalshi history read: ' + list.length + ' settled markets, ' + keep.length + ' kept');
    done({ name: KA.alt.name, kept: keep.length });
  }));
}
function nvLedgerHistory(force) {
  if (nvLb().hist.busy) return nvLb().hist.busy;
  if (!force && Date.now() - nvLb().hist.at < 3600 * 1000) return Promise.resolve(nvLb().hist.last);
  nvLb().hist.busy = (async () => Object.assign(await nvLedgerBackfill(), { poly: await nvPolySync(true), wife: await nvWifeHistory().catch(e => ({ error: e.message })) }))()
    .catch(e => ({ error: e.message }))
    .then(h => { nvLb().hist = { at: Date.now(), busy: null, last: h }; nvLb().review.at = 0; return h; });
  return nvLb().hist.busy;
}
app.get('/api/nba/bet-ledger', async (req, res) => {
  const acct = nvLedgerAuth(req, res);
  if (!acct) return;
  if (req.query.notes === '1') return res.json(nvLedgerNotesOut());
  if (req.query.settle === '1') { await nvLedgerSettle(true, true); nvLb().psync.at = 0; await nvPolySync(false); await nvLedgerGrade().catch(() => {}); }
  else { nvLedgerSettle(false); nvPolySync(false); nvLedgerGrade().catch(() => {}); }   // opening the page starts a read of the results (shown at the next load)
  // Kalshi's history, and every combo of the Polymarket account's (Max, 12-2: "pull my bets as well"): read on
  // its own, at most hourly, when the page is opened (Max, 12-3: "Why do I need a bring in poly history button")
  // The Refresh button reads Kalshi's history (and Polymarket's, and the Wife account's) now too, at most every two
  // minutes (Max, 12-17: "I also want refresh to pull Kalshi into" Bet history); the page loads again once it is in.
  nvTagWhales();
  nvLedgerHistory(req.query.settle === '1' && Date.now() - nvLb().hist.at > 2 * 60 * 1000);
  const history = nvLb().hist.last ? Object.assign({ at: nvLb().hist.at, busy: !!nvLb().hist.busy }, nvLb().hist.last) : nvLb().hist.busy ? { busy: true } : undefined;
  // the page has no use for the rows kept to price a slip again
  const heldOf = b => { if (b.res || b.acct) return null; const t = b.ticker || b.combo || String(b.id).replace(/^[kp]s:/, ''), P = b.book === 'kalshi' ? nvKposOf(acct) : b.book === 'polymarket' && nvLb().owner ? NV_PPOS : null; return P ? (P.list || []).concat(P.singles || []).find(h => h.ticker === t) || null : null; };
  // (the scores not read in the last minute: read now, for four seconds at most, so a bet over tonight is not "no result" here and settled on Today)
  if (Date.now() - (nvLb().trackAt || 0) > 60000) { const wait = nvTrackDay(acct, Date.now() - 40 * 3600000).catch(e => console.log('[tracker] not scored for History: ' + e.message)); await Promise.race([wait, new Promise(r => setTimeout(r, 4000))]); }
  const more = b => nvScoreMore(b, heldOf(b));
  // (soon: the accounts are not read yet after a restart, so the legs of what they hold are not known: the page asks again in a few seconds)
  const soon = !(nvLb().posRev && nvLb().posRev.body) && !(nvLb().review && nvLb().review.body) || undefined;
  res.json({ now: Date.now(), kept: NV_STATE_KEPT, soon, history, wife: nvLb().owner && KA.alt ? KA.alt.name : '', bets: Object.values(nvLb().ledger).filter(b => !(b.flag && !(b.stake > 0))).map(b => Object.assign({}, b, { words: (b.via === 'export' ? BET_WORDS.betWords(b) : b.words) || undefined, row: undefined, priced: !!b.row }, nvTagged(b), more(b))),
    others: nvOthersOut().map(o => Object.assign({ words: nvWordsOnly(nvOtherWords(o)) }, o, nvTagged(o), more(o))) });   // (the bets outside the tool: nvOthersKeep)   // (a flagged "I bet" with no dollars yet is no bet to count)
});
// POST { notes: [...] } the device's "I bet" notes (new ones are kept; one already kept follows its stake and price),
//      { del: id } a note removed on the page, while it has no result,
//      { grade: { id, res } } a result set by hand: 'won', 'lost', 'void', or '' to clear it,
//      { tag: { id, tag } } what the bet is, by hand: 'scanner', 'whale', 'other', or '' to go back to the rule (betTags.js);
//        id as My bets or Bet history has it -> { tag, tagBy }.
app.post('/api/nba/bet-ledger', (req, res) => {
  if (!nvLedgerAuth(req, res)) return;
  const body = req.body || {};
  let n = 0;
  if (body.tag && typeof body.tag === 'object') {
    const id = String(body.tag.id || ''), b = nvTagIndex().get(id) || (BET_TAGS.KEY.test(id) ? { id, at: Date.now() } : null);
    if (!b || !BET_TAGS.setHand(nvLb().tags, b, String(body.tag.tag || ''))) return res.status(400).json({ error: 'no such bet or tag' });
    nvTagSave();
    return res.json(Object.assign({ ok: true }, nvTagged(b)));
  }
  if (Array.isArray(body.notes)) for (const b of body.notes.slice(0, 500)) if (nvLedgerNote(b)) n++;
  if (body.del) {
    const id = 'n:' + String(body.del), b = nvLb().ledger[id];
    if (b && b.via === 'note' && !b.res) { delete nvLb().ledger[id]; n++; }
    // (kept as gone, so another device that still holds the note neither sends it back nor keeps showing it)
    if (/^[a-z0-9]{6,40}$/.test(String(body.del)) && (!b || (b.via === 'note' && !b.res))) nvNoteGone(id);
  }
  if (body.grade && typeof body.grade === 'object') {
    const b = nvLb().ledger[String(body.grade.id)], r = String(body.grade.res || '');   // (nvLb().ledger has no prototype: only a kept bet's id finds one)
    if (!b) return res.status(404).json({ error: 'no such bet' });
    if (!['won', 'lost', 'void', ''].includes(r)) return res.status(400).json({ error: 'won, lost, void or nothing' });
    const px = b.xAll > 1 ? b.xAll : b.x;   // (a dummy leg beside it: paid at the whole price)
    if (r && !px && r === 'won') return res.status(400).json({ error: 'this bet was saved without its price' });
    // (a result set by hand keeps the one it stands over, and taking it off puts that one back)
    if (r && b.graded !== 'hand' && b.res) b.before = { res: b.res, pnl: b.pnl, settled: b.settled, graded: b.graded };
    if (r) { b.res = r; b.pnl = r === 'won' ? Math.round((b.stake * px - b.stake) * 100) / 100 : r === 'lost' ? -b.stake : 0; b.settled = b.settled || Date.now(); b.graded = 'hand'; }
    else { const was = b.graded === 'hand' && b.before; delete b.res; delete b.pnl; delete b.settled; delete b.graded; delete b.before; if (was) Object.assign(b, was); }
    n++;
  }
  if (n) nvLedgerSave();
  res.json({ ok: true, changed: n, bets: Object.keys(nvLb().ledger).length });
});
// ---- Pikkit (Max, 12-3: "See if you can sync from Pikkit") ----
// Pikkit's own web app (app.pikkit.com, a Pro feature) reads every synced book's bets from a private API:
// https://prod-website.pikkit.app, each request carrying the login's session ID as its Authorization header
// (no "Bearer"). Logging in (phone number, a texted code, a Cloudflare check) is for a person in a browser,
// so the server never logs in: the session ID the browser was given (cookie "session_id", kept 400 days)
// is handed over once (the "Connect Pikkit" bookmark on app.pikkit.com sends it to the Open bets page, which
// posts it here with both passcodes) and kept in a file beside the ledger, never in the ledger or the database.
// Routes read (from app.pikkit.com's own code, 12-3): GET /login/validate; GET /user/bets/filters (the filter
// whose display_value says "bet status" has an option "open"); GET /user/bets { offset, limit: 20,
// [filter _id]: option _id }; GET /bet/{id} { tz, region_code }.
// GET /api/nba/pikkit-probe shows one page of the open bets as Pikkit sends them; POST /api/nba/pikkit-sync
// keeps them (below).
const NV_PIKKIT_API = (process.env.PIKKIT_API || 'https://prod-website.pikkit.app').replace(/\/+$/, '');   // (PIKKIT_API: a stand-in, for scripts/bet_books_e2e.js)
function nvPikkitSave() {
  if (!nvLb().pkFile) return;
  try { if (nvLb().pikkit) fs.writeFileSync(nvLb().pkFile, JSON.stringify(nvLb().pikkit), { mode: 0o600 }); else fs.rmSync(nvLb().pkFile, { force: true }); }
  catch (e) { console.log('[pikkit] session not saved: ' + e.message); }
}
// One GET of Pikkit's API: { status, data } (data: the JSON, else the text's first 500 characters).
// ---- Pikkit's limits (Max, 12-3, Compare at 6:40 PM: "Pikkit keeps disconnecting") ----
// The logs: the read-ahead (60 to 86 players every 10 minutes, ~10 asks each, 2 to 3 asks a second) ran an hour,
// Pikkit answered 429 (too many) and then 403 to everything; reconnected at 00:31, the read-ahead started again at
// once and the new session was refused 40 seconds later. And once refused, every player was still asked, keeping it up.
// The first fix (asks 0.5 s apart, the read-ahead 1.5 s, a 60 s pause on a 429) was not enough (Max, 12-3, 6:59 PM,
// still refused): after the reconnect at 00:54 it ran 3 minutes, a 429 came 5 s into a read-ahead, and the first ask
// after the 60 s pause was refused 403 {"message":"Forbidden"}, a firewall's rate rule answering, not a dead
// session; a redeploy in between had also wiped the pause. So:
// - A budget: at most NV_PK_CAP asks in any 5 minutes, every kind counted (PIKKIT_MAX_5MIN, 60 to start). The
//   read-ahead uses half of it at most, so the page's own asks (a Fetch, a sync, a price waiting on a player) always
//   have room. Each 429 or 403 halves the budget (to 10); each 5 minutes without one gives back a tenth.
// - Spacing too: the page's asks one each NV_PK_FG_GAP, the read-ahead's one each NV_PK_BG_GAP, and only while no
//   page ask waits.
// - A 429 pauses every ask 5 minutes (Pikkit's Retry-After if longer), doubling to 30.
// - A 401 or 403 pauses every ask of that session (nothing is sent: the asks answer at once with why) and the session
//   is checked once (/login/validate, which the rule leaves alone) after 5 minutes, doubling to an hour while it stays
//   refused; when Pikkit takes it again the read-ahead starts again, so "connect again" is needed only for a session
//   that really ended. Connecting a new session lifts the pause of the old one (not the budget).
// - All of it is kept with the session (pikkit_session.json), so a redeploy starts where it stopped.
// - The bets' sync goes first (Max, 12-5: "[ProphetX bets] Aren't graded", "Novig missing a lot of bets from Pikkit
//   too"). From the evening of 12-4 nearly every sync was refused "Pikkit's budget is used (60 asks in 5 min)": the
//   scans' urgent line reads (a price waiting on a player) could use all 60, and a sync's ask gave up after 15 s, so
//   no settled Novig or ProphetX bet came in. Now the line reads use at most the budget less NV_PK_SYNC_ROOM (a
//   quarter of it, at least 5), the read-ahead half as before; a sync's asks ('sync') may use all of it, go ahead of
//   any line read waiting, and wait up to NV_PK_SYNC_WAIT_MS for room before giving up.
// - The read-ahead was taken out 12-9 with the sportsbooks' blend, and is back the same day to show the books' prices
//   under a leg (Max, 12-9: "i liked showing the FVs from the other books. i just dont know if i want them used").
//   The prices are shown only: no fair value reads them. So the read-ahead is last in line: it asks only while under
//   its share of the budget (nvPkBgMost: two thirds from 12-17, a third before) has been used in the last 5 minutes by anyone,
//   never while a bets' sync is running in any book or a page's ask waits, and nothing waits on it (no "urgent" read:
//   a scan does not ask for a player). BOOK_PRICES=0 turns it off.
const NV_BOOK_PRICES = process.env.BOOK_PRICES !== '0';   // the sportsbooks' prices under a leg: read ahead and shown, never in a fair value
const NV_PK_ALS = new (require('async_hooks').AsyncLocalStorage)();   // 'bg' inside the read-ahead, 'sync' inside the bets' sync
const NV_PK_FG_GAP = Math.max(100, Number(process.env.PIKKIT_GAP_MS) || 1000);
const NV_PK_BG_GAP = Math.max(NV_PK_FG_GAP, Number(process.env.PIKKIT_BG_GAP_MS) || 3000);
const NV_PK_WIN = 5 * 60000, NV_PK_MAX = Math.max(10, Number(process.env.PIKKIT_MAX_5MIN) || 60);
let NV_PK_CAP = NV_PK_MAX, NV_PK_CAP_AT = 0;   // the budget now; when it last changed
let NV_PK_SENT = [];   // when each ask of the last 5 minutes went: [t, 1 for a read-ahead's ask else 0]
let NV_PK_BG_N = 0;   // the read-ahead's asks since the start (a round's count is the difference)
let NV_PK_NEXT = 0, NV_PK_BG_LAST = 0, NV_PK_FG_WAIT = 0, NV_PK_SYNC_WAIT = 0;
const nvPkRoom = () => Math.min(Math.floor(NV_PK_CAP / 2), Math.max(5, Math.round(NV_PK_CAP / 4)));   // kept for the sync
// The read-ahead's share was a third (20 of 60) until 12-17 (Max: "he was able to get pikkit to pull more data ... i would
// like it to pull all FVs for lines we have high EV combos for"; another user's 500 asks in 30 to 45 minutes is 55 to 83
// in 5). The server's log of 12-10 to 12-17 has no 429 and no refusal at 20, and at 20 a round never ended: about 10
// players an hour of 180. Now two thirds (40 of 60), PIKKIT_AHEAD_SHARE (0.1 to 0.75). The budget itself is as it was,
// and a 429 or a refusal still halves it.
const NV_PK_BG_SHARE = Math.min(0.75, Math.max(0.1, Number(process.env.PIKKIT_AHEAD_SHARE) > 0 ? Number(process.env.PIKKIT_AHEAD_SHARE) : 2 / 3));
const nvPkBgMost = () => Math.round(NV_PK_CAP * NV_PK_BG_SHARE);   // the read-ahead asks only while fewer asks than this went in the last 5 minutes (40 of 60)
const nvPkSyncing = () => { for (const lb of NV_LBS.values()) if (lb.pkBusy) return true; return false; };   // a bets' sync running, in any book
const NV_PK_SYNC_WAIT_MS = 60000;
let NV_PK_HOLD = 0, NV_PK_429 = 0, NV_PK_429_AT = 0;   // every ask paused until; 429s in a row (counted again after an hour without one)
const NV_PK_DOWN_MIN = Number(process.env.PIKKIT_RECHECK_MIN) > 0 ? Number(process.env.PIKKIT_RECHECK_MIN) : 5;   // the first wait before the session is checked again
const nvPkDownWait = () => Math.min(60, NV_PK_DOWN_MIN * Math.pow(2, nvLb().downN)) * 60000;
const nvPkMin = ms => Math.max(1, Math.round(ms / 60000)) + ' min';
const nvPkSent = () => { const cut = Date.now() - NV_PK_WIN; while (NV_PK_SENT.length && NV_PK_SENT[0][0] <= cut) NV_PK_SENT.shift(); return NV_PK_SENT; };
const nvPkUse = () => { const s = nvPkSent(), b = s.filter(x => x[1]).length; return s.length + ' asks in the last 5 min (' + b + ' read-ahead), budget ' + NV_PK_CAP; };
// The server's pause, budget and asks of the last 5 minutes, kept in pikkit_limits.json (one for every session: Pikkit
// limits the server's address), and a session's refusal with its session (its book's file), so a redeploy starts where it stopped.
const NV_PK_LIMITS_FILE = NV_LB_DIR ? path.join(NV_LB_DIR, 'pikkit_limits.json') : null;
let NV_PK_KEEP_T = null;
const nvPkWho = () => (nvLb().owner ? '' : ' (' + ((nvLbAcct(nvLb()) || {}).name || 'a member') + '\'s session)');
function nvPkKeep(now) {
  const write = () => {
    NV_PK_KEEP_T = null;
    if (!NV_PK_LIMITS_FILE) return;
    const L = { hold: NV_PK_HOLD, cap: NV_PK_CAP, capAt: NV_PK_CAP_AT, n429: NV_PK_429, at429: NV_PK_429_AT, sent: nvPkSent().slice() };
    try { fs.writeFileSync(NV_PK_LIMITS_FILE, JSON.stringify(L)); } catch (e) { console.log('[pikkit] limits not saved: ' + e.message); }
  };
  if (now) {
    clearTimeout(NV_PK_KEEP_T); write();
    const lb = nvLb();   // and this book's session: its refusal
    if (lb.pikkit) {
      lb.pikkit.limits = { downN: lb.downN, downAt: lb.downAt, down: lb.down && lb.down.sid === lb.pikkit.sid ? { at: lb.down.at, status: lb.down.status, route: lb.down.route, retry: lb.down.retry } : null };
      nvPikkitSave();
    }
  } else if (!NV_PK_KEEP_T) { NV_PK_KEEP_T = setTimeout(write, 10000); NV_PK_KEEP_T.unref(); }
}
function nvPkDownWhy() {
  const d = nvLb().down, now = Date.now();
  return 'Pikkit refused the session (' + d.status + ') ' + (now - d.at < 60000 ? 'just now' : nvPkMin(now - d.at) + ' ago') + ': paused, trying it again in ' + nvPkMin(d.retry - now) + ' (connect again if it stays refused)';
}
function nvPkDownState() { return nvLb().down && nvLb().pikkit && nvLb().down.sid === nvLb().pikkit.sid ? { at: nvLb().down.at, status: nvLb().down.status, retry: nvLb().down.retry, why: nvPkDownWhy() } : null; }
function nvPkSlash(now) { NV_PK_CAP = Math.max(10, Math.floor(NV_PK_CAP / 2)); NV_PK_CAP_AT = now; }
function nvPkMarkDown(sid, status, route, data) {
  if (nvLb().down && nvLb().down.sid === sid) return;
  const now = Date.now();
  if (now - nvLb().downAt > 6 * 3600 * 1000) nvLb().downN = 0;   // a refusal hours after the last starts the wait over
  nvLb().downAt = now;
  const wait = nvPkDownWait();
  const body = (typeof data === 'string' ? data : JSON.stringify(data == null ? '' : data)).replace(/\s+/g, ' ').slice(0, 200);
  nvLb().down = { sid, at: now, status, route, body, retry: now + wait };
  const use = nvPkUse();
  nvPkSlash(now);
  NV_PKL_Q.length = 0;
  console.log('[pikkit] refused (' + status + ')' + nvPkWho() + ' on ' + route + ': ' + body + ' · ' + use + ' · every ask paused, the session checked again in ' + nvPkMin(wait) + ', the budget now ' + NV_PK_CAP);
  clearTimeout(nvLb().downT);
  nvLb().downT = setTimeout(nvPkDownCheck, wait); nvLb().downT.unref();
  nvPkKeep(true);
}
async function nvPkDownCheck() {
  const d = nvLb().down;
  if (!d) return;
  if (!nvLb().pikkit || nvLb().pikkit.sid !== d.sid) { nvLb().down = null; return; }
  let v;
  try { v = await nvPikkitGet('/login/validate', null, d.sid, { raw: true }); } catch (e) { v = { status: 0, data: e.message }; }
  if (nvLb().down !== d) return;
  nvLb().downN++;   // (a refusal soon after waits longer)
  if (v.status === 200) {
    nvLb().down = null; NV_PK_CAP_AT = Date.now();
    console.log('[pikkit] the session answers again' + nvPkWho() + ' (refused ' + nvPkMin(Date.now() - d.at) + '): asking again, budget ' + NV_PK_CAP + ' in 5 min');
    nvPkKeep(true);
    setTimeout(() => nvLbRun(nvLbGet('owner'), () => { try { if (NV_BOOK_PRICES) nvPkLinesWarm(); } catch (_) { /* boards not read yet */ } }), 5000).unref();
    return;
  }
  const wait = nvPkDownWait();
  d.retry = Date.now() + wait;
  console.log('[pikkit] still refused (' + v.status + ')' + nvPkWho() + ': checked again in ' + nvPkMin(wait));
  nvLb().downT = setTimeout(nvPkDownCheck, wait); nvLb().downT.unref();
  nvPkKeep(true);
}
// The pause and budget a redeploy left: pikkit_limits.json, else (before it) what the owner's session kept.
(function nvPkRestore() {
  let L = null;
  try { if (NV_PK_LIMITS_FILE) L = JSON.parse(fs.readFileSync(NV_PK_LIMITS_FILE, 'utf8')); } catch (_) { /* none kept */ }
  if (!L || typeof L !== 'object') L = (nvLbGet('owner').pikkit || {}).limits || null;
  const now = Date.now();
  if (!L) return;
  NV_PK_HOLD = Number(L.hold) || 0; NV_PK_429 = Number(L.n429) || 0; NV_PK_429_AT = Number(L.at429) || 0;
  NV_PK_CAP = Math.min(NV_PK_MAX, Math.max(10, Number(L.cap) || NV_PK_MAX)); NV_PK_CAP_AT = Number(L.capAt) || 0;
  NV_PK_SENT = Array.isArray(L.sent) ? L.sent.filter(x => Array.isArray(x) && x[0] > now - NV_PK_WIN) : [];
  console.log('[pikkit] limits kept from before the restart: ' + nvPkUse() + (NV_PK_HOLD > now ? ', paused ' + Math.ceil((NV_PK_HOLD - now) / 1000) + ' s more' : ''));
})();
// A book's session refusal a redeploy left, checked again when its time comes (run in the book, from nvLbLoad)
function nvPkDownRestore() {
  const lb = nvLb(), L = lb.pikkit && lb.pikkit.limits, now = Date.now();
  if (!L) return;
  lb.downN = Number(L.downN) || 0; lb.downAt = Number(L.downAt) || 0;
  if (L.down && L.down.retry) {
    lb.down = { sid: lb.pikkit.sid, at: L.down.at, status: L.down.status, route: L.down.route, body: '', retry: L.down.retry };
    clearTimeout(lb.downT);
    lb.downT = setTimeout(nvPkDownCheck, Math.max(5000, L.down.retry - now)); lb.downT.unref();
    console.log('[pikkit] session refused before the restart' + nvPkWho() + ': checked again in ' + nvPkMin(lb.down.retry - now));
  }
}
// Wait a turn to ask Pikkit. Throws (code 401) while the session is refused, and (code 429) for a page's ask that
// would wait more than 15 s (a pause, or the budget used).
async function nvPkPace(sid) {
  const sync = NV_PK_ALS.getStore() === 'sync';   // the bets' sync (nvPikkitSync): first, and the whole budget
  const bg = NV_PK_ALS.getStore() === 'bg';   // the read-ahead of the books' prices: last, a third of the budget at most
  if (sync) NV_PK_SYNC_WAIT++; else if (!bg) NV_PK_FG_WAIT++;
  try {
    for (;;) {
      if (nvLb().down && nvLb().down.sid === sid) { const e = new Error(nvPkDownWhy()); e.code = 401; throw e; }
      const now = Date.now(), sent = nvPkSent();
      if (NV_PK_CAP < NV_PK_MAX && now - NV_PK_CAP_AT > NV_PK_WIN) { NV_PK_CAP = Math.min(NV_PK_MAX, Math.ceil(NV_PK_CAP * 1.1)); NV_PK_CAP_AT = now; nvPkKeep(); }
      const most = sync ? NV_PK_CAP : bg ? nvPkBgMost() : NV_PK_CAP - nvPkRoom();
      const free = sent.length < most ? 0 : sent[sent.length - most][0] + NV_PK_WIN + 50;   // when the budget has room again
      const at = Math.max(NV_PK_NEXT, NV_PK_HOLD, free, bg ? NV_PK_BG_LAST + NV_PK_BG_GAP : 0);
      if (!bg && at - now > (sync ? NV_PK_SYNC_WAIT_MS : 15000)) { const e = new Error(NV_PK_HOLD > now + 15000 ? 'Pikkit is limiting asks (429): paused ' + nvPkMin(NV_PK_HOLD - now) + ' more' : 'Pikkit\'s budget is used (' + sent.length + ' asks in 5 min): try again in ' + Math.ceil((at - now) / 1000) + ' s'); e.code = 429; throw e; }
      if (now >= at && (sync || (!NV_PK_SYNC_WAIT && (!bg || (!NV_PK_FG_WAIT && !nvPkSyncing()))))) break;
      await new Promise(ok => setTimeout(ok, Math.min(5000, Math.max(50, at - now))));
    }
    const t = Date.now();
    NV_PK_NEXT = t + NV_PK_FG_GAP;
    if (bg) { NV_PK_BG_LAST = t; NV_PK_BG_N++; }
    NV_PK_SENT.push([t, bg ? 1 : 0]);
    nvPkKeep();
  } finally { if (sync) NV_PK_SYNC_WAIT--; else if (!bg) NV_PK_FG_WAIT--; }
}
// What an answer says of the limits: a 429 pauses and halves the budget, a 401 or 403 marks the session refused.
function nvPkHeard(sid, route, r, data) {
  const now = Date.now();
  if (r.status === 429) {
    if (now - NV_PK_429_AT > 3600 * 1000) NV_PK_429 = 0;
    NV_PK_429_AT = now; NV_PK_429++;
    const ra = Number(r.headers && r.headers.get && r.headers.get('retry-after'));
    const wait = Math.max(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 0, Math.min(30, 5 * Math.pow(2, NV_PK_429 - 1)) * 60000);
    if (now + wait > NV_PK_HOLD) NV_PK_HOLD = now + wait;
    const use = nvPkUse();
    nvPkSlash(now);
    console.log('[pikkit] 429 on ' + route + ' · ' + use + ' · every ask paused ' + nvPkMin(wait) + ', the budget now ' + NV_PK_CAP);
    nvPkKeep(true);
  } else if (r.status === 401 || r.status === 403) nvPkMarkDown(sid, r.status, route, data);
}
// A refused answer is thrown (code 401) with why, so every caller says the same thing.
function nvPkThrowDown(sid, status) { if ((status === 401 || status === 403) && nvLb().down && nvLb().down.sid === sid) { const e = new Error(nvPkDownWhy()); e.code = 401; throw e; } }
async function nvPikkitGet(route, params, sid, opt) {   // opt.raw: not paced or counted (the session's own checks)
  const raw = opt && opt.raw;
  if (!raw) await nvPkPace(sid);
  const q = params ? '?' + new URLSearchParams(params).toString() : '';
  const r = await fetch(NV_PIKKIT_API + route + q, { headers: { Authorization: sid, Accept: 'application/json', Origin: 'https://app.pikkit.com', Referer: 'https://app.pikkit.com/' }, signal: AbortSignal.timeout(20000) });
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch (_) { data = text.slice(0, 500); }
  if (!raw) nvPkHeard(sid, route.replace(/\/[0-9a-f]{24}\b/g, '/{id}'), r, data);
  if (!raw) nvPkThrowDown(sid, r.status);
  return { status: r.status, data };
}
// The open-bets filter of /user/bets/filters: { [filter _id]: option _id }, or null.
function nvPikkitOpenFilter(filters) {
  const list = Array.isArray(filters) ? filters : filters && (Array.isArray(filters.filters) ? filters.filters : Array.isArray(filters.data) ? filters.data : null);
  if (!list) return null;
  const f = list.find(x => x && x._id && /bet\s*status/i.test(String(x.display_value || '')));
  const o = f && Array.isArray(f.options) && f.options.find(x => x && x._id && String(x.display_value || '').trim().toLowerCase() === 'open');
  return o ? { [f._id]: o._id } : null;
}
// The sync (Max, 12-3, with a real answer to look at): the open bets (every page of the "open" filter) and the
// last week's bets of any status (unfiltered, newest first: the ones that settled since the last sync), read into
// bets (betExport.readPikkit) and kept by the export file's rules (nvLedgerImport: a bet once, by Pikkit's id; an
// "I bet" note takes Pikkit's dollars and price; no Kalshi bet added, the account being read for those). A bet
// names its book and league by Pikkit's ids: each new one is named once from a bet's detail (/bet/{id}: its
// "institution" detail, its events' league) and kept with the session. At most once a minute.
const NV_PIKKIT_PAGE = 20, NV_PIKKIT_WEEK = 7 * 24 * 3600 * 1000, NV_PIKKIT_NAMES = 10, NV_PIKKIT_BACK_PAGES = 8;
// The pages from offset `from` (newest first), at most `most` of them, back to `until`. rows.next: the offset to go
// on from (null at the last page); rows.cut: Pikkit's budget ran out part way (12-5), the pages read before it kept.
async function nvPikkitPages(sid, filter, until, most, from) {
  const rows = [];
  rows.cut = false; rows.next = null;
  for (let page = 0; page < most; page++) {
    const off = (from || 0) + page * NV_PIKKIT_PAGE;
    let r;
    try { r = await nvPikkitGet('/user/bets', Object.assign({ offset: off, limit: NV_PIKKIT_PAGE }, filter || {}), sid); }
    catch (e) { if (e.code === 429 && page > 0) { rows.cut = true; rows.next = off; return rows; } throw e; }
    if (r.status === 401 || r.status === 403) { const e = new Error('Pikkit refused the session (' + r.status + '): connect again'); e.code = 401; throw e; }
    if (r.status !== 200 || !Array.isArray(r.data)) throw new Error('Pikkit answered ' + r.status + ' for the bets');
    rows.push(...r.data);
    if (r.data.length < NV_PIKKIT_PAGE) { rows.next = null; break; }
    rows.next = off + NV_PIKKIT_PAGE;
    const last = r.data[r.data.length - 1], at = /^[0-9a-f]{24}$/.test(String(last && last._id)) ? parseInt(last._id.slice(0, 8), 16) * 1000 : 0;
    if (until && at && at < until) break;
  }
  return rows;
}
async function nvPikkitName(sid, rows) {
  const books = nvLb().pikkit.books || (nvLb().pikkit.books = {}), leagues = nvLb().pikkit.leagues || (nvLb().pikkit.leagues = {});
  // One bet asked for each book or league not yet named (Max, 12-3: "what are most of the CFB and other????":
  // asking six bets a sync left most of the history's leagues unnamed, so "Other"), at most NV_PIKKIT_NAMES a sync
  // (12-5: 60 a sync, every sync, for names a bet's detail never gives, used Pikkit's whole budget). A name asked
  // and not found is not asked again for 12 hours (pikkit.unnamed), and the budget running out ends the asking.
  let asked = 0;
  const tried = new Set(), now = Date.now(), un = nvLb().pikkit.unnamed || (nvLb().pikkit.unnamed = {});
  for (const k of Object.keys(un)) if (!(un[k] > now - 12 * 3600000)) delete un[k];
  for (const r of rows) {
    if (asked >= NV_PIKKIT_NAMES) break;
    const lgs = (r.picks || []).map(p => p && p.linking_context && p.linking_context.league).filter(Boolean);
    const want = [r.institution_id].filter(i => i && !books[i]).concat(lgs.filter(l => !leagues[l])).filter(k => !tried.has(k) && !un[k]);
    if (!want.length) continue;
    want.forEach(k => tried.add(k));
    asked++;
    let d = null;
    try { d = await nvPikkitGet('/bet/' + encodeURIComponent(r._id), { tz: 'America/New_York', region_code: '' }, sid); }
    catch (e) { if (e.code === 429 || e.code === 401) break; }
    for (const k of want) un[k] = now;   // (taken off below when named)
    const data = d && d.status === 200 && d.data && typeof d.data === 'object' ? d.data : null;
    if (!data) continue;
    const inst = (data.bet_details || []).find(x => x && x.value === 'institution');
    if (inst && inst.display_name && r.institution_id) { books[r.institution_id] = String(inst.display_name).slice(0, 40); delete un[r.institution_id]; }
    for (const ev of (data.bet_info && data.bet_info.events) || []) {
      const lg = ev && ev.event_info && (ev.event_info.league || ev.event_info.sport);
      for (const p of (ev && ev.picks) || []) { const id = p && p.linking_context && p.linking_context.league; if (id && lg) { leagues[id] = String(lg).slice(0, 30); delete un[id]; } }
    }
  }
}
// The same bet brought in twice (Max, 12-3, the Open bets page after the first sync: 78 open bets, a picture's
// among them): a bet of an earlier picture or export file has its own id, so Pikkit's copy of it is kept beside
// it. Pikkit's is the record: the other's board row and fair value are put on it, and the other is let go. The
// same bet: the same book, the same legs (nvBetSig), else the same words, the dollars to $1 or 2%, the same
// game (starts within three hours, else made within a day and a half), the price to 3% before or after Novig's
// parlay fee. One to one, the nearest dollars first: two like bets of a night are two bets.
function nvPikkitTwin(pk, old) {
  if (!pk || !old || pk.book !== old.book || old.src === 'pikkit' || old.via !== 'export') return null;
  const ds = Math.abs(pk.stake - old.stake);
  if (!(ds <= Math.max(1, 0.02 * pk.stake))) return null;
  if (pk.starts > 0 && old.starts > 0 ? Math.abs(pk.starts - old.starts) > 3 * 3600000 : Math.abs(pk.at - (old.seen || old.at)) > 36 * 3600000) return null;
  const q = pk.rawX || pk.x, ox = old.rawX || old.x;
  if (q > 1 && ox > 1 && Math.min(nvNear(ox, q), nvNear(old.x, pk.x)) > 0.03) return null;
  const sp = nvBetSig(pk), so = nvBetSig(old);   // (the legs last: slower than the dollars and the hours, and every old bet is held against every one of Pikkit's)
  if (sp || so ? sp !== so : String(pk.label || '').toLowerCase() !== String(old.label || '').toLowerCase() || !pk.label) return null;
  return ds;
}
function nvPikkitFold() {
  const all = Object.values(nvLb().ledger).filter(b => b && b.via === 'export');
  const pks = all.filter(b => b.src === 'pikkit'), olds = all.filter(b => b.src !== 'pikkit');
  if (!pks.length || !olds.length) return 0;
  const pairs = [];
  for (const pk of pks) for (const o of olds) { const d = nvPikkitTwin(pk, o); if (d !== null) pairs.push({ pk, o, d }); }
  pairs.sort((a, b) => a.d - b.d);
  const usedP = new Set(), usedO = new Set();
  let n = 0;
  for (const { pk, o } of pairs) {
    if (usedP.has(pk) || usedO.has(o)) continue;
    usedP.add(pk); usedO.add(o);
    for (const k of ['row', 'board', 'key', 'team', 'p0', 'fair', 'built', 'r', 'rough', 'legkey', 'noRow']) if ((pk[k] === undefined || pk[k] === null || pk[k] === '') && o[k] !== undefined && o[k] !== null && o[k] !== '') pk[k] = o[k];
    if (!pk.res && o.res && !(pk.starts > Date.now())) { pk.res = o.res; pk.pnl = o.pnl; pk.settled = o.settled; pk.graded = o.graded; }
    delete nvLb().ledger[o.id];
    n++;
  }
  if (n) { nvLb().review.at = 0; console.log('[pikkit] ' + n + ' bet' + (n === 1 ? '' : 's') + ' of an earlier picture or file folded into Pikkit\'s'); }
  return n;
}
// The imports retired (Max, 12-3: "We can delete out all import bets", then "API for Kalshi and poly. Pikkit for
// Novig"): every bet a picture or an export file brought in that is not Pikkit's (nvPikkitFold has put a twin's
// board row and fair value on Pikkit's copy first) is let go, from the ledger and the database. "I bet" notes,
// the Bet button's buys and the accounts' bets are not imports, and stay.
// The leagues the tool bets (Max, 12-3: "lets just keep NFL, soccer, nba and cbb"): Pikkit's bets and Kalshi's
// history in any other league are another tool's, and not kept. Notes and Bet button buys are the tool's own.
// And CFB again (Max, 12-4: "Add cfb everywhere"): the tool prices it on every book now, so its bets are the tool's.
const NV_KEEP_LG = new Set(['nba', 'nfl', 'cbb', 'cfb', 'soccer']);
// The books Pikkit's sync keeps: Novig's, and ProphetX's (Max, 12-3: "we'll prob need prophetx to pull from pikkit. same as
// novig"): neither has an account the server reads, as Kalshi and Polymarket have.
const NV_PK_SYNC = new Set(['novig', 'prophetx']);
// Kalshi's history keeps the NHL too (Max, 12-3: the Kalshi NHL board, linemates' combos): those are this tool's.
const NV_KEEP_KLG = new Set([...NV_KEEP_LG, 'nhl']);
// And every book's NHL but Novig's (Max, 12-4: "add NHL back to results tab. From all books but Novig. So poly, px, and
// Kalshi"): ProphetX's from Pikkit, Kalshi's and Polymarket's from the accounts. Novig's NHL stays another tool's.
// Novig's NHL back too (Max, 12-8: "we dont need to leave NHL out anymore. put those back in"): every book keeps it.
const nvKeepLg = book => NV_KEEP_KLG;
function nvPikkitDrop(nhl) {
  const ids = Object.values(nvLb().ledger).filter(b => b && b.via === 'history' && b.book === 'kalshi' && !NV_KEEP_KLG.has(b.lg)).map(b => b.id).concat(Object.values(nvLb().ledger).filter(b => b && b.via === 'export' && (b.src !== 'pikkit' || !NV_PK_SYNC.has(b.book) || !nvKeepLg(b.book).has(b.lg) || (nhl && nhl.has(b.xid)))).map(b => b.id));   // (and a bet of another book an earlier sync kept from Pikkit, and Novig's NHL: another tool's)
  for (const id of ids) delete nvLb().ledger[id];
  if (ids.length) { nvLb().review.at = 0; nvDbDrop(ids); console.log('[pikkit] ' + ids.length + ' bets let go: imports, other books, leagues other than NBA, NFL, CBB, CFB and soccer (NHL kept but for Novig), and bets that are not same-game parlays'); }
  return ids.length;
}
// Pikkit's own day against Bet history's, by book, in the log (Max, 12-17, yesterday: Pikkit 102 bets +$15,490, Bet
// history 97 +$12,743: "Not matching"). Days are Central time, as Max's phone has them. A Pikkit row's time-like
// fields are named once, so the day Pikkit groups a bet by can be told.
function nvPkDayLog(rows, bets) {
  const tz = 'America/Chicago', day = t => new Date(t).toLocaleDateString('en-CA', { timeZone: tz });
  const want = [day(Date.now() - 86400000), day(Date.now())];
  const keys = rows[0] ? Object.keys(rows[0]).filter(k => /time|date|_at$|settle|placed|created/i.test(k)) : [];
  if (rows[0] && !nvPkDayLog.said) { nvPkDayLog.said = 1; console.log('[pikkit] a bet row\'s fields: ' + Object.keys(rows[0]).join(', ') + (keys.length ? ' · times: ' + keys.map(k => k + '=' + String(rows[0][k]).slice(0, 30)).join(', ') : '')); }
  const tally = (list, dayOf) => { const o = {}; for (const b of list) { const d = dayOf(b); if (!want.includes(d) || !(b.stake > 0)) continue; const k = d + ' ' + (b.book || '?'), t = o[k] = o[k] || { n: 0, w: 0, l: 0, pnl: 0, open: 0 };
    t.n++; if (b.res === 'won') t.w++; else if (b.res === 'lost') t.l++; else if (!b.res) t.open++; t.pnl += Number(b.pnl) || 0; } return o; };
  const fmt = o => Object.keys(o).sort().map(k => k + ' ' + o[k].n + ' (' + o[k].w + '-' + o[k].l + (o[k].open ? ', ' + o[k].open + ' open' : '') + ', ' + (o[k].pnl >= 0 ? '+' : '') + o[k].pnl.toFixed(2) + ')').join('; ') || 'none';
  const byId = new Map(rows.map(r => [String(r._id), r]));
  const pkAt = b => { const r = byId.get(String(b.xid || '').split('-').pop()) || {}; return r.time_placed || r.placed_at || r.time_created || null; };
  console.log('[pikkit] day by Pikkit\'s id time: ' + fmt(tally(bets, b => day(b.at))));
  if (bets.some(pkAt)) console.log('[pikkit] day by Pikkit\'s placed time: ' + fmt(tally(bets, b => { const t = pkAt(b); return t ? day(typeof t === 'number' && t < 1e12 ? t * 1000 : t) : ''; })));
  const mine = Object.values(nvLb().ledger).filter(b => !(b.flag && !(b.stake > 0))).concat(nvOthersOut());
  // Kalshi's bets, one by one: Pikkit's against Bet history's, matched by dollars in and price; those left over named.
  { const pk = bets.filter(b => b.book === 'kalshi' && want.includes(day(b.at)) && b.stake > 0), us = mine.filter(b => b.book === 'kalshi' && b.stake > 0 && Math.abs(b.at - Date.now()) < 4 * 86400000), used = new Set(), left = [];
    for (const b of pk.sort((a, c) => a.at - c.at)) {
      let best = null, bd = Infinity;
      for (const o of us) { if (used.has(o.id) || Math.abs(o.stake - b.stake) > Math.max(0.05, 0.015 * b.stake) || (b.x && o.x && Math.abs(o.x / b.x - 1) > 0.04)) continue; const d = Math.abs(o.at - b.at); if (d < bd) { bd = d; best = o; } }
      if (best) { used.add(best.id); if (day(best.at) !== day(b.at)) left.push('dated ' + day(best.at) + ' here, ' + day(b.at) + ' on Pikkit (' + (best.via || '') + '): $' + b.stake + ' x' + b.x + ' ' + (b.res || 'open') + ' ' + String(b.label).slice(0, 50)); }
      else left.push('Pikkit only: ' + day(b.at) + ' $' + b.stake + ' x' + b.x + ' ' + (b.res || 'open') + ' ' + (b.pnl || 0) + ' legs ' + (b.legs || []).length + (b.sgp ? ' sgp' : '') + ' ' + String(b.label).slice(0, 60)); }
    for (const o of us.filter(o => !used.has(o.id) && want.includes(day(o.at)))) left.push('Bet history only: ' + day(o.at) + ' $' + o.stake + ' x' + o.x + ' ' + (o.res || 'open') + ' ' + (o.pnl || 0) + ' ' + (o.via || '') + (o.outside ? ' outside ' + o.outside : '') + ' ' + String(o.label || o.ticker || '').slice(0, 60));
    console.log('[pikkit] Kalshi bets, Pikkit ' + pk.length + ' against Bet history: ' + (left.join(' | ') || 'all matched')); }
  console.log('[pikkit] day on Bet history: ' + fmt(tally(mine, b => day(b.at))) + ' · Kalshi history combos (dated when settled): ' + fmt(tally(mine.filter(b => b.via === 'history' || (b.src === 'kalshi' && b.outside)), b => day(b.at))));
}
async function nvPikkitSync() {
  if (!nvLb().pikkit) { const e = new Error('Pikkit is not connected'); e.code = 409; throw e; }
  const sid = nvLb().pikkit.sid, now = Date.now();
  const f = await nvPikkitGet('/user/bets/filters', null, sid);
  if (f.status === 401 || f.status === 403) { const e = new Error('Pikkit refused the session (' + f.status + '): connect again'); e.code = 401; throw e; }
  const open = f.status === 200 ? nvPikkitOpenFilter(f.data) : null;
  // A read cut short by Pikkit's budget keeps what it read (12-5: a sync refused part way kept nothing, and the
  // next one started again from the first page): the open bets, then the last week, then the history.
  const pk = nvLb().pikkit, cutOk = e => { if (e.code === 429) { const a = []; a.cut = true; a.next = null; return a; } throw e; };
  const openRows = open ? await nvPikkitPages(sid, open, 0, 25) : [];
  const recent = openRows.cut ? [] : await nvPikkitPages(sid, null, now - NV_PIKKIT_WEEK, open ? 10 : 25).catch(cutOk);
  // (a bet gone from Pikkit's list at one sync is looked for again at the next, nvPkMerged: ten pages may no longer reach back to
  // it, 12-25: 200 bets of every book were a day and a half, so up to twenty more are read, as far as the oldest such bet)
  const wait = Math.min(...Object.values(nvLb().ledger).filter(b => b && b.pkMiss && !b.pkSeen2).map(nvPkIdAt).filter(t => t > now - NV_PIKKIT_WEEK));
  if (Number.isFinite(wait) && !recent.cut && recent.next && recent.length && nvPkReach(recent) >= wait) {
    const more = await nvPikkitPages(sid, null, wait, 20, recent.next).catch(cutOk);
    recent.push(...more); recent.cut = more.cut;
    if (more.length || !more.cut) recent.next = more.next;
  }
  let cut = !!(openRows.cut || recent.cut);
  // Every bet Pikkit has, once (the Novig history the imports held, now Pikkit's; once more when the leagues were
  // named better, and when ProphetX's NHL came back, 12-4): NV_PIKKIT_BACK_PAGES pages a sync from where the last
  // stopped (pikkit.backOff), at the line reads' turn (12-5: read whole, to 500 pages, a new session's first sync
  // used the budget and was refused, and started again from the first page each time).
  if (pk.backfilled && (pk.lgv || 0) < 8) { pk.backfilled = 0; pk.backOff = 0; }   // (6: Novig's NHL kept again, 12-8; 7: the bets outside the tool kept for Bet history, 12-15; 8: the singles and parlays across games not kept since 12-23)
  const full = !pk.backfilled;
  let back = [];
  if (full && !cut) {
    back = await NV_PK_ALS.run('fg', () => nvPikkitPages(sid, null, 0, NV_PIKKIT_BACK_PAGES, pk.backOff || 0)).catch(cutOk);
    if (back.length || !back.cut) {
      if (back.next === null && !back.cut) { pk.backfilled = now; pk.lgv = 8; delete pk.backOff; }
      else pk.backOff = back.next;
    }
    cut = cut || back.cut;
  }
  const byId = new Map();
  for (const r of [...back, ...recent, ...openRows]) if (r && r._id) byId.set(String(r._id), r);
  const rows = [...byId.values()];
  await nvPikkitName(sid, rows).catch(() => {});   // (at the sync's turn: a bet of a book not named is not kept; at most NV_PIKKIT_NAMES asks)
  const read = BET_EXPORT.readPikkit(rows, { books: nvLb().pikkit.books, leagues: nvLb().pikkit.leagues });
  // (a bet of a book never named is left for the next sync: kept with no book, it could not be told from Kalshi's)
  // Novig's bets only (Max, 12-3: "API for Kalshi and poly. Pikkit for Novig"): Kalshi's and Polymarket's are read
  // from the accounts, and no other book is kept.
  // Novig's NHL bets are another tool's (Max, 12-3: "remove novig NHL. those aren't this tool"): not kept.
  // And same-game parlays only in the ledger (Max, 12-3: "all of the tools bets should be SGPs. if they aren't, i dont want
  // them"): a single, or a parlay across games, is kept beside it (below; Max, 1-1: "bring in all plays from the 4 PMs").
  const novig = read.bets.filter(b => NV_PK_SYNC.has(b.book) && nvKeepLg(b.book).has(b.lg) && b.sgp);
  // What became of the open bets (Max, 12-8: Pikkit says $5,724 at risk on Novig, My bets $569): each open bet Pikkit
  // sent, by book, and why one of Novig's or ProphetX's was not kept. In the log only.
  { const by = {}, why = {}, eg = {};
    for (const b of read.bets.filter(b => b.open)) {
      const k = b.book || '?'; by[k] = (by[k] || 0) + 1;
      if (!NV_PK_SYNC.has(b.book)) continue;
      const w = !nvKeepLg(b.book).has(b.lg) ? 'league ' + (b.lg || '?') : !b.sgp ? 'not an SGP' : null;
      if (!w) continue;
      why[b.book + ': ' + w] = (why[b.book + ': ' + w] || 0) + 1;
      if (!eg[b.book + ': ' + w]) eg[b.book + ': ' + w] = String(b.label || b.player || '').slice(0, 60) + ' $' + b.stake;
    }
    console.log('[pikkit] open bets read' + nvPkWho() + ': ' + (Object.entries(by).map(([k, n]) => k + ' ' + n).join(', ') || 'none') + ' (' + openRows.length + ' open rows, filter ' + (open ? 'found' : 'NOT found') + (openRows.cut ? ', cut short' : '') + ')' +
      (Object.keys(why).length ? ' · kept beside the ledger: ' + Object.entries(why).map(([k, n]) => k + ' ' + n + ' (e.g. ' + eg[k] + ')').join('; ') : '') +
      (read.bad.length ? ' · not read: ' + read.bad.length + ' (' + String((read.bad[0] || {}).why || '').slice(0, 80) + ')' : '')); }   // and ProphetX's (NV_PK_SYNC)
  try { nvPkDayLog(rows, read.bets); }
  catch (e) { console.log('[pikkit] day tally not made: ' + e.message); }
  await new Promise(go => setImmediate(go));   // (the server's other work gets its turn: here, and once the notes are matched. Not in between: a bet would be in the ledger twice)
  const out = nvLedgerImport('', 0, { bets: novig, bad: read.bad });
  // Every other Novig and ProphetX bet Pikkit has, kept outside the tool (nvOthersKeep). Not another
  // book's (Max, 12-15: "Ignore fanatics and all other books we don't focus on"); Kalshi's and Polymarket's are read
  // from the accounts.
  out.outside = nvOthersKeep(read.bets.filter(b => NV_PK_SYNC.has(b.book) && !novig.includes(b)).map(b =>
    Object.assign({}, b, { id: 'pk:' + b.xid, outside: !nvKeepLg(b.book).has(b.lg) ? 'league ' + (b.lg || '?') : (b.legs || []).length < 2 ? 'single' : 'not one game' })),
    novig.map(b => 'pk:' + b.xid).concat(Object.values(nvLb().others).filter(o => o.src === 'pikkit' && !NV_PK_SYNC.has(o.book)).map(o => o.id)));   // (one the tool keeps now is the ledger's alone; another book's kept before 12-15's second word, let go)
  out.folded = nvPikkitFold();
  // A Novig note Pikkit's bet was not matched to when it came in (kept apart, as two bets, the note with no
  // result): matched now, the note taking Pikkit's dollars and result, and Pikkit's copy let go.
  out.matched = nvPikkitNotes();
  await new Promise(go => setImmediate(go));
  out.dropped = nvPikkitDrop(new Set(read.bets.filter(b => NV_PK_SYNC.has(b.book) && (!nvKeepLg(b.book).has(b.lg) || !b.sgp)).map(b => b.xid)));
  out.notSgp = read.bets.filter(b => NV_PK_SYNC.has(b.book) && !b.sgp).length;
  // (the week's read alone: the history's pages, read from an offset, say less surely what is not in them)
  out.merged = nvPkMerged(new Set(byId.keys()), recent.length ? [[recent.next === null && !recent.cut ? 0 : nvPkReach(recent), now + 60000]] : [], now);
  out.unbet = nvPikkitUnbet(read.bets, rows, recent, cut, now);
  nvLedgerSave();   // (pkMiss and pkAdd with it)
  out.pikkit = true; out.openRead = openRows.filter(r => (nvLb().pikkit.books || {})[r.institution_id] && NV_PK_SYNC.has(BET_EXPORT.bookOf(nvLb().pikkit.books[r.institution_id]))).length;
  out.elsewhere = read.bets.filter(b => !NV_PK_SYNC.has(b.book)).length; out.full = full; out.cut = cut; out.history = pk.backfilled ? null : pk.backOff || 0;
  delete out.kalshi; delete out.kalshiIn;
  nvLb().pikkit.synced = now; nvLb().pikkit.cut = cut; nvLb().pikkit.last = { saved: out.saved, updated: out.updated, notes: out.notes, open: out.open };
  nvPikkitSave();
  if (!cut) NV_PK_ALS.run('bg', () => nvPikkitRejoin(sid, recent.length)).catch(e => console.log('[pikkit] old "I bet" notes not read again' + nvPkWho() + ': ' + e.message));
  return out;
}
// ---- Bets on one slip Pikkit has as one (Max, 12-24: "Pikkit changed the way they display bets. For PMs, it combines all
// the bets into one", and of a $568 WYO @ TULN parlay at +316: "This was 4-5 bets. Not just 1") ----
// Pikkit keeps one of the bets, at all their dollars and their average price, and the others' IDs are gone from its list.
// The sync gave the one kept its new dollars and left the others in the ledger with no result: counted twice.
// nvPkGrew: a kept bet whose dollars went up at Pikkit. pkAdd is what was added (all of it, for a bet noted at $0), pkAddAt
// when it was seen, merged that its price is an average.
function nvPkGrew(b, e) {
  if (!(e.stake > 0) || !NV_PK_SYNC.has(e.book)) return;
  const first = !b.xid, up = Math.round((e.stake - (Number(b.stake) || 0)) * 100) / 100;
  if (!(up > Math.max(0.5, 0.02 * e.stake))) return;
  b.pkAdd = Math.round(((b.pkAdd || 0) + up) * 100) / 100; b.pkAddAt = Date.now();
  // (a note's first dollars from Pikkit: only well past what was typed is it more than a rounded stake)
  if (b.stake > 0 && (!first || e.stake >= 1.25 * b.stake)) b.merged = true;
}
// Whether a kept bet is on the very slip of another: the same book, dummy leg, game and legs. Never by game and price
// alone, as nvSameBet may: legs that can't be read are not the same.
function nvPkSlipSame(a, b) {
  if (a.book !== b.book || (a.dummy || '') !== (b.dummy || '') || (NV_SAME_LG.has(a.lg) && NV_SAME_LG.has(b.lg) && a.lg !== b.lg)) return false;
  if (a.starts > 0 && b.starts > 0 ? Math.abs(a.starts - b.starts) > NV_EXPORT_SAME_MS : Math.abs(a.at - b.at) > 36 * 3600000) return false;
  const words = o => String(o.player || '').toLowerCase() + '|' + (o.legs || []).map(L => String((L && L.text) || '').toLowerCase()).sort().join('|') + '|' + (o.legs || []).map(L => ((L && L.codes) || []).join('-')).sort().join('|');
  if ((a.legs || []).length && a.via === b.via && (a.legs || []).every(L => L && L.text) && words(a) === words(b)) return true;
  if (a.key && b.key && a.key === b.key && a.board === b.board && a.via === 'note' && b.via === 'note') return true;
  if (nvIsSoccer(a) && nvIsSoccer(b)) return nvSoccerSame(a, b) === true;
  const gs = nvGameSame(a, b);
  if (gs !== null) return gs === true;
  const sa = nvBetSig(a) || nvPairSig(a), sb = nvBetSig(b) || nvPairSig(b);
  return !!sa && sa === sb;
}
// The others let go, each into the bet Pikkit kept. ids: every ID this sync read; spans: the times it read whole, so an ID
// of one of them that is not in ids is gone from Pikkit. Gone alone is not enough: the slip's kept bet must have taken in
// the dollars (pkAdd) since the other was read, or, for one combined before this was here, be the larger with the other gone
// at two syncs. (Two bets of the same dollars are never one of them, and a bet skipped by one reading is there at the next.) An "I bet"
// note Pikkit gave no bet of its own goes the same way, if made before the dollars were seen. What can't be placed stays,
// and the log says so.
// When Pikkit saw a kept bet, off its ID (0: no ID of Pikkit's).
// How far back a read of Pikkit's list went: the newest of its last five bets, not the oldest it has. The list is not in order of
// ID alone: on 12-26 an old bet came up among the new ones, and 734 bets that were only not read were taken for gone.
const nvPkReach = rows => Math.max(0, ...rows.slice(-5).map(r => nvPkIdAt({ xid: r && r._id })));
const nvPkIdAt = b => { const id = String((b && b.xid) || '').split('-').pop(); return /^[0-9a-f]{24}$/.test(id) ? parseInt(id.slice(0, 8), 16) * 1000 : 0; };
function nvPkMerged(ids, spans, now) {
  const lb = nvLb(), pk = lb.pikkit, all = Object.values(lb.ledger).filter(b => b && NV_PK_SYNC.has(b.book) && (b.via === 'export' || b.via === 'note'));
  const raw = b => String(b.xid || '').split('-').pop(), idAt = nvPkIdAt;
  const here = all.filter(b => b.xid && ids.has(raw(b))), out = [], lost = [];
  // (pkMiss: when it was first missing. pkGone was its name until 12-26, whose first sync marked 734 for nothing: those are dropped)
  for (const b of all) if (b.pkGone) { if (b.pkGone < Date.UTC(2026, 11, 26)) b.pkMiss = b.pkGone; delete b.pkGone; delete b.pkSeen2; }
  for (const b of here) { delete b.pkMiss; delete b.pkSeen2; }
  let gone = all.filter(b => b.xid && !ids.has(raw(b)) && idAt(b) && spans.some(([u, v]) => idAt(b) > u && idAt(b) < v));
  // (more than a handful at once is a reading gone wrong, not bets put together: none is touched)
  if (gone.length > 30) { console.log('[pikkit] ' + gone.length + ' kept bets not in what was read' + nvPkWho() + ': too many to be combined ones, none looked at'); gone = []; }
  const loose = all.filter(b => b.via === 'note' && !b.xid && b.graded !== 'hand');
  for (const b of [...gone, ...loose].sort((p, q) => q.stake - p.stake)) {
    const seen = b.pkMiss || 0;
    if (b.xid && !seen) b.pkMiss = now;
    const k = here.filter(o => nvPkSlipSame(b, o)).sort((p, q) => (q.pkAdd || 0) - (p.pkAdd || 0) || q.stake - p.stake)[0];
    const fits = k && (b.xid ? k.stake > b.stake * 1.02 && ((b.stake <= (k.pkAdd || 0) * 1.02 && k.pkAddAt > (b.pkAddAt || 0)) || (seen && seen < now))
      : k.merged && b.at < k.pkAddAt && b.stake <= (k.pkAdd || 0) * 1.02);
    if (!fits) { if (b.xid) { if (seen) b.pkSeen2 = 1; lost.push(b); } continue; }   // (pkSeen2: looked for twice, and in no bet)
    k.pkAdd = Math.max(0, Math.round(((k.pkAdd || 0) - b.stake) * 100) / 100);
    k.merged = true;
    if (b.stake > 0) k.parts = (k.parts || 1) + (b.parts || 1);
    for (const f of ['row', 'board', 'key', 'team', 'p0', 'p0at', 'p0src', 'fair', 'built', 'r', 'rough', 'legkey', 'starts']) if ((k[f] === undefined || k[f] === null || k[f] === '') && b[f] !== undefined && b[f] !== null && b[f] !== '') k[f] = b[f];
    if (b.via === 'note') (pk.unbet || (pk.unbet = {}))[b.id] = now;   // (the device sending it again does not bring it back)
    delete lb.ledger[b.id];
    out.push(b.id);
    console.log('[pikkit] one of several bets Pikkit now has as one' + nvPkWho() + ': ' + b.book + ' ' + [b.player, b.label].filter(Boolean).join(' · ').slice(0, 120) + ' · $' + b.stake + ' in the $' + k.stake + ' at ' + (k.xAll || k.x) + 'x');
  }
  if (lost.length) console.log('[pikkit] bets kept that Pikkit no longer lists' + nvPkWho() + ', left as they are: ' + lost.slice(0, 15).map(b => b.book + ' ' + [b.player, b.label].filter(Boolean).join(' · ').slice(0, 80) + ' $' + b.stake + ' ' + (b.res || 'open') + (b.pkSeen2 ? ' (looked for twice)' : '')).join(' | ') + (lost.length > 15 ? ' and ' + (lost.length - 15) + ' more' : ''));
  if (out.length) { nvDbDrop(out); lb.review.at = 0; }
  return out.length;
}
function nvPikkitNotes() {
  const gone = [], list = Object.values(nvLb().ledger).filter(o => o && o.via === 'export');
  for (const n of Object.values(nvLb().ledger).filter(b => b && b.via === 'note' && (NV_PK_SYNC.has(b.book) || b.flag) && !b.xid).sort((a, b) => a.at - b.at)) { const id = nvLedgerNoteOfExport(n, list); if (id) gone.push(id); }
  if (gone.length) { nvDbDrop(gone); nvLb().review.at = 0; nvLedgerSave(); console.log('[pikkit] ' + gone.length + ' Novig notes matched to Pikkit\'s bets'); }
  return gone.length;
}
// The "I bet" notes joined to a Pikkit bet since 12-5, read once more (Max, 12-22, on nine Novig wins kept on slips that
// lost: "Update"). They were joined by game and price before the rule was tightened on 12-15, and a sync reads a week
// back, so they were never looked at again. Once a session, after a sync, at the read-ahead's turn: only the bets a note
// holds are given to nvLedgerImport, which lets go of one that is not the note's own (nvSameBet) and keeps the bet under
// its own legs. No other bet is touched, so one let go before does not come back. A note left with no bet (note.off) is
// matched to one the ledger has, and with none anywhere on Pikkit goes as nvPikkitUnbet's do. Cut short (a redeploy, an
// error of Pikkit's), it goes on by itself from the page it was on (pikkit.re, nvPikkitRejoinOn; until 12-22 it started
// over, on the next sync alone, and four restarts in an hour kept it from its end).
const NV_PK_RE_FROM = Date.UTC(2026, 11, 5);
async function nvPikkitRejoin(sid, from) {
  const lb = nvLb(), pk = lb.pikkit;
  if (!pk || pk.rejoined || lb.pkRe) return;
  const held = () => new Set(Object.values(lb.ledger).filter(b => b && b.via === 'note' && b.xid && b.noted && b.at >= NV_PK_RE_FROM).map(b => b.xid));
  const re = pk.re || null, want = re ? re.want : held().size;
  if (!want) { pk.rejoined = Date.now(); nvPikkitSave(); return; }
  lb.pkRe = true;
  try {
    const all = [];
    // (a page back from where it was: a bet settled or taken off Pikkit since moves the rest up)
    let off = Math.max(0, (re ? re.off : from) - NV_PIKKIT_PAGE), n = re ? re.n : 0;
    if (re) console.log('[pikkit] old "I bet" notes' + nvPkWho() + ': the reading goes on from bet ' + off);
    for (;;) {
      const rows = await nvPikkitPages(sid, null, 0, 1, off);
      if (lb.pikkit !== pk) return;   // (another session since)
      const read = BET_EXPORT.readPikkit(rows, { books: pk.books, leagues: pk.leagues }).bets, mine = held(), bets = read.filter(b => mine.has(b.xid) || (b.dummy && (lb.ledger['px:' + b.xid] || {}).via === 'export' && !lb.ledger['px:' + b.xid].dummy));   // (and one kept with its dummy leg not said: nvDummyOn)
      all.push(...read);
      if (bets.length) {
        const was = Object.values(lb.ledger).filter(b => bets.some(e => e.xid === b.xid) && b.via === 'note'), o = nvLedgerImport('', 0, { bets, bad: [] });
        n += bets.length;
        if (o.unjoined) for (const b of was) if (!bets.some(e => e.xid === b.xid)) b.off = 1;
      }
      const last = rows.length ? parseInt(String(rows[rows.length - 1]._id).slice(0, 8), 16) * 1000 : 0;
      if (rows.next === null || !(last > NV_PK_RE_FROM)) break;
      off = rows.next;
      if (bets.length) nvLedgerSave();   // (note.off with it)
      pk.re = { off, n, want }; nvPikkitSave();
    }
    nvPikkitNotes();
    // (the pages read before it was cut short are not in hand: every bet kept, the ones outside the tool too, stands for them)
    if (re) all.push(...Object.values(lb.ledger).filter(b => b && b.xid), ...Object.values(lb.others || {}).filter(o => o && o.src === 'pikkit'));
    const un = pk.unbet || (pk.unbet = {}), ids = [];
    let let_ = 0;
    for (const b of Object.values(lb.ledger).filter(b => b && b.off)) {
      let_++; delete b.off;
      if (b.xid || b.graded === 'hand' || all.some(e => nvSameBet(b, nvWithStart(e, b)))) continue;
      un[b.id] = Date.now(); ids.push(b.id); delete lb.ledger[b.id];
      console.log('[pikkit] "I bet" note with no bet of its own on Pikkit, let go' + nvPkWho() + ': ' + b.book + ' ' + b.player + ' · ' + (b.label || '') + ' · $' + b.stake + ' · ' + new Date(b.at).toISOString());
    }
    if (ids.length) nvDbDrop(ids);
    lb.review.at = 0; nvLedgerSave();
    pk.rejoined = Date.now(); delete pk.re;
    nvPikkitSave();
    console.log('[pikkit] old "I bet" notes read again' + nvPkWho() + ': ' + n + ' of ' + want + ', ' + let_ + ' let go of a bet not theirs, ' + ids.length + ' of those with none of their own');
  } finally { lb.pkRe = false; }
}
// One cut short goes on: looked for every minute, on a session that has synced and is not refused. Asks nothing once done.
setInterval(() => nvLbEach(() => {
  const lb = nvLb(), pk = lb.pikkit;
  if (!pk || !pk.synced || pk.rejoined || lb.pkRe || lb.pkBusy || lb.down) return;
  NV_PK_ALS.run('bg', () => nvPikkitRejoin(pk.sid, 0)).catch(e => console.log('[pikkit] old "I bet" notes not read again' + nvPkWho() + ', tried again in a minute: ' + e.message));
}), Number(process.env.PIKKIT_REJOIN_MS) || 60000).unref();
// "I bet" notes Pikkit never had (Max, 12-5: "if I click I bet and after 24 hours it can't find a match, you can
// delete it. I prob didn't bet it"): a Novig or ProphetX note made over 24 hours ago, matched to no bet of Pikkit's
// and given no result by hand, is let go. Only after a sync that read past the note's time and was not cut short,
// with every book of what it read named (a bet of a book not named could be the note's). And against every bet the
// sync read, any league, single or parlay (not only the ones kept): a note of a bet another tool keeps is not let
// go. The note's id is kept with the session (pikkit.unbet, two weeks), so the device sending it again (it keeps
// its notes three days past the game) does not bring it back (nvLedgerNote).
const NV_UNBET_MS = 24 * 3600 * 1000, NV_UNBET_KEEP = 14 * 24 * 3600 * 1000;
function nvPikkitUnbet(bets, rows, recent, cut, now) {
  const pk = nvLb().pikkit, books = pk.books || {}, un = pk.unbet || (pk.unbet = {});
  for (const k of Object.keys(un)) if (!(un[k] > now - NV_UNBET_KEEP)) delete un[k];
  if (cut || rows.some(r => r && r.institution_id && !books[r.institution_id])) return 0;
  // how far back the week's read went: to the account's first bet, or to its oldest bet read (Pikkit's time for a
  // bet is when it saw it, at or after the note's)
  // (nvPkReach: not the oldest bet read, which may be an old one come up among the new, 12-26)
  const from = recent.next === null ? 0 : recent.length ? nvPkReach(recent) : Infinity;
  if (!Number.isFinite(from)) return 0;
  const ids = [];
  for (const n of Object.values(nvLb().ledger)) {
    if (!n || n.via !== 'note' || !NV_PK_SYNC.has(n.book) || n.xid || n.res || !(n.at >= from) || !(n.at < now - NV_UNBET_MS)) continue;
    if (bets.some(e => nvSameBet(n, nvWithStart(e, n)))) continue;   // (a flag: Pikkit's bet of the same legs on either of its books, nvSameBet)
    console.log('[pikkit] "I bet" note not found on Pikkit after 24 h, let go' + nvPkWho() + ': ' + n.book + ' ' + n.player + ' · ' + (n.label || '') + ' · $' + n.stake + ' · ' + new Date(n.at).toISOString());
    un[n.id] = now; ids.push(n.id);
    delete nvLb().ledger[n.id];
  }
  if (ids.length) { nvDbDrop(ids); nvLb().review.at = 0; }
  return ids.length;
}
app.post('/api/nba/pikkit-sync', async (req, res) => {
  if (!nvLedgerAuth(req, res)) return;
  if (!nvLb().pikkit) return res.status(409).json({ error: 'Pikkit is not connected' });
  if (!NV_LEDGER_FILE) return res.status(503).json({ error: 'the server has nowhere to keep bets' });
  if (!(req.body || {}).force && !nvLb().pkBusy && nvLb().pikkit.synced && Date.now() - nvLb().pikkit.synced < 60000) return res.json({ ok: true, pikkit: true, recent: true, synced: nvLb().pikkit.synced });
  try {
    // (an answer within 25 s, 12-5: a sync waiting minutes on the budget was cut off on the phone, "Load failed".
    // A longer one goes on, and the page asks again.)
    const run = nvPikkitSyncRun(), out = await Promise.race([run, new Promise(ok => setTimeout(() => ok(null), NV_PK_ROUTE_MS).unref())]);
    if (!out) { run.catch(e => console.log('[pikkit] not synced' + nvPkWho() + ': ' + e.message)); return res.json({ ok: true, pending: true, synced: nvLb().pikkit && nvLb().pikkit.synced }); }
    res.json(Object.assign({ ok: true, bets: Object.keys(nvLb().ledger).length, kept: NV_STATE_KEPT, synced: nvLb().pikkit && nvLb().pikkit.synced }, out));
  } catch (e) { console.log('[pikkit] not synced' + nvPkWho() + ': ' + e.message); res.status(e.code === 401 ? 401 : e.code === 409 ? 409 : 502).json({ error: e.message }); }
});
const NV_PK_ROUTE_MS = Math.max(1000, Number(process.env.PIKKIT_ROUTE_MS) || 25000);
// This book's sync, or the one already under way: its asks go first on Pikkit's budget (nvPkPace, 'sync').
function nvPikkitSyncRun() {
  const lb = nvLb();
  if (!lb.pkBusy) lb.pkBusy = NV_PK_ALS.run('sync', nvPikkitSync).finally(() => { lb.pkBusy = null; });
  return lb.pkBusy;
}
// The sync on its own (Max, 12-5: ProphetX bets of 12-4 with no result the next morning): it ran only when Open bets
// was opened, so a settled Novig or ProphetX bet waited for the page. From then every book with a Pikkit session was synced
// every 15 minutes; with PIKKIT_SYNC_MIN set it still is, each that many minutes, unless the page synced it in that time
// or its session is refused. Off unless PIKKIT_SYNC_MIN is set (Max, 12-8: "instead of an auto refresh, i rather tell it when to refresh"):
// the page's refresh button syncs Novig's and ProphetX's bets from Pikkit.
const NV_PK_SYNC_EVERY = Number(process.env.PIKKIT_SYNC_MIN) > 0 ? Math.max(0.05, Number(process.env.PIKKIT_SYNC_MIN)) * 60000 : 0;
function nvPikkitSyncAll() {
  if (!NV_LEDGER_FILE) return;
  nvLbEach(() => {
    const lb = nvLb();
    if (!lb.pikkit || lb.pkBusy || (lb.down && lb.down.sid === lb.pikkit.sid)) return;
    if (lb.pikkit.synced && Date.now() - lb.pikkit.synced < NV_PK_SYNC_EVERY - 60000 && !lb.pikkit.cut && lb.pikkit.backfilled) return;   // (one cut short, or still reading the history: again now)
    nvPikkitSyncRun().catch(e => console.log('[pikkit] not synced on its own' + nvPkWho() + ': ' + e.message));   // (a sync that ran says so: "[ledger] Pikkit read")
  });
}
// Kalshi read every night at midnight, Central time, as Max's phone has the day (Max, 12-17: "Just make it auto pull
// from Kalshi every night at midnight to double check I didn't add any bets on Kalshi. Overwrite any odds and amount
// that match legs"): the owner's settlements graded (nvLedgerSettle) and his whole history read (nvLedgerHistory:
// combos bought on Kalshi's app kept, a bet of the ledger's given the account's dollars and price, the Wife account's
// read). Bet history's own hourly read, while the page is open, goes on as before. NV_NIGHT_KALSHI=0 turns it off.
const NV_NIGHT_TZ = process.env.NV_NIGHT_TZ || 'America/Chicago';
let NV_NIGHT_LAST = '';
function nvNightKalshi() {
  if (process.env.NV_NIGHT_KALSHI === '0' || !NV_KALSHI_ON || !NV_LEDGER_FILE) return;
  const now = new Date(), day = now.toLocaleDateString('en-CA', { timeZone: NV_NIGHT_TZ }), hour = Number(now.toLocaleString('en-US', { timeZone: NV_NIGHT_TZ, hour: 'numeric', hourCycle: 'h23' }));
  if (hour !== 0 || NV_NIGHT_LAST === day) return;
  NV_NIGHT_LAST = day;
  console.log('[ledger] midnight Kalshi read (' + day + ', ' + NV_NIGHT_TZ + ')');
  nvLbRun(nvLbFor(KA.owner), () => nvLedgerSettle(true, true).catch(() => {}).then(() => nvLedgerHistory(true)))
    .catch(e => console.log('[ledger] midnight Kalshi read failed: ' + e.message));
}
setTimeout(nvNightKalshi, 15000).unref(); setInterval(nvNightKalshi, 60000).unref();
if (NV_PK_SYNC_EVERY) setTimeout(() => { nvPikkitSyncAll(); setInterval(nvPikkitSyncAll, NV_PK_SYNC_EVERY).unref(); }, Math.min(2 * 60000, NV_PK_SYNC_EVERY)).unref();
const NV_PIKKIT_SID = /^[A-Za-z0-9._~+\/=:-]{16,512}$/;
app.post('/api/nba/pikkit-connect', async (req, res) => {
  if (!nvLedgerAuth(req, res)) return;
  if (!nvLb().pkFile) return res.status(503).json({ error: 'the server has nowhere to keep the session' });
  const sid = String((req.body || {}).session || '').trim();
  if (!NV_PIKKIT_SID.test(sid)) return res.status(400).json({ error: 'that is not a Pikkit session ID' });
  let v;
  try { v = await nvPikkitGet('/login/validate', null, sid, { raw: true }); } catch (e) { return res.status(502).json({ error: 'Pikkit could not be reached: ' + e.message }); }
  if (v.status !== 200) return res.status(400).json({ error: 'Pikkit refused the session (' + v.status + '): log in again on app.pikkit.com and tap Connect Pikkit again', status: v.status });
  nvLb().pikkit = { sid, at: Date.now(), books: (nvLb().pikkit && nvLb().pikkit.books) || {}, leagues: (nvLb().pikkit && nvLb().pikkit.leagues) || {} };
  if (nvLb().down && nvLb().down.sid !== sid) { nvLb().down = null; clearTimeout(nvLb().downT); }
  nvPikkitSave();
  console.log('[pikkit] connected' + nvPkWho() + (NV_PK_HOLD > Date.now() ? ' (asks still paused ' + Math.ceil((NV_PK_HOLD - Date.now()) / 1000) + ' s for the 429)' : ''));
  const d = v.data && typeof v.data === 'object' ? v.data : {};
  res.json({ ok: true, pro: d.isWebsiteEligible !== false, at: nvLb().pikkit.at });
});
app.delete('/api/nba/pikkit-connect', (req, res) => {
  if (!nvLedgerAuth(req, res)) return;
  nvLb().pikkit = null; nvPikkitSave();
  console.log('[pikkit] disconnected' + nvPkWho());
  res.json({ ok: true });
});
// Connected or not, and since when (the session ID itself is never sent back).
app.get('/api/nba/pikkit-connect', (req, res) => {
  if (!nvLedgerAuth(req, res)) return;
  res.json({ connected: !!nvLb().pikkit, at: nvLb().pikkit ? nvLb().pikkit.at : null, synced: nvLb().pikkit ? nvLb().pikkit.synced || null : null, refused: nvPkDownState() });
});
// One page of the open bets, as Pikkit sends them, and the first one's detail: to see their shape.
// How far back Pikkit's bets go (Max, 12-3: "Can you find the cutoff. How far does Pikkit api go"): every page
// of /user/bets, newest first, to the end (10,000 at most): how many, the oldest and newest, by book and by month.
app.get('/api/nba/pikkit-history', async (req, res) => {
  if (!nvLedgerAuth(req, res)) return;
  if (!nvLb().pikkit) return res.status(409).json({ error: 'Pikkit is not connected' });
  const sid = nvLb().pikkit.sid, t0 = Date.now();
  let rows;
  try { rows = await nvPikkitPages(sid, null, 0, 500); }
  catch (e) { return res.status(e.code === 401 ? 401 : 502).json({ error: e.message }); }
  await nvPikkitName(sid, rows).catch(() => {});
  const books = nvLb().pikkit.books || {}, at = r => /^[0-9a-f]{24}$/.test(String(r && r._id)) ? parseInt(r._id.slice(0, 8), 16) * 1000 : null;
  const byBook = {}, byMonth = {}, byLeague = {}, lgs = nvLb().pikkit.leagues || {};
  let oldest = null, newest = null;
  for (const r of rows) {
    const t = at(r); if (!t) continue;
    oldest = oldest === null ? t : Math.min(oldest, t); newest = newest === null ? t : Math.max(newest, t);
    const b = books[r.institution_id] || r.institution_id || '?', k = byBook[b] || (byBook[b] = { n: 0, oldest: t, newest: t, open: 0, profit: 0, staked: 0, sgp: 0, sgpProfit: 0 });
    k.n++; k.oldest = Math.min(k.oldest, t); k.newest = Math.max(k.newest, t); if (String(r.status).toUpperCase() === 'PLACED') k.open++;
    // Pikkit's own profit on the settled ones (Max, 12-3: "my novig profit is $28k on novig app"), all and the
    // same-game parlays alone (what is kept here)
    const pf = Number(r.profit), sg = Array.isArray(r.picks) && r.picks.length >= 2 && r.is_sgp !== false && (r.is_sgp === true || new Set(r.picks.map(p => p && p.linking_context && p.linking_context.event).filter(Boolean)).size === 1);
    if (Number.isFinite(pf) && String(r.status).toUpperCase() !== 'PLACED') { k.profit += pf; if (sg) k.sgpProfit += pf; }
    if (Number(r.amount) > 0) k.staked += Number(r.amount); if (sg) k.sgp++;
    const m = new Date(t).toISOString().slice(0, 7); byMonth[m] = (byMonth[m] || 0) + 1;
    // each book's bets by league (a parlay across leagues under each), the league as Pikkit names it
    const ls = [...new Set((r.picks || []).map(p => p && p.linking_context && p.linking_context.league).filter(Boolean).map(l => lgs[l] || BET_EXPORT.PIKKIT_LEAGUES[l] || 'unnamed'))];
    const bl = byLeague[b] || (byLeague[b] = {}); for (const l of ls.length ? ls : ['none']) bl[l] = (bl[l] || 0) + 1;
  }
  // the ledger's oldest Novig bet, beside it: what Pikkit would have to reach
  const led = Object.values(nvLb().ledger).filter(b => b && b.book === 'novig' && b.at > 0).map(b => b.at);
  res.json({ count: rows.length, capped: rows.length >= 500 * NV_PIKKIT_PAGE, oldest, newest, byBook, byMonth, byLeague, ledgerNovigOldest: led.length ? Math.min(...led) : null, ledgerNovig: led.length, took: Date.now() - t0 });
});
app.get('/api/nba/pikkit-probe', async (req, res) => {
  if (!nvLedgerAuth(req, res)) return;
  if (!nvLb().pikkit) return res.status(409).json({ error: 'Pikkit is not connected' });
  const sid = nvLb().pikkit.sid, out = { at: Date.now() };
  try {
    const f = await nvPikkitGet('/user/bets/filters', null, sid);
    out.filtersStatus = f.status;
    if (f.status === 401 || f.status === 403) return res.status(401).json(Object.assign(out, { error: 'Pikkit refused the session (' + f.status + '): connect again' }));
    const open = f.status === 200 ? nvPikkitOpenFilter(f.data) : null;
    out.openFilter = open;
    if (!open) out.filters = f.data;   // to see why the open filter was not found
    const b = await nvPikkitGet('/user/bets', Object.assign({ offset: 0, limit: 20 }, open || {}), sid);
    out.betsStatus = b.status; out.bets = b.data;
    const first = Array.isArray(b.data) ? b.data[0] : null, id = first && (first._id || first.id || first.bet_id);
    if (id) { const d = await nvPikkitGet('/bet/' + encodeURIComponent(id), { tz: 'America/New_York', region_code: '' }, sid); out.firstStatus = d.status; out.first = d.data; }
  } catch (e) { return res.status(e.code === 401 ? 401 : 502).json(Object.assign(out, { error: (e.code === 401 ? '' : 'Pikkit could not be reached: ') + e.message })); }
  res.json(out);
});
// ---- Pikkit SGP prices (Max, 12-3: a Discord screenshot, "Have you connected your Pikkit so it can see SGP
// odds"; "i have pro"). Pikkit Pro's bet slip prices a same-game parlay at each book (from app.pikkit.com's own
// code, 12-3): POST /betslip { outcomes: [{ outcome_id, selected: true }], region_code } answers { is_sgp,
// parlay: { options: [{ institution_name, odds, sgp_support, sgp_error ("INVALID_COMBINATION"), suspended,
// adjustments }] }, straight, outcomes }. The legs' outcome_ids come from a game's markets (GET /event/{id},
// GET /event/odds/{id}) or a player's (GET /player/odds/{id}); games from GET /events/search { q, league } and
// players from GET /search { q }. Not used by the boards yet: this probe shows Pikkit's answers raw, to learn their
// shape. GET /api/nba/pikkit-sgp-probe
//   ?q=Brunson           searches Pikkit (games and players), then opens the first game it finds and prices two
//                        of its legs from different markets as an SGP
//   ?event=<id>          opens that game (its markets and the outcome_ids found in them), and prices two legs
//   ?outcomes=<id>,<id>  prices exactly those legs
//   &region=NJ           the region to price in (else the one Pikkit's login gives); &raw=1 the whole answers
async function nvPikkitPost(route, body, sid) {
  await nvPkPace(sid);
  const r = await fetch(NV_PIKKIT_API + route, { method: 'POST', headers: { Authorization: sid, Accept: 'application/json', 'Content-Type': 'application/json', Origin: 'https://app.pikkit.com', Referer: 'https://app.pikkit.com/' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch (_) { data = text.slice(0, 500); }
  nvPkHeard(sid, route, r, data);
  nvPkThrowDown(sid, r.status);
  return { status: r.status, data };
}
// Every object in an answer that carries an outcome_id, with the names around it (market, player, label, odds).
function nvPikkitOutcomes(data, most) {
  const out = [], seen = new Set();
  const walk = (x, ctx, depth) => {
    if (!x || typeof x !== 'object' || depth > 14 || out.length >= most) return;
    if (Array.isArray(x)) { for (const y of x) walk(y, ctx, depth + 1); return; }
    const c = Object.assign({}, ctx);
    for (const k of ['market_name', 'market', 'name', 'title', 'display_value', 'player_name', 'header']) if (typeof x[k] === 'string' && x[k]) c[k] = x[k];
    const id = x.outcome_id != null ? x.outcome_id : x.parent_outcome_id;
    if (id != null && !seen.has(String(id))) {
      seen.add(String(id));
      const o = { outcome_id: String(id) };
      for (const k of ['market_name', 'market', 'player_name', 'header', 'title', 'name', 'display_value', 'label', 'line', 'value', 'odds', 'american_odds', 'side']) if (x[k] != null && typeof x[k] !== 'object') o[k] = x[k]; else if (c[k] != null && o[k] == null) o['ctx_' + k] = c[k];
      out.push(o);
    }
    for (const v of Object.values(x)) if (v && typeof v === 'object') walk(v, c, depth + 1);
  };
  walk(data, {}, 0);
  return out;
}
function nvPikkitFind(x, key, depth) {
  if (!x || typeof x !== 'object' || (depth || 0) > 8) return undefined;
  if (!Array.isArray(x) && x[key] != null && typeof x[key] !== 'object') return x[key];
  for (const v of Object.values(x)) { const f = nvPikkitFind(v, key, (depth || 0) + 1); if (f !== undefined) return f; }
  return undefined;
}
const nvPikkitCut = (d, raw) => raw ? d : (typeof d === 'string' ? d : JSON.stringify(d).length > 6000 ? JSON.stringify(d).slice(0, 6000) + ' …(cut: &raw=1 for all)' : d);
app.get('/api/nba/pikkit-sgp-probe', async (req, res) => {
  if (!(nvBetsAuth(req, res) && nvOwnerAuth(req, res))) return;   // (the boards' Pikkit prices: the owner's session)
  if (!nvLb().pikkit) return res.status(409).json({ error: 'Pikkit is not connected' });
  const sid = nvLb().pikkit.sid, raw = req.query.raw === '1', out = { at: Date.now(), steps: [] };
  const step = (name, r) => { out.steps.push({ name, status: r.status, data: nvPikkitCut(r.data, raw) }); return r; };
  try {
    const v = await nvPikkitGet('/login/validate', null, sid);
    if (v.status === 401 || v.status === 403) return res.status(401).json({ error: 'Pikkit refused the session (' + v.status + '): connect again' });
    const region = String(req.query.region || nvPikkitFind(v.data, 'region_code') || '');
    out.region = region; out.pro = v.data && typeof v.data === 'object' ? v.data.isWebsiteEligible : undefined;
    let event = req.query.event ? String(req.query.event) : null;
    let ids = req.query.outcomes ? String(req.query.outcomes).split(',').map(s => s.trim()).filter(Boolean) : null;
    if (!ids && !event && req.query.q) {
      const q = String(req.query.q).slice(0, 80);
      const ev = step('events/search', await nvPikkitGet('/events/search', { q }, sid));
      step('search', await nvPikkitGet('/search', { q }, sid));
      const list = Array.isArray(ev.data) ? ev.data : ev.data && (ev.data.events || ev.data.data || ev.data.results);
      const first = Array.isArray(list) ? list.find(e => e && e._id) : null;
      if (first) event = String(first._id); else event = nvPikkitFind(ev.data, '_id') || null;
    }
    if (!ids && event) {
      out.event = event;
      const e1 = step('event', await nvPikkitGet('/event/' + encodeURIComponent(event), null, sid));
      const e2 = step('event/odds', await nvPikkitGet('/event/odds/' + encodeURIComponent(event), null, sid));
      const found = nvPikkitOutcomes(e1.data, 400).concat(nvPikkitOutcomes(e2.data, 400));
      out.outcomes = found.slice(0, 120); out.outcomesFound = found.length;
      // two legs from different markets
      const mk = o => o.market_name || o.ctx_market_name || o.market || o.ctx_market || o.header || o.ctx_header || o.ctx_title || '';
      const a = found[0], b = a && found.find(o => o.outcome_id !== a.outcome_id && mk(o) !== mk(a));
      if (a && b) ids = [a.outcome_id, b.outcome_id];
    }
    if (ids && ids.length) {
      out.priced = ids;
      const bs = step('betslip', await nvPikkitPost('/betslip', { outcomes: ids.map(id => ({ outcome_id: id, selected: true })), region_code: region }, sid));
      const opts = bs.data && bs.data.parlay && Array.isArray(bs.data.parlay.options) ? bs.data.parlay.options : null;
      if (opts) out.sgp = { is_sgp: bs.data.is_sgp, books: opts.map(o => ({ book: o.institution_name || o.name || o.institution_id, odds: o.odds, sgp_support: o.sgp_support, sgp_error: o.sgp_error, suspended: o.suspended, adjustments: o.adjustments })) };
    } else if (!event) out.hint = 'give ?q=<player or team>, ?event=<Pikkit event id> or ?outcomes=<id>,<id>';
  } catch (e) { return res.status(e.code === 401 ? 401 : 502).json(Object.assign(out, { error: (e.code === 401 ? '' : 'Pikkit could not be reached: ') + e.message })); }
  res.json(out);
});
// ---- The sportsbooks' own SGP prices, through Pikkit (Max, 12-3, the opened row's four-book panel: "lets add it
// here"). A board slip's legs are found among Pikkit's markets and priced on Pikkit Pro's bet slip, which answers
// each linked book's SGP price for them (DraftKings, FanDuel and the like) or why it has none. The legs: the slip's
// player by Pikkit's search (GET /search { q }), his markets (GET /player/odds/{id}), and his game's (GET
// /event/odds/{id}) for a game line; each Pikkit outcome is read by its words (betExport.legOf, as Pikkit's bets
// are) and matched to a leg by the same key the boards and Pikkit's bets are matched by (nvNflLegKey; one player's
// NBA props by stat, line and side). Nothing is bet. Kept per slip until its game starts (NV_PKSGP), served on the
// row as `pikkit` { at, books: [{ book, x } | { book, why }], why }.
const NV_PK_REGION = String(process.env.PIKKIT_REGION || 'KS').trim().toUpperCase();   // the state the books are priced in
const NV_PKSGP = new Map();   // `${league}:${key}` -> { at, starts, books, why, legs }
const NV_PK_PLAYER = new Map();   // nvNorm(name) -> { at, id, odds }
const NV_PK_PID = new Map();   // nvNorm(name) -> { at, id }: his Pikkit id, from its search
let NV_PK_BUSY = false;
const NV_PK_TRIES = Math.max(1, Math.min(8, Number(process.env.PIKKIT_SGP_TRIES) || 4));   // asks of one combination, a second apart
const nvPkOdds = v => {   // a book's price as decimal: Pikkit sends decimal (its bets' odds) or American, as a number or text
  if (v && typeof v === 'object') v = v.decimal != null ? v.decimal : v.value != null ? v.value : v.american;
  const s = String(v == null ? '' : v).trim(), n = Number(s.replace(/^\+/, ''));
  if (!s || !Number.isFinite(n)) return null;
  if (/^[+-]/.test(s) || Math.abs(n) >= 100) return n >= 100 ? 1 + n / 100 : n <= -100 ? 1 + 100 / -n : null;
  return n > 1 ? n : null;
};
// One leg's key, a board's or a Pikkit outcome's: an NFL leg by nvNflLegKey, any other by the player's last name, the stat, line and side.
function nvPkKey(L, player, nfl) {
  if (nfl) return nvNflLegKey(L, player);
  const st = NV_STAT1[L.stat] || String(L.stat || ''), ln = Number(L.line);
  if (!st) return '';
  if (st === 'dd') return nvLastName(L.who || player) + '|dd|' + nvLegSide(L);
  return Number.isFinite(ln) ? nvLastName(L.who || player) + '|' + st + '|' + ln + '|' + (nvLegSide(L) === 'under' ? 'under' : 'over') : '';
}
// Every outcome in a Pikkit answer, read as a leg: [{ id, L, words }]. Pikkit's odds (app.pikkit.com's code, and
// Max's first press, 12-3: "Pikkit has no market for pts 9.5, tpm 1.5" when this looked for outcome_id) are a list of
// markets { _id, name ("player_points"), display_name ("Points"), display_type, outcomes }; a "binary_single"
// market's outcomes are the picks, a "binary_multi" one's are rows { _id, value (the line), outcomes: [picks] }. A pick
// is { _id (what the bet slip takes), name: over | under | yes | no | home | away, value (its line), odds,
// short_display_name }. Its words: its side, its line and its market's name ("over 9.5 Points"), read by legOf.
const NV_PK_SIDES = new Set(['over', 'under', 'yes', 'no', 'home', 'away']);
function nvPkOutcomes(data, player, mine) {   // mine: a player's own markets (every pick his)
  const out = [], seen = new Set();
  const pick = (o, mkt, rowVal) => {
    if (!o || typeof o !== 'object' || o._id == null || seen.has(String(o._id))) return;
    const side = String(o.name || '').toLowerCase();
    if (!NV_PK_SIDES.has(side)) return;
    seen.add(String(o._id));
    const v = o.value != null && Number.isFinite(Number(o.value)) ? Number(o.value) : rowVal != null && Number.isFinite(Number(rowVal)) ? Number(rowVal) : null;
    const mname = String(mkt.display_name || '').trim() || String(mkt.name || '').replace(/^player_/, '').replace(/_/g, ' ');
    let words;
    if (side === 'over' || side === 'under') words = (/team/i.test(mname) && o.short_display_name ? o.short_display_name + ' ' : '') + side + ' ' + (v != null ? v : '') + ' ' + mname;
    else if (side === 'home' || side === 'away') words = String(o.short_display_name || '') + ' ' + (v != null && /spread|handicap|line/i.test(mname) ? (v > 0 ? '+' : '') + v + ' ' : '') + mname;   // a spread's pick with its number: "Titans +3.5 Spread"
    else words = (v != null ? (side === 'yes' ? 'over ' : 'under ') + v + ' ' : '') + mname;
    words = words.replace(/\s+/g, ' ').trim();
    const L = BET_EXPORT.legOf(words.replace(/\bTDs\b/g, 'TD').replace(/\bRush\s+Att\.?(?=\s|$)/gi, 'Rush Attempts').replace(/\bPass\s+Comp\.?(?=\s|$)/gi, 'Pass Completions'));
    if (!L.stat) { const L2 = BET_EXPORT.legOf(words.replace(mname, String(mkt.name || '').replace(/_/g, ' '))); if (L2.stat) Object.assign(L, L2); }
    if ((side === 'yes' || side === 'no') && v == null) { L.side = side === 'yes' ? 'over' : 'under'; if (L.stat === 'TD') L.line = 0.5; }
    L.who = mine ? player : L.player || L.team || player;
    const brand = o.display_info && (o.display_info.brand_id || o.display_info.brand) || o.brand_id || o.institution_id || null;
    out.push({ id: String(o._id), L, brand: brand != null ? String(brand).slice(0, 40) : null, odds: o.odds, words: (words + (o.odds != null ? ' ' + o.odds : '')).slice(0, 100) });
  };
  const walk = (x, depth) => {
    if (!x || typeof x !== 'object' || depth > 12 || out.length > 4000) return;
    if (Array.isArray(x)) { for (const y of x) walk(y, depth + 1); return; }
    if (Array.isArray(x.outcomes) && (x.display_name || x.name) && !NV_PK_SIDES.has(String(x.name || '').toLowerCase())) {
      for (const o of x.outcomes) {
        if (o && Array.isArray(o.outcomes)) o.outcomes.forEach(q => pick(q, x, o.value));
        else pick(o, x, null);
      }
      return;
    }
    for (const v of Object.values(x)) if (v && typeof v === 'object') walk(v, depth + 1);
  };
  walk(data, 0);
  return out;
}
// What a Pikkit answer looks like, in a line (for a slip whose legs found nothing): its keys and its first item's, two deep.
function nvPkShape(x) {
  const one = (v, d) => Array.isArray(v) ? '[' + v.length + (v.length ? ': ' + one(v[0], d + 1) : '') + ']' : v && typeof v === 'object' ? (d > 2 ? '{…}' : '{' + Object.keys(v).slice(0, 14).map(k => k + (v[k] && typeof v[k] === 'object' ? ':' + one(v[k], d + 1) : '=' + String(v[k]).slice(0, 24))).join(', ') + '}') : String(v).slice(0, 40);
  try { return one(x, 0).slice(0, 900); } catch (_) { return '?'; }
}
// The player Pikkit knows by this name: his _id from its search.
// Max, 12-3, Mahomes 34+ PASS ATT · 22+ CMP: "Still missing Pikkit odds". Every read of him since 20:00 answered
// "Pikkit had no odds for Patrick Mahomes (500)" while Kelce's and Walker's read fine. Pikkit lists him as "Patrick
// Mahomes II"; nvNorm drops the "II", so more than one of its search's hits has his name, and the first one found
// (an id whose odds Pikkit can't serve) was kept for the day. Now every hit with his name is kept, the search by his
// last name adds its own, and each is asked in turn until one has odds; the one that does is kept.
async function nvPkSearchIds(sid, q, k, ids) {   // k: the name's nvNorm, or a test of a hit's name
  const fits = typeof k === 'function' ? k : nm => nvNorm(nm) === k;
  const s = await nvPikkitGet('/search', { q: String(q).slice(0, 60) }, sid);
  if (s.status === 401 || s.status === 403) { const e = new Error('Pikkit refused the session: connect again'); e.code = 401; throw e; }
  const walk = (x, d) => {
    if (!x || typeof x !== 'object' || d > 8) return;
    if (Array.isArray(x)) { x.forEach(y => walk(y, d + 1)); return; }
    const nm = x.name || x.full_name || x.display_name || x.title;
    if (x._id && nm && fits(String(nm)) && !x.home_team && !x.event_info && !ids.some(c => c.id === String(x._id))) ids.push({ id: String(x._id), nm: String(nm).slice(0, 40), exact: String(nm).trim() === String(q).trim() });
    Object.values(x).forEach(v => walk(v, d + 1));
  };
  walk(s.data, 0);
  return s.status;
}
async function nvPkPlayer(sid, name) {
  const k = nvNorm(name), hit = NV_PK_PLAYER.get(k);
  if (hit && Date.now() - hit.at < 5 * 60000) return hit;
  const oddsOf = async id => {
    // (once: a 500 was asked again a second and a half later, 12-3, but the asks count against Pikkit's limit now and
    // the 500s are mostly a stale id of the same name, the next one tried below)
    return nvPikkitGet('/player/odds/' + encodeURIComponent(id), null, sid);
  };
  // the id that answered is kept for the day (the books' lines below re-read his odds every few minutes, not his search)
  const known = NV_PK_PID.get(k);
  if (known && Date.now() - known.at < 12 * 3600 * 1000) {
    const o = await oddsOf(known.id);
    if (o.status === 200) { const out = { at: Date.now(), id: known.id, odds: o.data, why: null }; NV_PK_PLAYER.set(k, out); return out; }
    NV_PK_PID.delete(k);   // it stopped answering: search again
  }
  const ids = [], tried = [];
  const tryAll = async () => {
    ids.sort((x, y) => (y.exact ? 1 : 0) - (x.exact ? 1 : 0));
    for (const c of ids) {
      if (c.done || tried.length >= 3) continue;
      c.done = true;
      const o = await oddsOf(c.id);
      if (o.status === 200) {
        NV_PK_PID.set(k, { at: Date.now(), id: c.id });
        if (tried.length) console.log('[pikkit] ' + name + ': odds under "' + c.nm + '" (' + c.id + '), after ' + tried.join(', '));
        return { at: Date.now(), id: c.id, odds: o.data, why: null };
      }
      tried.push('"' + c.nm + '" ' + c.id + ' ' + o.status);
    }
    return null;
  };
  await nvPkSearchIds(sid, name, k, ids);
  let got = await tryAll();
  // none of the full name's hits answered (or there were none): his last name's hits too
  const last = String(name).trim().split(/\s+/).filter(w => !/^(jr|sr|ii|iii|iv|v)\.?$/i.test(w)).pop() || '';
  if (!got && last && nvNorm(last) !== k) { await nvPkSearchIds(sid, last, k, ids); got = await tryAll(); }
  if (got) { NV_PK_PLAYER.set(k, got); return got; }
  if (!ids.length) { const out = { at: Date.now(), id: null, why: 'Pikkit\'s search has no player named ' + name }; NV_PK_PLAYER.set(k, out); return out; }
  const out = { at: Date.now(), id: ids[0].id, odds: null, why: 'Pikkit had no odds for ' + name + ' (' + (tried.length === 1 ? tried[0].replace(/.* /, '') : tried.length + ' players of that name: ' + tried.join('; ')) + ')' };
  NV_PK_PLAYER.set(k, out);
  return out;
}
// A teammate's leg on a player's slip (Max, 12-3: "Travis Kelce · Mahomes 22+ CMP · 4+ REC" read "Pikkit has no market
// for Mahomes 22+ CMP": only the slip's own player's markets were read, and the board's leg names the passer by his last
// name alone). His full name: the leg's own (who), else a player of that last name on the boards' slips of the same
// league whose game starts with this one, else Pikkit's search by the last name. Each is read (nvPkPlayer) and the
// first whose Pikkit odds are for this slip's game (its event_id) is taken; with no event to check, the first with odds.
const NV_PK_MATE = new Map();   // `${event or starts}:${last}` -> { at, name }
async function nvPkMate(sid, league, row, last, hint, event) {
  const ck = (event || row.starts || row.key || '') + ':' + last, kept = NV_PK_MATE.get(ck);
  const ok = async name => {
    const pl = await nvPkPlayer(sid, name);
    if (!pl.id || !pl.odds) return null;
    const ev = nvPkFind(pl.odds, 'event_id');
    return !event || ev == null || String(ev) === String(event) ? { name, odds: pl.odds } : null;
  };
  if (kept && Date.now() - kept.at < 6 * 3600 * 1000) { const m = await ok(kept.name); if (m) return m; NV_PK_MATE.delete(ck); }
  const names = [], add = n => { n = String(n || '').trim(); if (n && /\s/.test(n) && nvLastName(n) === last && !names.some(x => nvNorm(x) === nvNorm(n))) names.push(n); };
  add(hint);
  let lg = ''; try { lg = NV_PY_LEAGUE(league); } catch (_) { /* no league */ }
  const st = Number(row.starts) || 0;
  for (const [bk, B] of NV_BOARDS) {
    let blg = ''; try { blg = NV_PY_LEAGUE(bk.split(':')[0]); } catch (_) { continue; }
    if (blg !== lg) continue;
    for (const r of (B.rows || new Map()).values()) {
      if (!r || (st && r.starts && Math.abs(Number(r.starts) - st) > 15 * 60000)) continue;
      for (const n of String(r.player || '').split(' + ')) add(n);
      for (const L of r.legs || []) if (L && L.who) add(L.who);
    }
  }
  const tried = new Set();
  const tryNames = async () => {
    for (const n of names) {
      if (tried.has(nvNorm(n)) || tried.size >= 6) continue;
      tried.add(nvNorm(n));
      const m = await ok(n);
      if (m) { NV_PK_MATE.set(ck, { at: Date.now(), name: n }); return m; }
    }
    return null;
  };
  let m = await tryNames();
  if (m) return m;
  const hits = [];
  await nvPkSearchIds(sid, last.charAt(0).toUpperCase() + last.slice(1), nm => /\s/.test(nm.trim()) && nvLastName(nm) === last, hits);
  hits.forEach(h => add(h.nm));
  m = await tryNames();
  if (m) console.log('[pikkit-sgp] ' + row.player + '\'s leg of "' + last + '" read as ' + m.name + '\'s');
  return m;
}
function nvPkFind(x, key, d) {
  if (!x || typeof x !== 'object' || (d || 0) > 10) return undefined;
  if (!Array.isArray(x) && x[key] != null && typeof x[key] !== 'object') return x[key];
  for (const v of Object.values(x)) { const f = nvPkFind(v, key, (d || 0) + 1); if (f !== undefined) return f; }
  return undefined;
}
async function nvPkPrice(league, row) {
  if (!nvLb().owner) return nvLbRun(nvLbGet('owner'), () => nvPkPrice(league, row));   // the boards' Pikkit prices: the owner's session
  const sid = nvLb().pikkit.sid, nfl = NV_PY_LEAGUE(league) === 'nfl', players = String(row.player || '').split(' + ').map(s => s.trim()).filter(Boolean);
  if (!players.length) return { why: 'a slip with no player: not looked up on Pikkit' };
  // Max, 12-3: "pick kansas for the state" (PIKKIT_REGION to change it); the login's own region only without one
  if (NV_PK_REGION) { nvLb().pikkit.region = NV_PK_REGION; nvLb().pikkit.regionFrom = 'set here: Kansas'; }
  if (!nvLb().pikkit.region) { const v = await nvPikkitGet('/login/validate', null, sid); if (v.status === 200) { const d = v.data || {}; nvLb().pikkit.region = String(d.region_code || nvPkFind(d, 'region_code') || ''); nvLb().pikkit.regionFrom = 'login: region_code ' + JSON.stringify(d.region_code === undefined ? 'missing' : d.region_code) + ', keys ' + Object.keys(d).slice(0, 30).join(' '); nvPikkitSave(); } }
  const pool = [];
  let event = null, rawOdds = null;
  for (const p of players) {
    const pl = await nvPkPlayer(sid, p);
    if (!pl.id || !pl.odds) return { why: pl.why || 'Pikkit has nothing for ' + p };
    rawOdds = rawOdds || pl.odds;
    pool.push(...nvPkOutcomes(pl.odds, p, true));
    event = event || nvPkFind(pl.odds, 'event_id') || null;
  }
  const want = row.legs.map(L => nvPkKey(L, players.length === 1 ? players[0] : (L.who || players[0]), nfl));
  // a teammate's leg ("Mahomes 22+ CMP" on Kelce's slip): his own markets (nvPkMate)
  const have = new Set(players.map(nvLastName)), mates = new Map(), mateMiss = new Set();
  row.legs.forEach((L, i) => {
    const w = want[i] ? want[i].split('|')[0] : '';
    if (!w || /^(h1)?(cover|win|tt|total)$/.test(w) || have.has(w)) return;
    const hint = L.who && /\s/.test(String(L.who).trim()) ? String(L.who).trim() : '';
    if (!mates.has(w) || (!mates.get(w) && hint)) mates.set(w, hint);
  });
  for (const [last, hint] of mates) {
    const m = await nvPkMate(sid, league, row, last, hint, event).catch(e => { if (e.code === 401) throw e; return null; });
    if (m) { pool.push(...nvPkOutcomes(m.odds, m.name, true)); have.add(last); } else mateMiss.add(last);
  }
  // a game line (a spread, a moneyline, a total) is in the game's markets, not the player's
  const gameNote = [];
  if (want.some((k, i) => k && !pool.some(o => nvPkKey(o.L, o.L.who, nfl) === k))) {
    // the game: the player's odds' event_id, else Pikkit's game search by a team on the slip (Max, 12-3, Daniels · TEN
    // moneyline: "this should be an easy SGP to price via pikkit")
    if (!event) {
      const teams = [...new Set(want.map(k => (k.match(/^(?:h1)?(?:cover|win|tt)\|([A-Z]+)/) || [])[1]).concat([row.team]).filter(Boolean).map(nvNflTeam))];
      for (const t of teams) {
        if (event) break;
        const q = NV_NFL_NICK[t] ? NV_NFL_NICK[t] : t;
        const ev = await nvPikkitGet('/events/search', { q }, sid).catch(() => null);
        const list = ev && ev.status === 200 ? (Array.isArray(ev.data) ? ev.data : ev.data && (ev.data.events || ev.data.data || ev.data.results)) : null;
        const st = Number(row.starts) || 0, when = e => { for (const k of ['start_time', 'starts_at', 'commence_time', 'start', 'date', 'scheduled', 'game_time']) { const v = e && e[k]; const ms = typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v); if (Number.isFinite(ms)) return ms; } return null; };
        const hits = Array.isArray(list) ? list.filter(e => e && e._id) : [];
        const pick = hits.find(e => st && when(e) && Math.abs(when(e) - st) < 6 * 3600 * 1000) || (hits.length === 1 ? hits[0] : null);
        gameNote.push('game search "' + q + '": ' + (ev ? ev.status : 'no answer') + ', ' + hits.length + ' games' + (pick ? ', took ' + pick._id : ''));
        if (pick) event = String(pick._id);
      }
    }
    if (event) {
      const e = await nvPikkitGet('/event/odds/' + encodeURIComponent(event), null, sid);
      const got = e.status === 200 ? nvPkOutcomes(e.data, players[0]) : [];
      pool.push(...got);
      gameNote.push('game ' + event + ' odds: ' + e.status + ', ' + got.length + ' picks' + (got.length ? '' : ' (' + nvPkShape(e.data).slice(0, 300) + ')'));
      gameNote.push(...got.filter(o => !(o.L.stat && NV_NFL_PROPS.has(NV_STAT1[o.L.stat] || o.L.stat))).slice(0, 40).map(o => o.words + ' => ' + nvPkKey(o.L, o.L.who, nfl)));
    } else gameNote.push('no game found: the player\'s odds have no event_id');
  }
  const find = k => (k ? pool.find(o => nvPkKey(o.L, o.L.who, nfl) === k) : null);
  const flip = k => (/\|over$/.test(k) ? k.replace(/\|over$/, '|under') : /\|under$/.test(k) ? k.replace(/\|under$/, '|over') : '');
  const ids = [], opp = [], miss = [];
  row.legs.forEach((L, i) => {
    const o = find(want[i]), q = find(flip(want[i] || ''));
    const w = want[i] ? want[i].split('|')[0] : '';
    if (o) { ids.push(o.id); opp.push(q ? q.id : null); } else miss.push(String(L.text || L.label || (L.stat + ' ' + L.line)) + (mateMiss.has(w) ? ' (no player named ' + w.charAt(0).toUpperCase() + w.slice(1) + ' in this game read from Pikkit)' : ''));
  });
  if (miss.length) {
    // what the game's answer held, in the log (a game line that is never found: its picks as read, and the keys wanted)
    if (gameNote.length) console.log('[pikkit-sgp] ' + row.player + ' · ' + miss.join(', ') + ': wanted ' + want.filter(Boolean).join(' ; ') + ' | ' + gameNote.join(' | ').slice(0, 3000));
    return { why: 'Pikkit has no market for ' + miss.join(', ') + (pool.length ? '' : ' (no markets read from its answer)'), seen: gameNote.concat(pool.length ? pool.slice(0, 60).map(o => o.words + ' => ' + nvPkKey(o.L, o.L.who, nfl)) : [nvPkShape(rawOdds)]) };
  }
  // The slip as asked, then (Max, 12-3: "pull all 4 sides of the SGPs and then calc FV") every other combination of
  // its legs' sides, where each leg has its other side on Pikkit: 4 for two legs, 8 for three. Each book's prices for
  // all of them are its whole market on these legs; its hold taken out, what is left of our combination is its fair
  // value (nvPkFv). The combinations are asked one after another, half a second apart.
  const combos = [ids.map(() => 0)];
  const sides = row.legs.length <= 3 && opp.every(Boolean);
  if (sides) for (let m = 1; m < (1 << ids.length); m++) combos.push(ids.map((_, i) => (m >> i) & 1));
  const asked = [];
  let raw = null;
  // Pikkit's bet slip fills in each book's SGP price as the book answers it (Max, 12-3: Jarrett Allen 16+ PTS · 10+ REB
  // priced at Fanatics alone here, while Pikkit's own app had Novig +280, BetMGM +195, theScore +179; the logs show
  // the same slip asked twice a minute apart getting different books). So a combination is asked again, a second
  // apart, while a book that could still answer has no price yet: the first combination up to NV_PK_TRIES times, the
  // others until every book that priced the first has priced them too. A book's latest answer with a price is kept.
  const read = o => {
    const book = String(o.institution_name || o.name || o.institution_id || '?').slice(0, 30), x = nvPkOdds(o.odds);
    if (o.suspended) return { book, why: 'suspended', done: true };
    if (o.sgp_error) return { book, why: o.sgp_error === 'INVALID_COMBINATION' ? 'won\'t combine these legs' : String(o.sgp_error).toLowerCase().replace(/_/g, ' '), done: true };
    if (o.sgp_support === false) return { book, why: 'no SGPs', done: true };
    return x > 1 ? Object.assign({ book, x: Math.round(x * 1000) / 1000, done: true }, o.adjustments ? { adj: true } : {}) : { book, why: 'no price' };
  };
  let firstPriced = null;
  for (let c = 0; c < combos.length; c++) {
    const legIds = combos[c].map((f, i) => (f ? opp[i] : ids[i]));
    const got = new Map();   // book -> its best answer so far
    let tries = 0, ok = false, bad = '';
    for (; tries < (c ? NV_PK_TRIES - 1 : NV_PK_TRIES); tries++) {
      await new Promise(r => setTimeout(r, c || tries ? (tries ? 1000 : 500) : 0));
      const bs = await nvPikkitPost('/betslip', { outcomes: legIds.map(id => ({ outcome_id: id, selected: true })), region_code: nvLb().pikkit.region || '' }, sid);
      if (bs.status === 401 || bs.status === 403) return { why: 'Pikkit refused the session (' + bs.status + '): connect again' };
      const opts = bs.data && bs.data.parlay && Array.isArray(bs.data.parlay.options) ? bs.data.parlay.options : null;
      if (bs.status !== 200 || !opts) { bad = 'Pikkit\'s bet slip answered ' + bs.status + (typeof bs.data === 'string' ? ': ' + bs.data.slice(0, 120) : ''); continue; }
      ok = true;
      if (!c && !raw) raw = nvPkRaw(bs.data);
      if (raw) raw.push('combination ' + (c + 1) + ' ask ' + (tries + 1) + ' (' + legIds.join(',') + '): ' + opts.map(o => String(o.institution_name || '?') + ' ' + JSON.stringify(o.odds) + (o.adjustments ? ' adj ' + JSON.stringify(o.adjustments).slice(0, 160) : '') + (o.sgp_error ? ' ' + o.sgp_error : '')).join(' | '));
      for (const o of opts) { const e = read(o), had = got.get(e.book); if (!had || e.x > 1 || (!(had.x > 1) && e.done)) got.set(e.book, e); }
      const all = [...got.values()];
      // the first combination: done once every book has a price or a reason (a book that never answers, DraftKings
      // here, takes every ask); the others: once every book that priced the first has priced this one
      const waiting = c ? (firstPriced || []).filter(b => !(got.get(b) && got.get(b).done)) : all.filter(e => !e.done);
      if (!waiting.length) break;
    }
    if (!ok) { if (!c) return { why: bad || 'Pikkit\'s bet slip gave no answer', ids }; asked.push(null); continue; }
    const list = [...got.values()].map(e => { const o = Object.assign({}, e); delete o.done; return o; });
    if (!c) firstPriced = list.filter(e => e.x > 1).map(e => e.book);
    asked.push(list);
  }
  const name = (cmb) => cmb.map((f, i) => { const L = row.legs[i], sd = nvLegSide(L) === 'under' ? 'under' : 'over'; const yn = /^(td|dd|TD|double-double)$/.test(String(L.stat || '')), o = f ? (sd === 'over' ? 'U' : 'O') : (sd === 'over' ? 'O' : 'U'); return yn ? (o === 'O' ? 'Y' : 'N') : o; }).join('/');
  const books = asked[0].map(b => {
    const out = Object.assign({}, b);
    if (!sides) { out.fvWhy = row.legs.length > 3 ? 'over 3 legs: the other sides not asked' : 'a leg has no other side on Pikkit'; return out; }
    const es = asked.map(a => a && a.find(o => o.book === b.book)), xs = es.map(e => (e && e.x > 1 ? e.x : null));
    out.sides = xs.map((x, c) => Object.assign({ s: name(combos[c]), x }, es[c] && es[c].adj ? { adj: true } : {}));
    if (!(b.x > 1)) return out;
    if (xs.some(x => !x)) { out.fvWhy = 'No ' + out.sides.filter(o => !o.x).map(o => o.s).join(', '); return out; }   // (Max, 12-3: "just say No U/U")
    // (Max, 12-3: Fanatics 6+ CAR · 1+ TD at +520 read as FV +837 with a 51% hold: "I doubt they had no TD"). A
    // combination Pikkit marks adjusted was priced on other legs than asked; a hold past 50% means one of the prices
    // is not what it says. Either way the book gets no FV, its prices still shown.
    // (the hold is kept whenever every combination is priced, FV or not: Max, 12-3, "some are missing hold")
    const fv = nvPkFv(xs);
    out.hold = fv.hold;
    const adj = out.sides.filter(o => o.adj).map(o => o.s);
    if (adj.length) { out.fvWhy = 'Adj ' + adj.join(', '); return out; }
    // (Max, 12-3: theScore 4+ REC · 30+ YDS at +120 / +389 / +513 / -115, hold 36%: real, its SGPs are dear. Past 50% a price is off.)
    if (fv.hold > 0.5 || fv.hold < -0.02) { out.fvWhy = 'Hold ' + (fv.hold * 100).toFixed(0) + '%'; out.holdOff = fv.hold; return out; }
    Object.assign(out, fv);
    return out;
  }).sort((a, b) => (b.x || 0) - (a.x || 0));
  const cand = row.legs.map((L, i) => 'leg ' + (i + 1) + ' (' + want[i] + ') picks on Pikkit: ' + pool.filter(o => nvPkKey(o.L, o.L.who, nfl) === want[i] || nvPkKey(o.L, o.L.who, nfl) === flip(want[i] || '')).map(o => o.id + (o.id === ids[i] ? '*' : '') + ' ' + (o.L.side || '') + ' ' + o.odds + (o.brand ? ' book ' + o.brand : '')).join(' | '));
  return { books, ids, combos: combos.map(name), seen: ['state sent to Pikkit: ' + JSON.stringify(nvLb().pikkit.region || '') + (nvLb().pikkit.regionFrom ? ' (' + nvLb().pikkit.regionFrom + ')' : '')].concat(cand, raw || []) };
}
// Pikkit's bet slip answer, kept with a slip to look at (Max, 12-3: only Fanatics priced Sam Merrill's slip, every
// other book "no price"): its shape, then each book's parlay option and each leg's straight options as sent.
function nvPkRaw(d) {
  const j = v => { try { return JSON.stringify(v).slice(0, 400); } catch (_) { return '?'; } };
  const out = ['shape: ' + nvPkShape(d)];
  const opts = d && d.parlay && Array.isArray(d.parlay.options) ? d.parlay.options : [];
  out.push('parlay (' + opts.length + ' options): ' + j(Object.assign({}, d && d.parlay, { options: undefined })));
  for (const o of opts) out.push('  ' + j(o));
  const st = d && Array.isArray(d.straight) ? d.straight : [];
  st.forEach((L, i) => { out.push('leg ' + (i + 1) + ': ' + j(Object.assign({}, L, { options: undefined }))); (Array.isArray(L.options) ? L.options : []).slice(0, 14).forEach(o => out.push('  ' + j(o))); });
  return out.slice(0, 80);
}
// A book's fair value on our combination (its first price) from its prices on every combination of the legs' sides
// (together they cover every outcome once): the implied chances q = 1/x sum to S = 1 + the hold. Taken out four ways
// (Max, 12-3: "Can we always do worst case"): multiplicative q/S; additive q - (S-1)/n; power q^k with k making them
// sum to 1; Shin. The FV is the worst case: the lowest chance of the four for our combination (the longest price), so
// a slip is never better against a book than its least kind reading. Each method's FV is kept too.
function nvPkFv(xs) {
  const q = xs.map(x => 1 / x), S = q.reduce((a, b) => a + b, 0), n = q.length;
  const mult = q[0] / S, add = q[0] - (S - 1) / n;
  let lo = 0.2, hi = 10;
  for (let i = 0; i < 80; i++) { const k = (lo + hi) / 2; q.reduce((a, v) => a + Math.pow(v, k), 0) > 1 ? lo = k : hi = k; }
  const pow = Math.pow(q[0], (lo + hi) / 2);
  // Shin: p_i = (sqrt(z^2 + 4(1-z) q_i^2 / S) - z) / (2(1-z)), z making them sum to 1
  const shinP = z => q.map(v => (Math.sqrt(z * z + 4 * (1 - z) * v * v / S) - z) / (2 * (1 - z)));
  let zl = 0, zh = 0.99;
  for (let i = 0; i < 80; i++) { const z = (zl + zh) / 2; shinP(z).reduce((a, b) => a + b, 0) > 1 ? zl = z : zh = z; }
  const shin = S > 1 ? shinP((zl + zh) / 2)[0] : mult;
  const r = p => (p > 0 && p < 1 ? Math.round(10000 / p) / 10000 : null);
  const m = { mult: r(mult), add: r(add), pow: r(pow), shin: r(shin) };
  const ok = Object.entries(m).filter(([, v]) => v > 1);
  const [worst, fv] = ok.reduce((w, e) => (e[1] > w[1] ? e : w), ['mult', m.mult]);
  return { hold: Math.round((S - 1) * 10000) / 10000, fv, fvBy: worst, fvs: m, fvPow: m.pow };
}
// Compare's Fetch PM and Fetch Pikkit answer within 25 s (Max, 12-5: "No connection?" under a slip, after Fetch PM).
// A slip's fetch can take a minute or three (its own book asked again, then the others, each up to 90 s), and the
// phone gives up on a request that long ("Load failed", as Pikkit's sync did 12-5): the page said "no connection"
// while the server went on and the prices came in after. With { soon: true } a fetch still going at 25 s is answered
// { pending: true } and goes on; how it ended is kept here, and /api/nba/best gives it (late) for the page to show.
// The scanner tabs' Fetch PM asks the same way since 12-5 (Max: "takes a time. Often doesn't work": the phone dropped
// one press in three, 7 to 52 s in, in Railway's request log), and /api/nba/novig-scan gives late too. Without soon
// (the scanner tabs' Fetch Pikkit) the route answers when done, as before.
const NV_LATE = new Map();   // 'pm|' or 'pk|' + league + '|' + key -> { at, busy, why }
function nvReplySoon(req, res, tag) {
  const b = req.body || {};
  if (!b.soon) return (code, body) => res.status(code).json(body);
  const id = tag + '|' + String(b.league || '') + '|' + String(b.key || '');
  NV_LATE.set(id, { at: Date.now(), busy: true, why: null });
  for (const [k, v] of NV_LATE) if (Date.now() - v.at > 15 * 60000) NV_LATE.delete(k);
  let sent = false;
  const t = setTimeout(() => { sent = true; res.status(202).json({ pending: true }); }, NV_PK_ROUTE_MS);
  return (code, body) => {
    clearTimeout(t);
    NV_LATE.set(id, { at: Date.now(), busy: false, why: code >= 400 ? String((body && body.error) || 'error ' + code).slice(0, 200) : (body && body.legsWhy ? 'Legs not priced again: ' + String(body.legsWhy).slice(0, 200) : null) });
    if (!sent) { sent = true; res.status(code).json(body); }
  };
}
// The same for any route that answers with res.status(code).json(body) (Max, 12-5: "Fix everywhere"): with { soon: true }
// in the request, a route still going at 25 s answers { pending: true } (202) and goes on, and its answer is kept in
// NV_LATE under id. The phone gave up on these too, in Railway's request log: the ↻, the Bet buttons, My bets. keep:
// the answer itself is kept (a bet's, read once by its maker at /api/nba/bet-late; nvLateNow never sends it).
// Call it after the route's passcode check.
function nvSoonRes(req, res, id, keep) {
  const soon = !!(req.body && req.body.soon);
  if (!id || !(soon || keep)) return;   // (a Bet's is kept with or without soon: nvBetAgain reads it)
  NV_LATE.set(id, { at: Date.now(), busy: true, why: null });
  for (const [k, v] of NV_LATE) if (Date.now() - v.at > 15 * 60000) NV_LATE.delete(k);
  const status = res.status.bind(res), json = res.json.bind(res);
  let sent = false, code = 200;
  const t = soon ? setTimeout(() => { if (!sent) { sent = true; status(202); json({ pending: true }); } }, NV_PK_ROUTE_MS) : null;
  res.status = c => { code = c; return res; };
  res.json = body => {
    clearTimeout(t);
    NV_LATE.set(id, Object.assign({ at: Date.now(), busy: false, why: code >= 400 ? String((body && body.error) || 'error ' + code).slice(0, 200) : null },
      keep ? { code, body } : {}));
    if (!sent) { sent = true; status(code); json(body); }
    return res;
  };
}
// (only the fetches' and refreshes' ends, which name a board's slip: never a bet's, nor My bets')
function nvLateNow() {
  const out = {};
  for (const [k, v] of NV_LATE) if (/^(pm|pk|rq)\|/.test(k) && Date.now() - v.at < 10 * 60000) out[k] = { busy: v.busy, why: v.why };
  return out;
}
// A Bet the phone lost the answer to (Max, 12-5): the page names each press (ticket, made on the phone) and asks here
// how it ended. Never bought again from here: what the server did is read back. GET /api/nba/bet-late?t=<ticket>.
const nvBetTicket = t => (/^[A-Za-z0-9-]{12,48}$/.test(String(t || '')) ? 'bet|' + t : null);
// One press is one bet (12-28, Max: "Fix all"): the same request delivered twice, by the network or a proxy in between,
// bought twice. A press has a ticket of its own (betTicket on the pages), so one the server has had already is not bought
// again: it is answered as the first was, once that has ended, or { pending: true } after 25 s (the page then asks
// bet-late). Two presses on one combo are two tickets, and both go in, as Max wants (12-26: "Open it all up").
// True: this request is answered here. For as long as NV_LATE keeps the first (15 minutes), and not past a restart.
function nvBetAgain(res, id) {
  if (!id || !NV_LATE.has(id)) return false;
  console.log('[bet] the same press delivered twice: not bought again');
  const t0 = Date.now(), look = () => {
    const e = NV_LATE.get(id);
    if (e && !e.busy) return res.status(e.code || 200).json(e.body || {});
    if (!e || Date.now() - t0 >= NV_PK_ROUTE_MS) return res.status(202).json({ pending: true });
    setTimeout(look, 200);
  };
  look();
  return true;
}
app.get('/api/nba/bet-late', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const id = nvBetTicket(req.query.t), e = id && NV_LATE.get(id);
  if (!e) return res.status(404).json({ error: 'the server has no word of this bet' });
  res.json(e.busy ? { busy: true } : { busy: false, code: e.code || 200, body: e.body || null });
});
// POST /api/nba/pikkit-sgp { league, wide, key, soon }: the opened row's "Sportsbooks (Pikkit)" button, and "Fetch all 4 books" beside it.
app.post('/api/nba/pikkit-sgp', async (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const k0 = nvCheck(req, 'kalshi'), kc = k0.ok ? k0 : nvCheck(req, 'kalshi', false, 'X-Kalshi-Peek');
  if (!kc.ok) return nvDeny(res, kc);
  if (!nvLb().pikkit) return res.status(409).json({ error: 'Pikkit is not connected (My bets, Novig (Pikkit))' });
  const { league, wide, key } = req.body || {};
  const B = NV_BOARDS.get(`${league}:${wide ? 1 : 0}`), row = B && B.rows.get(String(key));
  if (!row || !Array.isArray(row.legs) || !row.legs.length) return res.status(404).json({ error: 'that slip is no longer on the board' });
  if (NV_PK_BUSY) return res.status(429).json({ error: 'Pikkit is pricing another slip' });
  NV_PK_BUSY = true;
  const reply = nvReplySoon(req, res, 'pk');
  // The legs priced again too, beside it (Max, 12-3: "why does fetch PM reprice the FVs? i think pikkit button should do
  // that"): the slip's ↻ on its own board. A board with no ↻ of
  // its own (ProphetX), or another slip being refreshed, leaves the legs as they were and says so.
  const noOwn = !!NV_OWN_SCRIPT[league] && !nvKalshi(league) && !nvPx(league);
  const legs = noOwn ? Promise.resolve('this board prices its slips on a Fetch only')
    : new Promise(ok => nvRequote(league, wide, key, why => ok(why || null), kc.acct || KA.owner, { reread: true }));
  let r, legsWhy;
  try { [r, legsWhy] = await Promise.all([nvPkPrice(league, row).catch(e => ({ why: (e.code === 401 ? '' : 'Pikkit could not be reached: ') + e.message })), legs]); }
  finally { NV_PK_BUSY = false; }
  const e = Object.assign({ at: Date.now(), starts: row.starts || 0, books: r.books || null, why: r.why || null }, r.seen ? { seen: r.seen } : {});
  NV_PKSGP.set(league + ':' + row.key, e);
  console.log('[pikkit-sgp] ' + league + ' ' + String(row.player || '') + ' · ' + String(row.label || '') + ': ' + (r.books ? r.books.map(b => b.book + ' ' + (b.x ? b.x + 'x' : b.why)).join(' | ') : r.why));
  const now = B.rows.get(String(key));
  reply(200, Object.assign({ pikkit: e, now: Date.now() }, now ? { row: nvServe(league, now, true) } : {}, legsWhy ? { legsWhy } : {}, r.seen ? { seen: r.seen } : {}));
});
function nvPkOf(league, row) {
  const e = NV_PKSGP.get(league + ':' + row.key);
  if (!e) return null;
  if ((e.starts && e.starts <= Date.now()) || e.at < Date.now() - 36 * 3600 * 1000) { NV_PKSGP.delete(league + ':' + row.key); return null; }
  return e;
}
// ---- Every sportsbook's two-way price on a player's lines, through Pikkit, shown under the leg (Max, 12-3: "We could
// probably pull all books lines via Pikkit instead of just fd and pinny ... Say which books."). SHOWN ONLY (Max, 12-9:
// "i liked showing the FVs from the other books. i just dont know if i want them used"): until 12-9 these were blended
// into a leg's fair value; that blend is gone (26b550d) and is not back. No scanner reads these prices: nothing in a
// Python process asks for them, and there is no route for one to ask. The server writes them on the copy of a row
// that goes to a page (nvLegNotes, in nvServe), beside the row's own numbers, which it does not touch.
// Pikkit's bet slip prices one pick at every linked book (its "Place Bet" screen): POST /betslip answers `straight`,
// one entry a pick, its `options` each book's { institution_name, odds, suspended, adjustments } (adjustments: the
// book has the pick on another line, the app's orange dot; not this line's price, left out). So for a player: his
// picks (GET /player/odds/{id}, read as legs by nvPkOutcomes), the most even line of each stat and the next one
// (PIKKIT_SHARP_LINES) and the lines the boards' slips are on, every Over in one slip and every Under in another (no
// slip holds both sides of a line). A book with both sides of a line is a two-way price. Novig, Kalshi, Polymarket
// and ProphetX are the exchanges, the fair value's own side, and are left out here.
// Read ahead only (nvPkLinesWarm, every 10 minutes, one player at a time, last in Pikkit's line: nvPkPace's 'bg'). An
// answer older than NV_PKL_TTL is read again; one older than NV_PKL_OLD is not shown. BOOK_PRICES=0 turns it all off.
const NV_PKL = new Map();   // nvNorm(name) -> { at, lines: { stat: { line: { book: [q over, q under] } } }, names: { book: label }, why }
const NV_PKL_Q = [];   // the players to read, in the round's order: { name, lg, rank, game, g } (nvPkIndex's plan)
let NV_PKL_RUN = false;
const NV_PKL_LG = new Map();   // nvNorm(name) -> the league he was put in line for (marked on his read)
// (read again after 20 minutes, was 5, and used up to 45 minutes old, was 15: every scan pass asks for its players,
// and at 5 minutes that was most of what Pikkit limited, 12-3)
// PIKKIT_LINES_TTL_MIN (20): a player or game is read again after this many minutes. PIKKIT_AHEAD_MIN (10): how often
// the read-ahead goes round the boards (its first round that long after the start, a minute at most).
// PIKKIT_LINES_SHOW_H (6): how old a read is still shown under a leg, its age beside it (Max, 12-9: "still nothing for
// pikkit"; "i want the FV of the individual legs to show up, to compare to the PMs"). Was 45 minutes: one round of the
// boards' ~190 players takes hours at the read-ahead's share of Pikkit's budget, so most legs had no read young enough.
const NV_PKL_TTL = Math.max(1000, (Number(process.env.PIKKIT_LINES_TTL_MIN) > 0 ? Number(process.env.PIKKIT_LINES_TTL_MIN) : 20) * 60000),
  NV_PKL_OLD = Math.max(45 * 60000, 2 * NV_PKL_TTL, (Number(process.env.PIKKIT_LINES_SHOW_H) > 0 ? Number(process.env.PIKKIT_LINES_SHOW_H) : 6) * 3600e3);
const NV_PKL_EVERY = Math.max(5000, (Number(process.env.PIKKIT_AHEAD_MIN) > 0 ? Number(process.env.PIKKIT_AHEAD_MIN) : 10) * 60000);
// kept beside the boards, so a redeploy (several an hour) doesn't wipe them
const NV_PKL_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'pikkit_lines.json') : null;
try { if (NV_PKL_FILE) for (const [k, v] of Object.entries(JSON.parse(require('fs').readFileSync(NV_PKL_FILE, 'utf8')))) if (v && Date.now() - (v.tried || v.at) < NV_PKL_OLD) NV_PKL.set(k, nvPkStrip(v)); } catch (_) { /* none kept yet */ }
let NV_PKL_SAVE = null;
function nvPkLinesSave() {
  if (!NV_PKL_FILE || NV_PKL_SAVE) return;
  NV_PKL_SAVE = setTimeout(nvPkLinesWrite, 5000);
}
// a redeploy's SIGTERM writes a save still waiting (the last lines a round priced are not lost)
function nvPkLinesFlush() { if (NV_PKL_SAVE) { clearTimeout(NV_PKL_SAVE); nvPkLinesWrite(true); } }   // written before the exit, not after
function nvPkLinesWrite(sync) {
  const put = sync === true ? (f, t) => { const fsx = require('fs'); fsx.writeFileSync(f + '.tmp', t); fsx.renameSync(f + '.tmp', f); } : nvWriteWhole;
  { NV_PKL_SAVE = null; const cut = Date.now() - NV_PKL_OLD; put(NV_PKL_FILE, JSON.stringify(Object.fromEntries([...NV_PKL].filter(([, v]) => (v.tried || v.at) > cut))));
    nvPkIdsSave();
    if (NV_PKG_FILE) put(NV_PKG_FILE, JSON.stringify(Object.fromEntries([...NV_PKG].filter(([, v]) => v.lines && v.at > cut).map(([k, v]) => [k, Object.assign({ at: v.at, lines: v.lines, lat: v.lat, names: v.names || {} }, v.part ? { part: v.part } : {})])))); }
}
const NV_PKL_LINES = Math.max(1, Math.min(4, Number(process.env.PIKKIT_SHARP_LINES) || 2));
const NV_PKL_STATS = new Set(['pts', 'reb', 'ast', 'tpm', 'pra', 'pr', 'pa', 'ra', 'yds', 'rec', 'td', 'pyds', 'ryds', 'car', 'att', 'cmp', 'ptd', 'rry', 'g', 'sog', 'saves']);   // the NHL's goals, shots, saves (12-9); its points and assists are pts, ast
const NV_PK_EXCH = /novig|kalshi|polymarket|prophet/i;
// a book's short key and the name the page shows ("FD, Pinny, DK")
const NV_PK_BOOKS = [[/fanduel/i, 'fd', 'FD'], [/draft\s*kings/i, 'dk', 'DK'], [/pinnacle/i, 'pin', 'Pinny'], [/mgm/i, 'mgm', 'MGM'],
  [/caesars/i, 'czr', 'CZR'], [/fanatics/i, 'fan', 'Fanatics'], [/thescore|score\s*bet/i, 'score', 'theScore'], [/espn/i, 'espn', 'ESPN'], [/bet\s*365/i, '365', '365'],
  [/hard\s*rock/i, 'hr', 'Hard Rock'], [/rivers/i, 'br', 'BetRivers'], [/circa/i, 'circa', 'Circa'], [/bally/i, 'bally', 'Bally'],
  [/parx/i, 'parx', 'BetParx'], [/sporttrade/i, 'st', 'Sporttrade'], [/fliff/i, 'fliff', 'Fliff'], [/bovada/i, 'bov', 'Bovada'], [/betonline/i, 'bol', 'BetOnline']];
// Books never read (Max, 12-21: "Remove prize picks. Dumb book"): a pick'em app, not a sportsbook's price. Left out
// like an exchange, so it is on no leg's "other books" line and in no college line's sportsbook fair (book_lines.json).
const NV_PK_SKIP = /prize\s*picks/i;
// a kept read (pikkit_lines.json, pikkit_game_lines.json) with a skipped book's prices taken out, at any depth
function nvPkStrip(v) {
  if (!v || typeof v !== 'object') return v;
  for (const k of Object.keys(v)) { if (/^prizepicks$/i.test(k)) delete v[k]; else nvPkStrip(v[k]); }
  return v;
}
function nvPkBook(name) {
  const n = String(name || '').trim();
  if (!n || NV_PK_EXCH.test(n) || NV_PK_SKIP.test(n)) return null;
  const hit = NV_PK_BOOKS.find(([re]) => re.test(n));
  return hit ? { key: hit[1], label: hit[2] } : { key: n.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 16) || null, label: n.split(/\s+/)[0].slice(0, 14) };
}
// The lines the boards' slips have for a player, by stat ({ pts: Set(14.5, 19.5) }): asked of Pikkit beside the most even
// ones, so a slip on an alt line gets the books' price on its own line (Max, 12-3: Henderson's 15+ points showed only
// the books' 14+ and 13+, Pikkit's two most even lines).
const NV_PKL_WANT = 4;   // a stat's slip lines asked at most, the nearest the most even first
// A leg's own player when it is a teammate's named by his last name alone (Max, 12-3: "Mahomes 22+ CMP" on Travis
// Kelce's slip was counted as Kelce's line, so Mahomes's books were never asked for 21.5): that last name, else ''.
function nvPkMateLast(L, r) {
  if (!L || L.who) return '';
  const m = String(L.text || '').trim().match(/^((?:St\. )?[A-Z][A-Za-z.'-]+)\s/);
  if (!m || /^(over|under|anytime|no|yes|u\d.*)$/i.test(m[1])) return '';
  const last = nvLastName(m[1]);
  return last && !String(r.player || '').split(' + ').some(n => nvLastName(n) === last) ? last : '';
}
// The boards whose players' lines the books are read on: NBA, NFL and NHL (12-9: "add all sports that we have"). Each read
// is marked with its league (NV_PKL's lg), so an NHL "points" is never shown an NBA player's of the same name, or the other way.
// ---- Every sport's game lines (Max, 12-9: "add all sports that we have"; before it, college only, and the NBA's by
// its line key): the NBA, NFL and NHL by their teams' codes and nicknames (utils/teamnames.js, one table with the
// pages), college basketball and football by Novig's names, soccer's goals (its totals, team totals, first half's
// total; never its 3-way moneyline, corners or cards) by Novig's names. A leg's key is lineKey.gamePicks' name of
// Pikkit's pick: "tt|SEA|21.5", "over||45.5", "h1over||23.5", "cover|DAL|3.5" ("DAL -3.5"; its No "SEA +3.5"),
// "win|SEA|0" (the home team's; the away team's is its No). A quarter's line, a first half's winner or team total, a
// first touchdown and soccer's both-teams-score are not read (gamePicks skips them).
const NV_PK_GAME_SPORTS = new Set(['nba', 'nfl', 'nhl', 'cbb', 'cfb', 'soccer']);
const nvPkSport = board => { let lg = ''; try { lg = NV_PY_LEAGUE(String(board).split(':')[0]); } catch (_) { /* a board of no league */ } return NV_PK_GAME_SPORTS.has(lg) ? lg : ''; };
const NV_PK_PRO = (() => {   // lg -> { code: { codes, nick } }, each team under its first code
  const out = {}, T = require('./public/utils/teamnames.js');
  for (const lg of ['nba', 'nfl', 'nhl']) { out[lg] = {}; for (const [cs, full] of Object.entries(T[lg] || {})) { const codes = cs.split(' '); out[lg][codes[0]] = { codes, nick: full.split(' ').slice(1).join(' ') }; } }
  return out;
})();
// a book's code for a team ("TB", "TBL", "SA") as the table's first code, or null
const nvPkCode = (lg, c) => { c = String(c || '').toUpperCase(); const T = NV_PK_PRO[lg]; if (!T || !c) return null; if (T[c]) return c; const hit = Object.entries(T).find(([, t]) => t.codes.includes(c)); return hit ? hit[0] : null; };
// PIKKIT_LINE_GAMES (16): games a round; PIKKIT_LINE_SLIP (10): games a slip; PIKKIT_LINE_MIN_EV (0, in %): a game is
// read with a slip at this EV or better. (PIKKIT_COLLEGE_* of the first version still read.)
const nvPkEnv = (a, b, d) => { for (const k of [a, b]) { const v = process.env[k]; if (v != null && v !== '' && Number.isFinite(Number(v))) return Number(v); } return d; };
const NV_PK_LINE_GAMES = Math.max(0, nvPkEnv('PIKKIT_LINE_GAMES', 'PIKKIT_COLLEGE_GAMES', 16));
const NV_PK_LINE_EV = nvPkEnv('PIKKIT_LINE_MIN_EV', 'PIKKIT_COLLEGE_MIN_EV', 0) / 100;
const NV_PK_LINE_WANT = Math.max(1, Math.min(40, Math.round(nvPkEnv('PIKKIT_LINE_WANT', '', 10))));   // a game's lines a round, its best slips' first
// The game a pro league's row is on, as [away, home] codes: its "AWAY @ HOME" (the row's game or player, a leg's words:
// "DAL @ SEA Under 45.5"), Kalshi's event ticker ("26DEC14DALSEA": away, then home), else another row of the same
// team at the same start (nvPkGameIdx: a player's slip on one board, his game on another).
function nvPkProTeams(lg, row) {
  const two = (a, h) => { const x = nvPkCode(lg, a), y = nvPkCode(lg, h); return x && y && x !== y ? [x, y] : null; };
  for (const w of [row.game, row.player].concat((row.legs || []).map(L => L && L.text))) {
    const m = String(w || '').match(/^\s*([A-Za-z]{2,4}) @ ([A-Za-z]{2,4})\b/), g = m && two(m[1], m[2]);
    if (g) return g;
  }
  const t = String(row.event || '').match(/^\d{2}[A-Z]{3}\d{2}([A-Z]{4,8})$/);
  if (t) for (let i = 2; i <= t[1].length - 2; i++) { const g = two(t[1].slice(0, i), t[1].slice(i)); if (g) return g; }
  return null;
}
let NV_PKG_IDX = { at: 0, map: new Map() };   // lg|code|start -> [away, home]
function nvPkGameIdx() {
  if (Date.now() - NV_PKG_IDX.at < 60000) return NV_PKG_IDX.map;
  const map = new Map();
  for (const [bk, B] of NV_BOARDS) {
    const lg = nvPkSport(bk);
    if (!NV_PK_PRO[lg] || !B || !B.rows) continue;
    for (const r of B.rows.values()) { const g = r && nvPkProTeams(lg, r); if (g) for (const c of g) map.set(lg + '|' + c + '|' + (Number(r.starts) || 0), g); }
  }
  NV_PKG_IDX = { at: Date.now(), map };
  return map;
}
// A row's game: { lg, away, home, tbl (lineKey.college's shape: each team's names), q (each team's search word) }, or null.
function nvPkGameOf(board, row) {
  const lg = nvPkSport(board);
  if (!lg || !row) return null;
  if (NV_PK_PRO[lg]) {
    let g = nvPkProTeams(lg, row);
    if (!g) { const c = nvPkCode(lg, row.team); g = c ? nvPkGameIdx().get(lg + '|' + c + '|' + (Number(row.starts) || 0)) : null; }
    if (!g) return null;
    const [away, home] = g, tbl = {}, q = {};
    for (const c of g) { const t = NV_PK_PRO[lg][c]; tbl[c] = { names: [...new Set([t.nick].concat(t.codes.filter(x => x.length >= 3)).map(LINE_KEY.cnorm))] }; q[c] = t.nick; }
    return { lg, away, home, tbl, q };
  }
  // college "AWAY @ HOME"; soccer "HOME v AWAY" (Novig's names)
  const m = lg === 'soccer' ? String(row.player || '').match(/^(.+?) v (.+)$/) : String(row.player || '').match(/^(.+?) @ (.+)$/);
  if (!m) return null;
  const away = (lg === 'soccer' ? m[2] : m[1]).trim(), home = (lg === 'soccer' ? m[1] : m[2]).trim();
  return { lg, away, home, tbl: LINE_KEY.college(away, home, row.team_names), q: { [away]: away, [home]: home }, soccer: lg === 'soccer' };
}
const nvPkGameKey = G => G.lg + ':' + G.away + '@' + G.home;
// A leg's line key in its game, and whether the leg is the key's No side; or null (not a game line, or not one read).
const NV_PK_TOT = { tot: '', over: '', h1over: 'h1', h1tot: 'h1' }, NV_PK_COV = { cover: '', p15: '', m15: '', spr: '', h1cover: 'h1', h1cov: 'h1' };
const NV_PK_LINE_STATS = new Set(Object.keys(NV_PK_TOT).concat(Object.keys(NV_PK_COV), ['tt', 'win', 'ml', 'h1']));
// The leg's team in its game: its own, else the code its words start with, else its words. Null where it is neither.
function nvPkLegTeam(G, L) {
  const text = String(L.text || ''), two = [G.away, G.home], first = text.trim().split(/\s+/)[0];
  let team = L.team != null && two.includes(L.team) ? L.team : null;
  if (!team && L.team != null) team = NV_PK_PRO[G.lg] ? nvPkCode(G.lg, L.team) : LINE_KEY.teamIn(L.team, two, G.tbl);
  if (!team && NV_PK_PRO[G.lg]) team = nvPkCode(G.lg, first);
  if (!team) team = LINE_KEY.teamIn(text, two, G.tbl);
  return team && two.includes(team) ? team : null;
}
// A half's or a quarter's winner where a tie LOSES (Kalshi's and Polymarket's): 'h1', 'q1' ..., else ''. The
// sportsbooks post that bet as the team's -0.5 (Max, 12-24: "Do other books not have 3 way ML?"). Novig's and
// ProphetX's first-half moneyline gives the stake back on a tie: another bet, never this one, though Novig's NFL leg
// has the same stat (h1win).
function nvHalfWin(league, L) {
  const lk = typeof L.lk === 'string' && L.lk.match(/^(h[12]|q[1-4])win\|/);
  if (lk) return lk[1];
  if (L.tie_loses) return L.half && L.stat === 'ml' ? 'h1' : '';
  const d = NV_BOARD_DEFS[String(league).split(':')[0]], m = String(L.stat || '').match(/^(h[12]|q[1-4])win$/);
  return m && d && (d.book === 'kalshi' || d.book === 'polymarket') ? m[1] : '';
}
// Its key among BestBook's lines, for the note under the leg alone. It is not in nvPkLineKey on purpose: a college leg
// here can carry the id of Novig's two-way moneyline, and nvBookFvLegs would write this price as that bet's fair.
function nvHalfWinKey(G, L, h) {
  if (!nvBbHas(G.lg)) return null;
  const p = String(L.lk || '').replace(/~n$/, '').split('|'), team = L.lk ? (p[1] === G.away || p[1] === G.home ? p[1] : null) : nvPkLegTeam(G, L);
  return team ? { key: h + 'cover|' + team + '|0.5', no: L.lk ? /~n$/.test(L.lk) : nvLegSide(L) === 'under', as: team + ' ' + h[1] + h[0].toUpperCase() + ' -0.5' } : null;
}
// An NFL quarter's or second half's spread or total ("SEA -3.5 1Q", "1Q Over 9.5"), and a team's points in a half ("SEA
// 1H Over 13.5"; a college leg's are stat "tt" with half): the key of the same line of the first half or the game, made
// the leg's own. For the note alone: Pikkit is not asked for it, and a college one is in no fair value (nvBookFvLegs
// reads nvPkLineKey). An NBA leg has its key on it ("q1over||54.5", "h1tt|SAS|55.5").
const NV_NOTE_ONLY = /^(q[1-4]|h2)(cov|tot)$|^(h[12])tt$/, NV_NOTE_AS = { cov: 'h1cov', tot: 'h1tot' };
function nvNoteOnly(L) {
  if (L.lk) return null;
  const m = String(L.stat || '').match(NV_NOTE_ONLY);
  return m ? { h: m[1] || m[3], as: NV_NOTE_AS[m[2]] || 'tt' } : L.stat === 'tt' && L.half ? { h: 'h1', as: 'tt' } : null;
}
function nvNoteOnlyKey(G, L, o) {
  const k = nvBbHas(G.lg) ? nvPkLineKey(G, Object.assign({}, L, { stat: o.as, half: false })) : null;
  return k ? { key: o.h + k.key.replace(/^h1/, ''), no: k.no } : null;
}
function nvPkLineKey(G, L) {
  if (!L || typeof L !== 'object') return null;
  if (typeof L.lk === 'string' && L.lk) {   // an NBA line by its key ("cover|SAS|8.5~n"): a moneyline is kept as the home team's
    const no = L.lk.endsWith('~n'), k = no ? L.lk.slice(0, -2) : L.lk, p = k.split('|');
    if (p[0] === 'win' && p[1] !== G.home) return { key: 'win|' + G.home + '|0', no: !no };
    return { key: k, no };
  }
  const text = String(L.text || ''), st = String(L.stat || '');
  if (!NV_PK_LINE_STATS.has(st)) return null;
  let h1 = L.half ? 'h1' : '';
  if (G.soccer) { if (st === 'h1') h1 = 'h1'; else if (st !== 'tot' && st !== 'tt') return null; }   // soccer: goals lines only
  const under = /\bunder\b|(^|\s)u\d/i.test(text) ? true : /\bover\b|(^|\s)o\d/i.test(text) ? false : L.side === 'under';
  const ln = Math.abs(Number(L.line));
  if (st in NV_PK_TOT || (G.soccer && st === 'h1')) return Number.isFinite(ln) ? { key: ((NV_PK_TOT[st] || '') || h1) + 'over||' + ln, no: under } : null;
  const team = nvPkLegTeam(G, L);
  if (!team) return null;
  if (st === 'tt') return h1 || !Number.isFinite(ln) ? null : { key: 'tt|' + team + '|' + ln, no: under };
  if (st in NV_PK_COV) {   // "X -7.5": X wins by over 7.5; "X +7.5": the other team not doing so. The sign as the words have it.
    if (G.soccer) return null;
    const m = text.match(/(^|\s)([+-]\d+(?:\.\d+)?)(?=\s|$)/), sg = m ? Number(m[2]) : Number(L.line), h = NV_PK_COV[st] || h1;
    if (!(Math.abs(sg) > 0)) return null;
    return sg < 0 ? { key: h + 'cover|' + team + '|' + Math.abs(sg), no: false } : { key: h + 'cover|' + (team === G.away ? G.home : G.away) + '|' + Math.abs(sg), no: true };
  }
  if ((st === 'win' || st === 'ml') && !h1 && !G.soccer) return { key: 'win|' + G.home + '|0', no: team !== G.home };
  return null;
}
const nvPkLeague = board => { let lg = ''; try { lg = NV_PY_LEAGUE(String(board).split(':')[0]); } catch (_) { /* a board of no league */ } return lg === 'nba' || lg === 'nfl' || lg === 'nhl' ? lg : ''; };
// Every player a board's prop legs are on, with the lines: [{ lg, name, st, ln, at }] (at: the game's start), a minute
// at most old. A leg's player is legFair.js's (legPlayer: the slip's own player, by its order or its words); a
// teammate named by his last name alone is the player of that last name on the same league's slips whose game starts
// within 15 minutes of it, where there is just one.
let NV_PKL_IDX = { at: 0, legs: [], names: new Map(), plan: [] };
// A slip's EV as the read-ahead ranks by it (a row with none is last), and how old a read is "not read lately".
const NV_PK_NO_EV = -1e9;
const nvPkEv = r => (r && r.ev != null && Number.isFinite(Number(r.ev)) ? Number(r.ev) : NV_PK_NO_EV);
const NV_PKL_STALE = 60 * 60000;
function nvPkIndex() {
  if (Date.now() - NV_PKL_IDX.at < 60000) return NV_PKL_IDX;
  const legs = [], names = new Map(), mates = [];   // names: lg|last name -> [{ name, at }]
  const who_ = (k, name, lg) => { let w = who.get(k); if (!w) { w = { name, lg, rows: new Set(), at: 0, teams: new Set(), ev: NV_PK_NO_EV }; who.set(k, w); } return w; };
  // Each player's game, for a slip of several players (nvPkGroup): the players of one row are in one game, and so are
  // the rows of one event on a board, and of one team at one start, whichever board has them. `up` joins them.
  const who = new Map();   // nvNorm(name) -> { name, lg, rows: the slips he is on, at: his soonest start, teams }
  const up = new Map(), find = x => { let r = x; while (up.has(r) && up.get(r) !== r) r = up.get(r); up.set(x, r); return r; }, join = (a, b) => { const x = find(a), y = find(b); if (x !== y) up.set(x, y); };
  for (const [bk, B] of NV_BOARDS) {
    const lg = nvPkLeague(bk);
    if (!lg || !B || !B.rows) continue;
    for (const r of B.rows.values()) {
      if (!r || !Array.isArray(r.legs)) continue;
      r.legs.forEach((L, i) => {
        if (!L || typeof L !== 'object' || L.line == null) return;
        const st = NV_STAT1[L.stat] || String(L.stat || ''), ln = Number(L.line), at = Number(r.starts) || 0, ev = nvPkEv(r);
        if (!NV_PKL_STATS.has(st) || !Number.isFinite(ln)) return;
        let who = null; try { who = LEG_FAIR.legPlayer(L, r, i); } catch (_) { /* a leg with no player */ }
        if (who && !String(who).includes(' @ ')) {
          legs.push({ lg, name: who, st, ln, at, ev });
          const me = 'p:' + nvNorm(who), w = who_(nvNorm(who), who, lg);
          w.rows.add(bk + '|' + r.key); if (at && (!w.at || at < w.at)) w.at = at;
          if (ev > w.ev) w.ev = ev;
          if (r.game) w.teams.add(String(r.game)); else if (r.team && !String(r.player || '').includes(' + ')) w.teams.add(String(r.team));
          if (r.event) join(me, 'e:' + String(bk).split(':')[0] + ':' + r.event);
          if (r.game) join(me, 'g:' + lg + ':' + r.game + ':' + at);
          if (r.team && !String(r.player || '').includes(' + ')) join(me, 't:' + lg + ':' + r.team + ':' + at);
          for (const n of String(r.player || '').split(' + ')) if (n.trim() && !n.includes(' @ ')) join(me, 'p:' + nvNorm(n));
          const k = lg + '|' + nvLastName(who), had = names.get(k) || [];
          if (!had.some(x => nvNorm(x.name) === nvNorm(who) && x.at === at)) { had.push({ name: who, at }); names.set(k, had); }
        } else { const last = nvPkMateLast(L, r); if (last) mates.push({ lg, last, st, ln, at, ev }); }
      });
    }
  }
  // The round's order (Max, 12-9: "i think you could ask for, example, all starting PGs, then all starting SGs, etc
  // ... a systematic way to ask vs just random"): each game's players ranked, the one on the most board slips first,
  // then by name; the order is every game's first, then every game's second, and so on, the games by their start.
  // One league after the other. The same boards give the same order. plan: [{ name, lg, rank, game, g, at }].
  const games = new Map();
  for (const [k, w] of who) { const g = w.lg + '|' + find('p:' + k), G = games.get(g) || { g, lg: w.lg, at: 0, teams: new Set(), list: [] }; games.set(g, G); G.list.push(w); if (w.at && (!G.at || w.at < G.at)) G.at = w.at; w.teams.forEach(t => G.teams.add(t)); }
  const order = [...games.values()].map(G => Object.assign(G, { label: [...G.teams].sort().join(' / ') || G.list.map(w => w.name).sort()[0] + '\'s game',
    list: G.list.sort((a, b) => b.rows.size - a.rows.size || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) })).sort((a, b) => (a.lg < b.lg ? -1 : a.lg > b.lg ? 1 : 0) || (a.at || Infinity) - (b.at || Infinity) || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
  const plan = [];
  for (const lg of [...new Set(order.map(G => G.lg))]) { const gs = order.filter(G => G.lg === lg), deep = Math.max(0, ...gs.map(G => G.list.length));
    for (let k = 0; k < deep; k++) for (const G of gs) if (G.list[k]) plan.push({ name: G.list[k].name, lg, rank: k + 1, game: G.label, g: G.g, at: G.at, ev: G.list[k].ev }); }
  NV_PKL_IDX = { at: Date.now(), legs, names, plan };
  for (const m of mates) { const name = nvPkMateName(m.lg, m.last, m.at); if (name) legs.push({ lg: m.lg, name, st: m.st, ln: m.ln, at: m.at, ev: m.ev }); }
  return NV_PKL_IDX;
}
function nvPkMateName(lg, last, starts) {
  const hits = new Set(((nvPkIndex().names.get(lg + '|' + last)) || []).filter(x => !starts || !x.at || Math.abs(x.at - starts) <= 15 * 60000).map(x => nvNorm(x.name)));
  if (hits.size !== 1) return null;
  return (NV_PKL_IDX.names.get(lg + '|' + last).find(x => hits.has(nvNorm(x.name))) || {}).name || null;
}
function nvPkWantLines(name) {   // { stat: Map(line -> the best EV of a slip on it) }
  const me = nvNorm(name), out = {};
  for (const x of nvPkIndex().legs) if (nvNorm(x.name) === me) { const m = out[x.st] || (out[x.st] = new Map()); if (!m.has(x.ln) || x.ev > m.get(x.ln)) m.set(x.ln, x.ev == null ? NV_PK_NO_EV : x.ev); }
  return out;
}
// ---- Fewer asks a player (Max, 12-9: "is this something we can pull all at once from pikkit?"; of the two ideas
// below, "yes, do both"). A read was about four asks: /search, /player/odds/{id}, and two bet slips (his Overs, his Unders).
// 1. What is kept between reads. His Pikkit id, for 12 hours, and now in pikkit_ids.json too, so a redeploy does not
//    search every player again. His list of markets (/player/odds: each pick's outcome id), for NV_PKL_ODDS_TTL, an
//    hour, in memory: a pick's id is the market's own and does not change with its price, and the prices themselves
//    are the slip's, read every time. An hour because a book that moves his main line to a new number makes a new
//    pick, which a kept list does not have: his leg then shows the books' nearest line until the list is read again.
//    A kept pick the slip does not price (no `straight` entry for it, or the slip refused) has the list read again at
//    once. A name Pikkit's search does not have is not searched again for NV_PK_NONE_H, 6 hours (it was every 10 minutes).
//    So a re-read inside the hour is the two slips.
// 2. One slip across players: PIKKIT_SLIP_PLAYERS (1: one player a slip, as it was). Above 1, that many players'
//    Overs go in one slip and their Unders in another. Not known to work: whether Pikkit prices the picks of several
//    players "straight" in one slip, and how many picks a slip holds, has not been tried against Pikkit. So where an
//    answer does not carry a `straight` entry for every pick (or the slip is refused), the round goes on with one
//    player a slip and one line in the log says what Pikkit answered. Which players share a slip is not left to
//    chance (Max, 12-9: "you'll have to do different games so it doesnt pull back a SGP odds (i think)"; "i think you
//    could ask for, example, all starting PGs, then all starting SGs, etc ... a systematic way to ask vs just
//    random"): each game's players are ranked, the one on the most board slips first, then by name (nvPkIndex's
//    plan); a slip is every game's first player, the next every game's second, and so on, one player a game, one
//    league a slip, the games by their start where there are more than the setting. So no slip holds two players of
//    one game, and the same boards give the same slips. The log names each slip's rank, games and players.
//    Different games is a caution, not something seen to fail: one player's several stats (one game) already share
//    a slip and are read from `straight`. A pick's price is only ever read from its own `straight` entry, never a
//    parlay's or an SGP's. Never both sides of one line in a slip.
// Each round's line in the log: players read, players priced, asks spent, asks a player.
const NV_PKL_ODDS = new Map();   // nvNorm(name) -> { at, id, odds }: his list of markets, kept for the read-ahead
const NV_PKL_ODDS_TTL = 60 * 60000;
const NV_PK_NONE = new Map(), NV_PK_NONE_H = 6;   // nvNorm(name) -> when Pikkit's search had no such player
const NV_PK_EVENT = new Map();   // 'AWAY@HOME' -> { at, event, starts }: the game's Pikkit id, for the day
const NV_PKG_ODDS = new Map();   // 'AWAY@HOME' -> { at, event, data }: the game's list of markets, kept as a player's
// 3 from 12-17, was 1: the games' line round has priced ten games' picks in one slip since 12-9, and the server's log of
// 12-10 to 12-17 has no "not priced whole" line from it. Players' picks in one slip are still not seen against Pikkit:
// the fallback below (one player a slip for the rest of the round, said once in the log) is what covers that.
// 8 the same evening (Max, 12-17: "can't we ask mutiple plays each time? as long as they arent in the same game? it
// should return more than just 1 player on each ask i think"): the log of the first half hour at 3 has every shared slip
// priced whole (Herbert, Jacobs and Williams; Purdy and Darnold's 12 picks), no "not priced whole" line. A slip of 8 is
// about 25 picks, more than has been seen priced: a slip not priced whole now halves the players a slip for the rest
// of the round (it went straight to one).
const NV_PKL_BATCH = Math.max(1, Math.min(12, Math.round(Number(process.env.PIKKIT_SLIP_PLAYERS)) || 8));
const NV_PK_IDS_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'pikkit_ids.json') : null;
try {
  if (NV_PK_IDS_FILE) {
    const j = JSON.parse(require('fs').readFileSync(NV_PK_IDS_FILE, 'utf8')), t = Date.now();
    for (const [k, v] of Object.entries(j.players || {})) if (v && v.id && t - v.at < 12 * 3600e3) NV_PK_PID.set(k, { at: v.at, id: String(v.id) });
    for (const [k, v] of Object.entries(j.none || {})) if (t - v < NV_PK_NONE_H * 3600e3) NV_PK_NONE.set(k, v);
    for (const [k, v] of Object.entries(j.games || {})) if (v && v.event && t - v.at < 18 * 3600e3) NV_PK_EVENT.set(k, v);
  }
} catch (_) { /* none kept yet */ }
function nvPkIdsSave() {
  if (!NV_PK_IDS_FILE) return;
  const t = Date.now();
  for (const [k, v] of NV_PK_NONE) if (t - v >= NV_PK_NONE_H * 3600e3) NV_PK_NONE.delete(k);
  for (const [k, v] of NV_PKL_ODDS) if (t - v.at >= NV_PKL_ODDS_TTL) NV_PKL_ODDS.delete(k);
  nvWriteWhole(NV_PK_IDS_FILE, JSON.stringify({ players: Object.fromEntries([...NV_PK_PID].filter(([, v]) => t - v.at < 12 * 3600e3)), none: Object.fromEntries(NV_PK_NONE),
    games: Object.fromEntries([...NV_PK_EVENT].filter(([, v]) => t - v.at < 18 * 3600e3)) }));
}
// A player made ready for the slips: his picks by stat, the lines to ask. { name, picked, kept } or { name, why, none,
// lines }. o.keep: the read-ahead's (his kept list of markets is used, and kept); o.fresh: his list read now.
async function nvPkLinesPrep(name, o) {
  o = o || {};
  const sid = nvLb().pikkit.sid, k = nvNorm(name), had = o.keep && !o.fresh ? NV_PKL_ODDS.get(k) : null;
  let pl = had && Date.now() - had.at < NV_PKL_ODDS_TTL ? had : null;
  const kept = !!pl;
  if (!pl) {
    if (o.fresh) NV_PK_PLAYER.delete(k);
    pl = await nvPkPlayer(sid, name);
    if (o.keep && pl.id && pl.odds) NV_PKL_ODDS.set(k, { at: Date.now(), id: pl.id, odds: pl.odds });
  }
  if (!pl.id || !pl.odds) return { name, why: pl.why || 'Pikkit has nothing for ' + name, none: !pl.id };
  // his picks by stat and line: { o, u } (the side's pick), and how even Pikkit's own two prices are
  const by = {};
  for (const p of nvPkOutcomes(pl.odds, name, true)) {
    const st = NV_STAT1[p.L.stat] || String(p.L.stat || ''), ln = Number(p.L.line);
    if (!NV_PKL_STATS.has(st) || p.L.line == null || !Number.isFinite(ln)) continue;
    const S = by[st] || (by[st] = {}), e = S[ln] || (S[ln] = {});
    e[nvLegSide(p.L) === 'under' ? 'u' : 'o'] = p;
  }
  // Per stat, its lines to ask (Max, 12-17: "i would like it to pull all FVs for lines we have high EV combos for").
  // Until then: the two most even lines of every stat Pikkit lists, then the slips' own, so a player was 6 to 8 slips
  // and most of what was read is on no slip. Now the slips' own lines alone: of a stat a slip of his is on, the lines
  // of his slips at PIKKIT_LINE_MIN_EV (0%) or better, the best slip's first, NV_PKL_WANT (4) at most; with none that
  // good, the stat's one best line; where Pikkit has no two-way price on any of them, its most even line (shown as the
  // nearest line). A stat no slip is on is not asked. A player on no slip (the probe) is asked as before.
  const picked = [], wants = nvPkWantLines(name), onSlips = Object.keys(wants).length > 0;
  for (const [st, ls] of Object.entries(by)) {
    const two = Object.entries(ls).filter(([, e]) => e.o && e.u).map(([ln, e]) => {
      const a = nvPkOdds(e.o.odds), b = nvPkOdds(e.u.odds);
      return { st, ln: Number(ln), e, gap: a > 1 && b > 1 ? Math.abs(1 / a - 1 / b) : 1 };
    }).sort((x, y) => x.gap - y.gap || x.ln - y.ln);
    if (!two.length) continue;
    if (onSlips) {
      const w = wants[st];
      if (!w) continue;
      const mine = two.filter(x => w.has(x.ln)).sort((x, y) => w.get(y.ln) - w.get(x.ln) || x.gap - y.gap), good = mine.filter(x => w.get(x.ln) >= NV_PK_LINE_EV).slice(0, NV_PKL_WANT);
      picked.push(good.length ? good : mine.length ? mine.slice(0, 1) : two.slice(0, 1));
      continue;
    }
    const ask = two.slice(0, NV_PKL_LINES), mid = ask[0].ln;
    // the slips' own lines where Pikkit has both sides, the nearest the main line first
    const own = wants[st] ? two.filter(x => wants[st].has(x.ln) && !ask.includes(x)).sort((x, y) => Math.abs(x.ln - mid) - Math.abs(y.ln - mid)).slice(0, NV_PKL_WANT) : [];
    picked.push(ask.concat(own));
  }
  if (!picked.length) return { name, why: 'Pikkit has no two-way line on ' + name, lines: {} };
  return { name, picked, kept };
}
// The players' picks priced through Pikkit's bet slip: every Over of one round of lines in one slip, every Under in
// another (no slip holds both sides of a line; a stat's second line goes in the next pair of slips). A pick's price
// is read from its own `straight` entry alone. { out: [{ lines, names, seen }] a player, miss } where miss, or null,
// is the first slip that was refused or did not answer every pick: { status, of, lost: [the picks with no entry] }.
async function nvPkSlips(preps) {
  const sid = nvLb().pikkit.sid, region = NV_PK_REGION || nvLb().pikkit.region || '';
  const out = preps.map(() => ({ lines: {}, names: {}, seen: { slips: 0, straight: 0, opts: 0, exch: 0, moved: 0, off: 0, noOdds: 0, noName: 0, status: [] } }));
  const deep = Math.max(...preps.map(p => Math.max(...p.picked.map(x => x.length))));
  let miss = null;
  for (let j = 0; j < deep; j++) {
    for (const side of ['o', 'u']) {
      const want = [];
      preps.forEach((p, pi) => p.picked.map(s => s[j]).filter(Boolean).forEach(x => want.push({ id: x.e[side].id, st: x.st, ln: x.ln, pi })));
      if (!want.length) continue;
      const ids = want.map(w => w.id).sort((a, b) => a.localeCompare(b));   // as the app sends them
      const bs = await nvPikkitPost('/betslip', { outcomes: ids.map(id => ({ outcome_id: id, selected: true })), region_code: region }, sid);
      if (bs.status === 401 || bs.status === 403) { const e = new Error('Pikkit refused the session: connect again'); e.code = 401; throw e; }
      const straight = bs.status === 200 && bs.data && Array.isArray(bs.data.straight) ? bs.data.straight : [];
      const got = new Set(), shape = straight.length ? nvPkShape(straight[0]).slice(0, 300) : '';
      for (const pi of new Set(want.map(w => w.pi))) { const sn = out[pi].seen; sn.slips++; if (bs.status !== 200) sn.status.push(bs.status); if (!sn.shape && shape) sn.shape = shape; }
      straight.forEach((s, i) => {
        const own = s && [s.outcome_id, s.parent_outcome_id, s.outcome && s.outcome._id, s.temp_data && s.temp_data.outcome_id].find(v => v != null && ids.includes(String(v)));
        const w = want.find(x => x.id === String(own != null ? own : ids[i]));
        if (!w || !Array.isArray(s.options)) return;
        got.add(w.id);
        const { lines, names, seen } = out[w.pi];
        seen.straight++;
        for (const o of s.options) {
          const nmx = o.institution_name || o.name || (nvLb().pikkit.books || {})[o.institution_id];
          const bk = nvPkBook(nmx), x = nvPkOdds(o.odds);
          const moved = Array.isArray(o.adjustments) ? o.adjustments.length > 0 : !!o.adjustments;
          seen.opts++;
          if (!nmx) { seen.noName++; continue; }
          if (!bk || !bk.key) { seen.exch++; continue; }
          if (moved) { seen.moved++; continue; }
          if (o.suspended) { seen.off++; continue; }
          if (!(x > 1)) { seen.noOdds++; continue; }
          const S = lines[w.st] || (lines[w.st] = {}), L = S[w.ln] || (S[w.ln] = {}), pair = L[bk.key] || (L[bk.key] = [null, null]);
          pair[side === 'o' ? 0 : 1] = Math.round(10000 / x) / 10000;
          names[bk.key] = bk.label;
        }
      });
      const lost = want.filter(w => !got.has(w.id));
      if (!miss && (bs.status !== 200 || lost.length)) miss = { status: bs.status, of: want.length, lost: lost.map(w => preps[w.pi].name + ' ' + (side === 'o' ? 'o' : 'u') + w.ln + ' ' + w.st) };
    }
  }
  return { out, miss };
}
// One player's answer as it is kept: { lines, names, note } (a book with only one side of a line is no two-way price).
function nvPkLinesDone(prep, o) {
  const { lines, names, seen } = o;
  for (const st of Object.keys(lines)) for (const ln of Object.keys(lines[st])) {
    for (const b of Object.keys(lines[st][ln])) if (!(lines[st][ln][b][0] > 0 && lines[st][ln][b][1] > 0)) delete lines[st][ln][b];
    if (!Object.keys(lines[st][ln]).length) delete lines[st][ln];
  }
  const note = prep.picked.length + ' stats, ' + seen.slips + ' slips' + (seen.status.length ? ' (answered ' + seen.status.join(',') + ')' : '') + ', ' + seen.straight + ' picks priced, ' + seen.opts + ' book prices: ' +
    ['exch', 'moved', 'off', 'noOdds', 'noName'].filter(k => seen[k]).map(k => seen[k] + ' ' + { exch: 'exchanges', moved: 'other line', off: 'suspended', noOdds: 'no odds', noName: 'no book name' }[k]).join(', ') +
    (seen.opts ? '' : seen.shape ? ' · a pick as sent: ' + seen.shape : '');
  return { lines, names, note };
}
// One player alone, as every read was: his slips; where his list of markets was a kept one and a pick of it was not
// priced, the list is read again and the slips asked once more.
async function nvPkLinesOne(prep, o) {
  let r = await nvPkSlips([prep]);
  if (r.miss && prep.kept) {
    const again = await nvPkLinesPrep(prep.name, Object.assign({}, o, { fresh: true }));
    if (!again.picked) return again;
    prep = again; r = await nvPkSlips([prep]);
  }
  return nvPkLinesDone(prep, r.out[0]);
}
async function nvPkLinesRead(name) {   // the probe's: read now, nothing kept
  if (!nvLb().owner) return nvLbRun(nvLbGet('owner'), () => nvPkLinesRead(name));   // the boards' Pikkit prices: the owner's session
  const prep = await nvPkLinesPrep(name);
  return prep.picked ? nvPkLinesOne(prep) : prep;
}
// The next players off the line for one pair of slips: the first, and the next behind it of the same league, each of
// another game, n at most. Never two players of one game. (Until 12-17 they were also of one rank, "every game's first
// player": the line is now in the order of the slips' EV, nvPkLinesWarm, so a rank's players are not side by side.)
function nvPkGroup(n) {
  const first = NV_PKL_Q.shift(), list = [first], games = new Set([first.g]);
  for (let i = 0; i < NV_PKL_Q.length && list.length < n;) {
    const q = NV_PKL_Q[i];
    if (q.lg !== first.lg || games.has(q.g)) { i++; continue; }
    games.add(q.g); list.push(NV_PKL_Q.splice(i, 1)[0]);
  }
  return list;
}
async function nvPkLinesRun() {
  if (NV_PKL_RUN) return;
  NV_PKL_RUN = true;
  const round = { asks: NV_PK_BG_N, read: 0, priced: 0, slips: 0, at: Date.now() };
  let batch = NV_PKL_BATCH;
  const keep = (name, r) => {
    const k = nvNorm(name), had = NV_PKL.get(k);
    round.read++;
    if (r.none) NV_PK_NONE.set(k, Date.now());
    // a read that failed keeps the last good one for its time (an old read is still shown as no price past NV_PKL_OLD)
    const lg = NV_PKL_LG.get(k) || (had && had.lg) || undefined;
    NV_PKL.set(k, r.lines ? { at: Date.now(), lg, lines: r.lines, names: r.names || {}, note: r.note, why: r.why } : Object.assign({}, had && had.lines ? had : { lines: null }, { at: had && had.lines ? had.at : Date.now(), lg, why: r.why, tried: Date.now() }));
    // one line a player (Max, 12-3: "why just FD and pinny????"): which books came back, or why none
    const bks = new Set(); let n = 0;
    for (const ls of Object.values(r.lines || {})) for (const bk of Object.values(ls)) { n++; Object.keys(bk).forEach(b => bks.add((r.names || {})[b] || b)); }
    if (n) round.priced++;
    console.log('[pikkit-lines] ' + name + ': ' + (n ? n + ' lines, ' + [...bks].join(' ') : 'no book prices' + (r.why ? ' (' + r.why + ')' : '')) + (r.note ? ' · ' + r.note : ''));
  };
  try {
    while (NV_PKL_Q.length && nvLb().pikkit) {
      const grp = batch > 1 ? nvPkGroup(batch) : [NV_PKL_Q.shift()], done = new Set(), names = grp.map(q => q.name);
      try {
        await NV_PK_ALS.run('bg', async () => {
          const preps = [];
          for (const name of names) { const p = await nvPkLinesPrep(name, { keep: true }); if (p.picked) preps.push(p); else { keep(name, p); done.add(name); } }
          let together = null;
          if (preps.length > 1) {
            round.slips++;
            // which players share the slips: the league, the rank, each one's game
            console.log('[pikkit-lines] slip ' + round.slips + ': ' + grp[0].lg + ', one player a game · ' + preps.map(p => { const q = grp.find(x => x.name === p.name); return q.game + ': ' + p.name; }).join(' · '));
            together = await nvPkSlips(preps);
            if (together.miss) {
              // (said once: what Pikkit answered, never the session)
              const m = together.miss;
              console.log('[pikkit-lines] a slip of ' + preps.length + ' players was not priced whole: Pikkit answered ' + m.status + ', ' + m.lost.length + ' of ' + m.of + ' picks with no straight entry' +
                (m.lost.length ? ' (' + m.lost.slice(0, 6).join(', ') + (m.lost.length > 6 ? ', ...' : '') + ')' : '') + '. ' + (batch >> 1 > 1 ? (batch >> 1) + ' players' : 'One player') + ' a slip for the rest of this round (PIKKIT_SLIP_PLAYERS=' + NV_PKL_BATCH + ').');
              batch = Math.max(1, batch >> 1); together = null;
            }
          }
          for (let i = 0; i < preps.length; i++) {
            const r = together ? nvPkLinesDone(preps[i], together.out[i]) : await nvPkLinesOne(preps[i], { keep: true });
            keep(preps[i].name, r); done.add(preps[i].name);
          }
        });
      } catch (e) {
        const why = (e.code === 401 || e.code === 429 ? '' : 'Pikkit could not be reached: ') + e.message;
        for (const name of names) if (!done.has(name)) keep(name, { why });
        if (e.code === 401) NV_PKL_Q.length = 0;
      }
      nvPkLinesSave();
    }
  } finally { NV_PKL_RUN = false; }
  const asks = NV_PK_BG_N - round.asks;
  // one line a round, to read the saving off the log (Max, 12-9: "is this something we can pull all at once from pikkit?")
  if (round.read) console.log('[pikkit-lines] round done: ' + round.read + ' players read, ' + round.priced + ' priced, ' + asks + ' asks (' + (asks / round.read).toFixed(1) + ' a player), ' +
    Math.round((Date.now() - round.at) / 1000) + ' s' + (NV_PKL_BATCH > 1 ? ' · slips of up to ' + NV_PKL_BATCH + ' players: ' + round.slips + ' asked' + (batch === 1 ? ', then one player a slip (see above)' : batch < NV_PKL_BATCH ? ', then ' + batch + ' a slip (see above)' : '') +
    ' (one player a game)' : ''));
  if (NV_PKL.size > 2000) { const cut = Date.now() - Math.max(3 * 3600 * 1000, NV_PKL_OLD); for (const [k, v] of NV_PKL) if ((v.tried || v.at) < cut) NV_PKL.delete(k); }
}
// A player put in line to be read (false: read lately, or Pikkit is refusing the session). Nothing waits on a read and
// none goes ahead of another: until 12-9 a scan's price could wait on a player and jump the line at the page's pace,
// which is what used the budget the bets' sync needed.
function nvPkLinesAsk(q) {   // q: one of nvPkIndex's plan
  if (!NV_BOOK_PRICES) return false;
  if (!nvLb().owner) return nvLbRun(nvLbGet('owner'), () => nvPkLinesAsk(q));   // the boards' Pikkit prices: the owner's session
  if (nvLb().down && nvLb().pikkit && nvLb().down.sid === nvLb().pikkit.sid) return false;   // refused: not asked (nor logged) till it answers again
  const k = nvNorm(q.name), e = NV_PKL.get(k);
  if (e && Date.now() - (e.tried || e.at) < (e.lines ? NV_PKL_TTL : 10 * 60000)) return false;   // a failed read is tried again after 10 minutes
  if (NV_PK_NONE.has(k) && Date.now() - NV_PK_NONE.get(k) < NV_PK_NONE_H * 3600e3) return false;   // a name Pikkit's search does not have: not for hours
  if (NV_PKL_Q.some(x => nvNorm(x.name) === k)) return false;
  NV_PKL_LG.set(k, q.lg);
  NV_PKL_Q.push(q);
  return true;
}
// GET /api/nba/pikkit-lines-probe?name=Matas Buzelis: reads the player from Pikkit now and shows what each book posted
// on his lines, the note of what was read (picks, slips, the books left out and why), or why there is nothing.
app.get('/api/nba/pikkit-lines-probe', async (req, res) => {
  if (!(nvBetsAuth(req, res) && nvOwnerAuth(req, res))) return;   // (the boards' Pikkit prices: the owner's session)
  if (!nvLb().pikkit) return res.status(409).json({ error: 'Pikkit is not connected' });
  const name = String(req.query.name || '').trim().slice(0, 80);
  if (!name) return res.status(400).json({ error: 'give ?name=' });
  try { res.json(Object.assign({ name, region: NV_PK_REGION || nvLb().pikkit.region || '' }, await nvPkLinesRead(name))); }
  catch (e) { res.status(502).json({ error: e.message }); }
});
// ---- The sportsbooks' price on a college game line, in its fair value (Max, 12-17: "i think for far our games, like
// CFB, its a good help for FV, where the liquidity might be low on PMs"; "yes, build it"). This takes back, for college
// basketball's and football's game lines only, the 12-9 rule that a sportsbook's price is shown and never used. Props,
// the NBA, NFL, NHL, soccer and tennis are as they were.
// Once a minute the server writes book_lines.json beside the feeds: { at, legs: { Novig outcome id: { p, w, n, bk, at } } },
// p the books' fair on that outcome. The scanners and the minute refresh read it (book_fv.py) and count it as one more
// book by the rule every book is counted by (book_util.line_fair's "books"): only where no exchange book on the line is
// deep, and not where it is 0.15 or more from the exchanges' own fair. Here:
// - a line a college board's slip is on, read by the games' line round (NV_PKG), each book's vig out worst case;
// - the read no older than BOOK_FV_MAX_AGE_MIN (90), or BOOK_FV_NEAR_MIN (30) inside 3 hours of the start;
// - Pinnacle's and FanDuel's alone where either has the line, else the average of at least 3 books;
// - a book 0.15 or more from the books' middle left out first (Pikkit has had a college game's teams the wrong way round).
// BOOK_FV=0 turns it off (the file is written empty and the scanners read none); BOOK_PRICES=0 does too (nothing is read).
const NV_BOOK_FV = NV_BOOK_PRICES && process.env.BOOK_FV !== '0';
const NV_BOOK_FV_SPORTS = new Set(['cbb', 'cfb']);
const NV_BOOK_FV_AGE = (Number(process.env.BOOK_FV_MAX_AGE_MIN) > 0 ? Number(process.env.BOOK_FV_MAX_AGE_MIN) : 90) * 60000;
const NV_BOOK_FV_NEAR = (Number(process.env.BOOK_FV_NEAR_MIN) > 0 ? Number(process.env.BOOK_FV_NEAR_MIN) : 30) * 60000;
const NV_BOOK_FV_SHARP = ['pin', 'fd'], NV_BOOK_FV_MIN = 3, NV_BOOK_FV_FAR = 0.15;
const NV_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;   // a Novig outcome's id (legFair.js outcome)
// One line's books ({ book: [q first side, q second side] }, vig in) as the entry of the leg on side i: { p, w, n, bk } or null.
function nvBookFvOf(got, i) {
  const fv = {}, over = {};
  for (const [b, q] of Object.entries(got || {})) { if (!nvNoteOk(q)) continue; fv[b] = nvDevigWorst(q[0], q[1])[i]; over[b] = q[0] + q[1] - 1; }
  let bs = Object.keys(fv);
  if (!bs.length) return null;
  const sorted = bs.map(b => fv[b]).sort((x, y) => x - y), mid = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  bs = bs.filter(b => Math.abs(fv[b] - mid) < NV_BOOK_FV_FAR);
  const sharp = bs.filter(b => NV_BOOK_FV_SHARP.includes(b)), use = sharp.length ? sharp : bs.length >= NV_BOOK_FV_MIN ? bs : [];
  if (!use.length) return null;
  const avg = o => use.reduce((a, b) => a + o[b], 0) / use.length, p = avg(fv);
  return p > 0 && p < 1 ? { p: Math.round(p * 1e5) / 1e5, w: Math.round(Math.max(0.02, avg(over)) * 1e4) / 1e4, n: use.length, bk: use.sort() } : null;
}
function nvBookFvLegs(now) {
  const legs = {};
  if (!NV_BOOK_FV) return legs;
  for (const [bk, B] of NV_BOARDS) {
    if (!NV_BOOK_FV_SPORTS.has(nvPkSport(bk)) || !B || !B.rows) continue;
    for (const r of B.rows.values()) {
      if (!r || !Array.isArray(r.legs) || (Number(r.starts) > 0 && Number(r.starts) <= now)) continue;
      let G = null, E;
      for (const L of r.legs) {
        const id = L && typeof L === 'object' ? (typeof L.nv === 'string' && NV_UUID_RE.test(L.nv) ? L.nv : typeof L.id === 'string' && NV_UUID_RE.test(L.id) ? L.id : '') : '';
        if (!id || legs[id]) continue;
        if (!G) { G = nvPkGameOf(bk, r); E = G && (nvBbHas(G.lg) ? NV_BB.game(G, Number(r.starts) || 0) : NV_PKG.get(nvPkGameKey(G))); }
        if (!G || !E || !E.lines) break;
        const k = nvPkLineKey(G, L), at = k && E.lines[k.key] ? (E.lat && E.lat[k.key]) || E.at : 0;
        const st = Number(r.starts) || 0, most = st && st - now < 3 * 3600e3 ? NV_BOOK_FV_NEAR : NV_BOOK_FV_AGE;
        if (!at || now - at > most) continue;
        // the leg's own side: as nvLegNote turns a line's two prices round for it
        const under = nvLegSide(L) === 'under', flip = k.no !== under, q = E.lines[k.key];
        const e = nvBookFvOf(flip ? Object.fromEntries(Object.entries(q).map(([b, x]) => [b, [x[1], x[0]]])) : q, under ? 1 : 0);
        if (e) legs[id] = Object.assign(e, { at });
      }
    }
  }
  return legs;
}
const NV_BOOK_FV_FILE = path.join(NV_LIVE_DIR, 'book_lines.json');
let NV_BOOK_FV_N = -1;
function nvBookFvWrite() {
  const now = Date.now();
  let legs = {};
  try { legs = nvLbRun(nvLbGet('owner'), () => nvBookFvLegs(now)) || {}; } catch (e) { console.log('[book-fv] not written: ' + e.message); return; }
  const n = Object.keys(legs).length;
  if (!n && NV_BOOK_FV_N <= 0 && NV_BOOK_FV_N !== -1) return;   // nothing, and nothing before: the file is as it is
  nvWriteWhole(NV_BOOK_FV_FILE, JSON.stringify({ at: now, legs }));
  if (n !== NV_BOOK_FV_N) console.log('[book-fv] ' + n + ' college line sides with the sportsbooks\' price (Pinnacle or FanDuel on ' + Object.values(legs).filter(e => e.bk.some(b => NV_BOOK_FV_SHARP.includes(b))).length + ')');
  NV_BOOK_FV_N = n;
}
if (NV_BOOK_PRICES) setTimeout(() => { nvBookFvWrite(); setInterval(nvBookFvWrite, 60000).unref(); }, 20000).unref();
// Read ahead: every 10 minutes, every player a board's prop leg is on (NBA and NFL), where the game hasn't started
// and is in the league's window (pkWindow.js: tonight's games, else the next day's; the NFL's week), is put in line in the round's order (nvPkIndex's plan: every game's most-used player, then
// every game's second, ...); those read in the last 20 minutes are passed over. Then each NBA game the boards have a game-line slip on. A game row's "SAS @ DAL" is not a player and is not asked.
// ---- BestBook (bestBook.js): the sportsbooks' prices for the NBA, NFL, NHL and college, in Pikkit's place (Max, 12-24).
// The games read: those a board has a slip on. A pro league's by their start (a player's slip often names no game);
// a college game by its two schools. BESTBOOK_KEY (Railway) turns it on; its value is in no log and no answer.
function nvBbWant() {
  const now = Date.now(), out = new Map();
  for (const [bk, B] of NV_BOARDS) {
    const lg = nvPkSport(bk);
    if (!lg || !nvBbHas(lg) || !B || !B.rows) continue;
    for (const r of B.rows.values()) {
      const at = Number(r && r.starts) || 0;
      if (!(at > now)) continue;
      const pro = !!NV_PK_PRO[lg], k = lg + '|' + at + (pro ? '' : '|' + r.player);
      if (out.has(k)) continue;
      const G = pro ? null : nvPkGameOf(bk, r);
      if (pro || G) out.set(k, { lg, at, G });
    }
  }
  return [...out.values()];
}
const BEST_BOOK = require('./bestBook');
const NV_BB = NV_BOOK_PRICES && String(process.env.BESTBOOK_KEY || '').trim() ? BEST_BOOK.client({
  url: String(process.env.BESTBOOK_URL || 'https://api.bestbook.app/v2').replace(/\/+$/, ''), key: String(process.env.BESTBOOK_KEY).trim(), log: m => console.log(m),
  norm: nvNorm, code: nvPkCode, cnorm: x => LINE_KEY.cnorm(x), want: nvBbWant, every: Math.max(1, Number(process.env.BESTBOOK_POLL_S) || 60),
  quietMin: Math.max(1, Number(process.env.BESTBOOK_QUIET_MIN) || 120), showMin: Math.max(1, Number(process.env.BESTBOOK_SHOW_MIN) || 30) }) : null;
const NV_BB_STATS = new Set(Object.values(BEST_BOOK.STATS));
function nvBbHas(lg) { return !!NV_BB && BEST_BOOK.LEAGUES.has(lg); }   // (a function: the boards are served from the start, before this line is reached in the file)
if (NV_BB) NV_BB.start(Math.min(8000, Math.max(1, Number(process.env.BESTBOOK_POLL_S) || 60) * 1000));
const PK_WINDOW = require('./pkWindow');   // which games are read, a league: tonight's, else the next day's; the NFL's week
function nvPkLinesWarm() {
  if (!NV_BOOK_PRICES) return;
  if (!nvLb().owner) return nvLbRun(nvLbGet('owner'), () => nvPkLinesWarm());   // the boards' Pikkit prices: the owner's session
  if (!nvLb().pikkit) return;
  if (nvLb().down && nvLb().down.sid === nvLb().pikkit.sid) return;   // refused: nothing asked until the session answers again
  // with BestBook on, Pikkit is asked for what BestBook does not have alone: soccer's goals lines
  // (its players are NBA, NFL and NHL alone: with BestBook on for all three there is none to ask for, and the index, a second's work, is not made: 1-2)
  const now = Date.now(), all = ['nba', 'nfl', 'nhl'].every(nvBbHas) ? [] : nvPkIndex().plan.filter(q => !nvBbHas(q.lg)), ends = new Map();
  const end = lg => { if (!ends.has(lg)) ends.set(lg, PK_WINDOW.until(lg, all.filter(q => q.lg === lg).map(q => q.at).concat(lg === 'nba' ? nbaStarts : []), now)); return ends.get(lg); };
  const nbaStarts = [];
  for (const [bk, B] of NV_BOARDS) if (nvPkLeague(bk) === 'nba') for (const r of (B.rows || new Map()).values()) if (r && Number(r.starts) > now) nbaStarts.push(Number(r.starts));
  const open = (at, lg) => !(at && at <= now) && !(at && at > end(lg));
  // a player with no read is asked first, then the oldest read: with hours to a round, the plan's own order alone left
  // the same players read again after each redeploy and the rest never (12-9). Ties keep the plan's order.
  // 12-17 (Max: "i would like it to pull all FVs for lines we have high EV combos for"): the slips' EV decides. First the
  // players on a slip at PIKKIT_LINE_MIN_EV (0%) or better with no read in the last hour, the best slip's first; then
  // the rest of those players, the best first; then the others the same way. Ties keep the plan's order. The line
  // itself is put in this order every time (a player newly on a good slip does not wait behind the whole board), and a
  // player whose game has started is taken off it.
  const lastRead = q => { const e = NV_PKL.get(nvNorm(q.name)); return e && e.lines ? e.at || 0 : 0; };
  const tier = q => (q.ev >= NV_PK_LINE_EV ? 0 : 2) + (now - lastRead(q) > NV_PKL_STALE ? 0 : 1);
  const plan = all.filter(q => open(q.at, q.lg)).map((q, i) => [q, i, tier(q)]).sort((a, b) => a[2] - b[2] || b[0].ev - a[0].ev || a[1] - b[1]).map(x => x[0]);
  // The games the boards have a game-line slip on, every sport (Max, 12-9: "still dont see FV from pikkit"; "we need to
  // be smart how we get them, remember?"; "add all sports that we have"): only the lines the slips are on (want; not
  // the 3 most even of every market), only games with a slip at PIKKIT_LINE_MIN_EV (0%) or better and in their league's
  // window, the best slip's EV first, PIKKIT_LINE_GAMES (16) a round; a game read within NV_PKL_TTL is not counted.
  // Priced together, one pick a game a slip (nvPkLineRound).
  const lgames = new Map(), lstarts = new Map();
  for (const [bk, B] of NV_BOARDS) if (nvPkSport(bk) && !nvBbHas(nvPkSport(bk))) for (const r of (B.rows || new Map()).values()) {
    if (!r || !Array.isArray(r.legs) || !(Number(r.ev) >= NV_PK_LINE_EV)) continue;
    const G = nvPkGameOf(bk, r), keys = G ? r.legs.map(L => nvPkLineKey(G, L)).filter(Boolean) : [];
    if (!keys.length) continue;
    if (Number(r.starts) > now) (lstarts.get(G.lg) || lstarts.set(G.lg, []).get(G.lg)).push(Number(r.starts));
    const k = nvPkGameKey(G), g = lgames.get(k) || (lgames.set(k, { G, at: Number(r.starts) || 0, ev: -Infinity, want: new Map() }), lgames.get(k));
    keys.forEach(x => { if (!(g.want.get(x.key) >= Number(r.ev))) g.want.set(x.key, Number(r.ev)); });   // line -> its best slip's EV
    g.ev = Math.max(g.ev, Number(r.ev));
  }
  const lend = new Map([...lstarts].map(([lg, st]) => [lg, PK_WINDOW.until(lg, st, now)]));
  // a game a round was cut on (part: some of its lines kept, a redeploy before the rest) is asked the rest first, not
  // the lines it has (12-17: 20 redeploys in 100 minutes, every round cut before it kept anything: "why are these an hour old?")
  for (const [k, g] of lgames) {
    const e = NV_PKG.get(k);
    if (!e || !e.part) continue;
    for (const x of [...g.want.keys()]) if (e.lat && now - (e.lat[x] || 0) < NV_PKL_TTL) g.want.delete(x);
    if (!g.want.size) delete e.part;
  }
  const fresh = e => e && !e.part && now - (e.tried || e.at) < (e.lines ? NV_PKL_TTL : 10 * 60000);
  // a game with no read in the last hour goes first (12-17: by EV alone, the same 32 of 81 games were read in turn and
  // the rest never), then the best slip's EV
  const gold = k => { const e = NV_PKG.get(k); return !e || e.part || now - (e.tried || e.at || 0) > NV_PKL_STALE ? 1 : 0; };
  // then college games: their books' prices are in the fair value where the exchanges are thin (nvBookFvWrite), so they are kept newest
  const col = g => (NV_BOOK_FV && NV_BOOK_FV_SPORTS.has(g.G.lg) ? 1 : 0);
  const lwant = [...lgames.entries()].filter(([k, g]) => g.want.size && !(g.at && (g.at <= now || g.at > (lend.get(g.G.lg) || 0))) && !fresh(NV_PKG.get(k)))
    .sort((a, b) => gold(b[0]) - gold(a[0]) || col(b[1]) - col(a[1]) || b[1].ev - a[1].ev).slice(0, NV_PK_LINE_GAMES).map(([, g]) => g);
  // a game's lines: its slips' best PIKKIT_LINE_WANT (10), by the EV of the best slip on each (a round's slips are two for
  // each line of its game with the most: 14 games took 42 slips, 12-17)
  for (const g of lwant) if (g.want.size > NV_PK_LINE_WANT) g.want = new Map([...g.want].sort((a, b) => b[1] - a[1]).slice(0, NV_PK_LINE_WANT));
  if (lwant.length) {
    const by = {}; lwant.forEach(g => { by[g.G.lg] = (by[g.G.lg] || 0) + 1; });
    console.log('[pikkit-game] reading ' + lwant.length + ' of ' + lgames.size + ' games (' + Object.entries(by).map(([l, c]) => c + ' ' + l).join(', ') + '), their slips\' ' + lwant.reduce((a, g) => a + g.want.size, 0) + ' lines');
    nvPkLineRound(lwant).catch(() => {});
  }
  let n = 0;
  for (const q of plan) if (nvPkLinesAsk(q)) n++;
  const pos = new Map(plan.map((q, i) => [nvNorm(q.name), i])), line = NV_PKL_Q.filter(q => pos.has(nvNorm(q.name))).sort((a, b) => pos.get(nvNorm(a.name)) - pos.get(nvNorm(b.name)));
  NV_PKL_Q.length = 0; NV_PKL_Q.push(...line);
  if (n) nvLbRun(nvLbGet('owner'), nvPkLinesRun);
  if (n) console.log('[pikkit-lines] reading ahead: ' + n + ' players of ' + plan.length + ' on the boards, ' + plan.filter(q => q.ev >= NV_PK_LINE_EV).length + ' on a slip at ' + (NV_PK_LINE_EV * 100) + '% EV or better first (one ask each ' + (NV_PK_BG_GAP / 1000).toFixed(1) + ' s, while under ' + nvPkBgMost() + ' asks went in 5 min)');
}
if (NV_BOOK_PRICES) setTimeout(() => { nvPkLinesWarm(); setInterval(nvPkLinesWarm, NV_PKL_EVERY).unref(); }, Math.min(60000, NV_PKL_EVERY)).unref();
// ---- NBA game lines through Pikkit, shown under the leg as a player's are (Max, 12-4: "We have Pikkit linked. And
// all the PMs"). In no fair value (game_lines.price reads the exchanges alone, and no scanner asks for these). This
// reads the game's markets on Pikkit (GET /event/odds/{event}, the game found by /events/search on a team's nickname
// and its start), and every linked book's price on each of the most even lines of each market through its bet slip,
// as nvPkLinesRead does a player's: the Yes side of every line in one slip, the other side in another. A book with
// both sides is a two-way price. Keys, as game_lines.py names a line (a leg's L.lk): "tt|DAL|108.5" (Yes the Over),
// "over||224.5" (the game total), "cover|SAS|8.5" (SAS wins by over 8.5: "SAS -8.5"; its other side "DAL +8.5"),
// "win|SAS|0". The first half's the same with h1 in front. What each pick was read as is in the probe
// (GET /api/nba/pikkit-game-probe?game=SAS@DAL), and a market it can't read is left out, not guessed.
// Pikkit's words for each line and every name a book has used for each team: the one key the scans read too
// (lineKey.js, .claude/skills/nba-sgp-fv/line_key.json).
const LINE_KEY = require('./lineKey');
const NV_NBA_NICK = LINE_KEY.NICK;   // code -> nickname: Pikkit's search
const NV_PKG = new Map();   // 'AWAY@HOME' -> { at, lines: { key: { book: [q Yes, q No] } }, names, why, event, picks }
// kept beside the players' (pikkit_game_lines.json: each game's lines, names and when), so a redeploy doesn't wipe them
const NV_PKG_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'pikkit_game_lines.json') : null;
try { if (NV_PKG_FILE) for (const [k, v] of Object.entries(JSON.parse(require('fs').readFileSync(NV_PKG_FILE, 'utf8')))) if (v && v.lines && Date.now() - v.at < NV_PKL_OLD) NV_PKG.set(k, nvPkStrip(v)); } catch (_) { /* none kept yet */ }
// C: a game of the line round (nvPkGameOf): { lg, away, home, tbl: each team's names (lineKey.college's shape), q: each team's search word, want, collect }.
// The games in an answer of Pikkit's search: each object with an _id and its teams (home_team / away_team, or an
// event_info), at any depth, once each. A player's or a team's own entry has no teams and is left out.
function nvPkEventHits(data) {
  const out = [], seen = new Set();
  const walk = (x, d) => {
    if (!x || typeof x !== 'object' || d > 8) return;
    if (Array.isArray(x)) { x.forEach(y => walk(y, d + 1)); return; }
    if (x._id && (x.home_team || x.away_team || x.event_info || x.teams) && !seen.has(String(x._id))) { seen.add(String(x._id)); out.push(Object.assign({}, x.event_info && typeof x.event_info === 'object' ? x.event_info : {}, x, x.event_id ? { _id: x.event_id } : {})); }
    Object.values(x).forEach(v => walk(v, d + 1));
  };
  walk(data, 0);
  return out;
}
async function nvPkGameRead(away, home, starts, fresh, C) {   // fresh: the list of markets read now (the probe, or a kept pick not priced)
  if (!nvLb().owner) return nvLbRun(nvLbGet('owner'), () => nvPkGameRead(away, home, starts, fresh, C));   // the boards' Pikkit prices: the owner's session
  const sid = nvLb().pikkit.sid, region = NV_PK_REGION || nvLb().pikkit.region || '';
  const when = e => { for (const k of ['start_time', 'starts_at', 'commence_time', 'start', 'date', 'scheduled', 'game_time', 'start_date']) { const v = e && e[k]; const ms = typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v); if (Number.isFinite(ms)) return ms; } return null; };
  const notes = [];
  // the game's Pikkit id, kept for the day (pikkit_ids.json): a re-read does not search for it again
  const gk = (C ? C.lg + ':' : '') + away + '@' + home, kev = NV_PK_EVENT.get(gk);
  let event = kev && Date.now() - kev.at < 18 * 3600e3 && (!starts || !kev.starts || Math.abs(kev.starts - starts) < 6 * 3600e3) ? kev.event : null;
  if (event) notes.push('the game\'s id kept from an earlier read');
  for (const t of [home, away]) {
    if (event) break;
    const q = C ? (C.q && C.q[t]) || t : NV_NBA_NICK[t] || t;
    // (12-9: /events/search answered 200 with no game for every team, NBA, NFL and college alike, all day: not one game
    // line was read. Pikkit's own search, the one a player is found by, lists games too, each with its teams
    // (nvPkSearchIds leaves those out). It is asked first; /events/search only where it has no game.)
    const ev = await nvPikkitGet('/search', { q }, sid).catch(() => null);
    if (ev && (ev.status === 401 || ev.status === 403)) { const e = new Error('Pikkit refused the session: connect again'); e.code = 401; throw e; }
    let hits = ev && ev.status === 200 ? nvPkEventHits(ev.data) : [], via = ' (Pikkit\'s search)';
    if (!hits.length) {
      notes.push('search "' + q + '": ' + (ev ? ev.status + ' ' + nvPkShape(ev.data).slice(0, 200) : 'no answer'));
      const e2 = await nvPikkitGet('/events/search', { q }, sid).catch(() => null);
      const list = e2 && e2.status === 200 ? (Array.isArray(e2.data) ? e2.data : e2.data && (e2.data.events || e2.data.data || e2.data.results)) : null;
      hits = Array.isArray(list) ? list.filter(e => e && e._id) : [];
      via = ' (events/search' + (hits.length || !e2 ? '' : ': ' + nvPkShape(e2.data).slice(0, 120)) + ')';
    }
    // the game: its start within 6 hours of Novig's and, where its answer names them, both teams
    const both = C ? e => { const w = LINE_KEY.cnorm(JSON.stringify(e)); return [away, home].every(c => C.tbl[c].names.some(n => w.includes(n))); }
      : e => { const w = JSON.stringify(e).toLowerCase(); return w.includes(NV_NBA_NICK[away]) && w.includes(NV_NBA_NICK[home]); };
    const near = e => starts && when(e) && Math.abs(when(e) - starts) < 6 * 3600 * 1000;
    // a college team's name is searched among many schools and sports: the game must name both teams, or be the only one near the start
    const pick = hits.find(e => near(e) && both(e)) || (C ? (hits.filter(near).length === 1 ? hits.find(near) : null) : hits.find(near)) || null;
    notes.push('search "' + q + '": ' + (ev ? ev.status : 'no answer') + ', ' + hits.length + ' games' + via + (pick ? ', took ' + pick._id : '') + (hits.length && !pick ? ' (' + nvPkShape(hits[0]).slice(0, 200) + ')' : ''));
    if (pick) event = String(pick._id);
  }
  if (!event) return { why: 'Pikkit: no game found for ' + away + ' @ ' + home, notes };
  const ko = !fresh ? NV_PKG_ODDS.get(gk) : null, usedKept = !!(ko && ko.event === event && Date.now() - ko.at < NV_PKL_ODDS_TTL);
  const e = usedKept ? { status: 200, data: ko.data } : await nvPikkitGet('/event/odds/' + encodeURIComponent(event), null, sid);
  if (e.status !== 200) { NV_PK_EVENT.delete(gk); return { why: 'Pikkit\'s odds on the game answered ' + e.status, event, notes }; }
  if (!usedKept) { NV_PKG_ODDS.set(gk, { at: Date.now(), event, data: e.data }); if (!kev || kev.event !== event) NV_PK_EVENT.set(gk, { at: Date.now(), event, starts: starts || 0 }); }
  let lostPick = false;
  const { picks, skipped } = LINE_KEY.gamePicks(e.data, away, home, C && C.tbl);
  notes.push(picks.length + ' game-line picks read' + (picks.length ? '' : ' (' + nvPkShape(e.data).slice(0, 300) + ')'));
  // each line's two sides: Yes and No picks of one key (a moneyline's two teams: each the other's No)
  const byKey = {};
  for (const p of picks) {
    // a moneyline is one line, the home team's: its Yes the home pick, its No the away one (game_lines.py turns it round
    // for the away team), so no slip holds both
    if (p.key.startsWith('win|')) { if (p.key === `win|${home}|0`) { byKey[p.key] = { y: p, n: picks.find(x => x.id === p.other) }; } continue; }
    const k = byKey[p.key] || (byKey[p.key] = {});
    k[p.yes ? 'y' : 'n'] = k[p.yes ? 'y' : 'n'] || p;
  }
  // per market (kind and team), its most even lines first by Pikkit's own two prices; NV_PKG_LINES of each
  const groups = {};
  for (const [k, v] of Object.entries(byKey)) {
    if (!v.y || !v.n) continue;
    const a = nvPkOdds(v.y.odds), b = nvPkOdds(v.n.odds), g = k.split('|').slice(0, 2).join('|');
    (groups[g] || (groups[g] = [])).push({ k, v, gap: a > 1 && b > 1 ? Math.abs(1 / a - 1 / b) : 1 });
  }
  // a college game: only the lines its slips are on (C.want), each market's lines asked together
  const picked = C && C.want ? Object.values(groups).map(g => g.filter(x => C.want.has(x.k))).filter(g => g.length)
    : Object.values(groups).map(g => g.sort((x, y) => x.gap - y.gap).slice(0, g[0] && g[0].k.startsWith('win|') ? 1 : NV_PKG_LINES));
  if (C && C.want && !picked.length) notes.push('none of the slips\' ' + C.want.size + ' lines is on Pikkit\'s list');
  if (C && C.collect) return { collect: picked.flat().map(x => ({ k: x.k, y: x.v.y.id, n: x.v.n.id })), event, notes, usedKept };   // priced by nvPkLineRound, across games
  const lines = {}, names = {};
  const deep = Math.max(0, ...picked.map(x => x.length));
  for (let j = 0; j < deep; j++) {
    for (const side of ['y', 'n']) {
      const want = picked.map(g => g[j]).filter(Boolean).map(x => ({ id: x.v[side].id, k: x.k }));
      if (!want.length) continue;
      const ids = [...new Set(want.map(w => w.id))].sort((a, b) => a.localeCompare(b));
      const bs = await nvPikkitPost('/betslip', { outcomes: ids.map(id => ({ outcome_id: id, selected: true })), region_code: region }, sid);
      if (bs.status === 401 || bs.status === 403) { const er = new Error('Pikkit refused the session: connect again'); er.code = 401; throw er; }
      const straight = bs.status === 200 && bs.data && Array.isArray(bs.data.straight) ? bs.data.straight : [];
      if (bs.status !== 200) notes.push('bet slip answered ' + bs.status);
      const gotIds = new Set();
      straight.forEach((st, i) => {
        const own = st && [st.outcome_id, st.parent_outcome_id, st.outcome && st.outcome._id, st.temp_data && st.temp_data.outcome_id].find(v => v != null && ids.includes(String(v)));
        const w = want.find(x => x.id === String(own != null ? own : ids[i]));
        if (!w || !Array.isArray(st.options)) return;
        gotIds.add(w.id);
        for (const o of st.options) {
          const nmx = o.institution_name || o.name || (nvLb().pikkit.books || {})[o.institution_id];
          const bk = nvPkBook(nmx), x = nvPkOdds(o.odds);
          const moved = Array.isArray(o.adjustments) ? o.adjustments.length > 0 : !!o.adjustments;
          if (!nmx || !bk || !bk.key || moved || o.suspended || !(x > 1)) continue;
          const L = lines[w.k] || (lines[w.k] = {}), pair = L[bk.key] || (L[bk.key] = [null, null]);
          pair[side === 'y' ? 0 : 1] = Math.round(10000 / x) / 10000;
          names[bk.key] = bk.label;
        }
      });
      if (bs.status !== 200 || ids.some(id => !gotIds.has(id))) lostPick = true;
    }
  }
  // a kept list of markets with a pick the slip did not price: the list is read again, once
  if (lostPick && usedKept) { NV_PKG_ODDS.delete(gk); return nvPkGameRead(away, home, starts, true, C); }
  for (const k of Object.keys(lines)) {   // one side alone is no two-way price
    for (const b of Object.keys(lines[k])) if (!(lines[k][b][0] > 0 && lines[k][b][1] > 0)) delete lines[k][b];
    if (!Object.keys(lines[k]).length) delete lines[k];
  }
  // skipped: each market the key did not read as a board line, and its picks: a new wording shows up here (the probe)
  return { lines, names, event, notes, picks: picks.map(p => p.words).slice(0, 200), skipped };
}
const NV_PKG_LINES = Math.max(1, Math.min(4, Number(process.env.PIKKIT_GAME_LINES) || 3));   // lines of each market asked, the most even first
// The games of a line round, every sport, priced together (Max, 12-9: "you can do mutiple ask at a time i thought?
// just cant do same game"). Each game's list of markets is read as a game's is (nvPkGameRead: its id kept for the day, its list for
// an hour), then every game's picks go in shared bet slips: one pick a game in a slip, PIKKIT_COLLEGE_SLIP (10) games a
// slip, the slip's picks all Yes sides or all No sides. So a round of 8 games with 2 lines each is 4 slips, not 16.
// A pick Pikkit leaves out of a shared slip (or a slip it refuses) is asked again in a slip of its own game alone, and
// the log says so once a round. Pikkit's `straight` entry of each pick is its price; never the slip's parlay price.
const NV_PK_LINE_SLIP = Math.max(1, Math.min(30, nvPkEnv('PIKKIT_LINE_SLIP', 'PIKKIT_COLLEGE_SLIP', 10)));
let NV_PKC_RUN = false;
function nvPkStraight(bs, ids) {   // a /betslip answer: id -> [{ key, label, x }] of each sportsbook with a price on it
  const out = new Map(), straight = bs.status === 200 && bs.data && Array.isArray(bs.data.straight) ? bs.data.straight : [];
  straight.forEach((st, i) => {
    const own = st && [st.outcome_id, st.parent_outcome_id, st.outcome && st.outcome._id, st.temp_data && st.temp_data.outcome_id].find(v => v != null && ids.includes(String(v)));
    const id = String(own != null ? own : ids[i]);
    if (!ids.includes(id) || !Array.isArray(st.options)) return;
    const got = [];
    for (const o of st.options) {
      const nmx = o.institution_name || o.name || (nvLb().pikkit.books || {})[o.institution_id];
      const bk = nvPkBook(nmx), x = nvPkOdds(o.odds);
      const moved = Array.isArray(o.adjustments) ? o.adjustments.length > 0 : !!o.adjustments;
      if (nmx && bk && bk.key && !moved && !o.suspended && x > 1) got.push({ key: bk.key, label: bk.label, x });
    }
    out.set(id, got);
  });
  return out;
}
// A round in parts of PIKKIT_LINE_SLIP (10) games, each read, priced and kept before the next (12-9: a redeploy every few
// minutes cut every round of 16 before its slips, so no game line was priced; a part's slips still hold one pick of
// each of its games).
async function nvPkLineRound(list) {
  if (NV_PKC_RUN || !nvLb().pikkit) return;
  NV_PKC_RUN = true;
  const out = { priced: 0, games: 0, slips: 0, why: [] };
  try { for (let i = 0; i < list.length && nvLb().pikkit; i += NV_PK_LINE_SLIP) await nvPkLinePart(list.slice(i, i + NV_PK_LINE_SLIP), out); }
  finally {
    NV_PKC_RUN = false;
    if (out.games) console.log('[pikkit-game] ' + out.priced + ' of ' + out.games + ' games priced in ' + out.slips + ' slips' + (out.why.length ? ' · ' + out.why.join(' · ').slice(0, 300) : ''));
  }
}
async function nvPkLinePart(list, out) {
  try {
    await NV_PK_ALS.run('bg', async () => {
      if (!nvLb().owner) await new Promise(ok => nvLbRun(nvLbGet('owner'), ok));
      const sid = nvLb().pikkit.sid, region = NV_PK_REGION || nvLb().pikkit.region || '';
      const gs = [];
      for (const g of list) {   // each game's list of markets (no slip yet)
        const k = nvPkGameKey(g.G);
        let r;
        try { r = await nvPkGameRead(g.G.away, g.G.home, g.at, false, Object.assign({}, g.G, { want: g.want, collect: true })); }
        catch (e) { if (e.code === 401) throw e; r = { why: 'Pikkit could not be reached: ' + e.message }; }
        // each game as it is found or not, with how (12-9: a round's one line at its end never came, a redeploy first)
        console.log('[pikkit-game] ' + k + ': ' + (r && r.why ? r.why : 'found' + (r && r.event ? ' ' + r.event : '')) + (r && r.notes && r.notes.length ? ' · ' + r.notes.join(' · ').slice(0, 600) : ''));
        gs.push({ k, g, r, lines: {}, names: {}, kept: {}, picks: (r && r.collect || []).flatMap(c => [{ k: c.k, id: c.y, side: 0 }, { k: c.k, id: c.n, side: 1 }]) });
      }
      const put = (G, p, got) => { for (const b of got) { const L = G.lines[p.k] || (G.lines[p.k] = {}), pair = L[b.key] || (L[b.key] = [null, null]); pair[p.side] = Math.round(10000 / b.x) / 10000; G.names[b.key] = b.label; } };
      const ask = async items => {   // items: [{ G, p }], one a game; returns the items Pikkit left out
        const ids = [...new Set(items.map(it => it.p.id))].sort((a, b) => a.localeCompare(b));
        const bs = await nvPikkitPost('/betslip', { outcomes: ids.map(id => ({ outcome_id: id, selected: true })), region_code: region }, sid);
        if (bs.status === 401 || bs.status === 403) { const e = new Error('Pikkit refused the session: connect again'); e.code = 401; throw e; }
        const got = nvPkStraight(bs, ids), lost = [];
        for (const it of items) { if (got.has(it.p.id)) put(it.G, it.p, got.get(it.p.id)); else lost.push(it); }
        return { lost, status: bs.status };
      };
      // slot j: every game's j-th pick (one a game); the Yes sides of slot j and the No sides never share a slip
      const deep = Math.max(0, ...gs.map(G => G.picks.length));
      let lost = [], slips = 0, said = null;
      // A line is kept as soon as a book has both its sides (every second slot), marked `part` until the round's end:
      // a redeploy mid-round loses only the lines not yet asked, and the next round asks those (nvPkLinesWarm). 12-17:
      // a part kept nothing until its last slip, 2 to 3 minutes in, and the server was redeployed every 2 to 6.
      const two = bk => Object.fromEntries(Object.entries(bk).filter(([, pr]) => pr[0] > 0 && pr[1] > 0));
      const keepNow = () => {
        const t = Date.now(); let any = false;
        for (const G of gs) {
          const done = Object.keys(G.lines).filter(k => !G.kept[k] && Object.keys(two(G.lines[k])).length);
          if (!done.length) continue;
          const had = NV_PKG.get(G.k), keep = had && had.lines && t - had.at < NV_PKL_OLD ? had : null;
          const lines = Object.assign({}, keep && keep.lines), lat = Object.assign({}, keep && (keep.lat || Object.fromEntries(Object.keys(keep.lines).map(x => [x, keep.at]))));
          for (const k of done) { lines[k] = two(G.lines[k]); lat[k] = G.kept[k] = t; }
          NV_PKG.set(G.k, { at: t, part: t, lines, lat, names: Object.assign({}, keep && keep.names, G.names), event: G.r.event, notes: G.r.notes });
          any = true;
        }
        if (any) nvPkLinesSave();
      };
      for (let j = 0; j < deep; j++) {
        const slot = gs.filter(G => G.picks[j]).map(G => ({ G, p: G.picks[j] }));
        for (let i = 0; i < slot.length; i += NV_PK_LINE_SLIP) {
          const r = await ask(slot.slice(i, i + NV_PK_LINE_SLIP)); slips++;
          if (r.lost.length && !said) said = 'a slip of ' + Math.min(NV_PK_LINE_SLIP, slot.length - i) + ' games was not priced whole: Pikkit answered ' + r.status + ', ' + r.lost.length + ' picks left out';
          lost = lost.concat(r.lost);
        }
        if (j % 2) keepNow();
      }
      // the picks left out: a game's, of one side, in a slip of their own
      const again = new Map();
      for (const it of lost) { const kk = it.G.k + '|' + it.p.side; (again.get(kk) || again.set(kk, []).get(kk)).push(it); }
      for (const items of again.values()) { await ask(items); slips++; }
      if (said) console.log('[pikkit-game] ' + said + '; asked again one game a slip');
      for (const G of gs) {
        for (const k of Object.keys(G.lines)) {   // one side alone is no two-way price
          for (const b of Object.keys(G.lines[k])) if (!(G.lines[k][b][0] > 0 && G.lines[k][b][1] > 0)) delete G.lines[k][b];
          if (!Object.keys(G.lines[k]).length) delete G.lines[k];
        }
        const had = NV_PKG.get(G.k), n = Object.keys(G.lines).length;
        // only this round's lines were asked: the ones read before stay beside them (not past NV_PKL_OLD)
        const keep = had && had.lines && Date.now() - had.at < NV_PKL_OLD ? had : null;
        // lat: when each line was read (the game's `at` is its newest read's; a line kept from an earlier round is older)
        const t = Date.now(), lat = Object.assign({}, keep && (keep.lat || Object.fromEntries(Object.keys(keep.lines).map(x => [x, keep.at]))), Object.fromEntries(Object.keys(G.lines).map(x => [x, G.kept[x] || t])));
        if (n) NV_PKG.set(G.k, { at: t, lines: Object.assign({}, keep && keep.lines, G.lines), lat, names: Object.assign({}, keep && keep.names, G.names), event: G.r.event, notes: G.r.notes });
        else NV_PKG.set(G.k, Object.assign({}, keep || { lines: null }, { at: keep ? keep.at : Date.now(), why: G.r.why || 'no book prices on the slips\' lines', tried: Date.now(), notes: G.r.notes }));
        if (!n && G.r.usedKept) NV_PKG_ODDS.delete(G.k);   // a kept list that priced nothing: read again next round
      }
      if (NV_PKG.size > 300) { const cut = Date.now() - 6 * 3600 * 1000; for (const [g, v] of NV_PKG) if ((v.tried || v.at) < cut) NV_PKG.delete(g); }
      const priced = gs.filter(G => Object.keys(G.lines).length);
      out.priced += priced.length; out.games += gs.length; out.slips += slips; out.why.push(...gs.filter(G => G.r.why).map(G => G.k + ': ' + G.r.why));
      nvPkLinesSave();
    });
  } catch (e) { console.log('[pikkit-game] round stopped: ' + e.message); if (e.code === 401) throw e; }
}
// GET /api/nba/pikkit-game-probe?game=SAS@DAL[&starts=<ms>]: reads the game from Pikkit now: the game found, every pick
// as read (its words => its key), each book's two-way price on the lines asked, or why there is nothing.
app.get('/api/nba/pikkit-game-probe', async (req, res) => {
  if (!(nvBetsAuth(req, res) && nvOwnerAuth(req, res))) return;   // (the boards' Pikkit prices: the owner's session)
  if (!nvLb().pikkit) return res.status(409).json({ error: 'Pikkit is not connected' });
  // any sport's game as the line round reads it: ?lg=nba|nfl|nhl|cbb|cfb|soccer&game=AWAY@HOME (codes for the pros,
  // Novig's names otherwise: "Utah State@BYU"; soccer's home team second, as for any other)
  const glg = NV_PK_GAME_SPORTS.has(req.query.lg) ? req.query.lg : '';
  if (glg) {
    const [ca, ch] = String(req.query.game || '').split('@').map(x => x.trim());
    if (!ca || !ch) return res.status(400).json({ error: 'give ?game=AWAY@HOME' });
    const G = nvPkGameOf(glg, glg === 'soccer' ? { player: ch + ' v ' + ca } : { player: ca + ' @ ' + ch });
    if (!G) return res.status(400).json({ error: 'no such game: give the teams as the boards name them' });
    let st = Number(req.query.starts) || 0;
    if (!st) for (const [bk, B] of NV_BOARDS) if (nvPkSport(bk) === glg) for (const r of (B.rows || new Map()).values()) { const g = !st && r && Number(r.starts) > Date.now() && nvPkGameOf(bk, r); if (g && g.away === G.away && g.home === G.home) st = Number(r.starts); }
    try { return res.json(Object.assign({ game: G.away + ' @ ' + G.home, lg: glg, starts: st }, await nvPkGameRead(G.away, G.home, st, true, G))); }
    catch (e) { return res.status(502).json({ error: e.message }); }
  }
  const [away, home] = String(req.query.game || '').split('@').map(x => LINE_KEY.code(x.trim()));
  if (!away || !home) return res.status(400).json({ error: 'give ?game=AWAY@HOME as NBA codes (SAS@DAL)' });
  // its start, from the boards' row of the game where there is one (Pikkit's search lists the teams' next games)
  let starts = Number(req.query.starts) || 0;
  if (!starts) for (const B of NV_BOARDS.values()) for (const r of (B.rows || new Map()).values()) if (!starts && r && r.player === away + ' @ ' + home && r.starts > Date.now()) starts = Number(r.starts);
  try { res.json(Object.assign({ game: away + ' @ ' + home, starts, region: NV_PK_REGION || nvLb().pikkit.region || '' }, await nvPkGameRead(away, home, starts, true))); }
  catch (e) { res.status(502).json({ error: e.message }); }
});
app.post('/api/nba/novig-requote', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const { league, wide, key } = req.body || {};
  nvSoonRes(req, res, 'rq|' + String(league || '') + '|' + String(key || ''));
  let acct = null;
  if (nvKalshi(league) && !(acct = nvKalshiAuth(req, res))) return;
  const all = nvCheck(req, 'kalshi', true).ok || nvCheck(req, 'kalshi', true, 'X-Kalshi-Peek').ok;   // (quiet: this request was let in above)
  nvRequote(league, wide, key, (why, row, code) => why ? res.status(code).json({ error: why }) : res.json({ row: nvServe(league, row, all), now: Date.now() }), acct);
});

// POST /api/nba/books-fetch { league, wide, key } — the opened row's "Fetch all 4 books" (Max, 12-2: if I hit a
// fetch button, it updates all 4). The slip is priced again on its own board, as its ↻ does (today's leg prices
// and that book's new answer), then asked of the other books for the same legs (scan_books.py): Novig's keyless
// quote, a Kalshi and a Polymarket request for quote, ProphetX's public price. Each answer, or the reason there is
// none, is kept with the slip (nvBookPut) and shows on every tab that lists it. Needs the Kalshi passcode: three
// of the four are asked with the owner's keys. Nothing is bought. One slip at a time.
const NV_BOOKS_PY = path.join(NV_PY_DIR, 'scan_books.py');
let NV_BFETCH = null;   // the slip being fetched: league + '|' + key
// A second press on the slip being fetched waits for that fetch's answer (Max, 12-5: "When I hit fetch PM, takes a time.
// Often doesn't work."): the phone had given up on the first request while the server went on, and the press again
// was refused "another slip's books are being fetched".
const NV_BJOIN = [];
// One slip's Fetch PM: priced again on its own board while the other three books are asked (reply(code, body)). The
// opened row's button, and the Compare tab's rescans (nvRescan).
function nvBooksFetch(league, wide, key, reply, acct, hold) {
  // (a price-only ask: the group's pooled keys, nvPriceEnv; Polymarket left out only when nobody has a Polymarket key)
  const PE = nvPriceEnv(acct), env = PE && PE.env;
  if (!env) return reply(409, { error: 'no key of the group can be read: add one again on the Group page' });
  const noPoly = KA.count() > 0 && !PE.p;
  const book = NV_LEAGUES.concat('nba').includes(league) ? nvBook4(league) : null;
  const B = NV_BOARDS.get(`${league}:${wide ? 1 : 0}`), row0 = B && B.rows.get(String(key));
  if (!book || !row0) return reply(404, { error: 'that slip is no longer on the board' });
  if (row0.starts && row0.starts <= Date.now()) return reply(409, { error: 'the game has started' });
  const id = league + '|' + String(key);
  if (NV_BFETCH === id) return void NV_BJOIN.push(reply);
  if (NV_BFETCH) return reply(429, { error: 'another slip\'s books are being fetched' });
  NV_BFETCH = id;
  const noOwn = !!NV_OWN_SCRIPT[league] && !nvKalshi(league) && !nvPx(league);   // a board with no ↻ of its own (none now: DK's was the one, removed 12-8): its book is asked with the others
  const own = cb => (noOwn || (noPoly && book === 'polymarket') ? cb(noOwn ? null : 'nobody in the group has added a Polymarket key')
    : nvRequote(league, wide, key, why => cb(why || null), acct));
  // The slip's own ↻ and the other books at once (Max, 12-5: "takes a time"): one after the other, a Kalshi slip waited
  // on Kalshi's request for quote before Novig, Polymarket and ProphetX were even asked. The others are asked on the
  // row's legs, which a ↻ does not change.
  let ownWhy = null, done = false, timer = null;
  // hold: the scans make way first (nvHold), and the Fetch PM starts NV_HOLD_MS later
  const pause = hold ? new Promise(ok => { nvHold(true); console.log(`[hold] the scans wait for a Fetch PM (${league} ${key})`); setTimeout(ok, NV_HOLD_MS); }) : Promise.resolve();
  const ownDone = pause.then(() => new Promise(ok => own(w => { ownWhy = w; ok(); })));
  const procs = [];
  const finish = (code, body) => {
    if (done) return;
    done = true; NV_BFETCH = null; clearTimeout(timer); procs.forEach(p => { try { p.kill(); } catch (_) {} });
    if (hold) nvHold(false);
    const more = NV_BJOIN.splice(0);
    reply(code, body);
    more.forEach(f => f(code, body));
  };
  const books = row => {
    const ask = NV_BOOKS4.filter(b => (b !== book || noOwn) && !(noPoly && b === 'polymarket'));
    // The same slip on another book's board (Max, 12-3: a Novig NFL row's Kalshi and Polymarket "—", the slip
    // bought on Polymarket at 3.66x): that board's row carries the book's own markets, and the book is asked by
    // them. The others by the row's own legs (scan_books: Novig's ids, else one player's NBA props by name).
    const sig = nvSlipSig(row), alt = {};
    if (sig) for (const [k, Bx] of NV_BOARDS) {
      const lg = k.split(':')[0], bk = NV_LEAGUES.concat('nba').includes(lg) ? nvBook4(lg) : null;
      if (!bk || bk === book || !ask.includes(bk)) continue;
      for (const x of Bx.rows.values()) if (Array.isArray(x.legs) && x.legs.length && !(x.starts && x.starts <= Date.now()) && nvSlipSig(x) === sig && (!alt[bk] || (x.at || 0) > (alt[bk].row.at || 0))) alt[bk] = { league: lg, row: x };
    }
    // (a board lists only its last scan's slips: else the row an open bet on that book was made on, its markets the same)
    if (sig) for (const b of Object.values(nvLbFor(acct).ledger)) {
      const bk = b && b.book, x = b && b.row;
      if (!bk || bk === book || alt[bk] || !ask.includes(bk) || b.res || !x || !Array.isArray(x.legs) || !x.legs.length || x.book !== bk || (x.starts && x.starts <= Date.now()) || nvSlipSig(x) !== sig) continue;
      alt[bk] = { league: String(b.board || ''), row: x };
    }
    const run = input => new Promise(ok => {
      const proc = nvPyAsk([NV_BOOKS_PY], { env, input }, A => {
        if (A.start) return ok({ err: 'could not start: ' + A.start });
        ok(A.r && A.r.books ? { r: A.r } : { err: A.err || 'no answer' });
      });
      if (proc) procs.push(proc);
    });
    timer = setTimeout(() => finish(504, { error: 'the books did not answer' }), 100 * 1000);
    const rest = ask.filter(b => !alt[b]);
    return Promise.all([rest.length ? run({ row, book, league: NV_PY_LEAGUE(league), ask: rest }) : Promise.resolve({ r: { books: {} } })]
      .concat(Object.entries(alt).map(([b, a]) => run({ row: a.row, book: b, league: NV_PY_LEAGUE(a.league), ask: [b] }).then(o => {
        // (asked on its own board's row: what it said, or why not, is this book's answer)
        if (o.r && o.r.books && o.r.books[b] && o.r.books[b].x > 1) o.r.books[b].via = a.league;
        return o;
      })))).then(outs => ({ outs, ask, alt, rest, sig }));
  };
  Promise.all([pause.then(() => books(row0)), ownDone]).then(([o]) => o)
    .then(({ outs, ask, alt, rest, sig }) => {
      if (done) return;
      const row = B.rows.get(String(key)) || row0;   // (the row its ↻ has just priced)
      const first = outs[0];
      if (!first.r && !Object.keys(alt).length) return finish(502, { error: first.err });
      const r = { books: Object.assign({}, ...outs.map(o => (o.r && o.r.books) || {})) };
      for (const b of rest) if (!r.books[b] && first.err) r.books[b] = { why: first.err.slice(0, 200), at: Date.now() / 1000, soft: true, again: true };
      console.log('[books] ' + league + ' ' + String(row.player || '') + ' · ' + String(row.label || '') + ' (sig ' + (sig || 'none') + '): ' +
        ask.map(b => b + (alt[b] ? ' via ' + alt[b].league : '') + ' = ' + (r.books[b] ? (r.books[b].x > 1 ? r.books[b].x.toFixed(2) + 'x' : String(r.books[b].why || 'no price')) : 'no answer')).join(' | '));
      const sigs = nvSigs(league, row);
      if (noOwn && r.books[book] && !(r.books[book].x > 1)) ownWhy = String(r.books[book].why || 'no price').slice(0, 200);
      for (const b of NV_BOOKS4) {
        const e = r.books[b];
        if (!e) continue;
        const at = Math.round((e.at || Date.now() / 1000) * 1000);
        nvBookPut(sigs, b, Object.assign({ at, starts: row.starts || 0, league, key: row.key }, e.x > 1 ? { x: e.x, ids: e.ids, combo: e.combo, url: e.url } : Object.assign({ why: String(e.why || 'no price').slice(0, 200) }, e.again ? { again: true } : {})), !!e.soft);
        if (b === book && e.x > 1 && row.j > 0 && row.j < 1) {   // its own book, on a board with no ↻: the row's price and EV at the fair value it has
          const j = row.j, x = e.x, qk = Math.max(0, (j * (x - 1) - (1 - j)) / (x - 1)) * 25;
          Object.assign(row, { slip_x: x, ev: j * x - 1, qk, wager: qk * 250, at: at / 1000 });
          nvSaveBoards();
        }
      }
      if (book !== 'polymarket') nvPolyAdopt(league, row, r.books.polymarket);
      if (book !== 'kalshi') nvKalshiAdopt(league, row, r.books.kalshi);
      // a slip with no signature (a leg Novig has no id for, on a slip that is not one player's props) keeps nothing: the answer still shows now
      const served = Object.assign({}, nvServe(league, row, true));
      if (!sigs.length) served.books = Object.fromEntries(Object.entries(r.books).map(([b, e]) => [b, { x: e.x, why: e.why, again: e.again || undefined, at: Math.round((e.at || 0) * 1000), ids: e.ids, combo: e.combo, url: e.url }]).filter(([b]) => b !== book));
      finish(200, { row: served, own: ownWhy, asked: ask, now: Date.now() });
    }).catch(e => finish(500, { error: 'the fetch stopped: ' + String((e && e.message) || e).slice(0, 160) }));
}
// A Polymarket price asked off another book's NBA slip (Fetch PM on a Novig, Kalshi or ProphetX row), put on the
// Polymarket NBA board as a row of its own, so Compare's Bet button can buy it (Max, 12-5: "Don't see a way to bet with
// poly either on that SGP ... doesn't let me bet through site"). The Bet button needs a row on a Polymarket board: before
// this only a slip that board's own pass had found could be bought. The row is the asking row with Polymarket's
// markets for its legs (scan_books.on_polymarket's legs), at the price just asked. Only what scan_polymarket's Bet
// re-reads the same way as its own NBA rows: one player's props, every leg an Over (its NBA re-read has no Under), two
// legs with their r or three with their three r's, and a fair value. The Bet still reads every leg again and buys only
// at the price shown or better and above fair (scan_polymarket.place). The board's next pass that runs to its end takes
// it off unless it finds the slip itself.
function nvPolyAdopt(league, row, e) {
  if (!e || !(e.x > 1) || e.via || !Array.isArray(e.legs) || nvPoly(league) || NV_PY_LEAGUE(league) !== 'nba' || !row) return;
  const legs = row.legs || [], n = legs.length, j = row.j;
  if (e.legs.length !== n || !e.legs.every(L => L && typeof L.id === 'string' && L.id && !L.sell)) return;
  if (['mates', 'mate', 'game'].includes(row.kind) || String(row.player || '').includes(' + ') || !(j > 0 && j < 1)) return;
  if (!legs.every(L => NV_XPROPS.has(L.stat) && Number.isFinite(L.line) && nvLegSide(L) !== 'under')) return;
  if (n === 2 ? !Number.isFinite(row.r) : !(n === 3 && Array.isArray(row.rs) && row.rs.length === 3)) return;
  const board = NV_BEST.nba.polymarket, B = nvBoard(`${board}:0`), own = nvBook4(league);
  const key = 'pm:' + e.legs.map(L => L.id).join(','), had = B.rows.get(key);
  const at = (e.at || Date.now() / 1000);
  if (had && !had.adopted) return;   // the board's own pass has this slip: its row is the one bought
  const x = e.x, qk = Math.max(0, (j * (x - 1) - (1 - j)) / (x - 1)) * 25;
  const pmTwin = nvTwinOf(B, { key, legs: e.legs.map(L => ({ id: L.id, sell: false })) });
  if (pmTwin && !pmTwin.adopted) return;   // ... in its own order of the legs (12-18)
  const pm = Object.assign({}, row, {
    key, type: 'row', book: 'polymarket', adopted: league,
    legs: legs.map((L, i) => Object.assign({}, L, { id: e.legs[i].id, sell: false, nv: own === 'novig' ? L.id : L.nv })),
    slip_x: x, ev: j * x - 1, qk, wager: qk * 250, at, url: e.url || null, fair_x: 1 / j,
    novig_x: own === 'novig' ? row.slip_x : row.novig_x });
  for (const k of ['combo', 'kalshi_x', 'kalshi_ev', 'kalshi_qk', 'kalshi_why', 'kalshi_url', 'kalshi_at', 'quote']) delete pm[k];
  nvRowPut(`${board}:0`, B, pm);
  nvSaveBoards();
}
// A Kalshi price asked off another book's NBA slip (Fetch PM or Compare's Rescan on a Novig or ProphetX row, a slip
// from the Pikkit tab), put on Kalshi's NBA board as a row of its own, as nvPolyAdopt does for Polymarket (Max, 12-10:
// Klay Thompson 15+ PTS · 4+ 3PM at Kalshi +183 on Compare from a Rescan, "Not showing up on Kalshi tab. And no Kalshi
// bet button"). Compare's Bet and the Kalshi tab both need a row on a Kalshi board: before this only a slip Kalshi's
// own pass had found could be bought, and with Auto-scan's Kalshi switched off that board was 6 hours old. The row is
// the asking row with Kalshi's markets for its legs (scan_books.on_kalshi's legs: ticker, event, Yes or No), at the
// price just asked. Only what scan_kalshi's Bet re-reads as its own NBA rows (reprice): one player's props, two legs
// with their r or three with their three r's, and a fair value. The Bet reads every leg again and buys only at the
// price shown or better and above fair (scan_kalshi.place). The board's next pass that runs to its end takes it off
// unless it finds the slip itself.
function nvKalshiAdopt(league, row, e) {
  if (!e || !(e.x > 1) || e.via || !Array.isArray(e.legs) || nvKalshi(league) || NV_PY_LEAGUE(league) !== 'nba' || !row) return;
  const legs = row.legs || [], n = legs.length, j = row.j;
  if (e.legs.length !== n || !e.legs.every(L => L && typeof L.id === 'string' && L.id && typeof L.event === 'string' && L.event && typeof L.yes === 'boolean')) return;
  // (a slip of one game's own lines, kind "game", too since 12-10: Max, "On wife Kalshi, why can't I bet on app", a Novig
  // DAL team total + 1H total at Kalshi +209 with "Open on Kalshi", then "Yes" to its Bet. Its legs were found by their
  // line keys (scan_books.kalshi_nba_lines), so each keeps its line key, which is what joins it to the Novig row on
  // Compare; a spread's or moneyline's Yes or No is Kalshi's, not the leg's Over or Under. Kalshi's Bet reads a game
  // line again by line_books, off Novig's book on the leg's own outcome (nv) and Kalshi's.)
  const game = row.kind === 'game';
  if (['mates', 'mate'].includes(row.kind) || String(row.player || '').includes(' + ') || !(j > 0 && j < 1)) return;
  if (!legs.every((L, i) => L && L.stat && Number.isFinite(L.line) && (game ? typeof L.lk === 'string' && L.lk : (nvLegSide(L) !== 'under') === e.legs[i].yes))) return;
  if (n === 2 ? !Number.isFinite(row.r) : !(n === 3 && Array.isArray(row.rs) && row.rs.length === 3)) return;
  const board = NV_BEST.nba.kalshi, B = nvBoard(`${board}:0`), own = nvBook4(league);
  // (keyed as Kalshi's own pass keys the row, so a row its pass found is the one bought: a game's "ticker" or "ticker:n")
  const key = e.legs.map(L => game ? L.id + (L.yes ? '' : ':n') : `${L.id}:${L.yes ? 'yes' : 'no'}`).join(','), had = B.rows.get(key);
  if (had && !had.adopted) return;   // the board's own pass has this slip: its row is the one bought
  const kTwin = nvTwinOf(B, { key, legs: e.legs.map(L => ({ id: L.id, yes: L.yes })) });
  if (kTwin && !kTwin.adopted) return;   // ... in its own order of the legs (12-18)
  const x = e.x, qk = Math.max(0, (j * (x - 1) - (1 - j)) / (x - 1)) * 25, at = e.at || Date.now() / 1000;
  const k = Object.assign({}, row, {
    key, type: 'row', book: 'kalshi', adopted: league,
    legs: legs.map((L, i) => Object.assign({}, L, { id: e.legs[i].id, event: e.legs[i].event, yes: e.legs[i].yes, side: game ? (e.legs[i].yes ? 'over' : 'under') : nvLegSide(L),
      nv: own === 'novig' ? L.id : L.nv })),
    slip_x: x, ev: j * x - 1, qk, wager: qk * 250, at, fair_x: 1 / j, combo: e.combo || null,
    novig_x: own === 'novig' ? row.slip_x : row.novig_x });
  if (e.yes > 0 && e.yes < 1) Object.assign(k, { quote: e.yes, raw_x: 1 / e.yes });
  for (const f of ['url', 'kalshi_x', 'kalshi_ev', 'kalshi_qk', 'kalshi_why', 'kalshi_url', 'kalshi_at', 'via', 'ids']) delete k[f];
  nvRowPut(`${board}:0`, B, k);
  nvSaveBoards();
}
app.post('/api/nba/books-fetch', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const k0 = nvCheck(req, 'kalshi'), kc = k0.ok ? k0 : nvCheck(req, 'kalshi', false, 'X-Kalshi-Peek');
  if (!kc.ok) return nvDeny(res, kc);
  const { league, wide, key } = req.body || {};
  nvBooksFetch(league, wide, key, nvReplySoon(req, res, 'pm'), kc.acct || KA.owner, true);
});

// The Compare tab's rescans (Max, 12-3: "Add a rescan top 10 button. And a rescan player button"): slips queued here and
// fetched one after another as Fetch PM does each (nvBooksFetch), so a run goes on with the phone locked. A second rescan
// while one runs is added to its end; slips already queued are not asked twice. /api/nba/best shows its progress.
let NV_RESCAN = null;   // { label, items: [{ league, key, who }], i, ok, fail, why: [], started, done, cur }
// (40 until 12-12; a searched game's Rescan sends every slip of the game, Max: "rescan the whole game". RESCAN_MAX sets it.)
const NV_RESCAN_MAX = Number(process.env.RESCAN_MAX) > 0 ? Number(process.env.RESCAN_MAX) : 100;
function nvRescanState() {
  const R = NV_RESCAN;
  if (!R || (R.done && Date.now() - R.done > 10 * 60000)) return null;
  const cur = R.cur && !R.cur.off ? R.cur : null, queue = R.done ? [] : R.items.slice(R.i + (R.cur ? 1 : 0)), cards = {};
  for (const it of (cur && !R.done ? [cur] : []).concat(queue)) if (it.card) cards[it.card] = (cards[it.card] || 0) + 1;
  return { label: R.label, total: R.items.length, i: R.i, ok: R.ok, fail: R.fail, why: R.why.slice(-3), started: R.started, done: R.done || null,
           stopped: R.stopped || undefined, cards,   // (cards: how many slips each card's own press still has to come)
           cur: cur ? cur.league + '|' + cur.key : null, cwho: cur ? cur.who : null,
           by: KA.count() && R.acct ? KA.nameOf(R.acct.id) : null,
           queued: queue.map(it => it.league + '|' + it.key) };
}
function nvRescanEnd(R, stopped) {
  R.done = Date.now(); R.cur = null; R.stopped = !!stopped;
  console.log(`[rescan] ${R.label}: ${R.ok} fetched, ${R.fail} not${stopped ? ' (stopped)' : ''}`);
}
// A run is over the moment it is stopped (12-21), not when the slip being fetched has answered: a press on Rescan then
// starts a new one. That slip's answer still comes in when it does; its run (R) goes no further.
function nvRescanNext(R) {
  if (R !== NV_RESCAN || R.done) return;
  if (R.i >= R.items.length) return nvRescanEnd(R);
  if (NV_BFETCH) { R.cur = null; return setTimeout(nvRescanNext, 2000, R); }   // an opened slip's Fetch PM goes first
  const it = R.items[R.i];
  R.cur = it;
  nvBooksFetch(it.league, !!it.wide, it.key, (code, out) => {   // (wide: a wide board's row on Compare with Wide books ticked)
    if (code === 200) R.ok++;
    else { R.fail++; R.why.push(`${it.who || it.key}: ${(out && out.error) || 'error ' + code}`); }
    R.i++; R.cur = null;
    setTimeout(nvRescanNext, 300, R);
  }, it.acct || R.acct);
}
// Some of a run's slips taken back out of it: those of keys, and those the card's own press queued (a searched game's
// slips no longer on screen are on no list of keys). The one being fetched is let go, and the run goes on with the rest.
function nvRescanDrop(R, keys, card, may) {
  const off = it => (keys.has(it.league + '|' + it.key) || (card && it.card === card)) && may(it), at = R.i + (R.cur ? 1 : 0);
  const rest = R.items.slice(at), keep = rest.filter(it => !off(it));
  let n = rest.length - keep.length;
  if (R.cur && !R.cur.off && off(R.cur)) { R.cur.off = true; n++; }
  R.items = R.items.slice(0, at).concat(keep);
  if (n && !keep.length && (!R.cur || R.cur.off)) nvRescanEnd(R, true);
  return n;
}
// POST /api/nba/rescan { items: [{ league, key, who }], label, card } queues slips; { stop: true } ends the run at once;
// { stop: true, items, card } takes those slips out of it (Max, 12-21: "when i hit rescan, and then hit it again, turn
// the rescan off"). The same passcodes as Fetch PM.
app.post('/api/nba/rescan', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const k0 = nvCheck(req, 'kalshi'), kc = k0.ok ? k0 : nvCheck(req, 'kalshi', false, 'X-Kalshi-Peek');
  if (!kc.ok) return nvDeny(res, kc);
  const b = req.body || {}, acct = kc.acct || KA.owner;
  // (each slip is asked on the keys of whoever queued it; a stop, by whoever started the run or the owner)
  const card = String(b.card || '').slice(0, 120);
  if (b.stop) {
    const R = NV_RESCAN && !NV_RESCAN.done ? NV_RESCAN : null, mine = a => !KA.count() || acct.owner || (a || KA.owner).id === acct.id;
    if (R && (Array.isArray(b.items) || card)) {
      const keys = new Set((Array.isArray(b.items) ? b.items : []).map(it => String((it && it.league) || '') + '|' + String((it && it.key) || '')));
      const hit = it => keys.has(it.league + '|' + it.key) || (card && it.card === card);
      if (!nvRescanDrop(R, keys, card, it => mine(it.acct || R.acct)) && R.items.slice(R.i).some(it => !it.off && hit(it))) return res.status(409).json({ error: 'someone else in the group started that rescan' });
    } else if (R) {
      if (!mine(R.acct)) return res.status(409).json({ error: 'someone else in the group started that rescan' });
      nvRescanEnd(R, true);
    }
    return res.json({ rescan: nvRescanState() });
  }
  const okLeague = NV_LEAGUES.concat('nba');
  const items = (Array.isArray(b.items) ? b.items : []).map(it => ({ league: String((it && it.league) || ''), key: String((it && it.key) || '').slice(0, 300),
    who: String((it && it.who) || '').slice(0, 60), wide: !!(it && it.wide), card, acct })).filter(it => okLeague.includes(it.league) && it.key);
  if (!items.length) return res.status(400).json({ error: 'no slips to rescan' });
  const label = String(b.label || 'rescan').slice(0, 60);
  const R = NV_RESCAN && !NV_RESCAN.done ? NV_RESCAN : null;
  if (R) {
    const have = new Set(R.items.slice(R.i).map(it => it.league + '|' + it.key));
    if (R.cur && R.cur.off && items.some(it => it.league === R.cur.league && it.key === R.cur.key)) R.cur.off = false;   // (let go and asked for again while its answer is on the way)
    const more = items.filter(it => !have.has(it.league + '|' + it.key)).slice(0, Math.max(0, NV_RESCAN_MAX - (R.items.length - R.i)));
    R.items.push(...more);
    if (more.length) R.label = R.label === label ? label : R.label + ' + ' + label;
    return res.json({ rescan: nvRescanState(), added: more.length });
  }
  const seen = new Set();
  NV_RESCAN = { label, items: items.filter(it => { const k = it.league + '|' + it.key; return seen.has(k) ? false : seen.add(k); }).slice(0, NV_RESCAN_MAX),
                i: 0, ok: 0, fail: 0, why: [], started: Date.now(), done: 0, cur: null, acct };
  console.log(`[rescan] ${label}: ${NV_RESCAN.items.length} slips`);
  nvRescanNext(NV_RESCAN);
  res.json({ rescan: nvRescanState(), added: NV_RESCAN.items.length });
});



// The price Compare shows for a book on this row's slip: the newest kept for its legs on any board (NV_XB, which holds
// each board's own rows too) or, for the row's own book, the row itself where nothing kept is newer. As /api/nba/best
// picks it: a slip on another day's game, or a kept price whose board has since finished a pass without it, is passed by.
function nvPushPrice(league, row, bk) {
  let best = bk === nvBook4(league) && row.slip_x > 1 ? { x: row.slip_x, at: Math.round((row.at || 0) * 1000) } : null;
  for (const s of nvSigs(league, row)) {
    const e = (NV_XB.get(s) || {})[bk];
    if (!e || !(e.x > 1)) continue;
    if (row.starts && e.starts && Math.abs(row.starts - e.starts) > NV_XSAME_MS) continue;
    if (nvKeptGone(e)) continue;
    if (!best || e.at > best.at) best = e;
  }
  return best;
}

// POST /api/nba/novig-push { league, wide, key } — the Discord button on a slip (Max, 11-30: a "push to
// Discord" button on Novig and Kalshi). The row as the board has it now goes to the alerts' channel as one
// message, whatever its EV and whether or not alerts are on. Nothing is priced and nothing is bet. A Kalshi
// or ProphetX row needs the Kalshi passcode too, as everything else on those boards does. The message names
// the row's game on every board (Max, 12-2: the bot that grades the channel could not tell which game).
app.post('/api/nba/novig-push', async (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const { league, wide, key } = req.body || {};
  if ((nvKalshi(league) || nvKGated(league)) && !nvKalshiAuth(req, res)) return;
  const B = NV_BOARDS.get(`${league}:${wide ? 1 : 0}`), row = B && B.rows.get(String(key));
  if (!row) return res.status(404).json({ error: 'not on the board now' });
  // The slip as the page shows it (Max, 12-9, a post at 2.98x +4.1% beside Compare's 3.10x +7.9% at the same minute:
  // "Didn't match"): its fair value at the legs' newest reads (nvLegFresh, as nvServe gives every page), and the price
  // the page shows. book: the book whose price Compare's line shows (its best; Max, 12-3: "needs to pick the right book
  // and odds"). Its price is the newest kept for these legs, the board's own row included, as Compare picks it
  // (nvPushPrice): the button posted the board row's own price even where Compare showed a newer one (a Fetch PM, ↻,
  // another book's pass reading Novig). A book tab's button (no book) posts its row's own price, as the tab shows it.
  let post = nvLegFresh(league, nvFlag(league, row));
  const bk = (req.body || {}).book;
  if (bk && NV_BOOKS4.includes(bk)) {
    const e = nvPushPrice(league, row, bk), p = post.j > 0 && post.j < 1 ? post.j : post.fair_x > 1 ? 1 / post.fair_x : null;
    if (!e || !(e.x > 1) || !p) return res.status(409).json({ error: `no ${bk} price for this slip to post` });
    const ids = Array.isArray(e.ids) && e.ids.length === (row.legs || []).length ? e.ids : null;
    post = Object.assign({}, post, { book: bk, slip_x: e.x, ev: p * e.x - 1, qk: Math.max(0, (p * (e.x - 1) - (1 - p)) / (e.x - 1)) * 25,
      at: e.at / 1000, legs: ids ? post.legs.map((L, i) => Object.assign({}, L, { id: ids[i] })) : post.legs },
      bk !== nvBook4(league) ? { combo: e.combo, url: e.url } : {});
  }
  try {
    res.json(await NV_ALERTS.push(league, post, await nvGameNameNow(league, row)));
  } catch (e) { res.status(502).json({ error: e.message }); }
});

app.get('/healthz', (_req, res) => res.send('ok'));

// A promise nobody caught is logged, and the server stays up. Node ends the process on one, and a Bet in flight then
// goes unanswered with its order perhaps in (a full volume under a member's join, the database gone at boot: found 12-9).
process.on('unhandledRejection', e => console.error('[unhandled rejection]', (e && e.stack) || e));
app.listen(PORT, '0.0.0.0', () => console.log('Listening on 0.0.0.0:' + PORT));
