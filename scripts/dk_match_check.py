#!/usr/bin/env python3
"""Checks for four DraftKings fixes (12-4). No network, no key.

  1. _pitcher_matches / _props_for_player: a player is not matched to another
     with the same last name (Jalen Williams is not Jaylin Williams, Jrue
     Holiday is not Aaron Holiday). A last name alone (OCR dropped the first
     name) still matches.
  2. _event_for_nba_candidate: "DEN" finds the Nuggets, not "gol-den state";
     "SA" finds the Spurs, not "sa-cramento".
  3. _get_with_retry_inner: a 404 raises at once instead of six retries with
     backoff; a 403 and a 500 are still retried.
  4. scan_dk.py: a slip reads "DraftKings won't combine these legs" only when
     DraftKings refused that slip, not every slip after the first refusal.

Run: python3 scripts/dk_match_check.py
Expected final line: "dk_match_check: PASS"
"""
import io
import json
import os
import sys
from contextlib import redirect_stdout

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
os.environ.pop("DK_IMPERSONATE", None)
import dk_api as D  # noqa: E402

failures = []


def check(ok, label):
    print(("  ok: " if ok else "  FAIL: ") + label)
    if not ok:
        failures.append(label)


# --- 1. player names -------------------------------------------------------
def nba_prop(name, sid, side="Over"):
    return {"selectionId": sid, "player": name, "outcomeType": side, "points": 5.5,
            "marketName": name + " Rebounds O/U", "subcategory": "Rebounds O/U",
            "marketType": "Player Rebounds", "oddsAmerican": "+100", "isNbaProp": True}


check(not D._pitcher_matches("Jrue Holiday", "Aaron Holiday"), "Jrue Holiday is not Aaron Holiday")
check(D._pitcher_matches("Kris Bubic", "K Bubic"), "Kris Bubic is K Bubic")
check(D._pitcher_matches("Kris Bubic", "kris bubic"), "case doesn't matter")
check(D._pitcher_matches("Bubic", "Kris Bubic"), "a last name alone (OCR) still matches")
check(not D._pitcher_matches("Kris Bubic", "Kris Sale"), "different last names don't match")

# Jaylin's prop first in the list: the old matcher took it for Jalen.
props = [nba_prop("Jaylin Williams", "jaylin-o"), nba_prop("Jaylin Williams", "jaylin-u", "Under"),
         nba_prop("Jalen Williams", "jalen-o"), nba_prop("Jalen Williams", "jalen-u", "Under")]
m = D._match_leg_to_dk_nba("Jalen Williams", "Rebounds", "over", 5.5, props)
check(m and m["selection_id"] == "jalen-o", f"Jalen Williams gets his own line (got {m and m['selection_id']})")
check(m and m["opposite_selection_id"] == "jalen-u", "and his own Under for the no-vig")
m = D._match_leg_to_dk_nba("Jaylin Williams", "Rebounds", "over", 5.5, props)
check(m and m["selection_id"] == "jaylin-o", "Jaylin Williams still gets his")
# Jalen listed, but not at this line: no match, rather than Jaylin's.
m = D._match_leg_to_dk_nba("Jalen Williams", "Rebounds", "over", 5.5, props[:2] + [dict(props[2], points=6.5)])
check(m is None, "Jalen without this line is no match, not Jaylin's line")
props_h = [nba_prop("Aaron Holiday", "aaron-o"), nba_prop("Jrue Holiday", "jrue-o")]
m = D._match_leg_to_dk_nba("Jrue Holiday", "Rebounds", "over", 5.5, props_h)
check(m and m["selection_id"] == "jrue-o", "Jrue Holiday gets his own line")

# MLB batter: same idea through _match_leg_to_dk_batter.
def bat(name, sid, side="Over"):
    return {"selectionId": sid, "player": name, "outcomeType": side, "points": 0.5,
            "marketName": name + " Hits O/U", "subcategory": "Hits O/U", "marketType": "Hits",
            "oddsAmerican": "-150", "isBatterProp": True}


bp = [bat("Josh Naylor", "josh-o"), bat("Bo Naylor", "bo-o"), bat("Bo Naylor", "bo-u", "Under")]
m = D._match_leg_to_dk_batter("Over 0.5 Hits", bp, "Bo Naylor")
check(m and m["selection_id"] == "bo-o", "batter Bo Naylor gets his own line")
m = D._match_leg_to_dk_batter("Over 0.5 Hits", bp, "B Naylor")
check(m and m["selection_id"] == "bo-o", "batter 'B Naylor' is Bo, not Josh")

# MLB pitcher: _match_leg_to_dk.
pp = [{"selectionId": "luis-k", "player": "Luis Castillo", "outcomeType": "Over", "points": 5.5,
       "marketName": "Strikeouts O/U", "subcategory": "Strikeouts O/U", "marketType": "Strikeouts", "isPitcherProp": True},
      {"selectionId": "jose-k", "player": "Jose Castillo", "outcomeType": "Over", "points": 5.5,
       "marketName": "Strikeouts O/U", "subcategory": "Strikeouts O/U", "marketType": "Strikeouts", "isPitcherProp": True}]
