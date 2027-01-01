// Two-player bets on Compare, each once, on its own way round, in words, with a fair value (Max, 12-15, "Fix this":
// his Usage swap bets on Murray and Jokić, $249.89 on Kalshi and $25 on Polymarket, on both the "Jamal Murray + Nikola
// Jokic" and "Nikola Jokic + Jamal Murray" cards, $274.89 in on each, the Kalshi bet as Kalshi's raw title "no Jamal
// Murray: 6+,yes Nikola Jokić: 10+,...", and both "not on the board now" with no fair value).
// Part 1: server.js nvKposWords (Kalshi's title in words), nvTwinRow with nvKposWant / nvPposWant (a bet no board has a
// row of, put on its build's slip at the bet's own markets), nvPosOut, lifted out with vm.
// Part 2: public/best.html in Chromium against a stand-in server: each bet on the Murray card only (utils/fmt.js dirFits),
// the header's $ in counted once, the Kalshi bet in words with its fair and EV; a Polymarket bet of a Kalshi slip's legs
// on that slip (posHit's legSig).
// No server.js run, no network, no key. Expected final line: "ALL SWAP BETS CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), vm = require('vm');
const { chromium } = require('playwright');

const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

// 1. the server's part
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const a = src.indexOf('// A Kalshi combo in words'), b = src.indexOf('async function nvOpenBets(', a);
const c0 = src.indexOf('// A positions list for a page'), c1 = src.indexOf("app.get('/api/nba/kalshi-positions'", c0);
const k0 = src.indexOf('const NV_KSTAT = '), k1 = src.indexOf('\n', src.indexOf('KXNHLGOAL', k0));
ok(a > 0 && b > a && c0 > 0 && c1 > c0 && k0 > 0, 'the functions found in server.js');
const BOARDS = new Map();
const ctx = { NV_BOARDS: BOARDS, nvKalshi: l => String(l).startsWith('kalshi'), nvPoly: l => String(l).startsWith('kalshipoly'),
  NV_PY_LEAGUE: l => (/nba/.test(l) ? 'nba' : l), nvKLeague: id => (/^KXNBA/.test(id) ? 'nba' : 'other'), Object, Map, Set, Number, String, Array, Math };
vm.createContext(ctx);
vm.runInContext(src.slice(k0, k1) + '\n' + src.slice(a, b) + '\n' + src.slice(c0, c1) +
  '\nthis.nvKposWords = nvKposWords; this.nvTwinRow = nvTwinRow; this.nvKposWant = nvKposWant; this.nvPposWant = nvPposWant; this.nvPosOut = nvPosOut;', ctx);
const EV = 'KXNBA{S}-26DEC15DENPOR', id = (s, code, n) => `${EV.replace('{S}', s)}-${code}-${n}`;
const KPOS = { ticker: 'KXMVE-SWAP1', contracts: 4340.6, cost: 249.89, fees: 0,
  title: 'no Jamal Murray: 6+,yes Nikola Jokić: 10+,yes Jamal Murray: 25+,no Nikola Jokić: 25+',
  legs: [{ id: id('AST', 'DENJMURRAY27', 6), side: 'no' }, { id: id('AST', 'DENNJOKIC15', 10), side: 'yes' },
    { id: id('PTS', 'DENJMURRAY27', 25), side: 'yes' }, { id: id('PTS', 'DENNJOKIC15', 25), side: 'no' }] };
