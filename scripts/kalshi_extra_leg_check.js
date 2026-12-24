// A Kalshi combo of a board's slip and a leg from another game (Max, 12-16: the Heat +1.5 1H and Over 118.5 1H slip,
// fair +255, bought as a 3-pick combo with the Rockets to win added because Kalshi needed it: "I had to add dummy line.
// Price it out", then "I want the app to match it. So I don't bet it again").
// server.js nvKposSplit (the combo's slip on the boards, the other game's legs apart), nvKposOnSlip (the position as the
// pages match it: its slip's markets), nvKlegWords, nvXtraFair (the other leg's fair: a board's read of the same market,
// else Kalshi's book, kept before its game starts), lifted out with vm; the pages' match is the row's leg key.
// Then a real server.js with the stand-in for every Python script (scripts/fixtures/kalshi_group_stub.py): the slip on a
// Kalshi board, the 3-leg combo on the account; My bets prices it, and the positions the pages read hold it on the slip.
// No network, no real key. Expected final line: "ALL EXTRA LEG CHECKS PASS"
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const a = src.indexOf('// A Kalshi combo of a board\'s slip and legs from other games'), b = src.indexOf('async function nvOpenBets(', a);
const k0 = src.indexOf('const NV_KSTAT = '), k1 = src.indexOf('\n', src.indexOf('KXNHLGOAL', k0));
const l0 = src.indexOf('const nvLegKey = '), l1 = src.indexOf('const nvAgo = ', l0);
const fm = fs.readFileSync(path.join(__dirname, '..', 'public', 'utils', 'fmt.js'), 'utf8').match(/const legKey = [^\n]+/);
ok(a > 0 && b > a && k0 > 0 && l0 > 0 && l1 > l0 && fm, 'the functions found in server.js and utils/fmt.js');
const BOARDS = new Map(), asked = [];
let pyAnswer = null;
const ctx = { NV_KLINE: { KXNBASPREAD: 'spread', KXNBAGAME: 'moneyline' }, NV_BOARDS: BOARDS, NV_KALSHI_PY: 'scan_kalshi.py', nvLegSport: () => null, nvLegIdx: () => new Map(), LEG_FAIR: {},
  nvPyAsk: (argv, o, done) => { asked.push(o.input); done({ r: pyAnswer(o.input) }); }, Object, Map, Set, Number, String, Array, Math, Date, Promise, JSON };
vm.createContext(ctx);
vm.runInContext(src.slice(k0, k1) + '\n' + src.slice(l0, l1) + '\n' + src.slice(a, b) + '\n' + fm[0] +
  '\nthis.split = nvKposSplit; this.onSlip = nvKposOnSlip; this.words = nvKlegWords; this.xfair = nvXtraFair; this.rowKey = nvRowLegKey; this.legKey = legKey; this.KXF = NV_KXFAIR;', ctx);

const SP = 'KXNBA1HSPREAD-26DEC16MIAMEM-MEM2', TOT = 'KXNBA1HTOTAL-26DEC16MIAMEM-119', HOU = 'KXNBAGAME-26DEC16MILHOU-HOU';
const POS = { ticker: 'KXMVE-HEAT3', contracts: 1077.12, cost: 237.0, fees: 12.94, title: 'no Memphis wins by over 1.5 points,yes Over 118.5 points,yes Houston',
  legs: [{ id: SP, side: 'no' }, { id: TOT, side: 'yes' }, { id: HOU, side: 'yes' }] };
// the board's slip: MIA Heat +1.5 1H (the No of Memphis by over 1.5) and Over 118.5 1H, fair +255
const SLIP = { key: 'heat', book: 'kalshi', player: 'MIA @ MEM', label: 'MIA Heat +1.5 1H · o118.5 1H', at: 1000, j: 1 / 3.55, fair_x: 3.55,
  legs: [{ id: SP, yes: false, p: 0.5816 }, { id: TOT, yes: true, p: 0.4808 }] };
