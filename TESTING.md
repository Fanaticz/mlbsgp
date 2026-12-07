# Tomorrow's smoke test

Run through this once tomorrow's slate loads. Stop and investigate at the first step that doesn't match the expected output.

## Regression guards (run any time the NBA EV pipeline is touched)

These two standalone scripts are load-bearing. Do NOT delete them. They
exist because past bugs are cheaper to catch at commit time than after a
deploy.

```bash
# Verify buildCandidate uses fv_corr_prob for EV% (not p_joint).
# Fixed in a5b5442. Expected final line: "VERDICT: CORRECT — EV uses fv_corr_prob"
node scripts/nba_ev_formula_check.js

# The one key every book's NBA game-line wording is matched on (line_key.json, lineKey.js, game_lines.py).
# Expected final lines: "ALL LINE KEY CHECKS PASS" and "PASS"
python3 scripts/line_key_check.py
node scripts/line_key_check.js

# NHL teammates: tonight's lines off Daily Faceoff (nhl_tonight.py), the Kalshi / ProphetX NHL boards dropping a
# pair that is apart tonight (scan_kalshi.nhl_candidates), the r moved to tonight's share of ice time together
# (scan.nhl_share_r), and the shift charts' shares (nhl_fetch_correlations.py). No network. Expected final line: "PASS"
python3 scripts/nhl_tonight_check.py

# Compare's NHL cards per line (best.html setLines): the pairs on one line tonight (the slip's nhl_line) are one card and share
# 1.25x the largest QK. Chromium (pre-installed Playwright), stand-in boards, no server, no network.
# Expected final line: "ALL COMPARE LINE CAP CHECKS PASS"
node scripts/compare_line_cap_check.js

# One fair value a leg (legFair.js, 12-5): every board's newest read of a leg (props by player, game lines by Novig's
# outcome id), slips repriced at it, nothing held. Unit check, the server end to end (stand-in scripts, two saved NFL
# boards: Max's Isaiah Likely case), and the Python leg rules: one rule on every board and phase, Novig + Kalshi +
# Polymarket pooled by depth (scan.two_books, live_books.py), ProphetX's own book never pricing. No network.
# Expected final lines: "leg_fair_check: ... PASS", "ALL LEG FAIR E2E CHECKS PASS", "leg_fair_check.py: ... PASS"
node scripts/leg_fair_check.js
node scripts/leg_fair_e2e.js
python3 scripts/leg_fair_check.py

# The live books (12-5, docs/live_books_plan.md): Kalshi's and Polymarket's websockets against fakes on this machine
# (keys made at run time), and every leg priced again every minute (leg_refresh.py; the server end to end with a
# stand-in for it). No network.
# Expected final lines: "ALL KALSHI LIVE CHECKS PASS", "ALL POLY LIVE CHECKS PASS", "ALL LEG REFRESH CHECKS PASS",
# "ALL LEG REFRESH E2E CHECKS PASS"
python3 scripts/kalshi_live_check.py
python3 scripts/poly_live_check.py
python3 scripts/leg_refresh_check.py
node scripts/leg_refresh_e2e.js

# Fetch PM and the other slow buttons (server.js nvBooksFetch, nvSoonRes, /api/nba/bet-late): the slip's own ↻ and the
# other books asked at once, a slow fetch answered "pending" and ended on the board's read (late), a press again on the
# same slip joining the running fetch, the ↻ pending, a Bet's ticket read back once (one bet placed), My bets with soon.
# A real server, the Python stand-in, no network. Expected final line: "ALL FETCH PM CHECKS PASS"
node scripts/fetch_pm_check.js

# The Synth tab (synth.js, server.js /api/nba/synth and /api/nba/synth-fetch, public/synth.html): Max's +400 and +200
# making -114, the stakes that pay the same, which slips pair, and a real server's half pair on the NFL boards made whole
# by its Fetch (both pieces sent to scan_books.py by name). The Python stand-in, no network.
# Expected final line: "ALL SYNTH CHECKS PASS"
node scripts/synth_check.js

# A book that has the legs but turns the ask away (scan_books.py Busy: Polymarket's 429, ProphetX's refusal): asked again
# up to twice, then soft and marked "again" (the pages say "busy"). Stand-ins for the books' asks, no network.
# Expected final line: "ALL BOOKS BUSY CHECKS PASS"
python3 scripts/books_busy_check.py

# The scans make way for a pressed Fetch PM (hold.py): no file or no name, no wait; a time ahead, a wait until then;
# the file taken away, the wait ends; novig.gate waits for it too. No network, no key.
# Expected final line: "ALL SCAN HOLD CHECKS PASS"
python3 scripts/scan_hold_check.py

# Polymarket's week of new combos (scan_polymarket CAP, kept_back, WEEK_FULL, pause): Auto-scan's passes keep the last 200
# for Fetch PM; a 429 on a new combo is the week's limit, and the scans make no new one until Monday. Also ProphetX's 400 words in Fetch PM's reason. No network.
# Expected final line: "ALL POLY WEEK CHECKS PASS"
python3 scripts/poly_week_check.py

# The NFL 1Q / 1H board (scan_kalshi.nflq1_candidates, on Kalshi's and Polymarket's markets): 1Q and 1H winner, spread
# and totals, a team's 1H points and the team to score first, paired at each pair's r from the data file; the line
# nearest even money, a No leg for the other side and an Under, a wide book left out, each leg off both exchanges'
# books, the refresh. Made-up markets, no network. (scripts/nfl_q1_td_correlations.py rewrites public/data/nfl_q1_td.json.)
# Expected final line: "ALL NFL Q1 CHECKS PASS"
python3 scripts/nfl_q1_check.py

# A QB's passing TDs with the other team's QB's attempts (scan.STACK_VERSUS, scan_kalshi.nfl_candidates): the data
# file's r, Over + Over and Under + Under, the other team's starter only, the order a capped pass asks them in.
# Made-up players, no network. Expected final line: "ALL NFL VERSUS CHECKS PASS"
python3 scripts/nfl_versus_check.py

# The NFL builds of 12-7 on Compare: a QB-vs-QB slip on Novig and Kalshi, a 1Q / 1H slip on Kalshi and Polymarket,
# each one line with both books' prices. A real server.js, no network. Expected final line: "ALL NFL COMPARE CHECKS PASS"
node scripts/nfl_compare_e2e.js

# The paper account's rules, grading and routes (paperTrade.js, server.js /api/paper). PAPER_PG=postgres://...
# adds its tables (scanDb.js paper_*): it makes and drops a database of its own there.
# Expected final line: "ALL PAPER CHECKS PASS"
node scripts/paper_check.js

# The box scores' reading of a QB stack's QB leg and of a "1H" spread (boxScores.js got()). No network.
# Expected final line: "ALL BOX STACK CHECKS PASS"
node scripts/box_stack_check.js

# The Pikkit sync's turn on Pikkit's budget, and the sync on its own (server.js nvPkPace, nvPikkitSyncAll): the
# Novig and ProphetX results come only from it. Expected final line: "PIKKIT SYNC CHECKS PASS"
node scripts/pikkit_sync_check.js

# Verify null-EV candidates sort/filter/paginate correctly. Locked in
# by Phase 3 rider 1. Expected final line: "ALL NULL-EV GUARDS PASS"
node scripts/nba_null_ev_sort_check.js

# NBA OCR normalizer + market table + groupNbaPlayers. Landed in
# Phase 4 Edit 4. Expected final line: "ALL NBA OCR NORMALIZE TESTS PASS"
node scripts/nba_ocr_normalize_tests.js

# NBA DK market matcher + (player, prop, side, line) → selection ID.
# Landed with the DK pricing wire-up. Expected final line:
# "ALL NBA DK MATCH TESTS PASS"
python3 scripts/nba_dk_match_tests.py

# MLB FV-only fallback (screenshot mode): combo legality (cross-stat
# always legal, same-stat only via combo_spec whitelist), per-pitcher
# enumeration, null-dkDecimal FV math, low→high FV odds sort.
# Expected final line: "All FV-fallback smoke checks passed."
node scripts/smoke_fv_fallback.js

# DK retry layer: a TLS profile the egress resets (curl 35) is retired and
# skipped without burning the attempt budget; timeouts stay transient.
# Landed 2026-09-03. Expected final line:
# "ALL TLS ROTATION SMOKE CHECKS PASSED"
python3 scripts/smoke_dk_tls_rotation.py

# calculateBets circuit breaker: consecutive-403 trip, streak reset on any
# success (rate-limited != blocked), no-POST-once-tripped, and the sweep
# reporting pricing_blocked instead of deadline. Landed 2026-09-03.
# Expected final line: "ALL PRICE BREAKER SMOKE CHECKS PASSED"
python3 scripts/smoke_dk_price_breaker.py

# Sticky DK_PROXY session shared by curl_cffi and the browser cookie mint
# across subprocesses ({session} substitution, state-dir reuse, TTL,
# credential-free diag), browser proxy kwarg, engine selection, and the mint
# itself against a fake driver (proxy at launch, UA rewrite, second-page hop,
# disk cache keyed to the exit, failure → warmup fallback). Landed 2026-09-16.
# Expected final line: "ALL PROXY/MINT SMOKE CHECKS PASSED"
python3 scripts/smoke_dk_proxy_mint.py

# Soccer SGP: league registry + club aliases + BTTS/Total leg resolution,
# then the one-button sweep's aggregation and DK-down/DK-blocked degradation.
# Expected final lines: "ALL SMOKE CHECKS PASSED" and
# "ALL SWEEP SMOKE CHECKS PASSED"
python3 scripts/smoke_soccer_epl.py
python3 scripts/smoke_soccer_sweep.py
```

