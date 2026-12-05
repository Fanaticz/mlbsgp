# Live books: one fair value a leg, every minute (12-5)

Max, 12-5: "Should we average all 4 books for FV? Use depth and liquidity as well", then "I think we could just do
Kalshi and Novig. Those are the 2 largest PMs", then "I guess add poly websocket", and "What if we just updated every
FV every 1 minute?".

So a leg's fair value, on every board, sport and phase, is:
**Novig's book + Kalshi's book + Polymarket's book, each one that is tight weighted by depth over width (the rule
`scan.two_books` has today for two books), then the sportsbooks (`sharp.blend`)**. ProphetX's own book no longer
prices a leg (it is only what a ProphetX slip pays). Every leg on every board is priced again every minute.

Novig's book is already live (`novig_live.py`, read by `novig.catalog`). This adds Kalshi's and Polymarket's.

## 1. The feeds: `kalshi_live.py`, `poly_live.py` (in `.claude/skills/nba-sgp-fv/`)

One process each, started by server.js (`--stream`), modelled on `novig_live.py` (reuse its `WS` class and its
file-writing pattern: written whole to a temp name, then `os.replace`). `--status` prints the status file.

Directory: `novig.live_dir()` (NOVIG_LIVE_DIR, else NBA_DATA_DIR, else /data/nba, else the temp dir).

Files, `<book>` is `kalshi` or `polymarket`:

- `<book>_live.json`, written every second (a heartbeat when nothing changed):
  ```
  {"book": "kalshi", "gen": 7, "index": "kalshi_live_index.7.json", "at": 1796500000.12, "state": "live",
   "why": null, "n": 9312,
   "m": {"<market id>": [bid, ask, size, changed_ms], ...}}
  ```
  - market id: Kalshi's ticker; Polymarket's market slug (the symbol a combo leg names).
  - bid / ask: the market's Yes bid and Yes ask in dollars, 0..1. 0.0 / 1.0 where a side is empty.
  - size: contracts (Kalshi) or shares (Polymarket) on the thinner of the best bid and best ask; null where a side
    is empty. The scanners' `size` today (scan_kalshi.kalshi_props: min of yes_bid_size_fp and yes_ask_size_fp;
    scan_polymarket.book: min of the shares at the best bid and ask).
  - Polymarket: orders under `scan_polymarket.DUST` (10) shares are not a quote, as `scan_polymarket.book` reads
    them. Kalshi: no dust rule (as the listing).
  - state: "connecting" | "live" | "down". why: the last error in plain words, or null.
  - A market that closed or started is dropped from "m".
- `<book>_live_index.<gen>.json`, written when the market list changes (new gen; older index files removed):
  ```
  {"gen": 7, "props": {"nba": {"<novig.norm(name)>": {"<stat>": {"<line>": "<market id>"}}}, "nfl": {...}, "nhl": {...}},
   "starts": {"<market id>": starts_ms}}
  ```
  - props only: the player prop markets the scanners read, by the scanners' own stat names (pts, reb, ast, tpm, pra,
    stl, blk, ... rec, yds, td, att, cmp, pyds, ptd, car, ryds, rry, ... g, ast, pts for NHL).
  - line: `str(float(line))` in the scanners' terms (the Over line: Kalshi's floor_strike, as kalshi_props reads it;
    Polymarket's `float(m["line"]) - 0.5`, as poly_props reads it). E.g. "4.5" for 5+.
  - name: `novig.norm` of the player's name as the book writes it (Kalshi: yes_sub_title before the colon;
    Polymarket: metadata.playerName).
  - Game-line markets are watched too (their ids are in "m"), but not indexed: the boards' legs carry their ids.
- `<book>_live_status.json`: `<book>_live.json` without "m" (for the Scanner page).

A reader takes `<book>_live.json` only while `at` is under 10 seconds old (`BOOK_LIVE_MAX_AGE_S`); else it reads
the book as it does today (REST). `BOOK_LIVE=0` turns the reading off.

