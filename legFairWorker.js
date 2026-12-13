// The three-leg joints, worked out off the server's own thread (legFair.js triWanted; server.js nvTriWarm).
// In: { id, jobs: [[key, legs, r's]] }. Out: { id, out: [[key, joint or null]] }. The sums are legFair.triSafe's own.
'use strict';
const { parentPort } = require('worker_threads');
const F = require('./legFair.js');
parentPort.on('message', m => {
  const out = [];
  for (const [key, ps, rs] of (m && m.jobs) || []) { let j = null; try { j = F.triSafe(ps, rs); } catch (_) { /* left for the server */ } out.push([key, j]); }
  parentPort.postMessage({ id: m && m.id, out });
});
