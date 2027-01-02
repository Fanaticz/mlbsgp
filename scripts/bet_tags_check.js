// Every play of the four books, and its tag (Max, 1-1: "Make it bring in all plays from the 4 PMs ... Can we tag plays?
// Scanner, whale and other?", and of a parlay titled in Polymarket's questions: "We need to fix some naming").
// 1. the rule (betTags.js); 2. a real server.js with the stand-in Python (scripts/fixtures/kalshi_group_stub.py): singles
// and parlays across games on the Kalshi and Polymarket accounts, open and settled, and Pikkit's; their words; a tag set by
// a tap that outlives a restart. No network, no real key. TAGS_HOLD=1 leaves the server up to look at the pages.
// Expected final line: "BET TAGS CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const T = require('../betTags');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const now = Date.now(), H = 3600000, s = t => Math.floor(t / 1000), NEW = T.WHALE_FROM + H, OLD = T.WHALE_FROM - H;

// 1. the rule
{
  const B = T.blank(), tag = (b, t) => { const x = T.tagOf(b, t || B); return x.tag + ' ' + x.by; };
  ok(tag({ id: 'kb:KXMVE-A:1', via: 'button', book: 'kalshi', ticker: 'KXMVE-A', at: NEW }) === 'scanner auto', 'a Bet button buy: Scanner');
  ok(tag({ id: 'n:abc', via: 'note', at: NEW }) === 'scanner auto', 'an "I bet" note: Scanner');
  ok(tag({ id: 'px:novig-1', xid: 'novig-1', via: 'export', p0: 0.4, p0src: 'scan', at: NEW }) === 'scanner auto', 'a Novig bet with a fair value off a scan: Scanner');
  ok(tag({ id: 'px:novig-1', xid: 'novig-1', via: 'export', p0: 0.4, p0src: 'seen', at: NEW }) === 'other auto' && tag({ id: 'px:novig-2', via: 'export', p0: null, at: NEW }) === 'other auto', 'one the app only priced afterwards, or never: Other');
  ok(tag({ id: 'px:novig-2', via: 'export', p0: null, at: OLD }) === 'scanner auto', 'a same-game parlay from before Whale Watcher: Scanner');
  ok(tag({ id: 'pk:novig-3', outside: 'single', at: OLD }) === 'other auto', 'a single, however old: Other');
  const C = T.clean({ copy: { 'p:crossd-1': 5 }, had: { 'k:KXMVE-W': 1 }, hand: { 'x:novig-9': 'whale', 'x:novig-8': 'nonsense' } });
  ok(tag({ id: 'ps:crossd-1', via: 'history', book: 'polymarket', combo: 'crossd-1', at: NEW }, C) === 'whale copy', 'a Copy bet: Whale');
  ok(tag({ id: 'ks:KXMVE-W', via: 'history', book: 'kalshi', ticker: 'KXMVE-W', at: NEW }, C) === 'whale auto', 'a parlay a big bettor had first: Whale');
  ok(tag({ id: 'kb:KXMVE-W:1', via: 'button', book: 'kalshi', ticker: 'KXMVE-W', at: NEW }, C) === 'scanner auto', '... but not one bought with the Bet button');
  ok(tag({ id: 'px:novig-9', xid: 'novig-9', via: 'note', at: NEW }, C) === 'whale hand' && !C.hand['x:novig-8'], 'a tap wins over the rule; a tag that is none of the three is dropped');
  ok(T.setHand(C, { id: 'k:KXMVE-W' }, 'other') && tag({ id: 'ks:KXMVE-W', book: 'kalshi' }, C) === 'other hand', 'a tap on the open position is on its settled copy too');
  ok(T.setHand(C, { id: 'k:KXMVE-W' }, '') && tag({ id: 'ks:KXMVE-W', book: 'kalshi', at: NEW }, C) === 'whale auto' && !T.setHand(C, { id: 'k:KXMVE-W' }, 'x'), 'taken off: the rule again');
  ok(!T.setHand(T.blank(), { id: '__proto__' }, 'whale') && T.keys({ id: 'kw:KX-1' }).join() === 'kw:KX-1', 'no odd key; the second account\'s bet is its own');
}

