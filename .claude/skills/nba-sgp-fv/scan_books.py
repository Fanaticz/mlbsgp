#!/usr/bin/env python3
"""One slip, priced on every book: Novig, Kalshi, Polymarket US and ProphetX.

  echo '{"row": {...}, "book": "kalshi", "ask": ["novig", "polymarket", "prophetx"]}' | python3 scan_books.py
  python3 scan_books.py --find    # the same, but no price is asked: only where each book lists the legs

server.js runs it for the page's "Fetch all 4 books" (Max, 12-2: all 4 books under all scans, so I know I'm
taking the highest book). The row is a board's own, from any of the four; "book" is the one it was priced on
and "ask" the books to price it on now. The answer is one JSON object:

  {"books": {"novig": {"x": 5.52, "at": 1764700000.0, ...}, "kalshi": {"why": "Kalshi does not list 12+ rebounds"}, ...}}

x is what $1 pays on that book after its fee, by that book's own script (novig.slip_multiplier,
scan_kalshi.slip_x, scan_polymarket.slip_x, ProphetX's public price with scan_prophetx's fee allowance).
Nothing here reads a fair value and nothing is bought: the slip's fair value stays the row's own.

A slip is the same bet on another book only when every leg is there on the same player, stat, line and
side. The legs are found:
  - on the row's own book, as the row has them;
  - on Novig, by the Novig outcome ids the row already carries (each leg's "nv"), for any kind of slip;
  - otherwise by the player's name, and only for one player's own NBA props (points, rebounds, assists,
    threes, the combined stats, steals, blocks). A slip with a game line in it, two players, or another
    league is not looked up on a book that did not price it: that book's answer says so.
A book lists one game a player (the soonest); where that is not the row's game the book is not asked.
A book whose key is not on the server is not asked either.
"""
import argparse
import json
import math
import os
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import novig  # noqa: E402

BOOKS = ("novig", "kalshi", "polymarket", "prophetx")
NAME = {"novig": "Novig", "kalshi": "Kalshi", "polymarket": "Polymarket", "prophetx": "ProphetX"}
PROPS = ("pts", "reb", "ast", "tpm", "pra", "pr", "pa", "ra", "stl", "blk", "stk")   # one player's NBA props, by every script's own code
WORD = {"pts": "points", "reb": "rebounds", "ast": "assists", "tpm": "threes", "pra": "PRA", "pr": "points + rebounds",
        "pa": "points + assists", "ra": "rebounds + assists", "stl": "steals", "blk": "blocks", "stk": "steals + blocks"}
SAME_GAME_MS = 12 * 3600 * 1000   # the books' start times for one game are within this (Kalshi's is worked out)
PX_FEE = 0.03                     # scan_prophetx's --fee: the share added to its public price's implied chance
ASK = argparse.Namespace(stake=100.0, wait=3.0, polls=2)   # the boards' own request: $100, three seconds for the makers


class No(Exception):
    """This book has no price for the slip; the text is the reason shown on the page."""


class Unasked(No):
    """The book was not asked at all (no key on the server): the answer is marked "soft", and server.js
    keeps the book's last price for the slip in place of it. So is a book that failed or did not answer."""


def side_of(L):
    return L.get("side") or ("under" if L.get("yes") is False or L.get("sell") else "over")


def words(L):
    s, line = L.get("stat"), L.get("line")
    if s in WORD and isinstance(line, (int, float)):
        return f"{math.floor(line) + 1}+ {WORD[s]}" if side_of(L) == "over" else f"under {line:g} {WORD[s]}"
    return L.get("text") or "a leg"


def generic(row, league):
    """[(stat, line, side)] for one player's own NBA props, or None: the slip can't be looked up by name."""
    who = str(row.get("player") or "")
    if league != "nba" or not who or " + " in who or row.get("kind") in ("mates", "mate", "game"):
        return None
    out = []
    for L in row.get("legs") or []:
        if L.get("stat") not in PROPS or not isinstance(L.get("line"), (int, float)):
            return None
        out.append((L["stat"], float(L["line"]), side_of(L)))
    return out or None


