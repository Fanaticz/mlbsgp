// The Kalshi group (Max, 12-4: "a group of us are all using the tool. We must share scans"): each member signs in
// with a Kalshi passcode of their own and adds their own Kalshi API key; scans run on the pooled keys, and a bet,
// and the positions use the caller's own key. The owner is the KALSHI_TAB_KEY passcode and the key in
// KALSHI_KEY_ID / KALSHI_PRIVATE_KEY, as before. With no member, nothing changes. Plan: docs/kalshi_group_plan.md.
//
// Kept in kalshi_members.json beside the boards. A member's private key is kept encrypted (AES-256-GCM, with a key
// derived from KALSHI_VAULT_KEY) and is never sent back by any route; without KALSHI_VAULT_KEY the group is off.
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ID_RE = /^[a-z0-9]{6,24}$/;
const INVITE_MS = 48 * 3600 * 1000;
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function create(opts) {
  const o = Object.assign({ dir: null, vaultKey: '', ownerPass: '', scanPass: '', ownerName: 'Owner', ownerKeyId: '', ownerPolyKeyId: '', ownerPolyKeyed: false, alt: null, now: () => Date.now() }, opts || {});
  const file = o.dir ? path.join(o.dir, 'kalshi_members.json') : null;
  const vault = String(o.vaultKey || '').trim();
  const enabled = vault.length >= 16;
  // Why the group is off, without the value: unset, or too short (its length only when under 16).
  const vaultWhy = enabled ? '' : !vault ? 'KALSHI_VAULT_KEY is not set on the server'
    : `KALSHI_VAULT_KEY is too short (${vault.length} character${vault.length === 1 ? '' : 's'}; it needs 16 or more)`;
  const vkey = enabled ? crypto.scryptSync(vault, 'kalshi-members-vault', 32) : null;
  let S = { members: [], invites: [], alt: null, ownerScans: false };
  try { if (file) { const d = JSON.parse(fs.readFileSync(file, 'utf8')); if (d && Array.isArray(d.members)) S = { members: d.members, invites: Array.isArray(d.invites) ? d.invites : [], alt: d.alt || null, ownerScans: d.ownerScans === true }; } } catch (_) { /* none yet */ }
  const PASS = new Map();   // sha256(passcode) -> member id, for passcodes already checked (scrypt is slow; pages poll)
  const save = () => {
    if (!file) return;
    const tmp = file + '.' + process.pid + '.' + Date.now() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(S), { mode: 0o600 });
    fs.renameSync(tmp, file);
  };
  const owner = Object.freeze({ id: 'owner', name: String(o.ownerName || 'Owner').slice(0, 40), owner: true });
  const pub = m => (m ? { id: m.id, name: m.name, owner: false } : null);
  // The owner's second Kalshi account (Max, 12-6: "my wife wants me to set up her on the scanner too ... a button that
  // says Wife at the top and a toggle it on and then can place a bet that way. Just Kalshi. I don't want to ever scan
  // with it"). Its key is the server's own (KALSHI_WIFE_KEY_ID / KALSHI_WIFE_PRIVATE_KEY), not the vault's. It is no
  // member: it is in no pool, has no passcode and no book, and the group's count is not changed by it. Only the
  // owner's Bet press can name it.
  const altKey = o.alt && String(o.alt.keyId || '').trim() && String(o.alt.pem || '').trim() && String(o.alt.keyId).trim() !== String(o.ownerKeyId || '').trim()
    ? { kid: String(o.alt.keyId).trim(), pem: String(o.alt.pem).trim() } : null;
  const alt = altKey ? Object.freeze({ id: 'spouse', name: String(o.alt.name || 'P2').replace(/[^\w .'-]/g, '').trim().slice(0, 40) || 'P2', owner: false, alt: true }) : null;
  const isAlt = acct => !!alt && !!acct && acct.id === alt.id;
  // Both of the owner's keys in the scans' pool until a set time (Max, 12-19, the group's keys out of the week's new
  // combos: "let's turn my [key] and my p2 scanners on for today"): KALSHI_POOL_UNTIL on the server, a time (ISO). Until
  // then the owner's key is pooled whatever his switch says, and the second account's key (alt) is in the Kalshi pool
  // too. After it, both are as before: the owner's by his switch, the second account's never.
  const poolUntil = Number(o.poolUntil) || 0;
  const poolDay = () => Date.now() < poolUntil;

  // ---- the vault: a member's Kalshi key, encrypted ----
  function seal(obj) {
    if (!enabled) throw new Error('the group is off: ' + vaultWhy);
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', vkey, iv);
    const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
    return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
  }
  function open(box) {
    if (!enabled || !box) return null;
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', vkey, Buffer.from(box.iv, 'base64'));
      d.setAuthTag(Buffer.from(box.tag, 'base64'));
      return JSON.parse(Buffer.concat([d.update(Buffer.from(box.data, 'base64')), d.final()]).toString('utf8'));
    } catch (_) { return null; }   // another vault key: the member adds their key again
  }

  // ---- passcodes ----
  const hashPass = (pass, salt) => crypto.scryptSync(String(pass), Buffer.from(salt, 'base64'), 32).toString('base64');
  function passOf(pass) {
    const salt = crypto.randomBytes(16).toString('base64');
    return { salt, hash: hashPass(pass, salt) };
  }
  // The member a Kalshi passcode belongs to (not the owner's: the server checks KALSHI_TAB_KEY itself), or null.
  function identify(pass) {
    if (!enabled || !pass || !S.members.length) return null;
    const k = sha(pass), hit = PASS.get(k);
    if (hit !== undefined) return hit ? pub(S.members.find(m => m.id === hit)) : null;
    let found = null;
    for (const m of S.members) if (m.pass && same(hashPass(pass, m.pass.salt), m.pass.hash)) { found = m; break; }
    if (PASS.size > 500) PASS.clear();
    PASS.set(k, found ? found.id : '');
    return pub(found);
  }
  // Why a new passcode can't be taken, or ''.
  function passWhy(pass, self) {
    pass = String(pass || '');
    if (pass.length < 8) return 'the passcode needs 8 characters or more';
    if (pass.length > 200) return 'that passcode is too long';
    if ((o.ownerPass && pass === o.ownerPass) || (o.scanPass && pass === o.scanPass)) return 'pick another passcode';
    const m = identify(pass);
    if (m && m.id !== self) return 'pick another passcode';
    return '';
  }

  // ---- a Kalshi key as pasted ----
  function keyWhy(keyId, pem) {
    keyId = String(keyId || '').trim(); pem = String(pem || '').trim();
    if (!/^[A-Za-z0-9-]{8,80}$/.test(keyId)) return 'the key ID is the one Kalshi shows beside the key (letters, numbers and dashes)';
    if (pem.length < 100 || pem.length > 10000 || !/PRIVATE KEY|^[A-Za-z0-9+/=\s]+$/.test(pem)) return 'paste the whole private key Kalshi downloaded, from -----BEGIN to -----END';
    if ((o.ownerKeyId && keyId === String(o.ownerKeyId).trim()) || (altKey && keyId === altKey.kid)) return 'that is the owner\'s key: add a key from your own Kalshi account';
    for (const m of S.members) { const k = open(m.key); if (k && k.kid === keyId) return 'that key is already in the group'; }
    return '';
  }

  // A Polymarket US key as pasted (optional: a member's Polymarket passes and bets): why it can't be taken, or ''.
  function polyWhy(keyId, secret, self) {
    keyId = String(keyId || '').trim(); secret = String(secret || '').trim();
    if (!/^[A-Za-z0-9_-]{6,120}$/.test(keyId)) return 'the Polymarket key ID is the one polymarket.us/developer shows beside the key';
    if (secret.length < 16 || secret.length > 2000 || !/^[A-Za-z0-9+/=_-]+$/.test(secret)) return 'paste the Polymarket secret key exactly as it was shown when the key was made';
    if (o.ownerPolyKeyId && keyId === String(o.ownerPolyKeyId).trim()) return 'that is the owner\'s Polymarket key: add one from your own account';
    for (const m of S.members) { if (m.id === self) continue; const k = open(m.poly); if (k && k.kid === keyId) return 'that Polymarket key is already in the group'; }
    return '';
  }

  // ---- invites ----
  function invite(name) {
    if (!enabled) return { error: 'the group is off: ' + vaultWhy };
    name = String(name || '').replace(/[^\w .'-]/g, '').trim().slice(0, 40);
    if (!name) return { error: 'a name is needed' };
    const code = crypto.randomBytes(9).toString('base64url');
    const now = o.now();
    S.invites = S.invites.filter(i => i.until > now);
    S.invites.push({ hash: sha(code), name, until: now + INVITE_MS });
    save();
    return { code, name, until: now + INVITE_MS };
  }
  const inviteOf = code => { const now = o.now(), h = sha(String(code || '')); return S.invites.find(i => i.until > now && same(i.hash, h)) || null; };
  // Who an invite is for, or null (spent, expired, wrong).
  const inviteName = code => { const i = inviteOf(code); return i ? i.name : null; };
  // The join, once the server has checked the key with Kalshi: { member } or { error }.
  function join(code, f) {
    if (!enabled) return { error: 'the group is off: ' + vaultWhy };
    const i = inviteOf(code);
    if (!i) return { error: 'that invite is spent or out of date: ask for a new one' };
    const why = passWhy(f.pass) || keyWhy(f.keyId, f.pem) || (f.polyKeyId || f.polySecret ? polyWhy(f.polyKeyId, f.polySecret) : '');
    if (why) return { error: why };
    let id; do { id = crypto.randomBytes(6).toString('hex'); } while (S.members.some(m => m.id === id));
    const name = String(f.name || i.name).replace(/[^\w .'-]/g, '').trim().slice(0, 40) || i.name;
    const m = { id, name, pass: passOf(f.pass), key: seal({ kid: String(f.keyId).trim(), pem: String(f.pem).trim() }),
                pool: f.pool !== false, bet: { off: '' }, joined: o.now(), checked: o.now(), tier: f.tier || null,
                poly: f.polyKeyId ? seal({ kid: String(f.polyKeyId).trim(), secret: String(f.polySecret).trim() }) : null };
    S.members.push(m);
    S.invites = S.invites.filter(x => x !== i);
    PASS.clear();
    save();
    return { member: pub(m) };
  }

  // ---- members ----
  const byId = id => S.members.find(m => m.id === id) || null;
  function list(counts) {
    return S.members.map(m => ({ id: m.id, name: m.name, pool: !!m.pool, keyOk: !!open(m.key), polyOk: !!open(m.poly), joined: m.joined || 0, checked: m.checked || 0,
                                 tier: m.tier || null, betOff: (m.bet && m.bet.off) || '', created: counts ? counts[m.id] || 0 : undefined }));
  }
  function update(id, f) {
    const m = byId(id);
    if (!m) return { error: 'no such member' };
    if (f.pass != null) { const w = passWhy(f.pass, id); if (w) return { error: w }; m.pass = passOf(f.pass); PASS.clear(); }
    if (f.keyId != null || f.pem != null) {
      const old = open(m.key);
      const w = keyWhy(f.keyId, f.pem);
      if (w && !(old && old.kid === String(f.keyId).trim() && w === 'that key is already in the group')) return { error: w };
      m.key = seal({ kid: String(f.keyId).trim(), pem: String(f.pem).trim() });
      m.checked = o.now();
      if (f.tier) m.tier = f.tier;
    }
    if (f.polyKeyId != null || f.polySecret != null) {
      if (!f.polyKeyId && !f.polySecret) m.poly = null;   // taken off
      else { const w = polyWhy(f.polyKeyId, f.polySecret, id); if (w) return { error: w }; m.poly = seal({ kid: String(f.polyKeyId).trim(), secret: String(f.polySecret).trim() }); }
    }
    if (f.pool != null) m.pool = !!f.pool;
    if (f.name != null) { const n = String(f.name).replace(/[^\w .'-]/g, '').trim().slice(0, 40); if (n) m.name = n; }
    save();
    return { member: pub(m) };
  }
  function remove(id) {
    const n = S.members.length;
    S.members = S.members.filter(m => m.id !== id);
    PASS.clear();
    if (S.members.length !== n) save();
    return S.members.length !== n;
  }
  // A member's Bet button's off switch, a book ('kalshi' or 'polymarket'), set when a bet is seen on the wrong side.
  // (the second account's is kept beside the members, under `alt`)
  const betOff = (acct, book) => (!acct || acct.owner ? null : isAlt(acct) ? (book === 'polymarket' ? '' : (S.alt && S.alt.off) || '') : ((byId(acct.id) || {}).bet || {})[book === 'polymarket' ? 'poly' : 'off'] || '');
  function setBetOff(acct, why, book) {
    if (isAlt(acct)) { if (book !== 'polymarket') { S.alt = { off: String(why || '') }; save(); } return; }
    const m = acct && !acct.owner && byId(acct.id); if (!m) return; m.bet = Object.assign({}, m.bet, { [book === 'polymarket' ? 'poly' : 'off']: String(why || '') }); save();
  }

  // The environment a child process asking Kalshi as this account gets: the owner's is the server's own. null:
  // the member's key can't be read (another vault key, or removed).
  // A member's env carries their own Kalshi key and their own Polymarket key, never the owner's: a member with no
  // Polymarket key gets none (a Polymarket ask then says so, and the owner's account is not used).
  function env(acct, base) {
    base = base || process.env;
    if (!acct || acct.owner) return Object.assign({}, base, { KALSHI_ACCOUNT: '' });
    if (isAlt(acct)) {   // the second account: its own Kalshi key, and no Polymarket key at all
      const e = Object.assign({}, base, { KALSHI_KEY_ID: altKey.kid, KALSHI_PRIVATE_KEY: altKey.pem, KALSHI_ACCOUNT: alt.id });
      delete e.POLYMARKET_KEY_ID; delete e.POLYMARKET_SECRET_KEY;
      return e;
    }
    const m = byId(acct.id), k = m && open(m.key);
    if (!k) return null;
    const e = Object.assign({}, base, { KALSHI_KEY_ID: k.kid, KALSHI_PRIVATE_KEY: k.pem, KALSHI_ACCOUNT: m.id });
    const p = open(m.poly);
    if (p) Object.assign(e, { POLYMARKET_KEY_ID: p.kid, POLYMARKET_SECRET_KEY: p.secret });
    else { delete e.POLYMARKET_KEY_ID; delete e.POLYMARKET_SECRET_KEY; }
    return e;
  }
  const hasPoly = acct => !!acct && (acct.owner ? !!o.ownerPolyKeyed : !!open((byId(acct.id) || {}).poly));
  // The keys scans may run on, of a book ('kalshi' or 'polymarket'): the owner's (when the server has one) and each
  // member's in the pool whose key reads.
  function pool(ownerKeyed, book) {
    const out = ownerKeyed ? [owner] : [];
    if (alt && poolDay() && book !== 'polymarket') out.push(alt);   // (KALSHI_POOL_UNTIL; it has no Polymarket key)
    for (const m of S.members) if (m.pool && !!open(m.key) && (book !== 'polymarket' || !!open(m.poly))) out.push(pub(m));
    return out;
  }
  // The owner's Kalshi key in the pool (Max, 12-6: "Turn my scans off too. Just use the ones that have been added",
  // "For Kalshi"): off, the Kalshi passes and price asks run on the members' pooled keys only. The owner's bets stay
  // on the owner's key. Kept with the members.
  // Off unless turned on (Max, 12-6: "Keep owner (me) off scans"). Kept as `ownerScans`: the `ownerPool: true` saved
  // before then was the old default, not a choice, so it is not read.
  const ownerPool = () => S.ownerScans === true || poolDay();
  function setOwnerPool(v) { S.ownerScans = !!v; delete S.ownerPool; save(); }
  // The pool's key with the most of its week left, or null. room: what it must have left (Auto-scan's margin).
  function pick(counts, cap, ownerKeyed, room, book) {
    let best = null, left = -Infinity;
    for (const a of pool(ownerKeyed, book)) {
      const l = cap - ((counts || {})[a.id] || 0);
      if (l > left) { best = a; left = l; }
    }
    return best && left >= (room || 0) ? best : room ? null : best;
  }
  // A display name for an account id ('owner', a member's id, or '' for none).
  const nameOf = id => (!id ? '' : id === 'owner' ? owner.name : alt && id === alt.id ? alt.name : (byId(id) || {}).name || 'a former member');

  // Every key of the pool with at least `room` of its week left, the most left first.
  const pickAll = (counts, cap, ownerKeyed, room, book) => pool(ownerKeyed, book).map(a => ({ a, left: cap - ((counts || {})[a.id] || 0) }))
    .filter(x => x.left >= (room || 0)).sort((x, y) => y.left - x.left || (x.a.id < y.a.id ? -1 : 1)).map(x => x.a);

  return { enabled, vaultWhy, owner, alt, ownerPool, setOwnerPool, poolUntil, poolDay, identify, passWhy, keyWhy, polyWhy, hasPoly, pickAll, invite, inviteName, join, list, update, remove, betOff, setBetOff,
           env, pool, pick, nameOf, byId: id => pub(byId(id)), count: () => S.members.length, ID_RE, _state: () => S };
}

// New combos each account made in the last 7 days, by account id ('owner' for the server's own key), from the
// scripts' ledgers: kalshi_created.json (the owner), kalshi_created.<id>.json (a member), and the combo cache
// kalshi_combos.json ({ legs: [ticker, when(, account)] }; no account is the owner's). A ticker is counted once
// an account.
// since: count from then (seconds) in place of 7 days back (Polymarket's week starts Monday 00:00 UTC).
function createdByAccount(dir, nowMs, book, since) {
  book = book === 'polymarket' ? 'polymarket' : 'kalshi';
  const cut = since != null ? since : (nowMs || Date.now()) / 1000 - 7 * 86400, by = {};
  const add = (acct, t) => { (by[acct] = by[acct] || new Set()).add(t); };
  const read = f => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) || {}; } catch (_) { return {}; } };
  let names = [];
  try { names = fs.readdirSync(dir); } catch (_) { /* no directory */ }
  for (const n of names) {
    const m = new RegExp('^' + book + '_created(?:\\.([a-z0-9]{6,24}))?\\.json$').exec(n);
    if (!m) continue;
    for (const [t, at] of Object.entries(read(n))) if (Number(at) > cut) add(m[1] || 'owner', t);
  }
  if (book === 'kalshi') for (const v of Object.values(read('kalshi_combos.json'))) if (Array.isArray(v) && Number(v[1]) > cut) add(v[2] && ID_RE.test(v[2]) ? v[2] : 'owner', v[0]);
  const out = {};
  for (const [k, s] of Object.entries(by)) out[k] = s.size;
  return out;
}

module.exports = { create, createdByAccount };
