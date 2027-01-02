'use strict';
// Telling that two bets are the same one. A bet of Pikkit's (betExport.js reads it), an "I bet" note and a slip on a
// board each word their legs their own way; here each is read down to one key, so server.js can match them:
//   nvBetSig     one player's props, or an NFL slip (nvNflSig: its props and its game lines)
//   nvSoccerSame a soccer slip, its teams matched by name
//   nvPairSig    two players' legs, each by its own player
// Taken out of server.js as it stood (12-24), the names kept. What is done with a match (the ledger, the flags, a
// board's row for a bet) is still there: nvSameBet, nvExportRow, nvLedgerNoteOfExport. Reads only: no files, no
// network, no timers, nothing kept between calls.
//
// create({ NV_PY_LEAGUE, nvNorm, nvLegSide }): three of server.js's own small functions (a board's sport, a player's
// name made plain, a leg's side), all set above the place it calls this.

function create({ NV_PY_LEAGUE, nvNorm, nvLegSide }) {
  // ---- The bets of an export file ---------------------------------------------------------------------------
  // Max, 12-2, a screenshot of a bet tracker's open bets (Pikkit: every linked book in one list): "I can export
  // my bets. Can you make them save when I do? Make sure to not double count Kalshi". The tracker's export is one
  // CSV row a bet (betExport.js read it until 12-9; only readPikkit is left there). nvLedgerImport kept its bets in the ledger (now fed by the Pikkit sync; the import route is retired), so a
  // Novig, ProphetX or other book's bet is saved without an "I bet" note pressed for it, with the book's own
  // dollars, price and result. Sending the same file, or a later one, again adds nothing twice.
  // The file is the record (Max, 12-2: "Sometimes I round on the bot. So make this the source of truth always"):
  // where a bet of the file is one already kept from a typed note, the dollars, the price and the result are the
  // file's, at every read, and the note's own are kept aside (noted). What is not counted twice:
  //   the file    a bet is known by the file's own id for it (xid): read again, it is brought up to date (a
  //               result, once it has one) and not added.
  //   a note      a file's bet that is an "I bet" note already kept (the same book, the same legs, made within
  //               three hours of it; the nearest in time where a slip was bet more than once) is that note: the
  //               note keeps its fair value and its slip, and takes the file's dollars, price and result. A note
  //               that comes in after the file finds its bet the same way (nvLedgerNoteOfExport).
  //   Kalshi      a Kalshi row is never added. One that is a typed note already kept gives that note its numbers,
  //               as on any book; one that is a Bet button buy is known as it and changes nothing (the buy is
  //               kept as Kalshi filled it, fee and all). Any other is left out: the account itself is read for
  //               Kalshi (the open positions, the settlements, "Bring in Kalshi's history"), and the file has no
  //               ticker to tell its row from a combo that comes in that way.
  // A bet from the file has no fair value (none was kept when it was made): as with Kalshi's history, it counts
  // in the results and the dollars in, not in the edges. Where a board has a row with its legs (one NBA player's
  // own props: nvExportRow), the bet takes that row: its game's start, its correlation, and so a close and a
  // result off the box score, and today's fair value on the Open bets page.
  const NV_STAT1 = { points: 'pts', rebounds: 'reb', assists: 'ast', threes: 'tpm', PRA: 'pra', 'pts + reb': 'pr', 'pts + ast': 'pa', 'reb + ast': 'ra', steals: 'stl', blocks: 'blk', 'steals + blocks': 'stk', 'double-double': 'dd',
    'rec yards': 'yds', 'pass yards': 'pyds', 'rush yards': 'ryds', 'rush + rec yards': 'rry', receptions: 'rec', 'longest reception': 'long', TD: 'td', 'pass att': 'att', completions: 'cmp', 'pass TD': 'ptd', carries: 'car' };
  // An NFL slip, known the same way whoever wrote it (Max, 12-3: Pikkit's "KC -1.5 · Spread · over 6.5 carries" and
  // "over 0.5 TD · over 19.5 rush yards" sat unpriced beside the boards' own rows of them): each prop leg by its
  // player's last name (the leg's own, as "Williams 4+ REC", else the slip's player), stat, line and side; each game
  // line by its kind, team and number (a spread's signed: "KC -1.5"; "1H" ones apart). '' where a leg can't be read.
  const NV_NFL_PROPS = new Set(['rec', 'yds', 'td', 'att', 'cmp', 'pyds', 'ptd', 'car', 'ryds', 'rry', 'long']);
  const NV_NFL_TEAM = { LA: 'LAR', JAC: 'JAX', WAS: 'WSH', ARZ: 'ARI', NWE: 'NE', GNB: 'GB', KAN: 'KC', SFO: 'SF', TAM: 'TB', NOR: 'NO', LVR: 'LV', SDG: 'LAC' };
  // A team by its code, its nickname or its full name (Max, 12-3, Daniels · TEN moneyline: "this should be an easy SGP to
  // price via pikkit. no Ten ML is wild"): Pikkit words a game's picks by team name ("Titans", "Tennessee Titans"), the
  // boards by code ("TEN"), so a code alone never met them.
  const NV_NFL_NICK = { ARI: 'cardinals', ATL: 'falcons', BAL: 'ravens', BUF: 'bills', CAR: 'panthers', CHI: 'bears', CIN: 'bengals', CLE: 'browns',
    DAL: 'cowboys', DEN: 'broncos', DET: 'lions', GB: 'packers', HOU: 'texans', IND: 'colts', JAX: 'jaguars', KC: 'chiefs', LV: 'raiders',
    LAC: 'chargers', LAR: 'rams', MIA: 'dolphins', MIN: 'vikings', NE: 'patriots', NO: 'saints', NYG: 'giants', NYJ: 'jets', PHI: 'eagles',
    PIT: 'steelers', SF: '49ers', SEA: 'seahawks', TB: 'buccaneers', TEN: 'titans', WSH: 'commanders' };
  const NV_NFL_BYNICK = Object.fromEntries(Object.entries(NV_NFL_NICK).map(([c, n]) => [n, c]).concat([['niners', 'SF'], ['bucs', 'TB'], ['jags', 'JAX'], ['pats', 'NE'], ['commies', 'WSH']]));
  const nvNflTeam = t => {
    const raw = String(t || '').trim(), c = raw.toUpperCase().replace(/[^A-Z]/g, '');
    if (NV_NFL_TEAM[c]) return NV_NFL_TEAM[c];
    if (NV_NFL_NICK[c]) return c;
    const w = raw.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean), nick = w.map(x => NV_NFL_BYNICK[x]).find(Boolean);
    return nick || c;
  };
  // (names and legs come round thousands of times, a bet held against every other: each is worked out once)
  const kept = (map, key, make) => { let v = map.get(key); if (v === undefined) { v = make(); if (map.size >= 20000) map.clear(); map.set(key, v); } return v; }, LASTS = new Map(), LEGKEYS = new Map();
  const nvLastName = n => kept(LASTS, String(n || ''), () => lastNameOf(n));
  const lastNameOf = n => { const w = String(n || '').normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase().replace(/['.]/g, '').split(/[^a-z0-9]+/).filter(x => x && !/^(jr|sr|ii|iii|iv|v)$/.test(x)); return w.length ? w[w.length - 1] : ''; };
  const nvNflLegKey = (L, player) => kept(LEGKEYS, JSON.stringify([L.stat, L.text, typeof L.line + L.line, nvLegSide(L), L.who, player]), () => nflLegKeyOf(L, player));
  function nflLegKeyOf(L, player) {
    const st = NV_STAT1[L.stat] || String(L.stat || ''), t = String(L.text || '').trim(), num = v => (Number.isFinite(Number(v)) ? String(Number(v)) : '');
    const side = nvLegSide(L) === 'under' ? 'under' : 'over', h1 = /\b(1h|1st half|first half)\b/i.test(t) || /^h1/.test(st) ? 'h1' : '';
    let m;
    if (NV_NFL_PROPS.has(st)) {
      if (!Number.isFinite(Number(L.line))) return '';
      // the leg's own player: Pikkit's (who), else a board leg's text that starts with his last name
      const own = L.who ? nvLastName(L.who) : (m = t.match(/^((?:St\. )?[A-Z][A-Za-z.'-]+)\s/)) && !/^(over|under|anytime|no|yes)$/i.test(m[1]) ? nvLastName(m[1]) : '';
      const who = own || nvLastName(player);
      return who ? `${who}|${st}|${num(L.line)}|${side}` : '';
    }
    if (st === 'cover' || st === 'h1cover' || st === 'spread') {
      if ((m = t.match(/^\s*([A-Z]{2,4})\s+([+-]\d+(?:\.\d+)?)/))) return `${h1}cover|${nvNflTeam(m[1])}|${num(m[2])}`;
      return L.who && Number.isFinite(Number(L.line)) ? `${h1}cover|${nvNflTeam(L.who)}|${num(L.line)}` : '';
    }
    if (st === 'win' || st === 'h1win' || st === 'moneyline') {
      const team = (m = t.match(/^\s*([A-Z]{2,4})\b/)) && NV_NFL_NICK[nvNflTeam(m[1])] ? m[1] : L.who || (m && m[1]);
      return team ? `${h1}win|${nvNflTeam(team)}` : '';
    }
    if (st === 'tt' || st === 'team total') {
      const team = (m = t.match(/^\s*([A-Z]{2,4})\s+team total/i)) ? m[1] : L.who, ln = (m = t.match(/\b(?:over|under)\s+(\d+(?:\.\d+)?)/i)) ? m[1] : L.line;
      return team && num(ln) ? `${h1}tt|${nvNflTeam(team)}|${num(ln)}|${side}` : '';
    }
    if (st === 'over' || st === 'h1over' || st === 'total') {
      const ln = (m = t.match(/\b(?:over|under)\s+(\d+(?:\.\d+)?)/i)) ? m[1] : L.line, sd = m ? (/^o/i.test(m[0]) ? 'over' : 'under') : side;
      return num(ln) ? `${h1}total|${num(ln)}|${sd}` : '';
    }
    return '';
  }
  function nvNflSig(b) {
    const legs = b && Array.isArray(b.legs) ? b.legs : [];
    if (!legs.length || !legs.some(L => L && NV_NFL_PROPS.has(NV_STAT1[L.stat] || L.stat))) return '';
    const keys = legs.map(L => (L ? nvNflLegKey(L, b.player) : ''));
    return keys.every(Boolean) ? 'nfl:' + keys.sort().join(',') : '';
  }
  // What a kept bet is known by against another: who, and each leg's stat, line and side. '' where the legs can't say.
  // One leg as a slip's sig has it: one name a stat, whatever the book calls it.
  const nvSigLeg = L => { const st = NV_STAT1[L.stat] || L.stat; return `${st}|${st !== 'dd' && Number.isFinite(L.line) ? L.line : ''}|${L.side === 'under' ? 'under' : 'over'}`; };
  function nvBetSig(b) {
    const nfl = nvNflSig(b);
    if (nfl) return nfl;
    const legs = b && Array.isArray(b.legs) ? b.legs : [];
    if (!legs.length || !b.player || !legs.every(L => L && L.stat && (Number.isFinite(L.line) || L.stat === 'dd' || L.stat === 'double-double'))) return '';
    return String(b.player).split(' + ').map(nvNorm).sort().join('+') + ':' + legs.map(nvSigLeg).sort().join(',');
  }
  // A soccer slip, known the same way whoever wrote it (Max, 12-11, Pikkit's "ALA · Moneyline (3-Way) · Over 1.5 · Total ·
  // Under 4.5 · ALA Team Total Corners · Over 4.5 · LEV Team Total Corners" sat "not priced: no slip on the boards has
  // these legs" beside Novig's "Deportivo Alavés win · Deportivo Alavés U4.5 corners · Levante O4.5 corners · o1.5", and
  // its card said "No bets": "Pikkit and app don't match all soccer games"). A board's leg says its kind (scan.py
  // soccer_leg_text: ml, dr, tot, btts, tt, spr, h1, crn, ctot) and its team in full; Pikkit's says the team in three
  // letters ("ALA", "LEV", "AUX" for Austin FC) and the market in words. Each leg is read to { kind, team, line, side };
  // the teams are matched by nvSoccerTeams. Matched by the legs, the price no longer has to be within 3% (the board
  // showed +871, Pikkit kept +914).
  const NV_SOCCER_KINDS = new Set(['ml', 'dr', 'tot', 'btts', 'tt', 'spr', 'h1', 'crn', 'ctot']);
  const nvSoccerBoard = league => NV_PY_LEAGUE(String(league || '')) === 'soccer';
  const nvFlatName = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\x00-\x7f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  function nvSoccerLeg(L) {
    if (!L) return null;
    const t = String(L.text || '').replace(/\s+/g, ' ').trim(), side = L.side === 'under' ? 'under' : 'over', num = v => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);
    let m;
    if (NV_SOCCER_KINDS.has(L.stat)) {   // a board's own leg
      const k = L.stat;
      if (k === 'ml') return { kind: 'ml', team: t.replace(/\s+(not to )?win$/i, ''), line: null, side: /not to win$/i.test(t) ? 'under' : 'over' };
      if (k === 'dr') return { kind: 'dr', team: '', line: null, side: 'over' };
      if (k === 'btts') return { kind: 'btts', team: '', line: null, side };
      if (k === 'spr') return (m = t.match(/^(.*\S)\s+([+-]\d+(?:\.\d+)?)$/)) ? { kind: 'spr', team: m[1], line: Number(m[2]), side: 'over' } : null;
      if (k === 'tt' || k === 'crn') return (m = t.match(/^(.*\S)\s+[OU]\d/)) && num(L.line) !== null ? { kind: k, team: m[1], line: num(L.line), side } : null;
      return num(L.line) !== null ? { kind: k, team: '', line: num(L.line), side } : null;   // tot, h1, ctot
    }
    // Pikkit's (betExport.js legOf): its words, its stat, and the team before the market (L.who)
    const who = String(L.who || '').trim(), st = String(L.stat || ''), line = num(L.line);
    if (/\bdraw\b/i.test(t) && !/no bet/i.test(t)) return { kind: 'dr', team: '', line: null, side: 'over' };
    if (/both teams/i.test(t)) return { kind: 'btts', team: '', line: null, side: /\bno\b/i.test(t) ? 'under' : 'over' };
    if (/corners/i.test(t)) {
      if (line === null) return null;
      return /team total/i.test(t) || (who && !/^total$/i.test(who)) ? (who ? { kind: 'crn', team: who.replace(/\bcorners\b/i, '').trim(), line, side } : null) : { kind: 'ctot', team: '', line, side };
    }
    if (st === 'moneyline') return who ? { kind: 'ml', team: who, line: null, side: 'over' } : null;
    if (st === 'spread') return who && line !== null ? { kind: 'spr', team: who, line, side: 'over' } : null;
    if (st === 'team total') return who && line !== null ? { kind: 'tt', team: who, line, side } : null;
    if ((st === 'total' || st === 'g' || /\btotal\b/i.test(t)) && line !== null) return { kind: /\b(1st|first) half\b|\b1h\b/i.test(t) ? 'h1' : 'tot', team: '', line, side };
    return null;
  }
  // How well a team's short name (Pikkit's "ALA", "TFC", "AUX") fits a full one ("Deportivo Alavés", "Toronto FC", "Austin
  // FC"): 3 a word starts with it, 2 the words' first letters start with it, 1 its letters in order from a word's first, 0 none.
  function nvAbbrFit(ab, full) {
    const a = nvFlatName(ab).replace(/ /g, ''), f = nvFlatName(full), words = f.split(' ').filter(Boolean);
    if (!a || !words.length) return 0;
    if (words.some(w => w.startsWith(a)) || f.replace(/ /g, '').startsWith(a)) return 3;
    if (words.length > 1 && words.map(w => w[0]).join('').startsWith(a)) return 2;
    const s = words.join('');
    for (let k = 0, i = 0; k < words.length; i += words[k].length, k++) {
      if (s[i] !== a[0]) continue;
      let j = 1;
      for (let q = i + 1; q < s.length && j < a.length; q++) if (s[q] === a[j]) j++;
      if (j === a.length) return 1;
    }
    return 0;
  }
  // A slip's two teams in full ("Deportivo Alavés v Levante": the board's player). Pikkit's short names are put to them
  // the one way round that fits better; where both ways fit as well (or neither), the legs can't be read: null. One short
  // name that fits neither is the other team (Pikkit's "AUX" beside "TFC" on Toronto FC v Austin FC: "aux" is in neither).
  function nvSoccerTeams(full, shorts) {
    const F = String(full || '').split(/\s+v(?:s\.?)?\s+/i).map(s => s.trim()).filter(Boolean);
    const S = [...new Set(shorts.filter(Boolean))];
    const map = new Map();
    if (F.length !== 2) return null;
    for (const s of S) { const i = F.findIndex(f => nvFlatName(f) === nvFlatName(s)); if (i >= 0) map.set(s, F[i]); }   // already in full
    const left = S.filter(s => !map.has(s));
    if (!left.length) return map;
    if (left.length > 2) return null;
    const fit = (s, f) => nvAbbrFit(s, f);
    if (left.length === 1) {
      const s = left[0], a = fit(s, F[0]), b = fit(s, F[1]);
      if (a === b) return null;
      map.set(s, a > b ? F[0] : F[1]);
      return map;
    }
    const [s, u] = left, one = fit(s, F[0]) + fit(u, F[1]), two = fit(s, F[1]) + fit(u, F[0]);
    if (one === two) return null;
    map.set(s, one > two ? F[0] : F[1]); map.set(u, one > two ? F[1] : F[0]);
    return map;
  }
  // Is a (a bet or note, its legs) the soccer slip b (a board's row, or a note: player "Fav v Dog")? true, false, or null
  // where either's legs can't be read as soccer's. The full names come from whichever has them; with none on either, the
  // short names must be the same.
  function nvSoccerSame(a, b) {
    const la = (a && Array.isArray(a.legs) ? a.legs : []).map(nvSoccerLeg), lb = (b && Array.isArray(b.legs) ? b.legs : []).map(nvSoccerLeg);
    if (!la.length || !lb.length || la.includes(null) || lb.includes(null)) return null;
    if (la.length !== lb.length) return false;
    const full = [a, b].map(x => (/\s+v(?:s\.?)?\s+/i.test(String((x && x.player) || '')) ? String(x.player) : (x && x.row && / v /i.test(String(x.row.player || '')) ? String(x.row.player) : '')));
    const F = full[0] || full[1];
    let name = s => nvFlatName(s);
    if (F) {
      const m = nvSoccerTeams(F, la.concat(lb).map(L => L.team));
      if (!m) return null;
      name = s => (s ? nvFlatName(m.get(s) || s) : '');
    }
    const key = L => `${L.kind}|${name(L.team)}|${L.line === null ? '' : L.line}|${L.side}`;
    return la.map(key).sort().join(',') === lb.map(key).sort().join(',');
  }
  const nvIsSoccer = b => !!b && (b.lg === 'soccer' || nvSoccerBoard(b.board) || (Array.isArray(b.legs) && b.legs.length > 0 && b.legs.every(L => L && NV_SOCCER_KINDS.has(L.stat))));
  // An NHL pair (Max, 12-11, "Alex Laferriere + Artemi Panarin · Laferriere 1+ PTS · Panarin 2+ PTS ... Synced from Pikkit,
  // and not priced"): each leg by its own skater, so "Laferriere 1+ PTS · Panarin 2+ PTS" is not the same pair the other
  // way round. A board's teammates row has its legs in its players' order; Pikkit's leg names its skater (L.who).
  function nvPairSig(b) {
    const who = String((b && b.player) || '').split(' + ').map(s => s.trim()).filter(Boolean), legs = b && Array.isArray(b.legs) ? b.legs : [];
    if (who.length < 2 || legs.length !== who.length) return '';
    const parts = legs.map((L, i) => {
      if (!L || !L.stat || !Number.isFinite(Number(L.line))) return null;
      const own = L.who ? nvLastName(L.who) : nvLastName(who[i]), st = NV_STAT1[L.stat] || L.stat;
      return own ? `${own}|${st}|${Number(L.line)}|${L.side === 'under' ? 'under' : 'over'}` : null;
    });
    return parts.includes(null) ? '' : 'pair:' + parts.sort().join(',');
  }
  const NV_EXPORT_SAME_MS = 3 * 3600 * 1000;
  // Is a note (a, kept with its slip) the bet b of a file? The same book; then the same legs within three hours,
  // or, where either's legs can't be compared (a game line, a slip the file words its own way), made within five
  // minutes at the same price to 2%.
  // A flag is the slip's, not a book's (Max, 12-8: "I don't care what book I bet it on. Tag it as both and when Pikkit
  // sync comes through, match it"): a flagged note (an "I bet" with no dollars) is the bet of a book Pikkit's sync keeps
  // (NV_PK_SYNC) whatever board it was pressed on, by its legs alone. With no flag, the books must be the same.
  const NV_SAME_LG = new Set(['nba', 'nfl', 'nhl', 'cbb', 'cfb', 'soccer', 'tennis', 'mlb', 'wnba']);
  // Whether a bet names any of these players (one, or "A + B"): its own player, or a leg's player (Pikkit's legs: who).
  // By last name, as the books word a name their own way ("P.J. Washington", "PJ Washington Jr.").
  function nvNamesPlayer(bet, players) {
    const last = n => nvFlatName(n).split(' ').filter(w => !/^(jr|sr|ii|iii|iv|v)$/.test(w)).slice(-1)[0] || '';
    const want = String(players || '').split(' + ').map(last).filter(Boolean);
    if (!want.length || !bet) return false;
    const have = [String(bet.player || ''), ...(Array.isArray(bet.legs) ? bet.legs.map(L => String((L && L.who) || '')) : [])]
      .flatMap(n => n.split(' + ')).map(n => nvFlatName(n).split(' ')).filter(w => w.length && w[0]);
    return want.some(w => have.some(h => h.includes(w)));
  }

  return { NV_STAT1, NV_NFL_PROPS, NV_NFL_NICK, nvNflTeam, nvLastName, nvNflLegKey, nvNflSig, nvSigLeg, nvBetSig,
    nvSoccerBoard, nvSoccerSame, nvIsSoccer, nvPairSig, NV_EXPORT_SAME_MS, NV_SAME_LG, nvNamesPlayer };
}

module.exports = { create };
