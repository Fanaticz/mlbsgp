# Checks

Each check needs no network and no real key, and ends on the line given. Run the ones for the area you touched
(the table is below).

```bash
# The slip builders (builds.py's, which every book runs through book.py; Novig's own are in scan.py) run on every
# board of every book off frozen books and data (scripts/fixtures/builders): 47 runs, about 5,500 slips (12-9), each
# slip held to golden.json. Novig's boards run as server.js starts them, with a stand-in for novig.parlay. --update
# rewrites the golden file when a change is meant. Any move or change in a builder: run it.
# It also asserts Max's shape (12-8): the underdog's moneyline with the Under on kalshi:nbagame, at r under 0.10.
# Expected final line: "ALL BUILDERS SNAPSHOT CHECKS PASS"
python3 scripts/builders_snapshot_check.py

# The slip rules (rules.py): every book's main() hands its builders the rule values it did before they moved to
# rules.py, with Max's 12-8 decisions applied (each board, frozen in the check; DECIDED says what changed), the
# constants (scan.NBA_SHAPE_R, scan_kalshi.NFL_Q1_MIN_R, scan.TOO_GOOD), a command-line value still wins, and every override has a reason
# (the UNEXPLAINED ones are listed). No network. Expected final line: "ALL RULES CHECKS PASS"
python3 scripts/rules_check.py

# The one order every book asks in (book_util.rank_slips: last EV, else the kind's average, then lift; never-asked
# slips take turns across kinds) and each book's budget (Kalshi's 700 new a day and 1,000 a pass, Polymarket's week over
# the days to Monday, the time boxes on a fake clock). No network. Expected final line: "ALL SLIP RANK CHECKS PASS"
python3 scripts/slip_rank_check.py

# Each scanner's real main() (scan.py, scan_kalshi.py, scan_polymarket.py, scan_prophetx.py) on every board the server
# starts and every --league the script takes, with the server's arguments (--json, Kalshi's and Polymarket's shards,
# Auto-scan's --before, two passes in a row, small time boxes). Off builders_snapshot_check.py's slate, a made-up
# clock (no sleeping) and fake quotes that price most slips and turn some down. Each pass must end on a "done" with
# no traceback and lines server.js can read. 77 cases, about a minute. Expected final line: "ALL SCANNER MAIN CHECKS PASS"
python3 scripts/scanner_main_check.py

# The one key every book's NBA game-line wording is matched on (line_key.json, lineKey.js, game_lines.py).
# Expected final lines: "ALL LINE KEY CHECKS PASS" and "PASS"
python3 scripts/line_key_check.py
node scripts/line_key_check.js

# NHL teammates: tonight's lines off Daily Faceoff (nhl_tonight.py), the Kalshi / ProphetX NHL boards dropping a
# pair that is apart tonight (scan_kalshi.nhl_candidates), the r moved to tonight's share of ice time together
# (scan.nhl_share_r), and the shift charts' shares (nhl_fetch_correlations.py). No network. Expected final line: "PASS"
python3 scripts/nhl_tonight_check.py

# NHL goalie saves (scan.nhl_saves_candidates, scan_prophetx.px_nhl_saves_candidates): the sides that go together, the
# line r, opposing skaters' shots only, ProphetX's ids. Stand-in catalogs, the real nhl_line_correlations.json, no network.
# Expected final line: "PASS"
python3 scripts/nhl_saves_check.py

# Novig's forced game-total slips (scan.forced_total_slips, forced_total_row): both team totals Over with the game Over at
# their sum, a team's Over with the other's Under and the game Over; the implied leg left out by book_util.forced_again and
# legFair.js moveJoint. Made-up legs, no network. Expected final line: "ALL FORCED TOTAL CHECKS PASS (21)"
python3 scripts/forced_total_check.py

# Compare's NHL cards per line (best.html setLines): the pairs on one line tonight (the slip's nhl_line) are one card and share
# 1.25x the largest QK. Chromium (pre-installed Playwright), stand-in boards, no server, no network.
# Expected final line: "ALL COMPARE LINE CAP CHECKS PASS"
node scripts/compare_line_cap_check.js

# One fair value a leg (legFair.js, 12-5): every board's newest read of a leg (props by player, game lines by Novig's
# outcome id), slips repriced at it, nothing held. Unit check, the server end to end (stand-in scripts, two saved NFL
# boards: Max's Isaiah Likely case), and the Python leg rules: one rule on every board and phase, Novig + Kalshi +
# Polymarket pooled by depth (scan.two_books, live_books.py), ProphetX's own book never pricing. Since 12-8 also a
# game line's one fair value (book_util.line_fair: Novig alone, two books, three books, ProphetX never, a No; and
# scan.two_way, builds.line_price, builds.q1_price, game_lines.price and scan_kalshi.line_books all giving one number).
# No network.
# Expected final lines: "leg_fair_check: ... PASS", "ALL LEG FAIR E2E CHECKS PASS", "leg_fair_check.py: ... PASS"
node scripts/leg_fair_check.js
node scripts/leg_fair_e2e.js
python3 scripts/leg_fair_check.py

# The live books (12-5, docs/live_books_plan.md): Kalshi's and Polymarket's websockets against fakes on this machine
# (keys made at run time), and every leg priced again every minute (leg_refresh.py; the server end to end with a
# stand-in for it). The two feed checks also check that the feeds save the market lists they read (book_lists.py).
# No network. The e2e also has ↻ with the refresh fresh (server.js nvPriceOnly, 12-8): each of the
# four books' boards sends the row at the refresh's reads with --price-only, the stored row takes the new price and a
# page read after it moves nothing twice; a wide board, a stale refresh and LEG_REFRESH=0 do as before.
# Expected final lines: "ALL KALSHI LIVE CHECKS PASS", "ALL POLY LIVE CHECKS PASS", "ALL LEG REFRESH CHECKS PASS",
# "ALL LEG REFRESH E2E CHECKS PASS"
python3 scripts/kalshi_live_check.py
python3 scripts/poly_live_check.py
python3 scripts/leg_refresh_check.py
node scripts/leg_refresh_e2e.js
node scripts/live_fv_check.js        # ALL LIVE FV CHECKS PASS
node scripts/fv_trend_check.js      # ALL FV TREND CHECKS PASS
node scripts/pair_fv_check.js        # ALL PAIR FV CHECKS PASS

# ↻ --price-only in each scanner's requote (scan.py, scan_kalshi.py, scan_polymarket.py, scan_prophetx.py): the book's
# price asked once and nothing else read (every other call stood in for and counted); the legs and joint as they came,
# the new price, EV, stake and at; the other books' prices carried at the row's fair value; a leg with no read_at given
# the row's old at; without the flag, the legs read again as before. No network.
# Expected final line: "ALL REQUOTE PRICE-ONLY CHECKS PASS (25)"
python3 scripts/requote_price_only_check.py

# Fetch PM and the other slow buttons (server.js nvBooksFetch, nvSoonRes, /api/nba/bet-late): the slip's own ↻ and the
# other books asked at once, a slow fetch answered "pending" and ended on the board's read (late), a press again on the
# same slip joining the running fetch, the ↻ pending, a Bet's ticket read back once (one bet placed), My bets with soon.
# A real server, the Python stand-in, no network. Expected final line: "ALL FETCH PM CHECKS PASS"
node scripts/fetch_pm_check.js

# The Synth tab (synth.js, server.js /api/nba/synth and /api/nba/synth-fetch, public/synth.html): Max's +400 and +200
# making -114, the stakes that pay the same, which slips pair, and a real server's half pair on the NFL boards made whole
# by its Fetch (both pieces sent to scan_books.py by name). The Python stand-in, no network.
# Expected final line: "ALL SYNTH CHECKS PASS"
node scripts/synth_check.js

# A book that has the legs but turns the ask away (scan_books.py Busy: Polymarket's 429, ProphetX's refusal): asked again
# up to twice, then soft and marked "again" (the pages say "busy"). Stand-ins for the books' asks, no network.
# Expected final line: "ALL BOOKS BUSY CHECKS PASS"
python3 scripts/books_busy_check.py

# The scans make way for a pressed Fetch PM (hold.py): no file or no name, no wait; a time ahead, a wait until then;
# the file taken away, the wait ends; novig.gate waits for it too. No network, no key.
# Expected final line: "ALL SCAN HOLD CHECKS PASS"
python3 scripts/scan_hold_check.py

# Polymarket's week of new combos (scan_polymarket CAP, kept_back, WEEK_FULL, pause): Auto-scan's passes keep the last 200
# for Fetch PM; a 429 on a new combo is the week's limit, and the scans make no new one until Monday. Also ProphetX's 400 words in Fetch PM's reason. No network.
# Expected final line: "ALL POLY WEEK CHECKS PASS"
python3 scripts/poly_week_check.py

# The NFL 1Q / 1H board (scan_kalshi.nflq1_candidates, on Kalshi's and Polymarket's markets): 1Q and 1H winner, spread
# and totals, a team's 1H points and the team to score first, paired at each pair's r from the data file; the line
# nearest even money, a No leg for the other side and an Under, a wide book left out, each leg off both exchanges'
# books, the refresh. Made-up markets, no network. (scripts/nfl_q1_td_correlations.py rewrites public/data/nfl_q1_td.json.)
# Expected final line: "ALL NFL Q1 CHECKS PASS"
python3 scripts/nfl_q1_check.py

# ProphetX's readers for the builds added 12-8 (scan_prophetx.px_nba_props: double-double, steals and blocks rows with
# Kalshi's book on each line; px_q1_rows: its quarter and half markets with Polymarket's book on each). Made-up public
# data, no network. The slips themselves are in the builders snapshot (prophetx:nba, prophetx:nfl).
# Expected final line: "ALL PX BUILDS CHECKS PASS"
python3 scripts/px_builds_check.py

# A QB's passing TDs with the other team's QB's attempts (scan.STACK_VERSUS, scan_kalshi.nfl_candidates): the data
# file's r, Over + Over and Under + Under, the other team's starter only, the order a capped pass asks them in.
# Made-up players, no network. Expected final line: "ALL NFL VERSUS CHECKS PASS"
python3 scripts/nfl_versus_check.py

# The NFL builds of 12-7 on Compare: a QB-vs-QB slip on Novig and Kalshi, a 1Q / 1H slip on Kalshi and Polymarket,
# each one line with both books' prices. A real server.js, no network. Expected final line: "ALL NFL COMPARE CHECKS PASS"
node scripts/nfl_compare_e2e.js

# NFL's Slate switch on Compare and the NFL book tabs (utils/fmt.js slateDay, onSlate): the next game day's slips only,
# one switch for every page, never on another sport, held in its place. Chromium, no server.
# Expected final line: "ALL NFL SLATE CHECKS PASS"
node scripts/nfl_slate_check.js

# The paper account's rules, grading and routes (paperTrade.js, server.js /api/paper). PAPER_PG=postgres://...
# adds its tables (scanDb.js paper_*): it makes and drops a database of its own there.
# Expected final line: "ALL PAPER CHECKS PASS"
node scripts/paper_check.js

# The model check (calibration.js, scanDb.calibRows, /api/calibration, public/calibration.html): our chances against
# the box scores' results. CALIB_PG=postgres://... adds the query: it makes and drops a database of its own there.
# Expected final line: "ALL CALIBRATION CHECKS PASS"
node scripts/calibration_check.js

# The box scores' reading of a QB stack's QB leg and of a "1H" spread (boxScores.js got()). No network.
# Expected final line: "ALL BOX STACK CHECKS PASS"
node scripts/box_stack_check.js

# The Pikkit sync's turn on Pikkit's budget, and the sync on its own (server.js nvPkPace, nvPikkitSyncAll): the
# Novig and ProphetX results come only from it. Expected final line: "PIKKIT SYNC CHECKS PASS"
node scripts/pikkit_sync_check.js

# Pikkit's soccer bets and NHL pairs matched to the boards' slips and "I bet" flags by their legs (server.js nvSoccerSame,
# nvPairSig). No server. Expected final line: "SOCCER BETS CHECKS PASS"
node scripts/soccer_bets_check.js

# Compare's sport tabs (best.html): a sport not loaded yet says "Loading" at once and the list keeps its height; one
# loaded in the last 5 minutes shows its last list at once. Chromium, a stand-in server answering 0.8 s late.
# Expected final line: "ALL COMPARE SWITCH CHECKS PASS"
node scripts/compare_switch_check.js

# Compare with 2,200 slips listed (best.html): a redraw stays quick, each name's bets are counted once, a folded
# card's slips are not drawn. Chromium, a stand-in server. Expected final line: "ALL COMPARE SPEED CHECKS PASS"
node scripts/compare_speed_check.js

# The Kalshi NBA tab with 2,400 slips (nba_scan.html): a redraw stays quick, the holdings still found on their slips,
# 30 cards first and the rest as the list is scrolled (utils/slipview.js cardsUpTo).
# Chromium, a stand-in server. Expected final line: "ALL KALSHI TAB SPEED CHECKS PASS"
node scripts/kalshi_tab_speed_check.js

# The server with a full NFL slate (12-13): legFair's kept joints are the sums themselves, to the last digit; a real
# server.js with 5,250 slips on the Kalshi NFL boards and three devices reading every 4 s answers a small request
# beside them without a wait and is never held a second; the same numbers with TRI_WORKERS=0; Compare, Synth and the
# Scanner page do not read while not on screen; a book tab sends no second read behind one on its way. Chromium, the
# Python stand-in, no network. About a minute and a half. Expected final line: "ALL SERVER SPEED CHECKS PASS"
node scripts/server_speed_check.js

# The name filter on every page (utils/fmt.js slipHit: Compare, the book tabs, Synth, Paper bets): a team by its code,
# its name in full, its nickname or its city, part of a word, any case, every word typed. No browser, no server.
# Expected final line: "ALL NAME FILTER CHECKS PASS"
node scripts/name_filter_check.js

# The Bet button takes a quote as soon as it clears the slip's minimums (scan_kalshi.place, scan_polymarket.place) and
# waits the full --wait only when none does; keepalive.urlopen keeps one connection a host. Stubbed books, a local
# server, no network. Expected final line: "ALL BET POLL CHECKS PASS"
python3 scripts/bet_poll_check.py

# keepalive.urlopen asks every book for a gzipped answer and unpacks it (12-17, Railway's egress). A local server, no
# network. Expected final line: "ALL KEEPALIVE GZIP CHECKS PASS"
python3 scripts/keepalive_gzip_check.py

# The scanners' market lists off the feeds (book_lists.py, 12-8): the feeds save the lists they read; the scanners and
# Fetch PM read those while they are under BOOK_LIST_MAX_AGE_S old, REST where one is stale, off or bypassed. REST
# calls are stand-ins that count. Expected final line: "ALL BOOK LISTS CHECKS PASS"
python3 scripts/book_lists_check.py

# ProphetX's lists read once a minute (px_list.py, 12-8): one login within TOKEN_S, the scanners and Fetch PM reading
# the saved copy with no call, a stale part read over the API, a missing line turned down. ProphetX's API is a
# stand-in that counts calls. Expected final line: "ALL PX LIST CHECKS PASS"
python3 scripts/px_list_check.py

# ProphetX's public quote paced across a pass's workers (12-13): GAP apart after a 429 hold, the gap doubled by a 429
# and eased by answers, the pace file carried to the next pass, refused slips asked again, the pass stopping only after
# PX_GIVE_UP_S of nothing but 429s. The quote is a stand-in; about 40 s. Expected final line: "ALL PX PACE CHECKS PASS"
python3 scripts/px_pace_check.py

# Fetch PM turning down a line Kalshi or Polymarket do not list, at once (books_ladder_check), and their market lists
# kept between asks (books_cache_check). Stand-ins, no network.
# Expected final lines: "ALL BOOKS LADDER CHECKS PASS", "ALL BOOKS CACHE CHECKS PASS"
python3 scripts/books_ladder_check.py
python3 scripts/books_cache_check.py

# The "I bet" flags the same on every device of a login (GET /api/nba/bet-ledger?notes=1, utils/fmt.js pullNotes): a real
# server.js and two Chromium "devices". Expected final line: "ALL NOTES SYNC CHECKS PASS"
node scripts/notes_sync_check.js

# Compare and the four book tabs (public/best.html, public/nba_scan.html, public/utils/slipview.js) in Chromium
# against stand-in servers. No network.
#   flag_carry_check: an "I bet" flag set on one book's tab shows on Compare and the other tabs; the 30-minute line is
#     not on the tab, and an old row's age is amber (asserted since the 12-8 redesign).
#   compare_unders_check: Compare's Under slips, each a line.
#   tab_line_cards_check: NHL line cards on the book tabs (and none on the NBA tab).
#   bet_refused_check: a Bet refused for its price shows the new price on the card, and the refusal is gone once the
#     slip is priced again.
#   bet_seen_check: one NHL line's max on Compare and the Kalshi tab (server.js nvLineCaps); the newest price for a
#     slip's legs on every board (a ↻ on another board's row, a Bet's offer); the Bet's offer said under the slip,
#     after a restart too; a slip with money on it stays on the card under Min EV on Compare too.
#   poly_adopt_e2e: Compare's Polymarket Bet on another book's slip.
#   kalshi_adopt_e2e: a Kalshi price from Fetch PM or a Rescan on another book's NBA slip goes on the Kalshi tab, with Bet
#     (one player's props, and since 12-10 a slip of one game's lines).
#   kalshi_game_lookup_check: an NBA game-line slip's Kalshi markets found by each leg's line key (scan_books.kalshi_nba_lines).
#   rescan_floor_check: a card's Rescan carries only its slips at −1% EV or better (all of them if none is).
#   rescan_game_check: with a name in the search box, a card's Rescan carries its whole game at −1% EV or better.
#   stay_drop_check: a slip's ↻ that brings it under Min EV takes it (and a card left with nothing) off the board; kept only while its page is open.
#   page_top_check: on a phone the page (public/index.html) comes back to the top when iOS has moved it.
#   frame_blank_check: a tab's frame whose page never came (a load cut off, an empty answer) is loaded again (index.html frameWatch).
#   price_link_check: on a phone, Compare's price box is a link where the price is Novig's or ProphetX's (the whole
#     box, not just its number); a Kalshi or stale price stays part of the row.
# Expected final lines: "ALL FLAG CARRY CHECKS PASS", "ALL BETS FIRST DRAW CHECKS PASS" (`scripts/bets_first_draw_check.js`), "ALL COMPARE UNDERS CHECKS PASS", "ALL TAB LINE CARD CHECKS PASS",
# "ALL BET REFUSED CHECKS PASS", "ALL POLY ADOPT CHECKS PASS", "ALL KALSHI ADOPT CHECKS PASS", "ALL KALSHI GAME LOOKUP CHECKS PASS", "ALL RESCAN FLOOR CHECKS PASS", "ALL PAGE TOP CHECKS PASS",
# "ALL PRICE LINK CHECKS PASS", "ALL BET SEEN CHECKS PASS"
node scripts/flag_carry_check.js
node scripts/compare_unders_check.js
node scripts/tab_line_cards_check.js
node scripts/bet_refused_check.js
node scripts/bet_seen_check.js
node scripts/poly_adopt_e2e.js
node scripts/kalshi_adopt_e2e.js
python3 scripts/kalshi_game_lookup_check.py
node scripts/rescan_floor_check.js
node scripts/rescan_game_check.js
node scripts/stay_drop_check.js     # ALL STAY DROP CHECKS PASS
node scripts/search_below_check.js   # ALL SEARCH BELOW CHECKS PASS
node scripts/game_card_check.js      # ALL GAME CARD CHECKS PASS
node scripts/card_head_ev_check.js   # ALL CARD HEAD EV CHECKS PASS
node scripts/page_top_check.js
node scripts/frame_blank_check.js   # ALL FRAME BLANK CHECKS PASS
node scripts/price_link_check.js

# The Kalshi group (kalshiAccounts.js and its routes in server.js): the server end to end, and a pass split across
# keys (kalshi_shard_check.py). The Wife button and the owner's key in or out of the scans' pool have their own checks.
# No network, no real key.
# Expected final lines: "ALL KALSHI GROUP E2E CHECKS PASS", "ALL KALSHI GROUP CHECKS PASS", "ALL SHARD CHECKS PASS",
# "ALL KALSHI WIFE CHECKS PASS", "ALL KALSHI OWNER POOL CHECKS PASS"
node scripts/kalshi_group_e2e.js
node scripts/kalshi_group_check.js
python3 scripts/kalshi_shard_check.py
python3 scripts/kalshi_ask_size_check.py   # ALL KALSHI ASK SIZE CHECKS PASS
node scripts/kalshi_wife_check.js
node scripts/kalshi_wife_header_check.js   # ALL KALSHI WIFE HEADER CHECKS PASS (Chromium, no server)
node scripts/kalshi_owner_pool_check.js

# Bets, ledgers and Bet history: the books' ledgers end to end. BETBOOKS_PG=postgres://... adds the database part.
# Expected final line: "ALL BET BOOK E2E CHECKS PASS"
node scripts/bet_books_e2e.js

# Kalshi's history on Bet history: a combo bought twice, a hedge (Yes and No), dated when bought.
# Expected final line: "KALSHI REBUY CHECKS PASS"
node scripts/kalshi_rebuy_check.js

# Any Python: CI stops on a script that does not parse. It prints nothing when all parse.
python -m py_compile scripts/*.py .claude/skills/*/*.py
```

