// Which games the other books' prices are read ahead for (server.js nvPkLinesWarm), a league at a time.
// (Max, 12-9, a Thursday NBA game with no lines on a day with no NBA: "make a rule for NBA, if not games, look at
// next day. same for nfl. NFL can look for a week out. but if its on like monday, don't look at the next weeks
// games (thursday).")
// - NBA (and any league not named here): the games starting within 12 hours. With none, the next day that has games:
//   every game within 12 hours of the soonest one, up to 4 days out.
// - NFL: this week's games, Thursday's to Monday night's. The week ends the first Tuesday 10:00 UTC after the
//   soonest game, and nothing over 7 days out is read. On a Monday that leaves next Thursday's game out.
// until(lg, starts, now): the latest start (ms) read for the league, 0 for none. starts: the league's games' starts
// on the boards (ms; one not known, 0, is always read and is not counted here).
const H = 3600 * 1000;
const SOON = 12 * H, NBA_FAR = 4 * 24 * H, NFL_FAR = 7 * 24 * H;
function weekEnd(at) {   // the first Tuesday 10:00 UTC after `at`
  const d = new Date(at);
  d.setUTCHours(10, 0, 0, 0);
  while (d.getUTCDay() !== 2 || d.getTime() <= at) d.setUTCDate(d.getUTCDate() + 1);
  return d.getTime();
}
function until(lg, starts, now) {
  const ahead = (starts || []).map(Number).filter(t => t > now).sort((a, b) => a - b);
  if (!ahead.length) return 0;
  const first = ahead[0];
  if (lg === 'nfl') return first > now + NFL_FAR ? 0 : Math.min(weekEnd(first), now + NFL_FAR);
  if (first <= now + SOON) return now + SOON;
  return first > now + NBA_FAR ? 0 : first + SOON;
}
module.exports = { until, weekEnd, SOON };
