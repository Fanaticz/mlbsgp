// The Bettors page's lists for following sharp bettors (Max, 12-31: "Keep adding features like this. Think about what I'm trying to do. Follow sharp bettors"):
// what the big bettors hold, each at our fair now (none once a game of it is on: ours is from before the games); the legs several of them agree on; the bettors followed, and a phone alert when one bets.
// Also a phone alert for anybody's bet of o.bigAlert dollars or more (Max, 1-1: "A feed that sorts by times with a bet set to minimum $10k would be great. And also notifications
// for those"), and for a cash-out by someone followed of a parlay our own account holds too (Max, 1-1: "If I take that bet when he took it, a notification that he
// cashed out would be great info"; that evening: "No need to send cash out notifications unless it’s someone I follow and I took their parlay").
// Once a minute: bettor_fv.py --open (the bets), combo_fv.py (their legs' fairs, off the live feeds), comboFair.js (each parlay's), bettor_fv.py --put (kept beside the bets, and
// every bettor's score back). Shown only: nothing here bets (copy() only says what a parlay is; server.js /api/bettors/copy buys), asks a book for a price, or is read by a board.
// create(o): o.ask(script, args, input, ms) -> a promise of its answer; o.fair(c, legs, rOf, whys); o.rOf() -> rOf(sport, a, b); o.legText(book, leg) -> { text, lg };
// o.last(t) -> { price, last } of a parlay's newest sale, or null; o.tell(key, msg); o.file: where the follows are kept; o.bigAlert: dollars (10,000; 0 for none);
// o.held() -> a promise of the parlays our own account holds, each its legs sorted and joined ("-" before a No).
'use strict';
const fs = require('fs'), { inOrder } = require('./polyLeg.js');
const FV_OLD_MS = 6 * 60000, COPY_FV_MS = 3 * 60000, ALERT_USD = 1000, ALERT_S = 15 * 60, SALE_S = 5 * 60;
const name = id => '#' + id.slice(0, 6), usd = v => '$' + Math.round(v).toLocaleString('en-US'), xOf = x => (x >= 100 ? Math.round(x).toLocaleString('en-US') : x.toFixed(x >= 10 ? 1 : 2)) + 'x';

