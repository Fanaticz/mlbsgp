// The Synth tab (Max, 12-7: "Lamb over 4.5 and under 100 yards +400, and Lamb under 4.5 and under 100 yards +200.
// Focus on under 100 yards", then "Make a synth tab ... It doesn't have to be the same book").
// Part 1, synth.js alone: Max's own numbers (+400 and +200 make -114 on the focus), the stakes that pay the same either
// way, the price the missing piece needs, and which slips pair.
// Part 2, a real server.js with a stand-in for every Python script (scripts/fixtures/kalshi_group_stub.py) and boards
// saved in a temporary state directory: CeeDee Lamb's 5+ REC · U99.5 YDS on the Novig and Kalshi NFL boards. The tab
// lists the half pair at Kalshi's price with what the other piece needs; its Fetch sends U4.5 REC · U99.5 YDS to
// scan_books.py (every book, looked up by name) and the pair comes back whole at the best book of each piece.
// No network, no real key. Expected final line: "ALL SYNTH CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const SY = require('../synth.js');

let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const near = (a, b, e) => Number.isFinite(a) && Math.abs(a - b) < (e || 1e-9);

// ---- Part 1: synth.js ----
const am = x => (x >= 2 ? 100 * (x - 1) : -100 / (x - 1));
ok(near(SY.synthX(5, 3), 1.875) && Math.round(am(SY.synthX(5, 3))) === -114, 'Max\'s +400 and +200 make 1.875x, -114 on the focus');
const st = SY.stakes(0.75, 1.875, 5, 3);
ok(near(st.a * 5, st.b * 3, 1e-6) && near(st.a * 5, st.wager * 1.875, 1e-6), 'each piece\'s stake pays the same, the whole stake times the synth price');
ok(near(st.a / (st.a + st.b), 0.375, 1e-9), 'the +400 piece takes 37.5% of the money');
ok(near(st.qk, (0.75 * 1.875 - 1) / 0.875 * 25, 1e-9) && near(st.wager, st.qk * 250, 1e-9), 'quarter Kelly on the pair at the owner\'s $250 units');
ok(near(SY.needX(0.75, 5), 1 / 0.55) && SY.needX(0.15, 5) === null, 'the other piece needs 1/(p - 1/xA), and nothing does when A alone costs more than p');
ok(SY.owner({ text: 'Mahomes 22+ completions' }) === 'Mahomes' && SY.owner({ text: 'U99.5 YDS' }) === null && SY.owner({ text: 'Under 99.5 yds' }) === null && SY.owner({}) === null,
  'a leg is another player\'s only when its text starts with a name');
{
  const norm = s => s.toLowerCase().replace(/[^a-z]/g, ''), starts = Date.parse('2026-12-08T01:20:00Z');
  const rec = side => ({ stat: 'rec', line: 4.5, side, p: side === 'over' ? 0.55 : 0.45 }), yds = side => ({ stat: 'yds', line: 99.5, side, p: side === 'under' ? 0.75 : 0.25 });
  const E = (legs, j, books) => ({ sig: SY.sig(norm, 'CeeDee Lamb', starts, legs), player: 'CeeDee Lamb', starts, legs, j, books });
  const now = starts - 3600e3;
  const list = SY.pairs([E([rec('over'), yds('under')], 0.20, { kalshi: { x: 5, at: now }, novig: { x: 4.6, at: now } }),
                         E([rec('under'), yds('under')], 0.55, { novig: { x: 3, at: now }, prophetx: { why: 'no', at: now } })], { norm, now });
  const P = list.find(x => x.focus.stat === 'yds' && x.split.stat === 'rec');
  ok(P && P.a.best.book === 'kalshi' && P.b.best.book === 'novig' && near(P.x, 1.875) && near(P.ev, 0.75 * 1.875 - 1),
     'two books\' pieces pair: Kalshi\'s 5.00x and Novig\'s 3.00x on U99.5 YDS, +40.6% at a 75% fair value');
  ok(P && near(P.a.fair, 0.20) && near(P.b.fair, 0.55), 'each piece\'s fair value is its own joint');
  // each slip read both ways: focus U99.5 YDS split by receptions, and focus 5+ REC (or U4.5 REC) split by yards
  ok(list.length === 3 && list.filter(x => x.x).length === 1, 'two slips make three pairs (U99.5 YDS whole; 5+ REC and U4.5 REC each with one piece)');
  const half = SY.pairs([E([rec('over'), yds('under')], 0.20, { kalshi: { x: 5, at: now } })], { norm, now }).find(x => x.focus.stat === 'yds');
  ok(half && half.missing === 'b' && near(half.b.fair, 0.55) && near(half.need, 1 / 0.55), 'a half pair: the missing piece\'s fair value is the focus less the priced one\'s, and its break-even price is given');
  ok(SY.pairs([E([rec('over'), yds('under')], 0.20, {})], { norm, now }).length === 0, 'a pair with neither piece priced is not listed');
  ok(half && near(half.if_fair, 0.75 / (1 / 5 + 0.55) - 1) && !half.asked, 'a half pair\'s EV if the other piece came in at fair: +0.0% here (Kalshi\'s piece is at fair)');
  // ranking (Max, 12-7: "It should just show the highest 2-leg EV plays first", then "just sort by EV"): full pairs by
  // synth EV, then half pairs by the priced piece's own EV
  const K = (pl, legs2, j, books) => Object.assign(E(legs2, j, books), { player: pl, sig: SY.sig(norm, pl, starts, legs2) });
  const mix = SY.pairs([K('A', [rec('over'), yds('under')], 0.20, { novig: { x: 5.5, at: now } }),
                        K('B', [rec('over'), yds('under')], 0.20, { novig: { x: 5, at: now } }), K('B', [rec('under'), yds('under')], 0.55, { kalshi: { x: 1.9, at: now } })], { norm, now });
  ok(mix[0].x && mix[0].player === 'B' && mix.slice(1).every(x => !x.x) && mix.slice(1).every((x, i, a) => i === 0 || (a[i - 1].lead ?? -9) >= (x.lead ?? -9)) && mix[1].player === 'A',
     'the full pair is first, the half pairs under it by the priced bet\'s EV (A\'s 5.50x first)');
  const asked = SY.pairs([E([rec('over'), yds('under')], 0.20, { kalshi: { x: 5, at: now } }), Object.assign(E([rec('under'), yds('under')], null, { novig: { why: 'no', at: now - 60e3 } }), { fetched: true })], { norm, now })
    .find(x => x.focus.stat === 'yds');
  ok(asked && !asked.x && asked.asked, 'a half pair whose other piece was asked in the last hour and not priced is marked asked');
  const three = SY.pairs([E([rec('over'), yds('under'), { stat: 'td', line: 0.5, side: 'over', p: 0.4 }], 0.1, { novig: { x: 9, at: now } })], { norm, now });
  ok(three.length === 0, 'a three-leg slip is not paired');
  const old = SY.pairs([E([rec('over'), yds('under')], 0.20, { kalshi: { x: 5, at: now - 4 * 3600e3 } })], { norm, now, oldMs: 3 * 3600e3 });
  ok(old.length === 0, 'a price over the age limit is not used');
  const fetched = SY.pairs([Object.assign(E([rec('under'), yds('under')], null, { novig: { x: 3, at: now } }), { fetched: true })], { norm, now });
  ok(fetched.length === 0, 'a piece only the Synth tab fetched is not paired from');
}

