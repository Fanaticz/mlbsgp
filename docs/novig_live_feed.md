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
- It takes a whole (league, market type) group at a time, so a board is either all live or read from the catalog.
- Larger groups go first within a league, up to the connection's cap (`GET /v3/limits` `maxWatchedMarkets`: 8,192 at the base tier).
- Today's catalog at those sizes:
  - NBA: about 2,700 used markets, all fit.
  - NHL: about 1,700, all fit.
  - NFL: about 6,400, of which the larger groups that fit are watched (receiving yards, receptions, rushing yards, …). The rest come from the catalog as before.
- Channel: `bbo` (best bid per outcome, the same shape as the catalog's `bid`), 8 tokens a market.
- The `stream` bucket (512 at 32 a second at the base tier, read from `/v3/limits`) is kept by the feed itself. A subscribe goes only when the bucket has room, and one that costs the whole bucket waits for a full one. Subscribes are 2,000 markets at a time, so about 4 subscribes, 16 s apart, at startup.
- The market list is re-read from the public catalog every 60 s: new markets are subscribed, gone ones dropped.
- A market Novig's websocket says it doesn't know (`MARKET_NOT_FOUND`) is left out for 10 minutes, not retried each minute.
- A missed message (a `seq` gap) is fixed with a `snapshot` of that market.
- Lifecycle `START`, `GOLIVE`, `CLOSE`, `GRADE` or `END` takes a market off: it's no longer open pregame.
- Pings are answered. A dropped connection reconnects: 5 s, then doubling up to 5 min. A key Novig refuses (401, 403, 451) waits 5 min between tries.

## Files

They live beside the boards (`NOVIG_LIVE_DIR`, else `NBA_DATA_DIR`). Each is written whole, then renamed into place.

- `novig_live.json`: state, cover, bids by market (with when each market last changed), and the name of the markets file. Written every second, or as a heartbeat every 2 s.
- `novig_live_markets.<gen>.json`: the watched markets as catalog items, by league. A new file is written whenever the list changes, and the last few are kept. This way a reader always gets the list its bids go with.
- `novig_live_status.json`: the first file without the bids, for the Scanner tab.
- `novig_asked_<league>.json`: when each slip was last asked (`scan.py`, for "moved first"). Entries are kept for 6 hours.

A reader uses the feed only when its state is `live` and it is under `NOVIG_LIVE_MAX_AGE_S` (10) old. Otherwise it reads the catalog, as before.

## Settings

| Variable | Default | |
|-|-|-|
| `NOVIG_READ_KEY_ID`, `NOVIG_READ_KEY` / `NOVIG_READ_KEY_FILE` | none | The key. The PEM can be given as is, as one line of base64, or with `\n` for newlines. |
| `NOVIG_LIVE` | on | `0` turns off both the feed and the reading of it. |
| `NOVIG_STREAM_LEAGUES` | `NBA,NHL,NFL,NCAAB,NCAAF` | What it watches, in this order. |
| `NOVIG_STREAM_TYPES` | none | Extra market types to watch. |
| `NOVIG_STREAM_REFRESH_S` | 60 | How often the market list is re-read. |
| `NOVIG_STREAM_CHUNK` | 2000 | Markets per subscribe. |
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
- `node scripts/novig_live_server_check.js`:
  - The server starts the feed and the Scanner state reports it.
  - Only `novig_live.py` gets the key.
  - The feed is restarted after it dies and stops with the server.
  - With no key: off, and not started.

**Not checked**: against Novig with a real key. Novig's real `/v3/ws` did answer this client's upgrade (TLS, headers, signature format) with `401 SIGNATURE_REJECTED` for a made-up key, as it should. The exact shape of Novig's error replies on the socket isn't in their docs, so `find_code` accepts `{"code"}`, `{"error": {"code"}}` and `{"error": "..."}`.