// 2. the server
const ROOT = path.join(__dirname, '..'), STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bet-tags-'));
const PORT = require('./_port')(), SCAN = 'scan-pass-1', OWNER = 'owner-pass-1', LOG = path.join(dir, 'stub.log');
const day = new Date(now + 20 * H), D = String(day.getUTCFullYear()).slice(2) + day.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }).toUpperCase() + String(day.getUTCDate()).padStart(2, '0'), iso = day.toISOString().slice(0, 10);
const kl = (id, side) => ({ id, side: side || 'yes' }), one = (id, title, o) => Object.assign({ ticker: id, single: true, title, contracts: 100, cost: 40, fees: 1, legs: [kl(id, /^no /.test(title) ? 'no' : 'yes')] }, o);
const pl = (slug, side, text, said, o) => Object.assign({ id: slug, side, text, player: '', stat: '', line: null, said, lg: 'EFL', game: slug.replace(/^[a-z]+-/, '') }, o);
const POS = [
  one(`KXNBASPREAD-${D}PHIBOS-BOS4`, 'yes Boston wins by over 3.5 Points'),
  one(`KXNBAPTS-${D}DENLAL-DENNJOKIC15-30`, 'no Nikola Jokić: 30+', { contracts: -100, at: now - 30 * H }),
  one('KXNFLOROTY-27-CTAT', 'yes Carnell Tate', { ask: 'Will Carnell Tate win the Offensive Rookie of the Year?' }),
  { ticker: 'KXMVE-CROSS', title: 'yes Boston,yes Kansas City wins by over 2.5 Points,yes Nikola Jokić: 10+', contracts: 300, cost: 100, fees: 2, legs: [kl(`KXNBAGAME-${D}PHIBOS-BOS`), kl(`KXNFLSPREAD-${D}DENKC-KC3`), kl(`KXNBAREB-${D}DENLAL-DENNJOKIC15-10`)] }];
const SOC = [['bri', 'whu', 1.5], ['mid', 'pne', 1.5], ['sot', 'car', 2.5], ['wre', 'bol', 1.5]].map(([a, b, n]) => pl(`tsc-efl-${a}-${b}-2027-01-01`, 'yes', `Will the total in ${a.toUpperCase()} vs ${b.toUpperCase()} be more than ${n}?`, `${a.toUpperCase()}/${b.toUpperCase()} o${n}`));
const ngl = (side, said, text) => pl('aec-nfl-nyg-det-2026-12-28', side, text, said, { lg: 'NFL' });
const ph = (ticker, legs, o) => Object.assign({ ticker, contracts: 268, cost: 98, fees: 1.99, sold: 0, at: s(Math.max(NEW, now - 30 * H)), result: 'won', revenue: 268, settled: s(now - H), legs, title: legs.map(L => L.text).join(' · ') }, o);
const POLY = { positions: [{ ticker: 'aec-nba-hou-dal-' + iso, single: true, contracts: -50, cost: 20, fees: 0, title: 'q', legs: [pl('aec-nba-hou-dal-' + iso, 'no', 'not: Who will win ...?', 'Rockets ML', { lg: 'NBA' })] }],
  history: [ph('crossd-soccer', SOC),
    ph('crossd-same', [ngl('no', 'Giants +6.5', 'not: Will the Lions cover ...?'), pl('tsc-nfl-nyg-det-2026-12-28', 'yes', 'Will the total ...?', 'Giants/Lions o44.5', { lg: 'NFL', game: 'nfl-nyg-det-2026-12-28' })], { result: 'lost', revenue: 0 }),
    ph('aec-nba-mia-orl-2026-12-31', [pl('aec-nba-mia-orl-2026-12-31', 'yes', 'Who will win ...?', 'Heat ML', { lg: 'NBA' })], { single: true, contracts: 50, cost: 20, fees: 0, result: 'sold', pnl: 3, revenue: null })] };
