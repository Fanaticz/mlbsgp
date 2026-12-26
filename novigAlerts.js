// Discord alerts for the Novig SGP scanner (public/nba_scan.html).
//
// server.js hands every row a pass prices to consider(). Nothing is priced
// here: a row arrives with its fair value, Novig's slip price, EV and quarter
// Kelly already on it (scan.py's finish()). This file decides whether the row
// is worth a message, keeps what it has already sent, and posts to the webhook.
// Alerts only: nothing here, or anywhere in the app, places a Novig bet.
// push() is the page's Discord button on a slip: that one slip, sent now, on any board (Kalshi's
// included), whatever its EV and whether or not alerts are on.
// A message is a bet slip (Max, 12-8): the book's logo and name on top, the heading (who and what, the price,
// the EV), then the game ("LAL @ NOP" on every board (gameName), its date and start), "SGP +275", a leg a
// line, and two lines of numbers in the order Max gave 12-2 (price, EV, QK in units; bet down to, fair).
// The EV Collective logo is the sender's picture, the corner's and the foot's. No dollars (Max, 11-30).
//
// Settings (all from the environment):
//   DISCORD_WEBHOOK_URL   the channel's webhook. Never logged or sent to the page.
//   ALERTS_AUTO           1 to send alerts by themselves. Default off (Max, 11-30: don't make
//                         them auto send anymore): with it off the only messages are the ones
//                         the page's Discord button sends, and nothing sent is edited.
//   ALERTS_ENABLED        1 as well, for those automatic alerts. Default off. The job starts no
//                         passes, and the server offers it rows only while Auto-scan is on.
//   ALERTS_DRY_RUN        1 to print would-be alerts to the log and post nothing.
//   ALERT_SPORTS          boards that may alert: every Novig tab on the page
//                         (nba,nbateam,nfl,soccer,cfb,cbb)
//   ALERT_MIN_EV          EV% a slip needs: 10
//   ALERT_MIN_EV_PTS3     EV% for NBA main-line Points + Threes: 5
//   ALERT_ONE_PER_TYPE    boards that get one message a game for each type of slip
//                         (the same slip a line over is the same type): cbb
//                         (Max, 11-19). Everywhere else every slip over its bar is
//                         sent, once each: a second slip on the same player included.
//   ALERT_UPDATE_STEP     A slip already sent is not sent again, but its message is
//                         edited in place (no new message, no ping) when its EV has
//                         moved this many points either way since the message last
//                         showed, upward only (MOVED UP); a slip that moved down or
//                         whose player is out is left alone: 2 (0: never edited)
//   ALERT_MAX_PER_GAME    most alerts for one game: 0, no limit (Max, 11-19: a limit of 2
//                         kept +22% plays back behind the first two the pass reached)
//   ALERT_MIN_TTL_S       a quote with less than this left is not sent: 10
//   ALERT_UNIT            not used since 11-30: a message gives the stake in units, not dollars
//   ALERT_QK_CAP          the most units a message's QK line shows: 1 (0: as it comes)
//   ALERT_BET_DOWN_DROP   the message's "Bet down to" price is this many % under the price
//                         it was sent at: 10 (0: no such line)
//   ALERT_BET_DOWN_EV     and never a price that leaves less than this EV%: 5
//   ALERT_ROUGH           1 to alert on rows whose fair value is rough (a wide book)
//   ALERT_PICTURE         0 to send the slip as text only. Default on: the message carries a picture of
//                         the slip (slip_image.py), and goes as text when the picture can't be drawn
//   ALERT_TZ              the time zone a message's date of the game is in: America/New_York
//   PUBLIC_URL            this app's address, for the slip link (else Railway's domain)
//
//   node novigAlerts.js --dry [boards.json]   what the saved boards would alert on now
const fs = require('fs');
const path = require('path');

const num = (v, d) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : d);
const on = v => /^(1|true|yes|on)$/i.test(String(v || '').trim());
const list = (v, d) => (String(v || '').trim() ? String(v).split(',').map(s => s.trim().toLowerCase()).filter(Boolean) : d);

const BOARD_NAME = { nba: 'NBA', nbateam: 'NBA Team', nfl: 'NFL',
                     nhl: 'NHL', nhllines: 'NHL Lines', soccer: 'Soccer', cfb: 'CFB', cbb: 'CBB' };

// A time zone Intl knows, else the East's (a US game's date is the same there as where it is played).
function zone(v) {
  const tz = String(v || '').trim() || 'America/New_York';
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return tz; } catch (_) { return 'America/New_York'; }
}
function settings(env) {
  const sports = list(env.ALERT_SPORTS, ['nba', 'nbateam', 'nfl', 'soccer', 'cfb', 'cbb']).filter(b => BOARD_NAME[b]);
  return {
    webhook: String(env.DISCORD_WEBHOOK_URL || '').trim(),
    enabled: on(env.ALERTS_ENABLED),
    auto: on(env.ALERTS_AUTO),
    dry: on(env.ALERTS_DRY_RUN),
    sports,
    minEv: num(env.ALERT_MIN_EV, 10),
    minEvPts3: num(env.ALERT_MIN_EV_PTS3, 5),
    oneType: list(env.ALERT_ONE_PER_TYPE, ['cbb']),
    update: Math.max(0, num(env.ALERT_UPDATE_STEP, 2)),
    perGame: Math.max(0, Math.round(num(env.ALERT_MAX_PER_GAME, 0))),
    minTtl: num(env.ALERT_MIN_TTL_S, 10),
    unit: num(env.ALERT_UNIT, 250),
    qkCap: Math.max(0, num(env.ALERT_QK_CAP, 1)),
    betDrop: Math.min(90, Math.max(0, num(env.ALERT_BET_DOWN_DROP, 10))),
    betDown: Math.max(0, num(env.ALERT_BET_DOWN_EV, 5)),
    rough: on(env.ALERT_ROUGH),
    picture: String(env.ALERT_PICTURE || '').trim() !== '0',
    tz: zone(env.ALERT_TZ),
    base: String(env.PUBLIC_URL || (env.RAILWAY_PUBLIC_DOMAIN ? 'https://' + env.RAILWAY_PUBLIC_DOMAIN : '')).trim().replace(/\/+$/, ''),
  };
}

// NBA main-line Points + Threes: the slip the lower EV bar is for.
const isPts3 = (board, row) => board === 'nba' && (row.legs || []).length === 2 && !row.model &&
  (row.legs || []).map(L => L.stat).sort().join() === 'pts,tpm' && String(row.player || '').indexOf(' + ') < 0;
const minEv = (S, board, row) => (isPts3(board, row) ? S.minEvPts3 : S.minEv);

// Which game a slip is on (Novig's event id; the row's own id on a board that has none).
const gameOf = row => String(row.event || row.id || row.player || '');

// A slip's type on a one-per-type board: scan.py's name for its shape (the
// label with the numbers out for a row priced before rows carried one), so
// the same slip with a leg moved a line is the same type. Two shapes that
// share the underdog's team total Under are one type, and the double Under
// outranks the underdog covering with it (Max, 11-19: "I like double unders
// more than +4.5 and same team under 55"): once the double Under has gone the
// other is not sent, and the double Under still goes after the other.
const TYPE_GROUP = { 'fav_tt_under+dog_tt_under': ['dog_tt_under', 1], 'dog_cover+dog_tt_under': ['dog_tt_under', 0] };
function typeOf(S, board, row) {
  if (!S.oneType.includes(board)) return null;
  const shape = row.shape || String(row.label || '').replace(/[0-9.+-]+/g, '#');
  const [group, rank] = TYPE_GROUP[shape] || [shape, 0];
  return { key: `${gameOf(row)}|${board}|${group}`, rank };
}

