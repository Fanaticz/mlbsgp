// One naming for the whole app, BestBook's (.claude/skills/nba-sgp-fv/names.json; docs/naming_plan.md). names.py is this
// file in Python, and scripts/names_check.py holds the two to the same answers. Nothing reads this yet.
//   lineId('nba', '2026-12-25', 'SAS', 'NYK', 'team_total', 'full', 'NYK', 100.5) -> "nba:2026-12-25-SAS-NYK/team_total/full/NYK/100.5"
'use strict';
const NAMES = require('./.claude/skills/nba-sgp-fv/names.json');
const TYPES = NAMES.types, PERIODS = NAMES.periods, has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const OLD = new Map();
for (const [t, v] of Object.entries(TYPES)) for (const c of v.old) for (const lg of v.leagues) OLD.set(c + '|' + lg, t);
const LINE = /^([a-z]+):(\d{4}-\d\d-\d\d)-([^/]+)-([^/-]+)\/([a-z0-9_]+)\/([a-z0-9]+)\/([^/]+)\/(-|-?\d+(?:\.\d+)?)$/;

// A game's day in New York (no game starts between midnight and 5 AM there).
const day = startsMs => new Date(startsMs - 5 * 3600e3).toISOString().slice(0, 10);
const eventId = (league, date, away, home) => `${league}:${date}-${away}-${home}`;
function lineId(league, date, away, home, type, period, subject, line) {
  period = period || 'full';
  if (!has(TYPES, type) || !has(PERIODS, period)) throw new Error(`no such name: ${type} ${period}`);
  if (type === 'spread' && !(line != null && Number(line) < 0)) throw new Error('a spread is filed under the team laying the points');
  return `${eventId(league, date, away, home)}/${type}/${period}/${subject || '-'}/${line == null ? '-' : Number(line)}`;
}
// A line's id taken apart, or null where it is not one.
function parse(s) {
  const m = LINE.exec(s || '');
  if (!m || !has(TYPES, m[5]) || !has(PERIODS, m[6])) return null;
  return { league: m[1], date: m[2], away: m[3], home: m[4], type: m[5], period: m[6], subject: m[7] === '-' ? null : m[7], line: m[8] === '-' ? null : Number(m[8]) };
}
// A player's id from any spelling: "Karl-Anthony Towns" -> "karl-anthony towns", "CJ Stroud Jr. (HOU)" -> "cj stroud".
const playerId = name => String(name || '').normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/['.]/g, '')
  .replace(/\s+/g, ' ').trim().replace(/ (?:jr|sr|ii|iii|iv|v)$/, '');
// What two spellings of one man are matched by: his id's letters, through the one list of aliases. Not shown, not kept.
function playerKey(name, league) {
  let k = playerId(name).replace(/[^a-z0-9]/g, '');
  if (has(NAMES.players.all, k)) k = NAMES.players.all[k];
  const own = league && league !== 'all' && league !== '_about' && NAMES.players[league];
  return own && has(own, k) ? own[k] : k;
}
// The app's old stat code as [type, period], or null. A first half's or quarter's winner is three-way (a tie loses);
// "h1ml" is the two-way one, where a tie is no bet.
function fromOld(code, league) {
  const m = /^(h[12]|q[1-4])(.+)$/.exec(code || ''), pre = m ? m[1] : '', rest = m ? m[2] : code;
  const t = pre && rest === 'win' ? 'moneyline_3way' : OLD.get(rest + '|' + league);
  return t ? [t, NAMES.old_periods[pre]] : null;
}
module.exports = { NAMES, TYPES, PERIODS, day, eventId, lineId, parse, playerId, playerKey, fromOld };
