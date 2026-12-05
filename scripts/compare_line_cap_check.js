// Compare's NHL line cap (Max, 12-5: "yes" to capping the total stake per forward line, then "Group by lines"). The
// cards on one line tonight (the slip's nhl_line, "TB F2") are one group; a card with no line joins the cards it shares
// a skater with. What is in on any card of a group counts against 1.25x the group's largest QK.
// public/best.html in Chromium, served from public/, with every /api/ call answered here: no server.js, no network,
// no key. Expected final line: "ALL COMPARE LINE CAP CHECKS PASS"
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const PUB = path.join(__dirname, '..', 'public');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const now = Date.now(), starts = now + 3 * 3600e3;
let n = 0;
const row = (player, team, j, x, label, line) => ({ board: 'kalshinhl', key: 'k' + (++n), player, team, label, j, r: 0.5, starts, at: now / 1000,
  nhl_line: line || null,
  legs: [{ id: 'L' + n + 'a', text: label.split(' · ')[0], fair: 200 }, { id: 'L' + n + 'b', text: label.split(' · ')[1], fair: 200 }],
  books: { kalshi: { x, at: now, board: 'kalshinhl', key: 'k' + n } } });
const NHL = [
  // TB's second line: three cards
  row('Zemgus Girgensons + Ilya Mikheyev', 'TB', 0.1612, 10.29, 'Girgensons 1+ point · Mikheyev 1+ point', 'TB F2'),
  row('Zemgus Girgensons + Yanni Gourde', 'TB', 0.1374, 11.2, 'Girgensons 1+ point · Gourde 1+ point', 'TB F2'),
  row('Ilya Mikheyev + Yanni Gourde', 'TB', 0.1547, 8.02, 'Mikheyev 1+ point · Gourde 1+ point', 'TB F2'),
  // a forward with a defenceman, no line of their own: joins the line of the skater it shares (Mikheyev, F2)
  row('Ilya Mikheyev + J.J. Moser', 'TB', 0.12, 9.0, 'Mikheyev 1+ goal · Moser 1+ assist', null),
  // TB's first line: its own group, though Point is also on the PP1 card below
  row('Brayden Point + Jake Guentzel', 'TB', 0.2, 6.0, 'Point 1+ goal · Guentzel 1+ assist', 'TB F1'),
  row('Jake Guentzel + Dominic James', 'TB', 0.2, 6.5, 'Guentzel 1+ goal · James 1+ assist', 'TB F1'),
  // one power-play unit only, the one card there: no cap
  row('Brayden Point + John Carlson', 'TB', 0.18, 7.0, 'Point 1+ goal · Carlson 1+ assist', 'TB PP1'),
  row('Taylor Hall + Logan Stankoven', 'CAR', 0.1364, 8.5, 'Hall 1+ goal · Stankoven 1+ assist', 'CAR F1'),
  // the lines not read (no nhl_line): the cards that share a skater are one group; the team is part of the key
  row('Ilya Mikheyev + Someone Else', 'VAN', 0.15, 8.0, 'Mikheyev 1+ goal · Else 1+ assist', null),
  row('Someone Else + Other Guy', 'VAN', 0.15, 7.6, 'Else 1+ goal · Guy 1+ assist', null),
];
const NBA = [row('Jalen Brunson + Josh Hart', 'NYK', 0.2, 6.0, 'Brunson 25+ PTS · Hart 10+ REB'),
  row('Jalen Brunson + Karl-Anthony Towns', 'NYK', 0.2, 6.0, 'Brunson 25+ PTS · Towns 10+ REB')];
let POS = [];
const qk = (p, x) => Math.max(1, Math.round(Math.max(0, (p * (x - 1) - (1 - p)) / (x - 1)) * 25 * 250));
const QGM = qk(0.1612, 10.29), QGG = qk(0.1374, 11.2), QMG = qk(0.1547, 8.02), CAP = Math.round(Math.max(QGM, QGG, QMG, qk(0.12, 9)) * 1.25);
const F1CAP = Math.round(Math.max(qk(0.2, 6), qk(0.2, 6.5)) * 1.25), VANCAP = Math.round(Math.max(qk(0.15, 8), qk(0.15, 7.6)) * 1.25);

