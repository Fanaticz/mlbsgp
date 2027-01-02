// Whale Watcher's legs as Novig's own outcomes, for the Bet on Novig button (Max, 1-2: "Can we have a bet on novig button where it opens it up in Novig?"). A link to Novig's app carries its outcome ids
// and opens its slip with those legs in it; the bet itself is made there. Kalshi and Polymarket say a leg by a ticker, Novig by a game and a market, so each leg is looked up in Novig's public
// catalog: the game by its two teams and its day, then the market by its type, its line and its side. The button is only for a parlay with every leg found. One that could be two things, or that
// pays by another rule on Novig (a first-half winner: a tied half loses on Kalshi and is no bet on Novig), is not found. Never a guess: a wrong leg would be a wrong bet.
// create({ get(path) -> JSON, norm(name) -> a player's key, now }) -> { find(legs, games) -> { ids } or { miss: [words] } }
//   legs: [{ text, lg, start, day: "270102", g, on }], g and on and games as betGames.js put() makes them.
'use strict';
const { teamIn } = require('./betGames.js');
const LG = { nba: 'NBA', nfl: 'NFL', nhl: 'NHL', cbb: 'NCAAB', wcbb: 'NCAAWB', cfb: 'NCAAF', wnba: 'WNBA' };
const SOC = { EPL: 'EPL', 'La Liga': 'La Liga', 'Serie A': 'Serie A', 'Ligue 1': 'Ligue 1', Bundesliga: 'Bundesliga', MLS: 'MLS', UCL: 'Champions League' };
const STAT = { PTS: 'POINTS', REB: 'REBOUNDS', AST: 'ASSISTS', '3PM': 'THREE_POINTERS_MADE', PRA: 'POINTS_REBOUNDS_ASSISTS', 'PTS+REB': 'POINTS_REBOUNDS', 'PTS+AST': 'POINTS_ASSISTS', 'REB+AST': 'REBOUNDS_ASSISTS', STL: 'STEALS', BLK: 'BLOCKS', 'STL+BLK': 'STEALS_BLOCKS',
  G: 'PLAYER_GOALS', SOG: 'SHOTS_ON_GOAL', TD: 'TOUCHDOWNS', REC: 'RECEPTIONS', 'REC YDS': 'RECEIVING_YARDS', 'RUSH YDS': 'RUSHING_YARDS', 'PASS YDS': 'PASSING_YARDS', 'PASS TD': 'PASSING_TOUCHDOWNS', 'PASS ATT': 'PASSING_ATTEMPTS', CMP: 'PASSING_COMPLETIONS',
  CAR: 'RUSHING_ATTEMPTS', 'RUSH+REC YDS': 'RUSHING_AND_RECEIVING_YARDS', 'LONG REC': 'LONGEST_RECEPTION' };
const PLAYS = /^(nba|wnba|nfl|nhl|cbb|wcbb|cfb)$/, LINES = ['MONEY', 'SPREAD', 'TOTAL', 'TEAM_TOTAL', 'SPREAD_1H', 'TOTAL_1H', 'TEAM_TOTAL_1H'];
const SLINES = ['MONEYLINE_3_WAY_WIN', 'MONEYLINE_3_WAY_DRAW', 'BOTH_TEAMS_TO_SCORE', 'SPREAD', 'TOTAL', 'TEAM_TOTAL', 'SPREAD_1H', 'TOTAL_1H', 'TEAM_TOTAL_1H', 'TOTAL_CORNERS', 'TEAM_TOTAL_CORNERS'];
// a team by its words. The names the books write in two ways, as Novig writes them
const plain = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['\u2019.]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const ALSO = { 'nc state': 'north carolina state', uconn: 'connecticut', pitt: 'pittsburgh', 'ar pine bluff': 'arkansas pine bluff', 'e illinois': 'eastern illinois', 'n colorado': 'northern colorado', 'sc state': 'south carolina state', liu: 'long island university',
  umass: 'massachusetts', 'miami fl': 'miami florida', 'miami oh': 'miami ohio', 'nicholls state': 'nicholls', american: 'american university', penn: 'pennsylvania', 'southern miss': 'southern mississippi', 'app state': 'appalachian state', hawai: 'hawaii', fiu: 'florida international',
  fau: 'florida atlantic', fgcu: 'florida gulf coast', etsu: 'east tennessee state', 'siue': 'siu edwardsville', seattle: 'seattle u', queens: 'queens university', 'boston u': 'boston university', 'sam houston': 'sam houston state', 'louisiana lafayette': 'louisiana', csun: 'cal state northridge',
  'bethune cookman': 'bethune cookman', 'loyola md': 'loyola maryland', 'loyola chi': 'loyola chicago', 'umes': 'maryland eastern shore', 'se missouri state': 'southeast missouri state', 'se louisiana': 'southeastern louisiana', 'detroit': 'detroit mercy',
  psg: 'paris saint germain', inter: 'fc internazionale milano', 'man utd': 'manchester united', 'man city': 'manchester city', spurs: 'tottenham hotspur', wolves: 'wolverhampton wanderers', lyon: 'olympique lyonnais', brest: 'stade brestois 29', 'stade brest 29': 'stade brestois 29', auxerre: 'association jeunesse auxerroise' };
