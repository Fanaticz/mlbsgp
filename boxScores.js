'use strict';
// Each leg's own number off ESPN's final box scores and scores (Max, 12-3: "calcing the FV of the legs to calc the
// FV of the SGP is more important than CLV", and "Fix #2": every sport, not just NBA props). Used for the review of
// the legs' fair values, never for a bet's result (the books' accounts give those).
//
//   got(lg, { player, label, legs, starts }) -> { wait } | { got: [{ v, hit, min?, push? } | null] }
//
// A player's leg: the player is found by name in the finished games of the bet's day (Eastern). A game leg (team
// total, total, spread, moneyline, their first-half kinds): the team is read off the leg (its team, its "who", or
// its text: "SAS -15.5", "NYG team total Under 19.5", "KC moneyline", "MEM @ DET Under 215.5") and found on the
// day's scoreboard by abbreviation or name. v is the number the leg is on (a spread's and a moneyline's: the team's
// margin). A leg that can't be put to a player or a team is null once every game of the day is final; before
// that the slip waits. A player's leg waits too while a finished game's players could not be read (SHORT, below).
//
// ESPN's site.api.espn.com refuses Railway's addresses (403); site.web.api.espn.com serves the same paths.
const BASE = 'https://site.web.api.espn.com/apis/site/v2/sports/';
const SPORT = { nba: 'basketball/nba', wnba: 'basketball/wnba', cbb: 'basketball/mens-college-basketball', nfl: 'football/nfl', cfb: 'football/college-football', nhl: 'hockey/nhl' };
// The scoreboards asked, one after another. College football is two (12-28, Max: "Fix all"): group 80 is the FBS alone, so
// the FCS playoffs' 744 slips had "no leg found in a final game"; 81 is the FCS. A game on both is read once.
const MORE = { cbb: ['&groups=50&limit=500'], cfb: ['&groups=80&limit=500', '&groups=81&limit=500'] };
const nm = n => String(n || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, '').split(' ')
  .filter(w => w && !['jr', 'sr', 'ii', 'iii', 'iv', 'v'].includes(w)).join('');

// A leg's stat, as the boards and the books' exports each word it, to one name.
const CANON = {
  pts: 'pts', points: 'pts', reb: 'reb', rebounds: 'reb', ast: 'ast', assists: 'ast', tpm: 'tpm', threes: 'tpm', '3pm': 'tpm',
  pra: 'pra', PRA: 'pra', pr: 'pr', 'pts + reb': 'pr', pa: 'pa', 'pts + ast': 'pa', ra: 'ra', 'reb + ast': 'ra',
  stl: 'stl', steals: 'stl', blk: 'blk', blocks: 'blk', stk: 'stk', 'steals + blocks': 'stk', dd: 'dd', 'double-double': 'dd',
  att: 'att', 'pass att': 'att', cmp: 'cmp', completions: 'cmp', pyds: 'pyds', 'pass yards': 'pyds', ptd: 'ptd', 'pass TD': 'ptd',
  car: 'car', carries: 'car', ryds: 'ryds', 'rush yards': 'ryds', rec: 'rec', receptions: 'rec', yds: 'yds', 'rec yards': 'yds', long: 'long', 'longest reception': 'long',
  rry: 'rry', 'rush + rec yards': 'rry', td: 'td', TD: 'td', g: 'g', goals: 'g', sog: 'sog', 'shots on goal': 'sog',
  tt: 'tt', 'team total': 'tt', tot: 'tot', total: 'tot', cover: 'cover', spread: 'cover', ml: 'ml', win: 'ml', moneyline: 'ml',
  h1cover: 'h1cover', h1over: 'h1tot', h1tot: 'h1tot', h1win: 'h1ml', h1ml: 'h1ml', h1tt: 'h1tt',
  q1win: 'q1win', q1cover: 'q1cover', q1over: 'q1tot', q1tot: 'q1tot' };
