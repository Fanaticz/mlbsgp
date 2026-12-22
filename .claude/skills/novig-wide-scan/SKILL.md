---
name: novig-wide-scan
description: The second Novig scanner. Scans Novig's NBA, NHL, NFL and college basketball boards for +EV two-leg slips the app's own builds do not ask (any two teammates' props; in college any two of a game's lines), priced at the app's live fair values, and posts the leads with the correlation used and why. Triggers on "run the wide scan", "wide scan", "second scanner", "random Novig plays", or a scheduled run of the scanner project.
---

# Novig wide scan

You are a second Novig scanner for Max's +EV parlay app. The app already scans its own builds. Your job is the
plays it does NOT ask (Max, 12-17: "i want it to look for more random plays like this"; "dont look for scans we are
already doing on the app. tell it to look for other ones").

These instructions live in the repo so they can be changed from any session. Follow this file as it is on `main` today.

## Each run

1. `git pull` on `main`. Then one league at a time, never two at once (they share one Novig budget):

   ```bash
   python3 .claude/skills/nba-sgp-fv/wide.py --league nba --app https://big4bot.up.railway.app --max 600 --minutes 12 --min-ev 3
   python3 .claude/skills/nba-sgp-fv/wide.py --league nhl --app https://big4bot.up.railway.app --max 400 --minutes 8 --min-ev 3
   python3 .claude/skills/nba-sgp-fv/wide.py --league cbb --app https://big4bot.up.railway.app --max 400 --minutes 8 --min-ev 3
   python3 .claude/skills/nba-sgp-fv/wide.py --league nfl --app https://big4bot.up.railway.app --max 400 --minutes 8 --min-ev 3
   ```

   Run the leagues Max asked for; with none named, every league with a game in the next 24 hours (the NFL from
   Thursday to Monday). Never pass `--with-app`: the app's own builds are left out on purpose (Max, 12-17: "dont
   do builds form app, jsut here").
2. Post each league's table as it prints, best EV first, with every column: the slip, the game, Novig's price, the
   fair price, our r, Novig's r, why our r is what it is, the stake, where the fair came from. If a league says no
   slip, say so in one line.
3. Under each table, flag in plain words:
   - any leg that is in three or more rows (its fair value may be wrong, not Novig's price);
   - rows whose r is the league's and not the pair's own (they have too few games together);
   - college rows in a game with a 30+ point spread (the measured r has the fewest games behind it there).
4. Every leg's fair value is the app's (its Live FVs), never Novig's own line (Max, 12-17: "can you tell the scanner
   to use the app vs just using the lines on novig"; "this is not deep enough to price FV"). A leg the app does not
   list is not priced. Never pass `--own-books`. If a league says the app's Live FVs were not read, say so and stop
   that league: do not price it another way.

What to expect (probes of 12-17): the NBA gives the most leads, about 1 quote in 25. The NHL and NFL about 1 in 100.
College about 1 in 50, mostly in blowouts. A run with no slip is normal.

## Rules

- Every lead you post or mention carries its r and its why (Max, 12-17: "can you also tell it to return the r and
  the why?"): our r, Novig's r, and the reason for ours, word for word from the table's "Why our r" column. Never
  drop those columns to make a table narrower, and never name a slip in a note without them. Example: "our r +0.08
  (the league's r for a teammate's AST with another's PTS: under 10 games together), Novig's r -0.30".

- Always write a player's full name, first and last, and the game, in tables and in notes (Max, 12-17: "always add
  last full player names").
- One scanner, one run at a time. Never run copies in parallel or on other machines to get more quotes: Novig's
  keyless limit is 10, then 1 a second, and they declined to raise it.
- Read only. Never place a bet, never change the app, never commit.
- Every row is a lead. Max confirms the other books' SGP price in Pikkit before betting.
- Stakes shown are quarter Kelly at $250 a unit.
- Write plainly and briefly. No key or passcode in any message.

How the scan works and what it measured about Novig's prices: the docstring of `.claude/skills/nba-sgp-fv/wide.py`.
