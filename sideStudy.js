// Overs against Unders through the day (12-23; Max: "Can you see if unders or overs are sharper early in morning??",
// then "Whatever helps make the tool better"): every prop line's fair value at a time of its game's day against its close,
// off the depth study's record (scanDb.sideStudyRows), bet or not. One market has both sides, so where the Over's chance
// falls the Under's rises: what this shows is which side the fair of that hour was too high on.
// GET /api/side-study; page: the end of public/calibration.html. Reads only, and nothing is priced off it.
'use strict';
const BANDS = ['under 35%', '35 to 50%', '50 to 65%', '65% and up'];
const MIN_DAYS = 5;   // fewer days than this: no verdict (a night's news moves a whole slate one way)
// rows: [{ h, day, stat, band, n, over, under, mv, up, down }], sums over the lines of that hour, day, stat and band.
// over, under: what a bet on that side at the hour's fair was worth at the close, less 1. mv: the Over's chance, close less then.
function line(k, rows) {
  const s = { k, n: 0, over: 0, under: 0, mv: 0, up: 0, down: 0 }, D = new Map();
  for (const r of rows) {
    for (const f of ['n', 'over', 'under', 'mv', 'up', 'down']) s[f] += Number(r[f]) || 0;
    const d = D.get(r.day) || { n: 0, mv: 0 };
    d.n += Number(r.n) || 0; d.mv += Number(r.mv) || 0; D.set(r.day, d);
  }
  const m = s.n ? s.mv / s.n : 0, G = D.size;
  // the average's error counted by day (a day's lines move together)
  const v = [...D.values()].reduce((a, d) => a + (d.mv - m * d.n) ** 2, 0) * (G > 1 ? G / (G - 1) : 0);
  const se = s.n ? Math.sqrt(v) / s.n : 0;
  const share = x => (s.n ? x / s.n : null);
  return { k, n: s.n, days: G, over: share(s.over), under: share(s.under), move: share(s.mv), up: share(s.up), down: share(s.down),
    z: G >= MIN_DAYS && se > 0 ? Math.round(m / se * 100) / 100 : null };
}
function sideStudy(rows) {
  const by = (list, f) => { const M = new Map(); for (const r of list) { const k = f(r); if (!M.has(k)) M.set(k, []); M.get(k).push(r); } return M; };
  const H = by(rows, r => Number(r.h)), hours = [...H.keys()].sort((a, b) => a - b), first = hours.length ? H.get(hours[0]) : [];
  const B = by(first, r => Number(r.band));
  return { byHour: hours.map(h => line(h, H.get(h))), first: hours.length ? hours[0] : null,
    byStat: [...by(first, r => r.stat)].map(([k, l]) => line(k, l)).sort((a, b) => b.n - a.n),
    byP: BANDS.map((k, i) => line(k, B.get(i) || [])).filter(l => l.n) };
}
module.exports = { sideStudy, line, BANDS, MIN_DAYS };
