// A live FV for a parlay with a game on, for Big bets and its Copy bet (1-1, after Max's "I can take live bets"; he had seen only dashes on them). Shown only: no stake, buy, score, alert or
// board reads it, and it is not our pregame FV: it is what Kalshi's own market on each leg says this moment, its vig out (worst case, as every leg's), multiplied.
//   - Every leg still open is off one read of Kalshi, taken within KEEP_MS of the answer. The page drops it once it is SHOW_MS old: a live price a minute old is a wrong one.
//   - Legs still open must be in different games. Two in one game move together, and no board has a live correlation: no FV. A leg already settled as won is out of the product.
//   - A leg's market must be WIDE or tighter, and all the legs' bids multiplied within FAR of their asks: several wide ones, or a 2 cent leg, say nothing together.
//   - Kalshi's parlays only. Player protection pays in more cases than the plain bet: no FV, as before the games.
// One request every KEEP_MS at most, whoever is looking, of MOST legs, and none with nobody looking: Kalshi limits reads by address and the feeds need theirs. Refused: nothing is asked for PAUSE_MS.
// create({ get(tickers) -> a promise of markets, devig(po, pu) -> [p, 1-p] }).of(list) -> { at (ms), fv: { t: p }, why: { t: words } }. list: [{ t, lk: "KX..,-KX..", misses,
// over: the legs our recorder has settled }], the first ones first.
'use strict';
const KEEP_MS = 8000, SHOW_MS = 20000, PAUSE_MS = 10000, MOST = 150, WIDE = 0.05, FAR = 1.25;
// The game a leg is on, whatever the market: the day and the teams in its ticker ("26DEC31BALCIN"; some sports put the hour between). null: not a game (a title winner's market moves with every game of his).
const gameOf = tk => { const m = /^(\d\d[A-Z]{3}\d\d)(?:\d{4})?([A-Z][A-Z0-9]{3,})$/.exec(String(tk).split('-')[1] || ''); return m && m[1] + m[2]; };
const TWO = 'two of its legs are in one game, and they move together';
const num = v => { const x = Number(v); return v === undefined || v === null || v === '' || !Number.isFinite(x) ? null : x; };

// { p } or { why } of one parlay off the markets read (ticker -> Kalshi's market)
function price(c, M, devig) {
  if (c.misses) return { why: 'it pays with a leg missed' };
  const tk = String(c.lk || '').split(',').filter(Boolean);
  if (tk.length < 2) return { why: 'its legs are not read yet' };
  if (tk.some(t => /^-?KX[A-Z0-9]+PROT-/.test(t))) return { why: 'it has Kalshi\'s player protection, which pays in more cases than the plain bet' };
  const left = tk.map(t => t.replace(/^-/, '')).filter(t => !(c.over || []).includes(t)), games = new Set(); let p = 1, lo = 1, hi = 1;
  for (const x of tk) {
    const no = x[0] === '-', m = M.get(x.replace(/^-/, ''));
    if (!m && (c.won || []).includes(x.replace(/^-/, ''))) continue;   // (won already: the recorder has it, and it is not asked about)
    if (!m) return { why: !left.every(gameOf) ? 'a leg isn\'t on a single game, like crypto or a season bet' : new Set(left.map(gameOf)).size < left.length ? TWO : 'a leg\'s live price was not read' };
    if (m.result === 'yes' || m.result === 'no') { if ((m.result === 'yes') === no) return { why: 'a leg has lost' }; continue; }
    if (m.status !== 'active') return { why: 'a leg\'s market is closed just now' };
    const g = gameOf(m.ticker);
    if (!g) return { why: 'a leg isn\'t on a single game, like crypto or a season bet' };
    if (games.has(g)) return { why: TWO };
    games.add(g);
    let bid = num(m.yes_bid_dollars), ask = num(m.yes_ask_dollars);
    if (bid === null || ask === null) return { why: 'a leg\'s live price was not read' };
    if (no) [bid, ask] = [1 - ask, 1 - bid];
    if (!(bid >= 0 && ask > bid && ask <= 1) || ask - bid > WIDE + 1e-9) return { why: 'a leg\'s live price is too wide' };
    p *= devig(ask, 1 - bid)[0]; lo *= bid; hi *= ask;
  }
  if (!games.size) return { why: 'every leg is settled' };
  return p > 0 && p < 1 && lo > 0 && hi / lo <= FAR ? { p } : { why: 'its legs\' live prices are too wide together' };
}

function create(o) {
  const now = o.now || Date.now, S = { at: 0, M: new Map(), stop: 0, reading: null, n: 0 };
  async function read(list) {
    const want = new Set();
    for (const c of list) {
      const tk = c.misses ? [] : String(c.lk || '').split(',').filter(Boolean).map(t => t.replace(/^-/, ''));
      if (!tk.length || tk.some(t => /^KX[A-Z0-9]+PROT-/.test(t) || !gameOf(t))) continue;
      const left = tk.filter(t => !(c.over || []).includes(t)).map(gameOf);
      if (new Set(left).size < left.length) continue;   // (two of one game: no FV whatever the prices say)
      const more = tk.filter(t => !want.has(t)); if (want.size + more.length > MOST) continue;
      for (const t of more) want.add(t);
    }
    if (!want.size) return;
    const at = now();   // (from when it was asked: never said younger than it is)
    S.n++;
    try { const l = await o.get([...want]); S.M = new Map(l.map(m => [m.ticker, m])); S.at = at; } catch (e) { S.stop = now() + PAUSE_MS; if (o.log) o.log('live prices not read: ' + e.message); }
  }
  async function of(list) {
    if (now() - S.at >= KEEP_MS && now() >= S.stop) await (S.reading || (S.reading = read(list).finally(() => { S.reading = null; })));
    const out = { at: S.at, now: now(), good: SHOW_MS, fv: {}, why: {} }, old = now() - S.at > SHOW_MS;
    for (const c of list) { const r = old ? { why: 'Kalshi\'s live prices are not being read' } : price(c, S.M, o.devig); if (r.p) out.fv[c.t] = Number(r.p.toPrecision(5)); else out.why[c.t] = r.why; }
    return out;
  }
  return { of, S };
}
module.exports = { create, price, gameOf };
