# Project overview

The longer tour of the repo, written to stand on its own, so it can also be pasted into a Claude Chat project as
background. `CLAUDE.md` has the short map, the checks and the house rules. `CHANGES.md` has the why behind each
piece. It is long: search it by board key, file or date.

Refreshed 2026-12-08. Code is cited by function name, not line number: `server.js` and `public/index.html` move
too fast for line numbers to stay right.

---

## 1. What it is

A private tool that finds +EV parlays and tracks the bets made on them. One Express server, plain HTML pages, and
Python scripts that the server runs as child processes.

**Sports:** NBA (the deepest), NFL, NHL, college basketball (CBB), college football (CFB), soccer, tennis.
(MLB, where the tool began, and DraftKings were taken out 12-8.)

**Where a slip is priced:**

| Book | How its price is read | Script |
| --- | --- | --- |
| Novig (exchange) | Its public parlay quote, after its 10% parlay fee. One quote a second, one bucket for the whole server (`NOVIG_QUOTE_BURST` / `NOVIG_QUOTE_RATE`). | `scan.py`, `novig.py` |
| Kalshi | Kalshi combos (RFQ), signed with the owner's key or a group member's. Bet button buys. | `scan_kalshi.py` |
| Polymarket US | Polymarket combos (RFQ). Bet button buys. | `scan_polymarket.py` |
| ProphetX | Its website's public parlay quote, less ProphetX's published parlay fee (`slip_x`). NBA, NFL, NHL, CFB, CBB and soccer; NFL needs no key. | `scan_prophetx.py` |

All scanner scripts live in `.claude/skills/nba-sgp-fv/`. The folder is named after the skill it started as. Section 3 says how
the four scanners share their builders and rules.

**Bet tracking:** each person's ledger (`bet_ledger.json` on the volume, copied to Postgres) is filled from:
- Pikkit's sync, for books Pikkit links;
- the Kalshi and Polymarket accounts' own history and settlements;
- the Bet buttons;
- notes typed by hand.