def same_game(row, starts, book):
    if row.get("starts") and starts and abs(row["starts"] - starts) > SAME_GAME_MS:
        raise No(f"{NAME[book]} lists another of his games first")


def need(gen, book):
    if gen is None:
        raise No(f"not looked up on {NAME[book]}: only one player's own NBA props are")
    return gen


def on_novig(row, own, gen, find):
    ids = [L.get("id") if own == "novig" else L.get("nv") for L in row["legs"]]
    if not all(ids):
        gen = need(gen, "novig")
        markets = novig.fetch("NBA", tuple({s for s, _, _ in gen}))
        _, rows = novig.ladder(markets, row["player"])
        if not rows:
            raise No("Novig has no props up for him")
        ids = []
        for (s, line, sd), L in zip(gen, row["legs"]):
            r = next((r for r in rows.get(s, []) if r["line"] == line and r["ids"].get(sd)), None)
            if not r:
                raise No(f"Novig does not list {words(L)}")
            same_game(row, r.get("starts"), "novig")
            ids.append(r["ids"][sd])
    if find:
        return {"ids": ids}
    q, why = novig.parlay(ids)
    if not q:
        raise No("Novig: " + str(why or "no price"))
    return {"x": novig.slip_multiplier(q), "ids": ids}


def on_kalshi(row, own, gen, find):
    import scan_kalshi as K
    if own == "kalshi":
        legs = [{"id": L["id"], "event": L["event"], "yes": L.get("yes", True)} for L in row["legs"]]
    else:
        gen = need(gen, "kalshi")
        series = {k: v for k, v in dict(K.SERIES, **K.NEST_SERIES, **K.STOCK_SERIES).items() if v in {s for s, _, _ in gen}}
        if len(series) < len({s for s, _, _ in gen}):
            raise No("Kalshi has no market for one of these stats")
        who = K.kalshi_props(None, series).get(novig.norm(row["player"]))
        if not who:
            raise No("Kalshi has no props up for him")
        same_game(row, who["starts"], "kalshi")
        legs = []
        for (s, line, sd), L in zip(gen, row["legs"]):
            k = next((k for k in who["stats"].get(s, []) if k["line"] == line), None)
            if not k:
                raise No(f"Kalshi does not list {words(L)}")
            legs.append({"id": k["ticker"], "event": k["event"], "yes": sd == "over"})
    if find:
        return {"ids": [L["id"] for L in legs]}
    if not (os.environ.get("KALSHI_KEY_ID", "").strip() and os.environ.get("KALSHI_PRIVATE_KEY", "").strip()):
        raise Unasked("Kalshi's key is not on the server")
    c = {"legs": legs}
    try:
        yes, why = K.ask(c, ASK)
    except K.Refused as e:
        raise No(f"Kalshi refused the request: {e}")
    finally:
        K.combos_save()
    if not yes:
        raise No("Kalshi: " + str(why or "no maker answered"))
    return {"x": K.slip_x(yes), "combo": c.get("combo")}


def on_polymarket(row, own, gen, find):
    import scan_polymarket as P
    url = None
    if own == "polymarket":
        legs, url = [{"id": L["id"], "sell": bool(L.get("sell"))} for L in row["legs"]], row.get("url")
    else:
        gen = need(gen, "polymarket")
        who = P.poly_props(sizes=False, stocks=True).get(novig.norm(row["player"]))
        if not who:
            raise No("Polymarket has no props up for him")
        same_game(row, who["starts"], "polymarket")
        legs = []
        for (s, line, sd), L in zip(gen, row["legs"]):
            k = next((k for k in who["stats"].get(s, []) if k["line"] == line), None)
            if not k:
                raise No(f"Polymarket does not list {words(L)}")
            legs.append({"id": k["ticker"], "sell": sd != "over"})
    if find:
        return {"ids": [L["id"] for L in legs]}
    if not (os.environ.get("POLYMARKET_KEY_ID", "").strip() and os.environ.get("POLYMARKET_SECRET_KEY", "").strip()):
        raise Unasked("Polymarket's key is not on the server")
    p, why = P.ask({"legs": legs}, argparse.Namespace(stake=ASK.stake, wait=ASK.wait, polls=1))
    if not p:
        raise No("Polymarket: " + str(why or "no maker answered"))
    return dict({"x": P.slip_x(p)}, **({"url": url} if url else {}))