`python3 scripts/depth_check.py` ends `ALL DEPTH CHECKS PASS`: each side of a book walked to $1,000 (Hunter Henry's
and Isaiah Joe's books, 12-10), Novig's book channel kept as orders, the feeds' rows with their top, and a book 3.5c
wide at its top and 15c at $1,000 still counted, at the walk's price.

`python3 scripts/feed_lines_check.py` ends `feed_lines_check: 54 checks · PASS`: a game line priced off Novig, Kalshi and
Polymarket, the other exchanges' books taken off their live feeds (made up here), and nothing changed with no feed.

`node scripts/fv_books_check.js` ends `fv_books_check: 7 checks · PASS`: the logos of the books a leg's fair value came from.

`node scripts/book_prices_check.js` ends `BOOK PRICES CHECKS PASS`; `node scripts/pk_game_lines_check.js`: `PK GAME LINES CHECKS PASS` (about a minute; a real server, a stand-in Pikkit):
the other books' prices under a leg are shown and never used. With made-up book prices for a prop, a teammate's
prop, a game line and a moneyline, every row a board tab and Compare serve is the row served with none, to the
byte, the note (`L.sharp`) aside; `BOOK_PRICES=0` gives no note. The page line says "other books (not in fair)";
`fvb` lists no sportsbook; no scanner file can read a sportsbook's price. The read-ahead stops at a third of
Pikkit's budget and a bets' sync still runs. A player's second read is 2 asks where the first was 4; with
`PIKKIT_SLIP_PLAYERS=3` each slip is every game's first player, then every game's second, and a slip Pikkit does not
price whole falls back to one player a slip.

# Which games the other books' prices are read ahead for (pkWindow.js): tonight's, else the next day's; the NFL's week.
node scripts/pk_window_check.js        # pk_window_check: 10 checks · PASS

# The wide scan (wide.py): a leg's fair off the app or Novig's own book, teammates paired all four ways, the guess.
python3 scripts/wide_scan_check.py     # ALL WIDE SCAN CHECKS PASS
python3 scripts/novig_promo_check.py   # ALL NOVIG PROMO CHECKS PASS

## Which check for which area

(Moved here from `CLAUDE.md` 12-18, as it was. `bash scripts/check.sh` runs the fast ones of these together.)

| Touched | Run |
| --- | --- |
| Kalshi group, boards, Compare, Auto-scan, splitting passes | `node scripts/kalshi_group_e2e.js`, `node scripts/kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py`, `python3 scripts/kalshi_ask_size_check.py` (Kalshi's quotes asked for $500), `node scripts/poly_adopt_e2e.js` (Compare's Polymarket Bet on another book's slip), `node scripts/kalshi_adopt_e2e.js` (the same for Kalshi: the slip on the Kalshi tab, with Bet), `python3 scripts/kalshi_game_lookup_check.py` (an NBA game-line slip's Kalshi markets by its line keys), `node scripts/fetch_pm_check.js` (Fetch PM, ↻, Bet and My bets when the phone gives up on the answer), `python3 scripts/books_busy_check.py` (a book that turns Fetch PM away), `python3 scripts/books_ladder_check.py` (Fetch PM: Kalshi and Polymarket turn down a line they don't list, at once), `python3 scripts/px_event_check.py` (Fetch PM's ProphetX ask sends the game's id as a number), `python3 scripts/books_cache_check.py` (their market lists kept between asks), `python3 scripts/scan_hold_check.py` (the scans make way for a Fetch PM), `python3 scripts/poly_week_check.py` (Polymarket's week of new combos), `node scripts/bet_refused_check.js` (a Bet refused for its price: the new price on the card), `node scripts/bet_seen_check.js` (the newest price for a slip's legs on every board, a Bet's offer included; one NHL line max on every page; a slip with money on it unfolded on Compare), `node scripts/compare_unders_check.js` (Compare's Under slips, each a line), `node scripts/compare_file_bet_check.js` (a tracker's bet holds only its own slip on Compare's card under Min EV), `node scripts/novig_bet_slip_check.js` (a bet's slip under Min EV listed under its card's plays on the Novig tab, however the bet came in), `node scripts/kalshi_file_bet_check.js` (a Novig bet on a Kalshi slip counted in its card's header, a row with no player id too), `node scripts/compare_switch_check.js` (Compare's sport tabs: each sport's last list at once, no jump), `node scripts/flag_carry_check.js` (an "I bet" flag set on one book's tab shows on Compare and the others), `node scripts/compare_speed_check.js` (Compare with 2,200 slips: a redraw stays quick, each name's bets counted once), `node scripts/kalshi_tab_speed_check.js` (the Kalshi NBA tab with 2,400 slips: a redraw stays quick), `node scripts/rescan_floor_check.js` (a card's Rescan: only the slips it shows, at −1% EV or better), `node scripts/rescan_game_check.js` (a card's Rescan with a name searched: every slip of the whole game), `node scripts/stay_drop_check.js` (a slip's ↻ under Min EV: off the board with its card, but for its open page), `node scripts/page_top_check.js` (the tab page back at the top on a phone, `index.html pinTop`), `node scripts/frame_blank_check.js` (a tab's frame left with no page loaded again by itself, `index.html frameWatch`), `node scripts/price_link_check.js` (a phone's price box a link on Novig and ProphetX) |
| How fast the server answers with a full slate: `legFair.js`'s kept joints, `legFairWorker.js`, `server.js nvTriWarm`, the boards' save (`nvSaveBoards`), a page's reads while it is not on screen or one is still on its way (`utils/fmt.js frameShown`, `onShown`; `nba_scan.html poll`'s `READ`) | `node scripts/server_speed_check.js` (5,250 slips on the Kalshi NFL tab, three devices reading: a small request beside them does not wait; the numbers the same with and without the workers; about a minute and a half), `node scripts/leg_fair_check.js` |
| A card's bet dollars on the first draw (the last account read kept on the device: `utils/fmt.js posKept`, `posKeep`; `nba_scan.html kposSet`, `pposSet`; `best.html` the same) | `node scripts/bets_first_draw_check.js`, `node scripts/flag_carry_check.js` |
| The "I bet" flags shared by a login's devices (`server.js nvLedgerNotesOut`, `nvNoteGone`; `utils/fmt.js pullNotes`, `noteGone`) | `node scripts/notes_sync_check.js`, `node scripts/flag_carry_check.js`, `node scripts/bet_books_e2e.js` |
| The play rating (`utils/grade.js playGrade`, `gradeBadge`, `gradeBox`; `gradeOf` on the book tabs and Compare) | `node scripts/play_grade_check.js`, `node scripts/fv_books_check.js` (a leg's `liq`) |
| A bet's row under a card worded as its slips, no player's name (`utils/legtext.js legTextOn`; both `offLine`s) | `node scripts/bet_row_words_check.js` |
| The name filter on any page (`utils/fmt.js slipFind`, `slipHit`; `utils/teamnames.js TEAM_CITY`; the All tab's `q`, `server.js nvNameHit`; the name's own cards first, `utils/slipview.js hitsFirst`) | `node scripts/name_filter_check.js`, `node scripts/search_first_check.js` (the name's cards ahead of the rest of its games), `node scripts/search_below_check.js` (a search on the All tab shows the name's slips under Min EV) |
| A card's header EV (`nba_scan.html pcBest`, `pcEv`, `pcStale`): the first slip's, with its age when priced before the pass now running | `node scripts/card_head_ev_check.js` |
| One card a game and its title, "Falcons @ Browns" (`utils/fmt.js rowGame`, `gameCard`, `gameNick`; `nba_scan.html cardOf`, `cardName`; Compare's cards) | `node scripts/game_card_check.js` |
| The Newest and Grade sorts on the book tabs and Compare (a feed, the play alone: `nba_scan.html FEEDSORT`, `nba_scan.html feedCards`, `feedTag`; `best.html feedDraw`; `server.js nvFound`, `row.found`) | `node scripts/feed_view_check.js` |
| Wide books ticked: the tight board's slips listed with the wide board's (`server.js nvViewRows`, `nvViewServe`; `nba_scan.html wideOf`; Compare's box, the Novig tab's switch: `nvBestRows`, `best.html WIDE`) | `node scripts/wide_view_check.js`, `node scripts/compare_wide_check.js` |
| Compare's All tab (`server.js nvBestAll`; `best.html ALLTAB`, `spOf`) | `node scripts/compare_all_tab_check.js` |
| Each book's All tab (`server.js NV_BOOK_ALLS`; `nba_scan.html BOOKALL`), the All tabs' Min EV floor | `node scripts/book_all_tab_check.js`, `node scripts/all_tab_floor_check.js` (the floor on the EV a row is served at: `nvSeenCap`) |
| NFL's Slate switch (`utils/fmt.js slateDay`, `onSlate`; the `#slate` button on Compare and the NFL book tabs) | `node scripts/nfl_slate_check.js` |
| The Synth tab (`synth.js`, its routes, `public/synth.html`) | `node scripts/synth_check.js` |
| Two-player bets (the Usage swap's two cards) on the cards: each on its own way round (`utils/fmt.js dirFits`, `legSig`), a position matched to a slip of its legs on any book (`best.html posHit`), Kalshi's title in words (`server.js nvKposWords`), a bet no board has a row of priced off its build's slip (`nvTwinRow`), the cards' fair values (`nvPosFair`, `nvPosOut`) | `node scripts/swap_bets_check.js`, `node scripts/pair_card_check.js` (a pair both ways round on one card, the book tabs), `node scripts/compare_file_bet_check.js`, `node scripts/kalshi_file_bet_check.js`, `node scripts/open_bets_live_check.js` |
| The Wife button (the owner's second Kalshi account) | `node scripts/kalshi_wife_check.js`, `node scripts/kalshi_wife_header_check.js` (a card's header with the button on: his room, not her whole QK $) |
| The owner's Kalshi key in or out of the scans' pool | `node scripts/kalshi_owner_pool_check.js` |
| The wide scan (`.claude/skills/nba-sgp-fv/wide.py`) | `python3 scripts/wide_scan_check.py` |
| The promo finder (`.claude/skills/novig-promo/promo.py`; `server.js nvNovigSlips`, `/api/nba/novig-slips`) | `python3 scripts/novig_promo_check.py`, `node scripts/live_fv_check.js` |
| The Live FVs tab (`server.js nvLiveFv`, `/api/nba/live-fv`, `public/live_fv.html`; `leg_fv.json` "books": `leg_refresh.book_list`) | `node scripts/live_fv_check.js`, `python3 scripts/leg_refresh_check.py` |
| Live FVs' Pick 2: two legs' joint fair (`legFair.pairR`, `server.js nvPairFv`, `/api/nba/pair-fv`, `live_fv.html pairDraw`) | `node scripts/pair_fv_check.js` |
| Which way a fair value is moving (`legTrail.js`, `server.js nvTrend`, `nvLegTrend`, `nvTrailTick`; `utils/slipview.js slipTrend`, `legTrend`; Live FVs' breakdown) | `node scripts/fv_trend_check.js` (about half a minute), `node scripts/leg_fair_e2e.js` |
| My bets' fair value now at the boards' live leg reads (`server.js nvOpenLegsLive`) | `node scripts/open_bets_live_check.js` |
| A Kalshi combo of a board's slip and legs from other games (`server.js nvKposSplit`, `nvKposOnSlip`, `nvXtraFair`; `scan_kalshi.py --leg-fair`) | `node scripts/kalshi_extra_leg_check.js`, `python3 scripts/kalshi_leg_fair_check.py` |
| Bets, ledgers, Pikkit, Bet history | `node scripts/kalshi_rebuy_check.js` (Kalshi's history: a combo bought twice, a hedge, dated when bought), `node scripts/bet_books_e2e.js` (`BETBOOKS_PG=postgres://…` adds the database part), `node scripts/pikkit_sync_check.js` |
| The other books' prices under a leg (`server.js nvLegNotes`, `nvPkLinesWarm`, `nvPkLinesRun`, `nvPkPace`'s read-ahead, `nvPkLineRound`; `public/utils/legbooks.js`) | `node scripts/pk_game_lines_check.js` (every sport's game lines: the words, shared slips, one pick a game, each side the right way round), `node scripts/book_prices_check.js` (no fair value, EV or stake moves with made-up book prices; the line on the page; `fvb` lists no sportsbook; the read-ahead's share of Pikkit's budget; fewer asks a player; one slip across players and its fallback; about a minute), `node scripts/pikkit_sync_check.js` |
| Pikkit's soccer bets and NHL pairs matched to the boards' slips and flags (`server.js nvSoccerSame`, `nvPairSig`, `nvExportRowBy`) | `node scripts/soccer_bets_check.js` |
| Pikkit's game-line bets (NBA, NHL, CBB, CFB) matched to the boards' slips and flags by their legs (`server.js nvGameSlipSame`, `nvGameSame`, `nvSameBet`, `nvExportRow`; `betExport.js` legs' `pick`, `codes`) | `node scripts/game_bets_check.js` |
| A bet with no fair value kept, given one off the scans (`server.js nvLedgerFill`: by its legs, a game's lines by the slip's row, the guess by bet time and odds; `nvKposGuess` for a Kalshi position) | `node scripts/ledger_fill_check.js`, `node scripts/game_bets_check.js` |
| Polymarket results on the ledger | `node scripts/poly_grade_check.js`, `python3 scripts/poly_history_check.py` |
| Polymarket's combo fee and the API rebate (`scan_polymarket.fee`, `rebate`, `net_fee`, `slip_x`) | `python3 scripts/poly_fee_check.py` |
| Polymarket's Bet and ↻ on an old fair value (the 20-minute hold) | `python3 scripts/poly_held_check.py` |
| ↻ on any book (a new price only, where the leg refresh is live) | `python3 scripts/requote_price_only_check.py`, `node scripts/leg_refresh_e2e.js` |
| Novig quoting, rate limits, live feed | `python3 scripts/novig_gate_check.py`, `python3 scripts/novig_cache_check.py` (a price reused until it expires), `node scripts/novig_near_check.js` (Auto-scan's near and whole passes), `node scripts/not_built_check.js` (a row the pass no longer builds off the board at its start: `server.js nvNotBuilt`), `node scripts/sunday_windows_check.js` (Sunday mornings: one NFL kickoff window a Novig pass), `python3 scripts/novig_live_check.py`, `node scripts/novig_live_server_check.js` |
| The NFL 1Q / 1H board (`nflq1`: quarters, halves, team to score first) | `python3 scripts/nfl_q1_check.py` |
| NBA first quarter and half on the game-line boards (Kalshi's 1Q winner, spread, total, 1H winner; the two-way 1H moneyline; `line_key.json` kinds `q1*`, `h1win`, `h1ml`) | `python3 scripts/nba_q1_check.py`, `python3 scripts/line_key_check.py` |
| Soccer's goals slips (`scan.soccer_goal_slips`, Novig's and Kalshi's soccer boards, `pinnacle.board` / `.btts`, `soccer_corner_correlations.py --goals`) | `python3 scripts/soccer_goals_check.py` |
| Pinnacle's own SGP price on a soccer pair (`pinnacle.combos`, `scan.soccer_combo_check`, `row.pin_sgp`, `slipview.js pinSgp`) | `python3 scripts/pin_sgp_check.py` |
| ProphetX's shared-builder NBA builds and its NFL 1Q / 1H (`scan_prophetx.px_nba_props`, `px_build_candidates`, `px_q1_rows`) | `python3 scripts/px_builds_check.py`, and the builders snapshot |
| NFL QB stacks across the two teams (`scan.STACK_VERSUS`) | `python3 scripts/nfl_versus_check.py`, `node scripts/nfl_compare_e2e.js` (those and the 1Q / 1H slips on Compare) |
| Soccer on Compare (`NV_BEST.soccer`, `NV_BEST_OWN_FAIR`) | `node scripts/soccer_compare_e2e.js` |
| Tennis (Novig's board: `scan.tennis_candidates`, the novig-tennis-scan skill's `tennis.py`) | `python3 scripts/tennis_board_check.py` (about a minute); `python3 scripts/tennis_model_check.py` rewrites the results check |
| Novig alerts | `node scripts/novig_alerts_check.js`; the Discord button's price (`/api/nba/novig-push`, `nvPushPrice`): `node scripts/discord_push_price_check.js` |
| Phone alerts (`pushAlerts.js`, `nvPhoneAlert`, `/api/push/*`, `public/sw.js`, `public/utils/push.js`, the manifest) | `node scripts/push_alerts_check.js` |
| NBA game lines, the line key, Pikkit game lines | `python3 scripts/line_key_check.py`, `node scripts/line_key_check.js` |
| Box-score grading (`boxScores.js`: stacks, first halves) | `node scripts/box_stack_check.js` |
| The NHL lines study (`nhlLineStudy.js`, `scanDb.nhlLineRows`, `nvNhlLineLog`, `/api/nhl/line-study`; the shares file's `dates`) | `node scripts/nhl_line_study_check.js` |
| The model check (`calibration.js calibrate`, `scanDb.calibRows`, `/api/calibration`, `public/calibration.html`) | `node scripts/calibration_check.js` (`CALIB_PG=postgres://…` adds the database part; it makes and drops its own database there) |
| Paper account, its rules, its tables | `node scripts/paper_check.js` (`PAPER_PG=postgres://…` adds the database part; it makes and drops its own database there) |
| A fair moved off another line (`builds.shift_leg`: none onto a 0.5 line; `nba_under_leg`: no Under of a moved leg; `server.js nvDropGuessed`, `nvPriceOnly`'s guard) | `python3 scripts/low_line_check.py` |
| The NBA builds list, Passer + scorer, Usage swap, Teammates split, NBA prop Unders, Assists vs points | `python3 .claude/skills/nba-sgp-fv/nba_builds.py --check`, `python3 scripts/nba_split_check.py` (two teammates' same stat, the 15 pairs a stat with the biggest r this season off `public/data/nba_teammate_correlations.json`, made by `scripts/nba_teammate_correlations.py`: Novig only), `python3 scripts/nba_feed_check.py`, `python3 scripts/nba_swap_check.py` (Murray and Jokic's four-leg swap on Novig), `python3 scripts/nba_unders_check.py`, `python3 scripts/nba_astpts_check.py` (one player's assists against his points, Kalshi and ProphetX) |
| Novig's forced game-total slips (both team totals Over + the game Over at their sum; a team's Over + the other's Under + the game Over: `scan.forced_total_slips`; a leg marked `implied` in `book_util.forced_again`, `legFair.js moveJoint`) | `python3 scripts/forced_total_check.py`, `python3 scripts/builders_snapshot_check.py` |
| NHL teammates, tonight's lines (Daily Faceoff); Novig's three forwards of one line (`scan.nhl_line3_candidates`, kind `line3`) | `python3 scripts/nhl_tonight_check.py` (part 4b: the threes), `python3 scripts/builders_snapshot_check.py` |
| NHL goalie saves (Novig's and ProphetX's NHL boards) | `python3 scripts/nhl_saves_check.py` |
| Novig's void on a tied first half in a slip's fair value (`scan.void_fold`, `tie_half`, `nfl_tie_half`, `nfl_void`; each data file's `tie_1h` / `h1_tie`) | `python3 scripts/novig_void_check.py`, `python3 scripts/cbb_lines_check.py` (the college boards' rows) |
| A thin NBA alt total or team total weighed against the main line (`novig.curve_mark`, `book_util.curve_book`, line_fair's "curve") | `python3 scripts/line_curve_check.py` |
| A leg's fair value on any board, Compare's repricing, Unders, `legFair.js`, `scan.two_books`, `live_books.py` | `node scripts/leg_fair_check.js`, `node scripts/leg_fair_e2e.js`, `python3 scripts/leg_fair_check.py`, `python3 scripts/feed_lines_check.py` (a game line off all three exchanges, the others off their feeds: `game_lines.feed_lines`, `scan.feed_blend`, `builds.line_price`), `python3 scripts/depth_check.py` (each side walked to $1,000: `depth.py`, Novig's book channel, the feeds' rows, the 5c rule off the top) |
| The Kalshi / Polymarket live feeds, the one-minute leg refresh | `python3 scripts/book_lists_check.py` (the scanners' market lists off the feeds), `python3 scripts/px_list_check.py` (ProphetX's), `python3 scripts/px_partner_check.py` (ProphetX's game lines and NFL / NHL props read with the key, the public read's pause after a 403), `node scripts/px_pass_log_check.js` (a ProphetX pass's line in the server log), `python3 scripts/px_pace_check.py` (ProphetX's quote paced across a pass's workers after a 429, the next pass starting from it; about 40 s), `python3 scripts/kalshi_live_check.py`, `python3 scripts/poly_live_check.py`, `python3 scripts/feed_wait_check.py` (a pass waits for a feed still starting after a redeploy: `live_books.wait_live`), `python3 scripts/leg_refresh_check.py`, `node scripts/leg_refresh_e2e.js` |
| Compare's NHL cap per line; NHL line cards on the book tabs | `node scripts/compare_line_cap_check.js`, `node scripts/tab_line_cards_check.js` (Chromium, no server) |
| The Bet button's early accept, `keepalive.py` (one connection a host; the books' answers asked gzipped) | `python3 scripts/bet_poll_check.py`, `python3 scripts/keepalive_gzip_check.py` |
| The sportsbooks' price in a college game line's fair (`book_fv.py`, `book_util.line_fair`'s "books", `scan.two_way`'s `sb`, `leg_refresh.price_line`; `server.js nvBookFvWrite`, `nvBookFvOf`) | `python3 scripts/book_fv_check.py`, `node scripts/book_prices_check.js` (part 10: the file), `python3 scripts/builders_snapshot_check.py` |
| A slip rule's value on any book (`rules.py`: the table every scanner's rule options default to) | `python3 scripts/rules_check.py` (each board's rule options against the values before the move; the UNEXPLAINED overrides listed) |
| The one ranking and each book's budget (`book_util.rank_slips`, `take`, `rested`, `new_allowance`, `poly_new_allowance`, `TimeBox`; `rules.BUDGETS`) | `python3 scripts/slip_rank_check.py` |
| College basketball's slips (the CBB boards' team totals, first half, moneyline; `builds.cfb_candidates` with sport "cbb", each book's `cbb_games`, `cbb_line_correlations.py`) | `python3 scripts/cbb_lines_check.py`, `python3 scripts/kalshi_curve_check.py` (Kalshi's college rungs Novig doesn't list, priced along the curve: `scan.curve_legs`, `scan_kalshi.college_again`), `python3 scripts/h1_ml_check.py` (a first-half moneyline with the game's: two-way and three-way), `python3 scripts/college_own_lines_check.py` (a line Novig doesn't list, off Kalshi's and Polymarket's own books: `scan.college_own_legs`) |
| A scanner's main, the queue, pacing or time boxes on any book | `python3 scripts/scanner_main_check.py` (each book's real `main()` on every board, off the builders' made-up slate, a fake clock and fake quotes; about a minute) |
| The slip builders (`*_candidates` in `builds.py`, and each book's use of them; Novig's in `scan.py`): any move or change | `python3 scripts/builders_snapshot_check.py` (every slip built from one made-up slate, against `scripts/fixtures/builders/golden.json`; `--update` rewrites it when a change is meant) |
| Any Python | `python -m py_compile scripts/*.py .claude/skills/*/*.py` (CI stops on a script in `scripts/` that doesn't parse; it does not compile the scanners), `python3 scripts/scope_check.py` (a name imported again inside a function and used where that import has not run: it stopped every Kalshi pass on 12-8) |

`TESTING.md` has the expected last line of most of these. `scripts/nba_nested_check.py` is research on a combined
stat's r with its parts (`book_util.nest_r`): it prints a table, not a PASS line. So is `scripts/nba_split_research.py`
(two teammates' same stat this season, for the Teammates split build). `scripts/tennis_model_check.py` rewrites
`public/data/tennis_model_check.json`. Don't commit that change unless the model changed.

