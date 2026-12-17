// Which way a fair value is moving (Max, 12-16, of a slip's page: "Do you think we should show a trend of what the FV
// is doing? Like if it's going up or down?"; after the mock-up, 12-17: "Sure. Let's do it").
//
// Nothing kept a leg's past fair: the minute's refresh writes over its last answer. Here the server keeps a short
// trail of every leg: its newest fair (legFair's index: the refresh's read, else a board's) every STEP seconds (300),
// for KEEP seconds (2 hours). The pages then say what a leg's chance was 30 minutes ago and what a slip's fair was an
// hour ago (server.js nvTrend). Shown only: no fair value, EV or stake is worked out from the trail.
//
// Kept as one list of times (ticks) and, a leg and side, its chance at each (null where it had no fresh read), so the
// file is small: 5,000 legs for two hours is under 2 MB.
'use strict';

const STEP = Math.max(30, Number(process.env.FV_TREND_STEP_S) || 300);
const KEEP = 2 * 3600;
const FRESH = 1200;   // a read older than this (seconds) is not the leg's fair now: no sample (LEG_STALE_S's 20 minutes)
const SIDES = ['over', 'under', 'x'];

function make() { return { ticks: [], legs: new Map() }; }

// One sample of every leg in the index (legFair.build / addReads: Map(key -> { side: { p, at } })) at nowS (seconds).
function sample(T, idx, nowS) {
  if (!T || !idx || !(nowS > 0)) return T;
  const n = T.ticks.length;
  T.ticks.push(Math.round(nowS));
  for (const [k, e] of idx) {
    if (!e) continue;
    for (const sd of SIDES) {
      const r = e[sd];
      if (!r || !(r.p > 0 && r.p < 1) || !(nowS - r.at <= FRESH)) continue;
      const id = k + '#' + sd;
      let a = T.legs.get(id);
      if (!a) { a = new Array(n).fill(null); T.legs.set(id, a); }
      a.push(Math.round(r.p * 10000) / 10000);
    }
  }
  trim(T, nowS);
  return T;
}
// Every leg's list as long as the ticks; the ticks older than KEEP dropped, and a leg with nothing left.
function trim(T, nowS) {
  let drop = 0;
  while (drop < T.ticks.length && nowS - T.ticks[drop] > KEEP + STEP) drop++;
  if (drop) T.ticks.splice(0, drop);
  const n = T.ticks.length;
  for (const [id, a] of T.legs) {
    if (drop) a.splice(0, drop);
    while (a.length < n) a.push(null);
    if (a.length > n) a.length = n;
    if (!a.some(v => v != null)) T.legs.delete(id);
  }
}
// The tick nearest to agoS seconds before nowS (its place in the lists), or -1 where none is within 0.6 of a step.
function tickAt(T, agoS, nowS) {
  const want = nowS - agoS;
  let best = -1, d = STEP * 0.6;
  for (let i = 0; i < T.ticks.length; i++) { const x = Math.abs(T.ticks[i] - want); if (x <= d) { d = x; best = i; } }
  return best;
}
// A leg's chance agoS seconds ago (id: key#side), or null.
function was(T, id, agoS, nowS) {
  const i = tickAt(T, agoS, nowS), a = i >= 0 ? T.legs.get(id) : null;
  return a && a[i] != null ? a[i] : null;
}
// Every leg as it was agoS seconds ago, as legFair.reprice reads an index: a slip priced with it is the slip an hour
// ago (the same sums as the live repricing). `at` is past any row's read, so every leg in it is taken.
function index(T, agoS, nowS) {
  const idx = new Map(), i = tickAt(T, agoS, nowS);
  if (i < 0) return idx;
  for (const [id, a] of T.legs) {
    if (a[i] == null) continue;
    const cut = id.lastIndexOf('#'), k = id.slice(0, cut), sd = id.slice(cut + 1), e = idx.get(k) || {};
    e[sd] = { p: a[i], at: Number.MAX_SAFE_INTEGER, board: 'trail' };
    idx.set(k, e);
  }
  return idx;
}

const dump = T => JSON.stringify({ v: 1, step: STEP, ticks: T.ticks, legs: Object.fromEntries(T.legs) });
// A kept file's trail (a redeploy), what is too old dropped. Anything unreadable: an empty trail.
function load(text, nowS) {
  const T = make();
  try {
    const o = JSON.parse(text);
    if (!o || o.v !== 1 || Number(o.step) !== STEP || !Array.isArray(o.ticks) || !o.legs) return T;
    T.ticks = o.ticks.map(Number);
    if (!T.ticks.every(t => t > 0)) return make();
    for (const [id, a] of Object.entries(o.legs)) if (Array.isArray(a)) T.legs.set(id, a.map(v => (v > 0 && v < 1 ? v : null)));
    trim(T, nowS);
  } catch (_) { return make(); }
  return T;
}

module.exports = { STEP, KEEP, FRESH, make, sample, tickAt, was, index, dump, load };
