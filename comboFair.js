// A Kalshi or Polymarket parlay's fair chance off its legs' (Max, 12-31, the Parlays tab: "Can we add FV and EV% if we can"). Shown only.
// comboFair(c, legs, rOf): { p } or { why }, why there is none. c: the tracker's combo (title, tk, legs, misses; Polymarket's has its players' names in who). legs: combo_fv.py's.
// rOf(sport, a, b): the r of two legs of one game as a board has it (server.js: legFair.pairR), or null.
//   - every leg must have a fair; one without leaves the parlay without. No guess is put in its place.
//   - legs of different games are independent.
//   - a player's 4+ and 1+ of one stat are one leg, the harder one.
//   - two or three legs of one game are joined at the boards' own r; with no r, or with more legs than that, there is no
//     fair. Multiplied out they would read far off, mostly too long.
'use strict';
const LF = require('./legFair.js');
const PROT = /^-?KX[A-Z0-9]+PROT-/;
// a leg as the boards key it (legFair.js legKey), a player by his name in Kalshi's title: the feed's index has it run together ("jamalmurray")
const idOf = (L, who) => { const k = L.key ? L.key : L.player && who ? LF.legKey(L.sport, { stat: L.stat, line: L.line, pl: who }, { starts: L.starts }, 0) : ''; return k ? k + '#' + (L.key ? 'x' : L.side) : ''; };

function comboFair(c, legs, rOf, whys) {   // whys: combo_fv.py's "why", a leg's reason
  const tk = c.tk ? String(c.tk).split(',') : [];
  if (!tk.length || (c.legs && tk.length !== c.legs)) return { why: 'its legs are not read yet' };
  if (c.misses) return { why: 'it pays with a leg missed' };
  const out = tk.filter(t => !legs[t]), none = out.length, said_ = [...new Set(out.map(t => (whys || {})[t]).filter(Boolean))];
  if (none === tk.length && said_.length === 1 && said_[0] === 'a sport we don\'t price') return { why: 'we don\'t price this sport here' };
  if (none) return { why: `${none} of its ${tk.length} legs ${none > 1 ? 'have' : 'has'} no FV (${said_.join('; ') || 'a game on now, a sport we don\'t price, or no tight book'})` };
  // (Kalshi's player protection, a market of its own, KXNBAPTSPROT-...: pays in more cases than the plain leg our fair is for, so its FV read long and its EV% low; Max, 12-31: "Why twice")
  if (tk.some(t => PROT.test(t))) return { why: 'it has Kalshi\'s player protection, which pays in more cases than the plain bet our FV is for' };
  const said = String(c.title || '').split(/,(?=(?:yes|no) )/), games = new Map();
  for (let i = 0; i < tk.length; i++) {
    const t = tk[i], L = Object.assign({ who: c.who ? c.who[i] : ((said.length === tk.length && /^(?:yes|no) (.+?)(?:: \d+\+)?$/.exec(said[i])) || [])[1] }, legs[t]), G = games.get(L.game) || games.set(L.game, new Map()).get(L.game);
    const k = L.player ? [L.player, L.stat, L.side].join('|') : t, had = G.get(k);
    if (!had || (L.side === 'under' ? L.line < had.line : L.line > had.line)) G.set(k, L);
  }
  let p = 1;
  for (const G of games.values()) {
    const g = [...G.values()], ps = g.map(L => L.p);
    if (g.length === 1) { p *= ps[0]; continue; }
    if (g.length > 3) return { why: `${g.length} legs of one game` };
    const rs = [];
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
      const a = idOf(g[i], g[i].who), b = idOf(g[j], g[j].who), r = a && b ? rOf(g[i].sport, a, b) : null;
      if (r == null || !Number.isFinite(r)) return { why: 'two of its legs are in one game, and we have no r for them' };
      rs.push(r);
    }
    p *= g.length === 2 ? LF.joint(rs[0], ps[0], ps[1]) : LF.triSafe(ps, rs);
  }
  return p > 0 && p < 1 ? { p } : { why: 'no price came out' };
}
module.exports = comboFair;