// Names only the grader reads (12-28, Max: "Fix all": 26,981 slips were "not a leg ESPN gives", most of them the final
// score's). Kept out of CANON, which the server also matches bets to slips by.
//   over: a total (side says which), m15 / p15: the puck line (the text has the team and its line), sv: a goalie's saves,
//   int: a quarterback's interceptions, ftd: the team with the game's first touchdown, q1: a first-quarter winner.
const MINE = { over: 'tot', m15: 'cover', p15: 'cover', h1cov: 'h1cover', q1cov: 'q1cover', sv: 'sv', int: 'int', ftd: 'ftd', q1: 'q1win' };
// The NFL's other quarters and its second half, on Polymarket's and ProphetX's boards (12-28, Max: "Fix the other 3 things"):
// q2win, q3cov, q4tot, h2tt ... Kept out of GAME too, which the server also matches slips by.
const LATER = /^(q[234]|h2)(win|cov|tot|tt)$/;
const canon = s => CANON[s] || CANON[String(s || '').toLowerCase()] || null;
const statOf = L => { const s = String(L.stat || '').toLowerCase(), m = s.match(LATER); return canon(L.stat) || MINE[s] || (m ? m[1] + (m[2] === 'cov' ? 'cover' : m[2]) : null); };
const GAME = new Set(['tt', 'tot', 'cover', 'ml', 'h1cover', 'h1tot', 'h1ml', 'h1tt', 'q1win', 'q1cover', 'q1tot']);
const isGame = st => GAME.has(st) || /^(q[234]|h2)/.test(st || '');
// A first-half winner that is three-way: a tied half loses (12-8 review: it was read as the two-way moneyline, where a
// tie is no result, so the slip was void and not lost). "h1win" is both books' name: Novig's two-way first-half
// moneyline on the NFL boards and Kalshi's three-way winner (KXNBA1H, KXNFL1H). The three-way one is told by its
// Kalshi ticker, or by its words ("SAS wins 1H"; the two-way leg reads "SAS 1H moneyline").
// (12-22: a college one is filed as a plain moneyline, "MICH 1H winner" on KXNCAAMB1H-...: told the same way.)
const tieLoses = L => ['h1win', 'ml', 'win'].includes(String(L.stat || '').toLowerCase()) && (L.tie_loses === true || /^KX[A-Z0-9]*1H-/i.test(String(L.id || '')) || /\bwins 1H\b|\b1H winner\b/i.test(String(L.text || '')));
// a player's number for a stat (s: the line normalized by readGame)
const SUMS = { pts: ['pts'], reb: ['reb'], ast: ['ast'], tpm: ['tpm'], pra: ['pts', 'reb', 'ast'], pr: ['pts', 'reb'], pa: ['pts', 'ast'], ra: ['reb', 'ast'],
  stl: ['stl'], blk: ['blk'], stk: ['stl', 'blk'], att: ['att'], cmp: ['cmp'], pyds: ['pyds'], ptd: ['ptd'], car: ['car'], ryds: ['ryds'], rec: ['rec'], long: ['long'],
  yds: ['yds'], rry: ['ryds', 'yds'], td: ['rtd', 'rectd'], g: ['g'], sog: ['sog'], sv: ['sv'], int: ['int'] };
const gradable = legs => Array.isArray(legs) && legs.length > 0 && legs.every(L => L && statOf(L) && (isGame(statOf(L)) || statOf(L) === 'ftd' || statOf(L) === 'dd' || Number.isFinite(Number(L.line))));

// ESPN's box-score keys to the names above
const KEY = { minutes: 'min', points: 'pts', rebounds: 'reb', assists: 'ast', steals: 'stl', blocks: 'blk', 'threePointFieldGoalsMade-threePointFieldGoalsAttempted': 'tpm',
  'completions/passingAttempts': 'cmp/att', passingYards: 'pyds', passingTouchdowns: 'ptd', rushingAttempts: 'car', rushingYards: 'ryds', rushingTouchdowns: 'rtd',
  receptions: 'rec', receivingYards: 'yds', longReception: 'long', receivingTouchdowns: 'rectd', goals: 'g', shotsTotal: 'sog', timeOnIce: 'toi', saves: 'sv' };
