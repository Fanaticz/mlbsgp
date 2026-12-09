#!/usr/bin/env node
// Every player-prop leg the builders make has a key (legFair.js legKey), on every book and board (Max, 12-9: "No logo
// for 2 passing TD"; "Can you check every FV leg like this? Make sure all are being repriced live"). A leg with no key
// is not priced again each minute (legFair.watch, leg_refresh.py), is not repriced on the pages (legFair.reprice) and
// shows no logos of the books its fair value came from (server.js nvLegBooks). A QB's leg on his receiver's stack was
// named by his last name alone ("Cousins 2+ PASS TD" on Justin Jefferson's slip), and the slip's player is the
// receiver, so it had none. The legs read: scripts/fixtures/builders/golden.json, every book's builders on one made-up
// slate (builders_snapshot_check.py). Left out: a double-double (its p is Novig's double-double market, else two of
// 10+ points, rebounds and assists: price.dd_parts; it keeps the pass's value), a leg read off another (from) or held, soccer (Pinnacle's price, NV_BEST_OWN_FAIR). A game line is keyed by
// Novig's outcome id, which the made-up slate doesn't have, so it is not checked here.
const path = require('path');
const LF = require(path.join(__dirname, '..', 'legFair.js'));
const g = require(path.join(__dirname, 'fixtures', 'builders', 'golden.json'));
const PROPS = new Set(['pts', 'reb', 'ast', 'tpm', 'pra', 'pr', 'pa', 'ra', 'stl', 'blk', 'stk', 'yds', 'rec', 'td',
  'pyds', 'ryds', 'car', 'att', 'cmp', 'ptd', 'int', 'rry', 'g', 'sog', 'sv']);
const sportOf = b => ['nba', 'nfl', 'nhl', 'cbb', 'cfb', 'soccer'].find(s => b.startsWith(s)) || null;
let n = 0, named = 0;
const bad = [];
for (const [run, R] of Object.entries(g.runs)) {
  const sport = sportOf(run.split(':')[1]);
  if (!sport || sport === 'soccer') continue;
  for (const row of R.rows || []) (row.legs || []).forEach((L, i) => {
    if (!L || !PROPS.has(String(L.stat)) || L.from != null || L.src === 'held') return;
    n++;
    const k = LF.legKey(sport, L, row, i);
    if (!k) { bad.push(`${run} ${row.kind}: ${row.player} :: ${L.text}`); return; }
    // the key's player is the leg's own: a leg that names a player by his last name is his, not the slip's
    const m = String(L.text || '').match(/^([A-Z][A-Za-z.'-]+)\s/);
    if (m && L.pl) { named++; const letters = x => String(x).toLowerCase().replace(/[^a-z]/g, ''); if (letters(k.split('|')[1]) !== letters(L.pl)) bad.push(`${run} ${row.kind}: ${L.text} keyed ${k}`); }
  });
}
if (bad.length) { console.log(bad.slice(0, 20).join('\n')); console.log(`${bad.length} LEG KEY CHECK(S) FAILED of ${n}`); process.exit(1); }
if (!(n > 1000 && named > 50)) { console.log(`LEG KEY CHECK FAILED: only ${n} prop legs, ${named} named, read`); process.exit(1); }
console.log(`leg_keys_check: ${n} prop legs keyed (${named} named by a player not the slip's own) · PASS`);
