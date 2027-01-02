'use strict';
// Where each leg of a bet stands right now (Max, 1-1: "Let's make a Pikkit inside the tool instead of our bet history now ... The projecting is the hard part"): its game's
// score and clock off ESPN, and the player's or the team's number so far. Shown, and read by the live projections; never a bet's result (the books' accounts give those).
//
//   place(lg, { player, label, legs, starts, game, team }) -> one a leg, null where no game of it is found, else
//     { st, per, v, line, side, tie, hit, push, dnp, ps, me, them, g, pfrac, name, head }
//       st     the leg's stat as boxScores.js names it ('pts', 'tot', 'cover', 'ml' ...; soccer's 'btts' and 'draw' too); per its period ('h1', 'q1' ...), null for the whole game
//       v      the number so far: the player's stat, the points, or a spread's and a moneyline's margin for the leg's team. null before the game
//       line   a spread's is the team's own signed line, and side is then 'over': it wins where v + line > 0
//       tie    a winner's: 'lose' where a level score loses (a three-way market), 'push' where it does not
//       hit    true or false once the game, or the leg's own period, is over. null until then, and for a push
//       me, them   the leg's team's points and the other's in its period (a total's: home, away)
//       own        'home' or 'away': the side a spread's, a winner's or a team total's leg is on
//       name, head   a player's leg: his name, and his picture on ESPN (null with none, and before the game)
//       pfrac  how much of the leg's period has been played, 0 to 1
//   down(lg, starts) -> true where that day's games could not be read and no earlier read of them is kept (a bet with no game found may have one)
//   gameOf(lg, same) -> the bet's game alone, or null        games(lg, yyyymmdd) -> the day's games (Eastern)
//   series(lg, slip, i) -> how leg i's number got where it is, step by step off ESPN's play-by-play (the bet's detail sheet draws it), or null where that can't be told:
//     { pts: [[t, v] ...] (t in minutes of the whole game; the steps alone, then where it stands now, which is place()'s v), t0, t1 (the leg's period), periods: [{ label, t }],
//       now: { period, clock, text } (the last play), v, line, mark (the height to draw the line at: a spread's is the margin it needs), side, who, statShort }
//     Basketball's players (points, rebounds, assists, threes, steals, blocks and their sums), and every sport's game lines but soccer's.
//     a game: { id, lg, state 'pre'|'in'|'post', starts, period, clock (seconds left in the period), detail, frac, left (seconds of regulation), ot, home, away: { abbr, name, logo, score, periods } }
//
// How often ESPN is asked: a league's day every 15 seconds while a game of it is on (a minute otherwise), a game's players every 20 seconds and only where a bet has a
// player in it, a finished game's once. Nothing throws: with ESPN not answering, the last read stands.
const BOX = require('./boxScores');
const SPORT = Object.assign({}, BOX.SPORT, { soccer: 'soccer/all' });
const LEN = { nba: [4, 720], wnba: [4, 600], cbb: [2, 1200], nfl: [4, 900], cfb: [4, 900], nhl: [3, 1200], soccer: [2, 2700] };   // periods, seconds in each
const LIVE_MS = 15000, IDLE_MS = 60000, SUM_MS = 20000, SHORT_MS = 5 * 60000, MAX_GAMES = 8, AT_ONCE = 3, KEEP_DAYS = 100, NEAR_MS = 100 * 60000;   // (NEAR_MS: a book's start time and ESPN's are up to an hour apart)
const nm = BOX.nm;
const json = async u => { const r = await fetch(u, { signal: AbortSignal.timeout(5000) }); if (!r.ok) throw new Error('ESPN answered ' + r.status); return r.json(); };