Slips are graded off box scores (`boxScores.js`). My bets (`bet_review.html`) is the bet tracker: Today (live scores, each
leg's number, its chance now) and History (profit, calendar, every bet). `open_bets.html` has the open bets' EV now.

**Kalshi group:** members join from an invite with their own Kalshi key, and optionally a Polymarket key. The
group shares the scan boards: a pass is split across everyone's keys, and the boards only grow. Each person bets
on their own account and has their own ledger and Pikkit. Plan and routes: `docs/kalshi_group_plan.md`. With no
member, everything behaves as before the group.

---

## 2. Pages (`public/`)

| Page | What it shows |
| --- | --- |
| `nba_scan.html` — the four book tabs | One page, drawn four ways: Novig (no query), Kalshi (`?kalshi=1`), Polymarket (`?kalshi=1&poly=1`) and ProphetX (`?px=1`). Each has a tab for each of its boards (sport by sport, and the NBA builds), some of them hidden in the page, and an All view. A PC (frame 1100px or wider) gets a list and a sticky ticket for the slip picked; a phone gets the list with each slip opening in place. Fetch, Rescan top 10, Sort, Min EV, ↻ re-quote, Bet buttons. |
| `scanner.html` — "Scanner" | Auto-scan: which books and sports run on a cycle, and their status. Novig's live feed status. |
| `best.html` — "Compare" | One sport's slips side by side across books, with one Fetch for all of them. NBA, NFL, CBB, CFB, NHL, soccer. Drawn with the book tabs' pieces (12-8): the same split view, ticket and rules. |
| `synth.html` — "Synth" | Two slips that split a leg Over and Under, bet together as the leg they share (`synth.js`). |
| `parlays.html` — "Parlays" | The Kalshi parlays people are buying, by number of buys and by dollars, and how every big one ended. Shown only. |
| `bet_review.html` / `open_bets.html` | My bets (Today, live; History, by day, book and sport); the open bets' EV when bet against now. |
| `kalshi_group.html` | Members, invites, each key's weekly budget. |
| `index.html` — "Big4Bot" | The tab bar. Each tab is one of the pages here, in a frame. The scan tabs read Compare, Novig, Kalshi, Polymarket, ProphetX, Synth, Scanner. |
| `nba.html`, `nba_teammates.html`, `nfl.html`, `nhl.html` | Correlation and model viewers: NBA points correlations, teammates, NFL receiving, NHL skaters. |

The scanner answers only to the passcode in `NOVIG_SCAN_KEY`. The Kalshi boards and Bet buttons answer only to
`KALSHI_TAB_KEY`, or to a group member's own passcode.

**Shared front end** (`public/utils/`, plain scripts and CSS, no build step). Max, 12-8: "ALWAYS do everything to all
tabs. consistency is key." The four book tabs and Compare draw a slip with the same pieces, and so do Synth, My bets,
Bet history and the Kalshi group page where they show the same thing:
- `slipview.js` / `slipview.css`: a slip's row, its ticket, its legs and the other venues. `rows.css`: the row and the
  opened slip's buttons.
- `fmt.js`: the small formatters and rules both pages used to copy (`pct`, `usd`, `ago`, `legKey`, `fairP`, `STALE_MS`,
  `hiddenSlips` and the rest).
- `theme.css`: the nine colours (Compare's). `bar.css`: the Min EV box, a page header, the toolbar and the outline button.
- `booklogos.js`, `legbooks.js`, `legtext.js`, `kalshialt.js`: the book logos, the other books' prices under a leg (shown only, never in its fair value) and a leg's text.
- A look or behaviour change goes to every tab.

**What a slip row does on every book tab and Compare** (12-8): a slip at Min EV or better is a play (a green pill); the
rest of a card's slips fold behind "Show N below min EV", dimmed. A slip priced over 30 minutes ago (`STALE_MS`) shows
its age in amber and its bet becomes "Rescan first".

---

## 3. How a scan runs

1. A Fetch (or Auto-scan's cycle, or Compare) asks `server.js` for a board, e.g. `kalshinba3` or `pxnfl`.
   `NV_BOARD_DEFS` is the one table of boards (book, sport, and the `args` of a Novig board that is not plain
   `--league <sport>`). `NV_PY_LEAGUE` maps the board to its sport, and `NV_OWN_SCRIPT` to its script (default
   `scan.py`); both are read off it. `NV_BOOKS` is the one table of the four books: script, key variable names (never
   values), feed, the Bet's time box, the week's combo allowance. `nvScanArgs(league)` gives a board's arguments.
2. The server starts the script with `--json --league … [--kind …] [--events …] [--shard i/n]`. Every script starts
   through `nvPy` / `nvPyFile`; `nvPyAsk` asks one a question on stdin (↻, the Bet, Fetch PM), `nvJsonLines` reads a
   pass's event lines, `nvFeedRun` runs the four feeds. With a Kalshi group member, it starts one per pooled key,
   each on its own slice of the games.
3. The script builds the candidate slips, prices each leg's fair value, asks the book for the slip's price, and
   prints one JSON line per row as quotes land.
4. The server puts the rows on the board (`NV_BOARDS`, saved to `novig_scan_boards.json` on the volume). It also
   writes each reading to Postgres (`scanDb.js`) and sends Discord alerts for the plays that pass the rules
   (`novigAlerts.js`).
5. The page polls the board, filters by min EV, and offers ↻ (re-quote one slip) and Bet.

Board rules differ on purpose, but a slip rule's value is stated once, in `rules.py` (section 4). Search `CHANGES.md`
for a board's key before changing one. Examples:
- which boards are Fetch only and which are in Auto-scan;
- Fetch-only boards (Kalshi Pts + 3s and the like) against boards in Auto-scan;
- which books carry which sport.

### The engine (`.claude/skills/nba-sgp-fv/`)

Max, 12-8: "I just want to make it all feel like one app, not like a bunch of things we've just added on in cycles."
The four scanners share one set of slip builders and one table of rules:
- `scan.py` is Novig's scanner (every Novig board). It has its own slip builders, older than the shared ones.
- `builds.py` holds the shared slip builders (`pick_leg`, `candidates`, `nba_unders`, the `nfl*`, `nflq1*`, `cbb*`,
  `cfb*` and `nhl*` builders, `dd_*`) and the constants they read. It imports no scanner and calls no book's API: a
  read that differs by book goes through `builds.BOOK`.
- `book.py`: what a book must supply to those builders. `HOOKS` lists the things that differ by book; `Book(name,
  **hooks)` holds one book's; a hook left out is Kalshi's. `scan_kalshi.use(book)` puts one in use.
- `scan_kalshi.py`, `scan_polymarket.py`, `scan_prophetx.py`: each book's market readers and its own pass, ask, finish,
  requote and `main`. Polymarket and ProphetX use their `Book` in place of writing over Kalshi's module globals.
- `kalshi_api.py`: Kalshi's client and account reads (`call`, positions, settlements, the rate gates).
- `book_util.py`: helpers no book owns (`no_p`, the `nest_*` helpers, `implied_r`, `cut_long`, `shard_game`, `is_line`,
  `under_way`, `TRI_FIX`, `nfl_vol`, `nhl_role`) and `line_fair`, the one rule for a game line's fair value.
- `rules.py`: the slip rules, one value each by sport (`RULES`), each place a book differs (`OVERRIDES`, with a reason,
  or marked `UNEXPLAINED`), and where a book has no code for a rule (`ABSENT`). Each scanner's `main()` fills its rule
  options from it (`rules.fill`); a value typed on the command line still wins. `python3 rules.py` prints the table.
- Other pieces: `game_lines.py` (the NBA Team board's game-line legs, off every book), `leg_refresh.py` (every leg
  priced again each minute), `live_books.py` (reads the feeds' files), `book_lists.py` and `px_list.py` (the books'
  market lists, read once and saved), `kalshi_live.py` / `poly_live.py` / `novig_live.py` (the websockets),
  `scan_books.py` (Fetch PM).
- `scripts/builders_snapshot_check.py` holds every slip each board builds from one made-up slate; run it after any move
  or change in a builder.

---

## 4. Pricing (scanners)

`price.py` (the CLI is also the `/nba-sgp-fv` skill) and `scan.py`'s docstring are the reference.

**Leg fair value.**
- Novig's book at the leg's line, devigged worst case: the lowest of multiplicative, additive, power and Shin
  (`novig.py`).
- If that line is missing or wider than `--novig-spread`, the nearest tight line is used, shifted with the
  player's game-log spread (normal for points, normal + count model for threes).
- Where Kalshi and Polymarket list the same line, their books are pooled with Novig's, each tight one weighted by depth
  over width (`scan.two_books`, `live_books.py`). Kalshi's and Polymarket's books come off their live feeds, and every
  leg on every board is priced again each minute (`leg_refresh.py`), so a leg reads the same on a pass as a minute
  later. ProphetX's book counts too since 12-24, off its live feed (`px_live.py`). Details: `docs/live_books_plan.md`.
- A game line's fair value is the same rule as a prop's since 12-9 (`book_util.depth_fair`, through `line_fair`):
  Novig's, Kalshi's and Polymarket's bid and ask on the leg's own side, each devigged worst case, each tight book
  weighed by its size over its width; a thin book is held inside the others; a book that does not list the line is
  not counted.
- No sportsbook and no Pinnacle outside soccer (Max, 12-9: "Only FV we use pinny for is soccer"). The blend
  of sportsbooks' prices from Pikkit and Pinnacle (`sharp.py`, `SHARP_BLEND`) was taken out 12-9. The books' prices are still shown under a leg, for reference (Max, 12-9: "i liked showing the FVs from the other books. i just dont know if i want them used"): the server reads them through Pikkit, last in its budget, and writes them on the row a page gets (`server.js nvLegNotes`; `BOOK_PRICES=0` turns it off); no scanner reads them. FanDuel's one-way price still caps
  a shifted leg on Novig's 10+ / 10+ double-doubles (`scan.shifted`; the Ladder boards were taken out 12-9).
- Soccer legs are priced off Pinnacle.

**Correlation.**
- Each player's r between two stats is fitted on his game logs.
- It is shrunk toward a role prior (`shrunk_r`, `role_prior`).
- Teammates, NFL stacks, NHL linemates and prop-with-game-line pairs have their own league-wide tables in
  `public/data/*_correlations.json`, rebuilt daily.

**Joint chance.** A Gaussian copula on the legs' quantiles:
- `sgp.joint` for two legs (in `.claude/skills/nba-ast-pts-sgp/sgp.py`);
- `tri_joint` / `quad_joint` for three and four legs (numerical integration);
- `mc_joint` for more legs (Monte Carlo);
- Unders by inclusion-exclusion (`hit_all`).

Double-doubles use Novig's own market where it is tight. Otherwise they are built from the 10+ points, rebounds and
assists lines (`dd.py`, the `dd_*` functions).

**Slip rules.** Which slips are built (leg floors and tops, r floors, longest fair, the points floor, how many a
player) are in `rules.py`, one value on every book unless an override there says why not. The NBA leg floor is 30%
on every book (Novig's own NBA pairs have none).

**Output.**
- EV% = `p_joint × payout − 1`.
- Stake = quarter Kelly in $250 units.
- The tennis model is separate: `.claude/skills/novig-tennis-scan/tennis.py`, a score model fitted to Pinnacle's
  no-vig lines.

---

## 5. Data refresh

`.github/workflows/refresh-data.yml` runs daily, asked for at 06:47 UTC (GitHub starts it hours late), and pushes to `main` with `[skip ci]`. It:
- refreshes NBA correlations, teammate logs, and game-line correlations;
- refreshes CBB game-line correlations;
- refreshes NFL receiving, stack, game-line and teammate correlations (nflverse);
- refreshes NHL skater logs and correlations (ESPN on top of the MoneyPuck seed).

Each fetch step carries on past a failure. Every script writes through `scripts/_write.py`, so an unchanged file
makes no commit. A Python script that doesn't parse stops the run.

---

## 6. Deploy and state

- Railway builds `main` with `nixpacks.toml`: Node 20, Python 3.11 and `requirements.txt`. The `Dockerfile` is an
  alternative.
- State that must outlive a redeploy is kept in `NBA_DATA_DIR`, else `/data/nba`, else the temp dir. That covers
  the boards, ledgers, the Bet button's off switch, the group vault and alerts already sent. Mount a volume at `/data`. The boot log says whether it is one.
- Postgres (`DATABASE_URL`) holds every bet, every slip priced and every reading of it (`bets`, `slips`, `scans`,
  the `scan_ev` view), so a lost volume loses no history.
- Each feature is switched on by its environment variables (list in `CLAUDE.md`). With them unset, that feature
  is off and the rest runs.
