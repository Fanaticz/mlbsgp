#!/usr/bin/env python3
"""Does Novig misprice two players on opposite teams of one NFL game?

  python3 nfl_opp_probe.py [--within HOURS] [--max N] [--again] [--out FILE]

(Max, 12-6, Rachaad White 10+ rushing yards + Xavier Restrepo 2+ receptions,
WAS vs TEN: Novig 4.55x after the fee where Hard Rock, Fanatics and BetMGM had
+210 to +215. "How could we scan for this type of play".) The boards never ask
a slip across the two teams. This asks Novig, on every game starting 15+
minutes out, Over + Over at main lines:
  - each team's top two backs' rushing yards with each of the other team's top
    three receivers' receptions and receiving yards;
  - the two teams' top two receivers' yards with each other, and receptions;
  - the two QBs' passing yards;
  - the two lead backs' rushing yards.
Each leg at its Novig fair value (the board's own legs, scan.nfl_slate). The
r is public/data/nfl_opp_correlations.json's for the two roles (the spread and
total taken out), by the first back's team's side of the spread where the cell
has one, less one standard error, as the teammates are priced. Prints, by
pairing, the r Novig's quote implies (before the fee: the quote against the
legs' fair values) and the EV after the fee, and the best slips.
--again asks every slip at +3% or better twice more, the legs read again, to
see whether the price holds (the teammates' did, 11-28).
"""
import argparse
import collections
import itertools
import json
import os
import statistics
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "nba-ast-pts-sgp"))
import novig  # noqa: E402
import scan  # noqa: E402
import sgp  # noqa: E402

OPP = os.path.join(HERE, "..", "..", "..", "public", "data", "nfl_opp_correlations.json")
FLIP = {"dog": "fav", "fav": "dog", "even": "even"}


def implied_r(q, a, b):
    """The copula r at which legs a and b hit together q of the time."""
    lo, hi = -0.95, 0.95
    for _ in range(30):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if sgp.joint(mid, a, b) < q else (lo, mid)
    return (lo + hi) / 2


def opp_r(D, ra, rb, sa, sb, side):
    """(r to price at, fitted r) for a on one team and b on the other: the cell for
    a's team's side of the spread where there is one, else all games; less one se."""
    for want in ((side, "all") if side else ("all",)):
        for e in D["rows"]:
            if (e["a"], e["b"], e["sa"], e["sb"]) == (ra, rb, sa, sb) and e["side"] == want:
                return e["r"] - e["se"], e["r"]
            if (e["a"], e["b"], e["sa"], e["sb"]) == (rb, ra, sb, sa) and e["side"] == (FLIP.get(want) if want != "all" else "all"):
                return e["r"] - e["se"], e["r"]
    return None, None


def slips(within=None):
    D = json.load(open(OPP))
    a = argparse.Namespace(max_spread=novig.MAX_SPREAD, events=None)
    _, events, people, vol = scan.nfl_slate(a, True)
    edges = D["roles"]["edges"]
    last = lambda p: p["name"].split(" ", 1)[-1]   # noqa: E731
    out = []
    for eid, sides in people.items():
        if len(sides) != 2:
            continue
        (t1, p1), (t2, p2) = sides.items()
        if min(s for _, _, s in p1 + p2) / 1000 - time.time() < 900:
            continue   # started, or about to
        if within and min(s for _, _, s in p1 + p2) / 1000 - time.time() > within * 3600:
            continue   # --within: a later game
        ev = events.get(eid) or {}

        def cast(ps):
            role = {x[0]["athlete_id"]: scan.nfl_mate_role(x[0], vol, edges) for x in ps}
            recv = sorted((x for x in ps if (role[x[0]["athlete_id"]] or " ")[0] == "R" and "yds" in x[1]), key=lambda x: -x[1]["yds"]["line"])[:3]
            backs = sorted((x for x in ps if (role[x[0]["athlete_id"]] or " ")[0] == "B" and "ryds" in x[1]), key=lambda x: -x[1]["ryds"]["line"])[:2]
            qb = [x for x in ps if x[0]["group"] == "QB" and "pyds" in x[1]][:1]
            return role, recv, backs, qb

        c1, c2 = cast(p1), cast(p2)
        pairs = []   # (first, second, first's role, second's, stats, first's team)
        for (ta, ca), (tb, cb) in (((t1, c1), (t2, c2)), ((t2, c2), (t1, c1))):
            for x in ca[2]:
                for y in cb[1]:
                    for st in (("ryds", "rec"), ("ryds", "yds")):
                        pairs.append((x, y, ca[0][x[0]["athlete_id"]], cb[0][y[0]["athlete_id"]], st, ta, "BR"))
        for x in c1[1][:2]:
            for y in c2[1][:2]:
                for st in (("yds", "yds"), ("rec", "rec")):
                    pairs.append((x, y, c1[0][x[0]["athlete_id"]], c2[0][y[0]["athlete_id"]], st, t1, "RR"))
        if c1[3] and c2[3]:
            pairs.append((c1[3][0], c2[3][0], "Q", "Q", ("pyds", "pyds"), t1, "QQ"))
        if c1[2] and c2[2]:
            x, y = c1[2][0], c2[2][0]
            pairs.append((x, y, c1[0][x[0]["athlete_id"]], c2[0][y[0]["athlete_id"]], ("ryds", "ryds"), t1, "BB"))
        for (pa, ma, starts), (pb, mb, _), ra, rb, (sa, sb), ta, kind in pairs:
            if sa not in ma or sb not in mb:
                continue
            side = scan.side_of(ev, ta) if kind in ("BR", "BB") else None
            r, fit = opp_r(D, ra, rb, sa, sb, side)
            if r is None:
                continue
            la, lb = scan.leg(sa, ma[sa], 1), scan.leg(sb, mb[sb], 1)
            la["text"], lb["text"] = f"{last(pa)} {scan.leg_text(la)}", f"{last(pb)} {scan.leg_text(lb)}"
            out.append({"kind": f"{kind} {sa}·{sb}", "roles": f"{ra}·{rb}", "side": side, "teams": f"{ta} v {t2 if ta == t1 else t1}",
                        "starts": starts, "legs": [la, lb], "label": f"{la['text']} · {lb['text']}", "r": r, "fit_r": fit,
                        "j": sgp.joint(r, la["p"], lb["p"]), "j0": la["p"] * lb["p"]})
    return out


