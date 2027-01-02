'use strict';
// The score of a leg's game at a past moment, off ESPN's play-by-play (Max, 1-1, of a bettor who cashed out $16,018: "Info when they cashed out (what was the score or
// something) would be interesting"; "Trying to understand why they cashed out"). Shown in the cash-out alert (bettorViews.js cashOuts) and on a bettor's page beside the
// cash-out (server.js /api/bettors). Shown only: nothing is priced or graded off it.
//
//   at(legs, ts) -> ["BAL 10, CIN 17, Q3 4:11", ...]   legs: [{ tk }] (a leading "-" on tk is fine), ts: seconds. One line a game, in the legs' order.
//
// A Kalshi leg's ticker names its game: KXNFLGAME-26DEC31BALCIN-BAL is Dec 31, BAL at CIN. The game is the one on ESPN's scoreboard of that day whose two teams are
// those two, by abbreviation ("GSW" is ESPN's "GS": one may begin with the other). No game, or two that fit: no score for it, never a guess. A Polymarket leg names no
// game this way, so it has none. Every play of ESPN's carries the time it happened and the score: the last play at or before ts is the answer. A game not started by
// then has no line; one over by then says "final".
const BOX = require('./boxScores');
const BASE = 'https://site.web.api.espn.com/apis/site/v2/sports/';
const LG = [[/^KXNBA/, 'nba'], [/^KXWNBA/, 'wnba'], [/^KXNFL/, 'nfl'], [/^KXNHL/, 'nhl'], [/^KXNCAAM?B/, 'cbb'], [/^KXNCAAF/, 'cfb']];
const MORE = { wcbb: '&groups=50&limit=500', soccer: '&limit=500', cbb: '&groups=50&limit=500', cfb: '&groups=80&limit=500' };
const MON = { JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06', JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12' };
const SPORT = Object.assign({ soccer: 'soccer/all', wcbb: 'basketball/womens-college-basketball' }, BOX.SPORT);
const LIVE_MS = 30000, DAY_MS = 60000, KEEP = 60, KEEP_DAYS = 200;

// { lg, ymd, teams } of a Kalshi ticker, or null.
function gameOf(tk) {
  const p = String(tk || '').replace(/^-/, '').toUpperCase().split('-'), lg = (LG.find(x => x[0].test(p[0] || '')) || [])[1];
  const m = /^(\d\d)([A-Z]{3})(\d\d)([A-Z0-9]{4,})$/.exec(p[1] || '');
  return lg && m && MON[m[2]] ? { lg, ymd: '20' + m[1] + MON[m[2]] + m[3], teams: m[4] } : null;
}
const near = (k, e) => k.length >= 2 && e.length >= 2 && (k.startsWith(e) || e.startsWith(k));
const CODE = BOX.ESPN_CODE || {};   // (the ones that don't begin alike: WAS is ESPN's WSH, JAC its JAX)
const fit = (k, e) => near(k, e) || (CODE[k.toLowerCase()] || '').toUpperCase() === e;
// Is "BALCIN" these two teams, in either order?
function pair(teams, a, b) {
  for (let i = 2; i <= teams.length - 2; i++) { const x = teams.slice(0, i), y = teams.slice(i); if ((fit(x, a) && fit(y, b)) || (fit(x, b) && fit(y, a))) return true; }
  return false;
}