check(D._match_leg_to_dk({"leg": "Over 5.5 Strikeouts"}, pp, "Jose Castillo") == "jose-k", "pitcher Jose Castillo gets his own line")
check(D._match_leg_to_dk({"leg": "Over 5.5 Strikeouts"}, pp, "Castillo") == "luis-k", "pitcher by last name alone still matches")


# --- 2. NBA team → event ---------------------------------------------------
EV = [{"id": "gsw", "homeTeam": "Golden State Warriors", "awayTeam": "Los Angeles Lakers", "homeShort": "GS", "awayShort": "LAL"},
      {"id": "sac", "homeTeam": "Sacramento Kings", "awayTeam": "Phoenix Suns", "homeShort": "SAC", "awayShort": "PHX"},
      {"id": "den", "homeTeam": "Denver Nuggets", "awayTeam": "Utah Jazz", "homeShort": "DEN", "awayShort": "UTA"},
      {"id": "sas", "homeTeam": "San Antonio Spurs", "awayTeam": "Miami Heat", "homeShort": "SA", "awayShort": "MIA"}]


def ev(team="", game=""):
    e = D._event_for_nba_candidate({"team": team, "game": game}, EV)
    return e and e["id"]


check(ev("DEN") == "den", f"DEN is the Nuggets (got {ev('DEN')})")
check(ev("SA") == "sas", f"SA is the Spurs (got {ev('SA')})")
check(ev("Nuggets") == "den", "a nickname still finds its event")
check(ev("Golden State Warriors") == "gsw", "a full name still finds its event")
check(ev("Golden State") == "gsw", "a city still finds its event")
check(ev("Kings") == "sac", "Kings is Sacramento")
check(ev("XYZ") is None, "an unknown team is no event")


# --- 3. GET retry on a 4xx -------------------------------------------------
class _HTTPErr(Exception):
    pass


class _Resp:
    def __init__(self, status):
        self.status_code = status

    def raise_for_status(self):
        if self.status_code >= 400:
            raise _HTTPErr(str(self.status_code))


class _Sess:
    def __init__(self, statuses):
        self.statuses = list(statuses)
        self.calls = 0

    def get(self, url, params=None, timeout=None):
        self.calls += 1
        return _Resp(self.statuses.pop(0) if len(self.statuses) > 1 else self.statuses[0])


SLEEPS = []
D._time.sleep = lambda s: SLEEPS.append(s)
D._rotate_session = lambda retire=None: None
_old_session = D.session


def get_with(statuses):
    SLEEPS.clear()
    D._cooloff_until = 0
    s = _Sess(statuses)
    D.session = s
    try:
        r = D._get_with_retry_inner("https://example.invalid/x")
        return s.calls, r.status_code
    except _HTTPErr as e:
        return s.calls, "raised " + str(e)
    except RuntimeError:
        return s.calls, "gave up"


calls, got = get_with([404])
check(calls == 1 and got == "raised 404" and not SLEEPS, f"a 404 raises at once (calls {calls}, {got}, {len(SLEEPS)} sleeps)")
calls, got = get_with([401])
check(calls == 1 and got == "raised 401", f"a 401 raises at once (calls {calls})")
calls, got = get_with([403, 200])
check(calls == 2 and got == 200, f"a 403 is still retried (calls {calls}, {got})")
calls, got = get_with([429, 200])
check(calls == 2 and got == 200, f"a 429 is still retried (calls {calls}, {got})")
calls, got = get_with([500, 200])
check(calls == 2 and got == 200, f"a 500 is still retried (calls {calls}, {got})")
calls, got = get_with([404, 200])
check(calls == 1, "nothing is asked after a 404")
D.session = _old_session


# --- 4. scan_dk.py's miss reason --------------------------------------------
import scan_dk  # noqa: E402

cands = [{"id": f"p{i}", "key": f"k{i}", "player": f"Player {i}", "label": "Pts + 3PM",
          "legs": [{"id": f"s{i}a"}, {"id": f"s{i}b"}]} for i in range(3)]
scan_dk.candidates = lambda dk, a: (cands, {"generated_at": "2026-12-04T00:00:00"})
scan_dk.PACE_S = 0
D._PRICE_DIAG["incompatible"] = 0
D._PRICE_DIAG["http"] = {}
D._PRICE_DIAG["skipped_blocked"] = 0
N = [0]


def fake_price(ids):
    # The first slip DraftKings refuses as incompatible; the next two just get no price.
    N[0] += 1
    if N[0] == 1:
        D._PRICE_DIAG["incompatible"] += 1
    return None


D._price_combo = fake_price
argv = sys.argv
sys.argv = ["scan_dk.py", "--json"]
buf = io.StringIO()
with redirect_stdout(buf):
    scan_dk.main()
sys.argv = argv
why = [e["why"] for e in map(json.loads, buf.getvalue().splitlines()) if e.get("type") == "miss"]
check(why == ["DraftKings won't combine these legs", "no price", "no price"],
      f"only the refused slip reads 'won't combine' (got {why})")

print()
if failures:
    print(f"dk_match_check: FAIL ({len(failures)})")
    sys.exit(1)
print("dk_match_check: PASS")
