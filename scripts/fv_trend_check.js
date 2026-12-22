// Which way a fair value is moving (Max, 12-16: "Do you think we should show a trend of what the FV is doing? Like if
// it's going up or down?", 12-17 after the mock-up: "Sure. Let's do it"): legTrail.js, server.js nvTrend / nvLegTrend,
// utils/slipview.js legTrend / slipTrend. A real server.js, a stand-in for every Python script
// (scripts/fixtures/kalshi_group_stub.py) whose leg refresh moves one leg, an NFL board and a kept trail
// (leg_trail.json) in a temporary state directory, then the pages in Chromium. No network, no real key.
//   1. The trail by itself: a sample a tick, a stale read left out, the nearest tick, two hours kept, saved and read back.
//   2. A leg that moved 1.5 points or more in 30 minutes carries what it was; one that didn't carries nothing.
//   3. A slip carries its fair of an hour ago, priced at its legs' fairs then (legFair's own sums); a slip with a leg
//      the trail has no fair for carries none.
//   4. No number moves: with FV_TREND=0 the same rows have the same p, fair, j, EV and stake, and no trend.
//   5. The Live FVs read says the leg's trend too.
//   6. The pages: a slip's page on the Novig tab and on Compare says it (the Fair box, the line over "Priced", the leg);
//      Live FVs says it in the leg's breakdown.
//   7. A server with no trail keeps one by itself (leg_trail.json, the legs on its boards). The boards are not changed.
// Expected final line: "ALL FV TREND CHECKS PASS"   (about half a minute)
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const near = (a, b, e = 1e-6) => typeof a === 'number' && Math.abs(a - b) < e;

// ---- 1. the trail by itself
const TR = require(path.join(ROOT, 'legTrail.js')), LF = require(path.join(ROOT, 'legFair.js'));
{
  const T = TR.make(), t0 = 1e9;
  const idx = (p, at, q) => new Map([['nfl|a|rec|4.5', { over: { p, at }, under: { p: 1 - p, at } }]].concat(q ? [['nfl|b|yds|50.5', { over: { p: q, at } }]] : []));
  for (let i = 0; i <= 12; i++) TR.sample(T, idx(0.40 + i * 0.01, t0 + i * 300 - 5, i >= 6 ? 0.5 : 0), t0 + i * 300);
  const now = t0 + 3600 + 40;
  ok(T.ticks.length === 13 && T.legs.size === 3, `1. a sample a tick, a leg and side (${T.ticks.length} ticks, ${T.legs.size} legs)`);
  ok(near(TR.was(T, 'nfl|a|rec|4.5#over', 3600, now), 0.40) && near(TR.was(T, 'nfl|a|rec|4.5#under', 1800, now), 0.54), '... what a leg was an hour and 30 minutes ago');
  ok(TR.was(T, 'nfl|b|yds|50.5#over', 3600, now) === null && near(TR.was(T, 'nfl|b|yds|50.5#over', 1800, now), 0.5), '... a leg first seen 30 minutes ago has no hour ago');
  ok(TR.was(T, 'nfl|a|rec|4.5#over', 5400, now) === null, '... no tick near the time asked: nothing');
  const W = TR.index(T, 3600, now);
  ok(W.size === 1 && near(W.get('nfl|a|rec|4.5').over.p, 0.40) && W.get('nfl|a|rec|4.5').over.at > 1e12, '... the legs of an hour ago as an index legFair reads');
  TR.sample(T, new Map([['nfl|a|rec|4.5', { over: { p: 0.6, at: now + 300 - 1300 } }]]), now + 300);
  ok(TR.was(T, 'nfl|a|rec|4.5#over', 0, now + 300) === null, '... a read over 20 minutes old is not a sample');
  const back = TR.load(TR.dump(T), now + 300);
  ok(back.ticks.join() === T.ticks.join() && near(TR.was(back, 'nfl|a|rec|4.5#over', 3600, now), 0.40), '... saved and read back');
  const late = TR.load(TR.dump(T), now + 3 * 3600);
  ok(!late.ticks.length && !late.legs.size && !TR.load('not json', now).ticks.length, '... over two hours old, or unreadable: an empty trail');
}