// ---- the games ----
const overAt = ev => /END_PERIOD|HALFTIME|END_OF/.test(String((ev.status && ev.status.type && ev.status.type.name) || ''));
// How much of a period (first: its first number, last: its last) has been played
function played(g, first, last) {
  if (g.state === 'post') return 1;
  if (g.state !== 'in' || !g.period) return 0;
  const len = LEN[g.lg][1], at = g.ot ? LEN[g.lg][0] * len : (g.period - 1) * len + (len - g.clock);
  return Math.max(0, Math.min(1, (at - (first - 1) * len) / ((last - first + 1) * len)));
}
async function gameFrom(lg, ev) {
  const B = await BOX.readGame(lg, ev, false), comp = (ev.competitions && ev.competitions[0]) || {}, cs = comp.competitors || [];
  const S = ev.status || {}, T = S.type || {}, [N, len] = LEN[lg];
  // (a game called off is over and not completed: no result, so it reads as one not played)
  const off = T.state === 'post' && !T.completed, state = off ? 'pre' : T.state === 'in' || T.state === 'post' ? T.state : 'pre';
  const period = Number(S.period) || 0, raw = Number(S.clock) || 0, ot = period > N, ended = overAt(ev);
  // soccer's clock counts up over the whole match; the others' counts down in the period
  // (and it stands at 90:00 while the added time is played: about 4 minutes are held as left until the match is over, 2 until the first half is)
  const clock = state !== 'in' ? 0 : ended ? 0 : lg === 'soccer' ? Math.max(period === 1 ? 120 : period === 2 ? 240 : 0, period * len - raw) : raw;
  const g = { id: String(ev.id), lg, state, starts: Date.parse(ev.date) || null, period, clock, detail: String(T.shortDetail || T.detail || ''), frac: 0, left: 0, ot };
  if (off) g.off = true;
  if (lg === 'nhl' && state === 'in' && (period === 5 && Number((ev.season || {}).type) !== 3 || /\bSO\b|shootout/i.test(g.detail + ' ' + T.name))) g.so = true;   // (a shootout: no player's goal counts)
  g.frac = played(g, 1, N);
  g.left = state === 'post' || ot ? 0 : Math.round((1 - g.frac) * N * len);
  if (lg === 'soccer') halves(B.teams, comp, state, period);
  else if (state === 'in') parts(B.teams, lg, period);
  // (boxScores.js leaves a college basketball second half out: it is the score less the first, overtime with it)
  if (lg === 'cbb' && state !== 'pre') for (const t of B.teams) if (Number.isFinite(t.h1)) t.h2 = period < 2 ? 0 : t.score - t.h1;
  cs.forEach((c, i) => {
    const t = B.teams[i], team = c.team || {};
    g[t.home ? 'home' : 'away'] = { abbr: String(team.abbreviation || ''), name: String(team.shortDisplayName || team.displayName || ''), logo: String(team.logo || ''),
      score: state === 'pre' ? null : t.score, periods: t.periods.slice() };
  });
  if (!g.home || !g.away) return null;
  return { g, ended, teams: B.teams, ev };
}
// A game being played: each period's points so far (boxScores.js gives a half only once both its quarters are there). A period not begun is 0.
function parts(teams, lg, period) {
  for (const t of teams) {
    const p = t.periods, ok = p.every(Number.isFinite), at = i => (ok && (p.length > i || i >= period) ? p[i] || 0 : NaN);
    if (LEN[lg][0] === 4) {
      Object.assign(t, { q1: at(0), q2: at(1), q3: at(2), q4: at(3), h1: at(0) + at(1) });
      t.h2 = period <= 2 ? 0 : t.score - t.h1;
    } else t.h1 = at(0);   // a college half, a hockey first period
  }
}
// Soccer has no line score: the first half is its goals up to 45 minutes, where the goals listed add up to the score. After extra time the bet's score is 90 minutes'.
function halves(teams, comp, state, period) {
  const goals = (Array.isArray(comp.details) ? comp.details : []).filter(d => d && d.scoringPlay && !d.shootout);
  const ids = (comp.competitors || []).map(c => String((c.team || {}).id || c.id));
  const n = (i, max) => goals.filter(d => String((d.team || {}).id) === ids[i] && Number((d.clock || {}).value) <= max).length;
  const whole = teams.length === 2 && teams.every((t, i) => n(i, Infinity) === t.score);
  teams.forEach((t, i) => {
    t.h1 = state === 'pre' ? null : whole ? n(i, 2700) : state === 'in' && period <= 1 ? t.score : null;
    if (period > 2) t.score = whole ? n(i, 5400) : NaN;
  });
}
const DAYS = new Map();   // lg|ymd -> { at, good: the last read, busy, whole: every board of it has been read once }; the one asked longest ago first
function board(lg, ymd) {
  const k = lg + '|' + ymd;
  let e = DAYS.get(k);
  // (full: the one asked longest ago is let go, never one being read)
  if (!e) { if (DAYS.size >= KEEP_DAYS) for (const [old, d] of DAYS) if (!d.busy) { DAYS.delete(old); break; } e = { at: 0, good: null, busy: null, whole: false }; } else DAYS.delete(k);
  DAYS.set(k, e);
  const now = Date.now(), on = e.good && e.good.some(x => x.g.state === 'in' || (x.g.state === 'pre' && !x.g.off && x.g.starts && x.g.starts < now + 60000 && x.g.starts > now - 6 * 3600000));
  if (e.busy) return e.busy;
  if (e.at && now - e.at < (on || !e.whole ? LIVE_MS : IDLE_MS)) return Promise.resolve(e.good || []);
  return e.busy = (async () => {
    const evs = new Map();
    let n = 0, lost = null;
    const asks = BOX.MORE[lg] || [''];
    const got = await Promise.all(asks.map(more => json(`${BOX.BASE}${SPORT[lg]}/scoreboard?dates=${ymd}${more}`).catch(x => { lost = x; return null; })));
    for (const b of got) if (b) { n++; for (const ev of b.events || []) if (!evs.has(ev.id)) evs.set(ev.id, ev); }
    if (!lost) e.whole = true;
    if (n) {
      const list = (await Promise.all([...evs.values()].map(ev => gameFrom(lg, ev).catch(() => null)))).filter(Boolean);
      // (college football is two boards: with one not read, its games stand as last read)
      if (lost && e.good) for (const x of e.good) if (!evs.has(x.ev.id)) list.push(x);
      e.good = list;
    } else console.log('[live] ' + lg + ' scores not read: ' + (lost && lost.message));
    return e.good || [];
  })().catch(() => e.good || []).finally(() => { e.at = Date.now(); e.busy = null; });
}
const down = (lg, starts) => { const e = DAYS.get(lg + '|' + BOX.etDay(Number(starts) || Date.now())); return !!(e && e.at && !e.whole); };
const games = async (lg, ymd) => (LEN[lg] && /^\d{8}$/.test(String(ymd)) ? (await board(lg, String(ymd))).map(x => x.g) : []);