ok(ctx.nvKposWords({ title: 'yes Alperen Sengun,yes Alperen Sengun: 8+,yes Alperen Sengun: 25+', legs: [{ id: 'KXNBA2D-26DEC23HOUPHI-HOUASENGUN28', side: 'yes' }, { id: 'KXNBAAST-26DEC23HOUPHI-HOUASENGUN28-8', side: 'yes' }, { id: 'KXNBAPTS-26DEC23HOUPHI-HOUASENGUN28-25', side: 'yes' }] }) === 'Alperen Sengun double-double · Alperen Sengun 8+ assists · Alperen Sengun 25+ points', 'a double-double with his other legs: in words');
ok(ctx.nvKposWords({ title: 'yes Victor Wembanyama: 4+,yes Victor Wembanyama: 30+', legs: [{ id: 'KXNBABLK-26DEC23SASBKN-SASVWEMBANYAMA1-4', side: 'yes' }, { id: 'KXNBAPTS-26DEC23SASBKN-SASVWEMBANYAMA1-30', side: 'yes' }] }) === 'Victor Wembanyama 4+ blocks · Victor Wembanyama 30+ points', 'blocks: in words');
const words = ctx.nvKposWords(KPOS);
ok(words === 'Jamal Murray under 6 assists · Nikola Jokić 10+ assists · Jamal Murray 25+ points · Nikola Jokić under 25 points', 'Kalshi\'s title in words: ' + words);
ok(ctx.nvKposWords({ title: 'no IND Pacers over 116.5 points, no Over 232.5 points', legs: [{ id: 'KXNBATOTAL-X-1', side: 'no' }, { id: 'KXNBATOTAL-X-2', side: 'no' }] }) === '', 'a game-line combo: left as Kalshi words it (its words name no game: held_line_bet_check.js)');
// the board's swap slip, Murray's way round, at Jokić 8+ assists
const kl = (s, code, n, yes, p, stat) => ({ id: id(s, code, n), yes, side: yes ? 'over' : 'under', stat, line: n - 0.5, p, text: (yes ? n + '+ ' : 'under ' + n + ' ') + (s === 'AST' ? 'assists' : 'points'), nv: 'nv-x' });
const TWIN = { key: 'twin', book: 'kalshi', build: 'swap', player: 'Jamal Murray + Nikola Jokic', at: 1000, j: 0.1, rs4: [0.19, 0.23, 0, 0, 0.19, 0],
  label: 'Murray under 6 assists · Murray 25+ points · Jokic 8+ assists · Jokic under 25 points',
  legs: [kl('AST', 'DENJMURRAY27', 6, false, 0.6, 'ast'), kl('PTS', 'DENJMURRAY27', 25, true, 0.4, 'pts'), kl('AST', 'DENNJOKIC15', 8, true, 0.6, 'ast'), kl('PTS', 'DENNJOKIC15', 25, false, 0.5, 'pts')] };
const OTHER = Object.assign({}, TWIN, { key: 'other', player: 'Nikola Jokic + Jamal Murray', at: 2000,
  legs: [kl('AST', 'DENNJOKIC15', 10, false, 0.5, 'ast'), kl('PTS', 'DENNJOKIC15', 25, true, 0.5, 'pts'), kl('AST', 'DENJMURRAY27', 6, true, 0.4, 'ast'), kl('PTS', 'DENJMURRAY27', 30, false, 0.7, 'pts')] });
