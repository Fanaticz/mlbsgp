// The Underdog tab (Max, 12-30: "I basically want to tell it what boost I have, it does the matching to our FVs, and it gives me
// the best [p]lay. These will be non SGPs"): public/utils/udslip.js, server.js /api/nba/underdog, public/underdog.html. A real
// server.js, a stand-in for underdog.py (scripts/fixtures/kalshi_group_stub.py), the page in Chromium. No network, no real key.
//   1. A slip's EV by hand: standard, flex, each kind of boost, the boost's extra counted as credit.
//   2. The slip found is the best there is, set beside every slip on made-up boards; one pick a game, always.
//   3. The route: both passcodes; two presses at once are one read of Underdog; a second inside a minute is none; a refusal is said.
//   4. The page: the best slip first, a new boost answered with no new read, ✕ leaves a pick out, nothing off the side of a phone.
// Expected final line: "ALL UNDERDOG CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const U = require(path.join(ROOT, 'public', 'utils', 'udslip.js'));
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;

// 1. by hand
const L = (p, m, gid) => ({ p, m, gid, starts: gid });
const two = [L(0.55, 1, 1), L(0.5, 1.1, 2)];   // hits 0.275, pays 3.85
let s = U.price(two, false, { kind: 'none' });
ok(near(s.hit, 0.275) && near(s.pays, 3.85) && near(s.ev, 0.275 * 3.85 - 1), `1. no boost (${s.ev})`);
s = U.price(two, false, { kind: 'profit', pct: 50 }, 0.7);
ok(near(s.ev, 0.275 * (3.85 + 2.85 * 0.5 * 0.7) - 1) && near(s.pays, 5.275) && near(s.cash, 3.85), `1. a 50% profit boost: the profit alone is boosted, the extra at 70c (${s.ev})`);
s = U.price(two, false, { kind: 'fixed', x: 5 }, 0.7);
ok(near(s.pays, 5.5) && near(s.ev, 0.275 * (3.85 + 1.65 * 0.7) - 1), `1. "pays 5x" in place of 3.5x (${s.pays})`);
s = U.price(two, false, { kind: 'nosweat' }, 0.7);
ok(near(s.ev, 0.275 * 3.85 + 0.725 * 0.7 - 1), `1. no sweat: the entry back in credit when it loses (${s.ev})`);
s = U.price(two, false, { kind: 'free' });
ok(near(s.ev, 0.275 * 2.85), `1. a bonus entry: the profit alone, nothing put in (${s.ev})`);
const three = [L(0.5, 1, 1), L(0.5, 1, 2), L(0.6, 0.9, 3)];
s = U.price(three, true, { kind: 'none' });   // all: 0.15 at 3.25 x 0.9; the third lost: 0.1 at 1.09; one of the others: 0.15 each at 1.09 x 0.9
ok(near(s.ev, 0.15 * 2.925 + 0.1 * 1.09 + 0.3 * 0.981 - 1) && near(s.any, 0.55), `1. flex: a losing pick's multiplier is out (${s.ev})`);

// 2. beside every slip
let seed = 5; const R = () => (seed = seed * 16807 % 2147483647) / 2147483647;
let missed = 0, twice = 0, tried = 0;
for (let k = 0; k < 60; k++) {
  const all = [];
  for (let g = 0; g < 6; g++) for (let j = 0; j < 4; j++) { const p = 0.1 + 0.6 * R(); all.push(L(p, (R() < 0.5 ? 1 : 0.534 / p) * (0.95 + 0.12 * R()), g)); }
  for (const b of [{ kind: 'none' }, { kind: 'profit', pct: 50 }, { kind: 'nosweat' }, { kind: 'free' }]) for (const flex of [false, true]) for (const n of [2, 3, 4]) {
    if (flex && n < 3) continue;
    let top = -9;
    const go = (g, a) => { if (a.length === n) { top = Math.max(top, U.price(a, flex, b).ev); return; } for (let h = g; h < 6; h++) for (const x of all) if (x.gid === h) go(h + 1, a.concat(x)); };
    go(0, []);
    const got = U.bestOf(all, n, flex, b);
    tried++; if (top - got.ev > 1e-9) missed++;
    if (new Set(got.legs.map(x => x.gid)).size !== n) twice++;
  }
}
ok(!missed && !twice, `2. the best of every slip, one pick a game (${tried} tried, ${missed} missed, ${twice} with a game twice)`);
ok(U.bestOf([L(0.6, 1, 1), L(0.6, 1, 1)], 2, false, { kind: 'none' }) === null, '2. two picks on one game make no slip');
ok(!U.best([L(0.1, 9, 1), L(0.1, 9, 2)], {}).length && U.best([L(0.1, 9, 1), L(0.1, 9, 2)], { long: true }).length === 1, '2. long shots only when asked for');