// ---- the players ----
let running = 0;
const queue = [];
const slot = async fn => { if (running >= AT_ONCE) await new Promise(r => queue.push(r)); else running++; try { return await fn(); } finally { const next = queue.shift(); if (next) next(); else running--; } };
const SUMS = new Map();   // event id -> { at, state, good: { players, short, ftd, steps, last }, busy }
const SHOWN = { nba: ['pts', 'reb', 'ast', 'tpm', 'stl', 'blk'], nfl: ['att', 'cmp', 'pyds', 'ptd', 'int', 'car', 'ryds', 'rtd', 'rec', 'yds', 'long', 'rectd'], nhl: ['g', 'ast', 'pts', 'sog', 'blk', 'sv'] };
SHOWN.wnba = SHOWN.cbb = SHOWN.nba; SHOWN.cfb = SHOWN.nfl;
const NUMS = [...new Set(Object.values(BOX.SUMS).flat())];
// The play-by-play cut down to what moves a number, in the order of the clock (ESPN lists some plays late): { t (minutes of the whole game), p (period), h, a (the score after
// it, on a scoring play), d: [[a player's ESPN id, his stat, how many] ...] }. last: the newest play, in words. The rest of the page is let go.
const OT = { nba: 5, wnba: 5, cbb: 5, nfl: 10, cfb: 0, nhl: 5 }, HOOPS = /^(nba|wnba|cbb)$/;
const minsTo = (lg, p) => { const [N, len] = LEN[lg]; return p <= N + 1 ? (p - 1) * len / 60 : N * len / 60 + (p - 1 - N) * OT[lg]; };   // the minutes before period p
const clockOf = c => { const s = String((c && c.displayValue) || ''), m = s.match(/^(\d+):(\d+(?:\.\d+)?)$/); return m ? Number(m[1]) * 60 + Number(m[2]) : s !== '' && Number.isFinite(Number(s)) ? Number(s) : Number((c && c.value) || 0); };
function stepsOf(lg, sm) {
  const all = ((sm && (sm.plays || sm.scoringPlays)) || []).filter(q => q && q.period && q.period.number && q.period.displayValue !== 'SO'), drive = sm && sm.drives && (sm.drives.current || (sm.drives.previous || []).slice(-1)[0]);
  const end = ((drive && drive.plays) || all).slice(-1)[0], steps = [];
  for (const q of all) {
    const p = q.period.number, size = p > LEN[lg][0] ? OT[lg] * 60 : LEN[lg][1], c = clockOf(q.clock), text = String(q.text || ''), type = String((q.type && q.type.text) || ''), d = [];
    const id = (q.participants || []).map(m => String((m.athlete && m.athlete.id) || '')), add = (i, k, n) => { if (id[i]) d.push([id[i], k, n]); }, score = sm.plays ? !!q.scoringPlay : true;
    if (HOOPS.test(lg)) {
      if (score) { add(0, 'pts', Number(q.scoreValue) || 0); if (Number(q.scoreValue) === 3) add(0, 'tpm', 1); if (/assists\)/.test(text)) add(1, 'ast', 1); }
      if (/ rebound/i.test(text) && !/\bteam\b/i.test(text)) add(0, 'reb', 1);
      // (college basketball's steals and blocks are plays of their own; the others' stand in the turnover's and the shot's)
      if (/^steal$/i.test(type)) add(0, 'stl', 1); else if (/steals\)/.test(text)) add(1, 'stl', 1);
      if (/^block shot$/i.test(type)) add(0, 'blk', 1); else if (/ blocks /.test(text)) add(1, 'blk', 1);
    }
    const h = Number(q.homeScore), a = Number(q.awayScore), s = { t: minsTo(lg, p) + Math.max(0, Math.min(size, lg === 'nhl' ? c : size - c)) / 60, p, d };
    if (score && Number.isFinite(h) && Number.isFinite(a)) { s.h = h; s.a = a; }
    if (d.length || s.h !== undefined) steps.push(s);
  }
  steps.sort((x, y) => x.p - y.p || x.t - y.t);
  return { steps, last: end ? { period: (end.period && end.period.number) || null, clock: String((end.clock && end.clock.displayValue) || ''), text: String(end.text || '').replace(/\s+/g, ' ').trim() } : null };
}
function people(x) {
  const id = x.ev.id, now = Date.now();
  let e = SUMS.get(id);
  if (!e) { if (SUMS.size >= 300) SUMS.delete(SUMS.keys().next().value); SUMS.set(id, e = { at: 0, state: '', good: null, busy: null }); }
  if (e.busy) return e.busy;
  const done = x.g.state === 'post' && e.state === 'post';
  if (e.good && done && !e.good.short) return Promise.resolve(e.good);
  if (e.at && e.state === x.g.state && now - e.at < (done ? SHORT_MS : SUM_MS)) return Promise.resolve(e.good);
  const state = x.g.state;
  return e.busy = slot(async () => {
    const G = await BOX.readGame(x.g.lg, x.ev, true, true);
    if (!G.failed) {
      // (still on: a stat not in his line yet is 0, and a man on the bench has not missed the game)
      if (state === 'in') for (const s of G.players.values()) { s.played = true; for (const k of NUMS) if (!Number.isFinite(s[k])) s[k] = 0; }
      e.good = Object.assign({ players: G.players, short: G.short, ftd: G.ftd }, stepsOf(x.g.lg, G.sm));
      e.state = state;
    }
    return e.good;
  }).catch(() => e.good).finally(() => { e.at = Date.now(); e.busy = null; });
}

