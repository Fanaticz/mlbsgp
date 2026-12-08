#!/usr/bin/env python3
"""The slip-building rules of every book's scanner, in one table.

  python3 rules.py          # the table: each rule's value on each book and sport, and every difference with its reason
  python3 rules.py --json   # the same as JSON

Max, 12-8: "Review all sports too for things like that. Not just nba. Hoping after this, any additions will be added
to everything and no more patchwork."

Each scanner (scan.py = Novig, scan_kalshi.py, scan_polymarket.py, scan_prophetx.py) used to state these as its own
argparse defaults and numbers in its builders, so one rule drifted to different values on different books. Now each
reads them here (get), after parsing its options; a value given on the command line still wins.

RULES is the shared value: the one most books use, or Kalshi's where they split evenly or where the others run
Kalshi's own builders. "all" holds every rule; a sport states its own value only where it differs. A rule read on one
sport's boards only (pts_floor: NBA) still has one value under "all": the other sports' scans carry it unread.

OVERRIDES is every place a book differs today: (book, sport or None for every sport, build or None, rule, value,
reason). A reason that starts "UNEXPLAINED: " is a difference the changelog gives no reason for: Max's to-do list.
Moving a book onto the shared value is deleting its line here.

ABSENT is where a book has no code for a rule at all, so no line here can change it: (book, sport or None, rule, what).

This file changes no value: every number here is the one each scanner used before (scripts/rules_check.py).
"""
import json
import sys

BOOKS = ("novig", "kalshi", "polymarket", "prophetx")
SPORTS = ("nba", "nfl", "nhl", "cbb", "cfb", "soccer")
SERVES = {"novig": SPORTS, "kalshi": SPORTS, "polymarket": ("nba", "nfl", "cbb", "cfb"), "prophetx": ("nba", "nfl", "nhl", "cbb", "cfb")}

RULES = {
    "all": {
        # A leg's fair value
        "lo": 0.15,          # a leg's fair value is at least this (NFL, NHL and the lines boards; Kalshi --lo)
        "hi": 0.85,          # and at most this (every board with a band; Novig's Steals + Blocks and NHL game lines too)
        "leg_min": 0.30,     # NBA: every leg of a slip is at least this (Kalshi, Polymarket, ProphetX --leg-min; Max, 12-8: "Use 30% across the board.")
        "stock_leg": 0.30,   # Novig Steals + Blocks: each leg at least this (Kalshi's reads leg_min, also 0.30)
        "pr_leg": 0.30,      # Novig NBA: each leg of the main Points + Rebounds slip at least this ("Kalshi NBA's floor" when it came, 11-19)
        "dd_min": 0.25,      # NBA: a double-double leg at least this (Kalshi, Polymarket; Novig's --dd-leg)
        # The r a slip is asked at
        "min_r": 0.25,       # a pair other than Points + Threes, and an NFL stack
        "line_r": 0.30,      # a player's prop with a game line (NBA Lines, NFL Lines, NHL Lines)
        "pr_r": 0.25,        # Novig NBA: the main Points + Rebounds slip ("Kalshi NBA's bar" when it came, 11-19)
        "stock_r": 0.15,     # Steals + Blocks
        "tri_pts": 19.5,     # NBA 3-Leg: his main points line is at least this
        "tri_r": 0.03,       # NBA 3-Leg: each of the three pair r's is at least this
        "versus_r": 0.15,    # NFL: a QB's prop with the other team's (scan.VERSUS_MIN_R; one constant every book's builders read)
        "int_r": 0.15,       # NFL: a QB's interceptions with his other props (scan_kalshi.INT_MIN_R; the same)
        # The longest fair value a slip is asked at, American (0: no limit)
        "max_fair": 700.0,   # NBA and NFL (Max, 12-2: "Cut down on +700 FVs"); 10+ points floor below
        "pts_floor": 0.30,   # NBA: no slip on a player whose chance of 10+ points is under this (Max, 12-2)
        # NHL teammates and game lines (Kalshi's nhl_candidates, which ProphetX NHL runs too)
        "mate_r": 0.20,      # two teammates' shrunk r
        "nhl_own": 0.25,     # the pair's own r before it is shrunk
        "mate_games": 15,    # games together a pair needs
        "line_share": 0.50,  # share of 5-on-5 minutes on one line
        "per_pair": 2,       # slips a pair of teammates
        "nhl_two": 0.25,     # a 2+ points leg's fair value at least this
        "nhl_max_fair": 1000.0,   # the NHL's longest fair value
        "nhl_game_r": 0.15,  # two of a game's own lines (a team -1.5 with the Over)
        # A price
        "too_good": 1.0,     # a price over this EV is flagged: the fair value may be wrong (scan_kalshi.TOO_GOOD; Polymarket reads it too)
    },
    "nba": {
        "min_r": 0.15,       # NBA pairs (Max, 12-7: "do it"; 0.25 until then)
    },
}

