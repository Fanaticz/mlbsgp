#!/usr/bin/env python3
"""The chance Kalshi's market gives a leg while its game is on (Max, 1-2, of My bets' projections: "Are you using live odds
to calc projection?", then "Sure" to using a live price where the market is tight and the stats model for the rest).

  python3 live_odds.py < legs.json     server.js (nvLiveOdds), every 20 s or so while My bets is open and a bet is live

stdin: [{"id": ticker or null, "yes": true, "find": {"series", "day", "teams": [[a codes], [b codes]], "who", "code", "n"}}]
  find: for a leg whose Kalshi ticker is not known (a bet on another book). series "KXNBAPTS"; day "27JAN01", the game's;
  a player's: who, "Derrick White"; a game line's: teams, every code each side goes by, and code, those of the side the
  market names (none for a total). n: the market's number (25 for 25+; 12 for by over 11.5; none for a winner).
stdout: one JSON list, in order: {"id", "p", "width"} or {"id", "why"} (id null: no such market found).

The books are Kalshi's public listing (the live feed drops a game at its start), 40 markets a call, each leg priced by
the one rule for a line (book_util.line_fair: devigged worst case) where its bid and ask are within 5c and each side has
MIN_SIZE contracts. Shown on My bets alone: no board, fair value, stake or bet reads this. Nothing is asked or bought."""
import json
import re
import sys
import unicodedata

import scan_kalshi as K
from book_util import line_fair

SPREAD, MIN_SIZE, PAGES = 0.05, 20, 3


def nm(s):
    """A name to match by: no accents, marks or Jr."""
    s = unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z]", "", re.sub(r"\b(jr|sr|ii|iii|iv)\b\.?", "", s))


def listing(**q):
    """Kalshi's open markets of a query, every page to PAGES; what was read where a later page fails."""
    out, cursor = [], None
    for _ in range(PAGES):
        _, d = K.call("GET", "/markets", query=dict(q, limit=1000, **({"cursor": cursor} if cursor else {})), signed=False)
        out += d.get("markets") or []
        cursor = d.get("cursor")
        if not cursor:
            break
    return out


def find(f, markets):
    """The market of a series' listing that is this leg's, or None: one game's, one player's or side's, one number."""
    day, n, hits = str(f.get("day") or ""), f.get("n"), []
    for m in markets:
        t = str(m.get("ticker") or "").split("-")
        if len(t) < 3 or not day or not t[1].startswith(day):
            continue
        if f.get("who"):
            s = re.match(r"^(.+?): (\d+)\+$", str(m.get("yes_sub_title") or ""))
            if s and nm(s[1]) == nm(f["who"]) and int(s[2]) == n:
                hits.append(m)
            continue
        two = re.sub(r"^\d+", "", t[1][len(day):])
        a, b = f.get("teams") or [[], []]
        if not any(two in (x + y, y + x) for x in a for y in b):
            continue
        last = re.match(r"^([A-Z]*?)(\d*)$", t[-1])
        if last and (last[1] in (f.get("code") or [""])) and (int(last[2]) if last[2] else None) == n:
            hits.append(m)
    return hits[0] if len(hits) == 1 else None


def price(m, yes):
    """(fair, width) of a market's side off its top of the book, or why there is none."""
    if m.get("status") not in (None, "open", "active"):
        return None, f"it is {m.get('status')} on Kalshi"
    try:
        bid, ask, size = K.yes_book(m)
    except (KeyError, TypeError, ValueError):
        return None, "no book on Kalshi now"
    if size is not None and size < MIN_SIZE:
        return None, "its book on Kalshi is thin now"
    f = line_fair([("kalshi",) + ((bid, ask) if yes else K.line_no(bid, ask)) + (size,)], SPREAD, SPREAD)
    return ((f[0], f[2]), None) if f else (None, "no tight book on Kalshi now")


def run(legs):
    series, by, down, why = {}, {}, {}, None   # down: a series not read, why: the known tickers not read
    for s in sorted({(L.get("find") or {}).get("series") for L in legs if not L.get("id")} - {None}):
        try:
            series[s] = listing(series_ticker=s, status="open")
        except Exception as e:  # noqa: BLE001  said on the leg
            down[s] = f"Kalshi's markets were not read ({e})"
    for L in legs:
        if not L.get("id") and L.get("find"):
            m = find(L["find"], series.get(L["find"].get("series")) or [])
            if m:
                L["id"] = m["ticker"]
                by[m["ticker"]] = m
    need = sorted({L["id"] for L in legs if L.get("id") and L["id"] not in by})
    for i in range(0, len(need), 40):
        try:
            _, d = K.call("GET", "/markets", query={"tickers": ",".join(need[i:i + 40]), "limit": 1000}, signed=False)
            by.update({m["ticker"]: m for m in d.get("markets") or []})
        except Exception as e:  # noqa: BLE001
            why = f"Kalshi's markets were not read ({e})"
    out = []
    for L in legs:
        m = by.get(L.get("id"))
        got, no = price(m, L.get("yes") is not False) if m else (None, why if L.get("id") else down.get((L.get("find") or {}).get("series")))
        out.append({"id": L.get("id"), "p": round(got[0], 4), "width": round(got[1], 4)} if got else {"id": L.get("id") or None, "why": no or "not on Kalshi"})
    return out


if __name__ == "__main__":
    print(json.dumps(run(json.load(sys.stdin))))
