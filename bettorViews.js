// The Bettors page's lists for following sharp bettors (Max, 12-31: "Keep adding features like this. Think about what I'm trying to do. Follow sharp bettors"):
// what the big bettors hold with no game started, each at our fair now; the legs several of them agree on; the bettors followed, and a phone alert when one bets.
// Once a minute: bettor_fv.py --open (the bets), combo_fv.py (their legs' fairs, off the live feeds), comboFair.js (each parlay's), bettor_fv.py --put (kept beside the bets, and
// every bettor's score back). Shown only: nothing here bets (copy() only says what a parlay is; server.js /api/bettors/copy buys), asks a book for a price, or is read by a board.
// create(o): o.ask(script, args, input, ms) -> a promise of its answer; o.fair(c, legs, rOf, whys); o.rOf() -> rOf(sport, a, b); o.legText(book, leg) -> { text, lg };
// o.last(t) -> { price, last } of a parlay's newest sale, or null; o.tell(key, msg); o.file: where the follows are kept.
'use strict';
const fs = require('fs');
const FV_OLD_MS = 6 * 60000, COPY_FV_MS = 3 * 60000, ALERT_USD = 250, ALERT_S = 15 * 60;
const ASK_USD = 250, ASK_LEAST = 100, ASK_S = 4 * 60, ASKS = 6;   // (one unit; a bet of $100 or more, made in the last four minutes; at most six a minute, both books together)
const name = id => '#' + id.slice(0, 6), usd = v => '$' + Math.round(v).toLocaleString('en-US'), xOf = x => (x >= 100 ? Math.round(x).toLocaleString('en-US') : x.toFixed(x >= 10 ? 1 : 2)) + 'x';

