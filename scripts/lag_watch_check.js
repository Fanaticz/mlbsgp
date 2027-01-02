#!/usr/bin/env node
// lagWatch.js: a held server's log says which of our functions held it, nothing else is slowed or said, and the server goes on.
const assert = require('assert');
const out = [];
const w = require('../lagWatch.js')({ say: t => out.push(t) });
const wait = ms => new Promise(r => setTimeout(r, ms));
function held(ms) { const end = Date.now() + ms; let x = 0; while (Date.now() < end) x += Math.sqrt(x + 1); return x; }
function theSlowOne(secret) { const t = Date.now(); held(1500); return [secret, Date.now() - t]; }
const big = Array.from({ length: 200000 }, (_, i) => ({ i, s: 'x'.repeat(20) }));
function theBigAnswer() { const end = Date.now() + 1500; while (Date.now() < end) JSON.stringify(big); return 0; }
(async () => {
  await wait(800);
  held(300);
  await wait(600);
  assert.deepStrictEqual(out, []);
  console.log('ok   a server that answers, and one held for a third of a second, are not said');
  const [, ms] = theSlowOne('a-secret-value');
  await wait(600);
  const said = out.length;
  assert(said === 1 || said === 2, out.join('\n'));
  assert(/^\[lag\] held \d+ ms so far, in: held scripts\/lag_watch_check\.js:\d+ < theSlowOne scripts\/lag_watch_check\.js:\d+/.test(out[0]), out[0]);
  assert(!out[0].includes('secret') && ms < 1900, out[0] + ' ' + ms);
  console.log('ok   one held for 1.5 seconds says by which function, called from where, with no value in it, and goes on at once');
  theBigAnswer();
  await wait(600);
  const all = out.length;
  assert((all === said + 1 || all === said + 2) && out[said].includes('theBigAnswer scripts/lag_watch_check.js'), out.join('\n'));
  console.log('ok   and by who made a big answer, the time being in the making of it');
  await wait(900);
  assert.strictEqual(out.length, all);
  await w.stop();
  console.log('ok   a long wait is looked at again each half second, and nothing is said once it is over');
  console.log('ALL LAG WATCH CHECKS PASS');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
