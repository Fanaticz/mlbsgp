#!/usr/bin/env python3
"""A bettor's open parlay, priced and bought for ourselves: the Bettors page's Copy bet (Max, 12-31: "Also need. Way to copy bets on bettor page").

  echo '{"book": "kalshi", "legs": [{"tk": "KXNBAGAME-27JAN01LALBOS-LAL", "no": false}, ...], "starts": 1798840000000, "stake": 100, "fv": 0.41}' | python3 copy_bet.py --price
  the same with "x" (the price confirmed), "min_x" and "min_ev" | python3 copy_bet.py --buy     # BUYS it

The books' own code does both: scan_kalshi.py or scan_polymarket.py ask() for the price, their place() to buy, as the boards' Bet button does (one request, the
best answer taken only at min_x or better, the position read before and after). What differs: the legs are not read again here, as the server priced them in the last minute, and
exactly the stake confirmed is bought or nothing (place's second try at a smaller size is off). server.js /api/bettors/copy is the only caller of --buy, which needs a price just shown.
--price is also run by bettorViews.js asks(), with "t", the parlay itself, to see what copying a bettor would have paid.
stdout: {"x", "makers", "fv", "ev", "qk"} for a price, {"bet": {...}} for a buy, or {"error"}. "fv" may be missing (no fair on it): then so are "ev" and "qk".
"""
import argparse
import calendar
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scan_kalshi as SK  # noqa: E402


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
    if not said.get("starts") or float(said["starts"]) <= time.time() * 1000:
        return None, "not bet: a game in it has started"
    out = []
    if book == "kalshi":
        import kalshi_api
        want = [x["tk"] for x in legs]
        st, d = kalshi_api.call("GET", "/markets", query={"tickers": ",".join(want), "limit": 100})
        ms = {m.get("ticker"): m for m in (d.get("markets") or [])} if st == 200 and isinstance(d, dict) else {}
        for x in legs:
            m = ms.get(x["tk"])
            if not m or not m.get("event_ticker"):
                return None, "Kalshi did not give one of its legs just now. Nothing was sent: try again"
            if m.get("status") not in ("active", "open"):
                return None, "one of its legs is closed on Kalshi"
            if m.get("occurrence_datetime"):   # (its game's start by Kalshi, whatever start the caller had)
                at = calendar.timegm(time.strptime(m["occurrence_datetime"][:19], "%Y-%m-%dT%H:%M:%S")) - SK.TIP_S
                if at <= time.time():
                    return None, "not bet: a game in it has started"
            out.append({"id": x["tk"], "event": m["event_ticker"], "yes": not x["no"]})
    else:
        out = [{"id": x["tk"], "sell": bool(x["no"]), "yes": True} for x in legs]
    return {"legs": out, "event": "", "starts": float(said["starts"]), "j": said.get("fv") or None}, None


def args(stake):
    return argparse.Namespace(stake=float(stake), wait=3.0, polls=2, unit=250.0, kelly=0.25, league="nba")


def price(said):
    book, stake = said["book"], float(said["stake"])
    S = books(book)
    c, why = row_of(book, said)
    if why:
        return {"error": why}
    if said.get("t"):   # (the bettor's own parlay, there already: it is not made again, and uses up none of the week's new ones)
        if book == "kalshi":
            S.combos()[S.combo_key(c)] = [said["t"], time.time()]
        else:
            S.remember(S.leg_key(c["legs"]), said["t"])
    p, why = S.ask(c, args(stake))
    if not p:
        return {"error": why}
    x, out = S.slip_x(p), {}
    out.update(x=x, makers=c.get("makers"), asked=c.get("ask_usd") or stake)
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
    got, why = S.place(c, args(stake), stake, float(said["min_x"]), float(said["min_ev"]) if said.get("fv") else -1.0, x * 0.99)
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
