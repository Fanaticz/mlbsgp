#!/usr/bin/env python3
"""A team's first-half moneyline with its game moneyline (Max, 12-9: "add it everywhere, all books. some MLs push, some
are 3 way. we'll have to make sure we model and price that right").

  python3 scripts/h1_ml_check.py

Checks, no network, no key:
  - the data: cbb_line_correlations.json has fav_1h_ml+fav_ml (two-way: a tied half left out) and fav_1h_win+fav_ml
    (three-way: a tied half a miss), the r inside spread bands under the r over every game at once;
  - the builders' made-up college games (builders_snapshot_check's slate): Novig's and ProphetX's slips take the
    two-way leg at Novig's chance; Kalshi's and Polymarket's the three-way leg at that times (1 - TIE_1H), marked
    tie_loses, with "from" (so the one-minute refresh leaves it);
  - ↻ (scan_kalshi.college_again) on a three-way leg: Novig's two-way now, less a tied half.
Ends with ALL H1 ML CHECKS PASS.
"""
import json
import os
import sys
import types

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
sys.path.insert(0, HERE)
fails = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        fails.append(what)


def main():
    import scan
    import sgp
    D = json.load(open(os.path.join(ROOT, "public", "data", "cbb_line_correlations.json")))["shapes"]
    for k in ("fav_1h_ml+fav_ml", "dog_1h_ml+dog_ml", "fav_1h_win+fav_ml", "dog_1h_win+dog_ml"):
        a = (D.get(k) or {}).get("all") or {}
        check(0.5 < (a.get("r") or 0) < (a.get("r_pooled") or 0), f"{k}: r {a.get('r')} inside spread bands, {a.get('r_pooled')} over all games")
    check(D["fav_1h_win+fav_ml"]["all"]["n"] > D["fav_1h_ml+fav_ml"]["all"]["n"], "three-way keeps the tied halves (as misses), two-way leaves them out")

    import builders_snapshot_check as S
    tie, two = scan.TIE_1H, {}
    for book in ("novig", "prophetx", "kalshi", "polymarket"):
        for sport in ("cbb", "cfb"):
            rows = [c for c in S.run(book, sport)["rows"] if any(("1H ML" in L["text"] or "1H winner" in L["text"]) for L in c["legs"])
                    and any(L["text"].endswith(" ML") and "1H" not in L["text"] for L in c["legs"])]
            three = book in ("kalshi", "polymarket")
            ok = len(rows) == 2
            for c in rows:
                h = next(L for L in c["legs"] if "1H" in L["text"])
                ok = ok and bool(h.get("tie_loses")) == three and (("1H winner" in h["text"]) == three)
                ok = ok and (not three or (h.get("from") and "tied half" in h["from"]))
            check(ok, f"{book} {sport}: both teams' 1H {'winner (three-way, tie_loses)' if three else 'ML (two-way)'} + ML slips")
            if book == "novig":
                two[sport] = {L["text"].split()[0]: L["p"] for c in rows for L in c["legs"] if "1H" in L["text"]}
            elif three:
                got = {L["text"].split()[0]: L["p"] for c in rows for L in c["legs"] if "1H" in L["text"]}
                check(all(abs(got[t] - two[sport][t] * (1 - tie[sport])) < 1e-5 for t in got),
                      f"{book} {sport}: the three-way leg is Novig's two-way x (1 - {tie[sport]})")

    import scan_kalshi as K
    L = {"text": "Duke 1H winner", "stat": "ml", "half": True, "p": 0.5, "width": 0.02, "nv": "nvh1", "id": "KXNCAAMB1H-X-DUKE",
         "yes": True, "tie_loses": True, "from": "x"}
    c = {"book": "kalshi", "legs": [L, {"text": "Duke ML", "stat": "ml", "half": False, "p": 0.6, "width": 0.02, "nv": "nvml", "id": "K2", "yes": True}],
         "j": 0.45, "legs_x": 1 / 0.3}
    m = lambda b0, b1, oid: ({"outcomes": [{"outcomeId": oid, "name": "Duke", "bid": {"price": b0, "qty": 900}},   # noqa: E731
                                           {"outcomeId": oid + "u", "name": "UNC", "bid": {"price": b1, "qty": 900}}], "strike": 0, "description": "d", "volume": 1}, 0)
    where = {"nvh1": m(0.60, 0.38, "nvh1"), "nvml": m(0.62, 0.36, "nvml")}
    why = K.college_again(c, types.SimpleNamespace(league="cbb", max_spread=0.05), memo={("where", "cbb"): where})
    want = sgp.devig_worst(0.62, 0.40)[0] * (1 - tie["cbb"])
    check(why is None and abs(c["legs"][0]["p"] - want) < 1e-9, f"↻ on a three-way leg: Novig's two-way now less a tied half ({c['legs'][0]['p']:.4f})")
    print("ALL H1 ML CHECKS PASS" if not fails else f"{len(fails)} FAILED")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
