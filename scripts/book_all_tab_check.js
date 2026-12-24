// Each book's All tab (Max, 12-14: "Novig is a combined tab. Make the other 3 books have one as well"). A real
// server.js with a stand-in for every Python script (scripts/fixtures/kalshi_group_stub.py) and saved boards on all
// four books:
//   1. league=kalshiall, kalshipolyall and pxall list that book's boards' rows alone, each tagged with its board, and
//      every board of the book's sport tabs in `boards`; none starts a pass.
//   2. Novig's All (league=all) is as it was: Novig's boards, no Polymarket or ProphetX row.
//   3. Without the Kalshi passcode the three are refused.
//   4. Clear all on kalshiall empties Kalshi's boards and no other book's.
//   5. The page has a tab for each, on its own book's page, and every board in NV_BOOK_ALLS has a tab there.
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const now = Date.now(), starts = now + 20 * 3600e3;
const U = n => `0000000${n}-aaaa-4bbb-8ccc-0000000000${String(n).padStart(2, '0')}`;
const row = (n, extra) => Object.assign({ key: `${U(n)},${U(n + 1)}`, type: 'row', player: 'Isaiah Likely', team: 'NYG', label: 'U4.5 REC · U50.5 YDS',
  r: 0.5, j: 0.3, fair: 233, fair_x: 1 / 0.3, slip_x: 3.6, ev: 0.3 * 3.6 - 1, qk: 100, wager: 250, at: now / 1000 - 600, starts,
  legs: [{ id: U(n), stat: 'rec', line: 4.5, side: 'under', p: 0.55, fair: -122, text: 'U4.5 REC' },
         { id: U(n + 1), stat: 'yds', line: 50.5, side: 'under', p: 0.55, fair: -122, text: 'U50.5 YDS' }] }, extra || {});
const board = rows => ({ started: now - 1000, finished: now, total: rows.length, done: rows.length, rows });
const saved = {
  'nfl:0': board([row(10)]),
  'kalshinfl:0': board([row(20, { key: 'KXMVE-A', book: 'kalshi' })]),
  'kalshicbb:0': board([row(22, { key: 'KXMVE-B', book: 'kalshi' })]),
  'kalshipolynfl:0': board([row(30, { key: 'PM-A', book: 'polymarket' })]),
  'pxnfl:0': board([row(40, { key: 'PX-A', book: 'prophetx' })]),
  'pxcbb:0': board([row(42, { key: 'PX-B', book: 'prophetx' })]),
};

