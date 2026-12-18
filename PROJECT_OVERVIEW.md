# Project overview

The longer tour of the repo, written to stand on its own, so it can also be pasted into a Claude Chat project as
background. `CLAUDE.md` has the checks and the house rules; the file map is section 7 here and the environment variables section 8. `CHANGES.md` has the why behind each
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
| Polymarket US | Polymarket combos (RFQ). Each row also shows Novig's, and optionally Kalshi's, price. Bet button buys. | `scan_polymarket.py` |
| ProphetX | Its website's public parlay quote, less ProphetX's published parlay fee (`slip_x`). NBA, NFL, NHL, CFB, CBB and soccer; NFL needs no key. | `scan_prophetx.py` |

All scanner scripts live in `.claude/skills/nba-sgp-fv/`. The folder is named after the skill it started as. Section 3 says how
the four scanners share their builders and rules.

**Bet tracking:** each person's ledger (`bet_ledger.json` on the volume, copied to Postgres) is filled from:
- Pikkit's sync, for books Pikkit links;
- the Kalshi and Polymarket accounts' own history and settlements;
- the Bet buttons;
- notes typed by hand.

Slips are graded off box scores (`boxScores.js`). The pages are My bets (`open_bets.html`) and Bet history
(`bet_review.html`).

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
| `paper.html` — "Paper bets" | The paper account: tickets it keeps, decided by its rules (`paperTrade.js`). Reached from My bets. |
| `open_bets.html` / `bet_review.html` | My bets (open), Bet history (settled, by book and sport, with the EV that was shown). |
| `kalshi_group.html` | Members, invites, each key's weekly budget. |
| `index.html` — "Big4Bot" | The tab bar. Each tab is one of the pages here, in a frame. The scan tabs read Compare, Novig, Kalshi, Polymarket, ProphetX, Synth, Scanner. |
| `nba.html`, `nba_teammates.html`, `nba_quarters.html`, `nfl.html`, `nhl.html` | Correlation and model viewers: NBA points correlations, teammates, quarter splits, NFL receiving, NHL skaters. |

The scanner answers only to the passcode in `NOVIG_SCAN_KEY`. The Kalshi boards and Bet buttons answer only to
`KALSHI_TAB_KEY`, or to a group member's own passcode.

**Shared front end** (`public/utils/`, plain scripts and CSS, no build step). Max, 12-8: "ALWAYS do everything to all
tabs. consistency is key." The four book tabs and Compare draw a slip with the same pieces, and so do Synth, My bets,
Bet history, Paper and the Kalshi group page where they show the same thing:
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
  later. ProphetX's own book does not price a leg. Details: `docs/live_books_plan.md`.
- A game line's fair value is the same rule as a prop's since 12-9 (`book_util.depth_fair`, through `line_fair`):
  Novig's, Kalshi's and Polymarket's bid and ask on the leg's own side, each devigged worst case, each tight book
  weighed by its size over its width; a thin book is held inside the others; a book that does not list the line is
  not counted.
- No sportsbook and no Pinnacle outside soccer (Max, 12-9: "Only FV we use pinny for is soccer"). The blend
  of sportsbooks' prices from Pikkit and Pinnacle (`sharp.py`, `SHARP_BLEND`) was taken out 12-9. The books' prices are still shown under a leg, for reference (Max, 12-9: "i liked showing the FVs from the other books. i just dont know if i want them used"): the server reads them through Pikkit, last in its budget, and writes them on the row a page gets (`server.js nvLegNotes`; `BOOK_PRICES=0` turns it off); no scanner reads them. FanDuel's one-way price still caps
  a shifted leg on Novig's 10+ / 10+ double-doubles (`scan.shifted`; the Ladder boards were taken out 12-9).
- ProphetX legs also use ProphetX's own best offers both ways.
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

`.github/workflows/refresh-data.yml` runs daily at 11:00 UTC and pushes to `main` with `[skip ci]`. It:
- refreshes NBA correlations, quarters, teammate logs, and game-line correlations;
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
- Each feature is switched on by its environment variables (section 8). With them unset, that feature
  is off and the rest runs.

