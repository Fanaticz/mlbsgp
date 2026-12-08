#!/usr/bin/env python3
"""NBA player-prop Unders (Max, 12-7: "lets add NBA player props unders, turn on for novig and kalshi and px. not for
poly (yet). should be same builds just other way around").

  python3 scripts/nba_unders_check.py      # prints PASS

No network and no key. Each book's Under builder on made-up rows: Kalshi's (scan_kalshi.nba_unders, which Polymarket's
pass runs too), ProphetX's (scan_prophetx.unders, and the Under's outcome in what is sent for a price), Novig's
teammates and passer + scorer (scan.nba_mate_candidates, scan.nba_feed_candidates with unders).
"""
import os
import sys
import types

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
import nba_builds  # noqa: E402
import scan  # noqa: E402
import scan_kalshi as K  # noqa: E402
import scan_prophetx as X  # noqa: E402
import sgp  # noqa: E402

bad = 0


def ok(cond, what):
    global bad
    print(("ok   " if cond else "FAIL ") + what)
    bad += 0 if cond else 1


near = lambda x, y: abs(x - y) < 1e-12   # noqa: E731

# ---- Kalshi ----
A = types.SimpleNamespace(unders=True)


def kleg(stat, line, p, no, t):
    return {"stat": stat, "side": "over", "line": line, "p": p, "no": no, "fair": sgp.american(p), "width": 0.02,
            "id": t, "event": "EV", "src": "novig", "text": f"{int(line + 0.5)}+ {K.WORD[stat]}", "nv": "nvo-" + t, "nv_u": "nvu-" + t,
            "sharp": "books"}


P = kleg("pts", 19.5, 0.52, 0.46, "KXNBAPTS-1")
T = kleg("tpm", 1.5, 0.60, 0.38, "KXNBA3PT-1")
R = kleg("reb", 4.5, 0.55, 0.43, "KXNBAREB-1")
two = {"key": "KXNBAPTS-1,KXNBA3PT-1", "tier": 1, "player": "Jalen Green", "id": "1", "legs": [P, T],
       "label": "20+ points · 2+ threes", "r": 0.6, "j": sgp.joint(0.6, 0.52, 0.60), "forced": False, "main": True, "alt": 0,
       "same": "1|x", "book": "kalshi"}
three = {"key": "x", "tier": 4, "player": "Jalen Green", "id": "1", "legs": [P, R, T], "label": "20+ points · 5+ rebounds · 2+ threes",
         "r": 0.2, "rs": [0.2, 0.6, 0.1], "j": 0.1, "forced": False, "book": "kalshi"}
mates = {"key": "m", "tier": 0, "player": "A B + C D", "id": "1+2", "kind": "mates", "legs": [P, dict(P, id="KXNBAPTS-2", nv_u=None)],
         "label": "B 20+ points · D 20+ points", "r": scan.NBA_MATE_R, "j": 0.25, "forced": False}
nest = {"key": "n", "tier": 2, "player": "Jalen Green", "id": "1", "kind": "nest", "legs": [P, dict(P, stat="pra", line=29.5)],
        "label": "x", "r": 0.8, "j": 0.4, "forced": False}
dd = {"key": "d", "tier": 2, "player": "Jalen Green", "id": "1", "kind": "dd", "legs": [P, dict(P, stat="dd", line=0.5)],
      "label": "x", "r": 0.3, "j": 0.2, "forced": False}
K.BOOK_OF_EV = "kalshi"
got = K.nba_unders([two, three, mates, nest, dd], A)
ok(len(got) == 3, f"Kalshi: Points + 3s, three of his own and teammates flipped; combined stats and double-doubles not ({len(got)})")
u = got[0] if got else {}
ok(u.get("key") == "KXNBAPTS-1:n,KXNBA3PT-1:n", f"Kalshi: a No + No key, the Over's tickers marked :n ({u.get('key')})")
ok([(L["side"], L["yes"], L["p"]) for L in u.get("legs", [])] == [("under", False, 0.46), ("under", False, 0.38)],
   "Kalshi: each leg a No at its own worst-case fair value (no_p), not 1 - the Over")
