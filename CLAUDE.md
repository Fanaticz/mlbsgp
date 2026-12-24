# CLAUDE.md

Read this first. It says what the app is, where things live, how to check a change, and the house rules.
`PROJECT_OVERVIEW.md` has the longer tour and the pricing math.

## What this is

A private +EV parlay tool for Max and a small group. It prices same-game parlays (and a few cross-game slips) for
NBA, NFL, NHL, college basketball and football, soccer and tennis (Novig's Tennis board, 12-11). It ranks them by EV against what each
book or exchange pays: Novig, Kalshi, Polymarket US and ProphetX. (MLB and DraftKings were taken out 12-8.) It also keeps Max's bets, and each
group member's, in one ledger (Pikkit sync, Kalshi and Polymarket account history, a Postgres copy).

Fair value is the same idea everywhere:
- each leg's fair chance comes from the exchanges' own two-way books on it, devigged worst case: Novig's, Kalshi's
  and Polymarket's, each side walked to $1,000 and averaged by the dollars at each level (12-10, `depth.py`; which
  books count, the 5c rule, is still read off the top of the book), each that is tight weighed by its size over its width (`book_util.depth_fair`: one rule for a
  prop and a game line, 12-9; the other exchanges' books on a game line come off their live feeds: NBA, NFL, NHL and
  college basketball's and football's lines). The pages show which books priced each leg (`fvb`, `server.js nvLegBooks`; `node scripts/fv_books_check.js`). No sportsbook and no Pinnacle, except soccer, which is Pinnacle's no-vig price
  (Max, 12-9: "Only FV we use pinny for is soccer"), and a college basketball or football game line, where the
  sportsbooks' no-vig price (through Pikkit) counts as one more book while no exchange book on the line is deep (Max, 12-17:
  "for far our games, like CFB, its a good help for FV, where the liquidity might be low on PMs"; `book_fv.py`,
  `book_util.line_fair`'s "books", `server.js nvBookFvWrite`; the leg's `fvb` says "books"). The `/nba-sgp-fv` skill can still take a pasted Vulture or book price.
  The sportsbooks' prices on a leg (FanDuel, DraftKings, Pinnacle ... through Pikkit) are SHOWN under it and never used
  (Max, 12-9: "i liked showing the FVs from the other books. i just dont know if i want them used"); since 12-18 the play rating reads them, "if FV from book matches, another indicator", and nothing else does): the server reads
  them ahead and writes them on the row it sends a page (`server.js nvLegNotes`, `L.sharp`; the line is
  `public/utils/legbooks.js`: "other books (not in fair)"). No scanner reads them and there is no route for one to
  ask; `node scripts/book_prices_check.js` holds that. `BOOK_PRICES=0` turns the read and the line off.
  A book more than `BOOK_PRICES_FAR` (0.15, in chance) off the leg's fair is left off the line: a wrong read (`nvNoteNear`).
  One thing still reads a book outside that rule: tennis is a score model fitted to Pinnacle's lines. FanDuel's cap
  on a shifted double-double leg was taken out 12-9 (Max: "remove"; `books.py` is gone). The Ladder boards
  were taken out 12-9 (Max: "We don't use ladder board"); an old bet's board name (`ladder`, `nflladder`) stays in the ledgers.
- a correlation r comes from game logs. It is shrunk toward a league or role prior.
- the legs are joined with a Gaussian copula.
- EV% is `p_joint × decimal payout − 1`. Stakes are quarter Kelly with **$250 units** for everyone, Max too (his was
  $500 on 12-17 only; `OWNER_UNIT` moves his alone: `server.js nvUnitOf`, `utils/fmt.js unitNow`). Rows carry `qk` in units; each page multiplies by its viewer's unit.

## Map

| Where | What |
| --- | --- |
| `server.js` (~9,500 lines) | The whole Express server: static pages, every `/api/*` route, the scan boards, Auto-scan, bet ledgers, Pikkit, the Kalshi group. It starts each Python script as a child process and reads its JSON lines. `NV_BOOKS` near the top is the one table of the four books (script, key names, feed, Bet time box); `NV_BOARD_DEFS` is the one table of boards. **Grep it; don't read it whole.** |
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
| `calibration.js` | The model check (12-18): every slip the box scores settled, at its last reading before the start, our chance beside how often it hit: by chance band, the EV shown, the r, sport, build; each leg by itself; our chance scored against no r and against each book's price (`versus`, 12-22). Route `/api/calibration` (`scanDb.calibRows`), page `public/calibration.html` (from My bets). Reads only. |
| `sideStudy.js` | Overs against Unders through the day (12-23): every prop line's fair at 8, 10, noon and 3 (Chicago) against its close, off the depth study's record. Route `/api/side-study` (`scanDb.sideStudyRows`), the end of `public/calibration.html`. Reads only. |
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
| `CHANGES.md` | The changelog (~19,000 lines, 2 MB). **Grep it; don't read it whole.** Newest session first. |
| `TESTING.md`, `LOCAL_RUN.md` | Check list, running at home. |
| `novig_3s_combos.xlsx`, `share/` | Old artifacts. Leave them alone. |

## Run

```bash
npm ci && pip install -r requirements.txt   # Node ≥18, Python 3 (cryptography, Pillow)
npm start                                    # http://localhost:3000
```

