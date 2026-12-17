// A card's header EV is its first slip's (Max, 12-17, a screenshot of the Novig NBA tab mid-pass: Daniel Gafford's card
// listed 8+ REB · 2+ BLK at +14.7% (priced 22 minutes before) over 13+ PTS · 8+ REB at +0.5% (priced by the pass now
// running), and its header said +0.5%). The header picked a slip from the pass now running first (isOld); the card's
// list goes by 30 minutes (stale) alone. Now both go by stale: the header says +14.7% with its age beside it.
// A slip over 30 minutes old still goes under a fresh one, in the list and the header alike.
// The book tab in Chromium, served from public/, every /api/ call answered here: no server.js, no network, no key.
// Expected final line: "ALL CARD HEAD EV CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const now = Date.now(), starts = now + 3 * 3600e3, passStart = now - 3 * 60e3;
let n = 0;
const row = (player, label, ev, agoMin) => ({ board: 'nba', book: 'novig', key: 'k' + (++n), id: player.replace(/ /g, '').toLowerCase(), player, team: 'DAL',
  label, tier: 1, kind: 'k' + n,
  legs: [{ id: 'L' + n + 'a', text: label.split(' · ')[0], p: 0.45, fair: 122 }, { id: 'L' + n + 'b', text: label.split(' · ')[1], p: 0.4, fair: 150 }],
  ev, qk: ev > 0 ? 0.3 : 0, slip_x: 4, j: (1 + ev) / 4, r: 0.3, starts, at: (now - agoMin * 60e3) / 1000 });
let ROWS = [];
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/novig-scan') {
    const rows = u.searchParams.get('league') === 'nba' ? ROWS : [];
    return json({ now: Date.now(), league: 'nba', wide: false, scanning: true, busy: null, started: passStart, finished: now - 30 * 60e3, stopped: 0, total: 529, done: 349, rows, out: 0, events: [], why: {} });
  }
  if (u.pathname.startsWith('/api/')) return json({});
  const f = path.join(PUB, decodeURIComponent(u.pathname === '/' ? '/nba_scan.html' : u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    for (const [name, vp] of [['phone', { width: 400, height: 900 }], ['PC', { width: 1300, height: 1000 }]]) {
      ROWS = [row('Daniel Gafford', '8+ REB · 2+ BLK', 0.147, 22), row('Daniel Gafford', '13+ PTS · 8+ REB', 0.005, 1),
        row('Ivica Zubac', '10+ REB · 2+ BLK', 0.088, 1),
        row('Obi Toppin', '12+ PTS · 6+ REB', 0.20, 40), row('Obi Toppin', '10+ PTS · 2+ AST', 0.04, 1)];
      const page = await browser.newPage({ viewport: vp });
      await page.addInitScript(() => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaNovigScan', JSON.stringify({ league: 'nba', minev: 0 })); });
      const errs = [];
      page.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 600)));
      await page.goto(base + '/nba_scan.html');
      await page.waitForSelector('.pc', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(1200);
      const card = who => page.evaluate(w => {
        const el = [...document.querySelectorAll('.pc')].find(e => e.dataset.c === w);
        if (!el) return null;
        const head = el.querySelector('.pev');
        return { ev: head ? head.firstChild.textContent : '', age: head && head.querySelector('small') ? head.querySelector('small').textContent : '' };
      }, who);
      const g = await card('n|daniel gafford');
      ok(g && g.ev === '+14.7%', `${name}: Gafford's header is his first slip's +14.7%, priced before this pass: ${JSON.stringify(g)}`);
      ok(g && /22m/.test(g.age), `${name}: with its age beside it: ${JSON.stringify(g)}`);
      const z = await card('n|ivica zubac');
      ok(z && z.ev === '+8.8%' && !z.age, `${name}: Zubac's, priced by this pass, with no age: ${JSON.stringify(z)}`);
      const t = await card('n|obi toppin');
      ok(t && t.ev === '+4.0%', `${name}: Toppin's +20% priced 40 minutes ago is under his fresh +4.0%, in the header too: ${JSON.stringify(t)}`);
      const order = await page.evaluate(() => [...document.querySelectorAll('.pc')].map(e => e.dataset.c));
      ok(order.indexOf('n|daniel gafford') >= 0, `${name}: cards drawn: ${order}`);
      ok(!errs.length, `${name}: no page error ` + errs.join(' '));
      await page.close();
    }
  } finally { await browser.close(); srv.close(); }
  console.log(fails ? `${fails} CARD HEAD EV CHECK(S) FAILED` : 'ALL CARD HEAD EV CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