// ---- the bet's game ----
const AT = s => String(s || '').replace(/\s*@\s*/g, ' @ ').replace(/\s+(?:v|vs|at)\.?\s+/gi, ' @ ').trim();
// soccer's clubs, by the words of their names ("Man United", "Deportivo Alavés")
const WORD = { utd: 'united', man: 'manchester', psg: 'paris', spurs: 'tottenham', wolves: 'wolverhampton', inter: 'internazionale', st: 'saint' };
const words = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w && !/^(fc|cf|afc|sc|cd|ud|rc|ac|as|club|de|the|real|city|united)$/.test(w)).map(w => WORD[w] || w);
function club(t, name) {
  const k = nm(name), base = BOX.rank(t, k, 'cfb');   // (a code, a name; no professional league's spellings)
  if (base || !k) return base;
  const a = words(name), b = new Set(t.names0.flatMap(words));
  return a.length && a.every(w => b.has(w)) ? 1 : 0;
}
function pairOf(list, lg, text, starts) {
  const key = BOX.pairKey(text);
  if (!key) return null;
  if (lg !== 'soccer') { const m = BOX.pairGame(list, lg, key); return m && m.g; }
  const [A, B] = text.split(' @ ');
  let best = null, tie = false;
  for (const x of list) {
    const [p, q] = x.teams, n = Math.max(club(p, A) && club(q, B) ? club(p, A) + club(q, B) : 0, club(q, A) && club(p, B) ? club(q, A) + club(p, B) : 0);
    if (!n) continue;
    // (the men's match and the women's on one day: the one that starts when the bet's does)
    const far = starts > 0 ? Math.abs(x.g.starts - starts) : 0;
    if (!best || n > best.n || (n === best.n && far < best.far)) { best = { n, x, far }; tie = false; } else if (n === best.n && far === best.far) tie = true;
  }
  return best && !tie ? best.x : null;
}
// The bet's words as the placing reads them: the game's two teams apart from the players' names.
function read(slip) {
  const bits = String(slip.player || '').split(' + ').map(s => s.trim()).filter(Boolean), isGame = s => !!BOX.pairKey(AT(s)) && / @ | v\.? | vs\.? |@/.test(s);
  const code = (slip.legs || []).map(L => L && L.codes).find(c => Array.isArray(c) && c.length === 2);
  return { names: bits.filter(s => !isGame(s)).join(' + '), pairs: [...bits.filter(isGame).map(AT), AT(slip.game), code ? code.join(' @ ') : ''].filter(s => BOX.pairKey(s)) };
}
// "20270101" of the bet: its start's day in the East (with none, today's)
async function find(lg, slip) {
  const starts = Number(slip.starts) || Date.now(), list = await board(lg, BOX.etDay(starts));
  for (const x of list) for (const t of x.teams) if (!t.names0) t.names0 = x.ev.competitions[0].competitors.filter(c => nm((c.team || {}).abbreviation) === t.abbr).flatMap(c => [c.team.displayName, c.team.shortDisplayName, c.team.name].filter(Boolean));
  const R = read(slip);
  for (const p of R.pairs) { const x = pairOf(list, lg, p, Number(slip.starts)); if (x) return { list, R, x, pair: p }; }
  // (ESPN files a game now and then under the day before: Texas and Wake Forest's of 1-2 was on 1-1's board. Not asked where the day itself was not read)
  if (R.pairs.length && !down(lg, starts)) { const day = BOX.etDay(starts), had = (await board(lg, BOX.etDay(starts - 24 * 3600000))).filter(x => x.g.starts && BOX.etDay(x.g.starts) === day);
    for (const p of R.pairs) { const x = had.length && pairOf(had, lg, p, Number(slip.starts)); if (x) return { list: list.concat(had), R, x, pair: p }; } }
  if (slip.team) {
    if (lg === 'soccer') { const h = list.filter(x => x.teams.some(t => club(t, slip.team))); if (h.length === 1) return { list, R, x: h[0], pair: '' }; }
    else { const h = BOX.teamGame(list, lg, slip.team); if (h) return { list, R, x: h.g, pair: '' }; }
  }
  return { list, R, x: null, pair: '' };
}

