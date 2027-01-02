#!/usr/bin/env python3
"""A bettor's open parlay, priced and bought for ourselves: the Bettors page's Copy bet (Max, 12-31: "Also need. Way to copy bets on bettor page").

  echo '{"book": "kalshi", "legs": [{"tk": "KXNBAGAME-27JAN01LALBOS-LAL", "no": false}, ...], "starts": 1798840000000, "stake": 100, "fv": 0.41}' | python3 copy_bet.py --price
  the same with "x" (the price confirmed), "min_x" and "min_ev" | python3 copy_bet.py --buy     # BUYS it

The books' own code does both: scan_kalshi.py or scan_polymarket.py ask() for the price, their place() to buy, as the boards' Bet button does (one request, the
best answer taken only at min_x or better, the position read before and after). What differs: the legs are not read again here, as the server priced them in the last minute, and
exactly the stake confirmed is bought or nothing (place's second try at a smaller size is off). server.js /api/bettors/copy is the only caller of --buy, which needs a price just shown.
stdout: {"x", "makers", "fv", "ev", "qk"} for a price, {"bet": {...}} for a buy, or {"error"}. "fv" may be missing (no fair on it): then so are "ev" and "qk".
A parlay with a game on (Max, 1-1: "I can take live bets"; "Make live links work") is priced and bought too. "live" in a price says so. It has no fair, and a buy takes "live" from the
price shown: one shown before the games is not bought once a game is on. Its Kalshi market is the one already there ("t", its legs looked at again), as a leg may be settled and
closed by then, and it is bought only within LIVE_UP of the price shown above as well as below: one that pays a good deal more a few seconds on has had something happen in its game.
"live" is a game begun; "on" is one being played with its leg not decided (Max, 1-2, on a card: "Fix it"). With "live" alone, a leg won and the next game hours away, there is still no fair
of ours and the market is the one already there, but the price holds as one before the games does. One shown with nothing on is not bought once a game is on. Each leg brings its game's
"start" (ms, off Kalshi's own schedule) where the server has it, and "over" where its result is known.
"""
import argparse
import calendar
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scan_kalshi as SK  # noqa: E402


LIVE_UP = 1.05


def books(book):
    if book == "kalshi":
        return SK
    import scan_polymarket
    return scan_polymarket


def row_of(book, said):
    """The parlay as place() and ask() take a slip: (row, None) or (None, why)."""
    legs = said.get("legs") or []
    if len(legs) < 2:
        return None, "a parlay of two legs or more is needed"
    live = bool(said.get("live"))
    now = time.time() * 1000
    begun = live or not said.get("starts") or float(said["starts"]) <= now
    since = "not bet: a game in it has started since that price. Get the price again"
    if begun and not live and said.get("x"):
        return None, since
    out, open_ = [], []   # open_: each leg with no result yet, its game's start (ms) or 0 where nobody says, and whether its market has shut
    if book == "kalshi":
        import kalshi_api
        want = [x["tk"] for x in legs] + ([said["t"]] if said.get("t") else [])
        st, d = kalshi_api.call("GET", "/markets", query={"tickers": ",".join(want), "limit": 100})
        ms = {m.get("ticker"): m for m in (d.get("markets") or [])} if st == 200 and isinstance(d, dict) else {}
        for x in legs:
            m = ms.get(x["tk"])
            if not m or not m.get("event_ticker"):
                return None, "Kalshi did not give one of its legs just now. Nothing was sent: try again"
            r = m.get("result")
            if r in ("yes", "no") and r != ("no" if x["no"] else "yes"):
                return None, "one of its legs has lost"
            shut = m.get("status") not in ("active", "open")
            if shut and not (said.get("t") and (begun or r)):
                return None, "one of its legs is closed on Kalshi"
            at = float(x.get("start") or 0)
            if not at and m.get("occurrence_datetime"):   # (not on the schedule: about three hours before the time on its market)
                at = (calendar.timegm(time.strptime(m["occurrence_datetime"][:19], "%Y-%m-%dT%H:%M:%S")) - SK.TIP_S) * 1000
            over = bool(x.get("over") or r in ("yes", "no") or m.get("status") in ("finalized", "settled"))
            begun = begun or shut or over
            if not over:
                open_.append((at, shut))
            out.append({"id": x["tk"], "event": m["event_ticker"], "yes": not x["no"]})
    else:
        out = [{"id": x["tk"], "sell": bool(x["no"]), "yes": True} for x in legs]
        open_ = [(float(x.get("start") or 0), False) for x in legs if not x.get("over")]
        begun = begun or len(open_) < len(legs)
    begun = begun or any(at and at <= now for at, _ in open_)
    on = begun and any(shut or at <= now for at, shut in open_)   # (a leg with no start known, in a parlay begun, may be on: taken as on)
    if said.get("x") and ((begun and not live) or (on and not said.get("on"))):
        return None, since
    c = {"legs": out, "event": "", "starts": 0 if begun else float(said["starts"]), "j": None if begun else said.get("fv") or None}   # (place() turns one with a start gone by away: a live one has none)
    if begun:
        c["live"], c["on"] = True, on
        if book == "kalshi" and said.get("t"):
            m = ms.get(said["t"]) or {}
            if m.get("status") not in ("active", "open"):
                return None, "Kalshi has closed this parlay" if m else "Kalshi did not give this parlay just now. Nothing was sent: try again"
            if {(x.get("market_ticker"), x.get("side")) for x in m.get("mve_selected_legs") or []} != {(x["tk"], "no" if x["no"] else "yes") for x in legs}:
                return None, "its legs on Kalshi are not the ones listed here. Nothing was sent"
            c["_t"] = said["t"]
    return c, None


