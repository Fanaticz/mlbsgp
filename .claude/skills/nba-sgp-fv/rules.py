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

The rules in short (Max, 12-8):
  two game lines: no r floor (game_r 0: any pair whose sides go together)
  prop + game line: 0.30 (line_r; NBA asks from nba_builds.STAR_R 0.10, which line_r does not reach)
  two props: NBA 0.15 (Polymarket 0.25, its weekly combo cap), NFL 0.25
  NBA legs 30%+ (Novig's own NBA pairs: no floor)
  longest fair +700 NBA and NFL (Novig NBA: none); NHL +1000
  points floor 30% of 10+ points (Kalshi, Polymarket), of 7+ (Novig, ProphetX)
  too good: a slip above 100% EV is marked on every book (scan.TOO_GOOD)

scripts/rules_check.py checks each scanner is handed exactly these values.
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
        "line_r": 0.30,      # a player's prop with a game line (NFL Lines and three legs, NHL Lines; Max, 12-8: "Let's make those
                             # the same"). Not read on the NBA: its prop + line slips (Kalshi's and Polymarket's NBA Lines,
                             # Novig's NBA Team) are the best players' builds, asked from nba_builds.STAR_R (0.10) since 12-4
        "pr_r": 0.25,        # Novig NBA: the main Points + Rebounds slip ("Kalshi NBA's bar" when it came, 11-19)
        "stock_r": 0.15,     # Steals + Blocks
        "tri_pts": 19.5,     # NBA 3-Leg: his main points line is at least this
        "tri_r": 0.03,       # NBA 3-Leg: each of the three pair r's is at least this
        "versus_r": 0.15,    # NFL: a QB's prop with the other team's (scan.VERSUS_MIN_R; one constant every book's builders read)
        "int_r": 0.15,       # NFL: a QB's interceptions with his other props (scan_kalshi.INT_MIN_R; the same)
        # The longest fair value a slip is asked at, American (0: no limit)
        "max_fair": 0.0,     # no limit, but on the NBA and NFL boards (below)
        "pts_floor": 0.30,   # NBA: no slip on a player whose chance of pts_floor_line+ points is under this (Max, 12-2)
        "pts_floor_line": 10,   # the points that floor is of: 10+ (Max, 12-8: "10 points for Kalshi is fine")
        # NHL teammates and game lines (Kalshi's nhl_candidates, which ProphetX NHL runs too)
        "mate_r": 0.20,      # two teammates' shrunk r
        "nhl_own": 0.25,     # the pair's own r before it is shrunk
        "mate_games": 15,    # games together a pair needs
        "line_share": 0.50,  # share of 5-on-5 minutes on one line
        "per_pair": 2,       # slips a pair of teammates
        "nhl_two": 0.25,     # a 2+ points leg's fair value at least this
        "nhl_max_fair": 1000.0,   # the NHL's longest fair value
        # Two of a game's own lines (moneyline, spread, total, team total of one game: the NHL's pairs, the NBA game-line
        # shapes, the NFL quarters and halves). No floor on how strongly they go together (Max, 12-8, sending Kalshi's
        # "BKN moneyline, Under 224.5 · 4.93x · +12.0%": "Just don't want to miss plays like this where correlation is
        # .04 or something but priced way off"). 0: every pair whose sides go together, however weakly. A pair measured
        # under 0 is the other pairing of one that is asked (a team -1.5 with the Under, the favourite with the Under).
        "game_r": 0.0,
        # A price
        "too_good": 1.0,     # a price over this EV is flagged: the fair value may be wrong (scan.TOO_GOOD; every book's rows since 12-8, Max: "sure")
    },
    "nba": {
        "min_r": 0.15,       # NBA pairs (Max, 12-7: "do it"; 0.25 until then)
        "max_fair": 700.0,   # Max, 12-2: "Cut down on +700 FVs"; 12-8, on Polymarket and ProphetX too: "+700 works"
    },
    "nfl": {
        "max_fair": 700.0,   # Max, 12-1: the same cutoff for the NFL; 12-8, Novig's from +600: "700"
    },
}

OVERRIDES = [
    # --- the r a pair is asked at
    ("polymarket", "nba", None, "min_r", 0.25,
     "Polymarket's weekly allowance of new combos (3,000, POLY_COMBO_CAP) is spent on the pairs at r 0.25 or better. "
     "Kalshi, Novig and ProphetX ask from 0.15; Max left Polymarket's as it is (12-8: \"Do whatever you think on the "
     "correlation floor\")."),
    ("novig", None, None, "min_r", 0.15,
     "UNEXPLAINED: Novig's --min-r is 0.15 on every league but the NHL, NFL included; Kalshi, Polymarket and ProphetX "
     "ask NFL pairs and stacks from 0.25 (12-7: \"NFL stacks keep 0.25\")."),
    ("novig", "nhl", None, "min_r", 0.10,
     "UNEXPLAINED: Novig NHL pairs from r 0.10 (its --min-r help: \"0.15; NHL 0.10\"). Kalshi and ProphetX NHL read no "
     "min_r (teammates: mate_r)."),
    # --- a prop with a game line, two game lines
    # --- the longest fair value
    ("novig", "nba", None, "max_fair", 0.0,
     "Novig NBA keeps no cap (11-15, the cap was \"NFL only\"; 12-8, Max moved Novig's NFL to +700 and left its NBA)."),
    # --- NBA floors
    ("novig", "nba", None, "pts_floor_line", 7,
     "Max, 12-8: \"I don't mind bench players. 10 points for Kalshi is fine. Novig and px, use 7\": 30% of 7+ points."),
    ("prophetx", "nba", None, "pts_floor_line", 7,
     "Max, 12-8: \"I don't mind bench players. 10 points for Kalshi is fine. Novig and px, use 7\": 30% of 7+ points."),
    ("novig", None, None, "dd_min", 0.10,
     "UNEXPLAINED: Novig's double-double legs from 10% (--dd-leg, and up to 90%); Kalshi and Polymarket from 25% "
     "(12-2: \"For double double, raise floor as well\")."),
]

# The rules that matter on each sport's boards (the printed table shows these). CBB, CFB and soccer slips are the Novig
# builders' (scan.cfb_candidates, soccer_candidates), whose limits are still constants in scan.py (CFB_MAX_FAIR,
# ALT_P, SOCCER_DOG_MIN, ...), not in this table.
SHOWN = {
    "nba": ("game_r", "leg_min", "hi", "stock_leg", "pr_leg", "dd_min", "min_r", "line_r", "pr_r", "stock_r", "tri_pts", "tri_r",
            "max_fair", "pts_floor", "pts_floor_line", "too_good"),
    "nfl": ("lo", "hi", "min_r", "versus_r", "int_r", "line_r", "game_r", "max_fair", "too_good"),
    "nhl": ("lo", "hi", "min_r", "line_r", "mate_r", "nhl_own", "mate_games", "line_share", "per_pair", "nhl_two",
            "game_r", "nhl_max_fair", "too_good"),
    "cbb": ("game_r", "too_good"), "cfb": ("game_r", "too_good"), "soccer": ("game_r", "too_good"),
}

ABSENT = [
    ("novig", "nba", "leg_min", "No leg floor on Novig's NBA pairs (12-8: \"Novig's own boards (no floor but Steals + Blocks' 30%)\"); "
                                "its Points + Rebounds slip has pr_leg."),
    ("novig", "nhl", "per_pair", "Novig NHL caps teammates' slips per skater by r (--per 3), not per pair; Kalshi's own "
                                 "r, line share, 15 games, 2+ points at 25% and +1000 apply there since 12-8."),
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