const get = async u => { const r = await fetch(u, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error('ESPN answered ' + r.status); return r.json(); };
const GAMES = new Map();   // event id -> a finished game, read once
// A finished game whose players ESPN did not give (the request failed, or its answer had none) is not kept in GAMES
// (12-22: it was, so one failed request put every player slip of that game down as n/a until a restart). It is asked
// again, at most every 5 minutes, and a player's leg not found that day waits meanwhile; the game's score still stands
// for the game legs. Some games never have a box score (a small college's): given up once it is three days from the
// game's day and it has been asked here for three hours, and then it is read as before, with no players.
const SHORT = new Map();   // event id -> { first, last (ms, when it was asked), g: the game, its scores alone }
const SHORT_AGAIN = 5 * 60000, SHORT_DAYS = 3 * 86400000, SHORT_TRY = 3 * 3600000;
function teamOf(c) {
  const t = c.team || {};
  const ls = (c.linescores || []).map(l => Number(l.value ?? l.displayValue));
  return { abbr: nm(t.abbreviation), names: [t.displayName, t.shortDisplayName, t.location, t.name, t.nickname, t.abbreviation].filter(Boolean).map(nm),
    score: Number(c.score && typeof c.score === 'object' ? c.score.value : c.score), periods: ls, home: c.homeAway === 'home' };
}
// keep (liveGames.js): each player's name, ESPN id and headshot too, and the summary itself as `sm`; the grading keeps none of it.
// ask: false reads the scores alone. The game's `short`: no player of it was read; `failed`: the request itself failed.
async function readGame(lg, ev, ask, keep) {
  const comp = ev.competitions && ev.competitions[0], teams = ((comp && comp.competitors) || []).map(teamOf);
  const half = lg === 'cbb' ? 1 : lg === 'nhl' ? 1 : 2;   // first half: two quarters, a college half, a hockey first period
  for (const t of teams) t.h1 = t.periods.length >= half ? t.periods.slice(0, half).reduce((a, b) => a + b, 0) : null;
  // the first quarter, where the game has quarters (college basketball plays halves, hockey periods: none)
  for (const t of teams) t.q1 = !['cbb', 'nhl'].includes(lg) && t.periods.length >= 1 && Number.isFinite(t.periods[0]) ? t.periods[0] : null;
  // the later ones, where all four are there and every one, overtime with them, adds up to the final score (else none: a
  // line score missing its overtime would grade a second half short). The second half has the overtime in it, the fourth
  // quarter does not, as the r's were fitted (scripts/nfl_q1_td_correlations.py).
  if (!['cbb', 'nhl'].includes(lg)) for (const t of teams) {
    const p = t.periods;
    if (p.length < 4 || !p.every(Number.isFinite) || p.reduce((a, b) => a + b, 0) !== t.score) continue;
    Object.assign(t, { q2: p[1], q3: p[2], q4: p[3], h2: p.slice(2).reduce((a, b) => a + b, 0) });
  }
  const players = new Map();
  let sm = null, failed = false;
  if (ask) try { sm = await get(`${BASE}${SPORT[lg]}/summary?event=${ev.id}`); } catch (_) { failed = true; /* the scores alone */ }
  for (const team of (sm && sm.boxscore && sm.boxscore.players) || []) for (const grp of team.statistics || []) {
    const keys = grp.keys || [];
    for (const a of grp.athletes || []) {
      if (!a.athlete || !a.athlete.displayName) continue;
      const k = nm(a.athlete.displayName), s = players.get(k) || { played: false };
      if (keep) Object.assign(s, { name: a.athlete.displayName, id: String(a.athlete.id || ''), head: (a.athlete.headshot && a.athlete.headshot.href) || null });
      const st = a.stats || [];
      if (!a.didNotPlay && st.length) s.played = true;
      keys.forEach((key, i) => {
        // (a defender's interceptions come under the same key: only a passer's are thrown ones)
        const to = key === 'interceptions' ? (keys.includes('passingYards') ? 'int' : null) : KEY[key], v = String(st[i] ?? '');
        if (!to || v === '' || v === '--') return;
        if (to === 'cmp/att') { const [c, t] = v.split('/').map(Number); s.cmp = c; s.att = t; }
        else if (to === 'tpm') s.tpm = parseInt(v.split('-')[0], 10);
        else if (to === 'toi') s.min = Number(v.split(':')[0]) + Number(v.split(':')[1] || 0) / 60;
        else s[to] = Number(v);
      });
      if (lg === 'nhl') { s.pts = (s.g || 0) + (s.ast || 0); }
      players.set(k, s);
    }
  }
  const short = ![...players.values()].some(s => s.played);
  if (short) players.clear();   // (names with no numbers yet: they would read as players who did not play)
  // the team with the first touchdown, of either kind: '' where none was scored, null where ESPN gave no list of the scores
  const plays = sm && Array.isArray(sm.scoringPlays) ? sm.scoringPlays : null, isTd = p => /^TD$/i.test(((p.scoringType || {}).abbreviation) || '') || /touchdown/i.test(((p.scoringType || {}).name) || '');
  const td = plays && plays.find(p => p && isTd(p)), points = teams.reduce((a, t) => a + (t.score || 0), 0);
  const ftd = td ? nm((td.team || {}).abbreviation) || null : plays && (plays.length || !points) && plays.every(p => p && p.scoringType) ? '' : null;
  const out = { id: ev.id, teams, players, short, failed, ftd };
  return keep ? Object.assign(out, { sm }) : out;
}
// The day's games (Eastern yyyymmdd): { games: the finished ones, done: every game of the day is finished, short: a
// finished one's players are still to be read }
// Kept a minute: every slip of a day asked ESPN for the same scoreboard again, thousands of times a run (12-22).
const DAYS = new Map();   // lg|ymd -> { at, v: the answer on its way }
function day(lg, ymd) {
  const k = lg + '|' + ymd, had = DAYS.get(k);
  if (had && Date.now() - had.at < 60000) return had.v;
  const v = readDay(lg, ymd);
  if (DAYS.size > 60) DAYS.clear();
  DAYS.set(k, { at: Date.now(), v });
  v.catch(() => DAYS.delete(k));
  return v;
}
async function readDay(lg, ymd) {
  if (!SPORT[lg]) return { games: [], done: true };
  const events = new Map();
  let lost = null, read = 0;
  for (const more of MORE[lg] || ['']) {
    try { for (const ev of (await get(`${BASE}${SPORT[lg]}/scoreboard?dates=${ymd}${more}`)).events || []) if (!events.has(ev.id)) events.set(ev.id, ev); read++; } catch (e) { lost = e; }
  }
  if (!read) throw lost;
  const games = [], old = Date.now() - Date.UTC(ymd.slice(0, 4), ymd.slice(4, 6) - 1, ymd.slice(6, 8)) > SHORT_DAYS;
  let done = !lost, short = false, failed = 0;   // (one scoreboard not read: its games may be the slip's, so the slip waits)
  for (const ev of events.values()) {
    const fin = ev.status && ev.status.type && ev.status.type.completed;
    if (!fin) { done = false; continue; }
    let g = GAMES.get(ev.id);
    if (!g) {
      const had = SHORT.get(ev.id), now = Date.now();
      if (had && now - had.last < SHORT_AGAIN) g = had.g;
      else {
        // three failed in this read: ESPN is down, and each can take 20 seconds to say so. The rest wait for the next read.
        const ask = failed < 3;
        g = await readGame(lg, ev, ask);
        if (g.failed) failed++;
        if (!g.short || (old && ask && had && now - had.first > SHORT_TRY)) {
          SHORT.delete(ev.id); g.short = false;
          GAMES.set(ev.id, g); if (GAMES.size > 3000) GAMES.delete(GAMES.keys().next().value);
        } else if (ask) { SHORT.set(ev.id, { first: had ? had.first : now, last: Date.now(), g }); if (SHORT.size > 3000) SHORT.delete(SHORT.keys().next().value); }
      }
    }
    if (g.short) short = true;
    games.push(g);
  }
  return { games, done, short };
}
const ET_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });   // (one kept: making it is the slow part, and My bets asks a day for every bet)
const etDay = ms => ET_DAY.format(new Date(ms)).replace(/-/g, '');

