#!/usr/bin/env python3
"""A double-double priced again every minute (Max, 12-9: "it should be 2 of the 3 10+"; "just make those live as
well"): leg_refresh.price_dd, and legFair.js giving the leg a key and the refresh what it needs. No network, no key:
each book's read (leg_refresh.price_prop) is stood in for.

  1. The market under what 2 of his 10+ points, rebounds and assists make: the market's Yes and No.
  2. The 10+ lines make less: the Yes is that (price.dd_reconcile, as a pass), on his stats' r's; the No the market's.
     That is P(2 of the 3 at 10+): with no r it is the exact 2-of-3 sum.
  3. A 10+ line the books don't have now: the pass's chance for it (leg_watch's dd.tens).
  4. No r's on the row, or a 10+ chance missing everywhere: the market stands. No market: nothing (the pass's stands).
  5. Each 10+ line is read with the same price_prop, at 9.5 Over, on the same player.
  6. legFair.js: a double-double leg is keyed nba|player|dd|0.5, Yes as Over, its No kept as Under; watch() hands the
     refresh the row's r's and 10+ chances; leg_refresh.py reads pts, reb and ast in the same catalog read.
Expected final line: "ALL LEG REFRESH DD CHECKS PASS"
"""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SKILL = os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv")
sys.path.insert(0, SKILL)
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-ast-pts-sgp"))
os.environ.setdefault("NOVIG_LIVE", "0")
import leg_refresh  # noqa: E402
import novig  # noqa: E402
import price  # noqa: E402
import sgp  # noqa: E402

REAL = leg_refresh.price_prop

n, bad = 0, 0


def ok(c, m):
    global n, bad
    n += 1
    if not c:
        bad += 1
    print(("ok   " if c else "FAIL ") + m)


near = lambda a, b, t=1e-5: a is not None and b is not None and abs(a - b) < t   # noqa: E731
BOOKS, ASKED = {}, []


def fake(leg, run, stats):
    ASKED.append((leg["player"], leg["stat"], float(leg["line"])))
    got = BOOKS.get((leg["stat"], float(leg["line"])))
    return (dict(got), "kalshi+novig") if got else None


leg_refresh.price_prop = fake
PAIR = {"pts,reb": 0.24, "pts,ast": 0.12, "reb,ast": 0.19, "pts,tpm": 0.5}
rfun = lambda x, y: PAIR[",".join(sorted((x, y), key=price.ORDER.index))]   # noqa: E731
LEG = {"sport": "nba", "player": "Jalen Johnson", "stat": "dd", "line": 0.5, "sides": ["over", "under"],
       "dd": {"pair": PAIR, "tens": {"pts": 0.9, "reb": 0.5, "ast": 0.2}}}

# 1. the 10+ lines make more than the market: the market
BOOKS.clear()
BOOKS.update({("dd", 0.5): {"over": 0.46, "under": 0.53}, ("pts", 9.5): {"over": 0.96}, ("reb", 9.5): {"over": 0.56},
              ("ast", 9.5): {"over": 0.16}})
built = price.dd_joint({"pts": 0.96, "reb": 0.56, "ast": 0.16}, rfun)
got, src = leg_refresh.price_dd(dict(LEG), None, ())
ok(built > 0.46 and near(got["over"], 0.46) and near(got["under"], 0.53) and src == "kalshi+novig",
   f"the market under 2 of his 10+ lines ({built:.3f}): Yes and No the market's ({got})")

# 2. the 10+ lines make less: the Yes is what they make
BOOKS[("reb", 9.5)] = {"over": 0.30}
built = price.dd_joint({"pts": 0.96, "reb": 0.30, "ast": 0.16}, rfun)
got, _ = leg_refresh.price_dd(dict(LEG), None, ())
ok(built < 0.46 and near(got["over"], built) and near(got["under"], 0.53),
   f"the 10+ lines make less ({built:.4f}): the Yes is that, the No the market's ({got})")
a, b, c = 0.96, 0.30, 0.16
ok(near(price.dd_joint({"pts": a, "reb": b, "ast": c}, lambda x, y: 0.0), a * b + a * c + b * c - 2 * a * b * c),
   "... which is 2 of the 3 at 10+: with no r, the exact 2-of-3 sum")

# 3. a 10+ line the books don't have now: the pass's
del BOOKS[("ast", 9.5)]
built = price.dd_joint({"pts": 0.96, "reb": 0.30, "ast": 0.2}, rfun)
got, _ = leg_refresh.price_dd(dict(LEG), None, ())
ok(near(got["over"], min(0.46, built)), f"a 10+ line unread now: the pass's chance for it ({got['over']:.4f})")

# 4. no r's, a 10+ chance nowhere, no market
got, _ = leg_refresh.price_dd(dict(LEG, dd={}), None, ())
ok(near(got["over"], 0.46), "no r's from the row: the market stands")
got, _ = leg_refresh.price_dd(dict(LEG, dd={"pair": PAIR, "tens": {"pts": 0.9, "reb": 0.5}}), None, ())
ok(near(got["over"], 0.46), "a 10+ chance missing everywhere: the market stands")
del BOOKS[("dd", 0.5)]
ok(leg_refresh.price_dd(dict(LEG), None, ()) is None, "no market on the books: nothing (the pass's value stands)")

