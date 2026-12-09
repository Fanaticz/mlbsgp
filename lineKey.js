// One key for an NBA game line, whatever book words it (Max, 12-4: "we need a key to match all books wording so we
// make sure we get all the lines and SGPs in"). The key itself is .claude/skills/nba-sgp-fv/line_key.json, read here
// and by the scans (game_lines.py and each exchange's reader), so the server and the scans name a line alike:
// "tt|DAL|108.5" (DAL over 108.5 points), "over||224.5" (the game total), "cover|SAS|8.5" (SAS wins by over 8.5:
// "SAS -8.5"; its No "DAL +8.5"), "win|DAL|0", h1 in front for the first half.
// This file is Pikkit's side: its books' markets as Pikkit words them (the key's "pikkit" regexes), and every name a
// book has used for each team (the key's "teams").
const path = require('path');
const KEY = require(path.join(__dirname, '.claude', 'skills', 'nba-sgp-fv', 'line_key.json'));

const RE = {};
for (const [k, v] of Object.entries(KEY.pikkit)) if (!k.startsWith('_')) RE[k] = new RegExp(v, 'i');
const TEAMS = KEY.teams;
const NICK = Object.fromEntries(Object.entries(TEAMS).map(([c, t]) => [c, t.nick.toLowerCase()]));
const SIDES = new Set(['over', 'under', 'yes', 'no', 'home', 'away']);
const has = (w, n) => (' ' + w + ' ').includes(' ' + String(n).toLowerCase().replace(/-/g, ' ') + ' ');

// The key's code of a team from a book's words ("Mavericks", "Dallas Mavericks", "DAL", "Mavs"), among `two` (the
// game's codes) or every team: nicknames first, then the other names and codes, then the city. null where the words
// name none, or more than one, at the same step.
// tbl: a college game's own two teams (college()), in place of the key's NBA teams.
function teamIn(words, two, tbl) {
  if (tbl) return collegeIn(words, two, tbl);
  const w = ' ' + String(words || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  const pool = (two || Object.keys(TEAMS)).filter(c => TEAMS[c]);
  for (const names of [c => [TEAMS[c].nick], c => TEAMS[c].also.concat([c]), c => [TEAMS[c].city]]) {
    const hit = pool.filter(c => names(c).some(n => has(w, n.toLowerCase().replace(/[^a-z0-9 ]+/g, ' '))));
    if (hit.length === 1) return hit[0];
  }
  return null;
}
// College basketball and football (Max, 12-9, a CBB card with no other books' prices under its legs: "still dont see
// FV from pikkit"; "fix"): no key lists every college team, so a game's two teams are named as Novig names them
// ("Utah State", "BYU"), with their full names where the row has them (team_names). Words are compared loosely:
// "State" and "St" alike, "Saint" and "St" alike, punctuation out.
const cnorm = s => ' ' + String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\b(state|saint)\b/g, 'st')
  .replace(/\s+/g, ' ').trim() + ' ';
function college(away, home, full) {
  const t = {};
  for (const c of [away, home]) t[c] = { names: [...new Set([c].concat(full && full[c] ? [full[c]] : []).map(cnorm).filter(n => n.trim()))] };
  return t;
}
// The team the words name: the one with the longest name in them (so "Kansas St" is Kansas State, not Kansas), or null.
function collegeIn(words, two, tbl) {
  const w = cnorm(words);
  let best = null, len = 0, tie = false;
  for (const c of (two || Object.keys(tbl)).filter(x => tbl[x])) for (const n of tbl[c].names) {
    if (!w.includes(n)) continue;
    if (n.length > len) { best = c; len = n.length; tie = false; } else if (n.length === len && c !== best) tie = true;
  }
  return tie ? null : best;
}
// A code as the key has it, from any book's own code for the team ("SA" -> "SAS"), or null.
function code(c) {
  c = String(c || '').toUpperCase();
  if (TEAMS[c]) return c;
  const hit = Object.entries(TEAMS).find(([, t]) => t.also.some(a => a.toUpperCase() === c));
  return hit ? hit[0] : null;
}

