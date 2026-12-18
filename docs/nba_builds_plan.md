# NBA builds: one list, every book

Max, 12-4: "I don't like we call them passes. Or board. They should be builds. We don't really need to treat them
that different", then the list:
1. "All normal combo player props"
2. "Top teammates"
3. "Props with steals and blocks for high block and steal players"
4. "Team total/game total/spreads"
5. "Spread with best player"
6. "Total with best players"
7. "Might be missing some"

Then: "I want you to redo/rethink then rewrite how we look and think about builds for NBA."

This was the plan. Steps 1 to 5 were built on 12-4 (see "Where it stands" at the end, and CHANGES.md).

## What we have now, and why it's a mess

Each book grew its own NBA boards, one request at a time, and each was cut back in its own way to save Kalshi's
weekly combos (12-2). The same idea has a different name, a different rule and a different cap on every book.

| What Max calls it | Novig | Kalshi | Polymarket | ProphetX |
| --- | --- | --- | --- | --- |
| Combo player props | **NBA**: Points + 3s and Points + Rebounds only, gated on Points + 3s | **Pts + 3s** and **Pairs**: every pair, combined stats, double-doubles | **Pts + 3s**, **Pairs** | in **ProphetX NBA**: pairs, combined stats |
| Three legs, one player | stars only, inside **NBA** | **3-Leg** | (removed 12-2) | none |
| Top teammates | inside **NBA** | inside **Pairs** | inside **Pairs** | inside **ProphetX NBA** |
| Steals + blocks | **NBA Stl + Blk**, Fetch only | built, left off the tab 12-2 (but still asked, see below) | removed 12-2 | none |
| Game lines (TT / total / spread / ML) | inside **NBA Team** | **Game lines** (12-4) | **Game lines** (12-4) | inside **ProphetX NBA** (12-4) |
| Best player + spread | inside **NBA Team** (any player at r ≥ 0.42: 2 slips tonight) | **Lines**, any player, removed 12-2 | none | none |
| Best players + total | not asked (team line "over" is off by default) | inside **Lines**, removed 12-2 | none | none |
| Higher lines | **Ladder** (its own tab; taken out 12-9) | none | none | none |

What that causes:
- **A play shows on one book and not the next.** The game-line SGP from SAS @ DAL (12-4) was never built on Novig's
  main board, and Kalshi had stopped building star + spread. Compare can only join what each book builds.
- **"Boards" and "passes" are the plumbing, not the bet.** A Kalshi Fetch runs one pass over four boards; Novig
  runs one board per Fetch, and NBA Team and Stl + Blk never ran from Compare. "18/18" on Compare (12-4) was NBA
  Team's old count, not the NBA Fetch Max had just pressed.
- **The cuts aren't the same cuts.** Kalshi's 10+ points floor, one milestone a leg and +700 limit (12-2) don't
  apply on Novig; Novig's Points + 3s gate (11-10) doesn't apply on Kalshi.
- **Hidden waste.** Since 12-2, Kalshi's NBA Fetch has kept building and asking Lines and Steals + Blocks, about
  210 slips a Fetch, and the server threw the answers away.

## The new way to think about it

**A build is a kind of SGP.** "Star + spread" is a build. "Points + 3s" is a build. Every book builds the same
list, on its own markets, at the same fair value. That's the whole idea; everything below follows from it.

1. **One list of NBA builds**, in one place (a new `nba_builds.py`). Each build says:
   - which legs it joins;
   - who it's for (every rotation player, a team's best players, high steals or blocks players);
   - where its r comes from (a player's own game logs shrunk to his role; the line data; teammates);
   - its floors (each leg's chance, r).
   The scanners stop deciding what to build; they ask the list.
2. **Each book is a reader and an asker, nothing more.** Novig, Kalshi, Polymarket and ProphetX each:
   - read their NBA markets into one shape: a player's lines by stat, and the game's lines by line key;
   - say which legs they can join (Novig won't combine PRA with points or a double-double; ProphetX lists no team
     totals);
   - ask for the price.
   A build a book can't offer is skipped, and the page says why ("ProphetX lists no team totals").
3. **One fair value rule for every leg on every book.** It's the rule the boards already share:
   - the tighter of Novig's book and the exchanges' on that line, devigged worst case;
   - blended with the sportsbooks (Pikkit, Pinnacle) by sharp.py's weights (Taken out 12-9.)
   No book prices a leg its own way.
4. **One NBA scan per book runs every build.** Fetch on any book, or on Compare, runs the whole list, player by
   player, game by game, the soonest game first. No more one board per Fetch. Auto-scan does the same.
5. **One allowance per book, spent by value, not by hand-cut boards.** Kalshi's combos are the scarce thing (5,000 a
   key a week; four keys now). Every slip of every build goes in one queue, best expected value first. A build
   earns its place by its record: the database keeps every reading (`scan_ev`), so a build that never shows +EV on
   a book sinks there by itself. Novig has no weekly limit (one quote a second), so it asks the whole list.
6. **Words.** The pages say **build** for a kind of SGP and **scan** for the run that prices them. "Board" and
   "pass" go.

## The NBA builds

The same on every book, unless the book can't. (Higher lines, Novig's Ladder, was the eleventh: dropped, Max 12-4.)

