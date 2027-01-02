# scan_polymarket.history() against a fake activity feed (Max, 12-4: "These did not void"). The result comes from
# the settlement price (GET /v1/markets/{slug}/settlement): the combo's own, else its legs'. Covered: won by its
# legs, lost by its own price, lost by one leg while another is open, still unknown (no result), sold out (no
# result), a market that is no combo (Max, 1-1: "bring in all plays"): a No that won, one sold whole, one still open (not
# given), realized figures that once read as void, and a first page with no "eof". No network. Run from the root.
import os, sys; sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".claude", "skills", "nba-sgp-fv"))
import tempfile
os.environ["NBA_DATA_DIR"] = tempfile.mkdtemp()   # the settlement cache (poly_settled.json) goes here, not in a real data dir
import scan_polymarket as S
m = lambda v: {"value": str(v), "currency": "USD"}
def trade(sym, px, q, t="2026-12-03T08:43:00Z"): return {"type": "ACTIVITY_TYPE_TRADE", "trade": {"marketSlug": sym, "state": "TRADE_STATE_CLEARED", "price": m(px), "qtyDecimal": str(q), "realizedPnl": None, "createTime": t}}
def res(sym, n): return {"type": "ACTIVITY_TYPE_POSITION_RESOLUTION", "positionResolution": {"marketSlug": sym, "updateTime": "2026-12-04T04:30:00Z",
    # realized left unchanged, as a real resolution seems to: the old reading took this as void
    "beforePosition": {"netPositionDecimal": str(n), "cost": m(46.8), "realized": m(0)}, "afterPosition": {"netPositionDecimal": "0", "cost": m(0), "realized": m(0)}}}
def sale(sym, px, q, cost, pnl): return {"type": "ACTIVITY_TYPE_TRADE", "trade": {"marketSlug": sym, "state": "TRADE_STATE_CLEARED", "price": m(px), "qtyDecimal": str(q), "costBasis": m(cost), "realizedPnl": m(pnl), "createTime": "2026-12-03T09:43:00Z"}}
NO = res("aec-nba-den-lac-2026-12-03", -100)
SYMS = ["caoc-W", "caoc-L", "caoc-K", "caoc-U"]
pages = {None: {"activities": [res(s, 200) for s in SYMS] + [res("caoc-S", 0), NO], "nextCursor": "p2"},   # no eof: page 2 must be read
         "p2": {"activities": [trade(s, 0.234, 200) for s in SYMS] + [trade("caoc-S", 0.3, 10), trade("aec-nba-den-lac-2026-12-03", 0.4, 100), sale("one-sold", 0.5, 20, 8, 2), trade("one-sold", 0.4, 20), trade("one-open", 0.4, 20)], "nextCursor": "", "eof": True}}
SETTLED = {"caoc-L": 0, "aec-nba-den-lac-2026-12-03": 0, "w-1": 1, "w-2": 0, "k-1": 1, "k-2": 1, "u-1": 1}   # a slug not here: 404, not settled
LEGS = {"caoc-W": [("w-1", "yes"), ("w-2", "no")], "caoc-K": [("k-1", "yes"), ("k-2", "no"), ("k-3", "yes")], "caoc-U": [("u-1", "yes"), ("u-2", "yes")]}
def call(meth, path, body=None, query=None, **k):
    if path == "/v1/portfolio/activities":
        return 200, pages[(query or {}).get("cursor")]
    if path.endswith("/settlement"):
        slug = path.split("/")[3]
        return (200, {"slug": slug, "settlement": SETTLED[slug]}) if slug in SETTLED else (404, {"message": "not settled"})
    raise AssertionError(path)
S.call = call
S.market = lambda slug: {"slug": slug, "question": slug + "?"}
S.combo_legs = lambda sym: [{"id": i, "side": sd, "text": i} for i, sd in LEGS.get(sym, [])]
want = {"caoc-W": ("won", 200.0, 200.0), "caoc-L": ("lost", 200.0, 0.0), "caoc-K": ("lost", 200.0, 0.0), "caoc-U": (None, 200.0, None), "caoc-S": (None, 10.0, None), "aec-nba-den-lac-2026-12-03": ("won", 100.0, 100.0), "one-sold": ("sold", 20.0, None)}
bad = []
for run in (1, 2):   # the second read takes the settled ones from the cache: only caoc-U (not settled) is asked again
    asked = []
    S.call = lambda meth, path, body=None, query=None, **k: (asked.append(path) if path.endswith("/settlement") else None) or call(meth, path, body, query)
    hist = {h["ticker"]: h for h in S.history()}
    got = {k: (h["result"], h["contracts"], h["revenue"]) for k, h in hist.items()}
    no, sold = hist.get("aec-nba-den-lac-2026-12-03") or {}, hist.get("one-sold") or {}
    if not (no.get("single") and no.get("cost") == 46.8 and [L["side"] for L in no["legs"]] == ["no"] and no["at"]): bad.append("the single held on No")
    if not (sold.get("single") and sold.get("cost") == 8 and sold.get("pnl") == 2): bad.append("the single sold")
    if "one-open" in hist: bad.append("an open single is given")
    print(run, got, len(asked), "settlement asks")
    bad += [f"{k} (read {run})" for k in want if got.get(k) != want[k]]
    if run == 2 and any("/caoc-W/" in p or "/caoc-L/" in p or "/caoc-K/" in p or "/w-" in p for p in asked):
        bad.append("settled combos asked again")
print("FAIL " + ", ".join(bad) if bad else "PASS")
sys.exit(1 if bad else 0)
