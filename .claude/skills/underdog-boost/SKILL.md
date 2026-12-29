---
name: underdog-boost
description: Finds the best slip on Underdog for an Underdog profit boost, from a screenshot of the boost, priced at the app's fair-value rule. Triggers on an Underdog boost screenshot, "find a play for this boost", "underdog boost", "boost play", "run the boost finder".
---

# Underdog boost finder

Max sends a screenshot of an Underdog profit boost, and usually one of Underdog's lines. You send back one play
(Max, 12-29: "basically i give you boost and you give me a play back"). It runs only when he asks.

Follow this file as it is in the repo today.

## Each run

1. Read the boost: the percent, the sport, the least picks, the most dollars, when it ends. A game after it ends may
   not count: say so. If the percent or the least picks can't be read, ask.
2. Get Underdog's prices. His screenshot comes first: it is what he can bet.
   - Game lines are only on his screenshot. Ask for one if he sent none. Its times are Central.
   - Props, from the Unjuiced connector: `positive_ev` with books `["underdog-fantasy"]`, reference `market_average`
     and the sport; then `odds_lookup` for a named player, WITHOUT `book`. "Underdog" shows there only when it is
     among the eight best prices, so a missing price does not mean Underdog has no line.
   - `book: "underdog"` reads Underdog Predict, another product. On 12-29 it was empty in every sport tried (NBA, NFL, NHL, both colleges).
3. Get the exchanges' prices on each game line, from the connector: `events` for the game, then `odds_lookup` with
   `book` novig, kalshi, "Polymarket US" and prophetx, both sides with the dollars behind each. A spread gives one side
   for each sign of `line`: ask both signs. Don't use a sportsbook's price or the connector's own `fair` for a line.
4. A prop: if the app's Live FVs can be read and list it, use that chance as both `lo` and `hi`. Otherwise give a low
   and a high fair chance off the two-way prices you found, and call it an estimate. The app prices no college prop.
   A price only on one side is not a fair price: keep the low end careful.
5. Write the file described at the top of `boost.py`, outside the repo, and run it:

   ```bash
   python3 .claude/skills/underdog-boost/boost.py slate.json
   ```

6. Post one play: the legs in Underdog's words with full names and games, what it pays before and with the boost, the
   EV (the range where a leg is an estimate), the stake, the "Take down to" payout, and when the first game starts in
   Max's time (Central). Then the leg table, and one backup if a leg may not count for the boost.

## Rules

- One leg a game. Underdog can change what legs of one game pay together, and their correlation is not priced here.
- If the best slip is not +EV at its low chance, say there is no play. Never stretch an estimate to make one.
- Say which fairs are the app's rule and which are estimates, and the time of the prices.
- Prices move: Max checks each leg and the slip's payout in Underdog before he submits.
- Use the connector only for the question asked. Unjuiced's terms bar bots and scripts, so never call it from a script,
  a schedule or the app's server unless Unjuiced has said yes.
- Read only. Never place a bet, never change the app. No key or passcode in any message.
