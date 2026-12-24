// Phone alerts (pushAlerts.js, the bell in utils/push.js, sw.js; Max, 12-10: "The push notifications is what I want",
// "New slip over my EV bar, any book"). Two parts, no network:
//  1. pushAlerts.js with a stand-in for the web-push package: a slip at a phone's Min EV on a book and sport it picked
//     is sent, once; one under the bar, on a book or sport not picked, started, rough or with its player out is not;
//     slips in one batch go as one notification, best first; the hour's cap holds the rest and names them in the next;
//     a phone the push service says is gone (410) is dropped; the keys and phones outlive a restart (the state files).
//  2. A real server.js (Python stood in for): the routes ask the scanner passcode, a phone subscribes, reads its
//     settings back, changes them, switches off; the manifest, icons and sw.js are served; index.html's bell opens its
//     panel in Chromium.
// Expected final line: "ALL PUSH ALERT CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), { spawn } = require('child_process');
const PA = require('../pushAlerts.js');

let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// A subscription as a browser makes one: an https address and the phone's two keys.
function fakeSub(n) {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  return { endpoint: 'https://push.example.invalid/sub/' + n, keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } };
}
function fakeWp() {
  const W = { sent: [], gone: new Set(), details: null,
    generateVAPIDKeys: () => ({ publicKey: 'PUB' + crypto.randomBytes(8).toString('hex'), privateKey: 'PRIV' + crypto.randomBytes(8).toString('hex') }),
    setVapidDetails: (s, a, b) => { W.details = { s, a, b }; },
    sendNotification: async (sub, payload, o) => {
      if (W.gone.has(sub.endpoint)) { const e = new Error('gone'); e.statusCode = 410; throw e; }
      // a topic is base64url: a length one over a multiple of four is none (12-22: "batch", 5 letters, was turned away with a 400)
      if (o && o.topic != null && (!/^[A-Za-z0-9_-]{1,32}$/.test(o.topic) || o.topic.length % 4 === 1)) { const e = new Error('bad'); e.statusCode = 400; e.body = '{"reason":"BadWebPushTopic"}'; throw e; }
      W.sent.push({ endpoint: sub.endpoint, msg: JSON.parse(payload), o });
    } };
  return W;
}
const row = (key, ev, extra) => Object.assign({ key, ev, slip_x: 3.5, fair: 200, qk: 0.4, label: 'Over 20.5 PTS · Over 2.5 3PM', player: 'Cam Spencer', starts: Date.now() + 3600e3 }, extra || {});
const info = (book, sport, extra) => Object.assign({ book, sport, heading: 'Cam Spencer: 21+ PTS, 3+ 3PM', game: 'MEM @ NOP' }, extra || {});