// ---- Part 2: the server ----
const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'synth-'));
const LOG = path.join(dir, 'stub.log');
const PORT = 20000 + Math.floor(Math.random() * 12000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const now = Date.now(), starts = now + 20 * 3600e3;
const U = n => `0000000${n}-aaaa-4bbb-8ccc-00000000000${n}`;
const legs = [{ id: U(1), stat: 'rec', line: 4.5, side: 'over', p: 0.55, fair: -122 }, { id: U(2), stat: 'yds', line: 99.5, side: 'under', p: 0.75, fair: -300 }];
const nov = { key: `${U(1)},${U(2)}`, type: 'row', player: 'CeeDee Lamb', team: 'DAL', label: '5+ REC · U99.5 YDS', r: -0.5, j: 0.20, fair_x: 5,
  slip_x: 4.6, ev: 0.2 * 4.6 - 1, at: now / 1000 - 300, starts, legs };
const kal = { key: 'KXMVE-LAMB', type: 'row', book: 'kalshi', player: 'CeeDee Lamb', team: 'DAL', label: '5+ receptions · under 100 receiving yards', r: -0.5, j: 0.20,
  fair_x: 5, slip_x: 5.0, ev: 0, at: now / 1000 - 200, starts, combo: 'KXMVENFLSINGLEGAME-LAMB',
  legs: [{ id: 'KXNFLREC-LAMB-5', event: 'E1', stat: 'rec', line: 4.5, side: 'over', yes: true, p: 0.55, text: '5+ receptions' },
         { id: 'KXNFLRECYDS-LAMB-100', event: 'E1', stat: 'yds', line: 99.5, side: 'under', yes: false, p: 0.75, text: 'under 100 receiving yards' }] };
// not paired: a two-player slip, and a stack leg named for another player
const mates = Object.assign({}, nov, { key: 'mates', player: 'CeeDee Lamb + Jake Ferguson', kind: 'mates', legs: legs.map((L, i) => Object.assign({}, L, { id: U(5 + i) })) });
const stack = Object.assign({}, nov, { key: 'stack', player: 'George Pickens', legs: [Object.assign({}, legs[0], { id: U(7), text: 'Prescott 22+ completions', stat: 'cmp', line: 21.5 }), Object.assign({}, legs[1], { id: U(8) })] });
fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({
  'nfl:0': { started: now, finished: now, total: 3, done: 3, rows: [nov, mates, stack] },
  'kalshinfl:0': { started: now, finished: now, total: 1, done: 1, rows: [kal] } }));
