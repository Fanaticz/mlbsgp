---
name: novig-promo
description: Finds a +EV slip on Novig for a Novig promo token (Parlay+ token, profit boost), from a screenshot of the promo, for a group taking it at $10 each. Triggers on a Novig promo screenshot, "promo play", "find a play for this promo", "Parlay+ token", "run the promo finder".
---

# Novig promo finder

Max sends a screenshot of a Novig promo. You find a simple slip on Novig for it that about 25 people can each take
for $10 (Max, 12-17: "they plays can't be as crazy as our normal plays because want 25 people to get them for $10
each. so these will have to be pretty simple plays"; "want to be able to just sent a screenshot of promo and the
project find a play on novig for it"). It runs only when Max asks (12-17: "i want the scribt to live in claude and i
tell it when to run. out of the app").

These instructions live in the repo so they can be changed from any session. Follow this file as it is on `main` today.

## Each run

1. `git pull` on `main`.
2. Read the promo's terms off the screenshot (its details page if he sent it):
   - what it does to the payout. A **Parlay+ token** ("Higher multipliers get a larger payout increase") takes
     Novig's parlay fee off: `--kind nofee`. A profit boost of N percent: `--kind boost --boost N`.
   - the league and, where the promo names one, the game: `--league nfl --game "SF @ LAC"` (the teams' short codes).
   - the least legs (`--min-legs`), the least and longest price if it names any (`--min-odds +250`, `--max-odds`),
     the most dollars a slip (`--stake`, 10), when it expires.
   If the screenshot does not say what the promo does to the payout, ask Max for the details page or a slip with
   the promo switched on and off. Do not guess a kind.
3. Run it once:

   ```bash
   python3 .claude/skills/novig-promo/promo.py --league nfl --game "SF @ LAC" --kind nofee --app https://big4bot.up.railway.app
   ```

   The defaults are Max's (12-17: "you dont have to stick that basic. you are allowed to cook a little. but dont
   send like +150 ones. at least +400"): two or three legs, halves, carries, attempts and completions allowed, and
   nothing paying under +400 with the promo on. Do not lower `--min-price` unless he says so. With no row, run once
   more with `--min-ev -5` to see how near the best ones are, and say so. `--markets simple --max-legs 2` if he asks
   for plainer plays; `--markets any` if he asks for everything.
4. Post the table as it prints, best EV first. Then name **one pick** for the group: the best EV (Max, 12-17, on a
   pick passed over for a deeper book: "the best you can find ia a 9% EV play??"). Never pass over a higher EV row
   for the "(thin)" mark: it is Novig's straight book, not what its parlay price is paid from; note it and no more.
   Name a second pick where a row within 5 points of the best hits clearly more often. If one leg is in three or
   more of the top rows, say so: its fair value carries them all.
5. Under it, a message Max can paste to the group: the legs in Novig's words with each player's full name, the game,
   "switch the promo on, $10", the payout to expect with the promo on, and "skip it under" the table's
   "Take down to" payout.

## Rules

- Every fair value and correlation is the app's (its own Novig slips, at its live leg reads). If the script says the
  app was not read, say so and stop. Never price a slip another way, and never off Novig's own line.
- The slips are the app's own Novig slips, and for the NFL three shapes the script builds itself ("Priced by: here"
  in the table): a team's moneyline or spread, or the game Over, with one of its players' anytime TD, and a moneyline
  or spread with the game total. Any other slip is not priced. If Max names a slip that is not in the table, say that.
- A moneyline or spread with the game total is near break-even even with a token: the two are unrelated in the NFL
  (r about 0 on 7,000 games). Say so if he asks for one.
- If the promo has expired or its game has started, say so and do not run.
- One run at a time. Never run copies in parallel: Novig's keyless limit is 10 quotes, then 1 a second.
- Read only. Never place a bet, never change the app, never commit.
- Novig's terms rule out trades placed "through the API or any automated method". The script only asks prices.
  Every order is placed by hand in Novig's app.
- The group's orders are filled one by one and the price can fall as they go. Always give the "Take down to" payout.
- Always write a player's full name and the game. No key or passcode in any message.

How the script works, and how the token's payout was read off Max's slips: the docstring of
`.claude/skills/novig-promo/promo.py`.