// A game leg's team and line, off its text where it says them ("LAR +1.5 1H", "SAS -15.5", "KC moneyline",
// "NYG team total Under 19.5", "Lens win"), else off its team or who and its line.
function legTeam(L) {
  // ("Over 33.5 · UGA Team Total", 1-1: Pikkit's other wording, the line before the team)
  const t = String(L.text || '').trim().replace(/^(?:over|under)\s+\d+(?:\.\d+)?\s+·\s+(?=\S.*\bteam total$)/i, '').replace(/^[12]H\s+/i, '');
  let m = t.match(/^(.+?)\s+([+-]\d+(?:\.\d+)?)(?:\s+(?:[12]H|[1-4]Q))?(?:\s+spread)?$/i);
  if (m) return { team: m[1], line: Number(m[2]), fromText: true };
  // ("Over 16.5 · Team Total - IOWA", Pikkit's)
  m = t.match(/\bteam total\s*(?:points\s*)?-\s*(\S.*)$/i);
  if (m) return { team: m[1], line: Number(L.line), fromText: false };
  // ("DAL 1H team total Under 55.5", "NE 1H Over 7.5", "MICH 1H winner", 12-22: the team was read as "DAL 1H", or not at all)
  m = t.match(/^(.+?)\s+(?:1H\s+)?(?:moneyline|winner|wins?|ML)\b/i) || t.match(/^(.+?)\s+(?:1[HQ]\s+)?team total\b/i) || t.match(/^([^@]+?)\s+[12][HQ]\s+(?:Over|Under)\s+\d/i) || t.match(/^(.+?)\s+(?:U|O)\s+\d/);
  // ("IND Under 23.5 pts", 12-28: Polymarket's team total)
  m = m || t.match(/^([^@]+?)\s+(?:Over|Under)\s+\d+(?:\.\d+)?\s+pts$/i);
  if (m) return { team: m[1], line: Number(L.line), fromText: false };
  return { team: L.team || L.who || null, line: Number(L.line), fromText: false };
}
// The books' team codes that ESPN spells otherwise (Max, 12-5: four Kalshi "SAS @ DAL" tickets void, "a leg not
// found": ESPN's Spurs are "SA"). The professional leagues' alone: in college "UTA" is UT Arlington, and its slips of
// 12-13 were graded on Utah's game (12-28).
const ESPN_CODE = { sas: 'sa', nyk: 'ny', gsw: 'gs', nop: 'no', uta: 'utah', was: 'wsh', pho: 'phx',
  tbl: 'tb', njd: 'nj', sjs: 'sj', lak: 'la', jac: 'jax' };