// what the books say for the other piece (U4.5 REC · U99.5 YDS) and, asked again, the first
fs.writeFileSync(LOG + '.synth', JSON.stringify({
  'rec|4.5|under,yds|99.5|under': { novig: { x: 3.0, ids: [U(3), U(2)], at: now / 1000 }, polymarket: { x: 2.9, url: 'https://polymarket.us/x', at: now / 1000 },
                                    kalshi: { why: 'Kalshi: no maker answered', at: now / 1000 }, prophetx: { why: 'ProphetX has no props up for him', at: now / 1000 } },
  'rec|4.5|over,yds|99.5|under': { novig: { x: 4.7, ids: [U(1), U(2)], at: now / 1000 }, kalshi: { why: 'Kalshi\'s key is not on the server', soft: true, at: now / 1000 } } }));

function boot() {
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: LOG, STUB_SECS: '1', NV_HOLD_MS: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', LEG_REFRESH: '0' });
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = '';
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up() { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); }
async function call(method, url, body, h0) {
  const h = Object.assign({ 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER }, h0 || {});
  if (body) h['Content-Type'] = 'application/json';
  const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch (_) { j = { text: t }; }
  return { s: r.status, j };
}
const runEnd = async () => { for (let i = 0; i < 60; i++) { const r = await call('GET', '/api/nba/synth?sport=nfl'); if (r.j.run && r.j.run.done) return r; await sleep(250); } return null; };

