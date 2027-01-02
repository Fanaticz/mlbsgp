# Settings

Every environment variable and feature switch, with its default. Grep this file for the name; a group's heading is only
a rough guide, since one bullet often covers several books. A new or changed setting is written here.

Feature switches are environment variables. With one unset, its feature is off and the rest works:

Never print, log or commit a key's value.

## Keys, passcodes and books on or off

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

## Novig

Its quote budget and Auto-scan's passes are in the `NOVIG_READ_KEY_ID` bullet above, its time boxes under "How much each book asks a pass".

- `NOVIG_STREAM_CONNS` (4; 1 to 8): the websocket connections Novig's feed holds (12-20). Novig's cap on watched markets
  is a connection's (8,192 at the base tier, read from `/v3/limits`), so four watch four times as many; one file, the readers
  unchanged. A further one that Novig will not open, or counts against the same cap, is given up and said in the log.
- `NOVIG_QTY_UNIT` (0.01): Novig's `qty` is in cents of payout; every read of it is made contracts (`depth.novig_qty`, 12-17). 1 reads it as contracts, as before.
- `NOVIG_VOID=0`: Novig's slips with a two-way 1H ML (college, the NBA Team board's game lines, the NFL's prop + 1H
  moneyline) are priced given no tied half again. On unless 0: a tied half voids the leg and the slip pays at the leg's
  fair market value, counted in the fair (`scan.void_fold`, `tie_half`, `nfl_tie_half`, the row's `void`). `NOVIG_PUSH_FMV` (unset: the leg's own fair chance) pins the value a tied half's leg settles at, e.g. 0.5.
- NHL teammates on Novig alone (12-22, `rules.py`, not environment variables): `nhl_new_line` 1, two forwards on one F1 or F2 tonight are asked whatever their past together
  (a pair new to its line has `nhl_new_cut`, 0.03, off its r and says "new line"); `nhl_zero` 1, 0 points + 0 points too (`builds.nhl_mate_pair`, `scan.nhl_mate_candidates`).
- `NHL_LINE3=0` turns off Novig's three-leg NHL slips: the three forwards of one line tonight, each a leg at 1+ (all three
  1+ points; each one's goal with the other two's points; `scan.nhl_line3_candidates`, 12-17). `NHL_LINE3_LINES` (f1,f2):
  the lines built; `NHL_LINE3_MAX_FAIR` (700): the longest fair value; `NHL_LINE3_FIX` (0.96): the cut on the three r's joint.
- `NOVIG_LIVE_QUIET_S` (300; 0: never): a connection of 50 markets or more with no change for this long is asked if one was missed,
  and opened again if so, its books out meanwhile.
- `NOVIG_EMPTY_MIN` (50; 0: off): an empty answer counts as "not read" where Novig had this many markets of that kind on games
  still to start in the last 20 minutes.

## Kalshi and Polymarket

`KALSHI_ASK_USD`, `KALSHI_POOL_UNTIL`, `POLY_COMBO_CAP` and `POLY_API_REBATE` are with their keys, above.

- `POLY_LIVE_QUIET_S` (300; 0: never): a connection of 50 markets or more with no book for this long is opened again.
- The Kalshi and Polymarket live feeds start with those books' keys. `KALSHI_LIVE=0` / `POLY_LIVE=0` turn them off,
  `BOOK_LIVE=0` stops the scanners reading them. The feeds also save the market lists they read (`book_lists.py`); the scanners and Fetch PM read those
  in place of REST while under `BOOK_LIST_MAX_AGE_S` (300) old. `BOOK_LIST=0` turns that off. `px_list.py` does the same for ProphetX (its lists every `PX_LIST_REFRESH_S`, 60) with
  the ProphetX keys; `PX_LIST=0` turns it off. It also keeps ProphetX's live books for the fairs (`px_live.py`, 12-24): `PX_LIVE=0` turns those alone off;
  `PX_LIVE_CHANNELS` (300) is the channels a socket, `PX_LIVE_UNREAD_S` (300) how long a book no list has named still counts, `PX_WS_URL` a check's stand-in. `LEG_REFRESH_S` (60) is how often every leg is priced again;
  `LEG_REFRESH=0` turns that off. `LEG_STALE_S` (1200): a ↻ reads a slip's legs again, not price only, where a leg
  has had no live read (no tight book) for this long. While the Novig feed is live, legs are also priced again as soon as a run is
  done, at most every `LEG_FAST_S` (5) seconds; `LEG_FAST=0` turns that off.
