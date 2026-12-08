// The bets of an export file (Max, 12-2: "I can export my bets. Can you make them save when I do? Make sure to
// not double count Kalshi"). A bet tracker's export (Pikkit's "Export bets": one CSV row a bet, every linked
// book in the one file) read into bets shaped as the server's ledger keeps them (server.js, nvLedgerImport,
// which decides what is saved: a Kalshi row is not, the account being read for those).
//
// Nothing here knows the server: text in, bets out. scripts/bet_export_check.js runs it on sample files.
//
//   readExport(text, { tz })  ->  { columns, bets: [...], bad: [{ line, why }] }
//
// tz: minutes to add to a time written with no zone to get UTC (the browser's getTimezoneOffset()).
// A bet: { xid, book, bookName, type, at, stake, x, res, pnl, settled, open, player, label, legs, lg,
//          closeX, ev, tags }   (res: 'won' | 'lost' | 'void' | undefined while it is open)
'use strict';

// One CSV text as rows of cells: quoted cells, "" for a quote inside one, line breaks inside quotes. The
// separator is the header line's: comma, semicolon or tab.
function parseCsv(text) {
  const s = String(text || '').replace(/^﻿/, '');
  const first = s.slice(0, s.search(/\r|\n|$/));
  const count = c => first.split(c).length - 1;
  const sep = count('\t') > count(',') && count('\t') >= count(';') ? '\t' : count(';') > count(',') ? ';' : ',';
  const rows = [];
  let row = [], cell = '', q = false, any = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"' && cell.trim() === '') { q = true; cell = ''; any = true; }
    else if (c === sep) { row.push(cell); cell = ''; any = true; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      if (any || cell !== '') { row.push(cell); rows.push(row); }
      row = []; cell = ''; any = false;
    } else cell += c;
  }
  if (any || cell !== '') { row.push(cell); rows.push(row); }
  return rows;
}

// The columns a bet is read from, each by the names an export gives it (letters and digits only, lower case).
const COLS = {
  id: ['betid', 'id', 'betslipid', 'ticketid', 'ticket', 'uuid'],
  book: ['sportsbook', 'book', 'bookmaker', 'site', 'operator', 'sportsbookname'],
  type: ['type', 'bettype', 'wagertype'],
  status: ['status', 'result', 'outcome', 'betstatus'],
  odds: ['odds', 'price', 'placedodds', 'oddsdecimal', 'decimalodds', 'americanodds', 'oddsamerican'],
  close: ['closingline', 'closingodds', 'close', 'closingprice'],
  ev: ['ev', 'expectedvalue'],
  amount: ['amount', 'stake', 'wager', 'risk', 'betamount', 'wageramount', 'riskamount'],
  profit: ['profit', 'pnl', 'net', 'netprofit', 'profitloss', 'winloss'],
  payout: ['payout', 'return', 'returns', 'topay', 'towin'],
  placedIso: ['timeplacediso', 'placedatiso', 'dateplacediso'],
  placed: ['timeplaced', 'placed', 'placedat', 'dateplaced', 'date', 'time', 'createdat', 'betdate'],
  settledIso: ['timesettlediso', 'settledatiso'],
  settled: ['timesettled', 'settled', 'settledat', 'datesettled'],
  info: ['betinfo', 'info', 'description', 'bet', 'selection', 'selections', 'details', 'betdescription', 'legs', 'event'],
  tags: ['tags', 'tag'],
  sport: ['sports', 'sport'],
  league: ['leagues', 'league'],
};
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
const moneyOf = v => { const t = String(v == null ? '' : v).trim().replace(/[−–]/g, '-').replace(/[$,\s]/g, '').replace(/^\((.*)\)$/, '-$1'); const n = Number(t); return t && Number.isFinite(n) ? n : null; };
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
  [/\b(?:rush(?:ing)?\s*(?:\+|&|and)\s*rec(?:eiving)?)\s+y(?:ar)?ds\b/i, 'rush + rec yards'],
  [/\bpass(?:ing)?\s+y(?:ar)?ds\b/i, 'pass yards'],
  [/\brush(?:ing)?\s+y(?:ar)?ds\b/i, 'rush yards'],
  [/\brec(?:eiving)?\s+y(?:ar)?ds\b/i, 'rec yards'],
  [/\bpass(?:ing)?\s+(?:tds?|touchdowns?)\b/i, 'pass TD'],
  [/\bpass(?:ing)?\s+att(?:empt)?s?\b/i, 'pass att'],
  [/\b(?:pass(?:ing)?\s+)?completions\b/i, 'completions'],
  [/\b(?:rush(?:ing)?\s+att(?:empt)?s?|carries)\b/i, 'carries'],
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
  'rush + rec yards', 'pass yards', 'rush yards', 'rec yards', 'pass TD', 'pass att', 'completions', 'carries', 'receptions', 'TD', 'sog', 'g',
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

