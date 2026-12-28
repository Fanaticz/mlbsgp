# Pricing

What a fair value, an EV and a stake are made of. `PROJECT_OVERVIEW.md` has the pricing math at length; the settings
named here are in `docs/SETTINGS.md`. A pricing change is reported to Max first and made only where he approves.

## What is priced

A private +EV parlay tool for Max and a small group. It prices same-game parlays (and a few cross-game slips) for
NBA, NFL, NHL, college basketball and football, soccer and tennis (Novig's Tennis board, 12-11). It ranks them by EV against what each
book or exchange pays: Novig, Kalshi, Polymarket US and ProphetX. (MLB and DraftKings were taken out 12-8.) It also keeps Max's bets, and each
group member's, in one ledger (Pikkit sync, Kalshi and Polymarket account history, a Postgres copy).

## Fair value

Fair value is the same idea everywhere:
- each leg's fair chance comes from the exchanges' own two-way books on it, devigged worst case: Novig's, Kalshi's,
  Polymarket's and, since 12-24, ProphetX's (Max: "Let's add prophetX to FVs"; its live feed's book alone, `px_live.py`: a price
  off its minute-old list has no size and prices nothing, and a line that can tie at half pay is left out), each side walked to $1,000 and averaged by the dollars at each level (12-10, `depth.py`; since 12-22 the price is off the
  levels within 3c of the best alone, `LEG_DEPTH_NEAR`, and the $1,000 sets the book's size; which
  books count, the 5c rule, is still read off the top of the book), each that is tight weighed by its size over its width (`book_util.depth_fair`: one rule for a
  prop and a game line, 12-9; one whose top is crossed, best bid over best ask, is not counted, 12-28 `depth.no_cross`; the other exchanges' books on a game line come off their live feeds: NBA, NFL, NHL and
  college basketball's and football's lines). The pages show which books priced each leg (`fvb`, `server.js nvLegBooks`; `node scripts/fv_books_check.js`). No sportsbook and no Pinnacle, except soccer, which is Pinnacle's no-vig price
  (Max, 12-9: "Only FV we use pinny for is soccer"), and a college basketball or football game line, where the
  sportsbooks' no-vig price (through BestBook since 12-24 where `BESTBOOK_KEY` is set, else Pikkit) counts as one more book while no exchange book on the line is deep (Max, 12-17:
  "for far our games, like CFB, its a good help for FV, where the liquidity might be low on PMs"; `book_fv.py`,
  `book_util.line_fair`'s "books", `server.js nvBookFvWrite`; the leg's `fvb` says "books"). The `/nba-sgp-fv` skill can still take a pasted Vulture or book price.
  The sportsbooks' prices on a leg (FanDuel, DraftKings, Pinnacle ... through BestBook, or Pikkit without its key and for soccer; under a 1H or 1Q winner where a tie loses, their -0.5 for that half or quarter) are SHOWN under it and never used
  (Max, 12-9: "i liked showing the FVs from the other books. i just dont know if i want them used"); since 12-18 the play rating reads them, "if FV from book matches, another indicator", and nothing else does): the server reads
  them ahead and writes them on the row it sends a page (`server.js nvLegNotes`, `L.sharp`; the line is
  `public/utils/legbooks.js`: "other books (not in fair)"). No scanner reads them and there is no route for one to
  ask; `node scripts/book_prices_check.js` holds that. `BOOK_PRICES=0` turns the read and the line off.
  A book more than `BOOK_PRICES_FAR` (0.15, in chance) off the leg's fair is left off the line: a wrong read (`nvNoteNear`).
  One thing still reads a book outside that rule: tennis is a score model fitted to Pinnacle's lines. FanDuel's cap
  on a shifted double-double leg was taken out 12-9 (Max: "remove"; `books.py` is gone). The Ladder boards
  were taken out 12-9 (Max: "We don't use ladder board"); an old bet's board name (`ladder`, `nflladder`) stays in the ledgers.
- Novig not read (12-28): a leg keeps its last fair for 20 minutes, and a pass takes Novig's game lines as last read for as long (`novig.held_lines`).
  Past that a leg is listed off the exchanges alone and can't be bet (`nv_unread`).

## Correlation, EV and stake

- a correlation r comes from game logs. It is shrunk toward a league or role prior.
- the legs are joined with a Gaussian copula.
- EV% is `p_joint × decimal payout − 1`. Stakes are quarter Kelly with **$250 units** for everyone, Max too (his was
  $500 on 12-17 only; `OWNER_UNIT` moves his alone: `server.js nvUnitOf`, `utils/fmt.js unitNow`). Rows carry `qk` in units; each page multiplies by its viewer's unit.

## Units and stakes

- Units: $250 everywhere (the owner's is `OWNER_UNIT`, 250), quarter Kelly. A slip's stake on a page is its QK $ less what is
  on the name, with no cap on a leg (Max, 12-23: "Remove the $500 leg cap") or
  on a game (Max, 12-21: "Remove game cap from everything"); a typed stake is bet as typed, past any cap (Max, 12-21: "i dont want a cap at all"),
  but one ten times the slip's QK $ or more is asked once more ("a cap if i clearly added another 0"; `utils/fmt.js zeroAsk`). Server-side `wager` and the NHL line
  caps stay at $250 a unit; the pages scale them.

## No floor takes out a build

- No floor (an r cut, a leg band) may take out a whole build (Max, 12-8: "no floor should ever take out a full build").
  If a rule leaves a build with no slips on real data, lower it for that build; the ranking decides what is asked.

## Before a pricing change

1. Look in `docs/RESEARCH.md`: it may have been studied.
2. Try it on settled slips where it can be: `python3 scripts/replay.py --save <file>` once, then `--file <file> --r "..."`.
   It has two-leg slips only. It should win in both halves of the days.
3. Show Max the result. He decides.
4. Write the row in `docs/RESEARCH.md`, a losing idea too.
5. Once it is live, `/api/calibration`'s `byVer` and `replay.py --by pv` show how the new version does beside the old.
