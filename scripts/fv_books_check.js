#!/usr/bin/env node
// A leg's fair value with the logos of the books it came from (Max, 12-9: "Can we add to site where FV is coming
// from. What exchanges"; "add with their logos like we do for the other books fair value?"): utils/slipview.js
// legList, off L.fvb (server.js nvLegBooks). No browser, no server: the two scripts run with a bare `window`.
const fs = require('fs'), path = require('path'), vm = require('vm');
const U = f => fs.readFileSync(path.join(__dirname, '..', 'public', 'utils', f), 'utf8');
let n = 0;
const ok = (c, what) => { n++; if (!c) { console.log('FAIL: ' + what); process.exit(1); } };
const win = { legText: t => t, legRank: () => 0 };
const ctx = vm.createContext({ window: win, navigator: { userAgent: "" }, location: { search: "" }, localStorage: { getItem() { return null; }, setItem() {} }, document: { addEventListener() {}, getElementById() { return null; }, readyState: "complete" }, console });
vm.runInContext(U('fmt.js'), ctx);
vm.runInContext(U('booklogos.js'), ctx);
vm.runInContext(U('slipview.js') + '\nwindow.__legList = legList;', ctx);
const html = legs => win.__legList(legs);
const logos = h => (h.match(/logos\/(\w+)\.png/g) || []).map(x => x.slice(6, -4));
let h = html([{ text: 'A', fair: -110, fvb: ['kalshi', 'novig', 'polymarket'] }]);
ok(logos(h).join() === 'novig,kalshi,polymarket', 'three exchanges: three logos, Novig first (' + logos(h) + ')');
ok(/fair<\/small> <b>[−-]110<\/b> <span class="lgbk fvb"/.test(h), 'right after the fair value');
ok(/Fair value from Novig, Kalshi and Polymarket/.test(h) && /size over its width/.test(h), 'the hover says how they are weighed');
h = html([{ text: 'A', fair: -110, fvb: ['novig'] }]);
ok(logos(h).join() === 'novig' && /Novig&#39;s book alone|Novig's book alone/.test(h), 'one book: its logo, and that it is alone');
h = html([{ text: 'A', fair: 120, fvb: ['pinnacle'] }]);
ok(logos(h).join() === 'pinnacle' && /no-vig price/.test(h), 'soccer: Pinnacle');
h = html([{ text: 'A', fair: -110 }, { text: 'B', fair: -110, fvb: ['draftkings'] }, { text: 'C', fair: -110, fvb: 'novig' }]);
ok(logos(h).length === 0, 'no list, a name that is not a source, or not a list: nothing drawn');
h = html([{ text: 'Lens win', fair: 150, fvb: ['pinnacle'], books: "Pinnacle +144, Novig's book says +158" }]);
ok(!/book says|\+144/.test(h) && logos(h).join() === 'pinnacle', 'a soccer leg: the fair value and Pinnacle\'s logo, no "Pinnacle +144, Novig\'s book says" line');
// server.js nvLegBooks: the list a page is sent, for a leg the live refresh doesn't price (no key: no Novig outcome on
// the line). 12-10, Max ("No FV logo on this guy"): CLE @ MIA Under 112.5 1H, priced off Kalshi's and Polymarket's
// books (src "kalshi+polymarket"), showed none; nor did a leg a ↻ read again (line_fair's src "both").
{
  const S = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const a = S.indexOf('const NV_FVB = '), b = S.indexOf('\n}\n', S.indexOf('function nvLegBooks', a)) + 3;
  const sv = vm.createContext({ NV_LEGLIVE: { src: {} }, nvLegSport: () => 'nba', LEG_FAIR: { legKey: () => '' } });
  vm.runInContext(S.slice(a, b) + '\nthis.f = nvLegBooks;', sv);
  const fvb = L => ((sv.f('kalshinbaall', { legs: [L] }).legs[0] || {}).fvb || []).join();
  ok(fvb({ stat: 'q1tot', src: 'kalshi' }) === 'kalshi', 'one book on the leg: its name');
  ok(fvb({ stat: 'h1tot', src: 'kalshi+polymarket' }) === 'kalshi,polymarket', 'game_lines.price\'s "kalshi+polymarket": both logos');
  ok(fvb({ stat: 'h1tot', src: 'both', fvb: ['kalshi', 'polymarket'] }) === 'kalshi,polymarket', '"both" with the books a ↻ counted (L.fvb): those');
  ok(fvb({ stat: 'h1tot', src: 'both' }) === '', '"both" and no list: nothing (no guess)');
  ok(fvb({ stat: 'h1tot', src: 'held' }) === '', 'a leg held at an old price: nothing');
  sv.NV_LEGLIVE.src = { k: 'novig+kalshi' }; sv.LEG_FAIR.legKey = () => 'k';
  ok(fvb({ stat: 'h1tot', src: 'kalshi', nv: 'x' }) === 'novig,kalshi', 'the live refresh\'s own answer first, where it prices the leg');
  // the dollars behind the leg's fair, for the play rating (Max, 12-18: "Can we add liquidity $$ as adjustment"): the
  // counted books' thinner sides (a book with no share is not in the fair, one with no size says nothing)
  const liq = () => sv.f('kalshinbaall', { legs: [{ stat: 'h1tot', src: 'kalshi', nv: 'x' }] }).legs[0].liq;
  ok(liq() === undefined, 'no books read for the leg: no dollars on it');
  sv.NV_LEGLIVE.books = { k: { novig: [0.5, 0.52, 0.5, 0.53, 2000, 0.6], kalshi: [0.5, 0.53, 0.49, 0.54, 800, 0.4], polymarket: [0.4, 0.6, 0.4, 0.6, 5000, null] } };
  ok(liq() === 1358, 'two counted books: their dollars summed, the book not in the fair left out (' + liq() + ')');
  sv.NV_LEGLIVE.books = { k: { novig: [0.5, 0.52, 0.5, 0.53, null, 1] } };
  ok(liq() === undefined, 'a book with no size: no dollars');
}
// the line under it: every sportsbook the feed sends has a logo (Max, 12-24: "Can we get more logos added"), and names
// with none stand apart ("CircaBetOnline")
{
  vm.runInContext(U('legbooks.js'), ctx);
  const src = fs.readFileSync(path.join(__dirname, '..', 'bestBook.js'), 'utf8'), at = src.indexOf('const BOOKS = {');
  const keys = [...src.slice(at, src.indexOf('};', at)).matchAll(/: \['(\w+)', '/g)].map(m => m[1]);
  const none = keys.filter(k => { const m = /logos\/(\w+\.png)/.exec(win.bookLogo(k)); return !m || !fs.existsSync(path.join(__dirname, '..', 'public', 'logos', m[1])); });
  ok(keys.length >= 12 && !none.length, `each of the ${keys.length} sportsbooks has a logo and its file (without: ${none.join() || 'none'})`);
  const t = win.legBooks({ side: 'over', sharp: { fv: { aa: [0.5, 0.5], bb: [0.5, 0.5] }, nm: { aa: 'Aaa', bb: 'Bbb' } } }).replace(/<[^>]+>/g, '');
  ok(/Aaa\s+Bbb/.test(t), 'two books with no logo: their names apart (' + t.trim() + ')');
}
console.log(`fv_books_check: ${n} checks · PASS`);