BOARDS.set('kalshinba:0', { rows: new Map([['twin', TWIN], ['other', OTHER]]) });
BOARDS.set('kalshipolynba:0', { rows: new Map([['p', Object.assign({}, TWIN, { key: 'p', at: 5000, book: 'polymarket' })]]) });
{
  const t = ctx.nvTwinRow(ctx.nvKposWant(KPOS));
  ok(t && t.row.twin === 'twin' && t.league === 'kalshinba', 'the Kalshi bet\'s twin: the Murray-way slip, not the other way round (newer) nor Polymarket\'s');
  const L = t && t.row.legs.find(x => /DENNJOKIC15-10$/.test(x.id));
  ok(L && L.line === 9.5 && L.text === '10+ assists' && L.p === 0.6 && !('nv' in L), 'Jokić\'s leg on the bet\'s 10+ market, line 9.5, the twin\'s p kept as the old read, its Novig id let go');
  ok(t && t.row.j === 0.1 && t.row.legs.length === 4 && t.row.build === 'swap' && TWIN.legs[2].line === 7.5, 'the twin\'s joint and build carried; the board\'s row untouched');
  ok(t && /^Murray under 6 assists · Murray 25\+ points · Jokic 10\+ assists · Jokic under 25 points$/.test(t.row.label), 'its label: ' + (t && t.row.label));
  const P = { ticker: 'pm-1', legs: [{ player: 'Jamal Murray', stat: 'ast', line: 5.5, side: 'no' }, { player: 'Nikola Jokić', stat: 'ast', line: 9.5, side: 'yes' },
    { player: 'Jamal Murray', stat: 'pts', line: 24.5, side: 'yes' }, { player: 'Nikola Jokić', stat: 'pts', line: 24.5, side: 'no' }] };
  const tp = ctx.nvTwinRow(ctx.nvPposWant(P));
  ok(tp && tp.row.twin === 'twin' && tp.row.key === t.row.key, 'the Polymarket bet of the same legs: the same Kalshi markets');
  ok(ctx.nvTwinRow(ctx.nvKposWant(Object.assign({}, KPOS, { legs: KPOS.legs.slice(0, 3) }))) === null, 'three legs: no four-leg twin');
  const out = ctx.nvPosOut([KPOS], 'k:', new Map([['k:KXMVE-SWAP1', { p: 0.09, at: 1 }]]), ctx.nvKposWords);
  ok(out[0].title === words && out[0].kt === KPOS.title && out[0].p === 0.09 && KPOS.title !== words, 'a position sent with its words and fair; the kept list untouched');
}

// 2. Compare
const now = Date.now(), starts = now + 3 * 3600e3;
const row = (key, player, label, j, x) => ({ board: 'kalshinbaall', key, player, team: 'DEN', label, j, r: -0.01, starts, at: now / 1000, build: 'swap',
  legs: [], books: { kalshi: { x, at: now, board: 'kalshinbaall', key } } });
const NBA = [
  row('m1', 'Jamal Murray + Nikola Jokic', 'Murray 25+ PTS · Jokic U24.5 PTS · Murray U5.5 AST · Jokic 8+ AST', 0.1011, 11.74),
  row('m2', 'Jamal Murray + Nikola Jokic', 'Murray 25+ PTS · Jokic U24.5 PTS · Murray U4.5 AST · Jokic 9+ AST', 0.08, 13.5),   // the Polymarket bet's legs
  row('j1', 'Nikola Jokic + Jamal Murray', 'Jokic 25+ PTS · Murray U29.5 PTS · Jokic U9.5 AST · Murray 6+ AST', 0.1129, 10.45)];