function boot(dir) {
  fs.chmodSync(STUB, 0o755);
  fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify(saved));
  const port = 20000 + Math.floor(Math.random() * 12000);
  const env = Object.assign({}, process.env, { PORT: String(port), INJURY_REPORT: '0', NBA_DATA_DIR: dir, NOVIG_LIVE_DIR: '', PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'),
    STUB_SECS: '1', LEG_REFRESH: '0', LEG_FAST: '0', BOOK_PRICES: '0', NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234',
    KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '', POLYMARKET_KEY_ID: '', POLYMARKET_SECRET_KEY: '', DATABASE_URL: '', DISCORD_WEBHOOK_URL: '' });
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.port = port; p.out = '';
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up(p) { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${p.port}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); }
async function call(p, method, url, body, kalshi = OWNER) {
  const h = { 'X-Scan-Key': SCAN };
  if (kalshi) h['X-Kalshi-Key'] = kalshi;
  if (body) h['Content-Type'] = 'application/json';
  const r = await fetch(`http://127.0.0.1:${p.port}${url}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch (_) { j = { text: t }; }
  return { s: r.status, j };
}
const keys = j => (j.rows || []).map(r => `${r.board}|${r.key}`).sort().join(' ');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'book-all-'));
  const s = boot(dir);
  try {
    await up(s);
    const K = await call(s, 'GET', '/api/nba/novig-scan?league=kalshiall&min=-100');
    ok(K.s === 200 && keys(K.j) === 'kalshicbb|KXMVE-B kalshinfl|KXMVE-A', `Kalshi All: Kalshi's rows alone, tagged (${keys(K.j)})`);
    ok(K.j.boards && K.j.boards.map(b => b.league).join() === 'kalshinbaall,kalshinfl,kalshinflline,kalshinfltri,kalshinflq1,kalshicbb,kalshicfb,kalshinhl,kalshisoccer',
      'Kalshi All: every board of its tabs, in their order');
    ok(K.j.scanning === false && K.j.league === 'kalshiall', 'Kalshi All starts no pass');
    const P = await call(s, 'GET', '/api/nba/novig-scan?league=kalshipolyall&min=-100');
    ok(P.s === 200 && keys(P.j) === 'kalshipolynfl|PM-A', `Polymarket All: Polymarket's rows alone (${keys(P.j)})`);
    const X = await call(s, 'GET', '/api/nba/novig-scan?league=pxall&min=-100');
    ok(X.s === 200 && keys(X.j) === 'pxcbb|PX-B pxnfl|PX-A', `ProphetX All: ProphetX's rows alone (${keys(X.j)})`);
    ok(X.j.boards.map(b => b.league).join() === 'pxnba,pxnfl,pxnhl,pxcfb,pxcbb,pxsoccer', 'ProphetX All: its six boards');
    const hi = await call(s, 'GET', '/api/nba/novig-scan?league=kalshiall&min=100');
    ok(hi.s === 200 && !(hi.j.rows || []).length, 'Min EV holds on a book\'s All as on Novig\'s');
    const N = await call(s, 'GET', '/api/nba/novig-scan?league=all&min=-100', null, null);
    ok(N.s === 200 && keys(N.j) === `nfl|${U(10)},${U(11)}`, `Novig's All as before: Novig's rows (${keys(N.j)})`);
    for (const l of ['kalshiall', 'kalshipolyall', 'pxall']) {
      const d = await call(s, 'GET', `/api/nba/novig-scan?league=${l}`, null, null);
      ok(d.s >= 400 && !(d.j.rows || []).length, `${l} without the Kalshi passcode: refused (${d.s})`);
    }
    const C = await call(s, 'POST', '/api/nba/clear-rows', { league: 'kalshiall', wide: false });
    ok(C.s === 200, `Clear all on Kalshi All (${C.s} ${JSON.stringify(C.j)})`);
    const K2 = await call(s, 'GET', '/api/nba/novig-scan?league=kalshiall&min=-100');
    const P2 = await call(s, 'GET', '/api/nba/novig-scan?league=kalshipolyall&min=-100');
    const X2 = await call(s, 'GET', '/api/nba/novig-scan?league=pxall&min=-100');
    ok(!(K2.j.rows || []).length && (P2.j.rows || []).length === 1 && (X2.j.rows || []).length === 2, 'it empties Kalshi\'s boards and no other book\'s');
  } catch (e) { fails++; console.log('FAIL ' + (e.stack || e)); console.log(s.out.slice(-2000)); }
  finally { s.kill(); }

  // 5. the page
  const html = fs.readFileSync(path.join(ROOT, 'public', 'nba_scan.html'), 'utf8');
  const srv = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const m = srv.match(/const NV_BOOK_ALLS = (\{[\s\S]*?\n\});/);
  const ALLS = m ? Function(`return ${m[1]}`)() : {};
  const tabs = [...html.matchAll(/<button data-league="([a-z0-9]+)"/g)].map(x => x[1]);
  ok(['kalshiall', 'kalshipolyall', 'pxall'].every(t => tabs.includes(t)), 'the page has a tab for each book\'s All');
  ok(/const PX = l => l === "pxall"/.test(html), 'ProphetX All is on the ProphetX page (PX)');
  const KG = { kalshinfl: 'kalshinflall', kalshinflline: 'kalshinflall', kalshinfltri: 'kalshinflall', kalshinflq1: 'kalshinflall',
               kalshipolynfl: 'kalshipolynflall', kalshipolynflline: 'kalshipolynflall', kalshipolynfltri: 'kalshipolynflall', kalshipolynflq1: 'kalshipolynflall' };
  const missing = Object.values(ALLS).flat().filter(b => !tabs.includes(KG[b] || b));
  ok(Object.keys(ALLS).length === 3 && !missing.length, `every board of a book's All has a tab on its page${missing.length ? ': not ' + missing.join(', ') : ''}`);
  const names = fs.readFileSync(path.join(ROOT, 'public', 'utils', 'boardnames.js'), 'utf8');
  ok(['kalshiall', 'kalshipolyall', 'pxall'].every(t => names.includes(t + ':')), 'each is named in utils/boardnames.js');
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  console.log(fails ? `FAIL (${fails})` : 'PASS book_all_tab_check');
  process.exit(fails ? 1 : 0);
})();