// Every pick of a Pikkit /event/odds answer that reads as one of the game's lines, as { id, key, yes, words, odds }
// (yes: the pick is the line's Yes side), and the markets it could not read ({ words: picks }), for the probe.
// A Pikkit market is { display_name, name, outcomes }, its picks { _id, name: over | under | home | away, value,
// odds, short_display_name }, or rows { value, outcomes: [picks] } (nvPkOutcomes).
function gamePicks(data, away, home, tbl) {
  const two = [away, home], out = [], skipped = {}, seen = new Set();
  const skip = (why, n) => { skipped[why] = (skipped[why] || 0) + (n || 1); };
  const one = (o, mname, rowVal) => {
    if (!o || typeof o !== 'object' || o._id == null || seen.has(String(o._id))) return;
    seen.add(String(o._id));
    const side = String(o.name || '').toLowerCase();
    if (!SIDES.has(side)) return skip(mname + ' (pick "' + side + '")');
    if (RE.skip.test(mname)) return skip(mname);
    const h1 = RE.h1.test(mname) ? 'h1' : '';
    const v = o.value != null && Number.isFinite(Number(o.value)) ? Number(o.value) : rowVal != null && Number.isFinite(Number(rowVal)) ? Number(rowVal) : null;
    const who = teamIn(String(o.short_display_name || '') + ' ' + String(o.display_name || ''), two, tbl);
    const words = (String(o.short_display_name || o.display_name || '') + ' ' + side + ' ' + (v != null ? v : '') + ' · ' + mname).replace(/\s+/g, ' ').trim().slice(0, 90);
    let key = '', yes = true;
    if ((side === 'over' || side === 'under') && v != null && (RE.tt.test(mname) || RE.over.test(mname))) {
      // a team's total names the team in the market's words or the pick's
      const team = RE.tt.test(mname) ? (teamIn(mname, two, tbl) || who) : teamIn(mname, two, tbl);
      if (RE.tt.test(mname) && !team) return skip(mname + ' (no team)');
      if (h1 && team) return skip(mname + ' (a team\'s first half)');
      key = team ? `tt|${team}|${Math.abs(v)}` : `${h1}over||${Math.abs(v)}`;
      yes = side === 'over';
    } else if ((side === 'home' || side === 'away') && RE.win.test(mname) && !/spread|handicap/.test(mname)) {
      if (h1) return skip(mname + ' (a first-half winner: a tie at the half)');
      key = `win|${side === 'home' ? home : away}|0`;
    } else if ((side === 'home' || side === 'away') && RE.cover.test(mname) && v != null && v !== 0) {
      const tm = side === 'home' ? home : away, other = side === 'home' ? away : home;
      key = `${h1}cover|${v < 0 ? tm : other}|${Math.abs(v)}`;
      yes = v < 0;
    } else return skip(mname);
    out.push({ id: String(o._id), key, yes, words: words + ' => ' + key + (yes ? '' : ' (No)'), odds: o.odds });
  };
  const walk = (x, d) => {
    if (!x || typeof x !== 'object' || d > 12 || out.length > 3000) return;
    if (Array.isArray(x)) { for (const y of x) walk(y, d + 1); return; }
    if (Array.isArray(x.outcomes) && (x.display_name || x.name) && !SIDES.has(String(x.name || '').toLowerCase())) {
      const mname = (String(x.display_name || '') + ' ' + String(x.name || '')).replace(/_/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
      for (const o of x.outcomes) {
        if (o && Array.isArray(o.outcomes)) o.outcomes.forEach(q => one(q, mname, o.value));
        else one(o, mname, null);
      }
      return;
    }
    for (const v of Object.values(x)) if (v && typeof v === 'object') walk(v, d + 1);
  };
  walk(data, 0);
  // a "win" line has a pick for each team: each is the other's No
  const wins = out.filter(p => p.key.startsWith('win|'));
  if (wins.length === 2) wins.forEach((p, i) => { p.other = wins[1 - i].id; });
  return { picks: out, skipped };
}

module.exports = { KEY, NICK, teamIn, code, gamePicks, college, cnorm };
