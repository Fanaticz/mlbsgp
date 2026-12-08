# Changes

## 2026-12-08 session (the book tabs take Compare's row)

(Max, 12-8, with a screenshot of Compare beside the Novig tab: "Another example. Things just aren't consistent."
Asked where the bet buttons go: "keep it like compare". The dollar box on the left and Confirm on the right
everywhere: "yes".)

A slip on the Novig, Kalshi, Polymarket and ProphetX tabs now reads and works as it does on Compare.

- `public/utils/rows.css` (new): Compare's row, price box, EV pill, the opened row's two lines of buttons and the
  green bar on a slip with money in. Moved out of `public/best.html`; both pages link it. Compare looks as it did.
- `public/nba_scan.html` (`slipCells`, `nslip`, `kslip`, `SHEAD`):
  - Columns at every width: bet, fair, price, EV, bet size, ▸. They were price, fair, EV, size on a wide screen and
    price, fair, size, EV on a phone. The column names show on a wide screen only, as on Compare.
  - The price is Compare's green box and is still the link into the book. The EV is Compare's tinted pill, with the
    growth figure under it (kept: Max, 11-30, the tabs rank by growth). The size keeps "$52 left" / "full".
  - The line under the legs reads "r +0.17 · 10m ago" first, then the board's name where the tab mixes boards, then
    makers.
  - What's in is one "In: $X at +329 · Kalshi" line under the legs. The In column is gone.
  - A closed row has no buttons. A tap anywhere on a row opens it (Max, 11-28, had "I'd rather not expand each row
    to bet it"; "keep it like compare" is the newer word). Opened: the legs, the four books, then the dollar box on
    the left and Bet / Confirm on the right (Novig and ProphetX: "I bet" on the left, "Open on Novig at ..." on the
    right), then Fetch PM, Fetch Pikkit, Discord and ↻.
  - The title is the book's name, not "Novig SGP scanner" on all four.
- Kept: "I bet" still comes off on a second press; the two-press Confirm; the Wife button; the refused-price card;
  a group member's page.
- Changed with it: ProphetX's "I bet" flags with no dollars, as Novig's and Compare's do (Max, 12-8: the flag needs
  no amount). A tap on a dollar box selects what is in it, as on Compare.
- Still its own: the opened row's four-book panel (Compare has four boxes), and the Ladder page's table rows.
- `scripts/tab_line_cards_check.js`: it opens a slip before it reads its Bet button, since a closed row has none;
  its "nothing offered" case now needs at least one $0 Bet (it matched no button at all before).

**Checked:** a headless run on all four tabs at phone and wide widths, with pictures before and after: a tap opens
and shuts a row, Bet then Confirm buys, the Wife bet goes on her account, "I bet" flags and unflags, ↻, Discord,
Fetch PM and Fetch Pikkit each send, the price opens the book. `tab_line_cards_check.js`, `bet_refused_check.js`,
`kalshi_wife_check.js`, `kalshi_group_e2e.js`, `kalshi_group_check.js`, `leg_fair_e2e.js`,
`kalshi_owner_pool_check.js`, `compare_switch_check.js`, `compare_unders_check.js`, `compare_line_cap_check.js`,
`nfl_compare_e2e.js`, `synth_check.js`, `nba_feed_check.py`: PASS. `fetch_pm_check.js` and `poly_adopt_e2e.js` pass
against this commit's files. **Not checked:** a real phone, the Novig app link inside the site's frame, live boards.

## 2026-12-08 session (one table of slip rules for every book: rules.py)

(Max, 12-8: "Review all sports too for things like that. Not just nba. Hoping after this, any additions will be
added to everything and no more patchwork.")

Each scanner stated the slip rules as its own defaults, so one rule had drifted from book to book (the NBA leg floor
was 30% on two books and 15% on a third). Now a rule is stated once. No value changed in this step.

- `.claude/skills/nba-sgp-fv/rules.py` (new): `RULES`, the shared value of 25 rules by sport (leg floors and tops,
  the r floors, longest fair, the points floor, the double-double floor, the NHL teammate rules, too good).
  `OVERRIDES`: each place a book differs today, 13 of them, each with its reason; 9 have none on record and are
  marked `UNEXPLAINED`. `ABSENT`: where a book has no code for a rule. `get(book, sport, key, build)`, `fill()`.
  `python3 rules.py` prints the table, `--json` the same for a program.
- `scan.py`, `scan_kalshi.py`, `scan_polymarket.py`, `scan_prophetx.py`: the rule options default to None and
  `main()` fills them from `rules.py`; one typed on the command line still wins. Polymarket gets `--pts-floor` and
  `--dd-min`, the values Kalshi's builder was already reading for it. ProphetX's copied NHL numbers come from the
  table. `scan.nhl_game_candidates` reads `nhl_game_r`, else `line_r` as before.
- Left as numbers in the scanners: the caps on how much a pass asks, Novig's own scan steps, and the CBB, CFB and
  soccer limits (not in the table yet).
- `scripts/rules_check.py` (new; rows in `CLAUDE.md` and `TESTING.md`): the options every board hands its builders,
  against a table frozen from the scanners as they were.

**Checked:** `rules_check.py` (128 boards) and `builders_snapshot_check.py` (1,336 slips, golden file untouched):
PASS, run again by hand. Also `nba_unders_check.py`, `nfl_versus_check.py`, `nfl_q1_check.py`,
`nhl_tonight_check.py`, `kalshi_shard_check.py`, `leg_fair_check.py`, `bet_poll_check.py`, `poly_held_check.py`,
`px_event_check.py`, `novig_gate_check.py`, `nba_builds.py --check`, `kalshi_group_e2e.js`, `fetch_pm_check.js`,
`nfl_compare_e2e.js`, `py_compile`: PASS, no check edited. **Not checked:** a live scan. For NHL, CBB, CFB, soccer
and Novig's boards only the options are pinned, not the slips built.

## 2026-12-08 session (the Bet counts a live read of a leg as a read)

(Max, 12-8, on the 20-minute hold: "I thought FV was updated all the time with the websockets")

It is: every leg is priced again each minute, and every few seconds while Novig's feed is live. But the Bet's hold
(where no book is tight on a leg at the press, its fair value stands only within `HELD_S` of its `read_at`) counted
from the pass, because the refresh wrote a leg's new value and not the time it read it. A leg the feeds read a minute
ago, on a row from a pass 25 minutes ago, was refused as read 25 minutes ago.

- `leg_refresh.py`: `leg_fv.json` also carries `"read": {key: seconds}`, when each leg was last read off a tight
  book: this run's start for a leg it priced, the earlier time for one a `--live-only` run kept.
- `legFair.js`: `addReads(..., readAt)` keeps that on the entry as `read`. `reprice(sport, row, idx, opt)`: with
  `opt.stamp`, a leg the live refresh read after the leg's own read gets `read_at`, whether its value moved or not.
  Only the live refresh's reads stamp; a leg read off another line (`from`) never is. Without `stamp` nothing
  changes, so the pages get what they got.
- `server.js`: `NV_LEGLIVE.read`; `nvLegFresh(league, row, opt)`; `nvBetRow` asks for the stamp. So the Kalshi and
  Polymarket Bet get it. The stored row is not changed, and Python's hold rule is as it was.
- Not done: ↻ (`nvRequote`) sends the stored row, not the refreshed one, so its hold still counts from the pass.
  Sending the refreshed row would change the values ↻ starts from; left for Max to say. The Ladder's Kalshi Bet
  sends its own row with `hold` and skips the rule, as before.
- `scripts/leg_fair_check.js` (11 more), `leg_refresh_check.py` (2), `leg_refresh_e2e.js` (the Bet's row arrives
  with `read_at`), `scripts/fixtures/kalshi_group_stub.py` (its `--bet` note carries the legs' reads).

**Checked:** `leg_fair_check.js`, `leg_fair_e2e.js`, `leg_fair_check.py`, `leg_refresh_check.py`,
`leg_refresh_e2e.js`, `poly_held_check.py`, `kalshi_group_e2e.js`, `fetch_pm_check.js`, `poly_adopt_e2e.js`,
`compare_unders_check.js`, `paper_check.js` (no database part): PASS. **Not checked:** the live feeds or a real
Bet. A fast run's read can be up to 10 seconds older than its stamp.

## 2026-12-08 session (a check that pins what the slip builders build)

(Max, 12-8: "I just want to make it all feel like one app, not like a bunch of things we've just added on in cycles.")

The ground for taking the scanners apart. The builders every book uses live in `scan_kalshi.py`; Polymarket's and
ProphetX's scanners overwrite its globals to make them their own. No check said what a builder builds, so nothing
could show that moving one changed nothing.

- `scripts/builders_snapshot_check.py` (new): runs each book's own `main --dry` on one made-up slate (an NBA game
  and an NFL game) with the network stubbed and the clock frozen, and compares every slip with
  `scripts/fixtures/builders/golden.json`. 22 runs, 1,336 slips: Kalshi and Polymarket on nba, nba3, nbatri, nbaline,
  nbagame, nbastk, nfl, nflline, nfltri, nflq1; ProphetX on nba and nfl. `--update` rewrites the golden file.
- Not covered: cbb, cfb, nhl, soccer on any book; ProphetX's other boards; slips across two games; Novig's own
  scanner (`scan.py`).
- Rows in `CLAUDE.md`'s table and `TESTING.md`. No scanner code changed.

**Checked:** it passes three runs in a row (9 s) and under another time zone and hash seed; on a scratch copy it
fails when the leg floor moves (0.30 to 0.32), when Polymarket's `K.DD_OTHER` patch is dropped, and when ProphetX's
NFL team patch is dropped. `py_compile`. **Not checked:** nothing live; it reads no book.

## 2026-12-08 session (Polymarket NBA: an old fair value is held 20 minutes, not for ever)

(Max, 12-8, asked whether Polymarket's Bet should take Kalshi's 20-minute rule: "Polymarket button - whatever you
think")

Found in the review of the scanners. A Bet or a ↻ on a Polymarket NBA row prices its legs again. Where no book was
tight on a leg, the leg kept its old fair value inside Polymarket's bid and ask, with no time limit: a row priced at
7 could be bet at 9 on the 7 o'clock number. Kalshi has refused that since 11-16 (`HELD_S`, 20 minutes).

- `scan_polymarket.py` `reprice` (the NBA path): a leg read off a book is stamped `read_at`. A leg no book is tight on
  keeps its fair value only within `K.HELD_S` of `read_at` (the row's `at` where a leg has none, as on Kalshi), is
  marked `src: "held"` and the row rough (~). Past that the refresh answers "... has no tight book now, and its fair
  value was read N minutes ago: press Fetch for today's, then bet", and `place` sends nothing.
- A leg shifted from a higher Novig line (`from`) is held as before, as on Kalshi. A row from a pass a few minutes old
  holds and bets as it did.
- Two ways it is not Kalshi's yet: Kalshi holds only on a two-sided book, this holds on a one-sided one too; and a row
  once marked rough stays marked after a later fresh read.
- `scripts/poly_held_check.py` (new; its row is in `CLAUDE.md`'s table).

**Checked:** `poly_held_check.py` (15 checks; its 25-minute case fails on the code as it was), `leg_fair_check.py`,
`bet_poll_check.py`, `leg_refresh_check.py`, `poly_adopt_e2e.js`, `fetch_pm_check.js`, `bet_refused_check.js`,
`leg_fair_e2e.js`, `leg_refresh_e2e.js`, `poly_week_check.py`, `py_compile`: PASS. **Not checked:** the live
Polymarket API, and how the page shows a held or a refused row.

## 2026-12-08 session (ProphetX NBA: the 30% leg floor, as on Kalshi and Polymarket)

(Max, 12-8: "Use 30% across the board.")

- `scan_prophetx.py`: `--leg-min` is 0.30 (was 0.15), read in `candidates` and `unders`. A ProphetX NBA slip is
  asked only where every leg's fair value is 30% or better, as Kalshi's has been since 11-18 and Polymarket's since
  its board. The changelog has no note that 15% was chosen. The top of the band was 1 less the floor (85%); it is
  now `--hi` (0.85) so it stays 85% and no 70 to 85% leg is lost.
- Not changed: the NFL boards' floor (`--lo`, 0.15 on Kalshi, Polymarket and ProphetX alike), Kalshi's 25% for a
  double-double leg, Novig's own boards (no floor but Steals + Blocks' 30%). Rows already on the ProphetX board
  from older passes stay until they age out.
- `scripts/nba_unders_check.py`: its ProphetX arguments carry the new floor and `hi`.

**Checked:** `nba_unders_check.py`, `px_list_check.py`, `px_event_check.py`, `px_pass_log_check.js`: PASS;
`py_compile`. **Not checked:** a live ProphetX pass, so not how many slips the floor takes off the board.

## 2026-12-08 session (one palette: Compare's colours on every page)

(Max, 12-8, asked which palette every page should take: "compare")

- `public/utils/theme.css` (new): Compare's nine colours (`--bg`, `--panel`, `--row`, `--line`, `--txt`, `--muted`,
  `--accent`, `--pos`, `--neg`). `best.html`, `nba_scan.html`, `scanner.html`, `synth.html`, `open_bets.html`,
  `paper.html`, `bet_review.html` and `kalshi_group.html` link it and no longer carry a `:root` of their own.
- What moves on screen: the book tabs, My bets, Paper, Bet history and the Kalshi group had a slightly different
  grey, green and red (`#aeb8c5`, `#4cc963`, `#ff6b61`); they now have Compare's (`#9aa6b6`, `#3ecf6e`, `#ef5b5b`).
  The grey is a little darker than the one the book tabs took on 11-28 ("I feel like it's too dark").
  `open_bets.html`'s `.mv` badges follow. `index.html`: the active tab's green is Compare's.
- Colours only: no layout, size or markup changed. The correlation viewers (`nba.html`, `nfl.html`, `nhl.html`,
  `nba_quarters.html`, `nba_teammates.html`) keep their own darker palette.

**Checked:** each of the eight pages loaded in headless Chromium with `/api` answering 503: no errors, and the nine
colours read the same on every page; before-and-after pictures of the book tab at phone width show the same layout.
`compare_switch_check.js`, `tab_line_cards_check.js`, `compare_line_cap_check.js`, `compare_unders_check.js`,
`bet_refused_check.js`, `synth_check.js`, `fetch_pm_check.js`, `paper_check.js` (no database part),
`kalshi_group_e2e.js`, `nba_feed_check.py`: all PASS. **Not checked:** the pages signed in, with rows, on a phone.

## 2026-12-08 session (Compare and the book tabs share their small helpers)

(Max, 12-8, with screenshots of Compare and the Novig tab: "Another example. Things just aren't consistent.")

The first step toward one look for Compare and the book tabs. Each page carried its own copy of the same helpers.

- `public/utils/fmt.js` (new): `PHONE`, `pct`, `usd`, `clock`, `tip`, `plain`, `inTitle`, `legKey`, `fairP`, `pxUrl`.
  Only the ones that were the same on both pages. `public/best.html` and `public/nba_scan.html` load it after
  `kalshialt.js` and their own copies are gone. Nothing on screen changes.
- Left on each page, because the two copies differ and choosing one would change what a page prints: `esc`
  (Compare's takes null and an apostrophe), `am` (Compare's rounds and prints "—" for none), `ax` / `axc`, `ago`,
  `rk`, `hrefOf` / `nvLink`. `serverNow` reads each page's own state. These are for the next steps, with the row.

**Checked:** both pages loaded in headless Chromium with `/api` answering 503: no page or console error, before or
after. `compare_switch_check.js`, `compare_unders_check.js`, `compare_line_cap_check.js`, `tab_line_cards_check.js`,
`bet_refused_check.js`, `fetch_pm_check.js`, `leg_fair_e2e.js`, `nba_feed_check.py`: all PASS. **Not checked:** the
pages with real rows on a phone.

## 2026-12-08 session (one list of boards in server.js)

(Max, 12-8: "we had a Novig scanner, then a Poly scanner, and then we added on a Kashi scanner. It just felt very
patchworky. I just want to make it all feel like one app, not like a bunch of things we've just added on in cycles.")

The first step of that. The same board keys were typed out in four tables; a new board meant editing each.

- `server.js`: `NV_BOARD_DEFS`, one row a board (`{ book, sport, ladder }`), 42 rows in the order `NV_LEAGUES` had.
  `NV_LEAGUES`, `NV_OWN_SCRIPT` (through `NV_BOOK_SCRIPT`, a script a book), `NV_PY_LEAGUE` (through `NV_PY_SPORT`)
  and `NV_LADDERS` are now read off it. Their names and values are the same, so no caller changed. No board was
  renamed and no route, answer or saved file changed.
- Left as they were, hand-written: `NV_ALL_BOARDS`, `NV_CYCLE_MARKETS`, `NV_KGROUPS`, `NV_ONE_NBA` (they name 'nba'
  and the group tabs, which are not boards) and the Auto-scan and Compare lists, which differ by book on purpose.
  `nvKalshi`, `nvPoly` and `nvPx` still tell the book from the key's first letters, since they also take the group
  names.

**Checked:** a throwaway script compared the four old tables, as they stood before, with the new ones
(`deepStrictEqual`; for `NV_OWN_SCRIPT` also `hasOwnProperty` and truthiness on 54 keys, the group names and
`constructor` among them): equal. `node --check server.js`, `kalshi_group_e2e.js`, `kalshi_group_check.js`,
`leg_fair_e2e.js`, `compare_switch_check.js`, `fetch_pm_check.js`, `poly_adopt_e2e.js`, `leg_refresh_e2e.js`,
`novig_live_server_check.js`: all PASS. **Not checked:** the live server, with real keys and saved boards.

## 2026-12-08 session (the tab bar: Synth and Scanner after the four books)

(Max, 12-8: "can we move synth and scanner tabs to the right after px")

- `public/index.html`: the Synth and Scanner buttons moved in the tab bar, to after ProphetX. The bar reads
  Compare, Novig, Kalshi, Polymarket, ProphetX, Synth, Scanner. Only the buttons' order changed; who sees each
  one, and the pages, are as they were.

**Checked:** the bar's markup read back after the move. **Not checked:** on a phone or in a browser.

## 2026-12-08 session (ProphetX's market lists read once a minute for everyone; no websocket)

(Max, 12-8: "Do the same for ProphetX". Asked about ProphetX's websocket: "Should we add web socket?", then "Whatever you
think is best")

- Every ProphetX pass and Fetch PM read ProphetX's lists itself: NBA props off the Trading API (a login, the games, their
  markets) and NFL, NHL, NBA game lines, CFB and CBB off prophetx.co's public data (a call a game).
- New `px_list.py`, started by the server beside the Kalshi and Polymarket feeds (`BOOK_LIVE.prophetx` in `server.js`;
  the ProphetX keys; `PX_LIST=0` turns it off). Every `PX_LIST_REFRESH_S` (60) it reads them all and saves the reads
  through `book_lists` (parts `nba_props` and `pub<tournament id>`). It logs in once every `TOKEN_S` (540 s; a token
  lasts 10 minutes), not once a read. It waits while a Fetch PM runs (`NV_HOLD_FILE`), as the scans do.
- `scan_prophetx`: the reads split from the reading. `nba_props_raw` (50 games a call, ProphetX's limit) and `pub_games`
  are the API reads. `px_lines` and `px_nfl` take the saved copy while fresh (`_saved`), else read as before. Every
  ProphetX board, `game_lines.py` and Fetch PM go through those two.
- Fetch PM (`scan_books.on_prophetx`): a leg not found on the saved list is looked up once more over the API (`build`,
  `book_lists.BYPASS`), so a line listed in the last minute is never turned down.
- No websocket. ProphetX has one (docs.prophetx.co, "Integrate with WebSockets"): it announces games and markets and
  sends each line's best prices. Its gain would be ProphetX's own book live, and no board prices a leg off that book
  since 12-5 (`scan_prophetx.pick_leg`); a slip's price is ProphetX's quote, asked fresh. Its costs: a channel per game
  and prop type, capped near 400 a connection (full NFL props come close), a token to refresh every 10 minutes, and no
  sandbox here to try it on.
- Prices on a saved ProphetX list are up to a minute old (bid and ask on the rows). Nothing prices off them.

**Checked**: `scripts/px_list_check.py` (new; ProphetX's API a stand-in that counts calls): the reader reads NBA props
with one login and every public tournament, keeps the login within `TOKEN_S` and logs in again after;
`px_lines`, `px_nfl_props` and `px_nfl(before)` off the saved copy with no call; a stale part read over the API; Fetch PM
with no call, a new line read once and found, a missing line turned down. `px_pass_log_check.js` (now with
`PX_LIST=0`, so its server starts no reader), `px_event_check.py`, `book_lists_check.py`, `books_cache_check.py`,
`books_ladder_check.py`, `books_busy_check.py`, `scan_hold_check.py`, `line_key_check.py`, `nfl_versus_check.py`,
`leg_fair_check.py`, `fetch_pm_check.js`, `poly_adopt_e2e.js`, `nfl_compare_e2e.js`, `leg_fair_e2e.js`,
`kalshi_group_e2e.js`, `synth_check.js`: PASS; `py_compile`; `node --check server.js`. **Not checked**: against
ProphetX itself; how long a read of every tournament takes (CBB is 100+ games, a call each).

## 2026-12-08 session (the scanners read Kalshi's and Polymarket's market lists off the live feeds, not REST every pass)

(Max, 12-8: "It seems not best practice to keep asking for full market list every time. Can you think of another way?
I'm talking the normal scanner", then "Yes" to: the feeds read the lists already; everything else reads their copy)

- The Kalshi feed reads every series it watches each minute (`kalshi_live.relist`). The Polymarket feed reads every
  game each two minutes (`poly_live.listing`). Each scanner pass and each Fetch PM then read the same lists again over
  REST: a call or more a Kalshi series, a call a Polymarket game.
- New `book_lists.py`. The feeds save what they read (`save`): `<src>_list.json` (when each part was last read) and
  `<src>_list.<series or league>.json` (written only when it changed), in `novig.live_dir()`. `load` gives a part back
  while it was read under `BOOK_LIST_MAX_AGE_S` (300) ago. `BOOK_LIST=0` turns the reading off.
  `python3 book_lists.py` shows what is saved and how old.
- `scan_kalshi._markets` reads the saved series first, REST where it isn't there or is stale. `kalshi_props` now goes
  through `_markets` (the same query it made itself). Each saved market gets the Kalshi feed's own book (`_live_quote`:
  bid, ask, size a second old) in place of the listing's, which was as old as the pass's read.
- `scan_polymarket.events` reads the saved games first (started ones and `before` left out, as REST's read does).
  `scan_polymarket.book` takes the Polymarket feed's book (the same dust rule) before REST, so the pass's book reads of
  tight markets are no calls for the markets the feed watches.
- The feeds' own reads pass `fresh=True`: always REST, never their own copy.
- Fetch PM (`scan_books.kept`): with a fresh list, it reads that and keeps no file of its own. The 5-minute cache from
  earlier today is used only when a feed is down. A leg not found is still read once on REST (`BYPASS`), so a line
  listed in the last minute is never turned down.
- Every board goes through those functions, so this is the same for all of them. With a feed off (`KALSHI_LIVE=0`,
  `POLY_LIVE=0`) or down, everything reads REST as before. Lists the feeds don't read (soccer's Kalshi series, a
  college league with no board leg on Polymarket) are read over REST as before.
- Watch for: a saved Polymarket game's listed bid and ask are up to two minutes old. `quote()` uses them only to choose
  which markets are tight enough to read the book of; a market that turned tight since is left out until the next read.

**Checked**: `scripts/book_lists_check.py` (new; REST calls are stand-ins that count): saving and loading, a list not
rewritten when unchanged, stale / off / bypassed → REST, `_markets` and `kalshi_props` with no call and the feed's book
on, `events` with no call and its start filters, `book` off the feed, Fetch PM with no call and no cache file, a new
line read on REST once. `kalshi_live_check.py` and `poly_live_check.py` now check that the feeds save their lists:
PASS. Also PASS: `books_cache_check.py`, `books_ladder_check.py`, `books_busy_check.py`, `scan_hold_check.py`,
`leg_fair_check.py`, `leg_refresh_check.py`, `leg_refresh_e2e.js`, `poly_week_check.py`, `kalshi_shard_check.py`,
`novig_live_check.py`, `nfl_versus_check.py`, `nfl_q1_check.py`, `line_key_check.py`, `bet_poll_check.py`,
`poly_history_check.py`, `kalshi_group_e2e.js`, `kalshi_group_check.js`, `poly_adopt_e2e.js`, `fetch_pm_check.js`,
`nfl_compare_e2e.js`, `leg_fair_e2e.js`, `synth_check.js`; `py_compile`. **Not checked**: against the live books and
the deployed server; how much faster a pass is.

## 2026-12-08 session (Fetch PM: Kalshi's and Polymarket's market lists kept a while, not read again every ask)

(Max, 12-8: "Can you make poly and kalshi just ask for those games? Or cache it every ask and not reask everything")

- Each Fetch PM that asked Kalshi read every open market of the slip's stats again (a call or more per series). Each one
  that asked Polymarket read every game again (a call per game). Now `scan_books.kept` keeps each list on disk in
  `novig.live_dir()` (`books_cache.<name>.json`), shared by every Fetch PM, Compare rescan and Synth ask.
  `BOOKS_CACHE_S` (300) is how long; `0` turns it off.
  - Kalshi: each series kept on its own (`kalshi_props_kept`), so a points + threes slip and a points + rebounds slip
    share the points list; the NFL game lines as one list (`kalshi.nflgames`).
  - Polymarket: NBA props, NFL props and NFL game lines, a list each.
- Only which markets there are comes from a kept list (ids, lines, games). The price is still the book's quote, asked
  fresh.
- A leg not found in a kept list is looked up once more on a fresh read (`looked_up`), so a line listed since is never
  turned down. A slip with a leg the book doesn't have pays that fresh read, as every ask did before.
- I did the cache rather than "just those games". From another book's slip we don't know Kalshi's or Polymarket's game
  without reading their list first.

**Checked**: `scripts/books_cache_check.py` (new; stand-in readers that count calls): a second ask reads nothing, a new
stat reads only its series, a line listed since is found on the fresh read, a missing line is read fresh once then
turned down, an old list is read again, `BOOKS_CACHE_S=0` reads every time. `books_ladder_check.py`,
`books_busy_check.py`, `scan_hold_check.py`, `poly_live_check.py`, `leg_fair_check.py`, `fetch_pm_check.js`,
`poly_adopt_e2e.js`, `nfl_compare_e2e.js`, `leg_fair_e2e.js`, `synth_check.js`: PASS; `py_compile`. **Not checked**:
against the live books; how long a kept list's market stays good (a market closed in the 5 minutes would be asked
and come back with no price).

## 2026-12-08 session (Fetch PM: Kalshi's and Polymarket's quick no for every prop, NBA and NFL)

(Max, 12-8, after the NBA points rule below: "Do the same for everyone for those 2. Not just nba"; then, on "Polymarket's
other stats: still asked as before": "This sounds like we took a short cut somewhere?")

- `off_ladder` in `scan_books.py` now checks every prop leg Kalshi or Polymarket is asked for, NBA and NFL, the stack's
  other player too ("Kelce 7+ receptions" on a Mahomes slip). Each book is checked off its own live feed's index
  (`_feed_props`, `_feed_who`), where the feed is fresh; with none, the book is asked as before. The NBA points rule
  (5 apart) stays. Game lines are in neither index: asked as before. Other leagues were already turned down at once
  (`need`).
- Yes, it was a short cut. `poly_live.listing` reads every Polymarket game every two minutes, but its index kept only
  the lines it watches (those Novig or Kalshi also list, `wanted`). So it could not show that a line was missing. Now
  `listing(..., every=)` also gives every open prop line it read. `LiveWS.relist` keeps that as `self.lines`, and the
  index file gets it as `"lines": {sport: {name: {stat: [line, ...]}}}`. What is watched is unchanged. An index written
  before this has no "lines": Polymarket is asked as before until the feed relists.
- A player's lines from two games (the feed lists a few days ahead) are merged in "lines". At worst a line from his
  next game lets the book be asked, as before; it never turns one down.

**Checked**: `scripts/books_ladder_check.py` (new; stand-in feed files: NBA and NFL, a stack's other player, a stale
feed, an index with no "lines", no feeds): PASS. `poly_live_check.py` (a new case: `every` lists an unwatched player's
lines), `kalshi_live_check.py`, `leg_refresh_check.py`, `leg_fair_check.py`, `leg_fair_e2e.js`, `fetch_pm_check.js`:
PASS; earlier this session `books_busy_check.py`, `poly_adopt_e2e.js`, `nfl_compare_e2e.js` passed on the first part of
this; `py_compile`. **Not checked**: the feeds against Polymarket and Kalshi themselves, or a Fetch PM's time on the phone.

## 2026-12-08 session (Fetch PM: an NBA leg off Kalshi's and Polymarket's ladder is not asked)

(Max, 12-8, Fetch PM on a ProphetX slip, Stephon Castle 17+ PTS · 2+ 3PM: "Fetch pm took a really long time. Also, skip
ask for nba if it doesn't fall on 10/15 etc")

- Kalshi's and Polymarket's NBA points are milestones 5 apart (10+, 15+, 20+). A Fetch PM still read each book's whole
  list of props, seconds of it, to find no 17+ there. Now `off_ladder` in `scan_books.py` turns that book down at once,
  before anything is read: "Kalshi does not list 17+ points". `on_kalshi` and `on_polymarket` call it when the slip is
  another book's. Only NBA one-player props; NFL and game lines are asked as before.
  - Points: by `STEP` (`{"pts": 5}`), on both books. Over and Under alike (under 21.5 points is the No on 22+).
  - Kalshi's other stats (rebounds, assists, threes...): off its live feed's index (`live_books`), where the feed is
    fresh and has the player's stat; it lists every open line of his game. With no fresh feed they are asked as before.
  - Polymarket's feed index keeps only the lines Novig or Kalshi also have, so it is not used to say a line is missing.
- The rest of the wait is unchanged: the 5 s the scans get to make way (`NV_HOLD_MS`), Novig's quote, the slip's own ↻.

**Checked**: Castle's slip (16.5 points, 1.5 threes) through `scan_books.price`: Kalshi and Polymarket answer in 0.2 s and
0.04 s, "does not list 17+ points"; 15+, 20+ and under 19.5 points pass. A stand-in Kalshi feed (live file and index):
5+ rebounds not in the index turned down, 6+ in it and a stat not in it passed. `books_busy_check.py`,
`scan_hold_check.py`, `fetch_pm_check.js`, `poly_adopt_e2e.js`, `leg_fair_check.py`, `leg_fair_e2e.js`: PASS;
`py_compile`. **Not checked**: against the live books, or how long a Fetch PM now takes on the phone.

## 2026-12-08 session (the book tabs, Scanner and Synth: no text wall, a short header, controls on a fixed grid)

(Max, 12-8, screenshots of the Kalshi, Polymarket, ProphetX and Novig tabs: "Clean up book tabs too. Same way. Fix
top. All this info needed on these tabs. Idk what is but not all of that. Delete the large wall of text at bottom of
all tabs"; then "Again. Don't care about pairs drop down. Never use. Don't like repeating myself"; then "There are 4
books.....")

`public/nba_scan.html` (the Novig, Kalshi, Polymarket and ProphetX tabs; all four checked in Chromium):
- **The text under the list is gone.** The `#foot` text and its builder, with `NBA_FOOT()`. Each button's own
  tooltip still says what it does.
- **The header is two short lines** (`render()`'s status block):
  - "1 of 83 priced at +3% or better";
  - each board's age ("Props 3h · Lines 3h", in the warning colour past 20 minutes), or "12/40" while it prices.
  - Moved into the lines' tooltips: what is hidden or dropped, combo creations and keys, Auto-scan, a stopped
    pass's count, the reasons for missing prices.
  - Taken off: the Kalshi pace line, the last-pass-games line, the Ladder and FanDuel notes.
  - A board with no price at all shows its first reason on line 1. A pass running elsewhere and a note get a short
    third line.
  - The Wife button always has its own line.
- **Controls on a fixed grid**, as on Compare: the sport tabs; the search box; Fetch · Rescan 10 · Clear all;
  Fold all · Hide my bets · Min EV; then Hide maxed where a tab has it. Hide my bets stays in the grid on a phone
  (it used to move under the list); the Kalshi API tier link is still under the list.
- **The pairs / builds menu (`#pair`) is gone**, with its filter in `render()`. Every slip shows, as with "All
  pairs" before. `PAIR_OPTS` stays: it still lists which boards a view may open.

`public/scanner.html`, `public/synth.html`: their text under the page is gone too.

**Checked:**
- Chromium, 390 px wide, the Novig, Kalshi, Polymarket and ProphetX tabs (stand-in server, Wife on): no page
  error. Search, Fetch and Min EV sit at the same height on Kalshi, Polymarket and ProphetX. Novig is 40 px
  higher: it has no Wife button.
- All PASS: tab_line_cards, nba_feed (now checks only the book tabs' builds list), synth, compare_switch,
  compare_unders, fetch_pm, poly_adopt_e2e, bet_refused, kalshi_group_e2e, leg_fair_e2e, kalshi_wife,
  nfl_compare_e2e, novig_alerts.

**Not checked:** on Max's phone, or with the real server's numbers in the header.

## 2026-12-08 session (Compare: one look for every book's bet buttons; "I bet" with no dollars)

(Max, 12-8, a screenshot of a ProphetX slip and a Kalshi slip opened on Compare: "I don't like how these look
different. I also don't need to tell it how much we bet on novig or px. Just that we did so they can match FV to it
later"; then: "Put the $ box on the left. And confirm on right. Alls. Make it do if you click on the box, and there
is a number there, it writes over that box")

`public/best.html`, the opened slip's actions (`.acts`):
- Every book's actions have one shape. The first row is a small cell on the left and a wide green bet button on the
  right (`.a1`). Under it are Fetch PM, Fetch Pikkit and Discord, three even cells (`.a2`).
  - Kalshi / Polymarket: the stake box, then Bet / Confirm.
  - Novig / ProphetX: "I bet", then Open on the book (now green, as Bet is).
- Novig / ProphetX "I bet" (`note()`) no longer takes a stake. It marks the slip as bet: a flag in the main tab's
  list (`noteBet({ flag: true })`, stake 0), the same kind of note the Novig tab's own "I bet" has made since 12-3.
  The flag keeps the slip's fair value and price. Pikkit's sync brings the stake. Once marked, the button reads
  "Bet ✓" and can't be pressed again (`flagged()`). The stake box is gone from those slips.
- A tap on the stake box selects what is in it, so a number typed writes over it. This happens on a tap only: the
  redraw that gives the box its focus back while typing doesn't select. The box's up / down arrows are hidden.

**Checked:**
- In Chromium, 390 px wide, a Kalshi slip and a Novig slip opened (screenshot): the same two rows, the box on the
  left.
- A box holding 120, tapped and typed 75, holds 75.
- All PASS: compare_switch, compare_unders, compare_line_cap, fetch_pm, poly_adopt_e2e, bet_refused,
  nfl_compare_e2e, kalshi_group_e2e, tab_line_cards, leg_fair_e2e, kalshi_wife.

**Not checked:**
- On Max's phone.
- A Compare flag reaching the ledger and Pikkit's sync filling in its stake. It is the same flag shape the Novig
  tab sends (`nba_scan.html` `ledgerNotes`), but no check runs it end to end.
- The stand-in slips had no Novig app link, so "Open on Novig" was not in the screenshot.

## 2026-12-08 session (Compare: the builds and Overs / Unders menus taken out)

(Max, 12-8, a screenshot of Compare: "Remove the over/under down and the builds thing. I have never used those.")

`public/best.html`: the `#build` and `#side` menus are gone, with `NBA_BUILDS`, `BUILD`, `SIDE`, `sideOf()` and
`buildShown()`, and their test in `render()`'s filter. Every slip shows, as with "All builds" / "All sides" before.
The controls' grid lost that row. It is now the sport tabs, the search box, then Fetch all · Rescan top 10 · Clear all,
then Fold all · Hide my bets · Min EV %. The NBA scan tabs' own builds (`nba_builds.py`) are unchanged; only
Compare's menu is gone.

**Checked:**
- `compare_unders_check.js`: no menu; the Over, the Under and the line slip each a line.
- `compare_switch_check.js`: every control and the list stay put on six switches, on a phone-sized page.
- Also PASS: compare_line_cap, fetch_pm, poly_adopt_e2e, bet_refused, nfl_compare_e2e, kalshi_group_e2e,
  tab_line_cards, leg_fair_e2e.

**Not checked:** on Max's phone.

## 2026-12-08 session (Compare: the buttons, menus and search box on a fixed grid)

(Max, 12-8: "I also don't like how the buttons move around. And the filters. And the search box")

The controls used to wrap as their widths fell. A button's words change ("Fold all" / "Open all", "Fetch all 4" /
"Fetch all 3" / "Stop", "Hide my bets" / "Bets hidden · show"), and NBA's menus come and go. So the search box and
buttons moved between rows. In `public/best.html` the controls are now a grid of three even columns, and each
control has its own cell:
- the sport tabs, five even tabs across;
- the search box, the full width;
- builds (two cells), sides;
- Fetch all, Rescan top 10, Clear all;
- Fold all, Hide my bets, Min EV %.

Every cell is 34 px high, and words that don't fit are cut short. NBA's two menus stay in their cells on the other
sports, greyed out (`buildShown()` now sets `disabled`, replacing the `visibility` added earlier today). The
Overs / Unders menu's "Overs + Unders" is now "All sides", to fit its cell.

**Checked:**
- `scripts/compare_switch_check.js`'s phone part now measures every control (left, top, width) and the list
  across six sport switches, tapped and loaded: none moves.
- `compare_unders_check.js` checks `disabled`.
- All PASS: compare_switch, compare_unders, compare_line_cap, fetch_pm, poly_adopt_e2e, bet_refused,
  nfl_compare_e2e, kalshi_group_e2e, tab_line_cards, leg_fair_e2e.
- Looked at a 390 px screenshot of NBA and NHL.

**Not checked:** on Max's phone. A wide desktop window is the same grid, at most 190 px a column.

## 2026-12-08 session (Compare: one header and one set of buttons on every sport, so nothing moves)

(Max, 12-8, a second screen recording of Compare: "Still jumps. Really bugs me"; then: "All of those words at the top
are annoying. Make them consistent so it doesn't look unorganized")

The recording showed the sport tabs themselves moving. Their place depended on the header above them, and the
header's size changed with each sport. NHL's line was short enough for the Wife button to sit beside it, so NHL
was a line shorter. Each sport's line wrapped differently ("450 slips · 70 over 3h old not shown"). NBA's two menus
(builds, Overs / Unders) pushed the buttons down a row and went away on the other sports.

`public/best.html`:
- New `statusHTML(S, loading)` draws the header as two lines on every sport, loaded or loading.
  - The first line is the four books, always Novig, Kalshi, Polymarket, ProphetX, in four even columns. Each shows
    one short word: "38m" since its last pass, "12/40" while pricing, "busy", "error", or "–" (dimmed) for a book
    with no board for the sport. What used to be spelled out ("then NFL Props", the error text) is in each book's
    tooltip.
  - The second line is the count: "450 slips · 70 hidden (3h+ old)".
  - A sport still loading draws the same two lines with "…" and "Loading NHL…". `#status` keeps two lines' room,
    and the Wife button always has its own line.
- `buildShown()`: NBA's two menus are hidden with `visibility` on the other sports, not taken out. The buttons sit
  in the same place on every sport.
- `.board` is `flow-root`, so the first card's margin doesn't move where the list starts.

**Checked:**
- `scripts/compare_switch_check.js` has a phone part (390 px wide, the Wife button on, NBA with four books and 70
  old slips, NHL with three and none). Over NFL, NHL, CBB, NBA, NHL and NFL, tapped and then loaded, the sport tabs,
  Fetch and the list stay at the same height. Before this change the list's top moved 12 px; the header's sizes
  were what the recording showed.
- `compare_unders_check.js` now checks the menu's `visibility`.
- All PASS: compare_switch, compare_unders, compare_line_cap, fetch_pm, poly_adopt_e2e, bet_refused,
  nfl_compare_e2e, kalshi_group_e2e, tab_line_cards, leg_fair_e2e.
- Looked at a phone-sized screenshot of NBA and NHL side by side.

**Not checked:** on Max's phone. The book tabs (`nba_scan.html`) are unchanged.

## 2026-12-08 session (Compare: the explanation under the list taken out)

(Max, 12-8, a screenshot of the text under Compare's list: "Delete all of this at bottom. Don't need it. I know what this does")

`public/best.html`: the `#foot` text (what Compare shows, Fetch all, bet size, NHL line caps) and its `.foot` style
are gone. A 40 px space is left under the list so the last card isn't on the screen's edge. The buttons' own hover
titles are unchanged.

**Checked:** compare_switch, compare_unders, compare_line_cap, fetch_pm, poly_adopt_e2e, bet_refused (all PASS).
**Not checked:** on Max's phone.

## 2026-12-08 session (Compare: switching sport without the lag and the jump)

(Max, 12-8, a screen recording of Compare, tapping NBA, CBB, CFB, NHL and NFL: "Still some weird lag. Jumping")

The recording showed three things. They come from `public/best.html`'s sport buttons, not the server: Railway's logs
show `/api/nba/best` answering the phone in 60–490 ms.
- The last sport's header stayed up until the new answer came. The CBB tab sat over NFL's "450 slips · 70 over 3h
  old", and the NFL tab over CBB's "517 slips". A tap cleared the list but not `#status`.
- The list went blank on every tap, so the page's long text jumped up into its place, then back down when the list
  came.
- Every tap waited on the network, even for a sport opened seconds before.

Now:
- `CACHE` keeps each sport's last answer for `CACHE_MS` (5 min). A tab tapped again shows its list and header at
  once, and the new answer, still asked for, replaces them.
- A sport not loaded yet shows "Loading NHL…" in the header and the list at once. The list keeps its height
  (`min-height`) until the answer is in, so nothing under it moves.
- A Bet on a row shown from the kept list is checked against the book's price by the server, as every Bet is.

**Checked:**
- New `scripts/compare_switch_check.js` ("ALL COMPARE SWITCH CHECKS PASS"): Chromium, a stand-in server answering
  0.8 s late. It covers the "Loading" header and list, the held height, a kept sport shown at once and then
  refreshed, and three quick taps ending on the right sport. Against the old page it fails four ways, as the
  recording shows: NBA's count under the NHL tab, the list from 358 px to 24 px, NHL's count under NBA.
- Also passing: compare_unders, compare_line_cap, fetch_pm, poly_adopt_e2e, bet_refused, nfl_compare_e2e,
  kalshi_group_e2e, tab_line_cards, leg_fair_e2e.

**Not checked:** on Max's phone. The book tabs (`nba_scan.html`) were not changed: the recording was of Compare.

## 2026-12-08 session (a review pass over the speed work: fixes)

(Max, 12-8: "Take one more quick pass through the code, looking for bugs and ways to optimize.") A code review of the
session above found these; each is fixed.

- **The fast leg refresh could read Novig's catalog every few seconds.** A fast run (`nvLegFastTick`) only knew that
  `novig_live.json` was fresh, not that the feed watched every league on the boards. The feed watches NBA, NHL and
  NFL, so a CBB or CFB leg made `leg_refresh.py` read Novig's catalog over the network on every fast run: about 12
  reads a minute, not 1, on the per-IP limit the scans share. Now:
  - fast runs pass `--live-only`. `leg_refresh.once()` then puts `_live_only` in `novig.http_catalog`'s place
    (and puts it back after the legs), so nothing is read over the network;
  - a leg the feeds don't hold keeps its last read from `leg_fv.json` (the summary's new `kept`), until a full run;
  - `nvLegFastTick` starts the full run itself once `LEG_REFRESH_MS` has passed since the last full one
    (`NV_LEGLIVE.fullBegan`). A fast run in progress made the minute's timer pass it by.
- **`keepalive.py`:**
  - before a kept connection is used, `_dropped()` looks at it, and one whose far end has closed it is let go. A
    POST or PUT (Kalshi's accept) could be sent down a dead connection and lost: "The bet may or may not have gone
    in";
  - a TLS close (`ssl.SSLEOFError`, `SSLZeroReturnError`) now counts as a stale connection, as a reset does;
  - a redirect is followed without sending the request a second time (`_redirect`, urllib's rules);
  - a request with no User-Agent gets urllib's (`Python-urllib/3.x`) as before; ProphetX's calls name none, and
    http.client sends none.
- **The DraftKings bet drop is the owner's only.** `nvLedgerTrim` and `nvLedgerImport` dropped every ledger's
  DraftKings bets, a group member's too; Max asked about his own ("I don't need my old DK bets"). A member's
  are left alone now. Between the deploy (04:00 UTC) and this fix a member's DraftKings bets kept from an export file
  would have been dropped. Pikkit's sync already let go any member bet off Novig or ProphetX, so there were likely none.
- The Wife button's Kalshi Bet gets the warm spare, as `nvBetSpawn`'s comment said (`!mem || alt`): its key is
  the owner's, from the environment.
- `scan_polymarket.place()`: always one read, even with a `--wait` under 0.05 s. The comment now says the last read
  can come a tenth of a second after `--wait`, at Polymarket's pace.
- Bet history's book menu no longer lists DraftKings in its markup (`public/bet_review.html`).

**Checked:**
- `scripts/bet_poll_check.py` has new cases ("ALL BET POLL CHECKS PASS"):
  - a kept connection the server closed is let go before use, and the POST goes out once, on a new connection,
    with no retry. It fails with the `_dropped` check taken out;
  - the default User-Agent;
  - a GET's redirect and a POST's 302 each sent once.
- `scripts/leg_refresh_check.py` has new cases ("ALL LEG REFRESH CHECKS PASS"): `--live-only` reads no catalog and
  keeps every leg at its last read, `http_catalog` is put back, and a full run after it reads the catalog again.
- Also passing: leg_fair (both), kalshi_live, poly_live, novig_live, novig_gate, poly_week, books_busy, scan_hold,
  leg_refresh_e2e, leg_fair_e2e, bet_books_e2e, kalshi_wife, kalshi_group_e2e, kalshi_group_check, fetch_pm,
  poly_adopt_e2e, kalshi_owner_pool, pikkit_sync, novig_live_server, and `py_compile`.
- `bet_refused_check.js` failed once in that run, then passed 15 times in a row. It drives Chromium with fixed
  waits; the one failure's output was not kept, so the cause is not known.

**Not checked:** `_dropped()` against the real books' servers, and how often their idle connections close. The fast
refresh with a CBB or CFB board on the live server.

## 2026-12-08 session (speed: legs repriced on a move, kept-open connections, the Bet button's early accept, a warm Bet; MLB, first dunk and DraftKings taken out)

(Max, 12-8, with a post about making an app faster: "Is there anyway we can speed everything up", then "Yes. All of
it." Then: "Also delete stale code that we don't need anymore. That prob slows us down. Anything on MLB. That's what
this started as", "Delete first dunk model as well", "Delete everything related to DK. We don't need that anymore",
"I don't need my old DK bets.")

### Faster

- **Legs priced again when the feed moves, not only each minute.** `server.js`: `nvLegFastTick` looks every second.
  While `novig_live.json` is under 10 s old, it starts `nvLegRefresh` again once the last run is done, at least
  `LEG_FAST_S` (5) seconds after the last one began and at least 3× as long as that one took. It stops when a run
  fails, times out, or takes `LEG_FAST_MAX_S` (8) seconds or more, and the minute's run goes on as before. While the
  feeds are live, `leg_refresh.py` reads only their files, so a quicker run asks no book anything more.
  `LEG_FAST=0` turns it off. `nvLegRefreshState` shows `fast`.
- **One connection a host, kept open.** New `.claude/skills/nba-sgp-fv/keepalive.py`: `urlopen()` in place of
  `urllib.request.urlopen`, with a pool of up to 8 connections a host, each let go after 4 s idle (CloudFront closes
  them at about 5). A kept connection that has gone stale is tried again on a new one: a GET, or a POST that never
  went out. An HTTP error still raises `HTTPError` with its headers and body. A redirect, an HTTP(S)_PROXY or
  `KEEPALIVE=0` goes through `urllib` as before. Used by `scan_kalshi.py`, `scan_polymarket.py`, `scan_prophetx.py`,
  `novig.py`, `books.py`, `sharp.py` and `pinnacle.py`.
- **The Bet button takes a good quote as soon as it comes.** `scan_kalshi.place()` reads the quotes every
  `BET_POLL_S` (0.5 s) and accepts the first that clears the slip's minimum payout and EV. Before, it always waited
  the whole `--wait`. With none good enough it waits the whole `--wait` as before. `scan_polymarket.place()` does the
  same, one read a second (Polymarket's limit, `READ_S`). The scans' own quote waits are unchanged: their reads
  are already at Kalshi's rate limit.
- **A warm Bet.** `server.js` `nvBetSpawn()`: after the owner's Bet, a spare `scan_kalshi.py` / `scan_polymarket.py`
  with the same arguments is started and waits for the next one. It saves Python's start-up (about a second).
  It is for the owner only (a group member's Bet starts as before) and is stopped after `NV_WARM_MS` (15 min).
  `NV_WARM=0` turns it off.
- **The front page no longer downloads MLB data.** `public/index.html` fetched nine MLB aggregate files, about
  340 MB before gzip, on every visit, with the MLB tab hidden, and the server gzipped them each time. That is gone
  with MLB (below). The page is now about 29 KB.
- Railway region (Max, 12-8: "Yes. Move server. Why not??"): the `mlbsgp` service and its volume (`/data`) moved
  from us-west2 to US East (`us-east4-eqdc4a`, Virginia), nearer Kalshi, Polymarket and Novig. Max then moved the
  Postgres service there too (Max, 12-8: "Moved postgres"), so the app and its database are side by side again.
  During the database's switch (about 30 s) 19 scan readings were not kept ("[db] scans not kept"); bets were.

### Taken out

- **MLB.** The MLB pages of `public/index.html` (pitcher, teammate, EV finder, the global page and their scripts),
  `server.js`'s MLB routes (`/api/extract`, `/api/extract-batter`, `/api/sgp-insight`, `/api/combo-spec`,
  `/api/dk/games`, `/api/dk/markets`, `/api/dk/featured`, `/api/dk/find-sgps`, `/api/dk/find-sgps-teammate`,
  `/api/lineups`), `build_aggregates.py`, `build_pitcher_data.py`, `build_teammate_aggregates.py`, the MLB `.xlsx`
  files, `combo_spec.json`, `espn-2026-pitcher-supplement.json`, `mlb_sgp (1).html`, `mlb_sgp_data (1).json`,
  `public/data/{aggregates,pitchers,teammate_aggregates}_*.json`, `slot_pair_baselines.json`, the MLB scripts and
  the MLB steps of `.github/workflows/refresh-data.yml` (now "Refresh NBA + NFL + NHL data"). `?sport=mlb` opens
  the NBA page.
- **First dunk.** `public/nba_dunk.html`, `public/utils/firstDunk.js`, `scripts/nba_first_dunk.py` and its check,
  `nbaLineups.js` (`/api/nba/injuries`, `/api/nba/lineups`), `/api/dk/nba-first-dunk`, its data files and its CI step.
- **DraftKings.** `dk_api.py`, `scan_dk.py` and the `dknba` board (its tab in `nba_scan.html`, `NV_DK_PY`, its
  places in `NV_LEAGUES` and the rest), DraftKings in `books.py` (FanDuel stays), the hidden DraftKings tabs of
  `index.html` (NBA EV, tennis, soccer / World Cup) with their scripts in `public/utils/` and their routes (tennis,
  World Cup, soccer sweep, `/api/dk/price`, `/api/dk/find-sgps-nba`, `/api/dk/cookies`, the NBA and tennis sheet
  OCR, and the NBA correlations upload that only the NBA EV tab read), `pinnacleSoccer.js`, the DK and soccer smoke
  tests and fixtures, `curl_cffi` and `openpyxl` (`requirements.txt`) and `multer` (`package.json`).
  `/api/pinnacle/nba-props` (the NBA correlations page reads it) went through `dk_api.py`; it now runs
  `pinnacle.py --nba-props` (`pinnacle.nba_props()`, the same code moved over). Pikkit's sportsbook lines,
  DraftKings' among them, still feed the sharp blend (`NV_PK_BOOKS`): those are other books' prices, not bets on
  DraftKings. The Novig, Kalshi, Polymarket and ProphetX boards, the ladder and NBA quarters tabs are unchanged.
- **The DraftKings bets.** `nvLedgerTrim()` drops every bet with `book: 'dk'` from each ledger (the owner's and each
  member's) and from Postgres (`nvDbDrop`), a minute after the server starts and every half hour. `nvLedgerImport()`
  skips a DraftKings bet in an export file or from Pikkit. Bet history no longer offers DraftKings as a book.
- `ANTHROPIC_API_KEY` is no longer read (the screenshot OCR went with the tabs that used it).
- Docs: `CLAUDE.md`, `TESTING.md`, `PROJECT_OVERVIEW.md`, `LOCAL_RUN.md` (now short: it was mostly reaching
  DraftKings from home) and `nba-sgp-fv/SKILL.md`. `NBA_DEPLOY.md` (the correlations upload) is deleted.

**Checked:**
- New `scripts/bet_poll_check.py` ("ALL BET POLL CHECKS PASS"):
  - Kalshi's and Polymarket's `place()` against stubbed books. A good quote is taken at about 1.0 s on Kalshi and
    1.05 s on Polymarket, not at the end of the wait. A price under the minimum is refused after the full wait.
  - `keepalive.urlopen` against a local server: one connection reused, a dropped one retried, error bodies kept.
- `scripts/leg_refresh_e2e.js` has a new part 6: with a fresh `novig_live.json` and `LEG_FAST_S=1` the legs are
  priced 4 or more times in a few seconds; with the feed stale they are not.
- The DraftKings bet drop: a server started on a stand-in ledger with one DraftKings bet and one Novig bet kept only
  the Novig bet after its first trim.
- `/api/pinnacle/nba-props` called live: Pinnacle's NBA lines came back through `pinnacle.py`. On stand-in data the
  moved `nba_props()` gave the same output as the old `dk_api.pinnacle_nba_props`.
- `public/index.html` in Chromium: every tab opens, `?sport=mlb`, `nbadunk` and `tennis` open the NBA page, and none of
  the removed scripts or MLB data is fetched.
- Every check in `CLAUDE.md`'s table passes, run after the removals:
  - Python: leg_refresh, leg_fair, kalshi_live, poly_live, novig_gate, novig_live, kalshi_shard, poly_week,
    scan_hold, books_busy, line_key, nfl_q1, nfl_versus, nba_unders, nba_feed, poly_history, nhl_tonight, px_event,
    nba_builds --check.
  - Node: kalshi_group_e2e, kalshi_group_check, poly_adopt_e2e, fetch_pm_check, bet_refused_check,
    compare_unders_check, synth_check, kalshi_wife_check, kalshi_owner_pool_check, bet_books_e2e,
    pikkit_sync_check, poly_grade_check, novig_live_server_check, nfl_compare_e2e, novig_alerts_check,
    line_key_check, box_stack_check, paper_check, leg_fair_check, leg_fair_e2e, leg_refresh_e2e,
    compare_line_cap_check, tab_line_cards_check, px_pass_log_check.
  - `py_compile` of every script.
- The removed checks went with the code they tested: the NBA EV tab's, first dunk's, DraftKings', MLB's and soccer's.

**Not checked:**
- How much faster any of this is on the real books and on Railway. Nothing was timed there.
- `keepalive.py` against the real Kalshi, Polymarket, ProphetX, Novig and Pinnacle servers, and how long each keeps
  an idle connection.
- A real Bet with the early accept or the warm spare.
- The DraftKings bet drop on the real ledgers and Postgres: it runs at the first trim after the deploy.

## 2026-12-08 session (Discord alerts as a bet slip picture, EVC and book logos)

(Max, 12-8, with a question from the channel, "is there a way we can make the discord pings more readable? Or diff
formatting? Like game-player-prop", and DraftKings' bet slip beside it: "Can you make it ping a bet slip with EVC
logo? Show everything still." Then: "And add the logo from the book they should be betting", "We'll have to clean
up a lot of the words.")

`novigAlerts.js`, `embed()`: every Discord message (automatic alerts, the Discord button, the test button) now reads
like a book's slip:

```
[book logo] Novig
Charles Bassey: 10+ PTS, 7+ REB · 3.90x · +11.0%        <- the heading, unchanged (the notification line)
🏀 **GSW @ NOP** · Tue, Dec 8 · 7:10 PM
**SGP +290**
**10+** │ Charles Bassey Points
**7+** │ Charles Bassey Rebounds
───────────────
💰 3.90x · 📈 EV +11.0% · 🎯 QK 0.60u
⬇️ Down to 3.68x (+268) · ⚖️ Fair +250
**Open app ↗** · Computer ↗
[EVC logo] EV Collective · NBA                           (EVC logo also in the corner and as the sender's picture)
```

- New `slipLegs(row)`: a leg a line, the number bold, then whose leg and the stat in full words (`LEG_WORD`:
  Cmp → Completions, U60.5 Rec Yds → Under 60.5 Receiving Yards). Built from `heading()`'s words, so a two-player
  slip names each leg's player by last name as before. A leg with no number (a game line, double-double) is `▸` and
  its words.
- The game moved from the last line to the top, in bold. The price, EV and QK share a line; bet-down and fair share
  the next. The book's name is no longer repeated in the body (its logo and name head the message). "Bet down to" is
  "Down to"; the link lines are "Open app ↗ · Computer ↗", "Open combo ↗", "Open game ↗". Everything that was in the
  message still is.
- Logos: `author.icon_url` is the book's own logo (`public/logos/<book>.png`, already used by Compare); the EV
  Collective logo (new `public/evc_logo.jpg`, Max's image) is `thumbnail`, `footer.icon_url` and the post's
  `avatar_url`. Discord needs full addresses, so these come from `PUBLIC_URL` / `RAILWAY_PUBLIC_DOMAIN`; with
  neither, the message has no pictures and is otherwise the same. Both files are served without the passcode.
- The title (heading) is unchanged: it is the line a phone's notification shows (Max, 11-19).

Then (Max, 12-8: "Can you actually make a picture??? Every time"): every message now carries a **picture of the
slip**, drawn fresh for each post.

- New `slip_image.py` (Pillow, fonts in `fonts/`: Inter, OFL, licence in `fonts/OFL.txt`): reads the slip as JSON
  on stdin, writes a PNG. White slip like DraftKings': EV Collective logo top left, "Bet on" the book with its logo
  top right, the game with its date and time in words ("Tue, Dec 8 · 7:10 PM EST", `ALERT_TZ`), a green SGP box,
  "2 Pick Parlay" and the price, a leg a line, then Odds / EV / QK / Bet down to / Fair in light green boxes, and
  notes (moved up, game-time decision, modelled fair) under them. A TEST / MOVED UP / PLAYER OUT tag in a corner.
- `novigAlerts.js`: `embed()` builds the picture's spec (`e.spec`, hidden from what is sent) from the same words
  as the text. `drawSlip()` runs `slip_image.py` (15 s limit). `create()`'s `message()` draws it and `post()` sends
  Discord's multipart form (`payload_json` + `files[0]` `slip.png`, shown as the embed's image). An edit (MOVED UP)
  sends a new picture in place of the old one. With the picture, the embed's text is the title (the notification
  line), the game in words for the grading bot, and the links; the numbers are in the picture.
- If the picture can't be drawn (no Pillow, a crash, too slow), the message goes as the text slip above and the
  log says "sent as text". `ALERT_PICTURE=0` turns the picture off.
- `requirements.txt`: `Pillow>=10`. Railway's next build installs it.
- Then (Max, 12-8: "Type the full team gs warriors"; "Don't say game time decision. And show +475 (5.75) so it's
  just 4 boxes below"): the picture's game is in full, DraftKings' way, "GS Warriors @ NO Pelicans" (new `TEAM_FULL`
  / `teamNames()`: NBA, NFL and NHL codes and the other codes books use; other sports and names already full stay as
  they are; the message's text keeps "GSW @ NOP" for the grading bot). The price reads "+475 (5.75)", the Odds box
  is gone, and the four boxes (EV, QK, Bet down to, Fair) sit two to a row. The picture has no game-time-decision
  note. The game's time goes to a line of its own when it doesn't fit beside the teams.
- Then (Max, 12-8, of a CBB slip in the channel whose legs read "OU team total Under 80.5" and "Under 135.5": "The 2
  lines are very confusing"): game-line legs take the slip's shape too, the number first (new `gameLeg()`):
  "Under 80.5 │ OU Team Total", "Under 135.5 │ Game Total", "-3.5 │ PIT Spread" (also "TA&M wins by over 3.5"),
  "ML │ Ohio State to Win", a first half "(1H)". Player props are as they were. Checked by `novig_alerts_check.js`.
- Then (Max, 12-8, with DraftKings' own slip for the same game: "Alabama State @ Oklahoma", "Under 79.5 | Oklahoma:
  Team Total Points"): teams in full on college slips too. `scan.py` `cfb_candidates()` (CBB and CFB boards) puts
  `team_names` on each row, `{ "OU": "Oklahoma", ... }`, off Novig's team-total descriptions ("Oklahoma 80.5
  TEAM_TOTAL"), which it already read for Pinnacle's match. `novigAlerts.js` `teamFull()` reads it first, then the
  NBA / NFL / NHL table, for the picture's game and its game-line legs ("Under 79.5 │ Oklahoma Team Total",
  "-3.5 │ PIT Steelers Spread"). The message's text keeps the codes. A row priced before this has no names and
  shows the codes until the next pass. Checked: `novig_alerts_check.js`, `python -m py_compile` on every script,
  `leg_fair_check.py`, `nfl_q1_check.py`, `nfl_versus_check.py`, `line_key_check.py`. Not checked: a live CBB pass
  (Novig's catalog was read once by hand to see the team-total wording).
- Then (Max, 12-8: "Make it say 2.78x"): the picture's price reads "+178 (2.78x)". Checked: `novig_alerts_check.js`.
- Then (Max, 12-8, a Galatasaray @ AEK Athens slip in the channel whose legs read "Galatasaray win" and "AEK Athens
  O4.5 corners" beside "Under 3.5 | Galatasaray Corners"): soccer in the same shape. `gameLeg()` reads "X win" as
  "ML │ X to Win"; a soccer board's "Over 2.5" is "Total Goals" (else "Game Total"); `slipPairs()` reads an O
  before the number as it did a U, "Over 4.5 │ AEK Athens Corners". Checked: `novig_alerts_check.js`.
- Then (Max, 12-8, a Polymarket slip, "Rhamondre Stevenson under 50 rushing yards" / "no touchdown", its Fair box
  across the whole row, and "Tuch Points" on a Kalshi NHL slip: "Looks weird"): `slipPairs()` reads Kalshi's and
  Polymarket's words, "Under 50 │ Rhamondre Stevenson Rushing Yards", "No TD │ Rhamondre Stevenson", "Anytime TD",
  "Double-Double │ Trae Young", with stats in title case; a last name the heading gave a leg is the full name when
  the row's player has it ("Alex Tuch Points"). The picture always has its four boxes; QK or Bet down to with
  nothing to show reads "—". Checked: `novig_alerts_check.js`.
- Then (Max, 12-8, of an Aaron Wiggins Polymarket message: "Remove top words. Just say Link or something"): with the
  picture, the message has no book line, no heading and no game line above it, only "**Link ↗**" (the heading's old
  link: Novig's app link, Kalshi's combo or game page, Polymarket's game, ProphetX's slip) and, for Novig and
  ProphetX, "Computer ↗" beside it. The game, its date and start move to the footer under the picture in words,
  "EV Collective · BOS @ ATL · Tue, Dec 8 · 7:05 PM EST", for the grading bot. The text-only message (no picture)
  is as it was. Checked: `novig_alerts_check.js`. Not checked: whether the grading bot reads a footer (it read the
  description's game line before).

**Checked:** `node scripts/novig_alerts_check.js` passes. It covers the text lines (logos, one player, a QB stack
with an Under, a double-double, a game-lines slip) and the picture path: multipart body, `attachment://slip.png`,
the spec's words, text when drawing fails, a MOVED UP edit with a new picture, and a real `slip_image.py` drawing
(a 1000 px PNG). Pictures of an NBA and an NFL Kalshi slip were looked at by eye. `npm start` locally:
`/evc_logo.jpg` and `/logos/prophetx.png` answer 200. `python -m py_compile slip_image.py`.
**Not checked:** a real post to Discord (the multipart form follows Discord's documented webhook upload, but no
webhook here). Pillow's install on Railway's build is not seen.

## 2026-12-08 session (a Bet button's bet held until Kalshi lists it)

(Max, 12-7, Compare, BKN @ CHI: "Still happening": "Bought: $100 at +351" on BKN moneyline + Under 226.5 and
"Nothing in yet · QK $272" above it, with the fix below live.)

A Bet button's note was let go at the first read of the account made after the bet. Kalshi can list a new combo a
while after that read, so the note went and no position took its place: the header said "Nothing in yet" and the
box offered the whole QK again. A note is now let go only once a read after it holds a position that is its slip.

- `public/best.html`: `shown(b)` (a position `posHit` on the note's row, or one naming its player); `pending` needs it.
- `public/nba_scan.html`: `btnShown(b)` (`held` on the note's row, a Compare note's row by its books' combo or
  markets, or the player's name); `pendingBtn` needs it.

A note no position ever matches counts until its game is over (5 hours after the start), as Novig's notes do. It is
never counted twice: a position counts on a card only by the same matches.

**Checked**: `kalshi_group_e2e.js`, `kalshi_group_check.js`, `poly_adopt_e2e.js`, `fetch_pm_check.js`,
`bet_refused_check.js` (failed once run straight after the others, passed 3 of 3 on its own), `compare_unders_check.js`,
`compare_line_cap_check.js`, `tab_line_cards_check.js`, `leg_fair_e2e.js`, `kalshi_wife_check.js`: all PASS.
**Not checked**: against the live Kalshi account. Not known whether the BKN @ CHI position's legs match the slip's
markets (`lk`) once Kalshi lists it; if they don't, the note keeps the bet on the card instead.

## 2026-12-08 session (a game card's Kalshi bet missing from its header)

(Max, 12-7, Compare, MIA @ IND: "Missing bet. Says not in yet. But I have something on lines", $424 bought on Kalshi
at +207 on IND team total Under 116.5 + Under 232.5; then "I thought we made a matcher for everything. Double check that".)

There is a matcher for every slip: `posHit` in `public/best.html` puts a Kalshi or Polymarket position on the slip
whose combo ticker or markets (`lk`, from `nvRowLegKey`) it is. But `onName` only handed it positions whose Kalshi
title held the card's name. A player's name is in his combo's title; a game card's ("MIA @ IND") never is in Kalshi's
words for a game-line combo ("no IND Pacers over 116.5 points, no Over 232.5 points"). So the Bet button's note counted
the bet until the account was read again, then it dropped out: header "Nothing in yet", no "In:" on the slip, and the
stake offered was the whole QK again.

- `public/best.html` `onName`: a position also counts on a card of one name when it is one of that card's slips
  (`posHit` on the rows with the same `player`). NHL line cards are unchanged.
- `public/nba_scan.html` `nameOn`: the same, by `held()` on the board's rows with the same `player`.

**Checked**: `kalshi_group_e2e.js`, `kalshi_group_check.js`, `poly_adopt_e2e.js`, `fetch_pm_check.js`,
`bet_refused_check.js`, `compare_unders_check.js`, `compare_line_cap_check.js`, `tab_line_cards_check.js`,
`leg_fair_e2e.js`: all PASS.
**Not checked**: no check feeds a game-line position into a game card's header; not tried against the live Kalshi
account. It relies on the slip's `books.kalshi.combo` / `lk` matching the position's ticker / legs, as `posHit` already
did for the slip lines.

## 2026-12-07 session (Compare: Overs / Unders)

(Max, 12-7, of the NBA player-prop Unders below: "Yes. Push to combined tab too")

Compare (the combined tab) already lists an Under + Under slip as its own line beside its Over + Over: the server
matches books' slips by player, stat, line and side (`nvSlipSig`), and the page writes an Under leg as one.

- `public/best.html`: an **Overs + Unders / Overs / Unders** menu beside the build menu (`#side`, `SIDE`, `sideOf`),
  NBA only. A slip whose every leg is an Under (or a No) is an Under slip; a prop's Under with a game line (the best
  players' builds) stays under Overs, as it was built before the Unders.
- `CLAUDE.md`: the new check in the Kalshi / Compare row.

**Checked:** `node scripts/compare_unders_check.js` (new: Chromium on fixture rows, no server; ALL PASS),
`compare_line_cap_check.js`, `poly_adopt_e2e.js`, `fetch_pm_check.js` (all pass). **Not checked:** Compare with real
Under slips from a live pass.

## 2026-12-07 session (NBA player props: Unders on Kalshi, ProphetX and Novig)

(Max, 12-7: "lets add NBA player props unders, turn on for novig and kalshi and px. not for poly (yet). should be same
builds just other way around")

Each Over + Over slip of Points + 3s, Player pairs, Three of his own, Top teammates and Passer + scorer is asked again
as Under + Under: the same legs' other sides, at the same r. The Gaussian copula's chance of both Unders at r is the
joint of the Unders' own chances at that r, and the game logs say one player's Under + Under pairs carry the Overs' r
(`scripts/nba_combo_r.py`, 12-7). Each Under leg is its own worst-case fair value, as every board's Under already is.

- `nba_builds.py`: `UNDER_BUILDS`, `CANT_UNDER` (by book), `under_ok(c, book)`, `track(c)`. Left as Overs: double-
  doubles, combined stats, steals + blocks, and the best players with a line (that build already takes a prop's Under
  with the line's other side). Not flipped: a leg moved off another line, a 10+ leg held to the double-double, a
  forced slip. The queue (`rank`, `save_ev`) keeps the Unders' EV record apart ("pts3:u"), so a losing Over build
  doesn't sink its Unders, and new Under slips take their own turns.
- `scan_kalshi.py`: `nba_under_leg`, `nba_unders` (nba, nba3, nbatri, so the `nbaall` pass). An Under is a No on the
  same market (`yes: False`, key `TICKER:n`, as the NFL boards' No legs), at `no_p`; `pick_leg` keeps Novig's Under id
  (`nv_u`) for Novig's price on the slip. The refresh and Bet already handle No legs. Polymarket's pass runs the same
  builder and gets none (`CANT_UNDER["polymarket"]`).
- `scan_prophetx.py`: `pick_leg` keeps the line's Under (`u`: its line id, fair value, Novig's id); `under_leg`,
  `unders`; `leg_text` reads "U19.5 PTS". The price is asked on the Under outcome (13). The Unders have their own
  `--max` (300), so the Overs asked are the same as before. `requote` prices an Under leg again as the line's Under.
- `scan.py` (Novig): **one player's Under + Under is still refused.** Checked 12-7 on Novig's keyless quote: points +
  threes (three players), points + rebounds, rebounds + assists, points + assists all "400 Invalid parlay
  combination"; two players' points Unders priced (3.35x, 2.91x). So on Novig only teammates and passer + scorer get
  Unders (`two_sides`, `nba_mate_candidates(..., unders)`, `nba_feed_candidates(..., unders)`), on the builds scan.
- `--no-unders` on each script leaves the NBA Unders out too.

**Checked:** `python3 scripts/nba_unders_check.py` (new: each book's builder on made-up rows, ProphetX's Under outcome
in the body sent; ALL PASS); `nba_builds.py --check` (new Under rules; PASS); `nba_feed_check.py`,
`kalshi_shard_check.py`, `leg_fair_check.py`, `nfl_versus_check.py`, `kalshi_group_check.js`, `leg_fair_check.js`,
`kalshi_group_e2e.js`, `leg_fair_e2e.js` (all pass); `py_compile`. A dry Kalshi `nbaall` pass on tonight's real
markets (no key): 363 of its 1,000 slips Under + Under (e.g. White under 4 rebounds · under 6 assists, legs 0.49 /
0.68, fair +182). A dry Polymarket pass: no new Unders (its 15 "under" rows are the best-player + line slips it had).
**Not checked:** a real Kalshi or ProphetX price on an NBA Under + Under (no key here): whether Kalshi's makers quote
No + No player combos for NBA as they do for NFL, and whether ProphetX takes the Under outcome on its player lines. A
Novig builds pass with the teammate Unders (only quotes were tried by hand). How many more combos a Kalshi week uses:
the Unders share each pass's 1,000 new.
## 2026-12-07 session (Compare: the NFL builds of 12-7 on the combined tab)

(Max, 12-7: "Yes. Push to combined tab too".) Compare's NFL already reads every board the new slips are on:
`NV_BEST.nfl` takes Novig's `nfl` (its stacks, now with a QB's passing TDs with the other QB's attempts), and
`kalshinflall` / `kalshipolynflall` (each group's `nfl` and `nflq1` boards) and `pxnfl`. The same slip on two books
is one line: the QB-vs-QB slip by Novig's leg ids (the Kalshi, Polymarket and ProphetX legs carry them as `nv` where
Novig lists the same line), and a 1Q / 1H slip by its `q:` signature (`nvSigs`). No code change was needed. New
`scripts/nfl_compare_e2e.js` holds it: a real `server.js` with the boards saved as a pass leaves them.
Not joined: a leg whose line differs between books (Kalshi's Darnold 31+ attempts against Novig's 30+ main line) is
another bet, and stays its own line.

Checked: `node scripts/nfl_compare_e2e.js` (the QB-vs-QB slip one line with Novig's and Kalshi's prices; SEA 1Q + first
TD one line with Kalshi's and Polymarket's; a 2Q + 1H slip its own line, Polymarket alone; ALL NFL COMPARE CHECKS PASS).
Not checked: on Railway with real passes.

## 2026-12-07 session (NFL: a QB's passing TDs with the other team's QB's attempts)

(Max, 12-7, with a DraftKings slip of Dak 38+ attempts, SEA 1Q Over 6.5 and Darnold Over 1.5 passing TDs: "lets add
bets like this", then "no, i just meant this type of build. qb TDs vs other team pass tempts", "i dont care about
DK".) When one QB throws touchdowns, the other team is behind and throws more. No board paired the two QBs.
- `scripts/nfl_stack_correlations.py`: new `VERSUS`, a `starters` helper (the team's most attempts, at least
  `QB_MIN_ATT`) and a `versus` table in `public/data/nfl_stack_correlations.json`. Each QB-season's games are fitted
  against whoever started for the other side, with the same `buckets` fit as the stacks (`groups_of` rows now carry
  their game key). 2+ passing TDs with the other QB's attempts r +0.164 (se 0.030, 4,348 games); 3+ +0.154; his
  passing yards with the other QB's attempts -0.026, so that pair is not asked. The data file was rewritten whole
  by the script, as the daily job does, so it also takes this week's games (5,126 -> 5,150 team-games). Every r in
  it moved a little.
- `scan.py`: `STACK_VERSUS`, `VERSUS_MIN_R` (0.15, under the boards' floor, like the interceptions) and `versus_r`.
  `nflx_candidates` (the Novig NFL stacks) asks each starter's passing TDs with the other starter's attempts, Over +
  Over and Under + Under.
- `scan_kalshi.nfl_candidates`: the same as Yes + Yes and No + No, for Kalshi's NFL board and, through it,
  Polymarket's and ProphetX's. `nfl_order` reads a row's `order_r`; these carry 0.5, so a capped Sunday pass reaches
  them instead of leaving them last at r 0.16.
- Grading: the other QB's leg names him ("Prescott 37+ pass attempts"), and `boxScores.js` already reads a leg
  by the last name in its text, in the row's game (`box_stack_check.js` passes).
- Dry runs on 12-7 (no Bet, no quote): Kalshi's NFL board has "Darnold 2+ passing TDs · Prescott 37+ pass attempts"
  (fair +192, legs 0.65 / 0.49), the reverse, and both Under + Unders. Novig's stack builder makes the same four,
  "Darnold 2+ PASS TD · Prescott 37+ PASS ATT" joint 0.343.
- The DraftKings slip itself, priced by hand: Dak 38+ attempts 43.6% (Novig), Darnold 2+ passing TDs 64.9% (Novig),
  SEA 7+ first-quarter points about 50% (nflverse: no book lists it); r 0.30, 0.18, 0.17; joint 19.1% (+425), EV -4%
  at the boosted +403. Not built: DraftKings has no NFL client here, and Max doesn't want one.

Checked: new `python3 scripts/nfl_versus_check.py` (the data's r, the four slips, the other team's starter only, no
yards pair, --no-unders, the order; ALL NFL VERSUS CHECKS PASS). Also `nfl_q1_check.py`, `kalshi_group_check.js`,
`kalshi_shard_check.py`, `poly_adopt_e2e.js`, `poly_week_check.py`, `scan_hold_check.py`, `books_busy_check.py`,
`leg_fair_check.js`, `leg_fair_check.py`, `box_stack_check.js` and `py_compile`.
Not checked: a quote on any book for these slips (no keys here), whether makers price the two QBs' correlation, and
a whole Novig pass (its scan asks Novig for quotes; only `nflx_candidates` was run).

## 2026-12-07 session (soccer Auto-scan: 48 hours ahead)

(Max, 12-7: "for soccer, turn on a 48 hour look ahead.")

- `server.js`: new `NV_CYCLE_AHEAD = { soccer: 48 h }`. `nvCycleEnd` returns `t + 48 h` for soccer, where `t` is now,
  or the soonest open match's start when that is later (a quiet midweek still gets its next 48 hours, never an
  empty pass). Soccer is out of `NV_CYCLE_THROUGH` (it ran to the end of Sunday from Thursday on, 11-19) and
  `NV_CYCLE_REACH_DAYS`. Only Novig's soccer board in Auto-scan changes; Fetch still prices every open match, and
  the NFL, NBA, CBB, NHL and CFB windows are as they were.
- `public/nba_scan.html`, `public/scanner.html`: the Auto-scan text says soccer takes the next 48 hours. The
  "Last pass" line shows the day and time the pass ran up to when that is not a midnight (a soccer pass), else the
  day as before.

**Checked:** `node --check server.js`; `nvCycleEnd` pulled out of `server.js` and run on 12-7 15:00 UTC: soccer ends
12-9 15:00 UTC, soccer with its soonest match four days off ends 48 h after that, NFL and NBA end at tonight's
Eastern midnight as before.
**Not checked:** a live Auto-scan pass against Novig, and the page's "Last pass" line in a browser.

## 2026-12-07 session (NFL 1Q / 1H: every quarter, the second half and a team's lines, on Polymarket)

(Max, 12-7, with Polymarket's NFL page: "here are all the props on poly"; he picked "2H + 2Q/3Q/4Q" and "Team props".
On pricing team touchdowns and yards off history where the book is empty: "No. Just don't do that marker".) The NFL
1Q / 1H board (`kalshinflq1`, `kalshipolynflq1`) now reads every quarter and half and a team's own game lines.
Kalshi's combos list none of the new markets (only KXNFL1Q, KXNFL1H, their spreads and totals, KXNFL1HTEAMTOTAL and
KXNFLFIRSTTDTEAM), so the new slips are Polymarket's. Polymarket marks every one of them `comboEnabled`.
- `scripts/nfl_q1_td_correlations.py`: rows gain each quarter's margin and total (`q2m`-`q4t`), the second half's
  (overtime in), the team's game points, touchdowns, field goals made and offensive yards (pass, run, kneel and spike
  plays, no two-point tries). `LEGS` covers every kind, and `PAIRS` is every pair: a team's two legs (not a period's
  winner with its own spread) and the totals with each other or with a team's line. That is 216 fits, cached per group
  (`_LEG_CACHE`, `_GROUPS`). 85 are at r 0.30 or more. The highest are team TDs + team points .941, then the 1Q
  pairs (.80), 2Q win + 1H win .794, 4Q total + 2H total .777, 2H win + 2H team points .731 and 4Q win + 2H win .730.
  Field goals pair with nothing at 0.30.
- `scan_kalshi.py`: `NFL_Q1_PERIODS`, and `NFL_Q1_THREE` / `NFL_Q1_COVER` / `NFL_Q1_TOTAL` for every period.
  `NFL_Q1_POINTS` holds a team's lines (h1tt, h2tt, tt, tds, oyds, fgs) and their text. `nflq1_candidates` now asks
  the data file's pairs at r `NFL_Q1_MIN_R` 0.30 up to `NFL_Q1_MAX_R` 0.90 (the fixed pair lists are gone). Two of a
  team's own lines are also asked Under + Under. A game keeps its `NFL_Q1_PER_GAME` (40) with the most lift
  (j × legs_x), so a pass of 400 reaches about ten games instead of three. `q1_again` sets `q1_all` and so finds a
  slip past that cap.
- `scan_polymarket.py`: `Q1_TYPES` adds the second-to-fourth quarter winner, spread and total, the second half's
  winner, spread, total and team total, and `football_team_points_full_game_total`, `football_team_total_touchdowns`,
  `football_team_total_offensive_yards`, `football_team_total_field_goals_made`. `poly_q1_rows` reads any team line
  as (team, line).
- No leg is priced off anything but the books. Today Polymarket's team-touchdown and offensive-yards books are a cent
  to 70-93 cents wide, so those legs are not asked until one is tight. The history-based price was written and then
  taken out at Max's word before it was committed.
- `server.js` comment and the board's footer and button text in `nba_scan.html`.
- Dry run on 12-7 (no Bet): Polymarket gave 275 slips across the week's games (legs: 459 on Polymarket's book alone,
  65 on both books, 26 on Kalshi's), including 2Q, 3Q, 4Q and 2H pairs and team points + 1H points. Kalshi still gave
  36 on DAL @ SEA.

Checked: `python3 scripts/nfl_q1_check.py` (new cases: the pairs asked and not, 2Q + 1H, team points Over + Over and
Under + Under, no Under with a winner, the cap of a game, a refresh past it, the twenty-five Polymarket types; ALL NFL Q1
CHECKS PASS). Also `kalshi_group_e2e.js`, `kalshi_group_check.js`, `kalshi_shard_check.py`, `poly_adopt_e2e.js`,
`fetch_pm_check.js`, `books_busy_check.py`, `scan_hold_check.py`, `poly_week_check.py`, `leg_fair_check.js`,
`leg_fair_e2e.js`, `leg_fair_check.py`, `py_compile`, and `node --check` on server.js and the scan page's script.
Not checked: a real Polymarket combo price on the new pairs (no key here) and whether its makers quote them, how
Polymarket settles a tied second half or a fourth quarter that goes to overtime (the fit takes the 4Q without
overtime), and how much of the week's 3,000 new combos the wider board uses.

## 2026-12-07 session (Discord slip: no wide-book note)

(Max, 12-7: "Remove \"a leg sits on a wide book, rough fair value\" from discord slip".) `novigAlerts.js`, the
message's `notes`: the line "A leg sits on a wide book: rough fair value." is gone. Nothing else changed: a rough row
is still alerted or not by `ALERT_ROUGH` as before, and the other notes (modelled fair value, game-time decision,
moved since sent) stay.
- Checked: `node scripts/novig_alerts_check.js`.
- Not checked: a real message in the Discord channel.

## 2026-12-07 session (NFL 1Q / 1H: quarters, halves and the team to score first)

(Max, 12-7, with screenshots of "SEA 1H o13.5 + SEA first TD" and "SEA 1H o13.5 + SEA 1H -3.5": "can we also model
things like this? i think poly has these too. novig does not", then "build these into the scanner", and with Kalshi's
combo page: "here are all the potential props. forget 1st TD (JSN for example)".) The NFL 1Q + first TD board
(`kalshinflq1`, `kalshipolynflq1`; the keys are kept) now prices every pairing of a game's quarter and half markets.
It is renamed "NFL 1Q / 1H". No player's first-touchdown market is asked.
- `scripts/nfl_q1_td_correlations.py`: new `LEGS` / `PAIRS` and a general `half_fit`. Each pair's r is fitted over
  every game since 2016 (nflverse, 2,953 games), grouped by the closing spread and total. A spread or points leg is
  cut at the line nearest even money in its group. The results go in `public/data/nfl_q1_td.json` under `pairs`.
  Same team: 1Q win + first TD .798, 1Q cover + first TD .799, 1H win + first TD .737, 1H cover + first TD .713,
  1H team Over + first TD .564, 1Q win + 1H win .653, 1Q win + 1H cover .626, 1Q win + 1H team Over .551,
  1Q cover + 1H win .644, 1Q cover + 1H cover .624, 1Q cover + 1H team Over .486, 1H win + 1H team Over .780,
  1H cover + 1H team Over .752. Totals: 1Q + 1H total .663, 1Q total + 1H team points .408, 1H team points + 1H
  total .658. Not asked: a winner with its own spread (.99, one bet) and a total with a winner or first TD (about 0).
- `scan_kalshi.py`: `NFL_Q1_SERIES` adds KXNFL1H, KXNFL1QSPREAD, KXNFL1HSPREAD, KXNFL1QTOTAL, KXNFL1HTOTAL and
  KXNFL1HTEAMTOTAL. The new `kalshi_q1_rows` keys rows by team (winner, first TD), by line (totals) or by (team, line)
  (spreads, team points). `q1_options` picks a spread or points leg at the one line nearest even money between 30%
  and 70%, with no whole numbers (they can push). A team getting points is a No on the other team's spread; an Under
  is a No on the Over. `nflq1_candidates` builds each team's pairs and the totals, Over + Over and Under + Under,
  with shape `nfl:<x>+<y>`. `q1_price` replaces `q1_leg`. `NFL_Q1_SHAPE` and `q1_again` handle refresh and Bet. The
  cap goes from 2 a game to 400 a board.
- `scan_polymarket.py`: `Q1_TYPES` holds the same eight kinds (football_team_first_quarter_winner,
  football_team_first_half_winner, football_game_first_touchdown, football_team_first_quarter_spread,
  football_team_first_half_spread, football_game_first_quarter_total, football_game_first_half_total,
  football_team_first_half_total). `poly_q1_rows` reads their books in parallel. `MAX["nflq1"]` is 400.
- `server.js`: the `q:` Compare signature now also carries each leg's kind, line and side, so a team's different
  slips don't merge. `NV_KLINE` names the new series, and `nvHistoryBoard` sends any combo made only of them to
  `kalshinflq1`.
- Pages: "1Q / 1H" in the NFL picker, plus the board's footer and button text (`nba_scan.html`), and the names in
  `boardnames.js`, `bet_review.html` and `open_bets.html`.
- Dry runs on 12-7 (no Bet): Kalshi `--league nflq1 --dry` gave 36 slips on DAL @ SEA, with 66 of 72 legs read off
  both books. Polymarket gave 178 slips across the week's games.

Checked: `python3 scripts/nfl_q1_check.py` (rewritten: every pair has an r, the screenshots' two builds, the line
nearest even, No legs and Unders, the pairs not asked, the two books averaged, refresh; ALL NFL Q1 CHECKS PASS).
These also pass: `kalshi_group_e2e.js`, `kalshi_group_check.js`, `kalshi_shard_check.py`, `poly_adopt_e2e.js`,
`fetch_pm_check.js`, `books_busy_check.py`, `scan_hold_check.py`, `poly_week_check.py`, `leg_fair_check.js`,
`leg_fair_e2e.js`, `leg_fair_check.py`, `paper_check.js`, `bet_books_e2e.js`, both `line_key_check`s,
`py_compile`, and `node --check` on server.js and the scan page's script. `bet_refused_check.js` times out on about
one run in three or four, with or without this change (a page wait); it passed when run again.
Not checked: a real combo price asked of Kalshi or Polymarket for the new pairs (no key here), whether their makers
quote them, a whole Auto-scan pass on the server, and how many of Polymarket's weekly combos the 400 a pass will use.

## 2026-12-07 session (NFL: QB interceptions on every board)

(Max, 12-7: "havent seen any QB interceptions as well", then "you mean all 4 books? lets build some builds w/ those.")
No board read a QB's interceptions. All four books list them today: Novig `INTERCEPTIONS_THROWN`, Kalshi
`KXNFLPASSINT`, Polymarket `football_player_interceptions_thrown`, ProphetX `player_interceptions_thrown`
("… Interceptions Thrown").
- The r's. `scripts/nfl_fetch_correlations.py`: four more QB pairs (`QB_PAIRS`: `att_int`, `cmp_int`, `pyds_int`,
  `ptd_int`), from the interceptions the ESPN game logs already gave it. Shrunk, over 62 QBs: attempts + INT +0.25
  (0.22 to 0.27), completions + INT +0.12, passing yards + INT 0.00, passing TDs + INT -0.19.
  `scripts/nfl_stack_correlations.py`: interceptions at 1+ against the game lines (`GAME`, `COLS`, `FIXED`), from
  nflverse's `passing_interceptions`. 1+ INT goes with the other team: covering -0.37 (-0.44 as an underdog), winning
  -0.40, his team total -0.29, the first half's spread and leader about -0.31; the total about 0. Nothing else in
  that file moved by more than 0.02 (two WR receiving-yards rows, from this week's games).
- `scan.py`: `int` in `NFL_STATS`, `LABEL` ("INT"), `NFL_PAIRS` (attempts, completions and passing TDs with INT). A
  pair with a negative r (passing TDs + INT) is now asked one Over and the other Under, both ways, at |r|
  (`nfl_candidates`), and only with Unders on. "U0.5 INT" is a real leg, so it is not dropped as U0.5 receptions is.
- `scan_kalshi.py` (and through it Polymarket and ProphetX): `KXNFLPASSINT` in `NFL_SERIES`, "interceptions" in the
  leg words, the same Over + Under for a negative pair in `nfl_candidates`. An interception pair is asked at |r| 0.15
  (`INT_MIN_R`, the Novig board's floor), not these boards' 0.25, which would have left only some QBs' attempts + INT.
- `novig.py` `NFL_TYPES`, `scan_polymarket.py` `NFL_TYPES` and leg words, `scan_prophetx.py` `NFL_SUB`,
  `scan_books.py` leg words. The Kalshi and Polymarket live feeds read these same maps.
- The game-lines boards (Novig's lines, `nflline`) and the three-leg boards need no code: they take every stat with
  a row in the data, so they ask 1+ INT with the other team covering or winning, and no INT with his own team, once
  the data has the rows. The three-leg boards keep to positive r's (attempts + INT with a line).
- Pages: "INT" in `public/nba_scan.html` (stat labels, Kalshi series), `server.js` `NV_KSTAT`, `public/synth.html`,
  `public/utils/legtext.js` ("interceptions" reads "INT", ordered after PASS TD), `legFair.js` `STATS`.
- The data files are not committed by hand: the daily job (`refresh-data.yml`) writes them, at 11:00 UTC or when
  run by hand from GitHub's Actions tab. Until it runs, no board asks an INT slip: the r's are not in the data yet.

**Checked:**
- Both correlation scripts run in full to the scratchpad, numbers above.
- Today's DAL @ SEA built off the live books (no quotes asked, the new data): the Novig board makes 10 INT slips
  (Dak 37+ attempts + 1+ INT r 0.27; Darnold under 2 passing TDs + 1+ INT r 0.18; and their Unders), the Kalshi board
  the same 10.
- `python -m py_compile` on every script; `python3 scripts/nfl_q1_check.py`, `node scripts/leg_fair_check.js`,
  `node scripts/leg_fair_e2e.js`, `python3 scripts/leg_fair_check.py`, `node scripts/kalshi_group_check.js`,
  `node scripts/kalshi_group_e2e.js`, `python3 scripts/kalshi_shard_check.py`, `node scripts/synth_check.js`,
  `python3 scripts/poly_week_check.py`, `python3 scripts/leg_refresh_check.py`, `node scripts/leg_refresh_e2e.js`,
  `python3 scripts/poly_live_check.py`, `python3 scripts/kalshi_live_check.py`, `node scripts/poly_adopt_e2e.js`,
  `node scripts/bet_refused_check.js`: all PASS (`bet_refused_check` failed once straight after `npm ci` and passed
  twice after, as on the unchanged code).

**Not checked:** a quote on any book for an INT slip (no keys here): whether Kalshi, Polymarket and ProphetX will
make these combos, and at what price. Polymarket and ProphetX were built only through the Kalshi code they share.
The lines boards' INT slips were not built here (they need the data file on the server).

## 2026-12-07 session (NFL 1Q + first TD: both books' fair values combined)

(Max, 12-7: "can you use the FV of the 2 books combined at least?") Each leg of the NFL 1Q + first TD board was the
tighter of Kalshi's and Polymarket's devigged books, averaged only when their widths were within a cent.
- `scan_kalshi.q1_leg`: the two books' worst-case devigs are now averaged whenever both are inside `--kalshi-spread`
  (5 cents), whatever their widths. Where only one book is tight, that book alone is used.
- Refresh (↻) and Bet read both books again (new `scan_kalshi.q1_again`, from `reprice` on Kalshi and
  `scan_polymarket.reprice` on Polymarket). Until now they used the game-line path, which reads only the book being
  bet. The joint is rebuilt at the row's own r. A row whose leg is no longer listed, or is not tight on either book,
  is refused.
- `nflq1_candidates` takes the two books' readers and names (`rows`, `other_rows`, `books`) so Polymarket's refresh
  can call it before its scan's swaps are made. The board's footer text says so.

**Checked:**
- `python3 scripts/nfl_q1_check.py` (ALL NFL Q1 CHECKS PASS) with new cases:
  - books 1c and 4c wide are averaged;
  - a refresh reads both books and raises the joint with the leg;
  - a leg gone from the book is refused.
- Live, no key: the scans on both books and a refresh of a row on each. SEA 1Q 0.477 and first TD 0.595, both off
  both books, +136. DAL's first TD is Kalshi's alone right now: Polymarket's book is wider than 5 cents.
- `node scripts/kalshi_group_e2e.js`, `node scripts/poly_adopt_e2e.js`, `node scripts/leg_fair_e2e.js`.

**Not checked:** a real Bet press (no key here).

## 2026-12-07 session (NFL: first quarter + first touchdown on Kalshi and Polymarket)

(Max, 12-7, a Polymarket screenshot of DAL @ SEA, 1st Quarter Winner and First Team to Score a TD: "can you model this
build", then a $10 combo paying $29.37, then "can you add this build to scans? i know poly and kalshi both have this
market for 1st quarater and 1st TD", "add to app. first find the correlation from historic NFL data".)

**The correlation, from nflverse.** New `scripts/nfl_q1_td_correlations.py` reads every play since 2016
(`pbp/play_by_play_{season}.csv.gz`, 2,953 games through this week) and the closing lines (`schedules/games.csv`). Two
rows a game, one a team: did it win the first quarter (a tie loses), and did it score the game's first touchdown (a
defensive or return touchdown is its team's, as both books settle it). r is the Gaussian-copula r that reproduces how
often both hit, fitted within 3-point bands of the team's closing spread, so a favourite doing both more often is not
counted as correlation. **r = +0.797** (bootstrap se 0.014). It barely moves: spread bands 0.73 to 0.85, totals under 41
0.79 / 41-44.5 0.80 / 45-48.5 0.78 / 49+ 0.84, 2016-20 0.81 / 2021+ 0.78. A team that scores first wins the quarter
58-77% of the time against 23-59% for all teams. Also written: winning the quarter with the *other* team scoring first,
-0.795; a tied quarter with the first TD, -0.01. The first quarter is tied in 21.3% of games, and 0.6% have no touchdown.
Output: `public/data/nfl_q1_td.json` (written by the script here, not by hand; not on the daily job, since the number
moves little in a season: run it again by hand). Stdlib only, as the other nflverse scripts.

For tonight's game (SEA 1Q 47.7%, SEA first TD 60.3%, devigged off the screenshot), the r gives 42.6% (+135). That
compares with 41.5% from a scoring simulation done by hand earlier and 28.8% if the two were unrelated. At 2.937x that is +25%.

**New board on each book: NFL 1Q + first TD**, in the NFL tab's group, so it is priced on Fetch and in Auto-scan with
the tab's other boards:
- Kalshi: `scan_kalshi.py --league nflq1` (`nflq1_candidates`), the `kalshinflq1` board, in `GROUPS["nflall"]`.
  Markets: `KXNFL1Q` (each team and TIE) and `KXNFLFIRSTTDTEAM` (each team and NONE), read by `kalshi_q1_rows`. Both
  series are in the two combo collections `ask` uses (`KXMVECROSSCATEGORY-R`, `KXMVESPORTSMULTIGAMEEXTENDED-R`;
  checked against Kalshi's collection listing).
- Polymarket: `scan_polymarket.py --league nflq1`, the `kalshipolynflq1` board, in its `GROUPS["nflall"]`
  (`MAX["nflq1"]` 0: every slip; it is two a game). Markets: `football_team_first_quarter_winner` and
  `football_game_first_touchdown` (`poly_q1_rows`; the draw and "neither team" markets name no team). Both are
  combo-enabled.
- Slips: on each game, each team winning the first quarter with the same team scoring first. That is two a game. No other
  pairing was added: the other team scoring first is the same r turned round and almost never pays.
- Each leg's fair value is the exchanges' own (`q1_leg`): no sharp book posts either market two-way. Each book's Yes
  against its No, devigged worst case, where the book is inside `--kalshi-spread`; the tighter of Kalshi's and
  Polymarket's, or their average when they are within a cent (`nfl_games`' rule for a game line). The other book is
  read for this (`nfl_q1_other`, public); without it a leg is this book's alone. The joint is `sgp.joint(r, …)`.
- Rows: player "SEA vs DAL", label "SEA wins 1Q · SEA scores first TD", `kind` "game", `shape` "q1ftd". The same slip
  on both books is one line on Compare (`nvSigs`: a new `q:` signature, the team, the game and its day). Refresh (↻)
  and Bet read each leg off the book again through the existing game-line paths (`reprice` → `line_books` on Kalshi;
  `reprice_nfl` on Polymarket) and rebuild the joint at the slip's r.
- `server.js`: `NV_KGROUPS`, `NV_PY_LEAGUE`, `NV_OWN_SCRIPT`, `NV_LEAGUES`, `NV_ALL_BOARDS`. Kalshi's settled history
  files a combo of only these two series under the new board (`NV_KLINE`, `nvHistoryBoard`).
- Pages: the NFL tab's picker gets "1Q + first TD" (`KGROUPS`, now four boards), the board's footer text, and the names
  ("Kalshi NFL 1Q + first TD", "Polymarket NFL 1Q + first TD") in `boardnames.js`, `bet_review.html`, `open_bets.html`.
- The paper account passes these slips (`box.gradable` has no first-quarter or first-touchdown leg: "ungradable").

**Checked:**
- `scripts/nfl_q1_td_correlations.py` against nflverse. The same r came out of a separate pandas run.
- Dry runs against the live books, 12-7 evening. Kalshi `--league nflq1 --dry` and Polymarket's built DAL @ SEA's two
  slips (the only game listed with both markets now): SEA 1Q 0.48 and SEA first TD 0.60, both read off both books,
  fair +136. DAL's, 0.30 / 0.39, +307.
- A refresh of a dry-run row on each book (`reprice`), public reads, no key.
- New `python3 scripts/nfl_q1_check.py` (ALL NFL Q1 CHECKS PASS).
- `node scripts/kalshi_group_e2e.js`, `node scripts/kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py`,
  `node scripts/poly_adopt_e2e.js`, `node scripts/fetch_pm_check.js`, `python3 scripts/books_busy_check.py`,
  `python3 scripts/scan_hold_check.py`, `python3 scripts/poly_week_check.py`, `node scripts/bet_refused_check.js` (it
  failed once and passed when run again), `node scripts/leg_fair_check.js`, `node scripts/leg_fair_e2e.js`,
  `python3 scripts/leg_fair_check.py`, `node scripts/paper_check.js`, `node scripts/bet_books_e2e.js`: all PASS.
  The page's scripts parse (`node --check`), and `py_compile` passes on every script.

**Not checked:**
- No price was asked on either book: there is no Kalshi or Polymarket key here. Unverified until the first real pass:
  whether makers quote these combos, and whether Kalshi's collection makes them. Its listing names both series, but no
  combo was made.
- The page in a browser.
- A whole `--league nflall` pass with the new board in it.
- Whether a defensive touchdown settles as its team's first touchdown on both books is read off the markets' wording,
  not their rules pages.

## 2026-12-07 session (paper account: NHL and college football back on)

(Max, 12-7: "'the paper account no longer takes NHL or college football slips' why not? that seems important....")
The hour-old rule that passed NHL and college football slips is undone: `paperTrade.js` `RULES.offSports` is `[]`.
The numbers behind it were thin (NHL's +EV slips: 4 won of 9.2 on paper, 10 of 18.1 on Novig, but 7 of 7.2 on Kalshi;
slips on one game move together, so that is weaker than its two standard deviations), and college football's results
are still partly the grader's. A paper account costs nothing, and its point is to measure every sport. The rule's
switch stays, empty, with its reason on the page ("a sport not taken") for an older decision's count. The box-score
fix and the regrading in the entry below are unchanged.
- `scripts/paper_check.js`: NHL and NFL slips taken; a sport put in `offSports` is passed.

**Checked**: `node scripts/paper_check.js` (ALL PAPER CHECKS PASS), `node scripts/box_stack_check.js`.
**Not checked**: a live pass.

## 2026-12-07 session (NHL line cards on the Novig, Kalshi and ProphetX tabs)

(Max, 12-7, the Novig tab with "Timo Meier + Connor Brown" and "Connor Brown + Timo Meier" as two cards, each with
its own QK: "Make NHL lines everywhere", then "Line cards on every tab".)

Compare has grouped NHL slips by line since 12-5. The book tabs drew one card a pair, each held to its own QK, so the
same line could take two or three full QKs. Now they group as Compare does.

- `public/nba_scan.html`, the NHL tabs only (`NHLTAB`: `nhl`, `kalshinhl`, `pxnhl`): `cardOf` keys a teammates slip
  with a line read tonight (`nhl_line`) by its line (`lineKeyOf`, "L|NJ F1"). `setLineCards` (in `render`) gives each
  line card its names (the whole line, `nhl_line_names`, a skater with a slip in the slip's spelling), its max
  (`LINE_CAP` 1.25x the largest QK, its QK for one pair) and what is in on it (`lineOnNames`: Kalshi and Polymarket
  positions, this device's notes and the tracker's bets naming any two of its skaters).
- `ncard` (Novig, ProphetX) and `kcard` (Kalshi): a line card is headed by the line ("Jesper Bratt · Timo Meier ·
  Connor Brown", "NJ · F1 line") with Compare's money line ("$120 in of line max $188 · $68 to go"). Each slip's
  room is the smaller of its own and the line's: `kbetStake` (the Kalshi Bet button and box) and the Novig and
  ProphetX size column. `cardMaxed` (Hide maxed) reads the line.
- A pair with no line read (the lines not read, a forward with a defenceman) keeps its own card and QK, as before.
  NBA, NFL and the other tabs are unchanged; so is the All tab.
- `scripts/tab_line_cards_check.js`, new: the page in Chromium off stand-in boards and positions. Novig: the NJ pair
  both ways on one card with the whole line and a $188 max, TB's pair with no line on its own card. Kalshi: $120 on
  Bratt + Meier (no slip of theirs) counted on the line and both NJ Bet buttons held to the $68 left; the line full,
  $0 offered; TB's slip at its own QK. ProphetX: one pair alone, a line card at its QK. NBA: no line cards.

**Checked:** `node scripts/tab_line_cards_check.js` (ALL TAB LINE CARD CHECKS PASS), `kalshi_group_e2e`, `kalshi_group_check`,
`bet_refused_check`, `fetch_pm_check`, `poly_adopt_e2e`, `leg_fair_e2e`, `compare_line_cap_check`, `kalshi_wife_check`,
`nba_null_ev_sort_check` (PASS). **Not checked:** the tabs on a phone with live boards; a Novig "I bet" note on a line
card (it counts by the bet's player names, as on Compare, not run here).
## 2026-12-07 session (paper account: NHL and college football off; the box scores read a stack's QB)

(Max, 12-7: "Review paper trading and rewrite whatever rules you want".) Read off the database (`/api/paper/history`,
`/api/slips/history?days=14`) with the read key.

**The paper account so far**: 282 settled, -$1,773 against +$2,088 expected, 68 won where 77.4 were expected. NBA
+$1,324 (47 won, 41.9 expected), NFL -$2,302 (17, 25.9), NHL -$720 (4, 9.2). The price CLV is +8.5% and our fair value
moves under 1.2% by the start, as this morning's review found.

**A grading fault, found on the way.** `boxScores.js` `got()` read a QB stack's QB leg ("Rattler 22+ completions", on
the receiver's row, no `who`) off the receiver, found nothing, and so a stack could only lose or come back void (a push
in the scans' history), never win. A "1H PFW -6.5" leg filed as a spread was read as the full game's and not found.
In the scans' history 988 NFL stacks, 263 three-leg stacks and 422 college halves sat as pushes; graded again here with
the fix, 1,154 of 2,108 pushes are wins and 309 losses. The stacks had read as winning 5 of 939; they win at 0.96 of
the model (1.9 for those the boards called +5% or better).
- `boxScores.js`: `other()` finds a leg's player by the last name its text starts with, in the row's player's own
  game, where he has a number for the stat. A leg whose text starts "1H " is the first half, and `legTeam` reads the
  team past it.
- `paperTrade.js`: once (`S.regradedStacks`), the tickets voided "a push, or a leg not found" are graded again. On the
  live tickets that is 6: 2 won, 4 lost, about -$270. The paper loss is not the grader's.
- `scanDb.js` `reopenPushes()`: the slips put down as a push before 12-8 00:00 UTC, in the last 10 days, are graded
  again. Run once by `server.js` before the first `nvDbGrade` after a boot; one graded after the cutoff is left alone.

**What the corrected history says.** Every slip settled in 14 days (38,836): NBA wins 1.04 times the model's chance,
NFL 1.01, college basketball 1.01, NHL 0.95, college football 0.47. Only the slips the boards called +5% or better at
their last reading: NBA 1.02-1.16 by book, NFL 0.97-1.29, NHL 0.55 on Novig (10 won, 18.1 expected) and 0.97 on Kalshi
(7, 7.2). No winner's curse on NBA or NFL. NFL's paper loss is the one Sunday the game and slate limits (this morning)
are for.

**The rule.** `RULES.offSports` `['nhl', 'cfb']`: those slips are passed (`sport`, "a sport the account does not take").
NHL: its +EV slips have won about 60% of the model's chance on two sources (the paper account's 4 of 9.2, Novig's 10 of
18.1). College football: half the model's chance, and most of its paper tickets were void. Back on once their numbers
hold. Every board, the alerts and Auto-scan are unchanged: this is the paper account only. Every other rule is as
this morning left it. Looked at and left alone: the edge floor and the 35% cap (no bucket by edge or by payout is off
by more than chance), how early a slip is taken (CLV says early is right), the cross-book game key (every ticket so far
has a game name, so the book's own event id was never the key).
- `public/paper.html`: the rules' text, and "a sport not taken" in the passes' reasons.
- `scripts/box_stack_check.js` (new): a QB stack Over won and an Under lost off the QB's own line, a one-player slip
  as before, a "1H" spread read off the first half. ESPN is a stand-in.
- `scripts/paper_check.js`: NHL and college football passed, NFL taken; a file from before the stack fix opens its
  "leg not found" tickets once.

**Checked**: `node scripts/box_stack_check.js`; `node scripts/paper_check.js`, and with `PAPER_PG` against a local
Postgres 16 (ALL PAPER CHECKS PASS); `scanDb.reopenPushes()` against the same Postgres (an old push reopened, a new one,
a loss and one 20 days old left, a second run reopens nothing); `node scripts/bet_books_e2e.js`,
`node scripts/kalshi_group_e2e.js`, `node scripts/leg_fair_e2e.js`; `py_compile`. The fixed grader run against ESPN on
every settled paper ticket (the 6 above change, no other) and on the scans' 2,108 pushes and 2,442 losses with a leg
unread (no loss changes). **Not checked**: the reopen on the real database (it runs 90 s after the deploy; the log
says how many); college football's own grading, which still leaves many slips with no result.

## 2026-12-07 session (Compare: an NHL line's card names the whole line)

(Max, 12-7, Compare's NYR F2 card headed "J.T. Miller · Tye Kartye": "I want to list the whole line. All 3 players. So
I don't overbet on one line", "Like group by all 3 lines.")

- `nhl_tonight.py` `line_names(team, a, b)`, new: everyone on the line or unit a and b share tonight, in Daily
  Faceoff's order. Live, 12-7: NYR F2 Kartye, Miller, Lafrenière; COL PP1 Landeskog, Kadri, Necas, Roy, Makar. [] when
  `line_of` is None.
- `scan.py` `nhl_mate_candidates` (Novig) and `scan_kalshi.py` `nhl_candidates` (Kalshi and ProphetX) put it on each
  NHL teammates slip as `nhl_line_names`.
- `public/best.html` `setLines`: a line card is headed by the whole line ("Tye Kartye · J.T. Miller · Alexis
  Lafrenière"), a skater with a slip in the slip's spelling. The line's "in" counts a bet on any two of them, so a bet
  on Lafrenière + Miller, with no slip of theirs on the board, now counts against F2's max. The max is unchanged (1.25x
  the largest QK, or the QK for one pair). Slips from before this change (no names) head the card with the skaters
  with slips, as before.
- Checks: `compare_line_cap_check.js` (CAR F1 headed Jarvis · Stankoven · Hall, a $90 bet on Jarvis + Hall counted on
  it and not on TB F1, a line without names as before), `nhl_tonight_check.py` (`line_names` on the stand-in page).

**Checked:** `node scripts/compare_line_cap_check.js` (ALL COMPARE LINE CAP CHECKS PASS), `python3 scripts/nhl_tonight_check.py`
(PASS), `kalshi_group_e2e`, `kalshi_group_check`, `leg_fair_e2e`, `kalshi_shard_check.py` (PASS), `py_compile` of every
script; `line_names` live against Daily Faceoff for NYR and COL. **Not checked:** a whole live NHL pass with the new
field, and Compare on a phone. The boards carry the names from their next NHL pass.

## 2026-12-07 session (Compare: a pair alone on its NHL line shows the line)

(Max, 12-7, Compare's NHL view: Kent Johnson + Matthew Knies, a Kalshi slip noted "F1, PP1 tonight", had no line under
its name while Fantilli + Nichushkin read "F2 line": "Kalshi isn't showing lines. Can we fix so all books group the same
way")

Kalshi's slips did carry their line (`scan_kalshi.nhl_candidates` sets `nhl_line`, as `scan.nhl_mate_candidates` does
on Novig). Compare dropped it: `setLines` made a line card only for two or more cards on one line, and Johnson + Knies
was the only CBJ F1 card. The Novig cards that showed a line were two cards (the pair both ways).

- `public/best.html` `setLines`: a card alone on its line tonight is a line card too: headed by its skaters
  ("Kent Johnson · Matthew Knies"), "CBJ · F1 line" under them, the line's header. Alone, its line max is its own QK
  (not 1.25x), so nothing about its stake changes. A lone card with no line read stays a plain pair card. The cap's
  title says "1 pair on CBJ F1 tonight: capped at its QK." for one pair.
- `scripts/compare_line_cap_check.js`: Hall + Stankoven (alone on CAR F1) and Point + Carlson (alone on TB PP1) are now
  line cards at their QK, with the line under the names and a one-pair title; the rest as before.
- Also in this session, no code changed: an out-of-sample test of the NHL teammate r's (rebuilt from games before 11-1
  and before 11-15, graded on the games after). How often both legs hit over "unrelated" came out where the model said
  in every band of r and of ice time together (goal + assist at r 0.40+: 1.48 real, 1.52 model; same line and PP1,
  about 1.44-1.53 against 1.44-1.52). Top line against second line: no edge either way the model misses.

**Checked:** `node scripts/compare_line_cap_check.js` (ALL COMPARE LINE CAP CHECKS PASS), `node scripts/kalshi_group_e2e.js`,
`node scripts/kalshi_group_check.js` (PASS). **Not checked:** Compare on a phone with the live boards.

## 2026-12-07 session (NFL board failed; NHL on the Novig tab)

**NFL failed** (Max, 12-7: a screenshot of the Novig All tab, "NFL failed"). The change below (a back's carries off
his rushing-yards line) broke every NFL pass. `scan.py ypc` read `games` as a count of games; on a season it is,
but on the player himself it is his list of games (the count is `n_games`), so `list >= 3` raised a TypeError at
the first back with a yards line and no attempts book. `ypc` now reads `n_games` first, and a list's length. The
Kalshi and ProphetX NFL boards call the same code (`scan_kalshi.py`) and would have failed the same way.

**NHL on the Novig tab** (Max, 12-7: "Add nhl to the Novig tab"). `public/nba_scan.html`: the NHL button is shown
(hidden since 11-13), and a page last left on it opens there again. Its pass has had the NHL Lines slips since
12-7, so NHL Lines stays hidden. `server.js NV_ALL_BOARDS`: the All tab gathers the NHL board too, and Fetch on
All prices it. Auto-scan already ran it.

**Checked:** `scan.py --league nfl --json --max 5` against the live Novig book: it failed with the TypeError before
the fix and finishes after it. `scan_kalshi.py --league nfl --dry` finishes. `ypc` on the real
`nfl_correlations.json` backs (this season's and the data's). A Playwright look at the Novig page on a local
server: the tabs read All, NBA, NFL, NHL, Soccer, CFB, CBB, NHL opens, and `/api/nba/novig-scan?league=all` lists
the NHL board. `kalshi_group_e2e`, `kalshi_group_check`, `leg_fair_e2e`, `bet_books_e2e`,
`novig_live_server_check`, `novig_alerts_check`: all pass; `py_compile` of the skill's scripts.
**Not checked:** a whole live NFL pass on the server, and NHL rows on the All tab with real prices (no NHL pass
was run here).

## 2026-12-07 session (NFL: a back's r goes by today's attempts or yards line)

(Max, 12-7, on Emanuel Wilson 1+ TD · SEA team total Over 29.5, fair +532 at r 0.43 on the Novig board: "Can you
check this FV", "He's a back up RB", then "Can't you use his FV of his attempts this game".)

The r for a back's TD, rushing yards or carries with a game line or his QB is read by his carries a game
(`role_r`'s buckets: 8-13 and 13+). That number was this season's mean. Wilson's is 13.9 (21, 20, 24 carries in
weeks 2-7), so he got the lead back's 0.43, but his last game in the data (11-3) had 0 carries and he is the
backup now. Re-pricing by hand: at r 0.30-0.35 the fair is +571 to +599, and Novig's +587 is -2% to +2%, not +8.7%.

- **Now** (`scan.carries_today`, `scan.with_carries`): where Novig has a tight book (8c or less) on his rushing
  attempts, the carries he gets in this game are read off it: the 50% point between the two lines either side of
  it, or with one line, the line moved by a normal (sd 1.5 + 0.3 x the line). That number (`car_game`) is used in
  place of the season's carries a game by `vol()` in `scan.nfl_slate` (Novig NFL and NFL Lines boards, the 3-leg
  ones) and `scan_kalshi.nfl_vol` / `nfl_legs` (Kalshi, and the Polymarket and ProphetX NFL boards, which run the
  same builders). With no attempts book, nothing changes. Targets are untouched (no targets market).
- **With no attempts book, his rushing yards** (Max, 12-7: "What about his yards instead of attempts? You can
  easily see he's backup by his yard line this week"; `scan.ladder_median`, `scan.ypc`): the 50% point of his
  rushing-yards ladder (sd 5 + 0.5 x the line with one line) over his yards a carry (this season's with 3+ games and
  3+ carries a game, else the data's seasons, else 4.3; held to 3 to 6). Attempts first, as they are carries
  outright. `car_from` on the player says which was used. Wilson (3.63 a carry this season): 24.5 yards is 6.8
  carries, no r; 54.5 is 15.0, r 0.445. A receiver with a yards line gets carries off it too (his own ypc, else the
  league's), used only by `rush_share`.
- A back whose line says under 8 carries has no row in the table (none was fitted below 8), so his slips by carries
  are not built, as for any back under 8 carries a game before. Wilson at a 6.5 attempts line: no slip.
- **Checked**: Wilson off the data, no ladder: 13.9 carries, r 0.429 (the board's 0.43). Stand-in ladders: 5.5 at
  55% / 7.5 at 38% gives 6.1 carries, no r; 9.5 at 50%, 0.382; 11.5 at 62%, 13.0 and 0.417; 14.5 / 16.5, 15.2 and
  0.446. `py_compile` on every script; `python3 scripts/leg_fair_check.py`, `python3 scripts/kalshi_shard_check.py`,
  `node scripts/kalshi_group_check.js`, `node scripts/leg_fair_check.js`: PASS.
- **Not checked**: Novig's live NFL attempts and yards ladders (no network here): whether Wilson has one tonight, and how many
  slips on a slate move. The sd's for one line are guesses, not fitted; yards over yards a carry assumes his usual efficiency. An attempts line is a median and the table's
  buckets are season means; for a back that is close but not the same.

## 2026-12-07 session (NHL game lines: correlations, and on the Novig, Kalshi and ProphetX NHL boards)

(Max, 12-7: "I didn't see any non nhl player plays. We added those, correct?", "Like ml and over", then "Make
correlations and let's add to scans with players. 1P, etc." and "See what combos you can make on novig and Kalshi".)

No: NHL game lines had never been scanned. The NHL Lines board (a skater's points with a line) is hidden and Fetch
only, and 11-16 tested team-only slips once and stopped.

**What each book takes (12-7, NJD @ NYR and COL @ NYI):**
- Novig (keyless quotes): every NHL pairing tried, ML + total, puck line + total, a team total with the ML or the
  game total, both teams' totals, three legs, a skater with any line, two skaters, first goal scorer, two games'
  moneylines. Not a moneyline with a puck line, either side ("400 Invalid parlay combination"). No period markets.
- Kalshi (its combo collection, no key here): moneyline, spread, total, goals, assists, points, first goal. One market
  of each game line a combo (size_max 1), Yes or No. No team totals (no series) and no periods: its 1P winner, 1P
  total, 1P spread, overtime and goal in 10 minutes are single bets only.
- ProphetX (its public parlay quote): full-game pairs priced (COL ML + Over 5.5 at +181; COL team total o3.5 + COL
  ML +144; with the Over +134). Every period leg (1P winner 3-way and 2-way, 1P spread, 1P total, the 60-minute line,
  overtime, 3P total), with each other or with a full-game line: `412 no_offers_found`. So no book prices a 1P
  parlay today.

**Correlations** (`scripts/nhl_fetch_correlations.py`):
- `note_scores` also keeps each game's goals by period and how it ended (`logs["periods"][date][team]`: three
  [for, against] and 0 / 1 OT / 2 shootout), off the scoreboard's linescores. `backfill_scores` reads every date that
  has scores but no periods (230 dates the first time).
- `LINE_EVENTS` (with families) adds the 60-minute win (`reg`), overtime (`ot`), the other team's total (`ott`), and
  for each period won, not lost (+0.5), won by 2+ (-1.5), lost by 1 or less (+1.5), its total and the team's goals.
  The skater table (`game` in `nhl_line_correlations.json`) has them all: a top forward's 1+ point runs +0.27 with his
  team's 1P goal, +0.22 with winning the 1P.
- `build_line_pairs`, new: two game lines of one game, every game from both teams' sides, each result centred on the
  team's season (the price already carries who is better), r the copula r at the league's rates; pairs inside one
  family left out. Written as `lines` beside `families` in the same file. On 1,788 games: ML + Over 5.5 -0.00, team
  -1.5 + Over 5.5 +0.17, team total o2.5 + Over 5.5 +0.61, team total o2.5 + ML +0.78, both teams' totals -0.26, 1P
  winner + ML +0.47, 1P total o1.5 + game Over 5.5 +0.57, 3P winner + ML +0.63.

**Novig NHL board** (`scan.py`): `nhl_game_candidates`, new: a game's moneyline, puck line (1.5), total and team totals
two at a time, on the sides that go together where the r is `--line-r` (0.25) or more, the two lines of each kind
nearest even, eight a game (`NHL_GAME_PER`), the most lift first. The NHL pass (`--kind all`) now also asks
`nhl_line_candidates` (a skater's points with a line, the NHL Lines board's slips) and these; `--kind games` asks the
game lines alone. `nhl_line_pair_r`, `nhl_game_legs`: the data's r and a Novig market's two sides read from the away
team's side.

**Kalshi NHL board** (`scan_kalshi.py`): `nhlline_candidates`, on the same pass as the teammates (`nhl_all`;
`--no-nhl-lines` turns it off): a skater's 1+ point, goal, assist or 2+ points with his team's moneyline, puck line
(-1.5, or the other team's +1.5) or the game total, at the role r where it is `--line-r` (0.30) or more, his best with
each kind of line, three at most; and a team -1.5 with the Over / +1.5 with the Under (`--nhl-game-r` 0.15).
`--nhl-line-max` 80. `nhl_games` prices Kalshi's KXNHLGAME / KXNHLSPREAD (1.5) / KXNHLTOTAL markets off Novig's book on
the same line and Kalshi's, as `nfl_games` does; `line_books` reads Novig's NHL book on a refresh too.

**ProphetX NHL board** (`scan_prophetx.py`): `px_nhl_game_candidates`: the Novig board's game-line slips on ProphetX's
markets (it has team totals), each leg at Novig's fair value; `requote` finds them again. `--no-games` leaves them out.
Period slips are not asked (above).

**Page** (`public/nba_scan.html`): the NHL, Kalshi NHL and ProphetX NHL boards' pair menus have the new kinds; their
notes say what is asked. The Novig NHL tab is still hidden (11-13); its slips show on Compare's NHL view.

**What tonight's prices said** (12-7, live): all 32 Novig game-line slips under fair, -6% to -19% (TB team total o3.5 +
TB ML the best). On ProphetX 30 of the same 32 priced, all under fair, -2% (TB team total o3.5 + TB ML) to -21%. Kalshi
listed no NHL skater props at the time, and two games with a spread and total; Kalshi's makers weren't asked (no key).

**Checked:** each piece against live books: Novig's quotes on every pairing above; `scan.py --league nhl --json --max 4`
(35 slips: 32 game lines, 3 skater + line); `scan_kalshi.py --league nhl --dry --json` (6 game-line slips; the skater
part on a made-up Kucherov entry: 2+ points with TB -1.5, TB ML, TB +1.5, Kalshi tickers and sides right);
`scan_prophetx.py --league nhl --json` (32 mapped, 30 priced by its makers). The correlations: a full run of
`nhl_fetch_correlations.py` (periods read for all 230 dates). `kalshi_group_e2e`, `kalshi_group_check`,
`kalshi_shard_check`, `poly_adopt_e2e`, `fetch_pm_check`, `leg_fair_check` (js, py), `leg_fair_e2e`,
`leg_refresh_check`, `leg_refresh_e2e`, `nhl_tonight_check`, `compare_line_cap_check`, `novig_alerts_check`,
`books_busy_check`, `scan_hold_check`: PASS; `py_compile` of every script. `bet_refused_check.js` failed once in six
runs, and passed without these changes on the one run tried; it doesn't touch these files.

**Not checked:** a Kalshi ask on any NHL game-line combo (needs a key), and whether Kalshi refuses a moneyline with a
spread (not asked: they share a family). Compare's NHL view with a game-line row, in a browser. The generated data is
not committed: the daily job writes the periods and the `lines` table on its next run. Until then the Novig and
ProphetX game-line slips find no line pairs and ask none (it says so on stderr); the skater + line slips work off the
old table.
## 2026-12-07 session (NBA build: Passer + scorer, on Novig and Kalshi)

(Max, 12-7, after the teammates measurement: "Yes. Build")

A new NBA build, `feed`, "Passer + scorer": a passer's assists Over with the points Over of a teammate he feeds.

- **Which pairs** (`nba_builds.feed_pairs`): A to B where A has fed B 1.5+ assists a game (two- and three-point
  assists, `public/data/nba_teammate_logs.json` "assists") over their 10+ games together this season and last. 39
  pairs today (11 at 2+: Jokic and Murray both ways, Maxey to Embiid, Green to Curry, Mitchell to Antetokounmpo...).
- **The r** (`nba_builds.FEED_TIERS`): 0.12 at 2+ assists a game, 0.08 at 1.5 to 2, the pairing's r measured on 11-24
  from what was knowable before each game (`scripts/nba_mate_research.py`: +0.12 +/- 0.035 at 2+, +0.08 +/- 0.015 at
  1 to 2). A pair's own r is not used (it does not carry from one half of its games to the other).
- **A correction to the measurement above**: its "+0.18 for the top 50 passer-to-scorer pairs" ranked the pairs by
  assists over the same games it measured, so it runs high. The 11-24 number (+0.12) is the one used.
- **Novig** (`scan.nba_feed_candidates`, in the all-builds scan): each pair at both players' main lines, both in the
  same game. On 11-24 Novig priced these at about the measured r (implied +0.10 to +0.115, medians -11% to -12% after
  its fee), so few may come up +EV there.
- **Kalshi** (`scan_kalshi.feed_rows`, from `candidates` on the Pairs builder): each pairing of the passer's assists
  milestones with the scorer's points milestones (the main ones alt 0, the second ones alt 1), under the board's
  30% leg floor and +700 like the rest. Ranked in the one queue like every build (`nba_builds.rank`): it sinks by itself
  if it keeps coming up short.
- **Not on Polymarket or ProphetX** (`nba_builds.CANT`). Polymarket runs Kalshi's builder; it builds these only when
  the book is Kalshi (`BOOK_OF_EV`).
- A refresh of a leg names the right player on these two-player slips (`scan_kalshi` and `scan_polymarket`: kind
  `feed` with `mates`).
- **Pages**: "Passer + scorer" in the build menu on Compare (`best.html`) and the NBA tabs (`nba_scan.html`). The NBA
  footer describes it and Kalshi's 3,000 / 1,000 a scan.
- `scripts/nba_feed_check.py` (new; in CLAUDE.md's table).

**Checked:** `python3 scripts/nba_feed_check.py` (Novig's and Kalshi's builders on made-up lines; the pair list off
the real logs; both menus), `python3 nba_builds.py --check` (the build, its tiers and books), `python -m py_compile`
on every script, and `kalshi_shard_check.py`, `poly_week_check.py`, `leg_fair_check.py`, `novig_gate_check.py`,
`scan_hold_check.py`, `books_busy_check.py`, `kalshi_group_check.js`, `kalshi_group_e2e.js`, `poly_adopt_e2e.js`,
`leg_fair_check.js`, `leg_fair_e2e.js`, `nba_null_ev_sort_check.js` (all pass).
**Not checked:** a live pass on either book (no key, no network here): how many slips a slate gets, whether Novig and
Kalshi quote them, what they pay. The teammate logs are a day old (12-6); a pair whose passer was traded since keeps
its old link until the daily job rebuilds them on current rosters.

## 2026-12-07 session (Kalshi NBA: second milestones back, pairs at r 0.15; the missing combos measured)

(Max, 12-7: "We have 25k Kalshi combos", then of turning back the 12-2 cuts: "1) do it 2) do i", and of the combos
no board builds: "4) test it.")

25,000 is the pool's week: 5,000 a key, which `server.js` already counts (`NV_COMBO_CAP.kalshi` times the pool's keys).

- `scan_kalshi.py`: **second milestones on again**. Each leg is asked on the milestone nearest his main line and the one
  the other side of it (every pair on up to four slips), on Pts + 3s, Pairs and 3-Leg. `--alts` is now `--no-alts`.
  Off since 12-2.
- `scan_kalshi.py`: **NBA pairs at r 0.15 or better** (`--min-r`, was 0.25; what `nba_builds` already said). NFL
  stacks keep 0.25: the default is set by league after parsing.
- Left as they were: the +700 longest fair value, the 30% leg floor, the 10+ points floor. Polymarket has its own
  `--min-r` (0.25) and no second milestone; Novig's NBA scan is unchanged.

### The combos no board builds, measured (`scripts/nba_combo_r.py`, new)

Off `public/data/nba_game_boxes.json` (4,272 games; 349 players averaging 10+ points, games of 20+ minutes). Each
player's stat is measured against his own games. "Lift" is how often both legs hit at each player's median line,
over two unrelated legs.

- **One player, Under + Over: worse than unrelated legs.** Points/assists r -0.12 (lift 0.91 to 0.93), points/rebounds
  -0.21 (0.85 to 0.88), rebounds/assists -0.16 (0.90). 1% to 4% of players reach r 0.15 the other way. Not a build;
  the slip is worth asking only where a book prices it as if the legs were unrelated or better.
- **One player, Under + Under: the Over + Over pairs' own r.** Points + threes +0.61 (lift 1.30), points + rebounds
  +0.21 (1.11), rebounds + assists +0.16 (1.07), points + assists +0.12 (1.06). The model prices these the same way
  it prices the Overs; whether a book pays them well is not known from box scores.
- **Teammates: about zero.** Points + points -0.02 (as the 11-16 note found), rebounds + rebounds +0.01, assists +
  assists 0.00. One exception: **a passer's assists Over with his teammate's points Over**, +0.08 over all pairs, and
  by how often one assists the other (`nba_teammate_logs.json` "assists"): the top 50 pairs +0.18 (68% at 0.15+),
  51 to 200 +0.12, the rest +0.05. Murray to Jokic +0.24, Jokic to Braun +0.30, Nembhard to Siakam +0.20. A pair's own
  r does not repeat from one half of its games to the other (agreement +0.05), so a build would use the tier's r,
  not the pair's.
- **Opponents: about zero.** Points + points +0.05, rebounds + rebounds +0.07, the rest under 0.03 (151 to 302 pairs
  with 15+ games, few each).

**Checked:** `python -m py_compile` (`scan_kalshi.py`, the new script); `python3 nba_builds.py --check`,
`python3 scripts/kalshi_shard_check.py`, `node scripts/kalshi_group_check.js`, `node scripts/kalshi_group_e2e.js`
(all pass). **Not checked:** a live Kalshi pass (no key here): how many slips the second milestones and the 0.15
floor add on a slate, and how fast they use the week. No new build was written.

## 2026-12-07 session (Kalshi NBA: twice the slips a pass)

(Max, 12-7, of Compare showing one Giannis slip: "Why only one Giannis build? ... We could expand them for Novig and
Kalshi", then "yes" to raising Kalshi's limits)

Why Compare showed one Giannis slip: the Fetch had just started (Novig 10 of 259 slips asked, Kalshi 32 of 328,
ProphetX 14 of 115, Polymarket not yet), Compare lists only slips a book has priced, and a Fetch clears the Kalshi and
Polymarket boards when it starts. His one row was ProphetX's. Every NBA build is already on Novig and Kalshi.

- `scan_kalshi.py`: the one NBA pass (`--league nbaall`) asks up to 3,000 slips (`--allow`, was 1,500), of which 1,000
  never asked on this key (`--new-max`, was 600). Each builder's own cap (`board_args`) doubled for NBA: Pairs 300 to
  600, Points + 3s 400 to 800, game lines 300 to 600; three legs, best players + lines and steals + blocks 200 to 400
  (they took the 200 default). Double-doubles `--dd-max` 200 to 400. NFL, NHL, CBB and CFB caps are unchanged, and
  so is Polymarket (its own `MAX` and `--allow` in `scan_polymarket.py`).
- The week is still held to 5,000 new combos a key: Auto-scan starts no Kalshi pass within 300 of it
  (`NV_CYCLE_ROOM`), so Fetch keeps the rest. A key will reach that sooner on a big slate.
- On a small slate this adds nothing: 12-7's pass built 328 slips, under every cap. What a player gets there is set
  by the 12-2 filters (one milestone a leg, pairs at r 0.25 or better, legs at 30%+, +700 longest), left as they are.

**Checked:** `python -m py_compile` on `scan_kalshi.py`; `python3 nba_builds.py --check`,
`python3 scripts/kalshi_shard_check.py`, `node scripts/kalshi_group_check.js`, `node scripts/kalshi_group_e2e.js`
(all pass; the e2e needed `npm ci` here first, and failed the same way before the change without it).
**Not checked:** a live Kalshi pass at the new caps (no key here), or how fast a key's week fills at 1,000 new a pass.

## 2026-12-07 session (Synth: the owner's only)

(Max, 12-7: "Keep this tab owner only")

- `server.js`: `GET /api/nba/synth` and `POST /api/nba/synth-fetch` refuse a Kalshi group member's passcode (403, "The
  Synth tab is the owner's only."; `nvSynthMay`). With no member, the Kalshi passcode is the owner's, as before.
- `public/index.html`: the SYNTH button asks `/api/kalshi/group/me` once (`synthProbe`) and hides itself for a member.

**Checked:** `node scripts/kalshi_group_e2e.js` (new: a member is refused the tab and its Fetch, the owner opens it; all
pass), `node scripts/synth_check.js` (all pass). **Not checked:** the button's hiding in a member's browser.

## 2026-12-07 session (Synth: potential plays shown, highest SGP EV first)

(Max, 12-7: "Sort the potential plays for highest EV SGP. That's key to finding these")

`public/synth.html`: the pairs with one bet priced are "potential plays" and are shown again by default, under the plays
(both bets priced, by synth EV), sorted by the priced SGP's own EV, highest first (`synth.js` `lead`, unchanged).
"Hide potential plays" hides them (kept as `potential`). Fetch top 10 asks for the top 10 of that list, as before.

**Checked:** `node scripts/synth_check.js` (all pass). **Not checked:** the live boards.

## 2026-12-07 session (Synth: plays first, by EV)

(Max, 12-7, a screenshot: "0 full pairs · 340 with one piece priced", Charbonnet's two half pairs on top: "What is this
now? Weird pair on top"; "It should just show the highest 2-leg EV plays first. Right??"; then "I think it should just
sort by EV. Those have the best chance to be plays")

- `public/synth.html`: the list is the plays (both bets priced), best synth EV first. Half pairs (one bet priced, no
  synth EV yet) are hidden by default (Show half pairs; kept as `showHalf`, so the old saved "on" does not carry over),
  and when shown sit under a "Waiting on the other bet" line. With no plays, the page says how many wait and that Fetch
  top 10 asks for them. The status line reads "N plays (both bets priced) · M waiting on the other bet". A half pair's
  card also gives its synth EV if the other bet came in at fair.
- Fetch top 10 asks for the 10 best half pairs whether they are shown or not, passing over a pair whose other bet was
  asked in the last hour and not priced (`asked`), so the same refused pairs are not asked again and again.
- `synth.js`: half pairs are sorted by the priced bet's own EV (`lead`), as before; `if_fair` and `asked` are new.

**Checked:** `node scripts/synth_check.js` (new checks: the sort, `if_fair`, `asked`; all pass); the page in Chromium on
fixture NFL boards.
**Not checked:** against the live boards and books.

Later the same day: a piece the Synth tab fetched (no board's row, so no joint of its own) now says "(worked out)" by
its FV, as the page meant (it keyed on the piece being known, not on its having a joint). `node scripts/synth_check.js`
passes.

## 2026-12-07 session (the Synth tab)

(Max, 12-7: "Lamb over 4.5 and under 100 yards +400 and Lamb under 4.5 and under 100 yards +200. Focus on under 100
yards", then "Make a synth tab. Would need 2 columns with the 2 bets and then a 3rd showing the focused single vs FV of
it. Etc. you get it. Go ahead and build it. It doesn't have to be the same book be you can bet both.")

A new tab, **SYNTH** (beside Compare, behind both passcodes). Two slips that share a leg (the focus) and split another
leg Over and Under can't both win, and one of them wins whenever the focus does. Staked to pay the same, they are one
bet on the focus at `1 / (1/A + 1/B)`. Max's +400 and +200 make 1.875x (−114) on U99.5 yards.

- `synth.js` (new): the pairing and the arithmetic. `pairs()` reads every two-leg, one-player slip both ways (each leg
  in turn is the split), finds the other piece by its key (`sig`: player, game day, legs), takes each piece at its best
  book, and gives the synth price, EV at the focus leg's fair value, quarter-Kelly stakes on the whole pair ($250 units)
  split so both pieces pay the same, and, for a pair with one piece priced, the price the other needs to break even.
  A piece's fair value is its row's joint, else the focus less the other piece's joint (exact under the same copula).
- `server.js`: `nvSynthEntries` / `nvSynthPairs` read the sport's Compare boards (NBA and NFL; one player's own props,
  no stack leg named for another player, no injured or past-start rows; Compare's 3-hour age limit), each row's own
  price and the other books' kept prices (`nvServe`). `GET /api/nba/synth?sport=` lists the pairs. `POST
  /api/nba/synth-fetch { sport, keys }` queues pairs; each pair's two pieces are sent to `scan_books.py` (book "synth":
  every book looked up by name, as Fetch PM asks the other books), one pair at a time, sharing Fetch PM's lock
  (`NV_BFETCH`) and making the scans wait (`nvHold`). Answers are kept in `NV_SYNTH` (`novig_synth.json` beside the
  boards); a soft refusal (a book not asked) does not wipe a price kept. `{ stop: true }` ends the run.
- `public/synth.html` (new): Focus | Bet 1 (split Over) | Bet 2 (split Under) | Synth vs FV | Fetch. Each piece shows
  its best book's price (linked to Novig's slip, Kalshi's combo or Polymarket's game where known), its fair value and
  EV, the stake, and the other books' prices or reasons. NBA / NFL, name filter, min EV (full pairs), Half pairs on/off,
  Fetch top 10 / Stop. `public/index.html`: the SYNTH button and page, shown with the Kalshi passcode as Compare is.
- `scripts/fixtures/kalshi_group_stub.py`: with `STUB_LOG.synth` there, `scan_books.py` logs the row it was sent and
  answers by its legs.

Nothing is bought from the tab: each piece is bet on its book by hand. No board's own pass or behaviour changed; the
boards build mostly Over + Over, so most pairs start half priced and need Fetch for the other piece. Each Fetch asks
Kalshi and Polymarket for two new combos (the week's allowance).

**Checked:** `node scripts/synth_check.js` (new: all pass, with a real server and the stand-in); `node
scripts/fetch_pm_check.js`, `node scripts/leg_fair_e2e.js`, `node scripts/poly_adopt_e2e.js`, `node
scripts/kalshi_group_e2e.js`, `node scripts/leg_fair_check.js` (all pass); the page in Chromium at desktop and phone
widths on fixture NFL boards.

**Not checked:** the real books' answers to a Synth Fetch (no network or key here): whether each book takes an
Over + Under piece for one player (Novig refuses one NBA player's Under + Under, so that piece will show Novig's
reason); `novig_synth.json` surviving a restart (written every 20 s, not exercised by the check); a Kalshi group's
pooled keys on a Synth Fetch (it uses `nvPriceEnv` as Fetch PM does).

## 2026-12-07 session (Discord titles: the game out of the heading again)

(Max, 12-7: "No, just add a new line. Not in title")

The last change (the game after the legs in the heading) is reverted (`git revert`): the heading is as it was. The
message's own game line (`🏈 DAL @ SEA · Mon, Dec 7 · 7:15 PM`) is unchanged.

**Checked:** `node scripts/novig_alerts_check.js` (all checks passed).

## 2026-12-07 session (Discord titles: one rule on every book and sport)

(Max, 12-7: "Do all the books", "And all sports", after the stack titles of 12-6 and this morning.)

`novigAlerts.js` `heading()` now has one rule for every alert, Novig, Kalshi, Polymarket and ProphetX alike, and every
sport. A slip on more than one player names each leg's own player by his last name, with no "Name:" up front:
"Rudolph 16+ Cmp, Warren 3+ Rec", "Jokic 27+ PTS, Murray 22+ PTS", "Holloway 1+ AST, Snuggerud 1+ G",
"Shaheed anytime touchdown, Smith-Njigba anytime touchdown". Teammates' slips (NBA, NFL, NHL) had full names until now
("Nikola Jokic 27+ PTS, Jamal Murray 22+ PTS"); they now read as the stacks do, as kshock asked. A slip on one player is
as before, his full name first (Max, 11-30). A game line beside a player's leg ("PIT -3.5", "Over 44.5", "Notre Dame
moneyline", "Man City team total Over 1.5") is never taken for a player. "Jr."/"Sr."/"II" are skipped for the last name.
Game-line slips and tennis (the row is the game) are unchanged.

**Checked:** `node scripts/novig_alerts_check.js` (all checks passed): the three two-player cases changed to last
names, and seven new ones (NHL teammates, Kalshi touchdowns, a Jr., a stack with a spread, a CFB moneyline, a soccer
team total, Unders in small words).
**Not checked:** a live post to Discord; each book's real labels beyond the wordings in the scanners' code.

## 2026-12-07 session (Discord titles: Kalshi's stacks too)

(Max, 12-7: "Not much better", on "Rashid Shaheed: Darnold 3+ passing TDs, anytime touchdown")

Yesterday's fix in `novigAlerts.js` `heading()` only knew a leg of the row's own player by a number at its front
("3+ Rec"). Kalshi words his touchdown leg "anytime touchdown", so that slip still read the old way. A leg that starts
with a small letter is now his too. That slip now reads "Darnold 3+ passing TDs, Shaheed anytime touchdown".

**Checked:** `node scripts/novig_alerts_check.js` (all checks passed), with two new Kalshi cases.
**Not checked:** a live post to Discord.

## 2026-12-07 session (CFB: the whole bowl season on all four books)

(Max, 12-7: "Let's turn on CFb on all 4 books. Don't do just next game or whatever. It's bowl season. So open it all the
away up.") CFB was already on Novig, Kalshi, Polymarket and ProphetX (12-4). What held it to the next few days:

- **Auto-scan** (`server.js`): the CFB board ran through Saturday only (`NV_CYCLE_THROUGH.cfb` 6). It is out of that, and
  the new `NV_CYCLE_OPEN = ['cfb']` makes `nvCycleTick` send no `--before`: every open game, however far off. Fetch already
  had no window. The Kalshi, Polymarket and ProphetX Auto-scan passes never had one.
- **Polymarket** (`scan_polymarket.py`): `AHEAD_S["cfb"]` 8 days -> 60 days (through the title game). `MAX["cfb"]` 120 -> 0
  (every slip; it took the soonest games' first). The week's 3,000 new combos still hold it (`kept_back` near the cap).
- **ProphetX** (`scan_prophetx.py`): `CFB_AHEAD_S` 8 days -> 60 days. It already asked every slip.
- **Kalshi** (`scan_kalshi.py` `board_args`): CFB's per-pass cap 200 -> 0 (every slip). Its listing is read whole, no window.
- **Not changed**: the slips and their rules (no fair value of +500 or longer, `CFB_MIN_DOG`, up to ten a game), CBB.
- `public/nba_scan.html`: the Auto-scan text, the CFB empty-board line and the Polymarket CFB footer say so.
- What the books list today (live, read only): Novig 10 CFB games with lines, 8 slips on 4 (Army–Navy 12-12, IND @ BYU
  12-18, IOWA @ TENN and TTU @ MIA 12-19); the rest have books too wide. ProphetX, dry: 8 slips on those 4 games (before,
  its 8 days stopped at 12-15: Army–Navy only). Polymarket, dry: 13 games read (12-12 to 12-20; the 8 days stopped at
  12-15), 3 slips, Army–Navy, because Polymarket lists only the winner on the bowls so far, no spread or total. Kalshi, dry:
  bowls listed through 1-2, moneyline only but Army–Navy, so 3 slips. Those fill in as each book posts its lines.
- **Checked**: `python -m py_compile` (all), `node --check server.js`, `node scripts/kalshi_group_e2e.js`,
  `node scripts/kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py`, `python3 scripts/poly_week_check.py`,
  `python3 scripts/poly_live_check.py`, `python3 scripts/scan_hold_check.py`, `node scripts/poly_adopt_e2e.js`,
  `node scripts/leg_refresh_e2e.js`: all pass. The dry passes above, against the live listings; nothing asked.
  **Not checked**: a live Auto-scan pass on the deployed server; how many Polymarket combos a full bowl slate uses in a week.

## 2026-12-07 session (paper account: a limit on a game and on a sport's day, back)

(Max, 12-7: "Update rules however you think", after the review of the paper account: 258 settled, -$1,382 against
+$1,795 expected. NBA +$1,669, NFL -$2,356, NHL -$620. The whole NFL loss was one Sunday, 12-6: 71 tickets, 13 on CIN @
CLE, most on the passing game (12 won where 20.8 were expected). The edges were real: the books' price came in about 8%
toward ours by the start while our fair value moved under 1%, and 30,000 settled scan slips and Max's own 588 bets with
a fair value land where the model said. So the change is in how much rides on one game and one slate, not in the edge.)

- `paperTrade.js` `RULES`: `perGame` 3 (open tickets on one game, both books, every board), `perGameRisk` $300 (open on
  one game), `slateShare` 6% (of the bankroll open on one sport's day, the start's day in New York, `etDay`). A stake
  past the game's or the day's room is cut to what is left, and passed under $5. New skip reason `slate`; `game` reads
  again (it said "none since 12-4"). Every other rule is unchanged. The game limit was off from 12-4 (Max, 12-4: "Same
  with limiting a game").
- Replayed on the 313 tickets so far, in the order taken: 107 settled under the new rules (was 258), $7,136 staked (was
  $18,603), expected +$692 (was +$1,795), actual -$1,003 (was -$1,382). The swing, counting each game's tickets as one
  bet, falls from about $6,900 to $2,200. Expected profit per unit of swing goes from 0.26 to 0.32. 4 tickets/$400/8%
  and 5/$500/10% came out the same (0.32, 0.31), so the tighter one was kept.
- `public/paper.html`: the rules' text, and "sport's day limit" in the passes' reasons.
- `GET /api/bets/history`: each bet carries `name`, the group's name for its account (`KA.nameOf`).
- `scripts/paper_check.js`: the game limit (two +20% slips, $192 then $108 cut to the room, then passed; three +6% slips
  and no more; a +34% slip cut from $327 to $300), a sport's day held to $3,000 across games, another sport and the next
  day with their own room; the open-risk check runs with the day's limit lifted. The old "no limit on a game" check is
  gone. The bets history's names.
- **Checked**: `node scripts/paper_check.js` and with `PAPER_PG` against a local Postgres 16, ALL PAPER CHECKS PASS;
  `node scripts/kalshi_group_e2e.js`, `node scripts/bet_books_e2e.js` pass. **Not checked**: a real night under the new
  limits; the replay takes tickets in the order they came, not best-first within a pass as the account does.

## 2026-12-07 session (the paper account, every real bet and every settled slip read back from the database)

(Max, 12-7: "Review paper trader and see why it's getting crushed"; then, on reading the database, "You may do it. Always.")
The paper account's results are in Postgres, but nothing outside the server could read them: Railway's tools run no SQL,
and the CSV has only this run and no legs.

- **`GET /api/paper/history`**: every run from the database. Each ticket as kept (legs, the box-score numbers it was
  graded on, its trail), every later price (`paper_marks`), and every decision with its skip counts (`paper_passes`,
  without the "best passed" lists), plus the rules. Reads only. `scanDb.js` `paperHistory()`; `server.js`, beside
  `/api/paper.csv`.
- It opens with both passcodes, as the Paper tab does, or with `PAPER_READ_KEY` (16+ characters, new) in an
  `x-paper-key` header. That key can read this and nothing else, so the account can be looked at from outside the browser.
  Unset, only the passcodes open it.
- **`GET /api/bets/history`** (Max, 12-7: "Can you get every trade? Not just paper"): every real bet in the `bets` table,
  every account's (owner, wife, group members), each as kept with its `acct`. `scanDb.js` `betsHistory()`.
- **`GET /api/slips/history?days=`** (7; at most 60): every slip the scans priced that the box scores settled, with each
  board's last reading before the start (fair chance, payout, r, each leg's chance). What the boards said against
  what happened, taken or not. `scanDb.js` `slipsHistory()`.
- The three share one guard (`nvHistory` in `server.js`): both passcodes or the read key, which opens these three only.
- `scripts/paper_check.js`: the route with the read key, with both passcodes, refused with a wrong key or none, and the
  read key refused elsewhere; bets and slips with the read key, a slip's last reading taken before its start, both refused with no key. The database part also expected three decisions for the NBA stand-in scan. Since a split
  pass builds its slate once, it makes one (the part without the database already said one). Those three lines now
  expect one.
- **Checked**: `node scripts/paper_check.js` (ALL PAPER CHECKS PASS), and with `PAPER_PG` against a local Postgres 16
  (ALL PAPER CHECKS PASS; before the fix to the three lines, two checks failed there on the old code too).
  `node scripts/bet_books_e2e.js` passes. **Not checked**: the routes against the real database (next, once deployed),
  and how long `/api/slips/history` takes there with 60 days.

## 2026-12-06 session (Discord titles: each leg names its own player)

(12-6, in the channel, on "Jaylen Warren: Rudolph 16+ Cmp, 3+ Rec": "these titles could use a little adjusting …
Have it read Rudolph 16+ comp, Warren 3+ recs"; Max passed it on.)

A QB stack's row is the receiver's, and its QB leg carries the QB's last name ("Rudolph 16+ CMP · 3+ REC"), so the
heading put the receiver's name in front of both legs. `novigAlerts.js` `heading()`: when the row has one player and
one leg names another player while another leg names nobody, each leg now names its own player, the row's by his last
name, and the "Name:" in front goes. "Rudolph 16+ Cmp, Warren 3+ Rec". Every book's alert uses it (Novig, Kalshi,
Polymarket, ProphetX). A leg starting "Over"/"Under"/"Total", or a team code ("PIT -3.5"), is not taken for a player,
so those headings read as before. Two-player rows and same-player rows are unchanged.

**Checked:** `node scripts/novig_alerts_check.js` (all checks passed), with three new cases: the stack Over, the stack
Under, and a leg with a game total.
**Not checked:** a live post to Discord.

## 2026-12-06 session (a split Kalshi or Polymarket pass builds its slate once)

(Max, 12-6: "Yes. Don't rebuild the slate. Push", after "What do we do about the CPU maxing out")

What Railway showed at 19:16 UTC, during a Fetch: CPU at 10.3 of the service's 8 cores, `[lag] the server was held`
1 to 2.6 s every few seconds (5.5 s once), and the Kalshi tab at "0/…" for minutes. Each of the five parts of a Kalshi
group pass built the whole NBA slate (2 to 3 minutes each, all at once) before cutting it to its own games; three of
them then had no game (Jimmy's: 186 s, nothing asked). Compare's own route took 40 to 100 ms locally on boards of
the live size (6.5 MB, about 1,900 NBA slips on four books), so the page's stalls were the CPU, not the route.

- `scan_kalshi.py` `shard_slate` (new): under `--shard i/n`, part 1 builds the slate and pickles it beside the shard
  lists (`shard_<id>_slate.pkl`, with `SEEN` and `SOCCER_SEEN`). The other parts wait for it (up to `SLATE_WAIT_S`,
  480 s) and read it in place of building. Part 1 ending with "nothing to ask" ends them the same way. Part 1 failing,
  or a slate that can't be written, writes a marker and the others build their own at once, as before. No `--shard`,
  one part, or `--dry`: as before. The split itself (`shard_take`) and the asks are unchanged.
- `scan_kalshi.py` `main` and `scan_polymarket.py` `main`: the build loop is `build_all()`, run through
  `shard_slate`. Only `generated_at` of the build's data is kept: nothing after the build read anything else of it.
  The globals the build sets for itself (`DD_OTHER`, `STOCK_OTHER`) are only read while building; Polymarket's book
  caches fill on demand when asking.
- `server.js`: the slate file is removed with the shard lists when the pass ends.

Railway: the workspace moved to the Pro plan (Max, 12-6). The service's limit read 8 vCPU / 8 GB before this deploy.

Checked: `python3 scripts/kalshi_shard_check.py` (three new: part 1 builds and parts 2 and 3 read it, the same slips
with the same types, part 1's SEEN; "nothing to ask" ends all three; a failed part 1 and the others build), and a
slate pickle can't write (a lambda in a slip): part 2 built at once. `scan_hold_check.py`, `poly_week_check.py`,
`books_busy_check.py`, `leg_fair_check.py`, `novig_gate_check.py`, `kalshi_group_e2e.js`,
`kalshi_owner_pool_check.js`, `fetch_pm_check.js`, `py_compile`: all PASS.
Not checked: a real split pass against Kalshi and Polymarket (whether every real slip pickles, and the CPU and time
saved). After the deploy the log should show the parts' passes with part 1 alone taking the build's time.

## 2026-12-06 session (the owner's Kalshi key off the scans by default)

(Max, 12-6: "Keep owner (me) off scans. And wife")

The Group page's switch (12-6, `setOwnerPool`) was on: every Kalshi NBA pass today had an "Owner" part (6,539 of the
day's slips asked on Max's key). `kalshiAccounts.js`: the owner's key is now out of the scans unless the owner turns it
on. The choice is kept as `ownerScans` (default off). The `ownerPool: true` saved before was the old default, not a
choice, so it is not read. As before, the owner's key is still used when no member's key is in the pool, so a server
with no group behaves as it did. The owner's Bets stay on the owner's key.
The wife's key (`KALSHI_WIFE_*`, `alt`) was never in the pool (`pool()` is the owner and the members only), so
nothing changed for it.

Today's per-key stats from Railway's log (Kalshi parts 12:00–18:45 UTC), for "are we being flagged":
Owner 6,539 asked / 48 no maker answered; Johnny 5,450 / 0; Ninja 1,746 / 53; Gordon 1,358 / 0; Kshock 819 / 0;
Jimmy 111 / 0. Makers took about 3.3 s to answer on every key. This shows no key being refused or answered
differently. It does not show whether the prices differ between keys: no slip was asked on two keys at once.

`scripts/kalshi_owner_pool_check.js`: the key starts out, a Fetch runs on the member's key alone, the owner can put it
in. `scripts/kalshi_group_e2e.js`: the owner puts their key in before the three-key split.
Checked: `kalshi_owner_pool_check.js`, `kalshi_group_e2e.js`, `kalshi_group_check.js`, `kalshi_wife_check.js`,
`bet_books_e2e.js`, `fetch_pm_check.js`, `poly_adopt_e2e.js`: all PASS.
Not checked: the live server after the deploy (its log should say "the owner's Kalshi key is out of the scans' pool"
only on a switch; the next passes should have no "Owner" part).

## 2026-12-06 session (the boards slow to answer; the Novig live feed's file stopped)

(Max, 12-6: "I feel like board is slow today. Esp nba")

What Railway showed, 12-6:
- The server was not short of CPU (about 1 of 8 cores on average over two days) or memory.
- The Kalshi NBA passes were not slower: 210–245 s a pass at 18:20–18:42 UTC, against 250–510 s on 12-5 at the same
  hours. Three of the six keys got no slips in each pass (`quoted: 0`) and took about 125 s anyway.
- The pages were. Between 18:32 and 18:43 UTC, Compare (`/api/nba/best`, two phones, every 4 s while anything scans)
  answered in about 0.4 s at the median, but at 18:35:19 and 18:42:19–21 a dozen requests on different routes
  (`best`, `kalshi-positions`, `scanner`, `novig-scan`) all came back together after 4–6 s. That is the server held,
  and it fell when Kalshi parts ended (18:35:27, 18:42:28).
- `novig_live.py`'s writer thread died at 17:46 UTC ("RuntimeError: dictionary changed size during iteration") and
  also on 12-5 at 22:43. With it dead `novig_live.json` is not written again. After 10 s (`novig.LIVE_MAX_AGE_S`) the
  scans stop trusting it and ask Novig's REST API for every leg instead, until the next redeploy (18:02 this time).
- ProphetX NBA passes take 32–35 minutes (14:55 and 15:53 UTC). Not changed here.

Changes:
- `server.js` `nvSaveBoards`: it turned every board of every sport into one JSON at each call (pass start and end, Bet,
  ↻, Fetch PM, and once a book a row in a Fetch PM's loop). That holds the server while it runs. Now a call asks for
  a save and one is made at most every 2 s (`NV_SAVE_MS`, `nvSaveBoardsNow`). The boards in memory are as before; only
  the copy on disk can be up to 2 s behind. On SIGTERM or SIGINT (Railway's redeploy) a save still waiting is written
  at once before the server exits.
- `server.js`: `[boards] saved: N MB in M ms` in the log when a save takes over 250 ms, and `[lag] the server was held
  N ms` when the server is held over a second. These say next time whether the saves were the cause.
- `novig_live.py` `write_live`: each market's bids are copied under the lock. The reader changes them while the file
  is written, which is what killed the writer. The writer now catches any error and goes on, not only a disk error.

Checked: `node scripts/kalshi_group_e2e.js`, `kalshi_group_check.js`, `bet_books_e2e.js`, `poly_adopt_e2e.js`,
`fetch_pm_check.js`, `leg_fair_e2e.js`, `leg_refresh_e2e.js`, `novig_live_server_check.js`, `kalshi_wife_check.js`,
`kalshi_owner_pool_check.js`, `paper_check.js`, `python3 scripts/novig_live_check.py`, `py_compile`: all PASS.
`bet_refused_check.js` failed once, then passed three runs in a row with the change; the old code passed once.
Not checked: that the saves were what held the server. That is a reading of the log's timings, not a measurement;
the new `[boards]` and `[lag]` lines will show it. The board file's size on the volume is not known here. The
writer fix was not run against Novig's live websocket.

## 2026-12-06 session (Doubs 29+ yards: a line that moved)

(Max, 12-6: "Doubs FV wrong", with Compare's Romeo Doubs 29+ YDS + Mack Hollins 26+ YDS at +433 on Novig, +30.8%,
Doubs's leg at +103 "· books +100" (Pinny, FD), beside FanDuel's own slip: Romeo Doubs 30+ Yards +172.)

Doubs was a game-time decision and his line had moved. Read at 18:00 UTC, the books had him at 19.5 (FanDuel
−113 / −113) and 20.5 (Pinnacle −110 / −110), where 29+ is about +190. Novig's book was still on 28.5 near even, and
the leg's "books +100" was Pikkit's read of 28.5 from before the move (the server serves a Pikkit read up to 45
minutes old, `NV_PKL_OLD`), so the blend agreed with Novig and nothing was flagged.

`sharp.py`, two checks:
- `moved`: where Pinnacle's or FanDuel's own feed (`load`, now stamping `_AT` per player and book) is newer than
  Pikkit's read (`_PK_AT`, from the server's `at`) and has that book on other lines of the stat, Pikkit's read of
  the stat is left out (`_all`). Its other books came from the same old read.
- `shifted`: an NFL yards leg (`yds`, `ryds`, `pyds`) no book posts: each book's nearest line, whatever the
  distance, carried to the leg's on `nfl_shift.over`'s curve, the books averaged. In `blend`, where that is over
  GAP (3 points) from the exchanges', the leg takes the lower on each side and is flagged (`warn`), as for a line
  the books post. The note carries `shift` (`bk`, `bu`, each book's line and fair value). Within GAP it is not
  blended in and the leg is as before.
`public/utils/legbooks.js`: a leg with `L.sharp.shift` shows "· books 20+ / 21+ → +191 ⚠" with the books' logos;
hover gives each book's line and why.

Doubs 29+ now: +191 (was +103). With Hollins 26+ at about even, the slip is about −9% at +433, not +30.8%.

Checked: `python3 sharp.py "Romeo Doubs"` and `sharp.blend(0.49, 0.49, …, "yds", 28.5)` against the live books
(Pinnacle and FanDuel feeds, not Pikkit: no key here) → +191, warn. `scripts/leg_fair_check.py` (68, five new:
the stale Pikkit read left out and kept, the shift, an agreeing price untouched, NBA untouched),
`node scripts/leg_fair_check.js`, `node scripts/leg_fair_e2e.js`, `python3 scripts/leg_refresh_check.py`,
`node scripts/leg_refresh_e2e.js`, `py_compile`: all PASS.
Not checked: the live server with Pikkit (whether its read of Doubs was in fact on 28.5 and how old); the page's new
text on a phone. NBA legs and lines the books post are as they were.
## 2026-12-06 session (a Bet refused for its price: the card shows the new price, and the refusal goes once it is priced again)

(Max, 12-6: "\"Now pays\". Change the slip then. Don't just leave it", with a screenshot of Compare: Jayden Daniels
30+ pass attempts · 20+ completions · 200+ passing yards at Kalshi +443 / 5.43x, +41.6%, "Bet $150 on Kalshi at +443",
and under it "not bet: Kalshi now pays 3.71x for $150, under the 5.44x asked for (nor for $100)".)

What happened, from Railway's log: the press was refused at 11:30 (17:30:47 UTC). The screenshot is from 11:52, and the
slip there reads "3m ago": a Kalshi pass about 11:49 asked $100 again and got 5.43x. So the slip had changed (the server
has put a refused press's row on the board since 12-3: `scan_kalshi.refused_row`, the `/api/nba/kalshi-bet` 409). What
did not change was the message. Compare kept a Bet's message on the card until Fetch PM was pressed, so a 22-minute-old
"now pays 3.71x" sat under a newer 5.43x.

- `public/best.html` (Compare): `MSGAT` keeps when a Bet's answer came and on which book. `msgOf(k, c)` drops a
  "not bet: …" message once that book's price on the card is newer than it. Every other message stays as before
  (bought, wrong side, "may or may not have gone in"). After a refusal that carries the row, `bet()` puts its price on the
  card at once, before the `poll()` that follows.
- `public/nba_scan.html` (the Kalshi and Polymarket tabs): the same for `KMSG` (`KMSGAT`, `kmsgOf(c)`), against the
  row's `kalshi_at` (a Ladder row's Kalshi price) or else its `at`.
- `scripts/fixtures/kalshi_group_stub.py`: `STUB_BETREFUSE=x` refuses `--bet` as "Kalshi now pays x" and sends the row back
  at x. `--requote` also prices at the x in `STUB_LOG + ".requote"` while that file is there.
- `scripts/bet_refused_check.js` (new): a real server.js and the stub, a Daniels slip saved at 5.43x. The press is refused
  at 3.71x. Compare's list and the Kalshi NFL tab show 3.71x and its EV right after and a second later. Then in Chromium:
  the card shows the refusal at 3.71x, 5.43x is gone, and there is no Bet button (the slip is now under fair). A later
  price (the row's ↻ at 5.43x) takes the refusal off the card. Run against the old `best.html`, the last check fails.

Not changed: why Kalshi's makers answered 5.43x to the pass's $100 ask 19 minutes after they answered under 5.44x to
the Bet's $150 and $100. That may simply be the market moving back, or makers answering a bet's request differently from
a scan's. Nothing in the log tells which. If a refused slip keeps coming back at the old price, that is the next thing to
look at.

Checked: `node scripts/bet_refused_check.js` (ALL BET REFUSED CHECKS PASS), `node scripts/leg_fair_e2e.js`,
`node scripts/fetch_pm_check.js`, `node scripts/kalshi_group_e2e.js`, `node scripts/poly_adopt_e2e.js`,
`node scripts/kalshi_wife_check.js`, `node scripts/paper_check.js`: all pass. Not checked: the Kalshi and Polymarket tabs'
message in a browser (same rule as Compare's, read but not run), and real Kalshi.

## 2026-12-06 session (Novig's "Kevin Concepcion" is KC Concepcion)

(Max, 12-6: "Name not matching", with Novig's slip for K.C. Concepcion 4+ receptions + 40+ receiving yards at 2.42x
beside Compare's Kalshi row for the same two legs, Novig's column a dash.)

Novig's catalog calls him "Kevin Concepcion" (its app shows "K.C."); Kalshi and `nfl_correlations.json` say "KC
Concepcion". The names are matched on `novig.norm`, which makes "kevinconcepcion" and "kcconcepcion", so the Kalshi
NFL pass (`scan_kalshi.nfl_legs` → `novig.ladder`) found no Novig ladder for him: his legs carried no Novig ids
(`nv`), Novig's price for the slip was never asked, and Compare could not join the row to a Novig one. The Novig NFL
board had no game-log data for him either, so it had no rows of his.

- `novig.py` `ALIAS` (Novig's full name → the short one): adds `kevinconcepcion` → `kcconcepcion`. Two more found the
  same way, every open Novig NFL name checked against the game-log data: `kennethgainwell` → `kennygainwell`,
  `irvincharles` → `irvcharles`.
- `server.js` `nvNorm`: the same table (`NV_ALIAS`), so Compare's signatures and leg matching agree with the scripts.
  It held only Alexandre Sarr's alias before.

**Checked:** against Novig's live NFL catalog, `novig.ladder(markets, "KC Concepcion")` now finds "Kevin Concepcion"
(receptions 3.5, 4.5; receiving yards 35.5 to 51.5) and "Kenny Gainwell" finds "Kenneth Gainwell"; `nvNorm` gives
"kcconcepcion" for "K.C. Concepcion", "KC Concepcion" and "Kevin Concepcion". `python3 scripts/novig_gate_check.py`,
`novig_live_check.py`, `leg_fair_check.py`, `node scripts/leg_fair_check.js`, `leg_fair_e2e.js`,
`kalshi_group_check.js`, `kalshi_group_e2e.js`, `novig_live_server_check.js`: PASS.
**Not checked:** a Kalshi NFL pass on the server with the change (the slip should now show Novig's price after the
next pass or a Fetch PM). Irv Charles had no Novig receptions or yards open, so his alias is untried. Other leagues'
names were not swept.

## 2026-12-06 session (Kalshi "I bet" notes matched to the account each night; no 24 hours)
Max, 12-6: "I don't don't think we need the 24 hour rule. You shouldn't see them pending because they aren't
there. Every night, just pull all open/closed Kalshi bets and match them". This replaces the rule of the entry
below (24 hours, game over, settlements only).

- `server.js` `nvLedgerSettle(force, recon)`: with `recon`, every "I bet" note on a Kalshi board with no result
  (made over ten minutes ago, `NV_KUNBET_GRACE`, so a buy has time to show) is matched to the account, whenever
  its game is. The account's open positions are read first (`nvKposRead`), then its settlements since an hour
  before the oldest note. `nvKalshiUnbet` lets go a note that is on neither, by ticker or by legs.
- When: once a night, in the hour after 10:00 UTC (`NV_KRECON_HOUR`), for the owner and each member; and when
  Bet history's "read again" asks for the results (`?settle=1`). The half-hour reads only settle, as before.
- No note is let go when the positions could not be read, or the read is not a fresh one. The log line says how
  many notes were checked and how many went, or that the positions were not read.
- A Bet button buy is never let go. A let-go note is still remembered two weeks (`bet_unbet*.json`).
- `scripts/fixtures/kalshi_group_stub.py`: `STUB_POS`, the account's open positions as given.
- **Checked**: `node scripts/bet_books_e2e.js`, the part rewritten: of six Kalshi-card notes, three the account
  never had go (two from yesterday, one made an hour ago with its game to come), the one Kalshi settled stays and
  is won, the one held as an open position stays, the one made three minutes ago stays, and a note let go doesn't
  come back when sent again. `pikkit_sync_check.js`, `kalshi_group_e2e.js`, `kalshi_group_check.js`,
  `kalshi_wife_check.js`, `kalshi_owner_pool_check.js`, `poly_grade_check.js` pass.
- **Not checked**: against Kalshi itself; the nightly timer firing (only the forced read was run); a failed
  positions read keeping every note (read in the code, not run). A real Kalshi order noted with "I bet" that is
  still resting unfilled at the nightly match is let go: an unfilled order is not a position. A note of a bet on
  the Wife account is let go too: only the owner's account is read.

## 2026-12-06 session (Compare: a price over 3 hours old is not shown)

(Max, 12-6, Compare's NFL on the phone, George Kittle's card: "5+ REC · 51+ YDS" at Novig's +146 "8h ago" under a
slip priced 7 minutes ago, and two Kalshi slips "2h ago": "Old bets are hanging out")

A row leaves its board only when a pass runs to its end without pricing it. A pass that is stopped (Compare's Fetch
on another sport, Stop, a redeploy; an NFL Novig pass is about 50 minutes) takes nothing off. The old best rows are
asked first in a pass (`scan.py --first`), but one that is no longer a slip the pass builds is neither priced nor
missed, so it waits for a pass to end. Compare then kept showing its old price, with an EV worked out at this
minute's fair value.
- **`server.js`** (`/api/nba/best`, new `NV_BEST_OLD_H`): a book's price over 3 hours old is not given, and a slip
  left with no price is not listed. The answer says how many (`old`, `oldH`). `COMPARE_MAX_AGE_H` changes the 3.
  The boards are not changed: the row is still on its book's own tab, and a Fetch or a pass that prices it again
  brings it back to Compare.
- **`public/best.html`**: the status line says "N over 3h old not shown". With nothing else to list, the page says
  "Every price here is over 3 hours old. Press Fetch all".
- The two Kalshi slips at 2 hours are from the Kalshi NFL pass that ended at 13:31 UTC (the Railway log), the last
  one before the screenshot. They stay, in amber, as before.
- **Checked**: `node scripts/leg_fair_e2e.js` with two new cases (a Novig NFL slip priced 8 hours ago is not on
  Compare and is counted; one priced 2 hours ago is). Also passing: `leg_fair_check.js`, `leg_refresh_e2e.js`,
  `kalshi_group_e2e.js`, `kalshi_group_check.js`, `poly_adopt_e2e.js`, `fetch_pm_check.js`, `compare_line_cap_check.js`.
- **Not checked**: the live Compare tab; the page's new line in a browser. Why no Novig NFL pass took the 8-hour row
  off is not known for sure: Novig's passes are not in the server log. Not done: taking such rows off the boards.
## 2026-12-06 session ("I bet" notes on a Kalshi card the Kalshi account never had, let go after 24 hours)
Max, 12-6, of five Isaiah Joe "15+ points · 4+ assists" cards tagged Kalshi that sat at "no result yet" the morning
after the game: "Those were px plays", then "I don't see that bet in Kalshi. So yes". A note is the book of the
board it was pressed on. A Kalshi one only gets a result from the account's settlements, and the account never had
the combo, so it waited for good. The 12-5 let-go rule covered Novig and ProphetX notes only.

- `server.js` `nvKalshiUnbet` (run by `nvLedgerSettle` after each read of the settlements): an "I bet" note on a
  Kalshi board, made over 24 hours ago (`NV_UNBET_MS`), its game two hours or more behind it, with no result and
  no combo among the account's settlements, is let go from the ledger and the database. The log names each one.
  A Bet button buy is never let go. A note whose combo Kalshi did settle stays (it gets Kalshi's result, or
  "sold before it settled").
- `nvLedgerSettle`: a Kalshi note with no ticker and no legs to match by is now among the bets waiting, so it is
  let go too. It could never have been given a result.
- The ids let go are kept two weeks in `bet_unbet*.json` beside each ledger (`nvUnbetHas`, which also reads
  Pikkit's list), so the device sending the note again doesn't bring it back, and My bets doesn't show it. A
  member's file goes with them (`nvLbDrop`).
- **Checked**: `node scripts/bet_books_e2e.js`, new part: of four Kalshi-card notes, the two made 30 hours ago that
  the account never had go (one with a ticker, one with none), the one whose combo Kalshi settled stays and is
  won, the one made 20 hours ago stays, and a note let go doesn't come back when sent again. `pikkit_sync_check.js`,
  `kalshi_group_e2e.js`, `kalshi_group_check.js`, `kalshi_wife_check.js`, `poly_grade_check.js` pass.
- **Not checked**: against Kalshi itself, or the five notes on the live ledger (they go at the first settlements
  read after the deploy). Whether those five were "I bet" notes or Bet button buys was not seen in the logs: if
  they were buys, they stay. A real Kalshi bet noted with "I bet" whose combo Kalshi has not settled 24 hours
  after the note would be let go; the account's history brings it back once settled, without its fair value.

## 2026-12-06 session (the owner's Kalshi key out of the scans' pool)

(Max, 12-6: "Turn my scans off too. Just use the ones that have been added"; "For Kalshi")

The owner's Kalshi key was always in the pool. It now has the switch a member's key has.
- **`kalshiAccounts.js`** (`ownerPool`, `setOwnerPool`): kept in `kalshi_members.json` (`ownerPool`, on when not said).
- **`server.js`** (`nvOwnerPooled`, used by `nvPassAcct`, `nvPassAccts`, `nvTabState`, `nvPoolWeek` for Kalshi;
  `POST /api/kalshi/group/owner-pool { pool }`, owner only): off, the Kalshi passes (Fetch, Auto-scan) and the
  price-only asks (a row's refresh, Fetch all 4 books, rescans) run on the members' pooled keys alone, and the tab's
  line counts those keys. The owner's Bet, positions and results stay on the owner's key. While no member's key is in
  the pool the owner's is used after all, so the boards are never left with no key. Polymarket's pool is unchanged.
  With no member nothing changes.
- **`public/kalshi_group.html`** (`ownerPage`): the owner's row of the Members table has the "In pool" checkbox.
- It starts **on**, as before: untick it on the Group page to turn the owner's scans off.

**Checked:** `node scripts/kalshi_owner_pool_check.js` (new; a real `server.js` on the stand-in scripts with one
member: in the pool a Fetch ran on both keys; out of it the Fetch and the owner's row refresh ran on the member's key
alone, the owner's Bet on the owner's key; the switch outlived a restart; a member's press is refused; with the
member's key out too the owner's was used), `node scripts/kalshi_group_e2e.js`, `node scripts/kalshi_group_check.js`,
`node scripts/kalshi_wife_check.js`, `node scripts/bet_books_e2e.js`, `node scripts/fetch_pm_check.js`,
`node scripts/poly_adopt_e2e.js`, `python3 scripts/kalshi_shard_check.py`: all pass.
**Not checked:** the Group page's checkbox in a browser; the live server with the five real keys.

## 2026-12-06 session (Wife button: Kalshi bets on a second account)

(Max, 12-6: "my wife wants me to set up her on the scanner too so we are going to add that. I want access to both so
maybe a button that says Wife at the top and a toggle it on and then can place a bet that way. Just Kalshi. I don't
want to ever scan with it"; then "I don't care about results or positions for hers")

The owner's second Kalshi account. Its key is used by one thing: a Bet press with the Wife button on.
- **Setup:** `KALSHI_WIFE_KEY_ID` and `KALSHI_WIFE_PRIVATE_KEY` on the server (her own Kalshi API key).
  `KALSHI_WIFE_NAME` changes the button's word (default "Wife"). With these unset there is no button and nothing changes.
- **`kalshiAccounts.js`** (`create`: `alt`, `isAlt`, `env`, `betOff`, `setBetOff`, `nameOf`, `keyWhy`): the account is
  `KA.alt` (`id: 'spouse'`). It is no member: no passcode, no vault, not in `pool`/`pick`/`pickAll`, and `count()` is
  unchanged, so a server with no group still behaves as one with no group. Its `env` carries her Kalshi key and no
  Polymarket key. A bet seen on the No side turns her button off, kept under `alt` in `kalshi_members.json`. Her key
  can't also be joined as a member's.
- **`server.js`**: `POST /api/nba/kalshi-bet` with `X-Kalshi-As: spouse` from the owner's passcode buys on her key
  (anyone else, a wrong name, or no second account: 403, nothing bought). Her buy is kept in no ledger and no Open
  bets row, and no positions, settlements or history are ever read for her. `POST /api/nba/poly-bet` refuses a press
  that carries the header (409). `GET /api/nba/kalshi-alt` gives the owner her name for the button. No other route
  reads the header, so every pass, refresh, Fetch PM and Auto-scan stays on the owner's (or the pool's) keys.
- **`public/utils/kalshialt.js`** (new), **`public/nba_scan.html`**, **`public/best.html`** (Compare): the **Wife**
  button in the header, shown only to the owner. On, it is red and says where bets go; a Kalshi Bet button reads
  "Wife: Bet $250" and stakes the slip's whole QK $ (what is on the player on Max's account is not taken off), or
  the typed stake. Her buy is not noted in My bets and does not count against Max's stake on the player. A Polymarket
  Bet with it on is refused on the page. It is off again at every load of the page.
- Not built, on purpose: her positions, results, My bets, Bet history. The page can't tell what she already holds, so
  pressing twice bets twice.

**Checked:** `node scripts/kalshi_wife_check.js` (new; a real `server.js` on the stand-in scripts: her key ran the one
bet and nothing else, the Fetch, refresh, positions and review ran on the owner's key, no ledger entry or file of
hers, Polymarket refuses, no button without the variables), `node scripts/kalshi_group_e2e.js`,
`node scripts/kalshi_group_check.js`, `node scripts/bet_books_e2e.js`, `node scripts/fetch_pm_check.js`,
`node scripts/poly_adopt_e2e.js`: all pass. The Kalshi tab in Chromium on the stand-in server: the button shows,
toggles, and the Bet buttons read "Wife: Bet $250".
**Not checked:** a real bet on her real Kalshi account. Compare's Bet button label with it on (the stand-in gave
Compare no rows; the button itself showed and toggled there).

## 2026-12-06 session (ProphetX passes in the log)

(Max, 12-6: "Juts seems like prophetX isn't getting any plays")

Nothing in the server's log said whether a ProphetX pass ran, priced anything, or was turned away. Kalshi's and
Polymarket's passes each leave a `[kalshi] pass` line; ProphetX's left none, and a pass that ended on ProphetX's
refusal kept its error on the board only. Run here, `scan_prophetx.py --league nflline --max 8` priced 8 of 8 slips in
14 s, two of them +EV, so the script and ProphetX's prices work. The server's Fetch PM lines show ProphetX answering it
"refused" (403/429) at times; a pass refused four times in a row ends with nothing priced.
- **`server.js`** (`startNovigScan`'s `end`): a ProphetX board's pass is logged as `[prophetx] pass {league, auto,
  total, priced, plus, seconds, why, error | stopped}`: the slips it priced, how many at +EV, the four commonest reasons
  a slip got no price, and the error it ended on. Nothing else about a pass changes.
- **`scripts/fixtures/kalshi_group_stub.py`**: with `STUB_PXFAIL`, a ProphetX pass that starts and then exits on
  ProphetX's refusal.

Checked: new `node scripts/px_pass_log_check.js` (ALL PX PASS LOG CHECKS PASS: a ProphetX NFL Fetch is logged with its
board, 1 priced, 1 +EV, its one miss's reason counted, no error; a pass ProphetX turned away is logged with 0 priced and
its error; no key in the log; no Kalshi line for it). Also passing: `kalshi_group_e2e.js`, `fetch_pm_check.js`,
`poly_adopt_e2e.js`, `leg_refresh_e2e.js`.
Not checked: why the live boards have no plays. That is what the new line is for; the next passes will say.

## 2026-12-06 session (Fetch PM's ProphetX NFL asks: the game id sent as a number)

(Max, 12-6, a Kalshi Cousins 34+ PASS ATT · CAR +6.5 slip with ProphetX a dash: "Why do none of these have PX??")

Two reasons, one a bug:
- **Never asked.** A Kalshi pass asks Novig for each slip beside its own price, not ProphetX. ProphetX's price for a
  Kalshi slip comes only from Fetch PM, or from the ProphetX NFL board (Fetch only) when it built the same slip. The
  Cousins slips had neither: the panel's dash with no time under it is "not asked yet". Unchanged.
- **Asked, always a 400.** Every NFL slip Fetch PM built for ProphetX tonight came back "won't combine these legs (400:
  invalid_params)": Diggs, Waddle, Coleman, any mix of props and game lines. ProphetX's NFL readers (`px_nfl_props`,
  `px_nfl_games`, the NHL ones) keep each row's event id as text (`str(eid)`). The boards turn it back
  (`nfl_candidates`: `int(c["event"])`); `scan_books.on_prophetx` handed the text on, and ProphetX refuses a text
  `sportEventId`. NBA was fine: `px_lines` keeps it as a number. Now `scan_prophetx.ask` sends a numeric id as a
  number, whoever built the slip. ProphetX's NBA, NFL and NHL boards send what they did before.

Checked: new `python3 scripts/px_event_check.py` (ALL PX EVENT CHECKS PASS: the Cousins slip read through Fetch PM's
ProphetX path, its attempts Over and CAR's side of the spread on their own quote lines, the id sent as a number and
priced; a number unchanged). Without the fix the same check ends in the log's own words, "won't combine these legs
(400: ... invalid_params ...)". Also passing: `books_busy_check.py`, `leg_fair_check.py`, `py_compile`.
Not checked: ProphetX's live answer. That the text id is what it refused is read off the code and the log (every NFL
lookup a 400, every NBA one and every board's ask priced), not off a request from here. The next Fetch PM on an NFL
slip will tell.
## 2026-12-06 session (Compare's three-leg slips: priced again at their pair r's when a leg moves, not at the old lift)

(Max, 12-6, Isaiah Likely 5+ REC · 50+ YDS · 1+ TD on Compare at fair +362, Kalshi +466 at +22.3%: "Can we check FV.
Looks high", then "We can't have problems like this")

Since 12-5 Compare prices every leg again each minute and moves the slip's joint with it (`legFair.moveJoint`). Two
legs: the r that gave the joint, at the new legs. Three legs: the joint scaled by the product of the legs' move, which
keeps the slip's old lift. Lift is not fixed: it falls as a leg gets more likely. Likely's legs shortened after the
pass (TD to +259); the slip kept the lift it had at the longer prices, about 2.8x the legs' product, where his r's
(rec-yds 0.868, rec-TD 0.427, yds-TD 0.410) give 2.35x at -121, -103, +259. Fair +362 should have been +449: EV at
Kalshi's 5.66x about +3%, not +22%; DK's +425 and Fanatics' +435 below zero. The Bet button sizes off the same
repriced row (`nvBetRow`), so it staked on the high number too. The Python refresh (`scan.refair`, `scan_kalshi`'s,
`scan_polymarket`'s) already built a three-leg row again from its `rs`; only legFair.js cut the corner. A three-leg
slip whose legs lengthened read low the same way. Two-leg slips were right.

The model itself checks out on this slip: P(TD | 5+ rec and 50+ yds) is 0.41 at his r's; every TE game in
`nfl_correlations.json` with 5+ catches and 50+ yards (331, 2024-2026) had a TD 40% of the time.

- **`legFair.triJoint`, `legFair.triSafe`**: `price.tri_joint` and `scan.tri_safe` in JS (r's shrunk together until
  possible, never above the tightest pair's joint), kept by legs and r's (up to 5,000).
- **`legFair.moveJoint`**: three legs with `rs`, not forced, not a double-double (`kind: dd`, a different model):
  `triSafe(new legs) x row.j / triSafe(old legs)`. Any cut the row carried over the three-way joint (`tri_fix`, a
  stackline's 0.95) is kept as it was. Anything else moves with its legs, as before.
- **`scripts/leg_fair_check.js`** 6b: Likely's case. Priced at older legs, refreshed to -121, -103, +259: +449 (the
  old rule gave about +366); `triJoint` and `triSafe` against `price.py` / `scan.py`'s numbers; a stackline's cut kept;
  a double-double moved as before.

Checked: `triSafe` matches `scan.tri_safe` to 1e-8 on Likely's legs; `triJoint` matches `price.tri_joint` to 1e-8;
a 2-million-draw simulation gives 0.1817 for his slip against 0.1823. About 1.5 ms a slip, kept after the first ask.
`leg_fair_check.js` (44 checks), `leg_fair_e2e.js`, `leg_fair_check.py`, `leg_refresh_e2e.js`,
`leg_refresh_check.py`: pass.
Not checked: the slip's leg prices when the Kalshi pass priced it. The +362 was reproduced from assumed older legs
(0.50, 0.45, 0.22), not the board's own. Not checked on the live server. Bets made since 12-5 on three-leg Compare
slips whose legs had moved were sized off the old number; they have not been listed.

## 2026-12-06 session (every Kalshi pass's two minutes before its first ask: 234 s to 82 s here)

(Max, 12-6: told every key's pass spent ~129 s before asking a slip, "Look now")

The first passes after the speed split (01:06 to 01:09 UTC): Max's key 159 s with 30 s asking, Kshock's 161 s with
32, Gordon's 321 with 192, Jimmy's 352 with 223. Every part spent about 129 s building the slate before its first
ask. A dry run here (`scan_kalshi.py --league nbaall --dry`, profiled) took 234 s, 171 s of it CPU:
- `sgp.nppf` solved the normal quantile by 100 halvings, each an `ncdf`: 765,000 calls and 81 million `ncdf`s,
  about 66 s, under `price.tri_joint` (three-leg slips) and `price.dd_exact` (double-doubles).
- `sgp.joint`'s Simpson loop: 44 s.
- `game_lines._firm` read Polymarket's game-line books one at a time as each NBA Team leg was priced: 570 reads, 52 s.
All five key passes build the whole slate, then each keeps its share.

- **`sgp.nppf`** (`.claude/skills/nba-ast-pts-sgp/sgp.py`): `statistics.NormalDist().inv_cdf`, held to [-10, 10].
  At p of 0 or 1, or not a number, it keeps the old halvings (`_nppf_halved`; p of 1 gave 8.29, not 10).
- **`sgp.joint`**: the same sum with the terms that don't change along rho taken out of the loop (`_W`, Simpson's
  weights).
- **`game_lines._firm_all`** (called by `exchanges`): every Polymarket row `_one` would read is read now,
  `FIRM_WORKERS` (8) at once, and kept on the row as `_firm` keeps it.

Checked: 20,000 random `joint(r, a, b)` against the old code: within 2.2e-16. 20,000 `nppf` (tails and edges included):
within 1.2e-8, the old halvings being the less exact in the far tails; 0, 1, -1, 2 and NaN give the old answers. The
same dry run: 81.6 s (61 s CPU), 600 slips both times. `joint` alone runs 2.5x as fast. `leg_fair_check.py`,
`leg_fair_check.js`, `leg_fair_e2e.js`, `line_key_check.py`, `line_key_check.js`, `leg_refresh_check.py`,
`kalshi_shard_check.py`, `poly_week_check.py`, `nba_ev_formula_check.js`, `py_compile`: pass.
`nba_dk_match_tests.py` was not run (no `curl_cffi` here).
Not checked: the server's own timing. Its parts ran 129 s against this container's 234 s, so expect about 40 to 50 s
there. Eight Polymarket reads at once from each of five parts may meet the gateway's per-IP limit; `call` waits out
a 429, so that would slow it, not drop a book. The parts still each build the whole slate, which they could share.

## 2026-12-06 session (Polymarket while paused: a combo that exists is no longer taken for a new one)

(Max, 12-6, a Polymarket tab with "No price for 89 of 145 asked: 85 × a new combo: the scans make none": "Poly seems to
be scanning nothing"; then "Poly can still run combos if has built. It seems to have completely stop. Invest all of
this and push")

What the log said: the Polymarket NBA passes before the pause asked about 266 slips each and priced about 166, in
about 1,500 s. The first one paused (00:51) asked 145 and priced 56. 85 of its 89 misses were "a new combo". Polymarket
allows one combo-or-quote create a second for the whole server (per IP, its rate-limits page), so 429s on making a
combo are common. That's why the pass took 1,500 s; `call` waited them out. While paused, a scan asked a combo with
no record of it (`known()`, begun 12-6 00:34, so most slips) once with no waits, and took any 429 as the week's
limit. A combo that exists but met the once-a-second limit was dropped as new.

- **`scan_polymarket.ask`**: paused, a scan asks a combo it has no record of up to `PAUSED_TRIES` (3) times,
  `PAUSED_GAP_S` (1.5 s) apart, each in its turn (`_pace`). It's `PAUSED` only when every try is a 429. A combo
  that comes back is priced and recorded (`remember`), so later passes ask it as known.
- **`turned()` / `turn_away()`**, `polymarket_turned[.<account>].json`: a combo called new that way isn't asked
  again for `TURNED_S` (an hour), so the next passes don't spend the shared second on it. After the hour it's
  asked again.
- Fetch PM, Bet and the unpaused path are unchanged.

Checked: `python3 scripts/poly_week_check.py` (ALL POLY WEEK CHECKS PASS; changed: paused, a new combo is asked 3 times
before it's turned away; new: not asked again within the hour, asked again after it; a combo that answers 429 then 200
is found and recorded, not called new). Also passing: `books_busy_check.py`, `scan_hold_check.py`,
`kalshi_shard_check.py`, `fetch_pm_check.js`, `poly_adopt_e2e.js`, `kalshi_group_e2e.js`, `py_compile`. After the
00:54 deploy the log shows Polymarket passes running again (CFB, 11 of 13 priced at 00:55).
Not checked: the real passes. Whether three tries 1.5 s apart are enough to get past the per-second limit while
Fetch PMs share it is a guess. The 429 Polymarket gives past the week's limit may have different wording ("The server
was unable to process your request" against the docs' "Too Many Requests"), which could tell the two apart at the
first answer. That wasn't confirmed, so it isn't used.

## 2026-12-06 session (Kalshi group passes: games split by each key's speed, not evenly by slips)

(Max, 12-6, 6:44 PM, a screenshot of Compare at Kalshi 564/582 and Novig 93/252: "Can we check scans? Seems slow")

What the server log said (every `[kalshi] pass` line from 18:30 to 00:45 UTC, 12-5 to 12-6):
- A Kalshi NBA pass took about 9 minutes, every time, and NFL about 6. Each one waited on its slowest key.
- The keys don't ask at the same speed. Max's key and Kshock's waited 0 to 80 s on 429s in a pass and asked about a
  slip a second. Ninja's, Jimmy's and Gordon's waited 1,500 to 7,700 s (20 workers' waits added up), with a 429 on
  nearly every slip, and asked one every 2.5 s. Kalshi charges their RFQs 100 tokens against a bucket of 100 a second.
- The split was even by slips, biggest game first to the lowest part number. So part 1 (Ninja) got the 212-slip game
  and part 2 (Jimmy) the next, about 205 each, while Max's and Kshock's keys had 60 to 130 and were done in 2 to 3
  minutes. On one pass alone, Max's key asked 308 slips in 315 s.
- Polymarket NBA (one key): 266 slips in about 1,500 s before the pause. After the pause (00:51) it asked 145 and
  priced 56; the other 89 needed a new combo, which the pause holds back until Monday 00:00 UTC (last session).
- Six deploys between 23:53 and 00:34 each restarted every pass. The screenshot was 10 minutes after the last one.

- **`scan_kalshi.py`**: `shard_speed_note(n, seconds)` keeps how many slips a second the key asked
  (`kalshi_speed[.<account>].json` beside the boards; `polymarket_speed…` for Polymarket's). It is averaged with the
  last note, not noted for a pass under `SPEED_MIN` (30) slips, and not used after `SPEED_DAYS` (3). `shard_take`
  writes each part's speed with its games (`{"games", "speed"}`). Each game, biggest first, goes to the part that
  would be done with it soonest at its own speed. So the biggest game goes to the fastest key. A key with no note
  counts as the middle of the others, held within 5x of it. With no notes at all, the split is as before. The
  asking loop is timed (`t_ask` to the end of `pool.map`, not the second go at combos or the Novig tail), and
  `done` carries `ask_seconds`.
- **`scan_polymarket.py`**: the same note after its asks, and `ask_seconds` in `done`.
- **`server.js`** (`startKalshiGroup`): a part's `[kalshi] pass` log line has its own `limits` (`P.limits`), not the
  last `limits` any part sent (`NV_KLIMIT`, which made every key's line show the same costs). It also logs `ask_seconds`.
  `NV_KLIMIT` is set as before.

Expected: once each key has a note (its first pass after the deploy), an NBA pass with 12-5's keys should take about
4 to 5 minutes instead of 9. The biggest game is one key's, so it can't go below that game's time on Max's key.

Checked: `python3 scripts/kalshi_shard_check.py` (ALL SHARD CHECKS PASS; new: with speeds 0.4, 0.4, 1.0 every game
is still asked once, the biggest goes to the fast key, it takes 43 of 78 slips against 18 and 17, the parts finish
within 45 s of each other where an even split's slow parts took 65; one key noted alone still splits evenly; a
10-slip pass is not noted, 1.0 then 0.4 averages to 0.7, a 4-day-old note is not used, the owner's file is
`kalshi_speed.json`). Also passing: `kalshi_group_e2e.js`, `kalshi_group_check.js`, `poly_adopt_e2e.js`,
`fetch_pm_check.js`, `scan_hold_check.py`, `poly_week_check.py`, `books_busy_check.py`, `py_compile`.
Not checked: the real passes. The speeds and the 4 to 5 minutes are from 12-5's logs, not a pass run here. Why the
cost-100 keys get a 429 on nearly every slip when the pacer (`_turn`) should space them is not looked into. Novig's
and ProphetX's passes log no line, so how long they take wasn't measured.

## 2026-12-06 session (Polymarket's week of new combos: counted from Monday, paused when used, 200 kept for Fetch PM)

(Max, 12-6, after Polymarket still said "busy" on Jonah Coleman's NFL slip with the scans paused, and the Scanner tab
showed "Combo creations (7d) 2,051 / 3,000": "I think we started counting after scans already"; then his own Polymarket
app's "Quote failed" on a new two-leg combo, Coleman 3+ REC and Dulcich 3+ REC: "That's for sure it"; asked whether it
is 1,000 or 3,000: "Let's stick to 3,000. Go ahead and change the count to 3,000 and add a pause on all new combos",
the pause "Auto: until Monday reset")

The server log for the held Fetch PM (00:05): `polymarket = Polymarket was busy (too many requests)`, a 429 on making
the combo that lasted the whole ~45 s of asks, while the passes were paused. Slips whose combo already existed kept
pricing (Bijan Robinson's at 5.08x a minute earlier). Polymarket allows a set number of **new** combos a week, reset
Monday 00:00 UTC; asking for one that exists costs none. Its docs disagree on the number (the Combos overview pages say
3,000, the Create Combo page 1,000); Max: 3,000. The passes had used the week, so a new combo was refused to Fetch PM
and to Max's own bets in the app.

- **`scan_polymarket.py`**:
  - `CAP` 3,000, `week_start()` (Monday 00:00 UTC), `week_made()` (this week's from `polymarket_created.json`).
  - `known()` / `remember()`: a new record, `polymarket_combos[.<account>].json`, of every combo Polymarket gave this
    account by its legs (`leg_key`), kept 8 days.
  - `kept_back()`: an Auto-scan pass (`NV_POLY_ROOM`) asks no slip whose combo would be new once the week's made reach
    `NV_POLY_CAP - NV_POLY_ROOM` (2,800); a slip whose combo it has had is still asked. It holds nothing back until the
    record has seen a whole week (`since` before Monday), so this week the passes run as before.
  - **The pause** (`pause()`, `paused()`, `polymarket_paused[.<account>].json`): a 429 on making a combo this account has
    never had is `WEEK_FULL` ("the week's new combos look used up. They come back Monday 00:00 UTC"), and it pauses new
    combos for every Polymarket scan (`NV_POLY_PASS`) until next Monday 00:00 UTC. A paused scan still asks each slip's
    combo once, with no waits (`call(..., patient=False)`): one that exists comes back and is priced; a new one is turned
    away at once (`PAUSED`), instead of `call`'s ~36 s of waits on every new slip. Fetch PM and Bet are not paused.
- **`scan_books.py`** (Fetch PM): `WEEK_FULL` is shown at once (soft, marked again), not asked twice more. It also
  starts the pause.
- **`server.js`**: `NV_COMBO_CAP.polymarket` 3,000 (`POLY_COMBO_CAP` sets another), now counted from Monday 00:00 UTC
  (`nvPolyWeek`; `nvCreated`, `kalshiAccounts.createdByAccount(..., since)`), not 7 days back. `nvCycleHeld` no longer
  stops Polymarket's Auto-scan near the cap: its pass runs (on the key with the most left, or any key) with
  `NV_POLY_ROOM` (200) and `NV_POLY_CAP`. Every Polymarket pass is given `NV_POLY_PASS` (`startKalshiGroup`).
  `nvPolyPaused()`: the Scanner tab's `paused`. Kalshi is unchanged.
- **Pages**: "Combo creations (since Mon)" for Polymarket (`scanner.html`, the tab header in `nba_scan.html`), and
  "new combos paused till Mon 6:00 PM" on the Scanner tab while paused; the books panel says "week's new combos used"
  and Compare's cell "week's limit" for that answer, in place of "busy"; the Polymarket tab's note says so.
- **ProphetX** (the same press got past ProphetX's 429 with the scans paused, then "won't combine these legs" while its app
  quoted the slip at 3.52x): `scan_prophetx.ask` keeps a no-price answer's status and words (`_SAID`, apart from `_LAST`,
  which a pass's "refusing" error reads), and Fetch PM's reason names a 400's words, so the next log says why.

Checked: new `python3 scripts/poly_week_check.py` (ALL POLY WEEK CHECKS PASS: Monday's start; this week's made only; a
record begun mid-week holds nothing back; at the room a new combo is held back and not one it has had; no
`NV_POLY_ROOM`, nothing held; held back before any call; CAP 3,000; a 429 on a new combo is the week's limit and pauses
the scans until next Monday 00:00 UTC, ending then; on one it has had it is busy; paused, a scan's new combo is asked
once with no waits and turned away, one that exists still comes back; Fetch PM is not paused; a combo given is
remembered; Fetch PM shows the limit after one ask; ProphetX's 400 words in the reason). `books_busy_check.py` caught
a price being taken for the limit (an empty reason): fixed. `node scripts/kalshi_group_e2e.js`: a Fetch's Polymarket
pass is given no room, Auto-scan's is given 200 and `NV_POLY_PASS`, the cap shown is 3,000 a key, no pause shown with
none written. The stub logs each run's `room` and `pass`. Also passing: `books_busy_check.py`, `scan_hold_check.py`, `fetch_pm_check.js`, `kalshi_group_check.js`, `kalshi_shard_check.py`, `poly_adopt_e2e.js`, `bet_books_e2e.js`, `paper_check.js`, `poly_live_check.py`, `leg_fair_check.py`, `leg_refresh_e2e.js`, `poly_history_check.py`, `poly_grade_check.js`, `novig_gate_check.py`, `py_compile`.
Not checked: that Polymarket answers a 429 on every new combo past the week's allowance, and nothing else with it (the
pause trusts that a 429 lasting through `call`'s waits on a combo never had is the limit); this week's real count (the
counter began after the passes had made some); the pages' new words in a browser; ProphetX's 400 on Coleman's slip.

## 2026-12-06 session (Polymarket's feed: several connections, at most 10 subscriptions on each)

(Max, 12-6: "Yes", to "Polymarket allows only 10 subscriptions per connection, so the feed needs about 5
connections ... Want me to finish it?") The deploy with the filter watched ~4,600 markets in 47 subscriptions on one
connection. Polymarket turned the 11th away ("max subscriptions per connection reached"; not in its docs), the feed
halved each refused subscription and asked again, and the connection dropped every 30-80 s.

- `poly_live.py` is split in two. `Feed` keeps the market list, the books, the files and the listing thread. `Conn`
  is one websocket: its own reader, Pings, reconnects with backoff, and its own subscriptions. Its log lines read
  `poly_live[n]: ...`.
- `Feed.assign` gives every watched market to one connection. A connection keeps what it has that is still watched.
  New markets go where there is room (10 subscriptions x 100). A new connection is opened for the rest, up to
  `POLY_LIVE_MAX_CONNS` (10). A connection left with nothing is closed. It runs after each listing that changed.
- `POLY_LIVE_CONN_SUBS` (10) is the subscriptions a connection may hold. `Conn.sync` never asks for more. With no room
  for new markets it makes its subscriptions again, packed.
- `Conn.refused`: "max subscriptions" is not halved any more. The connection's cap drops to what it holds, and the
  markets go back to the feed for another connection (`give_back`). That connection takes no new markets until it
  reconnects, so they are not handed straight back. Any other refusal is still halved down to the one market, if
  the connection has room for the two halves; else the markets go back the same way.
- A refused market is asked for again after `BAD_S` (10 min). The split had lost that; the main loop now does it.
- A connection that goes down takes its markets' books out of the file (`drop_books`). The feed stays live while
  any connection is up. Its why then says "k of n connections not up: ...". It is down only when all of them are.
- `polymarket_live.json` adds `conns` (each connection's state). `subs` is the total over the connections. `beat`
  is the latest heartbeat on any connection.
- `scripts/fixtures/fake_polymarket.py` (committed earlier) turns the 11th subscription on a connection away, as
  Polymarket does. `max_subs` sets the number.
- `scripts/poly_live_check.py` part 10 uses a fake that takes 2 a connection. Told so (`POLY_LIVE_CONN_SUBS=2`): every
  book, over 9 connections, none turned away. Not told: every book, over 5 connections, 7 turned away and then none.
  Both runs stay up.
  - With a cap of 2, finding the one bad market opens a connection at each halving. That is why the first run
    needs 9.
  - At Polymarket's 10, a halving fits in one connection.

**Checked:**
- `python3 scripts/poly_live_check.py` (all parts, the new 10 included);
- `python3 scripts/leg_refresh_check.py`, `node scripts/leg_refresh_e2e.js`;
- `python3 scripts/leg_fair_check.py`, `node scripts/leg_fair_e2e.js`;
- `python3 scripts/kalshi_live_check.py`;
- py_compile over every script.

**Not checked:** Polymarket itself. Whether its limit of 10 is per connection or per key (if per key, more
connections won't help, and the log will say "max subscriptions" again on the second connection). Read the
Railway log after this deploys: each `poly_live[n]: live, ...` line, and no "turned away".

## 2026-12-06 session (Polymarket's feed: no resubscribing on a relist; the log says what a connection sent)

(Max, 12-6: "Okay. Check".) On the deploy with the filter the connection held 119 s and 122 s, then: a relist dropped
723 markets, the feed unsubscribed nearly every subscription that held one and asked for the rest again (~90
messages), and Polymarket closed the connection a minute later; the next one lasted 11 s. The request ids were past
1,280 in five minutes. No refusal was logged, but `refused` only logs one that comes down to a single market.

- `poly_live.Feed.sync`: a subscription some of whose markets are no longer watched is left as it is (`apply` already
  ignores those markets); only one with none left is unsubscribed. A new connection subscribes only what is watched.
- `refused` logs the first three refusals a connection gets, in Polymarket's words; the line for a closed connection
  says how many subscribe requests it sent and how many were turned away.
- `{"requestId", "unsubscribed": true}`, Polymarket's answer to an unsubscribe, is no longer logged as unexpected.
- Fetch PM's Polymarket "busy" on Coleman's slip is not the feed: the combo POST was refused for over a minute with
  the scans held. The Fetch PM session's finding (Polymarket's weekly cap on new combos: 3,000 on its combos page,
  1,000 on its create-combo page) fits; that fix is in that session.

**Checked:** `python3 scripts/poly_live_check.py` (part 7 now: the new market subscribed, no unsubscribe for a
dropped one, its book not served): PASS. **Not checked:** whether the connection now stays up (the next "connection
closed" line will say what was sent and refused).

## 2026-12-06 session (Polymarket's feed watches only the markets a fair value uses)

(Max, 12-6: "Could we use Novig and Kalshi to help select markets we need??") The feed watched every Polymarket
market of the types the scanners read: 12,500 on 12-5, in 126 subscriptions, and the connection was closed every
45-95 s. A Polymarket book only counts in a leg's fair value beside Novig's or Kalshi's on the same player, stat and
line (`scan.two_books`), and a game line only for a leg on a board (`leg_refresh`, by its slug).

- `poly_live.wanted(dir)` reads what is already on disk: Novig's feed's market file (`novig_live.json` names it),
  Kalshi's feed's index (`kalshi_live.json` names it) and the boards' legs (`leg_watch.json`). No call to anyone.
- `poly_live.listing(..., want=)` keeps a prop only where Novig or Kalshi has the same player, stat and line, or a
  board holds it; a game line only where a board holds it; and doesn't list a college league (CBB, CFB: game lines
  only) unless a board holds one of its Polymarket legs. The index holds only what is watched.
- With neither the Novig nor the Kalshi file, every prop is watched; with no `leg_watch.json`, every game line: as
  before. `POLY_LIVE_ALL=1` watches everything.
- On 12-6's real lists (read from here: Polymarket's, Novig's and Kalshi's): 3,780 markets, NBA 1,518 and NFL 2,262,
  down from 12,500 (38 subscriptions, not 126). Novig has 1,266 of Polymarket's 1,902 NBA prop lines and Kalshi
  1,094; NFL 2,015 and 2,108 of 2,617.
- College lines (Max: "Why not college lines??"): college fair value is Novig's book alone on every board, a rule
  older than the feeds, so Polymarket's college lines never move one. A Polymarket college slip's own legs are on a
  board and stay watched.

**Checked:** `python3 scripts/poly_live_check.py` (new part 9: no files, every market; Novig's line, Kalshi's line and
the boards' legs and nothing else; a college league not listed; the index; `POLY_LIVE_ALL`), `leg_refresh_check.py`,
`leg_fair_check.py`, `node scripts/leg_refresh_e2e.js`: all PASS. The filter run on the real lists, as above.
**Not checked:** whether the smaller feed stays connected on Railway (the next deploy's "up N s" lines will say).

## 2026-12-05 session (Polymarket's feed: its game list no longer crowds Fetch PM)

(Max, 12-5, from the Fetch PM session: "It's a web socket though". The prices come over the websocket and cost
nothing; the list of markets to watch does not. `poly_live.py` read every game again every two minutes, four at a
time, one REST call a game: ~150 calls in a burst near Polymarket's whole 25 a second, which Polymarket counts by
address, the address Fetch PM and the Polymarket scan ask from.)

- `scan_polymarket.events` takes `workers` and `gap` (the scanners keep 4 and 0). `poly_live.listing` reads one game
  at a time, a quarter second apart (`POLY_LIVE_LIST_GAP_S`): at most 4 calls a second.
- `poly_live.Feed.lister`: after the first listing, the games are read in a thread of their own; the main loop takes
  the answer when it comes (`relist(got)`), so the websocket never waits on the slower read.
- server.js `bookLiveStart` gives Polymarket's feed `NV_HOLD_FILE`: its listing waits while a Fetch PM runs, as the
  passes do (hold.py). The websocket doesn't wait. Kalshi's feed is not held: its listing is Kalshi's read budget,
  not what a Fetch PM spends.
- The last deploy's logs: Kalshi's feed is live ("live, 11136 markets subscribed"). Polymarket's still closes every
  45-95 s ("up 46 s, 1942 messages, no heartbeat"): Polymarket sent no JSON heartbeat at all, so answering one is not
  the cure. It opens again in 10-30 s; while it is down the readers use Polymarket's REST read, as before. Not fixed.

**Checked:** `py_compile`, `node -c server.js`, `poly_live_check.py`, `scan_hold_check.py`, `books_busy_check.py`,
`fetch_pm_check.js`, `leg_fair_check.py`, `leg_refresh_check.py`, `leg_refresh_e2e.js`, `leg_fair_e2e.js`,
`kalshi_group_e2e.js`, `poly_adopt_e2e.js`, `kalshi_shard_check.py`: all PASS. **Not checked:** that Fetch PM's 429s
stop on the live server (the next Fetch PM's log will say); why Polymarket closes the feed's connection.

## 2026-12-05 session (Live books: the first deploy's logs)

(Max, 12-5: "Yes. Merge.") The first run on Railway: all three feeds started; Polymarket's listed 12,324 markets.
Two things in the logs:

- **Polymarket's connection closed about every 95 s** ("connection closed", 23:46:52 and 23:48:33), each time
  opened again. Polymarket's WebSocket overview says "Clients should respond to heartbeats or implement their own
  keep-alive"; the feed only sent Pings. `poly_live.py` `reader` now answers each `{"heartbeat": {}}` with one
  (`POLY_LIVE_ECHO=0` turns it off; if Polymarket calls the answer an error, it stops answering and says so).
  When a connection ends the log now says how long it was up, how many messages came and when the last heartbeat
  was. The feed file is written at most twice a second (it was up to four times: 12,000 markets a write).
- **Kalshi's first subscribe had no reply** (23:46:06). Its retry 5 s later was quiet. The first listing (46 series,
  ~15 s) ran with the socket open and idle; `kalshi_live.py` `session` now lists before it connects. A request stops
  waiting when the reader has ended, and the error names why the reader ended.
- Both feeds now log one line when a connection is up ("live, N markets ..."), so the logs show they work.
- The Novig feed's "RATE_LIMIT_EXCEEDED" lines were there on the deploy before this work too: not from it.

**Checked:** `python3 scripts/kalshi_live_check.py`, `poly_live_check.py`, `leg_refresh_check.py`,
`novig_live_check.py`: all PASS. **Not checked:** whether answering heartbeats is what keeps Polymarket's connection
open. The next deploy's logs will say ("up N s").
## 2026-12-05 session (the scans make way for a pressed Fetch PM)

(Max, 12-5: "When a fetch pm is pressed, can all the other scans pause for 5 seconds then fetch")

The Fetch PMs turned away earlier today (Polymarket's 429, ProphetX's refusal) came while Auto-scan's passes were asking
the same books on the same keys from the same address. Now a pressed Fetch PM holds the passes first.

- **`server.js` `nvHold`, `NV_HOLD_FILE`, `NV_HOLD_MS`**: Fetch PM's button (`/api/nba/books-fetch` → `nvBooksFetch(...,
  hold)`) writes a time into a file in the temp dir (`nv_scan_hold_<pid>`), waits `NV_HOLD_MS` (5 s; the variable sets
  it), then starts the slip's ↻ and the other books, as before. When it ends (`finish`), the file is taken away and the
  passes go on from where they were. The time in the file is 150 s ahead (`NV_HOLD_MAX_MS`), so a server that stops
  mid-fetch holds no pass longer than that; a file left over is removed at boot.
- **`hold.py`** (new) `wait()`: waits while that file's time is ahead, checking every half second. Called at the start
  of every request a pass makes to a book: `scan_kalshi._call`, `scan_polymarket.call`, `scan_prophetx._http`, and
  `novig.gate` (before it takes the quote bucket's lock, never inside it). A request already under way finishes; the
  pass's next one waits.
- Only the passes wait: the file's name is given only where a pass starts (the two `NV_QUOTES: '1'` spawns). The Fetch
  PM's own scripts, a Bet, a ↻, My bets, Compare's rescans, and everything else are not given it and never wait.
- Compare's rescans (one slip after another) don't hold the passes; only the button does. The minute's leg refresh
  (`leg_refresh.py`, new today) isn't held either: it reads Kalshi and Polymarket off their feeds, not the request
  endpoints that turned the Fetch PM away, and holding it would leave the fair values a minute older.
- A pass runs that much longer: each Fetch PM adds its 5 s and its own length (well inside a pass's 90 minutes). A
  Kalshi pass held with a request for quote open may find it expired and ask again.

Checked: new `python3 scripts/scan_hold_check.py` (ALL SCAN HOLD CHECKS PASS: no name or no file, no wait; 1.2 s ahead,
waited 1.20 s; 150 s ahead and the file taken away at 0.8 s, waited 1.00 s; a time gone by or not a time, no wait;
`novig.gate` waited 1.00 s for a 1 s hold, none without). `node scripts/fetch_pm_check.js` (with `NV_HOLD_MS` 600): the file
holds a time 150 s ahead while the Fetch PM runs and is gone after; nothing of the Fetch PM starts in the first 0.3 s;
its ↻ and books start 633 ms after the press and are not given the file; a Kalshi pass started after is given it. The
stub (`scripts/fixtures/kalshi_group_stub.py`) now logs each run's `hold` and start time `t`. Also passing:
`books_busy_check.py`, `novig_gate_check.py`, `novig_live_check.py`, `novig_live_server_check.js`, `kalshi_shard_check.py`,
`kalshi_group_check.js`, `kalshi_group_e2e.js`, `poly_adopt_e2e.js`, `bet_books_e2e.js`, `paper_check.js`, `py_compile`.
Not checked: a real pass held on Railway; whether 5 s of quiet is enough for Polymarket and ProphetX to take the Fetch
PM (the next log will say: `[hold] the scans wait for a Fetch PM`, then the books' answers).

## 2026-12-05 session (Live books: one fair value a leg off Novig, Kalshi and Polymarket, every minute)

(Max, 12-5: "Should we average all 4 books for FV? Use depth and liquidity as well", then "I think we could just do
Kalshi and Novig. Those are the 2 largest PMs", "I guess add poly websocket", and "What if we just updated every FV
every 1 minute?". The plan: `docs/live_books_plan.md`.)

- **Kalshi's live books** (`kalshi_live.py --stream`). The signed websocket, `orderbook_delta` on every open prop and
  game-line market the boards read (46 series), relisted every `KALSHI_LIVE_REFRESH_S` (60). It writes
  `kalshi_live.json` every second (`{ticker: [bid, ask, size, changed]}`), an index of the props by sport, player,
  stat and line, and a status file. A missed message is mended by subscribing again; a dropped connection comes back
  with backoff (300 s after a refused key, 60 s after a 429).
- **Polymarket's live books** (`poly_live.py --stream`). The markets websocket (`/v1/ws/markets`, signed),
  subscriptions of 100 markets, every prop and game line the boards read on NBA, NFL, CBB and CFB games, relisted
  every `POLY_LIVE_REFRESH_S` (120: its listing is one call a game). Orders under 10 shares don't count, as
  `scan_polymarket.book` reads them. The same three files, `polymarket_live*.json`.
- **One rule for a leg's fair value, every board** (`scan.two_books`, `live_books.py`). Novig's book, Kalshi's and
  Polymarket's, each inside its spread, weighted by what is bid on its thinner side (to 500) over its width; a thin
  book left out where a deeper one prices the line; then the sportsbooks once. The two books a board doesn't hand in
  are looked up in the feeds (`scan.feed_books`), so a Kalshi slip and a Polymarket slip on the same line read the
  same, to the digit. With no feed up every call returns what it did (checked on 20,000 random inputs).
  - `kalshi_blend`, `refair`, `pick_leg`, `both_books`, `novig_leg`, `scan_polymarket.reprice` / `nfl_two_books`,
    and the ProphetX pick all pass the book they hand in (`kname`) and the sport.
  - The refresh and Bet read Kalshi's and Polymarket's book off the feed when it is fresh (`kalshi_now`,
    `live_books.book`), REST otherwise.
  - **ProphetX's own book no longer prices a leg** (Max: Novig, Kalshi, Polymarket). Its NBA fallback to its own
    book is gone: a line no other book prices is left out. Its NFL and NHL prop legs are Novig's (and Kalshi's and
    Polymarket's from the feeds), now with the sportsbooks too. Its game lines are as they were.
- **Every leg priced again every minute** (`leg_refresh.py --once`, server.js `nvLegRefresh`). Every
  `LEG_REFRESH_S` (60) while a board has rows, the server writes the boards' legs (`leg_watch.json`) and the script
  prices each one: a prop by the rule above (Novig's ladder off its live feed, Kalshi's and Polymarket's books off
  theirs); a college line off Novig's book; an NBA or NFL line off the tightest of Novig's and the exchanges' books.
  Its answers go into `legFair.js` as the newest reads (`addReads`), so every board, Compare and the Bet button show
  each slip at its legs' price as of the last minute. A run is held to 40 s; a leg it can't price keeps the boards'
  own read. The slip's price (the quote) is still the last pass's or refresh's: asking every slip every minute would
  spend Kalshi's rate limit and Novig's quote budget.
- **The server starts both feeds** when the book's keys are set (`KALSHI_LIVE=0` / `POLY_LIVE=0` turn them off),
  restarts them with backoff, and the Scanner page shows each one's state and the last refresh ("N of M legs, X s
  ago"). With no keys and no boards nothing starts and nothing is written.

Built by four agents at once (the two feeds, the rule, the server), each to `docs/live_books_plan.md`, then run
together.

**Checked** (all PASS on the combined tree): `python3 scripts/kalshi_live_check.py`, `poly_live_check.py` (each feed
against a fake of its book on this machine, a key made at run time: signed upgrade, a wrong key refused, books from
snapshots and changes, dust, gaps, relists, reconnects); `leg_refresh_check.py`, `node scripts/leg_refresh_e2e.js`
(a moved leg on Compare, the boards and the Kalshi Bet within a cycle); `python3 scripts/leg_fair_check.py` (63
checks: the old rule to the digit with no feed, three books by depth, thin books, ProphetX never pricing, stale and
down feeds ignored, NHL aliases, a Kalshi and a Polymarket leg the same), `node scripts/leg_fair_check.js`,
`leg_fair_e2e.js`, and the rest of the CLAUDE.md list, all PASS: kalshi_group_e2e / _check, kalshi_shard_check, poly_adopt_e2e, bet_books_e2e, pikkit_sync_check, poly_grade_check, poly_history_check, novig_gate_check, novig_live_check, novig_live_server_check, novig_alerts_check, line_key_check (py and js), paper_check, the NBA EV / OCR / DK match / first dunk checks, nhl_tonight_check, compare_line_cap_check, smoke_fv_fallback, the DK TLS and price breaker smokes, the soccer smokes, and `py_compile` of every script. One fails, and failed before this work (the same with these changes set aside): `smoke_dk_proxy_mint.py`, 2 of its checks ("pinned engine honoured", "unknown engine name → auto order"), because Playwright is installed on this machine.

**Not checked:** none of it against the real Kalshi or Polymarket websockets: the URLs, the message shapes, whether
Polymarket acknowledges a subscribe or caps subscriptions a connection, and Kalshi's reply sequence numbers are as
their docs describe them, copied by the fakes. How long a real one-minute run takes on a full slate (the
sportsbooks' read can wait on Pikkit; the 40 s budget bounds it). The Scanner page in a browser.

## 2026-12-05 session (One rule a leg, every sport and every board)

(Max, 12-5: "Don't just check nfl. Check everything. I want everything to be the same." Then: "Fix stuff like this.
Make it all tight under the hood", and "And cbb. And cfb. Stop saying just one sport.")

Every path that prices a leg was read: NBA, NFL, NHL, CBB and CFB, on the Novig, Kalshi, Polymarket and ProphetX
boards, on the pass, the refresh and the Bet button. These are the places where the same leg was priced by a
different rule, and what each does now.

- **Novig board refresh weighs Novig's book by its depth** (`scan.refair`). The pass weighs Novig's book by what is
  bid on its thinner side (`two_books`, to 500); the refresh built Novig's row without `qty`, so Novig counted in
  full. It now carries the thinner bid. A leg's Over is checked to be the market's first outcome (`over_first`).
- **Novig board refresh keeps the sportsbooks when Kalshi isn't read** (`scan.refair`). A leg with a Kalshi ticker
  whose Kalshi read failed came back at Novig's raw price, with no sportsbook blend. It now falls to the
  Novig-alone path, blend and all, as a leg with no Kalshi line does.
- **The Novig board keeps the two books' average when Kalshi has under a fifth of the weight**
  (`scan.kalshi_blend`). `two_books` calls that source "novig" but the value is still the average. The Kalshi,
  Polymarket and ProphetX boards priced the leg at it; the Novig board kept Novig's book alone. Every line Kalshi
  lists now carries Kalshi's ticker (`kal`), so the refresh reads both books again there too.
- **NHL single-skater slips weigh Kalshi's book** (`scan.nhl_candidates` calls `kalshi_blend(..., nhl=True)`), as
  the NHL teammates slips and the Kalshi NHL board did. The same skater's 1+ goals read two values on one pass.
- **NHL no longer takes the NBA sportsbook lines** (`scan.main`: `sharp.ON = False` for `--league nhl`). The
  sportsbook blend is NBA and NFL only: an NHL "points" was being looked up as an NBA "points". Kalshi and
  ProphetX had turned it off for NHL; the Novig board now does too, on the pass, refresh and review.
- **NHL names through `NHL_ALIAS` on the Kalshi and ProphetX boards** (`scan.nhl_ladder`, used by
  `scan_kalshi.nhl_candidates` and `both_books`). Kalshi's "Nicholas Paul" found no Novig book under Novig's
  "Nick Paul", so his leg was priced off Kalshi alone; the Novig board already read Kalshi through the alias.
- **A game line's No leg is its own fair value on the pass** (`scan_kalshi.nfl_games` and `nfl_line_leg`; the NBA
  game-line book and its line leg in `nbaline_candidates`). An underdog covering, an Under, a team-total Under were
  `1 - the Yes`; the Novig board prices them at their own worst-case devig, and so do the Kalshi refreshes. Each
  book's Yes and No are kept (`q` on the row). NFL and NBA; the Polymarket and ProphetX boards share this code.
- **CBB underdog and Under at their own devig** (`scan_kalshi.cbb_candidates`), on Kalshi and Polymarket. They were
  `1 - the favourite` / `1 - the Over`; the Novig and ProphetX CBB boards used Novig's own side.
- **Kalshi's review prices a No leg off Kalshi's own book at its own devig** (`outside_fair`), not `1 - the Yes`.
- **Game lines on Kalshi's and Polymarket's refresh and Bet read Novig again** (`scan_kalshi.line_books`,
  `is_line`; called from `scan_kalshi.reprice` and `scan_polymarket.reprice_nfl`). The pass prices a game line off
  the tighter of Novig's book on that outcome and the exchange's (their average within a cent). The refresh read
  the exchange's book alone, and held or failed a leg the pass had priced off Novig. It now uses the pass's rule,
  finding Novig's market by the leg's own Novig outcome id (`L.nv`). NBA and NFL lines, Yes and No.
- **College legs are read again on every board** (Max: "And cbb. And cfb."):
  - The Novig CBB and CFB boards are in `scan.REFAIR`, so their refresh, review and the pass's above-fair re-read
    price a spread, total or moneyline leg off Novig's book now. They used to keep the pass's value. A leg priced
    off Pinnacle (a first half, a team total: `L.sharp is True`) keeps its value. `scan.open_outcomes` reads a
    board's Novig league (`catalog_leagues`: cbb is NCAAB) instead of upper-casing the board's name.
  - Kalshi and Polymarket college slips: `scan_kalshi.college_again` reads each leg's Novig outcome again (the pass's
    rule: Novig's book inside `--max-spread`), moves the joint at the r that gave it, and renews `fv_at` when every
    leg was read. `reprice` calls it for cbb and cfb; Polymarket's `reprice` calls it before `poly_check`. On Bet
    (`place` in both scripts) the legs are read first, then the 20-minute `fv_at` check, which now stops only a
    slip with a leg that could not be read (a Pinnacle leg, a wide book). ProphetX already re-ran the pass.
- **Kalshi's NFL and NHL refresh and Bet read a prop off Novig when Kalshi's book is wide** (`novig_leg`). It said
  "press Fetch" after a 20-minute hold, though the pass had priced the leg off Novig. It now uses `both_books`
  (`two_books` leaves the wide Kalshi book out), as the NBA boards already did through `pick_leg`.
- **Polymarket's NBA refresh prices a sold leg as the Under** (`scan_polymarket.reprice`). A star build's Under (or
  a sold game-line side) came back at the Over's fair value; the hold clamps it inside the sold side's own bid and
  ask. The NFL path already did this.
- **Polymarket's NFL refresh reads a QB's stack leg under the QB** (`reprice_nfl` takes the market's own
  `metadata.playerName`). It used the receiver's name, so the QB's leg was skipped and left at Polymarket's book
  alone. Kalshi's refresh already read it by `yes_sub_title`.
- **Compare and the boards join game lines too** (`legFair.js`). A spread, total, team total or moneyline is kept by
  Novig's outcome id (one side of one line): a Novig board's leg is that outcome (`L.id`), the other boards carry
  it as `L.nv`. The newest read wins, as for props. NBA, NFL, CBB and CFB; no server change was needed
  (`nvLegSport` already covers every Compare sport).

Still different on purpose, or not yet changed (told to Max, not changed here):
- The second exchange in a leg's average: the Novig and Kalshi boards average Novig's book with Kalshi's, the
  Polymarket board with Polymarket's, ProphetX with ProphetX's (whose book sizes are never known, so it never gets
  depth weight). `legFair.js` shows the newest read on Compare, but a pass on each board starts from its own pair.
- Game lines on the Novig board are Novig's book alone; the other boards take the tighter of Novig's and their own.
- Which line a board shows (the Novig board's main line, Kalshi's milestone beside it, ProphetX's nearest even
  money) and each board's leg floors are unchanged: those choose a leg, they don't price one.
- A leg modelled off another line (Novig's Ladder `shifted`, Kalshi's `shift_leg`) still uses two different models.

**Checked:**
- `python3 scripts/leg_fair_check.py`: 25 checks, PASS. New ones cover the depth on refresh, the blend with Kalshi
  unread, `kalshi_blend`'s "novig" average, the game-line Under, `line_books` (Novig alone and the average),
  `college_again` (Pinnacle leg kept, joint moved, `fv_at` kept), Polymarket's sold leg, Kalshi's NFL refresh with
  a wide book, and `nhl_ladder`.
- `node scripts/leg_fair_check.js`: 25 checks, PASS (a CBB spread joined by Novig's outcome id).
- `node scripts/leg_fair_e2e.js`, `kalshi_group_e2e.js`, `kalshi_group_check.js`, `poly_adopt_e2e.js`,
  `bet_books_e2e.js`, `novig_live_server_check.js`, `paper_check.js`, `compare_line_cap_check.js`,
  `novig_alerts_check.js`, `nba_ev_formula_check.js`, `nba_null_ev_sort_check.js`, `line_key_check.js`,
  `poly_grade_check.js`; `python3 scripts/kalshi_shard_check.py`, `novig_gate_check.py`, `novig_live_check.py`,
  `nhl_tonight_check.py`, `poly_history_check.py`, `line_key_check.py`, `nba_dk_match_tests.py`,
  `smoke_soccer_epl.py`, `smoke_soccer_sweep.py`: all PASS. `py_compile` on every script: clean.

**Not checked:** none of this against the live books. Not checked:
- Novig's catalog for NCAAB and NCAAF on a refresh (college now pulls it on refresh, Bet and the above-fair re-read).
- Kalshi's and Polymarket's real markets on the game-line and college refresh.
- Polymarket's `metadata.playerName` on a single market's read (assumed from the listing, which has it).
- Novig's prop outcomes being listed Over first: `over_first` checks it rather than assuming it.

## 2026-12-05 session (One fair value a leg: no hold, just the new numbers)

(Max, 12-5, on the "⚠ leg moved" hold: "I don't like the yellow leg moved. Why can't we just update it if the FV
changes?")

- **No hold, no mark.** A slip whose leg has a newer read on another board is shown at that read, with its fair
  value, EV and stake worked out again, and nothing else: no "⚠ leg moved", no "was −107", no Rescan note in place of
  the Bet button (`best.html`), no "⚠ moved" / "↺" on the boards (`nba_scan.html`). `legFair.js` no longer sets
  `legMoved` (its `GAP` is gone); `legfair.moved` stays on the served row as data only.
- **The Bet routes no longer refuse it** (`nvLegMovedWhy` removed). `/api/nba/kalshi-bet` and `/api/nba/poly-bet` send
  the bet process the slip at its legs' newest reads (new `nvBetRow`): the process reads each leg again off the books
  as before, and a leg it holds where no book is tight keeps the newest fair value any board has, not the row's older
  one.
- `scripts/fixtures/kalshi_group_stub.py`: its `--bet` log line also has the slip's leg chances and joint as sent.

Checked: `node scripts/leg_fair_check.js` (PASS), `node scripts/leg_fair_e2e.js` (ALL LEG FAIR E2E CHECKS PASS: the
Kalshi slip at +144 and +2.3%, not held, its Bet sent with U4.5 REC at 0.410 and the joint 0.382).
Not checked: the pages in a browser after the marks came out.

## 2026-12-05 session (One fair value a leg: the same leg reads the same on every board)

(Max, 12-5, a Compare screenshot of Isaiah Likely's two slips: "This looks odd", "U4.5 different FVs", then "I'm
confused. We should be pretty tight on how we are calcing FV of individual legs. Is very important", "Build it")

U4.5 receptions read −107 on the Kalshi slip (U4.5 REC · U49.5 YDS) and +144 on the Novig slip (U4.5 REC · U50.5
YDS) on the same card. Neither was a misread. The Kalshi slip's leg was priced on its own pass 15 minutes before,
off FanDuel alone at −112; the Novig slip's 5 minutes later, after Pinnacle and FanDuel had moved to Over 4.5
−160 / −166 (read again here: FD −166 / +124, Pinny −160 / +127, the yards line unchanged at 50.5 −112 / −113). Pikkit
was out of budget at the time, so both reads were sharp.py's own feeds. Nothing put the two together, and the Kalshi
slip showed +21.5% with a $798 Bet button: at +144 on that leg it is about +2%. Three other ways a leg could read two
fair values were found and fixed with it.

- **One store of every leg's newest read (new `legFair.js`, `server.js` `nvLegIdx`, `nvLegFresh`, `nvServe`).**
  Every leg the Compare boards (`NV_BEST`: NBA, NFL, CBB, CFB, NHL, all four books) have priced is kept by sport,
  player, stat, line and side; the newest read wins. A row served to any page (a board tab, Compare) with a leg older
  than that read is priced again at it: two legs at the r that gave the slip's joint (as `scan.refair` moves a
  refreshed row), three or more by the legs' move, never above the least likely leg. Its EV, QK and stake (and any
  other book's EV kept on it) are worked out again at the price it was asked, as `scan.finish` does. The stored row is
  not changed. Index rebuilt at most every 3 s. Not kept: wide-book boards, a leg read off another line (`L.from`), a
  held one (`src` "held"), a teammate's leg named by last name alone, game lines.
- **A slip whose leg moved over 3 points is held (`legMoved`).** Compare (`best.html`) shows "⚠ leg moved" under the
  slip, "was −107" beside the leg, and in place of its Bet / Open / I bet buttons: "A leg moved since this slip was
  priced: U4.5 REC −107 → +144. Rescan it before betting." A smaller move shows "leg re-read". The board tabs
  (`nba_scan.html` `sharpWarn`, `kalshiBet`) show "⚠ moved" / "↺" and stop the Bet press. The server refuses
  `/api/nba/kalshi-bet` and `/api/nba/poly-bet` on such a slip (409, `nvLegMovedWhy`). A Rescan prices it again.
- **Kalshi and Polymarket Unders are their own worst-case fair value** (`scan_kalshi.pick_leg` `L["no"]`, `no_p`,
  `both_books`). A No leg was 1 − the Over unless books and exchanges were 3+ points apart; the Novig boards' Under
  is its own worst-case devig. 1 − Over gave every Under the Over's vig: +0.7 points on −160 / +127, +1 on
  −200 / +160, so Unders read better on Kalshi and Polymarket than on Novig. ProphetX's NFL slips are the Kalshi
  board's and get the same.
- **The Novig NFL board weighs Kalshi's book** (`scan.kalshi_blend(..., nfl=True)` in `nfl_candidates`, `nfl_slate`).
  The Kalshi NFL board priced a leg off Novig's book and Kalshi's (`two_books`), the Novig NFL board off Novig's
  alone. Both are `two_books` now, as NBA has been since 11-22. A moved row carries `kal`, so its refresh reads both
  again (`refair`).
- **Polymarket's NFL refresh reads a prop leg off `two_books`** (`scan_polymarket.reprice_nfl`, new
  `nfl_two_books`): Novig's row on the line, Polymarket's book, the sportsbooks, as the pass does. It read
  Polymarket's book alone. A sold leg is the Under's own fair value. A teammate's leg and game lines as before.
- Left as they were: a Kalshi leg read off Novig's next line up (`shift_leg`, marked `*`) keeps 1 − its Over for the
  No; the Ladder boards and the other boards outside Compare keep their own fair values; Auto-scan's Discord alerts
  and the paper account read rows as filed (the newest read is the row being filed, so they are not stale at that
  moment).

Checked:
- New `node scripts/leg_fair_check.js` (22 checks, PASS): the JS joint against `sgp.joint` to 1e-6; Max's case
  (−107 → +144, joint 0.454 → 0.382, EV +21.7% → +2.3%, held); a 1-point move repriced, not held; what is not kept.
- New `node scripts/leg_fair_e2e.js` (ALL LEG FAIR E2E CHECKS PASS): a real `server.js` on the stand-in scripts, the
  two NFL boards saved: Compare and the Kalshi NFL tab serve the Kalshi slip repriced and held, the Novig slip as it
  was, the Kalshi Bet refused with "under 5 receptions moved from −107 to +144 …" and nothing sent to buy, the saved
  board unchanged.
- New `python3 scripts/leg_fair_check.py` (PASS): Kalshi's No leg and the refresh's are the Under's worst case;
  Polymarket's NFL refresh is `two_books` (a sold leg the same market); the Novig NFL row is `two_books` with
  Kalshi's book.
- Compare in Chromium with those two slips: both show U4.5 REC +144, the Kalshi one +2.3%, "⚠ leg moved",
  "was −107", the Rescan note where the Bet button was.
- `node scripts/kalshi_group_e2e.js`, `node scripts/kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py`,
  `node scripts/poly_adopt_e2e.js`, `node scripts/compare_line_cap_check.js`, `node scripts/nba_null_ev_sort_check.js`,
  `node scripts/nba_ev_formula_check.js`, `python -m py_compile` on every script: all pass.

Read live once: `kalshi_props(series=NFL_SERIES)` (public, no key) answered 285 players in the shape
`kalshi_blend` reads; Likely's 5+ receptions there was 55 / 56 (Under 4.5 about +127), so Kalshi's own book had
moved too. Not checked: a live pass on any book. Polymarket's NFL
refresh against Polymarket's API; the boards page's "⚠ moved" in a browser (the Compare page was looked at). How
often a live leg moves over 3 points between two boards' passes is not known yet: the hold may show on many slips
right after a line moves, until their next pass.

## 2026-12-05 session (Fetch PM: a book that turns the ask away is "busy", not "doesn't have it")

(Max, 12-5, a Compare screenshot of Jonah Coleman's NFL slip, Nix 20+ CMP · 3+ REC, Novig +243, Kalshi +210, Polymarket and
ProphetX dashes: "I would think all books had this"; then ProphetX's own slip for the same legs at 3.52x: "Px has it")

The server log for that Fetch PM (23:29): `kalshi = 3.10x | polymarket = Polymarket: the combo was not created: 429 The
server was unable to process your request. | prophetx = ProphetX: refused`. Both books had the legs. Polymarket turned
the combo away as too many requests while its own pass (Auto-scan) was running on the same key. ProphetX's quote
endpoint refused it. Both drew the same dash as "this book has no price". ProphetX was "refused" on about half of the
Fetch PMs in the log since 12-4, NBA included; the log doesn't say whether that was a 403 or a 429.

- **`scan_books.py` `Busy`** (a soft `Unasked`): a Polymarket ask ending in a 429 (after `scan_polymarket.call`'s
  own retries), or a ProphetX quote `refused` (a 403, or a 429 still there after `scan_prophetx.ask`'s 5/15/30 s
  waits), is asked again up to `RETRIES` (2) more times, `RETRY_GAP` (10 s) apart, while under `RETRY_BEFORE` (45 s)
  from the start. That keeps it inside the server's 100 s. Still turned away: soft (any price kept for the slip
  stays) and marked `again`. The reason now names ProphetX's status ("ProphetX turned the quote away (403): press
  Fetch PM again in a minute"), so the next log says which it is. A book that did not answer, or could not be
  asked, is marked `again` too. "No maker answered", "won't combine" and "does not list" are unchanged: plain no price.
- **`server.js`**: `again` is kept with the book's answer (`nvBooksFetch` → `nvBookPut`) and sent on (`nvBooksOf`, a
  slip with no signature's `served.books`). Compare (`/api/nba/best`) now puts a book's `again` answer on the line
  when no price is kept for that book; a kept price, or the board's own row, still comes first.
- **Pages**: the scanner tabs' panel (`nba_scan.html` `booksPanel`) shows "busy: Fetch PM again · 2m ago" under that
  book's dash, and Compare's cell (`best.html` `cell`) shows "busy". The full reason is on hover. A book with no
  price is still a plain dash (Max, 12-2: no need to say "Kalshi doesn't have").
- Not done: the ProphetX quote is sent to its public site endpoint (`www.prophetx.co/parlay/public/...`, not in its
  published API) with Python's default user agent. I did not make it pose as a browser to get past the refusals: if
  ProphetX blocks the server there, that is ProphetX's call. A test request to it from this session was refused by
  the session's permission check, so whether the refusals are 403s or 429s is still unknown until the next log.

Checked: new `python3 scripts/books_busy_check.py` (ALL BOOKS BUSY CHECKS PASS: Polymarket 429 then priced on the
second ask; still 429: three asks, soft, again; no time left: one ask; no maker: one ask, plain; ProphetX refused
then 3.52x; still refused: three asks, the 403 named; won't combine: one ask, plain). The first version of the
retry was bounded by time only and asked 895 times with the check's 0.05 s gap. It now stops at `RETRIES`.
`node scripts/fetch_pm_check.js`: a ProphetX `again` answer is on the board's row and on Compare's line. Also
passing: `poly_adopt_e2e.js`, `kalshi_group_e2e.js`, `kalshi_group_check.js`, `compare_line_cap_check.js`,
`bet_books_e2e.js`, `py_compile`.
Not checked: the live books; whether two more asks 10 s apart get Polymarket's or ProphetX's price while
Auto-scan runs; the two pages' "busy" text in a browser.

## 2026-12-05 session (every slow button: the phone giving up no longer means "no connection")

(Max, 12-5, after the Fetch PM fix below, offered the same for Fetch Pikkit: "Yes. Fix everywhere")

Railway's request log (11-28 to 12-5, 295 requests the client closed) shows the phone giving up on more than Fetch PM:
My bets' pricing (`open-bets`, up to 34 s, still on 12-5 after the Pikkit sync fix), the Bet button (`kalshi-bet`,
8 to 12 s), the ↻ (`novig-requote`) and the scanner tabs' Fetch Pikkit (`pikkit-sgp`, 25 s). The ones under 2 s are
pages left mid-load. Every long button now gets the same treatment as Fetch PM: the server answers within 25 s,
goes on, and the page picks up how it ended.

- **`server.js` `nvSoonRes(req, res, id, keep)`**: the general form of `nvReplySoon`, for a route that answers
  with `res.status(code).json(body)`. With `soon` in the request, a route still going at 25 s (`NV_PK_ROUTE_MS`)
  answers 202 `{ pending: true }`. Its later answer is kept in `NV_LATE` under `id` (with the body when `keep`).
  Applied after the passcode check on `/api/nba/novig-requote` (`rq|board|key`), `/api/nba/kalshi-bet` and
  `/api/nba/poly-bet` (`bet|ticket`, kept with the body), and `/api/nba/open-bets` (the page asks again; the pricing
  under way is shared through `review.busy`, as before). `nvLateNow` now sends only `pm|`, `pk|` and `rq|` entries,
  never a bet or My bets.
- **Bets: read back, never pressed again.** New `GET /api/nba/bet-late?t=<ticket>`: `{ busy }`, or
  `{ busy: false, code, body }` as the bet route answered. 404 if the server has no word of the ticket. On the
  scanner tabs (`nba_scan.html`) and Compare (`best.html`), `betSend` names each press with a random ticket and
  sends it with `soon`. On a pending answer, or one the phone lost, it asks `bet-late` every 3 s for up to 3
  minutes ("placing $… the answer is taking a while: asking the server how it went"). It then shows what happened
  ("Bought …", a refusal, WRONG SIDE) and notes the bet as before. No word after 30 s: "The server has no word of
  this press: it most likely never got it, so nothing was bought, but look at your positions before betting again"
  (a restart of the server also forgets). The bet routes themselves are unchanged.
- **The scanner tabs' ↻ and Fetch Pikkit** ask with `soon`, as Fetch PM does. The wait is now one for all three
  (`LWAIT`, `lateWait`, `lateCheck` on every board read; it replaces this session's `BWAIT`). `lateWait` is a
  promise, so Rescan top 10 and a card's ↻, which `await requote()` slip by slip, still wait for each slip.
- **My bets (`open_bets.html`)**: `openBets` asks with `soon` and asks again every 3 s while the bets are still
  being priced ("pricing your bets…") or when the phone gave up, for up to 3 minutes. A Pikkit sync the phone gave
  up on is treated as one still syncing (asked again in 30 s, up to 6 times) instead of "Pikkit not synced: Load failed".
- **Paper (`paper.html`)**: ↻ and Reprice all no longer leave the button stuck on "…" when the answer is lost. The
  reprice goes on on the server, and the page's 3-second read follows it.
- **"I bet" notes to the ledger (`nba_scan.html` `ledgerNotes`)**: one the phone dropped or the server refused is
  sent again at the next 30-second read. Before, it was marked sent and not tried again until the list changed.
- Left alone: Bet history's notes POST (quick; the long times in the log are from 12-1 only), Auto-scan's switches,
  the reads the pages poll anyway (`novig-scan`, `best`, the positions).

Checked: `node scripts/fetch_pm_check.js`, extended: the ↻ pending, then ended on the board's read with its why; a
3 s Polymarket bet with a ticket pending at 1 s, `bet-late` busy and then the bet, exactly one bet placed;
unknown and malformed tickets 404; no bet on the board's read; My bets with `soon` answered at once when quick
(ALL FETCH PM CHECKS PASS). The stand-in (`scripts/fixtures/kalshi_group_stub.py`) takes 3 s on `--bet` while
`STUB_LOG.slowbet` exists. Also passing: `poly_adopt_e2e.js`, `kalshi_group_e2e.js`, `kalshi_group_check.js`,
`kalshi_shard_check.py`, `bet_books_e2e.js` (no database part), `pikkit_sync_check.js`, `paper_check.js` (no database
part), `compare_line_cap_check.js`, `py_compile`. In Chromium against the stand-in, each request reached the server
and then its answer was dropped before the page (the phone giving up). The scanner page's Fetch PM showed "Still
asking the books…", then "3 of 4 priced". Its ↻ ended with the server's reason. Compare's Bet showed "placing $264…
asking the server how it went", then "Bought: $2 at +250 · 3.50x", with one bet placed. My bets loaded with no error.
Not checked: Safari on the phone itself, the live books, Fetch Pikkit against a real Pikkit session (the stand-in
has none; its route already answered within 25 s), the Paper page in a browser.

## 2026-12-05 session (Fetch PM: slow and often failing on the phone)

(Max, 12-5: "When I hit fetch PM, takes a time. Often doesn't work." with a screenshot of a Novig Ligue 1 slip)

Railway's request log for `/api/nba/books-fetch` (12-3 to 12-5) shows why. From the iPhone, about one press in three
ended 499: Safari gave up 7 to 52 s in while the server went on. The page said "Could not fetch: no connection.", and
a press again got 429 "another slip's books are being fetched" because the first fetch still held the lock. The ones
that finished took 3 to 79 s. A slip was priced again on its own board first, and only then were the other books
asked. Compare's Fetch PM had the 25 s "pending" fix (12-5); the scanner tabs' button did not.

- **Own ↻ and the other books at once.** `server.js` `nvBooksFetch`: the slip's own ↻ (`nvRequote`) and
  `scan_books.py` now run side by side; the books are asked on the row's legs, which a ↻ doesn't change. The answer
  is written onto the row as it stands once both end. A Ladder row still goes one after the other (its ↻ asks
  Kalshi, and Kalshi is asked again only when that found nothing). With the stand-in, a 3 s ↻ and 3 s books now take
  3.0 s, against 6.1 s before.
- **A press again on the same slip waits for the running fetch.** `NV_BFETCH` now names the slip (`league|key`).
  A second request for it goes into `NV_BJOIN` and gets the same answer when the fetch ends. Another slip
  meanwhile is still refused (one slip at a time). Before, the second press's 429 also overwrote Compare's
  `late` note for the slip with that error.
- **The scanner tabs ask with `soon`.** `public/nba_scan.html` `booksFetch` sends `soon: true`. If the fetch is
  still going at 25 s (or the phone drops the request), the button stays "Fetching PM…" with "Still asking the
  books…". `bLateCheck`, run on every board read, ends it: "N of 4 priced", or why not. The prices come in with
  the board's row. With no word from the server after 30 s it says to press again; after 3 minutes it lets go.
  `/api/nba/novig-scan` now gives `late` (`nvLateNow`) on all three of its answers, as `/api/nba/best` does.
- **`scan_books.py` `price`:** the 75 s wait is for all the books together. Before it was `join(75)` on each
  thread in turn.
- The button's hover text says 5 to 30 seconds and that the prices come in even with the phone locked.
- Unchanged: which books are asked for which sport. In the screenshot's soccer slip, Kalshi, Polymarket and ProphetX
  are dashes because `scan_books` only looks up NBA player props and NFL props and game lines. Other slips get those
  books only through another board's row of the same legs. Fetch Pikkit on the scanner tabs still waits for its
  whole answer (no `soon`).

Checked: new `node scripts/fetch_pm_check.js` (ALL FETCH PM CHECKS PASS: at once in 3.0 s, pending at 1 s with
`late` busy then ended, the same slip's press joined, another slip 429). Run against the old `server.js` it fails 5
checks (6.1 s, the 429). `scripts/fixtures/kalshi_group_stub.py` takes 3 s on `--requote` while `STUB_LOG.slowown`
exists. Also `node scripts/poly_adopt_e2e.js`, `node scripts/kalshi_group_e2e.js`, `node scripts/kalshi_group_check.js`,
`python3 scripts/kalshi_shard_check.py` (all PASS), and `py_compile` on `scan_books.py`. In Chromium against the
stand-in, the scanner page's Fetch PM on a 3 s fetch showed "Still asking the books…" at 1.8 s, then "3 of 4 priced"
with Kalshi's and Polymarket's prices in the panel.
Not checked: the live books, and Safari on the phone itself. The time a real fetch takes is still set by Kalshi's
and Polymarket's requests for quote.

## 2026-12-05 session (Paper bets: open and settled as sortable tables)

(Max, 12-5: "I want to be able to sort paper trader bets. Like in a table. To see big wins, etc. right now, too much
data. Open bets and settled")

The paper page showed each ticket as a card: its label, a line of figures, and the EV trail, newest settled first
and no way to reorder. Now Open and Settled are tables, one row a ticket.

- **`public/paper.html`** only. `tables()` builds both, called from `render`; the old `tk` card builder is gone.
- **Columns.** Open: Slip, Start, Pays, EV (taken), Now (EV at the last price, with the ▲/▼ move chip), Stake, To
  win, ↻. Settled: Slip, Settled, Pays, EV, Stake, Profit (won green, lost red, void grey), CLV. The slip cell holds
  the book tag, the player, the sport, the label, and the game, start and payout in small type. On a phone (under
  600px) Start / Settled, Pays, To win and CLV are hidden; the slip cell still says the start and payout.
- **Sort.** Tap a column head (first tap sorts the way you'd want: biggest first for money and EV, soonest first
  for Start; a second tap flips it), or use the Sort box and ▲/▼ beside each table's heading. Open's default is
  Start, soonest first; Settled's is Settled, newest first. Profit, biggest first, is the big wins. The choice is
  kept in the browser (`paperSort` in localStorage). A ticket with no value for the column (no reprice yet, no CLV)
  goes last either way.
- **Filter.** A bar above Open: book, sport (the sports there are tickets for), and a search on player, leg or game.
  It narrows both tables. Settled also has All results / Won / Lost / Void. Each heading sums what is shown: open
  count, at risk, to win; settled count, W–L–V and profit.
- **Less on screen.** The trail, the floor, when it was taken and settled, the box-score figures and the note are in
  `detail(k)`, opened by tapping the row (kept open across the 30-second refresh). Settled shows 50 rows, then
  "Show all N".
- Unchanged: the server, `paperTrade.js`, the cards, the book/sport split, the passes, the rules, ↻ and Reprice all.
  The page still gets the latest 300 tickets from `view()`; the CSV has every ticket of the run.

Checked: `node scripts/paper_check.js` (ALL PAPER CHECKS PASS; no database part, no PAPER_PG). The page in Chromium
at 900px and 390px wide with 70 stand-in tickets (`/api/paper` answered by the script): Profit sorts +$1,702,
+$1,662, +$1,400 first; a row tap opens its detail; Lost only, a player search, Show all (62) and Open by EV now all
work; no console errors. Not checked: on Max's phone with the live account.

## 2026-12-05 session (Compare: one NHL card per line)

(Max, 12-5, after the cap per line below: "Group them like that. Like the headers.")

The pairs on one line were still each their own card, with the line's cap as a tag beside each one's QK. Now the line
is the card.

- **`public/best.html`** (Compare, NHL only). `render` calls `setLines` before it builds the cards. A pair that is
  in a line group (two or more pairs on one line tonight, or sharing a skater with the lines unread) goes on the
  line's card. The card is headed by the line's skaters ("Zemgus Girgensons · Ilya Mikheyev · Yanni Gourde"), with
  the team and the line under them ("TB · F2 line"; "one line (shared skaters)" with the lines unread), and its slips
  underneath. A pair alone on its line keeps its own card, as before.
- The line card's header is the line's: "Nothing in yet · line max $554", "$100 in of line max $554 · $454 to go",
  "... over line max", or "... line max is on". `moneyLine` counts it with `onName(null, names)`: every bet naming two
  of the line's skaters (Point + Carlson, PP1, is not on TB's F1). Each slip's stake box and Bet button are still the
  smaller of its own room and the line's (`roomOf`), and its Bet size column is still its own QK.
- `lineTag` and the line tag beside a pair's QK are gone; `onAny` is `onName` on the names. The page's foot says how
  NHL cards are grouped.

Checked: `node scripts/compare_line_cap_check.js`, rewritten for the cards (the F2 card with its four slips under it
and no pair card of its own, its header and sub-line, F1 and the VAN shared-skater card apart, the PP1 and CAR pairs
on cards of their own, $100 / a full QK / 30% over on F2, the stake box and Bet button at what is left, $0 once over,
a PP1 bet leaving F1 alone, NBA untouched): ALL COMPARE LINE CAP CHECKS PASS. A screenshot at iPhone size off the same
stand-in boards. Not checked: on Max's phone, with tonight's live board.

## 2026-12-05 session (Compare: NHL stakes capped per line)

(Max, 12-5, Compare's NHL cards at +16% to +67%: "All of these hockey plays seem to good to be true", then, on two
fixes offered, "#2 - yes" to capping the total stake per forward line, then "Group by lines. L1 (or whatever it's
called, not a hockey guy) - whatever the line.")

**Why the plays look so good.** Checked before changing anything, live on 12-5's Kalshi NHL board (60 slips):
- The legs are not the gap. Each leg's fair value (Novig's book, devigged worst case) against Kalshi's own price on
  the same leg alone, all 120 legs: 0.1 points apart on average, +0.5% a slip. Kalshi's fee is in the EV already.
- The correlation is the gap, and it holds up. Our joint chance is about 1.6x "unrelated" on the median slip;
  Kalshi's combo prices sit much nearer 1.0x. Against every forward pair's games, both seasons (about 240,000 pair
  games): how often both legs hit came out at 1.00-1.03x the model's figure in every band of r (r 0.6 and up: 1.03x,
  the model a little low), 2026-27's games alone the same. Not out of sample: the r's are fitted on these games,
  though each pair's own games carry 1-5% of its r (the rest is the a + b x share average).
- The soft spot: depth skaters' legs. The exchanges price Girgensons 27%, Mikheyev 30%, Gourde 31% for a point and
  J.T. Miller 28% for a goal. Their games say 18% (22 games), 22% (27), 20% (10) and 21% (96, both seasons).
  Girgensons + Mikheyev is +66% at the exchanges' legs, about +15% at their own rates. Not changed (Max took #2 only).
- The real risk: one line, several slips. TB's second line had three cards (Girgensons + Mikheyev $448, Girgensons
  + Gourde $331, Mikheyev + Gourde $245), each sized as if it were the only bet: $1,024 on one line's night.

**What changed.**
- **`nhl_tonight.py line_of(team, a, b)`**, new: the line two skaters share tonight on Daily Faceoff's page,
  "TB F2" (one forward line or defence pair), else "TB PP1" (one power-play unit only), else None (lines not read or
  over 5 days old, a skater not on them, apart).
- **`scan_kalshi.py nhl_candidates`** (Kalshi and ProphetX NHL) and **`scan.py nhl_mate_candidates`** (Novig NHL
  teammates) put it on each slip as `nhl_line` (None with `--no-tonight`). 12-5 live: 59 of the Kalshi board's 60
  slips have one (Fiala + Clarke, a forward with a defenceman on two units, has none).
- **`public/best.html`** (Compare, NHL only): `setLines` makes each line a group: the cards whose slips carry the same
  `nhl_line`. A card with no line joins the cards it shares a skater with on its team (the lines not read, a row
  from before this change). A group of two or more cards may hold, in all, `LINE_CAP` (1.25) x its largest QK.
  `onAny` counts what is in on the group: every Kalshi / Polymarket position, noted bet and imported bet that names
  two of its skaters (so Point + Carlson, PP1, is not counted on TB's F1, though Point is on both). `roomOf` (the
  stake box and Bet button) and `moneyLine` (the card's header) take the smaller of the card's own room and the
  line's: "Nothing in yet · QK $111 · F2 line $443 of $554", or "line full" once the line is spent. The line tag's
  title lists the cards' skaters and the cap. The Bet size column still shows each slip's own QK.
- Why 1.25: Kelly growth with the slips bought together (2M simulated games off the pairs' r's and the legs'
  chances). TB F2's three: $513 together against $437 for the best alone and $975 for the three each alone (1.17x).
  WPG's Scheifele + Vilardi with Scheifele + Connor (one leg shared): 1.12-1.17x. Two slips that only swap the goal
  and the assist (Dvorak + Foerster both ways) share less, about 1.85x, so 1.25 is tight there. The r between two
  skaters who are not a slip's pair (Vilardi's assists with Connor's, 0.40) was assumed, not measured.
- The Kalshi, Novig and ProphetX NHL tabs (`nba_scan.html`) are not changed: their QK is each slip's own.

Checked: `node scripts/compare_line_cap_check.js` (new: Compare in Chromium off stand-in boards and positions: each
card's QK and its line's cap, a card with no line joining F2 through Mikheyev, F1 and PP1 apart, the lines-not-read
fallback by shared skater and team, $100 / a full QK / over the cap on F2 and what the other cards may still take, the
stake box and Bet button at what is left, a PP1 bet leaving F1 alone, NBA untouched), ALL COMPARE LINE CAP CHECKS PASS.
`python3 scripts/nhl_tonight_check.py`, PASS: new, `line_of` on the stand-in page and `nhl_line` on the board's slips.
Three of its checks failed before this change too: they read the live teammates file, and since the daily job added
the ice-time shares the r moves to the last 10 games even with the lines unread (as designed), and Nylander +
Tavares's r rose 0.27 -> 0.43, over the power-play-only cut. The checks now expect the note after "lines not read",
and pin the pair's r in the stand-in file. `kalshi_group_e2e.js`, `kalshi_group_check.js`, `kalshi_shard_check.py`,
`poly_adopt_e2e.js`: PASS (the two e2e checks need `npm ci` first). `python -m py_compile` on every script. Live,
12-5 afternoon: `scan_kalshi.py --league nhl --dry` with the lines tagged (above). Not checked: Compare on a phone; the
Novig NHL board's `nhl_line` live (same function, its check is the Kalshi board's); the 1.25 against results.
## 2026-12-05 session (Novig and Kalshi boards: 10+ lines held to the double-double too)

Max, 12-5, after the Polymarket hold below: asked whether the Novig board and the Kalshi board's 15% floor should
change too, and what was best. The answer was both, Novig first. "Yes".

**Novig board** (`scan.py`, new `dd_hold`, called after `candidates` on the NBA boards, not the Ladder). The alerted
Edey row was the Novig board's tier-7 double-double slip: 10+ PTS and 10+ REB shifted from his main lines
(`shifted`), so "Fair value modelled from the main line" on the Discord message was right for it. Fetch PM put it on
the Polymarket board at that fair (`nvPolyAdopt`). Now each two-leg Over slip of one player with a 10+ points,
rebounds or assists leg is held to his double-double, by the Kalshi board's rule (`price.dd_reconcile`):
- The market is the tighter of Novig's double-double book and Kalshi's (`scan_kalshi.pick_leg`). Kalshi's is read
  once a pass (public), Novig's with one more catalog read (`novig.fetch(stats=("dd",))`, none with `--ddm`). It's
  read from `scan_kalshi.DD_OTHER_MIN` (10%). With no Kalshi market for the game, Novig's own tight book is used.
- His 10+ chances are `price.dd_parts`' (Novig's 10+ line where tight, else shifted), the r's the board's own
  (`price.shrunk_r`). Where the market is lower, each 10+ leg inside a slip takes the lower of its own chance and
  the reconciled one. The slip's chance is scaled by what that does to its joint at its r, so a row's fix or cap
  stays. The row keeps `dd_held` (why) and `dd_mkt`. A fair value only ever goes down.
- A refresh (`refair`) carries the hold: a two-leg row is rebuilt at the r its joint implies, and a tier-7 row's
  shifted legs keep their fair values. The double-double's market is not read again on a refresh.
- `--no-dd-hold` turns it off.

**Kalshi board** (`scan_kalshi.candidates`): his own double-double under `--lo` (15%) was no leg, so nothing held
his 10+ lines (Edey at 13%). It's now read from 10% for the hold only (`dd_elsewhere(..., other=False)`). No
double-double slip comes from it (they keep `--dd-min`, 25%), and same-bet tagging is as before.

The entry below said the Novig board holds nothing and that neither board was changed: both are now changed.

**Checked**, live books about 2 PM CT, no keys, each board both ways in one process on one snapshot:
- Novig NBA board: 7 of 86 slips held, all tier 7. Edey 10+ PTS · 10+ REB +566 to +723 (his double-double 12.7%).
  Tatum 10+ REB · 10+ AST +1918 to +2171; Ausar Thompson's three +493 to +496, +1926 to +2457, +3617 to +4525;
  Avdija +2916 to +2930; Clingan -107 to -103.
- Kalshi NBA board: 1 of 89 slips changed, Edey "10+ points · 8+ rebounds" +319 to +353.
- `node scripts/kalshi_group_e2e.js`, `kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py`,
  `node scripts/poly_adopt_e2e.js`, `poly_grade_check.js`, `python3 scripts/novig_gate_check.py`, `novig_live_check.py`,
  `node scripts/novig_live_server_check.js`, `novig_alerts_check.js`, `nba_ev_formula_check.js`,
  `nba_null_ev_sort_check.js`, `smoke_fv_fallback.js` pass; every Python file compiles. `nba_dk_match_tests.py` not run
  (no `curl_cffi` here; DraftKings matching is untouched).

**Not checked**: a pass with quotes asked on either board, Auto-scan, the Discord alert off a held row, the page.
Three-leg slips (the tier-8 triple-doubles, the 3-leg pass) are not held on the Novig board.

## 2026-12-05 session (Polymarket: 10+ lines held to Kalshi's double-double)

Max, 12-5: a Discord alert, Zach Edey 10+ PTS · 10+ REB on Polymarket at 8.25x, fair +567, +23.6%; kshock: "That 567
fair is definitely lower than every book FV". Asked whether to hold the Polymarket board's 10+ / 10+ slips to Kalshi's
double-double market the way the Kalshi board does: "1) yes".

**What was wrong.** kshock compared the fair with the Yes prices on Pikkit, which carry the vig. A fair should be longer
than all of them, and +567 was. The real gap ran the other way. For a player who never gets 10 assists, 10+ points and
10+ rebounds *is* the double-double. Edey's 10+ lines on Novig (41.1%, 22.7%, r +0.42) make 15.2%. Kalshi's
double-double, 13 / 14 on a tight book that afternoon, says 13.3%. The Kalshi board holds its 10+ lines to the market
(`price.dd_reconcile`, 11-30). The Polymarket board never did: it doesn't read Polymarket's double-double markets, so
`scan_kalshi.candidates` had no double-double to hold to. And this row came off the Novig board through Fetch PM
(`server.js nvPolyAdopt`), carrying the Novig row's fair. The Novig board holds nothing.

- **`scan_kalshi.py`** `DD_OTHER` (None on Kalshi) and `dd_elsewhere`: a board with no double-double of its own reads
  the other exchange's. It's the tighter of Novig's double-double book and Kalshi's (`pick_leg`), from `DD_OTHER_MIN`
  (10%) rather than `--lo` (15%): it's no slip's leg, only what the 10+ lines are held to, and Edey's was 13%. Under
  10%, a cent of the book is a tenth of the price or more: in a dry run Isaiah Stewart's 1.4% double-double held his
  10+ points from +237 to +284. `candidates` holds the 10+ lines to it as on Kalshi (`dd_setup`, `held`, `dd_ref`,
  `dd_held`) but builds no double-double slip from it. `dd_setup` keeps the market's ticker as `dd_id` and, for one
  read off the other exchange, no `ten_ids` (this board's 10+ markets aren't Kalshi's). On the Kalshi board nothing
  changes: `DD_OTHER` is None and `dd_id` is the same ticker `legs["dd"]["id"]` was.
- **`scan_polymarket.py`** `main` sets `K.DD_OTHER` to one read of Kalshi's `KXNBA2D` a scan (public, no key).
  `reprice` (the row's refresh, and the Bet button through `place`) holds the row again with `K.held_again`. A row that
  came with no hold, such as one adopted off another board's slip, is held there for the first time: `holdable` (one
  player's plain Overs, two legs with their r or three with their r's, a 10+ points, rebounds or assists leg) and
  `dd_hold_ref` (Kalshi's double-double, his 10+ chances off Novig by `price.dd_parts`, the boards' own r's). So a Bet
  is refused where the held fair leaves no edge. The alert and Compare still show an adopted row at the Novig board's
  fair until the row is refreshed.

**Checked**, live books about 1:30 PM CT, no keys:
- The Polymarket NBA board, both ways in one process on one snapshot: 5 of 88 slips changed. Edey "10+ points · 8+
  rebounds" +319 to +344 (double-double 13.3% against his lines' 15.2%), Queta "10+ points · 8+ rebounds" +279 to
  +290 and "10+ points · 20+ PRA" +191 to +197, two Clingan rows unchanged (his market sits above his lines).
- Refresh through `reprice`: Edey's held row stays +344 where an unheld refresh goes back to +319. As an adopted row
  with no hold it goes +319 to +344. The alert's own slip, 10+ PTS · 10+ REB on Polymarket's markets, goes +572 to
  +684: +5.3% at 8.25x, not +23.6%. A row with no 10+ leg isn't touched.
- `node scripts/kalshi_group_e2e.js`, `node scripts/kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py`,
  `node scripts/poly_adopt_e2e.js`, `node scripts/poly_grade_check.js` pass; every Python file compiles.

**Not checked**: a Polymarket pass with quotes asked, the Bet button, the page after a refresh. Most of Edey's gap is
Kalshi's double-double falling since the alert (about 15.5c to buy at 1:23, 13 / 14 by 1:30). The hold at 1:06 would
have moved the fair far less. The Novig board still prices 10+ / 10+ off its two lines alone. The Kalshi board reads its
own double-double only from `--lo` (15%), so Edey at 13% isn't held there either. Neither was changed.

## 2026-12-05 session (Compare: Polymarket's Bet on a slip another book found)

(Max, 12-5, after the link fix: "Still no link. Don't see a way to bet with poly either on that SGP", then "I refreshed
and it worked. But doesn't let me bet through site".)

**Why there was no Bet button.** Compare's Bet button for Kalshi and Polymarket buys a row on that book's own board
(`/api/nba/poly-bet` takes the board and the row's key). Zach Edey's 10+ PTS · 10+ REB had a Polymarket price only
from Fetch PM on the Novig slip (`scan_books.on_polymarket`), kept by the legs' signature with no Polymarket row
behind it. The Polymarket board's own pass hadn't found that slip, so the page fell back to the "I bet" note.

- **`scan_books.py`** `on_polymarket`: the price comes back with `legs`, the Polymarket markets and sides it asked.
- **`server.js`** `nvPolyAdopt(league, row, e)`, called from `nvBooksFetch`: a Polymarket price asked off another
  book's NBA slip puts that slip on the Polymarket NBA board (`kalshipolynbaall`) as a row of its own. Its key is
  `pm:` plus the market slugs, and the row is marked `adopted` with the board it came from. The row is the asking row
  with Polymarket's markets for its legs (each leg keeps its Novig id as `nv`, so the line on Compare stays one
  line), and its price and EV are worked out at the asking row's fair value. Compare's Polymarket price then names
  that board and key (`/api/nba/best`), and the usual Bet button shows. Only slips that `scan_polymarket.place`
  re-reads the way it re-reads its own NBA rows are added: one player's props, every leg an Over (its NBA re-read has
  no Under), two legs with their r or three with their three r's, and a fair value. Others keep the price and link
  with no Bet button. A row the board's own pass priced is never replaced. The next pass of that board that runs to
  its end takes the added row off unless the pass finds the slip itself. Not added to `seen`, so the paper account
  doesn't count it.
- The Bet itself is unchanged: `scan_polymarket.place` reads every leg again and buys only at the price shown or
  better (within 1%) and above fair. The server's wrong-side switch still applies.

**Checked**: new `node scripts/poly_adopt_e2e.js`. It runs a real server with the stand-in scripts and a saved
Novig NBA board. Fetch PM on the Novig slip puts it on the Polymarket board. Compare's Polymarket price names that
board and key, keeps the game's link, and the fair value stays the Novig row's. Polymarket's Bet passes
`scan_polymarket.py --bet` the Polymarket markets, both bought. An Under slip keeps its price with no board row.
The stand-in (`scripts/fixtures/kalshi_group_stub.py`) answers `scan_books.py` with a file's contents and logs a
bet's legs. `scan_polymarket.reprice` ran by hand on a row built this way, with Polymarket and Novig faked: it
re-reads both legs and the slip's chance. Also PASS: `kalshi_group_e2e.js`, `kalshi_group_check.js`,
`kalshi_shard_check.py`, `bet_books_e2e.js`, `paper_check.js`, `pikkit_sync_check.js`, `py_compile`.
**Not checked**: a real Polymarket bet on such a row; the live server. NFL, CBB and CFB slips are not added: their
Polymarket re-read keeps each leg's source and side, which another book's row does not carry in the same form.

## 2026-12-05 session (Compare: "no connection" after Fetch PM; Polymarket's price as a link)

(Max, 12-5, Compare, Zach Edey 10+ PTS · 10+ REB opened: "No connection? Also, poly isn't a link".)

**"no connection"** was not the Discord button's: it is the message beside it, from Fetch PM (or Fetch Pikkit).
A slip's fetch can take one to three minutes (its own book asked again, up to 90 s, then the other books, up to
100 s; Novig was busy with another board). The phone gives up on a request that long ("Load failed", as Pikkit's
sync did earlier today) and the page said "no connection", while the server went on: the Polymarket price on the
screenshot came in a minute later.

- **`server.js`**: `nvReplySoon(req, res, tag)`. A Fetch PM (`/api/nba/books-fetch`) or Fetch Pikkit
  (`/api/nba/pikkit-sgp`) asked with `soon: true` that is still going after `PIKKIT_ROUTE_MS` (25 s) is answered
  `202 { pending: true }` and goes on. How it ended is kept in `NV_LATE` ("pm|" or "pk|" + board + key: still going,
  or the error) and `/api/nba/best` gives it as `late` (`nvLateNow`, the last 10 minutes). Without `soon` (the
  scanner tabs) both answer when done, as before.
- **`public/best.html`**: `fetchPm` / `fetchPk` send `soon`. A pending answer, or a request the phone gave up on,
  keeps the button at "Fetching…" and the page reads the board every 4 s (`WAIT`); `lateCheck` gives the button
  back when `late` says it ended, with its error if any. The server having no word of it after 30 s: "no answer
  from the server: press it again". Each message now names its button ("Fetch PM: …", "Pikkit: …").

**Polymarket not a link.** A Polymarket price asked off another book's slip (Fetch PM on a Novig row,
`scan_books.on_polymarket`) carried no URL; only one off Polymarket's own board did (`scan_polymarket.tidy`). Now
the game's page from the first leg's event slug: `scan_polymarket.game_url(slug)` (also used by `tidy`). The link is
the game's page, not the slip: Polymarket has no link that opens a combo. Prices already kept without one stay
plain text until the slip is fetched again.

**Checked**: `node scripts/kalshi_group_e2e.js` (new: a slow Fetch PM asked with `soon` is answered pending, `late`
says still going, then ended with no error; without `soon` it answers when done; the stub's `scan_books.py` takes
3 s while `STUB_LOG.slow` is there), `node scripts/kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py`,
`node scripts/bet_books_e2e.js`, all PASS. `on_polymarket` run by hand with Polymarket's calls stubbed: the price
comes back with `https://polymarket.us/sports/nba/<event slug>`. `best.html`'s script parses (`node --check`).
**Not checked**: on the phone, against the live server; that Polymarket's game page opens at the event slug read
from a prop market (the same URL shape the Polymarket board already links to); the Discord button itself was not
touched.

## 2026-12-05 session (NHL teammates: the r by how much a pair plays together)

(Max, 12-5, after Compare's Lafreniere + Zibanejad and Arvidsson + Finnie cards, on two lines tonight but on one
power-play unit: "yes" to weighting the r toward recent games and giving pairs who share only the power play a
lower r.)

**What was wrong.** A pair's r was shrunk toward one average for its positions and ice time, the same for
linemates and for two skaters who are never on together. The NHL's shift charts (both seasons, every situation)
show how much that matters: two forwards' own r (goal + assist, 40+ games together) runs 0.00 under 5% of their
ice time together and 0.45 over 70%, about `0.60 x share`. Ice time adds nothing once the share is in (R² 0.212
with or without it). On 2026-27's games the old r's put both legs hitting 7-10% too often for pairs rarely
together and 13-22% too rarely for linemates; the new ones are within about 5% (goal + assist, 1+ point each),
still a little low for heavy linemates. At 2+ points each: old +25% / -17%, new +7% / -6%. Not out of sample:
both models were fitted on these seasons; the new one adds two numbers per kind of slip.

- **`scripts/nhl_fetch_correlations.py`**: `shift_shares` reads each finished regular-season game's shift chart
  (api.nhle.com, this season and last) once, and keeps each pair's seconds together and the lighter one's
  seconds by season, and its last 10 games together, in `public/data/nhl_shift_shares.json` (new, about 4 MB;
  the daily job adds the day's games). A game the NHL has posted no chart for (140 of 2026-27's first 463 on
  12-5) is asked again for 7 days, then left out. `game_shares` (one chart), `pair_share` (both seasons weighted
  as the r's games are, and lately). `build_teammates(logs, season, SH)`: each average is now `a + b x share`,
  fitted per kind, lines and positions (`priors.values[..]["share"]`); each pair is shrunk toward it at its own
  share, and carries `"share": [both seasons, last 10 games, games]`. A pair with no chart together keeps the
  ice-time average. With the share in, the leftover spread between pairs (tau) falls to about 0.03, so a pair's
  own games count for less than before. `--no-fetch` and `--moneypuck` read no charts.
- **Tonight** (`nhl_tonight.py`): `unit(team, a, b)` gives (same line, same power-play unit) off Daily Faceoff's
  page; `SHARE_RANGE`, the middle 80% of a pair's share in its last game by that status (12-5, all 32 teams: two
  forwards on one line 50-88%, one line and one unit 72-94%, one unit only 5-38%, neither 0-15%; a forward with a
  defenceman on one unit 26-66%, not 16-48%); `share_tonight` holds the pair's last-10-games share inside
  tonight's range (the range's middle with none of its own), or, with the lines not read, takes the last 10
  games as they are.
- **`scan.py nhl_share_r`**: moves a pair's r by `b x (tonight's share - its usual share)`; a pair with no r of
  its own gets `a + b x tonight's share`. Used by `nhl_mate_r` (Novig NHL teammates) and `scan_kalshi.py
  nhl_candidates` (Kalshi and ProphetX NHL), before the `--mate-r` cut, so a pair on one power-play unit only now
  usually falls under it. The note is added to the row's `tonight` ("r +0.43 → +0.35, 59% of ice time together
  tonight (usually 72%)"), shown in the title of the slip's lines tag (`legtext.js nhlTonight`). A teammates file
  without the share averages (before the daily job has run) leaves the r as it was.
- What it does to 12-5's boards (live, the new file built here, not committed): the Kalshi NHL board 158 slips
  (was 99); r's of established lines up (Nylander + Tavares were 0.27 at the old file, Laferriere + Kempe 0.24 →
  0.57 on one line and unit tonight, Scheifele + Connor 2+ points each 0.67), pairs together lately but not over
  the season up (Raymond + Copp 0.14 → 0.48, F1 tonight), Nylander + Tavares 0.43 → 0.35 (59% together lately).
  The Novig NHL board's teammates 259 → 607 slips, median r 0.31: more linemate pairs clear the 0.20 cut, so its
  pass asks Novig for more quotes. Brand-new line combinations (no games together) are priced at the linemates'
  average for tonight's status (about 0.56 for one line and unit, points + points).

Checked: `python3 scripts/nhl_tonight_check.py` (29 checks, new among them: `share_tonight`'s ranges, `nhl_share_r` with the
lines read, one unit only, not read, an old file; `game_shares` on a stand-in chart, `pair_share`'s weights; the
Kalshi board with share averages, one unit only under the cut, one line noted), PASS. `python -m py_compile` on
every script. The calibration above (a script in the session's scratchpad, not in the repo). Live dry runs of the
Kalshi and Novig NHL boards on the new file. Not checked: the daily job's own run (it builds the new file and the
shares file on its first run, about 1,800 charts, about a minute); the tonight adjustment against results (there
is no record of Daily Faceoff's past lines to test it on).

## 2026-12-05 session (NHL teammates: tonight's lines)

(Max, 12-5, Compare's NHL card, Nylander + Tavares, Slafkovsky + Caufield, Landeskog + Nelson, Reinhart + Verhaeghe,
Meier + Hischier: "Are these actually correlated bets? They play together?", then, on reading the day's lines off
Daily Faceoff before each pass and flagging or dropping a pair not on one line or power-play unit: "Yes please")

The teammates file says who has played together this season (MoneyPuck's 5-on-5 lines). It can't see today's line
change. On 12-5 Landeskog + Nelson (COL: F2 and F1, PP1 and PP2) and Reinhart + Verhaeghe (FLA: F1 and F2, PP1 and
PP2) were apart on Daily Faceoff's page and still on Compare at +10.9% and +9.9%.

- **`.claude/skills/nba-sgp-fv/nhl_tonight.py`, new.** Reads a team's page on Daily Faceoff
  (`dailyfaceoff.com/teams/<team>/line-combinations`). The page carries its lines as data (the `__NEXT_DATA__`
  script: each player's group, f1-f4, d1-d3, pp1-pp2, ir; when they were updated and who reported them).
  `together(team, a, b)` gives:
  - True: one forward line or defence pair tonight, or one power-play unit (Meier F1 + Hischier F2 are both on PP1).
  - False: two forwards or two defencemen on neither; or one not in the lineup (injured, scratched, off the page).
  - None, kept as before: the page not read, lines over 5 days old (`STALE_H`; a team's last game's lines stand until
    it plays again, MTL's on 12-5 were 12-2's), or a forward with a defenceman, both in, on different power-play units.
    The page doesn't say which forwards a defence pair plays with, and the Kalshi board has kept those pairs on their
    own r since 12-3 (McDavid + Bouchard).
  Each page is read once every 20 minutes (`NHL_LINES_TTL_MIN`), kept beside the boards (`NBA_DATA_DIR/nhl_lines/`)
  so the scans share one read; on a failed read the last copy is used while it is under 5 days old.
  `python3 nhl_tonight.py TOR MTL` prints the lines as read.
- **Kalshi NHL (`kalshinhl`) and ProphetX NHL (`pxnhl`)**: `scan_kalshi.py nhl_candidates`, after the season's line
  share (`nhl_together`), drops a pair `together` calls False and says so on stderr ("NHL: Sam Reinhart + Carter
  Verhaeghe dropped: apart tonight: F1/F2 · Daily Faceoff, 25h ago"). The pass's summary line counts them. `--no-tonight`
  turns it off. ProphetX runs the same function.
- **Novig NHL (`nhl`, teammates rows)**: `scan.py nhl_mate_candidates` the same, once per pair. This board had no
  season line check: it asked any two teammates at the positions' average r (0.20 for two forwards at 17 minutes),
  so most of its drops are third-liners with first-liners. `--no-tonight` here too.
- Each slip carries `tonight` (the note) and `tonight_ok` (True or None). `public/utils/legtext.js nhlTonight(c)`
  shortens it for under the slip: "F2 tonight", "PP1 tonight", "F2, PP1 tonight (GTD)", "F1+D1 tonight?" (amber,
  not judged), "lines ?" (amber, not read); the whole note, with the source and its age, is the title.
  `public/best.html` (Compare, after the r) and `public/nba_scan.html` (`slipCells`, after the r).
- A row is checked when a pass builds it. A ↻ or Rescan reprices it without reading the lines again; the next pass
  drops it if the pair has split.

Checked: `python3 scripts/nhl_tonight_check.py` (new: the verdicts on a stand-in page, old lines, a failed read with and
without a kept copy, and `scan_kalshi.nhl_candidates` on a stand-in Kalshi board with the pair together, apart, the page
unread and `--no-tonight`), PASS. `python -m py_compile` on every script. `kalshi_shard_check.py`,
`kalshi_group_check.js`, `kalshi_group_e2e.js`, `bet_books_e2e.js`: PASS. `nhlTonight` run in node on each kind of note.
Live, 12-5 morning: Daily Faceoff's pages read for TOR, MTL, COL, FLA, NJ (the lines above); `scan_kalshi.py --league
nhl --dry` (836 pairs, 19 dropped on tonight's lines, among them Landeskog + Nelson and Reinhart + Verhaeghe; 99
slips); `scan.nhl_mate_candidates` on Novig's live NHL book (259 slips, every one with a note; the dropped "not in
the lineup" names were real: Joshua off TOR's page, Kucherov and Cirelli day-to-day). Not checked: the pages on a
phone; Daily Faceoff from Railway (if it refuses the server, every pair is kept with "lines ?", as before).

## 2026-12-05 session (Compare: a slip's bets on one line)

(Max, 12-5, a screenshot of Clingan's 13+ PTS · 12+ REB slip with four "In:" lines: "it's busy. To many bets. Looks bad")

- `public/best.html`: a slip's bets are one line now, `mineLine()`: the total in, the average price (stake-weighted
  decimal, so it pays what the bets pay together), the books, and how many bets. Clingan's four ($213, $100, $100,
  $130 on ProphetX) read `In: $543 at +231 · ProphetX · 4 bets`. One bet reads as before but without the decimal
  (`In: $213 at +246 · ProphetX`). Each bet, with its price and legs, is in the line's title. `betText` (one line a
  bet) is gone. The card's header line (`$543 in · $230 over QK $313`) is unchanged.

Checked: the page's script parses (`node --check` on the extracted `<script>`); `mineLine` run in node on Clingan's
four bets, on one bet and on none. Not checked: the page on a phone (no check script covers Compare's slip rows).

## 2026-12-05 session (ProphetX CBB, on its tab and on Compare)
Max, 12-5, a screenshot of Compare's CBB (EMU @ BALL, both team totals Under, a Novig price and dashes under Kalshi and
Polymarket): "Add px for cbb. Same scans".

- **ProphetX CBB, a new board** (`pxcbb`): the Novig CBB board's slips (`scan.cfb_candidates` with `--league cbb`, the
  CBB tab's and Compare's), asked as ProphetX parlays, the way ProphetX CFB asks the CFB tab's.
  - `scan_prophetx.py`: `px_cbb_games` reads ProphetX's college basketball games (tournament 648, its public market
    data, no key, the next 36 hours) through `px_cfb_games`, which now takes the tournament, window and cache.
    `cfb_candidates(a, sport)` builds either college board. `--league cbb`; `--requote` reads the slip again by its key.
  - `scan_kalshi.py` `cfb_candidates(a, sport="cfb")`: `sport` names the Novig board whose slips are matched to the
    other site's lines. Kalshi and Polymarket call it as before (CFB). A leg the Novig board priced off Pinnacle keeps
    `src` "pinnacle" (only CBB's first-half legs are).
  - **ProphetX lists no college team totals** (12-5: spread, total, moneyline and the first half's on all 112 games, no
    team total). So the CBB tab's team-total slips, like the EMU @ BALL ones in the screenshot, still have no ProphetX
    price. What it asks: the favourite's spread with the Over, the underdog's with the Under, and the first-half spread
    with the game's (none today: Novig's own CBB board has no first-half slip on today's slate either).
- **Server** (`server.js`): `pxcbb` in `nvPx`, `NV_PY_LEAGUE`, `NV_OWN_SCRIPT`, `NV_LEAGUES`. Compare's CBB lists
  ProphetX (`NV_BEST.cbb`), so Fetch all is 4 there. Auto-scan can run ProphetX CBB (`NV_CYCLE_MARKETS.prophetx`,
  `NV_AUTO_SPORTS.prophetx`); pick the CBB chip under ProphetX on the Scanner tab. A ProphetX CBB bet from Pikkit is filed
  under `pxcbb` (`nvExportBoard`).
- **Pages**: the ProphetX CBB tab with its footer and the CBB filters less "With a team total" (`public/nba_scan.html`);
  the board name (`boardnames.js`, `open_bets.html`, `bet_review.html`); Compare's and the Scanner tab's text.
- **Small fix** (`public/best.html`): Compare's empty board read "Press Fetch all ${bks().length}" as written. It
  shows the number now.
- **Checked**:
  - `scan_prophetx.py --league cbb --dry` on the live slate: 222 slips on 111 of Novig's 112 games, every leg priced off
    Novig. Six were asked of ProphetX's public quote for $100, nothing bought: each came back a little under fair
    (PROV −5.5 + Over 142.5: fair +316, ProphetX +291; HC +7.5 + Under 141.5: +316 / +287), so the sides are right.
  - After the change, Kalshi CFB dry: 51 slips; ProphetX CFB dry: 56.
  - `node scripts/kalshi_group_e2e.js` (its CBB check now expects four books, and a `scan_prophetx.py --league cbb`
    pass), `node scripts/kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py`, `node scripts/bet_books_e2e.js`,
    `node scripts/pikkit_sync_check.js`, `node scripts/paper_check.js`, `node scripts/novig_alerts_check.js` all pass.
    `py_compile` passes.
  - In a phone-sized browser (Playwright): the ProphetX page shows the CBB tab, its filter and footer. Compare's CBB shows
    the ProphetX column and "Fetch all 4". No page errors.
- **Not checked**: a live ProphetX CBB pass on the server, and that Compare puts a live ProphetX row on the same line as
  Novig's (it should: each leg keeps Novig's outcome id, as on CFB).

## 2026-12-05 session ("I bet" notes Pikkit never had, let go after 24 hours)
Max, 12-5: "So if I click I bet and after 24 hours it can't find a match, you can delete it. I prob didn't bet it.
Is it smart enough to understand that". It was not: a note Pikkit never matched stayed in the ledger with no result.

- `server.js` `nvPikkitUnbet` (run by each Pikkit sync, after the notes are matched): a Novig or ProphetX "I bet"
  note made over 24 hours ago (`NV_UNBET_MS`), not matched to a bet of Pikkit's and with no result set by hand, is
  let go from the ledger and the database. The log names each one. It runs only when the sync:
  - was not cut short by Pikkit's budget;
  - had every book in what it read named (a bet on a book not named could be the note's);
  - read back past the note's time (the week's read went back that far, or reached the account's first bet).
  The note is checked against every bet the sync read, any league, single or parlay, not only the ones kept. So a
  note of a bet Pikkit has that this tool doesn't keep (Novig NHL, say) is not let go.
- The device keeps its notes until three days past the game and sends them again. A note let go is remembered
  with the session for two weeks (`pikkit.unbet`), so `nvLedgerNote` doesn't take it back and `nvOpenBets` doesn't
  show it on My bets.
- `public/open_bets.html`: the sync's line says how many notes went.
- **Checked**: `node scripts/pikkit_sync_check.js`, new part 6. Of five notes, the 30-hour-old one Pikkit never had
  goes and is named in the log. The one Pikkit has is matched and won. Kept: one made 2 hours ago, one graded by
  hand, and a Novig NHL note whose bet Pikkit has. Sent again by the device, the deleted note doesn't come back, and
  My bets doesn't show it. With the match against every bet turned off the NHL note goes, without the memory the
  note comes back, and without the My bets filter it is shown: each fails the check. `bet_books_e2e.js`,
  `kalshi_group_e2e.js`, `kalshi_group_check.js`, `poly_grade_check.js` and `paper_check.js` pass.
- **Not checked**: against Pikkit itself. A real bet whose Pikkit copy can't be matched to the note (its legs worded
  so the two don't compare, and the price more than 3% apart) would be let go. Pikkit's own copy of it stays.
## 2026-12-05 session (paper account: SAS @ DAL tickets void, and four tickets on one bet)
Max, 12-5: four Kalshi SAS @ DAL tickets of 12-4 on My bets show VOID, "a push, or a leg not found". Then "didn't
that break the rules? 4-5 bets on the same bet practically".

**The voids.** Kalshi names the Spurs "SAS"; ESPN's scoreboard says "SA". `findTeam` (`boxScores.js`) matched a
team only by ESPN's own code or a name, and a 3-letter code gets no partial match, so neither leg was found and the
slip went void once every game of the day was final. Read off ESPN, all four lost: the 1H total was 111 (under
114.5 and 116.5), SAS scored 129. PHI @ ATL graded fine because those codes are the same on both.
- `boxScores.js`: `ESPN_CODE`, the books' codes ESPN spells otherwise (NBA SAS, NYK, GSW, NOP, UTA, WAS, PHO; NHL
  TBL, NJD, SJS, LAK; NFL JAC). `findTeam` also tries that code.
- `paperTrade.js`: once (`S.regradedCodes`), on load, every ticket voided "a push, or a leg not found" is opened
  again and graded on the next round. A real push comes back void. The four SAS @ DAL tickets should come back
  lost, $251 in all.

**Four tickets on one bet.** The rules didn't stop them: they hold one ticket per player and stat and side, and a
game line has no player, so `legOwners` gave a game-line slip no owners and the rule never fired. The game limit
was taken off on 12-4 on the reasoning that "the strongest tie is within a player, which the two rules above still
hold"; for game lines nothing held. The four were the same two bets (SAS 1H total over, SAS team total over) at
the four line pairs.
- `paperTrade.js` `legOwners`: a game line's leg belongs to its team (`sas|tt|over`, the team off the leg's text
  by `box.legTeam`), or to the game for a total (`@game|h1tot|over`). The same-leg rule then holds a stat and
  side on one game once, as on a player: of the four, the best (Over 114.5 1H / TT Over 117.5, +6.0%) is taken.
  The other side (unders) and other games are their own. `ownersOf` reads an open ticket's owners again, so
  tickets taken before this count too. `boxScores.js` exports `GAME` and `legTeam`.
- **Checked**: `node scripts/paper_check.js` (with `npm ci`), ALL PAPER CHECKS PASS, with five new checks (four
  overs on one game's total, one taken; the same lines on another game taken; the once-only regrade). The real
  `box.got` against ESPN for SAS @ DAL of 12-4: void before, lost after.
- **Not checked**: the deployed account's file. The ESPN codes for NFL and NHL are from ESPN's usual codes, not
  read against every book's slips.

## 2026-12-05 session (Pikkit sync, part 2: a read cut short keeps what it read)
Max, 12-5, after the change below was deployed: "Failed again" (My bets: "Pikkit not synced: Load failed.").

The logs after the deploy (12:37 UTC) still showed every sync, the server's own and the page's, the owner's and
Kshock's, refused "Pikkit's budget is used (60 asks in 5 min)". The line reads were held to 45, so the syncs
themselves were filling the budget. With the sync's asks going first, that got worse.
- **A sync refused part way kept nothing, and the next one started again at page one.** Kshock's session (connected
  12-4 18:10) had never finished its first sync, which reads every bet Pikkit has, up to 500 pages, in one go. Every
  try (each page load, now each timer run) read pages until the budget ran out, then threw them all away.
- **Book and league names: up to 60 asks every sync.** A name a bet's detail never gives was asked again every sync.
- **"Load failed"**: the page's sync now waited up to a minute an ask, and the phone gave up on the request.

The fix (`server.js`, `public/open_bets.html`):
- `nvPikkitPages`: a read the budget cuts short keeps the pages it read (`rows.cut`), and says where to go on (`rows.next`).
- `nvPikkitSync`: the open bets and the last week first, at the sync's turn. If the week is cut short, what was read
  is kept and the sync says `cut`. The whole history (a new session's first sync, or after a reconnect) is now read
  8 pages a sync (`NV_PIKKIT_BACK_PAGES`) from where the last one stopped (`pikkit.backOff`, kept with the session),
  at the line reads' turn, so it never holds the budget. Done when it reaches the last page (`pikkit.backfilled`).
- `nvPikkitName`: at most 10 asks a sync (`NV_PIKKIT_NAMES`). A book or league asked and still not named is not
  asked again for 12 hours (`pikkit.unnamed`). Running out of budget ends the asking, and the sync goes on.
- `nvPikkitSyncAll` (the timer): a sync cut short, or still reading the history, is run again at the next turn (15 min).
- `POST /api/nba/pikkit-sync` answers within 25 s (`PIKKIT_ROUTE_MS`). A longer sync goes on on the server and the
  answer says `pending`. The page then says "Pikkit is syncing" and asks again in 30 s, up to 6 times. It also says
  when a sync was cut short, and how far into the history it has read.
- **Checked**: `node scripts/pikkit_sync_check.js`, extended. The page gets "pending" in 3 s while the sync waits
  20 s on the budget, then keeps the bet. A new session's 25-page history with the budget running out on page 3
  keeps the 40 bets read and offset 40. The next sync reads offsets 40 to 180 and keeps 200 bets.
  `node scripts/bet_books_e2e.js`, `kalshi_group_e2e.js`, `kalshi_group_check.js`, `poly_grade_check.js` and
  `paper_check.js` pass. The page's script parses.
- **Not checked**: against Pikkit itself. That Kshock's history read is what filled the budget is a reading of the
  logs (the server does not log which kind of ask it sent). The sync now holds at most ~12 asks at the sync's turn,
  plus up to 10 for names, whatever else is asking. Kshock's history comes in 160 bets a sync, so a long history
  takes some hours.

## 2026-12-05 session (Pikkit sync starved: Novig and ProphetX bets with no result)
Max, 12-5: ProphetX bets of 12-4 on My bets, "Aren't graded", then "Novig missing a lot of bets from Pikkit too".

What the server's logs showed: the last Pikkit sync that ran was 12-4 at 00:04 UTC. From 04:56 UTC on, nearly every
sync was refused "Pikkit's budget is used (60 asks in 5 min)". Novig and ProphetX bets get their result, and Pikkit's
copy of a bet, only from that sync, so nothing new came in for a day and a half. Two causes:
- **The line reads used the whole budget.** The scans' urgent player-line reads (a price waiting on a player,
  `/api/internal/pikkit-lines`) could use all 60 asks in any 5 minutes. A sync's ask gave up if it would wait over 15 s.
- **The sync ran only when Open bets was opened.** Nothing synced on its own.

The fix (`server.js`):
- `nvPkPace`: a third kind of ask, `'sync'` (the sync runs inside `NV_PK_ALS.run('sync', …)`). The line reads now use
  at most the budget less `nvPkRoom()` (a quarter of it, at least 5: 45 of 60). The read-ahead still uses half. A
  sync's asks may use the whole budget and go ahead of any line read that is waiting. They wait up to a minute
  (`NV_PK_SYNC_WAIT_MS`) for room before giving up. The budget itself, the 429 and 403 pauses are unchanged.
- `nvPikkitSyncRun` (one sync a book at a time, for the route and the timer) and `nvPikkitSyncAll`: every book with
  a Pikkit session (the owner's and each member's) is synced every `PIKKIT_SYNC_MIN` minutes (15), and 2 minutes
  after a start. A book the page synced in that time is skipped, and so is a session Pikkit refused.
- The first sync to run reads the last week, so the bets of 12-4 should come in with their results on the first
  sync after the deploy. Nothing else is needed.
- **Checked**: new `node scripts/pikkit_sync_check.js` (the server against a stand-in Pikkit with one settled
  ProphetX NBA parlay). With the budget full and room again in 20 s, the sync waits and keeps the bet as won. With
  45 asks used, the sync runs and a line read is then refused. With no page, the server syncs on its own. On the old
  `server.js` it fails five of seven, the first with the logs' own "budget is used" message. `node scripts/bet_books_e2e.js`,
  `kalshi_group_e2e.js`, `kalshi_group_check.js`, `poly_grade_check.js` and `paper_check.js` pass.
- **Not checked**: the deployed server against Pikkit itself. Line reads now get 45 asks in 5 minutes, not 60, so a
  scan may wait on Pikkit's lines a little more often (a leg then priced without them, as when Pikkit is slow).
  A sync every 15 minutes adds about 15 asks a book.

## 2026-12-04 session (CFB: no long shots)
Max, 12-4: "Remove long shots (+500) from ever fetching for CFB" / "FV<500".

- `scan.py` `cfb_candidates`: a college football slip whose fair value is +500 or longer is dropped before the pass's cut (`CFB_MAX_FAIR = 500`; the fair value is `sgp.american(j)`, as the boards show it). It is never asked. The Kalshi, Polymarket and ProphetX CFB boards build from this list (`scan_kalshi.cfb_candidates`), so the rule holds on all four books. CBB is not touched.
  - Mostly the underdog moneyline with the Under (and with his team total Over), and the alt Under near +230.
  - An alt row whose main row was a long shot goes with it.
- `public/nba_scan.html`: the four CFB footers say so.
- **Checked** (dry, live slate, nothing asked): Novig CFB 115 → 76 slips (stopped before its first quote); Kalshi 108 → 74; Polymarket 97 → 66; ProphetX 115 → 76. The longest fair value left on any of them is +475. `py_compile` passes.
- **Not checked**: a live pass.

## 2026-12-04 session (CFB on every book and on Compare)
Max, 12-4: "Add cfb everywhere and to compare tab".

- **Kalshi CFB is in Auto-scan** (`server.js`: `NV_AUTO_SPORTS.kalshi`, `NV_CYCLE_MARKETS.kalshi.cfb`). It was Fetch only. Its tab's tip says so (`public/nba_scan.html`).
- **Polymarket CFB, a new board** (`kalshipolycfb`).
  - The Novig CFB board's slips, asked as Polymarket combos, the same way Polymarket CBB borrows Kalshi's CBB builder.
  - `scan_kalshi.py`: Kalshi's CFB market read is split out of `cfb_candidates` into `cfb_games(a)`. Each game now carries its own `"day"`. Before, the matcher took the day from the first 7 letters of Kalshi's game code. Kalshi's slips are the same: 108 on the live slate.
  - `scan_polymarket.py`: `cfb_rows(a)` puts Polymarket's college games in that shape, and `K.cfb_games` is swapped for it as `K.cbb_games` is.
    - The markets: the winner, spread, total, team total, first-half spread and first-half total (`CFB_LINES`).
    - The winner market is a row for each team. A spread "X +7.5" is the row "the other team wins by over 7.5" on the market's short side (`INV`), as `nfl_line_rows` makes them.
    - `COLLEGE = ("cbb", "cfb")`: a CFB leg keeps Novig's fair value. `poly_check` holds each leg to Polymarket's own book before a price is asked, on a refresh and before a bet, as CBB's are.
    - `MAX["cfb"]` is 120 and `AHEAD_S["cfb"]` is 8 days. Polymarket lists Saturday's games and the next week's (Army–Navy, 12-12).
- **ProphetX CFB, a new board** (`pxcfb`).
  - `scan_prophetx.py`: `px_cfb_games` reads ProphetX's college games (tournament 27653, its public market data, no key) through `px_nfl` / `px_nfl_games` with `CFB_SUB`, into the same shape. `cfb_candidates` makes each leg its side's line id (`px_leg`).
  - `--league cfb`; `--requote` reads the slip again by its key. The first-half moneyline is left out, as on Kalshi.
- **Compare has CFB** (`NV_BEST.cfb`: Novig `cfb`, Kalshi `kalshicfb`, Polymarket `kalshipolycfb`, ProphetX `pxcfb`; `public/best.html`: the CFB button, and a saved CFB choice is kept).
  - Every book's CFB row keeps Novig's outcome id on each leg (`nv`). So `nvSigs` puts the same slip on one line across the four books, as long as the legs sit on the same lines.
- **Server wiring** (`server.js`):
  - Both boards are in `NV_PY_LEAGUE`, `NV_OWN_SCRIPT` and `NV_LEAGUES`.
  - `nvPx` includes `pxcfb`. A ProphetX board's `--league` is now its name less `px`, for every board but NBA.
  - Auto-scan: `NV_AUTO_SPORTS` and `NV_CYCLE_MARKETS` add CFB for Polymarket and ProphetX. The Scanner tab's chips follow those.
  - `nvExportBoard`: a ProphetX CFB bet from Pikkit is filed under `pxcfb`.
- **Bets: CFB is kept again** (`NV_KEEP_LG`). Pikkit's Novig and ProphetX CFB parlays and Kalshi's CFB history were let go since 12-3 (Max: "lets just keep NFL, soccer, nba and cbb"). The tool prices CFB on every book again, so those bets are its own. Bets the sync let go before should come back on the next Pikkit sync (not checked).
- **Pages**:
  - The Polymarket CFB and ProphetX CFB tabs (`public/nba_scan.html`), each with its own footer and the Kalshi CFB filters (`PAIR_OPTS`). `PX` includes `pxcfb`.
  - The board names in `public/utils/boardnames.js`, `public/open_bets.html` and `public/bet_review.html`.
  - The Scanner tab's text.
- **Checked**:
  - Polymarket CFB, dry, against the live listing: 97 slips on 11 of its 20 games, every leg priced off Novig, 93 with a sell leg. Nothing was asked.
    - The 9 games left out are FCS playoff games Novig doesn't list and Army–Navy (12-12).
    - Each leg's market was printed beside its question. Liberty −10.5 is a sell of "Jacksonville State cover 10.5". The Unders are sells of the Over. The team totals are on the right team's market.
  - ProphetX CFB, dry: 115 slips. Six were asked of ProphetX's public quote, one of each shape, for $100. Nothing is bought there. Each came back near fair (JVST ML + Under 50.5: fair +857, ProphetX +891; LIB −11.5 + Over: +260 / +248), so the sides are right.
  - Kalshi CFB, dry, after the split: 108 slips.
  - `node scripts/kalshi_group_e2e.js`, `node scripts/kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py`, `node scripts/bet_books_e2e.js`, `node scripts/paper_check.js`, `python3 scripts/line_key_check.py`, `node scripts/line_key_check.js`, `node scripts/novig_alerts_check.js`, `node scripts/poly_grade_check.js`, `python3 scripts/poly_history_check.py` all pass. `py_compile` passes on every script.
  - The server with the stand-in scripts: a Fetch on `kalshipolycfb`, `kalshicfb` and `pxcfb` starts, finishes and files its rows. `/api/nba/best?sport=cfb` lists all four books.
  - In a browser (Playwright): the CFB tab on the Polymarket, ProphetX and Kalshi pages, with its footer. Compare's CFB button. The Scanner chips, with CFB on all four books. No page errors.
- **Not checked**:
  - A Polymarket CFB request for quote, or a bet. This container has no Polymarket key.
  - Kalshi CFB and Polymarket CFB in a live Auto-scan.
  - That Compare joins a live slip across books. That needs live rows on two books.

## 2026-12-04 session (CFB back on Novig)
Max, 12-4: "Let's add cfb back too". It had been off since 11-27 (Max: "turn off CFB until I tell you, they aren't very good").

- **Novig's CFB board is back** (`server.js`): in Auto-scan's Novig turns (`NV_CYCLE_BOARDS`, after CBB) and the All tab (`NV_ALL_BOARDS`). Auto-scan on Novig has CFB as a sport of its own (`NV_CYCLE_SPORTS`, `NV_CYCLE_SPORT`). Its window runs through Saturday, as before 11-27 (`NV_CYCLE_THROUGH`).
  - Auto-scan's sports saved on the server don't change by themselves. Pick the CFB chip on the Scanner tab to put it in the turns. A fresh state starts with every sport, CFB included.
  - Discord alerts already list CFB among their boards (`novigAlerts.js`), so CFB plays alert again while Novig's Auto-scan is on.
- **Pages**:
  - `public/nba_scan.html`: the CFB tab shows again, and a page last left on it opens there. The Auto-scan text names CFB and NHL, and no longer names NBA Team.
  - `public/scanner.html`: the CFB chip, and the text.
- **Not changed**: CFB's slips and rules (`scan.py`, untouched since 11-27). Kalshi CFB stays Fetch only. CFB isn't on Compare; that's a separate ask.
- **Checked**:
  - Novig's CFB scan, read only, against the live slate: 115 slips on 18 games. It was stopped before the first quote: no price asked.
  - `node scripts/kalshi_group_e2e.js`, `node scripts/kalshi_group_check.js`, `node scripts/novig_alerts_check.js`, `node scripts/bet_books_e2e.js`, `node scripts/paper_check.js` all pass, and the two pages' scripts parse.
- **Not checked**: a CFB pass with quotes, and Auto-scan running it on the server.

## 2026-12-04 session (NBA builds: one list, one scan a book)
Max, 12-4, on Compare: "Only 18 plays for Novig is weird". Then: "I don't like we call them passed. Or board. They should be builds. We don't really need to treat them that different", the list ("All normal combo player props / Top teammates / Props with steals and blocks for high block and steal players / Team total/game total/spreads / Spread with best player / Total with best players / Might be missing some"), and "I want you to redo/rethink then rewrite how we look and think about builds for NBA". The plan is `docs/nba_builds_plan.md`. His choices: Kalshi's allowance "One queue, best EV first"; best players "By tonight's points line"; the Ladder "Drop it"; the old tabs "Replace at once". On Polymarket: "Well prob have to skip some for poly. I only have 3k right now".

The 18: Compare added NBA Team's finished board to NBA's, which had just started. Novig's NBA board was also narrow: Points + 3s and Points + Rebounds alone, gated on Points + 3s (11-10).

- **The list: `.claude/skills/nba-sgp-fv/nba_builds.py`.** Ten builds: Points + 3s, Player pairs, Combined stats, Double-doubles, Three of his own, Top teammates, Steals + blocks, Game lines, Best player + spread, Best players + total.
  - `tag(c)` names a slip's build from its legs and its builder's marks; every NBA row on every book now carries it (`build`).
  - `CANT`: what a book can't build. Novig won't combine a stat with a combined stat. ProphetX doesn't build double-doubles, three legs, steals + blocks or the best-player builds yet.
  - `best_players`: each team's highest points lines tonight. The top scorer goes with the spread; the top two go with the game total or their team's total (`STAR_SPREAD_N`, `STAR_TOTAL_N`).
  - `rank`, `save_ev`, `load_ev`: the queue (below).
  - `python3 nba_builds.py --check` tests each rule on made-up rows.
- **Novig: one NBA scan, every build** (`scan.py --league nba` with no `--kind`, `--scope` or `--tier`: `a.builds`).
  - Scope all, no gate (-100), no higher lines.
  - NBA Team's slips (game lines; the best players with the spread and the total) and Steals + Blocks' (two a player) are now in the same pass.
  - Three of his own is built for every scorer at 19.5+ points (`--star-pts` capped at 19.5), not 26.5+ alone.
  - **This reverses Max's 11-10 "one ask per player"** (every quote is an auction Novig's pricers see). Max asked for the wider list on 12-4. A pass is now far longer than before.
- **The best-player builds** (`scan.nba_team_candidates`; Kalshi's `nbaline_candidates`, which Polymarket now runs too).
  - The best players are picked by tonight's points line.
  - Their points or PRA go with the spread (the top scorer) or with the game total or team total (the top two), where the line data's |r| is 0.10 or more (`STAR_R`).
  - Until now: any player, r 0.42 or better on Novig (2 slips on 12-4), 0.30 on Kalshi.
  - `nbaline_candidates` reads each book's game lines through `nba_game_rows`, Kalshi's or Polymarket's. Polymarket team codes go through `PROP_TEAM`.
- **Kalshi and Polymarket: one queue, best EV first** (`scan_kalshi.py` and `scan_polymarket.py --league nbaall`, `ONE_BOARD`, `nba_queue`).
  - Every builder runs, and every slip is ranked by what it paid against fair on its last ask on that book.
  - The record is `nba_ev_kalshi.json` / `nba_ev_polymarket.json` in `NBA_DATA_DIR`, one per Kalshi group key, kept 3 days.
  - A slip never asked takes its build's average there (0 with no record). New slips take turns across the builds, so a low-r build still gets asked and earns a record. Without that, Polymarket's 100 new went to the highest-lift builds only.
  - Each key ranks its own share of the games, after the split (`shard_take`).
  - Kalshi: `--allow` 1,500 a scan, `--new-max` 600 new.
  - Polymarket: 400 and 100. I read "3k" as Polymarket's 3,000 new combos a week. If Max meant dollars, the two flags are the knob.
  - A `builds` event says what each build got: asked / built.
  - **This brings back what 12-2 took off.** On Kalshi: Lines (now the best-player builds) and Steals + Blocks (Max, 12-2: "remove lines from kalshi", "stop steals and blocks"). On Polymarket: 3-Leg and Steals + Blocks. Max's "One queue, best EV first" (12-4) replaces those hand cuts: a build that doesn't pay sinks by its record.
- **ProphetX**: every NBA row is tagged with its build, and the scan sends a `builds` event. ProphetX asks everything it builds; it has no weekly limit.
- **Server** (`server.js`): one NBA board a book.
  - The boards: `nba`; `kalshinbaall` and `kalshipolynbaall` (no longer groups in `NV_KGROUPS`: single boards, their script's league `nbaall`); `pxnba`.
  - `NV_ONE_NBA`: their Fetch starts on every press, as the NBA tabs did as groups.
  - Compare's Novig NBA is `['nba']` (NBA Team is gone from `NV_BEST`). Auto-scan's Novig turns drop `nbateam` (`NV_CYCLE_BOARDS`). The All tab lists `kalshinbaall`.
  - `NV_PY_LEAGUE`, `NV_OWN_SCRIPT`, `NV_LEAGUES` and `nvLong` know the two boards.
  - A board keeps the `builds` counts its scan sent (each key's part added up) and answers them as `builds`.
  - The old board keys (`kalshinba3`, `nbateam`, ...) stay readable for rows and bets saved under them.
  - The day's work-in-progress "follow" queue (NBA Team and Stl + Blk run after an NBA Fetch; on the session branch only) is backed out: one scan does it.
- **Pages**:
  - `public/nba_scan.html`: one NBA tab a book. Novig's NBA Ladder, NBA Team and NBA Stl + Blk tabs are hidden; a page last left on an old NBA board opens on its book's NBA tab (`NBA_OLD`). The dropdown beside the name filter picks a build ("b:" filters, `NBA_BUILDS`). The footer says what the scan builds, how much it asks, and what each build got (`NBA_FOOT`).
  - `public/best.html` (Compare): the same build picker (NBA).
  - `public/scanner.html`: the Novig turns' text.
  - `open_bets.html` and `bet_review.html`: the two boards' names.
  - "Board" and "pass" are still on many pages; the words aren't all changed yet.
- **Checked**:
  - The scripts:
    - `python3 nba_builds.py --check` (ALL NBA BUILDS CHECKS PASS)
    - `node scripts/kalshi_group_e2e.js` (its stand-in, `scripts/fixtures/kalshi_group_stub.py`, now answers the NBA scan as one board with builds; the e2e reads rows by build and checks the build counts)
    - `node scripts/kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py`
    - `node scripts/bet_books_e2e.js`, `node scripts/paper_check.js` (one paper decision for the NBA scan)
    - `node scripts/novig_alerts_check.js`
    - `python3 scripts/line_key_check.py`, `node scripts/line_key_check.js`
    - `python3 scripts/novig_gate_check.py`, `python3 scripts/novig_live_check.py`, `node scripts/novig_live_server_check.js`
    - `node scripts/nba_ev_formula_check.js`, `node scripts/nba_null_ev_sort_check.js`, `node scripts/nba_ocr_normalize_tests.js`, `node scripts/nba_first_dunk_check.js`
    - `node scripts/poly_grade_check.js`, `python3 scripts/poly_history_check.py`
    - `py_compile` on every script
  - Dry runs on the 12-4 evening slate (lists only, no price asked):
    - Kalshi `nbaall`: 583 slips, every build (game 297, combined 72, star_total 64, double-doubles 61, Points + 3s 23, steals + blocks 18, three 16, star_spread 14, pairs 14, teammates 4).
    - Kalshi `nbaline` after the reader change: 74.
    - Polymarket `nbaall`: 420 built, 100 asked with no record (game 202, star_total 62, combined 60, Points + 3s 28, three 25, pairs 16, star_spread 14, steals + blocks 9, teammates 4). That run was before new slips took turns across builds: its 100 were Points + 3s 14, combined 19, three 12 and game 55, none of the other builds. With the turns (the dry run again, same evening): 100 asked of 425 built, every build in it (Points + 3s 12, pairs 12, combined 12, three 12, star_total 12, star_spread 12, game 13, steals + blocks 9 of 9, teammates 6 of 6).
    - Novig: the first stage of the scan (before the per-player quotes) built 313 (Points + 3s 50, pairs 44, double-doubles 17, teammates 4, game 82, star_total 80, star_spread 18, steals + blocks 18).
  - The pages in a browser against the stand-in, with no script errors:
    - The Kalshi page opens on its NBA tab from an old board.
    - The build picker filters.
    - The footer lists the builds.
    - Novig shows no NBA Team, Stl + Blk or Ladder tab.
    - Compare has the picker.
- **Not checked**:
  - No price was asked on any book: this container has no Kalshi, Polymarket or ProphetX key, and Novig was read but not quoted. The queue's ranking from a real record, the time a Novig scan now takes, and the allowances against the week's combos are unverified until the first real scans.
  - ProphetX's dry run needs its key.
  - `scripts/nba_dk_match_tests.py` needs `curl_cffi`, not installed here.
  - Auto-scan with the real books.

## 2026-12-04 session (NBA Game lines on every book, and on Compare)
Max, 12-4, after the NBA Team board's game-line slips: "Do these plays find there way to the main page? I think we might need to add new scans to all the books", then "We have 20,000 scans a week now so we can look for more. Wider net".

They didn't. Compare's NBA rows came from Novig's NBA board alone, and no other book had a board of slips across a game's own lines.

- **New board on each book: NBA Game lines.** The same slips as the Novig NBA Team board's game part (a team's total with the game total, with its cover or moneyline, the two teams' totals, the first half's with the game's), asked on each book's own markets:
  - Kalshi: `scan_kalshi.py --league nbagame` (`nbagame_candidates`), the `kalshinbagame` board, a fourth board in the Kalshi NBA tab ("Game lines" in its picker).
  - Polymarket: `scan_polymarket.py --league nbagame` (the same builder on Polymarket's markets: `K.nba_game_rows` swapped for `nfl_line_rows(league="nba")`), the `kalshipolynbagame` board, a third board in the Polymarket NBA tab.
  - ProphetX: `scan_prophetx.py` (`game_candidates`, up to 200 slips: `GAME_MAX`; `--no-games` leaves them out), on the ProphetX NBA board beside its prop slips. ProphetX lists no NBA team totals, so its slips are the spreads, totals and moneylines.
  - The Kalshi and Polymarket boards are priced with their tab's other boards, so on Fetch and in Auto-scan's Kalshi and Polymarket passes (`NV_KGROUPS` in `server.js`, `GROUPS` in each script).
  - Each leg's fair value is the NBA Team board's (`game_lines.price`, now shared by `scan.leg_fair` and `nbagame_candidates`): Novig's book, else the tighter of the exchanges' (a missing line read off the lines either side), blended with Pikkit's books and Pinnacle. A line on a whole number is left out (it can push). Every leg carries its line key (`lk`: "tt|DAL|108.5", "cover|SAS|8.5~n" for DAL +8.5).
- **A wider net** (Max: "Wider net"): every shape the game logs give an r of 0.30 or better (`scan.nba_shapes`, `NBA_SHAPE_R`): 29 shapes, up from the 8 of `NBA_GAME_SHAPES`. The favourite's and the underdog's of each, Overs and Unders, the first half's with the game's. The exchange boards take each leg's two lines nearest even money (within 13 points of 50%), every pairing (`nba_game_shapes(..., per_leg=2)`). The Novig NBA Team board asks the 29 shapes at the one line nearest even.
- **On Compare** (`server.js`):
  - Compare's NBA rows now include the Novig NBA Team board (`NV_BEST.nba.novig = ['nba', 'nbateam']`). Compare's own Fetch still starts the NBA board only: Novig has one slot. NBA Team rows come from that board's Fetch or Auto-scan.
  - The same game slip on several books is one line (`nvSigs`, a new `g:` signature): the game's two team codes (through `lineKey.js`, whatever the board calls the game), its day in New York, and each leg's line key.
- **Kalshi's NBA pass no longer asks Lines and Steals + Blocks.** They left the Kalshi NBA tab on 12-2 (Max: "remove lines from kalshi", "stop steals and blocks"). That happened on the server only: `scan_kalshi.py --league nbaall` kept building and asking both boards, and the server dropped their rows. On 12-2 those were about 140 and 70 slips a pass, asked for nothing against the week's combos. `GROUPS["nbaall"]` is now Pts + 3s, Pairs, 3-Leg and Game lines, as the tab shows. `--league nbaline` and `--league nbastk` still run either board alone. `novig_leg` checks the new `NBA_PLAYER_BOARDS`, so a refresh reads as before.
- **Refresh on a game row** (the row's ↻):
  - Kalshi: each leg is read again off Kalshi's own book (`reprice`, as an NFL Lines row is). A No leg is the other side.
  - Polymarket: game rows go through `reprice_nfl` (`reprice`: `kind == "game"`). Before this, the NBA reader would have read them as a player's props, and a sold leg wrongly.
  - ProphetX: the slip is listed again as a pass would list it and found by its line ids (`requote`, `game_candidates(a, cap)`), as an NFL row is. Before this, the NBA reader would have looked the game up as a player.
  - A refresh reads the book alone, not the books' blend. A row whose book is no longer tight keeps its fair value, held inside the bid and ask.
- **Names**: "Kalshi NBA Game lines", "Polymarket NBA Game lines" (`public/utils/boardnames.js`, `bet_review.html`, `open_bets.html`). The tab's picker and the board's footer text are in `public/nba_scan.html`.
- **Checked**:
  - Dry runs against the live books, 12-4 evening slate:
    - Kalshi NBA Game lines: 296 slips across 4 games and 27 shapes. The legs were read by eye: Over and Under on the right totals, a moneyline at the team's chance.
    - Polymarket: 200 (its cap).
    - ProphetX: 40.
  - Refresh, without asking for a price (`reprice` on dry-run rows; no key here):
    - Kalshi: 5 rows, among them No legs and a moneyline, moved by a few tenths of a point.
    - Polymarket: 5 rows with sold legs, the same.
    - ProphetX: a row found again by its key from a fresh listing.
  - `node scripts/line_key_check.js` (PASS) has a new check: every team's code, nickname, full name and other names give its code, which the `g:` signature needs.
  - These pass: `node scripts/kalshi_group_e2e.js`, `kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py`, `node scripts/bet_books_e2e.js`, `poly_grade_check.js`, `python3 scripts/poly_history_check.py`, `python3 scripts/line_key_check.py`, `node scripts/novig_live_server_check.js`, `python3 scripts/novig_gate_check.py`. `py_compile` passes on every script, and `node --check` on `server.js`, `lineKey.js` and `nba_scan.html`'s script.
- **Not checked**:
  - No price was asked of any book for these slips (no key here):
    - whether Kalshi's combos (MVE) take NBA game-line legs;
    - whether Polymarket takes a combo of sold game-line legs;
    - ProphetX parlays of game lines.
    The first Fetch will say: a refused slip shows its reason.
  - Compare's join of a Novig NBA Team row with a Kalshi or Polymarket Game lines row has not been seen on a live board.
  - How many new Kalshi combos a week the Game lines board adds. It is up to 300 slips a pass, against the 210 or so of Lines and Steals + Blocks it replaces. Only a slip not asked before that week makes a new combo.

## 2026-12-04 session (NBA Team: game lines priced off every book, one key for every book's wording)
- **A game-line leg's fair value is no longer Novig's book or Pinnacle alone** (Max, 12-4: "We don't have to just use pinny now for FVs. We have Pikkit linked. And all the PMs"). `scan.py` `leg_fair` (new), called by `nba_team_candidates` for every game-line leg (team total, total, spread, moneyline, the first half's):
  - the exchanges' side (`game_lines.book_fair`): Novig's book within `--max-spread`, as before. Where it is wider, Kalshi's, Polymarket's and ProphetX's books on the same line within 5c, each devigged worst case and averaged by 1 / width, held inside Novig's own bid and ask (`two_books`' rule for a thin Kalshi book).
  - the books' side (`game_lines.books_fair`): every book Pikkit posts the line at, plus Pinnacle's own feed where Pikkit has no Pinnacle price, each devigged worst case and averaged.
  - the two are blended by sharp.py's weights and gap (60 / 40, 20 for one book; past 3 points of chance each side takes the lower), as a prop leg is. A leg no exchange prices is the books' alone (`note.only`; the page says so).
  - Before this, a team total with a wide Novig book was Pinnacle's no-vig price alone, and any other line with a wide Novig book was dropped. Those lines are now priced, off the books.
  - The leg carries `src` (e.g. `kalshi+polymarket+books`, so a refresh keeps the fair value), `books` ("Kalshi 107.5/109.5, Polymarket 107.5/109.5 +109, Novig's book says +107") and `sharp`, the books' note the page already shows as "books −110" with their logos. An Under leg's note is turned round to Over / Under, as `public/utils/legbooks.js` reads it.
  - Kalshi and Polymarket list team totals every 2 points (107.5, 109.5) where Novig has 108.5. `game_lines.pm_books` takes the average of the two lines either side, on the same book. A team scores any one number about 3% of the time, so this is within a few tenths of a point of chance.
- **New `game_lines.py`**: reads the three exchanges' NBA game lines at once, about 3 s a pass (`scan_kalshi.nfl_game_rows` with `NBA_GAME_SERIES`, `scan_polymarket.nfl_line_rows(league="nba")`, `scan_prophetx.px_nba_games`). Each NFL reader takes another league's names now. With no arguments it leaves the NFL as it was. `NBA_GAME_PM=0` turns the exchanges' side off; `SHARP_BLEND=0` the books'.
- **Pikkit's game lines on the server** (`server.js`): `nvPkGameRead` finds the game on Pikkit (`/events/search` on a team's nickname, start within 6 hours of Novig's). It reads `/event/odds`, then asks every linked book's price on the `PIKKIT_GAME_LINES` (3) most even lines of each market through the bet slip, Yes picks in one slip and No in another, as `nvPkLinesRead` does a player's. `nvPkGameAsk` caches it and `nvPkLinesWarm` reads the NBA Team board's games ahead. `GET /api/internal/pikkit-game-lines` is the scans' ask (`game_lines.pikkit`, the X-Sharp-Key). `GET /api/nba/pikkit-game-probe?game=SAS@DAL` (owner) shows the game found, every pick as read, each book's price, and every market it skipped.
- **One key for every book's wording** (Max, 12-4: "I feel like we need a key to match all books wording so we make sure we get all the lines and SGPs in. Pikkit, All 4 books"): `.claude/skills/nba-sgp-fv/line_key.json`. A line is (kind, team, number): `tt|DAL|108.5`, `over||224.5`, `cover|SAS|8.5` (SAS -8.5; DAL +8.5 is its No), `win|DAL|0`, with `h1` in front for the first half.
  - It names each book's market for each kind: Novig's, Kalshi's series, Polymarket's `sportsMarketType`, ProphetX's `subType`, Pinnacle's, and regexes for Pikkit's words. It also holds every code and name a book has used for each of the 30 teams ("SA", "Spurs", "San Antonio", "SAS"), and what is left out on purpose (first-half winners, which have a tie at the half; quarters; second halves; player props, read by each book's prop reader).
  - Read by `game_lines.py` (`code`, `key_str`, `cands`), `scan_kalshi.NBA_GAME_SERIES`, `scan_polymarket.NBA_LINES` / `NBA_CODE`, `scan_prophetx.NBA_GAME_SUB` / `NBA_CODE`, and the server through the new `lineKey.js` (`teamIn`, `code`, `gamePicks`: Pikkit's picks to keys, moved out of server.js, with the markets it skipped).
  - `python3 game_lines.py --cover` lists each of Novig's NBA game lines with the books that have it on the same key (`=` on the line, `~` the lines either side), then any book market the key has no kind for and any team with no code. Run here on 12-4 21:00 UTC: 455 Novig game lines on the slate (through 12-25). On the same key: Kalshi 329, Polymarket 300, ProphetX 143, Pinnacle 67. No unread market on Polymarket or ProphetX past the ones left out on purpose. Every team's code matched.
- **Checked**:
  - `scan.py --league nba --kind team` run here against the live books. Tonight's team totals read Kalshi and Polymarket (SAS 116.5 and DAL 108.5 from 115.5/117.5 and 107.5/109.5; BOS, DET, MEM, POR off Kalshi where Novig was wide), blended with Pinnacle. Tight Novig totals, spreads and moneylines are blended with Pinnacle. The first-half moneyline is Novig's alone.
  - The same with a stand-in for the server's Pikkit route (scratch, not committed): FD and DK prices landed on the right side of every leg (moneyline both teams, SAS -8.5 / DAL +8.5, total and team total Over and Under).
  - New `python3 scripts/line_key_check.py` (ALL LINE KEY CHECKS PASS) and `node scripts/line_key_check.js` (PASS).
  - `node scripts/kalshi_group_e2e.js`, `kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py`, `node scripts/bet_books_e2e.js`, `poly_grade_check.js`, `python3 scripts/poly_history_check.py`, `node scripts/novig_live_server_check.js`: all pass. `py_compile` on every script, `node --check` on server.js and lineKey.js. The server boots, and the internal route refuses a caller without the key.
- **Not checked**:
  - **Pikkit's NBA game markets have never been read.** The words in the key's `pikkit` regexes are the usual ones, not Pikkit's own. Run `GET /api/nba/pikkit-game-probe?game=SAS@DAL` on Railway: its `picks` show what was read and `skipped` shows what wasn't. If a real line is in `skipped`, its words go in line_key.json. Until then a game line may have no Pikkit books, and is Pinnacle's plus the exchanges'.
  - How long the Pikkit reads take on Railway, and how a pass waits on them (8 s a game the first time, none once 3 come back unread).
  - Kalshi's NBA series names are read by name. A new series Kalshi starts is not seen by `--cover`.
  - The "Fetch all 4 books" lookup (`scan_books.py`) for NBA game-only rows is unchanged.

## 2026-12-04 session (NBA Team: the underdog's team total with the game total)
- **The underdog's team total with the game total is asked** (Max, 12-4: a Pikkit slip, SAS @ DAL Over 224.5 + DAL team total Over 107.5, Novig +266, "Add this to build to scan. Not coming up", then Novig's own slip at 3.37x: "This one never popped up on scanner"). The NBA Team board asked the favourite's team total with the game total, not the underdog's: that one was dropped on 11-13 with the 27 others that sat furthest under fair. `scan.py NBA_GAME_SHAPES` gains `dog_tt_over+over` and `dog_tt_under+under`, at their measured r (0.79 on 4,181 games, 0.78 to 0.82 by spread band; already in `nba_line_correlations.json`). The board's description in `scan.py`, `SKILL.md` and `public/nba_scan.html` says eight slips, not six.
- **What it finds tonight**: Novig prices a team total Over with the game Over on SAS @ DAL as if the two were nearly unrelated (its price is 1.05 to 1.11 times unrelated legs; the games say 1.5 to 1.65). DAL team total Over 108.5 (Pinnacle no-vig) + Over 224.5: fair +158, Novig 3.54x, +37.5%. SAS team total Over 117.5 + Over 224.5 (a shape the board already had): fair +148, Novig 3.59x, +45%. On the other three games Novig's price for these is about the measured r, and they sit 2% to 6% under fair, as on 11-13.
- **Explored, not on the board** (Max, 12-4: "explore 3 team totals. Like spurs with ML on that build", "And highest game player with team total over"). Scratch scripts, not committed:
  - Three game-line legs (a team total, the game total, a moneyline or spread) can't be joined with the copula on the pairwise r's: the total is the two team totals added and the moneyline one less the other, so for SAS ML + DAL team total Over + Over the three r's (-0.57, 0.79, 0.07) have no Gaussian copula. Priced instead on the favourite's and underdog's points about their closing-line means in the 4,266 games, each leg at its own fair chance. Held out a season at a time, 14 two- and three-leg shapes came within 0.7 standard errors of how often they hit (fav ML + dog team total Over + Over: 24.5% priced, 24.9% hit). A bivariate normal of the two scores ran 1 to 2.4 points short on the three-leg ones.
  - Novig quoted on 116 such slips on four games (lift over unrelated legs 1.25+): on PHI @ ATL, BOS @ DET and MEM @ POR its three-leg prices are at that model (lift within a few %), so 2% to 7% under fair after the fee. The plays are all SAS @ DAL's team totals: SAS team total Over 117.5 + Over 224.5 + SAS ML fair +174, Novig 4.53x, +65%; DAL team total Over 107.5 + Over 224.5 + SAS ML fair +243, Novig 4.29x, +25%.
  - Each team's top scorer (highest points main line on Novig) with his team total: Novig pays under fair on all of them, -4% to -20% for two legs, -9% to -37% for three, but for the two with SAS @ DAL's Over (Flagg 24+ PTS + DAL team total Over 107.5 + Over 224.5 +17%, Wembanyama 30+ PTS + SAS team total Over 117.5 + Over 224.5 +15%). Checked on box scores: a 20+ point scorer's Over + his team total Over + the game Over hit 24.4% in 9,600 player-games, `price.tri_joint` on the board's r's said 23.9%.
- **Checked**: `scan.nba_team_candidates` run here against the live books with `--team game`: the two new shapes on all four games tonight, and Novig's quote for the SAS @ DAL ones (above). `python -m py_compile` on the skill.
- **Not checked**: on Railway. The board picks the team total nearest even money, so tonight it asks DAL 108.5, not the 107.5 Max has: the 107.5 is not on the board. Novig's mispricing may be gone by the next pass.

## 2026-12-04 session (Compare: a Kalshi NHL or CBB row joins its slip, with its Bet button)
- **A Kalshi NHL slip is one line on Compare with its Bet button** (Max, 12-4, Compare's "Tage Thompson + Peyton Krebs" after the change below went live: the slip twice, the first with Novig, Kalshi and ProphetX and "Open on Kalshi at +636", the second Kalshi's alone: "Why can't I click buy directly"). The Bet button comes with a Kalshi board row in the slip's line; the first line had only a Kalshi price kept from an earlier pass, so it could only link out. The Kalshi row was on a line of its own because Compare never joined it. `server.js startKalshiGroup` (every Kalshi or Polymarket pass of a tab, split between the group's keys or not): a tab of one board (Kalshi NHL, Kalshi CBB, Polymarket CBB) sends rows that name no board. They were filed under the right board, but `nvBookNote(e.board, row)` was called with no board. That read the row as a Novig one, found no signature, and `nvSigs` kept that empty answer for the row, which Compare then used. Now the board is the tab's own (`bd`) for `nvBookNote`, `nvAlert`, `nvMiss` and a row's Novig price (the `novig` event). `nvSigs` keeps a row's signatures by board too, so an answer for one board is never given for another. This is why the earlier Snuggerud + Holloway lines did not join either: the real Kalshi rows had Novig's ids all along. Kalshi CBB and Polymarket CBB rows join their slips on Compare now too.
- Also from the same cause: `nvAlert` read those rows as a Novig board's (no board, so not one with its own script) and passed them to the Novig alerts. With their board named it leaves them alone, as it does every Kalshi board's.
- **Checked**: the real rows, from `scan_kalshi.py --league nhl --dry` and `scan.py --league nhl` run here against the live books (Thompson + Krebs: the Kalshi legs carry the same Novig ids as the Novig row's). A scratch script (not committed) boots `server.js` with the Novig row saved and a stand-in Kalshi script that sends the Kalshi row as a pass of the Kalshi NHL tab. Compare gives one line, Kalshi's price from the `kalshinhl` row. On the old `server.js` it gave two lines, as in the screenshot. `node scripts/kalshi_group_e2e.js`, `node scripts/kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py`, `node scripts/bet_books_e2e.js`, `node scripts/novig_alerts_check.js`: all pass.
- **Not checked**: on Railway. Rows already on the boards join at once after the redeploy: the kept signatures are in memory only, so they are worked out again, for the right board.

## 2026-12-04 session (NHL: one slip is one line on Compare)
- **An NHL teammates slip on several boards is one line on Compare** (Max, 12-4, a screenshot of the "Jimmy Snuggerud + Dylan Holloway" card after the change below: "Snuggerud 1+ G · Holloway 1+ AST" twice, fair +417 with Novig, Kalshi and ProphetX prices, and fair +425 with Kalshi's alone; earlier: "Looks like the same bet"). Compare joined NHL slips only by Novig's leg ids (`nvSigs`): a Kalshi or ProphetX leg carries them (`nv`) only when that pass read Novig's book on the line. The first line's Kalshi +513 ("Open on Kalshi", 28m ago) was a price kept for the Novig ids from an earlier Kalshi pass that had them; the newer pass had none, so its row was a line of its own. `server.js nvSigs`: an NHL two-skater row (kind `mate` on the Novig board, `mates` on Kalshi's and ProphetX's) also gets a signature by its skaters, each one's leg (stat, line, side) and the game's day in New York. Every board lists the first skater's leg first and names the player "A + B" in that order. The reverse slip (Holloway's goal with Snuggerud's assist) is a different slip and stays apart. Names have to be spelled alike in the two data files: Nick / Nicholas Robertson and Max / Maxim Shabanov are not, and their slips are joined by Novig's ids only, as before.
- **The Kalshi and ProphetX NHL rows' legs name their skater** (the same screenshot: that row's chips "1+ G", "1+ AST" under the other's "Snuggerud 1+ G", "Holloway 1+ AST"). `scan_kalshi.py nhl_candidates`: each leg's text has the skater's last name, as the label already had. ProphetX NHL uses the same function. Rows already on those boards get the names at boot (`server.js nvNameNhlMate`, now also on `kalshinhl` and `pxnhl`; their labels already named both and are not changed).
- **Checked**: a scratch script (not committed) boots `server.js` on saved boards with a Novig mate row and two Kalshi rows, the Kalshi legs unnamed and without Novig ids. `/api/nba/best?sport=nhl` gives the same slip as one line with the Novig and Kalshi books (Kalshi's from its board's row, so the Bet button is there) and the reverse slip apart, its legs named "Holloway 1+ goal", "Snuggerud 1+ assist". On the old `server.js` it gave three lines with legs "1+ goal", "1+ assist". `python -m py_compile` on `scan_kalshi.py`; `node scripts/kalshi_group_e2e.js`, `node scripts/kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py`, `node scripts/bet_books_e2e.js`: all pass.
- **Not checked**: on the live boards. Why that Kalshi pass had no Novig ids is not known from here (Novig's NHL book not read on that pass, or its game not matched). Either way its legs were priced off Kalshi's book alone, so the joined line's fair value is the Novig row's.

## 2026-12-04 session (Kalshi: hiding who asks turned off again)

- (Max, 12-4, 1:07 pm: "It seems like every bet is bad now?? Did that change something".) After
  `obscure_creator_id` went on (deploy 18:46 UTC), every Kalshi NBA slip on the board was under fair. It is the
  only change of the day that alters what Kalshi's makers see: the maker counts and the price list only read their
  answers. A maker can quote a sender it can't identify worse than one it knows. So it is off again: `OBSCURE` in
  `scan_kalshi.py` is on only with `KALSHI_HIDE_ID=1` set on the server. Everything else of the hiding entry stays.
- **It was the hiding.** The pass log counts the slips sent to Novig, which is every slip above fair (`nv_put` only
  for `ev > 0`): `novig.wanted` plus `novig.no_id`. Before (18:36 UTC): 19 and 6 on the two NBA parts, 2, 3 and 4 on
  NHL, 34 in all. Hidden (18:47, 18:52, 18:57, 19:04): 0 on every part of every pass, of about 240 slips priced each
  time. Off again (19:12): 15 and 6 on NBA, 2, 3 and 3 on NHL, 29. Kalshi's makers quote a sender they can't see
  worse than they quote us, so for now our ID is worth more to us shown than hidden. Leave `KALSHI_HIDE_ID` unset.
- **Checked**: the throwaway test, with `KALSHI_HIDE_ID` unset: no `obscure_creator_id` in the body; set to 1: in it.
  `node scripts/kalshi_group_e2e.js`, `python3 scripts/kalshi_shard_check.py`, PASS.

## 2026-12-04 session (each maker's price, best first)

- (Max, 12-4, a screenshot of a Kalshi row showing "4 makers": "I don't see order listed out".) The opened row now
  lists every maker's price on the slip, best first: "Makers, best first  #1 +297 3.97x  #2 …". Each is what $1 pays
  at that maker's price after the book's fee, so #1 is the row's own price. The row itself still says "4 makers".
- The scanners keep them as `c["quotes"]`: `scan_kalshi.py` `ask` (each maker's best No bid, by `creator_id`, as
  `slip_x(1 − bid)`), `scan_polymarket.py` `ask` (each maker's lowest buy price, by `creatorRfqUserId`, as
  `slip_x`). ProphetX (`scan_prophetx.py`): `ask` keeps the kept answer's offers (`offer_list`) and `finish` turns
  them into `[payout after the fee, dollars it takes]`; the page shows "Offers, best first" with each one's dollars.
  A ProphetX row's own price fills $100 from the best offer down, so it can be under #1 when #1 takes less than $100.
- The page: `mkList` in `public/nba_scan.html`, put in `detail` after the legs (`.mkq`). A row priced before this
  has no `quotes` and shows nothing until it is priced again.
- **Checked**: the throwaway test with each book's call stubbed, extended: Kalshi's two makers (one answering
  twice) give two prices, best first, the first the row's own; Polymarket the same; ProphetX's two offers become two
  payouts with their dollars, the first the row's price where $100 fits in it. `python -m py_compile`;
  `node scripts/kalshi_group_e2e.js`, `node scripts/kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py`,
  `node scripts/poly_grade_check.js`, all PASS. The server on `kalshi_group_stub.py` with prices on its rows, the
  Kalshi tab at phone width in Chromium, a 4-maker row opened: the four prices in order.
- **Not checked**: a live pass. The first Auto-scan pass after the deploy fills them in.

## 2026-12-04 session (Kalshi: hide who asks)

- (Max, 12-4: "Yes. Add that for all our scans. The hide quote thing".) Every Kalshi request for quote now goes out
  with `obscure_creator_id: true` (`scan_kalshi.py`, `open_rfq`, switch `OBSCURE`). Without it, every quote a maker
  sends on our request carries our `rfq_creator_id`, the same public communications ID on every slip, so a maker could
  tell our requests from others' and stop answering them. With it, other users see one placeholder shared by every
  hidden sender (the SHA-256 of nothing) until a quote executes. Accepting or confirming doesn't show the ID; a
  bet that goes through shows it to that maker, as before. From Kalshi's docs (Create RFQ; the RFQ guide's "Creator
  identity and privacy"). The docs name no fee, tier or limit for it.
- `open_rfq` is the one place a Kalshi request is made: every Kalshi board's pass, the row's ↻, the Bet button,
  Compare's Kalshi price, the Ladder's Kalshi look (`scan.py`) and the Kalshi group members' passes all have it.
- If Kalshi answers 400 naming the field, the request is made again without it and the rest of the run asks without
  it, so no slip goes unpriced over the flag. A 400 about anything else is left as it was.
- Polymarket: not changed. Its Create RFQ has no such option (symbol, size and `restRemainder` only), and makers
  see our pseudonymous `rfqCreatorUserId`. ProphetX: nothing to hide; its price is asked through the public,
  not-logged-in page, with no account on it.
- **Checked**: a throwaway test with Kalshi's call stubbed: the body has `obscure_creator_id: true` beside the
  stake; a 400 naming the field is asked again without it once and not sent again; a 400 for a closed market is
  not. The makers test from the last entry still passes. `python -m py_compile` on every script;
  `node scripts/kalshi_group_e2e.js`, `node scripts/kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py`,
  all PASS.
- Live, after the deploy: the next two Auto-scan rounds priced every slip they asked on all three keys (NBA 120 of
  120, 96 of 96, 97 of 97; NHL 7 of 7 and 11 of 11), nothing refused, the same volume as before the change. That
  alone can't tell a hidden request from the fallback, which retries quietly, so the pass's `limits` summary (in
  the server log as `[kalshi] pass`) now carries `"hidden"`: true while requests hide who sent them. The first passes
  with it (18:57 UTC, NHL on all three keys, 7, 11 and 7 slips, all priced) say `"hidden": true`: Kalshi took the flag.

## 2026-12-04 session (makers per combo)

- (Max, 12-4, on a Discord screenshot asking "does yours say how many makers per combo?": "go ahead, add it".) Every
  Kalshi, Polymarket and ProphetX row now says under the bet how many answered its request for quote: "3 makers",
  or "1 maker" in amber. One maker is that maker's price alone, not a market, and on Kalshi the maker still has the
  last look when a bet is accepted. The count is shown only: no board filters, ranks or sizes by it.
- **Kalshi** (`scan_kalshi.py`, `ask`): `c["makers"]` is the open quotes with a No bid between 0 and 1 on the last
  read of the answers, the read the price comes from. A maker counts once, by the quote's `creator_id` where Kalshi
  gives one, else each quote counts once. Every Kalshi board and the row's ↻ set it (Compare doesn't show it).
- **Polymarket** (`scan_polymarket.py`, `ask`): it already set `c["makers"]`, but no page showed it, and it counted
  every quote in the answer, deleted ones and ones with no buy price included. It now counts the active quotes with
  a price, one a maker by `creatorRfqUserId` (Polymarket's pseudonymous maker id, docs: Get quotes).
- **ProphetX** (`scan_prophetx.py`, `ask`): ProphetX's answer doesn't name the makers, so its count is offers,
  `c["offers"]`: the offers in the answer kept, an offer listed twice counted once. The row says "2 offers".
- Each `ask` clears the old count first, so a row priced again never shows the last pass's count beside a new price.
- The page (`public/nba_scan.html`, `slipCells`): the count goes on the line under the bet, after the r (`.mkr`;
  `.mkr.one` in `--accent`). Novig and DraftKings rows have no makers to count and show nothing.
- **Checked**: `python -m py_compile` on every script; `node scripts/kalshi_group_e2e.js`,
  `node scripts/kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py`, `node scripts/poly_grade_check.js`,
  `python3 scripts/poly_history_check.py`, all PASS. A throwaway test with each book's HTTP call stubbed: Kalshi
  counted 2 makers from five quotes (one maker twice, one cancelled, one with no bid) and none when no maker
  answered; Polymarket 2 from four (one deleted, one at 0); ProphetX 2 offers on the better of two asks, none on
  a 412. The server run on `kalshi_group_stub.py` with makers added to its rows, and the Kalshi tab in Chromium:
  "3 makers" in grey, "1 maker" in amber.
- Kalshi's docs (Get Quotes, API 3.39.0) confirm `creator_id` is on every quote, required: "Public communications
  ID of the quote creator". They also show what a maker sees of us: each quote has `rfq_creator_id`, the requester's
  public communications ID, "pseudonymous", unless the request is made with `obscure_creator_id`, when makers see a
  shared placeholder until a quote executes. Polymarket's quotes show makers `rfqCreatorUserId`, also pseudonymous.
  So a maker on either can tell one requester's slips from another's. Not changed here: our requests don't set
  `obscure_creator_id`.
- **Not checked**: no live Kalshi or Polymarket call from here (no keys in this session). The fields are from each
  book's docs, not from a live answer.

## 2026-12-04 session (Polymarket: the fee was counted twice)

- (Max, 12-4: "Why did we buy at 3.04?? At FV".) We didn't. Cooper Flagg 25+ PTS · 2+ 3PM was bought at 3.23x
  (+223), as the Bet button said. Compare's "In: $199.46 at +204 · 3.04x" was wrong: Polymarket's cost basis on a
  position already has the combo taker fee in it (docs FAQ: "Your cost for a position includes the trading fee"),
  and `positions()` in `scan_polymarket.py` added the fee curve on top. About 607 contracts for $187.9 showed as
  $199.46 in. `positions()` now gives `"fees": 0.0`, so every page that adds `fees` to `cost` (best.html,
  nba_scan.html, server.js `nvLedgerItems`) shows what was paid. The history read (`history()`, from trades at
  the price before the fee) still adds the curve, as it should.
- The same press also spent less than asked. `place()` cut the cash request by the fee (`stake × q / (q + fee)`),
  as if the fee came on top. A cash RFQ's amount has the fee in it already (docs: combos-takers, "Cash RFQs and
  Fees"), so $200 asked bought $187.89. `place()` now asks for the stake as it is. The ledger entry was already
  right (`nvLedgerPoly`: contracts ÷ x).
- The fee curve itself (Θ 0.0695, 0.06 × (1 − p)^4) matches the docs since Polymarket's 11-11 change.
- **Checked**: `node scripts/poly_grade_check.js`, `python3 scripts/poly_history_check.py`,
  `node scripts/kalshi_group_e2e.js`, `node scripts/kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py`,
  `node scripts/bet_books_e2e.js`, all PASS. The numbers on Max's screenshot fit: 3.23x is a price of 0.2908 and
  a fee of 0.0187; adding that fee again gives 1 / 0.329 = 3.04x.
- **Not checked**: no live Polymarket call. That the account's `cost` includes the fee comes from the docs and from
  the screenshot's arithmetic, not from reading the position here.

## 2026-12-04 session (Bet history: pick a day)

- (Max, 12-4: "Add option to pick a day. I want to look at yesterday for example".) The date menu on Bet history
  (`public/bet_review.html`, `#fdays`) gains **Yesterday** and **Pick a day**. Pick a day shows a date box (it starts
  on yesterday) with ‹ › to step a day back or forward; › stops at today. `view()` now filters on a from and a to:
  Today, Yesterday and a picked day run midnight to midnight on the phone's own clock, as the list groups its days;
  7 and 30 days still count back from now. New helpers `ymd`, `dayStart`, `shiftDay`. Tiles, the by-book and
  by-league tables and the bet list all follow the filter, as before.
- **Checked:** the page in headless Chromium against a stubbed `/api/nba/bet-ledger` with bets today, two
  yesterday and one three days back: All time 4, Today 1, Yesterday 2, Pick a day 2 (yesterday), ‹ to 12-2 none,
  ‹ to 12-1 the one, › back to today the one, › past today does nothing. `node scripts/bet_books_e2e.js` passes.
- **Not checked:** on the phone against the live ledger.

## 2026-12-04 session (Compare: a kept price goes once its board's pass ends without the slip)

- (Max, 12-4, Compare on the phone after the fix below: the Wembanyama + Harper slips are still there at 2 h and
  4 h old, ProphetX and Novig prices.) There were two causes.
  - **Kept prices.** Compare (and the other books' columns on every tab) fill a book's column from `NV_XB`, the prices
    kept by the slip's legs for up to 36 h, not only from the boards' rows. A slip taken off its board kept its old
    price there, so it still showed, could be the best price, and drove the EV and stake. New `nvKeptGone` in
    `server.js`, used by `nvBooksOf`: a kept price is not given once the board it came from (`e.league`) has run a
    pass to its end after the price was taken and doesn't hold the row (`e.key`) any more. A price newer than that
    pass (a ↻ or Fetch all 4 since) is still given. So is one whose board has only had passes stopped part-way. This
    holds with no Kalshi group member too: it is about stale prices, not the group.
  - **Passes that never end.** From the Railway log, the server restarted at 15:29, 15:41, 15:55 and 16:02 UTC
    (pushes to `main` from other sessions), and Compare's Fetch also stops Auto-scan's pass on each book. ProphetX NBA
    takes about 15 minutes for its 364 slips, so its pass seldom reached its end, and only a finished pass takes rows
    off. This change does not alter that. The old rows go at the first ProphetX (or Novig) pass that ends.
- Checked: `nvKeptGone` against five cases with a stand-in board (gone after a finished pass; kept while the row is
  on the board; kept when newer than the pass; kept for an unknown board; kept after a stopped pass only).
  `node scripts/kalshi_group_e2e.js`, `kalshi_group_check.js`, `novig_live_server_check.js`, `paper_check.js`,
  `bet_books_e2e.js` all pass.
- Not checked: the live Compare tab. No check runs `/api/nba/best` with kept prices.

## 2026-12-04 session (Auto-scan: Kalshi every three minutes with two or more pooled keys)
- **Kalshi's Auto-scan rest is three minutes when its passes are split between two or more pooled keys** (Max, 12-4: "is there a reason to ever stop scanning?", then "yes" to three minutes). `server.js`: `nvTabDue` now takes the rest from `nvTabRest(name)`. It is `NV_CYCLE_REST_POOLED_MS` (3 min) for a Kalshi tab (not Polymarket) when the group has a member and `nvPassAccts('kalshi', NV_CYCLE_ROOM.kalshi)` (the keys Auto-scan would split the pass between) holds two or more. Otherwise it is `NV_CYCLE_REST_MS` (10 min), as before. With one key, or no member, nothing changes. Polymarket (one key), ProphetX and Novig are unchanged. The tab header's "Auto-scan next … in N min" and the Scanner card read the same `nvTabDue`, so they show the shorter wait too.
- Why: today's logs show a split Kalshi NBA pass takes 70-80 s and reuses almost every combo (0-6 new a pass), so the keys sat idle about 90% of the ten minutes. New games or moved lines cost combos the same at any pace. Auto-scan still holds when no key has 300 of its week left.
- `public/scanner.html`: the Auto-scan note and the Kalshi switch's title say Kalshi's is three minutes with two or more pooled keys.
- **Checked**: `node --check server.js`; `node scripts/kalshi_group_e2e.js`, `node scripts/kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py`: all pass.
- **Not checked**: no check covers Auto-scan's timing, so the three-minute rest is not seen running; nor how Kalshi or its market makers take three times the requests for quote.

## 2026-12-04 session (old slips come off after a finished pass, with the Kalshi group on too)

- **A pass that runs to its end takes off the slips it didn't price** (Max, 12-4, Compare, with screenshots of
  Wembanyama + Harper slips priced 2-3 h ago: "why are we still showing old ones? this is on so they should go away
  after one scan if no odds"). Since the Kalshi group, every board was "shared and only grows": a pass took off only a
  slip it asked and got no price for. A slip the scanner no longer builds (its line moved, the alt is gone) is never
  asked, so it got no miss and stayed at hours-old prices until tip-off, on every book (Novig, Kalshi, Polymarket,
  ProphetX) and so on Compare.
  - `server.js` end of a board's pass (the `end` in the single-board starter): the prune of rows the pass didn't see
    now runs with group members as without (`!nvShared()` removed). Same reach as before: a pass of picked games, of
    today's games, or of one slip type on later games leaves the rest alone.
  - `startKalshiGroup` `end`: when every key's part ran to its end, a row no part priced comes off (kept 30 min in
    `NV_GONE` for an open Bet or ↻). With no member the board was already emptied at the start, so nothing changes.
  - Still kept: the board isn't emptied at a pass's start with a group, so the list stays up while a pass runs. A pass
    that is stopped (by Stop, Compare's Fetch, a sport switched off) or that has a key's share fail takes nothing away.
  - Wording: the Kalshi tab's group note (`public/nba_scan.html`), `docs/kalshi_group_plan.md` rules 3 and "End of a pass".
- Checked: `node scripts/kalshi_group_e2e.js` (its step 4 now expects the finished pass to take off kshock's slips,
  whose key was out of that pass, and to keep the ones it priced again), `node scripts/kalshi_group_check.js`,
  `python3 scripts/kalshi_shard_check.py`, `node scripts/novig_live_server_check.js`, `node scripts/paper_check.js`.
- Not checked: the live boards. No check runs a Novig or ProphetX pass with group members, so that path (the one in
  the screenshot) is checked by reading only. Rows already stale on the server go at each board's next finished pass.

## 2026-12-04 session (NHL: one wording and one fair value for a slip on both boards)
- **NHL legs in one wording and one order** (Max, 12-4, Compare's "Jimmy Snuggerud + Dylan Holloway" card: "Snuggerud 1+ goal · Holloway 1+ assist" on the Kalshi row over "Holloway 1+ AST · Snuggerud 1+ G" on the Novig one: "Consistency is important. These aren't. Goal vs G"). `public/utils/legtext.js`: Kalshi's NHL words are read as Novig's short ones: "goal(s)" G, "assist" AST, "point" PTS, "shots on goal" SOG ("assists" and "points" were already there). In the leg order G and SOG now come before PTS and AST, so a goal with a linemate's assist reads "Snuggerud 1+ G · Holloway 1+ AST" from either board (before, AST came first because G had no place). Also a name with a capital inside it (McDavid, DeBrusk, LaVine) now counts as a teammate's name: "McDavid 2+ PTS" was put after "Draisaitl 1+ PTS". It must still have a small letter, so a team code ("KC -1.5") is not read as a name. Only what is shown changes; labels on the rows are as the scanners wrote them.
- **The Novig NHL teammates rows price each leg off Novig's and Kalshi's books, as the Kalshi NHL board does** (Max, the same card: "Why would they have different FVs. Looks like the same bet"). The Kalshi row read fair +415, the Novig row +445, both at r +0.25 from the same `nhl_teammate_correlations.json`. The difference was the legs: the Kalshi board takes each leg off both exchanges' books, weighted by depth (`scan_kalshi.py pick_leg` → `scan.two_books`); the Novig board took Novig's book alone. The two rows were also priced 12 minutes apart. With the Novig row's legs (+172, +152) the joint is +447. Each leg about 1.5 points likelier gives +415. `scan.py kalshi_blend` takes `nhl=True`: it reads Kalshi's NHL skater series (`scan_kalshi.NHL_SERIES`), kept apart from the NBA read (`KALSHI["nhl"]`), with both books' names put through `NHL_ALIAS`. `nhl_mate_candidates` calls it on each skater's ladder, as the NBA boards have done since 11-22. A leg re-priced this way carries Kalshi's ticker (`kal`), so the row's refresh (`refair`) reads both books again too. The Novig NHL board's own-skater rows (goals + shots) are not changed: Kalshi has no shots series.
- Not changed: the two rows are still two lines on Compare. NHL slips are joined only by Novig's leg ids (`server.js nvSigs`), and the Kalshi row's legs don't carry them.
- **Checked**: `legText` in Node on both rows' labels (both "Snuggerud 1+ G · Holloway 1+ AST"), Kalshi's "2+ points" / "1+ point", "over 0.5 goals", "1+ shots on goal", and NFL and NBA labels (unchanged: "32+ PASS ATT · 21+ CMP", "1+ TD · KC -1.5", "U20.5 CMP", "Kelce 6+ REC · KC -1.5"). `kalshi_blend(nhl=True)` with stand-in books (a scratch script, not committed): an NHL goal leg gets the same fair value `two_books` gives it on the Kalshi board's rule, with Kalshi's ticker; Novig's "Nick Paul" finds Kalshi's "Nicholas Paul"; Kalshi's NHL series is read once and the NBA cache is not touched; a skater Kalshi doesn't list keeps Novig's price. `python -m py_compile` on `scan.py`; `node scripts/kalshi_group_e2e.js`, `node scripts/kalshi_group_check.js`, `node scripts/bet_books_e2e.js`: all pass.
- **Not checked**: a live NHL pass (no network here), so whether the two rows now agree is not seen on the real books. They still differ when priced minutes apart. Rows already on the Novig NHL board keep their fair value until the next pass or a refresh.

## 2026-12-04 session (ProphetX: its published parlay fee in place of the flat 3%)
- **ProphetX prices now take off ProphetX's own parlay fee** (Max, 12-4, Compare's "P.J. Washington 13+ PTS · 7+ REB" at "+308 · 4.08x" beside ProphetX's app at 3.97x: "Odds don't match"). The boards took the public quote and raised its implied chance by a flat 3% (`--fee`), a guess: ProphetX published no formula then. It does now: the Fee Schedule for Parlay Contracts, v1.4 of 12-2, linked from prophetx.co/t-c/trading-fees. The taker pays F(p) = 0.025 × (1 − p) / (0.27 + p) + 0.006 of the trade's cost on top, p the price's implied chance (its own example, $65 at 0.65, is $1.01, and this gives $1.008). So $1 pays 1 / (p × (1 + F(p))): 2.2% off at even money, 4.2% at +300, 6.7% at +900, 8.0% at +1900. Flat 3% was too little on every price longer than about +165.
- `scan_prophetx.py`: new `fee_rate(p)` and `slip_x(raw, fee=None)`; `finish` uses `slip_x`. `--fee` now defaults to the schedule; a number there is still a flat share. `scan_books.py` (Fetch all 4 books) drops its own `PX_FEE = 0.03` and calls `X.slip_x`. Page text on the ProphetX boards (`nba_scan.html`) and `PROJECT_OVERVIEW.md` say so. The fee's cent rounding and $0.01 minimum are left out (under a cent on any board stake).
- **This slip**: the board's 4.08x was a public quote of 4.20x less 3%. With the schedule that quote is **4.03x**, not 4.08x. The app's 3.97x is 4.14x before the fee by the same formula: the makers' quote itself was about 1.5% shorter in the app than the board's (the board keeps the better of two asks 1.5 s apart, `ask`, and the quote moves). EV at fair +265 (3.65x): +10.4% at 4.03x, +8.8% at 3.97x.
- **Checked**: `fee_rate` against the schedule's own example; `python -m py_compile` on every script; `node scripts/kalshi_group_e2e.js` (Compare runs ProphetX), `node scripts/kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py`: all pass.
- **Not checked**: against a logged-in ProphetX slip with a stake in. Whether the app's multiplier (3.97x) is before or after the fee is not known here; the reading above takes it as after. Enter $100 in the app's Cost: a $397 payout with a ~$4 fee line would confirm it. Rows already on the boards keep their old price until rescanned.

## 2026-12-04 session (a Kalshi Bet counted in the header at once; two-skater cards)
- **A bet from the Bet button is in its player's header at once** (Max, 12-4, Compare's NHL card "Dylan Holloway + Robert Thomas": the slip said "Bought: $100 at +672 · 7.72x", the header "Nothing in yet · QK $118": "This takes a while to sync"). Three causes:
  - **A two-skater card never counted its Kalshi or Polymarket positions.** The header looked for the card's whole name ("dylan holloway robert thomas") in the position's title, and Kalshi's title names each skater apart ("yes Robert Thomas: 2+ …,yes Dylan Holloway: 1+ …"). That bet would never have shown on that card, there or on its slip. New `inTitle`: every name of the card (split on "+") must be in the title. One player's card matches as before. `public/best.html onName`; `public/nba_scan.html nameOn`, `placeBets`.
  - **The page waited for the account.** A Kalshi Bet's note was never counted, only the position, and the position comes from the account read (a Python run, a few seconds to a minute). Now a Kalshi or Polymarket Bet button's note counts until a read of that account made after the bet comes back (`pending` / `pendingBtn`, `KPOS_AT`, `PPOS_AT`, `readAt`: the server's `at`, put on the device's clock). After that the position counts and the note doesn't, so a bet isn't counted twice. A Polymarket note used to stop counting once the account had been read once, even if that read was older than the bet. Compare's slip line names such a note "Kalshi" (it said "Novig"). `public/best.html`, and the Kalshi tab's headers and "Also in" lines in `public/nba_scan.html` (`COUNTED`).
  - **The read after a bet could be one begun before it.** `server.js nvKposRead`, `nvPposRead`, `nvPposReadM`: a read under way that began before the latest bet (`busyGen` against the gen a bet counts up) is waited out, and the account is read again. Before, the page's read 2.5 s after the bet joined it, got the list from before the bet, and kept it a minute.
- **Checked**: `node scripts/kalshi_group_e2e.js` with a new case (a slow positions read under way when a bet goes in; the read asked for after it must have the bet). It fails on the old `server.js` ("2 before, 2 after") and passes on the new. The stub (`scripts/fixtures/kalshi_group_stub.py`) gives one held combo for each `--bet` with `STUB_BETS`, after `STUB_POS_SECS`. Also passing: `kalshi_group_check.js`, `kalshi_shard_check.py`, `bet_books_e2e.js`, `nba_ev_formula_check.js`, `nba_null_ev_sort_check.js`. Compare in Chromium with stubbed answers, the screenshot's card: Bet $100. Old page: "Nothing in yet" before, after and once the account had the position. New page: "$100 in of QK $117 · $17 to go" and "In: $100 at +672 · Kalshi" on the slip at once, the same after the read 2.5 s later still had the old list, and the same, once, after the account had the position. The Kalshi tab's `nameOn` in the page: $100 from the note, then $100 from the position. No page errors on either page.
- **Not checked**: against the live Kalshi and Polymarket accounts. The two-skater fix assumes Kalshi's combo title has each skater's full name as the card has it (the stub's title does; the real one's spelling is not checked here).

## 2026-12-04 session (NHL teammates: rows already on the board named too)
- **Novig NHL teammates rows saved before the change below get both names at boot** (Max, 12-4, Compare after that change went live: "Holloway 1+ AST · 1+ G" still there, "Same here"). They kept the old label until a new Novig NHL pass replaced them. `server.js nvNameNhlMate`, run on the `nhl` boards as they are read from disk: a `kind: "mate"` row with "A + B" as its player and a first leg whose text starts with its number ("1+ G", "U0.5 G") gets A's last name on that leg, and the label is rebuilt from the legs ("Snuggerud 1+ G · Holloway 1+ AST"). A row that already has the name is left alone.
- **Checked**: `node scripts/kalshi_group_e2e.js` (ALL KALSHI GROUP E2E CHECKS PASS); the server started on a saved board with an old row, `/api/nba/novig-scan?league=nhl` serves "Snuggerud 1+ G · Holloway 1+ AST"; run twice on one row, the name is added once. **Not checked**: on Railway's saved boards.

## 2026-12-04 session (NHL teammates: both skaters named)
- **A Novig NHL teammates slip names both skaters** (Max, 12-4, Compare's NHL card "Jimmy Snuggerud + Dylan Holloway": "What are these lines", then "2"). The Novig board's row was "1+ G · Holloway 1+ AST": the first skater's own leg had no name. `legText` (`public/utils/legtext.js`) puts a named leg first, so the page showed "Holloway 1+ AST · 1+ G", which reads as Holloway's own goal and assist. It was Snuggerud's goal with Holloway's assist, the same slip as the Kalshi board's "Snuggerud 1+ goal · Holloway 1+ assist" line above it. `.claude/skills/nba-sgp-fv/scan.py nhl_mate_candidates`: the first leg's text now has its skater's last name too, as Kalshi's NHL rows and the NBA teammates rows already do. The page now shows "Holloway 1+ AST · Snuggerud 1+ G". Rows already on the board keep their old label until the next pass prices them again.
- Not changed: the two boards' rows of one slip are still two lines on Compare when the Kalshi row's legs lack Novig's ids (NHL slips are joined only by those, `nvSigs`).
- **Checked**: `python -m py_compile` on `scan.py`; `legText` in Node on the new label ("Holloway 1+ AST · Snuggerud 1+ G") and on Kalshi's (unchanged). **Not checked**: a live Novig NHL pass (no network here). No check script covers the NHL teammates rows.

## 2026-12-04 session (board tabs: the page holds still on a phone)
- **The page no longer scrolls up under the clock** (Max, 12-4, after the entry below: "The buttons at the top", then two screenshots a second apart, the tab row ~28pt higher and blurred behind the status bar in one). A swipe on a board carried the whole page up: the board's frame came out a few px taller than the screen (3px in Chromium at iPhone 13 size, more under Safari's floating toolbar), and that was room to scroll. `public/index.html fitFrame`: on a phone, with a board tab open (a `.page.active > iframe`), it now also puts `frame-fit` on `<html>` and scrolls to the top; the new rule `html.frame-fit, html.frame-fit body{overflow:hidden;overscroll-behavior:none}` stops the page scrolling, so only the board in its frame does. Any other tab (MLB) drops the class and scrolls as before. `fitFrame` also runs at `load` now.
- **Checked**: Playwright on the local server, iPhone 13 profile: `?sport=nbascan` and `?sport=nbacorr` get `frame-fit`, the page is exactly the screen's height (664 of 664, was 667) and stays at the top after a scroll and a wheel; `?sport=mlb` has no class and scrolls.
- **Not checked**: on an iPhone. Safari's own rubber-band at the very top may still pull the page down while a finger is on it; it springs back.

## 2026-12-04 session (scanner tabs: card headers as Compare's)
- **The Kalshi, Polymarket, Novig and ProphetX cards' headers look like Compare's** (Max, 12-4, screenshots of the Kalshi tab and Compare: "Make all the tabs look like the main one", then "Main is combined"). `public/nba_scan.html`: the best EV is green text, not a pill (grey under Min EV, red under fair, dimmed with its age when old); the card's ↻ is Compare's outlined "Rescan" button ("2/5…" in amber while it runs, pressed again it stops, as before: `pcRe`); the money line is Compare's ("$349.88 in of QK $399" in white, "$49 to go" in green, "over" in red, not amber); the bar of how much of the QK $ is in and the folded card's "N slips folded · best: …" line are gone (`pcFold` gone), as Compare has neither; Compare's sizes and column widths. The slips under a card are as they were.
- **Checked**: `node scripts/kalshi_group_e2e.js` passes; the Kalshi tab and Compare in Chromium at 430px wide with the same six players side by side (screenshots). **Not checked**: on the phone itself.

## 2026-12-04 session (scanner tabs: card headers lined up, as Compare's)
- **The scanner tabs' player headers are in the same fixed columns as Compare's** (Max, 12-4: "So same everywhere"). Kalshi, Polymarket, Novig and ProphetX cards (`kcard`, `ncard`): who, then the best EV, ↻ and the arrow, each in a slot of its own width (`pcChev`'s `.pslot`), so they sit in the same place on every card. A long name wraps in its column and the team and time go under it whole; before, the name never wrapped and the team and time were cut short with "…". `public/nba_scan.html` (`.pc .p1` a grid, the name, GTD tag and team/time in `.pwho`: the page's `.who` is the table rows' and a phone rule stretches it over 4 columns).
- **Checked**: `node scripts/kalshi_group_e2e.js` passes; the Kalshi and Novig tabs in Chromium at 430px wide with six players, long names and a GTD tag (EV, ↻ and arrow lined up on every card, folded and open). **Not checked**: on the phone itself; a run's "2/5" beside ↻ fits its slot by measure only.

## 2026-12-04 session (Compare: card headers lined up)
- **Compare's player headers are in fixed columns** (Max, 12-4, a phone screenshot: "The names and dates get weird", then "Not lined up"). They were one flex line: a long name ("Victor Wembanyama + Dylan Harper", "Zaccharie Risacher") squeezed the team and time into a narrow column of their own, and the EV and Rescan sat at a different place on each card. Now: who, then the best EV, Rescan and the arrow at the same widths on every card. A long name wraps in its column, and the team and time go under it whole when they don't fit beside it. `public/best.html` (`.pc` a grid, the name, GTD tag and team/time in `.who`).
- **Checked**: Compare in Chromium at 430px wide with the screenshot's names and a GTD tag (the EV, Rescan and arrow lined up on every card). **Not checked**: on the phone itself.

## 2026-12-04 session (a slip with a bet: green edge and tint)
- **A slip with money on it stands out** (Max, 12-4, of Compare's "In: $99.98 at +525" line: "Make it stand out a lot more. Like a green bar on the left"). A 4px green edge on the left, a faint green tint, and its bet line in green. `public/best.html` (Compare: `.slip.has`, `.mine`; `slipRow` marks a slip with a bet). `public/nba_scan.html`: the scanner tabs' green edge (`.row.has`, 3px before) is 4px, a slip with it is tinted (not with Hide my bets on), the "Also in" lines are green, and a slip with only another book's bet on it (`KMINE`) gets the edge too (`kslip`, `nslip`).
- **Checked**: `node scripts/kalshi_group_e2e.js` passes; Compare and the Kalshi tab in Chromium with stubbed bets (screenshots: the edge, the tint, the green lines). **Not checked**: on an iPhone (the tint is CSS `color-mix`, iOS 16.2 and later; older Safari shows the edge without the tint).

## 2026-12-04 session (every tab: bets on their slips, none listed in a card's header)
- **A player's bets are shown on their slips on every tab, and no longer listed under his name** (Max, 12-4: "Do the same on the Kalshi tab", then "Do it everywhere. Idk if I even want them listed out if card can't be priced. Remove it"). The header keeps the total ("$309.98 in · $85 over his QK $225") and the bar. A bet whose slip is not on the open card (under the Min EV, gone from the board, a folded card) is counted in that total and listed nowhere. Hide my bets hides the slip lines too.
  - `public/nba_scan.html`: the Kalshi and Polymarket cards (`kcard`) and the Novig and ProphetX cards (`ncard`) lose their lists ("not on the board", the Novig notes, "on slips not listed here"); `novLines` and `kposAt` are gone. New `placeBets`: each bet the slip's own In column doesn't already show (a Kalshi slip's holding, a note on the slip's own key) goes on the slip it is, as "Also in: $40 at +500 · 6.00x · Novig" under the slip's name (`KMINE`, shown by `slipCells`' `mine`). Matched (`posOnSlip`, `noteLegs`, `sameLegs`): by the other book's combo on the slip (`row.books`), by the markets (`held`), by a Novig note's legs' Novig ids (`L.nv` on a Kalshi slip), or by the legs' words with the player's name taken out (`sigOf`; a Kalshi holding's words from its tickers, `kposLabel`).
  - `public/best.html` (Compare): `moneyLine` no longer lists the bets with no slip on the card, folded or open.
- **Checked**: `node scripts/kalshi_group_e2e.js`, `node scripts/kalshi_group_check.js`, `node scripts/nba_ev_formula_check.js`, `node scripts/nba_null_ev_sort_check.js`, `node scripts/bet_books_e2e.js` pass. In Chromium with stubbed endpoints, the Kalshi tab: a Kalshi holding in its slip's In column, a Polymarket position, a Novig note and a tracker's bet each on their slip, the header the total only, folded or open; the Novig tab: a Kalshi position (by the combo on the row's books), a Polymarket one and a note each on their slip; Compare: the header the total only. **Not checked**: the live accounts' titles and tickers (a word match missed leaves a bet in the total only, not shown anywhere).

## 2026-12-04 session (Compare: a bet shown on its own slip)
- **A bet on a slip that is on the player's card is shown on that slip, not in the player's header** (Max, 12-4: "Don't show the bets I took for him under him if the card is below it. Let me see it on that card"). Under the slip's name: "In: $99.98 at +525 · 6.25x · Kalshi". The header keeps the total ("$99.98 in of QK $226 · $126 to go") and lists only the bets with no slip on the card (a slip under the Min EV, gone from the boards, or bet elsewhere). A folded card lists them all in its header, as before.
  - `public/best.html`: `onName` gives each bet a test for its slip; `posHit` (a Kalshi or Polymarket position: that book's combo on the slip, by its ticker or its markets), `noteHit` (a note of the main tab's or of this page: its board and key, the slip's own or a book's row of it), `fileHit` (a tracker's bet: the same legs in its words). `moneyLine` puts each matched bet in `ONSLIP`; `slipRow` shows them (`.mine`).
  - `server.js` (`/api/nba/best`): a Kalshi or Polymarket book on a slip carries `lk`, its row's markets (`nvRowLegKey`, `nvPolyLegKey`), so a position bought on an older ticker of the same legs still finds its slip.
- **Checked**: `node scripts/kalshi_group_e2e.js`, `node scripts/kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py` pass. The page in Chromium with stubbed endpoints: a Kalshi position matched by its markets and a Novig note by its key each on their slip, a position with no slip left in the header, all three back in the header when the card is folded. **Not checked**: against the live Kalshi and Polymarket accounts (that a real position's markets and the row's give the same key; the Kalshi tab matches them the same way). A tracker's imported bet is matched only when its label reads the same as the slip's, so many will stay in the header.

## 2026-12-04 session (paper account: no cap on a ticket's stake)
- **A paper ticket's stake is the full quarter Kelly in $100 units** (Max, 12-4: "Don't do at most $100 ticket"). It was capped at one unit. `paperTrade.js` (`RULES.maxStakeUnits` gone), `public/paper.html` (the rules' text). A +12.5% slip at 3.6x is now $120 (was $100). The largest the rules allow is a +35% slip at 1.5x, about $1,750; most are under $200.
- **Checked**: `node scripts/paper_check.js` ($120 on +12.5% at 3.6x, a win of $312, open risk still held to $12,500).

## 2026-12-04 session (paper account: $50,000 bankroll, $100 units)
- **The paper account starts at $50,000 and stakes in $100 units** (Max, 12-4: "Change bankroll to $50k and let's use $100 units"). It was $25,000 and $250 units. The paper account only: every board keeps its $250 units. `paperTrade.js` (`RULES.bank0`, `RULES.unit`); a stake is still the boards' quarter Kelly (QK) in this account's units, one unit ($100) at most. Open risk is 25% of the bankroll, now $12,500. `public/paper.html`: the rules' text and Reset's wording take the numbers from `RULES`.
  - Tickets already taken keep their stakes ($250-unit sizing); the bankroll shown is $50,000 plus their profit. A Reset starts a clean run at the new sizing (the database keeps the old run).
- **Checked**: `node scripts/paper_check.js` (a stake capped at $100, a win of $260 on $100 at 3.6x, open risk held at $12,500).

## 2026-12-04 session (paper account: no limit on a game)
- **The paper account has no limit on one game** (Max, 12-4: "Same with limiting a game", after the pass cap came off). It held 4 tickets and 3 units at risk a game (`RULES.perGame`, `perGameUnits`), first come first taken, so a better slip on a game already full was passed. Slips on one game do move together (a blowout, overtime, the pace) and quarter Kelly sizes each as if alone, so the account's swings are bigger now. The strongest tie is within one player, and those rules stay: 2 tickets a player a game, never the same stat and side twice. Open risk (25% of the bankroll) still caps the whole. `paperTrade.js`, `public/paper.html` (the rules' text). An older decision's "game limit" count still reads.
- **Checked**: `node scripts/paper_check.js` (now: five players' slips on one game, all taken).

## 2026-12-04 session (paper account: no cap on a pass's tickets)
- **The paper account takes every slip that clears its rules in a pass** (Max, 12-4: "Is there a reason to only take x bets from a scan? Could be leaving good bets as taking more bad ones"). It took six a pass at most (`RULES.perPass`). That cap ranked by when a slip showed up, not by how good it was: a pass with ten good slips lost four, and a later pass with six weaker ones took all six. It was there against one bad pass (a stale file making a whole board look +EV); the per-player, per-game and open-risk (25% of the bankroll) limits already hold that risk in dollars. Within a pass the slips furthest above their floor still go first, so a limit reached passes the worst. `paperTrade.js` (`RULES.perPass` and its skip gone; an older decision's "pass limit" count still reads), `public/paper.html` (the rules' text).
- **Checked**: `node scripts/paper_check.js` (now: ten clear slips in one pass, all ten taken, best first). **Not checked**: how often the open-risk limit binds on a real night: the page's "Best passed" lines say when it does.

## 2026-12-04 session (paper account saved to the database)
- **The paper account is saved to Postgres** (Max, 12-4: "And save this data so we can track it"). It was in `paper.json` only, which a redeploy loses without a volume, and which keeps the last 60 decisions and 40 prices a ticket. `scanDb.js`: new tables, made at start beside `bets`:
  - `paper_tickets`: every ticket (book, board, sport, player, slip, game, start, stake, payout, fair chance, EV taken and its floor, result, profit, close and its EV; the whole ticket in `data`). `run` is when the account was started: a Reset starts a new run and nothing is deleted.
  - `paper_marks`: every later price of a ticket's slip (its EV trail, from a pass or a reprice), or why none came. All of them, not the last 40.
  - `paper_passes`: every decision (the pass, priced, taken, the skip counts by reason, the best passed over).
  - view `paper_ev`: a ticket with its EV taken, last EV before the start, CLV, result, and how many prices it got.
  - `paperTicket`, `paperMark`, `paperPass` queue a change; `flushPaper` sends it every 5 seconds. `stats()` (the database's numbers) counts them too.
- **Read back after a redeploy**: where there is no `paper.json` at all at start (no volume), the latest run comes back from the database (`loadPaper`, `PAPER.restore`). An account just reset has its file, so a Reset is not undone by a restart.
- `paperTrade.js`: told the database of each new or changed ticket (taken, priced, graded), each price, each decision (`opt.db`). `server.js`: `PAPER` given `SCAN_DB`; new `GET /api/paper.csv` (every ticket of this run: EV taken, last EV, CLV, result), behind both passcodes.
- `public/paper.html`: says where it is saved (the database, or a red "Not saved to a database" with whether the file is on a volume), and a "⬇ CSV" button.
- **Checked**: `node scripts/paper_check.js` (new: the CSV, refused without the Kalshi passcode); with `PAPER_PG` against a local Postgres 16 (new: it makes and drops a database of its own): both tickets with their close in `paper_tickets` without the row copy, the three reprices in `paper_marks`, the three decisions in `paper_passes`, CLV in `paper_ev`; a restart with the file gone reads the run back (tickets, trails, decisions); a Reset then a restart stays empty while the database keeps the old run. Run twice against the same server, no database left behind. `BETBOOKS_PG=... node scripts/bet_books_e2e.js` (the schema with the new tables on a fresh database), `node scripts/kalshi_group_e2e.js`, `node scripts/poly_grade_check.js` pass. The page opened in Chromium with no errors.
- **Not checked**: Railway's Postgres itself. The tables are made on the first start after this deploy; nothing from before this change is in them, except what the account still holds (each ticket is sent at its next change, a price or its result).
## 2026-12-04 session (phone tabs a smidge lower)
- **The top row of tabs on a phone sits 6px lower** (Max, 12-4, a screenshot of the Scanner/Novig/Kalshi row: "Move this down a smidge"). `public/index.html`, the `.sport-bar` rule under `@media (max-width:760px)`: the top padding is now the status bar's own space (`env(safe-area-inset-top)`, was that less 6px), and 10px past it on a phone with no notch (was 4px). The desktop bar is unchanged.
- **Checked**: rendered `index.html` at a phone width in Chromium; the rule parses and the bar draws. Chromium has no safe-area inset, so that was the no-notch case (10px above the row).
- **Not checked**: on an iPhone with the island, where the 6px comes from the inset. No script covers this page's layout.

## 2026-12-04 session (paper account: reprice and the EV trail)
- **Reprice on the paper tickets** (Max, 12-4: "Can you add reprice so I can see if EV is moving with you"). `paperTrade.js`: each ticket keeps a copy of the row it was taken off (`copyRow`) and an EV trail (`marks`: `{ at, x, ev, fx, src }`, or `{ at, why }` when no price came; the last 40). `toReprice`, `mark`. `server.js`: `nvPaperReprice` asks each open ticket's slip again, one at a time, through a board row's ↻ (`nvRequote`, which takes the ticket's row as a new last argument `rowIn`, so a slip no longer on the board can still be asked; it runs on the pooled keys, and a combo already made costs nothing of the week's allowance). New `POST /api/paper/reprice { id? }`: one ticket, or every open one (at most 25 a round). By itself every 30 minutes for the tickets no pass or reprice has priced in the last 20. A started game is not repriced.
  - A later pass's price for the slip goes on the trail too (it used to set the close only). The last price before the start is the ticket's close (CLV), as before.
  - `public/paper.html`: a ↻ on each open ticket and "↻ Reprice all"; each ticket shows ▲/▼ points of EV since it was taken, and its trail (EV taken → each later EV, its payout and age). A reprice that got no price says why.
  - `scripts/fixtures/kalshi_group_stub.py`: with `STUB_REQUOTE=x`, `--requote` prices the slip at x (only `paper_check.js` sets it; the Kalshi group check is unchanged).
- **Checked**: `node scripts/paper_check.js` (new: the trail from a reprice, a reprice with no price, a later pass; the 30-minute round leaving out fresh tickets; no reprice after the start; on the server, `POST /api/paper/reprice` for one ticket and for all, refused without the Kalshi passcode). The page opened in Chromium with ↻ and Reprice all pressed (no errors). `node scripts/kalshi_group_e2e.js`, `node scripts/kalshi_group_check.js`, `node scripts/bet_books_e2e.js` pass.
- **Not checked**: a real reprice on Kalshi or Polymarket. Each one is a real price request: a round of 25 tickets is 25 asks, plus Novig's price for each Kalshi slip.

## 2026-12-04 session (Polymarket results: Void that wasn't)
Max, 12-4, after the entry below went out: "These did not void" (Bet history: the Stafford KC @ LAR combos all "Void · Polymarket's result"; Polymarket's own history has three lost and one won).

- **The cause**: `scan_polymarket.py history()` worked a settled combo's result out of the resolution activity's figures (cost before, realized before and after). On the real account those figures do not carry the payout, so every settled combo came out between "won" and "lost": Void. The 8 bets given a result at 04:30 UTC were most likely Void too, which Max then marked Lost by hand. The entry below let the account's result replace a hand one, so his Losts became Void.
- **The result now comes from the settlement price** (`combo_value`): first the combo's own (`GET /v1/markets/{slug}/settlement`; docs, combos-takers: "A combo settles on its own symbol"). If that is not published, the legs' settlements: a buy leg is worth its settlement price, a sell leg 1 minus it. The combo is lost as soon as one leg settles against it, and is the product of the legs once all have settled (won at 0.99 or more, lost at 0.01 or less, Void between, a leg at its last fair price). When neither can be read, the combo gets no result rather than a wrong one, and the script says so on stderr. The resolution activity is now used only to know that the combo settled and how many contracts were held.
- **Settled prices are cached** in `poly_settled.json` beside the boards (`NBA_DATA_DIR`, else `/data/nba`, else the temp dir): a settled price never changes, so each combo is asked about once, not at every 10-minute read of 30 days of history. Only public prices are kept there.
- **A result Polymarket gave follows Polymarket** (`nvPolySync`): when the account's result changes, the bet's does; when the account no longer gives one, the result is taken off. So the wrong Voids correct themselves at the next read. Max's hand Losts that were turned to Void come back as the account's real results.
- **Checked**: `python3 scripts/poly_history_check.py`, rewritten for this. A fake activity feed whose realized figures do not move, as the real one seems to do. Covered: won by its legs, lost by its own price, lost by one leg while another is still open, no result while a leg is open, no result when sold out, a first page with no `eof`, and a second read that takes settled prices from the cache. `node scripts/poly_grade_check.js`, now with a Polymarket Void that becomes Lost and one taken off. `bet_books_e2e.js`, `kalshi_group_e2e.js`, `kalshi_group_check.js` pass.
- **Not checked**: the real settlement endpoint. Whether it answers for a combo's symbol (if not, the legs are used), and whether its price is 0 to 1 as the docs give it (anything else is not taken). The real resolution activity's fields were not seen either; the Void reading only says they don't carry the payout as the script assumed.
## 2026-12-04 session (paper account; over-100% slips kept on the boards)
Max, 12-4: "Can we add a paper trading account to see if you auto bet poly and Kalshi. I'll let you use your judgement on what rules to give it. If you were trading. Basically every new scan, it'll make a decision." Then "Just those 2 books because those can be auto bet", "Grading is important but the rules are way more important", "Don't drop any over 100%. Fix that in scanner", and "Let me see open bets from a button on the open bets page".

- **The paper account** (new `paperTrade.js`; `server.js`: `PAPER`, `nvPaperPass`, `GET`/`POST /api/paper`; new `public/paper.html`, opened by the new "Paper bets" link on My bets). Nothing is bought. After every Kalshi or Polymarket pass (Fetch, Auto-scan, Compare; a pass stopped part-way too: `startNovigScan` and `startKalshiGroup` call `nvPaperPass` as they end), the rows that pass priced are put to the rules below. What clears them is a ticket at the price the pass quoted, after the fee. The account starts at $25,000 (100 units of $250). Kept in `paper.json` beside the boards. The page's switch stops new tickets (open ones are still graded), and Reset clears the account. With a Kalshi group only the owner can switch or reset it. The rules are `RULES` in `paperTrade.js`, and the page shows them as they are:
  - **Passed over:** the wide board; a quote over 15 min old; a row the board hides (`nvLong`, `nvOut`); a questionable player (`nvFlag`); a `rough` or `model` leg; a game under 10 min or over 36 h off; a payout outside 1.5x–12x; a slip `boxScores.js` can't settle (soccer).
  - **Edge:** 5% for two legs, +2% each leg past two, +3% over 6x. Over 35% is passed: a wrong fair value (stale leg, news) is likelier than the edge. If the other book (Kalshi or Polymarket) paid more for the same slip (`nvBooksOf`) in the last 30 min, it is taken there, not here.
  - **Limits:** one ticket per slip ever, on either book (by key or `nvSigs`). Per player per game: 2 tickets, never the same stat and side twice. Per game: 4 tickets, 3 units at risk. Everything open: 25% of the bankroll. 6 new tickets a pass, furthest above their floor first.
  - **Stake:** quarter Kelly in $250 units (the boards' wager), one unit at most.
  - **Results** off ESPN's box scores (`BOX.got`), every 10 minutes, once a game is 3 hours old. A DNP, a push or a leg not found is void, and so is a ticket not settled in 4 days. **CLV**: a later pass's price for the slip on the same book before the start is the ticket's close.
  - Each pass's decision is kept (the last 60): priced, taken, the skip counts by reason, and the five best slips passed over with why, to see when a rule is too tight.
- **Slips over 100% EV stay on the Kalshi and Polymarket boards** (`scan_kalshi.py flag_too_good`; the pass and ↻ in `scan_kalshi.py` and `scan_polymarket.py`). They were dropped (`too_good`). Now the row carries `too_good` (the reason, ending "our fair value may be wrong"), and the board shows a red ‼ with it on hover (`nba_scan.html sharpWarn`). The Bet button's own check is unchanged: it still refuses to buy one. Bet history still leaves such bets out of its totals. The paper account passes them (over 35%).
- **Checked**: new `node scripts/paper_check.js`: each rule against made-up rows and a fake box-score reader (floors for two legs, three legs and a long payout; too good; stale; started; far; rough; hidden; questionable; the other book's better price, an hour-old one not counted, Novig's not counted; ungradable; wide), the limits (same slip, same signature on the other book, same stat and side, per player, per game, per pass, open risk), CLV, a win graded off the box score, a void after 4 days, off and reset; then the real server with `scripts/fixtures/kalshi_group_stub.py`: a Kalshi tab's Fetch gives one decision per board and two tickets, the routes want both passcodes, `paper.json` is written. The page was opened in Chromium against that server (no errors). `flag_too_good` called directly. `node scripts/kalshi_group_e2e.js`, `node scripts/kalshi_group_check.js`, `python3 scripts/kalshi_shard_check.py`, `node scripts/bet_books_e2e.js`, `node scripts/poly_grade_check.js` and `py_compile` pass.
- **Not checked**: a real pass. So not whether real rows' game names line up across Kalshi and Polymarket (`nvGameName`; the per-game limit counts them apart if not), nor ESPN grading of real NHL "points" legs (ESPN's hockey box score may not give points; such a ticket would be void). Paper fills at the quoted price; a real buy can miss or fill worse.

## 2026-12-04 session (Polymarket results on Bet history)
Max, 12-4: "Poly not auto grading" (a screenshot of Bet history: the Stafford KC @ LAR combos all Lost, with the Won/Lost/Void buttons), then "Maybe they aren't going through" (Polymarket's own history: one combo won +$683.72 and three lost, 46 to 60 minutes before).

What the server's logs showed: the account's history is read (`nvPolySync`, every 10 minutes and when the page opens). At 04:30 UTC one read gave 8 bets a result; the reads after it gave none. Max's phone sent grade POSTs at 04:24–04:25 UTC, as the combos settled, and again at 05:09–05:13. Three things in the code kept Polymarket's results from showing, or from landing:
- **A hand result blocked Polymarket's for good.** `nvPolySync` skipped any bet that already had a result unless it came from the box score. A bet marked by hand while the account was still settling never took the account's result, a win included. Now the account's result replaces a hand or box-score one. It does not replace the export file's. A hand result also stands on a combo sold before it settled, since the account has no result for it.
- **A bet Polymarket graded looked like a bet graded by hand** (`public/bet_review.html`). Kalshi's results hide the Won/Lost/Void buttons. Polymarket's left them up, and nothing said where the result came from; tapping "Lost" on a bet already Lost cleared it. Now a Polymarket result reads "· Polymarket's result" and has no buttons, as Kalshi's has none.
- **A bet was matched to the account's combo by its legs only when it had no combo symbol.** A note whose row carried another symbol for the same markets was never given a result. Now a bet matches by its symbol or by the markets its row is on (`nvPolyLegKey`), as Kalshi's settlements match by ticker or legkey.
- `scan_polymarket.py history()`: the activity pages are followed until `eof` is true. Before, a page that left `eof` out was taken as the last (the docs say to page "until the response returns eof: true"). A resolution with nothing held on the buy side (sold first) no longer reads as "lost"; it has no result, and the bet is marked "sold on Polymarket before it settled: mark it by hand".

Bets Max marked by hand on combos the account has settled take the account's result at the next read (within 10 minutes, or on opening Bet history).

- **Checked**: new `node scripts/poly_grade_check.js` (the server against `scripts/fixtures/poly_history_stub.py`): a hand Lost replaced by the account's win (+$123.50 on $50 at 3.47x), a note with another symbol matched by its markets with no second entry, a sold combo keeping its hand result, an export result kept, a waiting bet graded. Three of these fail on the code before this change. New `python3 scripts/poly_history_check.py` (`history()` against a fake activity feed: won, lost, sold out, a first page with no `eof`). `node scripts/bet_books_e2e.js`, `node scripts/kalshi_group_e2e.js`, `node scripts/kalshi_group_check.js` pass. `py_compile` on the script.
- **Not checked**: a real Polymarket account read, so not whether Polymarket's replies leave `eof` out, or whether its combo resolutions carry the fields as the docs give them. Nor which of Max's bets were matched at 04:30: the ledger was not read from here.

## 2026-12-04 session (CLAUDE.md and PROJECT_OVERVIEW.md)

- **`CLAUDE.md` rewritten** (Max, 12-4: "Do we have a good MD file??"). It was one rule (push to `main`). It now has what the app is, a map of the code, how to run and deploy it, the environment variables that switch each feature on, which check to run for which area, and the house rules this file already follows: an entry here for every change quoting the request, what was and wasn't checked, $250 units, grep `server.js` and this file rather than reading them whole.
- **`PROJECT_OVERVIEW.md` brought up to date.** It described the MLB pitcher tool and some NBA. It now covers every book (Novig, Kalshi, Polymarket, ProphetX, DraftKings), the pages, how a scan runs from Fetch to board, the scanners' copula pricing, the Kalshi group, bet tracking, the daily data job and deploy state. The MLB section keeps its math, fixed where it had gone stale (`K_2WAY` is 25, not 50) and cited by function name instead of line numbers that no longer matched.
- **Checked:** the Kalshi group, bet book, Novig (gate, live, live server, alerts), NBA EV/OCR/first-dunk and FV-fallback checks were run here and pass, and `python -m py_compile` over every script passes, so the commands and expected lines in `CLAUDE.md` are right. **Not checked:** `scripts/nba_dk_match_tests.py` (needs `curl_cffi`, not installed here) and the DK, proxy and soccer smoke scripts (not run).

## 2026-12-04 session (NHL in Bet history)

- **NHL is back in Bet history, for every book except Novig** (Max, 12-4: "add NHL back to results tab. From all books but Novig. So poly, px, and Kalshi"). `server.js`: `nvKeepLg(book)`.
  - **ProphetX**: Pikkit's sync now keeps ProphetX NHL same-game parlays. Before, it kept NBA, NFL, CBB and soccer only. Novig's NHL is still left out. The next sync reads every bet Pikkit has once (`lgv` 5), so ProphetX NHL bets dropped earlier come back.
  - **Kalshi**: already kept NHL from the account's history (12-3). No change.
  - **Polymarket**: an account combo whose markets' slugs carry `nhl` is filed as NHL. It was guessed from the legs' stats, and NHL legs have none, so these showed under "Other". The last 30 days are relabelled at the next account read. Older ones are relabelled by "Bring in the history".
  - **Checked** locally against a stand-in Pikkit with a ProphetX NHL SGP, a Novig NHL SGP and a ProphetX NBA SGP: ProphetX NHL and NBA kept, Novig NHL not. The same check fails on the old code. `scripts/bet_books_e2e.js` passes. **Not checked**: the Polymarket slug match against the real account (it assumes slugs like `aec-nhl-bos-tor-...`).

## 2026-12-04 session (Compare: CBB and NHL)

- **Compare has CBB and NHL** (Max, 12-4: "On compare page, let's add CBB and NHL. We have 3-4 members now so can have more scans").
  - CBB: Novig, Kalshi and Polymarket. NHL: Novig (its props and teammates board) and Kalshi (linemates). ProphetX has neither, and Polymarket has no NHL. A book with no board for the sport has no column, and the Fetch button counts the books ("Fetch all 3").
  - The ⚠️ for a game on a later day shows on CBB and NHL too.
- **Kalshi CBB, Kalshi NHL, Polymarket CBB (and every other one-board Kalshi or Polymarket tab) are now split between the group's pooled keys**, as the NBA and NFL tabs already were: from Compare's Fetch, Auto-scan, and the tab's own Fetch (not a Fetch of picked games). With no members it runs on the one key, as before.
- **NHL in Auto-scan** (Max: "Add auto scan"): a sport chip on the Scanner tab for Novig (the NHL props and teammates board) and Kalshi (Kalshi NHL). Off until picked there. NHL Lines stays Fetch only.
- **ProphetX NHL** (Max: "Add nhl to prophetx too"): a new board, `pxnhl` (ProphetX tab, Compare's NHL column, an Auto-scan sport on ProphetX). It is the Kalshi NHL board's linemate slips (goal, assist and point legs) read off ProphetX's public NHL markets (`scan_prophetx.py --league nhl`), the way ProphetX NFL reuses the Kalshi NFL slips. A skater's team is the teammates file's (ProphetX's props don't name it). On 12-4 ProphetX's makers had no offers on NHL prop parlays a day out ("no maker answered"); expect slips nearer puck drop.
- **$250 a unit everywhere** (Max: "Make everything a $250 unit"): the Novig NHL and Kalshi NHL boards were $500 (`scan.py`, `scan_kalshi.py`).
- Check: `node scripts/kalshi_group_e2e.js` (new: Compare CBB and NHL, and the one-board split, NHL in Auto-scan).

## 2026-12-04 session (branch `claude/clever-keller-m42aed`, not on `main`)

- **Each person's own bets and Pikkit** (Max, 12-4: "let's let people log in to their own Pikkit as well. Some of them like the tracking"; "We need to add user id in bet database"). Details: `docs/kalshi_group_plan.md`, "Each person's own bets".
  - Every Kalshi group member has their own Bet history, Open bets and Pikkit connection. Members' notes, Bet button buys, Pikkit sync, and Kalshi/Polymarket history and settlements go in their own ledger, read with their own keys. The owner's files and pages are unchanged.
  - The database's `bets` table has an `acct` column (`owner` or the member's id) and is keyed by `(acct, id)`. Existing rows become the owner's on the first start.
  - Pikkit's request budget stays one for the server. A session that Pikkit refuses is paused on its own.
  - A member taken out of the group loses their ledger, their Pikkit session, and their database rows.
  - Check: `node scripts/bet_books_e2e.js` (and `BETBOOKS_PG=...` for the database part).
- **Kalshi group** (Max, 12-4: "a group of us are all using the tool. We must share scans"). Plan, routes and tests: `docs/kalshi_group_plan.md`. Off until `KALSHI_VAULT_KEY` is set, and with no members everything behaves as before.
  - Each member joins from an invite link with their own Kalshi passcode and Kalshi key, and optionally a Polymarket key. Each key is checked with Kalshi or Polymarket before it is saved, encrypted, and never sent back.
  - A group tab's pass is split by game between every pooled key, one process a key (`--shard i/n`), so no game is asked twice. The tab line shows the pooled week, yours, and whose keys the next pass uses.
  - The board is shared and only grows (Max: "people only update plays, they can't delete"). A Fetch adds and re-prices. A slip asked with no price comes off, and so do started games. Rows a pass didn't reach stay.
  - ↻, Fetch all 4 books, rescans and the Pikkit button's ↻ only look up prices, so they run on the pooled keys with the most of their week left (Max: "why can't fetch all 4 books use everyone's keys?"). A member with no Polymarket key still gets Polymarket's price.
  - Bet, positions and the API tier run on the caller's own keys. Only the starter or the owner can stop a pass.
  - New Group page: `/kalshi_group.html`.
- The First Dunk and Ladder buttons are hidden on the home page (Max, 12-4: "just hide tabs"). Their pages still open by `?sport=`.
- Kalshi cash-outs removed (Max, 12-4: "Remove all the code from that. It's never good."): the route, `scan_kalshi.py --cashout`, and the Open bets panel.
- **Novig's keyless quote at its documented limit, for the whole server** (Max, 12-4: "raise our Novig burst to what they say"). Novig allows a burst of 10 per IP, then 1 a second. Each script used to keep its own pace (the Novig boards 5 then 1 every 1.1 s; the Kalshi, Polymarket and ProphetX Novig loops 1 a second each), so two running at once went over the limit and drew 429s. Now every keyless quote (`novig.parlay`) waits on one bucket shared by every process: a locked file beside the boards, 10 to start, 1 back a second. A 429 holds everyone for its Retry-After. Check: `python3 scripts/novig_gate_check.py`.
- **Novig live feed over its websocket** (Max, 12-4: "Let's use websocket"). Plan, settings and checks: `docs/novig_live_feed.md`. Off until a read key is set (`NOVIG_READ_KEY_ID`, `NOVIG_READ_KEY`; `scripts/novig_read_key.py` makes one from the management key, on your computer).
  - One process (`novig_live.py`) watches every NBA, NHL and NFL market type the scanners read, as whole boards up to Novig's 8,192-market cap. `novig.catalog()` answers from it with no request, so legs are current to the second.
  - A slip quoted above fair is checked against its legs as they are now, at once (not only once a pass is 2 minutes old). ↻ reads its legs off the feed too.
  - Novig passes ask slips whose legs moved since their last ask first. Every slip is still asked once a pass.
  - Slip quotes are no faster: still Novig's keyless 10, then 1 a second.
  - The Scanner tab's Novig card says whether live prices are on.
- **The Scanner tab with a group:**
  - It says whose Fetch each book is running ("kshock's Compare NBA Fetch"). Stop shows only to the person who started that pass, or the owner.
  - The Auto switches and sport chips are the owner's: Auto-scan runs on everyone's keys.
  - Kalshi's and Polymarket's week is the pool's ("· 3 keys").
  - Compare's Fetch puts Auto-scan's pass aside as before, and the caller's own, but not another member's Fetch: that book shows as busy (`held`).
  - A pass put aside comes back as whoever started it.

## 2026-12-04 session

- **Scanner tab**, and Compare's Fetch goes first (Max, 12-4: "I need a scanner page where I turn what all 4 are scanning and if it's on auto. If on the aggregator page I hit fetch nba, I want all 4 to stop what they are doing and do nba, then go back to what they were doing"; "we can remove auto scan from individual pages").
  - **Auto-scan by book.** Novig, Kalshi, Polymarket and ProphetX each have their own Auto-scan switch and their own sports (Novig: NBA, NFL, CBB, soccer; Kalshi and Polymarket: NBA, NFL, CBB; ProphetX: NBA, NFL). ProphetX can be on Auto-scan for the first time. A book keeps its sports while it is off. Taking a sport off, or switching a book off, stops the pass Auto-scan had running on it. Discord alerts go out while Novig's Auto-scan is on. The old one-switch state on disk is read as Novig on, and Kalshi and Polymarket on if they were (`server.js`: `NV_AUTO`, `nvAutoOn`, `nvAutoPrune`).
  - **The Scanner tab** (`public/scanner.html`, beside Compare, behind both passcodes) shows, for each book: its Auto switch and sport chips; what its slot is scanning now, how far along, and who started it (Auto-scan, a Fetch, or Compare's Fetch); what it goes back to afterwards; what Auto-scan runs next there; each sport's boards and how old their last pass is; and Kalshi's and Polymarket's combo count for the week. **Stop** ends a book's pass and drops what was waiting on it. Data: `GET` / `POST /api/nba/scanner`.
  - **The scanner tabs lose their Auto-scan button and sport chips.** Their status line still says whether Auto-scan prices the board, and points to the Scanner tab. `POST /api/nba/novig-cycle` is gone.
  - **Compare's Fetch goes first.** A book busy with another board (Auto-scan's pass or a Fetch) stops it and prices Compare's sport. When Compare's pass on that book ends, the stopped pass starts again from the top, and Auto-scan then carries on (`nvStash`, `nvResume`). A book already on that sport's boards is left to finish. Compare's line shows "then <board>" while a book has something to go back to. Compare's **Stop** now stops only the passes its Fetch started (Auto-scan's own NBA pass runs on), and the books go back at once.
  - Board names are shared in `public/utils/boardnames.js` (the scanner tabs, Compare, the Scanner tab).
  - **Checked** locally with a stand-in for the scan scripts (each pass 20 s): switching books on starts their passes; Compare's Fetch NFL stopped Novig's NBA, Kalshi's CBB and ProphetX's NBA, ran NFL on all four, and each went back to its pass when NFL ended; a Fetch NBA left Novig's NBA running; Compare's Stop sent Kalshi back to CBB; switches survive a restart; the Scanner tab, Compare and the Novig tab render with no script errors (phone and computer). **Not checked**: against the real books.
- Pikkit, second pass (Max, 12-4, 6:59 PM: still "refused (403)" after the fix below). The logs: after the reconnect at 6:54 it ran 3 minutes. A 429 came 5 s into a read-ahead, and the first ask after the 60 s pause got 403 `{"message":"Forbidden"}`. That is a firewall rate rule answering, not a dead session, and its window is minutes long, not seconds. Another push redeployed the server at 6:56 and also wiped the pause. Now:
  - **A hard budget**: at most 60 asks to Pikkit in any 5 minutes, every kind counted (`PIKKIT_MAX_5MIN`). The read-ahead may use half of it at most, so a Fetch always has room. Each 429 or 403 halves the budget (down to 10); each clean 5 minutes gives back a tenth. A Fetch that would wait more than 15 s says "Pikkit's budget is used … try again in N s".
  - **Slower spacing**: page asks 1 s apart (was 0.5), the read-ahead 3 s (was 1.5).
  - **A 429 pauses 5 minutes** (was 1), doubling to 30.
  - **Kept across redeploys**: the pause, the refusal and its recheck time, the budget and the last 5 minutes' asks are saved with the session (`pikkit_session.json`).
  - **Fewer asks**: a player's books' lines are read again after 20 minutes (was 5; every scan pass asks for its players), and used up to 45 minutes old (was 15). A failed read is retried after 10 minutes (was 1). The read-ahead covers games within 12 hours (was 36). A player's odds that answer 500 are no longer asked twice, and at most 3 of a name's ids are tried (was 6).
  - The 429 and 403 log lines say how many asks went in the last 5 minutes, so the real limit can be read off the next one.
  - **Checked** locally against a stub Pikkit: the budget stops the 13th ask of 12 with the wait; a restart keeps the budget used and a refusal (nothing sent after the restart, recovered at the recheck); a 429 pauses 5 minutes and halves the budget. **Not checked**: against Pikkit itself. Its real limit is unknown; 60 per 5 minutes is a guess on the safe side.

- Auto-scan no longer skips CBB and soccer (Max, 12-4: "Cbb skipped?", the Novig All tab showing NBA 2 min, NBA Team just now, NFL 6 min, Soccer 4 h, CBB 7 h). The server was redeployed every 3 to 10 minutes all afternoon (one deploy per push), and each restart started the cycle again from the top of its fixed order (NBA, NBA Team, NFL, CBB, soccer). The pass that was running was killed too, and it was not saved as started, so after a restart NBA looked due again. The cycle never got past NFL. Now (`server.js`, `nvCycleTick`) Auto-scan picks the board that has gone longest without a pass (its last start, finish, stop or no-games check), so a restart can't send it back to NBA. Each pass is also saved as soon as it starts. The page's "next" shows the same board. **Not checked**: on the live server (the change is deployed with this push).

- Pikkit stops dropping the session (Max, 12-4, Compare: "Pikkit keeps disconnecting"). The logs showed it wasn't the session expiring: the read-ahead of the books' lines (60 to 86 players every 10 minutes, about 10 asks each, 2 to 3 asks a second) ran for about an hour, then Pikkit answered **429** (too many asks) and then **403** to everything. After the reconnect at 6:31 PM the read-ahead started again at full speed and the new session was refused 40 seconds later. And once refused, the server kept asking for every player, which likely kept the block on. Now (`server.js`, `nvPkPace` / `nvPkHeard`):
  - **One pacer for every Pikkit ask.** The page's own asks (Fetch Pikkit, the sync, a price waiting on a player) go out at most one per 0.5 s. The read-ahead goes out at most one per 1.5 s, and only when no page ask is waiting. The read-ahead reads the soonest games first. `PIKKIT_GAP_MS` and `PIKKIT_BG_GAP_MS` change the two gaps.
  - **A 429 pauses** every ask (Pikkit's Retry-After, else 1 minute, doubling to 15) and doubles the read-ahead's gap (to 20 s at most). The gap eases back 2% with each good answer. A Fetch during a long pause says so instead of waiting.
  - **A 401 or 403 pauses** every ask of that session, and nothing more is sent. The server checks the session once (`/login/validate`) after 5 minutes (`PIKKIT_RECHECK_MIN`), doubling to an hour while it stays refused. When Pikkit takes it again, the read-ahead starts again by itself. Compare and Open bets say "Pikkit refused the session (403) N min ago: paused, trying it again in M min (connect again if it stays refused)". Connecting a new session lifts the pause. The log keeps the first 200 characters of the refusal, so the next one shows whether it was Cloudflare or Pikkit's API.
  - **Checked** locally against a stub Pikkit: asks spaced 500 ms apart; after a 403 no further ask is sent and the routes answer at once with the pause; the session recovers when the check passes; a session that stays refused is rechecked with longer waits; a new connect lifts the pause; a 429 pauses for 60 s and slows the read-ahead to 3 s. **Not checked**: against Pikkit itself, and whether 1.5 s a read-ahead ask is slow enough for Pikkit's limit (it backs off by itself if not).

- Compare's Novig links open the app on a phone again (Max, 12-4: "Novig links don't work"). On a phone, both the Novig price and the **Open on Novig** button were plain `novigapp://events/<ids>` links. Compare runs inside a frame on the main page, and iOS ignores an app link tapped inside a frame. The scanner tabs open theirs from the top window (`window.top.location`); Compare now does the same (`best.html`). A computer's link (`/n/<ids>`, a new tab) is unchanged. **Not checked**: on a real phone.

## 2026-12-03 session

- Compare's Pikkit panel says "Sportsbooks via Pikkit · now" for a price just asked (it said "now ago").

- Compare on a phone shows the fair value again (Max, 12-3: "Missing FV. make font smaller so doesn't look too crowded"). The phone row hid the Fair column; it is back as the first number after the slip (bet | fair | best price | EV | bet size). To make room, and so the page looks less crowded, the phone text is smaller: the slip 12.5px (was 13.5), the numbers 13px (was 15), the EV badge 12px, the player's header 14px (was 16), the leg chips, buttons and Pikkit panel a size down, and the columns closer together. A PC is unchanged. Checked by rendering Compare at iPhone width with stand-in slips.

- Every slip, leg and bet line in one wording and one order (Max, 12-3, Compare's Stafford rows: "U20.5 CMP · U214.5 PASS YDS", "under 21 completions · under 225 passing yards", "215+ passing yards · 21+ completions · 32+ pass attempts", "32+ PASS ATT · KC -1.5": "make all of this consistent"). `public/utils/legtext.js` (`legText`, `legRank`) shows each in Novig's short style whichever book wrote it: an Over "21+ CMP", an Under "U20.5 CMP" (Kalshi's "under 21 completions"), a bet's "over 3.5 receptions" "4+ REC", a TD "1+ TD" / "U0.5 TD", PRA "PRA", a game total "Over 44.5 1H" (Novig's "KC @ LAR 1H Over 44.5"); and the legs in one order: a teammate's leg first, then the player's own by stat (PASS ATT, CMP, PASS YDS, PASS TD, rushing, receiving, TD; PTS, REB, AST, 3PM...), then game lines. Used on Compare (the slip, its leg chips, the bets beside a player, the name filter) and every scanner tab (all books' rows, not only Kalshi's and Polymarket's as before; the leg chips; the bet lines; "already on"). Only what is shown: the rows' own labels, which bets and Kalshi's holdings are matched by, are as the scanners wrote them. Compare's leg with no text of its own reads "U13.5 PTS" (was "≤13 PTS"). Checked by rendering Compare with stand-in slips.

- Pikkit finds the game lines (Max, 12-3, Jayden Daniels · 30+ pass attempts · 20+ completions · TEN moneyline: "this should be an easy SGP to price via pikkit. no Ten ML is wild"; LAR 1H moneyline before it). No game line had ever been found: Pikkit words a game's picks by team name ("Titans Moneyline") and the boards by code ("TEN"), and a spread's pick was read without its number. Teams are now known by code, nickname or full name (all 32), a spread's pick reads "Titans +3.5 Spread", a team total's carries its team, a board leg's team is read from its text only where it is a team's code ("New York Jets" no longer reads as "NEW"), and where the player's odds name no game it is found by Pikkit's game search for a team on the slip (the game starting within 6 hours of the slip's). A game line still not found logs what the game's answer held: `[pikkit-sgp] <player> · <leg>: wanted <keys> | game <id> odds: ... | <each pick => its key>`. Checked on a stand-in of Pikkit (moneyline, 1H moneyline, spread, total and team total, with and without the game's id); not yet against Pikkit itself.

- A Fetch's Pikkit read goes first (Max, 12-3, Kelce · Mahomes 23+ completions · 4+ receptions: "same thing. missing odds again"). The SGP prices came in (BetMGM 2.95x, theScore 2.598x, Fanatics 2.45x at 22:32), but the Mahomes leg's chip still had Pinnacle's own feed alone: after the redeploy the read-ahead had ~70 players in line, the Fetch's ask for Mahomes went to the back, its 8 seconds ran out and the leg was priced without Pikkit's books. A player a price waits on (`/api/internal/pikkit-lines` with a wait, a Fetch or a pass) now goes ahead of the read-ahead, those asked in the order asked.
- Clear all (Max, 12-3: "can we add a 'clear all bets' button that removes all fetched bets"), on Compare and on every scanner tab. It asks first, then empties the priced slips: on Compare every board of the sport on all four books, on a scanner tab its board (a group tab, its boards; Novig's All, the Novig boards). A board whose pass is running keeps what that pass has priced. Bets are untouched: they live on the device and in the accounts, and a slip with money on it comes back as its bet's row. POST /api/nba/clear-rows {sport} or {league, wide}, behind the scanner passcode, and the Kalshi passcode for any Kalshi, Polymarket, ProphetX or Ladder board. Checked on a local server: a Novig board, Compare's NFL (refused without the Kalshi passcode, cleared with it), an unknown board refused.

- The legs' book fair values for a teammate's leg (Max, 12-3: "yes. fix that. why would we not"). The scanners already ask Pikkit's books for a teammate's leg under his full name (the QB's own Novig markets, "Patrick Mahomes"); Mahomes's had none because every Pikkit read of him answered 500 (fixed above). What was left: the lines asked of Pikkit for a player (`nvPkWantLines`) counted "Mahomes 22+ CMP" on Travis Kelce's slip as Kelce's line, so Mahomes's books were never asked for 21.5 unless it was one of his two most even lines. A leg that starts with another player's last name is now his, where his own slips' game starts within 15 minutes of it, and the read-ahead queues him. Checked on stand-in boards: Mahomes asks 21.5 and 22.5 completions, Kelce no longer asks completions, another game's "Mahomes 30+ CMP" is left out.

- More of the scanner pages made alike (Max, 12-3: "more inconsistencies. review everything and look for stuff like this"):
  - A board's pass is said the same way on a tab of one board as on a tab of several: its name, then its age (over 20 minutes in the warning colour), scanning X / Y, next, failed or no props listed yet, and "(stopped at X / Y)" when its last pass was stopped. It was "Stopped at 92 / 140 combos (24 h ago); rows it didn't reach keep their earlier prices" on a single board and "Props 8 min ago" on a group. A failed pass is the board's red "failed" with the error on hover, not the whole header in red.
  - "No price for N of M asked" is one line: each reason cut to its first words, all of it on hover (Kalshi's 429 text ran off the screen).
  - Kalshi CBB, CFB, NHL and Polymarket CBB are drawn as cards like every other tab (a game in the player's place, as on Kalshi Soccer); they were the old list of rows.
  - Novig's soccer board was named "soccer" in the header; now "Soccer".
- Kalshi NBA Lines and Kalshi NBA Stl + Blk tabs removed (Max, 12-3: "I won't use those scans"). A page last left on one opens on the first tab. The server's boards are left as they are.
- Pikkit SGP prices take a teammate's leg (Max, 12-3: "yes please, add away", after Travis Kelce · Mahomes 22+ CMP · 4+ REC read "Pikkit has no market for Mahomes 22+ CMP"). Only the slip's own player's markets were read, and the board's leg names the passer by his last name alone. Now a leg of another player is read from his own markets: his full name is the leg's own, else a player of that last name on the boards' slips of the same league whose game starts within 15 minutes, else Pikkit's search by the last name; the first whose Pikkit odds are for the slip's game (its event id) is taken and kept for the game. Found by search, it logs `[pikkit-sgp] Travis Kelce's leg of "mahomes" read as Patrick Mahomes II's`; none found, the leg says "(no player named Mahomes in this game read from Pikkit)". Checked on a stand-in of Pikkit (Kelce's slip priced with Mahomes's completions pick; a Mahomes of another game passed over); not yet against Pikkit itself. The legs' book fair values (`pikkit-lines`) still read a teammate's leg only where it carries his full name.

- Pikkit reads Patrick Mahomes again (Max, 12-3, Mahomes 34+ PASS ATT · 22+ CMP: "Still missing Pikkit odds"). Every read of him since 20:00 had answered "Pikkit had no odds for Patrick Mahomes (500)" while Kelce's and Walker's read fine: Pikkit lists him as "Patrick Mahomes II", the name match drops the "II", and the first search hit with his name (an id Pikkit can't serve odds for) was kept for the day. Now every hit with the player's name is asked in turn (an exact match to the name first) until one has odds, and if none does, his last name is searched too; the id that answered is kept, and dropped when it stops answering. A player still with none says which ids were tried and what each answered; one found after a miss logs `[pikkit] <name>: odds under "..."`. Checked against a stand-in of Pikkit's search with a stale and a good id; not yet against Pikkit itself.

- No game picker ("All games") on any tab (Max, 12-3: "I don't care about a game choice. will never use"): it was on single boards only. Fetch prices the whole board everywhere.

- The four scanner pages' toolbars match (Max, 12-3: "why does Novig have an All pairs drop down? and a plays/all combos thing? but no other book does ... COME. ON."). Tabs are named alike: NBA, NFL, NBA Lines, CBB... on every page, the page's title naming the venue (they read "Kalshi NBA", "Polymarket NFL", "ProphetX NBA"; the full name is in the tooltip). The kind filter ("All pairs") is on the Kalshi and Polymarket NBA and NFL tabs too, with their boards' kinds together and Three legs; it shows on any tab that has kinds to pick (Novig NBA has none). Plays / All combos is gone: on these pages All combos only meant Min EV 0, so Min EV does it everywhere. The Auto-scan button is on every page (it is one Auto-scan on the server; the line under the header says whether it prices the tab). Still different, and why: the game picker shows on a single board, not on a tab of several (Kalshi NFL's three boards are priced in one pass with no game choice), and only Novig has an All tab.

- Compare: a Hide my bets button (Max, 12-3), the scanner tabs' switch: it hides each player's money line, and is the same setting on this device as theirs.

- One header layout on every scanner tab (Max, 12-3: "why are these all different?"). Novig, Kalshi, Polymarket and ProphetX each drew theirs from a different branch, so the lines, their order and the stale warning differed. Now every tab has the same lines, in the same order: the plays at Min EV of those priced and what is hidden; how old each board's prices are or how far its pass is ("prices are old: Fetch before betting" whenever it applies, where a pass running elsewhere used to replace it; on a multi-board tab an old board's age is coloured instead); Kalshi's and Polymarket's combo creations and auto-scan (Novig and ProphetX have no such line: Max, "I don't care about counts for Novig and X"; "Last scan" only when no board has a pass to show); then a pass running elsewhere, and a Kalshi pass's pace.

- Compare: a slip whose best price is over 30 minutes old sorts below every fresh one, under a "Priced over 30 minutes ago" divider (Max, 12-3: an NFL pass running, and 7-hour-old prices at the top). A card is placed by its best slip; the pass that reaches an old slip brings it back up.

- Discord button on the Compare tab, and on every book's slips (Max, 12-3: "add discord button to main new tab. like the other 4 tabs. needs to pick the right book and odds, etc."). Compare's posts the slip at its best book's price: the server takes that book's last price for the slip (with what its link needs) and the EV and quarter Kelly at it (/api/nba/novig-push, book). The message names any of the four books with its own link: Novig's app and computer links, Kalshi's combo, Polymarket's game, and ProphetX's bet slip with the legs on it (the app's link and the site's). A Polymarket slip was posted as Kalshi's (its board's name starts "kalshi"), so the Polymarket and ProphetX tabs had no button: they have it now. The poster's name is the book's ("ProphetX Scan"), automatic alerts too.

- ProphetX passes ask 8 slips at once (Max, 12-3: "PX scans really slow"). A pass asked one slip at a time, ~4-5 s each (two asks 1.5 s apart, Novig's quote beside it, the pace), so 415 NBA slips took about half an hour. Now 8 workers (env `PX_WORKERS`, 1-12; 5 at first, raised to 8 the same day); a 429 to any of them holds every worker for the wait, and Novig's keyless quote stays at 1 a second across all of them (its limit). Checked on the live quote, NFL lines, 12 slips: 53 s one at a time, 21 s now, all 12 priced, none refused (most of what's left is reading the markets). At 8, the full NFL pass: 400 slips in 442 s (~1.1 s a slip), no 429s; its 65 misses were ProphetX's 412 on legs it won't combine, the same asked alone. The refused-4-in-a-row stop still ends the pass.

- Fetch Pikkit's sportsbooks: each book's SGP price asked again until it comes in (Max, 12-3, Jarrett Allen 16+ PTS · 10+ REB: only Fanatics +210 here, while Pikkit's own app had Novig +280, BetMGM +195 and theScore +179: "Missing some books"). The logs show the cause: the same slip asked twice a minute apart got different books (Scoot Henderson: theScore and Fanatics, then Novig too). Pikkit's bet slip fills in a book's price as the book answers, and the server asked once. Now the slip is asked up to 4 times, a second apart (env `PIKKIT_SGP_TRIES`), until every book has a price or a reason (DraftKings, which never answers here, takes all 4); each other combination of sides (for the FV) is asked until every book that priced the slip has priced it too, up to 3 times. A book's price from any ask is kept. A press takes a few seconds longer, about 12 at most for two legs. "What Pikkit sent" lists every ask. Checked with a stubbed Pikkit that adds a book on each ask: before, Fanatics alone; after, Fanatics, BetMGM and theScore, with FVs from all four combinations. Not checked against Pikkit itself.

- ProphetX slips are priced again one at a time like every other board's (Max, 12-3: "dont treat any board different than the other. make sure they are all the same"). scan_prophetx.py --requote: NBA, each leg on its own line priced as a pass prices it (Novig's and Kalshi's books on the line, or ProphetX's own, and the sportsbooks), the slip's chance at its r, then ProphetX's price; NFL, the slip as a pass would list it now, found by its key. So on a ProphetX slip, as on any other: ↻ re-prices it (it ran Fetch PM before), Fetch PM re-prices it then asks the other three, Fetch Pikkit re-prices its legs (it said "this board prices its slips on a Fetch only"), and Rescan does the same. Legs now name their player (pl), for a teammates slip; a ProphetX slip priced before this needs one Fetch of the board to be re-priced alone.

- The sportsbooks on every board's legs (Max, 12-3, Hield's 14+ points with no books on the ProphetX row, the same line with them on Kalshi's: "all 4 books should do it"). ProphetX: its legs never kept the books' note two_books made, and its fallback (ProphetX's own line) never asked them; both now carry it, their price on the line blended in, their nearest lines only shown. Polymarket: its markets now name their player as Kalshi's do, so a leg on a line Novig has no row on gets the books too. With Novig's and Kalshi's (and Kalshi's shifted legs, above) that is all four. No board asks Pikkit again: the server reads a player once and every board's price takes his books from that read (5 minutes).

- Compare: a stake box beside the Kalshi / Polymarket Bet button (Max, 12-3: "type bet amount into a box and bet on kalshi. vs just taking"); empty, the slip's QK $ less what is already on the player, as the main tab's button. A bet made here is noted in the main tab's list (nbaScanMyBets) as the main tab's own Bet button notes one. A Novig or ProphetX best gets the box and an "I bet $X" button: it notes the stake there, so it counts on the player here and on the main tab, and goes to the ledger with the main tab's notes.
- Compare: each player's card has the main tab's money line back under its header (Max, 12-3: "this info back on this tab. very useful"): "Nothing in yet · QK $162", "$120 in of QK $162 · $42 to go", "… over", with each bet on him under it. Counted as the main tab counts it: the Kalshi and Polymarket accounts, this device's notes, and Pikkit's bets.
- Main tab: the Polymarket account's positions are read on every tab, not only the Kalshi one, so a Polymarket bet counts on the player on the Novig tab too (Max, 12-3: "make sure my bet amounts from all books end up on the main tab"). A Polymarket Bet button's note is no longer counted beside its own position once the account has been read.
- Pikkit's sync keeps ProphetX's bets as it keeps Novig's (Max, 12-3: "we'll prob need prophetx to pull from pikkit. same as novig"): same-game parlays in NBA, NFL, CBB and soccer, matched to "I bet" notes the same way, counted on the player on the main tab and Compare, labelled ProphetX.

- Compare on a PC: Fair is the first column after the bet, and the four books' columns are no wider than a price needs (96–118px), the bet's name taking the rest (Max, 12-3: "make these columns a little tighter for the 4 books and put fair as the first column"). A phone is unchanged (no Fair column there).

- Kalshi boards: a leg read off another Novig line (shift_leg: neither milestone beside the main line had a tight book) now asks the sportsbooks too (Max, 12-3, Tyson's 10+ points and 3+ assists with no books beside them; Pikkit had read him, 7 books). The books' price on the milestone itself is blended in as everywhere (the 3-point rule included); where they post only nearby lines, those are shown beside the leg, not blended. A refreshed leg (↻, Fetch PM) goes through the same path.

- Auto-scan covers Kalshi and Polymarket, by sport (Max, 12-3: "turn on auto scan for everything ... whatever i turn on via the main tab. NBA vs NFL"). Chips beside the Auto-scan button pick its sports (NBA, NFL, CBB, Soccer; kept on the device, the server's pick while it is on): each picked sport's Novig boards are cycled as before, and when the button is pressed with the Kalshi passcode on the device, that sport's Kalshi and Polymarket tabs too (NBA, NFL groups; CBB's one board), each on its own slot beside Novig's, the whole tab a pass and then ten minutes' rest. Auto-scan starts no Kalshi pass once the last 7 days' new combos reach 4,700 of Kalshi's 5,000, nor a Polymarket one at 2,800 of its 3,000; Fetch still runs. Switching off, or taking a sport out, stops the passes Auto-scan started.

- Kalshi and Polymarket tabs: a header line like a friend's scanner, "Combo creations (7d) 4,131 / 5,000 · Last scan 1 min ago · auto-scan in 8:35" (the countdown ticks each second). The count is the account's new combos in the last 7 days: scan_kalshi.py and scan_polymarket.py note each combo they make (`note_created`, kalshi_created.json / polymarket_created.json beside the boards, kept 8 days), and for Kalshi the combos kept for reuse (kalshi_combos.json) count too. Polymarket's count starts from this deploy.

- The books' lines from Pikkit include the slips' own lines (Max, 12-3, Henderson's 15+ points showing only the books' 14+ and 13+): a player's read asked Pikkit only for each stat's two most even lines, so a slip on an alt line had no book price on its own line, only the nearest ones (shown, not blended in). Now every line the boards' slips have for him (up to 4 a stat, the nearest the main line first) is asked too, where Pikkit lists both sides of it; the read takes a few more slips for it. A line Pikkit has only one side of still falls back to the nearest lines.

- Compare: an opened slip's legs with no text of their own read as the slip says them, "14+ PTS" for Over 13.5 points ("≤13 PTS" under) instead of "pts o13.5" (Max, 12-3, a Buddy Hield screenshot).

- A leg's sportsbooks' nearest lines read as the slip says them (Max, 12-3: "instead of showing 20.5, show 21+"): Over 20.5 is "21+", Under 20.5 is "≤20"; a whole-number line stays o20 / u20. On hover too. Compare tab and the scanner tabs (utils/legbooks.js).

- Compare on a PC: a price reads "+182 (2.82x)" on one line, and every book's box has its EV under it, the best one's too (Max, 12-3: "on PC, its fine to show the EV % for each book under. also. lets do +182 (2.82x) instead of putting it under"). A phone is unchanged: the multiplier on a small line under the price, and the best box its price alone.

- Compare: **Rescan top 10** in the toolbar and **Rescan** on each player's card (Max, 12-3: "Add a rescan top 10 button. And a rescan player button"). Top 10 takes the 10 slips with the best EV in the list as filtered; a player's takes his slips listed. Each slip is fetched as its Fetch PM does (priced again on its own board, then the other prediction markets asked), one after another on the server (`POST /api/nba/rescan`, Fetch PM's passcodes), so a run goes on with the phone locked; about 15 seconds a slip, at most 40 queued. A second rescan while one runs is added to its end. Progress is on the status line ("Top 10 4/10 · Buddy Hield"), and each slip waiting says "queued" or "rescanning…" under its name; the toolbar button turns into Stop rescan, which ends the run after the slip being fetched. Fetch PM's body is now `nvBooksFetch()`, shared by the button and the queue; an opened slip's own Fetch PM goes first.

- Compare: the best price's age is under the slip's name, beside its r ("r +0.38 · 88m ago"; amber past 30 minutes), after it left the price box (Max, 12-3: "Where is the 88m now?? I think helpful but just not where it was").

- Compare, tidier price boxes (Max, 12-3, a phone screenshot: "Center the 4 logos. I don't like the 4 things in the green box. The % is repeatable. 88m doesn't belong there either"). The best price's box is its price alone (American, the multiplier under it): its EV is the Best EV column's. The other books keep their EV under the price. How long ago a price was asked is on hover only; a price over 30 minutes old is dimmed. In the opened slip on a phone each book's logo is centred over its price.

- Fetch Pikkit prices the slip's legs again too (Max, 12-3: "why does fetch PM reprice the FVs? i think pikkit button should do that"). Beside Pikkit's SGP prices it runs the slip's ↻ on its own board, so each leg's fair value is taken again with every sportsbook's line on Pikkit; the row comes back with both (scanner tabs and Compare). A board with no ↻ of its own (ProphetX) or another slip being refreshed leaves the legs as they were, and the button says so. Fetch PM still prices the slip on its own board first, as before: its four prices are compared at a fair value of now.

- Pikkit's books read ahead (Max, 12-3, Buzelis 20+ PTS · 3+ 3PM still on Pinny and FD: the slip was priced by a pass before the change and his board, Kalshi's, only prices on a Fetch). Every 10 minutes every NBA and NFL player on a board whose game is within 36 hours is put in line for a Pikkit read (one at a time, those read in the last 5 minutes passed over; `[pikkit-lines] reading ahead: n players`), so a pass or a Fetch finds them read and does not wait. A slip's legs take the books when they are priced again: its board's pass, or Fetch PM on it (which re-prices the legs). A 5xx on a player's Pikkit odds is asked again once, and a failed read is tried again after a minute.

- Pikkit's books on every leg, not only FD and Pinny (Max, 12-3, Buzelis 20+ PTS · 3+ 3PM on Kalshi with "books" from Pinny and FD only: "why just FD and pinny????"). The deploy's logs showed no Pikkit read at all: a pass never waited for one (a player came in on the next pass, and a Kalshi tab only prices on a Fetch), and the reads were kept in memory, gone at each of the several redeploys an hour. Now a pass waits for each player once (up to 8s; about 1.5s a player; past 3 slow answers in a pass it stops waiting), a player read in the last 15 minutes is used at once and read again behind it, and the reads are kept beside the boards (`pikkit_lines.json`). Each read logs a line: `[pikkit-lines] Josh Giddey: 3 lines, FD DK Fanatics Pinny · 2 stats, 4 slips, 6 picks priced, 24 book prices: 5 exchanges, 2 other line`, or why none. `GET /api/nba/pikkit-lines-probe?name=` (behind the ledger passcode) reads a player now and shows it. A book's name is also taken from the synced bets' names for its id where a price comes without one.

- Leg books' logos, fixed and on the Compare tab (Max, 12-3, a screenshot of Sam Merrill's opened slip: "that ugly. also. add these FVs from books to the compare tab"). The logos sat in a box of their own under each leg: their wrapper was named `.bks`, the class of the four-book panel (border, padding, margin). Now `.lgbk`, inline, one line a leg. The logos are the site's own set (`utils/booklogos.js`, the same as the Pikkit panel's), with Pinnacle's site icon added (`logos/pinnacle.png`) and the leg keys (fd, pin, dk, fan, czr, mgm, br, hr) read; the Pikkit-CDN logo route is gone. theScore is its own book now, not ESPN. The leg's text is `utils/legbooks.js` (`legBooks(L)`), shared by the scanner tabs and Compare: Compare's opened slip shows each leg's "books −144" and logos beside its fair value. A Compare slip's leg with no book prices on the Novig board's row takes them from another book's row of the same slip. Checked at 1100 and 390 px with each page's own styles.

- Prices in American odds first, the multiplier beside them (Max, 12-3: "change everything to American odds ... except the push to Discord"; "American first with the x next to it"). The scanner, Compare and Open bets showed slip prices as "2.15x"; they now read "+115 · 2.15x" in sentences, buttons and hovers ("Bet $49 at +115 · 2.15x", "NOVIG PAYS MORE: +120 · 2.20x there"), and in the narrow price columns (a row's Novig / Kalshi / Polymarket price, NV · KAL on the Ladder, the four books in an opened row, Compare's book cells) as the American odds with the x on a small line under it. The x stays so a price can be matched against Novig's slip, which shows multipliers. The Discord push is unchanged ("2.15x (+115)"), the math is unchanged (EV and Kelly still from the decimal price), and price boxes still take either form. The NBA and NFL pricers already showed American fair odds with a Fair x column.

- The books behind a leg's FV as their logos (Max, 12-3: "(Pinny, FD, Fanatics) - make these the logos"): "books −122" then each book's logo, Pikkit's own (its app's https://d31zyv2gw1yfmz.cloudfront.net/institutions/{institution_id}.png). The id is what a book's prices on Pikkit's bet slip carry, kept in the Pikkit session file (`logos`, kept through a reconnect), else the synced bets' id for that book's name. `GET /api/book-logo/:key` (fd, pin, dk...) fetches a logo once, keeps it beside the boards' file (`book_logos/`) and serves it a day cached. A book whose id isn't known yet shows its name, as before; the hover still names every book with its FV and posted price. Checked on a stand-in of Pikkit and its CDN at 390px wide.

- Leg fair values: every sportsbook through Pikkit, averaged (Max, 12-3, Giddey's rebounds in Pikkit: "We could probably pull all books lines via Pikkit instead of just fd and pinny. And just do average FV. Say which books. (FD, Pinny, DK)"). The books beside the exchanges were Pinnacle's and FanDuel's own feeds, weighted 0.25 / 0.15. Now Pikkit's bet slip gives every linked book's price on each of a player's picks (the server reads his picks, the most even line of each stat and the next, Overs in one slip and Unders in another; `GET /api/internal/pikkit-lines`, for the scans only). A price Pikkit marks adjusted (another line: its orange dot, DK's 7.5 under when 6.5 was asked) and a book with one side only are left out, as are Novig, Kalshi, Polymarket and ProphetX. Each book's vig is taken out worst case and the books' FV is their plain average, 0.40 beside the exchanges' 0.60 (0.20 for one book); the 3-point ⚠ rule is as before. Pinnacle's and FanDuel's own feeds still fill in where Pikkit has no price from them. A leg says which books: "books −122 (Pinny, FD, Fanatics)", hover each book's FV and posted price; with no book on the leg's line, "o7.5 +139 (FD, DK) · o6.5 −124 (Pinny, Fanatics)". A player is read again every 5 minutes, one at a time, 0.3s between Pikkit calls; a pass doesn't wait for a player not read yet (he comes in on the next pass), a row's ↻ waits up to 6s. Checked on a stand-in of Pikkit's answers shaped as its web app reads them (Giddey 6.5: FD -138/+104, Fanatics -150/+110, Pinnacle -135/+112 -> books 54.95%, leg 55.28% against the exchanges' 55.5%; DK, MGM and Kalshi on 7.5 left out); not yet against Pikkit itself.

- Sportsbooks via Pikkit, fewer words (Max, 12-3: "what does adjusted mean? just say No U/U, instead of all the words"): a book with no FV says only why: "No U/U" (the combinations it doesn't price), "Adj O/O, U/O" (the ones Pikkit adjusted: it marks a price adjusted where the book priced a leg other than asked, e.g. another line; a starred price), "Hold 55%". A price Pikkit adjusted is starred, the word dropped. A book with an FV: "hold 19% · +5.5% here" (hover: the worst-case way and the slip's price against it).
- Sportsbooks via Pikkit, tighter on a computer (Max, 12-3: "make it tighter on PC, no need to wrap explanations"): each book one line, the four prices after the note (cut with … where the row runs out); under 700px wide they go under it as before. Checked at 1600 and 390 px.
- Pikkit FVs are the worst case (Max, 12-3: "Can we always do worst case"): a book's hold is taken out four ways (multiplicative, additive, power, Shin) and its FV is the longest of the four for our combination, so a slip is never better against a book than its least kind reading. The row says which way it was ("worst case (multiplicative)"); hover: all four. FanDuel's Higbee 4+ REC · 30+ YDS (+130 / +502 / +970 / +101): 2.74x / 2.59x / 2.66x / 2.65x, FV +174.
- Pikkit FVs: a book's FV is refused only past a 50% hold (was 35%; Max, 12-3: theScore's 4+ REC · 30+ YDS at +120 / +389 / +513 / -115 is a real 36%). Past 30% it is marked "high hold" (hover: the power devig beside it).
- Pikkit FVs checked before shown (Max, 12-3: Fanatics 6+ CAR · 1+ TD +520 with "FV +837", hold 51%: "What's this fanatics FV? I doubt they had no TD"). A book gets no FV where Pikkit marks any of the combinations adjusted (priced on other legs than asked; before only the slip's own was looked at) or the hold is past 35% (a price is not what it says); its four prices are written on its line either way (an adjusted one starred; a TD or double-double leg's sides as Y/N, so "N" is no TD). "What Pikkit sent" adds every combination's answer by book with its adjustments, to see what Pikkit did with "No TD". Sportsbooks via Pikkit leaves out Novig and Kalshi (Max: "We don't need to show Novig twice").
- Pikkit: the books are priced in Kansas (Max, 12-3: "pick kansas for the state"): the bet slip is sent with region_code "KS" (env `PIKKIT_REGION` to change it), not whatever the login gives. "What Pikkit sent" names the state sent.
- Pikkit: what it sent, kept with each slip (Max, 12-3, Sam Merrill 10+ PTS · 2+ 3PM: both legs found, the bet slip priced, but only Fanatics +120, every other book "no price" and Fanatics 3 of the 4 combinations). The opened row's "What Pikkit sent" lists each leg's picks on Pikkit (both sides, the one taken starred, with their odds and the book a pick is shown for), then the bet slip's answer as sent: every book's parlay option and each leg's own options. To find whether a pick is one book's (so only that book prices it) or the price is in a field not read.
- Pikkit: the legs are found now (Max, 12-3, Sam Merrill 10+ PTS · 2+ 3PM: "Pikkit has no market for pts 9.5, tpm 1.5"). Pikkit's odds are markets { display_name "Points", outcomes } whose picks carry their id as `_id` with `name` over/under/yes/no and the line as `value` (app.pikkit.com's own odds table), not `outcome_id` as read before, so no pick was found. Each pick is now read as "over 9.5 Points" and matched as before; checked on a stand-in of that shape (points, threes, PRA, a double-double, an anytime TD, both sides each). A slip whose legs still find nothing shows "What Pikkit had" in the opened row: every pick read and the key it was read as, or the answer's shape where none were read.
- Sportsbooks via Pikkit, simpler (Max, 12-3: "show SGP price and then a FV for what books it can"): in the opened row a table, Book · SGP · FV, in American odds (hover: the decimal, the book's price on every combination, the power devig); after it the hold and what this slip's price is worth at that book's FV. A book with no FV shows — and why. The line under the slip: "Sportsbooks (Pikkit): FanDuel +540 FV +610 · DraftKings +500 ...".
- Each sportsbook's own fair value on a slip, through Pikkit (Max, 12-3: "could we try to calc the FVs by each book? and pull all 4 sides of the SGPs and then calc FV"). Ask Pikkit (and Fetch all 4 books) now asks Pikkit's bet slip for every combination of the legs' sides: O/O, O/U, U/O, U/U for two legs, 8 for three (none past three), half a second apart. Each book's prices on all of them are its whole market on those legs: the implied chances sum to 1 + its hold; with the hold taken out evenly (multiplicative) what is left of our combination is the book's fair value; the power devig is beside it on hover (`nvPkFv`). The opened row shows, per book: its price, the EV at our fair value, then "FV 6.40x vs ours 5.77x · hold 9.1% · this slip +x% at its FV" (hover: the four prices). The line under the slip adds each book's FV. A book that prices only some of the combinations, or a leg with no other side on Pikkit (an alt "22+" line with no under at 21.5), shows why there is no FV. Checked: +150/+200/+300/+100 -> hold 48.3%, the +150 side's FV 3.71x.
- Sportsbooks' SGP prices through Pikkit, on every slip (Max, 12-3: "lets add it here", then "i want all of the potential SGPs priced against all books, for a santaity check"). Each slip's legs are found on Pikkit (the player by its search, his markets, his game's for a game line; each outcome read by its words as Pikkit's bets are and matched by the boards' leg key) and priced on Pikkit Pro's bet slip, which answers each linked sportsbook's SGP price or why not ("won't combine these legs", suspended).
  - **Fetched, not swept** (Max: "idk about a sweep, i rather fetch them"): a slip is asked only when Ask Pikkit or Fetch all 4 books is pressed. Once asked, a line under the slip stays: "Sportsbooks (Pikkit): FanDuel 6.10x +5.1% · DraftKings 5.80x ...", the EV at the row's fair value, green above zero.
  - **The opened row**: a "Sportsbooks · SGP prices via Pikkit" list under the four books, with Ask Pikkit; Fetch all 4 books asks Pikkit too. `POST /api/nba/pikkit-sgp`.
  - Behind the Kalshi passcode, as the four-book panel. Not yet checked against Pikkit itself: Pikkit's answers' wording is read from its web app's code. Where a leg isn't found the slip says "Pikkit has no market for ..." (the browser console lists the markets it saw on Ask Pikkit).
- Pikkit SGP prices, a probe (Max, 12-3: "Have you connected your Pikkit so it can see SGP odds"; "i have pro"). Pikkit Pro's bet slip prices a same-game parlay at each book: POST /betslip with the legs' outcome_ids and the region (read from app.pikkit.com's code). New **SGP test** button in the Pikkit panel (My bets): asks for a player or team, searches Pikkit, opens the first game, takes two legs from different markets and prices them, showing each book's SGP odds or its refusal ("INVALID_COMBINATION"), with Pikkit's raw answers to copy. Route: `GET /api/nba/pikkit-sgp-probe` (?q=, ?event=, ?outcomes=id,id, &region=, &raw=1). Not on the boards yet; not checked against Pikkit itself (the session lives on the server).
- Boards drawn as a table (Kalshi NHL, Kalshi CBB/CFB/Soccer, NFL, the Ladders and the like): the last column (age, ↻, Discord) was 46px wide, so the Discord button ran off the right edge of the screen and looked missing. It is 132px now; checked at 1886px wide.

- New board: Kalshi NHL (Kalshi page, Fetch only). Two teammates' legs as Kalshi combos, Yes + Yes: a goal with his linemate's 1+ assist or 1+ point, both 1+ points, and 2+ points where a skater's 2+ is 25%+ (the high scorers: McDavid with Draisaitl, Bouchard). Only pairs that play together: two forwards or two D on one line or pair for 50%+ of the lighter one's 5-on-5 minutes this season (MoneyPuck lines.csv), or an F + D (no shared 5-on-5 unit: the power play) on r alone; 15+ games together; the slip's own r +0.25+ and shrunk r +0.20+. Two slips a pair, three a skater, 60 a pass, none past +1000; 1u = $500. Legs priced off the tighter of Novig's book and Kalshi's. Why: Evangelista 1+ assist + Hischier 1+ goal paid 9.22x on Kalshi's combo against a fair ~7.7x; Novig's own price for it was under fair. Kalshi NHL bets from the account's history are kept in the ledger (other NHL bets still are not).
- NHL teammate data: pairs with 15-39 games together now get their own r (shrunk toward the position average as before; the averages are still fitted on 40+ game pairs only, unchanged), 5,902 -> 11,192 pairs. Each same-position pair also carries "line": its 5-on-5 minutes together this season and that as a share (MoneyPuck lines.csv, read on every refresh). The Novig NHL board's teammate slips use the new pairs' r too.

- My bets: the same once-only change of the stand-in Novig notes to $0 flags, so opening My bets first does it too (it had still counted a $207 "I bet" that was never placed: $1,283 at risk against Pikkit's $1,076.88).

- Boards: once on each device, the Novig notes the old "I bet" saved with the QK $ as a stand-in become $0 flags. A bet that was placed gets Pikkit's dollars and price at its sync; one that wasn't counts nowhere: not on the board, in My bets or in Bet history (the server drops a flagged note's box-score result).

- Boards: Novig's "I bet" is now a flag with no dollars. Before, it saved the QK $ as a stand-in, so a $207 bet showed that was never placed. Pikkit's sync finds the bet by its legs and gives it Pikkit's dollars and price. Until then the slip shows "✓ flagged · $ from Pikkit" and counts $0 toward the player's QK. Press I bet ✓ again to take the flag off. A note Pikkit has synced shows Pikkit's dollars and price on the boards (kalshi-positions `synced`). Flags with no dollars yet are left out of My bets and Bet history. The typed "I bet this: $ at x / Save" row in an opened slip is gone (Novig, Polymarket and the other non-Kalshi rows); the Kalshi rows keep their Bet on Kalshi box.

- My bets: "EV when bet" for every kind of open bet. An open bet with no fair value when bet (a Pikkit bet of any league or kind: NFL, game lines, two-player slips, NBA) is looked up in the scans' saved readings every 4 minutes, up to 15 tries, instead of only after its game. The reading taken is the last one before the bet on its own book, else on any book. The window is the 6 hours before the bet, so bets made days before kickoff count too. NFL slips matched by their legs must also agree on the game lines' teams (KC moneyline is not LAR's).

- My bets: NFL bets synced from Pikkit are now priced off the NFL boards (any book's, its own first) when a board has the same slip; before, only NBA bets were looked up, so every Pikkit NFL bet read "no slip on the boards has these legs". NFL slips are matched by each prop leg's player last name, stat, line and side, and each game line by its kind, team and number (KC -1.5, KC moneyline, 1H, team total, total), so Pikkit's wording ("KC -1.5 · Spread", "over 6.5 carries") lines up with the boards' ("KC -1.5", "7+ carries"). Pikkit NFL bets with a game line now keep the player's name. An "I bet" note and Pikkit's copy of the same slip are one bet when made within 12 hours on the same game (Pikkit records a bet when it syncs the book), not only within 3 hours.

- Fetch all 4 books: NFL game lines (spread, total, team total, moneyline, 1H spread/total/moneyline) are now looked up by team and line on Novig, Kalshi, Polymarket and ProphetX, so a stack like Mahomes 34+ att · 23+ cmp · LAR 1H ML is asked on every book instead of skipped. Where a game's team plays more than one listed game, the one with both teams (else nearest the row's start) is used. Polymarket's game lines are read without an order-book read per market for this (over 100s down to 2s).

- scan_books.py (Fetch all 4 books): NFL player props are looked up by name on every book (Novig, Kalshi, Polymarket, ProphetX), on one or two players of a game: a leg whose text starts with a last name ("Mahomes 22+ CMP") is that player's, the rest the row's player's. Checked live on Kenneth Walker (Mahomes 22+ CMP · 3+ REC): Novig, Polymarket and ProphetX found both legs; Kalshi rightly has no 22+ (only 18+/23+/28+). ProphetX's NFL lookup needs no key.

- Fetch all 4 books: a book that a board of its own lists the same slip on (same player, legs' stat/line/side) is asked by that board's row, with its own markets. Before, a book other than the row's was found only for one player's NBA props, so a Novig NFL row showed Kalshi/Polymarket "—" even for a slip bought on Polymarket (Kenneth Walker, Mahomes 22+ CMP · 3+ REC). Slip signature moved to nvSlipSig (shared with My bets).

- Kalshi NFL lines board: each game line keeps Novig's outcome ids even when Novig's book on it is too wide (or one-sided) to price the leg off. A slip with such a leg (Goff 3+ pass TDs + DET team total Over 31.5: Novig's 31.5 book is 7c wide) had no Novig id for it, so neither the board nor Fetch all 4 books could ask Novig (it quotes 3.12x).

- My bets: a bet whose own board was not scanned again (a Polymarket board is fetched by hand) takes the fair value of the same slip (same player, legs' stat/line/side) from whichever board read it last, when that is 10+ min newer: the Novig board on Auto-scan had Kenneth Walker at +180 while the Polymarket board's copy was +194 from 2h before. The card says which board and when. CLV still uses the bet's own board's price.

- My bets: a Polymarket position finds its board row now also by the legs of the row it was bought on, and by that row's key on its board, not only by the legs Polymarket reports. When none matched it fell back to the bought-on copy (Kenneth Walker: +194 from 2h ago on My bets vs +180 on the board).

- My bets: a bet whose game is final and whose legs the box score settles goes to a new "Finished · waiting on the book" group (Won/Lost by the box score), out of at-risk and expected, until Novig/Polymarket settle it. Box-score reads now start 2h after the start (was 4h; only final games are read) and also run when My bets loads.

- Bet history: the "Bring in Kalshi and Polymarket history" button is gone. Opening the page reads that history on its own (at most hourly, in the background; the page reloads once it is in). "Read results" is now "Refresh". Also closed the button bar's missing </div>.

- Novig wins now keep Pikkit's profit (what Novig paid) instead of recalculating it from the quote less the fee, which counted the fee twice (tool showed $15.7k vs Pikkit $29.6k). A won parlay's price is taken from that profit. Notes take Pikkit's profit too. Next Pikkit sync re-reads every bet (lgv 4).

### Only NBA, NFL, CBB and soccer from Pikkit and Kalshi's history
Max, 12-3 (By league after the same-game cut: CFB 16, MLB 7, WNBA 1, Other 3 left): "lets just keep NFL, soccer, nba and cbb". `NV_KEEP_LG`: a Pikkit bet, or a combo of Kalshi's history, in any other league is another tool's and is not kept; the ones kept are let go at each sync (ledger and database). "I bet" notes and Bet button buys stay whatever their league. Kalshi's soccer series (EPL, UCL, MLS, La Liga, Serie A, Bundesliga, Ligue 1...) are now named soccer (`nvKLeague`), not "other".

### Same-game parlays only, from Pikkit and Kalshi's history
Max, 12-3: "this also seems like a lot of CFB bets. all of the tools bets should be SGPs. if they aren't, i dont want them".
- **Pikkit**: a Novig bet is kept only if it is a same-game parlay: Pikkit's `is_sgp`, else two legs or more all on one event (`readPikkit` `sgp`). Singles and parlays across games are not kept, and the ones kept before are let go (ledger and database); every Pikkit bet is read once more for it (`lgv` 3).
- **Kalshi's history** ("Bring in Kalshi and Polymarket history"): a combo is kept only if its legs are two or more on one event (the middle of each market ID); the ones kept before are let go at the next read.
- "I bet" notes and Bet button buys are the tool's own and are left as they are.

### Novig notes matched to Pikkit by game and price
Max, 12-3 (Bet history: Novig CBB team-total notes, "no result yet"): "all of these have settled. they were yesterday". A note whose legs can't be compared leg by leg (team totals, game lines) was matched to Pikkit's bet only if both were made within five minutes at the same price to 2%; Pikkit records a bet when it syncs Novig, later than that, so each stayed two bets: the note with no result and Pikkit's copy. Now (`nvSameBet`) the same game (starts within three hours), made within six hours, the price within 3% before or after Novig's parlay fee; two like bets on one game go to the nearest dollars first (`nvSameOrder`). Each sync also matches the notes still apart from Pikkit's kept copies (the note takes Pikkit's dollars and result, the copy is let go, in the database too). Checked locally with two Belmont @ WKU bets, $100 and $50.

### Pikkit: Novig NHL left out; leagues named
Max, 12-3: "remove novig NHL. those aren't this tool. they are something else. what are most of the CFB and other????"
- **NHL**: the sync no longer keeps Novig's NHL bets, and lets go the ones it kept (ledger and database).
- **Other**: a bet's league comes from Pikkit's league ID, named by asking Pikkit for one bet of it. Six bets were asked a sync, so on the full history most leagues stayed unnamed and fell in "Other". Now one bet is asked for each book or league not yet named (up to 60 a sync), the sport where Pikkit gives no league, and every bet is read once more so the kept ones take their league (`lgv` 2).
- **History** (Pikkit panel on My bets) shows each book's bets by league as Pikkit names them, so what CFB and Other hold can be seen.
Checked locally against a stub with an NHL and an NCAAF bet; not against Pikkit itself.

### Every book's quote kept, with its size (the liquidity behind a leg's fair value)
Max, 12-3: "Shouldn't we consider liquidity on that tight line as well". A leg's fair value weighs its books by width only (and Kalshi's top size as a 500-contract switch); Novig's size at the bid and ask was never read. To weigh Novig, Kalshi and Polymarket by what was actually behind each price, every quote a board pass reads is now kept in a new `quotes` table: book, player, stat, line, the Over's (Yes's) bid and ask, the size at each (Novig's `qty`; Kalshi's `yes_bid_size`/`yes_ask_size`; Polymarket's shares at the best price without the dust), volume, open interest, market id and time. A market's quote is written only when its bid, ask or the size at either changed. The Python side is `quotelog.py` (fed by `novig.quote`, every GET of Kalshi's markets, and Polymarket's `book`), on only when the server runs a pass (`NV_QUOTES=1`). Slips' legs now also keep their book id, source and width. Nothing here changes a price: it is what the blend's weights get fitted from (each book alone, and blends of them, against the legs' results and closing fair values).

### Open bets: which way each bet's EV is moving
Max, 12-3 (a screenshot of the cards): "It's hard to tell what's going up or down in ev% which I think is the most important." Each card now leads with EV% now and a chip for the move since the bet in points (▲2.2 green, ▼12.5 red), with "+10.7% when bet · +$64 expected" under it. The summary adds a "Since bet" line (dollars, the move in points, and EV% then → now over the bets with a fair value kept), and a Sort toggle puts the biggest EV moves first (remembered on the device).

### Names: My bets, and the Novig and Kalshi tabs
Max, 12-3: "Open bets should be named something different. And remove 'scan' from the Novig and Kalshi tabs." The Open bets tab, page title and heading, and the links to it (the scanner's, Bet history's back link) now read **My bets**; the tabs read **NOVIG** and **KALSHI** (Ladder scan unchanged). Labels only: the page's address (open_bets.html), the `?sport=` names and the element ids are as they were.

### Novig "I bet": one press, no dollars
Max, 12-3: "Maybe a 'I bet' button on Novig and then it does a match? ... We can remove $$ bet now from Novig." A Novig slip's I bet is one button with no amount box: it notes the slip now (the time, the price, the fair value, the board row that the close is priced from), with the QK $ as a stand-in. The Pikkit sync matches it by its legs (`nvSameBet`: same player and legs within three hours) and gives it Pikkit's dollars and result; the note keeps its own time and fair value. Pressed again on a noted slip it does nothing (✓); × in the opened row takes it off. ProphetX and Polymarket keep their boxes.

### Imports gone from Bet history too
Max, 12-3: "Yes remove import from bet history too". The Import bets button and its picture and file reading are off Bet history, and the server's `POST /api/nba/bet-import` is retired with the picture reader behind it (`nvPictureCards`, `nvLedgerPicture`, the old picture-to-Novig migration). `nvLedgerImport` stays: the Pikkit sync keeps its bets with it. Bet history labels Pikkit's bets "from Pikkit", not "from the export file".

### Open bets, redone
Max, 12-3: "We also completely need to redo open bets. Is confusing ... Everything feels taped together." Chosen: "Where I stand" and "Stake, payout, one EV".

- **Everything reads itself**: the page opens priced, Pikkit synced alongside (Novig), the Kalshi and Polymarket accounts read by the server; again on the one ⟳ Refresh, on coming back to the page, and every five minutes on screen. Price again, Import bets and the Pikkit button are gone.
- **Sources line** under the title: Kalshi ✓ · Polymarket ✓ · Novig (Pikkit) ✓ (✗ with the reason above the bets). Tapping Novig (Pikkit) opens its panel: connect, History, Test, Disconnect.
- **Top**: at risk and the number of bets, expected profit now (and as a share of the priced stake), what it pays if all hit.
- **Bets grouped** Upcoming / Live / Can't price (folded by default; each fold remembered), each with its expected total. A card shows book, who, when, legs, `$500 → $1,419` and `+$54 (+10.9%)`; tapped open it shows EV when bet, CLV, the fair price then and now, each leg's move, and the notes.
- **Kalshi cash-outs**: a quiet line when bets are under fair or have moved against you, with Check cash-outs; the answers in a table that opens each bet, and CASH OUT on its card.
Checked locally at phone width against stubbed answers.

### Pikkit: how far back its bets go
Max, 12-3: "Can you find the cutoff. How far does Pikkit api go". The Pikkit panel's **History** reads every page of Pikkit's bets (`GET /api/nba/pikkit-history`, to 10,000) and says how many there are, the oldest and newest, by book (with how many are open) and by month, beside this server's oldest Novig bet. The one-time full read of the sync now goes to 10,000 bets (was 2,000). Checked locally against stubbed answers; not against Pikkit itself.

### Pikkit for Novig only; imports retired
Max, 12-3, the page after the first sync (78 open bets, a picture's bet among them): "We can delete out all import bets", then "API for Kalshi and poly. Pikkit for Novig".

- **Novig only from Pikkit**: the sync keeps Novig's bets and leaves every other book's (Kalshi and Polymarket are read from the accounts).
- **Imports retired**: each sync lets go every bet a picture or an export file brought in (and any non-Novig bet an earlier sync kept), from the ledger and the database (`scanDb.dropBets`, so a rebuild can't read them back). A picture's or file's twin of a Pikkit bet (same book, legs, dollars, game, price before or after the fee) first gives Pikkit's copy its board row and fair value (`nvPikkitFold`). "I bet" notes, Bet button buys and the accounts' bets stay. Import bets is hidden once Pikkit is connected.
- **History**: the first sync after this reads all of Pikkit's bets (to 2,000), so the Novig history the imports held comes back from Pikkit; later syncs read the last week.
- **Checked** (local, stubbed Pikkit, a ledger of a picture twin, another picture bet, a settled CSV bet, a Polymarket bet from Pikkit and a note): the twin folded (its board key kept), the three imports let go, the note kept, the Kalshi bet left out, the full history read once.

### Pikkit sync, step 2: bets kept
Max, 12-3, with Pikkit's real answer (20 open bets: Novig and Kalshi SGPs, NFL and NBA, one straight).

- **Sync** (`POST /api/nba/pikkit-sync`, both passcodes, at most once a minute): every page of the "open" filter (`bet_statuses=PLACED`) and the last week of bets of any status (for the ones that settled), read by `betExport.readPikkit` into the export file's bet shape and kept by its rules (`nvLedgerImport`, which now takes bets already read): a bet once by Pikkit's id (`<book>-<_id>`), an "I bet" note takes Pikkit's dollars and price, Novig parlays at what the slip pays after the parlay fee, Kalshi bets left out (the account is read for those), a settled one with its result.
- **Read from each bet**: the book and league by Pikkit's ids, named once from a bet's detail (`/bet/{id}`: the "institution" line, the events' league) and kept with the session; the time made from the id (a Mongo id: its first 8 hex digits are seconds); the start from the legs' context; each leg's words ("Over 14.5 · Terrence Shannon Points") with the game's teams on the end, read by the export file's own `legOf` (TDs, Pass Comp., Rush Att. and the PRA parenthesis put in words it knows).
- **The page** syncs as it opens and on Price again, prices again when anything came in, and says what the sync did in the import's line ("Pikkit synced"). Bets from Pikkit say so. The Pikkit panel has Sync now.
- **Checked** (local, Pikkit's answers stubbed from the real one): connect, sync (3 kept, the Kalshi one left out, a settled loss kept with its result, names learned from the detail), a second sync inside a minute skipped, the bets listed on the page "from Pikkit", no script error. **Not checked**: the deployed server against Pikkit itself; a sync that finds a typed "I bet" note.

### The bet review, part 2: each leg's fair value on every reading, Pikkit's leg results, every sport
Max, 12-3: "Do #1. Fix #2 ... For Novig, Pikkit import tells you when it was placed so you just have to match it with when we fetched that bet and the FV. Close enough is okay here", and "I already have this box score" (Fanaticz/bet-tracker-bot grades off Pikkit's pick_context).

- **Each leg's fair value at every reading** (`scans.legs_p`, new column, in the slip's legs' order). A bet's legs take theirs from the reading nearest before the bet where they had none (`L.p`, `psrc: 'scan'`), and the close keeps them (`closeScan.legs`): every leg's fair value at the bet and at the close, for the leg-by-leg review.
- **Pikkit's own leg results** (`betExport.pikkitLegGot`): a pick's `pick_context` once its game is final reads like "14 · DAL 101 - 99 MEM · FINAL 12/2", its leading number the leg's settled value (as the bet tracker reads it). Every Pikkit bet's legs get `got: [{ v, hit, ctx }]` (`gotSrc: 'pikkit'`), any book and any sport; a Kalshi buy or a note known by its Pikkit row takes them too, put in its own legs' order by line and side (`nvGotFits`). Shape taken from the bet tracker's reading of Pikkit's betslip API: not yet seen on a real /user/bets row here.
- **ESPN for what Pikkit doesn't give** (`boxScores.js`, replacing the NBA-only reader): NBA, WNBA, NFL, college football and basketball, NHL; player props (points to receiving yards, TDs, shots on goal, the double-double) and game lines (team totals, totals, spreads, moneylines, their first-half kinds), the team read off the leg. Used for a bet Pikkit has no numbers for, and for every scanned slip, bet or not (`slips.got`, `res` off them; a slip ESPN can't give is `n/a`). Checked against the finals of 11-30 to 12-2: Young 2 pass TD, McMillan 0 TD; Hubbard 198 rush yards, 3 TD; TB @ CAR 58 total, TB 20, CAR +1.5 1H covered; MEM @ DET 186; an Oklahoma team total of 62; an NHL skater's shots and points.
- **Bets matched to slips by their legs**: a bet no sig finds (a Pikkit or export bet of game lines, a two-player slip, an NFL slip, all kept under a board's key) is matched to that day's slips by its legs (stat, line, side; a spread's line either way round) and players: every player the slip names is the bet's, or, for a slip of game lines, it is the only such slip with those legs. The reading nearest before the bet's time (a Pikkit bet's: when Pikkit saw it, seconds to minutes after) is its fair value when bet. Every bet is looked up again once (`fill: 2`).

### The bet review: what each bet keeps, and every leg graded
Max, 12-3: "What else do you need saved in database to do this type of analysis. And improve model", "calcing the FV of the legs to calc the FV of the SGP is more important then CLV". A read of the database found 1,800 of 2,300 bets with no fair value when bet, 110 with a close, no scanned slip graded, and no leg's own result anywhere.

- **Each leg's number** (`got`: `[{ v, hit, min, push? }]` in the legs' order): every NBA bet of box-score legs gets it once the game is final, any book, two-player slips too (each leg put to its player by the label). The box score no longer sets any bet's result (Max, 12-3: "We don't need a grader ... everything is via api now"): results come from the books' accounts and the export. The scanned slips (`slips.got`, new column) get the same, two-player slips included; a slip with a push is marked `push` with its legs' numbers. This is what checks a leg's fair value (do legs priced at 45% hit 45%?) apart from the correlation (does the pair hit as often as its r said, given its legs?).
- **At bet time** (`nvBetCtx`, Bet button, Polymarket button and "I bet" notes): `game` (the row's event; a Kalshi stat event cut to the game, `26DEC02DENPHI`), `fvAt` (when the legs were last read off a book: the fair value's age at the bet), `shownX` (the price the board showed), `rIn` (devig_r, fit_r, the nest's r's, the three-leg pair r's, the model). An export's bet takes the game when it is matched to a row.
- **The close**: a review that can't price a bet again (Isaiah Joe's 25+ PRA slips, the Kalshi NFL notes) now keeps why (`closeMiss`) instead of nothing, and a close keeps the board's price for the slip then (`close.x`).
- **The scans' readings put on the bets** (`nvLedgerFill`, with the results every half hour): an hour into a game, each bet's slip is looked up in the database's readings (by its legs, or its board's key) and gets `closeScan` (the last reading before the start: fair value and the book's price, the same measure on every board), the close where the review gave none (`src: 'scan'`), and a fair value when bet where none was kept (the reading nearest before the bet, within six hours: `p0src: 'scan'`). Only from the readings on: the database's readings began 12-2.
- **ESPN from Railway**: `site.api.espn.com` answers 403 to Railway's addresses (every box-score read and both injury reports had failed in the logs: no NBA bet was being graded off the box score, and the scanner had no injury report). Every call now goes to `site.web.api.espn.com`, which serves the same paths and answered the scoreboard, a game's summary and both injury reports from a Railway sandbox.
- **Checked** (local): the leg grader against ESPN's final box scores of 12-2 (Miller + White: 12 and 25 points, lost; Spencer 7 reb, 5 ast, won; Joe 15 pts, 16 PRA, lost on the PRA leg); a game not final waits; the game cut off a Kalshi event. **Not checked**: the database writes and the fill against Postgres (no database here): they run on the next deploy.

### Pikkit sync, step 1: connect and test
Max, 12-3: see if you can sync from Pikkit (Novig's API has no route for the parlays placed in the app; Pikkit reads them).

- **Pikkit's API**: app.pikkit.com (Pro) reads bets from `https://prod-website.pikkit.app` with the login's session ID as the `Authorization` header: `/login/validate`, `/user/bets/filters` (the "bet status" filter's "open" option), `/user/bets` (20 a page), `/bet/{id}`. Logging in takes a texted code and a Cloudflare check, so the server never logs in: it is handed the browser's session ID (cookie `session_id`, kept 400 days).
- **Connect**: Open bets → **Pikkit** → Copy bookmark. The bookmark, tapped on app.pikkit.com while logged in, comes back to the Open bets page with the session ID in the address fragment; the page posts it (both passcodes) to `POST /api/nba/pikkit-connect`, which checks it with Pikkit and keeps it in `pikkit_session.json` beside the ledger (not in the ledger or the database). The ID can also be pasted. `DELETE` disconnects.
- **Test**: `GET /api/nba/pikkit-probe` returns one page of open bets as Pikkit sends them, and the first bet's detail, shown on the page with a Copy button. Nothing is written to the ledger yet: the import is fitted to that shape next.
- **Checked** (local): the routes refuse without both passcodes, refuse a malformed ID, and pass a made-up one to Pikkit, which refused it; the bookmark's return takes the ID out of the address and shows Pikkit's answer; no script error on a phone viewport. **Not checked**: a real session (no login here).

### ProphetX NFL
Max, 12-3: can you add nfl to prophetX.

- **ProphetX NFL** is a second tab on the ProphetX page (`pxnfl`, beside ProphetX NBA), behind the Kalshi passcode and Fetch only, on the ProphetX scan slot (an NFL and an NBA ProphetX pass don't run at once; a Novig, Kalshi or Polymarket pass runs beside either).
- **The slips** are the Kalshi NFL boards' own, all three in one pass (`scan_prophetx.py --league nfl`, `nfl_candidates`): a player's pairs and his Unders, a QB with his receiver, a prop with a game line (spread, total, moneyline, team total, 1H spread, 1H total), and three legs. As the Polymarket NFL board does, ProphetX's markets are put in the shape scan_kalshi reads Kalshi's in (`px_nfl_props`, `px_nfl_games`) and its slip builders are run on them. At most 150 / 150 / 100 slips a kind; 381 on today's slate.
- **Lines** come from prophetx.co's public market data (`/trade/public/api/v1/tournaments/31/events`, `/v2/events/<id>/markets`): no key. Each leg sits on ProphetX's line beside Novig's main line, priced off the tighter of Novig's book there and ProphetX's own best offers both ways (within 5c). A No leg (an Under, no touchdown, the other team covering) is ProphetX's own other side, with its own line id.
- **Price**: the same public quote and 3% fee allowance as ProphetX NBA, with Novig's price for the same legs beside it.
- **Checked** (12-3, live): the board built 381 slips on 58 players; quotes came back for props, Unders, game-line and three-leg slips; a local server ran the pass and the ProphetX page showed both tabs and the NFL cards with Novig's price, no script error. **Not checked**: the deployed server; a full pass to the end (about 6 seconds a slip, ~40 minutes); BET links on NFL legs (the line ids are the ones prophetx.co's own slip uses).

## 2026-12-02 session

### ProphetX links: the phone's link was a guess
Max, 12-2: ProphetX links don't work.

- **What it was**: on a phone a ProphetX slip's price and BET link went to `prophetx.onelink.me/E5Yi/autofill?deep_link_value=addtobetslip&...`. `E5Yi` is ProphetX's referral template (its referral links are `E5Yi/<code>`); `autofill` is no short link of theirs.
- **Now** a phone and a computer both open `https://www.prophetx.co/?action=addtobetslip&line_ids=<ids>&partner_id=ProphetX` (`pxUrl` in `public/nba_scan.html`). Read 12-2 from prophetx.co's own script bundle: the site takes `action=addtobetslip`, `line_ids` (or `line_id`, `lineID`, `deep_link_sub2`), needs a `partner_id` (or `deep_link_sub1`), looks each line up at `/trade/public/api/v1/market-lines/<id>` and puts it on the trade slip, with "unavailable" when it can't find one. A leg id is no longer required to be 32 hex characters to be linked.
- **Not checked**: tapping a link (ProphetX could not be reached from the session); whether the ids the board carries (the Trading API's `strike_id`) are the site's market line ids, though the board's price is asked with them; whether the phone app takes the link or leaves it to the browser.

### Fold all, Hide maxed, and ↻ on a player
Max, 12-2: add fold all / open all button; and add "hide maxed out players" button; and a refresh player button.

- **Fold all / Open all** (`#foldall` in `public/nba_scan.html`), on the Kalshi NBA and NFL tabs and every Novig tab: folds every card on screen, or opens them all when all are folded. Kept for the day as a single fold is.
- **Hide maxed** (`#hidemax`, `cardMaxed`): hides the cards with money in and no slip with room left under its QK $ (QK $ on, over it, or no slip above fair now). The button counts them ("Hide maxed (3)", "3 maxed hidden · show") and is only there when there is one to hide. Kept on this device.
- **↻ on a card's header** (`pcRe`, `requoteCard`): prices every slip of that player again, one after another, as Rescan top 10 does, with "2/5" beside it while it runs; pressed again, it stops. Not on a kept bet the last Fetch did not price. Off while another ↻ or Rescan top 10 runs.
- **Checked**: made-up Kalshi rows and a $500 bet in a phone-sized browser: Fold all folded the four cards and became Open all; Hide maxed hid the one card over its QK $ and showed it again; ↻ on a header sent the slip's requote and did not fold the card. **Not checked**: the live board, a Novig tab with real rows.

### Card headers show the best EV
Max, 12-2, a screenshot of the Kalshi tab with every card folded: when everything is collapsed, hard to tell how high EV is.

- Every player card on the Kalshi NBA and NFL tabs and on every Novig tab has its best slip's EV as a pill at the right of the name (`pcEv` in `public/nba_scan.html`), folded or open: solid green at +10% and up, green from Min EV, grey under Min EV, red under fair.
- When that slip was not priced by the last Fetch (a kept bet), or is from before the pass now running, the pill is outlined and shows how old it is ("+25.8% 2h").
- Folded, the line under the header names the best slip's legs ("2 slips folded · best: 4+ 3PM · 15+ PTS"), "was:" when its numbers are old.
- A card whose slips all went unpriced by the last Fetch now says "$450 in · not priced by the last Fetch", not "no slip of his is above fair now".
- **Checked**: made-up cards in a phone-sized browser, folded and open, at +25.8% (old), +12.4%, +4.5%, +0.7%, −3.0% with Min EV 3, on both pages; no script error. **Not checked**: the live board.

### The Polymarket tab matches Kalshi's, and the Polymarket account is read
Max, 12-2: "Poly should just match Kalshi. Do same thing. And pull my bets as well."

- **The tab**: the Polymarket boards are drawn as Kalshi's are. There are player cards, and each slip has the Bet button. What is on a player counts against his QK $ across both books, since they share one bankroll. The slip names its book.
- **Holdings** (`scan_polymarket.py --positions`; `GET /api/nba/poly-positions`, both passcodes, a 60 s cache): the account's open combos with contracts, cost and fees, and each leg in words. A slip shows "On Polymarket: $X in, pays $Y" where the account holds its combo, either the same symbol or the same markets on the same sides. Holdings that no slip on the board matches are listed under the card, for Kalshi and Polymarket alike. A Polymarket button note that the account no longer holds is dropped after 5 minutes.
- **Open bets**: the account's open combos are listed beside Kalshi's (book polymarket). Each takes its slip from the board, the ledger or a note when one matches, so it can be priced. The status line says whether the Polymarket account was read.
- **Ledger** (`scan_polymarket.py --history`, `nvPolySync`): the account's trades and settlements on combos are read every 10 minutes for the last 30 days. **Bring in Kalshi and Polymarket history** on the bet review page reads all of it. Each combo becomes a Polymarket history entry (`ps:`) with its stake (cost plus fee), its price, its legs and its result. A won combo is paid the contracts and a lost one nothing; anything else is void. A button bet or a note on the same combo is settled instead of being added again, and a Pikkit export row of it is folded into it. A combo sold before it settled is marked to be settled by hand.
- **Checked**: `--positions` and `--history` against a fake Polymarket covered a combo won, lost, sold and still open, with single markets left out. The local server was run with a stand-in for the account: the positions route, the ledger (won +27.24 on 12.76, lost −10.58, open, sold flagged) and Open bets listing the held combo were all correct. The tab was drawn in a browser with held Polymarket and Kalshi combos on the same player ($16.6 in across both), with no page errors.
- **Not checked**: a real account read. Polymarket's activity fields are taken from its docs.

### The ProphetX tab drawn as the other tabs
Max, 12-2: "Make X match the other tabs".

- The ProphetX page now uses the Novig and Polymarket tabs' cards: one card a player with what is in on him against his QK $ and the bar, each slip with its price, Novig's beside it, fair, size and EV, then **BET $N ↗** (opens ProphetX with the legs on the slip), **other $** and **I bet $N**.
- A bet noted with **I bet** on the ProphetX page counts toward what is on that player on the Novig and Polymarket cards too, and is listed there as "ProphetX".

### A Bet button on the Polymarket tab
Max, 12-2: "can poly and prophetx bet for me? like kalshi can", then "okay, go for polymarket".

- **The button**: a Polymarket slip above fair has a green **Bet $N at X.XXx** button where its BET tag was. N is the QK $ left on that name, or the stake typed in the box beside it. It arms on the first press and buys on the second, like Kalshi's.
- **What it does** (`scan_polymarket.py --bet`, `place()`; `POST /api/nba/poly-bet`): re-prices the legs as ↻ does, makes the combo again (the same symbol as the pass's), sends a request for quote sized so the contracts and the fee come to the stake, and accepts the lowest answer (`PUT /v1/rfqs/{id}/quotes/{quote}/accept`, `SIDE_BUY`). It accepts only if the slip still pays within 1% of the price on the button and is above today's fair value. The acceptance is sent once and never retried. The maker then has 3 seconds of last look. What was bought is read off the account's position in the combo, against what it held before.
- **Safety**: the first bet is $2 whatever is asked, until one is seen to land on the bought side (`poly_bet_state.json`). A bet that lands on the other side turns the button off. `POLY_BET_MAX` on the server caps one bet if set. Both passcodes are needed; one bet at a time.
- **Records**: a button bet goes into the ledger as a Polymarket button entry (`pb:`). When it later appears in a Pikkit export it is matched to that entry and takes the file's numbers and result, so it is not counted twice. (Since the entry above, the account's own settlements are read too.)
- **Key**: the same `POLYMARKET_KEY_ID` / `POLYMARKET_SECRET_KEY`. Polymarket's retail keys have no scopes, so no new code or key is needed from Polymarket.
- **Checked**: `place()` against a fake Polymarket: bought; the maker declining in last look; the price moved; the acceptance timing out; the acceptance refused; the position unreadable. In each case the acceptance is sent at most once. The button drawn on the Polymarket tab in a browser, no page errors.
- **Not checked**: a real bet. The first press on the live site is the $2 test.
- **ProphetX**: not done. Its API only lets market makers quote parlays; a bettor's parlay can be placed only through its website.

### A database for every scan and every bet
Max, 12-2: "I think saving every scan into database and matching those up against bets and winners will help. More data we have. Etc. I want everyone to survive a rebuild. Make a database with all my bets. Host in railway. I'm going to do an export from Pikkit for all old nba combos. Want those added to database."

- **Where**: a Postgres service ("Postgres") in the same Railway project as the site, on a volume of its own; the site reaches it through `DATABASE_URL`. `scanDb.js` is all of it. With no `DATABASE_URL` (a local run) nothing is written and the server runs as before.
- **Every scan** (`nvDbNote`, from `nvBookNote`): each row a pass or a refresh prices, on every board and book, leaves a reading: when, the board, the fair chance, the price, and Novig's and Kalshi's price where the row carries them. Readings sit under their slip, one slip a game day (`slips`, `scans`). One player's own NBA props are known by their legs (`nvBetSig`, the same on every book and what a bet is known by); any other slip by its board's key. The same reading twice in a row is kept once. Until now `novig_fair.json` kept a slip's last 40 readings and dropped them five hours after the game.
- **Winners**: every scanned NBA slip of one player's box-score stats gets won / lost (void where he did not play) off ESPN's box scores once its game is over, bet or not (`nvDbGrade`, each half hour; the same grader the ledger's bets use, now `nvBoxRes`). The view `scan_ev` is a reading a line with the EV it showed and the slip's result.
- **Every bet** (`bets`): the ledger is copied there a few seconds after each change, the changed bets only, a removed bet removed. `bet_ledger.json` is still the working copy; where it is empty at start (a rebuild that lost the volume) the ledger is read back from the database.
- **Pikkit's file of old bets** needs nothing new: Import bets takes the .csv, keeps settled bets with their results, and they go to the database with the rest. Kalshi rows of a file are still left out (the account's own history is read for those).
- `GET /api/nba/db` (both passcodes): how many bets, slips (won, lost) and readings the database holds.
- **Checked**: a local Postgres 16. A Novig NBA pass on the local server: 63 slips and 63 readings kept, each with its price. Readings twice over kept once; a bet changed and a bet removed followed; a ledger file deleted, the bets read back at start; a slip graded shows its result on every reading in `scan_ev`.
- **Not checked**: the box-score grading of scanned slips on a finished game (no game was over); a Kalshi pass (no key here). Not graded: teammates, game-line, NFL, college and soccer slips (their readings are kept, with no result).

### Fewer Kalshi slips a pass
Max, 12-2, of the Pairs board at 706 slips against Kalshi's 5,000 new combos a week: "I think we need to limit our scans. Maybe limit players without 10+ points. Those are heavy bench players", then "For double double, raise floor as well. Cut down on +700 FVs. Stop steals and blocks", then "Cut on big milestones too. Stay around mainlines".

- **Points floor** (`--pts-floor`, 0.30; Pts + 3s, Pairs, 3-Leg): no slip on a player whose chance of 10+ points is under 30%. Read off his own 10+ leg, else the middle of Kalshi's 10+ book, else his main line (a high scorer has no 10+ listed). Stewart (10+ at about 40%, main line near 8.5) stays; a player with no points line at all is out.
- **One milestone a leg**: each leg sits on the milestone nearest his main line only. The milestone on the other side (every pair on up to four slips, since 11-18) is asked with `--alts` only.
- **Longest fair value +700** (`--max-fair`, was +1000), every NBA and NFL board.
- **Double-double floor 25%** (`--dd-min`, was 15%); the page hides older rows under it (`nvLong`).
- **Lines is off the Kalshi NBA tab too** (Max, later on 12-2: "remove lines from kalshi. those are always blah. i can take them on novig for the same thing most of the time"): three boards, about 700 slips a pass. The Kalshi NFL Lines board is as it was.
- **Steals + Blocks is off the Kalshi NBA tab**: four boards, not five. And off the Polymarket NBA tab (Max, 12-2: "lets do the same thing for poly"): Pts + 3s and Pairs: its 3-Leg board went the same day (Max: "remove 3 leg from poly. lets keep that w/ novig and kalshi"). The Polymarket tab had no Lines board. The points floor, one milestone a leg, +700 and the 25% double-double reach its slips already (they are scan_kalshi.candidates'). The Novig and Polymarket Stl + Blk boards are as they were.
- **Tonight's slate, slips a pass built before and after** (`--dry`): Pts + 3s 198 to 105, Pairs 716 to 488, 3-Leg 187 to 103, Lines 140 as before; with Stl + Blk gone (70), about 1,310 to 836.
- **Not done**: no count of the week's new combos and no nightly budget; the combined-stat slips (up to 600 a pass) are still most of the Pairs board.

### The bet import reads Pikkit's picture
Max, 12-2, after the import above took only a .csv: "Weird. It gets cut off", then "My file is a picture, not a pdf". Pikkit's export of his open bets is one long picture of bet cards, and its last card is sliced through at the bottom.

- **Import bets** (the same button, renamed, on the Bet history page and on Open bets; same `POST /api/nba/bet-import`, now `{ pictures }` as well as `{ csv }`): pick the picture, or several at once (a second screenshot of what the long one cut off). The .csv still works.
- **How a picture is read**: the page cuts it into pieces 2.4 times as tall as wide, each beginning halfway down the last (`picTiles`), so a card sliced by one piece's edge is whole in the next. The server has each piece read by the model the sheet screenshots use (`nvPictureCards`, the prompt is `NV_PIC_PROMPT`; four pieces at a time, about a minute for a long picture) and lays the pieces' cards over each other so each is one bet (`readPicture` in `betExport.js`).
- **Every card is read twice** (the overlap), so a card the two reads disagree on is said in the answer ("1 bet read two ways"), and kept as the first read.
- **A cut-off card is not saved**, and the answer counts it ("1 bet cut off at the picture's edge").
- **The same bets again add nothing**: a card has no id, so a bet is known by its game day, legs, dollars and price. Today's picture sent again later adds only the new bets. Two bets alike in all of those are two bets where one picture shows both.
- **The picture is the record**: a bet that is an "I bet" note (the same player and legs on the same game; dollars within about 1.6x, or a price within 5%; the nearest where a slip was bet more than once) is that note, at the picture's dollars. A Novig note keeps its own price: the picture's is Novig's quote before its parlay fee.
- **Kalshi is not counted twice**: a card does not name its book. A bet of the picture that is held on Kalshi is left out and counted: the account's open positions are read at the import, and matched by legs, dollars (within 8%) and price (within 5%), with the Bet button's buys. Where the account can't be read the answer says so. A combo that comes in later from Kalshi's history removes a no-book bet of the picture with its legs and dollars.
- **A bet with no note and not on Kalshi is Novig's** (Max, 12-2, after his first import listed 16 bets as "Pikkit (book not shown)": "I only am ever going to import Kalshi and Novig. So if not on Kalshi, it's Novig"). It is kept as a Novig bet, a parlay at what it pays after Novig's parlay fee (the card's price is the quote before it), and only a Novig note can be a picture's bet. The bets already kept with no book are made Novig's when the server starts (`nvPicToNovig`). Open bets says "from the picture".
- **A settled card** the ledger never saw open is left out and counted. Only the open list has been seen, and what a settled card prints where an open one has its dollars is not known.
- **Checked**: local server, with the reader and the Kalshi account stood in for by scripts. Three overlapping pieces of eight bets: each bet once, the cut card counted, the misread one said; three notes take the picture's dollars (typed $280 becomes $281, the second fill $105 its own bet); the Bet button's Kalshi buy and a Kalshi position with a spread leg are not saved; the same picture again adds nothing; a second picture adds only its new bet; a note typed after the picture takes its bet. Max's real picture through both pages in a phone-sized browser: cut into 8 pieces of 768 by 1,843, sent, no script errors. The live server has a key set (not whether Anthropic takes it: see below).
- **Max's first import, live**: "Picture not read, invalid x-api-key". Anthropic refuses the `ANTHROPIC_API_KEY` set on Railway, and refuses it for the older screenshot readers too (`/api/extract-nba` answers the same): no picture is read until that variable holds a working key. Nothing was saved by the failed import.
- **A player's dollars in count the picture's bets** (Max, 12-2, Simons' header at "$476.19 in of QK $585" with $642 more on him at Novig from the picture: "Not adding all the bets together for a player"). The header counted the Kalshi positions and this device's "I bet" notes only. The picture's open bets that are no note are now sent with the positions (`file` on `GET /api/nba/kalshi-positions`) and counted on their player on the Novig and Kalshi pages (`FBETS`, `fileOn` in `nba_scan.html`), under "on Novig slips not listed here". Checked on a local server in a phone-sized browser; not on Railway.
- **Kalshi dollars in include the fee on the scanner** (Max, 12-2: "Total I guess"): a position's dollars in a player's header were its cost before Kalshi's fee ($476.19) while Open bets counted the fee ($499.86). The scanner now counts cost plus fee everywhere it counts a position, so the "(3.29x)" beside it is what the position pays on the dollars that left the account.
- **Each bet on a player is a line** (Max, 12-2, "$642 on Novig slips not listed here": "Why can't we list slips here??? I don't understand"). The header gave one sum for everything off Kalshi. It now lists each: the picture's bets and this device's notes on slips the card does not show, with dollars, price and legs ("$128.00 (4.59x), Novig: over 3.5 threes · over 15.5 points"), on the Novig and Kalshi pages (`novLines`).
- "Current EV isn't being shown" (two picture bets, Simons 16+ points with 4+ threes, read "not priced: no slip on the boards has these legs"). The boards ask a player's main lines and a band of higher ones; a bet on any other pair had no row, so nothing to price. Now Open bets builds the row itself off Novig's book (`scan.py --price`, `nvExportPrice`): each leg's fair value from its own line where the book is tight, an Over on a wide line modelled from his main line as the Ladder board does, joined at the pair's r from the data. Nothing is quoted. NBA, two of one player's points, rebounds, assists and threes lines; built again every two minutes the page is read, until the game starts. Where it can't be built the card says why (no such line on Novig, no player). "EV when bet" stays empty for these: nothing read a fair value when the bet was made. Every line is in the board's own words ("Make these consistent": a picture's "over 2.5 threes · over 16.5 points" reads "3+ 3PM · 17+ PTS", as a note's line does).
- **Every scan's fair value is kept by the slip** (Max, 12-2, of the picture's bets reading "no fair value saved": "aren't we saving every scan? So it should know old EV when I bet it and new EV?"). It was not: a board kept only its current rows, and only each book's last price was kept by slip. Now every row a pass or a refresh prices for one NBA player's own props leaves its fair chance and price by the slip (`NV_FV`, `nvFairNote`; the last 40 readings and the row as last priced; `novig_fair.json`, until the game is five hours old). A bet from a picture or file takes the reading whose price is nearest its own as its fair value when bet (`nvFairOf`), and the row, so Open bets has EV when bet and EV now even when the slip has left the boards. This starts with the scans from this deploy on: a bet whose slip no scan has priced since still has none. Checked on a local server with a saved board row; not on Railway.
- **Max's import with the new key, live** (the server's log): 29 cards read off his picture, 16 kept, 3 were notes (2 given the picture's dollars), 9 Kalshi buys already kept, 1 on Kalshi left out, 1 cut off, none read two ways.
- **Not checked**: the model reading a real piece (no key in the session): the first real import is the test, and its answer line gives the count to compare with Pikkit's. How Pikkit shows a Kalshi bet, a single bet, or a settled one in the picture.

### The NBA's injury report, read every quarter hour
Max, 12-2, a screenshot of nba.com's injury report page (a report every fifteen minutes): "at 3:01, 3:16, 3:31, etc, can we go to this site and pull the latest injury report? jalen green was added at 2:30 but not in the app yet".

- **Why he was missing**: the app asked for the half-hour reports only (2:30, 3:00; never 2:45 or 3:15), and only inside ESPN's ten-minute read, which runs while a board is open or Auto-scan is on. A report could be up to ten minutes old before it was read, longer if it was posted late.
- **Now** (`nvNbaRefresh`, `nvNbaReport` in `server.js`): the report has a clock of its own, whether or not a board is open. A minute past each quarter hour (:01, :16, :31, :46 ET) the new report is asked for, and again every minute until the league has posted it. Only reports newer than the one held are asked for. Out or Doubtful hides a player and Questionable flags him, as before.
- **Checked**: the reader run against the league's files at 3:41 PM ET: the 3:30 PM report read (84 out or doubtful, 13 questionable), Jalen Green "Questionable: Illness"; asked again, nothing newer and no file fetched. **Not checked**: on Railway; the clock over a real quarter-hour change.

### Bets saved from an export file; the Kalshi Bet button asks twice
Max, 12-2, a screenshot of Pikkit's open bets: "I can export my bets. Can you make them save when I do? Make sure to not double count Kalshi." Then: "Sometimes I round on the bot. So make this the source of truth always", "Every time, I'll update my Pikkit from today's bets. So it'll have previously listed bets on it", and "make the bet button on Kalshi also need to confirm it. Same place. I accidentally have hit it while scrolling".

- **Import export file** (a button on the Bet history page and on Open bets; `POST /api/nba/bet-import`, `nvLedgerImport` in `server.js`, the file read by `betExport.js`): pick the .csv Pikkit emails (Export bets). Every bet in it is kept in the ledger with the book's own dollars, price and result: Novig, ProphetX and any other book, no "I bet" press needed. Both passcodes, as the ledger.
- **The same bets again add nothing**: a bet is known by the file's own id for it. A file that repeats earlier bets adds only the new ones and brings the others up to date (a result, once it has one).
- **The file is the record**: where a bet of the file is an "I bet" note already kept (the same book and legs, made within three hours; the nearest in time where a slip was bet more than once), the note keeps its fair value and slip and takes the file's dollars, price and result, at every read. The typed numbers are kept aside (`noted`) and no longer come back when the page sends its notes again. An order filled in parts is its parts: one is the note, the others are kept as bets of their own, so the dollars add up to the file's.
- **Kalshi is not counted twice**: a Kalshi row is never added. One that is a typed Kalshi note gives that note its dollars; one that is a Bet button buy is known as it and changes nothing (kept as Kalshi filled it, fee and all); any other is left out and counted in the answer ("27 Kalshi rows left out ($4,120)"). Kalshi's bets come from the account: the open positions, the settlements, Bring in Kalshi's history.
- **Novig parlays**: Pikkit gives Novig's quote before its parlay fee and works a win's profit out from it. A note's own price (the slip's multiplier) stays; a parlay with no note is kept at the quote after the fee (`novig.py`'s rule, 0.038 × −log2 of the chance), and a win is paid at that.
- **Fair values**: a bet from the file has none (as Kalshi's history: in the results and the dollars in, not in the edges), unless it is a note. Where a board has a row with its legs (one NBA player's own props), the bet takes that row: its start time, a close, a box-score result, and today's fair value on Open bets.
- **Open bets** lists the file's open bets with the device's notes, a noted one at the file's dollars ("typed $500").
- **The export's layout** was read off a real Pikkit file (17 columns, decimal prices, times in UTC, legs joined by " | " in each book's own words with the game on the end). Kalshi's wording in it has not been seen.
- **Kalshi Bet button**: the first press arms it in place (amber, "Confirm $120"); a second press on the same button between a third of a second and six seconds later buys. Scrolling, a dragged finger, another Bet button or typing a stake lets it go.
- **Checked**: local server. A real export of 5,467 bets over 8 books: all read, none unread, read again adds none. Made-up rows with notes: typed $500 becomes the file's $487.33 and stays so; two fills of one typed $386 come to $386; the Kalshi row with no note is not added; a later file's results come through. Both pages in a phone-sized browser, no script errors. The Bet button on a stub page: one press buys nothing, two buy once. **Not checked**: on Railway; a real file of Max's (Kalshi rows, Novig threes and combined stats as Pikkit words them); the Bet button on a phone.

### All four books on every slip
Max, 12-2, a screenshot of a Kalshi slip with Novig's price under it and "NOVIG PAYS MORE": "Can you add all 4 books under all scans? Basically every scan needs to be saved - and show on the other tabs. So that I know I'm taking the highest book. Like here. Maybe always show Novig since those scans are free. And then if I hit expand, show all 4 books last pull and if I hit a fetch button, it updates all 4."

- **Every price is kept by the slip it is for** (`NV_XB`, `nvBookNote` in `server.js`; on disk as `novig_books.json` beside the boards, until the game starts): each row a pass or a ↻ prices on any board, a Kalshi, Polymarket or ProphetX row's Novig price, a Ladder row's Kalshi price. Every board's row of the same slip goes to the page with the other books' last prices on it (`row.books`). A Kalshi board emptied by its next Fetch still has its last prices on the other tabs.
- **The same slip** means the same legs (`nvSigs`): every leg has Novig's own id for it (a Novig row's; `nv` on the other books' legs), which holds for any kind of slip; or it is one NBA player's own props on the same stat, line and side. Novig's NBA tab is on Novig's main lines and Kalshi's and Polymarket's on their milestones (points 5 apart), so many slips are on one book only, and say so.
- **Novig under every slip**: a Kalshi, Polymarket or ProphetX slip shows Novig's price under its own, from that row's own ask or from any other board's pull of the same legs. A ProphetX pass now asks Novig for each slip it prices (one keyless quote; `scan_prophetx.py`), as the Kalshi and Polymarket passes do.
- **Another book pays more**: the amber banner is for any of the four now ("KALSHI PAYS MORE ↗ 3.33x there (13 min ago), 3.14x here · +2.1% at Kalshi"), linked to the slip there, with that price's age when it is not from this slip's own pull. On the Ladder and ProphetX pages too. The slip's own EV, QK $ and buttons stay its own book's.
- **Open a slip**: "All four books · the same legs · last pull". One line a book: its price (a link to the slip or the game there), the EV at this slip's fair value, how long ago it was asked, the best in green. A book with no price for the legs is a dash, with when it was last asked if it was (Max, 12-2: "No need to say 'Kalshi doesn't have'"; the line first spelt out the reason, which is now only its hover text).
- **Fetch all 4 books** (the button under those lines; `POST /api/nba/books-fetch`, `scan_books.py`): the slip is priced again on its own board, as its ↻ does, then asked of the other three for the same legs: Novig's keyless quote, a Kalshi and a Polymarket request for quote, ProphetX's public price. About ten seconds, one slip at a time, nothing bought. On a book that did not price the slip, the legs are found by Novig's ids (Novig) or by the player's name (one player's NBA props); a slip with a game line, two players or another league is asked only of its own book and Novig. A book that could not be asked (no key, no answer) keeps its last price. On ProphetX NBA, which has no ↻, the button also re-asks ProphetX and puts the new price and EV on the row.
- **Who sees it**: the other three books' prices, the panel and the button need the Kalshi passcode, as those boards do. The Novig page sends the one the device holds (`X-Kalshi-Peek`) once the server has taken it; a device without it sees the Novig page as before.
- **Cost**: each press of Fetch all 4 books is one Kalshi request for quote and, for legs Polymarket has not combined before, one of its 3,000 new combos a week. ↻ is unchanged.
- **Checked**: local server, a real NBA pass, with rows of the same legs put on the Kalshi, Polymarket and ProphetX boards by hand; phone-sized browser, no script errors. Each page (Novig, Kalshi, Polymarket, ProphetX) shows the other books' prices, the banner and the panel; without the passcode a Novig row carries none and the fetch is refused. Fetch all 4 on a Novig slip: re-priced on Novig, live; the legs of live slips found by name on Kalshi, Polymarket and Novig (`scan_books.py --find`), and a Kalshi slip priced on Novig. **Not checked** (no keys in the session): a real price from Kalshi, Polymarket or ProphetX through the button, ProphetX's lookup by name, the ProphetX pass's Novig ask, and any of it on Railway.

### ProphetX and Novig fetch at the same time
Max, 12-2, a screenshot of the Novig page (Auto on, the button reading "Stop CBB and fetch"): "Why can't I run Novig and ProphetX at the same time??"

- **Why**: the server runs one pass at a time on each "slot". ProphetX NBA was put on Novig's slot when it was built as a board on the Novig page. Auto-scan keeps that slot busy nearly all the time, so a ProphetX Fetch had to stop Auto-scan's pass, and Auto-scan's next pass waited on ProphetX's 20 minutes.
- **Now** ProphetX NBA has a slot of its own (`NV_XRUN`, `nvOwnSlot` in `server.js`), as the Kalshi and Polymarket boards have. Its pass reads Novig's lines once at the start, then asks ProphetX for each slip (and, since the entry above, Novig for one keyless quote beside it, as a Kalshi or Polymarket pass does). A ProphetX Fetch runs beside a Novig pass, Auto-scan's included; its button reads Fetch or Stop, never "Stop CBB and fetch"; stopping one leaves the other running, and Auto-scan no longer waits for it.
- DK NBA is still on Novig's slot.
- **Checked**: local server, passes stood in for by a script that waits: with a CBB pass running the ProphetX tab reports nothing busy and its Fetch starts; both run; Stop on ProphetX leaves CBB running; "Stop CBB and fetch" on NBA Team leaves ProphetX running; the Kalshi tab sees neither. **Not checked**: on Railway, with ProphetX and Novig answering.

### NBA Team: "Scan failed: KeyError: 'SAS'"
Max, 12-2, the same screenshot: "what's this error".

- **Cause**: Novig had games up for later days with no team-total markets yet (SAS @ DAL, SAS @ NYK and six more). Matching a game to Pinnacle's, the pass looked up each team's full name, which it reads off the team-total market, and the line that was meant to skip a team with none looked it up first (`[full[away]] * (away in full)` in `nba_team_candidates`, `scan.py`). The first such game stopped the whole pass, so the tab kept the rows of earlier passes (75 minutes old in the screenshot). It fails only while Pinnacle answers and such a game is listed.
- **Now** a team with no team-total market is matched to Pinnacle's by its code alone, as was intended.
- **Checked** on the live board, 12-2: the pass's list of slips built from Novig's and Pinnacle's lines without asking a price. Before: `KeyError: 'SAS'`. After: 100 slips over 11 games. **Not checked**: a full priced pass.

### ProphetX NBA: a board of its own
Max, 12-2, of a Pritchard slip at +187 on ProphetX: "can we do prophetx?"

- **A new tab, ProphetX NBA** (`pxnba`; `.claude/skills/nba-sgp-fv/scan_prophetx.py`), on the Novig page, Fetch only like the DK board. Per player, every leg an Over: Points + Threes, his other pairs at r 0.25 or better, the 15 combined-stat pairings the Kalshi board asks (a stat with PRA, points + rebounds and the like; `scan_kalshi.nest_r`), and each team's top two scorers.
- **Lines** are read with ProphetX's Trading API (`PROPHETX_ACCESS_KEY` / `PROPHETX_SECRET_KEY` in Railway; read only). Each line ProphetX lists is priced off Novig's and Kalshi's books on the same line, by the rule every NBA board uses (`scan.two_books`; Max, 12-2: "use novig/kalshi for +20 PRA", Pritchard's PRA leg having been read off ProphetX's own wide book), and a leg sits on the one nearest even money. Where neither has a book on any of his lines, on ProphetX's own line nearest even money, priced off its best Over and Under offers and marked rough (~) when those are wider than 4c apart.
- **The price** is the one prophetx.co shows a visitor who is not logged in (`/parlay/public/api/v1/user/request`, no key): the makers' offers, filled for $100 from the best down. That is before ProphetX's fee, which it takes out of the price once logged in and publishes no formula for (its docs: "1-5% of implied probability"). The board raises the price's implied chance by 3% (`--fee`) to allow for it. **Not yet checked against a logged-in slip**: compare one and set `--fee` from it. The call is not in ProphetX's published API and can change or be refused.
- **Its own tab on the site, PROPHETX** (Max, 12-2: "i dont see ProphetX on the site"; it was first a board on the Novig scanner's row): `?sport=pxscan`, the scanner page opened with `?px`, behind the Kalshi passcode like the Polymarket and Ladder tabs (Max, 12-2: "make this hidden behind Kalish tab as well"): the button shows on a device holding it, and the server refuses the board without it. The Novig page no longer lists it.
- **Each slip is asked twice**, a second and a half apart, and the better answer kept: the first ask of a slip often returns before every maker has answered (12 slips asked four times each: 7 paid more on the second ask, +116 to +136 and -143 to +103 among them). An offer listed twice in one answer is counted once, and dollars the offers don't cover count as paying nothing. A full pass is about 20 minutes.
- A slip's price links to ProphetX with the legs on the slip (its add-to-slip link; a phone opens the app). No per-slip refresh and no Discord button on this board; Auto-scan and alerts leave it out.
- `/api/px/relay` in `server.js` is a temporary read-only relay used to build this (ProphetX's event and market lists only, behind a passcode). To be removed.

### Discord: every message names the game
Max, 12-2: "On the discord pushes, can we include what game?? Grading bot is having a hard time"

- **What it was**: a message's first line had the game only when the slip's event was in Novig's list of games. A Kalshi slip's event is Kalshi's own code, which is never in that list, so every Kalshi push read "🏀 LAL · 7:00 PM": the player's team and no opponent. A Kalshi slip on a game's own lines (a spread with a total) had no game or team on that line at all. A Novig push had the game unless the server had restarted and not read Novig's games since.
- **Now** the first line is the game on every board, away at home: "🏀 LAL @ NOP · 7:00 PM" (`gameName` in `novigAlerts.js`). It is Novig's name for the event where there is one; a Kalshi slip's is read off Kalshi's game code ("26DEC02LALNOP", cut at the player's team); a slip on a game's lines uses the game it is already named for; and where none of those reads, Novig's one game with that team starting within three hours. The Discord button reads Novig's games first when it has none at hand (eight seconds at most). The team alone is left only when nothing names the game.
- **The date of the game is on the line too** (Max, 12-2: "Add date of game too"): "🏀 LAL @ NOP · Wed, Dec 2 · 7:00 PM". It is in words, not a Discord time, so a bot reading the message's text has it as written. The date is the start's in US Eastern time (`ALERT_TZ` to change it), so a 10 PM Eastern tip is that day. The hour is still a Discord time, shown in each reader's own zone.
- **The lines are in a new order** (Max, 12-2, of a message in the channel: "reorder this. Kalshi price, EV %, QK, bet down to, fair, game"): the book's price, the EV, the QK, the price to bet down to, the fair value, then the game with its date and start. The link line and any note are under them, as before. The game line led until then, and the EV and QK closed.
- Nothing else on the message changed: the heading, the numbers, the links.
- The automatic alerts and the test message use the same line.
- **Checked**: `node scripts/novig_alerts_check.js` (the codes of NBA and NFL games either way round, JAX for Kalshi's JAC, a college code, Polymarket's slug, Novig's list). Against this server on dry run with a made-up board of each kind and Novig's real games today: NBA Team "TOR @ SAS" (read from Novig after a restart), Kalshi NBA "LAL @ NOP", Kalshi NFL "KC @ LAR", Kalshi CBB "CAL @ UTAH". The date by the check script: a 10 PM Eastern start reads that day, the next in UTC. **Not checked**: a real message in the channel, and the grading bot reading one.

## 2026-12-01 session

### Open bets: a bet on a game under way is not priced off the live lines
Max, 12-1, 7:21 PM with the evening's games on, the page at +$489 expected against +$1,219 when bet, 13 bets "not in the expected profit", 18 "at an earlier fair value", one "not its market's": "Really bad..."

- **What it was**: Kalshi keeps a game's markets open while it is played, many with a tight book, and the page's review (`scan_kalshi.py --review`) read them as it reads a line. A started bet's "fair value now" was the score so far. A player off to a good start put his bet over twice its fair payout, which the page reads as a wrong fair value and leaves out ("not counted"); one off to a slow start showed as EV lost; a college bet whose live price had left its fair value was called the wrong market. The Bet button and ↻ have always refused a started game; the review did not ask.
- **Now** a bet whose game has started is not priced again (`nvOpenBets` in `server.js` does not send it; `review` in `scan_kalshi.py` refuses it too, `under_way`). It is held at its **closing fair value**: the one the ledger reads in the last quarter hour before the start (`nvLedgerClose`, the "at the close" of Bet history), by stake where a slip was bought more than once, each leg's with it. Where no close was read (a college or soccer board, a bet not in the ledger) it is held as last priced before the start.
- **The page** (`public/open_bets.html`): the box reads "EV at close" and the line "fair at close"; the note says "18 bets are on games that have started ($… at risk): held at their fair value before the start, not priced off the live lines", apart from the bets whose lines could not be read; the first tile splits its total into the bets still to start and the ones started.
- Novig bets were not affected: Novig's review reads only its pre-game catalog.
- **Checked** against this server with a made-up account of three Kalshi bets and Kalshi's real public books at 8 PM Central: a bet on Bam Adebayo (ATL @ MIA, second quarter, 10+ points at 82 to 83 cents) was "138% above fair, not counted" before and is held at its close after; a bet on a game not started is priced as before. The page at a phone's width. **Not checked against the real account**: this session cannot read it, so whether all 13 uncounted bets were this is not known. Any still uncounted after this say why on their own card.

### A card's line for a bet held on Kalshi gives the price it was taken at
Max, 12-1, a screenshot of Jarrett Allen's card on the Novig page ("$176.44 on Kalshi: 15+ PTS · 10+ REB"): "For bets taken, say $200 (3.24x), Kalshi: 15+. Etc"

- **Now** (`public/nba_scan.html`, `kposAt`): "$176.44 (3.24x), Kalshi: 15+ PTS · 10+ REB". The price is the contracts held over the dollars in (a contract pays $1), so it is the average over every buy of that combo.
- The same on a Kalshi card's line for a bet that is not on the board: "$94.21 (3.18x), Kalshi, not on the board: …".
- **Not changed**: a slip's own "In" figure, which already gave its price ("$100 at 4.55x"), and the lines that add several bets up ("on Novig slips not listed here").
- **Checked** in a browser at a phone's width, with a made-up list of Kalshi holdings in place of the account's: both lines read as above. Not checked against the real account.

### Scanner: the Discord button and ↻ work again on a phone
Max, 12-1: "Discord button doesn't work anymore."

- **What it was**: on a phone, or any window narrower than 1200px, a tap on a slip's Discord button or its ↻ did nothing: no message, no "sent ✓", no new price. Since the slips became a table this afternoon (about 2:30 PM Central) the line of bet buttons under a slip reaches the slip's full width, with its right end left empty for ↻ and Discord, and it was drawn over them, so it took their taps. The server's log has no push after 1:19 PM Central, and none was refused: nothing reached it.
- **Now** (`public/nba_scan.html`): ↻ and Discord are drawn over that line. Nothing looks different.
- A wide window (1200px or more) was not affected: its buttons are in columns of their own. A slip with no bet buttons (one under fair) was not either.
- **Checked** in a browser against this server with two test boards and alerts on dry run: at a phone's width and at 1000px, on the Novig and Kalshi pages, a tap landed on the bet line before the change (no request) and on the button after (the push is asked, the pill answers). 1400px worked before and after. Not checked: a real phone, and a real message in the channel (the server's side is unchanged and was posting until the layout changed).

### Scanner: the r under each bet; the Kalshi and Polymarket tabs laid out as Novig's
Max, 12-1: "List the r we used to calc FV. Nice to spot check and sanity check them." And, of the Novig and Kalshi tabs side by side: "Consistency across tabs", "Remove all five boards filter thing".

- **Each slip says the r its fair value was built with**, after the board and age under the bet: "r +0.31" for two legs, each pair's for three ("r +0.31 +0.12 −0.05"; the row's `rs` or `pair_rs`). A slip priced without one has none. On every screen.
- **The board dropdown is gone** ("All five boards"): a Kalshi or Polymarket tab is all of its boards. A page last left on one board alone opens on its tab.
- **A Kalshi slip's buttons are in a Novig slip's order**: Bet first, in the same style, then the box. With no room left the amber NO ROOM tag is in its place and a small Bet takes a typed stake. Kalshi's Bet is kept narrower than Novig's on a phone: it places the bet on one tap, where Novig's only opens Novig.
- **Kalshi and Polymarket slips use the Novig tab's short words** (Max, 12-1: "Use the shorter Novig style on Kalshi too"): "15+ points · 2+ assists" reads "15+ PTS · 2+ AST", "under 15 points" reads "U14.5 PTS", and the NFL words the same ("250+ passing yards" is "250+ PASS YDS"). The card's line of what Kalshi holds too. Only what is shown (`shortLegs`): the row's label, and Kalshi's own words for each leg in an opened row, are as they were.
- The status line names a tab's boards by their short names ("Pts + 3s 12 min ago · Pairs 12 min ago"; it was "Kalshi Pts + 3s", "Kalshi NBA Pairs"…), and on a phone the Kalshi API tier link is under the list with Hide my bets.

### Scanner on a phone: a table of slips, six or so to a screen
Max, 12-1, a screenshot of the Novig page with two slips on screen: "Redesign. Too zoomed. Looks odd." Then: "Only seeing 2 bets at once is bad", "Too much going on up top still. Hide wide books, move hide my bets. Hide the open bets and correlations button", "Still so zoomed in".

- **A slip is a row of a table** on a phone, as it is on a computer: the bet, price, fair, bet size and EV in columns, named once in a line that stays at the top of the screen. The age is under the bet, the units under the bet size, the growth under the EV. The buttons are one slim line under it: Bet, the box, I bet, ↻ and Discord. A slip is about 86 points tall; it was about 160.
- **The page is no longer drawn at 85%.** That shrank everything but the boxes you type in (iOS zooms the page in on a box under 16px), so they sat half as big again as the words beside them. Sizes are set small at their real size; a box keeps 16px for what you type and its placeholder is the size of the buttons.
- **The controls scroll away with the page**; they were fixed over the top third of the screen. The tabs are one line (swiped sideways if they don't fit), then Plays and the filter, then Min EV, Fetch, Auto and Rescan 10.
- **Off the top on a phone**: the title, the line about what Auto-scan is doing, Wide books, Open bets and Correlations. Hide my bets is under the list. A computer keeps all of them where they were.
- **The frame reaches the bottom of the screen** (`fitFrame` in `index.html`). Its height was the screen less 132px, a guess at the tab bar that left a dead strip under every tab's frame on a phone.
- A computer's layout (1200px and wider) is as it was. Between a phone and that, the same five columns with the buttons under them.
- **The row of tabs over every page is smaller on a phone** (Max, 12-1: "Make these buttons smaller and less blank spaces up top"): 11px in 5px of padding (13px in 9px), and it starts just under the status bar; it had 22px more above it. About 48 points shorter in all.

### Open bets: two legs with the same words are told apart
Max, 12-1, Maxey 25+ points · Embiid 25+ points with its legs as "25+ points +105 → +102 · 25+ points +105 → +135": "Show which line moved. Both are 25+."

- A slip whose legs have the same words names each as its label does ("Maxey 25+ points", "Embiid 25+ points").
- The fair price when bet was looked up by the leg's words, so both legs got the two prices' average (+105 and +105). Legs with the same words are now read by their place in the slip, each with its own price. The fair value when bet at today's correlation was built from the same averaged pair, and is right now too.

### Open bets: a changed correlation is not shown as EV lost
Max, 12-1, Ty Jerome 20+ points · 4+ rebounds · 6+ assists at EV +20.4% when bet and +9.6% now with its legs hardly moved: "We changed the correlation on this. Not right to show EV that went down."

- The fair value when bet was the one built at that day's r, and today's is built at today's (the NBA r's were changed 12-1), so the fall between them was the r's. **EV when bet is now worked out at today's correlation**: the legs' fair prices when bet (the ledger's), joined as today's fair value is (`scan.was_joint`, asked in the same `--review` as `was` on each row and answered as `j0`; `p0r` from `/api/nba/open-bets`). Two legs: the r that gives today's joint at today's legs. Three with pair r's: the same three-way joint and cut. Otherwise scaled by the legs' move. What is left between EV when bet and EV now is the lines' move.
- The card says "fair when bet +634 at today's r (+574 at the r then)" where the two differ. The second tile's totals, the cash-out lines and which bets are asked for a cash-out all use the restated value.
- A bet with no leg prices kept from when it was made (not in the ledger), or on a board that is not re-read, keeps the fair value it was bet at.
- Bet history is not changed: its "edge when bet" is still at the r of the day.

### Open bets: CLV is the price, not the fair value; each leg's fair value when bet beside today's
Max, 12-1, a card with CLV −12.8% under "+331 → +394" (the two fair values): "That's not right for CLV. CLV should be what price is now, not what FV is now. Also, save the FV of each line so we can track which ones move."

- **CLV** = what $1 paid when bet ÷ what $1 pays on the same slip now − 1, with the two prices under it (price taken → price now). Above zero the bet was bought at a better price than the book gives now. No fair value is in it.
- The price now is the book's last answer for the slip on its board (`x_now`, `x_at` from `/api/nba/open-bets`: a board row's `slip_x`, which a pass asks; the row a bet carries is the price it was bought at, and is not used). The box says how old it is past ten minutes. Where cash-outs were read, the price now is the makers' cheapest Yes in those same answers (`x` from `scan_kalshi.py --cashout`), which is read on the spot. A slip on no board and not asked has no price now: "—".
- The lot's CLV on the second tile is the same, by the dollars in, over the bets with a price now (it says how many). The change in expected profit from the fair values moving is still there, named as that.
- Each leg shows its fair chance when bet → now, coloured where it has moved half a point or more. The bet-time values are the ledger's (every kept bet has its slip as bought, each leg with its fair chance); a slip bought more than once is its bets' own, by stake; a Kalshi bet from before the ledger uses the row the Bet button bought it on. Read only with the Kalshi passcode, as the ledger is.
- "Read cash-outs" asks the bets under fair, those whose fair chance has fallen since the bet, and those whose CLV is under zero.

### Cash-outs: a table, not a line of prose a bet
Max, 12-1: "How am I supposed to read this wall of text" (22 bets asked, a sentence each).

- The bets asked are a table under the "Cash-outs read" line: bet (legs beneath), cash out, worth at today's fair value, and the bid against fair as a percent with the call under it (CASH OUT, even, hold). Whole dollars. Nearest to a sale first. A row goes to its bet.

### Cash-outs: the negative CLV bets are asked too
Max, 12-1: "Quote the negative CLV ones too."

- "Read cash-outs" asks the makers about a Kalshi bet that is under fair at today's lines (negative EV) or whose fair chance has fallen since it was bet (CLV under zero as its box shows it, −0.1% or worse). A bet above fair with the line moved its way is still not asked.

### Cash-outs: the bets asked are listed at the top
Max, 12-1: "Cash out didn't work" (the read had worked: 4 asked, 4 bids, all under fair; the answers sat on four bets among 55).

- Under the "Cash-outs read" line the page lists each bet asked with its answer: cash out, what it is worth at today's fair value, and the call (cash out, about even, hold and by how much, or why no bid). Best first. A line goes to its bet.

### Scanner: QK in units is shown again
Max, 12-1: "Let's add QK back", then "I meant display QK. We currently don't."

- A slip on a Kalshi or Novig card reads "QK 0.45u · $111" where it read "QK $111", with no trailing zeros ("0.8u", "1u"; Max: "Like .8, 1. Etc.") (`public/nba_scan.html`). On the tabs drawn as a table, the units are a small line in the QK $ cell: the units column had become Growth on 11-30.
- **Checked**: the page's script parses. The page was not opened.

### Scanner: one unit is $250
Max, 12-1: "let's up units to $250".

- The QK $ on every scanner tab, the cards' "in of QK $", the Bet button's stake and the Growth figure (`UNIT` in `public/nba_scan.html`), and `--unit` in `scan_kalshi.py` and `scan_polymarket.py`, are at $250 a unit; all were $200. QK in units is unchanged: 0.45u is now $111, was $89. The Discord message is in units and does not change.
- A card that read "his QK $ is on" at $200 has room again: a quarter more.
- **Checked**: the page's script parses, `py_compile`. The page was not opened.

### Kalshi boards: Novig's price is asked for the best slip first, and a lost quote is asked again
Max, 12-1, a screenshot of Ty Jerome on the Kalshi NBA tab: "Novig not being pulled for Kalshi plays." His two three-leg slips (+41.1%, +27.6%) showed "Novig —"; a +11.9% pair under them had its price.

- **Not the legs, and not Novig**: on a dry run of the 3-Leg board all six of Jerome's slips carry Novig's id on every leg (88 of 110 slips on the board do), and Novig's keyless quote priced the 25+ / 4+ / 6+ slip when asked by hand (10.48x after its fee).
- **The cause, as far as it can be read**: a pass asks Novig on a thread of its own, one quote a second, for every row above fair, in the order Kalshi answered. The 14:51 UTC pass priced 551 rows in 199 seconds, so there were more rows waiting than quotes to give them, and the thread stopped 45 seconds after Kalshi's last answer. A quote Novig refused with a 429 three times was dropped and never asked again. Which rows got a price was chance. The server's log said nothing about any of this, so how many were lost to each is not known.
- **Change** (`scan_kalshi.py`): the row with the highest EV waiting is asked first; a quote lost to a 429 or a dropped connection goes back in the queue (three tries in all); the thread runs 90 seconds after Kalshi's last answer, not 45. A 429's wait is capped at 10 seconds (`novig.parlay`): an uncapped one held every quote behind it.
- **Log**: the `[kalshi] pass` line now has `novig`: rows wanted, quotes asked, priced, refused, lost, left unasked, rows with a leg Novig does not list on that line (`no_id`), and the seconds spent in its quotes.
- **Checked**: the dry run and the hand quotes above; `novig_price` on a live slip, a slip with a leg missing its id and one with an id Novig does not know; `py_compile`, `node --check server.js`. **Not checked**: a live pass (no Kalshi key here). The next pass's log line says whether rows are still left unasked.

### Bet history: Kalshi's history is sorted into its boards
Max, 12-1: "Why does Kalshi say $49k in without grouping it." By board had one row, "Kalshi", for the 404 combos brought in from the account's history.

- A history combo carried no board (it was never a row of one). Its board is now worked out from its legs (`nvHistoryBoard`): the league by the markets' series, then Lines where a leg is a game line, 3-Leg for three legs, Pts + 3s for points with threes, else Pairs (NFL: Props). The ones already brought in are sorted the same way when the server starts. They sit in the same rows as the bets kept since: a row's edge is over its bets that have a fair value, its results over all of them.
- The name column of each table stays put when the table is pushed sideways.

### Bet history: results for the bets that had none, and Kalshi's history no longer counts a bet twice
Max, 12-1, three screenshots of Bet history after "Bring in Kalshi's history": "Most bets are settled." 301 bets with an edge and "—" for won–lost on most boards; a "Kalshi" row of 568 combos from the history beside the same bets on their own boards.

- **Why no results.** A Kalshi bet is settled by its combo's ticker, and the "I bet" notes from before 11-30 carry none (rows had no ticker then). And the read of results ran on a half-hour timer that every deploy reset: on 12-1 it never came round.
- A kept bet now holds the Kalshi markets it is on (`legkey`), and Kalshi's settled combos are matched to it by those where it has no ticker (`--settlements --legs`). The scanner page's notes fill this in for the bets already kept, the next time the scanner is opened on the device that made them.
- Results are read a minute after the server starts, every half hour, when the Bet history page is opened (shown at the next load), and on "Read results".
- **Counted twice.** A combo in Kalshi's history that is also a kept bet (by ticker or by its markets) is one bet: the history's copy is dropped, on a read of results and on "Bring in Kalshi's history". Until this the totals held both.
- A Kalshi bet graded off the box score takes Kalshi's own result once Kalshi has it. A combo sold before it settled is marked for the hand: a settlement does not say what it sold for.
- **Checked**: on a local server with a made-up settlements answer: two notes with no ticker on one combo, one already graded off the box score, both given Kalshi's result and the history's copy dropped; the history read again does not bring it back.

### Open bets: EV now, EV when bet and CLV, side by side
Max, 12-1, a screenshot of the page ("+9.3% · was +$79.20" under the dollar figure): "Show EV% now and EV% then better. More clear. And CLV% would be cool."

- Each bet has three boxes under its name: **EV now** and **EV when bet**, each as a percent of the dollars in with the dollars under it, and **CLV**: fair chance now ÷ fair chance when bet − 1, with the two fair prices under it (−107 → +101). Above zero the line has moved the bet's way since it was made; below, against it. The small line that mixed a percent with a "was" in dollars is gone.
- The second tile at the top gives the lot's EV when bet as a percent and its CLV (each bet's, weighted by the dollars in).
- The "502" on Read cash-outs in the same screenshot was the server restarting for a deploy as it was pressed. The press before it did read Kalshi: 21 combos held, a bid on every one, so the makers do answer a request sized in contracts. It took 31 seconds for 21; with only the bets under fair asked it is a few.

### Cash-outs: only the bets now under fair are asked
Max, 12-1: "Just do cashouts on negative EV plays."

- "Read cash-outs" asks the makers only about the Kalshi bets whose expected profit at today's lines is under zero (worth less than the dollars in). A bet still above fair is one to keep, and gets no request for a quote. With none under fair the page says so and asks nothing. The page names the combos (`{ tickers }` to `/api/nba/kalshi-cashouts`); the server asks for those among the ones held.
- Still a read: nothing is sold from the page.

### Open bets: Kalshi cash-outs against today's fair values
Max, 12-1: "Can we read cash outs on Kalshi vs new fair values where lines have moved against us and we should cash out."

- **Read cash-outs** on the Open bets page (shown where the account is read and a combo is held). For each combo held, Kalshi's makers are asked for a price on the contracts held: a request for quote sized to them, the answers read and the request withdrawn (`scan_kalshi.py --cashout`, `POST /api/nba/kalshi-cashouts`). **Nothing is sold.** An answer has a bid for each side; the Yes bid is what a maker pays to take the position.
- Each Kalshi bet then says: cash out now (contracts × the best Yes bid less the 7% × p × (1 − p) fee on the sale, and what that is against the dollars in) and worth (contracts × today's fair chance). **CASH OUT** in green when the makers pay more than the slip is worth at today's lines, with by how much; **About even** inside 2% under fair (selling only takes the risk off); **Hold** below that, with what selling gives up. Each says whether the line has moved against the bet or its way since it was made. The line at the top counts the ones worth taking and the dollars over fair.
- No call is made where today's fair value was not really read: a game under way (the fair value is from before it started; a maker knows the score) or a board whose lines are not read again. The cash-out is shown with that said.
- A combo a pass or a bet is asking a price on at that moment is skipped ("read again in a minute"): its request is never withdrawn. Not read while a bet is being placed. The same answer inside 45 seconds.
- To take one, sell it on Kalshi: the page does not sell. A maker's price stands for a few seconds, so the number is a guide to what Kalshi will show.
- **Checked**: the reader against a made-up Kalshi (a bid, a combo already being asked, answers with no Yes bid, none at all; nothing accepted, every request withdrawn), and the page in a browser at phone width with a made-up account: a bet to hold, one about even with the line against it, a game under way, a combo with no fair value. **Not checked**: Kalshi's real answers. Whether makers bid on a request sized in contracts as they do on one sized in dollars is not known until it is pressed.

### Kalshi pass: a second go, one at a time, at the combos Kalshi would not make
The 12:46 pass, 12-1: 332 slips, 180 on combos already made (the volume kept them), 19 new combos made, 133 refused with the 429 that is not the token bucket. So two slips in five had no price.

- That 429 is no limit Kalshi's pages describe (`docs.kalshi.com/getting_started/rate_limits`: the token buckets, the balance read, transfers, nothing on making combos). The bucket has the tokens, the same leg is in combos made and combos not made, and each pass gets about twenty made whatever it asks. That looks like a rate on new combos.
- At the end of a pass the slips refused that way are asked again one at a time, a second apart, for up to 90 seconds, and it stops after ten refusals in a row (`SECOND_S`, `SECOND_GAP_S`, `SECOND_ROW`). A combo made is kept for good, so each one is a slip priced on every later pass.
- This is a trial. The pass's log line has `"second": {tried, made, priced, seconds}`: many made means spacing is what Kalshi wants, and the pass's own pace on new combos should follow; ten refusals and a stop means it is something else, at a cost of about fifteen seconds a pass.
- **Not checked** against Kalshi (no key here): the scanners were checked for names that do not exist, nothing more.

### Checked and not built: a leg from another game, and slips of unrelated legs, on Novig
Max, 12-1: "does adding an independent 3rd leg or even find EV parlays on novig?" No to both, on live quotes at 12:45 UTC.

- **Slips of unrelated legs only** (`unrelated_legs.py`, new): 110 two-leg and 60 three-leg slips, each leg a main line from a different game (book at most 1.5c wide, 20,000+ volume; NBA, NFL, NHL, college, tennis, UFC), each leg at its own book's fair value. None above fair. EV after the fee: median -8.0% on two legs (best -1.4%, worst -18.4%), -11.1% on three (best -5.2%).
- **Where the cost is**: the makers' quote is about fair, a median 0.8% under on two legs and 1.6% on three, and about 1% better than the legs' asks multiplied. The parlay fee, 0.038 × −log₂(quote) of the stake, is then a median 7.8% on two legs and 11.3% on three. A slip of unrelated legs is above fair only where the quote beats fair by the fee, and the best of 170 beat it by 5.4% (two college basketball legs, the thinnest fair values of the lot).
- **The same legs as singles**, each taken at its ask with the new 3% pregame fee and rolled over: median -4.9% for two and -6.8% for three. Cheaper than the parlay.
- **A leg from another game added to Points + Threes** (`third_leg.py`, run again; first run 11-10): Maxey 25+ points + 3+ threes, 144 legs. The added leg is priced a median 2.5% over its fair price (11% to 31% on 11-10), 3.8% when its game is more than two days out, and the longer slip pays a larger fee. Two legs -9.0%; the best three-leg slip -10.5%; none of 144 better than the two legs alone. For a third leg to add EV the makers must give it at about 1.6% under fair at -300 and 3.8% under at even money; the best seen were 2.1% and 1.4% under, both at even money.
- **Limits**: one morning, one base slip, and every fair value is Novig's own book. No leg was checked against Pinnacle.

### Kalshi boards: Novig's prices only from the same game; the CBB build checks itself
- A Kalshi slip's fair values come off Novig where Kalshi's own book is thin, and each site gives a player's soonest game. Near tip-off on a back-to-back those are two games (Novig has closed tonight's and shows tomorrow's; Kalshi still lists tonight's): tomorrow's prices would be tonight's fair values. Novig's ladder is used only when its game starts within 12 hours of Kalshi's (`novig_game`, `scan_kalshi.py`: the NBA and NFL boards, NBA Lines, and a refreshed leg priced off Novig).
- The daily CBB build (`scripts/cbb_line_correlations.py`) leaves the file alone and fails when the new numbers do not look like yesterday's with a day's games added: 2% fewer games, a shape gone, or a shape's r moved by 0.03. Its r's price real slips and nobody watches the run.

### A second reader went over the day's changes: what it found, fixed
An independent read of everything changed on 12-1 (the Bet button's code had only been run against a made-up Kalshi).

- **A position that could not be read passed for "holds nothing"** (`scan_kalshi.py`, `position`). On a slip already held, a failed first read followed by a refused acceptance read the old position as a new bet: "bought", in the log and the ledger, with nothing bought. A read that fails is now its own answer: before anything is sent the bet is refused ("your position could not be read… nothing was sent"), and after an acceptance it is never taken for "bought" or for "nothing bought".
- A 401 / 403 on the acceptance, or on a read after it, lost the outcome (it came back as a plain refusal). It is treated as not known, and the position decides.
- Kalshi's own no to an acceptance (the answer expired or was withdrawn: the commonest miss) read "may or may not have gone in" after nine seconds. It reads "not bet: Kalshi did not take the acceptance" after one look at the position. "May or may not" is kept for no answer and errors.
- A soccer slip could be refused as "started" up to 50 minutes before kickoff (its start is Kalshi's guess): soccer is allowed the 90 minutes that guess is allowed elsewhere.
- **Picking one game for a pass could return nothing** for a team on a back-to-back: every player was read from his sooner game, then left out for not being in the game picked. A picked game's props are read from that game.
- **A failed catalog read mid-pass took every play off the board** for 150 seconds (the rows were sent as misses, which also removes last pass's copy). They are shown on the legs they have, marked rough (~) with the reason. A re-read no longer makes an old quote look new.
- Bet history: a college or soccer bet's "close" was its own fair value back (those boards are not re-read): no close is kept for them. A note on a Kalshi board keeps its combo's ticker, so it settles by Kalshi's result and "Bring in Kalshi's history" does not add the same combo twice. The row kept with a bet is dropped a day after its game. A bet's id from the page can no longer reach the server's own objects.
- The opened row's "Bet on Kalshi at …x" button also sends the price on it. Temporary files from an interrupted write are cleared at start.
- **Checked**: `place()` against a made-up Kalshi through eleven cases (a read that fails first, a refusal on a slip already held, a timeout with and without a fill, a 403 on the acceptance); the ledger cases on a local server.
- **Left**: nothing confirms that Kalshi's game and Novig's are the same game for a player on a back-to-back near tip-off (each site's soonest is used). The new CBB refresh step has no sanity check on what it writes.
### Novig's pregame fee on singles, from 12-1
Max, 12-1 (a Maxey 3+ threes slip showing a $0.42 trading fee on $25, and a Maxey 25+ points + 3+ threes parlay at 2.92x): "I think Novig added fees starting 12/1".

- **What changed at Novig** (docs.novig.com/api/concepts/fees, and `fee.preGame` on every market in the catalog): a pregame single now costs the taker 0.03 × P × (1 − P) a contract; live stays 0.06; makers still pay nothing. It comes out of the order amount, so a single at price P pays 1 / (P × (1 + 0.03 × (1 − P))): about 1.5% of the stake at even money, 2.3% at 20%, 0.6% at 80%.
- **Parlays: no change.** The parlay fee is still 0.038 × −log₂(quote) × stake. Asked just after the slip, Novig quoted the Maxey parlay 3.10x, which is 2.92x after that fee, the slip's number. The boards' Novig prices and EVs are right as they are.
- **Fair values: no change.** The fee is the same at P and 1 − P, so the mid of a book is where it was. Books may get wider, since a taker now needs more to cross; a leg wider than 4c is already not priced from.
- **Taker rebate**, also from 12-1: 5% / 10% / 15% of single fees and 10% / 15% / 20% of parlay fees back in cash a month later, at $100,000 / $1M / $10M of price × (1 − price) × contracts over 30 days, makes and takes both counted. Not counted in any EV here.
- **Change**: `novig.straight_multiplier` (what a single pays at the ask), and the notes in `novig.py`, the `nba-sgp-fv` skill, `nba.html` and `nfl.html` that said pregame markets carry no fee.
- **Checked**: the Maxey single to the cent ($25 at 43.5%: 56.513 contracts, fee $0.4167; the slip showed $56.51 and $0.42).

### Steals, blocks and steals + blocks: correlation data and a board on Novig, Kalshi and Polymarket
Max, 12-1: "Let's add steals/blocks and steals+blocks. Build player correlation data. Novig and Kalshi and poly."

- **Data** (`scripts/nba_fetch_correlations.py`, `public/data/nba_correlations.json`): every game in the log now carries `stl` and `blk`; each player has `stl_mean`, `blk_mean` and 13 new pairs, each with its unweighted, weighted and shrunk r like the points pairs: steals, blocks and steals + blocks (`stk`) with points, rebounds, assists and threes (`stl_pts`, `blk_reb`, `stk_3pm` ...) and `stl_blk`. Shrunk toward rotation players of his minutes (blocks with points or rebounds: minutes and blocks a game). The file goes from 20 MB to 25 MB.
- **What the r's are**: small. League average +0.03 (steals with blocks) to +0.16 (steals + blocks with points); a 21-minute player runs about twice a 34-minute one. Fitted on every other game and checked on the rest (273 rotation players, three seasons), two Overs priced at these r's hit 1.00 to 1.03 times as often as priced (blocks + assists at 2+ blocks: 1.08); unrelated legs would have been 3% to 17% short.
- **With PRA, and three legs for bigs** (Max, the same day: "bigs rebounds/points/blocks would be a good pair", "or blocks + RPA and steals + RPA, since more minutes"). Points + rebounds + assists is the stat that follows his minutes most closely, so it has the highest r's with these: steals + blocks +0.19 on average (+0.27 for a 21-minute player), steals +0.16, blocks +0.10; held out, 1.00 to 1.03 times as often as priced (3+ blocks 1.06). The data file carries `stl_pra`, `blk_pra`, `stk_pra`, and PRA is one of the legs a stock leg is asked with. Big men (`scan.big`: centres, and forwards at 9.5+ rebounds) also get points + rebounds + blocks as three legs, one slip a blocks line (`scan.stock_trios`): on 34 bigs' held-out games all three hit 1.29 to 1.32 times as often as unrelated legs and 0.98 to 1.02 times the three-way joint of the pair r's, which is cut 3% (`STOCK_TRI_FIX`).
- **Fewer combos** (Max, the same morning: "we should cut down on combos somehow"; the Kalshi board ran fifth in the tab's pass and Kalshi refused 35 of its 37 new combos, 429). The three boards now ask at r 0.15 or better, two slips a player: about 45 slips on the 12-1 slate where 0.10 and three made 125, a fifth of the Kalshi NBA tab's 660. A slip under 0.15 has about 6% of lift over unrelated legs. The bigs' three-leg slips are kept.
- **`price.py`**: `stl`, `blk`, `stk` legs (`"blk over 1.5 odds +180 -230"`). Not priced: steals + blocks beside steals or blocks, and any of the three beside a double-double.
- **The boards**, the same slips on each: a player's steals, blocks or steals + blocks Over with his points, rebounds, assists or threes, and steals with blocks, where r is 0.15 or better (`--stock-r`), his two best by lift (`--per`), one slip a pair of stats. A steals or blocks leg is any line with a fair value of 30% to 85%, read off a book on that line and never shifted.
  - Novig: `scan.py --kind stocks`, tab **NBA Stl + Blk** (`nbastk`). Novig's own books on these are 20c to 50c wide (none of 174 inside 4c), so the leg is Kalshi's book on the same line, held inside Novig's bid and ask. Its quote prices the slips; it refuses steals + blocks with steals or blocks.
  - Kalshi: `scan_kalshi.py --league nbastk` (`KXNBASTL`, `KXNBABLK`, `KXNBASTOCK`), a fifth board in the Kalshi NBA tab.
  - Polymarket: `scan_polymarket.py --league nbastk`, a fourth board in the Polymarket NBA tab. It lists no steals + blocks market, and its steals and blocks books are mostly dust orders, so a milestone with no tight book there takes Kalshi's on the same line.
- **Checked**: dry runs on the 12-1 slate list 77 slips on 39 players (Novig; 17 with PRA, 6 of three legs), 124 (Kalshi) and 42 on 25 players (Polymarket); one live Novig pass of the first 41 priced all of them, 2 above fair, and Novig's quote took one PRA slip and one three-leg slip asked by hand; `price.py` by hand; `node --check` on the server and the page's script. **Not checked**: the new tabs in a browser, a Kalshi or Polymarket price (no keys here), a refresh or a Bet on one of these rows.

### Bet history: a Novig or Polymarket NBA bet is graded off the box score
- Novig has no account to read, so its bets were marked Won / Lost by hand. A bet on one NBA player's own props (points, rebounds, assists, threes, their sums, the double-double) is now graded from ESPN's box score once his game is final and four hours past its start: every leg hit is a win, any leg missed a loss (`nvLedgerGrade`, every half hour and on "Read results"). The bet says "graded off the box score", and the Won / Lost / Void buttons still change it.
- Left for the hand, with the reason where there is one: a slip with two players or a game line, a player who did not play (Novig voids the leg and re-prices the slip), a push on a whole-number line, a win with no price kept, NFL and NHL bets.
- "By legs" names a stat one way whichever board the bet came from (pts, 3s, rec yds…): the scanners' rows and Kalshi's history named them differently and made two groups of one slip.
- **Checked**: against ESPN's real box score of 11-30 (Davis 20 / 10 / 7): a winning slip, a losing one, PRA with a double-double, a player who did not play, a two-player slip and a bet with no price, each as described.

### Second pass: fair values mid-pass, the scanner page, the daily refresh
**Fair values (`scan.py`, `novig.py`)**
- An NBA, NFL or NHL pass read every leg's fair value once, at its start, and asked for quotes for up to 50 minutes. A row that comes out above fair more than two minutes in now has its legs read again before it is shown (one catalog pull for all such rows, at most every 150 seconds), and is left out with its reason when a leg has closed or the read fails. Rows carry `fv_at`, when their legs were read. A leg the refresh button does not re-read (modelled from another line, priced off other books, a book gone one-sided) is still not re-read.
- A player's Novig markets were grouped by his name alone. Novig's live catalog on 12-1 had 261 NFL names and 58 NHL names with props open for two or more games: one ladder was made of both games. Only the soonest game's markets are used. Novig's player props carry no player id, so two men of one name in one game still can't be told apart.

**The scanner page (`nba_scan.html`)**
- Kalshi NBA and NFL tabs: a slip with money on it that re-priced under Min EV fell back to its saved copy (the old EV, dimmed, no ↻ or Bet), because the server left it out of the answer. The tab asks for every row while there is money on its boards and filters on the page. The Novig page's All tab can still do it.
- A note made in one scanner tab inside 30 seconds of another tab's poll was overwritten by that tab's older list.
- "Enter Kalshi passcode" is a button on a locked Kalshi page (a triple tap on a phone is not a triple click), and a cancelled Kalshi prompt no longer leaves the lock form on "Checking…".
- With every slip under fair, the empty page says to set Min EV below 0 (it pointed to All combos, which showed the same).
- NHL page: a data file that fails to load says so and retries on a tap. NBA sheet page: server and file text is escaped.

**The daily refresh (`.github/workflows/refresh-data.yml`, `scripts/`)**
- A file whose content did not change is not rewritten for its timestamp alone (`scripts/_write.py`), so a day with nothing new is no commit and no redeploy. The MLB aggregates can still differ by float rounding between machines.
- MLB: the fetch asks only for the days since the last one on file less three, and nothing once the 2026 season is over; it refetched all of it daily. A game of another season is not merged into 2026. A failed fetch no longer stops the NBA, NFL and NHL steps.
- NBA quarters: a failed day no longer reads as a day with no games, and the season is added to, not rebuilt.
- NBA seasons are worked out from the date (three scripts had 2026-27 written in).
- First dunk: no file is written when the rosters can't be read.
- NBA game lines: the 2024 All-Star game was in them (East 392.5 total). Removed and the correlations rebuilt: r's moved by at most 0.015. A game whose odds call failed is asked again for 14 days.
- NHL: Ian Moore (ANA) was two skaters since 11-23, under two ESPN ids. Merged, the correlations rebuilt, and a second id for a man already on the team's list joins him.
- CBB game lines are in the daily refresh (they were not: no 2026-27 game yet). The first run fetches all of November.
- **Not changed**: NBA game dates are still UTC days.

### Bet history: Kalshi's own history brought in; more of the server tidied
- **"Bring in Kalshi's history"** on the Bet history page: every combo the account has had settled, with Kalshi's words for it, its legs, the dollars in (fees with them), the contracts and the result (`scan_kalshi.py --settlements --legs`, `nvLedgerBackfill`). They were bought before bets were kept, so they have no fair value: they count in the results (won–lost, result, profit, by league and by legs), not in the edges, and their time is when they settled. A combo the ledger already has from the Bet button is left alone. Pressing it again only adds what has settled since.
- The page counts a bet with no fair value in the results and the dollars in, and leaves it out of the edges (it was left out of everything).
- The routes that spend the Anthropic key (the sheet readers, the insight) take 40 calls in ten minutes from one address and 400 an hour in all. They take no passcode, as before.
- A wrong Kalshi passcode on a plain Novig board is not counted as a guess (a device holding an old one locked itself out by polling). Open bets prices the notes when the Kalshi passcode has had too many guesses; it refused the lot.
- The account's positions read after a bet is not one that began before it.
- The NBA's own injury report is dropped once it is six hours old and can't be read again (yesterday's Outs hid today's players).
- The response caches keyed by what a caller sends hold their newest 200; they held everything, for good.
- **Checked**: the history against a made-up settlements answer on a local server, and the page in a browser. **Not checked**: Kalshi's real answer (no key here): if its field names differ from the ones read, the page says the history was not read, or shows combos with no legs.

### Bet history: every bet kept, and where the edge was
Max, 12-1: "Can we make it save all the Kalshi and Novig bets and then review them to try to understand edges."

- **Kept** (`server.js`, `bet_ledger.json` beside the boards): every Bet button buy, and every "I bet" note made on a device that holds the Kalshi passcode (the scanner page sends them as they are made; a device with the scanner's passcode alone sends nothing, as before). Each bet keeps its slip as priced: legs, fair value, correlation, price, dollars in. Nothing is ever dropped from it.
- **The close**: in the last quarter hour before a bet's game the slip is priced again as the Open bets page prices (books re-read, no quote asked), and the last answer before the start stands. Boards whose fair values can't be re-read (college, soccer, Polymarket) get none.
- **Results**: a Kalshi bet's from the account's settlements (`scan_kalshi.py --settlements`, new), read every half hour while a bet is waiting and on the page's "Read results". A Novig or Polymarket bet is marked Won / Lost / Void by hand on the page: Novig has no account to read.
- **The page** (`public/bet_review.html`, "Bet history →" on Open bets): edge when bet, edge at the close, share that beat the close, result, and result against what the fair values expected (in standard deviations), then the same cut by book, league, board, legs (pts · reb, 3s · PRA…), edge when bet, price, correlation, how long before the game, and overs / unders. A sentence says how much of the edge was still there at the close.
- **Checked**: a local server with 70 made-up bets, in a browser at phone and desktop width; a note made on the scanner page reaches the ledger; the grading buttons. **Not checked**: a real settlement read (no Kalshi key here), and a real close.

### The server had no volume: its saved state was lost on every push
- Railway showed no volume on the service, so `/data/nba` was the container's own disk: the boards, the Kalshi bet log, the Bet button's off switch (`kalshi_bet_state.json`), the combos already made (`kalshi_combos.json`, against Kalshi's weekly limit) and the alerts already sent all started empty after each deploy. A 1 GB volume is now mounted at `/data` (Railway, 12-1).
- The server says at start where its state is and whether that outlives a redeploy; the Bet history page says so in red when it does not. State files are written beside themselves and renamed into place.

### Kalshi cards: "over" his QK only past 15%
Max, 12-1, two screenshots: Allen "$157 in of QK $186 · $29 to go", Bet $29 pressed, then "$186 in · $13 over his QK $173". "I bet suggested and then it says over?"

- The bet moved Kalshi's price a tick (4.14x to 4.11x) and the QK $ follows the price. Inside 15% the header now reads "his QK $ is on" (`QK_OVER`, `nba_scan.html`).

### A review of the whole thing (five readers), and what was fixed
**The Bet button and Kalshi (`scan_kalshi.py`, `server.js`, `nba_scan.html`)**
- A second bet on a slip already held reported the whole position's dollars as its cost (Kuminga, 12-1: $33 staked, cost $110.25).
- The acceptance of a quote is sent once. It was retried on a timeout, and an acceptance that had landed then read as "did not take the acceptance" with nothing bought. Any answer short of a clear yes now reads the position first, and says "may or may not have gone in" where it cannot tell.
- The Bet button sends the price and stake that were on the button when pressed. A poll or a rescan could re-price the row under a focused stake box, and the server's "no more than 1% worse" was then measured from a price never shown.
- Not bet, and not refreshed, more than ten minutes past a game's start. A college or soccer slip is not bet on fair values read more than 20 minutes ago (they are another book's, and the Bet button does not read them again): press Fetch.
- A leg's fair value held from an earlier read ran out after 20 minutes only if the row was never refreshed: each refresh renewed it. It is now timed from when the leg was really read.
- A quote a maker withdrew between two reads could be shown as the price, or accepted (and refused). The best answer is taken from the latest read.
- A player with props open for two games (a back-to-back) had both games' markets in one list: only the sooner game's are used (Kalshi and Polymarket).
- A three-leg Ladder bet could fail with `KeyError: 'rs'`.
- A refusal ("not bet: Kalshi now pays…", "no maker answered") answers 409 and is written to the log with its reason. It was a 502, the same as Railway's own when the server is down, and left no trace: about a third of Bet presses in the logs.
- A failed or restarting server reads "may or may not have gone in" on the page, not "not placed (502)".

**Fair values (`scan.py`, `price.py`, `sgp.py`, `pinnacle.py`, `scan_dk.py`)**
- A refresh of an NFL stack-with-a-line slip dropped the 0.95 its pass prices it with: every refreshed one read about 5 points of EV too good.
- A refresh lost the rule that holds a thin Kalshi book inside Novig's bid and ask (Novig 25 / 31, Kalshi 38 / 41 with 7 contracts: 31.0% on the pass, 39.4% on a refresh). The Stirtz case, on every refresh.
- A refresh left a forced Points + Threes row's joint as it was when its legs moved.
- NBA three-leg slips on the Novig board were priced without the 0.96 and the pair cap the Kalshi and Polymarket boards use for the same slip, so the same slip read 4% better on Novig. Now the same (lower) fair chance. The 0.96 was measured on trios with points for 19+ scorers and is now on every NBA trio.
- One bad row could end a pass: an impossible set of three r's, a joint of exactly 0 or 1, a market with no strike, a player with no rows. Each is skipped.
- Start times were an hour out on a machine in a daylight-saving zone (not on Railway, which is on UTC).
- `price.py --payout 150x` is 150x; it was read as +150.

**The server (`server.js`, `novigAlerts.js`)**
- Two helpers (`dkCall`, `nbaRunPython`) could take the whole server down: a Python helper that died before reading its input was an unhandled error.
- Open bets: with the scanner's passcode alone, a note naming a Kalshi board and key got that board's row back. It needs the Kalshi passcode, as everywhere else.
- "Stop X and fetch" starts its pass in the same request, and the answer that starts a pass says it is scanning.
- A Fetch pressed inside a minute of a board's last pass (which the server does not take) was carried to the next tab opened and started a pass there.
- An auto NFL pass removed the later games' rows a manual Fetch had priced.
- A Discord push that failed made the next automatic alert be skipped.
- Open bets: a Polymarket note is tagged Polymarket, not Novig.

**Polymarket (`scan_polymarket.py`)**
- One unreadable game ended the whole pass; a malformed Novig answer could too. Dust orders still set the bounds a held leg was kept inside (the Simons case of this morning, on a refresh).

**Data refresh**
- `scripts/nba_first_dunk.py` did not parse on the refresh's Python (3.11: a 3.12-only f-string), behind a step that carries on past a failure: the first-dunk data has stood still since 11-17. Fixed, and the workflow now stops on any script that does not parse.
- Tennis sheet runs ended in a ReferenceError (`tennisEvTab.js`).

**Found and not changed** (each needs a decision or more than a small edit):
- A second Railway project, "appealing-reverence", also deploys this repo on every push, with no domain, no scanner passcode and alerts on dry run. It does nothing and is billed.
- An NFL pass reads every leg's fair value once at its start and asks for quotes for up to 50 minutes: a line that moves mid-pass shows an edge that is not there until the row is refreshed.
- Novig's markets are grouped by a player's name alone (two NHL players named Elias Pettersson; a back-to-back).
- NBA game dates in the data files are UTC days, so most games are dated the day after they were played (257 player-dates hold two games).
- The MLB refresh refetches the whole 2026 season daily and has "2026" written into it; three NBA scripts have the 2026-27 season written in and will go stale in October 2027.
- Every refresh commits, so every day redeploys: the timestamps change when nothing else does.
- CBB game lines, soccer corners and the tennis check are not in the daily refresh at all (CBB: no 2026-27 game yet). `public/data/nba_teammates.json` (3.6 MB) is read by nothing.
- NHL: Ian Moore (ANA) is two players in the game logs since 11-23.
- The OCR, DraftKings-cookie and correlation-upload routes take no passcode (the OCR ones spend the Anthropic key).

### Kalshi slips: one link, the combo's own address
Max, 12-1: "Let's change how we do kalshi links for phone. Best is I think keep combo builder. Then people can build."

- A Kalshi slip's link on a phone is the combo's address (`kalshi.com/combos?marketTicker=<ticker>`), which the Kalshi app opens on its combo builder, empty, for the legs to be added there. It was the game's page. A computer's browser opens the same address with the legs on it, as before.
- Discord message (`novigAlerts.js`): the heading and one line, "Open the combo on Kalshi ↗", both that address. The two links of 11-30 ("Open in the Kalshi app" to the game, "built bet in a browser" by `/k/`) are gone. A row with no combo ticker keeps the game's page on its heading, with no line.
- Page (`nba_scan.html`): a Kalshi price link is the combo's address on a phone as on a computer.
- `/k/<ticker>` stays on the server for the messages already sent.
- **Checked**: the alerts check (`node scripts/novig_alerts_check.js`); `node --check server.js`. **Not checked**: on a phone.

### Novig and Kalshi cards: a Min EV under zero lists slips under fair
Max, 12-01, CBB on All combos with Min EV -10: the top line read "278 at -10% or better of 379 priced" over a single card, the one slip above fair. "Why is just one play showing."

- The card pages hid every slip under fair that had no money on it, whatever Min EV said (11-28: no need to show negatives). The count in the top line did follow Min EV, so the two disagreed.
- Now (`public/nba_scan.html`): a slip under fair is listed when Min EV is set under zero and the slip is at Min EV or better. At Min EV 0 or above nothing changes: no negatives, on Plays or All combos.

### Polymarket: a leg is not priced off dust orders
Max, 12-1: Simons 4+ assists · 15+ PRA showed +74.1%, the assists leg at +102 with the books at +420 to +480.

- Polymarket's listed best bid and ask count orders of a hundredth of a share. They sit a cent apart on markets no one quotes: Simons 4+ assists was 0.02 shares at 49 / 50, the real orders 1 bid and 50 offered. The scanner read that as a 1c book.
- `scan_polymarket.py` now reads each tight-looking market's order book and leaves out orders under 10 shares (`book`, `DUST`), on a pass, on a row's refresh and in the college check. On tonight's NBA board, 284 of 1,016 prop markets looked tight on the listing; 62 are.

### Polymarket: NFL and CBB tabs; the top tabs run Novig, Kalshi, Polymarket
Max, 12-1: "Add NFL and cbb to Polymarket. Also, order the tabs novig, kalshi, then poly."

- **Polymarket NFL** (three boards, one Fetch, as the Kalshi NFL tab): one team's props and stacks, a prop with a game line, three legs. **Polymarket CBB**: a game's spread with its total. Both are the Kalshi boards' own slips (`scan_kalshi.nfl_candidates`, `nflline_candidates`, `nfltri_candidates`, `cbb_candidates`), built from Polymarket's markets. Each slip shows Polymarket's price after its fee and Novig's for the same legs; nothing is bought from the page.
- How (`scan_polymarket.py`): Polymarket's markets are put in the shape the Kalshi boards read Kalshi's in (`poly_props` for NFL props, `nfl_line_rows`, `cbb_rows`). For that the two reads of Kalshi's game lines became functions of their own in `scan_kalshi.py` (`nfl_game_rows`, `cbb_games`); the Kalshi boards build the same slips as before.
- The other side of a market: Polymarket has no "No" to buy. An Under, "no touchdown" and the other team covering are sell legs in the combo (`SIDE_SELL`). It lists one market a spread ("KC +3.5"), so "LAR -3.5" is a sell of it, and one market for the winner.
- Fair values: an NFL leg off the tighter of Novig's book and Polymarket's own, as on the NBA boards; a college leg off Novig's book on the same line, its game matched to Novig's by `cbb_pairs`, and every college leg checked against Polymarket's own book before a price is asked (`poly_check`, the Kalshi boards' `kalshi_check`).
- Limits: 120 slips a board a Fetch (80 on NFL 3-Leg), college games starting in the next 36 hours, NFL games in the next 8 days. Polymarket allows 3,000 new combos a week.
- ↻ on an NFL slip re-reads a leg priced off Polymarket's own book; a leg priced off Novig keeps its fair value from the Fetch, held inside Polymarket's bid and ask. A college slip's legs keep Novig's values.
- Top tabs (`public/index.html`): NOVIG SCAN, LADDER SCAN, KALSHI SCAN, POLYMARKET. Polymarket was before Kalshi.
- **Checked**: against Polymarket's live markets (12-1, the Thursday NFL game and 37 college games), all 192 slips built had every leg on the right market and side: each leg's fair value sat inside that market's own bid and ask for the side taken. Local server with made-up Polymarket answers, in a browser at phone and desktop width: both tabs fetch, list and refresh slips, and the top tabs are in the new order.
- **Not checked**: a real Polymarket quote. There is no Polymarket key where this was written, so no combo with a sell leg has been sent to Polymarket. If it refuses one, the slip shows "the combo was not created" with Polymarket's reason in the line at the top.

## 2026-11-30 session

### Kalshi slips: the built bet in a phone's browser
Max, 11-30, three taps on his phone. The game's page opened the game in the Kalshi app ("Link still doesn't work": no bet built). The combo's address opened the app on an empty builder, with no first-time sheet in the way. The combo's own market page opened a list of the legs' Yes / No variants with no prices. So the app opens no link on a built, priced bet. Asked whether to try the built bet in the phone's browser: "Yeah. Try that."

- `GET /k/<combo ticker>` (`server.js`): sends the browser on to `kalshi.com/combos?marketTicker=<ticker>`. A kalshi.com link tapped on a phone is handed to the Kalshi app; a link to this app's own address is not, and the redirect happens inside the browser, so the phone stays in its browser, where Kalshi's website builds the combo as it does on a computer. No passcode: it only redirects.
- Discord message (`novigAlerts.js`): the second link reads "built bet in a browser ↗" and goes by `/k/` where the server knows its own address (`PUBLIC_URL`, or Railway's domain), straight to kalshi.com otherwise. It serves a computer too. The heading and "Open in the Kalshi app ↗" still open the game in the app.
- Not known yet: whether a phone does stay in its browser, and whether Kalshi's website builds the combo at a phone's width. Each person has to be logged in to Kalshi in that browser. Max is to try it.

### Kalshi slips: a phone link and a computer link
Max, 11-30, two screenshots: a Kalshi slip's Discord message tapped on his phone opened the Kalshi app on an empty combo builder ("Pick 2 markets"). "Kalshi links don't work." Then: "Make a pc and phone link."

- Why: the combo's own address (`kalshi.com/combos?marketTicker=...`) builds the combo in a computer's browser, as he saw earlier, but the phone's app opens it on an empty builder.
- Discord message (`novigAlerts.js`): a Kalshi slip has two links, as a Novig slip has. The heading and "Open in the Kalshi app ↗" are the phone's: the game's page, which the app opens on that game for the combo to be built there. "on a computer ↗" is the built combo. A row with no combo ticker has the heading alone.
- Page (`nba_scan.html`): a Kalshi price link opens the built combo on a computer and the game on a phone.
- Not tried on a phone from here: whether the app can be made to open a built combo at all (a second tap once its first-time "How combos work" sheet is closed, or the address in the phone's browser) is not known.

### Discord message: the QK stops at 1 unit
Max, 11-30: "For QK, max it off at 1 unit. Don't say max. Just stop at 1 unit."

- The message's QK line never reads more than 1.00u (`novigAlerts.js`, `ALERT_QK_CAP`): a slip whose quarter Kelly is 1.48u reads "🎯 QK 1.00u", with nothing to say it was held there. Under 1 unit it reads as before.
- The Discord message only. The page's QK $, its Bet button and the cards' ranking are the slip's own quarter Kelly, as they were.

### Discord: nothing is sent by itself any more
Max, 11-30: "Don't make them auto send anymore."

- The automatic alerts are off (`novigAlerts.js`): a pass or a refresh no longer posts a slip that clears its EV bar, and a message already sent is no longer edited when its price moves up. The only messages are the ones the Discord button on a slip sends.
- Off whatever the server's settings say today: sending by itself now also needs `ALERTS_AUTO=1`, which is not set. `ALERTS_ENABLED` alone no longer sends anything. Setting `ALERTS_AUTO=1` on the server brings the automatic alerts back as they were.
- The button, the message's layout and the webhook are unchanged.

### Kalshi NBA: one price for a player's double-double, in every row of his
Max, 11-30, a screenshot of Diabate's card with two things circled: "10+ points · 10+ rebounds" at fair +177 and, on another row, his double-double leg at +190. (Earlier the same day on Kessler's, +151 beside +161: "10+ and 10+ should not have different FV than DD", then "small gap is fine". It came up again.)

- Why they differed: for a man who never has 10 assists the two are one event, read off two places. The plain slip came from his 10+ points and 10+ rebounds lines and their r; the double-double from its own market. The lines said 36.1%, the market 34.4%.
- Now (`price.dd_reconcile`): one chance of his double-double, the lower of the two readings, and every slip of his is priced off it.
  - The market is the lower: his 10+ chances are moved down, one step each on the normal scale, until they make the market's double-double. Any slip of his with a 10+ leg uses the moved chance, the plain ones too ("10+ points · 12+ rebounds"). The leg is still shown at its own book's fair value; the open row says the 10+ lines are held to the market.
  - The 10+ lines are the lower: the double-double is priced at what they make, under its own market, and the row says so.
- Dry run: Diabate's "10+ points · 10+ rebounds", "10+ points · double-double" and "10+ rebounds · double-double" all +191 (+190 for the last, the assists route); his "10+ points · 12+ rebounds" and "12+ rebounds · double-double" both +285. Kessler's three at +168.
- A refresh keeps it: a double-double row re-reads its market and the 10+ lines and reconciles again (`dd_again`); a plain row with a 10+ leg does the same (`held_again`, from what the row keeps in `dd_ref`). Checked through `--review`: Diabate's and Kessler's rows came back within a point of each other.
- What it costs: fair values go down, never up, on the side that was higher. Diabate's "10+ points · 10+ rebounds" at 2.96x reads about +2% where it read +7.0%.
- Rows priced before this change are reconciled on their next refresh or Fetch.

### A Kalshi slip's link opens the combo, not the game
Max, 11-30: "why does the link not build a kalshi play", then "try again."

- Why it didn't: the link was the game's page on Kalshi, the only address the code knew. A combo is a market of its own on Kalshi, made when the scanner asks for its price, and its ticker was never kept.
- The address: `kalshi.com/combos?marketTicker=<the combo's ticker>`, the form Kalshi's own app shares a combo with (one such link is indexed, with a ticker of the same shape as ours).
- Now: `scan_kalshi.ask` keeps the ticker on the row (`combo`); the page's Kalshi price link (`nba_scan.html`, `nvLink`) and the Discord message's heading (`novigAlerts.js`) open that combo. A row priced before this, or with no ticker, still opens the game's page.
- Checked by Max (Kalshi's site turns this container's browser away): `https://kalshi.com/combos?marketTicker=KXMVECROSSCATEGORY-S2026JY22XAAHEIHJYPEY-UMGROFVNR` opened the combo with its three legs on it (no Bey 25+, yes Williamson 10+, yes Acuff 15+) and a Buy Combo button. "That worked."

### Discord message: "Bet down to" is 10% under the price
Max, 11-30, on the line below: "instead of 5% EV, do like a 10% drop or something."

- "Bet down to" is now the price 10% under the one the message was sent at (`novigAlerts.js`, `ALERT_BET_DOWN_DROP`): 5.00x reads "Bet down to 4.50x".
- Never a price that leaves less than 5% of EV at the message's fair value (`ALERT_BET_DOWN_EV`; Max, the same day: "add a 5% guard"; it was 3 for an hour): 10% off a slip sent at +8% is under fair. So a slip sent under about +16.7% reads the 5% price, a slip sent over it the 10% drop. Young's 5.34x at +14.4%: 4.91x.
- No such line on a slip already at or under that price.

### Discord message: a Kalshi slip's heading is its link
Max, 11-30: "remove the 'open game on kalshi'. just make that the link to the bet."

- The "Open the game on Kalshi ↗" line is gone from a Kalshi slip's message (`novigAlerts.js`). Its heading is the link, as it already was: it opens the game's page on Kalshi, where the combo is built (Kalshi has no address that opens a combo with its legs filled in).
- A Novig slip keeps its link line: its heading is the phone's link to the app, a dead page on a computer, so the line carries the computer's link beside it.

### Discord message: "Bet down to"
Max, 11-30, a screenshot of the channel the plays are forwarded to: "Would it be too much work for us to include like 'bet down to __' in the post · might be helpful since it moves slightly sometimes."

- A line under the price (`novigAlerts.js`): "⬇️ Bet down to 4.91x (+391)". It is the lowest price that still leaves 5% of EV at the message's fair value (fair payout x 1.05, rounded up to the cent), so a price that has slipped a little is still a bet and one near the fair line is not.
- 5% is `ALERT_BET_DOWN_EV` on the server (0 takes the line off). It is the lower of the two bars a slip needs to be sent at all.
- No such line on a slip that is not above that price now (a slip pushed by hand at +4%).
- On the button's messages and the automatic alerts alike.

### A Discord button on every slip, and a simpler Discord message with no stake
Max, 11-30: "Can I have a button on novig and Kalshi for a 'push to discord button'?? And remove the suggested $$. Also, can you make it like 4 emojis. Make it simpler. I'll mock something up."

- **Button** (`nba_scan.html`): a small "Discord" pill beside the refresh button on every slip, on the Novig, Ladder and Kalshi pages. It posts that slip, as the board has it now, to the alerts' channel. Nothing is priced again and nothing is bet. The pill reads "sent ✓" for a few seconds, or says why not; pressing it again posts again.
- **Route** (`server.js`, `POST /api/nba/novig-push`): behind the scanner's passcode, and the Kalshi passcode too for a Kalshi or Ladder slip. It works whether or not alerts are on and whatever the slip's EV; the automatic alerts' once-a-slip rule is left as it was.
- **Message** (`novigAlerts.js`), for the button and the automatic alerts alike: the heading as before (who and what, the price, the EV: the line a phone's notification shows), then five lines, one emoji each:
  - 🏀 the game and its start (🏈 ⚽ 🏒 by sport; the team where the game's name is not known, as on a Kalshi slip)
  - 💰 the book's price, "Kalshi 5.34x (+434)"
  - ⚖️ the fair value
  - 📈 the EV
  - 🎯 the quarter-Kelly stake in units, "QK 0.83u", on a line of its own (Max, the same day, on the first cut: "That looks good. Show QK as well. But don't show $$", then "Make the QK on a separate line as well"); no such line on a slip at or under fair
  - then the link: the Novig app and a computer for a Novig slip, the game's page on Kalshi for a Kalshi slip.
- **Full names in the heading** (Max, the same day: "Add first names"): "Trae Young: 15+ points, double-double", where it was "Young: ...". A two-player slip names both in full: "Luka Doncic 35+ points, Austin Reaves 20+ points".
- **Gone from the message:** the stake in dollars, each leg's fair value, when the quote expires, the tab's name, the footer.
- First cut of the layout: Max is sending a mock-up, and it will be matched to that.
- Checked against a stand-in webhook (`scripts/novig_alerts_check.js`, and the server run locally with the page open in a browser: the pill posts a Novig slip and a Kalshi slip, a Kalshi slip without the Kalshi passcode is refused). Not posted to the real channel: there is no webhook here.

### Kalshi NBA cards: one slip a bet
Max, 11-30, a screenshot of Young's card: "15+ points · double-double" (5.34x, +14.4%) over "15+ points · 8+ assists · double-double" (5.28x, +13.1%), both fair +367. "So clearly the top play is better. Why show both."

- Why both were there: his double-double is 10+ assists already, so the 8+ assists leg adds nothing and the two slips are one bet, asked twice and listed twice.
- Scanner (`scan_kalshi.same_bet`): every slip made of a player's points, rebounds and assists Overs, with or without his double-double, is marked with what it comes to once a leg that adds nothing is taken off (the slip is as likely without it, within 1.5%). Two of the three at 10+ count as carrying the double-double. So these are marked as one bet: Young's two above; Kessler's "2+ assists · double-double", "10+ points · 2+ assists · double-double" and "10+ rebounds · 2+ assists · double-double"; his "10+ points · 12+ rebounds" and "12+ rebounds · double-double"; his "10+ points · 10+ rebounds", "10+ points · double-double" and "10+ rebounds · double-double".
- Page (`nba_scan.html`): a card lists one slip a bet, the one that pays most; it reads "best of 3 ways to write it", and its open row names the others and their prices. A slip with money on it is always listed.
- Both are still asked: either can be the one a maker pays more for (Kessler's three-leg version paid 5.62x against 5.59x earlier today).
- Rows priced before this change carry no mark: the cards thin out on the next Fetch.
- Slips with a threes or combined-stat leg are not compared (their chances are not exact), so two of those are never folded into one.

### Kalshi NBA double-doubles: a three-leg slip no longer priced 4% under the same bet in two legs
Max, 11-30, a screenshot: "2+ assists · double-double" fair +353 beside "10+ points · 2+ assists · double-double" fair +372. "Seems like top and 3rd should have same FV. Or very close."

- Why they differed: for a man whose double-doubles are all points and rebounds the 10+ points leg adds nothing, so the two are one bet. The three-leg slip carried a x0.96 (the stat triples' correction) and the two-leg one did not.
- Now (`price.dd_three`): a double-double with two of points, rebounds and assists carries no cut for being three legs. Kessler's two came out at +362 and +362, Diabate's at +282 and +282.
- Held-out games, three legs with two parts, no cut: 0.97 to 0.98 of the real rate (0.94 to 0.96 with it), so still on the short side.
- Three legs with a threes leg are unchanged (the fitted r's three-way joint, x0.92).

### Kalshi NBA double-doubles: threes legs priced as the bet they are, combined-stat legs at the lower of two prices
After the Diabate rows above: the same question asked of the double-double legs still on its own fitted r.

- **Threes** (`price.dd_two`, `dd_exact`): a double-double with a threes leg is now priced as what it is too, the three parts' joint with the threes leg on the stats' own r's. Held-out games: the fitted r gave 1.03 / 1.05 / 1.03 / 0.97 of the real rate at a player's 25th / median / 75th / 90th percentile threes line, this 1.00 / 0.99 / 0.98 / 0.97, with a smaller miss a player.
- **PRA, pts + reb, pts + ast, reb + ast:** the fitted r, or the slip priced as what it is where that is lower. On average the fitted r is the better of the two there (1.00 to 1.03 against 0.88 to 0.98), but it is the one that can run high on a player, and the board shows the slips where a fair value is most off. The lower one cannot say more than the same legs' pair slips on the board. It costs about 5% of fair value on average. Diabate "25+ PRA · double-double": fair +204 became +231, so its +13.9% at 3.47x is about +5%.
- The row says which price it took ("held to 30.2%, the slip priced as what it is ...").
- Three legs with a threes leg are still the fitted r's three-way joint (x0.92), never above any pair of the legs, whose prices are the ones above.
- So the double-double's own r now prices only: a combined-stat leg where it is the lower price, three legs with a threes leg, and in `price.py` a game-score leg or a No.
- Check, every slip as it prices now (`scripts/nba_dd_research.py`, held-out games): points, rebounds, assists and threes legs 0.97 to 1.00 of the real rate at every line, 10+ of a part 0.95 to 0.97, three legs 0.94 to 1.00, combined stats 0.95 to 0.98 to a player's median line and 0.83 to 0.93 beyond his 75th. All on the short side: a fair value a little long, never an edge that is not there.

### Kalshi NBA double-doubles: a double-double with a points, rebounds or assists leg is priced as the bet it is
Max, 11-30, a screenshot of Diabate on the Kalshi NBA tab: "12+ rebounds · double-double" fair +210 (+20.7%) beside "10+ points · 12+ rebounds" fair +256 (+5.9%). "They should NOT have different FVs."

- Why they differed: the two are the same bet for a man who never has 10 assists, but one was priced from the double-double's own fitted r with rebounds (0.91) and the other from points and rebounds' r (0.42). The +20.7% was not there.
- Now (`price.dd_exact`): where every other leg is points, rebounds or assists, the slip is a statement about those three stats alone (that leg with 10+ points, or with 10+ of the third), and is priced as that on the stats' own r's and the 10+ lines' books, as the board's plain slips are. The double-double's fitted r has no say there. Diabate's two rows are both +256; Kessler's "15+ points · double-double" and "15+ points · 10+ rebounds" both +360.
- Still never more than the double-double's own price: where its market sits under what the two 10+ lines imply, the double-double row is the lower of the two (Diabate "10+ points · double-double" +174 against "10+ points · 10+ rebounds" +169).
- Three legs the same way where both other legs are parts, with the stat triples' own x0.96.
- A refresh always rebuilds a double-double row, and reads the 10+ lines' books again. Rows already on the board are repriced by this rule on their next refresh or pass.
- Threes and combined-stat legs (25+ PRA with a double-double) are still on the double-double's own r: see the next entry.

### Kalshi NBA double-doubles: the double-double leg is asked from 15%, not 30%
Max, 11-30, on "the double-double leg must be 30% or better": "must be 30% or better??"

- Why it was 30%: the boards' rule for every leg (11-18), which the server also hides rows by. That rule is for a leg stranded on a Kalshi milestone well over a player's line. A double-double is one market with no line, and its r's were checked on players down to one double-double in 20 games.
- Now: the double-double leg has its own floor, `--dd-min` 0.15 (`scan_kalshi.py`; `server.js` `nvLong` shows a row by the same floor). The leg beside it keeps the 30%.
- Today's slate: 99 two-leg slips on 16 players (61 on 10 at 30%), 59 three-leg slips. Doncic, Tatum, Young, Castle and Flagg no longer depend on a point of price.

### Kalshi NBA: double-doubles, with every leg they pair with
Max, 11-30, after Novig's quote refused every double-double slip: "They work for Kalshi." "Will need a lot of logic for all combos for Kalshi. Build it."

- **Kalshi NBA tab** (`scan_kalshi.py`, slips "D"): for every player whose double-double (Kalshi's `KXNBA2D`) is 30% or better, the double-double with each of his other legs, both Yes: points, rebounds, assists and threes on both milestones beside his main line, PRA / pts + reb / pts + ast / reb + ast on one. Up to 12 a player, 42 to 61 on today's slate as the books moved. Own allowance (`--dd-max` 200), going round the players. A **Double-doubles** filter on the tab.
- **Kalshi NBA 3-Leg tab** (slips "D3"): the double-double with two of points, rebounds, assists and threes. 25 to 38 on today's slate.
- **Fair value:** the double-double leg is the tighter of Novig's double-double book and Kalshi's. Its r with each other leg is its own (`dd.py`, now fitted for the combined stats too), read at that leg's line.
- **The logic** (`price.dd_forced`, `dd_two`, `dd_three`):
  - 20+ PRA or less with a double-double is one leg (a double-double is 20+ PRA already); the same for 10+ or less of two parts added. Not asked.
  - Two legs that are a double-double by themselves (12+ points, 10+ rebounds): not asked as three legs.
  - 10+ rebounds with a double-double is at least 10+ rebounds with 10+ points: a floor under the fitted r's answer, with a third leg too.
  - Never more than a leg, or a pair of legs, by itself. Three legs taken x0.95 (x0.92 with a threes leg), measured.
- **Check** (`scripts/nba_dd_research.py`, held-out games): two legs within 6% of the real rate at every line, to a player's 90th percentile, on points, rebounds, assists, threes and the combined stats. The logic is most of it at 10+ lines: 10+ rebounds was 0.86 of the real rate on the fitted r alone, 0.97 with the floor; 10+ assists 0.81 and 0.97. Three legs 1.04 to 1.11 before the correction, 1.01 after.
- **Refresh, Bet, Open bets:** a double-double row is rebuilt from the legs' prices as they are then, by the same rules. A held double-double leg reads "double-double" on the page.
- Not built: triple-doubles, a double-double with a game line, No on a double-double.
- Not checked against Kalshi itself: there is no key here, so no combo was created and no maker asked. The boards were run with `--dry`, and rows through `--review` (Kalshi's public books).

### NBA SGP pricer: a double-double leg, with its own correlation
Max, 11-30, a Novig slip: Doncic double-double + 35+ points at 6.09x. "Let's add double doubles to the tool." Then: use the double-double line or 10+ assists or 10+ rebounds? And: "Do its own correlation. No short cuts."

- **Leg** (`price.py`): `"dd yes novig"`, `"dd no novig"`, or with odds by hand. Its fair value is Novig's own double-double market (`novig.py` reads `DOUBLE_DOUBLE`; `novig.py "Luka Doncic" dd`). The same thing built from his 10+ lines is printed beside it and stands in when that book is wide. Doncic that morning: market 31.0 / 34.5, built 31.3%.
- **Correlation** (`dd.py`, new): the double-double's own r with each stat, a tetrachoric r fitted by maximum likelihood on his game log at the leg's own line, each season with its own rates, shrunk toward players who get their double-doubles the same way. It is fitted at four lines and read off between them, because one r for every line overpriced high points lines (7 to 15% on held-out games).
- **Check** (`scripts/nba_dd_research.py`, new): r's fitted on every other game, the rest priced. Right within 3% up to a player's 75th percentile line on points, rebounds, assists and threes; 5 to 12% short at his 90th. Pricing the double-double as two of its three parts, with no r of its own, misses one player's rate by less (1.1 to 1.9 points against 1.9 to 2.6) and holds at every line; its own r is what was asked for and is what prices.
- **Scanner** (`scan.py --ddm`): the double-double + points main line slip is built, but Novig's keyless quote refuses every slip with a double-double in it (400 Invalid parlay combination, seven tried), so it is off by default and nothing on the page changes. `--payout novig` stops the same way: the payout is read off the slip.
- Two legs that are a double-double by themselves (12+ points with 10+ rebounds) price as those legs alone.

### Kalshi bet button: an accepted price the maker never confirmed is not a bet
Max, 11-30, after the 409 below: "I just checked Kalshi and I have no open Luka bets." The board had both Doncic slips at "✓ $100 in".

- Why: accepting a maker's answer is not a trade; the maker has the last look. With no confirmation nothing was bought, but the button reported "Accepted at 9.90x, but no position showed", the page saved the $100 as a bet, and the request was left open on Kalshi, which is what refused the next press with 409 already_exists.
- Now (`scan_kalshi.py`, `place`): when no position shows after an acceptance, Kalshi is asked for the answer's status. Unless it is `executed`, the request is withdrawn, the position read once more, and the press reported as "not bet: the maker did not confirm". Nothing is saved on the page.
- The position is compared with what was held before the press, so a bet added to a slip already held is judged on its own; the contracts reported are this bet's.
- Page (`nba_scan.html`, `noPos`): a note of a bet on a Kalshi board is not counted once the account has been read and holds no such position, five minutes after it was saved, as the Open bets page already did. The two $100 Doncic notes stop counting on the next read of the account.
- Checked against a stand-in for Kalshi's answers (confirmed, not confirmed, each with and without an earlier position, and executed with no position read), not the real account (no key here).

### Kalshi bet button: a leftover request for quote no longer blocks the bet
Max, 11-30, a screenshot of the Kalshi scan: Doncic "35+ points · 6+ rebounds · 8+ assists", "Bet $29" answered "request for quote refused: 409 already_exists", five minutes after the last rescan.

- Why: Kalshi allows the account one open request for quote a market. An earlier request on the combo was still open (its delete never ran or did not take), so every new one was refused.
- Now (`scan_kalshi.py`, `open_rfq`): on that 409 the account's own open requests on the combo are listed (`GET /communications/rfqs`, `user_filter=self`), withdrawn, and the request made once more. The bet withdraws any of them; a scan only those over a minute old, so it cannot withdraw the one a bet is waiting on.
- Checked against a stand-in for Kalshi's answers, not the real account (no key here).

## 2026-11-29 session

### Open bets: a college or soccer Kalshi bet is held to Kalshi's own book, and a too-good fair value is not counted
Max, 11-29, a screenshot of the Open bets tab: "USF @ SLU · USF +6.5 · Over 165.5", $196.60 in, pays $3,048.94, fair +228, shown as +$732.95 expected. "This is an error."

- Why: that is the 11-29 mismatched bet ("USF +6.5" at 56% put on a Kalshi market trading 1 to 15 cents). College and soccer slips are priced off Novig or Pinnacle, so the page did not read them again and showed the row's fair value as last priced, on a market it never belonged to.
- Now (`scan_kalshi.py`, `outside_fair`, from `--review`): every leg of a college or soccer Kalshi bet is read off Kalshi's own book on the market held. A settled leg is 1 or 0. A fair value within 10 cents of Kalshi's bid and ask stands, held inside them. One outside is not that market's: the leg is priced off Kalshi's own book, the joint rebuilt at the row's r, and the card says in red which leg, what it was priced at and what the market held trades at. With no two-sided book the bet is not priced.
- Max, after the first fix: "This is the wrong game. It was an error in the board." So one leg on another market means the whole slip is on the wrong game: every leg is then priced off Kalshi's own book (the other leg's fair value was the wrong game's too, however near it happened to sit), and the card no longer carries the board's name for the bet. It is headed "Not the board's game", says what the board called it, and lists each leg in Kalshi's own words for the market held.
- And on every bet (`server.js`): at a fair value that would put the bet more than 100% above fair, it is not counted in the expected profit and says why. The scanner's own rule for a slip (`too_good`): a price over twice the fair payout means the fair value is wrong.
- A bet whose fair value was not its market's has no "expected when bet" figure, and its "fair when bet" is marked wrong.
- Small: a card no longer shows "CBB · CBB".
- Checked on live Kalshi college markets: a row at the books' mids stood; a row with a leg claimed at 56% on a market trading 3 to 8 cents was re-priced to 3.9% and read -$183.84 where it had read +$732.95. Not run on the real account.

### Open bets: every open bet at today's lines, and the expected profit
Max, 11-29: can we add a dashboard that reviews all open bets vs current lines and gives an expected profit. Then: the new price of the SGP doesn't matter, just the individual lines and correlation, the new FV.

- New page `public/open_bets.html`, linked from the scanner's bar ("Open bets →"). Four totals (expected profit at today's lines, expected when the bets were made with what the lines have done since, at risk, pays if every bet hits) over one card a bet: what is in, what it pays, fair when bet, fair now, each leg's chance now, and the bet's expected profit.
- Expected profit of a bet = today's fair chance x what it pays - what is in. No book is asked for a new slip price: the price taken is the only price used.
- What counts as open (`POST /api/nba/open-bets`, `nvOpenBets` in `server.js`): the Kalshi account's open combos (dollars in plus fees, a dollar a contract if it hits), read only where the device has the Kalshi passcode; and the "I bet" notes the scanner keeps on the device, which the page sends up (Novig has no account to read). A note that is a Kalshi position's own record is not counted twice; a Kalshi note with no position behind it is dropped once the account has been read.
- Today's fair value: `scan.py --review` and `scan_kalshi.py --review` (new) take rows on stdin and re-price them with no quote asked. NBA, NFL and NHL legs are re-read off Novig's catalog (one pull a league), Kalshi NBA and NFL legs off Kalshi's public books, and the joint rebuilt at the row's own correlation, exactly as a row's refresh does (`scan.py`'s `requote` now calls the shared `refair`).
- Not re-read, and said so on the card: soccer and college slips, a game that has started, a closed line (the fair value they were last priced at, with its age); a note saved without its legs (the fair value it was bet at). A Kalshi position that no board, note or logged bet has the legs of has no correlation to price it with: listed, left out of the expected profit, and counted in the line under the totals.
- A tab of its own on the main page, OPEN BETS (`?sport=openbets`; Max, 11-29: new tab?), shown with the NOVIG SCAN button, on a device that has the scanner's passcode. The scanner's "Open bets →" link opens that tab. The tab prices the bets again when it is shown after a minute or more away.
- From now on the server keeps the row each Kalshi bet was bought on (`kalshi_bet_rows.json` beside the boards, 14 days), so a position still prices after its board is emptied by the next Fetch, with its fair value when bought. Positions bought before this are priced from a board row or a device note with the same legs.
- `scan_kalshi.py --positions` now also returns the fees paid on a position.
- Checked: both `--review` modes against live Novig and Kalshi lines; the route and page end to end on a local server with test notes. The Kalshi-account path was run against stand-in positions, not a real account (no key here).
### Kalshi NBA combined-stat slips: his own spreads and correlations blended into the league's
Max, 11-29, after checking Toumani Camara "2+ assists · 20+ PRA" against his own game log: we should probably add the player's own points, rebounds and assists instead of using the league average.

- Before (`nest_r` in `.claude/skills/nba-sgp-fv/scan_kalshi.py`): the r between two combined stats came from the league's spread of points, rebounds and assists for a player with his averages, and the league's three correlations (0.19, 0.09, 0.14). Nothing of his own but the averages.
- Now (`nest_devs`, `nest_own`, read from his `recent_games` in `nba_correlations.json`): his own spread of each stat and his own three correlations, measured as the league's are (each game against his average of his previous 15 at 20+ minutes), count for n / (n + 75) of each spread and n / (n + 200) of each correlation, the league's for the rest. Under 30 such games (rookies) the league's alone, as before. The 0.005 off each slip's chance is unchanged.
- **Checked on four seasons** (`scripts/nba_nested_check.py`, a new last table; each game uses only his games before it; 34,600 player-games with 30+ of his own): with the league's r alone, players whose own r sits 0.02 or more under the league's hit both legs about 0.010 less often than priced on the assists, rebounds + assists and points + PRA pairings, and those over it 0.005 to 0.010 more often. Blended, those are within 0.005 on 10 of 15 pairings, and a group's mean miss goes 0.0070 to 0.0065 over all pairings. Four pairings do not improve (points with points + assists, assists with rebounds + assists, points + assists with PRA, points + rebounds with points + assists: 0.0002 to 0.0010 worse); they were left on the blend with the rest. His own numbers unblended did worse than the league's (0.0083), so the blend is not turned up.
- **What it moves tonight**: Camara assists with PRA r +0.35 to +0.31 (his assists spread 1.42 against the league's 1.69; fair 2.83x to 2.88x at the legs on his row), Davion Mitchell +0.49 to +0.53, Franz Wagner +0.38 to +0.44. Ryan Conwell has no games in the file, so nothing.
- `public/nba_scan.html`: the opened row reads "from his own 164 games and the league's for his averages (the league's alone +0.35)".
- **Checked**: a `--dry` pass of the Kalshi NBA board (488 slips); the page's script parses. **Not checked**: the page in a browser, and a price asked of Kalshi.

### Kalshi NBA rows: a refresh prices a leg off Novig when Kalshi's book has gone wide
Max, 11-29, a screenshot: Ziaire Williams "5+ points · 10+ PRA" answering a refresh with "5+ points has no tight book on Kalshi right now: press Fetch". Then: use Novig's 6 line as a proxy for 5 points, and if still good, show it.

- Before: a refresh (and the Bet button, which re-prices first) read every NBA leg off Kalshi's own book only, and stopped at the first leg wider than 5 cents. A pass already priced such a leg off Novig.
- Now (`.claude/skills/nba-sgp-fv/scan_kalshi.py`, `novig_leg`, called from `reprice`): an NBA prop leg with no tight Kalshi book is priced by the pass's own rule (`pick_leg` on its one milestone). Novig's book on the same line where it is tight; else, for points, rebounds, assists and threes, Novig's next line up (below). The slip is then asked again and shown with its new EV as any refresh is. One Novig read for the stat, only when a leg needs it.
- Unchanged: a combined stat (PRA and the like) is read off a book or not at all, as on a pass; the prop + game line board takes no other line, as on a pass; NFL legs and game lines still answer "press Fetch". With no Novig book either, the reason reads "… has no tight book on Kalshi right now, and Novig has none to price it from".

### Kalshi NBA boards: a leg with no book of its own is priced as Novig's next line up, not shifted
Max, 11-29: always go up and don't adjust or scale, right? Hard to shift.

- Before (`shift_leg`, from 11-18): where neither milestone beside a player's main line had a tight book, the nearer one was shifted from Novig's main line with the Ladder's model, up or down (5+ points from Novig's 5.5: 59.8%).
- Now, on a pass and on a refresh alike: the milestone takes the fair value of Novig's nearest tight line above it, as it is (5+ points priced as Novig's 6+: 52.9%). The higher line is no likelier than the milestone, so the leg is never priced longer than a book says. A milestone with no tight Novig line above it has no leg. The value is still held inside Kalshi's and Novig's own bid and ask on the milestone, as before. The row keeps its *, and the opened row says which line it came from.
- What it costs, 11-29 about 7 AM CT, `--dry` both ways: Kalshi NBA Pairs 190 slips to 173 (47 with such a leg to 30), Pts + 3s 110 to 97 (26 to 13), 3-Leg 56 to 53 (12 to 9). The ones that go are the milestones above the main line (Jenkins 20+ points off Novig 17.5, White 15+ off 12.5): nothing above them to read. The ones that stay show about 4% to 6% less fair chance on average, so less EV.
- `public/nba_scan.html`: the board's note, the * tooltip and the opened row's line say so on the Kalshi boards. The Ladder tab and the NFL boards are as they were: their legs are still modelled from the main line.
- **Checked** on live books, `reprice` alone (no Kalshi key here): Williams 5+ points, Kalshi 49 / 68, Novig 51 / 55 on 5.5, priced 0.529 "Novig 5.5"; with his 2+ rebounds the row re-prices, fair +143 to +171. The screenshot's own slip still does not: 10+ PRA is 39 / 50 on Kalshi and 34 / 52 on Novig, so it stops on that leg with the new reason, and a Fetch drops the slip. The three boards run `--dry`; the page's script parses.
- **Not checked**: the page in a browser, the refresh and Bet buttons, and a price asked of Kalshi after either change.

### Kalshi Soccer: a probe board (the soccer tab's corner slips asked as Kalshi combos)
Max, 11-29: should we look into other sports on Kalshi, like soccer and NHL? Then: yes, build the soccer probe.

- **What Kalshi lists** (public reads, 11-29): soccer legs that can go in a combo are the 3-way winner, total goals, spread, both teams to score, team total, total corners and team corners; team corners for the EPL and La Liga only. Books 2c to 3.5c wide at the median on most. Of 8,000 open combos read, 3,663 have a soccer leg (the most of any sport), nearly all multi-game. NHL: skater goals, assists and points on two games, 7c to 9c wide on assists and points; 179 combos with an NHL leg, none same-game. NHL was left alone.
- **The board** (`scan_kalshi.py --league soccer`, `soccer_candidates`; `kalshisoccer` in `server.js`; the Kalshi Soccer tab on the Kalshi page): per match with team-corners markets, favourite to win + his corners Under + the underdog's corners Over, alone and with Over 1.5 and Over 2.5; in a close game (underdog 26% or better) the mirror. "X wins" is 3-way; "6+ corners" is Over 5.5; a corners Under is No on that market. Kalshi posts one corners line a team, so no slip is moved a line.
- **Fair value**: every leg is Pinnacle's no-vig price on the same line, and the joint is the soccer tab's (the pair r's by strength of favourite, times the shape's scale). A match is Pinnacle's by kickoff (within 90 minutes) and both names, with Pinnacle's price for each team to win within 10 cents of Kalshi's own book; `kalshi_check` reads every leg again before a price is asked, refreshed or bought, as on the college boards. A refresh keeps the fair value from the last Fetch.
- Fetch only, not on the All tab, not in Auto-scan.
- **Novig's price beside Kalshi's** (Max, 11-29: can we add Novig compare). Each leg carries Novig's outcome id for the same line (its match found by kickoff and both names against Pinnacle's; a team's corners by Novig's id for the team), so a row shows "NV 6.63x" under Kalshi's price as the other Kalshi boards do. Asked on a pass only where Kalshi is above fair (the 11-27 rule), and on every refresh. No fair value is read from Novig. Checked 11-29: all 21 slips have every leg on Novig; three real Novig quotes on Coventry v Ipswich came back 3% to 6% under fair (6.63x against a fair 6.82x); the page drawn again with them, made-up Kalshi answers.
- **Checked** without a Kalshi key (`--dry`, 11-29): 12 matches with team corners, 11 found on Pinnacle, Pinnacle prices Kalshi's corner lines on 8, 21 slips; all 21 pass the leg check against Kalshi's books (Coventry U5.5 corners at 57% is No on "Coventry: 6+ corners", 55 to 60 cents). The tab opened in a phone-sized browser against a local server, with those slips and made-up Kalshi answers: rows, filters and the note draw, no script error.
- **Drawn as the Kalshi NBA and NFL tabs are** (Max, 11-29: make this look like NFL and NBA; `KNBA` in `public/nba_scan.html`): one card a match, its header with the dollars in against one slip's QK $, every slip at fair or better under it with Kalshi's and Novig's price, the "Novig pays more" banner, a stake box and a Bet button; one filled Bet button a card; a card folds when its header is tapped. A match's slips share legs, so the card is held to one slip's QK $ as a player's is. As on those tabs, a slip under fair is not listed. Checked in a phone-sized browser on today's slips with real Novig prices and made-up Kalshi answers; no button was pressed.
- **Not checked**: no price was asked of Kalshi (the key is on Railway), so whether it combines these legs, whether a maker answers, and what they pay are all unknown. That is what the first Fetch shows. Refresh and Bet were not pressed.

### Kalshi CBB: a slip was priced against another game's lines
Max, 11-29, two screenshots: the Kalshi CBB tab's "USF @ SLU · USF +6.5 · Over 165.5" at +361.4% (fair +228, Kalshi 15.14x), and the combo it opened on Kalshi, "West Florida at Florida St. · No, Florida St. wins by over 6.5 · Over 165.5". $196.60 was bought on it.

- Cause: a Kalshi game was matched to Novig's by its two team codes run together, 0.6 alike or better. `UWFLFSU` is 0.62 like `USFSLU`, both games tipped within 45 minutes, and Florida St. was then taken for Saint Louis (FSU nearer SLU than USF). The real game, Kalshi's `SLUUSF`, is listed the other way round and was 0.5 alike, so it was not matched at all.
- `.claude/skills/nba-sgp-fv/scan_kalshi.py`, `cbb_pairs`: a game is now matched team by team, either way round. One team is spelt the same on both sites (its code, or its name once "St." is written out) and the other is at least 0.4 alike; a game with two candidates as good as each other is left out.
- **Checked** on the 11-29 board (45 Kalshi games, 46 on Novig): 43 matched, each read by eye and right, against 37 before with this one wrong; `SLUUSF` is now "USF @ SLU" and `UWFLFSU` matches nothing. The six new ones are games listed the other way round or with a name on Novig for a code on Kalshi (Merrimack @ COLG, Eastern Washington @ WYO, FGCU @ New Orleans, GRAM @ Southern Mississippi, UIW @ Grand Canyon, UTSA @ SIU Edwardsville). The scan ran end to end: 60 slips. **Left out**: West Florida @ FSU and WestGA @ UPST, on both sites but with no team spelt the same or the other too unlike (UWFL, "West Florida").
- A second check that does not rest on the matcher (Max, 11-29: cash out is only $4, we can't have problems like this). `kalshi_check`: before a college slip (CBB, CFB) is asked, refreshed or bought, every leg is read off Kalshi again, and the slip is dropped (bought: refused) with the reason when a leg's fair value is more than 10 cents outside that market's own bid and ask. The 11-29 slip rebuilt fails it: "USF +6.5 is 56% on Novig, but Kalshi's own book on No: Florida St. wins by over 6.5 points is 1% to 15%". **Checked** live: none of the day's 62 CBB slips or 5 CFB slips is dropped. A leg with no order on either side passes unchecked.
- A third, on the combo's own price (Max, 11-29: Kalshi's FV should have triggered this was wrong). `too_good`: a maker's answer is Kalshi's fair value for the slip, so one that pays more than twice our fair payout (EV over +100%, `TOO_GOOD`) is not shown, not refreshed and not bought, with the reason. On every Kalshi board, NBA and NFL too. It covers the legs with no order on their own book, which `kalshi_check` passes. **Checked**: the 11-29 slip (15.14x, +361%) is stopped and a +21% slip is not; the three call sites compile, none was run against a live quote (no key in the session).
- `public/nba_scan.html`: an opened slip shows "The legs on Kalshi:" with Kalshi's own title for each leg (the spread's names the team). **Not checked** in a browser.
- The bet saved under USF @ SLU on the tab is the West Florida one; it is not corrected in the saved bets.

### Polymarket and Kalshi fetch at the same time
Max, 12-1, a screenshot of the Kalshi NBA tab: "A Polymarket NBA pass is running. Wait for it, or stop it and fetch these." Why can't Polymarket and Kalshi go at the same time?

- They shared one slot because a Polymarket pass used to ask Kalshi for each slip. It asks only Novig now, so the Polymarket boards have a slot of their own: a Polymarket Fetch and a Kalshi Fetch run side by side, and neither tab offers to stop the other's pass.
- Stopping one leaves the other running.
- **Checked**: local server: with a Polymarket pass running, the Kalshi NBA tab reports nothing busy and its own Fetch starts; the Polymarket pass keeps running and stops on its own Stop. **Not checked**: on Railway, with both exchanges answering.

### Polymarket NBA: Novig is the only compare
Max, 12-1: don't show Kalshi on that tab; stick with Novig as the compare.

- A Polymarket slip shows its own price and Novig's for the same legs, with the amber "NOVIG PAYS MORE" line where Novig does. No Kalshi price, no Kalshi line in an opened row.
- A Polymarket Fetch and ↻ no longer ask Kalshi at all, so a pass spends none of Kalshi's requests and is quicker.
- The card's money line still counts what is on the player on Kalshi (one bankroll).
- **Checked**: local server, made-up Polymarket answers, phone-sized browser: no "Kalshi" on any slip or opened row, Novig's price and amber line show. **Not checked**: a real pass.

### Polymarket NBA: a board, as the Kalshi tabs are
Max, 12-1: make it a board like the Kalshi tabs. The probe page is gone; the POLYMARKET button now opens the scanner page with a Polymarket NBA tab.

- **The tab**: Polymarket NBA, three boards in one list (Pts + 3s, Pairs + teammates with the combined stats, 3-Leg), with the Kalshi tabs' dropdown to show one board alone. One card a player, his slips under it, ranked as the other tabs are. Fetch prices all three in one pass and Stop ends it. ↻ prices one slip again with today's leg prices.
- **Three prices a slip**: Polymarket's after its combo fee, then Kalshi's and Novig's for the same legs, with an amber "KALSHI PAYS MORE" or "NOVIG PAYS MORE" line where one does. The EV, QK $ and ranking are at Polymarket's price. Kalshi is asked where it lists every leg on the same line; the open row says why where it is not.
- **No Bet button**: nothing is bought from this page. A slip's green tag opens the game on Polymarket (it has no link that builds a combo), and "I bet" notes the bet on this device, counted on the player's card with what is on him on Kalshi and Novig. The server refuses a bet on a Polymarket board. No Discord button either.
- **Speed**: about two seconds a slip (Polymarket allows one new combo or request a second), four in flight at once. A pass asks at most 120 slips on Pts + 3s, 120 on Pairs plus 60 combined-stat slips, 80 on 3-Leg. An account may create 3,000 new combos a week.
- **Access**: as before, the POLYMARKET button shows only with the Kalshi passcode on the device, and the boards answer only to both passcodes. A Polymarket pass holds the Kalshi slot (it asks Kalshi too), so it and a Kalshi Fetch wait for each other.
- The boards are named `kalshipolynba3`, `kalshipolynba`, `kalshipolynbatri` on the server, so the Kalshi boards' passcode, slot and saved-board code cover them; `nvPoly` and the page's `POLY` tell them apart. `public/polymarket.html` and `/api/polymarket/probe` are removed.
- **Checked**: on a local server with Polymarket's and Kalshi's answers made up (no key here), in a phone-sized browser: Fetch fills the three boards, cards and the three prices draw, the amber line shows, ↻ re-prices a slip, I bet is counted on the card, an opened row explains the price; the Kalshi page still shows only Kalshi tabs and the Novig page its own; no page errors. The first real run on Railway (Pts + 3s, 14 of 14 priced) was with the earlier probe code. **Not checked**: a real pass or refresh with this code (the request pacing with four in flight, and Kalshi's price beside a slip, have never run against the exchanges).

### Polymarket probe: results that fit a phone
Max, 12-1, a screenshot of the first priced run (Pts + 3s, 14 of 14 priced, median EV −5.4%, more than Novig on 4 of 14): the prices were off the right edge of the screen and nothing said whether Kalshi had been asked.

- Each slip is two short lines: its EV, player and legs, then fair, PM (Polymarket after its fee, and without it), NV (Novig) and K (Kalshi), all American. Long lines wrap.
- A line is printed as each slip is priced, then the list best first.
- The ending says the median EV before the fee as well as after, and for Kalshi one of: how many it paid less on, that it was not asked, or why it priced none.
- A refused start (a run or a Kalshi fetch already going) stays on the status line; the last run's status used to replace it.
- **Checked**: the two-line row on a made-up slip; the slips-with-no-prices run. **Not checked**: a priced run with the new layout (no key here).

### Polymarket tab, hidden as the Kalshi one is
Max, 12-1: hide the Polymarket tab, same access as the Kalshi one.

- A POLYMARKET button in the sport row, beside LADDER SCAN and KALSHI SCAN. It shows only on a device that holds the Kalshi passcode, the rule the Kalshi and Ladder buttons follow. It opens the probe's page inside the site (`?sport=polyscan`).
- `/polymarket.html` opened on its own shows nothing but the passcode boxes until the server has accepted both passcodes.
- **Checked**: local server, phone-sized browser: no passcodes on the device, no Polymarket or Kalshi button and the page alone shows only the passcode boxes; with both, the button shows, the tab opens and Check key runs. **Not checked**: on Railway.

### Polymarket probe runs on the server
Max, 12-1: the Polymarket key is on Railway. The probe was a script with nowhere to run it where the key is.

- `/polymarket.html`: buttons for Check key, What is listed, Slips with no prices, and Price NBA pairs / Pts + 3s / 3-leg, with "ask Kalshi too" and the number of slips. It shows what the script prints as it runs. Both passcodes, the ones the scanner page already keeps on the device.
- `GET /api/polymarket/probe` (`start=`, `stop=1`, `kalshi=1`, `max=`): one run at a time, ended after 30 minutes; a run with Kalshi is refused while a Kalshi board is being fetched. Nothing is kept and nothing trades.
- **Checked**: on a local server with no Polymarket key, in a phone-sized browser: the passcodes are asked for and kept, Check key shows the script's "key not set" line, Slips with no prices ran in 33 s (49 slips on 12 players, 26 that Novig can price too), a second start while one runs is refused. **Not checked**: on Railway; a priced run (no key here).

### Polymarket US probe
Max, 11-29: should we look at Polymarket and ProphetX. Polymarket US first: it lists NBA points, rebounds, assists, threes and PRA milestones, every one of them open to combos, and a combo is priced by a request for quote as on Kalshi. ProphetX has no public way to ask a parlay price, so nothing was built for it.

- `.claude/skills/nba-sgp-fv/scan_polymarket.py`: the Kalshi NBA boards' slips (`nba`, `nba3`, `nbatri`) read off Polymarket's markets, asked as Polymarket combos, with Novig's price beside each and Kalshi's with `--kalshi`. It ends on how many slips pay more here than on each. A script only: no tab, nothing in server.js.
- The fee is the combo taker curve, a contract at p: p × [0.0695 × (1 − p) + 0.06 × (1 − p)^4].
- It has no call that accepts a quote or places an order. A pass asks 60 slips at most, one at a time (Polymarket allows one new combo or request a second and 3,000 new combos a week).
- Needs `POLYMARKET_KEY_ID` and `POLYMARKET_SECRET_KEY` to ask a price. `--list` and `--dry` need no key.
- **Checked**: `--list` and `--dry` on the live markets, 19 hours before the first tip (3 games with props, 25 players, 5 slips; no book with 500 shares on each side, and Novig had no tight book on those players yet); the fee against Polymarket's table at 10c; a made-up key is refused with Polymarket's own reason. **Not checked**: asking a price (no key in the session), so the combo, request and quote calls have run against nothing but the documentation; `--kalshi`.

### No Pikkit link
Max, 11-29: asked for a button to view a slip in Pikkit; a link that copied the slip as text and opened Pikkit's QuickPickBot page to paste into was added and then removed the same day (too slow). Pikkit has no link that opens a slip already built: its slip links are made inside the signed-in app or behind a captcha.

## 2026-11-28 session

### Card pages: slips under fair are not listed
Max, 11-28, a screenshot of the NFL tab on All combos (Tee Higgins: one slip at +21.0%, then −1.3%, −5.9%, −6.9%, −7.1%, −9.0%): no need to show negatives.

- On every Novig tab and the Kalshi NBA and NFL tabs a slip with a negative EV is left off its card, on All combos and on a single Kalshi board too. A slip with money on it stays whatever its EV, and so does a kept bet the last Fetch did not price.
- All combos on these pages now means every slip at fair or better, the ones under Min EV included. A name whose slips are all under fair has no card.
- The Ladder page and the Kalshi CBB and CFB tabs are unchanged.
- **Checked**: on made-up rows in a phone-sized browser, All combos: a −5% slip is gone, its card's other slip stays. **Not checked**: the live board.

### Player cards fold when their header is tapped
Max, 11-28: let me collapse a player by clicking on them.

- Tapping a card's header (the name and money line) on the Kalshi NBA and NFL tabs and on every Novig tab folds the card to that header; tapping again opens it (`shutToggle`, `SHUT` in `public/nba_scan.html`). An arrow at the right of the name shows which way it is.
- Folded, the header keeps the money line and bar and adds "3 slips folded · best +20.5% · tap to open".
- Kept on this device for a day, by page and name, so a Fetch or a reload leaves a folded card folded. The order of the cards does not change.
- **Checked**: tapped shut and open in a phone-sized browser on made-up data, on both pages. **Not checked**: the live board.

### Kalshi slips: a banner when Novig pays more
Max, 11-28: looks much better; if Novig is higher than Kalshi, make that clear.

- A Kalshi NBA or NFL slip whose Novig price is higher than Kalshi's has an amber banner under its numbers (`kslip` in `public/nba_scan.html`): "NOVIG PAYS MORE · 4.20x there, 4.04x here · +25.0% at Novig". Novig's price in the numbers line stays amber as before (there also when the two are equal).
- The slip's own EV, QK $ and Bet button are still Kalshi's: the Bet button still buys on Kalshi. Not on a dimmed kept bet.
- **It links to Novig** (Max, 11-28: and then link to Novig; `nvOf`): "NOVIG PAYS MORE ↗" and the Novig price in the numbers line (on every slip that has one, higher or not) open Novig with the slip built, the app on a phone and `/n/<ids>` on a computer, from the Novig id each leg carries for the same line (`L.nv`, what the pass asks Novig's price with). Plain text when a leg has none.
- **Checked**: drawn in a phone-sized browser on a made-up slip; the two links carry both legs' ids. **Not checked**: the live board, or that the link builds the right slip in the Novig app (a No leg relies on its `nv` being Novig's Under).

### Novig page drawn as cards like the Kalshi tabs; the whole board a step lighter
Max, 11-28, a screenshot of the Novig All tab (two Kyshawn George rows, each with running green and amber text about Kalshi): that's hard to tell what's going on; group Novig like we do Kalshi; take a fresh view of the board; I feel like it's too dark?

- **One card a name** on every Novig tab (`ncard`, `nslip` in `public/nba_scan.html`): a player, or a game on the team and college tabs, with every slip of that name from every board in the one card (the All tab had a card a slip). No "more" chip; the column headings are gone here as on the Kalshi tabs.
- **Header**: name, team, tip; then the same money line as a Kalshi card over both books, "$115 in of QK $140 · $25 to go", "$302 over QK $180", "QK $100 is on", "Nothing in yet · QK $100", with the bar; then what Kalshi holds on the name, a line a slip ("$362.37 on Kalshi: 15+ points · 2+ assists"). This replaces the green lines under each row.
- **A slip**: legs and EV; "Novig 4.97x ↗ · fair +330 · QK $197 · board · age" and ↻; then a green tag **BET $49 ↗** (the slip's QK $ less what is on the name; it opens Novig with the legs on the slip) or an amber **NO ROOM**, a stake box, and "I bet $49", which saves the bet on this device at the price shown without opening the row (the box takes another amount; × in the opened row removes it). A saved bet shows as "✓ $40 in at 3.00x".
- **One name, one QK $** on every Novig tab, games included: a game's slips at different lines now share one QK $ as a player's do. Before, each Novig row stood at its own full QK $.
- **Colours** (all three pages: Novig, Ladder, Kalshi): the page from near-black to slate, cards and the slips in them lighter still, borders and grey text lighter, green, amber and red a little brighter.
- The Ladder page keeps its rows (two books' prices to a row). The Kalshi CBB and CFB tabs keep theirs.
- **Checked**: the Novig page drawn in a phone-sized browser on made-up rows, positions and a saved bet, with and without the Kalshi passcode; "I bet $100" pressed (the header went to "QK $100 is on"); the Kalshi page drawn again without a script error. **Not checked**: the live board, the All tab with real rows from several boards, soccer, team and college rows, the Ladder page in the new colours.

### Kalshi player card: bet any slip from its row, Novig's price back beside Kalshi's
Max, 11-28, a screenshot of Kyshawn George's card ($188 over his QK $, no button on any slip): what do the grey lines vs black lines mean; I'd rather not expand each row to bet it; can we re-add the Novig price on Kalshi.

- **Bet from the row** (`kslip` in `public/nba_scan.html`): every slip above fair has a stake box and a Bet button on the row. With room left on him the button reads "Bet $82" and an empty box bets that; a typed stake is bet as typed and the button changes to "Bet $25" as it is typed. With no room the box reads "no room" and the button "Bet": it places only a typed stake. Before, a slip with no room had no button and its row had to be opened to type one.
- **Novig's price**: each slip reads "Kalshi 5.01x ↗ · Novig 5.13x · fair …", both in white; Novig's is amber when it pays at least what Kalshi does. "Novig —" where Novig has no price (hover says why). It had shrunk to a grey "NV 5.13x" in the redraw.
- **Grey and black**: a dimmed slip is a bet you hold that the last Fetch did not price (its line says "not priced by the last Fetch"); while a pass runs, slips it has not reached yet are dimmed too. The lighter background on some slips was the touch "hover" sticking after a tap and meant nothing: slips now all have the same background.
- **Checked**: drawn in a phone-sized browser on made-up data; typing in a box changes its button. **Not checked**: a real press of the new button against Kalshi (the press goes through the same `kalshiBet` as before, with the stake from the box or the room left).

### One bankroll: Kalshi and Novig money on a player count against the same QK $
Max, 11-28, after the entry below: like same risk, it's all one bankroll.

- **Novig page** (`kalshiOnLine`): the line on a player's first row now gives one total over both books against that slip's QK $: "$115 on Jokić: $75 Kalshi + $40 Novig · $25 to go of this slip's QK $140", or, in amber, "this slip's QK $180 is already on him: no bet". His Kalshi slips are listed under it in grey.
- **Kalshi page** (`novigOn` in `kbetOther`, `kcard`): what is on him on Novig is part of his card's "in", takes room from his QK $ and from what the Bet button offers, and has its own line in the header ("$60 on Novig").
- **What "on Novig" is**: Novig has no account read here, so it is the bets saved on this device with "I bet this" on the Novig page, matched by the player's name. A Novig bet that was never saved is not counted. A Ladder-page note is not counted as Novig (a Kalshi bet placed there is counted through the account read).
- The Novig line still shows only where Kalshi holds something on him and the device has the Kalshi passcode; a Novig row's own QK $ column is unchanged (the line says what is left of it).
- **Checked**: both pages drawn in a phone-sized browser on made-up rows, positions and notes (Novig: covered, and $25 to go; Kalshi: a $60 Novig note takes the button from $280 to $220). **Not checked**: against the live account or real saved bets.

### Novig page: a player's row says what is on him on Kalshi
Max, 11-28: if I have bets on Kalshi, show on the Novig tab.

- **The line** (`kalshiOnLine` in `public/nba_scan.html`): on a player's first row on every Novig tab, in green: "On Kalshi: $482.37 on McCain in 2 slips · $362.37 15+ points · 2+ assists; $120 15+ points · 3+ threes". Dollars in as Kalshi gives them (before fees), Yes positions only. "Hide my bets" hides it.
- **Which positions**: every open Kalshi combo with his name in Kalshi's title (accents and punctuation ignored), whatever its legs, so a Kalshi slip that is not the Novig row's slip shows too. A slip's words come from its legs' market tickers (KXNBAPTS-…-15 is 15+ points); Kalshi's own title when a leg is a game line.
- **Who sees it**: only a device that has the Kalshi passcode saved from the Kalshi page. The Novig page never asks for it and sends it with this one read only (once a minute, as on the Kalshi page). If the server refuses it, the page stops asking until it is reloaded.
- It does not change a Novig row's QK $ or anything that is bet.
- **Checked**: the Novig page drawn in a phone-sized browser on made-up rows and positions, with and without the saved passcode (without: nothing asked, nothing shown); the Kalshi page drawn again. **Not checked**: against the live account; Kalshi's real titles (the match depends on them carrying the player's name as Novig spells it).

### Kalshi NBA and NFL tabs: the player card redrawn
Max, 11-28, after the strip below: rethink how a player's several bets, the recommendations for them and his total are shown; it looks really confusing; don't like the more button.

- **One card a player** (`kcard`, `kslip` in `public/nba_scan.html`), boxed. Header: his name, team and tip, then one line for his money: "$250 in of QK $332 · $82 to go" with a bar; "his QK $354 is on" when there is no room left; "$188 over his QK $354" in amber when more than 2% over; "Nothing in yet · QK $280".
- **Every slip is listed**, best first: no "+N more" button and nothing folded. A slip is two or three short lines: legs and EV; price (the Kalshi link), fair, QK $, Novig's price, board, age and ↻; then "✓ $100 in · pays $403.87" if anything is on it. A slip under Min EV is listed too when it has money on it. Tapping a slip still opens its legs and the typed-stake box.
- **One recommendation a card**: a filled green "Bet $82 at 4.04x" on the slip the rest of his QK $ goes to (his best slip with room). Another slip with room has an outlined button. A slip with no room has no button; the texts "QK $355 is on · bet a typed stake" and "$250 is on Demin · bet a typed stake" are gone (open the slip and type a stake to add more).
- **One set of dollars**: the header, the slip lines and the buttons all use what the button counts (the larger of Kalshi's dollars in and this device's note of the bet, which includes the fee), so in + to go = QK $. The strip used Kalshi's dollars alone, which did not add up to the button's.
- **Changed in the sizing**: what Kalshi holds with his name in its title that no row matches now counts toward what is on him (it was shown and not counted), so the button offers that much less. It is listed in the header as "on Kalshi, not on the board". Money on slips that are not listed (swiped away, filtered out, a teammate slip) gets one line saying how much.
- The column headings are hidden on these two tabs (the cards don't use them). Other tabs, the Novig and Ladder pages included, are as they were and keep their "more" chip.
- **Checked**: drawn in a phone-sized and a desktop browser on made-up rows, positions and notes (over his QK $, part in, nothing in, a slip under Min EV with money, a position off the board; a tap opens the slip). **Not checked**: against the live account, a real bet press from the new button, a teammate card, or Kalshi's real titles (the off-board match depends on them carrying the player's name).

### Kalshi NBA and NFL tabs: a player's card opens with his total at risk (replaced the same day by the entry above)
Max, 11-28, a screenshot of the Kalshi NBA tab: show the total at risk for a player better, it's hard to tell.

- **Before**: each row said what was on that slip alone; a player's other slips were under "+N more", in a grey "Already on" line, or in the Bet button's text.
- **Now** (`riskStrip` in `public/nba_scan.html`): a green strip above the player's first row: the total dollars in over all his slips, the QK $ the Bet button holds him to (the largest among his slips above fair) with a bar, how many slips and what they pay if all hit, then each slip's dollars and payout. The bar and the QK $ turn amber when the total is more than 2% over. Tapping the strip unfolds his slips.
- **What is counted**: every slip with him in it on any of the sport's boards, on screen or not (folded, under Min EV, swiped away), a teammate slip included, as the Bet button counts. Also what Kalshi holds with his name in its title that no row matches, marked "(not on the board)"; the button's sizing does not count those.
- **Which dollars**: what Kalshi says is held; this device's own note of a bet only while Kalshi's list has none of that slip. The button still sizes off the larger of the two, so its "Bet $X more" can be a few dollars under the strip's gap.
- **Gone**: the grey "Already on" line on these two tabs (the strip lists the same). The button that read "$250 is on Demin · bet a typed stake" reads "QK $ is on Demin · bet a typed stake". A row's own "On Kalshi" line is unchanged. "Hide my bets" hides the strip.
- **Checked**: the page drawn in a phone-sized and a desktop browser on made-up rows and positions (three players, one over his QK $, one position off the board; totals add up; a tap unfolds). **Not checked**: against the live account or a teammate slip.

### Kalshi NBA combined-stat slips: Overs only, and Novig is not asked
Max, 11-28: remove the Nos, just do Overs for this; no reason to ask Novig for these, it doesn't let you combine them.

- **Overs only** (`candidates` in `scan_kalshi.py`): each pairing is asked once, both Yes. The slips with one Yes and one No are gone. Tonight: 150 slips (points + PRA, rebounds + PRA, assists + PRA), from 398.
- **Novig**: its price for one of these slips was already never asked (the legs carry no Novig id, so `novig_price` returns at once), on a pass, a refresh or a bet. The opened row said "Novig has no price for this slip" or "press ↻ to ask" all the same; it now says Novig won't combine these legs and is not asked. Novig's own book on each leg's line is still read, as on every Kalshi board: that is where a leg's fair value comes from, not a parlay quote.
- **Weekly count**: a full pass of the board is 258 slips tonight, not about 500.
- **Checked**: a dry run on tonight's board (no row with a No leg, no leg with a Novig id); the page's script parses; `node --check server.js`.

### Kalshi NBA Pairs: every combined-stat pairing, for every player
Max, 11-28, after the points + PRA entry below: do all players' combos, not just him; and points + PRA, rebounds + PRA, etc., all combos.

- **Every player**: the points-line floor of 15 is gone. Anyone with open Kalshi props and a priced leg on both stats.
- **Every pairing** (`NEST_PAIRS`, `nest_r` in `scan_kalshi.py`): a stat with a combined stat it is part of (points, rebounds or assists with PRA, points + rebounds, points + assists, rebounds + assists) and two combined stats that share a part, 15 in all, each three ways: both Yes, and each Yes with the other's No.
- **What Kalshi lists tonight**: of the combined stats only PRA has open markets (51 players). Its points + rebounds, points + assists and rebounds + assists series exist and are empty. So tonight this is points + PRA, rebounds + PRA and assists + PRA: 398 slips on 51 players. The other twelve pairings are asked the day Kalshi opens those markets.
- **One model for all of them**, replacing the points + PRA one below (it gives the same numbers there: Wagner's slip is still 2.31x). Points, rebounds and assists are three counts whose spread goes with the player's average (points 4.3 at 4 a game to 8.4 at 30; rebounds 1.65 to 4.2; assists 1.25 to 3.7) and which move together a little (points with rebounds 0.19, with assists 0.09, rebounds with assists 0.14; 47,223 player-games at 20+ minutes). The r between any two sums follows: a 24-point scorer's points with his PRA about 0.90, his rebounds with it 0.45, his assists 0.35. The slip is the usual copula joint at that r.
- **Checked on four seasons** (`scripts/nba_nested_check.py`, rewritten), each pairing in groups of games alike in where the lines sit and in r: over all groups the model is within 0.004 of the counted share for every pairing, both legs and each leg alone. 0.005 comes off each slip's chance (it was 0.004).
- **How many**: these have their own allowance, 600 a pass (`--nest-max`) on top of the board's 300, and each leg is on the milestone beside his main line only (the points + PRA slips below also took the other milestone). They go round the players, each player's first slip before anyone's second, and the pairing that comes first moves on each hour. Tonight's 398 all fit.
- **Kalshi's limit**: an account may create 5,000 new combos a week. A full pass of this board is now about 500 slips, so about ten passes a week before the other Kalshi boards are counted. `--nest-max` or `--no-nest` in `server.js`'s call brings it down.
- **The page**: the filter reads "Combined stats"; the note and the opened row are reworded.
- **Checked**: a dry run on tonight's board; the lint-free compile; `node --check server.js`. **Not checked**: the page in a browser after this change (the rows have the shape of the ones opened for the entry below); anything that needs the Kalshi key.

### Kalshi NBA Pairs: a player's points with his points + rebounds + assists
Max, 11-28, a Kalshi slip (Franz Wagner 40+ points + rebounds + assists at 2.01x, 25+ points at 1.83x, the two together 2.15x): let's look into these on Kalshi.

Novig refuses a combined stat with one of its own parts ("Invalid parlay combination", 11-16). Kalshi combines them, and nothing here priced them.

- **Why no correlation fits.** One stat is inside the other, so how often both hit turns on how the gap between the two lines compares with what he usually adds in rebounds and assists. On four seasons of box scores (21,066 player-games of scorers at 15+ points, each leg on the 5-apart milestone nearest his median, as Kalshi's are): where the gap is about his usual rebounds + assists, both hit in 87% of the games the less likely leg hits; where it is 3.5 or more either side, 97%.
- **The model** (`nest_joint` in `scan_kalshi.py`; `scripts/nba_nested_check.py`, new, has the measurement and the check): points and rebounds + assists as two normal counts with the spreads those games show (points 7.2 to 8.3, rebounds + assists 3.2 to 4.9) and their correlation (0.17), set so each leg hits as often as its own price says. Against the counted share of games, in 25 groups by gap, by scorer and by rebounds + assists: both legs within 0.004 everywhere, and so each leg alone (one Yes, one No) within 0.004.
- **This slip**: legs 0.52 (Novig's book, 25+ points) and 0.49 (both books, 40+ PRA) give both at 0.432, fair **2.31x** (+131). At 2.15x that is **-7%**, and about -10% if Kalshi's fee comes on top of the 2.15x shown. The same legs the other ways: 25+ points without 40 PRA 0.088 (fair 11.4x), 40 PRA on under 25 points 0.058 (17.3x).
- **Added to Kalshi NBA Pairs** (`candidates`; `--no-nest` off): for each player with a points line of 15 or more and a priced PRA leg, his points milestone with his PRA milestone, both beside his main lines, three ways: both Yes, points Yes + PRA No, points No + PRA Yes. The model's 0.004 miss is taken off every slip's chance, and a one-Yes-one-No slip under a 5% chance is not asked (the miss would be too much of it). A PRA leg is read off Novig's or Kalshi's book on that line or not taken. Tonight: 158 of the board's 264 slips, inside the 300 a pass.
- **The page**: "Points + PRA" and "Teammates" in the Kalshi NBA Pairs filter, a paragraph in its note, and the opened row says the chance is modelled.
- **Not known**: what Kalshi's makers pay for any of these beyond the one screenshot. There is no Kalshi key in this session, so no quote was asked; the first pass on Railway will show it. If they price the other two ways off the same joint as the 2.15x (0.465 against a fair 0.432), those are where a price above fair would be.
- **Not added**: points with points + rebounds or points + assists, and rebounds or assists with a combined stat (Kalshi lists all of them; the model was fitted and checked on points + PRA only).
- **Checked**: a dry run on tonight's board (Wagner's slip comes out +130); the other Kalshi NBA boards build the same slips as before; the tab opened in a desktop and a phone-sized browser on tonight's slips with made-up prices (filter, rows, an opened row with a No leg, no script errors); `node --check server.js`. **Not checked**: anything that needs the Kalshi key, including whether Kalshi accepts a No leg on a PRA market in a combo, and the Bet button on these rows.

### NBA teammates, every stat pairing among a team's top four scorers: still nothing to add
Max, 11-28, after the NFL teammates slips below: and NBA as well.

The question was whether Novig prices some NBA pairs far off the rest, as it does in the NFL. It does not.

- **Measured** (`top_four` in `scripts/nba_mate_research.py`; `public/data/nba_teammate_logs.json` rebuilt through today, 1,516 games): two of a team's top four scorers, each leg Over his median of his previous 15 games. Points + points +0.01, rebounds + rebounds 0.00, assists + assists -0.01, threes + threes 0.00, points with the other's rebounds +0.02 to +0.03, points or threes with the other's assists +0.05 to +0.07, points with the other's threes -0.01, each ± 0.01. The top two, the top scorer with the third or fourth, and the rest do not differ beyond that.
- **Novig**, 549 quotes on tonight's 10 teams (Over + Over at main lines, books to 4c, all twelve pairings on each pair of the top four): its implied r is within 0.03 of the measured one for every pairing at the median, and runs -0.17 to +0.23 slip to slip. The NFL's ran to -0.30. After the fee each pairing's median is -7% to -10%.
- **Above fair**: 21 of 549, 5 at +3% or better. Asked twice more: Reid 3+ assists + White 5+ assists held (+6.6%, then +3.7% and +3.2%). Gilgeous-Alexander 33+ points + McCain 15+ points went from +8.1% to +10%, but McCain's own book had moved between the asks, so that is a line on the move, not a standing price. The other three fell to +1% or under.
- **Not changed**: any board. The teammates slip stays a team's top two points lines at r -0.05. Widening it to the top four would add about 50 asks a night for one or two marginal rows.
- **Not looked at**: steals and blocks (no box scores for them on disk), one Over with the other's Under (11-16: -6% to -30%).

### Novig NFL: two teammates who are not the QB
Max, 11-28: we are running out of Novig edges; can you look at teammate correlations.

NBA teammates were measured on 11-16 and 11-24 and NHL on 11-13. The NFL's had only ever been a QB with his receiver or back. This is the rest: two receivers, a back and a receiver, two backs.

- **Measured** (`scripts/nfl_mate_correlations.py`, new → `public/data/nfl_mate_correlations.json`; ten seasons of nflverse, the same copula r as the stacks, one row per pair of roles: a receiver by targets a game at 2 / 4 / 7, a back by carries at 2 / 6 / 13). The legs are close to unrelated:
  - two receivers' yards -0.10 to +0.04 (two 7-target receivers the lowest), receptions +0.02 to +0.09, touchdowns -0.10 to -0.02;
  - a back's rushing yards with a receiver's yards -0.09 to +0.01, their touchdowns -0.11 to +0.05;
  - a lead back's rushing yards with the second back's +0.19 ± 0.04 (1,257 games), two backs sharing the carries +0.06, a lead back with a 2-to-6-carry back +0.09.
- **Two checks on those numbers.** A player with no catch or carry has no line in the weekly stats, so each cell is fitted again with those games in as zeros, where nflverse's snap counts say he was on the field (13,790 pair-games added): no cell moves by more than 0.05. And with the closing spread and team total taken out of each stat first, twelve cells tried: none moves by more than 0.03.
- **Novig**, 347 quotes on 22 teams for Sunday and Monday. Its price implies about the measured r at the median for every pairing, so after the fee the medians are -4% to -13%. But it is not one number: the same pairing runs from -0.30 to +0.24 slip to slip, and the low end pays more than fair on Over + Over. Jefferson + Jennings yards -0.30, Mason + Jones rushing yards -0.23, Chase + Higgins touchdowns -0.24, Meyers + Cameron yards -0.23.
  - **They hold.** The 14 slips at +3% or better were asked twice more with the legs re-read: 12 came back at the identical quote both times, one moved by 0.006 and back, one had its line move and stayed above fair. On the NBA (11-24) the few above fair were gone on the next read.
  - **One Over with the other's Under**: 0 of 112 above fair, medians -9% to -14%. Novig charges both ways; not asked.
  - **Also fitted and not added**: a QB's attempts with a receiver's receptions (+0.31 to +0.45) or yards (+0.16 to +0.30): Novig is on those numbers, 68 quotes, one at +3%. His attempts against a back's rushing yards (-0.17 to -0.29) were fitted and not quoted.
- **Added** (`nfl_mate_candidates` in `scan.py`; `--kind mates` alone, `--no-mates` off): on the NFL board, Over + Over at main lines. A team's top three receivers by yards line, pair by pair (yards, receptions, touchdowns); its lead back with each of the top two receivers (rushing yards + receiving yards, touchdown + touchdown); its top two backs (rushing yards, touchdowns). Each is priced at its role pair's r, the lower of the two fits, less one standard error (-0.18 to +0.14). At most 15 a team; the +600 limit on a fair value still applies, which cuts most touchdown pairs.
- **A pass this afternoon**: 163 slips in three minutes, 17 above fair, 10 at +3% or better (six yards + yards, two backs' rushing yards, one receptions, one back + receiver). Best: Mason 58+ rushing + Jones 38+ rushing +18.1% (fair +273, 4.41x), Jefferson 86+ + Jennings 29+ yards +13.4%, Meyers 69+ + Cameron 44+ yards +10.6%.
- **The page** (`public/nba_scan.html`): "Two teammates (no QB)" in the NFL filter, a paragraph in the NFL note, and the opened row says the r is the league-wide one for the two roles less one standard error. The daily refresh rebuilds the file after the stack one, from the same downloads.
- **What could be wrong.** These are league r's by role, and Novig's number is for the pair. A pair is a dozen games a season, so the data cannot say Novig is wrong about Mason and Jones, only that pairs like them have not moved that way in ten seasons. The lead back + second back cell (+0.19) is the thinnest and prices the biggest play. No other book's price for one of these slips was read.
- **Not changed**: the Kalshi NFL boards (their slips are built in `scan_kalshi.py`), the NBA and NHL teammates slips. NBA steals and blocks are still unmeasured (Novig lists them; the box scores on disk don't have them).
- **Checked**: `--kind mates` end to end against Novig; the NFL tab opened in a desktop and a phone-sized browser against a local server holding that pass (filter, rows, an opened row, no script errors); `node --check server.js`; the alerts check. Python compiles; no linter is installed here. **Not checked**: on Railway; the refresh workflow's new step (the script was run by hand, 40 seconds with the downloads on disk).

## 2026-11-27 session

### Ladders: the DraftKings pull is taken out
Max, 11-27, a screenshot of NFL Ladder with a red line at the top (DraftKings prices did not load: DK request failed after 6 attempts, status 403): remove DK thing, doesn't work.

- **Change** (`load` in `books.py`): the Ladder boards no longer ask DraftKings for its prices. DraftKings refused every pull from the server, so each NFL pass spent six tries on it and then showed the red line. FanDuel alone caps a shifted leg and supplies the main line where Novig has no tight one, which is what was already happening whenever DraftKings refused. The NBA Ladder was FanDuel only already.
- **Page** (`public/nba_scan.html`): the red DraftKings line is gone, and the NFL and NBA Ladder notes name FanDuel only. A line still shows if FanDuel's prices fail to load.
- **Not changed**: fair values (DraftKings was not contributing), the DK code in `books.py` and `dk_api.py`, which is left in place and not called from the ladders.
- **Checked**: an NFL ladder slip list built with FanDuel alone (`books` reported as FanDuel only, no DraftKings request made or error given). **Not checked**: on Railway.

### Ladder tab: adaptive, each slip at whichever of Novig and Kalshi pays more
Max, 11-27: instead of saying better on Kalshi, show both odds and make the bet button for Kalshi if better on Kalshi and then link to Novig if better on Novig. Make ladders adaptive, not like either of the other 2 tabs.

Read as: the Novig tab is fixed to Novig and the Kalshi tab to Kalshi; the Ladder tab follows the better price slip by slip. This replaces the "Better on Kalshi" mark and the rules about which slips Kalshi is asked for in the entry below.

- **Both prices on every row** (`priceCell`, `kalLine` in `public/nba_scan.html`): the price column reads `NV 7.76x` over `KAL 8.15x`, each after its own fee, the better one green. `KAL —` where Kalshi has no market on those lines or no maker answered; the row's line says which.
- **The row stands at the better price** (`adapt`): its EV, QK and QK $ are at that book's price, with the book named under the EV. The list's order, Plays, Min EV and Rescan top 10 follow it. A slip under fair on Novig and above fair on Kalshi is now a play, where before it was a Novig row with a mark on it. Novig's price counts as better when Kalshi's is within half a cent a dollar of it.
- **One button a row** (`lbetLine`), on a row above fair at its better price:
  - Kalshi pays more: **Bet $241 at 8.15x on Kalshi**. One press buys the combo on Kalshi for the row's QK $ at Kalshi's price, less what is already on the slip, or for a stake typed in the opened row; beside it, what Novig pays. The bet is saved on the row, and Kalshi's own position shows there once it reads it.
  - Novig pays more, or Kalshi has no price: **Open on Novig at 8.36x**, the link that opens Novig with the legs on the slip; beside it, what Kalshi pays or why it has no price. The bet is placed in Novig, and noted in the opened row as before.
- **The Kalshi bet from a Ladder row** (`/api/nba/kalshi-bet` in `server.js`; `hold` in `scan_kalshi.reprice`): the same route and rules as the Kalshi tab's button: not placed if Kalshi's price is more than 1% worse than shown or the slip is no longer above fair, one bet at a time, the position read back after. Two differences. The fair value is the Ladder row's (Novig's books, or modelled from the main line), held under Kalshi's ask and over its bid on each leg where it has them, not re-read off Kalshi's books, which on far milestones are often one-sided. So the row must be fresh: a row or Kalshi price over 10 minutes old is refused and asks for its ↻ first (`NV_LBET_AGE_MS`).
- **Kalshi is asked for every slip Novig prices** (`KALSHI_LOOK` in `scan.py`): the "within 10% of fair on Novig" rule is gone, since a slip that is poor on Novig can be the play on Kalshi. Still the best Novig EV first and one request at a time; the limit is 150 a pass (was 120). A slip Novig gives no price for is still not asked of Kalshi.
- **Cost**: more Kalshi asks a pass than before. On the stand-in run below Kalshi was asked for 76 of 123 NFL slips (52 of 120 under the old rule), about 5 seconds each, and each is a new combo against Kalshi's 5,000 a week.
- **Not changed**: what the Ladder boards ask of Novig, the fair values, the Novig and Kalshi tabs, the lock behind the Kalshi passcode.
- **Checked** on a local server with stand-ins for both exchanges' quoting (the real NFL ladder slips and Kalshi's real market list; made-up prices; nothing asked of or bought on Novig or Kalshi). A Fetch to the end: 123 slips priced on Novig, 68 on both (38 better on Kalshi, 30 on Novig), the list in order of the better EV. At phone size and on a wide screen: both prices, the book under the EV, 25 Kalshi buttons and 36 Novig links, no script errors. The Kalshi button: a press bought the slip on the stand-in (one acceptance), the row then read "You bet $276 at 8.54x" and the button "QK $276 is on"; a row 10 minutes old was refused with the refresh message; without the Kalshi passcode the route answers locked. A refresh re-priced both books. The Novig and Kalshi pages load as before. **Not checked**: a real bet on Kalshi from this tab, real quotes, the NBA Ladder with Kalshi (no NBA props were listed), the server on Railway.

### Ladders: their own tab, priced on Novig and on Kalshi
Max, 11-27: remove ladders from the Novig tab, make another ladders tab, and when we do ladders look up Novig and Kalshi, to make sure a slip isn't better on Kalshi if I'm taking it on Novig.

- **New tab, LADDER SCAN** (`ladderscan` in `public/index.html`; `public/nba_scan.html?ladders=1`, `LPAGE`): between NOVIG SCAN and KALSHI SCAN. It holds the two Ladder boards, NBA Ladder and NFL Ladder, as they were: the same slips, fair values, Fetch, game picker, refresh and saved bets. No Auto-scan button (the Ladder boards were already Fetch only).
- **Off the Novig tab**: NBA Ladder and NFL Ladder are no longer tabs there, and their rows are no longer on its All tab (`NV_ALL_BOARDS` in `server.js`). A device last left on a Ladder board opens the Novig tab on NBA. A bet saved on a Ladder row shows on the Ladder tab.
- **Kalshi's price for the same slip** (`kalshi_same`, `kalshi_look` in `scan.py`, run with `--kalshi`; `NV_LADDERS` in `server.js`): a Ladder pass asks Novig as before. Each slip Novig prices within 10% of fair or better is then asked of Kalshi as the same combo: a request for quote for $100, read after 3 seconds and withdrawn, nothing bought. The best Novig EV is asked first, one at a time, up to 120 a pass (`--kalshi-ev`, `--kalshi-max`). The row shows at once with Novig's price; Kalshi's fills in a few seconds later.
- **On the row**: `KAL 8.15x` under Novig's price is what the slip pays on Kalshi after its taker fee. Where that is more than Novig pays, it is green and the row is marked **Better on Kalshi**. The line at the top counts them. The opened row gives Kalshi's EV at the row's fair value, how much more or less than Novig it pays, and a link to the game on Kalshi. The row's own EV, QK and ranking are still Novig's.
- **Only the same bet counts**: Kalshi is asked only where it lists every leg on the same line (Over 49.5 is its "50+"). Its milestones are 5 points or 10 yards apart and Novig's ladder has every line, so many ladder slips have no Kalshi market: the row shows `KAL —` and the opened row names the leg ("Kalshi does not list 42+ YDS"). On the stand-in run below, 52 of 86 NFL slips asked had a Kalshi market.
- **Refresh** (↻, and Rescan top 10) asks Novig and Kalshi again for that slip, whatever its EV.
- **Behind the Kalshi passcode** (Max, the same day: make it hidden behind the Kalshi PW). The LADDER SCAN button shows only on a device that holds the Kalshi passcode, as KALSHI SCAN does. The page opened without it shows "Locked" and asks for it. The server answers a Ladder board's scan and refresh only with both passcodes (423 without the Kalshi one, `NV_LADDERS` in `server.js`), so the Ladder boards cannot be read or fetched with the scanner's passcode alone. The Novig tab no longer mentions the Ladder boards.
- **Cost**: each Kalshi ask is a new combo against Kalshi's 5,000 a week, which the script still does not count, and adds about 5 seconds to the pass (the 120-slip run below: 4 minutes). A Ladder pass's Kalshi asks run beside a pass on the Kalshi tab, not in its queue.
- **Not changed**: what the Ladder boards ask of Novig and how their fair values are made; the Kalshi tab; Discord alerts (a Ladder row's alert, sent only with Auto-scan on, does not carry Kalshi's price). (The button for Kalshi came the same day: the entry above.)
- **Checked** on a local server with stand-ins for both exchanges' quotes (the real NFL ladder slips and Kalshi's real market list from tonight's books; made-up prices, no quote asked of Novig or Kalshi): an NFL Ladder pass priced 120 slips on Novig, 44 of them on Kalshi, 8 with no maker answering, 34 not asked for being more than 10% under fair, and the rest with the leg Kalshi does not list. In a browser at phone size: the three scan buttons, the Novig tab without the Ladder tabs, Fetch on NFL Ladder to the end, the KAL line, the Better on Kalshi mark and count, an opened row, a refresh, and the Kalshi tab's own tabs; no script errors. The lock: with the scanner's passcode alone the main page shows NOVIG SCAN only, the Ladder page says Locked, and the server answers 423 to a Ladder scan and refresh (no passcode or a wrong one); with both, the button, the board and its rows. With no Kalshi key on the server the top line says so and the pass still prices on Novig. **Not checked**: a pass against Novig's and Kalshi's real quoting, the NBA Ladder with Kalshi (Kalshi listed no NBA props when this was written), the server on Railway.

## 2026-11-26 session

### Kalshi NBA: one tab for the four NBA boards, and one Fetch that prices all four
Max, 11-26: should we combine the NBA tabs for Kalshi; I have a hard time trying to figure out which one to run.

- **New tab, Kalshi NBA** (`kalshinbaall` in `public/nba_scan.html`; `NV_KNBA` in `server.js`): the first tab on the Kalshi page, and the one a new device opens on. It lists the four NBA boards' slips at Min EV or better in one list, best first, each row tagged with its board, drawn as the All tab is. Rows keep their own refresh and Bet buttons.
- **Its Fetch** (`NV_KQUEUE`, `nvKNext` in `server.js`) prices all four, one after another on the one Kalshi slot: Kalshi Pts + 3s, then Pairs, 3-Leg and Lines. The line at the top says which board is scanning and which are next. Stop ends the board that is running and drops the ones still queued. A board that fails or times out does not hold up the ones behind it. With a pass on another Kalshi board running, the button reads "Stop … and fetch", as on the other tabs.
- **The four boards are not merged**: each keeps its own pass, cap and rules, and can still be fetched alone. The old Kalshi NBA board (other pairs and teammates) is now named **Kalshi NBA Pairs**.
- **Cost**: the same slips as fetching the four tabs in turn, so the same new combos against Kalshi's 5,000 a week, which the script still does not count. A full Fetch is the four passes end to end (about 20 minutes for 390 slips at Kalshi's pace).
- **One NBA tab** (Max, the same day, from a phone where ten tabs wrapped to three lines each: so do we one NBA tab): Kalshi Pts + 3s, Pairs, 3-Leg and Lines have no tab of their own now. Kalshi NBA is the only NBA tab, and a dropdown beside the name filter (`kboard`, `tabOf`, `go` in `public/nba_scan.html`) picks "All four boards" or one board alone, which shows as it did on its tab: its own Fetch, All combos, its footer. The strip is six tabs. A device last left on one of the four opens on Kalshi NBA with that board picked. Checked at phone size on the stand-in: the picker, a Fetch of all four, a board picked during the run, another tab and back, a reload.
- **Kalshi NFL the same** (Max, the same day: let's combine NFL too; `NV_KGROUPS` in `server.js`, `KGROUPS` in `public/nba_scan.html`): one Kalshi NFL tab over the three NFL boards, with the same list, Fetch, Stop and dropdown. Its Fetch runs Kalshi NFL Props, then NFL Lines, then NFL 3-Leg: up to 200 slips a board, 600 a Fetch, against the same 5,000 new combos a week the NBA boards draw on. The old Kalshi NFL board (a player's own props and the quarterback stacks) is now named **Kalshi NFL Props**. The strip is four tabs: Kalshi NBA, Kalshi NFL, Kalshi CBB, Kalshi CFB. An NBA run and an NFL run share the one Kalshi slot: with one running, the other tab's button reads "Stop … and fetch". Checked at phone size on the stand-in: a device last on NFL Lines opens on Kalshi NFL with Lines picked; a Fetch of all three ran in order to the end (468 priced, rows from all three boards); the NFL Fetch pressed during an NBA run stopped it and started; Stop.
- **Fetch empties the list first** (Max, 11-27, Kalshi NFL with Props scanning 0 / 200 and Lines rows 8 hours old still on it with their Bet buttons: old ones don't go away when you hit Fetch). Each board was emptied only when its own pass began, so the boards still queued kept their last rows. Now the press empties every board in the group (`server.js`, the group's `now=1`), and the list holds only what this Fetch has priced. A run stopped part-way leaves the boards it didn't reach empty; the line at the top still gives the time of their last full pass. A slip you have bet keeps its dimmed row, with no Bet button, until its board prices it again. Fetching one board alone from the dropdown empties that board only, as before. Checked on the stand-in: 371 NFL rows before the press, 0 right after, the first board's rows as it priced them, the other two still empty after Stop and after a server restart.
- **Your bets sit under the priced rows** (Max, 11-27, a screenshot after a Fetch: I have killed the tab and it hasn't changed). The Fetch had emptied the boards: every row with a Bet button was 20 minutes old. The rows 13 hours old were his own bets, kept on the page since 11-25 when the board has no such row, and ranked among the new plays by the EV they had when last priced. They now come after every priced row, on every tab, under a line reading "Your bets · not priced by the last Fetch" (`cards.sort`, `.kept` in `public/nba_scan.html`); a card with both a priced row and a kept one is headed by the priced one. Checked at phone size on the stand-in with two staged bets on NFL 3-Leg: live rows before the Fetch, both under the heading while Props ran, and back among the plays once 3-Leg priced them (one stayed under the heading: the stand-in gave it no price).
- **Not changed**: what each board asks, fair values, the Bet button, the Novig page's boards and its All tab (kept bet rows sort last there too). A single board's Fetch pressed while the four are queued stops them, as it stops any other board's pass.
- **Checked** on a local server with a stand-in for Kalshi's quotes (the real slip lists off tonight's books, made-up prices, no quote asked of Kalshi): the four passes ran in order (56, 49, 35 and 40 slips); Stop ended the run and cleared the queue; a board made to fail was passed over; a CBB pass in the way showed as running and was stopped by "Stop … and fetch"; without the Kalshi passcode the tab answers 423. In a browser: the tab, Fetch, Stop and a run to the end, rows from all four boards with their Bet buttons, no script errors. **Not checked**: a pass against Kalshi itself, the Bet button, the server on Railway.

## 2026-11-25 session

### A bet keeps its row on the page when the board no longer has it
Max, 11-25: is there any way for the bets to not go away after we do an update?

- **Why they went**: the bets themselves were never lost: they are kept in the browser, not on the server. But a bet shows only on its own row, and after an update the board can come back without that row: the server restarts, and its saved boards survive only where `/data` is a mounted volume; a new pass may not ask the slip again; on the All tab a row under Min EV is not sent. With no row, the bet had nowhere to show.
- **Change** (`keepRows`, `GHOSTS` in `public/nba_scan.html`): each bet now carries a copy of its row, taken when the bet is saved (Save, or the Kalshi Bet button) and refreshed every time the board shows that row. When the board has no such row, the page draws the copy: dimmed, marked "not on the board now", with the numbers from when it was last priced, on the bet's own tab and on All. It can be opened and the bet removed; it has no refresh or Bet button, and is left out of the counts and of Rescan top 10. It gives way to the real row as soon as the board has it again, and leaves when the game starts, as rows do.
- **Bets already saved** (Max, the same day: I meant my saved Novig bets go away) have no copy yet, so their row is made from the bet itself (`stubRow`): the game or player, the legs' text, the fair value and price as saved, the stake. Opened, it lists the bets with their × and nothing else. They take a full copy the next time their row is on the board on that device.
- **Not changed**: bets are still kept on each device only. Kalshi positions read from Kalshi (the "On Kalshi" line) still show only on a row the board has; a Kalshi bet made with the Bet button is also a saved bet, so it keeps its row like the others.
- **Checked** in a phone-sized browser with stand-in server answers: a bet saved through the page and one saved in the old form both stay on the CBB tab and the All tab after the board is emptied, not on another tab, and the real row takes over when the board is back; old-form bets alone on an empty board (two on one slip, one with no price or fair value, one whose game has started) draw one row a slip, dashes where nothing was saved, none for the started game, and can be removed. **Not checked**: on the live site across a real deploy; whether the live server's `/data` is a volume.
### Scan: a player's other rows say what is already on him
Max, 11-25 (Day'Ron Sharpe: $241.80 on 10+ points + 8+ rebounds, and his 10+ points + 10+ rebounds row above it showed only "Bet $205"): does a bad job of showing I already have a bet on that player.

- **Change** (`alsoLine` in `public/nba_scan.html`): each row of a player's card with nothing on it carries a grey line, "Already on Sharpe: **$241.80** on 10+ points · 8+ rebounds", for every other slip of his with money on it (Kalshi's figure or this device's note, whichever is larger). It shows with the card folded too, and for a slip of his that is under Min EV. A row with its own bet keeps its green line and shows only that.
- **Green edge**: a Kalshi row now gets it from Kalshi's position too, not only from a bet saved on this device.
- **This puts back, reworded,** the grey line taken off this morning ("a bet shows on its own row only"). Then it was on the player's first row only and named no amount per slip.
- **Not changed**: the Bet button's amount on those rows is still that row's own QK $; money on his other slips is not taken off it. Boards where every row is its own card (NFL, NBA Team) have no such line.
- **Checked**: the page's script parses. **Not checked**: in a browser.

### Kalshi scan: the Bet button stakes the QK $ less what is already on the slip
Max, 11-25 (Stafford 34+ attempts + 22+ completions, QK $446 with $135.55 already on): bet the recommended less what we have outstanding.

- **Change** (`kbetStake`, `kbetOn`, `kbetFull` in `public/nba_scan.html`): one press stakes the row's QK $ minus what is on that slip, and the button reads **Bet $305 more at 2.35x**. What is on is the larger of Kalshi's own figure for the position (dollars in) and this device's note of bets on the slip, so a bet Kalshi's list has not caught up with is not placed twice.
- **Once the QK $ is on**, the button reads "QK $446 is on · bet a typed stake" and a press places nothing unless a stake is typed in the opened row. A typed stake is bet as typed, as before.
- **Not counted**: a position on the No side of the combo, and bets on the player's other slips.
- **Checked**: the page's script parses, and the three functions on five cases (nothing on, Kalshi and the device both, Kalshi only, over the QK $, No side). **Not checked**: in a browser, and no bet was placed.

### A modelled leg outside its own book takes the book's fair value, not its edge
Max, 11-25 (Kalshi Pts + 3s, Yaxel Lendeborg): these FVs are really odd. 20+ points + 3+ threes * showed fair +225 (30.8%) while 3+ threes alone was 27 / 30 on Kalshi and 25.5 / 30.5 on Novig: a slip likelier than its harder leg.

- **Cause**: a starred leg is shifted from Novig's main line by the Ladder's model, then held under the line's ask and over its bid. The model put 3+ threes at 0.349 from his 2+ line (56%), above the whole book, so it was held at the ask: the most optimistic value the book allows.
- **Change** (`inside` in `scan.py`, used by `shifted` there and `shift_leg` in `scan_kalshi.py`): where the line has both a bid and an ask and the model falls outside them, the leg takes that book's own fair value (worst-case devig), 0.282 here. A model inside the book stands, and a one-sided book is still only a ceiling or a floor. Applies to every starred row: the Kalshi NBA boards and the Novig NBA Ladder.
- **Effect here**: 20+ points + 3+ threes at 20+ 62% goes from about +225 to +282, so 3.29x reads about -14%, not +1%.
- **Checked**: the helper on eight book shapes (outside above, outside below, inside, one-sided, no book, crossed); a Kalshi Pts + 3s pass with no prices asked still lists its 12 modelled slips. **Not checked**: a priced pass, the Ladder board live. Rows on the boards keep their old fair values until their next pass.
- **Not changed**: the first row (25+ points + 2+ threes, +222) is right as arithmetic; its points leg is Kalshi's own untraded 5c book (the ~).

### Novig scan: a bet shows on its own row only
Max, 11-25: remove from Novig too (after the Kalshi strip).

- **Change** (`betLine` in `public/nba_scan.html`): the grey line on a player's other row ("$159 on another slip of his: 3+ receptions · 25+ receiving yards") is gone. It was the one place the Novig page showed a bet off its own row; the strip above the board went on 11-18. The green "✓ You bet" line on the bet's own row is unchanged.
- **Checked** in a phone-sized browser: the page loads and draws its rows with no error. **Not checked**: with a saved bet on the page.

### Kalshi scan: the "On Kalshi" strip above the board is gone
Max, 11-25 (screenshot, the strip of twelve combos circled): always hide this; bets should show in their own row only.

- **Change** (`public/nba_scan.html`): the strip listing every combo held on Kalshi is removed. A held combo still shows on its own row ("On Kalshi: $171.29 in, pays $475"), read from Kalshi once a minute and after a bet, as before.
- **What no longer shows anywhere**: a combo you hold whose row is not on the board (not fetched yet, another tab, or its game has started), the total staked, and the "could not be read" message when Kalshi's positions fail to load.
- **Checked** in a phone-sized browser with stand-in positions: no strip, the held row carries its line, a held combo with no row shows nothing.

### Novig scan: a Rescan top 10 button
Max, 11-25: a lot of weird pings (Sam LaPorta U4.5 receptions + U44.5 yards on the board at 2.91x, 7 seconds old, and 2.17x on Novig's slip); add a rescan top 10 button.

- **What the pings were**: Novig's quote on that slip, asked 30 times over 90 seconds, sat at 0.44 (2.17x), then 0.328 (2.89x) for about 30 seconds, then 0.44 again. Two prices take turns, a quote's 30 seconds each; a pass shows whichever it caught. ARIZ -5.5 + Over 156.5 at 10.36x (fair +340, right on Novig's own books) is likely the same: its four corners summed to 0.73.
- **Change** (`requoteTop` in `public/nba_scan.html`): **Rescan top 10**, beside Auto-scan, prices the ten best rows on screen again one after another (each row's own refresh, in turn), on any tab and with the filters as set. The button counts them off and stops when pressed again. The ten are the ones on screen when it is pressed.
- **Also**: a row's refresh button now spins on the All tab while it is priced (it compared two different keys there).
- **Checked** in a desktop and a phone-sized browser with stand-in server answers and 18 real CBB rows marked above fair for the test: ten asked in screen order, one refused row does not stop the rest, a second press stops it. **Not checked**: against the live server.

### Kalshi scan refused with 401: the page now says which variable is wrong
Max, 11-25: a screenshot of the Kalshi page, "Scan failed: Kalshi is refusing this key's requests: 401 authentication_error We could not authenticate your request".

- **Cause**: on Kalshi's side or in Railway's variables, not in the code. Kalshi's answer carries a `details` field with its reason, which the scanner dropped.
- **Change** (`call` and `refused_fix` in `scan_kalshi.py`): the reason is kept in the message, with the fix for the two it names: `NOT_FOUND` (Kalshi has no key with the id in `KALSHI_KEY_ID`) and a signature mismatch (`KALSHI_PRIVATE_KEY` is not that key's private key).
- **The "On Kalshi" strip** keeps the last list it read when a read fails, so the positions in the screenshot do not show the key working.
- **Checked**: `--check` with a made-up key id and a fresh RSA key prints `... (NOT_FOUND)`; Kalshi's exchange status is up. **Not checked**: the real key (it is only on Railway); the wording Kalshi uses for a wrong signature (`SIGNATURE` is matched from its documented `INCORRECT_API_KEY_SIGNATURE`).

## 2026-11-24 session

### NBA teammates' assists and rebounds, measured again on games to date: still not added
Max, 11-24: look at teammate correlation again (this player gets 2 assists a game from that one; one gets 7 rebounds and one gets 4, and Novig adds too much negative correlation). Update games to date.

- **Games to date**: `public/data/nba_teammate_logs.json` rebuilt through tonight (1,494 games, 2025-26 and 2026-27; the NBA TEAMMATES tab reads it).
- **Measured** (`scripts/nba_mate_research.py`, new; research only, no board reads it): every pair of teammates in every game both played 20+ minutes, each leg "Over his median of his previous 15 games", r the copula correlation of both hitting, ± one standard error.
  - **A's assists + B's points**: +0.07 for any pair. By how many assists A fed B a game in their earlier games together: under 1, +0.06; 1 to 2, +0.08 ± 0.015; 2 or more, +0.12 ± 0.035 (707 pair-games). This season alone: +0.07, and +0.10 ± 0.03 at 1 to 2.
  - **A's assists + B's threes**: +0.07; +0.10 ± 0.02 at 0.75+ three-point assists a game.
  - **Rebounds + rebounds**: 0.00 (+0.006 ± 0.006 on 32,590 pair-games). A line of 6 to 9 with one of 3.5 to 5.5 (the 7 with the 4): -0.01 ± 0.014. Two starters, starter + bench, by position: all within 0.03 of zero.
  - **A pair's own r does not carry over.** For pairs with 40+ games together, r on their odd games against r on their even games correlates -0.07 to +0.07 (150 to 190 pairs a pairing). A pair showing +0.3 on 50 games is what chance gives around the pairing's average.
- **Novig**, three reads tonight on the 8 teams with books open for 11-25 (`--novig`; legs on books to 8c wide): rebounds + rebounds, 61 to 64 slips a read, its price implies r +0.04 to +0.055 at the median (-0.09 to +0.11); assists + a fed teammate's points, 17 to 18 slips, +0.10 to +0.115. It is not pricing these as pulling against each other: it is at the measured number or a little over. After the parlay fee the medians are -11% to -12%. Four slips of about 240 came back above fair (best +3.2%); none did on the next read.
- **What it would take**: the fee is about 7% on a +270 slip, so a slip is +3% only where Novig's r is about 0.15 under the real one. None was.
- **Teammates' points, the slip already on the board**: 8 teams, implied r +0.03 at the median (-0.05 to +0.07), best -5.7%. The -0.12 to -0.15 of 11-16 was not there tonight.
- **The NBA TEAMMATES tab** prices off each pair's raw r by default and lists pairs at |r| 0.20 or more. By the odd-against-even check those rows are mostly chance, so its fair prices for them run long, and Novig looks too low beside them. Not changed (raw was Max's choice, 11-04); the shrunk toggle is the nearer one.
- **Not changed**: any board, any price. **Not checked**: a game-day read (books are tighter and more teams are open); steals and blocks.

### Scanner: one unit is $200
Max, 11-24: let's change units to $200.

- **Change**: the QK $ column on every scanner tab (`UNIT` in `public/nba_scan.html`), the stake in a Discord alert (`ALERT_UNIT` in `novigAlerts.js`) and `--unit` in `scan_kalshi.py` are at $200 a unit; all three were $100. The QK column in units is unchanged: 1.24u is now $248, was $124.
- **The Bet button stakes twice as much.** One press on a Kalshi row stakes the row's QK $, so every press doubles, up to the $250 cap on one bet (`KALSHI_BET_MAX`), which is not changed: any row at 1.25u or more is now bet at $250.
- **Not changed**: the skills' own sizing ($250 a unit in `price.py`, the daily Points + Threes run and tennis; `scan.py`'s `wager` field). If `ALERT_UNIT` is set on Railway, alerts keep that value.
- **Checked**: `scripts/novig_alerts_check.js` passes with the stake line at $120 for 0.60u. **Not checked**: the page in a browser; a press of the Bet button.

### Kalshi Bet button: no $250 cap
Max, 11-24: don't cap at $250.

- **Change** (`NV_KBET_MAX` in `server.js`; `kbetStake` in `public/nba_scan.html`): one press stakes the row's full QK $, or the stake typed, whatever its size. The server's $250 limit on one bet and the page's matching one are gone. The entry above was written with the cap still on.
- **`KALSHI_BET_MAX`** still caps a bet if it is set on Railway: a press over it is refused, not cut down. Unset it for no cap.
- **Still stops a bet**: the price more than 1% worse than the row showed; the slip no longer above fair; no Kalshi passcode; another bet in flight.
- **Checked**: `node --check server.js`; the page's script parses. **Not checked**: a press over $250 on the real exchange.

## 2026-11-23 session

### Kalshi NFL 3-Leg: a new board for three-leg NFL slips
Max, 11-23: can we add 3 leg Kalshi. (Kalshi NBA 3-Leg has been up since 11-21, so this was read as the NFL one.)

- **New tab** (Kalshi NFL 3-Leg, after Kalshi NFL Lines; `kalshinfltri` in `server.js` and `public/nba_scan.html`, `--league nfltri` in `scan_kalshi.py`). Fetch only, behind the Kalshi passcode, with the refresh and Bet buttons, on the All tab.
- **The slips** (`nfltri_candidates`): the NFL tab's three-leg slips (`scan.nfl_tri_candidates`) built on Kalshi's markets. Every prop is a Yes on the milestone beside the player's main line; all three legs pull the same way. Four shapes, each a choice in the tab's filter: three of one player's props (receptions + receiving yards + touchdown; a QB's completions + passing yards + passing TDs); two of his props + a game line; a QB's passing leg + his receiver's + a game line; a QB with one receiver across three props.
- **The game line**: the total, the team's spread, moneyline or team total, or the first half's, on the side that goes with both props (each at r 0.10 or better with it, one at 0.30). The other team covering and an Under are No legs, as on Kalshi NFL Lines.
- **Fair value**: the three-way joint from the three pair r's (`scan.tri_safe`): the player's own r for two of his props, the league-wide role r's across a QB and his receiver or with a line. A QB + receiver + line slip is times 0.95 (`scan.STACKLINE_FIX`, measured 11-15 for the NFL tab). The other three shapes have no such cut, as on the NFL tab; none has been measured for them.
- **Which are asked**: each player leads his three best by lift over unrelated legs (`--per`), at most two of a shape and one of each kind of line; pairs at r 0.25 or better (`--min-r`). 200 slips a pass, the next day of games first, most lift first. No prop Unders. Not asked: a slip where one leg decides another (`nfl_forced`).
- **Refresh and Bet** (`reprice`): a three-leg row is rebuilt from its own three pair r's and its own cut (`tri_fix` on the row; an NBA three-leg row keeps 0.96).
- **Moved, not changed**: the game-line code of `nflline_candidates` is now `nfl_games` and `nfl_line_leg`, shared by both boards. Kalshi NFL Lines builds 180 slips on tonight's books, as it does with the code before the move.
- **Tonight**, built from the live books: 161 slips on 66 players (58 QB + receiver + line, 35 own props, 35 two props + line, 33 QB + receiver on three props), about 13 minutes a pass.
- **Checked**: dry run on the live books; the re-price run on one row of each shape (Kalshi's public book); `node --check server.js`; the tab opened in a browser on a local server with those 161 slips and made-up Kalshi prices: rows, filter and game picker show, no page errors.
- **Not checked**: anything that needs the Kalshi key. No three-leg NFL slip has been asked of Kalshi, so which shapes it will combine is not known (a refused slip shows as a miss with Kalshi's reason). The Bet button was not pressed on one.

### Scanner passcodes: no built-in Kalshi passcode, and a lockout on wrong ones
Max, 11-23 (an email from Kalshi: new sign-in, Mac, Chrome, Louisville KY, 3:37 PM ET): I think we need to up the security on the scanner.

- **The email is not the scanner.** It reports a sign-in to kalshi.com in a browser, with the account's email and password. The scanner never has those: it signs each call with the API key (`KALSHI_KEY_ID`, `KALSHI_PRIVATE_KEY`), which makes no sign-in. Nothing below would have stopped or caused it; that is settled on Kalshi (password, two-factor, a new API key).
- **What was weak here**: the Kalshi boards and the Bet button answered to `yyy` whenever `KALSHI_TAB_KEY` was not set, and `yyy` is written in this repo. Wrong passcodes cost 0.8 s each and nothing else, so either passcode could be guessed at about 100,000 tries a day per connection.
- **No built-in Kalshi passcode** (`NV_KALSHI_ON` in `server.js`): with no `KALSHI_TAB_KEY`, one under 8 characters, or the scanner's own, the Kalshi boards, the positions read, the refresh and the Bet button are off for everyone (423, and the page says why instead of asking for a passcode). **Set `KALSHI_TAB_KEY` in Railway or the Kalshi page stays off.**
- **Lockout** (`nvCheck`): 5 wrong passcodes in 15 minutes from one address and that address is refused for 15 minutes, right passcode or not (429). Counted apart for the scanner's passcode and the Kalshi one, on every route that takes them. A request with no passcode is not a guess. Passcodes are compared in constant time. The address is the one Railway's edge reports (`trust proxy`), not the caller's own `X-Forwarded-For`.
- **No limit on a day's bets** (Max, 11-23: don't add a cap). One was added with this change and taken out the same day; $250 a bet (`KALSHI_BET_MAX`) is the only cap. The bet's log line now carries the caller's address.
- **Page** (`public/nba_scan.html`): both refusals show as a message; the passcode on that device is forgotten.
- **Checked** against the local server: the right passcodes; seven requests with none (no lockout); five wrong then 429 with the right one, for each passcode; the Novig boards still open while the Kalshi passcode is locked out; `yyy` refused with no `KALSHI_TAB_KEY` and with `KALSHI_TAB_KEY=yyy`, on the board and the bet route; the page's three states in a browser. **Not checked**: on Railway. If its edge is more than one hop, every caller shares one address and five wrong guesses by anyone lock everyone out for 15 minutes: the `[passcode]` log line names the address it counted.
- **Not changed**: the rest of the app has no passcode (the DraftKings cookie routes, the screenshot readers that spend the Anthropic key, the correlations upload and rollback). Passcodes are still kept in the browser's storage on each device.

## 2026-11-22 session

### A receiver who is handed the ball: his TD moves less with his QB's passing
Max, 11-22 (the same slip, after the fix below put it at +472): Deebo isn't a traditional WR.

- **What it was**: the role r knew position and targets only. Samuel has 2.0 carries a game this season on 3.8 targets; a rushing touchdown is not a passing one (a back's TD by carries has r 0.00 with his QB's passing TDs), so his anytime TD moves less with Purdy's than a WR's whose touchdowns are all catches.
- **Change** (`rush_share`, `rush_r`, `stack_r` in `scan.py`; all three stack call sites, Novig's NFL board, its three-leg slips and `scan_kalshi.py`): a receiver's rushing share of scoring is his carries and targets a game at the league's touchdowns per carry and per target (WR 0.0385 / 0.0486, TE 0.0781 / 0.0547, nflverse 2017-2026), less the 3% a typical receiver has. His TD is split into a receiving one at the role r and a rushing one at none, and the r used is the one that prices the two together. Passing TDs + TD and passing yards + TD. Under 2% is left alone.
- **Data** (`_box` in `scripts/nfl_fetch_correlations.py`; `public/data/nfl_correlations.json` refetched): WRs and TEs now carry `car_mean`, overall and by season.
- **Who moves**: 57 of 402 receivers, most by little. With a stack r today: Savion Williams 0.47 → 0.37, Samuel 0.47 → 0.37, Barner 0.44 → 0.38, Reed 0.47 → 0.43, Freiermuth 0.45 → 0.41, Malik Washington 0.51 → 0.47.
- **This slip**: r 0.37, 0.162, **+516** (DraftKings +525): about +1.5% at 6.25x, not a play.
- **Not changed**: a TD with a game line (a rushing TD moves with the team total as much as a receiving one). The split is read at even money on the QB's leg and a 25% TD, not at each slip's own prices. Not checked against results: receivers with a carry a game are too few to fit (30 seasons of them, r 0.54 ± 0.19 by the old fit).

### NFL role r's with a touchdown leg were about 0.1 too high
Max, 11-22 (Kalshi NFL: Samuel anytime TD + Purdy 2+ passing TDs, fair +430, +17.9% at 6.25x; DraftKings had the slip +525, Fanatics +465): this FV seems wrong?

- **The legs were right.** Kalshi's own books at the time: Samuel's TD 22 / 23 with 19,000 contracts bid and 250,000 traded, Purdy 2+ 52 / 53. 0.225 and 0.525 at r 0.569 is 0.186, the +430 on the card.
- **The r was not.** `fit` solved r from each group's own hit rates (one receiver with one QB in one season, about 12 games), as if those were the true rates. A touchdown rate read off 12 games is 1 in 12, 2 in 12 or none, and the joint's excess over a x b is curved in the rates, so the equation needs a higher r on noisy rates to reach the same count of games both hit. On made-up seasons with a known r it returned 0.43 for 0.35, 0.55 for 0.45 and 0.68 for 0.57. Legs cut at the group's median are not affected (the rate is one half by construction).
- **Ruled out first**: his carries (WRs with a carry a game fit 0.46 to 0.54, too few games to tell apart) and the matchup already being in both legs' prices (fitted within games of like implied team total, r is no lower).
- **Change** (`fit_groups`, `Seasons`, `rates`, `tally` in `scripts/nfl_stack_correlations.py`; `check` reads off the same simulated seasons): r is solved by simulation. Seasons of the real groups' lengths are drawn at a trial r, a counted leg's true rate from the spread of rates the bucket's groups show beyond chance, a median leg cut at each made-up season's own median, groups dropped by the same rule; r is the one whose made-up seasons show the real groups' games both hit beyond n a b. On made-up seasons it returns the r put in (0.30 / 0.45 / 0.60 came back 0.28 to 0.32 / 0.45 / 0.59 to 0.60). Lines fitted in bands of the spread (moneyline, sides) pool 50+ games a cell and keep the equation.
- **What moves** (`public/data/nfl_stack_correlations.json`, regenerated): passing TDs + a receiver's TD, WR by targets 0.57 / 0.60 / 0.63 → 0.47 / 0.52 / 0.55 (at 3+: 0.45 / 0.54 / 0.54 → 0.37 / 0.47 / 0.48), TE 0.52 / 0.58 → 0.44 / 0.50. Passing yards + his TD 0.23 → 0.20. Passing TDs with the team total 0.68 → 0.60 (3+: 0.82 → 0.71), with the Over 0.62 → 0.55. A TD with a game line 0.24 → 0.20 on average. Yardage, reception and carry pairs 0.01 to 0.02. The fit takes about two minutes, from seconds.
- **This slip**: r 0.473, 0.175, **+472**; at 6.25x that is +9%, not +18%.
- **Not changed**: `STACKLINE_FIX` (x0.95 on a QB prop + receiver prop + game line) was measured against the old r's and not measured again; with lower pair r's it now errs toward a longer fair. A player's own pairs (`nfl_fetch_correlations.py`, receptions + TD and the like) are fitted another way and were not looked at.

### A thin Kalshi book can't price a leg outside Novig's bid and ask
Max, 11-22 (Kalshi NBA: Stirtz 15+ points + 4+ assists, fair +487, +79.9% at 10.56x; the books had each leg +233 and the slip +535 to +975): FV doesn't seem right.

- **What it was**: both legs were read too high off Kalshi books minutes old. His props opened late (points 3:47 PM, assists 4:27 PM). About 4:37 the 15+ points book stood 38 / 41 on a few contracts, so the leg read 0.39 (Novig's 14.5 was wider than 4c, so it had no say); 4,900 contracts then traded and it settled at 27 / 28. The 4+ assists leg was modelled from Novig's 2.5 (0.254) and raised to 0.30 by one contract bid at 30 on Kalshi. At r +0.28 that is about 0.17; off the books at 4:55 (0.274, 0.278) it is 0.109, +815.
- **Change 1** (`two_books` in `scan.py`; `pick_leg` in `scan_kalshi.py` passes Novig's row whatever its width): a Kalshi book under 500 contracts that prices a line alone is held inside Novig's own bid and ask on that line, however wide. Both sets of NBA boards.
- **Change 2** (`shift_leg` in `scan_kalshi.py`): Kalshi's bid and ask bound a modelled leg (*) only with 500 contracts on them, or where Novig has neither on the line.
- **Checked**: the 4:55 books with Kalshi's 4:37 prices put back read +538 before and +842 after, with both legs under 30%, so the slip is not asked. Live dry runs: 144 slips on Kalshi NBA, 111 on Pts + 3s, 61 on 3-Leg; the alert checks pass. Novig's book at 4:37 was not saved, so the row's exact +487 was not reproduced.
- **Not changed**: the refresh and Bet buttons on a Kalshi row still re-read the legs off Kalshi's book alone (`reprice`), thin or not. A row from a book that has since moved is still stale until refreshed; this one was 11 minutes old.

### Kalshi's book counts beside Novig's only with real size on it
Max, 11-22: which one is better? Can you see liquidity on them?

- **Both show size.** Novig's catalog gives the size on each side's best bid and the market's volume; Kalshi's market list gives the size on its best bid and ask (`yes_bid_size_fp`, `yes_ask_size_fp`) and its volume, and its order book every level, without a key.
- **What it shows**: Klay 15+ points on Kalshi was 50 / 51 with 7 contracts ($3.50) on the bid, the next bids 47 at 49 and 119 at 48, and 150 contracts traded. Novig's 14.5 had 9,500 on the Over bid, 57,000 on the Under bid and 87,000 traded. Over the slate, lines near even money with a tight book: Kalshi's thinner side a median 23 contracts (320 of 351 under 200) and 36 traded; Novig's a median 3,700 and 43,000 traded. Kalshi's books are a cent wide because of a few contracts, so "the tighter book" (11-16) was reading the smaller market.
- **Change** (`two_books` in `scan.py`, `KALSHI["size"]`; `kalshi_props` in `scan_kalshi.py` carries the size): Kalshi's book is weighed against Novig's (tighter wins, averaged within a cent) only with 500 contracts or more on the thinner side of its best bid and ask. Under that, Novig's book is the fair value where Novig has a tight one. A line Novig has no tight book on is still priced off Kalshi's, thin or not, as before. One rule, both sets of boards, and the refresh.
- **What moves**: Kalshi-board NBA rows whose legs came off Kalshi's book go back to Novig's; today 141 legs on Novig, 98 on Kalshi (lines Novig has no tight book on), 3 averaged, and the same number of slips. Klay reads +132 on both.
- **Not changed**: NFL and the game-line boards on the Kalshi side (their own copies of the 11-16 rule, no size test). 500 is a judgement, not fitted.
- **Checked** live: `scan_kalshi.py --dry --league nba3` and `scan.py --tier 1` both give Klay 0.49 / 0.52 off Novig; the alert checks pass.

### One fair value for a slip on the Novig and Kalshi NBA boards
Max, 11-22 (Klay Thompson 15+ points + 4+ threes: +132 on the Novig board, +125 on the Kalshi one): how do we prevent this?

- **What it was**: the two boards read the legs off different books. The Kalshi boards take the tighter of Novig's book and Kalshi's own on each line, averaged where they are within a cent in width (11-16). The Novig boards read Novig's book alone. Klay's 15+ points was 0.492 on Novig (2.5c wide) and 0.505 on Kalshi (1c wide), his 4+ threes 0.522 and 0.535: the same r (+0.89) gives +132 and +125.
- **Change** (`two_books`, `kalshi_blend` in `scan.py`; `pick_leg` in `scan_kalshi.py` now calls the same `two_books`): the Novig NBA, NBA Ladder and NBA Team boards read Kalshi's open props once a pass (no key needed) and price every line Kalshi also lists by the Kalshi boards' rule. A line Kalshi does not list (18.5, 11.5) stays on Novig's book. The refresh button re-reads both books for such a leg.
- **What moves**: Novig-board fair values on round-number lines, by a point or so of probability a leg where the two books disagree; near tip most such legs now come off Kalshi's 1c book. A Novig line wider than 4c that Kalshi has tight is now priced, where it had no fair value before.
- **Still different**: the two boards scan at different times, so a row 8 minutes old and one 2 minutes old can differ by whatever the legs moved. Refresh brings either to now.
- **Not changed**: NFL (the Kalshi NFL board has the same two-book rule, the Novig NFL board is still Novig's alone), and the price.py slip pricer.
- **If Kalshi can't be read**, the pass says so on stderr and prices off Novig alone, as before.
- **Checked** live: Klay's row from `scan.py --tier 1` reads +125, the same as `scan_kalshi.py --dry --league nba3`; a 33-quote pass finished; `--requote` on a row with Kalshi-priced legs returned a row. Not looked at in the browser.

### Novig's parlay fee: the app has moved to the new one
Max, 11-22 (two slips a little above their rows: Herbert 2.91x beside 2.89x, Lawrence 2.86x beside 2.84x): see if they changed their fees.

- **What the slips say**: Lawrence U30.5 attempts + U19.5 completions was quoted 0.330 on the board four minutes before the slip and 0.330 again when asked just after it. At 0.330 the old fee is 2.840x and the new one 2.857x; the slip showed 2.86x. Herbert U18.5 completions + U200.5 passing yards: a 0.324 quote 47 seconds old, old fee 2.891x, new 2.907x, slip 2.91x.
- **Change** (`FEE_RULE`, `FEE_RULES` in `novig.py`): the new fee. It is now written as the fee page has it, 0.038 x -log2(price) x stake; the 0.055 x -ln(price) used on 11-18 was a rounding of that and read $12.66 on $100 at 0.10 where the page says $12.62.
- **What moves**: slips shorter than about +270 pay a little more than the boards said (about 0.6% here), longer ones less (a 0.133 quote: 6.77x, not 6.92x).
- **Not known**: when between 11-19 and today the app switched. Long slips on the boards were over-read since then.
- **Checked**: the rule gives the page's three examples ($3.80, $7.60, $12.62). $100 on the Lawrence slip paid $285.67, the new fee at a 0.330 quote to the cent (285.6675); the old fee at 0.330 is $284.00 and at 0.328, the nearest it comes, $285.68.
- **Rows already on the boards** keep the old fee's numbers until their next pass or refresh.

## 2026-11-21 session

### Kalshi boards: slips that got no price are counted, with the reason
Max, 11-21: am I out of scans???

- **Not known from here**: there is no Kalshi key in this session, so the account's use of its 5,000 new combos a week can't be read, and the script still does not count them.
- **Cause of not being able to tell** (`startNovigScan` in `server.js`): a slip Kalshi gave no price for was dropped along with Kalshi's reason, so a pass where every ask failed looked like an empty slate.
- **Change**: the server counts each pass's misses by reason and the page prints them under the status line ("No price for 91 of 91 asked: 91 × ..."), the three most common. A Kalshi board where every slip missed says so in place of "no player has two Novig books tight enough". A used-up weekly limit, a refused request for quote, a combination Kalshi won't make and "no maker answered" each read differently there.
- **Checked**: `node --check server.js`; the page's script parses. Not opened in a browser, not run against Kalshi.

### NBA boards empty: today's data refresh wrote a file with no players
Max, 11-21 (screenshot, 12:33 PM: Kalshi Pts + 3s, "Saved from 12:33 PM · 0 combos", "Nothing to price right now"): why not working.

- **Cause**: the daily data refresh ran at 12:10 PM CT (commit `213a7ea`) and ESPN gave it no players, so it wrote `public/data/nba_correlations.json` with 0 players over yesterday's 626. Every board that reads a player's numbers from that file (the Kalshi NBA boards, the Novig NBA tab, the NBA correlations page) then had nobody to price. Not the three-leg change.
- **Fix now**: yesterday's file (11-20, 626 players) is put back. It lacks last night's games; tomorrow's refresh adds them.
- **So it can't recur** (`scripts/nba_fetch_correlations.py`): a full run that finds under half the players the file already has, or under 100, stops and leaves the file as it is. The workflow step is marked `continue-on-error`, like the other refresh steps, so the rest of the day's data is still committed.
- **An empty pass says why** (`scan_kalshi.py`): an NBA props pass with no slip to ask now stops with the counts (players with open Kalshi props, how many are in the data, Novig's prop markets), shown as "Scan failed: ..." in place of the Novig tab's "no player has two Novig books tight enough". A failed read of a Kalshi series (`kalshi_props`, `_markets`) stops the pass with Kalshi's answer; it was taken as "no markets".
- **Checked**: with the file restored, dry runs on the live books build 91 slips on Kalshi Pts + 3s, 68 on NBA 3-Leg, 106 on Kalshi NBA, 60 on NBA Lines; with the empty file they built 0. A run against a wrong Kalshi address stops with the reason. The fetch script compiles; its new stop was not exercised against ESPN. Not run on the server.

### Kalshi NBA 3-Leg: a new board for three legs on the high scorers
Max, 11-21: can we add 3 leg NBA for high usage guys where everything correlates, like Wemby and Luka; for Kalshi.

- **New tab** (Kalshi NBA 3-Leg, after Kalshi NBA; `kalshinbatri` in `server.js` and `public/nba_scan.html`, `--league nbatri` in `scan_kalshi.py`). Fetch only, behind the Kalshi passcode, with the refresh and Bet buttons, on the All tab.
- **Who**: every player whose main points line is 19.5 or higher (`--tri-pts`; Novig's main line, or Kalshi's milestone nearest even money). The data has no usage rate, so the points line stands in for it.
- **The slips**: his points with two of rebounds, assists and threes, Yes + Yes + Yes on the milestones beside his main lines, where all three pair r's are above 0.03 (`--tri-r`). Each is also asked with the points leg on the milestone the other side of his line. Not asked: a threes leg that forces the points leg, any leg under 30%, and rebounds + assists + threes without points (lift over unrelated legs about 1.2).
- **Fair value**: the three-way joint from the three pair r's (`scan.tri_safe`), times 0.96 (`TRI_FIX`). Measured today on 56 players averaging 19+ points, three seasons, each season cut at his own median lines: points + rebounds + assists hit 672 times against 708 modelled (0.95), points + rebounds + threes 811 against 821 (0.99), points + assists + threes 755 against 787 (0.96). The Novig NBA tab's star three-leg slips do not have this cut.
- **How related the legs are**: points with threes is 0.5 to 0.8; every other pair is 0.05 to 0.3. A slip with threes hits about 1.6 times as often as unrelated legs, points + rebounds + assists about 1.3.
- **Refresh and Bet** (`reprice`): a three-leg row is rebuilt from its three pair r's and the same cut.
- **Tonight**, built from the live books: 77 slips on 17 players (48 at the first milestones), about 7 minutes a pass.
- **Novig's price on nine of them** (keyless quotes, before the 4% cut): one above fair (Maxey 25+ points, 4+ rebounds, 6+ assists, +9.5%, about +5% after the cut), two at about zero, six at -1% to -14%. The run was stopped there; it says nothing about Kalshi's makers.
- **Checked**: `node --check server.js`, the page's script parses, dry runs of the new board and of Kalshi NBA on the live books.
- **Not checked**: anything that needs the Kalshi key. No three-leg slip has been asked of Kalshi, so whether it will combine three props of one player is not known (a refused slip shows as a miss with Kalshi's reason). The tab was not opened in a browser. Refresh and Bet were not run on a three-leg row.

### Tennis scan: Pinnacle is the sharp price
Max, 11-21: for tennis, use pinny as sharp.

- **Change** (`tennis.py` in the novig-tennis-scan skill; new `pinnacle.tennis()`): every leg's fair value is Pinnacle's no-vig price: the moneyline from its match, the total and game spread from its "(Games)" child match, half-game lines only. Novig's own books are no longer read for a fair value, and a Novig market needs no book to be asked. A match Pinnacle doesn't list, or a line it doesn't price, is left out and named.
- **The fit is per slip**: the model is fitted to Pinnacle's moneyline and to the slip's own total and spread, where before it was fitted once at the match's main lines and read off for the others. The model now only says how the two legs go together.
- **Pairing a match with Pinnacle's**: both players by first initial and surname, starts within six hours (tennis start times drift), and where Novig has a moneyline book, Pinnacle's price within 8 points of it.
- **This morning** (7:03 AM CT): 14 of Novig's 31 singles matches are on Pinnacle; the 17 left out are qualifying rounds. 82 slips priced, one above fair: Alcaraz v Shelton, Shelton +3.5 games + Over 22.5 at 2.55x against a fair +128, +11.9%. Median -9.4%.
- **Alcaraz -3.5 + Under 22.5** (Max's slip at 7:00, 2.80x in the app): fair +151 on Pinnacle's prices (+148 on Novig's books a few minutes earlier). The scan's own ask of it at 7:04 came back 2.32x, -7.7%.
- **Checked**: the lint; every match's pairing read by eye; the pass above. The results check (`tennis_model_check.json`) is unchanged and still feeds the cut.

## 2026-11-20 session

### Kalshi NFL: Unders, QB + teammate stacks, and a new Kalshi NFL Lines board
Max, 11-20: also let's expand NFL. (Taken as the Kalshi NFL board, which asked only one player's own pairs, Yes + Yes.)

- **Kalshi NFL** (`nfl_candidates` in `scan_kalshi.py`) now asks what the Novig NFL tab asks of one team's players:
  - **Unders**: each own pair again as Under + Under (No on the same two markets), at the same correlation. Not where a leg is under 1 reception or the like (that leg decides the other).
  - **Stacks**: a quarterback's passing leg with one of his receivers' (passing yards + receiving yards, passing TDs + his TD, completions + receptions, passing yards + his TD), at the league-wide correlation for a receiver with his targets a game, 0.25 or better, each receiver's two strongest, as Overs and as Unders. And the quarterback's attempts or passing yards against his back's carries or rushing yards: one Over with the other's Under, both ways.
  - A touchdown leg is the anytime one only (a 2+ touchdowns milestone could be taken before, where the anytime one had no book).
- **Kalshi NFL Lines** (new tab; `nflline_candidates`, `--league nflline`): a player's prop with a game line on the side that goes with it, and his Under with the other side. The lines: game total, his team's spread, moneyline and team total, first-half total, spread and winner. Kalshi lists all of them for the NFL. The correlations are the Novig NFL tab's (`scan.line_r`: by position and targets or carries, and by his team's side of today's spread), asked at 0.30 or better: his two strongest over the total, spread and team total, and his best with each kind of line.
  - The other team covering and an Under are No legs; the other team winning is Yes on its own market. A line leg is priced off the tighter of Novig's book on that line and Kalshi's own. A first-half winner leg is Kalshi's book alone: Kalshi's loses on a tie at the half.
- **This week**, built from the live books: Kalshi NFL 1,262 slips on 160 players in 12 games (467 own Overs as before, 461 own Unders, 160 stack Overs, 174 with a stack Under); Kalshi NFL Lines 624 slips on 97 players. A pass still asks 200, and now takes the next day of games first and, within it, the strongest correlation first (it was earliest kickoff first); `--max 0` asks all, `--no-unders` leaves the Unders out.
- **Teams**: Kalshi writes JAC and WAS where Novig and the data write JAX and WSH. A player whose Kalshi ticker is not his team's in the data gets no stack and no line slip.
- **The page**: both tabs have a filter for Unders and for each kind of slip, and a card is headed by its best row.
- **Checked**: the lint, `node --check server.js`, the page's script parses. Dry runs of both boards on the live books, one slip of every kind read through: the right market, the right Yes or No, the right team (a quarterback's attempts with the other team covering, a back's carries with his own). Both tabs opened in a browser against a local server with Kalshi's answers replaced by made-up prices: rows, filters, open rows, no script errors. Those passes asked Novig for a real quote on about 90 slips.
- **Not checked**: anything that needs the Kalshi key. No new slip has been asked of Kalshi: whether it will combine a prop with each kind of line, or a No leg with a No leg, is not known (a refused slip shows as a miss with Kalshi's reason). The Bet button has not been pressed on a row with a No leg on these boards. Kalshi NBA Lines' code was not touched.

### Kalshi CFB: a new board on the Kalshi page
Max, 11-20: can you add CFB to Kalshi.

- **New tab** (Kalshi CFB, after Kalshi CBB; `kalshicfb` in `server.js` and `public/nba_scan.html`, `--league cfb` in `scan_kalshi.py`): the CFB tab's slips asked as Kalshi combos. Fetch only, behind the Kalshi passcode, with the Bet button, like the other Kalshi boards.
- **The slips** are the Novig CFB board's, up to ten a game: underdog's moneyline + Under (main line and the Under nearest +230), those with the underdog's team total Over, favourite's spread + Over, underdog's spread + Under, underdog's spread + his team total Under, favourite's team total Under + Under, both team totals Under, favourite's first-half spread + his spread, first-half Under + Under. Kalshi lists all of these for college football (winner, spread, total, team total, first-half spread and total).
- **Fair value** is the CFB tab's: each leg is Novig's own book on that line, the correlation from the same two-score model (`scan.cfb_candidates`, now called with a test for which lines may be used). A leg is only put on a line Kalshi lists too, so a slip sits on the line nearest even money that both have (Kalshi's are all half points). Kalshi's own books are not used for fair value. They could be on game day: on tonight's lines near even money for Saturday's games the median Kalshi book is 1 cent wide and 84% are inside 5 cents (next week's are 10 to 30 cents).
- **Yes and No**: a favourite's spread, an Over, a moneyline are Yes legs; the underdog's spread is No on the favourite's "wins by over", an Under is No on the Over.
- **Matching a game**: by the day in Kalshi's ticker and both teams, by code or by name; a look-alike counts for less than an exact code or name ("South Carolina St." scored 0.9 against "North Carolina State" letter for letter), and a game is left out when a second Kalshi game comes close. Kalshi's start times were not usable (off from Novig's by anything from 4.5 hours early to 6 hours late).
- **Tonight**, built from the live books: 536 slips on 59 games, every game on the Novig CFB board matched to its Kalshi game, all 59 read through by eye. A pass asks 200 slips, soonest games first (about 15 minutes); `--max 0` asks all.
- **Refresh and Bet** on a row ask Kalshi again at the fair value from the last Fetch, as on Kalshi CBB (the legs are priced off Novig and are not re-read): press Fetch before betting.
- **Checked**: the lint, `node --check server.js`, the page's script parses. The page opened in a browser against a local server on the new tab, with Kalshi's answers replaced by made-up prices (66 rows; the kind filter, the open row, the Novig price beside each row, no script errors). That pass asked Novig for a real quote on each of those 66 slips.
- **Not checked**: anything that needs the Kalshi key (there is none here). No slip has been asked of Kalshi, so it is not known that Kalshi will combine every pairing (two legs on one team's total and the spread, or a first-half leg with a game leg, may be refused; a refused slip shows as a miss with Kalshi's reason), or what its makers pay. The Bet button has not been pressed on this board.

### Kalshi NBA Lines, Kalshi CBB: a card is headed by its best row
Max, 11-20: why is this one hidden under the bad one (Naz Reid 30+ PRA · CHA +7.5 at +3.5%, folded under his -3.0% row).

- The card's head was picked as on the Points + Threes boards: the tier-1 row whose second leg is nearest 50%. On these two boards every row is tier 1, so that was an arbitrary row, and the card sorted by its EV. Now the head is the player's (or game's) best row, so the card sorts by its best price (`public/nba_scan.html`).

### Tennis model checked against 36,435 real matches; the data is saved
Max, 11-20: check vs real results. Save data.

- **Data** (`public/data/tennis_matches.json`, 0.9 MB): every completed best-of-three ATP tour match from 2005 to this week, 36,435 of them, each with its set scores, surface, year and the favourite's chance to win. Source: TennisMyLife's TML-Database on GitHub (ATP results; its terms allow non-commercial use only). It has no odds, so the favourite and his chance come from an Elo rating run forward from 1990 that never sees the match it rates. Left out: retirements, walkovers, Davis Cup, matches with a deciding match tiebreak, players' first 20 matches.
- **The check** (`scripts/tennis_model_check.py`; results in `public/data/tennis_model_check.json`): matches grouped by the favourite's chance (eight groups, 3,000 to 6,200 matches each). In each group the model is fitted as the scan fits a match, to how often the favourite won, went over the middle total and covered the middle game spread; then its joint for each of the scan's slips, on those lines and the ones either side, is set against the share of matches where both legs hit.
- **Game spread + total slips** (the ones that were plays): the model's fair value is within 3% of the count on average in every group. Underdog + games with the Over: -5.0% to +3.0% by group, the worst single line +6.0%. Favourite - games with the Under: -4.1% to +2.4%, worst -7.6% (a minus is the model under the count). Standard error about 2 points a line.
- **Moneyline + total**: favourite + Under -4.1% to +3.1%. Underdog + Over runs too high against strong favourites: +5.8%, +4.7%, +7.8%, +7.7% in the four groups from 70% up.
- **Three-setters**: the model is within 2.4 points of the count in six groups of eight (the 50-55% group 43% against 39%, 55-60% 34% against 37.5%).
- **Change** (`trim` in `tennis.py`): where the model ran high for a kind of slip at that strength of favourite, the scan divides its fair value by that much; where it ran low nothing is added. At an 81% favourite: 3.0% off underdog + games with the Over, 2.1% off favourite - games with the Under, 7.8% off underdog moneyline with the Over. Under 70% the cut is nothing or close to it.
- **This morning's Alcaraz v Cobolli slips with the cut**, at the prices Novig paid then: Cobolli +4.5 + Over 21.5 fair +166, +13.3% (was +159, +16.7%); Alcaraz -4.5 + Under 21.5 +6.2%; Cobolli +4.5 + Over 20.5 +6.0%; Alcaraz -4.5 + Under 20.5 +4.0%. All four still above fair.
- **What the check is not**: a group mixes many players of different serve strength, which one match's fit never has, and its favourite is an Elo rating, not a market price. Hard and clay apart give the same picture with wider errors (in the file); grass has too few matches for a group. Tour matches only: no Challengers and no WTA, which are most of what Novig lists.
- **Not downloaded**: tennis-data.co.uk (odds with scores) refuses the request, and Jeff Sackmann's repositories could not be reached from here.

### Tennis scan saved as a skill; no tennis plays this evening
Max, 11-20: can you see if there are any more tennis plays? Save skill.

- **New skill** (`.claude/skills/novig-tennis-scan/`: `tennis.py`, `SKILL.md`): the tennis look from this morning as one script. It fits a score model (points won on serve, with a match-to-match swing in the gap between the players) to each best-of-three singles match's moneyline, main total and main game spread on Novig, and asks game spread + total and moneyline + total slips against it, once each.
- **This evening** (3:01 PM CT, 11 Challenger and WTA matches with tight books, 68 slips): none above fair, best -2.3% (Gorzny -1.5 games + Under 23.5), median -15%.
- **Not on the dashboard**: it is a script and a skill, not a board.
- **Checked**: the lint; the fit on this morning's Alcaraz v Cobolli prices (3 sets 28% to 31% across the kept fits, the table sums to 1); the pass above. The model is still not checked against results.

### Kalshi Scan: a board clears when Fetch is pressed
Max, 11-20: for Kalshi, I want the board to clear when I hit Fetch.

- **Change** (`startNovigScan` in `server.js`): a pass on a Kalshi board empties that board as it starts, and the rows come back as Kalshi answers. Before, the last pass's rows stayed at their old prices until the new pass reached each one, and one it no longer asked went only when the pass finished.
- **A stopped pass**: the rows it reached are on the board; the rest are gone, where they used to stay at their earlier prices. A pass that fails to start clears nothing.
- **Unchanged**: the Novig boards, and the other Kalshi boards while one is fetched.
- **Checked**: `node --check server.js`. Not run against Kalshi (no key here).

### Novig soccer: a corners or goals leg needs no Novig book
Max, 11-20 (from the check below: a line Pinnacle prices was skipped where Novig's book was one-sided): fix soccer. No need for both sides.

- **Change** (`soccer_candidates` in `scan.py`): a corners or goals market is used whether or not Novig has a bid on both sides of it. Its fair value was already Pinnacle's; Novig's book was only a condition for looking at the line.
- **Still needed**: a two-sided Novig book on each team's win market. That is how the favourite is told from the underdog and how the match is checked against Pinnacle's (same kickoff, names, and a win price within 6 points).
- **Today**, built from the live books: 137 slips on 54 matches, 21 of them (8 matches) with a leg Novig has no two-sided book on. Those were not asked before.
- **Novig prices them**: six such slips asked, all quoted. Bournemouth v Nottm Forest's three +0.2% to +2.4%; Liverpool v Man Utd -59% and -34%; Brighton v Hull -24%.
- **The page**: a row's books line says "none" for such a leg, and the leg's note reads "Novig has no two-sided book" beside Pinnacle's price. No soccer row is marked rough: every leg is Pinnacle's price.
- **Checked**: the lint, the alert checks, the page's script parses. A full pass was not run and the page was not opened on such a row.

### A check of tonight's changes for bugs
Max, 11-20: can you check for any bugs.

- **No bug found in what runs.** Fixed: three notes that still described the old behaviour (the skill's soccer paragraph, two comments on when alerts are sent) and one dead line on the page (a row's "settled over N asks").
- **Checked**: `scan.py` and the correlations script lint clean. A real soccer pass, stopped at 48 of 119 slips: every leg on Pinnacle's price, none marked rough, no underdog-to-win slip under 26%, rows from six leagues. Pinnacle made to fail: the pass stops with the message, which the server shows as the board's error. `--fetch-americas`, not run before, run for 2026: 510 MLS and 311 Liga MX matches, every row identical to the committed files. The page opened in a browser against a local server on the Soccer, CFB and All tabs: no script errors, the new notes show, nothing about Discord.
- **Not bugs, but they follow from tonight's rules**:
  - Auto-scan switched on with **Wide books** ticked sends no Discord alerts at all: wide passes never alert, and Auto-scan is now the only way alerts go out.
  - Anyone with the scanner's passcode can switch Auto-scan, and so the Discord alerts, on or off.
  - A soccer leg needs a two-sided Novig book as well as Pinnacle's price; a line Pinnacle prices where Novig's book is one-sided is still skipped.
- **Not checked**: the live server; a real webhook; a phone.

### One button for the page and for Discord
Max, 11-20: yes. One button for dashboard and Discord. Should be the same.

- **Change** (`nvAlert` in `server.js`): Discord alerts are sent only while Auto-scan is on. With it off nothing is sent, the rows of a Fetch or of a row's refresh included (after the entry below, those still alerted).
- **So**: Auto-scan on, the server prices the boards and Discord gets the plays; off, neither happens. A Fetch with it off fills the page only.
- **Unchanged**: wide-book passes and the Kalshi and DK boards never alert; NBA Ladder and NFL Ladder are Fetch only, so their rows alert when fetched with Auto-scan on.
- **The page**: the button's hover text says the server prices nothing by itself with it off. It still says nothing of Discord.
- **Checked** on a local server, alerts in dry run with the bar at 0%: a CFB Fetch with Auto-scan off priced 133 rows, 32 above fair, and logged no alert; rows priced after Auto-scan was switched on were logged within 10 seconds. The alert checks pass.
- **Not checked**: on the live server, or with a real webhook.

### Auto-scan is the only thing that starts passes
Max, 11-20 (the page at 2:00 AM, Auto-scan off, "soccer scanning 25 / 111"): auto scanner isn't on but it keeps pulling lines. Then: make the Auto-scan button the only thing that starts passes.

- **What it was**: the Discord alert job. Since 11-19, with alerts on and Auto-scan off, the server priced the alert boards in turn by itself so there was something to alert on. Nothing on the page said so (Discord is kept off the page).
- **Change** (`nvCyc` in `server.js`; `novigAlerts.js`): that cycle is removed. A pass starts from Auto-scan or a Fetch and from nothing else. The alerts read whatever passes run, so with Auto-scan off there are alerts only for boards someone fetches. `ALERT_SCAN_SPORTS` is gone (read by nothing); `ALERTS_ENABLED` now only sends.
- **Why it matters beyond the page**: a background pass asks Novig for the slips about to be built in the app, which can cost the better quote (see the re-ask entry below).
- **Auto-scan's state is saved**, as before: on stays on across a restart, off stays off.
- **Checked** on a local server with alerts on (dry run): the old code started a pass within 50 seconds with Auto-scan off; the new code started none in 60 seconds, started one within 50 seconds of Auto-scan being switched on, and none in 45 seconds after it was switched off. The alert checks pass. The first run of this test caught a start-up crash (a log line still read the removed list), fixed before the commit.
- **Not checked**: on the live server, or with a real webhook.

### Novig Scan: each slip is asked once a pass; the re-ask is gone
Max, 11-20 (the board's WYO ML + Under 37.5 at 7.54x, 31 seconds old, beside the app's slip for it at 6.27x: not matching; then: we don't double ask, right? drop the re-ask, let's test it).

- **What the mismatch was**: not the fee. Novig's quote on that slip depends on when it was last asked. 18 asks over 13 minutes: 36 seconds apart it was 7.54x and 6.27x on about every other ask (4 and 5 of 9); 90 seconds apart, 7.54x, 7.30x, 7.54x, 7.54x after one 6.27x. The board had asked 31 seconds before the app did.
- **The re-ask did the same thing to the board**: since 11-14 a slip above fair was held and asked again 40 seconds later until two quotes agreed (up to four asks, then the worse of the last two). Only plays were asked more than once, at a gap inside that minute.
- **Change** (`scan()` in `scan.py`): every slip is asked once a pass and its row is that quote. `SETTLE_S`, `SETTLE_TOL`, `SETTLE_MAX`, the held list and `first_x` / `asks` on a row are gone. Later passes and a row's refresh button still ask the slip again.
- **The page**: the note on quotes says one ask a pass, and to leave a row alone about 90 seconds (no refresh) before building it in the app.
- **Tested**, tonight's CFB games, 57 slips: the pass took 68 seconds. Its 10 slips above fair, each asked again after 100 seconds or more: all 10 the same price as the pass. Asked once more 36 seconds after that: 8 the same, 2 lower, both two-leg slips of UNM @ WYO (WYO ML + Under 37.5 7.54x to 7.36x; WYO +7.5 + Under 37.5 3.80x to 3.25x). So the drop on a quick second ask is some slips, not all.
- **Not known**: why. It reads like one of Novig's pricers not quoting a slip again straight after quoting it, from two slips of one game. The 11-14 cases that led to the re-ask (Goff 4.14x then 2.32x on every ask after) may have been this, or may have been first quotes that never came back; not re-tested.
- **Watch for**: a row whose price is not on the slip after a 90-second rest. That would be the 11-14 problem back.
- **Not checked**: against the app (only the keyless quote); the page was not opened; Discord alerts now fire on a single quote.

### Novig Scan: soccer adds MLS and Liga MX, every leg's fair value is Pinnacle's, and teams are matched by Novig's id
Max, 11-20: let's add those 2 soccer leagues. And always use pinny=sharp to calc FV. Calc a separate MLS correlation to make sure it still holds.

- **Leagues** (`SOCCER_LEAGUES` in `scan.py`): MLS and Liga MX join the top five and the Champions League.
- **Pinnacle only** (`soccer_candidates`): every leg's fair value is Pinnacle's no-vig price on that line. The middle of Novig's own book is no longer a fallback: a match Pinnacle doesn't list, a corner or goals line it doesn't price, and a moved line it doesn't price are not asked, and if Pinnacle doesn't answer the pass stops with that message. Soccer only; the other boards are as they were. Pinnacle posts one corner line a team, about a day before kickoff, so that is when a match appears.
- **The correlation check** (`scripts/soccer_corner_correlations.py`, new `--fetch-americas`, `measure`, `holds`; `by_league` in `soccer_corner_correlations.json`): 4,871 MLS and 3,365 Liga MX matches, 2016 to 2026 (results and closing odds from football-data.co.uk, Pinnacle's where it has them; corners from ESPN, paired by date, score and names). Each league measured alone, then the top five's fair value set against each league's counted hit rate:
  - MLS, favourite under 50% (2,546 matches): favourite slip -7.0%, mirror -6.7%, with Over 1.5 -4.2%, with Over 2.5 +0.5%. 50-60% (1,503): -3.3%, -1.2%, -4.8%, -3.6%. 60-70% (678): -3.1%, -4.9%, -5.2%, -5.9%. Minus means the board's fair value is under what happened, so it understates a slip. All inside one and a half standard errors (5 to 16 points).
  - Liga MX, under 50% (2,078): -1.5%, -12.1%, +1.0%, +0.9%. 50-60% (759): +4.3%, -3.6%, -2.0%, -2.9%. 60-70% (419): -1.3%, -3.9%, -4.2%, -13.4%. All inside one standard error (6 to 21 points) but the mirror under 50%, which the board understates by 12% (1.8 standard errors).
  - The pair r's are close to the top five's (MLS 50-60%: favourite win with his corners Under 0.20 against 0.19, underdog win with the favourite's corners Over 0.24 against 0.28, the two corner legs 0.20 against 0.17).
- **So** both leagues are priced on the top five's correlations (19,761 matches), not their own: the league samples are too small to beat them and show no sign they differ. The top five's numbers in the file are unchanged.
- **Not measured**: favourites of 70% or more. MLS has 144 such matches and Liga MX 109, too few; a favourite that strong in either league is priced on the top five's 70%+ numbers untested.
- **Found on the way: matches were being dropped.** A team's corner market was found by its name starting with the win market's name. Novig's names differ (Man Utd / Manchester United FC, Man City / Manchester City FC, Inter Miami / Club Internacional de Futbol Miami, nearly every Liga MX team), and such a match was left out without a message. Now matched by Novig's id for the team (`subjectId`, which both markets carry). Today's board, built without quoting: 54 matches and 139 slips, 6 of the matches from the new leagues (Inter Miami v Columbus, Dallas v Portland, Philadelphia v New England; Tijuana v Atlante, Puebla v San Luis, Atlas v Juarez).
- **Cost**: more quotes a soccer pass, from the new leagues and the matches no longer dropped; not counted against the old matching.
- **The page**: the soccer note names the leagues and says Pinnacle only.
- **Checked**: candidates built from the live books, every leg on Pinnacle's price; a quoted pass on the two new matches (7 slips priced; Atlante win + Tijuana O5.5 corners + Atlante U4.5 at 15.76x against a fair +1366, +7.5%; Inter Miami's three -19% to -68%); the alert checks.
- **Merged with** this morning's change (no underdog-to-win slip under 26%, the 50% match filter taken back), which landed while this was being built: its rules are kept.
- **Not checked**: `--fetch-americas` as committed was not run end to end; the two match files were built by the same steps in separate scripts. A full quoted pass of all 139 slips was not run and the page was not opened.

### Auto-scan: the NFL waits for the day before, but for one slip
Max, 11-20: remove NFL until day before, limits too small; maybe except the QB 2+ TD with a player TD.

- **Change** (`NV_CYCLE_DAY_BEFORE` in `server.js`; `--full-before` in `scan.py`): Auto-scan prices an NFL game in full only from the day before it (a game starting before tomorrow's midnight, by the time zone Auto-scan was switched on with). A game further off gets one slip a receiver: his QB's 2+ passing TDs with his TD. The alert job's own passes follow the same rule.
- **Fetch** on the NFL tab still prices everything, any day. NFL Ladder was Fetch only already.
- **Today** (Friday, Sunday's games): 1,552 slips become 22, read from the start of a pass each way.
- **On the page**: the other NFL rows go at the end of the next Auto-scan NFL pass, and come back on Saturday for Sunday's games (Sunday for Monday night's).
- **Not checked**: no whole Auto-scan pass was run, and the page was not opened.

### Novig Scan: soccer has no slips on a big underdog to win
Max, 11-20 (the soccer board, underdog-to-win slips on top: Leeds, Sunderland, Udinese, Ipswich): I only want the favorites or close games priced. Don't want big dogs.

- **Change** (`SOCCER_DOG_MIN`, `soccer_candidates` in `scan.py`): the mirror slip (underdog to win + favourite's corners Over + underdog's corners Under) is asked only in a close game, where the underdog is at least 26% to win (about +285 or shorter; Pinnacle's no-vig price, Novig's book where Pinnacle has none). The favourite-to-win slips are asked on every match, as before. It replaces the rule that asked the mirror wherever the favourite was under 70%.
- **Why 26%**: today's underdogs fall in two groups, 15% to 24% (Leeds 24%, Valencia 23%) and 28% to 35% (Everton, Elche, Lyon, Sevilla, Crystal Palace); the line is between them. It is one number.
- **First try, taken back the same morning**: the request was first read as matches with a clear favourite only, and matches whose favourite was under 50% were dropped (`SOCCER_FAV_MIN`, 221bad6). That removed the close games and kept the big underdogs. It is gone; every match is back.
- **Today's board**, listed without quoting: 13 matches; the mirror on 5 (Brentford v Everton, Levante v Elche, Lille v Lyon, Real Betis v Sevilla, Coventry v Crystal Palace), no longer on Chelsea v Leeds, Aston Villa v Sunderland, Bologna v Udinese, Tottenham v Ipswich, Arsenal v Newcastle, Brighton v Hull, Rayo Vallecano v Valencia.
- **On the page**: the big underdogs' rows go at the end of the next soccer pass.
- **Not checked**: no pass was quoted and the page was not opened.

## 2026-11-19 session

### Novig account read taken out: the API does not list parlays
Max, 11-19 (Novig's developer team, by email): "No. The v3 API has no route that lists the parlays you placed in the app or their legs. The v3 RFQ routes serve makers only."

- **So**: open parlay bets can't be read from Novig, with any key. The look built for it this morning is removed: `novigAccount.js`, `GET /api/nba/novig-account-probe`, the **Check Novig bets** button on the Kalshi page, and its signing vectors. `NOVIG_KEY_ID` and `NOVIG_PRIVATE_KEY` are read by nothing; no key needs making.
- **Their note on the "Key Not Created" error**, for the record: an account must finish identity verification before it can create a key, and a VPN, iCloud Private Relay, WARP or a proxy gets the request refused.
- **What is left for not alerting a bet already held**: Max marking it. Not built yet.
- **Checked**: the server file loads, the alert checks pass, no mention of the button is left in the page.
### Novig's parlay fee: back to the old one, which the app still charges
Max, 11-19 (an alert at 6.77x beside the app's slip for the same legs at 6.92x, $100 paying $691.89): prices aren't matching exactly.

- **What it was**: last night's change moved the scanner to Novig's new parlay fee (0.055 x -ln(price) x stake) on the date its fee page gives, 11-19, without a slip to check it against. At 9:48 AM CT the app was still charging the old one (0.10 x (1 - price) x stake): $691.89 on $100 is the old fee at a 0.133 quote to the cent, and the new fee at that quote is 6.77x, the alert's number.
- **Change** (`FEE_RULE`, `FEE_RULES`, `slip_multiplier` in `novig.py`): the old fee again. Both are kept; `FEE_RULE = "new"` is the switch for when the app moves.
- **What moves**: slips longer than about +270 pay more than the boards said (this one 6.92x, not 6.77x: +12.8% where the alert said +10.4%), and shorter ones a little less (a 0.50 quote: 1.905x, not 1.927x, 1.2% of EV; a +178 Points + Threes slip about 0.6%).
- **Since last night** the boards and alerts under-read long slips and over-read short ones by those amounts.
- **Not known**: when Novig switches. The fee page still says 11-19; the quote's answer carries no fee to read. A slip in the app that pays less than its row on a long slip is the sign.
- **Checked**: the old rule gives 4.25x at 0.218 and 6.919x at 0.133; the new rule still gives the docs' three examples. One slip is the evidence for the app's fee.

### Discord alerts: Novig's price is in the heading
Max, 11-19 (a message headed "Strus: 10+ PTS, 2+ 3PM · +5.2%"): add the multiplier in the title; it gets lost in the message.

- **Change** (`embed` in `novigAlerts.js`): the heading carries Novig's slip price between the legs and the EV: "Strus: 10+ PTS, 2+ 3PM · 2.78x · +5.2%". An edited message (MOVED UP) shows the new price.
- **Checked**: the alert checks.

### Discord alerts: the heading says who and what
Max, 11-19 (a message headed "Emari Demercado (HOU) · +11.9%"): make the heading "Demercado: 25+ Rush, 1+ TD". Not just the name.

- **Change** (`heading` in `novigAlerts.js`): a message's heading is the player's last name and the legs, then the EV: "Demercado: 22+ Rush, 1+ TD · +11.9%". It is the line a phone's notification shows. The team is no longer in it (the game is on the next line).
- **Stat words** are shortened in the heading only: RUSH YDS is Rush, YDS is Rec Yds, PASS YDS is Pass Yds, CAR is Carries, PTS+REB+AST is PRA. The legs list underneath is as it was.
- **Two players**: the first one's last name, then the legs ("Stroud: 230+ Pass Yds, Collins 70+ Rec Yds"); NBA teammates' legs already name both.
- **A game's own lines** (CBB, CFB, soccer, NBA Team's game slips): the legs alone, which name the teams.
- **Checked**: the alert checks, with these headings added.

### Novig NBA: Points + Rebounds is back, for every player
Max, 11-19 (a Kalshi NBA row, Burries 10+ points with 6+ rebounds at +5.8%, Novig paying the same 3.75x for it: plays like this don't come up on NV, just Kalshi): let's add points and rebounds back.

- **Why it was missing**: the NBA board asked one slip a player, Points + Threes (11-10), and before that Points + Rebounds for big men only.
- **Change** (`candidates` in `scan.py`; the NBA tab's note in `public/nba_scan.html`): the NBA board also asks each player's main-line Points + Rebounds, Over + Over, where his shrunk r is 0.25 or better (`--pr-r`, Kalshi NBA's bar) and each leg's fair value is 30% or better (`--pr-leg`, Kalshi NBA's floor). `--no-pr` drops it. NBA Ladder, NBA Team and `--scope all` are unchanged.
- **Not gated**: the slip is asked whatever his Points + Threes priced at. The gate would have dropped most of them, and one pair's price says little about the other's.
- **Lines**: Novig's main lines, which are not Kalshi's milestones (Burries: 12+ and 5+ on Novig against Kalshi's 10+ and 6+), so the same player can be a play on one board and not the other.
- **The 30% floor**: a main line is the tight book nearest even money. The first dry run had Burries at 20+ points (8%), the only tight book left on his ladder.
- **Cost**: 17 more slips on tonight's five games (28 before, 45 now), each an auction Novig's pricers see.
- **The page**: in Plays, a card whose Points + Threes row is under Min EV is now headed by its best row that clears it; it was headed, and sorted, by the Points + Threes row.
- **Alerts**: a Points + Rebounds slip alerts at the general bar (`ALERT_MIN_EV`), not Points + Threes' lower one.
- **Checked**: candidates built from tonight's live books with the slip on and off (no quote asked): the other 28 slips are the same. A pass with quotes was not run.

### Discord alerts, CBB: one message a game for each type of slip
Max, 11-19: actually for CBB, one bet per type. I don't need 3 notifications for unders. I like double unders more than +4.5 and same team under 55.

- **Change** (`typeOf` in `novigAlerts.js`): on CBB a game gets one message per type of slip, where this morning's rule was one per game. A type is the slip's shape (spread + total, a team total Under + the game Under, both team totals Under, ...), so the same slip with a leg moved a line, which is where the three Unders messages came from, is not sent again. `ALERT_ONE_PER_TYPE` (cbb) names the boards.
- **The double Under first**: both team totals Under and the underdog covering with his own total Under share a leg and count as one type, with the double Under ahead. Once it has gone the other is not sent; if the other went first, the double Under still goes.
- **`scan.py`**: a college row carries its shape's name (`shape`), which the rule reads (a row priced before this is typed by its label with the numbers out). The double Under is now asked before the underdog-covers slip in each game. No fair value or price changes.
- **Which line of a type**: the first to clear the bar, the main line before the moved ones.
- **Checked**: the alert checks. `scan.py` loads; a CBB pass was not run.

### Discord alerts: every slip is sent; one message a game is CBB's rule only
Max, 11-19: I don't care about 1 message per game for anything but probably CBB.

- **Change** (`novigAlerts.js`): the rule that held a player's second slip back (and a game-line slip one line over) is gone. Every slip over its bar is sent, once each: Hutchinson's three-leg slip and Collins's passing yards + receiving yards, held back this morning, now go. On CBB a game gets one message, the first slip of it to clear the bar (`ALERT_ONE_PER_GAME`, cbb; other boards can be added).
- **Unchanged**: a slip is never sent twice. `ALERT_REALERT_STEP` is gone with the rule it tuned.
- **Checked**: the alert checks (a player's second slip sent; CBB's second slip of a game not, another game's sent; two soccer slips a line apart both sent).

### Discord alerts: a sent message is edited only for a move up
Max, 11-19: no. I don't want a push notification if no longer a play or moved down. I'd have probably already taken the play.

- **Change** (`update` in `novigAlerts.js`): a sent slip's message is edited only when its EV is 2 points above the best the message has shown (MOVED UP). A slip that moved down, fell under its bar, or whose player is now out leaves its message as it was. MOVED DOWN and PLAYER OUT are gone.
- **About the notification**: I had said Discord doesn't notify for an edit. Max got one, or something like it; not looked into. `ALERT_UPDATE_STEP=0` stops every edit, the move up included.
- **Checked**: the alert checks.

### Discord alerts: no limit a game, and every Novig tab alerts
Max, 11-19 (the All tab beside the channel: seven plays at 10% or better, two in Discord): also not sending every play.

- **What held them back**: two rules of mine. Two alerts a game at most: IND @ HOU was the only NFL game, so its first two slips over the bar (Hutchinson, Collins) went and Jonathan Taylor at +22.9% and Tyler Warren at +22.2% did not. And only five tabs alerted: NBA Team (LAC @ SAS, +32.0%) and CBB (COFC @ DRKE, +10.7%) were not among them.
- **Change** (`novigAlerts.js`): no limit a game (`ALERT_MAX_PER_GAME`, 0; a number brings it back). `ALERT_SPORTS` is every Novig tab on the page: NBA, NBA Ladder, NBA Team, NFL, NFL Ladder, soccer, CFB, CBB. With Auto-scan off the alert job prices all of those but NBA Ladder, which is Auto-scan's own list.
- **Still one message a player a game**: Hutchinson's three-leg slip (+15.7%) and Collins's passing yards + receiving yards (+10.7%) are second slips on players already sent, and stay unsent. Still one message per game-line slip shape, none for a rough fair value, a started game or a player listed out.
- **The plays held back** go out the next time a pass prices them, if they are still over the bar.
- **Checked**: the alert checks (six players of one game all sent; the limit when set).

### Discord alerts: no more NO LONGER A PLAY
Max, 11-19 (screenshot: "NO LONGER A PLAY · Xavier Hutchinson · +7.2%"): don't send this.

- **What it was**: a sent slip whose EV fell under its bar (10% here) had its message greyed and titled NO LONGER A PLAY, at any EV, +7.2% included.
- **Change** (`update` in `novigAlerts.js`): falling under the bar is no longer an event. A sent slip's message is edited only when its EV is 2 points off what the message last said, titled MOVED UP or MOVED DOWN; that one would have read MOVED DOWN, +10.0% → +7.2%. The grey title is kept for one case, a player ESPN now lists as out, and reads PLAYER OUT.
- **Messages already titled NO LONGER A PLAY** stay as they are unless their slip moves 2 points again.
- **No edits at all**: `ALERT_UPDATE_STEP=0`.
- **Checked**: the alert checks.

### Novig Scan and Kalshi Scan are the first two tabs
Max, 11-19: make the scanner tab and Kalshi all the way to the left.

- **Change** (`index.html`): the NOVIG SCAN and KALSHI SCAN buttons come first in the tab bar, before NBA. They still show only on a device that has opened them; the tab the app opens on is unchanged.
- **Checked**: in a phone-sized browser with both tabs switched on, the bar reads NOVIG SCAN, KALSHI SCAN, NBA, NBA TEAMMATES, ...

### Novig Scan: nothing about Discord on the page
Max, 11-19 (screenshot of the status line): hide discord stuff.

- **Change**: the green line "Discord alerts are on and keep ... priced" is gone. Other people use this page. With the test button already off, the page says nothing of the alerts; they run as before.
- **Left**: while the alert job is pricing a board, the page still says a pass is running on it, as it does for any pass.
- **Checked**: no mention of Discord is left in the page; not opened in a browser.

### Send test alert button removed; Check Novig bets is on the Kalshi page only
Max, 11-19: remove the test button. Is everyone going to see my bets now?

- **Send test alert** is off the page. Its route is still on the server.
- **Check Novig bets** was on the Novig page, where everyone with the scanner's passcode saw the button (not the bets: those needed the second passcode). It is now on the Kalshi page only (`?kalshi`), and uses that page's passcode.
- **The built-in second passcode** (`yyy`, when `KALSHI_TAB_KEY` is not set) is written in the code, so it is no lock. The account read is off unless `KALSHI_TAB_KEY` is set on the server.
- **Checked**: the page loads in a browser without errors on both pages; the button is absent on the Novig page and present on the Kalshi one; the route's three refusals.

### Novig account: a read-only look at what bets the API shows
Max, 11-19: how do we not send bets I already have; can we build it from my open bets API? Try the key.

- **Why a look first**: Novig's docs let a key read the account's positions, fills and ledger, the app's own wallet included (under a management key), but describe a position as one market and one outcome. Nothing says a parlay bought in the app appears there, or with its legs. One read answers it.
- **`novigAccount.js`**: signs GET requests the way Novig asks (NOVIG-V3; Ed25519 or P-256) with `NOVIG_KEY_ID` and `NOVIG_PRIVATE_KEY` (the downloaded .pem's contents). GETs only: it cannot place, cancel or move anything. Neither value is logged or sent to the page.
- **`GET /api/nba/novig-account-probe`** and a **Check Novig bets** button on the page: each account read's status, how many rows per wallet, the field names, and the first rows with their markets named from the public catalog. It needs the second passcode (the Kalshi page's) as well, since other people have the scanner's.
- **Nothing uses it yet**: the alerts don't read the account. That waits on what the look shows.
- **Checked**: the string signed matches all 30 of Novig's published vectors (in `scripts/novig_alerts_check.js`), and the signatures matched its two test keys. One live call with the published test key: Novig answered 401 "api key not found" on every route, as its docs say an unknown key gets. Not run with a real key; the button was not pressed in a browser.

### Discord alerts: the phone's link opens the app without asking
Max, 11-19: the 2nd link works.

- **Change** (`embed` in `novigAlerts.js`): an alert's title and its first link, **Open in the Novig app**, are `https://novig.onelink.me/JHQQ/events/<outcome ids>`, the link that was on trial below. The second link, **on a computer**, is the old one (`/n/<outcome ids>`, which goes to novig.com); the app link is a dead page in a computer's browser.
- **`/n/` on a phone** (`server.js`): its "Open in the Novig app" button is that same address, and the page no longer opens `novigapp://` by itself, which is what made Safari ask. The scanner page's own rows on a phone are unchanged (`novigapp://`).
- **Checked**: the alert checks; `/n/` answers. Not seen on a phone.

### Discord alerts: a second link on trial, to open the app without iOS asking
Max, 11-19 (iPhone screenshot: "Open this page in Novig?"): any way to not make links do this?

- **Why it asks**: the `/n/` page opens the app by its `novigapp://` name, and Safari asks before it follows any such address. A page can't switch that off.
- **What doesn't ask**: a universal link, an ordinary https address the app has claimed. Apple's list has none for novig.com; Novig's one is `novig.onelink.me/JHQQ/*` (its association file, read 11-19), which the app's own router also lists as a link prefix (11-16).
- **Change**: each alert has a second link, **App, no prompt (trial)**, to `https://novig.onelink.me/JHQQ/events/<outcome ids>`. The first link is unchanged.
- **Not known**: whether the app puts the legs on the slip from that address, or only opens. It can't be tried from here: in a browser it is a 404, so it is no use on a computer or without the app. If it fills the slip on the phone it becomes the phone's link; if not it comes out.

### Discord alerts: an "Open in Novig" link in the message
Max, 11-19: add a link to Novig to the Discord message.

- **Change** (`embed` in `novigAlerts.js`): the message's second line is **Open in Novig ↗**, the same address the title already linked to (`/n/<outcome ids>` on this app: the Novig app on a phone, novig.com on a computer, legs on the slip). The title's link was easy to miss. A test alert sent while no board has a row links to novig.com; it had no link at all.
- **Checked**: the alert checks. Not seen in Discord.

### Novig tabs and alerts: $100 a unit, as on the Kalshi page
Max, 11-19: switch my units to the same units as Kalshi.

- **Change**: the QK $ column on the Novig tabs (`UNIT` in `nba_scan.html`) and the stake in a Discord alert (`ALERT_UNIT` in `novigAlerts.js`) are at $100 a unit; both were $500. The QK column in units is unchanged: 0.60u is now $60, was $300. `ALERT_UNIT` on the server sets the alerts' unit to something else.
- **Not changed**: `scan.py`'s own `wager` field ($250 a unit, $500 for the NHL), which only its command-line table prints.
- **Checked**: the alert checks, with the stake line at the new unit. The page was not opened.

### Novig's parlay fee is the new one
Max, 11-19: yes, update the fee.

- **Change** (`novig.slip_multiplier`): the fee on a parlay is 0.055 x -ln(price) x stake, Novig's from 11-19 (docs.novig.com/fees, "RFQ trades"; its changelog of 11-16). It was 0.10 x (1 - price) x stake. Every Novig board's slip price, EV and stake come through this one function, and so do the alerts and the Kalshi boards' Novig comparison.
- **What moves**: slips shorter than about +270 pay a little more than the page said (a 0.50 quote: 1.927x, was 1.905x) and longer ones less (0.20: 4.59x, was 4.63x; 0.10: 8.88x, was 9.17x, 3.2% of EV). The Ladder tabs are the longest slips.
- **Rows already on the boards** keep the old fee's numbers until their next pass or refresh.
- **Checked**: the docs' three examples ($100 at 0.50 is $3.81, at 0.25 $7.62, at 0.10 $12.66). The page's and the skill's text no longer says 10%.
- **Not checked**: a slip in the app. Put one on and compare its multiplier with the row's.

### Novig Scan: Discord alerts
Max, 11-19: a background job that finds +EV parlays and posts them to my Discord channel. 5% for Points + Threes, 10% for the rest; not the same kind of bet over and over.

- **What sends** (`novigAlerts.js`, called from `server.js` for every row a pass or a row's refresh prices): a slip at 10% EV or better, 5% for an NBA main-line Points + Threes slip, whose game hasn't started, whose player ESPN doesn't list as out, whose fair value isn't rough (a wide book), and whose Novig quote has 10 seconds or more left. Nothing is priced there: fair value, EV and quarter Kelly are the row's own (`scan.py`'s `finish`). The stake is the row's QK at $500 a unit, the page's QK $. Wide-book passes and the Kalshi boards don't alert.
- **Not repeating**: a slip is sent once and never again, whatever its price does (Max, 11-19: a second message is a second bet). A player's other slips in the same game count as that slip and are not sent either; nor is a slip across a game's own lines one line over. `ALERT_REALERT_STEP` (0: never) lets a different slip on the same player through at that many EV points better, marked "better than the last"; the same slip still never. Two alerts a game at most. What was sent is kept in `novig_alerts.json` beside the boards, so a redeploy doesn't send it again (where `/data` is the volume).
- **A sent slip that moves** (Max, 11-19: could it show it moved, or the FV moved down?): its message is edited where it stands, never sent again, so there is no second message to bet from. When the slip's EV is 2 points (`ALERT_UPDATE_STEP`) off what the message last said, the title becomes MOVED UP or MOVED DOWN and the message says what changed since it was sent: Novig 3.75x → 3.92x, Fair +250 → +270 (longer: less likely to hit), EV +7.1% → +12.0%. A slip that falls under its bar, or whose player is now out, is greyed and titled NO LONGER A PLAY. Discord sends no notification for an edit. Not marked: a slip Novig stops pricing altogether.
- **The job**: with `ALERTS_ENABLED=1` and Auto-scan off, the Auto-scan cycle prices the alert boards on its own (NBA, NFL, NFL Ladder, soccer; each board's next day of games, tight books). NBA Ladder alerts only when it is fetched. With Auto-scan on, its passes are what the alerts read. A pass is one quote a second, so a slip alerts when the pass reaches it.
- **The quote's expiry**: Novig's answer carries `expiresAt` (30 seconds after the quote, seen 11-19); `novig.parlay` keeps it and each row now has `expires`. The message shows it as a countdown.
- **The message**: player and game, each leg with its fair price, Novig's slip price, fair, EV, stake, expiry, tab. The title links to `/n/<outcome ids>` on this app (`PUBLIC_URL`, or Railway's domain), which opens Novig with the legs on the slip. A stake on the slip needs a Novig partner id (affiliates@novig.co), which we don't have.
- **Discord's limits**: one message at a time; a 429 waits `retry_after` and sends again. A message that can't be sent before its quote expires is dropped and the slip can alert next pass. The webhook address is never logged or sent to the page.
- **Page**: a **Send test alert** button (one message marked TEST, with the best alert-board row's numbers; asks Novig nothing), and a status line when the alert job is pricing boards.
- **Settings**: `DISCORD_WEBHOOK_URL`, `ALERTS_ENABLED`, `ALERTS_DRY_RUN` (prints would-be alerts to the log, posts nothing), `ALERT_SPORTS`, `ALERT_SCAN_SPORTS`, `ALERT_MIN_EV` (10), `ALERT_MIN_EV_PTS3` (5), `ALERT_REALERT_STEP` (0), `ALERT_UPDATE_STEP` (2), `ALERT_MAX_PER_GAME` (2), `ALERT_MIN_TTL_S` (10), `ALERT_UNIT` (500), `ALERT_ROUGH`, `PUBLIC_URL`. `node novigAlerts.js --dry` prints what the saved boards would alert on.
- **Checked**: `node scripts/novig_alerts_check.js` (the two EV bars, expiry, the repeat rules, a 429, a failed post, dry run, the webhook in no log). Run here against a stand-in webhook with the bar dropped to -3%: the job started an NFL pass by itself, IND @ HOU sent two alerts and then (with the step then at 2) one better slip for each of those two players, the first post was answered 429 and re-sent, and the message for Daniel Jones U32.5 pass attempts + U19.5 completions carried the board row's numbers (quote 0.422, 2.24x, fair +121, EV +1.4%, 0.28u, $138). The button was pressed in a browser. On the NBA board nothing was asked: no tight books at 11pm ET.
- **Not checked**: a real Discord channel, and the deployed app.

## 2026-11-18 session

### Auto-scan leaves NBA Ladder out again
Max, 11-18: turn off NBA ladders on auto.

- **Change** (`NV_CYCLE_BOARDS` in `server.js`): NBA Ladder is out of the Auto-scan cycle, which is now NBA, NBA Team, NFL, NFL Ladder, CBB, CFB, soccer. NFL Ladder stays in. The NBA Ladder tab and its Fetch button are unchanged; its rows stay on the board and the All tab until they start.
- **Checked**: syntax only.

### Kalshi Pts + 3s and Kalshi NBA: every leg at 30% or better, in place of the +300 limit
Max, 11-18: do the leg floor instead.

- **Why**: the +300 limit on a slip's fair value was a stand-in for the real worry, a leg stranded on a far milestone. It also cut slips of two legs beside the player's own lines (Zubac 15+ points with 10+ rebounds, fair +392, legs about 36% and 42%) and needed teammates exempt.
- **Change** (`--leg-min` in `scan_kalshi.py`, default 0.30, read in `candidates`; `nvLong` in `server.js`): a slip is asked and shown only where every leg's fair value is 30% or better, teammates slips included. `--max-fair` stays as an option, off by default. A row already on the board with a leg under 30% is hidden, as is one a refresh moves under it.
- **Tonight**, no quote asked of Kalshi: Pts + 3s 243 slips (30 of them longer than +300, the longest +455); Kalshi NBA 337 (71 teammates; 103 longer than +300), so its 300 cap cuts 37 slips on other milestones.
- **Not changed**: Kalshi NBA Lines, NFL and CBB.
- **Not checked** on a live pass or in a browser.

### Kalshi +300 limit: teammates slips exempt, and long rows already on the board are hidden
Max, 11-18 (screenshot: Zubac 15+ points · 10+ rebounds, fair +392, still on Kalshi NBA): teammate ones are fine, but not ones like this.

- **Teammates** (`candidates` in `scan_kalshi.py`): the +300 limit no longer applies to a teammates slip.
- **Rows already there** (`nvLong` in `server.js`): the limit only stopped new asks, so a row from a pass before it stayed. The server now leaves a one-player row with a fair value over +300 off Kalshi Pts + 3s, Kalshi NBA and the All tab, including a row a refresh moves past +300.
- **Tonight**, no quote asked of Kalshi: Kalshi NBA lists 290 slips (92 teammates), inside its 300 cap; Pts + 3s is unchanged at 226.
- **Not checked** on a live pass or in a browser.

### Kalshi Pts + 3s and Kalshi NBA: no slip with a fair value longer than +300
Max, 11-18: keep FV under 300 on both; more comfortable with smaller lines since Kalshi does the 20 / 25 / 30 milestones.

- **Change** (`--max-fair` in `scan_kalshi.py`, default 300, read in `candidates`): a slip whose fair value is longer than +300 (under a 25% chance) is not asked, on Kalshi Pts + 3s and Kalshi NBA, teammates slips included. `--max-fair 0` lifts it. Kalshi NBA Lines, NFL and CBB are unchanged.
- **Tonight**, no quote asked of Kalshi: Pts + 3s 390 slips to 226, Kalshi NBA 503 to 226 (33 of them teammates), so both now fit under their caps and a pass is about 12 minutes.
- **Not limited**: ↻ and Bet on a row already on the board. A row whose fair value drifts past +300 on a refresh stays until the next pass.
- **Not checked** on a live pass or in a browser: both boards listed with `--dry`, the page's script parsed for syntax.

### Kalshi NBA is two tabs: Kalshi Pts + 3s, and Kalshi NBA for the rest
Max, 11-18: a Kalshi 3s and points and then another one; the 3s look good, they keep popping up.

- **New tab, Kalshi Pts + 3s** (`kalshinba3` in `server.js` and `public/nba_scan.html`; `--league nba3` in `scan_kalshi.py`): one player's Points + Threes alone, every player with open Kalshi props, up to four slips a player (the milestone each side of his main line on both stats). At most 400 slips a pass. It is the first tab and the one a new device opens on.
- **Kalshi NBA** keeps the other pairs (r 0.25 or better) and the teammates slips, at most 300 a pass, and no longer asks Points + Threes. A device last left on Kalshi NBA still opens there.
- **Same rules on both**: pricing, the ↻ and Bet buttons, the second passcode, Fetch only. Both share the one Kalshi slot, so one runs at a time. Both show on the All tab.
- **Tonight**, no quote asked of Kalshi: Pts + 3s has 390 slips (108 first slips, 113 players), all inside the 400; Kalshi NBA has 503 (136 first slips), of which a pass asks 300. Before the split one 300-slip pass asked 33 of the extra Points + Threes slips.
- **Cost**: a 390-slip pass is about 20 minutes. Fetching both tabs every night is up to 4,900 new combos a week against Kalshi's 5,000; the script still does not count them.
- **Not checked** on a live pass or in a browser: both boards were listed with `--dry`, and `server.js` and the page's script were parsed for syntax.

### Teammates' points slips are priced at r -0.05, not 0
Max, 11-18: less confident in the teammate plays than in a player's own Points + Threes; which fix?

- **Why**: the league-wide measurement stands (+0.02 on 6,578 team-games), but a slip is one pair, and one pair's history is too short to place it. Maxey + Embiid, 47 games together at 20+ minutes over two seasons: points r -0.14 (two-sigma ± 0.29), both at 25+ in 16 of 47 (34%) against 39% as unrelated legs. Their slip at 4.73x is +16% at r 0, +8.5% at -0.10, break-even at -0.21.
- **Change** (`NBA_MATE_R` in `scan.py`, read by the Novig NBA, Kalshi NBA and DK boards): 0.0 to -0.05 (first set to -0.10; Max chose -0.05 the same evening). A margin, not a measurement. A teammates slip's fair price is about 3.5% longer, so its EV is about 4 points lower and its stake smaller; fewer show as plays.
- **Not done**: a pair's own r from its games together, shrunk toward the league's. Rows on the boards keep their old fair values until their next pass.
- **Checked**: syntax only.

### Kalshi boards ask more: 300 slips a pass on NBA (200 on the others), and both milestones beside the main line
Max, 11-18: up the Kalshi scans, missing a lot.

- **Cap** (`--max` in `scan_kalshi.py`): a pass asked at most 60 slips. Now 300 on Kalshi NBA and 200 on Kalshi NBA Lines, NFL and CBB.
- **Second milestone** (Kalshi NBA; `pick_leg(skip=)`, `candidates`): each stat now has two legs where both can be priced, the milestones just under and just over the main line, each off its own tight book or shifted from Novig's main line. A pair is asked on up to four slips (Jokic: 25+ and 20+ points with 2+ and 3+ threes), teammates too. A player's stat with no tight book on any milestone now gets a shifted leg as well (it had none).
- **Order**: every pair's first slip (teammates, Points + Threes, the rest), then the other milestones' slips in the same order, so the cap cuts the extra teammates' slips last and the other pairs' extras first.
- **Tonight**, no quote asked of Kalshi, read about two hours before the first tip: 743 slips could be asked (209 first slips, 534 on other milestones; 125 with a shifted leg). A pass asks the 209, the 58 extra teammate slips and 33 of the extra Points + Threes.
- **Cost**: a pass at 300 is about 15 minutes where 60 took three or four. Kalshi allows an account 5,000 new combos a week and charges more rate-limit tokens to accounts that ask often and rarely accept: the NBA board every night at 300 is 2,100 of the 5,000 by itself. The script does not count the week's combos.
- **Not checked** on a live pass.

### Kalshi NBA: a milestone with no tight book is priced from Novig's main line
Max, 11-18: can we use Novig for help on the main line?

- **Change** (`shift_leg` in `scan_kalshi.py`, called from `pick_leg` on the Kalshi NBA board): where neither milestone beside a player's main line has a tight book but Novig's main line does (4 cents or tighter), the nearer milestone gets a fair value shifted from that main line with the Ladder's model (`price.leg_prob`: normal and count model), held under the lowest ask and over the highest bid that Kalshi and Novig show on the milestone itself. The leg carries the line it came from ("from Novig 22.5" in the opened row) and the slip is marked * (modelled). A milestone with its own tight book is still read off that book.
- **Tonight**, no quote asked of Kalshi: 56 slips become 72, 11 of them with a shifted leg; teammate slips 1 to 4. Murray 25+ comes out at 36.5% from Novig's 22.5 (45%), inside Kalshi's 33 / 42. Jokic 25+ with Murray 25+ is fair 5.54x; Kalshi's app showed 5.28x for it at 4:15, so under fair.
- **↻ and Bet on such a row** (`reprice`, fixed the same evening): they refused it ("no tight book on Kalshi right now"), because a row is re-priced off Kalshi's own book and a shifted leg has none. A shifted leg now keeps its fair value, held inside Kalshi's bid and ask as they are at that moment; Novig's main line is not read again until the next Fetch.
- **Not shifted**: the Kalshi NBA Lines and NFL boards (a leg there still needs a tight book on one of the two milestones beside the main line). FanDuel's one-way price, a ceiling on the Ladder boards, is not read here: the shift is one milestone at most and both exchanges' asks cap it.
- **Not checked** on a live pass or in a browser.

### Kalshi boards: a leg sits beside the player's main line, or there is no leg
Max, 11-18: Jokic 25+ with Murray 30+; why jump to 30?

- **Cause** (`pick_leg` in `scan_kalshi.py`): a leg went on the nearest milestone that had a tight book. Murray's main line is 22.5; Kalshi's 20+ was 60 / 67 and its 25+ 33 / 42 (7 and 9 cents wide, over the 5 allowed), Novig's books on those lines were 10 and 13 cents wide, and only 30+ (19 / 21) was tight. 16 of tonight's 48 points legs were more than 3 points from the main line.
- **Change**: the main line is read off every Novig line with a price (tight or not), and a leg may only sit on the Kalshi milestone just under or just over it. Neither has a book: no leg, and no slip that needs it. Where Novig lists nothing for the stat, the milestone nearest even money, as before. Applies to every stat on the Kalshi NBA, NBA Lines and NFL boards.
- **Cost**: fewer slips. Tonight, with no quote asked of Kalshi: 82 slips to 56, teammate slips 7 to 1 (Acuff 25+ with LaVine 20+).
- **The Murray 30+ leg itself** was priced off a real 2-cent book, so its own fair value stands. What is unmeasured is the teammates' r of 0.0 that far from a main line: it was measured at each scorer's median line.

### Kalshi NBA: the teammates slip is the team's real top two, or not asked
Max, 11-18: why is Kalshi showing Klay + Giannis to score together? He's not the #2.

- **Cause** (`candidates` in `scan_kalshi.py`): teammates were ranked among the players who had a priced points leg. Adebayo (Novig main line 17.5) had none: Kalshi's milestones for him are 10+, 15+, 20+ and 25+, Novig's books on those lines were 13 to 18 cents wide and Kalshi's own were over 5, so he was dropped and Thompson (15+) moved up beside Antetokounmpo. The "unrelated legs" measurement is for a team's top two scorers only.
- **Change**: each team is ranked by every listed player's main points line (Novig's, tight book or not; else Kalshi's milestone nearest even money), and the slip is asked only when both of the top two have a priced leg. The next man no longer steps in. The second scorer's main line must still be 14.5 or more.
- **Checked** on tonight's board without asking Kalshi for a quote: 82 slips, 7 teammate slips, none for Miami. Rows already on the board stay until its next pass.
- **Not changed**: the Novig NBA board ranks teammates by tight main lines, so the same thing can happen there when a second scorer has no tight points book at all (rarer: Novig's main line is usually tight). A leg can also sit well off the player's main line where only that milestone has a tight book (tonight: Murray 30+, Coward 10+).

### Novig Scan: Ladders in Auto-scan, DK NBA tab removed, no My bets strip, a saved bet folds its row
Max, 11-18: add ladder for NFL and NBA to auto; remove the DK NBA tab; hide the bets shown above the board; when a bet is entered and the phone's check is hit, collapse the row.

- **Auto-scan** (`NV_CYCLE_BOARDS` in `server.js`): NBA Ladder and NFL Ladder are in the cycle, each after its own main board (NBA, NBA Ladder, NBA Team, NFL, NFL Ladder, CBB, CFB, soccer). Same rules as the others: the board's next day of games only, no board more often than every ten minutes. A full turn of the cycle is longer by the two Ladder passes.
- **DK NBA** (`public/nba_scan.html`; `NV_ALL_BOARDS` in `server.js`): the tab is gone and its rows no longer show on the All tab. A page that was last left on DK NBA opens on NBA. The board's code on the server and `scan_dk.py` are left in place.
- **My bets strip** (`betStrip`): the list of bets above the board is gone. A bet still shows on its own row (the green line and edge), and the opened row still has the stake box and each bet's × to remove it. Hide my bets works as before. A bet whose row is no longer on the board can't be removed by hand any more; it leaves by itself as before. The Kalshi positions strip is unchanged.
- **Saving a bet folds the row**: on Save, Enter, or leaving the stake box (the iPhone keyboard's check mark), the opened row closes.
- **Not checked** in a browser or on a live pass: `server.js` and the page's script were parsed for syntax only.

### Kalshi Scan: the Bet button stakes the row's QK $
Max, 11-18: change $25 to QK for Kalshi.

- **Change** (`kbetStake` in `public/nba_scan.html`; `NV_KBET_MAX` in `server.js`): one press of the Bet button stakes the row's QK $ (quarter Kelly at $100 a unit, the number in the QK $ column, rounded to the dollar) where it staked a flat $25. The button's label shows the amount. A typed stake still replaces it.
- **Cap**: the server's limit on one bet goes from $25 back to $250, and a row whose QK $ is over $250 is bet at $250. `KALSHI_BET_MAX` on the server overrides the server's limit; if it is set on Railway, presses over it are refused until it is changed.
- **Not checked**: no bet was placed. The page's scripts and `server.js` were parsed for syntax only.

## 2026-11-17 session

### CBB correlations follow a curve by size of spread; more bands tested worse
Max, 11-17: another slip where DraftKings pays more than the fair (Xavier Under 95.5 + Cleveland State Under 62.5: fair +190, DK +216); is this wrong anywhere else, and would more bands make it better?

- **More bands, tested** (each season held out in turn, the other two fitted; scored on how well the fitted r predicts which legs hit): nine spread bands each on its own r predicted the held-out season **worse** than one number for six of seven shapes (a 30+ band is about 370 games and its r swings by season). A smooth curve through the nine bands predicted better than one number and better than four bands for both team totals Under, the underdog's team total with the game total, and the spread with the total. Splitting 20+ into 20 to 30 and 30+ was also tried on the board's own rule and sent a 33-point game back to +0.36.
- **Change** (`curve` in `scripts/cbb_line_correlations.py`; `cbb_r` in `scan.py`, read by the Novig and Kalshi CBB boards; `public/data/cbb_line_correlations.json` rebuilt, about two and a half minutes): each shape gets a quadratic by spread through nine bands, flat past the top band's average spread, with a jackknife range. The board reads the curve where its change from a 5- to a 30-point spread is over three standard errors, and one r at every spread otherwise. The four-band rule is gone.
- **What the board uses now**: both team totals Under +0.37 to a 10-point spread, +0.35 at 15, +0.33 at 20, +0.29 at 25, +0.25 at 30, +0.20 at 35 (was +0.36, and +0.25 at 20 and up). Spread + total -0.04 to 10 points, +0.01 at 20, +0.12 at 30 (was -0.03, +0.14 at 20 and up). One r at every spread: underdog covers + his team total Under -0.60, the favourite's team total Under + Under +0.83, first-half spread + spread +0.63 (its +0.69 at 20 and up is gone: the curve's rise is two standard errors, not three).
- **The two slips**: Xavier + Cleveland State (33 points) r +0.22, fair +213 against DraftKings' +216, Novig's 3.50x +11.8% (the board showed +20.8%). Ole Miss + Nicholls (29 points) r +0.26, fair +231 against DK's +232, Novig's 3.54x +6.9%.
- **Anywhere else**: the NBA game-line slips use the same four-band rule, so the same test was run on their 4,133 games: no curve, line or set of bands beat one number on held-out seasons (NBA spreads stop near 15 points, where college's fall has barely started). Left as it is. Not tested: college football's game-line slips (a model fitted to each game's own ladders, with no history in the repo to test against), soccer corners (already by strength of favourite), NHL lines and the NFL's line slips (three spread groups).
- **Checked**: each shape's r read back through `cbb_r` at spreads of 0 to 45, an unmeasured shape, and both slips' fair values. No live pass was run; rows on the board keep their old fair values until their next pass.

### CBB correlations: measured more steadily, and both team totals Under drops to +0.25 in lopsided games
Max, 11-17: DraftKings pays +232 on Ole Miss Under 85.5 + Nicholls Under 56.5 where the board's fair is +212, and Gordon Bombay saw fair below DK on a few CBB slips; research it and update the correlation if needed.

- **Found** (same 17,319 games): how much the two teams' scores move together falls as the spread grows. The scores' point misses against their lines correlate +0.39 under 12 points, +0.32 at 12 to 20, +0.26 at 20 to 30 and +0.14 at 30 and up (the margin's spread of results widens from 11 to 15 points there; the total's does not). The board's hit / miss number at 20+ read +0.29 with a range of +0.13 to +0.44, too wide to tell from the all-games +0.37, so +0.37 was used on every game.
- **Change** (`measure` in `scripts/cbb_line_correlations.py`; `public/data/cbb_line_correlations.json` rebuilt): each correlation is now the hit / miss copula r averaged over each leg's line and the lines 2 and 4 points either side (25 pairs of lines), with a two-sigma range from a 20-block jackknife. Ranges are about half as wide. The line-alone number is kept as `r_line`. The scanner's rule is unchanged: a spread band's own r where the all-games r is outside that band's range.
- **What the board uses now**: both team totals Under +0.36 (was +0.37), +0.39 at 6 to 12 points, **+0.25 at 20 and up** (range +0.20 to +0.31). First-half spread + spread +0.69 at 20 and up (was +0.63). Underdog covers + his team total Under -0.60 at every spread (was -0.61; its 20+ band, -0.55, is still inside its range). Team total Under + Under +0.83 and spread + total (-0.03; +0.14 at 20 and up) as before. The Kalshi CBB board reads the same file.
- **The Ole Miss slip**: fair +212 becomes +232, the same as DraftKings' price; Novig's 3.54x goes from +13.5% to +6.8%.
- **Checked**: the before and after r for each of the six shapes at spreads of 3, 9, 15 and 25 through the scanner's own rule, and that slip's fair value. No live pass was run: rows already on the board keep their old fair values until their next pass.
- **Still soft**: team-total lines in the history are worked out from the closing spread and total, not posted ones. By season the 20+ point-miss number was +0.17, +0.12 and +0.33, so +0.25 is an average of seasons that differ.

### First Dunk: a review of the model, and five things fixed
Max, 11-17: review the model again, check for bugs.

- **Fixed: the page priced the whole bench as if every man would play.** The backtest knew who got into each game (21.5 players a game); the page cannot, and priced everyone who had played lately (26.8). Priced that way, "Other" came out at 15.7% against the 12.6% that happened, so the Other EVs shown against DK's first prices were too high. A man off the bench is now weighted by the share of his team's last ten games he got into (`app`; shown on his row as "gets in 70%"), and the bench multiplier was refitted to 0.75 under those conditions. Priced the way the page prices it, Other is now 12.6% against 12.6% (`--backtest` prints both versions; 2,664 games). Against tonight's DK prices that moved Other from +112% to +90% in POR at MIN, +46% to +27% in CHA at LAL, +33% to +18% in UTAH at LAC.
- **Fixed: eight All-Star games were in the data.** ESPN files them as regular season (East/West, the 2025 and 2026 mini-tournaments). One had 44 dunks, all credited to the players the model most cares about. Only the 30 clubs are kept now (3,898 games).
- **Fixed: a man coming back from injury was held out.** A player with no game in his team's last three stayed at 0% even when Rotowire listed him probable or questionable. Rotowire's chance now stands.
- **Fixed: a hole in ESPN's play-by-play went unnoticed.** One game in a sample of 60 was missing five made baskets. Each game's made baskets are now counted against the box score and a game short by more than two is left out of the backtest and the on-floor patterns (1 game; 6 more are short by one or two).
- **Fixed in `price_game`**: a starter just traded in (his last game was for another team) was dropped from his new team; the date cut-off is ESPN's UTC day, now said in its notes.
- **Checked and found sound**: dunk detection against the raw play-by-play of 60 random games (607 dunk plays; every missed or blocked dunk left out, none hidden under another play type; the shooter matched the box score for 1,322 of 1,327 player-games, the other five being the game with the hole). Each team's possessions within 1.1 of the other's on average; players' on-floor possessions add to five times the team's. The fitted season weights still win in the first 20 games of a season (785 games), where we are now. Bench players and players running hot both land on their priced rates.
- **Known and left**: favourites priced 40% and up made it 39.8% (241 of them, priced 45.2%), and starting guards made it 8% less often than priced. The page's pricing now runs through `FD.context` / `FD.entry` and is checked end to end against Python on a real game from the model file (within 0.002 points; 20 checks).
- **Backtest after the fixes**, knowing who played: log loss 2.177 (the first dunker priced at 11.3%, against 9.3% and 6.2% for the two baselines), top pick 29.1%, top three 60.7%. Monte Carlo within 0.18 points on the same rotation.
- **Checked**: the page in a browser against the local server with live Rotowire lineups and live DK prices, all five games.

### First Dunk: DraftKings' market is found (Quick Hits, "1st Dunk Scorer")
Max, 11-17: first dunk is now on DK (a screenshot of NY at TOR: ten starters and Other).

- **Why it was not found**: DK files the market in a subcategory of its own under Quick Hits. It is in neither the SGP feed nor a game's own market list, which is where `nba_named_markets` looked.
- **Fix** (`dk_api.py`): the reader now takes the league's subcategories whose name matches ("1st Dunk Scorer") and reads each one: two requests for the whole slate where it was one a game.
- **Read live**: all five of tonight's games, eleven selections each (ten starters and Other), prices adding to 116 to 117%. NY at TOR matched the screenshot price for price.
- **A new note on the page**: DK names its own ten starters. Where they differ from the lineup the page used, the page says who, because Other's price hangs on it. Tonight: POR at MIN (DK names Terrence Shannon Jr.; Rotowire has Jonathan Kuminga starting, questionable) and CHA at LAL (DK names Grayson Allen; Rotowire has Sion James).
- **Checked**: the page in a browser against the local server with live Rotowire lineups and live DK prices, all five games.
- **Not checked**: how DK settles a named player who does not start.
### Novig Scan: a long bet chip no longer pushes the page sideways
Max, 11-17: the page is getting off-centre (screenshot: the board scrolled left, a My bets chip running past the right edge).

- **Cause**: a My bets chip is one unbroken line, and one with two long team-total legs ("SMU team total Under 92.5 · Oral Roberts team total Under 65.5 · 3.35x") is wider than a phone, so the whole page could be dragged sideways.
- **Change** (`.chip` in `public/nba_scan.html`): a chip is at most the width of the screen; the slip's text is cut short with "…" and the name, stake and × stay. The full text is still in the chip's title.
- **Checked** in a 390px browser with stand-in chips of that length: the page is exactly as wide as the screen. Not looked at on the live board.

### Novig Scan: the All tab folds a slip's other lines under it
Max, 11-17: do the "+3 more" when the lines are like that (XAV Under 96.5 + CLEV Under 62.5, then Under 97.5 + Under 62.5 as its own row); it clogs the feed.

- **Change** (`shape`, `cardOf` in `render`, `public/nba_scan.html`): on the All tab, rows of one board that are the same slip at different lines (same game or player, same legs and sides) are one card. Its head is the best of them by EV; the rest sit under a "+N more" chip. A different slip on the same game (CLEV +34.5 + CLEV Under 62.5) keeps its own row. The other tabs are as they were.
- **Checked** in a phone-sized browser on stand-in rows of the screenshot's two games: three cards from six rows, the chip opening and closing its own card only. Not looked at on the live board.

### First Dunk: rebuilt on possessions, with lineups and statuses set automatically and DraftKings' "Other" line
Max, 11-17: a spec for the model (possession rates, pace, opponent, tip, rotation, closed form and Monte Carlo, `price_game`, walk-forward validation), then: pull prices from DK, pull starting lineups from somewhere, DK lists the ten starters and then Other, and the tool should set starting / bench / out itself and adjust for a doubtful starter. This replaces the per-minute model of the entry below.

- **Data** (`public/data/nba_dunk_games.json`, 3,906 games: 2023-24, 2024-25, 2025-26 and this season through 11-16): ESPN's play-by-play, with every made dunk (time, player, team), the substitutions followed through all four quarters and overtime, each team's possessions, each player's possessions on the floor, live-ball turnovers, and who won the opening tip. The on-floor minutes rebuilt this way are within 0.26 of the box score's a player a game.
- **Player rate**: made dunks per 100 possessions on the floor, this season at full weight and last season at 0.3, with 100 possessions of his position's average mixed in. The suggested weights (1.0 / 0.6 / 0.3) scored a little worse; two seasons back added nothing.
- **Game adjustments**: the matchup's pace (both teams' possessions a game against the league's), the other team's dunks allowed per possession, and the home team's rates up 6% (the visitors' down 6%; home teams made 52.9% of first dunks). A man off the bench is priced at 0.8 of his rate, which is what makes "Other" come out right.
- **Built, tested and left off** because each made the backtest slightly worse: the other team's live-ball turnover rate, the team's dunks over what its players' rates expect (team dunk strength beyond its players), the team's dunks in its opening six minutes over expected (speed of its first dunk), and a bump for the team likelier to win the tip. The team that won the tip made the first dunk 52.1% of the time (3,885 games); which team will win it is not predictable enough beforehand to use. All four are settings in `PARAMS`.
- **Rotation**: one-minute stints. Each man's share of each of the first 24 minutes on the floor comes from his own games as a starter and off the bench, with 8 games of the league's pattern for his role and minutes mixed in.
- **The price**: per minute with total rate L, P(first dunk in it) = P(none before) × (1 − e^−L), and a player's share is his rate over L, leaned toward the bigger dunkers (power 1.1). What is left over is the no-dunk chance (about 0.03% a game; none of the 3,906 games went without one). The page also shows the expected minute of the first dunk and of each team's own first.
- **Monte Carlo** (`--mc`, 200,000 runs a game): within 0.15 points of the closed form for every player on the same rotation, and within 1.5 points when each man's rotation is drawn from his own past games instead of averaged.
- **Backtest** (`--backtest`, 2,672 games over three seasons, each priced only from the games before it, that night's starters known): the first dunker was priced at 11.4% (geometric average; log loss 2.175), against 9.3% pricing the starters by dunks a game and 6.2% pricing the ten evenly. He was the top pick 29.1% of the time and in the top three 60.7%. Priced 20 to 30%: made it 25.1% (priced 24.4%). 30% and up: 35.4% (priced 36.5%). 2 to 5%: 3.1% (priced 3.3%). "Other" (anyone but the ten starters): priced 12.4%, happened 12.5%. Minutes to the first dunk: priced 5.2, happened 5.1.
- **The settings were fitted on those same games** (`--tune`, each setting over its grid in turn, twice round), so the numbers flatter the model a little. At the starting settings the log loss was 2.187.
- **Lineups and statuses** (`nbaLineups.js`, `/api/nba/lineups`): Rotowire's lineups page for today and tomorrow: each team's five, confirmed or expected, and its "may not play" list with each man's tag and Rotowire's own chance that he plays. Until Rotowire posts a game the page uses the team's last five and ESPN's injury list (out, or game-time decision at 50%). A man who has not played in his team's last three games is out unless he is listed to start.
- **An unsure starter** (`mix`): every way the unsure players can turn out is priced with its chance and the results added up (up to 8 unsure players, 256 lineups). When a starter sits, the team's next man up starts (most recent starts, then minutes).
- **DraftKings' "Other"**: the page adds a row for everyone DK does not name (before DK lists the game: everyone but the ten starters), reads DK's price for a selection called Other or Field, and shows its EV.
- **Refresh**: lineups, injuries and DK prices are asked for again every three minutes while the page is on screen and a game has yet to start.
- **Hot and cold**: a player whose last ten games are more than 25% off his full rate is listed at the foot of the page (128 of them tonight), and marked on his row, with the price he would get on those ten, when that moves his chance by more than 25%.
- **`price_game(home_starters, away_starters, date)`** in `scripts/nba_first_dunk.py` returns the table (player, probability, fair odds, sorted), Other, and the no-dunk chance; `status=` takes out / doubt / ques / prob and `odds=` adds EV. `--price NY TOR` prints it from the last fives on file.
- **Checked**: the page's pricing and its unsure-starter mixing against Python on a real game, and the Rotowire reader on a made-up page (`node scripts/nba_first_dunk_check.js`, 19 checks). The Rotowire reader on its live page for 11-16 (8 games, all confirmed). The page in a desktop and a phone-sized browser against the local server: tonight's five games on the fallback lineups, then with a made-up Rotowire lineup (a questionable starter, a doubtful bench man) and a made-up DK market of ten starters and Other.
- **Not checked**: Rotowire had not posted 11-17's games when this was built, so tonight's games have only been priced from the fallback. No dunk market was on DraftKings (New Jersey) either; with ten starters and Other it is probably posted once the fives are known, close to the tip. Whether Rotowire answers Railway's servers the way it answered this machine.

### First Dunk: a model for who makes each NBA game's first dunk (new FIRST DUNK tab)
Max, 11-17: could we make a first dunk model? Might be fun. DK has lines.

- **The model** (`scripts/nba_first_dunk.py`): a race. While he is on the floor a player dunks at his own rate: his dunks per minute this season and last (last season counts three quarters), with 100 minutes of his position's average mixed in. That rate is scaled by the dunks the other team allows and by the league's rate in that minute of the game. The first dunk is his in a given minute with the chance of no dunk before it, times the chance of one in it, times his share of that minute's rates (leaned a little toward the biggest dunkers, power 1.15). When he is on the floor comes from his own games as a starter or off the bench, minute by minute for the first half.
- **The data** (`public/data/nba_dunk_games.json`, 2,674 games, 2024-25 through 11-16): ESPN's play-by-play for every final: each made dunk with its time, the starters, and who was on the floor in each of the first 24 minutes (followed through the substitutions). The league makes about 9.5 dunks a game; half of first dunks come within 3.3 minutes and 90% in the first quarter, so who starts matters most.
- **Backtest** (`--backtest`): 1,439 games since the start of last season, each priced only from the games before it, with that night's starters known. The man who made the first dunk was priced at 11.1% (geometric average; log loss 2.197), against 9.1% pricing the starters by their dunks a game and 6.1% pricing the ten starters evenly. The top pick made it 30.2% of the time. Players priced 20 to 30% made it 24.3% (priced 24.4%); 30% and up made it 38.8% (priced 36.6%); 2 to 5% made it 2.9% (priced 3.3%). The bench is priced a little high as a group (14.2% against 12.9%).
- **The settings were fitted on those same games** (`--tune`): the prior's 100 minutes, last season's weight and the 1.15 were picked by this backtest, so its numbers flatter the model a little. Before the fit the log loss was 2.215.
- **The page** (`public/nba_dunk.html`, `?sport=nbadunk`): each game of the day with every player's fair chance and fair odds, and each team's share. Start / Bench / Out is set from the team's last game and ESPN's injury list and can be changed on the row; the odds reprice at once and the change is kept for the day. Late at night it opens on the next day's games.
- **DraftKings**: `nba_named_markets` in `dk_api.py` (`/api/dk/nba-first-dunk`) reads every NBA market with "dunk" in its name, one request a game, and the page puts each price beside the fair odds with the EV. A price can also be typed in (+650, or 7.5).
- **Daily refresh**: a step in the data workflow pulls new finals and rebuilds the rates.
- **Checked**: the page's pricing against the Python model on a real game (`node scripts/nba_first_dunk_check.js`, equal to 1e-16); the page in a desktop and a phone-sized browser against the local server, for tonight's five games: role changes, typed prices, a reload, the tab inside the main page. The DK reader on DK's live "1st Points Scorer" market, and the page's matching on a made-up dunk market.
- **Not checked**: no dunk market was on DraftKings (New Jersey) for tonight's games when this was built, so a real one has not been read; if its name has no "dunk" in it, it won't be found. How DK settles it (a listed player who sits, a game with no dunk) was not looked up.
- **Not in the model**: the spread and total, matchups, and a new starter's actual minutes.

### Novig Scan: Auto-scan moves on to each board's next day of games
Max, 11-17: no games are left; NFL pick up Thursday, NBA do tomorrow, soccer until its next games.

- **Change** (`nvCycleTick` in `server.js`): Auto-scan priced games starting before tonight's midnight, so a board whose games had all started had nothing to price until the next day. Each board now takes the games starting before the midnight that follows its soonest open game: today's while there are any, then the next day that has some (the NBA's tomorrow, the NFL's Thursday, soccer's next match day). Days after that are still Fetch only.
- **A board with no open game at all** rests ten minutes and is asked again, like one just priced. If Novig's game list can't be read, the pass is today's games, as before.
- **The page** says "each board's next day of games" where it said "today's games", and names the day the last pass ran through.
- **Checked**: both files load; Novig's live game lists read for NBA, NFL and soccer (soonest: tonight, Thursday, Friday). **Not checked**: no auto-scan pass was run here (no passcode or cycle on this machine), and the page was not opened.

### Novig Scan: the Bet button on Novig rows is gone
Max, 11-17: remove the Novig button.

- **Change**: the button, its "Placed it?" question and the stake on the `/n` link are all taken out; the page and `/n` are as they were before the entry below. A row's Novig price is still the link into Novig, and a bet is still noted in the opened row.
- **Checked**: nothing of the button is left in the page or the server, and the server file loads. Not opened in a browser.

### Novig Scan: a Bet button on Novig rows (opens Novig with the slip and stake filled in)
Max, 11-17: can we make something where Novig will bet itself? (Asked which he meant: a Bet button on Novig rows.)

- **Why it is not the Kalshi button**: Novig's API (docs.novig.com, read 11-17) signs straight orders and lets a maker price parlays, but has no call that buys a parlay from an account. The server can't place one. The only other way is the app's own private calls with a login, which is not built here.
- **The button** (`nbetLine` in `nba_scan.html`): a Novig row above fair shows **Bet $107 at 8.30x** on the row. One press opens Novig with the legs and the row's QK $ already on the slip; the bet is confirmed in Novig. Novig's link takes a stake after a partner id (`events/<outcome ids>/<partner>/<amount>`, docs.novig.com/affiliates/deeplinking); the partner id sent is `evc`. On a phone it opens the app (`novigapp://`), on a computer `/n/<ids>?amt=107` on this server, which goes to novig.com.
- **After the press** the row asks "Placed it?": **Save $107 at 8.30x** puts it under My bets in one press, **No** clears it. A different stake is still typed in the opened row.
- **Checked** in a desktop and a phone-sized browser against the local server, on a real CBB row marked above fair for the test: the link each one opens, the question on the row, the saved bet. `/n` with and without `amt`.
- **Not checked**: that Novig fills the stake in. novig.com answered this machine with a bot check, and the docs show the amount for the web link only, not for `novigapp://`. If the app opens the slip without the stake, or not at all, the partner id or the amount is what to take off.

## 2026-11-16 session

### Kalshi Scan: a Kalshi NBA Lines board (a player's prop with a game line)
Max, 11-16: any other NBA combos we can do on Kalshi? Yes, test it out.

- **The board** (`nbaline_candidates` in `scan_kalshi.py`, `--league nbaline`; the `kalshinbaline` board; a **Kalshi NBA Lines** tab on the Kalshi page): a player's milestone (points, rebounds, assists, threes, or points + rebounds + assists) with the side of a game line that goes with it, and his Under (No on the same milestone) with the other side. The lines: his team covering, his team's total, the other team's total, the game total, the first half's spread and total. The other team covering and an Under are No legs on Kalshi's "wins by over" and "Over" markets.
- **The r** is the Novig NBA Team board's (`nba_line_correlations.json`: league-wide for a player with that line on a team with tonight's spread, less one standard error). Asked where the fitted r is 0.30 or better (`--line-r`; the Novig board uses 0.42 and the spread only), each player's two strongest pairings (`--per`), 60 slips a pass, earliest game first.
- **Fair values**: every leg within 13 points of 50%, priced like a prop leg: the tighter of Novig's book on the same line and Kalshi's own.
- **Refresh and Bet on a No leg**: `reprice` read every leg as its Yes side; a No leg now takes the other side of the same book. (College rows were never re-read, so nothing was wrong before.)
- **Checked** on the one game not yet started (PHX at DEN): 16 slips built from live lines; with Kalshi's signed calls faked, each went out with the right Yes / No sides, and Novig's own price for the same 16 slips came in between 7% under and 5% over this board's fair values.
- **Not checked**: no real Kalshi price has been seen on this board (no key on this machine), and the tab was not opened in a browser.

### Kalshi Scan: bets are $25 for tonight
Max, 11-16: limit it to $25 for tonight.

- **Change**: one press of the Bet button stakes $25 (it was $100), and the server refuses any bet over $25 (it was $250), so a typed stake can't go higher either. `KBET_STAKE` in the page, `NV_KBET_MAX` in `server.js`.
- **QK $ on the Kalshi page is at $100 a unit** (`UNIT` in the page; it was the Novig page's $500). The earlier "1u = $100" change was made in the script, but the page works the column out itself, so it had not shown.
- **To undo after tonight**: put both back (or set `KALSHI_BET_MAX` in Railway for the cap alone). Nothing does it by itself.
- **Checked**: both files load.

### Kalshi Scan: the Bet button's first real bet landed on the right side
Max, 11-16: "Placed" (Lendeborg 25+ points with Podziemski 20+ points, the $2 test).

- **What Kalshi shows**: $1.88 in, pays $13.86, on the Yes side. With the fee that is $2 for $13.86, 6.93x, against the 6.69x the row showed. So the side the button accepts is right, the Trade-only key may accept a quote, and the price came in a little better than quoted.
- **The $2 test is gone** (`NV_KBET.ok` starts true in `server.js`): a redeploy forgot that the test had passed and would have asked for it again. The position is still read back after every bet, and a bet on the No side still turns the button off.
- **Not checked**: a full $100 press on the real exchange.

### Kalshi Scan: the Bet button is on the row
Max, 11-16: "I don't see it" (the button was inside the opened row; his rows were closed).

- **Change**: a Kalshi row above fair shows **Bet $100 at 6.69x** on the row itself, open or not, so a play is one press. What happened shows beside it. A stake typed in the opened row still overrides the $100.
- **Checked** in a phone-sized browser against the stand-in: the button on a closed row, one press, the bought message.

### Kalshi Scan: the Bet button stakes a flat $100
Max, 11-16: just do $100 for the Kalshi bets.

- **Change**: one press of the button stakes $100, not the row's quarter-Kelly amount; the button reads "Bet $100 on Kalshi at 2.91x". A number typed in the stake box still overrides it. The row's QK $ stays on the row as a guide.
- **The first press**: until one bet from the button has been seen on the Yes side, a press stakes $2 whatever was asked (it was refused outright before, which a flat $100 would have hit every time). The row then says it was the $2 test and that the next press bets the full amount.
- **Checked**: both files load. Not run against the stand-in again.

### Kalshi Scan: one unit is $100
Max, 11-16: 1u = $100; a click and it bets; most prices match the app.

- **Unit**: the Kalshi boards size stakes at $100 a unit (`--unit` in `scan_kalshi.py`; it was $250). A row's QK $ is its quarter-Kelly units times $100, and that is what one press of the Bet button stakes when the stake box is empty. The Novig boards are unchanged.
- **Price allowance back to 1%**: "must match" was a typo for "most match" (Max: the board's prices mostly match the app's on the bets he has placed). The exact-price rule added on that misreading was taken out again the same hour: a bet goes in if Kalshi's new answer is within 1% of the row's price and the slip is still above fair.
- **The price check**: Max reports most rows matching the app. That is his report; no pair of numbers was recorded here.
- **Still in place**: the first bet from the button is $2 at most, until one is seen on the Yes side. Bets placed by hand in Kalshi's app don't test which side the button's call buys.
- **Checked**: both files load. Rows priced before this keep their $250-unit stakes until the next Fetch.

### Kalshi Scan: a Bet button, and what is already held on Kalshi
Max, 11-16: can we have a one click bet button? And could it show what we have already bet?

- **Bet button** (`place` in `scan_kalshi.py`, run as `--bet`; `POST /api/nba/kalshi-bet`; the opened row on the Kalshi page): on a Kalshi row above fair, **Bet on Kalshi at 2.91x** buys the slip in one press, for the stake typed in the row's stake box or the row's quarter-Kelly stake when the box is empty. The legs are re-priced, a new request goes out for that stake, and the best answer is accepted. The row then reads "Bought: $2 at 2.91x (6.10 contracts)" and the bet goes on this device's bets list.
- **What stops a bet**: the price more than 1% worse than the row showed; the slip no longer above today's fair value; a stake over $250 (`KALSHI_BET_MAX`); no Kalshi passcode; another bet in flight.
- **The first bet is $2 at most.** Buying the combo's Yes means accepting a maker's bid for No (side "no" in Kalshi's call). That is my reading of Kalshi's docs and it has never met the real exchange, so after every bet the account's position in the combo is read back: positive is Yes. Until one bet has been seen on the Yes side the cap is $2; a bet seen on the No side turns the button off and says so.
- **On Kalshi** (`--positions`; `GET /api/nba/kalshi-positions`): the Kalshi page shows a strip of the account's open combo positions (dollars in, what each pays), read from Kalshi once a minute and after a bet, and a row whose legs match a held combo says "On Kalshi: $2 in, pays $6.10". Read only. It shows bets placed in the app too, not just from this page.
- **Checked** against a stand-in for Kalshi, through the server and a phone-sized browser: the $2 first-bet cap, the price floor, a bought bet, the $250 cap, the refusal without the passcode, the shut-off after a position on the No side, the button pressed on the page, the strip and the row line.
- **Not checked: no bet has been placed on the real Kalshi.** Unknowns until the first $2 bet: whether "no" is the right side to accept; whether the Trade-only key may accept a quote; whether the position shows within the nine seconds the script waits (if not the row says to look at Kalshi before betting again).

### Kalshi Scan: Novig's price for the same slip beside Kalshi's
Max, 11-16: to double check the Kalshi prices, show the fair value and Novig's price too.

- **Added** (`novig_price` in `scan_kalshi.py`; the row and its opened line on the page): each priced Kalshi row also asks Novig for the same slip, where Novig lists every leg on the same line (25+ points is its Over 24.5; the underdog covering and the Under are its own outcomes). The row shows `NV 2.89x` under Kalshi's price; opened, "Novig pays 2.89x for the same slip" with its EV at the row's fair value. The fair value was on the row already. A refresh asks Novig again.
- **What it tells you**: Kalshi far above both the fair value and Novig is the row to doubt first.
- **Cost**: one more Novig quote for each priced row, on top of what Novig's own boards ask from this server.
- **Checked** with real Novig quotes on six live slips (two each NBA, NFL, CBB): fair 5.70x against Novig 5.63x, 3.00x / 2.89x, 2.58x / 2.59x, 2.45x / 2.43x, 3.74x / 3.32x, 4.12x / 4.07x. The page was not opened to look at it.

### Kalshi Scan: a refresh no longer keeps an old fair value
Max, 11-16: Tristan da Silva 15+ points · 3+ threes at +12.5% (fair +225, Kalshi 3.66x) looks weird; every book has his 15+ points alone at +228 to +270.

- **What was wrong**: fair +225 is 31%, more than his 15+ points leg alone (about 27%: Kalshi 26 / 29, Novig 25 / 29), which can't be. The row's points leg was still carrying about 36%, from before his line fell (Novig's 12.5, once his main line, is now 40%). The refresh added an hour earlier re-read a leg only where Kalshi's book was no wider than the book it was first priced from; Kalshi's 15+ book was wider, so the old fair value stayed under a new price.
- **Fix** (`requote` in `scan_kalshi.py`): a refresh re-reads every NBA and NFL leg off Kalshi's book (5c wide at most). A leg with no such book fails the refresh with a message; nothing keeps an old fair value.
- **The slip now**: legs 27% and 47.5% at r 0.82 give fair about +300 (4.0x); at Kalshi's 3.66x that is about -8%.
- **Not checked**: that the stale leg came from an earlier pass is worked out from the numbers (which leg price gives +225), not seen in the server's saved rows. The fix was not run against a real Kalshi quote.

### Kalshi Scan: a row's refresh button works; requests are sized at $100
Max, 11-16: the refresh button doesn't work (and the Kalshi app showed Henry 80+ rushing yards + touchdown at 2.58x for $150 when the board said 2.77x, three minutes old).

- **Refresh** (`scan_kalshi.py --requote`; `nvRequote` in `server.js`): the button on a Kalshi row re-asks that one slip. An NBA or NFL leg is re-read off Kalshi's own book where that book is no wider than the one it was priced from, and the fair value rebuilt at the same r; college legs keep their fair value. It was refused outright before.
- **Request size**: each ask was for $25; it is now $100 (`--stake`), nearer what is bet. A maker can answer a small request better than a large one, which is one possible reason for the 2.77x against the app's 2.58x at $150; the other is three minutes on a moving leg. Which it was is not known: compare a refreshed row with the app at once.
- **Checked**: the refresh on one live NFL slip with Kalshi's signed calls faked (legs re-read, joint rebuilt, new EV). The button was not pressed in a browser.

### Kalshi Scan: a leg is priced off the tighter book, Novig's or Kalshi's
Max, 11-16: where does Davis 25+ points' fair value come from? (Then: yes, use the tighter book.)

- **What it was**: Novig's book on Over 24.5 whenever it was inside 4c. For Davis that is a thin alt line (41.5 / 45.0, 3.5c wide, 17,000 traded; his main line is 23.5) while Kalshi's own 25+ book was 43 / 44.
- **Now** (`pick_leg` in `scan_kalshi.py`, NBA and NFL): each leg takes the tighter of the two books on its line; where they are within a cent of each other in width, the average of their two fair values. A row is marked ~ when a leg's book is wider than 4c, whichever book it is. CBB is unchanged (Novig only: Kalshi's college books are 8 to 10 cents wide).
- **Checked** on tonight's live lines with `--dry`: Davis 25+ at 0.43 off Kalshi's book. Close to tip Kalshi's star props are a cent wide, so most NBA legs now come off Kalshi's own book or the average.

### Kalshi Scan: its own page and its own slot on the server
Max, 11-16: a separate Kalshi tab, so the two scanners can run at the same time.

- **Its own page**: the Kalshi boards moved off the Novig scan page to a page of their own (`nba_scan.html?kalshi=1`: Kalshi NBA, Kalshi NFL, Kalshi CBB, no Auto-scan). In the main app it is a **KALSHI SCAN** tab (`?sport=kalshiscan`). The Novig page no longer shows any Kalshi tab, and Kalshi rows are no longer on its All tab.
- **Its own slot** (`NV_KRUN` in `server.js`): a Kalshi pass no longer waits for a Novig pass or holds one up. Novig's Auto-scan keeps going while Kalshi is fetched. Still one Kalshi board at a time.
- **Getting in**: with the Novig scanner open, tap the EVC label five more times; the Kalshi page opens and asks for its passcode once. After that the KALSHI SCAN button stays on that device. The earlier ways in (`#kalshi`, typing kalshi in the filter, three clicks on the Novig title) are gone; three clicks on the Kalshi page's title ask again after a wrong passcode.
- **Kalshi links** (Max: possible to add Kalshi links?): a row's price links to its game's page on Kalshi (`kalshi.com/markets/kxnbagame/game/kxnbagame-<game>`, and the NFL and college equivalents), where the combo is built by hand. No link that fills the slip in was found. The address follows Kalshi's usual pattern but was not opened from here: Kalshi's site turns this machine away.
- **Checked** in a browser against the local server with a stand-in for Kalshi: the Novig page's tabs (no Kalshi), the Kalshi page's three tabs after the passcode, a Kalshi CBB pass running while the Novig NBA board showed free, and the app opening the Kalshi page at `?sport=kalshiscan`. The five taps on the label were not clicked through.

### Novig Scan: a Kalshi NFL board, and the Kalshi passcode typed into the name filter
Max, 11-16: price NBA, NFL and CBB on Kalshi tonight; and nothing asks for the passcode when the scanner is opened from the app.

- **Kalshi NFL** (`scan_kalshi.py --league nfl`; the `kalshinfl` board; a hidden **Kalshi NFL** tab): one player's own props, both legs Yes, every pair the Novig NFL board prices (receptions, receiving yards and a touchdown; a quarterback's attempts, completions, yards and passing TDs; rushing yards, carries or rush + receiving yards with a touchdown) at r 0.25 or better. Legs, fair value, price, fee and the 60-slip cap as on Kalshi NBA. 54 slips on tonight's game and Thursday's; 46 with both legs on Novig's book (Novig lists the round-number yards lines Kalshi uses).
- **Not on it yet**: quarterback + receiver stacks, props with game lines, three legs, Unders.
- **The passcode**: the prompt only came up with `#kalshi` on the address, which a link from the app doesn't carry. Typing `kalshi` in the "Filter by name" box now asks for it too. So do three quick clicks on the scanner's own title (the scanner opens inside the main app, where the address can't be changed); with the passcode already in, the same clicks offer to hide the tabs again.
- **Kalshi CBB** (`--league cbb`; the `kalshicbb` board; a hidden **Kalshi CBB** tab), added after the NFL board: a game's spread with its total, the two pairings that go together in `cbb_line_correlations.json` (favourite + Under and underdog + Over at r 0.04; favourite + Over and underdog + Under at 0.14 on spreads of 20+). The underdog covering and the Under are No legs on Kalshi's "wins by over" and "Over" markets. Fair values are Novig's books on the same lines (Kalshi's own college books are 8 to 10 cents wide); each game is matched to Novig's by start time and team code, and a game Novig doesn't list is left out. 42 slips on 21 games tonight. With r this small a slip is above fair only where Kalshi's makers price it under two unrelated legs by more than the fee; the tape earlier showed them pricing spread + total as unrelated, so expect few.
- **Start times fixed on all three Kalshi boards**: Kalshi's `occurrence_datetime` is about three hours after the start, so rows showed a start three hours late and a game already under way could still be asked. The start is now Novig's where the player or game is on Novig, else Kalshi's time less three hours.
- **Checked**: the 54 NFL slips built from live lines; the passcode typed into the filter and the NFL tab opened in a browser against the local server. The CBB slips' legs and sides (Yes / No) checked against a stand-in. No real Kalshi price has been seen on the NFL or CBB board.

### Novig Scan: the Kalshi NBA tab is hidden behind its own passcode
Max, 11-16: hide the Kalshi tab, password yyy, since it asks with my API key. (The board's first real pass priced: Davis 25+ with Young 20+ at 5.46x, +14.8%.)

- **Server** (`server.js`): the Kalshi board answers only to a second passcode (`X-Kalshi-Key`; `yyy`, or `KALSHI_TAB_KEY` on the server). Without it the board can't be read or started (423), its rows stay off the All tab, and a pass on it shows to others as "another" board.
- **Page**: the tab is hidden until the passcode is on the device. Open the scanner with `#kalshi` on the end of the address and type it once; it is kept on that device. A wrong one is forgotten at the first refusal and the tab goes away again.
- **Also**: the price column's heading follows the board (Kalshi, DK, Novig); it said Novig on every tab.
- **Checked** in a browser against the local server: no tab without the passcode, a wrong passcode refused and dropped with the main passcode kept, the right one showing the tab on that visit and the next. The passcode sits in the repo's code; anyone who can read the repo can read it, so set `KALSHI_TAB_KEY` in Railway if the repo is shared.

### Novig Scan: a Kalshi NBA board (the NBA slips asked as Kalshi combos)
Max, 11-16: the Kalshi key is saved in Railway (`KALSHI_KEY_ID`, `KALSHI_PRIVATE_KEY`; made with Read all data + Trade only).

- **Added** (`.claude/skills/nba-sgp-fv/scan_kalshi.py`; the `kalshinba` board in `server.js`; a **Kalshi NBA** tab on the page; `cryptography` in `requirements.txt` for the signing). Per player with open Kalshi props on a game not yet started: each team's two highest points lines together (r 0.0, asked first), Points + Threes, and his other pairs at r 0.25 or better. Every leg is a Yes on a Kalshi milestone (25+ points is Over 24.5), on the one nearest Novig's main line.
- **Fair value**: each leg is Novig's book on the same line where it is tight, else Kalshi's own bid and ask, 5c wide at most (marked ~). Legs between 15% and 85% only.
- **Price**: for each slip the script creates the combo, sends a $25 request for quote, waits 3 seconds, reads the makers' answers and deletes the request. Buying Yes costs 1 less the best No bid; Kalshi's fee (7% x price x (1 - price)) goes on top. The script has no call that accepts a quote or places an order.
- **Fetch only, 60 slips a pass**: Auto-scan leaves the board out and one row can't be refreshed by itself. Each ask is a real auction on the account; Kalshi makes asking dearer for accounts that ask often and never accept, and allows 5,000 new combos a week.
- **Checked**: 60 slips built from Kalshi's and Novig's live lines (58 with both legs on Novig's book). The whole pass through the server and the page (phone-sized browser, the tab, an opened row) with Kalshi's signed calls answered by a stand-in that verifies the signature; the key read both pasted on one line and with `\n` breaks.
- **First real pass, same day**: the Trade-only key was accepted, and the combo and the request for quote went through. Kalshi refused the read of the answers (403: it must be marked as the account's own requests); the read now sends `rfq_user_filter=self`.
- **Not checked: no real Kalshi price has been seen.** The key is on the server only. Three things are assumptions until the first real pass: that a key with Trade (not Full access) may create combos and requests for quote (if not, the board says so and names the fix); that same-game NBA combos are made in `KXMVECROSSCATEGORY-R` (the collection on today's tape; the script tries a second one); and that makers answer a $25 request inside 3 seconds. `python3 scan_kalshi.py --check` on the server tests the key alone and asks nothing.

### Kalshi and Polymarket looked at for the same scan (nothing built yet: a live price needs an account key)
Max, 11-16: can the Novig logic be done on Kalshi or another exchange?

- **Kalshi has the slips**: its combos take two or more legs from one game: player points, rebounds, assists, threes, NFL yards, receptions and touchdowns, spreads, totals, moneylines. Its public API reads from here with no key: every leg's book, every combo market and every trade.
- **What it lacks is Novig's keyless quote.** A combo price on Kalshi is an auction (create the combo, send a request for quote, read the makers' answers), and each of those calls must be signed with an account's API key. Polymarket's combos work the same way and need its account credentials. So a live board is possible, but only with a key on the server.
- **Fee**: Kalshi charges the taker 7% x price x (1 - price) a contract (its fee schedule; the combo series is on the standard rate). Novig's parlay fee is the same shape at 10%.
- **A first read without a key, from the public trade tape** (two pulls about 30 minutes apart, 2 and 14 minutes of trades; about 3,000 combo trades a minute, most of them 3+ legs or across games). 170 two-leg same-game combos a taker bought had both legs on books 4c wide or less; 121 of those had both legs between 15% and 85%, where a whole-cent book is a usable fair value. Legs were priced off Kalshi's own books, worst-case devig, and joined at this repo's r.
  - NFL, one player's rushing yards + touchdown (7): Kalshi's implied r +0.42 against our +0.49; after the fee, median -1.9%, range -7% to +6%, 3 of 7 above fair.
  - NBA teammates' points, both Yes (3): implied r -0.01 against our 0.00; median -4.2%, one at +8.5% (Davis 20+ with Young 25+, implied r -0.20, a $1 trade).
  - NBA, one player's pairs (4): implied r +0.49 against our +0.42; median -3.6%.
  - Shapes with no r of ours applied: moneyline + total and spread + total priced as unrelated (implied r about 0), opposing players' touchdowns +0.01, teammates' touchdowns -0.12.
- **What that says**: on these few trades Kalshi's makers price the correlation close to this repo's numbers, so the price lands near fair less the fee. Nothing like Novig's NBA teammates discount showed up, but three trades can't rule it out. The sample is small and it is what other people chose to buy, not the scanner's slips; the NBA games were three hours off.
- **To build the board**: a Kalshi API key (key id + private key) set on the server. Then the scanner's own slips can be asked directly. Two costs to know first: Kalshi raises the price of asking for accounts that ask often and rarely accept, and an account may create 5,000 new combos a week.
- **ProphetX, looked at the same day** (Max: check ProphetX too). It is the closest to Novig: one call takes a slip's legs and answers with a parlay price in about two seconds (`POST cash.api.prophetx.co/parlay/api/v1/affiliate/quotes`, 2 to 12 legs, American odds back, or nothing when no maker answers). But the call needs a token ProphetX issues on request (hello@prophetexchange.com, "Affiliate Parlay Quotes"), and reading its lines needs a second one (Market Data API, also on request). Without a token the quote call answers 401 from here. The price it returns has no fee in it, and ProphetX's docs give no fee rate (it is set per account), so what the slip pays would have to be checked against the app. Nothing was priced.
- **Not looked at**: Sporttrade.

### NHL looked at again (still nothing above fair; the boards stay hidden)
Max, 11-16: EV plays in every league but the NHL.

- **Two players, both Yes** (28 slips, six games with tight books, two days before the games): Novig prices every pairing as positively related, opponents included. Its implied r: teammates' shots + shots +0.21, teammates' goal + goal +0.18, opposing skaters' shots +0.19, goals +0.19, points +0.16, teammates' points +0.47.
- **What two seasons of game logs say** (3,177 team-games; each skater's hits centred on his own season rate): a team's top two shooters' shots +0.03, top two scorers' goals +0.01, opposing top shooters' shots -0.01, opposing scorers' goals -0.02, opposing scorers' points 0.00 (all within 0.05 of zero); teammates' top two scorers' points +0.30. So every Yes + Yes slip is far under fair.
- **The other way round is no better**: one Yes with the other's No (38 slips, a second ask on none because none came back above fair), priced at the measured r: teammates' shots -20% at the median (best -16%), opposing shots -22%, teammates' goals -26%, opposing goals -24%, opposing points -15%. Novig is not wrong about the direction; it takes a far bigger margin on NHL player parlays than on the NBA's. Draisaitl and McDavid's goals: Yes + Yes at 4.33x and Yes + No at 3.05x add up to 56% for an event (Draisaitl scores) its own book has at 42%.
- **Game lines only** (moneyline, puck line either way, with the total Over and Under; 40 slips on four games): 0 above fair, medians -8% to -11% by shape. Measured r of a result with the total is about zero except win-by-two with Over 5.5 (+0.17), and Novig charges more than that too.
- **Caveat**: all of it two days before the games, when few books are tight. Worth one more look on a game day before calling the NHL closed.

### Novig Scan: a DK NBA board (the NBA slips priced on DraftKings)
Max, 11-16: can a scan like this be done for DraftKings? Try anything to get it to work.

- **What was there already**: `dk_api.py` reads DraftKings' slate and every line, and prices a same-game parlay with DraftKings' own `calculateBets` call (`_price_combo`), the path the main app's DK pricing uses.
- **Added** (`.claude/skills/nba-sgp-fv/scan_dk.py`; the `dknba` board in `server.js`; a **DK NBA** tab on the page): per player on tonight's DraftKings slate, Points + Threes Over at DraftKings' own O/U lines, his other Over + Over pairs at r 0.25 or better, and each team's two highest points lines together (r 0.0). 172 slips on tonight's slate. Each leg's fair value is Novig's exchange book on the same line where it has a tight one, else DraftKings' own Over / Under with the margin taken out (53 of the 172 have such a leg; marked ~). The row shows DraftKings' parlay price, EV, stake, and what its two legs multiplied would pay.
- **Fetch only**: Auto-scan leaves the board out (each price is a request DraftKings sees), one row can't be refreshed by itself, and the rows appear on the All tab tagged DK NBA.
- **The catch**: DraftKings answers the price call only from a connection it trusts. From the machine this was built on it refused (403, its bot protection; the slate and the lines read fine), and nothing was done to get around that. So **no real DraftKings parlay price has been seen by this board**. On the server it will price if the main app's DK pricing is working there (a fresh DK cookie, or `DK_PROXY`); if DraftKings refuses, the pass stops after four refusals and the board says so.
- **The pasted cookie reaches it** (fixed the same day): the board's pass is started with the DK cookie saved in the main app (Soccer tab, "DK cookie"), as the app's own DK pricing is. The first version started it without.
- **Checked**: the 172 slips built from DraftKings' and Novig's live lines; the whole pass through the server and the page (phone-sized browser, the tab, an opened row, the All tab) with DraftKings' price call replaced by a stand-in; and the real call from here ending with the refusal message on the board.

### Novig Scan: the status line says when Auto-scan is resting
Max, 11-16: "doesn't seem to be scanning" (every board priced 3 to 7 minutes ago, "next: NBA", nothing moving).

- **What it was**: nothing wrong. With today's games only, a round of all six boards takes a few minutes, and then every board is inside its ten minutes' rest (no board more often than every ten minutes), so nothing runs until the first one is due.
- **Change** (`nvCycleState` in `server.js`, `autoLine` on the page): between passes the line reads "resting (no board more often than every ten minutes) · next: NBA in 3 min".
- The ten minutes is unchanged. Halving it would double the asks Novig's pricers see from this server.
- **Checked** with a stand-in scanner that ends at once: the board and the time to it came back right between passes. The page was not opened.

### Novig Scan: doubtful NBA players are hidden, questionable ones carry a Q
Max, 11-16: Jaylon Tyson headed the All tab at +22% an hour after he was downgraded to doubtful.

- **What was wrong**: the board hides players ESPN lists as Out, Injured Reserve, Suspension or Doubtful, but ESPN's NBA report has no Doubtful (or Questionable) status. Both are "Day-To-Day", with the word in the note ("Tyson (ankle) has been downgraded to doubtful for Monday's game against the Bulls"). So no doubtful NBA player was ever hidden. The NFL report does use Doubtful and Questionable.
- **Fix** (`nvOutRefresh`, `nvFlag` in `server.js`): a Day-To-Day note about today's game (the weekday it names, Eastern) is read. Doubtful, ruled out, out, won't play: the player is hidden like any other out. Questionable: his rows stay and carry a **Q** beside his name (hover or hold for the note), on his board and on All. A note about another day's game is ignored: it says nothing about tonight. NFL Questionable players get the Q too.
- **Still true**: the report is read every ten minutes and ESPN's note can trail the news (Tyson's was posted about an hour before the screenshot). A big number on a role player is worth a look at the news before betting.
- **Checked** against ESPN's live report with a stand-in board: Tyson and Larsson (doubtful) hidden, Watson and Embiid (questionable, Embiid on a two-player slip) flagged, Mitchell untouched, VanVleet ("ruled out for Sunday's game", yesterday) untouched. The page was not opened to look at the Q.

### Novig Scan: NBA teammates' points, Over + Over
Max, 11-16: Points + Threes are dead; what else for the NBA? (Then: yes, build it.)

- **Added** (`nba_mate_candidates` in `scan.py`; `--no-mates`): on the NBA board, each team's two highest points lines, Over + Over, as one slip under both names. One ask a team, not gated by the Points + Threes quote. Priced as unrelated legs (`NBA_MATE_R` 0.0).
- **Why unrelated**: on four seasons of box scores (each player's line his median over his previous 15 games, 20+ minutes) a team's top two scorers both go Over at r +0.02 on 6,578 team-games (two-sigma range -0.03 to +0.06), the same at 20+ and 24+ points a game; 0.0 is that less one standard error. Pairs don't differ from one another by more than chance (204 pairs with 40+ games together), so no pair has its own number.
- **Why it can pay**: Novig often prices the two as if one's night cost the other's. 11-16, 16 teams: its quotes implied r -0.05 at the median, and -0.12 to -0.15 on Jokic + Murray, Davis + Young and Maxey + Brown (+6% to +10% against r +0.02; 8 of 16 above fair, median +0.4%).
- **Probed the same day and not added**: one player's Over + Under (Novig quotes it; points Over + assists Under on six stars -6% to -30%); opposing stars' points Over + Over (measured r +0.06, Novig about the same: 8 slips, median -2.7%); teammates' rebounds, opposing rebounders and opposing passers (unrelated in the data, -0.03 to +0.03). Rebounds Over + game Under is 0.06 to 0.12 and + the opponent's team total Under 0.09 to 0.16 in `nba_line_correlations.json`: under the 10% fee.
- **Teammates' assists and rebounds, researched and not added** (Max, 11-16: do the same with assists and rebounds, research first). Box scores, same method: top two passers' assists Over + Over r -0.04 to -0.02; top two rebounders' rebounds 0.00 to -0.03; the top passer's assists with a teammate's points +0.08 (+0.03 to +0.13) and with a teammate's threes +0.10 to +0.12; a rebounder's rebounds with a teammate's points or assists 0.00 to +0.02. Novig, 61 slips on 16 teams with a second ask: assists + assists 0 of 15 above fair (median -2.5%; its implied r -0.07 is close to the measured one); rebounds + rebounds 2 of 15 (median -6.0%); assists + a teammate's points 6 of 15 but none over +2.6% (median -2.3%); assists + a teammate's threes 4 of 16, best +4.5% (median -2.9%). Nothing like the points pairs, where Novig's implied r was -0.12 to -0.15 against a measured +0.02.
- **More NBA slips looked at and not added** (Max, 11-16: keep looking). All on tonight's 16 teams, with a second ask on anything above fair.
  - Teammates' combined stats, both Over, measured as unrelated (PRA + PRA r +0.01 to +0.04, points + assists pairs +0.03, points + rebounds pairs +0.02, two shooters' threes about 0, a scorer's points with a teammate's PRA +0.02): PRA + PRA 3 of 16 above fair (median -3.4%, best +4.7%), points + assists pairs 3 of 7 (best +1.0%), points + rebounds pairs 1 of 8, threes + threes 1 of 16 (median -6.9%), points + a teammate's PRA 3 of 16 (best +3.5%). Jokic + Murray, +8% on points, is +0.7% on PRA: the discount is on points.
  - Three scorers' points, all Over (0.93 times unrelated in the data): 2 of 13 above fair, median -9.6%. The two were PHI (+9.3%) and BOS (+5.0%).
  - A team's third and fourth scorers with the top two: r -0.03 to -0.07, about what Novig charges, so the teammates slip stays at the top two.
  - One player's combined line with one of its own parts (points + PRA, rebounds + points-and-rebounds, assists + rebounds-and-assists): Novig refuses these ("Invalid parlay combination"). Two combined lines together (points-and-assists + PRA) it takes and prices at r 0.85 to 1.00 against a measured 0.78 to 0.82: -15% to -22%. Threes + PRA for real shooters -10%.
  - Not looked at: steals and blocks (Novig lists them; the box scores on disk hold minutes, points, rebounds, assists and threes only).
- **The line beside, tried on NBA game lines and not added**: the CBB slips and their moved-line versions run on three NBA games with NBA r's (65 quotes, team totals and first-half legs on Pinnacle's price). Every moved-line version came back within about 3% of its own slip (MEM @ WAS -2% to -11% throughout, ORL @ BOS -4% to -13%), so on the NBA Novig's price does follow the line and the extra asks would find nothing the slip doesn't. CHI @ CLE was above fair on nearly every spread slip, moved or not (+2% to +8%): that game, not the line.
- **Checked** end to end on PHX @ DEN: Jokic 26+ + Murray 25+ fair +322, Novig 4.56x, +8.1%, the same on a second ask; Booker + Brooks -10.6%. The row was opened on the page in a browser. One slate only.

### Novig Scan: my bets are kept on each device only
Max, 11-16: other people look at the scanner too; hide the bets and keep them local.

- **Change**: the bets list lives in the browser (`nbaScanMyBets`) and nothing about a bet is sent to the server. The `/api/nba/novig-bets` routes are gone, and the server's saved list is set aside at start (`novig_bets.old.json`, not deleted). Another person with the passcode sees the boards and none of your bets.
- **What you lose**: the phone and the computer no longer share one list. A bet shows on the device it was entered on.
- **Bets already entered**: each device starts from the copy it had kept of the old shared list, so a device that had the page open before still shows them (anyone else's that did, too, until those games are three days old).
- **Checked** in a browser on a stand-in board: the old copy came over, a new bet was added and was still there after a reload, no request about bets went to the server, a second browser with the same passcode showed no bets, and the old route answers 404.

### Novig Scan: soccer priced by measured correlations, with the line beside and the mirror slip
Max, 11-16: build it (after the research below).

- **Fair value** (`slip` in `soccer_candidates`; `price.quad_joint`; `public/data/soccer_corner_correlations.json`): a Gaussian copula's joint at the legs' own prices, with each pair of legs' r measured on 19,761 top-five-league matches by strength of favourite, times a scale per shape so it matches the counted hit rate on average. It replaces one fixed lift per favourite strength, which was right only at the 50/50 corner lines. At those lines the two agree (Slovenia: x1.24 against x1.26; with Over 2.5 x1.45 against x1.40).
- **How good**: at the main corner lines and one corner either side (nine combinations per favourite strength), the scaled joint is within 5% of the counted hit rate for every shape the board asks.
- **The mirror**: underdog to win + favourite's corners Over + underdog's corners Under, where the favourite is under 70% to win (`SOCCER_DOG_MAX`; above that the fit is up to 11% out on few matches).
- **The line beside**: each three-leg slip is asked again with a corner leg moved one line, where that line has Pinnacle's price or a Novig book inside 10c. On today's Nations League board that was 4 extra slips over 13 matches: few corner lines have a usable second price.
- **Data** (`scripts/soccer_corner_correlations.py --fetch 2016 2026`): downloads the seasons from football-data.co.uk into `public/data/soccer_matches.json` and rebuilds the correlations with their checks.
- **Checked live** on Slovenia v North Macedonia with the league list pointed at the Nations League for the test (6 slips, all priced): the three favourite slips -9% to -11%, the mirror 26.8x against a fair +2161 (+19%, the same on a second ask), its moved-line version +11%. **Not checked on a major-league match**: Novig has no corner books on one today. The page was not opened on the soccer tab.

### Soccer SGPs researched further (nothing changed on the board)
Max, 11-16: research more on soccer SGPs.

- **Game-line slips in the major leagues: no.** On two EPL matches every way of betting a draw with a total or BTTS (nine slips a match) came back -13% to -60% against Pinnacle's own combo price, its correct scores and a goals model; Man City v Fulham's thirteen win / total / BTTS / spread slips were -8% to -24%. The long shots Novig overpaid on the Nations League matches earlier today are not there on the EPL.
- **A goals model against history** (two Poisson means and a low-score term fitted to each match's closing home, draw and Over 2.5 prices; 19,763 top-five-league matches): right within 2% on win & total and on BTTS & win. Off on draws: 2-2 or higher happened 15% more often than the model, 0-0 13% less, a win by two or more 7% less. Novig's draw slips are far enough under fair that this doesn't rescue them.
- **Corners are the one loose spot, and the board's fair value there is coarse.** It uses one lift per favourite strength; measured by line, the favourite win + his corners Under + underdog's corners Over hits x1.15 to x1.61 as often as unrelated legs (higher with a harder corner line, lower with an easier one). So a row on a line a corner off 50/50 can be up to 15% out, either way.
- **A fix that holds at every line**: one correlation per pair of legs (result with the favourite's corners 0.22, result with the underdog's 0.09, the two corner legs 0.17, by favourite strength) through the three-leg joint the other boards use gives the counted hit rate within 5% on all 36 line combinations. That would also let the board ask the corner line beside, as CBB now does.
- **The mirror** (underdog wins + favourite's corners Over + underdog's Under): x1.3 to x1.9 by line. The same joint is within 6% of the count where the favourite is under 60%, and 10% to 25% too high above that (few games), so it would be for even matches only.
- **Not checked live**: Novig has no corner books on a top-five-league match today (they open nearer kick-off).

### Novig Scan: CBB slips are asked again with a leg moved one line
Max, 11-16: after the Pinnacle lines are found, check the line beside too (U88 + U74 paid +230 where U88 + U76 paid +225).

- **Change** (`beside`, `row` in `cfb_candidates`; the `moved` stage in `scan()`; `--alt-gate`, `--no-alts`): each two-leg CBB slip also gets versions with one leg moved to the next line, one easier and one harder, where that line has a fair value (Pinnacle's on team totals and the first half, Novig's own tight book on the game's spread and total) and its chance stays between 25% and 75%. They are asked after the slips themselves and show as ordinary rows under the game.
- **When they are asked**: always for slips with a team-total or first-half leg; for spread + total slips only when the slip itself priced within 8% of fair.
- **Why not gate them all**: live on ACU @ MOST (21 slips, all priced), ACU +5.5 + ACU Under 67.5 paid 4.04x (-39%) and ACU +6.5 + Under 67.5, the easier slip, paid 5.95x (+10%). Both team totals Under: -26% at 72.5 / 67.5, +7% at 72.5 / 66.5, +3% at 73.5 / 67.5. Novig's price on these does not follow the line, so a slip's own EV says nothing about the line beside it. The eight spread + total versions all came back within 3% of their slip (-7% to -13%).
- **Cost**: about three times the asks on team-total games. Today's slate: 104 slips and 353 moved-line versions over 22 games (180 always asked, 173 gated), counted without quoting.
- **Checked**: that one game end to end against Novig, slips above fair settled over two asks as usual. A whole pass was not timed and the page was not opened.

### Novig Scan: soccer is the major leagues only
Max, 11-16. `SOCCER_LEAGUES` is the top five (EPL, Serie A, La Liga, Bundesliga, Ligue 1), which the lifts were measured on, and the Champions League. Dropped: Europa League, MLS, Liga MX, UEFA Nations League, FIFA World Cup, FIFA Club World Cup.

### Soccer explored (nothing changed on the board)
Max, 11-16: explore other soccer; check BTTS and Novig's SGPs against Pinnacle, prebuilt combos included.

- **Leagues**: Novig lists soccer in eight leagues (66 matches), all of them already asked.
- **BTTS against Pinnacle**: on 43 matches with both, Novig's Yes and No offers sit either side of Pinnacle's no-vig price; taking the better offer is -4% to +1%.
- **Novig's parlays against Pinnacle's prebuilt combos** (result & total goals, BTTS & result, BTTS & total goals; fair = Pinnacle's combo market with its 6% to 8% margin taken out in proportion; eight Nations League matches, 128 quotes): median -8% to -9% for each kind. 17 quotes above fair, nearly all long shots with the draw or the underdog (Draw & Over, No & Draw, underdog & either total), and Novig paid more than Pinnacle's own price, margin included, on many of them (Germany v Netherlands No & Draw 27.6x against Pinnacle's +2053, the same when asked again). Taking the margin out in proportion flatters long shots, so those EVs are high; paying more than Pinnacle's price is not affected by that. Not checked on a major-league match, and Pinnacle's limit on these is $150.
- **Goalscorer + his team to win**: priced above the goalscorer's own chance. Nothing there.
- **Other corner shapes**, measured on 19,761 top-five-league matches (football-data.co.uk, 2015-16 on; the same method gives the board's existing lifts): underdog wins + favourite's corners Over + underdog's corners Under hits x1.37 to x1.62 as often as unrelated legs would; underdog wins + favourite's corners Over x1.16 to x1.37; favourite -1.5 + his corners Under + underdog's Over x1.25 to x1.47. Total corners with total goals, and BTTS with corners: unrelated (x0.95 to x1.06). On two even Nations League matches Novig priced the first shape at about 14x where x1.22 was needed, twice running; on lopsided matches it was far under fair. Corner legs there were Novig's own 5c to 8c books, not Pinnacle's. Novig refuses "favourite doesn't win" in a parlay.

### Novig Scan: swipe a row right to hide it; Unhide brings them back
Max, 11-16.

- **Swipe** a row to the right (finger, or a mouse drag) past about a third of its width and it leaves the board; a shorter drag, or one to the left, puts it back. Up and down still scrolls. The drag starts on the row itself, not on its buttons, the Novig link, the bet form or the opened details.
- **Unhide N** appears beside Hide my bets while any open row is hidden, and brings them all back.
- **What is hidden**: that one slip, on its own board and on All, on this device only (`nbaScanHidden` in the browser), until its game starts (then it is forgotten) or Unhide. A new pass does not bring it back. The player's other slips stay.
- **Checked** in a phone-sized browser with touch drags on a stand-in board: a long right swipe hid the row and showed "Unhide 1", a short swipe and a left swipe did nothing, the row stayed hidden after a reload, Unhide brought it back. Not tried on a real phone.

### Novig Scan: a row's Novig price is a link that opens the slip in Novig
Max, 11-16: make the plays links (and, next, Discord alerts that carry them).

- **Novig's link format**, read from its own web app's code (novig.com's script bundle, 11-16; not documented anywhere public): `/events/<outcome id>,<outcome id>,...` opens the board with those legs put on the slip. The app's router has it as `events/:orderslip_outcomes?/:partner_id?/:amount?`, its "share parlay" builds the same path, and the phone app answers to `novigapp://` and `https://novig.onelink.me/JHQQ`.
- **`GET /n/<outcome ids>`** on this server (`server.js`; no passcode, it only redirects and takes nothing but outcome ids): a computer is sent to `https://novig.com/events/<ids>`; a phone gets a page that opens `novigapp://events/<ids>` at once, with buttons for the app and for novig.com if it doesn't open.
- **Page**: each row's Novig multiplier is that link (new tab). Pressing it doesn't open the row.
- **Not confirmed that the slip fills.** Novig's bot check stopped a browser from here at the link, and a signed-out phone browser is sent to sign-up, so the slip was never seen with the legs on it. Tap one on the phone and on the computer (signed in) to see. Checked here: the route's two answers and its 404 for anything but outcome ids, and the link on a stand-in row in a browser.
- **Works** (Max, 11-16, iPhone): the app opened with both legs on the slip as a 2 Leg Parlay (Cam Spencer 13+ PTS · 3+ 3PM). Not yet tried on a computer.
- **A phone opens the app straight from the row** (same day): the first version sent the phone to the `/n/` page, and the home-screen app has no back button to leave it. The row's link on a phone is now `novigapp://events/<ids>` itself, opened from the top window, so the scanner stays put. The `/n/` page (still what a computer and any link sent off the page use) has a "Back to the scanner" button.
- **Amount**: the path's third part is a stake, but it comes after a partner id Novig's affiliates use; not sent.

### Novig Scan: Auto-scan prices today's games only
Max, 11-16: have the auto scanner focus on the games of that day.

- **Change**: an Auto-scan pass leaves out every game starting after the next midnight (`nvDayEnd` in `server.js`; `scan.py --before MS`, applied in `scan()`'s `mine`). Midnight is in the time zone of the page that switched Auto-scan on (the page sends it; Eastern if none, and for a cycle already on from before this change until it is switched off and on again).
- **Later days' games** are priced with Fetch only (the whole board, or the game picker). Their rows stay on the board at their earlier prices: an Auto-scan pass removes only today's rows it did not price.
- **A board with no game today** gets a pass that reads the board and asks nothing, then the cycle moves on.
- **Page**: the status line says "today's games only", and a board whose last pass was Auto-scan's says so.
- **Checked** on the live boards without asking for a quote (candidates counted at the start of a pass): NFL 247 slips to 225 (LAC @ BAL tonight; the rest are Thursday's and Sunday's), NBA 65 to 65 (all tonight), CFB 0. Not run end to end through the server, and the page was not opened.

## 2026-11-15 session

### Novig Scan: passing-TD correlations fitted at 3+ as well as 2+
Max, 11-15: fix the 3 TD correlation (Purdy 3+ PASS TD · Samuel 1+ TD · SF team total Over 30.5, fair +497, with three books paying +486 to +575).

- **What was wrong**: a good offence's main passing-TD line is 2.5, not 1.5 (Purdy: 3+ at 35%, 2+ at 65%), and every role r with passing TDs was fitted at 2+ only.
- **Fix** (`PTD_AT`, `ptd_lines` in `scripts/nfl_stack_correlations.py`; `role_r(..., at)`, `ptd_at` in `scan.py`): each pairing with passing TDs is fitted twice, at 2+ and at 3+ (rows with `at` 1.5 and 2.5 in `nfl_stack_correlations.json`, rebuilt today), and the scanner uses the row nearest the passing-TD leg's own line. The 2+ rows are the same numbers as before.
- **What 3+ changes**: with a receiver's anytime TD the r is lower (WR 3 to 5 targets 0.57 to 0.45, 5 to 7 0.61 to 0.54, 7+ 0.62 to 0.54; TE 5+ 0.58 to 0.47); with the scoring lines it is higher (team total 0.67 to 0.82, game total 0.62 to 0.68, covering 0.31 to 0.41).
- **On Max's slip the two cancel**: fair +497 at the 2+ rows, +501 at the 3+ rows. So the 3+ fit was not why the books paid more than fair.
- **The three-leg joint checked against ten seasons** (QB passing TDs + his WR's TD + team total, each QB-receiver season at its own hit rates): at 3+ all three hit in 9.1% of 2,476 games for 3-to-5-target receivers against the model's 9.2%, 12.2% against 12.0% at 5 to 7, 15.6% against 15.9% at 7+. With the game total in place of the team total the 3-to-5 bucket runs 9% high (7.7% against 8.4%); the others are within 2%. This is the same data the r's were fitted on, pair by pair; the three-way count was not fitted.
- Not run end to end against Novig; candidates were built on today's board without error (552 slips, 97 three-leg).
### Novig Scan: a pass prices its board's best rows first
Max, 11-15: half the All tab was dimmed. Those were NFL rows the running pass hadn't reached (about 2,750 slips, 50 minutes at a quote a second, asked in game order) and rows over an hour old.

- **Change**: when a pass starts, the server lists that board's rows at -2% EV or better from last time, best first, 400 at most (`NV_LEAD_EV`, `NV_LEAD_MAX`; written to `novig_first_<board>.json` beside the saved boards) and `scan.py --first FILE` asks those before the rest of their stage. The rest follows in game order as before. No more quotes than before.
- **What to expect**: the top of a board is re-priced in the first minutes of its pass, not up to 50 minutes in. A board is still priced once per Auto-scan round, so an NFL row can still pass an hour (and dim) while the other five boards take their turn.
- **NBA**: the main-line Points + Threes slips still go first (they decide which players get more asked); the listed rows lead each stage after that.
- **Checked** live on CAR @ NO stacks (8 slips, twice): the three slips listed were asked first, in order; one came back above fair and was held 40 seconds to settle, so its row landed last. The server was started on a saved board and passed the scanner the right five keys, best EV first. A full pass was not timed and the page was not opened.

### Novig Scan: NFL Unders
Max, 11-15: "I don't ever see NFL unders" (the NFL board built every player prop as an Over); Unders are fair play.

- **Asked now** (`scan.py --league nfl`; `--no-unders` leaves them out):
  - a player's **Under + Under** on each of his own pairs (`nfl_candidates`), at the same r as the Over + Over;
  - a stack's **Under + Under** (QB passing Under + his receiver's Under);
  - **Over + Under across a QB and his back**, both ways (`STACK_AGAINST`): pass attempts against carries (-0.29 for a lead back, -0.20 at 8 to 13 carries) and passing yards against rushing yards (-0.15, lead backs only). These were in `nfl_stack_correlations.json` and not asked;
  - a prop's **Under + the game line's other side** (a back's rushing yards Under + the other team covering).
  Stacks and lines get each player's allowance (`--per`) again for the Unders, so they don't push his Overs out. Three-leg slips are still all Overs.
- **The r** is the Overs': a copula r fitted to how often both Overs hit gives how often both Unders hit as well, and its negative gives one Over with the other Under.
- **Novig prices them.** One NFL player's Under + Under is quoted (St. Brown U7.5 REC + U81.5 YDS; Addison the same), unlike the NBA's, which it refuses. Sixteen probe slips of the eight shapes on DET and MIN all came back with a price.
- **Not asked**: an Under + Under where a leg is U0.5 of anything but a touchdown (U0.5 receptions is U any yards: one leg, not two).
- **Page**: the NFL filter has "Unders: any slip with a prop Under"; the note under the board says what is asked.
- **A pass is twice as long**: 1,488 slips to 2,996 on the 11-15 slate (counted without asking for quotes), about 50 minutes at a quote a second, so the server's limit on one pass goes from 45 to 90 minutes (`NV_SCAN_MAX_MS`).
- **Checked**: `--kind stacks` on NE @ DET end to end against Novig, 60-odd rows, Unders and Over + Under among them, none above fair (best -2.1%). The props and lines Unders were counted and spot-read, not quoted in bulk; the page was not opened in a browser and a full pass was not timed.

### Novig Scan: NFL slips with a fair value longer than +600 are not asked
Max, 11-15: keep the FVs we scan under +600 (the NFL board was headed by 70x slips at +2209 and +2311); NFL only.

- **Change** (`--max-fair` in `scan.py`, 600 for `--league nfl` and no cap for the other leagues; applied in `scan()`'s `mine`): an NFL slip whose fair value is longer than +600 is dropped before it is sent to Novig, so it costs no quote. Three-leg slips built later in a pass go through the same check. `--max-fair 0` removes the cap.
- **NFL Ladder**: its band was +500 to +800 (`--ladder-fair`), so it now holds +500 to +600 only. The NBA ladder and every other board are unchanged.
- **Rows already on an NFL board** above +600 go when that board's next full pass finishes (a pass removes rows it did not price).
- **Checked** without asking Novig for a quote (candidates counted at the start of a pass, 11-15 slate): NFL 1,827 slips to 1,438; NFL Ladder 420 to 173. For NHL and NBA the cap reads as off, but only one NHL slip and no NBA slips were open to count. Not run end to end against Novig, and the page was not opened.
- First pushed as a cap on every board; narrowed to NFL the same day.

## 2026-11-14 session

### Novig Scan: Auto-scan is a plain on/off switch
Max, 11-14: turn it on and off at any time; no time rules. Gone: the 10 PM to 8 AM pause, the one-week limit and the "are you sure" prompt. The button switches it on at once, at any hour, and it runs until the button is pressed again (it still comes back on after a redeploy if it was on). A minute between passes and ten minutes before the same board is asked again are unchanged. Checked with a stand-in scanner: on started a pass at once, off stopped it, on again after a restart.

### Novig Scan: the five-minute re-pricing of the top eight is removed
Max, 11-14: with slips above fair now asked again until they settle, the separate re-pricing of the eight best plays every five minutes is not needed. `nvTopTick` and its status text are gone (about 100 fewer quotes an hour); the row refresh button is unchanged. The injury report is now refreshed from the auto-scan tick. A row's price is as old as its board's last pass (its Age), so press the row's refresh before betting an old one.

### Novig Scan: a slip above fair is asked again until its price settles
Max, 11-14: the top plays are "fake"; on the slip the odds are lower before he has put money in.

- **What was found** (asked from here, 11-14): Novig's first quote on a slip it hasn't been asked lately is often not its price. Goff 36+ pass attempts + 269+ yards quoted 4.14x, then 2.32x on every ask after; Herbert's 1.73x, 2.83x, then 2.33x; three other quarterbacks' slips gave the same price five times running. Mahomes 33+ attempts + 241+ yards, +25% on the board at 3.34x, quoted 2.65x (fair, +167) six times a few minutes later. The board showed each slip's first quote, and sorting 1,500 of them by EV put the wrong ones on top.
- **Fix** (`settle` in `scan.py`'s `scan()`; `SETTLE_S`, `SETTLE_TOL`, `SETTLE_MAX`): a slip whose quote comes back above fair is held back and asked again 40 seconds later, until two quotes in a row agree within 2% (three more asks at most, then the worse of the last two). Its row is sent only then, at the settled price. Slips at or under fair are sent on the first quote as before. An opened row shows "first quote 4.14x, settled over 2 asks".
- **Live check** (SEA @ LV, 116 slips, all priced, 190 seconds): 15 came back above fair on the first quote. Asked again, 10 fell under fair (14.75x to 8.91x, 18.26x to 13.07x, 4.05x to 2.58x, 9.36x to 6.82x, ...) and 5 gave the same price, at +0.5% to +3.3%. So expect far fewer plays and far smaller EVs than before: the big numbers were first quotes.
- **Cost**: one or two more quotes for each slip above fair; a pass's plays appear 40 seconds or more after they are first priced.
- **Not known**: whether the first quote can be bet by someone who asks first on the slip (asking may be what moves it), and whether a slip quoted low at first would settle above fair (those are not asked again).

### Novig Scan: players who are out are left off
Max, 11-14: T.J. Hockenson headed the All tab at +15.9% five hours after he was ruled out; Novig still had his props open.

- The server reads ESPN's NFL and NBA injury reports (`site.api.espn.com/.../injuries`, every ten minutes while the page is open or Auto-scan is on; `nvOutRefresh`, `nvOut` in `server.js`). A row is left off every tab, and out of the five-minute top-plays re-pricing, when its player is listed Out, Injured Reserve, Suspension or Doubtful: the row's player, either player of a two-player slip, or a quarterback one of its legs names (matched on last name and team).
- Matching is by name. A row stays in the saved board and returns if the report changes. The status line counts them ("3 hidden, player out"). A full pass still asks Novig about them: this hides rows, it does not yet skip them in `scan.py`.
- Not covered: Questionable and game-time decisions (they stay), and college or soccer players (those boards have no player props).
- Checked against ESPN's live report with a stand-in board: Hockenson's row and a slip with an out quarterback's leg were hidden, a healthy player's row and a game-line row were not.

### Novig Scan: Auto-scan stays on through a redeploy
Every push to `main` redeploys the server, which switched Auto-scan off each time (its state was in memory). It is now written to `novig_cycle.json` beside the saved boards and read back at start, so it carries on after a restart, on the same Wide books setting and time zone, and still ends a week after it was switched on. This holds where that directory is a volume (`NBA_DATA_DIR` or `/data/nba`), the same condition as for the saved boards and bets. Checked: switched on, server killed and started again, it was still on and started a pass; switched off, restarted, it stayed off.

### Novig Scan: the top plays are re-priced every five minutes
Max, 11-14: by the time he looks at a top play its price is often well down. A full pass returns to a board only every half hour or more, so the best rows were the stalest where it matters most.

- While Auto-scan is on (and not paused for the night), every five minutes the eight best slips across all boards (EV above zero, game not started) are priced again, one after another, with the single-slip re-quote behind a row's refresh button (`nvTopTick`, `NV_TOP_N`, `NV_TOP_EVERY_MS` in `server.js`; the route's body is now `nvRequote`). It runs beside a full pass. A slip whose price dropped falls down the list and the next round takes the new top eight. A slip Novig no longer prices keeps its old row and Age.
- The status line says when the top eight were last re-priced. A press of a row's refresh button during a round waits for the gap between two slips instead of failing.
- Cost: about 100 more quotes an hour.
- Checked with a stand-in for `scan.py`: a round re-priced the eight best rows across two boards and left the rest; off stopped it. Not run against Novig from here.

## 2026-11-13 session

### Novig Scan: QK in dollars
A "QK $" column beside QK on every board (Max, 11-13): the quarter-Kelly stake at $500 a unit, to the dollar (0.84u is $420); a dash where QK is zero. `UNIT` in `public/nba_scan.html` sets the unit.

### Novig Scan: one line for a bet on a row, instead of two badges
Max, 11-13 (phone screenshot): a row he had bet showed the same amount twice, once after the tip time (the player's total) and once after the legs (this slip), crowding both lines. A bet row now has a green left edge and one line of its own under the numbers: "✓ You bet $200 at 6.23x" (each bet listed when there are several). A player's first row shows a grey line instead when the money is on another of his slips. Neither badge is drawn any more. "Hide my bets" hides the line and the edge. Checked in a phone-sized and a desktop browser with a stand-in board.

### Novig Scan: a typed stake saves when the keyboard is closed
Max, 11-13 (iPhone): typed a stake under "I bet this", pressed the keyboard's check mark, nothing saved. The check mark only closes the keyboard; it sends no Enter, and the row was then redrawn without the stake. Leaving the bet form with a stake above zero now saves it (moving between the stake and price boxes does not; Save and Enter save once, as before). Checked in a phone-sized browser: closing the keyboard saved one bet, Save saved one, Enter saved one, an empty stake saved nothing.

### Novig Scan: Auto-scan and an All tab
Max, 11-13: have it scan by itself, cycling NBA, NFL, CBB and CFB, with one tab for every board's good slips.

- **Auto-scan** (button on the scanner page; `nvCycleTick` in `server.js`): while on, the server runs whole-board passes of NBA, NBA Team (the board added today, under three minutes a pass), NFL, CBB, CFB and soccer in turn (every board but the two Ladders; Max, 11-13), with the page open or closed. Still one pass at a time; a pass started with Fetch runs first and the cycle carries on after it. A minute between passes, no board more often than every ten minutes, no pass starts between 10 PM and 8 AM (Max, 11-13; by the time zone of the browser that switched it on, `NV_CYCLE_QUIET`; a pass running at 10 finishes), and it switches itself off after a week (`NV_CYCLE_*`; it was 12 hours before the night pause, which would have ended it before a full day). It uses the Wide books setting it was switched on with. Switching it off stops the pass it started. A redeploy switches it off (the state is in memory).
- **All tab** (`?league=all&min=`): every board's rows at Min EV or better for games that haven't started, best first, each tagged with its board (the two Ladder boards included, from their last Fetch). The status line shows how old each board's last pass is; rows over an hour old are dimmed. The refresh button and "I bet this" work from the row. No Fetch, game picker or pair filter there.
- **Changed**: this is the first thing that quotes Novig without Fetch being pressed. It is off until switched on, and asks to confirm.
- **Checked** with a stand-in for `scan.py` (three rows a board): the cycle went NBA then NFL a minute later, the All tab listed both boards' rows above Min EV, off stopped it. Not run against Novig from here.

### NBA Team: the prop + spread correlations checked, and priced one standard error down
Max, 11-13: is the correlation on Wembanyama 28+ PTS with GSW +12.5 right (board +10.3%; DraftKings pays +232 on the 28.5 version)? Checked three ways, then every prop + spread r on the board.

- **A rolling line changes nothing.** Each leg re-measured as "over the median of his previous 15 games" instead of his season median: every role and spread band within noise of before (25-point scorers on a 10+ favourite: -0.27 both ways; 20-to-25 on a 10.5+ underdog: +0.47 both ways).
- **Held-out seasons.** The fit made on three seasons, tested on the fourth, each in turn: the share of slips where both legs hit.

| Slips (Over + the side the fit says) | Player-games | Hit | The fit said | Fit less 1 SE | Unrelated legs |
|---|---|---|---|---|---|
| Fitted r 0.42+ | 3,113 | 30.5% | 31.5% | 30.3% | 23.6% |
| 0.30 to 0.42 | 8,243 | 29.7% | 29.8% | 28.8% | 24.2% |
| 0.15 to 0.30 | 79,864 | 28.0% | 27.9% | 27.3% | 24.8% |
| Against his own team covering (r -0.15 or lower) | 1,692 | 27.9% | 28.0% | 26.6% | 24.4% |

- **So the star-on-a-big-favourite r is real**, not half as I had guessed from DraftKings' price: at 11 to 14 points those slips hit 28.8% (unrelated 24.2%), beyond 14 27.4% (20.3%). But at 8 to 11 points they hit 26.9% against 26.6% unrelated: nothing there, and the straight-line fit said 29.7%.
- **Three changes** (`scan.py`):
  1. Every prop + line fair value uses the fitted r less one standard error of the fit at that spread (`nba_prop_r`; the file now carries `x0` and `a_se`). That matches the top group on held-out seasons and is 2.5% to 5% conservative in the others. Wembanyama at -12.5: -0.26 fitted, -0.19 used; a 22-point scorer at +12.5: +0.51 fitted, +0.44 used. The open row shows both.
  2. A prop against his own team covering is asked only on a favourite of 11 or more.
  3. A player's role comes from his line and its price, not the line alone (`nba_role`): a 2.5 threes line at +150 is a 2.3-a-game shooter (r +0.16 with an 8.5-point underdog covering), not a 2.9 one (+0.27). 26 of 83 players' threes, 11 of 96 rebounds and 9 of 84 assists were in the wrong role; points and PRA are unchanged.
- **Tonight's quotes at the new numbers**: fitted r 0.42+, 33 of 42 above fair, median +2.0% (was 35 of 38, +4.8%); a star against his own team covering on a favourite of 11+, 5 of 6, median +5.3%; 0.30 to 0.42, 8 of 45, median -4.0%; with the first-half spread, 3 of 16, median -3.6%. So the board now asks from 0.42 (`--line-r`) and the full-game spread only (`--team-lines cover h1cover` brings the first half back): about a third as many prop slips. The Wembanyama row goes from +10.3% to about +5.7%.
- Not settled: DraftKings and Fanatics price that pairing near unrelated, and their SGP margin is a guess on my part (10% to 20%), so their own r is somewhere from 0 to +0.10 where the history says 0.19 to 0.26. Wembanyama's own games as a favourite of 8+ (33) lean the same way but are too few to count.

### Novig Scan: NBA Team tab (a prop with the spread, and a game's own lines)
Max, 11-13: the Points + Threes edge looks gone; expand NBA to team props. A new board, **NBA Team**, on the scanner page (`scan.py --league nba --kind team`; `nbateam` in `server.js`).

- **What was tested first** (nine games, about 700 quotes):

| Kind of slip | Quotes | Median EV | Above fair | At +3% or better |
|---|---|---|---|---|
| Game lines only (33 shapes, three games) | 99 | -5% to -12% by shape | 4 | 1 |
| Prop + his team's total | 206 | -6.4% | 11 | 0 |
| Prop + game total | 18 | -4.6% | 0 | 0 |
| Prop + the other team's total | 10 | -3.8% | 1 | 0 |
| Prop + spread, r 0.42 or better | 38 | **+4.8%** | **35** | 26 |
| Prop + spread, r 0.30 to 0.42 | 68 | about -1% | 29 | 13 |
| Prop + spread, r under 0.30 | 54 | about -4% | 12 | 9 |

- **Team props alone are priced right.** Novig's quote before its fee sits on the measured correlation (favourite covers + his team total Over: 0.62 quoted, 0.58 measured; team total Over + game Over: 0.77 against 0.84; spread + total: 0.03 against 0.02), so the 10% fee puts them about 5% under fair. The same with a player's prop and a team total or game total.
- **A prop with the spread is the exception**, because the true correlation turns on who is favoured and Novig's barely does. A 20-to-25-point scorer's Over with his team covering: +0.46 as an underdog of 6.5 to 10.5 (807 player-games), +0.21 in a close game, -0.13 as a favourite of 10+ (the starters sit the fourth quarter of a blowout). A 25-point scorer on a 10+ favourite: -0.27 (627 player-games). Novig quoted Wembanyama's points with San Antonio -12.5 at -0.10 where the data says -0.26, and Lendeborg's with Golden State +12.5 at +0.16 where it says +0.5. The plays are a main scorer's Over with his underdog team covering (or his Under with the favourite covering), and a star's Under with his big-favourite team covering (or his Over with the underdog covering). They repeated on a second pass 15 minutes later: Lendeborg +12.7% then +11.6%, Acuff +11.2% then +10.5%, Wembanyama +15.2% then +9.4%, Siakam +5.8% then +6.5%.
- **The board asks**: each player's three strongest pairings of a main-line prop (points, rebounds, assists, threes, points + rebounds + assists) with the spread or first-half spread, Over and Under, where |r| is 0.30 or better (`--line-r`; 0.15 where the prop goes against his own team covering, the star on a big favourite); players at 20+ minutes a game only (a bench player's numbers go the other way in a blowout: Novig priced Collier's PRA with Utah +15.5 as moving apart). Then six slips across each game's own lines, the ones nearest fair of the 33: both team totals Over, both Under, the favourite's team total with the game total (Over, Under), the underdog's moneyline + Under, the favourite's first-half moneyline + his moneyline. About 140 slips on a nine-game night, under three minutes; the game picker narrows it. `--team-lines tt opp_tt over h1over` adds the lines that did not pay.
- **Data** (`scripts/nba_line_correlations.py`; daily refresh step added): `public/data/nba_game_lines.json`, 4,115 finals of 2023-24 to now with quarter scores and DraftKings' closing spread and total from ESPN; `public/data/nba_game_boxes.json`, every player's line in those games; `public/data/nba_line_correlations.json`, 46 game-line shapes by size of spread (copula r, as the CBB file), and for each prop and role (his average of the stat) its r with six game lines in seven bands of his team's spread plus a straight-line fit, which the board reads at tonight's spread. A player's line isn't in any feed, so the leg is "over his own median that season" (745 player-seasons of 20+ games at 20+ minutes). Team totals and first-half lines are derived from the closing spread and total (first half: 0.600 x the spread, 0.502 x the total).
- **Team-total legs** take Novig's own book where it is inside 4c and Pinnacle's no-vig price on the same line where it is not (`pinnacle.lines("NBA")`; most NBA team-total books on Novig are 4c to 6c wide). Novig also lists points + rebounds + assists (`novig.EXTRA_TYPES`).
- **Watch for**: the underdog's moneyline + Under came back +34% and +40% on two games (Novig quoting well under the unrelated price) and at -2% for the same legs on the other pass. Those are one pricer's quote, not a correlation; re-check on the slip. The prop + spread r is a league-wide role number, not the player's own, and the underdog bands for 25-point scorers are thin (211 to 337 player-games), so the fit is held to the spreads it was measured on.
- Checked: `scan.py --kind team` end to end on tonight's slate twice (345 and 161 slips priced, no refusals: Novig takes every pairing); the page in a browser (below).
### Novig Scan: CFB team-total and first-half slips
The CFB board asked five slips a game in two families (underdog moneyline + Under, spread + total) and left Novig's team-total and first-half books unused (Max, 11-13: "not many CFB markets").

- **Five more shapes a game**, ten at most (`LINE_BOARDS["cfb"]["own"]` in `scan.py`): the underdog's spread + his team total Under, the favourite's team total Under + Under, both team totals Under, the favourite's first-half spread + his spread, the first-half Under + Under. The first four are the CBB board's shapes; the first-half total is new (`TOTAL_1H`).
- **Fair value**: every leg is Novig's own book, 4c wide or less, not Pinnacle (the CBB board uses Pinnacle because Novig's college basketball team-total books are wide; in football they are tight). Correlations are the same per-game model: first half with full game 0.71, a team total with the game total about 0.75, underdog covering with his own total Under about -0.65. Modelled, not measured on college football results.
- **Size**: 560 slips on 61 games tonight (was about 290), so a full Saturday scan is about ten minutes. Of 134 open games, about half have only a tight moneyline and are skipped.
- **Page**: two more CFB filters, "With a team total" and "First half + game".
- **Checked**: a 30-quote pass priced every new shape. The new ones came back -2.9% to -7.5% (the three above fair were all underdog moneyline slips), in line with the 11-13 test that left them out: expect more rows, few above fair.

### NBA Ladder: DraftKings no longer asked
The DraftKings pull for NBA never worked (Max, 11-13), so `books.py` no longer tries it: NBA shifted legs (the Ladder tab and `price.py`) are capped by Novig's ask and FanDuel's one-way price only. The Ladder tab's red "DraftKings prices did not load" note is gone with it; it still warns when FanDuel fails. NFL Ladder is unchanged and still asks both books.

### Novig Scan: NHL and NHL Lines tabs hidden
The two NHL buttons are hidden on the scanner page (Max, 11-13); a browser that last had one open lands on NBA. The boards, the script's `--league nhl` and the NHL Correlations page are untouched: remove `hidden` from the two buttons in `public/nba_scan.html` to bring them back.

- **Why**: about 800 test slips on NYR @ VAN and NSH @ VGK (11-13), fair values from two seasons of game logs and scores. 435 two-leg slips across every pairing Novig lists (same skater, teammates, opponents, props with each game line, lines with each other, Overs and Unders): none above fair, best -5%, typically -12% to -25%. 306 three-leg slips: one above fair (+16.7%, a skater's no goal + his team's total Under + the other team -1.5), which did not repeat on about 65 more slips of that shape (-13% to -25%).
- Novig charges correlation on every NHL pairing, including unrelated ones (two opposing skaters' props: measured 0.00, priced about -15%), and prices real ones above the measured r (a point with his team's moneyline: 0.36 measured, about 0.64 charged).

### Novig Scan: CBB big underdogs no longer float to the top
Max, 11-13: the plays were all large spreads with the underdog's own total Under. The 20+ spread band had its own r for that shape, -0.55 on 1,271 games, where every other band is -0.61 to -0.62. That gap is inside the band's noise (two-sigma range -0.65 to -0.43; spreads of 30+ alone read -0.65; by season -0.50, -0.56, -0.57), and it made a big underdog's slip look about 6% better than a small one's at the same prices. A spread band's r is now used only when the all-games r is outside the band's two-sigma range; otherwise the all-games r. On today's file that leaves one band on its own number: spread + total at 20+ points (+0.14 against -0.04).

### Novig Scan: CBB board on measured correlations (three seasons)
The CBB board's correlations were modelled from each game's alt ladders. They are now measured: how often the two legs of each slip shape hit together, on 17,319 games.

- **Data** (`scripts/cbb_line_correlations.py --fetch 2024 2025 2026`; `public/data/cbb_game_lines.json`): every Division I final of 2023-24, 2024-25 and 2025-26 from ESPN's scoreboard, with halftime scores, and DraftKings' closing spread and total from ESPN's odds feed (one call a game; 17,342 of 18,835 games have a line). Posted team totals and first-half spreads aren't in the feed: a team's total is (total -/+ spread) / 2, the first-half spread 0.546 x the spread (the fitted slope).
- **What was measured** (`public/data/cbb_line_correlations.json`): for each shape, overall and in four spread bands (under 6, 6 to 12, 12 to 20, 20+), the share of games both legs hit and the Gaussian-copula r that reproduces it. The board (`cfb_candidates`, `--league cbb`) takes the r for the game's spread band (the all-games r under 400 games) and applies it to each leg's real price; the detail line shows the games behind it. A shape not in the file keeps the model's r, as does CFB.

| Shape | Both hit | r measured | r the model used |
|---|---|---|---|
| Underdog covers + his team total Under | 14.4% (± 0.3) | -0.61 (20+ spreads -0.55) | about -0.56 |
| Favourite's team total Under + game Under | 40.2% | +0.83 | about +0.80 |
| Both team totals Under | 30.1% | +0.37 (0.29 to 0.41 by band) | 0.22 to 0.38 |
| First-half spread + game spread | 35.1% | +0.63 | +0.71 |
| Spread + total, same way | 24.1% to 24.6% | -0.04 (20+ spreads +0.14) | 0.00 to 0.11 |

- **Effect**: the underdog shape's fair values get about 4% longer (two even-money legs: +586, where the model said about +560), and the first-half shape about 5% longer. On a 36-quote pass the underdog rows that had shown +13% to +27% came back +3% to +9%.
- **A mistake corrected**: the first cut of this (one season, 2,135 games) converted hit rates to r with `sgp.devig_r`, which is the devig tool's own scale, about two thirds of the copula r. It reported -0.43 for the underdog shape and +460 at even legs, and called the model conservative and the team total Under + Under shape 12% too generous. Both were wrong: on the right scale that season is -0.61 too, and Under + Under is +0.83. The script solves `sgp.joint` for r directly.
- Still not measured: posted team-total lines (the board's Pinnacle leg), and other books' closers.

### Novig Scan: CBB underdog slip is two legs
The three-leg slip (underdog's spread + Under + underdog's team total Under) had a leg that adds nothing: Tennessee State +27.5 with its team total Under 63.5 caps the game at 154, under the 157.5 total. DraftKings refuses the third leg for that reason, and Novig quoted it at its two-leg price. The board now asks the two legs alone. Its correlation is now measured: see the entry above.

### Novig Scan: CBB team totals and first half, priced off Pinnacle
- **Why**: the CBB board could not ask a team-total or first-half slip, because Novig's own books on those are 6c to 28c wide. Pinnacle posts both for college basketball (three team-total lines a team, a first-half spread and total ladder, first-half team totals and moneyline).
- **`pinnacle.lines(league)`** (new; `NCAAB` 493, `NCAAF` 880): every pregame game's two-way lines for the game and the first half, alt lines included, devigged worst case. Two calls a pass. `college_match` pairs a game with Novig's by tip time (10 min) and both names (Novig's short code or the full name from its team-total market): 50 of 55 games matched tonight.
- **The board now asks up to six slips a game** (296 on tonight's 55 games, about five minutes): the two spread + total slips as before, then the underdog's spread + Under + the underdog's team total Under, the favourite's team total Under + Under, both team totals Under, and the favourite's first-half spread + his spread. A team-total or first-half leg is priced only where Pinnacle has that exact line. Open a row to see "Pinnacle -114, Novig's book says -124".
- **Tested first on 106 quotes over four games** (Georgia at UNC, Georgetown at Clemson, Pitt at Butler, Tennessee State at Tennessee), 27 shapes: 5 above fair, median -9.5%. Four of the five were Under slips in Pitt at Butler, where Novig priced every Over pairing rich and every Under pairing cheap (its pricers had the total higher than its own book), so that is a line that moved, not a correlation Novig misprices. The four shapes kept are the best by median: -1.7% (underdog spread + Under + his team total Under), -5.9% (first-half spread + spread), -7.2% and -8.0%. A team's total Over with the other's Under ran -18% to -20%.
- **Model**: a first-half leg is half the game (half the variance, the halves unrelated), which gives 0.71 between a first-half spread and the game's; Novig's quotes implied 0.68 to 0.82. A team total with the game total is about 0.8, the two team totals 0.2 to 0.4 with each other.
- CFB is unchanged: Novig's own team-total books are tight there. Bookmaker was not tried: this session could not open its lines site.

### Novig Scan: pick the game or slate to fetch
A full NFL pass is about 1,480 slips and Novig allows one quote a second per IP, so it takes about 27 minutes however the quotes are sent. A picker beside Fetch (every board) now limits a pass to one game or one slate.

- **The picker**: All games (as before), then by day: all of that day's games, each kickoff window with two or more games ("6:00 PM slate · 7 games"), and each game. Games in the next eight days, from Novig's catalog (`/api/nba/novig-games`, kept two minutes).
- **Size**: one NFL game is 70 to 160 slips on today's board, 1.3 to 2.9 minutes; Sunday's seven-game early window about 16 minutes.
- **The board keeps the other games**: a picked pass replaces and drops rows of its own games only; the rest stay at their earlier prices, and the status line says the last pass was partial. Fetching a different game right after one finishes needs no minute's wait.
- **How** (`scan.py --games`, `--events ID ...`; `&events=` on `/api/nba/novig-scan`): every slip is tagged with its game (Novig's event id, looked up from its first leg in one catalog pull), whatever built it, so this works on every board. For NFL the stack, game-line and three-leg builders skip the other games before doing any work.
- **Checked** in a browser on live passes capped at four slips a kind: JAX @ TEN alone (13 rows, both teams only), then HOU @ CLE at once (25 rows, the first game's kept); phone width has no overflow.

### Novig Scan: CBB tab
A new board on the Novig Scan page (`scan.py --league cbb`), on the CFB board's code (`LINE_BOARDS` in `scan.py`).

- **What Novig lists** (league `NCAAB`): game lines only, like football. Spreads and totals have alt ladders (median book 5c, 44% inside 4c). Team totals and first-half lines are too wide to take a fair value from: none of 314 team totals and 1 of 86 first-half spreads inside 4c (medians 19c and 10.5c).
- **What it asks**, two a game: the favourite's spread + Over and the underdog's spread + Under, at the lines nearest even money. No underdog-moneyline slips: the margin is close to unrelated to the total in basketball (modelled r 0.01 in a close game, 0.10 at a 30-point spread), so there is nothing for the moneyline to add. A game with no two-sided moneyline (30-point favourites) takes its favourite from the spread.
- **Checked on 89 quotes over four games** (Pitt at Butler, Georgia at UNC, Georgetown at Clemson, Northern Arizona at Kentucky): none above fair, median -10.4%, best -3.2%. Novig charges a positive correlation on both pairings of a spread with a total (r about +0.1 on favourite + Under as well as favourite + Over), and +0.4 to +0.7 on two short-priced alt lines, so the wider shapes are worse than the two asked here.
- Same per-game model as CFB (the margin's and total's sd fitted to the alt ladders: about 12 and 16.5; the two scores come out 0.2 to 0.4 correlated), same `CFB_KAPPA` assumption.

### Novig Scan: refresh one slip
Every row has a small ↻ button beside its age (every board). It prices that one slip again without running a pass: one catalog pull and one quote.

- **What is new on the row**: Novig's quote, and on the NBA, NFL and NHL boards each leg's fair value re-read from Novig's book, with the fair value rebuilt on the same correlation. EV, stake and age follow.
- **What is kept**: a leg modelled from another line (the ladders), a leg whose book has gone wider than it was, and soccer and CFB fair values (Pinnacle, the fitted lift): for those only the quote is new.
- A leg that is no longer open (the game started, the line closed) says so under the status line and the row is left as it was. One refresh at a time; it can run while a pass is running.
- `scan.py --requote --league nfl` (a board row as JSON on stdin); `POST /api/nba/novig-requote { league, wide, key }`.
- Checked on a live 12-slip NFL pass in a browser, desktop and phone width: a two-leg row and a three-leg row re-priced in place, an unknown slip answers 404.

### NFL: spread and moneyline correlations by underdog / favourite
- **What was wrong**: Cam Ward 21+ CMP · 34+ PASS ATT · JAX -10.5 showed fair +306 and +22.5% at Novig's 4.97x, while Fanatics paid +335 and DK +320 on the same slip. The board used one r for a QB's attempts against his team covering (-0.39, all games). For underdogs it is far weaker: an underdog is already expected to trail, and its attempts line says so.
- **Measured** (ten seasons, each fitted within 3-point bands of the closing spread): QB attempts · his team covering -0.44 as a favourite of 3.5+, -0.39 within a field goal, -0.15 as an underdog of 3.5+; completions -0.29 / -0.19 / -0.02. A lead back's carries · covering go the other way: +0.22 as a favourite, +0.54 / +0.53 otherwise. Touchdown props and everything with a total show no split.
- **Three legs, checked on the games**: attempts Over + completions Over + the other team covering hit 78% as often as the old model said for underdogs of 7+ (459 games), 82% for underdogs of 3.5 to 6.5, 102% for favourites. With the per-side r's: 96% to 99% on every side.
- **Now** (`nfl_stack_correlations.py`: `side` dog / even / fav rows for the spread, moneyline and their first-half versions, 210 → 570 rows; `side_of` and `line_r` in `scan.py`): a slip with one of those four lines uses the r for his team's side of Novig's main spread (its moneyline when the spread book is wide). Totals and team totals are unchanged.
- **Ward's slip** reprices to +375 fair: +4.7% at Novig's 4.97x and -8% at Fanatics' +335. With attempts · cover at -0.15 it is under the 0.25 cut, so the board no longer asks it. Each per-side r carries about ±0.08, more than the all-games ones (±0.04).

### Novig Scan: three-leg NFL slips folded into the NFL tab
The NFL 3-Leg tab is gone (Max, 11-13): the NFL tab's one Fetch now also asks the three-leg slips, on the same board. The pair filter has "Three legs: all", the four shapes and the seven kinds of line, each marked "3:". `scan.py --league nfl --kind tri` still asks them alone.

- **Size**: on Friday's board with tight books the pass is 1,462 slips (397 own props, 226 stacks, 450 with a game line, 389 three-leg), about 27 minutes. Games are asked in order of start time and Stop keeps what has been priced. A pass is now killed at 45 minutes.
- Checked in a browser on a pass capped at 24 quotes; no full pass has been run.
### Novig Scan: CFB tab
A new board on the Novig Scan page (`scan.py --league cfb`).

- **No player props**: Novig's `NCAAF` league lists game lines only (`MONEY`, `SPREAD`, `TOTAL`, `TEAM_TOTAL`, and one or two first-half lines a game), so the slips are across one game's own lines.
- **What it asks**, up to five a game: the underdog's moneyline + the game Under (main line, and the Under nearest +230), those two with the underdog's team total Over, the favourite's spread + Over, the underdog's spread + Under. Underdogs under a 10% chance get no moneyline slips. 275 slips on a 59-game Saturday board, about five minutes.
- **Fair value**: each leg is Novig's own book. The correlation is from a two-score model fitted per game (`cfb_candidates`): the margin's and the total's sd from that game's alt spreads and alt totals (about 14.5 and 15), the two scores tied by what those imply, and the margin tied to the total by `CFB_KAPPA` (0.5) x spread / total. That last number is an assumption, not measured on college results. Three-leg slips are integrated over the two scores directly (their correlation matrix is singular, so `price.tri_joint` can't take it).
- **Why these shapes**: 182 quotes over four games (FSU at Pitt, Illinois at UCLA, Houston at Colorado, MTSU at Liberty) across spread, moneyline, total, team totals and first-half lines, two and three legs. Novig's quotes implied the same correlations as the model to within a few hundredths (first half with full game 0.71 to 0.78, team total with game total 0.68 to 0.82, spread with total 0.04 to 0.20 by size of spread), so nearly everything came back 4% to 12% under fair after the fee. The underdog's moneyline with the Under was the one shape priced as nearly unrelated (r 0.02 to 0.03 against the model's 0.10): -0.5% to -1%. With the underdog's team total Over added it showed +6%, +6% and -13% on three games, so that row leans on the model: a lead, not a bet.
- **Refused by Novig** ("Invalid parlay combination"): two lines of the same market in one slip (Pitt -1.5 with FSU +7.5, Over 45.5 with Under 57.5), and a moneyline with the other team's spread.
- **Page**: CFB button after Soccer, one card a game, filters for "Underdog ML + Under" and "Spread + total".

### Novig Scan: NFL 3-Leg board, moneyline and first-half lines
- **NFL tab, game lines**: a prop was asked with the game total, the spread and the team total only. It is now also asked with his team's **moneyline** and the **first half's total, spread and moneyline** (Novig's `MONEY`, `TOTAL_1H`, `SPREAD_1H`, `MONEY_1H`), on the side that goes with the prop. Each player gets his best prop with each kind of line (r 0.25 or better), plus what he was asked before. The pair filter has the four new kinds.
- **NFL 3-Leg** (first shipped as its own board, folded into the NFL tab the same day, above; `scan.py --league nfl --kind tri`): three legs at main lines, all pulling the same way. Four shapes: three of a player's own props (receptions + yards + TD); two of his props + a game line; his QB's passing Over + his Over + a game line; three props across him and his QB. The line is any of the seven above. Each player leads up to three slips, the ones with most lift over unrelated legs, at most two of a shape and one per kind of line. The filter picks a shape or a kind of line; an open row shows the three pair r's.
- **The numbers** (`scripts/nfl_stack_correlations.py`, same file, 90 → 210 prop + line rows): a prop moves with the moneyline as it does with the spread. Cut at a player's season win rate, a lead back's carries with a win reads 0.59, but that counts the spread itself (favourites run more); within games of the same closing spread it is 0.50, against 0.47 with covering. So the moneyline leg is priced off its own fair value with that r. First half: a lead back's carries 0.43 with the 1H spread (0.47 full game), rushing yards 0.39 (0.38); QB passing TDs 0.45 with the 1H total (0.62 full), passing yards 0.26 (0.41).
- **First-half data**: halftime scores for all 2,520 games from ESPN's scoreboard (finals match nflverse in every game). nflverse has no closing first-half lines, so the 1H total is cut at a straight-line fit on the closing total (0.28 + 0.50 x) and the 1H spread at 0.57 x the closing spread. The script leaves the file alone if ESPN gives no halftime scores.
- **Three-leg fair value**: the three-way Gaussian copula on the three pair r's: the player's own for two of his props, role r's across players and with lines. Role r's carry about ±0.05 each, so these fair values are rougher than two-leg ones, roughly ±5%.
- **Size**: on today's board (Friday, tight books) the NFL tab asks 445 prop + line slips where it asked 254, about 3.5 minutes more; NFL 3-Leg asks 394, about 8 minutes. A pass is now killed at 30 minutes, not 20.
- **Checked**: Novig priced all 20 test slips, every new kind (prop + moneyline, each first-half line, all four three-leg shapes). 3 came back above fair (Braelon Allen TD + rushing yards + NYJ 1H moneyline +12.5%), 17 below, most by 3% to 20%. Both boards fetched and rendered in a browser on passes capped at 14 and 42 quotes; no full pass has been run.

### Novig Scan: stop a pass
A pass could not be interrupted: with one running (up to 20 minutes), Fetch was greyed out on every board until it finished.

- **The button**: while this board's pass runs, Fetch reads **Stop**. On another board it reads **Stop NHL Lines and fetch** (whichever board is running): one press ends that pass and starts this board's.
- **A stopped board** keeps the rows the pass priced; rows it didn't reach stay at their earlier prices (the Age column says which). The status line reads "Stopped at 40 / 120 combos". Nothing is dropped as moved or closed, since the pass never got to ask.
- **Server** (`/api/nba/novig-scan?stop=1`, with `now=1` to start this board's pass in the same request): kills the scan process. A stopped board can be fetched again at once, without the one-minute wait.
- Checked against a stand-in scanner (server and the page in a browser); no real pass was run or stopped.

## 2026-11-12 session

### Novig Scan: soccer legs priced off Pinnacle
- **Why**: the soccer board took each leg's fair value from the middle of Novig's own book, and corner books there run 10c to 16c wide. Albania v Finland (Albania win + Albania U4.5 corners + Finland O3.5 corners, 8.06x on Novig) showed fair +618 and +12.2%. Pinnacle offered Albania Under 4.5 at +107 (48.3% before any margin) where Novig's middle said 49%; with Pinnacle's legs the slip is about +720 fair and -1%.
- **Now** (`pinnacle.py`, new; `soccer_candidates` in `scan.py`): each leg (3-way win, goals Over, both corner legs) is Pinnacle's no-vig price on the same line. Two-way lines use the same worst-case devig as everywhere else; the 3-way is devigged in proportion. Where Pinnacle has no such line the leg stays on Novig's book, and only those legs can mark a row ~. A team's corner line is the one nearest 50/50 among the lines Pinnacle prices, if any.
- **Matching**: same kickoff (10 min), both team names close ("Türkiye" / "Turkiye", "Republic of Ireland" / "Ireland"), and Pinnacle's 3-way price within 6 points of Novig's, else the match is left on Novig's books. On today's board 169 of 260 legs were on Pinnacle; the gaps are mostly Over 1.5 where Pinnacle lists no 1.5.
- **Cost**: two Pinnacle calls a pass (public guest API, standard library), nothing more asked of Novig. If Pinnacle doesn't answer the board is priced as before.
- **Page**: open a row to see each leg as "Pinnacle -141, Novig's book says +104". The footnote says where fair values come from.
- **The lift was re-measured** on 19,761 top-five-league matches (football-data.co.uk, 2015-16 to now): 1.29 to 1.41 for home favourites at 40-48%, and 1.38 using each match's own expected corners (team-season rates), so `SOCCER_LIFT` (1.33 there) is left as it is. Club matches, not internationals.

### Novig Scan: NHL Lines board, and a goal with a linemate's assist
- **NHL Lines** (a new board; `scan.py --league nhl --kind lines`): a skater's points at his main line with his team's moneyline, the puck line (-1.5 or +1.5, whichever his team has), the game total and his team's total, on the side that goes with his points, where r is 0.25 or better. Up to four slips a skater: 108 on a four-game board with tight books, so about 300 on a full night. It is its own board so the NHL tab's pass stays short. `--line-stats g ast sog` adds other legs.
- **The numbers** (`public/data/nhl_line_correlations.json`; the Game lines view on the NHL Correlations page): league-wide by position and ice time, not per skater. A forward with 16.8+ minutes: 1+ point with his team's total over 2.5 is 0.52, with a win 0.38, with -1.5 0.36, with the game over 5.5 0.32. Defencemen run about 0.10 lower. Shots on goal with any game line is 0.00 to 0.08.
- **Scores**: final scores for all 1,604 games in the history from ESPN's scoreboard (`scores` in `nhl_game_logs.json`; the nightly step adds each day's). Every score equals the team's skater goals, or one more (140 shootout wins). Results are the raw outcome (won, won by two, more than 5.5 goals), each measured against the skater's own season, not against a closing line.
- **Shots with a teammate's points, looked at again**: split by how tied the two skaters' points are. For linemates (176 forward pairs whose points move together) 3+ shots with the other's 1+ point is 0.06, and with his assist 0.08; for other teammates it is -0.02. That moves a fair price by about 3%, so those slips are still not asked.
- **What is there**: a goal with a linemate's assist, 0.41 for those forward pairs against 0.05 for other teammates. The NHL tab's teammates now ask a skater's goal with a teammate's 1+ assist (and assists with assists) on the same 0.20 cut: 16 more slips on the four-game board.
- Novig quotes a skater's points with all four game lines. Ten real quotes came back at -14% to -55% after the fee. No full pass has been run.

### Novig Scan: NHL teammates
The NHL tab now also asks slips across two teammates (`scan.py --league nhl`, or `--kind mates` for these alone), and the NHL Correlations page has a Teammates view.

- **What it asks**: one skater's points (or his goal) with a teammate's points in the same game, Yes + Yes at main lines, where their r is 0.20 or better (`--mate-r`), at most three slips led by one skater. 31 slips on a four-game board, so about 80 on a full night, after the goals + shots slips.
- **Shots with a teammate's points were asked for and are not on the board.** Across 4,205 pairs with 40+ games together, one skater's shots on goal with a teammate's points is 0.01 (forwards), and shots with shots 0.01; pairs don't differ beyond noise. Those slips would be priced as unrelated legs, so they fall under the cut. `--mate-r -1` asks them.
- **Two teammates' points**: 0.15 on average, more for skaters with more ice time (0.11 / 0.13 / 0.22 by thirds for two forwards), and pairs really differ (spread 0.11 beyond noise), which is linemates. A goal with a teammate's points is 0.10.
- **The data** (`public/data/nhl_teammate_correlations.json`, built by the same nightly script): the games both skaters played 10+ minutes for the same team, 40 needed, same hit-or-miss r as the skater file. Each pair is shrunk toward the average for the two positions at the pair's ice time; box scores don't say who skates together, so the pair's own games are what separate linemates. A pair without 40 games together gets that average. Only skaters on the same team today are kept.
- **How far to trust a pair's own number**: tested by fitting on every other game and predicting the rest (957 forward pairs). The pair's own r (0.73 for the top 3%) over-predicted both-hit games by 12%; the shrunk r (0.28) under-predicted by 8%; the average alone by 13%. A two-group fit (linemates and the rest) did no better than the plain shrink. The top pairs are the known lines: Connor + Scheifele 0.41 (own 0.83), Suzuki + Caufield 0.36, Hughes + Bratt 0.35.
- **Novig quotes them**: points + points, shots + points, shots + shots and a goal + points all priced for two teammates (and for opponents). Eight real points + points quotes came back at -10% to -20% after the fee. No full pass has been run.

### Novig Scan: NHL tab
A new board on the Novig Scan page (`scan.py --league nhl`) and an NHL page under Correlations (`public/nhl.html`, the NHL button in the sport bar).

- **What it asks**: for each skater, Yes + Yes on goals + shots on goal, each at its main line (the Novig line nearest even money), as "N+" legs. 1+ goal with 1+ shot is just the goal leg, so goals go with 2+ shots. About 50 slips on a ten-game slate with tight books, 75 with Wide books.
- **Goals + assists and assists + shots are not asked** (Max, 11-12): their r is about zero, so the slips are near-unrelated legs and each one is an auction. Novig does quote them; `--min-r -1` asks them.
- **Points and blocked shots are not on the board.** Novig refuses any slip with a skater's points and another of his stats ("Invalid parlay combination": tried with goals, assists and shots, Over and Under), and it lists no blocked-shots market for the NHL. Both are in the data and on the Correlations page; `--nhl-points` asks the points pairs if Novig ever opens them, and blocked shots are asked for (market type `BLOCKS`) the day they appear.
- **Novig's market types** (league `NHL`): `PLAYER_GOALS`, `ASSISTS`, `POINTS`, `SHOTS_ON_GOAL`. Also listed and not used: `POWER_PLAY_POINTS`, `SAVES`, `FIRST_GOAL_SCORER`.
- **History** (`scripts/nhl_fetch_correlations.py --moneypuck`): MoneyPuck's game-by-game skater files for 2025-26 and 2026-27, 57,723 skater-games, kept in `public/data/nhl_game_logs.json`. Only the all-situations rows, regular season. The files are on `peter-tanner.com` (the same path on `moneypuck.com` is a 404). Columns: `I_F_goals`, `I_F_primaryAssists` + `I_F_secondaryAssists`, `I_F_shotsOnGoal`, `shotsBlockedByPlayer`, `icetime` (seconds).
- **Nightly** (the daily refresh workflow, same script with no flag): ESPN box scores for games since the last day read, one row per skater per date, then the correlations rebuilt. Stats are read by key (`shotsTotal` is shots on goal; the label SOG is shootout goals).
- **Joining the two**: by name, and by forward / defence where two skaters share one (both Elias Petterssons are Canucks). MoneyPuck's files drop accented letters outright ("Tim Sttzle", "Juraj Slafkovsk"), so an ESPN name also matches a skater on the same team whose name is his with up to three letters missing, or who has the same surname and initial. Anyone still unmatched is added and printed.
- **Checked**: on the three days both sources cover (16 games, 576 skater rows) 571 rows are identical and 5 differ by one shot or one block; none was unmatched. Connor Bedard on 11-05 at Tampa Bay reads 0 G, 0 A, 4 SOG, 0 BLK, 18:05, and his last eight games match ESPN's game log stat for stat.
- **The correlation** is fitted to the two legs' hit-or-miss record at the exact lines (the Gaussian-copula r that gives the both-hit rate, which is what the scanner's joint formula takes; the same kind of r the NFL touchdown pairs carry), one r for each pair of lines, hits measured against the skater's own rate that season. Games of 10+ minutes only, 40 of them needed (606 skaters).
- **What the numbers say**: goals with shots on goal is 0.29 to 0.57 depending on the lines (1+ goal · 3+ shots: 0.41 forwards, 0.34 defencemen). Goals with assists is about -0.03 and assists with shots about 0.01, which is why those two pairs are left off the board. Skaters differ from each other by no more than their own samples' noise (spread 0.22, noise 0.22 on goals · shots), so each skater's r is shrunk almost all the way to his position's average. Predicted both-hit rates are within 0 to 5% of the actual ones across 46,000 skater-games.
- **First quotes** (16 real ones, goals + shots, 11-12): every slip came back under fair, -15% to -34% after the 10% fee. No full pass has been run.
- Fair value, EV and quarter Kelly are the scanner's existing code. Units are $500 on this board (`--unit`, 250 on the others).


### NFL Ladder: a fair value can't be shorter than DK's or FanDuel's one-way price
Max caught Amon-Ra St. Brown 130+ YDS · 8+ REC at a fair of +513 while DraftKings sold 130+ yards alone at +610. A slip can't be likelier than one of its legs, and a one-way price already has margin in it, so the fair value had to be longer than +610.

- **What went wrong**: the yards leg was meant to be capped by DK's price. Run from here the cap works (the same slip prices at +721). On the server the leg sat at Novig's own 17% ask, which means the DraftKings pull did not load there and nothing said so.
- **Now visible**: the ladder tabs' status line says in red when DraftKings or FanDuel prices did not load, with the reason, and that fair values are not capped by that book. The open row shows the book prices next to the capped leg ("DK +610").
- **Cap applies to every ladder leg**, including one priced off a tight Novig book.
- **Each player's own spread**: the yards shift used one spread for everyone at the same main line. It now fits the player's spread to the book's own ladder for him when there is one (St. Brown 0.46 against 0.53 for his line, which alone takes 130+ from 17.5% to 13.5%). Across 168 DK ladders the player's spread is 0.90 to 1.09 of the level curve.

### Novig Scan: three-leg slips for the big-stat players
The NBA tab now always asks three-leg slips for Luka Doncic, Stephen Curry, Victor Wembanyama, Shai Gilgeous-Alexander, Ty Jerome, Jayson Tatum and Nikola Jokic, plus anyone whose points main line is 26.5 or higher (Jalen Brunson on the 11-11 slate). Each gets every three of points, rebounds, assists and threes, all Overs at main lines: four slips a player, 32 extra quotes on that slate. They are asked whatever the player's two-leg price, and fold under his "more" chip. The list is `STARS` in `scan.py`; `--star-pts` moves the points cutoff and `--no-stars` turns them off. Checked with a dry run on stand-in prices; no real pass has been run.

## 2026-11-11 session

### Novig Scan: the hide button shows when bets are hidden
With bets hidden the button read "Show my bets" in the same grey as everything else, which looked like the bets had been lost. It now reads "Bets hidden · show" in amber while they are hidden. It says nothing about what the bets are, so a screenshot still gives nothing away.

### NBA Ladder: higher lines only
The NBA Ladder tab asked each shooter's main-line Points + Threes first and headed his card with it, so its top rows were the same slips as the NBA tab. It now asks and shows only the higher-line slips (fair value +500 to +800): about 60 quotes a pass instead of about 100, and none of them repeats an auction the NBA tab already ran. The main-line gate is gone with it; the fair-value band is what keeps the pass small.

### Novig Scan: My bets survive a redeploy
Bets vanished after a hard refresh. A refresh alone keeps them (checked in a browser); what loses them is the server restarting on a new deploy when its data folder is not on the mounted volume, and there were several deploys that evening. Each browser now keeps its own copy of the list, and when it sees the server's list has been reset it sends the missing bets back. A bet removed with the × stays removed. Bets entered before this change were only on the server and are not recoverable.

### NFL Ladder: higher yards lines, one-way lines included
A new board on the Novig Scan page (`scan.py --league nfl --scope ladder`), the NFL version of the NBA ladder. The NBA one is now labelled "NBA Ladder".

- **What it asks**: each player's yards lines above his main line with the partner leg at its own main line: receiving yards + anytime TD, receiving yards + receptions, rushing yards + anytime TD, passing yards + passing TDs. Only slips with a fair value of +500 to +800 (195 slips on 89 players on Wednesday's board; all lines would be 1,208).
- **Why it needed a model**: on Novig 500 of 1,376 receiving-yards lines were one-way and only 106 had a book within 4c (rushing 295 of 695, passing 108 of 306).
- **The yards leg** (`nfl_shift.py`): a gamma curve through the main line. Game logs (5,000 receiving and 1,400 rushing player-games, priced from prior games): at twice the main line a bell curve gave 60-71% of the real hit rate and at three times 29-38%; the gamma 95-126%. The spread comes from DK's and FanDuel's own ladders (4,000 one-way prices over 14 games): near the main line it depends on the line's level and little else (receiving 1.07 x the mean at an 8-yard line down to 0.52 at 85; rushing 0.93 to 0.46; passing about 0.3). With it the gamma sits under both books' prices by 0-25% across the whole ladder; the bell curve is off by 2x to 50x in the tail. A leg above the main keeps 15% bell curve, since the gamma ran slightly high beyond 1.8x.
- **The main line** is Novig's when it has a tight book within 15 points of even money; otherwise DK's or FanDuel's two-way line, devigged (101 of the 195 slips on Wednesday). The row's detail shows which ("from DK 37.5").
- **Guards**: a line Novig has a tight two-way book on is priced from that book, not the model. A shifted leg stays under Novig's ask, over its bid and under DK's / FanDuel's one-way price on that line (`books.py` now pulls NFL yards: 21 seconds for the week, kept 4 minutes).
- Checked on stand-in prices in a browser (desktop and phone); no real pass has been run.

### Novig Scan: Ladder kept to slips with a fair value of +500 to +800
Max's call: fair values of +2000 are modelled too far from the main line to trust. The Ladder tab now asks a ladder slip only when its fair value is between +500 and +800 (`scan.py --ladder-fair 500 800`; `0 0` asks every slip). On the 11-11 slate that is about 60 ladder slips after the 43 main-line asks, under two minutes, where the full ladder was 476. In that band the ungated pass had 8 slips above fair and 3 at +10% or better (Pritchard 25+ PTS · 3+ 3PM at 11.31x against a fair of +640; Curry 27+ and 26+ PTS · 7+ 3PM at +27% and +20%). Most of what priced at +10% or better was at +1200 and longer (59 of 81 slips).

### Novig Scan: Ladder asks players down to 10% under fair; remove a bet from the strip
- **Ladder gate**: a full pass with no gate (518 quotes, 43 shooters, 11-11) priced 476 ladder slips, 81 of them at +10% or better. 31 were on the 11 players whose main line was above fair, 46 on the 21 players between 10% under and fair, and 4 on the 10 players more than 10% under. The Ladder tab now asks a player's ladder unless his main line is more than 10% under fair (it was: only above fair). The NBA tab's rule is unchanged.
- **My bets**: each player's chip in the strip has an ×, which removes his bets after a confirm. It works even when the slip's row has left the board.

### Novig Scan: Ladder tab and My bets
- **Ladder tab** (`scan.py --scope ladder`): its own board, next to NBA. It asks only shooters whose Points and Threes move together (r 0.70 or better, 43 on the 11-11 slate): each one's main-line Points + Threes first, then, for those priced above fair, every higher points line Novig lists up to main + 15 with threes at main to + 3. One-way lines are included; their fair values are shifted from the main line and capped by Novig's ask and DK's / FanDuel's one-way price. Asking everyone's ladder would be about 490 slips; with the gate it is a few minutes. The NBA tab is unchanged (one main-line slip a player), which is why it still shows 97 combos.
- **My bets**: open a row, type the stake (the price defaults to Novig's multiplier) and press Save. A strip above the board lists each player with his total and the slip; a green badge sits by the player's name (his total) and by the slip you hold. Remove a bet with the × in the open row. The list is kept on the server, so the phone and the desktop show the same bets, and a bet stays until about five hours after tip.
- **Hide my bets** (button by Fetch) hides the strip, the badges and the stake box on that device, for a screenshot; press it again to show them.
- Checked in a browser on stand-in prices (no quotes sent to Novig): the Ladder board, saving two bets on desktop, seeing and removing them on a phone layout, and hiding. The first real Ladder pass is yours to run.

### NBA SGP fair value: DK and FanDuel one-way prices cap a shifted leg
A leg shifted from the main line is now checked live against DraftKings' and FanDuel's one-way Over on that exact line (`books.py`, used by `price.py` and the scanner's ladder).

- The leg's chance can't sit above the better book's price with the least margin that book charges taken out: DK 2% down to a 15% shot and 13% under it, FanDuel 0–2% and 5% (the low end of each book's margin against Novig's tight two-way lines on 11-11; the usual margins are 6% near the main and 30–45% on long shots).
- The output shows the prices on the leg's line (`DK +552 · FD +600`) and says when they capped it. A one-way price never raises a leg.
- On the 11-11 slate the cap bit on 230 of 1,106 shifted legs above the main line (after Novig's own ask had already cut 172), by a median 7%.
- Cost: about 4 seconds for one game, 15 for all ten, kept for 4 minutes. The scanner pulls only when it prices a shifted leg, so the default main-lines scan is unchanged. `--no-books` turns it off, and a book that can't be reached is skipped.
- `python3 .claude/skills/nba-sgp-fv/books.py "Payton Pritchard" pts` prints both books' ladders with an estimated fair for each line.

### NBA SGP fair value: legs on one-way and far lines
An SGP leg on a line Novig has no two-way book for (30+ points against a 22.5 main, 5+ threes) is priced by shifting the main line's fair value. That shift was a bell curve for points and half bell curve, half count model for the other stats, and it ran far short above the main line.

- **Study** (53k game logs, each game priced from prior games only): at main + 12 points the bell curve gave 54% of the real hit rate, at + 3 threes 36%, at + 4 rebounds 63%, at + 4 assists 45%. The count model gave 96–112%. Below the main line every method was within 3%.
- **Books**: DK's and FanDuel's one-way ladders for all ten games of 11-11 (3,200 and 2,400 prices) sit over the count-model fair by their margin, measured against Novig's tight two-way lines: 6% near the main, 5–13% on 15–40% shots, 30–45% on long shots. Over the bell curve they would be charging 160–570%.
- **Change** (`price.py`, used by the scanner's ladder too): above the posted line a leg is the count model (points: 80% count model, 20% bell curve, since it ran 12–28% high at + 12 to + 15). Below it nothing changes. Both-legs hit rates on the ladder (points + threes / rebounds / assists, up to main + 10 points and + 3) went from 52–80% of actual to 81–101%.
- **Guard**: a shifted `novig` leg stays inside Novig's own ladder, at most the lowest ask at that line or below and at least the highest bid at that line or above. A one-way line still gives the ceiling. One player's shift is noisy: Pritchard 25+ points shifted to 17.3% with Novig asking 14% there. The scanner's ladder already had the ceiling and gets the floor.
- `--ladder-fix` was measured on the old shift and should stay off.
- DK's SGP price can't be pulled from this container (403 on its bet calculator), so slips were checked against game logs and leg prices, not against DK's parlay price.

### Novig Scan: rows drop off when their game starts
The board kept the last pass until the next Fetch, so after tip-off it still listed slips on games already under way. A row now disappears once its game has started (the status line counts them: "12 hidden, game started"), and when every game on the board has started it says to press Fetch for the next slate. A Fetch already prices only games still to come, so after tonight's last tip it prices tomorrow's.

Checked and not built: adding the game's spread or total to an NBA Points + Threes slip. On 138 shooter-seasons (8,552 games) points + threes Over with his team beating its usual margin hits 1.13x as often as if the margin were unrelated; Novig's quote on six test slips charged 1.19x for the team's spread (1.13x to 1.41x) and 1.19x for the game Over. The third leg costs about 5% of EV plus the larger parlay fee.

### Novig Scan: QK instead of the dollar wager
The row shows the quarter-Kelly stake in units (QK) and no dollar amount, on desktop and phone: Fair · Novig · QK · Age. QK had been a desktop-only column and the phone showed the wager in dollars.

### Novig Scan: NFL rows are not grouped
On the NFL board every combo is its own row with the player's name, sorted by EV; nothing folds under a "+N more" chip. NBA and soccer keep one card per player / match.

### Novig Scan: one NFL tab
The separate Stacks and Lines boards are gone. The NFL tab's single Fetch now prices a player's own props, the QB + receiver stacks and the prop + game-line slips in one pass, on one board. The pair filter picks one kind (QB + his receiver, prop + game total / spread / team total). `scan.py --league nfl --kind props|stacks|lines` runs one kind from the command line. First pass, Wednesday, tight books: 102 combos (35 own props, 20 stacks, 47 with a game line).

### NFL: QB + receiver stacks and prop + game-line combos (nflverse)
Two more kinds of slip on the Novig Scan page's NFL board (first shipped as separate Stacks and Lines boards, merged into NFL the same day, above). Novig prices both kinds of slip (test quotes 11-11); neither was being looked at.

- **Data** (`scripts/nfl_stack_correlations.py` → `public/data/nfl_stack_correlations.json`, in the daily refresh): ten seasons of nflverse weekly player stats and closing spreads / totals (2017–2026, 5,038 team-games). These are league-wide r's by role, not per player: position plus that season's targets a game (3–5, 5–7, 7+) or carries a game (8–13, 13+). A QB and one receiver share a dozen games a season, too few to fit a pair on its own.
- **What r is**: the copula correlation that reproduces how often both legs hit, each stat cut at the group's median (anytime TD 1+, passing TDs 2+, the game lines at the closing number). Checked at lines the fit never saw (each stat's upper third): actual vs modelled 14.1% / 13.5% (QB yards + WR1 yards), 18.5% / 18.6% (QB yards + game Over), 19.0% / 19.1% (lead back's rushing yards + cover). Each r carries about ±0.04–0.07 of sampling error, which is roughly ±2–4% of EV on a slip.
- **Stacks**, QB with his own receiver: PASS YDS·REC YDS +0.34 / +0.42 / +0.51 for a WR at 3–5 / 5–7 / 7+ targets (TE +0.28 / +0.43, RB +0.34); PASS TD·anytime TD +0.52 to +0.62 for WRs and TEs (a back's: +0.12); CMP·REC +0.36 to +0.52; PASS YDS·TD about +0.24. The board asks those four per receiver, three highest r first.
- **Lines**: QB PASS YDS·game Over +0.41, PASS TD·game Over +0.62, PASS TD·team total Over +0.67, PASS ATT·his team covering −0.39 (asked as attempts Over + the other team). Lead back (13+ carries): CAR·cover +0.47, RUSH YDS·cover +0.38, TD·team total +0.51. WR at 7+ targets: TD·game Over +0.37, REC YDS·team total +0.26. Asked where |r| is 0.25 or more, three per player.
- Also in the file, not asked yet: the negative pairs for Over + Under slips (QB PASS ATT·his back's CAR −0.29, PASS YDS·RUSH YDS −0.15).
- First passes (Wednesday, tight books only): Stacks 20 combos, 3 above fair; Lines 47 combos, 3 above fair.

### NFL: rushing props in the correlation data and the Novig scanner
- **Data**: running backs now carry carries, rushing yards and rushing + receiving yards in their game logs, with five more copula r's shrunk toward the average of the 41 backs at 8+ carries a game: RUSH YDS·TD +0.49, RUSH+REC YDS·TD +0.51, CAR·TD +0.37, RUSH YDS·REC −0.03, RUSH YDS·REC YDS +0.01. QBs get RUSH YDS·TD +0.30 (his rushing TDs) and PASS YDS·RUSH YDS −0.03.
- On those backs' 1,439 games, both legs at his median line and 1+ TD hit as often as the copula says: 28.1% vs 27.9% (rush yards), 28.1% vs 28.4% (rush + rec yards), 24.8% vs 24.9% (carries); unrelated legs would be about 20%.
- **Scanner**: the NFL board also asks rushing yards, rushing + receiving yards and carries, each with anytime TD, for backs, and rushing yards + anytime TD for QBs. Novig refuses carries + rushing yards and rushing yards + rushing-and-receiving yards ("Invalid parlay combination"), so those aren't asked.
- **Fix**: the anytime-TD leg is the 0.5 line only. When that book was too wide the scanner fell back to 2+ TDs (a +1850 leg) and priced the slip off it.
- Novig test quotes, 11-11: it prices two-player parlays (QB passing yards + his receiver's yards) and a player prop with the game total, spread or team total.

### NFL: quarterbacks in the correlation data and the Novig scanner
- **Data** (`scripts/nfl_fetch_correlations.py` → `public/data/nfl_correlations.json`): QBs on current rosters are now in the file (60 of them, `group: "QB"`), with their game logs (attempts, completions, passing yards, passing TDs, interceptions, rushing yards) and six copula r's: `att_cmp`, `att_pyds`, `cmp_pyds`, `att_ptd`, `cmp_ptd`, `pyds_ptd`. Same method as the receivers; only games with 10+ pass attempts count, and each r is shrunk toward the average of the 28 QBs with 20+ games at 20+ attempts. The daily refresh picks them up.
- **Position averages**: ATT·CMP +0.88, CMP·PASS YDS +0.76, ATT·PASS YDS +0.67, PASS YDS·PASS TD +0.43, CMP·PASS TD +0.25, ATT·PASS TD +0.11. On those 28 QBs' 993 games, both legs Over at each QB's median lines (2+ pass TDs) hit as often as the copula says: 37.6% vs 37.8%, 35.6% vs 35.8%, 34.0% vs 34.5%, 31.8% vs 31.0%, 25.4% vs 26.1%, 24.3% vs 24.4%. The 0.02–0.05 hold on the between-player spread was tested out of sample for receivers only and is carried over, so every QB sits within about 0.01 of the average.
- **Scanner** (`scan.py --league nfl`, the Novig Scan page's NFL board): also asks each QB's Over + Over at main lines on those pairs (all but ATT·PASS TD, under the 0.15 minimum r). The pair filter has the five QB pairs. Novig quotes them: a wide-books pass priced 95 combos on 52 players, QBs included, none of the QB rows above fair.
- The NFL page itself is unchanged: QBs are in the data but not in its table (its columns and pricer are receptions / yards / TD).

### NFL page: Fetch FV takes Novig books up to 6¢ wide
The NFL page's Fetch FV priced a leg from Novig only when the book was at most 4¢ wide (bid to ask); the limit is now 6¢ (`NV_MAX_SPREAD` in `public/nfl.html`). Lines between 4¢ and 6¢ wide now fill in and are no longer dimmed as rough. The Novig scanner's NFL board and the NBA pages stay at 4¢.

## 2026-11-10 session

### Sport tabs: readable
The tab bar above every page had dim grey text on transparent pills, and on a phone the two-word tabs wrapped onto two lines. Inactive tabs are now light text on a filled pill with a visible border, the active tab is solid green with dark text, labels stay on one line, and on a phone the bar scrolls sideways (dots hidden to fit more). The NBA header no longer says "r at Pinnacle main lines (… 0 players)" when Pinnacle matched nobody.

### NBA dashboard: higher-contrast colors
The page was hard to read, mostly on a phone: grey labels on a near-black panel, boxes barely lighter than their background, and r values as tinted text on a faint tint.

- Secondary text is brighter (`--muted` #8b98a5 → #b3bfcc), borders are visible (#2a333d → #3d4a59), and input boxes, selects and buttons have their own lighter fill. Box stats and the builder's labels are full white. Placeholders are a clear step dimmer than real values.
- The table's r values are white numbers on a solid green or red pill (strength still relative to the players on screen, up to 85% solid at 2 SD) instead of colored text.
- Green, red and amber are brighter; the smallest type (10–11.5 px) is up about a point.

### NBA dashboard: scatter chart removed; − / + on the line boxes
- The prop builder's scatter chart (and its season legend and hover tooltip) is gone, after the hit-rate tiles. The panel is now the two stats and lines, the devig r, and the SGP pricer.
- Each line box (both legs and the 3rd leg) has − and + buttons that move the line a full point (17.5 → 18.5), and tapping the box selects its value so typing replaces it. Retyping a line on a phone meant clearing the box first, and each keystroke repriced on a half-typed number.

Checked in headless Chromium at 390 and 1500 px: + on PTS 17.5 gives 18.5 and reprices (+229 → +240), the 3rd-leg stepper works, Fetch FV / Novig SGP (mocked) still fill, no page errors.

### NBA dashboard: hit-rate tiles removed from the prop builder
The four over/under tiles under the chart (share of games in each quadrant, with a game-log fair price) are gone; they weren't used and crowded the panel. The scatter still shows the same games against the two lines. On a wide screen the SGP pricer now sits beside the chart.

### NBA dashboard: Fetch FV and Novig SGP say what they did
Pressing either button used to print a paragraph of muted text, which on an iPhone inside the dashboard's iframe was also blown up by iOS text inflation.

- Each press now leaves a boxed report with one line per leg or combo: a green check and "PTS 19.5 filled: over +102 / under −102 · 2.0¢ wide", or an amber ! and "PTS 17.5 not filled: Novig has no line at 17.5." The Fetch FV header counts it ("0 of 2 legs filled"). Bid/ask/mid detail moved to the tooltip.
- Under an unfilled leg: "Tap a Novig line to switch PTS to it" and the chips (`o19.5 +102`; wide books dashed with "44.0¢ wide"). The picked chip and the leg's line turn green.
- Boxes Novig filled (fair odds, SGP odds) get a green edge until edited. The buttons read "Fetching…" / "Asking…" while they work.
- Novig SGP with a line Novig doesn't have says what to do: "No SGP price filled. Novig has no line at PTS 17.5. Tap Fetch FV, pick one of Novig's lines, then tap Novig SGP again."
- The SGP odds box's placeholder was "4.14x", which read as a filled price; it is now "price".
- `text-size-adjust: 100%` stops iOS inflating the text.

Checked in headless Chromium at 390 and 1500 px with Novig's two endpoints mocked (no line, too-wide line, chip picks, parlay quote): no page errors. Not run against live Novig or on a real iPhone.

### NBA dashboard: cleaned up
The table was 16 columns with a line annotation beside every r. Now one number per cell.

- **Table**: the three game score·REB columns (TOT / TM / OPP) are off by default (Options → "Game score·REB columns", remembered; sorting on one from the phone's Sort menu shows them). nEff moved to the expanded row's caption. Only the sorted column spells out its lines (`~17.5/9.5`); the other columns keep them in the tooltip. A rule separates box stats from the r's, numbers are tabular, `-0.00` shows as `0.00`, and the "plays today" dot shows only under All players (under Playing today every row had it).
- **Controls**: Min games and the short-minute checkbox moved into an Options popover. The Sort menu shows on phones only (headers sort on a wide screen). The count reads "85 players".
- **Slate bar**: one chip per game with just the tip time (`MIL @ NY 7:30 PM`); one swipeable row on a phone instead of six lines.
- **Player panel**: the builder's stat and line controls sit on one row beside the devig r. The by-season table drops the `p=` text (underlined = p < 0.05, p in the tooltip) and the pooled row reads `0.43 ~17.5/9.5 margin 0.29 · own 0.41` (prior and p in the tooltip).

No pricing or data logic changed. Checked in headless Chromium at 1500 and 390 px: 85 rows, the panel opens, Options toggles the score columns and the sort falls back to PTS·REB when they are turned off, no page errors, no horizontal overflow. Pinnacle wasn't reachable from the test machine, so the `@` (Pinnacle line) labels weren't seen live.

## 2026-11-04 session (evening)

### NBA TEAMMATES tab: every stat pairing at tonight's lines, like last season's sheet
The tab is rebuilt around last season's `teammate_correlations` sheet: one row per teammate pair × stat pairing (PTS/REB/AST/3PM, all 16) × direction (O+O, O+U, U+O, U+U), at tonight's Pinnacle main lines (live from `/api/pinnacle/nba-props`; `~` marks this season's average where Pinnacle has no line).

- **Columns**: r (Pearson over their games together, within-season centered; sign flipped for mixed directions so positive means the legs hit together), shrunk r, games together, the combo's hit rate vs. independence, Pinnacle's devigged leg fairs, the combo's fair (Gaussian copula), no-correlation price, bet-if (fair + 3%), the direct assist-to note from play-by-play ("0.57 3PM/gm from Brunson → 24% of Anunoby's 3PM"), and both players' mpg last season → this season (orange when a role moved 5+ minutes).
- **Controls**: tonight's game, player and teammate search, stat pairing, directions (U+U off by default), min games (30), min |r| (0.20), direct assist-to only, tonight's lines only, and a raw/shrunk toggle for the r the fair price uses (raw by default, as last season's sheet was used). Sorted by r, high to low.
- **Assist network** view stays, now over both seasons and current rosters.
- **Data**: `scripts/nba_teammate_logs.py` writes `public/data/nba_teammate_logs.json` (628 KB, 163 KB gzipped): each current player's box line in every game for his current team, last season and this one, plus assist totals between current teammates. The page computes all correlations in the browser (about 0.8 s for 1,326 pairs). Added to the daily refresh workflow.
- Removed the xlsx sheet and `scripts/nba_teammate_sheet.py` from earlier today; the tab replaces them.

Verified in headless Chromium at 1500 and 390 px against the local server with live Pinnacle lines (523 props): 1,014 rows at the defaults, the Brunson filter gives 18 rows, the raw/shrunk toggle reprices (Brunson o7.5 AST + Anunoby o2.5 3PM: +330 raw, +422 shrunk), the assist network shows 6 Jokic links, the tab loads inside the dashboard iframe, no page errors, no horizontal overflow on a phone.

## 2026-11-04 session

### NBA teammate correlations + assist network (2025-26)
New page `public/nba_teammates.html` (linked as "Teammates →" from the NBA correlations header). Data comes from `scripts/nba_fetch_teammates.py`, which writes `public/data/nba_teammates.json` from ESPN game summaries: one request per game gives the box score and play-by-play. An assisted basket reads "X makes … (Y assists)" with participants [scorer, assister]. 2025-26: 1,235 games, 65,879 assists linked to a passer and scorer, 472 players, 5,400 ordered pairs with 20+ games together.

- **Views**: AST(A) → PTS(B), AST(A) → 3PM(B), REB·REB, and an assist network. The network shows A→B assists per game, 3PT assists per game, the share of A's assists going to B, and the share of B's FGM and 3PM that A set up. Filters: team, player A / passer, player B / scorer, min mpg (default 20), min games together, and "still teammates" (ESPN's current rosters).
- **Method**: raw r on the stats, plus φ on Over hits at a proxy line (floor(season mean) + 0.5). φ is shrunk in Fisher-z toward the league mean for the stat pair and role pairing (S/R/B by mpg; the role cell's mean is itself partially pooled toward the league). τ comes from the method of moments. r over games decided by 12 or fewer is shown so blowout-driven pairs can be spotted.
- **League φ**: AST→PTS +0.041, AST→3PM +0.036, REB·REB +0.005. Bench–bench pairs run highest everywhere (+0.08, +0.08, +0.06): garbage-time minutes move together. The between-pair spread is small (τ ≈ 0.04–0.055), so a single season shrinks individual pairs hard. The top rotation AST→PTS pairs land around +0.10–0.11 (raw φ 0.3–0.5).
- Not yet in the daily refresh: the 2025-26 season is final. Run `--season 2027` once the current season has enough games; a slim per-game cache goes to `.cache/` (gitignored), so reruns only fetch new games.

Verified in headless Chromium at 1400 and 390 px: all four views render with no page errors and no horizontal overflow. Jokic's network reads Braun 2.59/g (53% of Braun's FGM), Murray 2.33/g. Spot checks against known passing duos: Murray→Jokic 2.71/g, Maxey→Embiid 2.86/g, Draymond→Curry 2.33/g (1.23 of them threes).

## 2026-11-01 session

### NBA dashboard: no Pinnacle line → r at this season's average
A leg Pinnacle hasn't posted now uses the half-point line at this season's average, the same line the prop builder opens on (`halfLine` of the current-season mean). Its probability is the weighted share of his games over that line, as the pricer uses when a fair-odds box is empty. Previously such a leg fell back to the median. The check is per leg: Pinnacle PTS with no Pinnacle REB line prices PTS at Pinnacle and REB at the season average. The cell marks it `~5.5/1.5`, where `@` still means both legs are Pinnacle main lines. The tooltip names each leg's source: `REB 1.5 (this season's average 1.8; over in 61% of his games)`. The r's are cached per player and pair, and cleared when Pinnacle's lines land or the short-game toggle changes the games behind them. Sorting follows the r on screen, as before. The meta line reads `r at Pinnacle main lines (@, …), else this season's averages (~)`.

Verified in headless Chromium at 1600 and 390 px: the table's PTS·REB equals the builder's plug-in box on open in every case. Melton (both legs Pinnacle) 0.20 @12.5/3.5 = +0.203. Keon Ellis (Pinnacle PTS, average REB) 0.18 ~5.5/1.5 = +0.184. Sexton 0.15 ~9.5/1.5 = +0.151. Jokic (no lines; DEN off) 0.13 ~20.5/9.5 = +0.127. Edey 0.26 ~6.5/6.5 = +0.265. With short games unchecked Jokic re-prices and still matches. All players renders in about 0.3 s. No page errors, no horizontal overflow.

### NBA dashboard: r at today's Pinnacle main lines
The r columns are priced at each player's main line for the day, from Pinnacle, instead of at lines near his median. The prop builder opens on those lines with Pinnacle's prices in the fair-odds boxes.

- **`dk_api.py pinnacle-nba-props`**: Pinnacle's guest API (the same curl_cffi session and key as the World Cup pulls) in two league-wide calls. It returns every pregame player prop with both prices (Pinnacle hangs one line per prop: points, rebounds, assists, threes, PRA; 188 props on 54 players today) and each game's main total and team totals. **`server.js`** serves it at `GET /api/pinnacle/nba-props`, cached for two minutes.
- **`public/nba.html`**: after the first paint, the page loads those lines and matches names with the Novig key; all 54 of today's Pinnacle players match ESPN's. For each pair whose two legs both have a Pinnacle line, the r cell shows the plug-in at those lines, taking each leg's Over at Pinnacle's worst-case devigged price as the pricer does. A small `@23.5/2.5` gives the lines, and the tooltip gives both prices. TOT·REB, TM·REB and OPP·REB use the game total, his team's total and the opponent's total. Sorting follows the r on screen. Players without both lines keep the median value, with no `@`. The meta line reads `r at Pinnacle main lines (6:42 PM, 54 players)`.
- **Prop builder**: each leg defaults to the Pinnacle line with both prices filled, so the pricer and its plug-in box match the table at once. A note reads `Pinnacle main lines · 6:42 PM: PTS 23.5 o -108 / u -122 · REB 2.5 o -132 / u +100`. Switching a stat moves that leg to its Pinnacle line. Editing a line clears that leg's prices, as before. Fetch FV (Novig) still overwrites them. A builder opened before the lines arrive moves onto them unless it was edited.
- **How much it moves**: a main line sits near 50/50 by design, and the plug-in r depends only on the two legs' probabilities. So at main lines it stays close to the median value. Today PTS·REB moved by at most 0.004 across 44 players and PTS·AST by at most 0.002. PTS·3PM moved by up to 0.05 (Keon Ellis: a 3PM line at 37% Over with a 0.7 margin r). Far alt lines are where r really changes, and the builder prices those.

Verified: the endpoint returns 4 games and 188 props (0.75 s cold, cached after). In headless Chromium at 1600 and 390 px the page has no errors and no overflow. Darius Garland reads PTS·REB 0.08 @23.5/2.5 and PTS·AST 0.09 @23.5/7.5, and his builder opens on PTS 23.5 / REB 2.5 with −108/−122 and −132/+100 filled, its plug-in box +0.077. Switching to AST gives 7.5 at +102/−136 and +0.090. An independent scipy computation from the skill's `devig_worst` gives +0.0770 and +0.0905. The repo's NBA and TLS smoke scripts still pass.

### NBA PTS·REB: the role prior adds rebound volume, so bigs aren't under-priced
Follow-up to the entry below, after Zach Edey's PTS·REB r (0.23) looked low next to his scatter. A minutes-only prior gave a 22-mpg big the same prior as a 22-mpg guard. But a big's rebounds track his minutes more closely, so his PTS·REB r runs higher. Tested on held-out seasons, 20–28-mpg bigs' same-direction combos (O/O + U/U at median lines) hit 3.8 points more often than predicted. The PTS·REB prior is now a least-squares line in minutes and rebounds over rotation players (r ≈ 0.60 − 0.016·mpg + 0.021·reb; each stat clipped to the pool's range, so it is flat beyond it like the bins). PTS·AST keeps minutes bins: adding assist volume there fit worse.

- Out of sample (both folds), the log-loss gain over independence for rotation players goes 12.96 (this morning) → 13.35 (minutes bins) → 13.61. The same-direction gap at median lines goes from +3.8 to +1.7 points for 20–28-mpg bigs and from +1.4 to −0.1 for 28+-mpg bigs. Under-5-REB players move from +0.4 to +0.9.
- Plug-in r, this morning → first fix → now: Edey 0.18 → 0.23 → 0.28, Jokic 0.13 → 0.10 → 0.15, Sabonis 0.17 → 0.14 → 0.22, Gobert 0.19 → 0.16 → 0.20, Zubac 0.19 → 0.18 → 0.23, SGA 0.18 → 0.16 → 0.14. Bigs (7+ REB) average 0.207 (was 0.184 this morning); the rotation-wide average stays 0.171.
- Edey at the dashboard's 6.5/6.5 lines: plug-in +0.265 (was +0.217), pricer O/O 51.7% vs 56% in his games. At 8.5/7.5 it is 34.7% vs 34%. The low-line gap is his bad-game tail: 8 of his 9 short-minute games went Under/Under. An extra low-line link like that mostly doesn't repeat. Between seasons, players' Under/Under excess at 30th-percentile lines correlates only 0.12, and the top fifth's +4.9 points became +1.4 the next season. So the model doesn't chase it.
- `scripts/nba_fetch_correlations.py`: `SHRINK_COVARIATE` takes a tuple for a line prior (`_line_prior`, pure Python normal equations), one stat for bins (`_bin_prior`, unchanged output: every other pair's shrunk r is bit-identical). The payload's fit for `pts_reb` carries `covariates`, `coef` and `range` instead of `knots`; `--reshrink` prints either. Data regenerated (same game logs, 609 players).

### NBA correlations: short-minute games count again, small samples trusted less, role prior by minutes
Checked the PTS·REB r end to end after it looked low on the dashboard. The arithmetic is right: the stored r's reproduce from the game logs (to 5e-5), and the copula joint in `nba.html` and `sgp.py` matches scipy's bivariate normal to six decimals, with the plug-in r at median lines equal to (2/π)·asin(r). The problems were in the method:

- **Short-minute games were dropped** (under 60% of the player's median minutes that season: injury exits, blowouts, foul trouble; 7% of rotation players' games). A prop on a player who plays is action, and those are the games where every stat drops together, so leaving them out understated PTS·REB and PTS·AST. Out of sample (fit on 2024-25, scored on 2025-26 and the reverse, every game, lines at each player's median), rotation players' real Over/Over hit rates showed 1.21× the PTS·REB dependence the old r's predicted, and 20–26-mpg players 1.5–1.7×. Short games now count in every r and box mean. They stay flagged in the game log; the dashboard shows them by default and the checkbox hides them.
- **Small samples were over-trusted.** The shrinkage weight used each player's sampling noise at his own r, so a 6-game rookie whose r ran to 0.90 got 53% weight on it (Caleb Wilson, PTS·REB plug-in 0.41). The noise is now evaluated at the role prior, as the NFL script does; he is at 0.14.
- **The role prior is minutes, not REB or AST volume.** PTS·REB and PTS·AST move together mostly through minutes: a 34-mpg starter's PTS·REB margin r runs near 0.19, a 21-mpg reserve's near 0.36. Binned by rebounds, the short games would have pulled high-minute bigs up toward the bench bigs' r (bigs' dependence over-predicted by 10–20%). PTS·REB and PTS·AST in the data file, and REB·AST in `price.py`, now bin on minutes; PTS·3PM keeps 3PM volume and the game-score pairs keep REB.

Out of sample on rotation players, Over/Over at median lines is 29.6% actual vs 29.6% predicted (old r's: 28.9%), and the log-loss of the four over/under outcomes improves in both folds for PTS·REB, PTS·AST, REB·AST, REB·3PM and AST·3PM. PTS·3PM is a wash: slightly better in one fold, slightly worse in the other. One limit: dependence is stronger in the bad-game tail than the good-game tail, which one Gaussian-copula r can't match everywhere. At lines below or at the median the new r is right; with both legs at the 75th percentile it runs a little high (Over/Over 8.6% actual vs 9.1% predicted, where the old r's predicted 8.6%).

What moved: rotation players' PTS·REB plug-in r averages 0.171 (was 0.146). That is +0.05 for 20–26-mpg players and no change for 30+ mpg (0.136 → 0.133). Jokic goes from 0.130 to 0.102: his own r over 140 games is 0.11 (0.03 and 0.10 in the last two seasons). PTS·AST rises the same way (0.086 → 0.112). No high-assist scorer has a negative shrunk PTS·AST r any more (Booker, Jokic, SGA, Morant, Murray and Brunson were −0.024 to −0.003). For Morant, the old negative r came from leaving out his short games: his own r was −0.19 without them and −0.07 with them. At 50/50 lines, an AST Under + PTS Over combo's fair probability drops by 0.4–1.7 points (Morant 25.1% → 23.5%). PTS·3PM and the game-score pairs barely move (median change under 0.005).

- **`scripts/nba_fetch_correlations.py`**: every game played feeds the r's and means (`--short-min-frac` now only sets the flag); `add_shrinkage` evaluates the noise at the prior; `SHRINK_COVARIATE` uses `min_mean` for `pts_reb` and `pts_ast`. `public/data/nba_correlations.json` was regenerated: the same game logs as this morning's file, 609 players, short games included (51,850 game rows).
- **`public/nba.html`**: short-minute games are shown by default in the box stats and the prop builder (checked box; unchecking hides them), matching the r's. The per-season table reads `65 (2 short)` instead of `(−2)`. The tooltips say short games count.
- **Skills**: `price.py` computes its own pairs (REB·AST, REB·3PM, AST·3PM) over every game, with the noise at the prior and REB·AST binned on minutes. Its line-shift spread still leaves short games out. `sgp.py` uses the same noise rule in its fallback, and `players` prints a "no player under --max-r" line instead of empty Vulture commands. The SKILL.md method notes are updated. The Lillard check now reads +227 / 16.2% / $723.57 / 1.45u on today's data: it read +225 before this change, so the +229 recorded on 10-29 had already drifted with the daily refreshes.

Verified: the repo's NBA scripts pass (`nba_ev_formula_check`, `nba_null_ev_sort_check`, `nba_ocr_normalize_tests`, `nba_render_card_smoke` with jsdom, `nba_dk_match_tests`). In headless Chromium at 1600 and 390 px the page has no errors and no horizontal overflow. Short games are checked by default. Jokic's row reads PTS·REB 0.10 (margin 0.16, data 0.11) over 140 games, and his builder at the screenshot's PTS 20.5 / REB 9.5 shows a plug-in r of +0.085 (was +0.109). Unchecking the box hides his 2 short games.

### NFL tab: receptions, receiving yards and TD correlations for WRs, TEs and RBs
A new **NFL** button in the sport bar (`?sport=nfl`) opens `public/nfl.html`, built like the NBA tab: per-player REC·YDS, REC·TD and YDS·TD correlations shown as the plug-in r for a devig calculator, a this-week toggle, ESPN injury badges, and per player a prop builder (scatter + quadrant tiles), an SGP pricer and Novig's "Fetch FV". TD is receiving + rushing, i.e. the anytime-TD market (line 0.5).

- **`scripts/nfl_fetch_correlations.py`** — every WR / TE / RB / FB on a current ESPN roster (551 with 3+ games), regular-season game logs for ESPN's current season and the two before it (2024–2026, ESPN names an NFL season by the year it starts), recency weights 0.15 / 0.35 / 0.50. Game-log columns are read by ESPN's stat `names` (an RB's log lists rushing first). Writes `public/data/nfl_correlations.json` (2.2 MB, ~0.26 MB gzipped as served); ~11 s with 16 workers. Exits without writing if ESPN returns no rosters or logs.
- **The r is a Gaussian-copula correlation, not the Pearson r of the stat lines.** TDs are 0/1 most weeks and receptions are small counts, and a raw Pearson r understates the copula correlation, so the copula underpriced every combo against the actual hit rates (pooled WR/TE seasons: REC·TD 0.28 raw → 0.39, YDS·TD 0.36 → 0.44, REC·YDS 0.76 → 0.80). Per pair, the more continuous stat becomes normal scores within each season, the count stat is centered on its season mean, and their weighted r is scaled by the polyserial factor sd / Σφ(τ) from that season's count thresholds. On the pooled data this matches a full maximum-likelihood copula fit with discrete margins (0.797 / 0.443 / 0.387 vs 0.803 / 0.437 / 0.387), reproduces the pooled joint hit rates (YDS o / TD: 18.9% predicted vs 18.8% actual; REC o / TD: 21.4% vs 21.5%), and on simulated players with 17 + 17 + 7 games it is unbiased to within 0.01 with the noise its formula says.
- **Shrinkage toward the player's position, not a role covariate.** Out of sample (2023–24 games predicting each player's 2025 r), a player's own r predicted worse than his position's average for every pair (e.g. WR YDS·TD MSE 0.227 vs 0.126), and role covariates (yards per catch, targets, TD rate) showed nothing. So each r is shrunk toward the average of rotation players (20+ games, 3+ targets a game) at his position — WR REC·YDS 0.84 / REC·TD 0.41 / YDS·TD 0.47, TE 0.86 / 0.45 / 0.42, RB 0.75 / 0.00 / 0.18 (RB touchdowns are mostly rushing) — with each player's sampling noise evaluated at that average (at his own r, players whose sample r ran high would get the least noise and the most weight on it) and the between-player spread held to 0.02–0.05, the most that held up out of sample. Most players sit within a few hundredths of their position's r; the player's own r is shown beside it.
- **`public/nfl.html`** — table columns G, nEff, Tgt, Rec, Yds, TD% and the three r's. The table's plug-in r is the binary correlation at a median line; for the TD pairs, at the player's weighted 2024–26 anytime-TD rate (the binary correlation depends on it). Filters: position (WR + TE default, WR, TE, RB, All), min targets a game this season (default 3), min games. **This week** = teams whose game this week (ESPN's scoreboard, live in the browser, baked snapshot as fallback) hasn't gone final, so Thursday's teams drop off by Sunday; byes listed. Injury report: Q / D badges; OUT, IR, PUP, NFI, inactive and suspended players hidden. The builder's default lines are the half-point closest to a 50/50 split of the player's weighted games (about where a book hangs its main line), TD at 0.5; picking the other leg's stat swaps the legs. The pricer, devig, EV and Novig chips work as on the NBA page; Fetch FV reads Novig's NFL `RECEPTIONS`, `RECEIVING_YARDS` and `TOUCHDOWNS` markets (161 of 164 Novig receiving-prop names match ESPN's; aliases for Kenneth Gainwell → Kenny Gainwell and Kevin Concepcion → KC Concepcion).
- **Same conventions as today's NBA changes:** no explanatory paragraphs (the meta line reads `Box stats: 2026 season`, the builder is titled "Prop builder", the pricer's subtitle is just its r, the history table is "Per-season history"; the method lives in the column-header tooltips and here). The box columns (G, Tgt, Rec, Yds, TD%) and the min-targets filter use the current season only, and players with no games this season are hidden, so a player back from injury this week appears once he has played. The r's, the builder and the pricer still use 2024–26, weighted, and the table's TD-pair plug-in r uses the weighted 2024–26 TD rate (steadier than this season's handful of games; the tooltip says which rate).
- **`public/index.html`** — NFL button + lazily-sourced iframe page; **`.github/workflows/refresh-data.yml`** runs the NFL script daily after NBA (`continue-on-error`, so an ESPN hiccup there can't block the MLB/NBA commit).

Verified: ESPN's raw 2024 log for Brock Bowers matches the JSON game rows. In headless Chromium (ESPN's scoreboard and injury report served from curl copies, since this container's proxy blocks browser requests to ESPN; Novig live): `?sport=nfl` opens the tab and the NBA / MLB / default routes are unchanged; week 8 shows 103 WR/TE with 10 OUT/IR hidden (A.J. Brown out and Davante Adams on IR gone, George Pickens badged Q), byes listed, Thursday's game final. A FanDuel 2-leg slip, Bowers REC o6.5 + YDS o69.5 at +139 (DK +124), with Novig's fair odds at 6:29 AM CT (+129 / −107) and his REC·YDS copula r 0.863, prices at **+159** fair (38.7%), so FanDuel's +139 is **−7.6% EV** and DK's worse (Novig's 6.5 had moved to +126 on a rerun: +156, −6.7%); an independent scipy bivariate-normal computation gives the same joint (0.38674 → +159, −7.6% from the boxes' odds; 0.38735 from Novig's unrounded fair values: Fetch FV writes whole American odds into the boxes, the same as the NBA page). The table's plug-in r's (0.66 / 0.29 / 0.27) match scipy too. Sorting by YDS·TD opens builders on YDS × TD; Fetch FV fills the anytime-TD leg, skips a 7¢-wide yardage line and offers Novig's ladder as chips. No page errors; no horizontal page overflow at 1600 or 390 px. The repo's NBA regression scripts still pass.

## 2026-10-29 session

### Novig name matching: "P.J." meets "PJ"
Fetch FV said "P.J. Washington isn't on Novig's open pregame props" while Novig had him as "PJ Washington": the name key turned each period into a space ("p j washington" vs "pj washington"). The key (`nvNorm` in `nba.html`, `norm` in `novig.py`) now drops periods and apostrophes and ignores spaces, and a small alias table covers Novig's full first names (`Alexandre Sarr` → ESPN's `Alex Sarr`). Against the 10-30 pregame board, 147 of 148 Novig players match the data file (was 145); the one left, AJ Dybantsa, isn't in the data yet. Verified in headless Chromium: PJ Washington's Fetch FV now shows his ladder.

### NBA dashboard: the prop builder follows the sort
Sorted on a correlation (PTS·REB / PTS·AST / PTS·3PM / TOT·REB / TM·REB / OPP·REB r, from the Sort menu or a column header), an expanded player's builder opens on that pair: stat selects, default lines (blended means), scatter, tiles and pricer. Changing the sort to another pair moves every open builder onto it (fresh lines; fair odds and SGP prices cleared, since they belonged to the old pair); a builder already on the new pair, or a sort that isn't a pair (Points, Minutes, name), leaves it alone. Picking stats by hand in a builder still works as before.

Verified in headless Chromium: sort PTS·AST → opens PTS × AST; switch to PTS·3PM → the open builder moves to PTS × 3PM with its fair odds cleared; re-clicking PTS·3PM (direction flip) keeps an entered fair; OPP·REB header → Opp score × REB with the pricer priced; sort by Points leaves it; no page errors.

### Fair odds: worst-case devig per side, everywhere
Vulture's Fair column doesn't mirror (CJ McCollum 3PM 2.5: sharp +132/−173 → Fair +153 / −147): each side is the lowest probability of four devigs (multiplicative +147/−147, additive and Shin +151/−151, power +153/−153; Over takes power, Under multiplicative, summing to 99.05%). Every place that turns a two-way price into fair probabilities now does the same:

- **`sgp.py`** — new `devig_worst(po, pu)`; a pair at or under 100% (Vulture's own Fair pair) is kept. `sides()` uses it when both prices are given (was: each raw implied as is, so a book's pair kept its vig). Reproduces Vulture's +153 / −147 from +132 / −173 exactly.
- **`price.py`** — a leg with both prices takes its own side's worst case (was: the pair rescaled to 100%, which sits between the two). The SKILL.md check (Lillard, Fair +101/−101, already 100%) is unchanged at +229.
- **`novig.py` / Novig legs** — the two sides' asks are the two-way price (the spread is its vig): fair O / U is their worst-case devig, a hair under the mid on a tight book.
- **Dashboard pricer** — each leg gets an optional **Under fair** box. Both boxes → worst case per side; Over only → Under is its complement (as before); game-log fallback unchanged. Fetch FV and the Novig chips fill both boxes; the note reads `PTS 11.5: o -102 / u +102 (worst case; mid 50.5%, …)`.

Verified: the JS `devigWorst` and Python `devig_worst` both give +153 / −147 from +132 / −173 and keep +153 / −147; in headless Chromium an REB pair +132 / −173 put 39.5% on the Over leg and 59.5% on the Under leg of the combos, Fetch FV filled all four boxes; no page errors, no horizontal overflow at 390 px.

### NBA dashboard: Novig note follows a chip click
Clicking a Novig chip moved the line and filled the fair odds, but the note above kept describing the old line ("PTS o20.5: no Novig line at 20.5" with 17.5 in use). The clicked leg's line in the note now reads like an auto-filled one: `PTS o11.5: -103 (mid 50.8%, 50.0–51.5, 1.5¢ wide)`, plus "mid is rough" for a wide book. Also checked by hand on a PTS 17.5 (−113) × AST 5.5 (−129), r −0.016 screen: all four combos match an independent `sgp.py` computation (+237 / +394 / +327 / +275), sum to 100%, and O/O + O/U equals the PTS Over.

### NBA dashboard: OUT players hidden, ESPN injury status on the rest
The page loads ESPN's league injury report (`site.api.espn.com/.../nba/injuries`, called from the browser like the scoreboard; keyed by the athlete id in each entry's player-card link, the same id as the data file). Status follows ESPN's player page: its label is `details.fantasyStatus` (GTD / OUT / OFS), which is the current one; a player ruled out of last night's game keeps `status: "Out"` but shows GTD for the next game, so `status` is only a fallback. **OUT, OFS (out for the season) and suspended players are always hidden**, in both Playing today and All players; a muted "N OUT hidden" note says how many. Everyone else on the report gets ESPN's dot and label next to the name (yellow GTD), with ESPN's note and estimated return on hover. If the report can't load, nobody is hidden.

Verified in headless Chromium with the live report (served from a curl copy: this container's proxy 403s browser requests to ESPN, the same reason the scoreboard fails here): 91 entries, 6 OUT hidden from today's slate and 51 from all players with none of them in the table, GTD rows badged (Jordan Poole: yellow GTD, as on ESPN); no page errors, no horizontal overflow at 390 px.

### NBA dashboard: SGP pricer beside the tiles
The SGP pricer moved into the prop builder's chart row: on a wide screen (about 1550px and up) it fills the empty space right of the quadrant tiles; narrower, it wraps under the chart at full width as before. The player panel is now pinned to the visible width on every screen, not only phones: the table is ~1780px wide, so on a laptop the panel (and anything on its right, like the pricer) ran off the edge. `--vw` (page width without the scrollbar) is set from JS on load and resize.

Verified in headless Chromium at 1880 / 1500 / 1300 / 1000 / 390 px: the pricer sits beside the tiles at 1880 and below the chart otherwise, the panel's right edge stays inside the viewport at every width, no horizontal page scroll, no page errors; Fetch FV and the per-combo SGP odds still work.

### NBA dashboard: SGP odds per combo
The pricer's single Payout box is gone: each of the four combo rows (O/O, U/U, O/U, U/O) has its own **SGP odds** input and EV, since a book prices each combo separately (e.g. PTS·REB O/O, PTS·AST O/U and U/O, PTS·3PM O/O). Prices take decimal (`4.14`, `4.14x`) or American (`+314`). Typing updates only that row's EV, so the box keeps focus. A new line or stat clears the prices, like it clears the leg fair odds. SGP odds and EV sit right after Fair odds so they're on screen on a phone.

Verified in headless Chromium: four different prices on Avdija PTS 22.5 × REB 6.5 gave EVs matching an independent computation (+9.8 / −5.2 / −8.6 / −6.5%), focus stayed in the input, a line change cleared them; no page errors, no horizontal overflow at 390 px.

### NBA dashboard: "Fetch FV" pulls the pricer's fair odds from Novig
The SGP pricer gets a **Fetch FV** button. It pulls Novig's open pregame NBA props straight from the browser (public catalog, CORS open, one pull cached for a minute across players) and fills each leg's Over fair odds with the exchange mid at the builder's line, same rule as `novig.py`: books wider than 4¢ are not used. When a line is missing, one-sided or too wide, the note under the inputs says so and lists Novig's lines as chips; a chip moves the line there and fills its fair odds. Wide books (over 4¢) are chips too, dashed and dimmed with their spread, since one is sometimes the only line near the slip's (Avdija PTS 14.5, 4.5¢); Fetch FV itself never fills from one. Game total / team / opp score legs say Novig doesn't list them.

Verified in headless Chromium against the live slate: Avdija PTS 9.5 (no Novig line) showed chips 19.5 / 22.5 / 23.5 / 24.5, REB o6.5 filled −112; the 22.5 chip set the line and −109 and priced Over/Over at +211, the same as `price.py`. No new page errors; no horizontal overflow at 390 px.

### nba-sgp-fv: pull leg fair values from Novig
`price.py` legs can now say `odds novig` (or just `novig`) instead of typing prices: `"pts over 22.5 novig"`. New `.claude/skills/nba-sgp-fv/novig.py` reads Novig's official public catalog (`GET https://api.novig.com/v3/public/catalog/markets`, no key, open pregame NBA POINTS / REBOUNDS / ASSISTS / THREE_POINTERS_MADE), one call per run. The fair value is the exchange mid: Over bid and Over ask (= 1 − Under bid), averaged; no vig to strip, and pregame markets charge no taker fee. Books wider than 4¢ (`--novig-spread`) are never priced from: the leg shifts from the nearest tight line through the existing `from` model, and the note says which line and spread it used. `novig.py "<player>" [stat] [line]` prints the ladder (bid, ask, mid, American both sides, spread, volume) for checking by hand. Novig's app shows asks, not fair values (Avdija O/U 14.5 91% / 15% = 106%); the API matched the app's ladder (lowest points line 14.5). Parlay multipliers still can't be pulled (the API prices parlays only via RFQ for registered market makers).

Verified live on the 10-29 slate: Avdija PTS O22.5 + REB O6.5 both priced at the line (0.5¢ and 1.5¢ wide); Sabonis PTS O16.5 (8¢ wide) fell back to 17.5 and shifted; three-leg Novig combo runs. The SKILL.md check (Lillard, hand odds) still gives +229 / 15.5% / $692.03 / 1.38u.

## 2026-10-27 session

### NBA tab: box stats + prop builder use all three seasons
The prop builder and the left box-stat columns now use every pulled season (2025 + 2026 + 2027, i.e. the last two seasons plus this one), not just the last two, with the same recency weights (0.15 / 0.35 / 0.50). Tatum goes from 19 games to 91. `recent_games` / `recent_seasons` now cover all three seasons; the scatter colors 2027 orange, 2026 blue, 2025 grey. JSON regenerated (17.7 MB raw, ~1.5 MB gzipped).

### NBA tab: game total, team score and opponent score vs REB
For SGPs like game Under + player REB Over. The game logs already carry the final score, so no extra requests.

- **`scripts/nba_fetch_correlations.py`** — every game gets `tot` (both teams, incl. OT), `tm` (his team) and `op` (opponent). New per-player `tot_reb` / `tm_reb` / `op_reb` (pooled, unweighted + recency-weighted, same shape as `pts_reb`), `tot_mean` / `tm_mean` / `op_mean`, and the same three r values per season. Games without a score are skipped for these only.
- **`public/nba.html`** — TOT·REB, TM·REB and OPP·REB r columns (sortable, also in the Sort menu and the per-season table). The prop builder's 1st stat can be Points, Game total, Team score or Opp score; the 2nd stat gains Points. Tooltips show the final score.
- `public/data/nba_correlations.json` regenerated (586 players).

### NBA tab: box stats + prop builder blend last season and this season, weighted
Three games into 2026-27, the left box-stat columns (G, Min, Pts, Reb, Ast, 3PM) and the prop builder were running on each player's latest season alone, so SGA showed **3** games. Both now blend last season and this season (the two newest seasons in the data: 2026 + 2027 in ESPN's naming), each game weighted by its season with the same per-game recency weights as the pooled r (0.35 / 0.50, so a 2027 game counts 1.4× a 2026 game). Early in the season last year carries the sample (SGA: 68 + 3 games, this season 6% of the weight), and the tilt moves to this season as games pile up. The r columns are unchanged (all three seasons pooled, 0.15 / 0.35 / 0.50).

- **`scripts/nba_fetch_correlations.py`** — `latest_games` → **`recent_games`**: the date-ordered game log for the last two seasons, each game tagged `s` (season). The payload gains `recent_seasons` (`[2026, 2027]`). Nothing else in the JSON changes.
- **`public/nba.html`** — box stats are weighted means over `recent_games` (no games in either season → "—", which the default Min mpg 20 hides); default prop lines follow the blended means; quadrant tiles show weighted hit rates (counts stay raw games), with fair odds from the weighted rate. The scatter draws last season in slate under this season in orange (a slate ring around an orange dot = both seasons landed on that score), with a legend and a subtitle giving games per season, the weight ratio and this season's current share. Text in the expanded row now wraps: it inherited the table's `nowrap`, and the longer subtitle ran off-screen.
- `public/data/nba_correlations.json` regenerated (592 players, same 50,973 game rows as the 10-26 file; 27,271 recent-season game rows, 7.8 MB raw / ~0.56 MB gzipped as served).

Verified: SGA's blended row (G 71, 33.4 min, 30.9 pts, 4.3 reb, 6.4 ast, 1.7 3PM) and all four tiles for PTS 30.5 × REB 3.5 and × AST 5.5 match an independent Python computation from the JSON. For every player, the latest-season games inside `recent_games` are identical to the previous `latest_games`, and every other per-player field is unchanged apart from the day's `playing_today` snapshot. In headless Chromium the page loads with no page errors, the desktop layout has no horizontal overflow, and at phone width the open builder scrolls no wider than before (1080 px vs 1213 px).

## 2026-10-20 session

### WNBA correlations tab → NBA
The WNBA tab is now **NBA**, same data and page: per-player PTS·REB / PTS·AST / PTS·3PM correlations (pooled, recency-weighted, Kish effective-N p-values), per-season history and the this-season prop builder. `scripts/wnba_fetch_correlations.py` → `scripts/nba_fetch_correlations.py` (ESPN `nba` endpoints; seasons default to 2025/2026/2027 with weights 0.15/0.35/0.50 — ESPN names a season by the year it ends, so 2027 = 2026-27). NBA gamelogs order columns differently (`MIN, FG, FG%, 3PT, …, REB, AST, …, PTS`), so the script now reads stat positions from each payload's `labels` instead of hard-coded indices. `public/wnba.html` → `public/nba.html`, data `public/data/nba_correlations.json` (WNBA JSON removed). In `index.html` the sport button reads NBA and deep-links as `?sport=nbacorr` (`?sport=nba` stays reserved for the hidden +EV Finder). The daily refresh workflow runs the NBA script instead of WNBA.

## 2026-09-16 session

### `DK_PROXY` sticky sessions + the cookie mint rides the proxy: one exit for the cookie and the POST
The 09-15 probe left one fact standing: from a datacenter IP, `calculateBets` 403s with a *validated* cookie, and the only lever is a different exit. The plan is a residential/mobile proxy through the existing `DK_PROXY` hook — but as wired, that could never have priced: `_mint_cookies_with_browser()` launched Chromium through the ambient `HTTPS_PROXY`, not `DK_PROXY`, so with both set the cookie was minted on one IP and POSTed from another (Akamai binds `_abck` to the minting IP). And server.js spawns a fresh `dk_api.py` per request, so with a *rotating* pool every subprocess would draw a new exit — and re-mint (~30-50s) each time, since the mint cache was in-process.

- **`dk_api.py` — sticky sessions.** `DK_PROXY` may carry a `{session}` placeholder where the provider's sticky token goes (Bright Data `-session-{session}`, Oxylabs `-sessid-{session}`, Decodo `-session-{session}`, IPRoyal `_session-{session}`; table in `LOCAL_RUN.md`). It resolves to **one** 8-hex id per host, kept in `DK_STATE_DIR` (owner-only file; default under the system temp dir), reused by every subprocess, re-drawn after `DK_PROXY_SESSION_TTL` (600s, inside every provider's sticky window) or when the proxy host changes, and pinnable with `DK_PROXY_SESSION`. With no writable state dir it falls back to a per-host deterministic id (never rotates, still one exit). curl_cffi sessions and the browser mint both read the *resolved* URL. Credentials never reach a diag or a log — `_proxy_host()` is the only printable form.
- **`dk_api.py` — the mint goes through `DK_PROXY`** (credentials split into Playwright's `username`/`password` — Chromium rejects them inline), falling back to `HTTPS_PROXY` only when no `DK_PROXY` is set. Minted cookies are cached in `DK_STATE_DIR` for `DK_COOKIE_BROWSER_TTL`, **keyed to the exit** (`host|session`), so the per-request subprocesses share one mint and a new session id invalidates the old jar.
- **`dk_api.py` — mint engines.** `DK_COOKIE_BROWSER_ENGINE` = `auto` (patchright if installed, else playwright) / `patchright` / `playwright` / `uc` (SeleniumBase undetected-chromedriver; `DK_COOKIE_BROWSER_HEADLESS=0` + `xvfb-run` on a server). Headless Chromium's `HeadlessChrome/…` UA — which DK's edge denies outright — is rewritten to `Chrome/…` with platform and version left truthful. The mint now nudges the page (mouse/scroll: the sensor posts after input events, not a bare load) and, if `_abck` hasn't validated halfway through `DK_COOKIE_BROWSER_WAIT` (30s), clicks through to `DK_COOKIE_BROWSER_PATH` (MLB league page) and keeps polling. Driver missing/crashing degrades to the warmup path as before, and says why.
- **Diag.** `sgp_price_diag` gains `proxy {host, sticky, session}` (host only) and `mint {engine, source: fresh|disk|unavailable|failed:<Type>|empty, abck, error}`. The soccer status line and the MLB empty state now distinguish "blocked *through* DK_PROXY" — sticky → the exit is scored too, try another pool/session; not pinned → the cookie and the POST left from different IPs, add `{session}` — from the plain "set a proxy" case.
- **`scripts/probe_dk_price.py`** — prints `DK_PROXY` host + stickiness (never the credentials; the old version echoed the raw URL), the mint engine, and a new **`--mint-only`** mode that mints and compares the browser's egress IP with curl_cffi's without touching `calculateBets` — the two must match or the cookie is bound to the wrong address. The 403-with-validated-cookie verdict now says which proxy variable to change.
- **`LOCAL_RUN.md`** — "Residential / mobile proxy": the three conditions (sticky; mobile > residential; cookie minted on the same exit), provider URL formats, the engine table, and a mint-only → real-probe recipe. `TESTING.md` lists the new smoke.

Verified: new `scripts/smoke_dk_proxy_mint.py` (54 checks: session id reuse across a module reload, TTL/host-change re-draw, pin, no credential leaks, browser proxy kwarg, DK_PROXY-over-HTTPS_PROXY, engine selection, and a mint through a fake driver — proxy at launch, UA rewrite, second-page hop, disk cache reuse without a launch, exit-change re-mint, failure → None with the message in the diag); the breaker, TLS-rotation and soccer smokes still pass; frontend scripts parse. Live from this container (homepage loads only, no wager calls): patchright headless and SeleniumBase UC headed under Xvfb both load the sportsbook and cache a jar (14 and 20 cookies) with `_abck` **unvalidated** — the same result as the 09-15 plain-Playwright mint, which is the expected shape for a scored IP and the reason the exit, not the engine, is the variable. `probe_dk_price.py --mint-only` from here also caught a mismatch the old probe couldn't see: this container's egress is a NAT *pool* — the browser left from `.135`, curl_cffi from `.136` — so even a cookie that had validated here would have been presented from the wrong IP; the same trap a rotating proxy sets. The proxy path itself can't be exercised from here (egress is 443-only, provider ports aren't reachable) — run `probe_dk_price.py --mint-only` from Railway or a laptop with a real `DK_PROXY`.

Also for the record: open PR #89 (July) proposed the same shape — mint through `DK_PROXY`, sticky session — on a base that predates the `DK_PROXY` hook and the mint in `main`; this entry supersedes it.

## 2026-09-15 session

### `scripts/probe_dk_price.py`: a one-command yes/no for "can this VPN / proxy price DK SGPs?"
Trying to pull an MLB pitcher SGP from a cloud container reproduced the known shape exactly — `games` and `markets` fine (full 15-game slate, 265 pitcher props on LAD@CIN), every `calculateBets` POST `403 Access Denied` on every state host, `abck=unvalidated`. That combination is ambiguous by construction: an unvalidated cookie 403s on *any* IP, so the bare failure says nothing about whether a VPN would help, and the next question was "how do we test one?".

- **`scripts/probe_dk_price.py`** — runs one real 2-leg cross-stat pitcher SGP (K Over + ER Under on the first SGP-eligible starter, or a named one: `probe_dk_price.py Yamamoto`) through the same curl_cffi session as the app, so `DK_PROXY`, the TLS profile and the cookie sources all apply, and prints the egress IP as DK sees it, the cookie source actually used, the `_abck` state and a verdict: **PASS** (priced, or the endpoint answered with a combinability rejection), **FAIL (403, cookie validated)** — the IP is scored, only the egress can change it — or **FAIL (403, _abck unvalidated)** — not a verdict on the IP yet, with the paste-a-cookie-on-the-same-VPN steps. Exit 0 / 2 / 1.
- **`LOCAL_RUN.md`** — "Testing whether a VPN / proxy can price DK SGPs": the four-step recipe (VPN → bare probe → mint a validated cookie in a normal browser *on the same egress* → `DK_COOKIES=… probe`) and a verdict table.

Findings from this container, for the record: curl_cffi with the `chrome` profile gets `200` on the sportsbook HTML while the wager POST 403s; headless Chromium via Playwright is denied at the homepage outright with the default UA, and with a normal UA loads the page (13 cookies) but `_abck` never leaves `-1` — so `DK_COOKIE_BROWSER` cannot mint from a flagged IP and the probe now says so when that fallback happens. The container also only has direct egress on 443, so a residential `DK_PROXY` used *from here* has to listen on 443; a home machine on a VPN has no such limit.

### `scripts/dk_live_feed.py`: DK's live game-state socket, straight from the source
DK's event/live pages don't scrape scores — they hold a JSON-RPC 2.0 websocket to `wss://sportsbook-ws-us-<state>.draftkings.com/websocket` (the `SportsbookLeague` class in `@draftkings/dk-data-layer`), one `subscribe` per query (`entity: events`, `queryParams: {query: "$filter=leagueId eq '84240'", initialData, projection: "sportsbook", locale}`), then a stream of `update` messages with `add/change/remove` of events, markets and selections. It is the public sports-data socket, not the Akamai-gated wager endpoint: no cookie, no residential IP, no 403 from a cloud container.

- **`scripts/dk_live_feed.py`** — subscribes to a league (default MLB) or one `--event`, reconnects with backoff, and prints one JSON row per live-state change. Verified at first pitch on LAD@CIN: for MLB `eventStatus` stays null and the state rides on **`eventScore`** — `metadata {atBat, balls, strikes, outs, bases:"100", *CurrentBatter ids}`, per-inning `gamePartScores`, `mainScore` — which the script folds into a compact `state {inning, half, outs, balls, strikes, bases, score, batter}` per row (observed pitch-by-pitch, ~1 row per pitch). `--markets` adds `queryParams.includeMarkets` so the event's markets stream too, each with `statistics.live[] = {type:"MarketStat", prefix:"Current", value}` — the running per-prop stat (observed: `Rhett Lowder Strikeouts Thrown O/U → Current 1`). `--raw` dumps every message.

Also checked and ruled out for MLB: **Simplebet** (DK-owned play-by-play; a Phoenix socket at `api.simplebet.io/play-by-play` reachable with the public `api_key` in DK's page config — `get_matches` lists NFL and CFB only, no MLB) and **Sportradar** (the match-tracker widget; its `licensing` response is an encrypted blob the widget decrypts client-side — a licensed feed, left alone).

## 2026-09-03 session

### DK soccer lines: scraping works again on egress paths that reset the "chrome" TLS profile
Symptom: the soccer sweep — and every other DK call — died after ~30s with `curl: (35) Recv failure: Connection reset by peer`, even though DK itself was reachable: the games feed answered 200 the moment a different fingerprint was used. The root cause was in our retry layer, not at DK. `_IMPERSONATES` leads with the newest `chrome` profile (deliberately — Akamai 503s the pinned versions on some IPs), some intermediaries reset that ClientHello at the transport layer before any HTTP happens, and `_get_with_retry_inner` / `_post_with_retry` / `_pin_get` only rotated the fingerprint on a 403 *status*. A reset arrives as an *exception*, so every attempt re-sent on the same dead profile and the scrape could never reach the profiles that work.

- **`dk_api.py`** — a profile fault (curl 35/55/56, `ImpersonateError`) now **retires** that fingerprint for the process (`_dead_profiles`) and rotates immediately, without charging the attempt — so the sweep's per-league `attempts=2` still reaches a live profile. Retired profiles are skipped by every later rotation (403-driven ones and wrap-around included); if every profile dies the set clears so we cycle rather than deadlock. Timeouts, DNS and refused stay transient (same profile, normal backoff). Each session is tagged with its profile so a worker thread retires the one *it* failed on, not whichever is current when it reports back. The homepage cookie warmup retires a reset profile too, so the first market GET doesn't rediscover it. `_IMPERSONATES` order is unchanged — the Akamai rationale still holds and runtime retirement makes it safe on any network — and `DK_IMPERSONATE` still pins the list outright.
- **Diag** — `sgp_price_diag` now also carries `tls_profile` (what the shared session speaks) and `dead_profiles` (what this process gave up on), so an empty +EV state can be told apart from a cookie problem without shell access.

Verified: new `scripts/smoke_dk_tls_rotation.py` (fault classifier, no-attempt-cost retirement, wrap-around skipping, timeout-is-transient, all-dead termination, thread-race no-op, POST/Pinnacle/warmup parity, diag); the existing EPL + sweep smokes still pass; and live with the **default** config (no env pin) the previously failing EPL games call returns the full slate, with a multi-league sweep rendering the Pinnacle fair board and resolving DK legs. Also confirmed live in passing: all 13 league ids in the registry still resolve to the right DK competitions (SGP-tagged games in every one), the per-event market feed still parses every soccer kind, and Pinnacle's combo groups (BTTS×Total, BTTS×Winner, Winner×Total, Odd/Even×Total, HT/FT) all devig with 20/20 club names matching across books.

### calculateBets circuit breaker: a blocked IP fails fast and says so
With the transport fixed, real DK SGP prices came back (verified live: `BTTS Yes + Over 2.5` on Ipswich @ Liverpool priced at `−135`). But on a *flagged* IP every pricing POST 403s even with a validated cookie, and the sweep prices ~30 combos × 4 retries behind a 95s deadline — so it spent the whole budget re-POSTing into the block and then labelled the rows **`deadline`**, which reads as "slow, try again" when the truth is "this IP can't price, set `DK_PROXY`". Measured before: 27 of 29 calls 403, 103s elapsed, 87 rows marked `deadline`.

- **`dk_api.py`** — a breaker trips after `DK_PRICE_BREAKER_403S` (default 12, `0` disables) **consecutive** pricing 403s, after which `_price_combo` returns without a POST and `_post_with_retry` abandons its remaining attempts. Crucially **any served response clears the streak**, so an IP that is merely rate-limited — a couple through, then a burst of 403s — keeps pricing instead of being written off; that distinction is what stops the breaker from costing real prices. `_price_event_combos` skips building its thread pool when already tripped, and the sweep stops fetching further games' markets once it's clear nothing can price. Rows whose legs resolved but which DK refused to price now report **`pricing_blocked`** rather than `no_match` (a leg-matching failure) or `deadline` (a timing failure) — only `pricing_blocked` is the one a proxy fixes. Diag gains `breaker_tripped` + `skipped_blocked`.
- **Frontend** (`worldcupEvTab.js`) — the status line now distinguishes *partial* pricing (some combos priced, then 403s cut it short → amber, names the unpriced count) from a *hard* block, and notes that the scrape stopped early rather than grinding through every combo. Previously "priced 2 combo(s)" next to 116 rows implied the other 114 simply hadn't matched.

Verified: new `scripts/smoke_dk_price_breaker.py` (20 checks incl. the streak-reset case, non-pricing hosts not gated, breaker disabled via env, and an end-to-end hard-blocked sweep that keeps every Pinnacle fair line and reports `pricing_blocked`); all existing guards still pass.

### Run it locally: auto-detected Python interpreter + `LOCAL_RUN.md`
Running the app on a home machine sidesteps both DK obstacles at once — a residential IP isn't carrying the datacenter penalty, and the `_abck` cookie is presented from the same IP that earned it (pasting a browser cookie into a server in another state is itself a signal Akamai looks for). The soccer tab needs no local data files; it fetches Pinnacle and DK live per scrape.

- **`server.js`** — the Python helpers were spawned as a hard-coded `python3`. On Windows the launcher is normally `python`, and a bare `python3` can hit the Microsoft Store stub, which surfaced only as an opaque `dk_api.py exited with code 9009`. The interpreter is now resolved once at boot — `PYTHON` env wins, else platform-appropriate candidates (`python`,`python3`,`py` on Windows; `python3`,`python` elsewhere), probed with `--version` and requiring `status === 0` so the Store stub is rejected rather than selected — and logged on startup. Both spawn sites (`dkCall`, the NBA correlations parser) use it.
- **`LOCAL_RUN.md`** — setup, per-platform pip/interpreter gotchas, the cookie walkthrough, a status-line table, the env-var reference, and the no-auth security note.

Verified end-to-end on a real local boot (`npm ci && npm start`): interpreter resolved and logged, `/api/soccer/leagues` and `/api/soccer/scrape-all` both spawn correctly, and the no-cookie sweep now returns in **22s instead of 103s** with all 87 rows carrying Pinnacle fair lines and reporting `pricing_blocked` (8 pricing calls, 21 skipped by the breaker, vs 29 calls before).

**Unchanged, and worth restating:** `calculateBets` still sits behind Akamai's *validated* `_abck` gate — from a datacenter egress it 403s with `abck=unvalidated`, exactly as documented in the 2026-08 entries. So without a cookie the sweep shows Pinnacle fair lines with DK legs resolved but no combined DK SGP price; paste `DK_COOKIES` (soccer tab → DK cookie box) and real pricing layers in. Nothing in this change touches that gate.

## 2026-08-24 session

### Soccer: one-button "Scrape SGPs" sweep across all major leagues
Replaced the pick-a-league / load-slate / pick-a-game flow with a single **SCRAPE SGPS** button that sweeps every major soccer league at once and lists all combo SGPs (BTTS×Total, BTTS×Winner, Winner×Total, Odd/Even×Total, HT/FT) DK-vs-Pinnacle in one EV-ranked table. No league or game picking; World Cup / league selector / match dropdown / DK-league-id box all removed.

- **`dk_api.py`** — league registry expanded to the major leagues (EPL, La Liga, Serie A, Bundesliga, Ligue 1, UCL, Eredivisie, Primeira, Championship, MLS, Liga MX, Brasileirão, Saudi PL) with DK + Pinnacle ids (per-league env overrides `DK_LEAGUE_ID_<KEY>` / `PIN_LEAGUE_ID_<KEY>`; sweep set via `SOCCER_LEAGUES_SWEEP`). New `find_sgps_soccer_all()`: Phase 1 pull Pinnacle games per league (concurrent, upcoming within `window_hours`, capped at `max_games`), Phase 2 devig each game's combo specials into fair lines, Phase 3 best-effort DK match + real 2-leg SGP pricing under a shared deadline. The per-event match+price body was factored into `_price_event_combos()` shared with `find_sgps_worldcup`.
- **DK-block resilience** — DK games are fetched per league with a short retry budget; the first Akamai 403 with no prior success sets `dk_blocked` and skips DK for the rest, so a flagged IP fails fast and the **Pinnacle fair board still renders for every game** (DK column just stays empty). DK-bound GETs now also carry the `DK_COOKIES` jar (some IPs 403 the market GETs too, not just pricing). New `DK_IMPERSONATE` env pins the curl_cffi TLS profile list when an egress path rejects the newest "chrome" fingerprint.
- **`server.js`** — `POST /api/soccer/scrape-all` (cached 2 min; busted when the DK cookie changes).
- **Frontend** — the soccer tab is now one SCRAPE SGPS button + a flat table (Game/Market/Selection/PIN/FAIR/DK SGP/EV%/Kelly), combo-family filter chips, SGP-ONLY, DK-PRICED-ONLY (off by default), ≤+1000, plus the existing DK-cookie box and pricing status line.

Verified: `scripts/smoke_soccer_sweep.py` (aggregation, EV ranking, DK-up/down, dk_blocked degradation) and a live 3-league sweep (58 combos across 5 families, full Pinnacle fair board, graceful DK statuses). Existing MLB + EPL smokes still pass.

### Optional DK proxy (`DK_PROXY`) for IP-blocked deployments
When DK's Akamai edge scores a deployment's datacenter IP and 403s even with a valid cookie (observed on Railway — the market GETs 403 too, not just pricing), set `DK_PROXY` to a residential/rotating proxy URL (`http://user:pass@host:port`) and all DK/Pinnacle curl_cffi traffic routes through it. Empty (default) = direct, no behavior change. Plumbed through initial session creation and `_rotate_session` via a `_new_session()` helper; verified routing end-to-end.

## 2026-08-22 session

### Soccer SGP +EV: multi-league support (EPL added), DK vs Pinnacle
The soccer tab (previously World Cup–only) now works for any soccer league via a **league picker**. Added **English Premier League** — DK eventGroup **40253**, Pinnacle league **1980** — verified live against today's slate.

The whole soccer engine (DK combo grammar + Pinnacle devig) was already league-agnostic; only the league IDs and club naming differed. Changes:
- **`dk_api.py`** — new `SOCCER_LEAGUES` registry (`worldcup`, `epl`; env-overridable ids) + `_soccer_league()` resolver. `get_games_soccer` / `pinnacle_wc_games` / `find_sgps_worldcup` accept a `league` key. New `soccer-leagues` CLI command returns the registry. Added `_SOCCER_CLUB_ALIASES` so DK short forms match Pinnacle long forms (Man City↔Manchester City, Wolves↔Wolverhampton, Spurs↔Tottenham, …) — without it, e.g. Bournemouth @ Manchester City failed to match between books.
- **HT/FT prebuilt fix** — DK's EPL "Half Time / Full Time" selections leave `label` null and put the paired result ("Nottingham Forest/Leeds") only in the bet-slip line; the World Cup format put it in the label. `get_markets` now carries `betslipLine` on each prop and the `ht_ft` matcher falls back to it, so EPL HT/FT combos match DK's posted price **with no `calculateBets` call** (cookie-free).
- **`server.js`** — `/api/pinnacle/worldcup-games` takes `?league=<key>`/`?leagueId=<id>` and league-keys its cache; new `/api/soccer/leagues` serves the registry; `find-sgps-worldcup` cache key includes the league.
- **Frontend** — league `<select>` in the soccer tab (populated from `/api/soccer/leagues`), passed to both the Pinnacle slate pull and the DK scan. Tab relabeled World Cup → Soccer.

Verified offline via `scripts/smoke_soccer_epl.py` (+ trimmed fixture): registry resolution, club aliases, BTTS/Total leg resolution, and cookie-free HT/FT prebuilt matching against Pinnacle candidates.

**Caveat — the combined DK price for BTTS + Over 2.5:** unlike the World Cup, DK does **not** prebuild "BTTS & Total" / "Result & Total" combos for EPL (only HT/FT). Those combos' legs resolve fine, but the correlated combined DK price comes from `calculateBets`, which is behind the same Akamai validated-cookie gate as MLB pricing — so from a datacenter IP it needs `DK_COOKIES`. Without it, EPL shows Pinnacle fair lines + DK's prebuilt HT/FT combos + individual leg prices; with it, the full BTTS+O2.5 SGP is priced and compared.

### Soccer: SGP-only mode (default on) — real SGPs only, no prebuilt combos
For a DK SGP promo, only an *actual Same Game Parlay* qualifies — DK's prebuilt straight combo markets (BTTS & Total, HT/FT listed as one market) don't count even though they represent the same joint outcome. Added an **`sgp_only`** flag to `find_sgps_worldcup` (and an **SGP ONLY** toggle in the soccer tab, default on): when set, a combo counts as matched only if it priced as a real 2-leg SGP via `calculateBets`; the prebuilt-combo fallback is suppressed and such rows report why. Toggling it re-scans DK (it changes the server response, not just a client filter).

Consequence: in SGP-only mode the soccer tab needs DK's SGP pricing reachable — i.e. `DK_COOKIES` set (the same no-VPN path as MLB) — or it returns no priced combos. Turn SGP ONLY off to fall back to DK's prebuilt combos (useful for reference / World Cup knockout slates), but those won't satisfy an SGP promo.

### DK cookie set from the website + SGP pricing status line
Two additions so the DK SGP cookie can be managed without a Railway redeploy:
- **Status line** (soccer tab): reads the `sgp_price_diag` the scan already returns and shows, in plain English, whether DK SGP pricing is live (green: N combos priced), blocked (red: Akamai 403 + `_abck` missing/unvalidated → set/refresh the cookie), IP-flagged (amber: 403 despite a validated cookie → residential proxy needed), or leg-incompatible (info).
- **Paste-in cookie** (soccer tab): a collapsible "DK cookie" box. Paste `document.cookie` from draftkings.com, Save → `POST /api/dk/cookies`. The server holds it **in memory only** (never logged, never written to disk, never echoed back) and injects it into the `dk_api.py` pricing subprocess env, overriding the `DK_COOKIES` env var for that call. Saving busts the DK scan cache and re-prices loaded games; the box summary shows current cookie health (`validated` / `unvalidated` / not set) via `GET /api/dk/cookies`, and CLEAR (`DELETE /api/dk/cookies`) reverts to the env var. Re-paste after a container restart or when the cookie expires (a few hours). Verified end-to-end locally: POST/GET/DELETE behavior, `_abck` state parsing, and that an injected cookie reaches dk_api as `cookie_source=env, _abck=validated`.

Note: the app has no auth (same as all its routes), so only expose the deployment to people you'd trust with your DK session.


### DK API migration: games + markets restored after DK retired the nav/controldata endpoints
DK prices stopped resolving because DraftKings retired two of the three endpoints the tool depended on. The old games feed (`.../sportscontent/navigation/dkusnj/v1/nav/leagues/{id}`) and the per-subcategory market feed (`.../sportscontent/controldata/event/eventSubcategory/v1/markets`) now return **404**. The per-event SGP feed (`.../sportscontent/parlays/v1/sgp/events/{id}`) still serves **200**.

Fix (`dk_api.py`):
- **Games** now come from the sportscontent leagues route `.../sportscontent/<site>/v1/leagues/{id}` (`DK_LEAGUES`; `DK_SITE` env, default `dkusnj`). Event ids/start times moved fields (`eventId`→`id`, `startDate`→`startEventDate`); parsing accepts both via `_ev_id`/`_ev_start`. Bonus: MLB games now expose each starter's name (`homeStarter`/`awayStarter`) from participant metadata. All five game functions (MLB, NBA, tennis, World Cup) were on the dead endpoint and are repointed.
- **Markets** now come entirely from the still-live SGP feed, which embeds every SGP-eligible market's selections + odds inline. `get_markets()` filters that single response by subcategory in memory instead of fanning out ~100 parallel per-subcategory GETs to the retired controldata endpoint. One request per event is also far friendlier to Akamai's rate limiter. The `props` output shape is byte-for-byte unchanged, so leg-matching (`_match_leg_to_dk`), `find_sgps`, and the frontend are untouched. Dead `_fetch_subcategory` + `DK_MARKETS` removed.
- Verified offline against a live-captured feed fixture: `get_markets(pitcher_only=True)` returns both starters' complete Over/Under legs (K, ER, Hits Allowed, Outs, Walks) with valid `calculateBets` selection ids and decimal odds; milestone (X-or-Fewer) legs parse their thresholds; `_match_leg_to_dk` resolves all sample OCR legs to selection ids.

**Still pending, unchanged by this fix:** the combined correlated SGP price comes from `calculateBets`, which sits behind Akamai Bot Manager and requires a *validated* `_abck` cookie. From a datacenter IP that POST still 403s (documented at length in the 2026-07 entries below). The no-VPN path is the existing `DK_COOKIES` env — paste a fresh validated cookie string from a logged-out browser in a legal state — after which pricing resumes on top of the now-working market data. Per-leg DK prices themselves need no cookie and work again immediately.

## 2026-07-06 session

### MLB +EV finder: FV-only fallback when DK prices can't be pulled ("screenshot mode")
When every DK SGP price fails — calculateBets 403 storm, DK games endpoint down, or a network error — the pitcher +EV finder no longer dead-ends at a diagnostic empty state. It now computes the **fair value of each SGP straight from the uploaded screenshot**: per-leg `avg_fv` (already OCR'd) → implied probabilities → the same pairwise-Fréchet correlation correction the priced path uses (`evComputeCombo` with `dkDecimal=null`), rendered as FV-only cards **sorted by FV odds low → high** (biggest favorites first). Cards show FV CORR, FV INDEP, binary-phi R, per-leg/combined historical hit rates, and the blend-transparency line; EV%, Kelly, and DK-price columns are omitted because there is no DK price to beat — the FV is presented as the price to beat. Works in both 2-leg and 3-leg modes (3-leg cards add the shrunk empirical MODEL joint when the triplet exists in the aggregates), and re-resolves live on GLOBAL/BLENDED/PLAYER toggles.

Combo enumeration happens client-side since DK can't be asked: cross-stat combos are always legal (mirrors what `find_sgps` enumerates and DK accepts), same-stat combos only when they appear verbatim in `combo_spec.json` — which admits the Over-K-style ladders and rejects contradictory Over/Under of the same leg. The whitelist ships to the client via a new `GET /api/combo-spec` endpoint; if that fetch fails, same-stat ladders are conservatively dropped while all cross-stat combos still render. The fallback only engages when DK priced **zero** combos — if DK priced some and render filters hid them, the filters remain the message. Pure helpers (enumeration, legality, low→high sort) live in `public/utils/fvFallback.js` (UMD, Node-testable); guarded by `scripts/smoke_fv_fallback.js` (fixture = the 07/06 NYY@TB Schlittler/Jax sheet).

### WNBA prop builder: this-season two-stat scatter per player
Clicking a player on the WNBA page now opens a prop builder above the per-season history: set a PTS line and a second-stat line (REB by default; AST/3PM selectable) and get a scatter of **every game this season only** (one dot per game, dots grow when multiple games land on the same score), the two lines drawn in red, and four tiles showing how often each over/under combo hit (count, %, and the fair American odds that hit rate implies — TacoBot-style). Over = strictly greater; games landing exactly on an integer line count as pushes and are excluded (noted when present). Line inputs redraw just the chart, so typing keeps focus; per-player settings survive re-renders. Data side: `scripts/wnba_fetch_correlations.py` now emits `latest_games` per player — the full date-ordered current-season game log (date, opponent, home/away, W/L, min/pts/reb/ast/3pm) taken from the same ESPN gamelog payload — and `public/data/wnba_correlations.json` was regenerated (195 players through 2026-07-05, ~1.1 MB).

## 2026-07-05 session (later)

### calculateBets 403 root cause: unvalidated Akamai `_abck` + validated-cookie provider
Rounds 1–2 (retries, browser headers, homepage warmup, host override) didn't stop the 403 storm because they targeted the wrong layer. Reproduced end-to-end: market GETs on `sportsbook-nash` return 200 and legs match fine, but every `calculateBets` POST to `gaming-us-*` returns an **Akamai edge 403** ("AkamaiGHost / Access Denied") — instantly, on the first attempt, identically across all six state hosts. Root cause: the homepage warmup collects an **unvalidated** `_abck` cookie (its 2nd `~`-field is `-1`). Akamai Bot Manager only flips `_abck` to *validated* after its in-page sensor JS POSTs telemetry back — which curl_cffi can't run. The market GETs don't enforce validation (so they work); the wager POST does (so it 403s). No header/cookie/host/fingerprint permutation fixes this from a plain HTTP client.

Added a validated-cookie provider for the pricing POST (`dk_api.py`), tried highest-priority first:
1. `DK_COOKIES` env — a raw `name=value; name=value` string pasted from a logged-out browser (must include a validated `_abck`). Immediate stopgap; refresh when it expires.
2. `DK_COOKIE_BROWSER=1` — mint cookies with a headless browser that runs the sensor JS, cached with `DK_COOKIE_BROWSER_TTL` (default 600s) and re-minted when stale. Durable, but requires Playwright + a Chromium build in the image (point `DK_CHROMIUM_PATH` at the binary if needed); off by default and lazy-imported, so it's a no-op unless enabled.
3. homepage warmup (legacy) — unchanged, kept as the last-ditch fallback.

Injected cookies are `.draftkings.com`-scoped so they ride to the gaming-us host and survive `_rotate_session()`. The `_abck` validation state and the cookie source are now recorded on `sgp_price_diag`, and the +EV empty state reads them: on a 403 with an unvalidated `_abck` it now says the block is Akamai bot protection fixable via `DK_COOKIES`/`DK_COOKIE_BROWSER`, instead of the misleading "try again in a few minutes."

> Note: from a datacenter IP, even a validated `_abck` may not be enough if DK is also scoring the egress IP — if `DK_COOKIES` with a fresh validated cookie still 403s in prod, the next lever is a residential/rotating proxy for the pricing POST.

### calculateBets Akamai hardening (round 2 — prod diag showed HTTP 403 ×57)
The retry fix alone wasn't enough: prod diagnostics showed all 57 pricing POSTs 403-ing while market GETs (different host) worked. The pricing POST looked exactly like a bot to Akamai: no Origin/Referer, no `.draftkings.com` cookies (market traffic lives on `sportsbook-nash`, cookies are domain-scoped), and every fingerprint rotation discarded whatever cookies existed. Now: (1) calculateBets POSTs send browser headers (`Origin`/`Referer: sportsbook.draftkings.com`, Accept, Accept-Language); (2) a one-time best-effort GET of the sportsbook homepage collects Akamai clearance cookies into the shared jar before the first pricing call; (3) `_rotate_session()` carries the cookie jar into the new session; (4) `DK_PRICE_HOST` env var switches the state pricing host (e.g. `gaming-us-ny.draftkings.com`) from Railway without a code change — the NJ host being blocked doesn't mean the others are.

### MLB SGP pricing fix: calculateBets retries + diagnosable empty state
The +EV Finder showed "No SGPs could be priced" with legs matched fine — the 2026-07-04 calculateBets outage pattern. Root cause candidate: every DK **GET** goes through `_get_with_retry` (fingerprint rotation, cool-off, backoff), but the pricing **POSTs** in `_price_combo`/`get_price` were single bare `session.post()` calls — first Akamai 403 killed every price call while market fetches recovered by rotating. New `_post_with_retry` gives POSTs the same survival kit (retries only 403/429/5xx; 422/400 pass through so incompatible-leg semantics are unchanged; exhaustion returns the last response so `_PRICE_DIAG` status tallies still work). `find_sgps` (MLB) now returns `sgp_price_diag` like the World Cup path, and the frontend empty state renders the actual failure mode ("calculateBets rejected all 20 attempts (HTTP 403 ×18…)") instead of the generic guess list.

### Claude model bump
OCR/vision extraction endpoints (`server.js` ×4) moved `claude-opus-4-7` → `claude-opus-4-8` (same API surface, better vision/knowledge-work). The leg-normalization call already uses `claude-haiku-4-5-20251001`, which is the newest Haiku.

### WNBA correlations refreshed + daily auto-refresh workflow
`public/data/wnba_correlations.json` regenerated via `scripts/wnba_fetch_correlations.py` (was stale since 2026-06-22; now 195 players through 2026-07-04). New `.github/workflows/refresh-data.yml` runs daily at 11:00 UTC (after West Coast games go final) and on manual dispatch: ESPN pitcher fetch → `build_pitcher_data.py` (supplement merge + dedupe) → `build_aggregates.py` → WNBA correlations, then auto-commits `espn-2026-pitcher-supplement.json` + `public/data/*.json` only if something changed. Dedupe lives in the build script, so scheduled re-runs can never double-count a start.

### 2026 pitcher data refreshed through July 4 via ESPN (no double counting)
The 2026 xlsx feed ended 2026-05-15. New `scripts/fetch_espn_2026_pitchers.py` pulls every completed regular-season game from ESPN's public site API for a date window (default 2026-05-16 .. today) and writes starting-pitcher lines to `espn-2026-pitcher-supplement.json` in the same schema as `pitchers_YYYY.json`. `build_pitcher_data.py` merges the supplement into `pitchers_2026.json`, deduping by (pitcher name, date) with the xlsx winning on conflict, so re-running either script never double-counts a start. `pitchers_2026.json`: 1,337 → **2,663 starts** (2026-03-25 .. 2026-07-04); all per-year and pooled aggregates rebuilt.

**Validation.** On xlsx-covered dates (5/14–5/15) the ESPN extraction matched the feed 52/52 rows exactly on every shared field (IP, H, ER, BB, K, HR, W/L, QS, hand, venue, team names — ESPN names are accent-stripped to the feed's spelling, e.g. "Jesus Luzardo").

**ESPN traps encoded in the fetcher.** The boxscore `starter` flag marks anyone who *started the game*, including position players who mopped up blowouts (catcher Carson Kelly, SS Miguel Rojas) and sometimes random relievers; and the pitching list can mis-sort a position-player pitcher above the real starter (RF Carlos Cortes listed first in 401815762 — play-by-play shows Jeffrey Springs started). The starter is therefore the first entry in the pitching group whose `position` is an actual pitcher; openers (RP) genuinely start and are kept, matching the xlsx `STARTING PITCHER == YES` semantics.

**Field coverage.** `bf` / `gb` / `fb` aren't in ESPN box scores → null (nothing downstream reads them; correlations use only K/ER/BB/H-allowed/IP→outs). `pid` and throwing hand are reused from existing rows by name; new call-ups get the ESPN athlete id and the core-API `throws` hand. `qs` derived (outs ≥ 18 and ER ≤ 3), W/L from the `pitchingDecision` note, `gid` is `espn-<eventId>`.

## 2026-07-04 session

### World Cup combos: prebuilt fallback + knockout-slate fixes ("no match" everywhere)
Every combo market (Winner/Total, HT/FT, BTTS/Winner, BTTS/Total) showed `no match` on knockout-round matches. Three stacked causes, verified against the live Canada vs Morocco event (34339353):
1. **DK's `calculateBets` endpoint is failing for every request** (MLB pairs too, so it's not soccer-specific) — every combo whose SGP legs resolved died with `sgp_price_unavailable`.
2. **Knockout slates drop the SGP leg markets**: no regular-time `Both Teams to Score` (only the "Including Extra Time" variant, a different proposition) and no 1st-half Moneyline — so BTTS/Winner, BTTS/Total and HT/FT legs can't even be built.
3. The 2026-06 change made combos **hand-built SGPs only, no prebuilt fallback** — so when 1+2 hit, everything reported unmatched even though DK posts prebuilt `Half Time / Full Time` (9 sels) and `Moneyline / Both Teams to Score` (6 sels) on the same event.

**Fix (dk_api.py).** `find_sgps_worldcup` is SGP-first as before, but now falls back to the prebuilt combo market when a leg can't resolve or pricing fails (`via: "prebuilt"`, so the UI's SGP badge still only marks real tickets). Replayed against the live event dump: 55/97 → **72/97** matched with pricing down (HT/FT 9/9, BTTS/Winner 6/6 restored), 82/97 once `calculateBets` recovers (Winner/Total + Odd-Even/Total upgrade to `via: "sgp"`). Remaining misses are genuine DK absences on knockout slates (no regular-time BTTS or team-total-goals markets, unlisted lines/bands).

**Also fixed.**
- `_soccer_straight_kind`: alternate spread lines (±1.5, ±2.5) live under a subcat literally named `Spread`, not `Asian Handicap` — both now classify, restoring the alt-line spread rows.
- `_price_combo` now tallies outcomes (HTTP status counts, incompatible, no-bet, exceptions) into `_PRICE_DIAG`; `find_sgps_worldcup` returns the snapshot as `sgp_price_diag` so a pricing outage is diagnosable from the API response.
- `get_price` returns `{"error": "calculateBets HTTP <status>", "status", "body"}` instead of raising, and `dkCall` (server.js) surfaces the JSON error dk_api.py prints on exit 1 instead of the opaque `dk_api.py exited with code 1` — `/api/dk/price` now reports the real failure mode.

## 2026-06-11 session

### World Cup SGP +EV tab
New top-level sport (`WORLD CUP` in the `.sport-bar`) for soccer same-game-parlay combo markets at the FIFA World Cup. Unlike tennis/NBA there is **no correlation model**: Pinnacle prices each joint outcome directly, so the fair probability is a straight multiplicative devig of each combo market group (every group is a mutually exclusive, exhaustive partition).

**Markets.** `Both Teams To Score/Total Goals`, `Both Teams To Score/Winner`, `Winner/Total Goals` (the mains), plus `Half-Time/Full-Time` and `Odd/Even / Total Goals` as bonus combos. Correct-score / exact-total-style markets are ignored by design.

**Inputs (two paths, one client code path).**
- *Live pull (primary)* — `LOAD SLATE` hits Pinnacle's guest API (`guest.api.arcadia.pinnacle.com`, static guest key, via the same curl_cffi Chrome-TLS session that talks to DK) and lists all World Cup matches; picking one fetches its special markets live. League 2686, override via `PINNACLE_WC_LEAGUE_ID`.
- *PDF upload (fallback)* — print the Pinnacle match page to PDF and drop it on the tab. `POST /api/extract-worldcup-pdf` (multer + `pdf-parse`, new dep) extracts the text layer; `pinnacleSoccer.js` tokenizes it (American-odds tokens terminate selection names, icon-font PUA glyphs stripped) into the same `{home, away, kickoff, markets}` shape.

**DK side.** No SGP pricing engine needed — DK lists these combos as straight markets. `find_sgps_worldcup` (dk_api.py) resolves the league (env `DK_WORLDCUP_LEAGUE_ID`, else scrapes slug `world-cup-2026`; live id 209533), matches the event by team names either orientation, scans soccer subcats, and maps each candidate to a DK selection using the verified label grammar: `"Mexico Win and Over 2.5"`, `"Tie with Goals"` / `"Win to Zero"` (BTTS yes/no), `"Mexico/Tie"` (HT/FT). Two traps encoded: DK's `Both Teams to Score / Over 2.5 Goals` "No" is the *complement* of (Yes & Over), not Pinnacle's "No & Over", so only the Yes cell maps; and `Half Time / Full Time / Over/Under 2.5` shares HT/FT labels and must not shadow plain HT/FT. The response includes `available_markets` for renaming debuggability.

**Output.** Table ranked by `EV% = fair_prob × dk_decimal − 1`, with Pinnacle price, no-vig FV, fair %, DK price, and full-Kelly %. Filters: min-EV slider, per-market toggles, matched-only. Endpoints: `/api/pinnacle/worldcup-games`, `/api/pinnacle/worldcup-match/:id`, `/api/dk/find-sgps-worldcup`, `/api/dk/worldcup-games`, `/api/dk/worldcup-resolve-league`.


## 2026-05-26 session

### Tennis SGP +EV tab (French Open M)
New top-level sport (`TENNIS` next to MLB / NBA in the `.sport-bar`) targeting 1st-set-total × dog-game-handicap SGPs at the men's grand slam. Sport-wide correlations are hardcoded priors:

| 1st Set Total Over | r vs dog Game Handicap |
| --- | --- |
| 8.5  | 0.20 |
| 9.5  | 0.27 |
| 10.5 | 0.30 |
| 12.5 | 0.34 |

**Inputs.** Two FV-sheet uploads (one screenshot per market). OCR (`/api/extract-tennis`) auto-normalizes both layouts we've seen — the older `name / book_odds / fv` schema and the newer `bet_name / odds / avg_fv / tournament` schema — to a single `{game, market, bet_name, book_odds, fv, devig_odds, tournament}` row. Rows accumulate across uploads and merge by `game` key into SGP candidates. Favorite-side spread rows (`-X.5`) are dropped; only the dog side feeds the correlation.

**Fair-price source toggle.**
- `FV` (default) — uses the sheet's signed `fv` integer for each leg.
- `DK NO-VIG` — no-vigs DK's own two-sided `book_odds` pair (e.g. `-150/+100` → fair `-120`) for each leg.

Joint prob via `sgpMath.jointFrechet(pa, pb, r)`, same function the pitcher + teammate + NBA pipelines use. EV vs DK SGP price + Kelly + `evAttribution` rendered on each card.

**DK linkage.** `dk_api.py:get_games_tennis()` pulls events from `DK_TENNIS_LEAGUE_ID` (env-configurable; defaults to a placeholder for French Open M — set it explicitly to the live league ID). `find_sgps_tennis()` resolves each candidate to one event by player-name match, scans markets with the new `tennis_only=True` subcat filter, matches Set-1 Over/Under and per-player full-match Game Handicap legs by line + name, then prices each unique pair via `_price_combo` with the existing 110s soft deadline + Akamai-safe retry budget. Response cached server-side for 10 minutes per candidate-set fingerprint (mirrors the NBA pricing cache).

**Files.** `dk_api.py` (+ tennis league ID, get_games_tennis, find_sgps_tennis, tennis subcat filter), `server.js` (+ `/api/extract-tennis`, `/api/dk/find-sgps-tennis`, `/api/dk/tennis-games`, OCR prompt + parser), `public/index.html` (+ sport-btn, nav, header, page, sport switcher), `public/utils/tennisEvTab.js` (new tab module — upload merge, fair-mode toggle, scan, render).

## 2026-04-24 session

### AI Insights: structured context, r_DK attribution, correlation-gap-first prompt
2-leg cards now compute `r_DK` (inverting `jointFrechet` on the DK SGP price with our FV legs) and an EV attribution split (`evFromLegsPct` + `evFromCorrPct`). New `DK R` column on the card shows the gap directly. `sgpInsightPrompt.js` rewritten to hand the model a structured context object (FV legs, empirical hits J/N, P(A)·P(B), P(B|A), r_ours, r_DK, r_gap, attribution split) and enforce a correlation-gap-default thesis (pitcher leg markets are near-efficient, so for EV > ~8% the edge must live in the r_ours vs r_DK gap), correct-math (P(B|A) vs P(B) not vs P(A)·P(B); near-zero r_ours is not "no correlation edge" when r_gap is large), specific-risk, and honest-score rules. `sgpMath.js` gained `inverseJointFrechet` and `evAttribution` (unit-tested roundtrip + clamp).

## 2026-04-17 session

### 571e187 — Collapse duplicate `(pitcher, leg)` rows and canonicalize SGP leg ordering
Added a second-pass dedup in `server.js:normalizeRows` that collapses duplicate `(pitcher, leg)` entries coming out of OCR. Canonical row picked by `(books_count desc, L desc)` — no averaging. OCR prompt now requests `books_count` from column 12 so the collapse has a signal to rank on. In `dk_api.py`, combo index pairs are swapped after `combinations()` so the leg with the alphabetically earlier stat category (BB < ER < H < OUTS < SO) always comes first. Fixes the 4× duplicate Wacha cards observed when FV sheet or OCR emits multiple rows for the same leg.

### 8b11254 — Lower blend threshold to 5
`BLEND_MIN_STARTS` lowered from 10 to 5. The `n/(n+50)` shrinkage already self-degrades player influence at low samples (9% at n=5, 17% at n=10). Threshold of 10 was double-counting the small-sample penalty and disproportionately caught veterans with thin recent seasons (injury years, swing roles, late callups). Threshold of 5 keeps a sanity floor while letting the shrinkage math work on its own.

### 53633f1 — Pass 2: `n_eff` shrinkage + blended-mode UI + float-precision cleanup
`resolveR()` is now the single source of truth for correlation reads — uses `n_starts_eff` (year-weighted) for the shrinkage threshold and blend weights instead of raw `n_starts`, and exposes `{r, source, wPlayer, wGlobal, n, rPlayer, rGlobal}` so EV card labels, pitcher-page tooltips, and raw_corr displays reconstruct from the same data. Blended mode shrinks both the binary `r` and the raw-stat `r_margin` on the pitcher page. `avg_r` for 3-leg combos is the simple mean of the three shrunk pair r's. EV label reads source not mode, so low-sample blend fallbacks render as `(blended → global)`. Float precision cleaned up in `_blendCombosGeneric`: percentage fields rounded to 1 decimal, display-only correlation variants (`r_avg`, `r12a/13a/23a`, `avg_ra`) rounded to 4. Primary correlation fields left un-rounded (they feed math). `_warnMissingPair` and `_blendCombosGeneric`'s gap warning both gated behind the frontend `DEBUG` flag.

### 6d8574e — Pass 1: year-weighted blending for pitcher + global data
Replaced the 25 MB inline `var D = {…}` with a loader that fetches `public/data/aggregates_YYYY.json` for all four years and builds an equivalent-shape `D` object at page load. Dynamic weights key off each pitcher's own 2026 starts via `getDynamicWeights`. Globals blend via static `YEAR_WEIGHTS = {2023:0.15, 2024:0.20, 2025:0.30, 2026:0.35}`. `normalizeWeights` pins 2026 at its dynamic-table value so renormalization over missing years can't inflate it past its prescribed share. Badge and stats-row now render from runtime totals. Pitcher page shows `STARTS · EFF N`.

### e398835 — Per-year correlation aggregator + gzip middleware
Added `build_aggregates.py` reading `public/data/pitchers_YYYY.json` and emitting `public/data/aggregates_YYYY.json` — same shape as the legacy inline `D` (`global_2`, `global_3`, `pitchers` with `combos_2/combos_3/avg_*/raw_corr`) plus `global_raw_corr` for shrinkage-toward-global. IP converted via baseball rules (`5.2 IP → 17 outs`). Null-only combo rows dropped. `server.js` gained `compression` middleware so the 22 MB/year files ship at ~1.8 MB gzipped.

### 063e0fc, 20a2000 — Raw pitcher JSON builder
`build_pitcher_data.py` converts the four xlsx season feeds (2023–2026) to slim `public/data/pitchers_YYYY.json` + `manifest.json`. Idempotent — drop a refreshed 2026 xlsx and re-run.
