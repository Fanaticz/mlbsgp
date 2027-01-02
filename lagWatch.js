// What was the server doing when it was held? The "[lag]" line said that it was, never by what (1-1: twenty a day were left after the board reads were cut up,
// and the log could not say which code it was). A second thread looks at a clock the server moves four times a second. When it has stood still for
// `after` ms, the thread stops the server for an instant (V8's own debugger), reads which functions it is in, and lets it go on. Nothing is attached until then, and it is let go after.
// Only names, files and lines are read: no value of a variable, so no key or bet can be in the line.
const { Worker, isMainThread, workerData } = require('worker_threads');
const path = require('path');

if (isMainThread) {
  module.exports = function lagWatch({ after = 700, every = 250, say } = {}) {
    const beat = new Int32Array(new SharedArrayBuffer(4));
    const tick = setInterval(() => { Atomics.add(beat, 0, 1); }, every); tick.unref();
    const w = new Worker(__filename, { workerData: { beat, after, every, root: __dirname }, execArgv: [] });
    w.on('message', t => (say || console.log)(t));
    w.on('error', e => console.log('[lag] the watch ended: ' + String(e && e.message).slice(0, 200)));
    w.unref();
    return { stop: () => { clearInterval(tick); return w.terminate(); } };
  };
} else if (workerData && workerData.beat) {
  const { Session } = require('inspector');
  const { parentPort } = require('worker_threads');
  const { beat, after, every, root } = workerData;
  let was = Atomics.load(beat, 0), since = Date.now(), told = Infinity, busy = false;   // (told: how long it must have stood before it is looked at again, half a second on: one look names one moment of a long wait. Not before the first beat)
  const look = () => {
    busy = true;
    const s = new Session();
    const done = () => { clearTimeout(give); try { s.disconnect(); } catch (_) { /* gone */ } busy = false; };
    const give = setTimeout(done, 5000);
    const url = new Map();
    try { s.connectToMainThread(); } catch (_) { return done(); }
    s.on('Debugger.scriptParsed', m => url.set(m.params.scriptId, m.params.url));
    s.on('Debugger.paused', m => {
      const held = Date.now() - since, still = Atomics.load(beat, 0) === was;
      const at = m.params.callFrames.map(f => {
        const u = String(f.url || url.get(f.location.scriptId) || '').replace(/^file:\/\//, '');
        return { fn: f.functionName || '(no name)', own: u.startsWith(root) && !u.includes('node_modules'), at: u.startsWith('node:') ? u : path.relative(root, u) + ':' + (f.location.lineNumber + 1) };
      });
      s.post('Debugger.resume', () => done());
      if (!still) return;   // it was over by the time it answered
      const own = at.filter(x => x.own).slice(0, 10), top = at[0];
      const list = (own.includes(top) || !top ? [] : [top]).concat(own);
      parentPort.postMessage(`[lag] held ${held} ms so far, in: ` + (list.length ? list.map(x => `${x.fn} ${x.at}`).join(' < ') : 'nothing of ours'));
    });
    s.post('Debugger.enable');
    s.post('Debugger.pause');
  };
  setInterval(() => {
    const n = Atomics.load(beat, 0), now = Date.now();
    if (n !== was) { was = n; since = now; told = false; } else if (!busy && now - since > (told ? told : after)) { told = now - since + 500; look(); }
  }, Math.min(100, every));
}