def known(S, c):
    """The book's own calls, with a live Kalshi parlay's market given where they would make it from its legs: it is there, and a closed leg can't be put in a new one."""
    if not c.get("_t"):
        return
    real = S.call

    def call(method, path, *a, **k):
        return (200, {"market_ticker": c["_t"]}) if method == "POST" and path.startswith("/multivariate_event_collections/") else real(method, path, *a, **k)
    S.call = call
    S.combos = lambda: {}
    S.note_created = lambda *_a: None


def args(stake):
    return argparse.Namespace(stake=float(stake), wait=3.0, polls=2, unit=250.0, kelly=0.25, league="nba")


def price(said):
    book, stake = said["book"], float(said["stake"])
    S = books(book)
    c, why = row_of(book, said)
    if why:
        return {"error": why}
    known(S, c)
    p, why = S.ask(c, args(stake))
    if not p:
        return {"error": why}
    x, out = S.slip_x(p), {}
    out.update(x=x, makers=c.get("makers"), asked=c.get("ask_usd") or stake, **({"live": True, "on": c["on"]} if c.get("live") else {}))
    if c["j"]:
        b = x - 1
        out.update(fv=c["j"], ev=c["j"] * x - 1, qk=max(0.0, (c["j"] * b - (1 - c["j"])) / b) * 0.25 * 100 * 250.0 if b > 0 else 0.0)
    return out


def buy(said):
    book, stake, x = said["book"], float(said["stake"]), float(said["x"])
    if not (stake >= 1 and x > 1 and 1 < float(said["min_x"]) <= x):
        return {"error": "not bet: a stake of $1 or more and the price confirmed are needed"}
    S = books(book)
    c, why = row_of(book, said)
    if why:
        return {"error": why}
    if not c["j"]:
        c["j"] = 1 / x   # (place() needs one; with no fair of ours the price confirmed is the only bar, and no EV is said)
    S.reprice = lambda *_a, **_k: None   # (the legs' fair is the server's, a minute old at most)
    if c.get("live"):
        known(S, c)
    if c.get("on"):
        good = SK.too_good   # (place() of both books asks it of the answer it is about to take)
        SK.too_good = lambda ev, x_: good(ev, x_) or ("" if x_ <= x * LIVE_UP else f"not bet: it now pays {x_:.2f}x, a good deal more than the {x:.2f}x shown. Something may have just happened in the game: get the price again")
    got, why = S.place(c, args(stake), stake, float(said["min_x"]), float(said["min_ev"]) if said.get("fv") and not c.get("live") else -1.0, x * 0.99)
    return {"bet": got["bet"]} if got else {"error": why}


def main():
    said = json.load(sys.stdin)
    try:
        r = buy(said) if "--buy" in sys.argv else price(said) if "--price" in sys.argv else {"error": "--price or --buy"}
    except Exception as e:
        if type(e).__name__ != "Refused":   # (each book's script has a Refused of its own)
            raise
        r = {"error": f"The book refused the request: {e}"}
    except SystemExit as e:   # (no key)
        r = {"error": str(e)}
    print(json.dumps(r))


if __name__ == "__main__":
    main()
