// Two small rules of server.js, run on their own (12-22), no server and no network:
//   - nvFeedRun: a live feed whose process can't be started, or stops, is asked for again, once a stop. A failed start sends
//     'error' and no 'exit', and the feed stayed off until the next deploy;
//   - nvBetFairId: a Polymarket bet's id on My bets is its combo's symbol (kept as `combo`), so its card finds its fair value now.
// Expected final line: "FEED RESTART CHECKS PASS"
'use strict';
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
let fails = 0;
const ok = (c, what) => { if (!c) fails++; console.log((c ? 'ok   ' : 'FAIL ') + what); };
const from = src.indexOf('function nvFeedRun('), to = src.indexOf('// BOOK TABLE END', from);
const idLine = (src.match(/^const nvBetFairId = .*$/m) || [])[0];
ok(from > 0 && to > from && idLine, 'both found in server.js');
const run = cmd => new Promise(done => {
  const F = { tag: 'test', proc: null, wait: 5, timer: null }, log = [];
  let again = 0;
  const go = new Function('nvPy', 'console', src.slice(from, to) + '\nreturn nvFeedRun;')(() => spawn(cmd[0], cmd.slice(1), { stdio: ['ignore', 'ignore', 'pipe'] }), { log: l => log.push(l) });
  go(F, 'x.py', process.env, () => { again++; });
  setTimeout(() => done({ F, again, log }), 700);
});
(async () => {
  const a = await run(['/no/such/python']), b = await run([process.execPath, '-e', 'process.exit(3)']);
  ok(a.again === 1 && a.F.proc === null, 'a feed that could not start is asked for again, once (' + a.log.join(' | ') + ')');
  ok(b.again === 1 && b.F.proc === null, 'a feed that stopped is asked for again, once (' + b.log.join(' | ') + ')');
  const id = new Function(idLine + ' return nvBetFairId;')();
  ok(id({ book: 'polymarket', combo: 'caoc-A', id: 'pb:caoc-A:1' }) === 'p:caoc-A', 'a Polymarket bet: by its combo');
  ok(id({ book: 'kalshi', ticker: 'KX-1' }) === 'k:KX-1' && id({ via: 'export', xid: 'q' }) === 'x:q' && id({ id: 'n:abc' }) === 'n:abc', 'a Kalshi bet, a Pikkit bet and a note as before');
  console.log(fails ? fails + ' FAILED' : 'FEED RESTART CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
