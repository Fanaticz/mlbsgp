#!/usr/bin/env python3
"""How far each book's legs move when priced walked to $1,000 (depth.py, 12-10) against the top of the book, off the
live feeds' files as they are now (novig_live.json, kalshi_live.json, polymarket_live.json in NBA_DATA_DIR). Run it
on the server; it asks nothing of any book.

  python3 scripts/depth_report.py            # each book: legs tight at the top, how far their fair moved
  python3 scripts/depth_report.py --list 20  # and the 20 that moved most

A leg here is a market whose top is inside 5c (the rule a book counts by). "Moved" is the Over's (Yes's) fair, each
side its worst-case devig (sgp.devig_worst), top of book against the walk.
"""
import json
import os
import statistics
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv"))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-ast-pts-sgp"))
import depth  # noqa: E402
import novig  # noqa: E402
import sgp  # noqa: E402

SPREAD = 0.05


def fairs(tb, ta, b, a):
    if not (0 < tb < ta < 1 and 0 < b < a < 1) or ta - tb > SPREAD + 1e-9:
        return None
    return sgp.devig_worst(ta, 1 - tb)[0], sgp.devig_worst(a, 1 - b)[0]


def main():
    n_list = int(sys.argv[sys.argv.index("--list") + 1]) if "--list" in sys.argv else 0
    d = novig.live_dir()
    out = {}
    try:
        with open(os.path.join(d, "novig_live.json")) as f:
            nv = json.load(f)
        with open(os.path.join(d, os.path.basename(nv["markets"]))) as f:
            mk = json.load(f)
        items = {it["marketId"]: it for its in mk["leagues"].values() for it in its}
        for mid, got in (nv.get("m") or {}).items():
            it = items.get(mid)
            if not it or len(got) < 3 or it.get("marketType") not in novig.STAT:
                continue
            try:
                r = novig.quote(novig._live_item(it, got))
            except Exception:  # noqa: BLE001
                continue
            if r.get("top_bid") is None:
                continue
            f = fairs(r["top_bid"], r["top_ask"], r["bid"], r["ask"])
            if f:
                out.setdefault("novig", []).append((f[1] - f[0], f, it.get("description") or mid))
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(f"novig: not read ({e})")
    for src in ("kalshi", "polymarket", "prophetx"):
        try:
            with open(os.path.join(d, f"{src}_live.json")) as f:
                m = json.load(f).get("m") or {}
        except (OSError, ValueError) as e:
            print(f"{src}: not read ({e})")
            continue
        for mid, q in m.items():
            if len(q) < 6 or q[4] is None or q[5] is None:
                continue
            f = fairs(q[4], q[5], q[0], q[1])
            if f:
                out.setdefault(src, []).append((f[1] - f[0], f, mid))
    for src, rows in out.items():
        mv = [abs(x[0]) for x in rows]
        big = sum(1 for x in mv if x >= 0.01)
        print(f"{src:11} {len(rows):5} legs tight at the top · moved: median {statistics.median(mv) * 100:.2f} pts, "
              f"mean {statistics.mean(mv) * 100:.2f}, 1+ pt {big} ({big / len(rows):.0%}), most {max(mv) * 100:.1f}")
        for dv, (ft, fd), what in sorted(rows, key=lambda x: -abs(x[0]))[:n_list]:
            print(f"    {dv * 100:+5.1f}  {ft:.3f} ({sgp.american(ft):+d}) -> {fd:.3f} ({sgp.american(fd):+d})  {what}")
    if not out:
        print("no feed file with walked books here (the feeds write them since 12-10)")


if __name__ == "__main__":
    main()