Neither needs jsdom or a running server — both eval the NBA module in a
stub-DOM context and exercise the pure math/sort/filter paths.

## 0. Boot

```bash
npm install            # only if not already done
npm start              # node server.js on :3000 (or $PORT)
```

Open `http://localhost:3000/` (or your deployed URL).

## 1. Upload + OCR

- Drag-and-drop or paste a fresh FV sheet screenshot onto the +EV Finder.
- Open DevTools → Network tab **before** the fetch fires.

### Verify `/api/extract` response

- Expand the response body. Every `rows[]` entry should include a `books_count` field (integer, usually 2–10).
- If any row is missing `books_count` or has it as `null`: the Vision prompt is dropping the field on that row. Note which rows; the collapse will fall back to L-only tiebreak for those pitchers, still correct but less robust.

## 2. Blocking-visible dedup check (no DEBUG needed)

- Find a pitcher with a known duplicate row pair in the sheet — e.g. any pitcher whose ER line or Outs line appears on two L values.
- Before the fix: that pitcher's SGP cards for the duplicated combo showed up 2× or 4×.
- After the fix: should show exactly 1 card per unique `(leg1, leg2)` combo.
- **Wacha-style test**: if your sheet has a pitcher with 2 ER rows × 2 Outs rows, they should collapse to 1 card, not 4.