function readExport(text, opts) {
  const tz = opts && Number.isFinite(Number(opts.tz)) ? Number(opts.tz) : 0;
  const rows = parseCsv(text), bad = [];
  if (rows.length < 2) return { columns: [], bets: [], bad: [{ line: 1, why: rows.length ? 'no bet under the header row' : 'the file is empty' }] };
  const head = rows[0].map(flat), col = {};
  for (const [k, names] of Object.entries(COLS)) { const i = names.map(n => head.indexOf(n)).find(i => i >= 0); if (i !== undefined) col[k] = i; }
  if (col.amount === undefined || (col.info === undefined && col.book === undefined)) {
    return { columns: rows[0], bets: [], bad: [{ line: 1, why: 'not a bet export: no column for the dollars bet' + (col.info === undefined ? ', none for the bet itself' : '') + ' (its columns: ' + rows[0].join(', ').slice(0, 300) + ')' }] };
  }
  const bets = [], seen = new Set();
  // A file's prices are decimal ("2.05", and "250" for 250x) unless one of them carries a sign.
  const decimal = col.odds === undefined || !rows.slice(1).some(r => /^\s*[+-]\d/.test(String(r[col.odds] || '')));
  rows.slice(1).forEach((r, n) => {
    const get = k => (col[k] === undefined ? '' : String(r[col[k]] == null ? '' : r[col[k]]).trim());
    if (r.every(c => !String(c || '').trim())) return;
    const line = n + 2, stake = moneyOf(get('amount'));
    if (!(stake > 0)) return bad.push({ line, why: 'no dollars bet (' + (get('amount') || 'empty') + ')' });
    const profit = moneyOf(get('profit')), payout = moneyOf(get('payout'));
    const res = resultOf(get('status'), profit);
    if (res === null && get('status')) return bad.push({ line, why: 'a status this does not know: ' + get('status').slice(0, 40) });
    const at = timeOf(get('placedIso'), 0) || timeOf(get('placed'), tz);
    if (!at) return bad.push({ line, why: 'no time placed (' + (get('placed') || 'empty').slice(0, 40) + ')' });
    let x = decimalOf(get('odds'), decimal);
    // a won bet with no price: what it paid says it
    if (!x && res === 'won' && profit > 0) x = Math.round((1 + profit / stake) * 10000) / 10000;
    if (!x && payout > stake && res !== 'lost') x = Math.round(payout / stake * 10000) / 10000;
    const info = get('info'), legs = legsOf(info), bookName = get('book'), book = bookOf(bookName) || 'other';
    const who = [...new Set(legs.map(L => L.player).filter(Boolean))];
    const allProps = legs.length > 0 && legs.every(L => L.player);
    // The file's own id for the bet, else one made of what the bet is: the same row read twice is the same bet.
    let xid = get('id').replace(/[^\w.:-]/g, '').slice(0, 80);
    if (xid) xid = book + '-' + xid;
    else xid = 'h' + require('crypto').createHash('sha1').update([book, at, stake, get('odds'), info].join('|')).digest('hex').slice(0, 20);
    if (seen.has(xid)) return bad.push({ line, why: 'the same bet as an earlier row (' + xid.slice(0, 24) + ')' });
    seen.add(xid);
    const settled = res ? timeOf(get('settledIso'), 0) || timeOf(get('settled'), tz) || null : null;
    // dollars won or lost: the file's own, else from the price
    const pnl = !res ? undefined : profit !== null ? Math.round(profit * 100) / 100 : res === 'won' ? (x ? Math.round((stake * x - stake) * 100) / 100 : null) : res === 'lost' ? -stake : 0;
    if (res === 'won' && pnl === null) return bad.push({ line, why: 'won, with no profit and no price to pay it at' });
    if (x) x = Math.round(x * 10000) / 10000;
    const games = [...new Set(legs.map(L => L.game).filter(Boolean))];
    // one player's slip is named by its legs alone ("over 17.5 points · over 2.5 threes"); two players' legs each say whose
    const label = legs.length ? legs.map(L => (who.length > 1 && L.player ? L.player.split(' ').filter(w => !/^(jr|sr|ii|iii|iv|v)\.?$/i.test(w)).slice(-1)[0] + ' ' : '') + L.text).join(' · ') : info.replace(/\s+/g, ' ');
    bets.push({ xid, book, bookName: bookName.slice(0, 40), type: get('type').slice(0, 30).toLowerCase(), at, stake: Math.round(stake * 100) / 100, x: x || null,
      res: res || undefined, pnl, settled, open: !res,
      // (an NFL slip's players with its game lines too: "Emmett Johnson", of 7+ carries with KC -1.5, Max 12-3)
      player: allProps || (who.length && leagueOf(leagues[lgId] || PIKKIT_LEAGUES[lgId] || '') === 'nfl') ? who.join(' + ').slice(0, 80) : '', label: label.slice(0, 200), game: games.length === 1 ? games[0] : '',
      legs: legs.map(L => ({ text: L.text, stat: L.stat, side: L.side, line: L.line, p: null, who: L.player || L.team || undefined })),
      lg: leagueOf(get('league'), get('sport')), closeX: decimalOf(get('close'), decimal), ev: moneyOf(get('ev')), tags: get('tags').trim().slice(0, 80) || undefined });
  });
  return { columns: rows[0], bets, bad };
}