- `BOOKS_CACHE_S` (300): how long a Fetch PM keeps Kalshi's and Polymarket's lists of markets; 0 reads them every ask.

## ProphetX

Its keys are with Polymarket's, its lists (`PX_LIST`, `PX_LIST_REFRESH_S`) with the live feeds, its time boxes and quote pace just below.

## How much each book asks a pass

- How much each book asks a pass (12-8; `rules.BUDGETS`, each an environment variable of the same name): no board
  has a count of slips; every slip is ranked one way (`book_util.rank_slips`) and asked until the book's budget is spent.
  `NFL_LONGEST` (1): 0 leaves a player's longest-reception slips off every NFL board.
  `NOVIG_NFL_PASS_MIN` (25), `NOVIG_NHL_PASS_MIN` (15): Novig's NFL and NHL pass time boxes (its other boards ask everything). `NOVIG_REST_EV` (5) / `NOVIG_REST_EVERY` (3) / `NOVIG_REST_MOVE` (0.5): on a Novig Auto-scan pass a slip last priced
  at -5% EV or worse is asked one pass in three, and at once when a leg's fair value has moved half a point of chance since it was last asked
  (`book_util.novig_rests`, 12-22; `NOVIG_REST_EVERY=0` turns it off; its row stays on the board; a Fetch and a searched game's Rescan ask everything). `KALSHI_NEW_A_DAY` (700) and
  `KALSHI_NEW_A_PASS` (1,000): Kalshi's new combos a key in any 24 hours and in one pass (known combos are re-asked
  free; `KALSHI_WEEK_CAP` 5,000 in 7 days, less 300 on an Auto-scan pass). `KALSHI_REST_EV` (5) / `KALSHI_REST_EVERY` (3): on an Auto-scan pass of
  Kalshi's NBA boards a slip last priced at -5% EV or worse is asked one pass in three (`book_util.rested`, 12-16; 0 turns it off). `POLY_PASS_MIN` (15): a Polymarket pass's
  time box; its new combos are paced at what is left of `POLY_COMBO_CAP` over the days to Monday. `PX_NBA_PASS_MIN` (10),
  `PX_NFL_PASS_MIN` (15), `PX_NHL_PASS_MIN` (5): ProphetX's time boxes. `PX_QUOTE_GAP_S` (0.25): the least time between two ProphetX quote asks, all workers; a 429 doubles it (to 6 s) and answers ease it back; it and a 429's hold carry to the next pass (`px_quote_pace.json`). `PX_GIVE_UP_S` (240): a ProphetX pass stops after this long with nothing but 429s. `NV_SCAN_MAX_MIN` (150): a pass is killed after this.
- `KALSHI_RESHARE` (`sport:time`, ISO; `nba:2026-12-25T18:22:36Z`): that sport's games given to a Kalshi key before the time are shared out
  in turn once more, then stay (`scan_kalshi.reshare`). Set it to nothing to turn it off.

## Fair values

The live feeds and the one-minute leg refresh (`LEG_REFRESH_S`, `LEG_STALE_S`, `LEG_FAST_S`) are under Kalshi and Polymarket; `NOVIG_VOID` is under Novig.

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
- `PROP_NEAR_SPREAD` (0.08): a prop's book wider than the 5c rule and within this counts beside a tight book that is
  deep (Novig's, or an exchange's of 500 or more), at its own weight, size over width; never by itself, and not beside
  thin books alone (`scan.two_books`; Max, 12-20: "Maybe for play props, increase it?"). 0: only the tight books, as before.
- `LINE_CURVE=0` turns off the NBA alt total curve: a thin rung of a game total or team total weighed against the game's
  main line moved along a normal curve (`novig.curve_mark`, `book_util.curve_book`; Max, 12-15: "Curve from the main line").
- `BOOK_FV=0` takes the sportsbooks' price out of a college game line's fair value (on unless 0; `BOOK_PRICES=0` does too).
  The server writes `book_lines.json` once a minute: a college line a slip is on, by its Novig outcome, Pinnacle's and FanDuel's
  no-vig price where either has it, else three books' average. `BOOK_FV_MAX_AGE_MIN` (90): how old the books' read may be,
  `BOOK_FV_NEAR_MIN` (30) inside 3 hours of the start. Not counted beside a deep exchange book, or 0.15 from the exchanges' fair.
