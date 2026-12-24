// The Discord button posts the price the page shows (Max, 12-9: a post at 2.98x +4.1% beside Compare's 3.10x +7.9%
// at the same minute, "Didn't match"). A real server.js, the boards saved as passes leave them, no network, no key's
// value, alerts in dry run (the message goes to the log).
//  - one CBB slip on Novig's board at 2.98x, and Polymarket's row of it, priced 5 minutes later, carrying Novig's
//    newer 3.10x (novig_x): Compare's line shows Novig 3.10x.
//  - Compare's Discord button (book: novig) posts 3.10x, at the EV that price gives: not the Novig row's own 2.98x.
//  - Compare's button on Polymarket's price posts Polymarket's.
//  - the Novig tab's button (no book) posts its row's own price, as that tab shows it.
// Expected final line: "ALL DISCORD PUSH PRICE CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'discord-push-'));
const PORT = 20000 + Math.floor(Math.random() * 12000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

const now = Date.now(), starts = now + 4 * 3600e3, at = now / 1000 - 600;
const U = i => `01a23405-dad3-7032-9970-c0c98575762${i}`;
const lg = [{ stat: 'tt', side: 'over', line: 84.5, p: 0.517, text: 'BYU TT o84.5' }, { stat: 'tt', side: 'over', line: 78.5, p: 0.558, text: 'Utah State TT o78.5' }];
const j = 0.3497, fx = 1 / j, label = lg.map(L => L.text).join(' · ');
const nv = { type: 'row', book: 'novig', key: [1, 2].map(U).join(','), player: 'Utah State @ BYU', id: 'ev9', team: 'BYU', tier: 5, starts, at, label,
  j, fair_x: fx, fair: 186, slip_x: 2.98, ev: j * 2.98 - 1, qk: 0.52, pair_rs: [0.37], rough: false,
  legs: lg.map((L, i) => Object.assign({}, L, { id: U(i + 1), fair: 0 })) };
const pm = { type: 'row', book: 'polymarket', key: 'pm-a:yes,pm-b:yes', player: 'Utah State @ BYU', id: 'byu-usu', team: 'BYU', tier: 5, starts, at: at + 300, label,
  j, fair_x: fx, fair: 186, slip_x: 2.82, ev: j * 2.82 - 1, novig_x: 3.10, url: 'https://polymarket.com/event/x', pair_rs: [0.37], rough: false,
  legs: lg.map((L, i) => Object.assign({}, L, { id: ['pm-a', 'pm-b'][i], yes: true, nv: U(i + 1) })) };
const board = rows => ({ started: now, finished: now - 1000, total: rows.length, done: rows.length, rows });
fs.writeFileSync(path.join(dir, 'novig_scan_boards.json'), JSON.stringify({ 'cbb:0': board([nv]), 'kalshipolycbb:0': board([pm]) }));

function boot() {
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'), STUB_SECS: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_VAULT_KEY: '',
    POLYMARKET_KEY_ID: 'pm-id', POLYMARKET_SECRET_KEY: 'pm-secret', DATABASE_URL: '', DISCORD_WEBHOOK_URL: 'https://example.invalid/hook',
    ALERTS_ENABLED: '1', ALERTS_DRY_RUN: '1', LEG_REFRESH: '0', KALSHI_LIVE: '0', POLY_LIVE: '0', PX_LIST: '0', BOOK_PRICES: '0', PUSH: '0' });
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = '';
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up() { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); }
const H = { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': OWNER, 'Content-Type': 'application/json' };
const pushed = srv => srv.out.split('\n').filter(l => l.includes('PUSHED')).pop() || '';

(async () => {
  let srv;
  try {
    srv = boot();
    await up();
    const b = await (await fetch(`http://127.0.0.1:${PORT}/api/nba/best?sport=cbb`, { headers: H, cache: 'no-store' })).json();
    const c = (b.rows || []).find(r => r.label === label);
    ok(c && c.books.novig && c.books.novig.x === 3.1, `Compare's line shows Novig at 3.10x (${c && c.books.novig && c.books.novig.x})`);
    const push = async body => { const r = await fetch(`http://127.0.0.1:${PORT}/api/nba/novig-push`, { method: 'POST', headers: H, body: JSON.stringify(body) });
      const o = await r.json().catch(() => ({})); await sleep(300); return { status: r.status, o, line: pushed(srv) }; };
    let r = await push({ league: c.board, wide: false, key: c.key, book: 'novig' });
    console.log('  ' + r.line);
    const ev = ((j * 3.1 - 1) * 100).toFixed(1);
    ok(r.status === 200 && / Novig 3\.10x /.test(r.line), 'Compare\'s Discord on Novig posts 3.10x, the price the line shows');
    ok(r.line.includes(`EV +${ev}%`), `at the EV that price gives (+${ev}%)`);
    r = await push({ league: c.board, wide: false, key: c.key, book: 'polymarket' });
    console.log('  ' + r.line);
    ok(r.status === 200 && / Polymarket 2\.82x /.test(r.line), 'Compare\'s Discord on Polymarket posts Polymarket\'s 2.82x');
    r = await push({ league: 'cbb', wide: false, key: nv.key });
    console.log('  ' + r.line);
    ok(r.status === 200 && / Novig 2\.98x /.test(r.line), 'the Novig tab\'s Discord (no book) posts its row\'s own 2.98x, as that tab shows it');
  } catch (e) {
    fails++; console.log('FAIL ' + (e && e.stack || e));
    if (srv) console.log(srv.out.slice(-2000));
  } finally {
    if (srv) srv.kill();
  }
  console.log('\n' + (fails ? `${fails} DISCORD PUSH PRICE CHECK(S) FAILED` : 'ALL DISCORD PUSH PRICE CHECKS PASS'));
  process.exit(fails ? 1 : 0);
})();
