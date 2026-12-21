// Compare's NHL line cap (Max, 12-5: "yes" to capping the total stake per forward line, then "Group by lines"). The
// pairs on one line tonight (the slip's nhl_line, "TB F2") are one card, headed by the line's skaters ("Group them like
// that. Like the headers"); a pair with no line joins the pairs it shares a skater with. What is in on two of the line's
// skaters counts against 1.25x its largest QK.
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
const row = (player, team, j, x, label, line, names) => ({ board: 'kalshinhl', key: 'k' + (++n), player, team, label, j, r: 0.5, starts, at: now / 1000,
  nhl_line: line || null, ...(names ? { nhl_line_names: names } : {}),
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
  // the whole line off Daily Faceoff (nhl_line_names, 12-7): Jarvis has no slip but heads the card with them
  row('Taylor Hall + Logan Stankoven', 'CAR', 0.1364, 8.5, 'Hall 1+ goal · Stankoven 1+ assist', 'CAR F1', ['Seth Jarvis', 'Logan Stankoven', 'Taylor Hall']),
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
      await page.addInitScript(s => { localStorage.setItem('cardsOpen', 'all'); localStorage.setItem('nbaScanKey', 'k'); localStorage.setItem('nbaScanKalshiKey', 'k');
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

    const F2 = 'Zemgus Girgensons · Ilya Mikheyev · Yanni Gourde · J.J. Moser', F1 = 'Brayden Point · Jake Guentzel · Dominic James';
    const VAN = 'Ilya Mikheyev · Someone Else · Other Guy', PP1 = 'Brayden Point · John Carlson', HS = 'Seth Jarvis · Logan Stankoven · Taylor Hall';
    // the slips under a card: the .slip rows after its header, up to the next header
    const under = (page, n) => page.evaluate(n => { const out = []; let e = [...document.querySelectorAll('.pc')].find(h => h.dataset.n === n);
      if (!e) return null; e = e.nextElementSibling; while (e && !e.classList.contains('pc')) { if (e.classList.contains('slip')) out.push(e.dataset.k); e = e.nextElementSibling; } return out; }, n);

    // 1. nothing in: one card per line, headed by its skaters, the line under them, the line's cap in the header
    let { page, head, errs } = await open('nhl', []);
    ok(!errs.length, 'NHL: no page error ' + errs.join(' '));
    ok(head[F2] === `No bets line max ${d(CAP)}`, `TB F2's card, its cap ${d(CAP)}: ${head[F2]}`);
    ok(JSON.stringify(await under(page, F2)) === JSON.stringify(['kalshinhl|k1', 'kalshinhl|k2', 'kalshinhl|k3', 'kalshinhl|k4']),
       'its four slips under it (Moser\'s with no line of its own, through Mikheyev): ' + JSON.stringify(await under(page, F2)));
    ok(!('Zemgus Girgensons + Ilya Mikheyev' in head) && !(await page.$('.pc[data-n="Zemgus Girgensons + Ilya Mikheyev"]')), 'no card of its own for a pair on a line');
    const sub = await page.$eval(`.pc[data-n="${F2}"] small`, e => e.textContent);
    ok(/^TB · F2 line · /.test(sub), 'under the names: the team and the line: ' + sub);
    ok(head[F1] === `No bets line max ${d(F1CAP)}`, 'TB F1, its own card: ' + head[F1]);
    // a pair alone on its line is a line card too (12-7: a lone Kalshi slip showed no line), its max its own QK
    ok(head[PP1] === `No bets line max ${d(qk(0.18, 7))}`, 'TB PP1, one pair: its own line card, though Point is on F1: ' + head[PP1]);
    ok(head[HS] === `No bets line max ${d(qk(0.1364, 8.5))}`, 'Hall + Stankoven, alone on CAR F1: a line card at its QK: ' + head[HS]);
    const hsub = await page.$eval(`.pc[data-n="${HS}"] small`, e => e.textContent);
    ok(/^CAR · F1 line · /.test(hsub), 'its line under the names: ' + hsub);
    ok(!('Taylor Hall + Logan Stankoven' in head), 'no plain pair card for it');
    const htip = await page.$eval(`.p2[data-n="${HS}"] .pln`, e => e.title);
    ok(/^1 pair on CAR F1 tonight: capped at its QK\./.test(htip), 'its title says one pair: ' + htip);
    ok(head[F1] !== undefined && !/Jarvis/.test(F1), 'a line with no names from the page: the skaters with slips, as before');
    ok(head[VAN] === `No bets line max ${d(VANCAP)}`, 'lines not read: one card for the pairs sharing a skater, VAN\'s Mikheyev not TB\'s: ' + head[VAN]);
    const vsub = await page.$eval(`.pc[data-n="${VAN}"] small`, e => e.textContent);
    ok(/^VAN · one line \(shared skaters\)/.test(vsub), 'its line unknown: ' + vsub);
    const tip = await page.$eval(`.p2[data-n="${F2}"] .pln`, e => e.title);
    ok(/^4 pairs on TB F2 tonight/.test(tip), 'the cap\'s title: ' + tip);
    await page.click('.slip[data-k="kalshinhl|k1"]');
    ok(await page.$eval('input[data-stk="kalshinhl|k1"]', e => e.placeholder) === d(Math.round(QGM / 50) * 50), 'a slip\'s stake: its own QK while the line has room, to the nearest $50 (12-20: utils/fmt.js bet50)');
    await page.close();

    // 2. $100 on Girgensons + Mikheyev: the line's header counts it; F1 untouched
    const gm = t => [{ title: 'yes Zemgus Girgensons: 1+ points,yes Ilya Mikheyev: 1+ points', contracts: 10, cost: t, fees: 0, ticker: 'KX1' }];
    ({ page, head } = await open('nhl', gm(100)));
    ok(head[F2] === `$100 / line max ${d(CAP)} ${d(CAP - 100)} left`, '$100 in: ' + head[F2]);
    ok(head[F1] === `No bets line max ${d(F1CAP)}`, 'F1 not touched by F2\'s bet');
    await page.close();

    // 3. the best slip's whole QK in: the others' stake is what is left of the line
    ({ page, head } = await open('nhl', gm(QGM)));
    const left = CAP - QGM;
    ok(head[F2] === `${d(QGM)} / line max ${d(CAP)} ${d(left)} left`, 'G + M\'s QK in: ' + head[F2]);
    await page.click('.slip[data-k="kalshinhl|k2"]');
    const box = await page.$eval('input[data-stk="kalshinhl|k2"]', e => e.placeholder);
    const btn = await page.$eval('button[data-bet="kalshinhl|k2"]', e => e.textContent);
    const left50 = Math.floor(left / 50) * 50;   // (to the $50 under the line's room, never past it: 12-20, utils/fmt.js bet50)
    ok(box === '$' + left50 && btn.startsWith(`Bet $${left50} on Kalshi`), `G + Gourde's stake box and Bet at what is left, to the $50 under it: ${box} · ${btn}`);
    await page.close();

    // 4. over the line's cap
    const OVER = Math.round(CAP * 1.3);   // "over" past 15% above the cap, as a pair's QK
    ({ page, head } = await open('nhl', gm(OVER)));
    ok(head[F2] === `${d(OVER)} / line max ${d(CAP)} In for max`, 'over: ' + head[F2]);
    await page.click('.slip[data-k="kalshinhl|k2"]');
    ok(await page.$eval('input[data-stk="kalshinhl|k2"]', e => e.placeholder) === 'stake $', 'nothing offered on the line\'s other slips (12-21: a plain box, not "$0")');
    ok(head[HS] === `No bets line max ${d(qk(0.1364, 8.5))}`, 'another team\'s card is untouched');
    await page.close();

    // 5. a bet on Point + Carlson (PP1): not F1's, though Point is on F1
    ({ page, head } = await open('nhl', [{ title: 'yes Brayden Point: 1+ goals,yes John Carlson: 1+ assists', contracts: 10, cost: 200, fees: 0, ticker: 'KX2' }]));
    ok(head[F1] === `No bets line max ${d(F1CAP)}`, 'a PP1 bet leaves F1 alone: ' + head[F1]);
    ok(/^\$200 \//.test(head[PP1] || ''), 'and is on its own card: ' + head[PP1]);
    await page.close();

    // 5b. a bet on Jarvis + Hall (no slip of theirs on the board): on CAR F1's card, since both are on the line
    ({ page, head } = await open('nhl', [{ title: 'yes Seth Jarvis: 1+ goals,yes Taylor Hall: 1+ assists', contracts: 10, cost: 90, fees: 0, ticker: 'KX3' }]));
    ok(/^\$90 \/ line max /.test(head[HS] || ''), 'a bet on the line\'s third skater and one of the pair counts on the line: ' + head[HS]);
    ok(head[F1] === `No bets line max ${d(F1CAP)}`, 'and not on TB F1: ' + head[F1]);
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
