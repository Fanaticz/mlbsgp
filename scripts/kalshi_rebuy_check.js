// Bet history's Kalshi dollars are the account's (Max, 12-17, Pikkit's 12-16 against Bet history's: "Not matching").
// A real server.js with the stand-in Python (scripts/fixtures/kalshi_group_stub.py) giving the account's settlements:
//   - a combo the ledger has once (an "I bet" note, $10 at 2x) that the account bought twice ($20 in): the note takes
//     the account's dollars, price and result (Max, 12-17: "Overwrite any odds and amount that match legs");
//   - a combo the ledger has twice (two notes, $10 each) that the account holds $30 of: the third buy kept outside the
//     tool, $10 in, its result the account's less the notes', dated by its own buy;
//   - the midnight read (Central time; here a time zone where it is midnight now) runs by itself;
//   - a combo held on both Yes and No (a hedge): kept outside the tool, the account's dollars in and out;
//   - a combo of the history alone: dated when it was bought (its first buy), not when it settled;
//   - a combo the ledger has at the account's own dollars: nothing more kept;
//   - two bets on one combo kept as voids at $0 before Kalshi's result was in (12-23: $499.93 of Max's, really lost): each
//     given Kalshi's result now; two on a combo that paid 40c a contract (a leg voided): each its part of it;
//   - a combo settled with no result yet: waited on; one whose legs can't be read: the one kept stays;
//   - Bet history's totals count a void that made or lost dollars, and not a plain refund;
//   - the Wife account's settlements (Max, 12-17: "Can you add wife's P&L to app? All in one view"): each kept outside
//     the tool as hers (acct 'wife'), her dollars, and the page told her name.
// Expected final line: "KALSHI REBUY CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kalshi-rebuy-'));
const PORT = require('./_port')(), SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const H = 3600000, now = Date.now(), s = t => Math.floor(t / 1000);
const legs = ev => [{ id: 'KXNBAPTS-26DEC16' + ev + '-P20', side: 'yes' }, { id: 'KXNBAAST-26DEC16' + ev + '-P5', side: 'yes' }];
const SETTLE = [
  { ticker: 'KXMVE-TWICE', title: 'twice', result: 'yes', yes: 40, no: 0, cost: 20, fees: 0, revenue: 40, at: s(now - 2 * H), legs: legs('AAABBB'), buys: [[s(now - 8 * H), 'yes', 20], [s(now - 6 * H), 'yes', 20]] },
  { ticker: 'KXMVE-THRICE', title: 'thrice', result: 'yes', yes: 60, no: 0, cost: 30, fees: 0, revenue: 60, at: s(now - 2 * H), legs: legs('KKKLLL'), buys: [[s(now - 8 * H), 'yes', 20], [s(now - 7 * H), 'yes', 20], [s(now - 6 * H), 'yes', 20]] },
  { ticker: 'KXMVE-HEDGE', title: 'hedge', result: 'no', yes: 10, no: 10, cost: 12, fees: 0, revenue: 0, at: s(now - 2 * H), legs: legs('CCCDDD'), buys: [[s(now - 9 * H), 'yes', 10], [s(now - 5 * H), 'no', 10]] },
  { ticker: 'KXMVE-HIST', title: 'history', result: 'no', yes: 10, no: 0, cost: 3, fees: 0, revenue: 0, at: s(now - 1 * H), legs: legs('EEEFFF'), buys: [[s(now - 30 * H), 'yes', 10]] },
  // sold before its game (nvKalshiSold closed it at what it sold for), the other side bought to get out of it: left as sold (12-22)
  { ticker: 'KXMVE-SOLD', title: 'sold', result: 'no', yes: 25, no: 25, cost: 24, fees: 0, revenue: 0, at: s(now - 2 * H), legs: legs('MMMNNN'), buys: [[s(now - 9 * H), 'yes', 25], [s(now - 5 * H), 'no', 25]] },
  { ticker: 'KXMVE-ONCE', title: 'once', result: 'yes', yes: 20, no: 0, cost: 10, fees: 0, revenue: 20, at: s(now - 2 * H), legs: legs('GGGHHH'), buys: [[s(now - 7 * H), 'yes', 20]] },
  { ticker: 'KXMVE-LATE', title: 'late', result: 'no', yes: 60, no: 0, cost: 30, fees: 0, revenue: 0, value: 0, at: s(now - 2 * H), legs: legs('OOOPPP') },
  { ticker: 'KXMVE-PART', title: 'part', result: 'scalar', yes: 60, no: 0, cost: 30, fees: 0, revenue: 24, value: 0.4, at: s(now - 2 * H), legs: legs('QQQRRR') },
  { ticker: 'KXMVE-WAIT', title: 'wait', result: '', yes: 10, no: 0, cost: 5, fees: 0, revenue: 0, at: s(now - 1 * H), legs: legs('SSSTTT') },
  { ticker: 'KXMVE-OLD', title: 'old', result: 'yes', yes: 10, no: 0, cost: 5, fees: 0, revenue: 10, at: s(now - 60 * 24 * H) },
];
fs.writeFileSync(path.join(dir, 'settle.json'), JSON.stringify(SETTLE));
fs.writeFileSync(path.join(dir, 'wife.json'), JSON.stringify([
  { ticker: 'KXMVE-HERS', title: 'hers', result: 'yes', yes: 30, no: 0, cost: 10, fees: 0.5, revenue: 30, at: s(now - 3 * H), legs: legs('IIIJJJ'), buys: [[s(now - 10 * H), 'yes', 30]] },
  { ticker: 'KXNBAPTS-26DEC16IIIJJJ-P25', title: 'single', result: 'no', yes: 10, no: 0, cost: 4, fees: 0, revenue: 0, at: s(now - 3 * H) }]));
