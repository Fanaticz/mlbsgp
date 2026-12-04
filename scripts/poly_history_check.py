# scan_polymarket.history() against a fake activity feed (Max, 12-4: "These did not void"). The result comes from
# the settlement price (GET /v1/markets/{slug}/settlement): the combo's own, else its legs'. Covered: won by its
# legs, lost by its own price, lost by one leg while another is open, still unknown (no result), sold out (no
# result), realized figures that once read as void, and a first page with no "eof". No network. Run from the root.
import os, sys; sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".claude", "skills", "nba-sgp-fv"))
import tempfile
os.environ["NBA_DATA_DIR"] = tempfile.mkdtemp()   # the settlement cache (poly_settled.json) goes here, not in a real data dir
import scan_polymarket as S
m = lambda v: {"value": str(v), "currency": "USD"}
def trade(sym, px, q, t="2026-12-03T08:43:00Z"): return {"type": "ACTIVITY_TYPE_TRADE", "trade": {"marketSlug": sym, "state": "TRADE_STATE_CLEARED", "price": m(px), "qtyDecimal": str(q), "realizedPnl": None, "createTime": t}}
def res(sym, n): return {"type": "ACTIVITY_TYPE_POSITION_RESOLUTION", "positionResolution": {"marketSlug": sym, "updateTime": "2026-12-04T04:30:00Z",
    # realized left unchanged, as a real resolution seems to: the old reading took this as void
    "beforePosition": {"netPositionDecimal": str(n), "cost": m(46.8), "realized": m(0)}, "afterPosition": {"netPositionDecimal": "0", "cost": m(0), "realized": m(0)}}}
SYMS = ["caoc-W", "caoc-L", "caoc-K", "caoc-U"]
pages = {None: {"activities": [res(s, 200) for s in SYMS] + [res("caoc-S", 0)], "nextCursor": "p2"},   # no eof: page 2 must be read
         "p2": {"activities": [trade(s, 0.234, 200) for s in SYMS] + [trade("caoc-S", 0.3, 10)], "nextCursor": "", "eof": True}}
SETTLED = {"caoc-L": 0, "w-1": 1, "w-2": 0, "k-1": 1, "k-2": 1, "u-1": 1}   # a slug not here: 404, not settled
LEGS = {"caoc-W": [("w-1", "yes"), ("w-2", "no")], "caoc-K": [("k-1", "yes"), ("k-2", "no"), ("k-3", "yes")], "caoc-U": [("u-1", "yes"), ("u-2", "yes")]}
def call(meth, path, body=None, query=None, **k):
    if path == "/v1/portfolio/activities":
        return 200, pages[(query or {}).get("cursor")]
    if path.endswith("/settlement"):
        slug = path.split("/")[3]
        return (200, {"slug": slug, "settlement": SETTLED[slug]}) if slug in SETTLED else (404, {"message": "not settled"})
    raise AssertionError(path)
S.call = call
S.combo_legs = lambda sym: [{"id": i, "side": sd, "text": i} for i, sd in LEGS.get(sym, [])]
want = {"caoc-W": ("won", 200.0, 200.0), "caoc-L": ("lost", 200.0, 0.0), "caoc-K": ("lost", 200.0, 0.0), "caoc-U": (None, 200.0, None), "caoc-S": (None, 10.0, None)}
bad = []
for run in (1, 2):   # the second read takes the settled ones from the cache: only caoc-U (not settled) is asked again
    asked = []
    S.call = lambda meth, path, body=None, query=None, **k: (asked.append(path) if path.endswith("/settlement") else None) or call(meth, path, body, query)
    got = {h["ticker"]: (h["result"], h["contracts"], h["revenue"]) for h in S.history()}
    print(run, got, len(asked), "settlement asks")
    bad += [f"{k} (read {run})" for k in want if got.get(k) != want[k]]
    if run == 2 and any("/caoc-W/" in p or "/caoc-L/" in p or "/caoc-K/" in p or "/w-" in p for p in asked):
        bad.append("settled combos asked again")
print("FAIL " + ", ".join(bad) if bad else "PASS")
sys.exit(1 if bad else 0)