const team = s => { const t = plain(s).split(' ').map((w, i) => w === 'st' && i ? 'state' : w).join(' '); return ALSO[t] || t; };
const CLUB = /^(fc|cf|afc|sc|ac|as|ss|ssc|us|rc|ca|club|de|the)$/, words = s => team(s).split(' ').filter(w => !CLUB.test(w));
const ET = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }).replace(/-/g, '').slice(2);

// Is this name (ours) this team (Novig's)? 2: to the letter; 1: every word of ours is in its name; 0: no
function isTeam(lg, ours, theirs) {
  if (!ours || !theirs) return 0;
  const a = team(ours), b = team(theirs); if (a === b) return 2;
  if (lg === 'nba' || lg === 'nfl' || lg === 'nhl' || lg === 'wnba') return b.endsWith(' ' + a) ? 2 : 0;
  if (lg !== 'soccer') return 0;   // (a college: "Texas" is in "Texas Tech")
  const x = words(ours), y = words(theirs); return !x.length ? 0 : x.join(' ') === y.join(' ') ? 2 : x.every(w => y.includes(w)) ? 1 : 0;
}

// A leg's words as a market: { type, side: "h"|"a"|"OVER"|"UNDER"|"YES"|"NO", line, who: "h"|"a" } or null
function market(L, soc) {
  const t = String(L.text || ''), on = L.on, per = / 1H (?=[+-]?[\d]|TT |[ou]\d)/.test(t) ? '_1H' : ''; let m;
  if (/ (2H|[1-4]Q|[1-3]P) /.test(t) || (/ 1H\b/.test(t) && !per)) return null;
  if (soc) {
    if (/^BTTS, |^Both Teams To Score$/.test(t)) return { type: 'BOTH_TEAMS_TO_SCORE', side: 'YES' };
    if (/^No BTTS, /.test(t)) return { type: 'BOTH_TEAMS_TO_SCORE', side: 'NO' };
    if (/^No tie, /.test(t)) return { type: 'MONEYLINE_3_WAY_DRAW', side: 'NO' };
    if (/^Tie, /.test(t)) return { type: 'MONEYLINE_3_WAY_DRAW', side: 'YES' };
    if ((m = /^(.+) (?:(\d+)\+|U([\d.]+)) corners$/.exec(t))) { const two = /\//.test(m[1]); return !two && !on ? null : { type: two ? 'TOTAL_CORNERS' : 'TEAM_TOTAL_CORNERS', side: m[2] ? 'OVER' : 'UNDER', line: m[2] ? m[2] - 0.5 : +m[3], who: two ? undefined : on }; }
    if (/ not to win$/.test(t)) return on ? { type: 'MONEYLINE_3_WAY_WIN', side: 'NO', who: on } : null;
  }
  if ((m = /^[^/]+\/.+ ([ou])([\d.]+)$/.exec(t))) return { type: 'TOTAL' + per, side: m[1] === 'o' ? 'OVER' : 'UNDER', line: +m[2] };
  if ((m = / TT ([ou])([\d.]+)$/.exec(t))) return on ? { type: 'TEAM_TOTAL' + per, side: m[1] === 'o' ? 'OVER' : 'UNDER', line: +m[2], who: on } : null;
  if ((m = /^([+-][\d.]+) vs |\s([+-][\d.]+)$/.exec(t))) return on ? { type: 'SPREAD' + per, side: on, line: +(m[1] || m[2]) } : null;
  if (/ ML$/.test(t) && !/ wins /.test(t)) return on ? (soc ? { type: 'MONEYLINE_3_WAY_WIN', side: 'YES', who: on } : { type: 'MONEY', side: on }) : null;
  return null;
}
function prop(L) {
  const t = String(L.text || ''); let m = /^(.+) (no )?(double|triple)-double$/.exec(t);
  if (m) return { name: m[1], type: m[3] === 'double' ? 'DOUBLE_DOUBLE' : 'TRIPLE_DOUBLE', side: m[2] ? 'UNDER' : 'OVER', line: 0.5 };
  m = /^([^/]+?) (?:(\d+)\+|U([\d.]+)) ([A-Z0-9+ ]+)$/.exec(t);
  return m && STAT[m[4]] && !/ (1H|2H|[1-4]Q|[1-3]P)$/.test(m[1]) ? { name: m[1], type: STAT[m[4]], side: m[2] ? 'OVER' : 'UNDER', line: m[2] ? m[2] - 0.5 : +m[3] } : null;
}

function create(o) {
  const now = o.now || Date.now, KEEP = 10 * 60000, C = new Map();
  // one read a league and list, kept ten minutes; two asks at once share it. A read that failed is not kept
  function read(path) {
    const h = C.get(path); if (h && now() - h.at < KEEP) return h.p;
    if (C.size > 60) for (const [k, v] of C) if (now() - v.at >= KEEP) C.delete(k);
    const p = (async () => { let out = [], after = ''; for (let i = 0; i < 6; i++) { const j = await o.get(path + (after ? '&after=' + encodeURIComponent(after) : '')); if (!j || !Array.isArray(j.items)) throw new Error('no list'); out = out.concat(j.items); if (!(after = j.next)) return out; } return out; })();
    C.set(path, { at: now(), p }); p.catch(() => C.delete(path));
    return p;
  }
  const events = () => read('events?limit=5000');
  const markets = async (lg, types) => { const l = await read(`markets?league=${encodeURIComponent(lg)}&marketType=${types.join(',')}&limit=5000`); return l.filter(m => m.status === 'OPEN'); };
  const open = e => /^OPEN/.test(e.status);

  // Novig's event of a game, and which of its sides is our "a": { e, a: "AWAY" | "HOME" }, or null
  function eventOf(E, lg, nlg, g, day) {
    const fit = E.filter(e => open(e) && e.league === nlg && Math.abs(Date.UTC(2000 + +day.slice(0, 2), day.slice(2, 4) - 1, +day.slice(4)) - Date.UTC(2000 + +ET(e.startsTs).slice(0, 2), ET(e.startsTs).slice(2, 4) - 1, +ET(e.startsTs).slice(4))) <= (lg === 'soccer' ? 86400000 : 0)).map(e => {
      const [x, y] = e.description.split(' @ '); if (!y) return null;
      const s = (p, q) => { const i = isTeam(lg, g.a.n, p), j = isTeam(lg, g.h.n, q); return i && j ? i + j : i === 2 || j === 2 ? 1 : 0; }, a = s(x, y), h = s(y, x);
      return a === h ? null : { e, a: a > h ? 'AWAY' : 'HOME', s: Math.max(a, h) };
    }).filter(Boolean).sort((p, q) => q.s - p.s);
    return !fit.length || (fit[1] && (fit[1].s === fit[0].s || fit[0].s === 1)) ? null : fit[0];
  }
  const flip = s => (s === 'HOME' ? 'AWAY' : 'HOME'), sideOf = (ev, on) => (on === 'a' ? ev.a : flip(ev.a));
  const nameOn = (ev, side) => ev.e.description.split(' @ ')[side === 'AWAY' ? 0 : 1];
  const only = l => (l.length === 1 ? l[0] : null);

  async function leg(L, games, E) {
    const g = L.g && games[L.g], lg = g ? g.lg : '', day = String(L.day || '');
    if (/^(ATP|WTA)$/.test(L.lg)) {   // tennis: one player's whole name, in a match of these days
      const m = /^(.+) (ML|to win set 1)$/.exec(L.text || ''); if (!m || / wins /.test(m[1]) || !(L.start > 0)) return null;
      const n = plain(m[1]), hit = only(E.filter(e => open(e) && e.league === L.lg && Math.abs(e.startsTs / 1000 - L.start) < 1.5 * 86400).map(e => { const [a, h] = e.description.split(' @ ').map(plain); return { e, side: a === n ? 'AWAY' : h === n || (h || '').startsWith(n + ' ') ? 'HOME' : '' }; }).filter(x => x.side));
      if (!hit) return null;
      const mk = only((await markets(L.lg, ['MONEY', 'FIRST_SET_MONEYLINE'])).filter(x => x.eventId === hit.e.eventId && x.marketType === (m[2] === 'ML' ? 'MONEY' : 'FIRST_SET_MONEYLINE')));
      return mk && only(mk.outcomes.filter(x => x.side === hit.side));
    }
    const nlg = lg === 'soccer' ? SOC[L.lg] : LG[lg]; if (!g || !nlg || !/^\d{6}$/.test(day)) return null;
    const ev = eventOf(E, lg, nlg, g, day); if (!ev) return null;
    const p = PLAYS.test(lg) && prop(L);
    if (p) { const k = o.norm(p.name), mk = only((await markets(nlg, [p.type])).filter(x => x.eventId === ev.e.eventId && x.marketType === p.type && Number(x.strike) === p.line && x.description.endsWith(` ${p.type}`) && o.norm(x.description.slice(0, -p.type.length - 1).replace(/ [\d.]+$/, '')) === k)); return mk && only(mk.outcomes.filter(x => x.side === p.side)); }
    const w = market(L, lg === 'soccer'); if (!w) return null;
    // (the words name the team too: they have to agree with the side)
    const said = teamIn(L.text || '').replace(/ 1H$/, ''), on = L.on; if (said && on && team(said) === team(g[on === 'a' ? 'h' : 'a'].n)) return null;
    const M = (await markets(nlg, lg === 'soccer' ? SLINES : LINES)).filter(x => x.eventId === ev.e.eventId);
    let l = M.filter(x => x.marketType === w.type);
    if (w.who) {   // one team's own market: by the team's id on Novig, or by its name as the game has it
      const s = sideOf(ev, w.who), id = M.filter(x => x.marketType === 'SPREAD').flatMap(x => x.outcomes).filter(x => x.side === s).map(x => x.subjectId)[0], nm = nameOn(ev, s) + ' ';
      l = l.filter(x => (x.outcomes[0].subjectId && id ? x.outcomes[0].subjectId === id : x.description.startsWith(nm)));
    }
    if (/^SPREAD/.test(w.type)) { const s = sideOf(ev, w.side), at = l.flatMap(x => x.outcomes).filter(x => x.side === s && +(/([+-][\d.]+)$/.exec(x.name) || [])[1] === w.line); return only(at); }
    if (w.line !== undefined) l = l.filter(x => Number(x.strike) === w.line);
    const mk = only(l); return mk && only(mk.outcomes.filter(x => x.side === (w.side === 'a' || w.side === 'h' ? sideOf(ev, w.side) : w.side)));
  }
  async function find(legs, games) {
    const E = await events(), at = await Promise.all(legs.map(L => leg(L, games || {}, E))), miss = legs.filter((L, i) => !at[i] || !/^[0-9a-f-]{36}$/i.test(at[i].outcomeId)).map(L => L.text);
    const ids = at.map(x => x && x.outcomeId);
    return miss.length ? { miss } : new Set(ids).size < ids.length ? { miss: ['two of its legs as one'] } : { ids };
  }
  return { find, leg, eventOf };
}
module.exports = { create, market, prop, isTeam };
