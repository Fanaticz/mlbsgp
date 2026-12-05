// Compare: which slip a tracker's bet (Pikkit, an export file) is shown on. Max, 12-5, Scoot Henderson's card: his two
// ProphetX bets, 15+ PTS · 3+ REB and 14+ PTS · 3+ REB, read "In: $200 at +246 · ProphetX · 2 bets" on the
// 16+ PTS · 4+ REB slip, and the card offered $0 ("Won't bet"). fileHit compared the labels with the numbers taken out.
// public/best.html's legSig and fileHit, with public/utils/legtext.js, in Node: no browser, no server, no network.
// Expected final line: "ALL COMPARE FILE HIT CHECKS PASS"
'use strict';
const fs = require('fs'), path = require('path');
global.window = {};
require(path.join(__dirname, '..', 'public', 'utils', 'legtext.js'));
const legText = window.legText;
const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'best.html'), 'utf8');
const m = src.match(/const legSig = [\s\S]*?\nconst fileHit = [^\n]*\n/);
if (!m) { console.log('FAIL legSig / fileHit not found in public/best.html'); process.exit(1); }
const { fileHit } = new Function('legText', m[0] + '\nreturn { legSig, fileHit };')(legText);

let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const on = (label, player, cards) => (cards.find(c => fileHit({ label, player }, c)) || {}).label || null;

// Scoot's card as it stood, best slip first; the labels a Pikkit bet carries (betExport.js: "over 14.5 points")
const scoot = ['16+ PTS · 4+ REB', '16+ PTS · 4+ REB · 3+ AST', '15+ PTS · 4+ REB'].map(label => ({ label }));
ok(on('over 14.5 points · over 2.5 rebounds', 'Scoot Henderson', scoot) === null, '15+ PTS · 3+ REB is on no slip of the card (was on 16+ PTS · 4+ REB)');
ok(on('over 13.5 points · over 2.5 rebounds', 'Scoot Henderson', scoot) === null, '14+ PTS · 3+ REB is on no slip of the card');
ok(on('over 15.5 points · over 3.5 rebounds', 'Scoot Henderson', scoot) === '16+ PTS · 4+ REB', 'the same legs are on their slip');
ok(on('over 3.5 rebounds · over 15.5 points', 'Scoot Henderson', scoot) === '16+ PTS · 4+ REB', 'in either order');
ok(on('over 15.5 points · over 3.5 rebounds · over 2.5 assists', 'Scoot Henderson', scoot) === '16+ PTS · 4+ REB · 3+ AST', 'a third leg goes on the three-leg slip');
ok(on('over 15.5 points', 'Scoot Henderson', scoot) === null, 'one leg of the slip is not the slip');
const with3 = scoot.concat([{ label: '15+ PTS · 3+ REB' }]);
ok(on('over 14.5 points · over 2.5 rebounds', 'Scoot Henderson', with3) === '15+ PTS · 3+ REB', 'with its slip on the card, it goes there');
// a two-skater bet names each leg's player (betExport.js); the card's label does too
const pair = [{ label: 'Holloway 1+ AST · Snuggerud 1+ G' }, { label: 'Holloway 1+ G · Snuggerud 1+ AST' }];
ok(on('Snuggerud 1+ goal · Holloway 1+ assist', 'Jimmy Snuggerud + Dylan Holloway', pair) === 'Holloway 1+ AST · Snuggerud 1+ G', 'a pair goes on the slip with the same skater on each leg');
ok(!fileHit({ label: '', player: 'Scoot Henderson' }, { label: '' }), 'a bet with no label is on no slip');

console.log(fails ? `${fails} FAILED` : 'ALL COMPARE FILE HIT CHECKS PASS');
process.exit(fails ? 1 : 0);
