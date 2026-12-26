'use strict';
// The database (Max, 12-2: "saving every scan into database and matching those up against bets and winners will
// help ... I want everyone to survive a rebuild. Make a database with all my bets. Host in railway").
// Postgres on Railway, reached through DATABASE_URL. Without that variable (a local run, a test) every call
// here does nothing and the server runs as before.
//   bets   every bet of the ledgers (bet_ledger.json stays the working copy; this is the copy a rebuild can't lose,
//          and what the ledger is read back from where the file is gone). acct is whose bet it is: 'owner', or a
//          Kalshi group member's id (kalshiAccounts.js; 12-4: "We need to add user id in bet database"). A bet is
//          known by (acct, id): two accounts can hold the same combo, or sync the same Pikkit bet.
//   slips  every slip a scan has priced, once a game: its legs, and whether it won (graded off the box scores)
//   scans  every reading of a slip: when, on which board, its fair chance and what each book paid
// scan_ev (a view) is the three together: one line a reading, with the slip's result and the EV it showed.
//   paper_tickets  every ticket of the paper account (paperTrade.js; Max, 12-4: "save this data so we can track it"),
//                  its result and close. run is when the account was started (a Reset starts a new run; nothing is deleted).
//   paper_marks    every later price of a ticket's slip (its EV trail: a pass's or a reprice's), or why none came
//   paper_passes   every decision: the pass, what it priced, what it took, why the rest were passed
// paper_ev (a view): a ticket with its EV taken, its last EV before the start, CLV and result.
let Pool = null;
try { ({ Pool } = require('pg')); } catch (_) { /* not installed: no database */ }
const URL = process.env.DATABASE_URL || '';
const on = !!(Pool && URL);
const pool = on ? new Pool({ connectionString: URL, max: 4, idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000 }) : null;
if (pool) pool.on('error', e => console.log('[db] ' + e.message));
const say = (what, e) => console.log('[db] ' + what + ': ' + (e && e.message));

const SCHEMA = `
CREATE TABLE IF NOT EXISTS bets (
  id text PRIMARY KEY, book text, via text, lg text, player text, label text, sig text,
  at timestamptz, starts timestamptz, stake double precision, x double precision, p0 double precision,
  res text, pnl double precision, data jsonb NOT NULL, updated timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS bets_sig ON bets (sig);
-- acct: whose bet (12-4): the bets kept before it are the owner's
ALTER TABLE bets ADD COLUMN IF NOT EXISTS acct text NOT NULL DEFAULT 'owner';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
                  WHERE i.indrelid = 'bets'::regclass AND i.indisprimary AND a.attname = 'acct') THEN
    ALTER TABLE bets DROP CONSTRAINT IF EXISTS bets_pkey;
    ALTER TABLE bets ADD PRIMARY KEY (acct, id);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS bets_acct_at ON bets (acct, at);
CREATE TABLE IF NOT EXISTS slips (
  id bigserial PRIMARY KEY, sig text NOT NULL, day text NOT NULL, lg text, player text, team text, label text,
  kind text, legs jsonb, starts timestamptz, row jsonb, res text, graded timestamptz, note text,
  first_seen timestamptz NOT NULL DEFAULT now(), UNIQUE (sig, day));
CREATE INDEX IF NOT EXISTS slips_open ON slips (lg, starts) WHERE res IS NULL;
CREATE TABLE IF NOT EXISTS scans (
  id bigserial PRIMARY KEY, slip bigint NOT NULL REFERENCES slips(id) ON DELETE CASCADE, at timestamptz NOT NULL,
  board text NOT NULL, book text NOT NULL, p real, x real, r real, novig_x real, kalshi_x real,
  UNIQUE (slip, board, at));
-- got: each leg's own number off the box score (12-3: a leg's hit or miss, apart from the slip's, is what checks a
-- leg's fair value and the correlation between them), and the player's minutes: [{ v, hit, min }] in the legs' order.
ALTER TABLE slips ADD COLUMN IF NOT EXISTS got jsonb;
ALTER TABLE slips ADD COLUMN IF NOT EXISTS graded_v int;
-- legs_p: each leg's fair chance at the reading, in the slip's legs' order (12-3: a leg's fair value checked by its own result)
ALTER TABLE scans ADD COLUMN IF NOT EXISTS legs_p real[];
-- pv: which pricing made the reading (12-24, pricingVersion.js); null before it. pricing_versions: each one's files.
ALTER TABLE scans ADD COLUMN IF NOT EXISTS pv text;
CREATE TABLE IF NOT EXISTS pricing_versions (
  id text PRIMARY KEY, first_at timestamptz NOT NULL DEFAULT now(), last_at timestamptz NOT NULL DEFAULT now(), commit text, files jsonb, set jsonb);
CREATE INDEX IF NOT EXISTS scans_slip_at ON scans (slip, at);
-- quotes: every book's quote on every line a scan reads, kept when it changed (12-3: "Shouldn't we consider liquidity
-- on that tight line as well"): the Over's (Yes's) bid and ask, the size at each, volume and open interest. What the
-- books are weighed against each other by, checked against the legs' results and closing fair values.
CREATE TABLE IF NOT EXISTS quotes (
  id bigserial PRIMARY KEY, at timestamptz NOT NULL, book text NOT NULL, lg text, player text, stat text, line real,
  bid real, ask real, bid_qty real, ask_qty real, volume real, oi real, market text NOT NULL);
-- depth_study (12-19, Max: "Do you think the walk is to much? Just looking at the top", then "Sure" to a record): a
-- leg's fair with its counted books at the top, walked to $250, $500 and $1,000 (leg_refresh.study), beside the fair
-- the app used, kept each quarter hour it changed in the day before the start. To set each depth against the close
-- (a leg's last row before starts) and the result. Nothing prices off it. A row goes after DEPTH_STUDY_DAYS.
CREATE TABLE IF NOT EXISTS depth_study (
  id bigserial PRIMARY KEY, at timestamptz NOT NULL, sport text, key text NOT NULL, starts timestamptz,
  fair real, f0 real, f250 real, f500 real, f1000 real);
-- near: the walk a leg is priced at since 12-22 (the levels within 3c of the top, depth.near_reach). f1000 is still within
-- 15c, the price until then.
ALTER TABLE depth_study ADD COLUMN IF NOT EXISTS near real;
-- book_study (12-21, Max: "Should we use book fair value in the morning weighted with PM?", then "Yes add that
-- record"): a leg's own side at the app's fair (the exchanges') beside the sportsbooks' no-vig price on the same line
-- (Pikkit's read: their average, how many, each book's), with the exchanges that priced it and the dollars behind
-- them, kept as it changes in the day before the start. A leg's last row before the start is its close: to see
-- whether the books, or a blend, sat nearer the close than the exchanges alone, by hours to the start and by how
-- many exchanges priced the leg. Nothing prices off it. A row goes after BOOK_STUDY_DAYS.
CREATE TABLE IF NOT EXISTS book_study (
  id bigserial PRIMARY KEY, at timestamptz NOT NULL, sport text, key text NOT NULL, side text NOT NULL, starts timestamptz,
  fair real, ex text, liq real, bk real, nb int, age real, books jsonb);
CREATE INDEX IF NOT EXISTS book_study_leg ON book_study (key, side, starts, at);
-- No index (12-9): nothing reads this table; its two indexes were 891 MB, never once used (Max: "i just need it to
-- track that. once that is captured, it can go"). A row goes after QUOTES_KEEP_DAYS (quotesPrune below).
DROP INDEX IF EXISTS quotes_line;
DROP INDEX IF EXISTS quotes_market;
CREATE TABLE IF NOT EXISTS paper_tickets (
  id text PRIMARY KEY, run timestamptz NOT NULL, at timestamptz NOT NULL, book text, board text, sport text, player text, label text,
  game text, starts timestamptz, x double precision, p double precision, ev double precision, need double precision,
  stake double precision, res text, pnl double precision, settled timestamptz, close_x double precision, close_ev double precision,
  data jsonb NOT NULL, updated timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS paper_tickets_run ON paper_tickets (run, at);
CREATE TABLE IF NOT EXISTS paper_marks (
  id bigserial PRIMARY KEY, ticket text NOT NULL REFERENCES paper_tickets(id) ON DELETE CASCADE, at timestamptz NOT NULL, src text,
  x double precision, ev double precision, fair_x double precision, why text, UNIQUE (ticket, at, src));
CREATE TABLE IF NOT EXISTS paper_passes (
  id bigserial PRIMARY KEY, run timestamptz NOT NULL, at timestamptz NOT NULL, board text, book text, sport text, priced int,
  took int, off boolean, why jsonb, near jsonb, tickets jsonb, UNIQUE (board, at));
CREATE INDEX IF NOT EXISTS paper_passes_run ON paper_passes (run, at);
CREATE OR REPLACE VIEW paper_ev AS
  SELECT t.id, t.run, t.at, t.book, t.board, t.sport, t.player, t.label, t.game, t.starts, t.stake, t.x, t.ev AS ev_taken, t.need,
         t.close_x, t.close_ev, CASE WHEN t.close_x > 1 THEN t.x / t.close_x - 1 END AS clv, t.res, t.pnl,
         (SELECT count(*) FROM paper_marks m WHERE m.ticket = t.id AND m.x IS NOT NULL)::int AS prices
    FROM paper_tickets t;
CREATE OR REPLACE VIEW scan_ev AS
  SELECT c.id, c.at, c.board, c.book, s.lg, s.day, s.player, s.team, s.label, s.kind, s.sig, s.starts, s.legs,
         c.p, c.x, c.r, c.novig_x, c.kalshi_x, c.p * c.x - 1 AS ev, s.res, s.got
    FROM scans c JOIN slips s ON s.id = c.slip;
`;
let ready = null;
function init() {
  if (!on) return Promise.resolve(false);
  return ready || (ready = pool.query(SCHEMA).then(() => { keepVersion(); console.log('[db] ready'); return true; }).catch(e => { say('not ready', e); ready = null; return false; }));
}

