#!/usr/bin/env node
// What held the server for 1 to 3 seconds (lagWatch.js's log, 1-2), each worked out in pieces or once: the same answer as the whole at once, and no long wait.
//   1. The ledger's file (server.js nvLedgerText). 2. The table of who holds the other side (bettorViews.js bothSides).
//   3. A row's markets as My bets looks for them (nvRowLegKey), and a player's name as every list has it (nvNorm). 4. The ledger to the database (scanDb.js syncBets).
// Expected final line: "ALL HELD SERVER CHECKS PASS"
const fs = require('fs'), path = require('path'), { performance } = require('perf_hooks');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const ok = (c, m) => { if (!c) { console.log('FAIL ' + m); process.exit(1); } console.log('ok   ' + m); };
const cut = (from, to) => { const a = SRC.indexOf(from), b = SRC.indexOf(to, a); if (a < 0 || b < 0) throw new Error('not in server.js: ' + from); return SRC.slice(a, b); };
// the longest the server would have been held while fn ran, in ms
async function longest(fn) { let max = 0, last = performance.now(), on = true; const beat = () => { const t = performance.now(); max = Math.max(max, t - last); last = t; if (on) setImmediate(beat); }; setImmediate(beat); const r = await fn(); on = false; max = Math.max(max, performance.now() - last); return [r, max]; }
(async () => {
  const pieces = cut('const NV_PIECE_MS', "app.get('/api/nba/novig-scan'");
  const text = new Function(pieces + cut('async function nvLedgerText', '// Written whole, to a second file') + 'return nvLedgerText;')();
  const bet = i => ({ id: 'b' + i, label: 'A "slip" ' + i, at: i, legs: Array.from({ length: 6 }, (_, j) => ({ text: 'Leg ' + j, stat: 'pts', line: j + 0.5, side: 'over', from: undefined })), row: { legs: Array.from({ length: 30 }, (_, j) => ({ id: 'KXNBAPTS-' + i + '-' + j, p: 0.5 })) } });
  const L = Object.create(null); for (let i = 0; i < 20000; i++) L['b' + i] = bet(i); L.gone = undefined;
  let t0 = performance.now(); const whole = JSON.stringify(L), at = performance.now() - t0;
  const [t1, ...ws] = await longest(() => text(L)); for (let i = 0; i < 3; i++) ws.push((await longest(() => text(L)))[1]); const w1 = Math.min(...ws);   // (the best of four: another program on the machine is not ours)
  ok(t1 === whole && await text(Object.create(null)) === '{}', '1. the same file to the letter, an empty one too');
  ok(w1 < Math.max(60, at * 0.6), `1. the longest wait ${Math.round(w1)} ms, ${Math.round(at)} at once`);
  const going = text(L); setImmediate(() => { delete L.b3; L.b19999 = Object.assign(bet(19999), { res: 'won' }); L.fresh = bet(-1); });
  const back = JSON.parse(await going); ok(!('b3' in back) && back.b19999.res === 'won' && back.fresh.id === 'b-1' && Object.keys(back).length === 20000, '1. a bet taken out, changed or added meanwhile is as it is at the end');

  const T = Math.floor(Date.now() / 1000), ids = Array.from({ length: 40 }, (_, i) => i.toString(16).padStart(16, '0'));
  const leg = (i, j) => { const g = (i * 7 + j * 13) % 60; return { tk: `KXNBAGAME-27JAN02G${g}-${(i + j) % 2 ? 'AAA' : 'BBB'}`, title: 'Team ' + (i + j) % 2 + ' of ' + g, no: (i + j) % 5 === 0, start: T + 3600 }; };
  const list = Array.from({ length: 12000 }, (_, i) => ({ book: 'kalshi', t: 'P' + i, misses: 0, start: T + 3600, bets: [{ id: ids[i % 3 ? i % 40 : 0], me: false, ts: T, k: 200, paid: 100 + i % 900, strong: 1 }], legs: [leg(i, 0), leg(i, 1), leg(i, 2)] }));
  const made = () => require('../bettorViews.js').create({ log: () => {}, ask: async (s, a) => s === 'combo_fv.py' ? { ready: false } : a[0] === '--open' ? { at: T, big_bet: 1000, parlays: JSON.parse(JSON.stringify(list)), poly: {} } : a[0] === '--put' ? {} : [],
    fair: () => ({ p: 0.5 }), rOf: () => () => null, legText: (b, x) => ({ text: x.title, lg: 'NBA' }), last: () => null, tell: async () => {} });
  const V = made(), W = made(); await V.tick(); await W.tick();
  W.S.open = W.S.open.slice();   // (its table is not of this list: made all at once, as it was)
  t0 = performance.now(); const once = W.bothSides(), t2 = performance.now() - t0; t0 = performance.now(); const kept = V.bothSides(), t3 = performance.now() - t0;
  const at2 = { at: 0, fvAt: 0 }, v1 = JSON.stringify(Object.assign(W.view(true), at2)); t0 = performance.now(); const v2 = JSON.stringify(Object.assign(V.view(true), at2)), t4 = performance.now() - t0;
  ok(v1 === v2 && JSON.parse(v1).legs.length > 20, `2. the same lists, Same legs made by the read or for the page (${Math.round(t4)} ms)`);
  const all = both => V.S.open.filter((_, i) => i % 7 === 0).map(c => both(c.book, c.t, c.bets[0].id, c.bets[0].paid, c.tk)), a = all(once), b = all(kept);
  ok(a.some(Boolean) && JSON.stringify(a) === JSON.stringify(b), `2. the same other sides (${a.filter(Boolean).length} of ${a.length} looked at)`);
  ok(t3 < 5 && t2 > t3, `2. ready when a page asks: ${t3.toFixed(1)} ms, ${Math.round(t2)} to make it then`);

  const K = new Function(cut('const nvLegKey = legs', '\nconst nvAgo = ') + 'return { nvRowLegKey, nvRowLegKeyOf };')();
  const row = { book: 'kalshi', legs: [{ id: 'KXB', yes: false }, { id: 'KXA' }] }, k1 = K.nvRowLegKey(row); row.legs = [{ id: 'KXC' }];
  ok(k1 === 'KXA:yes|KXB:no' && K.nvRowLegKey(row) === 'KXC:yes' && K.nvRowLegKey({ book: 'novig', legs: row.legs }) === '' && K.nvRowLegKey({ book: 'novig', kalshi_legs: row.legs }) === 'KXC:yes' && K.nvRowLegKey(null) === '', "3. a row's markets are kept, and made again for other legs");
  const N = new Function(cut('const NV_ALIAS', 'const nvLegSide') + 'return { nvNorm, nvNormOf };')(), names = ['P.J. Washington', 'PJ Washington Jr.', 'Nikola Jokić', 'Kevin Concepcion', '', 'De’Aaron Fox III', 'V'];
  ok(names.every(x => N.nvNorm(x) === N.nvNormOf(x) && N.nvNorm(x) === N.nvNorm(x)) && N.nvNorm(names[0]) === N.nvNorm(names[1]) && N.nvNorm(null) === '' && N.nvNorm(undefined) === '' && N.nvNorm(names[3]) === 'kcconcepcion', "3. a name's key is the one it was, the first time and after");

  const DB = fs.readFileSync(path.join(__dirname, '..', 'scanDb.js'), 'utf8'), a0 = DB.indexOf('const SENT = new Map()'), b0 = DB.indexOf('// Bets let go for good', a0), sent = []; let hold = 0;
  const S = new Function('pool', 'setTimeout', 'say', 'console', 'const on = true, init = async () => true;' + DB.slice(a0, b0) + 'return syncBets;')({ query: async (q, a) => { if (/^INSERT/.test(q)) { const p = JSON.parse(a[0]); await new Promise(d => global.setTimeout(d, hold)); sent.push(...p.map(x => x.data.v)); } } }, f => global.setTimeout(f, 2), (m, e) => { throw e; }, { log: () => {} });
  const one = { x: { id: 'x', v: 1 } }; hold = 60; S(one, () => '', 'owner'); await new Promise(d => setTimeout(d, 15)); one.x = { id: 'x', v: 2 }; hold = 0; S(one, () => '', 'owner2'); S(one, () => '', 'owner');
  await new Promise(d => setTimeout(d, 200)); ok(sent.filter(v => v === 1).length === 1 && sent[sent.length - 1] === 2, '4. a newer copy of a bet lands after the older one, never before');
  console.log('ALL HELD SERVER CHECKS PASS');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
