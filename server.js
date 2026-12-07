// Minimal Express server: serves /public and proxies image OCR to Anthropic.
// Keeps your API key server-side. Set ANTHROPIC_API_KEY in Railway's env vars.

const express = require('express');
const compression = require('compression');
const path = require('path');
/* foldAscii: NFKD-fold + strip combining marks. Used to normalize player
   names at every boundary so the FV-sheet OCR (ASCII), MLB Stats API
   lineup hydrate (diacritic), and TEAMMATE_DATA aggregates (ASCII) all
   join cleanly. See public/utils/nameNormalize.js for the canonical impl. */
const { foldAscii } = require('./public/utils/nameNormalize.js');

const app = express();
const PORT = process.env.PORT || 3000;
// Railway's edge is the one proxy in front: req.ip is the caller's address as the edge saw it,
// not what the caller wrote in X-Forwarded-For. The passcode lockout below counts by it.
app.set('trust proxy', 1);

/* Server-side diagnostic flag. Mirrors the DEBUG flag in public/index.html
   but lives in this process. Set DEBUG=true in env to see dedup collapses,
   OCR gaps, and other post-ingest diagnostics. No-op in production. */
const DEBUG = process.env.DEBUG === 'true';

app.use(compression());
app.use(express.json({ limit: '25mb' }));
// The response caches below are keyed by what the caller sends (a date, a list of candidates) and their
// age is looked at only on a read, so nothing ever left them. cacheSet keeps each to its newest 200.
function cacheSet(map, key, val) {
  map.delete(key);
  map.set(key, val);
  while (map.size > 200) map.delete(map.keys().next().value);
}
// The routes that spend the server's Anthropic key take no passcode (the sheet pages are open). A caller's
// address gets 40 calls in ten minutes and the server 400 in an hour: far over a night's sheets, and a
// ceiling on what a stranger's loop can cost.
const AI_CALLS = new Map();   // address -> [times]
let AI_HOUR = [];
function aiLimit(req, res, next) {
  const now = Date.now(), ip = req.ip || '';
  AI_HOUR = AI_HOUR.filter(t => now - t < 3600000);
  const mine = (AI_CALLS.get(ip) || []).filter(t => now - t < 600000);
  if (mine.length >= 40 || AI_HOUR.length >= 400) {
    console.log('[ai-limit] refused ' + req.path + ' from ' + ip + ' (' + mine.length + ' in 10 min, ' + AI_HOUR.length + ' in the hour)');
    return res.status(429).json({ error: 'Too many reads in a short time: try again in a few minutes.' });
  }
  mine.push(now); AI_HOUR.push(now); AI_CALLS.set(ip, mine);
  if (AI_CALLS.size > 2000) for (const [k, v] of AI_CALLS) if (!v.some(t => now - t < 600000)) AI_CALLS.delete(k);
  next();
}
app.use(express.static(path.join(__dirname, 'public'), {
  /* Default per-file cache window. Keeps the big public/data/*.json
     aggregates (~30 MB) cacheable for an hour — they only change on
     aggregator rebuilds and aren't iteration-sensitive. */
  maxAge: '1h',
  /* Override for the three iteration-sensitive asset classes.
     Motivating case (2026-04-20): PR #37 merged to main + deployed
     to Railway, but iPhone Safari kept serving the pre-PR bundle for
     ~an hour because index.html + /utils/*.js were cached under the
     blanket 1h maxAge. User saw old UI, stale diagnostic-panel rows,
     and the "Logan O'Hoppe team=(none)" bug that PR #37 had already
     fixed — until the cache expired.
     Switching these to `no-cache` means every page load revalidates
     against the server via ETag/Last-Modified. If the file hasn't
     changed, Express returns 304 and the client uses its local copy
     (fast). If it has, the new bytes go out immediately (correct).
     Small files (index.html ~133 KB, each utils/*.js ~2-20 KB) so
     the revalidate cost is negligible vs the stale-bundle confusion
     it prevents. */
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html') || filePath.endsWith('.js') || filePath.endsWith('.css')) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  },
}));

// ===== Deterministic leg normalization =====
// The model returns raw cells. We build the canonical leg string here so the
// model can't mis-pair stat-type with line value.
const STAT_FROM_MARKET = [
  // order matters: check more specific first
  { re: /strikeout/i,             stat: 'Strikeouts',    valid: [3.5, 4.5, 5.5, 6.5, 7.5] },
  { re: /earned\s*run/i,          stat: 'Earned Runs',   valid: [1.5, 2.5, 3.5] },
  { re: /walk/i,                  stat: 'Walks',         valid: [1.5, 2.5, 3.5] },
  { re: /hits?\s*allowed|hits?$/i,stat: 'Hits Allowed',  valid: [3.5, 4.5, 5.5] },
  { re: /out/i,                   stat: 'Outs Recorded', valid: [14.5, 15.5, 16.5, 17.5, 18.5] },
];

/* Strip invalid leading "+" from JSON number literals in the model's
   response. Vision occasionally echoes American odds like "+185" verbatim
   into a number context (e.g. `"avg_fv": +185`), which JSON.parse rejects
   with "Unexpected token '+'". Only touches "+" that appears at a value
   position (after `:`, `,`, or `[`) immediately before a digit, so quoted
   strings like `"avg_odds": "+204 / -309"` are left intact. */
function sanitizeModelJson(s) {
  return s.replace(/([:\[,]\s*)\+(?=\d)/g, '$1');
}

function parseBetNameDirection(betName) {
  if (!betName) return null;
  const m = String(betName).match(/^(.*?)\s+(Over|Under)\s+(\d+(?:\.\d+)?)/i);
  if (!m) return null;
  return {
    pitcher: m[1].trim(),
    direction: m[2][0].toUpperCase() + m[2].slice(1).toLowerCase(),
    line: parseFloat(m[3]),
  };
}

function canonDirection(d) {
  if (!d) return null;
  const s = String(d).trim().toLowerCase();
  if (s === 'over' || s === 'o') return 'Over';
  if (s === 'under' || s === 'u') return 'Under';
  return null;
}

function normalizeLeg(market, direction, line) {
  if (!market || !direction || !isFinite(line)) return null;
  const hit = STAT_FROM_MARKET.find(s => s.re.test(market));
  if (!hit) return null;
  // Drop legs whose line value can't possibly belong to this stat type —
  // those are almost always a cross-row OCR mistake.
  if (!hit.valid.includes(line)) return null;
  return `${direction} ${line} ${hit.stat}`;
}

function normalizeRows(rows) {
  if (!Array.isArray(rows)) return [];
  const firstPass = [];
  const seen = new Set();
  rows.forEach((r, idx) => {
    if (!r || typeof r !== 'object') return;

    /* bet_name is authoritative for direction + line. The 2026-04-30 trace
       showed the model emitting bet_name="Bryce Elder Over 3.5" with
       line:5.5 — a misread of the digit. Trusting the explicit `line`
       field then mislabels the row as Over 5.5 Strikeouts and drags the
       wrong row's avg_fv into a real leg. bet_name has more redundancy
       (letters + digits + name), so it's the safer source of truth. */
    const fromBetName = parseBetNameDirection(r.bet_name);
    const explicitDir = canonDirection(r.direction);
    const explicitLine = (r.line !== undefined && r.line !== null && r.line !== '')
      ? Number(r.line) : NaN;
    let direction, line;
    if (fromBetName) {
      direction = fromBetName.direction;
      line = fromBetName.line;
      if ((explicitDir && explicitDir !== direction) ||
          (isFinite(explicitLine) && explicitLine !== line)) {
        console.warn('[bet_name_disagree] L=' + (r.L != null ? r.L : '?') +
          ' bet_name=' + JSON.stringify(r.bet_name) +
          ' → ' + direction + ' ' + line +
          ' but explicit fields say ' + explicitDir + ' ' + explicitLine +
          ' — using bet_name');
      }
    } else {
      direction = explicitDir;
      line = explicitLine;
    }

    let leg = null;
    if (r.market && direction && isFinite(line)) {
      leg = normalizeLeg(r.market, direction, line);
    } else if (typeof r.leg === 'string') {
      leg = r.leg;
    }
    if (!leg) return;

    /* Pitcher name: same authority rule as direction/line. The 2026-04-30
       trace showed the model emitting pitcher="Chris Bassitt" with
       bet_name="Peter Lambert Over 5.5" — a row-level player swap that
       silently put Lambert's Over 5.5 K (+177) on Bassitt's card. Pull
       the name from bet_name when we can; warn when the explicit field
       disagrees. */
    const explicitPitcher = (r.pitcher || '').trim();
    let pitcher = (fromBetName && fromBetName.pitcher) || explicitPitcher;
    if (fromBetName && fromBetName.pitcher && explicitPitcher &&
        fromBetName.pitcher.toLowerCase() !== explicitPitcher.toLowerCase()) {
      console.warn('[pitcher_disagree] L=' + (r.L != null ? r.L : '?') +
        ' bet_name pitcher=' + JSON.stringify(fromBetName.pitcher) +
        ' but explicit pitcher=' + JSON.stringify(explicitPitcher) +
        ' — using bet_name');
    }
    pitcher = pitcher.trim();
    if (!pitcher) return;
    const fv = Number(r.avg_fv);
    if (!isFinite(fv)) return;

    // Defense against OCR column-confusion: when the model picks a number from
    // the avg_odds pair ("+204 / -309") and returns it as avg_fv, it will
    // exactly match one half of that pair. Flag but don't drop — the user
    // sees a warning on the card and decides.
    const avgOddsRaw = String(r.avg_odds == null ? '' : r.avg_odds);
    const oddsPair = avgOddsRaw.match(/([+-]?\d+)\s*\/\s*([+-]?\d+)/);
    let fvSuspicious = false;
    if (oddsPair) {
      const oddsOver = Number(oddsPair[1]);
      const oddsUnder = Number(oddsPair[2]);
      if (fv === oddsOver || fv === oddsUnder) {
        fvSuspicious = true;
        console.warn('[suspicious_fv] L=' + (r.L != null ? r.L : '?') +
          ' ' + (r.bet_name || pitcher + ' ' + leg) +
          ': avg_fv=' + fv + ' matches avg_odds pair (' +
          oddsOver + '/' + oddsUnder + ') — OCR likely picked wrong column');
      }
    }

    if (DEBUG) {
      console.log('[ocr_raw]', r.L, r.bet_name, {
        avg_fv: r.avg_fv,
        avg_odds: r.avg_odds,
        fbc: r.fbc,
        _fv_suspicious: fvSuspicious,
      });
    }

    // First-pass dedupe by row number (L) — prevents two distinct sheet rows
    // from being collapsed when an OCR direction misread makes their
    // canonical leg strings collide. (Previously dedupe by pitcher|leg
    // silently dropped the second row, e.g. a Strikeouts Under row whose
    // direction was misread to Over collided with the real Over row.)
    const rowIdRaw = (r.L !== undefined && r.L !== null && r.L !== '') ? r.L : ('idx' + idx);
    const rowIdKey = String(rowIdRaw);
    const key = pitcher + '|' + rowIdKey;
    if (seen.has(key)) return;
    seen.add(key);

    // Carry L and books_count forward so collapseLegDupes can pick a
    // canonical row when the sheet (or OCR) emits multiple entries for the
    // same (pitcher, leg). Both fields are stripped from the final output.
    const L = Number.isFinite(Number(rowIdRaw)) ? Number(rowIdRaw) : -1;
    const booksCount = Number(r.books_count);
    firstPass.push({
      pitcher,
      leg,
      avg_fv: fv,
      _fv_suspicious: fvSuspicious,
      _L: L,
      _books: Number.isFinite(booksCount) ? booksCount : 0,
    });
  });
  return collapseLegDupes(firstPass).map(function(x) {
    return { pitcher: x.pitcher, leg: x.leg, avg_fv: x.avg_fv, _fv_suspicious: !!x._fv_suspicious };
  });
}

/* Second-pass collapse: group by (pitcher, leg), pick one canonical row.
   Preference order:
     1. Highest books_count  (more books = more robust FV, less OCR-artifact-y)
     2. Lowest L             (first occurrence in sheet — the model reads top-to-bottom
                              and later rows are more likely to be direction misreads.
                              e.g. row 6 "Over 4.5 K" wins over row 18 "Over 4.5 K"
                              when row 18 was actually "Under 4.5 K" misread as Over.)
   No averaging — we pick one row and use it whole so avg_fv stays
   self-consistent with whatever other fields of that row matter downstream. */
function collapseLegDupes(legs) {
  const groups = new Map();
  for (const l of legs) {
    const key = l.pitcher + '|' + l.leg;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(l);
  }
  const out = [];
  for (const [key, rows] of groups) {
    if (rows.length === 1) { out.push(rows[0]); continue; }
    rows.sort(function(a, b) {
      if (b._books !== a._books) return b._books - a._books;
      return a._L - b._L;
    });
    const winner = rows[0];
    if (DEBUG) {
      const losers = rows.slice(1).map(function(r) {
        return 'L=' + r._L + ' books=' + r._books + ' avg_fv=' + r.avg_fv;
      }).join(', ');
      console.log('[collapse] ' + key + ' — ' + rows.length + ' rows → winner L=' +
                  winner._L + ' books=' + winner._books + ' avg_fv=' + winner.avg_fv +
                  '; dropped: ' + losers);
    }
    out.push(winner);
  }
  return out;
}

app.post('/api/extract', aiLimit, async (req, res) => {
  try {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return res.status(500).json({ error: 'ANTHROPIC_API_KEY not set on server' });

    const { image, mime } = req.body || {};
    if (!image) return res.status(400).json({ error: 'Missing image (base64) in body' });

    const prompt = `You are extracting MLB pitcher prop bets from a screenshot of a spreadsheet. Return ONLY valid JSON, no prose, no markdown fences.

The table header row contains these column names (left to right): league, date, time, game, market, bet_name, book, L, M, odds, limit, books_count, avg_odds, avg_fv, avg_hold, fbc, ev, qk.

═══ HOW TO READ THE TABLE — ROW BY ROW, LEFT TO RIGHT ═══
You will read the table the same way a human reads a spreadsheet:

1. Find row L=1. Place your eye on the leftmost cell of that row.
2. Slide your eye RIGHT across that single row, reading each cell in order: league → date → time → game → market → bet_name → book → L → M → odds → limit → books_count → avg_odds → avg_fv → avg_hold → fbc → ev → qk.
3. Emit the JSON object for that row.
4. Move down to row L=2. Repeat from step 2.
5. Continue until every row of the table has been emitted.

DO NOT scan a single column top-to-bottom and then jump to the next column. DO NOT collect avg_fv values down a column and then try to pair them with bet_names. Process ONE COMPLETE ROW at a time. Every field for row L=N must come from the SAME horizontal row of pixels.

═══ FIELDS TO RETURN (per row) ═══
- L: the integer in the "L" column, the small per-row index (1, 2, 3, ...). Required — anchors the row.
- pitcher: the player name (everything in bet_name BEFORE the word "Over" or "Under")
- market: the EXACT text from the "market" column. Examples: "Player Pitching Strikeouts", "Player Pitching Earned Runs Allowed", "Player Pitching Walks", "Player Pitching Hits Allowed", "Player Pitching Outs"
- bet_name: the EXACT text from the "bet_name" column. Examples: "Emerson Hancock Over 15.5", "Clay Holmes Under 2.5"
- direction: the word "Over" or "Under" — read the first letter ("O" or "U") of the word that appears after the player name in this row's bet_name
- line: the numeric line from this row's bet_name (4.5, 14.5, 16.5, etc.) as a number
- avg_odds: the EXACT text in the avg_odds cell of this row, as a STRING. Always a PAIR of signed integers separated by "/". Preserve verbatim: "+204 / -309", "-101 / -136". If empty, return "".
- avg_fv: the SINGLE SIGNED INTEGER in the avg_fv cell of this row. ONE number, not a pair. Examples: 261, -298, 117, -110.
- books_count: the UNSIGNED INTEGER in the books_count cell. Small count: 2, 3, 5, 7, 8. If empty/non-numeric, return 0.

═══ ANTI-COLUMN-DRIFT CHECK (per row, before emitting) ═══
After reading a row, verify these three properties of THIS row's values:

(a) avg_fv is a SINGLE signed integer. NO "/" in it. NO second number.
(b) avg_fv is NOT numerically equal to either half of this row's own avg_odds pair.
    If avg_odds is "+204 / -309" and you wrote avg_fv = -309, you read the wrong column for THIS row. Re-read avg_fv from the cell directly to the RIGHT of the avg_odds cell on this same row.
(c) pitcher in your JSON object equals the name in bet_name on THIS row. If bet_name says "Peter Lambert Over 5.5" and you wrote pitcher="Chris Bassitt", you carried the name from a previous row — re-read the bet_name cell on THIS row.

If any check fails, fix the offending field on THIS row before moving to row L=N+1.

═══ OVER vs UNDER (per row) ═══
The same pitcher appears in MULTIPLE rows with different directions/lines. For EACH row independently:
1. Look at the bet_name cell on this row.
2. The word right after the player name is "Over" or "Under". The only difference is the FIRST letter: O vs U.
3. Whatever first letter you see, write that exact word into BOTH the bet_name field (verbatim) AND the direction field. They MUST agree.

If the same pitcher has two rows with the same stat+line, one MUST be Over and the other MUST be Under. Never label both rows with the same direction.

═══ FINAL TABLE-LEVEL CHECK BEFORE EMITTING JSON ═══
After processing every row, scan the assembled list once more:

(1) Look for any (pitcher, line, stat) that appears with the SAME direction twice. Impossible — one must be Under. Re-read that later row's bet_name letter-by-letter and correct.
(2) Look for any row where the pitcher field doesn't match the player name in its own bet_name. Re-read that row's bet_name and fix the pitcher field.
(3) Look for any row where avg_fv equals one half of that row's own avg_odds pair. That row's avg_fv was copied from the wrong column — re-read it from one cell to the right of avg_odds.

═══ WORKED EXAMPLES ═══
CORRECT (read row 15 left-to-right): bet_name="Emerson Hancock Over 15.5" → pitcher="Emerson Hancock", direction="Over", line=15.5; avg_odds cell shows "-436 / +287"; avg_fv cell (next right) shows "-298".
{"L":15,"pitcher":"Emerson Hancock","market":"Player Pitching Outs","bet_name":"Emerson Hancock Over 15.5","direction":"Over","line":15.5,"avg_odds":"-436 / +287","avg_fv":-298,"books_count":7}

WRONG — avg_fv copied from avg_odds pair (column drift):
{"L":2,"pitcher":"Dean Kremer","bet_name":"Dean Kremer Over 5.5","avg_odds":"+204 / -309","avg_fv":-309,"books_count":2}
  — -309 is the right half of avg_odds. The real avg_fv lives ONE CELL FURTHER RIGHT on the same row.

WRONG — pitcher carried over from previous row:
{"L":7,"pitcher":"Chris Bassitt","bet_name":"Peter Lambert Over 4.5",...}
  — bet_name says Peter Lambert; pitcher must say Peter Lambert too.

WRONG — direction flipped:
{"L":3,"bet_name":"Braxton Ashcraft Under 4.5","direction":"Over",...}
  — bet_name says Under; direction must say Under.

═══ OUTPUT ═══
Return exactly this JSON shape, nothing else:
{"rows":[{"L":1,"pitcher":"...","market":"...","bet_name":"...","direction":"Over","line":4.5,"avg_odds":"+X / -Y","avg_fv":123,"books_count":7}, ...]}`;

    const body = {
      model: 'claude-opus-4-8',
      max_tokens: 8000,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mime || 'image/png', data: image } },
          { type: 'text', text: prompt }
        ]
      }]
    };

    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify(body)
    });

    const j = await r.json();
    if (j.error) return res.status(500).json({ error: j.error.message || 'Anthropic API error', detail: j.error });

    const txt = j.content && j.content[0] && j.content[0].text || '';
    const m = txt.match(/\{[\s\S]*\}/);
    if (!m) return res.status(500).json({ error: 'Could not parse JSON from model output', raw: txt });

    const cleaned = sanitizeModelJson(m[0]);
    try {
      const parsed = JSON.parse(cleaned);
      const rawRows = Array.isArray(parsed.rows) ? parsed.rows : [];
      const rows = normalizeRows(rawRows);
      /* Echo a sample of raw OCR rows so the client can show what Vision
         actually emitted. Mirrors the batter endpoint at line 720 — fastest
         way to spot bet_name/line/avg_fv misalignment without re-uploading. */
      return res.json({ rows, raw_rows: rawRows, raw_row_count: rawRows.length });
    } catch (e) {
      return res.status(500).json({ error: 'JSON parse error: ' + e.message, raw: cleaned });
    }
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// ===== Batter FV-sheet OCR =====
// Mirrors the pitcher /api/extract pipeline for batter prop sheets.
// Output shape is per-(player, team, game) with Over+Under merged into a
// single record per (stat, threshold) — matches Phase-2 chunk-0 spec and is
// what the Teammate +EV pipeline (chunk 4) consumes.

// Canonical batter stat vocabulary, kept in lockstep with the chunk 2
// matcher (_stat_matches_batter_market in dk_api.py). Order matters: more
// specific names first so "Total Bases" doesn't collide with "Bases" inside
// "Stolen Bases", and "Home Runs" doesn't collide with plain "Runs".
const BATTER_STAT_FROM_MARKET = [
  // Multi-stat combo markets (Hits + Runs + RBIs, Runs + RBIs) get dropped —
  // we only care about single-stat props for teammate-pair correlations.
  { re: /hits?\s*\+\s*runs?\s*\+\s*rbi/i,    drop: true },
  { re: /runs?\s*\+\s*rbi/i,                  drop: true },
  // Single-stat batter markets
  { re: /total\s*bases/i,                     stat: 'Total Bases',   valid: [1.5, 2.5, 3.5] },
  { re: /home\s*runs?/i,                      stat: 'Home Runs',     valid: [0.5] },
  { re: /stolen\s*bases?/i,                   stat: 'Stolen Bases',  valid: [0.5] },
  { re: /singles?/i,                          stat: 'Singles',       valid: [0.5] },
  { re: /doubles?/i,                          stat: 'Doubles',       valid: [0.5] },
  { re: /triples?/i,                          stat: 'Triples',       valid: [0.5] },
  { re: /\brbi/i,                             stat: 'RBIs',          valid: [0.5, 1.5] },
  { re: /walks?/i,                            stat: 'Walks',         valid: [0.5] },
  { re: /\bruns?\b(?!\s*\+)/i,                stat: 'Runs',          valid: [0.5, 1.5] },
  { re: /\bhits?\b/i,                         stat: 'Hits',          valid: [0.5, 1.5, 2.5] },
];

function normalizeBatterLeg(market, direction, line) {
  if (!market || !direction || !isFinite(line)) return { drop: true, reason: 'missing fields' };
  const hit = BATTER_STAT_FROM_MARKET.find(s => s.re.test(market));
  if (!hit) return { drop: true, reason: 'unknown market' };
  if (hit.drop) return { drop: true, reason: 'multi-stat combo (skipped)' };
  if (!hit.valid.includes(line)) return { drop: true, reason: 'line ' + line + ' not valid for ' + hit.stat };
  return { drop: false, stat: hit.stat, leg: direction + ' ' + line + ' ' + hit.stat };
}

/* normalizeBatterRows: same per-row discipline as normalizeRows (pitcher).
   Outputs flat per-direction rows with canonical stat labels. groupBatterPlayers
   then merges Over+Under into one prop record per (player, stat, threshold). */
function normalizeBatterRows(rows) {
  if (!Array.isArray(rows)) return { rows: [], unmatched: [] };
  const out = [];
  const unmatched = [];   // diagnostic: rows we dropped + why
  const seen = new Set(); // first-pass dedupe by (batter, L) — see pitcher comment
  rows.forEach((r, idx) => {
    if (!r || typeof r !== 'object') return;

    // Direction + line: prefer explicit fields, fall back to bet_name parse.
    let direction = canonDirection(r.direction);
    let line = (r.line !== undefined && r.line !== null && r.line !== '') ? Number(r.line) : NaN;
    if (!direction || !isFinite(line)) {
      const parsed = parseBetNameDirection(r.bet_name);
      if (parsed) {
        if (!direction) direction = parsed.direction;
        if (!isFinite(line)) line = parsed.line;
      }
    }

    /* OCR sometimes returns names with stray accents the user's sheet
       didn't actually have, and even when it doesn't, downstream joins
       happen against TEAMMATE_DATA (ASCII) and the lineup endpoint
       (which we also ASCII-fold). Fold here so the join key is canonical
       for the entire pipeline. */
    const batterRaw = (r.batter || r.player || r.pitcher || '').trim();
    const batter = foldAscii(batterRaw);
    if (!batter) {
      unmatched.push({ L: r.L, bet_name: r.bet_name, market: r.market, reason: 'no batter name' });
      return;
    }

    const market = (r.market || '').trim();
    const norm = normalizeBatterLeg(market, direction, line);
    if (norm.drop) {
      unmatched.push({ L: r.L, batter, bet_name: r.bet_name, market, reason: norm.reason });
      return;
    }

    const fv = Number(r.avg_fv);
    if (!isFinite(fv)) {
      unmatched.push({ L: r.L, batter, bet_name: r.bet_name, market, reason: 'avg_fv not numeric' });
      return;
    }

    // Same avg_fv vs avg_odds pair-collision check the pitcher path uses to
    // catch the Kremer −309 column-confusion bug — see normalizeRows comment.
    const avgOddsRaw = String(r.avg_odds == null ? '' : r.avg_odds);
    const oddsPair = avgOddsRaw.match(/([+-]?\d+)\s*\/\s*([+-]?\d+)/);
    let fvSuspicious = false;
    if (oddsPair) {
      const oddsOver = Number(oddsPair[1]);
      const oddsUnder = Number(oddsPair[2]);
      if (fv === oddsOver || fv === oddsUnder) {
        fvSuspicious = true;
        console.warn('[batter suspicious_fv] L=' + (r.L != null ? r.L : '?') +
          ' ' + (r.bet_name || batter + ' ' + norm.leg) +
          ': avg_fv=' + fv + ' matches avg_odds pair (' +
          oddsOver + '/' + oddsUnder + ')');
      }
    }

    if (DEBUG) {
      console.log('[batter ocr_raw]', r.L, r.bet_name, {
        team: r.team, game: r.game, avg_fv: r.avg_fv, avg_odds: r.avg_odds,
        books_count: r.books_count, _fv_suspicious: fvSuspicious,
      });
    }

    const rowIdRaw = (r.L !== undefined && r.L !== null && r.L !== '') ? r.L : ('idx' + idx);
    const rowIdKey = String(rowIdRaw);
    const key = batter + '|' + rowIdKey;
    if (seen.has(key)) return;
    seen.add(key);

    const L = Number.isFinite(Number(rowIdRaw)) ? Number(rowIdRaw) : -1;
    const booksCount = Number(r.books_count);

    out.push({
      batter,
      team: (r.team || '').trim() || null,
      game: (r.game || '').trim() || null,
      stat: norm.stat,
      threshold: line,
      direction,
      leg: norm.leg,
      avg_fv: fv,
      avg_odds: avgOddsRaw || null,
      _fv_suspicious: fvSuspicious,
      _L: L,
      _books: Number.isFinite(booksCount) ? booksCount : 0,
    });
  });

  // Per-direction collapse on (batter, leg). Same tiebreak as pitcher:
  // (books_count desc, L desc).
  const groups = new Map();
  for (const r of out) {
    const k = r.batter + '|' + r.leg;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const collapsed = [];
  for (const [, rows2] of groups) {
    if (rows2.length === 1) { collapsed.push(rows2[0]); continue; }
    rows2.sort((a, b) => (b._books - a._books) || (b._L - a._L));
    if (DEBUG) {
      console.log('[batter collapse] ' + rows2[0].batter + '|' + rows2[0].leg +
        ' — kept L=' + rows2[0]._L + ' books=' + rows2[0]._books +
        ', dropped: ' + rows2.slice(1).map(r => 'L=' + r._L + ' books=' + r._books).join(', '));
    }
    collapsed.push(rows2[0]);
  }
  return { rows: collapsed, unmatched };
}

/* groupBatterPlayers: merges Over and Under rows for the same (batter, stat,
   threshold) into one prop record, then nests by player. Sparse OK — if only
   Over (or only Under) exists for a (player, stat, threshold), the other
   side's fields are null. team and game come from whichever direction's row
   had them set first.

   Per-player ordering: stable on first-seen leg order. Per-prop ordering:
   stat alphabetical, threshold ascending. */
function groupBatterPlayers(normRows) {
  const players = new Map();   // batter -> { player, team, game, propsByKey: Map }
  for (const r of normRows) {
    if (!players.has(r.batter)) {
      players.set(r.batter, {
        player: r.batter,
        team: r.team || null,
        game: r.game || null,
        propsByKey: new Map(),
      });
    }
    const p = players.get(r.batter);
    if (!p.team && r.team) p.team = r.team;
    if (!p.game && r.game) p.game = r.game;

    const propKey = r.stat + '|' + r.threshold;
    if (!p.propsByKey.has(propKey)) {
      p.propsByKey.set(propKey, {
        stat: r.stat,
        threshold: r.threshold,
        over_fv: null,    over_avg_odds: null, over_books_count: null, over_L: null, over_fv_suspicious: false,
        under_fv: null,   under_avg_odds: null, under_books_count: null, under_L: null, under_fv_suspicious: false,
      });
    }
    const prop = p.propsByKey.get(propKey);
    const side = r.direction === 'Over' ? 'over' : 'under';
    prop[side + '_fv'] = r.avg_fv;
    prop[side + '_avg_odds'] = r.avg_odds;
    prop[side + '_books_count'] = r._books;
    prop[side + '_L'] = r._L;
    prop[side + '_fv_suspicious'] = r._fv_suspicious;
  }
  // Materialize, sort props within each player.
  const out = [];
  for (const p of players.values()) {
    const props = [...p.propsByKey.values()].sort((a, b) => {
      if (a.stat !== b.stat) return a.stat < b.stat ? -1 : 1;
      return a.threshold - b.threshold;
    });
    out.push({ player: p.player, team: p.team, game: p.game, props });
  }
  // Stable player ordering: alphabetical by player name (frontend can re-sort).
  out.sort((a, b) => a.player.localeCompare(b.player));
  return out;
}

const BATTER_OCR_PROMPT = `You are extracting MLB BATTER prop bets from a screenshot of a spreadsheet. Return ONLY valid JSON, no prose, no markdown fences.

The table header row contains these column names (left to right): league, date, time, game, market, bet_name, L/U, book, L, M, odds, limit, books_count, avg_odds, avg_fv, avg_hold, fbc, ev, qk.

Optional columns that may also appear: "team" (short code like "KC", "BOS") between game and market.

═══ CRITICAL SCHEMA NOTE — the L/U column ═══
Between "bet_name" and "book" there is a narrow column labeled "L/U" whose cells contain a single letter — either "L" or "U" — often on a colored background. DO NOT confuse "L/U" with the later "L" column (which is a small integer row index). Do NOT treat "DraftKings" in the "book" column as if it were an L/U value. Use the column HEADERS to orient yourself, not cell counts from neighbors.

The presence of "L/U" means EVERY column to its right is shifted one position compared to sheets that lack it. You MUST read values by column HEADER TEXT, never by counting positions from the left edge.

═══ HOW TO READ THE TABLE — ROW BY ROW, LEFT TO RIGHT ═══
Read the table the same way a human reads a spreadsheet:

1. Find row L=1. Place your eye on the leftmost cell of that row.
2. Slide your eye RIGHT across that single row, reading each cell in header order.
3. Emit the JSON object for that row.
4. Move down to row L=2. Repeat.
5. Continue until every row of the table has been emitted.

DO NOT scan a single column top-to-bottom and then jump to the next column. DO NOT collect avg_fv values down a column and then try to pair them with bet_names. Process ONE COMPLETE ROW at a time. Every field for row L=N must come from the SAME horizontal row of pixels.

YOUR TASK: For each data row, return ONE JSON object with cell values from that single row. Do NOT normalize, do NOT combine columns, do NOT infer values from other rows. Each row of JSON must come from exactly ONE row of the table. Emit one object per row — do NOT skip rows, do NOT merge rows.

═══ FIELDS TO RETURN (per row) ═══
- L: the integer in the "L" column, the small per-row index (1, 2, 3, ...). Required — anchors the row.
- batter: the player name (everything in bet_name BEFORE the word "Over" or "Under")
- team: the EXACT text under the "team" column if present (short code like "KC", "BOS", "NYY"). If no team column exists, return "".
- game: the EXACT text under the "game" column (e.g., "TEX@KC", "BAL @ KC"). If no game column exists, return "".
- market: the EXACT text from the "market" column. Examples: "Player Hits", "Player Total Bases", "Player RBIs", "Player Home Runs", "Player Singles", "Player Doubles", "Player Triples", "Player Walks", "Player Stolen Bases", "Player Runs", "Player Hits + Runs + RBIs". DO NOT shorten "RBIs" to "RBI" if the sheet says "RBIs"; copy verbatim.
- bet_name: the EXACT text from the "bet_name" column. Examples: "Bobby Witt Jr. Over 0.5", "Salvador Perez Under 1.5"
- direction: the word "Over" or "Under" — read it letter-by-letter from this row's bet_name cell
- line: the numeric line from this row's bet_name (0.5, 1.5, 2.5, 3.5, etc.) as a number
- avg_odds: the EXACT text under the "avg_odds" header for this row, as a STRING. This cell always contains a PAIR of signed integers separated by "/". Preserve the format verbatim: "-280 / +220", "+135 / -155", "-110 / -110". If the cell is genuinely empty, return "".
- avg_fv: the SINGLE SIGNED INTEGER under the "avg_fv" header for this row. ONE number, not a pair. Examples: -260, +250, +135, -155.
- books_count: the UNSIGNED INTEGER under the "books_count" header. A small count like 2, 3, 5, 7, 8. If empty or non-numeric, return 0.

═══ HOW TO IDENTIFY THE avg_fv COLUMN — READ THIS CAREFULLY ═══
Do NOT count columns. Do NOT infer column position from neighbors. Do NOT use adjacent columns as positional anchors. Instead:

1. Locate the HEADER ROW at the top of the table. Visually find the text "avg_fv".
2. Read values straight DOWN from that specific header cell. For each data row, the avg_fv value is the cell directly under the "avg_fv" header.
3. The "avg_odds" header sits immediately to the LEFT of "avg_fv". Its cells contain TWO numbers separated by "/". That column is NOT avg_fv. Never substitute one for the other.

═══ MANDATORY SELF-CHECK BEFORE EMITTING EACH ROW ═══
For every row, verify these FIVE conditions. If ANY fail, you are reading the wrong column — re-locate the "avg_fv" header and re-read.

(a) avg_fv is a SINGLE signed INTEGER (e.g. +120, -180, +225). It contains NO "/" character and NO space-separated second number.
(b) avg_fv is NOT numerically equal to either half of this row's avg_odds pair.
    If avg_odds is "-280 / +220" and you think avg_fv is +220, that's impossible — you copied from the wrong column.
    If avg_odds is "+135 / -155" and you think avg_fv is -155, that's impossible — same mistake.
(c) avg_fv is the value directly under the "avg_fv" header text, not under "avg_odds" or "avg_hold".
(d) avg_fv is NEVER a word like "DraftKings" or "FanDuel". If you're about to emit a word instead of a number for avg_fv, you are reading the BOOK column instead of avg_fv — go back to the header row and recount columns from "avg_fv" directly.
(e) avg_fv is NEVER a letter like "L" or "U" or "L/U" on a colored background. That's the L/U column located BETWEEN bet_name and book — it is NOT avg_fv.

═══ ROW DISCIPLINE ═══
market, bet_name, direction, avg_odds, and avg_fv MUST all come from the SAME row. Use L as a positional anchor. Before emitting JSON for a row, ask: "Am I reading every field from the row whose L = X?" If not, re-align.

DO NOT cross rows. DO NOT pair the market from one row with the bet_name from another.

A SINGLE BATTER WILL HAVE MANY ROWS — one for each (stat, threshold, direction) triple. For Bobby Witt Jr. you might see:
  L=1  Bobby Witt Jr. Over 0.5  Player Hits           direction=Over
  L=2  Bobby Witt Jr. Under 0.5 Player Hits           direction=Under
  L=3  Bobby Witt Jr. Over 1.5  Player Total Bases    direction=Over
  L=4  Bobby Witt Jr. Under 1.5 Player Total Bases    direction=Under
Each is a SEPARATE row in your output. Do not merge the two "Hits" rows; do not skip any row because the player name is the same.

═══ OVER vs UNDER ═══
The same batter often appears in MULTIPLE rows with different directions, lines, and stats. For EACH row independently:
1. Locate the bet_name cell in the row whose L = X.
2. Read the literal letters after the player name — "Over" (O) or "Under" (U). Do NOT guess from context, do NOT infer from avg_fv sign.
3. Copy that exact word into "direction" AND keep it in the verbatim "bet_name". They MUST agree.

If the same batter has two rows with the same line+stat, one MUST be Over and the other MUST be Under. Never label both with the same direction.

═══ WORKED EXAMPLES ═══
CORRECT:
{"L":1,"batter":"Bobby Witt Jr.","team":"KC","game":"BAL@KC","market":"Player Hits","bet_name":"Bobby Witt Jr. Over 0.5","direction":"Over","line":0.5,"avg_odds":"-280 / +220","avg_fv":-260,"books_count":7}

CORRECT:
{"L":2,"batter":"Bobby Witt Jr.","team":"KC","game":"BAL@KC","market":"Player Hits","bet_name":"Bobby Witt Jr. Under 0.5","direction":"Under","line":0.5,"avg_odds":"-280 / +220","avg_fv":250,"books_count":7}

CORRECT:
{"L":15,"batter":"Salvador Perez","team":"KC","game":"BAL@KC","market":"Player Total Bases","bet_name":"Salvador Perez Over 1.5","direction":"Over","line":1.5,"avg_odds":"+150 / -180","avg_fv":135,"books_count":5}

WRONG — the exact bug this prompt guards against:
{"L":1,"batter":"Bobby Witt Jr.","bet_name":"Bobby Witt Jr. Over 0.5","avg_odds":"-280 / +220","avg_fv":+220,"books_count":7}
  — avg_fv was copied from the avg_odds pair. ALWAYS WRONG. The real avg_fv (-260) lives in the NEXT column to the right.

WRONG — direction flipped:
{"L":3,"bet_name":"Bobby Witt Jr. Under 0.5","direction":"Over",...}
  — bet_name says "Under" but direction says "Over". They MUST agree.

WRONG — merged rows:
{"L":1,"batter":"Bobby Witt Jr.","market":"Player Hits","bet_name":"Bobby Witt Jr. Over 0.5","direction":"Over","line":0.5,"avg_fv":-260,"under_fv":250}
  — Each row is one direction. Do NOT collapse Over and Under into one object. Emit two separate rows.

═══ OUTPUT ═══
Return exactly this JSON shape, nothing else:
{"rows":[{"L":1,"batter":"...","team":"...","game":"...","market":"...","bet_name":"...","direction":"Over","line":0.5,"avg_odds":"+X / -Y","avg_fv":123,"books_count":7}, ...]}`;

app.post('/api/extract-batter', aiLimit, async (req, res) => {
  try {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return res.status(500).json({ error: 'ANTHROPIC_API_KEY not set on server' });

    const { image, mime } = req.body || {};
    if (!image) return res.status(400).json({ error: 'Missing image (base64) in body' });

    const body = {
      model: 'claude-opus-4-8',
      max_tokens: 8000,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mime || 'image/png', data: image } },
          { type: 'text', text: BATTER_OCR_PROMPT }
        ]
      }]
    };

    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify(body)
    });

    const j = await r.json();
    if (j.error) return res.status(500).json({ error: j.error.message || 'Anthropic API error', detail: j.error });

    const txt = j.content && j.content[0] && j.content[0].text || '';
    const m = txt.match(/\{[\s\S]*\}/);
    if (!m) return res.status(500).json({ error: 'Could not parse JSON from model output', raw: txt });

    const cleaned = sanitizeModelJson(m[0]);
    try {
      const parsed = JSON.parse(cleaned);
      const rawRowCount = Array.isArray(parsed.rows) ? parsed.rows.length : 0;
      const { rows: normRows, unmatched } = normalizeBatterRows(parsed.rows);

      /* Schema-drift guard: the 2026-04-20 real-sheet test surfaced a
         Vision column-shift bug (L/U column between bet_name and book
         wasn't in the prompt schema; every avg_fv was read from the
         book column and came back as the string "DraftKings"). The
         numeric-avg_fv guard inside normalizeBatterRows already
         catches each bad row individually, but if MOST of the sheet
         is bad we should refuse the result entirely rather than
         surface a dozen phantom candidates with garbage FV values. */
      const badFvCount = unmatched.filter(u => u.reason === 'avg_fv not numeric').length;
      const badFvPct = rawRowCount > 0 ? badFvCount / rawRowCount : 0;
      if (rawRowCount >= 10 && badFvPct > 0.20) {
        /* Sample a few specific rows so the client can show the user
           exactly what the OCR thought avg_fv was. Helps distinguish
           "column shift" (avg_fv = "DraftKings") from "genuinely blank
           column in the source sheet" (avg_fv = ""). */
        const samples = unmatched
          .filter(u => u.reason === 'avg_fv not numeric')
          .slice(0, 5)
          .map(u => ({ L: u.L, batter: u.batter, bet_name: u.bet_name, market: u.market }));
        return res.status(422).json({
          error: 'OCR misread the sheet column layout — ' + badFvCount +
                 ' of ' + rawRowCount + ' rows (' + (badFvPct * 100).toFixed(0) +
                 '%) had non-numeric avg_fv values. This usually means your sheet has a column the prompt does not know about. Check the FV column position and compare to the schema in server.js:BATTER_OCR_PROMPT.',
          bad_fv_count: badFvCount,
          total_row_count: rawRowCount,
          bad_fv_pct: badFvPct,
          sample_bad_rows: samples,
        });
      }

      const players = groupBatterPlayers(normRows);
      /* Sample raw OCR rows for the client-side diagnostic panel.
         Pass through verbatim (no normalization) so the user can
         eyeball exactly what Vision emitted for avg_fv, avg_odds,
         market, bet_name, etc. — the fastest way to spot column-drift
         bugs that slip past the 20% abort gate. */
      const sampleRows = (Array.isArray(parsed.rows) ? parsed.rows : []).slice(0, 3);
      return res.json({
        players,
        unmatched_markets: unmatched,
        /* Always echo validation stats so the client can log them via
           TMEV_DIAG checkpoint 1 without making a separate call. */
        ocr_stats: {
          raw_row_count: rawRowCount,
          bad_fv_count: badFvCount,
          normalized_row_count: normRows.length,
        },
        sample_rows: sampleRows,
      });
    } catch (e) {
      return res.status(500).json({ error: 'JSON parse error: ' + e.message, raw: cleaned });
    }
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// ===== NBA FV sheet OCR =====
// Mirrors /api/extract-batter. Client sends { image: base64, mime } and
// gets back { players, unmatched_markets, ocr_stats, sample_rows } — same
// shape nbaEvTab.js already expects. Supported props (from the Phase 1
// correlations data): Points, Rebounds, Assists, 3-Pointers Made. The
// other NBA prop markets (Steals, Blocks, Turnovers, PRA, PR, PA,
// Double-Double, Triple-Double) are extracted but flagged as
// "no correlation data" so the user knows why they don't produce cards.
//
// Edit 1 (this commit): endpoint shell + Anthropic Vision call. Prompt
// and NBA market table land in Edit 2; normalization/grouping in Edit 3;
// synthetic tests in Edit 4. Until Edit 2 ships a real prompt, the
// endpoint will return the Vision model's raw rows without NBA-specific
// validation — enough to unblock the client's 404 and let us iterate
// the prompt on real sheets.

/* NBA canonical prop vocabulary. Order matters — combo markets are
   listed FIRST so patterns like "Points + Rebounds + Assists" don't
   collide with a later single-stat "Points" regex. Unsupported markets
   (Steals / Blocks / Turnovers / combos) are extracted and flagged with
   supported:false so the UI can show the user which FV-sheet rows
   weren't usable for correlation enumeration. Supported set is strictly
   the 4 props with correlation data per the Phase 1 NBA v1 schema. */
const NBA_STAT_FROM_MARKET = [
  /* Combo markets first — "Triple-Double" / "Double-Double" / "PRA" /
     "PR" / "PA" / "RA". These are tracked for diagnostic visibility
     (user knows they uploaded them) but produce no candidates. */
  { re: /triple[-\s]*double/i,                                   stat: 'Triple-Double', supported: false },
  { re: /double[-\s]*double/i,                                   stat: 'Double-Double', supported: false },
  { re: /points?\s*\+\s*rebounds?\s*\+\s*assists?|\bpra\b/i,     stat: 'PRA',           supported: false },
  { re: /points?\s*\+\s*rebounds?/i,                             stat: 'PR',            supported: false },
  { re: /points?\s*\+\s*assists?/i,                              stat: 'PA',            supported: false },
  { re: /rebounds?\s*\+\s*assists?/i,                            stat: 'RA',            supported: false },
  /* Supported single-stat markets (have correlation data). */
  { re: /(3[-\s]?(?:pointers?|pts?)\s*made|threes?\s*made|\b3pm\b)/i, stat: '3-Pointers Made', supported: true },
  { re: /\brebounds?\b/i,                                         stat: 'Rebounds',       supported: true },
  { re: /\bassists?\b/i,                                          stat: 'Assists',        supported: true },
  { re: /\bpoints?\b/i,                                           stat: 'Points',         supported: true },
  /* Unsupported singles — no correlation data. */
  { re: /\bsteals?\b/i,                                           stat: 'Steals',         supported: false },
  { re: /\bblocks?\b/i,                                           stat: 'Blocks',         supported: false },
  { re: /\bturnovers?\b/i,                                        stat: 'Turnovers',      supported: false },
];

/* Normalize a raw market string to { stat, supported } or null if
   unrecognized. Shared by the OCR normalizer and the unit tests in
   Edit 4 — keep this pure, no DOM/network. */
function matchNbaMarket(market) {
  if (!market) return null;
  const s = String(market);
  for (const m of NBA_STAT_FROM_MARKET) {
    if (m.re.test(s)) return { stat: m.stat, supported: m.supported };
  }
  return null;
}

const NBA_FV_PROMPT = `You are extracting NBA player prop bets from a screenshot of a spreadsheet. Return ONLY valid JSON, no prose, no markdown fences.

The table header row contains columns like: league, date, time, game, team, market, bet_name, L/U, book, L, M, odds, limit, books_count, avg_odds, avg_fv, avg_hold, fbc, ev, qk.

The "L/U" narrow column (single letter L or U, often colored) sits between bet_name and book. EVERY column to its right is shifted one slot, so you MUST read by header text, not by counting positions from the left edge.

═══ HOW TO READ THE TABLE — ROW BY ROW, LEFT TO RIGHT ═══
Read the table the same way a human reads a spreadsheet:
1. Find row L=1. Slide your eye RIGHT across that single row, reading each cell in header order.
2. Emit the JSON object for that row.
3. Move down to row L=2. Repeat.
DO NOT scan a single column top-to-bottom and then jump to the next column. Process ONE COMPLETE ROW at a time. Every field for row L=N must come from the SAME horizontal row of pixels.

YOUR TASK: For each data row, return ONE JSON object with cell values from that single row. Do NOT normalize, do NOT combine columns, do NOT infer from other rows.

═══ FIELDS TO RETURN (per row) ═══
- L: integer in the "L" column (the small row index)
- player: player name (everything in bet_name BEFORE the word "Over"/"Under")
- team: short code from the "team" column (e.g. "BOS", "LAL"). If no team column, return ""
- game: text from the "game" column (e.g. "CLE@BOS"). If no game column, return ""
- market: EXACT "market" column text. Examples: "Player Points", "Player Rebounds", "Player Assists", "Player 3-Pointers Made", "Player 3-Pt Made", "Player Steals", "Player Blocks", "Player Turnovers", "Player Points + Rebounds + Assists", "Player PRA", "Player Double-Double", "Player Triple-Double"
- bet_name: EXACT "bet_name" column text. Examples: "Donovan Mitchell Over 27.5", "Jayson Tatum Under 8.5"
- direction: "Over" or "Under" — read literally from this row's bet_name
- line: numeric line from bet_name (e.g. 27.5, 8.5, 1.5) as a number
- avg_odds: EXACT "avg_odds" text as a STRING, a signed pair like "+135 / -170", "-140 / +120". Empty → ""
- avg_fv: SINGLE signed integer under "avg_fv". ONE number, not a pair.
- books_count: unsigned integer under "books_count". 0 if empty/non-numeric.

═══ MANDATORY SELF-CHECK BEFORE EMITTING EACH ROW ═══
(a) avg_fv is a SINGLE integer — NO "/" character, NO second number.
(b) avg_fv is NOT equal to either half of avg_odds for this row.
(c) avg_fv is NEVER a word like "DraftKings"/"FanDuel" (that's the book column).
(d) avg_fv is NEVER "L"/"U" (that's the L/U column).
(e) market, bet_name, direction, avg_odds, avg_fv all come from the SAME row as L.

═══ OVER vs UNDER ═══
For each row independently, read the exact word after the player name in bet_name. Do NOT infer from avg_fv sign. The same player often has many rows — one for each (stat, threshold, direction).

═══ WORKED EXAMPLES ═══
CORRECT:
{"L":1,"player":"Donovan Mitchell","team":"CLE","game":"CLE@BOS","market":"Player Points","bet_name":"Donovan Mitchell Over 27.5","direction":"Over","line":27.5,"avg_odds":"+135 / -170","avg_fv":120,"books_count":7}

CORRECT (combo market, extracted but flagged downstream):
{"L":14,"player":"Jayson Tatum","team":"BOS","game":"CLE@BOS","market":"Player Points + Rebounds + Assists","bet_name":"Jayson Tatum Over 40.5","direction":"Over","line":40.5,"avg_odds":"-115 / -105","avg_fv":-108,"books_count":6}

WRONG — avg_fv copied from avg_odds pair:
{"L":1,"player":"Donovan Mitchell","bet_name":"Donovan Mitchell Over 27.5","avg_odds":"+135 / -170","avg_fv":-170,"books_count":7}
  — avg_fv was the second half of avg_odds. ALWAYS WRONG.

═══ OUTPUT ═══
Return exactly this JSON shape, nothing else:
{"rows":[{"L":1,"player":"...","team":"...","game":"...","market":"...","bet_name":"...","direction":"Over","line":27.5,"avg_odds":"+X / -Y","avg_fv":123,"books_count":7}, ...]}`;

/* normalizeNbaRows: takes the raw OCR rows array, validates each row,
   canonicalizes the market via matchNbaMarket, and returns the
   collapsed per-(player, leg) list + an unmatched diagnostic array.
   Mirrors normalizeBatterRows in structure so the Edit 1 handler can
   swap between the two without shape changes. Fallthrough logic:
     - missing player/market/direction/line/avg_fv → drop, counted reason
     - unsupported market (Steals, PRA, etc.) → drop, reason=unsupported_prop
     - avg_fv equals either half of avg_odds pair → flagged as suspicious
       but kept (user sees a warning on the card)
     - duplicate (player, L) → second occurrence dropped
     - duplicate (player, leg) after first-pass → collapsed by
       (books_count desc, L desc), same tiebreak as pitcher/batter paths. */
function normalizeNbaRows(rows) {
  if (!Array.isArray(rows)) return { rows: [], unmatched: [] };
  const out = [];
  const unmatched = [];
  const seen = new Set();
  rows.forEach((r, idx) => {
    if (!r || typeof r !== 'object') return;
    let direction = canonDirection(r.direction);
    let line = (r.line !== undefined && r.line !== null && r.line !== '') ? Number(r.line) : NaN;
    if (!direction || !isFinite(line)) {
      const parsed = parseBetNameDirection(r.bet_name);
      if (parsed) {
        if (!direction) direction = parsed.direction;
        if (!isFinite(line)) line = parsed.line;
      }
    }
    const player = (r.player || r.batter || r.pitcher || '').trim();
    if (!player) { unmatched.push({ L: r.L, bet_name: r.bet_name, market: r.market, reason: 'no player name' }); return; }
    const market = (r.market || '').trim();
    const cls = matchNbaMarket(market);
    if (!cls) { unmatched.push({ L: r.L, player, bet_name: r.bet_name, market, reason: 'unknown NBA market' }); return; }
    if (!cls.supported) { unmatched.push({ L: r.L, player, bet_name: r.bet_name, market, stat: cls.stat, reason: 'unsupported_prop (no correlation data)' }); return; }
    if (!direction || !isFinite(line)) { unmatched.push({ L: r.L, player, bet_name: r.bet_name, market, reason: 'missing direction/line' }); return; }
    const fv = Number(r.avg_fv);
    if (!isFinite(fv)) { unmatched.push({ L: r.L, player, bet_name: r.bet_name, market, reason: 'avg_fv not numeric' }); return; }
    /* Column-drift guard: avg_fv shouldn't equal either half of
       avg_odds. Same check the batter path uses to catch the
       "DraftKings" / -309 bugs. */
    const avgOddsRaw = String(r.avg_odds == null ? '' : r.avg_odds);
    const oddsPair = avgOddsRaw.match(/([+-]?\d+)\s*\/\s*([+-]?\d+)/);
    let fvSuspicious = false;
    if (oddsPair) {
      const oa = Number(oddsPair[1]); const ob = Number(oddsPair[2]);
      if (fv === oa || fv === ob) {
        fvSuspicious = true;
        console.warn('[nba suspicious_fv] L=' + (r.L != null ? r.L : '?') + ' ' + (r.bet_name || player) + ': avg_fv=' + fv + ' matches avg_odds pair (' + oa + '/' + ob + ')');
      }
    }
    const rowIdRaw = (r.L !== undefined && r.L !== null && r.L !== '') ? r.L : ('idx' + idx);
    const key = player + '|' + String(rowIdRaw);
    if (seen.has(key)) return;
    seen.add(key);
    const L = Number.isFinite(Number(rowIdRaw)) ? Number(rowIdRaw) : -1;
    const booksCount = Number(r.books_count);
    out.push({
      player,
      team: (r.team || '').trim() || null,
      game: (r.game || '').trim() || null,
      stat: cls.stat,
      threshold: line,
      direction,
      leg: direction + ' ' + line + ' ' + cls.stat,
      avg_fv: fv,
      avg_odds: avgOddsRaw || null,
      _fv_suspicious: fvSuspicious,
      _L: L,
      _books: Number.isFinite(booksCount) ? booksCount : 0,
    });
  });
  /* Collapse duplicate (player, leg) by (books desc, L desc) — prefer
     the row with more books (sharper FV) and newer L (sheet usually
     appended). Averaging would mix potentially-wrong values; pick one. */
  const groups = new Map();
  for (const r of out) {
    const k = r.player + '|' + r.leg;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const collapsed = [];
  for (const [, rs] of groups) {
    if (rs.length === 1) { collapsed.push(rs[0]); continue; }
    rs.sort((a, b) => (b._books - a._books) || (b._L - a._L));
    collapsed.push(rs[0]);
  }
  return { rows: collapsed, unmatched };
}

/* groupNbaPlayers: merge Over+Under rows for the same (player, stat,
   threshold) into one prop record, nest by player. Same output shape
   as groupBatterPlayers so nbaEvTab.js's indexFvPlayers handles it
   without a sport-specific branch. Sparse sides are OK — if only Over
   is on the sheet, Under fields stay null. */
function groupNbaPlayers(normRows) {
  const players = new Map();
  for (const r of normRows) {
    if (!players.has(r.player)) {
      players.set(r.player, { player: r.player, team: r.team || null, game: r.game || null, propsByKey: new Map() });
    }
    const p = players.get(r.player);
    if (!p.team && r.team) p.team = r.team;
    if (!p.game && r.game) p.game = r.game;
    const propKey = r.stat + '|' + r.threshold;
    if (!p.propsByKey.has(propKey)) {
      p.propsByKey.set(propKey, {
        stat: r.stat, threshold: r.threshold,
        over_fv: null, over_avg_odds: null, over_books_count: null, over_L: null, over_fv_suspicious: false,
        under_fv: null, under_avg_odds: null, under_books_count: null, under_L: null, under_fv_suspicious: false,
      });
    }
    const prop = p.propsByKey.get(propKey);
    const side = r.direction === 'Over' ? 'over' : 'under';
    prop[side + '_fv'] = r.avg_fv;
    prop[side + '_avg_odds'] = r.avg_odds;
    prop[side + '_books_count'] = r._books;
    prop[side + '_L'] = r._L;
    prop[side + '_fv_suspicious'] = r._fv_suspicious;
  }
  const out = [];
  for (const p of players.values()) {
    const props = [...p.propsByKey.values()].sort((a, b) => (a.stat < b.stat ? -1 : a.stat > b.stat ? 1 : a.threshold - b.threshold));
    out.push({ player: p.player, team: p.team, game: p.game, props });
  }
  out.sort((a, b) => a.player.localeCompare(b.player));
  return out;
}

app.post('/api/extract-nba', aiLimit, async (req, res) => {
  try {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return res.status(500).json({ error: 'ANTHROPIC_API_KEY not set on server' });

    const { image, mime } = req.body || {};
    if (!image) return res.status(400).json({ error: 'Missing image (base64) in body' });

    const body = {
      model: 'claude-opus-4-8',
      max_tokens: 8000,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mime || 'image/png', data: image } },
          { type: 'text', text: NBA_FV_PROMPT }
        ]
      }]
    };

    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify(body)
    });

    const j = await r.json();
    if (j.error) return res.status(500).json({ error: j.error.message || 'Anthropic API error', detail: j.error });

    const txt = j.content && j.content[0] && j.content[0].text || '';
    const m = txt.match(/\{[\s\S]*\}/);
    if (!m) return res.status(500).json({ error: 'Could not parse JSON from model output', raw: txt });

    const cleaned = sanitizeModelJson(m[0]);
    try {
      const parsed = JSON.parse(cleaned);
      const rawRowCount = Array.isArray(parsed.rows) ? parsed.rows.length : 0;
      const { rows: normRows, unmatched } = normalizeNbaRows(parsed.rows);
      /* Schema-drift guard: if >20% of rows had non-numeric avg_fv the
         OCR probably misread the column layout (same bug class the
         batter endpoint guards against). Refuse to return a poisoned
         set; surface a sample for client-side diagnosis. */
      const badFvCount = unmatched.filter(u => u.reason === 'avg_fv not numeric').length;
      const badFvPct = rawRowCount > 0 ? badFvCount / rawRowCount : 0;
      if (rawRowCount >= 10 && badFvPct > 0.20) {
        return res.status(422).json({
          error: 'OCR misread the NBA sheet column layout — ' + badFvCount +
                 ' of ' + rawRowCount + ' rows (' + (badFvPct * 100).toFixed(0) +
                 '%) had non-numeric avg_fv. Check the FV column position vs NBA_FV_PROMPT.',
          bad_fv_count: badFvCount,
          total_row_count: rawRowCount,
          sample_bad_rows: unmatched.filter(u => u.reason === 'avg_fv not numeric').slice(0, 5),
        });
      }
      const players = groupNbaPlayers(normRows);
      return res.json({
        players,
        unmatched_markets: unmatched,
        ocr_stats: {
          raw_row_count: rawRowCount,
          normalized_row_count: normRows.length,
          bad_fv_count: badFvCount,
          unsupported_prop_count: unmatched.filter(u => u.reason && u.reason.indexOf('unsupported_prop') === 0).length,
        },
        sample_rows: (parsed.rows || []).slice(0, 3),
      });
    } catch (e) {
      return res.status(500).json({ error: 'JSON parse error: ' + e.message, raw: cleaned });
    }
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// ===== Tennis FV OCR =====
//
// One endpoint handles BOTH market sheets the user uploads — the prompt
// extracts whatever rows the model finds, and we auto-detect per-row
// whether it's a "1st Set Total Games" row or a "Game Spread" row by
// inspecting the `market` cell. The client accumulates rows across
// multiple uploads (one per market) before running the SGP pipeline.
//
// We extract `book_odds` as a STRING (two-sided pair like "-150 / +100"),
// the signed `fv` integer, and the row identifiers (game, name, market).
// `book_odds` is needed so the client's "DK lines as fair" mode can
// no-vig DK's own two-sided price instead of relying on the sharp FV.
const TENNIS_FV_PROMPT = `You are extracting tennis prop bets from a screenshot of a spreadsheet. Return ONLY valid JSON, no prose, no markdown fences.

The screenshot's columns may vary across sheets. Map source columns to these OUTPUT field names regardless of what the header says:

  OUTPUT FIELD       <-  SOURCE COLUMN ALIASES (any one)
  game               <-  game
  tournament         <-  tournament                          (optional; "" if absent)
  market             <-  market
  bet_name           <-  bet_name OR name
  book               <-  book
  book_odds          <-  odds OR book_odds                   (DK's two-sided pair, e.g. "-150 / +100")
  fv                 <-  avg_fv OR fv                        (single signed integer, sharp/consensus FV)
  devig_odds         <-  devig_odds                          (optional; "" if absent)

The "L" / "M" / "L/U" narrow indicator columns sit just before "book" or just after "bet_name" depending on the sheet. EVERY column to the right of those indicators is shifted one slot — so you MUST read by header text, not by counting positions from the left edge.

═══ HOW TO READ THE TABLE — ROW BY ROW, LEFT TO RIGHT ═══
1. Find the first data row. Slide your eye RIGHT across it, reading each cell in the order the headers appear.
2. Map the cell under each header to the OUTPUT field via the alias table above.
3. Emit one JSON object for that row. Move to the next row.
DO NOT scan a single column top-to-bottom and jump to the next column — process ONE COMPLETE ROW at a time.

═══ FIELD SEMANTICS ═══
- game: STRING containing BOTH players with " @ " between them. e.g. "Quentin Halys @ Ugo Humbert". Preserve exactly.
- tournament: STRING. e.g. "ATP French Open - Paris - France". Empty string if no such column.
- market: STRING copied EXACTLY. Expected: "1st Set Total Games" OR "Game Spread". Other markets are allowed but the downstream pipeline will ignore them.
- bet_name: STRING copied EXACTLY.
    * For 1st-Set-Total rows: "Over X.5" or "Under X.5" (X.5 a numeric line)
    * For Game-Spread rows: "<Full Player Name> +X.5" or "<Full Player Name> -X.5"
- book_odds: STRING. The DK two-sided pair like "-150 / +100" or "-110 / -135". Keep both sides and the separator. This is the "odds" column (the DK book column) — NOT the avg_odds / consensus column.
- fv: SINGLE signed integer copied from the avg_fv (or fv) column. ONE number, never a pair.

═══ MANDATORY SELF-CHECK BEFORE EMITTING EACH ROW ═══
(a) fv is a SINGLE integer, NO "/" character, NO second number.
(b) fv MUST NOT equal either half of book_odds or devig_odds for this row.
(c) fv MUST NOT be the literal word "DraftKings" / "Pinnacle" / "L" / "M" — those are different columns.
(d) book_odds contains a "/" between two signed numbers (DK's two-sided market).
(e) game contains "@" between two player names.
(f) market is the EXACT cell text under "market" — do NOT infer from bet_name.

═══ WORKED EXAMPLES ═══
1st-set-total row (older layout, "name" column):
{"game":"Quentin Halys @ Ugo Humbert","tournament":"","market":"1st Set Total Games","bet_name":"Over 8.5","book":"DraftKings","book_odds":"-525 / +300","fv":-578,"devig_odds":"-684 / +490"}

1st-set-total row (newer layout, "bet_name" + "tournament" columns):
{"game":"Yibing Wu @ Flavio Cobolli","tournament":"ATP French Open - Paris - France","market":"1st Set Total Games","bet_name":"Over 8.5","book":"DraftKings","book_odds":"-110 / -135","fv":-108,"devig_odds":""}

Game-spread row (newer layout):
{"game":"Alexander Zverev @ Tomas Machac","tournament":"ATP French Open - Paris - France","market":"Game Spread","bet_name":"Tomas Machac +6.5","book":"DraftKings","book_odds":"+100 / -140","fv":100,"devig_odds":""}

WRONG — fv copied from a half of book_odds:
{"bet_name":"Over 8.5","book_odds":"-525 / +300","fv":-525}
  — fv was the first half of the DK pair. NEVER do this.

═══ OUTPUT ═══
Return exactly this JSON shape, nothing else:
{"rows":[ <one normalized object per data row>, ... ]}`;

/* Parse an OCR row into a canonicalized tennis-leg record.
   Returns { kind: 'total'|'spread', ... } or { kind: null, reason } when
   the row can't be classified. */
function parseTennisRow(r) {
  if (!r || typeof r !== 'object') return { kind: null, reason: 'bad row' };
  const game = (r.game || '').trim();
  if (!game || game.indexOf('@') < 0) return { kind: null, reason: 'no game' };
  const market = (r.market || '').toLowerCase();
  // Accept either the new ("bet_name", "avg_fv", "odds") or the old
  // ("name", "fv", "book_odds") schema — the OCR prompt normalizes them
  // but we fall back per-key just in case.
  const name = (r.bet_name || r.name || '').trim();
  const fv = Number(r.fv != null && r.fv !== '' ? r.fv : r.avg_fv);
  const bookOdds = String(
    r.book_odds != null && r.book_odds !== '' ? r.book_odds
    : (r.odds != null ? r.odds : '')
  ).trim();
  const tournament = (r.tournament || '').trim();
  const players = game.split('@').map(s => s.trim());
  const [pA, pB] = [players[0] || '', players[1] || ''];

  if (market.indexOf('1st set total') >= 0 || market.indexOf('first set total') >= 0) {
    // name: "Over 8.5" / "Under 8.5"
    const m = name.match(/^(Over|Under)\s+(\d+(?:\.\d+)?)$/i);
    if (!m) return { kind: null, reason: 'unparseable 1st-set name: ' + name };
    return {
      kind: 'total',
      game, pA, pB, tournament,
      side: m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(), // Over | Under
      line: Number(m[2]),
      fv: Number.isFinite(fv) ? fv : null,
      book_odds: bookOdds,
      devig_odds: String(r.devig_odds || ''),
    };
  }

  if (market.indexOf('game spread') >= 0 || market.indexOf('game handicap') >= 0) {
    // name: "Tomas Machac +7.5" or "Rafael Jodar -8.5"
    const m = name.match(/^(.+?)\s+([+-])\s*(\d+(?:\.\d+)?)$/);
    if (!m) return { kind: null, reason: 'unparseable spread name: ' + name };
    const player = m[1].trim();
    const sign = m[2];
    const mag = Number(m[3]);
    return {
      kind: 'spread',
      game, pA, pB, tournament,
      player,
      sign,                       // "+" → dog ; "-" → favorite
      line: sign === '+' ? mag : -mag,   // signed line
      mag,
      isDog: sign === '+',
      fv: Number.isFinite(fv) ? fv : null,
      book_odds: bookOdds,
      devig_odds: String(r.devig_odds || ''),
    };
  }

  return { kind: null, reason: 'unknown market: ' + r.market };
}

app.post('/api/extract-tennis', aiLimit, async (req, res) => {
  try {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return res.status(500).json({ error: 'ANTHROPIC_API_KEY not set on server' });

    const { image, mime } = req.body || {};
    if (!image) return res.status(400).json({ error: 'Missing image (base64) in body' });

    const body = {
      model: 'claude-opus-4-8',
      max_tokens: 8000,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mime || 'image/png', data: image } },
          { type: 'text', text: TENNIS_FV_PROMPT }
        ]
      }]
    };

    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify(body)
    });

    const j = await r.json();
    if (j.error) return res.status(500).json({ error: j.error.message || 'Anthropic API error', detail: j.error });

    const txt = j.content && j.content[0] && j.content[0].text || '';
    const m = txt.match(/\{[\s\S]*\}/);
    if (!m) return res.status(500).json({ error: 'Could not parse JSON from model output', raw: txt });

    const cleaned = sanitizeModelJson(m[0]);
    let parsed;
    try {
      parsed = JSON.parse(cleaned);
    } catch (e) {
      return res.status(500).json({ error: 'JSON parse error: ' + e.message, raw: cleaned });
    }

    const rawRows = Array.isArray(parsed.rows) ? parsed.rows : [];
    const totals  = [];
    const spreads = [];
    const unmatched = [];
    rawRows.forEach((row) => {
      const parsedRow = parseTennisRow(row);
      if (parsedRow.kind === 'total')  return totals.push(parsedRow);
      if (parsedRow.kind === 'spread') return spreads.push(parsedRow);
      unmatched.push({ row, reason: parsedRow.reason });
    });

    return res.json({
      totals,
      spreads,
      unmatched,
      ocr_stats: { raw_row_count: rawRows.length, totals: totals.length, spreads: spreads.length },
      sample_rows: rawRows.slice(0, 3),
    });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// POST /api/dk/find-sgps-tennis — price a batch of tennis 2-leg SGPs.
// Request body: { candidates: [{ id, player_dog, event, set1_total_line, set1_total_side, match_handicap_line }] }
const TENNIS_DK_CACHE = new Map();
const TENNIS_DK_CACHE_TTL_MS = 10 * 60 * 1000;

function _tennisCacheKey(candidates) {
  var parts = candidates.map(function (c) {
    return [c.id, c.player_dog, c.set1_total_line, c.set1_total_side, c.match_handicap_line].join('|');
  }).slice().sort();
  return parts.join('\n');
}

app.post('/api/dk/find-sgps-tennis', async (req, res) => {
  try {
    const { candidates } = req.body || {};
    if (!Array.isArray(candidates) || !candidates.length) {
      return res.status(400).json({ error: 'candidates array required' });
    }
    const key = _tennisCacheKey(candidates);
    const hit = TENNIS_DK_CACHE.get(key);
    if (hit && Date.now() - hit.ts < TENNIS_DK_CACHE_TTL_MS) {
      return res.json(Object.assign({}, hit.body, { cached: true, cache_age_s: Math.round((Date.now() - hit.ts) / 1000) }));
    }
    const result = await dkCall(['find-sgps-tennis'], JSON.stringify({ candidates }));
    if (result.error && !result.results) return res.json(result);
    if (!result.error) cacheSet(TENNIS_DK_CACHE, key, { ts: Date.now(), body: result });
    return res.json(result);
  } catch (e) {
    return res.status(500).json({ error: 'DK find-sgps-tennis failed: ' + e.message });
  }
});

// GET /api/dk/tennis-resolve-league?slug=<slug>
// Server-side resolution of a DK public slug to the numeric league ID.
// DK's public URLs switched to slug routing; the backend still uses
// numeric IDs. Scrapes the public page via dk_api.py's curl_cffi
// session (which already bypasses Akamai) and extracts the embedded
// league ID. Cached 30 min per slug — IDs don't change mid-tournament.
// Default slug=french-open-men so the bare call resolves the current
// French Open M ID.
const TENNIS_LEAGUE_RESOLVE_CACHE = new Map();
const TENNIS_LEAGUE_RESOLVE_TTL_MS = 30 * 60 * 1000;

app.get('/api/dk/tennis-resolve-league', async (req, res) => {
  try {
    const slug = String(req.query.slug || 'french-open-men').trim();
    if (!/^[a-z0-9-]+$/i.test(slug)) {
      return res.status(400).json({ error: 'slug must be alphanumeric with dashes only' });
    }
    const hit = TENNIS_LEAGUE_RESOLVE_CACHE.get(slug);
    if (hit && Date.now() - hit.ts < TENNIS_LEAGUE_RESOLVE_TTL_MS) {
      return res.json(Object.assign({}, hit.body, {
        cached: true, cache_age_s: Math.round((Date.now() - hit.ts) / 1000),
      }));
    }
    const result = await dkCall(['resolve-tennis-league', slug]);
    if (!result.error && result.league_id) {
      cacheSet(TENNIS_LEAGUE_RESOLVE_CACHE, slug, { ts: Date.now(), body: result });
    }
    return res.json(result);
  } catch (e) {
    return res.status(500).json({ error: 'DK league resolve failed: ' + e.message });
  }
});

// GET /api/dk/tennis-games — DK tennis events for the current league
// (defaults to French Open men's via DK_TENNIS_LEAGUE_ID env var).
app.get('/api/dk/tennis-games', async (_req, res) => {
  try {
    const result = await dkCall(['games-tennis']);
    return res.json(result);
  } catch (e) {
    return res.status(500).json({ error: 'DK tennis games failed: ' + e.message });
  }
});

// POST /api/dk/tennis-autoscan — auto-enumerate the full SGP candidate
// set straight from DK. No FV-sheet upload required. Returns priced
// candidates with two-sided per-leg DK odds + DK SGP price; the client
// no-vigs to derive pa/pb, applies the hardcoded set-1 correlation,
// and computes EV. Cached server-side for 10 minutes keyed by the
// {lines, max_handicap} request fingerprint.
const TENNIS_AUTOSCAN_CACHE = new Map();
const TENNIS_AUTOSCAN_TTL_MS = 10 * 60 * 1000;

app.post('/api/dk/tennis-autoscan', async (req, res) => {
  try {
    const params = req.body || {};
    const key = JSON.stringify({
      lines: Array.isArray(params.lines) ? params.lines.slice().sort() : null,
      max_handicap: params.max_handicap != null ? Number(params.max_handicap) : null,
      league_id: params.league_id != null ? String(params.league_id) : null,
    });
    const hit = TENNIS_AUTOSCAN_CACHE.get(key);
    if (hit && Date.now() - hit.ts < TENNIS_AUTOSCAN_TTL_MS) {
      return res.json(Object.assign({}, hit.body, {
        cached: true, cache_age_s: Math.round((Date.now() - hit.ts) / 1000)
      }));
    }
    const result = await dkCall(['enumerate-sgps-tennis'], JSON.stringify(params));
    if (result.error && !result.candidates) return res.json(result);
    if (!result.error) cacheSet(TENNIS_AUTOSCAN_CACHE, key, { ts: Date.now(), body: result });
    return res.json(result);
  } catch (e) {
    return res.status(500).json({ error: 'DK tennis autoscan failed: ' + e.message });
  }
});

// ===== World Cup (soccer) =====
// Flow: user prints the Pinnacle match page to PDF and uploads it here.
// We extract the text layer (pdf-parse), parse the combo market groups
// (pinnacleSoccer.js), and return them raw — the client devigs each group
// (they're exhaustive partitions) and computes EV against DK's posted
// combo-market odds from /api/dk/find-sgps-worldcup.
const { parsePinnacleSoccerText, MARKET_DEFS: WC_MARKET_DEFS } = require('./pinnacleSoccer');

const WC_PDF_MAX_BYTES = 20 * 1024 * 1024;
const wcPdfUpload = (() => {
  const multer = require('multer');
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: WC_PDF_MAX_BYTES, files: 1, fields: 4 },
  });
})();

app.post('/api/extract-worldcup-pdf', (req, res) => {
  wcPdfUpload.single('file')(req, res, async function (err) {
    if (err) {
      const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      return res.status(status).json({ error: 'Upload rejected: ' + err.message });
    }
    try {
      if (!req.file || !req.file.buffer) {
        return res.status(400).json({ error: 'No PDF file in request (field name: file)' });
      }
      if (!/^%PDF/.test(req.file.buffer.slice(0, 5).toString('latin1'))) {
        return res.status(400).json({ error: 'File is not a PDF' });
      }
      const pdfParse = require('pdf-parse');
      const data = await pdfParse(req.file.buffer);
      const parsed = parsePinnacleSoccerText(data.text || '');
      if (!parsed.home || !parsed.away) {
        return res.status(422).json({
          error: 'Could not find the two team names in this PDF — is it a Pinnacle soccer match page?',
          pages: data.numpages,
        });
      }
      const sgpKeys = WC_MARKET_DEFS.filter(d => d.sgp).map(d => d.key);
      const foundSgp = sgpKeys.filter(k => (parsed.markets[k] || []).length >= 2);
      return res.json({
        ok: true,
        pages: data.numpages,
        home: parsed.home,
        away: parsed.away,
        league: parsed.league,
        kickoff: parsed.kickoff,
        markets: parsed.markets,
        market_defs: WC_MARKET_DEFS.map(d => ({ key: d.key, label: d.label, sgp: !!d.sgp })),
        sgp_markets_found: foundSgp,
      });
    } catch (e) {
      return res.status(500).json({ error: 'PDF parse failed: ' + e.message });
    }
  });
});

// Soccer league registry (World Cup, EPL, …). Lets the client populate a
// league picker without hardcoding ids. Cached — the registry is static.
const SOCCER_LEAGUES_CACHE = { ts: 0, body: null };
const SOCCER_LEAGUES_TTL_MS = 60 * 60 * 1000;

app.get('/api/soccer/leagues', async (_req, res) => {
  try {
    if (SOCCER_LEAGUES_CACHE.body && Date.now() - SOCCER_LEAGUES_CACHE.ts < SOCCER_LEAGUES_TTL_MS) {
      return res.json(Object.assign({}, SOCCER_LEAGUES_CACHE.body, { cached: true }));
    }
    const result = await dkCall(['soccer-leagues']);
    if (!result.error) { SOCCER_LEAGUES_CACHE.ts = Date.now(); SOCCER_LEAGUES_CACHE.body = result; }
    return res.json(result);
  } catch (e) {
    return res.status(500).json({ error: 'soccer leagues failed: ' + e.message });
  }
});

// Live pull from Pinnacle's guest API — no PDF required. Same output shape
// as /api/extract-worldcup-pdf so the client reuses one code path. Accepts an
// optional ?league=<key> (worldcup|epl|…) or ?leagueId=<pinnacle numeric id>;
// blank = the server default (World Cup). Cache is keyed per league so
// switching leagues doesn't serve a stale slate.
const PIN_WC_GAMES_CACHE = new Map();
const PIN_WC_GAMES_TTL_MS = 5 * 60 * 1000;

app.get('/api/pinnacle/worldcup-games', async (req, res) => {
  try {
    const league = String(req.query.league || '').trim().toLowerCase();
    const leagueId = String(req.query.leagueId || '').trim();
    // Prefer an explicit numeric Pinnacle id; else a registry key; else default.
    const arg = /^\d+$/.test(leagueId) ? leagueId
      : (/^[a-z0-9_-]+$/.test(league) ? league : '');
    const cacheKey = arg || '__default__';
    const hit = PIN_WC_GAMES_CACHE.get(cacheKey);
    if (hit && Date.now() - hit.ts < PIN_WC_GAMES_TTL_MS) {
      return res.json(Object.assign({}, hit.body, { cached: true }));
    }
    const args = ['pinnacle-wc-games'];
    if (arg) args.push(arg);
    const result = await dkCall(args);
    if (!result.error) cacheSet(PIN_WC_GAMES_CACHE, cacheKey, { ts: Date.now(), body: result });
    return res.json(result);
  } catch (e) {
    return res.status(500).json({ error: 'Pinnacle games failed: ' + e.message });
  }
});

const PIN_WC_MATCH_CACHE = new Map();
const PIN_WC_MATCH_TTL_MS = 2 * 60 * 1000;

app.get('/api/pinnacle/worldcup-match/:matchupId', async (req, res) => {
  try {
    const mid = String(req.params.matchupId || '');
    if (!/^\d+$/.test(mid)) return res.status(400).json({ error: 'numeric matchupId required' });
    const hit = PIN_WC_MATCH_CACHE.get(mid);
    if (hit && Date.now() - hit.ts < PIN_WC_MATCH_TTL_MS) {
      return res.json(Object.assign({}, hit.body, { cached: true }));
    }
    const result = await dkCall(['pinnacle-wc-specials', mid]);
    if (!result.error) cacheSet(PIN_WC_MATCH_CACHE, mid, { ts: Date.now(), body: result });
    return res.json(result);
  } catch (e) {
    return res.status(500).json({ error: 'Pinnacle match fetch failed: ' + e.message });
  }
});

// GET /api/pinnacle/nba-props — today's NBA main lines from Pinnacle (player
// props with both prices, game and team totals). The NBA dashboard prices its
// plug-in r at these lines and opens the prop builder on them. Two league-wide
// calls through dk_api.py's curl_cffi session; cached two minutes.
let PIN_NBA_CACHE = null;
const PIN_NBA_TTL_MS = 2 * 60 * 1000;

app.get('/api/pinnacle/nba-props', async (req, res) => {
  try {
    if (PIN_NBA_CACHE && Date.now() - PIN_NBA_CACHE.ts < PIN_NBA_TTL_MS) {
      return res.json(Object.assign({}, PIN_NBA_CACHE.body, { cached: true }));
    }
    const result = await dkCall(['pinnacle-nba-props']);
    if (!result.error) PIN_NBA_CACHE = { ts: Date.now(), body: result };
    return res.json(result);
  } catch (e) {
    return res.status(500).json({ error: 'Pinnacle NBA props failed: ' + e.message });
  }
});

// GET /api/dk/worldcup-resolve-league?slug=world-cup-2026
const WC_LEAGUE_RESOLVE_CACHE = new Map();
const WC_LEAGUE_RESOLVE_TTL_MS = 30 * 60 * 1000;

app.get('/api/dk/worldcup-resolve-league', async (req, res) => {
  try {
    const slug = String(req.query.slug || 'world-cup-2026').trim();
    if (!/^[a-z0-9-]+$/i.test(slug)) {
      return res.status(400).json({ error: 'slug must be alphanumeric with dashes only' });
    }
    const hit = WC_LEAGUE_RESOLVE_CACHE.get(slug);
    if (hit && Date.now() - hit.ts < WC_LEAGUE_RESOLVE_TTL_MS) {
      return res.json(Object.assign({}, hit.body, {
        cached: true, cache_age_s: Math.round((Date.now() - hit.ts) / 1000),
      }));
    }
    const result = await dkCall(['resolve-worldcup-league', slug]);
    if (!result.error && result.league_id) {
      cacheSet(WC_LEAGUE_RESOLVE_CACHE, slug, { ts: Date.now(), body: result });
    }
    return res.json(result);
  } catch (e) {
    return res.status(500).json({ error: 'DK league resolve failed: ' + e.message });
  }
});

// GET /api/dk/worldcup-games — DK World Cup slate (league via env or slug resolve)
app.get('/api/dk/worldcup-games', async (req, res) => {
  try {
    const args = ['games-worldcup'];
    if (req.query.league_id && /^\d+$/.test(String(req.query.league_id))) {
      args.push(String(req.query.league_id));
    }
    const result = await dkCall(args);
    return res.json(result);
  } catch (e) {
    return res.status(500).json({ error: 'DK worldcup games failed: ' + e.message });
  }
});

// POST /api/dk/find-sgps-worldcup — match Pinnacle combo candidates to DK's
// posted combo markets for one match, return DK odds per candidate.
const WC_DK_CACHE = new Map();
const WC_DK_CACHE_TTL_MS = 5 * 60 * 1000;

app.post('/api/dk/find-sgps-worldcup', async (req, res) => {
  try {
    const body = req.body || {};
    const { candidates, home, away } = body;
    if (!Array.isArray(candidates) || !candidates.length) {
      return res.status(400).json({ error: 'candidates array required' });
    }
    if (!home || !away) {
      return res.status(400).json({ error: 'home and away required' });
    }
    const key = JSON.stringify([home, away, body.league || '', body.league_id || '',
      body.league_slug || '', candidates.map(c => c.id).sort()]);
    const hit = WC_DK_CACHE.get(key);
    if (hit && Date.now() - hit.ts < WC_DK_CACHE_TTL_MS) {
      return res.json(Object.assign({}, hit.body, { cached: true, cache_age_s: Math.round((Date.now() - hit.ts) / 1000) }));
    }
    const result = await dkCall(['find-sgps-worldcup'], JSON.stringify(body));
    if (!result.error) cacheSet(WC_DK_CACHE, key, { ts: Date.now(), body: result });
    return res.json(result);
  } catch (e) {
    return res.status(500).json({ error: 'DK find-sgps-worldcup failed: ' + e.message });
  }
});

// ===== SGP AI Insight =====
app.post('/api/sgp-insight', aiLimit, async (req, res) => {
  try {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) return res.status(500).json({ error: 'ANTHROPIC_API_KEY not set on server' });

    const { prompt } = req.body || {};
    if (!prompt) return res.status(400).json({ error: 'Missing prompt in body' });

    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 512,
        messages: [{ role: 'user', content: prompt }]
      })
    });

    const j = await r.json();
    if (j.error) return res.status(500).json({ error: j.error.message || 'Anthropic API error' });

    const text = (j.content && j.content[0] && j.content[0].text) || '';
    return res.json({ text });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// ===== DraftKings SGP API proxy =====
// Uses a Python helper (dk_api.py) with curl_cffi for Chrome TLS impersonation
// to bypass DraftKings Akamai bot protection. Node.js fetch gets 403'd.
const { execFile } = require('child_process');
const DK_PY = path.join(__dirname, 'dk_api.py');

// Which interpreter runs the Python helpers. On Linux/macOS (and the Railway
// image) `python3` is right; on Windows the launcher is usually `python` and
// `python3` either doesn't exist or is the Store stub that opens a web page —
// which surfaced as an opaque "dk_api.py exited with code 9009". Resolve it
// once at boot: PYTHON env wins, else the platform default, and fall back to
// whichever of python3/python actually answers --version.
const PYTHON = (function resolvePython() {
  const explicit = (process.env.PYTHON || '').trim();
  if (explicit) return explicit;
  const candidates = process.platform === 'win32'
    ? ['python', 'python3', 'py']
    : ['python3', 'python'];
  for (const cmd of candidates) {
    try {
      const probe = require('child_process').spawnSync(cmd, ['--version'], { timeout: 5000 });
      // A Windows Store stub exits non-zero (or errors) instead of printing a
      // version, so status===0 is the real check, not merely "no error".
      if (!probe.error && probe.status === 0) return cmd;
    } catch (_) { /* try the next candidate */ }
  }
  return candidates[0];   // nothing answered; let the spawn fail loudly
})();
console.log('Python interpreter: ' + PYTHON + ' (override with PYTHON=...)');

// Runtime DK cookie set from the website (POST /api/dk/cookies) instead of the
// DK_COOKIES env var — lets you paste a fresh cookie from your phone without a
// Railway redeploy. Held in memory only (never logged, never written to disk,
// never echoed back); re-paste after a container restart or when it expires.
// When set, it is injected into the dk_api.py subprocess env and OVERRIDES the
// DK_COOKIES env var for that call.
let DK_RUNTIME_COOKIES = '';
let DK_RUNTIME_COOKIES_TS = 0;

// _abck carries its Akamai validation state in the 2nd '~'-delimited field:
// -1 = unvalidated (won't clear the wager endpoint), anything else = validated.
function abckState(cookieStr) {
  const m = /(?:^|;\s*)_abck=([^;]+)/.exec(cookieStr || '');
  if (!m) return 'absent';
  const parts = decodeURIComponent(m[1]).split('~');
  return (parts.length > 1 && parts[1] !== '-1') ? 'validated' : 'unvalidated';
}

function dkCall(args, stdinData) {
  return new Promise((resolve, reject) => {
    const childEnv = DK_RUNTIME_COOKIES
      ? Object.assign({}, process.env, { DK_COOKIES: DK_RUNTIME_COOKIES })
      : process.env;
    const proc = require('child_process').spawn(PYTHON, [DK_PY, ...args], {
      maxBuffer: 50 * 1024 * 1024,
      timeout: 130000,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: childEnv,
    });
    let stdout = '', stderr = '';
    proc.stdout.on('data', d => stdout += d);
    proc.stderr.on('data', d => stderr += d);
    // Without these two, a helper that dies before reading its input (EPIPE) or an interpreter that
    // can't be started is an unhandled 'error' event, and the whole server goes down with it.
    proc.on('error', reject);
    proc.stdin.on('error', () => {});
    proc.on('close', code => {
      if (code !== 0) {
        // dk_api.py prints {"error": ...} to stdout before exiting 1 — that
        // message (e.g. "calculateBets HTTP 403") is the actual diagnosis;
        // only fall back to stderr / the opaque exit code when there is none.
        try {
          const parsed = JSON.parse(stdout);
          if (parsed && parsed.error) return reject(new Error(parsed.error));
        } catch (_) { /* not JSON — fall through */ }
        return reject(new Error(stderr || 'dk_api.py exited with code ' + code));
      }
      try { resolve(JSON.parse(stdout)); }
      catch (e) { reject(new Error('Failed to parse dk_api.py output: ' + stdout.slice(0, 200))); }
    });
    if (stdinData) { proc.stdin.write(stdinData); }
    proc.stdin.end();
  });
}

// POST /api/soccer/scrape-all — one-button sweep of the major soccer leagues:
// every upcoming game's Pinnacle combo fair lines vs DK's real 2-leg SGP price,
// one flat EV-ranked list. Body (all optional): { sgp_only, max_games,
// window_hours, leagues, deadline_s }. Cached briefly since it's expensive.
const SOCCER_SWEEP_CACHE = new Map();
const SOCCER_SWEEP_TTL_MS = 2 * 60 * 1000;

app.post('/api/soccer/scrape-all', async (req, res) => {
  try {
    const body = req.body || {};
    const key = JSON.stringify([!!body.sgp_only, body.max_games || '', body.window_hours || '',
      (body.leagues || []).join(',')]);
    const hit = SOCCER_SWEEP_CACHE.get(key);
    if (hit && Date.now() - hit.ts < SOCCER_SWEEP_TTL_MS) {
      return res.json(Object.assign({}, hit.body, { cached: true, cache_age_s: Math.round((Date.now() - hit.ts) / 1000) }));
    }
    const result = await dkCall(['find-sgps-soccer-all'], JSON.stringify(body));
    if (!result.error) cacheSet(SOCCER_SWEEP_CACHE, key, { ts: Date.now(), body: result });
    return res.json(result);
  } catch (e) {
    return res.status(500).json({ error: 'soccer scrape failed: ' + e.message });
  }
});

// ===== DK cookie, set from the website (no Railway redeploy needed) =====
// POST a cookie string here instead of editing the DK_COOKIES env var. It's
// held in server memory only — never logged, never written to disk, never
// returned in a response — and injected into the dk_api.py pricing subprocess,
// overriding DK_COOKIES for the call. Re-paste after a restart or when the
// cookie expires. The app has no auth (same as every other route here), so
// only expose the deployment to people you'd trust with your DK session.
app.post('/api/dk/cookies', (req, res) => {
  try {
    const raw = String((req.body && req.body.cookies) || '').trim();
    if (!raw || raw.indexOf('=') === -1) {
      return res.status(400).json({ error: 'Paste the DK cookie string (name=value; name=value; …).' });
    }
    DK_RUNTIME_COOKIES = raw;
    DK_RUNTIME_COOKIES_TS = Date.now();
    // A fresh cookie should re-price everything — drop cached DK scan results
    // so the next scan actually re-calls calculateBets with the new session.
    try { WC_DK_CACHE.clear(); } catch (_) {}
    try { SOCCER_SWEEP_CACHE.clear(); } catch (_) {}
    const state = abckState(raw);
    let warning = null;
    if (state === 'absent') {
      warning = 'No _abck cookie found — copy the full document.cookie from draftkings.com.';
    } else if (state === 'unvalidated') {
      warning = 'The _abck cookie is not validated yet (its 2nd "~" field is -1). ' +
        'On draftkings.com, click into a game / add legs to a bet slip, then copy again.';
    }
    return res.json({
      ok: true,
      abck: state,                 // validated | unvalidated | absent
      warning: warning,
      cookieCount: raw.split(';').filter(s => s.indexOf('=') > -1).length,
    });
  } catch (e) {
    return res.status(500).json({ error: 'Set DK cookies failed: ' + e.message });
  }
});

// GET current cookie status (never returns the value itself).
app.get('/api/dk/cookies', (_req, res) => {
  if (!DK_RUNTIME_COOKIES) {
    return res.json({ set: false, envFallback: !!process.env.DK_COOKIES });
  }
  return res.json({
    set: true,
    abck: abckState(DK_RUNTIME_COOKIES),
    ageSec: Math.round((Date.now() - DK_RUNTIME_COOKIES_TS) / 1000),
    cookieCount: DK_RUNTIME_COOKIES.split(';').filter(s => s.indexOf('=') > -1).length,
  });
});

// Clear the runtime cookie (falls back to the DK_COOKIES env var, if any).
app.delete('/api/dk/cookies', (_req, res) => {
  DK_RUNTIME_COOKIES = '';
  DK_RUNTIME_COOKIES_TS = 0;
  try { WC_DK_CACHE.clear(); } catch (_) {}
  try { SOCCER_SWEEP_CACHE.clear(); } catch (_) {}
  return res.json({ ok: true, set: false });
});

// GET /api/combo-spec — DK-legal SGP combo whitelist (repo-root combo_spec.json).
// Consumed by the frontend's FV-only fallback: when DK pricing is unreachable
// the client enumerates combos from the OCR'd screenshot legs itself, and it
// needs the same pair/triple validity rules find-sgps would have applied.
// require() caches the parsed JSON for the process lifetime — the spec only
// changes with a deploy.
app.get('/api/combo-spec', (_req, res) => {
  try {
    const spec = require('./combo_spec.json');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.json(spec);
  } catch (e) {
    return res.status(500).json({ error: 'combo_spec.json unavailable: ' + e.message });
  }
});

// GET /api/dk/games — today's MLB games from DraftKings
app.get('/api/dk/games', async (_req, res) => {
  try {
    const result = await dkCall(['games']);
    if (result.error) return res.status(500).json(result);
    return res.json(result);
  } catch (e) {
    return res.status(500).json({ error: 'DK games fetch failed: ' + e.message });
  }
});

// GET /api/dk/markets/:eventId — all markets + selections for a game
app.get('/api/dk/markets/:eventId', async (req, res) => {
  try {
    const result = await dkCall(['markets', req.params.eventId]);
    if (result.error) return res.status(500).json(result);
    return res.json(result);
  } catch (e) {
    return res.status(500).json({ error: 'DK markets fetch failed: ' + e.message });
  }
});

// GET /api/dk/featured/:eventId — auto-built and pre-priced SGPs for a game
app.get('/api/dk/featured/:eventId', async (req, res) => {
  try {
    const result = await dkCall(['featured', req.params.eventId]);
    if (result.error) return res.status(500).json(result);
    return res.json(result);
  } catch (e) {
    return res.status(500).json({ error: 'DK featured fetch failed: ' + e.message });
  }
});

// POST /api/dk/find-sgps — unified: take OCR'd legs, match to DK, enumerate + price combos
// Body: { legs: [...], enumSize?: 2|3 }. enumSize defaults to 2 for back-compat;
// clients that opt into 3-leg must send enumSize:3. DK pricing is N-leg native,
// but C(k,3) price calls cost time, so the extra budget is only paid on demand.
app.post('/api/dk/find-sgps', async (req, res) => {
  try {
    const { legs, enumSize } = req.body || {};
    if (!Array.isArray(legs) || !legs.length) return res.status(400).json({ error: 'legs array required' });
    const size = enumSize === 3 ? 3 : 2;
    const payload = size === 3 ? { legs, enumSize: 3 } : legs;
    const result = await dkCall(['find-sgps'], JSON.stringify(payload));
    if (result.error && !result.pitchers) return res.json(result);
    return res.json(result);
  } catch (e) {
    return res.status(500).json({ error: 'DK find-sgps failed: ' + e.message });
  }
});

// POST /api/dk/find-sgps-teammate — batter teammate-pair SGP pricing.
// Request body: { candidates: [{ id, team, player_a, leg_a, player_b, leg_b }] }
// Response: { results: [{ id, matched, dk_odds, dk_decimal, missing? }], events_scanned, truncated? }
// Same Akamai-throttling story as find-sgps; per-call deadline ~110s.
app.post('/api/dk/find-sgps-teammate', async (req, res) => {
  try {
    const { candidates } = req.body || {};
    if (!Array.isArray(candidates) || !candidates.length) {
      return res.status(400).json({ error: 'candidates array required' });
    }
    const result = await dkCall(['find-sgps-teammate'], JSON.stringify({ candidates }));
    if (result.error && !result.results) return res.json(result);
    return res.json(result);
  } catch (e) {
    return res.status(500).json({ error: 'DK find-sgps-teammate failed: ' + e.message });
  }
});

// POST /api/dk/find-sgps-nba — same-player NBA 2-leg SGP pricing.
// Request body: { candidates: [{ id, player, game, prop1, side1, line1, prop2, side2, line2 }] }
// Response: { results: [{ id, matched, dk_odds, dk_decimal, missing? }], events_scanned, cached?, truncated? }
//
// Cache: 10-minute TTL keyed by a stable hash of the sorted candidate
// handles + their (player, prop, side, line) fingerprint. Selections
// rarely move intraday, and a user re-scan on the same slate is the
// common case — serving cached here avoids burning ~20 calculateBets
// calls + a fresh subcat scan per reload.
const NBA_DK_CACHE = new Map();
const NBA_DK_CACHE_TTL_MS = 10 * 60 * 1000;

function _nbaCacheKey(candidates) {
  var parts = candidates.map(function (c) {
    return [c.id, c.player, c.prop1, c.side1, c.line1, c.prop2, c.side2, c.line2].join('|');
  }).slice().sort();
  return parts.join('\n');
}

app.post('/api/dk/find-sgps-nba', async (req, res) => {
  try {
    const { candidates } = req.body || {};
    if (!Array.isArray(candidates) || !candidates.length) {
      return res.status(400).json({ error: 'candidates array required' });
    }
    const key = _nbaCacheKey(candidates);
    const hit = NBA_DK_CACHE.get(key);
    if (hit && Date.now() - hit.ts < NBA_DK_CACHE_TTL_MS) {
      return res.json(Object.assign({}, hit.body, { cached: true, cache_age_s: Math.round((Date.now() - hit.ts) / 1000) }));
    }
    const result = await dkCall(['find-sgps-nba'], JSON.stringify({ candidates }));
    if (result.error && !result.results) return res.json(result);
    /* Only cache successful responses. A single transient Akamai 503
       shouldn't lock in a broken response for 10 minutes. */
    if (!result.error) cacheSet(NBA_DK_CACHE, key, { ts: Date.now(), body: result });
    return res.json(result);
  } catch (e) {
    return res.status(500).json({ error: 'DK find-sgps-nba failed: ' + e.message });
  }
});

// POST /api/dk/price — get correlated SGP price from DraftKings
app.post('/api/dk/price', async (req, res) => {
  try {
    const { selections } = req.body;
    if (!Array.isArray(selections) || selections.length < 2)
      return res.status(400).json({ error: 'Need at least 2 selection IDs' });
    // Pass selection IDs via stdin to avoid shell escaping issues with # chars
    const result = await dkCall(['price'], JSON.stringify(selections));
    if (result.error) return res.json(result);
    return res.json(result);
  } catch (e) {
    return res.status(500).json({ error: 'DK price fetch failed: ' + e.message });
  }
});

// ===== MLB Lineups =====
// GET /api/lineups?date=YYYY-MM-DD
// Pulls tonight's slate + batting orders from the free MLB Stats API.
//
// Endpoints used:
//   https://statsapi.mlb.com/api/v1/schedule?sportId=1&date=<DATE>&hydrate=probablePitcher,lineups,team
//   https://statsapi.mlb.com/api/v1/game/<gamePk>/boxscore
//   https://statsapi.mlb.com/api/v1/schedule?sportId=1&teamId=<ID>&startDate=<D-3>&endDate=<D-1>
//     (used to locate a projected-lineup source when tonight's lineup isn't posted yet)
//
// Status values returned:
//   confirmed  — MLB has posted both full 9-batter orders in the schedule hydrate
//   projected  — hydrate was empty, so we fell back to the team's most recent played
//                game's batting order as a guess
//   awaiting   — no hydrate lineup and no recent played game found (early in season
//                or for a team that just returned from an off-day)
//
// Cache: per-date, 10-minute TTL. Long enough to absorb refresh clicks, short
// enough that a confirmed lineup shows up quickly after MLB posts it.

const LINEUP_CACHE = new Map();          // key: date, val: { ts, body }
const LINEUP_CACHE_TTL_MS = 10 * 60 * 1000;
const BOXSCORE_CACHE = new Map();        // key: gamePk, val: { ts, data }
const BOXSCORE_CACHE_TTL_MS = 60 * 60 * 1000;
const PERSON_CACHE = new Map();          // key: personId, val: { batSide, primaryPosition, fullName }

async function mlbApi(pathAndQuery) {
  const url = 'https://statsapi.mlb.com' + pathAndQuery;
  const r = await fetch(url);
  if (!r.ok) throw new Error('MLB Stats API ' + r.status + ' on ' + pathAndQuery);
  return r.json();
}

async function getBoxscore(gamePk) {
  const hit = BOXSCORE_CACHE.get(gamePk);
  if (hit && Date.now() - hit.ts < BOXSCORE_CACHE_TTL_MS) return hit.data;
  const j = await mlbApi('/api/v1/game/' + gamePk + '/boxscore');
  cacheSet(BOXSCORE_CACHE, gamePk, { ts: Date.now(), data: j });
  return j;
}

// Batched person lookup. Boxscore person records are stripped down (no
// batSide) and hitting /api/v1/people/<id> 180 times per slate is abusive,
// so we cache per-ID forever and fetch missing IDs in chunks of 100.
async function enrichPeople(personIds) {
  const missing = [];
  for (const id of personIds) { if (id != null && !PERSON_CACHE.has(id)) missing.push(id); }
  if (!missing.length) return;
  const CHUNK = 100;
  for (let i = 0; i < missing.length; i += CHUNK) {
    const ids = missing.slice(i, i + CHUNK);
    try {
      const j = await mlbApi('/api/v1/people?personIds=' + ids.join(','));
      for (const p of (j.people || [])) {
        PERSON_CACHE.set(p.id, {
          batSide: (p.batSide && p.batSide.code) || null,
          primaryPosition: (p.primaryPosition && p.primaryPosition.abbreviation) || null,
          fullName: p.fullName || null,
        });
      }
    } catch (e) {
      if (DEBUG) console.warn('[lineups] person enrich failed for', ids.length, 'ids:', e.message);
    }
  }
}

// Build a { personId -> { position, hand } } lookup for a game from its
// boxscore. batSide lives on the nested `person` object; the top-level
// `position` is this player's position in THIS game.
function extractPlayerMetaFromBoxscore(box, side) {
  const out = {};
  const team = box && box.teams && box.teams[side];
  if (!team || !team.players) return out;
  for (const key of Object.keys(team.players)) {
    const p = team.players[key];
    if (!p || !p.person) continue;
    const person = p.person;
    out[person.id] = {
      fullName: person.fullName || null,
      position: (p.position && p.position.abbreviation) || null,
      hand: (person.batSide && person.batSide.code) || null,
      battingOrder: p.battingOrder ? parseInt(p.battingOrder, 10) : null,
    };
  }
  return out;
}

function normalizeHydratePlayer(p, slot, metaById) {
  if (!p) return null;
  const id = p.id || (p.person && p.person.id) || null;
  const meta = id != null ? (metaById[id] || {}) : {};
  /* MLB Stats API returns names with diacritics (e.g. "Andrés Giménez").
     We preserve that on `displayName` for the UI but fold `player` to
     ASCII so the join key matches the ASCII forms used in TEAMMATE_DATA
     and in FV-sheet OCR output. */
  const raw = p.fullName || (p.person && p.person.fullName) || meta.fullName || null;
  return {
    player: foldAscii(raw),
    displayName: raw,
    slot,
    position: (p.primaryPosition && p.primaryPosition.abbreviation) || meta.position || null,
    hand: (p.batSide && p.batSide.code) || meta.hand || null,
    mlbam_id: id,
  };
}

// Pre-game lineup from a boxscore (projected-lineup fallback). battingOrder in
// boxscore is "100"/"200"/.../"900" for slots 1-9, starter vs. substitute
// encoded in the trailing two digits. We only keep starters (orderPos ending
// in "00") and take the first 9 by ascending order.
function lineupFromBoxscore(box, side) {
  const team = box && box.teams && box.teams[side];
  if (!team || !team.players) return [];
  const starters = [];
  for (const key of Object.keys(team.players)) {
    const p = team.players[key];
    if (!p || !p.battingOrder) continue;
    const bo = parseInt(p.battingOrder, 10);
    if (!Number.isFinite(bo) || bo % 100 !== 0) continue; // keep slot-100 starters only
    /* Same display/canonical split as normalizeHydratePlayer above. */
    const fullName = p.person && p.person.fullName;
    starters.push({
      slot: bo / 100,
      player: foldAscii(fullName),
      displayName: fullName,
      position: (p.position && p.position.abbreviation) || null,
      hand: (p.person && p.person.batSide && p.person.batSide.code) || null,
      mlbam_id: p.person && p.person.id,
    });
  }
  starters.sort((a, b) => a.slot - b.slot);
  return starters.slice(0, 9);
}

function shiftDateYmd(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Look back up to 3 days for a team's most recent completed game; return its
// gamePk or null. We go day-by-day (rather than one 3-day range call) so the
// most-recent game wins even when MLB returns dates in ascending order.
async function findRecentGameForTeam(teamId, beforeDate) {
  for (let back = 1; back <= 3; back++) {
    const d = shiftDateYmd(beforeDate, -back);
    try {
      const j = await mlbApi(
        '/api/v1/schedule?sportId=1&teamId=' + teamId + '&date=' + d
      );
      const dates = j.dates || [];
      for (const dd of dates) {
        for (const g of (dd.games || [])) {
          const state = g.status && g.status.abstractGameState;
          // Only "Final" games have a batting order we can trust as the most
          // recent posted lineup. "Postponed" or "Cancelled" won't.
          if (state === 'Final') return g.gamePk;
        }
      }
    } catch (_) { /* swallow and try the next day back */ }
  }
  return null;
}

async function buildGameEntry(g) {
  const homeTeam = g.teams.home.team || {};
  const awayTeam = g.teams.away.team || {};
  const homeTeamId = homeTeam.id;
  const awayTeamId = awayTeam.id;
  const hydrateHome = (g.lineups && g.lineups.homePlayers) || [];
  const hydrateAway = (g.lineups && g.lineups.awayPlayers) || [];

  // Pull a boxscore for position/hand enrichment when lineups ARE posted —
  // hydrate player shapes vary and often omit batSide. We also reuse the
  // boxscore for projected-lineup fallback below if hydrate is empty.
  let box = null;
  try { box = await getBoxscore(g.gamePk); } catch (_) { box = null; }
  const homeMeta = box ? extractPlayerMetaFromBoxscore(box, 'home') : {};
  const awayMeta = box ? extractPlayerMetaFromBoxscore(box, 'away') : {};

  let homeLineup = hydrateHome.map((p, i) => normalizeHydratePlayer(p, i + 1, homeMeta)).filter(Boolean);
  let awayLineup = hydrateAway.map((p, i) => normalizeHydratePlayer(p, i + 1, awayMeta)).filter(Boolean);

  let status = 'awaiting';
  if (homeLineup.length === 9 && awayLineup.length === 9) {
    status = 'confirmed';
  } else {
    // Projected fallback: replace whichever side is empty with that team's
    // most recent completed game's lineup. Each side is handled independently
    // because a split-squad scenario (or just late-posting home team) can
    // leave one side confirmed while the other isn't.
    const needs = [];
    if (homeLineup.length !== 9 && homeTeamId != null) needs.push({ side: 'home', teamId: homeTeamId });
    if (awayLineup.length !== 9 && awayTeamId != null) needs.push({ side: 'away', teamId: awayTeamId });
    let anyProjected = false;
    for (const n of needs) {
      const recentPk = await findRecentGameForTeam(n.teamId, String(g.gameDate || '').slice(0, 10) || null);
      if (!recentPk) continue;
      let recentBox;
      try { recentBox = await getBoxscore(recentPk); } catch (_) { continue; }
      const lineup = lineupFromBoxscore(recentBox, n.side);
      if (lineup.length === 9) {
        if (n.side === 'home') homeLineup = lineup; else awayLineup = lineup;
        anyProjected = true;
      }
    }
    if (homeLineup.length === 9 && awayLineup.length === 9 && anyProjected) status = 'projected';
  }

  return {
    game_id: String(g.gamePk),
    home_team: homeTeam.name || null,
    away_team: awayTeam.name || null,
    home_team_abbr: homeTeam.abbreviation || null,
    away_team_abbr: awayTeam.abbreviation || null,
    game_time: g.gameDate || null,
    home_lineup: homeLineup,
    away_lineup: awayLineup,
    home_sp: (g.teams.home.probablePitcher && g.teams.home.probablePitcher.fullName) || null,
    away_sp: (g.teams.away.probablePitcher && g.teams.away.probablePitcher.fullName) || null,
    status,
  };
}

async function buildLineupsForDate(date) {
  const sched = await mlbApi(
    '/api/v1/schedule?sportId=1&date=' + encodeURIComponent(date) +
    '&hydrate=probablePitcher,lineups,team'
  );
  const games = [];
  for (const d of (sched.dates || [])) {
    for (const g of (d.games || [])) {
      // Skip obvious non-regular-game rows (spring training, exhibition, all-star).
      // gameType 'R' = regular, 'P' = postseason, 'F'/'D'/'L'/'W' = wildcard/division/league/world series.
      // We accept all of those; skip only 'S' (spring) and 'E' (exhibition).
      if (g.gameType === 'S' || g.gameType === 'E') continue;
      try {
        games.push(await buildGameEntry(g));
      } catch (e) {
        if (DEBUG) console.warn('[lineups] skipped game', g.gamePk, e.message);
      }
    }
  }

  // Second pass: enrich any player whose batSide wasn't set (projected
  // lineups come from boxscore.person which is stripped down — the real
  // batSide only lives on /api/v1/people). One batched call covers every
  // batter across the slate.
  const idsNeeded = [];
  for (const gm of games) {
    for (const side of ['home_lineup', 'away_lineup']) {
      for (const p of gm[side]) {
        if (p.mlbam_id != null && (p.hand == null || p.position == null)) {
          idsNeeded.push(p.mlbam_id);
        }
      }
    }
  }
  if (idsNeeded.length) {
    await enrichPeople(idsNeeded);
    for (const gm of games) {
      for (const side of ['home_lineup', 'away_lineup']) {
        for (const p of gm[side]) {
          const meta = p.mlbam_id != null ? PERSON_CACHE.get(p.mlbam_id) : null;
          if (!meta) continue;
          if (p.hand == null) p.hand = meta.batSide;
          if (p.position == null) p.position = meta.primaryPosition;
        }
      }
    }
  }

  return {
    date,
    lineups_confirmed_at: new Date().toISOString(),
    games,
  };
}

app.get('/api/lineups', async (req, res) => {
  const date = (String(req.query.date || '').trim()) ||
               new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: 'date must be YYYY-MM-DD' });
  }
  const cached = LINEUP_CACHE.get(date);
  if (cached && Date.now() - cached.ts < LINEUP_CACHE_TTL_MS) {
    return res.json(cached.body);
  }
  try {
    const body = await buildLineupsForDate(date);
    cacheSet(LINEUP_CACHE, date, { ts: Date.now(), body });
    return res.json(body);
  } catch (e) {
    return res.status(500).json({ error: 'lineups fetch failed: ' + e.message });
  }
});

// ===== NBA correlations: daily xlsx upload + persistence =====
// Railway Volume is mounted at /data; our bucket is /data/nba/. The dir
// is created on first upload if missing. For local dev the path is
// overridable via NBA_DATA_DIR so tests/CI don't need /data access.
//
// Cold start (empty volume): /api/nba/correlations and /meta return a
// placeholder with status='empty' + a 200 code so the UI can render a
// "no data yet" card without pretending there's an error. We refuse to
// bundle a default xlsx — staleness ambiguity is worse than an empty state.
//
// Upload path runs the Python parser as a subprocess. It receives the
// xlsx bytes on stdin, validates the 18-column schema, rejects non-same-
// player rows, and writes both the parsed JSON and a meta sidecar. Same
// subprocess pattern as dk_api.py; reuse the python3 invocation style.

const multer = require('multer');
const fs = require('fs');
// The scans make way for a pressed Fetch PM (Max, 12-5: "When a fetch pm is pressed, can all the other scans pause for 5
// seconds then fetch"): Auto-scan's passes on the same keys and address had the books turn the Fetch PM away (Polymarket's
// 429, ProphetX's refused quote). nvHold(true) writes a time into NV_HOLD_FILE; every request a pass makes to a book
// waits while that time is ahead (hold.py: Kalshi's, Polymarket's and ProphetX's calls, Novig's quote gate). The
// Fetch PM starts NV_HOLD_MS later and its own scripts never wait there (only the passes are given the file's name).
// nvHold(false) takes the file away when it ends, and the passes go on from where they were. The time written is
// NV_HOLD_MAX_MS ahead, so a server that stops mid-fetch holds no pass for longer. The button's Fetch PM only: Compare's
// rescans, one slip after another, run as before.
const NV_HOLD_FILE = path.join(require('os').tmpdir(), `nv_scan_hold_${process.pid}`);
const NV_HOLD_MS = Math.max(0, Number(process.env.NV_HOLD_MS) || 5000);
const NV_HOLD_MAX_MS = 150 * 1000;
function nvHold(on) {
  try {
    if (on) fs.writeFileSync(NV_HOLD_FILE, String((Date.now() + NV_HOLD_MAX_MS) / 1000));
    else fs.rmSync(NV_HOLD_FILE, { force: true });
  } catch (e) { console.log('[hold] ' + e.message); }
}
nvHold(false);   // (one left by a server that stopped mid-fetch)
const NBA_DATA_DIR = process.env.NBA_DATA_DIR || '/data/nba';
const NBA_PARSE_PY = path.join(__dirname, 'scripts', 'nba_parse_correlations.py');
const NBA_CURRENT_FILE = 'correlations_current.json.gz';
const NBA_META_FILE = 'correlations_meta.json';
/* 10 MB cap is for the upload bytes on the wire. matches the spec + the
   Python-side MAX_BYTES guard. Raising this would require bumping the
   Python guard in lockstep. */
const NBA_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;

/* Multer memoryStorage: keeps the xlsx bytes in-process so we can pipe them
   to the Python parser on stdin. No temp file on disk, no race with
   concurrent uploads. We never accept more than one file per request and
   reject any request whose declared multipart field isn't named 'file'. */
const nbaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: NBA_UPLOAD_MAX_BYTES, files: 1, fields: 4 },
});

function nbaRunPython(args, stdinBuf) {
  return new Promise((resolve, reject) => {
    const proc = require('child_process').spawn(PYTHON, [NBA_PARSE_PY, ...args], {
      timeout: 60000,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, NBA_DATA_DIR },
    });
    let stdout = '', stderr = '';
    proc.stdout.on('data', d => { stdout += d; });
    proc.stderr.on('data', d => { stderr += d; });
    proc.on('error', err => reject(err));
    proc.stdin.on('error', () => {});   // a parser that died before reading its input: the close below says why
    proc.on('close', code => {
      if (code !== 0) {
        return reject(new Error(stderr || ('nba_parse_correlations.py exited ' + code)));
      }
      const line = stdout.trim().split('\n').pop() || '';
      try { resolve(JSON.parse(line)); }
      catch (e) { reject(new Error('parser emitted unparseable JSON: ' + line.slice(0, 300))); }
    });
    if (stdinBuf) proc.stdin.write(stdinBuf);
    proc.stdin.end();
  });
}

function nbaEmptyMeta() {
  return {
    status: 'empty',
    uploaded_at: null,
    season: null,
    source_filename: null,
    row_count: 0,
    distinct_players: 0,
  };
}

/* POST /api/nba/upload-correlations
   Body: multipart/form-data with field `file` (xlsx, <=10MB).
   On success: 200 { ok:true, uploaded_at, row_count, distinct_players, ... }
   On client error (bad file / schema / size): 400 { ok:false, error }
   On server error (python fails hard): 500 { error }. Existing data stays
   untouched because the parser only writes after validation passes. */
app.post('/api/nba/upload-correlations', (req, res, next) => {
  nbaUpload.single('file')(req, res, function (err) {
    if (err) {
      const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      return res.status(status).json({ ok: false, error: 'Upload rejected: ' + err.message });
    }
    next();
  });
}, async (req, res) => {
  try {
    if (!req.file || !req.file.buffer || !req.file.buffer.length) {
      return res.status(400).json({ ok: false, error: 'No file received (expected multipart field name "file")' });
    }
    const fname = req.file.originalname || 'uploaded.xlsx';
    if (!fname.toLowerCase().endsWith('.xlsx')) {
      return res.status(400).json({ ok: false, error: 'File must be .xlsx (got ' + fname + ')' });
    }
    const result = await nbaRunPython(
      ['--out-dir', NBA_DATA_DIR, '--source-filename', fname],
      req.file.buffer,
    );
    if (!result.ok) {
      return res.status(422).json(result);
    }
    return res.json(result);
  } catch (e) {
    return res.status(500).json({ error: 'nba upload failed: ' + e.message });
  }
});

/* GET /api/nba/correlations
   Serves the gzipped parsed dataset. Sets Content-Encoding:gzip so the
   browser inflates transparently. On cold-start (no file yet) responds
   200 with {status:'empty', entries:[], by_player:{}} — UI renders an
   "upload your xlsx" card rather than an error. */
app.get('/api/nba/correlations', (req, res) => {
  const p = path.join(NBA_DATA_DIR, NBA_CURRENT_FILE);
  fs.stat(p, (err, st) => {
    if (err || !st.isFile()) {
      return res.json({
        schema_version: 1,
        status: 'empty',
        season: null,
        uploaded_at: null,
        entries: [],
        by_player: {},
      });
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Cache-Control', 'private, max-age=60');
    fs.createReadStream(p).pipe(res);
  });
});

/* GET /api/nba/correlations/meta
   Serves the sidecar meta (small, uncompressed JSON). Cold start returns
   a placeholder with status='empty'. UI binds to this for the "Last
   updated" line above the upload card. */
app.get('/api/nba/correlations/meta', (req, res) => {
  const p = path.join(NBA_DATA_DIR, NBA_META_FILE);
  fs.readFile(p, 'utf8', (err, buf) => {
    if (err) return res.json(nbaEmptyMeta());
    try {
      const meta = JSON.parse(buf);
      meta.status = 'ok';
      return res.json(meta);
    } catch (_) {
      return res.json(nbaEmptyMeta());
    }
  });
});

/* POST /api/nba/correlations/rollback
   Restores the most recent file from correlations_history/. The UI wraps
   this in a confirmation prompt — no additional guard here. */
app.post('/api/nba/correlations/rollback', async (_req, res) => {
  try {
    const result = await nbaRunPython(['--action', 'rollback', '--out-dir', NBA_DATA_DIR]);
    if (!result.ok) return res.status(400).json(result);
    return res.json(result);
  } catch (e) {
    return res.status(500).json({ error: 'nba rollback failed: ' + e.message });
  }
});

// GET /api/nba/scoreboard?dates=YYYYMMDD — ESPN's NBA scoreboard, relayed for
// browsers that can't reach ESPN themselves (nba.html tries ESPN first).
const NBA_SB_CACHE = new Map();  // dates -> { ts, body }
app.get('/api/nba/scoreboard', async (req, res) => {
  const dates = String(req.query.dates || '');
  if (!/^\d{8}$/.test(dates)) return res.status(400).json({ error: 'dates=YYYYMMDD' });
  const hit = NBA_SB_CACHE.get(dates);
  if (hit && Date.now() - hit.ts < 60 * 1000) return res.json(hit.body);
  try {
    const r = await fetch(`https://site.web.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${dates}`);
    if (!r.ok) return res.status(502).json({ error: `ESPN answered ${r.status}` });
    const body = await r.json();
    if (NBA_SB_CACHE.size > 20) NBA_SB_CACHE.clear();
    NBA_SB_CACHE.set(dates, { ts: Date.now(), body });
    return res.json(body);
  } catch (e) {
    return res.status(502).json({ error: 'ESPN scoreboard failed: ' + e.message });
  }
});

// ---- NBA: first dunk (public/nba_dunk.html) --------------------------------
// GET /api/nba/injuries — ESPN's league injury list, slimmed to
// { players: { <ESPN athlete id>: { status, note } } }. Cached five minutes.
let NBA_INJ_CACHE = null;
app.get('/api/nba/injuries', async (_req, res) => {
  if (NBA_INJ_CACHE && Date.now() - NBA_INJ_CACHE.ts < 5 * 60 * 1000) return res.json(NBA_INJ_CACHE.body);
  try {
    const r = await fetch('https://site.web.api.espn.com/apis/site/v2/sports/basketball/nba/injuries');
    if (!r.ok) return res.status(502).json({ error: `ESPN answered ${r.status}` });
    const j = await r.json();
    const players = {};
    for (const t of j.injuries || []) {
      for (const i of t.injuries || []) {
        const a = i.athlete || {};
        const href = ((a.links || [])[0] || {}).href || '';
        const id = String(a.id || (href.match(/\/id\/(\d+)/) || [])[1] || '');
        if (!id) continue;
        const fs = ((i.details || {}).fantasyStatus || {}).abbreviation || '';
        players[id] = {
          name: a.displayName || '',
          status: (fs === 'OUT' || fs === 'OFS' || /^out/i.test(i.status || '')) && fs !== 'GTD' ? 'out' : 'gtd',
          note: i.shortComment || '',
        };
      }
    }
    const body = { players };
    NBA_INJ_CACHE = { ts: Date.now(), body };
    return res.json(body);
  } catch (e) {
    return res.status(502).json({ error: 'ESPN injuries failed: ' + e.message });
  }
});

// GET /api/nba/lineups — starting fives and injury statuses for today's and
// tomorrow's games, from Rotowire's lineups page (nbaLineups.js). Each game
// carries the date it is for. Cached three minutes; an old answer is served,
// marked stale, when Rotowire stops answering.
let NBA_LU_CACHE = null;
app.get('/api/nba/lineups', async (req, res) => {
  if (!req.query.fresh && NBA_LU_CACHE && Date.now() - NBA_LU_CACHE.ts < 3 * 60 * 1000) return res.json(NBA_LU_CACHE.body);
  try {
    const body = await require('./nbaLineups.js').fetchLineups();
    body.fetched = new Date().toISOString();
    NBA_LU_CACHE = { ts: Date.now(), body };
    return res.json(body);
  } catch (e) {
    if (NBA_LU_CACHE) return res.json(Object.assign({}, NBA_LU_CACHE.body, { stale: true }));
    return res.status(502).json({ error: 'Rotowire lineups failed: ' + e.message });
  }
});

// GET /api/dk/nba-first-dunk — DraftKings' markets with "dunk" in the name for
// tonight's NBA games, each selection with its price (dk_api.py
// nba_named_markets; one request a game). Cached two minutes.
let DK_DUNK_CACHE = null;
app.get('/api/dk/nba-first-dunk', async (req, res) => {
  try {
    if (!req.query.fresh && DK_DUNK_CACHE && Date.now() - DK_DUNK_CACHE.ts < 2 * 60 * 1000) {
      return res.json(Object.assign({}, DK_DUNK_CACHE.body, { cached: true }));
    }
    const result = await dkCall(['nba-named-markets', 'dunk']);
    if (!result.error) DK_DUNK_CACHE = { ts: Date.now(), body: result };
    return res.json(result);
  } catch (e) {
    return res.status(500).json({ error: 'DK first dunk failed: ' + e.message });
  }
});

// ---- NBA: Novig SGP scanner (public/nba_scan.html) -------------------------
// .claude/skills/nba-sgp-fv/scan.py quotes every same-player combo worth
// asking Novig about and streams one JSON event per line. Novig's quote limit
// is per IP (one a second), so one pass runs at a time, here on the server.
// The page polls this route for the board. A pass starts when the Fetch
// button is pressed, or from the auto-scan cycle below while it is switched on.
const NV_SCAN_PY = path.join(__dirname, '.claude', 'skills', 'nba-sgp-fv', 'scan.py');

// Novig's live feed (novig_live.py; Max, 12-4: "Let's use websocket"). With a read key set, one process holds
// Novig's websocket for the whole server and keeps every watched market's best bids in a file beside the boards;
// novig.catalog() answers from it, so a pass's legs are Novig's as of a second ago and no catalog request is made
// for them. It does not make slip quotes faster (Novig's keyless parlay quote, 10 then 1 a second, per IP).
//   NOVIG_READ_KEY_ID, NOVIG_READ_KEY (a `trading::read` key: scripts/novig_read_key.py makes one)
//   NOVIG_LIVE=0 turns it off; NOVIG_STREAM_LEAGUES (NBA,NHL,NFL) says what it watches, in that order.
// The private half is kept here and given to that process alone: the other scripts never see it.
const NV_LIVE_PY = path.join(__dirname, '.claude', 'skills', 'nba-sgp-fv', 'novig_live.py');
const NV_LIVE_KEY = { id: (process.env.NOVIG_READ_KEY_ID || '').trim(), pem: process.env.NOVIG_READ_KEY || '', file: process.env.NOVIG_READ_KEY_FILE || '' };
delete process.env.NOVIG_READ_KEY; delete process.env.NOVIG_READ_KEY_FILE;
const NV_LIVE_DIR = (() => {
  const d = process.env.NOVIG_LIVE_DIR || NBA_DATA_DIR;
  try { if (fs.statSync(d).isDirectory()) return d; } catch (_) {}
  return require('os').tmpdir();
})();
process.env.NOVIG_LIVE_DIR = NV_LIVE_DIR;   // (every script reads the feed's files from here)
const NV_LIVE = { proc: null, wait: 5000, timer: null };
const nvLiveOn = () => !!(NV_LIVE_KEY.id && (NV_LIVE_KEY.pem.trim() || NV_LIVE_KEY.file) && process.env.NOVIG_LIVE !== '0');
function nvLiveStart() {
  NV_LIVE.timer = null;
  if (!nvLiveOn() || NV_LIVE.proc) return;
  const env = Object.assign({}, process.env, { NOVIG_READ_KEY_ID: NV_LIVE_KEY.id, NOVIG_READ_KEY: NV_LIVE_KEY.pem, NOVIG_READ_KEY_FILE: NV_LIVE_KEY.file, PYTHONUNBUFFERED: '1' });
  const t0 = Date.now();
  let p;
  try { p = require('child_process').spawn(PYTHON, [NV_LIVE_PY, '--stream'], { stdio: ['ignore', 'ignore', 'pipe'], env }); }
  catch (e) { console.log('[novig-live] could not start: ' + e.message); NV_LIVE.timer = setTimeout(nvLiveStart, 60000); return; }
  NV_LIVE.proc = p;
  p.stderr.on('data', d => { for (const l of String(d).split('\n')) if (l.trim()) console.log('[novig-live] ' + l.trim().slice(0, 300)); });
  p.on('error', e => console.log('[novig-live] ' + e.message));
  p.on('exit', code => {
    NV_LIVE.proc = null;
    NV_LIVE.wait = Date.now() - t0 > 120000 ? 5000 : Math.min(300000, NV_LIVE.wait * 2);
    console.log(`[novig-live] stopped (${code}); again in ${Math.round(NV_LIVE.wait / 1000)} s`);
    if (!NV_LIVE.timer) NV_LIVE.timer = setTimeout(nvLiveStart, NV_LIVE.wait);
  });
}
process.on('exit', () => { if (NV_LIVE.proc) try { NV_LIVE.proc.kill('SIGTERM'); } catch (_) {} });
// The feed as the Scanner page shows it (its small status file; the bids stay with the scripts).
function nvLiveStatus() {
  if (!nvLiveOn()) return { on: false };
  let j = null;
  try { j = JSON.parse(fs.readFileSync(path.join(NV_LIVE_DIR, 'novig_live_status.json'), 'utf8')); } catch (_) {}
  if (!j) return { on: true, state: NV_LIVE.proc ? 'starting' : 'down' };
  const age = Date.now() - (j.at || 0);
  return { on: true, state: age > 15000 ? 'stale' : j.state, why: j.why || null, watched: j.watched || 0, live: j.live || 0,
           cover: Object.keys(j.cover || {}), up: j.up || null, age };
}
setTimeout(nvLiveStart, 3000);
// Kalshi's and Polymarket's live feeds (kalshi_live.py, poly_live.py; docs/live_books_plan.md). Max, 12-5: "I think we
// could just do Kalshi and Novig. Those are the 2 largest PMs", then "I guess add poly websocket". One process a book
// keeps its order books in files beside Novig's (NOVIG_LIVE_DIR); scan.two_books weighs them beside Novig's book on
// every board. Started as novig_live.py is: 3 s after boot, again with backoff when it stops, killed on exit.
//   Kalshi: KALSHI_KEY_ID and KALSHI_PRIVATE_KEY set; KALSHI_LIVE=0 turns it off.
//   Polymarket: POLYMARKET_KEY_ID and POLYMARKET_SECRET_KEY set; POLY_LIVE=0 turns it off.
// With the keys unset nothing starts, and every board reads each book as it did before (REST).
const BOOK_LIVE = {
  kalshi: { py: 'kalshi_live.py', tag: 'kalshi-live', proc: null, wait: 5000, timer: null,
    on: () => !!((process.env.KALSHI_KEY_ID || '').trim() && (process.env.KALSHI_PRIVATE_KEY || '').trim() && process.env.KALSHI_LIVE !== '0') },
  polymarket: { py: 'poly_live.py', tag: 'poly-live', proc: null, wait: 5000, timer: null,
    on: () => !!((process.env.POLYMARKET_KEY_ID || '').trim() && (process.env.POLYMARKET_SECRET_KEY || '').trim() && process.env.POLY_LIVE !== '0') },
};
function bookLiveStart(book) {
  const F = BOOK_LIVE[book];
  F.timer = null;
  if (!F.on() || F.proc) return;
  const t0 = Date.now();
  let p;
  // Polymarket's feed reads its games every two minutes on the address Fetch PM asks from: it waits while one runs
  // (NV_HOLD_FILE, hold.py), as the passes do. Its listing runs in a thread of its own, so the websocket doesn't wait.
  const extra = book === 'polymarket' ? { NV_HOLD_FILE } : {};
  try { p = require('child_process').spawn(PYTHON, [path.join(__dirname, '.claude', 'skills', 'nba-sgp-fv', F.py), '--stream'], { stdio: ['ignore', 'ignore', 'pipe'], env: Object.assign({}, process.env, { PYTHONUNBUFFERED: '1' }, extra) }); }
  catch (e) { console.log(`[${F.tag}] could not start: ${e.message}`); F.timer = setTimeout(() => bookLiveStart(book), 60000); return; }
  F.proc = p;
  p.stderr.on('data', d => { for (const l of String(d).split('\n')) if (l.trim()) console.log(`[${F.tag}] ` + l.trim().slice(0, 300)); });
  p.on('error', e => console.log(`[${F.tag}] ` + e.message));
  p.on('exit', code => {
    F.proc = null;
    F.wait = Date.now() - t0 > 120000 ? 5000 : Math.min(300000, F.wait * 2);
    console.log(`[${F.tag}] stopped (${code}); again in ${Math.round(F.wait / 1000)} s`);
    if (!F.timer) F.timer = setTimeout(() => bookLiveStart(book), F.wait);
  });
}
process.on('exit', () => { for (const F of Object.values(BOOK_LIVE)) if (F.proc) try { F.proc.kill('SIGTERM'); } catch (_) {} });
// A book's feed as the Scanner page shows it, beside Novig's (its status file: <book>_live_status.json).
function bookLiveStatus(book) {
  const F = BOOK_LIVE[book];
  if (!F.on()) return { on: false };
  let j = null;
  try { j = JSON.parse(fs.readFileSync(path.join(NV_LIVE_DIR, `${book}_live_status.json`), 'utf8')); } catch (_) {}
  if (!j) return { on: true, state: F.proc ? 'starting' : 'down' };
  const at = Number(j.at) > 1e11 ? Number(j.at) : Number(j.at) * 1000 || 0;   // (seconds, as the feeds write it)
  const age = Date.now() - at;
  return { on: true, state: age > 15000 ? 'stale' : j.state, why: j.why || null, n: Number(j.n) || 0, age };
}
setTimeout(() => { for (const b of Object.keys(BOOK_LIVE)) bookLiveStart(b); }, 3000);
// Every quote is a live auction sent to all of Novig's parlay pricers, so
// nothing here scans on its own unless auto-scan is on: a pass runs when the
// page's Fetch button asks for one (?now=1), at most once a minute for the
// same board.
const NV_SCAN_NOW_MS = 60 * 1000;
const NV_SCAN_MAX_MS = 90 * 60 * 1000;   // a pass stuck this long is killed (the NFL tab on a full board, Unders included, runs about 50 minutes)
// One board per league and book width ("nba:0", "nfl:1", ...). The last pass
// of each is kept, in memory and on disk, until the next Fetch replaces it:
// leaving the page, switching league or a redeploy doesn't lose it (the disk
// copy survives a redeploy only where NBA_DATA_DIR / /data is a volume).
const NV_BOARDS = new Map();
// A pass asks first the rows its board's last pass left at this EV or better
// (a little under fair: those are the ones that cross it), best first.
const NV_LEAD_EV = -0.02, NV_LEAD_MAX = 400;
let NV_RUN = null;   // { proc, key, stop, auto } while a pass is running
let NV_KRUN = null;  // the same for a Kalshi board: its own slot, so it runs beside a Novig pass
// And one for the Polymarket boards (Max, 12-1: why can't Polymarket and Kalshi go at the same time): a Polymarket
// pass asks nothing of Kalshi since the same day, so the two run side by side. kRun / kSet: a board's slot of the two.
let NV_PRUN = null;
// And one for ProphetX NBA (Max, 12-2: why can't I run Novig and ProphetX at the same time): it was on Novig's slot, which
// Auto-scan keeps busy, so its Fetch always read "Stop CBB and fetch". Its pass reads Novig's lines once at the start, then
// asks ProphetX for each slip and Novig for one keyless quote beside it, as a Kalshi or Polymarket pass does, so it runs
// beside a Novig pass, Auto-scan's included, and neither stops the other.
let NV_XRUN = null;
// The ProphetX boards: NBA, and NFL (Max, 12-3: add NFL to ProphetX). One slot for the two, as Kalshi's boards share one.
// And NHL (Max, 12-4: "Add nhl to prophetx too"): the Kalshi NHL board's linemate slips on ProphetX's NHL markets.
// And CFB (Max, 12-4: "Add cfb everywhere and to compare tab"): the Novig CFB board's slips on ProphetX's college lines.
const nvPx = league => league === 'pxnba' || league === 'pxnfl' || league === 'pxnhl' || league === 'pxcfb' || league === 'pxcbb';
const nvOwnSlot = league => String(league).startsWith('kalshi') || nvPx(league);   // a board off Novig's slot: kRun / kSet hold its pass
// What Kalshi's rate limit cost the last Kalshi pass (scan_kalshi.py's "limits" events), for the page's status line.
let NV_KLIMIT = null;
const kRun = league => (nvPx(league) ? NV_XRUN : String(league).startsWith('kalshipoly') ? NV_PRUN : NV_KRUN);
const kSet = (league, run) => { if (nvPx(league)) NV_XRUN = run; else if (String(league).startsWith('kalshipoly')) NV_PRUN = run; else NV_KRUN = run; };
// The Kalshi NBA tab's Fetch (Max, 11-26: hard to tell which board to run): the four NBA boards
// priced one after another in the order listed, on the one Kalshi slot. NV_KQUEUE holds the ones still to
// come, as { league, wide }. A pass that fails or times out moves on to the next; Stop ends the lot.
// The Kalshi NFL tab is the same over its three boards (Max, 11-26: let's combine NFL too).
// 'kalshinbagame' / 'kalshipolynbagame': a game's own lines with each other (Max, 12-4: "Do these plays find their way to the
// main page? I think we might need to add new scans to all the books"): scan_kalshi.py --league nbagame, on each book's markets.
// The NBA tabs were groups of boards here until 12-4 (Kalshi: Pts + 3s, Pairs, 3-Leg, Game lines; Polymarket: Pts + 3s,
// Pairs, Game lines). Since then each book's NBA scan is one board, 'kalshinbaall' and 'kalshipolynbaall', every build
// in one list (nba_builds.py; Max, 12-4: "They should be builds. We don't really need to treat them that different"):
// --league nbaall on scan_kalshi.py and scan_polymarket.py asks every build's slips, best expected value first, up to
// the scan's allowance. Its rows carry their build ("build"), not a board. The old board keys stay readable for the
// rows and bets saved under them.
const NV_ONE_NBA = ['kalshinbaall', 'kalshipolynbaall'];
// 'kalshinflq1' / 'kalshipolynflq1': NFL quarters and halves (Max, 12-7: "can you model this build", "add this build to
// scans", "build these into the scanner", "here are all the props on poly"): pairs of a game's quarter and half winner,
// spread and totals, a team's half and game points, touchdowns and yards, and the team to score first (Polymarket has
// all of them; Kalshi's combos only the first quarter's and half's and the first TD team). scan_kalshi.py --league nflq1, on each book's markets, at
// nflverse's r (public/data/nfl_q1_td.json). Priced with the NFL tab's other boards, on Fetch and in Auto-scan.
const NV_KGROUPS = { kalshinflall: ['kalshinfl', 'kalshinflline', 'kalshinfltri', 'kalshinflq1'],
                     // The Polymarket boards (Max, 12-1: make it a board like the Kalshi tabs), priced by scan_polymarket.py.
                     // Named kalshi... so they sit behind the Kalshi passcode and on the Kalshi slot (one priced board at a
                     // time on the owner's keys); nvPoly tells them apart.
                     // And its NFL tab (Max, 12-1: add NFL and CBB to Polymarket): the Kalshi NFL tab's three boards.
                     // Polymarket CBB ('kalshipolycbb') and CFB ('kalshipolycfb', 12-4) are one board each, with no group.
                     kalshipolynflall: ['kalshipolynfl', 'kalshipolynflline', 'kalshipolynfltri', 'kalshipolynflq1'] };
let NV_KQUEUE = [];
function nvKNext() { while (!NV_KRUN && NV_KQUEUE.length) { const q = NV_KQUEUE.shift(); startNovigScan(q.league, q.wide, [], false, 0, 0, false, q.who); } }
let NV_LAST_END = 0; // when the last pass ended, however it ended
const NV_SCAN_FILE = (() => {
  const fsx = require('fs'), os = require('os');
  for (const dir of [process.env.NBA_DATA_DIR, '/data/nba', os.tmpdir()]) {
    if (!dir) continue;
    try { fsx.mkdirSync(dir, { recursive: true }); fsx.accessSync(dir, fsx.constants.W_OK); return path.join(dir, 'novig_scan_boards.json'); } catch (_) { /* next */ }
  }
  return null;
})();
// A state file is written beside itself and renamed into place: a redeploy in the middle of a write leaves the
// last good copy, not half a file (the Bet button's off switch is one of these files).
const nvWriteWhole = (file, text) => { const fsx = require('fs'), tmp = file + '.' + process.pid + '.' + Date.now() + '.tmp'; fsx.writeFile(tmp, text, e => { if (e) fsx.unlink(tmp, () => {}); else fsx.rename(tmp, file, () => {}); }); };
if (NV_SCAN_FILE) require('fs').readdir(path.dirname(NV_SCAN_FILE), (e, names) => {   // what a redeploy in the middle of a write left behind
  for (const n of names || []) if (/\.tmp$/.test(n)) require('fs').unlink(path.join(path.dirname(NV_SCAN_FILE), n), () => {});
});
// Said at start, so the log shows whether the boards, the Kalshi bet log, the Bet button's off switch, the
// combos already made and the alerts already sent outlive a redeploy: they do only on a volume (/data).
const NV_STATE_KEPT = (() => {   // is the state directory on a disk of its own (a mounted volume), not the container's?
  try { const fsx = require('fs'); return !!NV_SCAN_FILE && fsx.statSync(path.dirname(NV_SCAN_FILE)).dev !== fsx.statSync('/').dev; } catch (_) { return false; }
})();
console.log('State kept in: ' + (NV_SCAN_FILE ? path.dirname(NV_SCAN_FILE) : 'nowhere (no writable directory)') +
  (NV_STATE_KEPT ? ' (a volume: it outlives a redeploy)' : ' — NOT a volume: it is lost on every redeploy (mount one at /data)'));
function nvBoard(key) {
  if (!NV_BOARDS.has(key)) {
    NV_BOARDS.set(key, { started: 0, finished: 0, total: 0, done: 0, players: 0, data: null, seconds: 0,
                         error: null, rows: new Map(), seen: new Set() });
  }
  return NV_BOARDS.get(key);
}
// Rows a pass took off a board (the board emptied at its start, a slip with no price this time, one not priced
// again), kept 30 minutes by board and key: a member of the Kalshi group still reading the list from before another
// member's Fetch (the page keeps it until they tap Show) can still bet on a row or refresh it. Memory only.
const NV_GONE = new Map(), NV_GONE_MS = 30 * 60 * 1000;
function nvGone(bkey, row) {
  if (!row || row.key == null) return;
  const now = Date.now();
  NV_GONE.set(bkey + '|' + row.key, { row, at: now });
  if (NV_GONE.size > 20000) for (const [k, v] of NV_GONE) if (now - v.at > NV_GONE_MS || NV_GONE.size > 15000) NV_GONE.delete(k);
}
const nvGoneAll = (bkey, B) => { for (const r of B.rows.values()) nvGone(bkey, r); };
// A Kalshi group's boards are shared and only grow (Max, 12-4: "it just keeps every combo and shows all of them,
// filtered by the min EV. People only update plays, they can't delete. If someone is updating the board, that can
// only be a good thing"): a pass adds rows and prices them again, and leaves the rows it didn't reach. A slip it
// asked and got no price for comes off (Max: "if they got no price on their last ask, just remove from board"), and
// so do games that have started. With no member, a pass empties and prunes its board as before.
// A pass that runs to its end also takes off the rows in its reach that it didn't price (Max, 12-4: "why are we still
// showing old ones? ... they should go away after one scan if no odds"): a slip the scanner no longer builds (its line
// moved, its alt is gone) is never asked, so it got no miss and sat on the board at hours-old prices until tip-off.
// A pass stopped part-way, or with a key's share failed, still keeps what it didn't reach.
const nvShared = () => KA.count() > 0;
const nvDropStarted = (bkey, B) => { const now = Date.now(); for (const [k, r] of [...B.rows]) if (r.starts && r.starts <= now) { nvGone(bkey, r); B.rows.delete(k); } };
// A pass's start: empty the board, or (shared) only drop the games that have started.
const nvPassClear = (bkey, B) => { if (nvShared()) return nvDropStarted(bkey, B); nvGoneAll(bkey, B); B.rows.clear(); };
// A slip the pass asked and got no price for: off the board (kept a while in NV_GONE for a Bet or ↻ already open).
const nvMiss = (bkey, B, key) => { const r = B.rows.get(key); if (r) { nvGone(bkey, r); B.rows.delete(key); } };
// A board's row by its key, or the copy kept of it since it went (null).
function nvRowOf(league, wide, key) {
  const k = `${league}:${wide ? 1 : 0}`, B = NV_BOARDS.get(k), r = B && B.rows.get(String(key));
  if (r) return r;
  const g = NV_GONE.get(k + '|' + String(key));
  return g && Date.now() - g.at < NV_GONE_MS ? g.row : null;
}
// The boards file is every board of every sport in one JSON. Turning it into text holds the server: nothing else is
// answered meanwhile. It was done at every call (each pass's start and end, each Bet, ↻ and Fetch PM price, once a
// book a row in a Fetch PM), so when a few Kalshi parts ended together the pages waited 4–6 s (Max, 12-6: "I feel like
// board is slow today. Esp nba"; Railway's log at 18:42 UTC: a dozen requests answered together after 4–6 s). Now a
// call asks for a save, and one is made at most every NV_SAVE_MS (2 s). The boards in memory are as before; only the
// copy on disk can be up to 2 s behind, and a redeploy's SIGTERM saves first (nvSaveBoardsNow).
const NV_SAVE_MS = 2000;
let NV_SAVE_T = null;
function nvSaveBoardsNow(sync) {
  if (NV_SAVE_T) { clearTimeout(NV_SAVE_T); NV_SAVE_T = null; }
  if (!NV_SCAN_FILE) return;
  const t0 = Date.now(), out = {};
  for (const [k, b] of NV_BOARDS) out[k] = Object.assign({}, b, { rows: [...b.rows.values()], seen: undefined });
  const text = JSON.stringify(out);
  const ms = Date.now() - t0;
  if (ms > 250) console.log(`[boards] saved: ${(text.length / 1e6).toFixed(1)} MB in ${ms} ms`);
  if (sync) { try { const fsx = require('fs'); fsx.writeFileSync(NV_SCAN_FILE + '.tmp', text); fsx.renameSync(NV_SCAN_FILE + '.tmp', NV_SCAN_FILE); } catch (_) {} }
  else nvWriteWhole(NV_SCAN_FILE, text);
}
function nvSaveBoards() {
  if (!NV_SCAN_FILE || NV_SAVE_T) return;
  NV_SAVE_T = setTimeout(() => { NV_SAVE_T = null; nvSaveBoardsNow(false); }, NV_SAVE_MS);
}
// Railway stops the old server with SIGTERM on a redeploy: a save still waiting is made first.
for (const sig of ['SIGTERM', 'SIGINT']) process.once(sig, () => { if (NV_SAVE_T) nvSaveBoardsNow(true); process.exit(0); });
// The server held up for over a second is said in the log, with how long, so a slow spell shows when it happened.
(() => { let last = Date.now(); setInterval(() => { const now = Date.now(), lag = now - last - 500; last = now; if (lag > 1000) console.log(`[lag] the server was held ${lag} ms`); }, 500).unref(); })();
try {
  const saved = JSON.parse(require('fs').readFileSync(NV_SCAN_FILE, 'utf8'));
  for (const [k, b] of Object.entries(saved)) {
    NV_BOARDS.set(k, Object.assign(b, { rows: new Map((b.rows || []).map(r => [r.key, r])), seen: new Set() }));
  }
} catch (_) { /* no saved boards yet */ }
// A Novig NHL teammates row saved before 12-4's change (scan.py nhl_mate_candidates) has the first skater's leg
// unnamed ("1+ G · Holloway 1+ AST"), which the pages show as "Holloway 1+ AST · 1+ G" (Max, 12-4: "Same here").
// It gets his last name now, as a new pass would give it, so it need not wait for one.
// The Kalshi and ProphetX NHL rows' legs had no name either ("1+ goal", Max, 12-4: Compare's chips "1+ G", "1+ AST" under
// the Novig row's "Snuggerud 1+ G"); their labels did. Each unnamed leg gets its skater's last name; a label is
// rewritten only on the Novig board (kind 'mate'): Kalshi's and ProphetX's already name both.
function nvNameNhlMate(r) {
  const who = String((r && r.player) || '').split(' + ');
  if (!r || !['mate', 'mates'].includes(r.kind) || who.length !== 2 || !Array.isArray(r.legs) || r.legs.length !== 2) return false;
  let did = false;
  r.legs.forEach((L, i) => {
    const last = who[i].trim().split(/\s+/).pop();
    if (!L || typeof L.text !== 'string' || !/^[U\d]/.test(L.text) || !last) return;
    L.text = `${last} ${L.text}`; did = true;
  });
  if (did && r.kind === 'mate') r.label = r.legs.map(x => x.text).join(' · ');
  return did;
}
for (const [k, b] of NV_BOARDS) if (['nhl', 'kalshinhl', 'pxnhl'].includes(k.split(':')[0])) for (const r of b.rows.values()) nvNameNhlMate(r);

const NV_PY_LEAGUE = league => ({ kalshinbaall: 'nba', kalshipolynbaall: 'nba', kalshinbagame: 'nba', kalshipolynbagame: 'nba', ladder: 'nba', nbateam: 'nba', nbastk: 'nba', kalshinbastk: 'nba', kalshipolynbastk: 'nba', dknba: 'nba', pxnba: 'nba', pxnfl: 'nfl', pxnhl: 'nhl', pxcfb: 'cfb', pxcbb: 'cbb', kalshinba: 'nba', kalshinba3: 'nba', kalshipolynba3: 'nba', kalshipolynba: 'nba', kalshipolynbatri: 'nba', kalshipolynfl: 'nfl', kalshipolynflline: 'nfl', kalshipolynfltri: 'nfl', kalshipolynflq1: 'nfl', kalshinflq1: 'nfl', kalshipolycbb: 'cbb', kalshipolycfb: 'cfb', kalshinbatri: 'nba', kalshinbaline: 'nba', kalshinfl: 'nfl', kalshinflline: 'nfl', kalshinfltri: 'nfl', kalshicbb: 'cbb', kalshicfb: 'cfb', kalshisoccer: 'soccer', kalshinhl: 'nhl', nflladder: 'nfl', nhllines: 'nhl' }[league] || league);
// The DK NBA board: the NBA slips priced on DraftKings (scan_dk.py). Its own script; same events.
const NV_DK_PY = path.join(__dirname, '.claude', 'skills', 'nba-sgp-fv', 'scan_dk.py');
// Every board but 'nba' (the default). 'nbateam' is the NBA Team board:
// scan.py --league nba --kind team. 'nbastk' is the NBA Steals + Blocks board (Max, 12-1): scan.py --league nba
// --kind stocks, a player's steals, blocks or steals + blocks with another of his stats. Fetch only: it is not
// in Auto-scan's cycle or the All tab. 'kalshinbastk' and 'kalshipolynbastk' are the same slips on Kalshi and Polymarket.
// The Kalshi boards: slips asked as Kalshi combos (scan_kalshi.py; 'kalshinba3' is Points + Threes
// alone, 'kalshinba' the other pairs and teammates: split 11-18; 'kalshinbatri' three legs on the
// high scorers, 11-21; 'kalshinfltri' the NFL three-leg slips, 11-23), signed with
// KALSHI_KEY_ID / KALSHI_PRIVATE_KEY. Fetch only, like the DK board.
// The ProphetX NBA board (Max, 12-2): the NBA slips priced as ProphetX parlays (scan_prophetx.py). Lines with
// PROPHETX_ACCESS_KEY / PROPHETX_SECRET_KEY, the price from its website's public quote. Fetch only, like the DK board.
// ProphetX NFL (Max, 12-3): the Kalshi NFL boards' slips (props and stacks, a prop + a game line, three legs) read off
// ProphetX's public NFL markets, priced the same way (scan_prophetx.py --league nfl). Needs no key.
const NV_PX_PY = path.join(__dirname, '.claude', 'skills', 'nba-sgp-fv', 'scan_prophetx.py');
const NV_KALSHI_PY = path.join(__dirname, '.claude', 'skills', 'nba-sgp-fv', 'scan_kalshi.py');
// The Polymarket boards: the Kalshi NBA, NFL and CBB slips asked as Polymarket US combos (scan_polymarket.py), signed with
// POLYMARKET_KEY_ID / POLYMARKET_SECRET_KEY. A pass buys nothing; the Bet button on a Polymarket row does (POST /api/nba/poly-bet, scan_polymarket.py --bet).
const PM_PY = path.join(__dirname, '.claude', 'skills', 'nba-sgp-fv', 'scan_polymarket.py');
const nvPoly = league => String(league).startsWith('kalshipoly');
const NV_OWN_SCRIPT = { kalshinbaall: NV_KALSHI_PY, kalshipolynbaall: PM_PY, kalshinbagame: NV_KALSHI_PY, kalshipolynbagame: PM_PY, kalshipolynbastk: PM_PY, kalshinbastk: NV_KALSHI_PY, kalshipolynba3: PM_PY, kalshipolynba: PM_PY, kalshipolynbatri: PM_PY, kalshipolynfl: PM_PY, kalshipolynflline: PM_PY, kalshipolynfltri: PM_PY, kalshipolynflq1: PM_PY, kalshinflq1: NV_KALSHI_PY, kalshipolycbb: PM_PY, kalshipolycfb: PM_PY, dknba: NV_DK_PY, pxnba: NV_PX_PY, pxnfl: NV_PX_PY, pxnhl: NV_PX_PY, pxcfb: NV_PX_PY, pxcbb: NV_PX_PY, kalshinba: NV_KALSHI_PY, kalshinba3: NV_KALSHI_PY, kalshinbatri: NV_KALSHI_PY, kalshinbaline: NV_KALSHI_PY, kalshinfl: NV_KALSHI_PY, kalshinflline: NV_KALSHI_PY, kalshinfltri: NV_KALSHI_PY, kalshicbb: NV_KALSHI_PY, kalshicfb: NV_KALSHI_PY, kalshisoccer: NV_KALSHI_PY, kalshinhl: NV_KALSHI_PY };
const nvKalshi = league => String(league).startsWith('kalshi');
// The Ladder boards (Max, 11-27: their own tab, off the Novig one; and look up Novig and Kalshi,
// to see a slip taken on Novig isn't better on Kalshi). A pass on one asks Novig as before, then
// Kalshi for the same slip where it lists every leg on the same line (scan.py --kalshi). The
// Kalshi asks are signed with the owner's key, so the Ladder boards answer only to a request that
// carries the Kalshi passcode as well as the scanner's (423 without it, as the Kalshi boards).
const NV_LADDERS = ['ladder', 'nflladder'];
// Boards that are not Kalshi's but sit behind the Kalshi passcode: the Ladder boards, and ProphetX NBA (Max, 12-2) and NFL.
const nvKGated = league => NV_LADDERS.includes(league) || nvPx(league);
const NV_LEAGUES = ['nfl', 'nhl', 'nhllines', 'soccer', 'cfb', 'cbb', 'ladder', 'nflladder', 'nbateam', 'nbastk', 'kalshinbastk', 'kalshipolynbastk', 'dknba', 'pxnba', 'pxnfl', 'pxnhl', 'pxcfb', 'pxcbb', 'kalshinbaall', 'kalshipolynbaall', 'kalshinba3', 'kalshinba', 'kalshinbatri', 'kalshinbagame', 'kalshinbaline', 'kalshinfl', 'kalshinflline', 'kalshinfltri', 'kalshinflq1', 'kalshicbb', 'kalshicfb', 'kalshisoccer', 'kalshinhl', 'kalshipolynba3', 'kalshipolynba', 'kalshipolynbatri', 'kalshipolynbagame', 'kalshipolynfl', 'kalshipolynflline', 'kalshipolynfltri', 'kalshipolynflq1', 'kalshipolycbb', 'kalshipolycfb'];
// The four books (Max, 12-2: "add all 4 books under all scans. Basically every scan needs to be saved - and show
// on the other tabs. So that I know I'm taking the highest book"). Every price a pass, a refresh or a "Fetch all
// 4 books" gets is kept here by the slip it is for, whichever board asked, and goes out on every board's row of
// the same slip as row.books: { novig, kalshi, polymarket, prophetx }, each { x, at } (what $1 pays there after
// its fee, and when it was asked) or { why, at }. A slip is the same on two boards when its legs are (nvSigs):
//   n:<Novig outcome ids>  every leg has Novig's id for it (a Novig row's own; "nv" on the other books' legs)
//   p:<player>:<legs>      one NBA player's own props, by stat, line and side
// A row can have both, and a price kept under either is its price. Kept until the game starts, on disk beside
// the boards, so a Kalshi board emptied by its next Fetch still has its last prices on the other tabs.
const NV_BOOKS4 = ['novig', 'kalshi', 'polymarket', 'prophetx'];
const nvBook4 = league => (nvPoly(league) ? 'polymarket' : nvKalshi(league) ? 'kalshi' : nvPx(league) ? 'prophetx' : league === 'dknba' ? null : 'novig');
const NV_UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
// A board row's slip as any board words it: the player, and each leg's stat, line and side. '' where a leg has no
// stat and line to say it by. The same slip on two books' boards has the same one.
const nvLegSig = L => { const st = NV_STAT1[L.stat] || L.stat, ln = Number(L.line); return st + '|' + (Number.isFinite(ln) ? ln : '') + '|' + (L.side === 'under' || L.yes === false ? 'under' : 'over'); };
const nvSlipSig = row => (row && row.player && Array.isArray(row.legs) && row.legs.length && row.legs.every(L => L && L.stat && (Number.isFinite(Number(L.line)) || L.stat === 'dd'))
  ? nvNorm(String(row.player)) + ':' + row.legs.map(nvLegSig).sort().join(',') : '');
const NV_XPROPS = new Set(['pts', 'reb', 'ast', 'tpm', 'pra', 'pr', 'pa', 'ra', 'stl', 'blk', 'stk']);
const NV_XSAME_MS = 12 * 3600 * 1000;   // two books' start times for one game are within this (Kalshi's is worked out)
// novig.norm in novig.py: "P.J. Washington" and "PJ Washington Jr." are one key. NV_ALIAS is novig.py's ALIAS
// (Novig's full name -> the short one the other books and the data use: "Kevin Concepcion" is "KC Concepcion").
const NV_ALIAS = { alexandresarr: 'alexsarr', kevinconcepcion: 'kcconcepcion', kennethgainwell: 'kennygainwell', irvincharles: 'irvcharles' };
const nvNorm = name => { const k = String(name || '').normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase().replace(/['.]/g, '').replace(/[^a-z0-9 ]/g, ' ')
  .split(/\s+/).filter(w => w && !['jr', 'sr', 'ii', 'iii', 'iv', 'v'].includes(w)).join(''); return NV_ALIAS[k] || k; };
const nvLegSide = L => L.side || (L.yes === false || L.sell ? 'under' : 'over');
const NV_SIGS = new WeakMap();   // row -> its signatures (a row is replaced, not changed, when its legs change)
function nvSigs(league, row) {
  const book = nvBook4(league), legs = (row && row.legs) || [];
  if (!book || !legs.length) return [];
  const had = NV_SIGS.get(row);
  if (had && had.league === league) return had.out;   // (by board too: a row asked about under another board's name gets that board's)
  const out = [], ids = legs.map(L => (book === 'novig' ? L.id : L.nv));
  if (ids.every(i => NV_UUID.test(i || ''))) out.push('n:' + ids.slice().sort().join(','));
  const who = String(row.player || '');
  if (NV_PY_LEAGUE(league) === 'nba' && who && !who.includes(' + ') && !['mates', 'mate', 'game'].includes(row.kind) &&
      legs.every(L => NV_XPROPS.has(L.stat) && Number.isFinite(L.line))) {
    out.push('p:' + nvNorm(who) + ':' + legs.map(L => `${L.stat}|${L.line}|${nvLegSide(L)}`).sort().join(','));
  }
  // A slip across one game's own lines, by the game, its day and each leg's line key (L.lk, game_lines.py: "tt|DAL|108.5",
  // "cover|SAS|8.5~n"): the same bet on every book's board is one line on Compare, whatever each book calls it (Max, 12-4:
  // "we need a key to match all books wording")
  if (legs.length && legs.every(L => L && typeof L.lk === 'string' && L.lk) && Number(row.starts) > 0) {
    const day = new Date(Number(row.starts) - 5 * 3600e3).toISOString().slice(0, 10);
    // the teams by the key's codes, whatever the board calls the game ("SAS @ DAL", Novig's "Spurs @ Mavericks")
    const LK = require('./lineKey'), two = who.split(' @ ').map(x => LK.code(x.trim()) || LK.teamIn(x));   // (required here: LINE_KEY is set further down, and boards read at boot are signed before it)
    if (two.length === 2 && two.every(Boolean)) out.push('g:' + two.sort().join('@') + ':' + day + ':' + legs.map(L => L.lk).sort().join(','));
  }
  // An NFL quarters and halves slip (scan_kalshi.nflq1_candidates: "SEA wins 1Q · SEA scores first TD"), by its team or
  // game ("SEA vs DAL", "DAL @ SEA"), the game's day and each leg's kind, line and side: the same bet on Kalshi's and
  // Polymarket's boards is one line on Compare. Its legs carry no line key.
  if ((row.shape === 'q1ftd' || String(row.shape || '').startsWith('nfl:')) && who && Number(row.starts) > 0) {
    const day = new Date(Number(row.starts) - 5 * 3600e3).toISOString().slice(0, 10);
    out.push('q:' + nvNorm(who) + ':' + day + ':' + legs.map(L => `${L.stat}|${Number(L.line) || 0}|${L.yes === false ? 'n' : 'y'}`).sort().join(','));
  }
  // An NHL two-skater slip, by its skaters, legs and game day (Max, 12-4, Compare: "Snuggerud 1+ G · Holloway 1+ AST"
  // on two lines, the Kalshi row's legs without Novig's ids, so it was not joined to the Novig row: "Why would they
  // have different FVs. Looks like the same bet"). Each board's row lists the first skater's leg first, the player
  // "A + B" in that order. The day is the game's in New York (a 7 PM start is past midnight in UTC).
  if (NV_PY_LEAGUE(league) === 'nhl' && ['mate', 'mates'].includes(row.kind) && legs.length === 2 && Number(row.starts) > 0) {
    const two = who.split(' + ').map(nvNorm);
    if (two.length === 2 && two.every(Boolean) && legs.every(L => L.stat && Number.isFinite(Number(L.line)))) {
      const day = new Date(Number(row.starts) - 5 * 3600e3).toISOString().slice(0, 10);
      out.push('h:' + day + ':' + legs.map((L, i) => `${two[i]}|${L.stat}|${Number(L.line)}|${nvLegSide(L)}`).sort().join(','));
    }
  }
  NV_SIGS.set(row, { league, out });
  return out;
}
const SCAN_DB = require('./scanDb');   // Postgres (DATABASE_URL): every scan's readings, every bet. Does nothing without it.
const NV_XB = new Map();   // signature -> { book: { x | why, at, starts, league, key, ...what its link needs } }
const NV_XB_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'novig_books.json') : null;
let NV_XB_DIRTY = false;
let NV_FAIR_ON = false;   // nvFairNote is ready (it is set up below the ledger, whose helpers it uses)
function nvBookPut(sigs, book, e, soft) {
  for (const s of sigs) {
    const m = NV_XB.get(s) || {};
    if (m[book] && m[book].at > e.at) continue;
    if (soft && m[book] && m[book].x > 1) continue;   // a book that was not asked, or did not answer, keeps its last price
    m[book] = e; NV_XB.set(s, m); NV_XB_DIRTY = true;
  }
}
// A row a board has just priced: its own book's price, and any other book's it carries (a Kalshi, Polymarket or
// ProphetX row's Novig price; a Ladder row's Kalshi price).
function nvBookNote(league, row) {
  const book = nvBook4(league);
  if (!book || !row || !Array.isArray(row.legs)) return;
  if (NV_FAIR_ON) { nvFairNote(league, row); try { nvDbNote(league, row); } catch (e) { console.log('[db] a reading not kept: ' + e.message); } }
  const sigs = nvSigs(league, row);
  if (!sigs.length) return;
  const at = Math.round((row.at || Date.now() / 1000) * 1000), base = { at, starts: row.starts || 0, league, key: row.key };
  const nv = row.legs.map(L => (book === 'novig' ? L.id : L.nv));
  const link = { novig: { ids: nv }, kalshi: { combo: row.combo, url: row.url }, polymarket: { url: row.url }, prophetx: { ids: row.legs.map(L => L.id) } };
  if (row.slip_x > 1) nvBookPut(sigs, book, Object.assign({ x: row.slip_x }, base, link[book]));
  if (book !== 'novig' && row.novig_x > 1) nvBookPut(sigs, 'novig', Object.assign({ x: row.novig_x }, base, nv.every(Boolean) ? { ids: nv } : {}));
  if (book !== 'kalshi' && row.kalshi_x > 1) nvBookPut(sigs, 'kalshi', Object.assign({ x: row.kalshi_x }, base, { at: row.kalshi_at ? Math.round(row.kalshi_at * 1000) : at, url: row.kalshi_url }));
}
// What the other books last paid for this row's slip. all: the request carried the Kalshi passcode; without it
// only Novig's is given (the Kalshi, Polymarket and ProphetX boards are behind that passcode).
// A kept price whose board has since run a pass to its end without the slip on it is not given (Max, 12-4: "why are we
// still showing old ones? ... they should go away after one scan if no odds"): the row it came from was priced again or
// taken off, so a price older than that pass is one the book no longer offers. A pass stopped part-way says nothing.
function nvKeptGone(e) {
  if (!e || !e.league || e.key == null) return false;
  const Bs = [0, 1].map(w => NV_BOARDS.get(`${e.league}:${w}`)).filter(Boolean);
  return Bs.length > 0 && Bs.every(B => (B.finished || 0) > e.at && !B.rows.has(e.key) && !B.rows.has(String(e.key)));
}
function nvBooksOf(league, row, all) {
  const own = nvBook4(league), out = {};
  for (const s of nvSigs(league, row)) {
    const m = NV_XB.get(s);
    if (!m) continue;
    for (const b of NV_BOOKS4) {
      const e = m[b];
      if (!e || b === own || (b !== 'novig' && !all)) continue;
      if (row.starts && e.starts && Math.abs(row.starts - e.starts) > NV_XSAME_MS) continue;   // another day's game
      if (nvKeptGone(e)) continue;
      if (!out[b] || e.at > out[b].at) out[b] = e;
    }
  }
  for (const b of Object.keys(out)) { const e = out[b]; out[b] = { x: e.x, why: e.why, again: e.again || undefined, at: e.at, ids: e.ids, combo: e.combo, url: e.url, from: e.league }; }
  return out;
}
function nvBooksTrim() {
  const now = Date.now();
  for (const [s, m] of NV_XB) {
    for (const b of Object.keys(m)) if ((m[b].starts && m[b].starts <= now) || m[b].at < now - 36 * 3600 * 1000) { delete m[b]; NV_XB_DIRTY = true; }
    if (!Object.keys(m).length) NV_XB.delete(s);
  }
}
try { for (const [s, m] of Object.entries(JSON.parse(require('fs').readFileSync(NV_XB_FILE, 'utf8')))) NV_XB.set(s, m); } catch (_) { /* none kept yet */ }
for (const [k, B] of NV_BOARDS) for (const r of B.rows.values()) nvBookNote(k.split(':')[0], r);   // the boards as they were saved
nvBooksTrim();
setInterval(() => {
  nvBooksTrim();
  if (NV_XB_DIRTY && NV_XB_FILE) { NV_XB_DIRTY = false; nvWriteWhole(NV_XB_FILE, JSON.stringify(Object.fromEntries(NV_XB))); }
}, 20 * 1000).unref();
// One fair value a leg (legFair.js; Max, 12-5: "We should be pretty tight on how we are calcing FV of individual
// legs"): every leg the Compare boards have priced, by sport, player, stat, line and side, the newest read winning. A
// row served with a leg older than that read is priced again at it (nvServe, and the Bet routes: nvBetRow). Nothing
// is held or flagged (Max, 12-5: "I don't like the yellow leg moved. Why can't we just update it if the FV changes?").
const LEG_FAIR = require('./legFair.js');
let NV_LEGSPORT = null, NV_LEGIDX = { at: 0, idx: null };
// The last minute's refresh of every leg (nvLegRefresh, below): its answers (reads), when it began (at, seconds), each
// leg's start (starts, ms, from its watch) and its summary line (last, for the Scanner page).
const NV_LEGLIVE = { proc: null, reads: null, at: 0, starts: {}, last: null, ran: 0 };
// The sport of a board on Compare (NV_BEST), or null: the Ladder and other boards keep their own fair values.
function nvLegSport(league) {
  if (!NV_LEGSPORT) { NV_LEGSPORT = new Map(); for (const [sp, v] of Object.entries(NV_BEST)) for (const l of nvBestBoards(v)) NV_LEGSPORT.set(l, sp); }
  return NV_LEGSPORT.get(league) || null;
}
// The Compare boards' rows whose game hasn't started, as legFair reads them.
function nvLegItems(now) {
  const items = [];
  for (const [k, B] of NV_BOARDS) {
    const [league, w] = k.split(':'), sport = nvLegSport(league);
    if (!sport || !B || !B.rows) continue;
    for (const r of B.rows.values()) if (!(r.starts && r.starts <= now)) items.push({ league, sport, row: r, wide: w === '1', book: nvBook4(league) });
  }
  return items;
}
// The newest read of every leg, built again at most every 3 seconds (a page asks a few times a minute), with the
// last minute's refresh (NV_LEGLIVE) put in after: its reads are kept across the rebuilds, not lost in them.
function nvLegIdx() {
  const now = Date.now();
  if (NV_LEGIDX.idx && now - NV_LEGIDX.at < 3000) return NV_LEGIDX.idx;
  const idx = LEG_FAIR.build(nvLegItems(now));
  if (NV_LEGLIVE.reads) {
    const keep = {};   // a leg whose game has started is not repriced from the refresh
    for (const [k, v] of Object.entries(NV_LEGLIVE.reads)) { const st = NV_LEGLIVE.starts[k]; if (!(st > 0 && st <= now)) keep[k] = v; }
    LEG_FAIR.addReads(idx, keep, NV_LEGLIVE.at, 'live');
  }
  NV_LEGIDX = { at: now, idx };
  return NV_LEGIDX.idx;
}
// Every leg priced again every minute (leg_refresh.py; Max, 12-5: "What if we just updated every FV every 1 minute?").
// While a board has rows, the server writes their distinct legs to leg_watch.json (beside the feeds), runs
// leg_refresh.py --once (one at a time), and puts what it writes back (leg_fv.json) into legFair's index as the newest
// reads, board "live". So every served row, Compare and the Bet button price a leg off its books as of the last
// minute. The stored rows are never changed. A leg the run can't price keeps the boards' own read.
//   LEG_REFRESH_S: how often (60). LEG_REFRESH=0 turns it off. LEG_REFRESH_BUDGET_S: a run's time box (40).
const LEG_REFRESH_PY = path.join(__dirname, '.claude', 'skills', 'nba-sgp-fv', 'leg_refresh.py');
const LEG_REFRESH_MS = Math.max(1, Number(process.env.LEG_REFRESH_S) || 60) * 1000;
function nvLegRefresh() {
  if (process.env.LEG_REFRESH === '0' || NV_LEGLIVE.proc) return;
  const now = Date.now(), legs = LEG_FAIR.watch(nvLegItems(now));
  if (!Object.keys(legs).length) return;
  const wfile = path.join(NV_LIVE_DIR, 'leg_watch.json'), ffile = path.join(NV_LIVE_DIR, 'leg_fv.json');
  try {
    const tmp = wfile + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ at: now / 1000, legs }));
    fs.renameSync(tmp, wfile);
  } catch (e) { console.log('[leg-refresh] could not write the watch: ' + e.message); return; }
  const starts = {};
  for (const [k, v] of Object.entries(legs)) if (v.starts) starts[k] = v.starts;
  const env = Object.assign({}, process.env, { PYTHONUNBUFFERED: '1' });
  delete env.NV_QUOTES;
  let p, out = '', err = '';
  try { p = require('child_process').spawn(PYTHON, [LEG_REFRESH_PY, '--once'], { stdio: ['ignore', 'pipe', 'pipe'], env }); }
  catch (e) { console.log('[leg-refresh] could not start: ' + e.message); return; }
  NV_LEGLIVE.proc = p;
  // a run is time-boxed in itself (40 s); one that hangs is stopped before the next is due
  const kill = setTimeout(() => { try { p.kill('SIGKILL'); } catch (_) {} }, Math.max(LEG_REFRESH_MS * 1.5, 90000));
  p.stdout.on('data', d => { out = (out + d).slice(-20000); });
  p.stderr.on('data', d => { err = (err + d).slice(-2000); });
  p.on('error', e => console.log('[leg-refresh] ' + e.message));
  p.on('close', code => {
    clearTimeout(kill);
    NV_LEGLIVE.proc = null;
    NV_LEGLIVE.ran = Date.now();
    const line = out.trim().split('\n').reverse().find(l => l.trim().startsWith('{'));
    let sum = null;
    try { sum = line ? JSON.parse(line) : null; } catch (_) {}
    NV_LEGLIVE.last = sum ? Object.assign({ code, ran: NV_LEGLIVE.ran }, sum) : { code, ran: NV_LEGLIVE.ran, errors: [err.trim().split('\n').pop() || 'no answer'] };
    if (code !== 0) console.log(`[leg-refresh] exited ${code}: ${err.trim().split('\n').pop() || ''}`.slice(0, 300));
    let fv = null;
    try { fv = JSON.parse(fs.readFileSync(ffile, 'utf8')); } catch (_) {}
    // this run's answers only (begun after it was started): an old file left by a run that failed is not taken
    if (fv && fv.legs && Number(fv.at) >= now / 1000 - 1 && Number(fv.at) > NV_LEGLIVE.at) {
      Object.assign(NV_LEGLIVE, { reads: fv.legs, at: Number(fv.at), starts });
      NV_LEGIDX.at = 0;   // the index is built again on its next read, with these in it
    }
  });
}
setInterval(nvLegRefresh, LEG_REFRESH_MS).unref();
// The refresh as the Scanner page shows it.
function nvLegRefreshState() {
  if (process.env.LEG_REFRESH === '0') return { on: false };
  const L = NV_LEGLIVE.last;
  return { on: true, every: LEG_REFRESH_MS / 1000, running: !!NV_LEGLIVE.proc, at: NV_LEGLIVE.at || null,
           last: L ? { ran: L.ran, legs: L.legs || 0, priced: L.priced || 0, seconds: L.seconds || null, timed_out: !!L.timed_out,
                       errors: (L.errors || []).slice(0, 3), code: L.code } : null };
}
// A row at its legs' newest reads (the row itself where none is newer).
function nvLegFresh(league, row) {
  const sport = nvLegSport(league);
  if (!sport || !row) return row;
  try { return LEG_FAIR.reprice(sport, row, nvLegIdx()).row; } catch (e) { console.log('[legfair] ' + e.message); return row; }
}
// A slip as a bet process gets it: at its legs' newest reads, without the page's notes on what moved.
function nvBetRow(league, row) {
  const f = nvLegFresh(league, row);
  if (f === row) return row;
  const out = Object.assign({}, f, { legs: f.legs.map(L => { const M = Object.assign({}, L); delete M.was; return M; }) });
  delete out.legfair;
  return out;
}
// A row as it goes to the page: the injury flag (nvFlag), its legs at their newest reads (nvLegFresh) and the other books' last prices.
function nvServe(league, row, all) {
  const f = nvLegFresh(league, nvFlag(league, row)), b = nvBooksOf(league, row, all), pk = all && typeof nvPkOf === 'function' ? nvPkOf(league, row) : null;
  return Object.keys(b).length || pk ? Object.assign({}, f, Object.keys(b).length ? { books: b } : {}, pk ? { pikkit: pk } : {}) : f;
}

// GET /api/nba/novig-games?league= — the league's open pregame games for the
// page's game picker: [{ id, name, starts }]. One catalog read, kept 2 minutes.
const NV_GAMES = new Map();   // python league -> { at, games }
app.get('/api/nba/novig-games', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const lg = NV_PY_LEAGUE(NV_LEAGUES.includes(req.query.league) ? req.query.league : 'nba');
  nvGames(lg, games => (games ? res.json({ games }) : res.status(502).json({ error: 'could not read Novig\'s games' })));
});
// The league's open pregame games, soonest first (null if Novig couldn't be read).
function nvGames(lg, cb) {
  const hit = NV_GAMES.get(lg);
  if (hit && Date.now() - hit.at < 120000) return cb(hit.games);
  require('child_process').execFile(PYTHON, [NV_SCAN_PY, '--games', '--league', lg], { timeout: 60000, maxBuffer: 4e6 }, (e, out) => {
    let games = null;
    try { games = JSON.parse(String(out).trim().split('\n').pop()); } catch (_) { /* not JSON */ }
    if (e || !Array.isArray(games)) return cb(null);
    NV_GAMES.set(lg, { at: Date.now(), games });
    cb(games);
  });
}

// events: Novig event ids picked on the page (the game picker); empty = the whole board.
// before: only games starting before this time (ms); Auto-scan's end of today.
// full: games starting at or after this time (ms) get one slip only (scan.py --full-before).
// kalshi: a Ladder board's pass also asks Kalshi for each slip (the request carried the Kalshi passcode).
// who: { acct, by } with a Kalshi group: the account whose key a Kalshi pass (or a Ladder pass's Kalshi asks) runs on
// (the pool's pick when not given), and the member who pressed Fetch (none for Auto-scan).
function startNovigScan(league, wide, events, auto, before, full, kalshi, who) {
  const onKalshi = String(league).startsWith('kalshi'), own = nvOwnSlot(league);
  if (own ? kRun(league) : NV_RUN) return;
  events = events || [];
  const key = `${league}:${wide ? 1 : 0}`, B = nvBoard(key);
  // wide: also price legs on books up to 8c (10c for the second threes
  // milestone); the page flags those rows as rough.
  // "ladder" is its own NBA board: the shooters' higher lines (one-way lines
  // included), fair values shifted from the main line (scan.py --scope ladder).
  const args = NV_OWN_SCRIPT[league] ? [NV_OWN_SCRIPT[league], '--json'].concat(nvKalshi(league) ? ['--league', league.slice(6)] : nvPx(league) && league !== 'pxnba' ? ['--league', league.slice(2)] : []).concat(before ? ['--before', String(before)] : []) : [NV_SCAN_PY, '--json'].concat(league === 'ladder' ? ['--league', 'nba', '--scope', 'ladder'] :
    league === 'nflladder' ? ['--league', 'nfl', '--scope', 'ladder'] :
    league === 'nhllines' ? ['--league', 'nhl', '--kind', 'lines'] :
    league === 'nbateam' ? ['--league', 'nba', '--kind', 'team'] :
    league === 'nbastk' ? ['--league', 'nba', '--kind', 'stocks'] : ['--league', league]).concat(wide ? ['--max-spread', '0.08', '--alt-spread', '0.10'] : [])
    .concat(events.length ? ['--events', ...events] : []).concat(before ? ['--before', String(before)] : [])
    .concat(full ? ['--full-before', String(full)] : []);
  kalshi = !!kalshi && NV_LADDERS.includes(league);
  if (kalshi) args.push('--kalshi');
  // the key it asks with: a Kalshi or Polymarket board's (the pool's pick for its book), or a Ladder pass's Kalshi asks
  const keyed = onKalshi || kalshi;
  const acct = keyed ? (who && who.acct) || nvPassAcct(0, nvPoly(league) ? 'polymarket' : 'kalshi') || KA.owner : null, by = (who && who.by) || null;
  const kenv = keyed ? nvAcctEnv(acct) : process.env;
  if (!kenv) { B.error = `${acct.name}'s Kalshi key can't be read: they add it again on the Group page`; return; }   // a Polymarket pass does not ask Kalshi (Max, 12-1: stick with Novig as the compare)
  // The last pass's best rows are asked first (scan.py --first), so the top
  // of the board is fresh minutes into a pass instead of whenever the pass
  // reaches each row (an NFL pass is about 50 minutes).
  const lead = [...B.rows.values()].filter(r => r.ev >= NV_LEAD_EV).sort((x, y) => y.ev - x.ev).slice(0, NV_LEAD_MAX).map(r => r.key);
  if (lead.length && NV_SCAN_FILE && !NV_OWN_SCRIPT[league]) {
    const f = path.join(path.dirname(NV_SCAN_FILE), `novig_first_${league}_${wide ? 1 : 0}.json`);
    try { require('fs').writeFileSync(f, JSON.stringify(lead)); args.push('--first', f); } catch (_) { /* the pass runs in its usual order */ }
  }
  let proc;
  try {
    // The DK board prices with the cookie pasted in the main app (Soccer tab,
    // "DK cookie"), as the app's own DK pricing does.
    const env = Object.assign({}, kenv, { NV_QUOTES: '1', NV_HOLD_FILE }, league === 'dknba' && DK_RUNTIME_COOKIES ? { DK_COOKIES: DK_RUNTIME_COOKIES } : {});
    proc = require('child_process').spawn(PYTHON, args, { stdio: ['ignore', 'pipe', 'pipe'], env });
  } catch (e) {
    B.error = 'scan could not start: ' + e.message;
    return;
  }
  let live = true;   // false once the pass has ended or been stopped
  Object.assign(B, { started: Date.now(), total: 0, done: 0, error: null, stopped: 0, seen: new Set(), events, before: before || 0, why: {}, kalshi, knote: null,
                     pass: { by: by ? by.id : null, auto: !!auto, via: acct ? acct.id : null } });
  // Kept at once: a restart part-way through the pass still knows it began, so Auto-scan doesn't run this board again first.
  nvSaveBoards();
  // A Kalshi board starts each pass empty (Max, 11-20): only what this
  // Fetch priced is on it. A pass stopped part-way keeps the rows it reached.
  if (onKalshi) nvPassClear(key, B);
  const timer = setTimeout(() => { const R = own ? kRun(league) : NV_RUN; if (R && R.proc === proc) proc.kill(); }, NV_SCAN_MAX_MS);
  let buf = '', err = '', ok = false;
  const onEvent = e => {
    if (!live) return;
    if (e.type === 'start') { B.total = e.total; B.players = e.players; B.data = e.data; B.books = e.books || null; }
    else if (e.type === 'more') { B.total += e.add; if (e.players) B.players = e.players; }
    else if (e.type === 'row') { B.done++; B.seen.add(e.key); if (keyed && KA.count()) e.via = acct.id; B.rows.set(e.key, e); nvBookNote(league, e); nvAlert(league, wide, e); }
    // why a slip got no price, counted for the page (Max, 11-21: am I out of scans?)
    else if (e.type === 'miss') { B.done++; nvMiss(key, B, e.key); const w = String(e.why || 'no reason given').slice(0, 120); B.why = B.why || {}; B.why[w] = (B.why[w] || 0) + 1; }
    // A Ladder row's Kalshi price, after its Novig one (scan.py --kalshi): set on the row it belongs to.
    else if (e.type === 'kalshi') { const r = B.rows.get(e.key); if (r && e.set) { for (const k of Object.keys(r)) if (k.startsWith('kalshi_')) delete r[k]; Object.assign(r, e.set); nvBookNote(league, r); } }
    else if (e.type === 'kalshi_off') { B.knote = String(e.why || '').slice(0, 300); }
    // A Kalshi row's Novig price, asked after the row is out (scan_kalshi.py's Novig thread).
    else if (e.type === 'novig') { const r = B.rows.get(e.key); if (r && e.set) { Object.assign(r, e.set); nvBookNote(league, r); } }
    else if (e.type === 'limits') { if (onKalshi && !nvPoly(league)) NV_KLIMIT = e; }
    else if (e.type === 'quotes') SCAN_DB.quotes(NV_PY_LEAGUE(league), e.rows);
    else if (e.type === 'builds') B.builds = { at: B.started, counts: e.counts || {} };   // NBA: { build: [asked, built] } (nba_builds.py)
    else if (e.type === 'done') { ok = true; B.seconds = e.seconds; if (onKalshi) console.log('[kalshi] pass', JSON.stringify({ league, quoted: e.quoted, priced: e.priced, seconds: Math.round(e.seconds), waited_429: e.waited_429, novig: e.novig, limits: NV_KLIMIT })); }
  };
  proc.stdout.on('data', chunk => {
    buf += chunk;
    for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
      try { onEvent(JSON.parse(buf.slice(0, i))); } catch (_) { /* not an event line */ }
    }
  });
  proc.stderr.on('data', c => { err = (err + c).slice(-4000); });
  const end = (why, stopped) => {
    if (!live) return;
    live = false;
    clearTimeout(timer);
    if (own) kSet(league, null); else { NV_RUN = null; NV_LAST_END = Date.now(); }
    if (onKalshi && !nvPoly(league) && stopped) NV_KQUEUE = [];   // Stop ends the boards still queued behind this one
    if (stopped && !ok) {
      // Stopped from the page: rows it priced are kept, and rows it didn't
      // reach stay at their earlier prices (each row carries its own age).
      B.stopped = Date.now();
    } else if (ok) {
      B.finished = Date.now();
      // A combo this pass didn't price is gone: its line moved or closed.
      // A pass of picked games says nothing about the other games' rows.
      // Nor does a pass of today's games about later days' rows.
      // (with a Kalshi group too: the board isn't emptied at the start, so this is where its old rows go)
      for (const [k, r] of [...B.rows]) {
        if (!B.seen.has(k) && (!events.length || events.includes(r.event)) && (!before || !r.starts || r.starts < before) && (!full || !r.starts || r.starts < full)) { nvGone(key, r); B.rows.delete(k); }   // (full: the later games got one slip type only, so their other rows were not asked, not lost)
      }
    } else {
      B.error = (why || err.trim().split('\n').pop() || 'scan stopped early').slice(0, 500);
    }
    nvSaveBoards();
    // A ProphetX pass in the log, as a Kalshi pass is (Max, 12-6: "seems like prophetX isn't getting any plays", and
    // nothing in the log said whether its passes ran, priced, or were turned away): slips priced, how many +EV, the
    // commonest reasons a slip got no price, and the error a pass ended on.
    if (nvPx(league)) {
      const mine = [...B.rows.values()].filter(r => B.seen.has(r.key));
      console.log('[prophetx] pass', JSON.stringify({ league, auto: !!auto, total: B.total, priced: mine.length, plus: mine.filter(r => r.ev > 0).length,
        seconds: Math.round((Date.now() - B.started) / 1000), why: Object.entries(B.why || {}).sort((a, b) => b[1] - a[1]).slice(0, 4),
        ...(ok ? {} : stopped ? { stopped: true } : { error: B.error }) }));
    }
    if (onKalshi && (ok || stopped)) nvPaperPass(league, wide, B);   // the paper account's decision on what this pass priced
    if (onKalshi) nvKNext();
    setImmediate(nvResume);   // a pass Compare's Fetch stopped on this slot starts again
  };
  proc.on('error', e => end('scan could not start: ' + e.message));
  proc.on('close', () => end(''));
  // Frees the scanner at once, so another pass can start in the same request.
  // by / own: who pressed Fetch, and whether only they (or the owner) may stop it (a pass on a Kalshi group's key).
  // args: how it was started, for nvResume to start it again after Compare's Fetch has had the slot (who included).
  const run = { proc, key, auto: !!auto, by: by ? by.id : null, own: keyed || own, acct: acct ? acct.id : null,
                args: [league, wide, events, auto, before, full, kalshi, who], stop: () => { end('', true); proc.kill(); } };
  if (own) kSet(league, run); else NV_RUN = run;
}

// A Kalshi tab's Fetch (Max, 11-27: it looks like we do 3s first, then other plays; do everything at
// the same time): one pass over every board of the group (scan_kalshi.py --league nbaall / nflall),
// asked player by player, so a player's slips on all its boards are priced seconds apart. Each event
// names its board and is filed under that board, which is read and bet on as before. It holds the one
// Kalshi slot; run.keys are the boards it is pricing.
// With a Kalshi group (Max, 12-4: "let's say we have 5 accounts. Make it so it divides up games ... Don't want to
// scan same thing from multiple accounts"), the tab's games are split between the pooled keys of its book (Kalshi's,
// or the members' Polymarket keys on a Polymarket tab): one pass a key, side by side, each with --shard i/n, and
// the scripts agree which games are whose (scan_kalshi.shard_take), so no slip is asked on two keys and a Fetch takes
// about 1/n of the time. The pass is one run on the slot: Stop ends every part, and the boards are done when every
// part is. who: { by: the member who pressed Fetch, accts: the keys (default: every pooled key with room left) }.
// A tab of one board (Kalshi CBB, Kalshi NHL, Polymarket CBB, ...; Max, 12-4: "we have 3-4 members now so can have more
// scans") is split between the keys the same way: its script's events then name no board, and are filed under that one.
function startKalshiGroup(name, wide, auto, who) {
  if (kRun(name)) return;
  const leagues = nvTabBoards(name), single = !NV_KGROUPS[name], keyOf = l => `${l}:${wide ? 1 : 0}`, poly = nvPoly(name), book = poly ? 'polymarket' : 'kalshi';
  const Bs = new Map(leagues.map(l => [l, nvBoard(keyOf(l))]));
  const by = (who && who.by) || null;
  let accts = (who && who.accts) || (who && who.acct ? [who.acct] : null) || nvPassAccts(book, 1);
  if (!accts.length) accts = [nvPassAcct(0, book) || KA.owner];   // every key at the week's limit: the one with the most left still asks (its combos already made cost nothing)
  const parts = [], unread = [];
  for (const acct of accts) { const env = nvAcctEnv(acct); if (env) parts.push({ acct, env, buf: '', err: '', ok: false, closed: false }); else unread.push(acct.name); }
  if (!parts.length) { for (const B of Bs.values()) B.error = `${unread.join(', ')}'s key can't be read: they add it again on the Group page`; return; }
  const n = parts.length, token = n > 1 ? require('crypto').randomBytes(6).toString('hex') : null;
  try {
    parts.forEach((P, i) => {
      const args = (poly ? [PM_PY] : [NV_KALSHI_PY]).concat(['--json', '--league', name.slice(6)], n > 1 ? ['--shard', `${i + 1}/${n}`, '--shard-id', token] : []);
      // Auto-scan's Polymarket pass keeps the week's last new combos for Fetch PM (scan_polymarket.kept_back)
      // and every Polymarket scan pauses new combos once the week's are used (scan_polymarket.pause: NV_POLY_PASS)
      const room = Object.assign(poly ? { NV_POLY_PASS: '1' } : {}, auto && poly ? { NV_POLY_ROOM: String(NV_CYCLE_ROOM.polymarket), NV_POLY_CAP: String(NV_COMBO_CAP.polymarket) } : {});
      P.proc = require('child_process').spawn(PYTHON, args, { stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, P.env, { NV_QUOTES: '1', NV_HOLD_FILE }, room) });
      delete P.env;
    });
  } catch (e) {
    for (const P of parts) if (P.proc) P.proc.kill();
    for (const B of Bs.values()) B.error = 'scan could not start: ' + e.message;
    return;
  }
  let live = true;
  const vias = parts.map(P => P.acct.id);
  for (const [l, B] of Bs) {
    Object.assign(B, { started: Date.now(), total: 0, done: 0, players: 0, seconds: 0, error: null, stopped: 0, seen: new Set(), events: [], before: 0, why: {}, kalshi: false, knote: null,
                       pass: { by: by ? by.id : null, auto: !!auto, via: vias[0], vias } });
    nvPassClear(keyOf(l), B);
  }
  const killAll = () => { for (const P of parts) if (!P.closed) P.proc.kill(); };
  const timer = setTimeout(() => { if (live) killAll(); }, NV_SCAN_MAX_MS);
  const onEvent = (e, P) => {
    if (!live) return;
    if (e.type === 'quotes') { SCAN_DB.quotes(name.slice(6), e.rows); return; }
    // (a single board's pass: its events name no board; its one "done" and its "limits" are the pass's own)
    const B = Bs.get(e.board || (single && e.type !== 'done' && e.type !== 'limits' ? name : ''));
    // the board an event is for: a single board's events name none (Max, 12-4: Compare's Kalshi NHL rows never joined
    // the Novig row of the same slip, and so had no Bet button there: their book and signatures were worked out for
    // no board, as Novig's, and kept)
    const bd = e.board || (single ? name : '');
    if (!B) {
      if (e.type === 'limits') { P.limits = e; if (!poly) NV_KLIMIT = e; }   // (its own part's, for its log line)
      if (e.type === 'done' && single) { const B1 = Bs.get(name); B1.seconds = Math.max(B1.seconds || 0, e.seconds || 0); }
      if (e.type === 'done') { P.ok = true; console.log('[kalshi] pass', JSON.stringify({ league: name, ...(n > 1 ? { part: `${parts.indexOf(P) + 1}/${n}`, key: P.acct.name } : {}), quoted: e.quoted, priced: e.priced, seconds: Math.round(e.seconds), ask_seconds: e.ask_seconds, waited_429: e.waited_429, novig: e.novig, limits: P.limits || NV_KLIMIT })); }
      return;
    }
    if (e.type === 'start') { B.total += e.total || 0; B.players = (B.players || 0) + (e.players || 0); B.data = e.data; B.books = null; }   // (each part says its own share)
    else if (e.type === 'row') {
      // filed without its board: a board's own rows carry none (the page keys a row by it only on a tab of several boards)
      const row = Object.assign({}, e); delete row.board;
      if (KA.count()) row.via = P.acct.id;   // whose key priced it (a Kalshi group)
      B.done++; B.seen.add(row.key); B.rows.set(row.key, row); nvBookNote(bd, row); nvAlert(bd, wide, row);
    }
    else if (e.type === 'miss') { B.done++; nvMiss(keyOf(bd), B, e.key); const w = String(e.why || 'no reason given').slice(0, 120); B.why[w] = (B.why[w] || 0) + 1; }
    else if (e.type === 'novig') { const r = B.rows.get(e.key); if (r && e.set) { Object.assign(r, e.set); nvBookNote(bd, r); } }
    else if (e.type === 'builds') {   // the NBA scan: { build: [asked, built] } on each key's share, added up
      const c = B.builds && B.builds.at === B.started ? B.builds.counts : {};
      for (const [b, [k, n]] of Object.entries(e.counts || {})) { const o = c[b] || [0, 0]; c[b] = [o[0] + (k || 0), o[1] + (n || 0)]; }
      B.builds = { at: B.started, counts: c };
    }
    else if (e.type === 'done') { B.seconds = Math.max(B.seconds || 0, e.seconds || 0); }   // (the slowest part's)
  };
  const end = (why, stopped) => {
    if (!live) return;
    live = false;
    clearTimeout(timer);
    kSet(name, null);
    if (stopped && !poly) NV_KQUEUE = [];
    const okAll = parts.every(P => P.ok), okSome = parts.some(P => P.ok);
    const failed = parts.filter(P => !P.ok).map(P => (n > 1 ? `${P.acct.name}'s share: ` : '') + (why || P.err.trim().split('\n').pop() || 'scan stopped early')).join(' · ');
    for (const [l, B] of Bs) {
      if (stopped && !okAll) B.stopped = Date.now();   // the rows it reached are kept
      else if (okAll) {
        B.finished = Date.now();
        // Every part ran to its end, so the pass asked the whole tab: a row it didn't price is gone (with a group the
        // board isn't emptied at the start; with none it was, and this finds nothing).
        for (const [k, r] of [...B.rows]) if (!B.seen.has(k)) { nvGone(keyOf(l), r); B.rows.delete(k); }
      }
      else if (okSome) { B.finished = Date.now(); B.error = ('part of the games were not priced: ' + failed).slice(0, 500); }
      else B.error = failed.slice(0, 500);
    }
    if (token && NV_SCAN_FILE) { const fsx = require('fs'), dir = path.dirname(NV_SCAN_FILE); for (let i = 1; i <= n; i++) fsx.unlink(path.join(dir, `shard_${token}_${i}.json`), () => {}); fsx.unlink(path.join(dir, `shard_${token}_slate.pkl`), () => {}); }
    nvSaveBoards();
    if (okSome || stopped) for (const [l, B] of Bs) nvPaperPass(l, wide, B);   // the paper account's decision on each board's rows
    nvKNext();
    setImmediate(nvResume);
  };
  for (const P of parts) {
    P.proc.stdout.on('data', chunk => {
      P.buf += chunk;
      for (let i; (i = P.buf.indexOf('\n')) >= 0; P.buf = P.buf.slice(i + 1)) {
        try { onEvent(JSON.parse(P.buf.slice(0, i)), P); } catch (_) { /* not an event line */ }
      }
    });
    P.proc.stderr.on('data', c => { P.err = (P.err + c).slice(-4000); });
    P.proc.on('error', e => { P.err = 'scan could not start: ' + e.message; P.closed = true; if (parts.every(x => x.closed)) end(''); });
    P.proc.on('close', () => { P.closed = true; if (parts.every(x => x.closed)) end(''); });
  }
  // group, wide, who: for nvResume to start it again after Compare's Fetch has had the slot (by whom it was started)
  kSet(name, { proc: parts[0].proc, procs: parts.map(P => P.proc), key: `${name}:${wide ? 1 : 0}`, keys: leagues.map(keyOf), auto: !!auto, by: by ? by.id : null, own: true,
               acct: vias[0], accts: vias, group: name, wide: !!wide, who: by ? { by } : null, stop: () => { end('', true); killAll(); } });
}

// Players who are out: ESPN's injury report for the NFL and the NBA, read
// again every ten minutes while the boards are being looked at or auto-scan
// is on. Novig keeps a ruled-out player's props open for hours (11-14: T.J.
// Hockenson, out since Friday afternoon, still headed the board that night),
// so his rows are left off the page. They
// stay in the saved board and come back if the report changes.
// Out = ESPN's Out, Injured Reserve, Suspension or Doubtful.
const NV_OUT = { nfl: { at: 0, names: new Map(), last: new Map(), maybe: new Map() }, nba: { at: 0, names: new Map(), last: new Map(), maybe: new Map() } };
const NV_OUT_EVERY_MS = 10 * 60 * 1000;
const nvName = n => String(n || '').toLowerCase().normalize('NFD').replace(/[^a-z ]/g, '').replace(/ (jr|sr|ii|iii|iv|v)$/, '').replace(/\s+/g, ' ').trim();
let NV_OUT_BUSY = false;
async function nvOutRefresh() {
  if (NV_OUT_BUSY) return;
  NV_OUT_BUSY = true;
  for (const [lg, sport] of [['nfl', 'football/nfl'], ['nba', 'basketball/nba']]) {
    if (Date.now() - NV_OUT[lg].at < NV_OUT_EVERY_MS) continue;
    NV_OUT[lg].at = Date.now();   // a failed read waits its ten minutes too; the last good list stays
    try {
      const r = await fetch(`https://site.web.api.espn.com/apis/site/v2/sports/${sport}/injuries`, { signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error('ESPN answered ' + r.status);
      const names = new Map(), last = new Map(), maybe = new Map();
      // ESPN's NBA report has no Doubtful or Questionable status: both are
      // "Day-To-Day", and the word is in the note ("Tyson (ankle) has been
      // downgraded to doubtful for Monday's game", 11-16: he headed the board
      // at +22% an hour after that). So a Day-To-Day note about today's game
      // is read: doubtful or out hides the player.
      const today = new Intl.DateTimeFormat('en-US', { timeZone: NV_TZ, weekday: 'long' }).format(Date.now());
      for (const t of (await r.json()).injuries || []) {
        for (const i of t.injuries || []) {
          let status = i.status || '';
          const note = String(i.shortComment || '');
          if (/^day-to-day$/i.test(status)) {
            const day = (note.match(/\b(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)'s\b/) || [])[1];
            // Any other Day-To-Day player is a game-time decision and is
            // flagged, whatever day his note is about (11-17: Kuminga left
            // Monday's game hurt, the note only described Monday, and he
            // headed Tuesday's board unflagged).
            if (day === today && /\b(doubtful|ruled out|is out|out for|won't play|will not play|will miss|will sit)\b/i.test(note) && !/\bupgraded\b/i.test(note)) status = 'Doubtful';
            else status = 'Questionable';
          }
          if (/^questionable$/i.test(status)) { maybe.set(nvName((i.athlete || {}).displayName), note || 'Questionable'); continue; }
          if (!/^(out|injured reserve|suspension|doubtful)$/i.test(status)) continue;
          const a = i.athlete || {}, team = String((a.team || {}).abbreviation || '').toUpperCase();
          names.set(nvName(a.displayName), status);
          const l = nvName(a.lastName);   // "Stroud 21+ CMP": a leg on another player names him by last name
          if (l) last.set(l, (last.get(l) || []).concat(team));
        }
      }
      NV_OUT[lg].names = names; NV_OUT[lg].last = last; NV_OUT[lg].maybe = maybe;
    } catch (e) { console.warn(`Novig scan: could not read ESPN's ${lg.toUpperCase()} injury report: ${e.message}`); }
  }
  NV_OUT_BUSY = false;
}
// The NBA's own injury report (Max, 11-27: Dean Wade, downgraded to questionable at noon, headed the
// board at +31% ninety minutes later with no tag; ESPN's report and Rotowire's page still had no line
// on him). The league posts it as a PDF (ak-static.cms.nba.com/referee/injury/
// Injury-Report_2026-11-27_02_30PM.pdf, Eastern time), and it is where the news accounts read a
// downgrade from. Read beside ESPN's: Out or Doubtful hides a player, Questionable flags him.
// Its text has no spaces ("Wade,DeanQuestionable", "Philadelphia76ersBrown,JaylenOut"), so players
// are keyed by their names with the spaces out.
const NV_NBA_TEAMS = ['AtlantaHawks', 'BostonCeltics', 'BrooklynNets', 'CharlotteHornets', 'ChicagoBulls', 'ClevelandCavaliers', 'DallasMavericks', 'DenverNuggets',
  'DetroitPistons', 'GoldenStateWarriors', 'HoustonRockets', 'IndianaPacers', 'LAClippers', 'LosAngelesClippers', 'LosAngelesLakers', 'MemphisGrizzlies', 'MiamiHeat',
  'MilwaukeeBucks', 'MinnesotaTimberwolves', 'NewOrleansPelicans', 'NewYorkKnicks', 'OklahomaCityThunder', 'OrlandoMagic', 'Philadelphia76ers', 'PhoenixSuns',
  'PortlandTrailBlazers', 'SacramentoKings', 'SanAntonioSpurs', 'TorontoRaptors', 'UtahJazz', 'WashingtonWizards'];
const nvKeyX = n => nvName(n).replace(/ /g, '');
// { out: Map(key -> status), maybe: Map(key -> note), stamp } from the report's text
function nvNbaReportParse(text, stamp) {
  const out = new Map(), maybe = new Map();
  const teamRe = new RegExp('^.*?(?:' + NV_NBA_TEAMS.join('|') + ')');
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim().replace(teamRe, '');
    const m = line.match(/^([A-Za-z'.\- ]+?),([A-Za-z'.\- ]+?)(Out|Questionable|Doubtful|Probable|Available)(.*)$/);
    if (!m) continue;
    const key = nvKeyX(m[2] + ' ' + m[1].replace(/(Jr\.?|Sr\.?|III|II|IV)$/, ''));
    if (!key || out.has(key) || maybe.has(key)) continue;   // the first line on a player is his next game
    const why = m[4].replace(/^Injury\/Illness-/, '').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
    if (m[3] === 'Out' || m[3] === 'Doubtful') out.set(key, m[3]);
    else if (m[3] === 'Questionable') maybe.set(key, `Questionable${why ? ': ' + why : ''} (NBA injury report, ${stamp} ET)`);
  }
  return { out, maybe, stamp };
}
// The league posts one every fifteen minutes (Max, 12-2: Jalen Green went on the 2:30 report and
// the app, reading on the half hour inside ESPN's ten minutes, still had no line on him). So the
// report has a clock of its own: a minute past each quarter hour (:01, :16, :31, :46) the new one
// is asked for, and again every minute until it is posted. Only reports newer than the one held
// are asked for.
const NV_NBA_SLOT_MS = 15 * 60 * 1000;
async function nvNbaReport(newerThan) {
  // the newest report: this quarter hour's, or the ones before it, back three hours
  for (let back = 0; back < 12; back++) {
    const slot = Math.floor(Date.now() / NV_NBA_SLOT_MS) * NV_NBA_SLOT_MS - back * NV_NBA_SLOT_MS;
    if (slot <= (newerThan || 0)) return null;   // nothing newer than the one held
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: true }).formatToParts(new Date(slot)).map(x => [x.type, x.value]));
    const url = `https://ak-static.cms.nba.com/referee/injury/Injury-Report_${p.year}-${p.month}-${p.day}_${p.hour}_${p.minute}${p.dayPeriod.toUpperCase()}.pdf`;
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) continue;   // not posted yet (403 until it is)
    const data = await require('pdf-parse')(Buffer.from(await r.arrayBuffer()));
    const got = nvNbaReportParse(data.text, `${Number(p.hour)}:${p.minute} ${p.dayPeriod.toUpperCase()}`);
    if (got.out.size + got.maybe.size === 0) throw new Error('no player line read in ' + url);
    got.slot = slot;
    return got;
  }
  throw new Error('no report posted in the last three hours');
}
let NV_NBA_BUSY = false, NV_NBA_TRIED = 0, NV_NBA_WAIT_MS = 60000;
async function nvNbaRefresh() {
  const now = Date.now(), slot = Math.floor(now / NV_NBA_SLOT_MS) * NV_NBA_SLOT_MS, held = NV_OUT.nba.league;
  if (NV_NBA_BUSY || now - NV_NBA_TRIED < NV_NBA_WAIT_MS) return;
  if (held && (held.slot >= slot || now - slot < 60000)) return;   // this quarter hour's is held, or it is not a minute old yet
  NV_NBA_BUSY = true; NV_NBA_TRIED = now; NV_NBA_WAIT_MS = 60000;
  try {
    const got = await nvNbaReport(held ? held.slot : 0);
    if (got) { NV_OUT.nba.league = got; NV_OUT.nba.leagueAt = Date.now(); }
  } catch (e) {
    console.warn(`Novig scan: could not read the NBA's injury report: ${e.message}`);
    if (!held) NV_NBA_WAIT_MS = NV_NBA_SLOT_MS;   // none in three hours (the off-season): asked again next quarter hour
  }
  // A report that can't be read again is yesterday's after six hours: its Outs were for a game that has been played.
  if (NV_OUT.nba.league && Date.now() - (NV_OUT.nba.leagueAt || 0) > 6 * 3600000) NV_OUT.nba.league = null;
  NV_NBA_BUSY = false;
}
setInterval(nvNbaRefresh, 15000).unref();
nvNbaRefresh();
// Is this row's player (either one of a two-player slip, or a quarterback a
// leg names) out?
// Kalshi Pts + 3s, Kalshi NBA and Kalshi NBA 3-Leg show no slip with a leg under 30% (Max, 11-18; scan_kalshi.py
// --leg-min stops asking them, this hides rows from older passes and rows a refresh moved under it).
const nvLong = (league, row) => (league === 'kalshinbaall' || league === 'kalshinba' || league === 'kalshinba3' || league === 'kalshinbatri' || league === 'kalshinbastk') && (row.legs || []).some(L => L.p < (L.stat === 'dd' ? 0.25 : 0.30) - 1e-9);   // a double-double leg has its own floor (scan_kalshi.py --dd-min)
function nvOut(league, row) {
  const O = NV_OUT[NV_PY_LEAGUE(league)];
  if (O && O.league && String(row.player || '').split(' + ').some(n => O.league.out.has(nvKeyX(n)))) return true;   // the NBA's own report
  if (!O || !O.names.size) return false;
  if (String(row.player || '').split(' + ').some(n => O.names.has(nvName(n)))) return true;
  const team = String(row.team || '').toUpperCase();
  return (row.legs || []).some(L => {
    const teams = L.text && O.last.get(nvName(String(L.text).split(' ')[0]));
    return !!teams && teams.includes(team) && /^[A-Z][a-z'.-]+ \d/.test(L.text);
  });
}

// A row whose player is questionable goes out with the report's note on it
// (gtd), for the page to flag: he may sit, and the price may know it.
function nvFlag(league, row) {
  const O = NV_OUT[NV_PY_LEAGUE(league)];
  if (!O || !(O.maybe.size || O.league)) return row;
  const note = String(row.player || '').split(' + ').map(n => (O.league && O.league.maybe.get(nvKeyX(n))) || O.maybe.get(nvName(n))).find(Boolean);
  return note ? Object.assign({}, row, { gtd: note }) : row;
}

// Discord alerts (novigAlerts.js): while Auto-scan is on, every row a pass or
// a refresh prices is offered to it, and it sends the ones worth a message. Nothing is priced
// there and nothing is ever bet: a row carries its own fair value, EV and stake.
// Wide-book passes and the Kalshi and DK boards don't alert.
const NV_ALERTS = require('./novigAlerts.js').create({ dir: NV_SCAN_FILE ? path.dirname(NV_SCAN_FILE) : null });
// One button for the page and for Discord (Max, 11-20): alerts go out only
// while Auto-scan is on. With it off nothing is sent, a Fetch's or a
// refresh's rows included.
function nvAlert(league, wide, row) {
  if (!nvAutoOn('novig') || wide || NV_OWN_SCRIPT[league]) return;
  try {
    NV_ALERTS.consider(league, nvFlag(league, row), { out: nvLong(league, row) || nvOut(league, row), game: nvGameName(league, row) });
  } catch (e) { console.warn('Novig alert: ' + e.message); }
}
// The game a row is on, for a message's first line ("LAL @ NOP"; novigAlerts.js gameName): from Novig's
// games as last read, else from the row itself (a Kalshi or Polymarket row's own game code). '' when neither says.
const nvGameName = (league, row) => NV_ALERTS.gameName(row, (NV_GAMES.get(NV_PY_LEAGUE(league)) || {}).games);
// The same for the Discord button, which can wait: when nothing at hand names the game (the server has
// just restarted and Novig's games have not been read since), they are read first, for eight seconds at most.
async function nvGameNameNow(league, row) {
  const had = nvGameName(league, row);
  if (had) return had;
  const games = await new Promise(done => {
    const t = setTimeout(() => done(null), 8000);
    nvGames(NV_PY_LEAGUE(league), g => { clearTimeout(t); done(g); });
  });
  return NV_ALERTS.gameName(row, games || []);
}
{
  const a = NV_ALERTS.status();
  if (a.enabled && a.auto) console.log(`Novig alerts: on${a.dry ? ' (dry run: nothing is posted)' : a.webhook ? '' : ' but DISCORD_WEBHOOK_URL is not set'}; boards ${a.sports.join(', ')}; sent only while Auto-scan is on`);
  else console.log(`Novig alerts: nothing is sent by itself (ALERTS_AUTO is not on); the page's Discord button posts${a.webhook ? '' : ' once DISCORD_WEBHOOK_URL is set'}`);
}
// POST /api/nba/novig-alert-test — one message marked TEST (the page's button
// for it was taken off 11-19; the route is kept for a check by hand), with the numbers of the best row on the alert boards
// when there is one. GET /api/nba/novig-alerts — the settings in force (never the webhook).
app.get('/api/nba/novig-alerts', (req, res) => { if (nvBetsAuth(req, res)) res.json(NV_ALERTS.status()); });
app.post('/api/nba/novig-alert-test', async (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  let best = null, board = null;
  for (const lg of NV_ALERTS.S.sports) {
    for (const r of ((NV_BOARDS.get(lg + ':0') || {}).rows || new Map()).values()) {
      if ((!r.starts || r.starts > Date.now()) && (!best || r.ev > best.ev)) { best = r; board = lg; }
    }
  }
  try {
    res.json(await NV_ALERTS.test(board, best, best ? await nvGameNameNow(board, best) : ''));
  } catch (e) { res.status(502).json({ error: e.message }); }
});

// Auto-scan: while switched on (the page's Auto-scan button), the server runs
// whole-board passes of NBA, NBA Team, NFL, CBB, CFB and soccer one after another, with or
// without the page open. Still one pass at a time: a pass asked for with
// Fetch runs first and the cycle carries on after it.
// It prices each board's next day of games only (Max, 11-16: today's games;
// 11-17: once today's are gone, the next ones, e.g. the NBA's tomorrow and
// the NFL's Thursday): the games starting before the midnight that follows
// the board's soonest open game, in the time zone of the page that switched
// it on (Eastern if the page sent none). Later games are priced with Fetch.
// Football runs through its main day (Max, 11-19: the NFL's full Sunday, not
// just the Thursday game, and CFB's Saturday): from the soonest open game to
// the end of that Sunday (NFL), when it is at most (CFB ran through Saturday until 12-7; now NV_CYCLE_OPEN)
// NV_CYCLE_REACH days on. A Monday night game is still priced alone.
// Soccer ran through the weekend the same way (Max, 11-19): to the end of
// Sunday, from Thursday on. Since 12-7 it looks 48 hours ahead instead
// (NV_CYCLE_AHEAD).
// Novig's CFB board was off from 11-27 (Max: turn off CFB until I tell you, they aren't very good) to 12-4 (Max: "Let's
// add cfb back too"): in Auto-scan (a sport of its own on Novig), the All tab and its tab again. Then on every book
// (12-4: "Add cfb everywhere and to compare tab"): Kalshi CFB in Auto-scan, Polymarket CFB and ProphetX CFB (NV_CYCLE_MARKETS).
// NHL (Max, 12-4: "Add auto scan"): its props and teammates board on Novig, and Kalshi NHL. NHL Lines stays Fetch only.
// NBA is one board since 12-4: Novig's NBA scan runs every build (nba_builds.py), NBA Team's and Steals + Blocks' among
// them, so NBA Team is no longer a turn of its own.
const NV_CYCLE_BOARDS = ['nba', 'nfl', 'cbb', 'cfb', 'soccer', 'nhl'];
// Auto-scan's sports (Max, 12-3: "turn on auto scan for everything ... whatever i turn on via the main tab. NBA vs
// NFL"): the chips beside the Auto-scan button pick them, and each picked sport's Novig boards, Kalshi tab and
// Polymarket tab are priced over and over. Kalshi and Polymarket are run only when the request that switched it
// on carried the Kalshi passcode, each on its own slot beside Novig's.
const NV_CYCLE_SPORTS = ['nba', 'nfl', 'cbb', 'cfb', 'nhl', 'soccer'];
const NV_CYCLE_SPORT = { nba: 'nba', nbateam: 'nba', nfl: 'nfl', cbb: 'cbb', cfb: 'cfb', nhl: 'nhl', soccer: 'soccer' };
// CFB on every book (Max, 12-4: "Add cfb everywhere and to compare tab"): Kalshi CFB, Fetch only until then, and the
// new Polymarket CFB and ProphetX CFB boards (the Novig CFB board's slips, on each book's college lines).
const NV_CYCLE_MARKETS = { kalshi: { nba: 'kalshinbaall', nfl: 'kalshinflall', cbb: 'kalshicbb', cfb: 'kalshicfb', nhl: 'kalshinhl' },
                           polymarket: { nba: 'kalshipolynbaall', nfl: 'kalshipolynflall', cbb: 'kalshipolycbb', cfb: 'kalshipolycfb' },
                           prophetx: { nba: 'pxnba', nfl: 'pxnfl', cbb: 'pxcbb', cfb: 'pxcfb', nhl: 'pxnhl' } };
// Auto-scan by book (Max, 12-4: "a scanner page where I turn what all 4 are scanning and if it's on auto"): each of the
// four books has its own switch and its own sports, set on the Scanner tab. The sports each can run.
const NV_AUTO_BOOKS = ['novig', 'kalshi', 'polymarket', 'prophetx'];
const NV_AUTO_SPORTS = { novig: NV_CYCLE_SPORTS, kalshi: ['nba', 'nfl', 'cbb', 'cfb', 'nhl'], polymarket: ['nba', 'nfl', 'cbb', 'cfb'], prophetx: ['nba', 'nfl', 'cbb', 'cfb', 'nhl'] };
// The weekly combo allowance of each (Kalshi 5,000, Polymarket US 3,000): Auto-scan starts no Kalshi pass once the
// last 7 days' new combos are within NV_CYCLE_ROOM of it, so Fetch keeps what is left.
// Polymarket (Max, 12-6: its own app's "Quote failed" on a new combo, "That's for sure it"; "Let's stick to 3,000"):
// 3,000 new combos a week, counted from Monday 00:00 UTC as Polymarket counts them (it was 7 days back here). Its
// Auto-scan passes are not stopped near it: they run with NV_POLY_ROOM and price only the slips whose combo they have
// had before, making no new one (scan_polymarket.kept_back), so the boards stay filled and the last 200 are kept for
// Fetch PM and Max's own bets in the app. Once Polymarket says the week's are used, every Polymarket scan pauses new
// combos until Monday (scan_polymarket.pause; nvPolyPaused shows it). POLY_COMBO_CAP sets another allowance.
const NV_COMBO_CAP = { kalshi: 5000, polymarket: Math.max(1, Number(process.env.POLY_COMBO_CAP) || 3000) }, NV_CYCLE_ROOM = { kalshi: 300, polymarket: 200 };
// Until when Polymarket's scans make no new combo (ms; scan_polymarket.pause after Polymarket said the week's are used),
// any key's, or 0.
function nvPolyPaused() {
  if (!NV_SCAN_FILE) return 0;
  const dir = path.dirname(NV_SCAN_FILE);
  let u = 0, names = [];
  try { names = fs.readdirSync(dir).filter(n => /^polymarket_paused(\.[a-z0-9]{6,24})?\.json$/.test(n)); } catch (_) {}
  for (const n of names) { try { u = Math.max(u, Number(JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')).until) * 1000 || 0); } catch (_) {} }
  return u > Date.now() ? u : 0;
}
// Monday 00:00 UTC of this week (ms): where Polymarket's week of new combos starts.
const nvPolyWeek = now => { const d = new Date(now || Date.now()); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - (d.getUTCDay() + 6) % 7); };
const nvCycleBoards = () => (nvAutoOn('novig') ? NV_CYCLE_BOARDS.filter(b => NV_AUTO.books.novig.sports.includes(NV_CYCLE_SPORT[b])) : []);
// The boards of a Kalshi or Polymarket tab (a group's boards, or the one board).
const nvTabBoards = name => NV_KGROUPS[name] || [name];
// New combos made on the account in the last 7 days, read from the scripts' ledgers (note_created in scan_kalshi.py)
// and, for Kalshi, the combos it keeps for reuse (kalshi_combos.json, ticker and when made), read at most every 30 s.
// byAcct: Kalshi's by the account whose key made them ('owner', or a member of the Kalshi group: kalshi_created.<id>.json,
// and the combo cache's third field), each against its own 5,000; kalshi is all of them.
let NV_CREATED = { at: 0, kalshi: null, polymarket: null, byAcct: {}, byPoly: {} };
function nvCreated() {
  const now = Date.now();
  if (now - NV_CREATED.at < 30000 || !NV_SCAN_FILE) return NV_CREATED;
  const fsx = require('fs'), dir = path.dirname(NV_SCAN_FILE), cut7 = now / 1000 - 7 * 86400;
  const read = f => { try { return JSON.parse(fsx.readFileSync(path.join(dir, f), 'utf8')) || {}; } catch (_) { return {}; } };
  const count = book => {
    const seen = new Set(), cut = book === 'polymarket' ? nvPolyWeek(now) / 1000 : cut7;
    for (const [t, at] of Object.entries(read(book + '_created.json'))) if (Number(at) > cut) seen.add(t);
    if (book === 'kalshi') for (const v of Object.values(read('kalshi_combos.json'))) if (Array.isArray(v) && Number(v[1]) > cut7) seen.add(v[0]);
    return seen.size;
  };
  const byAcct = require('./kalshiAccounts').createdByAccount(dir, now), byPoly = require('./kalshiAccounts').createdByAccount(dir, now, 'polymarket', nvPolyWeek(now) / 1000);
  // With no member: the one key's count, as before (its tickers across both files, once each).
  NV_CREATED = { at: now, kalshi: KA.count() ? Object.values(byAcct).reduce((s, n) => s + n, 0) : count('kalshi'), polymarket: KA.count() ? Object.values(byPoly).reduce((s, n) => s + n, 0) : count('polymarket'), byAcct, byPoly };
  return NV_CREATED;
}
const nvBook = name => (nvPoly(name) ? 'polymarket' : 'kalshi');   // NFL Ladder 11-18, out again 11-19 (Max: Fetch only, like NBA Ladder), to leave the time to the NFL's Sunday
const NV_CYCLE_THROUGH = { nfl: 0 };   // board -> the weekday its window runs through (0 = Sunday)
// Boards Auto-scan prices whole, every open game however far off. CFB in bowl season (Max, 12-7: "Don't do just next
// game or whatever. It's bowl season. So open it all the away up"): bowls are spread over a month, not one Saturday. It
// ran through Saturday (NV_CYCLE_THROUGH 6) before.
const NV_CYCLE_OPEN = ['cfb'];
const NV_CYCLE_REACH_DAYS = {}, NV_CYCLE_REACH = 4;
// Boards whose Auto-scan window is a fixed look-ahead, not a day (Max, 12-7: "for soccer, turn on a 48 hour look
// ahead"): every match starting in the next 48 hours. When the soonest open match is further off than that (a quiet
// midweek), the 48 hours run from its start, so the board is never left with nothing, as the day windows do.
const NV_CYCLE_AHEAD = { soccer: 48 * 3600e3 };
// Boards priced in full only from the day before a game (Max, 11-20: Novig's
// NFL limits are too small earlier): a game starting after tomorrow's
// midnight gets its QB 2+ passing TDs + teammate TD slip and nothing else.
// Fetch still prices everything.
const NV_CYCLE_DAY_BEFORE = ['nfl'];
const NV_CYCLE_GAP_MS = 60 * 1000;             // pause between two passes
const NV_CYCLE_REST_MS = 10 * 60 * 1000;       // a board is not asked again sooner than this after its last pass began or ended
// It runs until it is switched off: no time limit and no hours it rests (Max, 11-14).
let NV_CYCLE_ASK = false;   // true while the tick is reading a board's games
// { since, wide, tz, gen, books: { novig|kalshi|polymarket|prophetx: { on, sports } } }. A book keeps its sports while
// it is off. since: when the first book went on (0 while all are off). gen: counts changes, for a tick that waited.
const nvAutoBlank = () => ({ since: 0, wide: false, tz: NV_TZ, gen: 0,
  books: Object.fromEntries(NV_AUTO_BOOKS.map(b => [b, { on: false, sports: NV_AUTO_SPORTS[b].slice() }])) });
let NV_AUTO = null;   // set below, from disk
const nvAutoOn = book => !!(NV_AUTO && NV_AUTO.books[book] && NV_AUTO.books[book].on && NV_AUTO.books[book].sports.length);
const nvAnyAuto = () => NV_AUTO_BOOKS.some(nvAutoOn);
const NV_TZ = 'America/New_York';
const nvTz = tz => { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return String(tz); } catch (_) { return NV_TZ; } };
// The next midnight in that time zone, in ms (an hour out on the two nights the clocks change).
function nvDayEnd(tz, now) {
  const p = {};
  for (const x of new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(now)) p[x.type] = Number(x.value);
  return Math.floor(now / 1000) * 1000 + (86400 - (p.hour * 3600 + p.minute * 60 + p.second)) * 1000;
}
// Where a board's auto-scan pass ends: the midnight after its soonest game's
// day, or after its main day (NV_CYCLE_THROUGH) when that is near enough.
function nvCycleEnd(league, tz, t) {
  if (NV_CYCLE_AHEAD[league]) return t + NV_CYCLE_AHEAD[league];   // t: now, or the soonest match when that is later
  const end = nvDayEnd(tz, t), through = NV_CYCLE_THROUGH[league];
  if (through === undefined) return end;
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }).format(t));
  const on = (through - day + 7) % 7;
  return on <= (NV_CYCLE_REACH_DAYS[league] || NV_CYCLE_REACH) ? end + on * 86400000 : end;
}
// Kept on disk beside the boards, so a redeploy or restart doesn't switch
// auto-scan off (where that directory is a volume; elsewhere it is lost with
// the disk, as the boards are).
const NV_CYCLE_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'novig_cycle.json') : null;
function nvSaveCycle() {
  NV_AUTO.gen++;
  if (!nvAnyAuto()) NV_AUTO.since = 0; else if (!NV_AUTO.since) NV_AUTO.since = Date.now();
  if (NV_CYCLE_FILE) require('fs').writeFile(NV_CYCLE_FILE, JSON.stringify(NV_AUTO), () => {});
}
NV_AUTO = nvAutoBlank();
try {
  const c = JSON.parse(require('fs').readFileSync(NV_CYCLE_FILE, 'utf8')) || {};
  const pick = (book, list) => (Array.isArray(list) ? NV_AUTO_SPORTS[book].filter(x => list.includes(x)) : NV_AUTO_SPORTS[book].slice());
  Object.assign(NV_AUTO, { since: Number(c.since) || 0, wide: !!c.wide, tz: nvTz(c.tz || NV_TZ) });
  if (c.books) {
    for (const b of NV_AUTO_BOOKS) if (c.books[b]) NV_AUTO.books[b] = { on: !!c.books[b].on, sports: pick(b, c.books[b].sports) };
  } else if (Number(c.since) > 0) {
    // the file from before the books had their own switches: Novig on, Kalshi and Polymarket with it if they were
    for (const b of ['novig', 'kalshi', 'polymarket']) NV_AUTO.books[b] = { on: b === 'novig' || !!c.markets, sports: pick(b, c.sports) };
  }
  if (nvAnyAuto()) console.log('Novig auto-scan: still on from before the restart (' + NV_AUTO_BOOKS.filter(nvAutoOn).join(', ') + ')');
} catch (_) { /* it was off */ }
// The Auto-scan button is the only thing that starts passes by itself (Max,
// 11-20). The alert job used to keep its boards priced with Auto-scan off
// (11-19): the page showed boards scanning with the button off, and those
// passes asked Novig for the slips Max was about to build in the app. Alerts
// go out only while Auto-scan is on (nvAlert).
// A pass Compare's Fetch stopped, to start again once Compare's pass on that book is done (Max, 12-4: "if I hit fetch
// nba, I want all 4 to stop what they are doing and do nba, then go back to what they were doing"). By book, the most
// recently stopped first: { group, wide, auto } (a Kalshi or Polymarket tab) or { args } (startNovigScan's), with key.
const NV_RESUME = { novig: [], kalshi: [], polymarket: [], prophetx: [] };
// The book whose slot a board's pass runs on, and that slot's run.
const nvSlotOf = league => (nvPx(league) ? 'prophetx' : nvPoly(league) ? 'polymarket' : nvKalshi(league) ? 'kalshi' : 'novig');
const nvSlotRun = book => (book === 'novig' ? NV_RUN : book === 'kalshi' ? NV_KRUN : book === 'polymarket' ? NV_PRUN : NV_XRUN);
// What Auto-scan runs of that book: Novig's boards, or the others' tabs.
const nvAutoRuns = book => (book === 'novig' ? nvCycleBoards() : nvCycleTabs(book));
function nvStash(book, R) {
  if (!R) return;
  const e = R.group ? { group: R.group, wide: R.wide, auto: R.auto, key: R.key, who: R.who || null } : R.args ? { args: R.args, auto: R.auto, key: R.key } : null;
  if (!e) return;
  NV_RESUME[book] = [e].concat(NV_RESUME[book].filter(x => x.key !== e.key));
}
// Starts the passes waiting to be resumed, on each book whose slot is free. One that Auto-scan began is dropped if
// Auto-scan no longer runs that board.
function nvResume() {
  for (const book of NV_AUTO_BOOKS) {
    while (NV_RESUME[book].length && !nvSlotRun(book)) {
      const e = NV_RESUME[book].shift();
      if (e.auto && !nvAutoRuns(book).includes(e.key.split(':')[0])) continue;
      if (e.group) startKalshiGroup(e.group, e.wide, e.auto, e.who);   // (who: whose Fetch it was, in a Kalshi group)
      else startNovigScan(...e.args);
      const R = nvSlotRun(book);
      if (R) R.resumed = true;
    }
  }
}
// After a change of what Auto-scan runs: a pass it began on a board it no longer runs is stopped, and not resumed.
function nvAutoPrune() {
  for (const book of NV_AUTO_BOOKS) {
    const R = nvSlotRun(book), runs = nvAutoRuns(book);
    if (R && R.auto && !runs.includes(R.key.split(':')[0])) R.stop();
    NV_RESUME[book] = NV_RESUME[book].filter(e => !e.auto || runs.includes(e.key.split(':')[0]));
  }
}
// When a board's last Auto-scan turn began or ended (ms): its pass started, finished or stopped, or it was found with no games.
const nvCycleLast = B => Math.max(B.started || 0, B.finished || 0, B.stopped || 0, B.idle || 0);
function nvCycleTick(first) {
  nvResume();
  if (!nvAnyAuto()) return;
  const C = NV_AUTO, gen = C.gen;
  const boards = nvCycleBoards();
  nvOutRefresh();   // the injury report, kept current while auto-scan runs
  nvCycleMarkets();
  if (!boards.length) return;
  const now = Date.now();
  if (NV_RUN || NV_CYCLE_ASK || NV_RESUME.novig.length || (!first && now - NV_LAST_END < NV_CYCLE_GAP_MS)) return;
  // The board that has gone longest without a pass goes first (Max, 12-3: "Cbb skipped?"). It used to be the next in
  // a fixed order (NBA, NBA Team, NFL, CBB, soccer), which a restart put back at NBA: on a day of deploys every few minutes the cycle priced
  // NBA, NBA Team and NFL over and over and CBB (7 h) and soccer (4 h) never came up.
  const due = boards.map(league => ({ league, B: nvBoard(`${league}:${C.wide ? 1 : 0}`) }))
    .map(x => Object.assign(x, { last: nvCycleLast(x.B) })).filter(x => now - x.last >= NV_CYCLE_REST_MS)
    .sort((a, b) => a.last - b.last);
  if (!due.length) return;
  const { league, B } = due[0];
  NV_CYCLE_ASK = true;
  nvGames(NV_PY_LEAGUE(league), games => {
    NV_CYCLE_ASK = false;
    if (C.gen !== gen || NV_RUN || NV_RESUME.novig.length) return;
    // No open game at all: the board rests like one just priced. Novig not
    // read: today's games, as before.
    if (games && !games.length) { B.idle = Date.now(); return; }
    const first = games ? games.find(g => g.starts > Date.now()) || games[0] : null;
    startNovigScan(league, C.wide, [], true, NV_CYCLE_OPEN.includes(league) ? 0 : nvCycleEnd(league, C.tz, Math.max(Date.now(), first ? first.starts : 0)),
      NV_CYCLE_DAY_BEFORE.includes(league) ? nvDayEnd(C.tz, Date.now()) + 86400000 : 0);
  });
}
setInterval(nvCycleTick, 15000).unref();
// When a Kalshi or Polymarket tab is next due under Auto-scan (ms from now; 0: now or running), its last pass's
// end, and why it is held (the week's combos).
function nvTabDue(name, wide) {
  let last = 0, ended = 0;
  for (const l of nvTabBoards(name)) { const B = NV_BOARDS.get(`${l}:${wide ? 1 : 0}`) || {}; last = Math.max(last, B.started || 0, B.finished || 0, B.stopped || 0); ended = Math.max(ended, B.finished || 0, B.stopped || 0); }
  return { last: ended, due: last + nvTabRest(name) - Date.now() };
}
// How long a tab rests between Auto-scan passes. Kalshi's, when Auto-scan would split it between two or more pooled keys:
// three minutes (Max, 12-4: "is there a reason to ever stop scanning?"). A repeat pass reuses the combos already made
// (0-6 new a pass in the logs), and its asks are spread over the keys. Everything else, and Kalshi on one key: ten.
const NV_CYCLE_REST_POOLED_MS = 3 * 60 * 1000;
const nvTabRest = name => (nvKalshi(name) && !nvPoly(name) && KA.count() && nvPassAccts('kalshi', NV_CYCLE_ROOM.kalshi).length >= 2 ? NV_CYCLE_REST_POOLED_MS : NV_CYCLE_REST_MS);
// A Kalshi or Polymarket tab's header line: the account's new combos this week against its allowance, when the tab
// was last priced, and when Auto-scan prices it next (auto: null when Auto-scan doesn't run it).
// With a Kalshi group (acct: the caller): the pool's keys together (created / cap across keys), the caller's own
// key's week (mine), and whose key the next pass runs on (next).
function nvTabState(name, wide, acct) {
  const book = nvBook(name), d = nvTabDue(name, wide), on = nvCycleTabs(book).includes(name) && NV_AUTO.wide === !!wide;
  const t = { book, created: nvCreated()[book], cap: NV_COMBO_CAP[book], last: d.last,
              auto: on ? { in: kRun(name) ? 0 : Math.max(0, d.due), held: nvCycleHeld(book) } : null };
  if (KA.enabled) t.group = true;   // the page's Group link (the owner's invites, before anyone has joined)
  if (KA.count() && NV_COMBO_CAP[book]) {
    const cap = NV_COMBO_CAP[book], by = book === 'polymarket' ? nvCreated().byPoly : nvCreated().byAcct;
    const pool = KA.pool(book === 'polymarket' ? nvPolyKeyed() : nvOwnerPooled(), book), next = nvPassAccts(book, 1);
    Object.assign(t, { created: pool.reduce((s, a) => s + (by[a.id] || 0), 0), cap: cap * pool.length, keys: pool.length,
                       mine: acct && pool.some(a => a.id === acct.id) ? { created: by[acct.id] || 0, cap } : null,
                       split: next.map(a => a.name) });   // the keys the next pass is split between
  }
  return t;
}
// Auto-scan holds a book's passes near the week's limit: with a Kalshi group, until a pooled key has NV_CYCLE_ROOM left.
const nvCycleHeld = book => {
  if (!NV_COMBO_CAP[book] || book === 'polymarket') return false;   // (Polymarket's passes hold back new combos themselves)
  if (KA.count()) return !nvPassAccts(book, NV_CYCLE_ROOM[book]).length;
  const n = nvCreated()[book]; return n != null && n >= NV_COMBO_CAP[book] - NV_CYCLE_ROOM[book];
};
// The tabs Auto-scan runs on Kalshi, Polymarket and ProphetX, in the order of the book's sports.
const nvCycleTabs = book => (book !== 'novig' && nvAutoOn(book) ? NV_AUTO.books[book].sports.map(sp => NV_CYCLE_MARKETS[book][sp]).filter(Boolean) : []);
// Kalshi and Polymarket under Auto-scan: on each slot, when nothing runs there, the tab of the picked sports that has
// rested longest past its ten minutes. Its pass is the one Fetch starts (the whole tab), marked auto so switching
// Auto-scan off stops it.
function nvCycleMarkets() {
  const C = NV_AUTO;
  for (const book of ['kalshi', 'polymarket', 'prophetx']) {
    const tabs = nvCycleTabs(book);
    if (!tabs.length || kRun(tabs[0]) || nvCycleHeld(book) || NV_RESUME[book].length) continue;
    if (book === 'kalshi' && NV_KQUEUE.length) continue;
    const pick = tabs.map(t => ({ t, d: nvTabDue(t, C.wide).due })).filter(x => x.d <= 0).sort((a, b) => a.d - b.d)[0];
    if (!pick) continue;
    // on the pooled key with the most of its week left (a Kalshi group), the owner's otherwise
    // (a Kalshi group: split between every pooled key with Auto-scan's room left; one of them for a single board)
    let accts = book === 'prophetx' ? [] : nvPassAccts(book, NV_CYCLE_ROOM[book]);
    if (book === 'polymarket' && !accts.length) accts = nvPassAccts(book, -Infinity);   // every key near its week: they still price the combos they have
    const who = book === 'prophetx' ? null : { accts, acct: accts[0], by: null };   // (ProphetX asks with no key)
    if (NV_KGROUPS[pick.t] || nvKalshi(pick.t)) startKalshiGroup(pick.t, C.wide, true, who);   // (a single Kalshi or Polymarket board is split between the keys too)
    else startNovigScan(pick.t, C.wide, [], true, 0, 0, false, who);
  }
}
// next: the board the cycle will price next and how long until then (ms; 0
// while a pass runs). Between rounds every board can be inside its ten
// minutes' rest, and the page said "next: NBA" with nothing to show it was waiting.
function nvCycleState() {
  if (!nvAnyAuto()) return { on: false, boards: NV_CYCLE_BOARDS, sports: NV_CYCLE_SPORTS, all: NV_CYCLE_SPORTS };
  const now = Date.now(), CB = nvCycleBoards(), A = NV_AUTO;
  // the tick takes the board that has waited longest, which is also the one due soonest
  let next = CB[0], wait = Infinity, oldest = Infinity;
  for (const league of CB) {
    const last = nvCycleLast(NV_BOARDS.get(`${league}:${A.wide ? 1 : 0}`) || {});
    if (last < oldest) { oldest = last; next = league; }
  }
  if (CB.length) wait = Math.max(oldest + NV_CYCLE_REST_MS, NV_LAST_END + NV_CYCLE_GAP_MS) - now;
  // sports: Novig's while it runs (the chips beside a scanner tab's Auto-scan button), else every sport a book runs
  const sports = nvAutoOn('novig') ? A.books.novig.sports : NV_CYCLE_SPORTS.filter(sp => NV_AUTO_BOOKS.some(b => nvAutoOn(b) && A.books[b].sports.includes(sp)));
  return { on: true, wide: A.wide, tz: A.tz, boards: CB, next, wait: NV_RUN ? 0 : Math.max(0, wait), since: A.since,
           sports, all: NV_CYCLE_SPORTS, markets: nvAutoOn('kalshi') || nvAutoOn('polymarket'),
           tabs: nvCycleTabs('kalshi').concat(nvCycleTabs('polymarket'), nvCycleTabs('prophetx')) };
}

// GET /api/nba/novig-scan?league=nba|ladder|nbateam|nfl|nflladder|nhl|nhllines|soccer|cfb|cbb[&wide=1][&now=1][&stop=1][&events=id,id] — that
// board's last pass (or the one running), and what else is running.
// ladder and nflladder: with the Kalshi passcode on the request (X-Kalshi-Key), a pass started here also asks Kalshi for each slip.
// stop=1 ends the pass that is running, whichever board it is on; with now=1
// this board's pass then starts in its place.
// Private: the scanner answers only to the passcode in NOVIG_SCAN_KEY (sent
// as X-Scan-Key; the page asks for it once and keeps it on that device).
// With no NOVIG_SCAN_KEY set, the scanner is off for everyone.
const NV_SCAN_KEY = (process.env.NOVIG_SCAN_KEY || '').trim();
// The Kalshi boards' own passcode: KALSHI_TAB_KEY on the server. It stands in front of the Bet
// button, so there is no built-in one (it was 'yyy' until 11-23, readable in this file): with
// none set, one under 8 characters, or the scanner's own, the Kalshi boards are off for everyone.
const NV_KALSHI_KEY = (process.env.KALSHI_TAB_KEY || '').trim();
const NV_KALSHI_ON = NV_KALSHI_KEY.length >= 8 && NV_KALSHI_KEY !== NV_SCAN_KEY;
if (!NV_KALSHI_ON) console.log('[kalshi] boards off: ' + (NV_KALSHI_KEY ? 'KALSHI_TAB_KEY must be 8 characters or more and not the scanner\'s passcode' : 'no KALSHI_TAB_KEY set'));
// The Kalshi group (Max, 12-4: "a group of us are all using the tool. We must share scans"; docs/kalshi_group_plan.md).
// Each member has a Kalshi passcode of their own and their own Kalshi key (kalshiAccounts.js): a Kalshi pass runs on
// the pooled key with the most of its week left, and a bet, the positions and the API tier use the
// caller's own key. KALSHI_TAB_KEY is the owner, with the server's own key. With no member, nothing changes.
// KALSHI_VAULT_KEY (16+ characters) encrypts the members' keys; without it there is no group.
const KA = require('./kalshiAccounts').create({ dir: NV_SCAN_FILE ? path.dirname(NV_SCAN_FILE) : null, vaultKey: process.env.KALSHI_VAULT_KEY,
  ownerPass: NV_KALSHI_KEY, scanPass: NV_SCAN_KEY, ownerName: (process.env.KALSHI_OWNER_NAME || 'Owner').trim(), ownerKeyId: process.env.KALSHI_KEY_ID || '',
  ownerPolyKeyId: process.env.POLYMARKET_KEY_ID || '', ownerPolyKeyed: !!(process.env.POLYMARKET_KEY_ID && process.env.POLYMARKET_SECRET_KEY),
  // The owner's second Kalshi account (Max, 12-6: "a button that says Wife at the top ... Just Kalshi. I don't want to
  // ever scan with it"): only /api/nba/kalshi-bet uses its key, when the owner's press names it (X-Kalshi-As).
  alt: { keyId: process.env.KALSHI_WIFE_KEY_ID, pem: process.env.KALSHI_WIFE_PRIVATE_KEY, name: process.env.KALSHI_WIFE_NAME } });
if (KA.alt) console.log('[kalshi] second account for the Bet button: ' + KA.alt.name);
console.log(`[kalshi] group: ${KA.enabled ? 'on' : 'off, ' + KA.vaultWhy}; ${KA.count()} member(s)`);
const nvOwnerKeyed = () => !!((process.env.KALSHI_KEY_ID || '').trim() && (process.env.KALSHI_PRIVATE_KEY || '').trim());
// Is the owner's Kalshi key one the scans run on? Not once the owner has taken it out of the pool on the Group page
// (Max, 12-6: "Turn my scans off too. Just use the ones that have been added"; "For Kalshi"): the passes and the
// price asks then run on the members' pooled keys. It stays in while no member's key is in the pool, so the boards
// are never left with no key at all. Polymarket's pool is not changed by it.
const nvOwnerPooled = () => nvOwnerKeyed() && (KA.ownerPool() || !KA.pool(false, 'kalshi').length);
// A child process asking Kalshi as this account: its environment (the owner's is the server's own), or null when a
// member's key can't be read.
const nvAcctEnv = (acct, extra) => { const e = KA.env(acct || KA.owner); return e ? Object.assign(e, extra || {}) : null; };
// The key a Kalshi pass runs on: the pool's with the most of its week left (room: what it must have left, for
// Auto-scan). The owner's when there is no member.
const nvPassAcct = (room, book) => (!KA.count() ? KA.owner : book === 'polymarket'
  ? KA.pick(nvCreated().byPoly, NV_COMBO_CAP.polymarket, nvPolyKeyed(), room || 0, 'polymarket')
  : KA.pick(nvCreated().byAcct, NV_COMBO_CAP.kalshi, nvOwnerPooled(), room || 0));
// The keys a price-only ask runs on (a row's ↻, Fetch all 4 books, rescans, the Pikkit button's ↻; Max, 12-4: "why
// can't fetch all 4 books use everyone's keys?"): nothing is bought, so any key gives the same price. Kalshi's from
// the pooled key with the most of its week left, Polymarket's from the pooled Polymarket key with the most left (a
// combo any key made is never made again). acct: the caller, when the pool has none. With no member: the owner's.
// { env, k, p } (k, p: the accounts asked; p null when no key of the group has Polymarket), or null (no key reads).
function nvPriceEnv(acct) {
  if (!KA.count()) return { env: nvAcctEnv(KA.owner), k: KA.owner, p: nvPolyKeyed() ? KA.owner : null };
  const k = nvPassAcct(0, 'kalshi') || acct || KA.owner, p = nvPassAcct(0, 'polymarket') || (KA.hasPoly(acct) ? acct : null);
  const env = nvAcctEnv(k);
  if (!env) return null;
  const pe = p ? nvAcctEnv(p) : null;
  if (pe && pe.POLYMARKET_KEY_ID) Object.assign(env, { POLYMARKET_KEY_ID: pe.POLYMARKET_KEY_ID, POLYMARKET_SECRET_KEY: pe.POLYMARKET_SECRET_KEY });
  else { delete env.POLYMARKET_KEY_ID; delete env.POLYMARKET_SECRET_KEY; }
  return { env, k, p: pe ? p : null };
}
// Every pooled key of a book with at least `room` of its week left, the most left first: the keys a group tab's pass
// is split between. The owner's alone when there is no member.
const nvPassAccts = (book, room) => (!KA.count() ? [KA.owner] : book === 'polymarket'
  ? KA.pickAll(nvCreated().byPoly, NV_COMBO_CAP.polymarket, nvPolyKeyed(), room || 0, 'polymarket')
  : KA.pickAll(nvCreated().byAcct, NV_COMBO_CAP.kalshi, nvOwnerPooled(), room || 0));
// May this caller stop this pass? Anyone, as before, when there is no member; else the one who started it, or the owner.
const nvMayStop = (R, acct) => !KA.count() || !R || !R.own || (!!acct && (acct.owner || (!!R.by && R.by === acct.id)));
// Wrong passcodes are counted per caller address and per passcode: after 5 in 15 minutes that
// address is refused for 15 minutes, right passcode or not (429). A request with no passcode
// on it is not a guess. The 0.8 s wait on a wrong answer stays.
const NV_GUESS = new Map(), NV_GUESS_MAX = 5, NV_GUESS_MS = 15 * 60 * 1000;   // 'scan:ip' -> { n, since, until }
const nvSame = (a, b) => { const h = x => require('crypto').createHash('sha256').update(String(x)).digest(); return require('crypto').timingSafeEqual(h(a), h(b)); };
// { ok: true } or { ok: false, code, body, slow } for the scanner's passcode ('scan') or the Kalshi one ('kalshi').
function nvCheck(req, kind, quiet, header) {   // quiet: a wrong passcode is refused but not counted (a request that had no need of it)
  const want = kind === 'kalshi' ? NV_KALSHI_KEY : NV_SCAN_KEY, got = String(req.get(header || (kind === 'kalshi' ? 'X-Kalshi-Key' : 'X-Scan-Key')) || '');
  const no = kind === 'kalshi' ? { code: 423, body: { error: 'locked' } } : { code: 403, body: { error: 'wrong passcode' } };
  if (kind === 'kalshi' && !NV_KALSHI_ON) return { ok: false, code: 423, body: { error: 'the Kalshi boards are off on the server (no KALSHI_TAB_KEY set)', off: true } };
  const k = kind + ':' + (req.ip || ''), now = Date.now(), g = NV_GUESS.get(k);
  if (g && g.until > now) return { ok: false, code: 429, body: { error: 'too many wrong passcodes: try again in ' + Math.ceil((g.until - now) / 60000) + ' min', kind, wait: g.until - now } };
  if (!got) return Object.assign({ ok: false }, no);
  if (nvSame(got, want)) { NV_GUESS.delete(k); return { ok: true, acct: kind === 'kalshi' ? KA.owner : null }; }
  if (kind === 'kalshi') { const m = KA.identify(got); if (m) { NV_GUESS.delete(k); return { ok: true, acct: m }; } }   // a member of the group
  if (quiet) return Object.assign({ ok: false }, no);
  const n = g && now - g.since < NV_GUESS_MS ? g : { n: 0, since: now, until: 0 };
  if (++n.n >= NV_GUESS_MAX) { n.until = now + NV_GUESS_MS; n.n = 0; n.since = now; console.log('[passcode] ' + kind + ': ' + NV_GUESS_MAX + ' wrong from ' + req.ip + ', refused for 15 min'); }
  if (NV_GUESS.size > 5000) for (const [x, v] of NV_GUESS) if (v.until < now && now - v.since > NV_GUESS_MS) NV_GUESS.delete(x);
  NV_GUESS.set(k, n);
  return Object.assign({ ok: false, slow: true }, no);
}
const nvDeny = (res, c) => { const go = () => res.status(c.code).json(c.body); if (c.slow) setTimeout(go, 800); else go(); return false; };
// The caller's account ({ id, name, owner }) behind the Kalshi passcode, or false (refused).
const nvKalshiAuth = (req, res) => { const c = nvCheck(req, 'kalshi'); return c.ok ? c.acct : nvDeny(res, c); };
// The same, for what only the owner's account does (bet history, Pikkit, Polymarket bets): a member is refused.
const nvOwnerAuth = (req, res) => {
  const a = nvKalshiAuth(req, res);
  if (!a || a.owner) return a;
  res.status(403).json({ error: 'Only the owner can use this: it runs on the owner\'s own account.', owner: false });
  return false;
};
// What a board's answer says for the Kalshi group (only with a member; nothing otherwise, so the page is as before):
//   me    the caller ({ id, name, owner })
//   pass  the tab's last pass: when it started, who pressed Fetch (by, byName; none for Auto-scan) and whose key it ran on
//   run   the pass running on this tab's slot: who started it, and whether the caller may stop it
//   stopRefused / ownerOnly  a Stop or a Fetch this request asked for and didn't get, and why
function nvGroupBits(keys, R, acct, stopRefused, ownerOnly) {
  if (!KA.count() || !acct) return {};
  let P = null;
  for (const k of keys) { const B = NV_BOARDS.get(k); if (B && B.started && (!P || B.started > P.started)) P = { started: B.started, p: B.pass || {} }; }
  const out = { me: { id: acct.id, name: acct.owner ? KA.owner.name : acct.name, owner: !!acct.owner } };
  if (P) out.pass = { started: P.started, by: P.p.by || null, byName: KA.nameOf(P.p.by) || null, auto: !!P.p.auto, via: P.p.via || null,
                      viaName: (P.p.vias || (P.p.via ? [P.p.via] : [])).map(KA.nameOf).filter(Boolean).join(', ') || null };
  if (R && keys.some(k => R.key === k || (R.keys || []).includes(k))) out.run = { by: R.by || null, byName: KA.nameOf(R.by) || (R.auto ? 'Auto-scan' : null), auto: !!R.auto, canStop: nvMayStop(R, acct) };
  else if (R) out.run = { other: true, byName: KA.nameOf(R.by) || (R.auto ? 'Auto-scan' : null), canStop: nvMayStop(R, acct) };
  if (stopRefused) out.stopRefused = stopRefused;
  if (ownerOnly) out.ownerOnly = ownerOnly;
  return out;
}
app.get('/api/nba/novig-scan', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!NV_SCAN_KEY) return res.status(503).json({ error: 'scanner off' });
  const sc = nvCheck(req, 'scan');
  if (!sc.ok) return nvDeny(res, sc);
  const wide = req.query.wide === '1';
  const league = NV_LEAGUES.includes(req.query.league) ? req.query.league : 'nba';
  const now = Date.now();
  // The Kalshi board asks with the owner's own Kalshi key, so it has a second
  // passcode (X-Kalshi-Key). Without it the board can't be read or started,
  // its rows stay off the All tab, and a pass on it shows as no board's.
  // On a plain Novig board the Kalshi passcode opens nothing, so a wrong one there is not counted as a guess:
  // a device holding an old Kalshi passcode was locked out by its own polls. Everywhere it does open
  // something (a Kalshi, Ladder or group board, the All tab) a wrong one counts, as before.
  const kNeeded = nvKalshi(league) || nvKGated(league) || req.query.league === 'all' || Object.prototype.hasOwnProperty.call(NV_KGROUPS, req.query.league);
  const kc = nvCheck(req, 'kalshi', !kNeeded), kalshiOk = kc.ok, acct = kc.ok ? kc.acct : null;
  if (nvKalshi(league) && !kalshiOk) return nvDeny(res, kc);
  // The other books' prices on a row (row.books) are behind the Kalshi passcode, as their boards are. The Novig
  // page holds it without opening those boards and sends it as X-Kalshi-Peek, for the prices alone: the All tab
  // there keeps to the Novig boards. A wrong one is counted as any wrong Kalshi passcode is, and the answer says
  // so (peek: false) for the page to stop sending it.
  const peek = !kalshiOk && req.get('X-Kalshi-Peek') ? nvCheck(req, 'kalshi', false, 'X-Kalshi-Peek').ok : null;
  const booksAll = kalshiOk || peek === true;
  // The Ladder boards are behind the Kalshi passcode too (Max, 11-27: make it hidden behind the Kalshi PW).
  if (nvKGated(league) && !kalshiOk) return nvDeny(res, kc);
  // A Kalshi board looks at the Kalshi slot, a Polymarket board at Polymarket's, ProphetX NBA at its own, every other board at Novig's.
  // league=kalshinbaall or kalshinflall: the Kalshi NBA or NFL tab, its boards as one list with one Fetch.
  const group = Object.prototype.hasOwnProperty.call(NV_KGROUPS, req.query.league) ? NV_KGROUPS[req.query.league] : null;
  if (group && !kalshiOk) return nvDeny(res, kc);
  let RUN = group ? kRun(req.query.league) : nvOwnSlot(league) && req.query.league !== 'all' ? kRun(league) : NV_RUN;
  const busyName = () => (RUN ? RUN.key.split(':')[0] : null);
  // One pass at a time (Novig's limit is per IP), and only when asked.
  // With a Kalshi group, only the member who started a pass, or the owner, stops it (kshock, 12-4: someone else's
  // Fetch shouldn't pull the list out from under you); anyone else's Stop is not done, and the answer says whose it is.
  let stopRefused = null;
  if (req.query.stop === '1' && RUN && !nvMayStop(RUN, acct)) { stopRefused = KA.nameOf(RUN.by) || 'Auto-scan'; req.query.now = '0'; }
  else if (req.query.stop === '1' && RUN) { RUN.stop(); RUN = null; }   // (null: "Stop X and fetch" starts its pass in this same request)
  // A Polymarket pass runs on the group's Polymarket keys: a member Fetches there once they have added one of their own.
  let ownerOnly = null;
  if (req.query.now === '1' && nvPoly(req.query.league) && acct && !acct.owner && !KA.hasPoly(acct)) { ownerOnly = 'Polymarket scans run on the group\'s Polymarket keys: add your own Polymarket key on the Group page to Fetch here.'; req.query.now = '0'; }
  nvOutRefresh();
  // league=all[&min=EV%]: the page's All tab. Every board's rows at that EV
  // or better whose game hasn't started, each tagged with its board, and
  // where each board's last pass stands. Never starts a pass.
  if (req.query.league === 'all' || group) {
    // A Kalshi NBA or NFL tab does start passes: all its boards, queued. It waits for a pass on
    // another Kalshi board unless that one was stopped just above.
    // Every board in it is emptied at the press, not when its turn comes (Max, 11-27: old ones
    // don't go away when you hit Fetch): the list holds only what this Fetch has priced.
    if (group && req.query.now === '1' && !kRun(req.query.league)) {
      for (const league of group) { const B = nvBoard(`${league}:${wide ? 1 : 0}`); nvPassClear(`${league}:${wide ? 1 : 0}`, B); }
      nvSaveBoards();
      startKalshiGroup(req.query.league, wide, false, { by: acct && KA.count() ? acct : null });   // one pass over all of them, player by player (it was one board after another)
    }
    const floor = Number.isFinite(parseFloat(req.query.min)) ? parseFloat(req.query.min) / 100 : 0;
    const boards = [], rows = [];
    let out = 0;
    for (const league of group || NV_ALL_BOARDS) {
      if (nvKalshi(league) && !kalshiOk) continue;
      const k = `${league}:${wide ? 1 : 0}`, B = NV_BOARDS.get(k) || {};
      let priced = 0;
      for (const r of (B.rows ? B.rows.values() : [])) {
        if (r.starts && r.starts <= now) continue;
        if (nvLong(league, r)) continue;
        if (nvOut(league, r)) { out++; continue; }
        priced++;
        if (r.ev >= floor) rows.push(Object.assign({}, nvServe(league, r, booksAll), { board: league }));
      }
      const R = nvOwnSlot(league) ? kRun(league) : NV_RUN;
      boards.push({ league, scanning: !!R && (R.key === k || (R.keys || []).includes(k)), started: B.started || 0, finished: B.finished || 0,
                    stopped: B.stopped || 0, total: B.total || 0, done: B.done || 0, error: B.error || null, priced,
                    queued: !!group && NV_KQUEUE.some(q => q.league === league && q.wide === wide) });
    }
    if (group) {
      const mine = boards.some(b => b.scanning || b.queued);
      return res.json({ now, league: req.query.league, wide, klimit: nvPoly(req.query.league) ? null : NV_KLIMIT, scanning: mine, tab: nvTabState(req.query.league, wide, acct), busy: kRun(req.query.league) && !mine ? kRun(req.query.league).key.split(':')[0] : null,
                        boards, rows, out, cycle: nvCycleState(), late: nvLateNow(), ...nvGroupBits(group.map(l => `${l}:${wide ? 1 : 0}`), kRun(req.query.league), acct, stopRefused, ownerOnly) });
    }
    return res.json({ now, league: 'all', wide, scanning: false, busy: busyName(),
                      boards, rows, out, cycle: nvCycleState(), late: nvLateNow(), ...(peek === null ? {} : { peek }) });
  }
  // events=id,id: only those games (the page's game picker).
  const events = String(req.query.events || '').split(',').filter(x => /^[0-9a-f-]{16,40}$/i.test(x)).slice(0, 40);
  const key = `${league}:${wide ? 1 : 0}`, B = nvBoard(key);
  const other = events.join() !== (B.events || []).join();   // other games than the last pass: no minute's wait
  const ladder = NV_LADDERS.includes(league);
  // (the NBA scan on Kalshi and Polymarket starts on every press, as their NBA tabs did when they were groups of boards)
  if (req.query.now === '1' && !RUN && (B.stopped || other || NV_ONE_NBA.includes(league) || now - Math.max(B.finished, B.started) > NV_SCAN_NOW_MS)) {
    // A Kalshi or Polymarket board (Kalshi CBB, NHL, ...) is split between the group's pooled keys, as a group tab is.
    if (nvKalshi(league) && !events.length) startKalshiGroup(league, wide, false, { by: acct && KA.count() ? acct : null });
    else startNovigScan(league, wide, events, false, 0, 0, ladder && kalshiOk, { by: acct && KA.count() ? acct : null });
  }
  // read again: the pass this request has just started is running (the page drops its Fetch on "scanning")
  if (!group && req.query.league !== 'all') RUN = nvOwnSlot(league) ? kRun(league) : NV_RUN;
  const mine = !!RUN && (RUN.key === key || (RUN.keys || []).includes(key));
  const shown = [...B.rows.values()].filter(r => !nvLong(league, r) && !nvOut(league, r)).map(r => nvServe(league, r, booksAll));
  res.json({
    now, league, wide, scanning: mine, busy: RUN && !mine ? busyName() : null,
    started: B.started, finished: B.finished, stopped: B.stopped || 0, total: B.total, done: B.done, players: B.players, data: B.data,
    seconds: B.seconds, error: B.error, books: B.books || null, builds: B.builds && B.builds.at === B.started ? B.builds.counts : null, events: B.events || [], before: B.before || 0, rows: shown,
    out: B.rows.size - shown.length, cycle: nvCycleState(), late: nvLateNow(), why: B.why || {}, ...(peek === null ? {} : { peek }),
    ...(nvKalshi(league) && !nvPoly(league) ? { klimit: NV_KLIMIT } : {}),
    ...(nvKalshi(league) ? { tab: nvTabState(league, wide, acct) } : {}),
    ...(kalshiOk ? nvGroupBits([key], RUN, acct, stopRefused, ownerOnly) : {}),
    // A Ladder board: did its last pass ask Kalshi too, and why not if it could not.
    ...(ladder ? { kalshi: !!B.kalshi, knote: B.knote || null } : {}),
  });
});
// The Compare board (Max, 12-3: "an aggregate board where all of them feed to ... 4 columns, highlights the best
// ... a button that starts the scan for all of them"). One sport's slips from every book's boards: Novig's, Kalshi's,
// Polymarket's and ProphetX's. A slip on several boards (the same legs: nvSigs) is one line, with each book's last
// price for it, from its own board's row or from the price kept for those legs (NV_XB: a Fetch PM, another board's
// pass). Only slips some book has priced are listed (Max, 12-3: "just list the ones that fetched"); a book with no
// price for them is a dash until Fetch PM on the slip asks it. now=1 starts all four books' passes at once, each in
// its own slot (Novig's, Kalshi's, Polymarket's, ProphetX's); stop=1 stops them.
// CBB and NHL (Max, 12-4: "on compare page, let's add CBB and NHL. We have 3-4 members now so can have more scans"): a
// book with no board for the sport is null, and is left out of the page's columns and of the Fetch (ProphetX has no
// CBB; Polymarket no NHL). NHL's Novig board is its props and teammates (the NHL Lines board is left out: Kalshi
// NHL is linemates' pairs).
const NV_BEST = {
  // NBA: each book's one NBA scan, every build in it (nba_builds.py, 12-4). NBA Team's board was listed beside Novig's
  // NBA until then (its builds are in NBA's now).
  nba: { novig: ['nba'], kalshi: 'kalshinbaall', polymarket: 'kalshipolynbaall', prophetx: 'pxnba' },
  nfl: { novig: ['nfl'], kalshi: 'kalshinflall', polymarket: 'kalshipolynflall', prophetx: 'pxnfl' },
  // ProphetX CBB (Max, 12-5: "Add px for cbb. Same scans"): the Novig CBB board's slips on ProphetX's lines.
  cbb: { novig: ['cbb'], kalshi: 'kalshicbb', polymarket: 'kalshipolycbb', prophetx: 'pxcbb' },
  nhl: { novig: ['nhl'], kalshi: 'kalshinhl', polymarket: null, prophetx: 'pxnhl' },
  // CFB (Max, 12-4: "Add cfb everywhere and to compare tab"): one board a book, each the Novig CFB board's slips.
  cfb: { novig: ['cfb'], kalshi: 'kalshicfb', polymarket: 'kalshipolycfb', prophetx: 'pxcfb' },
};
// A book's boards for the sport ([] where it has none).
const nvBestOf = (sp, b) => (b === 'novig' ? sp.novig : !sp[b] ? [] : b === 'prophetx' ? [sp.prophetx] : nvTabBoards(sp[b]));
const nvBestBoards = sp => NV_BOOKS4.flatMap(b => nvBestOf(sp, b));
// Compare does not list a price over 3 hours old (Max, 12-6, a Novig price "8h ago" still under a fresh one: "Old bets
// are hanging out"). A row leaves its board only when a pass runs to its end without it, and a pass that is stopped
// (Compare's Fetch on another sport, Stop, a redeploy) takes nothing off, so a row no pass reaches again can stay for
// hours. A slip with no newer price from any book is left off; the page says how many. The boards' own tabs are as
// they were. COMPARE_MAX_AGE_H changes the 3.
const NV_BEST_OLD_H = Number(process.env.COMPARE_MAX_AGE_H) > 0 ? Number(process.env.COMPARE_MAX_AGE_H) : 3;
// Clear all (Max, 12-3: "can we add a 'clear all bets' button that removes all fetched bets"): empties the priced slips
// of Compare's sport (all four books' boards) or of one scanner tab (its board, or a group's boards). A board whose
// pass is running keeps what this pass has priced. Bets are not touched: they are kept on the device and in the
// accounts, and a slip with money on it comes back as its bet's row.
app.post('/api/nba/clear-rows', (req, res) => {
  if (!NV_SCAN_KEY) return res.status(503).json({ error: 'scanner off' });
  const sc = nvCheck(req, 'scan');
  if (!sc.ok) return nvDeny(res, sc);
  const b = req.body || {}, wide = b.wide ? 1 : 0;
  let leagues;
  if (b.sport) {
    if (!NV_BEST[b.sport]) return res.status(400).json({ error: 'unknown sport' });
    leagues = nvBestBoards(NV_BEST[b.sport]);
  } else {
    const l = String(b.league || '');
    leagues = l === 'all' ? NV_ALL_BOARDS.filter(x => !nvKalshi(x)) : Object.prototype.hasOwnProperty.call(NV_KGROUPS, l) ? NV_KGROUPS[l] : l === 'nba' || NV_LEAGUES.includes(l) ? [l] : null;
    if (!leagues) return res.status(400).json({ error: 'unknown board' });
  }
  if (leagues.some(l => nvKalshi(l) || nvKGated(l))) {
    const kc = nvCheck(req, 'kalshi'); if (!kc.ok) return nvDeny(res, kc);
    // the boards are everyone's in a Kalshi group: only the owner empties them
    if (KA.count() && !kc.acct.owner) return res.status(403).json({ error: 'Clear all empties these boards for the whole group: only the owner can.' });
  }
  let cleared = 0;
  for (const l of leagues) {
    const k = `${l}:${wide}`, B = NV_BOARDS.get(k);
    if (!B || !B.rows) continue;
    const R = nvOwnSlot(l) ? kRun(l) : NV_RUN, live = !!R && (R.key === k || (R.keys || []).includes(k));
    for (const [key, r] of [...B.rows]) {
      if (live && B.started && r.at * 1000 >= B.started) continue;   // priced by the pass running now
      nvGone(k, r); B.rows.delete(key); cleared++;
    }
    if (!live) B.why = {};
  }
  nvSaveBoards();
  res.json({ cleared });
});
app.get('/api/nba/best', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!NV_SCAN_KEY) return res.status(503).json({ error: 'scanner off' });
  const sc = nvCheck(req, 'scan');
  if (!sc.ok) return nvDeny(res, sc);
  const kc = nvCheck(req, 'kalshi');
  if (!kc.ok) return nvDeny(res, kc);
  const acct = kc.acct, grp = KA.count() > 0;
  const sport = NV_BEST[req.query.sport] ? req.query.sport : 'nba', sp = NV_BEST[sport], wide = req.query.wide === '1', now = Date.now();
  // the injury report, read again here too (Max, 12-3: "Injuries isn't coming in": Harden questionable, no GTD on Compare,
  // which never asked for ESPN's list, so it was whatever another tab or Auto-scan last read)
  nvOutRefresh();
  // each book's pass: the run in its slot, if it is one of this sport's
  const runs = { novig: () => (NV_RUN && sp.novig.some(l => NV_RUN.key === `${l}:${wide ? 1 : 0}`) ? NV_RUN : null),
                 kalshi: () => (sp.kalshi && kRun(sp.kalshi) && (kRun(sp.kalshi).keys || [kRun(sp.kalshi).key]).some(k => nvTabBoards(sp.kalshi).includes(k.split(':')[0])) ? kRun(sp.kalshi) : null),
                 polymarket: () => (sp.polymarket && kRun(sp.polymarket) && (kRun(sp.polymarket).keys || [kRun(sp.polymarket).key]).some(k => nvTabBoards(sp.polymarket).includes(k.split(':')[0])) ? kRun(sp.polymarket) : null),
                 prophetx: () => (sp.prophetx && kRun(sp.prophetx) && kRun(sp.prophetx).key === `${sp.prophetx}:${wide ? 1 : 0}` ? kRun(sp.prophetx) : null) };
  const has = b => nvBestOf(sp, b).length > 0;   // the books with a board for this sport
  // Stop: the passes Compare's Fetch started end (Auto-scan's own pass on this sport runs on), and each book goes back
  // to what it was doing before the Fetch (nvResume). A Kalshi group: only the starter's or the owner's.
  if (req.query.stop === '1') for (const b of NV_BOOKS4) { const R = runs[b](); if (R && R.prio && nvMayStop(R, acct)) R.stop(); }
  const started = [], held = {};
  if (req.query.now === '1') {
    // Compare's Fetch goes first on all four books (Max, 12-4: "I want all 4 to stop what they are doing and do nba,
    // then go back to what they were doing"): a book busy with another board (Auto-scan's or a Fetch's) is stopped,
    // and that pass is kept to start again (from the top) once Compare's pass there ends. A book already on this
    // sport's boards is left to finish. A Kalshi group: someone else's own Fetch is not put aside (only Auto-scan's,
    // the caller's, or anything for the owner); that book is said to be busy (held) and its board is left as it is.
    const mayTake = book => { const R = nvSlotRun(book); return !R || R.auto || nvMayStop(R, acct); };   // (Auto-scan's pass is always put aside: it comes back after)
    const take = book => { const R = nvSlotRun(book); if (R) { nvStash(book, R); R.stop(); } };
    const mark = book => { const R = nvSlotRun(book); if (R) { R.prio = sport; if (grp) R.by = acct.id; } };
    const by = grp ? { by: acct } : null;
    if (!runs.novig()) { if (mayTake('novig')) { take('novig'); startNovigScan(sp.novig[0], wide, [], false, 0, 0, false, by); mark('novig'); started.push('novig'); } else held.novig = KA.nameOf(nvSlotRun('novig').by); }
    // (a member of a Kalshi group starts Polymarket only with a Polymarket key of their own in the group)
    // (a tab of one board, Kalshi CBB or NHL, is split between the pooled keys as a group's is: startKalshiGroup)
    for (const b of ['kalshi', 'polymarket']) if (has(b) && !runs[b]() && !(b === 'polymarket' && grp && !acct.owner && !KA.hasPoly(acct))) {
      if (!mayTake(b)) { held[b] = KA.nameOf(nvSlotRun(b).by); continue; }
      take(b);
      for (const l of nvTabBoards(sp[b])) { const B = nvBoard(`${l}:${wide ? 1 : 0}`); nvPassClear(`${l}:${wide ? 1 : 0}`, B); }
      startKalshiGroup(sp[b], wide, false, by); mark(b); started.push(b);
    }
    if (has('prophetx') && !runs.prophetx()) { if (mayTake('prophetx')) { take('prophetx'); startNovigScan(sp.prophetx, wide, [], false, 0, 0, false, by); mark('prophetx'); started.push('prophetx'); } else held.prophetx = KA.nameOf(nvSlotRun('prophetx').by); }
    nvSaveBoards();
  }
  // every live row of the sport's boards, one line a slip
  const groups = [], bySig = new Map();
  let out = 0, old = 0;
  for (const league of nvBestBoards(sp)) {
    const B = NV_BOARDS.get(`${league}:${wide ? 1 : 0}`);
    if (!B) continue;
    for (const r of B.rows.values()) {
      if (r.starts && r.starts <= now) continue;
      if (nvLong(league, r)) continue;
      if (nvOut(league, r)) { out++; continue; }
      if (!(r.slip_x > 1)) continue;
      const sigs = nvSigs(league, r);
      let g = sigs.map(x => bySig.get(x)).find(Boolean);
      if (!g) { g = { rows: [] }; groups.push(g); }
      g.rows.push({ league, r });
      for (const x of sigs) bySig.set(x, g);
    }
  }
  const rows = groups.map(g => {
    // the fair value: the Novig board's row's where there is one (the Novig scanner's model), else the first's
    const base = g.rows.find(o => nvBook4(o.league) === 'novig') || g.rows[0];
    const books = {};
    // the prices kept for these legs, then each board's own row (newer wins)
    for (const o of g.rows) {
      for (const [b, e] of Object.entries(nvBooksOf(o.league, o.r, true))) {
        if (e.x > 1) { if (!books[b] || !(books[b].x > 1) || e.at > books[b].at) books[b] = Object.assign({}, e); }
        // a book that has the legs but turned the last ask away (again: a 429, a refusal) is "busy" on the line, not the
        // plain dash that reads as "doesn't have it" (Max, 12-5: "Px has it"); any price kept for it comes first
        else if (e.again && !books[b]) books[b] = { why: e.why, again: true, at: e.at };
      }
    }
    for (const o of g.rows) {
      const b = nvBook4(o.league), at = Math.round((o.r.at || 0) * 1000);
      if (!b) continue;
      if (!b || (books[b] && books[b].board && books[b].at >= at)) continue;
      // a newer price kept for these legs (a Fetch PM since the pass) keeps its price; the row gives what a bet needs
      const kept = books[b] && books[b].x > 1 && books[b].at > at ? books[b] : { x: o.r.slip_x, at };
      books[b] = Object.assign({}, kept, { board: o.league, key: o.r.key, combo: o.r.combo || kept.combo, url: o.r.url || kept.url },
        b === 'novig' || b === 'prophetx' ? { ids: o.r.legs.map(L => L.id) } : {},
        // lk: the row's markets, so Compare can put a Kalshi or Polymarket position on its own slip (Max, 12-4)
        b === 'kalshi' && nvRowLegKey(o.r) ? { lk: nvRowLegKey(o.r) } : b === 'polymarket' && nvPolyLegKey(o.r) ? { lk: nvPolyLegKey(o.r) } : {});
    }
    // a price over NV_BEST_OLD_H hours old is not given, and a slip left with none is not listed
    for (const b of Object.keys(books)) if (books[b].x > 1 && books[b].at < now - NV_BEST_OLD_H * 3600e3) delete books[b];
    if (!Object.values(books).some(e => e.x > 1)) { old++; return null; }
    const row = Object.assign({}, nvServe(base.league, base.r, true), { board: base.league, books, boards: g.rows.map(o => o.league) });
    // a leg with no sportsbooks' price on its board's row takes the same leg's from another book's row of the slip (L.sharp: sharp.py)
    const legId = L => [L.stat, L.line, nvLegSide(L), nvNorm(L.who || '')].join('|');
    if (Array.isArray(row.legs) && row.legs.some(L => !L.sharp)) row.legs = row.legs.map(L => {
      if (L.sharp) return L;
      for (const o of g.rows) { const M = (o.r.legs || []).find(m => m.sharp && legId(m) === legId(L)); if (M) return Object.assign({}, L, { sharp: M.sharp }); }
      return L;
    });
    return row;
  }).filter(Boolean);
  const status = NV_BOOKS4.filter(has).map(b => {
    const boards = nvBestOf(sp, b);
    const Bs = boards.map(l => NV_BOARDS.get(`${l}:${wide ? 1 : 0}`) || {});
    const R = runs[b](), slot = b === 'novig' ? NV_RUN : kRun(sp[b]);
    return { book: b, scanning: !!R, mine: !!(R && R.prio), busy: !R && slot ? slot.key.split(':')[0] : null,
             after: NV_RESUME[b].length ? NV_RESUME[b][0].key.split(':')[0] : null,   // what it goes back to after Compare's pass
             done: Bs.reduce((t, B) => t + (B.done || 0), 0), total: Bs.reduce((t, B) => t + (B.total || 0), 0),
             finished: Math.max(0, ...Bs.map(B => B.finished || 0)), error: Bs.map(B => B.error).find(Boolean) || null };
  });
  res.json({ now, sport, wide, books: NV_BOOKS4.filter(has), rows, out, old, oldH: NV_BEST_OLD_H, status, started, rescan: nvRescanState(), late: nvLateNow(), ...(Object.keys(held).length ? { held } : {}) });   // held: a book busy with another member's Fetch (a Kalshi group)
});
// Synth (Max, 12-7: "Make a synth tab. Would need 2 columns with the 2 bets and then a 3rd showing the focused single vs
// FV of it ... It doesn't have to be the same book"): two slips the same but for one leg, Over on one and Under on the
// other, bet together as the legs they share (synth.js has the arithmetic). Each piece's price is its best book's, from
// the sport's Compare boards (each row's own price and the other books' kept prices: nvServe) and from the Synth tab's
// own Fetches (NV_SYNTH: a piece no board builds, asked of all four books by scan_books.py, as Fetch PM asks them).
// Nothing is bought here. Page: public/synth.html. Behind both passcodes, as Compare is.
const SYNTH = require('./synth');
const NV_SYNTH = new Map();   // SYNTH.sig -> { sport, player, team, starts, legs, books: { book: { x | why, at, ids?, combo?, url?, again? } } }
const NV_SYNTH_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'novig_synth.json') : null;
let NV_SYNTH_DIRTY = false;
try { for (const [s, m] of Object.entries(JSON.parse(fs.readFileSync(NV_SYNTH_FILE, 'utf8')))) NV_SYNTH.set(s, m); } catch (_) { /* none kept yet */ }
setInterval(() => {
  const now = Date.now();
  for (const [s, m] of NV_SYNTH) if ((m.starts && m.starts <= now) || Math.max(0, ...Object.values(m.books || {}).map(e => e.at || 0)) < now - 36 * 3600e3) { NV_SYNTH.delete(s); NV_SYNTH_DIRTY = true; }
  if (NV_SYNTH_DIRTY && NV_SYNTH_FILE) { NV_SYNTH_DIRTY = false; nvWriteWhole(NV_SYNTH_FILE, JSON.stringify(Object.fromEntries(NV_SYNTH))); }
}, 20 * 1000).unref();
// The sports Synth pairs, and their stats: one player's own props, which scan_books.py looks up on every book by name.
const nvSynthStats = sport => (sport === 'nba' ? NV_XPROPS : sport === 'nfl' ? NV_NFL_PROPS : null);
// Where a piece's price can be bet: Novig's slip link, Kalshi's combo, Polymarket's game page.
function nvSynthLink(book, e) {
  if (!e) return null;
  if (book === 'novig' && Array.isArray(e.ids) && e.ids.length && e.ids.every(i => NV_UUID.test(i || ''))) return '/n/' + e.ids.join(',');
  if (book === 'kalshi') return e.combo ? '/k/' + e.combo : e.url || null;
  if (book === 'polymarket') return e.url || null;
  return null;
}
// Every two-leg, one-player slip of the sport on its Compare boards, and every piece the Synth tab has fetched, as
// synth.pairs reads them.
function nvSynthEntries(sport, now) {
  const sp = NV_BEST[sport], props = nvSynthStats(sport), by = new Map();
  if (!sp || !props) return [];
  const newer = (had, x) => !had || (x.x > 1 && !(had.x > 1)) || ((x.x > 1) === (had.x > 1) && (x.at || 0) > (had.at || 0));
  for (const league of nvBestBoards(sp)) {
    const B = NV_BOARDS.get(`${league}:0`), own = nvBook4(league);
    if (!B || !own) continue;
    for (const r of B.rows.values()) {
      if ((r.starts && r.starts <= now) || nvLong(league, r) || nvOut(league, r)) continue;
      const legs = r.legs || [], who = String(r.player || '');
      if (legs.length !== 2 || !who || who.includes(' + ') || ['mates', 'mate', 'game'].includes(r.kind)) continue;
      if (!legs.every(L => props.has(L.stat) && Number.isFinite(Number(L.line)) && !SYNTH.owner(L))) continue;
      const s = SYNTH.sig(nvNorm, who, r.starts, legs), f = nvServe(league, r, true), at = Math.round((r.at || 0) * 1000);
      const books = {};
      if (r.slip_x > 1) books[own] = { x: r.slip_x, at, ids: own === 'novig' ? legs.map(L => L.id) : undefined, combo: r.combo, url: r.url };
      for (const [b, e] of Object.entries(f.books || {})) if (e.x > 1 || e.why) books[b] = e;
      const e = by.get(s) || { sig: s, books: {}, rows: [] };
      if (!e.legs || at > (e.at || 0)) Object.assign(e, { player: who, team: r.team || '', starts: r.starts || 0, legs: f.legs, j: f.j, at, gtd: f.gtd || null });
      for (const [b, x] of Object.entries(books)) if (newer(e.books[b], x)) e.books[b] = x;
      e.rows.push({ league, key: r.key });
      by.set(s, e);
    }
  }
  for (const [s, m] of NV_SYNTH) {
    if (m.sport !== sport || (m.starts && m.starts <= now)) continue;
    const e = by.get(s);
    if (e) { for (const [b, x] of Object.entries(m.books || {})) if (newer(e.books[b], x)) e.books[b] = x; }
    else by.set(s, { sig: s, player: m.player, team: m.team || '', starts: m.starts || 0, legs: m.legs, j: null, books: Object.assign({}, m.books), rows: [], fetched: true });
  }
  return [...by.values()];
}
const nvSynthPairs = (sport, now) => SYNTH.pairs(nvSynthEntries(sport, now), { norm: nvNorm, now, oldMs: NV_BEST_OLD_H * 3600e3 });
// The Fetches: pairs queued and asked one after another (both pieces at once, on all four books), so a run goes on with
// the phone locked, as Compare's rescans do. One at a time with Fetch PM (NV_BFETCH), and the scans make way (nvHold).
let NV_SYNTH_RUN = null;   // { sport, items: [pair key], i, cur, ok, fail, why: [], started, done, stop, acct }
const NV_SYNTH_MAX = 20;
function nvSynthState() {
  const R = NV_SYNTH_RUN;
  if (!R || (R.done && Date.now() - R.done > 10 * 60000)) return null;
  return { sport: R.sport, total: R.items.length, i: R.i, ok: R.ok, fail: R.fail, why: R.why.slice(-3), cur: R.cur, done: R.done || null,
           queued: R.done ? [] : R.items.slice(R.i + (R.cur ? 1 : 0)), by: KA.count() && R.acct ? KA.nameOf(R.acct.id) : null };
}
function nvSynthNext() {
  const R = NV_SYNTH_RUN;
  if (!R || R.done) return;
  if (R.stop || R.i >= R.items.length) { R.done = Date.now(); R.cur = null; console.log(`[synth] ${R.ok} fetched, ${R.fail} not${R.stop ? ' (stopped)' : ''}`); return; }
  if (NV_BFETCH) { R.cur = null; return setTimeout(nvSynthNext, 2000); }   // a Fetch PM goes first
  const key = R.items[R.i];
  R.cur = key;
  nvSynthFetch(R.sport, key, R.acct, why => {
    if (why) { R.fail++; R.why.push(why); } else R.ok++;
    R.i++; R.cur = null;
    setTimeout(nvSynthNext, 300);
  });
}
// One pair's two pieces, each asked of every book (scan_books.py, as Fetch PM asks the other books: by the player's
// name, stat, line and side). done(why or null).
function nvSynthFetch(sport, key, acct, done) {
  const P = nvSynthPairs(sport, Date.now()).find(p => p.key === key);
  if (!P) return done('that pair is no longer listed');
  if (P.starts && P.starts <= Date.now()) return done('the game has started');
  const PE = nvPriceEnv(acct), env = PE && PE.env;
  if (!env) return done('no key of the group can be read: add one again on the Group page');
  const ask = NV_BOOKS4.filter(b => !(KA.count() > 0 && !PE.p && b === 'polymarket'));
  NV_BFETCH = 'synth|' + key;
  nvHold(true);
  const procs = [];
  let over = false;
  const end = why => { if (over) return; over = true; clearTimeout(timer); procs.forEach(p => { try { p.kill(); } catch (_) {} }); NV_BFETCH = null; nvHold(false); done(why); };
  const timer = setTimeout(() => end('the books did not answer'), NV_HOLD_MS + 100 * 1000);
  const run = piece => new Promise(ok => {
    const row = { player: P.player, team: P.team, starts: P.starts, legs: piece.legs.map(L => ({ stat: L.stat, line: Number(L.line), side: SYNTH.sideOf(L) })) };
    let out = '', err = '', proc;
    try { proc = require('child_process').spawn(PYTHON, [NV_BOOKS_PY], { stdio: ['pipe', 'pipe', 'pipe'], env }); }
    catch (e) { return ok({ piece, row, err: 'could not start: ' + e.message }); }
    procs.push(proc);
    proc.stdout.on('data', c => { out += c; });
    proc.stderr.on('data', c => { err = (err + c).slice(-2000); });
    proc.on('error', e => ok({ piece, row, err: 'could not start: ' + e.message }));
    proc.on('close', () => { let r = null; try { r = JSON.parse(out.trim().split('\n').pop()); } catch (_) { /* not JSON */ } ok(r && r.books ? { piece, row, r } : { piece, row, err: err.trim().split('\n').pop() || 'no answer' }); });
    proc.stdin.on('error', () => {});
    // book "synth": no book's own markets are on these legs, so every book is looked up by name
    proc.stdin.end(JSON.stringify({ row, book: 'synth', league: sport, ask }));
  });
  setTimeout(() => {
    if (over) return;
    Promise.all([P.a, P.b].map(run)).then(outs => {
      if (over) return;
      const whys = [];
      for (const o of outs) {
        if (!o.r) { whys.push(o.err); continue; }
        const m = NV_SYNTH.get(o.piece.sig) || { sport, player: P.player, team: P.team, starts: P.starts, legs: o.row.legs, books: {} };
        for (const b of ask) {
          const e = o.r.books[b];
          if (!e) continue;
          const at = Math.round((e.at || Date.now() / 1000) * 1000);
          if (e.x > 1) m.books[b] = { x: e.x, at, ids: e.ids, combo: e.combo, url: e.url };
          else if (!(e.soft && m.books[b] && m.books[b].x > 1)) m.books[b] = Object.assign({ why: String(e.why || 'no price').slice(0, 200), at }, e.again ? { again: true } : {});
        }
        NV_SYNTH.set(o.piece.sig, m); NV_SYNTH_DIRTY = true;
        console.log(`[synth] ${P.player} ${o.row.legs.map(L => `${L.side} ${L.line} ${L.stat}`).join(' + ')}: ` +
          ask.map(b => b + ' = ' + (o.r.books[b] ? (o.r.books[b].x > 1 ? o.r.books[b].x.toFixed(2) + 'x' : String(o.r.books[b].why || 'no price')) : 'no answer')).join(' | '));
      }
      end(whys.length === outs.length ? `${P.player}: ${whys[0]}` : null);
    }).catch(e => end('the fetch stopped: ' + String((e && e.message) || e).slice(0, 160)));
  }, NV_HOLD_MS);
}
// The tab is the owner's alone (Max, 12-7: "Keep this tab owner only"): a Kalshi group member's passcode is refused. With
// no member, the Kalshi passcode is the owner's, as everywhere.
const NV_SYNTH_OWNER = 'The Synth tab is the owner\'s only.';
const nvSynthMay = acct => !KA.count() || !!(acct && acct.owner);
app.get('/api/nba/synth', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!NV_SCAN_KEY) return res.status(503).json({ error: 'scanner off' });
  const sc = nvCheck(req, 'scan');
  if (!sc.ok) return nvDeny(res, sc);
  const kc = nvCheck(req, 'kalshi');
  if (!kc.ok) return nvDeny(res, kc);
  if (!nvSynthMay(kc.acct)) return res.status(403).json({ error: NV_SYNTH_OWNER });
  const sport = nvSynthStats(req.query.sport) ? req.query.sport : 'nba', now = Date.now();
  nvOutRefresh();
  const piece = x => ({ sig: x.sig, side: x.side, have: x.have, j: x.j, fair: x.fair, legs: x.legs,
    books: Object.fromEntries(Object.entries(x.books).map(([b, e]) => [b, e.x > 1 ? { x: e.x, at: e.at, link: nvSynthLink(b, e) } : { why: e.why, at: e.at, again: e.again || undefined }])),
    best: x.best ? { book: x.best.book, x: x.best.x, at: x.best.at, link: nvSynthLink(x.best.book, x.best) } : null });
  const rows = nvSynthPairs(sport, now).map(p => Object.assign({}, p, { a: piece(p.a), b: piece(p.b) }));
  res.json({ now, sport, books: NV_BOOKS4.filter(b => nvBestOf(NV_BEST[sport], b).length), rows, run: nvSynthState(), oldH: NV_BEST_OLD_H });
});
// POST /api/nba/synth-fetch { sport, keys: [pair key] } queues pairs (a run already going takes them at its end);
// { stop: true } ends the run after the pair being asked. The same passcodes as Fetch PM.
app.post('/api/nba/synth-fetch', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const k0 = nvCheck(req, 'kalshi'), kc = k0.ok ? k0 : nvCheck(req, 'kalshi', false, 'X-Kalshi-Peek');
  if (!kc.ok) return nvDeny(res, kc);
  if (!nvSynthMay(kc.acct)) return res.status(403).json({ error: NV_SYNTH_OWNER });
  const b = req.body || {}, acct = kc.acct || KA.owner;
  if (b.stop) { if (NV_SYNTH_RUN && !NV_SYNTH_RUN.done) NV_SYNTH_RUN.stop = true; return res.json({ run: nvSynthState() }); }
  const sport = nvSynthStats(b.sport) ? b.sport : null;
  const keys = Array.isArray(b.keys) ? b.keys.map(String).filter(k => k && k.length < 300).slice(0, NV_SYNTH_MAX) : [];
  if (!sport || !keys.length) return res.status(400).json({ error: 'no pairs to fetch' });
  const R = NV_SYNTH_RUN;
  if (R && !R.done && R.sport === sport) {
    const have = new Set(R.items.slice(R.i));
    for (const k of keys) if (!have.has(k) && R.items.length - R.i < NV_SYNTH_MAX) R.items.push(k);
    return res.json({ run: nvSynthState() });
  }
  if (R && !R.done) return res.status(409).json({ error: `Synth is fetching ${R.sport.toUpperCase()} pairs: wait for it or stop it` });
  NV_SYNTH_RUN = { sport, items: [...new Set(keys)], i: 0, cur: null, ok: 0, fail: 0, why: [], started: Date.now(), done: 0, stop: false, acct };
  nvSynthNext();
  res.json({ run: nvSynthState() });
});

// The boards the All tab gathers (NHL Lines is hidden and left out; the Ladder boards have their own tab since 11-27).
// NHL is in since 12-7 (Max: "Add nhl to the Novig tab").
const NV_ALL_BOARDS = ['nba', 'nfl', 'nhl', 'soccer', 'cbb', 'cfb', 'kalshinbaall', 'kalshinfl', 'kalshinflline', 'kalshinfltri', 'kalshinflq1', 'kalshicbb', 'kalshicfb'];   // DK NBA's tab was removed 11-18

// GET /n/<outcome id,outcome id,...> — a slip's link into Novig, for the
// scanner's rows (and for alerts sent off the page). Novig's own app routes
// /events/<outcome ids> to the board with those legs on the slip (read from
// its web bundle 11-16: path 'events/:orderslip_outcomes?/:partner_id?/:amount?',
// link prefixes novigapp:// and novig.onelink.me/JHQQ). A computer goes
// straight to novig.com. A phone gets a page with a button to the app, by
// Novig's universal-link address (novig.onelink.me/JHQQ/events/...: iOS opens
// the app on the tap without asking, Max 11-19), and one to novig.com. The
// page no longer opens novigapp:// by itself: that is what made Safari ask
// "Open this page in Novig?". Nothing here needs the
// passcode: the page only redirects, and takes nothing but outcome ids.
app.get('/n/:ids', (req, res) => {
  const ids = String(req.params.ids).split(',');
  if (ids.length > 8 || !ids.every(i => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(i))) return res.status(404).send('not a slip');
  const tail = 'events/' + ids.join(','), web = 'https://novig.com/' + tail;
  res.set('Cache-Control', 'no-store');
  if (!/iphone|ipad|ipod|android/i.test(req.get('User-Agent') || '')) return res.redirect(302, web);
  res.type('html').send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Open in Novig</title>
<style>body{margin:0;background:#0b0d10;color:#e8eaed;font:16px -apple-system,system-ui,sans-serif;display:flex;flex-direction:column;gap:14px;align-items:center;justify-content:center;height:100vh}
a{display:block;width:240px;text-align:center;padding:14px 0;border-radius:10px;text-decoration:none;font-weight:600}
.a{background:#179be7;color:#fff}.w{border:1px solid #3a3f47;color:#e8eaed}</style>
<a class="a" href="https://novig.onelink.me/JHQQ/${tail}">Open in the Novig app</a><a class="w" href="${web}">Open on novig.com</a><a class="w" href="/">Back to the scanner</a>`);
});

// GET /k/<combo ticker> — a Kalshi slip's built combo, in a browser (Max, 11-30). Kalshi's website
// opens kalshi.com/combos?marketTicker=<ticker> with the legs on the slip and a Buy Combo button; its
// phone app opens the same address on an empty combo builder, and a phone hands any kalshi.com link it
// is tapped on to the app. This address was a Discord message's second link for a day, to keep a phone in
// its browser. No message links here since 12-1 (the messages link to the combo's address itself); it is
// kept for the ones already sent. Needs no passcode: it only redirects, and takes nothing but a combo's
// ticker.
app.get('/k/:ticker', (req, res) => {
  const t = String(req.params.ticker).toUpperCase();
  if (!/^KXMVE[A-Z0-9-]{1,120}$/.test(t)) return res.status(404).send('not a combo');
  res.set('Cache-Control', 'no-store');
  res.redirect(302, 'https://kalshi.com/combos?marketTicker=' + t);
});

// The Scanner tab (Max, 12-4: "a scanner page where I turn what all 4 are scanning and if it's on auto"; "we can remove
// auto scan from individual pages"): the one place Auto-scan is switched, book by book, each with its own sports.
// GET: each book's switch and sports, what its slot is running, what Auto-scan runs next there, what waits to be
// resumed, and each of its sports' boards (last pass, error). POST { book, on?, sports?, stop?, tz? }: switch a book,
// pick its sports, or stop what its slot is running (and drop what was waiting to be resumed on it). Behind both
// passcodes, as Compare is.
function nvRunInfo(R, acct) {
  if (!R) return null;
  const keys = R.keys || [R.key], Bs = keys.map(k => NV_BOARDS.get(k) || {});
  return Object.assign({ league: R.key.split(':')[0], boards: keys.map(k => k.split(':')[0]), auto: !!R.auto, prio: R.prio || null, resumed: !!R.resumed,
           done: Bs.reduce((t, B) => t + (B.done || 0), 0), total: Bs.reduce((t, B) => t + (B.total || 0), 0),
           started: Math.max(0, ...Bs.map(B => B.started || 0)) },
           // a Kalshi group: whose Fetch it is, and whether the caller may stop it
           KA.count() ? { byName: R.by ? KA.nameOf(R.by) : null, canStop: nvMayStop(R, acct) } : {});
}
// A Kalshi group: a book's week across the pooled keys (as the scanner tabs' line), or null.
function nvPoolWeek(book) {
  if (!KA.count() || !NV_COMBO_CAP[book]) return null;
  const by = book === 'polymarket' ? nvCreated().byPoly : nvCreated().byAcct, pool = KA.pool(book === 'polymarket' ? nvPolyKeyed() : nvOwnerPooled(), book);
  return { created: pool.reduce((t, a) => t + (by[a.id] || 0), 0), cap: NV_COMBO_CAP[book] * pool.length, keys: pool.length };
}
function nvScannerState(acct) {
  const A = NV_AUTO, w = A.wide ? 1 : 0, now = Date.now(), cyc = nvCycleState();
  const books = NV_AUTO_BOOKS.map(book => {
    const R = nvSlotRun(book), on = nvAutoOn(book);
    const sports = NV_AUTO_SPORTS[book].map(sp => {
      const leagues = book === 'novig' ? NV_CYCLE_BOARDS.filter(b => NV_CYCLE_SPORT[b] === sp) : nvTabBoards(NV_CYCLE_MARKETS[book][sp]);
      return { sport: sp, picked: A.books[book].sports.includes(sp), tab: book === 'novig' ? null : NV_CYCLE_MARKETS[book][sp],
               boards: leagues.map(l => { const B = NV_BOARDS.get(`${l}:${w}`) || {};
                 return { league: l, started: B.started || 0, finished: B.finished || 0, stopped: B.stopped || 0, idle: B.idle || 0, error: B.error || null }; }) };
    });
    let next = null;
    if (on && !R && !NV_RESUME[book].length) {
      if (book === 'novig') { if (cyc.boards && cyc.boards.length) next = { league: cyc.next, in: cyc.wait }; }
      else {
        const t = nvCycleTabs(book).map(x => ({ league: x, in: Math.max(0, nvTabDue(x, A.wide).due) })).sort((a, b) => a.in - b.in)[0];
        if (t) next = t;
      }
    }
    const pw = nvPoolWeek(book);
    return Object.assign({ book, on, sports, all: NV_AUTO_SPORTS[book], running: nvRunInfo(R, acct), next, held: nvCycleHeld(book),
             created: book === 'kalshi' || book === 'polymarket' ? nvCreated()[book] : null, cap: NV_COMBO_CAP[book] || null,
             paused: book === 'polymarket' ? nvPolyPaused() || null : null,
             resume: NV_RESUME[book].map(e => ({ league: e.key.split(':')[0], auto: !!e.auto })) }, pw || {});
  });
  // me: a Kalshi group's caller (only the owner switches Auto-scan: it runs on everyone's keys)
  return Object.assign({ now, wide: A.wide, tz: A.tz, since: A.since, books, live: nvLiveStatus(),
    feeds: { kalshi: bookLiveStatus('kalshi'), polymarket: bookLiveStatus('polymarket') }, legs: nvLegRefreshState() },
    KA.count() && acct ? { me: { id: acct.id, name: acct.owner ? KA.owner.name : acct.name, owner: !!acct.owner } } : {});
}
app.get('/api/nba/scanner', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!NV_SCAN_KEY) return res.status(503).json({ error: 'scanner off' });
  const sc = nvCheck(req, 'scan');
  if (!sc.ok) return nvDeny(res, sc);
  const kc = nvCheck(req, 'kalshi');
  if (!kc.ok) return nvDeny(res, kc);
  res.json(nvScannerState(kc.acct));
});
app.post('/api/nba/scanner', (req, res) => {
  if (!NV_SCAN_KEY) return res.status(503).json({ error: 'scanner off' });
  const sc = nvCheck(req, 'scan');
  if (!sc.ok) return nvDeny(res, sc);
  const kc = nvCheck(req, 'kalshi');
  if (!kc.ok) return nvDeny(res, kc);
  const b = req.body || {}, book = String(b.book || '');
  if (!NV_AUTO_BOOKS.includes(book)) return res.status(400).json({ error: 'unknown book' });
  const acct = kc.acct;
  if (b.stop) {
    const R = nvSlotRun(book);
    // a Kalshi group: only the person who started the pass, or the owner (Auto-scan's: the owner)
    if (R && !nvMayStop(R, acct)) return res.status(403).json({ error: `${R.by ? KA.nameOf(R.by) + '’s' : 'Auto-scan’s'} pass: only ${R.by ? 'they or ' : ''}the owner can stop it.` });
    NV_RESUME[book] = [];
    if (R) R.stop();
    return res.json(nvScannerState(acct));
  }
  if (KA.count() && !acct.owner) return res.status(403).json({ error: 'Auto-scan runs on everyone’s keys: only the owner switches it and picks its sports.' });
  const cur = NV_AUTO.books[book];
  if (Array.isArray(b.sports)) cur.sports = NV_AUTO_SPORTS[book].filter(x => b.sports.includes(x));
  if (typeof b.on === 'boolean') cur.on = b.on;
  if (b.tz) NV_AUTO.tz = nvTz(b.tz);
  nvSaveCycle();
  nvAutoPrune();   // a book switched off, or a sport taken off: the pass Auto-scan began there stops
  nvCycleTick(true);
  res.json(nvScannerState(acct));
});

// The Paper tab (public/paper.html): the paper account, its tickets, its last passes' decisions and its rules. Behind
// both passcodes, as the Scanner tab. POST { on?, reset? }: only the owner (with a Kalshi group) switches or resets it.
function nvPaperAuth(req, res) {
  res.set('Cache-Control', 'no-store');
  if (!NV_SCAN_KEY) { res.status(503).json({ error: 'scanner off' }); return false; }
  const sc = nvCheck(req, 'scan');
  if (!sc.ok) return nvDeny(res, sc);
  const kc = nvCheck(req, 'kalshi');
  return kc.ok ? kc.acct : nvDeny(res, kc);
}
// kept: where the account is saved, for the page: the database (DATABASE_URL), and whether its file is on a volume
const nvPaperKept = () => ({ db: SCAN_DB.on, volume: NV_STATE_KEPT });
app.get('/api/paper', (req, res) => { const a = nvPaperAuth(req, res); if (a) res.json(Object.assign(PAPER.view(), { owner: !KA.count() || !!a.owner, reprice: NV_PAPER_RP, kept: nvPaperKept() })); });
// GET /api/paper.csv: every ticket of this run, one line each, to keep or look at elsewhere (the database has every run)
app.get('/api/paper.csv', (req, res) => {
  const a = nvPaperAuth(req, res);
  if (!a) return;
  const q = v => (v == null ? '' : /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
  const iso = ms => (ms ? new Date(ms).toISOString() : '');
  const head = ['taken', 'book', 'board', 'sport', 'game', 'starts', 'player', 'slip', 'stake', 'payout_x', 'fair_x', 'ev_taken', 'ev_floor', 'prices_after', 'ev_last', 'payout_last', 'clv', 'result', 'profit', 'settled'];
  const lines = PAPER.all().map(k => { const pr = (k.marks || []).filter(m => m.x > 1);
    return [iso(k.at), k.book, k.board, k.sport, k.gameName || k.game, iso(k.starts), k.player, k.label, k.stake, k.x, k.p > 0 ? +(1 / k.p).toFixed(4) : '', +k.ev.toFixed(4), +k.need.toFixed(4),
      pr.length, k.last ? +k.last.ev.toFixed(4) : '', k.last ? k.last.x : '', k.last && k.last.x > 1 ? +(k.x / k.last.x - 1).toFixed(4) : '', k.res || 'open', k.res ? k.pnl : '', iso(k.settledAt)].map(q).join(','); });
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="paper_${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send([head.join(',')].concat(lines).join('\n') + '\n');
});
// GET /api/paper/history, /api/bets/history, /api/slips/history?days=: the database read back, to look at what was taken
// and how it went (Max, 12-7: "Review paper trader and see why it's getting crushed"; "Can you get every trade? Not
// just paper"). Reads only. Behind both passcodes, as the Paper tab, or PAPER_READ_KEY (16+ chars) in an x-paper-key
// header: a key that reads these three and nothing else, for a look from outside the browser ("You may do it. Always.").
//   paper: every run (tickets with legs and box-score numbers, every later price, every decision) and the rules.
//   bets: every real bet in the ledgers, every account's ({ acct, name, ... }; name: the group's name for the account).
//   slips: every slip the scans priced and the box scores settled in the last days (7; at most 60), each board's last
//   reading before the start.
const PAPER_READ_KEY = process.env.PAPER_READ_KEY || '';
const nvHistory = read => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const k = req.get('x-paper-key');
  if (!(PAPER_READ_KEY.length >= 16 && k && nvSame(k, PAPER_READ_KEY)) && !nvPaperAuth(req, res)) return;
  if (!SCAN_DB.on) return res.status(503).json({ error: 'no database' });
  const h = await read(req);
  if (!h) return res.status(503).json({ error: 'the database did not answer' });
  res.json(Object.assign({ now: Date.now() }, h));
};
app.get('/api/paper/history', nvHistory(async () => { const h = await SCAN_DB.paperHistory(); return h && Object.assign({ rules: PAPER.RULES }, h); }));
app.get('/api/bets/history', nvHistory(async () => { const b = await SCAN_DB.betsHistory(); return b && { bets: b.map(x => Object.assign({ name: KA.nameOf(x.acct) }, x)) }; }));
app.get('/api/slips/history', nvHistory(async req => { const s = await SCAN_DB.slipsHistory(req.query.days); return s && { slips: s }; }));
// POST /api/paper/reprice { id? }: one ticket (answered once it is priced) or every open one (answered at once; the page
// polls). Anyone with both passcodes: it buys nothing, and runs on the pooled keys as a row's ↻.
app.post('/api/paper/reprice', async (req, res) => {
  const a = nvPaperAuth(req, res);
  if (!a) return;
  const id = req.body && req.body.id ? String(req.body.id) : null;
  if (NV_PAPER_RP) return res.status(429).json({ error: `A reprice is running (${NV_PAPER_RP.done} of ${NV_PAPER_RP.total}).` });
  if (id && !PAPER.toReprice({ ids: [id] }).length) return res.status(409).json({ error: 'That ticket is settled or its game has started.' });
  const run = nvPaperReprice(id ? { ids: [id] } : {});
  if (id) await run;
  res.json(Object.assign(PAPER.view(), { owner: !KA.count() || !!a.owner, reprice: NV_PAPER_RP, kept: nvPaperKept() }));
});
app.post('/api/paper', (req, res) => {
  const a = nvPaperAuth(req, res);
  if (!a) return;
  if (KA.count() && !a.owner) return res.status(403).json({ error: 'Only the owner switches or resets the paper account.' });
  const b = req.body || {};
  PAPER.set({ on: typeof b.on === 'boolean' ? b.on : undefined, reset: b.reset === true });
  res.json(Object.assign(PAPER.view(), { owner: true, reprice: NV_PAPER_RP, kept: nvPaperKept() }));
});

// My bets on the scanner page are kept in each browser only (Max, 11-16:
// other people look at the scanner too). They used to be saved here and
// shown to every device with the passcode; that file is set aside at start.
// (renamed, not deleted, so the old list can be read back by hand if a device lost its copy)
if (NV_SCAN_FILE) require('fs').rename(path.join(path.dirname(NV_SCAN_FILE), 'novig_bets.json'), path.join(path.dirname(NV_SCAN_FILE), 'novig_bets.old.json'), () => {});
function nvBetsAuth(req, res) {
  res.set('Cache-Control', 'no-store');
  if (!NV_SCAN_KEY) { res.status(503).json({ error: 'scanner off' }); return false; }
  const c = nvCheck(req, 'scan');
  return c.ok || nvDeny(res, c);
}
// POST /api/nba/novig-requote { league, wide, key } — price one row of a
// board again (the refresh button on a row): scan.py --requote re-reads the
// legs' books and asks Novig for a new quote on that one slip. One at a time;
// it may run beside a pass (one more quote inside Novig's per-IP limit).
let NV_REQUOTE = false;
// cb(error text or null, the new row, http status for the error)
// kalshi: a Ladder row is also asked of Kalshi (the request carried the Kalshi passcode).
// acct: the caller (a Kalshi group): a Kalshi or Polymarket row, and a Ladder row's Kalshi ask, are asked on their key.
// rowIn: the row to price, where it is not the board's (a paper ticket's own copy of the row it was taken off).
function nvRequote(league, wide, key, cb, kalshi, acct, rowIn) {
  const B = NV_BOARDS.get(`${league}:${wide ? 1 : 0}`), row = rowIn || nvRowOf(league, wide, key);   // (a row since taken off: its kept copy, for a list someone is still reading)
  if (!row) return cb('that slip is no longer on the board', null, 404);
  const onKalshi = nvKalshi(league), onPx = nvPx(league);   // ProphetX too since 12-3 (Max: "dont treat any board different than the other")
  if (NV_OWN_SCRIPT[league] && !onKalshi && !onPx) return cb('one slip can\'t be re-priced on this board: press Fetch', null, 400);
  if (NV_REQUOTE) return cb('another slip is being refreshed', null, 429);
  NV_REQUOTE = true;
  const lg = NV_PY_LEAGUE(league);
  const args = [nvPoly(league) ? PM_PY : onKalshi ? NV_KALSHI_PY : onPx ? NV_PX_PY : NV_SCAN_PY, '--requote', '--league', lg].concat(wide ? ['--max-spread', '0.08'] : [])
    .concat(kalshi && NV_LADDERS.includes(league) ? ['--kalshi'] : []);
  let out = '', err = '', done = false, timer = null;
  const finish = (why, r, code) => { if (done) return; done = true; NV_REQUOTE = false; clearTimeout(timer); cb(why, r, code); };
  let proc;
  // (a price-only ask: the group's pooled keys, nvPriceEnv)
  const PE = onKalshi || (kalshi && NV_LADDERS.includes(league)) ? nvPriceEnv(acct) : null, env = PE ? PE.env : process.env;
  if (!env) return finish('no key of the group can be read: add one again on the Group page', null, 409);
  if (KA.count() && nvPoly(league) && !PE.p) return finish('nobody in the group has added a Polymarket key', null, 409);
  try { proc = require('child_process').spawn(PYTHON, args, { stdio: ['pipe', 'pipe', 'pipe'], env }); }
  catch (e) { return finish('could not start: ' + e.message, null, 502); }
  timer = setTimeout(() => { proc.kill(); finish((nvPoly(league) ? 'Polymarket' : onKalshi ? 'Kalshi' : onPx ? 'ProphetX' : 'Novig') + ' did not answer', null, 504); }, 90 * 1000);
  proc.stdout.on('data', c => { out += c; });
  proc.stderr.on('data', c => { err = (err + c).slice(-2000); });
  proc.on('error', e => finish('could not start: ' + e.message, null, 502));
  proc.on('close', () => {
    let r = null;
    try { r = JSON.parse(out.trim().split('\n').pop()); } catch (_) { /* not JSON */ }
    if (!r || r.error || !r.key) return finish((r && r.error) || err.trim().split('\n').pop() || 'no answer', null, r && r.error ? 409 : 502);   // the script's own refusal is not a gateway error
    r.type = 'row';
    if (B && B.rows.has(r.key)) { if (KA.count() && PE) r.via = (nvPoly(league) ? PE.p : PE.k).id; B.rows.set(r.key, r); B.seen.add(r.key); nvSaveBoards(); }
    else { const g = NV_GONE.get(`${league}:${wide ? 1 : 0}|${r.key}`); if (g) g.row = r; }
    nvBookNote(league, r);
    nvAlert(league, wide, r);
    finish(null, r);
  });
  proc.stdin.on('error', () => {});
  proc.stdin.end(JSON.stringify(row));
}
// POST /api/nba/kalshi-bet { league, wide, key, stake, x } — the Bet button on
// a Kalshi row (and on a Ladder row that pays more on Kalshi, x being its kalshi_x): scan_kalshi.py --bet re-prices the legs, asks Kalshi for
// `stake` dollars and accepts the best answer if the slip still pays within
// 1% of x (the price on the row) and is not under today's fair value. Needs
// both passcodes. One bet at a time. There is no cap on a stake unless
// KALSHI_BET_MAX is set; it is $2 until one bet has been seen to land on the Yes side of
// the combo (the account's position is read after every bet); a bet seen on
// the No side turns the button off until the server is told otherwise.
// No cap on one bet (Max, 11-24: don't cap at $250): the page stakes a row's QK $. KALSHI_BET_MAX on the server, if set, is still a cap.
const NV_LBET_AGE_MS = 10 * 60 * 1000;   // a Ladder row older than this is not bet on Kalshi without a refresh
const NV_KBET_MAX = parseFloat(process.env.KALSHI_BET_MAX) >= 1 ? parseFloat(process.env.KALSHI_BET_MAX) : Infinity;
const NV_KBET_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'kalshi_bet_state.json') : null;
// ok: the button's side was seen right on the real exchange 11-16 (a $2 bet, $1.88 in, on the Yes side),
// so no $2 test is asked for any more. The position is still read after every bet.
let NV_KBET = { ok: true, off: '' }, NV_KBET_BUSY = false;
// A Kalshi group: a member's bet is on their own key, one at a time each (the owner's is NV_KBET_BUSY), and their
// Bet button's off switch is kept with them (kalshiAccounts setBetOff).
const NV_KBET_MBUSY = new Set();
try { if (NV_KBET_FILE) NV_KBET = Object.assign(NV_KBET, JSON.parse(require('fs').readFileSync(NV_KBET_FILE, 'utf8'))); } catch (_) { /* no bet placed yet */ }
const nvKbetSave = () => { if (NV_KBET_FILE) nvWriteWhole(NV_KBET_FILE, JSON.stringify(NV_KBET)); };
app.post('/api/nba/kalshi-bet', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  nvSoonRes(req, res, nvBetTicket((req.body || {}).ticket), true);
  const { league, wide, key } = req.body || {};
  let stake = Math.round(Number((req.body || {}).stake) * 100) / 100;
  const x = Number((req.body || {}).x);
  const ladder = NV_LADDERS.includes(league);
  if (!nvKalshi(league) && !ladder) return res.status(423).json({ error: 'locked' });
  if (nvPoly(league)) return res.status(400).json({ error: 'A Polymarket slip is not bought from here: open it on Polymarket.' });
  let acct = nvKalshiAuth(req, res);
  if (!acct) return;
  // The owner's press with the Wife button on (X-Kalshi-As): bought on the second account's key. Nothing else uses
  // that key: no pass, no price ask, no positions, no results (Max, 12-6: "I don't care about results or positions
  // for hers"), and the bet is kept in no ledger.
  const as = String(req.get('X-Kalshi-As') || '');
  if (as) {
    if (!acct.owner || !KA.alt || as !== KA.alt.id) return res.status(403).json({ error: 'There is no second Kalshi account to bet on here: nothing was bought.' });
    acct = KA.alt;
  }
  const alt = !!acct.alt;
  const mem = !acct.owner;   // a member of the Kalshi group (or the second account): bought on their own account
  const off = mem ? KA.betOff(acct) : NV_KBET.off;
  if (off) return res.status(409).json({ error: 'Betting is off: ' + off });
  const benv = nvAcctEnv(acct);
  if (!benv) return res.status(409).json({ error: 'Your Kalshi key can\'t be read: add it again on the Group page.' });
  // (a row since taken off by someone else's Fetch: its kept copy, for a list still being read; the price is asked again anyway)
  const B = NV_BOARDS.get(`${league}:${wide ? 1 : 0}`), row = nvRowOf(league, wide, key);
  if (!row) return res.status(404).json({ error: 'that slip is no longer on the board' });
  // A Ladder row (Max, 11-27: the bet button for Kalshi if better on Kalshi): the same slip bought on
  // Kalshi, on the markets its last Kalshi look found (kalshi_legs). Its fair value is the Novig
  // scanner's, not re-read off Kalshi's books as a Kalshi row's is, so the row must be newly priced:
  // one more than NV_LBET_AGE_MS old is refused and wants its refresh first.
  // the slip at its legs' newest reads (nvBetRow): the bet process reads each leg again off the books; one it holds
  // where no book is tight now keeps the newest fair value any board has for it, not this row's older one
  let betRow = nvBetRow(league, row);
  if (ladder) {
    const kl = row.kalshi_legs;
    if (!Array.isArray(kl) || kl.length !== (row.legs || []).length || !(row.kalshi_x > 1)) return res.status(409).json({ error: 'Kalshi has no price for this slip: press its refresh' });
    const age = Date.now() - Math.min(row.at || 0, row.kalshi_at || 0) * 1000;
    if (age > NV_LBET_AGE_MS) return res.status(409).json({ error: `this row was priced ${Math.round(age / 60000)} min ago: press its refresh, then bet` });
    betRow = { key: row.key, hold: true, player: row.player, label: row.label, j: row.j, r: row.r, devig_r: row.devig_r, starts: row.starts,
               legs: row.legs.map((L, i) => ({ id: kl[i].id, event: kl[i].event, yes: true, side: 'over', stat: L.stat, line: L.line, p: L.p, fair: L.fair, width: L.width || 0 })) };
  }
  if (!(stake >= 1) || !(x > 1)) return res.status(400).json({ error: 'a stake of $1 or more and the row\'s price are needed' });
  // Until one bet has been seen on the Yes side, a press stakes $2 whatever was asked for.
  const first = !mem && !NV_KBET.ok;
  if (first) stake = Math.min(stake, 2);
  if (stake > NV_KBET_MAX) return res.status(400).json({ error: `the most one bet can be is $${NV_KBET_MAX}` });
  if (mem ? NV_KBET_MBUSY.has(acct.id) : NV_KBET_BUSY) return res.status(429).json({ error: 'another bet is being placed' });
  if (mem) NV_KBET_MBUSY.add(acct.id); else NV_KBET_BUSY = true;
  let out = '', err = '', done = false, timer = null, proc;
  const finish = (code, body) => { if (done) return; done = true; if (mem) NV_KBET_MBUSY.delete(acct.id); else NV_KBET_BUSY = false; clearTimeout(timer); res.status(code).json(body); };
  try { proc = require('child_process').spawn(PYTHON, [NV_KALSHI_PY, '--bet', '--league', NV_PY_LEAGUE(league)], { stdio: ['pipe', 'pipe', 'pipe'], env: benv }); }
  catch (e) { return finish(502, { error: 'could not start: ' + e.message }); }
  timer = setTimeout(() => { proc.kill(); nvKposStale(acct); finish(504, { error: 'No answer in 60 seconds. The bet may or may not have gone in: look at your Kalshi positions before trying again.' }); }, 60 * 1000);
  proc.stdout.on('data', c => { out += c; });
  proc.stderr.on('data', c => { err = (err + c).slice(-2000); });
  proc.on('error', e => finish(502, { error: 'could not start: ' + e.message }));
  proc.on('close', () => {
    let r = null;
    try { r = JSON.parse(out.trim().split('\n').pop()); } catch (_) { /* not JSON */ }
    // The script's own "not bet: ..." is a refusal (409), said in the log: it was a 502, which is also what
    // Railway answers when the server is down, and left no trace. No JSON at all is the script failing (502).
    if (!r) { console.log('[kalshi-bet] no answer', JSON.stringify({ label: row.label, player: row.player, err: err.trim().split('\n').pop() })); return finish(502, { error: (err.trim().split('\n').pop() || 'no answer') + '. The bet may or may not have gone in: look at your Kalshi positions before trying again.' }); }
    if (r.error || !r.bet) {
      console.log('[kalshi-bet] refused', JSON.stringify({ label: row.label, player: row.player, stake, why: r.error, ...(mem ? { who: acct.name } : {}) })); nvKposStale(acct);
      // The press read the legs again (Max, 12-3: the row stayed at +9.7% with BET $115 under "not bet: ... -0.5%"):
      // that row goes on the board and back to the page, so the row shows what the refusal says.
      const fresh = !ladder && r.row && r.row.key != null && B && B.rows.has(String(r.row.key)) && r.row.slip_x > 1 ? r.row : null;
      if (fresh) { fresh.type = 'row'; B.rows.set(String(fresh.key), fresh); nvSaveBoards(); }
      return finish(409, fresh ? { error: r.error || 'no answer', row: fresh, now: Date.now() } : { error: r.error || 'no answer' });
    }
    const noSide = 'the last bet landed on the No side of the combo. Close that position on Kalshi; the button stays off until this is fixed in the code.';
    if (mem) { if (r.bet.side === 'no') KA.setBetOff(acct, noSide); }
    else {
      if (r.bet.side === 'yes') NV_KBET.ok = true;
      else if (r.bet.side === 'no') NV_KBET.off = noSide;
      nvKbetSave();
    }
    nvKposStale(acct);   // the next read of positions is fresh
    console.log('[kalshi-bet]', JSON.stringify({ label: row.label, player: row.player, bet: r.bet, from: req.ip, ...(mem ? { who: acct.name } : {}) }));
    // The Open bets and Bet history pages are each account's own: a member's bet goes in their own book.
    if (!alt) nvKlogAdd(r.bet, league, ladder ? row : r.row || row, acct);   // for the Open bets page: the slip as it was priced when bought (by its ticker)
    if (!alt) nvLbRun(nvLbFor(acct), () => nvLedgerKalshi(r.bet, league, ladder ? row : r.row || row));   // and for the Bet history page: kept for good
    if (ladder) {
      // The Ladder row stays Novig's row: only Kalshi's price on it is new (what the bet was taken at).
      if (r.bet.x > 1 && row.fair_x > 1) {
        const p = 1 / row.fair_x, x = r.bet.x;
        Object.assign(row, { kalshi_x: x, kalshi_quote: r.bet.yes, kalshi_ev: x * p - 1, kalshi_qk: Math.max(0, (p * (x - 1) - (1 - p)) / (x - 1)) * 25, kalshi_at: Date.now() / 1000 });
        delete row.kalshi_why;
        nvSaveBoards();
      }
      return finish(200, { bet: r.bet, row, first, off: mem ? KA.betOff(acct) : NV_KBET.off, now: Date.now() });
    }
    if (r.row && B && B.rows.has(r.row.key)) { r.row.type = 'row'; if (KA.count() && !alt) r.row.via = acct.id; B.rows.set(r.row.key, r.row); nvSaveBoards(); }
    finish(200, { bet: r.bet, row: r.row, first, off: mem ? KA.betOff(acct) : NV_KBET.off, now: Date.now() });
  });
  proc.stdin.on('error', () => {});
  proc.stdin.end(JSON.stringify({ row: betRow, stake, min_x: x * 0.99, min_ev: 0 }));
});
// POST /api/nba/poly-bet { league, wide, key, stake, x } — the Bet button on a Polymarket row (Max, 12-2:
// "go for polymarket", the Kalshi button's twin). scan_polymarket.py --bet re-prices the legs, asks
// Polymarket for `stake` dollars and accepts the lowest answer if the slip still pays within 1% of x (the
// price on the row) and is not under today's fair value; what was bought is read off the account's position
// in the combo. Both passcodes (the Polymarket boards sit behind the Kalshi one). One bet at a time.
// Until one bet has been seen to land on the bought side of the combo a press stakes $2 whatever was asked
// (NV_PBET.ok, kept in poly_bet_state.json); a bet seen on the other side turns the button off.
// POLY_BET_MAX on the server, if set, caps one bet.
const NV_PBET_MAX = parseFloat(process.env.POLY_BET_MAX) >= 1 ? parseFloat(process.env.POLY_BET_MAX) : Infinity;
const NV_PBET_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'poly_bet_state.json') : null;
let NV_PBET = { ok: false, off: '' }, NV_PBET_BUSY = false;
try { if (NV_PBET_FILE) NV_PBET = Object.assign(NV_PBET, JSON.parse(require('fs').readFileSync(NV_PBET_FILE, 'utf8'))); } catch (_) { /* no bet placed yet */ }
const nvPbetSave = () => { if (NV_PBET_FILE) nvWriteWhole(NV_PBET_FILE, JSON.stringify(NV_PBET)); };
app.post('/api/nba/poly-bet', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  nvSoonRes(req, res, nvBetTicket((req.body || {}).ticket), true);
  const { league, wide, key } = req.body || {};
  let stake = Math.round(Number((req.body || {}).stake) * 100) / 100;
  const x = Number((req.body || {}).x);
  if (req.get('X-Kalshi-As')) return res.status(409).json({ error: 'The second account is Kalshi only: switch it off to bet on Polymarket. Nothing was bought.' });
  if (!nvPoly(league)) return res.status(400).json({ error: 'not a Polymarket board' });
  const acct = nvKalshiAuth(req, res);
  if (!acct) return;
  // A member of the Kalshi group buys on their own Polymarket account, never the owner's.
  const mem = !acct.owner;
  if (mem ? !KA.hasPoly(acct) : !nvPolyKeyed()) return res.status(mem ? 409 : 503).json({ error: mem ? 'Add your own Polymarket key on the Group page to bet on Polymarket from here.' : 'Polymarket key not set on the server' });
  const poff = mem ? KA.betOff(acct, 'polymarket') : NV_PBET.off;
  if (poff) return res.status(409).json({ error: 'Polymarket betting is off: ' + poff });
  const penv = nvAcctEnv(acct);
  if (!penv) return res.status(409).json({ error: 'Your key can\'t be read: add it again on the Group page.' });
  const B = NV_BOARDS.get(`${league}:${wide ? 1 : 0}`), row = nvRowOf(league, wide, key);
  if (!row) return res.status(404).json({ error: 'that slip is no longer on the board' });
  if (!(stake >= 1) || !(x > 1)) return res.status(400).json({ error: 'a stake of $1 or more and the row\'s price are needed' });
  const first = !mem && !NV_PBET.ok;
  if (first) stake = Math.min(stake, 2);
  if (stake > NV_PBET_MAX) return res.status(400).json({ error: `the most one bet can be is $${NV_PBET_MAX}` });
  const busyKey = 'p:' + acct.id;
  if (mem ? NV_KBET_MBUSY.has(busyKey) : NV_PBET_BUSY) return res.status(429).json({ error: 'another bet is being placed' });
  if (mem) NV_KBET_MBUSY.add(busyKey); else NV_PBET_BUSY = true;
  let out = '', err = '', done = false, timer = null, proc;
  const finish = (code, body) => { if (done) return; done = true; if (mem) NV_KBET_MBUSY.delete(busyKey); else NV_PBET_BUSY = false; clearTimeout(timer); res.status(code).json(body); };
  try { proc = require('child_process').spawn(PYTHON, [PM_PY, '--bet', '--league', NV_PY_LEAGUE(league)], { stdio: ['pipe', 'pipe', 'pipe'], env: penv }); }
  catch (e) { return finish(502, { error: 'could not start: ' + e.message }); }
  timer = setTimeout(() => { proc.kill(); nvPposStale(acct); finish(504, { error: 'No answer in 75 seconds. The bet may or may not have gone in: look at your Polymarket positions before trying again.' }); }, 75 * 1000);
  proc.stdout.on('data', c => { out += c; });
  proc.stderr.on('data', c => { err = (err + c).slice(-2000); });
  proc.on('error', e => finish(502, { error: 'could not start: ' + e.message }));
  proc.on('close', () => {
    let r = null;
    try { r = JSON.parse(out.trim().split('\n').pop()); } catch (_) { /* not JSON */ }
    if (!r) { console.log('[poly-bet] no answer', JSON.stringify({ label: row.label, player: row.player, err: err.trim().split('\n').pop() })); return finish(502, { error: (err.trim().split('\n').pop() || 'no answer') + '. The bet may or may not have gone in: look at your Polymarket positions before trying again.' }); }
    if (r.error || !r.bet) {
      console.log('[poly-bet] refused', JSON.stringify({ label: row.label, player: row.player, stake, why: r.error, ...(mem ? { who: acct.name } : {}) })); nvPposStale(acct);
      // The press read the legs again (Max, 12-3: the row stayed at +9.7% with BET $115 under "not bet: ... -0.5%"):
      // that row goes on the board and back to the page, so the row shows what the refusal says.
      const fresh = r.row && r.row.key != null && B && B.rows.has(String(r.row.key)) && r.row.slip_x > 1 ? r.row : null;
      if (fresh) { fresh.type = 'row'; B.rows.set(String(fresh.key), fresh); nvSaveBoards(); }
      return finish(409, fresh ? { error: r.error || 'no answer', row: fresh, now: Date.now() } : { error: r.error || 'no answer' });
    }
    const wrong = 'the last bet landed on the wrong side of the combo (a negative position). Close it on Polymarket; the button stays off until this is fixed in the code.';
    if (mem) { if (r.bet.side === 'no') KA.setBetOff(acct, wrong, 'polymarket'); }
    else {
      if (r.bet.side === 'yes') NV_PBET.ok = true;
      else if (r.bet.side === 'no') NV_PBET.off = wrong;
      nvPbetSave();
    }
    console.log('[poly-bet]', JSON.stringify({ label: row.label, player: row.player, bet: r.bet, from: req.ip, ...(mem ? { who: acct.name } : {}) }));
    nvPposStale(acct);   // the next read of the account is fresh
    nvLbRun(nvLbFor(acct), () => nvLedgerPoly(r.bet, league, r.row || row));   // for the Bet history page (the caller's own): kept for good
    if (r.row && B && B.rows.has(r.row.key)) { r.row.type = 'row'; B.rows.set(r.row.key, r.row); nvSaveBoards(); }
    finish(200, { bet: r.bet, row: r.row, first, off: mem ? KA.betOff(acct, 'polymarket') : NV_PBET.off, now: Date.now() });
  });
  proc.stdin.on('error', () => {});
  proc.stdin.end(JSON.stringify({ row: nvBetRow(league, row), stake, min_x: x * 0.99, min_ev: 0 }));   // at its legs' newest reads
});
// GET /api/nba/poly-positions — the Polymarket account's open combo positions (scan_polymarket.py --positions),
// for the Polymarket tab's player cards and row lines as kalshi-positions is the Kalshi tab's (Max, 12-2: "Poly
// should just match Kalshi ... And pull my bets as well"). Both passcodes. Read once a minute at most; a bet
// clears the copy so the next read is fresh.
let NV_PPOS = { at: 0, list: [], error: null, busy: null };
let NV_PPOS_GEN = 0;
// A member of the Kalshi group: their own Polymarket account, read with their own key (one state each).
const NV_PPOS_M = new Map();
const nvPposStale = acct => { if (acct && !acct.owner) { const P = NV_PPOS_M.get(acct.id); if (P) { P.gen++; P.at = 0; } return; } NV_PPOS_GEN++; NV_PPOS.at = 0; };
function nvPposReadM(acct) {
  if (!NV_PPOS_M.has(acct.id)) NV_PPOS_M.set(acct.id, { at: 0, list: [], error: null, busy: null, gen: 0 });
  const P = NV_PPOS_M.get(acct.id), env = KA.hasPoly(acct) ? nvAcctEnv(acct) : null;
  if (!env) { Object.assign(P, { at: Date.now(), list: [], error: 'no Polymarket key of yours in the group', busy: null }); return Promise.resolve(P); }
  if (Date.now() - P.at < 60 * 1000) return Promise.resolve(P);
  if (P.busy && P.busyGen !== P.gen) return P.busy.then(() => nvPposReadM(acct));   // begun before a bet: read again (as nvKposRead)
  if (!P.busy) {
    const gen = P.gen;
    P.busyGen = gen;
    P.busy = new Promise(done => {
      require('child_process').execFile(PYTHON, [PM_PY, '--positions'], { timeout: 60 * 1000, maxBuffer: 8 << 20, env }, (e, out, err) => {
        let list = null;
        try { list = JSON.parse(String(out).trim().split('\n').pop()); } catch (_) { /* not JSON */ }
        if (Array.isArray(list)) Object.assign(P, { at: gen === P.gen ? Date.now() : 0, list, error: null, busy: null });
        else Object.assign(P, { at: Date.now(), error: String(err || (e && e.message) || 'no answer').trim().split('\n').pop().slice(0, 200), busy: null });
        done(P);
      });
    });
  }
  return P.busy;
}
const nvPolyKeyed = () => !!(process.env.POLYMARKET_KEY_ID && process.env.POLYMARKET_SECRET_KEY);
function nvPposRead() {
  if (!nvPolyKeyed()) { NV_PPOS = { at: Date.now(), list: [], error: 'Polymarket key not set on the server', busy: null }; return Promise.resolve(); }
  if (Date.now() - NV_PPOS.at < 60 * 1000) return Promise.resolve();
  if (NV_PPOS.busy && NV_PPOS.busyGen !== NV_PPOS_GEN) return NV_PPOS.busy.then(() => nvPposRead());   // begun before a bet: read again (as nvKposRead)
  if (!NV_PPOS.busy) {
    const gen = NV_PPOS_GEN;
    NV_PPOS.busyGen = gen;
    NV_PPOS.busy = new Promise(done => {
      require('child_process').execFile(PYTHON, [PM_PY, '--positions'], { timeout: 60 * 1000, maxBuffer: 8 << 20 }, (e, out, err) => {
        let list = null;
        try { list = JSON.parse(String(out).trim().split('\n').pop()); } catch (_) { /* not JSON */ }
        if (Array.isArray(list)) NV_PPOS = { at: gen === NV_PPOS_GEN ? Date.now() : 0, list, error: null, busy: null };
        else NV_PPOS = { at: Date.now(), list: NV_PPOS.list, error: String(err || (e && e.message) || 'no answer').trim().split('\n').pop().slice(0, 200), busy: null };
        done();
      });
    });
  }
  return NV_PPOS.busy;
}
app.get('/api/nba/poly-positions', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const acct = nvKalshiAuth(req, res);
  if (!acct) return;
  if (!acct.owner) return nvPposReadM(acct).then(P => res.json({ positions: P.list, error: P.error, at: P.at, now: Date.now() }));
  nvPposRead().then(() => res.json({ positions: NV_PPOS.list, error: NV_PPOS.error, at: NV_PPOS.at, now: Date.now() }));
});
// The markets a Polymarket row is on, and the side of each (a sell leg is "no"), as a held combo's legs are keyed.
const nvPolyLegKey = row => (row && row.book === 'polymarket' && Array.isArray(row.legs) && row.legs.length ? nvLegKey(row.legs.map(L => ({ id: L.id, side: L.sell ? 'no' : 'yes' }))) : '');
// GET /api/nba/kalshi-positions — the account's open combo positions on
// Kalshi (scan_kalshi.py --positions), for the Kalshi page's "On Kalshi"
// strip and row lines. Both passcodes. Read once a minute at most; a bet
// clears the copy so the next read is fresh.
// NV_KPOS is the owner's account. A Kalshi group's members each have theirs (nvKposOf), read with their own key.
let NV_KPOS = { at: 0, list: [], error: null, busy: null };
const NV_KPOS_M = new Map();   // member id -> the same, and its gen
// Counted up by every bet (nvKposStale): a read of the account that began before a bet holds the list from
// before it, and is not kept as a fresh one (the page's read 2.5 s after a bet got the old list for a minute).
let NV_KPOS_GEN = 0;
const nvKposOf = acct => {
  if (!acct || acct.owner) return NV_KPOS;
  if (!NV_KPOS_M.has(acct.id)) NV_KPOS_M.set(acct.id, { at: 0, list: [], error: null, busy: null, gen: 0 });
  return NV_KPOS_M.get(acct.id);
};
const nvKposStale = acct => { if (!acct || acct.owner) { NV_KPOS_GEN++; NV_KPOS.at = 0; } else { const P = nvKposOf(acct); P.gen++; P.at = 0; } };
// Resolves once the account's positions are no more than a minute old (one read at a time). acct: the owner's when none.
// A read already under way that began before the latest bet is waited out and the account read again: the page's
// read 2.5 s after a bet joined it, got the list from before the bet and showed "Nothing in yet" for a minute
// (Max, 12-4, Compare after a Kalshi Bet: "This takes a while to sync").
function nvKposRead(acct) {
  const mem = !!acct && !acct.owner, P0 = nvKposOf(acct), cur = mem ? P0.gen : NV_KPOS_GEN;
  if (Date.now() - P0.at < 60 * 1000) return Promise.resolve();
  if (P0.busy && P0.busyGen !== cur) return P0.busy.then(() => nvKposRead(acct));
  if (!P0.busy) {
    const gen = cur, env = nvAcctEnv(acct);
    P0.busyGen = gen;
    const set = v => { if (mem) Object.assign(P0, v); else NV_KPOS = v; };
    P0.busy = new Promise(done => {
      if (!env) { set({ at: Date.now(), list: [], error: 'your Kalshi key can\'t be read: add it again on the Group page', busy: null }); return done(); }
      require('child_process').execFile(PYTHON, [NV_KALSHI_PY, '--positions'], { timeout: 45 * 1000, maxBuffer: 4 << 20, env }, (e, out, err) => {
        let list = null;
        try { list = JSON.parse(String(out).trim().split('\n').pop()); } catch (_) { /* not JSON */ }
        const fresh = gen === (mem ? P0.gen : NV_KPOS_GEN);
        if (Array.isArray(list)) set({ at: fresh ? Date.now() : 0, list, error: null, busy: null });
        else set({ at: Date.now(), list: nvKposOf(acct).list, error: String(err || (e && e.message) || 'no answer').trim().split('\n').pop().slice(0, 200), busy: null });
        done();
      });
    });
  }
  return P0.busy;
}
// GET /api/nba/kalshi-tier — the Kalshi key's API usage tier and token budgets (scan_kalshi.py --tier).
// POST the same — asks Kalshi for the permanent Advanced tier first (--upgrade; Max, 12-1: the pass is
// held to Basic's 100 write tokens a second). Both behind the Kalshi passcode.
const nvKTier = upgrade => (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const acct = nvKalshiAuth(req, res);   // the caller's own key (a Kalshi group)
  if (!acct) return;
  const env = nvAcctEnv(acct);
  if (!env) return res.status(409).json({ error: 'your Kalshi key can\'t be read: add it again on the Group page' });
  // ?order=1: one 1-cent resting order is placed through the API first and left on the book (scan_kalshi.py --api-order); the page asks before sending it.
  require('child_process').execFile(PYTHON, [NV_KALSHI_PY, upgrade ? '--upgrade' : '--tier'].concat(upgrade && req.query.order === '1' ? ['--api-order'] : []), { timeout: 45 * 1000, maxBuffer: 1 << 20, env }, (e, out, err) => {
    let d = null;
    try { d = JSON.parse(String(out).trim().split('\n').pop()); } catch (_) { /* said below */ }
    if (upgrade) console.log('[kalshi] tier upgrade asked', JSON.stringify({ order: d && d.order, answer: d && d.upgrade, tier: d && d.tier, from: req.ip }));
    res.status(d ? 200 : 502).json(d || { error: (String(err || (e && e.message) || 'no answer').trim().split('\n').pop()).slice(0, 300) });
  });
};
// GET /api/nba/kalshi-alt — the name of the owner's second Kalshi account ('' with none, or for anyone else): the
// pages show its button with it. The Bet press sends its id back as X-Kalshi-As.
app.get('/api/nba/kalshi-alt', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const c = nvCheck(req, 'kalshi', true), a = c.ok && c.acct.owner ? KA.alt : null;
  res.json({ name: a ? a.name : '', id: a ? a.id : '' });
});
app.get('/api/nba/kalshi-tier', nvKTier(false));
app.post('/api/nba/kalshi-tier', nvKTier(true));

// ---- The Kalshi group (docs/kalshi_group_plan.md): who you are, invites, joining, your key, the members ----
// Every route is behind the scanner passcode (X-Scan-Key). A member's keys are never sent back.
// A key as pasted, asked of Kalshi (and of Polymarket, when one is given) before anything is kept: { tier } or { error }.
let NV_GJOIN = 0;
function nvKeyTry(f) {
  const base = Object.assign({}, process.env, { KALSHI_KEY_ID: String(f.keyId || '').trim(), KALSHI_PRIVATE_KEY: String(f.pem || '').trim(), KALSHI_ACCOUNT: '' });
  delete base.POLYMARKET_KEY_ID; delete base.POLYMARKET_SECRET_KEY;
  const run = (script, args, env) => new Promise(ok => require('child_process').execFile(PYTHON, [script].concat(args), { timeout: 45 * 1000, maxBuffer: 1 << 20, env }, (e, out, err) => {
    const last = String(out || '').trim().split('\n').pop();
    ok({ e, last, err: String(err || (e && e.message) || '').trim().split('\n').pop().slice(0, 300) });
  }));
  const kalshi = f.keyId == null && f.pem == null ? Promise.resolve({ tier: null, skip: true }) : run(NV_KALSHI_PY, ['--tier'], base).then(r => {
    let d = null; try { d = JSON.parse(r.last); } catch (_) { /* below */ }
    if (d && d.tier && !d.error) return { tier: d.tier };
    return { error: 'Kalshi did not accept that key: ' + ((d && d.error) || r.err || 'no answer').slice(0, 200) };
  });
  const poly = !f.polyKeyId ? Promise.resolve({}) : run(PM_PY, ['--check'], Object.assign({}, base, { POLYMARKET_KEY_ID: String(f.polyKeyId).trim(), POLYMARKET_SECRET_KEY: String(f.polySecret || '').trim() }))
    .then(r => (/key accepted/.test(r.last) ? {} : { error: 'Polymarket did not accept that key: ' + (r.err || r.last || 'no answer').slice(0, 200) }));
  return Promise.all([kalshi, poly]).then(([k, p]) => (k.error || p.error ? { error: k.error || p.error } : { tier: k.tier }));
}
// The pasted fields a join or a change may carry (nothing else is read).
const nvGroupFields = b => {
  const f = {};
  for (const k of ['name', 'pass', 'keyId', 'pem', 'polyKeyId', 'polySecret']) if (b && b[k] != null) f[k] = String(b[k]).slice(0, 10000);
  if (b && b.pool != null) f.pool = !!b.pool;
  return f;
};
const nvGroupOff = res => (KA.enabled ? false : (res.status(409).json({ error: 'the group is off: ' + KA.vaultWhy, enabled: false }), true));
// GET /api/kalshi/group/me — who the Kalshi passcode is, and this week's count on their key.
app.get('/api/kalshi/group/me', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const acct = nvKalshiAuth(req, res);
  if (!acct) return;
  const C = nvCreated(), mine = acct.owner ? null : KA.list().find(m => m.id === acct.id);
  res.json({ enabled: KA.enabled, why: KA.vaultWhy, members: KA.count(), cap: NV_COMBO_CAP.kalshi, polyCap: NV_COMBO_CAP.polymarket,
    me: Object.assign({ id: acct.id, name: acct.owner ? KA.owner.name : acct.name, owner: !!acct.owner,
      created: KA.count() ? (C.byAcct[acct.id] || 0) : C.kalshi, polyCreated: KA.count() ? (C.byPoly[acct.id] || 0) : C.polymarket,
      keyOk: acct.owner ? nvOwnerKeyed() : !!(mine && mine.keyOk), polyOk: KA.hasPoly(acct) },
      mine ? { pool: mine.pool, tier: mine.tier, joined: mine.joined, checked: mine.checked, betOff: mine.betOff } : {}) });
});
// GET /api/kalshi/group/invite?code= — who an invite is for (the join page); POST { name } makes one (the owner).
app.get('/api/kalshi/group/invite', (req, res) => {
  if (!nvBetsAuth(req, res) || nvGroupOff(res)) return;
  const name = KA.inviteName(String(req.query.code || ''));
  if (!name) return res.status(404).json({ error: 'that invite is spent or out of date: ask the owner for a new one' });
  res.json({ name });
});
app.post('/api/kalshi/group/invite', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const acct = nvOwnerAuth(req, res);
  if (!acct || nvGroupOff(res)) return;
  const r = KA.invite((req.body || {}).name);
  if (r.error) return res.status(400).json(r);
  console.log('[kalshi] group: invite made for ' + r.name);
  res.json(Object.assign(r, { link: '/kalshi_group.html?invite=' + encodeURIComponent(r.code) }));
});
// POST /api/kalshi/group/join { code, name, pass, keyId, pem, polyKeyId?, polySecret?, pool } — the key is asked of
// Kalshi first; nothing is kept unless it answers. One join at a time.
app.post('/api/kalshi/group/join', (req, res) => {
  if (!nvBetsAuth(req, res) || nvGroupOff(res)) return;
  const b = req.body || {}, f = nvGroupFields(b), code = String(b.code || '');
  if (!KA.inviteName(code)) return res.status(404).json({ error: 'that invite is spent or out of date: ask the owner for a new one' });
  if (!f.keyId || !f.pem) return res.status(400).json({ error: 'paste your Kalshi key ID and private key' });
  if (f.polyKeyId && !f.polySecret) return res.status(400).json({ error: 'paste the Polymarket secret key too, or leave both Polymarket boxes empty' });
  const why = KA.passWhy(f.pass) || KA.keyWhy(f.keyId, f.pem) || (f.polyKeyId ? KA.polyWhy(f.polyKeyId, f.polySecret) : '');
  if (why) return res.status(400).json({ error: why });
  if (NV_GJOIN > Date.now()) return res.status(429).json({ error: 'another key is being checked: try again in a moment' });
  NV_GJOIN = Date.now() + 60 * 1000;
  nvKeyTry(f).then(t => {
    NV_GJOIN = 0;
    if (t.error) return res.status(400).json({ error: t.error });
    const r = KA.join(code, Object.assign(f, { tier: t.tier }));
    if (r.error) return res.status(400).json(r);
    NV_CREATED.at = 0;
    console.log('[kalshi] group: ' + r.member.name + ' joined (' + (f.polyKeyId ? 'Kalshi and Polymarket keys' : 'Kalshi key') + ', tier ' + t.tier + ')');
    res.json({ member: r.member, tier: t.tier });
  });
});
// GET /api/kalshi/group/members — the owner's list: each member's name, whether the key reads, the pool, this week's count.
app.get('/api/kalshi/group/members', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const acct = nvOwnerAuth(req, res);
  if (!acct) return;
  const C = nvCreated();
  res.json({ enabled: KA.enabled, cap: NV_COMBO_CAP.kalshi, polyCap: NV_COMBO_CAP.polymarket,
    owner: { id: 'owner', name: KA.owner.name, keyOk: nvOwnerKeyed(), pool: KA.ownerPool(), pooled: nvOwnerPooled(), polyOk: nvPolyKeyed(), created: C.byAcct.owner || 0, polyCreated: C.byPoly.owner || 0 },
    members: KA.list(C.byAcct).map(m => Object.assign(m, { polyCreated: C.byPoly[m.id] || 0 })) });
});
// POST /api/kalshi/group/owner-pool { pool } — the owner's own Kalshi key in or out of the scans' pool.
app.post('/api/kalshi/group/owner-pool', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const acct = nvOwnerAuth(req, res);
  if (!acct) return;
  KA.setOwnerPool(!!(req.body || {}).pool);
  NV_CREATED.at = 0;
  console.log('[kalshi] group: the owner\'s Kalshi key is ' + (KA.ownerPool() ? 'in' : 'out of') + ' the scans\' pool');
  res.json({ pool: KA.ownerPool(), pooled: nvOwnerPooled() });
});
// DELETE /api/kalshi/group/members/:id — the owner takes a member out (their keys are deleted).
app.delete('/api/kalshi/group/members/:id', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const acct = nvOwnerAuth(req, res);
  if (!acct) return;
  const id = String(req.params.id || ''), name = KA.nameOf(id);
  if (!KA.ID_RE.test(id) || !KA.remove(id)) return res.status(404).json({ error: 'no such member' });
  NV_KPOS_M.delete(id); NV_PPOS_M.delete(id); nvLbDrop(id);   // (their positions, and their bets and Pikkit session)
  NV_CREATED.at = 0;
  console.log('[kalshi] group: ' + name + ' removed by the owner');
  res.json({ removed: id });
});
// POST /api/kalshi/group/me { pool?, name?, pass?, keyId?+pem?, polyKeyId?+polySecret? (both '' takes it off) } — a member's own changes.
app.post('/api/kalshi/group/me', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const acct = nvKalshiAuth(req, res);
  if (!acct || nvGroupOff(res)) return;
  if (acct.owner) return res.status(400).json({ error: 'the owner\'s keys are the server\'s own (KALSHI_KEY_ID, POLYMARKET_KEY_ID)' });
  const f = nvGroupFields(req.body);
  if ((f.keyId != null) !== (f.pem != null)) return res.status(400).json({ error: 'paste both the key ID and the private key' });
  if (f.polyKeyId && !f.polySecret) return res.status(400).json({ error: 'paste the Polymarket secret key too' });
  const ask = f.keyId != null || f.polyKeyId;
  if (ask && NV_GJOIN > Date.now()) return res.status(429).json({ error: 'another key is being checked: try again in a moment' });
  if (ask) NV_GJOIN = Date.now() + 60 * 1000;
  (ask ? nvKeyTry(f) : Promise.resolve({})).then(t => {
    if (ask) NV_GJOIN = 0;
    if (t.error) return res.status(400).json({ error: t.error });
    const r = KA.update(acct.id, Object.assign(f, t.tier ? { tier: t.tier } : {}));
    if (r.error) return res.status(400).json(r);
    if (f.keyId != null) NV_KPOS_M.delete(acct.id);
    if (f.polyKeyId != null) NV_PPOS_M.delete(acct.id);
    NV_CREATED.at = 0;
    res.json({ member: r.member, tier: t.tier || null });
  });
});
// DELETE /api/kalshi/group/me — a member leaves (their keys are deleted).
app.delete('/api/kalshi/group/me', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const acct = nvKalshiAuth(req, res);
  if (!acct) return;
  if (acct.owner) return res.status(400).json({ error: 'the owner can\'t leave: take members out instead' });
  KA.remove(acct.id);
  NV_KPOS_M.delete(acct.id); NV_PPOS_M.delete(acct.id); nvLbDrop(acct.id);
  NV_CREATED.at = 0;
  console.log('[kalshi] group: ' + acct.name + ' left');
  res.json({ left: true });
});
// The bets' routes: the request is answered in its caller's book (the Kalshi passcode's account; the owner's with
// none, and the route's own check then refuses what needs one). Asked quietly here: the route's own check counts a wrong one.
app.use(['/api/nba/bet-ledger', '/api/nba/open-bets', '/api/nba/kalshi-positions', '/api/nba/pikkit-sync', '/api/nba/pikkit-connect', '/api/nba/pikkit-history', '/api/nba/pikkit-probe'], (req, res, next) => {
  const c = req.get('X-Kalshi-Key') ? nvCheck(req, 'kalshi', true) : null;
  nvLbRun(nvLbFor(c && c.ok ? c.acct : null), next);
});
app.get('/api/nba/kalshi-positions', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const acct = nvKalshiAuth(req, res);
  if (!acct) return;
  // A member of the Kalshi group: their own account's positions, and their own bets' records (their book).
  if (nvLb() !== nvLbFor(acct)) return res.status(500).json({ error: 'the request is not in your own bets: try again' });
  // `file`: the open bets a tracker's picture or export file brought in that are no note of a device and not on
  // Kalshi (Max, 12-2, a player's header short of his picture's Novig bets: "Not adding all the bets together
  // for a player"). The page counts them on their player with the positions and its own notes.
  const now = Date.now();
  const file = Object.values(nvLb().ledger).filter(b => b && b.via === 'export' && !b.res && b.book !== 'kalshi' && b.stake > 0 && b.player && (b.starts ? b.starts + 5 * 3600000 : b.at + 36 * 3600000) > now)
    .map(b => ({ player: b.player, stake: b.stake, x: b.x || null, label: b.label || '', book: b.book, starts: b.starts || null }));
  // `synced`: each device note the book's own record (Pikkit, an export file) has since given its dollars and price,
  // by the note's id: a flagged "I bet" holds $0 on the device until then.
  const synced = {};
  for (const b of Object.values(nvLb().ledger)) if (b && b.via === 'note' && b.xid && b.stake > 0 && !b.res && String(b.id || '').startsWith('n:')) synced[b.id.slice(2)] = { stake: b.stake, x: b.x || null };
  nvKposRead(acct).then(() => { const P = nvKposOf(acct); res.json({ positions: P.list, error: P.error, at: P.at, now: Date.now(), file, synced }); });
});

// ---- Open bets (public/open_bets.html) --------------------------------------
// POST /api/nba/open-bets { bets } — every open bet at today's fair value, for
// the Open bets page (Max, 11-29: a dashboard that reviews all open bets vs
// current lines and gives an expected profit). Two lists make up "open bets":
//   Kalshi   the account's open combo positions (read with the owner's key, so
//            only when the request carries the Kalshi passcode too);
//   Novig    Novig has no account to read: the "I bet" notes the scanner page
//            keeps on each device, which the page sends here as `bets`. Nothing
//            about them is kept on the server.
// Each bet needs the slip's row (its legs and the correlation behind its fair
// value) to be priced again: the row a Kalshi bet was bought on (NV_KLOG), the
// copy a note carries, or a board's row with the same legs, the board's own
// copy first as the most recently priced. Rows are then re-priced without
// asking anyone for a quote (scan.py / scan_kalshi.py --review): NBA, NFL and
// NHL legs are re-read off Novig's catalog, Kalshi NBA and NFL legs off
// Kalshi's public books, and the joint rebuilt at the row's own correlation.
// A row that can't be re-read (soccer and college fair values, a game under
// way, a closed line) keeps the fair value it was last priced at, with when.
// Nothing here trades, and no pass is started.
// One review at a time; the same question inside a minute gets the same answer.
const NV_KLOG_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'kalshi_bet_rows.json') : null;
let NV_KLOG = {};   // combo ticker -> { league, row, bets: [{ stake, x, p, at }] }: the row each Kalshi bet was bought on
try { if (NV_KLOG_FILE) NV_KLOG = JSON.parse(require('fs').readFileSync(NV_KLOG_FILE, 'utf8')) || {}; } catch (_) { /* no bet logged yet */ }
// (a member's buys under their own key: two accounts can hold the same combo)
const nvKlogKey = (acct, ticker) => (acct && !acct.owner ? 'm:' + acct.id + ':' : '') + ticker;
function nvKlogAdd(bet, league, row, acct) {
  if (!bet || !bet.ticker || bet.side === 'no' || !row) return;
  const k = nvKlogKey(acct, bet.ticker), e = NV_KLOG[k] || (NV_KLOG[k] = { bets: [] });
  e.league = league;
  e.row = JSON.parse(JSON.stringify(row));
  e.bets.push({ stake: bet.stake, x: bet.x, p: row.fair_x > 1 ? 1 / row.fair_x : row.j, at: Date.now() });
  for (const [t, v] of Object.entries(NV_KLOG)) if (!v.bets.some(b => b.at > Date.now() - 14 * 86400000)) delete NV_KLOG[t];
  if (NV_KLOG_FILE) nvWriteWhole(NV_KLOG_FILE, JSON.stringify(NV_KLOG));
}
const nvLegKey = legs => legs.map(L => `${L.id}:${L.side}`).sort().join('|');
// The Kalshi markets a row is held through: a Kalshi row's own legs, a Ladder row's Kalshi look.
const nvRowLegKey = row => !row ? '' : row.book === 'kalshi' && Array.isArray(row.legs) && row.legs.length ? nvLegKey(row.legs.map(L => ({ id: L.id, side: L.yes === false ? 'no' : 'yes' })))
  : Array.isArray(row.kalshi_legs) && row.kalshi_legs.length ? nvLegKey(row.kalshi_legs.map(L => ({ id: L.id, side: 'yes' }))) : '';
const nvAgo = ms => { const m = Math.max(0, Math.round((Date.now() - ms) / 60000)); return m < 90 ? m + ' min ago' : m < 2880 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
const nvProbOf = fair => (Number.isFinite(fair) && fair !== 0 ? (fair > 0 ? 100 / (fair + 100) : -fair / (100 - fair)) : null);
// Which script re-prices a board's rows, and as which league: null where the fair value can't be re-read.
function nvReviewer(board, row) {
  const lg = NV_PY_LEAGUE(board);
  // (a college or soccer row is not read again off its own book, but is held to Kalshi's book on the markets the bet is on)
  if (nvPoly(board) || row.book === 'polymarket') return null;   // a Polymarket row's legs are not Kalshi markets
  if (row.book === 'kalshi' || nvKalshi(board)) return ['nba', 'nfl', 'nhl', 'cbb', 'cfb', 'soccer'].includes(lg) ? { py: NV_KALSHI_PY, lg } : null;
  if (NV_OWN_SCRIPT[board]) return null;
  return ['nba', 'nfl', 'nhl'].includes(lg) ? { py: NV_SCAN_PY, lg } : null;
}
function nvReviewRun(py, lg, rows) {
  return new Promise(done => {
    let out = '', err = '', over = false, proc;
    const end = v => { if (over) return; over = true; clearTimeout(timer); done(v); };
    try { proc = require('child_process').spawn(PYTHON, [py, '--review', '--league', lg], { stdio: ['pipe', 'pipe', 'pipe'] }); }
    catch (e) { return done({ error: 'could not start: ' + e.message }); }
    const timer = setTimeout(() => { proc.kill(); end({ error: 'no answer in 90 seconds' }); }, 90 * 1000);
    proc.stdout.on('data', c => { out += c; });
    proc.stderr.on('data', c => { err = (err + c).slice(-2000); });
    proc.on('error', e => end({ error: 'could not start: ' + e.message }));
    proc.on('close', () => {
      let list = null;
      try { list = JSON.parse(out.trim().split('\n').pop()); } catch (_) { /* not JSON */ }
      end(Array.isArray(list) && list.length === rows.length ? list : { error: err.trim().split('\n').pop() || 'no answer' });
    });
    proc.stdin.on('error', () => {});
    proc.stdin.end(JSON.stringify(rows));
  });
}
const NV_KSTAT = { KXNBAPTS: 'points', KXNBAREB: 'rebounds', KXNBAAST: 'assists', KXNBA3PT: 'threes', KXNBAPRA: 'PRA', KXNBAPR: 'pts + reb', KXNBAPA: 'pts + ast', KXNBARA: 'reb + ast',
  KXNFLREC: 'receptions', KXNFLRECYDS: 'rec yards', KXNFLTD: 'TD', KXNFLPASSATT: 'pass att', KXNFLPASSCOMP: 'completions', KXNFLPASSYDS: 'pass yards', KXNFLPASSTDS: 'pass TD',
  KXNFLRSHATT: 'carries', KXNFLRSHYDS: 'rush yards', KXNFLRRYDS: 'rush + rec yards', KXNFLPASSINT: 'INT',
  KXNHLGOAL: 'goals', KXNHLAST: 'assists', KXNHLPTS: 'points' };
const nvLegText = L => String(L.text || (L.stat && L.line != null ? `${L.side === 'under' ? 'under' : 'over'} ${L.line} ${L.stat}` : '') || '');
// Each leg's fair chance when the bet was made (Max, 12-1: save the FV of each line so we can track which ones
// move). The ledger keeps every bet's slip as it was bought, each leg with its fair chance (nvLedgerSlip); a
// slip bought more than once is its bets' own, by stake. Returned as a lookup by the leg's words, and in order.
function nvLegsWhenBet(entries) {
  const by = new Map(), first = [];
  for (const b of entries) {
    const w = b.stake > 0 ? Number(b.stake) : 1;
    const ls = Array.isArray(b.legs) ? b.legs : [], same = new Set(ls.map(L => String((L || {}).text || '').slice(0, 80))).size < ls.length;
    // (two legs with the same words, as two teammates' "25+ points": told apart by their place, Max, 12-1)
    ls.forEach((L, i) => {
      if (!(L && L.p > 0 && L.p < 1)) return;
      const t = (same ? i + '|' : '') + String(L.text || '').slice(0, 80), o = by.get(t) || by.set(t, { w: 0, s: 0 }).get(t);
      o.w += w; o.s += w * L.p;
      if (b === entries[0]) first[i] = L.p;
    });
  }
  return entries.length ? { of: (text, i, n) => { const o = by.get(String(text || '').slice(0, 80)) || by.get(i + '|' + String(text || '').slice(0, 80)); return o ? o.s / o.w : entries.length === 1 && entries[0].legs.length === n && first[i] ? first[i] : null; } } : null;
}
// A started bet's fair value: the ledger's close (nvLedgerClose: the slip priced again in the last quarter hour
// before its game), the bets' own by stake where a slip was bought more than once, each leg's by its market.
// null where no entry has one (a board that is not read again, a bet from before the ledger).
function nvCloseOf(entries) {
  const had = (entries || []).filter(b => b && b.close && b.close.p > 0 && b.close.p < 1);
  if (!had.length) return null;
  const w = b => (b.stake > 0 ? Number(b.stake) : 1), last = had.reduce((a, b) => (b.close.at > a.close.at ? b : a));
  const legs = new Map();
  ((last.row && last.row.legs) || []).forEach((L, i) => { const q = (last.close.legs || [])[i]; if (L && L.id && q > 0 && q < 1) legs.set(String(L.id), q); });
  return { p: had.reduce((t, b) => t + w(b) * b.close.p, 0) / had.reduce((t, b) => t + w(b), 0), at: last.close.at, legs };
}
const nvLegsOfRow = row => (row && Array.isArray(row.legs) ? [{ stake: 1, legs: row.legs.map(L => ({ text: nvLegText(L), p: L.p })) }] : []);
async function nvOpenBets(notes, kalshiOk, acct) {   // acct: the Kalshi passcode's account (kalshiOk): its own positions, in its own book
  const now = Date.now(), items = [];
  // every board's rows, to find a bet's slip as the boards have it now
  const board = [];
  for (const [k, B] of NV_BOARDS) { const [league, wide] = k.split(':'); for (const row of B.rows.values()) board.push({ league, wide, row }); }
  // The same slip on any board (the same player, and each leg's stat, line and side), the newest copy: a board not
  // scanned for a while (a Polymarket board is fetched by hand) holds a fair value the boards on Auto-scan have
  // moved on from (Max, 12-3: My bets at +194 off the Polymarket board two hours old, the Novig board at +180).
  const legSig = nvLegSig, slipSig = nvSlipSig;
  const newestOf = new Map();
  for (const x of board) { const k = slipSig(x.row), had = k && newestOf.get(k); if (k && (x.row.fair_x > 1 || (x.row.j > 0 && x.row.j < 1)) && (!had || (x.row.at || 0) > (had.row.at || 0))) newestOf.set(k, x); }
  const onBoard = (league, key) => { const hit = board.filter(x => x.league === league && x.row.key === key).sort((a, b) => (b.row.at || 0) - (a.row.at || 0))[0]; return hit ? hit.row : null; };
  // A note is open until about five hours after its game starts (a day after it was saved where it has no start), as on the scanner page.
  const live = (Array.isArray(notes) ? notes : []).filter(b => b && typeof b === 'object' && Number(b.stake) > 0 && !nvUnbetHas('n:' + b.id) &&   // (a note let go: nvPikkitUnbet, nvKalshiUnbet)
   
    (Number(b.starts) > 0 ? Number(b.starts) + 5 * 3600000 : Number(b.at) + 86400000) > now).slice(0, 400);
  let kalshi = { read: false, error: null, at: 0 };
  const taken = new Set();   // notes that are a Kalshi position's own record
  if (kalshiOk) {
    await nvKposRead(acct);
    const KP = nvKposOf(acct);
    kalshi = { read: !KP.error, error: KP.error, at: KP.at };
    for (const h of KP.list) {
      const hk = h.legs && h.legs.length ? nvLegKey(h.legs) : '';
      const log = NV_KLOG[nvKlogKey(acct, h.ticker)];
      const mine = hk ? live.filter(b => b.row && nvRowLegKey(b.row) === hk) : [];
      mine.forEach(b => taken.add(b));
      const seen = hk ? board.filter(x => nvRowLegKey(x.row) === hk).sort((a, b) => (b.row.at || 0) - (a.row.at || 0))[0] : null;
      const league = (seen && seen.league) || (log && log.league) || (mine[0] && String(mine[0].board)) || '';
      const row = (seen && seen.row) || (log && log.row) || (mine[0] && mine[0].row) || null;
      // the fair value when it was bought: the bets' own, by stake
      const was = log && log.bets.length ? log.bets : mine.map(b => ({ stake: Number(b.stake), p: nvProbOf(Number(b.fair)) })).filter(b => b.p);
      const wsum = was.reduce((t, b) => t + (b.p ? b.stake : 0), 0);
      const fees = Number(h.fees) > 0 ? Number(h.fees) : 0;
      // the legs when bought: the ledger's entries for this combo, or the row the Bet button bought it on
      const kept = Object.values(nvLb().ledger).filter(b => b && b.book === 'kalshi' && b.via !== 'history' && !b.res && Array.isArray(b.legs) && ((b.ticker && b.ticker === h.ticker) || (hk && b.legkey === hk)));
      items.push({ id: 'k:' + h.ticker, book: 'kalshi', ticker: h.ticker, board: league, row, live: !!seen, was: nvLegsWhenBet(kept.length ? kept : nvLegsOfRow(log && log.row)), close: nvCloseOf(kept),
        player: row ? row.player : '', team: row ? row.team || '' : '', label: row ? row.label : h.title || h.ticker, title: h.title || '',
        starts: (row && Number(row.starts) > 0 ? Number(row.starts) : null) || (kept.map(b => Number(b.starts)).find(v => v > 0) || null), in: h.cost + fees, fees, pays: Math.abs(h.contracts), no: h.contracts < 0,
        p0: wsum > 0 ? was.reduce((t, b) => t + (b.p ? b.p * b.stake : 0), 0) / wsum : null,
        legs0: !row && h.legs ? h.legs.map(L => { const t = String(L.id || '').split('-'), st = NV_KSTAT[t[0]], n = t[t.length - 1]; if (t[0] === 'KXNBA2D') return L.side === 'no' ? 'no double-double' : 'double-double'; return st && /^\d+$/.test(n) ? (L.side === 'no' ? 'under ' + n + ' ' : n + '+ ') + st : String(L.id || ''); }) : null });
    }
  }
  // The Polymarket account's open combos (Max, 12-2: "Poly should just match Kalshi ... And pull my bets as well"),
  // as Kalshi's above: each with the row it was bought on where one is known (a board's row on the same markets,
  // the Bet button's ledger entry, a note's row), else Polymarket's words for its legs.
  let poly = { read: false, error: null, at: 0 };
  const mem = !!acct && !acct.owner;
  if (kalshiOk && (mem ? KA.hasPoly(acct) : nvPolyKeyed())) {
    const PP = mem ? await nvPposReadM(acct) : (await nvPposRead(), NV_PPOS);
    poly = { read: !PP.error, error: PP.error, at: PP.at };
    for (const h of PP.list) {
      const hk = h.legs && h.legs.length ? nvLegKey(h.legs) : '';
      const mine = live.filter(b => nvPoly(String(b.board)) && b.row && ((b.row.combo && b.row.combo === h.ticker) || (hk && nvPolyLegKey(b.row) === hk)));
      mine.forEach(b => taken.add(b));
      const kept = Object.values(nvLb().ledger).filter(b => b && b.book === 'polymarket' && b.via !== 'history' && !b.res && b.combo === h.ticker);
      const krow = (kept.find(b => b.row && Array.isArray(b.row.legs)) || {}).row || null;
      // The board's row now: by the legs Polymarket says the combo holds, else by the legs of the row it was bought
      // on, else by that row's key on its board (Max, 12-3: My bets at the fair value of two hours before, the
      // board at a newer one: "Why different FVs"). The newest copy.
      const newest = f => board.filter(f).sort((a, b) => (b.row.at || 0) - (a.row.at || 0))[0] || null;
      const kk = nvPolyLegKey(krow), kb = kept[0] && kept[0].board;
      const seen = (hk && newest(x => nvPolyLegKey(x.row) === hk)) || (kk && kk !== hk && newest(x => nvPolyLegKey(x.row) === kk)) ||
        (krow && krow.key && kb ? newest(x => x.league === kb && x.row.key === krow.key) : null);
      const row = (seen && seen.row) || krow || (mine[0] && mine[0].row) || null;
      const league = (seen && seen.league) || (kept[0] && kept[0].board) || (mine[0] && String(mine[0].board)) || '';
      const was = kept.length ? kept.map(b => ({ stake: b.stake, p: b.p0 })) : mine.map(b => ({ stake: Number(b.stake), p: nvProbOf(Number(b.fair)) }));
      const wsum = was.reduce((t, b) => t + (b.p ? b.stake : 0), 0), fees = Number(h.fees) > 0 ? Number(h.fees) : 0;
      items.push({ id: 'p:' + h.ticker, book: 'polymarket', ticker: h.ticker, board: league, row, live: !!seen, was: kept.length ? nvLegsWhenBet(kept) : null, close: nvCloseOf(kept),
        player: row ? row.player : (h.legs || []).map(L => L.player).filter(Boolean)[0] || '', team: row ? row.team || '' : '', label: row ? row.label : h.title || h.ticker, title: h.title || '',
        starts: (row && Number(row.starts) > 0 ? Number(row.starts) : null) || (kept.map(b => Number(b.starts)).find(v => v > 0) || null), in: h.cost + fees, fees, pays: Math.abs(h.contracts), no: h.contracts < 0,
        p0: wsum > 0 ? was.reduce((t, b) => t + (b.p ? b.p * b.stake : 0), 0) / wsum : null, legs0: !row && h.legs ? h.legs.map(L => String(L.text || L.id)) : null });
    }
  }
  const fromFile = new Set();   // the export file's bets that are a note of this device
  for (const b of live) {
    if (taken.has(b)) continue;
    const onK = nvKalshi(String(b.board)) && !nvPoly(String(b.board));   // a Polymarket bet is a note on the device, not a Kalshi position
    // Kalshi's own list was read and holds no such position: the combo has settled or was sold. Kept only while the list may not have caught up.
    if (onK && kalshi.read && Number(b.at) < now - 5 * 60 * 1000) continue;
    // The same for a Polymarket Bet button buy: the account is its record. A typed note on a Polymarket board is kept
    // (it may be a bet built by hand on Polymarket that no row's markets match).
    if (nvPoly(String(b.board)) && b.via === 'button' && poly.read && Number(b.at) < now - 5 * 60 * 1000) continue;
    // (a Kalshi or Ladder board's row only with the Kalshi passcode, as everywhere else: a note names any board and key it likes)
    const mayRead = kalshiOk || !(nvKalshi(String(b.board)) || nvKGated(String(b.board)));
    const onNow = mayRead && onBoard(String(b.board), String(b.key));
    const row = onNow || (b.row && Array.isArray(b.row.legs) && b.row.legs.length ? b.row : null);
    // (the ledger is the owner's: read only with the Kalshi passcode, as it is kept)
    const led = kalshiOk && /^[a-z0-9]{6,40}$/.test(String(b.id || '')) ? nvLb().ledger['n:' + b.id] : null;
    // The dollars and the price are the export file's where it has this bet (Max, 12-2: the typed ones are
    // sometimes rounded): the note's ledger entry once the file was folded into it, or, for a note the ledger
    // has not been sent yet, the file's bet with its legs (which is then not listed a second time, below).
    let truth = led && led.xid ? led : null;
    if (!truth && kalshiOk && !onK) {
      const me = Object.assign({ book: nvBookOf(String(b.board || '')), at: Number(b.at), x: Number(b.x), stake: Number(b.stake), player: String(b.player || ''), starts: Number(b.starts) > 0 ? Number(b.starts) : null }, nvLedgerSlip(b.row));
      truth = Object.values(nvLb().ledger).filter(o => o.via === 'export' && !o.res && !fromFile.has(o) && nvSameBet(me, o)).sort((p, q) => Math.abs(p.at - me.at) - Math.abs(q.at - me.at))[0] || null;
      if (truth) fromFile.add(truth);
    }
    const stake = truth && truth.stake > 0 ? truth.stake : Number(b.stake), x = truth && truth.x > 1 ? truth.x : Number(b.x) > 1 ? Number(b.x) : null;
    if (!(stake > 0)) continue;   // a flagged "I bet" the book's record has not given its dollars yet: listed once it has
    items.push({ id: 'n:' + String(b.id || b.key), book: nvPoly(String(b.board || '')) ? 'polymarket' : onK ? 'kalshi' : row && row.book === 'dk' ? 'dk' : row && row.book === 'prophetx' ? 'prophetx' : 'novig', note: true, board: String(b.board || ''), row, live: !!onNow, was: led && Array.isArray(led.legs) ? nvLegsWhenBet([led]) : null, close: led ? nvCloseOf([led]) : null,
      player: String(b.player || ''), team: String(b.team || ''), label: String(b.label || ''), starts: Number(b.starts) > 0 ? Number(b.starts) : null,
      in: stake, fees: 0, pays: x ? stake * x : null, no: false, p0: nvProbOf(Number(b.fair)), legs0: null, typed: truth && Number(b.stake) !== stake ? Number(b.stake) : null, got: (truth && truth.got) || (led && led.got) || null });
  }
  // The open bets an export file brought in (nvLedgerImport; the ledger is the owner's, so with the Kalshi passcode
  // only). Open: no result in the file, and its game not five hours gone (a day and a half after it was made
  // where no start is known: the next file gives its result). One that is a note of this device not yet in the
  // ledger is the note's, above. Priced where a board has a row with its legs, the board's own copy first.
  if (kalshiOk) {
    try { await nvExportPrice(); } catch (_) { /* listed without a price */ }   // a bet no board has a row of: built off Novig's book
    for (const b of Object.values(nvLb().ledger)) {
      if (!b || b.via !== 'export' || b.res || b.book === 'kalshi' || !(b.stake > 0) || fromFile.has(b)) continue;
      if (!((b.starts ? b.starts + 5 * 3600000 : b.at + 36 * 3600000) > now)) continue;
      const seen = nvExportRow(b), row = (seen && seen.row) || b.row || null;
      items.push({ id: 'x:' + b.xid, book: b.book, bookName: b.bookName || '', file: true, pic: !!b.pic, pk: b.src === 'pikkit', board: (seen && seen.league) || b.board || '', row, live: !!seen, was: null, close: nvCloseOf([b]),
        player: b.player || '', team: (row && row.team) || b.team || '', label: b.label || '', starts: (row && Number(row.starts) > 0 ? Number(row.starts) : null) || b.starts || null,
        in: b.stake, fees: 0, pays: b.x > 1 ? b.stake * b.x : null, no: false, p0: b.p0 > 0 ? b.p0 : null, noRow: b.noRow || '', legs0: (b.legs || []).map(L => String(L.text || '')).filter(Boolean), got: b.got || null });
    }
  }
  // one review per script and league
  // A bet whose game has started is not priced again (Max, 12-1, the page at 7:21 PM with the evening's games
  // on: "Really bad"). Kalshi keeps a game's markets open while it is played, many with a tight book, and the
  // review read them as lines: a bet's "fair value now" was the score so far, which put some far over fair
  // ("not counted": over twice the fair payout), others far under, and called a college bet's market the wrong
  // one once its live price had left the fair value. It is held at its close (nvCloseOf), else as last priced.
  for (const it of items) it.begun = it.starts > 0 && it.starts <= now;
  const groups = new Map();
  for (const it of items) {
    if (it.begun) continue;
    const rv = it.row && !it.no && Array.isArray(it.row.legs) && it.row.legs.length ? nvReviewer(it.board, it.row) : null;
    if (!rv) continue;
    const k = rv.py + '|' + rv.lg, g = groups.get(k) || groups.set(k, { py: rv.py, lg: rv.lg, its: [] }).get(k);
    g.its.push(it);
  }
  await Promise.all([...groups.values()].map(async g => {
    // (was: each leg's fair chance when bet, where every leg has one: the review gives back the slip's fair value
    // when bet at today's correlation, j0)
    const wasOf = it => { const n = it.row.legs.length, w = it.was ? it.row.legs.map((L, i) => it.was.of(nvLegText(L), i, n)) : []; return w.length && w.every(x => x > 0 && x < 1) ? w : null; };
    const got = await nvReviewRun(g.py, g.lg, g.its.map(it => { const w = wasOf(it); return w ? Object.assign({}, it.row, { was: w }) : it.row; }));
    g.its.forEach((it, i) => { it.got = Array.isArray(got) ? got[i] : { why: got.error }; });
  }));
  return { now, kalshi, poly, bets: items.map(it => {
    const got = it.got;
    const fresh = !it.begun && got && got.j >= 0 && got.j <= 1 && Array.isArray(got.legs);
    // not priced again: the newest copy of the same slip on any board, where it is ten minutes newer than this one's
    const nb = !fresh && !it.begun && it.row ? newestOf.get(slipSig(it.row)) : null;
    const newer = nb && nb.row !== it.row && (nb.row.at || 0) > (it.row.at || 0) + 600 ? nb : null;
    const row = newer ? Object.assign({}, newer.row, { legs: it.row.legs.map(L => Object.assign({}, L, { p: ((newer.row.legs || []).find(M => legSig(M) === legSig(L)) || {}).p || L.p })) }) : it.row;
    // (a started bet's close: only with the slip's row, whose legs it is read by)
    const close = it.begun && row && !it.no ? it.close : null;
    // today's fair value, the close of a bet whose game has started, or the row's as it was last priced
    // (a note saved without its legs: the fair value it was bet at)
    const p = fresh ? got.j : close ? close.p : row ? (row.fair_x > 1 ? 1 / row.fair_x : row.j > 0 && row.j < 1 ? row.j : null) : it.note ? it.p0 : null;
    // (legs with the same words, two teammates' "25+ points": each is named as the label names it, "Maxey 25+ points")
    const parts = row && Array.isArray(row.legs) ? String(it.label || row.label || '').split(' · ') : [];
    const named = row && Array.isArray(row.legs) && parts.length === row.legs.length && new Set(row.legs.map(nvLegText)).size < row.legs.length;
    const legs = row && Array.isArray(row.legs) ? row.legs.map((L, i) => ({ text: fresh && got.note && got.legs[i] && got.legs[i].kalshi ? String(got.legs[i].kalshi) : named ? parts[i] : nvLegText(L), p: fresh && got.legs[i] ? got.legs[i].p : close && close.legs.get(String(L.id)) ? close.legs.get(String(L.id)) : L.p, p0: it.was ? it.was.of(nvLegText(L), i, row.legs.length) : null, read: !!(fresh && got.legs[i] && got.legs[i].read) }))
      : (it.legs0 || []).map(t => ({ text: t, p: null, read: false }));
    const why = it.no ? 'on the No side of the combo: not priced here' : !row ? (it.file ? (it.pk ? 'synced from Pikkit' : 'from the tracker\'s ' + (it.pic ? 'picture' : 'export')) + ', and not priced: ' + (it.noRow || 'no slip on the boards has these legs') : (it.book === 'kalshi' || it.book === 'polymarket') && !it.note ? 'no slip on the boards has these legs, so there is no correlation to price it with' : 'saved without its legs, so it can\'t be priced again: shown at the fair value it was bet at')
      : it.begun ? (close ? 'the game has started: held at its closing fair value (read ' + Math.max(0, Math.round((it.starts - close.at) / 60000)) + ' min before the start), and not priced off the live lines'
          : 'the game has started: held at the fair value it was last priced at before the start, and not priced off the live lines')
      : fresh ? (got.note ? String(got.note) : got.held ? 'this board\'s fair values are not read again off their own book: last priced ' + nvAgo(row.at * 1000) + ', and checked just now against Kalshi\'s book on the markets held' : null)
      : newer ? 'the fair value of the same slip on the ' + (/^kalshipoly/.test(newer.league) ? 'Polymarket' : /^kalshi|^ladder/.test(newer.league) ? 'Kalshi' : /^px/.test(newer.league) ? 'ProphetX' : /^dk/.test(newer.league) ? 'DraftKings' : 'Novig') + ' board, read ' + nvAgo((newer.row.at || 0) * 1000) + ' (this bet\'s own board was last scanned ' + nvAgo((it.row.at || 0) * 1000) + ')'
      : got ? String(got.why || 'not priced') : 'this board\'s fair values are not re-read: shown as last priced';
    // The scanner's own rule (scan_kalshi.too_good): a price over twice our fair payout says the fair value is wrong, not that the bet is that good.
    const tooGood = !it.no && p > 0 && it.pays > 0 && it.in > 0 && p * it.pays / it.in - 1 > 1
      ? `not counted: at this fair value the bet would be ${Math.round(100 * (p * it.pays / it.in - 1))}% above fair. A price over twice the fair payout means the fair value is wrong (a mismatched market or a stale line), as on the scanner` : null;
    const out = { id: it.id, book: it.book, bookName: it.bookName || undefined, file: !!it.file, pic: !!it.pic || undefined, pk: !!it.pk || undefined, typed: it.typed || undefined, note: !!it.note, board: it.board, ticker: it.ticker || null, player: it.player, team: it.team, label: it.label, title: it.title || '',
      starts: it.starts, in: it.in, fees: it.fees, pays: it.pays, p0: it.p0, p: it.no ? null : p, fresh: !!fresh, begun: !!it.begun, closed: !!close, at: fresh ? got.at * 1000 : close ? close.at : row && row.at ? row.at * 1000 : null, why: tooGood ? (why ? why + '. ' : '') + tooGood[0].toUpperCase() + tooGood.slice(1) : why, legs,
      warn: !!(tooGood || (fresh && got.note)), skip: !!tooGood,
      // A game that is over, its legs' numbers read off the box score while the book has not settled the bet yet
      // (Max, 12-3: "A lot are settled"): 'won' or 'lost' as the box score has it, and the legs' numbers.
      done: it.begun && Array.isArray(it.got) ? BOX.resOf(it.got) || undefined : undefined, got: it.begun && Array.isArray(it.got) ? it.got : undefined,
      // The slip's price now, for CLV (Max, 12-1: CLV is what the price is now, not what the fair value is now): what
      // the book last answered for these legs, on a board's own row (a pass asks it; the row a bet carries holds the
      // price it was bought at), with when. No quote is asked here.
      // The fair chance when bet as today's correlation has it (Max, 12-1: we changed the correlation on this, not
      // right to show EV that went down): the legs' fair chances when bet, joined at the r today's fair value is
      // built with. p0 stays the fair value the bet was made at.
      p0r: fresh && got.j0 > 0 && got.j0 < 1 && !it.no ? got.j0 : null,
      x_now: it.live && !it.no && it.row && it.row.slip_x > 1 ? it.row.slip_x : null, x_at: it.live && it.row && it.row.at ? it.row.at * 1000 : null,
      // the board's name for a bet it put on the wrong market: the card names the bet as Kalshi does, and says what the board called it
      called: fresh && got.note ? [it.player, it.label].filter(Boolean).join(' · ') : null,
      r: row && typeof row.r === 'number' ? row.r : null, rough: !!(row && (row.rough || row.model)) };
    return out;
  }) };
}
app.post('/api/nba/open-bets', async (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  // (Max, 12-5: "Fix everywhere": the phone gave up on this one at 7 to 34 s) with soon, pending at 25 s; the page asks
  // again, and the pricing under way is the one it waits on (review.busy), or its answer, kept a minute
  nvSoonRes(req, res, (req.body || {}).soon ? 'ob|' + require('crypto').randomBytes(6).toString('hex') : null);
  const kc0 = nvCheck(req, 'kalshi');   // refused (even for too many guesses): the notes are still priced, without the Kalshi account
  // The Kalshi account on this page is the caller's: the owner's, or a Kalshi group member's own (their positions
  // and their own bets, in their book: nvLbRoute put the request there).
  const kc = kc0.ok && nvLb() !== nvLbFor(kc0.acct) ? { ok: false } : kc0;
  if (kc.ok) nvLedgerGrade().catch(() => {});   // a finished game's bets read off the box score (shown at the next load)
  const notes = (req.body || {}).bets;
  const key = require('crypto').createHash('sha256').update(JSON.stringify([kc.ok, notes || null])).digest('hex');
  const send = () => res.json(Object.assign({}, nvLb().review.body, { kalshi: Object.assign({}, nvLb().review.body.kalshi, { asked: kc.ok, off: !NV_KALSHI_ON, wrong: !kc0.ok && !!req.get('X-Kalshi-Key') && NV_KALSHI_ON }), priced: nvLb().review.at }));
  if (nvLb().review.key === key && nvLb().review.body && Date.now() - nvLb().review.at < 60 * 1000) return send();
  if (nvLb().review.busy) {
    if (nvLb().review.busyKey !== key) return res.status(429).json({ error: 'another review is running: try again in a moment' });
  } else {
    nvLb().review.busyKey = key;
    nvLb().review.busy = nvOpenBets(notes, kc.ok, kc.ok ? kc0.acct : null).then(body => { nvLb().review = { key, at: Date.now(), body, busy: null }; },
      e => { nvLb().review.busy = null; throw e; });
  }
  try { await nvLb().review.busy; } catch (e) { return res.status(502).json({ error: 'the bets could not be priced: ' + e.message }); }
  if (nvLb().review.key !== key || !nvLb().review.body) return res.status(502).json({ error: 'the bets could not be priced' });
  send();
});
// ---------------------------------------------------------------------------
// The bet ledger (Max, 12-1: save all the Kalshi and Novig bets, then review them to understand the edges).
// Every bet is kept for good in bet_ledger.json beside the boards (on the volume), each with the slip as it
// was priced when bought: legs, fair value, correlation, price taken, dollars in. Three things are added later:
//   close: the slip's fair value in the last quarter hour before its game (nvLedgerClose), the measure of
//          whether the price taken beat the closing line;
//   res:   won / lost / void — a Kalshi bet's from the account's settlements (nvLedgerSettle), any other
//          by hand on the page (Novig has no account to read);
//   pnl:   dollars won or lost.
// Where the bets come from: the Bet button (nvLedgerKalshi), and the "I bet" notes of a device that holds
// the Kalshi passcode, which the scanner page sends here as they are made (POST /api/nba/bet-ledger). The
// notes of a device with the scanner's passcode alone are not kept: other people use the scanner, and the
// ledger is the owner's.
// GET /api/nba/bet-ledger is what public/bet_review.html reads. Both passcodes.
const NV_LEDGER_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'bet_ledger.json') : null;
// ---- Each account's own bets (Max, 12-4: "let people log in to their own Pikkit as well. Some of them like the tracking") ----
// The ledger, the Pikkit session and what goes with them are a book: the owner's (bet_ledger.json and
// pikkit_session.json, as before) and each Kalshi group member's (bet_ledger.m_<id>.json and pikkit_session.m_<id>.json).
// A bets route answers in the caller's book (nvLbRoute sets it for the request); the background jobs go round every
// book (nvLbEach). Pikkit's budget and pacing stay one for the server, whose address Pikkit limits; a session's
// refusal is its own book's. The boards' Pikkit prices (the Sportsbooks button, the read-ahead) use the owner's
// session. Every book's ledger goes to the database, under its account (bets.acct: 'owner' or the member's id).
const NV_LB_ALS = new (require('async_hooks').AsyncLocalStorage)();
const NV_LB_DIR = NV_LEDGER_FILE ? path.dirname(NV_LEDGER_FILE) : null;
const NV_LBS = new Map();   // 'owner' | member id -> book
function nvLbLoad(id) {
  const owner = id === 'owner', sfx = owner ? '' : '.m_' + id;
  const lb = { id, owner, ledger: Object.create(null),   // id -> bet (no prototype: an id sent by the page, "__proto__" say, finds nothing)
    file: NV_LB_DIR ? path.join(NV_LB_DIR, 'bet_ledger' + sfx + '.json') : null, pkFile: NV_LB_DIR ? path.join(NV_LB_DIR, 'pikkit_session' + sfx + '.json') : null,
    unbetFile: NV_LB_DIR ? path.join(NV_LB_DIR, 'bet_unbet' + sfx + '.json') : null, unbet: {},   // unbet: Kalshi notes let go (nvKalshiUnbet), id -> when
    write: Promise.resolve(), dirty: false, pikkit: null, pkBusy: null,   // pikkit: { sid, at, ... } (never sent to a page)
    review: { key: '', at: 0, body: null, busy: null }, hist: { at: 0, busy: null, last: null }, psync: { busy: false, at: 0 },
    settling: false, settleAt: 0, backfilling: false, grading: false, filling: false, closing: false,
    down: null, downN: 0, downAt: 0, downT: null };   // down: { sid, at, status, route, body, retry }, the session refused
  try { if (lb.file) Object.assign(lb.ledger, JSON.parse(fs.readFileSync(lb.file, 'utf8')) || {}); } catch (_) { /* no bet kept yet */ }
  try { if (lb.pkFile) { const j = JSON.parse(fs.readFileSync(lb.pkFile, 'utf8')); if (j && typeof j.sid === 'string') lb.pikkit = j; } } catch (_) { /* not connected */ }
  try { if (lb.unbetFile) { const j = JSON.parse(fs.readFileSync(lb.unbetFile, 'utf8')); if (j && typeof j === 'object') Object.assign(lb.unbet, j); } } catch (_) { /* none let go */ }
  NV_LBS.set(id, lb);
  // A member's ledger with no file (a rebuild with no volume): read back from the database, as the owner's is (below)
  if (!owner && SCAN_DB.on && !Object.keys(lb.ledger).length) SCAN_DB.loadBets(id).then(list => nvLbRun(lb, () => {
    let n = 0;
    for (const b of list) if (b && b.id && !lb.ledger[b.id]) { lb.ledger[b.id] = b; n++; }
    if (n) { console.log('[db] member ' + id + ': ' + n + ' bets read back from the database'); nvLedgerSave(); }
  })).catch(() => {});
  if (lb.pikkit) setImmediate(() => NV_LB_ALS.run(lb, nvPkDownRestore));   // a refusal a redeploy left, checked again when its time comes
  return lb;
}
const nvLbGet = id => NV_LBS.get(id) || nvLbLoad(id);
const nvLbFor = acct => nvLbGet(!acct || acct.owner ? 'owner' : acct.id);
const nvLb = () => NV_LB_ALS.getStore() || nvLbGet('owner');   // the book this request or job is in (the owner's outside one)
const nvLbAcct = lb => (lb.owner ? KA.owner : KA.byId(lb.id));   // null: a member since removed
const nvLbRun = (lb, fn) => NV_LB_ALS.run(lb, fn);
// fn in every book: the owner's and each member's (a member's is read from its files the first time)
function nvLbEach(fn) {
  for (const id of ['owner'].concat(KA.list().map(m => m.id))) { const lb = nvLbGet(id); try { nvLbRun(lb, fn); } catch (e) { console.log('[ledger] ' + (lb.owner ? 'owner' : 'member ' + id) + ': ' + e.message); } }
}
// A member taken out of the group, or gone: their book's files, and their bets in the database, go with their keys.
function nvLbDrop(id) {
  const lb = NV_LBS.get(id);
  if (lb) { clearTimeout(lb.downT); NV_LBS.delete(id); }
  if (!KA.ID_RE.test(String(id))) return;
  SCAN_DB.dropAcct(id).then(n => { if (n) console.log('[db] member ' + id + ': ' + n + ' bets removed with them'); });
  if (!NV_LB_DIR) return;
  for (const f of ['bet_ledger.m_' + id + '.json', 'pikkit_session.m_' + id + '.json', 'bet_unbet.m_' + id + '.json']) try { fs.rmSync(path.join(NV_LB_DIR, f), { force: true }); } catch (_) { /* gone */ }
}
for (const b of Object.values(nvLb().ledger)) if (b && b.row && !b.legkey && b.book === 'kalshi') { const k = nvRowLegKey(b.row); if (k) b.legkey = k; }
// Written whole, to a second file that then takes the first one's place, one write at a time: a redeploy
// in the middle of a write leaves the last good copy.
function nvLedgerSave() {
  const lb = nvLb();
  if (!lb.file || lb.dirty) return;
  lb.dirty = true;
  lb.write = lb.write.then(() => new Promise(done => {
    lb.dirty = false;
    const fsx = require('fs'), tmp = lb.file + '.tmp';
    fsx.writeFile(tmp, JSON.stringify(lb.ledger), { mode: 0o600 }, e => (e ? done() : fsx.rename(tmp, lb.file, () => done())));
  }));
  SCAN_DB.syncBets(lb.ledger, nvBetSig, lb.id);   // and to the database, a few seconds on: the changed bets only, under whose they are
}
// A bet let go from the database too (this book's)
const nvDbDrop = ids => { if (ids.length) SCAN_DB.dropBets(ids, nvLb().id); };
// A note let go, which the device sending it again does not bring back: Pikkit never had it (nvPikkitUnbet), or
// the Kalshi account never had its combo (nvKalshiUnbet).
const nvUnbetHas = id => { const lb = nvLb(); return !!((lb.pikkit && lb.pikkit.unbet && lb.pikkit.unbet[id]) || (lb.unbet && lb.unbet[id])); };
// The environment a book's account reads run with: the server's own for the owner (undefined), a member's own keys
// (nvAcctEnv), or null where a member's key can't be read (then nothing is asked).
const nvLbEnv = () => { const lb = nvLb(); if (lb.owner) return undefined; const a = nvLbAcct(lb); return a ? nvAcctEnv(a) : null; };
const nvLbPoly = () => { const lb = nvLb(); return lb.owner ? nvPolyKeyed() : KA.hasPoly(nvLbAcct(lb)); };
const nvBookOf = board => (nvPoly(board) ? 'polymarket' : nvKalshi(board) ? 'kalshi' : board === 'dknba' ? 'dk' : nvPx(board) ? 'prophetx' : 'novig');
const nvRowP = row => (!row ? null : row.fair_x > 1 ? 1 / row.fair_x : row.j > 0 && row.j < 1 ? row.j : nvProbOf(Number(row.fair)));
// What a bet is reviewed by the day after (Max, 12-3: "What else do you need saved in database to do this type of
// analysis"), kept as it was when bought, off the row bet: the game (so a night's bets on one game are seen as one
// risk), when the slip's legs were last read off a book (fvAt: a fair value read long before the bet is the first
// suspect where a board's edge is gone by the close), the price the board showed, and what its correlation was
// built from (the r the books' own prices imply, a three-leg slip's pair r's, the nest's r's, the model).
function nvBetCtx(row) {
  if (!row || typeof row !== 'object') return {};
  const num = v => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);
  const game = row.event || row.game || (Array.isArray(row.legs) && row.legs[0] && row.legs[0].event) || undefined;
  const fv = num(row.fv_at) || num(row.at);
  const rIn = {};
  for (const k of ['devig_r', 'fit_r', 'nest_r', 'nest_league_r', 'dd_r', 'tri_fix', 'model']) if (row[k] !== undefined && row[k] !== null && typeof row[k] !== 'object') rIn[k] = row[k];
  if (Array.isArray(row.rs) && row.rs.length <= 6) rIn.rs = row.rs;
  // (a Kalshi event names a stat's markets on a game, KXNBAPTS-26DEC02DENPHI: the game is what is after the series)
  const g = game ? String(game).replace(/^KX[A-Z0-9]+-(?=\d\d[A-Z]{3}\d\d)/, '') : '';
  return { game: g ? g.slice(0, 120) : undefined, fvAt: fv ? Math.round(fv * (fv < 1e11 ? 1000 : 1)) : undefined,
    shownX: num(row.slip_x) > 1 ? num(row.slip_x) : undefined, rIn: Object.keys(rIn).length ? rIn : undefined };
}
// The slip as the ledger keeps it: what the review needs to group bets by, and the row itself to price it again.
function nvLedgerSlip(row) {
  if (!row || typeof row !== 'object') return { legs: [], r: null, row: null };
  const legs = (Array.isArray(row.legs) ? row.legs : []).map(L => ({ text: nvLegText(L).slice(0, 80), stat: String(L.stat || '').slice(0, 40), side: L.side === 'under' || L.yes === false ? 'under' : 'over',
    line: Number.isFinite(Number(L.line)) ? Number(L.line) : null, p: L.p > 0 && L.p < 1 ? L.p : null }));
  let copy = null;
  try { const t = JSON.stringify(row); if (t.length < 20000) copy = JSON.parse(t); } catch (_) { /* kept without its row */ }
  // legkey: the Kalshi markets the slip is on and the side of each (nvRowLegKey), '' off Kalshi. A bet noted before
  // rows carried their combo's ticker has no ticker to settle by: Kalshi's settled combos are matched to it by these.
  return { legs, r: typeof row.r === 'number' ? row.r : null, rough: !!(row.rough || row.model), row: copy, legkey: nvRowLegKey(row) || undefined };
}
function nvLedgerKalshi(bet, league, row) {
  if (!bet || !bet.ticker || bet.side === 'no' || !(bet.x > 1)) return;
  const at = Math.round((bet.at || Date.now() / 1000) * 1000), p0 = nvRowP(row);
  // dollars in, fees with them: what the contracts cost at the price taken (x is the payout after the fee)
  const stake = bet.contracts > 0 ? bet.contracts / bet.x : Number(bet.stake);
  nvLb().ledger['kb:' + bet.ticker + ':' + at] = Object.assign({ id: 'kb:' + bet.ticker + ':' + at, book: 'kalshi', via: 'button', board: String(league), lg: NV_PY_LEAGUE(league), at,
    stake: Math.round(stake * 100) / 100, asked: Number(bet.stake), x: bet.x, p0, ticker: bet.ticker, contracts: bet.contracts > 0 ? bet.contracts : null, unsure: bet.side !== 'yes',
    key: row ? String(row.key || '') : '', player: row ? String(row.player || '') : '', team: row ? String(row.team || '') : '', label: row ? String(row.label || '') : '',
    starts: row && Number(row.starts) > 0 ? Number(row.starts) : null }, nvLedgerSlip(row), nvBetCtx(row));
  nvLedgerSave();
}
// A Polymarket Bet button buy (POST /api/nba/poly-bet), as nvLedgerKalshi keeps Kalshi's. Its result comes
// from the account's settlements (nvPolySync), by the combo's symbol.
function nvLedgerPoly(bet, league, row) {
  if (!bet || !bet.combo || bet.side === 'no' || !(bet.x > 1)) return;
  const at = Math.round((bet.at || Date.now() / 1000) * 1000), p0 = nvRowP(row);
  const stake = bet.contracts > 0 ? bet.contracts / bet.x : Number(bet.stake);
  nvLb().ledger['pb:' + bet.combo + ':' + at] = Object.assign({ id: 'pb:' + bet.combo + ':' + at, book: 'polymarket', via: 'button', board: String(league), lg: NV_PY_LEAGUE(league), at,
    stake: Math.round(stake * 100) / 100, asked: Number(bet.stake), x: bet.x, p0, combo: bet.combo, contracts: bet.contracts > 0 ? bet.contracts : null, unsure: bet.side !== 'yes',
    key: row ? String(row.key || '') : '', player: row ? String(row.player || '') : '', team: row ? String(row.team || '') : '', label: row ? String(row.label || '') : '',
    starts: row && Number(row.starts) > 0 ? Number(row.starts) : null }, nvLedgerSlip(row), nvBetCtx(row));
  delete nvLb().ledger['ps:' + bet.combo];   // the account's history of the same combo: this entry is the bet, with its fair value
  nvLedgerSave();
}
// An "I bet" note from the scanner page. A note the Bet button made is the button's own entry already.
function nvLedgerNote(b) {
  if (!b || typeof b !== 'object' || !/^[a-z0-9]{6,40}$/.test(String(b.id || '')) || b.via === 'button') return false;
  const stake = Number(b.stake), x = Number(b.x), at = Number(b.at), id = 'n:' + b.id;
  // flag: "I bet" pressed with no dollars (Max, 12-3: "that doesn't mean I did for $200. I don't want that saved.
  // More just flagged so it can sync later"): the slip, its price and fair value at that moment, and $0 until the
  // Pikkit sync finds the bet by its legs and gives it Pikkit's dollars and price (nvExportOnto).
  const flag = b.flag === true && stake === 0;
  if (!((stake > 0 || flag) && stake < 1e6) || !(at > 1.6e12 && at < Date.now() + 60000) || !b.player) return false;
  const had = nvLb().ledger[id];
  if (!had && nvUnbetHas(id)) return false;   // let go: Pikkit never had it (nvPikkitUnbet), or the Kalshi account (nvKalshiUnbet)
  // a Bet button note from before the notes said so: the same bet, to the minute, is already in from the button
  // (on any board: a Ladder row's Kalshi buy is a button entry too)
  if (!had && Object.values(nvLb().ledger).some(o => o.via === 'button' && o.key === String(b.key || '') && Math.abs(o.at - at) < 90000)) return false;
  if (had) {   // the page keeps the note's row up to date; the ledger keeps the bet as it was made
    let changed = false;
    // (a bet kept before the ledger held these: the note still carries its row, which names the markets it is on)
    const r0 = b.row && typeof b.row === 'object' ? b.row : null;
    if (r0 && !had.legkey && had.book === 'kalshi' && nvRowLegKey(r0)) { had.legkey = nvRowLegKey(r0); changed = true; }
    if (r0 && !had.ticker && had.book === 'kalshi' && /^KXMVE[\w.-]{4,120}$/.test(String(r0.combo || ''))) { had.ticker = String(r0.combo); changed = true; }
    if (r0 && !had.combo && had.book === 'polymarket' && /^(caoc|crossd)-[\w.-]{4,160}$/.test(String(r0.combo || ''))) { had.combo = String(r0.combo); changed = true; }
    // (a note an export file has since given the book's own dollars and price keeps those: had.xid)
    if (!had.xid && (had.stake !== stake || had.x !== (x > 1 ? x : null))) { had.stake = stake; had.x = x > 1 ? x : null; changed = true; }
    if (!had.xid && flag && !had.flag) { had.flag = true; delete had.res; delete had.pnl; changed = true; }   // a note made a flag on the device: $0 until the book's record gives its dollars
    return changed;
  }
  // The note of a bet an export file already brought in is not there twice: see nvLedgerNoteOfExport, below.
  const board = String(b.board || '').slice(0, 40), row = b.row && typeof b.row === 'object' ? b.row : null;
  const fair = nvProbOf(Number(b.fair));
  // A note on a Kalshi board carries its combo's ticker, so Kalshi's settlement gives it its result and the
  // account's history does not bring the same combo in a second time.
  const ticker = nvBookOf(board) === 'kalshi' && row && /^KXMVE[\w.-]{4,120}$/.test(String(row.combo || '')) ? String(row.combo) : undefined;
  // (and one on a Polymarket board its combo's symbol, which the account's history settles it by: nvPolySync)
  const combo = nvBookOf(board) === 'polymarket' && row && /^(caoc|crossd)-[\w.-]{4,160}$/.test(String(row.combo || '')) ? String(row.combo) : undefined;
  nvLb().ledger[id] = Object.assign({ id, book: nvBookOf(board), via: 'note', board, lg: NV_PY_LEAGUE(board), at, stake, flag: flag || undefined, ticker, combo, x: x > 1 ? x : null, p0: fair || nvRowP(row),
    key: String(b.key || '').slice(0, 300), player: String(b.player).slice(0, 80), team: String(b.team || '').slice(0, 20), label: String(b.label || '').slice(0, 200),
    starts: Number(b.starts) > 0 ? Number(b.starts) : null }, nvLedgerSlip(row), nvBetCtx(row));
  if (ticker) delete nvLb().ledger['ks:' + ticker];   // the same combo from Kalshi's history: this one has its fair value, and settles by its ticker
  if (combo) delete nvLb().ledger['ps:' + combo];   // the same for Polymarket's
  nvLedgerNoteOfExport(nvLb().ledger[id]);
  return true;
}
// ---- The bets of an export file ---------------------------------------------------------------------------
// Max, 12-2, a screenshot of a bet tracker's open bets (Pikkit: every linked book in one list): "I can export
// my bets. Can you make them save when I do? Make sure to not double count Kalshi". The tracker's export is one
// CSV row a bet (betExport.js reads it). nvLedgerImport kept its bets in the ledger (now fed by the Pikkit sync; the import route is retired), so a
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
const BET_EXPORT = require('./betExport');
const NV_STAT1 = { points: 'pts', rebounds: 'reb', assists: 'ast', threes: 'tpm', PRA: 'pra', 'pts + reb': 'pr', 'pts + ast': 'pa', 'reb + ast': 'ra', steals: 'stl', blocks: 'blk', 'steals + blocks': 'stk', 'double-double': 'dd',
  'rec yards': 'yds', 'pass yards': 'pyds', 'rush yards': 'ryds', 'rush + rec yards': 'rry', receptions: 'rec', TD: 'td', 'pass att': 'att', completions: 'cmp', 'pass TD': 'ptd', carries: 'car' };
// An NFL slip, known the same way whoever wrote it (Max, 12-3: Pikkit's "KC -1.5 · Spread · over 6.5 carries" and
// "over 0.5 TD · over 19.5 rush yards" sat unpriced beside the boards' own rows of them): each prop leg by its
// player's last name (the leg's own, as "Williams 4+ REC", else the slip's player), stat, line and side; each game
// line by its kind, team and number (a spread's signed: "KC -1.5"; "1H" ones apart). '' where a leg can't be read.
const NV_NFL_PROPS = new Set(['rec', 'yds', 'td', 'att', 'cmp', 'pyds', 'ptd', 'car', 'ryds', 'rry']);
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
const nvLastName = n => { const w = String(n || '').normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase().replace(/['.]/g, '').split(/[^a-z0-9]+/).filter(x => x && !/^(jr|sr|ii|iii|iv|v)$/.test(x)); return w.length ? w[w.length - 1] : ''; };
function nvNflLegKey(L, player) {
  const st = NV_STAT1[L.stat] || String(L.stat || ''), t = String(L.text || '').trim(), num = v => (Number.isFinite(Number(v)) ? String(Number(v)) : '');
  const side = nvLegSide(L) === 'under' ? 'under' : 'over', h1 = /\b(1h|1st half|first half)\b/i.test(t) || /^h1/.test(st) ? 'h1' : '';
  let m;
  if (NV_NFL_PROPS.has(st)) {
    if (!Number.isFinite(Number(L.line))) return '';
    // the leg's own player: Pikkit's (who), else a board leg's text that starts with his last name
    const own = L.who ? nvLastName(L.who) : (m = t.match(/^([A-Z][A-Za-z.'-]+)\s/)) && !/^(over|under|anytime|no|yes)$/i.test(m[1]) ? nvLastName(m[1]) : '';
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
function nvBetSig(b) {
  const nfl = nvNflSig(b);
  if (nfl) return nfl;
  const legs = b && Array.isArray(b.legs) ? b.legs : [];
  if (!legs.length || !b.player || !legs.every(L => L && L.stat && (Number.isFinite(L.line) || L.stat === 'dd' || L.stat === 'double-double'))) return '';
  return String(b.player).split(' + ').map(nvNorm).sort().join('+') + ':' + legs.map(L => { const st = NV_STAT1[L.stat] || L.stat; return `${st}|${st !== 'dd' && Number.isFinite(L.line) ? L.line : ''}|${L.side === 'under' ? 'under' : 'over'}`; }).sort().join(',');
}
const NV_EXPORT_SAME_MS = 3 * 3600 * 1000;
// Is a note (a, kept with its slip) the bet b of a file? The same book; then the same legs within three hours,
// or, where either's legs can't be compared (a game line, a slip the file words its own way), made within five
// minutes at the same price to 2%.
function nvSameBet(a, b) {
  if (!a || !b || a.book !== b.book) return false;
  const sa = nvBetSig(a), sb = nvBetSig(b), dt = Math.abs(a.at - b.at);
  if (sa && sb) return sa === sb && (dt <= NV_EXPORT_SAME_MS || (a.starts > 0 && b.starts > 0 && Math.abs(a.starts - b.starts) <= NV_EXPORT_SAME_MS && dt <= 12 * 3600 * 1000));
  // Legs that can't be compared (a game line, a team total: Max, 12-3, a night of Novig CBB team-total notes
  // left with no result beside Pikkit's settled copies): the same game (starts within three hours), made within
  // six hours of each other (Pikkit records a bet when it syncs the book, after it was made), at the same price
  // to 3% (a Novig parlay's quote before or after its fee). With no start on either, made within half an hour.
  const near = (u, v) => u > 1 && v > 1 && Math.abs(u / v - 1) <= 0.03;
  const px = near(a.x, b.x) || near(a.x, b.rawX) || near(a.rawX, b.x);
  if (!px) return false;
  if (a.starts > 0 && b.starts > 0) return Math.abs(a.starts - b.starts) <= NV_EXPORT_SAME_MS && dt <= 6 * 3600 * 1000;
  return dt <= 30 * 60 * 1000;
}
// Of the bets a note may be, the nearest: by legs, the nearest in time; by game and price alone (two like bets
// on one game: Belmont @ WKU, $100 and $50), the nearest dollars first.
const nvSameOrder = (n, e) => (p, q) => {
  const bySig = nvBetSig(n || p) && nvBetSig(e || q);
  const dt = Math.abs((n || p).at - (e || p).at) - Math.abs((n || q).at - (e || q).at), ds = Math.abs((n || p).stake - (e || p).stake) - Math.abs((n || q).stake - (e || q).stake);
  return bySig ? dt || ds : ds || dt;
};
// A note takes the file's own numbers for its bet: the dollars, the price and the result are the book's.
// Pikkit's legs' numbers put in a kept bet's legs' order (the note's or the Kalshi buy's legs may be worded and
// ordered their own way): each by its line and side. Fits only where every leg is found once; e.got is then reordered.
function nvGotFits(bet, e) {
  const A = Array.isArray(bet.legs) ? bet.legs : [], B = Array.isArray(e.legs) ? e.legs : [];
  if (!A.length || A.length !== B.length || !Array.isArray(e.got)) return false;
  const used = new Set(), order = A.map(L => { const j = B.findIndex((M, k) => !used.has(k) && Number(M.line) === Number(L.line) && (M.side || 'over') === (L.side || 'over')); if (j >= 0) used.add(j); return j; });
  if (order.includes(-1)) return false;
  e.got = order.map(j => e.got[j]);
  return true;
}
function nvExportOnto(note, e) {
  let changed = false;
  const set = (k, v) => { if (v !== undefined && v !== null && note[k] !== v) { note[k] = v; changed = true; } };
  if (!note.xid) { note.noted = { stake: note.stake, x: note.x }; note.xid = e.xid; changed = true; }
  // (a Novig parlay's price in the file is Novig's quote before its parlay fee: the note's own, the slip's
  // multiplier as Novig showed it, is the price where the note has one)
  const x = e.rawX && note.x > 1 ? note.x : e.x;
  set('stake', e.stake); set('x', x); set('closeX', e.closeX);
  if (e.got && nvGotFits(note, e) && JSON.stringify(note.got) !== JSON.stringify(e.got)) { note.got = e.got; note.gotSrc = 'pikkit'; changed = true; }
  if (e.res) { set('res', e.res); set('pnl', Number.isFinite(e.pnl) ? e.pnl : e.res === 'won' && x > 1 ? Math.round(e.stake * (x - 1) * 100) / 100 : e.pnl); set('settled', e.settled || note.settled || Date.now()); set('graded', 'export'); if (note.gradeNote) { delete note.gradeNote; changed = true; } }
  return changed;
}
function nvLedgerNoteOfExport(note) {
  if (!note || note.xid) return;
  let hit = Object.values(nvLb().ledger).filter(o => o.via === 'export' && nvSameBet(note, o)).sort(nvSameOrder(note, null))[0];
  // a picture's bet (Novig's: the picture names no book): the same legs on the same game, at dollars or a price near the note's
  if (!hit && note.book === 'novig') hit = Object.values(nvLb().ledger).filter(o => o.via === 'export' && o.pic && !o.res && nvPicNote(note, o) !== null).sort((p, q) => nvPicNote(note, p) - nvPicNote(note, q))[0];
  if (!hit) return;
  nvExportOnto(note, hit);
  delete nvLb().ledger[hit.id];
  return hit.id;
}
// The board row with a bet's legs, for a bet that came with none: one NBA player's own props, on a board of the
// bet's own book, for a game that starts after the bet was made and inside three days of it.
function nvExportRow(b) {
  const sig = nvBetSig(b), nfl = sig.startsWith('nfl:');
  if (!sig || (b.lg !== 'nba' && !nfl) || (!nfl && String(b.player).includes(' + '))) return null;
  let best = null;
  for (const [k, B] of NV_BOARDS) {
    const league = k.split(':')[0];
    // (a picture's bet: any book's board has its legs and its game; its own book's board first, below. An NFL
    // bet: any book's NFL board, its own first: the slip's fair value is the same whoever lists it)
    if ((!b.pic && !nfl && nvBookOf(league) !== b.book) || NV_PY_LEAGUE(league) !== (nfl ? 'nfl' : 'nba')) continue;
    for (const row of B.rows.values()) {
      const starts = Number(row.starts) || 0;
      if (!Array.isArray(row.legs) || !row.legs.length || !(starts > b.at - 3600000) || starts - b.at > 3 * 86400000) continue;
      if (b.starts > 0 && Math.abs(starts - b.starts) > 3 * 3600000) continue;   // the picture's own start time: that game, not the next
      if (!nfl && (['mates', 'mate', 'game'].includes(row.kind) || String(row.player || '').includes(' + '))) continue;
      const rs = nvBetSig({ player: row.player, legs: row.legs.map(L => ({ stat: L.stat, line: Number(L.line), side: nvLegSide(L), text: nfl ? nvLegText(L) : undefined })) });
      const own = nvBookOf(league) === b.book;
      if (rs === sig && (!best || (own && !best.own) || (own === best.own && (row.at || 0) > (best.row.at || 0)))) best = { league, row, own };
    }
  }
  return best;
}
// ---- Every scan's fair value, kept by the slip ----
// Max, 12-2, of a picture's bets that read "no fair value saved": "aren't we saving every scan? So it should know
// old EV when I bet it and new EV?" Until now a board kept only its current rows (a pass replaces them), and
// NV_XB only each book's last price. Now every row a pass or a refresh prices for one NBA player's own props
// leaves its fair chance and its price here, by the slip (nvBetSig), until the game is five hours old: the last
// 40 readings a slip, and the row itself as last priced (to price the slip again). On disk as novig_fair.json.
// A bet that comes with no fair value (a tracker's picture or file) takes the reading whose price is nearest
// the bet's own: that is when it was bet, as near as can be told.
const NV_FV = new Map();   // slip -> { starts, league, row, obs: [{ at, book, x, p }] }
const NV_FV_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'novig_fair.json') : null;
let NV_FV_DIRTY = false;
function nvFairNote(league, row) {
  if (!row || !Array.isArray(row.legs) || !row.legs.length || NV_PY_LEAGUE(league) !== 'nba' || !row.player || String(row.player).includes(' + ') || ['mates', 'mate', 'game'].includes(row.kind)) return;
  const sig = nvBetSig({ player: row.player, legs: row.legs.map(L => ({ stat: L.stat, line: Number(L.line), side: nvLegSide(L) })) }), p = nvRowP(row);
  if (!sig || !(p > 0 && p < 1)) return;
  const starts = Number(row.starts) || 0, book = nvBookOf(league), at = Math.round((row.at || Date.now() / 1000) * 1000), x = row.slip_x > 1 ? row.slip_x : null;
  let e = NV_FV.get(sig);
  if (!e || (starts && e.starts && Math.abs(starts - e.starts) > 3 * 3600000)) { if (e && starts < e.starts) return; e = { starts, league, row: null, obs: [] }; NV_FV.set(sig, e); }
  const last = e.obs.filter(o => o.book === book).pop();
  if (last && (at <= last.at || (last.x === x && Math.abs(last.p - p) < 0.002))) { if (last && at > last.at) last.to = at; }
  else { e.obs.push({ at, book, x, p: Math.round(p * 10000) / 10000 }); if (e.obs.length > 40) e.obs.shift(); NV_FV_DIRTY = true; }
  // the row to price the slip again with: Novig's own where there is one, else the latest
  if (!e.row || book === 'novig' || nvBookOf(e.league) !== 'novig') { try { const t = JSON.stringify(row); if (t.length < 20000) { e.row = JSON.parse(t); e.league = league; e.starts = starts || e.starts; NV_FV_DIRTY = true; } } catch (_) { /* kept without it */ } }
}
// The reading a bet was made at: its own book's (any book's where it has none), from before the bet was seen,
// the one priced nearest the bet.
function nvFairOf(b) {
  const e = NV_FV.get(nvBetSig(b));
  if (!e || (b.starts > 0 && e.starts > 0 && Math.abs(b.starts - e.starts) > 3 * 3600000)) return null;
  const upTo = (b.at || Date.now()) + 5 * 60000;
  let obs = e.obs.filter(o => o.at <= upTo);
  if (obs.some(o => o.book === b.book)) obs = obs.filter(o => o.book === b.book);
  const best = obs.sort((p, q) => (b.x > 1 ? nvNear(p.x, b.x) - nvNear(q.x, b.x) : 0) || q.at - p.at)[0] || null;
  return { e, obs: best };
}
try { for (const [k, e] of Object.entries(JSON.parse(require('fs').readFileSync(NV_FV_FILE, 'utf8')))) NV_FV.set(k, e); } catch (_) { /* none kept yet */ }
setInterval(() => {
  const now = Date.now();
  for (const [k, e] of NV_FV) { const last = e.obs[e.obs.length - 1]; if ((e.starts && e.starts + 5 * 3600000 < now) || !last || last.at < now - 4 * 86400000) { NV_FV.delete(k); NV_FV_DIRTY = true; } }
  if (NV_FV_DIRTY && NV_FV_FILE) { NV_FV_DIRTY = false; nvWriteWhole(NV_FV_FILE, JSON.stringify(Object.fromEntries(NV_FV))); }
}, 60 * 1000).unref();
// A bet of the file that has no slip yet takes its board's row, where a board has one (at the import, and again
// while it is open: the board may not have had the slip when the file was read).
function nvExportAttach(b) {
  if (!b || b.via !== 'export' || b.res || b.row || (b.starts && !b.pic) || b.at < Date.now() - 4 * 86400000) return false;
  // the board's row now; else the slip as a scan last priced it. Its fair value when bet: the scans' reading (nvFairOf).
  const fair = nvFairOf(b);
  const hit = nvExportRow(b) || (fair && fair.e.row ? { league: fair.e.league, row: fair.e.row } : null);
  if (!hit) return false;
  const slip = nvLedgerSlip(hit.row);
  if (!slip.row) return false;
  if (fair && fair.obs && !(b.p0 > 0)) { b.p0 = fair.obs.p; b.p0at = fair.obs.at; }
  b.row = slip.row; b.board = hit.league; delete b.boardGuess; b.key = String(hit.row.key || ''); b.team = String(hit.row.team || '');
  b.starts = Number(hit.row.starts) > 0 ? Number(hit.row.starts) : null; b.r = slip.r; b.rough = slip.rough;
  { const g = nvBetCtx(hit.row).game; if (g) b.game = g; }   // (the game only: the rest of the row is today's, not the bet's)
  // (the legs stay the file's, without a fair chance: the row's are today's, not the bet's)
  return true;
}
// A bet of the file that no board has a row of (Max, 12-2, of a picture's Simons 16+ points with 4+ threes:
// "Current EV isn't being shown"; the boards ask a player's main lines and a band of higher ones, and he bet
// another). Its row is built off Novig's own book (scan.py --price: the legs' fair values there, the pair's r
// from the data, nothing quoted), and kept on the bet as a board's row is: priced again from then on as any
// other, and built again every two minutes the page is read (a leg modelled from his main line is not one a
// review reads again). Asked once every two minutes a bet at most, before its game starts. NBA, two of one
// player's lines. Its fair value when bet stays unknown: nothing read it then.
let NV_XPRICE_BUSY = null;
function nvExportPrice() {
  if (NV_XPRICE_BUSY) return NV_XPRICE_BUSY;
  const now = Date.now();
  const want = Object.values(nvLb().ledger).filter(b => b && b.via === 'export' && !b.res && (!b.row || b.built) && b.book !== 'kalshi' && b.lg === 'nba' && b.stake > 0 && nvBetSig(b) && !String(b.player).includes(' + ') &&
    Array.isArray(b.legs) && b.legs.length === 2 && !(b.starts > 0 && b.starts <= now) && b.at > now - 4 * 86400000 && !(b.triedAt > now - 120000) && (b.built || !nvExportRow(b))).slice(0, 40);
  if (!want.length) return Promise.resolve(0);
  want.forEach(b => { b.triedAt = now; });
  const ask = want.map(b => ({ player: b.player, legs: b.legs.map(L => ({ stat: NV_STAT1[L.stat] || L.stat, line: L.line, side: L.side === 'under' ? 'under' : 'over' })) }));
  NV_XPRICE_BUSY = new Promise(done => {
    let out = '', over = false, proc;
    const end = list => {
      if (over) return; over = true; clearTimeout(timer); NV_XPRICE_BUSY = null;
      let n = 0;
      want.forEach((b, i) => {
        const row = Array.isArray(list) ? list[i] : null;
        if (b.row && !(row && Array.isArray(row.legs) && row.j > 0 && row.j < 1)) return;   // built before, and not read now: as last built
        if (!row || !Array.isArray(row.legs) || !(row.j > 0 && row.j < 1)) { b.noRow = row && row.why ? String(row.why).slice(0, 200) : 'Novig\'s lines could not be read just now'; return; }
        // (the picture's own start time: that game, not his next)
        if (b.starts > 0 && Number(row.starts) > 0 && Math.abs(Number(row.starts) - b.starts) > 3 * 3600000) { b.noRow = 'Novig\'s open lines for him are another game\'s'; return; }
        const slip = nvLedgerSlip(row);
        if (!slip.row) return;
        delete b.noRow;
        b.row = slip.row; b.board = 'nba'; delete b.boardGuess; b.key = String(row.key || ''); b.team = String(row.team || '');
        if (Number(row.starts) > 0) b.starts = Number(row.starts);
        b.r = slip.r; b.rough = slip.rough; b.built = true;
        nvFairNote('nba', row);
        n++;
      });
      if (n) nvLedgerSave();
      done(n);
    };
    try { proc = require('child_process').spawn(PYTHON, [NV_SCAN_PY, '--price', '--league', 'nba'], { stdio: ['pipe', 'pipe', 'ignore'] }); }
    catch (_) { return end(null); }
    const timer = setTimeout(() => { proc.kill(); end(null); }, 60 * 1000);
    proc.stdout.on('data', c => { out += c; });
    proc.on('error', () => end(null));
    proc.on('close', () => { let list = null; try { list = JSON.parse(out.trim().split('\n').pop()); } catch (_) { /* not JSON */ } end(Array.isArray(list) && list.length === want.length ? list : null); });
    proc.stdin.on('error', () => {});
    proc.stdin.end(JSON.stringify(ask));
  });
  return NV_XPRICE_BUSY;
}
const nvPolyBtn = b => !!b && b.via === 'button' && b.book === 'polymarket';
function nvLedgerImport(text, tz, pre) {   // pre: bets already read ({ bets, bad }: Pikkit's API, nvPikkitSync)
  const read = pre || BET_EXPORT.readExport(text, { tz });
  const out = { rows: read.bets.length + read.bad.length, saved: 0, updated: 0, same: 0, notes: 0, changed: 0, kalshi: 0, kalshiIn: 0, kalshiHad: 0, open: 0, slips: 0, loose: 0, bad: read.bad.slice(0, 20), nbad: read.bad.length, books: {} };
  if (!read.bets.length) return out;
  const byXid = new Map(Object.values(nvLb().ledger).filter(b => b.xid).map(b => [b.xid, b]));
  // The bets already kept that a bet of the file may be: each is one bet of the file at most. A typed note on any
  // book; on Kalshi, the Bet button's buys too (the account's own fills: known as the file's bet, and left as they are).
  // A Polymarket Bet button buy is one too, and takes the file's numbers and result as a note does (Polymarket's
  // settlements are not read here): nvPolyBtn.
  // And a combo of the Polymarket account's history (ps:): known as the file's bet, and left as the account has it.
  const notes = new Set(Object.values(nvLb().ledger).filter(b => !b.xid && (b.via === 'note' || (b.via === 'button' && (b.book === 'kalshi' || b.book === 'polymarket')) || (b.via === 'history' && b.book === 'polymarket'))));
  const nearest = e => [...notes].filter(n => nvSameBet(n, e)).sort(nvSameOrder(null, e))[0];
  const span = {};   // book -> the file's first and last bet on it
  for (const e of read.bets.sort((a, b) => a.at - b.at)) {
    // Novig's parlays: the tracker gives Novig's quote before its parlay fee, and works a win's profit out from
    // that (.claude/skills/nba-sgp-fv: "+359 on Pikkit is 4.23x on the slip"). Kept at what the slip pays:
    // the quote's chance raised by the fee (novig.py FEE_RULES "new": 0.038 x -log2 of the chance).
    if (e.book === 'novig' && e.legs.length >= 2 && e.x > 1) {
      const q = 1 / e.x;
      e.rawX = e.x; e.x = Math.round(1 / (q * (1 + 0.038 * -Math.log2(q))) * 10000) / 10000;
      // A win's profit is Pikkit's, as Novig paid it (Max, 12-3: Pikkit's +$29.6k sits by Novig's own $28k; worked
      // out again from the quote less the fee it came to $15.7k): the price paid follows from it.
      if (e.res === 'won') {
        if (Number.isFinite(e.pnl) && e.pnl > 0 && e.stake > 0) e.x = Math.round((1 + e.pnl / e.stake) * 10000) / 10000;
        else e.pnl = Math.round(e.stake * (e.x - 1) * 100) / 100;
      }
    }
    const sp = span[e.book] || (span[e.book] = [e.at, e.at]); sp[1] = e.at;
    out.books[e.book] = (out.books[e.book] || 0) + 1;
    if (e.open) out.open++;
    const had = byXid.get(e.xid);
    if (had) {
      // The bet again. The file is the record (Max, 12-2: "Sometimes I round on the bot. So make this the source
      // of truth always"): a bet of the file, or a note known as one, follows the file's numbers at every read.
      let changed = false;
      if (had.via === 'export') {
        for (const k of ['stake', 'x', 'closeX', 'rawX', 'lg', 'label', 'player', 'game', 'starts']) if (e[k] !== undefined && e[k] !== null && e[k] !== '' && had[k] !== e[k]) { had[k] = e[k]; changed = true; }
        if (!had.row && JSON.stringify(had.legs) !== JSON.stringify(e.legs)) { had.legs = e.legs; changed = true; }
        if (e.got && JSON.stringify(had.got) !== JSON.stringify(e.got)) { had.got = e.got; had.gotSrc = 'pikkit'; changed = true; }
        if (e.res && (had.res !== e.res || had.pnl !== e.pnl || had.graded !== 'export')) { had.res = e.res; had.pnl = e.pnl; had.settled = e.settled || had.settled || Date.now(); had.graded = 'export'; delete had.gradeNote; changed = true; }
      } else if (had.via === 'note' || nvPolyBtn(had)) changed = nvExportOnto(had, e);
      else if (e.got && had.gotSrc !== 'pikkit' && nvGotFits(had, e)) { had.got = e.got; had.gotSrc = 'pikkit'; changed = true; }   // a Kalshi buy known by its Pikkit row: Pikkit's legs' numbers
      out[changed ? 'updated' : 'same']++;
      continue;
    }
    const note = nearest(e);
    if (note) {
      notes.delete(note); byXid.set(e.xid, note);
      if (note.via === 'note' || nvPolyBtn(note)) { const was = [note.stake, note.x]; nvExportOnto(note, e); out.notes++; if (was[0] !== note.stake || was[1] !== note.x) out.changed++; }
      else { note.xid = e.xid; out.kalshiHad++; if (e.got && nvGotFits(note, e)) { note.got = e.got; note.gotSrc = 'pikkit'; } }
      continue;
    }
    // A Kalshi bet the ledger does not have is not taken from the file: the account is read for those, and a
    // combo that came in from both would be counted twice.
    if (e.book === 'kalshi') { out.kalshi++; out.kalshiIn += e.stake; continue; }
    const id = 'px:' + e.xid;
    const b = nvLb().ledger[id] = { id, book: e.book, bookName: e.bookName || undefined, via: 'export', board: '', lg: e.lg, at: e.at, stake: e.stake, x: e.x, p0: null, xid: e.xid,
      key: '', player: e.player, team: '', game: e.game || undefined, label: e.label, starts: e.starts || null, src: e.src || undefined, legs: e.legs, r: null, rough: false, row: null, type: e.type || undefined, closeX: e.closeX || undefined, rawX: e.rawX || undefined };
    if (e.got) { b.got = e.got; b.gotSrc = 'pikkit'; }
    if (e.res) { b.res = e.res; b.pnl = e.pnl; b.settled = e.settled || Date.now(); b.graded = 'export'; }
    byXid.set(e.xid, b);
    out.saved++;
  }
  // Typed notes on the file's books, made between its first and last bet there, that are no bet of the file:
  // left as they are (the file may not be every bet), and said.
  for (const n of notes) { const sp = span[n.book]; if (n.via === 'note' && n.book !== 'kalshi' && sp && n.at > sp[0] && n.at < sp[1]) out.loose++; }
  for (const b of Object.values(nvLb().ledger)) if (nvExportAttach(b)) out.slips++;
  if (nvExportBoards()) out.boards = true;
  out.kalshiIn = Math.round(out.kalshiIn * 100) / 100;
  if (out.saved || out.updated || out.notes || out.kalshiHad || out.slips || out.boards) nvLedgerSave();
  nvLb().review.at = 0;   // the Open bets page prices the new list, not the last minute's
  console.log('[ledger] ' + (pre ? 'Pikkit' : 'export file') + ' read: ' + out.rows + ' rows, ' + out.saved + ' kept, ' + out.updated + ' brought up to date, ' + out.same + ' already kept, ' + out.notes + ' were notes (' + out.changed + ' given the file\'s numbers), ' +
    out.kalshiHad + ' Kalshi buys already kept, ' + out.kalshi + ' Kalshi rows left out, ' + out.nbad + ' not read');
  return out;
}
const nvNovigPaid = x => { const q = 1 / x; return Math.round(1 / (q * (1 + 0.038 * -Math.log2(q))) * 10000) / 10000; };   // a Novig parlay's quote, after its parlay fee (as nvLedgerImport)
const nvLegPart = L => { const st = NV_STAT1[L.stat] || L.stat; return `${st}|${st !== 'dd' && Number.isFinite(L.line) ? L.line : ''}|${L.side === 'under' ? 'under' : 'over'}`; };
const nvNear = (a, b) => (a > 0 && b > 0 ? Math.abs(Math.log(a / b)) : Infinity);
// How far a typed note is from a picture's bet, null where it is not that bet: the same legs, on the same game
// (or, with no start on one of them, noted in the last day and a half), and dollars within about 1.6x or a price
// within 5% (the picture's own, or for a Novig parlay what it pays after the fee).
function nvPicNote(n, e) {
  const sn = nvBetSig(n), se = nvBetSig(e);
  if (!sn || sn !== se) return null;
  if (n.starts > 0 && e.starts > 0 ? Math.abs(n.starts - e.starts) > 3 * 3600000 : Math.abs(n.at - (e.seen || e.at)) > 36 * 3600000) return null;
  const q = e.rawX || e.x;   // the card's own price: a kept bet's quote before the fee
  const ds = nvNear(n.stake, e.stake), dx = Math.min(nvNear(n.x, q), q > 1 && e.legs.length >= 2 ? nvNear(n.x, nvNovigPaid(q)) : Infinity);
  return ds <= 0.5 || dx <= 0.05 ? ds + Math.min(dx, 1) : null;
}
NV_FAIR_ON = true;
for (const [k, B] of NV_BOARDS) for (const r of B.rows.values()) nvFairNote(k.split(':')[0], r);   // the boards as they were saved
// The fair value at the close: every kept bet whose game starts in the next quarter hour is priced again,
// as the Open bets page prices (nvReviewer / nvReviewRun: the legs' books re-read, no quote asked), and
// the last answer before the start stands. A board whose fair values can't be re-read gets no close.
const NV_CLOSE_MS = 15 * 60 * 1000;
async function nvLedgerClose() {
  if (nvLb().closing) return;
  const now = Date.now(), groups = new Map();
  for (const b of Object.values(nvLb().ledger)) {
    if (!b.row || !b.starts || b.res || b.starts <= now || b.starts - now > NV_CLOSE_MS || !Array.isArray(b.row.legs) || !b.row.legs.length) continue;
    const rv = nvReviewer(b.board, b.row);
    if (!rv) continue;
    const k = rv.py + '|' + rv.lg, g = groups.get(k) || groups.set(k, { py: rv.py, lg: rv.lg, its: [] }).get(k);
    if (g.its.length < 200) g.its.push(b);
  }
  if (!groups.size) return;
  nvLb().closing = true;
  try {
    for (const g of groups.values()) {
      const got = await nvReviewRun(g.py, g.lg, g.its.map(b => b.row));
      if (!Array.isArray(got)) continue;
      g.its.forEach((b, i) => {
        const v = got[i];
        // (held: the board's fair values are not read again, the answer is the bet's own number back: not a close)
        if (b.starts <= Date.now()) return;
        if (!v || !(v.j > 0 && v.j < 1) || !Array.isArray(v.legs) || v.note || v.held) {
          // Not read again (12-3: Isaiah Joe's two 25+ PRA slips and every Kalshi NFL note had no close, and nothing
          // said why): the reason is kept, and the close is then the scans' last reading before the start (nvLedgerFill).
          b.closeMiss = { why: String((v && (v.why || v.note)) || (v && v.held ? 'held: the fair values are not read again off their own book' : 'no answer')).slice(0, 200), at: Date.now() };
          return;
        }
        b.close = { p: v.j, at: Date.now(), legs: v.legs.map(L => (L && L.p > 0 && L.p < 1 ? L.p : null)), src: 'review' };
        // the book's price for the slip at the close, where its board has the slip now (the last price a pass or a refresh asked)
        const on = NV_BOARDS.get(`${b.board}:0`) || NV_BOARDS.get(`${b.board}:1`), now = on && b.key ? on.rows.get(String(b.key)) : null;
        if (now && now.slip_x > 1) { b.close.x = now.slip_x; b.close.xAt = now.at ? Math.round(now.at * 1000) : null; }
        delete b.closeMiss;
      });
    }
    nvLedgerSave();
  } catch (e) { console.log('[ledger] close not read: ' + e.message); }
  nvLb().closing = false;
}
// A Kalshi bet's result: the account's settlements (scan_kalshi.py --settlements), read while a kept Kalshi
// bet has a game two hours or more behind it and no result. A combo that settled Yes won.
function nvLedgerSettle(force, recon) {
  const now = Date.now();
  // (three weeks at most: a position sold before its game never settles, and is not asked about for good)
  const open = Object.values(nvLb().ledger).filter(b => b.book === 'kalshi' && (b.ticker || b.legkey) && (!b.res || b.graded === 'box') && b.via !== 'history' && b.at > now - 21 * 86400000 && (b.starts ? b.starts + 2 * 3600000 : b.at + 6 * 3600000) < now);
  // recon (each night, and the page's own read): every "I bet" note on a Kalshi board with no result is checked
  // against the account, whenever its game is (nvKalshiUnbet). Ten minutes' grace, for a buy to show.
  const notes = recon ? Object.values(nvLb().ledger).filter(b => b.book === 'kalshi' && b.via === 'note' && !b.res && !b.xid && b.at > now - 21 * 86400000 && b.at < now - NV_KUNBET_GRACE) : [];
  const env = nvLbEnv();
  if (nvLb().settling || !(open.length || notes.length) || !NV_KALSHI_ON || env === null || (!force && now - nvLb().settleAt < 10 * 60 * 1000)) return Promise.resolve();
  nvLb().settling = true; nvLb().settleAt = now;
  const since = Math.floor(Math.min(...open.concat(notes).map(b => b.at)) / 1000) - 3600;
  // the account's open positions, read first: a note is let go only when the read is a fresh one that did not fail
  const lb0 = nvLb(), acct = nvLbAcct(lb0);
  const heldRead = !notes.length || !acct ? Promise.resolve(null) : nvKposRead(acct).then(() => { const P = nvKposOf(acct); return !P.error && Date.now() - P.at < 5 * 60 * 1000 ? P.list : null; }, () => null);
  return heldRead.then(held => new Promise(done => nvLbRun(lb0, () => {
    // --legs: each settled combo with the markets it was on, for the bets that have no ticker of their own
    require('child_process').execFile(PYTHON, [NV_KALSHI_PY, '--settlements', '--legs', '--since', String(since)], { timeout: 150 * 1000, maxBuffer: 64 << 20, env }, (e, out, err) => {
      nvLb().settling = false;
      let list = null;
      try { list = JSON.parse(String(out).trim().split('\n').pop()); } catch (_) { /* said below */ }
      if (!Array.isArray(list)) { console.log('[ledger] settlements not read: ' + String(err || (e && e.message) || 'no answer').trim().split('\n').pop().slice(0, 200)); return done(); }
      const by = new Map(list.filter(s => s && s.ticker).map(s => [s.ticker, s]));
      const byLegs = new Map(list.filter(s => s && Array.isArray(s.legs) && s.legs.length).map(s => [nvLegKey(s.legs), s]));
      let n = 0, sold = 0, same = 0;
      // Every kept Kalshi bet, not only the ones waiting: one already graded off the box score, or noted with no
      // ticker, is still the same combo as an entry of Kalshi's history, which is then not a second bet.
      const mine = Object.values(nvLb().ledger).filter(b => b.book === 'kalshi' && b.via !== 'history' && (b.ticker || b.legkey));
      for (const b of mine) {
        const s = (b.ticker && by.get(b.ticker)) || (b.legkey && byLegs.get(b.legkey));
        if (!s) continue;
        if (!b.ticker && s.ticker) b.ticker = s.ticker;
        if (s.ticker && nvLb().ledger['ks:' + s.ticker]) { delete nvLb().ledger['ks:' + s.ticker]; same++; }
        if (b.res && b.graded !== 'box') continue;   // Kalshi's result or one set by hand stands; a box-score one gives way to Kalshi's
        // Nothing held on the Yes side when it settled: it was sold first, and what it sold for is not in a settlement.
        if (!(s.yes > 0)) { if (!b.gradeNote) { b.gradeNote = 'sold on Kalshi before it settled: mark it by hand'; sold++; } continue; }
        b.res = s.result === 'yes' ? 'won' : s.result === 'no' ? 'lost' : 'void';
        b.pnl = b.res === 'won' ? Math.round((b.stake * b.x - b.stake) * 100) / 100 : b.res === 'lost' ? -b.stake : 0;
        b.settled = s.at ? s.at * 1000 : now; b.graded = 'kalshi'; delete b.gradeNote; n++;
      }
      const gone = held ? nvKalshiUnbet(notes, by, byLegs, held, now) : 0;
      if (n || sold || same || gone) nvLedgerSave();
      console.log('[ledger] settlements read: ' + list.length + ' settled on Kalshi, ' + open.length + ' bets waiting, ' + n + ' given a result' + (notes.length ? ', ' + notes.length + ' "I bet" notes checked against the account' + (held ? ' (' + gone + ' not on it, let go)' : ' (its positions not read: none let go)') : '') + (sold ? ', ' + sold + ' sold before settling' : '') + (same ? ', ' + same + ' of Kalshi\'s history were bets already kept' : ''));
      done();
    });
  })));
}
// "I bet" notes the Kalshi account never had. A note is the book of the board it was pressed on, and a Kalshi one
// only gets a result from the account. (Max, 12-6, of five Isaiah Joe notes made on a Kalshi card that sat at "no
// result yet": "I don't see that bet in Kalshi", then "I don't think we need the 24 hour rule. You shouldn't see
// them pending because they aren't there. Every night, just pull all open/closed Kalshi bets and match them".)
// So each night (NV_KRECON_HOUR), and when Bet history asks for the results itself, every Kalshi note with no
// result is matched to the account: its open positions (`held`) and its settlements since an hour before the
// note. One on neither is let go from the ledger and the database, whenever its game is. A Bet button buy is never
// let go: the account has it. The id is kept two weeks (bet_unbet*.json), so the device sending the note again
// does not bring it back.
const NV_KUNBET_GRACE = 10 * 60 * 1000, NV_KRECON_HOUR = 10;   // 10:00 UTC: the night's games are over everywhere
function nvKalshiUnbet(notes, by, byLegs, held, now) {
  const lb = nvLb(), un = lb.unbet, ids = [];
  let aged = false;
  for (const k of Object.keys(un)) if (!(un[k] > now - NV_UNBET_KEEP)) { delete un[k]; aged = true; }
  const heldT = new Set(held.map(h => h && h.ticker).filter(Boolean)), heldL = new Set(held.filter(h => h && Array.isArray(h.legs) && h.legs.length).map(h => nvLegKey(h.legs)));
  for (const b of notes) {
    if (lb.ledger[b.id] !== b || b.res) continue;   // (given a result by this read)
    if ((b.ticker && (heldT.has(b.ticker) || by.get(b.ticker))) || (b.legkey && (heldL.has(b.legkey) || byLegs.get(b.legkey)))) continue;   // held, or settled (sold first, say)
    console.log('[ledger] "I bet" note not on the Kalshi account, let go' + (lb.owner ? '' : ' (member ' + lb.id + ')') + ': ' + b.player + ' · ' + (b.label || '') + ' · $' + b.stake + ' · ' + new Date(b.at).toISOString());
    un[b.id] = now; ids.push(b.id);
    delete lb.ledger[b.id];
  }
  if (ids.length) { nvDbDrop(ids); lb.review.at = 0; }
  if ((ids.length || aged) && lb.unbetFile) try { fs.writeFileSync(lb.unbetFile, JSON.stringify(un), { mode: 0o600 }); } catch (_) { /* kept in memory */ }
  return ids.length;
}
// The bets made before the ledger was kept (Max, 12-1): every combo the Kalshi account has had settled, with
// Kalshi's own words for it and its legs (scan_kalshi.py --settlements --legs). One entry a combo, as Kalshi
// has it: dollars in with fees, contracts, the result and the dollars back. There is no fair value for
// these (the scanner's was not kept), so they count in the results and not in the edges, and their time
// is when they settled, not when they were bought. A combo the ledger already has from the Bet button is left.
const NV_KLINE = { KXNBASPREAD: 'spread', KXNBATEAMTOTAL: 'team total', KXNBATOTAL: 'total', KXNBAGAME: 'moneyline', KXNBA2D: 'double-double', KXNFLSPREAD: 'spread', KXNFLTEAMTOTAL: 'team total', KXNFLTOTAL: 'total', KXNFLGAME: 'moneyline', KXNFL1Q: '1st quarter winner', KXNFLFIRSTTDTEAM: 'first TD team', KXNFL1H: '1st half winner',
                   KXNFL1QSPREAD: '1st quarter spread', KXNFL1HSPREAD: '1st half spread', KXNFL1QTOTAL: '1st quarter total', KXNFL1HTOTAL: '1st half total',
                   KXNFL1HTEAMTOTAL: '1st half team total' };
const nvKLeague = id => (/^KXNBA/.test(id) ? 'nba' : /^KXNFL/.test(id) ? 'nfl' : /^KX(NCAAMB|NCAAB|CBB)/.test(id) ? 'cbb' : /^KX(NCAAF|CFB)/.test(id) ? 'cfb' : /^KXNHL/.test(id) ? 'nhl' : /^KX(EPL|UCL|UEL|UECL|MLS|LALIGA|SERIEA|BUNDESLIGA|LIGUE1|EFL|SOCCER)/.test(id) ? 'soccer' : 'other');
// The board a combo of Kalshi's history would have been bet from (Max, 12-1: why is $49k under "Kalshi" with no
// grouping), worked out from its legs: the league by the markets' series, then a game line among the legs
// (Lines), three legs (3-Leg), points with threes (Pts + 3s), else the pairs board. So the history sits in the
// same rows as the bets kept since, on the Bet history page's By board.
function nvHistoryBoard(lg, legs) {
  if (!Array.isArray(legs) || !legs.length) return '';
  if (lg === 'cbb' || lg === 'cfb' || lg === 'nhl') return 'kalshi' + lg;   // NHL: the Kalshi NHL board's teammates
  if (lg !== 'nba' && lg !== 'nfl') return '';
  const props = new Set(Object.values(NV_KSTAT).concat('double-double')), stats = legs.map(L => String(L.stat || ''));
  // the quarters and halves board's markets alone (12-7)
  const NV_Q1H = ['1st quarter winner', 'first TD team', '1st half winner', '1st quarter spread', '1st half spread', '1st quarter total', '1st half total', '1st half team total'];
  if (lg === 'nfl' && stats.length && stats.every(t => NV_Q1H.includes(t))) return 'kalshinflq1';
  if (stats.some(t => !props.has(t))) return lg === 'nba' ? 'kalshinbaline' : 'kalshinflline';
  if (legs.length >= 3) return lg === 'nba' ? 'kalshinbatri' : 'kalshinfltri';
  if (lg === 'nfl') return 'kalshinfl';
  return stats.includes('points') && stats.includes('threes') ? 'kalshinba3' : 'kalshinba';
}
for (const b of Object.values(nvLb().ledger)) if (b && b.via === 'history' && !b.board) b.board = nvHistoryBoard(b.lg, b.legs);   // the ones brought in before this
// An export file's or a picture's bet that no note or scanner row claimed (Max, 12-2: "how can we make it put
// everything in a category?"): its board worked out from its book, league and legs, as a Kalshi history bet's is
// above. ProphetX and DK NBA slips are those boards'; an NBA slip with a team leg (spread, total, team total,
// moneyline) is NBA Team's, one with steals or blocks NBA Stl + Blk's, one player's one stat at two lines a
// Ladder's; NHL props are NHL's and its lines NHL Lines'. A league with no board of its own is filed under it.
// `boardGuess` says the board was worked out, so a scanner row found later (nvExportAttach) still takes its place.
const NV_TEAM_STATS = new Set(['spread', 'moneyline', 'total', 'team total', '']);
function nvExportBoard(b) {
  const lg = String(b.lg || 'other'), legs = Array.isArray(b.legs) ? b.legs : [];
  if (lg === 'nba' && b.book === 'prophetx') return 'pxnba';
  if (lg === 'nfl' && b.book === 'prophetx') return 'pxnfl';
  if (lg === 'nhl' && b.book === 'prophetx') return 'pxnhl';
  if (lg === 'cfb' && b.book === 'prophetx') return 'pxcfb';
  if (lg === 'cbb' && b.book === 'prophetx') return 'pxcbb';
  if (lg === 'nba' && b.book === 'dk') return 'dknba';
  const props = legs.length > 0 && legs.every(L => L && L.who && !NV_TEAM_STATS.has(String(L.stat || '')));
  const ladder = props && legs.length >= 2 && new Set(legs.map(L => L.who + '|' + L.stat)).size === 1;
  if (lg === 'nba') return !props ? 'nbateam' : legs.some(L => ['stl', 'blk', 'stk'].includes(L.stat)) ? 'nbastk' : ladder ? 'ladder' : 'nba';
  if (lg === 'nfl') return ladder ? 'nflladder' : 'nfl';
  if (lg === 'nhl') return props ? 'nhl' : 'nhllines';
  return lg;
}
function nvExportBoards() {
  let n = 0;
  for (const b of Object.values(nvLb().ledger)) {
    if (!b || b.via !== 'export' || b.book === 'kalshi' || (b.board && !b.boardGuess)) continue;
    const want = nvExportBoard(b);
    if (want && want !== b.board) { b.board = want; b.boardGuess = true; n++; }
  }
  return n;
}
if (nvExportBoards()) nvLedgerSave();   // the ones brought in before this
function nvLedgerBackfill() {
  const env = nvLbEnv();
  if (env === null) return Promise.resolve({ error: 'your Kalshi key can\'t be read: add it again on the Group page' });
  if (nvLb().backfilling || !NV_KALSHI_ON) return Promise.resolve({ error: NV_KALSHI_ON ? 'already reading' : 'the Kalshi boards are off' });
  nvLb().backfilling = true;
  return new Promise(done => {
    require('child_process').execFile(PYTHON, [NV_KALSHI_PY, '--settlements', '--legs'], { timeout: 150 * 1000, maxBuffer: 64 << 20, env }, (e, out, err) => {
      nvLb().backfilling = false;
      let list = null;
      try { list = JSON.parse(String(out).trim().split('\n').pop()); } catch (_) { /* said below */ }
      if (!Array.isArray(list)) return done({ error: String(err || (e && e.message) || 'no answer').trim().split('\n').pop().slice(0, 200) });
      const have = new Set(Object.values(nvLb().ledger).filter(b => b.ticker && b.via !== 'history').map(b => b.ticker));
      const haveLegs = new Set(Object.values(nvLb().ledger).filter(b => b.legkey && b.via !== 'history' && b.book === 'kalshi').map(b => b.legkey));   // kept with no ticker: known by its markets
      let n = 0;
      const notSgp = [];
      for (const h of list) {
        if (!h || !/^KXMVE/.test(String(h.ticker || '')) || have.has(h.ticker) || !(h.yes > 0) || h.no > 0) continue;
        // Same-game combos only (Max, 12-3: "all of the tools bets should be SGPs. if they aren't, i dont want
        // them"): every leg on one event (the market ID's middle part: KXNFLRECYDS-25DEC04KCLAR-...), two or more.
        const evs = new Set((Array.isArray(h.legs) ? h.legs : []).map(L => String(L.id || '').split('-')[1] || '?'));
        if (!(Array.isArray(h.legs) && h.legs.length >= 2 && evs.size === 1 && !evs.has('?'))) { if (nvLb().ledger['ks:' + h.ticker]) { delete nvLb().ledger['ks:' + h.ticker]; notSgp.push('ks:' + h.ticker); } continue; }
        if (Array.isArray(h.legs) && h.legs.length && haveLegs.has(nvLegKey(h.legs))) { delete nvLb().ledger['ks:' + h.ticker]; continue; }   // combos held on the Yes side only
        const stake = Math.round(((h.cost || 0) + (h.fees || 0)) * 100) / 100;
        if (!(stake > 0)) continue;
        const legs = (Array.isArray(h.legs) ? h.legs : []).map(L => {
          const t = String(L.id || '').split('-'), st = NV_KSTAT[t[0]] || NV_KLINE[t[0]] || t[0].replace(/^KX/, '').toLowerCase(), num = t[t.length - 1], under = L.side === 'no';
          return { text: (/^\d+$/.test(num) && NV_KSTAT[t[0]] ? (under ? 'under ' + num + ' ' : num + '+ ') : under ? 'no ' : '') + st, stat: st, side: under ? 'under' : 'over', line: /^\d+$/.test(num) ? Number(num) - 0.5 : null, p: null };
        });
        const res = h.result === 'yes' ? 'won' : h.result === 'no' ? 'lost' : 'void', at = h.at ? h.at * 1000 : Date.now();
        const lg_ = legs.length ? nvKLeague(String(h.legs[0].id || '')) : 'other';
        if (!NV_KEEP_KLG.has(lg_)) { if (nvLb().ledger['ks:' + h.ticker]) { delete nvLb().ledger['ks:' + h.ticker]; notSgp.push('ks:' + h.ticker); } continue; }   // (the leagues the tool bets: NV_KEEP_KLG: Kalshi's NHL too)
        nvLb().ledger['ks:' + h.ticker] = { id: 'ks:' + h.ticker, book: 'kalshi', via: 'history', board: nvHistoryBoard(lg_, legs), lg: lg_, at,
          stake, x: Math.round(h.yes / stake * 10000) / 10000, p0: null, ticker: h.ticker, contracts: h.yes, key: '', player: '', team: '',
          label: String(h.title || legs.map(L => L.text).join(' · ') || h.ticker).slice(0, 200), starts: null, legs, r: null, rough: false, row: null,
          res, pnl: Math.round(((h.revenue || 0) - stake) * 100) / 100, settled: at, graded: 'kalshi' };
        // A picture's bet that is this combo, kept as Novig's because the account could not be read when the picture
        // was (nvLedgerPicture leaves out what is held on Kalshi): the same legs and dollars, kept once, as Kalshi's.
        const parts = legs.map(nvLegPart).sort().join(',');
        for (const o of Object.values(nvLb().ledger)) if (o.via === 'export' && o.pic && Math.abs(o.at - at) < 4 * 86400000 && nvNear(o.stake, stake) <= 0.08 && o.legs.map(nvLegPart).sort().join(',') === parts) { delete nvLb().ledger[o.id]; break; }
        n++;
      }
      if (notSgp.length) { nvDbDrop(notSgp); nvLb().review.at = 0; console.log('[ledger] ' + notSgp.length + ' Kalshi history combos let go: not one game'); }
      if (n || notSgp.length) nvLedgerSave();
      console.log('[ledger] Kalshi history read: ' + list.length + ' settled markets, ' + n + ' combos kept');
      done({ settled: list.length, kept: n });
    });
  });
}
// The Polymarket account's bets (Max, 12-2: "Poly should just match Kalshi ... And pull my bets as well"):
// every combo it has bought and what became of it (scan_polymarket.py --history: the account's trades and
// settlements). A combo the ledger already has (the Bet button's buy, or an "I bet" note whose row carries the
// combo) is that bet, given its result here; any other is kept as one entry of the account's history (ps:),
// dollars in with the fee, contracts, and the result once it has settled. Read at most every ten minutes, the
// last 30 days of activity; the Bet history page's "Bring in the history" reads all of it.
function nvPolySync(full) {
  const env = nvLbEnv();
  if (nvLb().psync.busy || !nvLbPoly() || env === null || (!full && Date.now() - nvLb().psync.at < 10 * 60 * 1000)) return Promise.resolve({ error: nvLb().psync.busy ? 'already reading' : !nvLbPoly() ? (nvLb().owner ? 'Polymarket key not set on the server' : 'no Polymarket key of yours in the group') : null, skipped: true });
  nvLb().psync = { busy: true, at: Date.now() };
  const args = [PM_PY, '--history'].concat(full ? [] : ['--since', String(Math.floor(Date.now() / 1000) - 30 * 86400)]);
  return new Promise(done => {
    require('child_process').execFile(PYTHON, args, { timeout: 180 * 1000, maxBuffer: 64 << 20, env }, (e, out, err) => {
      nvLb().psync.busy = false;
      let list = null;
      try { list = JSON.parse(String(out).trim().split('\n').pop()); } catch (_) { /* said below */ }
      if (!Array.isArray(list)) { const why = String(err || (e && e.message) || 'no answer').trim().split('\n').pop().slice(0, 200); console.log('[ledger] Polymarket history not read: ' + why); return done({ error: why }); }
      let graded = 0, kept = 0, same = 0;
      const res2 = h => (h.result === 'won' || h.result === 'lost' || h.result === 'void' ? h.result : null);
      for (const h of list) {
        if (!h || !/^(caoc|crossd)-/.test(String(h.ticker || ''))) continue;
        const legs = (Array.isArray(h.legs) ? h.legs : []).map(L => ({ text: String(L.text || L.id || '').slice(0, 80), stat: String(L.stat || ''), side: L.side === 'no' ? 'under' : 'over',
          line: Number.isFinite(Number(L.line)) && L.line !== null ? Number(L.line) : null, p: null }));
        const lk = Array.isArray(h.legs) && h.legs.length ? nvLegKey(h.legs) : '';
        // the ledger's own bets on this combo: by its symbol, or (a note from before rows carried it) by its markets
        // (Max, 12-4: "Poly not auto grading"): by the legs too when the bet carries a symbol of its own, as Kalshi's
        // settlements match a bet by its markets (legkey) as well as its ticker
        const mine = Object.values(nvLb().ledger).filter(b => b && b.book === 'polymarket' && b.via !== 'history' && (b.combo === h.ticker || (lk && b.row && nvPolyLegKey(b.row) === lk)));
        const settled = res2(h), at = h.settled ? h.settled * 1000 : Date.now();
        if (mine.length) {
          if (nvLb().ledger['ps:' + h.ticker]) { delete nvLb().ledger['ps:' + h.ticker]; same++; }
          for (const b of mine) {
            if (!b.combo) b.combo = h.ticker;
            // The account is the record (Max, 12-4: graded by hand as the combos settled, so Polymarket's results,
            // a win among them, never landed): its result replaces a box-score or hand one. The export file's stands,
            // and so does a hand result on a combo sold before it settled (the account has no result for it).
            // A result the account gave before follows the account (Max, 12-4: "These did not void": the read gave
            // every settled combo Void; one it can no longer tell is taken off, not left wrong).
            const sold = h.sold > 0 && h.sold >= h.contracts - 1e-6;
            if (b.graded === 'polymarket' && b.res !== settled) {
              if (!settled) { delete b.res; delete b.pnl; delete b.settled; delete b.graded; graded++; continue; }
            } else if (b.res && b.graded !== 'box' && (b.graded !== 'hand' || sold || !settled)) continue;
            if (!settled) { if (sold && !b.gradeNote) b.gradeNote = 'sold on Polymarket before it settled: mark it by hand'; continue; }
            b.res = settled;
            b.pnl = settled === 'won' ? Math.round((b.stake * b.x - b.stake) * 100) / 100 : settled === 'lost' ? -b.stake : 0;
            b.settled = at; b.graded = 'polymarket'; delete b.gradeNote; graded++;
          }
          continue;
        }
        if (!(h.contracts > 0)) continue;   // a settlement whose buy is older than the read: the bet is kept already, or was never seen
        const stake = Math.round(((h.cost || 0) + (h.fees || 0)) * 100) / 100;
        if (!(stake > 0)) continue;
        const who = [...new Set((h.legs || []).map(L => L.player).filter(Boolean))];
        // NHL by its markets' slugs (aec-nhl-bos-tor-...): the script has no NHL stat words, so its legs carry none
        const nhl = (h.legs || []).some(L => /(^|-)nhl-/.test(String(L.id || '')));
        const lg = nhl ? 'nhl' : legs.some(L => ['pts', 'reb', 'ast', 'tpm', 'pra', 'stl', 'blk'].includes(L.stat)) ? 'nba' : legs.some(L => L.stat) ? 'nfl' : 'other';
        const was = nvLb().ledger['ps:' + h.ticker];
        const e = { id: 'ps:' + h.ticker, book: 'polymarket', via: 'history', board: '', lg, at: h.at ? h.at * 1000 : Date.now(),
          stake, x: Math.round(h.contracts / stake * 10000) / 10000, p0: null, combo: h.ticker, contracts: h.contracts, key: '', player: who.join(' + '), team: '',
          label: String(h.title || legs.map(L => L.text).join(' · ') || h.ticker).slice(0, 200), starts: null, legs, r: null, rough: false, row: null };
        if (settled) Object.assign(e, { res: settled, pnl: Math.round(((h.revenue || 0) - stake) * 100) / 100, settled: at, graded: 'polymarket' });
        else if (h.sold > 0 && h.sold >= h.contracts - 1e-6) e.gradeNote = 'sold on Polymarket before it settled: mark it by hand';
        if (was) { for (const k of ['xid', 'noted']) if (was[k] !== undefined) e[k] = was[k]; if (was.res && was.graded !== 'polymarket' && !e.res) Object.assign(e, { res: was.res, pnl: was.pnl, settled: was.settled, graded: was.graded }); }
        else {
          // A bet of a tracker's export that is this combo: the account is the record, the file's entry is folded into it.
          const twin = Object.values(nvLb().ledger).filter(o => o.via === 'export' && o.book === 'polymarket' && nvSameBet(o, e)).sort((p, q) => Math.abs(p.at - e.at) - Math.abs(q.at - e.at))[0];
          if (twin) { e.xid = twin.xid; delete nvLb().ledger[twin.id]; }
        }
        if (JSON.stringify(was) !== JSON.stringify(e)) { nvLb().ledger[e.id] = e; kept++; }
      }
      if (graded || kept || same) nvLedgerSave();
      console.log('[ledger] Polymarket history read: ' + list.length + ' combos, ' + graded + ' bets given a result, ' + kept + ' kept from the account' + (same ? ', ' + same + ' were bets already kept' : ''));
      done({ combos: list.length, graded, kept });
    });
  });
}
// Each bet's legs' own numbers off ESPN (boxScores.js: NBA, WNBA, NFL, college football and basketball, NHL; player
// props and game lines), for the review of the legs' fair values (Max, 12-3: "Fix #2"). No result is set here (Max,
// 12-3: "We don't need a grader ... everything is via api now"): the books' accounts give those.
const BOX = require('./boxScores');
const nvEtDay = BOX.etDay;

// The paper account (paperTrade.js; Max, 12-4: "add a paper trading account to see if you auto bet poly and Kalshi ...
// every new scan, it'll make a decision"). After every Kalshi or Polymarket pass (Fetch, Auto-scan, Compare; a pass
// stopped part-way too), the rows it priced are put to the account's rules; what clears them is a paper ticket at
// the quoted price. Nothing is bought. Graded off the box scores every ten minutes. Kept beside the boards.
const PAPER = require('./paperTrade').create({ file: NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'paper.json') : null, write: nvWriteWhole,
  box: BOX, stats: NV_STAT1, log: m => console.log(m), db: SCAN_DB });
// Saved (Max, 12-4: "save this data so we can track it"): every ticket, price and decision goes to the database too
// (scanDb.js paper_*). Where the file is gone (a redeploy with no volume), the latest run is read back from it.
if (SCAN_DB.on && !PAPER.hadFile()) SCAN_DB.loadPaper().then(d => { if (d && PAPER.restore(d)) console.log(`[paper] read back from the database: ${d.tickets.length} tickets`); });
function nvPaperPass(league, wide, B) {
  if (!nvKalshi(league) || !B || !B.seen || !B.seen.size) return;
  try {
    const rows = [...B.rows.values()].filter(r => B.seen.has(r.key)).map(r => ({ row: r, hidden: !!(nvLong(league, r) || nvOut(league, r)),
      gtd: nvFlag(league, r).gtd || null, game: nvGameName(league, r) || null, sigs: nvSigs(league, r), others: nvBooksOf(league, r, true) }));
    PAPER.onPass({ board: league, book: nvBook4(league), sport: NV_PY_LEAGUE(league), wide: !!wide, rows });
  } catch (e) { console.log('[paper] pass not decided: ' + e.message); }
}
setTimeout(() => PAPER.grade().catch(() => {}), 60000).unref();
// Reprice (Max, 12-4: "add reprice so I can see if EV is moving with you"): the open tickets' slips asked again, one at a
// time, as a board row's ↻ (nvRequote, on the pooled keys; a combo already made costs nothing of the week's allowance).
// Each answer goes on the ticket's EV trail. From the page (one ticket, or all), and by itself every 30 minutes for the
// tickets no pass or reprice has priced in the last 20. At most 25 tickets a round.
let NV_PAPER_RP = null;   // the round running: { started, total, done }
const nvPaperOne = t => new Promise(done => {
  const row = t.row || nvRowOf(t.board, false, t.key);
  if (!row) return done({ why: 'the slip is no longer on the board, and the ticket kept no copy of it' });
  nvRequote(t.board, false, t.key, (why, r, code) => done({ why, r, code }), false, null, row);
});
async function nvPaperReprice(o) {
  if (NV_PAPER_RP) return false;
  const list = PAPER.toReprice(o).slice(0, 25);
  if (!list.length) return true;
  NV_PAPER_RP = { started: Date.now(), total: list.length, done: 0 };
  try {
    for (const t of list) {
      let a = null;
      for (let i = 0; i < 30; i++) { a = await nvPaperOne(t); if (a.code !== 429) break; await new Promise(r => setTimeout(r, 2000)); }   // a board's ↻ is running: wait for it
      PAPER.mark(t.id, a.r, a.why);
      NV_PAPER_RP.done++;
    }
  } catch (e) { console.log('[paper] reprice stopped: ' + e.message); }
  NV_PAPER_RP = null;
  return true;
}
setInterval(() => { if (!NV_PAPER_RP) nvPaperReprice({ fresh: 20 }); }, 30 * 60000).unref();
setInterval(() => PAPER.grade().catch(e => console.log('[paper] grading stopped: ' + e.message)), 10 * 60000).unref();
async function nvLedgerGrade() {
  if (nvLb().grading) return;
  const now = Date.now();
  const open = Object.values(nvLb().ledger).filter(b => !b.got && BOX.SPORT[b.lg] && b.starts && b.starts + 2 * 3600000 < now && b.starts > now - 10 * 86400000 && BOX.gradable(b.legs));
  if (!open.length) return;
  nvLb().grading = true;
  let n = 0;
  try {
    for (const b of open) {
      let g;
      try { g = await BOX.got(b.lg, { player: b.player, label: b.label, legs: b.legs, starts: b.starts }); } catch (e) { console.log('[ledger] box scores not read: ' + e.message); break; }
      if (g.got) { b.got = g.got; n++; }   // (not final yet, or nothing of it found: nothing)
    }
    if (n) { nvLedgerSave(); nvLb().review.at = 0; console.log('[ledger] ' + n + ' bet(s) given their legs\' box-score numbers'); }
  } catch (e) { console.log('[ledger] box scores stopped: ' + e.message); }
  nvLb().grading = false;
  return n;
}
// The scans' readings put on the bets (12-3: 1,800 of 2,300 bets had no fair value when bet, and 110 a close). Once
// a bet's game has started, its slip's readings in the database (by the legs, nvBetSig, or by its board's key, as
// nvDbNote keeps them) give it:
//   closeScan  the last reading before the start, its own book's where there is one: the fair value and the book's
//              price then. The same measure on every board; and the close (src 'scan') where the review gave none.
//   p0         where none was kept (an export's bet, Kalshi's history): the reading nearest before the bet, on its
//              own book where there is one, within six hours (p0src 'scan').
//   legs       each leg's fair value at the bet (L.p, psrc 'scan') and at the close (closeScan.legs), where a leg had none.
// A bet no sig finds is matched to the day's slips by its legs and players. Read once a bet (fill 2), an hour into its game.
// A bet's legs matched to a slip's legs (stat, line and side, a spread's line either way round): the slip's leg
// index of each of the bet's, or null where any is missing.
const nvLegK = L => { const st = BOX.canon(L.stat) || String(L.stat || ''); const ln = Number(L.line); return st + '|' + (st === 'cover' || st === 'h1cover' ? Math.abs(ln) : ['ml', 'h1ml'].includes(st) ? '' : ln) + '|' + (['cover', 'h1cover', 'ml', 'h1ml'].includes(st) ? '' : L.side === 'under' ? 'under' : 'over'); };
function nvLegOrder(betLegs, slipLegs) {
  if (!Array.isArray(betLegs) || !Array.isArray(slipLegs) || betLegs.length !== slipLegs.length || !betLegs.length) return null;
  const used = new Set(), out = betLegs.map(L => { const k = nvLegK(L), j = slipLegs.findIndex((M, x) => !used.has(x) && nvLegK(M) === k); if (j >= 0) used.add(j); return j; });
  return out.includes(-1) ? null : out;
}
// The players a bet or a slip names (nvBoxName's spelling): its player(s), and each leg's own "who"
const nvNamesOf = o => new Set([...String(o.player || '').split(' + '), ...(Array.isArray(o.legs) ? o.legs.map(L => L && L.who) : [])].filter(n => n && !String(n).includes(' @ ')).map(n => BOX.nm(n)));
async function nvLedgerFill() {
  if (!SCAN_DB.on || nvLb().filling) return;
  const now = Date.now();
  // (fill 2: the legs' fair values with them, and a bet matched by its legs where no sig of a scan's is its own)
  // An open bet with no fair value when bet (a Pikkit bet of any kind: NFL, a game line, two players; Max, 12-3:
  // "Yes. All sorts") is looked up too, for that alone, every few minutes for its first hour or until one is found:
  // its close waits for its game.
  const isDone = b => b.starts + 3600000 < now;
  const want = Object.values(nvLb().ledger).filter(b => b && b.starts && b.at && b.starts > now - 5 * 86400000 && (isDone(b)
    ? b.fill !== 2
    : !b.res && !(b.p0 > 0) && b.at < now - 60000 && b.at > now - 3 * 86400000 && !(b.p0try > now - 4 * 60000) && (b.p0tries || 0) < 15));
  if (!want.length) return;
  nvLb().filling = true;
  try {
    const sigsOf = b => [nvBetSig(b), b.key && b.board ? nvBookOf(b.board) + ':' + b.board + ':' + b.key : ''].filter(Boolean);
    const sigs = [...new Set(want.flatMap(sigsOf))];
    const from = Math.min(...want.map(b => Math.min(b.at, b.starts))) - 6 * 3600000, to = Math.max(...want.map(b => isDone(b) ? b.starts : Math.min(b.starts, b.at + 5 * 60000)));
    const all = sigs.length ? await SCAN_DB.readings(sigs, from, to) : [];
    const bySig = new Map(), bySlip = new Map();
    for (const o of all) { (bySig.get(o.sig) || bySig.set(o.sig, []).get(o.sig)).push(o); }
    // the bets no sig found: the day's slips of their leagues, matched by the legs and the players (a Pikkit or export
    // bet of a game line, a two-player slip, an NFL slip: kept under its board's key, which the bet does not have)
    const lost = want.filter(b => !sigsOf(b).some(k => bySig.has(k)) && Array.isArray(b.legs) && b.legs.length);
    const slipOf = new Map(), slipLegs = new Map();
    if (lost.length) {
      const days = [...new Set(lost.map(b => nvEtDay(b.starts)))], lgs = [...new Set(lost.map(b => b.lg).filter(Boolean))];
      const slips = await SCAN_DB.slipsOn(days, lgs);
      for (const b of lost) {
        const d = nvEtDay(b.starts), mine = nvNamesOf(b);
        // (an NFL slip: by its game lines' teams too, which the legs' match leaves out: KC moneyline is not LAR's)
        const nfl = b.lg === 'nfl' ? nvNflSig(b) : '';
        const same = slips.filter(s => s.day === d && s.lg === b.lg && nvLegOrder(b.legs, s.legs) && (!nfl || !nvNflSig(s) || nvNflSig(s) === nfl));
        // a slip naming players: every one of them is the bet's; a slip of game lines only: taken only where it is the one such slip with these legs
        let hits = same.filter(s => { const theirs = nvNamesOf(s); return theirs.size > 0 && [...theirs].every(n => mine.has(n)); });
        if (!hits.length) { const games = same.filter(s => nvNamesOf(s).size === 0); hits = new Set(games.map(s => s.sig)).size === 1 ? games : []; }
        if (hits.length) { slipOf.set(b.id, hits.map(s => s.id)); for (const s of hits) slipLegs.set(s.id, s.legs); }
      }
      const ids = [...new Set([...slipOf.values()].flat())];
      for (const o of ids.length ? await SCAN_DB.readingsOf(ids, from, to) : []) (bySlip.get(o.slip) || bySlip.set(o.slip, []).get(o.slip)).push(o);
    }
    let n = 0, got = 0;
    for (const b of want) {
      const obs = [...sigsOf(b).flatMap(k => bySig.get(k) || []), ...(slipOf.get(b.id) || []).flatMap(id => bySlip.get(id) || [])]
        .filter(o => o.p > 0 && o.p < 1 && (Math.abs(o.at - b.starts) < 12 * 3600000 || (o.at <= b.at + 5 * 60000 && o.at >= b.at - 6 * 3600000)));   // (an NFL bet is made days before)
      const mine = list => (list.some(o => o.book === b.book) ? list.filter(o => o.book === b.book) : list);
      // a reading's legs' fair values in the bet's legs' order (the slip's legs, where the reading came by the slip)
      const legsP = o => { if (!Array.isArray(o.legs_p)) return null; const sl = slipLegs.get(o.slip); const ord = sl ? nvLegOrder(b.legs, sl) : b.legs.map((_, i) => i); return ord ? ord.map(j => (o.legs_p[j] > 0 ? o.legs_p[j] : null)) : null; };
      const done = isDone(b);
      const pre = done && mine(obs.filter(o => o.at <= b.starts)).sort((p, q) => q.at - p.at)[0];
      if (pre) {
        b.closeScan = { p: pre.p, x: pre.x || null, at: pre.at, board: pre.board, legs: legsP(pre) || undefined };
        if (!b.close || b.close.src === 'scan') b.close = { p: pre.p, at: pre.at, x: pre.x || null, src: 'scan', legs: legsP(pre) || undefined };
      }
      // when bet: the reading nearest before it (a Pikkit bet's time is when Pikkit saw it, seconds to minutes after: close enough)
      const at0 = mine(obs.filter(o => o.at <= b.at + 5 * 60000 && o.at >= b.at - 6 * 3600000)).sort((p, q) => q.at - p.at)[0];
      if (at0) {
        if (!(b.p0 > 0) || b.p0src === 'scan') { b.p0 = at0.p; b.p0at = at0.at; b.p0src = 'scan'; }
        const lp = legsP(at0);
        if (lp && Array.isArray(b.legs)) b.legs.forEach((L, i) => { if (!(L.p > 0) && lp[i]) { L.p = lp[i]; L.psrc = 'scan'; } });
        if (!b.r && Number.isFinite(at0.r)) b.r = at0.r;
      }
      if (!done) { b.p0try = now; b.p0tries = (b.p0tries || 0) + 1; if (at0) got++; n++; continue; }
      if (obs.length) got++;
      b.fill = 2; b.filled = obs.length ? now : 'none';
      n++;
    }
    if (n) { nvLedgerSave(); console.log('[ledger] ' + n + ' bet(s) looked up in the scans\' readings: ' + got + ' found (' + slipOf.size + ' by their legs)'); }
  } catch (e) { console.log('[ledger] the scans\' readings not read: ' + e.message); }
  nvLb().filling = false;
}
if (NV_LEDGER_FILE) {
  // every book: the owner's and each member's (nvLbEach)
  setInterval(() => nvLbEach(() => {
    // (a bet of an export file that had no slip on a board when the file was read: looked for again while it is open)
    let n = 0;
    for (const b of Object.values(nvLb().ledger)) if (nvExportAttach(b)) n++;
    if (n) nvLedgerSave();
    nvLedgerClose().catch(() => {});
    nvLedgerFill().catch(() => {});   // (an open bet's fair value when bet, from the scans' readings)
  }), 4 * 60 * 1000).unref();
  const nvLedgerResults = () => nvLbEach(() => { nvLedgerSettle(false); nvPolySync(false); nvLedgerGrade().catch(() => {}); nvLedgerFill().catch(() => {}); nvLedgerTrim(); });
  setInterval(nvLedgerResults, 30 * 60 * 1000).unref();
  // Each night, every Kalshi "I bet" note against the account (nvKalshiUnbet): once a day, in the hour after NV_KRECON_HOUR.
  let nvReconDay = '';
  setInterval(() => { const d = new Date(); if (d.getUTCHours() !== NV_KRECON_HOUR || nvReconDay === d.toISOString().slice(0, 10)) return; nvReconDay = d.toISOString().slice(0, 10); nvLbEach(() => { nvLedgerSettle(true, true); }); }, 10 * 60 * 1000).unref();
  // ... and a minute after start: on a day of many deploys the half hour never came round, and no bet got its result (12-1).
  setTimeout(nvLedgerResults, 60 * 1000).unref();
}
// The row kept with a bet is there to price its close. A day after the game (or once it has a result) it has no
// more use, and the ledger is written whole on every change: it is dropped, the legs and numbers stay.
function nvLedgerTrim() {
  const now = Date.now();
  let n = 0;
  for (const b of Object.values(nvLb().ledger)) if (b.row && (b.res || (b.starts ? b.starts : b.at) < now - 86400000)) { delete b.row; n++; }
  if (n) nvLedgerSave();
}
// The caller's own bets: the owner's, or a Kalshi group member's own (their book, which nvLbRoute put the request in).
const nvLedgerAuth = (req, res) => {
  const a = nvBetsAuth(req, res) && nvKalshiAuth(req, res);
  if (!a) return false;
  if (nvLb() !== nvLbFor(a)) { res.status(500).json({ error: 'the request is not in your own bets: try again' }); return false; }
  return a;
};
// ---- The database (scanDb.js) ----
// Max, 12-2: "saving every scan into database and matching those up against bets and winners will help ... I want
// everyone to survive a rebuild. Make a database with all my bets." Every row a pass or a refresh prices, on any
// board, leaves a reading there (nvDbNote: its fair chance, its price, the other books' prices), under its slip:
// one player's own NBA props by the legs (nvBetSig, the same on every book, and what a bet is known by), any
// other slip by its board's own key. A slip is one a game day. NBA slips of one player's box-score stats get
// their result off ESPN's box scores once the game is over (nvDbGrade), bet or not: that is every slip the
// scanner ever showed, with the EV it showed and whether it won.
function nvDbNote(league, row) {
  if (!SCAN_DB.on || !row || !Array.isArray(row.legs) || !row.legs.length) return;
  const p = nvRowP(row);
  if (!(p > 0 && p < 1)) return;
  const lg = NV_PY_LEAGUE(league), book = nvBookOf(league), starts = Number(row.starts) || 0, at = Math.round((row.at || Date.now() / 1000) * 1000);
  const legs = row.legs.map(L => ({ stat: L.stat, line: Number.isFinite(Number(L.line)) && L.line !== null && L.line !== '' ? Number(L.line) : null, side: nvLegSide(L), p: L.p, text: nvLegText(L), id: typeof L.id === 'string' ? L.id : undefined, src: typeof L.src === 'string' ? L.src : undefined, w: Number.isFinite(L.width) ? Math.round(L.width * 10000) / 10000 : undefined }));
  const own = lg === 'nba' && row.player && !String(row.player).includes(' + ') && !['mates', 'mate', 'game'].includes(row.kind);
  const sig = (own && nvBetSig({ player: row.player, legs })) || (row.key ? book + ':' + league + ':' + row.key : '');
  if (!sig) return;
  let kept = null;
  try { const t = JSON.stringify(row); if (t.length < 20000) kept = JSON.parse(t); } catch (_) { /* kept without it */ }
  SCAN_DB.scan({ sig, day: nvEtDay(starts || at), lg, player: String(row.player || ''), team: String(row.team || ''), label: String(row.label || ''), kind: String(row.kind || ''), legs, starts, row: kept,
    at, board: league, book, p: Math.round(p * 10000) / 10000, x: row.slip_x > 1 ? row.slip_x : null, r: Number(row.r), novig_x: row.novig_x > 1 ? row.novig_x : null, kalshi_x: row.kalshi_x > 1 ? row.kalshi_x : null,
    legs_p: legs.map(L => (L.p > 0 && L.p < 1 ? Math.round(L.p * 10000) / 10000 : null)) });
}
// Every scanned slip's legs' numbers (and the slip's result off them), bet or not: what the legs' fair values and the
// correlations are checked against. A slip ESPN can't give (soccer, tennis, a leg of another kind) is marked 'n/a'.
let NV_DB_GRADING = false;
async function nvDbGrade() {
  if (!SCAN_DB.on || NV_DB_GRADING) return;
  NV_DB_GRADING = true;
  let n = 0;
  try {
    for (const lg of Object.keys(BOX.SPORT)) {
      const done = [];
      for (const s of await SCAN_DB.ungraded(lg)) {
        if (!BOX.gradable(s.legs)) { done.push({ id: s.id, res: 'n/a', note: 'not a leg ESPN gives', got: null }); continue; }
        let g;
        try { g = await BOX.got(lg, s); } catch (e) { console.log('[db] ' + lg + ' box scores not read: ' + e.message); break; }
        if (g.wait) continue;
        if (!g.got) { done.push({ id: s.id, res: 'n/a', note: g.why || 'not found in a final game', got: null }); continue; }
        const res = g.dnp ? 'void' : BOX.resOf(g.got) || 'push';
        done.push({ id: s.id, res, note: res === 'push' ? 'a leg pushed or was not found' : null, got: g.got });
      }
      for (let i = 0; i < done.length; i += 2000) await SCAN_DB.grade(done.slice(i, i + 2000));
      n += done.length;
    }
    if (n) console.log('[db] ' + n + ' scanned slip(s) given their legs\' numbers off the box scores');
  } catch (e) { console.log('[db] box scores stopped: ' + e.message); }
  NV_DB_GRADING = false;
}
if (SCAN_DB.on) {
  // The ledger is the file's where there is one. Where it is gone (a rebuild with no volume), it is read back from the database.
  SCAN_DB.init().then(async ok => {
    if (!ok) return;
    if (!Object.keys(nvLb().ledger).length) {
      const list = await SCAN_DB.loadBets('owner');
      for (const b of list) if (b && b.id && !nvLb().ledger[b.id]) nvLb().ledger[b.id] = b;
      nvExportBoards();
      if (list.length) { console.log('[db] the ledger file was empty: ' + list.length + ' bets read back from the database'); nvLedgerSave(); }
    }
    SCAN_DB.syncBets(nvLb().ledger, nvBetSig, 'owner');
  });
  setInterval(() => { nvDbGrade(); }, 30 * 60 * 1000).unref();
  // the pushes graded before the box scores read a stack's QB leg (12-7), graded again first
  setTimeout(() => { SCAN_DB.reopenPushes().then(n => { if (n) console.log(`[db] ${n} slip(s) put down as a push graded again`); }).catch(() => {}).then(() => nvDbGrade()); }, 90 * 1000).unref();
}
// GET /api/nba/db — what the database holds: bets, slips (and how many have a result), readings. Both passcodes.
app.get('/api/nba/db', async (req, res) => {
  if (!(nvBetsAuth(req, res) && nvOwnerAuth(req, res))) return;   // (the owner's: the database holds the owner's bets alone)
  try { res.json(await SCAN_DB.stats()); } catch (e) { res.status(502).json({ error: 'the database did not answer: ' + e.message }); }
});
function nvLedgerHistory(force) {
  if (nvLb().hist.busy) return nvLb().hist.busy;
  if (!force && Date.now() - nvLb().hist.at < 3600 * 1000) return Promise.resolve(nvLb().hist.last);
  nvLb().hist.busy = (async () => Object.assign(await nvLedgerBackfill(), { poly: await nvPolySync(true) }))()
    .catch(e => ({ error: e.message }))
    .then(h => { nvLb().hist = { at: Date.now(), busy: null, last: h }; nvLb().review.at = 0; return h; });
  return nvLb().hist.busy;
}
app.get('/api/nba/bet-ledger', async (req, res) => {
  if (!nvLedgerAuth(req, res)) return;
  if (req.query.settle === '1') { await nvLedgerSettle(true, true); nvLb().psync.at = 0; await nvPolySync(false); await nvLedgerGrade().catch(() => {}); }
  else { nvLedgerSettle(false); nvPolySync(false); nvLedgerGrade().catch(() => {}); }   // opening the page starts a read of the results (shown at the next load)
  // Kalshi's history, and every combo of the Polymarket account's (Max, 12-2: "pull my bets as well"): read on
  // its own, at most hourly, when the page is opened (Max, 12-3: "Why do I need a bring in poly history button")
  nvLedgerHistory(false);
  const history = nvLb().hist.last ? Object.assign({ at: nvLb().hist.at, busy: !!nvLb().hist.busy }, nvLb().hist.last) : nvLb().hist.busy ? { busy: true } : undefined;
  // the page has no use for the rows kept to price a slip again
  res.json({ now: Date.now(), kept: NV_STATE_KEPT, history, bets: Object.values(nvLb().ledger).filter(b => !(b.flag && !(b.stake > 0))).map(b => Object.assign({}, b, { row: undefined, priced: !!b.row })) });   // (a flagged "I bet" with no dollars yet is no bet to count)
});
// POST { notes: [...] } the device's "I bet" notes (new ones are kept; one already kept follows its stake and price),
//      { del: id } a note removed on the page, while it has no result,
//      { grade: { id, res } } a result set by hand: 'won', 'lost', 'void', or '' to clear it.
app.post('/api/nba/bet-ledger', (req, res) => {
  if (!nvLedgerAuth(req, res)) return;
  const body = req.body || {};
  let n = 0;
  if (Array.isArray(body.notes)) for (const b of body.notes.slice(0, 500)) if (nvLedgerNote(b)) n++;
  if (body.del) { const id = 'n:' + String(body.del), b = nvLb().ledger[id]; if (b && b.via === 'note' && !b.res) { delete nvLb().ledger[id]; n++; } }
  if (body.grade && typeof body.grade === 'object') {
    const b = nvLb().ledger[String(body.grade.id)], r = String(body.grade.res || '');   // (nvLb().ledger has no prototype: only a kept bet's id finds one)
    if (!b) return res.status(404).json({ error: 'no such bet' });
    if (!['won', 'lost', 'void', ''].includes(r)) return res.status(400).json({ error: 'won, lost, void or nothing' });
    if (r && !b.x && r === 'won') return res.status(400).json({ error: 'this bet was saved without its price' });
    if (r) { b.res = r; b.pnl = r === 'won' ? Math.round((b.stake * b.x - b.stake) * 100) / 100 : r === 'lost' ? -b.stake : 0; b.settled = b.settled || Date.now(); b.graded = 'hand'; }
    else { delete b.res; delete b.pnl; delete b.settled; delete b.graded; }
    n++;
  }
  if (n) nvLedgerSave();
  res.json({ ok: true, changed: n, bets: Object.keys(nvLb().ledger).length });
});
// ---- Pikkit (Max, 12-3: "See if you can sync from Pikkit") ----
// Pikkit's own web app (app.pikkit.com, a Pro feature) reads every synced book's bets from a private API:
// https://prod-website.pikkit.app, each request carrying the login's session ID as its Authorization header
// (no "Bearer"). Logging in (phone number, a texted code, a Cloudflare check) is for a person in a browser,
// so the server never logs in: the session ID the browser was given (cookie "session_id", kept 400 days)
// is handed over once (the "Connect Pikkit" bookmark on app.pikkit.com sends it to the Open bets page, which
// posts it here with both passcodes) and kept in a file beside the ledger, never in the ledger or the database.
// Routes read (from app.pikkit.com's own code, 12-3): GET /login/validate; GET /user/bets/filters (the filter
// whose display_value says "bet status" has an option "open"); GET /user/bets { offset, limit: 20,
// [filter _id]: option _id }; GET /bet/{id} { tz, region_code }.
// GET /api/nba/pikkit-probe shows one page of the open bets as Pikkit sends them; POST /api/nba/pikkit-sync
// keeps them (below).
const NV_PIKKIT_API = (process.env.PIKKIT_API || 'https://prod-website.pikkit.app').replace(/\/+$/, '');   // (PIKKIT_API: a stand-in, for scripts/bet_books_e2e.js)
function nvPikkitSave() {
  if (!nvLb().pkFile) return;
  try { if (nvLb().pikkit) fs.writeFileSync(nvLb().pkFile, JSON.stringify(nvLb().pikkit), { mode: 0o600 }); else fs.rmSync(nvLb().pkFile, { force: true }); }
  catch (e) { console.log('[pikkit] session not saved: ' + e.message); }
}
// One GET of Pikkit's API: { status, data } (data: the JSON, else the text's first 500 characters).
// ---- Pikkit's limits (Max, 12-3, Compare at 6:40 PM: "Pikkit keeps disconnecting") ----
// The logs: the read-ahead (60 to 86 players every 10 minutes, ~10 asks each, 2 to 3 asks a second) ran an hour,
// Pikkit answered 429 (too many) and then 403 to everything; reconnected at 00:31, the read-ahead started again at
// once and the new session was refused 40 seconds later. And once refused, every player was still asked, keeping it up.
// The first fix (asks 0.5 s apart, the read-ahead 1.5 s, a 60 s pause on a 429) was not enough (Max, 12-3, 6:59 PM,
// still refused): after the reconnect at 00:54 it ran 3 minutes, a 429 came 5 s into a read-ahead, and the first ask
// after the 60 s pause was refused 403 {"message":"Forbidden"}, a firewall's rate rule answering, not a dead
// session; a redeploy in between had also wiped the pause. So:
// - A budget: at most NV_PK_CAP asks in any 5 minutes, every kind counted (PIKKIT_MAX_5MIN, 60 to start). The
//   read-ahead uses half of it at most, so the page's own asks (a Fetch, a sync, a price waiting on a player) always
//   have room. Each 429 or 403 halves the budget (to 10); each 5 minutes without one gives back a tenth.
// - Spacing too: the page's asks one each NV_PK_FG_GAP, the read-ahead's one each NV_PK_BG_GAP, and only while no
//   page ask waits.
// - A 429 pauses every ask 5 minutes (Pikkit's Retry-After if longer), doubling to 30.
// - A 401 or 403 pauses every ask of that session (nothing is sent: the asks answer at once with why) and the session
//   is checked once (/login/validate, which the rule leaves alone) after 5 minutes, doubling to an hour while it stays
//   refused; when Pikkit takes it again the read-ahead starts again, so "connect again" is needed only for a session
//   that really ended. Connecting a new session lifts the pause of the old one (not the budget).
// - All of it is kept with the session (pikkit_session.json), so a redeploy starts where it stopped.
// - The bets' sync goes first (Max, 12-5: "[ProphetX bets] Aren't graded", "Novig missing a lot of bets from Pikkit
//   too"). From the evening of 12-4 nearly every sync was refused "Pikkit's budget is used (60 asks in 5 min)": the
//   scans' urgent line reads (a price waiting on a player) could use all 60, and a sync's ask gave up after 15 s, so
//   no settled Novig or ProphetX bet came in. Now the line reads use at most the budget less NV_PK_SYNC_ROOM (a
//   quarter of it, at least 5), the read-ahead half as before; a sync's asks ('sync') may use all of it, go ahead of
//   any line read waiting, and wait up to NV_PK_SYNC_WAIT_MS for room before giving up.
const NV_PK_ALS = new (require('async_hooks').AsyncLocalStorage)();   // 'bg' inside the read-ahead
const NV_PK_FG_GAP = Math.max(100, Number(process.env.PIKKIT_GAP_MS) || 1000);
const NV_PK_BG_GAP = Math.max(NV_PK_FG_GAP, Number(process.env.PIKKIT_BG_GAP_MS) || 3000);
const NV_PK_WIN = 5 * 60000, NV_PK_MAX = Math.max(10, Number(process.env.PIKKIT_MAX_5MIN) || 60);
let NV_PK_CAP = NV_PK_MAX, NV_PK_CAP_AT = 0;   // the budget now; when it last changed
let NV_PK_SENT = [];   // when each ask of the last 5 minutes went: [t, bg]
let NV_PK_NEXT = 0, NV_PK_BG_LAST = 0, NV_PK_FG_WAIT = 0, NV_PK_SYNC_WAIT = 0;
const nvPkRoom = () => Math.min(Math.floor(NV_PK_CAP / 2), Math.max(5, Math.round(NV_PK_CAP / 4)));   // kept for the sync
const NV_PK_SYNC_WAIT_MS = 60000;
let NV_PK_HOLD = 0, NV_PK_429 = 0, NV_PK_429_AT = 0;   // every ask paused until; 429s in a row (counted again after an hour without one)
const NV_PK_DOWN_MIN = Number(process.env.PIKKIT_RECHECK_MIN) > 0 ? Number(process.env.PIKKIT_RECHECK_MIN) : 5;   // the first wait before the session is checked again
const nvPkDownWait = () => Math.min(60, NV_PK_DOWN_MIN * Math.pow(2, nvLb().downN)) * 60000;
const nvPkMin = ms => Math.max(1, Math.round(ms / 60000)) + ' min';
const nvPkSent = () => { const cut = Date.now() - NV_PK_WIN; while (NV_PK_SENT.length && NV_PK_SENT[0][0] <= cut) NV_PK_SENT.shift(); return NV_PK_SENT; };
const nvPkUse = () => { const s = nvPkSent(), b = s.filter(x => x[1]).length; return s.length + ' asks in the last 5 min (' + b + ' read-ahead), budget ' + NV_PK_CAP; };
// The server's pause, budget and asks of the last 5 minutes, kept in pikkit_limits.json (one for every session: Pikkit
// limits the server's address), and a session's refusal with its session (its book's file), so a redeploy starts where it stopped.
const NV_PK_LIMITS_FILE = NV_LB_DIR ? path.join(NV_LB_DIR, 'pikkit_limits.json') : null;
let NV_PK_KEEP_T = null;
const nvPkWho = () => (nvLb().owner ? '' : ' (' + ((nvLbAcct(nvLb()) || {}).name || 'a member') + '\'s session)');
function nvPkKeep(now) {
  const write = () => {
    NV_PK_KEEP_T = null;
    if (!NV_PK_LIMITS_FILE) return;
    const L = { hold: NV_PK_HOLD, cap: NV_PK_CAP, capAt: NV_PK_CAP_AT, n429: NV_PK_429, at429: NV_PK_429_AT, sent: nvPkSent().slice() };
    try { fs.writeFileSync(NV_PK_LIMITS_FILE, JSON.stringify(L)); } catch (e) { console.log('[pikkit] limits not saved: ' + e.message); }
  };
  if (now) {
    clearTimeout(NV_PK_KEEP_T); write();
    const lb = nvLb();   // and this book's session: its refusal
    if (lb.pikkit) {
      lb.pikkit.limits = { downN: lb.downN, downAt: lb.downAt, down: lb.down && lb.down.sid === lb.pikkit.sid ? { at: lb.down.at, status: lb.down.status, route: lb.down.route, retry: lb.down.retry } : null };
      nvPikkitSave();
    }
  } else if (!NV_PK_KEEP_T) { NV_PK_KEEP_T = setTimeout(write, 10000); NV_PK_KEEP_T.unref(); }
}
function nvPkDownWhy() {
  const d = nvLb().down, now = Date.now();
  return 'Pikkit refused the session (' + d.status + ') ' + (now - d.at < 60000 ? 'just now' : nvPkMin(now - d.at) + ' ago') + ': paused, trying it again in ' + nvPkMin(d.retry - now) + ' (connect again if it stays refused)';
}
function nvPkDownState() { return nvLb().down && nvLb().pikkit && nvLb().down.sid === nvLb().pikkit.sid ? { at: nvLb().down.at, status: nvLb().down.status, retry: nvLb().down.retry, why: nvPkDownWhy() } : null; }
function nvPkSlash(now) { NV_PK_CAP = Math.max(10, Math.floor(NV_PK_CAP / 2)); NV_PK_CAP_AT = now; }
function nvPkMarkDown(sid, status, route, data) {
  if (nvLb().down && nvLb().down.sid === sid) return;
  const now = Date.now();
  if (now - nvLb().downAt > 6 * 3600 * 1000) nvLb().downN = 0;   // a refusal hours after the last starts the wait over
  nvLb().downAt = now;
  const wait = nvPkDownWait();
  const body = (typeof data === 'string' ? data : JSON.stringify(data == null ? '' : data)).replace(/\s+/g, ' ').slice(0, 200);
  nvLb().down = { sid, at: now, status, route, body, retry: now + wait };
  const use = nvPkUse();
  nvPkSlash(now);
  NV_PKL_Q.length = 0; NV_PKL_URG.clear();
  console.log('[pikkit] refused (' + status + ')' + nvPkWho() + ' on ' + route + ': ' + body + ' · ' + use + ' · every ask paused, the session checked again in ' + nvPkMin(wait) + ', the budget now ' + NV_PK_CAP);
  clearTimeout(nvLb().downT);
  nvLb().downT = setTimeout(nvPkDownCheck, wait); nvLb().downT.unref();
  nvPkKeep(true);
}
async function nvPkDownCheck() {
  const d = nvLb().down;
  if (!d) return;
  if (!nvLb().pikkit || nvLb().pikkit.sid !== d.sid) { nvLb().down = null; return; }
  let v;
  try { v = await nvPikkitGet('/login/validate', null, d.sid, { raw: true }); } catch (e) { v = { status: 0, data: e.message }; }
  if (nvLb().down !== d) return;
  nvLb().downN++;   // (a refusal soon after waits longer)
  if (v.status === 200) {
    nvLb().down = null; NV_PK_CAP_AT = Date.now();
    console.log('[pikkit] the session answers again' + nvPkWho() + ' (refused ' + nvPkMin(Date.now() - d.at) + '): asking again, budget ' + NV_PK_CAP + ' in 5 min');
    nvPkKeep(true);
    setTimeout(() => nvLbRun(nvLbGet('owner'), () => { try { nvPkLinesWarm(); } catch (_) { /* boards not read yet */ } }), 5000).unref();
    return;
  }
  const wait = nvPkDownWait();
  d.retry = Date.now() + wait;
  console.log('[pikkit] still refused (' + v.status + ')' + nvPkWho() + ': checked again in ' + nvPkMin(wait));
  nvLb().downT = setTimeout(nvPkDownCheck, wait); nvLb().downT.unref();
  nvPkKeep(true);
}
// The pause and budget a redeploy left: pikkit_limits.json, else (before it) what the owner's session kept.
(function nvPkRestore() {
  let L = null;
  try { if (NV_PK_LIMITS_FILE) L = JSON.parse(fs.readFileSync(NV_PK_LIMITS_FILE, 'utf8')); } catch (_) { /* none kept */ }
  if (!L || typeof L !== 'object') L = (nvLbGet('owner').pikkit || {}).limits || null;
  const now = Date.now();
  if (!L) return;
  NV_PK_HOLD = Number(L.hold) || 0; NV_PK_429 = Number(L.n429) || 0; NV_PK_429_AT = Number(L.at429) || 0;
  NV_PK_CAP = Math.min(NV_PK_MAX, Math.max(10, Number(L.cap) || NV_PK_MAX)); NV_PK_CAP_AT = Number(L.capAt) || 0;
  NV_PK_SENT = Array.isArray(L.sent) ? L.sent.filter(x => Array.isArray(x) && x[0] > now - NV_PK_WIN) : [];
  console.log('[pikkit] limits kept from before the restart: ' + nvPkUse() + (NV_PK_HOLD > now ? ', paused ' + Math.ceil((NV_PK_HOLD - now) / 1000) + ' s more' : ''));
})();
// A book's session refusal a redeploy left, checked again when its time comes (run in the book, from nvLbLoad)
function nvPkDownRestore() {
  const lb = nvLb(), L = lb.pikkit && lb.pikkit.limits, now = Date.now();
  if (!L) return;
  lb.downN = Number(L.downN) || 0; lb.downAt = Number(L.downAt) || 0;
  if (L.down && L.down.retry) {
    lb.down = { sid: lb.pikkit.sid, at: L.down.at, status: L.down.status, route: L.down.route, body: '', retry: L.down.retry };
    clearTimeout(lb.downT);
    lb.downT = setTimeout(nvPkDownCheck, Math.max(5000, L.down.retry - now)); lb.downT.unref();
    console.log('[pikkit] session refused before the restart' + nvPkWho() + ': checked again in ' + nvPkMin(lb.down.retry - now));
  }
}
// Wait a turn to ask Pikkit. Throws (code 401) while the session is refused, and (code 429) for a page's ask that
// would wait more than 15 s (a pause, or the budget used).
async function nvPkPace(sid) {
  const sync = NV_PK_ALS.getStore() === 'sync';   // the bets' sync (nvPikkitSync): first, and the whole budget
  const bg = NV_PK_ALS.getStore() === 'bg' && !NV_PKL_URG.size;   // (a price waiting on a queued player: the one being read is finished at the page's pace)
  if (sync) NV_PK_SYNC_WAIT++; else if (!bg) NV_PK_FG_WAIT++;
  try {
    for (;;) {
      if (nvLb().down && nvLb().down.sid === sid) { const e = new Error(nvPkDownWhy()); e.code = 401; throw e; }
      const now = Date.now(), sent = nvPkSent();
      if (NV_PK_CAP < NV_PK_MAX && now - NV_PK_CAP_AT > NV_PK_WIN) { NV_PK_CAP = Math.min(NV_PK_MAX, Math.ceil(NV_PK_CAP * 1.1)); NV_PK_CAP_AT = now; nvPkKeep(); }
      const most = sync ? NV_PK_CAP : bg ? Math.floor(NV_PK_CAP / 2) : NV_PK_CAP - nvPkRoom();
      const free = sent.length < most ? 0 : sent[sent.length - most][0] + NV_PK_WIN + 50;   // when the budget has room again
      const at = Math.max(NV_PK_NEXT, NV_PK_HOLD, free, bg ? NV_PK_BG_LAST + NV_PK_BG_GAP : 0);
      if (!bg && at - now > (sync ? NV_PK_SYNC_WAIT_MS : 15000)) { const e = new Error(NV_PK_HOLD > now + 15000 ? 'Pikkit is limiting asks (429): paused ' + nvPkMin(NV_PK_HOLD - now) + ' more' : 'Pikkit\'s budget is used (' + sent.length + ' asks in 5 min): try again in ' + Math.ceil((at - now) / 1000) + ' s'); e.code = 429; throw e; }
      if (now >= at && (sync || (!NV_PK_SYNC_WAIT && (!bg || !NV_PK_FG_WAIT)))) break;
      await new Promise(ok => setTimeout(ok, Math.min(5000, Math.max(50, at - now))));
    }
    const t = Date.now();
    NV_PK_NEXT = t + NV_PK_FG_GAP;
    if (bg) NV_PK_BG_LAST = t;
    NV_PK_SENT.push([t, bg ? 1 : 0]);
    nvPkKeep();
  } finally { if (sync) NV_PK_SYNC_WAIT--; else if (!bg) NV_PK_FG_WAIT--; }
}
// What an answer says of the limits: a 429 pauses and halves the budget, a 401 or 403 marks the session refused.
function nvPkHeard(sid, route, r, data) {
  const now = Date.now();
  if (r.status === 429) {
    if (now - NV_PK_429_AT > 3600 * 1000) NV_PK_429 = 0;
    NV_PK_429_AT = now; NV_PK_429++;
    const ra = Number(r.headers && r.headers.get && r.headers.get('retry-after'));
    const wait = Math.max(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 0, Math.min(30, 5 * Math.pow(2, NV_PK_429 - 1)) * 60000);
    if (now + wait > NV_PK_HOLD) NV_PK_HOLD = now + wait;
    const use = nvPkUse();
    nvPkSlash(now);
    console.log('[pikkit] 429 on ' + route + ' · ' + use + ' · every ask paused ' + nvPkMin(wait) + ', the budget now ' + NV_PK_CAP);
    nvPkKeep(true);
  } else if (r.status === 401 || r.status === 403) nvPkMarkDown(sid, r.status, route, data);
}
// A refused answer is thrown (code 401) with why, so every caller says the same thing.
function nvPkThrowDown(sid, status) { if ((status === 401 || status === 403) && nvLb().down && nvLb().down.sid === sid) { const e = new Error(nvPkDownWhy()); e.code = 401; throw e; } }
async function nvPikkitGet(route, params, sid, opt) {   // opt.raw: not paced or counted (the session's own checks)
  const raw = opt && opt.raw;
  if (!raw) await nvPkPace(sid);
  const q = params ? '?' + new URLSearchParams(params).toString() : '';
  const r = await fetch(NV_PIKKIT_API + route + q, { headers: { Authorization: sid, Accept: 'application/json', Origin: 'https://app.pikkit.com', Referer: 'https://app.pikkit.com/' }, signal: AbortSignal.timeout(20000) });
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch (_) { data = text.slice(0, 500); }
  if (!raw) nvPkHeard(sid, route.replace(/\/[0-9a-f]{24}\b/g, '/{id}'), r, data);
  if (!raw) nvPkThrowDown(sid, r.status);
  return { status: r.status, data };
}
// The open-bets filter of /user/bets/filters: { [filter _id]: option _id }, or null.
function nvPikkitOpenFilter(filters) {
  const list = Array.isArray(filters) ? filters : filters && (Array.isArray(filters.filters) ? filters.filters : Array.isArray(filters.data) ? filters.data : null);
  if (!list) return null;
  const f = list.find(x => x && x._id && /bet\s*status/i.test(String(x.display_value || '')));
  const o = f && Array.isArray(f.options) && f.options.find(x => x && x._id && String(x.display_value || '').trim().toLowerCase() === 'open');
  return o ? { [f._id]: o._id } : null;
}
// The sync (Max, 12-3, with a real answer to look at): the open bets (every page of the "open" filter) and the
// last week's bets of any status (unfiltered, newest first: the ones that settled since the last sync), read into
// bets (betExport.readPikkit) and kept by the export file's rules (nvLedgerImport: a bet once, by Pikkit's id; an
// "I bet" note takes Pikkit's dollars and price; no Kalshi bet added, the account being read for those). A bet
// names its book and league by Pikkit's ids: each new one is named once from a bet's detail (/bet/{id}: its
// "institution" detail, its events' league) and kept with the session. At most once a minute.
const NV_PIKKIT_PAGE = 20, NV_PIKKIT_WEEK = 7 * 24 * 3600 * 1000, NV_PIKKIT_NAMES = 10, NV_PIKKIT_BACK_PAGES = 8;
// The pages from offset `from` (newest first), at most `most` of them, back to `until`. rows.next: the offset to go
// on from (null at the last page); rows.cut: Pikkit's budget ran out part way (12-5), the pages read before it kept.
async function nvPikkitPages(sid, filter, until, most, from) {
  const rows = [];
  rows.cut = false; rows.next = null;
  for (let page = 0; page < most; page++) {
    const off = (from || 0) + page * NV_PIKKIT_PAGE;
    let r;
    try { r = await nvPikkitGet('/user/bets', Object.assign({ offset: off, limit: NV_PIKKIT_PAGE }, filter || {}), sid); }
    catch (e) { if (e.code === 429 && page > 0) { rows.cut = true; rows.next = off; return rows; } throw e; }
    if (r.status === 401 || r.status === 403) { const e = new Error('Pikkit refused the session (' + r.status + '): connect again'); e.code = 401; throw e; }
    if (r.status !== 200 || !Array.isArray(r.data)) throw new Error('Pikkit answered ' + r.status + ' for the bets');
    rows.push(...r.data);
    if (r.data.length < NV_PIKKIT_PAGE) { rows.next = null; break; }
    rows.next = off + NV_PIKKIT_PAGE;
    const last = r.data[r.data.length - 1], at = /^[0-9a-f]{24}$/.test(String(last && last._id)) ? parseInt(last._id.slice(0, 8), 16) * 1000 : 0;
    if (until && at && at < until) break;
  }
  return rows;
}
async function nvPikkitName(sid, rows) {
  const books = nvLb().pikkit.books || (nvLb().pikkit.books = {}), leagues = nvLb().pikkit.leagues || (nvLb().pikkit.leagues = {});
  // One bet asked for each book or league not yet named (Max, 12-3: "what are most of the CFB and other????":
  // asking six bets a sync left most of the history's leagues unnamed, so "Other"), at most NV_PIKKIT_NAMES a sync
  // (12-5: 60 a sync, every sync, for names a bet's detail never gives, used Pikkit's whole budget). A name asked
  // and not found is not asked again for 12 hours (pikkit.unnamed), and the budget running out ends the asking.
  let asked = 0;
  const tried = new Set(), now = Date.now(), un = nvLb().pikkit.unnamed || (nvLb().pikkit.unnamed = {});
  for (const k of Object.keys(un)) if (!(un[k] > now - 12 * 3600000)) delete un[k];
  for (const r of rows) {
    if (asked >= NV_PIKKIT_NAMES) break;
    const lgs = (r.picks || []).map(p => p && p.linking_context && p.linking_context.league).filter(Boolean);
    const want = [r.institution_id].filter(i => i && !books[i]).concat(lgs.filter(l => !leagues[l])).filter(k => !tried.has(k) && !un[k]);
    if (!want.length) continue;
    want.forEach(k => tried.add(k));
    asked++;
    let d = null;
    try { d = await nvPikkitGet('/bet/' + encodeURIComponent(r._id), { tz: 'America/New_York', region_code: '' }, sid); }
    catch (e) { if (e.code === 429 || e.code === 401) break; }
    for (const k of want) un[k] = now;   // (taken off below when named)
    const data = d && d.status === 200 && d.data && typeof d.data === 'object' ? d.data : null;
    if (!data) continue;
    const inst = (data.bet_details || []).find(x => x && x.value === 'institution');
    if (inst && inst.display_name && r.institution_id) { books[r.institution_id] = String(inst.display_name).slice(0, 40); delete un[r.institution_id]; }
    for (const ev of (data.bet_info && data.bet_info.events) || []) {
      const lg = ev && ev.event_info && (ev.event_info.league || ev.event_info.sport);
      for (const p of (ev && ev.picks) || []) { const id = p && p.linking_context && p.linking_context.league; if (id && lg) { leagues[id] = String(lg).slice(0, 30); delete un[id]; } }
    }
  }
}
// The same bet brought in twice (Max, 12-3, the Open bets page after the first sync: 78 open bets, a picture's
// among them): a bet of an earlier picture or export file has its own id, so Pikkit's copy of it is kept beside
// it. Pikkit's is the record: the other's board row and fair value are put on it, and the other is let go. The
// same bet: the same book, the same legs (nvBetSig), else the same words, the dollars to $1 or 2%, the same
// game (starts within three hours, else made within a day and a half), the price to 3% before or after Novig's
// parlay fee. One to one, the nearest dollars first: two like bets of a night are two bets.
function nvPikkitTwin(pk, old) {
  if (!pk || !old || pk.book !== old.book || old.src === 'pikkit' || old.via !== 'export') return null;
  const sp = nvBetSig(pk), so = nvBetSig(old);
  if (sp || so ? sp !== so : String(pk.label || '').toLowerCase() !== String(old.label || '').toLowerCase() || !pk.label) return null;
  const ds = Math.abs(pk.stake - old.stake);
  if (!(ds <= Math.max(1, 0.02 * pk.stake))) return null;
  if (pk.starts > 0 && old.starts > 0 ? Math.abs(pk.starts - old.starts) > 3 * 3600000 : Math.abs(pk.at - (old.seen || old.at)) > 36 * 3600000) return null;
  const q = pk.rawX || pk.x, ox = old.rawX || old.x;
  if (q > 1 && ox > 1 && Math.min(nvNear(ox, q), nvNear(old.x, pk.x), (pk.legs || []).length >= 2 ? nvNear(ox, nvNovigPaid(q)) : Infinity) > 0.03) return null;
  return ds;
}
function nvPikkitFold() {
  const all = Object.values(nvLb().ledger).filter(b => b && b.via === 'export');
  const pks = all.filter(b => b.src === 'pikkit'), olds = all.filter(b => b.src !== 'pikkit');
  if (!pks.length || !olds.length) return 0;
  const pairs = [];
  for (const pk of pks) for (const o of olds) { const d = nvPikkitTwin(pk, o); if (d !== null) pairs.push({ pk, o, d }); }
  pairs.sort((a, b) => a.d - b.d);
  const usedP = new Set(), usedO = new Set();
  let n = 0;
  for (const { pk, o } of pairs) {
    if (usedP.has(pk) || usedO.has(o)) continue;
    usedP.add(pk); usedO.add(o);
    for (const k of ['row', 'board', 'key', 'team', 'p0', 'fair', 'built', 'r', 'rough', 'legkey', 'noRow']) if ((pk[k] === undefined || pk[k] === null || pk[k] === '') && o[k] !== undefined && o[k] !== null && o[k] !== '') pk[k] = o[k];
    if (!pk.res && o.res && !(pk.starts > Date.now())) { pk.res = o.res; pk.pnl = o.pnl; pk.settled = o.settled; pk.graded = o.graded; }
    delete nvLb().ledger[o.id];
    n++;
  }
  if (n) { nvLb().review.at = 0; console.log('[pikkit] ' + n + ' bet' + (n === 1 ? '' : 's') + ' of an earlier picture or file folded into Pikkit\'s'); }
  return n;
}
// The imports retired (Max, 12-3: "We can delete out all import bets", then "API for Kalshi and poly. Pikkit for
// Novig"): every bet a picture or an export file brought in that is not Pikkit's (nvPikkitFold has put a twin's
// board row and fair value on Pikkit's copy first) is let go, from the ledger and the database. "I bet" notes,
// the Bet button's buys and the accounts' bets are not imports, and stay.
// The leagues the tool bets (Max, 12-3: "lets just keep NFL, soccer, nba and cbb"): Pikkit's bets and Kalshi's
// history in any other league are another tool's, and not kept. Notes and Bet button buys are the tool's own.
// And CFB again (Max, 12-4: "Add cfb everywhere"): the tool prices it on every book now, so its bets are the tool's.
const NV_KEEP_LG = new Set(['nba', 'nfl', 'cbb', 'cfb', 'soccer']);
// The books Pikkit's sync keeps: Novig's, and ProphetX's (Max, 12-3: "we'll prob need prophetx to pull from pikkit. same as
// novig"): neither has an account the server reads, as Kalshi and Polymarket have.
const NV_PK_SYNC = new Set(['novig', 'prophetx']);
// Kalshi's history keeps the NHL too (Max, 12-3: the Kalshi NHL board, linemates' combos): those are this tool's.
const NV_KEEP_KLG = new Set([...NV_KEEP_LG, 'nhl']);
// And every book's NHL but Novig's (Max, 12-4: "add NHL back to results tab. From all books but Novig. So poly, px, and
// Kalshi"): ProphetX's from Pikkit, Kalshi's and Polymarket's from the accounts. Novig's NHL stays another tool's.
const nvKeepLg = book => (book === 'novig' ? NV_KEEP_LG : NV_KEEP_KLG);
function nvPikkitDrop(nhl) {
  const ids = Object.values(nvLb().ledger).filter(b => b && b.via === 'history' && b.book === 'kalshi' && !NV_KEEP_KLG.has(b.lg)).map(b => b.id).concat(Object.values(nvLb().ledger).filter(b => b && b.via === 'export' && (b.src !== 'pikkit' || !NV_PK_SYNC.has(b.book) || !nvKeepLg(b.book).has(b.lg) || (nhl && nhl.has(b.xid)))).map(b => b.id));   // (and a bet of another book an earlier sync kept from Pikkit, and Novig's NHL: another tool's)
  for (const id of ids) delete nvLb().ledger[id];
  if (ids.length) { nvLb().review.at = 0; nvDbDrop(ids); console.log('[pikkit] ' + ids.length + ' bets let go: imports, other books, leagues other than NBA, NFL, CBB, CFB and soccer (NHL kept but for Novig), and bets that are not same-game parlays'); }
  return ids.length;
}
async function nvPikkitSync() {
  if (!nvLb().pikkit) { const e = new Error('Pikkit is not connected'); e.code = 409; throw e; }
  const sid = nvLb().pikkit.sid, now = Date.now();
  const f = await nvPikkitGet('/user/bets/filters', null, sid);
  if (f.status === 401 || f.status === 403) { const e = new Error('Pikkit refused the session (' + f.status + '): connect again'); e.code = 401; throw e; }
  const open = f.status === 200 ? nvPikkitOpenFilter(f.data) : null;
  // A read cut short by Pikkit's budget keeps what it read (12-5: a sync refused part way kept nothing, and the
  // next one started again from the first page): the open bets, then the last week, then the history.
  const pk = nvLb().pikkit, cutOk = e => { if (e.code === 429) { const a = []; a.cut = true; a.next = null; return a; } throw e; };
  const openRows = open ? await nvPikkitPages(sid, open, 0, 25) : [];
  const recent = openRows.cut ? [] : await nvPikkitPages(sid, null, now - NV_PIKKIT_WEEK, open ? 10 : 25).catch(cutOk);
  let cut = !!(openRows.cut || recent.cut);
  // Every bet Pikkit has, once (the Novig history the imports held, now Pikkit's; once more when the leagues were
  // named better, and when ProphetX's NHL came back, 12-4): NV_PIKKIT_BACK_PAGES pages a sync from where the last
  // stopped (pikkit.backOff), at the line reads' turn (12-5: read whole, to 500 pages, a new session's first sync
  // used the budget and was refused, and started again from the first page each time).
  if (pk.backfilled && (pk.lgv || 0) < 5) { pk.backfilled = 0; pk.backOff = 0; }
  const full = !pk.backfilled;
  let back = [];
  if (full && !cut) {
    back = await NV_PK_ALS.run('fg', () => nvPikkitPages(sid, null, 0, NV_PIKKIT_BACK_PAGES, pk.backOff || 0)).catch(cutOk);
    if (back.length || !back.cut) {
      if (back.next === null && !back.cut) { pk.backfilled = now; pk.lgv = 5; delete pk.backOff; }
      else pk.backOff = back.next;
    }
    cut = cut || back.cut;
  }
  const byId = new Map();
  for (const r of [...back, ...recent, ...openRows]) if (r && r._id) byId.set(String(r._id), r);
  const rows = [...byId.values()];
  await nvPikkitName(sid, rows).catch(() => {});   // (at the sync's turn: a bet of a book not named is not kept; at most NV_PIKKIT_NAMES asks)
  const read = BET_EXPORT.readPikkit(rows, { books: nvLb().pikkit.books, leagues: nvLb().pikkit.leagues });
  // (a bet of a book never named is left for the next sync: kept with no book, it could not be told from Kalshi's)
  // Novig's bets only (Max, 12-3: "API for Kalshi and poly. Pikkit for Novig"): Kalshi's and Polymarket's are read
  // from the accounts, and no other book is kept.
  // Novig's NHL bets are another tool's (Max, 12-3: "remove novig NHL. those aren't this tool"): not kept.
  // And same-game parlays only (Max, 12-3: "all of the tools bets should be SGPs. if they aren't, i dont want
  // them"): a single, or a parlay across games, is not kept.
  const novig = read.bets.filter(b => NV_PK_SYNC.has(b.book) && nvKeepLg(b.book).has(b.lg) && b.sgp);   // and ProphetX's (NV_PK_SYNC)
  const out = nvLedgerImport('', 0, { bets: novig, bad: read.bad });
  out.folded = nvPikkitFold();
  // A Novig note Pikkit's bet was not matched to when it came in (kept apart, as two bets, the note with no
  // result): matched now, the note taking Pikkit's dollars and result, and Pikkit's copy let go.
  const gone = [];
  for (const n of Object.values(nvLb().ledger).filter(b => b && b.via === 'note' && NV_PK_SYNC.has(b.book) && !b.xid).sort((a, b) => a.at - b.at)) { const id = nvLedgerNoteOfExport(n); if (id) gone.push(id); }
  if (gone.length) { nvDbDrop(gone); nvLb().review.at = 0; nvLedgerSave(); console.log('[pikkit] ' + gone.length + ' Novig notes matched to Pikkit\'s bets'); }
  out.matched = gone.length;
  out.dropped = nvPikkitDrop(new Set(read.bets.filter(b => NV_PK_SYNC.has(b.book) && (!nvKeepLg(b.book).has(b.lg) || !b.sgp)).map(b => b.xid)));
  out.notSgp = read.bets.filter(b => NV_PK_SYNC.has(b.book) && !b.sgp).length;
  out.unbet = nvPikkitUnbet(read.bets, rows, recent, cut, now);
  if (out.folded || out.dropped || out.unbet) nvLedgerSave();
  out.pikkit = true; out.openRead = openRows.filter(r => (nvLb().pikkit.books || {})[r.institution_id] && NV_PK_SYNC.has(BET_EXPORT.bookOf(nvLb().pikkit.books[r.institution_id]))).length;
  out.elsewhere = read.bets.filter(b => !NV_PK_SYNC.has(b.book)).length; out.full = full; out.cut = cut; out.history = pk.backfilled ? null : pk.backOff || 0;
  delete out.kalshi; delete out.kalshiIn;
  nvLb().pikkit.synced = now; nvLb().pikkit.cut = cut; nvLb().pikkit.last = { saved: out.saved, updated: out.updated, notes: out.notes, open: out.open };
  nvPikkitSave();
  return out;
}
// "I bet" notes Pikkit never had (Max, 12-5: "if I click I bet and after 24 hours it can't find a match, you can
// delete it. I prob didn't bet it"): a Novig or ProphetX note made over 24 hours ago, matched to no bet of Pikkit's
// and given no result by hand, is let go. Only after a sync that read past the note's time and was not cut short,
// with every book of what it read named (a bet of a book not named could be the note's). And against every bet the
// sync read, any league, single or parlay (not only the ones kept): a note of a bet another tool keeps is not let
// go. The note's id is kept with the session (pikkit.unbet, two weeks), so the device sending it again (it keeps
// its notes three days past the game) does not bring it back (nvLedgerNote).
const NV_UNBET_MS = 24 * 3600 * 1000, NV_UNBET_KEEP = 14 * 24 * 3600 * 1000;
function nvPikkitUnbet(bets, rows, recent, cut, now) {
  const pk = nvLb().pikkit, books = pk.books || {}, un = pk.unbet || (pk.unbet = {});
  for (const k of Object.keys(un)) if (!(un[k] > now - NV_UNBET_KEEP)) delete un[k];
  if (cut || rows.some(r => r && r.institution_id && !books[r.institution_id])) return 0;
  // how far back the week's read went: to the account's first bet, or to its oldest bet read (Pikkit's time for a
  // bet is when it saw it, at or after the note's)
  const idAt = r => (/^[0-9a-f]{24}$/.test(String(r && r._id)) ? parseInt(r._id.slice(0, 8), 16) * 1000 : Infinity);
  const from = recent.next === null ? 0 : Math.min(...recent.map(idAt));
  if (!Number.isFinite(from)) return 0;
  const ids = [];
  for (const n of Object.values(nvLb().ledger)) {
    if (!n || n.via !== 'note' || !NV_PK_SYNC.has(n.book) || n.xid || n.res || !(n.at >= from) || !(n.at < now - NV_UNBET_MS)) continue;
    if (bets.some(e => nvSameBet(n, e))) continue;
    console.log('[pikkit] "I bet" note not found on Pikkit after 24 h, let go' + nvPkWho() + ': ' + n.book + ' ' + n.player + ' · ' + (n.label || '') + ' · $' + n.stake + ' · ' + new Date(n.at).toISOString());
    un[n.id] = now; ids.push(n.id);
    delete nvLb().ledger[n.id];
  }
  if (ids.length) { nvDbDrop(ids); nvLb().review.at = 0; }
  return ids.length;
}
app.post('/api/nba/pikkit-sync', async (req, res) => {
  if (!nvLedgerAuth(req, res)) return;
  if (!nvLb().pikkit) return res.status(409).json({ error: 'Pikkit is not connected' });
  if (!NV_LEDGER_FILE) return res.status(503).json({ error: 'the server has nowhere to keep bets' });
  if (!nvLb().pkBusy && nvLb().pikkit.synced && Date.now() - nvLb().pikkit.synced < 60000) return res.json({ ok: true, pikkit: true, recent: true, synced: nvLb().pikkit.synced });
  try {
    // (an answer within 25 s, 12-5: a sync waiting minutes on the budget was cut off on the phone, "Load failed".
    // A longer one goes on, and the page asks again.)
    const run = nvPikkitSyncRun(), out = await Promise.race([run, new Promise(ok => setTimeout(() => ok(null), NV_PK_ROUTE_MS).unref())]);
    if (!out) { run.catch(e => console.log('[pikkit] not synced' + nvPkWho() + ': ' + e.message)); return res.json({ ok: true, pending: true, synced: nvLb().pikkit && nvLb().pikkit.synced }); }
    res.json(Object.assign({ ok: true, bets: Object.keys(nvLb().ledger).length, kept: NV_STATE_KEPT, synced: nvLb().pikkit && nvLb().pikkit.synced }, out));
  } catch (e) { console.log('[pikkit] not synced' + nvPkWho() + ': ' + e.message); res.status(e.code === 401 ? 401 : e.code === 409 ? 409 : 502).json({ error: e.message }); }
});
const NV_PK_ROUTE_MS = Math.max(1000, Number(process.env.PIKKIT_ROUTE_MS) || 25000);
// This book's sync, or the one already under way: its asks go first on Pikkit's budget (nvPkPace, 'sync').
function nvPikkitSyncRun() {
  const lb = nvLb();
  if (!lb.pkBusy) lb.pkBusy = NV_PK_ALS.run('sync', nvPikkitSync).finally(() => { lb.pkBusy = null; });
  return lb.pkBusy;
}
// The sync on its own (Max, 12-5: ProphetX bets of 12-4 with no result the next morning): it ran only when Open bets
// was opened, so a settled Novig or ProphetX bet waited for the page. Now every book with a Pikkit session is synced
// each PIKKIT_SYNC_MIN minutes (15), unless the page synced it in that time or its session is refused.
const NV_PK_SYNC_EVERY = Math.max(0.05, Number(process.env.PIKKIT_SYNC_MIN) || 15) * 60000;
function nvPikkitSyncAll() {
  if (!NV_LEDGER_FILE) return;
  nvLbEach(() => {
    const lb = nvLb();
    if (!lb.pikkit || lb.pkBusy || (lb.down && lb.down.sid === lb.pikkit.sid)) return;
    if (lb.pikkit.synced && Date.now() - lb.pikkit.synced < NV_PK_SYNC_EVERY - 60000 && !lb.pikkit.cut && lb.pikkit.backfilled) return;   // (one cut short, or still reading the history: again now)
    nvPikkitSyncRun().catch(e => console.log('[pikkit] not synced on its own' + nvPkWho() + ': ' + e.message));   // (a sync that ran says so: "[ledger] Pikkit read")
  });
}
setTimeout(() => { nvPikkitSyncAll(); setInterval(nvPikkitSyncAll, NV_PK_SYNC_EVERY).unref(); }, Math.min(2 * 60000, NV_PK_SYNC_EVERY)).unref();
const NV_PIKKIT_SID = /^[A-Za-z0-9._~+\/=:-]{16,512}$/;
app.post('/api/nba/pikkit-connect', async (req, res) => {
  if (!nvLedgerAuth(req, res)) return;
  if (!nvLb().pkFile) return res.status(503).json({ error: 'the server has nowhere to keep the session' });
  const sid = String((req.body || {}).session || '').trim();
  if (!NV_PIKKIT_SID.test(sid)) return res.status(400).json({ error: 'that is not a Pikkit session ID' });
  let v;
  try { v = await nvPikkitGet('/login/validate', null, sid, { raw: true }); } catch (e) { return res.status(502).json({ error: 'Pikkit could not be reached: ' + e.message }); }
  if (v.status !== 200) return res.status(400).json({ error: 'Pikkit refused the session (' + v.status + '): log in again on app.pikkit.com and tap Connect Pikkit again', status: v.status });
  nvLb().pikkit = { sid, at: Date.now(), books: (nvLb().pikkit && nvLb().pikkit.books) || {}, leagues: (nvLb().pikkit && nvLb().pikkit.leagues) || {} };
  if (nvLb().down && nvLb().down.sid !== sid) { nvLb().down = null; clearTimeout(nvLb().downT); }
  nvPikkitSave();
  console.log('[pikkit] connected' + nvPkWho() + (NV_PK_HOLD > Date.now() ? ' (asks still paused ' + Math.ceil((NV_PK_HOLD - Date.now()) / 1000) + ' s for the 429)' : ''));
  const d = v.data && typeof v.data === 'object' ? v.data : {};
  res.json({ ok: true, pro: d.isWebsiteEligible !== false, at: nvLb().pikkit.at });
});
app.delete('/api/nba/pikkit-connect', (req, res) => {
  if (!nvLedgerAuth(req, res)) return;
  nvLb().pikkit = null; nvPikkitSave();
  console.log('[pikkit] disconnected' + nvPkWho());
  res.json({ ok: true });
});
// Connected or not, and since when (the session ID itself is never sent back).
app.get('/api/nba/pikkit-connect', (req, res) => {
  if (!nvLedgerAuth(req, res)) return;
  res.json({ connected: !!nvLb().pikkit, at: nvLb().pikkit ? nvLb().pikkit.at : null, synced: nvLb().pikkit ? nvLb().pikkit.synced || null : null, refused: nvPkDownState() });
});
// One page of the open bets, as Pikkit sends them, and the first one's detail: to see their shape.
// How far back Pikkit's bets go (Max, 12-3: "Can you find the cutoff. How far does Pikkit api go"): every page
// of /user/bets, newest first, to the end (10,000 at most): how many, the oldest and newest, by book and by month.
app.get('/api/nba/pikkit-history', async (req, res) => {
  if (!nvLedgerAuth(req, res)) return;
  if (!nvLb().pikkit) return res.status(409).json({ error: 'Pikkit is not connected' });
  const sid = nvLb().pikkit.sid, t0 = Date.now();
  let rows;
  try { rows = await nvPikkitPages(sid, null, 0, 500); }
  catch (e) { return res.status(e.code === 401 ? 401 : 502).json({ error: e.message }); }
  await nvPikkitName(sid, rows).catch(() => {});
  const books = nvLb().pikkit.books || {}, at = r => /^[0-9a-f]{24}$/.test(String(r && r._id)) ? parseInt(r._id.slice(0, 8), 16) * 1000 : null;
  const byBook = {}, byMonth = {}, byLeague = {}, lgs = nvLb().pikkit.leagues || {};
  let oldest = null, newest = null;
  for (const r of rows) {
    const t = at(r); if (!t) continue;
    oldest = oldest === null ? t : Math.min(oldest, t); newest = newest === null ? t : Math.max(newest, t);
    const b = books[r.institution_id] || r.institution_id || '?', k = byBook[b] || (byBook[b] = { n: 0, oldest: t, newest: t, open: 0, profit: 0, staked: 0, sgp: 0, sgpProfit: 0 });
    k.n++; k.oldest = Math.min(k.oldest, t); k.newest = Math.max(k.newest, t); if (String(r.status).toUpperCase() === 'PLACED') k.open++;
    // Pikkit's own profit on the settled ones (Max, 12-3: "my novig profit is $28k on novig app"), all and the
    // same-game parlays alone (what is kept here)
    const pf = Number(r.profit), sg = Array.isArray(r.picks) && r.picks.length >= 2 && r.is_sgp !== false && (r.is_sgp === true || new Set(r.picks.map(p => p && p.linking_context && p.linking_context.event).filter(Boolean)).size === 1);
    if (Number.isFinite(pf) && String(r.status).toUpperCase() !== 'PLACED') { k.profit += pf; if (sg) k.sgpProfit += pf; }
    if (Number(r.amount) > 0) k.staked += Number(r.amount); if (sg) k.sgp++;
    const m = new Date(t).toISOString().slice(0, 7); byMonth[m] = (byMonth[m] || 0) + 1;
    // each book's bets by league (a parlay across leagues under each), the league as Pikkit names it
    const ls = [...new Set((r.picks || []).map(p => p && p.linking_context && p.linking_context.league).filter(Boolean).map(l => lgs[l] || BET_EXPORT.PIKKIT_LEAGUES[l] || 'unnamed'))];
    const bl = byLeague[b] || (byLeague[b] = {}); for (const l of ls.length ? ls : ['none']) bl[l] = (bl[l] || 0) + 1;
  }
  // the ledger's oldest Novig bet, beside it: what Pikkit would have to reach
  const led = Object.values(nvLb().ledger).filter(b => b && b.book === 'novig' && b.at > 0).map(b => b.at);
  res.json({ count: rows.length, capped: rows.length >= 500 * NV_PIKKIT_PAGE, oldest, newest, byBook, byMonth, byLeague, ledgerNovigOldest: led.length ? Math.min(...led) : null, ledgerNovig: led.length, took: Date.now() - t0 });
});
app.get('/api/nba/pikkit-probe', async (req, res) => {
  if (!nvLedgerAuth(req, res)) return;
  if (!nvLb().pikkit) return res.status(409).json({ error: 'Pikkit is not connected' });
  const sid = nvLb().pikkit.sid, out = { at: Date.now() };
  try {
    const f = await nvPikkitGet('/user/bets/filters', null, sid);
    out.filtersStatus = f.status;
    if (f.status === 401 || f.status === 403) return res.status(401).json(Object.assign(out, { error: 'Pikkit refused the session (' + f.status + '): connect again' }));
    const open = f.status === 200 ? nvPikkitOpenFilter(f.data) : null;
    out.openFilter = open;
    if (!open) out.filters = f.data;   // to see why the open filter was not found
    const b = await nvPikkitGet('/user/bets', Object.assign({ offset: 0, limit: 20 }, open || {}), sid);
    out.betsStatus = b.status; out.bets = b.data;
    const first = Array.isArray(b.data) ? b.data[0] : null, id = first && (first._id || first.id || first.bet_id);
    if (id) { const d = await nvPikkitGet('/bet/' + encodeURIComponent(id), { tz: 'America/New_York', region_code: '' }, sid); out.firstStatus = d.status; out.first = d.data; }
  } catch (e) { return res.status(e.code === 401 ? 401 : 502).json(Object.assign(out, { error: (e.code === 401 ? '' : 'Pikkit could not be reached: ') + e.message })); }
  res.json(out);
});
// ---- Pikkit SGP prices (Max, 12-3: a Discord screenshot, "Have you connected your Pikkit so it can see SGP
// odds"; "i have pro"). Pikkit Pro's bet slip prices a same-game parlay at each book (from app.pikkit.com's own
// code, 12-3): POST /betslip { outcomes: [{ outcome_id, selected: true }], region_code } answers { is_sgp,
// parlay: { options: [{ institution_name, odds, sgp_support, sgp_error ("INVALID_COMBINATION"), suspended,
// adjustments }] }, straight, outcomes }. The legs' outcome_ids come from a game's markets (GET /event/{id},
// GET /event/odds/{id}) or a player's (GET /player/odds/{id}); games from GET /events/search { q, league } and
// players from GET /search { q }. Not used by the boards yet: this probe shows Pikkit's answers raw, to learn their
// shape. GET /api/nba/pikkit-sgp-probe
//   ?q=Brunson           searches Pikkit (games and players), then opens the first game it finds and prices two
//                        of its legs from different markets as an SGP
//   ?event=<id>          opens that game (its markets and the outcome_ids found in them), and prices two legs
//   ?outcomes=<id>,<id>  prices exactly those legs
//   &region=NJ           the region to price in (else the one Pikkit's login gives); &raw=1 the whole answers
async function nvPikkitPost(route, body, sid) {
  await nvPkPace(sid);
  const r = await fetch(NV_PIKKIT_API + route, { method: 'POST', headers: { Authorization: sid, Accept: 'application/json', 'Content-Type': 'application/json', Origin: 'https://app.pikkit.com', Referer: 'https://app.pikkit.com/' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch (_) { data = text.slice(0, 500); }
  nvPkHeard(sid, route, r, data);
  nvPkThrowDown(sid, r.status);
  return { status: r.status, data };
}
// Every object in an answer that carries an outcome_id, with the names around it (market, player, label, odds).
function nvPikkitOutcomes(data, most) {
  const out = [], seen = new Set();
  const walk = (x, ctx, depth) => {
    if (!x || typeof x !== 'object' || depth > 14 || out.length >= most) return;
    if (Array.isArray(x)) { for (const y of x) walk(y, ctx, depth + 1); return; }
    const c = Object.assign({}, ctx);
    for (const k of ['market_name', 'market', 'name', 'title', 'display_value', 'player_name', 'header']) if (typeof x[k] === 'string' && x[k]) c[k] = x[k];
    const id = x.outcome_id != null ? x.outcome_id : x.parent_outcome_id;
    if (id != null && !seen.has(String(id))) {
      seen.add(String(id));
      const o = { outcome_id: String(id) };
      for (const k of ['market_name', 'market', 'player_name', 'header', 'title', 'name', 'display_value', 'label', 'line', 'value', 'odds', 'american_odds', 'side']) if (x[k] != null && typeof x[k] !== 'object') o[k] = x[k]; else if (c[k] != null && o[k] == null) o['ctx_' + k] = c[k];
      out.push(o);
    }
    for (const v of Object.values(x)) if (v && typeof v === 'object') walk(v, c, depth + 1);
  };
  walk(data, {}, 0);
  return out;
}
function nvPikkitFind(x, key, depth) {
  if (!x || typeof x !== 'object' || (depth || 0) > 8) return undefined;
  if (!Array.isArray(x) && x[key] != null && typeof x[key] !== 'object') return x[key];
  for (const v of Object.values(x)) { const f = nvPikkitFind(v, key, (depth || 0) + 1); if (f !== undefined) return f; }
  return undefined;
}
const nvPikkitCut = (d, raw) => raw ? d : (typeof d === 'string' ? d : JSON.stringify(d).length > 6000 ? JSON.stringify(d).slice(0, 6000) + ' …(cut: &raw=1 for all)' : d);
app.get('/api/nba/pikkit-sgp-probe', async (req, res) => {
  if (!(nvBetsAuth(req, res) && nvOwnerAuth(req, res))) return;   // (the boards' Pikkit prices: the owner's session)
  if (!nvLb().pikkit) return res.status(409).json({ error: 'Pikkit is not connected' });
  const sid = nvLb().pikkit.sid, raw = req.query.raw === '1', out = { at: Date.now(), steps: [] };
  const step = (name, r) => { out.steps.push({ name, status: r.status, data: nvPikkitCut(r.data, raw) }); return r; };
  try {
    const v = await nvPikkitGet('/login/validate', null, sid);
    if (v.status === 401 || v.status === 403) return res.status(401).json({ error: 'Pikkit refused the session (' + v.status + '): connect again' });
    const region = String(req.query.region || nvPikkitFind(v.data, 'region_code') || '');
    out.region = region; out.pro = v.data && typeof v.data === 'object' ? v.data.isWebsiteEligible : undefined;
    let event = req.query.event ? String(req.query.event) : null;
    let ids = req.query.outcomes ? String(req.query.outcomes).split(',').map(s => s.trim()).filter(Boolean) : null;
    if (!ids && !event && req.query.q) {
      const q = String(req.query.q).slice(0, 80);
      const ev = step('events/search', await nvPikkitGet('/events/search', { q }, sid));
      step('search', await nvPikkitGet('/search', { q }, sid));
      const list = Array.isArray(ev.data) ? ev.data : ev.data && (ev.data.events || ev.data.data || ev.data.results);
      const first = Array.isArray(list) ? list.find(e => e && e._id) : null;
      if (first) event = String(first._id); else event = nvPikkitFind(ev.data, '_id') || null;
    }
    if (!ids && event) {
      out.event = event;
      const e1 = step('event', await nvPikkitGet('/event/' + encodeURIComponent(event), null, sid));
      const e2 = step('event/odds', await nvPikkitGet('/event/odds/' + encodeURIComponent(event), null, sid));
      const found = nvPikkitOutcomes(e1.data, 400).concat(nvPikkitOutcomes(e2.data, 400));
      out.outcomes = found.slice(0, 120); out.outcomesFound = found.length;
      // two legs from different markets
      const mk = o => o.market_name || o.ctx_market_name || o.market || o.ctx_market || o.header || o.ctx_header || o.ctx_title || '';
      const a = found[0], b = a && found.find(o => o.outcome_id !== a.outcome_id && mk(o) !== mk(a));
      if (a && b) ids = [a.outcome_id, b.outcome_id];
    }
    if (ids && ids.length) {
      out.priced = ids;
      const bs = step('betslip', await nvPikkitPost('/betslip', { outcomes: ids.map(id => ({ outcome_id: id, selected: true })), region_code: region }, sid));
      const opts = bs.data && bs.data.parlay && Array.isArray(bs.data.parlay.options) ? bs.data.parlay.options : null;
      if (opts) out.sgp = { is_sgp: bs.data.is_sgp, books: opts.map(o => ({ book: o.institution_name || o.name || o.institution_id, odds: o.odds, sgp_support: o.sgp_support, sgp_error: o.sgp_error, suspended: o.suspended, adjustments: o.adjustments })) };
    } else if (!event) out.hint = 'give ?q=<player or team>, ?event=<Pikkit event id> or ?outcomes=<id>,<id>';
  } catch (e) { return res.status(e.code === 401 ? 401 : 502).json(Object.assign(out, { error: (e.code === 401 ? '' : 'Pikkit could not be reached: ') + e.message })); }
  res.json(out);
});
// ---- The sportsbooks' own SGP prices, through Pikkit (Max, 12-3, the opened row's four-book panel: "lets add it
// here"). A board slip's legs are found among Pikkit's markets and priced on Pikkit Pro's bet slip, which answers
// each linked book's SGP price for them (DraftKings, FanDuel and the like) or why it has none. The legs: the slip's
// player by Pikkit's search (GET /search { q }), his markets (GET /player/odds/{id}), and his game's (GET
// /event/odds/{id}) for a game line; each Pikkit outcome is read by its words (betExport.legOf, as Pikkit's bets
// are) and matched to a leg by the same key the boards and Pikkit's bets are matched by (nvNflLegKey; one player's
// NBA props by stat, line and side). Nothing is bet. Kept per slip until its game starts (NV_PKSGP), served on the
// row as `pikkit` { at, books: [{ book, x } | { book, why }], why }.
const NV_PK_REGION = String(process.env.PIKKIT_REGION || 'KS').trim().toUpperCase();   // the state the books are priced in
const NV_PKSGP = new Map();   // `${league}:${key}` -> { at, starts, books, why, legs }
const NV_PK_PLAYER = new Map();   // nvNorm(name) -> { at, id, odds }
const NV_PK_PID = new Map();   // nvNorm(name) -> { at, id }: his Pikkit id, from its search
let NV_PK_BUSY = false;
const NV_PK_TRIES = Math.max(1, Math.min(8, Number(process.env.PIKKIT_SGP_TRIES) || 4));   // asks of one combination, a second apart
const nvPkOdds = v => {   // a book's price as decimal: Pikkit sends decimal (its bets' odds) or American, as a number or text
  if (v && typeof v === 'object') v = v.decimal != null ? v.decimal : v.value != null ? v.value : v.american;
  const s = String(v == null ? '' : v).trim(), n = Number(s.replace(/^\+/, ''));
  if (!s || !Number.isFinite(n)) return null;
  if (/^[+-]/.test(s) || Math.abs(n) >= 100) return n >= 100 ? 1 + n / 100 : n <= -100 ? 1 + 100 / -n : null;
  return n > 1 ? n : null;
};
// One leg's key, a board's or a Pikkit outcome's: an NFL leg by nvNflLegKey, any other by the player's last name, the stat, line and side.
function nvPkKey(L, player, nfl) {
  if (nfl) return nvNflLegKey(L, player);
  const st = NV_STAT1[L.stat] || String(L.stat || ''), ln = Number(L.line);
  if (!st) return '';
  if (st === 'dd') return nvLastName(L.who || player) + '|dd|' + nvLegSide(L);
  return Number.isFinite(ln) ? nvLastName(L.who || player) + '|' + st + '|' + ln + '|' + (nvLegSide(L) === 'under' ? 'under' : 'over') : '';
}
// Every outcome in a Pikkit answer, read as a leg: [{ id, L, words }]. Pikkit's odds (app.pikkit.com's code, and
// Max's first press, 12-3: "Pikkit has no market for pts 9.5, tpm 1.5" when this looked for outcome_id) are a list of
// markets { _id, name ("player_points"), display_name ("Points"), display_type, outcomes }; a "binary_single"
// market's outcomes are the picks, a "binary_multi" one's are rows { _id, value (the line), outcomes: [picks] }. A pick
// is { _id (what the bet slip takes), name: over | under | yes | no | home | away, value (its line), odds,
// short_display_name }. Its words: its side, its line and its market's name ("over 9.5 Points"), read by legOf.
const NV_PK_SIDES = new Set(['over', 'under', 'yes', 'no', 'home', 'away']);
function nvPkOutcomes(data, player, mine) {   // mine: a player's own markets (every pick his)
  const out = [], seen = new Set();
  const pick = (o, mkt, rowVal) => {
    if (!o || typeof o !== 'object' || o._id == null || seen.has(String(o._id))) return;
    const side = String(o.name || '').toLowerCase();
    if (!NV_PK_SIDES.has(side)) return;
    seen.add(String(o._id));
    const v = o.value != null && Number.isFinite(Number(o.value)) ? Number(o.value) : rowVal != null && Number.isFinite(Number(rowVal)) ? Number(rowVal) : null;
    const mname = String(mkt.display_name || '').trim() || String(mkt.name || '').replace(/^player_/, '').replace(/_/g, ' ');
    let words;
    if (side === 'over' || side === 'under') words = (/team/i.test(mname) && o.short_display_name ? o.short_display_name + ' ' : '') + side + ' ' + (v != null ? v : '') + ' ' + mname;
    else if (side === 'home' || side === 'away') words = String(o.short_display_name || '') + ' ' + (v != null && /spread|handicap|line/i.test(mname) ? (v > 0 ? '+' : '') + v + ' ' : '') + mname;   // a spread's pick with its number: "Titans +3.5 Spread"
    else words = (v != null ? (side === 'yes' ? 'over ' : 'under ') + v + ' ' : '') + mname;
    words = words.replace(/\s+/g, ' ').trim();
    const L = BET_EXPORT.legOf(words.replace(/\bTDs\b/g, 'TD').replace(/\bRush\s+Att\.?(?=\s|$)/gi, 'Rush Attempts').replace(/\bPass\s+Comp\.?(?=\s|$)/gi, 'Pass Completions'));
    if (!L.stat) { const L2 = BET_EXPORT.legOf(words.replace(mname, String(mkt.name || '').replace(/_/g, ' '))); if (L2.stat) Object.assign(L, L2); }
    if ((side === 'yes' || side === 'no') && v == null) { L.side = side === 'yes' ? 'over' : 'under'; if (L.stat === 'TD') L.line = 0.5; }
    L.who = mine ? player : L.player || L.team || player;
    const brand = o.display_info && (o.display_info.brand_id || o.display_info.brand) || o.brand_id || o.institution_id || null;
    out.push({ id: String(o._id), L, brand: brand != null ? String(brand).slice(0, 40) : null, odds: o.odds, words: (words + (o.odds != null ? ' ' + o.odds : '')).slice(0, 100) });
  };
  const walk = (x, depth) => {
    if (!x || typeof x !== 'object' || depth > 12 || out.length > 4000) return;
    if (Array.isArray(x)) { for (const y of x) walk(y, depth + 1); return; }
    if (Array.isArray(x.outcomes) && (x.display_name || x.name) && !NV_PK_SIDES.has(String(x.name || '').toLowerCase())) {
      for (const o of x.outcomes) {
        if (o && Array.isArray(o.outcomes)) o.outcomes.forEach(q => pick(q, x, o.value));
        else pick(o, x, null);
      }
      return;
    }
    for (const v of Object.values(x)) if (v && typeof v === 'object') walk(v, depth + 1);
  };
  walk(data, 0);
  return out;
}
// What a Pikkit answer looks like, in a line (for a slip whose legs found nothing): its keys and its first item's, two deep.
function nvPkShape(x) {
  const one = (v, d) => Array.isArray(v) ? '[' + v.length + (v.length ? ': ' + one(v[0], d + 1) : '') + ']' : v && typeof v === 'object' ? (d > 2 ? '{…}' : '{' + Object.keys(v).slice(0, 14).map(k => k + (v[k] && typeof v[k] === 'object' ? ':' + one(v[k], d + 1) : '=' + String(v[k]).slice(0, 24))).join(', ') + '}') : String(v).slice(0, 40);
  try { return one(x, 0).slice(0, 900); } catch (_) { return '?'; }
}
// The player Pikkit knows by this name: his _id from its search.
// Max, 12-3, Mahomes 34+ PASS ATT · 22+ CMP: "Still missing Pikkit odds". Every read of him since 20:00 answered
// "Pikkit had no odds for Patrick Mahomes (500)" while Kelce's and Walker's read fine. Pikkit lists him as "Patrick
// Mahomes II"; nvNorm drops the "II", so more than one of its search's hits has his name, and the first one found
// (an id whose odds Pikkit can't serve) was kept for the day. Now every hit with his name is kept, the search by his
// last name adds its own, and each is asked in turn until one has odds; the one that does is kept.
async function nvPkSearchIds(sid, q, k, ids) {   // k: the name's nvNorm, or a test of a hit's name
  const fits = typeof k === 'function' ? k : nm => nvNorm(nm) === k;
  const s = await nvPikkitGet('/search', { q: String(q).slice(0, 60) }, sid);
  if (s.status === 401 || s.status === 403) { const e = new Error('Pikkit refused the session: connect again'); e.code = 401; throw e; }
  const walk = (x, d) => {
    if (!x || typeof x !== 'object' || d > 8) return;
    if (Array.isArray(x)) { x.forEach(y => walk(y, d + 1)); return; }
    const nm = x.name || x.full_name || x.display_name || x.title;
    if (x._id && nm && fits(String(nm)) && !x.home_team && !x.event_info && !ids.some(c => c.id === String(x._id))) ids.push({ id: String(x._id), nm: String(nm).slice(0, 40), exact: String(nm).trim() === String(q).trim() });
    Object.values(x).forEach(v => walk(v, d + 1));
  };
  walk(s.data, 0);
  return s.status;
}
async function nvPkPlayer(sid, name) {
  const k = nvNorm(name), hit = NV_PK_PLAYER.get(k);
  if (hit && Date.now() - hit.at < 5 * 60000) return hit;
  const oddsOf = async id => {
    // (once: a 500 was asked again a second and a half later, 12-3, but the asks count against Pikkit's limit now and
    // the 500s are mostly a stale id of the same name, the next one tried below)
    return nvPikkitGet('/player/odds/' + encodeURIComponent(id), null, sid);
  };
  // the id that answered is kept for the day (the books' lines below re-read his odds every few minutes, not his search)
  const known = NV_PK_PID.get(k);
  if (known && Date.now() - known.at < 12 * 3600 * 1000) {
    const o = await oddsOf(known.id);
    if (o.status === 200) { const out = { at: Date.now(), id: known.id, odds: o.data, why: null }; NV_PK_PLAYER.set(k, out); return out; }
    NV_PK_PID.delete(k);   // it stopped answering: search again
  }
  const ids = [], tried = [];
  const tryAll = async () => {
    ids.sort((x, y) => (y.exact ? 1 : 0) - (x.exact ? 1 : 0));
    for (const c of ids) {
      if (c.done || tried.length >= 3) continue;
      c.done = true;
      const o = await oddsOf(c.id);
      if (o.status === 200) {
        NV_PK_PID.set(k, { at: Date.now(), id: c.id });
        if (tried.length) console.log('[pikkit] ' + name + ': odds under "' + c.nm + '" (' + c.id + '), after ' + tried.join(', '));
        return { at: Date.now(), id: c.id, odds: o.data, why: null };
      }
      tried.push('"' + c.nm + '" ' + c.id + ' ' + o.status);
    }
    return null;
  };
  await nvPkSearchIds(sid, name, k, ids);
  let got = await tryAll();
  // none of the full name's hits answered (or there were none): his last name's hits too
  const last = String(name).trim().split(/\s+/).filter(w => !/^(jr|sr|ii|iii|iv|v)\.?$/i.test(w)).pop() || '';
  if (!got && last && nvNorm(last) !== k) { await nvPkSearchIds(sid, last, k, ids); got = await tryAll(); }
  if (got) { NV_PK_PLAYER.set(k, got); return got; }
  if (!ids.length) { const out = { at: Date.now(), id: null, why: 'Pikkit\'s search has no player named ' + name }; NV_PK_PLAYER.set(k, out); return out; }
  const out = { at: Date.now(), id: ids[0].id, odds: null, why: 'Pikkit had no odds for ' + name + ' (' + (tried.length === 1 ? tried[0].replace(/.* /, '') : tried.length + ' players of that name: ' + tried.join('; ')) + ')' };
  NV_PK_PLAYER.set(k, out);
  return out;
}
// A teammate's leg on a player's slip (Max, 12-3: "Travis Kelce · Mahomes 22+ CMP · 4+ REC" read "Pikkit has no market
// for Mahomes 22+ CMP": only the slip's own player's markets were read, and the board's leg names the passer by his last
// name alone). His full name: the leg's own (who), else a player of that last name on the boards' slips of the same
// league whose game starts with this one, else Pikkit's search by the last name. Each is read (nvPkPlayer) and the
// first whose Pikkit odds are for this slip's game (its event_id) is taken; with no event to check, the first with odds.
const NV_PK_MATE = new Map();   // `${event or starts}:${last}` -> { at, name }
async function nvPkMate(sid, league, row, last, hint, event) {
  const ck = (event || row.starts || row.key || '') + ':' + last, kept = NV_PK_MATE.get(ck);
  const ok = async name => {
    const pl = await nvPkPlayer(sid, name);
    if (!pl.id || !pl.odds) return null;
    const ev = nvPkFind(pl.odds, 'event_id');
    return !event || ev == null || String(ev) === String(event) ? { name, odds: pl.odds } : null;
  };
  if (kept && Date.now() - kept.at < 6 * 3600 * 1000) { const m = await ok(kept.name); if (m) return m; NV_PK_MATE.delete(ck); }
  const names = [], add = n => { n = String(n || '').trim(); if (n && /\s/.test(n) && nvLastName(n) === last && !names.some(x => nvNorm(x) === nvNorm(n))) names.push(n); };
  add(hint);
  let lg = ''; try { lg = NV_PY_LEAGUE(league); } catch (_) { /* no league */ }
  const st = Number(row.starts) || 0;
  for (const [bk, B] of NV_BOARDS) {
    let blg = ''; try { blg = NV_PY_LEAGUE(bk.split(':')[0]); } catch (_) { continue; }
    if (blg !== lg) continue;
    for (const r of (B.rows || new Map()).values()) {
      if (!r || (st && r.starts && Math.abs(Number(r.starts) - st) > 15 * 60000)) continue;
      for (const n of String(r.player || '').split(' + ')) add(n);
      for (const L of r.legs || []) if (L && L.who) add(L.who);
    }
  }
  const tried = new Set();
  const tryNames = async () => {
    for (const n of names) {
      if (tried.has(nvNorm(n)) || tried.size >= 6) continue;
      tried.add(nvNorm(n));
      const m = await ok(n);
      if (m) { NV_PK_MATE.set(ck, { at: Date.now(), name: n }); return m; }
    }
    return null;
  };
  let m = await tryNames();
  if (m) return m;
  const hits = [];
  await nvPkSearchIds(sid, last.charAt(0).toUpperCase() + last.slice(1), nm => /\s/.test(nm.trim()) && nvLastName(nm) === last, hits);
  hits.forEach(h => add(h.nm));
  m = await tryNames();
  if (m) console.log('[pikkit-sgp] ' + row.player + '\'s leg of "' + last + '" read as ' + m.name + '\'s');
  return m;
}
function nvPkFind(x, key, d) {
  if (!x || typeof x !== 'object' || (d || 0) > 10) return undefined;
  if (!Array.isArray(x) && x[key] != null && typeof x[key] !== 'object') return x[key];
  for (const v of Object.values(x)) { const f = nvPkFind(v, key, (d || 0) + 1); if (f !== undefined) return f; }
  return undefined;
}
async function nvPkPrice(league, row) {
  if (!nvLb().owner) return nvLbRun(nvLbGet('owner'), () => nvPkPrice(league, row));   // the boards' Pikkit prices: the owner's session
  const sid = nvLb().pikkit.sid, nfl = NV_PY_LEAGUE(league) === 'nfl', players = String(row.player || '').split(' + ').map(s => s.trim()).filter(Boolean);
  if (!players.length) return { why: 'a slip with no player: not looked up on Pikkit' };
  // Max, 12-3: "pick kansas for the state" (PIKKIT_REGION to change it); the login's own region only without one
  if (NV_PK_REGION) { nvLb().pikkit.region = NV_PK_REGION; nvLb().pikkit.regionFrom = 'set here: Kansas'; }
  if (!nvLb().pikkit.region) { const v = await nvPikkitGet('/login/validate', null, sid); if (v.status === 200) { const d = v.data || {}; nvLb().pikkit.region = String(d.region_code || nvPkFind(d, 'region_code') || ''); nvLb().pikkit.regionFrom = 'login: region_code ' + JSON.stringify(d.region_code === undefined ? 'missing' : d.region_code) + ', keys ' + Object.keys(d).slice(0, 30).join(' '); nvPikkitSave(); } }
  const pool = [];
  let event = null, rawOdds = null;
  for (const p of players) {
    const pl = await nvPkPlayer(sid, p);
    if (!pl.id || !pl.odds) return { why: pl.why || 'Pikkit has nothing for ' + p };
    rawOdds = rawOdds || pl.odds;
    pool.push(...nvPkOutcomes(pl.odds, p, true));
    event = event || nvPkFind(pl.odds, 'event_id') || null;
  }
  const want = row.legs.map(L => nvPkKey(L, players.length === 1 ? players[0] : (L.who || players[0]), nfl));
  // a teammate's leg ("Mahomes 22+ CMP" on Kelce's slip): his own markets (nvPkMate)
  const have = new Set(players.map(nvLastName)), mates = new Map(), mateMiss = new Set();
  row.legs.forEach((L, i) => {
    const w = want[i] ? want[i].split('|')[0] : '';
    if (!w || /^(h1)?(cover|win|tt|total)$/.test(w) || have.has(w)) return;
    const hint = L.who && /\s/.test(String(L.who).trim()) ? String(L.who).trim() : '';
    if (!mates.has(w) || (!mates.get(w) && hint)) mates.set(w, hint);
  });
  for (const [last, hint] of mates) {
    const m = await nvPkMate(sid, league, row, last, hint, event).catch(e => { if (e.code === 401) throw e; return null; });
    if (m) { pool.push(...nvPkOutcomes(m.odds, m.name, true)); have.add(last); } else mateMiss.add(last);
  }
  // a game line (a spread, a moneyline, a total) is in the game's markets, not the player's
  const gameNote = [];
  if (want.some((k, i) => k && !pool.some(o => nvPkKey(o.L, o.L.who, nfl) === k))) {
    // the game: the player's odds' event_id, else Pikkit's game search by a team on the slip (Max, 12-3, Daniels · TEN
    // moneyline: "this should be an easy SGP to price via pikkit")
    if (!event) {
      const teams = [...new Set(want.map(k => (k.match(/^(?:h1)?(?:cover|win|tt)\|([A-Z]+)/) || [])[1]).concat([row.team]).filter(Boolean).map(nvNflTeam))];
      for (const t of teams) {
        if (event) break;
        const q = NV_NFL_NICK[t] ? NV_NFL_NICK[t] : t;
        const ev = await nvPikkitGet('/events/search', { q }, sid).catch(() => null);
        const list = ev && ev.status === 200 ? (Array.isArray(ev.data) ? ev.data : ev.data && (ev.data.events || ev.data.data || ev.data.results)) : null;
        const st = Number(row.starts) || 0, when = e => { for (const k of ['start_time', 'starts_at', 'commence_time', 'start', 'date', 'scheduled', 'game_time']) { const v = e && e[k]; const ms = typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v); if (Number.isFinite(ms)) return ms; } return null; };
        const hits = Array.isArray(list) ? list.filter(e => e && e._id) : [];
        const pick = hits.find(e => st && when(e) && Math.abs(when(e) - st) < 6 * 3600 * 1000) || (hits.length === 1 ? hits[0] : null);
        gameNote.push('game search "' + q + '": ' + (ev ? ev.status : 'no answer') + ', ' + hits.length + ' games' + (pick ? ', took ' + pick._id : ''));
        if (pick) event = String(pick._id);
      }
    }
    if (event) {
      const e = await nvPikkitGet('/event/odds/' + encodeURIComponent(event), null, sid);
      const got = e.status === 200 ? nvPkOutcomes(e.data, players[0]) : [];
      pool.push(...got);
      gameNote.push('game ' + event + ' odds: ' + e.status + ', ' + got.length + ' picks' + (got.length ? '' : ' (' + nvPkShape(e.data).slice(0, 300) + ')'));
      gameNote.push(...got.filter(o => !(o.L.stat && NV_NFL_PROPS.has(NV_STAT1[o.L.stat] || o.L.stat))).slice(0, 40).map(o => o.words + ' => ' + nvPkKey(o.L, o.L.who, nfl)));
    } else gameNote.push('no game found: the player\'s odds have no event_id');
  }
  const find = k => (k ? pool.find(o => nvPkKey(o.L, o.L.who, nfl) === k) : null);
  const flip = k => (/\|over$/.test(k) ? k.replace(/\|over$/, '|under') : /\|under$/.test(k) ? k.replace(/\|under$/, '|over') : '');
  const ids = [], opp = [], miss = [];
  row.legs.forEach((L, i) => {
    const o = find(want[i]), q = find(flip(want[i] || ''));
    const w = want[i] ? want[i].split('|')[0] : '';
    if (o) { ids.push(o.id); opp.push(q ? q.id : null); } else miss.push(String(L.text || L.label || (L.stat + ' ' + L.line)) + (mateMiss.has(w) ? ' (no player named ' + w.charAt(0).toUpperCase() + w.slice(1) + ' in this game read from Pikkit)' : ''));
  });
  if (miss.length) {
    // what the game's answer held, in the log (a game line that is never found: its picks as read, and the keys wanted)
    if (gameNote.length) console.log('[pikkit-sgp] ' + row.player + ' · ' + miss.join(', ') + ': wanted ' + want.filter(Boolean).join(' ; ') + ' | ' + gameNote.join(' | ').slice(0, 3000));
    return { why: 'Pikkit has no market for ' + miss.join(', ') + (pool.length ? '' : ' (no markets read from its answer)'), seen: gameNote.concat(pool.length ? pool.slice(0, 60).map(o => o.words + ' => ' + nvPkKey(o.L, o.L.who, nfl)) : [nvPkShape(rawOdds)]) };
  }
  // The slip as asked, then (Max, 12-3: "pull all 4 sides of the SGPs and then calc FV") every other combination of
  // its legs' sides, where each leg has its other side on Pikkit: 4 for two legs, 8 for three. Each book's prices for
  // all of them are its whole market on these legs; its hold taken out, what is left of our combination is its fair
  // value (nvPkFv). The combinations are asked one after another, half a second apart.
  const combos = [ids.map(() => 0)];
  const sides = row.legs.length <= 3 && opp.every(Boolean);
  if (sides) for (let m = 1; m < (1 << ids.length); m++) combos.push(ids.map((_, i) => (m >> i) & 1));
  const asked = [];
  let raw = null;
  // Pikkit's bet slip fills in each book's SGP price as the book answers it (Max, 12-3: Jarrett Allen 16+ PTS · 10+ REB
  // priced at Fanatics alone here, while Pikkit's own app had Novig +280, BetMGM +195, theScore +179; the logs show
  // the same slip asked twice a minute apart getting different books). So a combination is asked again, a second
  // apart, while a book that could still answer has no price yet: the first combination up to NV_PK_TRIES times, the
  // others until every book that priced the first has priced them too. A book's latest answer with a price is kept.
  const read = o => {
    const book = String(o.institution_name || o.name || o.institution_id || '?').slice(0, 30), x = nvPkOdds(o.odds);
    if (o.suspended) return { book, why: 'suspended', done: true };
    if (o.sgp_error) return { book, why: o.sgp_error === 'INVALID_COMBINATION' ? 'won\'t combine these legs' : String(o.sgp_error).toLowerCase().replace(/_/g, ' '), done: true };
    if (o.sgp_support === false) return { book, why: 'no SGPs', done: true };
    return x > 1 ? Object.assign({ book, x: Math.round(x * 1000) / 1000, done: true }, o.adjustments ? { adj: true } : {}) : { book, why: 'no price' };
  };
  let firstPriced = null;
  for (let c = 0; c < combos.length; c++) {
    const legIds = combos[c].map((f, i) => (f ? opp[i] : ids[i]));
    const got = new Map();   // book -> its best answer so far
    let tries = 0, ok = false, bad = '';
    for (; tries < (c ? NV_PK_TRIES - 1 : NV_PK_TRIES); tries++) {
      await new Promise(r => setTimeout(r, c || tries ? (tries ? 1000 : 500) : 0));
      const bs = await nvPikkitPost('/betslip', { outcomes: legIds.map(id => ({ outcome_id: id, selected: true })), region_code: nvLb().pikkit.region || '' }, sid);
      if (bs.status === 401 || bs.status === 403) return { why: 'Pikkit refused the session (' + bs.status + '): connect again' };
      const opts = bs.data && bs.data.parlay && Array.isArray(bs.data.parlay.options) ? bs.data.parlay.options : null;
      if (bs.status !== 200 || !opts) { bad = 'Pikkit\'s bet slip answered ' + bs.status + (typeof bs.data === 'string' ? ': ' + bs.data.slice(0, 120) : ''); continue; }
      ok = true;
      if (!c && !raw) raw = nvPkRaw(bs.data);
      if (raw) raw.push('combination ' + (c + 1) + ' ask ' + (tries + 1) + ' (' + legIds.join(',') + '): ' + opts.map(o => String(o.institution_name || '?') + ' ' + JSON.stringify(o.odds) + (o.adjustments ? ' adj ' + JSON.stringify(o.adjustments).slice(0, 160) : '') + (o.sgp_error ? ' ' + o.sgp_error : '')).join(' | '));
      for (const o of opts) { const e = read(o), had = got.get(e.book); if (!had || e.x > 1 || (!(had.x > 1) && e.done)) got.set(e.book, e); }
      const all = [...got.values()];
      // the first combination: done once every book has a price or a reason (a book that never answers, DraftKings
      // here, takes every ask); the others: once every book that priced the first has priced this one
      const waiting = c ? (firstPriced || []).filter(b => !(got.get(b) && got.get(b).done)) : all.filter(e => !e.done);
      if (!waiting.length) break;
    }
    if (!ok) { if (!c) return { why: bad || 'Pikkit\'s bet slip gave no answer', ids }; asked.push(null); continue; }
    const list = [...got.values()].map(e => { const o = Object.assign({}, e); delete o.done; return o; });
    if (!c) firstPriced = list.filter(e => e.x > 1).map(e => e.book);
    asked.push(list);
  }
  const name = (cmb) => cmb.map((f, i) => { const L = row.legs[i], sd = nvLegSide(L) === 'under' ? 'under' : 'over'; const yn = /^(td|dd|TD|double-double)$/.test(String(L.stat || '')), o = f ? (sd === 'over' ? 'U' : 'O') : (sd === 'over' ? 'O' : 'U'); return yn ? (o === 'O' ? 'Y' : 'N') : o; }).join('/');
  const books = asked[0].map(b => {
    const out = Object.assign({}, b);
    if (!sides) { out.fvWhy = row.legs.length > 3 ? 'over 3 legs: the other sides not asked' : 'a leg has no other side on Pikkit'; return out; }
    const es = asked.map(a => a && a.find(o => o.book === b.book)), xs = es.map(e => (e && e.x > 1 ? e.x : null));
    out.sides = xs.map((x, c) => Object.assign({ s: name(combos[c]), x }, es[c] && es[c].adj ? { adj: true } : {}));
    if (!(b.x > 1)) return out;
    if (xs.some(x => !x)) { out.fvWhy = 'No ' + out.sides.filter(o => !o.x).map(o => o.s).join(', '); return out; }   // (Max, 12-3: "just say No U/U")
    // (Max, 12-3: Fanatics 6+ CAR · 1+ TD at +520 read as FV +837 with a 51% hold: "I doubt they had no TD"). A
    // combination Pikkit marks adjusted was priced on other legs than asked; a hold past 50% means one of the prices
    // is not what it says. Either way the book gets no FV, its prices still shown.
    // (the hold is kept whenever every combination is priced, FV or not: Max, 12-3, "some are missing hold")
    const fv = nvPkFv(xs);
    out.hold = fv.hold;
    const adj = out.sides.filter(o => o.adj).map(o => o.s);
    if (adj.length) { out.fvWhy = 'Adj ' + adj.join(', '); return out; }
    // (Max, 12-3: theScore 4+ REC · 30+ YDS at +120 / +389 / +513 / -115, hold 36%: real, its SGPs are dear. Past 50% a price is off.)
    if (fv.hold > 0.5 || fv.hold < -0.02) { out.fvWhy = 'Hold ' + (fv.hold * 100).toFixed(0) + '%'; out.holdOff = fv.hold; return out; }
    Object.assign(out, fv);
    return out;
  }).sort((a, b) => (b.x || 0) - (a.x || 0));
  const cand = row.legs.map((L, i) => 'leg ' + (i + 1) + ' (' + want[i] + ') picks on Pikkit: ' + pool.filter(o => nvPkKey(o.L, o.L.who, nfl) === want[i] || nvPkKey(o.L, o.L.who, nfl) === flip(want[i] || '')).map(o => o.id + (o.id === ids[i] ? '*' : '') + ' ' + (o.L.side || '') + ' ' + o.odds + (o.brand ? ' book ' + o.brand : '')).join(' | '));
  return { books, ids, combos: combos.map(name), seen: ['state sent to Pikkit: ' + JSON.stringify(nvLb().pikkit.region || '') + (nvLb().pikkit.regionFrom ? ' (' + nvLb().pikkit.regionFrom + ')' : '')].concat(cand, raw || []) };
}
// Pikkit's bet slip answer, kept with a slip to look at (Max, 12-3: only Fanatics priced Sam Merrill's slip, every
// other book "no price"): its shape, then each book's parlay option and each leg's straight options as sent.
function nvPkRaw(d) {
  const j = v => { try { return JSON.stringify(v).slice(0, 400); } catch (_) { return '?'; } };
  const out = ['shape: ' + nvPkShape(d)];
  const opts = d && d.parlay && Array.isArray(d.parlay.options) ? d.parlay.options : [];
  out.push('parlay (' + opts.length + ' options): ' + j(Object.assign({}, d && d.parlay, { options: undefined })));
  for (const o of opts) out.push('  ' + j(o));
  const st = d && Array.isArray(d.straight) ? d.straight : [];
  st.forEach((L, i) => { out.push('leg ' + (i + 1) + ': ' + j(Object.assign({}, L, { options: undefined }))); (Array.isArray(L.options) ? L.options : []).slice(0, 14).forEach(o => out.push('  ' + j(o))); });
  return out.slice(0, 80);
}
// A book's fair value on our combination (its first price) from its prices on every combination of the legs' sides
// (together they cover every outcome once): the implied chances q = 1/x sum to S = 1 + the hold. Taken out four ways
// (Max, 12-3: "Can we always do worst case"): multiplicative q/S; additive q - (S-1)/n; power q^k with k making them
// sum to 1; Shin. The FV is the worst case: the lowest chance of the four for our combination (the longest price), so
// a slip is never better against a book than its least kind reading. Each method's FV is kept too.
function nvPkFv(xs) {
  const q = xs.map(x => 1 / x), S = q.reduce((a, b) => a + b, 0), n = q.length;
  const mult = q[0] / S, add = q[0] - (S - 1) / n;
  let lo = 0.2, hi = 10;
  for (let i = 0; i < 80; i++) { const k = (lo + hi) / 2; q.reduce((a, v) => a + Math.pow(v, k), 0) > 1 ? lo = k : hi = k; }
  const pow = Math.pow(q[0], (lo + hi) / 2);
  // Shin: p_i = (sqrt(z^2 + 4(1-z) q_i^2 / S) - z) / (2(1-z)), z making them sum to 1
  const shinP = z => q.map(v => (Math.sqrt(z * z + 4 * (1 - z) * v * v / S) - z) / (2 * (1 - z)));
  let zl = 0, zh = 0.99;
  for (let i = 0; i < 80; i++) { const z = (zl + zh) / 2; shinP(z).reduce((a, b) => a + b, 0) > 1 ? zl = z : zh = z; }
  const shin = S > 1 ? shinP((zl + zh) / 2)[0] : mult;
  const r = p => (p > 0 && p < 1 ? Math.round(10000 / p) / 10000 : null);
  const m = { mult: r(mult), add: r(add), pow: r(pow), shin: r(shin) };
  const ok = Object.entries(m).filter(([, v]) => v > 1);
  const [worst, fv] = ok.reduce((w, e) => (e[1] > w[1] ? e : w), ['mult', m.mult]);
  return { hold: Math.round((S - 1) * 10000) / 10000, fv, fvBy: worst, fvs: m, fvPow: m.pow };
}
// Compare's Fetch PM and Fetch Pikkit answer within 25 s (Max, 12-5: "No connection?" under a slip, after Fetch PM).
// A slip's fetch can take a minute or three (its own book asked again, then the others, each up to 90 s), and the
// phone gives up on a request that long ("Load failed", as Pikkit's sync did 12-5): the page said "no connection"
// while the server went on and the prices came in after. With { soon: true } a fetch still going at 25 s is answered
// { pending: true } and goes on; how it ended is kept here, and /api/nba/best gives it (late) for the page to show.
// The scanner tabs' Fetch PM asks the same way since 12-5 (Max: "takes a time. Often doesn't work": the phone dropped
// one press in three, 7 to 52 s in, in Railway's request log), and /api/nba/novig-scan gives late too. Without soon
// (the scanner tabs' Fetch Pikkit) the route answers when done, as before.
const NV_LATE = new Map();   // 'pm|' or 'pk|' + league + '|' + key -> { at, busy, why }
function nvReplySoon(req, res, tag) {
  const b = req.body || {};
  if (!b.soon) return (code, body) => res.status(code).json(body);
  const id = tag + '|' + String(b.league || '') + '|' + String(b.key || '');
  NV_LATE.set(id, { at: Date.now(), busy: true, why: null });
  for (const [k, v] of NV_LATE) if (Date.now() - v.at > 15 * 60000) NV_LATE.delete(k);
  let sent = false;
  const t = setTimeout(() => { sent = true; res.status(202).json({ pending: true }); }, NV_PK_ROUTE_MS);
  return (code, body) => {
    clearTimeout(t);
    NV_LATE.set(id, { at: Date.now(), busy: false, why: code >= 400 ? String((body && body.error) || 'error ' + code).slice(0, 200) : (body && body.legsWhy ? 'Legs not priced again: ' + String(body.legsWhy).slice(0, 200) : null) });
    if (!sent) { sent = true; res.status(code).json(body); }
  };
}
// The same for any route that answers with res.status(code).json(body) (Max, 12-5: "Fix everywhere"): with { soon: true }
// in the request, a route still going at 25 s answers { pending: true } (202) and goes on, and its answer is kept in
// NV_LATE under id. The phone gave up on these too, in Railway's request log: the ↻, the Bet buttons, My bets. keep:
// the answer itself is kept (a bet's, read once by its maker at /api/nba/bet-late; nvLateNow never sends it).
// Call it after the route's passcode check.
function nvSoonRes(req, res, id, keep) {
  if (!(req.body && req.body.soon) || !id) return;
  NV_LATE.set(id, { at: Date.now(), busy: true, why: null });
  for (const [k, v] of NV_LATE) if (Date.now() - v.at > 15 * 60000) NV_LATE.delete(k);
  const status = res.status.bind(res), json = res.json.bind(res);
  let sent = false, code = 200;
  const t = setTimeout(() => { if (!sent) { sent = true; status(202); json({ pending: true }); } }, NV_PK_ROUTE_MS);
  res.status = c => { code = c; return res; };
  res.json = body => {
    clearTimeout(t);
    NV_LATE.set(id, Object.assign({ at: Date.now(), busy: false, why: code >= 400 ? String((body && body.error) || 'error ' + code).slice(0, 200) : null },
      keep ? { code, body } : {}));
    if (!sent) { sent = true; status(code); json(body); }
    return res;
  };
}
// (only the fetches' and refreshes' ends, which name a board's slip: never a bet's, nor My bets')
function nvLateNow() {
  const out = {};
  for (const [k, v] of NV_LATE) if (/^(pm|pk|rq)\|/.test(k) && Date.now() - v.at < 10 * 60000) out[k] = { busy: v.busy, why: v.why };
  return out;
}
// A Bet the phone lost the answer to (Max, 12-5): the page names each press (ticket, made on the phone) and asks here
// how it ended. Never bought again from here: what the server did is read back. GET /api/nba/bet-late?t=<ticket>.
const nvBetTicket = t => (/^[A-Za-z0-9-]{12,48}$/.test(String(t || '')) ? 'bet|' + t : null);
app.get('/api/nba/bet-late', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const id = nvBetTicket(req.query.t), e = id && NV_LATE.get(id);
  if (!e) return res.status(404).json({ error: 'the server has no word of this bet' });
  res.json(e.busy ? { busy: true } : { busy: false, code: e.code || 200, body: e.body || null });
});
// POST /api/nba/pikkit-sgp { league, wide, key, soon }: the opened row's "Sportsbooks (Pikkit)" button, and "Fetch all 4 books" beside it.
app.post('/api/nba/pikkit-sgp', async (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const k0 = nvCheck(req, 'kalshi'), kc = k0.ok ? k0 : nvCheck(req, 'kalshi', false, 'X-Kalshi-Peek');
  if (!kc.ok) return nvDeny(res, kc);
  if (!nvLb().pikkit) return res.status(409).json({ error: 'Pikkit is not connected (My bets, Novig (Pikkit))' });
  const { league, wide, key } = req.body || {};
  const B = NV_BOARDS.get(`${league}:${wide ? 1 : 0}`), row = B && B.rows.get(String(key));
  if (!row || !Array.isArray(row.legs) || !row.legs.length) return res.status(404).json({ error: 'that slip is no longer on the board' });
  if (NV_PK_BUSY) return res.status(429).json({ error: 'Pikkit is pricing another slip' });
  NV_PK_BUSY = true;
  const reply = nvReplySoon(req, res, 'pk');
  // The legs priced again too, beside it (Max, 12-3: "why does fetch PM reprice the FVs? i think pikkit button should do
  // that"): the slip's ↻ on its own board, whose legs now carry every book Pikkit has (sharp.py). A board with no ↻ of
  // its own (ProphetX), or another slip being refreshed, leaves the legs as they were and says so.
  const noOwn = !!NV_OWN_SCRIPT[league] && !nvKalshi(league) && !nvPx(league);
  const legs = noOwn ? Promise.resolve('this board prices its slips on a Fetch only')
    : new Promise(ok => nvRequote(league, wide, key, why => ok(why || null), NV_LADDERS.includes(league), kc.acct || KA.owner));
  let r, legsWhy;
  try { [r, legsWhy] = await Promise.all([nvPkPrice(league, row).catch(e => ({ why: (e.code === 401 ? '' : 'Pikkit could not be reached: ') + e.message })), legs]); }
  finally { NV_PK_BUSY = false; }
  const e = Object.assign({ at: Date.now(), starts: row.starts || 0, books: r.books || null, why: r.why || null }, r.seen ? { seen: r.seen } : {});
  NV_PKSGP.set(league + ':' + row.key, e);
  console.log('[pikkit-sgp] ' + league + ' ' + String(row.player || '') + ' · ' + String(row.label || '') + ': ' + (r.books ? r.books.map(b => b.book + ' ' + (b.x ? b.x + 'x' : b.why)).join(' | ') : r.why));
  const now = B.rows.get(String(key));
  reply(200, Object.assign({ pikkit: e, now: Date.now() }, now ? { row: nvServe(league, now, true) } : {}, legsWhy ? { legsWhy } : {}, r.seen ? { seen: r.seen } : {}));
});
function nvPkOf(league, row) {
  const e = NV_PKSGP.get(league + ':' + row.key);
  if (!e) return null;
  if ((e.starts && e.starts <= Date.now()) || e.at < Date.now() - 36 * 3600 * 1000) { NV_PKSGP.delete(league + ':' + row.key); return null; }
  return e;
}
// ---- Every sportsbook's two-way price on a player's lines, through Pikkit (Max, 12-3: "We could probably pull all
// books lines via Pikkit instead of just fd and pinny. And just do average FV. Say which books."). A leg's fair value
// was blended with Pinnacle's and FanDuel's own feeds only (sharp.py); Pikkit's bet slip prices one pick at every
// linked book (its "Place Bet" screen): POST /betslip answers `straight`, one entry a pick, its `options` each
// book's { institution_name, odds, suspended, adjustments } (adjustments: the book has the pick on another line, the
// app's orange dot; not this line's price, left out). So for a player: his picks (GET /player/odds/{id}, read as legs
// by nvPkOutcomes), the most even line of each stat and the next one (PIKKIT_SHARP_LINES), every Over in one slip and
// every Under in another (no slip holds both sides of a line). A book with both sides of a line is a two-way price;
// sharp.py takes each book's vig out and averages them. Novig, Kalshi, Polymarket and ProphetX are the exchanges'
// side of the blend already and are left out here.
// sharp.py (a scan's process) asks GET /api/internal/pikkit-lines?name=&wait= with the boot's key; an answer older
// than NV_PKL_TTL is read again in the background, one player at a time, paced by nvPkPace. A pass does not wait (its
// players come in on the next pass); a row's refresh waits a few seconds.
const NV_PKL = new Map();   // nvNorm(name) -> { at, lines: { stat: { line: { book: [q over, q under] } } }, names: { book: label }, why }
const NV_PKL_Q = [], NV_PKL_WAIT = new Map();   // names to read; nvNorm(name) -> [resolve]
let NV_PKL_RUN = false;
// (read again after 20 minutes, was 5, and used up to 45 minutes old, was 15: every scan pass asks for its players,
// and at 5 minutes that was most of what Pikkit limited, 12-3)
const NV_PKL_TTL = 20 * 60000, NV_PKL_OLD = 45 * 60000;
// kept beside the boards, so a redeploy (several an hour) doesn't wipe them
const NV_PKL_FILE = NV_SCAN_FILE ? path.join(path.dirname(NV_SCAN_FILE), 'pikkit_lines.json') : null;
try { if (NV_PKL_FILE) for (const [k, v] of Object.entries(JSON.parse(require('fs').readFileSync(NV_PKL_FILE, 'utf8')))) if (v && Date.now() - (v.tried || v.at) < NV_PKL_OLD) NV_PKL.set(k, v); } catch (_) { /* none kept yet */ }
let NV_PKL_SAVE = null;
function nvPkLinesSave() {
  if (!NV_PKL_FILE || NV_PKL_SAVE) return;
  NV_PKL_SAVE = setTimeout(() => { NV_PKL_SAVE = null; const cut = Date.now() - NV_PKL_OLD; nvWriteWhole(NV_PKL_FILE, JSON.stringify(Object.fromEntries([...NV_PKL].filter(([, v]) => (v.tried || v.at) > cut)))); }, 5000);
}
const NV_PKL_LINES = Math.max(1, Math.min(4, Number(process.env.PIKKIT_SHARP_LINES) || 2));
const NV_PKL_STATS = new Set(['pts', 'reb', 'ast', 'tpm', 'pra', 'pr', 'pa', 'ra', 'yds', 'rec', 'td', 'pyds', 'ryds', 'car', 'att', 'cmp', 'ptd', 'rry']);
const NV_PK_EXCH = /novig|kalshi|polymarket|prophet/i;
// a book's short key and the name the page shows ("FD, Pinny, DK")
const NV_PK_BOOKS = [[/fanduel/i, 'fd', 'FD'], [/draft\s*kings/i, 'dk', 'DK'], [/pinnacle/i, 'pin', 'Pinny'], [/mgm/i, 'mgm', 'MGM'],
  [/caesars/i, 'czr', 'CZR'], [/fanatics/i, 'fan', 'Fanatics'], [/thescore|score\s*bet/i, 'score', 'theScore'], [/espn/i, 'espn', 'ESPN'], [/bet\s*365/i, '365', '365'],
  [/hard\s*rock/i, 'hr', 'Hard Rock'], [/rivers/i, 'br', 'BetRivers'], [/circa/i, 'circa', 'Circa'], [/bally/i, 'bally', 'Bally'],
  [/parx/i, 'parx', 'BetParx'], [/sporttrade/i, 'st', 'Sporttrade'], [/fliff/i, 'fliff', 'Fliff'], [/bovada/i, 'bov', 'Bovada'], [/betonline/i, 'bol', 'BetOnline']];
function nvPkBook(name) {
  const n = String(name || '').trim();
  if (!n || NV_PK_EXCH.test(n)) return null;
  const hit = NV_PK_BOOKS.find(([re]) => re.test(n));
  return hit ? { key: hit[1], label: hit[2] } : { key: n.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 16) || null, label: n.split(/\s+/)[0].slice(0, 14) };
}
// The lines the boards' slips have for a player, by stat ({ pts: Set(14.5, 19.5) }): asked of Pikkit beside the most even
// ones, so a slip on an alt line gets the books' price on its own line (Max, 12-3: Henderson's 15+ points showed only
// the books' 14+ and 13+, Pikkit's two most even lines).
const NV_PKL_WANT = 4;   // a stat's slip lines asked at most, the nearest the most even first
// A leg's own player when it is a teammate's named by his last name alone (Max, 12-3: "Mahomes 22+ CMP" on Travis
// Kelce's slip was counted as Kelce's line, so Mahomes's books were never asked for 21.5): that last name, else ''.
function nvPkMateLast(L, r) {
  if (!L || L.who) return '';
  const m = String(L.text || '').trim().match(/^([A-Z][A-Za-z.'-]+)\s/);
  if (!m || /^(over|under|anytime|no|yes|u\d.*)$/i.test(m[1])) return '';
  const last = nvLastName(m[1]);
  return last && !String(r.player || '').split(' + ').some(n => nvLastName(n) === last) ? last : '';
}
function nvPkWantLines(name) {
  const me = nvNorm(name), myLast = nvLastName(name), out = {}, mine = [];
  // his own slips' start times: a teammate's leg naming his last name is his where its slip's game is his
  for (const B of NV_BOARDS.values()) if (B && B.rows) for (const r of B.rows.values()) if (r && r.starts && String(r.player || '').split(' + ').some(n => nvNorm(n) === me)) mine.push(Number(r.starts));
  for (const B of NV_BOARDS.values()) {
    if (!B || !B.rows) continue;
    for (const r of B.rows.values()) for (const L of (r && Array.isArray(r.legs) ? r.legs : [])) {
      if (!L || L.line == null) continue;
      const mate = nvPkMateLast(L, r);
      if (mate ? !(mate === myLast && r.starts && mine.some(t => Math.abs(t - Number(r.starts)) <= 15 * 60000)) : nvNorm(L.who || r.player) !== me) continue;
      const st = NV_STAT1[L.stat] || String(L.stat || ''), ln = Number(L.line);
      if (NV_PKL_STATS.has(st) && Number.isFinite(ln)) (out[st] || (out[st] = new Set())).add(ln);
    }
  }
  return out;
}
async function nvPkLinesRead(name) {
  if (!nvLb().owner) return nvLbRun(nvLbGet('owner'), () => nvPkLinesRead(name));   // the boards' Pikkit prices: the owner's session
  const sid = nvLb().pikkit.sid;
  const pl = await nvPkPlayer(sid, name);
  if (!pl.id || !pl.odds) return { why: pl.why || 'Pikkit has nothing for ' + name };
  // his picks by stat and line: { o, u } (the side's pick), and how even Pikkit's own two prices are
  const by = {};
  for (const p of nvPkOutcomes(pl.odds, name, true)) {
    const st = NV_STAT1[p.L.stat] || String(p.L.stat || ''), ln = Number(p.L.line);
    if (!NV_PKL_STATS.has(st) || p.L.line == null || !Number.isFinite(ln)) continue;
    const S = by[st] || (by[st] = {}), e = S[ln] || (S[ln] = {});
    e[nvLegSide(p.L) === 'under' ? 'u' : 'o'] = p;
  }
  const picked = [], wants = nvPkWantLines(name);   // per stat, its lines to ask: the most even first, then the slips' own
  for (const [st, ls] of Object.entries(by)) {
    const two = Object.entries(ls).filter(([, e]) => e.o && e.u).map(([ln, e]) => {
      const a = nvPkOdds(e.o.odds), b = nvPkOdds(e.u.odds);
      return { st, ln: Number(ln), e, gap: a > 1 && b > 1 ? Math.abs(1 / a - 1 / b) : 1 };
    }).sort((x, y) => x.gap - y.gap || x.ln - y.ln);
    if (!two.length) continue;
    const ask = two.slice(0, NV_PKL_LINES), mid = ask[0].ln;
    // the slips' own lines where Pikkit has both sides, the nearest the main line first
    const own = wants[st] ? two.filter(x => wants[st].has(x.ln) && !ask.includes(x)).sort((x, y) => Math.abs(x.ln - mid) - Math.abs(y.ln - mid)).slice(0, NV_PKL_WANT) : [];
    picked.push(ask.concat(own));
  }
  if (!picked.length) return { why: 'Pikkit has no two-way line on ' + name, lines: {} };
  const lines = {}, names = {}, seen = { slips: 0, straight: 0, opts: 0, exch: 0, moved: 0, off: 0, noOdds: 0, noName: 0, status: [] };
  const region = NV_PK_REGION || nvLb().pikkit.region || '';
  const deep = Math.max(...picked.map(x => x.length));
  for (let j = 0; j < deep; j++) {
    for (const side of ['o', 'u']) {
      const want = picked.map(s => s[j]).filter(Boolean).map(x => ({ id: x.e[side].id, st: x.st, ln: x.ln }));
      if (!want.length) continue;
      const ids = want.map(w => w.id).sort((a, b) => a.localeCompare(b));   // as the app sends them
      const bs = await nvPikkitPost('/betslip', { outcomes: ids.map(id => ({ outcome_id: id, selected: true })), region_code: region }, sid);
      if (bs.status === 401 || bs.status === 403) { const e = new Error('Pikkit refused the session: connect again'); e.code = 401; throw e; }
      const straight = bs.status === 200 && bs.data && Array.isArray(bs.data.straight) ? bs.data.straight : [];
      seen.slips++; seen.straight += straight.length; if (bs.status !== 200) seen.status.push(bs.status);
      if (!seen.shape && straight.length) seen.shape = nvPkShape(straight[0]).slice(0, 300);
      straight.forEach((s, i) => {
        const own = s && [s.outcome_id, s.parent_outcome_id, s.outcome && s.outcome._id, s.temp_data && s.temp_data.outcome_id].find(v => v != null && ids.includes(String(v)));
        const w = want.find(x => x.id === String(own != null ? own : ids[i]));
        if (!w || !Array.isArray(s.options)) return;
        for (const o of s.options) {
          const nmx = o.institution_name || o.name || (nvLb().pikkit.books || {})[o.institution_id];
          const bk = nvPkBook(nmx), x = nvPkOdds(o.odds);
          const moved = Array.isArray(o.adjustments) ? o.adjustments.length > 0 : !!o.adjustments;
          seen.opts++;
          if (!nmx) { seen.noName++; continue; }
          if (!bk || !bk.key) { seen.exch++; continue; }
          if (moved) { seen.moved++; continue; }
          if (o.suspended) { seen.off++; continue; }
          if (!(x > 1)) { seen.noOdds++; continue; }
          const S = lines[w.st] || (lines[w.st] = {}), L = S[w.ln] || (S[w.ln] = {}), pair = L[bk.key] || (L[bk.key] = [null, null]);
          pair[side === 'o' ? 0 : 1] = Math.round(10000 / x) / 10000;
          names[bk.key] = bk.label;
        }
      });
    }
  }
  // a book with only one side of a line is no two-way price
  for (const st of Object.keys(lines)) for (const ln of Object.keys(lines[st])) {
    for (const b of Object.keys(lines[st][ln])) if (!(lines[st][ln][b][0] > 0 && lines[st][ln][b][1] > 0)) delete lines[st][ln][b];
    if (!Object.keys(lines[st][ln]).length) delete lines[st][ln];
  }
  const note = Object.values(picked).length + ' stats, ' + seen.slips + ' slips' + (seen.status.length ? ' (answered ' + seen.status.join(',') + ')' : '') + ', ' + seen.straight + ' picks priced, ' + seen.opts + ' book prices: ' +
    ['exch', 'moved', 'off', 'noOdds', 'noName'].filter(k => seen[k]).map(k => seen[k] + ' ' + { exch: 'exchanges', moved: 'other line', off: 'suspended', noOdds: 'no odds', noName: 'no book name' }[k]).join(', ') +
    (seen.opts ? '' : seen.shape ? ' · a pick as sent: ' + seen.shape : '');
  return { lines, names, note };
}
async function nvPkLinesRun() {
  if (NV_PKL_RUN) return;
  NV_PKL_RUN = true;
  try {
    while (NV_PKL_Q.length && nvLb().pikkit) {
      const name = NV_PKL_Q.shift(), k = nvNorm(name), urgent = NV_PKL_URG.has(k);
      NV_PKL_URG.delete(k);
      let r;
      try { r = await NV_PK_ALS.run(urgent ? 'fg' : 'bg', () => nvPkLinesRead(name)); }
      catch (e) { r = { why: (e.code === 401 || e.code === 429 ? '' : 'Pikkit could not be reached: ') + e.message }; if (e.code === 401) { NV_PKL_Q.length = 0; NV_PKL_URG.clear(); } }
      const had = NV_PKL.get(k);
      // a read that failed keeps the last good one for its time (an old read is still shown as no price past NV_PKL_OLD)
      NV_PKL.set(k, r.lines ? Object.assign({ at: Date.now() }, r) : Object.assign({}, had && had.lines ? had : { lines: null }, { at: had && had.lines ? had.at : Date.now(), why: r.why, tried: Date.now() }));
      // one line a player (Max, 12-3: "why just FD and pinny????"): which books came back, or why none
      const bks = new Set(); let n = 0;
      for (const ls of Object.values(r.lines || {})) for (const bk of Object.values(ls)) { n++; Object.keys(bk).forEach(b => bks.add((r.names || {})[b] || b)); }
      console.log('[pikkit-lines] ' + name + ': ' + (n ? n + ' lines, ' + [...bks].join(' ') : 'no book prices' + (r.why ? ' (' + r.why + ')' : '')) + (r.note ? ' · ' + r.note : ''));
      nvPkLinesSave();
      (NV_PKL_WAIT.get(k) || []).forEach(ok => ok());
      NV_PKL_WAIT.delete(k);
    }
  } finally { NV_PKL_RUN = false; }
  if (NV_PKL.size > 2000) { const cut = Date.now() - 3 * 3600 * 1000; for (const [k, v] of NV_PKL) if ((v.tried || v.at) < cut) NV_PKL.delete(k); }
}
// A player a price is waiting on goes ahead of the read-ahead (Max, 12-3, Kelce · Mahomes 23+ completions after a
// redeploy: the read-ahead had ~70 players in line, a Fetch's ask for Mahomes went to the back, its 8 seconds ran out
// and the leg was priced with Pinnacle's own feed alone). Those asked urgently are read first, in the order asked.
const NV_PKL_URG = new Set();   // nvNorm(name) of the queued players a price waits on
function nvPkLinesAsk(name, urgent) {
  if (!nvLb().owner) return nvLbRun(nvLbGet('owner'), () => nvPkLinesAsk(name, urgent));   // the boards' Pikkit prices: the owner's session
  if (nvLb().down && nvLb().pikkit && nvLb().down.sid === nvLb().pikkit.sid) return false;   // refused: not asked (nor logged) till it answers again
  const k = nvNorm(name), e = NV_PKL.get(k);
  if (e && Date.now() - (e.tried || e.at) < (e.lines ? NV_PKL_TTL : 10 * 60000)) return false;   // a failed read is tried again after 10 minutes
  const at = NV_PKL_Q.findIndex(n => nvNorm(n) === k);
  if (urgent && !NV_PKL_URG.has(k)) {
    if (at >= 0) NV_PKL_Q.splice(at, 1);
    let i = 0; while (i < NV_PKL_Q.length && NV_PKL_URG.has(nvNorm(NV_PKL_Q[i]))) i++;
    NV_PKL_Q.splice(i, 0, name);
    NV_PKL_URG.add(k);
  } else if (at < 0) NV_PKL_Q.push(name);
  nvLbRun(nvLbGet('owner'), nvPkLinesRun);   // (the owner's session, whoever's page asked)
  return true;
}
// GET /api/nba/pikkit-lines-probe?name=Matas Buzelis: reads the player from Pikkit now and shows what each book posted
// on his lines, the note of what was read (picks, slips, the books left out and why), or why there is nothing.
app.get('/api/nba/pikkit-lines-probe', async (req, res) => {
  if (!(nvBetsAuth(req, res) && nvOwnerAuth(req, res))) return;   // (the boards' Pikkit prices: the owner's session)
  if (!nvLb().pikkit) return res.status(409).json({ error: 'Pikkit is not connected' });
  const name = String(req.query.name || '').trim().slice(0, 80);
  if (!name) return res.status(400).json({ error: 'give ?name=' });
  try { res.json(Object.assign({ name, region: NV_PK_REGION || nvLb().pikkit.region || '' }, await nvPkLinesRead(name))); }
  catch (e) { res.status(502).json({ error: e.message }); }
});
// Kept read ahead (Max, 12-3, Buzelis's legs still on Pinny and FD after the change: priced by a pass before it, and
// his board not scanned since): every 10 minutes, every player on a board whose game hasn't started is put in line,
// those read in the last 5 minutes passed over. A pass or a Fetch then finds him read and doesn't wait.
const NV_PKL_AHEAD = 12 * 3600 * 1000;   // games starting within 12 hours (was 36: the budget goes to the games about to start)
function nvPkLinesWarm() {
  if (!nvLb().owner) return nvLbRun(nvLbGet('owner'), () => nvPkLinesWarm());   // the boards' Pikkit prices: the owner's session
  if (!nvLb().pikkit) return;
  // (the soonest games first: the read-ahead is paced, a pass over every board takes a while)
  const now = Date.now(), soon = new Map(), add = (n, at) => { const t = Number(at) || Infinity; if (!soon.has(n) || t < soon.get(n)) soon.set(n, t); };
  for (const [bk, B] of NV_BOARDS) {
    let lg = ''; try { lg = NV_PY_LEAGUE(bk.split(':')[0]); } catch (_) { /* a board of no league */ }
    if (lg !== 'nba' && lg !== 'nfl') continue;   // the books are read on NBA and NFL players' lines only (sharp.py)
    for (const r of (B.rows || new Map()).values()) {
    if (!r || (r.starts && r.starts <= now) || (r.starts && r.starts > now + NV_PKL_AHEAD)) continue;
    for (const n of String(r.player || '').split(' + ')) if (n.trim()) add(n.trim(), r.starts);
    for (const L of r.legs || []) if (L && L.who && /\s/.test(String(L.who).trim())) add(String(L.who).trim(), r.starts);
  } }
  // a teammate named by his last name alone on another's slip ("Mahomes 22+ CMP" on Kelce's) is read too: the player
  // of that last name on the same league's slips whose game starts within 15 minutes of it
  const seen = [], mates = [];
  for (const [bk, B] of NV_BOARDS) {
    let lg = ''; try { lg = NV_PY_LEAGUE(bk.split(':')[0]); } catch (_) { /* a board of no league */ }
    if (lg !== 'nba' && lg !== 'nfl') continue;
    for (const r of (B.rows || new Map()).values()) {
      if (!r || (r.starts && r.starts <= now) || (r.starts && r.starts > now + NV_PKL_AHEAD)) continue;
      for (const n of String(r.player || '').split(' + ')) if (n.trim()) seen.push({ lg, at: Number(r.starts) || 0, n: n.trim() });
      for (const L of r.legs || []) { const last = nvPkMateLast(L, r); if (last) mates.push({ lg, at: Number(r.starts) || 0, last }); }
    }
  }
  for (const m of mates) for (const x of seen) if (x.lg === m.lg && nvLastName(x.n) === m.last && (!m.at || !x.at || Math.abs(x.at - m.at) <= 15 * 60000)) add(x.n, x.at);
  if (nvLb().down && nvLb().down.sid === nvLb().pikkit.sid) return;   // refused: nothing asked until the session answers again
  // the NBA Team board's games, for their game lines' books (nvPkGameAsk), one after another
  const games = new Map();
  for (const [bk, B] of NV_BOARDS) if (bk.split(':')[0] === 'nbateam') for (const r of (B.rows || new Map()).values()) {
    const m = r && !(r.starts && r.starts <= now) && !(r.starts && r.starts > now + NV_PKL_AHEAD) && String(r.player || '').match(/^([A-Z]{2,4}) @ ([A-Z]{2,4})$/);
    const aw = m && LINE_KEY.code(m[1]), hm = m && LINE_KEY.code(m[2]);
    if (aw && hm) games.set(aw + '@' + hm, Number(r.starts) || 0);
  }
  (async () => { for (const [g, at] of games) { const [a, h] = g.split('@'); await nvPkGameAsk(a, h, at); } })().catch(() => {});
  let n = 0;
  for (const name of [...soon.keys()].sort((a, b) => soon.get(a) - soon.get(b))) if (nvPkLinesAsk(name)) n++;
  if (n) console.log('[pikkit-lines] reading ahead: ' + n + ' players of ' + soon.size + ' on the boards (one ask each ' + (NV_PK_BG_GAP / 1000).toFixed(1) + ' s)');
}
setTimeout(() => { nvPkLinesWarm(); setInterval(nvPkLinesWarm, 10 * 60000); }, 60000);
const NV_SHARP_KEY = require('crypto').randomBytes(24).toString('hex');
process.env.SHARP_PK_KEY = NV_SHARP_KEY;   // the scans' processes are started with this server's env
process.env.SHARP_PK_URL = 'http://127.0.0.1:' + PORT;
app.get('/api/internal/pikkit-lines', async (req, res) => {
  if (!nvSame(String(req.get('x-sharp-key') || ''), NV_SHARP_KEY)) return res.status(403).json({ error: 'not for outside use' });
  if (!nvLb().pikkit) return res.json({ off: true });
  const name = String(req.query.name || '').trim().slice(0, 80), k = nvNorm(name);
  if (!k) return res.status(400).json({ error: 'no name' });
  const wait = Math.max(0, Math.min(15000, Number(req.query.wait) || 0));
  const had = NV_PKL.get(k), usable = had && had.lines && Date.now() - had.at <= NV_PKL_OLD;
  if (nvPkLinesAsk(name, wait > 0 && !usable) && wait && !usable) {   // (a read up to NV_PKL_OLD old is used now, read again behind it)
    await new Promise(ok => { const t = setTimeout(ok, wait); NV_PKL_WAIT.set(k, (NV_PKL_WAIT.get(k) || []).concat(() => { clearTimeout(t); ok(); })); });
  }
  const e = NV_PKL.get(k);
  if (!e || !e.lines || Date.now() - e.at > NV_PKL_OLD) return res.json({ pending: !e || NV_PKL_Q.some(n => nvNorm(n) === k), why: e ? e.why || null : null });
  res.json({ at: e.at, lines: e.lines, names: e.names || {}, why: e.why || null });
});
// ---- NBA game lines through Pikkit (Max, 12-4: "We don't have to just use pinny now for FVs. We have Pikkit linked.
// And all the PMs"). The NBA Team board's game-line legs (a team total, the total, a spread, a moneyline) had Novig's
// book, else Pinnacle's, for their fair value. This reads the game's markets on Pikkit (GET /event/odds/{event}, the
// game found by /events/search on a team's nickname and its start), and every linked book's price on each of the
// most even lines of each market through its bet slip, as nvPkLinesRead does a player's: the Yes side of every line in
// one slip, the other side in another. A book with both sides is a two-way price; game_lines.py takes its vig out and
// averages the books. Keys, as game_lines.py names a line: "tt|DAL|108.5" (Yes the Over), "over||224.5" (the game
// total), "cover|SAS|8.5" (SAS wins by over 8.5: "SAS -8.5"; its other side "DAL +8.5"), "win|SAS|0". The first half's
// the same with h1 in front. Pikkit's NBA markets had not been read before this: what each pick was read as is in the
// probe (GET /api/nba/pikkit-game-probe?game=SAS@DAL), and a market it can't read is left out, not guessed.
// Pikkit's words for each line and every name a book has used for each team: the one key the scans read too
// (lineKey.js, .claude/skills/nba-sgp-fv/line_key.json).
const LINE_KEY = require('./lineKey');
const NV_NBA_NICK = LINE_KEY.NICK;   // code -> nickname: Pikkit's search
const NV_PKG = new Map();   // 'AWAY@HOME' -> { at, lines: { key: { book: [q Yes, q No] } }, names, why, event, picks }
const NV_PKG_RUN = new Map();   // 'AWAY@HOME' -> the read under way
async function nvPkGameRead(away, home, starts) {
  if (!nvLb().owner) return nvLbRun(nvLbGet('owner'), () => nvPkGameRead(away, home, starts));   // the boards' Pikkit prices: the owner's session
  const sid = nvLb().pikkit.sid, region = NV_PK_REGION || nvLb().pikkit.region || '';
  const when = e => { for (const k of ['start_time', 'starts_at', 'commence_time', 'start', 'date', 'scheduled', 'game_time', 'start_date']) { const v = e && e[k]; const ms = typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v); if (Number.isFinite(ms)) return ms; } return null; };
  const notes = [];
  let event = null;
  for (const t of [home, away]) {
    if (event) break;
    const q = NV_NBA_NICK[t] || t;
    const ev = await nvPikkitGet('/events/search', { q }, sid).catch(() => null);
    if (ev && (ev.status === 401 || ev.status === 403)) { const e = new Error('Pikkit refused the session: connect again'); e.code = 401; throw e; }
    const list = ev && ev.status === 200 ? (Array.isArray(ev.data) ? ev.data : ev.data && (ev.data.events || ev.data.data || ev.data.results)) : null;
    const hits = Array.isArray(list) ? list.filter(e => e && e._id) : [];
    // the game: its start within 6 hours of Novig's and, where its answer names them, both teams
    const both = e => { const w = JSON.stringify(e).toLowerCase(); return w.includes(NV_NBA_NICK[away]) && w.includes(NV_NBA_NICK[home]); };
    const near = e => starts && when(e) && Math.abs(when(e) - starts) < 6 * 3600 * 1000;
    const pick = hits.find(e => near(e) && both(e)) || hits.find(near) || null;
    notes.push('search "' + q + '": ' + (ev ? ev.status : 'no answer') + ', ' + hits.length + ' games' + (pick ? ', took ' + pick._id : '') + (hits.length && !pick ? ' (' + nvPkShape(hits[0]).slice(0, 200) + ')' : ''));
    if (pick) event = String(pick._id);
  }
  if (!event) return { why: 'Pikkit: no game found for ' + away + ' @ ' + home, notes };
  const e = await nvPikkitGet('/event/odds/' + encodeURIComponent(event), null, sid);
  if (e.status !== 200) return { why: 'Pikkit\'s odds on the game answered ' + e.status, event, notes };
  const { picks, skipped } = LINE_KEY.gamePicks(e.data, away, home);
  notes.push(picks.length + ' game-line picks read' + (picks.length ? '' : ' (' + nvPkShape(e.data).slice(0, 300) + ')'));
  // each line's two sides: Yes and No picks of one key (a moneyline's two teams: each the other's No)
  const byKey = {};
  for (const p of picks) {
    // a moneyline is one line, the home team's: its Yes the home pick, its No the away one (game_lines.py turns it round
    // for the away team), so no slip holds both
    if (p.key.startsWith('win|')) { if (p.key === `win|${home}|0`) { byKey[p.key] = { y: p, n: picks.find(x => x.id === p.other) }; } continue; }
    const k = byKey[p.key] || (byKey[p.key] = {});
    k[p.yes ? 'y' : 'n'] = k[p.yes ? 'y' : 'n'] || p;
  }
  // per market (kind and team), its most even lines first by Pikkit's own two prices; NV_PKG_LINES of each
  const groups = {};
  for (const [k, v] of Object.entries(byKey)) {
    if (!v.y || !v.n) continue;
    const a = nvPkOdds(v.y.odds), b = nvPkOdds(v.n.odds), g = k.split('|').slice(0, 2).join('|');
    (groups[g] || (groups[g] = [])).push({ k, v, gap: a > 1 && b > 1 ? Math.abs(1 / a - 1 / b) : 1 });
  }
  const picked = Object.values(groups).map(g => g.sort((x, y) => x.gap - y.gap).slice(0, g[0] && g[0].k.startsWith('win|') ? 1 : NV_PKG_LINES));
  const lines = {}, names = {};
  const deep = Math.max(0, ...picked.map(x => x.length));
  for (let j = 0; j < deep; j++) {
    for (const side of ['y', 'n']) {
      const want = picked.map(g => g[j]).filter(Boolean).map(x => ({ id: x.v[side].id, k: x.k }));
      if (!want.length) continue;
      const ids = [...new Set(want.map(w => w.id))].sort((a, b) => a.localeCompare(b));
      const bs = await nvPikkitPost('/betslip', { outcomes: ids.map(id => ({ outcome_id: id, selected: true })), region_code: region }, sid);
      if (bs.status === 401 || bs.status === 403) { const er = new Error('Pikkit refused the session: connect again'); er.code = 401; throw er; }
      const straight = bs.status === 200 && bs.data && Array.isArray(bs.data.straight) ? bs.data.straight : [];
      if (bs.status !== 200) notes.push('bet slip answered ' + bs.status);
      straight.forEach((st, i) => {
        const own = st && [st.outcome_id, st.parent_outcome_id, st.outcome && st.outcome._id, st.temp_data && st.temp_data.outcome_id].find(v => v != null && ids.includes(String(v)));
        const w = want.find(x => x.id === String(own != null ? own : ids[i]));
        if (!w || !Array.isArray(st.options)) return;
        for (const o of st.options) {
          const nmx = o.institution_name || o.name || (nvLb().pikkit.books || {})[o.institution_id];
          const bk = nvPkBook(nmx), x = nvPkOdds(o.odds);
          const moved = Array.isArray(o.adjustments) ? o.adjustments.length > 0 : !!o.adjustments;
          if (!nmx || !bk || !bk.key || moved || o.suspended || !(x > 1)) continue;
          const L = lines[w.k] || (lines[w.k] = {}), pair = L[bk.key] || (L[bk.key] = [null, null]);
          pair[side === 'y' ? 0 : 1] = Math.round(10000 / x) / 10000;
          names[bk.key] = bk.label;
        }
      });
    }
  }
  for (const k of Object.keys(lines)) {   // one side alone is no two-way price
    for (const b of Object.keys(lines[k])) if (!(lines[k][b][0] > 0 && lines[k][b][1] > 0)) delete lines[k][b];
    if (!Object.keys(lines[k]).length) delete lines[k];
  }
  // skipped: each market the key did not read as a board line, and its picks: a new wording shows up here (the probe)
  return { lines, names, event, notes, picks: picks.map(p => p.words).slice(0, 200), skipped };
}
const NV_PKG_LINES = Math.max(1, Math.min(4, Number(process.env.PIKKIT_GAME_LINES) || 3));   // lines of each market asked, the most even first
function nvPkGameAsk(away, home, starts) {
  const k = away + '@' + home, had = NV_PKG.get(k);
  if (had && Date.now() - (had.tried || had.at) < (had.lines ? NV_PKL_TTL : 10 * 60000)) return Promise.resolve(had);
  if (NV_PKG_RUN.has(k)) return NV_PKG_RUN.get(k);
  if (!nvLb().pikkit || (nvLb().down && nvLb().down.sid === nvLb().pikkit.sid)) return Promise.resolve(had || null);
  const run = NV_PK_ALS.run('bg', () => nvPkGameRead(away, home, starts)).catch(e => ({ why: (e.code === 401 ? '' : 'Pikkit could not be reached: ') + e.message })).then(r => {
    NV_PKG.set(k, r.lines ? Object.assign({ at: Date.now() }, r) : Object.assign({}, had && had.lines ? had : { lines: null }, { at: had && had.lines ? had.at : Date.now(), why: r.why, tried: Date.now(), notes: r.notes }));
    const n = Object.keys(r.lines || {}).length, bks = new Set(Object.values(r.lines || {}).flatMap(o => Object.keys(o).map(b => (r.names || {})[b] || b)));
    console.log('[pikkit-game] ' + k + ': ' + (n ? n + ' lines, ' + [...bks].join(' ') : 'no book prices' + (r.why ? ' (' + r.why + ')' : '')) + (r.notes ? ' · ' + r.notes.join(' · ').slice(0, 400) : ''));
    NV_PKG_RUN.delete(k);
    if (NV_PKG.size > 200) { const cut = Date.now() - 6 * 3600 * 1000; for (const [g, v] of NV_PKG) if ((v.tried || v.at) < cut) NV_PKG.delete(g); }
    return NV_PKG.get(k);
  });
  NV_PKG_RUN.set(k, run);
  return run;
}
// GET /api/internal/pikkit-game-lines?away=SAS&home=DAL&starts=<ms>&wait=<ms>: game_lines.py's ask (the scan's key).
app.get('/api/internal/pikkit-game-lines', async (req, res) => {
  if (!nvSame(String(req.get('x-sharp-key') || ''), NV_SHARP_KEY)) return res.status(403).json({ error: 'not for outside use' });
  if (!nvLb().pikkit) return res.json({ off: true });
  const away = LINE_KEY.code(String(req.query.away || '').slice(0, 5)), home = LINE_KEY.code(String(req.query.home || '').slice(0, 5));
  if (!away || !home) return res.status(400).json({ error: 'give ?away=&home= as NBA codes' });
  const wait = Math.max(0, Math.min(20000, Number(req.query.wait) || 0)), had = NV_PKG.get(away + '@' + home);
  const run = nvPkGameAsk(away, home, Number(req.query.starts) || 0);
  if (wait && !(had && had.lines && Date.now() - had.at <= NV_PKL_OLD)) await Promise.race([run, new Promise(ok => setTimeout(ok, wait))]);
  const e = NV_PKG.get(away + '@' + home);
  if (!e || !e.lines || Date.now() - e.at > NV_PKL_OLD) return res.json({ pending: NV_PKG_RUN.has(away + '@' + home), why: e ? e.why || null : null });
  res.json({ at: e.at, lines: e.lines, names: e.names || {}, event: e.event || null });
});
// GET /api/nba/pikkit-game-probe?game=SAS@DAL[&starts=<ms>]: reads the game from Pikkit now: the game found, every pick
// as read (its words => its key), each book's two-way price on the lines asked, or why there is nothing.
app.get('/api/nba/pikkit-game-probe', async (req, res) => {
  if (!(nvBetsAuth(req, res) && nvOwnerAuth(req, res))) return;   // (the boards' Pikkit prices: the owner's session)
  if (!nvLb().pikkit) return res.status(409).json({ error: 'Pikkit is not connected' });
  const [away, home] = String(req.query.game || '').split('@').map(x => LINE_KEY.code(x.trim()));
  if (!away || !home) return res.status(400).json({ error: 'give ?game=AWAY@HOME as NBA codes (SAS@DAL)' });
  // its start, from the boards' row of the game where there is one (Pikkit's search lists the teams' next games)
  let starts = Number(req.query.starts) || 0;
  if (!starts) for (const B of NV_BOARDS.values()) for (const r of (B.rows || new Map()).values()) if (!starts && r && r.player === away + ' @ ' + home && r.starts > Date.now()) starts = Number(r.starts);
  try { res.json(Object.assign({ game: away + ' @ ' + home, starts, region: NV_PK_REGION || nvLb().pikkit.region || '' }, await nvPkGameRead(away, home, starts))); }
  catch (e) { res.status(502).json({ error: e.message }); }
});
app.post('/api/nba/novig-requote', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const { league, wide, key } = req.body || {};
  nvSoonRes(req, res, 'rq|' + String(league || '') + '|' + String(key || ''));
  let acct = null;
  if (nvKalshi(league) && !(acct = nvKalshiAuth(req, res))) return;
  // A Ladder row is behind the Kalshi passcode, and its refresh asks Kalshi too.
  const kalshi = NV_LADDERS.includes(league);
  if (kalshi && !(acct = nvKalshiAuth(req, res))) return;
  const all = nvCheck(req, 'kalshi', true).ok || nvCheck(req, 'kalshi', true, 'X-Kalshi-Peek').ok;   // (quiet: this request was let in above)
  nvRequote(league, wide, key, (why, row, code) => why ? res.status(code).json({ error: why }) : res.json({ row: nvServe(league, row, all), now: Date.now() }), kalshi, acct);
});

// POST /api/nba/books-fetch { league, wide, key } — the opened row's "Fetch all 4 books" (Max, 12-2: if I hit a
// fetch button, it updates all 4). The slip is priced again on its own board, as its ↻ does (today's leg prices
// and that book's new answer), then asked of the other books for the same legs (scan_books.py): Novig's keyless
// quote, a Kalshi and a Polymarket request for quote, ProphetX's public price. Each answer, or the reason there is
// none, is kept with the slip (nvBookPut) and shows on every tab that lists it. Needs the Kalshi passcode: three
// of the four are asked with the owner's keys. Nothing is bought. One slip at a time.
const NV_BOOKS_PY = path.join(__dirname, '.claude', 'skills', 'nba-sgp-fv', 'scan_books.py');
let NV_BFETCH = null;   // the slip being fetched: league + '|' + key
// A second press on the slip being fetched waits for that fetch's answer (Max, 12-5: "When I hit fetch PM, takes a time.
// Often doesn't work."): the phone had given up on the first request while the server went on, and the press again
// was refused "another slip's books are being fetched".
const NV_BJOIN = [];
// One slip's Fetch PM: priced again on its own board while the other three books are asked (reply(code, body)). The
// opened row's button, and the Compare tab's rescans (nvRescan).
function nvBooksFetch(league, wide, key, reply, acct, hold) {
  // (a price-only ask: the group's pooled keys, nvPriceEnv; Polymarket left out only when nobody has a Polymarket key)
  const PE = nvPriceEnv(acct), env = PE && PE.env;
  if (!env) return reply(409, { error: 'no key of the group can be read: add one again on the Group page' });
  const noPoly = KA.count() > 0 && !PE.p;
  const book = NV_LEAGUES.concat('nba').includes(league) ? nvBook4(league) : null;
  const B = NV_BOARDS.get(`${league}:${wide ? 1 : 0}`), row0 = B && B.rows.get(String(key));
  if (!book || !row0) return reply(404, { error: 'that slip is no longer on the board' });
  if (row0.starts && row0.starts <= Date.now()) return reply(409, { error: 'the game has started' });
  const id = league + '|' + String(key);
  if (NV_BFETCH === id) return void NV_BJOIN.push(reply);
  if (NV_BFETCH) return reply(429, { error: 'another slip\'s books are being fetched' });
  NV_BFETCH = id;
  const ladder = NV_LADDERS.includes(league);
  const noOwn = !!NV_OWN_SCRIPT[league] && !nvKalshi(league) && !nvPx(league);   // a board with no ↻ of its own (DK's, off every tab): its book is asked with the others
  const own = cb => (noOwn || (noPoly && book === 'polymarket') ? cb(noOwn ? null : 'nobody in the group has added a Polymarket key')
    : nvRequote(league, wide, key, why => cb(why || null), ladder, acct));
  // The slip's own ↻ and the other books at once (Max, 12-5: "takes a time"): one after the other, a Kalshi slip waited
  // on Kalshi's request for quote before Novig, Polymarket and ProphetX were even asked. The others are asked on the
  // row's legs, which a ↻ does not change. A Ladder row still goes one after the other: its ↻ asks Kalshi, and Kalshi
  // is asked again only if that found no price.
  let ownWhy = null, done = false, timer = null;
  // hold: the scans make way first (nvHold), and the Fetch PM starts NV_HOLD_MS later
  const pause = hold ? new Promise(ok => { nvHold(true); console.log(`[hold] the scans wait for a Fetch PM (${league} ${key})`); setTimeout(ok, NV_HOLD_MS); }) : Promise.resolve();
  const ownDone = pause.then(() => new Promise(ok => own(w => { ownWhy = w; ok(); })));
  const procs = [];
  const finish = (code, body) => {
    if (done) return;
    done = true; NV_BFETCH = null; clearTimeout(timer); procs.forEach(p => { try { p.kill(); } catch (_) {} });
    if (hold) nvHold(false);
    const more = NV_BJOIN.splice(0);
    reply(code, body);
    more.forEach(f => f(code, body));
  };
  const books = row => {
    // a Ladder row's ↻ has just asked Kalshi for it
    const ask = NV_BOOKS4.filter(b => (b !== book || noOwn) && !(ladder && b === 'kalshi' && !ownWhy) && !(noPoly && b === 'polymarket'));
    // The same slip on another book's board (Max, 12-3: a Novig NFL row's Kalshi and Polymarket "—", the slip
    // bought on Polymarket at 3.66x): that board's row carries the book's own markets, and the book is asked by
    // them. The others by the row's own legs (scan_books: Novig's ids, else one player's NBA props by name).
    const sig = nvSlipSig(row), alt = {};
    if (sig) for (const [k, Bx] of NV_BOARDS) {
      const lg = k.split(':')[0], bk = NV_LEAGUES.concat('nba').includes(lg) ? nvBook4(lg) : null;
      if (!bk || bk === book || !ask.includes(bk)) continue;
      for (const x of Bx.rows.values()) if (Array.isArray(x.legs) && x.legs.length && !(x.starts && x.starts <= Date.now()) && nvSlipSig(x) === sig && (!alt[bk] || (x.at || 0) > (alt[bk].row.at || 0))) alt[bk] = { league: lg, row: x };
    }
    // (a board lists only its last scan's slips: else the row an open bet on that book was made on, its markets the same)
    if (sig) for (const b of Object.values(nvLbFor(acct).ledger)) {
      const bk = b && b.book, x = b && b.row;
      if (!bk || bk === book || alt[bk] || !ask.includes(bk) || b.res || !x || !Array.isArray(x.legs) || !x.legs.length || x.book !== bk || (x.starts && x.starts <= Date.now()) || nvSlipSig(x) !== sig) continue;
      alt[bk] = { league: String(b.board || ''), row: x };
    }
    const run = input => new Promise(ok => {
      let out = '', err = '', proc;
      try { proc = require('child_process').spawn(PYTHON, [NV_BOOKS_PY], { stdio: ['pipe', 'pipe', 'pipe'], env }); }
      catch (e) { return ok({ err: 'could not start: ' + e.message }); }
      procs.push(proc);
      proc.stdout.on('data', c => { out += c; });
      proc.stderr.on('data', c => { err = (err + c).slice(-2000); });
      proc.on('error', e => ok({ err: 'could not start: ' + e.message }));
      proc.on('close', () => { let r = null; try { r = JSON.parse(out.trim().split('\n').pop()); } catch (_) { /* not JSON */ } ok(r && r.books ? { r } : { err: err.trim().split('\n').pop() || 'no answer' }); });
      proc.stdin.on('error', () => {});
      proc.stdin.end(JSON.stringify(input));
    });
    timer = setTimeout(() => finish(504, { error: 'the books did not answer' }), 100 * 1000);
    const rest = ask.filter(b => !alt[b]);
    return Promise.all([rest.length ? run({ row, book, league: NV_PY_LEAGUE(league), ask: rest }) : Promise.resolve({ r: { books: {} } })]
      .concat(Object.entries(alt).map(([b, a]) => run({ row: a.row, book: b, league: NV_PY_LEAGUE(a.league), ask: [b] }).then(o => {
        // (asked on its own board's row: what it said, or why not, is this book's answer)
        if (o.r && o.r.books && o.r.books[b] && o.r.books[b].x > 1) o.r.books[b].via = a.league;
        return o;
      })))).then(outs => ({ outs, ask, alt, rest, sig }));
  };
  (ladder ? ownDone.then(() => books(B.rows.get(String(key)) || row0)) : Promise.all([pause.then(() => books(row0)), ownDone]).then(([o]) => o))
    .then(({ outs, ask, alt, rest, sig }) => {
      if (done) return;
      const row = B.rows.get(String(key)) || row0;   // (the row its ↻ has just priced)
      const first = outs[0];
      if (!first.r && !Object.keys(alt).length) return finish(502, { error: first.err });
      const r = { books: Object.assign({}, ...outs.map(o => (o.r && o.r.books) || {})) };
      for (const b of rest) if (!r.books[b] && first.err) r.books[b] = { why: first.err.slice(0, 200), at: Date.now() / 1000, soft: true, again: true };
      console.log('[books] ' + league + ' ' + String(row.player || '') + ' · ' + String(row.label || '') + ' (sig ' + (sig || 'none') + '): ' +
        ask.map(b => b + (alt[b] ? ' via ' + alt[b].league : '') + ' = ' + (r.books[b] ? (r.books[b].x > 1 ? r.books[b].x.toFixed(2) + 'x' : String(r.books[b].why || 'no price')) : 'no answer')).join(' | '));
      const sigs = nvSigs(league, row);
      if (noOwn && r.books[book] && !(r.books[book].x > 1)) ownWhy = String(r.books[book].why || 'no price').slice(0, 200);
      for (const b of NV_BOOKS4) {
        const e = r.books[b];
        if (!e) continue;
        const at = Math.round((e.at || Date.now() / 1000) * 1000);
        nvBookPut(sigs, b, Object.assign({ at, starts: row.starts || 0, league, key: row.key }, e.x > 1 ? { x: e.x, ids: e.ids, combo: e.combo, url: e.url } : Object.assign({ why: String(e.why || 'no price').slice(0, 200) }, e.again ? { again: true } : {})), !!e.soft);
        if (b === book && e.x > 1 && row.j > 0 && row.j < 1) {   // its own book, on a board with no ↻: the row's price and EV at the fair value it has
          const j = row.j, x = e.x, qk = Math.max(0, (j * (x - 1) - (1 - j)) / (x - 1)) * 25;
          Object.assign(row, { slip_x: x, ev: j * x - 1, qk, wager: qk * 250, at: at / 1000 });
          nvSaveBoards();
        }
      }
      if (book !== 'polymarket') nvPolyAdopt(league, row, r.books.polymarket);
      // a slip with no signature (a leg Novig has no id for, on a slip that is not one player's props) keeps nothing: the answer still shows now
      const served = Object.assign({}, nvServe(league, row, true));
      if (!sigs.length) served.books = Object.fromEntries(Object.entries(r.books).map(([b, e]) => [b, { x: e.x, why: e.why, again: e.again || undefined, at: Math.round((e.at || 0) * 1000), ids: e.ids, combo: e.combo, url: e.url }]).filter(([b]) => b !== book));
      finish(200, { row: served, own: ownWhy, asked: ask, now: Date.now() });
    }).catch(e => finish(500, { error: 'the fetch stopped: ' + String((e && e.message) || e).slice(0, 160) }));
}
// A Polymarket price asked off another book's NBA slip (Fetch PM on a Novig, Kalshi or ProphetX row), put on the
// Polymarket NBA board as a row of its own, so Compare's Bet button can buy it (Max, 12-5: "Don't see a way to bet with
// poly either on that SGP ... doesn't let me bet through site"). The Bet button needs a row on a Polymarket board: before
// this only a slip that board's own pass had found could be bought. The row is the asking row with Polymarket's
// markets for its legs (scan_books.on_polymarket's legs), at the price just asked. Only what scan_polymarket's Bet
// re-reads the same way as its own NBA rows: one player's props, every leg an Over (its NBA re-read has no Under), two
// legs with their r or three with their three r's, and a fair value. The Bet still reads every leg again and buys only
// at the price shown or better and above fair (scan_polymarket.place). The board's next pass that runs to its end takes
// it off unless it finds the slip itself.
function nvPolyAdopt(league, row, e) {
  if (!e || !(e.x > 1) || e.via || !Array.isArray(e.legs) || nvPoly(league) || NV_PY_LEAGUE(league) !== 'nba' || !row) return;
  const legs = row.legs || [], n = legs.length, j = row.j;
  if (e.legs.length !== n || !e.legs.every(L => L && typeof L.id === 'string' && L.id && !L.sell)) return;
  if (['mates', 'mate', 'game'].includes(row.kind) || String(row.player || '').includes(' + ') || !(j > 0 && j < 1)) return;
  if (!legs.every(L => NV_XPROPS.has(L.stat) && Number.isFinite(L.line) && nvLegSide(L) !== 'under')) return;
  if (n === 2 ? !Number.isFinite(row.r) : !(n === 3 && Array.isArray(row.rs) && row.rs.length === 3)) return;
  const board = NV_BEST.nba.polymarket, B = nvBoard(`${board}:0`), own = nvBook4(league);
  const key = 'pm:' + e.legs.map(L => L.id).join(','), had = B.rows.get(key);
  const at = (e.at || Date.now() / 1000);
  if (had && !had.adopted) return;   // the board's own pass has this slip: its row is the one bought
  const x = e.x, qk = Math.max(0, (j * (x - 1) - (1 - j)) / (x - 1)) * 25;
  const pm = Object.assign({}, row, {
    key, type: 'row', book: 'polymarket', adopted: league,
    legs: legs.map((L, i) => Object.assign({}, L, { id: e.legs[i].id, sell: false, nv: own === 'novig' ? L.id : L.nv })),
    slip_x: x, ev: j * x - 1, qk, wager: qk * 250, at, url: e.url || null, fair_x: 1 / j,
    novig_x: own === 'novig' ? row.slip_x : row.novig_x });
  for (const k of ['combo', 'kalshi_x', 'kalshi_ev', 'kalshi_qk', 'kalshi_why', 'kalshi_url', 'kalshi_at', 'quote']) delete pm[k];
  B.rows.set(key, pm);
  nvSaveBoards();
}
app.post('/api/nba/books-fetch', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const k0 = nvCheck(req, 'kalshi'), kc = k0.ok ? k0 : nvCheck(req, 'kalshi', false, 'X-Kalshi-Peek');
  if (!kc.ok) return nvDeny(res, kc);
  const { league, wide, key } = req.body || {};
  nvBooksFetch(league, wide, key, nvReplySoon(req, res, 'pm'), kc.acct || KA.owner, true);
});

// The Compare tab's rescans (Max, 12-3: "Add a rescan top 10 button. And a rescan player button"): slips queued here and
// fetched one after another as Fetch PM does each (nvBooksFetch), so a run goes on with the phone locked. A second rescan
// while one runs is added to its end; slips already queued are not asked twice. /api/nba/best shows its progress.
let NV_RESCAN = null;   // { label, items: [{ league, key, who }], i, ok, fail, why: [], started, done, cur }
const NV_RESCAN_MAX = 40;
function nvRescanState() {
  const R = NV_RESCAN;
  if (!R || (R.done && Date.now() - R.done > 10 * 60000)) return null;
  return { label: R.label, total: R.items.length, i: R.i, ok: R.ok, fail: R.fail, why: R.why.slice(-3), started: R.started, done: R.done || null,
           cur: R.cur ? R.cur.league + '|' + R.cur.key : null, cwho: R.cur ? R.cur.who : null,
           by: KA.count() && R.acct ? KA.nameOf(R.acct.id) : null,
           queued: R.done ? [] : R.items.slice(R.i + (R.cur ? 1 : 0)).map(it => it.league + '|' + it.key) };
}
function nvRescanNext() {
  const R = NV_RESCAN;
  if (!R || R.done) return;
  if (R.stop || R.i >= R.items.length) { R.done = Date.now(); R.cur = null; console.log(`[rescan] ${R.label}: ${R.ok} fetched, ${R.fail} not${R.stop ? ' (stopped)' : ''}`); return; }
  if (NV_BFETCH) { R.cur = null; return setTimeout(nvRescanNext, 2000); }   // an opened slip's Fetch PM goes first
  const it = R.items[R.i];
  R.cur = it;
  nvBooksFetch(it.league, false, it.key, (code, out) => {
    if (code === 200) R.ok++;
    else { R.fail++; R.why.push(`${it.who || it.key}: ${(out && out.error) || 'error ' + code}`); }
    R.i++; R.cur = null;
    setTimeout(nvRescanNext, 300);
  }, it.acct || R.acct);
}
// POST /api/nba/rescan { items: [{ league, key, who }], label } queues slips; { stop: true } ends the run after the slip
// being fetched. The same passcodes as Fetch PM.
app.post('/api/nba/rescan', (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const k0 = nvCheck(req, 'kalshi'), kc = k0.ok ? k0 : nvCheck(req, 'kalshi', false, 'X-Kalshi-Peek');
  if (!kc.ok) return nvDeny(res, kc);
  const b = req.body || {}, acct = kc.acct || KA.owner;
  // (each slip is asked on the keys of whoever queued it; a stop, by whoever started the run or the owner)
  if (b.stop) {
    if (NV_RESCAN && !NV_RESCAN.done && (!KA.count() || acct.owner || (NV_RESCAN.acct || KA.owner).id === acct.id)) NV_RESCAN.stop = true;
    return res.json({ rescan: nvRescanState() });
  }
  const okLeague = NV_LEAGUES.concat('nba');
  const items = (Array.isArray(b.items) ? b.items : []).map(it => ({ league: String((it && it.league) || ''), key: String((it && it.key) || '').slice(0, 300),
    who: String((it && it.who) || '').slice(0, 60), acct })).filter(it => okLeague.includes(it.league) && it.key);
  if (!items.length) return res.status(400).json({ error: 'no slips to rescan' });
  const label = String(b.label || 'rescan').slice(0, 60);
  const R = NV_RESCAN && !NV_RESCAN.done ? NV_RESCAN : null;
  if (R) {
    const have = new Set(R.items.slice(R.i).map(it => it.league + '|' + it.key));
    const more = items.filter(it => !have.has(it.league + '|' + it.key)).slice(0, Math.max(0, NV_RESCAN_MAX - (R.items.length - R.i)));
    R.items.push(...more);
    if (more.length) R.label = R.label === label ? label : R.label + ' + ' + label;
    return res.json({ rescan: nvRescanState(), added: more.length });
  }
  const seen = new Set();
  NV_RESCAN = { label, items: items.filter(it => { const k = it.league + '|' + it.key; return seen.has(k) ? false : seen.add(k); }).slice(0, NV_RESCAN_MAX),
                i: 0, ok: 0, fail: 0, why: [], started: Date.now(), done: 0, cur: null, acct };
  console.log(`[rescan] ${label}: ${NV_RESCAN.items.length} slips`);
  nvRescanNext();
  res.json({ rescan: nvRescanState(), added: NV_RESCAN.items.length });
});



// POST /api/nba/novig-push { league, wide, key } — the Discord button on a slip (Max, 11-30: a "push to
// Discord" button on Novig and Kalshi). The row as the board has it now goes to the alerts' channel as one
// message, whatever its EV and whether or not alerts are on. Nothing is priced and nothing is bet. A Kalshi
// or Ladder row needs the Kalshi passcode too, as everything else on those boards does. The message names
// the row's game on every board (Max, 12-2: the bot that grades the channel could not tell which game).
app.post('/api/nba/novig-push', async (req, res) => {
  if (!nvBetsAuth(req, res)) return;
  const { league, wide, key } = req.body || {};
  if ((nvKalshi(league) || nvKGated(league)) && !nvKalshiAuth(req, res)) return;
  const B = NV_BOARDS.get(`${league}:${wide ? 1 : 0}`), row = B && B.rows.get(String(key));
  if (!row) return res.status(404).json({ error: 'not on the board now' });
  // book: another of the four's price for the same slip (the Compare tab's best; Max, 12-3: "needs to pick the right
  // book and odds"): its last price, with what its link needs, and the EV and quarter Kelly at that price
  let post = nvFlag(league, row);
  const bk = (req.body || {}).book;
  if (bk && NV_BOOKS4.includes(bk) && bk !== nvBook4(league)) {
    const e = nvBooksOf(league, row, true)[bk], p = row.j > 0 && row.j < 1 ? row.j : row.fair_x > 1 ? 1 / row.fair_x : null;
    if (!e || !(e.x > 1) || !p) return res.status(409).json({ error: `no ${bk} price for this slip to post` });
    const ids = Array.isArray(e.ids) && e.ids.length === (row.legs || []).length ? e.ids : null;
    post = Object.assign({}, post, { book: bk, slip_x: e.x, ev: p * e.x - 1, qk: Math.max(0, (p * (e.x - 1) - (1 - p)) / (e.x - 1)) * 25,
      combo: e.combo, url: e.url, at: e.at / 1000, legs: ids ? row.legs.map((L, i) => Object.assign({}, L, { id: ids[i] })) : row.legs });
  }
  try {
    res.json(await NV_ALERTS.push(league, post, await nvGameNameNow(league, row)));
  } catch (e) { res.status(502).json({ error: e.message }); }
});

// ProphetX relay (temporary, 12-2): the read-only event and market lists of ProphetX's Trading API, asked with
// PROPHETX_ACCESS_KEY / PROPHETX_SECRET_KEY, for building the ProphetX board. GET only; four paths; behind a
// passcode kept off the repo (its SHA-256 is below). No balance, order or parlay call is reachable from here.
const PX_BASE = 'https://cash.api.prophetx.co/partner';
const PX_RELAY_HASH = '19ba7dfa0e336e452d759906f516c1838f20adc5f95cda538dcf1fcfef22d225';
const PX_PATHS = /^\/(mm\/get_tournaments|mm\/get_sport_events|v4\/mm\/get_markets|v4\/mm\/get_multiple_markets)$/;
let PX_SESSION = null;   // { token, until }
async function pxToken() {
  if (PX_SESSION && Date.now() < PX_SESSION.until) return PX_SESSION.token;
  const r = await fetch(PX_BASE + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ access_key: process.env.PROPHETX_ACCESS_KEY, secret_key: process.env.PROPHETX_SECRET_KEY }) });
  const j = await r.json().catch(() => ({}));
  const token = j && j.data && j.data.access_token;
  if (!token) throw new Error('ProphetX login failed (' + r.status + '): ' + JSON.stringify(j).slice(0, 200));
  PX_SESSION = { token, until: Date.now() + 8 * 60 * 1000 };
  return token;
}
app.get('/api/px/relay', async (req, res) => {
  const given = require('crypto').createHash('sha256').update(String(req.get('x-px-relay') || '')).digest('hex');
  if (given !== PX_RELAY_HASH) return res.status(404).end();
  const p = String(req.query.path || '');
  if (!PX_PATHS.test(p)) return res.status(400).json({ error: 'path not allowed' });
  if (!process.env.PROPHETX_ACCESS_KEY || !process.env.PROPHETX_SECRET_KEY) return res.status(503).json({ error: 'ProphetX keys not set' });
  try {
    const q = new URLSearchParams(); for (const [k, v] of Object.entries(req.query)) if (k !== 'path') q.set(k, String(v));
    const r = await fetch(PX_BASE + p + (String(q) ? '?' + q : ''), { headers: { Authorization: 'Bearer ' + await pxToken() } });
    if (r.status === 401) PX_SESSION = null;
    res.status(r.status).type('application/json').send(await r.text());
  } catch (e) { res.status(502).json({ error: String(e.message || e) }); }
});

app.get('/healthz', (_req, res) => res.send('ok'));

app.listen(PORT, '0.0.0.0', () => console.log('Listening on 0.0.0.0:' + PORT));