const now = Date.now(), nowS = now / 1000, starts = now + 6 * 3600e3;
const K = (k, st = starts) => k + '|' + require(require('path').join(__dirname, '..', 'legFair.js')).gameDay(st);   // a prop's key has its game's day (12-22)
const U = n => `0000000${n}-aaaa-4bbb-8ccc-00000000000${n}`;
const leg = (id, stat, line, side, p, text) => ({ id, stat, line, side, p, fair: 0, text });
const nov = { key: `${U(1)},${U(2)}`, type: 'row', player: 'Isaiah Likely', team: 'BAL', game: 'BAL @ PIT', label: 'U4.5 REC · U50.5 YDS',
  r: 0.8, j: 0.4, fair: 150, slip_x: 2.9, ev: 0.16, qk: 100, wager: 250, at: nowS - 600, starts,
  legs: [leg(U(1), 'rec', 4.5, 'under', 0.55, 'U4.5 REC'), leg(U(2), 'yds', 50.5, 'under', 0.52, 'U50.5 YDS')] };
const nov2 = { key: `${U(1)},${U(3)}`, type: 'row', player: 'Isaiah Likely', team: 'BAL', game: 'BAL @ PIT', label: 'U4.5 REC · U2.5 CAR',
  r: 0.2, j: 0.3, fair: 230, slip_x: 3.6, ev: 0.08, qk: 60, wager: 150, at: nowS - 300, starts,
  legs: [leg(U(1), 'rec', 4.5, 'under', 0.56, 'U4.5 REC'), leg(U(3), 'car', 2.5, 'under', 0.6, 'U2.5 CAR')] };
const REC = K('nfl|isaiah likely|rec|4.5'), YDS = K('nfl|isaiah likely|yds|50.5');
// the refresh: receptions read at 0.58 Under. The trail: 0.50 an hour ago, 0.54 thirty minutes ago; yards 0.52 all along.
const MOVE = { [REC]: { over: 0.42, under: 0.58 } };
const TRAIL = { v: 1, step: TR.STEP, ticks: [Math.round(nowS - 3600), Math.round(nowS - 1800), Math.round(nowS - 10)],
  legs: { [REC + '#under']: [0.50, 0.54, 0.55], [REC + '#over']: [0.50, 0.46, 0.45], [YDS + '#under']: [0.52, 0.52, 0.52] } };