function create(o) {
  const log = o.log || (s => console.log('[bettors] ' + s)), now = o.now || Date.now;
  const S = { open: [], legs: {}, scores: {}, at: 0, fvAt: 0, busy: false, big: 1000, said: 0 };
  const BIG = o.bigAlert === undefined ? 10000 : Math.max(0, Number(o.bigAlert) || 0), began = now();
  let F = {};   // "kalshi/43fc..." -> when it was followed
  try { F = JSON.parse(fs.readFileSync(o.file, 'utf8')); } catch (_) {}
  const keepF = () => { if (!o.file) return; const t = o.file + '.tmp'; fs.writeFileSync(t, JSON.stringify(F)); fs.renameSync(t, o.file); };

  const whoOf = x => (/^(.+?): \d+\+$/.exec(x.title || '') || [])[1] || '';

  const breathe = () => new Promise(done => setImmediate(done));   // (thousands of parlays: the pages, the prices and the Bet buttons are answered in between)
  async function tick() {
    if (S.busy) return;
    S.busy = true;
    try {
      const j = await o.ask('bettor_fv.py', ['--open'], undefined, 60000);
      if (!j || !j.parlays) throw new Error('the open bets could not be read');
      S.big = j.big_bet; const read = now(); HOLD = new WeakMap();
      let n = 0;
      for (const c of j.parlays) { if (++n % 50 === 0) await breathe(); { const T = inOrder(c.legs.map(x => [x, o.legText(c.book, x)]), x => x[1]); c.legs = T.map(x => x[0]); } c.tk = c.legs.map(x => (x.no ? '-' : '') + x.tk).join(','); c.L = c.legs.map(x => Object.assign(o.legText(c.book, x), { tk: (x.no ? '-' : '') + x.tk, start: x.start, who: c.book === 'poly' ? (j.poly[x.tk] || {}).player || '' : whoOf(x) })); }
      const asked = [...new Set(j.parlays.filter(notStarted).flatMap(c => c.tk.split(',')))], poly = {};   // (a live one gets no fair, so its legs are not asked about)
      for (const t of asked) { const p = j.poly[t.replace(/^-/, '')]; if (p) poly[t] = p; }
      const r = asked.length ? await o.ask('combo_fv.py', [], { legs: asked, poly }, 60000) : { ready: true, legs: {}, why: {}, at: now() / 1000 };
      const fv = {}, rOf = o.rOf();
      if (r && r.legs && r.ready) {   // (just after a restart the live prices are not in: a leg with none then says nothing)
        for (const c of j.parlays) {
          if (++n % 50 === 0) await breathe();
          if (!notStarted(c)) { c.why = LIVE_WHY; continue; }
          const f = o.fair({ tk: c.tk, legs: c.legs.length, misses: c.misses, who: c.L.map(x => x.who) }, r.legs, rOf, r.why);
          if (f.p) { c.fv = f.p; fv[c.book + '|' + c.t] = f.p; } else c.why = f.why;
        }
        S.legs = r.legs; S.fvAt = now();
      } else {   // the last read's stand until they are old
        const was = new Map(S.open.map(c => [c.book + '|' + c.t, c]));
        for (const c of j.parlays) { const w = was.get(c.book + '|' + c.t); if (w) { c.fv = w.fv; c.why = w.why; } }
      }
      const by = new Map();
      for (const c of j.parlays) { if (++n % 50 === 0) await breathe(); bothPut(by, c); }
      const old = now() - S.fvAt > FV_OLD_MS; let agree = null;
      for (const x of sameLegs(j.parlays, old, true)) if (x) agree = x; else await breathe();
      S.open = j.parlays; S.at = read;   // (the two together: set before the prices were in, the page said "No bets" for a minute after a restart)
      BOTH = { of: S.open, by }; LEGS = { of: S.open, old, at: now(), agree };
      const s = await o.ask('bettor_fv.py', ['--put'], { at: Math.floor(now() / 1000), fv }, 60000);
      if (s) { S.scores = s; S.scored = true; } else log('the fairs were not kept');
      if (now() - S.said > 30 * 60000) { S.said = now(); log(`${j.parlays.length} open parlays of big bettors, ${Object.keys(fv).length} with a fair; ${Object.keys(S.scores).length} bettors scored, ${Object.keys(F).length} followed; ${Object.values(S.scores).filter(s => s.bot).length} bots; ${Object.values(S.scores).reduce((a, s) => a + (s.copy ? s.copy.priced : 0), 0)} of ${Object.values(S.scores).reduce((a, s) => a + (s.copy ? s.copy.asked : 0), 0)} of their parlays were bought by another soon after`); }
      await alerts();
      await cashOuts();
    } catch (e) { log(e.message); }
    S.busy = false;
  }

  // One bettor's part of a parlay: its bets added up. Kept with the parlay, which is read new each minute and never changed.
  let HOLD = new WeakMap();
  function holders(c) { let h = HOLD.get(c); if (!h) HOLD.set(c, h = holdersOf(c)); return h; }
  function holdersOf(c) {
    const by = new Map();
    for (const b of c.bets) {
      const r = by.get(b.id) || by.set(b.id, { id: b.id, me: b.me, k: 0, paid: 0, n: 0, ts: 0, strong: null }).get(b.id);
      r.k += b.k; r.paid += b.paid; r.n++; r.ts = Math.max(r.ts, b.ts);
      r.strong = r.n === 1 ? b.strong : r.strong === b.strong ? b.strong : r.strong === 0 || b.strong === 0 ? 0 : null;   // (one weak makes it weak)
    }
    return [...by.values()].sort((a, b) => b.paid - a.paid);
  }
  const named = x => !/name loading$/i.test(x.text);   // (a leg not read yet is in no Same legs, and an alert waits for it)
  const LIVE_WHY = 'a game in it has started, and our FV is for before the games';
  const notStarted = c => c.L.every(x => !(x.start && x.start * 1000 <= now()));

  // The other side of a leg: the same market's No, or a two-way winner market's other team. Some bettors, nearly all of them bots, hold both sides of a game in two parlays (Max, 1-1, of
  // Suns + Bengals and Suns + Ravens under one ID). Said with a label alone: "I don't mind keeping the bets. I can see who bet it", so they are in every list and score as before.
  const WIN2 = /^(KX(?:NBA|WNBA|NFL|NHL|MLB|NCAAM?B|NCAAWB|NCAAF)GAME|KX(?:ATP|WTA)[A-Z]*MATCH)-/, evOf = t => t.slice(0, t.lastIndexOf('-'));
  const BOTH_PART = 0.1;   // (the parlays on the other side come to this much of the bet or more: a $20 one is no hedge of $20,000)
  // bothSides(): (book, t, id, paid, legs "KX..,-KX..") -> { usd, n, text } of what the same ID has on the other side of one of its legs, or null. Its table, every ID's parlays by leg, is
  // made once a read: one bot has thousands open (1-1: 13,474 open parlays).
  // Made by the read itself, in pieces (1-2: made by whoever opened the page first, all at once, it held the server over a second).
  let BOTH = null;
  const bothPut = (by, c) => { const put = (k, v) => { const l = by.get(k); if (l) l.push(v); else by.set(k, [v]); }, tk = c.tk.split(',');
    for (const h of holders(c)) tk.forEach((x, i) => { const e = { t: c.t, x, paid: h.paid, text: c.L[i].text }, k = c.book + '/' + h.id + '|'; put(k + x, e); if (WIN2.test(x)) put(k + 'win ' + evOf(x), e); }); };
  function bothSides() {
    if (!BOTH || BOTH.of !== S.open) {
      const by = new Map();
      for (const c of S.open) bothPut(by, c);
      BOTH = { of: S.open, by };
    }
    const by = BOTH.by;
    return (book, t, id, paid, lk) => {
      const on = new Map(), seen = new Set(), k = book + '/' + id + '|'; let usd = 0;
      for (const y of String(lk || '').split(',').filter(Boolean)) {
        for (const e of (by.get(k + (y[0] === '-' ? y.slice(1) : '-' + y)) || []).concat(WIN2.test(y) ? (by.get(k + 'win ' + evOf(y)) || []).filter(e => e.x !== y) : [])) {
          if (e.t === t || seen.has(e.t)) continue;
          seen.add(e.t); usd += e.paid; on.set(e.text, (on.get(e.text) || 0) + e.paid);
        }
      }
      return seen.size && usd >= BOTH_PART * paid ? { usd: Math.round(usd), n: seen.size, text: [...on].sort((a, b) => b[1] - a[1])[0][0] } : null;
    };
  }

  const wonOf = x => x.settle === null || x.settle === undefined ? null : x.no ? 1 - x.settle : x.settle;
  // Same legs: the legs several hold, in parlays with every game still to come. The read makes it with its parlays, in pieces, and a page is given that for two minutes at most (1-2: made for
  // each page that asked, it held the server over a second); so a leg can stay a minute after one of its parlays' games has started. Yields null between pieces (pieces: true), and then the list.
  let LEGS = { of: null, old: null, at: 0, agree: null };
  const DAYS = new Map(), dayOf = t => { let d = DAYS.get(t); if (!d) { if (DAYS.size > 5000) DAYS.clear(); DAYS.set(t, d = new Date((t - 10 * 3600) * 1000).toISOString().slice(0, 10)); } return d; };
  function* sameLegs(list, old, pieces) {
    const legs = new Map(); let n = 0;
    for (const c of list) {
      if (!notStarted(c)) continue;   // (Same legs: parlays with every game still to come)
      if (pieces && ++n % 50 === 0) yield null;
      const H = holders(c);
      for (const x of new Map(c.L.filter(named).map(x => [[x.text, x.lg, !!x.prot].join('|'), x])).values()) {   // (the same words are the same leg, on either book; one with Kalshi's player protection is a leg of its own)
        const day = x.start ? dayOf(x.start) : '', key = [x.text, x.lg, day, !!x.prot].join('|');
        const g = legs.get(key) || legs.set(key, { text: x.text, lg: x.lg, prot: x.prot, start: x.start, p: null, tks: new Set(), who: new Map(), top: [] }).get(key);
        g.tks.add(x.tk); if (!old && !x.prot && S.legs[x.tk]) g.p = S.legs[x.tk].p;
        for (const h of H) { const k = c.book + '/' + h.id; g.who.set(k, (g.who.get(k) || 0) + h.paid); }
        g.top.push(...H.map(h => ({ book: c.book, t: c.t, id: h.id, me: h.me, paid: Math.round(h.paid), x: h.k / h.paid, n: c.L.length })));
      }
    }
    const side = new Map();   // a market's side -> who is on it, for how many are against a leg
    for (const g of legs.values()) for (const t of g.tks) side.set(t, new Set([...(side.get(t) || []), ...g.who.keys()]));
    yield [...legs.values()].filter(g => g.who.size >= 2).map(g => ({ text: g.text, lg: g.lg, prot: g.prot, start: g.start, p: g.p, tks: [...g.tks], n: g.who.size, usd: Math.round([...g.who.values()].reduce((a, b) => a + b, 0)),
      against: new Set([...g.tks].flatMap(t => [...(side.get(t[0] === '-' ? t.slice(1) : '-' + t) || [])])).size, top: g.top.sort((a, b) => b.paid - a.paid).slice(0, 12) }))
      .sort((a, b) => b.n - a.n || b.usd - a.usd).slice(0, 150);
  }
  // What the page's lists show. mine: the owner is asking, so who is followed goes out too.
  function view(mine) {
    const old = now() - S.fvAt > FV_OLD_MS, bets = [], both = bothSides();
    for (const c of S.open) {
      const H = holders(c).filter(h => h.paid >= S.big || (mine && F[c.book + '/' + h.id])); if (!H.length) continue;   // (most parlays are small ones)
      const live = !notStarted(c), base = { book: c.book, t: c.t, lk: c.tk, L: c.L.map((x, i) => ({ text: x.text, lg: x.lg, prot: x.prot, start: x.start, won: wonOf(c.legs[i]) })), live, start: c.start, misses: c.misses, fv: old || live ? null : c.fv || null, why: live ? LIVE_WHY : old ? 'the live prices are not being read' : c.why };
      const l = o.last(c.t);
      for (const h of H)
        bets.push(Object.assign({}, base, h, { paid: Math.round(h.paid * 100) / 100, last: l && l.last > h.ts ? l : null, others: holders(c).filter(x => x.id !== h.id && !x.me).length, both: both(c.book, c.t, h.id, h.paid, c.tk) || undefined, bot: (S.scores[c.book + '/' + h.id] || {}).bot ? true : undefined }));
    }
    const agree = LEGS.of === S.open && LEGS.old === old && now() - LEGS.at < 2 * 60000 ? LEGS.agree.map(g => Object.assign({}, g)) : sameLegs(S.open, old).next().value;   // (copies: the server writes each leg's game on the list it is given)
    bets.sort((a, b) => b.ts - a.ts);
    let n = 0, nb = 0; const sent = bets.filter(b => (b.bot ? ++nb <= 200 : ++n <= 400) || b.paid >= 5000 || (mine && F[b.book + '/' + b.id])).slice(0, 1000);   // (the newest, a bot's counted apart as the page hides them, and the $5k+ and $10k+ steps' whole)
    return { at: Math.round(S.at / 1000), fvAt: Math.round(S.fvAt / 1000), big: S.big, alertAt: BIG, bets: sent, more: bets.length - sent.length, legs: agree, follows: mine ? Object.keys(F) : null };
  }

  // The live parlays of a Kalshi bettor's b dollars or more, for liveFair.js: the ones opened on the page first, then those of
  // $5,000 or more, then the rest, then the ones only bots hold (hidden on the page), the newest first: one order whatever step is on screen, so a phone on $1k+ and one on $5k+ share a read (1-1: each took the other's away).
  function liveOnes(b, first) {
    const out = [];
    for (const c of S.open) if (c.book === 'kalshi' && !notStarted(c)) {
      const H = holders(c).filter(h => h.paid >= b || F['kalshi/' + h.id] || first.includes(c.t)); if (!H.length) continue;
      out.push({ t: c.t, lk: c.tk, misses: c.misses, over: c.legs.filter(x => wonOf(x) !== null).map(x => x.tk), won: c.legs.filter(x => wonOf(x) >= 0.99).map(x => x.tk), at: (first.includes(c.t) ? 2e12 : H.every(h => (S.scores['kalshi/' + h.id] || {}).bot) ? -1e12 : H.some(h => h.paid >= 5000 || F['kalshi/' + h.id]) ? 1e12 : 0) + Math.max(...H.map(h => h.ts)) });
    }
    return out.sort((x, y) => y.at - x.at).slice(0, 400);
  }

  // One open parlay for the Copy bet button (server.js /api/bettors/copy): { no } why it is not bought from here, or its legs, first start (ms), our fair now and its players with their
  // sport. The legs are the recorder's own, never the page's.
  let BYT = { of: null, m: null };   // (a bettor's page asks for each of theirs, among tens of thousands)
  function copy(book, t) {
    if (BYT.of !== S.open) BYT = { of: S.open, m: new Map(S.open.map(c => [c.book + '|' + c.t, c])) };
    const c = BYT.m.get(book + '|' + t);
    if (!c) return { no: 'it is not on the list of open parlays just now' };
    const live = !notStarted(c) || c.legs.some(x => wonOf(x) !== null);
    if (!live && !c.start) return { no: 'the start of one of its games is not known' };
    if (c.misses) return { no: 'it pays with a leg missed, and only the book sells that kind' };
    if (c.legs.length < 2) return { no: 'it is a single leg' };
    if (c.legs.some(x => { const w = wonOf(x); return w !== null && w <= 0.01; })) return { no: 'one of its legs has lost' };
    const fv = !live && now() - S.fvAt < COPY_FV_MS ? c.fv || null : null;
    // (each leg's game's start, ms, and whether its result is in: server.js nvCopyOn)
    return { legs: c.legs.map((x, i) => ({ tk: x.tk, no: !!x.no, start: (c.L[i].start || 0) * 1000, over: wonOf(x) !== null })), live, starts: (c.start || 0) * 1000, fv, why: fv ? '' : live ? LIVE_WHY : c.why || 'our FV is not fresh', text: c.L.map(x => x.text),
      who: c.L.filter(x => x.who).map(x => ({ name: x.who, sport: (S.legs[x.tk] || {}).sport || String(x.lg || '').toLowerCase() })) };
  }

  // A followed bettor's new bets, to the phones with alerts on: a parlay once, from ALERT_USD on it in all, a game on or not, and whatever else the phone got that hour (Max, 1-1: "Give me
  // notification a for anyone I follow above $1k"). And anybody's of BIG dollars or more, after the followed ones: the phones take only
  // so many an hour, and the followed come first. No bot's unless it is followed (Max, 1-1: "Yeah, leave out bots pushes"); so none of a stranger's until the scores,
  // which say who is a bot, have been read once.
  const isBot = k => !S.scored || !!(S.scores[k] || {}).bot;
  // (a parlay each: with one topic a bettor, the second of their bets took the first one's place on the phone. A push topic is base64url, never a length one over a multiple of 4)
  const topicOf = s => { s = s.replace(/[^A-Za-z0-9]/g, ''); return s.length % 4 === 1 ? s + '0' : s; };
  async function alerts() {
    const t = now() / 1000, big = [];
    for (const c of S.open) for (const h of holders(c)) {
      const k = c.book + '/' + h.id, mine = F[k] && Math.round(h.paid) >= ALERT_USD && h.ts * 1000 >= F[k];
      if (!(mine || (BIG && h.paid >= BIG && !isBot(k))) || h.me || h.ts < t - ALERT_S || (!mine && !notStarted(c)) || !c.L.every(named)) continue;
      const live = !notStarted(c), ev = !live && c.fv && now() - S.fvAt < FV_OLD_MS ? c.fv * h.k / h.paid - 1 : null;
      const msg = { title: `${name(h.id)} bet ${usd(h.paid)} at ${xOf(h.k / h.paid)}`, topic: topicOf('bet' + h.id.slice(0, 8) + c.t.slice(-16)), url: '/?sport=parlays&bettor=' + encodeURIComponent(k),
        body: (live ? 'A game in it has started' : ev === null ? 'No FV' : `FV ${xOf(1 / c.fv)}, EV ${ev >= 0 ? '+' : ''}${(100 * ev).toFixed(1)}% at their odds`) + (h.strong === 0 ? ', weak match' : '') + '\n' + c.L.map(x => x.text + (x.prot ? ' (protected)' : '')).join(' · ').slice(0, 160) };
      if (mine) await o.tell(['bettor', k, c.t].join('|'), msg, true); else big.push([h.paid, ['big', k, c.t].join('|'), msg]);
    }
    for (const [, key, msg] of big.sort((a, b) => b[0] - a[0])) await o.tell(key, msg);
  }

  // A cash-out, to the phones: only by someone followed and of a parlay our own account holds, both (Max, 1-1: "unless it’s someone I follow and I took their parlay"), on any of our books (o.heldAlso: Max took one on Novig, 1-1), with
  // Kalshi's player protection or without ("I think match even without protection"). Said with what it cost and went for, and where each leg
  // stood: a bettor's reason is not known, the state of the parlay is. Once a sale; none from before this start.
  const legNow = (x, t) => x.settle !== null && x.settle !== undefined ? ((x.no ? x.settle <= 0 : x.settle >= 1) ? 'won' : (x.no ? x.settle >= 1 : x.settle <= 0) ? 'lost' : 'void in part') : x.start && x.start <= t ? 'started' : 'not started';
  async function cashOuts() {
    if (!Object.keys(F).length) return;
    const t = now() / 1000, j = await o.ask('bettor_fv.py', ['--sales', String(Math.floor(Math.max(t - SALE_S, began / 1000)))], undefined, 60000);
    if (!Array.isArray(j) || !j.length) return;
    const plain = l => l.map(tk => tk.replace(/^(-?KX[A-Z0-9]+)PROT-/, '$1-')).sort().join(',');
    let held = new Set(); try { held = new Set(((o.held ? await o.held() : []) || []).map(x => plain(x.split(',')))); } catch (_) {}
    for (const s of j) {
      const k = s.book + '/' + s.id, same = held.has(plain(s.legs.map(x => (x.no ? '-' : '') + x.tk))), mine = F[k] && s.ts * 1000 >= F[k];
      if (s.me || !mine || !(s.sold > 0 && s.k > 0 && s.paid > 0)) continue;
      const L = s.legs.map(x => Object.assign(o.legText(s.book, x), { now: legNow(x, t) }));
      if (!L.every(named)) continue;
      let on = ''; if (!same) { try { on = (o.heldAlso && await o.heldAlso(s.legs.map(x => (x.no ? '-' : '') + x.tk), L)) || ''; } catch (_) {} if (!on) continue; }
      let score = []; try { score = (o.score ? await o.score(s.legs, s.ts) : []) || []; } catch (_) {}   // (each started game's score at that minute: gameScore.js)
      const share = s.left <= 0.01 * s.k ? 'All' : Math.min(99, Math.max(1, Math.round(100 * s.sold / s.k))) + '%', got = s.back / s.sold, cost = s.paid / s.k, cents = p => (100 * p).toFixed(p < 0.1 ? 1 : 0) + '¢';
      await o.tell(['out', k, s.t, s.ts].join('|'), { title: `${name(s.id)} cashed out ${usd(s.back)} of a parlay you have${on && ' on ' + on}`, topic: 'out' + s.id.slice(0, 8), url: '/?sport=parlays&bettor=' + encodeURIComponent(k),
        body: `${share} of ${usd(s.paid)} at ${xOf(s.k / s.paid)}. Paid ${cents(cost)} a contract, sold at ${cents(got)}: ${got >= cost ? '+' : '-'}${Math.abs(100 * (got / cost - 1)).toFixed(0)}%.\n` + (score.length ? score.join(' · ') + '\n' : '') + L.map(x => `${x.text} ${x.now}`).join(' · ').slice(0, 200) }, true);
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
  return { tick, view, copy, bothSides, liveOnes, follow, follows: () => Object.keys(F), scoreOf: k => S.scores[k] || null, scored: () => !!S.scored, S };
}
module.exports = { create };
