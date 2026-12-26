// Checks novigAlerts.js's rules and its Discord posting against a stand-in
// webhook (no network): node scripts/novig_alerts_check.js
const assert = require('assert');
const A = require('../novigAlerts.js');
let T = 1e12, posts = [], answers = [], calls = [];
// A message with a picture is Discord's multipart form: its JSON is payload_json, the PNG files[0].
const bodyOf = o => (o.body instanceof FormData ? Object.assign(JSON.parse(o.body.get('payload_json')), { file: o.body.get('files[0]') }) : JSON.parse(o.body));
const fetchStub = async (url, o) => {
  calls.push(o.method + ' ' + url.replace(/^.*SECRET/, ''));
  if (o.method === 'PATCH') { calls.push(bodyOf(o).embeds[0]); return { status: 200, ok: true, headers: { get: () => null }, json: async () => ({ id: 'm1' }) }; }
  posts.push(bodyOf(o));
  const a = answers.shift() || { status: 200 };
  return { status: a.status, ok: a.status < 300, headers: { get: k => (a.headers || {})[k] || null }, json: async () => a.body || { id: 'm1' } };
};
const logs = [];
// render: who draws the slip's picture. null (the default here): text only, as the checks below were written.
const mk = (env, render) => A.create({ env: Object.assign({ ALERTS_ENABLED: '1', ALERTS_AUTO: '1', DISCORD_WEBHOOK_URL: 'https://discord.invalid/api/webhooks/1/SECRET' }, env), fetch: fetchStub, now: () => T, log: m => logs.push(m), render: render === undefined ? null : render });
const row = (o) => Object.assign({ key: 'a,b', player: 'Cam Spencer', id: 77, team: 'MEM', event: 'g1', label: '13+ PTS · 3+ 3PM', starts: T + 3600e3,
  legs: [{ id: '11111111-1111-1111-1111-111111111111', stat: 'pts', fair: -110 }, { id: '22222222-2222-2222-2222-222222222222', stat: 'tpm', fair: 140 }],
  fair: 250, fair_x: 3.5, slip_x: 3.75, ev: 0.071, qk: 0.6, at: T / 1000, expires: T + 28000 }, o);
