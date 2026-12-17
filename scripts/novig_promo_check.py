#!/usr/bin/env python3
"""The promo finder (.claude/skills/novig-promo/promo.py) off a made-up app and made-up Novig quotes: no network.
Expected final line: "ALL NOVIG PROMO CHECKS PASS"."""
import contextlib
import io
import os
import sys
import time

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "novig-promo"))
import promo  # noqa: E402
import novig  # noqa: E402

fails = 0


def ok(c, what):
    global fails
    fails += 0 if c else 1
    print(("ok   " if c else "FAIL ") + what)


# 1. the Parlay+ token is Novig's fee taken off: Max's two slips of 12-17, to the cent
ok(abs(novig.slip_multiplier(0.42) - 2.27) < 0.005 and abs(1 / 0.42 - 2.38) < 0.005, "1. 2.27x with the token is 2.38x (a 0.420 quote)")
ok(abs(novig.slip_multiplier(0.109) - 8.18) < 0.005 and abs(1 / 0.109 - 9.17) < 0.005, "... 8.18x is 9.17x (a 0.109 quote)")
ok(abs(promo.novig_quote_of(2.2729) - 0.42) < 1e-3, "... the quote read back off a slip's payout")
A = lambda **k: type("A", (), {"kind": "nofee", "boost": 0.0, **k})()  # noqa: E731
ok(abs(promo.promo_x(2.27, 2.38, A()) - 2.38) < 1e-9 and abs(promo.promo_x(3.5, 0, A(kind="boost", boost=25)) - 4.125) < 1e-9,
   "... a 25% profit boost on 3.5x pays 4.125x")
ok(promo.from_american("+250") == 3.5 and abs(promo.from_american("-110") - 1.9091) < 1e-3 and promo.from_american("") is None, "... American odds read")

# 2. a made-up app: one game's slips, simple and not
now = time.time()
st = (now + 3 * 3600) * 1000


def L(i, key, side, who, stat, line, p, text=""):
    return {"id": f"id{i}", "key": key, "side": side, "who": who, "stat": stat, "line": line, "p": p, "text": text}


def S(label, j, x, legs, game="SF @ LAC", at=now - 60, r=0.2, starts=st):
    return {"board": "nfl", "label": label, "game": game, "team": "", "starts": starts, "kind": "", "r": r, "j": j, "x": x, "ev": j * x - 1, "at": at, "legs": legs}


ML = L(1, "nfl|o|id1", "x", "", "win", 0, 0.30, "LAC moneyline")
TD = L(2, "nfl|omarion hampton|td|0.5", "over", "Omarion Hampton", "td", 0.5, 0.44, "1+ TD")
OV = L(3, "nfl|o|id3", "x", "", "over", 50.5, 0.51, "SF @ LAC Over 50.5")
ATT = L(4, "nfl|brock purdy|att|29.5", "over", "Brock Purdy", "att", 29.5, 0.45, "30+ PASS ATT")
LONG = L(5, "nfl|keaton mitchell|td|0.5", "over", "Keaton Mitchell", "td", 0.5, 0.08, "1+ TD")
ONE = L(6, "nfl|george kittle|yds|55.5", "under", "George Kittle", "yds", 55.5, 0.5, "U55.5 YDS")
OTHER = L(7, "nfl|o|id7", "x", "", "win", 0, 0.6, "DET moneyline")
SLIPS = [S("ml+td", 0.16, 5.5, [ML, TD]), S("ml+td old", 0.15, 5.4, [ML, TD], at=now - 900), S("ml+over", 0.16, 5.9, [ML, OV]),
         S("att", 0.25, 4.2, [ATT, OV]), S("long", 0.03, 30, [LONG, OV]), S("one book", 0.25, 3.9, [ONE, OV]),
         S("three", 0.1, 9, [ML, TD, OV]), S("other game", 0.3, 3.2, [OTHER, OV], game="NYG @ DET"),
         S("started", 0.3, 3.2, [TD, OV], starts=(now - 60) * 1000)]