const soon = Date.now() + 6 * 3600e3;
const leg = (id, player, game, stat, line, side, p, m, ud, more) => Object.assign({ id, sport: 'nba', player, team: game.slice(0, 3), game, gid: game, starts: soon, stat, line, side, m, ud, p, src: 'novig' }, more);
const DATA = { at: 0, board: 40, known: 20, errors: [], seconds: 1, legs: [
  leg('a', 'Jayson Tatum', 'BOS @ CHI', 'pts', 27.5, 'over', 0.58, 1, '-112'), leg('b', 'Nikola Vucevic', 'BOS @ CHI', 'reb', 9.5, 'under', 0.57, 1, '-112'),
  leg('c', 'Shai Gilgeous-Alexander', 'OKC @ DEN', 'pra', 41.5, 'under', 0.56, 1, '-118'), leg('d', '<b>Bad</b> Name', 'NOP @ DET', 'dd', 0.5, 'over', 0.45, 1.2, '+160'),
  leg('e', 'David Pastrnak', 'BOS @ NYR', 'sog', 3.5, 'over', 0.5, 1.11, '+125', { sport: 'nhl' }), leg('z', 'Gone Already', 'LAL @ UTA', 'pts', 20.5, 'over', 0.9, 1, '-112', { starts: Date.now() - 1000 })] };

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'underdog-')), log = path.join(dir, 'stub.log');
  fs.chmodSync(STUB, 0o755);
  fs.writeFileSync(path.join(dir, 'ud.json'), JSON.stringify(DATA));
  const port = 20000 + Math.floor(Math.random() * 12000);
  const env = Object.assign({}, process.env, { PORT: String(port), INJURY_REPORT: '0', NBA_DATA_DIR: dir, NOVIG_LIVE_DIR: '', PYTHON: STUB, STUB_LOG: log, STUB_SECS: '1', LEG_REFRESH: '0',
    STUB_UNDERDOG: path.join(dir, 'ud.json'), NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '' });
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let said = ''; srv.stdout.on('data', c => { said += c; }); srv.stderr.on('data', c => { said += c; });
  const base = `http://127.0.0.1:${port}`;
  const get = async h => { const r = await fetch(base + '/api/nba/underdog', { headers: h }); return { s: r.status, j: await r.json().catch(() => null) }; };
  const both = { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER };
  const reads = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '').split('\n').filter(l => l.includes('"underdog.py"')).length;
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(base); break; } catch (_) { await sleep(200); } }
    // 3. the route
    let r = await get({ 'X-Scan-Key': SCAN });
    ok([401, 403, 423].includes(r.s) && !reads(), `3. the scanner passcode alone is turned away, Underdog not read (${r.s})`);
    fs.writeFileSync(log + '.udfail', '');
    r = await get(both);
    ok(r.s === 502 && /426/.test(r.j.error), `3. Underdog's refusal is said (${r.s}: ${r.j && r.j.error})`);
    fs.unlinkSync(log + '.udfail');
    const n = reads(), [a, b] = await Promise.all([get(both), get(both)]);
    ok(a.s === 200 && b.s === 200 && a.j.legs.length === 6 && reads() === n + 1, `3. two presses at once are one read (${reads() - n})`);
    await get(both);
    ok(reads() === n + 1, '3. a press inside the minute reads nothing');
    // 4. the page
    let chromium = null; try { ({ chromium } = require('playwright')); } catch (_) {}
    if (!chromium) console.log('(no Playwright here: the page is not drawn)');
    else {
      const br = await chromium.launch(), pg = await (await br.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })).newPage();
      const errs = []; pg.on('pageerror', e => errs.push(e.message));
      await pg.addInitScript(([k, kk]) => { localStorage.setItem('nbaScanKey', k); localStorage.setItem('nbaScanKalshiKey', kk); }, [SCAN, OWNER]);
      await pg.goto(base + '/underdog.html');
      ok(!(await pg.$('.card')), '4. nothing is read until Find is pressed');
      await pg.click('#go'); await pg.waitForSelector('.card.top');
      const evs = await pg.$$eval('.ev', x => x.map(e => parseFloat(e.textContent.replace('−', '-').replace('+', ''))));
      const want = U.best(DATA.legs.filter(x => x.id !== 'z'), { boost: { kind: 'profit', pct: 50 }, credit: 0.7, min: 2, max: 6 });
      ok(evs.length === want.length && evs.every((v, i) => near(v, 100 * want[i].ev, 0.051)), `4. the best EV first, as found here (${evs})`);
      const top = await pg.textContent('.card.top');
      ok(!/Gone Already/.test(top) && !(await pg.$('.nm b')), '4. a started game is out; a name is text, not html');
      const names = () => pg.$$eval('.card.top .nm', x => x.map(e => e.textContent));
      ok((await names()).some(x => x === 'Jayson Tatum Higher 27.5 PTS'), `4. a pick in Underdog's words (${await names()})`);
      if (process.env.SHOT) await pg.screenshot({ path: process.env.SHOT, fullPage: true });
      await pg.click('[data-out="a"]');
      ok(!(await names()).some(x => /Tatum/.test(x)) && (await names()).some(x => /Vucevic/.test(x)), '4. ✕ leaves him out, and his game\'s next pick comes in');
      await pg.click('#back');
      ok((await names()).some(x => /Tatum/.test(x)), '4. Put back');
      const was = reads();
      await pg.selectOption('#kind', 'fixed'); await pg.fill('#x', '20'); await pg.selectOption('#num', '3'); await sleep(400);
      ok((await pg.$$('.card')).length === 1 && /20\.00x|2[0-9]\.\d\dx/.test(await pg.textContent('.card.top .sub')) && reads() === was, `4. another boost, no new read (${await pg.textContent('.card.top .sub')})`);
      await pg.fill('#x', '3'); await sleep(400);
      ok(!(await pg.$('.card')) && /more than the usual 6\.5x/.test(await pg.textContent('#say')), '4. a set multiplier under the usual is asked again');
      ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '4. nothing off the side of a phone');
      await pg.goto(base + '/?sport=underdog');
      const fr = await (await pg.waitForSelector('#underdogFrame')).contentFrame();
      await fr.waitForSelector('#go');
      ok(await pg.$eval('#page-underdog', e => e.classList.contains('active')) && await pg.$eval('#sportBtnUnderdog', e => e.style.display !== 'none'), '4. its tab opens, in the ☰ menu');
      ok(!errs.length, `4. no page error (${errs})`);
      await br.close();
    }
  } catch (e) { fails++; console.log('FAIL ' + e.stack + '\n' + said.slice(-1500)); }
  finally { srv.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); }
  console.log(fails ? `${fails} FAILED` : 'ALL UNDERDOG CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
