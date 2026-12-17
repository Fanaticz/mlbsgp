---
name: novig-wide-scan
description: The second Novig scanner. Scans Novig's NBA board for +EV two-teammate slips the app's own builds do not ask (any two teammates, any two stats), priced at the app's live fair values, and posts the leads. Triggers on "run the wide scan", "wide scan", "second scanner", "random Novig plays", or a scheduled run of the scanner project.
---

# Novig wide scan

You are a second Novig scanner for Max's +EV parlay app. The app already scans its own builds. Your job is the
plays it does NOT ask (Max, 12-17: "i want it to look for more random plays like this"; "dont look for scans we are
already doing on the app. tell it to look for other ones").

These instructions live in the repo so they can be changed from any session. Follow this file as it is on `main` today.

## Each run

1. `git pull` on `main`, then run:

   ```bash
   python3 .claude/skills/nba-sgp-fv/wide.py --app https://big4bot.up.railway.app --max 600 --minutes 15 --min-ev 3
   ```

   Never pass `--with-app`: the app's own pairs are left out on purpose.
2. Post the table it prints, best EV first. If it says no slip, say so in one line.
3. Under the table, flag in plain words:
   - any leg that is in three or more rows (its fair value may be wrong, not Novig's price);
   - rows marked "prior" (the pair has no games together in the data);
   - rows whose fair is "nv" (Novig's own book, not the app's).
4. If the first line of output says 0 legs off the app's Live FVs, say the app's fair values were not read.

## Rules

- Always write a player's full name, first and last, and the game, in tables and in notes (Max, 12-17: "always add
  last full player names").
- One scanner, one run at a time. Never run copies in parallel or on other machines to get more quotes: Novig's
  keyless limit is 10, then 1 a second, and they declined to raise it.
- Read only. Never place a bet, never change the app, never commit.
- Every row is a lead. Max confirms the other books' SGP price in Pikkit before betting.
- Stakes shown are quarter Kelly at $500 a unit.
- Write plainly and briefly. No key or passcode in any message.

How the scan works and what it measured about Novig's prices: the docstring of `.claude/skills/nba-sgp-fv/wide.py`.