## 7. Map

Where each thing lives. (Moved here from `CLAUDE.md` 12-18, as it was.)

| Where | What |
| --- | --- |
| `server.js` (~6,300 lines) | The whole Express server: static pages, every `/api/*` route, the scan boards, Auto-scan, bet ledgers, Pikkit, the Kalshi group. It starts each Python script as a child process and reads its JSON lines. `NV_BOOKS` near the top is the one table of the four books (script, key names, feed, Bet time box); `NV_BOARD_DEFS` is the one table of boards. **Grep it; don't read it whole.** |
| `.claude/skills/nba-sgp-fv/` | The scanner engine, despite the name. `scan.py` (Novig boards, all sports), `scan_kalshi.py`, `scan_polymarket.py`, `scan_prophetx.py`, `scan_books.py`; `book_util.py` (helpers no book owns, shared by the scanners), `depth.py` (a book's side walked to $1,000), `book.py` (what a book must supply to the shared slip builders: one `Book` a scanner), `builds.py` (the slip builders every book runs), `kalshi_api.py` (Kalshi's client and account reads), `price.py` (copula, shrinkage, double-doubles), `novig.py` / `novig_live.py` (Novig REST and websocket), `kalshi_live.py` / `poly_live.py` (Kalshi's and Polymarket's websockets), `live_books.py` (reads the three feeds' files), `book_lists.py` (Kalshi's, Polymarket's and ProphetX's market lists as their feeds read them, for the scanners in place of REST), `px_list.py` (ProphetX's lists read once a minute), `leg_refresh.py` (every leg priced again every minute), `pinnacle.py`. Also the `/nba-sgp-fv` skill. |
| `.claude/skills/nba-sgp-fv/wide.py` | The wide scan: on Novig, any two teammates' legs (NBA, NFL, NHL) or any two of a college basketball game's lines, less what the app's builds ask; a play is where Novig's own r sits far from the real one. Run from outside the server (a Claude session, its own IP and Novig budget), never by it. Reads the app's Live FVs with the read key. |
| `.claude/skills/nba-ast-pts-sgp/sgp.py` | Shared math (`prob`, `american`, `joint`, `nppf`…) imported by `price.py`. |
| `.claude/skills/novig-wide-scan/SKILL.md` | The second scanner's standing instructions (what a run does, how it reports). The scanner project only says "run the novig-wide-scan skill", so they are changed here. |
| `.claude/skills/novig-promo/` | The promo finder (`promo.py`, `SKILL.md`): a simple Novig slip for a promo token (Parlay+: the parlay fee taken off; a profit boost), off the app's own Novig slips (`GET /api/nba/novig-slips`, `server.js nvNovigSlips`, the read key). Run from a Claude session when Max sends a promo, never by the server. |
| `.claude/skills/{nba-pts3-daily,novig-tennis-scan}/` | Other skills; `tennis.py` is the tennis model. |
| `kalshiAccounts.js` | Kalshi group members: encrypted key vault, invites, the pooled-key split (`docs/kalshi_group_plan.md`). |
| `pushAlerts.js`, `public/sw.js`, `public/utils/push.js` | Phone alerts (Web Push): each phone's own Min EV, books and sports; a new slip over it is pushed once. The bell in the tab bar, the owner's only; the site installs to a Home Screen (`public/manifest.webmanifest`). |
| `novigAlerts.js`, `slip_image.py` | Discord alerts for every book's plays; each message carries a picture of the slip that `slip_image.py` draws (Pillow, `fonts/` Inter). |
| `synth.js` | The Synth tab's pairing and arithmetic: two slips that split a leg Over and Under, bet together as the leg they share. Routes `/api/nba/synth`, `/api/nba/synth-fetch` in `server.js`; page `public/synth.html`. |
| `paperTrade.js` | The paper account: after each Kalshi or Polymarket pass it decides by its `RULES`, keeps paper tickets, grades them off box scores. Page: `public/paper.html` (from My bets). |
| `nhlLineStudy.js` | Daily Faceoff's lines on the saved NHL pair slips against the shift charts that night (12-18): how much ice pairs listed together really shared, beside the share we priced at. `[nhl-lines]` in the log daily (`server.js nvNhlLineLog`), `/api/nhl/line-study` (`scanDb.nhlLineRows`). Reads only. |
| `calibration.js` | The model check (12-18): every slip the box scores settled, at its last reading before the start, our chance beside how often it hit: by chance band, the EV shown, the r, sport, build; each leg by itself. Route `/api/calibration` (`scanDb.calibRows`), page `public/calibration.html` (from My bets). Reads only. |
| `scanDb.js` | Postgres (`DATABASE_URL`): `bets`, `slips`, `scans`, the `scan_ev` view; the paper account's `paper_tickets`, `paper_marks`, `paper_passes`, `paper_ev`. Does nothing without the variable. |
| `betExport.js`, `boxScores.js` | Bet export; grading slips off box scores. |
| `legFair.js`, `legFairWorker.js` | A slip priced at its legs' newest reads, on the server and for the pages (the JS side of `scan.refair`; `moveJoint` must agree with `book_util.forced_again`). Its joints are kept once worked out, and the three-leg ones are worked out on worker threads (`server.js nvTriWarm`) so a read of a board does not hold the server. |
| `public/utils/grade.js` | The play rating, A+ to F, on each row and in the open slip (12-18): bankroll growth at the QK stake, then notches for the fair's books, the dollars behind the thinnest leg's fair (`L.liq`, `server.js nvLegBooks`: each counted book's thinner side, the whole book within 15c of its top, `depth.side_usd`), how much the EV leans on the r, how far off the game is, the trend, the sportsbooks' prices beside our fair. Shown only. Not the price's age (Max: "That'll change constantly") or the makers' count ("I don't care about makers thing"). |
| `legTrail.js` | Every leg's fair kept every 5 minutes for two hours (`leg_trail.json`), so a slip's page says which way its fair and its legs' are moving (`server.js nvTrend`, `utils/slipview.js slipTrend`, `legTrend`). Shown only. |
| `lineKey.js`, `.claude/skills/nba-sgp-fv/line_key.json` | The one key every book's NBA game-line wording is matched on (Novig, Kalshi, Polymarket, ProphetX, Pinnacle, Pikkit; every team's names). `game_lines.py` prices the NBA Team board's game-line legs off Novig's, Kalshi's and Polymarket's books (`book_util.line_fair`); `python3 game_lines.py --cover` lists what each book has and what the key can't read. |
| `scripts/` | Data fetchers (`*_fetch_*`, `*_correlations.py`, run daily by CI), and the checks (`*_check.*`, `*_e2e.js`). `scripts/fixtures/` holds stand-ins for Novig, Kalshi and the Python scripts. `scripts/_write.py` writes data files only when the content changed. |
| `public/` | Plain HTML pages, no build step. `nba_scan.html` = every scan board (Novig/Kalshi/Polymarket/ProphetX tabs). `scanner.html` = Auto-scan. `live_fv.html` = Live FVs (every leg's live fair and its books). `best.html` = Compare. `synth.html` = Synth. `open_bets.html`, `bet_review.html` = My bets, Bet history. `kalshi_group.html`. `index.html` = the tab bar; each tab is one of these pages in a frame. `nba*.html`, `nfl.html`, `nhl.html` = correlation viewers. `public/utils/` = shared browser JS and CSS: `slipview.js` / `slipview.css` draw a slip's row, ticket, legs and other venues for every book tab (and Compare, as it moves onto them); `bar.css` (page header, toolbar, the outline button, the Min EV box: every page), `theme.css`, `rows.css`, `fmt.js`, `booklogos.js`, `legtext.js`, `boardnames.js`, `kalshialt.js`, `legbooks.js` (the other books' prices under a leg: shown, not in the fair value). The sport tabs as pills with league logos: `fmt.js sportPills`, `public/logos/leagues/`. Team logos beside a game: `fmt.js gameLogos`, `public/logos/teams/` (college: `collegelogos.js`, soccer: `soccerlogos.js`, both written by `scripts/college_logos_fetch.py`). A look or behaviour change goes to every tab (Max, 12-8: "ALWAYS do everything to all tabs. consistency is key."). |
| `public/data/*.json` | Generated data (correlations, game logs, aggregates). Rewritten daily by `.github/workflows/refresh-data.yml`; don't hand-edit. |
| `novig-kit/` | A standalone Points + Threes kit for Claude in Chrome. Not used by the server. |
| `docs/` | Design notes: `kalshi_group_plan.md`, `novig_live_feed.md`, `live_books_plan.md` (one fair value a leg off Novig, Kalshi and Polymarket, every minute), `nba_builds_plan.md`. |
| `CHANGES.md` | The changelog (~9,500 lines, 1.2 MB). **Grep it; don't read it whole.** Newest session first. |
| `TESTING.md`, `LOCAL_RUN.md` | Check list, running at home. |
| `novig_3s_combos.xlsx`, `share/` | Old artifacts. Leave them alone. |

## 8. Feature switches (environment variables)

(Moved here from `CLAUDE.md` 12-18, as it was.)

Feature switches are environment variables. With one unset, its feature is off and the rest works:
- `NOVIG_SCAN_KEY` is the scanner passcode. With none, the scanner is off.
- `KALSHI_TAB_KEY` (8+ chars) is the Kalshi boards and Bet button. It needs `KALSHI_KEY_ID` / `KALSHI_PRIVATE_KEY`.
  `KALSHI_ASK_USD` (500; $100 until 12-11): the dollars every Kalshi request for quote on a pass, ↻ and Fetch PM asks for.
- `KALSHI_VAULT_KEY` turns on the Kalshi group.
- `KALSHI_WIFE_KEY_ID` / `KALSHI_WIFE_PRIVATE_KEY` turn on the Wife button: the owner's Kalshi Bet on a second account.
  That key only ever places bets; it never scans or prices.
- `POLYMARKET_KEY_ID` / `POLYMARKET_SECRET_KEY`, `PROPHETX_ACCESS_KEY` / `PROPHETX_SECRET_KEY` turn on those books.
  `POLY_COMBO_CAP` (3,000) is Polymarket's weekly allowance of new combos, from Monday 00:00 UTC.
  `POLY_API_REBATE` (a share, e.g. 0.7): counts Polymarket's API taker rebate in a combo's price. Unset, it is not
  counted: the price is on the whole fee (Max, 12-10: "No."). The 12-11 1:00 PM ET p^8 combo term starts by itself.
- `NOVIG_READ_KEY_ID` / `NOVIG_READ_KEY` turn on the live websocket feed. `NOVIG_QUOTE_BURST` / `NOVIG_QUOTE_RATE` set the quote budget. Novig keeps its keyless quote at a burst of 10, then 1 a second an IP, and will not raise it (12-10);
  a price is reused by every script until its expiry, about 30 s (`novig.parlay`, `novig_quote_cache.json`; `NOVIG_QUOTE_CACHE=0` turns that off).
  `NV_CYCLE_GAP_S` (5): Auto-scan's pause between two Novig passes. `NV_NEAR_H` (8) / `NV_FAR_MIN` (90): a Novig Auto-scan pass prices
  only today's games (to Auto-scan's midnight) and those starting in the next 8 hours, and the board's whole window every 90 minutes (`server.js nvNearPlan`; `NV_NEAR_TODAY=0` drops today's later games back to the 8 hours).
  Sunday mornings to `NV_SUNDAY_END_H` (13, 1 PM) a Novig NFL pass prices one kickoff window, the earliest every other
  pass, and NFL goes first (`server.js nvKickWindows`, 12-13); `NV_SUNDAY_NFL=0` turns that off.
- `LEG_DEPTH_USD` (1000): each side of a leg's book is walked until this many dollars of a taker's stake are filled,
  and priced at their average (`depth.py`); 0 prices off the top again. `LEG_DEPTH_RANGE` (0.15): only levels within
  this far of a side's best price are walked (orders far out are not the market's price; 0 = no limit). `NOVIG_BOOK=0` puts Novig's feed back on the
  `bbo` channel (the best bid alone; its legs then priced off the top). With a feed down, the catalog and the REST
  listings give the top alone, so those legs are priced off the top. `python3 scripts/depth_report.py` (on the
  server) says how far each book's legs moved.
