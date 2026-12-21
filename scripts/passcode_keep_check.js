// The two passcodes kept through a close of the Home Screen app (Max, 12-21: "I closed the app and it's asking for my
// pw again now"): public/utils/keep.js, loaded by index.html. index.html in Chromium, served from public/, every /api/
// call answered {}: no server.js, no network. A passcode the phone lost from localStorage comes back from the cookie;
// one a tab forgot on purpose (wrong passcode) does not; a wipe of localStorage while open leaves the cookie alone.
// Expected final line: "ALL PASSCODE KEEP CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname.startsWith('/api/')) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('{}'); }
  const p = u.pathname === '/' ? '/index.html' : u.pathname;
  fs.readFile(path.join(PUB, path.normalize(p)), (e, b) => {
    if (e) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : 'text/html' }); res.end(b);
  });
});
(async () => {
  await new Promise(r => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const b = await chromium.launch(), c = await b.newContext(), pg = await c.newPage();
  const errs = []; pg.on('pageerror', e => errs.push(e.message));
  const keys = () => pg.evaluate(() => [localStorage.getItem('nbaScanKey'), localStorage.getItem('nbaScanKalshiKey')]);
  const kept = async () => (await c.cookies()).find(x => x.name === 'b4keep');
  await pg.goto(base);
  await pg.evaluate(() => { localStorage.setItem('nbaScanKey', 'scan-pass'); localStorage.setItem('nbaScanKalshiKey', 'k;al shi=1'); });
  await pg.waitForTimeout(3500);
  const ck = await kept();
  ok(ck && ck.expires * 1000 - Date.now() > 399 * 864e5, 'both passcodes in a cookie of 400 days');
  ok(ck && ck.sameSite === 'Strict', 'the cookie is SameSite=Strict');
  await pg.evaluate(() => localStorage.clear());
  await pg.waitForTimeout(3500);
  ok(!!(await kept()), 'localStorage emptied while open: the cookie stays');
  await pg.reload(); await pg.waitForTimeout(300);
  let k = await keys();
  ok(k[0] === 'scan-pass' && k[1] === 'k;al shi=1', 'the app opened again: both passcodes back from the cookie');
  await pg.evaluate(() => localStorage.clear());
  await pg.evaluate(() => { Object.defineProperty(document, 'hidden', { value: false, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  k = await keys();
  ok(k[0] === 'scan-pass' && k[1] === 'k;al shi=1', 'the app back on screen: both passcodes back');
  // A tab forgets the Kalshi one (the server said it was wrong): removeItem in a frame.
  await pg.evaluate(() => new Promise(res => { const f = document.createElement('iframe'); f.src = '/manifest.webmanifest'; f.onload = () => { f.contentWindow.localStorage.removeItem('nbaScanKalshiKey'); res(); }; document.body.appendChild(f); }));
  await pg.waitForTimeout(300);
  await pg.evaluate(() => localStorage.clear()); await pg.reload(); await pg.waitForTimeout(300);
  k = await keys();
  ok(k[0] === 'scan-pass' && k[1] === null, 'a passcode a tab forgot is not put back; the other is');
  await pg.evaluate(() => new Promise(res => { const f = document.createElement('iframe'); f.src = '/manifest.webmanifest'; f.onload = () => { f.contentWindow.localStorage.removeItem('nbaScanKey'); res(); }; document.body.appendChild(f); }));
  await pg.waitForTimeout(300);
  ok(!(await kept()), 'both forgotten: the cookie is gone');
  ok(!errs.length, 'no page error ' + errs.join(' | '));
  await b.close(); srv.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASSCODE KEEP CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL', e); process.exit(1); });
