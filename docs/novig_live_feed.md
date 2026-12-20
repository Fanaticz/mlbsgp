# Novig live feed (websocket)

Branch `claude/clever-keller-m42aed`. Not on `main`, and off until a read key is set.

Max, 12-4: "Let's use websocket. Don't you think??"

## What it does, and what it doesn't

**What it does:**
- One process (`novig_live.py`) holds Novig's websocket (`GET /v3/ws`) for the whole server.
- It keeps the best bid on each side of every watched market as Novig changes it.
- `novig.catalog()` answers from the feed when the feed covers what was asked. Leg prices are then current to the second, and no catalog request is made.
- With the feed up, a slip quoted above fair is checked against its legs as they are now (no catalog pull), whatever the age of the pass. Before, that only happened once a pass was 2 minutes old, at most every 2.5 minutes.
- The page's ↻ (requote) reads its legs off the feed too.
- **Moved first.** A pass now asks slips whose legs moved on Novig's book since their last ask before slips whose legs didn't move. Every slip is still asked once a pass; only the order changes. This applies to the Novig boards only (`scan.py`).

**What it doesn't:** make slip quotes faster. Slip quotes are still Novig's keyless parlay quote: 10 at once, then 1 a second, per IP (`novig.gate`). The websocket streams single-market books only, never parlay prices.

## The key

The websocket requires a `trading` or `trading::read` key. A read key can watch books, but can't place or cancel orders or move money. The Profile page only makes a **management** key; read keys are made with it through Novig's API.

`scripts/novig_read_key.py` does this. Run it on your own computer, once:

```
pip install cryptography
python3 novig_read_key.py --key-id <management key ID> --pem novig-api-key-<nickname>.pem
```

1. It checks the management key (`POST /v3/echo`).
2. It opens a subaccount called `scanner-feed` with no money in it, or reuses one by that name.
3. It makes a `trading::read` key on that subaccount.
4. It prints `NOVIG_READ_KEY_ID` and `NOVIG_READ_KEY` (one line of base64), and saves the PEM with mode 600.

The management key never leaves your computer. Novig only ever receives public keys. The subaccount's own trading key is generated and thrown away.

Novig's location checks apply: no VPN or proxy, not AZ, MI or NV, and the key holder's phone must have checked in with the Novig app. A data-center IP (Railway) is fine.

## Server

- With `NOVIG_READ_KEY_ID` and `NOVIG_READ_KEY` (or `NOVIG_READ_KEY_FILE`) set, `server.js` starts `novig_live.py --stream` three seconds after boot.
- If it dies, the server starts it again: after 5 s if it had been up 2 minutes, otherwise backing off up to 5 minutes.
- The private half is removed from the server's environment at boot and given to that process alone. No other script gets it, and it is never logged.
- The feed stops when the server does: it watches for its parent going away.
- The Scanner tab's Novig card shows a status line:
  - "Live prices on · 4,431 markets · NBA, NHL"
  - or "off · no Novig read key"
  - or "reconnecting / refused · why · reading Novig's catalog"

## What it watches