- `FV_TREND=0` turns off the fair value's trend on a slip's page (on unless 0). `FV_TREND_STEP_S` (300): how often every leg's fair is kept;
  `FV_TREND_LEG_PTS` (1.5): the points of chance a leg must move in 30 minutes to say so; `FV_TREND_SLIP_PCT` (2): how far, in percent, a slip's chance must be off an hour ago's.

## Studies and records (nothing prices off them)

- `DEPTH_STUDY=0` turns off the depth study's record (12-19; on unless 0, and only with a database): each leg's fair with
  its counted books at the top, $250, $500 and $1,000 (`leg_refresh.study`, `depth.STUDY`), kept in `depth_study`
  (`server.js nvDepthStudy`, `scanDb.depthStudy`) every `DEPTH_STUDY_STEP_S` (1800; 5 minutes in the last hour) it
  changed, in the `DEPTH_STUDY_AHEAD_H` (24) hours before the start, for `DEPTH_STUDY_DAYS` (14). Nothing prices off it.
- `BOOK_STUDY=0` turns off the book study's record (12-21; on unless 0, only with a database and `BOOK_PRICES`): each leg's own
  side at our fair beside the sportsbooks' no-vig price on its line (`server.js nvBookStudy`, `scanDb.bookStudy`, the
  `book_study` table), every `BOOK_STUDY_STEP_S` (1800; 5 minutes in the last hour) it changed, in the `BOOK_STUDY_AHEAD_H` (24)
  hours before the start, for `BOOK_STUDY_DAYS` (30). `GET /api/book-study` (the read key too) sets it against each leg's close. Nothing prices off it.
- `NHL_LINES_KEEP=0` stops keeping each new version of a team's Daily Faceoff lines (`nhl_tonight.keep`,
  `nhl_lines/history.jsonl` in the state directory; 12-18). Daily Faceoff keeps no past lines; this is the record.
  `NHL_LINE_STUDY=0` stops the `[nhl-lines]` log (`nhlLineStudy.js`); `NHL_LINE_STUDY_DAYS` (30).

- `DATA_ALLOW_SHRINK=1` (the daily GitHub job only, its `allow_shrink` box): a data file that lost over 5% is written all the same.

## Pikkit and the other books' prices

- `PIKKIT_*` tune the Pikkit sync. It runs on My bets' refresh button; `PIKKIT_SYNC_MIN` makes it run by itself too.
- `COMBO_IDS_HOURS`: how long `combo_ids.py` listens to Kalshi's and Polymarket's price requests (the Bettors page), from its first start; it then ends for good. 720 (30 days) on Railway since 12-31. Unset, off.
  `COMBO_IDS_BIG_BET` (1000): an ID's bets are kept from its first single bet of so many dollars. `COMBO_IDS_MB` (100) is where each book's file stops keeping bets; `COMBO_IDS_DAYS` (3) the days a settled bet is kept before it is one line of totals (0: only when short of room); `COMBO_IDS_SHARDS` (4; 2 until 12-31) the connections Kalshi's requests are split across, each read by a process of its own.
  `COMBO_ASKS_MB` (150; a third of it for Polymarket): past it the oldest of the big bettors' price requests are deleted (`combo_asks_<book>.db`).
- `BETTOR_FV=0` turns off the Bettors page's FV, score, Big bets, Same legs and alerts (`bettorViews.js`, every minute while `COMBO_IDS_HOURS` is set). `BETTOR_PUSH_HOUR` (8): the most alerts on bettors a phone gets in an hour (anybody's big bet). A followed bettor's bet of $1,000 or more, and a followed one's cash-out of a parlay we hold, go past it and past `PUSH_MAX_HOUR`. `BETTOR_BIG_ALERT` (10000): anybody's bet of so many dollars is told to the phones; 0 for none.
- `LAG_WATCH=0` turns off `lagWatch.js`, which says in the log what the server was doing when it was held.
  `BETTOR_FV_FIRST_MS` (100000): how long after a start the first read is.
  `LIVE_ODDS=0` turns off Kalshi's live prices in My bets' projections (`live_odds.py`: one public read every 15 seconds at most, only while
  somebody has My bets open and a bet is live); every leg is then projected off the stats.
  `WHALE_LIVE_FV=0` turns off the live FV on Big bets (`liveFair.js`: one public read of Kalshi every 8 seconds at most, only while somebody has the list open).