const COLLEGE = new Set(['cbb', 'cfb']);
// How well a name is a team: 4 its own code, 3 its name, 2 its code as the books write it, 1 the start of a name, 0 not it.
const rank = (t, k, lg) => (!k ? 0 : t.abbr === k ? 4 : t.names.includes(k) ? 3 : !COLLEGE.has(lg) && ESPN_CODE[k] && t.abbr === ESPN_CODE[k] ? 2
  : k.length >= 4 && t.names.some(n => n.startsWith(k) || (n.length >= 4 && k.startsWith(n))) ? 1 : 0);
// The one with the most points, or null where two are level: never a guess.
const best = list => { let b = null, tie = false; for (const x of list) { if (!x.n) continue; if (!b || x.n > b.n) { b = x; tie = false; } else if (x.n === b.n) tie = true; } return tie ? null : b; };
// A slip's own game off its two teams ("UTA @ ARK", "IND vs TEN"): { g, a, b }, a the first team named, b the second.
// Both teams have to be in it (12-28, Max: "Fix all": the first team that fit was taken, one leg at a time, so "BUFF @ URI"
// was Colorado's Buffaloes for one leg and Rhode Island's game for the next). One team alone stands where ESPN has the
// other nowhere that day ("RMU @ IUPUI", 12-22), and then only by its code or name, or in a professional league.
const PAIR = /^(.+?)\s+(?:@|vs\.?)\s+(.+?)(?:\s+(?:1[HQ]\s+)?(?:Over|Under)\b.*)?$/i;
const pairKey = s => { const m = String(s || '').match(PAIR); return m && nm(m[1]) && nm(m[2]) ? [nm(m[1]), nm(m[2])] : null; };
function pairGame(games, lg, pair) {
  if (!pair) return null;
  const [A, B] = pair, both = [], one = [], other = [];
  for (const g of games) {
    const [x, y] = g.teams;
    if (!x || !y) continue;
    const xa = rank(x, A, lg), yb = rank(y, B, lg), xb = rank(x, B, lg), ya = rank(y, A, lg);
    if (xa && yb) both.push({ n: xa + yb, g, a: x, b: y });
    if (ya && xb) both.push({ n: ya + xb, g, a: y, b: x });
    one.push({ n: xa, g, a: x, b: y }, { n: ya, g, a: y, b: x });
    other.push({ n: xb, g, a: y, b: x }, { n: yb, g, a: x, b: y });
  }
  if (both.length) return best(both);
  const top = l => l.reduce((m, o) => Math.max(m, o.n), 0), a = top(one), b = top(other), need = COLLEGE.has(lg) ? 3 : 1;
  if (a >= 2 && b >= 2) return null;   // each in a game of its own: not one game
  return a > b ? (a >= need ? best(one) : null) : b > a ? (b >= need ? best(other) : null) : null;
}
// One team by itself, with no game named: a player's slip ("KC -3.5" on his row). His own game first, then the day's.
function teamGame(games, lg, name, own) {
  const k = nm(name), of = (l, need) => { const b = best(l.flatMap(g => g.teams.length === 2 ? g.teams.map((t, i) => ({ n: rank(t, k, lg), g, t, o: g.teams[1 - i] })) : [])); return b && b.n >= need ? b : null; };
  return (own && of([own], 1)) || of(games, COLLEGE.has(lg) ? 3 : 1);
}
const ou = (v, L) => { if (!Number.isFinite(v)) return { v: null, hit: null }; const line = Number(L.line), push = v === line; return { v, hit: push ? null : L.side === 'under' ? v < line : v > line, push: push || undefined }; };

