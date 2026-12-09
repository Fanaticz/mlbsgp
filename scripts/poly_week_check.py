"""Polymarket's week of new combos (Max, 12-6: his own app's "Quote failed" on a new combo, "That's for sure it";
"Let's stick to 3,000"; "add a pause on all new combos", until Monday's reset).
scan_polymarket: CAP 3,000 a week from Monday 00:00 UTC; Auto-scan's passes (NV_POLY_ROOM) make no new combo past
CAP - room, but still price the combos they have had (known()); a 429 on a new combo is the week's limit (WEEK_FULL),
which pauses the scans' new combos until Monday (pause), and scan_books shows it at once, not asked again. Also
ProphetX's own words with a 400. No network, no key.
Expected final line: "ALL POLY WEEK CHECKS PASS"
"""
import argparse
import datetime as dt
import json
import os
import shutil
import sys
import tempfile
import time
import types

HERE = os.path.dirname(os.path.abspath(__file__))
D = tempfile.mkdtemp(prefix="poly-week-")
os.environ["NBA_DATA_DIR"] = D
os.environ.pop("KALSHI_ACCOUNT", None)
os.environ.pop("NV_POLY_ROOM", None)
os.environ.setdefault("POLYMARKET_KEY_ID", "stub")
os.environ.setdefault("POLYMARKET_SECRET_KEY", "stub")
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv"))
import scan_polymarket as P  # noqa: E402

fails = 0


def ok(c, what):
    global fails
    print(("ok   " if c else "FAIL ") + what)
    fails += 0 if c else 1


utc = lambda *a: dt.datetime(*a, tzinfo=dt.timezone.utc).timestamp()   # noqa: E731
ok(P.week_start(utc(2026, 12, 6, 23, 59)) == utc(2026, 11, 30), "Sunday 23:59 UTC: the week began Monday 11-30")
ok(P.week_start(utc(2026, 12, 7, 0, 0)) == utc(2026, 12, 7), "Monday 00:00 UTC: a new week")
ok(P.week_start(utc(2026, 12, 9, 15)) == utc(2026, 12, 7), "Wednesday: Monday's")

ws = P.week_start()
made = os.path.join(D, "polymarket_created.json")


def made_n(n, old=0):
    seen = {f"C{i}": ws + 60 + i for i in range(n)}
    seen.update({f"O{i}": ws - 3600 for i in range(old)})   # last week's: not counted
    json.dump(seen, open(made, "w"))


legs_new = [{"id": "a", "sell": False}, {"id": "b", "sell": True}]
legs_had = [{"id": "c", "sell": False}, {"id": "d", "sell": False}]
k_new, k_had = P.leg_key(legs_new), P.leg_key(legs_had)
ok(P.leg_key(list(reversed(legs_new))) == k_new, "a slip's key doesn't depend on the order of its legs")

made_n(800, old=500)
ok(P.week_made() == 800, f"this week's new combos only: {P.week_made()} (last week's 500 left out)")

os.environ["NV_POLY_ROOM"], os.environ["NV_POLY_CAP"] = "200", "1000"
ok(P.kept_back(k_new) is None, "a record begun this week (it doesn't know the week's combos): nothing held back")
json.dump({"since": ws - 86400, "legs": {k_had: ["SYMHAD", time.time()]}}, open(P._known_file(), "w"))
why = P.kept_back(k_new)
ok(bool(why) and "800 of the week's 1000" in why, f"800 made, 200 kept: a new combo is held back (\"{why}\")")
ok(P.kept_back(k_had) is None, "a combo it has had: still asked")
made_n(799)
ok(P.kept_back(k_new) is None, "799 made: a new combo is still made")
made_n(800)
os.environ.pop("NV_POLY_ROOM")
ok(P.kept_back(k_new) is None, "not an Auto-scan pass (no NV_POLY_ROOM): never held back")

# ---- ask(): held back before any call; a 429 on a new combo is the week's limit; a made combo is remembered ----
calls = []


def stub(answers):
    def call(method, path, body=None, query=None, signed=True, retry=True, patient=True):
        calls.append(path)
        return answers.get(path, (500, {}))
    P.call = call
    P._pace = lambda *a, **k: None


A = argparse.Namespace(stake=10, wait=0, polls=1)
ok(P.CAP == 3000, "the week's allowance is 3,000")
os.environ["NV_POLY_ROOM"] = "200"
stub({})
calls.clear()
p, why = P.ask({"legs": legs_new}, A)
ok(p is None and "kept for Fetch PM" in why and not calls, "an Auto-scan pass past the room: the new combo is not asked at all")
os.environ.pop("NV_POLY_ROOM")

ok(not P.paused(), "no pause before Polymarket says the week's are used")
pat = []
_call = None


def stub429():
    def call(method, path, body=None, query=None, signed=True, retry=True, patient=True):
        calls.append(path)
        pat.append(patient)
        return (429, {"message": "The server was unable to process your request."}) if path == "/v1/combos" else (500, {})
    P.call = call
    P._pace = lambda *a, **k: None