const POS = [Object.assign({}, KPOS, { title: words, p: 0.0625 })];
const PPOS = [{ ticker: 'pm-1', contracts: 422, cost: 25, fees: 0, title: 'Jamal Murray under 6 assists · Nikola Jokić 10+ assists · Jamal Murray 25+ points · Nikola Jokić under 25 points', p: 0.0625, legs: [] },
  { ticker: 'pm-2', contracts: 135, cost: 10, fees: 0, title: 'Jamal Murray under 5 assists · Nikola Jokić 9+ assists · Jamal Murray 25+ points · Nikola Jokić under 25 points', legs: [] }];
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/best') return json({ sport: u.searchParams.get('sport'), now, books: ['novig', 'kalshi', 'polymarket'], status: [],
    rows: u.searchParams.get('sport') === 'nba' ? JSON.parse(JSON.stringify(NBA)) : [] });
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions: POS, file: [], synced: {}, at: now, now });
  if (u.pathname === '/api/nba/poly-positions') return json({ positions: PPOS, at: now, now });
  if (u.pathname.startsWith('/api/')) return json({});
  const f = path.join(PUB, decodeURIComponent(u.pathname === '/' ? '/best.html' : u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 400, height: 900 } });
    await page.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
      localStorage.setItem('bestBoard', JSON.stringify({ sport: 'nba', minev: 5 })); });
    const errs = [];
    page.on('pageerror', e => errs.push(String(e)));
    await page.goto(base + '/best.html');
    await page.waitForSelector('.pc');
    await page.waitForTimeout(2500);   // (the bets are read 1.5 s after load, posLoad)
    // one card open at a time (opening one folds the others): each read open
    const read = async n => { if (await page.$(`.pc.shut[data-n="${n}"]`)) { await page.click(`.pc.shut[data-n="${n}"] .who`); await page.waitForTimeout(400); }
      return page.$eval(`.pc[data-n="${n}"]`, h => { const out = { t: h.innerText, off: [], slips: [] }; let e = h.nextElementSibling;
        while (e && !e.classList.contains('pc')) { out.t += ' ' + e.innerText; e.querySelectorAll('.offbet').forEach(o => out.off.push(o.innerText.replace(/\s+/g, ' ')));
          if (e.classList.contains('offbet')) out.off.push(e.innerText.replace(/\s+/g, ' '));
          e.querySelectorAll('.slip:not(.offbet)').forEach(x => out.slips.push({ k: x.dataset.k, mine: (x.querySelector('.mine') || {}).innerText || '' }));
          if (e.matches('.slip:not(.offbet)')) out.slips.push({ k: e.dataset.k, mine: (e.querySelector('.mine') || {}).innerText || '' });
          e = e.nextElementSibling; }
        out.t = out.t.replace(/\s+/g, ' '); return out; }); };
    // one card for the pair both ways round (Max, 12-17: "Why 2 groups"; utils/fmt.js pairCard): the Jokic-way slip on it too
    const two = await page.$('.pc[data-n="Nikola Jokic + Jamal Murray"]'), mc = await read('Jamal Murray + Nikola Jokic');
    if (process.env.DEBUG) console.log(JSON.stringify({ mc }, null, 1));
    if (process.env.DEBUG) console.log(await page.evaluate(() => JSON.stringify({ k: KPOS.length, p: PPOS.length, on: onName('Jamal Murray + Nikola Jokic'), html: document.querySelector('.pc').outerHTML.slice(0, 1500) })));
    ok(!errs.length, 'no page error ' + errs.join(' '));
    ok(mc && !two, 'one card, "Jamal Murray + Nikola Jokic", no "Nikola Jokic + Jamal Murray" card');
    const j1 = mc && mc.slips.find(s => s.k === 'kalshinbaall|j1');
    ok(j1 && !j1.mine, 'the Jokić-way slip on the one card, none of the bets on it: ' + JSON.stringify(mc && mc.slips));
    ok(mc && /\$284\.89/.test(mc.t), 'the card counts the three bets once, $284.89: ' + (mc && mc.t.slice(0, 160)));
    const kb = mc && mc.off.find(o => /\$249\.89/.test(o));
    ok(kb && !/no Jamal|yes Nikola/.test(kb) && /^Murray 25\+ PTS Joki. U24\.5 PTS Murray U5\.5 AST Joki. 10\+ AST/.test(kb), 'the Kalshi bet in words: ' + kb);
    ok(kb && /\+1500/.test(kb) && /\+8\.6%/.test(kb), '... with its fair (+1500) and the EV at his +1637 (+8.6%): ' + kb);
    ok(mc && mc.off.length === 2 && mc.off.some(o => /\$25 /.test(o) && /\+1500/.test(o)), 'the $25 Polymarket bet of the same legs: its own row with the fair: ' + JSON.stringify(mc && mc.off));
    const m2 = mc && mc.slips.find(s => s.k === 'kalshinbaall|m2');
    ok(m2 && /\$10/.test(m2.mine), 'a Polymarket bet of a Kalshi slip\'s legs (a build Polymarket\'s board does not make): on that slip: ' + JSON.stringify(mc && mc.slips));
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(fails ? `${fails} FAILED` : 'ALL SWAP BETS CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