const SETTLE = [
  { ticker: 'KXNBAPTS-26DEC31DENLAL-DENJMURRAY27-25', single: true, title: 'no Jamal Murray: 25+', result: 'no', yes: 0, no: 100, cost: 60, fees: 2, revenue: 100, value: 0, at: s(now - 5 * H), legs: [kl('KXNBAPTS-26DEC31DENLAL-DENJMURRAY27-25', 'no')], buys: [[s(now - 9 * H), 'no', 100]] },
  { ticker: 'KXMVE-BERT', title: 'yes Tyler Bertuzzi: 1+,yes Tyler Bertuzzi: 2+', result: 'yes', yes: 100, no: 0, cost: 50, fees: 1, revenue: 100, value: 1, at: s(now - 5 * H), legs: [kl('KXNHLGOAL-26DEC31CHIDET-CHITBERTUZZI59-1'), kl('KXNHLPTS-26DEC31CHIDET-CHITBERTUZZI59-2')], buys: [[s(Math.max(NEW, now - 9 * H)), 'yes', 100]] }];
fs.writeFileSync(path.join(dir, 'poly.json'), JSON.stringify(POLY)); fs.writeFileSync(path.join(dir, 'settle.json'), JSON.stringify(SETTLE));
const pk = (id, outside, legs, o) => [id, Object.assign({ id, src: 'pikkit', outside, book: 'novig', lg: 'nba', at: now - 2 * H, stake: 50, x: 1.9, label: '', player: '', legs, starts: now + 5 * H }, o)];
fs.writeFileSync(path.join(dir, 'bet_others.json'), JSON.stringify(Object.fromEntries([
  pk('pk:novig-aaa1', 'single', [{ text: 'PHI -3.5', stat: 'spread', side: 'over', pick: 'PHI -3.5 · Spread', codes: ['PHI', 'BOS'] }], { label: 'PHI -3.5 · Spread' }),
  pk('pk:prophetx-aaa2', 'not one game', [{ text: 'over 20.5 points', stat: 'pts', side: 'over', who: 'Jalen Brunson' }, { text: 'over 25.5 points', stat: 'pts', side: 'over', who: 'Trae Young' }], { book: 'prophetx', player: 'Jalen Brunson + Trae Young', label: 'Brunson over 20.5 points · Young over 25.5 points' }),
  pk('pk:novig-aaa3', 'single', [{ text: 'a' }], { at: OLD - 400 * H, starts: null, res: 'lost', pnl: -50, label: 'an old one', notSgp: true }),
  ['ks:KXNBAPTS-26DEC31SOLD-1', { id: 'ks:KXNBAPTS-26DEC31SOLD-1', src: 'kalshi', outside: 'single', book: 'kalshi', lg: 'nba', at: now - 3 * H, stake: 30, x: 2, label: 'yes Somebody: 20+', player: '', legs: [{ text: 'KXNBAPTS-26DEC31SOLD-1', stat: '', side: 'over' }], starts: null }]])));
fs.writeFileSync(path.join(dir, 'bet_ledger.json'), JSON.stringify({ 'n:abcdef1': { id: 'n:abcdef1', via: 'note', book: 'novig', board: 'nhl', lg: 'nhl', team: 'NHL', player: 'NSH @ CAR', label: 'NSH ML · Over 5.5', stake: 100, x: 3, p0: 0.36, at: now - 2 * H, starts: now + 5 * H, legs: [{ text: 'NSH ML', stat: '', side: 'over' }, { text: 'Over 5.5', stat: 'total', side: 'over' }] } }));
fs.chmodSync(STUB, 0o755);
const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: LOG, STUB_POS: JSON.stringify(POS), STUB_POLY: path.join(dir, 'poly.json'), STUB_SETTLE: path.join(dir, 'settle.json'), STUB_HAD: 'KXMVE-BERT,crossd-soccer',
  STUB_SOLD: JSON.stringify([{ ticker: 'KXNBAPTS-26DEC31SOLD-1', pnl: -4, fees: 1 }]), NV_NIGHT_KALSHI: '0', NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', POLYMARKET_KEY_ID: 'pid', POLYMARKET_SECRET_KEY: 'psec', DATABASE_URL: '' });
