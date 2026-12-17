// The "I bet" flags are the login's, not the device's (Max, 12-9: "can you make \"bets i flagged\" same on phone and PC?
// we have logins, so should be able to save them that way vs locally"). A real server.js (Python stood in for by
// scripts/fixtures/kalshi_group_stub.py) and two Chromium "devices" holding the same passcodes, each with its own
// localStorage. Covers: a flag made on the phone is on the PC after utils/fmt.js pullNotes (and the PC's on the phone);
// one taken off on either is gone from the other, and the device that still held it cannot send it back; a group
// member's notes are not the owner's; a device with no Kalshi passcode asks nothing.
// Expected final line: "ALL NOTES SYNC CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), { spawn } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-sync-'));
const PORT = 20000 + Math.floor(Math.random() * 20000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const PEM = '-----BEGIN RSA PRIVATE KEY-----\n' + crypto.randomBytes(300).toString('base64') + '\n-----END RSA PRIVATE KEY-----';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const base = `http://127.0.0.1:${PORT}`;

function boot() {
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: path.join(dir, 'stub.log'), STUB_SECS: '1',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_OWNER_NAME: 'Max', KALSHI_VAULT_KEY: 'v'.repeat(40),
    DATABASE_URL: '', BOOK_PRICES: '0', PIKKIT_API: 'http://127.0.0.1:1' });
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) delete env[k];
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = '';
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up() { for (let i = 0; i < 100; i++) { try { await fetch(base + '/'); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); }
async function call(method, url, k, body) {
  const h = { 'X-Scan-Key': SCAN };
  if (k) h['X-Kalshi-Key'] = k;
  if (body) h['Content-Type'] = 'application/json';
  const r = await fetch(base + url, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch (_) { j = {}; }
  return { s: r.status, j };
}
const starts = Date.now() + 3 * 3600e3;
const note = (id, player, extra) => Object.assign({ id, at: Date.now() - 60000, key: 'k-' + id, board: 'cbb', player, team: 'DUQ', label: '1H Under 61.5 · Under 130.5',
  stake: 0, flag: true, x: 3.49, fair: 165, starts, row: { key: 'k-' + id, player, label: '1H Under 61.5 · Under 130.5', fair: 165, legs: [{ stat: 'h1total', line: 61.5, side: 'under' }] } }, extra || {});

// A device: its own localStorage, utils/fmt.js loaded on a page of the server.
async function device(browser, kalshiKey) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(base + '/utils/theme.css');
  await page.addScriptTag({ url: '/utils/fmt.js' });
  const d = {
    hdr: { 'X-Scan-Key': SCAN, 'X-Kalshi-Key': kalshiKey },
    list: () => page.evaluate(() => JSON.parse(localStorage.getItem('nbaScanMyBets') || '[]')),
    set: l => page.evaluate(l => localStorage.setItem('nbaScanMyBets', JSON.stringify(l)), l),
    pull: h => page.evaluate(h => pullNotes(h, true), h || d.hdr),
    gone: id => page.evaluate(id => noteGone(id), id),
    send: notes => page.evaluate(([h, n]) => fetch('/api/nba/bet-ledger', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: JSON.stringify({ notes: n }) }).then(r => r.ok), [d.hdr, notes]),
    del: id => page.evaluate(([h, id]) => fetch('/api/nba/bet-ledger', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: JSON.stringify({ del: id }) }).then(r => r.ok), [d.hdr, id]),
  };
  return d;
}