def fv_leg(X, src=("kalshi", "novig"), live=True, size=2000):
    return {"key": X["key"], "side": X["side"], "live": live, "src": list(src), "books": {"novig": [X["p"] - .005, X["p"] + .005, X["p"] - .005, X["p"] + .005, size, 0.5]}}


FV = {"legs": [fv_leg(ML), fv_leg(TD, size=100), fv_leg(OV), fv_leg(ATT), fv_leg(LONG), fv_leg(ONE, src=("novig",)), fv_leg(OTHER)]}
promo.get_json = lambda url: ({"now": now, "slips": [dict(s, legs=[dict(x) for x in s["legs"]]) for s in SLIPS]} if "novig-slips" in url else FV)
ASKED = []
QUOTES = {"id1,id2": 0.165, "id1,id3": 0.185}   # ml+td: fair 0.16 against 0.165; ml+over: 0.16 against 0.185


def parlay(ids):
    ASKED.append(",".join(ids))
    q = QUOTES.get(",".join(ids))
    return (q, None) if q else (None, "no price")


novig.parlay = parlay


def run(*argv):
    ASKED.clear()
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        code = promo.main(list(argv))
    return code, out.getvalue(), err.getvalue()


code, out, err = run("--league", "nfl", "--game", "SF @ LAC", "--app", "http://app", "--min-ev", "-50")
rows = [r for r in out.splitlines() if r.startswith("| ") and "---" not in r][1:]
ok(code == 0 and sorted(ASKED) == ["id1,id2", "id1,id3"], f"2. only the two simple slips of the game are asked, each once ({ASKED})")
ok("1 hard" in err and "1 band" in err and "1 books" in err and "1 legs" in err and "1 game" in err and "1 started" in err,
   "... left out: pass attempts, a 8% leg, a leg off one book, three legs, another game, a game under way")
ok(len(rows) == 2 and "LAC moneyline (30%) + Omarion Hampton anytime TD (44%)" in rows[0], "... the best first, the player's whole name in plain words")
c = [x.strip() for x in rows[0].strip("|").split("|")]
ev = 0.16 / 0.165 - 1
ok(c[0] == f"{ev * 100:+.1f}%" and c[5] == f"{1 / 0.165:.2f}x" and c[4] == f"{novig.slip_multiplier(0.165):.2f}x", f"... EV with the token is joint / quote - 1 ({c[0]}; {c[4]} becomes {c[5]})")
ok(c[7] == f"{1.03 / 0.16:.2f}x" and c[8] == f"${ev * 10:,.2f}" and c[9] == f"${ev * 250:,.0f}", f"... take down to {c[7]}, {c[8]} a person, {c[9]} for 25")
ok("(thin)" in c[12] and "(thin)" not in rows[1], "... Novig's own book under the group's $250 marked thin")
code, out, err = run("--league", "nfl", "--game", "SF @ LAC", "--app", "http://app")
ok("No simple slip" in out, "3. the default Min EV is 0: neither slip is +EV with the token: said in one line")
code, out, err = run("--league", "nfl", "--game", "SF @ LAC", "--app", "http://app", "--min-ev", "-50", "--kind", "boost", "--boost", "50", "--min-odds", "+450")
rows = [r for r in out.splitlines() if r.startswith("| ") and "---" not in r][1:]
x = novig.slip_multiplier(0.165)
ok(len(rows) == 1 and f"{1 + (x - 1) * 1.5:.2f}x" in rows[0], "4. a 50% boost with a +450 floor: the slip under +450 is left out, the other pays 1 + profit x 1.5")
code, out, err = run("--league", "nfl", "--markets", "any", "--min-legs", "2", "--max-legs", "3", "--app", "http://app", "--min-ev", "-90")
ok("id4,id3" in ASKED and "id1,id2,id3" in ASKED and "id7,id3" in ASKED, "5. --markets any, three legs and no --game: those slips are asked too")
code, out, err = run("--league", "nfl")
ok(code == 2 and not ASKED, "6. no --app: nothing is priced")
print(f"{fails} NOVIG PROMO CHECK(S) FAILED" if fails else "ALL NOVIG PROMO CHECKS PASS")
sys.exit(1 if fails else 0)