ok(near(u.get("j", 0), sgp.joint(0.6, 0.46, 0.38)) and u.get("r") == 0.6, "Kalshi: Under + Under at the Overs' r")
ok(u.get("label") == "under 20 points · under 2 threes", f"Kalshi: the label in Unders ({u.get('label')})")
ok(u.get("under") is True and u.get("build") == "pts3" and nba_builds.track(u) == "pts3:u", "Kalshi: marked under, its build Points + 3s")
ok([L.get("nv") for L in u.get("legs", [])] == ["nvu-KXNBAPTS-1", "nvu-KXNBA3PT-1"], "Kalshi: Novig's Unders on the same lines, for Novig's price")
ok(not any("sharp" in L for L in u.get("legs", [])), "Kalshi: the Over's sportsbook note is not carried to the Under")
ok(not {"same", "main"} & set(u), "Kalshi: the Over's same-bet and main marks are not carried")
ok(two["legs"][0]["side"] == "over" and two["key"] == "KXNBAPTS-1,KXNBA3PT-1", "Kalshi: the Over slip itself is unchanged")
t = got[1] if len(got) > 1 else {}
ok(near(t.get("j", 0), scan.tri_safe([0.46, 0.43, 0.38], [0.2, 0.6, 0.1]) * scan.UNDER_TRI_FIX), "Kalshi: three Unders at the same pair r's and the Unders' cut")
m = got[2] if len(got) > 2 else {}
ok(m.get("label") == "B under 20 points · D under 20 points" and "nv" not in m.get("legs", [{}, {}])[1],
   "Kalshi: teammates' label; no Novig id where Novig has no Under")
ok(K.nba_unders([two], types.SimpleNamespace(unders=False)) == [], "Kalshi: --no-unders, none")
K.BOOK_OF_EV = "polymarket"
ok(K.nba_unders([two, mates], A) == [], "Polymarket (the same builder): no Unders yet")
K.BOOK_OF_EV = "kalshi"
ok(K.nba_under_leg(dict(P, stat="pra")) is None and K.nba_under_leg(dict(P, stat="dd")) is None, "Kalshi: no Under leg off a combined stat or a double-double")
noq = dict(P)
noq.pop("no")
ok(near(K.nba_under_leg(noq)["p"], 0.48), "Kalshi: no Under of its own kept, 1 - the Over (no_p)")

# ---- ProphetX ----
B = types.SimpleNamespace(unders=True, leg_min=0.15)


def xleg(stat, line, p, pu, i):
    return {"stat": stat, "side": "over", "line": line, "p": p, "fair": sgp.american(p), "width": 0.02, "id": f"o{i}",
            "market": f"m{i}", "src": "novig", "nv": f"nvo{i}", "pl": "Jalen Green", "u": {"id": f"u{i}", "p": pu, "nv": f"nvu{i}"}}


xp, xt = xleg("pts", 19.5, 0.52, 0.46, 1), xleg("tpm", 1.5, 0.6, 0.38, 2)
xrow = {"key": "o1,o2", "tier": 1, "player": "Jalen Green", "id": "1", "legs": [xp, xt], "label": f"{X.leg_text(xp)} · {X.leg_text(xt)}",
        "r": 0.6, "j": sgp.joint(0.6, 0.52, 0.6), "forced": False, "main": True, "event": "123", "book": "prophetx"}
xn = dict(xrow, key="n", kind="nest")
xm = dict(xrow, key="m", kind="mates", player="A B + C D", label=f"B {X.leg_text(xp)} · D {X.leg_text(xt)}")
xl = dict(xrow, key="l", legs=[xp, dict(xt, u={"id": "u9", "p": 0.95})])   # an Under at 95%: over 1 less --leg-min
got = X.unders([xrow, xn, xm, xl], B)
ok(len(got) == 2, f"ProphetX: Points + 3s and teammates flipped; combined stats not; a leg past the floor not ({len(got)})")
u = got[0] if got else {}
ok(u.get("key") == "u1,u2" and [L["id"] for L in u.get("legs", [])] == ["u1", "u2"], "ProphetX: the Unders' own line ids")
ok([(L["side"], L["p"], L.get("nv")) for L in u.get("legs", [])] == [("under", 0.46, "nvu1"), ("under", 0.38, "nvu2")],
   "ProphetX: each Under at its own fair value, Novig's Under id for Novig's price")