// The message's heading: who and what, "Emari Demercado: 22+ Rush, 1+ TD" (Max,
// 11-19: not just the name; it is the line a phone's notification shows).
// Full names (Max, 11-30: add first names; it was the last name alone). One
// player: his name, then the legs. Two players or more: each leg leads with its
// own player's last name (12-7, below). A slip across a game's own lines: the
// legs alone, which name the teams.
const STAT_WORD = [['RUSH+REC YDS', 'Rush+Rec'], ['RUSH YDS', 'Rush'], ['PASS YDS', 'Pass Yds'], ['PASS ATT', 'Pass Att'],
                   ['PASS TD', 'Pass TD'], ['PTS+REB+AST', 'PRA'], ['YDS', 'Rec Yds'], ['REC', 'Rec'], ['CMP', 'Cmp'], ['CAR', 'Carries']];
function heading(row) {
  let legs = String(row.label || '').split(' · ').join(', ');
  for (const [a, b] of STAT_WORD) legs = legs.split(a).join(b);
  const who = String(row.player || '');
  if (/ v | @ /.test(who) || !who) return legs || who;
  const names = who.split(' + ').map(n => n.trim()).filter(Boolean);
  if (!legs) return who;
  // One rule on every book and every sport (Max, 12-7: "Do all the books", "And all sports"). A slip on more than one
  // player names each leg's own player by his last name, and no "Name:" up front: "Rudolph 16+ Cmp, Warren 3+ Rec"
  // (12-6, asked in the channel: "Have it read Rudolph 16+ comp, Warren 3+ recs"), "Jokic 27+ PTS, Murray 22+ PTS".
  // Until then a QB stack (the receiver's row, the QB's leg named "Rudolph 16+ CMP") read "Jaylen Warren: Rudolph
  // 16+ Cmp, 3+ Rec", the receiver seeming to throw, and two players' slips had full names. A slip on one player:
  // his full name, then the legs, as before ("Cam Spencer: 13+ PTS, 3+ 3PM"; a game line beside it keeps its own words).
  const SUFFIX = /^(jr|sr|ii|iii|iv|v)\.?$/i;
  const lastOf = n => { const w = n.split(' '); const k = w.length > 2 && SUFFIX.test(w[w.length - 1]) ? w.length - 2 : w.length - 1; return k > 0 ? w[k] : n; };
  const lasts = names.flatMap(n => [n.split(' ').slice(1).join(' '), lastOf(n)]).filter(Boolean);
  // A leg another player leads: one of the row's names, or a capitalised name before a number or a small word
  // ("Rudolph 16+ Cmp", "Darnold 3+ passing TDs", "Shaheed anytime touchdown"). Not a game line's words: "Over 44.5",
  // "PIT -3.5", "Ohio State moneyline", "Arsenal team total Over 1.5".
  const named = leg => lasts.some(l => leg.startsWith(l + ' ')) ||
    /^(?!(Over|Under|Total) )[A-Z][a-z][\w'.-]*(?: [A-Z][\w'.-]+)* (?!(moneyline|team|win|to win|draw|ML)\b)(U?\d|[a-z])/.test(leg);
  // A leg of the row's own player with no name on it: a number ("3+ Rec", "U60.5 Rec Yds"), a small word
  // ("anytime touchdown", "under 25.5 points"), a double-double.
  const bare = leg => /^(U?\d|[a-z]|Double-double|No double-double)/.test(leg);
  const parts = legs.split(', ');
  if (parts.some(named) && (names.length > 1 || parts.some(bare))) {
    const own = lastOf(names[0]);
    return parts.map(leg => (bare(leg) ? `${own} ${leg}` : leg)).join(', ');
  }
  return legs.startsWith(names[0] + ' ') ? legs : `${names[0]}: ${legs}`;
}

// The slip's legs, one line each, the way a book's bet slip has them (Max, 12-8, with DraftKings' slip
// beside a question from the channel: "is there a way we can make the discord pings more readable? ... Like
// game-player-prop"; "make it ping a bet slip with EVC logo. Show everything still"): the number in bold, a
// bar, then whose leg it is and the stat in words, "**10+** │ Charles Bassey Points". A leg with no number
// (a game line, "anytime touchdown", a double-double) is its words after a ▸, with the player's name when the
// leg has none of its own. The words are heading()'s, so the two never disagree.
// Stats in full words on the slip (Max, 12-8: clean up the words): "Cmp" is Completions, "Rec Yds" Receiving Yards.
const LEG_WORD = { PTS: 'Points', REB: 'Rebounds', AST: 'Assists', '3PM': 'Threes', PRA: 'Pts + Reb + Ast', 'PTS+REB': 'Pts + Reb',
                   'PTS+AST': 'Pts + Ast', 'REB+AST': 'Reb + Ast', STL: 'Steals', BLK: 'Blocks', SOG: 'Shots on Goal', G: 'Goals', SV: 'Saves', TD: 'TD',
                   TDs: 'TDs', Cmp: 'Completions', Rec: 'Receptions', Carries: 'Carries', Rush: 'Rushing Yards',
                   'Rec Yds': 'Receiving Yards', 'Pass Yds': 'Passing Yards', 'Pass Att': 'Pass Attempts', 'Pass TD': 'Passing TDs',
                   'Rush+Rec': 'Rush + Rec Yards', points: 'Points', rebounds: 'Rebounds', assists: 'Assists' };
