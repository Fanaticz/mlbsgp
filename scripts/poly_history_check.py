# scan_polymarket.history() against a fake activity feed: a won, a lost and a sold-out resolution, and a first
# page with no "eof" (the next page must still be read). No network. Run from the repo root.
import os, sys; sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".claude", "skills", "nba-sgp-fv"))
import scan_polymarket as S
m = lambda v: {"value": str(v), "currency": "USD"}
def trade(sym, px, q, t="2026-12-03T08:43:00Z"): return {"type": "ACTIVITY_TYPE_TRADE", "trade": {"marketSlug": sym, "state": "TRADE_STATE_CLEARED", "price": m(px), "qtyDecimal": str(q), "realizedPnl": None, "createTime": t}}
def res(sym, n, cost, gain): return {"type": "ACTIVITY_TYPE_POSITION_RESOLUTION", "positionResolution": {"marketSlug": sym, "updateTime": "2026-12-04T04:30:00Z",
    "beforePosition": {"netPositionDecimal": str(n), "cost": m(cost), "realized": m(0)}, "afterPosition": {"netPositionDecimal": "0", "cost": m(0), "realized": m(gain)}}}
pages = {None: {"activities": [res("caoc-W", 20, 46.8, 153.2), res("caoc-L", 20, 46.8, -46.8), res("caoc-S", 0, 0, 0)], "nextCursor": "p2"},   # no eof: page 2 must be read
         "p2": {"activities": [trade("caoc-W", 0.234, 200), trade("caoc-L", 0.234, 200), trade("caoc-S", 0.3, 10)], "nextCursor": "", "eof": True}}
S.call = lambda meth, path, body=None, query=None, **k: (200, pages[(query or {}).get("cursor")])
S.combo_legs = lambda sym: []
out = {h["ticker"]: h for h in S.history()}
ok = out["caoc-W"]["result"] == "won" and out["caoc-L"]["result"] == "lost" and out["caoc-S"]["result"] is None and out["caoc-W"]["contracts"] == 200
print({k: (v["result"], v["contracts"]) for k, v in out.items()}); print("PASS" if ok else "FAIL")
