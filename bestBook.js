// The sportsbooks' prices off BestBook's API (Max, 12-24: "Let's add FVs into app though instead of using Pikkit"):
// what is shown under a leg as "other books (not in fair)", what the play rating and the book study read beside our
// fair, and the sportsbooks' price in a college game line's fair. It takes the place of Pikkit's read-ahead for the
// NBA, NFL, NHL, college basketball and football; Pikkit still brings the bets. No BESTBOOK_KEY: this is off, and
// Pikkit is read as before.
//
// Two halves in one file. On a worker thread (bestBookWorker.js): a game's lines are asked and made small there, since
// one game is 1 to 9 MB of JSON and the server must not wait on it. On the server: `client` keeps what came and answers
// for a player or a game in the shape Pikkit's reads have ({ lines, names, at }), so what reads them is unchanged.
//
// Read about BestBook's feed (docs and a day's look, 12-24):
// - a price has "since", when it last changed, and nothing says when a sportsbook was last heard from. A book that has
//   changed nothing on any game of a league for QUIET_MIN is left out: it may have stopped.
// - its Pinnacle is the signed-out page's, which its maker says runs behind the signed-in one.
// - an event's id can have the two teams the other way round from its away and home (neutral sites), so a moneyline's
//   side is read off the team its outcome names, never off the place.
'use strict';

// BestBook's id -> [the app's key for the book, the name shown]. Left out on purpose: the exchanges (the fair's own
// side), DK Predictions and FD Predicts (markets, not a book's line), Bally, betPARX and Unibet (BetRivers' own Kambi prices again: four
// of one price in an equal average), Bet105 (Pinnacle's lines again), and the pick'em and sweepstakes apps.
const BOOKS = { pin: ['pin', 'Pinny'], fd: ['fd', 'FD'], dk: ['dk', 'DK'], circa: ['circa', 'Circa'], mgm: ['mgm', 'MGM'], fan: ['fan', 'Fanatics'], tsb: ['score', 'theScore'],
  hr: ['hr', 'Hard Rock'], brs: ['br', 'BetRivers'], b365: ['365', '365'], bol: ['bol', 'BetOnline'], bov: ['bov', 'Bovada'] };
const NAMES = Object.fromEntries(Object.values(BOOKS));
const LEAGUES = new Set(['nba', 'nfl', 'nhl', 'cbb', 'cfb']);
// BestBook's market type -> the app's stat (server.js NV_PKL_STATS; the last line's are read here alone, Max, 12-29: "All odds we use")
const STATS = { player_points: 'pts', player_rebounds: 'reb', player_assists: 'ast', player_threes: 'tpm', player_points_rebounds_assists: 'pra', player_points_rebounds: 'pr',
  player_points_assists: 'pa', player_rebounds_assists: 'ra', player_rec_yds: 'yds', player_receptions: 'rec', player_tds: 'td', player_pass_yds: 'pyds', player_rush_yds: 'ryds',
  player_rush_attempts: 'car', player_pass_attempts: 'att', player_pass_completions: 'cmp', player_pass_tds: 'ptd', player_rush_rec_yds: 'rry',
  player_goals: 'g', player_shots_on_goal: 'sog', player_saves: 'sv',
  player_steals: 'stl', player_blocks: 'blk', player_blocked_shots: 'blk', player_steals_blocks: 'stk', player_double_double: 'dd', player_interceptions_thrown: 'int', player_longest_reception: 'long' };
// BestBook's period -> what the app's kinds start with
const PERIODS = { full: '', '1h': 'h1', '2h': 'h2', '1q': 'q1', '2q': 'q2', '3q': 'q3', '4q': 'q4' };
const TYPES = ['moneyline', 'spread', 'total', 'team_total'].concat(Object.keys(STATS));

