// A parlay's legs as the pages say them: two rules both books' parlays share (Max, 1-1, of one parlay on Kalshi and on Polymarket: "Same bet. Different order", "3 say ML. Add all that detail").
// bowl(tk, text): Polymarket sells a playoff bowl twice: as the game (aec-cfb-byu-ga-2027-01-01, "Georgia ML") and as "Peach Bowl Winner" (tec-cfb-peach-2027-01-01-ga), whose words are the team
// alone. The day of the game and the five before it, both teams are set and it is that team's moneyline, so it is called that. Earlier a team may not get there: "Georgia wins Peach Bowl".
// inOrder(rows, of): the same legs in the same order on either book: by league, then by name. of(row) -> { text, lg }.
'use strict';
const BOWL = /^-?tec-cfb-(cotton|peach|rose|sugar|fiesta|orange)-(\d{4}-\d\d-\d\d)-[a-z0-9]+$/;
// What Polymarket's own words leave out and the market's name has (Max, 1-1, of four legs that each said "Georgia": "What is this"; they were the winner of each quarter):
//   atc-cfb-byu-ga-2027-01-01-winner-3q-ga   "Georgia"            -> Georgia 3Q ML (also -fh-det, a half without "winner")
//   tsc-cfb-byu-ga-2027-01-01-tt-ga-33pt5    "BYU/Georgia o33.5"  -> Georgia TT o33.5, one team's points and not the game's
//   astatc-nfl-was-jax-...-firsttd-jaydan    "Jayden Daniels"     -> Jayden Daniels first TD
const TEAMS = require('./public/utils/teamnames.js');
const PART = /^-?atc-([a-z0-9]+)-.*-\d{4}-\d\d-\d\d-(?:v\d+-)?(?:winner-)?(fh|sh|[1-4][hqp]|[hqp][1-4])-[a-z0-9]+$/;
const TT = /^-?tsc-[a-z0-9]+-([a-z0-9]+)-([a-z0-9]+)-\d{4}-\d\d-\d\d-(?:v\d+-)?ttg?[a-z0-9]*-([a-z0-9]+)-/;
const nick = (lg, t) => { const T = TEAMS[lg] || {}; for (const k in T) { const n = T[k].replace(/^\S+ /, ''); if (t === n || t.endsWith(' ' + n)) return n; } return t; };
function whole(tk, text) {
  let m, x;
  if ((m = PART.exec(tk)) && !/ (ML|[1-4][HQP])$/.test(text)) {
    const per = { FH: '1H', SH: '2H' }[m[2].toUpperCase()] || m[2].toUpperCase().replace(/^([HQP])(\d)$/, '$2$1'), team = nick(m[1], text.replace(/^No: /, ''));
    return /^No: /.test(text) ? `${team} not to win ${per}` : `${team} ${per} ML`;
  }
  const said = text.replace(/^90 minutes plus stoppage time of /, '');
  if ((m = TT.exec(tk)) && !/ TT /.test(said) && (x = /^([^/]+)\/(.+?) ((?:[1-4][HQP] )?)([ou][\d.]+)$/.exec(said)) && (m[3] === m[1] || m[3] === m[2])) return `${m[3] === m[1] ? x[1] : x[2]} ${x[3]}TT ${x[4]}`;
  if (/^-?astatc-.*-firsttd-/.test(tk) && !/ TD$/.test(text)) return text.replace(/^No: (.*)$/, '$1 not') + ' first TD';
  return said;
}
function bowl(tk, text, now = Date.now()) {
  if (text) text = whole(String(tk || ''), text);
  const m = BOWL.exec(String(tk || ''));
  if (!m || !text || / (ML|Bowl|to win)$/.test(text)) return text;
  const no = /^No: /.test(text), team = text.replace(/^No: /, '');
  if (Date.parse(m[2] + 'T00:00:00Z') - now > 5 * 86400000) return `${team} ${no ? 'does not win' : 'wins'} ${m[1][0].toUpperCase()}${m[1].slice(1)} Bowl`;
  return no ? `${team} not to win` : `${team} ML`;
}
const say = x => `${x.lg || ''}|${x.text || ''}`, inOrder = (rows, of = x => x) => rows.slice().sort((a, b) => { const x = say(of(a)), y = say(of(b)); return x < y ? -1 : x > y ? 1 : 0; });
module.exports = { bowl, inOrder };