const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/nba/best') {
    const sport = u.searchParams.get('sport');
    return json({ sport, now, books: ['novig', 'kalshi', 'prophetx'], status: [], rows: JSON.parse(JSON.stringify(sport === 'nhl' ? NHL : NBA)) });
  }
  if (u.pathname === '/api/nba/kalshi-positions') return json({ positions: POS, file: [], synced: {}, at: now, now });
  if (u.pathname === '/api/nba/poly-positions') return json({ positions: [], at: now, now });
  if (u.pathname.startsWith('/api/')) return json({});
  const f = path.join(PUB, decodeURIComponent(u.pathname === '/' ? '/best.html' : u.pathname));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    const open = async (sport, pos) => {
      POS = pos;
      const page = await browser.newPage();
      await page.addInitScript(s => { localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
        localStorage.setItem('bestBoard', JSON.stringify({ sport: s, minev: 0 })); }, sport);
      const errs = [];
      page.on('pageerror', e => errs.push(String(e)));
      await page.goto(base + '/best.html');
      await page.waitForSelector('.pc');
      await page.waitForTimeout(2200);   // the page reads the positions 1.5 s after it opens, then redraws
      const head = await page.$$eval('.p2', els => Object.fromEntries(els.map(e => [e.dataset.n, e.textContent.replace(/\s+/g, ' ').trim()])));
      return { page, head, errs };
    };
    const d = v => '$' + Math.round(v).toLocaleString();

    // 1. nothing in: each card its own QK, and its line's cap beside it
    let { page, head, errs } = await open('nhl', []);
    ok(!errs.length, 'NHL: no page error ' + errs.join(' '));
    const GM = 'Zemgus Girgensons + Ilya Mikheyev', GG = 'Zemgus Girgensons + Yanni Gourde';
    ok(head[GM] === `Nothing in yet · QK ${d(QGM)} · F2 line max ${d(CAP)}`, `G + M: own QK, F2's cap ${d(CAP)}: ${head[GM]}`);
    ok(head['Ilya Mikheyev + Yanni Gourde'] === `Nothing in yet · QK ${d(QMG)} · F2 line max ${d(CAP)}`, `M + G: own QK: ${head['Ilya Mikheyev + Yanni Gourde']}`);
    ok(/F2 line max/.test(head['Ilya Mikheyev + J.J. Moser'] || ''), 'Mikheyev + Moser (no line of its own) on F2 with Mikheyev: ' + head['Ilya Mikheyev + J.J. Moser']);
    ok(head['Brayden Point + Jake Guentzel'] === `Nothing in yet · QK ${d(qk(0.2, 6))} · F1 line max ${d(F1CAP)}`, 'TB F1 its own group: ' + head['Brayden Point + Jake Guentzel']);
    ok(head['Brayden Point + John Carlson'] && !/line/.test(head['Brayden Point + John Carlson']), 'TB PP1, one card: no cap, though Point is on F1: ' + head['Brayden Point + John Carlson']);
    ok(head['Taylor Hall + Logan Stankoven'] && !/line/.test(head['Taylor Hall + Logan Stankoven']), 'Hall + Stankoven, alone on CAR F1: no line cap');
    ok(head['Ilya Mikheyev + Someone Else'] === `Nothing in yet · QK ${d(qk(0.15, 8))} · line max ${d(VANCAP)}`, 'lines not read: shared skater on one team, not TB\'s Mikheyev: ' + head['Ilya Mikheyev + Someone Else']);
    const tip = await page.$eval(`[data-n="${GM}"] .pln`, e => e.title);
    ok(/^4 cards on TB F2 tonight \(Girgensons, Mikheyev, Gourde, Moser\)/.test(tip), 'the line\'s title names it and its skaters: ' + tip);
    await page.close();

    // 2. $100 on Girgensons + Mikheyev: the others may take the line's cap less it; F1 untouched
    const gm = t => [{ title: 'yes Zemgus Girgensons: 1+ points,yes Ilya Mikheyev: 1+ points', contracts: 10, cost: t, fees: 0, ticker: 'KX1' }];
    ({ page, head } = await open('nhl', gm(100)));
    ok(head[GM] === `$100 in of QK ${d(QGM)} · ${d(QGM - 100)} to go · F2 line $100 of ${d(CAP)}`, '$100 in: ' + head[GM]);
    ok(head[GG] === `Nothing in yet · QK ${d(Math.min(QGG, CAP - 100))} · F2 line $100 of ${d(CAP)}`, 'G + G beside it: ' + head[GG]);
    ok(head['Brayden Point + Jake Guentzel'] === `Nothing in yet · QK ${d(qk(0.2, 6))} · F1 line max ${d(F1CAP)}`, 'F1 not touched by F2\'s bet');
    await page.close();

    // 3. the best slip's whole QK in: the others get what is left of the line, and the stake box says so
    ({ page, head } = await open('nhl', gm(QGM)));
    const left = CAP - QGM;
    ok(head[GG] === `Nothing in yet · QK ${d(left)} · F2 line ${d(QGM)} of ${d(CAP)}`, `G + G: ${d(left)} left on the line: ` + head[GG]);
    await page.click('.slip[data-k="kalshinhl|k2"]');
    const box = await page.$eval('input[data-stk="kalshinhl|k2"]', e => e.placeholder);
    const btn = await page.$eval('button[data-bet="kalshinhl|k2"]', e => e.textContent);
    ok(box === '$' + left && btn.startsWith(`Bet $${left} on Kalshi`), `stake box and Bet at what is left: ${box} · ${btn}`);
    await page.close();

    // 4. over the line's cap: the other cards say the line is full and offer nothing
    ({ page, head } = await open('nhl', gm(CAP + 50)));
    ok(head[GG] === `Nothing in yet · line full · F2 line ${d(CAP + 50)} of ${d(CAP)}`, 'line full: ' + head[GG]);
    ok(head['Taylor Hall + Logan Stankoven'] && !/line/.test(head['Taylor Hall + Logan Stankoven']), 'another team\'s card is untouched');
    await page.close();

    // 5. a bet on Point + Carlson (PP1): not F1's, though Point is on F1
    ({ page, head } = await open('nhl', [{ title: 'yes Brayden Point: 1+ goals,yes John Carlson: 1+ assists', contracts: 10, cost: 200, fees: 0, ticker: 'KX2' }]));
    ok(head['Brayden Point + Jake Guentzel'] === `Nothing in yet · QK ${d(qk(0.2, 6))} · F1 line max ${d(F1CAP)}`, 'a PP1 bet leaves F1 alone: ' + head['Brayden Point + Jake Guentzel']);
    ok(/^\$200 in/.test(head['Brayden Point + John Carlson'] || ''), 'and is on its own card: ' + head['Brayden Point + John Carlson']);
    await page.close();

    // 6. NBA: two cards sharing Brunson are left as they were
    ({ page, head } = await open('nba', []));
    ok(Object.keys(head).length === 2 && Object.values(head).every(t => !/line/.test(t)), 'NBA: no line cap: ' + JSON.stringify(head));
    await page.close();
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(fails ? `${fails} FAILED` : 'ALL COMPARE LINE CAP CHECKS PASS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
