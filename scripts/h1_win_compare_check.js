// A three-way first-half winner is not Novig's two-way 1H ML on Compare (Max, 12-15: Tulsa 1H ML + Tulsa ML on Compare at
// Kalshi +109, +5.0%, against Novig's fair, "I think these are different markets"). Kalshi's and Polymarket's college "1H
// winner" (a tied half loses it) carries the Novig outcome its fair is worked out of ("nv": Novig's two-way 1H ML, a tied
// half no bet), so the two books' rows had one Novig-id signature and were one line on Compare, Kalshi's price set against
// Novig's two-way fair. server.js nvSigs, read out of the file and run with stand-ins: no server, no network, no key.
// Expected final line: "ALL H1 WIN COMPARE CHECKS PASS"
'use strict';
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const start = src.indexOf('function nvSigs(league, row) {');
const end = src.indexOf('\n}\n', start);
if (start < 0 || end < 0) { console.log('FAIL nvSigs not found in server.js'); process.exit(1); }
const body = src.slice(start, end + 3);
const nvBook4 = league => (league.startsWith('kalshi') ? 'kalshi' : league.startsWith('poly') ? 'polymarket' : league.startsWith('px') ? 'prophetx' : 'novig');
const nvSigs = new Function('nvBook4', 'NV_SIGS', 'NV_UUID', 'NV_PY_LEAGUE', 'nvNorm', 'NV_XPROPS', 'nvLegSide', 'require', body + '\nreturn nvSigs;')(
  nvBook4, new Map(), /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i, () => 'cfb', s => s.toLowerCase(), new Set(), L => L.side, require);

let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const starts = Date.now() + 3 * 3600e3;
const nv = { player: 'Kennesaw State @ Tulsa', starts, legs: [{ id: U(1), stat: 'ml', line: 0, text: 'TLSA 1H ML' }, { id: U(2), stat: 'ml', line: 0, text: 'Tulsa ML' }] };
const kx = three => ({ player: 'Kennesaw State @ Tulsa', starts, legs: [
  Object.assign({ id: 'KXNCAAF1H-X-TLSA', nv: U(1), stat: 'ml', line: 0, text: three ? 'TLSA 1H winner' : 'TLSA 1H ML' }, three ? { tie_loses: true } : {}),
  { id: 'KXNCAAFGAME-X-TLSA', nv: U(2), stat: 'ml', line: 0, text: 'Tulsa ML' }] });
const n = s => s.filter(x => x.startsWith('n:'));
const a = n(nvSigs('cfb', nv));
ok(a.length === 1, "Novig's row: its outcome ids' signature");
ok(!n(nvSigs('kalshicfb', kx(true))).length, "Kalshi's 1H winner (tie_loses) row: no Novig-id signature, so not Novig's slip on Compare");
ok(!n(nvSigs('polycfb', kx(true))).length, "Polymarket's alike");
ok(JSON.stringify(n(nvSigs('kalshicfb', kx(false)))) === JSON.stringify(a), "a Kalshi row of two-way legs: still one line with Novig's");
ok(JSON.stringify(n(nvSigs('pxcfb', kx(false)))) === JSON.stringify(a), "ProphetX's two-way 1H ML: still one line with Novig's");
console.log(fails ? `${fails} FAILED` : 'ALL H1 WIN COMPARE CHECKS PASS');
process.exit(fails ? 1 : 0);