// ---- which pricing ----
let PV = null;
// v: pricingVersion.version()'s, given once at the start: every reading kept from then on carries its id
function pricing(v) { PV = v && v.id ? v : null; if (on && PV) init(); }
function keepVersion() {
  if (PV) pool.query(`INSERT INTO pricing_versions (id, commit, files, set) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO UPDATE SET last_at = now()`,
    [PV.id, PV.commit, JSON.stringify(PV.files), JSON.stringify(PV.set)]).catch(e => say('pricing version not kept', e));
}
async function pricingVersions() {
  if (!(await init())) return null;
  try { return (await pool.query(`SELECT id, extract(epoch FROM first_at) * 1000 AS first, extract(epoch FROM last_at) * 1000 AS last, commit, files, set FROM pricing_versions ORDER BY first_at`)).rows
    .map(v => Object.assign(v, { first: Number(v.first), last: Number(v.last) })); } catch (e) { say('pricing versions not read', e); return null; }
}

// ---- scans ----
const SLIP_ID = new Map();   // sig|day -> the slip's id
// sig|day -> the slip's legs as they are stored (the first board's order), each as text. A player's slip is one slip on every
// book, and two boards can list its legs the other way round: each reading's legs_p is put in the stored order
// (12-22; it was kept in the reading's own, so the model check could set one leg's chance beside the other's result).
const SLIP_LEGS = new Map();
let legText = L => (L && typeof L === 'object' ? [L.stat, L.line == null ? '' : Number(L.line), L.side].join('|') : '');
const legWords = f => { legText = f; };   // (server.js: a leg as a slip's own sig has it, one stat name whatever the book's)
const legsText = legs => (Array.isArray(legs) ? legs.map(legText) : []);
// p: one number a leg of `legs`; the same in the order of `want` (legsText of the stored legs), or null where they do not match.
function inOrder(p, legs, want) {
  if (!Array.isArray(p) || !Array.isArray(want) || !Array.isArray(legs) || p.length !== legs.length || want.length !== legs.length) return null;
  const mine = legsText(legs), used = new Set(), out = [];
  if (mine.every((t, i) => t === want[i])) return p;
  for (const w of want) { const i = mine.findIndex((t, x) => t === w && !used.has(x)); if (i < 0) return null; used.add(i); out.push(p[i]); }
  return out;
}
const LAST = new Map();      // sig|day|board -> the last reading kept, as text: the same again is not kept
let QUEUE = [], FLUSHING = false;
// n: { sig, day, lg, player, team, label, kind, legs, starts (ms), row, at (ms), board, book, p, x, r, novig_x, kalshi_x }
function scan(n) {
  if (!on || !n || !n.sig || !n.day) return;
  const k = n.sig + '|' + n.day, same = [Math.round(n.p * 500), n.x, n.novig_x, n.kalshi_x].join('|');
  if (LAST.get(k + '|' + n.board) === same) return;
  if (LAST.size > 200000) LAST.clear();
  LAST.set(k + '|' + n.board, same);
  if (QUEUE.length < 50000) QUEUE.push(n);
}
async function flush() {
  if (!on || FLUSHING || !QUEUE.length || !(await init())) return;
  FLUSHING = true;
  const batch = QUEUE.splice(0, 2000);
  try {
    const fresh = new Map();
    for (const n of batch) { const k = n.sig + '|' + n.day; if (!SLIP_ID.has(k) && !fresh.has(k)) fresh.set(k, { sig: n.sig, day: n.day, lg: n.lg, player: n.player, team: n.team, label: n.label, kind: n.kind, legs: n.legs, starts: n.starts || 0, row: n.row }); }
    if (fresh.size) {
      const r = await pool.query(`INSERT INTO slips (sig, day, lg, player, team, label, kind, legs, starts, row)
        SELECT s.sig, s.day, s.lg, s.player, s.team, s.label, s.kind, s.legs, to_timestamp(NULLIF(s.starts, 0) / 1000.0), s.row
          FROM jsonb_to_recordset($1::jsonb) AS s(sig text, day text, lg text, player text, team text, label text, kind text, legs jsonb, starts double precision, row jsonb)
        ON CONFLICT (sig, day) DO UPDATE SET starts = COALESCE(EXCLUDED.starts, slips.starts), row = COALESCE(EXCLUDED.row, slips.row)
        RETURNING id, sig, day, legs`, [JSON.stringify([...fresh.values()])]);
      if (SLIP_ID.size > 200000) { SLIP_ID.clear(); SLIP_LEGS.clear(); }
      for (const s of r.rows) { SLIP_ID.set(s.sig + '|' + s.day, s.id); SLIP_LEGS.set(s.sig + '|' + s.day, legsText(s.legs)); }
    }
    const rows = batch.map(n => ({ pv: PV ? PV.id : null, slip: SLIP_ID.get(n.sig + '|' + n.day), at: n.at, board: n.board, book: n.book, p: n.p, x: n.x || null, r: Number.isFinite(n.r) ? n.r : null, novig_x: n.novig_x || null, kalshi_x: n.kalshi_x || null, legs_p: inOrder(n.legs_p, n.legs, SLIP_LEGS.get(n.sig + '|' + n.day)) })).filter(c => c.slip);
    if (rows.length) await pool.query(`INSERT INTO scans (slip, at, board, book, p, x, r, novig_x, kalshi_x, legs_p, pv)
      SELECT c.slip, to_timestamp(c.at / 1000.0), c.board, c.book, c.p, c.x, c.r, c.novig_x, c.kalshi_x, CASE WHEN jsonb_typeof(c.legs_p) = 'array' THEN ARRAY(SELECT (jsonb_array_elements_text(c.legs_p))::real) END, c.pv
        FROM jsonb_to_recordset($1::jsonb) AS c(slip bigint, at double precision, board text, book text, p real, x real, r real, novig_x real, kalshi_x real, legs_p jsonb, pv text)
      ON CONFLICT (slip, board, at) DO NOTHING`, [JSON.stringify(rows)]);
  } catch (e) { say('scans not kept (' + batch.length + ')', e); }
  FLUSHING = false;
}
if (on) setInterval(() => { flush(); }, 5000).unref();