- `NOVIG_QTY_UNIT` (0.01): Novig's `qty` is in cents of payout; every read of it is made contracts (`depth.novig_qty`, 12-17). 1 reads it as contracts, as before.
- The Kalshi and Polymarket live feeds start with those books' keys. `KALSHI_LIVE=0` / `POLY_LIVE=0` turn them off,
  `BOOK_LIVE=0` stops the scanners reading them. The feeds also save the market lists they read (`book_lists.py`); the scanners and Fetch PM read those
  in place of REST while under `BOOK_LIST_MAX_AGE_S` (300) old. `BOOK_LIST=0` turns that off. `px_list.py` does the same for ProphetX (no websocket: its lists every `PX_LIST_REFRESH_S`, 60) with
  the ProphetX keys; `PX_LIST=0` turns it off. `LEG_REFRESH_S` (60) is how often every leg is priced again;
  `LEG_REFRESH=0` turns that off. `LEG_STALE_S` (1200): a ↻ reads a slip's legs again, not price only, where a leg
  has had no live read (no tight book) for this long. While the Novig feed is live, legs are also priced again as soon as a run is
  done, at most every `LEG_FAST_S` (5) seconds; `LEG_FAST=0` turns that off.
- `FV_TREND=0` turns off the fair value's trend on a slip's page (on unless 0). `FV_TREND_STEP_S` (300): how often every leg's fair is kept;
  `FV_TREND_LEG_PTS` (1.5): the points of chance a leg must move in 30 minutes to say so; `FV_TREND_SLIP_PCT` (2): how far, in percent, a slip's chance must be off an hour ago's.