Deploy: Railway builds from `main` (`nixpacks.toml`; `Dockerfile` also works). State that must outlive a redeploy
(boards, ledgers, the Bet button's off switch, Kalshi group vault) is written to `NBA_DATA_DIR`, else `/data/nba`,
else the temp dir. The server logs at boot whether that is a mounted volume.

Feature switches are environment variables. With one unset, its feature is off and the rest works:
- `NOVIG_SCAN_KEY` is the scanner passcode. With none, the scanner is off.
- `KALSHI_TAB_KEY` (8+ chars) is the Kalshi boards and Bet button. It needs `KALSHI_KEY_ID` / `KALSHI_PRIVATE_KEY`.
  `KALSHI_ASK_USD` (500; $100 until 12-11): the dollars every Kalshi request for quote on a pass, ↻ and Fetch PM asks for.
- `KALSHI_VAULT_KEY` turns on the Kalshi group.
- `KALSHI_WIFE_KEY_ID` / `KALSHI_WIFE_PRIVATE_KEY` turn on the Wife button: the owner's Kalshi Bet on a second account.
  Its Bets are listed on the cards with the owner's (12-21, `server.js nvP2Add`, `p2_open.json`).
  That key only places bets, except while `KALSHI_POOL_UNTIL` (a time, ISO) is ahead: until then it and the owner's own
  key are in the Kalshi scans' pool (`kalshiAccounts.js poolDay`; Max, 12-19: "turn my [key] and my p2 scanners on for today").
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
  this far of a side's best price are walked (orders far out are not the market's price; 0 = no limit). `LEG_DEPTH_NEAR` (0.03; Max, 12-22: "change walk to 3c"): only levels within this far of the best count in the price; the contracts are still the whole walk's; 0 = as far as the walk. `NOVIG_BOOK=0` puts Novig's feed back on the
  `bbo` channel (the best bid alone; its legs then priced off the top). With a feed down, the catalog and the REST
  listings give the top alone, so those legs are priced off the top. `python3 scripts/depth_report.py` (on the
  server) says how far each book's legs moved.
- A book priced off its top, not walked, says so (12-19): Live FVs and each tab mark the leg "top" (`leg_fv.json`'s
  8th element, `server.js nvLegBooks`' `fvtop`); the log has "[fv-top] <board>: ..." a pass, "[leg-refresh] full run: ..."
  while the refresh has trouble, "novig_live: past the 8192 cap ..." and "poly_live: N of M markets left out".
  Novig's feed watches the boards' own markets first (`novig_live.Feed.plan`; its status file's `held`, `board`, `past`).
- `NOVIG_STREAM_CONNS` (4; 1 to 8): the websocket connections Novig's feed holds (12-20). Novig's cap on watched markets
  is a connection's (8,192 at the base tier, read from `/v3/limits`), so four watch four times as many; one file, the readers
  unchanged. A further one that Novig will not open, or counts against the same cap, is given up and said in the log.
- `PROP_NEAR_SPREAD` (0.08): a prop's book wider than the 5c rule and within this counts beside a tight book that is
  deep (Novig's, or an exchange's of 500 or more), at its own weight, size over width; never by itself, and not beside
  thin books alone (`scan.two_books`; Max, 12-20: "Maybe for play props, increase it?"). 0: only the tight books, as before.
- `DEPTH_STUDY=0` turns off the depth study's record (12-19; on unless 0, and only with a database): each leg's fair with
  its counted books at the top, $250, $500 and $1,000 (`leg_refresh.study`, `depth.STUDY`), kept in `depth_study`
  (`server.js nvDepthStudy`, `scanDb.depthStudy`) every `DEPTH_STUDY_STEP_S` (1800; 5 minutes in the last hour) it
  changed, in the `DEPTH_STUDY_AHEAD_H` (24) hours before the start, for `DEPTH_STUDY_DAYS` (14). Nothing prices off it.
- `BOOK_STUDY=0` turns off the book study's record (12-21; on unless 0, only with a database and `BOOK_PRICES`): each leg's own
  side at our fair beside the sportsbooks' no-vig price on its line (`server.js nvBookStudy`, `scanDb.bookStudy`, the
  `book_study` table), every `BOOK_STUDY_STEP_S` (1800; 5 minutes in the last hour) it changed, in the `BOOK_STUDY_AHEAD_H` (24)
  hours before the start, for `BOOK_STUDY_DAYS` (30). `GET /api/book-study` (the read key too) sets it against each leg's close. Nothing prices off it.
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
- NHL teammates on Novig alone (12-22, `rules.py`, not environment variables): `nhl_new_line` 1, two forwards on one F1 or F2 tonight are asked whatever their past together
  (a pair new to its line has `nhl_new_cut`, 0.03, off its r and says "new line"); `nhl_zero` 1, 0 points + 0 points too (`builds.nhl_mate_pair`, `scan.nhl_mate_candidates`).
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
  `NOVIG_NFL_PASS_MIN` (25), `NOVIG_NHL_PASS_MIN` (15): Novig's NFL and NHL pass time boxes (its other boards ask everything). `NOVIG_REST_EV` (5) / `NOVIG_REST_EVERY` (3) / `NOVIG_REST_MOVE` (0.5): on a Novig Auto-scan pass a slip last priced
  at -5% EV or worse is asked one pass in three, and at once when a leg's fair value has moved half a point of chance since it was last asked
  (`book_util.novig_rests`, 12-22; `NOVIG_REST_EVERY=0` turns it off; its row stays on the board; a Fetch and a Rescan ask everything). `KALSHI_NEW_A_DAY` (700) and
  `KALSHI_NEW_A_PASS` (1,000): Kalshi's new combos a key in any 24 hours and in one pass (known combos are re-asked
  free; `KALSHI_WEEK_CAP` 5,000 in 7 days, less 300 on an Auto-scan pass). `KALSHI_REST_EV` (5) / `KALSHI_REST_EVERY` (3): on an Auto-scan pass of
  Kalshi's NBA boards a slip last priced at -5% EV or worse is asked one pass in three (`book_util.rested`, 12-16; 0 turns it off). `POLY_PASS_MIN` (15): a Polymarket pass's
  time box; its new combos are paced at what is left of `POLY_COMBO_CAP` over the days to Monday. `PX_NBA_PASS_MIN` (10),
  `PX_NFL_PASS_MIN` (15), `PX_NHL_PASS_MIN` (5): ProphetX's time boxes. `PX_QUOTE_GAP_S` (0.25): the least time between two ProphetX quote asks, all workers; a 429 doubles it (to 6 s) and answers ease it back; it and a 429's hold carry to the next pass (`px_quote_pace.json`). `PX_GIVE_UP_S` (240): a ProphetX pass stops after this long with nothing but 429s. `NV_SCAN_MAX_MIN` (150): a pass is killed after this.
