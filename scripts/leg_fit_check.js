// A leg's words never cut off on a phone (Max, 12-24, "Stroud 225+ pass yar…" on Compare: "Words getting cut off"):
// public/utils/fmt.js fitLegs, slipHtml, with rows.css, which Compare and every book tab share.
// Chromium at iPhone sizes, no server.js, no network. An iPhone's font spaces its letters wider the smaller it is set;
// Chromium's here does not, so the check adds that spacing itself.
// Run with an older copy of fmt.js to see it fail: FMT=/tmp/old_fmt.js node scripts/leg_fit_check.js
// Expected final line: "ALL LEG FIT CHECKS PASS"
'use strict';
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const U = path.join(__dirname, '..', 'public', 'utils');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const SLIPS = [
  ['Stroud 2+ pass TD', '1+ TD'],
  ['Stroud 225+ pass yards', '30+ rec yards'],
  ['Stroud 225+ pass yards', '4+ REC', '30+ rec yards'],
  ['Smith-Njigba 75+ rec yards', 'SEA Seahawks +10.5'],
  ['Croskey-Merritt 60+ rush yards', '1+ TD'],
];
(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [393, 375]) for (const track of [0, 0.12, 0.25]) {
      const page = await (await browser.newContext({ viewport: { width, height: 800 }, deviceScaleFactor: 3 })).newPage();
      const errs = []; page.on('pageerror', e => errs.push(String(e).slice(0, 200)));
      const rows = SLIPS.map(ls => `<div class="slip grid"><div class="cbet"><span class="slab">${ls.map(x => `<span class="leg1">${x}</span>`).join('')}</span></div>
        <div class="c"><b>+241</b><small>fair</small></div><div class="px top"><b>+267</b></div><div class="c"><span class="evb pos">+7.6%</span></div><div class="c"><b>$177</b></div><div class="chev">›</div></div>`).join('');
      await page.setContent(`<!doctype html><meta name=viewport content="width=device-width"><style>:root{--row:#111;--line:#333;--txt:#eee;--muted:#888;--pos:#3ecf6e}
        body{margin:0;padding:0 6px;background:#000;color:#eee;font-family:Arial,sans-serif} ${fs.readFileSync(path.join(U, 'rows.css'), 'utf8')}
        .leg1{letter-spacing:calc((12px - 1em) * ${track})}</style><div id=rows></div>`);
      await page.addScriptTag({ path: path.join(U, 'legtext.js') });
      await page.addScriptTag({ path: process.env.FMT || path.join(U, 'fmt.js') });
      await page.evaluate(h => { document.getElementById('rows').innerHTML = h; }, rows);   // (drawn after the page is up, as the boards are)
      await page.waitForTimeout(250);
      const got = await page.evaluate(() => [...document.querySelectorAll('.slab')].map(s => [...s.querySelectorAll('.leg1')].map(e => { const r = document.createRange(); r.selectNodeContents(e);
        return { t: e.textContent, over: +(r.getBoundingClientRect().width - e.getBoundingClientRect().width).toFixed(2), f: parseFloat(getComputedStyle(e).fontSize) }; })));
      const at = `${width}px, spacing ${track}: `;
      // (the longest name is asked to fit at 393px only: at 375px, in this wider font, it can still end in "…")
      got.slice(0, width === 393 ? 5 : 4).forEach(ls => ok(ls.every(l => l.over <= 0.05) && new Set(ls.map(l => l.f)).size === 1, at + ls.map(l => l.t).join(' / ') + ' whole, at ' + ls[0].f + 'px'));
      ok(got[0][0].f === 12, at + 'a slip that fits keeps its size');
      if (width === 393) ok(got[1][0].t === 'Stroud 225+ pass yards', at + '"yards" kept where it fits');
      ok(!errs.length, at + 'no page errors ' + errs.join(' '));
      if (process.env.SHOT && width === 393 && track === 0.12) await page.screenshot({ path: process.env.SHOT });
      await page.close();
    }
  } finally { await browser.close(); }
  console.log(fails ? fails + ' FAILED' : 'ALL LEG FIT CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