(async () => {
  let srv;
  try {
    srv = boot();
    await up();
    let r = await call('GET', '/api/nba/synth?sport=nfl', null, { 'X-Kalshi-Key': '' });
    ok(r.s !== 200, `without the Kalshi passcode the tab is closed (${r.s})`);
    r = await call('GET', '/api/nba/synth?sport=nfl');
    ok(r.s === 200, 'Synth NFL answered (' + r.s + ')');
    const rows = r.j.rows || [];
    ok(!rows.some(x => /\+/.test(x.player) || x.player === 'George Pickens'), 'a two-player slip and a stack leg named for another player are not paired');
    let P = rows.find(x => x.player === 'CeeDee Lamb' && x.focus.stat === 'yds' && x.split.stat === 'rec');
    ok(P && !P.x && P.missing === 'b' && P.a.best.book === 'kalshi' && near(P.a.best.x, 5) && P.a.best.link === 'https://kalshi.com/s/m/KXMVENFLSINGLEGAME/LAMB',
       'the half pair: 5+ REC · U99.5 YDS at Kalshi\'s 5.00x (over Novig\'s 4.60x), linked to its combo');
    ok(P && P.a.books.novig && near(P.a.books.novig.x, 4.6) && P.a.books.novig.link === `/n/${U(1)},${U(2)}`, 'Novig\'s price for the same piece is listed beside it, with its slip link');
    ok(P && near(P.p, 0.75) && near(P.b.fair, 0.55) && near(P.need, 1 / 0.55), 'U99.5 YDS at 75%; the other piece is 55% fair and needs 1.82x');
    const other = rows.find(x => x.player === 'CeeDee Lamb' && x.focus.stat === 'rec');
    ok(other && other.focus.side === 'over' && other.split.stat === 'yds', 'the same slip read the other way: 5+ REC, split by yards');
    r = await call('GET', '/api/nba/synth?sport=nba');
    ok(r.s === 200 && (r.j.rows || []).length === 0, 'NBA: nothing on its boards, nothing listed');

    // Fetch the pair
    r = await call('POST', '/api/nba/synth-fetch', { sport: 'nfl', keys: [P.key] });
    ok(r.s === 200 && r.j.run && r.j.run.total === 1, 'Fetch queued the pair (' + r.s + ')');
    r = await runEnd();
    ok(r && r.j.run.ok === 1 && r.j.run.fail === 0, 'the fetch ran to its end (' + JSON.stringify(r && r.j.run) + ')');
    const asked = fs.readFileSync(LOG, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(e => e.script === 'scan_books.py' && e.legs);
    const sent = asked.find(e => e.legs === 'rec|4.5|under,yds|99.5|under');
    ok(asked.length === 2 && sent && asked.some(e => e.legs === 'rec|4.5|over,yds|99.5|under'), 'both pieces were sent to scan_books.py');
    ok(sent && sent.book === 'synth' && sent.league === 'nfl' && sent.row.player === 'CeeDee Lamb' && sent.row.starts === starts &&
       ['novig', 'kalshi', 'polymarket', 'prophetx'].every(b => sent.ask.includes(b)) && sent.row.legs.every(L => !('id' in L) && !('text' in L)),
       'each was asked of all four books by the player\'s name, stat, line and side (no book\'s own ids on it)');
    P = r.j.rows.find(x => x.key === P.key);
    ok(P && P.x && P.a.best.book === 'kalshi' && near(P.a.best.x, 5) && P.b.best.book === 'novig' && near(P.b.best.x, 3),
       'the pair is whole: Kalshi\'s 5.00x (kept: its soft refusal did not wipe it) and Novig\'s 3.00x');
    ok(P && near(P.a.books.novig.x, 4.7), 'Novig\'s new 4.70x for the first piece is beside Kalshi\'s');
    ok(P && near(P.x, 1.875) && near(P.ev, 0.75 * 1.875 - 1) && near(P.b.fair, 0.55), 'synth 1.875x (-114) on U99.5 YDS against 75%: +40.6%');
    ok(P && near(P.stake_a * 5, P.stake_b * 3, 1e-6) && P.wager > 0, `stakes $${P && P.stake_a.toFixed(2)} and $${P && P.stake_b.toFixed(2)} pay the same`);
    ok(P && P.b.best.link === `/n/${U(3)},${U(2)}` && P.b.books.polymarket && P.b.books.polymarket.link === 'https://polymarket.us/x' && P.b.books.kalshi.why,
       'the second piece links to Novig\'s slip; Polymarket\'s price and Kalshi\'s reason are beside it');
    r = await call('POST', '/api/nba/synth-fetch', { sport: 'nfl', keys: ['nobody@|x'] });
    r = await runEnd();
    ok(r && r.j.run.fail === 1 && /no longer listed/.test(r.j.run.why.join(' ')), 'a pair no longer listed is said so');
    ok(!/TypeError|ReferenceError/.test(srv.out), 'no error in the server\'s log');
  } catch (e) {
    fails++; console.log('FAIL ' + (e && e.stack || e));
  } finally {
    if (srv) srv.kill();
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); } catch (_) {}
  }
  console.log(fails ? `${fails} SYNTH CHECK(S) FAILED` : 'ALL SYNTH CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