- Open pregame markets of `NOVIG_STREAM_LEAGUES` (default `NBA,NHL,NFL,NCAAB,NCAAF`, in that order), limited to the market types the scanners read.
- **The boards' own markets first (12-19).** `server.js` writes the legs its boards hold to `leg_watch.json` each minute. `Feed.plan` watches the markets those legs are on before anything else, in every league: a game line by its Novig outcome id, a prop by its player (`novig.norm` of Novig's name), stat and line. Why: only a watched market has its levels, so only a watched leg is walked to $1,000. On 12-19 NBA legs were all walked, NFL 30% and college none, because their groups were past the cap. An NHL skater Novig spells another way (`scan.NHL_ALIAS`, four names) is not found by name here: the feed does not load the scanner.
- Then, in the room left, a whole (league, market type) group at a time. A group watched last minute that still fits is kept before any new group is taken, leagues in order, larger first. So the set no longer changes from minute to minute as groups change size. A feed that has just started has no last minute: leagues in order, larger first, as before.
- `cover` lists only the groups watched whole. A board's market in a group that is not whole is watched by itself (`Feed.singles`; the status file's `held` is how many, `board` all of the boards' markets found, `past` the types left past the cap).
- With no `leg_watch.json`, or one that can't be read, the plan is whole groups alone, as before.
- Up to the connection's cap (`GET /v3/limits` `maxWatchedMarkets`: 8,192 at the base tier).
- **Two connections (12-20; Max: "Build the second connection now").** Novig's cap is a connection's (its throttling page: "Watched markets per connection"; 8,192 at the base tier, 16,384 at Tier 1), so the feed opens `NOVIG_STREAM_CONNS` (4; 2 on the first build) of them and plans for the cap times the connections open. Each market is on one connection (`Feed.share`: the first with room, so the boards' own markets are on the first). All write the one `novig_live.json`; readers do not know how many there are.
  - They share the one `stream` bucket (the subaccount's), so coming up after a redeploy takes about twice as long with twice the markets.
  - The first connection is the feed's own: when it ends, every one is opened again. A further one that ends is opened again at once by itself (`Feed.more`); while it is away its markets are out of the file and read from the catalog. One that will not open is tried again after 30 s, then twice as long each time, to 10 minutes.
  - If Novig refuses a further connection's first subscribe with `SUBSCRIPTION_LIMIT_EXCEEDED`, it counts the cap across the key's connections after all: the feed says so in the log and goes on with one until it is restarted.
  - The status file has `conns` (open now) and `room` (markets they can watch together). The log says "connection 2 open: N markets each, M in all".
- Today's catalog at those sizes:
  - NBA: about 2,700 used markets, all fit.
  - NHL: about 1,700, all fit.
  - NFL: about 6,400, of which the larger groups that fit are watched (receiving yards, receptions, rushing yards, …). The rest come from the catalog as before.
- Channel: `book` since 12-10 (every resting order, 16 tokens a market; each outcome's levels walked to $1,000 are kept). `NOVIG_BOOK=0`: `bbo` (best bid per outcome, the same shape as the catalog's `bid`), 8 tokens a market.
- The `stream` bucket (512 at 32 a second at the base tier, read from `/v3/limits`) is kept by the feed itself. A subscribe goes only when the bucket has room, and one that costs the whole bucket waits for a full one. Subscribes are 2,000 markets at a time, so about 4 subscribes, 16 s apart, at startup.
- The market list is re-read from the public catalog every 60 s: new markets are subscribed, gone ones dropped.
- A market Novig's websocket says it doesn't know (`MARKET_NOT_FOUND`) is left out for 10 minutes, not retried each minute.
- A missed message (a `seq` gap) is fixed with a `snapshot` of that market. Until it comes the market keeps its old bids: it is served for `GAP_SERVE_S` (5 s) and then left out of the file and its group out of `cover`, so a reader takes the catalog's for it. It is back with its snapshot.
- A new connection is `live` as soon as its market list is written, not after the last subscribe (12-19: a reconnect was `connecting` for about 6 minutes). `cover` lists a group only once every market of it is in, and the file holds only live markets, so readers get what is in so far and the catalog's for the rest. The boards' markets are subscribed first, then a group at a time.
- The stream bucket's tokens are kept across a reconnect (a new full one was made each time, and Novig answered `RATE_LIMIT_EXCEEDED`). The answer to a subscribe that came after the 40 s wait is taken, not dropped.
- Lifecycle `START`, `GOLIVE`, `CLOSE`, `GRADE` or `END` takes a market off: it's no longer open pregame.
- Pings are answered. A dropped connection reconnects: 5 s, then doubling up to 5 min. A key Novig refuses (401, 403, 451) waits 5 min between tries.

## Files

They live beside the boards (`NOVIG_LIVE_DIR`, else `NBA_DATA_DIR`). Each is written whole, then renamed into place.

- `novig_live.json`: state, cover, bids by market (with when each market last changed), and the name of the markets file. Written every second, or as a heartbeat every 2 s.
- `novig_live_markets.<gen>.json`: the watched markets as catalog items, by league. A new file is written whenever the list changes, and the last few are kept. This way a reader always gets the list its bids go with.
- `novig_live_status.json`: the first file without the bids, for the Scanner tab.
- `novig_asked_<league>.json`: when each slip was last asked (`scan.py`, for "moved first"). Entries are kept for 6 hours.

A reader uses the feed only when its state is `live` and it is under `NOVIG_LIVE_MAX_AGE_S` (10) old. Otherwise it reads the catalog, as before.

## Readers: a market at a time (12-19)

- `novig.catalog()`: the feed alone where it covers every type asked (`live_catalog`). Else the covered types off the feed and one catalog read for the rest (`live_split`), or one catalog read for all of it. Every market of a catalog read that the feed holds live gets the feed's bids and levels in place of the catalog's top (`live_over`). So a board's leg whose type is past the cap is still walked on a pass, a Rescan and the refresh.
- `novig.live_where()` and `live_some()` serve a singly watched market like any other. The NBA curve (`_live_curve`) is given only for a type watched whole: it needs a game's every rung.
- A `--live-only` leg refresh never reads the catalog: a sport with a type off the feed keeps its last read, as before.
- A row from `novig.quote` has `walked`: true only where both sides had levels. `novig.READS` counts the markets `catalog()` served walked (`feed`) and off the top (`top`). A call that served any off the top prints one line: `novig: NFL RECEPTIONS,TOUCHDOWNS: 1,480 of 1,769 markets off the catalog's top (type past the feed's cap)`. The reasons: `feed off`, `feed connecting` (or another state), `feed stale`, `type past the feed's cap`, `type not whole on the feed`, `no levels from the feed`. Nothing is printed with `NOVIG_LIVE=0`.
- The NBA curve's main line (`novig._curve_top`) is priced off each side walked, its size the contracts walked, where both outcomes have levels. Its width is still the top's.

## Settings

| Variable | Default | |
|-|-|-|
| `NOVIG_READ_KEY_ID`, `NOVIG_READ_KEY` / `NOVIG_READ_KEY_FILE` | none | The key. The PEM can be given as is, as one line of base64, or with `\n` for newlines. |
| `NOVIG_LIVE` | on | `0` turns off both the feed and the reading of it. |
| `NOVIG_STREAM_LEAGUES` | `NBA,NHL,NFL,NCAAB,NCAAF` | What it watches, in this order. |
| `NOVIG_STREAM_TYPES` | none | Extra market types to watch. |
| `NOVIG_STREAM_REFRESH_S` | 60 | How often the market list is re-read. |
| `NOVIG_STREAM_CHUNK` | 2000 | Markets per subscribe. |
| `NOVIG_STREAM_CONNS` | 4 | Websocket connections (1 to 8). Each holds the cap of watched markets. 1: one, as before 12-20. |
| `NOVIG_STREAM_CAP`, `NOVIG_STREAM_BURST`, `NOVIG_STREAM_RATE` | from `/v3/limits` | Overrides. |
| `NOVIG_LIVE_MAX_AGE_S` | 10 | How old the feed may be before readers fall back to the catalog. |

## Checks

- `python3 scripts/novig_live_check.py` (about 1 minute; a fake Novig on this machine):
  - The signer against all 30 of Novig's published test vectors.
  - The feed coming up, the cap, and the stream bucket never overdrawn.
  - `catalog()` answering from the feed with no request, and price changes within a second or two.
  - Falling back to the catalog for what isn't covered.
  - Gap repair, closes, pings, and reconnecting.
  - The unknown market not retried.
  - `moved_since` and `live_where`.
  - The asked file.
  - A wrong key refused with the reason.
  - Catalog again when the feed stops.
  - The key script against Novig's documented routes.
  - The key never in a log.
- `python3 scripts/novig_held_check.py` (seconds; no connection, a made-up catalog and `leg_watch.json`):
  - The plan: the boards' markets first, whole groups after, no flapping, `cover`, `held`, a missing or broken watch file.
  - `catalog()` a market at a time, `live_where`, `live_some`, a `--live-only` read.
  - `walked`, `novig.READS`, the one line and its reasons.
  - A gapped market out of the file after 5 s, back with its snapshot.
  - The curve's main line off the walk.
  - Live before the last subscribe, the bucket kept, a late answer taken.
- `node scripts/novig_live_server_check.js`:
  - The server starts the feed and the Scanner state reports it.
  - Only `novig_live.py` gets the key.
  - The feed is restarted after it dies and stops with the server.
  - With no key: off, and not started.

**Not checked**: against Novig with a real key. Novig's real `/v3/ws` did answer this client's upgrade (TLS, headers, signature format) with `401 SIGNATURE_REJECTED` for a made-up key, as it should. The exact shape of Novig's error replies on the socket isn't in their docs, so `find_code` accepts `{"code"}`, `{"error": {"code"}}` and `{"error": "..."}`.