def on_prophetx(row, own, gen, find):
    import scan_prophetx as X
    if own == "prophetx":
        # (an NFL row's leg carries its outcome and the line its quote names: a scorer's Yes / No, a spread's own side)
        c = {"event": row["event"], "legs": [dict({"id": L["id"], "market": L["market"], "side": side_of(L), "line": L["line"]},
                                                  **{k: L[k] for k in ("outcome", "qline") if L.get(k) is not None}) for L in row["legs"]]}
    else:
        gen = need(gen, "prophetx")
        if not (os.environ.get("PROPHETX_ACCESS_KEY") and os.environ.get("PROPHETX_SECRET_KEY")):
            raise Unasked("ProphetX's key is not on the server")
        who = X.px_lines().get(novig.norm(row["player"]))
        if not who:
            raise No("ProphetX has no props up for him")
        same_game(row, who["starts"], "prophetx")
        legs = []
        for (s, line, sd), L in zip(gen, row["legs"]):
            r = next((r for r in who["lines"].get(s, []) if r["line"] == line), None)
            if not r:
                raise No(f"ProphetX does not list {words(L)}")
            legs.append({"id": r[sd], "market": r["market"], "side": sd, "line": line})
        c = {"event": who["event"], "legs": legs}
    ids = [L["id"] for L in c["legs"]]
    if find:
        return {"ids": ids}
    got, why = X.ask(c, ASK.stake)
    if not got:
        raise No("ProphetX: " + str(why or "no maker answered"))
    return {"x": 1 / min(0.999, (1 / got[0]) * (1 + PX_FEE)), "ids": ids}


ON = {"novig": on_novig, "kalshi": on_kalshi, "polymarket": on_polymarket, "prophetx": on_prophetx}


def price(row, own, league, ask, find=False):
    """{book: {"x", "at", ...} or {"why", "at"}} for the books in `ask`, each asked on a thread of its own."""
    gen, out = generic(row, league), {}

    def one(b):
        try:
            got = ON[b](row, own, gen, find)
            if not find and not (got.get("x") or 0) > 1:
                raise No(f"{NAME[b]} gave no price")
            out[b] = dict(got, at=time.time())
        except No as e:
            out[b] = dict({"why": str(e), "at": time.time()}, **({"soft": True} if isinstance(e, Unasked) else {}))
        except SystemExit as e:   # a script's own stop (a key refused, a market list unread)
            out[b] = {"why": f"{NAME[b]}: {e}"[:200], "at": time.time(), "soft": True}
        except Exception as e:  # noqa: BLE001  one book's failure is that book's answer, not the others'
            out[b] = {"why": f"{NAME[b]} could not be asked ({type(e).__name__}: {e})"[:200], "at": time.time(), "soft": True}

    ts = [threading.Thread(target=one, args=(b,), daemon=True) for b in ask if b in ON]
    for t in ts:
        t.start()
    for t in ts:
        t.join(75)
    for b in ask:
        if b in ON and b not in out:
            out[b] = {"why": f"{NAME[b]} did not answer", "at": time.time(), "soft": True}
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--find", action="store_true", help="only find the legs on each book; ask no price")
    a = ap.parse_args()
    req = json.load(sys.stdin)
    row, own = req["row"], req.get("book") or "novig"
    ask = [b for b in (req.get("ask") or BOOKS) if b in BOOKS]
    out = sys.stdout
    sys.stdout = sys.stderr   # the scripts' own notes are not the answer
    books = price(row, own, req.get("league") or "nba", ask, a.find)
    out.write(json.dumps({"books": books}) + "\n")
    out.flush()
    os._exit(0)   # a thread still waiting on a book does not hold the answer back


if __name__ == "__main__":
    main()
