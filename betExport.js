// A bet tracker's bets read into bets shaped as the server's ledger keeps them (server.js, nvLedgerImport, which
// decides what is saved: a Kalshi row is not, the account being read for those). Pikkit's own API (readPikkit)
// is the only reader now: the export file's CSV reader and the screenshot reader went on 12-9, their routes long
// retired (Max, 12-2: "I can export my bets. Can you make them save when I do?"; the sync replaced the file).
// legOf / legsOf read a pick's words; decimalOf, timeOf, resultOf, bookOf, leagueOf a field each.
//
// Nothing here knows the server: rows in, bets out.
//
// A bet: { xid, book, bookName, type, at, stake, x, res, pnl, settled, open, player, label, legs, lg,
//          closeX, ev, tags }   (res: 'won' | 'lost' | 'void' | undefined while it is open)
'use strict';

const flat = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// The ledger's name for a book ('kalshi', 'novig', 'polymarket', 'dk', 'prophetx' are the scanner's own).
function bookOf(name) {
  const f = flat(name);
  if (!f) return '';
  if (f.includes('kalshi')) return 'kalshi';
  if (f.includes('novig')) return 'novig';
  if (f.includes('polymarket')) return 'polymarket';
  if (f.includes('prophet')) return 'prophetx';
  if (f.includes('draftkings') || f === 'dk') return 'dk';
  return f.replace(/(sportsbook|sportsbetting|casino)$/, '').slice(0, 24) || f.slice(0, 24);
}
function leagueOf(league, sport) {
  const l = flat(String(league || '').split(/[|,;]/)[0]), s = flat(String(sport || '').split(/[|,;]/)[0]);
  if (l === 'nba') return 'nba';
  if (l === 'nfl') return 'nfl';
  if (l === 'nhl') return 'nhl';
  if (l === 'mlb') return 'mlb';
  if (l === 'wnba') return 'wnba';
  if (['ncaab', 'ncaam', 'ncaamb', 'cbb', 'collegebasketball', 'ncaabasketball', 'ncaambasketball'].includes(l)) return 'cbb';
  if (['ncaaf', 'ncaafb', 'cfb', 'collegefootball', 'ncaafootball'].includes(l)) return 'cfb';
  if (s === 'soccer' || ['epl', 'mls', 'laliga', 'seriea', 'bundesliga', 'ligue1', 'ucl', 'championsleague', 'premierleague'].includes(l)) return 'soccer';
  return l || s || 'other';
}
// A price as what $1 pays, stake included: "+177", "-110", "2.77", "277" (American, a whole number of 100 or more).
function decimalOf(v, decimal) {
  const t = String(v == null ? '' : v).trim().replace(/[−–]/g, '-').replace(/,/g, '');
  if (!t || !/^[+-]?\d*\.?\d+$/.test(t)) return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n === 0) return null;
  // (decimal: the file's prices are decimal throughout, as Pikkit's are: its "250" is 250x, not +250)
  const american = !decimal && (/^[+-]/.test(t) || (Number.isInteger(n) && Math.abs(n) >= 100));
  if (american) return Math.abs(n) < 100 ? null : n > 0 ? 1 + n / 100 : 1 + 100 / -n;
  return n > 1 ? n : null;
}
// A time as ms. With a zone (Z, GMT, +00:00) as written; without one, the device's (tz).
function timeOf(v, tz) {
  let t = String(v == null ? '' : v).trim();
  if (!t) return null;
  if (/^\d{10}$/.test(t)) return Number(t) * 1000;
  if (/^\d{13}$/.test(t)) return Number(t);
  const zoned = /(Z|GMT|UTC|[+-]\d{2}:?\d{2})\s*$/i.test(t);
  // 12/02/2026 18:03:22 (month first, as a US export writes it) and 2026-12-02 18:03:22
  let m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})[ ,T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?/i);
  let ms = null;
  if (m) { let h = Number(m[4]); if (m[7]) h = h % 12 + (/pm/i.test(m[7]) ? 12 : 0); ms = Date.UTC(+m[3], +m[1] - 1, +m[2], h, +m[5], +(m[6] || 0)); }
  else if ((m = t.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/))) ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  else if ((m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) ms = Date.UTC(+m[3], +m[1] - 1, +m[2], 12);
  else if ((m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/))) ms = Date.UTC(+m[1], +m[2] - 1, +m[3], 12);
  if (ms === null) { const d = Date.parse(t); return Number.isFinite(d) ? d : null; }
  if (zoned) { const z = t.match(/([+-])(\d{2}):?(\d{2})\s*$/); return z ? ms - (z[1] === '+' ? 1 : -1) * (Number(z[2]) * 60 + Number(z[3])) * 60000 : ms; }
  return ms + (Number.isFinite(tz) ? tz : 0) * 60000;
}
// won / lost / void, or '' for a bet still open. null: a status this does not know.
function resultOf(status, profit) {
  const f = flat(status);
  if (!f) return null;
  if (/pending|open|unsettled|active|live|placed|inprogress|notsettled/.test(f)) return '';
  if (/push|void|refund|cancel|draw|tie|noaction/.test(f)) return 'void';
  if (/halfwin|win|won/.test(f)) return 'won';
  if (/halfloss|loss|lost|lose/.test(f)) return 'lost';
  // sold before it settled: a win or a loss by what came back
  if (/cash|sold|closed|settled/.test(f)) return profit > 0 ? 'won' : profit < 0 ? 'lost' : profit === 0 ? 'void' : null;
  return null;
}