- `PARLAY_URL`: the parlay tracker's address (`parlay-tracker/tracker.ts`), for the Parlays tab and its phone alerts. Unset, the tab says so and nothing runs.
  `PARLAY_FV_S` (120): how often their legs are priced for FV and EV% (each minute while somebody has the tab open); `PARLAY_FV=0` turns that off.
  `POLY_COMBOS=0` leaves Polymarket's parlays off the tab (they need Polymarket's keys); `POLY_COMBOS_S` (20) is how often their trades are read, `POLY_COMBOS_PAGE_S` (2.5) and
  `POLY_COMBOS_LOOK_S` (0.2) the seconds between its reads of trades and of legs, `POLY_COMBOS_BACKFILL_H` (1) the hours it reads back at its first start.
  `PARLAY_PUSH=0` stops the alerts; `PARLAY_PUSH_HOUR` (4) is the most of them a phone gets in an hour. What counts as an alert, and what is logged, is
  set on the tracker itself (`ALERT_BUYS_1H` 1500, `ALERT_USD_1H` 25000, `ALERT_ONE_BUY` 15000, `LOG_BUYS` 100, `LOG_USD` 2500).
- `BESTBOOK_KEY` (12-24): the sportsbooks' prices come from BestBook's API in Pikkit's place, for the NBA, NFL, NHL, college basketball
  and football (`bestBook.js`, `bestBookWorker.js`, `server.js NV_BB`): the line under a leg, the play rating, the book study and a
  college game line's fair. Pikkit is then asked for soccer's goals alone, and still brings the bets. Unset: Pikkit's reads, as before.
  `BESTBOOK_POLL_S` (60): how often the games are read (one more than 8 hours off, every 5 minutes); `BESTBOOK_SHOW_MIN` (30): how old a
  read is still shown; `BESTBOOK_QUIET_MIN` (120): a book that has changed no price on any game read of a league for this long is left out;
  `BESTBOOK_URL`: another address (the check's stand-in).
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

## Alerts

- `PUSH=0` turns phone alerts off. `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` are the push keys (unset, a pair is made and kept
  in the state directory: it must be a volume, or phones switch on again after a redeploy). `PUSH_BATCH_S` (30),
  `PUSH_MAX_HOUR` (12), `PUSH_MIN_EV` (10, a new phone's bar), `PUSH_BET_SHARE` (0.9: a slip with that share of its QK $
  already bet, or flagged, is not pushed), `PUSH_DRY_RUN=1` (to the log only).
- `DISCORD_WEBHOOK_URL` is where the alerts post; `ALERTS_ENABLED`, `ALERTS_AUTO`, `ALERTS_DRY_RUN`, `ALERT_SPORTS`,
  `ALERT_MIN_EV` tune them (`novigAlerts.js`).

## Bets, stakes and what the pages show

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
- `COMPARE_MAX_AGE_H` (1; 3 until 12-10): Compare and the book tabs do not show a price older than this many hours.

## Server, database and connections

- `DATABASE_URL` turns on Postgres. `QUOTES_KEEP_DAYS` (2) is how long the `quotes` table keeps a quote (0 keeps all). `PAPER_READ_KEY` (16+ chars) reads `/api/bets/history`, the Bettors page (`GET /api/bettors`, `/api/bettors/mine`),
  `/api/slips/history`, `/api/builds/stats`, `/api/calibration`, `/api/book-study`, `/api/depth-study`, `/api/side-study`, `/api/nba/live-fv` (12-17, for the wide scan) and `/api/nba/novig-slips` (12-17, for the promo finder) with no passcode, and nothing else.
- `TRI_WORKERS` (2; 1 to 4): the worker threads that work out the three-leg slips' joints before a board is read
  (`legFairWorker.js`). 0: none, a read works them out itself (the numbers are the same, the server waits on them).
- `KEEPALIVE=0` makes the Python clients open a new connection for every request (`keepalive.py`).
  `KEEPALIVE_GZIP=0`: they ask the books for plain answers again (on unless 0: every REST answer is asked gzipped and unpacked, 12-17, for Railway's egress).
  `NV_WARM=0` stops the owner's Bet keeping a spare Python ready.
- `INJURY_REPORT=0`: ESPN's and the NBA's injury reports are not read (no player's rows hidden as out). For the checks, which set it: they need no network.
