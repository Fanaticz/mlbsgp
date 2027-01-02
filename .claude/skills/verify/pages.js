// The main pages of the live app at phone size: do they load, do they throw, are they wider than the phone. Reads only:
// nothing is tapped. node .claude/skills/verify/pages.js [folder for the pictures] [app URL]
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const dir = process.argv[2] || path.join(require('os').tmpdir(), 'verify_pages');
const APP = (process.argv[3] || 'https://big4bot.up.railway.app').replace(/\/+$/, '');

(async () => {
  fs.mkdirSync(dir, { recursive: true });
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  const b = await chromium.launch(proxy ? { proxy: { server: proxy } } : {});
  let bad = 0;
  await Promise.all(['/', '/nba_scan.html', '/best.html', '/bet_review.html', '/open_bets.html'].map(async p => {
    const page = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    try {
      const r = await page.goto(APP + p, { waitUntil: 'load', timeout: 30000 });
      await page.waitForTimeout(4000);
      const s = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth, text: document.body.innerText.trim().length, frames: document.querySelectorAll('iframe').length }));
      if (r.status() !== 200) errs.push('answered ' + r.status());
      if (s.wide > 391) errs.push(`${s.wide} px wide on a 390 px phone`);
      if (!s.text && !s.frames) errs.push('empty');
      await page.screenshot({ path: path.join(dir, (p.replace(/\W+/g, '_').replace(/^_|_html$/g, '') || 'home') + '.png') });
    } catch (e) { errs.push(e.message.split('\n')[0]); }
    if (errs.length) bad++;
    console.log(`${errs.length ? 'BAD ' : 'ok  '} ${p}${errs.length ? ': ' + errs.slice(0, 3).join('; ') : ''}`);
  }));
  await b.close();
  console.log(`${bad ? 'NOT OK' : 'ALL OK'}: pictures in ${dir}`);
  process.exit(bad ? 1 : 0);
})();
