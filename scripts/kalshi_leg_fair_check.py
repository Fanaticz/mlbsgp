#!/usr/bin/env python3
"""scan_kalshi.py --leg-fair: a Kalshi market's fair chance on its own (My bets: a leg from another game on a slip;
Max, 12-16, the Rockets to win added to the Heat 1H slip). Off a stand-in feed, no network, no key.
Expected final line: "KALSHI LEG FAIR CHECK PASS"."""
import io, json, os, sys
HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".claude", "skills", "nba-sgp-fv")
sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, "..", "nba-ast-pts-sgp"))
sys.argv = ["scan_kalshi.py", "--leg-fair"]
import scan_kalshi as K, scan  # noqa: E402
HOU = "KXNBAGAME-26DEC16MILHOU-HOU"
books = {HOU: (0.89, 0.90, 5000.0), "KXWIDE-X-Y": (0.40, 0.60, 100.0)}
scan.live_books.book = lambda src, mid: books.get(mid)
listed = {"KXREST-A-B": {"ticker": "KXREST-A-B", "status": "active", "yes_bid_dollars": "0.30", "yes_ask_dollars": "0.31", "yes_bid_size_fp": "900", "yes_ask_size_fp": "900"},
          "KXDONE-A-B": {"ticker": "KXDONE-A-B", "status": "finalized", "yes_bid_dollars": "0", "yes_ask_dollars": "0"}}
K.call = lambda *a, **k: (200, {"markets": [m for t, m in listed.items() if t in k.get("query", {}).get("tickers", "")]})
sys.stdin = io.StringIO(json.dumps([{"id": HOU, "yes": True}, {"id": HOU, "yes": False}, {"id": "KXWIDE-X-Y", "yes": True},
                                    {"id": "KXREST-A-B", "yes": True}, {"id": "KXDONE-A-B", "yes": True}, {"id": "KXGONE-A-B", "yes": True}]))
out = io.StringIO(); real = sys.stdout; sys.stdout = out
K.main()
sys.stdout = real
got = json.loads(out.getvalue().strip().splitlines()[-1])
fails = 0
def ok(c, what):
    global fails
    print(("ok   " if c else "FAIL ") + what)
    fails += not c
ok(len(got) == 6 and [g["id"] for g in got][0] == HOU, "one answer a leg, in order")
ok(abs(got[0]["p"] - K.sgp.devig_worst(0.90, 0.11)[0]) < 1e-6 and abs(got[0]["p"] - 0.891) < 0.001, f"the Rockets to win off the feed, 89 / 90, devigged worst case: {got[0]['p']:.4f}")
ok(abs(got[1]["p"] - K.sgp.devig_worst(0.11, 0.90)[0]) < 1e-6, f"its No: {got[1]['p']:.4f}")
ok("p" not in got[2] and "no tight book" in got[2]["why"], "a 20c-wide book: no fair")
ok(0.29 < got[3].get("p", 0) < 0.31, "not on the feed: Kalshi's listing")
ok("p" not in got[4] and "finalized" in got[4]["why"], "a settled market: no fair")
ok("p" not in got[5] and "no book" in got[5]["why"], "an unknown market: no fair")
print(f"{fails} FAILED" if fails else "KALSHI LEG FAIR CHECK PASS")
sys.exit(1 if fails else 0)
