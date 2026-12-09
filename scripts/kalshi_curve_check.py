#!/usr/bin/env python3
"""Kalshi's college rungs Novig doesn't list, priced along the curve (scan.curve_legs; Max, 12-9: "Kalshi does a
weird scale thing. Think we can model it out?", then "New slips on Kalshi rungs only").

  python3 scripts/kalshi_curve_check.py

Runs the builders snapshot's made-up CBB game (Duke by 4.5 at UNC, total 152) on Kalshi's and Polymarket's CBB
boards, with Kalshi's ladder skipping Novig's main lines: two spread rungs (5.5, 10.5) and two totals (147.5,
153.5) Novig doesn't list. Checks:
  - the curve's math: a leg moved along it reads the chance a normal of that sd gives;
  - Kalshi's board makes slips on those rungs, each such leg priced off Novig's nearest tight line, marked;
  - every slip on lines both list is the one the board makes without the extra rungs (same legs, same fair);
  - Polymarket's board makes no curve leg;
  - ↻ (scan_kalshi.college_again) moves a curve leg again off its Novig line's book now.
No network, no key. Ends with ALL KALSHI CURVE CHECKS PASS.
"""
import json
import math
import os
import subprocess
import sys
import types

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SKILL = os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv")
sys.path.insert(0, SKILL)
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
sys.path.insert(0, HERE)

fails = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        fails.append(what)


# Kalshi's rungs here skip Novig's main lines (-4.5, 152.5 / 151.5) as its real ladder often does: 5.5 and 10.5 on the
# spread, 147.5 and 153.5 on the total (Novig lists neither), 1.5 and 155.5 that both list
EXTRA = {"kal_covers": (1.5, 5.5, 10.5), "kal_totals": (147.5, 153.5, 155.5)}


def child(book, extra):
    """One board's slips off the snapshot's slate, Kalshi's CBB rungs widened where extra."""
    import builders_snapshot_check as S
    if extra:
        S.COLLEGE["cbb"].update(EXTRA)
    S.child(book, "cbb")


def run(book, extra):
    import builders_snapshot_check as S
    env = dict(os.environ, TZ="UTC", PYTHONHASHSEED="0", BOOK_LIVE="0", BOOK_LIST="0", NOVIG_LIVE="0", KEEPALIVE="0", PX_LIST="0",
               NBA_DATA_DIR=S.tempfile.mkdtemp(prefix="kcurve-"), TMPDIR=S.tempfile.mkdtemp(prefix="kcurve-tmp-"))
    for k in ("KALSHI_KEY_ID", "KALSHI_PRIVATE_KEY", "POLYMARKET_KEY_ID", "POLYMARKET_SECRET_KEY", "HTTPS_PROXY", "HTTP_PROXY",
              "https_proxy", "http_proxy", "ALL_PROXY"):
        env.pop(k, None)
    p = subprocess.run([sys.executable, os.path.abspath(__file__), "--child", book, "1" if extra else "0"], env=env,
                       capture_output=True, text=True, timeout=300)
    if p.returncode != 0:
        raise SystemExit(f"{book} failed:\n{p.stderr[-3000:]}")
    return json.loads(p.stdout)["rows"]


def main():
    import scan
    import sgp
    # the curve's math
    p = scan.curve_p(0.5, "cover", "over", -4.5, -10.5, 12.0)
    check(abs(p - (1 - sgp.ncdf(6 / 12.0))) < 1e-6, f"the favourite at -4.5 even moved to -10.5 at sd 12: {p:.4f}")
    p = scan.curve_p(0.5, "cover", "over", 4.5, 10.5, 12.0)
    check(abs(p - sgp.ncdf(6 / 12.0)) < 1e-6, f"the underdog at +4.5 even moved to +10.5: {p:.4f}")
    p = scan.curve_p(0.45, "tot", "over", 137.5, 133.5, 16.0)
    check(abs(p - sgp.ncdf(sgp.nppf(0.45) + 4 / 16.0)) < 1e-6, f"Over 137.5 at 0.45 moved to Over 133.5: {p:.4f}")
    p = scan.curve_p(0.55, "tot", "under", 137.5, 133.5, 16.0)
    check(abs(p - sgp.ncdf(sgp.nppf(0.55) - 4 / 16.0)) < 1e-6, f"Under 137.5 at 0.55 moved to Under 133.5: {p:.4f}")
    check([round(scan.curve_sd("cbb", "cover", s), 2) for s in (3, 15, 25, 33, 45)] == [11.0, 11.36, 12.2, 14.44, 15.0]
          and scan.curve_sd("cbb", "tot", 30) == 16.0 and scan.curve_sd("cfb", "cover", 3) == scan.LINE_BOARDS["cfb"]["sd"][0],
          "the sd's: CBB's margin by the size of spread, its total 16, CFB the board's own")

    # a rung Novig lists with a wide book (12-9, Marquette -30.5): moved there off Novig's nearest tight line
    mk = lambda line, p, w, i: {"id": i, "stat": "cover", "team": "Marquette", "side": "over", "half": False, "line": line,  # noqa: E731
                                "p": p, "fair": sgp.american(p), "width": w, "text": f"Marquette {line:g}"}
    lg = [mk(-30.5, 0.60, 0.12, "w305"), mk(-32.5, 0.50, 0.02, "t325"), mk(-35.5, 0.42, 0.02, "t355")]
    got = scan.curve_legs(lg, lambda st, t: [-30.5, -35.5] if st == "cover" else [], "cbb", -32.5, 0.05)
    check([(L["line"], L["curve"]["nv"]) for L in got] == [(-30.5, "t325")],
          f"Novig's wide -30.5 is moved off its tight -32.5; its tight -35.5 is not: {[(L['line'], L['curve']['nv']) for L in got]}")

    # Kalshi's own book on a line (Max, 12-9: "novig's price shouldnt dictate kalshi's board")
    p, w, src = scan.curve_blend(0.55, 0.02, [("kalshi", 0.60, 0.62, 2000)])
    check(src == "both" and abs(p - (0.55 + sgp.devig_worst(0.62, 0.40)[0]) / 2) < 1e-9,
          f"a deep tight Kalshi book on a rung weighs in beside the curve, each by size over width: {p:.3f} ({src})")
    p, w, src = scan.curve_blend(0.55, 0.10, [("kalshi", 0.60, 0.62, 2000)])
    check(src == "kalshi", f"beside a curve off a wider Novig line, Kalshi's book carries it: {p:.3f} ({src})")
    p, w, src = scan.curve_blend(0.55, 0.02, [("kalshi", 0.50, 0.70, 2000)])
    check(src == "curve" and p == 0.55, "a wide Kalshi book on a rung: the curve alone")
    p, w, src = scan.curve_blend(0.55, 0.02, [("kalshi", 0.60, 0.62, 50)])
    k50 = sgp.devig_worst(0.62, 0.40)[0]
    check(src == "curve" and abs(p - (0.55 / 0.02 + 0.1 * k50 / 0.02) / (1 / 0.02 + 0.1 / 0.02)) < 1e-9,
          f"a thin Kalshi book (50) on a rung: counted at 50 / 500 of a full book beside the curve, the curve still the src: {p:.4f}"
          " (Max, 12-9: thin books count, weighted by size)")
    m = {"outcomes": [{"outcomeId": "a", "name": "Marquette -30.5", "bid": {"price": 0.45, "qty": 900}},
                      {"outcomeId": "b", "name": "New Hampshire +30.5", "bid": {"price": 0.35, "qty": 900}}],
         "strike": 30.5, "description": "d", "volume": 1,
         "_feed": [([("kalshi", 0.56, 0.58, 3000)], {"kalshi": {"id": "K", "yes": True}}), ([("kalshi", 0.42, 0.44, 3000)], {"kalshi": {"id": "K", "yes": False}})]}
    t = scan.two_way(m)
    check(abs(t["spread"] - 0.20) < 1e-9 and t["w"][0] <= 0.05 and 0.55 < t["p"][0] < 0.59,
          f"Novig 45 / 65 on -30.5 with Kalshi 56 / 58: the leg's width on Kalshi's board is {t['w'][0]:.2f}, not Novig's {t['spread']:.2f}")
    import inspect
    src_ = inspect.getsource(scan.cfb_candidates)
    check('w = t["w"][i] if own_w and t.get("w") else t["spread"]' in src_ and 'own_w = bool(on is not None and getattr(on, "lines", None))' in src_,
          "the books' width is used on Kalshi's college board only (on.lines); every other board keeps Novig's width")

    base, wide, poly = run("kalshi", False), run("kalshi", True), run("polymarket", True)
    curve = [c for c in wide if any(L.get("curve") for L in c["legs"])]
    check(not any(L.get("curve") for c in base for L in c["legs"]), f"no curve leg where Kalshi lists only Novig's lines ({len(base)} slips)")
    check(len(curve) > 0, f"Kalshi's board makes slips on the rungs Novig lacks: {len(curve)} of {len(wide)}")
    lines = {(L["stat"], L["line"]) for c in curve for L in c["legs"] if L.get("curve")}
    check(lines <= {("cover", -5.5), ("cover", 5.5), ("cover", -10.5), ("cover", 10.5), ("tot", 147.5), ("tot", 153.5)},
          f"every curve leg sits on one of the extra rungs: {sorted(lines)}")
    check(all(c.get("model") is True and c.get("curve") is True for c in curve), "every slip with a curve leg is marked * (model, curve)")
    ok = True
    for c in curve:
        for L in c["legs"]:
            cv = L.get("curve")
            if not cv:
                continue
            ok = ok and L["nv"] is None and L["src"] == "curve" and "on the curve" in L["from"] and abs(L["line"] - cv["line"]) <= scan.CURVE_MAX
            # the true chance of the made-up game (a normal: margin 4.5 sd 12, total 152 sd 16.5) is near the curve's
            mu, sd = ((4.5, 12.0) if L["stat"] == "cover" else (152.0, 16.5))
            cut = scan.curve_cut(L["stat"], L["side"], L["line"])
            true = 1 - sgp.ncdf((cut - (mu if L["stat"] == "tot" and L["side"] == "over" else (-mu if L["stat"] == "tot" else (mu if L["team"] == "Duke" else -mu)))) / sd)
            ok = ok and abs(L["p"] - true) < 0.03
    check(ok, "each curve leg: no Novig outcome, src curve, 'from' its Novig line, within 3 cents of the game's own chance")
    shared = {c["key"]: c for c in wide if not any(L.get("curve") for L in c["legs"])}
    same = all(k in shared and abs(shared[k]["j"] - c["j"]) < 1e-9 and [L["p"] for L in shared[k]["legs"]] == [L["p"] for L in c["legs"]]
               for k, c in ((c["key"], c) for c in base) if k in shared)
    check(same, "a slip on lines both list reads the same with or without the extra rungs")
    check(not any(L.get("curve") for c in poly for L in c["legs"]), f"Polymarket's CBB board: no curve leg ({len(poly)} slips)")

    # ↻: college_again moves the curve leg off its Novig line's book now
    import scan_kalshi as K
    c = json.loads(json.dumps(curve[0]))
    i = next(k for k, L in enumerate(c["legs"]) if L.get("curve"))
    L = c["legs"][i]
    nv = L["curve"]["nv"]
    m = {"outcomes": [{"outcomeId": nv, "name": "x", "bid": {"price": 0.58, "qty": 900}}, {"outcomeId": "o2", "name": "y", "bid": {"price": 0.40, "qty": 900}}],
         "strike": abs(L["curve"]["line"]), "description": "d", "volume": 1}
    others = {nid: ({"outcomes": [{"outcomeId": nid, "name": "x", "bid": {"price": 0.48, "qty": 900}},
                                          {"outcomeId": "z", "name": "y", "bid": {"price": 0.50, "qty": 900}}], "strike": 1.0, "description": "d", "volume": 1}, 0)
              for x in c["legs"] for nid in [x.get("nv") or (x.get("curve") or {}).get("nv")] if nid and nid != nv}
    where = dict(others, **{nv: (m, 0)})
    a = types.SimpleNamespace(league="cbb", max_spread=0.05)
    why = K.college_again(c, a, read=[], memo={("where", "cbb"): where})
    pa = sgp.devig_worst(1 - 0.40, 1 - 0.58)[0]
    want = scan.curve_p(pa, L["stat"], L["side"], L["curve"]["line"], L["line"], L["curve"]["sd"])
    check(why is None and abs(c["legs"][i]["p"] - want) < 1e-9, f"↻ moves the curve leg again: Novig's line now {pa:.3f} -> {c['legs'][i]['p']:.4f}")
    gone = json.loads(json.dumps(curve[0]))
    why = K.college_again(gone, a, memo={("where", "cbb"): others})
    check(bool(why) and "no longer open" in why, "↻ with its Novig line gone: the slip is not bet")

    print("ALL KALSHI CURVE CHECKS PASS" if not fails else f"{len(fails)} FAILED")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    if sys.argv[1:2] == ["--child"]:
        child(sys.argv[2], sys.argv[3] == "1")
        sys.exit(0)
    main()
