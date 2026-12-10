#!/usr/bin/env python3
"""Polymarket's combo taker fee and the API rebate (scan_polymarket.fee, rebate, net_fee, slip_x).

Checks the curve against Polymarket's own numbers: the docs' combo examples (100 at 10c, $1.02; 100 at 25c,
$1.78), the 12-11 term against the email's table per 100 contracts, the term starting at 1:00 PM ET 12-11
(18:00 UTC), and no rebate counted unless POLY_API_REBATE sets one (Max, 12-10). No network, no key."""
import calendar, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".claude", "skills", "nba-sgp-fv"))
os.environ.pop("POLY_API_REBATE", None)
import scan_polymarket as P

bad = 0
def ok(c, what):
    global bad
    print(("ok   " if c else "FAIL ") + what)
    bad += 0 if c else 1

utc = lambda *t: calendar.timegm(t + (0,) * (6 - len(t)))
BEFORE, AFTER = utc(2026, 12, 11, 17, 59, 59), utc(2026, 12, 11, 18, 0, 0)
ok(round(100 * P.fee(0.10, BEFORE), 2) == 1.02 and round(100 * P.fee(0.25, BEFORE), 2) == 1.78, "the docs' combo examples: $1.02 at 10c, $1.78 at 25c (100 contracts)")
email = {0.50: 0.06, 0.70: 0.73, 0.80: 1.61, 0.90: 2.32, 0.95: 1.89, 0.99: 0.55}
ok(all(round(100 * (P.fee(p, AFTER) - P.fee(p, BEFORE)), 2) == v for p, v in email.items()), "the 12-11 term matches the email's table on 100 contracts")
ok(P.fee(0.9, BEFORE) == P.fee(0.9, utc(2026, 12, 1)), "before 1:00 PM ET 12-11 the curve is the old one")
ok(P.rebate(BEFORE) == 0.0 and P.slip_x(0.2, BEFORE) == 1 / (0.2 + P.fee(0.2, BEFORE)), "no variable: the rebate is not counted, the price is on the whole fee (Max, 12-10)")
os.environ["POLY_API_REBATE"] = "0.7"
ok(abs(P.net_fee(0.2, BEFORE) - 0.3 * P.fee(0.2, BEFORE)) < 1e-15, "POLY_API_REBATE=0.7: net fee is 30% of the curve")
ok(abs(P.slip_x(0.2, BEFORE) - 1 / (0.2 + 0.3 * P.fee(0.2, BEFORE))) < 1e-12, "and slip_x is on it")
ok(P.rebate(utc(2027, 2, 1)) == 0.7, "set, it holds past 12-31")
os.environ["POLY_API_REBATE"] = "x"
ok(P.rebate(BEFORE) == 0.0, "a value that is not a number is passed over")
print("ALL POLY FEE CHECKS PASS" if not bad else f"{bad} POLY FEE CHECK(S) FAILED")
sys.exit(1 if bad else 0)