- `NOVIG_VOID=0`: Novig's slips with a two-way 1H ML (college, the NBA Team board's game lines, the NFL's prop + 1H
  moneyline) are priced given no tied half again. On unless 0: a tied half voids the leg and the slip pays at the leg's
  fair market value, counted in the fair (`scan.void_fold`, `tie_half`, `nfl_tie_half`, the row's `void`). `NOVIG_PUSH_FMV` (unset: the leg's own fair chance) pins the value a tied half's leg settles at, e.g. 0.5.
- `NHL_LINE3=0` turns off Novig's three-leg NHL slips: the three forwards of one line tonight, each a leg at 1+ (all three
  1+ points; each one's goal with the other two's points; `scan.nhl_line3_candidates`, 12-17). `NHL_LINE3_LINES` (f1,f2):
  the lines built; `NHL_LINE3_MAX_FAIR` (700): the longest fair value; `NHL_LINE3_FIX` (0.96): the cut on the three r's joint.
- `NHL_LINES_KEEP=0` stops keeping each new version of a team's Daily Faceoff lines (`nhl_tonight.keep`,
  `nhl_lines/history.jsonl` in the state directory; 12-18). Daily Faceoff keeps no past lines; this is the record.
  `NHL_LINE_STUDY=0` stops the `[nhl-lines]` log (`nhlLineStudy.js`); `NHL_LINE_STUDY_DAYS` (30).