// A game's answer made small: { players: { name: { stat: { line: { book: [q Over, q Under] } } } },
//   games: [[kind, team id or '', line, { book: [q Yes, q No] }]], newest: { book: the last change on any of its prices, ms } }.
// kind: over (Yes the Over), tt (the team's Over), cover (the team wins by over the line), each a half's or a quarter's
// too (h1over, q3cover: PERIODS), and win (the team wins). Only a book with both sides.
function shrink(d) {
  const players = {}, games = [], newest = {};
  for (const l of (d && d.lines) || []) {
    const by = {};
    for (const p of l.prices || []) {
      const b = BOOKS[p.book]; if (!b) continue;
      if (p.since > (newest[b[0]] || 0)) newest[b[0]] = p.since;
      const q = Number(p.prob); if (!(q > 0 && q < 1)) continue;
      (by[b[0]] || (by[b[0]] = []))[p.side === 'no' ? 1 : 0] = q;
    }
    let two = {}, n = 0;
    for (const [b, q] of Object.entries(by)) if (q[0] > 0 && q[1] > 0) { two[b] = q; n++; }
    if (!n) continue;
    const ln = Number(l.line), st = STATS[l.type], turned = () => Object.fromEntries(Object.entries(two).map(([b, q]) => [b, [q[1], q[0]]]));
    if (st) {
      if (l.period !== 'full' || l.line == null || !Number.isFinite(ln) || !l.player || !l.player.name) continue;
      const P = players[l.player.name] || (players[l.player.name] = {});
      (P[st] || (P[st] = {}))[ln] = two;
      continue;
    }
    // every quarter and half (Max, 12-29: "Quarter FV isn't coming in for other books"); a team's -0.5 is also its
    // winner where a tie loses (server.js nvHalfWin)
    const h = PERIODS[l.period];
    if (h === undefined) continue;
    if (l.type === 'total' && ln > 0) games.push([h + 'over', '', ln, two]);
    else if (l.type === 'team_total' && l.team && ln > 0) games.push([h + 'tt', l.team, ln, two]);
    else if (l.type === 'spread' && l.team && ln) {
      // "GB -8.5" Yes: GB wins by over 8.5. "GB +8.5" Yes: the other team does not.
      if (ln < 0) games.push([h + 'cover', l.team, -ln, two]);
      else { const o = (l.outcomes || []).find(x => x.side === 'no'), other = o && String(o.name).replace(/\s*[+-]?\d+(\.\d+)?$/, ''); if (other) games.push([h + 'cover', other, ln, turned()]); }
    } else if (l.type === 'moneyline' && !h) {
      const y = (l.outcomes || []).find(x => x.side === 'yes'); if (y && y.name) games.push(['win', String(y.name), 0, two]);
    }
  }
  return { players, games, newest };
}

// A game's players by the app's name for them: Map(norm -> stats). The feed can hold one man under two names, some books
// under each ("KC Concepcion" 18 books, "Kevin Concepcion" 4; "J Michael" and "JMichael Sturdivant", 12-24): joined. A
// book with two different prices on one line under the two names is on neither: they may be two men.
function byName(players, norm) {
  const out = new Map();
  for (const [n, st] of Object.entries(players)) {
    const k = norm(n), P = out.get(k) || {}, off = [];
    for (const [s, ls] of Object.entries(st)) for (const [ln, q] of Object.entries(ls)) {
      const at = (P[s] || (P[s] = {}))[ln] || (P[s][ln] = {});
      for (const [b, x] of Object.entries(q)) { if (at[b] && (at[b][0] !== x[0] || at[b][1] !== x[1])) off.push([at, b]); else at[b] = x; }
    }
    off.forEach(([at, b]) => delete at[b]);
    out.set(k, P);
  }
  return out;
}

// Is the feed's school ("Ohio State") the app's ("Ohio")? A school's name inside a longer school's is not it.
const MORE = /\b(st|tech|a and m|am|southern|northern|eastern|western|central|southeastern|southwestern|northwestern|north|south|east|west|international|christian|baptist|oh|fl|ohio|upstate|corpus|pan)\b/;
function sameSchool(name, names, cnorm) {
  const w = cnorm(name);
  let best = 0;
  for (const n of names || []) {
    if (!n.trim()) continue;
    if (n === w) return 100;
    const [a, b] = n.length > w.length ? [n, w] : [w, n];   // either may be the longer: "Miami" and "Miami Hurricanes"
    if (a.startsWith(b) && !MORE.test(a.slice(b.length - 1))) best = Math.max(best, 1);
  }
  return best;
}

