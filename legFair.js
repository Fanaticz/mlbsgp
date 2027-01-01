// One fair value a leg (Max, 12-5: "We should be pretty tight on how we are calcing FV of individual legs. Is very
// important"). Each board priced its own slips on its own pass, so a leg two slips share could read two fair values
// on one Compare card: Isaiah Likely's U4.5 receptions at -107 on the Kalshi slip, priced 15 minutes ago, and +144
// on the Novig slip, priced 10 minutes ago, after the books had moved to Over 4.5 -160. The Kalshi slip showed
// +21.5% and a $798 Bet button; at the leg's new price it was about +2%.
//
// So: every leg a board has priced is kept here by sport, player, stat, line and side, the newest read winning
// (build). A slip whose leg is older than the newest read of it is priced again at that read (reprice), its joint
// moved as the scanner's own refresh moves it (scan.refair: two legs at the r that gave the slip's joint, three or
// more by the legs' move, never above the least likely leg). It is simply shown at the new fair value and EV, with
// nothing held (Max, 12-5: "I don't like the yellow leg moved. Why can't we just update it if the FV changes?").
//
// What is kept: a player's own prop on a line (points, rebounds, ... receptions, yards), and a game line (spread,
// total, team total, moneyline; NBA, NFL, CBB, CFB) by Novig's outcome id, from a board that isn't a wide-book one.
// Not a leg read off another line (L.from: scan_kalshi.shift_leg), nor one held at an old price (src "held"), nor
// a teammate's leg named by last name alone. Those are priced as they were.
'use strict';

const MOVE = 0.0005;       // under this a leg is the same price (rounding)
const KELLY = 0.25;        // the rows' own quarter Kelly (scan.finish, scan_kalshi.finish)
const STATS = new Set(['pts', 'reb', 'ast', 'tpm', 'pra', 'pr', 'pa', 'ra', 'stl', 'blk', 'stk',
  'yds', 'rec', 'td', 'pyds', 'ryds', 'car', 'att', 'cmp', 'ptd', 'int', 'rry', 'long', 'g', 'sog',
  'dd']);   // dd: a double-double, Kalshi's and ProphetX's (12-12: "It should cover ALL FVs"); leg_refresh reads Kalshi's feed index for it

