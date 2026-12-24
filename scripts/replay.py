#!/usr/bin/env python3
"""A pricing idea tried on slips already settled (12-24; Max, to a replay: "Whatever you think").

Every slip the scans priced is kept with its legs' fair chances, the r it was joined at, the price each book offered and
how it ended. This prices the two-leg ones again with another r, or other leg chances, and says whether the idea would have
been nearer what happened. It changes nothing: not a price, not a stake, not a file.

  python3 scripts/replay.py --save /tmp/slips.json            the last 60 days off the app, kept to try more than one idea on
  python3 scripts/replay.py --file /tmp/slips.json --r "r*0.8"
  python3 scripts/replay.py --file /tmp/slips.json --r "r*0.8 if build=='pts3' else r" --lg nba --by build
  python3 scripts/replay.py --file /tmp/slips.json --fit      the one step on r that fits the older half best, tried on the newer
  python3 scripts/replay.py --file /tmp/slips.json --by pv    no idea: how each pricing version did (pricingVersion.js)

--r, --p1, --p2: a line of Python. It can use r, p1, p2 (the legs' chances), s1, s2 (their stats: 'pts', 'reb' ...),
d1, d2 ('over', 'under'), l1, l2 (their lines), lg, build, kind, book, abs, min, max.

How to read it:
  log loss  how far the chances were from what happened, lower is better. `z` is how sure the difference is, slips of one
            game counted as tied together: under 2 either way is noise.
  halves    the older and the newer half by game day. An idea is worth something when it wins in both. Try ten ideas and
            one looks good by luck: write every one tried in docs/RESEARCH.md, the losers too.
  plays     the slips that show +3% EV or better, at the price the book offered, one unit each, and what they returned.
            The slips a new r would find that no scan asked for are not here, so this is the plays kept and dropped.

Not in it: slips of three legs or more (only one r of theirs is kept), a slip with a pushed leg, and one whose kept chance
is not its legs joined at its kept r (counted, and left out).
"""
import argparse
import json
import math
import os
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
import sgp  # noqa: E402  joint: the app's own

APP = "https://big4bot.up.railway.app"
OFF = 0.004      # a kept chance further than this from its legs joined at its r was priced some other way
PLAY = 0.03
STEP = 2
SAFE = {"abs": abs, "min": min, "max": max, "math": math}


def fetch(app, days):
    h = {"User-Agent": "replay"}
    if os.environ.get("PAPER_READ_KEY"):
        h["x-paper-key"] = os.environ["PAPER_READ_KEY"]
    seen = {}
    for ago in range(0, days, STEP):      # a few days at a time: the server builds each answer in memory
        with urllib.request.urlopen(urllib.request.Request(f"{app}/api/slips/history?days={min(STEP, days - ago)}&ago={ago}", headers=h), timeout=170) as r:
            for s in json.loads(r.read())["slips"]:
                seen[s["id"]] = s
        print(f"  read back to {min(days, ago + STEP)} days: {len(seen):,} slips", file=sys.stderr, flush=True)
    return {"slips": list(seen.values())}


def flat(data, lg=None, build=None):
    """One dict a slip and book, at the book's last reading before the start; and what was left out."""
    best, out = {}, {"three legs or more": 0, "no result, or a leg with none": 0, "no legs' chances or r kept": 0, "priced another way": 0}
    for s in data["slips"]:
        b = s.get("build") or s.get("kind") or "?"
        if (lg and s.get("lg") != lg) or (build and b != build):
            continue
        legs, got = s.get("legs") or [], s.get("got") or []
        if len(legs) != 2:
            out["three legs or more"] += 1
            continue
        if s.get("res") not in ("won", "lost") or len(got) != 2 or any(not isinstance((g or {}).get("hit"), bool) for g in got):
            out["no result, or a leg with none"] += 1
            continue
        words = sorted(str(L.get("text") or (L.get("stat"), L.get("line"), L.get("side"))).lower() for L in legs)
        who = str(s.get("player") or "").lower()
        for c in s.get("last") or []:
            ps = c.get("legs_p") or []
            if len(ps) != 2 or not all(p and 0 < p < 1 for p in ps) or c.get("r") is None or not c.get("p") or not -0.999 < c["r"] < 0.999:
                out["no legs' chances or r kept"] += 1
                continue
            if abs(sgp.joint(c["r"], ps[0], ps[1]) - c["p"]) > OFF:
                out["priced another way"] += 1
                continue
            k = (s["lg"], s["day"], who, *words, c["book"])
            if k in best and best[k]["at"] >= c["at"]:
                continue
            A, B = legs
            best[k] = dict(at=c["at"], day=s["day"], lg=s["lg"], build=b, kind=s.get("kind") or "", book=c["book"], pv=c.get("pv") or "before 12-24",
                           r=c["r"], p1=ps[0], p2=ps[1], p=c["p"], x=c.get("x"), y=1 if s["res"] == "won" else 0,
                           s1=A.get("stat"), s2=B.get("stat"), d1=A.get("side"), d2=B.get("side"), l1=A.get("line"), l2=B.get("line"),
                           slip=k[:-1], game=(s["lg"], s["day"], str(s.get("game") or s.get("team") or who).lower()))
    return list(best.values()), out