(async () => {
  let a = mk({});
  // the two EV bars
  assert.strictEqual(a.consider('nba', row({ ev: 0.049 })), 'under the EV bar');
  assert.strictEqual(a.consider('nfl', row({ ev: 0.071, legs: [{ id: 'x', stat: 'rec' }, { id: 'y', stat: 'yds' }] })), 'under the EV bar');
  assert.strictEqual(a.consider('nba', row({ ev: 0.071, model: true })), 'under the EV bar');   // modelled: the 10% bar
  assert.strictEqual(a.consider('nhl', row({ ev: 0.3 })), 'board not in ALERT_SPORTS');
  assert.deepStrictEqual(a.S.sports, ['nba', 'nbateam', 'nfl', 'soccer', 'cfb', 'cbb']);
  // expiry, start, out, rough
  assert.strictEqual(a.consider('nba', row({ expires: T + 5000 })), 'quote expired or about to');
  assert.strictEqual(a.consider('nba', row({ expires: null })), 'no expiry on the quote');
  assert.strictEqual(a.consider('nba', row({ starts: T - 1 })), 'game started');
  assert.strictEqual(a.consider('nba', row({}), { out: true }), 'player out');
  assert.strictEqual(a.consider('nba', row({ rough: true })), 'rough fair value');
  assert.strictEqual(posts.length, 0);
  // sent once, and never again whatever its price does
  assert.strictEqual(a.consider('nba', row({}), { game: 'MEM @ DAL' }), null);
  await a.flush();
  assert.strictEqual(posts.length, 1);
  const e = posts[0].embeds[0];
  assert.strictEqual(e.title, 'Cam Spencer: 13+ PTS, 3+ 3PM · 3.75x · +7.1%');   // the heading: who and what, not just the name
  assert.strictEqual(a.heading({ player: 'Emari Demercado', label: '22+ RUSH YDS · 1+ TD' }), 'Emari Demercado: 22+ Rush, 1+ TD');
  assert.strictEqual(a.heading({ player: 'Terrence Shannon Jr.', label: '60+ YDS · 5+ REC' }), 'Terrence Shannon Jr.: 60+ Rec Yds, 5+ Rec');
  assert.strictEqual(a.heading({ player: 'Nikola Jokic + Jamal Murray', label: 'Jokic 27+ PTS · Murray 22+ PTS' }), 'Jokic 27+ PTS, Murray 22+ PTS');
  assert.strictEqual(a.heading({ player: 'C.J. Stroud + Nico Collins', label: '230+ PASS YDS · Collins 70+ YDS' }), 'Stroud 230+ Pass Yds, Collins 70+ Rec Yds');
  assert.strictEqual(a.heading({ player: 'Luka Doncic + Austin Reaves', label: 'Doncic 35+ points · Reaves 20+ points' }), 'Doncic 35+ points, Reaves 20+ points');
  assert.strictEqual(a.heading({ player: 'Nene', label: '10+ PTS · 8+ REB' }), 'Nene: 10+ PTS, 8+ REB');
  // a QB stack: each leg names its own player (12-6: "Rudolph 16+ comp, Warren 3+ recs")
  assert.strictEqual(a.heading({ player: 'Jaylen Warren', label: 'Rudolph 16+ CMP · 3+ REC' }), 'Rudolph 16+ Cmp, Warren 3+ Rec');
  assert.strictEqual(a.heading({ player: 'Nico Collins', label: 'Stroud U230.5 PASS YDS · U60.5 YDS' }), 'Stroud U230.5 Pass Yds, Collins U60.5 Rec Yds');
  assert.strictEqual(a.heading({ player: 'Jaylen Warren', label: '3+ REC · Over 44.5' }), 'Jaylen Warren: 3+ Rec, Over 44.5');
  // every book and sport (12-7: "Do all the books", "And all sports")
  assert.strictEqual(a.heading({ player: 'Dylan Holloway + Jimmy Snuggerud', label: 'Holloway 1+ AST · Snuggerud 1+ G' }), 'Holloway 1+ AST, Snuggerud 1+ G');
  assert.strictEqual(a.heading({ player: 'Rashid Shaheed + Jaxon Smith-Njigba', label: 'Shaheed anytime touchdown · Smith-Njigba anytime touchdown' }), 'Shaheed anytime touchdown, Smith-Njigba anytime touchdown');
  assert.strictEqual(a.heading({ player: 'Terrence Shannon Jr.', label: 'Rudolph 16+ CMP · 3+ REC' }), 'Rudolph 16+ Cmp, Shannon 3+ Rec');
  assert.strictEqual(a.heading({ player: 'Jaylen Warren', label: 'Rudolph 16+ CMP · 3+ REC · PIT -3.5' }), 'Rudolph 16+ Cmp, Warren 3+ Rec, PIT -3.5');
  assert.strictEqual(a.heading({ player: 'Jeremiyah Love', label: '80+ rushing yards · Notre Dame moneyline' }), 'Jeremiyah Love: 80+ rushing yards, Notre Dame moneyline');
  assert.strictEqual(a.heading({ player: 'Erling Haaland', label: '1+ goals · Man City team total Over 1.5' }), 'Erling Haaland: 1+ goals, Man City team total Over 1.5');
  assert.strictEqual(a.heading({ player: 'LeBron James', label: 'under 25.5 points · under 7.5 assists' }), 'LeBron James: under 25.5 points, under 7.5 assists');
  // Kalshi's wording (12-7: "Rashid Shaheed: Darnold 3+ passing TDs, anytime touchdown", "Not much better")
  assert.strictEqual(a.heading({ player: 'Rashid Shaheed', label: 'Darnold 3+ passing TDs · anytime touchdown' }), 'Darnold 3+ passing TDs, Shaheed anytime touchdown');
  assert.strictEqual(a.heading({ player: 'Rashid Shaheed', label: 'Darnold 250+ passing yards · 60+ receiving yards' }), 'Darnold 250+ passing yards, Shaheed 60+ receiving yards');
  assert.strictEqual(a.heading({ player: 'TA&M @ TCU (NCAAB)', label: 'TA&M team total Under 80.5 · TCU team total Under 81.5' }), 'TA&M team total Under 80.5, TCU team total Under 81.5');
  const two = '11111111-1111-1111-1111-111111111111,22222222-2222-2222-2222-222222222222';
  assert.strictEqual(e.url, 'https://novig.onelink.me/JHQQ/events/' + two);   // the title: the phone's link
  assert.ok(e.description.includes(`[Open app ↗](https://novig.onelink.me/JHQQ/events/${two})** · [Computer ↗](https://novig.com/events/${two})`));
  assert.ok(A.embed(A.settings({ PUBLIC_URL: 'https://app.example/' }), 'nba', row({})).description.includes('[Computer ↗](https://app.example/n/11111111-'));
  // the body: six lines, one emoji each, the stake in units on its own line (Max, 11-30). "Bet down to" is 10%
  // under the price, but never a price that leaves under 5% at this fair value: 3.75 less 10% is 3.375, under
  // fair (3.5), so it is 3.5 x 1.05 = 3.675, up to the cent.
  // A bet slip (Max, 12-8): the game, the parlay and its price, a leg a line; then, in Max's order of 12-2,
  // the price, the EV, the QK, bet down to, the fair value. The book to bet on heads it, with its logo.
  assert.deepStrictEqual(e.description.split('\n').slice(0, 7), ['🏀 **MEM @ DAL** · Sat, Sep 8 · <t:' + Math.floor((T + 3600e3) / 1000) + ':t>',
    '**SGP +275**', '**13+** │ Cam Spencer Points', '**3+** │ Cam Spencer Threes', '───────────────',
    '💰 3.75x · 📈 EV +7.1% · 🎯 QK 0.60u', '⬇️ Down to 3.68x (+268) · ⚖️ Fair +250']);
  assert.strictEqual(e.author.name, 'Novig');
  assert.ok(!e.author.icon_url && !e.thumbnail && !e.footer.icon_url && !posts[0].avatar_url);   // no app address: no pictures
  const lg = A.embed(A.settings({ PUBLIC_URL: 'https://app.example/' }), 'kalshinba', row({ book: 'kalshi' }));
  assert.strictEqual(lg.author.icon_url, 'https://app.example/logos/kalshi.png');   // the book to bet on
  assert.strictEqual(lg.thumbnail.url, 'https://app.example/evc_logo.jpg');          // EV Collective
  assert.strictEqual(lg.footer.icon_url, 'https://app.example/evc_logo.jpg');
  const legsOf = r => { const d = A.embed(A.settings({}), 'nfl', row(r)).description.split('\n'); return d.slice(2, d.indexOf('───────────────')); };
  assert.deepStrictEqual(legsOf({ player: 'Jaylen Warren', label: 'Rudolph 16+ CMP · 3+ REC · U60.5 YDS' }), ['**16+** │ Rudolph Completions', '**3+** │ Jaylen Warren Receptions', '**Under 60.5** │ Jaylen Warren Receiving Yards']);
  assert.deepStrictEqual(legsOf({ player: 'Trae Young', label: '15+ points · double-double' }), ['**15+** │ Trae Young Points', '**Double-Double** │ Trae Young']);
  // game lines: the number first, then what it is on (Max, 12-8: "The 2 lines are very confusing")
  assert.deepStrictEqual(legsOf({ player: 'TA&M @ TCU', label: 'TA&M wins by over 3.5 · Under 150.5' }), ['**-3.5** │ TA&M Spread', '**Under 150.5** │ Game Total']);
  // Kalshi's and Polymarket's words (Max, 12-8: "Looks weird"), and a last name made full from the row's players
  const pm = (b, p, l) => A.embed(A.settings({}), b, row({ player: p, label: l })).spec.legs.map(x => x.slice(0, 2));   // (Kalshi's own words, a third item, are checked below)
  assert.deepStrictEqual(pm('kalshipolynfl', 'Rhamondre Stevenson', 'under 50 rushing yards · no touchdown'), [['Under 49.5', 'Rhamondre Stevenson Rushing Yards'], ['No TD', 'Rhamondre Stevenson']]);
  assert.deepStrictEqual(pm('kalshinfl', 'Jaylen Warren', 'anytime touchdown · 3+ receptions'), [['Anytime TD', 'Jaylen Warren'], ['3+', 'Jaylen Warren Receptions']]);
  assert.deepStrictEqual(pm('kalshinhl', 'Alex Tuch + Tom Wilson', 'Tuch 2+ points · WSH -1.5'), [['2+', 'Alex Tuch Points'], ['-1.5', 'WSH Capitals Spread']]);
  assert.deepStrictEqual(pm('kalshinba', 'Nikola Jokic + Jamal Murray', 'Jokic 27+ points · Murray under 22 points'), [['27+', 'Nikola Jokic Points'], ['Under 21.5', 'Jamal Murray Points']]);
  // a whole-number Under is Kalshi's N+ rung sold: the half-point line, as Kalshi's app says it (Max, 12-13: "Make this say under 5.5 vs 6")
  assert.deepStrictEqual(pm('kalshinba', 'Kenrich Williams', 'under 6 rebounds · under 2 assists'), [['Under 5.5', 'Kenrich Williams Rebounds'], ['Under 1.5', 'Kenrich Williams Assists']]);
  assert.deepStrictEqual(pm('nba', 'Trae Young', 'under 4.5 assists'), [['Under 4.5', 'Trae Young Assists']]);
  // always four boxes: a slip with no bet-down price or no QK has a dash there
  assert.deepStrictEqual(A.embed(A.settings({}), 'nba', row({ ev: 0.005, qk: 0, slip_x: 2.9, fair_x: 2.89 })).spec.stats.map(x => x[1]), ['+0.5%', '—', '—', '+250']);
  // soccer (Max, 12-8, a Galatasaray slip): the win, goals and each side's corners in the same shape
  const socLegs = A.embed(A.settings({}), 'soccer', row({ player: 'Galatasaray @ AEK Athens', team: 'SOC',
    label: 'Galatasaray win · Over 2.5 · Galatasaray U3.5 corners · AEK Athens O4.5 corners' })).spec.legs;
  assert.deepStrictEqual(socLegs, [['ML', 'Galatasaray to Win'], ['Over 2.5', 'Total Goals'], ['Under 3.5', 'Galatasaray Corners'], ['Over 4.5', 'AEK Athens Corners']]);
  // hockey's goal and saves in words (Max, 12-21, "1+ │ Clayton Keller G": "Should say goal")
  assert.deepStrictEqual(A.embed(A.settings({}), 'nhl', row({ player: 'Clayton Keller + Vincent Trocheck', team: 'UTA', label: 'Keller 1+ G · Trocheck 1+ AST' })).spec.legs,
    [['1+', 'Clayton Keller Goal'], ['1+', 'Vincent Trocheck Assists']]);
  assert.deepStrictEqual(A.embed(A.settings({}), 'nhl', row({ player: 'Clayton Keller', team: 'UTA', label: '2+ G · U24.5 SV' })).spec.legs,
    [['2+', 'Clayton Keller Goals'], ['Under 24.5', 'Clayton Keller Saves']]);
  // a name with a letter outside a-z (Max, 12-9, "Fenerbahçe U4.5 corners" left as it came)
  assert.deepStrictEqual(A.embed(A.settings({}), 'soccer', row({ player: 'Fenerbahçe v LASK', team: 'Europa League',
    label: 'Fenerbahçe win · Over 2.5 · Fenerbahçe U4.5 corners · LASK O4.5 corners' })).spec.legs,
    [['ML', 'Fenerbahçe to Win'], ['Over 2.5', 'Total Goals'], ['Under 4.5', 'Fenerbahçe Corners'], ['Over 4.5', 'LASK Corners']]);
  assert.deepStrictEqual(legsOf({ player: 'ALST @ OU', label: 'OU team total Under 80.5 · Under 135.5' }), ['**Under 80.5** │ OU Team Total', '**Under 135.5** │ Game Total']);
  assert.deepStrictEqual(legsOf({ player: 'PIT @ BAL', label: 'PIT -3.5 · BAL +3.5 1H · Ohio State moneyline · DAL 1H Over 54.5 · 1H Under 20.5' }),
    ['**-3.5** │ PIT Steelers Spread', '**+3.5** │ BAL Ravens Spread (1H)', '**ML** │ Ohio State to Win', '**Over 54.5** │ DAL Cowboys Team Total (1H)', '**Under 20.5** │ Game Total (1H)']);
  // a quarter is said as a half is (Max, 12-21, "Over 56.5 1Q" plain above "Over 113.5 │ Game Total (1H)": "fix this")
  assert.deepStrictEqual(A.embed(A.settings({}), 'nba', row({ player: 'NYK @ CLE', label: 'Over 56.5 1Q · Over 113.5 1H · CLE -2.5 1Q · NYK wins 1Q · 1Q Under 20.5 · CLE team total 1Q Over 28.5' })).spec.legs,
    [['Over 56.5', 'Game Total (1Q)'], ['Over 113.5', 'Game Total (1H)'], ['-2.5', 'CLE Cavaliers Spread (1Q)'], ['ML', 'NY Knicks to Win (1Q)'], ['Under 20.5', 'Game Total (1Q)'], ['Over 28.5', 'CLE Cavaliers Team Total (1Q)']]);
  // the QK line stops at 1 unit and does not say so (Max, 11-30)
  assert.ok(A.embed(A.settings({}), 'nba', row({ qk: 1.48 })).description.includes(' · 🎯 QK 1.00u\n'));
  assert.ok(A.embed(A.settings({}), 'nba', row({ qk: 0.99 })).description.includes(' · 🎯 QK 0.99u\n'));
  assert.ok(A.embed(A.settings({ ALERT_QK_CAP: '0' }), 'nba', row({ qk: 1.48 })).description.includes(' · 🎯 QK 1.48u\n'));
  assert.ok(!/max|cap/i.test(A.embed(A.settings({}), 'nba', row({ qk: 1.48 })).description));
  const far = o => A.embed(A.settings(o || {}), 'nba', row({ ev: 0.4286, slip_x: 5 })).description;
  assert.ok(far().includes('⬇️ Down to 4.50x (+350)'));   // a slip well over fair: 10% under its price
  assert.ok(far({ ALERT_BET_DOWN_DROP: '5' }).includes('⬇️ Down to 4.75x (+375)'));
  assert.ok(!far({ ALERT_BET_DOWN_DROP: '0' }).includes('Bet down'));
  assert.ok(!A.embed(A.settings({}), 'nba', row({ ev: 0.04, slip_x: 3.64 })).description.includes('Bet down'));   // already under it: no such line
  assert.ok(A.embed(A.settings({ ALERT_BET_DOWN_EV: '3' }), 'nba', row({})).description.includes('⬇️ Down to 3.61x (+261)'));
  assert.ok(!e.fields && !/\$|Stake|Kelly/.test(JSON.stringify(e)));   // the stake in units, never dollars
  assert.ok(A.embed(A.settings({}), 'nba', row({ ev: -0.02, qk: 0 })).description.includes('📈 EV -2.0%\n⬇️ Down to '));   // no QK line on a slip under fair
  assert.strictEqual(a.consider('nba', row({ ev: 0.085 })), 'already sent');   // under 2 points: nothing
  // moved 2+ points: the message is edited where it stands, no new message
  calls = [];
  assert.strictEqual(a.consider('nba', row({ ev: 0.12, slip_x: 3.92 })), 'message edited');
  await a.flush();
  assert.strictEqual(posts.length, 1);
  assert.strictEqual(calls[0], 'PATCH /messages/m1');
  assert.ok(calls[1].title.startsWith('MOVED UP · ') && calls[1].description.includes('Novig 3.75x → 3.92x') && calls[1].description.includes('EV +7.1% → +12.0%'));
  assert.strictEqual(a.consider('nba', row({ ev: 0.125, slip_x: 3.93 })), 'already sent');   // under 2 points from what it now says
  // moved down, under its bar, or his player out: the message is left alone
  calls = [];
  assert.strictEqual(a.consider('nba', row({ ev: 0.01, fair: 270, fair_x: 3.7, expires: null })), 'already sent');
  assert.strictEqual(a.consider('nba', row({ ev: 0.50 }), { out: true }), 'already sent');
  assert.strictEqual(a.consider('nba', row({ ev: 0.13 })), 'already sent');   // back up, but under 2 points over the best it has shown (12%)
  await a.flush();
  assert.strictEqual(calls.length, 0);
  assert.strictEqual(a.consider('nba', row({ ev: 0.50 })), 'message edited');   // far better: edited, still no new message
  await a.flush();
  assert.ok(calls[1].title.startsWith('MOVED UP · '));
  assert.strictEqual(posts.length, 1);
  // same player, another slip: sent, once
  assert.strictEqual(a.consider('nba', row({ key: 'a,c', ev: 0.08 })), null);
  await a.flush();
  assert.strictEqual(a.consider('nba', row({ key: 'a,c', ev: 0.08 })), 'already sent');
  // every other player in the game goes: no limit a game
  for (let i = 0; i < 6; i++) assert.strictEqual(a.consider('nba', row({ key: 'p' + i, id: 100 + i, player: 'P' + i })), null);
  await a.flush();
  // with ALERT_MAX_PER_GAME=2: a second player goes, a third does not
  const cap = mk({ ALERT_MAX_PER_GAME: '2' });
  assert.strictEqual(cap.consider('nba', row({})), null);
  assert.strictEqual(cap.consider('nba', row({ key: 'd,e', id: 78, player: 'B' })), null);
  assert.strictEqual(cap.consider('nba', row({ key: 'f,g', id: 79, player: 'C', ev: 0.3 })), 'game has its alerts');
  assert.strictEqual(cap.consider('nba', row({ key: 'f,g', id: 79, player: 'C', ev: 0.3, event: 'g2' })), null);
  assert.strictEqual(cap.verdict('cbb', row({ key: 'zz', event: 'g1', ev: 0.3 })), 'game has its alerts');
  await cap.flush();
  // CBB: one message a game for each type of slip; soccer and the rest: every slip
  a = mk({});
  const cbb = o => row(Object.assign({ id: 'g7', event: 'g7', player: 'COFC @ DRKE', ev: 0.2, shape: 'fav_tt_under+under', label: 'DRKE team total Under 79.5 · Under 150.5' }, o));
  assert.strictEqual(a.consider('cbb', cbb({ key: 'c1' })), null);
  assert.strictEqual(a.consider('cbb', cbb({ key: 'c2', label: 'DRKE team total Under 78.5 · Under 150.5', ev: 0.4 })), 'this type already sent for the game');   // a line over
  assert.strictEqual(a.consider('cbb', cbb({ key: 'c3', shape: 'fav_cover+over', label: 'DRKE -6.5 · Over 150.5' })), null);   // another type
  assert.strictEqual(a.consider('cbb', cbb({ key: 'c4', id: 'g8', event: 'g8' })), null);   // another game
  // the underdog covering + his total Under, then the double Under: the double Under still goes; not the other way round
  assert.strictEqual(a.consider('cbb', cbb({ key: 'c5', shape: 'dog_cover+dog_tt_under', label: 'COFC +4.5 · COFC team total Under 55.5' })), null);
  assert.strictEqual(a.consider('cbb', cbb({ key: 'c6', shape: 'fav_tt_under+dog_tt_under', label: 'DRKE team total Under 79.5 · COFC team total Under 55.5' })), null);
  assert.strictEqual(a.consider('cbb', cbb({ key: 'c7', shape: 'dog_cover+dog_tt_under', label: 'COFC +5.5 · COFC team total Under 55.5', ev: 0.5 })), 'this type already sent for the game');
  assert.strictEqual(a.consider('cbb', cbb({ key: 'c8', shape: 'fav_tt_under+dog_tt_under', label: 'DRKE team total Under 78.5 · COFC team total Under 55.5', ev: 0.5 })), 'this type already sent for the game');
  // a row from before rows carried a shape: its label with the numbers out
  assert.strictEqual(a.consider('cbb', cbb({ key: 'c9', id: 'g9', event: 'g9', shape: undefined })), null);
  assert.strictEqual(a.consider('cbb', cbb({ key: 'c10', id: 'g9', event: 'g9', shape: undefined, label: 'DRKE team total Under 77.5 · Under 151.5' })), 'this type already sent for the game');
  const soc = o => row(Object.assign({ id: 'm1', event: undefined, player: 'Arsenal v Chelsea', ev: 0.2, label: 'Arsenal to win · Arsenal U5.5 corners · Chelsea O3.5 corners' }, o));
  assert.strictEqual(a.consider('soccer', soc({ key: 's1' })), null);
  assert.strictEqual(a.consider('soccer', soc({ key: 's2', label: 'Arsenal to win · Arsenal U6.5 corners · Chelsea O3.5 corners' })), null);
  await a.flush();
  // Discord 429: waits retry_after, sends again
  a = mk({}); posts = []; answers = [{ status: 429, body: { retry_after: 0.6 }, headers: { 'retry-after': '1' } }];
  const t0 = Date.now();
  a.consider('nba', row({ key: 'z,z' })); await a.flush();
  assert.strictEqual(posts.length, 2); assert.ok(Date.now() - t0 >= 600);
  assert.strictEqual(a.status().sent, 1);
  // a post that fails takes the mark off, so the slip can go next pass
  answers = [{ status: 404 }];
  a.consider('nba', row({ key: 'q,q', id: 90, event: 'g9' })); await a.flush();
  assert.strictEqual(a.status().lastError, 'Discord answered 404');
  assert.strictEqual(a.verdict('nba', row({ key: 'q,q', id: 90, event: 'g9' })), null);
  // dry run posts nothing; off sends nothing; the webhook is in no log line or status
  posts = [];
  a = mk({ ALERTS_DRY_RUN: '1' }); assert.strictEqual(a.consider('nba', row({})), null); await a.flush();
  assert.strictEqual(posts.length, 0); assert.ok(logs.some(l => l.startsWith('[novig-alert dry] NBA | Cam Spencer')));
  assert.strictEqual(mk({ ALERTS_ENABLED: '' }).consider('nba', row({})), 'alerts off');
  // nothing goes out by itself unless ALERTS_AUTO is on too (Max, 11-30: don't make them auto send anymore); the button still sends
  a = mk({ ALERTS_AUTO: '' }); posts = [];
  assert.strictEqual(a.consider('nba', row({ key: 'auto,off' })), 'automatic alerts off');
  await a.flush();
  assert.strictEqual(posts.length, 0);
  assert.deepStrictEqual(await a.push('nba', row({ key: 'auto,off' }), 'MEM @ DAL'), { ok: true, dry: false });
  assert.strictEqual(posts.length, 1);
  assert.strictEqual(a.status().auto, false);
  // the page's Discord button: one slip, whatever its EV, alerts on or off, sent again when pressed again
  a = mk({ ALERTS_ENABLED: '' }); posts = [];
  assert.deepStrictEqual(await a.push('nba', row({ ev: -0.02 }), 'MEM @ DAL'), { ok: true, dry: false });
  assert.deepStrictEqual(await a.push('nba', row({ ev: -0.02 }), 'MEM @ DAL'), { ok: true, dry: false });
  assert.strictEqual(posts.length, 2);
  assert.strictEqual(posts[0].embeds[0].title, 'Cam Spencer: 13+ PTS, 3+ 3PM · 3.75x · -2.0%');
  assert.strictEqual(a.verdict('nba', row({})), null);   // a push is not kept as an alert sent
  // a Kalshi slip: names Kalshi, links to its game on Kalshi, the team where no game name is known
  const kal = row({ book: 'kalshi', key: 'KXA,KXB', player: 'Trae Young', team: 'WSH', label: '15+ points · double-double', slip_x: 5.34, ev: 0.144, fair: 367, fair_x: 4.67,
                    url: 'https://kalshi.com/markets/kxnbagame/game/kxnbagame-26nov30wascha', legs: [{ id: 'KXA' }, { id: 'KXB' }] });
  await a.push('kalshinba', kal, '');
  const k = posts[2].embeds[0];
  assert.strictEqual(posts[2].username, 'Kalshi Scan');
  assert.strictEqual(k.title, 'Trae Young: 15+ points, double-double · 5.34x · +14.4%');
  assert.strictEqual(k.url, 'https://kalshi.com/markets/kxnbagame/game/kxnbagame-26nov30wascha');
  assert.deepStrictEqual(k.description.split('\n').slice(0, 11).map(l => l.split(' ')[0]), ['🏀', '**SGP', '**15+**', '**Double-Double**', '───────────────', '💰', '⬇️']);
  assert.ok(k.description.includes('⬇️ Down to 4.91x (+391)'));   // 5.34 less 10% is 4.806; 5% over fair is 4.67 x 1.05 = 4.9035, the higher
  assert.ok(k.description.includes('🏀 **WSH** · Sat, Sep 8 · <t:') && k.description.includes('**SGP +434**') && k.description.includes('💰 5.34x · '));
  assert.ok(!/Open|kalshi\.com/.test(k.description) && k.description.split('\n').length === 7);   // no link line: the heading is the link
  // with the combo's own ticker on the row: the heading and the one link line are the combo's address
  // as Kalshi's app shares it, whether or not this app's address is known. A ticker that
  // is not one is not used.
  const KC = 'https://kalshi.com/s/m/KXMVECROSSCATEGORY-S2026ABC/123DEF';
  for (const env of [{}, { PUBLIC_URL: 'https://app.example/' }]) {
    const kc = A.embed(A.settings(env), 'kalshinba', Object.assign({}, kal, { combo: 'KXMVECROSSCATEGORY-S2026ABC-123DEF' }));
    assert.strictEqual(kc.url, KC);
    assert.strictEqual(kc.description.split('\n')[7], `**[Open combo ↗](${KC})**`);
    assert.ok(!kc.description.includes('/k/'));
  }
  // the picture's message, the one the channel gets: its one Link is the same address (Max, 12-23: "Add link to bot too")
  const kp = A.embed(A.settings({}), 'kalshinba', Object.assign({}, kal, { combo: 'KXMVECROSSCATEGORY-S2026ABC-123DEF' }), { pic: true });
  assert.strictEqual(kp.description, `**[Link ↗](${KC})**`);
  const kx = A.embed(A.settings({}), 'kalshinba', Object.assign({}, kal, { combo: 'x"><script>' }));
  assert.ok(kx.url === kal.url && !/Open|combos/.test(kx.description));
  // the game on every message (Max, 12-2: the grading bot could not tell which game). A Kalshi row names it
  // by Kalshi's own code, the date and then the away and home teams run together, cut at the player's team.
  const G = A.gameName, NV = [{ id: 'uuid-1', name: 'TOR @ SAS', starts: T + 3600e3 }, { id: 'uuid-2', name: 'MIA v WAS', starts: T + 90000e3 }];
  assert.strictEqual(G({ event: '26DEC02LALNOP', team: 'LAL' }), 'LAL @ NOP');
  assert.strictEqual(G({ event: '26DEC02LALNOP', team: 'NOP' }), 'LAL @ NOP');
  assert.strictEqual(G({ event: '26DEC06HOUPIT', team: 'PIT' }), 'HOU @ PIT');
  assert.strictEqual(G({ event: '26DEC06GBNO', team: 'GB' }), 'GB @ NO');
  assert.strictEqual(G({ event: '26DEC06GBNO', team: 'NO' }), 'GB @ NO');
  assert.strictEqual(G({ event: '26DEC14PITJAC', team: 'JAX' }), 'PIT @ JAX');   // the data's JAX is Kalshi's JAC
  assert.strictEqual(G({ event: '26DEC14PITJAC', team: 'PIT' }), 'PIT @ JAX');
  assert.strictEqual(G({ event: '26DEC14WASDAL', team: 'WSH' }), 'WSH @ DAL');
  for (const [ev, tm, g] of [['NOPBKN', 'NO', 'NOP @ BKN'], ['NOPBKN', 'BKN', 'NOP @ BKN'], ['GSWLAL', 'GS', 'GSW @ LAL'], ['LALGSW', 'GS', 'LAL @ GSW'], ['SASDAL', 'SA', 'SAS @ DAL'], ['NYKSAS', 'NY', 'NYK @ SAS'],
    ['JACNO', 'JAX', 'JAX @ NO'], ['LACKC', 'LAC', 'LAC @ KC'], ['NJOTT', 'NJ', 'NJ @ OTT'], ['MIADUKE', 'MIA', 'MIA @ DUKE'], ['DUKEUNC', 'DUKE', 'DUKE @ UNC']])   // a code short of Kalshi's (Max, 12-26: "NO @ PBKN")
    assert.strictEqual(G({ event: '26DEC26' + ev, team: tm }), g);
  assert.strictEqual(G({ event: '26DEC02INDATL', team: '' }), 'IND @ ATL');      // no team on the row: six letters are 3 and 3
  assert.strictEqual(G({ event: '26DEC02CALUTAH', team: 'CBB' }), '');           // a college code can't be cut without a team
  assert.strictEqual(G({ event: '26DEC02CALUTAH', team: 'CBB', player: 'CAL @ UTAH' }), 'CAL @ UTAH');   // a slip on a game's lines: its "player" is the game
  assert.strictEqual(G({ event: 'nba-den-phi-2026-12-02', team: 'PHI' }), 'DEN @ PHI');   // Polymarket's slug
  assert.strictEqual(G({ event: 'uuid-1', team: 'NBA', player: 'Victor Wembanyama' }, NV), 'TOR @ SAS');   // Novig's own name for its event
  assert.strictEqual(G({ id: 'uuid-2', team: 'NBA', player: 'MIA v WAS' }, NV), 'MIA v WAS');
  assert.strictEqual(G({ event: 'x', team: 'SAS', starts: T + 3300e3 }, NV), 'TOR @ SAS');   // by his team and the start, where the code says nothing
  assert.strictEqual(G({ event: 'x', team: 'SAS', starts: T + 90000e3 }, NV), '');
  assert.strictEqual(G({ event: 'x', team: 'MEM', game: 'MEM @ DAL' }, NV), 'MEM @ DAL');
  assert.strictEqual(G({ player: 'Nikola Jokic + Jamal Murray', team: 'DEN', event: 'g1' }), '');
  assert.strictEqual(G(null), '');
  const first = e => e.description.split('\n').find(l => l.startsWith('🏀')).replace(/ · Sat, Sep 8 · <t:\d+:t>$/, '').replace(/\*\*/g, '');
  const kg = Object.assign({}, kal, { team: 'WAS', event: '26NOV30WASCHA' });
  assert.strictEqual(first(A.embed(A.settings({}), 'kalshinba', kg)), '🏀 WAS @ CHA');                       // the row's own code, with no game handed in
  assert.strictEqual(first(A.embed(A.settings({}), 'kalshinba', kg, { game: 'WAS v CHA' })), '🏀 WAS v CHA');   // the caller's game first
  assert.strictEqual(first(A.embed(A.settings({}), 'kalshicbb', Object.assign({}, kal, { player: 'TA&M @ TCU', team: 'CBB', label: 'TA&M wins by over 3.5 · Under 150.5' }))), '🏀 TA&M @ TCU');
  assert.strictEqual(first(A.embed(A.settings({}), 'nba', row({}))), '🏀 MEM');   // nothing names the game: the team, as before
  posts = [];
  await a.push('kalshinba', kg, a.gameName(kg, NV));
  assert.ok(posts[0].embeds[0].description.startsWith('🏀 **WAS @ CHA** · Sat, Sep 8 · <t:') && posts[0].embeds[0].description.includes(' · ⚖️ Fair +367'));
  // the date of the game, in words (Max, 12-2): the start's date in the East, so a 10 PM Eastern tip is that
  // day and not the next (it is 3 AM the next day in UTC). ALERT_TZ moves it; a zone that is not one is the East.
  const tip = Date.UTC(2026, 11, 3, 3, 0), on = (env, starts) => A.embed(A.settings(env), 'nba', row({ starts })).description.split('\n').find(l => l.startsWith('🏀'));
  assert.strictEqual(on({}, tip), '🏀 **MEM** · Wed, Dec 2 · <t:' + tip / 1000 + ':t>');
  assert.strictEqual(on({ ALERT_TZ: 'UTC' }, tip), '🏀 **MEM** · Thu, Dec 3 · <t:' + tip / 1000 + ':t>');
  assert.strictEqual(on({ ALERT_TZ: 'Not/AZone' }, tip), '🏀 **MEM** · Wed, Dec 2 · <t:' + tip / 1000 + ':t>');
  assert.strictEqual(on({}, 0), '🏀 **MEM**');
  await assert.rejects(a.push('nba', row({ slip_x: 0 })), /no price/);
  assert.deepStrictEqual(await mk({ ALERTS_DRY_RUN: '1' }).push('nba', row({})), { ok: true, dry: true });
  assert.ok(!JSON.stringify([logs, a.status()]).includes('SECRET'));
  // The picture of the slip (Max, 12-8: "Can you actually make a picture??? Every time").
  const PNG = Buffer.from('89504e470d0a1a0a00', 'hex');
  let specs = [];
  const pa = mk({ ALERTS_ENABLED: '' }, async sp => { specs.push(sp); return PNG; });
  posts = [];
  await pa.push('nba', row({}), 'MEM @ DAL');
  const pe = posts[0].embeds[0];
  assert.ok(posts[0].file && posts[0].file.name === 'slip.png' && posts[0].file.type === 'image/png');
  assert.deepStrictEqual(posts[0].attachments, [{ id: 0, filename: 'slip.png' }]);
  assert.strictEqual(pe.image.url, 'attachment://slip.png');
  // nothing above the picture but the link (Max, 12-8: "Remove top words. Just say Link or something")
  assert.ok(!pe.title && !pe.author);
  assert.ok(/^\*\*\[Link ↗\]\(https:\/\/novig\.onelink\.me\/[^)]+\)\*\* · \[Computer ↗\]\(https:\/\/novig\.com\/events\//.test(pe.description));
  assert.ok(/^EV Collective · MEM @ DAL · Sat, Sep 8 · \d{1,2}:\d\d [AP]M E[DS]T$/.test(pe.footer.text), pe.footer.text);   // the game in words, for the grading bot
  assert.ok(!('spec' in JSON.parse(JSON.stringify(pe))));                              // the spec is not sent to Discord
  const sp = specs[0];
  assert.deepStrictEqual([sp.book, sp.game, sp.badge, sp.count, sp.price, sp.decimal, sp.tag], ['Novig', 'MEM Grizzlies @ DAL Mavericks', 'SGP', '2 Pick Parlay', '3.75x', '(+275)', '']);
  assert.deepStrictEqual(sp.legs, [['13+', 'Cam Spencer Points'], ['3+', 'Cam Spencer Threes']]);
  assert.deepStrictEqual(sp.stats, [['EV', '+7.1%', 'good'], ['QK', '0.60u'], ['Bet down to', '3.68x (+268)'], ['Fair', '+250']]);   // four boxes (Max, 12-8)
  assert.deepStrictEqual(A.embed(A.settings({}), 'nba', row({ gtd: 'Cam Spencer (knee)' })).spec.notes, []);   // no game-time decision on the picture
  // teams in full on the picture, DraftKings' way (Max, 12-8); other sports and names already full stay as they are
  assert.strictEqual(A.teamNames('kalshinba3', 'GS @ NO'), 'GS Warriors @ NO Pelicans');
  assert.strictEqual(A.teamNames('pxnfl', 'PIT @ JAX'), 'PIT Steelers @ JAX Jaguars');
  assert.strictEqual(A.teamNames('nfl', 'LAR @ SEA'), 'LA Rams @ SEA Seahawks');
  assert.strictEqual(A.teamNames('nhl', 'TBL @ VGK'), 'TB Lightning @ VGK Golden Knights');
  assert.strictEqual(A.teamNames('cbb', 'CAL @ UTAH'), 'CAL @ UTAH');
  // a college row's own names (scan.py's team_names, off Novig): the game and the legs in full, DraftKings' way
  const ou = A.embed(A.settings({}), 'cbb', row({ player: 'ALST @ OU', team: 'CBB', label: 'OU team total Under 79.5 · Under 135.5',
    team_names: { ALST: 'Alabama State', OU: 'Oklahoma' } }), { game: 'ALST @ OU' });
  assert.strictEqual(ou.spec.game, 'Alabama State @ Oklahoma');
  assert.deepStrictEqual(ou.spec.legs, [['Under 79.5', 'Oklahoma Team Total'], ['Under 135.5', 'Game Total']]);
  assert.ok(ou.description.startsWith('🏀 **ALST @ OU**'));   // the text keeps the codes, for the grading bot
  assert.strictEqual(A.teamNames('soccer', 'Arsenal v Chelsea'), 'Arsenal v Chelsea');
  assert.ok(/^Sat, Sep 8 · \d{1,2}:\d\d [AP]M E[DS]T$/.test(sp.when), sp.when);
  assert.strictEqual(sp.book_logo, 'public/logos/novig.png');
  // a picture that can't be drawn: the message goes as text, as before
  posts = [];
  await mk({ ALERTS_ENABLED: '' }, async () => { throw new Error('no python'); }).push('kalshinba', kal, '');
  assert.ok(!posts[0].file && posts[0].embeds[0].description.includes('💰 5.34x'));
  assert.ok(logs.some(l => l.includes('sent as text: no python')));
  // an edit (MOVED UP) carries a new picture in place of the old one
  calls = []; specs = [];
  const pu = mk({}, async s2 => { specs.push(s2); return PNG; });
  pu.consider('nba', row({}), { game: 'MEM @ DAL' }); await pu.flush();
  pu.consider('nba', row({ slip_x: 3.92, ev: 0.12, fair: 250 }), { game: 'MEM @ DAL' }); await pu.flush();
  assert.ok(calls.some(c => typeof c === 'string' && c.startsWith('PATCH ')));
  assert.strictEqual(specs[1].tag, 'MOVED UP');
  assert.ok(specs[1].notes[0].includes('EV +7.1% → +12.0%'));
  // a Kalshi slip's legs in Kalshi's own words under each, with its Yes or No (Max, 12-16: "+1.5 MIA" was bet as
  // MEM -1.5; Kalshi's slip says "No · MEM Grizzlies win by over 1.5 points in 1H"). Not on another book's slip.
  const kw = r => A.embed(A.settings({}), 'kalshinba', Object.assign({}, kal, r), { pic: true }).spec.legs;
  const miaMem = { player: 'MIA @ MEM', team: 'NBA', event: '26DEC16MIAMEM', label: 'MIA +1.5 1H · Over 118.5 1H',
    legs: [{ id: 'KXNBA1HSPREAD-26DEC16MIAMEM-MEM2', yes: false }, { id: 'KXNBA1HTOTAL-26DEC16MIAMEM-118', yes: true }] };
  assert.deepStrictEqual(kw(miaMem), [['+1.5', 'MIA Heat Spread (1H)', ['No', 'MEM Grizzlies win by over 1.5 points in 1H']],
                                      ['Over 118.5', 'Game Total (1H)']]);   // only the spread has the line (Max, 12-20);
  // a first half named after the number is in the slip's shape like the rest (Max, 12-20: "Make consistent")
  // a side the words don't agree with the row's own Yes / No: no line, rather than a wrong one
  assert.deepStrictEqual(kw(Object.assign({}, miaMem, { legs: [{ id: 'a', yes: true }, { id: 'b', yes: true }] }))[0], ['+1.5', 'MIA Heat Spread (1H)']);
  assert.deepStrictEqual(A.kalshiWords(['Under 5.5', 'Jalen Duren Rebounds'], { yes: false }), ['No', 'Jalen Duren: 6+ rebounds']);
  assert.deepStrictEqual(A.embed(A.settings({}), 'kalshinhl', row({ player: 'Alex Tuch + Tom Wilson', label: 'Tuch 2+ points · WSH -1.5', team: 'BUF', event: '26DEC16BUFWSH' })).spec.legs[1][2], ['Yes', 'WSH Capitals win by over 1.5 goals']);
  assert.deepStrictEqual(A.kalshiWords(['15+', 'Jalen Duren Points'], null), ['Yes', 'Jalen Duren: 15+ points']);
  assert.deepStrictEqual(A.kalshiWords(['Under 220.5', 'Game Total'], null), ['No', 'Over 220.5 points']);
  assert.strictEqual(A.kalshiWords(['', 'Nikola Jokic Double-Double'], null), null);
  // a first quarter's total as well as a half's (Max, 12-16, NYK @ NOP Over 57.5 1Q + Over 115.5 1H: "Only did one leg")
  assert.deepStrictEqual(kw({ player: 'NYK @ NOP', team: 'NBA', event: '26DEC16NYKNOP', label: 'Over 57.5 1Q · Over 115.5 1H',
    legs: [{ id: 'KXNBA1QTOTAL-26DEC16NYKNOP-57', yes: true }, { id: 'KXNBA1HTOTAL-26DEC16NYKNOP-115', yes: true }] }).map(l => l[2]),
    [undefined, undefined]);   // totals: no line since 12-20
  assert.deepStrictEqual(A.kalshiWords(['', 'Over 57.5 1Q'], { yes: true }), ['Yes', 'Over 57.5 points in 1Q']);
  // a player's legs: none (Max, 12-20, of "28+ Anthony Richardson Sr. Pass Attempts" with "Kalshi: Yes 28+ ..." under it)
  assert.ok(kw({ player: 'Jalen Duren', team: 'DET', label: '15+ points · 6+ rebounds', legs: [{ id: 'a', yes: true }, { id: 'b', yes: true }] }).every(l => l.length === 2));
  assert.deepStrictEqual(A.kalshiWords(['-2.5', 'NO Pelicans Spread (1Q)'], { yes: true }, 'NY Knicks @ NO Pelicans'), ['Yes', 'NO Pelicans win by over 2.5 points in 1Q']);
  assert.deepStrictEqual(A.kalshiWords(['Double-Double', 'Nikola Jokic'], { yes: true }), ['Yes', 'Double-Double Nikola Jokic']);
  assert.ok(A.embed(A.settings({}), 'nba', row({ player: 'MIA @ MEM', label: 'MIA +1.5 1H · Over 118.5 1H' })).spec.legs.every(l => l.length === 2));
  // the real drawing: slip_image.py makes a PNG of the slip (and one with Kalshi's words under its legs)
  const kreal = await A.drawSlip(A.embed(A.settings({}), 'kalshinba', Object.assign({}, kal, miaMem), { pic: true }).spec);
  assert.ok(kreal.readUInt32BE(0) === 0x89504e47 && kreal.readUInt32BE(16) === 1000);
  const real = await A.drawSlip(sp);
  assert.ok(real.readUInt32BE(0) === 0x89504e47 && real.length > 10000);
  assert.strictEqual(real.readUInt32BE(16), 1000);   // 1000 px wide
  console.log('novig alerts: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });
