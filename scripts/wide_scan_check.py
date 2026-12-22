#!/usr/bin/env python3
"""The wide scan (.claude/skills/nba-sgp-fv/wide.py) on a made-up team: no network, no quote.
  1. a leg's fair is the app's where the app lists it, else Novig's own tight book; a wide book with no app fair is left out
  2. every pair of teammates, all four ways; players on two teams are never paired
  3. the pair's own r where the file has it (turned round for Over + Under), else the stat pair's prior
  4. the joint is the copula's at that r; the guess orders the asks; EV and quarter Kelly off Novig's price after its fee
  5 to 7. what is left to the app's builds; college basketball; the NFL's r off the game logs
  8. the NHL's r is the app's own (12-22): linemates at their share of ice, not every teammate pair's average
Expected final line: "ALL WIDE SCAN CHECKS PASS"
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-sgp-fv"))
sys.path.insert(0, os.path.join(HERE, "..", ".claude", "skills", "nba-ast-pts-sgp"))
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
import novig  # noqa: E402
import sgp  # noqa: E402
import wide  # noqa: E402

fails = 0


def ok(c, what):
    global fails
    fails += 0 if c else 1
    print(("ok   " if c else "FAIL ") + what)


def mk(n, name, kind, strike, bo, bu, event="E1"):
    return {"marketId": f"m{n}", "description": f"{name} {strike} {kind}", "eventId": event, "marketType": kind, "strike": str(strike),
            "status": "OPEN", "startsTs": 1, "volume": 0, "openInterest": 0,
            "outcomes": [{"outcomeId": f"o{n}", "name": f"Over {strike}", "bid": {"price": str(bo), "qty": 500}},
                         {"outcomeId": f"u{n}", "name": f"Under {strike}", "bid": {"price": str(bu), "qty": 500}}]}


markets = [mk(1, "Al Passer", "ASSISTS", 7.5, 0.50, 0.46), mk(2, "Bo Scorer", "POINTS", 10.5, 0.47, 0.50),
           mk(3, "Bo Scorer", "REBOUNDS", 4.5, 0.30, 0.40),          # 30c wide: only the app can price it
           mk(4, "Cy Wide", "POINTS", 9.5, 0.30, 0.40),              # wide, not on the app: out
           mk(5, "Di Other", "POINTS", 20.5, 0.49, 0.49, event="E1")]  # the other team
who = {novig.norm("Al Passer"): ("1", "AAA"), novig.norm("Bo Scorer"): ("2", "AAA"), novig.norm("Cy Wide"): ("3", "AAA"),
       novig.norm("Di Other"): ("4", "BBB")}
rs = {("1", "2", "ast", "pts"): (0.12, 14, 0.33)}
prior = {"ast+reb": -0.007}
fairs = {"nba|al passer|ast|7.5|1969-12-31": {"over": 0.55, "under": 0.45}, "nba|bo scorer|reb|4.5|1969-12-31": {"over": 0.4, "under": 0.6}}
a = argparse.Namespace(lines=1, leg_lo=0.25, leg_hi=0.75, max_spread=0.05, min_size=100, min_pred=-100.0, own_books=True)
rows = wide.legs_of(markets, fairs, who, a)
team = rows[("E1", "AAA")]
legs = {(n, L["stat"]): L for (n, _), ls in team.items() for L in ls}
ok(legs[("Al Passer", "ast")]["fo"] == 0.55 and legs[("Al Passer", "ast")]["src"] == "app", "1. a leg the app lists: the app's fair")
thin = mk(9, "Bo Scorer", "POINTS", 10.5, 0.47, 0.50)
thin["outcomes"][1]["bid"]["qty"] = 1   
ok(abs(wide.top_usd(mk(9, "x", "POINTS", 1.5, 0.54, 0.455)) - 500 * 0.46) < 1e-9, "... a book's size in dollars a taker can stake: contracts x (1 - bid), the thinner side")
ok(not any(L["stat"] == "pts" for ls in wide.legs_of([thin], fairs, who, a).get(("E1", "AAA"), {}).values() for L in ls),
   "... the same book with a 1 cent order on one side prices nothing (--min-size)")
L = legs[("Bo Scorer", "pts")]
ok(L["src"] == "nv" and 0.47 <= L["fo"] <= 0.50 and 0.50 <= L["fu"] <= 0.53, f"... a tight Novig book the app doesn't list: Novig's own, each side devigged worst case ({L['fo']:.3f}, {L['fu']:.3f})")
ok(legs[("Bo Scorer", "reb")]["src"] == "app", "... a wide book the app lists: the app's fair")
a0 = argparse.Namespace(**dict(vars(a), own_books=False))   # as a run is: the app's fair or none
own = [L for ls in wide.legs_of(markets, fairs, who, a0).get(("E1", "AAA"), {}).values() for L in ls]
ok(own and all(L["src"] == "app" for L in own) and not any(L["stat"] == "pts" for L in own),
   f"... without --own-books only the legs the app lists are priced ({len(own)}): the tight Novig book it doesn't list is left out")
ok(not any(n == "Cy Wide" for n, _ in legs), "... a wide book the app doesn't list: left out")
ok(wide.app_key("P.J. Washington Jr.") == "pj washington" and wide.num(10.0) == "10" and wide.num(7.5) == "7.5", "... the app's key: name and line as the app writes them")
c = wide.candidates(rows, rs, prior, a)
ok(len(c) == 8 and all(x["team"] == "AAA" for x in c), f"2. two teammates, two stat pairs, four ways each (8: {len(c)}); the other team's player in none")
by = {(x["legs"][0]["stat"], x["legs"][1]["stat"], x["legs"][0]["side"], x["legs"][1]["side"]): x for x in c}
oo, ou = by[("ast", "pts", "over", "over")], by[("ast", "pts", "over", "under")]
ok(oo["r"] == 0.12 and oo["n"] == 14 and ou["r"] == -0.12, "3. the pair's own r, turned round for Over + Under")
ok(by[("ast", "reb", "over", "over")]["r"] == -0.007 and by[("ast", "reb", "over", "over")]["n"] == 0, "... no games together: the stat pair's prior")
pa, pb = 0.55, legs[("Bo Scorer", "pts")]["fo"]
ok(abs(oo["j"] - sgp.joint(0.12, pa, pb)) < 1e-12 and oo["j"] > pa * pb, "4. the joint: the copula's at r, above the legs' product")
ok(abs(ou["j"] - sgp.joint(-0.12, pa, L["fu"])) < 1e-12 and ou["j"] < pa * L["fu"], "... Over + Under: the Under's own fair, at -r, below the legs' product")
ok(c == sorted(c, key=lambda x: -x["pred"]), "... asked best first on the guessed price")
g = sgp.joint(wide.NOVIG_R["ast+pts"], pa, pb)
ok(abs(oo["pred"] - (oo["j"] * novig.slip_multiplier(g) - 1)) < 1e-12, "... the guess: Novig's price at its own median r for the two stats, after its fee")
# 4b. the league's r by blocks of the two players' size, in place of one r a stat pair
bl, flat = wide.nba_block_priors()
lo, hi = bl[("ast", "pts", 0, 3)], bl[("ast", "pts", 3, 3)]
ok(len(bl) == 256 and lo[0] < flat[("ast", "pts")][0] < hi[0], f"4b. assists with a teammate's points: a passer under 2 a game with a 20+ scorer ({lo[0]:+.3f}) under the stat pair's ({flat[('ast', 'pts')][0]:+.3f}), a 5.5+ passer with one above it ({hi[0]:+.3f})")
cb = wide.candidates(rows, rs, prior, a, blocks={("ast", "pts", 3, 1): (0.2, 5000), ("ast", "reb", 3, 1): (0.05, 4000)})
bb = {(x["legs"][0]["stat"], x["legs"][1]["stat"], x["legs"][0]["side"], x["legs"][1]["side"]): x for x in cb}
ok(abs(bb[("ast", "pts", "over", "over")]["r"] - (14 * 0.33 + 150 * 0.2) / 164) < 1e-9 and bb[("ast", "reb", "over", "over")]["r"] == 0.05,
   "... a pair's own read held toward its block's r; a pair with no games together takes the block's r")
ok("5.5+ AST" in bb[("ast", "pts", "over", "over")]["why"] and "8 to 13 PTS" in bb[("ast", "pts", "over", "over")]["why"] and "5,000 games" in bb[("ast", "pts", "over", "over")]["why"],
   "... and the why names the block and its games")

# 4c. a same-stat pair is in the correlations file once: found whichever of the two is asked first (12-22)
_, rs_all, _ = wide.pair_rs()
same = [k for k in rs_all if k[2] == k[3]]
ok(same and all(rs_all[(b, a_, y, x)] == rs_all[(a_, b, x, y)] for a_, b, x, y in same), f"4c. a same-stat pair's r is found both ways round ({len(same) // 2} pairs)")

# 5. the app's own pairs are left out: a Passer + scorer pair, the team's two top points lines, a pair the app priced
import nba_builds  # noqa: E402
nba_builds._FEED[os.path.join(os.path.dirname(os.path.abspath(nba_builds.__file__)), "..", "..", "..", "public", "data", "nba_teammate_logs.json")] = {("1", "2"): (0.12, 2.1)}
c2 = wide.candidates(rows, rs, prior, a)
ok(len(c2) == 4 and all(x["legs"][1]["stat"] == "reb" for x in c2), f"5. his assists with the points of the teammate he feeds: Passer + scorer's, left out ({len(c2)} of 8 left)")
c3 = wide.candidates(rows, rs, prior, a, {frozenset((("alpasser", "ast"), ("boscorer", "reb")))})
ok(len(c3) == 0 and a.skipped == 2, "... a pair the app priced a slip of: left out, any line and side")
a.with_app = True
ok(len(wide.candidates(rows, rs, prior, a, {frozenset((("alpasser", "ast"), ("boscorer", "reb")))})) == 8, "... --with-app asks them all")
# 6. college basketball: two of one game's lines, the app's own shapes left out, r off the games on disk
a.with_app, a.max_r, a.league = False, 0.9, "cbb"
rs2 = wide.cbb_rs()
cor = json.load(open(os.path.join(HERE, "..", "public", "data", "cbb_line_correlations.json")))["shapes"]
near = lambda x, y, k: abs(rs2[("all", x, y)][0] - cor[k]["all"]["r"]) < 0.02   # noqa: E731
ok(near("tot", "fav_tt", "fav_tt_under+under") and near("cover", "dog_tt", "dog_cover+dog_tt_under") and near("tot", "h1tot", "1h_over+over"),
   "6. the r's measured here agree with the app's file on the shapes both have (within 0.02)")


def line(n, kind, strike, names, bids, subs=(None, None), desc=None):
    return {"marketId": f"c{n}", "eventId": "G1", "marketType": kind, "strike": str(strike), "status": "OPEN", "startsTs": 1,
            "description": desc or f"{kind} {strike}",
            "outcomes": [{"outcomeId": f"c{n}{i}", "name": names[i], "subjectId": subs[i], "bid": {"price": str(bids[i]), "qty": 900}} for i in (0, 1)]}


cm = [line(1, "SPREAD", -5.5, ("IU -5.5", "MIZ +5.5"), (0.48, 0.49), ("s1", "s2")),
      line(2, "TOTAL", 145.5, ("Over 145.5", "Under 145.5"), (0.48, 0.49), desc="MIZ @ IU t145.5"),
      line(3, "TEAM_TOTAL", 75.5, ("Over 75.5", "Under 75.5"), (0.48, 0.49), ("s1", "s1"), "Indiana 75.5 TEAM_TOTAL"),
      line(4, "TEAM_TOTAL_1H", 35.5, ("Over 35.5", "Under 35.5"), (0.48, 0.49), ("s1", "s1"), "Indiana 35.5 TEAM_TOTAL_1H"),
      line(5, "TOTAL_1H", 68.5, ("Over 68.5", "Under 68.5"), (0.30, 0.40))]   # 30c wide: out
gm = wide.cbb_games(cm, {}, a)
ok(len(gm) == 1 and gm[0]["game"] == "MIZ @ IU" and gm[0]["spread"] == 5.5 and set(gm[0]["legs"]) == {"cover", "tot", "fav_tt", "fav_h1tt"},
   f"... a game's lines by group, the favourite off the spread, a wide book left out ({sorted(gm[0]['legs']) if gm else gm})")
ok(any(L["text"] == "Indiana team total Over 75.5" for L in gm[0]["legs"]["fav_tt"]) and any(L["text"] == "1H Indiana team total Under 35.5" for L in gm[0]["legs"]["fav_h1tt"]),
   "... a team total worded with the team's whole name, the first half's marked 1H")
cc = wide.cbb_candidates(gm, rs2, a)
shapes = {x["shape"] for x in cc}
app = wide.cbb_app_shapes()
ok(cc and not any(frozenset(s.split("+")) in app for s in shapes), f"... none of the app's {len(app)} shapes is asked ({len(cc)} slips, {a.skipped} left to the app)")
import scan  # noqa: E402
ok(tuple(scan.CBB_AGAINST) == tuple(wide.CBB_AGAINST) and "fav_cover+fav_tt_under" not in shapes and "fav_tt_under+fav_cover" not in shapes,
   "... the app's Against the grain shapes (scan.CBB_AGAINST) are left out too, and the list here is scan.py's")
ok(tuple(scan.CBB_H1X) == tuple(wide.CBB_H1X) and not any(frozenset(s.split("+")) in (frozenset(("over", "fav_1h_cover")), frozenset(("under", "dog_1h_cover"))) for s in shapes),
   "... the app's Total with the first half shapes (scan.CBB_H1X) are left out too, and the list here is scan.py's")
ok(tuple(scan.CBB_H1O) == tuple(wide.CBB_H1O) and all(frozenset(s.split("+")) in app for s in wide.CBB_H1O),
   "... the app's first-half Over with a side shapes (scan.CBB_H1O) are left out too, and the list here is scan.py's")
gold = json.load(open(os.path.join(ROOT, "scripts", "fixtures", "builders", "golden.json")))["runs"]
pairs = lambda k: {frozenset(x["shape"].split("+")) for x in gold[k]["rows"] if x["shape"].count("+") == 1}   # noqa: E731
measured = {frozenset(k.split("+")) for k in json.load(open(os.path.join(ROOT, "public", "data", "cbb_line_correlations.json")))["shapes"] if k.count("+") == 1}
sides = {s for ab in wide.CBB_SIDES.values() for s in ab}
new = {s for s in measured - app if s <= sides}
ok(app == pairs("novig:cbb"), f"... the pairs left out are the ones the app's Novig CBB board builds, no more and no fewer ({len(app)}; differ: {sorted('+'.join(sorted(x)) for x in app ^ pairs('novig:cbb'))})")
ok(len(new) == 16 and not any(new & pairs(k) for k in gold if k.endswith(":cbb")), f"... {len(new)} pairs the file measures are on no book's board: {', '.join(sorted('+'.join(sorted(x)) for x in new))}")
ok({"fav_cover+under", "dog_cover+over"} <= shapes, "... and they are asked: a spread with the total against it")
ok("fav_cover+over" not in shapes and "fav_tt_over+fav_1h_tt_over" in shapes, "... the app's spread + Over is left out; a team total with its first-half team total is asked")
x = next(x for x in cc if x["shape"] == "fav_tt_over+fav_1h_tt_under")
ok(x["r"] < -0.5 and x["j"] < x["legs"][0]["p"] * x["legs"][1]["p"], f"... a way round that turns one side: r turned ({x['r']:+.2f}), the joint below the legs' product")

# 7. NFL and NHL: two teammates off the game logs; the app's own slips left out
pl = {"a": {"name": "A", "team": "T", "grp": "WR", "games": {}}, "b": {"name": "B", "team": "T", "grp": "WR", "games": {}},
      "q": {"name": "Q", "team": "T", "grp": "QB", "games": {}}}
import random  # noqa: E402
rnd = random.Random(3)
for g in range(400):
    z = rnd.gauss(0, 1)
    pl["a"]["games"][g] = {"yds": 50 + 20 * (z + rnd.gauss(0, 1)), "rec": 4 + rnd.gauss(0, 2)}
    pl["b"]["games"][g] = {"yds": 50 + 20 * (z + rnd.gauss(0, 1)), "rec": 4 + rnd.gauss(0, 2)}
    pl["q"]["games"][g] = {"pyds": 240 + 40 * (z + rnd.gauss(0, 1))}
pr = wide.log_priors(pl, ("yds", "rec", "pyds"))
ok(0.35 < pr[("WR", "WR", "yds", "yds")][0] < 0.65 and abs(pr[("WR", "WR", "rec", "rec")][0]) < 0.15, f"7. the prior: two stats made to move together read so ({pr[('WR', 'WR', 'yds', 'yds')][0]:+.2f}), two that don't read near 0 ({pr[('WR', 'WR', 'rec', 'rec')][0]:+.2f})")
A, B = {"stat": "yds", "line": 49.5}, {"stat": "yds", "line": 52.5}
r, n, why = wide.log_r(pl, pr, "a", A, "b", B)
ok(n == 400 and 0.35 < r < 0.65, f"... the pair's own r at tonight's lines, held toward the prior ({r:+.2f}, {n} games)")
ok("400 games together" in why and "held toward" in why and "under 10 games together" in by[("ast", "reb", "over", "over")]["why"] and "14 games together" in oo["why"],
   "... every slip says why its r is what it is: the pair's own games, or the league's r where they have too few")
on = wide.log_app("nfl", pl)
ok(on("a", A, "b", B, "over", "over") and not on("a", A, "b", B, "under", "under") and not on("a", A, "b", {"stat": "rec", "line": 3.5}, "over", "over"),
   "... two receivers' yards Over + Over is the app's (Teammates); Under + Under and yards + receptions are asked here")

# 8. NHL: the app's teammates file and rule (scan.nhl_mate_r). A made-up league where most teammate pairs never skate
# together, so its average is near 0, and two linemates who score together.
import nhl_tonight  # noqa: E402
LN = {"read": 9e12, "players": {novig.norm(n): {"name": n, "ev": ev, "pp": None, "out": None, "gtd": False}
                                for n, ev in (("Li One", "f1"), ("Li Two", "f1"), ("No Chart", "f3"))}}
nhl_tonight.lines = lambda team: LN if team == "T" else None   # (no network)
hp = {}
for i, nm in enumerate(["Li One", "Li Two", "No Chart"] + [f"Far {k}" for k in range(9)]):
    hp[f"{nm.replace(' ', '').lower()}|F"] = {"name": nm, "team": "T", "grp": "F", "games": {}}
for g in range(100):
    z = rnd.gauss(0, 1)
    for i, p in enumerate(hp.values()):
        up = float((z if i < 2 else rnd.gauss(0, 1)) + rnd.gauss(0, 0.8) > 0)
        p["games"][g] = {"pts": up, "g": 0.0 if rnd.random() < 0.6 else up, "ast": up, "blk": float(rnd.random() < 0.5)}
for p in hp.values():
    p["games"] = {g: v for g, v in p["games"].items() if p["name"] != "No Chart" or g < 5}
one, two, far, noc = "lione|F", "litwo|F", "far0|F", "nochart|F"
sh = {"0.5|0.5": {"share": [0.0, 0.6], "knots": [[12, 0.12], [18, 0.2]]}}
MT = {"priors": {"values": {"FF": {"pts_pts": sh, "g_pts": sh}}}, "pairs": {}}
for x, y, s, r_ in ((one, two, 0.8, 0.57), (one, far, 0.05, 0.03), (two, far, 0.05, 0.03)):
    e = {"n": 98, "share": [s, s, 90], "pts_pts": {"0.5|0.5": [r_, r_ - 0.05, 0.1, 0.5, 0.5]}, "g_pts": {"0.5|0.5": [r_ - 0.2, r_ - 0.2, 0.1, 0.4, 0.5]}}
    MT["pairs"][f"{x}>{y}"] = MT["pairs"][f"{y}>{x}"] = e
hl = lambda st, i, ln=0.5: {"ids": {"over": f"{st}{i}", "under": f"{st}{i}"}, "stat": st, "line": ln, "fo": 0.5, "fu": 0.5, "src": "app", "starts": 1, "usd": 1}   # noqa: E731
hr = {("E1", "T"): {("Li One", one): [hl("pts", 1), hl("ast", 1), hl("blk", 1)], ("Li Two", two): [hl("pts", 2), hl("g", 2)],
                    ("Far 0", far): [hl("pts", 3)], ("No Chart", noc): [hl("pts", 4)]}}
ah = argparse.Namespace(**dict(vars(a), league="nhl", with_app=True, min_pred=-100.0))
prh = wide.log_priors(hp, wide.LOG_STATS["nhl"])
kw = {"mates": MT} if "mates" in wide.log_candidates.__code__.co_varnames else {}
hc = wide.log_candidates(hr, hp, prh, ah, **kw)
key = lambda c: tuple(sorted((L["id"], L["side"]) for L in c["legs"]))   # noqa: E731
got = {key(c): c for c in hc}
at = lambda i, si, k, sk: got.get(tuple(sorted(((i, si), (k, sk)))))   # noqa: E731
oo, ou = at("pts1", "over", "pts2", "over"), at("pts1", "under", "pts2", "over")
ok(abs(oo["r"] - 0.57) < 1e-9 and oo["n"] == 98 and "app's r" in oo["why"], f"8. linemates' points: the app's r off the teammates file, +0.57 ({oo['r']:+.2f}), not held toward the league's {prh[('F', 'F', 'pts', 'pts')][0]:+.2f}")
ok(abs(ou["r"] + 0.57) < 1e-9 and abs(ou["j"] - sgp.joint(-0.57, 0.5, 0.5)) < 1e-12, "... an Under with the linemate's Over: that r turned round")
ok(abs(at("pts1", "over", "g2", "over")["r"] - 0.37) < 1e-9, "... a goal with a teammate's points, whichever is named first")
nc = at("pts1", "over", "pts4", "over")
ok(nc is None or abs(nc["r"] - 0.6 * 0.075) < 1e-3, "... too few games of their own: a + b x tonight's share of ice for two forwards on two lines")
ok(nc is not None and nc["n"] == 0 and "share of ice" in nc["why"], "... and the why says so")
ok(at("ast1", "over", "pts2", "over") is None, "... assists with a teammate's points, which the file has not got: not priced (linemates' r is far over the average)")
on = wide.log_app("nhl", hp)
P5, G5 = hl("pts", 1), hl("g", 1)
ok(on(one, P5, two, P5, "over", "over") and on(one, P5, two, P5, "under", "under") and on(one, G5, two, P5, "over", "over")
   and not on(one, P5, two, P5, "over", "under") and not on(one, G5, two, G5, "under", "under") and not on(one, P5, noc, P5, "under", "under"),
   "... two forwards on F1 tonight: Over + Over and 0 points + 0 points are the app's (12-22); the other ways, and a pair on two lines, are asked here")
bl = at("blk1", "over", "pts2", "over")
ok(bl is not None and bl["r"] == wide.log_r(hp, prh, one, hl("blk", 1), two, hl("pts", 2))[0], "... blocks, whose r does not hang on the line: the league's, as before")
nhl_tonight.lines = lambda team: None
got = {key(c): c for c in wide.log_candidates(hr, hp, prh, ah, **kw)}
ok(at("pts1", "over", "pts4", "over") is None and abs(at("pts1", "over", "pts2", "over")["r"] - 0.57) < 1e-9,
   "... tonight's lines not read: a pair with no share of ice known is left out, the others at their last ten games' share")
# the real file: Necas + MacKinnon while it has them (the app's 0.57 on 12-22; the old way 0.31)
rp, RM = wide.sport_logs("nhl"), json.load(open(os.path.join(wide.DATA, "nhl_teammate_correlations.json")))
best = max((e["pts_pts"]["0.5|0.5"][0], k) for k, e in RM["pairs"].items() if "0.5|0.5" in (e.get("pts_pts") or {}) and e.get("share") and all(x in rp for x in k.split(">")))
x, y = best[1].split(">")
r8 = wide.nhl_r(rp, {}, RM, x, {"stat": "pts", "line": 0.5}, y, {"stat": "pts", "line": 0.5})
s8 = RM["pairs"][best[1]]["share"]
ok(abs(r8[0] - (best[0] + RM["priors"]["values"][rp[x]["grp"] + rp[y]["grp"]]["pts_pts"]["0.5|0.5"]["share"][1] * (s8[1] - s8[0]))) < 1e-3 or r8[0] == 0.8,
   f"... the real file's highest pair, {rp[x]['name']} + {rp[y]['name']}: its r there {best[0]:+.2f}, at their last ten games' share {r8[0]:+.2f}")

print("ALL WIDE SCAN CHECKS PASS" if not fails else f"{fails} WIDE SCAN CHECK(S) FAILED")
sys.exit(1 if fails else 0)