What each feed watches: the open markets, on games not started, of every series / market type the scanners read
(NBA, NFL, NHL props; NBA, NFL, CBB, CFB game lines), listed again every minute (Kalshi, `KALSHI_LIVE_REFRESH_S` 60)
or two (Polymarket, `POLY_LIVE_REFRESH_S` 120: its listing is one call a game), new ones added, closed ones dropped.

## 2. The reader and the rule: `live_books.py` and `scan.two_books`

`live_books.py`:
- `book(src, mid)` -> `(bid, ask, size)` or None (feed off, stale, or no such market).
- `find(src, sport, name, stat, line)` -> `(mid, bid, ask, size)` or None. NHL names through `scan.NHL_ALIAS`.
- `status(src)` -> the status dict or None.

`scan.two_books(nv, kbid, kask, max_spread, kalshi_spread=None, ksize=None, who=None, kname="kalshi", sport=None, more=None)`:
- Unchanged for the old callers' arguments when no feed is up: same answer as today, to the digit.
- `kname`: which exchange (kbid, kask, ksize) is: "kalshi", "polymarket" or "prophetx". A "prophetx" book does not
  price a leg (Max, 12-5: Novig, Kalshi, Polymarket).
- `more`: extra exchange books `[(name, bid, ask, size)]`. When None, and `sport` and `who` are given, they are
  looked up in the live feeds (`live_books.find`) for every one of "kalshi", "polymarket" that isn't `kname`.
- Every exchange book is taken as Kalshi's is today: inside `kalshi_spread` (default KALSHI["spread"] 0.05), a
  thin one (size unknown or under KALSHI["size"] 500) dropped where a deeper book (or Novig's) prices the line, the
  rest averaged by `min(size, DEPTH)/DEPTH / width` with Novig's `min(qty, DEPTH)/DEPTH / width` (qty unknown: 1),
  then `sharp.blend` once. A thin book pricing the line alone is held inside Novig's bid and ask, as today.
- src: "novig", "kalshi" or "polymarket" where one book has over 0.8 of the weight, else "both".

## 3. Every minute: `leg_refresh.py` and server.js

- server.js writes `leg_watch.json` (live dir) every 60 s: the distinct legs of every non-wide board's rows whose
  game hasn't started, keyed as `legFair.js` keys them, with what's needed to price each: sport, player, stat,
  line, side, and for a game line its Novig outcome id (`L.nv` / a Novig board's `L.id`) and any Kalshi ticker /
  Polymarket slug and Yes/No side seen for it on a Kalshi or Polymarket board.
- `leg_refresh.py --once` reads it and writes `leg_fv.json` `{"at", "legs": {key: {"over"|"under"|"x": p}}}`:
  - a prop: Novig's ladder row on the line (`novig.fetch` + `novig.ladder`, which read the live feed) +
    `scan.two_books(row, ..., sport=sport, who=(player, stat, line))` with Kalshi's and Polymarket's books from the
    feeds; the Over and the Under each their own value.
  - a college game line (cbb, cfb): Novig's book on the outcome (`scan.two_way`) inside --max-spread (the rule
    every college board has now).
  - an NBA / NFL game line: the tightest of Novig's book on the outcome and the exchanges' books on it (by ticker /
    slug from the feeds), averaged with any within a cent of it (scan_kalshi.line_books' rule, for more books).
  - a leg it can't price is left out (the boards' own read stands).
- server.js runs it every 60 s while any board has rows, and puts its answers into `legFair.js`'s index as the
  newest reads (board "live"), so every served row, Compare and the Bet button use them.
- server.js starts `kalshi_live.py --stream` when KALSHI_KEY_ID and KALSHI_PRIVATE_KEY are set and
  `poly_live.py --stream` when POLYMARKET_KEY_ID and POLYMARKET_SECRET_KEY are set (`KALSHI_LIVE=0` /
  `POLY_LIVE=0` turn them off), restarts them with backoff as it does novig_live.py, and shows their status beside
  the Novig feed's on the Scanner page.