// ---- the depth study ----
// rows: [{ at (s), sport, key, starts (ms or null), fair, f: [top, $250, $500, $1,000] }] (server.js nvDepthStudy).
// Kept DEPTH_STUDY_DAYS (14; 0 keeps them all), pruned at boot and every hour.
const DEPTH_STUDY_DAYS = Number(process.env.DEPTH_STUDY_DAYS ?? 14);
let DQUEUE = [], DFLUSHING = false;
function depthStudy(rows) {
  if (!on || !Array.isArray(rows)) return 0;
  let n = 0;
  for (const r of rows) {
    if (!r || !r.key || !Array.isArray(r.f) || r.f.length < 4 || DQUEUE.length >= 100000) continue;
    DQUEUE.push({ at: Number(r.at) || Date.now() / 1000, sport: String(r.sport || ''), key: String(r.key), starts: r.starts ? Number(r.starts) / 1000 : null,
      fair: r.fair == null ? null : Number(r.fair), f0: r.f[0], f250: r.f[1], f500: r.f[2], f1000: r.f[3], near: r.f[4] ?? null });
    n++;
  }
  return n;
}
// A prop's key without its game's day (legFair.js gameDay): the studies' tables have the start itself, and their rows
// from before 12-22 have no day.
const noDay = n => Object.assign({}, n, { key: String(n.key).replace(/\|\d{4}-\d\d-\d\d$/, '') });
async function flushDepthStudy() {
  if (!on || DFLUSHING || !DQUEUE.length || !(await init())) return;
  DFLUSHING = true;
  const batch = DQUEUE.splice(0, 5000);
  try {
    await pool.query(`INSERT INTO depth_study (at, sport, key, starts, fair, f0, f250, f500, f1000, near)
      SELECT to_timestamp(q.at), q.sport, q.key, to_timestamp(q.starts), q.fair, q.f0, q.f250, q.f500, q.f1000, q.near
        FROM jsonb_to_recordset($1::jsonb) AS q(at double precision, sport text, key text, starts double precision, fair real,
                                                f0 real, f250 real, f500 real, f1000 real, near real)`, [JSON.stringify(batch.map(noDay))]);
  } catch (e) { say('depth study not kept (' + batch.length + ')', e); }
  DFLUSHING = false;
}
// What the record holds (12-22, Max: "Fix and then do study"): each leg whose game has started, its last row before the
// start (its close) and its last one 3 or more hours before, [key, starts (s), hours before, fair, top, $250, $500, $1,000,
// near]. The results are looked up by whoever reads it (GET /api/depth-study).
async function depthStudyRows(days) {
  if (!(await init())) return null;
  days = Math.max(1, Math.min(30, Math.round(Number(days) || 14)));
  try {
    const q = h => pool.query(`SELECT DISTINCT ON (key, starts) key, extract(epoch FROM starts)::int AS s, extract(epoch FROM starts - at)::float8 / 3600 AS h, fair, f0, f250, f500, f1000, near
      FROM depth_study WHERE starts < now() AND starts > now() - make_interval(days => $1) AND at < starts - make_interval(hours => $2) ORDER BY key, starts, at DESC`, [days, h]);
    const out = r => r.rows.map(o => [o.key, o.s, Math.round(o.h * 100) / 100, o.fair, o.f0, o.f250, o.f500, o.f1000, o.near]);
    const a = await q(0), b = await q(3);
    return { days, cols: ['key', 'starts', 'hours', 'fair', 'f0', 'f250', 'f500', 'f1000', 'near'], close: out(a), early: out(b) };
  } catch (e) { say('depth study not read', e); return null; }
}
// Each prop line's fair at an hour of its game's day (America/Chicago) against its close, summed by hour, day, stat and
// the Over's chance then (12-23; sideStudy.js, GET /api/side-study). An hour's fair is the last row kept by then: a row is
// kept only when a number moved. A line first kept after the hour, one whose game starts within an hour of it, one with no
// row in its last 90 minutes (taken down, or its books too wide), and game lines (keyed by outcome, no Over) are left out.
const SIDE_HOURS = [8, 10, 12, 15];
async function sideStudyRows(days, lg) {
  if (!(await init())) return null;
  days = Math.max(1, Math.min(30, Math.round(Number(days) || 14)));
  try {
    const r = await pool.query(`WITH d AS (
        SELECT key, starts, at, fair, split_part(key, '|', 3) AS stat, date_trunc('day', starts AT TIME ZONE 'America/Chicago') AS day
          FROM depth_study WHERE starts < now() AND starts > now() - make_interval(days => $1) AND at < starts AND fair > 0 AND fair < 1
           AND key NOT LIKE '%|o|%' AND ($2 = 'all' OR sport = $2)),
      c AS (SELECT DISTINCT ON (key, starts) key, starts, at, fair FROM d ORDER BY key, starts, at DESC),
      e AS (SELECT DISTINCT ON (d.key, d.starts, h.h) h.h, d.key, d.starts, d.stat, d.day, d.fair
              FROM d JOIN unnest($3::int[]) AS h(h) ON d.at <= (d.day + make_interval(hours => h.h)) AT TIME ZONE 'America/Chicago'
             WHERE d.starts > (d.day + make_interval(hours => h.h + 1)) AT TIME ZONE 'America/Chicago'
             ORDER BY d.key, d.starts, h.h, d.at DESC)
      SELECT e.h, to_char(e.day, 'YYYY-MM-DD') AS day, e.stat, (CASE WHEN e.fair < .35 THEN 0 WHEN e.fair < .5 THEN 1 WHEN e.fair < .65 THEN 2 ELSE 3 END) AS band,
          count(*)::int AS n, sum(c.fair / e.fair - 1)::float8 AS over, sum((1 - c.fair) / (1 - e.fair) - 1)::float8 AS under, sum(c.fair - e.fair)::float8 AS mv,
          count(*) FILTER (WHERE c.fair > e.fair)::int AS up, count(*) FILTER (WHERE c.fair < e.fair)::int AS down
        FROM e JOIN c ON c.key = e.key AND c.starts = e.starts
       WHERE c.at > c.starts - interval '90 minutes' AND e.fair BETWEEN .15 AND .85
       GROUP BY 1, 2, 3, 4`, [days, lg || 'all', SIDE_HOURS]);
    return r.rows;
  } catch (e) { say('side study not read', e); return null; }
}
// Each prop's kept fair value nearest before a time (12-22: a bet the app first sees after its game began, priced at its legs
// as they were when bet: server.js nvExportPrice). keys with no day. { key: { p (the Over's), starts (ms), at (ms) } }.
async function depthAt(keys, at) {
  if (!keys.length || !(await init())) return {};
  try {
    const r = await pool.query(`SELECT DISTINCT ON (key) key, fair, extract(epoch FROM starts) * 1000 AS s, extract(epoch FROM at) * 1000 AS t FROM depth_study
      WHERE key = ANY($1) AND at <= to_timestamp($2 / 1000.0) + interval '5 minutes' AND at > to_timestamp($2 / 1000.0) - interval '6 hours'
        AND starts > to_timestamp($2 / 1000.0) - interval '10 minutes' AND starts < to_timestamp($2 / 1000.0) + interval '24 hours' AND fair > 0 AND fair < 1
      ORDER BY key, at DESC`, [keys, at]);
    return Object.fromEntries(r.rows.map(o => [o.key, { p: Number(o.fair), starts: Number(o.s), at: Number(o.t) }]));
  } catch (e) { say('kept fair values not read', e); return {}; }
}
async function depthStudyPrune() {
  if (!on || !(DEPTH_STUDY_DAYS > 0) || !(await init())) return 0;
  try {
    const r = await pool.query(`DELETE FROM depth_study WHERE at < now() - make_interval(secs => $1)`, [DEPTH_STUDY_DAYS * 86400]);
    if (r.rowCount) console.log('[db] depth study rows older than ' + DEPTH_STUDY_DAYS + ' days deleted: ' + r.rowCount);
    return r.rowCount;
  } catch (e) { say('depth study not pruned', e); return 0; }
}
if (on) { setInterval(() => { flushDepthStudy(); }, 5000).unref(); setTimeout(() => { depthStudyPrune(); }, 90000).unref(); setInterval(() => { depthStudyPrune(); }, 3600000).unref(); }
// ---- the book study ----
// rows: [{ at (s), sport, key, side, starts (ms), fair, ex ("kalshi+novig"), liq, bk, nb, age (s), books: { fd: 0.51 } }]
// (server.js nvBookStudy). Kept BOOK_STUDY_DAYS (30; 0 keeps them all), pruned at boot and every hour.
const BOOK_STUDY_DAYS = Number(process.env.BOOK_STUDY_DAYS ?? 30);
let BQUEUE = [], BFLUSHING = false;
function bookStudy(rows) {
  if (!on || !Array.isArray(rows)) return 0;
  let n = 0;
  for (const r of rows) {
    if (!r || !r.key || !r.side || !(r.fair > 0 && r.fair < 1) || !(r.bk > 0 && r.bk < 1) || BQUEUE.length >= 100000) continue;
    BQUEUE.push({ at: Number(r.at) || Date.now() / 1000, sport: String(r.sport || ''), key: String(r.key), side: String(r.side), starts: r.starts ? Number(r.starts) / 1000 : null,
      fair: Number(r.fair), ex: r.ex ? String(r.ex) : null, liq: r.liq == null ? null : Number(r.liq), bk: Number(r.bk), nb: Math.round(Number(r.nb) || 0),
      age: r.age == null ? null : Number(r.age), books: r.books && typeof r.books === 'object' ? r.books : null });
    n++;
  }
  return n;
}
async function flushBookStudy() {
  if (!on || BFLUSHING || !BQUEUE.length || !(await init())) return;
  BFLUSHING = true;
  const batch = BQUEUE.splice(0, 5000);
  try {
    await pool.query(`INSERT INTO book_study (at, sport, key, side, starts, fair, ex, liq, bk, nb, age, books)
      SELECT to_timestamp(q.at), q.sport, q.key, q.side, to_timestamp(q.starts), q.fair, q.ex, q.liq, q.bk, q.nb, q.age, q.books
        FROM jsonb_to_recordset($1::jsonb) AS q(at double precision, sport text, key text, side text, starts double precision, fair real,
                                                ex text, liq real, bk real, nb int, age real, books jsonb)`, [JSON.stringify(batch.map(noDay))]);
  } catch (e) { say('book study not kept (' + batch.length + ')', e); }
  BFLUSHING = false;
}
async function bookStudyPrune() {
  if (!on || !(BOOK_STUDY_DAYS > 0) || !(await init())) return 0;
  try {
    const r = await pool.query(`DELETE FROM book_study WHERE at < now() - make_interval(secs => $1)`, [BOOK_STUDY_DAYS * 86400]);
    if (r.rowCount) console.log('[db] book study rows older than ' + BOOK_STUDY_DAYS + ' days deleted: ' + r.rowCount);
    return r.rowCount;
  } catch (e) { say('book study not pruned', e); return 0; }
}
// What the record says (GET /api/book-study): every row of a leg whose game has started, set against the leg's close
// (its last row, kept in the last 90 minutes before the start), by sport, hours to the start and how many exchanges
// priced it. n rows of `legs` legs; the mean miss of the close by the app's fair (ex), the books' price (bk) and the
// two halved (mix); `slope`: of the gap from our fair to the books', the share the fair went on to close (0: the
// books said nothing, 1: the fair went all the way to them); `move`: the mean move of the fair to the close.
async function bookStudyStats(days) {
  if (!(await init())) return null;
  days = Math.max(1, Math.min(60, Math.round(Number(days) || 14)));
  try {
    const r = await pool.query(`WITH c AS (
        SELECT DISTINCT ON (key, side, starts) key, side, starts, fair AS close, at AS cat FROM book_study
         WHERE starts < now() AND starts > now() - make_interval(days => $1) AND at < starts ORDER BY key, side, starts, at DESC)
      SELECT s.sport,
        CASE WHEN s.starts - s.at < interval '1 hour' THEN '0-1h' WHEN s.starts - s.at < interval '3 hours' THEN '1-3h'
             WHEN s.starts - s.at < interval '8 hours' THEN '3-8h' ELSE '8h+' END AS ahead,
        ((s.ex LIKE '%novig%')::int + (s.ex LIKE '%kalshi%')::int + (s.ex LIKE '%polymarket%')::int + (s.ex LIKE '%prophetx%')::int) AS exch,
        count(*)::int AS n, count(DISTINCT (s.key, s.side, s.starts))::int AS legs,
        avg(abs(s.fair - c.close))::float8 AS ex, avg(abs(s.bk - c.close))::float8 AS bk, avg(abs((s.fair + s.bk) / 2 - c.close))::float8 AS mix,
        regr_slope(c.close - s.fair, s.bk - s.fair)::float8 AS slope, avg(c.close - s.fair)::float8 AS move, avg(abs(s.bk - s.fair))::float8 AS gap
      FROM book_study s JOIN c ON c.key = s.key AND c.side = s.side AND c.starts = s.starts
      WHERE s.at < c.cat AND c.cat > c.starts - interval '90 minutes'
      GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`, [days]);
    const t = await pool.query(`SELECT count(*)::int AS rows, count(DISTINCT (key, side, starts))::int AS legs, min(at) AS since FROM book_study`);
    return { days, kept: t.rows[0], groups: r.rows };
  } catch (e) { say('book study not read', e); return null; }
}
if (on) { setInterval(() => { flushBookStudy(); }, 5000).unref(); setTimeout(() => { bookStudyPrune(); }, 95000).unref(); setInterval(() => { bookStudyPrune(); }, 3600000).unref(); }
// ---- quotes ----
// rows: the quote log's [book, player, stat, line, bid, ask, bid_qty, ask_qty, volume, oi, market, at (s)] (quotelog.py).
// A market's quote is kept only when its bid, ask or the size at either changed since the last one kept.
const QLAST = new Map();   // book|market -> the last quote kept, as text
let QQUEUE = [], QFLUSHING = false;
function quotes(lg, rows) {
  if (!on || !Array.isArray(rows)) return;
  for (const q of rows) {
    if (!Array.isArray(q) || q.length < 12 || !q[10]) continue;
    const k = q[0] + '|' + q[10], same = [q[4], q[5], q[6], q[7]].join('|');
    if (QLAST.get(k) === same) continue;
    if (QLAST.size > 300000) QLAST.clear();
    QLAST.set(k, same);
    if (QQUEUE.length < 100000) QQUEUE.push({ at: Number(q[11]) || Date.now() / 1000, book: String(q[0]), lg: String(lg || ''), player: String(q[1] || ''), stat: String(q[2] || ''),
      line: q[3], bid: q[4], ask: q[5], bid_qty: q[6], ask_qty: q[7], volume: q[8], oi: q[9], market: String(q[10]) });
  }
}
async function flushQuotes() {
  if (!on || QFLUSHING || !QQUEUE.length || !(await init())) return;
  QFLUSHING = true;
  const batch = QQUEUE.splice(0, 5000);
  try {
    await pool.query(`INSERT INTO quotes (at, book, lg, player, stat, line, bid, ask, bid_qty, ask_qty, volume, oi, market)
      SELECT to_timestamp(q.at), q.book, q.lg, q.player, q.stat, q.line, q.bid, q.ask, q.bid_qty, q.ask_qty, q.volume, q.oi, q.market
        FROM jsonb_to_recordset($1::jsonb) AS q(at double precision, book text, lg text, player text, stat text, line real, bid real, ask real,
                                                bid_qty real, ask_qty real, volume real, oi real, market text)`, [JSON.stringify(batch)]);
  } catch (e) { say('quotes not kept (' + batch.length + ')', e); }
  QFLUSHING = false;
}
if (on) setInterval(() => { flushQuotes(); }, 5000).unref();
// The quotes are only there until a game's close is kept: CLV and EV% gained or lost are worked out on the tickets and
// bets themselves (paper_tickets.close_x, paperTrade.js), never off this table. So a quote is deleted after
// QUOTES_KEEP_DAYS (2; 0 keeps them all), a batch at a time, at boot and every hour (Max, 12-9: "once that is
// captured, it can go"). It grew to 4.4M rows and 1.5 GB in six days with nothing deleted.
const QUOTES_KEEP_DAYS = Number(process.env.QUOTES_KEEP_DAYS ?? 2);
let QPRUNING = false;
async function quotesPrune() {
  if (!on || QPRUNING || !(QUOTES_KEEP_DAYS > 0) || !(await init())) return 0;
  QPRUNING = true;
  let gone = 0;
  try {
    // ids rise with time, so the newest old id is found once (one pass over the table, there being no index on at)
    // and the rows up to it go in batches by the primary key.
    const top = (await pool.query(`SELECT max(id) AS id FROM quotes WHERE at < now() - make_interval(secs => $1)`, [QUOTES_KEEP_DAYS * 86400])).rows[0].id;
    for (let from = 0; top != null; ) {
      const r = await pool.query(`WITH d AS (DELETE FROM quotes WHERE id IN (SELECT id FROM quotes WHERE id > $1 AND id <= $2 ORDER BY id LIMIT 20000) RETURNING id)
        SELECT count(*)::int AS n, max(id) AS last FROM d`, [from, top]);
      const n = r.rows[0].n;
      gone += n;
      if (!n) break;
      from = r.rows[0].last;
      await new Promise(res => setTimeout(res, 200));
    }
    if (gone) console.log('[db] quotes older than ' + QUOTES_KEEP_DAYS + ' days deleted: ' + gone);
    // The deleted rows' space is reused, not handed back to the disk. Where the table is over 3 times what its live
    // rows need (about 160 bytes a row), VACUUM FULL rewrites it and hands the rest back (Max, 12-9: "do it, its
    // fine"). It locks the table while it runs; the quotes' inserts wait. Once done, the hourly prune keeps it near size.
    const t = (await pool.query(`SELECT pg_relation_size('quotes') AS size, GREATEST(n_live_tup, 1) AS live FROM pg_stat_user_tables WHERE relname = 'quotes'`)).rows[0];
    if (t && Number(t.size) > 64 * 1048576 && Number(t.size) > 3 * 160 * Number(t.live)) {
      const t0 = Date.now();
      await pool.query('VACUUM FULL quotes');
      const after = (await pool.query(`SELECT pg_relation_size('quotes') AS size`)).rows[0].size;
      console.log('[db] quotes rewritten (VACUUM FULL): ' + Math.round(Number(t.size) / 1048576) + ' MB to ' + Math.round(Number(after) / 1048576) + ' MB in ' + Math.round((Date.now() - t0) / 1000) + ' s');
    }
  } catch (e) { say('quotes not pruned', e); }
  QPRUNING = false;
  return gone;
}
if (on) { setTimeout(() => { quotesPrune(); }, 60000).unref(); setInterval(() => { quotesPrune(); }, 3600000).unref(); }

