#!/usr/bin/env python3
"""The Underdog boost finder's sums: which slip to take with a profit boost (Max, 12-29: "basically i give you boost and
you give me a play back"; "use our FVs from our app, and then compare lines to underdog").

Not a board and not run by the server. A Claude session fills in a file of legs (Underdog's prices off Max's
screenshot or the Unjuiced connector, the exchanges' prices off the connector) and runs this. It asks nobody anything.

  python3 .claude/skills/underdog-boost/boost.py slate.json

The file:
  {"boost": 25, "min_legs": 3, "max_legs": 3, "stake": 50,
   "lines": [{"game": "OKST @ CLEM", "a": {"name": "Oklahoma State to win", "x": 2.3},
              "b": {"name": "Clemson to win", "x": 1.58},
              "books": {"novig": [143, -155, 13348, 14094], "kalshi": [134, -161, 35822, 431701]}}],
   "props": [{"game": "ECU @ SC", "name": "Ashton Gray over 7.5 rush attempts", "x": 2.0, "lo": 0.50, "hi": 0.51}]}
  lines: a two-way market. books: [American odds of a, of b, dollars on a, on b], as the connector gives them. a or b may
         be left out where Underdog has no price on it.
  props: a leg the app does not price, at a low and a high fair chance. "game" is what keeps two legs of one game apart.

A line's fair is the app's own rule (book_util.line_fair: each exchange devigged worst case, weighed by its size over
its width). It differs from Live FVs in one way: the connector gives each book's best price only, so nothing is walked
to $1,000. Every slip has one leg a game, so the legs are taken as unrelated. A boost of N percent pays
1 + (x - 1) * (1 + N / 100).
"""
import itertools
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "nba-sgp-fv"))
sys.path.insert(0, os.path.join(HERE, "..", "nba-ast-pts-sgp"))
import book_util  # noqa: E402
import novig  # noqa: E402

EX_SPREAD = 0.05   # the widest exchange book counted, as the boards' --kalshi-spread
UNIT = 250.0


def chance(a):
    a = float(a)
    return 100 / (a + 100) if a > 0 else -a / (100 - a)


def unfee(p):
    """Kalshi's price in cents from the connector's odds, which carry Kalshi's fee of 0.07 x p x (1 - p): 41c shows as
    +134. Worked out from the prices of 12-29, not from anything Unjuiced says; a price that fits no cent is kept."""
    c = min((i / 100 for i in range(1, 100)), key=lambda c: abs(c + 0.07 * c * (1 - c) - p))
    return c if abs(c + 0.07 * c * (1 - c) - p) < 0.002 else p


def fair(books):
    """(fair of a, fair of b, [books counted]) of a two-way line, or None where no book on it is tight."""
    rows = []
    for name, (oa, ob, sa, sb) in books.items():
        a, b = chance(oa), chance(ob)
        if name == "kalshi":
            a, b = unfee(a), unfee(b)
        rows.append((name, 1 - b, a, min(sa, sb)))
    names = []
    got = book_util.line_fair(rows, novig.MAX_SPREAD, EX_SPREAD, names)
    return (got[0], got[1], names) if got else None


def boosted(x, boost):
    return 1 + (x - 1) * (1 + boost / 100)


def legs_of(d):
    legs, skipped = [], []
    for L in d.get("lines", []):
        f = fair(L["books"])
        for i, s in enumerate((L.get("a"), L.get("b"))):
            if not s or not s.get("x"):
                continue
            if f:
                legs.append({"game": L["game"], "name": s["name"], "x": float(s["x"]), "lo": f[i], "hi": f[i], "src": "+".join(f[2])})
            else:
                skipped.append(s["name"])
    for P in d.get("props", []):
        lo, hi = float(P["lo"]), float(P.get("hi", P["lo"]))
        if not 0 < lo <= hi < 1:
            raise SystemExit(f"{P['name']}: lo and hi must be chances, lo first")
        legs.append({"game": P["game"], "name": P["name"], "x": float(P["x"]), "lo": lo, "hi": hi, "src": "estimate"})
    return legs, skipped


def slips(d, legs):
    boost, out = float(d["boost"]), []
    for n in range(int(d.get("min_legs", 2)), int(d.get("max_legs", d.get("min_legs", 2))) + 1):
        for c in itertools.combinations(legs, n):
            if len({L["game"] for L in c}) < n:
                continue
            x = lo = hi = 1.0
            for L in c:
                x, lo, hi = x * L["x"], lo * L["lo"], hi * L["hi"]
            bx = boosted(x, boost)
            kelly = max(0.0, (lo * bx - 1) / (bx - 1)) * 0.25 * 100 * UNIT   # quarter Kelly, off the low chance
            out.append({"legs": [L["name"] for L in c], "x": x, "bx": bx, "lo": lo, "hi": hi, "ev_lo": lo * bx - 1, "ev_hi": hi * bx - 1,
                        "raw_lo": lo * x - 1, "even_x": 1 + (1 / lo - 1) / (1 + boost / 100), "stake": min(float(d["stake"]), kelly)})
    return sorted(out, key=lambda s: -(s["ev_lo"] + s["ev_hi"]))


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if len(argv) != 1:
        raise SystemExit("usage: boost.py slate.json")
    with open(argv[0]) as f:
        d = json.load(f)
    legs, skipped = legs_of(d)
    print("| Leg | Our fair | Underdog | EV | Fair from |\n| --- | --- | --- | --- | --- |")
    pct = lambda a, b: f"{a:+.1%}" if abs(a - b) < 5e-4 else f"{a:+.1%} to {b:+.1%}"   # noqa: E731
    for L in sorted(legs, key=lambda L: -(L["lo"] + L["hi"]) * L["x"]):
        mid = (L["lo"] + L["hi"]) / 2
        print(f"| {L['name']} | {1 / mid:.2f}x | {L['x']:.2f}x | {pct(L['lo'] * L['x'] - 1, L['hi'] * L['x'] - 1)} | {L['src']} |")
    for n in skipped:
        print(f"Not priced, no tight exchange book: {n}")
    got = slips(d, legs)
    if not got:
        print("\nNo slip: too few games for the boost's least legs, one leg a game.")
        return
    print("\n| Slip | Pays | Boosted | Chance | EV boosted | Take down to (before the boost) | Stake |\n| --- | --- | --- | --- | --- | --- | --- |")
    for s in got[:10]:
        ch = f"{s['lo']:.1%}" if s["hi"] - s["lo"] < 5e-4 else f"{s['lo']:.1%} to {s['hi']:.1%}"
        print(f"| {' + '.join(s['legs'])} | {s['x']:.2f}x | {s['bx']:.2f}x | {ch} | {pct(s['ev_lo'], s['ev_hi'])} | {s['even_x']:.2f}x | ${s['stake']:.0f} |")
    if got[0]["ev_lo"] <= 0:
        print("\nThe best slip is not +EV at its low chance: say so, and don't call it a play.")


if __name__ == "__main__":
    main()