// ---- A tracker's picture of bets ----
// Max, 12-2: "My file is a picture, not a pdf". The tracker's export is a long picture of bet cards, not a file
// of rows: the server has it read a piece at a time (server.js nvPictureCards), and what was read comes here as
// pictures -> pieces, top to bottom -> cards { title, status, amount, odds, legs: [{ pick, what, game, when }],
// cut, book, league }. A card has no id, no time it was made and (as far as the picture shows) no book, so a
// bet is known by what it is: its game day, its legs, its dollars and its price.
const clean = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
// "+177" / "-120" / "EVEN" / "2.77x" -> the decimal price
function oddsOf(v) {
  const t = clean(v).replace(/[−–]/g, '-').replace(/,/g, '');
  if (/^even$/i.test(t)) return 2;
  let m = t.match(/^([+-])\s*(\d+(?:\.\d+)?)$/);
  if (m) { const n = Number(m[2]); return n >= 100 ? Math.round((m[1] === '+' ? 1 + n / 100 : 1 + 100 / n) * 10000) / 10000 : null; }
  m = t.match(/^(\d+(?:\.\d+)?)\s*x?$/i);
  if (!m) return null;
  const n = Number(m[1]);
  if (/\./.test(m[1]) || /x$/i.test(t)) return n > 1 ? Math.round(n * 10000) / 10000 : null;
  return n >= 100 ? 1 + n / 100 : null;
}
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// "6:30 PM" / "Dec 3 · 7:00 PM" / "Tomorrow 7:00 PM" -> when the game starts (ms), by the device's clock
// (tz: its minutes behind UTC). A time with no day is today's; in the small hours, last evening's.
function startOf(when, tz, now) {
  const t = clean(when), m = t.match(/(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?/i);
  if (!m) return null;
  let h = Number(m[1]) % 12; if (/p/i.test(m[3])) h += 12;
  const min = Number(m[2] || 0), off = (Number.isFinite(tz) ? tz : 0) * 60000, L = new Date(now - off);   // the device's wall clock, in the UTC fields
  let y = L.getUTCFullYear(), mo = L.getUTCMonth(), d = L.getUTCDate();
  const md = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/i), sl = t.match(/\b(\d{1,2})\/(\d{1,2})\b/);
  if (md || sl) {
    mo = md ? MONTHS.indexOf(md[1].toLowerCase()) : Number(sl[1]) - 1; d = md ? Number(md[2]) : Number(sl[2]);
    // the year that puts the day nearest now
    const near = [y - 1, y, y + 1].map(Y => Date.UTC(Y, mo, d, h, min)).sort((a, b) => Math.abs(a - L.getTime()) - Math.abs(b - L.getTime()))[0];
    return near + off;
  }
  if (/tomorrow/i.test(t)) d += 1;
  else if (/yesterday/i.test(t)) d -= 1;
  else if (!/today|tonight/i.test(t) && L.getUTCHours() < 5 && h >= 10) d -= 1;
  return Date.UTC(y, mo, d, h, min) + off;
}
function cardOf(c) {
  c = c && typeof c === 'object' ? c : {};
  const title = clean(c.title), status = clean(c.status), amount = clean(c.amount), odds = clean(c.odds);
  const stake = /^\$?[\d,]+(?:\.\d+)?$/.test(amount.replace(/\s/g, '')) ? moneyOf(amount) : null;
  const x = oddsOf(odds);
  const legs = (Array.isArray(c.legs) ? c.legs : []).map(L => {
    L = L && typeof L === 'object' ? L : {};
    const raw = (clean(L.pick) + ' ' + clean(L.what)).trim(), teams = clean(L.game).split(/\s+(?:-|–|—|@|at|vs\.?|v)\s+/i).map(clean).filter(Boolean);
    return Object.assign(legOf(raw), { raw, away: teams[0] || '', home: teams[1] || '', when: clean(L.when) });
  }).filter(L => L.raw);
  const n = Number((title.match(/(\d+)\s*-?\s*(?:leg|pick)/i) || [])[1]) || 0;
  const cut = /top/i.test(c.cut) ? 'top' : /bottom/i.test(c.cut) || (n && legs.length < n) || !legs.length ? 'bottom' : '';
  let why = '';
  if (!cut) why = !(stake > 0) ? 'no dollars bet (' + (amount || 'empty') + ')' : !(x > 1) ? 'no price (' + (odds || 'empty') + ')' : n && legs.length > n ? 'more legs than its title says' : '';
  const games = [...new Set(legs.map(L => (L.away && L.home ? L.away + ' @ ' + L.home : '')).filter(Boolean))];
  const key = [stake === null ? amount : stake.toFixed(2), flat(odds), legs.map(L => flat(L.raw)).sort().join(';'), games.map(flat).sort().join(';')].join('|');
  return { title, status, amount, odds, stake, x, legs, games, cut, why, whole: !cut && !why, key, book: clean(c.book), league: clean(c.league) };
}
// The cards of one picture, each once. Pieces overlap by half, so a card is read in two of them: the next
// piece's whole cards begin where the last one's end, and are laid over them at the shift that agrees most.
function cardsOfPicture(tiles) {
  const lists = (Array.isArray(tiles) ? tiles : []).map(t => (Array.isArray(t) ? t : []).map(cardOf));
  const seq = [], bad = [], twice = [];
  let prev = [], cut = 0;
  lists.forEach((list, ti) => {
    list.forEach((c, i) => {
      if (c.whole) return;
      const edge = c.cut === 'top' ? i === 0 : c.cut === 'bottom' ? i === list.length - 1 : false;
      // cut off by the picture itself (its first or last piece), not by a piece the next one covers
      if (edge && ((c.cut === 'top' && ti === 0) || (c.cut === 'bottom' && ti === lists.length - 1))) cut++;
      else if (!edge) bad.push({ line: ti + 1, why: (c.why || 'a card read in part') + ': ' + [c.title, c.amount, c.odds].filter(Boolean).join(' ').slice(0, 80) });
    });
    const whole = list.filter(c => c.whole);
    let best = { d: prev.length, hits: 0 };
    for (let d = 0; d < prev.length; d++) {
      let hits = 0;
      for (let j = 0; d + j < prev.length && j < whole.length; j++) if (prev[d + j].key === whole[j].key) hits++;
      if (hits > best.hits) best = { d, hits };
    }
    const over = Math.min(prev.length - best.d, whole.length);
    for (let j = 0; j < over; j++) if (prev[best.d + j].key !== whole[j].key) twice.push({ a: prev[best.d + j], b: whole[j] });
    let add = whole.slice(over);
    // no shift agrees (a piece read badly): still no card twice, by what each is
    if (!best.hits && prev.length) { const pool = prev.map(c => c.key); add = whole.filter(c => { const i = pool.indexOf(c.key); if (i >= 0) pool.splice(i, 1); return i < 0; }); }
    seq.push(...add);
    if (whole.length) prev = whole;
  });
  return { cards: seq, cut, bad, twice };
}
// The bets of the pictures. Two pictures may show the same bets (the list sent again, a second screen of it):
// a bet is counted as many times as the picture that shows it most does.
function readPicture(pictures, opts) {
  const tz = opts && Number.isFinite(Number(opts.tz)) ? Number(opts.tz) : 0, now = (opts && opts.now) || Date.now();
  const kinds = new Map(), bad = [], twice = [];
  let cut = 0, cards = 0;
  (Array.isArray(pictures) ? pictures : []).forEach((tiles, pi) => {
    const got = cardsOfPicture(tiles), mine = new Map();
    cut += got.cut; cards += got.cards.length;
    got.bad.forEach(b => bad.push({ line: b.line, why: (pictures.length > 1 ? 'picture ' + (pi + 1) + ', ' : '') + 'piece ' + b.line + ': ' + b.why }));
    got.twice.forEach(t => twice.push([t.a, t.b].map(c => [c.amount, c.odds, c.legs.map(L => L.raw).join(' / ')].join(' ').slice(0, 120))));
    for (const c of got.cards) { const k = mine.get(c.key) || mine.set(c.key, { c, n: 0 }).get(c.key); k.n++; }
    for (const [key, k] of mine) { const had = kinds.get(key); if (!had || k.n > had.n) kinds.set(key, k); }
  });
  const bets = [];
  for (const [key, { c, n }] of kinds) {
    const starts = c.legs.map(L => startOf(L.when, tz, now)).filter(Boolean).sort((a, b) => a - b)[0] || null;
    const day = new Date((starts || now) - tz * 60000).toISOString().slice(0, 10);
    const who = [...new Set(c.legs.map(L => L.player).filter(Boolean))], allProps = c.legs.every(L => L.player);
    const label = c.legs.map(L => (who.length > 1 && L.player ? L.player.split(' ').filter(w => !/^(jr|sr|ii|iii|iv|v)\.?$/i.test(w)).slice(-1)[0] + ' ' : '') + L.text).join(' · ');
    const st = c.status, res = /open|pending|live|progress|upcoming/i.test(st) ? undefined : /\b(lost|loss|lose)\b/i.test(st) ? 'lost' : /\b(won|win)\b/i.test(st) ? 'won' : /push|void|refund|cancel/i.test(st) ? 'void' : undefined;
    const book = bookOf(c.book) || 'pikkit', hash = require('crypto').createHash('sha1').update(day + '|' + key).digest('hex').slice(0, 18);
    for (let i = 1; i <= n; i++) {
      bets.push({ xid: 'pk' + hash + '-' + i, book, bookName: c.book ? c.book.slice(0, 40) : 'Pikkit (book not shown)', type: c.title.slice(0, 30).toLowerCase(), at: starts ? Math.min(now, starts - 60000) : now, stake: Math.round(c.stake * 100) / 100, x: c.x,
        res, pnl: !res ? undefined : res === 'won' ? Math.round(c.stake * (c.x - 1) * 100) / 100 : res === 'lost' ? -c.stake : 0, settled: res ? now : null, open: !res, starts,
        // (an NFL slip's players with its game lines too: "Emmett Johnson", of 7+ carries with KC -1.5, Max 12-3)
      player: allProps || (who.length && leagueOf(leagues[lgId] || PIKKIT_LEAGUES[lgId] || '') === 'nfl') ? who.join(' + ').slice(0, 80) : '', label: label.slice(0, 200), game: c.games.length === 1 ? c.games[0] : '',
        legs: c.legs.map(L => ({ text: L.text, stat: L.stat, side: L.side, line: L.line, p: null, who: L.player || L.team || undefined })),
        lg: leagueOf(c.league, '') });
    }
  }
  return { cards, bets: bets.sort((a, b) => (a.starts || 0) - (b.starts || 0)), cut, bad, twice };
}

