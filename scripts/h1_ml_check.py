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
  - ↻ (scan_kalshi.college_again) on a three-way leg: Novig's two-way now, less a tied half;
  - the NFL: nfl_q1_td.json's h1win+ml and h1ml+ml; builds.q1_two_way; ProphetX's 1H ML + ML slips off the
    exchanges' three-way books.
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
                    and any(L["text"].endswith(" ML") and "1H" not in L["text"] for L in c["legs"])
                    and len(c["legs"]) == 2]   # the pairs; CFB's 1H ML + ML + team total triples (12-15) are cbb_lines_check's
            three = book in ("kalshi", "polymarket")
            if (book, sport) == ("prophetx", "cbb"):   # ProphetX's CBB first half off since 12-15 (scan.COLLEGE_DROP): none
                check(not rows, f"{book} {sport}: no first-half slips (off since 12-15)")
                continue
            ok = len(rows) == 2
            for c in rows:
                h = next(L for L in c["legs"] if "1H" in L["text"])
                ok = ok and bool(h.get("tie_loses")) == three and (("1H winner" in h["text"]) == three)
                ok = ok and (not three or (h.get("from") and "tied half" in h["from"]))
            check(ok, f"{book} {sport}: both teams' 1H {'winner (three-way, tie_loses)' if three else 'ML (two-way)'} + ML slips")
            if book == "novig":
                two[sport] = {L["text"].split()[0]: L["p"] for c in rows for L in c["legs"] if "1H" in L["text"]}
            elif three:
                # (12-15: the tied half's chance at the game's spread, off the file's tie_1h; the leg carries it)
                got = {L["text"].split()[0]: (L["p"], L.get("tie")) for c in rows for L in c["legs"] if "1H" in L["text"]}
                check(all(v[1] and 0.005 < v[1] < 0.1 and abs(v[0] - two[sport][t] * (1 - v[1])) < 1e-5 for t, v in got.items()),
                      f"{book} {sport}: the three-way leg is Novig's two-way x (1 - the tied half at this spread, {sorted({v[1] for v in got.values()})})")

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
    # Novig's price is not asked for a slip with a three-way leg: its "nv" is Novig's two-way 1H ML, another bet (Max, 12-15:
    # "I think these are different markets")
    asked = []
    keep = K.novig.parlay
    K.novig.parlay = lambda ids: (asked.append(ids), (None, "x"))[1]
    try:
        how = K.novig_price(c)
    finally:
        K.novig.parlay = keep
    check(how == "refused" and not asked and "novig_x" not in c, "a three-way 1H winner slip: Novig's price (its two-way 1H ML) not asked")
    # the NFL (nflq1 board): the data's two pairs, and ProphetX's two-way leg priced off the exchanges' three-way books
    N = json.load(open(os.path.join(ROOT, "public", "data", "nfl_q1_td.json")))["pairs"]
    check(all(isinstance(N.get(k), float) and 0.5 < N[k] < 0.9 for k in ("h1win+ml", "h1ml+ml")) and N["h1ml+ml"] > N["h1win+ml"],
          f"NFL data: 1H winner + ML r {N.get('h1win+ml')} (a tied half a miss), 1H ML + ML {N.get('h1ml+ml')} (a tied half left out)")
    import builds
    three = {"h1win": {"DAL": {"bid": 0.50, "ask": 0.52}, "SEA": {"bid": 0.38, "ask": 0.40}, "TIE": {"bid": 0.07, "ask": 0.09}}}
    g = builds.q1_two_way(dict(three))
    check(abs(g["h1ml"]["DAL"]["bid"] - 0.50 / 0.92) < 1e-9 and g["h1ml"]["DAL"]["ticker"] is None,
          "q1_two_way: a two-way book off a three-way one (a team over one less the tie), no ticker")
    g = builds.q1_two_way({"h1win": {"DAL": {"bid": 0.50, "ask": 0.52}, "SEA": {"bid": 0.38, "ask": 0.40}}})
    check(abs(g["h1ml"]["SEA"]["ask"] - 0.40 / 0.90) < 1e-9, "q1_two_way: no tie market, the tie is what the teams' mids leave")
    rows = {"nfl-dal-sea": {"starts": "2026-12-14T21:00:00Z",
                            "h1ml": {t: {"ticker": f"px-h1-{t}", "event": "9"} for t in ("DAL", "SEA")},
                            "ml": {t: {"ticker": f"px-ml-{t}", "event": "9"} for t in ("DAL", "SEA")}}}
    px = builds.q1_two_way({"starts": 0, **three, "ml": {"DAL": {"bid": 0.59, "ask": 0.61}, "SEA": {"bid": 0.39, "ask": 0.41}}})
    for kd in ("h1ml", "ml"):
        for t, r in rows["nfl-dal-sea"][kd].items():
            r.update(bid=px[kd][t]["bid"], ask=px[kd][t]["ask"], size=None)
    other = {"x": {"starts": 0, **three, "ml": {"DAL": {"bid": 0.59, "ask": 0.61}, "SEA": {"bid": 0.39, "ask": 0.41}}}}
    old_novig = builds.q1_novig
    builds.q1_novig = lambda a: {}
    try:
        cs, _ = builds.nflq1_candidates(types.SimpleNamespace(max_spread=0.05, kalshi_spread=0.05, max=0, q1_all=True),
                                        rows=lambda a: rows, other_rows=lambda a: other, books=("polymarket", "kalshi"))
    finally:
        builds.q1_novig = old_novig
    got = [c for c in cs if c["shape"] == "nfl:h1ml+ml"]
    dal = next((c for c in got if c["team"] == "DAL"), None)
    check(len(got) == 2 and dal and dal["r"] == N["h1ml+ml"] and [L["id"] for L in dal["legs"]] == ["px-h1-DAL", "px-ml-DAL"],
          "ProphetX's NFL: both teams' 1H ML + ML slips at the two-way r, on its own markets")
    p1 = dal and next(L["p"] for L in dal["legs"] if L["id"] == "px-h1-DAL")
    check(p1 and abs(p1 - sgp.devig_worst(0.51 / 0.92, 0.39 / 0.92)[0]) < 0.02,
          f"ProphetX's 1H ML leg: the three-way books over one less the tie ({p1 and round(p1, 4)})")
    print("ALL H1 ML CHECKS PASS" if not fails else f"{len(fails)} FAILED")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