async function unit() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'push-unit-'));
  const W = fakeWp(), logs = [];
  const mk = () => PA.create({ dir, webpush: W, env: { PUSH_BATCH_S: '0', PUSH_MAX_HOUR: '4' }, log: s => logs.push(s) });
  let A = mk();
  ok(A.on && /^PUB/.test(A.publicKey()), 'on, with a new key pair');
  const s1 = fakeSub(1), s2 = fakeSub(2);
  const m1 = A.subscribe(s1, { minEv: 12, books: ['kalshi', 'novig'], sports: ['nba'] }, { name: 'Max' });
  ok(m1.on && m1.minEv === 12 && m1.books.join() === 'kalshi,novig' && m1.sports.join() === 'nba', 'a phone subscribes with its own bar, books and sports');
  A.subscribe(s2, { minEv: 5 }, { name: 'Other' });
  ok(A.mine(s2.endpoint).books.length === 4 && A.mine(s2.endpoint).sports.length === 7, 'none picked is every book and sport (seven sports with tennis, 12-11)');
  let threw = false; try { A.subscribe({ endpoint: 'http://x', keys: {} }, {}); } catch (_) { threw = true; }
  ok(threw, 'a subscription that is not one is refused');

  A.consider(row('a', 0.15), info('kalshi', 'nba'));                         // both phones
  A.consider(row('b', 0.10), info('kalshi', 'nba'));                         // phone 2 only (under 12)
  A.consider(row('c', 0.30), info('polymarket', 'nba'));                     // phone 2 only (book)
  A.consider(row('d', 0.30), info('novig', 'nfl'));                          // phone 2 only (sport)
  A.consider(row('e', 0.30, { starts: Date.now() - 1000 }), info('novig', 'nba'));   // nobody: started
  A.consider(row('f', 0.30, { rough: true }), info('novig', 'nba'));         // nobody: rough
  A.consider(row('g', 0.30), info('novig', 'nba', { out: true }));           // nobody: out
  A.consider(row('h', 0.30), info('novig', 'nba', { wide: true }));          // nobody: wide
  await sleep(30); await A.flushAll();
  const to1 = W.sent.filter(x => x.endpoint === s1.endpoint), to2 = W.sent.filter(x => x.endpoint === s2.endpoint);
  ok(to1.length === 1 && /\+15\.0% EV · Kalshi NBA/.test(to1[0].msg.title) && /Cam Spencer: 21\+ PTS, 3\+ 3PM/.test(to1[0].msg.body) && /MEM @ NOP · \+250 · QK 0\.40u/.test(to1[0].msg.body),
     'phone 1: the one slip over its bar on its book and sport, as one notification');
  ok(to1.length === 1 && to1[0].msg.url === '/?sport=kalshiscan', 'a slip with no board: its tap opens its book\'s tab');
  ok(to2.length === 1 && /^4 new slips · best \+30\.0% EV/.test(to2[0].msg.title) && to2[0].msg.body.split('\n').length === 5 && /and 1 more/.test(to2[0].msg.body) && /Tap for the best one/.test(to2[0].msg.body),
     'phone 2: its four slips in one notification, best first');
  // The tap opens the slip on the site (Max, 12-10: "... bet slip in app", then "Not in the Novig app, for example, but to
  // the website"): its book's tab with ?slip=<board>|<key>; of several, the best one's.
  W.sent.length = 0;
  A.consider(row('l2', 0.21), info('kalshi', 'nba', { board: 'kalshinba3' }));
  A.consider(row('l3', 0.33), info('prophetx', 'nba', { board: 'pxnba' }));
  await sleep(30); await A.flushAll();
  const l2 = W.sent.find(x => x.endpoint === s2.endpoint);
  ok(l2 && l2.msg.url === '/?sport=pxscan&slip=' + encodeURIComponent('pxnba|l3'), 'the tap opens the best slip on its book\'s tab: ' + (l2 && l2.msg.url));
  W.sent.length = 0;
  A.consider(row('a', 0.40), info('kalshi', 'nba'));
  await sleep(30); await A.flushAll();
  ok(W.sent.length === 0, 'a slip already sent is not sent again, its EV up or not');

  // The hour's cap (4 here): phone 1 has had 1; three more go, the next is held.
  for (const k of ['i', 'i2', 'i3']) { A.consider(row(k, 0.20), info('kalshi', 'nba')); await sleep(10); await A.flushAll(); }
  W.sent.length = 0;
  A.consider(row('j', 0.20), info('kalshi', 'nba')); await sleep(10); await A.flushAll();
  const c1 = W.sent.filter(x => x.endpoint === s1.endpoint);
  ok(c1.length === 0 && logs.some(l => /held back/.test(l)), 'past the hour\'s cap a slip is held, not sent');

  // A restart: the same keys and phones from the state files; what was sent is still sent.
  await sleep(200);
  const pub = A.publicKey();
  A = mk();
  ok(A.publicKey() === pub && A.mine(s1.endpoint) && A.mine(s1.endpoint).minEv === 12, 'keys and phones outlive a restart');
  W.sent.length = 0;
  A.consider(row('b', 0.10), info('kalshi', 'nba')); await sleep(10); await A.flushAll();
  ok(W.sent.length === 0, 'and what was sent stays sent');

  // Gone: the push service answers 410; the phone is dropped.
  // (a new phone: the other two have had their hour)
  const s3 = fakeSub(3); A.subscribe(s3, {}, { name: 'Third' }); W.gone.add(s3.endpoint);
  A.consider(row('k', 0.50), info('kalshi', 'nba')); await sleep(10); await A.flushAll();
  ok(!A.mine(s3.endpoint) && A.mine(s2.endpoint), 'a phone the push service says is gone is dropped (only that one)');
  ok(A.unsubscribe(s1.endpoint).had && !A.mine(s1.endpoint), 'a phone switches off');

  // The environment's keys win; PUSH=0 is off.
  const B = PA.create({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'push-env-')), webpush: fakeWp(), env: { VAPID_PUBLIC_KEY: 'PUBENV', VAPID_PRIVATE_KEY: 'PRIVENV' }, log: () => {} });
  ok(B.publicKey() === 'PUBENV' && B.status().keys === 'env', 'VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY are used when set');
  const C = PA.create({ dir: null, webpush: fakeWp(), env: { PUSH: '0' }, log: () => {} });
  ok(!C.on && C.publicKey() === null, 'PUSH=0 turns it off');
  // the real package makes a real pair
  const D = PA.create({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'push-real-')), env: {}, log: () => {} });
  ok(D.on && /^[A-Za-z0-9_-]{80,}$/.test(D.publicKey()), 'the web-push package makes a real key pair');
}

