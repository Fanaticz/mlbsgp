#!/usr/bin/env python3
"""The size Kalshi's makers are asked for (Max, 12-11: "Could we up the ask to $500? Things die fast"):
scan_kalshi.ask() sizes each request for quote at scan_kalshi.STAKE ($500; it was $100) on a pass, a ↻ and Fetch PM
(scan_books asks Kalshi at K.STAKE, Polymarket still at $100). A key Kalshi turns away at that size for its
balance is asked at $100 once. The row carries ask_usd, the dollars its price was asked for.
Kalshi is stood in for by a stub of call() and open_rfq(); no network, no key.
Expected final line: "ALL KALSHI ASK SIZE CHECKS PASS"
"""
import argparse, os, sys, tempfile, time

os.environ.setdefault("NBA_DATA_DIR", tempfile.mkdtemp())
os.environ.pop("KALSHI_ASK_USD", None)
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".claude", "skills", "nba-sgp-fv"))
FAIL = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        FAIL.append(what)


import scan_kalshi as K  # noqa: E402

asked = []


def run(refuse_big):
    asked.clear()

    def call(method, path, body=None, query=None, **kw):
        if method == "POST" and path.startswith("/multivariate_event_collections/"):
            return 200, {"market_ticker": "KXCOMBO-1"}
        if method == "GET" and path == "/communications/quotes":
            return 200, {"quotes": [{"id": "q1", "status": "open", "no_bid_dollars": "0.70", "creator_id": "m"}]}
        return 200, {}

    def open_rfq(ticker, stake, older=0):
        asked.append(stake)
        if refuse_big and stake > 100:
            return 400, {"code": "insufficient_balance", "message": "insufficient balance"}
        return 201, {"id": "r1"}

    K.call, K.open_rfq = call, open_rfq
    K.note_created = lambda *x: None
    real = time.sleep
    time.sleep = lambda s: None
    try:
        c = {"j": 0.30, "key": "k", "legs": [{"id": "M1", "event": "E1", "yes": True}, {"id": "M2", "event": "E2", "yes": True}]}
        yes, why = K.ask(c, argparse.Namespace(stake=K.STAKE, wait=3.0, polls=2), fresh=True)
    finally:
        time.sleep = real
    return c, yes, why


ok(K.STAKE == 500.0, f"STAKE is $500 ({K.STAKE})")
src = open(K.__file__).read()
ok('default=STAKE, help="dollars each request for quote' in src, "--stake defaults to STAKE (a pass and ↻)")
books = open(os.path.join(os.path.dirname(K.__file__), "scan_books.py")).read()
ok("stake=K.STAKE" in books, "Fetch PM asks Kalshi at K.STAKE")
ok("ASK = argparse.Namespace(stake=100.0" in books, "Fetch PM still asks Polymarket at $100")

c, yes, why = run(False)
ok(asked == [500.0], f"asked once at $500 ({asked})")
ok(yes is not None and abs(yes - 0.30) < 1e-9, f"priced at the maker's 0.30 ({yes}, {why})")
ok(c.get("ask_usd") == 500.0, f"row says $500 ({c.get('ask_usd')})")

c, yes, why = run(True)
ok(asked == [500.0, 100.0], f"a balance refusal at $500 is asked again at $100 ({asked})")
ok(yes is not None and c.get("ask_usd") == 100.0, f"priced, and the row says $100 ({c.get('ask_usd')}, {why})")

print("ALL KALSHI ASK SIZE CHECKS PASS" if not FAIL else f"{len(FAIL)} FAILED")
sys.exit(1 if FAIL else 0)
