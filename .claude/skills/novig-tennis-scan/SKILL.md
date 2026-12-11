---
name: novig-tennis-scan
description: Scan Novig's tennis matches for +EV same-match parlays of the game spread with the total games (and the moneyline with the total), priced against a tennis score model fitted to Pinnacle's no-vig lines. Triggers on "tennis plays", "scan tennis", "any tennis on Novig", "check tennis".
---

# Novig tennis scan

Never place a bet. Build nothing in the app: the script asks Novig's keyless
quote and prints rows.

## Run it

    python3 .claude/skills/novig-tennis-scan/tennis.py              # every open match
    python3 .claude/skills/novig-tennis-scan/tennis.py Alcaraz      # one match
    python3 .claude/skills/novig-tennis-scan/tennis.py --all        # every row, not only above fair

About three minutes for a dozen matches. Every leg's fair value is
Pinnacle's no-vig price (Max, 11-21: Pinnacle is the sharp price for tennis;
`pinnacle.tennis()` in the nba-sgp-fv skill, two calls). Novig's own books
are not read for a fair value and a market needs no book on Novig. The
script pairs each Novig match with Pinnacle's by the players' names, fits
the model to Pinnacle's moneyline and the slip's own total and game spread,
asks the four main-line slips of each match once, then the lines one either
side for any match with a slip at -3% or better (`--grid-ev`). A match
Pinnacle doesn't list (most qualifying rounds) or a line it doesn't price is
left out, and the script says which.

## What it asks

- Underdog + games with the Over; favourite - games with the Under.
- Favourite moneyline with the Under; underdog moneyline with the Over.

These legs nearly imply each other (a straight-sets match of 22+ games is
never won by five), so the fair value is far above the product of the legs.
Most of Novig's pricers price that correctly and the slip loses to the fee:
200 slips on 24 matches 11-20 had a median of -21%, and moneyline + total
slips sat at -4% to -9%. The play is the match where a pricer prices the
pair as loosely related. Seen once so far: Alcaraz v Cobolli (ATP Finals,
11-20), Cobolli +4.5 + Over 21.5 at 3.02x against a fair +159, with three
more slips of that match above fair. A second pass the same evening (11
Challenger matches, 68 slips) had none.

And since 12-11 the "wrong way" pairs, whose legs pull apart: underdog +
games with the Under, favourite - games with the Over, and each moneyline
with the other side of the total. Max's Pereira +3.5 + Under 22.5 at 4.49x
(12-11) was one. On the results the model's joint for these runs at or
under the counted share, so its fair value there is careful.

The same slips run on the server as Novig's Tennis board (`scan.py --league
tennis`, in Auto-scan and on Compare's Tennis tab; 12-11).

Not worth asking (11-20): anything with a sets market (set spread, total
sets: -10% to -60%), and UFC (moneyline + goes the distance pays less than Pinnacle's straight
"wins by decision" on every fight).

## Reading a row

The Pinnacle column is its price on each leg. Fair is the careful end of the model's range and "to" the other end; EV, QK
and Wager are on the careful end. QK is quarter Kelly, $250 a unit.

Before calling a row a play:
1. The match is best of three with tiebreak sets (the script skips a total
   of 30+ as best of five; it can't see a deciding match tiebreak).
2. Both legs' lines are still where the row has them.
3. Two slips of one match that share a leg are one bet: give the best.
4. The model was checked on 36,435 ATP tour matches (11-20,
   `scripts/tennis_model_check.py`, `public/data/tennis_model_check.json`):
   game spread + total slips within 3% of the counted hit rate on average,
   underdog moneyline + Over 5% to 8% too high against 70%+ favourites. The
   script already cuts the fair value where the model ran high. Not covered:
   Challengers and the WTA (most of what Novig lists), and the favourite in
   the check comes from an Elo rating, not a price. Say that with any play.

## Asking Novig

One ask a slip. On 11-20 a slip asked again inside about a minute often came
back lower (WYO ML + Under 37.5: 7.54x rested, 6.27x on a quick second ask),
and the scanner's ask does the same to the app. So: don't re-ask a row to
"confirm" it, and tell Max to leave the slip alone about 90 seconds after
the scan before building it. The quote is before the parlay fee;
`novig.slip_multiplier` (the nba-sgp-fv skill) turns it into what the slip pays.

## Reply

No plays: one line (matches, slips priced, best EV) and stop.

Plays: a table, best first,

    Match | Start (CT) | Legs | Novig | Fair | EV | QK $

then for the best row of each match the four-line block and its app link
(the script prints the link):

    FV = +159
    EV% = 16.7%
    Kelly Wager = $518
    QK=2.07u
