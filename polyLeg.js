// A parlay's legs as the pages say them: two rules both books' parlays share (Max, 1-1, of one parlay on Kalshi and on Polymarket: "Same bet. Different order", "3 say ML. Add all that detail").
// bowl(tk, text): Polymarket sells a playoff bowl twice: as the game (aec-cfb-byu-ga-2027-01-01, "Georgia ML") and as "Peach Bowl Winner" (tec-cfb-peach-2027-01-01-ga), whose words are the team
// alone. The day of the game and the five before it, both teams are set and it is that team's moneyline, so it is called that. Earlier a team may not get there: "Georgia wins Peach Bowl".
// inOrder(rows, of): the same legs in the same order on either book: by league, then by name. of(row) -> { text, lg }.
'use strict';
const BOWL = /^-?tec-cfb-(cotton|peach|rose|sugar|fiesta|orange)-(\d{4}-\d\d-\d\d)-[a-z0-9]+$/;
// The winner of a half or a quarter (atc-cfb-iowa-nd-2027-01-01-winner-1h-iowa) comes as the team alone too: "Iowa" beside "Notre Dame ML" read as the game (1-1). It is "Iowa 1H ML".
const PART = /^-?atc-.*-\d{4}-\d\d-\d\d-winner-([1-4][hqp]|[hqp][1-4])-/;
function bowl(tk, text, now = Date.now()) {
  const p = PART.exec(String(tk || ''));
  if (p && text && !/ (ML|[1-4][HQP])$/.test(text)) { const w = p[1].toUpperCase().replace(/^([HQP])(\d)$/, '$2$1'); return /^No: /.test(text) ? `${text.slice(4)} not to win ${w}` : `${text} ${w} ML`; }
  const m = BOWL.exec(String(tk || ''));
  if (!m || !text || / (ML|Bowl|to win)$/.test(text)) return text;
  const no = /^No: /.test(text), team = text.replace(/^No: /, '');
  if (Date.parse(m[2] + 'T00:00:00Z') - now > 5 * 86400000) return `${team} ${no ? 'does not win' : 'wins'} ${m[1][0].toUpperCase()}${m[1].slice(1)} Bowl`;
  return no ? `${team} not to win` : `${team} ML`;
}
const say = x => `${x.lg || ''}|${x.text || ''}`, inOrder = (rows, of = x => x) => rows.slice().sort((a, b) => { const x = say(of(a)), y = say(of(b)); return x < y ? -1 : x > y ? 1 : 0; });
module.exports = { bowl, inOrder };