// ---- the legs ----
const PER = [['h1', /\b(?:1st|first)\s+half\b|\b1H\b/i], ['h2', /\b(?:2nd|second)\s+half\b|\b2H\b/i], ['q1', /\b(?:1st|first)\s+quarter\b|\b1Q\b/i], ['q2', /\b(?:2nd|second)\s+quarter\b|\b2Q\b/i],
  ['q3', /\b(?:3rd|third)\s+quarter\b|\b3Q\b/i], ['q4', /\b(?:4th|fourth)\s+quarter\b|\b4Q\b/i], ['h1', /\b(?:1st|first)\s+period\b|\b1P\b/i]];
// A leg in Pikkit's words ("Over 115.5 · 1st Half Total", "UTA +3.5 · Spread", "Over 106.5 · Team Total - UTA", "BOS · Moneyline", "Naji Marshall: 4+ — No · Assists"), or with its
// period spelled out, in the boards'. Any other leg as it is.
function norm(L0) {
  const L = L0 || {}, t = String(L.text || '').includes(' · ') || !L.pick ? String(L.text || '') : String(L.pick);
  const k = t.match(/^(.+?): (\d+(?:\.\d+)?)\+\s*(?:[—–-]\s*(Yes|No))?\s*·\s*(.+)$/);
  if (k) { const st = BOX.statOf({ stat: k[4].trim() }); if (st && !BOX.isGame(st)) return Object.assign({}, L, { who: k[1], stat: st, line: Number(k[2]) - 0.5, side: /^no$/i.test(k[3] || '') ? 'under' : 'over', text: k[1] + ' ' + k[2] + '+ ' + st }); }
  const mid = t.match(/^(\S.*?)\s+([12][HQ]|[34]Q)\s+([+-]\d+(?:\.\d+)?)$/i);   // ("DAL 1H -6.5": the period last, as the placing reads it)
  if (mid) return Object.assign({}, L, { text: `${mid[1]} ${mid[3]} ${mid[2]}` });
  const P = t.split(' · ');
  let st = BOX.statOf(L);
  if (!st && P.length > 1 && /\bwins?\b|\bwinner\b/i.test(P[1])) st = 'ml';
  if (!st || !['tot', 'tt', 'cover', 'ml'].includes(st) || (P.length < 2 && !/\b(half|quarter|period)\b/i.test(t))) return st && st !== BOX.statOf(L) ? Object.assign({}, L, { stat: st }) : L;
  const per = (PER.find(p => p[1].test(t)) || [])[0] || null, bare = PER.reduce((s, p) => s.replace(p[1], ' '), t), B = bare.split(' · ').map(s => s.replace(/\s+/g, ' ').trim());
  const o = Object.assign({}, L), ln = Number(L.line), side = L.side === 'under' ? 'Under' : 'Over';
  let team = '';
  if (st === 'cover') { const m = B[0].match(/^(.+?)\s*([+-]\d+(?:\.\d+)?)$/); if (!m) return L; team = m[1]; o.line = Number(m[2]); o.text = team + ' ' + m[2]; }
  else if (st === 'ml') { team = B[0].replace(/\s+(?:moneyline|ML|wins?|winner)\b.*$/i, ''); o.text = team + ' moneyline'; }
  else if (st === 'tt') { const m = bare.match(/team\s+total\s*(?:points?\s*)?-\s*(.+)$/i) || (B[1] || '').match(/^(.+?)\s+team\s+total/i) || bare.match(/^(.+?)\s+team\s+total/i); team = m ? m[1].trim() : String(L.team || ''); if (!team) return L; o.text = `${team} ${per === 'q1' ? '1Q ' : ''}team total ${side} ${ln}`; }
  else o.text = `${side} ${ln}`;
  const base = { tot: 'tot', tt: 'tt', cover: 'cover', ml: 'ml' }[st];
  o.stat = !per ? base : per === 'h1' ? 'h1' + base : per === 'q1' ? { tot: 'q1tot', cover: 'q1cover', ml: 'q1win', tt: 'tt' }[base] : per + { tot: 'tot', tt: 'tt', cover: 'cov', ml: 'win' }[base];
  return o;
}
const SPAN = lg => ({ h1: LEN[lg][0] === 4 ? [1, 2] : [1, 1], h2: LEN[lg][0] === 4 ? [3, 4] : [2, 2], q1: [1, 1], q2: [2, 2], q3: [3, 3], q4: [4, 4] });
// a period's share played, and whether it is over (a second half runs on into overtime; a fourth quarter does not)
function span(x, per) {
  const g = x.g, N = LEN[g.lg][0];
  if (!per) return { pfrac: g.frac, done: g.state === 'post' };
  const [a, b] = SPAN(g.lg)[per];
  return { pfrac: played(g, a, b), done: g.state === 'post' || (g.state === 'in' && !(per === 'h2') && (g.period > b || (g.period === b && x.ended && b < N))) };
}
const starter = (L, x, st, per) => ({ st, per: per || null, v: null, line: Number.isFinite(Number(L.line)) && L.line !== null && L.line !== undefined ? Number(L.line) : null, side: L.side === 'under' ? 'under' : 'over',
  hit: null, ps: null, me: null, them: null, g: x.g, pfrac: span(x, per).pfrac });

