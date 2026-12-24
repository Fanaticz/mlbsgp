// Unit checks of the Kalshi group's accounts (kalshiAccounts.js; docs/kalshi_group_plan.md): the vault round trip,
// passcodes, invites, the pool pick and split, each account's env, and the per-account counts.
// No server, no network. Expected final line: "ALL KALSHI GROUP CHECKS PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const KA = require('../kalshiAccounts');

let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kgroup-'));
let now = 1_800_000_000_000;
const PEM = '-----BEGIN RSA PRIVATE KEY-----\n' + crypto.randomBytes(300).toString('base64') + '\n-----END RSA PRIVATE KEY-----';
const opts = { dir, vaultKey: 'v'.repeat(40), ownerPass: 'owner-pass-1', scanPass: 'scan-pass-1', ownerName: 'Max', ownerKeyId: 'OWNERKEY-1234', ownerPolyKeyed: true, now: () => now };

// ---- off without a vault key ----
const off = KA.create(Object.assign({}, opts, { dir: fs.mkdtempSync(path.join(os.tmpdir(), 'kgroup-off-')), vaultKey: '' }));
ok(!off.enabled, 'no KALSHI_VAULT_KEY: the group is off');
ok(off.invite('x').error, 'no KALSHI_VAULT_KEY: no invite');
ok(off.count() === 0 && off.identify('anything') === null, 'no KALSHI_VAULT_KEY: nobody identified');
ok(off.pick({}, 5000, true, 0).owner, 'no members: the pass runs on the owner');

// ---- invites and joins ----
const g = KA.create(opts);
ok(g.enabled, 'vault key set: on');
const inv = g.invite('kshock');
ok(inv.code && inv.name === 'kshock', 'invite made');
ok(g.inviteName(inv.code) === 'kshock', 'invite read back');
ok(g.inviteName('nope') === null, 'a wrong code is no invite');
ok(g.join(inv.code, { pass: 'short', keyId: 'KEY-AAAA-1111', pem: PEM }).error, 'a short passcode is refused');
ok(g.join(inv.code, { pass: 'owner-pass-1', keyId: 'KEY-AAAA-1111', pem: PEM }).error, 'the owner passcode is refused');
ok(g.join(inv.code, { pass: 'scan-pass-1', keyId: 'KEY-AAAA-1111', pem: PEM }).error, 'the scanner passcode is refused');
ok(g.join(inv.code, { pass: 'kshock-pass', keyId: 'OWNERKEY-1234', pem: PEM }).error, 'the owner\'s key ID is refused');
ok(g.join(inv.code, { pass: 'kshock-pass', keyId: 'KEY-AAAA-1111', pem: 'not a key' }).error, 'a pasted key that is no key is refused');
const j1 = g.join(inv.code, { pass: 'kshock-pass', keyId: 'KEY-AAAA-1111', pem: PEM, tier: 'basic' });
ok(j1.member && j1.member.name === 'kshock' && !j1.member.owner, 'kshock joined');
ok(g.join(inv.code, { pass: 'other-pass-9', keyId: 'KEY-BBBB-2222', pem: PEM }).error, 'an invite is used once');
const kid = j1.member.id;
ok(KA.create(opts).ID_RE.test(kid), 'member id is the id shape');

// expiry
const inv2 = g.invite('sam');
now += 49 * 3600 * 1000;
ok(g.inviteName(inv2.code) === null, 'an invite is out of date after 48 hours');
const inv3 = g.invite('sam');
ok(g.join(inv3.code, { pass: 'sam-pass-12', keyId: 'KEY-AAAA-1111', pem: PEM }).error, 'a key already in the group is refused');
const j2 = g.join(inv3.code, { pass: 'sam-pass-12', keyId: 'KEY-CCCC-3333', pem: PEM, polyKeyId: 'poly-sam-1', polySecret: 'c2VjcmV0c2VjcmV0c2VjcmV0' });
ok(j2.member, 'sam joined with a Polymarket key');
const sid = j2.member.id;

// ---- the file: no key in the clear ----
const raw = fs.readFileSync(path.join(dir, 'kalshi_members.json'), 'utf8');
ok(!raw.includes('KEY-AAAA-1111') && !raw.includes(PEM.slice(40, 80)) && !raw.includes('kshock-pass') && !raw.includes('poly-sam-1'), 'kalshi_members.json holds no key, secret or passcode in the clear');
ok((fs.statSync(path.join(dir, 'kalshi_members.json')).mode & 0o077) === 0, 'kalshi_members.json is readable by its owner only');

// ---- identify, and a fresh process reads the same file ----
ok(g.identify('kshock-pass').id === kid, 'kshock\'s passcode is kshock');
ok(g.identify('kshock-pass').id === kid, 'and again (cached)');
ok(g.identify('wrong-pass-0') === null, 'a wrong passcode is nobody');
const g2 = KA.create(opts);
ok(g2.count() === 2 && g2.identify('sam-pass-12').id === sid, 'a restart reads the members back');
const bad = KA.create(Object.assign({}, opts, { vaultKey: 'w'.repeat(40) }));
ok(bad.env({ id: kid }) === null, 'another vault key can\'t open the keys');
ok(bad.list().every(m => !m.keyOk), 'and the list says the keys can\'t be read');