BOARDS.set('kalshinbagame:0', { rows: new Map([['heat', SLIP]]) });
{
  const sp = ctx.split(POS);
  ok(sp && sp.core.length === 2 && sp.extra.length === 1 && sp.extra[0].id === HOU, 'the combo split: the Heat slip\'s two legs, the Rockets apart');
  ok(sp && sp.key === ctx.rowKey(SLIP), 'its key is the board row\'s (nvRowLegKey: what My bets looks the slip up by)');
  const P = ctx.onSlip(POS);
  ok(P !== POS && P.legs.length === 2 && P.allLegs.length === 3 && P.extra[0] === 'HOU to win' && POS.legs.length === 3, 'the position sent on its slip\'s markets, every leg kept as allLegs; the account\'s list untouched');
  // the pages: nba_scan.html posKey / best.html posHit take legKey(h.legs); a Kalshi row is rowLegKey (yes/no off L.yes)
  const rowLk = ctx.legKey(SLIP.legs.map(L => ({ id: L.id, side: L.yes === false ? 'no' : 'yes' })));
  ok(ctx.legKey(P.legs) === rowLk && ctx.legKey(POS.legs) !== rowLk, 'the pages match it to the slip (it did not before)');
  ok(ctx.split({ ticker: 'KXMVE-ONE', legs: [{ id: SP, side: 'no' }, { id: TOT, side: 'yes' }, { id: 'KXNBA1HTOTAL-26DEC16MIAMEM-120', side: 'yes' }] }) === null, 'one game\'s legs: not split');
  ok(ctx.split({ ticker: 'KXMVE-NONE', legs: [{ id: SP, side: 'yes' }, { id: TOT, side: 'yes' }, { id: HOU, side: 'yes' }] }) === null, 'the other side of the spread: no such slip, not split');
  ok(ctx.onSlip({ ticker: 'KXMVE-2', legs: [{ id: SP, side: 'no' }, { id: TOT, side: 'yes' }] }).allLegs === undefined, 'the slip itself bet: sent as it is');
  ok(ctx.words({ id: 'KXNBASPREAD-26DEC16MIAMEM-MEM2', side: 'no' }) === 'no MEM2 spread' && ctx.words({ id: 'KXNBAPTS-26DEC16MIAMEM-MIABADEBAYO13-20', side: 'yes' }) === '20+ points', 'other legs in words');
}
(async () => {
  // the Rockets' fair: no board has the market, so Kalshi's book (scan_kalshi.py --leg-fair)
  pyAnswer = list => list.map(L => ({ id: L.id, p: 0.9, width: 0.01 }));
  let f = await ctx.xfair([{ id: HOU, side: 'yes' }]);
  ok(f.get(HOU + ':yes').p === 0.9 && asked.length === 1 && asked[0][0].id === HOU && asked[0][0].yes === true, 'no board has it: Kalshi\'s book asked, 0.9');
  f = await ctx.xfair([{ id: HOU, side: 'yes' }]);
  ok(asked.length === 1 && f.get(HOU + ':yes').p === 0.9, 'kept a minute: not asked again');
  // a board row with the same market: its read, on the leg's own side
  ctx.KXF.clear();
  BOARDS.set('kalshinbagame:1', { rows: new Map([['ml', { key: 'ml', book: 'kalshi', at: 2000, legs: [{ id: HOU, yes: false, p: 0.12 }, { id: TOT, yes: true, p: 0.48 }] }]]) });
  f = await ctx.xfair([{ id: HOU, side: 'yes' }]);
  ok(Math.abs(f.get(HOU + ':yes').p - 0.88) < 1e-9 && f.get(HOU + ':yes').src === 'board' && asked.length === 1, 'a board has the market (its No): 1 - 0.12, Kalshi not asked');
  BOARDS.delete('kalshinbagame:1');
  // its game started: the last fair before the start is kept
  ctx.KXF.clear();
  pyAnswer = list => list.map(L => ({ id: L.id, p: 0.9, starts: Date.now() + 3600e3 }));
  await ctx.xfair([{ id: HOU, side: 'yes' }]);
  ctx.KXF.get(HOU + ':yes').at = 0;
  pyAnswer = list => list.map(L => ({ id: L.id, p: 0.99, starts: Date.now() - 60e3 }));
  ctx.KXF.get(HOU + ':yes').starts = Date.now() - 60e3;
  f = await ctx.xfair([{ id: HOU, side: 'yes' }]);
  ok(f.get(HOU + ':yes').p === 0.9, 'its game under way: held at 0.9, not the in-game 0.99');
  ctx.KXF.clear();
  pyAnswer = list => list.map(L => ({ id: L.id, why: L.id + ' has no tight book on Kalshi right now' }));
  f = await ctx.xfair([{ id: HOU, side: 'yes' }]);
  ok(!(f.get(HOU + ':yes').p > 0) && /no tight book/.test(f.get(HOU + ':yes').why), 'no tight book: no fair, and why');
  // the arithmetic My bets does: the slip's fair times the other leg's
  const p = (1 / 3.55) * 0.9, x = POS.contracts / (POS.cost + POS.fees);
  ok(Math.abs(1 / p - 3.944) < 0.01 && Math.abs(p * x - 1 - 0.0925) < 0.005, `fair ${(1 / p).toFixed(2)}x, EV ${((p * x - 1) * 100).toFixed(1)}% at ${x.toFixed(2)}x`);
  try { await e2e(); } catch (e) { fails++; console.log('FAIL ' + e.stack); }
  console.log(fails ? fails + ' FAILED' : 'ALL EXTRA LEG CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();

async function e2e() {
  const os = require('os'), { spawn } = require('child_process');
  const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py'), SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'extra-leg-'));
  const now = Date.now(), starts = now + 5 * 3600e3;
  const row = Object.assign({}, SLIP, { key: SP + ':n,' + TOT, at: now / 1000 - 60, starts, slip_x: 3.86, ev: 0.088, label: 'MIA Heat +1.5 1H · o118.5 1H',
    legs: SLIP.legs.map(L => Object.assign({ text: L.yes === false ? 'MIA Heat +1.5 1H' : 'o118.5 1H' }, L)) });
  fs.chmodSync(STUB, 0o755);
  fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({ 'kalshinbagame:0': { started: now, finished: now, total: 1, done: 1, rows: [row] } }));
  const port = 20000 + Math.floor(Math.random() * 12000);
  const env = Object.assign({}, process.env, { PORT: String(port), INJURY_REPORT: '0', NBA_DATA_DIR: dir, NOVIG_LIVE_DIR: '', PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'),
    STUB_SECS: '1', STUB_REVIEW: '1', STUB_LEGFAIR: '0.9', STUB_POS: JSON.stringify([POS]), LEG_REFRESH: '0',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', PIKKIT_SYNC_MIN: '', POS_REVIEW: '0' });
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const p = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; p.stdout.on('data', c => { log += c; }); p.stderr.on('data', c => { log += c; });
  const H = { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER, 'Content-Type': 'application/json' };
  try {
    let upd = false;
    for (let i = 0; i < 100 && !upd; i++) { try { await fetch(`http://127.0.0.1:${port}/`); upd = true; } catch (_) { await sleep(200); } }
    ok(upd, 'the server started');
    const r = await (await fetch(`http://127.0.0.1:${port}/api/nba/kalshi-positions`, { headers: H })).json();
    const P = (r.positions || [])[0];
    ok(P && P.legs.length === 2 && P.allLegs.length === 3 && ctx.legKey(P.legs) === ctx.legKey([{ id: SP, side: 'no' }, { id: TOT, side: 'yes' }]), 'the pages\' positions: the combo held on the Heat slip');
    let b = null;
    for (let i = 0; i < 20 && !(b && b.fresh); i++) {
      const j = await (await fetch(`http://127.0.0.1:${port}/api/nba/open-bets`, { method: 'POST', headers: H, body: JSON.stringify({ bets: [] }) })).json().catch(() => ({}));
      b = (j.bets || []).find(x => x.id === 'k:' + POS.ticker) || null;
      if (!(b && b.fresh)) await sleep(700);
    }
    if (!b) console.log(log.slice(-1500));
    ok(b && b.fresh && Math.abs(b.p - (1 / 3.55) * 0.9) < 1e-6, `My bets: the slip's fair times the Rockets' 0.9 = ${b && (1 / b.p).toFixed(2)}x`);
    ok(b && b.legs.length === 3 && b.legs[2].other && b.legs[2].p === 0.9 && /HOU to win \(another game\)/.test(b.legs[2].text), 'the Rockets listed as a third leg, from another game, at its own fair');
    ok(b && /\+ HOU to win/.test(b.label) && /priced on its own at -900/.test(b.why || ''), 'its label and why: ' + (b && b.label) + ' | ' + (b && b.why));
    ok(b && Math.abs(b.p * b.pays / b.in - 1 - 0.0925) < 0.005, `EV ${b && ((b.p * b.pays / b.in - 1) * 100).toFixed(1)}%`);
  } finally { p.kill(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); }
}