OVERRIDES = [
    # --- the r a pair is asked at
    ("polymarket", "nba", None, "min_r", 0.25,
     "Kept when Kalshi NBA went to 0.15 (12-7: \"Polymarket has its own `--min-r` (0.25)\"); no reason given."),
    ("prophetx", "nba", None, "min_r", 0.25,
     "UNEXPLAINED: ProphetX NBA pairs from r 0.25 (its first note, 12-2: \"his other pairs at r 0.25 or better\", when "
     "Kalshi's was 0.25 too); Kalshi and Novig ask from 0.15 since 12-7."),
    ("novig", None, None, "min_r", 0.15,
     "UNEXPLAINED: Novig's --min-r is 0.15 on every league but the NHL, NFL included; Kalshi, Polymarket and ProphetX "
     "ask NFL pairs and stacks from 0.25 (12-7: \"NFL stacks keep 0.25\")."),
    ("novig", "nhl", None, "min_r", 0.10,
     "UNEXPLAINED: Novig NHL pairs from r 0.10 (its --min-r help: \"0.15; NHL 0.10\"). Kalshi and ProphetX NHL read no "
     "min_r (teammates: mate_r)."),
    # --- a prop with a game line, two game lines
    ("novig", None, None, "line_r", 0.25,
     "UNEXPLAINED: Novig asks a prop with a game line from r 0.25 (NFL Lines, NHL Lines); Kalshi, Polymarket and "
     "ProphetX from 0.30."),
    ("novig", "nba", "team", "line_r", 0.42,
     "Novig NBA Team (11-13): \"prop + spread slips at a fitted r of 0.42 or better were above fair on 33 of 42 "
     "quotes (median +2.0%); at 0.30 to 0.42, 8 of 45 (median -4.0%)\". Kalshi and Polymarket NBA Lines ask from 0.30."),
    ("novig", "nhl", None, "nhl_game_r", 0.25,
     "UNEXPLAINED: Novig NHL asks two of a game's lines from r 0.25 (its --line-r); Kalshi NHL from 0.15 "
     "(--nhl-game-r). Both came the same day (12-7) with no word on why they differ."),
    ("prophetx", "nhl", None, "nhl_game_r", 0.30,
     "UNEXPLAINED: ProphetX NHL's game-line slips are Novig's builder (scan.nhl_game_candidates) run with ProphetX's "
     "--line-r, 0.30; Novig asks them from 0.25, Kalshi from 0.15."),
    # --- the longest fair value
    ("novig", None, None, "max_fair", 0.0,
     "Novig (11-15): \"keep the NFL FVs we scan under +600 ... NFL only\": no cap on its other boards. Kalshi's +700 "
     "(12-2) came later and was not put on Novig."),
    ("novig", "nfl", None, "max_fair", 600.0,
     "Novig NFL (11-15): \"keep the FVs we scan under +600\". Kalshi's NBA and NFL boards stop at +700 (12-2)."),
    ("polymarket", None, None, "max_fair", 0.0,
     "UNEXPLAINED: Polymarket's --max-fair is 0, no cap; Kalshi stops every NBA and NFL board at +700 (12-2). 12-2 "
     "says +700 \"reach[es] its slips already (they are scan_kalshi.candidates')\", which the 0 stops. At 700 here only "
     "the boards candidates() builds (nba3, nba, nbatri) would be cut: Polymarket's main() has no cut of its own."),
    # --- NBA floors
    ("polymarket", None, None, "pts_floor", 0.0,
     "UNEXPLAINED: no 10+ points floor on Polymarket (it set no --pts-floor, so candidates() read 0). Kalshi's is 30% "
     "(12-2: \"limit players without 10+ points\"), and 12-2 says it reaches Polymarket's slips; it did not."),
    ("novig", None, None, "dd_min", 0.10,
     "UNEXPLAINED: Novig's double-double legs from 10% (--dd-leg, and up to 90%); Kalshi and Polymarket from 25% "
     "(12-2: \"For double double, raise floor as well\")."),
]