// o: { url, key, log, norm(name), code(league, id), cnorm, want() -> [{ lg, at, G }], every (s), quietMin, showMin, worker (for a check) }
//   want: the games the boards have slips on; G (server.js nvPkGameOf's) for a game's line, null for a player's slip.
function client(o) {
  const EV = new Map();   // event id -> { id, lg, start, away, home, at, players: Map(norm -> stats), games, newest }
  const LAST = {};        // lg -> { book: its last change on any game read }
  const cache = new Map();
  let busy = false, said = '', saidAt = 0, holdTo = 0, w = null, seq = 0, list = [], t = null, t0 = null, okAt = 0;
  const say = m => { if (m !== said || Date.now() - saidAt > 3600e3) { said = m; saidAt = Date.now(); o.log('[bestbook] ' + m); } };
  const NEAR = 6 * 3600e3, far = 5 * 60e3;
  const waits = new Map();
  const ask = job => new Promise((ok, no) => {
    if (!w) {
      const { Worker } = require('worker_threads');
      w = new Worker(require('path').join(__dirname, 'bestBookWorker.js'), { workerData: { url: o.url, key: o.key } });
      w.unref();
      w.on('message', m => { const f = waits.get(m.id); if (f) { if (m.part) return f.part(m.part); waits.delete(m.id); f.ok(m); } });
      const gone = e => { const all = [...waits.values()]; waits.clear(); w = null; all.forEach(f => f.no(e instanceof Error ? e : new Error('the worker stopped'))); };
      w.on('error', gone); w.on('exit', gone);
    }
    const id = ++seq; waits.set(id, { ok, no, part: job.part }); w.postMessage({ id, op: job.op, ids: job.ids });
  });
  const teamsOf = (e, G) => {   // the event's team ids as G's names, or null where it is not G's game
    if (e.lg !== G.lg) return null;
    const out = {};
    if (['nba', 'nfl', 'nhl'].includes(e.lg)) { for (const x of [e.away, e.home]) out[x.id] = o.code(e.lg, x.id); }
    else {
      const f = (x, c) => sameSchool(x.name, G.tbl[c] && G.tbl[c].names, o.cnorm);
      const straight = Math.min(f(e.away, G.away), f(e.home, G.home)), turned = Math.min(f(e.away, G.home), f(e.home, G.away));
      if (!straight && !turned) return null;
      out[e.away.id] = straight >= turned ? G.away : G.home; out[e.home.id] = straight >= turned ? G.home : G.away;
    }
    const v = Object.values(out);
    return v.length === 2 && v.includes(G.away) && v.includes(G.home) ? out : null;
  };
  const find = (all, G, at) => {
    const hit = all.filter(e => (!at || Math.abs(e.start - at) < NEAR) && teamsOf(e, G));
    return hit.length === 1 ? hit[0] : null;   // two that fit: not guessed
  };
  const quiet = lg => { const now = Date.now(), L = LAST[lg] || {}; return new Set(Object.keys(L).filter(b => now - L[b] > o.quietMin * 60e3)); };
  const young = e => e && e.at && Date.now() - e.at < o.showMin * 60e3;
  const less = (q, off) => { if (!off.size) return q; const out = {}; for (const b of Object.keys(q)) if (!off.has(b)) out[b] = q[b]; return out; };

  async function round() {
    if (busy || Date.now() < holdTo) return;
    busy = true;
    try {
      const want = o.want();
      if (!want.length) return;
      const r = await ask({ op: 'events' });
      if (r.err) throw Object.assign(new Error(r.err), { status: r.status, wait: r.wait });
      if (r.live === false) { say('the feed says it is stale: nothing read till it is live'); return; }
      const now = Date.now();
      list = r.events.map(e => ({ id: e.id, lg: e.league, start: Date.parse(e.start || ''), away: e.away, home: e.home })).filter(e => LEAGUES.has(e.lg) && e.start > now && e.away && e.home);
      const ids = new Set();
      for (const x of want) {
        if (x.G) { const e = find(list, x.G, x.at); if (e) ids.add(e.id); }
        else for (const e of list) if (e.lg === x.lg && x.at && Math.abs(e.start - x.at) < 45 * 60e3) ids.add(e.id);
      }
      // a game in the next 8 hours every round; a later one every 5 minutes
      const by = new Map(list.map(e => [e.id, e]));
      const due = [...ids].filter(id => { const e = by.get(id), h = EV.get(id); return !h || e.start - now < 8 * 3600e3 || now - h.at > far - 5000; });
      let bad = 0, why = '';
      const a = due.length ? await ask({ op: 'lines', ids: due, part: p => {
        const e = by.get(p.ev);
        if (p.err) { bad++; why = p.err; return; }
        EV.set(p.ev, Object.assign({}, e, { at: Date.now(), players: byName(p.d.players, o.norm), games: p.d.games }));
        const L = LAST[e.lg] || (LAST[e.lg] = {});
        for (const [b, t] of Object.entries(p.d.newest)) if (t > (L[b] || 0)) L[b] = t;
      } }) : {};
      if (a.err) throw Object.assign(new Error(a.err), { status: a.status, wait: a.wait });
      for (const [id, e] of EV) if (e.start <= Date.now() || !ids.has(id) && Date.now() - e.at > o.showMin * 60e3) EV.delete(id);
      cache.clear();
      okAt = Date.now();
      const q = Object.keys(LAST).filter(lg => [...EV.values()].some(e => e.lg === lg)).map(lg => [lg, [...quiet(lg)]]).filter(x => x[1].length).map(([lg, b]) => lg + ' ' + b.sort().join(', '));
      say('on: ' + ids.size + ' games of the boards\' read' + (bad ? ', ' + bad + ' not answered (' + why + ')' : '') + (q.length ? '; quiet over ' + o.quietMin + ' min, left out: ' + q.join('; ') : ''));
    } catch (e) {
      // a refused key is not asked again for 10 minutes; a 429 waits as long as it says
      if (e.status === 401 || e.status === 403) holdTo = Date.now() + 600e3;
      else if (e.status === 429) holdTo = Date.now() + Math.min(600, Math.max(5, Number(e.wait) || 30)) * 1000;
      say('not read: ' + e.message + (e.status === 401 || e.status === 403 ? ' (check BESTBOOK_KEY and the subscription)' : ''));
    } finally { busy = false; }
  }
  return {
    // a player's lines in the league at that start: { lines: { stat: { line: { book: [q, q] } } }, names, at, src } or null
    player(lg, name, start) {
      const k = o.norm(name), key = 'p|' + lg + '|' + k + '|' + (Number(start) || 0);
      let e = cache.get(key);
      if (e === undefined) {
        const hit = [...EV.values()].filter(x => x.lg === lg && x.players.has(k) && (!(start > 0) || Math.abs(x.start - start) < NEAR));
        e = hit.length === 1 ? hit[0] : null;
        if (e) { const off = quiet(lg), lines = {}; for (const [st, ls] of Object.entries(e.players.get(k))) { lines[st] = {}; for (const [ln, q] of Object.entries(ls)) lines[st][ln] = less(q, off); } e = { lines, names: NAMES, at: e.at, lg, src: 'BestBook' }; }
        cache.set(key, e);
      }
      return young(e) ? e : null;
    },
    // a game's lines by the app's keys ("tt|SEA|21.5", "win|SEA|0" the home team's)
    game(G, start) {
      const key = 'g|' + G.lg + '|' + G.away + '@' + G.home + '|' + (Number(start) || 0);
      let e = cache.get(key);
      if (e === undefined) {
        const v = find([...EV.values()], G, Number(start) || 0), T = v && teamsOf(v, G);
        e = null;
        if (T) {
          const off = quiet(G.lg), lines = {};
          for (const [kind, id, ln, q0] of v.games) {
            let q = less(q0, off), tm = id ? T[id] : '';
            if (tm == null || (id && !tm)) continue;
            if (kind === 'win' && tm !== G.home) { q = Object.fromEntries(Object.entries(q).map(([b, x]) => [b, [x[1], x[0]]])); tm = G.home; }
            const lk = kind + '|' + tm + '|' + ln;
            lines[lk] = Object.assign(lines[lk] || {}, q);
          }
          e = { lines, names: NAMES, at: v.at, src: 'BestBook' };
        }
        cache.set(key, e);
      }
      return young(e) ? e : null;
    },
    size: () => EV.size,
    state: () => ({ on: true, games: EV.size, at: okAt || null, said }),
    round,
    start(first) { t0 = setTimeout(() => { round(); t = setInterval(round, o.every * 1000); t.unref(); }, first); t0.unref(); },
    stop() { clearTimeout(t0); clearInterval(t); if (w) w.terminate(); },
  };
}
module.exports = { BOOKS, NAMES, LEAGUES, STATS, TYPES, shrink, byName, sameSchool, client };