for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'KALSHI_VAULT_KEY']) delete env[k];
let p = null;
const boot = async () => { p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] }); p.out = ''; p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); break; } catch (_) { await sleep(200); } } };
async function call(method, url, body) {
  const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => ({})) };
}
(async () => {
  try {
    await boot();
    let o = (await call('POST', '/api/nba/open-bets', { notes: [] })).j, L = {}, by = id => L[id] || {};
    const open = j => { L = Object.fromEntries((j.bets || []).map(b => [b.id, b])); };
    open(o);
    const sp = `KXNBASPREAD-${D}PHIBOS-BOS4`, jo = `KXNBAPTS-${D}DENLAL-DENNJOKIC15-30`;
    ok(by('k:' + sp).label === 'Celtics -3.5' && by('k:' + sp).in === 41 && by('k:' + sp).pays === 100 && /a single/i.test(by('k:' + sp).why), 'My bets: a Kalshi single, in words, its dollars and why it has no fair: ' + JSON.stringify([by('k:' + sp).label, by('k:' + sp).in, by('k:' + sp).why]));
    ok(by('k:' + jo).label === 'Nikola Jokić U29.5 PTS' && by('k:' + jo).no !== true, '... one held on No is the under: ' + by('k:' + jo).label);
    ok(by('k:KXMVE-CROSS').player === '3-leg parlay' && by('k:KXMVE-CROSS').label === 'Celtics ML · Chiefs -2.5 · Nikola Jokić 10+ REB', '... a Kalshi parlay across games, each leg in words: ' + JSON.stringify([by('k:KXMVE-CROSS').player, by('k:KXMVE-CROSS').label]));
    ok(by('p:aec-nba-hou-dal-' + iso).label === 'Rockets ML' && by('p:aec-nba-hou-dal-' + iso).in === 20, '... a Polymarket single: ' + by('p:aec-nba-hou-dal-' + iso).label);
    ok(by('x:novig-aaa1').player === 'PHI -3.5' && by('x:prophetx-aaa2').player === '2-leg parlay' && /Jalen Brunson.*Trae Young/.test(by('x:prophetx-aaa2').label), '... Pikkit\'s Novig single and ProphetX parlay across games: ' + JSON.stringify([by('x:novig-aaa1').player, by('x:prophetx-aaa2').player, by('x:prophetx-aaa2').label]));
    ok(!by('x:novig-aaa3').id && by('n:abcdef1').tag === 'scanner' && by('x:novig-aaa1').tag === 'other', '... a settled one is not open; each has its tag');
    ok((await call('GET', '/api/nba/kalshi-positions')).j.positions.every(h => /^KXMVE/.test(h.ticker)), 'the boards are given the combos alone, as before');
    let g = null, all = [];
    const hist = id => all.find(b => b.id === id) || {};
    for (let i = 0; i < 40; i++) {
      g = (await call('GET', '/api/nba/bet-ledger?q=' + i)).j; all = (g.bets || []).concat(g.others || []);
      if (hist('ks:KXMVE-BERT').id && hist('ps:crossd-soccer').id && hist('ks:KXNBAPTS-26DEC31SOLD-1').res) break;
      await sleep(500);
    }
    const ta = hist('ks:KXNFLOROTY-27-CTAT');
    ok(ta.words && ta.words.title === 'Carnell Tate' && /Rookie of the Year/.test(ta.words.label) && hist('ks:' + jo).at === now - 30 * H, 'a season bet says what it is on; an open bet is dated by the account, not by when it was first read: ' + JSON.stringify([ta.words, hist('ks:' + jo).at]));
    const so = hist('ps:crossd-soccer'), sm = hist('ps:crossd-same'), be = hist('ks:KXMVE-BERT'), mu = hist('ks:KXNBAPTS-26DEC31DENLAL-DENJMURRAY27-25'), he = hist('ps:aec-nba-mia-orl-2026-12-31');
    ok(so.words && so.words.title === '4-leg parlay' && so.words.label === 'BRI/WHU o1.5 · MID/PNE o1.5 · SOT/CAR o2.5 · WRE/BOL o1.5', 'Bet history: a Polymarket parlay across games in words, not its questions: ' + JSON.stringify(so.words));
    ok(sm.words && sm.words.title === 'NYG @ DET' && sm.words.label === 'Giants +6.5 · Giants/Lions o44.5' && sm.lg === 'nfl', '... one game\'s is titled by the game: ' + JSON.stringify([sm.words, sm.lg]));
    ok(be.words && be.words.title === 'Tyler Bertuzzi' && be.words.label === '1+ G · 2+ PTS', '... Kalshi\'s by the player, each leg with its stat: ' + JSON.stringify(be.words));
    ok(mu.words && mu.words.title === 'Jamal Murray U24.5 PTS' && mu.stake === 62 && mu.pnl === 38 && mu.res === 'won' && mu.x > 1.6, '... a settled Kalshi single on No, won: ' + JSON.stringify([mu.words, mu.stake, mu.pnl, mu.x]));
    ok(he.res === 'sold' && he.pnl === 3 && he.words.title === 'Heat ML', '... a Polymarket single sold: ' + JSON.stringify([he.res, he.pnl, he.words]));
    ok(hist('ks:KXNBAPTS-26DEC31SOLD-1').res === 'sold' && hist('ks:KXNBAPTS-26DEC31SOLD-1').pnl === -5, '... a Kalshi single cashed out, at what it lost with the fees');
    ok(hist('pk:novig-aaa3').id && hist('ks:' + sp).id && !hist('ks:' + sp).res, '... one left out since 12-23 counts again, and the open single is listed open');
    for (let i = 0; i < 50 && !(hist('ks:KXMVE-BERT').tag === 'whale' && hist('ps:crossd-soccer').tag === 'whale'); i++) {   // (asked as the page opens, ten seconds apart)
      await sleep(300); g = (await call('GET', '/api/nba/bet-ledger?w=' + i)).j; all = g.bets.concat(g.others);
    }
    const asked = fs.readFileSync(LOG, 'utf8').split('\n').filter(l => l.includes('"had"')).map(l => JSON.parse(l).had);
    ok(hist('ks:KXMVE-BERT').tag === 'whale' && hist('ps:crossd-soccer').tag === 'whale' && hist('ps:crossd-same').tag === 'other' && asked.length <= 3, 'the parlays a big bettor had first are Whale, another is Other, in ' + asked.length + ' asks');
    let r = await call('POST', '/api/nba/bet-ledger', { tag: { id: 'k:KXMVE-CROSS', tag: 'whale' } });
    ok(r.s === 200 && r.j.tag === 'whale' && r.j.tagBy === 'hand', 'a tap on My bets: Whale');
    r = await call('POST', '/api/nba/bet-ledger', { tag: { id: 'pk:novig-aaa1', tag: 'whale' } });
    open((await call('POST', '/api/nba/open-bets', { notes: [] })).j);
    ok(r.s === 200 && by('x:novig-aaa1').tag === 'whale', 'a tap on Bet history shows on My bets at once');
    ok((await call('POST', '/api/nba/bet-ledger', { tag: { id: 'pk:novig-aaa1', tag: 'sharp' } })).s === 400 && (await call('POST', '/api/nba/bet-ledger', { tag: { id: '__proto__', tag: 'whale' } })).s === 400, 'no other tag, no odd ID');
    p.kill('SIGKILL'); await sleep(300); await boot();
    for (let i = 0; i < 20; i++) { g = (await call('GET', '/api/nba/bet-ledger?z=' + i)).j; all = g.bets.concat(g.others); if (hist('ks:KXMVE-BERT').tag === 'whale' && hist('ps:crossd-soccer').tag === 'whale') break; await sleep(300); }
    ok(hist('ks:KXMVE-BERT').tag === 'whale' && hist('ps:crossd-soccer').tag === 'whale' && hist('ps:crossd-same').tag === 'other', 'after a restart: the same');
    ok(hist('ks:KXMVE-CROSS').tag === 'whale' && hist('ks:KXMVE-CROSS').tagBy === 'hand' && hist('pk:novig-aaa1').tagBy === 'hand', '... and the taps are kept');
    if (process.env.TAGS_HOLD) { console.log('up on ' + PORT); await sleep(600000); }
  } catch (e) { fails++; console.log('FAIL ' + e.stack + '\n' + p.out.slice(-3000)); }
  p.kill('SIGKILL'); require('./_rmdir')(dir);
  console.log(fails ? fails + ' FAILED' : 'BET TAGS CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