- `DATABASE_URL` turns on Postgres. `QUOTES_KEEP_DAYS` (2) is how long the `quotes` table keeps a quote (0 keeps all). `PAPER_READ_KEY` (16+ chars) reads `/api/paper/history`, `/api/bets/history`,
  `/api/slips/history`, `/api/builds/stats`, `/api/calibration`, `/api/book-study`, `/api/depth-study`, `/api/side-study`, `/api/nba/live-fv` (12-17, for the wide scan) and `/api/nba/novig-slips` (12-17, for the promo finder) with no passcode, and nothing else.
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
- `OWNER_UNIT` (250): the owner's dollars a unit (Max had $500 on 12-17, then "back to $250" on 12-18). Group members stay at $250.
  `/api/kalshi/group/me` says the caller's (`me.unit`); the pages keep it on the device (`utils/fmt.js unitNow`, `unitAsk`).
- `POS_REVIEW=0`: the cards' own pricing of open bets stops (`server.js nvPosFair`: My bets' review run in the background
  at most every 5 minutes while My bets' own is older, so a bet no slip on the board is shows its fair value); the cards
  then take My bets' last review alone, as before 12-15.
- `NV_NIGHT_KALSHI=0` turns off the owner's Kalshi read at midnight (`NV_NIGHT_TZ`, America/Chicago; `server.js nvNightKalshi`):
  his settlements and whole history, a ledger bet given the account's dollars and price where it is the combo's only one.
- `BET_SEEN_MIN` (30): every board shows the newest price any board has for a slip's legs on a book (`server.js nvSeenCap`); a Bet refused for its price counts as one, and for this long its offer is said under the slip where a scan since shows more (kept in `bet_seen.json`); 0 turns that off.

Never print, log or commit a key's value.

## Checks

No test runner. Each check is a script that prints a final "PASS" line, needs no network and no real key, and
takes seconds. Run the ones for the area you touched before pushing, and say in `CHANGES.md` which you ran.

