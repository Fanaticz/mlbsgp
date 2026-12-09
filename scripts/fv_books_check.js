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
console.log(`fv_books_check: ${n} checks · PASS`);
