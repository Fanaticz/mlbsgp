// The owner's open Novig and ProphetX bets in the words of Whale Watcher's legs, so "You have $250 at 2.64x" is said on a parlay taken there too (Max, 1-1, of one he bet on Novig's own app:
// "Make sure this would get pickuped after a refresh"). Those two books have no account read: Pikkit has them, each leg as "ILL · Moneyline" with its game's two codes (ILL, WIS), or "over
// 54.5 rush yards" with its player. A whale's leg says "Illinois ML", by the names Kalshi or Polymarket give the teams, so the game is looked up by its codes among the ones a listed parlay is
// on (betGames.js). One not found, or that could be two games, says nothing: never a guess. Shown only, and for the alert when a bettor cashes out; nothing is priced or bet off it.
// create({ games }) -> { of(bets) }: [{ book, t, usd, pays, at, legs: [], n, alts: [["illinois ml|cbb|270102", ...] a leg] }], the keys as utils/mybets.js makes them (MYB.key).
'use strict';
const MYB = require('./public/utils/mybets.js');
const STAT = { pts: 'PTS', reb: 'REB', ast: 'AST', tpm: '3PM', pra: 'PRA', pr: 'PTS+REB', pa: 'PTS+AST', ra: 'REB+AST', stl: 'STL', blk: 'BLK', stk: 'STL+BLK', g: 'G', sog: 'SOG', TD: 'TD', td: 'TD', receptions: 'REC', rec: 'REC',
  'rec yards': 'REC YDS', yds: 'REC YDS', 'rush yards': 'RUSH YDS', ryds: 'RUSH YDS', 'pass yards': 'PASS YDS', pyds: 'PASS YDS', 'rush + rec yards': 'RUSH+REC YDS', rry: 'RUSH+REC YDS', 'pass TD': 'PASS TD', ptd: 'PASS TD',
  'pass att': 'PASS ATT', att: 'PASS ATT', completions: 'CMP', cmp: 'CMP', carries: 'CAR', car: 'CAR', 'longest reception': 'LONG REC', long: 'LONG REC' };
const DAY = 86400000, ET = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }).replace(/-/g, '');   // (both books date a game by the East's day)

// A game line of Pikkit's: { kind, per, team, side, line } or null. "ILL · Moneyline", "VAN +4.5 · Spread", "Over 157.5 · Total", "Over 20.5 · Team Total - SMU", "UNT -7.5 · 1st Half Spread"
function line(L) {
  const t = String(L.pick || L.text || ''), m = /^(.+?) · (.+)$/.exec(t); if (!m || /corner|champion|regular time/i.test(m[2])) return null;
  const q = /\b([1-4])(?:st|nd|rd|th) (Half|Quarter|Period)\b/i.exec(m[2]), per = q ? q[1] + { h: 'H', q: 'Q', p: 'P' }[q[2][0].toLowerCase()] + ' ' : '', ou = /^(over|under) ([\d.]+)$/i.exec(m[1]), sp = /^(.+) ([+-][\d.]+)$/.exec(m[1]);
  if (/\bteam total\b/i.test(m[2])) { const w = (/- (.+)$/.exec(m[2]) || [])[1]; return ou && w ? { kind: 'tt', per, team: w, side: ou[1][0].toLowerCase(), line: ou[2] } : null; }
  if (/\btotal\b/i.test(m[2])) return ou ? { kind: 'tot', per, side: ou[1][0].toLowerCase(), line: ou[2] } : null;
  if (/\b(spread|puck line)\b/i.test(m[2])) return sp ? { kind: 'sp', per, team: sp[1], line: sp[2] } : null;
  return !ou && !sp && /^(?:1st Half |2nd Half |[1-4]\w\w Quarter )?(moneyline|winner)\b/i.test(m[2]) ? { kind: 'ml', per, team: m[1] } : null;
}
const num = v => String(Math.abs(Number(v)));

function create(o) {
  // The games with these two codes from the day before the bet on: the nearest day's, on either book. Two leagues, or two pairs of teams, on that day: none
  function gamesOf(codes, lg, from, start) {
    const all = (o.games() || []).filter(G => G.ymd >= from && (!start || Math.abs(Date.parse(G.ymd.replace(/(....)(..)(..)/, '$1-$2-$3')) - Date.parse(start.replace(/(....)(..)(..)/, '$1-$2-$3'))) < 1.5 * DAY))
      .map(G => ({ G, at: o.same(G, codes) })).filter(x => x.at), own = all.filter(x => x.G.lg === lg), l = own.length ? own : all;
    if (!l.length) return [];
    const day = l.map(x => x.G.ymd).sort()[0], on = l.filter(x => x.G.ymd === day);
    return new Set(on.map(x => x.G.lg)).size > 1 ? [] : on;
  }
  function legOf(L, b, start) {
    const st = STAT[L.stat], who = L.who || L.pl;
    if (st && who && Number.isFinite(L.line) && !(L.codes || []).length) {   // a player's: the day has to be known
      if (!start) return [];
      return [MYB.key(`${who} ${L.side === 'under' ? 'U' + L.line : Math.floor(L.line) + 1 + '+'} ${st}`, b.lg, start.slice(2))];
    }
    const x = line(L), out = new Set(); if (!x || (L.codes || []).length !== 2) return [];
    for (const { G, at } of gamesOf(L.codes, b.lg, ET(b.at - DAY), start)) {
      const n = G.n, i = x.team === undefined ? -1 : L.codes.findIndex(c => c.toUpperCase() === x.team.toUpperCase()); if (x.team !== undefined && i < 0) continue;
      const nm = i < 0 ? '' : n[at[i]], a = x.kind === 'tot' ? (n[0] && n[1] ? `${n[0]}/${n[1]} ${x.per}${x.side}${num(x.line)}` : '') : !nm ? '' : x.kind === 'ml' ? `${nm} ${x.per}ML` : x.kind === 'sp' ? `${nm} ${x.per}${x.line[0]}${num(x.line)}` : `${nm} ${x.per}TT ${x.side}${num(x.line)}`;
      if (a) out.add(MYB.key(a, G.lg, G.ymd.slice(2)));
    }
    return [...out];
  }
  function of(bets) {
    return bets.filter(b => b && (b.book === 'novig' || b.book === 'prophetx') && !b.res && b.stake > 0 && (b.legs || []).length).map(b => {
      const one = b.outside !== 'not one game' && b.starts > 0 ? ET(b.starts) : '';
      // (n: how many legs it has in all. Pikkit's read keeps twelve at most, and names a lone leg of another game apart: dummy)
      return { book: b.book, t: b.id, usd: b.stake, pays: b.x > 1 ? b.stake * (b.xAll > 1 ? b.xAll : b.x) : null, at: b.at, legs: [], n: b.legs.length + (b.dummy ? 1 : 0) + (b.legs.length >= 12 ? 1 : 0), alts: b.legs.map(L => legOf(L, b, L.st > 0 ? ET(L.st) : one)) };
    });
  }
  return { of };
}
module.exports = { create, line };