| Touched | Run |
| --- | --- |
| Kalshi group, boards, Compare, Auto-scan, splitting passes | `node scripts/kalshi_group_e2e.js`, `node scripts/kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py`, `python3 scripts/kalshi_ask_size_check.py` (Kalshi's quotes asked for $500), `node scripts/poly_adopt_e2e.js` (Compare's Polymarket Bet on another book's slip), `node scripts/kalshi_adopt_e2e.js` (the same for Kalshi: the slip on the Kalshi tab, with Bet), `node scripts/board_twins_check.js` (a slip on a board once, whatever the order of its legs: `server.js nvRowPut`, `nvDropTwins`), `python3 scripts/kalshi_game_lookup_check.py` (an NBA game-line slip's Kalshi markets by its line keys), `node scripts/fetch_pm_check.js` (Fetch PM, ↻, Bet and My bets when the phone gives up on the answer), `python3 scripts/books_busy_check.py` (a book that turns Fetch PM away), `python3 scripts/books_ladder_check.py` (Fetch PM: Kalshi and Polymarket turn down a line they don't list, at once), `python3 scripts/px_event_check.py` (Fetch PM's ProphetX ask sends the game's id as a number), `python3 scripts/books_cache_check.py` (their market lists kept between asks), `python3 scripts/scan_hold_check.py` (the scans make way for a Fetch PM), `python3 scripts/poly_week_check.py` (Polymarket's week of new combos), `node scripts/bet_refused_check.js` (a Bet refused for its price: the new price on the card), `node scripts/bet_seen_check.js` (the newest price for a slip's legs on every board, a Bet's offer included; one NHL line max on every page; a slip with money on it unfolded on Compare), `node scripts/compare_unders_check.js` (Compare's Under slips, each a line), `node scripts/compare_file_bet_check.js` (a tracker's bet holds only its own slip on Compare's card under Min EV), `node scripts/novig_bet_slip_check.js` (a bet's slip under Min EV listed under its card's plays on the Novig tab, however the bet came in), `node scripts/kalshi_file_bet_check.js` (a Novig bet on a Kalshi slip counted in its card's header, a row with no player id too), `node scripts/compare_switch_check.js` (Compare's sport tabs: each sport's last list at once, no jump), `node scripts/flag_carry_check.js` (an "I bet" flag set on one book's tab shows on Compare and the others), `node scripts/compare_speed_check.js` (Compare with 2,200 slips: a redraw stays quick, each name's bets counted once), `node scripts/kalshi_tab_speed_check.js` (the Kalshi NBA tab with 2,400 slips: a redraw stays quick), `node scripts/rescan_floor_check.js` (a card's Rescan: only the slips it shows, at −1% EV or better), `node scripts/rescan_game_check.js` (a card's Rescan with a name searched: every slip of the whole game), `node scripts/rescan_stop_check.js` (a Rescan pressed again while it runs is off at once, a card's, a slip's or the top 10; the server's queue), `node scripts/stay_drop_check.js` (a slip's ↻ under Min EV: off the board with its card, but for its open page), `node scripts/page_top_check.js` (the tab page back at the top on a phone, `index.html pinTop`; a PC's frame down to the window's bottom, `fitFrame`), `node scripts/frame_blank_check.js` (a tab's frame left with no page loaded again by itself, `index.html frameWatch`), `node scripts/price_link_check.js` (a phone's price box a link on Novig and ProphetX) |
| What a redeploy leaves on the volume (`server.js nvStateSweep`, the `[state]` line in the log: what is on it, at start and hourly; `novig_live.py write_markets`) | `node scripts/state_sweep_check.js` |
| How fast the server answers with a full slate: `legFair.js`'s kept joints, `legFairWorker.js`, `server.js nvTriWarm`, the boards' save (`nvSaveBoards`), a page's reads while it is not on screen or one is still on its way (`utils/fmt.js frameShown`, `onShown`; `nba_scan.html poll`'s `READ`) | `node scripts/server_speed_check.js` (5,250 slips on the Kalshi NFL tab, three devices reading: a small request beside them does not wait; the numbers the same with and without the workers; about a minute and a half), `node scripts/leg_fair_check.js` |
| A card's bet dollars on the first draw (the last account read kept on the device: `utils/fmt.js posKept`, `posKeep`; `nba_scan.html kposSet`, `pposSet`; `best.html` the same) | `node scripts/bets_first_draw_check.js`, `node scripts/flag_carry_check.js` |
| My bets drawn at once off the last pricing kept on the device (`open_bets.html obKept`, `obKeep`) | `node scripts/open_bets_first_draw_check.js`, `node scripts/open_bets_live_check.js` |
| The "I bet" flags shared by a login's devices (`server.js nvLedgerNotesOut`, `nvNoteGone`; `utils/fmt.js pullNotes`, `noteGone`) | `node scripts/notes_sync_check.js`, `node scripts/flag_carry_check.js`, `node scripts/bet_books_e2e.js` |
| The play rating (`utils/grade.js playGrade`, `gradeBadge`, `gradeBox`; `gradeOf` on the book tabs and Compare) | `node scripts/play_grade_check.js`, `node scripts/fv_books_check.js` (a leg's `liq`) |
| The same money in on a game on every tab: a bet made in Kalshi's or Polymarket's own app on the server's list by game (`server.js nvPosHeld`, `nvPosBets`, `nvLegsOn`; `utils/fmt.js offCounted`, `gameMore`, `gameRest`, `gameIs`), a Bet's note let go once its position is read (`best.html shown`, `nba_scan.html kbetOn`) | `node scripts/card_money_match_check.js`, `node scripts/game_card_check.js`, `node scripts/leg_cap_check.js` |
| Every bet a card's header counts on one of its rows (`nba_scan.html placeBets`, `posBet`, `lineBets`, `betOnSlip`); the accounts read again when the page is back on screen (`kposLoad`, `posLoad`, `server.js nvPosTtl`) | `node scripts/card_bets_listed_check.js` |
| A bet's row under a card worded as its slips, no player's name (`utils/legtext.js legTextOn`; both `offLine`s) | `node scripts/bet_row_words_check.js` |
| A Pikkit bet in words, its game and its legs under it (`utils/betwords.js betWords`; My bets, Bet history, a game card's bets) | `node scripts/game_bets_check.js` (part 9) |
| The name filter on any page (`utils/fmt.js slipFind`, `slipHit`; `utils/teamnames.js TEAM_CITY`; the All tab's `q`, `server.js nvNameHit`; the name's own cards first, `utils/slipview.js hitsFirst`) | `node scripts/name_filter_check.js`, `node scripts/search_first_check.js` (the name's cards ahead of the rest of its games), `node scripts/search_below_check.js` (a search on the All tab shows the name's slips under Min EV) |
| The login's open bets by game, listed under the game's card (`server.js nvLegsOn`, `nvLegOnKeys`, `nvBetTeams`, `nvKHeldShare` (a Kalshi bet cashed out counts no more); `utils/fmt.js legKeys`, `gameBets`, `gameOff`; `nba_scan.html gameOffs`, `best.html moneyLine`); no cap on a leg (Max, 12-23: "Remove the $500 leg cap") or a game (12-21) on any page; a stake (`nba_scan.html kbetOwn`, `sizeSub`; `best.html roomOf`) | `node scripts/leg_cap_check.js`, `node scripts/notes_sync_check.js`, `node scripts/game_card_check.js` (the game's bets under its card) |
| A live feed started again after a failed start (`server.js nvFeedRun`); a Polymarket bet's id on My bets (`nvBetFairId`) | `node scripts/feed_restart_check.js` |
| Polymarket's college race to X points (`race.py`, `scan.race_legs`) | `python3 scripts/race_check.py` |
| A team's first-half points (kind `h1tt`) on the CFB and the NBA game-line boards | `python3 scripts/cfb_h1tt_check.py`, `python3 scripts/nba_h1tt_check.py` |
| A three-way first-half winner kept apart from Novig's two-way 1H ML on Compare (`server.js nvSigs`) | `node scripts/h1_win_compare_check.js` |
| A card's header EV (`nba_scan.html pcBest`, `pcEv`, `pcStale`): the first slip's, with its age when priced before the pass now running | `node scripts/card_head_ev_check.js` |
| One card a game and its title, "Falcons @ Browns" (`utils/fmt.js rowGame`, `gameCard`, `gameNick`; `nba_scan.html cardOf`, `cardName`; Compare's cards) | `node scripts/game_card_check.js` |
| The Newest and Grade sorts on the book tabs and Compare (a feed, the play alone: `nba_scan.html FEEDSORT`, `nba_scan.html feedCards`, `feedTag`; `best.html feedDraw`; `server.js nvFound`, `row.found`) | `node scripts/feed_view_check.js` |
| Wide books ticked: the tight board's slips listed with the wide board's (`server.js nvViewRows`, `nvViewServe`; `nba_scan.html wideOf`; Compare's box, the Novig tab's switch: `nvBestRows`, `best.html WIDE`) | `node scripts/wide_view_check.js`, `node scripts/compare_wide_check.js` |
| Compare's All tab (`server.js nvBestAll`; `best.html ALLTAB`, `spOf`) | `node scripts/compare_all_tab_check.js` |
| Each book's All tab (`server.js NV_BOOK_ALLS`; `nba_scan.html BOOKALL`), the All tabs' Min EV floor | `node scripts/book_all_tab_check.js`, `node scripts/all_tab_floor_check.js` (the floor on the EV a row is served at: `nvSeenCap`) |
| NFL's Slate switch (`utils/fmt.js slateDay`, `onSlate`; the `#slate` button on Compare and the NFL book tabs) | `node scripts/nfl_slate_check.js` |
| The Synth tab (`synth.js`, its routes, `public/synth.html`) | `node scripts/synth_check.js` |
| Two-player bets (the Usage swap's two cards) on the cards: each on its own way round (`utils/fmt.js dirFits`, `legSig`), a position matched to a slip of its legs on any book (`best.html posHit`), Kalshi's title in words (`server.js nvKposWords`), a bet no board has a row of priced off its build's slip (`nvTwinRow`), the cards' fair values (`nvPosFair`, `nvPosOut`) | `node scripts/swap_bets_check.js`, `node scripts/pair_card_check.js` (a pair both ways round on one card, the book tabs), `node scripts/compare_file_bet_check.js`, `node scripts/kalshi_file_bet_check.js`, `node scripts/open_bets_live_check.js` |
| The tab the app opens on (`index.html openTab`, `getSportFromUrl`: Compare where the address names none, or is an old `?sport=nbacorr` bookmark) | `node scripts/open_tab_check.js` |
| The passcodes kept through a close of the Home Screen app (`public/utils/keep.js`, loaded by `index.html`: a 400-day cookie beside localStorage) | `node scripts/passcode_keep_check.js` |
| The tab bar page never an old copy on a phone (`server.js appPage`, `/api/app-version`; `index.html appFresh`, `utils/fmt.js appFresh`) | `node scripts/app_fresh_check.js`, `node scripts/frame_blank_check.js` |
| The Wife button (the owner's second Kalshi account) | `node scripts/kalshi_wife_check.js`, `node scripts/kalshi_wife_header_check.js` (a card's header with the button on: his room, not her whole QK $) |
| The owner's Kalshi key in or out of the scans' pool, `KALSHI_POOL_UNTIL` | `node scripts/kalshi_owner_pool_check.js`, `node scripts/kalshi_pool_day_check.js` |
| The wide scan (`.claude/skills/nba-sgp-fv/wide.py`) | `python3 scripts/wide_scan_check.py` |
| The promo finder (`.claude/skills/novig-promo/promo.py`; `server.js nvNovigSlips`, `/api/nba/novig-slips`) | `python3 scripts/novig_promo_check.py`, `node scripts/live_fv_check.js` |
| A Pikkit leg's words read (`betExport.js legOf`, `STATS`, `recAgain`); the old flags' re-read, going on after a restart (`server.js nvPikkitRejoin`) | `node scripts/pikkit_sync_check.js` (parts 11 to 13), `node scripts/game_bets_check.js` |
| The Live FVs tab (`server.js nvLiveFv`, `/api/nba/live-fv`, `public/live_fv.html`; `leg_fv.json` "books": `leg_refresh.book_list`) | `node scripts/live_fv_check.js`, `python3 scripts/leg_refresh_check.py` |
| Live FVs' Pick 2: two legs' joint fair (`legFair.pairR`, `server.js nvPairFv`, `/api/nba/pair-fv`, `live_fv.html pairDraw`) | `node scripts/pair_fv_check.js` |
| A bet no board has, priced when Pikkit brings it (`server.js nvExportPriceSoon`, `nvPriceAsk`, `nvExportLate`, `scanDb.depthAt`; `scan.price_slips`, `price_mixed`); a lower game Over beside both team totals (`nvForcedTotal`) | `python3 scripts/bet_price_check.py`, `node scripts/game_bets_check.js` (part 11), `node scripts/pikkit_sync_check.js` |
| Which way a fair value is moving (`legTrail.js`, `server.js nvTrend`, `nvLegTrend`, `nvTrailTick`; `utils/slipview.js slipTrend`, `legTrend`; Live FVs' breakdown) | `node scripts/fv_trend_check.js` (about half a minute), `node scripts/leg_fair_e2e.js` |
| My bets' fair value now at the boards' live leg reads (`server.js nvOpenLegsLive`) | `node scripts/open_bets_live_check.js` |
| A Kalshi combo of a board's slip and legs from other games (`server.js nvKposSplit`, `nvKposOnSlip`, `nvXtraFair`; `scan_kalshi.py --leg-fair`) | `node scripts/kalshi_extra_leg_check.js`, `python3 scripts/kalshi_leg_fair_check.py` |
| Bets, ledgers, Pikkit, Bet history | `python3 scripts/kalshi_archive_check.py` (a settled combo's legs off Kalshi's archive: `kalshi_api.settled_legs`; a bet with Kalshi's player protection on, its PROT markets read as the plain ones: `plain_leg`), `node scripts/kalshi_sold_check.js` (a Kalshi bet cashed out before its game closed at what it sold for: `server.js nvKalshiSold`, `kalshi_api.sold`), `node scripts/kalshi_rebuy_check.js` (Kalshi's history: a combo bought twice, a hedge, dated when bought; a void read again, a part paid, no result yet: `server.js nvKRes`, `nvKGrade`), `node scripts/bet_books_e2e.js` (`BETBOOKS_PG=postgres://…` adds the database part), `node scripts/pikkit_sync_check.js` |
| The other books' prices under a leg (`server.js nvLegNotes`, `nvPkLinesWarm`, `nvPkLinesRun`, `nvPkPace`'s read-ahead, `nvPkLineRound`; `public/utils/legbooks.js`) | `node scripts/pk_game_lines_check.js` (every sport's game lines: the words, shared slips, one pick a game, each side the right way round), `node scripts/book_prices_check.js` (no fair value, EV or stake moves with made-up book prices; the line on the page; `fvb` lists no sportsbook; the read-ahead's share of Pikkit's budget; fewer asks a player; one slip across players and its fallback; about a minute), `node scripts/pikkit_sync_check.js` |
| Pikkit's soccer bets and NHL pairs matched to the boards' slips and flags (`server.js nvSoccerSame`, `nvPairSig`, `nvExportRowBy`) | `node scripts/soccer_bets_check.js` |
| Pikkit's game-line bets (NBA, NHL, CBB, CFB) matched to the boards' slips and flags by their legs (`server.js nvGameSlipSame`, `nvGameSame`, `nvSameBet`, `nvExportRow`; `betExport.js` legs' `pick`, `codes`) | `node scripts/game_bets_check.js` |
| A bet with no fair value kept, given one off the scans (`server.js nvLedgerFill`: by its legs, a game's lines by the slip's row, the guess by bet time and odds; `nvKposGuess` for a Kalshi position) | `node scripts/ledger_fill_check.js`, `node scripts/game_bets_check.js` |
| Polymarket results on the ledger | `node scripts/poly_grade_check.js`, `python3 scripts/poly_history_check.py` |
| Polymarket's combo fee and the API rebate (`scan_polymarket.fee`, `rebate`, `net_fee`, `slip_x`) | `python3 scripts/poly_fee_check.py` |
| Polymarket's Bet and ↻ on an old fair value (the 20-minute hold) | `python3 scripts/poly_held_check.py` |
| ↻ on any book (a new price only, where the leg refresh is live) | `python3 scripts/requote_price_only_check.py`, `node scripts/leg_refresh_e2e.js` |
| Novig quoting, rate limits, live feed | `python3 scripts/novig_rest_check.py` (Auto-scan rests known losers, a leg's move puts one back, a pass cut off picked up; the workers keep to one quote a second; a pass's workers share one read of the feeds' files, `novig.live_hold`), `node scripts/novig_rest_server_check.js` (the server's side: a resting row stays, a cut-off pass is logged), `python3 scripts/novig_gate_check.py`, `python3 scripts/novig_cache_check.py` (a price reused until it expires), `node scripts/novig_near_check.js` (Auto-scan's near and whole passes), `node scripts/not_built_check.js` (a row the pass no longer builds off the board at its start: `server.js nvNotBuilt`), `node scripts/sunday_windows_check.js` (Sunday mornings: one NFL kickoff window a Novig pass), `python3 scripts/novig_live_check.py`, `python3 scripts/novig_conns_check.py` (the feed on more than one connection: twice the cap on two, one dropped and back, Novig refusing the second; about a minute), `node scripts/novig_live_server_check.js`, `python3 scripts/novig_held_check.py` (the feed watches the boards' own markets first; a market at a time off the feed, the rest off the catalog; a read off the top counted and said: `novig.READS`, `live_over`), `python3 scripts/novig_some_check.py` (a ↻ reads Novig leg by leg: `scan.outcomes_now`) |
| The NFL 1Q / 1H board (`nflq1`: quarters, halves, team to score first) | `python3 scripts/nfl_q1_check.py` |
| A player's role for a prop + game line slip's r: his season average, not the line (`scan.nba_role`, `nba_season_avg`; `builds.nba_star_lines`) | `python3 scripts/nba_role_check.py`, `python3 scripts/builders_snapshot_check.py` |
| NBA first quarter and half on the game-line boards (Kalshi's 1Q winner, spread, total, 1H winner; the two-way 1H moneyline; `line_key.json` kinds `q1*`, `h1win`, `h1ml`) | `python3 scripts/nba_q1_check.py`, `python3 scripts/line_key_check.py` |
| Soccer's goals slips (`scan.soccer_goal_slips`, Novig's and Kalshi's soccer boards, `pinnacle.board` / `.btts`, `soccer_corner_correlations.py --goals`) | `python3 scripts/soccer_goals_check.py` |
| Pinnacle's own SGP price on a soccer pair (`pinnacle.combos`, `scan.soccer_combo_check`, `row.pin_sgp`, `slipview.js pinSgp`) | `python3 scripts/pin_sgp_check.py` |
| ProphetX's shared-builder NBA builds and its NFL 1Q / 1H (`scan_prophetx.px_nba_props`, `px_build_candidates`, `px_q1_rows`) | `python3 scripts/px_builds_check.py`, and the builders snapshot |
| NFL QB stacks across the two teams (`scan.STACK_VERSUS`) | `python3 scripts/nfl_versus_check.py`, `node scripts/nfl_compare_e2e.js` (those and the 1Q / 1H slips on Compare) |
| Soccer on Compare (`NV_BEST.soccer`, `NV_BEST_OWN_FAIR`) | `node scripts/soccer_compare_e2e.js` |
| Tennis (Novig's board: `scan.tennis_candidates`, the novig-tennis-scan skill's `tennis.py`) | `python3 scripts/tennis_board_check.py` (about a minute); `python3 scripts/tennis_model_check.py` rewrites the results check |
| When a leg was read, and what is decided off it: alerts, paper, the database (`stamp_read`, `legFair.legAt`, `server.js nvFreshRow`) | `node scripts/alert_fresh_check.js`, `node scripts/leg_fair_check.js` |
| CFB dog moneyline slips' r's (`scan.tri_pairs`); the NFL TD r's | `python3 scripts/cfb_dogml_check.py`; `python3 scripts/nfl_td_r_check.py` |
| Novig alerts | `node scripts/novig_alerts_check.js`; the Discord button's price (`/api/nba/novig-push`, `nvPushPrice`): `node scripts/discord_push_price_check.js` |
| Phone alerts (`pushAlerts.js`, `nvPhoneAlert`, `/api/push/*`, `public/sw.js`, `public/utils/push.js`, the manifest) | `node scripts/push_alerts_check.js` |
| NBA game lines, the line key, Pikkit game lines | `python3 scripts/line_key_check.py`, `node scripts/line_key_check.js` |
| Box-score grading (`boxScores.js`: stacks, first halves) | `node scripts/box_stack_check.js` |
| One NHL skater on file under two names (`nhl_fetch_correlations.merge_twins`, `scan.NHL_ALIAS`) | `python3 scripts/nhl_twins_check.py` |
| The NHL lines study (`nhlLineStudy.js`, `scanDb.nhlLineRows`, `nvNhlLineLog`, `/api/nhl/line-study`; the shares file's `dates`) | `node scripts/nhl_line_study_check.js` |
| The model check (`calibration.js calibrate`, `scanDb.calibRows`, `/api/calibration`, `public/calibration.html`) | `node scripts/calibration_check.js` (`CALIB_PG=postgres://…` adds the database part; it makes and drops its own database there) |
| The depth study (`depth.STUDY`, a `Px`'s `alt`, `leg_refresh.study`, `server.js nvDepthStudy`, `scanDb.depthStudy`) | `node scripts/depth_study_check.js` (`DEPTH_PG=postgres://…` adds the database part; it makes and drops its own database there), `python3 scripts/leg_refresh_check.py` (part 13), `python3 scripts/depth_check.py` |
| Overs against Unders through the day (`sideStudy.js`, `scanDb.sideStudyRows`, `/api/side-study`, `calibration.html loadSides`) | `node scripts/side_study_check.js` (`SIDE_PG=postgres://…` adds the database part; it makes and drops its own database there) |
| The book study (`server.js nvBookStudy`, `nvBookStudyRows`, `scanDb.bookStudy`, `bookStudyStats`, `/api/book-study`) | `node scripts/book_study_check.js` (`BOOK_PG=postgres://…` adds the database part; it makes and drops its own database there), `node scripts/book_prices_check.js` |
| Paper account, its rules, its tables | `node scripts/paper_check.js` (`PAPER_PG=postgres://…` adds the database part; it makes and drops its own database there) |
| A fair moved off another line (`builds.shift_leg`: none onto a 0.5 line; `nba_under_leg`: no Under of a moved leg; `server.js nvDropGuessed`, `nvPriceOnly`'s guard) | `python3 scripts/low_line_check.py` |
| The NBA builds list, Passer + scorer, Usage swap, Teammates split, NBA prop Unders, Assists vs points | `python3 .claude/skills/nba-sgp-fv/nba_builds.py --check`, `python3 scripts/nba_split_check.py` (two teammates' same stat, the 15 pairs a stat with the biggest r this season off `public/data/nba_teammate_correlations.json`, made by `scripts/nba_teammate_correlations.py`: Novig only), `python3 scripts/nba_feed_check.py`, `python3 scripts/nba_swap_check.py` (Murray and Jokic's four-leg swap on Novig), `python3 scripts/nba_unders_check.py`, `python3 scripts/nba_astpts_check.py` (one player's assists against his points, Kalshi and ProphetX) |
| Novig's forced game-total slips (both team totals Over + the game Over at their sum; a team's Over + the other's Under + the game Over: `scan.forced_total_slips`; a leg marked `implied` in `book_util.forced_again`, `legFair.js moveJoint`) | `python3 scripts/forced_total_check.py`, `python3 scripts/builders_snapshot_check.py` |
| NHL teammates, tonight's lines (Daily Faceoff); Novig's three forwards of one line (`scan.nhl_line3_candidates`, kind `line3`) | `python3 scripts/nhl_tonight_check.py` (part 4a: a new line, 4b: the threes), `python3 scripts/builders_snapshot_check.py` |
| NHL goalie saves (Novig's and ProphetX's NHL boards) | `python3 scripts/nhl_saves_check.py` |
| Novig's void on a tied first half in a slip's fair value (`scan.void_fold`, `tie_half`, `nfl_tie_half`, `nfl_void`; each data file's `tie_1h` / `h1_tie`) | `python3 scripts/novig_void_check.py`, `python3 scripts/cbb_lines_check.py` (the college boards' rows) |
| A thin NBA alt total or team total weighed against the main line (`novig.curve_mark`, `book_util.curve_book`, line_fair's "curve") | `python3 scripts/line_curve_check.py` |
| A prop's key with its game's day (`legFair.js legKey`, `gameDay`; `wide.day_of`, `promo.py`) | `node scripts/leg_fair_check.js`, `python3 scripts/leg_refresh_check.py`, `python3 scripts/wide_scan_check.py`, `python3 scripts/novig_promo_check.py`, `node scripts/pair_fv_check.js` |
| A leg's fair value on any board, Compare's repricing, Unders, `legFair.js`, `scan.two_books`, `live_books.py` | `python3 scripts/prop_near_check.py` (a prop's 5 to 8c book beside a tight, deep one), `node scripts/leg_fair_check.js`, `node scripts/leg_fair_e2e.js`, `python3 scripts/leg_fair_check.py`, `python3 scripts/feed_lines_check.py` (a game line off all three exchanges, the others off their feeds: `game_lines.feed_lines`, `scan.feed_blend`, `builds.line_price`), `python3 scripts/depth_check.py` (each side walked to $1,000: `depth.py`, Novig's book channel, the feeds' rows, the 5c rule off the top) |
| The Kalshi / Polymarket live feeds, the one-minute leg refresh | `python3 scripts/kalshi_top_check.py` (Kalshi's top kept through its list, the feed and the REST order book: `kalshi_api.yes_book`, `rest_book`), `python3 scripts/poly_left_out_check.py` (Polymarket's markets on no connection counted; its unread books), `node scripts/leg_refresh_log_check.js` (the refresh's trouble in the log, a book off its top marked on Live FVs and the tabs; about a minute), `python3 scripts/book_lists_check.py` (the scanners' market lists off the feeds), `python3 scripts/px_list_check.py` (ProphetX's), `python3 scripts/px_partner_check.py` (ProphetX's game lines and NFL / NHL props read with the key, the public read's pause after a 403), `node scripts/px_pass_log_check.js` (a ProphetX pass's line in the server log), `python3 scripts/px_pace_check.py` (ProphetX's quote paced across a pass's workers after a 429, the next pass starting from it; about 40 s), `python3 scripts/kalshi_live_check.py`, `python3 scripts/poly_live_check.py`, `python3 scripts/feed_wait_check.py` (a pass waits for a feed still starting after a redeploy: `live_books.wait_live`), `python3 scripts/leg_refresh_check.py`, `node scripts/leg_refresh_e2e.js` |
| Compare's NHL cap per line; NHL line cards on the book tabs | `node scripts/compare_line_cap_check.js`, `node scripts/tab_line_cards_check.js` (Chromium, no server) |
| The Bet button's early accept, `keepalive.py` (one connection a host; the books' answers asked gzipped) | `python3 scripts/bet_poll_check.py`, `python3 scripts/keepalive_gzip_check.py` |
| The sportsbooks' price in a college game line's fair (`book_fv.py`, `book_util.line_fair`'s "books", `scan.two_way`'s `sb`, `leg_refresh.price_line`; `server.js nvBookFvWrite`, `nvBookFvOf`) | `python3 scripts/book_fv_check.py`, `node scripts/book_prices_check.js` (part 10: the file), `python3 scripts/builders_snapshot_check.py` |
| A slip rule's value on any book (`rules.py`: the table every scanner's rule options default to) | `python3 scripts/rules_check.py` (each board's rule options against the values before the move; the UNEXPLAINED overrides listed) |
| The one ranking and each book's budget (`book_util.rank_slips`, `take`, `rested`, `new_allowance`, `poly_new_allowance`, `TimeBox`; `rules.BUDGETS`) | `python3 scripts/slip_rank_check.py` |
| Novig's CFB and CBB first-half spread with a game team total (`scan.CFB_H1C`, kind `h1c`; `cbb_line_correlations.py`) | `python3 scripts/cfb_h1c_check.py`, `python3 scripts/builders_snapshot_check.py` |
| College basketball's slips (the CBB boards' team totals, first half, moneyline; `builds.cfb_candidates` with sport "cbb", each book's `cbb_games`, `cbb_line_correlations.py`) | `python3 scripts/cbb_lines_check.py`, `python3 scripts/kalshi_curve_check.py` (Kalshi's college rungs Novig doesn't list, priced along the curve: `scan.curve_legs`, `scan_kalshi.college_again`), `python3 scripts/h1_ml_check.py` (a first-half moneyline with the game's: two-way and three-way), `python3 scripts/college_own_lines_check.py` (a line Novig doesn't list, off Kalshi's and Polymarket's own books: `scan.college_own_legs`) |
| A scanner's main, the queue, pacing or time boxes on any book | `python3 scripts/scanner_main_check.py` (each book's real `main()` on every board, off the builders' made-up slate, a fake clock and fake quotes; about a minute) |
| The slip builders (`*_candidates` in `builds.py`, and each book's use of them; Novig's in `scan.py`): any move or change | `python3 scripts/builders_snapshot_check.py` (every slip built from one made-up slate, against `scripts/fixtures/builders/golden.json`; `--update` rewrites it when a change is meant) |
| Any Python | `python -m py_compile scripts/*.py .claude/skills/*/*.py` (CI stops on a script in `scripts/` that doesn't parse; it does not compile the scanners), `python3 scripts/scope_check.py` (a name imported again inside a function and used where that import has not run: it stopped every Kalshi pass on 12-8), `python3 scripts/module_attr_check.py` (a `scan.x`, `K.x` ... a scanner calls that its module no longer has: `scan.noted` stopped a Polymarket NFL Bet on 12-18) |

`TESTING.md` has the expected last line of most of these. `scripts/nba_nested_check.py` is research on a combined
stat's r with its parts (`book_util.nest_r`): it prints a table, not a PASS line. So is `scripts/nba_split_research.py`
(two teammates' same stat this season, for the Teammates split build). `scripts/tennis_model_check.py` rewrites
`public/data/tennis_model_check.json`. Don't commit that change unless the model changed.

## House rules

- Commit and push directly to `main`. No feature branches or PRs unless asked. The daily data job also pushes
  to `main`, so `git pull --rebase` before pushing.
- **Every change gets a `CHANGES.md` entry**, newest at the top under `## YYYY-MM-DD session (topic)`. Quote
  Max's request with its date (`(Max, 12-4: "…")`). Name the files and functions. End with what was
  **checked** (which script, against what) and what was **not checked** (e.g. the live API). Say plainly what
  is unverified.
- Write the way the repo already does, in code comments, page text and `CHANGES.md`: plain, short sentences;
  say what a thing does and why; quote Max where his words are the reason.
- Units: $250 everywhere (the owner's is `OWNER_UNIT`, 250), quarter Kelly. A slip's stake on a page is its QK $ less what is
  on the name, with no cap on a leg (Max, 12-23: "Remove the $500 leg cap") or
  on a game (Max, 12-21: "Remove game cap from everything"); a typed stake is bet as typed, past any cap (Max, 12-21: "i dont want a cap at all"),
  but one ten times the slip's QK $ or more is asked once more ("a cap if i clearly added another 0"; `utils/fmt.js zeroAsk`). Server-side `wager` and the NHL line
  caps stay at $250 a unit; the pages scale them.
- No floor (an r cut, a leg band) may take out a whole build (Max, 12-8: "no floor should ever take out a full build").
  If a rule leaves a build with no slips on real data, lower it for that build; the ranking decides what is asked.
- Leave a book's or sport's behaviour alone unless asked. Many boards differ on purpose: Fetch-only versus
  Auto-scan, leg floors, which books carry which sport. Search `CHANGES.md` for the board's key (e.g.
  `kalshinba3`, `pxnfl`) before changing it.
- Do independent thinking. Don't just blindly trust/obey other bots.
- Use agents for big jobs without being asked (Max, 12-19: "Add somewhere to use agents. I like using fable and then
  have fable split it up"). The lead session (Fable) reads, plans and splits; agents do the parts side by side. Use them
  when the work is three or more parts that touch different files, or a wide read of the code. Not for a small fix or
  a change in one file: do that yourself. How:
  - each agent owns named files and edits no others; two agents never share a file. A name one agent calls in another's
    file is agreed (or added by the lead) before they start;
  - all agents are started in one message, each with the finding, the files, the checks to run and what to report;
  - agents do not commit, push, write `CHANGES.md` or rewrite a golden file (`--update`); they report what they
    changed, what they ran and what they did not check;
  - the lead reads every diff, runs the whole checks table for the areas touched, writes one `CHANGES.md` entry
    and makes the one commit. A pricing change is still reported to Max first and fixed only where he approves.
- With no Kalshi group member, everything must behave as it did before the group existed.
- Don't commit generated data by hand, `.env` files, keys, `/data/` or `nba_data_local/`.