// ---- env: each account's own keys ----
const base = { KALSHI_KEY_ID: 'OWNERKEY-1234', KALSHI_PRIVATE_KEY: 'owner pem', POLYMARKET_KEY_ID: 'owner-poly', POLYMARKET_SECRET_KEY: 'owner-secret', PATH: '/bin' };
const eo = g.env(g.owner, base);
ok(eo.KALSHI_KEY_ID === 'OWNERKEY-1234' && eo.KALSHI_ACCOUNT === '' && eo.POLYMARKET_KEY_ID === 'owner-poly', 'the owner\'s env is the server\'s own');
const ek = g.env({ id: kid }, base);
ok(ek.KALSHI_KEY_ID === 'KEY-AAAA-1111' && ek.KALSHI_PRIVATE_KEY === PEM && ek.KALSHI_ACCOUNT === kid && ek.PATH === '/bin', 'kshock\'s env carries kshock\'s key');
ok(!('POLYMARKET_KEY_ID' in ek) && !('POLYMARKET_SECRET_KEY' in ek), 'kshock has no Polymarket key: the owner\'s is not passed on');
const es = g.env({ id: sid }, base);
ok(es.POLYMARKET_KEY_ID === 'poly-sam-1', 'sam\'s env carries sam\'s Polymarket key');
ok(g.hasPoly({ id: sid }) && !g.hasPoly({ id: kid }) && g.hasPoly(g.owner), 'hasPoly');

// ---- the pool: pick, split ----
const counts = { owner: 4900, [kid]: 1200, [sid]: 300 };
ok(g.pick(counts, 5000, true, 0).id === sid, 'the pick is the key with the most left');
ok(g.pick({ owner: 4950, [kid]: 4900, [sid]: 4800 }, 5000, true, 300) === null, 'Auto-scan\'s room: none has 300 left');
ok(g.pickAll(counts, 5000, true, 1).map(a => a.id).join() === [sid, kid, 'owner'].join(), 'the split: most left first');
ok(g.pickAll(counts, 5000, true, 1, 'polymarket').map(a => a.id).join() === [sid, 'owner'].join(), 'Polymarket\'s split: the keys with a Polymarket key');
ok(g.pickAll(counts, 5000, false, 1).every(a => a.id !== 'owner'), 'no owner key on the server: not in the pool');
g.update(kid, { pool: false });
ok(g.pickAll(counts, 5000, true, 1).every(a => a.id !== kid), 'out of the pool: not picked');
g.update(kid, { pool: true });

// ---- updates ----
ok(g.update(kid, { pass: 'sam-pass-12' }).error, 'another member\'s passcode can\'t be taken');
ok(!g.update(kid, { pass: 'kshock-new-1' }).error && g.identify('kshock-new-1').id === kid && g.identify('kshock-pass') === null, 'a new passcode works, the old one doesn\'t');
ok(!g.update(kid, { keyId: 'KEY-AAAA-1111', pem: PEM }).error, 'the same key again is fine');
ok(!g.update(kid, { polyKeyId: 'poly-k-22', polySecret: 'c2VjcmV0c2VjcmV0c2VjcmV0' }).error && g.hasPoly({ id: kid }), 'a Polymarket key added');
ok(!g.update(kid, { polyKeyId: '', polySecret: '' }).error && !g.hasPoly({ id: kid }), 'and taken off');
g.setBetOff({ id: kid }, 'wrong side seen');
ok(g.betOff({ id: kid }) === 'wrong side seen' && g.betOff({ id: kid }, 'polymarket') === '' && g.betOff(g.owner) === null, 'a member\'s Bet off switch, per book');

// ---- the list: no keys ----
const L = g.list({ [kid]: 7 });
ok(L.length === 2 && L.find(m => m.id === kid).created === 7, 'the owner\'s list counts each key');
ok(!JSON.stringify(L).includes('KEY-AAAA-1111') && !JSON.stringify(L).includes('PRIVATE KEY') && !JSON.stringify(L).includes('salt'), 'the list carries no key or passcode');
ok(g.nameOf('owner') === 'Max' && g.nameOf(kid) === 'kshock' && g.nameOf('zzzzzz') === 'a former member', 'nameOf');

// ---- per-account counts ----
const t = Math.floor(Date.now() / 1000);
fs.writeFileSync(path.join(dir, 'kalshi_created.json'), JSON.stringify({ A: t, B: t, OLD: t - 8 * 86400 }));
fs.writeFileSync(path.join(dir, `kalshi_created.${kid}.json`), JSON.stringify({ C: t }));
fs.writeFileSync(path.join(dir, 'kalshi_combos.json'), JSON.stringify({ x: ['A', t], y: ['D', t, sid], z: ['E', t - 9 * 86400, sid] }));
fs.writeFileSync(path.join(dir, `polymarket_created.${sid}.json`), JSON.stringify({ P: t, Q: t }));
const by = KA.createdByAccount(dir, Date.now()), byP = KA.createdByAccount(dir, Date.now(), 'polymarket');
ok(by.owner === 2 && by[kid] === 1 && by[sid] === 1, 'Kalshi counts per account, this week only, a ticker once: ' + JSON.stringify(by));
ok(byP[sid] === 2 && !byP.owner, 'Polymarket counts per account: ' + JSON.stringify(byP));

// ---- leaving ----
ok(g.remove(kid) && g.identify('kshock-new-1') === null && g.count() === 1, 'a member removed can\'t sign in');
ok(!g.remove(kid), 'removing again does nothing');

fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
console.log(fails ? `${fails} KALSHI GROUP CHECK(S) FAILED` : 'ALL KALSHI GROUP CHECKS PASS');
process.exit(fails ? 1 : 0);
