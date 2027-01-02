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
// The whale pages' words of a Polymarket leg, as Kalshi's legs are worded beside them (Max, 1-2, of having five agents use the pages and putting right what is wrong). Its slug says what its name leaves
// out: corners that read as goals ("BHA/MNU o6.5"), a race to 14 points that read as the moneyline ("Minnesota Vikings"), both teams to score with no game named, codes for clubs.
// Kept apart from bowl(), whose words My bets keeps its own bets by.
const CLUB = { epl: 'ars Arsenal|ast Aston Villa|bor Bournemouth|bre Brentford|bha Brighton|che Chelsea|cov Coventry|cry Crystal Palace|eve Everton|ful Fulham|hul Hull City|ips Ipswich Town|lee Leeds United|liv Liverpool|mnc Manchester City|mnu Manchester United|new Newcastle|not Nottingham Forest|sun Sunderland|tot Tottenham',
  lal: 'atm Atletico|esp Espanyol|fcb Barcelona|get Getafe|lev Levante UD|osa Osasuna|ray Vallecano|rma Real Madrid|rso Real Sociedad|val Valencia', lg1: 'asm Monaco|ogc Nice|olm Marseille|ren Stade Rennais|sbr Stade Brest 29|tro Troyes',
  sea: 'fio Fiorentina|fro Frosinone|laz Lazio|mil Milan|mon Monza|rom Roma|tor Torino|ven Venezia' };
const KNOWN = new Map();   // "epl/ars" -> Arsenal: these, and what a winner's leg has said since
for (const l in CLUB) for (const x of CLUB[l].split('|')) KNOWN.set(l + '/' + x.slice(0, 3), x.slice(4));
const SAME = { 'Brighton & Hove Albion': 'Brighton', 'Club Atlético de Madrid': 'Atletico', 'Club Atletico de Madrid': 'Atletico', 'Rayo Vallecano de Madrid': 'Vallecano', 'RCD Espanyol de Barcelona': 'Espanyol', 'Real Sociedad de Futbol': 'Real Sociedad', 'Coventry City': 'Coventry',
  Levante: 'Levante UD', 'Stade Brestois 29': 'Stade Brest 29', 'Olympique de Marseille': 'Marseille', 'ES Troyes': 'Troyes', 'Stade Rennais FC 1901': 'Stade Rennais', 'Frosinone Calcio': 'Frosinone', 'Newcastle United': 'Newcastle', 'Tottenham Hotspur': 'Tottenham' };
