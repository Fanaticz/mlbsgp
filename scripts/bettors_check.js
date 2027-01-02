#!/usr/bin/env node
// The Bettors page: server.js /api/bettors, public/bettors.html, off files combo_ids.py's own check makes (MAKE=dir). No network, no real key.
//   1. Behind both passcodes; a made-up ID is turned away. 2. The list, its sort and least bets. 3. One ID's pending and settled bets, the legs as a
//   bettor says them, Back. 4. Nothing off the side of a phone. 5. A parlay's bettors on the Parlays tab, to one and back; why a big bet has no bettor, and
//   a bet of the last minute still being matched (only while the recorder runs).
//   6. The layout it shares with the Parlays page (Max, 1-1: "more tabs at the bottom. We don't need all the words at the top"): six tabs at the bottom of a phone, the one on
//   screen marked and none on one bettor's page; no paragraph above the list until "?" is tapped; the table's header right under the toolbar; the last row clear of the tabs.
// SHOT=/tmp/x saves pictures. Expected final line: "ALL BETTORS CHECKS PASS"
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bettors-')), PY = process.env.PYTHON || 'python3';
const ok = (c, m) => { if (!c) { console.log('FAIL ' + m); process.exitCode = 1; throw new Error(m); } console.log('ok   ' + m); }, sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  execFileSync(PY, [path.join(__dirname, 'combo_ids_check.py')], { env: Object.assign({}, process.env, { MAKE: dir }), stdio: ['ignore', 'ignore', 'inherit'] });
  // the server's Python: combo_ids.py for real, any other script nothing
  const stub = path.join(dir, 'py'); fs.writeFileSync(stub, `#!/bin/sh\ncase "$1" in *combo_ids.py) exec ${PY} "$@";; esac\nexit 0\n`, { mode: 0o755 });
  const port = require('./_port')(), base = `http://127.0.0.1:${port}`, SCAN = 'scan-pass-1234', OWNER = 'owner-pass-1234', both = { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER };
  const env = { NOVIG_HOST: 'http://127.0.0.1:9', PATH: process.env.PATH, HOME: dir, PORT: String(port), PYTHON: stub, NBA_DATA_DIR: dir, INJURY_REPORT: '0', LEG_REFRESH: '0', NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_LIVE: '0' };
  const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: 'ignore' });
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(base); break; } catch (_) { await sleep(200); } }
    const get = async (q, h) => { const r = await fetch(base + '/api/bettors' + q, { headers: h }); return { s: r.status, j: await r.json().catch(() => null) }; };
    ok([401, 403, 423].includes((await get('', { 'X-Scan-Key': SCAN })).s), '1. the scanner passcode alone is turned away');
    ok((await get('?book=kalshi&id=../../etc', both)).s === 400 && (await get('?book=x&id=' + 'a'.repeat(16), both)).s === 400, '1. a made-up ID is turned away');
    const l = await get('', both); ok(l.s === 200 && l.j.rows.length === 3, '2. three IDs');
    let chromium = null; try { ({ chromium } = require('playwright')); } catch (_) {}
    if (!chromium) console.log('(no Playwright here: the page is not drawn)');
    else {
      const br = await chromium.launch(), pg = await (await br.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })).newPage(), errs = []; pg.setDefaultTimeout(8000);
      pg.on('pageerror', e => { errs.push(e.message); console.log('page error: ' + e.message); });
      await pg.addInitScript(([k, kk]) => { localStorage.setItem('nbaScanKey', k); localStorage.setItem('nbaScanKalshiKey', kk); }, [SCAN, OWNER]);
      const text = q => pg.$$eval(q, x => x.map(e => e.textContent.trim())), wide = () => pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), seen = q => pg.$eval(q, e => !!(e.offsetWidth || e.offsetHeight) && getComputedStyle(e).visibility !== 'hidden'), tabOn = () => pg.$$eval('#ptabs .on', x => x.map(e => e.dataset.tab).join()), shot = n => process.env.SHOT ? pg.screenshot({ path: process.env.SHOT + n + '.png' }) : null;
      await pg.goto(base + '/bettors.html'); await pg.waitForSelector('.br');
      ok((await text('.who')).join() === '#aaaaaa,You,#bbbbbb' && (await text('.br .m b')).join() === '+$61,+$13,—', `2. most bet first, our own marked, the profit after the fee (${await text('.who')}; ${await text('.br .m')})`);
      ok((await text('#sub'))[0] === '3 bettors' && /4 of 5 bets matched to one ID/.test((await text('#say'))[0]) && await seen('#sub') && await wide(), `2. how many bets were matched is said behind the "?", how many bettors in the header (${await text('#sub')})`); await shot('1');
      const box = q => pg.$eval(q, e => { const r = e.getBoundingClientRect(); return { t: Math.round(r.top), b: Math.round(r.bottom), l: Math.round(r.left), w: Math.round(r.width) }; }), vh = await pg.evaluate(() => innerHeight);
      const tabs = await box('#ptabs'), head = await box('.pghead'), bar = await box('#bar'), th = await box('.br'), last = await box('.br:last-of-type');
      ok((await text('#ptabs [data-tab]')).join() === 'Parlays,Alerts,Bettors,Big bets' && await tabOn() === 'all' && tabs.b === vh && tabs.l === 0 && tabs.w === 390, `6. four tabs along the bottom of a phone, Bettors marked (${await text('#ptabs [data-tab]')}; ${JSON.stringify(tabs)})`);
      ok(!(await pg.$('#mode, [data-m]')) && head.b - head.t <= 48 && (await text('#note'))[0] === '' && !(await seen('#note')) && !(await seen('#say')) && th.t >= bar.b && th.t - bar.b <= 8 && await pg.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--barh').trim() === document.getElementById('bar').offsetHeight + 'px'), `6. a one-line header, the toolbar, then the rows: no paragraph above them (header ${head.b - head.t}px, the table ${th.t - bar.b}px under the toolbar)`);
      ok(last.b <= tabs.t && await pg.evaluate(() => document.documentElement.scrollHeight - document.querySelector('.br:last-of-type').getBoundingClientRect().bottom - scrollY >= document.getElementById('ptabs').offsetHeight), '6. the last row is clear of the tabs, also at the end of a long list');
      await pg.click('#help'); ok(await seen('#say') && /Anyone with a single bet of/.test((await text('#say'))[0]) && await wide(), '6. "?" shows the words about the list'); await shot('help');
      await pg.click('#help'); ok(!(await seen('#say')), '6. and a second tap hides them');
      const press = async q => { if (!(await pg.$('body.filt'))) await pg.click('#filt'); await pg.click(q); };
      await press('[data-k="roi"]'); { const roi = (await text('.br .m small')).map(x => x.replace(' ROI', '')), pr = await text('.br .m b'), n = x => x ? Number(x.replace('−', '-').replace('%', '')) : -1e9;
        ok(roi.some(x => /%$/.test(x)) && roi.every((x, i) => (!i || n(roi[i - 1]) >= n(x)) && !x === (pr[i] === '—') && (!x || x[0] === pr[i][0])) && await wide(), `2. ROI, the best first, none where no bet is over (${roi})`); }
      { const gr = await text('.br > .gr'); ok(gr.length && gr.every(x => x === '…') && l.j.rows.every(r => r.grade && r.grade.g === 'Wait'), `2. a grade beside each: "…" on a server just started, not New (${gr})`); }   // (the grades themselves: bettor_grade_check.js)
      await press('[data-k="open_usd"]'); ok(/open$/.test((await text('.br .w small'))[0]), '2. the small line says what it is sorted by'); await press('[data-k="open_usd"]'); ok((await text('.who'))[0] === 'You', '2. a second tap: the least first');
      await pg.click('[data-n="5"]'); ok(/Nobody listed has 5\+/.test((await text('.empty'))[0]), '2. 5+ bets'); await pg.click('[data-n="1"]');
      await pg.click('[data-id="kalshi/aaaaaaaaaaaaaaaa"]'); await pg.waitForSelector('.bs');
      ok((await text('.bs-l .t')).join('|') === 'Luka Doncic 30+ PTS|Cowboys ML' && /\$21\s*1\.93x/.test((await text('.bs-h .m'))[0]) && !(await pg.$('.bs-f')) && await pg.$('.bs-more'), `3. one pending, its legs as a bettor says them (${await text('.bs-l .t')}; ${await text('.bs')})`); await pg.click('.bs-more'); ok(/Pays \$40/.test((await text('.bs-f'))[0]) && await wide(), `3. what it pays at a tap (${await text('.bs-f')})`); await pg.click('.bs-more'); await shot('2');
      ok(await tabOn() === '' && (await text('#back'))[0] === 'All bettors' && await seen('#back') && !(await seen('#say')) && !(await seen('#note')) && (await box('.sum')).t >= (await box('#bar')).b && (await box('.sum')).t - (await box('#bar')).b <= 12 && (await text('#sub'))[0] === 'Kalshi bettor' && (await box('.pghead')).b - (await box('.pghead')).t <= 48 && await wide(), `6. one bettor's page: no tab marked, All bettors to go back in a one-line header, its numbers right under the toolbar (${await text('#sub')})`);
      await pg.click('[data-v="done"]'); ok((await text('.bs-l .r')).join() === 'Won,Won' && (await text('.bs[data-over]')).length === 1 && /^Won, 25% cashed out first/.test((await text('.bs-h .w b'))[0]) && /^\+\$61/.test((await text('.bs-h .m'))[0]) && /\$26 at 3\.8\dx$/.test((await text('.bs-h .m'))[0]) && !(await pg.$('.bs[data-over] .live, .bs[data-over] a')) && await wide(), `3. one settled: how it ended and what it all made on top, then what went in and came back (${await text('.bs')})`);
      await pg.click('[data-over] .bs-more'); ok(/Bet \$26 at 3\.8\dx, got back \$87/.test((await text('.bs'))[0]) && /^Sold at 48¢ a contract after the fee, paid 26¢\. .*Open on Kalshi$/.test((await text('.bs[data-over] .at'))[0]) && await wide(), `3. the prices and the link a tap away (${await text('.bs[data-over] .at')})`); await pg.click('[data-over] .bs-more'); await shot('3');
      // the score when they cashed out, as the server gives it off ESPN (gameScore.js; here put on the answer)
      await pg.route(/\/api\/bettors\?.*id=/, async r => { const a = await r.fetch(), j = await a.json(); for (const b of j.bets || []) if (b.k < 0) b.scoreThen = ['BAL 0, CIN 7, Q1 4:11', '<b>LAL</b> 36, NO 35, Q2 10:17']; r.fulfill({ response: a, json: j }); });
      await pg.reload(); await pg.waitForSelector('[data-v="done"]'); await pg.click('[data-v="done"]'); await pg.waitForSelector('[data-over] .bs-more'); ok(!(await pg.$('.sc')), '3. the score then is not said until it is tapped'); await pg.click('[data-over] .bs-more'); await pg.waitForSelector('.sc'); ok(/^Score when they cashed out: BAL 0, CIN 7, Q1 4:11; <b>LAL<\/b> 36, NO 35, Q2 10:17$/.test((await text('.sc'))[0]) && await wide(), `3. the score when they cashed out, as text (${await text('.sc')})`);
      await pg.unroute(/\/api\/bettors\?.*id=/); await pg.route(/\/api\/bettors\?.*id=/, async r => { const a = await r.fetch(), j = await a.json(), b = j.bets[0]; j.bets.push(...[1, 2].map(i => Object.assign({}, b, { t: 'KXMVE-SEEN' + i, k: -100, cost: -90, v: null }))); r.fulfill({ response: a, json: j }); });
      await pg.reload(); await pg.waitForSelector('[data-v="done"]'); await pg.click('[data-v="done"]'); await pg.waitForSelector('#past'); ok(/^2 more cash-outs, \$180$/.test((await text('.bet .res'))[0]) && (await pg.$$('.bs[data-over]')).length === 1, `3. cash-outs of bets we never saw are one line (${await text('.bet .res')})`); await pg.click('#past'); ok((await pg.$$('.bs[data-over]')).length === 3 && !(await text('.bs[data-over]')).slice(1).join().includes('+$') && await wide(), '3. and open at a tap, with no profit said'); await shot('3s');
      await pg.unroute(/\/api\/bettors\?.*id=/);
      // what they asked a price for (Max, 1-1: yes to saving each request): the newest first, and whether a bet came of it
      await pg.route(/\/api\/bettors\?.*id=/, async r => { const a = await r.fetch(), j = await a.json(), b = j.bets[0], t = Date.now() / 1000, q = (i, o) => Object.assign({ t: 'KXMVE-ASK' + i, first: t - 600 * i, last: t - 600 * i, n: 1, sizes: [['usd', 5000, 1]], secs: 3, bet: false, out: false, v: null, misses: 0, L: b.L }, o);
        j.asks = [q(1, { n: 3, first: t - 706, sizes: [['usd', 1000, 2], ['usd', 1000.01, 17], ['usd', 5000, 1]] }), q(2, { bet: true, sizes: [['k', 400, 1]] }), q(3, { out: true }), q(4, { L: [], sizes: [] })]; j.asked = 120; j.asks_since = t - 7200; r.fulfill({ response: a, json: j }); });
      await pg.reload(); await pg.waitForSelector('[data-v="asked"]'); await pg.click('[data-v="asked"]'); await pg.waitForSelector('.askhead');
      { const n = await text('.bs'), at = await text('.bs .at'); ok(n.length === 4 && [[/\$5,000asked for/, /No betAlso \$1,000/, /10m ago, asked over 2m/], [/pays \$400asked for/, /They bet it/], [/\$5,000asked for/, /Likely pricing a cash-out/], [/size not given/, /No bet/]].every((l, i) => l.every(x => x.test(n[i]))) && /Open on Kalshi/.test(at[0]) && /^Newest 4 of 120, 2 with no bet/.test((await text('.askhead'))[0]) && (await text('.bs')).join().includes('Legs not read yet') && await wide(), `3. what they asked a price for (${n}; ${at[0]}; ${await text('.askhead')})`); } await shot('asked');
      await pg.click('#nobet'); ok((await text('.nobet')).length === 2 && (await pg.$$('.bs')).length === 2, '3. only the ones with no bet'); await pg.click('#nobet'); await pg.click('[data-v="done"]');
      await pg.unroute(/\/api\/bettors\?.*id=/);
      await pg.goBack(); await pg.waitForSelector('.br'); ok((await text('.br')).length === 3, '3. Back is the list');
      // eight legs with no title read yet, and a parlay sold out for less (Max, 12-31, of "KXNBASPREAD-26DEC31DENMIN-MIN13" and "0 of 1 won, -14%": "Fix this")
      await pg.click('[data-id^="kalshi/"]:has-text("You")'); await pg.waitForSelector('.bs-more');
      const legs4 = await text('.bs-l .t'); await pg.click('.bs-more');
      const legs8 = await text('.bs-l .t');
      ok(legs4.join('|') === 'N. Jokic 25+ PTS|Nets ML|Timberwolves -12.5|C. Lamb 6+ REC' && legs8.slice(4).join('|') === 'Cowboys -3.5|Cowboys/Giants o50.5|Blues +1.5|Name loading' && (await text('.bs-more'))[0] === 'Less' && await wide(), `3. a leg not read yet is said off its ticker; four legs until it is tapped (${legs4}; ${legs8.slice(4)})`);
      ok((await text('.sum')).join().includes('1 of 1won') && (await text('.bs-l .s')).some(t => /\d:\d\d [AP]M/.test(t)), `3. sold out early is not a loss (${await text('.sum')}; ${await text('.bs-l .s')})`); await shot('5');
      await pg.click('#ptabs [data-tab="all"]'); await pg.waitForSelector('.br'); ok(await tabOn() === 'all' && !/#./.test(pg.url()) && !(await seen('#back')), '6. the Bettors tab leaves a bettor\'s page for the list');
      // each tab is come back to where it was left, and Back is the tab before, not the page before
      { const tab = k => pg.click(`#ptabs [data-tab="${k}"]`), y = () => pg.evaluate(() => Math.round(scrollY)), tall = () => pg.addStyleTag({ content: '#list{min-height:3000px}' });
        await tall(); await pg.evaluate(() => scrollTo(0, 700)); await tab('bets'); const b0 = await y(); await pg.waitForFunction(() => document.querySelector('.bs, .empty') || document.getElementById('note').textContent); await pg.evaluate(() => scrollTo(0, 300)); await tab('all'); const a1 = await y(); await pg.goBack(); await pg.waitForFunction(() => document.querySelector('#ptabs .on').dataset.tab === 'bets'); const b1 = await y();
        await pg.goBack(); await pg.waitForFunction(() => document.querySelector('#ptabs .on').dataset.tab === 'all'); await tab('all'); const a2 = await y();
        ok(b0 === 0 && a1 === 700 && b1 === 300 && a2 === 0 && await tabOn() === 'all', `6. a tab keeps its place, Back is the tab before, and the tab you are on goes to its top (${[b0, a1, b1, a2]})`); }
      // nothing pending: the page opens on Settled, and Pending can still be tapped
      { await pg.route(/\/api\/bettors\?book=[^&]+&id=/, async r => { const a = await r.fetch(), j = await a.json(); j.bets = j.bets.map(b => Object.assign(b, { v: 0 })); j.tot = Object.assign({}, j.tot, { open: 0 }); await r.fulfill({ response: a, json: j }); });
        await pg.evaluate(() => { ONE = null; }); await pg.click('.br'); await pg.waitForSelector('[data-over]'); ok((await text('#tabs .on')).join() === 'Settled' && /Nothing pending/.test((await text('.now')).join()), '3. nothing pending: it opens on Settled');
        await pg.click('[data-v="open"]'); ok((await text('#list')).join().match(/Nothing pending/g).length === 1 && !(await pg.$('.bs')), '3. Pending says so once'); await pg.unroute(/\/api\/bettors\?book=[^&]+&id=/); await pg.click('#ptabs [data-tab="all"]'); await pg.waitForSelector('.br'); }
      const [asked] = await Promise.all([pg.waitForRequest(r => /\/parlays\.html/.test(r.url())), pg.click('#ptabs [data-tab="open"]')]); ok(/\/parlays\.html\?v=open$/.test(asked.url()), `6. the Parlays tab opens parlays.html?v=open (${asked.url()})`);
      await pg.goto(base + '/parlays.html'); await pg.click('#ptabs [data-tab="all"]'); await pg.waitForSelector('.br'); ok(/bettors/.test(pg.url()) && await tabOn() === 'all', '3. the Parlays page\'s Bettors tab opens it');
      // 5. a parlay tapped open on the Parlays tab, its bettor tapped, and back
      const now = Date.now() / 1000, c = { title: 'yes Boston,yes Jayson Tatum: 25+', tk: 'KXNBAGAME-27JAN01LALBOS-BOS,KXNBAPTS-27JAN01LALBOS-BOSJTATUM0-25', n: 2, usd: 1525, pays: 3100, price: 0.5, first: now - 9000, last: now - 600, st: [now + 9000] };
      const row = [['KXMVE-W', 2, 1525, 3100, 1500], ['KXMVE-F', 1, 900, 1800, 900], ['KXMVE-S', 1, 800, 1600, 800]], lists = {}; for (const h of [1, 4, 12, 24]) lists['n' + h] = lists['usd' + h] = row;
      const c2 = (tk, last) => Object.assign({}, c, { tk, n: 1, last });   // two more: each with a bet five seconds ago, the recorder running for the first and stopped an hour for the second
      const made = { 'KXMVE-F': { since: now - 9000, last: now, big_bet: 1000, bettors: [], lost: [{ ts: now - 300, usd: 2000, how: 'many' }, { ts: now - 200, usd: 1200, how: 'size' }] }, 'KXMVE-S': { since: now - 9000, last: now - 3600, big_bet: 1000, bettors: [], lost: [] } };
      await pg.route(u => /combo=KXMVE-[FS]/.test(u.search), r => r.fulfill({ json: made[new URL(r.request().url()).searchParams.get('combo')] }));
      await pg.route('**/api/parlays', r => r.fulfill({ json: { lists, combos: { 'KXMVE-W': c, 'KXMVE-F': c2('KXNBAGAME-27JAN01LALBOS-LAL', now - 5), 'KXMVE-S': c2('KXNBAGAME-27JAN01DENMIN-DEN', now - 5) }, games: {}, through: now, started: now - 90000, bars: {}, alerts: [], total: {} } }));
      await pg.goto(base + '/parlays.html'); await pg.click('[data-t] .bs-h'); await pg.waitForSelector('a.bettor');
      ok((await text('a.bettor')).join() === '#aaaaaa$25, sold $13, 10m agoProfile ›' && /1 bet of \$1,000\+ \(\$1,500\) has no bettor: we heard no request for it, as in a gap in the book's feed\./.test((await text('.legs'))[0]) && !/still being matched/.test((await text('.legs'))[0]) && await wide(), `5. who bet a parlay, and why a big bet on it has no bettor (${await text('.legs')})`); await shot('4');
      await pg.click('[data-t="KXMVE-F"] .bs-h'); await pg.waitForFunction(() => /2 bets of/.test(document.body.textContent));
      const all = (await text('.legs')).join(' ');
      ok(/2 bets of \$1,000\+ \(\$2,000, \$1,200\) have no bettor: more than one bettor asked for that price at the same moment; the request at that moment was for another size\./.test(all) && /A bet from the last minute is still being matched: one of \$1,000\+ shows its bettor here in a moment\./.test(all) && await wide(), `5. each reason a big bet has no bettor, and a bet five seconds old still being matched (${all})`);
      await pg.click('[data-t="KXMVE-F"] .bs-h'); await pg.click('[data-t="KXMVE-S"] .bs-h'); await pg.waitForFunction(() => /No \$1,000\+ bettor on it/.test(document.body.textContent));
      ok(((await text('.legs')).join(' ').match(/still being matched/g) || []).length === 0, '5. with the recorder stopped nothing is said to be still matching'); await pg.click('[data-t="KXMVE-S"] .bs-h');
      await pg.click('a.bettor'); await pg.waitForSelector('.bs'); ok((await text('#h'))[0] === '#aaaaaa☆' && (await text('#back'))[0] === 'Back to the parlay' && (await box('.pghead')).b - (await box('.pghead')).t <= 48 && await wide(), '5. its bettor opens, the header still one line'); await shot('6');
      await pg.click('#back'); await pg.waitForSelector('a.bettor'); ok(/parlays/.test(pg.url()), '5. and back, the parlay still open');
      ok(!errs.length, `4. no page error (${errs})`);
      await br.close();
    }
    console.log('ALL BETTORS CHECKS PASS');
  } finally { srv.kill('SIGKILL'); }
})().catch(e => { console.log(e.message); process.exit(1); });