function boot(dir, extra, trail) {
  fs.chmodSync(STUB, 0o755);
  fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({ 'nfl:0': { started: now, finished: now, total: 2, done: 2, rows: [nov, nov2] } }));
  fs.writeFileSync(path.join(dir, 'moves.json'), JSON.stringify(MOVE));
  if (trail) fs.writeFileSync(path.join(dir, 'leg_trail.json'), JSON.stringify(TRAIL));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const env = Object.assign({}, process.env, { PORT: String(port), INJURY_REPORT: '0', NBA_DATA_DIR: dir, NOVIG_LIVE_DIR: '', PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'),
    STUB_SECS: '1', STUB_LEGFV: path.join(dir, 'moves.json'), STUB_LEGSECS: '0', LEG_REFRESH_S: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', BOOK_PRICES: '0' }, extra || {});
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'FV_TREND', 'FV_TREND_STEP_S', 'FV_TREND_LEG_PTS', 'FV_TREND_SLIP_PCT']) if (!(extra && k in extra)) delete env[k];
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.port = port; p.out = '';
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up(p) { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${p.port}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); }
async function get(p, url) {
  const r = await fetch(`http://127.0.0.1:${p.port}${url}`, { headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER } });
  let j = null; try { j = await r.json(); } catch (_) {}
  return { s: r.status, j };
}
// the board's rows once the refresh's read (receptions at 0.58) is in them
async function rows(p) {
  let a = null, b = null;
  for (let i = 0; i < 60; i++) {
    const r = await get(p, '/api/nba/novig-scan?league=nfl&min=-100');
    a = ((r.j && r.j.rows) || []).find(x => x.key === nov.key); b = ((r.j && r.j.rows) || []).find(x => x.key === nov2.key);
    if (a && near(a.legs[0].p, 0.58)) break;
    await sleep(250);
  }
  return [a, b];
}
const NUMS = r => JSON.stringify([r.j, r.fair, r.ev, r.qk, r.wager, r.slip_x, r.legs.map(L => [L.p, L.fair])]);

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fv-trend-')), dir0 = fs.mkdtempSync(path.join(os.tmpdir(), 'fv-trend-off-')), dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'fv-trend-new-'));
  const srv = boot(dir, null, true), off = boot(dir0, { FV_TREND: '0' }, true), fresh = boot(dir2, { FV_TREND_STEP_S: '30' }, false);
  try {
    await up(srv); await up(off); await up(fresh);
    const before = fs.readFileSync(path.join(dir, 'novig_scan_boards.json'), 'utf8');
    const [a, b] = await rows(srv);
    ok(a && near(a.legs[0].p, 0.58), `the refresh's read is in the row (${a && a.legs[0].p})`);
    ok(a && a.legs[0].tr && near(a.legs[0].tr.p, 0.54) && a.legs[0].tr.m === 30, `2. receptions, 0.54 thirty minutes ago and 0.58 now: the leg says so (${a && JSON.stringify(a.legs[0].tr)})`);
    ok(a && !a.legs[1].tr, '... yards, where it was: nothing on the leg');
    const jw = LF.moveJoint(nov, [0.55, 0.52], [0.50, 0.52]), jn = LF.moveJoint(nov, [0.55, 0.52], [0.58, 0.52]);
    ok(a && near(a.j, jn, 1e-9), `the slip at its legs now (${a && a.j})`);
    ok(a && a.tr && near(a.tr.j, jw, 1e-9) && a.tr.m === 60, `3. the slip's fair an hour ago, at its legs' fairs then: ${jw.toFixed(4)} (${a && JSON.stringify(a.tr)})`);
    ok(b && b.legs[0].tr && near(b.legs[0].tr.p, 0.54) && !b.tr, '... a slip with a leg the trail has no fair for (carries): its leg says it, the slip none');
    const [a0, b0] = await rows(off);
    ok(a0 && b0 && !a0.tr && !b0.tr && a0.legs.concat(b0.legs).every(L => !L.tr), '4. FV_TREND=0: no trend on a row or a leg');
    ok(a && a0 && NUMS(a) === NUMS(a0) && NUMS(b) === NUMS(b0), `... and the same p, fair, j, EV and stake with it on (${a && NUMS(a)})`);
    let r = await get(srv, '/api/nba/live-fv?sport=nfl');
    const x = ((r.j && r.j.legs) || []).find(L => L.key === REC), y = ((r.j && r.j.legs) || []).find(L => L.key === YDS);
    ok(x && x.tr && near(x.tr.p, 0.54) && x.tr.m === 30 && y && !y.tr, `5. the Live FVs read: receptions' trend, none on yards (${x && JSON.stringify(x.tr)})`);

    // 6. the pages
    let chromium = null;
    try { ({ chromium } = require('playwright')); } catch (_) {}
    if (!chromium) console.log('(no Playwright here: the pages are not drawn)');
    else {
      const br = await chromium.launch();
      const errs = [];
      const page = async (url, ls) => {
        const pg = await br.newPage({ viewport: { width: 390, height: 844 } });
        pg.on('pageerror', e => errs.push(url + ': ' + e.message));
        await pg.addInitScript(([s, o, l]) => { localStorage.setItem('nbaScanKey', s); localStorage.setItem('nbaScanKalshiKey', o); localStorage.setItem('cardsOpen', 'all'); for (const [k, v] of Object.entries(l)) localStorage.setItem(k, JSON.stringify(v)); }, [SCAN, OWNER, ls]);
        await pg.goto(`http://127.0.0.1:${srv.port}${url}`);
        return pg;
      };
      const slipPage = async (pg, what) => {
        await pg.waitForSelector('.slip', { timeout: 8000 }).catch(() => console.log(`(${what}: no slip drawn: ${errs.join('; ')})`));
        // (a tap on the slip's words: its price box is a link on a phone)
        for (const e of await pg.$$('.slip')) if (((await e.getAttribute('data-k')) || '').endsWith(nov.key)) { await e.click({ position: { x: 30, y: 14 } }).catch(() => {}); break; }
        await pg.waitForSelector('#sheet .tk', { timeout: 5000 }).catch(() => {});
        const box = await pg.$eval('#sheet .tktr', e => [e.className, e.textContent]).catch(() => null);
        const sub = await pg.$eval('#sheet .tkst .trs', e => [e.className, e.textContent]).catch(() => null);
        const legs = await pg.$$eval('#sheet .tleg', es => es.map(e => [e.querySelector('.tln').textContent, (e.querySelector('.tlt') || {}).textContent || '']));
        const am = p => (p >= 0.5 ? '−' + Math.round(100 * p / (1 - p)) : '+' + Math.round(100 * (1 - p) / p));
        ok(box && /\bup\b/.test(box[0]) && /▲ More likely than an hour ago/.test(box[1]) && box[1].includes(`Fair ${am(jw)} an hour ago, ${am(jn)} now.`) && /the EV was [+−][\d.]+%, now [+−][\d.]+%/.test(box[1]) && !/Rescan/.test(box[1]),
           `6. ${what}: the line over "Priced" (${box && box[1]})`);
        ok(sub && /\bup\b/.test(sub[0]) && sub[1] === `▲ ${am(jw)} 1h`, `... the fair an hour ago under the Fair box's number (${sub && sub[1]})`);
        const rec = legs.find(l => /REC/.test(l[0])), yd = legs.find(l => /YDS|yards/i.test(l[0]));
        ok(rec && rec[1] === `▲ 4.0 pts in 30m · was ${am(0.54)}` && yd && yd[1] === '', `... the leg that moved says it, the other nothing (${JSON.stringify(legs)})`);
        if (process.env.FV_TREND_SHOT) { await pg.waitForTimeout(700); await pg.setViewportSize({ width: 390, height: 1100 }); await pg.waitForTimeout(300); }
        if (process.env.FV_TREND_SHOT) await pg.screenshot({ path: process.env.FV_TREND_SHOT + '.' + what.replace(/\W+/g, '') + '.png' });
        await pg.close();
      };
      await slipPage(await page('/nba_scan.html', { nbaNovigScan: { league: 'nfl', minev: -100 } }), 'the Novig tab');
      await slipPage(await page('/best.html', { bestBoard: { sport: 'nfl', minev: -100 } }), 'Compare');
      const pg = await page('/live_fv.html', { liveFv: { sport: 'nfl' } });
      await pg.waitForSelector('.r', { timeout: 8000 }).catch(() => {});
      await pg.click('.r:has-text("U4.5 REC")').catch(() => {});
      const det = await pg.$eval('.det', d => d.textContent).catch(() => '');
      ok(/▲ 4\.0 pts in 30m \(was 54\.0%, −117\)/.test(det), `... Live FVs, the leg's breakdown (${det.slice(-260)})`);
      ok(!errs.length, `... no page errors (${errs.join('; ')})`);
      await br.close();
    }
    // 7. a server with no trail keeps one by itself
    const tf = path.join(dir2, 'leg_trail.json');
    for (let i = 0; i < 100 && !fs.existsSync(tf); i++) await sleep(250);
    let kept = null; try { kept = JSON.parse(fs.readFileSync(tf, 'utf8')); } catch (_) {}
    ok(kept && kept.ticks.length >= 1 && kept.legs[YDS + '#under'] && near(kept.legs[YDS + '#under'][0], 0.52) && near(kept.legs[REC + '#under'].slice(-1)[0], 0.58),
       `7. no trail kept: the server starts one, every leg at its fair now (${kept && Object.keys(kept.legs).length} legs, ${kept && kept.ticks.length} tick)`);
    const [f1] = await rows(fresh);
    ok(f1 && !f1.tr && !f1.legs[0].tr, '... and says nothing until it has 30 minutes of it');
    ok(fs.readFileSync(path.join(dir, 'novig_scan_boards.json'), 'utf8') === before, '... the boards are not changed');
  } catch (e) { fails++; console.log('FAIL ' + e.stack); console.log(srv.out.slice(-2000)); }
  finally { srv.kill(); off.kill(); fresh.kill(); }
  console.log(fails ? `${fails} FV TREND CHECK(S) FAILED` : 'ALL FV TREND CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