# The rules that matter on each sport's boards (the printed table shows these). CBB, CFB and soccer slips are the Novig
# builders' (scan.cfb_candidates, soccer_candidates), whose limits are still constants in scan.py (CFB_MAX_FAIR,
# ALT_P, SOCCER_DOG_MIN, ...), not in this table.
SHOWN = {
    "nba": ("leg_min", "hi", "stock_leg", "pr_leg", "dd_min", "min_r", "line_r", "pr_r", "stock_r", "tri_pts", "tri_r",
            "max_fair", "pts_floor", "too_good"),
    "nfl": ("lo", "hi", "min_r", "versus_r", "int_r", "line_r", "max_fair", "too_good"),
    "nhl": ("lo", "hi", "min_r", "line_r", "mate_r", "nhl_own", "mate_games", "line_share", "per_pair", "nhl_two",
            "nhl_game_r", "nhl_max_fair", "too_good"),
    "cbb": ("too_good",), "cfb": ("too_good",), "soccer": ("too_good",),
}

ABSENT = [
    ("prophetx", None, "max_fair", "No longest-fair cap: ProphetX NBA builds its own slips (scan_prophetx.candidates), which read "
                                   "none, and ProphetX NFL runs Kalshi's builders but not the +700 cut in Kalshi's main()."),
    ("prophetx", "nba", "pts_floor", "No 10+ points floor in ProphetX's own NBA builder."),
    ("novig", "nba", "pts_floor", "No 10+ points floor on Novig's NBA builds."),
    ("novig", "nba", "leg_min", "No leg floor on Novig's NBA pairs (12-8: \"Novig's own boards (no floor but Steals + Blocks' 30%)\"); "
                                "its Points + Rebounds slip has pr_leg."),
    ("novig", "nhl", "nhl_max_fair", "No longest-fair cap on Novig NHL; Kalshi and ProphetX NHL stop at +1000."),
    ("novig", None, "too_good", "No check of a price over 100% EV; Kalshi and Polymarket mark such a row "
                                "(Max, 12-4: \"Don't drop any over 100%. Fix that in scanner\")."),
    ("prophetx", None, "too_good", "No check of a price over 100% EV (as Novig)."),
]


def _check():
    """Every override names a book and a rule that exist and gives a reason; ABSENT the same."""
    keys = set(RULES["all"])
    assert all(set(v) <= keys for v in RULES.values()), "a sport states a rule that 'all' has not"
    assert set(RULES) <= {"all"} | set(SPORTS)
    for o in OVERRIDES:
        assert len(o) == 6, o
        book, sport, build, key, value, reason = o
        assert book in BOOKS and (sport is None or sport in SPORTS) and key in keys, o
        assert isinstance(reason, str) and reason.strip(), f"an override with no reason: {o[:4]}"
    assert len({o[:4] for o in OVERRIDES}) == len(OVERRIDES), "two overrides for one place"
    assert all(o[1] is not None for o in OVERRIDES if o[2] is not None), "a build needs its sport"
    assert all(set(v) <= keys for v in SHOWN.values())
    for b in ABSENT:
        assert b[0] in BOOKS and (b[1] is None or b[1] in SPORTS) and b[2] in keys and b[3].strip(), b