(async () => {
  let srv, browser;
  try {
    srv = boot();
    await up();
    const inv = await call('POST', '/api/kalshi/group/invite', OWNER, { name: 'amy' });
    const j = await call('POST', '/api/kalshi/group/join', null, { code: inv.j.code, name: 'amy', pass: 'amy-pass-1', keyId: 'KEY-AAAA-1111', pem: PEM });
    ok(j.j.member && j.j.member.id, 'a group member joins');
    browser = await chromium.launch();
    const phone = await device(browser, OWNER), pc = await device(browser, OWNER), amy = await device(browser, 'amy-pass-1');

    // the phone flags two slips; the PC one
    const p1 = note('phone00001', 'Robert Morris @ Duquesne'), p2 = note('phone00002', 'Duquesne -5.5'), c1 = note('pcnote0001', 'Duquesne Under');
    await phone.set([p1, p2]); await pc.set([c1]);
    ok(await phone.send([p1, p2]) && await pc.send([c1]), 'each device sends its flags, as the pages do');
    let r = await call('GET', '/api/nba/bet-ledger?notes=1', OWNER);
    ok(r.s === 200 && r.j.notes.length === 3 && r.j.notes.every(n => n.flag && n.stake === 0 && n.row && n.row.legs), 'the login\'s notes read back: three flags, $0, each with its row');
    ok(r.j.notes.find(n => n.id === 'phone00001').fair === 165, '... the fair value as the page keeps it (American)');
    ok(await pc.pull() === true, 'the PC pulls');
    let L = await pc.list();
    ok(L.length === 3 && ['phone00001', 'phone00002', 'pcnote0001'].every(id => L.some(b => b.id === id)), 'the PC holds the phone\'s two flags and its own');
    ok(await phone.pull() === true && (await phone.list()).some(b => b.id === 'pcnote0001'), 'the phone holds the PC\'s');
    ok(await phone.pull() === false, 'a second pull changes nothing');
    const pcOwn = (await pc.list()).find(b => b.id === 'pcnote0001');
    ok(pcOwn.row && pcOwn.row.fair === 165, 'a note already on the device stays as the device has it');

    // the phone takes p2 off: the PC drops it, and cannot send it back
    await phone.set((await phone.list()).filter(b => b.id !== 'phone00002')); await phone.gone('phone00002');
    ok(await phone.del('phone00002'), 'the phone takes one flag off');
    r = await call('GET', '/api/nba/bet-ledger?notes=1', OWNER);
    ok(!r.j.notes.some(n => n.id === 'phone00002') && r.j.gone.includes('phone00002'), 'the server has it as gone');
    ok(await pc.send(await pc.list()), 'the PC sends its old list (it still holds the flag)');
    r = await call('GET', '/api/nba/bet-ledger?notes=1', OWNER);
    ok(!r.j.notes.some(n => n.id === 'phone00002'), '... which does not bring it back');
    ok(await pc.pull() === true && !(await pc.list()).some(b => b.id === 'phone00002'), 'the PC drops it at its next pull');
    ok((await pc.list()).length === 2, '... and keeps the other two');

    // a pull that set out before the server heard of a take-off does not put it back on the device
    const p3 = note('phone00003', 'Marquette -31.5');
    await phone.set((await phone.list()).concat([p3])); await phone.send([p3]);
    await phone.set((await phone.list()).filter(b => b.id !== 'phone00003')); await phone.gone('phone00003');
    await phone.pull();
    ok(!(await phone.list()).some(b => b.id === 'phone00003'), 'a flag taken off on this device is not pulled back before its del lands');
    await phone.del('phone00003');

    // a Bet button note stays on its device (the server keeps that bet itself)
    await pc.set((await pc.list()).concat([note('pcbutton01', 'Kalshi buy', { flag: undefined, stake: 20, via: 'button', board: 'kalshinbaall' })]));
    await pc.pull();
    ok((await pc.list()).some(b => b.id === 'pcbutton01'), 'a Bet button note on the device is left alone');

    // a member's notes are theirs
    const a1 = note('amynote001', 'Amy Player');
    await amy.set([a1]); await amy.send([a1]);
    await amy.pull();
    ok((await amy.list()).length === 1 && (await amy.list())[0].id === 'amynote001', 'amy pulls only her own');
    await pc.pull();
    ok(!(await pc.list()).some(b => b.id === 'amynote001'), 'the owner\'s devices do not get amy\'s');

    // no Kalshi passcode: nothing asked, the list stays the device's
    ok(await pc.pull({ 'X-Scan-Key': SCAN }) === false, 'a device with the scanner passcode alone asks nothing');
    r = await call('GET', '/api/nba/bet-ledger?notes=1', null);
    ok(r.s !== 200, 'the server refuses the read without the Kalshi passcode (' + r.s + ')');
  } catch (e) { fails++; console.log('FAIL ' + (e && e.stack || e)); }
  finally {
    if (browser) await browser.close();
    if (srv) srv.kill();
    if (fails && srv) console.log('--- server log ---\n' + srv.out.split('\n').slice(-40).join('\n'));
  }
  console.log(fails ? fails + ' NOTES SYNC CHECK(S) FAILED' : 'ALL NOTES SYNC CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
