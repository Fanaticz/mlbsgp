// End to end: the Kalshi group (docs/kalshi_group_plan.md) on a real server.js, with a stand-in for every Python
// script (scripts/fixtures/kalshi_group_stub.py) and a temporary state directory. No network is needed and no key is
// real. Covers: no members = as before; invite, join (a key Kalshi refuses is not kept); the owner's list; a group
// Fetch split across the pooled keys; the shared board not emptied (a later pass adds and re-prices, a slip with no
// price comes off); Stop refused to someone who didn't start the pass; Bet on the caller's own key; owner-only routes
// refused to a member; a Polymarket Fetch refused without a Polymarket key; leaving; no key in any answer.
// Expected final line: "ALL KALSHI GROUP E2E CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const STUB = path.join(__dirname, 'fixtures', 'kalshi_group_stub.py');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kgroup-e2e-'));
const LOG = path.join(dir, 'stub.log'), MISS = path.join(dir, 'stub.miss'), BETS = path.join(dir, 'stub.bets');
const PORT = 20000 + Math.floor(Math.random() * 12000);
const SCAN = 'scan-pass-1', OWNER = 'owner-pass-1';
const PEM = '-----BEGIN RSA PRIVATE KEY-----\n' + crypto.randomBytes(300).toString('base64') + '\n-----END RSA PRIVATE KEY-----';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };

function boot(extra) {
  fs.chmodSync(STUB, 0o755);
  const env = Object.assign({}, process.env, { PORT: String(PORT), INJURY_REPORT: '0', NBA_DATA_DIR: dir, PYTHON: STUB, STUB_LOG: LOG, STUB_MISS: MISS, STUB_SECS: '2', STUB_BETS: BETS, STUB_POS_SECS: '1.5',
    NOVIG_SCAN_KEY: SCAN, KALSHI_TAB_KEY: OWNER, KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', KALSHI_OWNER_NAME: 'Max',
    POLYMARKET_KEY_ID: 'owner-poly', POLYMARKET_SECRET_KEY: 'owner-secret', DATABASE_URL: '' }, extra);
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.out = '';
  p.stdout.on('data', c => { p.out += c; }); p.stderr.on('data', c => { p.out += c; });
  return p;
}
async function up() { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/`); return; } catch (_) { await sleep(200); } } throw new Error('server did not start'); }
async function call(method, url, k, body) {
  const h = { 'X-Scan-Key': SCAN };
  if (k) h['X-Kalshi-Key'] = k;
  if (body) h['Content-Type'] = 'application/json';
  const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch (_) { j = { text: t }; }
  return { s: r.status, j, t };
}
const tab = (k, q) => call('GET', `/api/nba/novig-scan?league=kalshinbaall&min=-100${q || ''}`, k);
const runs = () => fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
async function until(f, ms) { const t = Date.now(); while (Date.now() - t < (ms || 15000)) { const v = await f(); if (v) return v; await sleep(250); } return null; }

(async () => {
  let srv;
  try {
    // ---- 1. no vault key, no members: as before ----
    srv = boot({ KALSHI_VAULT_KEY: '' });
    await up();
    let r = await tab(OWNER);
    ok(r.s === 200 && !('me' in r.j) && !('pass' in r.j) && !('run' in r.j), 'no members: the tab answer has no group fields');
    ok(r.j.tab && !('keys' in r.j.tab) && !('group' in r.j.tab), 'no members: the tab line is as before');
    r = await call('POST', '/api/kalshi/group/invite', OWNER, { name: 'kshock' });
    ok(r.s === 409 && /KALSHI_VAULT_KEY/.test(r.j.error), 'no vault key: no invite');
    r = await tab(OWNER, '&now=1');
    await until(async () => !(await tab(OWNER)).j.scanning);
    const solo = runs().filter(x => x.args.includes('--json'));
    ok(solo.length === 1 && !solo[0].args.includes('--shard') && solo[0].account === '' && solo[0].kid === 'OWNERKEY-1234', 'no members: one pass, on the owner\'s key, unsplit');
    srv.kill(); await sleep(500); fs.writeFileSync(LOG, '');

    // ---- 2. the group on ----
    srv = boot({ KALSHI_VAULT_KEY: 'v'.repeat(40), PIKKIT_ROUTE_MS: '1000' });
    await up();
    r = await tab(OWNER);
    ok(r.j.tab && r.j.tab.group === true && !('me' in r.j), 'vault key, no member yet: the Group link shows, nothing else changes');
    r = await call('GET', '/api/kalshi/group/me', OWNER);
    ok(r.s === 200 && r.j.me.owner && r.j.me.name === 'Max' && r.j.enabled, 'the owner is the owner');
    ok(r.j.me.unit === 250, `the owner's unit is $250 (Max, 12-18: "back to $250"): $${r.j.me.unit}`);
    r = await call('POST', '/api/kalshi/group/invite', null, { name: 'kshock' });
    ok(r.s === 423, 'an invite needs the Kalshi passcode');
    r = await call('POST', '/api/kalshi/group/invite', OWNER, { name: 'kshock' });
    ok(r.s === 200 && r.j.code && /invite=/.test(r.j.link), 'the owner makes an invite');
    const code1 = r.j.code;
    r = await call('GET', '/api/kalshi/group/invite?code=' + code1);
    ok(r.s === 200 && r.j.name === 'kshock', 'the join page reads who the invite is for');
    r = await call('POST', '/api/kalshi/group/join', null, { code: code1, name: 'kshock', pass: 'kshock-pass', keyId: 'BADKEY-0001', pem: PEM });
    ok(r.s === 400 && /Kalshi did not accept/.test(r.j.error), 'a key Kalshi refuses: not joined');
    r = await call('POST', '/api/kalshi/group/join', null, { code: code1, name: 'kshock', pass: 'kshock-pass', keyId: 'KEY-AAAA-1111', pem: PEM, polyKeyId: 'BADPOLY-1', polySecret: 'c2VjcmV0c2VjcmV0c2VjcmV0' });
    ok(r.s === 400 && /Polymarket did not accept/.test(r.j.error), 'a Polymarket key Polymarket refuses: not joined');
    r = await call('POST', '/api/kalshi/group/join', null, { code: code1, name: 'kshock', pass: 'kshock-pass', keyId: 'KEY-AAAA-1111', pem: PEM });
    ok(r.s === 200 && r.j.member && r.j.tier === 'basic', 'kshock joined');
    const kid = r.j.member.id;
    r = await call('POST', '/api/kalshi/group/join', null, { code: code1, name: 'again', pass: 'again-pass-1', keyId: 'KEY-ZZZZ-9999', pem: PEM });
    ok(r.s === 404, 'an invite works once');
    const code2 = (await call('POST', '/api/kalshi/group/invite', OWNER, { name: 'sam' })).j.code;
    r = await call('POST', '/api/kalshi/group/join', null, { code: code2, name: 'sam', pass: 'sam-pass-12', keyId: 'KEY-CCCC-3333', pem: PEM, polyKeyId: 'poly-sam-1', polySecret: 'c2VjcmV0c2VjcmV0c2VjcmV0' });
    ok(r.s === 200, 'sam joined with a Polymarket key');
    const sid = r.j.member.id;

    r = await call('GET', '/api/kalshi/group/me', 'kshock-pass');
    ok(r.s === 200 && r.j.me.id === kid && !r.j.me.owner && r.j.me.keyOk && !r.j.me.polyOk && r.j.me.pool, 'kshock signs in as kshock');
    ok(r.j.me.unit === 250, `a member's unit is $250: $${r.j.me.unit}`);
    r = await call('GET', '/api/kalshi/group/members', 'kshock-pass');
    ok(r.s === 403, 'the members list is the owner\'s');
    r = await call('GET', '/api/kalshi/group/members', OWNER);
    ok(r.s === 200 && r.j.members.length === 2 && r.j.members.every(m => m.keyOk), 'the owner sees both members');
    ok(!/KEY-AAAA-1111|PRIVATE KEY|poly-sam-1|kshock-pass|salt/.test(r.t), 'the list carries no key or passcode');
    r = await call('GET', '/api/nba/db', 'kshock-pass');
    ok(r.s === 403, 'an owner-only route (the bet database) is refused to a member');
    // the Synth tab is the owner's (Max, 12-7: "Keep this tab owner only")
    r = await call('GET', '/api/nba/synth?sport=nfl', 'kshock-pass');
    ok(r.s === 403 && /owner/.test(r.j.error), 'the Synth tab is refused to a member');
    r = await call('POST', '/api/nba/synth-fetch', 'kshock-pass', { sport: 'nfl', keys: ['x'] });
    ok(r.s === 403, 'a Synth Fetch is refused to a member');
    r = await call('GET', '/api/nba/synth?sport=nfl', OWNER);
    ok(r.s === 200 && Array.isArray(r.j.rows), 'the owner opens the Synth tab');

    // ---- 3. a group Fetch: split across the three pooled keys ----
    // (the owner's key is out of the scans unless turned on, Max 12-6: "Keep owner (me) off scans"; on here, for three keys)
    r = await call('POST', '/api/kalshi/group/owner-pool', OWNER, { pool: true });
    ok(r.s === 200 && r.j.pool === true, 'the owner puts their key in the scans');
    fs.writeFileSync(LOG, '');
    r = await tab('kshock-pass', '&now=1');
    ok(r.s === 200, 'kshock presses Fetch');
    await sleep(700);
    r = await tab('sam-pass-12');
    ok(r.j.scanning && r.j.run && r.j.run.canStop === false && r.j.run.byName === 'kshock', 'sam sees kshock\'s pass, and can\'t stop it');
    r = await tab('sam-pass-12', '&stop=1');
    ok(r.j.stopRefused && (await tab(OWNER)).j.scanning, 'sam\'s Stop is refused: the pass runs on');
    r = await tab('kshock-pass');
    ok(r.j.run && r.j.run.canStop === true && r.j.pass && r.j.pass.by === kid, 'kshock can stop the pass kshock started');
    await until(async () => !(await tab(OWNER)).j.scanning);
    const parts = runs().filter(x => x.args.includes('--json'));
    ok(parts.length === 3, 'three processes, one a pooled key: ' + parts.length);
    ok(new Set(parts.map(x => x.account)).size === 3 && parts.some(x => x.account === '') && parts.some(x => x.account === kid) && parts.some(x => x.account === sid), 'each on its own account');
    ok(parts.some(x => x.kid === 'KEY-AAAA-1111' && x.account === kid) && parts.some(x => x.kid === 'OWNERKEY-1234' && x.account === ''), 'each with its own Kalshi key');
    ok(parts.every(x => x.args.includes('--shard')) && new Set(parts.map(x => x.args[x.args.indexOf('--shard') + 1])).size === 3 &&
       new Set(parts.map(x => x.args[x.args.indexOf('--shard-id') + 1])).size === 1, 'shards 1/3, 2/3, 3/3 of one pass');
    const kshockPart = parts.find(x => x.account === kid);
    ok(kshockPart && kshockPart.poly == null, 'kshock\'s part gets no Polymarket key (not the owner\'s)');
    r = await tab('kshock-pass');
    const keys1 = new Set(r.j.rows.map(x => x.key));   // (one NBA board since 12-4: its rows name their build, not a board)
    ok(r.j.rows.length === 18 && r.j.rows.every(x => x.via), 'the board holds every part\'s rows (18), each with whose key priced it');
    ok(r.j.rows.every(x => x.build) && r.j.builds && r.j.builds.pts3 && r.j.builds.pts3[0] === 6, 'the one NBA board: each row names its build, and what each build got on the scan adds up its parts (Points + 3s: 6)');
    ok(r.j.tab.keys === 3 && r.j.tab.mine && Array.isArray(r.j.tab.split), 'the tab line: 3 keys, yours, the next split');

    // ---- 3b. the Scanner tab and Compare's Fetch, with a group ----
    const scanner = k => call('GET', '/api/nba/scanner', k);
    const idle = async () => until(async () => (await scanner(OWNER)).j.books.every(b => !b.running), 30000);
    await idle();
    r = await tab('kshock-pass', '&now=1');
    await sleep(500);
    let sv = await scanner('sam-pass-12'), kb = sv.j.books.find(b => b.book === 'kalshi');
    ok(sv.j.me && !sv.j.me.owner && kb.running && kb.running.byName === 'kshock' && kb.running.canStop === false, 'Scanner tab: sam sees kshock\'s Kalshi pass, with no Stop');
    ok(kb.keys === 3 && kb.cap === 15000, 'Scanner tab: Kalshi\'s week is the pool\'s (3 keys, 15,000)');
    kb = (await scanner('kshock-pass')).j.books.find(b => b.book === 'kalshi');
    ok(kb.running && kb.running.canStop === true, 'Scanner tab: kshock may stop kshock\'s pass');
    r = await call('POST', '/api/nba/scanner', 'sam-pass-12', { book: 'kalshi', stop: true });
    ok(r.s === 403 && /kshock/.test(r.j.error), 'Scanner tab: sam\'s Stop is refused');
    r = await call('POST', '/api/nba/scanner', 'sam-pass-12', { book: 'novig', on: true, sports: ['nba'] });
    ok(r.s === 403, 'Scanner tab: a member can\'t switch Auto-scan');
    r = await call('GET', '/api/nba/best?sport=nfl&now=1', 'sam-pass-12');   // (another sport: Compare's Fetch would put a pass aside)
    ok(r.s === 200 && r.j.held && r.j.held.kalshi === 'kshock' && !r.j.started.includes('kalshi'), 'Compare\'s NFL Fetch by sam leaves kshock\'s Kalshi NBA pass alone (held)');
    ok(r.j.started.includes('polymarket') && r.j.started.includes('novig'), 'and runs on the books that were free: ' + r.j.started.join(', '));
    kb = (await scanner('sam-pass-12')).j.books.find(b => b.book === 'kalshi');
    ok(kb.running && kb.running.byName === 'kshock' && !kb.running.prio, 'kshock\'s pass runs on');
    const pb = (await scanner('kshock-pass')).j.books.find(b => b.book === 'polymarket');
    ok(pb.running && pb.running.byName === 'sam' && pb.running.prio === 'nfl' && pb.running.canStop === false, 'Polymarket runs sam\'s Compare NFL Fetch, kshock can\'t stop it');
    r = await call('POST', '/api/nba/scanner', OWNER, { book: 'polymarket', stop: true });
    ok(r.s === 200, 'the owner can stop anyone\'s pass');
    await idle();
    // Auto-scan's pass is put aside by a member's Compare Fetch, and comes back after
    r = await call('POST', '/api/nba/scanner', OWNER, { book: 'kalshi', on: true, sports: ['cbb'] });
    ok(r.s === 200, 'the owner switches Kalshi\'s Auto-scan on (CBB)');
    kb = (await until(async () => { const x = (await scanner(OWNER)).j.books.find(b => b.book === 'kalshi'); return x.running ? x : null; }, 20000));
    ok(kb && kb.running.auto && kb.running.league === 'kalshicbb', 'Auto-scan runs Kalshi CBB');
    r = await call('GET', '/api/nba/best?sport=nfl&now=1', 'kshock-pass');
    ok(r.j.started.includes('kalshi') && !(r.j.held || {}).kalshi, 'kshock\'s Compare NFL Fetch puts Auto-scan\'s pass aside');
    kb = (await scanner(OWNER)).j.books.find(b => b.book === 'kalshi');
    ok(kb.running && kb.running.prio === 'nfl' && kb.running.byName === 'kshock' && kb.resume.some(e => e.league === 'kalshicbb' && e.auto), 'Kalshi runs kshock\'s NFL, then back to CBB (Auto-scan)');
    kb = await until(async () => { const x = (await scanner(OWNER)).j.books.find(b => b.book === 'kalshi'); return x.running && x.running.league === 'kalshicbb' ? x : null; }, 20000);
    ok(kb && kb.running.resumed && kb.running.auto, 'and Auto-scan\'s CBB comes back after');
    await call('POST', '/api/nba/scanner', OWNER, { book: 'kalshi', on: false });
    await idle();

    // ---- 3c. Compare's CBB and NHL (12-4): only the books that have the sport; a one-board Kalshi tab split across the keys ----
    fs.writeFileSync(LOG, '');
    r = await call('GET', '/api/nba/best?sport=cbb&now=1', OWNER);
    // ProphetX CBB since 12-5 (Max: "Add px for cbb. Same scans"): all four books.
    ok(r.s === 200 && r.j.sport === 'cbb' && JSON.stringify(r.j.books) === '["novig","kalshi","polymarket","prophetx"]' && r.j.status.length === 4, 'Compare CBB: Novig, Kalshi, Polymarket and ProphetX');
    ok(['novig', 'kalshi', 'polymarket', 'prophetx'].every(b => r.j.started.includes(b)), 'Compare CBB Fetch starts the four: ' + r.j.started.join(', '));
    await idle();
    ok(runs().some(x => x.script === 'scan_prophetx.py' && x.args[x.args.indexOf('--league') + 1] === 'cbb'), 'ProphetX CBB runs scan_prophetx.py --league cbb');
    const cbbParts = runs().filter(x => x.args.includes('--json') && x.args[x.args.indexOf('--league') + 1] === 'cbb' && x.script === 'scan_kalshi.py');
    ok(cbbParts.length === 3 && new Set(cbbParts.map(x => x.account)).size === 3 && cbbParts.every(x => x.args.includes('--shard')), 'Kalshi CBB (one board) split across the three pooled keys: ' + cbbParts.length);
    r = await call('GET', '/api/nba/best?sport=cbb', OWNER);
    const cbbRows = r.j.rows.filter(x => x.board === 'kalshicbb');
    ok(cbbRows.length === 6 && cbbRows.every(x => x.books.kalshi && x.books.kalshi.x > 1), 'every part\'s Kalshi CBB rows reach Compare (6), filed under kalshicbb');
    ok(r.j.status.find(s => s.book === 'kalshi').finished > 0 && !r.j.status.find(s => s.book === 'kalshi').error, 'Kalshi CBB\'s pass is done, with no error');
    r = await call('GET', '/api/nba/novig-scan?league=kalshicbb', OWNER);
    ok(r.s === 200 && r.j.rows.length === 6 && r.j.seconds >= 1, 'the Kalshi CBB tab holds the six');
    r = await call('GET', '/api/nba/best?sport=nhl', OWNER);
    ok(r.s === 200 && r.j.sport === 'nhl' && JSON.stringify(r.j.books) === '["novig","kalshi","prophetx"]' && r.j.status.length === 3, 'Compare NHL: Novig, Kalshi and ProphetX');
    sv = await scanner(OWNER);
    ok(sv.j.books.find(b => b.book === 'prophetx').all.includes('nhl') && sv.j.books.find(b => b.book === 'prophetx').sports.find(x => x.sport === 'nhl').tab === 'pxnhl', 'Scanner tab: NHL is an Auto-scan sport on ProphetX (ProphetX NHL)');
    fs.writeFileSync(LOG, '');
    r = await call('GET', '/api/nba/novig-scan?league=pxnhl&now=1', OWNER);
    await until(async () => !(await call('GET', '/api/nba/novig-scan?league=pxnhl', OWNER)).j.scanning);
    const pxRun = runs().find(x => x.script === 'scan_prophetx.py' && x.args.includes('--json'));
    ok(pxRun && pxRun.args[pxRun.args.indexOf('--league') + 1] === 'nhl', 'ProphetX NHL\'s Fetch runs scan_prophetx.py --league nhl');
    r = await call('GET', '/api/nba/best?sport=nhl', OWNER);
    ok(r.j.rows.some(x => x.board === 'pxnhl' && x.books.prophetx && x.books.prophetx.x > 1), 'its rows reach Compare NHL under ProphetX');
    // NHL in Auto-scan (12-4; before the tab's own Fetch below: a board just priced rests ten minutes): a sport Novig and Kalshi offer; Kalshi NHL's Auto-scan pass is split across the keys
    sv = await scanner(OWNER);
    ok(sv.j.books.find(b => b.book === 'novig').all.includes('nhl') && sv.j.books.find(b => b.book === 'kalshi').all.includes('nhl') &&
       !sv.j.books.find(b => b.book === 'polymarket').all.includes('nhl'), 'Scanner tab: NHL is an Auto-scan sport on Novig and Kalshi');
    fs.writeFileSync(LOG, '');
    r = await call('POST', '/api/nba/scanner', OWNER, { book: 'kalshi', on: true, sports: ['nhl'] });
    ok(r.s === 200, 'the owner switches Kalshi\'s Auto-scan on (NHL)');
    kb = await until(async () => { const x = (await scanner(OWNER)).j.books.find(b => b.book === 'kalshi'); return x.running && x.running.league === 'kalshinhl' ? x : null; }, 20000);
    ok(kb && kb.running.auto, 'Auto-scan runs Kalshi NHL');
    await until(async () => runs().filter(x => x.args.includes('--json')).length >= 3, 10000);
    const autoNhl = runs().filter(x => x.args.includes('--json'));
    ok(autoNhl.length === 3 && autoNhl.every(x => x.args.includes('--shard')), 'split across the three keys: ' + autoNhl.length);
    await call('POST', '/api/nba/scanner', OWNER, { book: 'kalshi', on: false });
    await idle();
    // Polymarket's Auto-scan pass keeps the week's last new combos for Fetch PM (Max, 12-6): it is given NV_POLY_ROOM; a Fetch's is not
    ok(runs().length === 0 || !runs().some(x => x.script === 'scan_polymarket.py' && x.room), 'no Polymarket pass so far was given a room');
    fs.writeFileSync(LOG, '');
    r = await call('POST', '/api/nba/scanner', OWNER, { book: 'polymarket', on: true, sports: ['cfb'] });   // (CBB was priced above: it rests ten minutes)
    ok(r.s === 200, 'the owner switches Polymarket\'s Auto-scan on (CFB)');
    await until(async () => runs().some(x => x.script === 'scan_polymarket.py' && x.args.includes('--json')), 20000);
    const autoPm = runs().filter(x => x.script === 'scan_polymarket.py' && x.args.includes('--json'));
    ok(autoPm.length && autoPm.every(x => x.pass === '1'), 'and it is a scan (NV_POLY_PASS): new combos pause there once the week\'s are used');
    ok(autoPm.length && autoPm.every(x => x.room === '200'), 'Auto-scan\'s Polymarket pass keeps 200 back (NV_POLY_ROOM): ' + autoPm.map(x => x.room).join(','));
    sv = await scanner(OWNER);
    const pmb = sv.j.books.find(b => b.book === 'polymarket');
    ok(pmb.cap === 3000 * (pmb.keys || 1), 'Polymarket\'s weekly cap is 3,000 a key: ' + pmb.cap + ' for ' + (pmb.keys || 1));
    ok(pmb.paused == null, 'no pause on new combos shown with none written');
    await call('POST', '/api/nba/scanner', OWNER, { book: 'polymarket', on: false });
    await idle();
    fs.writeFileSync(LOG, '');
    r = await call('GET', '/api/nba/novig-scan?league=kalshicfb&now=1', 'sam-pass-12');   // (another one-board tab: Kalshi NHL has just been priced)
    await until(async () => !(await call('GET', '/api/nba/novig-scan?league=kalshicfb', OWNER)).j.scanning);
    const nhlParts = runs().filter(x => x.args.includes('--json'));
    ok(nhlParts.length === 3 && nhlParts.every(x => x.args.includes('--shard')), 'a one-board tab\'s own Fetch (Kalshi CFB) is split across the keys too: ' + nhlParts.length);
    r = await call('GET', '/api/nba/novig-scan?league=kalshicfb', 'sam-pass-12');
    ok(r.j.rows.length === 6 && r.j.pass && r.j.pass.byName === 'sam', 'Kalshi CFB holds every part\'s rows, sam\'s Fetch');
    await idle();

    // ---- 4. the shared board isn't emptied: a later pass adds and re-prices; a slip with no price, or not priced by a finished pass, comes off ----
    fs.writeFileSync(LOG, '');
    fs.writeFileSync(MISS, 'kalshinba3-owner-1');
    r = await call('POST', `/api/kalshi/group/me`, 'kshock-pass', { pool: false });   // a smaller pool: the second pass has 2 parts
    ok(r.s === 200, 'kshock takes the key out of the pool');
    r = await tab('sam-pass-12', '&now=1');
    await sleep(600);
    r = await tab('kshock-pass');
    ok(r.j.scanning && r.j.rows.length >= 17, 'while sam\'s pass runs, kshock\'s list still holds the rows: ' + r.j.rows.length);
    await until(async () => !(await tab(OWNER)).j.scanning);
    const parts2 = runs().filter(x => x.args.includes('--json'));
    ok(parts2.length === 2 && !parts2.some(x => x.account === kid), 'out of the pool: kshock\'s key is not used');
    r = await tab('kshock-pass');
    const keys2 = new Set(r.j.rows.map(x => x.key));
    ok(!keys2.has('kalshinba3-owner-1'), 'the slip the pass got no price for came off');
    // (Max, 12-4: "they should go away after one scan if no odds"): a pass that runs to its end takes off what it didn't
    // price. kshock's key was out of this pass, so it priced none of kshock's slips: they come off; the rest stay.
    const kshockKeys = [...keys1].filter(k => k.includes(`-${kid}-`));
    ok(kshockKeys.length > 0 && kshockKeys.every(k => !keys2.has(k)), 'the slips the finished pass didn\'t price (kshock\'s) came off: ' + kshockKeys.length);
    ok([...keys1].filter(k => k !== 'kalshinba3-owner-1' && !k.includes(`-${kid}-`)).every(k => keys2.has(k)), 'every slip it priced again is still there');
    fs.unlinkSync(MISS);
    // the week so far: the owner's key and kshock's used, sam's the freshest (for the price-only asks below)
    const t0 = Math.floor(Date.now() / 1000), used = n => Object.fromEntries(Array.from({ length: n }, (_, i) => ['T' + n + '-' + i, t0]));
    fs.writeFileSync(path.join(dir, 'kalshi_created.json'), JSON.stringify(used(100)));
    fs.writeFileSync(path.join(dir, `kalshi_created.${kid}.json`), JSON.stringify(used(50)));
    fs.writeFileSync(path.join(dir, 'polymarket_created.json'), JSON.stringify(used(100)));
    await call('POST', `/api/kalshi/group/me`, 'kshock-pass', { pool: true });

    // ---- 4b. Fetch all 4 books: a price-only ask, on the pool's freshest keys, not the caller's ----
    fs.writeFileSync(LOG, '');
    const prow = r.j.rows.find(x => x.build === 'pairs');
    r = await call('POST', '/api/nba/books-fetch', 'kshock-pass', { league: 'kalshinbaall', wide: false, key: prow.key });
    const asked = runs();
    const rq = asked.find(x => x.args.includes('--requote')), bk = asked.find(x => x.script === 'scan_books.py');
    // (Max, 12-12: "A rescan should use whatever key was used last time"): the row's own ↻ on the key that priced it
    // (row.via) while that key is in the pool; the other books still on the key with the most left (sam's)
    ok(rq && prow.via && rq.account === (prow.via === 'owner' ? '' : prow.via) && rq.kid !== 'KEY-CCCC-3333', 'kshock\'s Fetch all 4 books: the row asked again on the key that priced it (' + prow.via + '): ' + (rq && rq.account));
    ok(bk && bk.kid === 'KEY-CCCC-3333' && bk.poly === 'poly-sam-1', 'and the other books asked with sam\'s Kalshi and Polymarket keys (kshock has no Polymarket key)');
    // Compare's Fetch PM answers within PIKKIT_ROUTE_MS (1 s here, 25 s on the server) and goes on (Max, 12-5: "No
    // connection?", the phone giving up on a fetch of minutes); the board's read says when it ended (late)
    fs.writeFileSync(LOG + '.slow', '');
    const lateId = 'pm|kalshinbaall|' + prow.key;
    r = await call('POST', '/api/nba/books-fetch', 'kshock-pass', { league: 'kalshinbaall', wide: false, key: prow.key, soon: true });
    ok(r.s === 202 && r.j.pending === true, 'a slow Fetch PM asked with soon is answered pending (' + r.s + ')');
    r = await call('GET', '/api/nba/best?sport=nba', OWNER);
    ok(r.j.late && r.j.late[lateId] && r.j.late[lateId].busy === true, 'and the board\'s read says it is still going');
    const ended = await until(async () => { const b = await call('GET', '/api/nba/best?sport=nba', OWNER); return b.j.late && b.j.late[lateId] && !b.j.late[lateId].busy ? b.j.late[lateId] : null; }, 10000);
    ok(ended && ended.why == null, 'then that it ended, with no error');
    fs.unlinkSync(LOG + '.slow');
    r = await call('POST', '/api/nba/books-fetch', 'kshock-pass', { league: 'kalshinbaall', wide: false, key: prow.key });
    ok(r.s === 200 && !r.j.pending, 'without soon (the scanner tabs) Fetch PM answers when done, as before');

    // ---- 5. Bet: the caller's own key ----
    fs.writeFileSync(LOG, '');
    r = await tab('kshock-pass');
    const row = r.j.rows.find(x => x.build === 'pts3');
    r = await call('POST', '/api/nba/kalshi-bet', 'kshock-pass', { league: 'kalshinbaall', wide: false, key: row.key, stake: 5, x: 3.6 });
    ok(r.s === 409 && /stub: not bet/.test(r.j.error), 'kshock\'s Bet reached the script');
    const bet = runs().find(x => x.args.includes('--bet'));
    ok(bet && bet.account === kid && bet.kid === 'KEY-AAAA-1111', 'and ran on kshock\'s key');

    // ---- 5b. a read of the positions under way when a bet goes in is not the answer after it ----
    // (Max, 12-4, Compare: "This takes a while to sync". The page's read 2.5 s after a bet joined a read begun before
    // it, got the list from before the bet, and kept it a minute.)
    const pos = () => call('GET', '/api/nba/kalshi-positions', 'kshock-pass');
    const kbet = () => call('POST', '/api/nba/kalshi-bet', 'kshock-pass', { league: 'kalshinbaall', wide: false, key: row.key, stake: 5, x: 3.6 });
    await kbet();   // (each bet, refused or not, makes the last read stale; the stub counts it as a combo held)
    const before = pos();   // a read under way (the stub's takes 1.5 s)
    await sleep(400);
    await kbet();
    const after = await pos(), n0 = (await before).j.positions.length;
    ok(after.j.positions.length === n0 + 1 && after.j.at > 0, `the read asked for after a bet is made after it (${n0} before, ${after.j.positions.length} after)`);

    // ---- 6. Polymarket: needs your own key ----
    r = await call('GET', '/api/nba/novig-scan?league=kalshipolynbaall&min=-100&now=1', 'kshock-pass');
    ok(r.j.ownerOnly && !r.j.scanning, 'kshock (no Polymarket key) can\'t start a Polymarket pass');
    r = await call('POST', '/api/kalshi/group/me', 'kshock-pass', { polyKeyId: 'poly-k-22', polySecret: 'c2VjcmV0c2VjcmV0c2VjcmV0' });
    ok(r.s === 200 && (await call('GET', '/api/kalshi/group/me', 'kshock-pass')).j.me.polyOk, 'kshock adds a Polymarket key (checked first)');

    // ---- 7. leaving, removing ----
    r = await call('POST', '/api/kalshi/group/me', 'kshock-pass', { pass: 'sam-pass-12' });
    ok(r.s === 400, 'another member\'s passcode can\'t be taken');
    r = await call('DELETE', '/api/kalshi/group/me', 'kshock-pass');
    ok(r.s === 200 && (await call('GET', '/api/kalshi/group/me', 'kshock-pass')).s === 423, 'kshock leaves: the passcode no longer opens anything');
    r = await call('DELETE', '/api/kalshi/group/members/' + sid, 'sam-pass-12');
    ok(r.s === 403, 'a member can\'t remove a member');
    r = await call('DELETE', '/api/kalshi/group/members/' + sid, OWNER);
    ok(r.s === 200 && (await call('GET', '/api/kalshi/group/members', OWNER)).j.members.length === 0, 'the owner removes sam');
    const file = fs.readFileSync(path.join(dir, 'kalshi_members.json'), 'utf8');
    ok(!/KEY-AAAA-1111|KEY-CCCC-3333|poly-/.test(file), 'kalshi_members.json holds no key in the clear');
    ok(!/KEY-AAAA-1111|KEY-CCCC-3333|PRIVATE KEY|c2VjcmV0/.test(srv.out), 'the server log shows no key');
  } catch (e) {
    fails++; console.log('FAIL ' + (e.stack || e));
  } finally {
    if (srv) srv.kill();
    if (fails && srv) console.log('--- server log (tail) ---\n' + srv.out.split('\n').slice(-30).join('\n'));
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
  console.log(fails ? `${fails} KALSHI GROUP E2E CHECK(S) FAILED` : 'ALL KALSHI GROUP E2E CHECKS PASS');
  process.exit(fails ? 1 : 0);
})();