- `LINE_CURVE=0` turns off the NBA alt total curve: a thin rung of a game total or team total weighed against the game's
  main line moved along a normal curve (`novig.curve_mark`, `book_util.curve_book`; Max, 12-15: "Curve from the main line").
- `TRI_WORKERS` (2; 1 to 4): the worker threads that work out the three-leg slips' joints before a board is read
  (`legFairWorker.js`). 0: none, a read works them out itself (the numbers are the same, the server waits on them).
- `KEEPALIVE=0` makes the Python clients open a new connection for every request (`keepalive.py`).
  `KEEPALIVE_GZIP=0`: they ask the books for plain answers again (on unless 0: every REST answer is asked gzipped and unpacked, 12-17, for Railway's egress).
  `NV_WARM=0` stops the owner's Bet keeping a spare Python ready.
- `BOOKS_CACHE_S` (300): how long a Fetch PM keeps Kalshi's and Polymarket's lists of markets; 0 reads them every ask.
- `COMPARE_MAX_AGE_H` (1; 3 until 12-10): Compare and the book tabs do not show a price older than this many hours.
- How much each book asks a pass (12-8; `rules.BUDGETS`, each an environment variable of the same name): no board
  has a count of slips; every slip is ranked one way (`book_util.rank_slips`) and asked until the book's budget is spent.
  `NOVIG_NFL_PASS_MIN` (25), `NOVIG_NHL_PASS_MIN` (15): Novig's NFL and NHL pass time boxes (its other boards ask everything). `KALSHI_NEW_A_DAY` (700) and
  `KALSHI_NEW_A_PASS` (1,000): Kalshi's new combos a key in any 24 hours and in one pass (known combos are re-asked
  free; `KALSHI_WEEK_CAP` 5,000 in 7 days, less 300 on an Auto-scan pass). `KALSHI_REST_EV` (5) / `KALSHI_REST_EVERY` (3): on an Auto-scan pass of
  Kalshi's NBA boards a slip last priced at -5% EV or worse is asked one pass in three (`book_util.rested`, 12-16; 0 turns it off). `POLY_PASS_MIN` (15): a Polymarket pass's
  time box; its new combos are paced at what is left of `POLY_COMBO_CAP` over the days to Monday. `PX_NBA_PASS_MIN` (10),
  `PX_NFL_PASS_MIN` (15), `PX_NHL_PASS_MIN` (5): ProphetX's time boxes. `PX_QUOTE_GAP_S` (0.25): the least time between two ProphetX quote asks, all workers; a 429 doubles it (to 6 s) and answers ease it back; it and a 429's hold carry to the next pass (`px_quote_pace.json`). `PX_GIVE_UP_S` (240): a ProphetX pass stops after this long with nothing but 429s. `NV_SCAN_MAX_MIN` (150): a pass is killed after this.
