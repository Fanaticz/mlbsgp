// The tab bar page is never an old copy (Max, 12-19: "Sometimes when I load app, the old format shows up. It's hidden
// somewhere"): server.js appPage sends public/index.html no-store with a stamp of its bytes, /api/app-version says the
// stamp, the page checks itself when shown (index.html appFresh) and a board checks a tab bar that has no check
// (utils/fmt.js appFresh).
// The real server.js, no keys, Chromium at iPhone 13 size; the old copy is a stand-in page with no stamp, given to the
// browser in place of the server's answer once. No network.
// Expected final line: "ALL APP FRESH CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const { chromium, devices } = require('playwright');
const ROOT = path.join(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-fresh-'));
  const port = 20000 + Math.floor(Math.random() * 12000), base = `http://127.0.0.1:${port}`;
  const env = Object.assign({}, process.env, { PORT: String(port), INJURY_REPORT: '0', NBA_DATA_DIR: dir, NOVIG_LIVE_DIR: '', NOVIG_SCAN_KEY: '', KALSHI_TAB_KEY: '',
    KALSHI_VAULT_KEY: '', POLYMARKET_KEY_ID: '', PROPHETX_ACCESS_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '', PUSH: '0', BOOK_PRICES: '0' });
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: 'ignore' });
  let browser;
  try {
    let up = false;
    for (let i = 0; i < 100 && !up; i++) { try { await fetch(base + '/api/app-version'); up = true; } catch (_) { await sleep(200); } }
    if (!up) throw new Error('server did not start');

    // 1. what the server sends
    const v = (await (await fetch(base + '/api/app-version')).json()).v;
    ok(/^[0-9a-f]{12}$/.test(v || ''), 'the stamp is said (' + v + ')');
    for (const u of ['/', '/index.html', '/?sport=polyscan']) {
      const r = await fetch(base + u), t = await r.text();
      ok(r.headers.get('cache-control') === 'no-store', u + ': no-store');
      ok(t.includes(`<html lang="en" data-v="${v}">`) && t.includes('id="sportBar"'), u + ': the page, with the stamp');
    }
    const b = await fetch(base + '/nba_scan.html');
    ok(b.headers.get('cache-control') === 'no-cache', 'a board is still no-cache (asked again, 304 when unchanged)');

    browser = await chromium.launch();
    const ctx = await browser.newContext({ ...devices['iPhone 13'] });

    // 2. an old copy of the tab bar (no stamp, no check) around today's board: the board loads the server's
    {
      const page = await ctx.newPage();
      let tops = 0, old = 1;
      await page.route(u => new URL(u).pathname === '/', route => {
        tops++;
        if (old-- > 0) return route.fulfill({ contentType: 'text/html', body: '<!DOCTYPE html><html lang="en"><body><div id="oldbar">COMPARE NOVIG</div><iframe src="nba_scan.html?poly=1" style="width:100%;height:500px"></iframe></body></html>' });
        return route.continue();
      });
      await page.goto(base + '/?sport=polyscan');
      await page.waitForFunction(() => document.documentElement.getAttribute('data-v'), null, { timeout: 15000 }).catch(() => {});
      ok(await page.evaluate(() => !document.getElementById('oldbar') && !!document.getElementById('sportBar')), 'old copy: replaced by the server\'s page');
      ok(await page.evaluate(() => getComputedStyle(document.getElementById('sportBar')).position) === 'fixed', 'old copy: the tabs are at the foot now');
      ok(page.url().endsWith('/?sport=polyscan'), 'old copy: still on its tab');
      await page.waitForTimeout(2500);
      ok(tops === 2, 'old copy: loaded again once (' + tops + ')');
      await page.close();
    }

    // 3. an old copy that stays old (nothing can make it right): loaded again once, then left alone
    {
      const page = await ctx.newPage();
      let tops = 0;
      await page.route(u => new URL(u).pathname === '/', route => { tops++;
        route.fulfill({ contentType: 'text/html', body: '<!DOCTYPE html><html lang="en"><body><iframe src="nba_scan.html" style="width:100%;height:500px"></iframe></body></html>' }); });
      await page.goto(base + '/');
      await page.waitForTimeout(5000);
      ok(tops === 2, 'stuck copy: one try, no loop (' + tops + ')');
      await page.close();
    }

    // 4. today's page: left alone while its stamp is the server's; loaded again once when the server's moves
    {
      const page = await ctx.newPage();
      let tops = 0, say = null;
      await page.route(u => new URL(u).pathname === '/', route => { tops++; route.continue(); });
      await page.route('**/api/app-version', route => say ? route.fulfill({ contentType: 'application/json', body: JSON.stringify({ v: say }) }) : route.continue());
      await page.goto(base + '/?sport=polyscan');
      await page.waitForTimeout(2500);
      await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('pageshow')); });
      await page.waitForTimeout(1500);
      ok(tops === 1, 'same stamp: not loaded again (' + tops + ')');
      say = 'aaaaaaaaaaaa';   // a deploy changed the tab bar page
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await page.waitForTimeout(3000);
      ok(tops === 2, 'new stamp: loaded again when shown (' + tops + ')');
      await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('pageshow')); });
      await page.waitForTimeout(2500);
      ok(tops === 2, 'new stamp the page can\'t reach: one try, no loop (' + tops + ')');
      await page.close();
    }
  } catch (e) { fails++; console.log('FAIL ' + (e && e.stack || e)); }
  finally { if (browser) await browser.close(); srv.kill(); try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); } catch (_) {} }
  console.log(fails ? fails + ' FAILED' : 'ALL APP FRESH CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
