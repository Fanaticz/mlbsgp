#!/usr/bin/env python3
"""Underdog's board read into picks, each at our fair (underdog.py picks, app_price, price_all; Max, 12-30). A made-up board and a
stand-in for leg_refresh.price_prop: no network, no key.
  1. A full-game prop of a stat we price is read: player, his own team, game, start, line, side, multiplier.
  2. Left out: a half's prop, a stat with no fair, a college game, a game begun, a line in play, a line taken down, a whole-number line, and
     one option taken down while its other side stays.
  3. "assists" is an NBA stat and an NHL one, and an NFL defender's ("assists" on a tackle) is neither.
  4. Each side gets its own fair, never the other's or 1 less it; a pick with no fair is left out; a line is priced once for its two sides.
  5. Out of time is said, and one pick's trouble does not stop the rest.
  6. The app's fair is taken for the same player, stat, line, side and day alone; the picks it has none on are left over.
Expected final line: "underdog_check.py: ALL PASS"
"""
import os
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "underdog-boost"))
import leg_refresh  # noqa: E402
import underdog  # noqa: E402

fails = 0


def ok(c, what):
    global fails
    fails += not c
    print(("ok   " if c else "FAIL ") + what)


NOW = underdog.ms("2026-12-30T12:00:00Z")
ok(NOW == 1798632000000, "a start time read as UTC ms")
SPORT = {"tatum": "NBA", "pasta": "NHL", "chase": "NFL", "cade": "CBB", "late": "NBA"}
B = {"players": [{"id": k, "first_name": None if k == "late" else k.title(), "last_name": "Test", "sport_id": s} for k, s in SPORT.items()],
     "games": [{"id": i, "abbreviated_title": t, "home_team_id": "H", "away_team_id": "A", "scheduled_at": at} for i, t, at in (
         (1, "BOS @ CHI", "2026-12-31T01:00:00Z"), (2, "BOS @ NYR", "2026-12-31T00:00:00Z"), (3, "BAL @ CIN", "2027-01-01T01:15:00Z"),
         (4, "TOL @ MICH", "2026-12-30T17:00:00Z"), (5, "NOP @ DET", "2026-12-30T11:00:00Z"))],
     "appearances": [{"id": "a" + k, "player_id": k, "match_id": g, "match_type": "Game", "team_id": t}
                     for k, g, t in (("tatum", 1, "A"), ("pasta", 2, "A"), ("chase", 3, "H"), ("cade", 4, "H"), ("late", 5, "H"))],
     "over_under_lines": []}


def line(who, stat, n, hi="1.0", lo="1.0", **k):
    opt = [{"id": f"{who}-{stat}-{n}-{c}", "choice": c, "payout_multiplier": m, "american_price": "-112", "status": "active"}
           for c, m in (("higher", hi), ("lower", lo)) if m]
    row = {"stat_value": str(n), "status": "active", "live_event": False, "options": opt,
           "over_under": {"appearance_stat": {"appearance_id": "a" + who, "stat": stat}}}
    row.update(k)
    B["over_under_lines"].append(row)
    return row


line("tatum", "points", 27.5)
line("tatum", "assists", 6.5, "1.04", None)
line("pasta", "assists", 0.5, "1.1", "0.84")
line("chase", "assists", 1.5)            # a defender's assisted tackles
line("chase", "period_1_2_receiving_yds", 40.5)
line("chase", "receiving_yds", 88.5)
line("chase", "receiving_rec", 7)        # can tie
line("chase", "rush_rec_tds", 0.5, status="suspended")
line("chase", "rushing_yds", 3.5, live_event=True)
line("tatum", "fantasy_points", 48.5)
line("cade", "points", 15.5)
line("late", "points", 21.5)
line("tatum", "rebounds", 8.5)["options"][0]["status"] = "suspended"

got, board = underdog.picks(B, NOW)
have = {(x["player"], x["stat"], x["line"], x["side"]) for x in got}
ok(have == {("Tatum Test", "pts", 27.5, "over"), ("Tatum Test", "pts", 27.5, "under"), ("Tatum Test", "ast", 6.5, "over"), ("Tatum Test", "reb", 8.5, "under"),
            ("Pasta Test", "ast", 0.5, "over"), ("Pasta Test", "ast", 0.5, "under"), ("Chase Test", "yds", 88.5, "over"), ("Chase Test", "yds", 88.5, "under")},
   f"1-3. the picks read, and no other ({sorted(have)})")
ok(board == 12, f"every line of the three leagues counted, the college one not ({board})")
t = next(x for x in got if x["stat"] == "ast" and x["player"] == "Tatum Test")
ok((t["team"], t["game"], t["starts"], t["m"], t["sport"]) == ("BOS", "BOS @ CHI", underdog.ms("2026-12-31T01:00:00Z"), 1.04, "nba"), "1. his team, game, start and multiplier")
ok(next(x for x in got if x["player"] == "Chase Test")["team"] == "CIN", "1. a home player's team")
every = {s for m in underdog.STATS.values() for s in m.values()}
ok(every <= set(leg_refresh.novig.ALL_TYPES), f"each stat is one leg_refresh prices ({every - set(leg_refresh.novig.ALL_TYPES)})")

asked = []


def stand_in(leg, run, stats):
    asked.append((leg["player"], leg["stat"]))
    if leg["stat"] == "yds":
        raise ValueError("a bad row")
    if leg["stat"] == "reb":
        return {"over": 0.4}, "novig"    # no Under
    return ({"over": 0.52, "under": 0.45}, "kalshi+novig") if leg["starts"] else None


leg_refresh.price_prop = stand_in
out, errors = underdog.price_all(got, 30)
by = {(x["player"], x["stat"], x["side"]): x["p"] for x in out}
ok(by == {("Tatum Test", "pts", "over"): 0.52, ("Tatum Test", "pts", "under"): 0.45, ("Tatum Test", "ast", "over"): 0.52,
          ("Pasta Test", "ast", "over"): 0.52, ("Pasta Test", "ast", "under"): 0.45}, f"4. each side its own fair, none made up ({by})")
ok(len(asked) == len(set(asked)) == 5, f"4. a line priced once for its two sides ({len(asked)})")
ok(len(errors) == 1 and "a bad row" in errors[0], f"5. one pick's trouble said, the rest priced ({errors})")
out, errors = underdog.price_all(got, -1)
ok(not out and "out of time" in errors[0], "5. out of time is said")
K = "nba|tatum test|pts|27.5|2026-12-30"   # (his game is 8 PM ET on the 30th, the 31st in UTC)
have, rest = underdog.app_price(got, {"nba": {K: {"over": 0.53}, "nba|tatum test|ast|5.5|2026-12-30": {"over": 0.6}, "nba|tatum test|reb|8.5|2026-12-31": {"under": 0.6}}})
ok([(x["stat"], x["side"], x["p"]) for x in have] == [("pts", "over", 0.53)] and len(rest) == len(got) - 1,
   f"6. the app's fair on that line, side and day, no other ({[(x['stat'], x['side'], x['p']) for x in have]})")
print("underdog_check.py: ALL PASS" if not fails else f"{fails} FAILED")
sys.exit(bool(fails))
