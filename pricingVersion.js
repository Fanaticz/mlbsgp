'use strict';
// Which pricing made a number (12-24, Max: "Whatever you think", on a stamp that says so). Every reading the database
// keeps carries this id (scans.pv), so results before and after a pricing change can be told apart: they were one pile.
//
//   version(root, env) -> { id, commit, files: { name: hash }, set: { NAME: value } }
//
// id: eight letters off the files that make a fair value, an r or a joint, and the settings that move one. A comment or
// a blank line changed is not a change of pricing, so those are left out first. What it does not see: the data files
// (each player's r moves every morning with his new games), and which books were open.
// Two ids side by side: `pricing_versions` in the database has each one's files, so the file that differs can be named.
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const ENGINE = '.claude/skills/nba-sgp-fv/';
const FILES = ['price.py', 'depth.py', 'book_util.py', 'book_fv.py', 'dd.py', 'game_lines.py', 'race.py', 'rules.py', 'builds.py', 'nba_builds.py', 'scan.py',
  'scan_kalshi.py', 'scan_polymarket.py', 'scan_prophetx.py', 'px_live.py', 'leg_refresh.py'].map(f => ENGINE + f)
  .concat(['.claude/skills/nba-ast-pts-sgp/sgp.py', '.claude/skills/novig-tennis-scan/tennis.py', 'legFair.js']);
const SETTINGS = ['PX_LIVE', 'LEG_DEPTH_USD', 'LEG_DEPTH_RANGE', 'LEG_DEPTH_NEAR', 'PROP_NEAR_SPREAD', 'LINE_CURVE', 'NHL_LINE', 'NBA_GAME_PM', 'BOOK_FV', 'BOOK_FV_MAX_AGE_MIN', 'BOOK_FV_NEAR_MIN'];
const hash = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 8);
// (whole-line comments only: a # or // later in a line can be inside a string)
const bare = (text, js) => text.split('\n').map(l => l.replace(/\s+$/, '')).filter(l => l && !(js ? /^\s*\/\// : /^\s*#/).test(l)).join('\n');

function version(root, env) {
  env = env || process.env;
  const files = {}, set = {};
  for (const f of FILES) { try { files[path.basename(f)] = hash(bare(fs.readFileSync(path.join(root, f), 'utf8'), f.endsWith('.js'))); } catch (_) { files[path.basename(f)] = 'none'; } }
  for (const k of SETTINGS) if (env[k] != null && env[k] !== '') set[k] = String(env[k]);
  return { id: hash(JSON.stringify([files, set])), commit: String(env.RAILWAY_GIT_COMMIT_SHA || '').slice(0, 12) || null, files, set };
}
module.exports = { version, FILES, SETTINGS };
