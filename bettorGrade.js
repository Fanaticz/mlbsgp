// A letter grade for a bettor, A+ to F, off the money alone (Max, 1-2: "think of a good way to grade bettors? A+ though F", "I'm not concerned with prices they get. I only care if they make
// money", "ROI% $$$$ Whale status"). Shown only: no price, FV, stake, label or alert reads it, and neither our FV nor the odds they got is in it.
//   Up: C- or better, by 50% dollars won, 30% whale (all they have staked), 20% ROI (pulled toward 0 with few finished parlays). It was 40, 20, 40
//   until Max, 1-2, of the first grades: "Profit and amount risk should go into it. Whale status". Down: D+ or worse, by how much of it and how many dollars.
//   Most of the profit from one win holds it down, a little from 70% of it on, to a B at most where it is all of it: one lucky parlay is not a record.
//   No grade: under 5 finished parlays ("New"), or one ID that bets like many people ("Shared"). Finished is over by any end, won, lost or cashed out: the count the page shows (1-2: "0 of 11" still said New).
'use strict';
const ENDED = 5, TOP = 10, PULL = 10;        // finished parlays for a grade, for an A+, and how hard a short record is pulled to an ROI of 0
const DAY = 1000, HOUR = 400;                // bets a day, or within an hour: no one person's
const ROI = [[0, 0], [0.15, 50], [0.35, 100]], WON = [[0, 0], [5000, 50], [50000, 100]], WHALE = [[1000, 0], [20000, 50], [100000, 100]];
const ROI_LOST = [[0, 0], [0.4, 100]], LOST = [[0, 0], [25000, 100]];
const ONE = [[0.7, 100], [1, 49]];           // the best win's share of the profit: what the whole can be at most
const UP = [[80, 'A+'], [68, 'A'], [58, 'A-'], [49, 'B+'], [41, 'B'], [33, 'B-'], [25, 'C+'], [16, 'C'], [-1, 'C-']], DOWN = [[55, 'F'], [40, 'D-'], [20, 'D'], [-1, 'D+']];
const ALL = UP.map(x => x[1]).concat(DOWN.map(x => x[1]).reverse());   // the best first
const lg = v => Math.log10(1 + Math.max(0, v) / 1000);   // dollars by their size: the step from $5k to $50k counts as much as the one from 0 to $5k
function along(x, P) {
  if (x <= P[0][0]) return P[0][1];
  for (let i = 1; i < P.length; i++) if (x <= P[i][0]) return P[i - 1][1] + (P[i][1] - P[i - 1][1]) * (x - P[i - 1][0]) / (P[i][0] - P[i - 1][0]);
  return P[P.length - 1][1];
}
const usd = (v, P) => along(lg(v), P.map(([x, y]) => [lg(x), y]));
// r: its totals (combo_ids.py: bets, staked, risked, profit, done, out, best); s: its score (bettor_fv.py: bot, and best, for the bets folded out of the totals); days: how long the recorder has run.
// {g: the letter, or "New" or "Shared"; n: finished parlays; at: its place for sorting, higher is better, none without a letter; p: the parts out of 100; cap: what holds it down; one: the share of the profit its best win made, with cap "one"}
function of(r, s, days) {
  if (!r) return null;
  const n = (r.done || 0) + (r.out || 0), best = Math.max(r.best || 0, (s && s.best) || 0), bot = (s && s.bot) || 0;
  if (r.bets / Math.max(1, days || 1) >= DAY || bot >= HOUR) return { g: 'Shared', n };
  if (n < ENDED || !(r.risked > 0)) return { g: 'New', n };
  const roi = r.profit / r.risked * n / (n + PULL), place = g => ALL.length - ALL.indexOf(g);
  if (r.profit <= 0) {
    const x = 0.5 * along(-roi, ROI_LOST) + 0.5 * usd(-r.profit, LOST), g = DOWN.find(c => x > c[0] || c[0] < 0)[1];
    return { g, n, at: place(g) * 1000 - Math.round(x) };
  }
  const p = { roi: Math.round(along(roi, ROI)), won: Math.round(usd(r.profit, WON)), whale: Math.round(usd(r.staked, WHALE)) };
  const full = 0.5 * usd(r.profit, WON) + 0.3 * usd(r.staked, WHALE) + 0.2 * along(roi, ROI), most = along(best / r.profit, ONE), x = Math.min(full, most), letter = v => UP.find(c => v > c[0])[1];
  let g = letter(x), cap = g !== letter(full) ? 'one' : '';
  if (n < TOP && g === 'A+') { g = 'A'; cap = 'few'; }
  return { g, n, at: place(g) * 1000 + Math.round(x), p, ...(cap ? { cap } : {}), ...(cap === 'one' ? { one: best / r.profit } : {}) };
}
module.exports = { of, ENDED, TOP, ALL };
