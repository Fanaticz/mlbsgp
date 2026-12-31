---
name: underdog-boost
description: Finds the best Underdog Fantasy pick'em slip for a boost Max has, one pick a game (never an SGP), at the app's live fair values. Triggers on an Underdog boost or promo screenshot, "underdog", "underdog play", "best underdog slip", "I have a 50% boost on underdog", "pays 50x", "no sweat entry", "bonus entry".
---

# Underdog boost finder

Max says or shows what boost he has on Underdog; you give him the best slip for it (Max, 12-30: "I basically want to tell
it what boost I have, it does the matching to our FVs, and it gives me the best [p]lay. These will be non SGPs"). It was a
tab in the app for a day and lives here now (Max, 12-31: "keep it on Claude"). It runs only when Max asks.

## Each run

1. `git pull` on `main`.
2. Read the boost's terms: what it does, its percent or its "pays", how many picks it needs, the most he can enter,
   which sport, when it expires. If it is not clear what it does to the payout, ask. Do not guess.

   | The boost | Flags |
   | --- | --- |
   | A profit boost of 50% | `--boost profit --pct 50` |
   | "5 picks pays 50x" | `--boost fixed --x 50 --picks 5` |
   | No sweat (the entry back in credit if it loses) | `--boost nosweat` |
   | A bonus entry | `--boost free` |
   | None | `--boost none` |

3. Run each once:

   ```bash
   python3 .claude/skills/underdog-boost/underdog.py --app https://big4bot.up.railway.app --out <scratchpad>/ud.json
   node .claude/skills/underdog-boost/ud_print.js <scratchpad>/ud.json --boost profit --pct 50 --bet 25
   ```

   Also: `--min` and `--max` picks (2 and 6), `--type standard|flex|both`, `--sport nba|nfl|nhl`, `--credit` (cents a
   dollar of bonus credit is worth, 70), `--long` (picks under 25%, left out otherwise).
4. Post the best slip's table as it prints, with its EV, how often it hits, what it pays and what Underdog should show
   before the boost. Then one line each for the other numbers of picks.
5. If Max says a line has moved or a pick is gone, run `ud_print.js` again on the same file with `--leave "Full Name"`. A new
   boost needs no new read either. Read Underdog again only when he asks or the file is over 5 minutes old.

## Rules

- Every fair is the app's live one. If the script says the app was not read, say so and stop. `--own-books` prices the
  rest off Novig's books alone: only if Max asks, and say which picks those are.
- Underdog's terms rule out automated reading; Max was told and asked for it. One read a run, never on a timer or a
  schedule. If it refuses, say so and stop: do not try another address or pose as its app.
- Read only. Never place an entry. Max puts it in by hand.
- If Underdog shows less than "should show", or a pick is marked "far off ours", he should check that pick first.
- What a boost adds is paid in bonus credit, counted at 70 cents a dollar. The most a slip can pay is not in the maths.
- Full player names and the game, always. No key or passcode in any message.