function create(o) {
  const log = o.log || (s => console.log('[bettors] ' + s)), now = o.now || Date.now;
  const S = { asked: [], asking: false, askedAt: new Map(), open: [], legs: {}, scores: {}, at: 0, fvAt: 0, busy: false, big: 1000, said: 0 };
  let F = {};   // "kalshi/43fc..." -> when it was followed
  try { F = JSON.parse(fs.readFileSync(o.file, 'utf8')); } catch (_) {}
  const keepF = () => { if (!o.file) return; const t = o.file + '.tmp'; fs.writeFileSync(t, JSON.stringify(F)); fs.renameSync(t, o.file); };

  const whoOf = x => (/^(.+?): \d+\+$/.exec(x.title || '') || [])[1] || '';

  async function tick() {
    if (S.busy) return;
    S.busy = true;
    try {
      const j = await o.ask('bettor_fv.py', ['--open'], undefined, 60000);
      if (!j || !j.parlays) throw new Error('the open bets could not be read');
      S.big = j.big_bet; S.at = now();
      for (const c of j.parlays) { c.tk = c.legs.map(x => (x.no ? '-' : '') + x.tk).join(','); c.L = c.legs.map(x => Object.assign(o.legText(c.book, x), { tk: (x.no ? '-' : '') + x.tk, start: x.start, who: c.book === 'poly' ? (j.poly[x.tk] || {}).player || '' : whoOf(x) })); }
      const asked = [...new Set(j.parlays.flatMap(c => c.tk.split(',')))], poly = {};
      for (const t of asked) { const p = j.poly[t.replace(/^-/, '')]; if (p) poly[t] = p; }
      const r = asked.length ? await o.ask('combo_fv.py', [], { legs: asked, poly }, 60000) : { ready: true, legs: {}, why: {}, at: now() / 1000 };
      const fv = {}, rOf = o.rOf();
      if (r && r.legs && r.ready) {   // (just after a restart the live prices are not in: a leg with none then says nothing)
        for (const c of j.parlays) {
          const f = o.fair({ tk: c.tk, legs: c.legs.length, misses: c.misses, who: c.L.map(x => x.who) }, r.legs, rOf, r.why);
          if (f.p) { c.fv = f.p; fv[c.book + '|' + c.t] = f.p; } else c.why = f.why;
        }
        S.legs = r.legs; S.fvAt = now();
      } else {   // the last read's stand until they are old
        const was = new Map(S.open.map(c => [c.book + '|' + c.t, c]));
        for (const c of j.parlays) { const w = was.get(c.book + '|' + c.t); if (w) { c.fv = w.fv; c.why = w.why; } }
      }
      S.open = j.parlays;
      const sent = S.asked.length, s = await o.ask('bettor_fv.py', ['--put'], { at: Math.floor(now() / 1000), fv, asked: S.asked.slice(0, sent) }, 60000);
      if (s) { S.scores = s; S.asked.splice(0, sent); } else log('the fairs were not kept');
      asks();
      if (now() - S.said > 30 * 60000) { S.said = now(); log(`${j.parlays.length} open parlays of big bettors, ${Object.keys(fv).length} with a fair; ${Object.keys(S.scores).length} bettors scored, ${Object.keys(F).length} followed; copy prices ${Object.values(S.scores).reduce((a, s) => a + (s.copy ? s.copy.priced : 0), 0)} of ${Object.values(S.scores).reduce((a, s) => a + (s.copy ? s.copy.asked : 0), 0)} asked${S.askBad ? ' (last not kept: ' + String(S.askBad).slice(0, 120) + ')' : ''}; ${Object.values(S.scores).filter(s => s.bot).length} bots`); S.askBad = ''; }
      await alerts();
    } catch (e) { log(e.message); }
    S.busy = false;
  }

  // What copying them would have paid ("If you'd copied them", 12-31): a minute or three after a bettor's first bet on a parlay, the book is asked what it pays US for $250 of it, by the
  // same --price as Copy bet's first press. Nothing is accepted, so nothing is bought. Kept beside their bet by the next --put, no answer from any maker kept as none to be had.
  // Bots are passed over unless followed. Off unless COPY_ASKS=1 (server.js gives no quote then): it asks from the owner's own account.
  async function asks() {
    if (!o.quote || S.asking) return;
    S.asking = true;
    try {
      const t = now() / 1000, L = [];
      for (const [k, at] of S.askedAt) if (t - at > 3600) S.askedAt.delete(k);
      for (const c of S.open) {
        if (c.misses || !c.start || c.legs.length < 2 || !notStarted(c)) continue;
        for (const id of new Set(c.bets.map(b => b.id))) {
          const b = c.bets.filter(x => x.id === id).sort((x, y) => x.ts - y.ts)[0], who = c.book + '/' + id, k = who + '|' + c.t;
          if (b.strong !== 1 || b.me || b.paid < ASK_LEAST || t - b.ts > ASK_S || S.askedAt.has(k) || ((S.scores[who] || {}).bot && !F[who])) continue;
          L.push({ c, b, k, first: F[who] ? 1 : 0 });
        }
      }
      for (const { c, b, k } of L.sort((x, y) => y.first - x.first || y.b.paid - x.b.paid).slice(0, ASKS)) {
        S.askedAt.set(k, t);
        const r = await o.quote(c.book, { book: c.book, t: c.t, legs: c.legs.map(x => ({ tk: x.tk, no: !!x.no })), starts: c.start * 1000, stake: ASK_USD, fv: c.fv || null });
        const none = r && r.error === 'no maker answered';
        if (r && (r.x > 1 || none)) S.asked.push({ book: c.book, id: b.id, t: c.t, ts: b.ts, at: Math.floor(now() / 1000), x: none ? null : r.x, fv: c.fv || null, theirs: b.k / b.paid });
        else S.askBad = (r && r.error) || 'no answer';
        const g = S.askSaid = S.askSaid || {}; if (!g[c.book] || (!g[c.book].ok && r && r.x > 1)) { g[c.book] = { ok: !!(r && r.x > 1) }; log(`copy price on ${c.book}: ${r && r.x > 1 ? xOf(r.x) + ', they got ' + xOf(b.k / b.paid) : (r && r.error) || 'no answer'}`); }   // (the first of each book since the start, and the first that worked)
      }
    } catch (e) { log('asks: ' + e.message); }
    S.asking = false;
  }

  // One bettor's part of a parlay: its bets added up.
  function holders(c) {
    const by = new Map();
    for (const b of c.bets) {
      const r = by.get(b.id) || by.set(b.id, { id: b.id, me: b.me, k: 0, paid: 0, n: 0, ts: 0, strong: null }).get(b.id);
      r.k += b.k; r.paid += b.paid; r.n++; r.ts = Math.max(r.ts, b.ts);
      r.strong = r.n === 1 ? b.strong : r.strong === b.strong ? b.strong : r.strong === 0 || b.strong === 0 ? 0 : null;   // (one weak makes it weak)
    }
    return [...by.values()].sort((a, b) => b.paid - a.paid);
  }
  const named = x => !/name loading$/i.test(x.text);   // (a leg not read yet is in no Same legs, and an alert waits for it)
  const notStarted = c => c.L.every(x => !(x.start && x.start * 1000 <= now()));

  // What the page's lists show. mine: the owner is asking, so who is followed goes out too.
  function view(mine) {
    const old = now() - S.fvAt > FV_OLD_MS, open = S.open.filter(notStarted), bets = [], legs = new Map();
    for (const c of open) {
      const H = holders(c), base = { book: c.book, t: c.t, lk: c.tk, L: c.L.map(x => ({ text: x.text, lg: x.lg, prot: x.prot })), start: c.start, misses: c.misses, fv: old ? null : c.fv || null, why: old ? 'the live prices are not being read' : c.why };
      const l = o.last(c.t);
      for (const h of H) if (h.paid >= S.big || (mine && F[c.book + '/' + h.id]))
        bets.push(Object.assign({}, base, h, { paid: Math.round(h.paid * 100) / 100, last: l && l.last > h.ts ? l : null, others: H.length - 1 }));
      for (const x of new Map(c.L.filter(named).map(x => [[x.text, x.lg, !!x.prot].join('|'), x])).values()) {   // (the same words are the same leg, on either book; one with Kalshi's player protection is a leg of its own)
        const day = x.start ? new Date((x.start - 10 * 3600) * 1000).toISOString().slice(0, 10) : '', key = [x.text, x.lg, day, !!x.prot].join('|');
        const g = legs.get(key) || legs.set(key, { text: x.text, lg: x.lg, prot: x.prot, start: x.start, p: null, tks: new Set(), who: new Map(), top: [] }).get(key);
        g.tks.add(x.tk); if (!old && !x.prot && S.legs[x.tk]) g.p = S.legs[x.tk].p;
        for (const h of H) { const k = c.book + '/' + h.id; g.who.set(k, (g.who.get(k) || 0) + h.paid); }
        g.top.push(...H.map(h => ({ book: c.book, t: c.t, id: h.id, me: h.me, paid: Math.round(h.paid), x: h.k / h.paid, n: c.L.length })));
      }
    }
    const side = new Map();   // a market's side -> who is on it, for how many are against a leg
    for (const g of legs.values()) for (const t of g.tks) side.set(t, new Set([...(side.get(t) || []), ...g.who.keys()]));
    const agree = [...legs.values()].filter(g => g.who.size >= 2).map(g => ({ text: g.text, lg: g.lg, prot: g.prot, start: g.start, p: g.p, tks: [...g.tks], n: g.who.size, usd: Math.round([...g.who.values()].reduce((a, b) => a + b, 0)),
      against: new Set([...g.tks].flatMap(t => [...(side.get(t[0] === '-' ? t.slice(1) : '-' + t) || [])])).size, top: g.top.sort((a, b) => b.paid - a.paid).slice(0, 12) }))
      .sort((a, b) => b.n - a.n || b.usd - a.usd).slice(0, 150);
    bets.sort((a, b) => b.ts - a.ts);
    return { at: Math.round(S.at / 1000), fvAt: Math.round(S.fvAt / 1000), big: S.big, bets: bets.slice(0, 400), more: Math.max(0, bets.length - 400), legs: agree, follows: mine ? Object.keys(F) : null };
  }

  // One open parlay for the Copy bet button (server.js /api/bettors/copy): { no } why it is not bought from here, or its legs, first start (ms), our fair now and its players with their
  // sport. The legs are the recorder's own, never the page's.
  function copy(book, t) {
    const c = S.open.find(c => c.book === book && c.t === t);
    if (!c) return { no: 'it is not on the list of open parlays (a game in it has started, it is all but certain, or the list is not read yet)' };
    if (!notStarted(c)) return { no: 'a game in it has started' };
    if (!c.start) return { no: 'the start of one of its games is not known' };
    if (c.misses) return { no: 'it pays with a leg missed, and only the book sells that kind' };
    if (c.legs.length < 2) return { no: 'it is a single leg' };
    const fv = now() - S.fvAt < COPY_FV_MS ? c.fv || null : null;
    return { legs: c.legs.map(x => ({ tk: x.tk, no: !!x.no })), starts: c.start * 1000, fv, why: fv ? '' : c.why || 'our FV is not fresh', text: c.L.map(x => x.text),
      who: c.L.filter(x => x.who).map(x => ({ name: x.who, sport: (S.legs[x.tk] || {}).sport || String(x.lg || '').toLowerCase() })) };
  }

  // A followed bettor's new bets, to the phones with alerts on: a parlay once, from ALERT_USD.
  async function alerts() {
    const t = now() / 1000;
    for (const c of S.open) for (const h of holders(c)) {
      const k = c.book + '/' + h.id;
      if (!F[k] || h.me || h.paid < ALERT_USD || h.ts < t - ALERT_S || h.ts * 1000 < F[k] || !notStarted(c) || !c.L.every(named)) continue;
      const ev = c.fv && now() - S.fvAt < FV_OLD_MS ? c.fv * h.k / h.paid - 1 : null;
      await o.tell(['bettor', k, c.t].join('|'), { title: `${name(h.id)} bet ${usd(h.paid)} at ${xOf(h.k / h.paid)}`, topic: 'bettor' + h.id.slice(0, 8), url: '/?sport=parlays&bettor=' + encodeURIComponent(k),
        body: (ev === null ? 'No FV' : `FV ${xOf(1 / c.fv)}, EV ${ev >= 0 ? '+' : ''}${(100 * ev).toFixed(1)}% at their odds`) + (h.strong === 0 ? ', weak match' : '') + '\n' + c.L.map(x => x.text + (x.prot ? ' (protected)' : '')).join(' · ').slice(0, 160) });
    }
  }

  function follow(book, id, on) {
    if (!['kalshi', 'poly'].includes(book) || !/^[0-9a-f]{16}$/.test(String(id))) throw new Error('No such bettor.');
    const k = book + '/' + id;
    if (!on) delete F[k];
    else if (!F[k]) { if (Object.keys(F).length >= 200) throw new Error('200 are followed already.'); F[k] = now(); }
    keepF();
    return Object.keys(F);
  }
  return { tick, view, copy, follow, follows: () => Object.keys(F), scoreOf: k => S.scores[k] || null, S };
}
module.exports = { create };
