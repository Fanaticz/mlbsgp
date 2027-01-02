---
name: verify
description: Checks the live +EV parlay app after a deploy or on a schedule, reading only. The four live feeds, how old the legs' fair values are, each book's last pass, the model against results, the daily data files, and the main pages at phone size. Triggers on "verify", "is the app ok", "check the deploy", "health check", or after a push to main that deployed.
---

# Verify the live app

Says whether the app Max is looking at works, not whether the code should. It reads. It never places a bet, never
asks a book for a price, never presses Fetch, Rescan or Clear, and never changes a setting.

## Run it

```bash
python3 .claude/skills/verify/verify.py            # after a deploy (about half a minute)
python3 .claude/skills/verify/verify.py --morning  # the same, plus the model against results and the data files
```

Each line is `ok`, `LOOK` (something a person should look at) or `BAD` (broken). It exits 1 on any `BAD`.

After a deploy, first be sure the new code is the one running: the newest deployment of the Railway service `mlbsgp` is
SUCCESS and its commit is the one pushed (Railway's list-deployments). With Railway's "Wait for CI" on, a push to `main`
waits for the checks on GitHub first, so allow 15 minutes or so. The boards are read back from the volume at boot, but the feeds take a few minutes to
fill: a feed or leg line that is BAD in the first five minutes is run once more after five.

## The pages

Then load `/`, `/nba_scan.html`, `/best.html`, `/bet_review.html` and `/open_bets.html` at phone size (Playwright, 390 x 844):

```bash
node .claude/skills/verify/pages.js /tmp/verify_pages
```

It says if a page throws an error, comes up empty or is wider than the phone, and saves a picture of each. Look at the
pictures. Without the passcode a board shows its lock, not its slips: say so, and don't claim the boards were seen.

## What to say

- One line first: all fine, or what is wrong.
- Then only the LOOK and BAD lines, each with what it means for Max (which tab or book is stale) and the likely cause.
  Check a cause before giving it: the deployment's log, `CHANGES.md`, the last commits.
- What was not checked: the Bet buttons, always.
- To go back to an older version or an older data file: `docs/ROLLBACK.md`.
- Fix nothing on a scheduled run. Report it. A change to a price, a fair value, an r or a stake is always Max's call.

## Reading the lines

- **A book's last pass** is only judged where Auto-scan has the book on. Off, or with no games up, it is quiet for a
  good reason. An error on a board stays until that board's next good pass.
- **The model against results**: `z` is how far the slips' hits are from what was said, counting slips of one game as
  tied together. Over 2.5 either way is a LOOK. One day over is noise; the same league over for a week is a finding.
- **The plays**: only the slips a book showed at +3% EV or better, each at its first such price, one unit each. "Showed" is
  the average EV, "returned" what they made, with about 95% either way. `ok` means the EV shown is
  inside that range, not that the edge is proven: always give Max both numbers. LOOK: it is outside (since 12-28; only past
  2.5 errors before). A LOOK is a finding to report, never a reason to change a price or a stake. One in twenty comes by
  chance.
- **The guards** (12-28), what goes wrong with every feed "live": a feed with no market data for five minutes (up, but
  its books may be frozen); an injury list not read for 45 minutes or empty in season (ruled-out players show); a state
  file that did not save (a full volume: bets and the off switches are lost at the next restart); many legs with one book
  5c or more from the rest. A server from before them says it does not give them yet.
- **The data files** are rewritten by `.github/workflows/refresh-data.yml`, asked for at 06:47 UTC and often started
  hours later. A file that did not change may just have had no games; the workflow's own last run says whether a step
  failed. A red run may be `too_late_to_push` (past 15:00 UTC, so as not to restart the app before the games) or a file
  that shrank and was left alone (`scripts/_write.py`).