ok(near(u.get("j", 0), sgp.joint(0.6, 0.46, 0.38)), "ProphetX: at the Overs' r")
ok(u.get("label") == "U19.5 PTS · U1.5 3PM" and got[1].get("label") == "B U19.5 PTS · D U1.5 3PM", f"ProphetX: labels in Unders ({u.get('label')})")
ok(u.get("under") is True and "main" not in u and not any("u" in L for L in u.get("legs", [])), "ProphetX: marked under, no main mark")
ok(X.under_leg(dict(xp, u=None)) is None, "ProphetX: a line with no Under, no leg")
sent = {}
X._http = lambda url, body=None, headers=None, timeout=30: (sent.update(body=body) or (412, {"error": "no_offers_found"}))
X.AGAIN_S = 0
X.ask(dict(u), 100)
ok([(m["outcomeId"], m["lineId"]) for m in (sent.get("body") or {}).get("marketLines", [])] == [(X.UNDER, "u1"), (X.UNDER, "u2")],
   "ProphetX: the price is asked on the Under outcome of each Under line")
ok(X.unders([xrow], types.SimpleNamespace(unders=False, leg_min=0.15)) == [], "ProphetX: --no-unders, none")


# ---- Novig ----
def row(line, p, pu, i, under=True):
    return {"line": line, "fo": p, "fu": pu, "spread": 0.02, "ids": {"over": f"o{i}", **({"under": f"u{i}"} if under else {})}}


PL = {k: {"athlete_id": k, "name": n, "team_abbr": "DEN"} for k, n in (("1", "Jamal Murray"), ("2", "Nikola Jokic"))}
ctx = {"1": (PL["1"], {"ast": row(5.5, 0.52, 0.46, 1), "pts": row(22.5, 0.5, 0.48, 2)}, 1000),
       "2": (PL["2"], {"ast": row(9.5, 0.5, 0.48, 3), "pts": row(28.5, 0.5, 0.47, 4)}, 1000)}
markets = [{"description": f"{p['name']} 1.5 POINTS"} for p in PL.values()]
scan.novig.event_of = lambda m, nm: "g1"
scan.novig.player_name = lambda m: m["description"].rsplit(" ", 2)[0]
ms = scan.nba_mate_candidates(markets, ctx, unders=True)
ok(len(ms) == 2 and [c.get("under") for c in ms] == [None, True], "Novig: teammates Over + Over, then Under + Under")
mu = ms[1] if len(ms) > 1 else {}
ok([(L["side"], L["id"], L["p"]) for L in mu.get("legs", [])] == [("under", "u4", 0.47), ("under", "u2", 0.48)] and mu.get("key") == "u4,u2",
   "Novig: the Unders' own outcomes and fair values")
ok(near(mu.get("j", 0), sgp.joint(scan.NBA_MATE_R, 0.47, 0.48)), "Novig: at the teammates' r")
ok(mu.get("label") == "Jokic U28.5 PTS · Murray U22.5 PTS" and nba_builds.track(mu) == "mates:u", f"Novig: label ({mu.get('label')})")
ok(len(scan.nba_mate_candidates(markets, ctx)) == 1, "Novig: without unders, the Overs alone (as before)")
fs = scan.nba_feed_candidates(markets, ctx, {("1", "2"): (0.12, 2.5)}, unders=True)
ok([(c.get("under"), [L["side"] for L in c["legs"]]) for c in fs] == [(None, ["over", "over"]), (True, ["under", "under"])],
   "Novig: passer + scorer Over + Over, then Under + Under")
ok(near(fs[1]["j"], sgp.joint(0.12, 0.46, 0.47)) if len(fs) > 1 else False, "Novig: passer + scorer Unders at the pairing's r")
ctx["2"][1]["pts"]["ids"].pop("under")
ok(len(scan.nba_mate_candidates(markets, ctx, unders=True)) == 1, "Novig: a line with no Under, no Under slip")
ok(set(nba_builds.CANT_UNDER["novig"]) == set(nba_builds.ONE_PLAYER), "Novig: one player's Unders are never built (Novig refuses them)")

print(f"{bad} NBA UNDERS CHECK(S) FAILED" if bad else "ALL NBA UNDERS CHECKS PASS")
sys.exit(1 if bad else 0)
