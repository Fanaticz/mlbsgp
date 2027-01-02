// Where a bet came from: Scanner, Whale or Other (Max, 1-1: "I started taking tool plays and want a better tracking (the
// whale tracking). Can we tag plays? Scanner, whale and other?"). Shown on My bets and Bet history, changed there with a tap.
//   tagOf(bet, T) -> { tag, by }   by: 'hand' (Max's tap), 'copy' (Copy bet on Whale Watcher), 'auto' (the rule)
//   T: a book's own file, bet_tags.json: { hand: { key: tag }, copy: { key: when }, had: { key: 1 }, scan: { key: 1 } }
// The rule, first that fits:
//   1. a tap by hand;
//   2. bought with Copy bet: Whale;
//   3. the Bet button, or an "I bet" note: Scanner;
//   4. the same parlay bet first by a big bettor on Whale Watcher (combo_ids.py --had; kept once found): Whale;
//   5. our fair value kept off a scan of that slip (scan: one bought in the book's own app and found on a board while open): Scanner;
//   6. one of the ledger's same-game parlays from before Whale Watcher's Copy bet (12-31): Scanner, there was nothing else;
//   7. else Other.
// A bet is known by more than one ID over its life (an open position, then a settled one; a note, then Pikkit's copy), so a
// tag is kept by every key the bet has: k:<Kalshi market>, p:<Polymarket symbol>, x:<Pikkit's ID>, n:<note>. These are My
// bets' own IDs. Nothing here moves a price, a stake or a result.
'use strict';
const TAGS = ['scanner', 'whale', 'other'], WHALE_FROM = Date.UTC(2026, 11, 31, 6);   // (midnight, Central)
function keys(b) {
  const id = String((b && b.id) || ''), out = [], add = k => { if (k && !out.includes(k)) out.push(k); };
  if (!b) return out;
  if (id.startsWith('kw:')) return [id];   // (the second account's bet on a market is not the owner's)
  let m;
  if (b.book === 'kalshi' && b.ticker) add('k:' + b.ticker);
  if (b.book === 'polymarket' && (b.combo || b.ticker)) add('p:' + (b.combo || b.ticker));
  if (b.xid) add('x:' + b.xid);
  if ((m = /^ks\+?:(.+)$/.exec(id))) add('k:' + m[1]);
  else if ((m = /^ps:(.+)$/.exec(id))) add('p:' + m[1]);
  else if ((m = /^p[kx]:(.+)$/.exec(id))) add('x:' + m[1]);
  else add(id);
  return out;
}
const KEY = /^(k|p|x|n|kw|kb|pb):[A-Za-z0-9][A-Za-z0-9._:-]{2,180}$/;
const blank = () => ({ hand: {}, copy: {}, had: {}, scan: {} });
function clean(j) {
  const T = blank();
  for (const f of Object.keys(T)) if (j && j[f] && typeof j[f] === 'object') for (const k of Object.keys(j[f])) if (KEY.test(k) && (f !== 'hand' || TAGS.includes(j[f][k]))) T[f][k] = j[f][k];
  return T;
}
function tagOf(b, T) {
  const K = keys(b), t = K.map(k => T.hand[k]).find(Boolean);
  if (t) return { tag: t, by: 'hand' };
  if (K.some(k => T.copy[k])) return { tag: 'whale', by: 'copy' };
  const auto = tag => ({ tag, by: 'auto' });
  if (b.via === 'button' || b.via === 'note' || b.note === true) return auto('scanner');
  if (K.some(k => T.had[k])) return auto('whale');
  if ((b.p0 > 0 && b.p0src !== 'seen') || K.some(k => T.scan[k])) return auto('scanner');
  if (!b.outside && b.via && !/^ps:crossd-/.test(String(b.id)) && b.at < WHALE_FROM) return auto('scanner');
  return auto('other');
}
// Max's tap, kept on every key the bet has; '' puts the rule back. false: nothing to keep it by.
function setHand(T, b, tag) {
  const K = keys(b).filter(k => KEY.test(k));
  if (!K.length || (tag && !TAGS.includes(tag))) return false;
  for (const k of K) { if (tag) T.hand[k] = tag; else delete T.hand[k]; }
  return true;
}
// The parlays to look up on Whale Watcher: { kalshi: [[ticker, when (s)]], poly: [...] }. Not one already told by a stronger rule.
function toAsk(bets, T, done) {
  const out = { kalshi: [], poly: [] };
  for (const b of bets) {
    if (!b || !(b.at >= WHALE_FROM) || b.acct === 'wife' || b.via === 'button' || b.via === 'note') continue;
    for (const k of keys(b)) {
      const book = k.startsWith('k:KXMVE') ? 'kalshi' : /^p:(caoc|crossd)-/.test(k) ? 'poly' : null;
      if (book && !T.copy[k] && !T.had[k] && !done.has(k)) out[book].push([k.slice(2), Math.floor(b.at / 1000)]);
    }
  }
  return out;
}
module.exports = { TAGS, WHALE_FROM, KEY, keys, blank, clean, tagOf, setHand, toAsk };