async function server() {
  const ROOT = path.join(__dirname, '..');
  const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'push-srv-'));
  const PORT = 20000 + Math.floor(Math.random() * 12000), base = `http://127.0.0.1:${PORT}`, SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'), STUB_SECS: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_OWNER_NAME: 'Max', DATABASE_URL: '', BOOK_PRICES: '0', PIKKIT_API: 'http://127.0.0.1:1' });
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = ''; p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  try {
    for (let i = 0; ; i++) { try { await fetch(base + '/'); break; } catch (_) { if (i > 100) throw new Error('server did not start'); await sleep(200); } }
    const call = async (method, url, body, key, kkey) => {
      const h = { 'X-Scan-Key': key === undefined ? SCAN : key, 'X-Kalshi-Key': kkey === undefined ? OWNER : kkey }; if (body) h['Content-Type'] = 'application/json';
      const r = await fetch(base + url, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
      let j = {}; try { j = await r.json(); } catch (_) {}
      return { s: r.status, j };
    };
    ok(/Phone alerts: on, 0 phone\(s\); push keys made now/.test(p.out), 'the log says phone alerts are on, with keys made now');
    ok((await call('GET', '/api/push/key', null, 'wrong')).s === 403, 'the routes ask the scanner passcode');
    ok((await call('GET', '/api/push/key', null, SCAN, '')).s !== 200, 'and the owner\'s Kalshi passcode: none is refused');
    ok((await call('POST', '/api/push/subscribe', { sub: fakeSub(7) }, SCAN, 'not-the-owner')).s !== 200, 'a wrong one is refused');
    const k = await call('GET', '/api/push/key');
    ok(k.s === 200 && k.j.on && k.j.key && k.j.key.length > 80, 'the public key is given with the passcode');
    ok(!JSON.stringify(k.j).includes(JSON.parse(fs.readFileSync(path.join(dir, 'push_vapid.json'), 'utf8')).privateKey), 'the private key is not');
    const sub = fakeSub(9);
    const s = await call('POST', '/api/push/subscribe', { sub, minEv: 8, books: ['kalshi'], sports: ['nba', 'nfl'] });
    ok(s.s === 200 && s.j.on && s.j.minEv === 8 && s.j.books.join() === 'kalshi', 'a phone subscribes');
    const m = await call('POST', '/api/push/me', { endpoint: sub.endpoint });
    ok(m.j.on && m.j.sports.join() === 'nba,nfl', 'and reads its settings back');
    const s2 = await call('POST', '/api/push/subscribe', { sub, minEv: 15, books: [], sports: ['nhl'] });
    ok(s2.j.minEv === 15 && s2.j.books.length === 4 && s2.j.sports.join() === 'nhl', 'and changes them');
    ok((await call('POST', '/api/push/subscribe', { sub: { endpoint: 'nope' } })).s === 400, 'a bad subscription is refused');
    const t = await call('POST', '/api/push/test', { endpoint: sub.endpoint });
    ok(t.s === 400 && t.j.error, 'a test to a push address that does not exist says it failed');
    await sleep(300);
    ok(fs.existsSync(path.join(dir, 'push_subs.json')) && !/scan-pass/.test(fs.readFileSync(path.join(dir, 'push_subs.json'), 'utf8')), 'the phones are kept in the state directory');
    const u = await call('POST', '/api/push/unsubscribe', { endpoint: sub.endpoint });
    ok(u.j.had && !(await call('POST', '/api/push/me', { endpoint: sub.endpoint })).j.on, 'a phone switches off');

    const man = await fetch(base + '/manifest.webmanifest').then(r => r.json());
    ok(man.display === 'standalone' && man.icons.length === 3, 'the manifest is served');
    for (const i of man.icons) ok((await fetch(base + i.src)).status === 200, 'icon ' + i.src);
    ok((await fetch(base + '/icons/icon-180.png')).status === 200, 'the Home Screen icon');
    const swText = await fetch(base + '/sw.js').then(r => r.text());
    ok(/showNotification/.test(swText), 'sw.js is served');
    // A tap moves the app's top window only, never a tab's frame (12-20: the app with two tab bars).
    ok(/frameType !== 'nested'/.test(swText), 'a tap moves the top window, not a frame');
    ok(/window\.top !== window\.self[^\n]*location\.replace/.test(await fetch(base + '/').then(r => r.text())), 'the tab bar page leaves a frame it is loaded in');

    // The bell in the tab bar: hidden without the passcode, shown with it; its panel in a browser that can push.
    let chromium = null; try { chromium = require('playwright').chromium; } catch (_) {}
    if (!chromium) { console.log('skip the page part: no playwright'); return; }
    const br = await chromium.launch();
    try {
      const ctx = await br.newContext(); const pg = await ctx.newPage();
      const errs = []; pg.on('pageerror', e => errs.push(e.message));
      await pg.goto(base + '/');
      ok(await pg.$eval('#pushBell', b => b.style.display === 'none'), 'no bell without the passcodes');
      await pg.evaluate(k => localStorage.setItem('nbaScanKey', k), SCAN);
      await pg.reload(); await pg.waitForTimeout(500);
      ok(await pg.$eval('#pushBell', b => b.style.display === 'none'), 'no bell with the scanner passcode alone (not the owner)');
      await pg.evaluate(k => localStorage.setItem('nbaScanKalshiKey', k), 'not-the-owner');
      await pg.reload(); await pg.waitForTimeout(500);
      ok(await pg.$eval('#pushBell', b => b.style.display === 'none'), 'no bell with a Kalshi passcode that is not the owner\'s');
      await pg.evaluate(k => localStorage.setItem('nbaScanKalshiKey', k), OWNER);
      await pg.reload(); await pg.waitForTimeout(500);
      ok(await pg.$eval('#pushBell', b => b.style.display !== 'none' && b.parentElement && b.parentElement.id === 'moreMenu'), 'the owner\'s passcodes show the bell, in the ☰ menu');
      ok(await pg.$eval('#moreMenu', m => m.hidden), 'the ☰ menu starts shut');
      await pg.click('#menuBtn');
      ok(!(await pg.$eval('#moreMenu', m => m.hidden)), 'the ☰ button opens the menu');
      await pg.click('#pushBell');
      ok(await pg.$eval('#moreMenu', m => m.hidden), 'a pick shuts the menu');
      await pg.waitForSelector('#pushPanel .act.main', { timeout: 5000 });
      const txt = await pg.$eval('#pushPanel', e => e.innerText);
      ok(/Off on this phone/.test(txt) && /Turn on alerts/.test(txt) && /Kalshi/.test(txt) && /Soccer/.test(txt), 'the panel: off, its bar, books, sports and the switch');
      await pg.click('#pushPanel [data-b="novig"]');
      ok(!(await pg.$eval('#pushPanel [data-b="novig"]', b => b.classList.contains('on'))), 'a book chip toggles');
      // An iPhone in Safari (not from the Home Screen): the steps, not a switch.
      const ip = await br.newContext({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
      const pi = await ip.newPage();
      await pi.goto(base + '/'); await pi.evaluate(([k, o]) => { localStorage.setItem('nbaScanKey', k); localStorage.setItem('nbaScanKalshiKey', o); }, [SCAN, OWNER]); await pi.reload(); await pi.waitForTimeout(500);
      await pi.click('#menuBtn'); await pi.click('#pushBell');
      const it = await pi.$eval('#pushPanel', e => e.innerText);
      ok(/Add to Home Screen/.test(it) && !/Turn on alerts/.test(it), 'an iPhone in Safari is told to add it to the Home Screen first');
      ok(errs.filter(e => !/Failed to fetch/.test(e)).length === 0, 'no page errors' + (errs.length ? ': ' + errs.join('; ') : ''));
    } finally { await br.close(); }
  } finally { p.kill(); }
}

// A pass's rows on a real server, with PUSH_DRY_RUN (the notifications written to the log): a slip the owner has
// 90% of its QK in on is not pushed, nor one he flagged; one with less in is (Max, 12-10: "If I have already bet it at
// QK, (or within like 90%, don't push it.").
async function bets() {
  const ROOT = path.join(__dirname, '..');
  const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'push-bets-'));
  const PORT = 20000 + Math.floor(Math.random() * 12000), base = `http://127.0.0.1:${PORT}`, SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
  const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'), STUB_SECS: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_OWNER_NAME: 'Max',
    DATABASE_URL: '', BOOK_PRICES: '0', PIKKIT_API: 'http://127.0.0.1:1', PUSH_DRY_RUN: '1', PUSH_BATCH_S: '1' });
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = ''; p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  const call = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    let j = {}; try { j = await r.json(); } catch (_) {}
    return { s: r.status, j };
  };
  const run = async league => {
    await call('GET', `/api/nba/novig-scan?league=${league}&now=1`);
    for (let i = 0; i < 60; i++) { await sleep(300); if (!(await call('GET', `/api/nba/novig-scan?league=${league}`)).j.scanning) break; }
    await sleep(1800);   // the batch
  };
  try {
    for (let i = 0; ; i++) { try { await fetch(base + '/'); break; } catch (_) { if (i > 100) throw new Error('server did not start'); await sleep(200); } }
    const s = await call('POST', '/api/push/subscribe', { sub: fakeSub(5), minEv: 5, books: ['kalshi'], sports: ['cfb', 'cbb'] });
    ok(s.s === 200, 'the owner subscribes');
    // The stub's slips: "Player owner 0" and "... 1" on each board, Pts o20.5 + 3s o2.5, QK 1u ($250), 6% and 7% EV.
    const starts = Date.now() + 3 * 3600e3;
    const legs = [{ stat: 'pts', side: 'over', line: 20.5 }, { stat: 'fg3m', side: 'over', line: 2.5 }];
    const note = (id, board, i, extra) => Object.assign({ id, at: Date.now() - 60000, key: `${board}-owner-${i}`, board, player: `Player owner ${i}`, team: '',
      label: 'Pts o20.5 + 3s o2.5', stake: 0, x: 3.6, fair: 200, starts, row: { key: `${board}-owner-${i}`, player: `Player owner ${i}`, label: 'Pts o20.5 + 3s o2.5', fair: 200, legs } }, extra || {});
    // CFB: slip 0 has $230 in (92% of $250): not pushed. Slip 1 has $100 in (40%): pushed. Matched by board and key
    // alone (their rows carry no legs here, so CBB's slips, the same legs and names, are not these bets).
    const bare = (n, i) => Object.assign(n, { row: { key: n.key, player: n.player, label: n.label, fair: 200 } });
    let r = await call('POST', '/api/nba/bet-ledger', { notes: [bare(note('pushbet0a', 'kalshicfb', 0, { stake: 230 })), bare(note('pushbet1a', 'kalshicfb', 1, { stake: 100 }))] });
    ok(r.s === 200, 'two bets noted on the ledger');
    await run('kalshicfb');
    const cfb = p.out.split('\n').filter(l => /\[push dry\]/.test(l));
    ok(cfb.length === 1 && /Player owner 1/.test(cfb[0]) && !/Player owner 0/.test(cfb[0]), 'the slip with 92% of its QK in is not pushed; the one with 40% is' + (cfb.length ? ': ' + cfb.join(' || ') : ': nothing pushed'));
    // CBB: slip 0 flagged ("I bet", no dollars), noted on another board's key (matched by its legs); slip 1 nothing.
    r = await call('POST', '/api/nba/bet-ledger', { notes: [note('pushflag0', 'kalshicfb', 0, { flag: true, key: 'elsewhere-0', board: 'kalshinba', player: 'Player owner 0', row: { key: 'elsewhere-0', player: 'Player owner 0', legs }, stake: 0 })] });
    await sleep(31000);   // the ledger's index is built at most every 30 seconds
    await run('kalshicbb');
    const cbb = p.out.split('\n').filter(l => /\[push dry\]/.test(l)).slice(1);
    ok(cbb.length === 1 && /Player owner 1/.test(cbb[0]) && !/Player owner 0/.test(cbb[0]), 'a flagged slip (matched by its legs, noted on another board) is not pushed' + (cbb.length ? ': ' + cbb.join(' || ') : ': nothing pushed'));
    // The tap's page: the Kalshi tab on CBB, the slip opened and lit (a phone), in Chromium as an iPhone.
    let chromium = null; try { chromium = require('playwright').chromium; } catch (_) {}
    if (chromium) {
      const pw = require('playwright'), br = await chromium.launch();
      try {
        const ctx = await br.newContext(pw.devices['iPhone 13']), pg = await ctx.newPage();
        await pg.goto(base + '/utils/theme.css');
        await pg.evaluate(([k, o]) => { localStorage.setItem('nbaScanKey', k); localStorage.setItem('nbaScanKalshiKey', o); localStorage.setItem('nbaKalshiScan', JSON.stringify({ league: 'kalshinbaall' })); }, [SCAN, OWNER]);
        await pg.goto(base + '/?sport=kalshiscan&slip=' + encodeURIComponent('kalshicbb|kalshicbb-owner-1'));
        const fr = await (await pg.waitForSelector('#kalshiScanFrame[src]')).contentFrame();
        // (a phone opens the slip as its own page since 12-10: SHEET.k, #sheet shown)
        let lit = false;
        for (let i = 0; i < 40 && !lit; i++) { await sleep(250); lit = await fr.evaluate(() => (typeof SHEET !== 'undefined' && SHEET.k && !document.getElementById('sheet').hidden ? SHEET.k : false)).catch(() => false); }
        ok(/(^|\|)kalshicbb-owner-1$/.test(lit || ''), 'the tap\'s address opens the Kalshi tab on CBB with the slip open on its own page' + (lit ? ': ' + lit : ' (not found)'));
        ok(await fr.evaluate(() => /Player owner 1/.test(document.getElementById('sheet').innerText)), 'and it is that slip\'s page');
        ok(!/slip=/.test(pg.url()), 'the slip is taken off the address (a reload does not jump again)');
      } finally { await br.close(); }
    }
  } finally { p.kill(); }
}

(async () => {
  await unit();
  await server();
  await bets();
  console.log(fails ? `${fails} PUSH ALERT CHECK(S) FAILED` : 'ALL PUSH ALERT CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL ' + e.stack); process.exit(1); });