async function got(lg, slip) {
  const legs = slip && slip.legs;
  if (!SPORT[lg] || !gradable(legs) || !slip.starts) return { wait: true, why: 'not a leg ESPN gives' };
  const { games, done, short } = await day(lg, etDay(slip.starts));
  const out = placeLegs(lg, slip, games);
  // (a finished game's players not read yet: a player's leg not found may be in it, so the slip waits; a game leg does not)
  if (out.some((g, i) => g === undefined && (!done || (short && !isGame(statOf(legs[i])))))) return { wait: true };
  if (out.every(g => g === undefined || g === null)) return { wait: !done, why: 'no leg found in a final game' };
  if (out.some(g => g && g.dnp)) return { got: out.map(g => g || null), dnp: true };
  return { got: out.map(g => g || null) };
}
// A slip's legs put to these games: one { v, hit, min?, push?, dnp? } a leg, undefined where no team or player of it is found.
// opt (liveGames.js, games still being played): own, the slip's game where it is known some other way; where, an array given each
// leg's { st, per, g, t, o, s, line } (its stat, period, game, team, the other team, the player's numbers, a spread's signed line).
function placeLegs(lg, slip, games, opt) {
  const legs = slip.legs, where = (opt && opt.where) || [];
  const pair = pairKey(slip.player), mine = pairGame(games, lg, pair);   // the slip's own game, where it names one
  const names = pair ? [] : String(slip.player || '').split(' + ').map(s => s.trim()).filter(s => s && !s.includes(' @ '));
  const parts = String(slip.label || '').split(' · ');
  const last = n => nm(String(n).split(' ').filter(w => !/^(jr|sr|ii|iii|iv)\.?$/i.test(w)).pop());
  const who = (L, i) => {
    if (L.who) return L.who;
    if (names.length === 1) return names[0];
    if (names.length > 1 && parts.length === legs.length) { const k = names.filter(n => nm(parts[i]).includes(last(n))); return k.length === 1 ? k[0] : null; }
    return null;
  };
  // A leg on another player that names him only by his last name in its text: a QB stack's "Rattler 22+ completions",
  // "Rudolph under 16 completions" on the receiver's row (12-7: those legs were read off the receiver, found nothing,
  // and the slip could only lose or be void, never win). He is found in the row's player's own game by that name.
  const other = (L, i) => {
    if (L.who || names.length !== 1) return null;
    const m = String(L.text || '').match(/^([A-Z][A-Za-z.'-]+(?:\s[A-Z][A-Za-z.'-]+)?)\s+(?:(?:under|over)\s+|[UO](?=\d))?\d/);   // ("Mahomes U245.5 PASS YDS" too, 12-22)
    if (!m || nm(m[1]) === last(names[0]) || nm(m[1]) === nm(names[0])) return null;
    const g = games.find(g => g.players.get(nm(names[0])));
    if (!g) return null;
    const ln = nm(m[1]), keys = SUMS[statOf(L)] || [];
    if (!ln) return null;   // ("Sr. U1.5 PASS TD", 12-28: no name, and every player's ends in it)
    const hits = [...g.players.entries()].filter(([k]) => k.endsWith(ln)).map(([, s]) => s);
    return hits.find(s => keys.some(k => Number.isFinite(s[k]))) || (hits.length === 1 ? hits[0] : null);
  };
  // the slip's game, for a total that does not name its teams
  let gameOf = mine ? mine.g : (names.length === 1 && games.find(g => g.players.get(nm(names[0])))) || (opt && opt.own) || null;
  // a leg's team, in the slip's own game and no other where the slip names one
  const sideOf = name => {
    if (!pair) return teamGame(games, lg, name, gameOf);
    if (!mine) return null;
    const k = nm(name);
    if (k === pair[0]) return { g: mine.g, t: mine.a, o: mine.b };
    if (k === pair[1]) return { g: mine.g, t: mine.b, o: mine.a };
    return teamGame([mine.g], lg, name, mine.g);
  };
  const perOf = L => { const st = statOf(L), t = String(L.text || ''); return /^(q[234]|h2)/.test(st) ? st.slice(0, 2) : st.startsWith('q1') ? 'q1' : st.startsWith('h1') || /\b1H\b/i.test(t) ? 'h1' : /\b1Q\b/i.test(t) ? 'q1' : null; };
  const out = legs.map((L, i) => {
    const st = statOf(L);
    if (st === 'ftd') {   // "CIN scores first TD"; its No wins with the other team's, and with none
      const m = String(L.text || '').match(/^(.+?)\s+scores?\s+(?:the\s+)?first\s+TD/i), h = m && sideOf(m[1]);
      if (h) where[i] = { st, per: null, g: h.g, t: h.t, o: h.o };
      if (!h || (h.g.short && h.g.ftd == null)) return undefined;
      if (h.g.ftd == null || (h.g.ftd && !h.g.teams.some(t => t.abbr === h.g.ftd))) return { v: null, hit: null };
      const his = h.g.ftd === h.t.abbr;
      return { v: his ? 1 : 0, hit: L.yes === false || L.side === 'under' ? !his : his };
    }
    if (!isGame(st)) {
      const p = who(L, i), s = other(L, i) || (p && games.map(g => g.players.get(nm(p))).find(Boolean));
      if (!s) return undefined;
      if (opt) where[i] = { st, per: null, g: games.find(g => [...g.players.values()].includes(s)), s };
      if (!s.played || (st === 'sv' && s.sv != null && !(s.min > 0))) return { v: null, hit: null, dnp: true };
      gameOf = gameOf || games.find(g => g.players.get(nm(p)));
      const min = Number.isFinite(s.min) ? Math.round(s.min * 10) / 10 : null;
      if (st === 'dd') { const tens = ['pts', 'reb', 'ast', 'stl', 'blk'].filter(k => s[k] >= 10).length; return { v: tens, hit: L.side === 'under' ? tens < 2 : tens >= 2, min }; }
      const v = SUMS[st].reduce((t, k) => t + (Number.isFinite(s[k]) ? s[k] : (['rtd', 'rectd', 'ryds', 'yds', 'rec', 'long', 'car', 'g'].includes(k) && s.played ? 0 : NaN)), 0);
      return Object.assign(ou(v, L), { min });
    }
    // a first half's leg filed under the full game's stat, its text saying so ("1H PFW -6.5" as a spread): the half
    // per: the leg's period ('h1', 'q1') or none; pts: a team's points in it (NaN where ESPN gave no line score for it)
    // (the words anywhere in it, 12-22: "MICH 1H ML" and "BYU 1H team total Over 10.5" were graded on the final score)
    const per = perOf(L);
    const h1 = !!per, base = /^(h[12]|q[1-4])/.test(st) ? st.slice(2) : st;
    const pts = t => (per ? (Number.isFinite(t[per]) ? t[per] : NaN) : t.score);
    if (base === 'tot') {
      const q = pair ? null : pairKey(L.text), g = q ? (pairGame(games, lg, q) || {}).g : gameOf;
      if (g) where[i] = { st, per, g };
      return g ? total(g) : undefined;
      function total(gm) { const v = gm.teams.reduce((a, t) => a + pts(t), 0); return ou(v, L); }
    }
    const lt = legTeam(L), hit = lt.team && sideOf(lt.team);
    if (!hit) return undefined;
    where[i] = { st, per, g: hit.g, t: hit.t, o: hit.o };
    gameOf = gameOf || hit.g;
    const me = pts(hit.t), them = pts(hit.o);
    if (!Number.isFinite(me) || !Number.isFinite(them)) return { v: null, hit: null };
    if (base === 'tt') return ou(me, L);
    const margin = me - them;
    // a three-way winner (a quarter's, Kalshi's first half): a tie loses. Its No wins on a tie.
    if (base === 'win' || (base === 'ml' && h1 && tieLoses(L))) return { v: margin, hit: L.yes === false ? margin <= 0 : margin > 0 };
    if (base === 'ml') return { v: margin, hit: margin === 0 ? null : margin > 0 };
    // a spread: the team's margin with its line; the line off the text where the text says it (side is then the text's)
    const line = lt.fromText ? lt.line : Number(L.line), m = margin + line;
    where[i].line = line;
    return { v: margin, hit: m === 0 ? null : lt.fromText || L.side !== 'under' ? m > 0 : m < 0, push: m === 0 || undefined };
  });
  // a total read before the slip's game was known: once more
  out.forEach((g, i) => { if (g === undefined && gameOf && !pairKey(legs[i].text) && /^(h[12]|q[1-4])?tot$/.test(statOf(legs[i]))) { const per = perOf(legs[i]); where[i] = { st: statOf(legs[i]), per, g: gameOf }; out[i] = ou(gameOf.teams.reduce((a, t) => a + (per ? (Number.isFinite(t[per]) ? t[per] : NaN) : t.score), 0), legs[i]); } });
  return out;
}
// A slip's result off its legs' numbers: 'won', 'lost', or null (a push, a leg not found, a player who did not play).
const resOf = list => (!Array.isArray(list) ? null : list.some(g => g && g.hit === false) ? 'lost' : list.every(g => g && g.hit === true) ? 'won' : null);
module.exports = { ESPN_CODE, SPORT, MORE, BASE, SUMS, statOf, isGame, tieLoses, rank, pairKey, pairGame, teamGame, readGame, placeLegs, GAME, CANON, got, gradable, canon, resOf, etDay, nm, legTeam };