async function place(lg, slip) {
  const none = ((slip && slip.legs) || []).map(() => null);
  if (!LEN[lg] || !none.length) return none;
  try { return lg === 'soccer' ? await soccer(slip) : await put(lg, slip); }
  catch (e) { console.log('[live] a bet\'s legs not placed: ' + (e && e.message)); return none; }
}
// (at, for series: each leg's { x, s, t }: its game, its player's line, its team)
async function put(lg, slip, at) {
  const legs = slip.legs.map(norm), F = await find(lg, slip), props = legs.some(L => { const s = BOX.statOf(L); return s && (!BOX.isGame(s) || s === 'ftd'); });
  let list = F.x ? [F.x] : F.list;
  const open = new Map();   // the games whose players were read
  if (props) {
    // (no game known: the ones that began with it, a few at most)
    const near = (F.x ? list : list.filter(x => Math.abs(x.g.starts - (Number(slip.starts) || 0)) <= NEAR_MS).sort((a, b) => Math.abs(a.g.starts - slip.starts) - Math.abs(b.g.starts - slip.starts)).slice(0, MAX_GAMES)).filter(x => x.g.state !== 'pre');
    if (!F.x && near.length) list = near.concat(list.filter(x => !near.includes(x)));
    await Promise.all(near.map(async x => { const p = await people(x); if (p) open.set(x, p); }));
  }
  const as = new Map(list.map(x => { const p = open.get(x); return [{ id: x.g.id, teams: x.teams, players: p ? p.players : new Map(), short: !p || p.short, ftd: p ? p.ftd : null }, x]; }));
  const where = [], S = { player: F.pair && !F.R.names ? F.pair : F.R.names, label: slip.label, legs };
  const out = BOX.placeLegs(lg, S, [...as.keys()], { where, own: F.x ? [...as.keys()][0] : null });
  return legs.map((L, i) => {
    const r = out[i], w = where[i], x = (w && as.get(w.g)) || F.x, st = (w && w.st) || BOX.statOf(L);
    if (!st || !x) return null;
    const per = (w && w.per) || (/^(h[12]|q[1-4])/.exec(st) || [])[0] || null, o = starter(L, x, st, per), g = x.g;
    if (at) at[i] = { x, s: w && w.s, t: w && w.t };
    if (!BOX.isGame(st) && st !== 'ftd') { o.name = (w && w.s && w.s.name) || L.who || (F.R.names.includes(' + ') ? null : F.R.names) || null; o.head = (w && w.s && w.s.head) || null; }
    if (g.state === 'pre') return o;
    const sp = span(x, per), p = open.get(x);
    if (!BOX.isGame(st) && st !== 'ftd') {
      // a player not in the box score yet has none; one a finished one does not have did not play (football's
      // lists only the men with a number: one who is not on it may have played, so nothing is said of him)
      if (!r) { if (p && g.state === 'in' && !p.short) o.v = 0; else if (p && !p.short && !/^(nfl|cfb)$/.test(lg)) o.dnp = true; else if (g.state === 'in' && g.frac < 0.05) o.v = 0; return o; }
      o.v = Number.isFinite(r.v) ? r.v : null;
      if (r.dnp) o.dnp = true;
      o.ps = line(lg, w && w.s);
    } else {
      if (!r) return o;
      o.v = Number.isFinite(r.v) ? r.v : null;
      const key = per || 'score', mine = w && w.t ? w.t : x.teams.find(t => t.home), other = w && w.t ? w.o : x.teams.find(t => !t.home);
      if (w && w.t) o.own = mine.home ? 'home' : 'away';
      if (Number.isFinite(mine[key])) o.me = mine[key];
      if (Number.isFinite(other[key])) o.them = other[key];
      if (/cov(er)?$/.test(st) && w && Number.isFinite(w.line)) { const said = BOX.legTeam(L).fromText; o.line = w.line; if (said) o.side = 'over'; }
      if (/(win|ml)$/.test(st)) { const lose = /win$/.test(st) || (per && BOX.tieLoses(L)); o.tie = lose ? 'lose' : 'push'; o.side = lose && L.yes === false ? 'under' : 'over'; o.line = 0; }
    }
    if (sp.done && !r.dnp) { o.hit = r.hit === true || r.hit === false ? r.hit : null; if (r.push || (o.hit === null && o.v === 0 && o.tie === 'push')) o.push = true; }
    return o;
  });
}
const line = (lg, s) => { if (!s) return null; const o = {}; for (const k of ['min'].concat(SHOWN[lg])) if (Number.isFinite(s[k])) o[k] = k === 'min' ? Math.round(s[k]) : s[k]; return o; };