_check()


def get(book, sport, key, build=None):
    """The value of rule `key` on `book`'s `sport` board (build: the board or kind, where a rule is per build). The
    most specific line wins: an override for that build, for that sport, for the book's every sport; then the
    sport's shared value, then "all". book None: the shared value alone (a constant every book reads)."""
    if key not in RULES["all"]:
        raise KeyError(f"no rule {key!r}")
    if book is not None:
        if book not in BOOKS:
            raise KeyError(f"no book {book!r}")
        found = {(o[1], o[2]): o[4] for o in OVERRIDES if o[0] == book and o[3] == key}
        for at in ((sport, build), (sport, None), (None, None)):
            if at in found and (at[1] is None or build is not None):
                return found[at]
    return RULES.get(sport, {}).get(key, RULES["all"][key])


def fill(a, book, sport, attrs, build=None):
    """Set each of a's options that is still None from the table. attrs: option names, or {option: rule} where the
    two differ (Novig's --dd-leg is dd_min). A value given on the command line is left as it is."""
    for opt, key in (attrs.items() if isinstance(attrs, dict) else ((k, k) for k in attrs)):
        if getattr(a, opt, None) is None:
            setattr(a, opt, get(book, sport, key, build))
    return a


def table():
    """{"rules", "overrides", "absent", "effective": {sport: {rule: {book: value}}}}."""
    eff = {s: {k: {b: get(b, s, k) for b in BOOKS} for k in RULES["all"]} for s in SPORTS}
    return {"rules": RULES, "overrides": [dict(zip(("book", "sport", "build", "key", "value", "reason"), o)) for o in OVERRIDES],
            "absent": [dict(zip(("book", "sport", "key", "what"), b)) for b in ABSENT], "effective": eff}


def main():
    if "--json" in sys.argv[1:]:
        print(json.dumps(table(), indent=1))
        return
    print("Each rule's value by sport and book. * = this book differs (an override); - = the book has no code for it; "
          "blank = the book has no board for that sport.\n")
    absent = {(b[0], b[1], b[2]) for b in ABSENT}
    for s in SPORTS:
        print(f"{s.upper():8s} {'rule':14s} {'shared':>8s}" + "".join(f"{b:>12s}" for b in BOOKS))
        for k in SHOWN[s]:
            shared = get(None, s, k)
            cells = []
            for b in BOOKS:
                if s not in SERVES[b]:
                    cells.append(f"{'':>12s}")
                    continue
                if (b, s, k) in absent or (b, None, k) in absent:
                    cells.append(f"{'-':>12s}")
                    continue
                v = get(b, s, k)
                cells.append(f"{v:>11g}{'*' if v != shared else ' '}")
            print(f"{'':8s} {k:14s} {shared:>8g}" + "".join(cells))
        print()
    print("Per build (not in the table above):")
    for o in OVERRIDES:
        if o[2] is not None:
            print(f"  {o[0]} {o[1]} {o[2]}: {o[3]} = {o[4]:g}")
    n = sum(1 for o in OVERRIDES if o[5].startswith("UNEXPLAINED: "))
    print(f"\nOverrides ({len(OVERRIDES)}, {n} UNEXPLAINED):")
    for book, sport, build, key, value, reason in OVERRIDES:
        print(f"- {book} {sport or 'every sport'}{' ' + build if build else ''}: {key} = {value:g} (shared "
              f"{get(None, sport, key):g})\n    {reason}")
    print(f"\nAbsent ({len(ABSENT)}):")
    for book, sport, key, what in ABSENT:
        print(f"- {book} {sport or 'every sport'}: {key}. {what}")


if __name__ == "__main__":
    main()