- `DATABASE_URL` turns on Postgres. `QUOTES_KEEP_DAYS` (2) is how long the `quotes` table keeps a quote (0 keeps all). `PAPER_READ_KEY` (16+ chars) reads `/api/paper/history`, `/api/bets/history`,
  `/api/slips/history`, `/api/builds/stats`, `/api/calibration`, `/api/nba/live-fv` (12-17, for the wide scan) and `/api/nba/novig-slips` (12-17, for the promo finder) with no passcode, and nothing else.
- `PIKKIT_*` tune the Pikkit sync. It runs on My bets' refresh button; `PIKKIT_SYNC_MIN` makes it run by itself too.
- `BOOK_PRICES=0` turns off the other books' prices under a leg (the read-ahead of Pikkit's books and the line on the
  pages; on unless 0). The read-ahead is last in Pikkit's line: it asks only while under two thirds of the budget (40 of
  `PIKKIT_MAX_5MIN`'s 60; `PIKKIT_AHEAD_SHARE`, 0.67; a third until 12-17) has gone in 5 minutes, never while a bets' sync runs.
  The slips' EV decides who is asked first (Max, 12-17: "pull all FVs for lines we have high EV combos for"): the players
  and games on a slip at `PIKKIT_LINE_MIN_EV` or better with no read in the last hour, the best slip's first, then the rest;
  a player is asked his slips' own lines alone (4 a stat at most; a stat no slip is on is not asked), a game its slips' best
  `PIKKIT_LINE_WANT` (10) lines. `PIKKIT_SHARP_LINES` (2; a player on no slip, the probe) and
  `PIKKIT_GAME_LINES` (3): the lines of a stat or a game market asked; `PIKKIT_BG_GAP_MS` (3000): its spacing;
  `PIKKIT_AHEAD_MIN` (10): how often it goes round; which games it reads is `pkWindow.js` (tonight's, else the next
  day's; the NFL's week to Monday night: `node scripts/pk_window_check.js`); `PIKKIT_LINES_TTL_MIN` (20): when a player is read again; `PIKKIT_LINES_SHOW_H` (6): how old a read is still shown (its age on the line past an hour).
  `PIKKIT_SLIP_PLAYERS` (8; 1 until 12-17): that many players' picks in one bet slip, one player a game (three players
  together are seen priced by Pikkit, 12-17; a slip it does not price whole halves the number for the round and says so in the log).
  Game lines, every sport (NBA, NFL, NHL, CBB, CFB, soccer's goals), are read in one round (`server.js nvPkLineRound`):
  only games with a slip at `PIKKIT_LINE_MIN_EV` (0, in %) or better, `PIKKIT_LINE_GAMES` (16) a round, only the slips'
  own lines, the games' picks in shared slips, one pick a game, `PIKKIT_LINE_SLIP` (10) games a slip. Players are read
  for the NBA, NFL and NHL; each read is marked with its league.
- `BOOK_FV=0` takes the sportsbooks' price out of a college game line's fair value (on unless 0; `BOOK_PRICES=0` does too).
  The server writes `book_lines.json` once a minute: a college line a slip is on, by its Novig outcome, Pinnacle's and FanDuel's
  no-vig price where either has it, else three books' average. `BOOK_FV_MAX_AGE_MIN` (90): how old the Pikkit read may be,
  `BOOK_FV_NEAR_MIN` (30) inside 3 hours of the start. Not counted beside a deep exchange book, or 0.15 from the exchanges' fair.
- `INJURY_REPORT=0`: ESPN's and the NBA's injury reports are not read (no player's rows hidden as out). For the checks, which set it: they need no network.
- `PUSH=0` turns phone alerts off. `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` are the push keys (unset, a pair is made and kept
  in the state directory: it must be a volume, or phones switch on again after a redeploy). `PUSH_BATCH_S` (30),
  `PUSH_MAX_HOUR` (12), `PUSH_MIN_EV` (10, a new phone's bar), `PUSH_BET_SHARE` (0.9: a slip with that share of its QK $
  already bet, or flagged, is not pushed), `PUSH_DRY_RUN=1` (to the log only).
- `DISCORD_WEBHOOK_URL` is where the alerts post; `ALERTS_ENABLED`, `ALERTS_AUTO`, `ALERTS_DRY_RUN`, `ALERT_SPORTS`,
  `ALERT_MIN_EV` tune them (`novigAlerts.js`).
- `KALSHI_BET_MAX` / `POLY_BET_MAX` cap one Bet's dollars on the server (no cap unset).
- `BET_SLIP_PCT` (3; 1 until 12-18): how far under the page's price a Kalshi or Polymarket Bet still takes a maker's
  answer (`server.js nvBetMinX`). Never under today's fair value. One within 1% is taken at once; one further under only near the end of the wait.
- `OWNER_UNIT` (500): the owner's dollars a unit (Max, 12-17: "Change my units to $500. Just mine"). Group members stay at $250.
  `/api/kalshi/group/me` says the caller's (`me.unit`); the pages keep it on the device (`utils/fmt.js unitNow`, `unitAsk`).
- `POS_REVIEW=0`: the cards' own pricing of open bets stops (`server.js nvPosFair`: My bets' review run in the background
  at most every 5 minutes while My bets' own is older, so a bet no slip on the board is shows its fair value); the cards
  then take My bets' last review alone, as before 12-15.
- `NV_NIGHT_KALSHI=0` turns off the owner's Kalshi read at midnight (`NV_NIGHT_TZ`, America/Chicago; `server.js nvNightKalshi`):
  his settlements and whole history, a ledger bet given the account's dollars and price where it is the combo's only one.
- `BET_SEEN_MIN` (30): every board shows the newest price any board has for a slip's legs on a book (`server.js nvSeenCap`); a Bet refused for its price counts as one, and for this long its offer is said under the slip where a scan since shows more (kept in `bet_seen.json`); 0 turns that off.

Never print, log or commit a key's value.