// ---- Pikkit's own API ----
// Max, 12-3: "See if you can sync from Pikkit". The rows of Pikkit's /user/bets (server.js nvPikkitSync), read
// into bets shaped as readExport's, so the ledger keeps them by the export file's rules (nvLedgerImport). Seen
// 12-3 in a real answer: { _id (24 hex: a Mongo id, its first 8 the time Pikkit made it, in seconds), type
// ('parlay' | 'straight'), institution_id (the book), odds (decimal; a Novig parlay's before its parlay fee, as
// the export file's), is_sgp, status ('PLACED' while open), amount, profit (null while open), picks: [{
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
    const dummy = lone ? clean(legOf(pikkitWords(picks0[ev0.indexOf(lone)])).text || '').slice(0, 80) || 'another game' : undefined;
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
    const label = legs.map(L => (who.length > 1 && L.player ? L.player.split(' ').filter(w => !/^(jr|sr|ii|iii|iv|v)\.?$/i.test(w)).slice(-1)[0] + ' ' : '') + L.text).join(' · ');
    bets.push({ xid: book + '-' + id, src: 'pikkit', sgp, book, bookName: bookName.slice(0, 40), type: clean(r.type).slice(0, 30).toLowerCase(), at: parseInt(id.slice(0, 8), 16) * 1000,
      stake: Math.round(stake * 100) / 100, x, res: res || undefined, pnl, settled: res ? Date.now() : null, open: !res,
      // (an NFL slip's players with its game lines too: "Emmett Johnson", of 7+ carries with KC -1.5, Max 12-3)
      player: allProps || (who.length && leagueOf(leagues[lgId] || PIKKIT_LEAGUES[lgId] || '') === 'nfl') ? who.join(' + ').slice(0, 80) : '', label: label.slice(0, 200), game: games.length === 1 ? games[0] : '',
      legs: legs.map(L => ({ text: L.text, stat: L.stat, side: L.side, line: L.line, p: null, who: L.player || L.team || undefined })),
      lg: leagueOf(leagues[lgId] || PIKKIT_LEAGUES[lgId] || ''), starts: starts.length ? Math.min(...starts) : null, closeX: null,
      got: legGot.some(Boolean) ? legGot : undefined,
      dummy,
      ev: Number.isFinite(Number(r.ev)) && r.ev !== null ? Number(r.ev) : null, tags: Array.isArray(r.user_tags) && r.user_tags.length ? r.user_tags.join(', ').slice(0, 80) : undefined });
  }
  return { bets, bad };
}

module.exports = { PIKKIT_LEAGUES, parseCsv, readExport, legOf, legsOf, decimalOf, timeOf, resultOf, bookOf, leagueOf, oddsOf, startOf, cardOf, cardsOfPicture, readPicture, readPikkit };
