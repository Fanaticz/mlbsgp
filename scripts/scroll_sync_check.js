// A board that gets shorter while its foot is on the screen (Max, 12-26: "Weird glitch", "Can't scroll"):
// public/utils/scrollsync.js moves the page one px and back, which makes an iPhone show it at its own scroll place.
// Chromium has no such glitch, so what is checked is that the move is made when it should be, ends where it began, and
// is not made while a finger is down or a box is typed in; that a slip's pop-up opening makes it; that every tab has it.
// index.html in Chromium at iPhone 13 size, served from public/, every /api/ call answered {}: no server.js, no network.
// Expected final line: "ALL SCROLL SYNC CHECKS PASS"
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
  for (const p of new Set([...fs.readFileSync(path.join(PUB, 'index.html'), 'utf8').matchAll(/data-src="([^"?]+)/g)].map(m => m[1])))
    ok(fs.readFileSync(path.join(PUB, p), 'utf8').includes('utils/scrollsync.js'), p + ' has scrollsync.js');
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(String(e).slice(0, 300)));
    for (const [sport, file] of [['kalshiscan', /nba_scan\.html/], ['bestscan', /best\.html/]]) {
      await page.goto(base + '/?sport=' + sport);
      await page.waitForTimeout(1500);
      const fr = page.frames().find(f => file.test(f.url()));
      // the page's own list out of the way; a tall block in its place, and each scroll the page makes noted
      await fr.evaluate(() => { document.querySelectorAll('body > *').forEach(e => { if (e.id !== 'sheet') e.style.display = 'none'; });
        const b = document.createElement('div'); b.id = 'blk'; b.style.height = '2000px'; document.body.appendChild(b);
        window.TO = []; const was = window.scrollTo; window.scrollTo = function (o) { window.TO.push(o.top); return was.apply(window, arguments); }; });
      const at = () => fr.evaluate(() => ({ y: Math.round(window.scrollY), end: Math.round(document.documentElement.scrollHeight - innerHeight), to: window.TO.splice(0), mh: document.documentElement.style.minHeight }));
      const tall = h => fr.evaluate(h => { document.getElementById('blk').style.height = h + 'px'; }, h);
      const touch = t => fr.evaluate(t => document.dispatchEvent(new Event(t)), t);
      const wait = () => page.waitForTimeout(700);
      await wait(); await fr.evaluate(() => window.scrollBy(0, 9999)); await wait(); await at();
      await tall(1885); await wait();
      let s = await at();
      ok(s.y === s.end && s.to.length >= 2 && Math.abs(s.to[0] - (s.y - 1)) <= 1, sport + ': 115px shorter at its end: one px up and back ' + JSON.stringify(s));
      await fr.evaluate(() => window.scrollBy(0, -400)); await wait(); await at();
      await tall(1800); await wait(); s = await at();
      ok(!s.to.length, sport + ': shorter, but not at its end: left alone');
      await fr.evaluate(() => window.scrollBy(0, 9999)); await wait(); await at();
      await touch('touchstart'); await tall(1700); await wait(); s = await at();
      ok(!s.to.length, sport + ': not moved while a finger is down');
      await touch('touchend'); await wait(); s = await at();
      ok(s.to.length >= 2 && s.y === s.end, sport + ': moved once it is lifted');
      await fr.evaluate(() => { const i = document.createElement('input'); i.id = 'inp'; i.style.cssText = 'position:fixed;top:10px;left:10px'; document.body.appendChild(i); i.focus({ preventScroll: true }); });
      await tall(1600); await wait(); s = await at();
      ok(!s.to.length, sport + ': not moved while a box is typed in');
      await fr.evaluate(() => document.activeElement.blur()); await wait(); s = await at();
      ok(s.to.length >= 2, sport + ': moved once the box is left');
      await tall(100); await wait(); s = await at();
      ok(s.end === 0 && s.y === 0 && s.to.includes(1) && s.to[s.to.length - 1] === 0 && !s.mh, sport + ': a page that now fits: moved a px and back, no taller after ' + JSON.stringify(s));
      await touch('touchstart'); await touch('touchend'); await wait(); s = await at();
      ok(s.to.length >= 2 && s.y === 0 && !s.mh, sport + ': a page that fits, swiped: moved a px and back');
      await tall(2000); await wait(); await at();
      await fr.evaluate(() => sheetDraw('<div class="shpop">x</div>', () => {})); await wait(); s = await at();
      ok(s.to.length >= 2, sport + ': a slip opened');
      await fr.evaluate(() => sheetDraw('<div class="shpop">y</div>', () => {})); await wait(); s = await at();
      ok(!s.to.length, sport + ': the open slip drawn again: left alone');
      await fr.evaluate(() => sheetDraw(null)); await wait(); s = await at();
      ok(s.to.length >= 2, sport + ': the slip closed');
    }
    ok(!errs.length, 'no page error ' + errs.join(' '));
  } finally { await browser.close(); srv.close(); }
  console.log(fails ? `${fails} SCROLL SYNC CHECK(S) FAILED` : 'ALL SCROLL SYNC CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