const voided = (t, n, stake) => ({ ['kb:' + t + ':' + n]: { id: 'kb:' + t + ':' + n, via: 'button', book: 'kalshi', board: 'kalshinbaall', lg: 'nba', player: 'Kal Player', ticker: t, stake, x: 2, contracts: stake * 2,
  at: now - (9 - n) * H, starts: now - 4 * H, p0: 0.5, label: 'voided', legs: [], res: 'void', pnl: 0, settled: now - 2 * H, graded: 'kalshi' } });
fs.writeFileSync(path.join(dir, 'bet_ledger.json'), JSON.stringify({ ...voided('KXMVE-LATE', 1, 10), ...voided('KXMVE-LATE', 2, 20), ...voided('KXMVE-PART', 1, 10), ...voided('KXMVE-PART', 2, 20),
  'ks:KXMVE-OLD': { id: 'ks:KXMVE-OLD', via: 'history', book: 'kalshi', board: 'kalshinbaall', lg: 'nba', player: '', ticker: 'KXMVE-OLD', stake: 5, x: 2, contracts: 10, at: now - 61 * 24 * H, starts: null, p0: null, label: 'old',
    legs: [{ text: '20+ points', stat: 'pts', side: 'over', line: 19.5, p: null }, { text: '5+ assists', stat: 'ast', side: 'over', line: 4.5, p: null }], res: 'won', pnl: 5, settled: now - 60 * 24 * H, graded: 'kalshi' },
  'kb:KXMVE-SOLD:1': { id: 'kb:KXMVE-SOLD:1', via: 'button', book: 'kalshi', board: 'kalshinbaall', lg: 'nba', player: 'Kal Player', ticker: 'KXMVE-SOLD', stake: 12.5, x: 2, contracts: 25,
  at: now - 9 * H, starts: now - 4 * H, p0: 0.5, label: 'sold', legs: [], res: 'sold', pnl: -1.5, settled: now - 5 * H, graded: 'kalshi' } }));
fs.chmodSync(STUB, 0o755);
const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'), STUB_SECS: '1', STUB_SETTLE: path.join(dir, 'settle.json'), STUB_SETTLE_WIFE: path.join(dir, 'wife.json'), NV_NIGHT_TZ: (h => h === 0 ? 'Etc/GMT' : h <= 12 ? 'Etc/GMT+' + h : 'Etc/GMT-' + (24 - h))(new Date().getUTCHours()),
  KALSHI_WIFE_KEY_ID: 'WIFEKEY-1', KALSHI_WIFE_PRIVATE_KEY: 'wife pem', KALSHI_WIFE_NAME: 'Jess',
  NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', DATABASE_URL: '' });
