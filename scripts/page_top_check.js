// The page held at the top on a phone (Max, 12-9: "Sometimes I'm not able to go to the top"): public/index.html
// pinTop. With a board tab open the page can't be swiped, so when iOS moves it (to show a box typed in over the
// keyboard) it must come back to the top by itself once nothing is being typed in.
// index.html in Chromium at iPhone 13 size, served from public/, every /api/ call answered {}: no server.js, no network.
// Expected final line: "ALL PAGE TOP CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium, devices } = require('playwright');
const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname.startsWith('/api/')) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('{}'); }
  const f = path.join(PUB, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(String(e).slice(0, 300)));
    const y = () => page.evaluate(() => window.scrollY || document.documentElement.scrollTop);
    for (const [sport, file] of [['bestscan', /best\.html/], ['kalshiscan', /nba_scan\.html/]]) {
      await page.goto(base + '/?sport=' + sport);
      await page.waitForTimeout(2000);
      ok(await page.evaluate(() => document.documentElement.classList.contains('frame-fit')), sport + ': the page is fitted (frame-fit)');
      // room to move, as iOS has with the keyboard up; then moved as iOS moves it
      const moved = await page.evaluate(() => { document.body.style.paddingBottom = '400px'; window.scrollTo(0, 120); return window.scrollY; });
      await page.waitForTimeout(600);
      ok(moved === 120 && await y() === 0, sport + ': moved 120px, back at the top');
      // a box in the board typed in: left where iOS put it; the box left: back at the top
      const fr = page.frames().find(f => file.test(f.url()));
      await fr.evaluate(() => { const i = document.createElement('input'); i.style.cssText = 'position:fixed;top:10px;left:10px'; document.body.appendChild(i); i.focus(); });
      await page.evaluate(() => window.scrollTo(0, 90));
      await page.waitForTimeout(600);
      ok(await y() === 90, sport + ': not moved while a box is typed in');
      await fr.evaluate(() => document.activeElement.blur());
      await page.waitForTimeout(600);
      ok(await y() === 0, sport + ': back at the top when the box is left');
    }
    // a PC: the frame ends at the window's bottom, no empty strip under it and no second scrollbar (12-21), a resize too
    const pc = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    pc.on('pageerror', e => errs.push(String(e).slice(0, 300)));
    await pc.goto(base + '/?sport=bestscan');
    await pc.waitForTimeout(1500);
    for (const h of [900, 1000]) {
      await pc.setViewportSize({ width: 1440, height: h });
      await pc.waitForTimeout(300);
      const m = await pc.evaluate(() => [Math.round(document.querySelector('.page.active > iframe').getBoundingClientRect().bottom), document.documentElement.scrollHeight]);
      ok(m[0] === h && m[1] === h, `a PC, ${h}px tall: the frame down to the bottom, nothing to scroll: ${m}`);
    }
    ok(!errs.length, 'no page error ' + errs.join(' '));
  } finally { await browser.close(); srv.close(); }
  console.log(fails ? `${fails} PAGE TOP CHECK(S) FAILED` : 'ALL PAGE TOP CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