// What a memo keeps: the newest `max` answers, the oldest dropped first (a Map keeps the order they went in).
function memo(max) {
  const m = new Map();
  return { get: k => m.get(k), has: k => m.has(k), size: () => m.size,
           set(k, v) { if (m.size >= max) { let n = max >> 3; for (const o of m.keys()) { m.delete(o); if (--n <= 0) break; } } m.set(k, v); return v; } };
}
const norm0 = name => String(name || '').normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase().replace(/['.]/g, '')
  .replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w && !/^(jr|sr|ii|iii|iv|v)$/.test(w)).join(' ');
// (kept by name: every read of a board asks for each leg's key, and a name's answer never changes)
const NORM_MEMO = memo(20000);
const norm = name => { if (typeof name !== 'string') return norm0(name); const v = NORM_MEMO.get(name); return v !== undefined ? v : NORM_MEMO.set(name, norm0(name)); };
const last = name => { const w = norm(name).split(' '); return w[w.length - 1] || ''; };
const side = L => L.side || (L.yes === false || L.sell ? 'under' : 'over');

// The player a leg is on, or null where that can't be told for sure.
function legPlayer(L, row, i) {
  if (typeof L.pl === 'string' && L.pl) return L.pl;
  const names = String(row.player || '').split(' + ').map(s => s.trim()).filter(Boolean);
  // ("St. Brown 71+ REC YDS": "St." alone was read as the last name, so Amon-Ra St. Brown's leg had no key and was never
  // priced again on a teammates slip, 12-22)
  const m = String(L.text || '').match(/^((?:St\. )?[A-Z][A-Za-z.'-]+)\s/);
  if (m && !/^(over|under|anytime|no|yes|u\d.*|o\d.*)$/i.test(m[1])) {
    // "Snuggerud 1+ G", "McCarthy 2+ passing TDs": one of the slip's own players by last name, else a teammate
    // Two of the slip's players with that last name (Jack Hughes + Luke Hughes, 12-9: Luke's "Hughes 1+ PTS" was read
    // as Jack's and priced at Jack's −292): the leg's own place in the slip says which, where each leg has a player;
    // else it can't be told.
    const hits = names.filter(n => last(n) === last(m[1]));
    if (hits.length > 1) return names.length === (row.legs || []).length && hits.includes(names[i]) ? names[i] : null;
    return hits[0] || null;
  }
  if (typeof L.who === 'string' && L.who && names.some(n => norm(n) === norm(L.who))) return L.who;
  if (names.length === 1) return names[0];
  if (names.length === (row.legs || []).length) return names[i];
  // Two players on four legs (a Usage swap), no name in a leg's own words: the slip's label has it, a piece a leg in the
  // legs' order ("Murray under 6 assists · Murray 25+ points · ..."). Until 12-24 these legs had no key, so no refresh
  // ever moved the slip's fair, and no sportsbook price was found for them (Max: "Why no other books").
  if (row.build === 'swap') {
    const said = String(row.label || '').split(' · ');
    if (said.length === (row.legs || []).length) return legPlayer({ text: said[i] }, { player: row.player }, 0);
  }
  return null;
}

// Novig's outcome id for a game-line leg (a spread, total, team total or moneyline: one side of one line): the
// Kalshi, Polymarket and ProphetX boards carry it as L.nv, the Novig boards' legs are Novig's outcomes (L.id).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const outcome = L => (typeof L.nv === 'string' && UUID.test(L.nv) ? L.nv : typeof L.id === 'string' && UUID.test(L.id) ? L.id : '');

// A leg's key ('' where it isn't kept), and the side it is kept under. A player's prop: sport|player|stat|line|day, its
// side over or under. A game line, every sport (Max, 12-5: "And cbb. And cfb. Stop saying just one sport"):
// sport|o|Novig's outcome id, which is one side of one line, kept as side "x".
// A game line Novig doesn't list (the NFL's quarters, first touchdown team and first-half team total; the NBA's first
// quarter; a Kalshi or Polymarket line on no Novig outcome) is keyed by the exchange's own market and side instead:
// sport|o|k:<Kalshi ticker>:y|n, else sport|o|p:<Polymarket slug>:y|n, Kalshi's first so a leg on both boards is one key
// (Max, 12-12: "I though the FV always updates based on websocket", "It should cover ALL FVs": TEN wins 1Q sat at the
// pass's read). NBA, NFL and NHL only: a college leg's refresh reads only the books its pass attached (L.ex), and a
// rung priced along the curve has L.from, so it is never keyed.
const EX_SPORTS = new Set(['nba', 'nfl', 'nhl']);
const EX_KINDS = /^(cover|tot|over|tt|ml|win|ftd|h[12][a-z]*|q[1-4][a-z]*)$/;
const exYN = y => (y === false ? 'n' : 'y');
function exMarket(L) {
  const id = typeof L.id === 'string' ? L.id : '', ex = L.ex && typeof L.ex === 'object' ? L.ex : {};
  if (/^KX[A-Z0-9]/.test(id)) return `k:${id}:${exYN(L.yes)}`;
  if (ex.kalshi && typeof ex.kalshi.id === 'string' && ex.kalshi.id) return `k:${ex.kalshi.id}:${exYN(ex.kalshi.yes)}`;
  if (id && typeof L.sell === 'boolean' && !UUID.test(id)) return `p:${id}:${L.sell ? 'n' : 'y'}`;
  if (ex.polymarket && typeof ex.polymarket.id === 'string' && ex.polymarket.id) return `p:${ex.polymarket.id}:${exYN(ex.polymarket.yes)}`;
  if (ex.prophetx && typeof ex.prophetx.id === 'string' && ex.prophetx.id) return `x:${ex.prophetx.id}:${exYN(ex.prophetx.yes)}`;   // (a line only ProphetX's live feed prices: 12-24)
  return '';
}
// A prop's key ends with its game's day (ET; no game starts between midnight and 5 AM): sport|player|stat|line|2026-12-24.
// Without it a player's same line in two games on the boards at once (tomorrow's NBA props beside tonight's, next
// week's NFL beside this week's) was one key, so one game's read priced the other's leg (found 12-22: 16 NBA keys on two
// games at that moment). A game line's key is its own market already. A row with no start: no day, as before.
// (kept by start: every leg of every slip asks, on every read of a board, and a slate has a few dozen starts)
const DAY_MEMO = memo(5000);
function gameDay(starts) {
  const st = Number(starts) || 0;
  if (!(st > 0)) return '';
  const v = DAY_MEMO.get(st);
  return v !== undefined ? v : DAY_MEMO.set(st, new Date(st - 5 * 3600000).toISOString().slice(0, 10));
}
function legKey(sport, L, row, i) {
  const st = String(L.stat || ''), ln = Number(L.line);
  if (!sport || L.line == null || !Number.isFinite(ln)) return '';
  if (!STATS.has(st)) {
    const o = outcome(L);
    if (o) return `${sport}|o|${o}`;
    // (L.xonly: a college line with no Novig book, priced off the exchanges' own, 12-14: scan.college_own_legs)
    const m = (EX_SPORTS.has(sport) || L.xonly === true) && EX_KINDS.test(st) ? exMarket(L) : '';
    return m ? `${sport}|o|${m}` : '';
  }
  const who = legPlayer(L, row, i);
  if (!who) return '';
  const day = gameDay(row && row.starts);
  return `${sport}|${norm(who)}|${st}|${ln}` + (day ? '|' + day : '');
}
const keySide = (k, L) => (k.includes('|o|') ? 'x' : side(L));

// When a leg was read (seconds): its own read time (read_at: a Kalshi, Polymarket or ProphetX pass's leg since 12-22,
// any leg read again), else when its row's fair values were (fv_at: a Novig pass reads its legs at its start, or again
// on a slip above fair), else the row's "at". "at" is when the book's price was asked, up to a pass's length after the
// legs were read: taken as the legs' own time it kept a pass's 20-minute-old read over the refresh's of a minute ago,
// and alerts went out on it (found 12-22: +3.4% sent, -5.6% on the page a minute later).
function legAt(L, row) {
  const own = Number(L && L.read_at) || 0;
  if (own > 0) return own;
  const at = Number(row && row.at) || 0, fv = Number(row && row.fv_at) || 0;
  return fv > 0 && fv < at ? fv : at;
}
// When an index entry was read (seconds): a kept leg of the refresh has its own time (read), older than the run's `at`.
const readOf = e => (e.read != null ? Number(e.read) || 0 : e.at);

// Every leg's newest read: Map(key -> { over?, under? }), each { p, at, board }. items: [{ league, sport, row, wide }].
function build(items) {
  const idx = new Map();
  const put = (k, sd, p, at, board) => {
    if (!(p > 0 && p < 1) || !(at > 0)) return;
    const e = idx.get(k) || {};
    if (!e[sd] || at > e[sd].at) e[sd] = { p, at, board };
    idx.set(k, e);
  };
  for (const { league, sport, row, wide } of items) {
    if (wide || !row || !Array.isArray(row.legs)) continue;
    row.legs.forEach((L, i) => {
      if (!L || L.from != null || L.src === 'held') return;
      const k = legKey(sport, L, row, i);
      if (!k) return;
      const sd = keySide(k, L), at = legAt(L, row);
      put(k, sd, Number(L.p), at, league);
      // a Kalshi Yes leg carries its No's own fair value (scan_kalshi.pick_leg: L.no), read off the same books
      if (sd === 'over' && L.no != null) put(k, 'under', Number(L.no), at, league);
    });
  }
  return idx;
}

// Every leg priced again each minute (leg_refresh.py; Max, 12-5: "What if we just updated every FV every 1 minute?").
// What it is told to price (leg_watch.json): the distinct legs of the same rows build() reads, by the same key, each
// with what is needed to read it again. A prop: sport, player, stat, line, the sides seen. A game line: Novig's
// outcome id, and the Kalshi ticker / Polymarket slug and Yes or No side a Kalshi or Polymarket board has it on.
// starts: the soonest game a row with the leg starts (ms), so a leg is not priced once its game is on.
// items: [{ league, sport, row, wide, book }], book 'novig' | 'kalshi' | 'polymarket' | 'prophetx' (the board's).
function watch(items) {
  const out = {};
  for (const { sport, row, wide, book } of items) {
    if (wide || !row || !Array.isArray(row.legs)) continue;
    row.legs.forEach((L, i) => {
      if (!L || L.from != null || L.src === 'held') return;
      const k = legKey(sport, L, row, i);
      if (!k) return;
      const sd = keySide(k, L);
      let e = out[k];
      if (!e) {
        e = out[k] = { sport, stat: String(L.stat || ''), line: Number(L.line), sides: [] };
        if (sd === 'x') e.nv = outcome(L);
        else e.player = legPlayer(L, row, i);
      }
      if (!e.sides.includes(sd)) e.sides.push(sd);
      if (sd === 'over' && L.no != null && !e.sides.includes('under')) e.sides.push('under');   // (its No is kept too: build)
      const st = Number(row.starts) || 0;
      if (st > 0 && (!e.starts || st < e.starts)) e.starts = st;
      // the exchange's own market for a game line: Kalshi's ticker (L.yes false: the No), Polymarket's slug (L.sell: the No)
      if (sd === 'x' && (book === 'kalshi' || book === 'polymarket') && typeof L.id === 'string' && L.id && !UUID.test(L.id) && !e[book])
        e[book] = { id: L.id, yes: book === 'kalshi' ? L.yes !== false : !L.sell };
      // the other exchanges' markets the leg was priced off on the pass, off their feeds (L.ex: builds.ex_side,
      // scan.ex_leg), so the refresh reads the same books whichever board the leg is on (12-9)
      if (sd === 'x' && L.ex && typeof L.ex === 'object')
        for (const b of ['kalshi', 'polymarket', 'prophetx']) {   // (ProphetX's since 12-24; a ProphetX board's leg has its own here too)
          const x = L.ex[b];
          if (!x || typeof x.id !== 'string' || !x.id) continue;
          if (!e[b]) e[b] = { id: x.id, yes: x.yes !== false };
          if (!e.ex) e.ex = {};
          if (!e.ex[b]) e.ex[b] = { id: x.id, yes: x.yes !== false };   // (a college leg's refresh reads only these)
        }
    });
  }
  return out;
}

// leg_refresh.py's answers (leg_fv.json's legs: { key: { over?, under?, x? } }) put in the index as reads at `at`
// (seconds), board "live". The newest read still wins: a board that read a leg after the refresh did keeps its own.
// readAt (leg_fv.json's "read": { key: seconds }): when each leg was last read off a tight book. A fast run keeps a
// leg the feeds don't hold at its last read (leg_refresh.py --live-only), so that can be older than the run's `at`.
// Kept on the entry as `read` (never after `at`); a leg without one was read at `at`. Which read is the newest goes by
// it (12-22; it went by the run's `at`, so a leg kept from an hour ago beat a pass that had just read it).
function addReads(idx, reads, at, board = 'live', readAt = null) {
  if (!idx || !reads || !(at > 0)) return idx;
  for (const [k, v] of Object.entries(reads)) {
    if (!v || typeof v !== 'object') continue;
    // (a key in readAt with no good time: 0, never stamped; a key not in it, or no readAt: read at `at`)
    const rt = readAt && typeof readAt === 'object' && k in readAt ? Math.min(Number(readAt[k]) || 0, at) : at;
    for (const sd of ['over', 'under', 'x']) {
      const p = Number(v[sd]);
      if (!(p > 0 && p < 1)) continue;
      const e = idx.get(k) || {};
      if (!e[sd] || rt > readOf(e[sd])) e[sd] = { p, at, board, read: rt };
      idx.set(k, e);
    }
  }
  return idx;
}

// ---- the joint, as sgp.py has it (a Gaussian copula; Plackett's identity, Simpson in rho)
function ncdf(x) {   // Abramowitz-Stegun 7.1.26 erfc, to about 1e-7
  const z = Math.abs(x) / Math.SQRT2, t = 1 / (1 + 0.3275911 * z);
  const y = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-z * z);
  return x >= 0 ? 1 - y / 2 : y / 2;
}
function nppf(p) {
  let lo = -10, hi = 10;
  for (let n = 0; n < 100; n++) {
    const mid = (lo + hi) / 2, end = mid === lo || mid === hi;
    if (ncdf(mid) < p) lo = mid; else hi = mid;
    if (end) break;   // lo and hi are next to each other: the steps left would change neither (about 57 of the 100 are needed)
  }
  return (lo + hi) / 2;
}
// joint() with the two legs' normal points given (x = nppf(a), y = nppf(b)): the same sum, for a caller that asks it
// many times at the same legs (moveJoint's search for r)
function joint(r, a, b) { return jointAt(r, a, b, nppf(a), nppf(b)); }
function jointAt(r, a, b, x, y) {
  const n = 200, h = r / n;
  let tot = 0;
  for (let i = 0; i <= n; i++) {
    const rho = i * h, q = 1 - rho * rho;
    const f = Math.exp(-(x * x - 2 * rho * x * y + y * y) / (2 * q)) / (2 * Math.PI * Math.sqrt(q));
    tot += f * (i === 0 || i === n ? 1 : i % 2 ? 4 : 2);
  }
  return Math.min(Math.max(a * b + tot * h / 3, 0, a + b - 1), a, b);
}
const american = p => (p >= 0.5 ? Math.round(-100 * p / (1 - p)) : Math.round(100 * (1 - p) / p));
const prob = o => (o > 0 ? 100 / (o + 100) : -o / (-o + 100));

// Three legs (price.tri_joint): P(all three hit) under a Gaussian copula, the first leg integrated out (Simpson) and
// joint() for the other two at each value.
function triJoint(ps, rab, rac, rbc, steps) {
  const a = nppf(1 - ps[0]), b = nppf(1 - ps[1]), c = nppf(1 - ps[2]);
  const sy = Math.sqrt(1 - rab * rab), sz = Math.sqrt(1 - rac * rac), rc = (rbc - rab * rac) / (sy * sz);
  const n = steps || 200, hi = Math.max(a, 0) + 9, step = (hi - a) / n;
  let tot = 0;
  for (let i = 0; i <= n; i++) {
    const x = a + i * step, h = (b - rab * x) / sy, k = (c - rac * x) / sz;
    const up = joint(rc, ncdf(-h), ncdf(-k));
    tot += Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI) * up * (i === 0 || i === n ? 1 : i % 2 ? 4 : 2);
  }
  return tot * step / 3;
}
// scan.tri_safe: three pair r's shrunk together until they are a possible set; never above the tightest pair's joint.
// Kept by legs and r's (a page asks for the same rows every few seconds; the legs move once a minute at most).
// The newest 60,000 are kept (5,000 until 12-13, and all dropped when full: an NFL Sunday has over 3,000 three-leg
// slips on the boards, each asked at its old legs and its new, so the memo emptied itself every read).
const TRI_MEMO = memo(60000);
// WANT: while triWanted runs, a joint not kept yet is noted there (its key, legs and r's) and not worked out.
let WANT = null;
function triSafe(ps, rs) {
  const key = ps.join(',') + '|' + rs.join(',');
  if (TRI_MEMO.has(key)) return TRI_MEMO.get(key);
  if (WANT) { WANT.set(key, [key, ps.map(Number), rs.map(Number)]); return 0; }
  let [rab, rac, rbc] = rs.map(Number);
  while (1 + 2 * rab * rac * rbc - rab * rab - rac * rac - rbc * rbc < 0.02) { rab *= 0.97; rac *= 0.97; rbc *= 0.97; }
  const j = Math.min(triJoint(ps, rab, rac, rbc), joint(rab, ps[0], ps[1]), joint(rac, ps[0], ps[2]), joint(rbc, ps[1], ps[2]));
  TRI_MEMO.set(key, j);
  return j;
}

// The three-leg joints these rows need at the index's reads that are not kept yet: [[key, legs, r's]]. A three-way
// joint is about a millisecond of sums, and thousands are new after each refresh of the legs; the server has them
// worked out on another thread (legFairWorker.js: triSafe there, the answers put back with triPut) so a read of a board
// does not hold everything else while it does them. Nothing here changes a number: a joint not put back in time is
// worked out by triSafe as before.
function triWanted(items, idx) {
  const want = new Map();
  WANT = want;
  // (only a three-leg slip with its pair r's, or a double-double's, asks for one: moveJoint)
  try { for (const it of items) { if (!it.row || !Array.isArray(it.row.legs) || it.row.legs.length !== 3 || !(Array.isArray(it.row.rs) || it.row.kind === 'dd')) continue; try { reprice(it.sport, it.row, idx); } catch (_) { /* a row reprice can't read */ } } }
  finally { WANT = null; }
  return [...want.values()];
}
const triPut = (key, j) => { if (typeof key === 'string' && Number.isFinite(j)) TRI_MEMO.set(key, j); };

// A forced slip's leg the pass priced it without (book_util.IMPLIED, implied_leg): [the implied stat, the stat that
// decides it]. Keep the two tables the same.
const IMPLIED = [["pts", "tpm"], ["rec", "yds"], ["att", "cmp"]];
function impliedLeg(legs) {
  // a leg marked implied is that leg whatever its stat: a game Over two team totals already win (scan.forced_total_slips)
  const marked = (legs || []).findIndex(L => L && L.implied);
  if (marked >= 0) return marked;
  const stats = (legs || []).map(L => L && L.stat);
  for (const [implied, by] of IMPLIED) if (stats.includes(implied) && stats.includes(by)) return stats.indexOf(implied);
  return -1;
}

// Two legs moved: the r that gives the slip's joint j at its old legs (30 halvings), then the joint at that r and the
// new legs. Both are kept (Max, 12-13, a full NFL slate: "Very slow this morning"): every read of a board asked this
// for every slip whose legs had moved, 31 joints each, and with 5,250 slips on the Kalshi NFL tab one read held the
// server for 2 to 4 seconds, every page waiting behind it. r depends only on the slip's own stored numbers, so it is
// worked out once a slip; the joint at the new legs once for each new pair of leg values (the legs move once a
// refresh, the pages ask every 4 seconds). The numbers are the same to the last digit: the same sums, kept.
const NPPF_MEMO = memo(100000), R_MEMO = memo(100000), MOVE_MEMO = memo(150000);
const nppfKept = p => { const v = NPPF_MEMO.get(p); return v !== undefined ? v : NPPF_MEMO.set(p, nppf(p)); };
function impliedR(oa, ob, j) {
  const k = oa + ',' + ob + ',' + j, v = R_MEMO.get(k);
  if (v !== undefined) return v;
  const x = nppfKept(oa), y = nppfKept(ob);
  let a = -0.99, b = 0.99;
  for (let n = 0; n < 30; n++) { const mid = (a + b) / 2; if (jointAt(mid, oa, ob, x, y) < j) a = mid; else b = mid; }
  return R_MEMO.set(k, (a + b) / 2);
}
function movedPair(oa, ob, j, na, nb) {
  const k = oa + ',' + ob + ',' + j + ',' + na + ',' + nb, v = MOVE_MEMO.get(k);
  if (v !== undefined) return v;
  return MOVE_MEMO.set(k, jointAt(impliedR(oa, ob, j), na, nb, nppfKept(na), nppfKept(nb)));
}

// A double-double beside two of his other legs. Its joint is built off his 10+ points, rebounds and assists
// (price.dd_three), which the row does not carry whole, so the slip is moved as a three-way copula: his other two legs
// at the r the row has for them, and one r of the double-double with each, the one that gives the joint the pass worked
// out at the legs it had. Scaled by the legs' move, as it was until 12-22, legs that all shortened 2 cents left the slip
// about 6% too likely (too long where they drifted), worst right after a move; this way it is within 1%.
// scripts/leg_fair_check.js holds it to price.dd_three's own answers.
const DD_R_MEMO = memo(20000);
function ddThree(row, old, now) {
  const d = row.legs.findIndex(L => L && L.stat === 'dd'), rxy = Number(Array.isArray(row.rs) ? row.rs[0] : row.r), j = Number(row.j);
  if (d < 0 || !Number.isFinite(rxy) || Math.abs(rxy) >= 1) return null;
  const ord = [0, 1, 2].filter(i => i !== d).concat(d), o = ord.map(i => old[i]), w = ord.map(i => now[i]);
  const k = o.join(',') + '|' + rxy + '|' + j;
  let r = DD_R_MEMO.get(k);
  if (r === undefined) {
    let a = -0.6, b = 0.98;
    for (let n = 0; n < 14; n++) {
      const mid = (a + b) / 2, s = 2 * mid * mid * rxy;
      // (r's that can't all hold together are past what the slip's joint asks: 40 steps are enough to place r)
      if (1 + s - 2 * mid * mid - rxy * rxy < 0.02) { if (mid > 0) b = mid; else a = mid; continue; }
      if (triJoint(o, rxy, mid, mid, 40) < j) a = mid; else b = mid;
    }
    r = DD_R_MEMO.set(k, (a + b) / 2);
  }
  const was = triSafe(o, [rxy, r, r]), at = triSafe(w, [rxy, r, r]);
  return was > 0 && at > 0 ? at * j / was : null;
}

// The slip's joint at the new leg chances, moved as scan.refair moves a refreshed row's.
function moveJoint(row, old, now) {
  const j = Number(row.j), lo = Math.min(...now);
  if (!(j > 0 && j < 1)) return null;
  if (now.length === 2 && row.forced) return lo;
  if (now.length === 3 && row.forced) {
    // A forced three-leg slip is the other two legs' joint: the implied leg (points beside threes, 1+ receptions
    // beside his yards, attempts beside completions) does not count, as book_util.forced_again prices it on every
    // book's refresh. Moved with its legs, a points leg that went 0.80 to 0.88 lifted a slip from +6.5% to +17% EV
    // though nothing it is priced on had moved (found 12-9), and the Bet's stake was sized on that.
    const drop = impliedLeg(row.legs), rest = [0, 1, 2].filter(n => n !== drop);
    if (drop >= 0 && rest.length === 2) {
      const at = movedPair(old[rest[0]], old[rest[1]], j, now[rest[0]], now[rest[1]]);
      return row.legs[drop].stat === 'pts' || row.legs[drop].implied ? at : Math.min(at, lo);
    }
  }
  if (now.length === 2) return movedPair(old[0], old[1], j, now[0], now[1]);
  // Three legs with their pair r's (rs): the same three-way joint at the new legs, times whatever cut the row carried
  // over it (its joint over the three-way joint at its old legs: tri_fix, a stackline's 0.95). Max, 12-6, on Isaiah
  // Likely 5+ rec, 50+ yds, TD at +362 on Compare: "Can we check FV. Looks high". Scaling the joint by the legs' move
  // kept the old lift: the TD leg shortened and the slip kept the lift it had at the longer price, +362 where its
  // r's give +449. A double-double slip (kind dd) is ddThree's.
  if (now.length === 3 && !row.forced && row.kind === 'dd') {
    try { const at = ddThree(row, old, now); if (at > 0) return Math.min(at, lo); } catch (_) { /* moved with its legs, below */ }
  }
  if (now.length === 3 && !row.forced && row.kind !== 'dd' && Array.isArray(row.rs) && row.rs.length === 3 &&
      row.rs.every(r => Number.isFinite(Number(r)) && Math.abs(r) < 1)) {
    try {
      const was = triSafe(old, row.rs), at = triSafe(now, row.rs);
      if (was > 0 && at > 0) return Math.min(at * j / was, lo);
    } catch (_) { /* moved with its legs, below */ }
  }
  // otherwise: the joint moved with its legs (scan.refair's own rule for a shape it can't rebuild)
  return Math.min(j * now.reduce((x, y) => x * y, 1) / old.reduce((x, y) => x * y, 1), lo);
}

// The row priced at its legs' newest reads: { row, moved } (row as it was where nothing newer is kept). moved: the
// legs that changed, [{ i, was, now, board, at }]. The row given is never changed.
// opt.stamp (the Bet: server.js nvBetRow): a leg the live refresh read off a tight book after the leg's own read
// also gets that read's time as its read_at (seconds), whether its value moved or the read found it where it was.
// The Bet's Python holds a leg no book is tight on at that moment only within HELD_S of its read_at (else the row's
// "at"), and the row's "at" is the pass's: a leg the feeds read a minute ago was refused as read 25 minutes ago
// (Max, 12-8: "I thought FV was updated all the time with the websockets"). Only the live refresh's reads stamp
// (board "live": leg_refresh.py writes a leg only off a tight book); another board's row's time is that row's, not
// always a book read. A leg read off another line (L.from) is never stamped. Without opt.stamp nothing changes: a
// row with nothing moved comes back as the same object, as the pages are served.
function reprice(sport, row, idx, opt) {
  if (!row || !Array.isArray(row.legs) || row.legs.length < 2 || !idx || !idx.size) return { row, moved: [] };
  const moved = [], reads = [], stamp = !!(opt && opt.stamp);
  const now = row.legs.map((L, i) => {
    const p = Number(L.p), k = L.from == null ? legKey(sport, L, row, i) : '';
    const e = k && (idx.get(k) || {})[keySide(k, L)];
    if (!e) return p;
    const was = legAt(L, row), r = readOf(e);
    if (stamp && e.board === 'live' && r > was + 1) reads[i] = r;
    if (!(r > was + 1) || !(Math.abs(e.p - p) > MOVE)) return p;
    moved.push({ i, was: p, now: e.p, board: e.board, at: r });
    return e.p;
  });
  // where the row can't be moved, only the legs whose value stands are stamped (a moved leg keeps its old p here)
  const plain = () => {
    const mi = new Set(moved.map(m => m.i));
    if (!reads.some((r, i) => r && !mi.has(i))) return { row, moved: [] };
    return { row: Object.assign({}, row, { legs: row.legs.map((L, i) => (reads[i] && !mi.has(i) ? Object.assign({}, L, { read_at: reads[i] }) : L)) }), moved: [] };
  };
  if (!moved.length || !now.every(p => p > 0 && p < 1)) return plain();
  const j = moveJoint(row, row.legs.map(L => Number(L.p)), now);
  if (!(j > 1e-6 && j < 1 - 1e-6)) return plain();
  // EV and stake at the price the row was asked, as scan.finish works them out (the fair value as shown)
  const fair = american(j), p = prob(fair), out = Object.assign({}, row);
  out.legs = row.legs.map((L, i) => {
    const M = now[i] === Number(L.p) ? L : Object.assign({}, L, { p: now[i], fair: american(now[i]) });
    return reads[i] ? Object.assign(M === L ? Object.assign({}, L) : M, { read_at: reads[i] }) : M;
  });
  Object.assign(out, { j, fair, fair_x: 1 / p });
  const unit = row.qk > 0 && row.wager > 0 ? row.wager / row.qk : 2.5;
  const at = x => { const b = x - 1; return b > 0 ? { ev: p * x - 1, qk: Math.max(0, (p * b - (1 - p)) / b) * KELLY * 100 } : null; };
  const own = row.slip_x > 1 ? at(Number(row.slip_x)) : null;
  if (own) Object.assign(out, own, { wager: own.qk * unit });
  // the other books' prices kept on the row (a Polymarket row's kalshi_x, a Kalshi row's novig_x, ...)
  for (const b of ['novig', 'kalshi', 'polymarket', 'poly', 'prophetx', 'px']) {
    const x = Number(row[b + '_x']), e = x > 1 ? at(x) : null;
    if (!e) continue;
    if (b + '_ev' in row) out[b + '_ev'] = e.ev;
    if (b + '_qk' in row) out[b + '_qk'] = e.qk;
  }
  // what it was, for a check or a look at the data; the pages show only the new numbers
  out.legfair = { was: { j: Number(row.j), fair: row.fair, ev: row.ev }, moved };
  return { row: out, moved };
}

// The r of two legs as the boards price them (the Live FVs tab's pick-two pricer: Max, 12-16, "Can we add something
// somewhere where I can select 2 legs and it prices out FV?"). a, b: the legs' ids, key#side as nvLiveFv lists them.
// Looked for on every board row of the sport that has both legs, in this order:
//   "slip":       a slip of exactly these two legs (or a three-leg slip with them, its pair r): the r its joint was
//                 priced at (a two-leg row's r is the one that gives its own joint at its own legs: impliedR, so a
//                 row's sides, line shift and the like are all in it);
//   "flipped":    the same two lines with one or both sides the other way (a player's Over for his Under): that r,
//                 its sign turned for each side turned;
//   "other line": the same two players' same two stats at other lines, the nearest lines first, signed the same way.
// The newest row of the first kind found. null where no row has them. A forced row (one leg implied by the other),
// a double-double three-leg row and a row with no joint are passed over: their joints are not a copula's.
const PROP = k => !k.includes('|o|');
const STEM = k => { const p = k.split('|'); return p.slice(0, 3).join('|') + '|' + (p[4] || ''); };   // sport|player|stat, and the game's day
function pairR(items, sport, a, b) {
  const [ka, sa] = String(a).split('#'), [kb, sb] = String(b).split('#');
  if (!ka || !kb || ka === kb) return null;
  const prop = PROP, stem = STEM;
  const lineOf = k => Number(k.split('|')[3]);
  const sgn = (x, y) => (x === y ? 1 : -1);
  let best = null;
  const put = (tier, dist, r, row, league) => {
    if (!Number.isFinite(r)) return;
    const at = Number(row.at) || 0;
    if (!best || tier < best.tier || (tier === best.tier && (dist < best.dist || (dist === best.dist && at > best.at))))
      best = { tier, dist, at, r: Math.max(-0.99, Math.min(0.99, r)), label: String(row.label || ''), board: league };
  };
  for (const { league, sport: sp, row, wide } of items) {
    if (sp !== sport || wide || !row || !Array.isArray(row.legs) || row.forced) continue;
    const n = row.legs.length, j = Number(row.j);
    if ((n !== 2 && n !== 3) || !(j > 0 && j < 1)) continue;
    if (n === 3 && (row.kind === 'dd' || !Array.isArray(row.rs) || row.rs.length !== 3)) continue;
    const ids = row.legs.map((L, i) => { if (!L || L.from != null) return null; const k = legKey(sport, L, row, i); return k ? [k, keySide(k, L), Number(L.p)] : null; });
    for (let x = 0; x < n; x++) for (let y = x + 1; y < n; y++) {
      const A = ids[x], B = ids[y];
      if (!A || !B) continue;
      const rOf = () => (n === 2 ? (A[2] > 0 && A[2] < 1 && B[2] > 0 && B[2] < 1 ? impliedR(A[2], B[2], j) : NaN)
        : Number(row.rs[x === 0 ? y - 1 : 2]));
      for (const [P, Q] of [[A, B], [B, A]]) {
        if (P[0] === ka && Q[0] === kb) {
          const s = sgn(P[1], sa) * sgn(Q[1], sb);
          if (s === 1 && P[1] === sa && Q[1] === sb) put(0, 0, rOf(), row, league);
          else if (prop(ka) && prop(kb)) put(1, 0, s * rOf(), row, league);
        } else if (prop(ka) && prop(kb) && prop(P[0]) && prop(Q[0]) && stem(ka) !== stem(kb) &&
                   stem(P[0]) === stem(ka) && stem(Q[0]) === stem(kb)) {
          const dist = Math.abs(lineOf(P[0]) - lineOf(ka)) + Math.abs(lineOf(Q[0]) - lineOf(kb));
          put(2, dist, sgn(P[1], sa) * sgn(Q[1], sb) * rOf(), row, league);
        }
      }
    }
  }
  if (!best) return null;
  return { r: best.r, from: ['slip', 'flipped', 'other line'][best.tier], label: best.label, board: best.board };
}

// pairR for many pairs at once: rOf(sport, a, b) -> its r or null. pairR reads every row of every board; a thousand pairs that way held the server ten seconds and more each
// minute (1-1). The rows are put by the two things they join once, and pairR reads only those, in the same order: the same answer.
function pairRs(items) {
  const by = new Map(), kept = new Map(), of = k => (PROP(k) ? STEM(k) : k), two = (a, b) => (a < b ? a + ' & ' + b : b + ' & ' + a);
  for (const it of items) {
    const { sport, row, wide } = it;
    if (wide || !row || !Array.isArray(row.legs) || row.forced || row.legs.length < 2 || row.legs.length > 3) continue;
    const ks = row.legs.map((L, i) => (L && L.from == null ? legKey(sport, L, row, i) : '')), done = new Set();
    for (let x = 0; x < ks.length; x++) for (let y = x + 1; y < ks.length; y++) {
      if (!ks[x] || !ks[y]) continue;
      const k = two(of(ks[x]), of(ks[y]));
      if (!done.has(k)) { done.add(k); (by.get(k) || by.set(k, []).get(k)).push(it); }
    }
  }
  return (sport, a, b) => {
    const k = sport + ' ' + a + ' ' + b;
    if (!kept.has(k)) { const R = pairR(by.get(two(of(String(a).split('#')[0]), of(String(b).split('#')[0]))) || [], sport, a, b); kept.set(k, R ? R.r : null); }
    return kept.get(k);
  };
}

module.exports = { legAt, gameDay, pairR, pairRs, build, reprice, legKey, legPlayer, keySide, watch, addReads, joint, triJoint, triSafe, triWanted, triPut, moveJoint, IMPLIED };