for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'KALSHI_VAULT_KEY']) delete env[k];
const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
p.out = ''; p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
async function call(method, url, body) {
  const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) { j = { text: t }; }
  return { s: r.status, j };
}
(async () => {
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); break; } catch (_) { await sleep(200); } }
    const kn = (id, combo, stake, x, ago) => ({ id, board: 'kalshinbaall', key: 'kk-' + id, player: 'Kal Player', label: '20+ points · 5+ assists', stake, x, fair: 150, at: now - ago * H, starts: now - 4 * H, row: { combo } });
    let r = await call('POST', '/api/nba/bet-ledger', { notes: [kn('twice01', 'KXMVE-TWICE', 10, 2, 8), kn('once001', 'KXMVE-ONCE', 10, 2, 7), kn('thrice1', 'KXMVE-THRICE', 10, 2, 8), kn('thrice2', 'KXMVE-THRICE', 10, 2, 7)] });
    ok(r.s === 200 && r.j.changed === 4, 'two "I bet" notes on Kalshi combos kept (' + JSON.stringify(r.j).slice(0, 200) + ')');
    // (no page opened: the midnight read alone, 15 s after the start)
    let j = null;
    for (let i = 0; i < 60; i++) {
      j = (await call('GET', '/api/nba/bet-ledger' + (i ? '?q=' + i : ''))).j;
      const all = (j.bets || []).concat(j.others || []);
      if (all.some(b => b.id === 'ks+:KXMVE-THRICE') && all.some(b => b.id === 'ks:KXMVE-HIST') && all.some(b => b.id === 'kw:KXMVE-HERS')) break;
      await sleep(1000);
    }
    const all = (j.bets || []).concat(j.others || []), by = id => all.find(b => b.id === id);
    for (let i = 0; i < 30 && !/midnight Kalshi read/.test(p.out); i++) await sleep(1000);
    ok(/midnight Kalshi read \(/.test(p.out) && !/midnight Kalshi read failed/.test(p.out), 'the midnight read ran by itself');
    const tw = by('n:twice01');
    ok(tw && tw.stake === 20 && tw.x === 2 && tw.res === 'won' && tw.pnl === 20 && tw.stake0 === 10 && tw.graded === 'kalshi', 'the note on the combo bought twice takes the account\'s $20 in, 2x, +$20, its own $10 kept as stake0 (' + JSON.stringify(tw && { s: tw.stake, x: tw.x, p: tw.pnl, s0: tw.stake0 }) + ')');
    ok(!by('ks+:KXMVE-TWICE'), '... and nothing more kept for it');
    const rest = by('ks+:KXMVE-THRICE');
    ok(rest && rest.outside && rest.stake === 10 && rest.res === 'won' && rest.pnl === 10, 'two notes on a combo held three times: the third buy kept outside the tool, $10 in, won +$10 (' + JSON.stringify(rest && { s: rest.stake, r: rest.res, p: rest.pnl }) + ')');
    ok(rest && rest.at === (now - 6 * H) - ((now - 6 * H) % 1000), 'dated by its own buy, not the notes\' nor the settlement');
    const sum = all.filter(b => /THRICE|thrice/.test(b.id)).reduce((a, b) => [a[0] + b.stake, a[1] + b.pnl], [0, 0]);
    ok(sum[0] === 30 && sum[1] === 30, 'that combo on Bet history: $30 in, +$30, as the account has it');
    const hd = by('ks:KXMVE-HEDGE');
    ok(hd && hd.outside && hd.stake === 12 && hd.pnl === -2 && hd.res === 'lost' && hd.x === null, 'the hedge (Yes and No both) kept outside the tool: $12 in, -$2, the $10 Kalshi paid when it netted the two sides counted (' + JSON.stringify(hd && { s: hd.stake, p: hd.pnl, r: hd.res, o: hd.outside }) + ')');
    const hi = by('ks:KXMVE-HIST');
    ok(hi && hi.via === 'history' && hi.at === (now - 30 * H) - ((now - 30 * H) % 1000) && hi.settled === (now - H) - ((now - H) % 1000), 'the history\'s own combo dated when it was bought, its settlement kept apart');
    ok(rest && rest.settled === (now - 2 * H) - ((now - 2 * H) % 1000) && hd && hd.settled > 0 && by('kw:KXMVE-HERS') && by('kw:KXMVE-HERS').settled === (now - 3 * H) - ((now - 3 * H) % 1000), 'the ones kept outside the tool keep when Kalshi settled them (Bet history counts a settled bet on its day)');
    // Bet history's day for a bet (Max, 12-17: "Should be day settled"): the page's own rule, run on made-up bets
    const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'utils', 'track_history.js'), 'utf8'), m = src.match(/const dayAt = [^;]+;/);
    const dayAt = m && new Function(m[0] + ' return dayAt;')(), T = Date.UTC(2026, 11, 16, 1), D1 = 86400000;
    ok(dayAt && dayAt({ at: T - D1 }) === T - D1, 'an open bet: the day it was bought');
    ok(dayAt && dayAt({ at: T - D1, res: 'won', starts: T, settled: T + D1, graded: 'export' }) === T, 'a settled Pikkit bet bought the day before: its game\'s day, not when it was read');
    ok(dayAt && dayAt({ at: T - D1, res: 'lost', settled: T, via: 'history' }) === T && dayAt({ at: T - D1, res: 'lost', settled: T, src: 'kalshi', outside: 'x' }) === T, 'a Kalshi combo with no game time: when Kalshi settled it');
    ok(dayAt && dayAt({ at: T - D1, res: 'won', settled: T, graded: 'hand' }) === T - D1, 'a hand result with no game time: the day it was bought (its settled time is only when it was marked)');
    const sd = by('kb:KXMVE-SOLD:1');
    ok(sd && sd.res === 'sold' && sd.stake === 12.5 && sd.pnl === -1.5 && !by('ks+:KXMVE-SOLD'), 'a bet cashed out before its game stays sold, at what it sold for (' + JSON.stringify(sd && { s: sd.stake, p: sd.pnl, r: sd.res }) + ')');
    const L = [1, 2].map(n => by('kb:KXMVE-LATE:' + n)), P = [1, 2].map(n => by('kb:KXMVE-PART:' + n));
    ok(L.every(b => b && b.res === 'lost') && L[0].pnl === -10 && L[1].pnl === -20, 'two bets on a combo kept as voids at $0 that Kalshi settled No: both lost, -$10 and -$20 (' + JSON.stringify(L.map(b => b && [b.res, b.pnl])) + ')');
    ok(P.every(b => b && b.res === 'void') && P[0].pnl === -2 && P[1].pnl === -4, 'two on a combo that paid 40c a contract: void, -$2 and -$4 (' + JSON.stringify(P.map(b => b && [b.res, b.pnl])) + ')');
    ok(!all.some(b => /WAIT/.test(b.id)), 'a combo settled with no result yet: not kept till Kalshi says');
    const old = (j.bets || []).find(b => b.id === 'ks:KXMVE-OLD');
    ok(old && old.legs.length === 2 && old.pnl === 5, 'a kept combo whose legs could not be read this time stays, its legs too');
    const st = src.match(/const ev0 = [\s\S]*?function stats\(list\) \{[\s\S]*?\n\}/), T3 = st && new Function(st[0] + ' return stats;')()([{ stake: 10, x: 2, res: 'void', pnl: -4 }, { stake: 10, x: 2, res: 'void', pnl: 0 }, { stake: 10, x: 2, res: 'won', pnl: 10 }]);
    ok(T3 && T3.pnl === 6 && T3.sin === 20 && T3.w === 1 && T3.l === 0, 'Bet history\'s totals: a void that lost $4 counts, a refund does not, neither a win or a loss (' + JSON.stringify(T3 && [T3.pnl, T3.sin, T3.w, T3.l]) + ')');
    ok(by('n:once001') && !by('ks+:KXMVE-ONCE') && !by('ks:KXMVE-ONCE'), 'a combo the ledger has at the account\'s dollars: nothing more kept');
    const hers = by('kw:KXMVE-HERS'), single = by('kw:KXNBAPTS-26DEC16IIIJJJ-P25');
    ok(j.wife === 'Jess', 'the page is told the Wife account\'s name');
    ok(hers && hers.acct === 'wife' && hers.outside && hers.stake === 10.5 && hers.pnl === 19.5 && hers.res === 'won' && hers.lg === 'nba' && hers.at === (now - 10 * H) - ((now - 10 * H) % 1000), 'her combo kept as hers: $10.50 in, +$19.50, dated by its buy (' + JSON.stringify(hers && { a: hers.acct, s: hers.stake, p: hers.pnl, lg: hers.lg }) + ')');
    ok(single && single.stake === 4 && single.res === 'lost' && single.outside, 'her single is kept too (Max, 1-1: "bring in all plays")');
    ok(!(j.bets || []).some(b => b.acct === 'wife'), 'none of hers in the ledger itself (My bets, the boards)');
    const runs = fs.readFileSync(path.join(dir, 'stub.log'), 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(x => x.args.includes('--settlements'));
    ok(runs.some(x => x.account === 'spouse' && x.kid === 'WIFEKEY-1'), 'hers read on her own key');
    ok(/Kalshi combos bought again, the rest kept: .*THRICE \$10 won 10/.test(p.out), 'the log names the second buy');
  } catch (e) { fails++; console.log('FAIL ' + e.stack + '\n' + p.out.slice(-3000)); }
  p.kill('SIGKILL'); require('./_rmdir')(dir);
  console.log(fails ? fails + ' FAILED' : 'KALSHI REBUY CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
