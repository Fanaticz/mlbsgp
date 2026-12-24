# One naming, BestBook's

(Max, 12-24: "Let's match our naming to theirs. Not a shortcut/patchwork")

Step 1 is built (12-24): `names.json`, `names.py`, `names.js`, `scripts/names_check.py`. Nothing reads them yet, so nothing in the app has changed. Steps 2 to 5 are to do.

## Now

A name has several forms, and each reader turns one into another by itself.

| What | Forms in the app today | BestBook's |
| --- | --- | --- |
| A game | "SAS @ DAL", Novig's "Spurs @ Mavericks", `cbb:Utah State@BYU`, each book's own event id | `nba:2026-12-25-SAS-NYK` |
| A pro team | codes, the same as BestBook's (checked 12-24: 10 NBA, 32 NFL, 22 NHL teams, none differs) | `SAS` |
| A college team | Novig's full name, matched by its words | `TULN`, with a name |
| A player | "karl anthony towns" in a leg's key, "karlanthonytowns" in a match, two alias lists in two languages (`novig.ALIAS`, `NV_ALIAS`) and a third for the NHL | `karl-anthony towns` |
| A stat | `pts`, `tpm`, `rec`, `yds`, `cmp`, `dd` ... | `player_points`, `player_threes`, `player_receptions` ... |
| A game line | `over`/`tot`, `cover`, `ml`/`win`, `tt`, with the period stuck on: `h1over`, `q1tot` | a type (`total`, `spread`, `moneyline`, `team_total`) and a period (`full`, `1h`, `1q`) |
| One line | a prop `nba\|name\|pts\|24.5\|day`; a game line by an exchange's own market id, so its key says nothing of the line | `nba:2026-12-25-SAS-NYK/team_total/1h/NYK/52.5` |

## After

- One file of names, `names.json`, read by one module in Python (`names.py`) and one in JS (`names.js`). They hold every type, period, team
  and player alias, and make and read a line's id. The other lists go.
- Each book's words are read into those names once, where the book is read (`scan_kalshi.py`, `scan_polymarket.py`, `scan_prophetx.py`, `novig.py`,
  `betExport.js`). Past that point nothing in the app has another name for anything. A book's own market id is kept only to ask it and bet it.
- A line's id is the same on every book: `league:date-AWAY-HOME/type/period/subject/line`.
- What a page shows does not change: "o24.5 PTS" is a label made from the name.

## Where theirs is not copied as it is

- **Players.** One man can have two ids there: KC and Kevin Concepcion, J Michael and JMichael Sturdivant (12-24). Ours is their form of the name, through
  one alias list. Some of their "players" are not: "150+ passing yards".
- **Neutral sites.** The id's order of the teams can differ from away and home there (8 of 84 games). The id's order is kept as the name only; away and
  home are read off the game.
- **What they do not have**: soccer, tennis, the race to a score, the first team to score. Named in the same pattern.

- **College team ids.** BestBook's come only with its games, and 38 football teams have been seen. Every other college team needs an id before step 2:
  taken from the feed as its games are listed, never made up.

Seen on every upcoming game on 12-24 (41): an id is always `event/type/period/subject/line`, the date New York's; a spread is always under the team
laying the points, as our `cover` is. A first half's winner where a tie loses is `moneyline_3way`, beside the two-way `moneyline`: they are two bets.

## Stored records

Bets (`sig`), slips (`sig`, `legs`), `depth_study`, `book_study`, `quotes`, the paper account and the kept boards have the old names in them. They are
rewritten once to the new ones, or two namings stay for good. Before that: a copy of the database, a dry run that counts what each row becomes, and
no row left without a new name or two rows made one unless they were one bet. A slip's and a bet's id is rewritten with everything that points at it.

## Order

1. The names file and its two modules, with a check that every name in use today goes across and comes back the same.
2. The scanners and `line_key.json`.
3. The server, `legFair.js`, `betFile.js`, `betExport.js`, `boxScores.js`, the pages.
4. The checks and their fixtures: the same numbers, only the names changed. That is the proof: every board priced before and after must give the same
   legs, fair, r, EV and stake.
5. The rewrite of the stored records, dry run first.

It goes live in one push: half of it would be two namings. Not in the hours before games, and with the copy made first.