function make(o) {
  o = o || {};
  const get = o.get || (async u => { const r = await fetch(u, { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('ESPN answered ' + r.status); return r.json(); });
  const now = o.now || Date.now, DAYS = new Map(), GAMES = new Map();
  const memo = (M, k, ms, f) => {
    const had = M.get(k);
    if (had && (had.keep || now() - had.at < ms)) return had.v;
    const e = { at: now(), v: f(e2 => { e.keep = e2; }) };
    if (M.size >= (M === DAYS ? KEEP_DAYS : KEEP)) M.delete(M.keys().next().value);
    M.set(k, e); e.v.catch(() => M.delete(k));
    return e.v;
  };
  const day = (lg, ymd) => memo(DAYS, lg + ymd, DAY_MS, async keep => { const E = ((await get(`${BASE}${SPORT[lg]}/scoreboard?dates=${ymd}${MORE[lg] || ''}`)).events || []).map(ev => {
    const c = ((ev.competitions || [])[0] || {}).competitors || [], T = (ev.status && ev.status.type) || {}, off = T.state === 'post' && T.completed === false;   // (called off: no score)
    const of = h => { const x = c.find(x => x.homeAway === h) || {}, t = x.team || {}; return { k: String(t.abbreviation || '').toUpperCase(), names: [...new Set([t.shortDisplayName, t.location, t.displayName, t.name].filter(Boolean))], l: t.logo || '', s: x.score === undefined ? '' : String(x.score) }; };
    const a = of('away'), h = of('home');
    return { id: ev.id, away: a.k, home: h.k, a, h, t: Math.round(Date.parse(ev.date) / 1000) || 0, st: off || !/^(in|post)$/.test(T.state) ? 'pre' : T.state, d: off ? String(T.shortDetail || '') : /^(in|post)$/.test(T.state) ? String(T.shortDetail || T.detail || '') : '' };
  }).filter(e => e.away && e.home); if (E.length && E.every(e => e.st === 'post')) keep(true); return E; });   // (a day all played is read once)
  // board(lg, ymd) -> that day's games as last read, at once, and a new read behind it when that one is old (a minute): betGames.js, for the slips' scores. Nothing waits on ESPN.
  const LAST = new Map();
  function board(lg, ymd) {
    if (!SPORT[lg]) return [];
    const k = lg + ymd;
    day(lg, ymd).then(v => { if (LAST.size > KEEP_DAYS) LAST.delete(LAST.keys().next().value); LAST.set(k, v); }).catch(() => {});
    return LAST.get(k) || [];
  }
  // A game's plays, small: [seconds, away, home, period, clock], in time order; over: ESPN says it has ended (then it is read once).
  const plays = (lg, id) => memo(GAMES, id, LIVE_MS, async keep => {
    const j = await get(`${BASE}${BOX.SPORT[lg]}/summary?event=${id}`), d = j.drives || {};
    const all = (j.plays || []).concat(...(d.previous || []).concat(d.current || []).map(x => x.plays || []));
    const P = all.map(p => [Date.parse(p.wallclock) / 1000, Number(p.awayScore), Number(p.homeScore), (p.period || {}).number, (p.clock || {}).displayValue || ''])
      .filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2])).sort((a, b) => a[0] - b[0]);
    const st = ((((j.header || {}).competitions || [])[0] || {}).status || {}).type || {}, over = !!st.completed;
    if (over) keep(true);
    return { P, over };
  });
  // (ESPN's hockey clock counts up: "15:34" of the third is 4:26 to go, said as every other sport's)
  const clock = (lg, n, c) => { const m = lg === 'nhl' && /^(\d+):(\d\d)$/.exec(c || ''), s = m ? (n > 3 ? 300 : 1200) - 60 * m[1] - m[2] : -1; return s < 0 ? (m ? '' : c) : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const period = (lg, n) => !n ? '' : lg === 'cbb' ? (n <= 2 ? (n === 1 ? '1st half' : '2nd half') : 'OT') : lg === 'nhl' ? (n <= 3 ? 'P' + n : 'OT') : n <= 4 ? 'Q' + n : 'OT';

  async function one(g, ts) {
    const fits = (await day(g.lg, g.ymd)).filter(e => pair(g.teams, e.away, e.home));
    if (fits.length !== 1) return null;
    const e = fits[0], { P, over } = await plays(g.lg, e.id);
    let last = null; for (const p of P) { if (p[0] > ts) break; last = p; }
    if (!last) return null;   // (not started by then, or ESPN has no plays for it)
    const ended = over && last === P[P.length - 1];
    return `${e.away} ${last[1]}, ${e.home} ${last[2]}, ${ended ? 'final' : [period(g.lg, last[3]), clock(g.lg, last[3], last[4])].filter(Boolean).join(' ')}`.replace(/, $/, '');
  }
  // One line a game of the legs'. A game that can't be read has none; this never throws.
  async function at(legs, ts) {
    const seen = new Set(), out = [];
    for (const L of legs || []) {
      const g = gameOf(L && L.tk); if (!g || seen.has(g.lg + g.ymd + g.teams)) continue;
      seen.add(g.lg + g.ymd + g.teams);
      try { const s = await one(g, ts); if (s) out.push(s); } catch (_) {}
    }
    return out;
  }
  return { at, board };
}

module.exports = Object.assign(make(), { make, gameOf, pair });
