"""scan_books.py when a book has the legs but turns the ask away (Max, 12-5: "I would think all books had this" / "Px has it":
Polymarket's "the combo was not created: 429" and ProphetX's "refused" showed as the dash that means "no price").

Stand-ins for scan_polymarket.ask and scan_prophetx.ask (no network, no key): a 429 / a refusal is asked again after
RETRY_GAP (0.05 s here) while RETRY_BEFORE allows; still turned away, the answer is soft and marked "again". A real
"no price" is neither. Expected final line: "ALL BOOKS BUSY CHECKS PASS"
"""
import os
import sys
import time
import types

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv"))
os.environ.setdefault("POLYMARKET_KEY_ID", "stub")
os.environ.setdefault("POLYMARKET_SECRET_KEY", "stub")
import scan_books as SB  # noqa: E402

fails = 0


def ok(c, what):
    global fails
    print(("ok   " if c else "FAIL ") + what)
    fails += 0 if c else 1


SB.RETRY_GAP = 0.05
row = {"player": "Jonah Coleman", "legs": [{"id": "a", "sell": False}, {"id": "b", "sell": False}], "url": None}

# ---- Polymarket: own-book row (no lookup), its ask answers in turn ----
P = types.ModuleType("scan_polymarket")
P.slip_x = lambda p: 1 / p
sys.modules["scan_polymarket"] = P


def poly(answers):
    calls = []

    def ask(c, a):
        calls.append(1)
        return answers[min(len(calls), len(answers)) - 1]
    P.ask = ask
    return calls


SB.T0 = time.time()
calls = poly([(None, "the combo was not created: 429 The server was unable to process your request."), (0.25, None)])
got = SB.on_polymarket(row, "polymarket", None, False)
ok(abs(got["x"] - 4.0) < 1e-9 and len(calls) == 2, f"Polymarket: a 429, then asked again and priced ({len(calls)} asks)")

SB.T0 = time.time()
calls = poly([(None, "the combo was not created: 429 too many")])
out = SB.price(row, "polymarket", "nba", ["polymarket"])
e = out["polymarket"]
ok(e.get("again") and e.get("soft") and "busy" in e["why"] and len(calls) == 1 + SB.RETRIES, f"Polymarket still 429: soft, again, asked {1 + SB.RETRIES} times at most, \"{e['why']}\" ({len(calls)} asks)")

SB.T0 = time.time() - SB.RETRY_BEFORE   # no time left: asked once
calls = poly([(None, "the combo was not created: 429 too many")])
SB.price(row, "polymarket", "nba", ["polymarket"])
ok(len(calls) == 1, "no time left before the server's limit: not asked again")

SB.T0 = time.time()
calls = poly([(None, "no maker answered")])
e = SB.price(row, "polymarket", "nba", ["polymarket"])["polymarket"]
ok(not e.get("again") and not e.get("soft") and len(calls) == 1, f"no maker: a plain no price, asked once (\"{e['why']}\")")

# ---- ProphetX: own-book row ----
X = types.ModuleType("scan_prophetx")
X._LAST = {}
X.STAKE = 500.0   # the real one's fill (12-8)
X.slip_x = lambda g: g
sys.modules["scan_prophetx"] = X
pxrow = {"player": "Jonah Coleman", "event": 1, "legs": [{"id": "a", "market": 1, "line": 19.5, "side": "over"}, {"id": "b", "market": 2, "line": 2.5, "side": "over"}]}


def px(answers, st):
    calls = []

    def ask(c, stake):
        assert stake == 500.0, stake   # Compare asks ProphetX at its own $500 fill (12-8)
        calls.append(1)
        X._LAST.update(st=st)
        return answers[min(len(calls), len(answers)) - 1]
    X.ask = ask
    return calls


SB.T0 = time.time()
calls = px([(None, "refused"), ((3.52,), None)], 403)
got = SB.on_prophetx(pxrow, "prophetx", None, False)
ok(got["x"] == 3.52 and len(calls) == 2, f"ProphetX: refused, then asked again and priced at 3.52x ({len(calls)} asks)")

SB.T0 = time.time()
calls = px([(None, "refused")], 403)
e = SB.price(pxrow, "prophetx", "nfl", ["prophetx"])["prophetx"]
ok(e.get("again") and e.get("soft") and "403" in e["why"] and len(calls) == 1 + SB.RETRIES, f"ProphetX still refused: soft, again, the status named, {len(calls)} asks (\"{e['why']}\")")

SB.T0 = time.time()
calls = px([(None, "ProphetX won't combine these legs")], 400)
e = SB.price(pxrow, "prophetx", "nfl", ["prophetx"])["prophetx"]
ok(not e.get("again") and len(calls) == 1, "won't combine: a plain no price, asked once")

print(f"{fails} BOOKS BUSY CHECK(S) FAILED" if fails else "ALL BOOKS BUSY CHECKS PASS")
sys.exit(1 if fails else 0)
