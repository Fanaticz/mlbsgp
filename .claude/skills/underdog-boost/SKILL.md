---
name: underdog-boost
description: Finds the best Underdog Fantasy pick'em slip for a boost Max has, one pick a game (never an SGP), with the Unjuiced MCP. Triggers on an Underdog boost or promo screenshot, "underdog play", "best underdog slip", "I have a 50% boost on underdog", "pays 50x", "no sweat entry", "bonus entry".
---

# Underdog boost finder

Max says or shows what boost he has on Underdog; you give him the best slip for it (Max, 12-30: "I basically want to tell
it what boost I have, it does the matching to our FVs, and it gives me the best [p]lay. These will be non SGPs"). It is on
Claude, not in the app, and reads Underdog's lines from the Unjuiced MCP (Max, 12-31: "keep it on Claude"; "We have an mcp
in Claude"). Never read Underdog's own site. If Unjuiced is not connected, say so and stop.

## Each run

1. Read the boost's terms: percent, or what it pays; how many picks; standard or flex; the most he can enter; which
   sports; when it expires. If it is not clear whether a percent is on the profit or the whole payout, ask.
2. `dfs_promos`, platform `underdog`, reference `sharp`, only the terms given in `promo`: `profit_boost_pct` 50 for a 50%
   profit boost; for "3 picks pays 10x", `format_id` `ud-3p` and `payouts` [{hits 3, multiplier 10}]. No boost: leave
   `promo` out. It has no field for a no sweat or a bonus entry: rank with no `promo` and say so.
3. `dfs_slip_ev` at once on the best slip's exact leg ids, same format, reference and promo. Post what this one says.
4. Check each leg against the app's own fair, where it has one (from the repo's folder; the key's day is the game's, ET):

   ```bash
   python3 -c "
   import sys; sys.path.insert(0, '.claude/skills/nba-sgp-fv')
   import wide
   f, why = wide.app_fairs('https://big4bot.up.railway.app', 'nba'); print(why or len(f))
   print(f.get('nba|' + wide.app_key('Karl-Anthony Towns') + '|tpm|1.5|2026-12-31'))"
   ```

   Stats: pts, reb, ast, tpm, pra; yds (receiving), rec, ryds, pyds, ptd, td; g, ast, pts. Each side is its own fair:
   never 1 less the other. No fair for that side: say "not on the app".
5. Post a table: player, Higher or Lower and the line, the game, Unjuiced's fair and whose it is, the app's fair, the time
   of the prices. Under it: how often it hits, what it pays, the EV in cash and the EV at face value.

## Rules

- Say both EVs. What a boost adds is paid in bonus credit, not cash: `cash_ev_pct` is without it, `ev_pct` counts it in full.
- If the app's fair is under Unjuiced's by 3 points or more on a leg, say so and offer the next slip.
- Unjuiced's prices can be 45 minutes old: Max checks each line and the final payout in Underdog before he enters.
- Only when Max asks, never on a timer. Never place an entry.
- Full player names and the game, always. No key or passcode in any message.