// A game line's leg in the slip's shape, the number first and then what it is on (Max, 12-8, of "OU team total
// Under 80.5" over "Under 135.5" on a CBB slip: "The 2 lines are very confusing"). The wordings are scan.py's
// and the book scanners': "OU team total Under 80.5" -> Under 80.5 │ OU Team Total; "Under 135.5" -> Under 135.5
// │ Game Total; "PIT -3.5", "TA&M wins by over 3.5" -> -3.5 │ PIT Spread; "Ohio State moneyline" -> ML │ Ohio
// State to Win. A first half or a quarter says so: "(1H)", "(1Q)". null for a leg that is none of these.
const PERIOD = /\b([1-4][QH]|[QH][1-4])\b/;   // a part of the game: 1Q, 1H (H1 on some books)
function gameLeg(leg, nm, total) {
  nm = nm || (t => t);
  total = total || 'Game Total';
  const h = s => { const p = PERIOD.exec(s); return p ? ` (${/^\d/.test(p[1]) ? p[1] : p[1][1] + p[1][0]})` : ''; };
  const strip = s => s.replace(/\s*\b(?:[1-4][QH]|[QH][1-4])\b\s*/g, ' ').trim();
  // A first half named after the number, "Over 114.5 1H" (a Kalshi 1H total): read as the leg without it, then
  // said "(1H)" like the rest (Max, 12-20, of "Over 114.5 1H" plain above "Over 114.5 │ IND Pacers Team Total":
  // "Make consistent"). A quarter the same (Max, 12-21, of "Over 56.5 1Q" plain above "Over 113.5 │ Game Total (1H)":
  // "fix this"); a 1Q spread had lost its "1Q" and read as the game's.
  const tail = /^(.+?)\s+([1-4][QH]|[QH][1-4])$/.exec(String(leg));
  if (tail) {
    const g = gameLeg(tail[1], nm, total);
    return g && !PERIOD.test(g[1]) ? [g[0], `${g[1]}${h(tail[2])}`] : g;
  }
  let m = /^(.+?) team total (?:(?:[1-4][QH]|[QH][1-4]) )?(Over|Under) (\d+(?:\.\d+)?)$/i.exec(leg);
  if (m) return [`${m[2][0].toUpperCase()}${m[2].slice(1).toLowerCase()} ${m[3]}`, `${nm(strip(m[1]))} Team Total${h(leg)}`];
  if ((m = /^((?:[1-4][QH]|[QH][1-4]) )?(Over|Under) (\d+(?:\.\d+)?)$/.exec(leg))) return [`${m[2]} ${m[3]}`, `${total}${h(leg)}`];
  if ((m = /^(.+?) (?:(?:[1-4][QH]|[QH][1-4]) )?(Over|Under) (\d+(?:\.\d+)?)$/.exec(leg)) && / (?:[1-4][QH]|[QH][1-4]) (Over|Under) /.test(leg)) return [`${m[2]} ${m[3]}`, `${nm(strip(m[1]))} Team Total${h(leg)}`];
  if ((m = /^(.+?) wins by over (\d+(?:\.\d+)?)(.*)$/i.exec(leg))) return [`-${m[2]}`, `${nm(strip(m[1]))} Spread${h(leg)}`];
  if ((m = /^(.+?) ([+-]\d+(?:\.\d+)?)( .*)?$/.exec(leg)) && !/^[+-]/.test(leg)) return [m[2], `${nm(strip(m[1]))} Spread${h(leg)}`];
  if ((m = /^(.+?) (?:moneyline|ML|to win|wins?)$/i.exec(leg))) return ['ML', `${nm(strip(m[1]))} to Win${h(leg)}`];
  return null;
}
function slipPairs(row, board) {
  const h = heading(row), who = String(row.player || '');
  const one = who && !/ v | @ /.test(who) && who.indexOf(' + ') < 0 ? who : '';
  const body = one && h.startsWith(one + ': ') ? h.slice(one.length + 2) : h;
  const lead = one && h.startsWith(one + ': ') ? one : '';   // the legs carry no name of their own
  // A leg's player in full where the slip has his name (Max, 12-8: "Tuch Points" on a two-player slip): the
  // heading gives each leg its player's last name, the row's "player" has them all ("Alex Tuch + Tom Wilson").
  const full = {};
  for (const n of who.split(' + ').map(x => x.trim()).filter(x => x.indexOf(' ') > 0 && !/ v | @ /.test(x))) { const l = n.split(' ').slice(-1)[0]; full[l] = l in full ? l : n; }   // two with one last name (Jack and Luke Hughes): the last name stays, not one of them for both
  const whoOf = n => full[n] || n;
  const title = t => t.split(' ').map(w => LEG_WORD[w] || (/^[a-z]/.test(w) && !/^(of|on|to|and)$/.test(w) ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
  return body.split(', ').filter(Boolean).map(leg => {
    // Soccer's game total is goals ("Over 2.5" on a Galatasaray slip, Max 12-8).
    const g = gameLeg(leg, t => teamFull(board, row, t), /soccer/.test(String(board)) ? 'Total Goals' : 'Game Total');
    if (g) return g;
    // Kalshi's and Polymarket's words (Max, 12-8, "Rhamondre Stevenson under 50 rushing yards" and "no
    // touchdown" on a Polymarket slip: "Looks weird"): "under 50 rushing yards" -> Under 50 │ Rushing Yards,
    // "anytime touchdown" -> Anytime TD, "no touchdown" -> No TD, each with the player's name.
    // (a name's letters are any language's: "Fenerbahçe U4.5 corners" was left as it came, Max 12-9: "lets fix this")
    let m = /^((?:\p{Lu}[\p{L}\p{N}_'.-]+ )*?)(under|over) (\d+(?:\.\d+)?) (.+)$/u.exec(leg);
    // A whole-number Under is Kalshi's "N+" rung sold, fewer than N: it is said as the half-point line, Under N-0.5,
    // as Kalshi's app and our pages say it (Max, 12-13, of "Under 6 │ Kenrich Williams Rebounds": "Make this say
    // under 5.5 vs 6"; utils/legtext.js does the same). "N+" Overs stay as they are, as on the pages.
    if (m) {
      const nm = whoOf(m[1].trim()) || lead, x = Number(m[3]);
      const n = m[2] === 'under' && Number.isInteger(x) && x > 0 ? String(x - 0.5) : m[3];
      return [`${m[2] === 'under' ? 'Under' : 'Over'} ${n}`, `${nm ? nm + ' ' : ''}${title(m[4])}`];
    }
    if ((m = /^((?:\p{Lu}[\p{L}\p{N}_'.-]+ )*?)(anytime|no) (touchdown|TD|goal|goalscorer)s?$/iu.exec(leg))) {
      const nm = whoOf(m[1].trim()) || lead, td = /^(touchdown|TD)$/i.test(m[3]);
      return [`${/^no$/i.test(m[2]) ? 'No' : 'Anytime'} ${td ? 'TD' : 'Goal'}`, nm || ''];
    }
    if ((m = /^((?:\p{Lu}[\p{L}\p{N}_'.-]+ )*?)(no )?double-double$/iu.exec(leg))) {
      const nm = whoOf(m[1].trim()) || lead;
      return [m[2] ? 'No Double-Double' : 'Double-Double', nm || ''];
    }
    m = /^((?:\p{Lu}[\p{L}\p{N}_'.-]+ )*?)([UO]?\d+(?:\.\d+)?\+?)\s+(.+)$/u.exec(leg);
    if (m && !/^(Over|Under|Total) $/.test(m[1])) {
      const n = m[2].startsWith('U') ? 'Under ' + m[2].slice(1) : m[2].startsWith('O') ? 'Over ' + m[2].slice(1) : m[2];
      const name = whoOf(m[1].trim()) || lead;
      // Novig's "1+ G" is one goal: "1+ │ Clayton Keller Goal" (Max, 12-21, of "Clayton Keller G": "Should say goal")
      const stat = m[3] === 'G' && m[2] === '1+' ? 'Goal' : LEG_WORD[m[3]] || title(m[3]);
      return [n, `${name ? name + ' ' : ''}${stat}`];
    }
    return ['', `${lead && /^[a-z]|^(Double-double|No double-double)/.test(leg) ? lead + ' ' : ''}${leg}`];
  });
}
// Each leg as Kalshi's own slip words it, with its side, ["No", "MEM Grizzlies win by over 1.5 points in 1H"],
// under the leg on a Kalshi slip's picture (Max, 12-16, after a +1.5 Heat leg was bet as Memphis -1.5: Kalshi's slip
// says "No · MEM Grizzlies win by over 1.5 points in 1H", and the picture said "+1.5 │ MIA Heat Spread (1H)").
// Kalshi lists a spread as "the team giving points wins by over N": the team getting them is the No on the other
// team's market. A game's or team's Under is the No on its Over; a player's Under N.5 the No on his N+1 rung. The
// words are worked out from the leg as the picture has it (pair: slipPairs'), not read off Kalshi; a leg whose
// Yes or No disagrees with the row's own (L.yes, where the pass set it), or that is none of these, gets null.
const K_STAT = { Points: 'points', Rebounds: 'rebounds', Assists: 'assists', Threes: 'threes', 'Pts + Reb + Ast': 'points + rebounds + assists',
                 'Pts + Reb': 'points + rebounds', 'Pts + Ast': 'points + assists', 'Reb + Ast': 'rebounds + assists', 'Shots on Goal': 'shots on goal' };
function kalshiWords(pair, L, game, board) {
  const [num, text] = pair || [];
  let m2;
  const pts = /nhl|soccer/.test(String(board || '')) ? 'goals' : 'points';   // a hockey or soccer line is in goals
  if (!text) return null;
  // a part of the game, as the picture writes it: "(1H)" after a game line's words, or "1Q" / "1H" after a bare total
  const PER = { H1: '1H', Q1: '1Q', H2: '2H', Q2: '2Q', Q3: '3Q', Q4: '4Q' };
  const per = t => { const m = /\b([1-4][QH]|[QH][1-4])\)?$/.exec(t); return m ? PER[m[1]] || m[1] : ''; };
  const p0 = per(text), half = p0 ? ` in ${p0}` : '';
  const body = text.replace(/ \(?\b([1-4][QH]|[QH][1-4])\)?$/, '');
  const teams = String(game || '').split(/ @ | v /).map(t => t.trim()).filter(Boolean);
  let out = null, m;
  if ((m = /^(.+) Spread$/.exec(body)) && (m2 = /^([+-])(\d+(?:\.\d+)?)$/.exec(num))) {
    const team = m[1], other = teams.length === 2 && teams.includes(team) ? teams.find(t => t !== team) : '';
    if (m2[1] === '-') out = [true, `${team} win by over ${m2[2]} ${pts}${half}`];
    else if (other) out = [false, `${other} win by over ${m2[2]} ${pts}${half}`];
  } else if (/^(Game Total|Total Goals)$/.test(body) && (m = /^(Over|Under) (\d+(?:\.\d+)?)$/.exec(num))) {
    out = [m[1] === 'Over', `Over ${m[2]} ${body === 'Total Goals' ? 'goals' : pts}${half}`];
  } else if (!num && (m = /^(Over|Under) (\d+(?:\.\d+)?)$/.exec(body))) {   // "Over 118.5 1H", "Over 57.5 1Q", as the row has it
    out = [m[1] === 'Over', `Over ${m[2]} ${pts}${half}`];
  } else if ((m = /^(.+) Team Total$/.exec(body)) && (m2 = /^(Over|Under) (\d+(?:\.\d+)?)$/.exec(num))) {
    out = [m2[1] === 'Over', `${m[1]} over ${m2[2]} ${pts}${half}`];
  } else if (num === 'ML' && (m = /^(.+) to Win$/.exec(body))) {
    out = [true, `${m[1]} to win${half}`];
  } else if (!half && (m = new RegExp(`^(.+) (${Object.keys(K_STAT).map(k => k.replace(/[+]/g, '\\+')).join('|')})$`).exec(body))) {
    const stat = K_STAT[m[2]];
    let n;
    if ((n = /^(\d+)\+$/.exec(num))) out = [true, `${m[1]}: ${n[1]}+ ${stat}`];
    else if ((n = /^Over (\d+)\.5$/.exec(num))) out = [true, `${m[1]}: ${Number(n[1]) + 1}+ ${stat}`];
    else if ((n = /^Under (\d+)\.5$/.exec(num))) out = [false, `${m[1]}: ${Number(n[1]) + 1}+ ${stat}`];
  }
  // A leg none of the above words (a double-double, a touchdown, a quarter's winner): where the row says it is a Yes,
  // the leg's own words with Yes, so every leg has a line (Max, 12-16: "Only did one leg"). A No of one is left
  // without: its words are the other side's, and a guess there is what put a bet on the wrong side.
  if (!out) return L && L.yes === true ? ['Yes', `${num ? num + ' ' : ''}${text}`] : null;
  if (L && typeof L.yes === 'boolean' && L.yes !== out[0]) return null;
  return [out[0] ? 'Yes' : 'No', out[1]];
}
// A spread leg as the picture has it: ["+1.5", "MIA Heat Spread (1H)"].
const isSpread = p => /^[+-]\d/.test(String((p || [])[0] || '')) && / Spread( \(?[1-4QH]{2}\)?)?$/.test(String((p || [])[1] || ''));
const slipLegs = (row, board) => slipPairs(row, board).map(([n, t]) => (n ? `**${n}** │ ${t}` : `▸ ${t}`));

// The game a slip is on, for the message's first line: "LAL @ NOP", away at home ("A v B" where the
// site does not say who is at home). Max, 12-2: "can we include what game?? Grading bot is having a hard
// time". Until then the line had the game only when the row's event was in Novig's list of games, which a
// Kalshi or Polymarket row's never is (its event is that site's own code), so those messages named the
// player's team alone, and a slip on a game's own lines named nothing. games: Novig's open games for the
// league, [{ id, name, starts }], when the caller has them. In order:
//   the row's own "game", if a pass ever puts one on it
//   Novig's name for the row's event
//   the row's "player" when that is the game (a slip on a game's lines: "TA&M @ TCU", "Arsenal v Chelsea")
//   Kalshi's game code, "26DEC02LALNOP": the date, then the away team's code and the home team's run
//     together, cut at the player's team (3 and 3 when his team is not in it and it is six letters)
//   Polymarket's slug, "nba-den-phi-2026-12-02"
//   Novig's one game with his team in its name that starts within three hours of the row
// '' when none of them reads: the message then has the team, as before.
const isGame = s => / v | @ /.test(String(s || ''));
const KALSHI_CODE = { JAX: 'JAC', WSH: 'WAS' };   // the data's NFL code -> Kalshi's (scan_kalshi.NFL_TEAM, turned round)
const TEAM_CODES = Object.fromEntries(Object.entries(require('./public/utils/teamnames.js')).map(([lg, t]) =>   // lg -> { a code: its team }
  [lg, Object.fromEntries(Object.entries(t).flatMap(([codes, name]) => codes.split(' ').map(c => [c, name])))]));
function gameName(row, games) {
  row = row || {};
  if (isGame(row.game)) return String(row.game).trim();
  const list = (Array.isArray(games) ? games : []).filter(g => g && g.name);
  const byId = list.find(g => g.id && (g.id === row.event || g.id === row.id));
  if (byId) return byId.name;
  if (isGame(row.player)) return String(row.player).trim();
  const ev = String(row.event || ''), team = String(row.team || '').trim().toUpperCase();
  const k = /^\d{2}[A-Z]{3}\d{2}([A-Z0-9&]{4,})$/.exec(ev);
  if (k) {
    const tail = k[1], other = c => (c === 'JAC' ? 'JAX' : c);
    // the rest a team of his league, else a cut that makes both halves one: "NO" off the front of NOPBKN left "NO @ PBKN",
    // no Nets logo (Max, 12-26; "GS", "NY" and "SA" the same: the data's code is short of Kalshi's). A college's stays as cut.
    const his = Object.values(TEAM_CODES).filter(T => T[team]);
    let rough = '';
    for (const code of [team, KALSHI_CODE[team]].filter(Boolean)) {
      if (tail.length <= code.length) continue;
      for (const [on, rest, name] of [[tail.startsWith(code), tail.slice(code.length), r => `${team} @ ${r}`], [tail.endsWith(code), tail.slice(0, -code.length), r => `${r} @ ${team}`]]) {
        if (!on) continue;
        if (!his.length || his.some(T => T[rest])) return name(other(rest));
        rough = rough || name(other(rest));
      }
    }
    for (const T of his) for (let i = 2; i <= tail.length - 2; i++) {
      const a = tail.slice(0, i), h = tail.slice(i);
      if (T[a] && T[h] && T[a] !== T[h] && (T[team] === T[a] || T[team] === T[h])) return `${other(a)} @ ${other(h)}`;
    }
    if (rough) return rough;
    if (tail.length === 6) return `${tail.slice(0, 3)} @ ${tail.slice(3)}`;
  }
  const p = /^[a-z0-9]+-([a-z0-9]+)-([a-z0-9]+)-\d{4}-\d{2}-\d{2}$/.exec(ev);
  if (p) return `${p[1].toUpperCase()} @ ${p[2].toUpperCase()}`;
  if (team && row.starts) {
    const near = list.filter(g => Math.abs(g.starts - row.starts) < 3 * 3600e3 &&
      String(g.name).split(/ @ | v /).some(t => t.trim().toUpperCase() === team));
    if (near.length === 1) return near[0].name;
  }
  return '';
}

const american = x => (x >= 2 ? '+' + Math.round((x - 1) * 100) : String(Math.round(-100 / (x - 1))));
const pct = v => (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '%';

// The Discord message for a row. extra: { game, test, was }.
// Six lines, each led by one emoji (Max, 11-30: remove the suggested $, make it like 4 emojis, make it
// simpler): the book's price, the EV, the quarter-Kelly stake in units, how far down it is still a bet, the
// fair value, the game with its date and start (that order: Max, 12-2). No dollars: what a unit is worth is his business, not the channel's. The heading still says who and what, with the price and EV, since it is the
// line a phone's notification shows. A Kalshi slip (a row with book "kalshi", or a Kalshi board) names
// Kalshi; its heading and the line under the rest open the combo's own address (the game's page for a row
// with no combo ticker, which has no line).
const SPORT = board => (/nfl|cfb/.test(board) ? '🏈' : /soccer/.test(board) ? '⚽' : /nhl/.test(board) ? '🏒' : '🏀');
// The slip's book, any of the four (Max, 12-3: the Discord button on every tab and on Compare, "needs to pick the right
// book and odds"): the row's own book, else its board's. A Polymarket board's name starts "kalshipoly": it was posted
// as Kalshi, so its button was hidden.
// Teams in full on the picture, the way DraftKings writes them: "GS Warriors @ NO Pelicans" (Max, 12-8: "Type
// the full team gs warriors"). Each league's code (and the other codes books use for it) -> its name. The
// league is the board's (nba, nfl, nhl in its key); a code not in the table, or another sport, stays as it is.
// Only the picture: the message's text keeps "GSW @ NOP", which the grading bot reads (Max, 12-2).
// (the table is public/utils/teamnames.js: the pages write a game's teams off it too, beside the codes)
const TEAM_FULL = require('./public/utils/teamnames.js');
const TEAM_BY = Object.fromEntries(Object.entries(TEAM_FULL).map(([lg, t]) =>
  [lg, Object.fromEntries(Object.entries(t).flatMap(([codes, name]) => codes.split(' ').map(c => [c, name])))]));
// names: the row's own { short: full } (team_names, scan.py's college boards, off Novig: "OU" -> "Oklahoma"),
// tried first, so a college game reads "Alabama State @ Oklahoma" as DraftKings has it (Max, 12-8).
function teamFull(board, row, t) {
  const names = (row && row.team_names) || {}, k = String(t || '').trim();
  if (names[k]) return names[k];
  const lg = (/nba/.test(board) && !/nfl/.test(board)) ? 'nba' : /nfl/.test(board) ? 'nfl' : /nhl/.test(board) ? 'nhl' : '';
  return (TEAM_BY[lg] || {})[k.toUpperCase()] || t;
}
function teamNames(board, game, names) {
  if (!game) return game;
  return String(game).split(/( @ | v )/).map(p => (/^ (@|v) $/.test(p) ? p : teamFull(board, { team_names: names }, p))).join('');
}

// The EV Collective logo (public/evc_logo.jpg): the messages' avatar, the slip's corner and its foot.
const EVC_LOGO = 'evc_logo.jpg';
const SLIP_FILE = 'slip.png';
const BOOK_NAME = { novig: 'Novig', kalshi: 'Kalshi', polymarket: 'Polymarket', prophetx: 'ProphetX' };
function bookOf(board, row) {
  if (row && BOOK_NAME[row.book]) return row.book;
  const b = String(board || '');
  return b.startsWith('kalshipoly') ? 'polymarket' : b.startsWith('kalshi') ? 'kalshi' : /^px/.test(b) ? 'prophetx' : 'novig';
}
// The picture's spec rides on the embed out of sight: JSON.stringify leaves it out of what Discord is sent.
const withSpec = (e, spec) => Object.defineProperty(e, 'spec', { value: spec, enumerable: false });
function embed(S, board, row, extra) {
  extra = extra || {};
  const bk = bookOf(board, row), kalshi = bk === 'kalshi', book = BOOK_NAME[bk];
  const ids = (row.legs || []).map(L => L.id);
  const okIds = bk === 'novig' && ids.length && ids.every(i => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(i)));
  // Polymarket: the game's page. ProphetX: its bet slip with the legs on it, the app's link (a phone) and the site's (a computer).
  const purl = /^https:\/\/polymarket\.us\//.test(String(row.url || '')) ? row.url : 'https://polymarket.us';
  const pxOk = bk === 'prophetx' && ids.length && ids.every(i => /^[0-9A-Za-z-]{8,64}$/.test(String(i)));
  const pxIds = pxOk ? ids.map(encodeURIComponent).join(',') : '';
  const pxApp = pxOk ? `https://app.prophetx.co/E5Yi/?pid=ProphetX&deep_link_value=addtobetslip&deep_link_sub1=ProphetX&deep_link_sub2=${pxIds}` : 'https://www.prophetx.co';
  const pxWeb = pxOk ? `https://www.prophetx.co/?action=addtobetslip&line_ids=${pxIds}&partner_id=ProphetX` : 'https://www.prophetx.co';
  // Two links for a Novig slip. The phone's (the title, and the first link): Novig's own
  // universal-link address, which iOS hands straight to the app with the legs
  // on the slip and no "Open this page in Novig?" question (Max, 11-19: works).
  // It is a dead page in a computer's browser, so the second link is for a
  // computer: /n/<ids> on this app, which goes to novig.com (novig.com itself
  // without this app's address). A row with no real outcome ids (the test
  // button's stand-in) links to novig.com.
  const tail = ids.join(',');
  // One link for a Kalshi slip (Max, 12-23: "make Kalshi links work on phone"): the address Kalshi's app
  // shares a combo with, /s/m/<event>/<market>, which is the ticker (row.combo) with its last dash a slash. A
  // computer's browser is sent on from it to combos?marketTicker=<ticker>, the legs on it and a Buy Combo button.
  // Until 12-23 the link was that second address, which a phone's app opened on an empty combo builder. A row with no ticker (priced before tickers were
  // kept) has the game's page.
  const kcombo = /^KXMVE[A-Z0-9-]+$/.test(String(row.combo || '')) ? `https://kalshi.com/s/m/${String(row.combo).replace(/-([A-Z0-9]+)$/, '/$1')}` : '';
  const kurl = kcombo || (/^https:\/\/kalshi\.com\//.test(String(row.url || '')) ? row.url : 'https://kalshi.com');
  const url = kalshi ? kurl : bk === 'polymarket' ? purl : bk === 'prophetx' ? pxApp : okIds ? `https://novig.onelink.me/JHQQ/events/${tail}` : 'https://novig.com';
  const web = S.base ? `${S.base}/n/${tail}` : `https://novig.com/events/${tail}`;
  const when = row.starts ? `<t:${Math.floor(row.starts / 1000)}:t>` : '';
  // The date of the game in words, "Wed, Dec 2" (Max, 12-2: "Add date of game too", for the bot that grades the
  // channel): the start's date in S.tz. Words, not a Discord time: a Discord time is the reader's own date, and
  // in the message's text only a number.
  const day = row.starts ? new Intl.DateTimeFormat('en-US', { timeZone: S.tz, weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(row.starts)) : '';
  // An edited message: what it said when it was sent, and what moved since.
  const was = extra.was, moved = [];
  if (was) {
    if (Math.abs(row.slip_x - was.slip_x) >= 0.005) moved.push(`${book} ${was.slip_x.toFixed(2)}x → ${row.slip_x.toFixed(2)}x`);
    if (row.fair !== was.fair) moved.push(`Fair ${was.fair > 0 ? '+' : ''}${was.fair} → ${row.fair > 0 ? '+' : ''}${row.fair} (${row.fair > was.fair ? 'longer: less likely to hit' : 'shorter: more likely to hit'})`);
    moved.push(`EV ${pct(was.ev)} → ${pct(row.ev)}`);
  }
  const head = extra.test ? 'TEST · ' : !was ? '' : extra.gone ? 'PLAYER OUT · ' : row.ev > was.ev ? 'MOVED UP · ' : 'MOVED DOWN · ';
  const notes = [
    was ? `Same slip as sent <t:${Math.floor(was.at / 1000)}:R>, not a new one. ` + moved.join(' · ') : '',
    row.model ? 'Fair value modelled from the main line, not read off a book.' : '',
    row.gtd ? `Game-time decision: ${row.gtd}` : '',
  ].filter(Boolean);
  // "Bet down to" (11-30, asked in the channel: the price moves a little between the post and the bet, so
  // say how far down it is still a bet). The price S.betDrop % under the one sent (Max, the same day:
  // instead of 5% EV, do like a 10% drop), but never one that leaves less than S.betDown % of EV at this
  // fair value (5: Max, the same day, "add a 5% guard"; 3 for an hour before): 10% off a +8% slip is
  // under fair. Rounded up to the cent. Left off a slip that is not above it now.
  const up = v => Math.ceil(v * 100 - 1e-9) / 100;
  const floor = row.fair_x > 1 ? up(row.fair_x * (1 + S.betDown / 100)) : 0;
  const drop = S.betDrop > 0 ? Math.max(up(row.slip_x * (1 - S.betDrop / 100)), floor) : 0;
  const down = drop > 1 && floor > 1 && row.slip_x > drop ? drop : 0;
  // The game, always (gameName): the caller's, else what the row itself says. The team alone only when neither does.
  const game = extra.game || gameName(row) || row.team || '';
  const where = [game ? `**${game}**` : '', day, when].filter(Boolean).join(' · ');
  // The bet slip (Max, 12-8): the book to bet it on at the top with its logo, the game, the legs one a line,
  // then the numbers as before; the EV Collective logo in the corner and at the foot. Logos need this app's
  // address (S.base, which serves public/): with none the message has no pictures and is otherwise the same.
  const legs = slipLegs(row, board);
  const img = f => (S.base ? `${S.base}/${f}` : undefined);
  const qk = row.qk > 0 ? (S.qkCap > 0 ? Math.min(row.qk, S.qkCap) : row.qk) : 0;
  const fairTxt = `${row.fair > 0 ? '+' : ''}${row.fair}`;
  // The link line, short. A Kalshi slip with its combo's ticker: the heading's link again (easy to miss on
  // the heading); without one, no line (Max, 11-30: just make the heading the link). A Novig or ProphetX
  // slip's heading is the phone's link, a dead page on a computer, so the line has the computer's beside it.
  const links = kalshi ? (kcombo ? `**[Open combo ↗](${kcombo})**` : '') :
    bk === 'polymarket' ? `**[Open game ↗](${purl})**` :
    bk === 'prophetx' ? (pxOk ? `**[Open app ↗](${pxApp})** · [Computer ↗](${pxWeb})` : `**[Open ProphetX ↗](${pxWeb})**`) : okIds ? `**[Open app ↗](${url})** · [Computer ↗](${web})` : `**[Open Novig ↗](${url})**`;
  // The picture of the slip (Max, 12-8: "Can you actually make a picture??? Every time"): slip_image.py draws
  // it from this, every word worked out here. Its time is written out in S.tz ("7:10 PM EST"), since a
  // picture can't hold a Discord time.
  const clock = row.starts ? new Intl.DateTimeFormat('en-US', { timeZone: S.tz, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(row.starts)) : '';
  const pairs = slipPairs(row, board);
  const gameFull = teamNames(board, game, row.team_names);
  // A Kalshi slip: each leg in Kalshi's own words under it, with its Yes or No (kalshiWords; Max, 12-16: "For
  // just Kalshi, do that"). The legs line up with the row's where there are as many of each. Only under a
  // spread (Max, 12-20: "We don't need to say the yes/no thing but I think for spreads. That's the only time it's
  // complicated. Because you have to say a team will not cover."): a prop or a total reads the same on Kalshi.
  const legsOut = !kalshi ? pairs : pairs.map((p, i) => {
    if (!isSpread(p)) return p;
    const w = kalshiWords(p, (row.legs || []).length === pairs.length ? row.legs[i] : null, gameFull, board);
    return w ? [p[0], p[1], w] : p;
  });
  const spec = {
    book, book_logo: `public/logos/${bk}.png`, evc_logo: `public/${EVC_LOGO}`, tag: head.replace(/ · $/, ''),
    game: gameFull, when: [day, clock].filter(Boolean).join(' · '), badge: pairs.length > 1 ? 'SGP' : '',
    // The price as the decimal in bold with the American odds beside it in grey, "5.75x (+475)", and so no
    // Odds box: four boxes, EV, QK, bet down to, fair (Max, 12-8: "show +475 (5.75) so it's just 4 boxes
    // below"; the group, 12-8: "make the 4.62x the bold and the +362 less prominent ... Or flip it?").
    count: pairs.length > 1 ? `${pairs.length} Pick Parlay` : 'Single', price: `${row.slip_x.toFixed(2)}x`, decimal: `(${american(row.slip_x)})`, legs: legsOut,
    // Always the four boxes; one with nothing to say has a dash (Max, 12-8: a slip with no bet-down price had
    // its Fair box across the whole row, "Looks weird").
    stats: [['EV', pct(row.ev), row.ev > 0 ? 'good' : 'bad'], ['QK', qk ? `${qk.toFixed(2)}u` : '—'],
            ['Bet down to', down ? `${down.toFixed(2)}x (${american(down)})` : '—'], ['Fair', fairTxt]],
    // No game-time decision on the picture (Max, 12-8: "Don't say game time decision"). A modelled fair value
    // and what moved on an edit still are.
    notes: [was ? `Same slip as sent before. ${moved.join(' · ')}` : '', row.model ? 'Fair value modelled from the main line, not read off a book.' : ''].filter(Boolean),
  };
  // With the picture, the message's text is only what the picture can't do: the links, the game in words for
  // the grading bot (Max, 12-2), and the title, which is the line a phone's notification shows (Max, 11-19).
  if (extra.pic) {
    // Nothing above the picture but the link (Max, 12-8, of a message in the channel: "Remove top words. Just
    // say Link or something"): the picture says all the rest. A Novig or ProphetX slip's link is the phone's, a
    // dead page on a computer, so the computer's goes beside it. The game, its date and start stay in words in
    // the footer under the picture, for the bot that grades the channel (Max, 12-2).
    const comp = bk === 'novig' && okIds ? web : bk === 'prophetx' && pxOk ? pxWeb : '';
    return withSpec({
      color: extra.test || extra.gone ? 0x8a8f98 : row.ev >= 0.10 ? 0x2ecc71 : 0xf1c40f,
      description: `**[Link ↗](${url})**` + (comp ? ` · [Computer ↗](${comp})` : ''),
      image: { url: `attachment://${SLIP_FILE}` },
      footer: { text: ['EV Collective', game, day, clock].filter(Boolean).join(' · ').slice(0, 2000), icon_url: img(EVC_LOGO) },
    }, spec);
  }
  return withSpec({
    author: { name: book, url, icon_url: img(`logos/${bk}.png`) },
    title: `${head}${heading(row)} · ${row.slip_x.toFixed(2)}x · ${pct(row.ev)}`.slice(0, 250),
    url,
    color: extra.test || extra.gone ? 0x8a8f98 : row.ev >= 0.10 ? 0x2ecc71 : 0xf1c40f,
    thumbnail: S.base ? { url: img(EVC_LOGO) } : undefined,
    footer: { text: `EV Collective · ${BOARD_NAME[board] || book}`, icon_url: img(EVC_LOGO) },
    description: [
      // The slip first (Max, 12-8): game, the parlay and its price, each leg. Then the order Max gave 12-2
      // ("Kalshi price, EV %, QK, bet down to, fair, game"), the game having moved up to head the slip.
      where ? `${SPORT(board)} ${where}` : '',
      // "SGP +275" (a single: "Single +275"): the price as the slip has it. No "2 Pick Parlay" (Max, 12-8: "We'll
      // have to clean up a lot of the words"): the legs below count themselves.
      `**${legs.length > 1 ? 'SGP' : 'Single'} ${american(row.slip_x)}**`,
      ...legs,
      '───────────────',
      // The numbers in Max's order of 12-2 (price, EV, QK, bet down to, fair), two lines instead of five, and
      // the book's name not said again: its logo and name head the message. The quarter-Kelly stake is in
      // units, never dollars, and never over S.qkCap (Max, 11-30: stop at 1 unit, and don't say it is a cap).
      // A slip at or under fair has no QK; one already under the bet-down price has no "Down to".
      [`💰 ${row.slip_x.toFixed(2)}x`, `📈 EV ${pct(row.ev)}`, qk ? `🎯 QK ${qk.toFixed(2)}u` : ''].filter(Boolean).join(' · '),
      [down ? `⬇️ Down to ${down.toFixed(2)}x (${american(down)})` : '', `⚖️ Fair ${fairTxt}`].filter(Boolean).join(' · '),
      links,
      ...notes].filter(Boolean).join('\n').slice(0, 2000) || undefined,
    timestamp: new Date(row.at ? row.at * 1000 : Date.now()).toISOString(),
  }, spec);
}

const avatar = S => (S.base ? `${S.base}/${EVC_LOGO}` : undefined);

// The slip's picture: slip_image.py, its spec on stdin, a PNG on stdout. Rejects on any failure or after 15
// seconds; the message then goes as text, as before the picture.
function drawSlip(spec) {
  const { spawn } = require('child_process');
  return new Promise((resolve, reject) => {
    const p = spawn(process.env.PYTHON || 'python3', [path.join(__dirname, 'slip_image.py')], { cwd: __dirname });
    const out = [], err = [];
    const t = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('slip picture took too long')); }, 15000);
    p.stdout.on('data', b => out.push(b));
    p.stderr.on('data', b => err.push(b));
    p.on('error', e => { clearTimeout(t); reject(e); });
    p.on('close', code => {
      clearTimeout(t);
      const png = Buffer.concat(out);
      if (code === 0 && png.length > 8 && png.readUInt32BE(0) === 0x89504e47) resolve(png);
      else reject(new Error('slip picture failed: ' + String(Buffer.concat(err)).trim().split('\n').pop()));
    });
    p.stdin.end(JSON.stringify(spec));
  });
}
const line = (board, row, game) => `${BOARD_NAME[board] || board} | ${row.player} | ${row.label}${game ? ' | ' + game : ''} | ${BOOK_NAME[bookOf(board, row)]} ${row.slip_x.toFixed(2)}x | fair ${row.fair > 0 ? '+' : ''}${row.fair} | EV ${pct(row.ev)} | QK ${(row.qk || 0).toFixed(2)}u`;

// opts: { env, dir (where the sent list is kept), log, fetch, now }
function create(opts) {
  opts = opts || {};
  const S = settings(opts.env || process.env);
  const log = opts.log || console.log, doFetch = opts.fetch || fetch, now = opts.now || Date.now;
  // Who draws the slip's picture: slip_image.py, unless ALERT_PICTURE=0 or the caller hands in its own (null: none).
  const draw = opts.render !== undefined ? opts.render : S.picture ? drawSlip : null;
  // A message for a row: { body, png }. The picture's embed when the slip could be drawn, else the text one.
  async function message(board, row, ex, top) {
    let png = null;
    if (draw) {
      try { png = await draw(embed(S, board, row, ex).spec); } catch (e) { log('[novig-alert] sent as text: ' + e.message); }
    }
    const e = embed(S, board, row, Object.assign({}, ex, { pic: !!png }));
    return { body: Object.assign({}, top || {}, { embeds: [e] }), png };
  }
  // A dry run keeps its own list, so trying it out doesn't use up real alerts.
  const file = opts.dir ? path.join(opts.dir, S.dry ? 'novig_alerts_dry.json' : 'novig_alerts.json') : null;
  let M = { slips: {}, subjects: {}, games: {} }, sent = 0, lastError = null;
  try { if (file) M = Object.assign(M, JSON.parse(fs.readFileSync(file, 'utf8'))); } catch (_) { /* nothing sent yet */ }
  const save = () => { if (file) fs.writeFile(file, JSON.stringify(M), () => {}); };
  // A game's entries go six hours after it starts (or a day after they were made).
  function prune() {
    const t = now();
    for (const m of [M.slips, M.subjects, M.games]) {
      for (const [k, v] of Object.entries(m)) if ((v.starts ? v.starts + 6 * 3600e3 : (v.at || 0) + 24 * 3600e3) < t) delete m[k];
    }
  }

  // Why a row is not sent, or null when it should be. Reads only.
  function verdict(board, row, o) {
    o = o || {};
    const t = now();
    if (!S.sports.includes(board)) return 'board not in ALERT_SPORTS';
    if (!row || !(row.slip_x > 1) || !Number.isFinite(row.ev)) return 'no price';
    if (row.ev * 100 < minEv(S, board, row) - 1e-9) return 'under the EV bar';
    if (row.starts && row.starts <= t) return 'game started';
    if (row.rough && !S.rough) return 'rough fair value';
    if (o.out) return 'player out';
    if (!o.anyAge) {
      if (!row.expires) return 'no expiry on the quote';
      if (row.expires - t < S.minTtl * 1000) return 'quote expired or about to';
    }
    const key = String(row.key), game = gameOf(row), type = typeOf(S, board, row);
    const a = M.slips[key], b = type ? M.subjects[type.key] : null;
    if (a) return 'already sent';
    if (b && type.rank <= (b.rank || 0)) return 'this type already sent for the game';
    if (S.perGame > 0 && M.games[game] && M.games[game].n >= S.perGame) return 'game has its alerts';
    return null;
  }

  // One message at a time; Discord's limits are per webhook.
  let chain = Promise.resolve();
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function post(body, deadline, editId, png) {
    if (!S.webhook) throw new Error('DISCORD_WEBHOOK_URL is not set');
    for (let n = 0; n < 4; n++) {
      if (deadline && now() > deadline) throw new Error('quote expired before Discord took the message');
      let r;
      try {
        const [u, q] = S.webhook.split('?');
        // With a picture: Discord's multipart form, the message as payload_json and the PNG as files[0], which
        // the embed shows by its name (attachment://slip.png). An edit names it as the one attachment to keep,
        // so the old picture goes.
        let req = { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
        if (png) {
          const form = new FormData();
          form.append('payload_json', JSON.stringify(Object.assign({}, body, { attachments: [{ id: 0, filename: SLIP_FILE }] })));
          form.append('files[0]', new Blob([png], { type: 'image/png' }), SLIP_FILE);
          req = { body: form };
        }
        r = await doFetch(editId ? `${u}/messages/${editId}${q ? '?' + q : ''}` : `${u}?${q ? q + '&' : ''}wait=true`, Object.assign({
          method: editId ? 'PATCH' : 'POST', signal: AbortSignal.timeout(15000) }, req));
      } catch (e) {
        // The address is the secret: an error is named by kind, never by its text.
        if (n === 3) throw new Error('Discord could not be reached (' + (e && e.name || 'error') + ')');
        await wait(1000 * (n + 1));
        continue;
      }
      if (r.status === 429) {
        let s = parseFloat(r.headers.get('retry-after'));
        try { const j = await r.json(); if (Number.isFinite(j.retry_after)) s = j.retry_after; } catch (_) { /* header only */ }
        await wait(Math.min(60, Math.max(0.5, Number.isFinite(s) ? s : 2)) * 1000 + 100);
        continue;
      }
      if (r.status >= 500) { await wait(1000 * (n + 1)); continue; }
      if (!r.ok) throw new Error('Discord answered ' + r.status);
      // The bucket is empty: the next message waits for it to refill.
      if (r.headers.get('x-ratelimit-remaining') === '0') {
        const s = parseFloat(r.headers.get('x-ratelimit-reset-after'));
        if (Number.isFinite(s)) await wait(Math.min(10, s) * 1000);
      }
      try { return (await r.json()).id || null; } catch (_) { return null; }
    }
    throw new Error('Discord kept refusing the message (rate limit)');
  }

  // A slip already sent, priced again: its message is edited where it stands
  // when the EV is S.update points above the best the message has shown.
  // Never a new message, and nothing for a move down. Returns what it did, or null for a slip not sent before.
  function update(board, row, o) {
    const a = M.slips[String(row.key)];
    if (!a || !row || !(row.slip_x > 1) || !Number.isFinite(row.ev)) return null;
    if (!a.first || !(S.update > 0) || (row.starts && row.starts <= now())) return 'already sent';
    // Only a move up is said (Max, 11-19: a slip that moved down, or is no longer a play, is no use
    // to hear about: he has probably taken it already). a.shown is the best EV the message has shown.
    const gone = false;
    if (o.out || row.ev - a.shown < S.update / 100 - 1e-9) return 'already sent';
    if (!S.dry && !a.id) return 'already sent';   // its message is still on the way (or was sent before ids were kept)
    const prev = { shown: a.shown, gone: a.gone };
    a.shown = row.ev; a.gone = gone;
    save();
    const text = `${gone ? 'player out' : row.ev > a.first.ev ? 'moved up' : 'moved down'}: ` + line(board, row, o.game) + ` | was ${pct(a.first.ev)} at ${a.first.slip_x.toFixed(2)}x, fair ${a.first.fair}`;
    if (S.dry) { log('[novig-alert dry] ' + text); return 'message edited'; }
    chain = chain.catch(() => {}).then(() => message(board, row, { game: o.game, was: a.first, gone }))
      .then(m => post(m.body, null, a.id, m.png)).then(() => log('[novig-alert] ' + text))
      .catch(e => { lastError = e.message; log('[novig-alert] message not edited: ' + e.message); a.shown = prev.shown; a.gone = prev.gone; save(); });
    return 'message edited';
  }

  // A row a pass has just priced. o: { out, game }. Returns why it was not
  // sent, or null. The row is marked sent before the post, so the same pass
  // can't queue it twice; a post that fails takes the mark off again.
  function consider(board, row, o) {
    o = o || {};
    if (!S.enabled) return 'alerts off';
    if (!S.auto) return 'automatic alerts off';   // the button (push) still sends
    if (!S.dry && !S.webhook) return 'no webhook';
    prune();
    const moved = update(board, row, o);
    if (moved) return moved;
    const why = verdict(board, row, o);
    if (why) return why;
    const key = String(row.key), game = gameOf(row), type = typeOf(S, board, row), sub = type && type.key;
    const before = { sub: sub && M.subjects[sub], game: M.games[game] && Object.assign({}, M.games[game]) };
    const mark = { ev: row.ev, at: now(), starts: row.starts || 0, shown: row.ev, first: { ev: row.ev, slip_x: row.slip_x, fair: row.fair, at: now() } };
    M.slips[key] = mark;
    if (sub) M.subjects[sub] = Object.assign({ key, rank: type.rank }, mark);
    M.games[game] = { n: ((M.games[game] || {}).n || 0) + 1, at: now(), starts: row.starts || 0 };
    save();
    if (S.dry) { sent++; log('[novig-alert dry] ' + line(board, row, o.game)); return null; }
    const top = { username: BOOK_NAME[bookOf(board, row)] + ' Scan', avatar_url: avatar(S), allowed_mentions: { parse: [] } };
    chain = chain.catch(() => {}).then(() => message(board, row, { game: o.game }, top)).then(m => post(m.body, row.expires, null, m.png)).then(id => { if (M.slips[key] === mark) { mark.id = id; save(); } sent++; lastError = null; log('[novig-alert] sent ' + line(board, row, o.game)); })
      .catch(e => {
        lastError = e.message;
        log('[novig-alert] not sent: ' + e.message);
        delete M.slips[key];
        if (sub) { if (before.sub) M.subjects[sub] = before.sub; else delete M.subjects[sub]; }
        if (before.game) M.games[game] = before.game; else delete M.games[game];
        save();
      });
    return null;
  }

  // The page's "Send test alert" button: one message, marked TEST, with a real
  // row's numbers when a board has one. Works whether or not alerts are on.
  async function test(board, row, game) {
    const stand = { key: 'test', player: 'Test Player', team: 'TST', label: '20+ PTS · 3+ 3PM', starts: now() + 3600e3,
                    legs: [{ id: 'x', fair: -120 }, { id: 'y', fair: 150 }], fair: 220, fair_x: 3.2, slip_x: 3.45, ev: 0.078, qk: 0.8,
                    at: now() / 1000, expires: now() + 30000 };
    const r = row || stand, b = row ? board : 'nba';
    if (S.dry) { log('[novig-alert dry] TEST ' + line(b, r, game)); return { ok: true, dry: true }; }
    const m = await message(b, r, { game, test: true }, { username: 'Novig Scan', avatar_url: avatar(S), allowed_mentions: { parse: [] } });
    await post(m.body, null, null, m.png);
    return { ok: true, dry: false };
  }

  // The page's Discord button on a slip (Max, 11-30: a "push to Discord" button on Novig and Kalshi): that
  // one slip as a message, now, whatever its EV, whether or not alerts are on, and on any board, the
  // Kalshi ones included. It is not kept as sent: pressing again posts again, and the alerts' own
  // once-a-slip rule is left as it was.
  async function push(board, row, game) {
    if (!row || !(row.slip_x > 1) || !Number.isFinite(row.ev)) throw new Error('that slip has no price to send');
    if (S.dry) { log('[novig-alert dry] PUSHED ' + line(board, row, game)); return { ok: true, dry: true }; }
    // (the chain itself never stays rejected: a failed push used to make the next automatic alert be skipped)
    const posted = chain.catch(() => {}).then(() => message(board, row, { game }, { username: BOOK_NAME[bookOf(board, row)] + ' Scan',
      avatar_url: avatar(S), allowed_mentions: { parse: [] } })).then(m => post(m.body, null, null, m.png));
    chain = posted.catch(() => {});
    await posted;
    log('[novig-alert] pushed ' + line(board, row, game));
    return { ok: true, dry: false };
  }

  const status = () => ({ enabled: S.enabled, auto: S.auto, dry: S.dry, webhook: !!S.webhook, sports: S.sports, minEv: S.minEv,
                          minEvPts3: S.minEvPts3, oneType: S.oneType, update: S.update, perGame: S.perGame, sent, lastError });
  return { S, consider, verdict, test, push, status, heading, gameName, embed: (b, r, x) => embed(S, b, r, x), flush: () => chain };
}

module.exports = { create, settings, isPts3, gameOf, gameName, teamNames, embed, drawSlip, BOARD_NAME, heading, kalshiWords };

// node novigAlerts.js --dry [boards.json]: the saved boards' rows that would
// alert now, whatever their age (a saved quote has long expired). Posts nothing.
if (require.main === module) {
  const args = process.argv.slice(2);
  if (!args.includes('--dry')) { console.log('usage: node novigAlerts.js --dry [novig_scan_boards.json]'); process.exit(1); }
  const f = args.find(a => !a.startsWith('--')) || path.join(process.env.NBA_DATA_DIR || '/data/nba', 'novig_scan_boards.json');
  const boards = JSON.parse(fs.readFileSync(f, 'utf8'));
  const A = create({ env: Object.assign({}, process.env, { ALERTS_ENABLED: '1', ALERTS_DRY_RUN: '1' }) });
  let n = 0, would = 0;
  for (const [k, b] of Object.entries(boards)) {
    const [board, wide] = k.split(':');
    if (wide === '1') continue;
    for (const row of (b.rows || []).slice().sort((x, y) => y.ev - x.ev)) {
      n++;
      const why = A.verdict(board, row, { anyAge: true });
      if (!why) { would++; A.S.enabled = true; row.expires = Date.now() + 30000; A.consider(board, row, {}); }
    }
  }
  console.log(`${would} of ${n} saved rows would alert (EV ${A.S.minEv}%, Points + Threes ${A.S.minEvPts3}%)`);
}