def loss(p, y):
    p = min(1 - 1e-4, max(1e-4, p))
    return -math.log(p if y else 1 - p)


def newest(rows):
    """One reading a slip, whichever book's is newest: the chance is ours, the same slip on four books is one slip."""
    one = {}
    for o in rows:
        if o["slip"] not in one or o["at"] > one[o["slip"]]["at"]:
            one[o["slip"]] = o
    return list(one.values())


def versus(rows, q):
    """(slips, games, said, new says, hit, log loss as priced, new, z of the gain)"""
    n = len(rows)
    if not n:
        return None
    d = [loss(o["p"], o["y"]) - loss(o[q], o["y"]) for o in rows]
    mu, by = sum(d) / n, {}
    for o, v in zip(rows, d):
        by[o["game"]] = by.get(o["game"], 0) + v - mu
    var = sum(v * v for v in by.values())
    return (n, len(by), sum(o["p"] for o in rows) / n, sum(o[q] for o in rows) / n, sum(o["y"] for o in rows) / n,
            sum(loss(o["p"], o["y"]) for o in rows) / n, sum(loss(o[q], o["y"]) for o in rows) / n,
            mu * n / math.sqrt(var) if var > 0 and len(by) >= 5 else None)


def plays(rows, q):
    """The slips at +3% or better by chance q: (how many, EV shown, returned, its error)"""
    got = [(o[q] * o["x"] - 1, o["y"] * o["x"] - 1, o["game"]) for o in rows if o["x"] and o["x"] > 1 and o[q] * o["x"] - 1 >= PLAY]
    n = len(got)
    if not n:
        return 0, None, None, None
    roi, by = sum(g[1] for g in got) / n, {}
    for _, v, g in got:
        by[g] = by.get(g, 0) + v - roi
    return n, sum(g[0] for g in got) / n, roi, 1.96 * math.sqrt(sum(v * v for v in by.values())) / n


def price(rows, rule):
    """rule: {"r": code, "p1": code, "p2": code}. Writes o["q"], the new chance."""
    for o in rows:
        v = {k: eval(c, {"__builtins__": {}}, {**SAFE, **o}) for k, c in rule.items()} if rule else {}   # (the person at the keyboard's own line)
        if not v or all(abs(v[k] - o[k]) < 1e-12 for k in v):
            o["q"] = o["p"]
            continue
        r, a, b = (float(v.get(k, o[k])) for k in ("r", "p1", "p2"))
        o["q"] = sgp.joint(min(0.99, max(-0.99, r)), min(0.999, max(0.001, a)), min(0.999, max(0.001, b)))


def show(name, rows, new):
    t = versus(newest(rows), "q")
    if not t:
        return
    n, g, said, says, hit, a, b, z = t
    line = f"{name[:26]:26} {n:7,} {g:5} {100 * said:6.1f}%"
    print(line + (f" {100 * says:6.1f}%" if new else "") + f" {100 * hit:6.1f}% {a:9.5f}" + (f" {b:9.5f} {'  n/a' if z is None else f'{z:+5.1f}'}" if new else ""))


def money(name, rows, q):
    n, ev, roi, pm = plays(rows, q)
    print(f"  {name:10} {n:7,} plays" + (f", showed {100 * ev:+.1f}%, returned {100 * roi:+.1f}% (± {100 * pm:.1f})" if n else ""))