// A leg's stat, by the words a book or a tracker uses for it. The scanner's own short names for a player's NBA
// props (pts, reb, ast, tpm, pra, pr, pa, ra, stl, blk, stk, dd), which a slip on two boards is matched by.
const AND = '\\s*(?:\\+|&|and|,|\\s)\\s*';
const P = 'p(?:oin)?ts?', R = 'reb(?:ound)?s?', A = 'ast|assists?|asts';
const STATS = [
  [new RegExp(`\\b(?:${P})${AND}(?:${R})${AND}(?:${A})\\b|\\bpra\\b|\\bpts\\s*rebs?\\s*asts?\\b`, 'i'), 'pra'],
  [new RegExp(`\\b(?:${P})${AND}(?:${R})\\b`, 'i'), 'pr'],
  [new RegExp(`\\b(?:${P})${AND}(?:${A})\\b`, 'i'), 'pa'],
  [new RegExp(`\\b(?:${R})${AND}(?:${A})\\b`, 'i'), 'ra'],
  [/\b(?:steals?|stl)\s*(?:\+|&|and)\s*(?:blocks?|blk)s?\b|\bstocks\b/i, 'stk'],
  [/\b(?:made\s+)?(?:threes|three[\s-]*pointers?|three[\s-]*point(?:ers)?\s+field\s+goals?|3[\s-]*pointers?|3[\s-]*pt(?:rs?|s)?|3[\s-]*point(?:ers)?\s+field\s+goals?|3pm|3s)(?:\s+made)?\b/i, 'tpm'],
  [/\btriple[\s-]*double\b/i, 'triple-double'],
  [/\bdouble[\s-]*double\b/i, 'dd'],
  // (Pikkit's "Rec. Yards", with a period: 12-22, 221 bets' leg read as no stat)
  [/\b(?:rush(?:ing)?\s*(?:\+|&|and)\s*rec(?:eiving)?)\.?\s+y(?:ar)?ds\b/i, 'rush + rec yards'],
  [/\bpass(?:ing)?\s+y(?:ar)?ds\b/i, 'pass yards'],
  [/\brush(?:ing)?\s+y(?:ar)?ds\b/i, 'rush yards'],
  [/\brec(?:eiving)?\.?\s+y(?:ar)?ds\b/i, 'rec yards'],
  [/\bpass(?:ing)?\s+(?:tds?|touchdowns?)\b/i, 'pass TD'],
  [/\bpass(?:ing)?\s+att(?:empt)?s?\b/i, 'pass att'],
  [/\b(?:pass(?:ing)?\s+)?completions\b/i, 'completions'],
  [/\b(?:rush(?:ing)?\s+att(?:empt)?s?|carries)\b/i, 'carries'],
  [/\blong(?:est)?\.?\s+rec(?:eption)?s?\b\.?/i, 'longest reception'],   // (Pikkit's "Long Rec."; before receptions)
  [/\breceptions\b/i, 'receptions'],
  [/\b(?:anytime\s+)?(?:td|touchdowns?)(?:\s+scorer)?\b/i, 'TD'],
  [/\bshots\s+on\s+goal\b|\bsog\b/i, 'sog'],
  [/\bhits?\s*[+,]?\s*runs?\s*(?:\+|,|and|\s)\s*(?:and\s+)?rbis?\b/i, 'h+r+rbi'],
  [/\btotal\s+bases\b/i, 'tb'],
  [/\bhome\s+runs?\b/i, 'hr'],
  [/\b(?:pitcher\s+)?strikeouts\b/i, 'k'],
  [/\bpitcher\s+outs\b|\bouts\s+recorded\b/i, 'outs'],
  [/\bstolen\s+bases?\b/i, 'sb'],
  [/\bhits\s+allowed\b/i, 'hits allowed'],
  [/\brbis?\b/i, 'rbi'],
  [/\bsaves\b/i, 'saves'],
  // soccer's corners (Pikkit's "Under 4.5 · ALA Team Total Corners", 12-11): not a team's goals
  [/\bteam\s+total\s+corners\b/i, 'team total corners'],
  [/\b(?:total\s+)?corners\b/i, 'corners'],
  [/\bteam\s+total\b/i, 'team total'],
  [/\b(?:point\s+)?spread\b|\bhandicap\b|\bpuck\s+line\b|\brun\s+line\b/i, 'spread'],
  [/\bmoney\s*line\b|\bml\b|\bto\s+win\b/i, 'moneyline'],
  [/\bpoints?\b|\bpts\b/i, 'pts'],
  [/\brebounds?\b|\brebs?\b/i, 'reb'],
  [/\bassists?\b|\basts?\b/i, 'ast'],
  [/\bsteals?\b|\bstl\b/i, 'stl'],
  [/\bblocks?\b|\bblk\b/i, 'blk'],
  [/\bgoals?\b/i, 'g'],
  [/\bhits\b/i, 'hits'],
  [/\bruns\b/i, 'runs'],
  [/\btotals?\b/i, 'total'],
];
// How a leg is worded once read: "over 17.5 points".
const WORDS = { pts: 'points', reb: 'rebounds', ast: 'assists', tpm: 'threes', pra: 'PRA', pr: 'pts + reb', pa: 'pts + ast', ra: 'reb + ast', stl: 'steals', blk: 'blocks', stk: 'steals + blocks', dd: 'double-double',
  sog: 'shots on goal', g: 'goals', tb: 'total bases', hr: 'home runs', k: 'strikeouts', sb: 'stolen bases', rbi: 'RBIs', 'h+r+rbi': 'hits + runs + RBIs' };