def ask(c):
    q, why = novig.parlay([L["id"] for L in c["legs"]])
    if q is None:
        return None, why
    x = novig.slip_multiplier(q)
    a, b = c["legs"][0]["p"], c["legs"][1]["p"]
    return {"q": q, "x": x, "ev": c["j"] * x - 1, "ev0": c["j0"] * x - 1, "implied_r": implied_r(q, a, b),
            "lift": q / (a * b)}, None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--max", type=int, default=0, help="ask at most this many slips")
    ap.add_argument("--again", action="store_true", help="ask the +3% slips twice more")
    ap.add_argument("--within", type=float, default=None, help="only games starting within this many hours")
    ap.add_argument("--out", default=None, help="write every slip and quote here (JSON)")
    a = ap.parse_args()
    cs = slips(a.within)
    print(f"{len(cs)} slips on {len({c['teams'].split(' v ')[0] for c in cs})} teams", file=sys.stderr)
    if a.max:
        cs = cs[:a.max]
    done, why = [], collections.Counter()
    for i, c in enumerate(cs):
        got, w = ask(c)
        if got is None:
            why[w] += 1
            continue
        c.update(got)
        done.append(c)
        if i % 25 == 0:
            print(f"  {i}/{len(cs)} asked", file=sys.stderr)
    print(f"\n{len(done)} quoted; no quote: {dict(why)}")
    print(f"\n{'pairing':<16}{'n':>4}  {'Novig r: med':>12} {'min':>6} {'max':>6}   {'our r':>6}   {'EV med':>7} {'best':>7}  >0  >3%")
    by = collections.defaultdict(list)
    for c in done:
        by[c["kind"]].append(c)
    for k, v in sorted(by.items()):
        ir = [c["implied_r"] for c in v]
        ev = [c["ev"] for c in v]
        print(f"{k:<16}{len(v):>4}  {statistics.median(ir):>+12.2f} {min(ir):>+6.2f} {max(ir):>+6.2f}   "
              f"{statistics.median(c['r'] for c in v):>+6.2f}   {statistics.median(ev):>+7.1%} {max(ev):>+7.1%}"
              f"  {sum(e > 0 for e in ev):>2}  {sum(e > 0.03 for e in ev):>3}")
    best = sorted(done, key=lambda c: -c["ev"])
    print("\nBest:")
    for c in best[:25]:
        print(f"  {c['ev']:>+6.1%} (unrelated {c['ev0']:>+6.1%})  {c['x']:.2f}x  fair {sgp.american(c['j'])}  "
              f"Novig r {c['implied_r']:+.2f}, ours {c['r']:+.2f}  {c['teams']}  {c['roles']} {c['side'] or ''}  {c['label']}")
    if a.again:
        print("\nAsked again (twice, the legs read again):")
        fresh = {tuple(L["id"] for L in c["legs"]): c for c in slips(a.within)}
        for c in [c for c in best if c["ev"] > 0.03]:
            k = tuple(L["id"] for L in c["legs"])
            line = []
            for _ in range(2):
                n = fresh.get(k)
                got, w = ask(n) if n else (None, "a leg's line moved")
                line.append(f"{got['x']:.2f}x {got['ev']:+.1%}" if got else w)
            print(f"  {c['x']:.2f}x {c['ev']:+.1%} -> {' / '.join(line)}  {c['label']}")
    if a.out:
        json.dump(done, open(a.out, "w"), indent=1, default=str)


if __name__ == "__main__":
    main()
