// The game each leg of a parlay is on, for the slips of Whale Watcher (Max, 1-1: "let's redesign the slips to match the new Pikkit like tool going in and the other pages. logos. Etc."):
// its two teams, for their logos, its score off ESPN, and a player's ESPN id, for his picture. Shown only: nothing is priced, graded or alerted off it.
//
// create(o): o.names() -> Kalshi's own names of the teams by game (the tracker's: { "NCAAFGAME-27JAN01TEXWAKE": { TEX: "Texas", WAKE: "Wake Forest" } });
//   o.board(lg, "20270101") -> ESPN's games of that day as last read, at once (gameScore.js board); o.ids: { nba: { "paul george": "4251" } } (public/data/player_ids.json).
// put(rows) -> games: rows are [{ book, tk, leg }], tk with "-" before a No, leg the page's { text, lg, start }. Each leg gets g (its key in games), on ("a" or "h": the side it is on, where it is
//   on one) and head (["nba", id]), and games is { key: { lg, a: { k: code, n: name, s: score, l: ESPN's logo }, h: {...}, st: "pre" | "in" | "post", d: "Q3 4:11", t: its start } }; s, st and d only where ESPN has it.
// The books' codes name a game's two sides, the visitors first (soccer: the home side). A game whose two sides can't be told apart has none, never a guess: "ISLSU" is split only once a
// leg on one of the two, or Kalshi's names, says where.
'use strict';
const BOX = require('./boxScores'), TEAMS = require('./public/utils/teamnames.js');
const SOC = 'EPL|EFLCHAMPIONSHIP|LALIGA|LIGUE1|SERIEA|BUNDESLIGA|MLS|UCL|SAUDIPL|ALEAGUE|LIGAMX';
const KLG = [[/^KXNBA/, 'nba'], [/^KXWNBA/, 'wnba'], [/^KXNFL/, 'nfl'], [/^KXNHL/, 'nhl'], [/^KXNCAAMB/, 'cbb'], [/^KXNCAAWB/, 'wcbb'], [/^KXNCAAF/, 'cfb'], [new RegExp('^KX(' + SOC + ')'), 'soccer']];
const PLG = { nba: 'nba', wnba: 'wnba', nfl: 'nfl', nhl: 'nhl', cbb: 'cbb', wcbb: 'wcbb', cwbb: 'wcbb', cfb: 'cfb' }, PSOC = /^(EPL|EFL|La Liga|Ligue 1|Serie A|Bundesliga|MLS|UCL|Saudi|A-League|Liga MX)$/;
const MON = { JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06', JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12' };
const nick = {};   // league -> code -> "Celtics"
for (const L of ['nba', 'nfl', 'nhl']) { nick[L] = {}; for (const c of Object.keys(TEAMS[L] || {})) for (const k of c.split(' ')) nick[L][k] = TEAMS[L][c].replace(/^\S+ /, ''); }
// (each name's words are worked out once: a page's legs are each held against every game ESPN has that day)
const WORDS = new Map(), word = s => { const k = String(s || ''); let v = WORDS.get(k); if (v === undefined) { if (WORDS.size >= 20000) WORDS.clear(); WORDS.set(k, v = wordOf(k)); } return v; };
const wordOf = s => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(x => !/^(fc|cf|afc|sc|cd|club|de)$/.test(x)).map((x, i) => x === 'st' && i ? 'state' : x).join(' ');
// a team as a leg's words say it: "Wake Forest +3.5", "Celtics TT u130.5", "Brisbane not to win"
const teamIn = t => { const m = /^(.+?)(?: wins .*)?(?: (?:1H|2H|[1-4]Q|[1-3]P))? (?:ML|not to win.*|TT [ou][\d.]+|[+-][\d.]+)$/.exec(t); return m && !/\//.test(m[1]) ? m[1].replace(/ wins .*$/, '') : ''; };
const PLAYER = /^(.+?) (?:(?:1H|2H|[1-4]Q|[1-3]P) )?(?:U[\d.]+|\d+\+|(?:no )?(?:double|triple)-double)(?: |$)/;

// What a leg's ticker says: { id, lg, ymd, pair: "TEXWAKE" or [a, h], code: its own side, kind } or null
function parse(book, tk, leg) {
  const t = String(tk || '').replace(/^-/, ''), no = tk[0] === '-';
  if (book === 'poly') {
    const m = /^([a-z]+)-([a-z0-9]+)-([a-z0-9]+)-([a-z0-9]+)-(\d{4})-(\d\d)-(\d\d)(?:-([a-z0-9]+))?/.exec(t); if (!m || m[1] === 'tec') return null;
    const lg = PLG[m[2]] || (PSOC.test(leg.lg || '') ? 'soccer' : ''); if (!lg) return null;
    const a = m[3].toUpperCase(), h = m[4].toUpperCase(), c = (m[8] || '').toUpperCase(), on = m[1] === 'aec' || m[1] === 'asc' ? (no ? 'h' : 'a') : m[1] === 'atc' ? (c === a ? 'a' : c === h ? 'h' : '') : '';
    return { id: [lg, m[3], m[4], m[5] + m[6] + m[7]].join('-'), lg, ymd: m[5] + m[6] + m[7], pair: [a, h], on };
  }
  const p = t.toUpperCase().split('-'), lg = (KLG.find(x => x[0].test(p[0])) || [])[1], m = /^(\d\d)([A-Z]{3})(\d\d)(?:\d{4})?([A-Z]{4,})$/.exec(p[1] || '');
  if (!lg || !m || !MON[m[2]]) return null;
  const side = /(GAME|SPREAD|TEAMTOTAL|[12]H|[1-4]Q|[1-3]P)(PROT)?$/.test(p[0]), code = (p[2] || '').replace(/\d+$/, '');
  // (a No on a spread, or on a winner said as the other team's, is the other side's)
  const turned = no && side && !/TEAMTOTAL/.test(p[0]) && !/ not to win/.test(leg.text || '');
  return { id: [lg, p[1].toLowerCase()].join('-'), lg, ymd: '20' + m[1] + MON[m[2]] + m[3], pair: m[4], code: /^(TIE|DRAW|BTTS)$/.test(code) ? '' : code, side, turned, ev: p[1], ser: (/^KX([A-Z0-9]+?)(?:GAME|[12]H|[1-4]Q|SPREAD|TEAMTOTAL|TOTAL|BTTS)/.exec(p[0]) || [])[1] };
}
const split = (lg, s, code, side, N) => {
  const T = nick[lg], K = Object.keys(N || {});
  if (T) for (let i = 2; i <= 4; i++) if (T[s.slice(0, i)] && T[s.slice(i)]) return [s.slice(0, i), s.slice(i)];
  if (T) return null;
  for (const k of K) { const o = K.find(x => x !== k); if (o && k + o === s) return [k, o]; }
  if (side && code.length >= 2 && s.length - code.length >= 2) { const f = s.startsWith(code), l = s.endsWith(code); if (f !== l) return f ? [code, s.slice(code.length)] : [s.slice(0, -code.length), code]; }
  return lg === 'soccer' && s.length === 6 ? [s.slice(0, 3), s.slice(3)] : null;   // (Kalshi's codes of a club are three letters)
};
const fit = (k, e) => !!k && !!e && k.length >= 2 && e.length >= 2 && (k === e || k.startsWith(e) || e.startsWith(k));

function create(o) {
  const KNOW = new Map(), now = o.now || Date.now;   // a game's id -> { lg, ymd, pair, n: [names], at }: what one leg says of a game stands for every leg on it
  // ESPN's game: both sides by code or by name; by one side's whole name where the other can't be read. Two that fit: none.
  function espn(G) {
    const E = (o.board && o.board(G.lg, G.ymd)) || [], is = (e, i) => (G.n[i] && e.names.some(n => word(n) === word(G.n[i]))) || false;
    const both = E.filter(e => [[e.a, e.h], [e.h, e.a]].some(([x, y]) => (is(x, 0) || fit(G.pair[0], x.k)) && (is(y, 1) || fit(G.pair[1], y.k)))), one = both.length ? both : E.filter(e => [0, 1].some(i => is(e.a, i) || is(e.h, i)));
    return one.length === 1 ? one[0] : null;
  }
  function put(rows) {
    const names = (o.names && o.names()) || {}, P = rows.map(r => parse(r.book, r.tk, r.leg)), out = {};
    if (KNOW.size > 3000) for (const [k, v] of KNOW) if (now() - v.at > 3 * 86400000) KNOW.delete(k);
    P.forEach((p, i) => {   // the two sides first, off whichever leg says them
      if (!p) return;
      const G = KNOW.get(p.id) || KNOW.set(p.id, { lg: p.lg, ymd: p.ymd, pair: null, n: ['', ''], at: 0 }).get(p.id), N = p.ser && names[p.ser + 'GAME-' + p.ev]; G.at = now();
      if (!G.pair) G.pair = Array.isArray(p.pair) ? p.pair : split(p.lg, p.pair, p.code, p.side, N);
      if (!G.pair) return;
      if (p.on === undefined) { const j = p.side ? G.pair.indexOf(p.code) : -1; p.on = j < 0 ? '' : 'ah'[p.turned ? 1 - j : j]; }
      const said = teamIn(rows[i].leg.text || ''), two = /^([^/]+)\/(.+?) (?:(?:1H|2H|[1-4]Q|[1-3]P) )?[ou][\d.]+$/.exec(rows[i].leg.text || '');
      for (const j of [0, 1]) G.n[j] = (nick[p.lg] || {})[G.pair[j]] || (N && N[G.pair[j]]) || G.n[j];
      const learn = (j, n) => { if (!G.n[j] && n.toUpperCase() !== G.pair[j] && !/minutes/.test(n)) G.n[j] = n; };   // (a code is no name)
      if (said && p.on) learn(p.on === 'a' ? 0 : 1, said);
      if (two) { learn(0, two[1]); learn(1, two[2]); }
      if (rows[i].leg.lg === 'A-League') G.n = G.n.map(n => n === 'Newcastle' ? 'Newcastle Jets' : n);   // (not Newcastle United, whose crest it had: 1-2)
    });
    P.forEach((p, i) => {
      const L = rows[i].leg, who = (PLAYER.exec(L.text || '') || [])[1], ids = p && o.ids && o.ids[p.lg], id = who && ids && ids[word(who)];
      if (id) L.head = [p.lg, id];
      const G = p && KNOW.get(p.id); if (!G || !G.pair) return;
      if (!out[p.id]) {
        const g = out[p.id] = { lg: G.lg, a: { k: G.pair[0], n: G.n[0] }, h: { k: G.pair[1], n: G.n[1] } }, e = espn(G);
        if (e) {
          // (the books may have the two the other way round: soccer's home side is first)
          const same = x => fit(G.pair[0], x.k) || x.names.some(n => G.n[0] && word(n) === word(G.n[0])), flip = same(e.h) && !same(e.a) || (fit(G.pair[1], e.a.k) && !fit(G.pair[1], e.h.k)), [x, y] = flip ? [e.h, e.a] : [e.a, e.h];
          const add = (s, z) => { if (G.lg === 'cbb' || G.lg === 'cfb' || G.lg === 'soccer') s.k = z.k; s.n = s.n || z.names[0]; if (z.l) s.l = z.l; if (e.st !== 'pre') s.s = z.s; };
          add(g.a, x); add(g.h, y); g.st = e.st; if (e.d) g.d = e.d; if (e.t) { g.t = e.t; g.sure = 1; }
        }
      }
      const g = out[p.id]; if (!g.sure && L.start && !(g.t <= L.start)) g.t = L.start;   // (Kalshi has a total's start an hour after its winner's: the first one, where ESPN has none)
      L.g = p.id; if (p.on) L.on = p.on;
    });
    for (const g of Object.values(out)) delete g.sure;
    return out;
  }
  // The games known, for heldBets.js; and whether two codes of another book's are G's two teams: [the place of the first in G.pair, of the second], or null
  const one = (lg, x, y) => { const T = nick[lg]; return T ? !!T[x] && T[x] === T[y] : fit(x, y); };
  const same = (G, c) => { const [a, b] = c.map(x => String(x).toUpperCase()), P = G.pair, x = one(G.lg, a, P[0]) && one(G.lg, b, P[1]), y = one(G.lg, a, P[1]) && one(G.lg, b, P[0]); return x === y ? null : x ? [0, 1] : [1, 0]; };
  return { put, same, games: () => [...KNOW.values()].filter(G => G.pair) };
}
module.exports = { create, parse, teamIn, word };
