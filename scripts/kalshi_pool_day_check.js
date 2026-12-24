// KALSHI_POOL_UNTIL (Max, 12-19: "let's turn my [key] and my p2 scanners on for today"): until that time the owner's
// Kalshi key is in the scans' pool whatever his switch says, and the second account's key (the Wife button's) is in the
// Kalshi pool too, never Polymarket's; after it, both are as before. kalshiAccounts.js alone, no server, no network.
// Expected final line: "KALSHI POOL DAY CHECK PASS"
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const KAm = require('../kalshiAccounts');
let fails = 0;
const ok = (c, what) => { if (!c) { fails++; console.log('FAIL ' + what); } else console.log('ok   ' + what); };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kpday-'));
const PEM = '-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----';
const make = until => KAm.create({ dir, vaultKey: 'v'.repeat(40), ownerPass: 'owner-pass-1', scanPass: 'scan-pass-1', ownerName: 'Max',
  ownerKeyId: 'OWNERKEY-1', alt: { keyId: 'ALTKEY-1', pem: PEM, name: 'P2' }, poolUntil: until });
const ids = a => a.map(x => x.id).join(',');

const on = make(Date.now() + 3600e3);
ok(on.poolDay() && on.ownerPool(), 'until a later time: the owner\'s key pooled though his switch is off');
ok(ids(on.pool(on.ownerPool(), 'kalshi')) === 'owner,spouse', 'Kalshi pool: the owner\'s key and P2\'s (' + ids(on.pool(true, 'kalshi')) + ')');
ok(ids(on.pool(on.ownerPool(), 'polymarket')) === 'owner', 'Polymarket pool: no P2 (it has no Polymarket key)');
const e = on.env(on.alt);
ok(e.KALSHI_ACCOUNT === 'spouse' && e.KALSHI_KEY_ID === 'ALTKEY-1' && !e.POLYMARKET_KEY_ID, 'a pass on P2 runs on her key, its combos kept as hers');
const best = on.pick({ owner: 4900 }, 5000, true, 300);
ok(best && best.id === 'spouse', 'the pick: the key with the most of its week left (P2, the owner near his 5,000)');
fs.writeFileSync(path.join(dir, 'kalshi_created.spouse.json'), JSON.stringify({ T1: Date.now() / 1000, T2: Date.now() / 1000 }));
ok(KAm.createdByAccount(dir).spouse === 2, 'P2\'s new combos counted against her own week');

const off = make(Date.now() - 1000);
ok(!off.poolDay() && !off.ownerPool(), 'after the time: the owner\'s key back to his switch (off)');
ok(ids(off.pool(off.ownerPool(), 'kalshi')) === '', 'after the time: P2 out of the pool again');
off.setOwnerPool(true);
ok(ids(off.pool(off.ownerPool(), 'kalshi')) === 'owner', 'his switch on: his key alone, as before');
const none = make(0);
ok(!none.poolDay() && ids(none.pool(false, 'kalshi')) === '', 'unset: nothing changes');

fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
console.log(fails ? fails + ' FAILED' : 'KALSHI POOL DAY CHECK PASS');
process.exit(fails ? 1 : 0);