// ---- a leg's number through the game ----
const SHORT = { pts: 'PTS', reb: 'REB', ast: 'AST', tpm: '3PM', stl: 'STL', blk: 'BLK', pra: 'PRA', pr: 'PR', pa: 'PA', ra: 'RA', stk: 'STL+BLK', tot: 'TOTAL', tt: 'TEAM TOTAL', cover: 'SPREAD', cov: 'SPREAD', ml: 'ML', win: 'ML' };
const COUNTED = ['pts', 'reb', 'ast', 'tpm', 'stl', 'blk'], r2 = n => Math.round(n * 100) / 100;
async function series(lg, slip, i) {
  const L = slip && slip.legs && slip.legs[i];
  if (!LEN[lg] || lg === 'soccer' || !L) return null;
  try {
    const at = [], o = (await put(lg, slip, at))[i], w = at[i];
    if (!o || !w || !Number.isFinite(o.v) || o.dnp || o.g.state === 'pre') return null;
    const game = BOX.isGame(o.st), base = o.st.replace(/^(h[12]|q[1-4])/, ''), keys = game ? null : BOX.SUMS[o.st];
    if (!game && !(HOOPS.test(lg) && w.s && w.s.id && keys && keys.every(k => COUNTED.includes(k)))) return null;
    const P = await people(w.x);
    if (!P) return null;
    const g = o.g, [N] = LEN[lg], [first, last] = o.per ? SPAN(lg)[o.per] : [1, N], over = last === N && o.per !== 'q4';   // (over: overtime is in it)
    const mine = P.steps.filter(s => s.p >= first && (s.p <= last || over)), t0 = minsTo(lg, first), reach = over ? Math.max(last, g.period) : last, newest = P.steps.length ? P.steps[P.steps.length - 1].t : 0;
    let t1 = minsTo(lg, reach + 1);
    if (reach > N && g.state === 'post') t1 = Math.max(minsTo(lg, g.period), newest);   // (an overtime ends with its last score; a shootout takes no time and its goals are not in the plays' score)
    // where the game is now, or the leg's period's end
    const here = g.state === 'post' ? t1 : g.period > N ? Math.max(minsTo(lg, g.period + 1) - g.clock / 60, minsTo(lg, g.period)) : minsTo(lg, g.period) + (LEN[lg][1] - g.clock) / 60, end = Math.max(t0, Math.min(t1, Math.max(here, newest)));
    const pts = [[r2(t0), 0]];
    const step = (t, v) => { const z = pts[pts.length - 1]; if (v === z[1]) return; if (r2(t) === z[0] && pts.length > 1) z[1] = v; else pts.push([r2(t), v]); };
    if (game) {
      const home = !w.t || w.t.home, before = P.steps.filter(s => s.p < first && s.h !== undefined).pop() || { h: 0, a: 0 };
      for (const s of mine) if (s.h !== undefined) { const h = s.h - before.h, a = s.a - before.a, me = home ? h : a, them = home ? a : h; step(s.t, base === 'tot' ? h + a : base === 'tt' ? me : me - them); }
    } else {
      let v = 0;
      for (const s of mine) { const n = s.d.reduce((sum, [id, k, c]) => sum + (id === w.s.id && keys.includes(k) ? c : 0), 0); if (n) step(s.t, v += n); }
    }
    // a game scored in with no plays of it (a small college's): no picture, rather than one jump at the end
    if (pts.length === 1 && (o.v !== 0 || (game && !P.steps.length && g.home.score + g.away.score > 0))) return null;
    // it ends on place()'s own number, also where the plays do not add up to it
    const z = pts[pts.length - 1];
    if (z[0] !== r2(end) || z[1] !== o.v) pts.push([r2(end), o.v]);
    const periods = [];
    for (let p = first; p <= reach; p++) if (p <= N || minsTo(lg, p) < t1) periods.push({ label: p > N ? 'OT' + (p > N + 1 ? p - N : '') : N === 4 ? 'Q' + p : N === 2 ? p + 'H' : 'P' + p, t: r2(minsTo(lg, p)) });
    const team = w.t && (w.t.home ? g.home : g.away).abbr, spread = /^cov/.test(base);
    return { pts, t0: r2(t0), t1: r2(t1), periods, now: P.last, v: o.v, line: o.line, mark: spread && o.line ? -o.line : o.line, side: o.side, who: game ? team || g.away.abbr + ' @ ' + g.home.abbr : o.name,
      statShort: (o.per ? (/^h/.test(o.per) ? (lg === 'nhl' ? 'P' + o.per[1] : o.per[1] + 'H') : 'Q' + o.per[1]) + ' ' : '') + (SHORT[base] || base.toUpperCase()) };
  } catch (e) { console.log('[live] a leg\'s steps not read: ' + (e && e.message)); return null; }
}