## 3. Turn on DEBUG for the collapse log

Edit `public/index.html` line 237:
```js
var DEBUG=false;  →  var DEBUG=true;
```

For the server-side `[collapse]` log, relaunch with `DEBUG=true npm start`.

Reload the page, re-upload the sheet. In the server console, expect lines like:
```
[collapse] Michael Wacha|Over 2.5 Earned Runs — 2 rows → winner L=7 books=5 avg_fv=129; dropped: L=19 books=3 avg_fv=153
```

- No `[collapse]` output on a sheet with no duplicates is fine — means your sheet is clean.
- Any `[collapse]` line with a losing row whose `books_count` equals the winner's → tiebreak fell through to L (newer row won). That's the intended fallback.

## 4. Leg ordering consistency

Pick any 2-leg SGP card. Reload the page. The leg order should be stable across reloads (e.g. always "Over 2.5 ER × Over 17.5 Outs", never flipped to "Outs × ER"). Alphabetical stat category: BB < ER < H < OUTS < SO.

## 5. Top-5 EV sanity check

- With mode toggle on `BLENDED`:
  - A veteran with `n_eff ≥ 20` (check the pitcher page's "STARTS · EFF N" display) should show an EV that lands between their PLAYER and GLOBAL toggle values.
  - A pitcher with `n_eff < 5` should show `(blended → global)` on the EV card label and a tooltip saying `0% player / 100% global`.
- Click the three-mode toggle and verify the EV numbers change as expected: PLAYER uses raw pitcher r, GLOBAL uses league baseline, BLENDED sits between for medium-sample pitchers.

## 6. Close out

Flip `DEBUG` back to `false` in `public/index.html`. If you relaunched the server with `DEBUG=true`, restart it plain (`npm start`).

```bash
git diff public/index.html     # confirm DEBUG is back to false
git add -p                     # if you want to commit the flip, or nothing if it was never true
```

Commit only if DEBUG was left true or if you want to land an intentional change.

## Known-unverified going into tomorrow

- The Outs-side duplication root cause (sheet vs OCR). Irrelevant to the fix — it collapses either case — but worth noting if the collapse log shows OCR rows whose L values don't appear in the sheet.
- `books_count` consistency across Vision runs. If the OCR occasionally returns `0` or drops the field, watch for collapse winners that don't match your gut call.
- Live browser interaction with year-blended EV math on real DK prices (wasn't available during the refactor because slate was locked).