// The slips with no result yet whose game is over: [{ id, player, legs, starts }]
// (two players' slips too, 12-3: each leg is put to its player by the label)
async function ungraded(lg) {
  if (!(await init())) return [];
  const r = await pool.query(`SELECT id, player, label, kind, legs, extract(epoch FROM starts) * 1000 AS starts FROM slips
    WHERE res IS NULL AND lg = $1 AND starts < now() - interval '4 hours' AND starts > now() - interval '21 days' LIMIT 20000`, [lg]);
  return r.rows.map(s => ({ id: s.id, player: s.player, label: s.label || '', kind: s.kind || '', legs: s.legs || [], starts: Number(s.starts) }));
}
// Once (12-7): the slips put down as a push before boxScores.js read a stack's QB leg ("Rattler 22+ completions" on
// the receiver's row) and a "1H" spread filed as a full game's. 988 NFL stacks, 263 three-leg stacks and 422 college
// halves sat as pushes, most of them wins, so the scans' history read those slips as never winning. Graded again by
// nvDbGrade: one graded after the cutoff is the new code's and is left alone.
const GRADE_V = 2;   // the grader's version, kept on each slip it grades: raise it when boxScores.js reads a leg another way
async function reopenPushes() {
  if (!(await init())) return 0;
  // (12-22: every slip graded before GRADE_V with a leg that has no result, a first half's or quarter's leg, or no game
  // found, whatever its result: a leg not read could only make its slip lose. Once each: grade() writes GRADE_V.)
  const r = await pool.query(`UPDATE slips SET res = NULL WHERE res IS NOT NULL AND COALESCE(graded_v, 1) < $1 AND starts > now() - interval '21 days'
    AND (got::text ~ '"hit": null|\\[null|, null' OR legs::text ~* '\\m1[HQ]\\M' OR note = 'no leg found in a final game')`, [GRADE_V]);
  return r.rowCount || 0;
}
async function grade(list) {   // [{ id, res, note, got }]
  if (!list.length || !(await init())) return;
  await pool.query(`UPDATE slips s SET res = g.res, note = g.note, got = g.got, graded = now(), graded_v = ${GRADE_V}
    FROM jsonb_to_recordset($1::jsonb) AS g(id bigint, res text, note text, got jsonb) WHERE s.id = g.id`, [JSON.stringify(list)]);
}
// The readings of some slips (by sig) between two times, oldest first: [{ sig, at (ms), board, book, p, x, r }].
// What a bet with no fair value kept is given its fair value when bet and its close by (server.js: nvLedgerFill).
async function readings(sigs, from, to) {
  if (!sigs.length || !(await init())) return [];
  try {
    const r = await pool.query(`SELECT s.sig, s.legs, c.slip, extract(epoch FROM c.at) * 1000 AS at, c.board, c.book, c.p, c.x, c.r, c.legs_p
      FROM slips s JOIN scans c ON c.slip = s.id
      WHERE s.sig = ANY($1) AND c.at >= to_timestamp($2 / 1000.0) AND c.at <= to_timestamp($3 / 1000.0) ORDER BY c.at`, [sigs, from, to]);
    return r.rows.map(o => ({ sig: o.sig, legs: o.legs || null, slip: Number(o.slip), at: Number(o.at), board: o.board, book: o.book, p: o.p, x: o.x, r: o.r, legs_p: o.legs_p || null }));
  } catch (e) { say('readings not read', e); return []; }
}
// The same, of some slips by their ids (a bet matched to a slip by its legs: server.js nvLedgerFill).
async function readingsOf(ids, from, to) {
  if (!ids.length || !(await init())) return [];
  try {
    const r = await pool.query(`SELECT c.slip, extract(epoch FROM c.at) * 1000 AS at, c.board, c.book, c.p, c.x, c.r, c.legs_p FROM scans c
      WHERE c.slip = ANY($1) AND c.at >= to_timestamp($2 / 1000.0) AND c.at <= to_timestamp($3 / 1000.0) ORDER BY c.at`, [ids, from, to]);
    return r.rows.map(o => ({ slip: Number(o.slip), at: Number(o.at), board: o.board, book: o.book, p: o.p, x: o.x, r: o.r, legs_p: o.legs_p || null }));
  } catch (e) { say('readings not read', e); return []; }
}
// A day's slips of some leagues: what a bet with no sig of a scan's is matched against by its legs and players.
async function slipsOn(days, lgs) {
  if (!days.length || !(await init())) return [];
  try {
    // (a game's slip, "Away @ Home", with its row: a Pikkit bet of game lines is matched to it by the row's legs, server.js nvGameSlipSame)
    const r = await pool.query(`SELECT id, sig, day, lg, player, label, legs, extract(epoch FROM starts) * 1000 AS starts, CASE WHEN player LIKE '% @ %' THEN row END AS row FROM slips WHERE day = ANY($1) AND lg = ANY($2)`, [days, lgs]);
    return r.rows.map(o => ({ id: Number(o.id), sig: o.sig, day: o.day, lg: o.lg, player: o.player || '', label: o.label || '', legs: o.legs || [], starts: Number(o.starts) || null, row: o.row || null }));
  } catch (e) { say('slips not read', e); return []; }
}

