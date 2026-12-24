// BestBook's games asked and made small, off the server's own thread (bestBook.js: one game is 1 to 9 MB of JSON).
// In: { id, op: 'events' } or { id, op: 'lines', ids }. Out: { id, events, live }; for lines a { id, part: { ev, d or err } }
// a game as it comes, then { id }. A refusal (401, 403, 429) ends the job: { id, err, status, wait }. The key is in no message.
'use strict';
const { parentPort, workerData } = require('worker_threads');
const { shrink, BOOKS, TYPES } = require('./bestBook.js');
const Q = '?types=' + TYPES.join(',') + '&books=' + Object.keys(BOOKS).join(',');
const AT_ONCE = 3;   // games asked at a time (its limit: 300 asks, then 5 a second)
async function get(path) {
  let r;
  try { r = await fetch(workerData.url + path, { headers: { Authorization: 'Bearer ' + workerData.key }, signal: AbortSignal.timeout(30000) }); }
  catch (e) { throw new Error(e && e.name === 'TimeoutError' ? 'no answer in 30 s' : 'no connection' + (e && e.cause && e.cause.code ? ' (' + e.cause.code + ')' : '')); }
  if (!r.ok) { try { await r.body.cancel(); } catch (_) { /* nothing to drop */ } throw Object.assign(new Error('it answered ' + r.status), { status: r.status, wait: r.headers.get('retry-after') }); }
  return r.json();
}
parentPort.on('message', async m => {
  try {
    if (m.op === 'events') { const d = await get('/events'); return parentPort.postMessage({ id: m.id, events: d.events || [], live: d.live }); }
    const ids = (m.ids || []).slice(); let stop = null;
    const run = async () => {
      while (ids.length && !stop) {
        const ev = ids.shift();
        try {
          const d = await get('/events/' + encodeURIComponent(ev) + '/lines' + Q);
          parentPort.postMessage({ id: m.id, part: d.live === false ? { ev, err: 'the feed is stale' } : { ev, d: shrink(d) } });
        } catch (e) { if ([401, 403, 429].includes(e.status)) stop = e; else parentPort.postMessage({ id: m.id, part: { ev, err: e.message } }); }
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, run));
    parentPort.postMessage(stop ? { id: m.id, err: stop.message, status: stop.status, wait: stop.wait } : { id: m.id });
  } catch (e) { parentPort.postMessage({ id: m.id, err: e.message, status: e.status, wait: e.wait }); }
});