# 5. what was asked
BOOKS[("dd", 0.5)] = {"over": 0.46, "under": 0.53}
ASKED.clear()
leg_refresh.price_dd(dict(LEG), None, ())
ok(ASKED == [("Jalen Johnson", "dd", 0.5), ("Jalen Johnson", "pts", 9.5), ("Jalen Johnson", "reb", 9.5), ("Jalen Johnson", "ast", 9.5)],
   f"the market, then his 10+ points, rebounds and assists at 9.5 ({ASKED})")

# 6. legFair.js and leg_refresh.py's catalog read
js = r"""
const LF = require(process.argv[1]);
const row = { player: 'Jalen Johnson', at: 100, kind: 'dd', dd_pair: { 'pts,reb': 0.24 }, dd_tens_raw: { pts: 0.9 }, dd_tens: { pts: 0.8 },
  legs: [{ stat: 'pra', line: 29.5, side: 'over', text: '30+ PRA', p: 0.5 },
         { stat: 'dd', line: 0.5, side: 'over', text: 'double-double', p: 0.46, no: 0.53 }] };
const k = LF.legKey('nba', row.legs[1], row, 1);
const idx = LF.build([{ league: 'kalshinba', sport: 'nba', row }]);
const w = LF.watch([{ league: 'kalshinba', sport: 'nba', row, book: 'kalshi' }]);
console.log(JSON.stringify({ k, e: idx.get(k), w: w[k] }));
"""
out = json.loads(subprocess.run(["node", "-e", js, os.path.join(HERE, "..", "legFair.js")], capture_output=True, text=True, check=True).stdout)
ok(out["k"] == "nba|jalen johnson|dd|0.5", f"legFair.js keys a double-double: {out['k']}")
ok(near(out["e"]["over"]["p"], 0.46) and near(out["e"]["under"]["p"], 0.53), "... its Yes as Over, its No kept as Under")
w = out["w"] or {}
ok(w.get("player") == "Jalen Johnson" and w.get("stat") == "dd" and sorted(w.get("sides") or []) == ["over", "under"]
   and w.get("dd") == {"pair": {"pts,reb": 0.24}, "tens": {"pts": 0.9}}, f"watch() hands the refresh the row's r's and 10+ chances (off the books): {w}")
src = open(os.path.join(SKILL, "leg_refresh.py")).read()
ok('stats[leg.get("sport")].update(("pts", "reb", "ast"))' in src and "price_dd if leg.get(\"stat\") == \"dd\"" in src,
   "leg_refresh.py reads pts, reb and ast in the same catalog read, and prices a dd leg with price_dd")

# 7. through the real price_prop: Novig's catalog stood in for, its double-double market and his 10+ lines
leg_refresh.price_prop, leg_refresh.live_books = REAL, None   # (Novig's book alone: no feed files here)


def mk(mid, typ, line, ob, ub):
    return {"marketId": mid, "eventId": "E1", "marketType": typ, "strike": line, "description": f"Jalen Johnson {line} {typ}",
            "volume": 1000, "startsTs": "2099-01-01T00:00:00Z",
            "outcomes": [{"outcomeId": mid + "-o", "name": f"Over {line}", "subjectId": "s1", "bid": {"price": ob, "qty": 800}},
                         {"outcomeId": mid + "-u", "name": f"Under {line}", "subjectId": "s1", "bid": {"price": ub, "qty": 800}}]}


CAT = [mk("d", "DOUBLE_DOUBLE", 0.5, 0.45, 0.52), mk("p", "POINTS", 9.5, 0.95, 0.03), mk("r", "REBOUNDS", 9.5, 0.29, 0.69),
       mk("a", "ASSISTS", 9.5, 0.15, 0.83)]
novig.fetch = lambda league="NBA", stats=(): [m for m in CAT if m["marketType"] in {novig.ALL_TYPES[s] for s in stats}]
run = leg_refresh.Run(0.05, 10 ** 12)
stats = {"dd", "pts", "reb", "ast"}
mo, mu = sgp.devig_worst(1 - 0.52, 1 - 0.45)
tens = {s: sgp.devig_worst(1 - u, 1 - o)[0] for s, o, u in (("pts", 0.95, 0.03), ("reb", 0.29, 0.69), ("ast", 0.15, 0.83))}
got = leg_refresh.price_dd(dict(LEG), run, stats)
ok(got is not None and near(got[0]["over"], min(mo, price.dd_joint(tens, rfun))) and near(got[0]["under"], mu, 1e-4),
   f"off Novig's catalog: the double-double's own book, held to 2 of his 10+ lines where they make less ({got})")

print(f"{n - bad} of {n} checks")
print("ALL LEG REFRESH DD CHECKS PASS" if not bad else f"{bad} LEG REFRESH DD CHECK(S) FAILED")
sys.exit(1 if bad else 0)