def halves(rows):
    days = sorted({o["day"] for o in rows})
    cum, seen, cut = len(rows) / 2, 0, days[-1]
    count = {}
    for o in rows:
        count[o["day"]] = count.get(o["day"], 0) + 1
    for d in days:
        if seen >= cum:
            cut = d
            break
        seen += count[d]
    return [o for o in rows if o["day"] < cut], [o for o in rows if o["day"] >= cut], cut


def main():
    ap = argparse.ArgumentParser(description="A pricing idea tried on slips already settled. Changes nothing.")
    ap.add_argument("--app", default=APP)
    ap.add_argument("--days", type=int, default=60, help="how far back; --save once and try ideas on the file, not on the app each time")
    ap.add_argument("--file", help="slips kept by --save, in place of the app")
    ap.add_argument("--save", help="keep what the app gave here")
    ap.add_argument("--r")
    ap.add_argument("--p1")
    ap.add_argument("--p2")
    ap.add_argument("--lg")
    ap.add_argument("--build")
    ap.add_argument("--by", choices=["lg", "build", "book", "pv"], default="lg")
    ap.add_argument("--fit", action="store_true")
    a = ap.parse_args()
    if a.file:
        with open(a.file, encoding="utf-8") as f:
            data = json.load(f)
    else:
        data = fetch(a.app.rstrip("/"), a.days)
        if a.save:
            with open(a.save, "w", encoding="utf-8") as f:
                json.dump(data, f)
            print(f"{len(data['slips']):,} slips kept in {a.save}")
            if not (a.r or a.p1 or a.p2 or a.fit):
                return 0
    rows, out = flat(data, a.lg, a.build)
    if not rows:
        print("no settled two-leg slip with these filters")
        return 1
    print(f"{len(newest(rows)):,} two-leg slips, {len(rows):,} readings with each book's own ({min(o['day'] for o in rows)} to {max(o['day'] for o in rows)}). "
          "Left out: " + ", ".join(f"{v:,} {k}" for k, v in out.items() if v))
    old, late, cut = halves(rows)
    if a.fit:
        tries = [0, 0.25, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.5]
        one, best = newest(old), None
        one = one[::max(1, len(one) // 20000)]
        for k in tries:
            price(one, {"r": compile(f"r*{k}", "r", "eval")})
            v = sum(loss(o["q"], o["y"]) for o in one) / len(one)
            print(f"  r x {k:<4} log loss {v:.5f} on {len(one):,} slips before {cut}")
            if best is None or v < best[0]:
                best = (v, k)
        if best[1] == 1:
            print("The older half likes r as it is best. Nothing to try.")
            return 0
        a.r = f"r*{best[1]}"
        print(f"The older half likes r x {best[1]} best. That on every slip; only the newer half is a test of it:")
    rule = {k: compile(v, k, "eval") for k, v in (("r", a.r), ("p1", a.p1), ("p2", a.p2)) if v}
    price(rows, rule)
    new = bool(rule)
    if new:
        print("Idea: " + ", ".join(f"{k} = {v}" for k, v in (("r", a.r), ("p1", a.p1), ("p2", a.p2)) if v))
    print(f"\n{'':26} {'slips':>7} {'games':>5} {'said':>7}" + (f" {'new':>7}" if new else "") + f" {'hit':>7} {'log loss':>9}" + (f" {'new':>9} {'z':>5}" if new else ""))
    show("All", rows, new)
    show(f"before {cut}", old, new)
    show(f"from {cut}", late, new)
    groups = {}
    for o in rows:
        groups.setdefault(o[a.by], []).append(o)
    for k, v in sorted(groups.items(), key=lambda kv: -len(kv[1]))[:25]:
        show(f"{k}", v, new)
    print("\nAt +3% EV or better, at the price offered, one unit each:")
    money("as priced", rows, "p")
    if new:
        money("the idea", rows, "q")
        z = [versus(newest(h), "q") for h in (old, late)]
        zs = [t[7] if t else None for t in z]
        if all(o["q"] == o["p"] for o in rows):
            print("\nThe idea moves no slip.")
        elif any(v is None for v in zs):
            print("\nToo few games to say.")
        elif all(v >= 2 for v in zs):
            print("\nNearer what happened in both halves. Worth showing Max; a pricing change is his call.")
        elif all(v <= -2 for v in zs):
            print("\nFurther from what happened in both halves. The pricing as it is does better.")
        else:
            print("\nNot settled: the two halves do not both say so.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
