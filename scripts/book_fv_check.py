#!/usr/bin/env python3
"""The sportsbooks' price on a college game line, in its fair value (Max, 12-17: "i think for far our games, like CFB,
its a good help for FV, where the liquidity might be low on PMs"; "yes, build it"). No network, no key.

  1. book_util.line_fair's "books" entry: counted beside a thin book, weighed by the one rule; not beside a deep book;
     not where it is 0.15 or more from the exchanges' own fair; never alone; with none, the answer is what it was.
  2. book_fv.book: reads book_lines.json by Novig's outcome id; nothing from an old file, an id not in it, or BOOK_FV=0.
  3. scan.two_way: a Novig market whose outcomes are in the file is priced with the books and says so (fvb "books");
     any other market is priced as before, to the digit.

Expected final line: "BOOK FV CHECKS PASS"
"""
import json
import os
import sys
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
D = tempfile.mkdtemp(prefix="book-fv-")
os.environ.update({"NBA_DATA_DIR": D, "NOVIG_LIVE": "0", "BOOK_LIVE": "0"})
os.environ.pop("NOVIG_LIVE_DIR", None)
os.environ.pop("BOOK_FV", None)

import book_fv  # noqa: E402
import book_util  # noqa: E402
import scan  # noqa: E402

fails = 0


def ok(c, what):
    global fails
    print(("ok   " if c else "FAIL ") + what)
    fails += 0 if c else 1


def put(legs, age_s=0):
    with open(os.path.join(D, "book_lines.json"), "w") as f:
        json.dump({"at": (time.time() - age_s) * 1000, "legs": legs}, f)
    book_fv._C["stamp"] = None


# ---- 1. the rule
lf = book_util.line_fair
thin = ("novig", 0.46, 0.52, 120)     # 6c wide, $120 on its thinner side
deep = ("novig", 0.46, 0.52, 900)
sb = ("books", 0.56, 0.045, 500.0)
base, nm = lf([thin], 1.0, 0.05), []
got = lf([thin, sb], 1.0, 0.05, nm)
wn, wb = (120 / 500) / 0.06, 1 / 0.045
want = (wn * base[0] + wb * 0.56) / (wn + wb)
ok(abs(got[0] - want) < 1e-9 and base[0] < got[0] < 0.56, f"a thin Novig book and the books: averaged by size over width ({base[0]:.4f} alone, {got[0]:.4f} with the books at 0.56)")
ok(nm == ["novig", "books"] and got[3] == "both", f"the books are named among those counted, src both ({nm}, {got[3]})")
nm = []
ok(lf([deep, sb], 1.0, 0.05, nm) == lf([deep], 1.0, 0.05) and nm == ["novig"], "a deep book on the line: the books are not counted")
far = ("books", base[0] + 0.16, 0.045, 500.0)
ok(lf([thin, far], 1.0, 0.05) == base, "the books 0.16 from the exchanges' fair: a wrong read, not counted")
ok(lf([sb], 1.0, 0.05) is None, "the books alone, no exchange book: no fair (never a leg off the sportsbooks alone)")
kal = ("kalshi", 0.47, 0.50, 200)
both = lf([thin, kal], 1.0, 0.05)
got = lf([thin, kal, sb], 1.0, 0.05, nm)
ok(nm == ["novig", "kalshi", "books"] and both[0] < got[0] < 0.56, f"two thin exchange books and the books: all three counted ({both[0]:.4f} -> {got[0]:.4f})")
ok(lf([thin, ("kalshi", 0.47, 0.50, 800), sb], 1.0, 0.05) == lf([thin, ("kalshi", 0.47, 0.50, 800)], 1.0, 0.05), "a deep exchange book beside a thin Novig one: the books are not counted")

# ---- 2. the file
A, B = "00000001-aaaa-4bbb-8ccc-000000000001", "00000002-aaaa-4bbb-8ccc-000000000002"
put({A: {"p": 0.56, "w": 0.045, "n": 2, "bk": ["fd", "pin"], "at": 1}, B: {"p": 0.41, "w": 0.045, "n": 2, "bk": ["fd", "pin"], "at": 1}})
ok(book_fv.book(A) == ("books", 0.56, 0.045, 500.0) and book_fv.book("nope") is None and book_fv.book(None) is None, "an outcome in the file is the books' entry; one not in it is none")
os.environ["BOOK_FV"] = "0"
ok(book_fv.book(A) is None, "BOOK_FV=0: none")
os.environ.pop("BOOK_FV")
put({A: {"p": 0.56, "w": 0.045}}, age_s=400)
ok(book_fv.book(A) is None, "a file the server has not written for over 3 minutes: none")

# ---- 3. a pass's price
mk = lambda ids: {"description": "Total", "strike": 141.5, "volume": 0, "marketType": "TOTAL",   # noqa: E731
                  "outcomes": [{"outcomeId": ids[0], "name": "Over 141.5", "bid": {"price": 0.46, "qty": 120}},
                               {"outcomeId": ids[1], "name": "Under 141.5", "bid": {"price": 0.48, "qty": 150}}]}
put({})
plain = scan.two_way(mk((A, B)))
put({A: {"p": 0.56, "w": 0.045, "n": 2, "bk": ["fd", "pin"], "at": 1}, B: {"p": 0.41, "w": 0.045, "n": 2, "bk": ["fd", "pin"], "at": 1}})
t = scan.two_way(mk((A, B)))
other = scan.two_way(mk(("x1", "x2")))
ok(plain["fvb"] == (["novig"], ["novig"]) and plain["sb"] == (None, None), "no entry for the market: Novig's book alone, as before")
ok(plain["p"][0] < t["p"][0] < 0.56 and 0.41 < t["p"][1] < plain["p"][1], f"its outcomes in the file: each side between Novig's and the books' (Over {plain['p'][0]:.4f} -> {t['p'][0]:.4f}, Under {plain['p'][1]:.4f} -> {t['p'][1]:.4f})")
ok(t["fvb"] == (["books", "novig"], ["books", "novig"]) and t["spread"] == plain["spread"], "it says so (fvb), and the line is no tighter for it: which lines count is as it was")
ok(other["p"] == plain["p"] and other["fvb"] == plain["fvb"], "another market in the same pass is priced as before, to the digit")
names = []
ok(scan.ex_p({}, t, 0, names) == t["p"][0] and names == ["books", "novig"], "a refair of the leg reads the same price and books")

print("BOOK FV CHECKS PASS" if not fails else f"{fails} BOOK FV CHECK(S) FAILED")
sys.exit(1 if fails else 0)
