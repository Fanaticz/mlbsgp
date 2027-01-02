// The slips of Whale Watcher: the game each leg is on (betGames.js), ESPN's scores behind it (gameScore.js board), the players' picture ids and the slip drawn (public/utils/betslip.js).
//   node scripts/bet_slip_check.js   -> "ALL BET SLIP CHECKS PASS". No network, no key, no browser.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..'), BG = require('../betGames.js'), GS = require('../gameScore.js');
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
const tick = () => new Promise(r => setTimeout(r, 5));
(async () => {
  // 1. the two teams and the side a leg is on, off both books' codes
  const put = (rows, o) => { const G = BG.create(o || {}), R = rows.map(([book, tk, text, lg]) => ({ book, tk, leg: { text, lg, start: 1000 } })); return [G.put(R), R.map(r => r.leg)]; };
  let [g, l] = put([['kalshi', 'KXNFLSPREAD-27JAN03DETCHI-DET15', 'Lions -14.5', 'NFL'], ['kalshi', '-KXNFLSPREAD-27JAN03DETCHI-DET15', 'Bears +14.5', 'NFL'], ['kalshi', 'KXNFLTOTAL-27JAN03DETCHI-45', 'Lions/Bears o45.5', 'NFL']]);
  ok(Object.keys(g).length === 1 && l.map(x => x.on || '').join() === 'a,h,' && g[l[0].g].a.n === 'Lions' && g[l[0].g].h.k === 'CHI', `1. Kalshi: one game, a No on a spread is the other side's, a total has none (${l.map(x => x.on)})`);
  [g, l] = put([['poly', 'aec-nba-mia-no-2027-01-02-v2', 'Heat ML', 'NBA'], ['poly', '-aec-nba-mia-no-2027-01-02-v2', 'Pelicans ML', 'NBA']]);
  ok(Object.keys(g).length === 1 && l.map(x => x.on).join() === 'a,h', '1. Polymarket: Yes is the first team, No the second');
  [g, l] = put([['kalshi', 'KXNCAAFGAME-27JAN01ISLSU-LSU', '', 'CFB']]);
  ok(Object.values(g)[0].a.k === 'IS', '1. a college game is split by a leg on one of the two');
  [g, l] = put([['kalshi', 'KXNCAAFTOTAL-27JAN01ISLSU-45', 'x', 'CFB']]); ok(!Object.keys(g).length && !l[0].g, '1. one that can\'t be split has no game, never a guess');
  [g, l] = put([['kalshi', 'KXNBAPTS-27JAN02MIANOP-X-25', 'Paul George 25+ PTS', 'NBA'], ['kalshi', 'rubbish', 'Somebody ML', 'X']], { ids: { nba: { 'paul george': '4251' } } });
  ok((l[0].head || []).join() === 'nba,4251' && !l[1].g, '1. a player\'s picture id; a ticker that says nothing is left alone');

  // 2. ESPN's day: the last read at once, the new one behind it, and never an error
  let asked = 0, down = false;
  const side = (h, k, n, s) => ({ homeAway: h, score: s, team: { abbreviation: k, shortDisplayName: n, displayName: n, logo: 'https://a.espncdn.com/' + k + '.png' } });
  const S = GS.make({ get: async () => { asked++; if (down) throw new Error('down'); return { events: [{ id: '1', date: '2027-01-02T00:00Z', status: { type: { state: 'in', shortDetail: 'Q4 4:11' } }, competitions: [{ competitors: [side('home', 'UTAH', 'Jazz', '91'), side('away', 'BOS', 'Celtics', '88')] }] }] }; } });
  const first = S.board('nba', '20270101'); await tick();
  ok(Array.isArray(first) && !first.length && S.board('nba', '20270101').length === 1 && asked === 1, '2. nothing waits on ESPN, and a day is asked once a minute');
  [g, l] = put([['kalshi', 'KXNBAGAME-27JAN01BOSUTA-BOS', 'Celtics ML', 'NBA']], { board: S.board });
  const G = Object.values(g)[0]; ok(G.a.s === '88' && G.h.s === '91' && G.st === 'in' && G.d === 'Q4 4:11', `2. the score, each side its own, UTA and UTAH one team (${JSON.stringify(G)})`);
  down = true; S.board('nhl', '20270101'); await tick(); ok(S.board('nhl', '20270101').length === 0 && S.board('tennis', '20270101').length === 0, '2. ESPN down, or a sport with none: no score, no error');

  // 3. the slip
  const w = { console }; w.window = w; const el = () => ({ style: {}, classList: { add() {}, toggle() {} }, addEventListener() {}, setAttribute() {}, appendChild() {} });
  Object.assign(w, { document: Object.assign(el(), { createElement: el, head: el(), body: el(), documentElement: el(), querySelector: () => null, querySelectorAll: () => [], getElementById: () => null }), localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', search: '', pathname: '/' }, addEventListener() {}, navigator: {}, matchMedia: () => ({ matches: false, addEventListener() {} }) });
  vm.createContext(w); for (const f of ['teamnames.js', 'collegelogos.js', 'soccerlogos.js', 'fmt.js', 'betslip.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/utils', f), 'utf8'), w, { filename: f });
  const leg = (i, o) => Object.assign({ text: 'Celtics ML', lg: 'NBA', g: 'g1', on: 'a' }, o), games = { g1: G }, B = w.BetSlip;
  const h = B.html({ L: [leg(0, { won: 1 }), leg(1, { text: '<b>x</b>', won: 0 }), leg(2)], games, right: ['$5', '2x'] });
  ok(/3-leg SGP/.test(h) && /88–91/.test(h) && /Q4 4:11/.test(h) && /bs-l in/.test(h) && /bs-l out/.test(h) && />Won</.test(h) && />Lost</.test(h), '3. the title, the score, green won and red lost');
  const op = B.html({ L: [leg(0), leg(1)], games, open: true }); ok(/BOS <b>88 – 91<\/b> UTAH?<\/span> · <span class="lv">Q4 4:11/.test(op) && !/class="s"/.test(h), `3. the matchup only once it is tapped`);
  ok(!/<b>x<\/b>/.test(h) && /&lt;b&gt;x/.test(h), '3. a name is text');
  const evil = B.html({ L: [leg(0, { head: ['nba', '1"onerror="x'], g: 'g2' })], games: { g2: { lg: 'cbb', a: { k: 'A', n: 'zz', l: 'https://evil.test/a.png' }, h: { k: 'B', n: 'yy' } } } }); ok(!/evil\.test|onerror="x/.test(evil), '3. only ESPN\'s own pictures, and ids that are numbers');
  const many = Array.from({ length: 26 }, (_, i) => leg(i)), shut = B.html({ L: many, games, moreKey: 'k' }), open = B.html({ L: many, games, moreKey: 'k', open: true });
  ok((shut.match(/class="bs-l /g) || []).length === 4 && /\+ 22 more legs/.test(shut) && (open.match(/class="bs-l /g) || []).length === 26, '3. a long one: four legs, the rest at a tap');
  ok(/>Paid 95¢</.test(B.html({ L: [leg(0, { won: 0.95 })], games })) && />Void</.test(B.html({ L: [leg(0, { won: 0.5 })], games })), '3. a leg Kalshi settled at 95¢ says so; Void is one at half');
  const t0 = Date.now() / 1000, L6 = [1, 1, 1, 1, null, null].map((won, i) => ({ text: 'Leg ' + i, lg: 'ATP', won, start: i === 5 ? t0 - 600 : i === 4 ? t0 + 9000 : t0 - 30000 })), o6 = B.html({ L: L6, have: i => ` have${i}`, rest: l => ` rest${l.join()}` });
  ok((o6.match(/Leg \d have\d/g) || []).join() === 'Leg 5 have5,Leg 4 have4,Leg 0 have0,Leg 1 have1' && /rest2,3/.test(o6), '3. ... those on now first, then those to play, each with its own mark');
  ok(B.on(L6[5]) && !B.on(L6[4]) && !B.on(L6[0]) && !B.on({ start: t0 - 5 * 3600 }) && B.on({ g: 'g1', start: t0 - 5 * 3600 }, { g1: { st: 'in' } }) && !B.on({ g: 'g1', start: t0 - 600 }, { g1: { st: 'post' } }), '3. on now: no result, begun in the last four hours, or in play on the scoreboard');

  const pic = B.html({ L: [leg(0, { text: "L. Doncic 30+ PTS", head: ['nba', '12'] })], games }), none = B.html({ L: [{ text: '<i>BTC below $1', lg: 'Crypto' }] });
  ok(/textContent:'L'/.test(pic) && /<i>&lt;<\/i>/.test(none), "3. a picture that fails, or a league with no logo: the first letter");

  // 4. the picture ids
  const ids = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/player_ids.json'), 'utf8'));
  ok(['nba', 'nfl', 'nhl'].every(k => Object.keys(ids[k]).length > 100 && Object.entries(ids[k]).every(([n, i]) => /^\d+$/.test(i) && BG.word(n) === n)), '4. player_ids.json: numbers, under the names betGames.js looks for');
  console.log(bad ? `${bad} FAILED` : 'ALL BET SLIP CHECKS PASS'); process.exit(bad ? 1 : 0);
})().catch(e => { console.log('FAIL', e); process.exit(1); });