const PLAYER_STATS = new Set(['pts', 'reb', 'ast', 'tpm', 'pra', 'pr', 'pa', 'ra', 'stl', 'blk', 'stk', 'dd',
  'rush + rec yards', 'pass yards', 'rush yards', 'rec yards', 'pass TD', 'pass att', 'completions', 'carries', 'receptions', 'longest reception', 'TD', 'sog', 'g',
  'h+r+rbi', 'tb', 'hr', 'k', 'outs', 'sb', 'hits allowed', 'rbi', 'saves', 'hits', 'runs', 'triple-double']);
// One leg's words as { text, player, team, game, stat, side, line }. Pikkit's export words a leg as its book
// does and puts the game after it with nothing between (seen in a real file, 12-2):
//   Novig       Over 17.5 Brandon Miller POINTS Charlotte Hornets @ Boston Celtics
//               home +8.5 Spread Orlando Magic @ Sacramento Kings · Milwaukee Bucks Moneyline Milwaukee Bucks @ ...
//   ProphetX    over 10.5 Julian Strawther Points Denver Nuggets at Oklahoma City Thunder
//   DraftKings  Under 4.5 Shai Gilgeous-Alexander Rebounds O/U PHO Suns @ OKC Thunder · 6+ Zion Williamson Rebounds ...
//   FanDuel     Jarrett Allen Over 8.5 Jarrett Allen - Rebounds Brooklyn Nets @ Cleveland Cavaliers
//   Fanatics    8+ Derik Queen - Rebounds New Orleans Pelicans at Atlanta Hawks
//   BetMGM      Over 2.5 James Wood (WAS): Total hits, runs and RBIs Washington Nationals at Miami Marlins
// and the tracker's own screen as "Over 17.5 · Brandon Miller Points". So: the side and the line wherever they
// are; the game is from the last " @ ", " at ", " vs " or " v " on, with the away team the words after the stat;
// the player is what is left before the stat.
function legOf(words) {
  const raw = String(words || '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  let rest = ' ' + raw + ' ', side = null, line = null, m, home = '';
  rest = rest.replace(/\(([^()]*?(?:@| vs\.? | v ))[^()]*\)/gi, ' ').replace(/\([A-Z]{2,4}\)/g, ' ');
  const seps = [...rest.matchAll(/\s(?:@|at|vs\.?|v)\s/gi)], sep = seps.length ? seps[seps.length - 1] : null;
  if (sep && sep.index > 4) { home = rest.slice(sep.index + sep[0].length).trim(); rest = rest.slice(0, sep.index) + ' '; }
  if ((m = rest.match(/\b(over|under)\s+(\d+(?:\.\d+)?)/i)) || (m = rest.match(/(?:^|\s)([ou])\s?(\d+(?:\.\d+)?)(?=\s|$)/i))) {
    side = /^o/i.test(m[1]) ? 'over' : 'under'; line = Number(m[2]);
  } else if ((m = rest.match(/(\d+(?:\.\d+)?)\s*\+(?=\s|$)/)) || (m = rest.match(/\b(\d+(?:\.\d+)?)\s+or\s+more\b/i))) {
    side = 'over'; line = Number(m[1]) - 0.5;   // "18+ points" is over 17.5
  } else if ((m = rest.match(/(?:^|\s)([+-]\d+(?:\.\d+)?)(?=\s|$)/))) {
    side = 'over'; line = Number(m[1]);          // a spread: the team's own number
  }
  if (m) rest = rest.slice(0, m.index) + ' ' + rest.slice(m.index + m[0].length);
  let stat = '', before = rest, after = '';
  for (const [re, key] of STATS) { const s = rest.match(re); if (s) { stat = key; before = rest.slice(0, s.index); after = rest.slice(s.index + s[0].length); break; } }
  if (stat === 'triple-double' && !side) { side = /\bno\b/i.test(before) ? 'under' : 'over'; before = before.replace(/\b(yes|no)\b/gi, ' '); }
  if (stat === 'dd') { if (!side || line === 0.5) side = side === 'under' || /\bno\b/i.test(before) ? 'under' : 'over'; line = null; before = before.replace(/\b(yes|no)\b/gi, ' '); }
  const clean = t => t.replace(/\b(yes|player|alt(?:ernate)?|total|made|live betting|o\/u|ou|will|to (?:score|record|get|have)(?: an?)?|record an?|in the game\??|incl\.? overtime)\b/gi, ' ').replace(/[·•|:;,()\[\]]/g, ' ').replace(/\s-\s|^\s*-\s*|\s*-\s*$/g, ' ').replace(/\s+/g, ' ').trim();
  // with the game on the end, the words after the stat are the away team; without it they may be the player's
  let who = clean(home ? before : before + ' ' + after);
  const half = who.split(' '), h = half.length / 2;
  if (half.length >= 4 && half.length % 2 === 0 && half.slice(0, h).join(' ').toLowerCase() === half.slice(h).join(' ').toLowerCase()) who = half.slice(0, h).join(' ');   // FanDuel names him twice
  let isPlayer = PLAYER_STATS.has(stat) && !!who;
  if (PLAYER_STATS.has(stat) && !who) { stat = /\btotal\b/i.test(raw) ? 'total' : stat; isPlayer = false; }   // "over 222.0 Total Points": the game's
  const away = home ? clean(after) : '', game = home ? (away ? away + ' @ ' : '') + home : '';
  // what is said of a leg: a player's as "over 17.5 points"; any other as written, without the game on its end
  let lead = raw;
  if (home) { lead = raw.slice(0, Math.max(0, raw.length - home.length)).replace(/\s(?:@|at|vs\.?|v)\s*$/i, '').trim(); const aw = after.replace(/\s+/g, ' ').trim(); if (aw && lead.toLowerCase().endsWith(aw.toLowerCase())) lead = lead.slice(0, lead.length - aw.length).trim(); }
  const said = !(isPlayer && side) ? lead : stat === 'dd' || stat === 'triple-double' ? (side === 'under' ? 'no ' : '') + (WORDS[stat] || stat) : line !== null ? `${side} ${line} ${WORDS[stat] || stat}` : lead;
  return { text: said.slice(0, 80), raw: raw.slice(0, 160), player: isPlayer ? who.slice(0, 60) : '', team: isPlayer ? '' : who.slice(0, 40), game: game.slice(0, 80),
    stat, side: side || 'over', line: Number.isFinite(line) ? line : null };
}
// A slip's legs out of its one cell: a line break, " | " or " + " between two legs with a number each, " / ", ";".
function legsOf(info) {
  const t = String(info || '').trim();
  if (!t) return [];
  let parts = t.split(/\s*(?:\r?\n|\s\|\s|\|\||;\s)\s*/).map(s => s.trim()).filter(Boolean);
  if (parts.length === 1 && /,\s/.test(t)) { const c = t.split(/,\s+/); if (c.length > 1 && c.every(s => /\d/.test(s))) parts = c; }
  if (parts.length === 1 && /\s\/\s/.test(t)) { const c = t.split(/\s\/\s/); if (c.every(s => /\d|moneyline|\bml\b/i.test(s))) parts = c; }
  return parts.slice(0, 12).map(legOf);
}

const clean = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();

// ---- Pikkit's own API ----
// Max, 12-3: "See if you can sync from Pikkit". The rows of Pikkit's /user/bets (server.js nvPikkitSync), read
// into bets shaped as readExport's, so the ledger keeps them by the export file's rules (nvLedgerImport). Seen
// 12-3 in a real answer: { _id (24 hex: a Mongo id, its first 8 the time Pikkit made it, in seconds), type
// ('parlay' | 'straight'), institution_id (the book), odds (decimal; a Novig parlay's what the slip pays,
// its fee in it), is_sgp, status ('PLACED' while open), amount, profit (null while open), picks: [{
// pick_name ("Over 14.5 · Terrence Shannon Points", "KC -1.5 · Spread", "Yes · Walker Kessler Double Double",
// "Over 0.5 · Rashee Rice TDs", "Over 19.5 · Jared McCain PRA (Points + Rebounds + Assists)"), pick_context
// (the teams, away first, as strings beside their logos; the start as { type: 'time' } before it starts, the
// score and clock after), linking_context { league, event, player, team, market, outcome } }] }.
//   readPikkit(rows, { books: { institution_id: name }, leagues: { league id: name } }) -> { bets, bad }
const PIKKIT_LEAGUES = { '5fc19b4e542917b3cedce72d': 'nba', '5fc19b66542917b3cedce72f': 'nfl' };
// A pick's words as legOf reads a line of the export file: the stat in the words it knows, and the game on the end.
function pikkitWords(p) {
  const name = clean(p && p.pick_name).replace(/\s*\([^()]*\)/g, '').replace(/\bTDs\b/g, 'TD').replace(/\bPass\s+Comp\.?(?=\s|$)/gi, 'Pass Completions').replace(/\bRush\s+Att\.?(?=\s|$)/gi, 'Rush Attempts');
  const ctx = Array.isArray(p && p.pick_context) ? p.pick_context : [];
  const teams = ctx.filter(c => c && c.type === 'string' && /^[A-Z][A-Z0-9]{1,3}$/.test(clean(c.value))).map(c => clean(c.value));
  return teams.length >= 2 ? name + ' ' + teams[0] + ' @ ' + teams[1] : name;
}
// (a college code may have a hyphen, a space or an &: "M-OH", "GA SO", "TA&M", "L-MD": 12-22. Not a word of the clock's.)
const PK_CODE = /^(?=.{2,6}$)[A-Z][A-Z0-9]*(?:[&' -][A-Z0-9]+)?$/, PK_NOCODE = /^(FINAL|LIVE|HALF|OT|SO|F|PPD|TBD|END|AM|PM|ET|CT|HT|FT|VS)$|\d(ST|ND|RD|TH)?$/;
// The two team codes Pikkit gives a pick's game ("BUFF", "UNT"), in its order, or undefined.
function pikkitCodes(p) {
  const ctx = Array.isArray(p && p.pick_context) ? p.pick_context : [];
  const teams = ctx.filter(c => c && c.type === 'string' && PK_CODE.test(clean(c.value)) && !PK_NOCODE.test(clean(c.value))).map(c => clean(c.value));
  return teams.length >= 2 ? teams.slice(0, 2) : undefined;
}
function pikkitStart(p) {
  const t = (Array.isArray(p && p.pick_context) ? p.pick_context : []).find(c => c && c.type === 'time');
  const ms = t ? Date.parse(t.value) : NaN;
  return Number.isFinite(ms) ? ms : null;
}
// A pick's own result as Pikkit shows it once its game is over (the same pick_context the bet tracker grades by,
// Fanaticz/bet-tracker-bot: "14 · DAL 101 - 99 MEM · FINAL 12/2", its leading number the leg's settled value):
// { v, hit, ctx } where the context says FINAL, else null. hit: over/under by the number; any other leg (a spread,
// a moneyline, a yes/no) by the pick's own status where Pikkit gives one, else null.
function pikkitLegGot(p, L) {
  const parts = Array.isArray(p && p.pick_context) ? p.pick_context : [];
  const ctx = parts.map(c => (c && c.type === 'string' && c.value ? String(c.value).replace(/\u00a0/g, ' ') : c && c.type === 'image' ? ' ' : '')).join('').replace(/ {2,}/g, ' ').trim();
  if (!/\bFINAL\b/i.test(ctx)) return null;
  const m = ctx.match(/^(-?\d+(?:\.\d+)?)\s*·/), v = m ? Number(m[1]) : null;
  const st = String((p && (p.result || p.status || p.outcome_status)) || '').toUpperCase();
  let hit = /^(WON|WIN|HIT)$/.test(st) ? true : /^(LOST|LOSS|LOSE|MISS)$/.test(st) ? false : null;
  if (hit === null && v !== null && Number.isFinite(Number(L.line)) && (L.side === 'over' || L.side === 'under')) hit = v === Number(L.line) ? null : L.side === 'over' ? v > Number(L.line) : v < Number(L.line);
  return { v, hit, ctx: ctx.slice(0, 120) };
}
// A slip's words: each leg's, with a player's last name before his where the slip has more than one.
const labelOf = (legs, who) => legs.map(L => (who.length > 1 && L.player ? L.player.split(' ').filter(w => !/^(jr|sr|ii|iii|iv|v)\.?$/i.test(w)).slice(-1)[0] + ' ' : '') + L.text).join(' · ');
// A bet kept with a receiving-yards leg not read ("Over 25.5 · Elic Ayomanor Rec. Yards WAS", no stat, until 12-22), put as
// readPikkit gives it now: the leg, the slip's player and its words. True where one was. (A sync reads a week back.)
function recAgain(b) {
  if (!b || !Array.isArray(b.legs)) return false;
  let n = 0;
  const legs = b.legs.map(L => {
    const m = L && !L.stat && String(L.text || '').match(/^(over|under) (\d+(?:\.\d+)?) · (.+? (?:Rush \+ )?Rec\. Yards)(?: ([A-Z]{2,4}))?$/i);
    if (!m) return L;
    const R = legOf(m[1] + ' ' + m[2] + ' ' + m[3] + ' ' + (m[4] || 'NFL') + ' @ NFL');
    if (!R.player || !R.stat) return L;
    n++;
    const o = Object.assign({}, L, { text: R.text, stat: R.stat, side: R.side, line: R.line, who: R.player });
    delete o.pick; delete o.codes;
    return o;
  });
  if (!n) return false;
  const P = legs.map(L => ({ text: L.text, player: L && PLAYER_STATS.has(L.stat) && L.who ? L.who : '' })), who = [...new Set(P.map(L => L.player).filter(Boolean))];
  b.legs = legs; b.player = who.join(' + ').slice(0, 80); b.label = labelOf(P, who).slice(0, 200);
  return true;
}
function readPikkit(rows, opts) {
  const books = (opts && opts.books) || {}, leagues = (opts && opts.leagues) || {};
  const bets = [], bad = [], seen = new Set();
  for (const r of Array.isArray(rows) ? rows : []) {
    const id = String((r && r._id) || '');
    if (!/^[0-9a-f]{24}$/.test(id)) { bad.push({ line: 0, why: 'a bet with no id' }); continue; }
    if (seen.has(id)) continue;
    seen.add(id);
    const stake = Number(r.amount), profit = r.profit === null || r.profit === undefined ? null : Number(r.profit);
    if (!(stake > 0)) { bad.push({ line: 0, why: 'no dollars bet (' + id + ')' }); continue; }
    const res = resultOf(r.status, profit);
    if (res === null) { bad.push({ line: 0, why: 'a status this does not know: ' + clean(r.status).slice(0, 40) }); continue; }
    const bookName = clean(books[r.institution_id] || ''), book = bookOf(bookName) || 'other';
    const picks0 = Array.isArray(r.picks) ? r.picks : [];
    // A dummy leg (Max, 12-8, a Novig SGP+ of Under 157.5 + Duke U 83.5 with OTT +2.5 from another game: "Map dummy
    // legs to main SGP after I refresh Pikkit"): Novig prices some same-game parlays only with a leg of another game
    // beside them. Two events, one with a single pick and the other with two or more: the single pick is the dummy.
    // It is left out of the legs, so the bet is the same-game parlay the tool found, and named in `dummy`; the
    // dollars, price and result stay the whole parlay's, the dummy's part included.
    const ev0 = picks0.map(p => (p && p.linking_context && p.linking_context.event) || '');
    const evN = ev0.reduce((m, e) => { m[e] = (m[e] || 0) + 1; return m; }, {}), evK = Object.keys(evN);
    const lone = picks0.length >= 3 && picks0.length <= 12 && evK.length === 2 && !evK.includes('') && evK.filter(e => evN[e] === 1).length === 1 ? evK.find(e => evN[e] === 1) : null;
    const picks = lone ? picks0.filter((p, i) => ev0[i] !== lone) : picks0;
    // (its own words, "GTWN · Winner": legOf reads no winner of a game, and gave "GTWN · Winner RID")
    const dummy = lone ? clean(String(picks0[ev0.indexOf(lone)].pick_name || '').replace(/\s*\([^()]*\)/g, '')).slice(0, 80) || 'another game' : undefined;
    const legs = picks.slice(0, 12).map(p => legOf(pikkitWords(p)));
    const legGot = picks.slice(0, 12).map((p, i) => pikkitLegGot(p, legs[i]));
    const who = [...new Set(legs.map(L => L.player).filter(Boolean))];
    const allProps = legs.length > 0 && legs.every(L => L.player);
    let x = Number(r.odds) > 1 ? Math.round(Number(r.odds) * 10000) / 10000 : null;
    if (!x && res === 'won' && profit > 0) x = Math.round((1 + profit / stake) * 10000) / 10000;
    const pnl = !res ? undefined : profit !== null && Number.isFinite(profit) ? Math.round(profit * 100) / 100 : res === 'won' ? (x ? Math.round((stake * x - stake) * 100) / 100 : null) : res === 'lost' ? -stake : 0;
    if (res === 'won' && pnl === null) { bad.push({ line: 0, why: 'won, with no profit and no price to pay it at (' + id + ')' }); continue; }
    const games = [...new Set(legs.map(L => L.game).filter(Boolean))];
    const starts = picks.map(pikkitStart).filter(Boolean);
    const lgId = picks.map(p => p && p.linking_context && p.linking_context.league).find(Boolean);
    // A same-game parlay (Max, 12-3: "all of the tools bets should be SGPs. if they aren't, i dont want them"):
    // Pikkit's own flag where it gives one, else two legs or more all on one event (or one game by the teams).
    const evs = [...new Set(picks.map(p => p && p.linking_context && p.linking_context.event).filter(Boolean))];
    const sgp = picks.length >= 2 && (!!lone || r.is_sgp === true || (r.is_sgp !== false && (evs.length === 1 && evs.length > 0 || (!evs.length && games.length === 1))));
    const label = labelOf(legs, who);
    // (is_sgp is true of a same-game part with other games beside it too, Novig's SGP+: each leg of such a bet carries its own game, start and league. Max, 1-2:
    // five legs over four games were shown as one game's)
    const apart = evs.length > 1 ? picks.slice(0, 12).map(p => { const c = pikkitCodes(p), id = p && p.linking_context && p.linking_context.league; return { game: c && c.join(' @ '), st: pikkitStart(p) || undefined, lg: leagueOf(leagues[id] || PIKKIT_LEAGUES[id] || '') || undefined }; }) : null;
    bets.push({ xid: book + '-' + id, src: 'pikkit', sgp, book, bookName: bookName.slice(0, 40), type: clean(r.type).slice(0, 30).toLowerCase(), at: parseInt(id.slice(0, 8), 16) * 1000,
      stake: Math.round(stake * 100) / 100, x, res: res || undefined, pnl, settled: res ? Date.now() : null, open: !res,
      // (an NFL slip's players with its game lines too: "Emmett Johnson", of 7+ carries with KC -1.5, Max 12-3)
      player: allProps || (who.length && leagueOf(leagues[lgId] || PIKKIT_LEAGUES[lgId] || '') === 'nfl') ? who.join(' + ').slice(0, 80) : '', label: label.slice(0, 200), game: games.length === 1 ? games[0] : '',
      // (pick, codes: a game line's own words and its game's two codes, as Pikkit has them, "UNT -12.5 · Spread" and
      // BUFF, UNT: the server matches a game-line bet to a board's slip by them, server.js nvGameLegs)
      legs: legs.map((L, i) => ({ text: L.text, stat: L.stat, side: L.side, line: L.line, p: null, who: L.player || L.team || undefined,
        pick: L.player ? undefined : clean(String((picks[i] || {}).pick_name || '')).replace(/\s*\([^()]*\)/g, '').slice(0, 80) || undefined, codes: L.player ? undefined : pikkitCodes(picks[i]), ...(apart && apart[i]) })),
      legSt: picks.slice(0, 12).map(p => pikkitStart(p) || 0),   // (each leg's own start, for a parlay across games)
      lg: leagueOf(leagues[lgId] || PIKKIT_LEAGUES[lgId] || ''), starts: starts.length ? Math.min(...starts) : null, last: !sgp && starts.length && Math.max(...starts) > Math.min(...starts) ? Math.max(...starts) : undefined, closeX: null,
      got: legGot.some(Boolean) ? legGot : undefined,
      dummy,
      ev: Number.isFinite(Number(r.ev)) && r.ev !== null ? Number(r.ev) : null, tags: Array.isArray(r.user_tags) && r.user_tags.length ? r.user_tags.join(', ').slice(0, 80) : undefined });
  }
  return { bets, bad };
}

module.exports = { PIKKIT_LEAGUES, legOf, legsOf, decimalOf, timeOf, resultOf, bookOf, leagueOf, readPikkit, recAgain };
