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
  prop + game line: 0.30 (line_r; NFL 0.25 since 12-22; NBA asks from nba_builds.STAR_R 0.10, which line_r does not reach)
  two props: NBA 0.15 (Polymarket 0.25, its weekly combo cap), NFL 0.25
  NBA legs 30%+ (Novig's own NBA pairs: no floor)
  longest fair +700 NBA and NFL (Novig NBA: none); NHL +1000
  points floor 30% of 10+ points (Kalshi, Polymarket), of 7+ (Novig, ProphetX)
  too good: a slip above 100% EV is marked on every book (scan.TOO_GOOD)
  how many: no count a player, a pair, a leg or a game on any book (12-8, "as many slips as possible"); each book asks
    down one ranked list (book_util.rank_slips) until its budget (BUDGETS) is spent

scripts/rules_check.py checks each scanner is handed exactly these values.
"""
import json
import sys

BOOKS = ("novig", "kalshi", "polymarket", "prophetx")
SPORTS = ("nba", "nfl", "nhl", "cbb", "cfb", "soccer")
SERVES = {"novig": SPORTS, "kalshi": SPORTS, "polymarket": ("nba", "nfl", "cbb", "cfb"), "prophetx": SPORTS}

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
        "tri_r": -1.0,       # NBA three legs: each of the three pair r's is at least this (-1: any r, a negative one too).
                             # Novig's since 11-12; every book's since 12-8 (Max: "add that everywhere (3s)"; the
                             # exchanges' 3-Leg board asked 0.03)
        "versus_r": 0.10,    # NFL: a QB's prop with the other team's (scan.VERSUS_MIN_R; one constant every book's builders read)
        "tri_line_r": 0.30,  # NFL three legs with a game line: the better of the two props' r with it (line_r until 12-22)
        "q1_prop_r": 0.30,   # NFL 1Q / 1H board: a team's touchdowns, yards or field goals with a line (line_r until 12-22)
        "stack_low_r": 0.25, # NFL: a QB's passing yards with his WR's TD, or passing TDs with his WR's yards (scan.STACK_LOW);
                             # Novig's is lower (below)
        "int_r": 0.15,       # NFL: a QB's interceptions with his other props (builds.INT_MIN_R; the same)
        # The longest fair value a slip is asked at, American (0: no limit)
        "max_fair": 0.0,     # no limit, but on the NBA and NFL boards (below)
        "pts_floor": 0.30,   # NBA: no slip on a player whose chance of pts_floor_line+ points is under this (Max, 12-2)
        "pts_floor_line": 10,   # the points that floor is of: 10+ (Max, 12-8: "10 points for Kalshi is fine")
        # NHL teammates and game lines (Kalshi's nhl_candidates, which ProphetX NHL runs too)
        "mate_r": 0.20,      # two teammates' shrunk r
        "nhl_own": 0.25,     # the pair's own r before it is shrunk; not two forwards at line_share (12-29, builds.nhl_mate_slip)
        "mate_games": 15,    # games together a pair needs
        "line_share": 0.50,  # share of 5-on-5 minutes on one line
        "nhl_new_line": 0,   # 1: two forwards on one first or second line tonight are asked with no line_share and no nhl_own
                             # (builds.nhl_mate_pair, "listed"). Novig's alone (below)
        "nhl_new_cut": 0.03,  # ... and the r taken off such a pair whose line_share is short ("new line"): measured 12-22
        "nhl_zero": 0,       # 1: 0 points + 0 points for a pair whose 1+ points Overs pass (both Unders, the same r). Novig's alone
        "per_pair": 0,       # slips a pair of teammates (0: no cap; 2 until 12-8)
        "line_each_kind": 0,  # a skater's leg with a game line (builds.nhl_skater_lines): 1, his best with each kind of line
                              # (moneyline, puck line, total, team total), per in all; 0, every one at --line-r or more,
                              # highest r first (12-8: 0 on every book, with per 0, so no pairing is left out for its kind)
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
        # How wide a book a leg's fair value is read from (a chance: ask less bid)
        "max_spread": 0.05,  # Novig's book on the leg's line (novig.MAX_SPREAD; every book's --max-spread; wider is "rough")
        "book_spread": 0.05, # an exchange's own book where Novig's is not tight (Kalshi's and Polymarket's --kalshi-spread,
                             # ProphetX's --px-spread, scan.KALSHI["spread"], game_lines.PM_SPREAD)
        "alt_spread": 0.08,  # Novig NBA: the book under a second threes milestone (scan.py --alt-spread)
        # How many slips. Every one of these is 0, no cap, on every book since 12-8 (Max: "I want as many slips as possible
        # on every board. I like more."). The builders build everything that clears the floors; each book then asks down
        # one ranked list (book_util.rank_slips) until its own budget (BUDGETS below) runs out.
        "per": 0,            # slips a player of each kind, highest r first (--per: NFL stacks, lines and teammates, NBA prop + line
                             # and Steals + Blocks, NHL teammates a skater). Was 2 (Novig 3; NHL 3; Novig NHL Lines 4)
        "tri_per": 0,        # NFL three legs: slips a player leads (builds.nfl_three). Was 3, at most two of a shape and one of
                             # each kind of game line; those two went with it
        "nhl_game_per": 0,   # NHL: game-line slips a game, the most lift first (scan.NHL_GAME_PER). Was 8
        "q1_per": 0,         # NFL 1Q / 1H: slips a game, the most lift first (builds.NFL_Q1_PER_GAME). Was 40
        "game_per_leg": 2,   # NBA game lines: each leg on the 2 lines of its kind nearest even, within 13 points of 50%
                             # (builds.nba_game_shapes per_leg). 0 (every line within the 13 points) from 12-8 to 12-10: about
                             # 11,000 Novig NBA slips and 9,000 ProphetX (Max, 12-10: "We probably need to cut some. That's
                             # to many"). Novig's Team board was 1 before 12-8
        # NFL 1Q / 1H (builds.nflq1_candidates, Kalshi's and Polymarket's nflq1)
        "q1_lo": 0.30,       # a spread or total leg is the line nearest even money inside q1_lo to q1_hi (builds.NFL_Q1_BAND)
        "q1_hi": 0.70,
        "q1_max_r": 0.90,    # two legs whose r is over this are the same bet twice: not asked (builds.NFL_Q1_MAX_R)
        # NFL three legs (builds.nfl_three, every book's)
        "tri_forced": 0,     # a three-leg slip where one leg decides another (1+ reception with his yards, as many completions
                             # as attempts: builds.nfl_forced): 1, not asked; 0, asked, marked forced and priced as the legs
                             # that matter (the other two at their pair r, never above the least likely leg), as the NBA's
                             # threes_forced. 0 on every book since 12-8 (Max, asked if the NFL should match the NBA: "yes").
                             # Earlier that day it was 1 everywhere: such a slip was then priced as three legs, as if none
                             # decided another (Novig's NFL board, at 0, did), which is not sound
        # NBA
        "mate_pts": 14.5,    # teammates' points: the second scorer's points line is at least this (scan.NBA_MATE_MIN; every book)
        "line_minutes": 20.0,   # a prop + game line: players at this many minutes a game or more, as the r's were measured (scan.NBA_MIN_MINUTES)
        "line_zero_r": 1,    # a best player's prop + game line (builds.nba_star_lines) whose r less one standard error is 0 (the
                             # fit at nba_builds.STAR_R or more, its error as big): 1 asked at r 0, as unrelated legs, on the
                             # side the fit goes; 0 not asked. 1 on every book since 12-8 (the exchanges' was 0): r 0 prices
                             # it as unrelated legs, short of the fit, so the slip is sound and the book's price decides
        "astpts_se": 1.0,    # Assists vs points (builds.astpts_rows): the slip is priced at his PTS-AST r plus this many standard
                             # errors of it (price.shrunk_se, about 0.05). The build takes a player because his r is low, so
                             # the r's it takes are the ones that ran low: priced at the r itself the slip (one leg each
                             # way, the copula at -r) is too generous. Who is taken does not move (nba_builds.astpts_r reads
                             # the r itself), so the build loses no player. 12-9, a review finding, Max: "Whatever you think"
        "near_even": 0.13,   # a prop + game line: each leg within this of 50%, where the r's were measured (builds.NEAR_EVEN)
        "game_near": 0.13,   # two of a game's own lines (builds.nba_game_shapes, scan.nba_pick): each leg on a line within this
                             # of 50% (a moneyline: any). Was the literal 0.13 in both, 12-8
        "pair_cut": 0,       # a player's two stats (builds.nba_pairs): 1, no points + assists or rebounds + assists, and points +
                             # rebounds for big men only (Max's cuts on Novig, 11-10); 0, every pair at --min-r
        "threes_forced": 0,  # Points + Threes, and three legs with both (builds.nba_pts_threes, nba_trios): 1, a threes leg
                             # that forces the points leg (k threes are 3k points) is one leg, not two: not asked; 0, asked,
                             # priced as the legs without the points leg. 0 on every book since 12-8 (Max: "add that
                             # everywhere (3s)"; Novig's was 0, the others' 1)
        "tri_need_pts": 0,   # NBA three legs (builds.nba_trios): 1, points is one of the three (rebounds, assists and threes
                             # without it lift about 1.2 over unrelated legs, 11-21); 0, any three of the four. 0 on every
                             # book since 12-8 (Max: "update everything else"; Novig's was 0, the exchanges' 1)
        "dd_other": 0.10,    # the lowest double-double market his 10+ points, rebounds or assists are held to (builds.DD_OTHER_MIN;
                             # every NBA board's hold, Novig's dd_hold too): under it a cent is a tenth of the price
        "star_pts": 26.5,    # Novig NBA --scope all: three of his own main lines for anyone whose points line is this or more
                             # (the builds scan asks from tri_pts, 19.5, as nba_builds' Three of his own)
        "tri": 12,           # Novig: two-leg rows extended to three legs (0: none; --scope all)
        "tri_min_ev": -6.0,  # Novig: only two-leg rows at this EV% or better are extended
        "gate": 0.0,         # Novig NBA: a player's other combos are asked only where his best main-line Points + Threes EV%
                             # is above this (the builds scan asks everyone)
        # College football and basketball, soccer (scan.cfb_candidates and soccer_candidates, which every book's CFB,
        # CBB and soccer boards run)
        "alt_lo": 0.25,      # Novig CBB and soccer: a leg moved a line keeps a fair chance of alt_lo to alt_hi (scan.ALT_P)
        "alt_hi": 0.75,
        "alt_gate": -8.0,    # Novig CBB: a spread + total slip at this EV% or better is asked again with each leg moved a line
        "dog_min": 0.10,     # an underdog moneyline leg at least this (scan.CFB_MIN_DOG; CFB, and every book's NBA game lines)
        "cfb_max_fair": 500,     # CFB: a slip is asked only at a fair value shorter than +500 (Max, 12-4: "FV<500"; scan.CFB_MAX_FAIR)
        "soccer_dog_min": 0.26,  # soccer: the mirror slip only where the underdog is at least this to win, about +285 (Max, 11-20)
        "soccer_spread": 0.08,   # soccer: a three-way moneyline book is read only this wide or tighter (scan.soccer_candidates: the
                                 # favourite and underdog, and the mirror slip's underdog). Was the literal 0.08 there, 12-8
        "soccer_off_book": 0.10,   # soccer on ProphetX: a match is taken only where Pinnacle's three-way price for each team is
                                   # within this of ProphetX's own book on that team to win (90 minutes). A wrong match, or a
                                   # market that is not the 90-minute result, is left out. Kalshi's soccer match holds Pinnacle's
                                   # price to its book by the same 0.10 (scan_kalshi.OFF_BOOK, which also holds every Kalshi leg)
    },
    "nba": {
        "min_r": 0.15,       # NBA pairs (Max, 12-7: "do it"; 0.25 until then)
        "max_fair": 700.0,   # Max, 12-2: "Cut down on +700 FVs"; 12-8, on Polymarket and ProphetX too: "+700 works"
    },
    "nfl": {
        "max_fair": 700.0,   # Max, 12-1: the same cutoff for the NFL; 12-8, Novig's from +600: "700"
        "line_r": 0.25,      # a player's prop with a game line, two legs (Max, 12-22, "What other builds are we skipping in nfl", then
                             # "Yes" to 0.25 from 0.30: a QB's 2+ passing TDs, a back's yards or TD with his team covering, a TD with the total)
    },
}

OVERRIDES = [
    # --- the r a pair is asked at
    ("polymarket", "nba", None, "min_r", 0.25,
     "Polymarket's weekly allowance of new combos (3,000, POLY_COMBO_CAP) is spent on the pairs at r 0.25 or better. "
     "Kalshi, Novig and ProphetX ask from 0.15; Max left Polymarket's as it is (12-8: \"Do whatever you think on the "
     "correlation floor\")."),
    # (Novig's own min_r, 0.15 on the NFL and 0.10 on the NHL, is the shared 0.25 since 12-8, Max: "Fix Novig. .25")
    ("novig", "nfl", None, "stack_low_r", 0.15,
     "Max, 12-22 (\"Yes\", to trying a QB's passing yards with his WR's TD, r 0.19 to 0.22, and passing TDs with his WR's yards, "
     "0.15 to 0.25, on Novig alone): Novig has no count of new combos; Kalshi's and Polymarket's allowance goes to the stronger pairs."),
    # --- NHL teammates (scan.nhl_mate_candidates)
    ("novig", "nhl", None, "nhl_new_line", 1,
     "Max, 12-22 (\"Yes. Update\", to tonight's line deciding on Novig first): on 1,635 games' shift charts two forwards on a new line "
     "had a points r of +0.49, long-time linemates +0.54, and a pair's own r from when they were apart said nothing of it."),
    ("novig", "nhl", None, "nhl_zero", 1,
     "Max, 12-22 (\"Yes. Update\", to 0 points + 0 points on Novig first): the wide scan's leads of that day; the app asked Overs alone."),
    # --- a prop with a game line, two game lines
    # --- the longest fair value
    ("novig", "nba", None, "max_fair", 0.0,
     "Novig NBA keeps no cap (11-15, the cap was \"NFL only\"; 12-8, Max moved Novig's NFL to +700 and left its NBA)."),
    # --- NBA game lines: how far from even a leg may be (builds.nba_game_shapes)
    ("novig", "nba", None, "game_near", 0.09,
     "Max, 12-15 (\"How can we cut down on those but still keep good ones\", then \"You have my permission\"): NBA game-line legs "
     "9 or more points from even made 11 of 3,433 +3% plays on Novig in 30 days (none at +8%), none on Polymarket and "
     "ProphetX. Kalshi's stay at 13 (they made 100+ plays there)."),
    ("polymarket", "nba", None, "game_near", 0.09,
     "Max, 12-15 (\"How can we cut down on those but still keep good ones\", then \"You have my permission\"): NBA game-line legs "
     "9 or more points from even made 11 of 3,433 +3% plays on Novig in 30 days (none at +8%), none on Polymarket and "
     "ProphetX. Kalshi's stay at 13 (they made 100+ plays there)."),
    ("prophetx", "nba", None, "game_near", 0.09,
     "Max, 12-15 (\"How can we cut down on those but still keep good ones\", then \"You have my permission\"): NBA game-line legs "
     "9 or more points from even made 11 of 3,433 +3% plays on Novig in 30 days (none at +8%), none on Polymarket and "
     "ProphetX. Kalshi's stay at 13 (they made 100+ plays there)."),
    # --- NBA floors
    ("novig", "nba", None, "pts_floor_line", 7,
     "Max, 12-8: \"I don't mind bench players. 10 points for Kalshi is fine. Novig and px, use 7\": 30% of 7+ points."),
    ("prophetx", "nba", None, "pts_floor_line", 7,
     "Max, 12-8: \"I don't mind bench players. 10 points for Kalshi is fine. Novig and px, use 7\": 30% of 7+ points."),
    # (Novig's double-double legs from 10% until 12-8; the shared 25% since, Max: "Switch to 25%")
    # --- a player's own pairs and three legs (builds.nba_pairs, nba_pts_threes, nba_trios: one builder every book, 12-8)
    ("novig", "nba", None, "pair_cut", 1,
     "Max's cuts on Novig's NBA board (11-10): \"no Points + Assists or Rebounds + Assists, and Points + Rebounds only for "
     "big men. None has paid in any test.\" The exchanges' pairs came later (Kalshi 11-18, every pair at its --min-r) "
     "and were never cut."),
    # (Novig's threes_forced 0, tri_need_pts 0 and tri_r -1, UNEXPLAINED until 12-8, are every book's since: Max, "add that
    # everywhere (3s), update everything else". Novig's other three legs, scan.triples, a third leg on its best priced
    # pairs, are its own build: each added r 0 or more.)
    # (How many slips: no override since 12-8. Novig's per 3, its NHL Lines' 4, its Steals + Blocks' 2 and its NBA Team
    # board's game_per_leg 1 went with the caps; its tri_forced 0, line_each_kind 0 and line_zero_r 1, the three
    # UNEXPLAINED ones, became one value on every book: see each rule above.)
]

# The rules that matter on each sport's boards (the printed table shows these). CBB, CFB and soccer slips are the Novig
# builders' (scan.cfb_candidates, soccer_candidates), which every book's boards for them run.
SHOWN = {
    "nba": ("game_r", "leg_min", "hi", "stock_leg", "pr_leg", "dd_min", "min_r", "line_r", "pr_r", "stock_r", "tri_pts", "tri_r",
            "max_fair", "pts_floor", "pts_floor_line", "too_good", "max_spread", "book_spread", "alt_spread", "per", "game_per_leg",
            "dog_min", "mate_pts", "line_minutes", "line_zero_r", "near_even", "game_near", "pair_cut", "threes_forced", "tri_need_pts", "dd_other", "star_pts", "tri", "tri_min_ev", "gate"),
    "nfl": ("lo", "hi", "min_r", "versus_r", "int_r", "stack_low_r", "line_r", "tri_line_r", "q1_prop_r", "game_r", "max_fair", "too_good", "max_spread", "book_spread",
            "per", "tri_per", "tri_forced", "q1_per", "q1_lo", "q1_hi", "q1_max_r", "tri", "tri_min_ev"),
    "nhl": ("lo", "hi", "min_r", "line_r", "line_each_kind", "mate_r", "nhl_own", "mate_games", "line_share", "nhl_new_line", "nhl_new_cut", "nhl_zero", "per_pair", "nhl_two",
            "game_r", "nhl_max_fair", "too_good", "max_spread", "book_spread", "per", "nhl_game_per"),
    "cbb": ("game_r", "too_good", "max_spread", "alt_lo", "alt_hi", "alt_gate"),
    "cfb": ("game_r", "too_good", "max_spread", "dog_min", "cfb_max_fair"),
    "soccer": ("game_r", "too_good", "max_spread", "alt_lo", "alt_hi", "soccer_dog_min", "soccer_spread", "soccer_off_book"),
}

# Rules only Novig's scanner has (its gates and three-leg extension): the other books have no code for
# them. (sport, rule)
NOVIG_ONLY = (("nba", "alt_spread"), ("nba", "star_pts"), ("nba", "tri"), ("nba", "tri_min_ev"), ("nba", "gate"),
              ("nfl", "tri"), ("nfl", "tri_min_ev"), ("cbb", "alt_gate"), ("cbb", "alt_lo"), ("cbb", "alt_hi"),
              ("soccer", "alt_lo"), ("soccer", "alt_hi"))

ABSENT = [
    ("novig", "nba", "leg_min", "No leg floor on Novig's NBA pairs (12-8: \"Novig's own boards (no floor but Steals + Blocks' 30%)\"); "
                                "its Points + Rebounds slip has pr_leg."),
    ("novig", "nhl", "per_pair", "Novig NHL has no per-pair count (the per-skater one, --per, is 0 since 12-8); Kalshi's own "
                                 "r, line share, 15 games, 2+ points at 25% and +1000 apply there since 12-8."),
    ("prophetx", "nba", "per", "ProphetX NBA's own candidates have no slips-a-player count (none on any book since 12-8; its "
                               "shared builds, 12-8, read per 0 as every book's)."),
    ("novig", "nba", "tri_r", "Novig's NBA three legs have no tri_r floor: scan.triples (a third leg on its best priced pairs) asks "
                              "any pair r of 0 or more, scan.star_triples any r. A different builder from the exchanges' "
                              "(builds.candidates --league nbatri), left so on 12-8: it is driven by Novig's own quotes."),
    ("prophetx", "nhl", "line_each_kind", "ProphetX NHL has no skater + game line slips (its NHL game lines are two of a game's own)."),
    ("prophetx", "soccer", "soccer_dog_min", "ProphetX soccer has no underdog slip: the goals slips on the markets it lists, and the draw with Under 2.5 (12-8)."),
    ("prophetx", "soccer", "soccer_spread", "ProphetX soccer reads no Novig win book: ProphetX's own is held to Pinnacle's by soccer_off_book."),
    ("novig", "soccer", "soccer_off_book", "Novig's soccer match is pinnacle.match's: its three-way price within pinnacle.ML_GAP of Novig's book."),
    ("kalshi", "soccer", "soccer_off_book", "Kalshi's soccer match is held to its book by scan_kalshi.OFF_BOOK (0.10), which holds every Kalshi leg too."),
] + [(b, s, k, "Novig's scanner alone has this rule (scan.py).") for s, k in NOVIG_ONLY for b in BOOKS if b != "novig" and s in SERVES[b]] \
  + [(b, "nfl", k, "No NFL 1Q / 1H board on this book (Kalshi's, Polymarket's and ProphetX's nflq1 only; 12-8: ProphetX's in its NFL board).")
     for b in ("novig",) for k in ("q1_per", "q1_lo", "q1_hi", "q1_max_r")]


# How much each book asks a pass (Max, 12-8: "I want as many slips as possible on every board. I like more.", and to the
# recommendation "do recommendation"). One rule for the four books: the builders build everything that clears the floors
# above, book_util.rank_slips puts it in one order (last EV on that book, else that kind's average there, then lift;
# slips never asked take turns across kinds), and each book asks down that list until its own budget is spent. Each is
# an environment variable of the same name (a number), else the value here. Before 12-8 each board had its own count
# (Kalshi NBA 600 / 800 / 400 a pass and 1,000 new, Polymarket 120 / 80 / 300 and 100 new, ProphetX NBA 300 + 300 + 200,
# NFL 150 / 150 / 100, NHL 60).
BUDGETS = {
    # Novig: no count (no weekly limit; one quote a second for the whole server, shared). Its NFL and NHL boards have a
    # time box: a pass stops asking after this many minutes (the full NFL board, Unders in, ran about 50) ...
    "NOVIG_NFL_PASS_MIN": 25,
    # ... and NHL's (Max, 12-8, a Compare screenshot at 142 of 2,183 NHL slips: "That'd prob to many NHL plays for
    # Novig"): 2,183 at one quote a second is 36 minutes, the server's one quote budget held the whole time. 15 minutes
    # is about 900, best first.
    "NOVIG_NHL_PASS_MIN": 15,
    # A known loser rests on Novig's Auto-scan too (Max, 12-22: "How can we make Novig faster?"; 72 to 83% of each sport's
    # Novig slips were at -5% EV or worse at their last reading before the start, the week to 12-22): a slip last priced at
    # NOVIG_REST_EV % under zero EV or worse is asked one pass in NOVIG_REST_EVERY (0 or 1: every pass, as before) ...
    "NOVIG_REST_EV": 5,
    "NOVIG_REST_EVERY": 3,
    # ... unless a leg's fair value has moved this many points of chance since the slip was last asked (Max, 12-22: "add
    # a build back to scan if leg FVs changed"). Over a round of the boards every leg moves by a hair, so 0 rests nothing.
    "NOVIG_REST_MOVE": 0.5,
    # Kalshi: every slip whose combo the key has made (kept 4 days: scan_kalshi.combos) is asked again, free. New combos
    # (5,000 a key in any 7 days) are paced: at most this many in any 24 hours a key (5,000 / 7 is 714) ...
    "KALSHI_NEW_A_DAY": 700,
    # ... and at most this many in one pass.
    "KALSHI_NEW_A_PASS": 1000,
    # A known loser rests (Max, 12-16: "This seems like a lot of scans", then "Whatever you think is best"): on an
    # Auto-scan pass of Kalshi's NBA boards, a slip whose last price on the key was at this many % under zero EV or worse
    # is asked one pass in KALSHI_REST_EVERY (book_util.rested; 0 or 1: every pass, as before 12-16). 71% of Kalshi's
    # NBA slips were at -5% or worse at their last reading before the start (the six days to 12-16), and Kalshi puts
    # the cost of a quote up to ten times for a key that asks a lot and seldom accepts.
    "KALSHI_REST_EV": 5,
    "KALSHI_REST_EVERY": 3,
    "KALSHI_WEEK_CAP": 5000,   # the key's new combos in any 7 days (server.js NV_BOOKS.kalshi.comboCap, the same 5,000)
    # Polymarket: new combos are paced at what is left of the week's allowance (POLY_COMBO_CAP, 3,000, from Monday
    # 00:00 UTC; less the last 200 Auto-scan leaves for Fetch PM) over the days left to Monday, about 400 a day, NBA
    # and NFL from one day's allowance. Slips whose combo it has made are asked again until this many minutes into a pass.
    "POLY_PASS_MIN": 15,
    # ProphetX: no count (its limit is not published; it answers 429, and every worker waits on one). Each pass stops
    # asking after this many minutes: NBA 10, NFL 15, NHL 5 (about its share of the slips: 60 + its game lines, to
    # NBA's 800 and NFL's 400 before 12-8). College boards have none (they asked every slip before too).
    "PX_NBA_PASS_MIN": 10,
    "PX_NFL_PASS_MIN": 15,
    "PX_NHL_PASS_MIN": 5,
    # Soccer (12-8): up to eight slips a match (the goals slips on the markets ProphetX lists, and the draw with Under
    # 2.5), matches in the next 48 hours: a busy weekend is 40 matches, some 300 slips, so NHL's five minutes, best first.
    "PX_SOCCER_PASS_MIN": 5,
}


def budget(name):
    """BUDGETS[name], or the environment variable of that name where it is a number (0 or more)."""
    import os
    v = os.environ.get(name, "").strip()
    try:
        if v and float(v) >= 0:
            return float(v) if "." in v else int(v)
    except ValueError:
        pass
    return BUDGETS[name]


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
        print(f"{s.upper():8s} {'rule':16s} {'shared':>8s}" + "".join(f"{b:>12s}" for b in BOOKS))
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
            print(f"{'':8s} {k:16s} {shared:>8g}" + "".join(cells))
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