const COLLEGE = /^(cbb|cfb|wcbb|cwbb)$/, CLUBS = /^(epl|lal|lg1|fl1|sea|bun|eflch|spl|ucl|mls)$/;
const TAGS = [[/^(eflch)$/, 'EFL'], [/^(lg1|fl1)$/, 'Ligue 1'], [/^spl$/, 'Saudi'], [/^jpbl$/, 'B League'], [/^setkam/, 'Table tennis'], [/^itf/, 'ITF']];
const AP = /^-?([a-z]+)-([a-z0-9]+)-([a-z0-9]+)-([a-z0-9]+)-(\d{4})-\d\d-\d\d-?(.*)$/, STC = /^-?stc(nba|nfl|nhl|cbb|cfb)pr?-([a-z]+)-([a-z]+)-\d{4}-\d\d-\d\d-?(.*)$/;
const LONG = { 'three-pointers': '3PM', points: 'PTS', rebounds: 'REB', assists: 'AST', steals: 'STL', blocks: 'BLK', touchdowns: 'TD', receptions: 'REC', 'rushing yards': 'RUSH YDS', 'receiving yards': 'REC YDS', 'passing yards': 'PASS YDS', goals: 'G', 'shots on goal': 'SOG' };
// a team's name as Kalshi writes it: "FC Barcelona" Barcelona, "Ohio State" Ohio St., "Duke (W)" Duke, "Poling, Karl" Karl Poling
function named(lg, s) {
  if (CLUBS.test(lg)) { const t = s.replace(/^(AFC|ACF|AC|AS|SS|FC|CA|OGC) (?=\S)/, '').replace(/ (FC|CF|AFC|AC|UD)$/, ''); return SAME[s] || SAME[t] || t; }
  if (COLLEGE.test(lg)) return s.replace(/ \(W\)$/, '').replace(/ State$/, ' St.').replace(/^NM St\.$/, 'New Mexico St.');
  if (lg === 'utr') return s.replace(/^([^,]+), (.+)$/, '$2 $1');
  return s;
}
function teamOf(lg, code) {
  for (const k in TEAMS[lg] || {}) if (k.toLowerCase().split(' ').includes(code)) return TEAMS[lg][k].replace(/^\S+ /, '');
  return KNOWN.get(lg + '/' + code) || '';
}
function words(tk, text, now) {
  if (!text) return text;
  tk = String(tk || '');
  const no = tk[0] === '-' || /^No: /.test(text); let m = STC.exec(tk), x;
  if (m) return (x = /^(.+ )(\d+\+|U[\d.]+) (.+)$/.exec(text)) && LONG[x[3]] ? x[1] + x[2] + ' ' + LONG[x[3]] : text;
  if (/ the title$/.test(text) && /^-?tec-cfb-champ-/.test(tk)) return text;
  if (/^-?tec-cfb-champ-/.test(tk)) return text.replace(/^No: /, '') + (no ? ' not to win' : ' to win') + ' the title';
  if ((x = /^-?[a-z]+-[a-z]+-.*?\b(btc|eth|sol)\b/.exec(tk)) && /up or down/i.test(text)) return x[1].toUpperCase() + (no ? ' down' : ' up') + (/daily/i.test(text) ? ', daily' : '');
  const said = bowl(tk, text, now); m = AP.exec(tk);
  if (!m) return said;
  const [, kind, lg, a, h, , rest] = m, A = teamOf(lg, a), H = teamOf(lg, h), both = `${A || a.toUpperCase()}/${H || h.toUpperCase()}`, bare = said.replace(/^No: /, '');
  if (kind === 'astatc') {
    if ((x = /^cor-all-gt(\d+)pt5/.exec(rest))) return `${both} ${no ? 'U' + x[1] + '.5' : Number(x[1]) + 1 + '+'} corners`;
    if ((x = /^cor-([a-z]+)-gt(\d+)pt5/.exec(rest))) return `${teamOf(lg, x[1]) || x[1].toUpperCase()} ${no ? 'U' + x[2] + '.5' : Number(x[2]) + 1 + '+'} corners`;
    if (/^btts$/.test(rest)) return `${no ? 'No ' : ''}BTTS, ${both}`;
    if ((x = /(?:^|-)race(\d+)-([a-z]+)$/.exec(rest))) return `${teamOf(lg, x[2]) || bare}${no ? ' not' : ''} first to ${x[1]}`;
    if (/(?:^|-)ot$/.test(rest)) return `${both}${no ? ' no' : ''} overtime`;
    if ((x = /^g-[a-z0-9]+-gte(\d+)$/.exec(rest)) && !/\+|U\d/.test(bare)) return `${bare} ${no ? 'U' + (x[1] - 0.5) : x[1] + '+'} G`;
  }
  if (kind === 'atc') {
    const per = /(?:^|-)(fh|1h|h1)(?:-|$)/.test(rest) ? '1H ' : /(?:^|-)(sh|2h|h2)(?:-|$)/.test(rest) ? '2H ' : (x = /(?:^|-)([1-4])q(?:-|$)/.exec(rest)) ? x[1] + 'Q ' : '';
    if (/(^|-)(draw|tie)$/.test(rest)) return `${no ? 'No ' : ''}${per}tie, ${both}`;
    if ((x = /^reg-([a-z]+)$/.exec(rest)) && teamOf(lg, x[1])) return `${teamOf(lg, x[1])}${no ? ' not' : ''} ahead after regulation`;
  }
  if (kind === 'tsc') {
    if ((x = /^(?:first half of )?(.+?) ((?:[1-4][HQP] )?)TT ([ou][\d.]+)$/.exec(said))) { const c = (/^ttg?-([a-z0-9]+)/.exec(rest) || [])[1]; return `${(c && teamOf(lg, c)) || named(lg, x[1])} ${x[2]}TT ${x[3]}`; }
    if ((x = /^[^/]+\/.+? ((?:[1-4][HQP] )?)([ou][\d.]+)$/.exec(said))) { const two = /^([^/]+)\/(.+?) (?:[1-4][HQP] )?[ou][\d.]+$/.exec(said); return `${A || named(lg, two[1])}/${H || named(lg, two[2])} ${x[1]}${x[2]}`; }
  }
  if ((x = /^(.+?)( (?:[1-4][HQP] )?(?:ML|[+-][\d.]+|not to win.*))$/.exec(said))) {
    const t = named(lg, x[1]), c = kind === 'atc' && /^[a-z0-9]+$/.test(rest) ? rest : '';
    if (c && (CLUBS.test(lg) || COLLEGE.test(lg)) && KNOWN.size < 5000) KNOWN.set(lg + '/' + c, t);
    return t + x[2];
  }
  return said;
}
// its league, as Kalshi's legs have it: "stcnbap-dal-..." is the NBA's, not Dallas's
function tag(tk, lg) {
  const m = STC.exec(String(tk || '')), l = m ? m[1] : (/^-?[a-z]+-([a-z0-9]+)-/.exec(String(tk || '')) || [])[1] || '';
  return m ? l.toUpperCase() : /\b(btc|eth|sol)\b/.test(tk) ? 'Crypto' : (TAGS.find(x => x[0].test(l)) || [])[1] || lg || '';
}
const say = x => `${x.lg || ''}|${x.text || ''}`, inOrder = (rows, of = x => x) => rows.slice().sort((a, b) => { const x = say(of(a)), y = say(of(b)); return x < y ? -1 : x > y ? 1 : 0; });
module.exports = { bowl, words, tag, inOrder };