| # | Build | Legs | Who | r |
| --- | --- | --- | --- | --- |
| 1 | **Points + 3s** | his points and threes, Over + Over | every rotation player | his own, shrunk |
| 2 | **Player pairs** | two of points, rebounds, assists, threes, both Over | every rotation player, at r ≥ 0.15 | his own, shrunk |
| 3 | **Combined stats** | a stat with a combined stat it's part of (points with PRA) | every rotation player | nest_r (Kalshi, Polymarket, ProphetX: Novig won't combine them) |
| 4 | **Double-doubles** | his double-double with another leg | double-double at 25%+ | dd.py (not Novig) |
| 5 | **Three of his own** | any three of points, rebounds, assists, threes (12-8: points no longer required; any pair r; threes that win the points leg priced as the other two) | main points 19.5+ | three pair r's |
| 6 | **Top teammates** | each team's two top scorers, Over + Over | two a team | measured (−0.05) |
| 7 | **Steals + blocks** | steals, blocks or both with another of his stats; a big's points + rebounds + blocks | players with a steals or blocks line at a usable price | his own, shrunk |
| 8 | **Game lines** | team totals, game total, spread, moneyline with each other (29 shapes at r ≥ 0.30) | every game | the line data |
| 9 | **Best player + spread** | a team's best player's points or PRA with his team's spread (Over with cover, Under with the other side) | each team's top scorer | the line data, by his role and the spread |
| 10 | **Best players + total** | the best players' points or PRA with the game total or their team's total | each team's top two scorers | the line data |

The same cuts on every build and every book:
- each leg 30% to 70% (game lines: within 13 points of 50%);
- 10+ points at 30% or better for a player's builds;
- 20+ minutes a game;
- fair value no longer than +700;
- whole-number game lines left out.

What changes from today:
- **Novig** builds 2, 4 (its own double-double legs), 5 for every scorer at 19.5+, 6 and 7, and adds 9 and 10.
  Today it builds 1, Points + Rebounds, the stars' threes and teammates. It runs them all on one Fetch. It can't
  build 3: it won't combine a stat with a combined stat it's part of.
- **Kalshi** gets 7, 9 and 10 back. They're spent from the one allowance, not as boards Max switches off.
- **Polymarket** gets 5, 7, 9 and 10.
- **ProphetX** gets 4 to 7, 9 and 10, where it lists the markets.
- **9 and 10 are asked of each team's best players only**, at the line data's r without the 0.42 floor. Today a
  star's points with the spread measures about 0.1 to 0.25 at a normal spread, so the 0.42 floor built almost
  nothing (2 slips on 12-4). The data of 11-13 said those weaker pairings were usually under fair on Novig. So
  they're asked, kept on the board, and judged by their record (point 5), not cut in advance.

## The pages

- **One NBA tab a book.** It replaces Kalshi's four-board picker and Novig's NBA / NBA Team / Stl + Blk / Ladder
  tabs. A row of build chips filters it (Points + 3s, Pairs, Teammates, Game lines, Star + spread...). Every book's
  tab has the same chips.
- **Compare**:
  - lists every build;
  - gets the same build chips;
  - joins one slip across books by its legs: player props by name, stat, line and side; game lines by the line key.
  - Its Fetch runs every book's NBA scan.
  - Its status line shows each book's scan: "Novig 64/210 · Points + 3s".
- **Scanner (Auto-scan)**: one NBA turn a book.

## How the rewrite goes

Each step is shipped and checked on its own; nothing is switched off before its replacement works.
1. **The list** (`nba_builds.py`): the ten builds as data and rules. Today's builders move in, unchanged in
   what they build. A check prints, for a saved slate, what each book builds under each build, beside what it
   builds today.
2. **The readers**: every book's NBA markets in one shape (the Kalshi, Polymarket and ProphetX readers already
   feed `scan_kalshi`'s builders; Novig's is `novig.ladder` plus `game_lines.novig_games`).
3. **One NBA scan a book** (`--league nba` on every script runs the list; the old `--league nba3`, `nbaline`...
   stay as filters for a while). One allowance queue a book, best expected value first.
4. **Server**: one NBA board a book, rows tagged with their build. The old board keys are read once, for the
   rows and bets saved under them. Compare and Auto-scan run the one scan.
5. **Pages**: build chips, one NBA tab a book; the words.
6. **Ranking by record**: the allowance ordered by each build's EV history on that book (`scan_ev`).

## Max's choices (12-4)

1. **Kalshi's allowance**: one queue, best expected value first. No build is switched off by hand.
2. **Best player(s)**: by tonight's points line. Star + spread is each team's top scorer; stars + total is its top two.
3. **Higher lines**: dropped. The Ladder build and tab go.
4. **The old tabs**: replaced at once by one NBA tab a book.

## Where it stands (12-4)

- **Built**: the list (`nba_builds.py`); one NBA scan a book (Novig `scan.py --league nba`, Kalshi and Polymarket
  `--league nbaall`, ProphetX `scan_prophetx.py`), every row tagged with its build; one queue a book on Kalshi and
  Polymarket, ranked by each slip's last EV there (`nba_ev_<book>.json`, kept 3 days), with new slips taking turns
  across builds; one NBA board a book on the server (`kalshinbaall`, `kalshipolynbaall`); the build picker on every
  NBA tab and on Compare.
- **ProphetX** (12-18: this line said "builds 1, 2, 3, 6 and 8 only"; that was 12-4): since 12-8 it builds every build on the
  shared builders but Passer + scorer (off 12-15: none of 135 slips at +3% in 30 days) and Teammates split (Max, 12-15:
  "Just Novig"). `nba_builds.CANT["prophetx"]`, `python3 scripts/px_builds_check.py`.
- **Not yet**: Ranking reads the scan's own file, not the
  database's `scan_ev` (step 6). The words "board" and "pass" are still on many pages.
- **Polymarket's allowance** (Max, 12-4: "Well prob have to skip some for poly. I only have 3k right now"): 400 slips
  a scan, 100 of them new, against Kalshi's 1,500 and 600 a key. `--allow` and `--new-max` change it.