// ---- bets ----
// Each account's ledger is sent on its own (acct: 'owner' or a member's id), a few seconds after it changes.
const SENT = new Map();   // acct + '\n' + id -> the bet as last sent, as text
const SYNC = new Map();   // acct -> the send waiting
const sentKey = (acct, id) => acct + '\n' + id;
function syncBets(ledger, sigOf, acct) {
  acct = String(acct || 'owner');
  if (!on || SYNC.has(acct)) return;
  const t0 = setTimeout(async () => {
    SYNC.delete(acct);
    if (!(await init())) return;
    const up = [], seen = new Set();
    for (const b of Object.values(ledger)) {
      if (!b || !b.id) continue;
      seen.add(b.id);
      const t = JSON.stringify(b);
      if (SENT.get(sentKey(acct, b.id)) !== t) up.push({ id: b.id, sig: sigOf(b) || null, data: b, t });
    }
    const pre = acct + '\n', gone = [...SENT.keys()].filter(k => k.startsWith(pre) && !seen.has(k.slice(pre.length))).map(k => k.slice(pre.length));
    try {
      for (let i = 0; i < up.length; i += 500) {
        const part = up.slice(i, i + 500);
        await pool.query(`INSERT INTO bets (acct, id, book, via, lg, player, label, sig, at, starts, stake, x, p0, res, pnl, data, updated)
          SELECT $2, b.id, d->>'book', d->>'via', d->>'lg', d->>'player', d->>'label', b.sig,
                 to_timestamp((d->>'at')::double precision / 1000), to_timestamp(NULLIF((d->>'starts')::double precision, 0) / 1000),
                 (d->>'stake')::double precision, (d->>'x')::double precision, (d->>'p0')::double precision, d->>'res', (d->>'pnl')::double precision, d, now()
            FROM (SELECT j.id, j.sig, j.data AS d FROM jsonb_to_recordset($1::jsonb) AS j(id text, sig text, data jsonb)) b
          ON CONFLICT (acct, id) DO UPDATE SET book = EXCLUDED.book, via = EXCLUDED.via, lg = EXCLUDED.lg, player = EXCLUDED.player, label = EXCLUDED.label, sig = EXCLUDED.sig,
            at = EXCLUDED.at, starts = EXCLUDED.starts, stake = EXCLUDED.stake, x = EXCLUDED.x, p0 = EXCLUDED.p0, res = EXCLUDED.res, pnl = EXCLUDED.pnl, data = EXCLUDED.data, updated = now()`,
          [JSON.stringify(part.map(u => ({ id: u.id, sig: u.sig, data: u.data }))), acct]);
        for (const u of part) SENT.set(sentKey(acct, u.id), u.t);
      }
      if (gone.length) { await pool.query('DELETE FROM bets WHERE acct = $2 AND id = ANY($1)', [gone, acct]); for (const id of gone) SENT.delete(sentKey(acct, id)); }
      if (up.length || gone.length) console.log('[db] bets' + (acct === 'owner' ? '' : ' (member ' + acct + ')') + ': ' + up.length + ' kept' + (gone.length ? ', ' + gone.length + ' removed' : ''));
    } catch (e) { say('bets not kept', e); }
  }, 3000);
  if (t0.unref) t0.unref();
  SYNC.set(acct, t0);
}
// Bets let go for good (server.js nvPikkitDrop: the imports retired): out of the table whether or not this
// process sent them (syncBets removes only those it sent since it started). One account's.
async function dropBets(ids, acct) {
  acct = String(acct || 'owner');
  if (!ids || !ids.length || !(await init())) return 0;
  try { const r = await pool.query('DELETE FROM bets WHERE acct = $2 AND id = ANY($1)', [ids, acct]); for (const id of ids) SENT.delete(sentKey(acct, id)); return r.rowCount || 0; }
  catch (e) { say('bets not removed', e); return 0; }
}
// Every bet of one account (a member taken out of the group: their bets go with their keys).
async function dropAcct(acct) {
  acct = String(acct || '');
  if (!acct || acct === 'owner' || !(await init())) return 0;
  const t = SYNC.get(acct); if (t) { clearTimeout(t); SYNC.delete(acct); }
  for (const k of [...SENT.keys()]) if (k.startsWith(acct + '\n')) SENT.delete(k);
  try { return (await pool.query('DELETE FROM bets WHERE acct = $1', [acct])).rowCount || 0; } catch (e) { say('bets not removed', e); return 0; }
}
async function loadBets(acct) {
  if (!(await init())) return [];
  try { return (await pool.query('SELECT data FROM bets WHERE acct = $1', [String(acct || 'owner')])).rows.map(r => r.data); } catch (e) { say('bets not read', e); return []; }
}
// ---- the paper account ----
// Sent a few seconds after a change: each ticket as it now is (one row a ticket), its new prices, each decision.
const PT = new Map(), PSENT = new Map();   // id -> { run, k } waiting; id -> the ticket as last sent, as text
let PM = [], PP = [], PFLUSHING = false;
function paperTicket(k, run) { if (on && k && k.id) PT.set(k.id, { run, k }); }
function paperMark(id, m) { if (on && id && m && PM.length < 50000) PM.push({ ticket: id, at: m.at, src: m.src || null, x: m.x || null, ev: Number.isFinite(m.ev) ? m.ev : null, fair_x: m.fx || null, why: m.why || null }); }
function paperPass(rec, run) { if (on && rec && PP.length < 5000) PP.push({ run, at: rec.at, board: rec.board, book: rec.book, sport: rec.sport, priced: rec.priced, took: rec.took.length, off: !!rec.off, why: rec.why, near: rec.near, tickets: rec.took }); }
async function flushPaper() {
  if (!on || PFLUSHING || !(PT.size || PM.length || PP.length) || !(await init())) return;
  PFLUSHING = true;
  try {
    const ts = [];
    for (const [id, { run, k }] of PT) { const t = JSON.stringify(k); if (PSENT.get(id) !== t) ts.push({ id, run, t, d: Object.assign({}, k, { row: undefined }) }); }
    PT.clear();
    for (let i = 0; i < ts.length; i += 500) {
      const part = ts.slice(i, i + 500);
      await pool.query(`INSERT INTO paper_tickets (id, run, at, book, board, sport, player, label, game, starts, x, p, ev, need, stake, res, pnl, settled, close_x, close_ev, data, updated)
        SELECT j.id, to_timestamp(j.run / 1000.0), to_timestamp((d->>'at')::double precision / 1000), d->>'book', d->>'board', d->>'sport', d->>'player', d->>'label',
               COALESCE(d->>'gameName', d->>'game'), to_timestamp(NULLIF((d->>'starts')::double precision, 0) / 1000), (d->>'x')::double precision, (d->>'p')::double precision,
               (d->>'ev')::double precision, (d->>'need')::double precision, (d->>'stake')::double precision, d->>'res', (d->>'pnl')::double precision,
               to_timestamp((d->>'settledAt')::double precision / 1000), (d->'last'->>'x')::double precision, (d->'last'->>'ev')::double precision, d, now()
          FROM jsonb_to_recordset($1::jsonb) AS j(id text, run double precision, d jsonb)
        ON CONFLICT (id) DO UPDATE SET res = EXCLUDED.res, pnl = EXCLUDED.pnl, settled = EXCLUDED.settled, close_x = EXCLUDED.close_x, close_ev = EXCLUDED.close_ev,
          game = EXCLUDED.game, data = EXCLUDED.data, updated = now()`, [JSON.stringify(part.map(u => ({ id: u.id, run: u.run, d: u.d })))]);
      for (const u of part) PSENT.set(u.id, u.t);
    }
    if (PM.length) {
      const ms = PM.splice(0, 5000);
      await pool.query(`INSERT INTO paper_marks (ticket, at, src, x, ev, fair_x, why)
        SELECT m.ticket, to_timestamp(m.at / 1000.0), m.src, m.x, m.ev, m.fair_x, m.why
          FROM jsonb_to_recordset($1::jsonb) AS m(ticket text, at double precision, src text, x double precision, ev double precision, fair_x double precision, why text)
          WHERE EXISTS (SELECT 1 FROM paper_tickets t WHERE t.id = m.ticket)
        ON CONFLICT (ticket, at, src) DO NOTHING`, [JSON.stringify(ms)]);
    }
    if (PP.length) {
      const ps = PP.splice(0, 1000);
      await pool.query(`INSERT INTO paper_passes (run, at, board, book, sport, priced, took, off, why, near, tickets)
        SELECT to_timestamp(p.run / 1000.0), to_timestamp(p.at / 1000.0), p.board, p.book, p.sport, p.priced, p.took, p.off, p.why, p.near, p.tickets
          FROM jsonb_to_recordset($1::jsonb) AS p(run double precision, at double precision, board text, book text, sport text, priced int, took int, off boolean, why jsonb, near jsonb, tickets jsonb)
        ON CONFLICT (board, at) DO NOTHING`, [JSON.stringify(ps)]);
    }
  } catch (e) { say('paper account not kept', e); }
  PFLUSHING = false;
}
if (on) setInterval(() => { flushPaper(); }, 5000).unref();
// The latest run, to read the account back where its file is gone (a redeploy with no volume): { run (ms), tickets, passes }.
async function loadPaper() {
  if (!(await init())) return null;
  try {
    const r = await pool.query('SELECT extract(epoch FROM max(run)) * 1000 AS run FROM paper_tickets');
    const run = r.rows[0] && r.rows[0].run ? Number(r.rows[0].run) : null;
    if (!run) return null;
    const t = await pool.query('SELECT data FROM paper_tickets WHERE run = to_timestamp($1 / 1000.0) ORDER BY at', [run]);
    const p = await pool.query(`SELECT extract(epoch FROM at) * 1000 AS at, board, book, sport, priced, off, why, near, tickets FROM paper_passes
      WHERE run = to_timestamp($1 / 1000.0) ORDER BY at DESC LIMIT 60`, [run]);
    for (const row of t.rows) PSENT.set(row.data.id, JSON.stringify(row.data));
    return { run, tickets: t.rows.map(x => x.data), passes: p.rows.reverse().map(x => ({ at: Number(x.at), board: x.board, book: x.book, sport: x.sport, priced: x.priced,
      off: x.off || undefined, why: x.why || {}, near: x.near || [], took: x.tickets || [] })) };
  } catch (e) { say('paper account not read', e); return null; }
}
// Every run, for a look back (GET /api/paper/history; Max, 12-7: "review paper trader and see why it's getting crushed"):
// the tickets as kept (legs, the box-score numbers, the trail), every price after each, and the decisions without their
// lists. Reads only. { runs: [{ run, tickets }], marks: [...], passes: [...] }, or null without a database.
async function paperHistory() {
  if (!(await init())) return null;
  try {
    const t = await pool.query('SELECT extract(epoch FROM run) * 1000 AS run, data FROM paper_tickets ORDER BY run, at');
    const m = await pool.query(`SELECT ticket, extract(epoch FROM at) * 1000 AS at, src, x, ev, fair_x, why FROM paper_marks ORDER BY ticket, at`);
    const p = await pool.query(`SELECT extract(epoch FROM run) * 1000 AS run, extract(epoch FROM at) * 1000 AS at, board, book, sport, priced, took, off, why
      FROM paper_passes ORDER BY at`);
    const runs = new Map();
    for (const r of t.rows) { const k = Number(r.run); if (!runs.has(k)) runs.set(k, []); runs.get(k).push(r.data); }
    return { runs: [...runs].map(([run, tickets]) => ({ run, tickets })),
      marks: m.rows.map(r => ({ ticket: r.ticket, at: Number(r.at), src: r.src, x: r.x, ev: r.ev, fx: r.fair_x, why: r.why || undefined })),
      passes: p.rows.map(r => ({ run: Number(r.run), at: Number(r.at), board: r.board, book: r.book, sport: r.sport, priced: r.priced, took: r.took, off: r.off || undefined, why: r.why || {} })) };
  } catch (e) { say('paper history not read', e); return null; }
}
// Every real bet, every account's (GET /api/bets/history; Max, 12-7: "Can you get every trade? Not just paper"):
// [{ acct, ...the bet as kept }], oldest first. Reads only.
async function betsHistory() {
  if (!(await init())) return null;
  try { return (await pool.query('SELECT acct, data FROM bets ORDER BY at NULLS LAST, id')).rows.map(r => Object.assign({ acct: r.acct }, r.data)); }
  catch (e) { say('bets not read', e); return null; }
}
// Every slip the scans priced in the last `days` days that the box scores settled, with each board's last reading before
// the start (GET /api/slips/history): what the boards said against what happened, taken or not. Reads only.
// ago: the window ends this many days back (scripts/replay.py asks for a few days at a time: 60 at once is 250 MB)
async function slipsHistory(days, ago) {
  if (!(await init())) return null;
  days = Math.max(1, Math.min(60, Math.round(Number(days) || 7)));
  try {
    const r = await pool.query(`SELECT s.id, s.lg, s.day, s.player, s.label, s.kind, s.legs, extract(epoch FROM s.starts) * 1000 AS starts, s.res, s.got, s.note, s.row->>'game' AS game, s.team,
        COALESCE(NULLIF(s.row->>'build', ''), NULLIF(s.kind, ''), '?') || CASE WHEN s.row->>'under' = 'true' THEN ':u' ELSE '' END AS build,
        (SELECT jsonb_agg(jsonb_build_object('board', c.board, 'book', c.book, 'at', extract(epoch FROM c.at) * 1000, 'p', c.p, 'x', c.x, 'r', c.r,
                'novig_x', c.novig_x, 'kalshi_x', c.kalshi_x, 'legs_p', c.legs_p, 'pv', c.pv))
           FROM (SELECT DISTINCT ON (board) * FROM scans WHERE slip = s.id AND at < s.starts ORDER BY board, at DESC) c) AS last
      FROM slips s WHERE s.res IS NOT NULL AND s.starts > now() - make_interval(days => $1::int + $2::int) AND ($2::int = 0 OR s.starts <= now() - make_interval(days => $2::int)) ORDER BY s.starts`,
      [days, Math.max(0, Math.min(365, Math.round(Number(ago) || 0)))]);
    return r.rows.map(x => Object.assign(x, { starts: Number(x.starts), last: (x.last || []).map(c => Object.assign(c, { at: Number(c.at) })) }));
  } catch (e) { say('slips not read', e); return null; }
}
// Each build's slips on each book over the last `days` days (GET /api/builds/stats; Max, 12-10: "Any other builds we
// should remove?"): how many slips it priced, how many showed +3% and +8% at any reading, the average EV of its readings,
// and of the slips that showed +3%, how many the box scores settled won and lost. A slip with a leg that has no result
// (a push, a leg not found) is in neither count: with its other legs won it has no result, so only its losses were
// counted and its build looked worse than it is (12-22; the model check's rule, calibration.js `whole`). Reads only.
async function buildStats(days, lg) {
  if (!(await init())) return null;
  days = Math.max(1, Math.min(30, Math.round(Number(days) || 7)));
  try {
    const r = await pool.query(`SELECT book, build, count(*)::int AS slips, count(*) FILTER (WHERE best >= 0.03)::int AS at3,
        count(*) FILTER (WHERE best >= 0.08)::int AS at8, round((sum(ev_sum) / NULLIF(sum(n), 0) * 100)::numeric, 1)::float AS avg_ev,
        round((max(best) * 100)::numeric, 1)::float AS best_ev,
        count(*) FILTER (WHERE best >= 0.03 AND res = 'won' AND whole)::int AS won, count(*) FILTER (WHERE best >= 0.03 AND res = 'lost' AND whole)::int AS lost
      FROM (SELECT c.book, s.id, s.res,
              COALESCE(NULLIF(s.row->>'build', ''), NULLIF(s.kind, ''), '?') || CASE WHEN s.row->>'under' = 'true' THEN ':u' ELSE '' END AS build,
              max(c.p * c.x - 1) AS best, sum(c.p * c.x - 1) AS ev_sum, count(*) AS n,
              NOT EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s.got) = 'array' THEN s.got ELSE '[]'::jsonb END) g
                           WHERE jsonb_typeof(g->'hit') IS DISTINCT FROM 'boolean') AS whole
            FROM scans c JOIN slips s ON s.id = c.slip
            WHERE s.lg = $2 AND c.at > now() - make_interval(days => $1) AND c.x IS NOT NULL AND c.p IS NOT NULL
            GROUP BY c.book, s.id, s.res, build) t
      GROUP BY book, build ORDER BY book, slips DESC`, [days, String(lg || 'nba')]);
    return r.rows;
  } catch (e) { say('build stats not read', e); return null; }
}
// Every slip the box scores settled won or lost in the last `days` days, at its last reading before the start: what
// calibration.js sets our chances against (GET /api/calibration; Max, 12-18). lg: one sport, or 'all'. Reads only.
// A leg is cut to its stat, line, side and words; a void, a push and a slip ESPN can't give are left out.
// A slip's newest reading is one row (last: true). Each other book that priced it is a row more, at that book's last
// reading with a price (last: false): only the EV tables read those (12-22: one book's reading alone was given, so a
// slip counted on the book priced last and on no other). The newest book's own is given too where its newest had no price.
// firsts (12-26), on the slip's newest row: each book's first reading of it at +3% EV or better before the start
// ([{ book, p, x, at }], null for none), the price a play could be bet at when it showed.
async function calibRows(days, lg) {
  if (!(await init())) return null;
  days = Math.max(1, Math.min(60, Math.round(Number(days) || 14)));
  lg = String(lg || 'all');
  try {
    const r = await pool.query(`SELECT s.lg, s.day, s.player, s.team, s.row->>'game' AS game, s.res, s.got,
        COALESCE(NULLIF(s.row->>'build', ''), NULLIF(s.kind, ''), '?') || CASE WHEN s.row->>'under' = 'true' THEN ':u' ELSE '' END AS build,
        (SELECT jsonb_agg(jsonb_build_object('s', l->>'stat', 'l', l->'line', 'd', l->>'side', 't', l->>'text') ORDER BY o)
           FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s.legs) = 'array' THEN s.legs ELSE '[]'::jsonb END) WITH ORDINALITY AS e(l, o)) AS legs,
        c.p, c.r, c.x, c.book, extract(epoch FROM c.at) * 1000 AS at, c.legs_p, c.pv,
        (SELECT json_agg(json_build_object('p', b.p, 'r', b.r, 'x', b.x, 'book', b.book, 'at', extract(epoch FROM b.at) * 1000))
           FROM (SELECT DISTINCT ON (book) p, r, x, book, at FROM scans WHERE slip = s.id AND at < s.starts AND p IS NOT NULL AND x > 1 ORDER BY book, at DESC) b
          WHERE b.book <> c.book OR c.x IS NULL OR c.x <= 1) AS more,
        (SELECT json_agg(json_build_object('book', f.book, 'p', f.p, 'x', f.x, 'at', extract(epoch FROM f.at) * 1000))
           FROM (SELECT DISTINCT ON (book) book, p, x, at FROM scans WHERE slip = s.id AND at < s.starts AND x > 1 AND p::float8 * x - 1 >= $3 ORDER BY book, at) f) AS firsts
      FROM slips s JOIN LATERAL (SELECT p, r, x, book, at, legs_p, pv FROM scans WHERE slip = s.id AND at < s.starts AND p IS NOT NULL ORDER BY at DESC LIMIT 1) c ON true
      WHERE s.res IN ('won', 'lost') AND s.starts > now() - make_interval(days => $1) AND ($2 = 'all' OR s.lg = $2)`, [days, lg, require('./calibration').PLAY_EV - 1e-7]);   // (p and x are kept as reals: a hair under)
    const out = [];
    for (const o of r.rows) {
      const more = o.more || [];
      o.more = null;   // (not deleted: that makes each row a slow object, twice the memory over 225,000)
      out.push(Object.assign(o, { at: Number(o.at), legs: o.legs || [], got: Array.isArray(o.got) ? o.got : [], last: true }));
      for (const b of more) out.push(Object.assign({}, o, b, { at: Number(b.at), legs_p: null, firsts: null, last: false }));   // (the legs shared, not copied)
    }
    return out;
  } catch (e) { say('calibration not read', e); return null; }
}
// Every NHL teammates pair the boards priced with tonight's lines read (the row's nhl_line and its note), games already
// started, over the last `days` days: the pairs nhlLineStudy.js sets beside the shift charts (12-18). Reads only.
async function nhlLineRows(days) {
  if (!(await init())) return null;
  days = Math.max(1, Math.min(60, Math.round(Number(days) || 30)));
  try {
    const r = await pool.query(`SELECT DISTINCT ON (s.day, s.player) s.day, s.player, s.team, s.row->>'nhl_line' AS line, s.row->>'tonight' AS tonight
      FROM slips s WHERE s.lg = 'nhl' AND s.row->>'nhl_line' IS NOT NULL AND s.starts < now() AND s.starts > now() - make_interval(days => $1)
      ORDER BY s.day, s.player, s.first_seen`, [days]);
    return r.rows;
  } catch (e) { say('NHL lines not read', e); return null; }
}
async function stats() {
  if (!(await init())) return { on: false };
  const q = async s => (await pool.query(s)).rows[0];
  const [b, s, c, pa] = await Promise.all([
    q(`SELECT count(*)::int AS n, count(res)::int AS settled, min(at) AS first, max(at) AS last,
              COALESCE((SELECT jsonb_object_agg(acct, n) FROM (SELECT acct, count(*)::int AS n FROM bets GROUP BY acct) a), '{}'::jsonb) AS by_acct FROM bets`),
    q(`SELECT count(*)::int AS n, count(*) FILTER (WHERE res = 'won')::int AS won, count(*) FILTER (WHERE res = 'lost')::int AS lost FROM slips`),
    q(`SELECT count(*)::int AS n, min(at) AS first, max(at) AS last FROM scans`),
    q(`SELECT (SELECT count(*)::int FROM paper_tickets) AS tickets, (SELECT count(*)::int FROM paper_marks) AS marks, (SELECT count(*)::int FROM paper_passes) AS passes`)]);
  return { on: true, bets: b, slips: s, scans: c, paper: pa, waiting: QUEUE.length };
}
// The game-line build's slips by shape and how far the legs sit from even money (Max, 12-15: "Some of the game line
// ones are really good. How can we cut down on those but still keep good ones"): per book and shape, the slips and how
// many showed +3% and +8% at any reading, split by the leg furthest from 50% (under 5 points, 5 to 9, 9 or more). Reads
// only; written to the log beside buildStats (server.js nvBuildStatsLog).
async function shapeStats(days, lg) {
  if (!(await init())) return null;
  days = Math.max(1, Math.min(30, Math.round(Number(days) || 7)));
  try {
    const r = await pool.query(`SELECT book, shape, far, count(*)::int AS slips, count(*) FILTER (WHERE best >= 0.03)::int AS at3,
        count(*) FILTER (WHERE best >= 0.08)::int AS at8, round((max(best) * 100)::numeric, 1)::float AS best_ev
      FROM (SELECT c.book, s.id, COALESCE(NULLIF(s.row->>'shape', ''), '?') AS shape,
              CASE WHEN m.far < 0.05 THEN 'a' WHEN m.far < 0.09 THEN 'b' ELSE 'c' END AS far, max(c.p * c.x - 1) AS best
            FROM scans c JOIN slips s ON s.id = c.slip
            CROSS JOIN LATERAL (SELECT max(abs((l->>'p')::float - 0.5)) AS far FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s.legs) = 'array' THEN s.legs ELSE '[]'::jsonb END) l
                                 WHERE jsonb_typeof(l) = 'object' AND l->>'p' ~ '^[0-9.eE+-]+$') m
            WHERE s.lg = $2 AND c.at > now() - make_interval(days => $1) AND c.x IS NOT NULL AND c.p IS NOT NULL
              AND COALESCE(NULLIF(s.row->>'build', ''), NULLIF(s.kind, ''), '?') = 'game'
            GROUP BY c.book, s.id, shape, far) t
      GROUP BY book, shape, far ORDER BY book, shape, far`, [days, String(lg || 'nba')]);
    return r.rows;
  } catch (e) { say('shapes not read', e); return null; }
}
module.exports = { on, init, pricing, pricingVersions, inOrder, legsText, legWords, scan, flush, quotes, quotesPrune, depthStudy, flushDepthStudy, depthStudyRows, sideStudyRows, depthAt, depthStudyPrune, bookStudy, flushBookStudy, bookStudyPrune, bookStudyStats, paperTicket, paperMark, paperPass, flushPaper, loadPaper, paperHistory, betsHistory, slipsHistory, buildStats, shapeStats, calibRows, nhlLineRows, ungraded, reopenPushes, grade, readings, readingsOf, slipsOn, syncBets, loadBets, dropBets, dropAcct, stats, end: () => (pool ? pool.end() : Promise.resolve()) };