// Soccer's game legs: a win, not to win, a draw, the goals, a team's, both to score, a goal line, the first half's. Corners are not on ESPN's scoreboard.
async function soccer(slip) {
  const F = await find('soccer', slip), x = F.x;
  return slip.legs.map(L => {
    if (!x || !L) return null;
    const t = String(L.text || '').includes(' · ') || !L.pick ? String(L.text || '') : String(L.pick), raw = String(L.stat || '').toLowerCase();
    if (/corner|crn|ctot/i.test(t + ' ' + raw)) return null;
    const per = PER[0][1].test(t) || /^h1/.test(raw) ? 'h1' : null, bare = t.replace(PER[0][1], ' ').replace(/\(3-way\)/i, '').replace(/\s+/g, ' ').trim();
    const teamIn = s => { const h = x.teams.map(q => ({ q, n: club(q, s) })).sort((a, b) => b.n - a.n); return h.length === 2 && h[0].n > h[1].n ? h[0].q : null; };
    let m, st = null, who = null, ln = null, side = L.side === 'under' ? 'under' : 'over', yes = true;
    if (/both teams|btts/i.test(t + ' ' + raw)) { st = 'btts'; yes = !(/\bno\b/i.test(t) || L.yes === false); }
    else if (/^(draw|tie)\b/i.test(bare)) { st = 'draw'; yes = L.yes !== false && !/\bno\b/i.test(bare); }
    else if ((m = bare.match(/^(.+?)\s+not to win\b/i))) { st = 'ml'; who = m[1]; yes = false; }
    else if ((m = bare.match(/^(.+?)(?:\s*·\s*|\s+)(?:moneyline|to win|wins?|winner|ML)\b/i))) { st = 'ml'; who = m[1]; yes = L.yes !== false; }
    else if ((m = bare.match(/^(over|under)\s+(\d+(?:\.\d+)?)\s*·\s*team total\s*(?:goals\s*)?-?\s*(.+)$/i))) { st = 'tt'; who = m[3]; ln = Number(m[2]); side = m[1].toLowerCase(); }
    else if ((m = bare.match(/^(.+?)\s+team total\s+(over|under)\s+(\d+(?:\.\d+)?)/i)) || (m = bare.match(/^(?!over\b|under\b)(.+?)\s+(o|u|over |under )(\d+(?:\.\d+)?)\b/i))) { st = 'tt'; who = m[1]; ln = Number(m[3]); side = /^u/i.test(m[2]) ? 'under' : 'over'; }
    else if ((m = bare.match(/^(over|under)\s+(\d+(?:\.\d+)?)/i))) { st = 'tot'; ln = Number(m[2]); side = m[1].toLowerCase(); }
    else if ((m = bare.match(/^(.+?)\s+([+-]\d+(?:\.\d+)?)\b/))) { st = 'cover'; who = m[1]; ln = Number(m[2]); side = 'over'; }
    if (!st) return null;
    const mine = who ? teamIn(who) : x.teams.find(q => q.home), other = mine && x.teams.find(q => q !== mine);
    if (!mine || !other) return null;
    const o = starter({ line: ln, side: yes ? side : 'under' }, x, per ? 'h1' + st : st, per);
    if (st === 'ml' || st === 'draw') o.tie = 'lose';
    if (x.g.state === 'pre') return o;
    const a = per ? mine.h1 : mine.score, b = per ? other.h1 : other.score, sp = span(x, per);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return o;
    o.me = a; o.them = b;
    o.v = st === 'tot' ? a + b : st === 'tt' ? a : st === 'btts' ? (a > 0) + (b > 0) : a - b;
    if (!sp.done) return o;
    const r = st === 'btts' ? a > 0 && b > 0 : st === 'draw' ? a === b : st === 'ml' ? a > b : st === 'cover' ? a - b + ln : (side === 'under' ? ln - o.v : o.v - ln);
    if (typeof r === 'number') { if (r === 0) o.push = true; else o.hit = r > 0; } else o.hit = yes ? r : !r;
    return o;
  });
}
// The bet's game where its legs can't be read: by its teams, else by its player in a game already begun.
async function gameOf(lg, slip) {
  if (!LEN[lg] || !slip) return null;
  try {
    const F = await find(lg, slip);
    if (F.x) return F.x.g;
    const at = (await place(lg, slip)).find(Boolean);
    if (at) return at.g;
    const names = F.R.names.split(' + ').map(nm).filter(Boolean);
    if (lg === 'soccer' || !names.length) return null;
    const near = F.list.filter(x => x.g.state !== 'pre' && Math.abs(x.g.starts - (Number(slip.starts) || 0)) <= NEAR_MS).sort((a, b) => Math.abs(a.g.starts - slip.starts) - Math.abs(b.g.starts - slip.starts)).slice(0, MAX_GAMES), got = await Promise.all(near.map(people));
    const i = got.findIndex(p => p && names.some(n => p.players.get(n)));
    return i >= 0 ? near[i].g : null;
  } catch (e) { console.log('[live] a bet\'s game not found: ' + (e && e.message)); return null; }
}
const clear = () => { DAYS.clear(); SUMS.clear(); };   // (the check's)
module.exports = { place, series, games, gameOf, down, norm, clear };