stub429()
p, why = P.ask({"legs": legs_new}, A)
ok(p is None and why == P.WEEK_FULL, f"a 429 on a new combo: the week's limit (\"{why[:60]}...\")")
u = P.paused()
ok(u == P.week_start() + 7 * 86400, "and the scans' new combos pause until next Monday 00:00 UTC")
ok(P.paused(u + 1) == 0, "the pause ends at Monday's reset")
p, why = P.ask({"legs": legs_had}, A)
ok(p is None and why.startswith("the combo was not created: 429"), "a 429 on a combo it has had: busy, as before")
os.environ["NV_POLY_PASS"] = "1"
pat.clear()
P.PAUSED_GAP_S = 0
p, why = P.ask({"legs": [{"id": "e", "sell": False}, {"id": "f", "sell": False}]}, A)
ok(p is None and why == P.PAUSED and pat == [False] * P.PAUSED_TRIES, f"paused, a scan's new combo: asked {len(pat)} times with no long waits, turned away as paused")
pat.clear()
p, why = P.ask({"legs": [{"id": "e", "sell": False}, {"id": "f", "sell": False}]}, A)
ok(p is None and why == P.PAUSED and pat == [], "and within the hour it is not asked again")
ok(not P.turned(P.leg_key([{"id": "e"}, {"id": "f"}]), now=time.time() + P.TURNED_S + 1), "after the hour it is asked again")
# (Max, 12-6: "Poly can still run combos if has built"): a combo that exists, met by the once-a-second limit first
seq = [(429, {"message": "Too Many Requests"}), (200, {"combo": {"id": "SYMBUSY", "state": "INSTRUMENT_STATE_OPEN"}})]
def call_busy(method, path, body=None, query=None, signed=True, retry=True, patient=True):
    pat.append(patient)
    return seq.pop(0) if path == "/v1/combos" and seq else (500, {})
P.call = call_busy
pat.clear()
p, why = P.ask({"legs": [{"id": "x", "sell": False}, {"id": "y", "sell": False}]}, A)
ok(why != P.PAUSED and P.known()["legs"].get(P.leg_key([{"id": "x"}, {"id": "y"}]), [None])[0] == "SYMBUSY",
   f"paused, a combo that exists but met the once-a-second limit: asked again and found ({why})")
pat.clear()
stub({"/v1/combos": (200, {"combo": {"id": "SYMOLD", "state": "INSTRUMENT_STATE_OPEN"}})})
p, why = P.ask({"legs": [{"id": "g", "sell": False}, {"id": "h", "sell": False}]}, A)
ok(P.known()["legs"].get(P.leg_key([{"id": "g"}, {"id": "h"}]), [None])[0] == "SYMOLD", "paused, a combo that exists still comes back (and is priced)")
os.environ.pop("NV_POLY_PASS")
stub429()
pat.clear()
P.ask({"legs": [{"id": "e", "sell": False}, {"id": "f", "sell": False}]}, A)
ok(pat == [True], "Fetch PM (not a scan) is not paused: it asks with the usual waits")

stub({"/v1/combos": (200, {"combo": {"id": "SYMNEW", "state": "INSTRUMENT_STATE_OPEN"}})})
P.ask({"legs": legs_new}, A)
ok(P.known()["legs"].get(k_new, [None])[0] == "SYMNEW", "a combo Polymarket gave is remembered for the passes")

# ---- scan_books: the week's limit is shown at once, soft and marked again (the pages say "week's limit") ----
import scan_books as SB  # noqa: E402
n = []


def ask_full(c, a):
    n.append(1)
    return None, P.WEEK_FULL


P.ask = ask_full
SB.T0 = time.time()
row = {"player": "Jonah Coleman", "legs": legs_new, "url": None}
e = SB.price(row, "polymarket", "nfl", ["polymarket"])["polymarket"]
ok(e.get("again") and e.get("soft") and "new combos" in e["why"] and len(n) == 1, f"Fetch PM: the week's limit, asked once ({len(n)}), \"{e['why'][:50]}...\"")

# ---- ProphetX: its own words with a 400 ----
X = types.ModuleType("scan_prophetx")
X._LAST, X._SAID = {}, {"st": 400, "body": "{'error': 'invalid_line_id'}"}
X.slip_x = lambda g: g
X.STAKE = 500.0   # the real one's fill (12-8); scan_books asks with it
X.ask = lambda c, stake: (None, "ProphetX won't combine these legs")
sys.modules["scan_prophetx"] = X
pxrow = {"player": "Jonah Coleman", "event": 1, "legs": [{"id": "a", "market": 1, "line": 19.5, "side": "over"}, {"id": "b", "market": 2, "line": 2.5, "side": "over"}]}
e = SB.price(pxrow, "prophetx", "nfl", ["prophetx"])["prophetx"]
ok("invalid_line_id" in e["why"] and "400" in e["why"], f"ProphetX's 400 is named in the log: \"{e['why']}\"")

shutil.rmtree(D, ignore_errors=True)
print(f"{fails} POLY WEEK CHECK(S) FAILED" if fails else "ALL POLY WEEK CHECKS PASS")
sys.exit(1 if fails else 0)
