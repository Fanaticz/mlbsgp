#!/usr/bin/env python3
"""Novig SGP scanner: same-player 2-leg parlays for every open pregame NBA
player, ranked by EV at what Novig's slip pays.

  python3 scan.py                 # main-line Points + Threes, one slip a player
  python3 scan.py --scope all     # everything listed below (many more quotes)
  python3 scan.py --tier 1        # Points + Threes only (about 2 minutes)
  python3 scan.py --max 120       # stop after 120 quotes
  python3 scan.py --min-ev 3      # print only rows at +3% or better
  python3 scan.py --kind team     # NBA Team board: a player's prop with the spread, and a game's own lines
  python3 scan.py --kind stocks   # NBA Steals + Blocks board: steals, blocks or steals + blocks with another of his stats
  python3 scan.py --league nfl    # NFL: a player's own props, QB + receiver stacks, props + game lines, three legs, teammates
  python3 scan.py --league nfl --kind stacks   # one kind only: props, stacks, lines, tri or mates
  python3 scan.py --league nfl --kind tri      # NFL three-leg slips alone
  python3 scan.py --league nhl    # NHL: a skater's goals, assists, points and shots on goal, every pair
  python3 scan.py --league cfb    # college football: slips across a game's own lines
  python3 scan.py --league cbb    # college basketball: spread + total, team totals, the first half, the underdog ML
  python3 scan.py --league nfl --games         # the open games and their ids
  python3 scan.py --league nfl --events ID ID  # only those games (the page's game picker)
  python3 scan.py --league nfl --before MS     # only games starting before that time (Auto-scan: today's games)
  python3 scan.py --json          # one JSON object per line as quotes land
                                  # (server.js reads this for the Scanner page)

Fair value (where Kalshi or Polymarket lists the same line, the exchanges' books
together, each weighed by its size over its width, as on their own boards: two_books): each leg is Novig's own exchange book at that line, devigged
worst case (novig.py), and the two are joined with the player's shrunk
correlation in a Gaussian copula (price.py), exactly as
`price.py ... novig` does. Price: Novig's public parlay quote after its 10%
parlay fee (novig.slip_multiplier), which is the multiplier on the app's slip.

What gets quoted, in this order (a quote takes about 3 seconds, and Novig
allows one a second, so the order is the scan's budget):
  1  Points Over + Threes Over, highest r first: the points main line with
     the threes main line and the next milestone beside it (that second one
     may sit on a book up to --alt-spread wide; flagged ~).
  Everything after 1 is asked only for players whose best main-line Points +
  Threes quote came back above --gate (0%), or who have no such quote.
  (1b, the shooters' higher lines, went with the Ladder boards, 12-9.)
  1d Triple-doubles for players whose rebounds and assists main lines are
     both 5.5+: 10+ rebounds · 10+ assists with points at the lowest line
     from 10+, then the next two up (no higher than his main line).
  1c Build-your-own double-doubles: 10+ with 10+ on points, rebounds and
     assists, for players whose main lines are both at least 5.5. Modelled:
     each leg is shifted from its main line (price.py's `from`: normal for
     points, normal + count model for threes), then the usual copula joint.
     Marked * on the page.
  2  Over + Over at main lines, where r is at least --min-r: Points +
     Rebounds for big men only (centres, and forwards averaging 9.5+
     rebounds), and REB·3PM, AST·3PM for anyone. Points + Assists and
     Rebounds + Assists are not asked, and nothing is asked Over + Under.
  4  Three legs: the best --tri two-leg Over + Over rows (at --tri-min-ev or
     better) each get every other stat's main-line Over added, wherever no
     pair in the three has a negative r.
  T  Teammates: each team's two highest points lines, Over + Over, priced
     as unrelated legs (nba_mate_candidates: that is what four seasons of
     box scores say, and Novig often prices them as if they pulled against
     each other). Not gated: one slip a team.
One player's Under + Under is never asked: Novig rejects it ("400 Invalid parlay
combination", checked again 12-7 on four pairs). Two players' Unders it prices, so the
builds scan asks teammates and passer + scorer Under + Under too, at the Overs' r
(Max, 12-7; nba_builds.UNDER_BUILDS, --no-unders leaves them out). Legs on books
wider than --max-spread are skipped, not guessed.

NBA Team (--league nba --kind team): slips with a game line in them
(nba_team_candidates). A player's main-line Over on points or points +
rebounds + assists with his team's spread, the game total or his team's
total on the side that goes with it, and his Under with the other side
(builds.nba_star_lines). The r is
league-wide for a player of his average on a team with tonight's spread
(public/data/nba_line_correlations.json, built by
scripts/nba_line_correlations.py from four seasons of box scores against
closing lines), and it turns on who is favoured: a 20-to-25-point scorer's
Over goes with his team covering at +0.42 as an 8-point underdog, +0.19 in
a pick'em and -0.08 as a 10-point favourite; a 25-point scorer on a
12-point favourite is -0.26, so his Over is asked with the other team
covering. Asked where the fitted |r| is at least nba_builds.STAR_R (0.10;
until 12-4 it was 0.42, the spread only), and priced at the fit less one
standard error; every pairing (no count since 12-8), players at 20+ minutes
a game only. His role in the data is his season average (nba_role).
Then eight slips across each
game's own lines (NBA_GAME_SHAPES: team totals with each other and either
team's with the game total, the underdog's moneyline + Under, the favourite's first-half
moneyline + his moneyline) at each shape's measured r. A game line's fair
value is Novig's, Kalshi's and Polymarket's books on the same line
(leg_fair); no sportsbook and no Pinnacle since 12-9.
Tested 11-13 on nine games, about 700 quotes. Game lines alone (99 quotes,
33 shapes on three games): Novig's quote before its fee sits on the
measured r (favourite covers + his team total Over 0.62 quoted, 0.58
measured), so after the 10% fee every shape's median was under fair, -5% to
-12%. A prop with a team total (206 quotes) or a game total (18): medians
-6.4% and -4.6%, none at +3%. A prop with the spread is the exception,
because Novig's r for it barely moves with who is favoured. Priced at the
fit less one standard error: at a fitted r of 0.42 or better (a main scorer
on a team getting 8 or more) 33 of 42 quotes over two passes were above
fair, median +2.0%; a star's prop against his own team covering as a
favourite of 11+, 5 of 6, median +5.3%; at 0.30 to 0.42, 8 of 45, median
-4.0%; with the first-half spread, 3 of 16, median -3.6%.
The r's were checked the same day (Max: is Wembanyama's right?). A rolling
line (his previous 15 games) in place of the season median gives the same
r's. Fitted on three seasons and tested on the fourth, each in turn, the
plain fit was within 1% of the share of slips that hit in every group but
the top one (0.42+: 30.5% hit, the fit said 31.5%, the fit less one
standard error 30.3%), and held at every size of spread on the underdog
side for points and PRA. The favourite side is real from 11 points
(28.8% hit at 11 to 14, unrelated legs 24.2%) and absent at 8 to 11 (26.9%
against 26.6%), which a straight line misses. Threes were in the wrong
role for 26 of 83 players when the role was read off the line alone.

NBA Steals + Blocks (--league nba --kind stocks; Max, 12-1): a player's
steals, blocks or steals + blocks Over with his points, rebounds, assists,
threes or points + rebounds + assists Over at its main line, and steals with
blocks (stock_candidates); for a big man also points + rebounds + blocks as
three legs (stock_trios: 1.3 times unrelated legs on the game logs).
Novig lists the three markets but its books on them run 20c to 50c wide
(none of 174 inside 4c on 12-1), so a stock leg takes the line's fair value
off Kalshi's book where that is tight, held inside Novig's bid and ask. The
r's are each player's own, shrunk toward rotation players of his minutes
(nba_correlations.json: stl_pts, blk_reb, stk_ast ...): +0.03 to +0.22, so
the legs are close to unrelated and a slip is asked only at --stock-r (0.15)
or better, every one (no count since 12-8; each player's 2 best by lift
from Max's cut of 12-1 until then). Novig's quote prices these
slips; it refuses steals + blocks with steals or with blocks, which are
never asked (one is part of the other).

NFL (--league nfl): WRs, TEs and RBs in public/data/nfl_correlations.json,
whose shrunk r's are already copula correlations. Over + Over at main lines,
and Under + Under on the same pairs at the same r (Max, 11-15: Unders are
fair play; Novig prices one NFL player's Under + Under, unlike the NBA's;
--no-unders leaves every Under out), on Receptions·Yards, Receptions·TD and Yards·TD (TD = Novig's TOUCHDOWNS 0.5,
any touchdown, as the data counts receiving + rushing), then the three
together (--scope all). Quarterbacks: Over + Over at main lines on pass
attempts, completions, passing yards and passing TDs, every pair with r at
least --min-r (attempts + passing TDs, about 0.11, falls under it), and
rushing yards with his anytime TD. Running backs: rushing yards, rushing +
receiving yards and carries, each with anytime TD.

The same NFL pass then asks two kinds of slip across markets (--kind picks
one). Stacks: a QB's passing Over with one of his own receivers' Over:
passing yards + receiving yards, passing TDs + anytime TD, completions +
receptions, passing yards + anytime TD. Lines: a player's prop Over with a game line, on whichever
side goes with it (RB rushing yards + his team covering; QB pass attempts +
the other team covering), where |r| is at least --line-r. The game lines are
the total, his team's spread, moneyline and team total, and the first
half's total, spread and moneyline. Both use league-wide r's by role
(position and targets or carries a game) from
public/data/nfl_stack_correlations.json, ten seasons of nflverse. A stack
gets his --per highest-r combos; lines get his best prop with each kind of
line, and his --per highest over the total, spread and team total.
Unders get that allowance again: a stack's Under + Under; a QB's pass
attempts against his back's carries (-0.29 for a lead back) and his passing
yards against the back's rushing yards (-0.15), Over + Under both ways; and
a prop's Under with the line's other side (a back's rushing yards Under +
the other team covering). Three-leg slips are still all Overs.
With the spread and the moneyline (and their first-half versions) the r
used is the one for his team's side of today's spread: underdog of 3.5+,
favourite of 3.5+, or between. A QB's attempts go against his team covering
at -0.44 as a favourite and -0.15 as an underdog; a lead back's carries go
with it at +0.22 as a favourite and +0.54 otherwise.
The moneyline's r is measured within games of the same closing spread and
comes out near the spread's (winning and covering are one margin); first-half
r's run about three quarters of the full game's for scoring props and about
the same for a back's carries and yards.

NFL three legs (the same pass; --kind tri for these alone): every leg at its main line, all
three pulling the same way. Three of a player's own props; two of them with
a game line; a QB's passing Over, his receiver's Over and a game line; a QB
leg with two of the receiver's, or two QB legs with one. The joint is the
three-leg Gaussian copula on the three pair r's (the player's own for his
two props, role r's across players and with lines). Each player leads every
one, the most lift first (until 12-8 his --per 3 best, at most two of a
shape and one of each line kind).

NFL teammates (the same pass; --kind mates for these alone; --no-mates
leaves them out): two of a team's players, neither the QB, Over + Over at
main lines (nfl_mate_candidates). Every two receivers' yards, receptions
and touchdowns, each back's rushing yards and touchdown with a receiver's,
every two backs' rushing yards and touchdowns (the top three receivers and
top two backs until 12-8). The legs are close to unrelated league-wide
(public/data/nfl_mate_correlations.json, by role, each priced at its r less
one standard error); the slip is there for the pairs Novig prices as if one
player's day cost the other's.

NHL (--league nhl): skaters in public/data/nhl_correlations.json (40+ games
of 10+ minutes; scripts/nhl_fetch_correlations.py, history from
MoneyPuck.com). Yes + Yes on a skater's goals, assists and points, two at a time, each at its main line
(--scope all: every tight line). No shots on goal or blocked shots in any build since 12-8 (Max: "I don't
think we need any shots in any of the builds. Remove all of those"). Novig refuses any slip with a skater's points and another of his
stats ("Invalid parlay combination", 11-12), so points pairs are not asked
unless --nhl-points. A pair where one leg
forces the other is moved up a line or dropped: 1+ goal is 1+ point,
so a goal goes with 2+ points. The r is the copula correlation of the two legs'
hit / miss indicators at those exact lines, shrunk toward the skater's
position. Goals + assists is about zero, under --min-r (NHL: 0.25 since 12-8; 0.10 before), so it is not
asked (Max, 11-12) and the build is empty until a pair clears the cut; --min-r -1 asks it. Stakes at $250 a unit, as every board (Max, 12-4; $500 before).

The same NHL pass then asks teammates (--kind mates for these alone): one
skater's leg with a teammate's in the same game, Yes + Yes at main lines,
from public/data/nhl_teammate_correlations.json (the games both played 10+
minutes for the same team). Points + points, a goal + the other's points,
a goal + the other's assist, assist + assist (no shots since 12-8), wherever r is at least
--mate-r (0.20), every slip a skater leads (--per 0 since 12-8; 3 before). Two teammates'
points run 0.15 on average and 0.3 to 0.4 for linemates, and a goal with a
linemate's assist the same.

Its own pass (--kind lines, the NHL Lines board): a skater's points with a game line, on the side that
goes with it: his team's moneyline, the puck line, the game total or his
team's total, from public/data/nhl_line_correlations.json (league-wide by
position and ice time; scores from ESPN). Where |r| is at least --line-r,
every one (--per 0 since 12-8; his 4 highest before). A top forward's point runs 0.5 with his team's total,
0.38 with a win, 0.32 with the game over. --line-stats adds goal or assists
legs (no shots since 12-8).

Soccer (--league soccer): for every open match with team-corners books it
asks Max's shape, favourite to win (3-way) + favourite's corners Under +
underdog's corners Over, alone and with goals Over 1.5 or Over 2.5. A
leading favourite sits back and the underdog chases, so the legs hit
together more often than unrelated legs would. Every leg's fair value is
Pinnacle's no-vig price on that line (pinnacle.py), never Novig's own book:
a match Pinnacle doesn't list, or a leg on a line it doesn't price, is not
asked, and if Pinnacle doesn't answer nothing is. Leagues: the top five,
the Champions League, MLS and Liga MX. In a close game (the underdog
at least 26% to win, SOCCER_DOG_MIN) it also asks the mirror: underdog to win + favourite's corners Over +
underdog's corners Under (a favourite who is behind piles up corners). Each
three-leg slip is asked again with a corner leg moved one line either way,
where Pinnacle prices that line. Fair value
is a Gaussian copula's joint at the legs' own prices, with each pair of
legs' r measured on 19,761 top-five-league matches (2015-16 on,
football-data.co.uk: results, corners, closing odds) by strength of
favourite, times the shape's scale so it matches the counted hit rate on
average (scripts/soccer_corner_correlations.py; within 5% at every corner
line tested; the same r's on MLS and Liga MX, where they were checked
against each league's own matches). The fixed lifts it replaced (SOCCER_LIFT, x1.25 to x1.61,
right only at the 50/50 corner lines) are kept for when that file is
missing. League averages, not match-specific: rows are leads.
Also (Max, 12-8: "add more soccer on novig and kalshi") two-leg slips off a
match's own lines: favourite win + Over 2.5 / 3.5, favourite not to win +
Under 2.5, BTTS + Over 2.5 / 3.5, BTTS No + Under 2.5, favourite win + BTTS
No, favourite win + his goals Over 1.5, his goals Over 1.5 + Over 2.5, the
favourite -1.5 + Over 2.5 / 3.5, first-half Over 0.5 / 1.5 + Over 2.5 / 3.5,
and a team's corners with the match's total corners (both Over or both
Under). Each leg off Pinnacle (pinnacle.board, .btts), else Novig's own book
where it is tight; r by strength of favourite from
soccer_goal_correlations.json (soccer_goal_slips).

Tennis (--league tennis; Max, 12-11: "Let's add a tennis scanner. I think we have
the correlation. Use pinny as sharp", "Just Novig for now"): the novig-tennis-scan
skill's slips (tennis.py), on the board. Per best-of-three singles match: the
underdog + games with the Over, the favourite - games with the Under, the
favourite's moneyline with the Under and the underdog's with the Over. Every
leg's fair value is Pinnacle's no-vig price; the joint is tennis.py's score
model fitted to Pinnacle's moneyline, total and game spread (the careful end
of the fits, cut where the 36,435-match check ran high). The main lines' four
slips first; a match's lines one either side only where one of those came
back at TENNIS_GRID_EV or better (about 20 asks more a match).

College football (--league cfb): Novig lists no player props for NCAAF, only
game lines, so the slips are across a game's own lines: the underdog's
moneyline + the game Under (main line, and the Under nearest +230), those two
with the underdog's team total Over, the favourite's spread + Over and the
underdog's spread + Under; then, on Novig's own team-total and first-half
books (tight on about half a Saturday's games): the underdog's spread + his
team total Under, the favourite's team total Under + Under, both team totals
Under, the favourite's first-half spread + his spread, and the first-half
Under + Under. Ten asks a game at most. The correlation comes
from a two-score model fitted to that game's own ladders: the margin's and
the total's spread (sd) from Novig's alt spreads and alt totals, the two
teams' scores tied by what those two sds imply, and the margin tied to the
total by CFB_KAPPA x spread / total (an assumption, not measured on college
results; Novig's own quotes imply about the same). On 182 quotes over four
games (11-13) Novig priced these within a point or two of that model, so
after the fee nearly every row is under fair: rows are leads. Since 12-15 a
shape cfb_line_correlations.json measures is priced at its measured r, and
since 12-22 the underdog's moneyline + Under too (and that pair with his team
total Over, off its three pairs); the model is what is left where it has none.

College basketball (--league cbb): the same model on NCAAB.
The favourite's spread + Over and the underdog's spread + Under; then, with
team-total and first-half legs (Novig's own book where it is tight, since
12-9; until then Pinnacle's no-vig price, Novig's own books on those
running 6c to 28c wide, none of 314 team totals inside 4c on
11-13): the underdog's spread + the underdog's team total Under, the
favourite's team total Under + Under, both team totals Under, and the
favourite's first-half spread + his spread. Since 12-8 (Max: "add what you
can."), every other shape the data measures, fifteen asks a game at most:
the Overs of those team-total slips (each team total Over + Over, both team
totals Over, the underdog's team total Under + Under), the favourite's spread
+ his team total Over (+0.57), the underdog's moneyline + his team total
Over (+0.55), the underdog's first-half spread + his spread, and the
first-half total + the game total, Under and Over (+0.69). A leg whose
Novig book is wider than --max-spread is not asked (Max, 12-9: "Only FV
we use pinny for is soccer"). The margin is close to unrelated to the total (r 0.01 in a close
game, 0.10 at a 30-point spread), so there is no underdog-moneyline slip.
The correlations on this board are measured, not modelled: each shape's
copula r on 17,319 games of 2023-24 to 2025-26 against closing lines, by
size of spread (scripts/cbb_line_correlations.py): underdog covers + his
team total Under -0.60, the favourite's team total Under + game Under
+0.83, first-half spread + spread +0.63, each the same at every spread; and
two that follow a curve by spread (cbb_r): both team totals Under +0.37 to a
10-point spread, +0.33 at 20, +0.25 at 30, +0.20 at 35 (DraftKings paid more
than the one-r fair on those, 11-17), and spread + total -0.04 to 10 points,
+0.01 at 20, +0.12 at 30.
Each two-leg slip is asked again with each leg moved one line either way,
where that line has a fair value (Novig's own tight book): Novig's price
does not follow the line the way the fair value does, so the line beside
can be the better play. Team-total and first-half slips always; a spread +
total slip only when it priced at --alt-gate (-8%) or better.
Tested 11-13: 89 quotes on Novig's own books, none above fair, median -10%;
106 quotes with Pinnacle's team totals and first halves, 5 above fair,
median -9.5%. The four Pinnacle shapes asked here were the best of 27 by
median (-2% to -8%).

EV and the stake use the fair value as shown (American odds), like price.py:
quarter Kelly, 1u = 1% of bankroll = --unit dollars.
"""
import argparse
import concurrent.futures
import itertools
import json
import math
import os
import sys
import threading
import time
import types

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "nba-ast-pts-sgp"))
import nba_builds  # noqa: E402  the NBA builds list
import novig  # noqa: E402
import live_books  # noqa: E402  Kalshi's and Polymarket's books off their live feeds (two_books)
import nhl_tonight  # noqa: E402  tonight's NHL lines (Daily Faceoff)
import price  # noqa: E402  shrunk_r
import race  # noqa: E402  college basketball's race to X points (Polymarket's): the model's file read
import rules  # noqa: E402  the slip rules every book shares (rules.py)
import book_util  # noqa: E402  the one ranking and the time box (book_util.rank_slips, TimeBox; 12-8)
import sgp  # noqa: E402  joint, american, prob, load
import depth  # noqa: E402  a book's sides walked to $1,000, and its top (width; 12-10)
import book_fv  # noqa: E402  the sportsbooks' price on a college line, one more book (12-17)
from book import NOVIG as BOOK  # noqa: E402  this board's book: the name the shared builders read its rules by (book.py)
from book_util import TRI_FIX, nfl_vol, nhl_role  # noqa: E402  one copy, the shared builders' too (builds.py)
from book_util import line_fair, line_no  # noqa: E402,F401  a game line's fair value: the one rule (book_util.py)
from book_util import top  # noqa: E402  a count rule's first n, or all at 0 (rules.py: every count 0 since 12-8)

STATS = ("pts", "reb", "ast", "tpm")
LABEL = {"sv": "SV", "pts": "PTS", "reb": "REB", "ast": "AST", "tpm": "3PM", "dd": "DD", "rec": "REC", "yds": "YDS", "td": "TD",
         "att": "PASS ATT", "cmp": "CMP", "pyds": "PASS YDS", "ptd": "PASS TD", "int": "INT",
         "car": "CAR", "ryds": "RUSH YDS", "rry": "RUSH+REC YDS", "long": "LONG REC",
         "g": "G", "sog": "SOG", "blk": "BLK", "pra": "PTS+REB+AST", "stl": "STL", "stk": "STL+BLK"}
NFL_STATS = ("rec", "yds", "td", "att", "cmp", "pyds", "ptd", "car", "ryds", "rry", "int")
NFL_PAIRS = {("rec", "yds"): "rec_yds", ("rec", "td"): "rec_td", ("yds", "td"): "yds_td",
             # quarterbacks (the data has these pairs for QBs only)
             ("att", "cmp"): "att_cmp", ("att", "pyds"): "att_pyds", ("cmp", "pyds"): "cmp_pyds",
             ("att", "ptd"): "att_ptd", ("cmp", "ptd"): "cmp_ptd", ("pyds", "ptd"): "pyds_ptd",
             # running backs, and a QB's rushing yards with his anytime TD. Novig won't
             # parlay carries with rushing yards, or rushing yards with rushing + receiving.
             ("ryds", "td"): "ryds_td", ("rry", "td"): "rry_td", ("car", "td"): "car_td",
             # a QB's interceptions (Max, 12-7: "lets build some builds w/ those"): with his attempts (+0.25),
             # completions (+0.12) and passing TDs (-0.19, so one Over and the other Under). Passing yards is about 0.
             ("att", "int"): "att_int", ("cmp", "int"): "cmp_int", ("ptd", "int"): "ptd_int"}
NFL_DATA = os.path.join(HERE, "..", "..", "..", "public", "data", "nfl_correlations.json")


def nfl_r(p, x, y):
    """The player's shrunk copula r for the pair, or None when he has too few games. A back's receptions or receiving
    yards with his TD: the r of his role today (back_td_r), moved by his own part of the file's r as before."""
    k = NFL_PAIRS.get((x, y)) or NFL_PAIRS.get((y, x))
    s = (p.get(k) or {}).get("shrunk") or {}
    r = s.get("r")
    if r is not None and k in ("rec_td", "yds_td") and p.get("group") == "RB":
        role = back_td_r(p, k[:3])
        if role is not None:
            return role + r - s.get("prior", r)
    return r


_ROLE = {"at": None, "rows": []}   # nfl_stack_correlations.json's own_role, read again when the file is


def back_td_r(p, stat):
    """The r of a back's receptions ("rec") or receiving yards ("yds") with his own TD, by the share of his targets and
    carries that are targets: today's where his lines give them (with_carries), else this season's with 3+ games, else
    all his games'. Max, 12-27, on Sean Tucker 10+ receiving yards + TD ("FV looks to low"): every back had the r of
    backs thrown to 3+ times a game, 0.26; one who mostly runs is about 0.13. None with no role or an older file."""
    at = os.path.getmtime(STACK_DATA)
    if _ROLE["at"] != at:
        with open(STACK_DATA, encoding="utf-8") as f:
            _ROLE.update(rows=json.load(f).get("own_role") or [], at=at)
    seasons = p.get("by_season") or {}
    now = seasons[max(seasons)] if seasons else {}
    v = now if (now.get("games") or 0) >= 3 else p
    tgt = p["tgt_game"] if p.get("tgt_game") is not None else v.get("tgt_mean")
    car = p["car_game"] if p.get("car_game") is not None else v.get("car_mean")
    if tgt is None or car is None or tgt + car <= 0:
        return None
    return role_r(_ROLE["rows"], tgt / (tgt + car), stat=stat, pos="RB", by="share")


NHL_STATS = ("g", "ast", "pts", "sog", "blk")
# A skater's own pairs: no shots on goal or blocked shots in any build (Max, 12-8: "I don't think we need any shots in
# any of the builds. Remove all of those"). Tonight that was all 140 of this build's slips (goal + shots); goal + assist
# is about r 0, under --min-r, so the build is empty until a pair clears it. NHL_STATS still reads every market.
NHL_PAIR_STATS = ("g", "ast", "pts")
NHL_PAIRS = [(x, y) for i, x in enumerate(NHL_PAIR_STATS) for y in NHL_PAIR_STATS[i + 1:]]
NHL_PART_OF = {"g": ("pts", "sog"), "ast": ("pts",)}   # n goals are n points and n shots on goal
NHL_DATA = os.path.join(HERE, "..", "..", "..", "public", "data", "nhl_correlations.json")


def nhl_nested(x, lx, y, ly):
    """One leg forces the other: n+ goals with n+ (or fewer) points or shots."""
    return (y in NHL_PART_OF.get(x, ()) and ly <= lx) or (x in NHL_PART_OF.get(y, ()) and lx <= ly)


# Novig's spelling -> the data's (ESPN's), where no rule finds it.
NHL_ALIAS = {"nicholaspaul": "nickpaul", "timstuetzle": "timstutzle", "yurovdanila": "danilayurov",
             "yegorchinakhov": "egorchinakhov", "nicholasrobertson": "nickrobertson", "maximvshabanov": "maximshabanov"}


def nhl_ladder(markets, name):
    """novig.ladder for an NHL skater named as another site names him: through NHL_ALIAS where Novig spells him
    otherwise (Kalshi's "Nicholas Paul" is Novig's "Nick Paul"). The Kalshi and ProphetX NHL boards found no
    Novig book for those skaters where this board, reading Kalshi through the alias, did (12-5)."""
    got = novig.ladder(markets, name)
    if got[0]:
        return got
    key = novig.norm(name)
    want = NHL_ALIAS.get(key, key)
    for n in sorted({novig.player_name(m) for m in markets}):
        k = novig.norm(n)
        if k != key and NHL_ALIAS.get(k, k) == want:
            return novig.ladder(markets, n)
    return got


def nhl_find(d):
    """A lookup from Novig's name to the one skater it means, or None: the
    full name, else the same surname with one first name a short form of the
    other ("Alex Wennberg" for "Alexander Wennberg"; "Andre Lee" is not
    "Anders Lee")."""
    by, last = {}, {}
    for p in d["players"]:
        by.setdefault(novig.norm(p["name"]), []).append(p)
        w = p["name"].split()
        last.setdefault(novig.norm(w[-1]), []).append((novig.norm(w[0]), p))

    def find(name):
        key = novig.norm(name)
        hits = by.get(NHL_ALIAS.get(key, key)) or by.get(key)
        if not hits:
            w = name.split()
            first = novig.norm(w[0])
            hits = [p for f, p in last.get(novig.norm(w[-1]), []) if len(w) > 1 and min(len(f), len(first)) >= 3
                    and (f.startswith(first) or first.startswith(f))]
        return hits[0] if len(hits) == 1 else None
    return find


def nhl_r(d, p, x, lx, y, ly):
    """(r, games behind it) for the pair at these exact lines: the skater's
    shrunk r, or his position's average when a leg is one he almost never or
    almost always hits. (None, 0) when the data has neither."""
    k = f"{lx}|{ly}"
    own = (p["pairs"].get(f"{x}_{y}") or {}).get(k)
    if own:
        return own[0], p["n_games"]
    prior = ((d["shrinkage"]["priors"].get(p["grp"]) or {}).get(f"{x}_{y}") or {}).get(k)
    return (prior["r"], 0) if prior else (None, 0)


def nhl_candidates(markets, d, a):
    """NHL: Yes + Yes on every pair of a skater's goals, assists and points
    (NHL_PAIRS: no shots on goal or blocked shots since 12-8; a pair with points
    only with --nhl-points: Novig refuses those) with
    r at least --min-r, each stat at its main line (--scope all: every tight
    line), nested pairs moved up or left out. Most lift over independent legs
    first."""
    find = nhl_find(d)
    out, ctx = [], {}
    for nm in sorted({novig.player_name(m) for m in markets}):
        p = find(nm)
        if not p:   # not in the data (under 40 games), or two skaters of that name
            continue
        _, rows = novig.ladder(markets, nm)
        # Kalshi's book on the lines it lists too, as the NHL teammates slips and the Kalshi NHL board price them
        # (12-5: "I want everything to be the same"; one skater's leg read off Novig alone here, off both books there)
        kalshi_blend(nm, rows, a.max_spread, nhl=True)
        tight = {s: [r for r in rows.get(s, []) if usable(r, a.max_spread)] for s in NHL_STATS}
        main = {s: main_line(v) for s, v in tight.items() if v}
        starts = min((r["starts"] for v in rows.values() for r in v), default=None)
        ctx[p["athlete_id"]] = (p, main, starts)
        for x, y in NHL_PAIRS:
            if x not in main or y not in main or ("pts" in (x, y) and not a.nhl_points):
                continue
            if a.scope == "all":
                picks = [(rx, ry) for rx in tight[x] for ry in tight[y] if not nhl_nested(x, rx["line"], y, ry["line"])]
            else:
                rx, ry = main[x], main[y]
                if nhl_nested(x, rx["line"], y, ry["line"]):
                    # Move the stat that contains the other up to its first line that isn't forced.
                    if y in NHL_PART_OF.get(x, ()):
                        ry = next((r for r in tight[y] if r["line"] > rx["line"]), None)
                    else:
                        rx = next((r for r in tight[x] if r["line"] > ry["line"]), None)
                picks = [(rx, ry)] if rx and ry else []
            for rx, ry in picks:
                r, n = nhl_r(d, p, x, rx["line"], y, ry["line"])
                if r is None or r < a.min_r:
                    continue
                la, lb = leg(x, rx, 1), leg(y, ry, 1)
                j = sgp.joint(r, la["p"], lb["p"])
                out.append({"key": f"{la['id']},{lb['id']}", "tier": 2, "player": p["name"], "id": p["athlete_id"],
                            "team": p.get("team_abbr") or "", "starts": starts, "legs": [la, lb],
                            "label": f"{leg_text(la)} · {leg_text(lb)}", "r": r, "j": j, "forced": False,
                            "devig_r": sgp.devig_r(j, la["p"], lb["p"]), "games": n,
                            "rough": max(la["width"], lb["width"]) > novig.MAX_SPREAD + 1e-9})
    out.sort(key=lambda c: -c["j"] / (c["legs"][0]["p"] * c["legs"][1]["p"]))
    return (out[:a.max] if a.max else out), ctx


NHL_MATES = os.path.join(HERE, "..", "..", "..", "public", "data", "nhl_teammate_correlations.json")
# (skater A's stat, teammate B's stat). Points + points once per pair; the rest both ways round.
# No shots (Max, 12-8: "Remove all of those"): shots + points, + assists, + shots were here, none over the r cut.
NHL_MATE_KINDS = (("pts", "pts"), ("g", "pts"), ("g", "ast"), ("ast", "ast"))
NHL_LINES = os.path.join(HERE, "..", "..", "..", "public", "data", "nhl_line_correlations.json")
NHL_TEAM = {"LAK": "LA", "NJD": "NJ", "SJS": "SJ", "TBL": "TB", "UTAH": "UTA"}   # Novig's code -> the data's


def nhl_line_candidates(markets, d, a):
    """NHL: a skater's leg (points, goal, assists, shots on goal at its main
    line) with a game line, on the side that goes with it: his team's
    moneyline, the puck line (-1.5 or +1.5, whichever his team has), the game
    total, his team's total. League-wide r by position and ice time
    (nhl_line_correlations.json), wherever |r| is at least --line-r; each
    skater gets his --per highest."""
    import builds
    T = json.load(open(NHL_LINES))
    full = {novig.norm(v): k for k, v in T["teams"].items()}
    find = nhl_find(d)
    items = novig.catalog({"league": "NHL", "eventStatus": "OPEN_PREGAME", "marketType": "MONEY,SPREAD,TOTAL,TEAM_TOTAL"})
    feed_blend(items, "nhl", a, lambda n: NHL_TEAM.get(n, n))
    events = {}
    for m in items:
        ev = events.setdefault(m["eventId"], {"teams": None, "lines": {}})
        if m["marketType"] == "TOTAL" and " @ " in m["description"]:
            ev["teams"] = tuple(NHL_TEAM.get(t, t) for t in m["description"].rsplit(" t", 1)[0].split(" @ "))
        t = two_way(m)
        if t and t["spread"] <= a.max_spread + 1e-9:
            ev["lines"].setdefault(m["marketType"], []).append(t)

    def role(p, stat, line, ev, strike):   # (book_util.nhl_role: the Kalshi NHL lines board's too)
        return nhl_role(T, p, stat, line, ev, strike)

    def code(name):   # "TBL -1.5" -> ("TB", "-1.5")
        w = name.split()
        return NHL_TEAM.get(w[0], w[0]), (w[1] if len(w) > 1 else "")

    out = []
    for nm in sorted({novig.player_name(m) for m in markets}):
        p = find(nm)
        if not p:
            continue
        eid = novig.event_of(markets, nm)   # the game his ladder is read from (the sooner of two)
        ev = events.get(eid) or {}
        team = p.get("team_abbr")
        if not ev.get("teams") or team not in ev["teams"]:
            continue
        opp = next(t for t in ev["teams"] if t != team)
        _, rows = novig.ladder(markets, nm)
        kalshi_blend(nm, rows, a.max_spread, nhl=True)   # the one rule, as nhl_candidates (12-14: this board read Novig's book alone, so one skater leg had two fair values a pass)
        main = {s: main_line(v) for s in ("pts", "g", "ast")
                for v in [[r for r in rows.get(s, []) if usable(r, a.max_spread) and (s != "g" or r["line"] == 0.5)]] if v}
        starts = min((r["starts"] for v in rows.values() for r in v), default=None)
        if starts is None:   # no row of his was read: nothing to pair with a line
            continue
        # (kind, the event in the data, its strike, market, index of the side that is the event, text for each side)
        offers = []
        for m in ev["lines"].get("MONEY", []):
            i = next((i for i, n in enumerate(m["names"]) if code(n)[0] == team), None)
            if i is not None:
                offers.append(("win", "win", None, m, i, (f"{team} ML", f"{opp} ML")))
        for m in ev["lines"].get("SPREAD", []):
            if abs(m["strike"]) != 1.5:
                continue
            i = next((i for i, n in enumerate(m["names"]) if code(n)[0] == team), None)
            if i is not None:
                sign = code(m["names"][i])[1]
                offers.append(("cover", "m15" if sign.startswith("-") else "p15", None, m, i,
                               (f"{team} {sign}", f"{opp} {code(m['names'][1 - i])[1]}")))
        tot = ev["lines"].get("TOTAL", [])
        if tot:
            m = min(tot, key=lambda m: (abs(m["p"][0] - 0.5) + m["spread"], -m["volume"]))
            what = " @ ".join(ev["teams"])
            offers.append(("over", "over", m["strike"], m, 0, (f"{what} Over {m['strike']:g}", f"{what} Under {m['strike']:g}")))
        tt = [m for m in ev["lines"].get("TEAM_TOTAL", []) if full.get(novig.norm(m["desc"].rsplit(" ", 2)[0])) == team]
        if tt:
            m = min(tt, key=lambda m: (abs(m["p"][0] - 0.5) + m["spread"], -m["volume"]))
            offers.append(("tt", "tt", m["strike"], m, 0, (f"{team} team total Over {m['strike']:g}",
                                                           f"{team} team total Under {m['strike']:g}")))
        lines = []   # each offer's two sides, read from his team's side: (event, strike, +1 / -1, leg, kind of line)
        for kind, evn, strike, m, i, texts in offers:
            for k, sign, text in ((i, 1, texts[0]), (1 - i, -1, texts[1])):   # the other side when they move apart
                lines.append((evn, strike, sign, ex_leg({"stat": evn, "side": "over" if k == 0 else "under", "line": m["strike"],
                                                         "p": m["p"][k], "fair": sgp.american(m["p"][k]), "width": m["spread"],
                                                         "id": m["ids"][k], "text": text, "kind": kind}, m, k)))
        legs = []
        for s in main:
            if s in a.line_stats:
                la = leg(s, main[s], 1)
                la["text"] = leg_text(la)
                legs.append((s, main[s]["line"], la))

        def row(la, lb, r, p=p, team=team, starts=starts):
            la, lb, kind = dict(la), {k: v for k, v in lb.items() if k != "kind"}, lb["kind"]
            j = sgp.joint(r, la["p"], lb["p"])
            return {"key": f"{la['id']},{lb['id']}", "tier": 2, "player": p["name"], "id": p["athlete_id"],
                    "team": team, "starts": starts, "legs": [la, lb], "kind": kind,
                    "label": f"{la['text']} · {lb['text']}", "r": r, "j": j, "forced": False,
                    "devig_r": sgp.devig_r(j, la["p"], lb["p"]), "games": 0, "role": True,
                    "rough": max(la["width"], lb["width"]) > novig.MAX_SPREAD + 1e-9}
        # the one builder Kalshi's NHL board runs too (builds.nhl_skater_lines)
        out += builds.nhl_skater_lines(BOOK.name, p, legs, lines, role, a, row)
    out.sort(key=lambda c: -c["j"] / (c["legs"][0]["p"] * c["legs"][1]["p"]))
    return out[:a.max] if a.max else out


# Novig NHL builds off since 12-15 (Max, 12-15: "Can we study plays that are never EV?", then "Go." on the list), each with no or one +3% play in the 30 days:
# one skater's own pairs (goals, assists, points: 593 slips, none; best +0.2%) and a goalie's saves with the game
# (871 slips, one at +3.5%). --kind props / --kind saves still ask them. ProphetX's saves are its own.
NHL_OWN_ON = False
NHL_SAVES_ON = False
NHL_GAME_PER = rules.get(None, "nhl", "nhl_game_per")   # 0: every game-line slip a game, the most lift over unrelated legs first (8 until 12-8; rules.py)
NHL_GAME_BAND = (rules.get("novig", "nhl", "lo"), rules.get("novig", "nhl", "hi"))   # 0.15 to 0.85: each leg's fair value (ProphetX NHL runs this too)


def nhl_line_pair_r(T):
    """The line pairs of nhl_line_correlations.json as r(event a, strike a, event b, strike b), either order,
    and each event's family. None for a pair the data doesn't have (one family, or a rate under 3%)."""
    tab = {}
    for e in T.get("lines") or []:
        tab[(e["a"], e["sa"], e["b"], e["sb"])] = tab[(e["b"], e["sb"], e["a"], e["sa"])] = e["r"]
    return (lambda ea, sa, eb, sb: tab.get((ea, sa, eb, sb))), T.get("families") or {}


def nhl_game_legs(m, t, away, full):
    """One Novig NHL game-line market (two_way t) as its two sides, each read from the away team's side as
    (event in the data, strike, +1 the event / -1 its complement, text, the team the side names or None): the moneyline (win), the puck line at
    1.5 (m15 / p15: the home team -1.5 is the away team not inside +1.5), the game total (over), a team's total
    (tt for the away team, ott for the home team's). [] for anything else (other puck lines)."""
    typ, home = m["marketType"], None
    out = []
    for i, n in enumerate(t["names"]):
        w = n.split()
        if typ == "MONEY":
            tm = NHL_TEAM.get(w[0], w[0])
            out.append(("win", None, 1 if tm == away else -1, f"{tm} ML", tm))
        elif typ == "SPREAD":
            tm, ln = NHL_TEAM.get(w[0], w[0]), (w[1] if len(w) > 1 else "")
            if ln not in ("-1.5", "+1.5"):
                return []
            ev = ("m15" if ln == "-1.5" else "p15") if tm == away else ("p15" if ln == "-1.5" else "m15")
            out.append((ev, None, 1 if tm == away else -1, f"{tm} {ln}", tm))
        elif typ == "TOTAL":
            over = n.lower().startswith("over")
            out.append(("over", t["strike"], 1 if over else -1, f"{'Over' if over else 'Under'} {t['strike']:g}", None))
        elif typ == "TEAM_TOTAL":
            tm = full.get(novig.norm(t["desc"].rsplit(" ", 2)[0]))
            if not tm:
                return []
            over = n.lower().startswith("over")
            out.append(("tt" if tm == away else "ott", t["strike"], 1 if over else -1,
                        f"{tm} team total {'Over' if over else 'Under'} {t['strike']:g}", tm))
    return out if len(out) == 2 else []


# A game-total Over that two of a slip's legs already win (Max, 12-15, with a Novig slip of BUF Over 3.5 team total,
# OTT Under 3.5 and the game's Over 3.5 at 4.64x, where the two team totals alone paid 4.01x: "add both shapes to the
# Novig boards"). The leg can't lose once the others win, so the slip is the other two legs' joint; Novig prices it as
# if it could, and pays more for it. On 12-15 a scan of every Novig board found these, against Novig's own price on
# the other two legs (its two-leg price matched their fair value where it was asked):
#   both teams' totals Over with the game Over at their sum: TOR o3.5 + MIN o4.5 + o8.5 14.21x (the two alone
#   10.60x), +18%; ten NHL slips +4% to +18%; CBB +1% to +5%, CFB +1% to +4%, the NBA about 0.
#   a team's total Over, the other team's Under and the game Over at the first team's line (Max's own slip):
#   FLA o4.5 + BOS u2.5 + o4.5 9.51x (7.53x), +13%; 18 NHL slips above 0, CFB none. Not every one pays more: BOS
#   o4.5 + FLA u2.5 + o4.5 paid less than its two legs. The quote on each slip decides.
# A pair alone (a team total Over with the game Over it wins) is priced right by Novig and is not made here. Novig
# turns down most other pairs where one leg wins another (points with PRA, triple-double with double-double, a goal
# with a point, two of one team's spreads, the moneyline with the spread): "Invalid parlay combination".
FORCED_TOTAL_PER = 2     # a team's team-total lines a forced slip may take on a side, nearest even money first (NHL: all)
FORCED_TOTAL_MAX_B = 0.97   # a game Over already this likely adds next to nothing to the price: not made


def forced_total_slips(tts, tots, r_of, per=FORCED_TOTAL_PER, unders=True):
    """The two forced shapes on one game: [(shape, [A, C, B], r)]. tts: the game's full-game team-total legs (each with
    "team", "side", "line", "p", "id"), the ones a board may take; tots: its full-game total Over legs, any width (the
    leg is never priced). r_of(A, C): the r of the two team-total legs, signed for their sides, or None (no slip).
    B, the game Over, is the highest line the two legs win and carries "implied": every book's refresh prices the slip
    as A and C (book_util.forced_again, legFair.js moveJoint). unders: also the Over + other team's Under shape (it
    needs a game total at or under one team's line: hockey and football list those, basketball doesn't)."""
    def near(side, team):
        v = sorted((L for L in tts if L["side"] == side and L["team"] == team), key=lambda L: abs(L["p"] - 0.5))
        return v[:per] if per else v
    teams = sorted({L["team"] for L in tts if L.get("team")})
    if len(teams) != 2:
        return []

    def top(cap):
        v = [L for L in tots if L["line"] <= cap + 1e-9 and 0 < L["p"] <= FORCED_TOTAL_MAX_B]
        return max(v, key=lambda L: L["line"]) if v else None
    out = []
    for i, t1 in enumerate(teams):
        for t2 in teams[i + 1:]:   # both Overs: whole points, so the two score at least a + c + 1
            for A in near("over", t1):
                for C in near("over", t2):
                    B = top(A["line"] + C["line"] + 0.5)
                    r = r_of(A, C) if B else None
                    if r is not None:
                        out.append(("tt_over+tt_over+over", [A, C, dict(B, implied=True)], r))
    if unders:
        for t1 in teams:
            for t2 in teams:
                if t1 == t2:
                    continue
                for A in near("over", t1):
                    B = top(A["line"])
                    if not B:
                        continue
                    for C in near("under", t2):
                        r = r_of(A, C)
                        if r is not None:
                            out.append(("tt_over+ott_under+over", [A, C, dict(B, implied=True)], r))
    return out


def forced_total_row(base, ls, r, shape):
    """A forced slip's row: the board's own row fields (base), priced as its two team-total legs at r. No pair r's
    (rs) and no cut: a forced slip is two legs (book_util.forced_again)."""
    j = sgp.joint(r, ls[0]["p"], ls[1]["p"])
    return dict(base, key=",".join(L["id"] for L in ls), legs=[dict(L) for L in ls], shape=shape, forced=True,
                label=" · ".join(L["text"] for L in ls), r=r, j=j, devig_r=None,
                rough=any(L.get("width", 0) > novig.MAX_SPREAD + 1e-9 for L in ls[:2]))


def nhl_game_candidates(a):
    """NHL game lines with each other (Max, 12-7: "Make correlations and let's add to scans with players"): one
    game's moneyline, puck line (1.5), total and team totals, two at a time, on the sides that go together where
    the measured r (nhl_line_correlations.json "lines": every game from both teams' sides, each outcome centred on
    the team's season) is at least --line-r. A team's total Over with the game's Over, or with its moneyline;
    the puck line -1.5 with its team total; both teams' totals the same way... The moneyline with the total
    measures about 0 and is not asked. A moneyline with a puck line is not asked either: Novig refuses it
    ("Invalid parlay combination", 12-7). Each leg off Novig's book (two_way), the two lines of each kind nearest
    even money; a game's NHL_GAME_PER slips with the most lift over unrelated legs. The r is a.nhl_game_r where the
    scan has one (rules.py's game_r, 0 since 12-8: every pairing whose sides go together), else --line-r as before."""
    import builds
    min_r = getattr(a, "nhl_game_r", None)
    min_r = a.line_r if min_r is None else min_r
    T = json.load(open(NHL_LINES))
    rof, fam = nhl_line_pair_r(T)
    if not fam:
        print("NHL game lines: the correlations file has no line pairs yet (scripts/nhl_fetch_correlations.py)", file=sys.stderr)
        return []
    full = {novig.norm(v): k for k, v in T["teams"].items()}
    items = novig.catalog({"league": "NHL", "eventStatus": "OPEN_PREGAME", "marketType": "MONEY,SPREAD,TOTAL,TEAM_TOTAL"})
    feed_blend(items, "nhl", a, lambda n: NHL_TEAM.get(n, n))
    events = {}
    for m in items:
        ev = events.setdefault(m["eventId"], {"teams": None, "ms": [], "starts": m.get("startsTs")})
        if m["marketType"] == "TOTAL" and " @ " in m["description"]:
            ev["teams"] = tuple(NHL_TEAM.get(t, t) for t in m["description"].rsplit(" t", 1)[0].split(" @ "))
        ev["ms"].append(m)
    out = []
    for eid, ev in events.items():
        if not ev["teams"] or (a.before and ev["starts"] and ev["starts"] >= a.before):
            continue
        away, home = ev["teams"]
        name = f"{away} @ {home}"
        mk = {}   # (kind, whose) -> [(two_way, sides)]
        for m in ev["ms"]:
            t = two_way(m)
            if not t or line_width(t, a) > a.max_spread + 1e-9:
                continue
            sides = nhl_game_legs(m, t, away, full)
            if sides:
                mk.setdefault((m["marketType"], sides[0][0] if m["marketType"] == "TEAM_TOTAL" else None), []).append((t, sides))
        mkts = []
        for k, v in mk.items():   # the two lines of each kind nearest even money (one moneyline, one puck line market)
            v.sort(key=lambda x: abs(x[0]["p"][0] - 0.5) + x[0]["spread"])
            mkts += v[:1 if k[0] in ("MONEY", "SPREAD") else 2]
        legs = []   # each market's two sides: (event, strike, +1 / -1, leg), each inside NHL_GAME_BAND
        for t, sides in mkts:
            for si, (ev_, strike, sign, text, tm) in enumerate(sides):
                L = {"stat": ev_ if ev_ != "ott" else "tt", "side": "over" if si == 0 else "under", "line": t["strike"],
                     "p": t["p"][si], "fair": sgp.american(t["p"][si]), "width": t["spread"], "id": t["ids"][si], "text": text, "team": tm}
                ex_leg(L, t, si)
                if NHL_GAME_BAND[0] <= L["p"] <= NHL_GAME_BAND[1]:   # the r's are measured near the middle
                    legs.append((ev_, strike, sign, L))

        def row(L1, L2, rr, shape, eid=eid, ev=ev, name=name, away=away, home=home):
            ls = [dict(L1), dict(L2)]
            j = sgp.joint(rr, ls[0]["p"], ls[1]["p"])
            return {"key": ",".join(L["id"] for L in ls), "tier": 2, "player": name, "id": eid,
                    "team": "NHL", "teams": [away, home], "starts": ev["starts"], "legs": ls, "kind": "game",
                    "shape": shape, "label": " · ".join(L["text"] for L in ls),
                    "r": rr, "j": j, "forced": False, "devig_r": sgp.devig_r(j, ls[0]["p"], ls[1]["p"]),
                    "games": T["lines"][0]["n"], "role": True,
                    "rough": any(L["width"] > novig.MAX_SPREAD + 1e-9 for L in ls)}
        # the one builder Kalshi's NHL board runs too (builds.nhl_game_pairs): the game's NHL_GAME_PER with the most lift
        out += builds.nhl_game_pairs(legs, rof, fam, min_r, row, lambda c: c["j"] / (c["legs"][0]["p"] * c["legs"][1]["p"]))
        # The forced slips (forced_total_slips): every tight team-total line of the game inside the band (4.5 is where
        # most of them paid, 12-15), and the game's Over on any book, since it is never priced. Novig's board alone.
        tts, tots = [], []
        for m in ev["ms"]:
            t = two_way(m)
            if not t or m["marketType"] not in ("TOTAL", "TEAM_TOTAL"):
                continue
            for si, (ev_, strike, sign, text, tm) in enumerate(nhl_game_legs(m, t, away, full)):
                L = {"stat": ev_ if ev_ != "ott" else "tt", "side": "over" if sign > 0 else "under", "line": t["strike"],
                     "p": t["p"][si], "fair": sgp.american(t["p"][si]), "width": t["spread"], "id": t["ids"][si], "text": text,
                     "team": tm, "_ev": ev_}
                ex_leg(L, t, si)
                if ev_ == "over" and sign > 0:
                    tots.append(L)
                elif ev_ in ("tt", "ott") and line_width(t, a) <= a.max_spread + 1e-9 and NHL_GAME_BAND[0] <= L["p"] <= NHL_GAME_BAND[1]:
                    tts.append(L)

        def tt_r(A, C):
            r = rof(A["_ev"], A["line"], C["_ev"], C["line"])
            return None if r is None else r * (1 if A["side"] == C["side"] else -1)
        base = {"tier": 3, "player": name, "id": eid, "team": "NHL", "teams": [away, home], "starts": ev["starts"],
                "kind": "game", "games": T["lines"][0]["n"], "role": True}
        for shape, ls, rr in forced_total_slips(tts, tots, tt_r, per=0):
            out.append(forced_total_row(base, [{k: v for k, v in L.items() if k != "_ev"} for L in ls], rr, shape))
    out.sort(key=lambda c: -c["j"] / (c["legs"][0]["p"] * c["legs"][1]["p"]))
    return out


def nhl_saves_r(T, p, ev, strike, sk=None):
    """The r of a goalie's saves Over with an outcome from his team's side (nhl_line_correlations.json "goalie":
    win, m15, p15, over, tt, ott), or with an opposing skater's shots Over (ev "sog", sk his row of
    nhl_correlations.json: by position and ice time). The row whose saves line was hit about as often as this leg's
    fair chance p (the file measures his line at his average -4, -2, 0, +2, +4). None where the file has no row."""
    rows = [e for e in T.get("goalie") or [] if e["ev"] == ev and e["strike"] == strike
            and (sk is None and "grp" not in e or sk is not None and e.get("grp") == sk["grp"]
                 and e["min"] <= sk["toi_mean"] and (e["max"] is None or sk["toi_mean"] < e["max"]))]
    return min(rows, key=lambda e: abs(e["p_sv"] - p))["r"] if rows else None


# The saves build's r floor (Max, 12-8, when the line-r rule's 0.30 took out every saves slip: "lower floor everywhere
# for that one build. no floor should ever take out a full build"). No floor: every pairing whose sides go together
# (r not 0), as the NHL game lines since 12-8. The ranking decides what is asked.
NHL_SAVES_R = 0.0


def saves_feed(items):
    """Kalshi's and ProphetX's (12-24) books on a goalie's saves line, off their live feeds (KXNHLSAVE, "Connor Hellebuyck: 24+"; Max, 12-17: "we
    dont use saves for anything but might as well add them"), put on Novig's SAVES market as feed_blend puts the
    exchanges' books on a game line (m["_feed"]): two_way then prices each side off Novig's and Kalshi's books by the
    one rule, and the leg carries Kalshi's market ("ex"), so the minute refresh reads it again. Only where Kalshi lists
    Novig's own line (its 24+ is Novig's 23.5); no feed or no such line, nothing changes. Polymarket lists no saves."""
    if live_books is None:
        return
    for m in items:
        if m.get("marketType") != "SAVES" or len(m.get("outcomes") or []) != 2:
            continue
        m.pop("_feed", None)   # (a catalog kept between reads: an earlier read's book is not this one's)
        over = 0 if over_first(m) else 1   # (the side that is the Over: the exchanges' Yes)
        fd = [([], {}), ([], {})]
        for b in ("kalshi", "prophetx"):
            try:
                got = live_books.find(b, "nhl", novig.player_name(m), "sv", float(m["strike"]))
                if got and not live_books.same_game(b, got[0], m.get("startsTs")):
                    got = None   # (its line on his other game: 12-22)
            except Exception:  # noqa: BLE001  a feed that can't be read adds no book
                got = None
            if not got:
                continue
            mid, bid, ask, size = got[0], got[1], got[2], got[3] if len(got) > 3 else None
            nb, na = line_no(bid, ask)
            fd[over][0].append((b, bid, ask, size))
            fd[over][1][b] = {"id": mid, "yes": True}
            fd[1 - over][0].append((b, nb, na, size))
            fd[1 - over][1][b] = {"id": mid, "yes": False}
        if fd[0][0]:
            m["_feed"] = fd


def nhl_saves_candidates(markets, d, a):
    """A goalie's saves with the game (Max, 12-8: "add goalie saves where it is"). Novig lists SAVES (Over / Under at a
    goalie's lines; Kalshi's combos take no saves series, Polymarket NHL is off). His saves at his main line (the tight
    line nearest even money) with: his team's moneyline, the puck line at 1.5, the game total and either team's total,
    each at its main line (the one nearest even money; Max, 12-8: "Just do ML, main spreads and main O/U", "And
    teamtotal I guess"). An opposing skater's shots on goal were paired too until 12-8. Saves Over with the side that goes with it, and saves Under with
    the other side, at any r but 0 (NHL_SAVES_R: no floor, 12-8; it was --line-r, which left none). The r's are measured (nhl_line_correlations.json
    "goalie", nhl_saves_r): saves Over with his team winning +0.18, +1.5 +0.23, the other team's total Over -0.14 to
    -0.20, the game's Over about -0.08. Every leg off Novig's book
    (two_way, the board's --max-spread), each within NHL_GAME_BAND. His team: the file's "goalies" (his last game)."""
    T = json.load(open(NHL_LINES))
    who = T.get("goalies") or {}
    if not T.get("goalie") or not who:
        print("NHL saves: the correlations file has no goalies yet (scripts/nhl_fetch_correlations.py --goalies)", file=sys.stderr)
        return []
    full = {novig.norm(v): k for k, v in T["teams"].items()}
    lo, hi = NHL_GAME_BAND
    items = novig.catalog({"league": "NHL", "eventStatus": "OPEN_PREGAME", "marketType": "SAVES,MONEY,SPREAD,TOTAL,TEAM_TOTAL"})
    feed_blend(items, "nhl", a, lambda n: NHL_TEAM.get(n, n))
    saves_feed(items)
    events, saves = {}, {}
    for m in items:
        ev = events.setdefault(m["eventId"], {"teams": None, "lines": [], "starts": m.get("startsTs")})
        if m["marketType"] == "TOTAL" and " @ " in m["description"]:
            ev["teams"] = tuple(NHL_TEAM.get(t, t) for t in m["description"].rsplit(" t", 1)[0].split(" @ "))
        t = two_way(m)
        if not t or line_width(t, a) > a.max_spread + 1e-9 or not over_first(m):
            continue
        if m["marketType"] == "SAVES":
            saves.setdefault((novig.player_name(m), m["eventId"]), []).append(t)
        else:
            ev["lines"].append((m["marketType"], t))
    # No opposing skater's shots (Max, 12-8: "Just do saves and game lines. Remove SOG": 224 of the board's 666 saves
    # slips, on a board too long for Novig's one quote a second). ProphetX never paired them (scan_prophetx.PX_SAVES_WITH).
    out = []
    for (nm, eid), ts in saves.items():
        key = novig.norm(nm)
        g = who.get(NHL_ALIAS.get(key, key))
        ev = events.get(eid) or {}
        if not g or not ev.get("teams") or g["team"] not in ev["teams"] or (a.before and ev["starts"] and ev["starts"] >= a.before):
            continue
        team = g["team"]
        opp = next(x for x in ev["teams"] if x != team)
        sv = min(ts, key=lambda t: (abs(t["p"][0] - 0.5) + t["spread"], -t["volume"]))
        # (event in the file, its strike, the market's two sides as legs, which side is the event, skater row or None)
        offers = []
        for typ, t in ev["lines"]:
            w = [n.split() for n in t["names"]]
            if typ == "MONEY":
                tm = [NHL_TEAM.get(x[0], x[0]) for x in w]
                if team in tm:
                    offers.append(("win", None, t, tm.index(team), [f"{x} ML" for x in tm], tm, None))
            elif typ == "SPREAD":
                tm, ln = [NHL_TEAM.get(x[0], x[0]) for x in w], [x[1] if len(x) > 1 else "" for x in w]
                if team in tm and abs(t["strike"]) == 1.5:
                    i = tm.index(team)
                    offers.append(("m15" if ln[i].startswith("-") else "p15", None, t, i,
                                   [f"{x} {y}" for x, y in zip(tm, ln)], tm, None))
            elif typ == "TOTAL":
                offers.append(("over", t["strike"], t, 0, [f"{ev['teams'][0]} @ {ev['teams'][1]} {x[0]} {t['strike']:g}" for x in w],
                               [None, None], None))
            elif typ == "TEAM_TOTAL":
                tm = full.get(novig.norm(t["desc"].rsplit(" ", 2)[0]))
                if tm in (team, opp):
                    offers.append(("tt" if tm == team else "ott", t["strike"], t, 0,
                                   [f"{tm} team total {x[0]} {t['strike']:g}" for x in w], [tm, tm], None))
        # The main line only (Max, 12-8: "Saves + gameline. Just do ML, main spreads and main O/U", then "And teamtotal
        # I guess"): of the puck lines at 1.5, the game totals and each team's totals, the one nearest even money.
        # The moneyline has one.
        main = {}
        for o in offers:
            k = "spread" if o[0] in ("m15", "p15") else o[0]
            if k not in main or abs(o[2]["p"][0] - 0.5) < abs(main[k][2]["p"][0] - 0.5):
                main[k] = o
        offers = list(main.values())
        for evn, strike, t, i, texts, tms, sk in offers:
            r = nhl_saves_r(T, sv["p"][0], evn, strike, sk)
            if not r or abs(r) < NHL_SAVES_R:
                continue
            for s in (0, 1):   # saves Over with the side that goes with it; saves Under with the other
                ls = {"stat": "sv", "side": ("over", "under")[s], "line": sv["strike"], "p": sv["p"][s], "fair": sgp.american(sv["p"][s]),
                      "width": sv["spread"], "id": sv["ids"][s]}
                ex_leg(ls, sv, s)   # (Kalshi's book on his line, where it counted: saves_feed)
                ls["text"] = leg_text(ls)   # "25+ SV", "U24.5 SV": the slip's player is the goalie
                j_ = i if (r > 0) == (s == 0) else 1 - i
                if sk is not None:
                    lb = leg("sog", t, 1 if j_ == 0 else -1)
                    lb.update(text=f"{sk['name']} {leg_text(lb)}", team=opp)
                else:
                    lb = {"stat": evn if evn != "ott" else "tt", "side": "over" if j_ == 0 else "under", "line": t["strike"],
                          "p": t["p"][j_], "fair": sgp.american(t["p"][j_]), "width": t["spread"], "id": t["ids"][j_],
                          "text": texts[j_], "team": tms[j_]}
                    ex_leg(lb, t, j_)
                if not all(lo <= L["p"] <= hi for L in (ls, lb)):
                    continue
                j = sgp.joint(abs(r), ls["p"], lb["p"])
                out.append({"key": f"{ls['id']},{lb['id']}", "tier": 2, "player": nm, "id": f"sv:{key}", "team": team,
                            "teams": list(ev["teams"]), "starts": ev["starts"], "legs": [ls, lb], "kind": "saves",
                            "shape": f"sv+{evn}", "label": f"{ls['text']} · {lb['text']}", "r": abs(r), "j": j, "forced": False,
                            "devig_r": sgp.devig_r(j, ls["p"], lb["p"]), "games": 0, "role": True,
                            "rough": max(ls["width"], lb["width"]) > novig.MAX_SPREAD + 1e-9})
    out.sort(key=lambda c: -c["j"] / (c["legs"][0]["p"] * c["legs"][1]["p"]))
    print(f"NHL saves: {len(out)} slips on {len(saves)} goalies' lines (|r| above {NHL_SAVES_R:g})", file=sys.stderr)
    return out


def nhl_share_r(M, ka, kb, grps, kind, lines, r, team, na, nb, tonight=True):
    """(r, note) for skater ka's leg with kb's (data keys; names na, nb; positions grps, A's then B's) at
    tonight's share of ice time together. A pair's r rises with that share (nhl_teammate_correlations.json's
    averages: a + b x share, from the NHL's shift charts): r is moved by b x (tonight's share - the share
    its games had). Tonight's share: the pair's last 10 games together, held inside the range for tonight's
    lines (nhl_tonight.share_tonight); with the lines not read, the last 10 games alone (Max, 12-5: "yes" to
    weighting the r toward recent games and giving pairs who share only the power play a lower r). r None:
    the average at tonight's share, for a pair with no r of its own. The r as given, and no note, without
    a share average in the file (a file from before 12-5) or a share to move from."""
    prior = ((M["priors"]["values"].get(grps) or {}).get(kind) or {}).get(lines) or {}
    if "share" not in prior:
        return r, None
    a0, b = prior["share"]
    usual, recent, _ = (M["pairs"].get(f"{ka}>{kb}") or {}).get("share") or (None, None, 0)
    u = nhl_tonight.unit(team, na, nb) if tonight else None
    st = nhl_tonight.share_tonight(grps, u, recent, usual)
    if st is None:
        return r, None
    if r is None:
        new = a0 + b * st
    elif usual is None:
        return r, None
    else:
        new = r + b * (st - usual)
    new = round(min(max(new, -0.2), 0.8), 4)
    was = "" if r is None else f"r {r:+.2f} → {new:+.2f}, "
    note = f"{was}{st:.0%} of ice time together tonight" + (f" (usually {usual:.0%})" if usual is not None else "")
    return new, note


def nhl_mate_r(M, a, b, x, lx, y, ly, team=None, tonight=True):
    """(r, games together, note) for A's leg with teammate B's: the pair's own
    shrunk r when they have 15+ games together, else the average for their
    positions, each at tonight's share of ice time together (nhl_share_r). Without
    a share average in the file: the average at the lower of their ice times, as
    before 12-5. (None, 0, None) with neither."""
    kind, lines = f"{x}_{y}", f"{lx}|{ly}"
    grps = a["grp"] + b["grp"]
    pair = M["pairs"].get(f"{a['key']}>{b['key']}") or {}
    own = (pair.get(kind) or {}).get(lines)
    r, note = nhl_share_r(M, a["key"], b["key"], grps, kind, lines, own[0] if own else None, team or a.get("team_abbr"),
                          a["name"], b["name"], tonight)
    if own:
        return r, pair["n"], note
    if r is not None:
        return r, 0, note
    prior = ((M["priors"]["values"].get(grps) or {}).get(kind) or {}).get(lines)
    return (price.interp(prior["knots"], min(a["toi_mean"], b["toi_mean"])), 0, None) if prior else (None, 0, None)


def nhl_mate_candidates(markets, d, a):
    """NHL teammates: one skater's leg with a teammate's, Yes + Yes at main
    lines: points + points, a goal + the other's points, a goal + the other's
    assist, assist + assist (NHL_MATE_KINDS; no shots since 12-8), wherever r
    is at least --mate-r. Linemates' points run 0.3 to 0.4. Each skater
    leads at most --per slips, highest r first (--per 0 since 12-8: every one).
    Kalshi NHL's tests on the same pair since 12-8 (Max, asked whether Novig's teammates get Kalshi's rules: "whatever
    you think"; builds.nhl_candidates): --mate-games games together (15) in the teammates file, --line-share of
    the lighter one's 5-on-5 minutes on one line or pair (builds.nhl_together), the pair's own r on their games
    --nhl-own or more (0.25; a pair with none, priced off the positions' average before, is not asked), a 2+ points
    leg at --nhl-two or more (25%), and no slip longer than --nhl-max-fair (+1000). Each test is skipped where the
    scan has no such option (rules.py fills them). Those tests are the one pair of builders every book's teammates
    run (builds.nhl_mate_pair, nhl_mate_slip); the kinds (NHL_MATE_KINDS at his main lines; Kalshi's builds.NHL_KINDS
    at its milestones), the pairing both ways round and the count a skater stay Novig's.
    Since 12-22 (Max, "Yes. Update"), Novig's alone: two forwards on one first or second line tonight need neither
    --line-share nor --nhl-own (--nhl-new-line; a pair short of --line-share has --nhl-new-cut off its r and "new line" on its
    note), and --nhl-zero: 0 points + 0 points, both Unders at 0.5, for a pair whose 1+ points Overs pass those tests. Two
    skaters each with a point and each without one are one 2x2 table, so the r is the same."""
    M = json.load(open(NHL_MATES))
    find = nhl_find(d)
    sides, half = {}, {}   # (event, team) -> [(skater, main lines, starts)]; skater's key -> his 0.5 lines
    for nm in sorted({novig.player_name(m) for m in markets}):
        p = find(nm)
        if not p:
            continue
        _, rows = novig.ladder(markets, nm)
        # each leg off Novig's and Kalshi's books by the Kalshi NHL board's rule (pick_leg's two_books), so one slip
        # has one fair value on both (Max, 12-4, Compare's Snuggerud 1+ goal + Holloway 1+ assist: +415 on the
        # Kalshi row, +445 on the Novig one, the same r: "Why would they have different FVs. Looks like the same bet")
        kalshi_blend(nm, rows, a.max_spread, nhl=True)
        main = {s: main_line(v) for s in ("pts", "g", "ast")
                for v in [[r for r in rows.get(s, []) if usable(r, a.max_spread) and (s != "g" or r["line"] == 0.5)]] if v}
        if not main:
            continue
        # his 1+ points and 1+ goal lines, for the three-forward slips (nhl_line3_candidates: never a 2+ line)
        half[p["key"]] = {s: r for s in ("pts", "g") for r in rows.get(s, []) if r["line"] == 0.5 and usable(r, a.max_spread)}
        eid = novig.event_of(markets, nm)   # the game his ladder is read from (the sooner of two)
        starts = min(r["starts"] for v in rows.values() for r in v)
        sides.setdefault((eid, p.get("team_abbr")), []).append((p, main, starts))
    import builds
    out, apart = [], {}
    for group in sides.values():
        for i, (pa, ma, starts) in enumerate(group):
            mine = []
            for k, (pb, mb, _) in enumerate(group):
                if k == i:
                    continue
                # the pair's tests, every book's (builds.nhl_mate_pair, Kalshi NHL's since 12-8): --mate-games games
                # together, one line for --line-share of 5-on-5, and tonight's lines (Max, 12-5: "They play together?",
                # then "Yes please"): a pair on neither one line nor one power-play unit on Daily Faceoff's page today
                # is dropped. apart: what the page said of each pair, asked both ways round here
                info, _ = builds.nhl_mate_pair(M, pa["key"], pb["key"], a, pa.get("team_abbr"), pa["name"], pb["name"], apart)
                if not info:
                    continue
                tn, tonight, tline, tnames = info["tn"], info["tonight"], info["tline"], info["tnames"]
                ways = [(x, y, 1, ma[x], mb[y]) for x, y in NHL_MATE_KINDS if x in ma and y in mb and not (x == y and k < i)]
                za, zb = half[pa["key"]].get("pts"), half[pb["key"]].get("pts")
                if getattr(a, "nhl_zero", None) and k > i and za and zb:
                    ways.append(("pts", "pts", -1, za, zb))   # 0 points + 0 points (12-22)
                for x, y, side, ra, rb in ways:
                    # each slip's tests, every book's (builds.nhl_mate_slip): their own r at --nhl-own, a 2+ points leg
                    # at --nhl-two, the r at tonight's share of ice time at --mate-r
                    la, lb = leg(x, ra, side), leg(y, rb, side)
                    got = builds.nhl_mate_slip(M, pa, pb, x, ra["line"], y, rb["line"], la, lb, a, info)
                    if not got:
                        continue
                    r, _, n, rnote = got
                    if getattr(a, "nhl_max_fair", None) and sgp.joint(r, la["p"], lb["p"]) < 100 / (a.nhl_max_fair + 100) - 1e-9:
                        continue   # long shots: the r's least sure there (Kalshi NHL's +1000)
                    # both skaters named (Max, 12-4, Compare's "Holloway 1+ AST · 1+ G": Snuggerud's goal read as
                    # Holloway's own once the page put the named leg first), as Kalshi's NHL rows are
                    la["text"], lb["text"] = f"{pa['name'].split()[-1]} {leg_text(la)}", f"{pb['name'].split()[-1]} {leg_text(lb)}"
                    # and each leg his full name ("pl": legFair.js legPlayer), so nothing tells two skaters apart by
                    # last name (Max, 12-9, Jack Hughes + Luke Hughes: Luke's "Hughes 1+ PTS" was priced again as Jack's)
                    la["pl"], lb["pl"] = pa["name"], pb["name"]
                    j = sgp.joint(r, la["p"], lb["p"])
                    mine.append({"key": f"{la['id']},{lb['id']}", "tier": 2, "player": f"{pa['name']} + {pb['name']}",
                                 "id": pa["athlete_id"], "team": pa.get("team_abbr") or "", "starts": starts,
                                 "legs": [la, lb], "kind": "mate", "label": f"{la['text']} · {lb['text']}",
                                 "r": r, "j": j, "forced": False, "devig_r": sgp.devig_r(j, la["p"], lb["p"]),
                                 "games": n, "tonight": " · ".join(x for x in (tonight, rnote) if x) or None, "tonight_ok": tn,
                                 "nhl_line": tline, "nhl_line_names": tnames, "rough": max(la["width"], lb["width"]) > novig.MAX_SPREAD + 1e-9,
                                 **({"under": True} if side < 0 else {})})
            out += top(sorted(mine, key=lambda c: -c["r"]), a.per)   # --per 0 (rules.py since 12-8): every one
    out.sort(key=lambda c: -c["r"])
    out = out[:a.max] if a.max else out
    return out + nhl_line3_candidates(M, sides, half, a)   # three forwards on one line tonight (12-17), after the pairs


# Three forwards on one line tonight, each a leg (Max, 12-17, a Novig slip of Hischier 1+ goal, Gritsyuk 1+ points,
# Evangelista 1+ points at 7.71x: "want to add a 3 leg hockey line SGP ... no FVs over 700 (or whatever rule we
# already have) so want these to actually hit if we add them"). NHL_LINE3=0 turns them off. NHL_LINE3_LINES: the
# forward lines on Daily Faceoff's page they are built for (the top six: the pairs' F3 and F4 are cut too, 12-8).
# NHL_LINE3_MAX_FAIR: no slip longer than this (+700, Max's number; the pairs' rule is +1000).
# NHL_LINE3_FIX: what the three pair r's joint is cut by. On nhl_game_logs.json (12-17), trios whose three pairs each
# share half their ice time, 15+ games with all three on 10+ minutes, each priced at the trio's own rates in those
# games and the teammates file's shrunk r's: all three a point in 494 of 1,755 games against 515 modelled (0.96), a
# goal + the other two's points 800 of 5,026 against 832 (0.96). The NBA's three legs take the same cut (TRI_FIX).
NHL_LINE3 = os.environ.get("NHL_LINE3") != "0"
NHL_LINE3_LINES = tuple(x.strip().lower() for x in (os.environ.get("NHL_LINE3_LINES") or "f1,f2").split(",") if x.strip())
NHL_LINE3_MAX_FAIR = float(os.environ.get("NHL_LINE3_MAX_FAIR") or 700)
NHL_LINE3_FIX = float(os.environ.get("NHL_LINE3_FIX") or 0.96)


def nhl_line3_candidates(M, sides, half, a):
    """NHL three-leg slips, Novig's board only: the three forwards of one line tonight (Daily Faceoff's page;
    NHL_LINE3_LINES), every leg a Yes at the 1+ line. Four slips a line: all three 1+ points, and each one's 1+ goal
    with the other two's 1+ points. M: the teammates file; sides: nhl_mate_candidates' {(event, team): [(skater, main
    lines, starts)]}; half: {skater's key: {"pts", "g": his 0.5 row}}. Each pair's r is the pairs' own
    (nhl_mate_r: their shrunk r at 15+ games together, else their positions' average, at tonight's share of ice
    time); a trio with a pair that has none, or none above 0, is not built. The three are joined by tri_safe and cut
    by NHL_LINE3_FIX; the row keeps "rs" and "tri_fix", so the refresh and the pages price it again the same way
    (refair, legFair.js moveJoint). No slip longer than NHL_LINE3_MAX_FAIR. Built off the page alone: with the lines
    not read (or --no-tonight) there are none, where a pair is kept as before."""
    if not NHL_LINE3 or not getattr(a, "tonight", True):
        return []
    cut = 100 / (NHL_LINE3_MAX_FAIR + 100) - 1e-9 if NHL_LINE3_MAX_FAIR else 0
    out = []
    for (_, team), group in sides.items():
        lines = {}
        for p, _, starts in group:
            ev = nhl_tonight.ev_line(team, p["name"]) if p.get("grp") == "F" and half.get(p["key"], {}).get("pts") else None
            if ev in NHL_LINE3_LINES:
                lines.setdefault(ev, []).append((p, starts))
        for ev, trio in sorted(lines.items()):
            if len(trio) != 3:   # one of the three with no tight 1+ points line, or the page lists the line oddly
                continue
            P, starts = [p for p, _ in trio], min(s for _, s in trio)

            def r_of(i, k, x, y):
                return nhl_mate_r(M, P[i], P[k], x, 0.5, y, 0.5, team)

            pp = {(i, k): r_of(i, k, "pts", "pts") for i in range(3) for k in range(i + 1, 3)}
            if any(v[0] is None or v[0] <= 0 for v in pp.values()):
                continue
            tline = f"{team} {ev.upper()}"
            names = nhl_tonight.line_names(team, P[0]["name"], P[1]["name"]) or [p["name"] for p in P]
            games = min(v[1] for v in pp.values())
            note = f"{ev.upper()} tonight, all three"
            shapes = [((0, 1, 2), ("pts", "pts", "pts"), [pp[0, 1][0], pp[0, 2][0], pp[1, 2][0]])]
            for i in range(3):
                o = [k for k in range(3) if k != i]
                if not half[P[i]["key"]].get("g"):
                    continue
                gp = [r_of(i, k, "g", "pts")[0] for k in o]
                if any(v is None or v <= 0 for v in gp):
                    continue
                shapes.append(((i, o[0], o[1]), ("g", "pts", "pts"), gp + [pp[o[0], o[1]][0]]))
            for who, stats, rs in shapes:
                legs = []
                for i, s in zip(who, stats):
                    L = leg(s, half[P[i]["key"]][s], 1)
                    L["text"], L["pl"] = f"{P[i]['name'].split()[-1]} {leg_text(L)}", P[i]["name"]
                    legs.append(L)
                ps = [L["p"] for L in legs]
                j = min(tri_safe(ps, rs) * NHL_LINE3_FIX, min(ps))
                if not priceable(j) or j < cut:
                    continue
                out.append({"key": ",".join(L["id"] for L in legs), "tier": 2, "player": " + ".join(P[i]["name"] for i in who),
                            "id": P[who[0]]["athlete_id"], "team": team or "", "starts": starts, "legs": legs, "kind": "line3",
                            "shape": "+".join(stats), "label": " · ".join(L["text"] for L in legs), "r": min(rs),
                            "rs": [round(r, 3) for r in rs], "tri_fix": NHL_LINE3_FIX, "j": j, "forced": False, "devig_r": None,
                            "games": games, "tonight": note, "tonight_ok": True, "nhl_line": tline, "nhl_line_names": names,
                            "rough": max(L["width"] for L in legs) > novig.MAX_SPREAD + 1e-9})
    out.sort(key=lambda c: -c["j"])
    if out:
        print(f"NHL line threes: {len(out)} slips on {len({c['nhl_line'] for c in out})} lines", file=sys.stderr)
    return out


def inside(po, bid, ask):
    """A modelled chance held to the line's own book. An ask is a ceiling and
    a bid a floor. With both, a model that falls outside them takes the book's
    own fair value (each side devigged worst case), not the edge nearest the
    model: the book as a whole says the model is off, and its edge is the
    most the model's way it could be (11-25: Lendeborg's 3+ threes modelled
    0.349 from his 2+ line against 27 / 30 on Kalshi and 25.5 / 30.5 on
    Novig, held at the ask, made 20+ points + 3+ threes fair +225, likelier
    than the threes leg alone). Inside the book the model stands."""
    ok = lambda x: x is not None and 0 < x < 1   # noqa: E731
    if ok(bid) and ok(ask) and bid < ask:
        return po if bid <= po <= ask else sgp.devig_worst(ask, 1 - bid)[0]
    if ok(ask):
        po = min(po, ask)
    if ok(bid):
        po = max(po, bid)
    return po


def shifted(p, stat, row, main):
    """A leg at `row`'s line with its fair value shifted from the main line's."""
    po = main["fo"] if row is main else price.leg_prob(
        p, {"stat": stat, "side": 1, "line": row["line"], "from": main["line"], "p_over": main["fo"],
            "over": None, "under": None})[0]
    # Novig's own ask on that line is a ceiling: someone is selling the Over
    # there, so the true chance is below it however wide the book is. A buyer there is a floor.
    if row is not main:
        po = inside(po, row.get("bid"), row.get("ask"))
    out = {"stat": stat, "side": "over", "line": row["line"], "p": po, "fair": sgp.american(po),
           "width": main["spread"], "id": row["ids"]["over"], "from": None if row is main else main["line"],
           "fvb": list(main.get("fvb") or ["novig"])}   # the main line's books (moved off it where not main): the page's logos (12-12)
    if row is main and row.get("kal"):
        out["kal"] = row["kal"]
    return out


def floor_chance(p, n, book, main, bid=None, ask=None):
    """His chance of n+ points for the points floor (rules.py pts_floor, pts_floor_line; Max, 12-8: "I don't mind
    bench players. 10 points for Kalshi is fine. Novig and px, use 7"). book: the n+ line's own fair value off the
    books, None where none prices it. Then it is shifted from main, (line, fair value) of his points leg nearest even
    money, by price.leg_prob, and held inside the n+ line's own bid and ask where it has them.
    None with neither: no floor for him (as on Kalshi, where a high scorer has no 10+ listed)."""
    if book is not None:
        return book
    if not main:
        return None
    line = n - 0.5
    if main[0] == line:
        return main[1]
    try:
        po = price.leg_prob(p, {"stat": "pts", "side": 1, "line": line, "from": main[0], "p_over": main[1], "over": None, "under": None})[0]
    except (ValueError, ZeroDivisionError, OverflowError, KeyError, TypeError):
        return None
    return inside(po, bid, ask)


def big(p):
    """A centre, or a forward who rebounds like one (Wembanyama, Giannis and
    Sabonis are listed as F)."""
    return p.get("position") == "C" or (p.get("position") == "F" and (p.get("reb_mean") or 0) >= 9.5)


def usable(r, spread):
    return r["spread"] is not None and r["spread"] <= spread + 1e-9 and 0 < r["bid"] < r["ask"] < 1


def main_line(rows):
    """The line nearest 50/50 among these books, ties to the tighter, busier one."""
    return min(rows, key=lambda r: (abs(r["fo"] - 0.5) + r["spread"], -r["volume"]))


def drop_far(main, rows):
    """Take out of `main` ({stat: his main-line row}) a stat whose main line is over a line from the line nearest
    even money on its whole ladder (every row with a mid, tight or not): his real main line has a wide book, and the
    nearest tight one is a far milestone (candidates, stock_candidates)."""
    for s in list(main):
        two = [r for r in rows.get(s, []) if r.get("mid") is not None]
        if abs(main[s]["line"] - min(two, key=lambda r: abs(r["mid"] - 0.5))["line"]) > 1:
            del main[s]


def tonight(p, rows, max_spread):
    """An NBA player with his minutes tonight on him (price.tonight), off Novig's main points and rebounds lines on every
    book, so his r is the same on each. As he was where either has no tight main line."""
    main = {s: main_line(v) for s in price.TONIGHT_MEAN for v in [[r for r in rows.get(s) or [] if usable(r, max_spread)]] if v}
    drop_far(main, rows)
    return price.tonight(p, {s: (r["line"], r["fo"]) for s, r in main.items()})


def beside(rows, main):
    """The milestones around even money other than `main`, one line away: the
    last Over at 50% or better and the first under it (3+ at -130, 4+ at +140)."""
    fav = [r for r in rows if r["fo"] >= 0.5]
    dog = [r for r in rows if r["fo"] < 0.5]
    out = ([max(fav, key=lambda r: r["line"])] if fav else []) + ([min(dog, key=lambda r: r["line"])] if dog else [])
    return [r for r in out if abs(r["line"] - main["line"]) == 1]


# spread: widest Kalshi book a leg is read from. size: contracts ($1 each) on the thinner side of
# Kalshi's best bid and ask for its book to count beside Novig's. props: its NBA props, pulled once a run.
KALSHI = {"spread": rules.get(None, None, "book_spread"), "size": 500, "props": None, "series": None}   # spread 0.05 (rules.py); series: the Kalshi series read (None: scan_kalshi.SERIES)


DEPTH = book_util.DEPTH   # what is bid on a book's thinner side for it to count in full (book_util.depth_fair); under it, in proportion
LAST = {"names": None}   # the books two_books counted on the line it priced last, by name


EXCHANGES = book_util.EXCHANGES   # the exchanges whose books price a leg beside Novig's (Max, 12-5)


def feed_books(sport, who, skip=None, starts=None):
    """[(name, bid, ask, size)]: Kalshi's and Polymarket's books on the line `who` names, (player, stat, line),
    off their live feeds (live_books.find), each but `skip`. [] where no feed is fresh or none lists the line.
    starts: the leg's own game (ms). A feed keeps a player's soonest game, so a book on another game's market is left
    out (live_books.same_game, 12-22); None: not asked."""
    if not sport or not who:
        return []
    out = []
    for name in EXCHANGES:
        if name == skip and name != "prophetx":   # (a ProphetX board's rows carry a list's price: its book is the feed's)
            continue
        got = live_books.find(name, sport, who[0], who[1], who[2], starts=starts)
        if got:
            out.append((name,) + tuple(got[1:]))
    return out


# How wide a prop's book may be and still count beside a tight, deep one (two_books). 0: only the tight books, as
# before 12-20.
try:
    PROP_NEAR = float(os.environ.get("PROP_NEAR_SPREAD") or 0.08)
except ValueError:
    PROP_NEAR = 0.08


def two_books(nv, kbid, kask, max_spread, kalshi_spread=None, ksize=None, who=None, kname="kalshi", sport=None, more=None, starts=None):
    """One line's fair value from the exchanges' books on it: (Over, Under, width, src), src "novig", "kalshi",
    "polymarket" or "both", or None when no book is tight enough.
    nv: Novig's row on the line (novig.quote) or None. kbid, kask, ksize: the Yes bid and ask on the same
    milestone of the exchange `kname` ("kalshi", "polymarket" or "prophetx"), and what is on the thinner side of
    its best bid and ask. more: other exchanges' books, [(name, bid, ask, size)]. Where more is None and both
    `sport` ("nba", "nfl", "nhl") and the line (`who`, or Novig's row's) are known, they are Kalshi's and
    Polymarket's books off their live feeds, each but kname's (feed_books); no feed up, none. The one rule for
    every board, sport and phase (Max, 11-22: the same slip read +132 on one board and +125 on the other, the Novig
    board having priced off Novig's book alone).

    The books: Novig's, inside max_spread (nv may be a row of any width), and Novig's, Kalshi's and Polymarket's
    only (Max, 12-5: "I think we could just do Kalshi and Novig. Those are the 2 largest PMs", then "I guess add
    poly websocket"), and ProphetX's since 12-24 (Max: "Let's add prophetX to FVs"), off its live feed. Each exchange's
    book counts inside kalshi_spread (KALSHI["spread"], 0.05).
    A thin exchange book (size under KALSHI["size"], 500, or not known) is left out where Novig's or a deep
    exchange's book prices the line: Kalshi's cent-wide books are mostly a few contracts (11-22: Klay 15+ points
    50 / 51 with 7 contracts bid and 150 traded, against 9,500 bid and 87,000 traded on Novig; the slate's median
    23 contracts against 3,700). A thin book that prices the line alone (the tightest, where there are two) is
    held inside Novig's bid and ask on that line where it has them.

    By depth (Max, 12-3: "should we consider liquidity at every level"; book_util.depth_fair, a game line's rule too):
    the books that count are averaged by weight, each book's weight being what is bid on its thinner side (to
    DEPTH, 500; Novig's not known: in full) over its width. src names a book with over 0.8 of the weight, else
    "both"; the width is that book's, or the widest of those averaged. No sportsbook is in it since 12-9 (Max:
    "Only FV we use pinny for is soccer"). Novig's row carries the line as "who"; `who`, (player, stat, line),
    names it where there is no Novig row (the other exchanges' books on it: feed_books). With no feed and no
    `more`, the answer is the two-book rule's to the digit.
    One game a leg (12-22): each book gives a player's soonest listed game, so with this week's line pulled from Novig
    its next week's on the same number was averaged with Kalshi's and Polymarket's for this week. starts: the leg's own
    game (ms), for a board whose row it is; Novig's row on another game is then no book. With none given it is Novig's
    row's own. The feeds' books are held to that game (feed_books). kname's own book is the caller's to match
    (kalshi_blend does). A start not known on either side: as before."""
    LAST["names"] = None
    who = (nv or {}).get("who") or who
    if nv is None and novig.UNREAD:
        held = last_fair(sport, who, starts)   # Novig not read on this pass: the leg at its last read, not off the rest
        if held:
            return held
        if who and novig.unread(LEAGUE_OF.get(sport), who[1]):
            NO_NOVIG.add((who[1], who[2]))   # (said on the leg: scan_kalshi.stamp_read)
    if nv is not None and not live_books.same_start(nv.get("starts"), starts):
        nv = None
    if more is None:
        more = feed_books(sport, who, skip=kname, starts=starts or (nv or {}).get("starts"))
    ks = KALSHI["spread"] if kalshi_spread is None else kalshi_spread
    ex, near, seen = [], [], set()   # (width, fo, fu, name, size), each exchange once
    for name, bid, ask, size in [(kname, kbid, kask, ksize)] + list(more):
        # (a ProphetX book with no size is a list's price, up to a minute old: only its live feed's counts, 12-24)
        if name in seen or bid is None or ask is None or (name == "prophetx" and size is None):
            continue
        seen.add(name)
        # tight by the top of its book (the 5c rule), priced off each side walked to $1,000 (depth.py; Max, 12-10)
        if 0 < bid < ask < 1 and depth.width(bid, ask) <= ks + 1e-9:
            ex.append((depth.width(bid, ask),) + tuple(sgp.devig_worst(ask, 1 - bid)) + (name, size))
        elif size and 0 < bid < ask < 1 and depth.width(bid, ask) <= PROP_NEAR + 1e-9:   # (its size known: it is its weight)
            near.append((depth.width(bid, ask),) + tuple(sgp.devig_worst(ask, 1 - bid)) + (name, size))
    tight = nv is not None and usable(nv, max_spread)
    # the one rule, a game line's too (book_util.depth_fair; line_fair)
    hold = (nv.get("bid"), nv.get("ask")) if nv is not None else None
    nvb = (nv["spread"], nv["fo"], nv["fu"], nv.get("qty")) if tight else None
    got = book_util.depth_fair(nvb, ex, hold, KALSHI["size"])
    if not got:
        return None
    # A prop's book a little wider than the rule (to PROP_NEAR_SPREAD, 8c) counts beside a tight book that is deep
    # (Novig's, or an exchange's of KALSHI["size"] or more), at its own weight, its size over its width, so it has a
    # smaller say (Max, 12-20, on Love 33+ attempts priced off Kalshi alone, Novig's book 42.5 / 48: "Maybe for play
    # props, increase it?", then "Whatever you think"). Never by itself, and not beside thin books alone: those legs
    # are priced as before. The width said is still the tight books'.
    nv_near = not tight and nv is not None and PROP_NEAR > 0 and usable(nv, PROP_NEAR)
    if (near or nv_near) and (tight or any(e[4] is not None and e[4] >= KALSHI["size"] for e in ex)):
        more_ = book_util.depth_fair((nv["spread"], nv["fo"], nv["fu"], nv.get("qty")) if nv_near else nvb, ex + near, hold, KALSHI["size"])
        if more_ and len(more_[4]) > len(got[4]):
            got = (more_[0], more_[1], got[2], more_[3], more_[4])
    LAST["names"] = list(got[4])   # the books counted, by name: the refresh hands them to the pages (leg_refresh.price_prop)
    return got[0], got[1], got[2], got[3]


LEAGUE_OF = {"nba": "NBA", "nfl": "NFL", "nhl": "NHL"}   # a sport's props on Novig
HELD_FAIR = {}     # (stat, line, chance) -> when it was read (s): the legs last_fair answered for (scan_kalshi.stamp_read)
NO_NOVIG = set()   # (stat, line) of a prop with Novig not read and no last read to take: the exchanges' alone, for want of Novig
_FV = {"stamp": None, "legs": {}}


def last_fair(sport, who, starts=None):
    """A prop's (Over, Under, width, src) as the one-minute refresh last read it (leg_fv.json), for a pass that could not
    read Novig: where the read is under 20 minutes old (as long as a Bet may hold one). None where there is none, and the
    pass goes on off the exchanges' books as before, so no build is left without its slips. Why (12-28, Max: "Fix all"): with
    Novig unread a leg at 28.9% came back 39.4% off seven Kalshi contracts. Only where Novig's read of the stat failed
    (novig.UNREAD): a line Novig does not list is the exchanges' alone, as ever."""
    why = novig.unread(LEAGUE_OF.get(sport), who[1]) if who and sport in LEAGUE_OF else None
    if not why:
        return None
    path = os.path.join(novig.live_dir(), "leg_fv.json")
    try:
        st = os.stat(path)
        if _FV["stamp"] != (path, st.st_mtime_ns, st.st_size):
            with open(path) as f:
                j = json.load(f)
            by = {}
            for k, v in (j.get("legs") or {}).items():
                p = k.split("|")
                if len(p) == 5 and isinstance(v, dict) and v.get("over") is not None:
                    by[(p[0], novig.norm(p[1]), p[2], float(p[3]), p[4])] = (v, (j.get("read") or {}).get(k) or j.get("at") or 0,
                                                                            (j.get("src") or {}).get(k), (j.get("books") or {}).get(k) or {})
            _FV.update(stamp=(path, st.st_mtime_ns, st.st_size), legs=by)
        if not starts:   # (the game not known: one player's line in two games is two legs)
            return None
        day = time.strftime("%Y-%m-%d", time.gmtime(float(starts) / 1000 - 5 * 3600))   # (legFair.js gameDay)
        v, at, src, books = _FV["legs"][(sport, novig.norm(who[0]), who[1], float(who[2]), day)]
        if time.time() - at > 20 * 60:
            return None
        names = str(src or "").split("+")
        width = max([b[1] - b[0] for b in books.values() if b[5] is not None] or [0.0])
        fu = v["under"] if v.get("under") is not None else 1 - v["over"]
        LAST["names"] = [x for x in names if x in book_util.LINE_BOOKS]
        for p in (v["over"], fu):
            HELD_FAIR[(who[1], float(who[2]), round(p, 6))] = at
        return v["over"], fu, width, names[0] if len(names) == 1 else "both"
    except (OSError, ValueError, KeyError, TypeError, IndexError, AttributeError):
        return None


def books_of(src=None, names=None):
    """The books a prop's fair came from, for the page's logos (L["fvb"]; server.js nvLegBooks): names given, else the
    books two_books counted on the line it priced last (LAST), else src where it names one book. [] where none is known.
    Until 12-12 only the Novig boards' props carried it: a Kalshi, Polymarket or ProphetX leg two books priced ("both")
    showed no logo until the one-minute refresh had read it (Max, 12-12: "Can you check for other bugs like this")."""
    got = names if names is not None else LAST.get("names")
    if got:
        return sorted(x for x in got if x in book_util.LINE_BOOKS)
    return [src] if src in book_util.LINE_BOOKS else []


def put_books(L, src=None, names=None):
    """L["fvb"] = books_of(...), or taken off where none is known (an old list is not the leg's books now)."""
    b = books_of(src, names)
    if b:
        L["fvb"] = b
    else:
        L.pop("fvb", None)
    return L


def kalshi_blend(nm, rows, max_spread, nhl=False, nfl=False):
    """Novig's ladder rows for one NBA player (nhl: an NHL skater; nfl: an NFL player), each line Kalshi
    also lists re-priced by two_books. A row that changes carries "kal" (Kalshi's ticker,
    for the refresh) and "src". Kalshi unreachable: the rows stay Novig's.
    NFL since 12-5 (Max: "We should be pretty tight on how we are calcing FV of individual legs"): the
    Kalshi NFL board priced a leg off Novig's book and Kalshi's (builds.pick_leg), the Novig NFL
    board off Novig's alone, so the same leg read two fair values. Both are two_books now."""
    at = "nhl" if nhl else "nfl" if nfl else "props"
    if KALSHI.get(at) is None:
        try:
            import scan_kalshi
            KALSHI[at] = scan_kalshi.kalshi_props(series=scan_kalshi.NHL_SERIES if nhl else scan_kalshi.NFL_SERIES if nfl else KALSHI["series"] or scan_kalshi.SERIES)
            if nhl:   # both books' names through NHL_ALIAS, as the Kalshi NHL board reads Kalshi's
                KALSHI[at] = {NHL_ALIAS.get(k, k): v for k, v in KALSHI[at].items()}
        except (SystemExit, Exception) as e:  # noqa: BLE001
            print(f"Kalshi's books were not read ({e}): fair values are off Novig's alone", file=sys.stderr)
            KALSHI[at] = {}
    key = novig.norm(nm)
    who = KALSHI[at].get(NHL_ALIAS.get(key, key) if nhl else key)
    # Kalshi's markets are on his soonest game there, Novig's rows on his soonest here (or the one picked): one game's
    # books only (12-22; until then this week's Kalshi line was averaged with Novig's for next week)
    nvs = next((r["starts"] for v in rows.values() for r in v if r.get("starts")), None)
    if who and not live_books.same_start(who.get("starts"), nvs):
        who = None
    sport = "nhl" if nhl else "nfl" if nfl else "nba"
    for stat, rs in rows.items():
        ks = {k["line"]: k for k in (who or {}).get("stats", {}).get(stat, [])}
        for r in rs:
            k = ks.get(r["line"])
            if r.get("spread") is None or not 0 < r["bid"] < r["ask"] < 1:
                continue
            # Polymarket's book too, off its live feed where it is up (two_books: Novig, Kalshi, Polymarket; Max,
            # 12-5). A line Kalshi doesn't list is priced again only where the feed has Polymarket's book on it:
            # with no feed the row stays Novig's, as before.
            more = feed_books(sport, r.get("who") or (nm, stat, r["line"]), skip="kalshi", starts=r.get("starts"))
            if not k and not more:
                continue
            b = two_books(r, k["bid"] if k else None, k["ask"] if k else None, max_spread, ksize=k.get("size") if k else None,
                          kname="kalshi", sport=sport, more=more)
            # Taken whatever two_books calls its source: a deep Kalshi book with under a fifth of the weight is
            # still in the average ("novig"), and the Kalshi, Polymarket and ProphetX boards price the leg at
            # that average; this board used to keep Novig's alone there (12-5: "I want everything to be the
            # same"). Kalshi's ticker is kept on every line Kalshi lists, so the refresh reads both books again.
            if b:
                r.update(fo=b[0], fu=b[1], spread=b[2], src=b[3])
                r["fvb"] = list(LAST.get("names") or ([b[3]] if b[3] in book_util.LINE_BOOKS else []))   # the books counted, for the page (leg)
                if k:
                    r["kal"] = k["ticker"]


def leg(stat, row, side):
    p = row["fo"] if side > 0 else row["fu"]
    return {"stat": stat, "side": "over" if side > 0 else "under", "line": row["line"], "p": p,
            "fair": sgp.american(p), "width": row["spread"], "id": row["ids"]["over" if side > 0 else "under"],
            # the books its fair value came from, for the page (server.js nvLegBooks): the blend's (kalshi_blend), else
            # Novig's own book, the row being Novig's. The minute's refresh names them where it prices the leg; a leg on
            # a book wider than it reads (the second threes milestone, up to --alt-spread) it leaves, and this is shown
            # (12-10: Isaiah Joe 3PM o2.5 showed fair -176 with no logo; Max, "Where is the 3s FV from")
            "fvb": list(row.get("fvb") or ["novig"]),
            **({"kal": row["kal"]} if row.get("kal") else {})}


def leg_text(L):
    """'13+ PTS' for Over 12.5 (Novig's "13+ Points · Yes"), 'U26.5 PTS' for an Under."""
    if L["stat"] == "dd":   # Novig's own market, a yes or no
        return "Double-double" if L["side"] == "over" else "No double-double"
    if L["side"] == "over":
        return f"{math.floor(L['line']) + 1}+ {LABEL[L['stat']]}"
    return f"U{L['line']:g} {LABEL[L['stat']]}"


def nfl_candidates(markets, by, a):
    """NFL: Over + Over, and Under + Under, at main lines on each pair with r
    at least --min-r, most lift over independent legs first. Same shapes as
    candidates()."""
    import builds
    key = {novig.norm(n): n for n in by}
    cur = max((s for p in by.values() for s in p.get("by_season") or {}), default=None)
    out, ctx = [], {}
    for nm in sorted({novig.player_name(m) for m in markets}):
        p = by.get(key.get(novig.norm(nm), ""))
        if not p:
            continue
        _, rows = novig.ladder(markets, nm)
        kalshi_blend(nm, rows, a.max_spread, nfl=True)   # Kalshi's book on the same lines, as the Kalshi NFL board's legs
        p = with_carries(p, rows, cur)   # a back's r with his TD goes by today's targets and carries (nfl_r), as on every book
        # Anytime TD is the 0.5 line only: 2+ TDs is a longshot the r wasn't fit for.
        main = {s: main_line(v) for s in NFL_STATS
                for v in [[r for r in rows.get(s, []) if usable(r, a.max_spread) and (s != "td" or r["line"] == 0.5)]] if v}
        starts = min((r["starts"] for v in rows.values() for r in v), default=None)
        ctx[p["athlete_id"]] = (p, main, starts)
        # his pairs: the one builder every book runs (builds.nfl_pairs), on his main lines
        out += builds.nfl_pairs(p, {s: main[s]["line"] for s in main}, lambda s, side, main=main: leg(s, main[s], side), a,
                                lambda la, lb, r, p=p, starts=starts: _nfl_row(p, starts, la, lb, r, None, 2, leg_text(la), leg_text(lb)))
    out.sort(key=lambda c: -c["j"] / (c["legs"][0]["p"] * c["legs"][1]["p"]))
    return (out[:a.max] if a.max else out), ctx


STACK_DATA = os.path.join(HERE, "..", "..", "..", "public", "data", "nfl_stack_correlations.json")
STACK_PROPS = ("pyds", "ptd", "cmp", "att", "yds", "rec", "td", "ryds", "car", "rry")
# QB stat + teammate's stat asked by default; --scope all adds the weaker one.
# (Passing yards + his receptions, r 0.26 to 0.39, is asked by every book since 12-22, Max: "Yes"; --scope all alone until then,
# which no pass runs.)
STACK_PAIRS = (("pyds", "yds"), ("ptd", "td"), ("cmp", "rec"), ("pyds", "td"), ("pyds", "rec"))
STACK_MORE = (("ptd", "yds"),)
# Asked with a wide receiver from rules.py's stack_low_r where the board has one under min_r (Novig's, 0.15; 12-22).
STACK_LOW = (("pyds", "td"), ("ptd", "yds"))
# QB stat + his back's stat that go against each other (r by the back's
# carries): asked Over + Under and Under + Over.
STACK_AGAINST = (("att", "car"), ("pyds", "ryds"))
# One QB's stat with the other team's QB's (Max, 12-7: "qb TDs vs other team pass tempts"): passing TDs 2+ with the
# other QB's attempts goes at 0.16 (nflverse, 4,348 QB-games; his passing yards with them about 0). Asked Over + Over
# and Under + Under, from VERSUS_MIN_R, under the boards' usual floor, as the interceptions are.
STACK_VERSUS = (("ptd", "att"), ("pyds", "att"))
VERSUS_MIN_R = rules.get(None, "nfl", "versus_r")   # 0.10


def versus_r(S, qs, os_, at=None):
    """The r of one QB's `qs` with the other team's QB's `os_` (nfl_stack_correlations.json, `versus`), at his
    passing-TD line where it is one. None where the data file has none."""
    return role_r(S.get("versus") or [], None, at=at, qb=qs, opp=os_)
# Game lines a prop is asked with, and Novig's market type for each. "win" is
# the moneyline; the h1 ones are the first half's total, spread and moneyline.
LINE_TYPES = {"over": "TOTAL", "cover": "SPREAD", "win": "MONEY", "tt": "TEAM_TOTAL",
              "h1over": "TOTAL_1H", "h1cover": "SPREAD_1H", "h1win": "MONEY_1H"}


def role_r(table, vol, at=None, **match):
    """The role's r from nfl_stack_correlations.json: the row matching
    `match` whose volume bucket holds `vol` (targets or carries a game).
    Passing TDs are fitted at 1+, 2+ and 3+ (rows with `at` 0.5, 1.5 and
    2.5): `at` is the passing-TD leg's own line, and the row fitted nearest
    it is used (2+ when no line is given). At 3+ the r with a receiver's TD
    is lower than at 2+ and the r with the team total higher."""
    rows = [e for e in table if all(e.get(k) == v for k, v in match.items())]
    if not rows:
        return None
    want = 1.5 if at is None else at
    near = min(abs(e.get("at", want) - want) for e in rows)
    rows = sorted((e for e in rows if abs(e.get("at", want) - want) == near), key=lambda e: e["min"])
    if rows[0]["by"] is None:
        return rows[0]["r"]
    if vol is None or vol < rows[0]["min"]:
        return None
    # Between the middles of two volume buckets the r is read off the straight
    # line through them, not the bucket's own: a receiver at 5.25 targets is
    # nearer the 3-5 bucket (PTD·TD 0.473) than the 5-7 one's middle (0.518).
    # The open top bucket's middle is taken half the bucket below's width up.
    mids = [(e["min"] + e["max"]) / 2 if e["max"] is not None else
            e["min"] + ((e["min"] - rows[i - 1]["min"]) / 2 if i else 0.0) for i, e in enumerate(rows)]
    return price.interp(list(zip(mids, (e["r"] for e in rows))), vol)


# Touchdowns a carry and a target are worth to a receiver (nflverse 2017-2026,
# WR 0.0385 / 0.0486, TE 0.0781 / 0.0547), and the share of a typical
# receiver's touchdowns that are rushing (3%: the role r's already carry it).
TD_PER = {"WR": (0.0385, 0.0486), "TE": (0.0781, 0.0547)}
RUSH_TYPICAL = 0.03


def ladder_median(v, sd, spread=0.08):
    """Where the fair Over crosses 50% on one stat's ladder (rows with line and
    fo), or None with no tight book. Between two lines it is read off the
    straight line through them; with one line it is moved off by a normal
    with an sd of sd(line)."""
    v = sorted((r for r in v or [] if r.get("fo") is not None and r.get("spread") is not None
                and r["spread"] <= spread + 1e-9), key=lambda r: r["line"])
    if not v:
        return None
    for a, b in zip(v, v[1:]):
        if a["fo"] >= 0.5 >= b["fo"] and a["fo"] > b["fo"]:
            return a["line"] + (a["fo"] - 0.5) / (a["fo"] - b["fo"]) * (b["line"] - a["line"])
    m = main_line(v)
    q = min(max(m["fo"], 0.02), 0.98)
    return max(0.0, m["line"] + sd(m["line"]) * sgp.nppf(q))


LEAGUE_YPC = 4.3   # a back's rushing yards a carry, for one with too few carries of his own


def ypc(p, cur=None):
    """His rushing yards a carry: this season's with 3+ games and 3+ carries a
    game, else over the data's seasons, else the league's; held to 3 to 6."""
    for s in ((p.get("by_season") or {}).get(cur) or {}, p):
        # a season's "games" is a count; the player's own is his game list, with the count in n_games
        n = s.get("n_games", s.get("games", 3))
        if (len(n) if isinstance(n, list) else n or 0) >= 3 and (s.get("car_mean") or 0) >= 3 and s.get("ryds_mean"):
            return min(max(s["ryds_mean"] / s["car_mean"], 3.0), 6.0)
    return LEAGUE_YPC


def carries_today(rows, p=None, cur=None):
    """The carries his ladders on Novig say he gets in this game, or None.
    Max, 12-7: a back who lost his job kept the r of a lead back off this
    season's 13.9 carries a game ("Can't you use his FV of his attempts this
    game", then "What about his yards instead of attempts? You can easily see
    he's backup by his yard line this week"). His rushing-attempts ladder
    first (sd 1.5 + 0.3 x the line with one line); with no tight book on it,
    his rushing-yards ladder (sd 5 + 0.5 x the line) over his yards a carry."""
    c = ladder_median((rows or {}).get("car"), lambda x: 1.5 + 0.3 * x)
    if c is not None:
        return c, "car"
    y = ladder_median((rows or {}).get("ryds"), lambda x: 5 + 0.5 * x)
    if y is not None:
        return y / ypc(p or {}, cur), "ryds"
    return None


CATCH, YPT = 0.77, 5.9   # a back's catches and receiving yards a target (nflverse 2017-2026)


def targets_today(rows):
    """The targets a back's ladders say he gets in this game, or None: his receptions line over a back's catch rate,
    or with no tight book on it his receiving-yards line over a back's yards a target (as carries_today)."""
    c = ladder_median((rows or {}).get("rec"), lambda x: 1 + 0.2 * x)
    if c is not None:
        return c / CATCH
    y = ladder_median((rows or {}).get("yds"), lambda x: 6 + 0.6 * x)
    return None if y is None else y / YPT


def with_carries(p, rows, cur=None):
    """The player with today's carries (car_game, and car_from: "car" or "ryds")
    when his ladders have them: vol() reads them in place of his season's. A
    back's targets too (tgt_game), which only back_td_r reads."""
    t = targets_today(rows) if p.get("group") == "RB" else None
    if t is not None:
        p = dict(p, tgt_game=round(t, 2))
    c = carries_today(rows, p, cur)
    return p if c is None else dict(p, car_game=round(c[0], 2), car_from=c[1])


def rush_share(p, vol):
    """The share of a receiver's scoring that is on the ground beyond a
    typical receiver's, from his carries and targets a game (0 for one who is
    not handed the ball, or where the data has no carries for him)."""
    per = TD_PER.get(p.get("group"))
    car, tgt = vol(p, "car_mean"), vol(p, "tgt_mean")
    if not per or not car or not tgt:
        return 0.0
    s = car * per[0] / (car * per[0] + tgt * per[1])
    return max(0.0, (s - RUSH_TYPICAL) / (1 - RUSH_TYPICAL))


def rush_r(r, share, a=0.5, td=0.25):
    """A QB's passing leg with a receiver's anytime TD, for a receiver who
    also scores on the ground (Max, 11-22: Deebo Samuel isn't a traditional
    WR). The role r is a receiver's whose touchdowns are catches; a rushing
    touchdown is not a passing one, and a back's TD by carries has no r with
    his QB's passing TDs (0.00). So his TD is split into a receiving one, at
    r, and a rushing one, at none, and the r returned is the one that prices
    the two together (read at even money on the QB's leg and a 25% TD)."""
    if share < 0.02 or r is None:
        return r
    lam = -math.log(1 - td)
    rec, rush = 1 - math.exp(-(1 - share) * lam), 1 - math.exp(-share * lam)
    j = sgp.joint(r, a, rec)
    want = j + (a - j) * rush
    lo, hi = (0.0, r) if r > 0 else (r, 0.0)
    for _ in range(30):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if sgp.joint(mid, a, td) < want else (lo, mid)
    return (lo + hi) / 2


def stack_r(table, p, vol, qs, ts, at=None):
    """role_r for a QB's leg with his receiver's, by the receiver's targets;
    his TD's r comes down by how much of his scoring is on the ground."""
    r = role_r(table, vol(p, "tgt_mean"), at, qb=qs, stat=ts, pos=p["group"], by="tgt")
    return rush_r(r, rush_share(p, vol)) if ts == "td" else r


def ptd_at(stat, line):
    """`at` for role_r: the leg's line when it is passing TDs, else None."""
    return line if stat == "ptd" else None


def two_way(m):
    """A two-outcome game market as fair values for each side, or None when
    a side has no bid."""
    o = m["outcomes"]
    if len(o) != 2 or not all(x.get("bid") for x in o):
        return None
    b0, b1 = float(o[0]["bid"]["price"]), float(o[1]["bid"]["price"])
    if not 0 < b0 < 1 - b1 < 1:
        return None
    try:
        strike = float(m["strike"])
    except (KeyError, TypeError, ValueError):   # no line on the market: it is skipped, as one with no bid is
        return None
    try:   # what is bid on the thinner side, as a prop's row has it (novig.quote's qty); None: not known
        qty = min(float(o[0]["bid"]["qty"]), float(o[1]["bid"]["qty"]))
    except (KeyError, TypeError, ValueError):
        qty = None
    # One rule for every leg (Max, 12-14: "Every. FV. Should. Always. Use. Same. Rule."): where the live feed's book
    # channel gave the outcomes' levels, each side is walked to $1,000 (depth.py), as a prop's row is (novig.deep) and
    # as Kalshi's and Polymarket's books are. Until 12-14 a Novig game line, and every leg a refresh or My bets read
    # again here, was the top of Novig's book alone. The bids are Px: the 5c rule and "spread" stay on the top.
    w0, w1 = depth.walk(o[0].get("levels")), depth.walk(o[1].get("levels"))
    if w0 and w1:
        us = depth.book_usd(o[0].get("usd"), o[1].get("usd"))   # (the whole book's dollars: the play rating's, not priced off)
        b0, b1 = depth.Px(round(w0[0], 4), b0, us), depth.Px(round(w1[0], 4), b1, us)
        b0.alt, b1.alt = depth.alt_later(o[0].get("levels")), depth.alt_later(o[1].get("levels"))   # (the depth study's, worked out only for a leg it keeps; nothing priced off them)
        qty = round(min(w0[1], w1[1]), 2)
    # Novig's book alone, by the one rule for a game line (book_util.line_fair), with no width limit here: each
    # caller holds the book to its own (--max-spread), or prices the leg with other books beside it (nv_side)
    # An NBA alt total's rung weighed against its game's main line moved there (novig.curve_mark; Max, 12-15: "Curve
    # from the main line"), where nothing on the rung is deep: (side 0's, side 1's) curve book, else None
    cv = m.get("_curve")
    curve = tuple(book_util.curve_book(cv, strike, (k == 0) == bool(cv.get("over0", True))) for k in (0, 1)) if cv else (None, None)
    # A college line: the sportsbooks' no-vig price on each outcome as one more book, where no exchange book on it is
    # deep (book_fv.py, line_fair's "books"; Max, 12-17: "for far our games, like CFB, its a good help for FV, where
    # the liquidity might be low on PMs"). Only a college line a board's slip is on is in the file: None anywhere else.
    sb = tuple(book_fv.book(o[k].get("outcomeId")) for k in (0, 1))
    bids = {"bids": (b0, b1), "qty": qty}
    f0, f1, _, _ = line_fair([nv_side(bids, 0), curve[0]], 1.0, 0.0)
    fvb = (["novig"], ["novig"])
    if sb[0] or sb[1]:
        nm = ([], [])
        ps = [line_fair([nv_side(bids, k), curve[k], sb[k]], 1.0, 0.0, nm[k]) for k in (0, 1)]
        if ps[0] and ps[1]:
            f0, f1, fvb = ps[0][0], ps[1][0], (sorted(nm[0]), sorted(nm[1]))
    out = {"desc": m["description"], "strike": strike, "p": (f0, f1), "spread": 1 - depth.top(b1) - depth.top(b0),
           "ids": (o[0]["outcomeId"], o[1]["outcomeId"]), "names": (o[0]["name"], o[1]["name"]),
           "volume": m["volume"], "bids": (b0, b1), "qty": qty, "fvb": fvb, "curve": curve, "sb": sb,
           "sz": (qty, qty)}   # each side's size as the books that priced it have it (books_size): a rung moved off it weighs by this
    fd = m.get("_feed")
    if fd:
        # Kalshi's and Polymarket's books on the line off their live feeds (feed_blend), weighed with Novig's by the
        # same rule; "ex": the market each side was read off, for the leg (ex_leg)
        nm = ([], [])
        # Novig's book counts inside the board's --max-spread, as on a prop (two_books) and on the minute's refresh
        # (leg_refresh.price_line). Until 12-14 it counted here at any width, so a wide Novig book pulled a line the
        # exchanges were tight on, on the pass and not a minute later.
        ps = [line_fair([nv_side(out, i)] + fd[i][0] + [curve[i], sb[i]], NV_LINE["max"], KALSHI["spread"], nm[i]) for i in (0, 1)]
        out["p"] = tuple(f[0] if f else q for f, q in zip(ps, out["p"]))
        out["fvb"] = tuple(sorted(n) if f and n else ["novig"] for f, n in zip(ps, nm))   # the books each side counted, for the page's logos
        out["w"] = tuple(f[2] if f else out["spread"] for f in ps)   # each side's width as the books priced it (a tight exchange's where it carried the weight)
        out["sz"] = tuple(books_size([nv_side(out, i)] + fd[i][0], nm[i]) if ps[i] else qty for i in (0, 1))
        out["ex"] = (fd[0][1], fd[1][1])
        # "spread": the line's width as the books that priced it have it, the wider side's, on every board (Max, 12-14:
        # "It shouldn't just use 'if Novig is tight'", "Making everything consistent"): a line Kalshi or Polymarket is
        # tight on where Novig is wide is a leg on Novig's boards too. Novig's own width is kept as "nv_spread".
        out["nv_spread"] = out["spread"]
        out["spread"] = max(out["w"])
    return out


NV_LINE = {"max": novig.MAX_SPREAD}   # how wide Novig's book may be to count beside the exchanges' on a game line: the pass's --max-spread (feed_blend, college_feed)


FEED_KINDS = {"SPREAD": "cover", "TOTAL": "over", "TEAM_TOTAL": "tt", "MONEY": "win", "SPREAD_1H": "h1cover", "TOTAL_1H": "h1over",
              "TEAM_TOTAL_1H": "h1tt"}   # (a team's first-half points: the NBA Team board's, 12-17)


def feed_blend(items, league, a, code=None):
    """Novig's game-line markets (a catalog read's items) given the other exchanges' books on each line, off their
    live feeds: two_way then prices each side off Novig's, Kalshi's and Polymarket's books by the one rule (Max,
    12-9: "All FVs should be the same way. Use the websockets live feed and a blend based on liquidity"). Until then
    a game line on Novig's NFL and NHL boards was Novig's book alone. An exchange counts only while its feed is live
    and fresh and it lists the line itself (game_lines.feed_lines); with none, nothing is changed. code: Novig's
    team code as the exchanges' rows have it (NHL: NHL_TEAM). A game's teams are its moneyline's two names."""
    NV_LINE["max"] = getattr(a, "max_spread", None) or novig.MAX_SPREAD
    try:
        import game_lines
        for b in game_lines.PRICED:   # a feed still starting (just after a redeploy) is waited for, as college_feed does
            live_books.wait_live(b)
        more = game_lines.feed_lines(league, getattr(a, "before", None))
    except (Exception, SystemExit) as e:  # noqa: BLE001  a feed that can't be read adds no book
        print(f"the exchanges' {league} game lines were not read off their feeds ({type(e).__name__}: {e})", file=sys.stderr)
        return
    if not more.books:
        return
    code = code or (lambda n: n)
    by = {}
    for m in items:
        if m.get("marketType") in FEED_KINDS and len(m.get("outcomes") or []) == 2:
            by.setdefault(m["eventId"], []).append(m)
    for ms in by.values():
        sub = {o.get("subjectId"): code(str(o.get("name") or "?").split()[0]) for m in ms if m["marketType"] == "MONEY" for o in m["outcomes"]}
        if len(sub) != 2 or len(set(sub.values())) != 2:
            continue
        teams = set(sub.values())
        for m in ms:
            kind, got = FEED_KINDS[m["marketType"]], []
            for i, x in enumerate(m["outcomes"]):
                cs = feed_cands(kind, m, x, i, sub, teams, code)
                got.append(more.leg(teams, m.get("startsTs"), cs) if cs else ([], {}))
            if got[0][0] or got[1][0]:
                m["_feed"] = got


def feed_cands(kind, m, x, i, sub, teams, code):
    """[(the exchanges' (kind, team, line), whether Novig's outcome x is its Yes)] for outcome i of market m
    (game_lines.cands' shape). A spread is listed by the team laying points ("DAL +8.5" is "SAS -8.5"'s No); a
    moneyline is tried both ways round. [] where the outcome can't be read."""
    w = str(x.get("name") or "").split()
    if kind.endswith("cover") or kind == "win":
        tm = code(w[0]) if w else None
        if tm not in teams:
            return []
        other = next(t for t in teams if t != tm)
        if kind == "win":
            return [((kind, tm, 0.0), True), ((kind, other, 0.0), False)]
        try:
            pts = float(w[1])
        except (IndexError, ValueError):
            return []
        return [((kind, tm, -pts), True)] if pts < 0 else [((kind, other, pts), False)] if pts > 0 else []
    try:
        strike = float(m["strike"])
    except (KeyError, TypeError, ValueError):
        return []
    over = w[0].lower() == "over" if w and w[0].lower() in ("over", "under") else i == 0
    if kind in ("tt", "h1tt"):
        tm = sub.get(m["outcomes"][0].get("subjectId"))
        return [((kind, tm, strike), over)] if tm else []
    return [((kind, None, strike), over)]


def ex_leg(L, t, i):
    """A game-line leg L, made from side i of two_way's t, given the other exchanges' markets it was priced off
    ("ex": {book: {"id", "yes"}}; none: L as it is). The refresh and ↻ read those books again (ex_books)."""
    if t and t.get("ex") and t["ex"][i]:
        L["ex"] = t["ex"][i]
    if t and t.get("fvb") and not L.get("fvb"):
        L["fvb"] = list(t["fvb"][i])   # the books the side's fair came from, for the page's logos (12-12)
    return L


def ex_p(L, t, i, names=None, width=None):
    """The fair value of side i of two_way's t for leg L now: Novig's book weighed with the exchanges' it was priced
    with on the pass (L["ex"], off their feeds), by the one rule. Novig's alone (t's own) where no feed has one.
    names, a list, is given the books counted (["novig"] where it is Novig's alone)."""
    xb = ex_books(L) if L.get("ex") else []
    got = []
    f = line_fair([nv_side(t, i)] + xb + [(t.get("sb") or (None, None))[i]], NV_LINE["max"], KALSHI["spread"], got) if xb else None
    if names is not None:
        names[:] = sorted(got) if f and got else list(t["fvb"][i]) if "books" in ((t.get("fvb") or ((), ()))[i]) else ["novig"]
    if width is not None:
        width[:] = [f[2] if f else t["spread"]]   # the leg's width as those books have it (refair)
    return f[0] if f else t["p"][i]


# Novig's market type -> the college boards' kind. Every line the exchanges list too (Max, 12-9, with Kalshi's Utah
# St. vs BYU page: "looks like Kalshi has other lines. Let's add those"): the team totals and the first half as well
# as the winner, spread and total.
COLLEGE_MAIN = {"MONEY": "ml", "SPREAD": "cover", "TOTAL": "tot", "TEAM_TOTAL": "tt", "SPREAD_1H": "h1cover", "TOTAL_1H": "h1tot",
                "TEAM_TOTAL_1H": "h1tt"}   # a team's first-half points (12-17), where Novig lists one


def college_feed(a, sport="cbb"):
    """feed(name, ms): one Novig college basketball (sport "cfb": football) game's lines (the winner, the spread, the
    total, the team totals, the first half's spread and total) given
    Kalshi's and Polymarket's books on each, off their live feeds, so two_way prices them off all three by the one
    rule (Max, 12-9: "For CBB main lines, use the other 3"; "Fix cfb too"). Until then every college leg was Novig's book alone.
    An exchange counts only while its feed is live and fresh; its games are matched to Novig's by day and both
    teams (builds.college_match, as the exchanges' own college boards match them). None with no feed: nothing
    changes. A line an exchange does not list, or has no tight book on, is Novig's alone."""
    NV_LINE["max"] = getattr(a, "max_spread", None) or novig.MAX_SPREAD
    try:
        import builds
        import game_lines
        aa, books = types.SimpleNamespace(before=getattr(a, "before", None)), {}
        for b in game_lines.PRICED:
            # (a feed still starting, as just after a redeploy, is waited for: live_books.wait_live)
            if live_books.wait_live(b) is None:
                continue
            if b == "kalshi":
                import scan_kalshi as K
                series = K.CBB_SERIES if sport == "cbb" else K.CFB_SERIES
                books[b] = K.cfb_games(aa, series)
            elif b == "prophetx":
                try:   # (on its own: ProphetX not read leaves the other two)
                    import scan_prophetx as X
                    books[b] = X.px_cbb_games(aa) if sport == "cbb" else X.px_cfb_games(aa)
                except (Exception, SystemExit) as e:  # noqa: BLE001
                    print(f"ProphetX's {sport} lines were not read ({type(e).__name__}: {e})", file=sys.stderr)
            else:
                import scan_polymarket as P
                books[b] = P.cfb_rows(aa, sport)
    except (Exception, SystemExit) as e:  # noqa: BLE001  an exchange that can't be read adds no book
        print(f"the exchanges' {sport} lines were not read off their feeds ({type(e).__name__}: {e})", file=sys.stderr)
        return None
    if not books:
        return None

    def feed(name, ms):
        feed.lines = {}   # the exchanges' own books on every line of theirs in this game (college_lines)
        # names: each Novig team's name as the exchange writes it ({"ALB": "Albany"}), Kalshi's first, for the game's
        # team_names where Novig lists no team total to read it off (Max, 12-12, "Siena @ ALB": "Why just ALB")
        names = {}
        for b, games in sorted(books.items(), key=lambda kv: kv[0] != "kalshi"):
            hit = builds.college_match(name, ms, games)
            if not hit:
                continue
            code, abbr = hit
            for t, bc in abbr.items():
                nm = str((games[code].get("teams") or {}).get(bc) or "").strip()
                if nm and nm != t and t not in names:
                    names[t] = nm
            mk = games[code]["mk"]
            college_lines(b, mk, abbr, feed.lines, game_lines)
            sub = {}   # Novig's subject id -> the team's short name (a team total names its team by it)
            for m in ms:
                if m["marketType"] in ("MONEY", "SPREAD"):
                    for x in m.get("outcomes") or []:
                        sub[x.get("subjectId")] = x["name"] if m["marketType"] == "MONEY" else x["name"].rpartition(" ")[0]
            for m in ms:
                o, kind = m.get("outcomes") or [], COLLEGE_MAIN.get(m["marketType"])
                if not kind or len(o) != 2:
                    continue
                for i, x in enumerate(o):
                    nm, cs = str(x.get("name") or ""), []
                    if kind == "ml" and nm in abbr:
                        other = next(v for t, v in abbr.items() if t != nm)
                        cs = [((kind, abbr[nm], 0.0), True), ((kind, other, 0.0), False)]
                    elif kind.endswith("cover"):
                        tm, _, ln = nm.rpartition(" ")
                        try:
                            ln = float(ln)
                        except ValueError:
                            continue
                        if tm in abbr and ln:
                            other = next(v for t, v in abbr.items() if t != tm)
                            cs = [((kind, abbr[tm], -ln), True)] if ln < 0 else [((kind, other, ln), False)]
                    else:   # a total, a team's total, the first half's total: the Over first
                        tm = abbr.get(sub.get(o[0].get("subjectId"))) if kind in ("tt", "h1tt") else None
                        try:
                            cs = [((kind, tm, float(m["strike"])), i == 0)] if kind not in ("tt", "h1tt") or tm else []
                        except (KeyError, TypeError, ValueError):
                            continue
                    for key, yes in cs:
                        r = mk.get(key)
                        got = game_lines.feed_book(b, r) if r else None
                        if got:
                            fd = m.setdefault("_feed", [([], {}), ([], {})])
                            fd[i][0].append((b,) + ((got[0], got[1]) if yes else line_no(got[0], got[1])) + (got[2],))
                            fd[i][1][b] = game_lines.feed_id(b, r, yes)
                            break
        return names
    feed.books = books   # each exchange's games, for the games Novig doesn't list (college_stubs)
    return feed


def college_stubs(games, sources):
    """{event id: markets}: a stand-in, in the shape of Novig's markets and with no bid on anything, for each college
    game a book lists and Novig doesn't, so the other books' boards build it off Kalshi's and Polymarket's own lines
    (college_own_legs) like any game (Max, 12-14: "Making everything consistent"). Until then the builder walked
    Novig's catalog, and a game not in it was on no board. games: Novig's, {event id: markets}. sources: books' games
    in cfb_games' shape, the board's own first; only a game with a start time ("starts": ProphetX's and Polymarket's
    carry one, Kalshi's ticker has the day alone) can stand in. The teams are named by that book's codes, away first
    as it lists them."""
    import builds
    named = []
    for ms in games.values():
        name = next((m["description"].rsplit(" t", 1)[0] for m in ms if m["marketType"] == "TOTAL" and " @ " in m["description"]), None)
        if name:
            named.append((name, ms))
    out = {}
    for src in sources:
        src = {c: g for c, g in (src or {}).items() if g.get("starts") and len(g.get("teams") or {}) == 2}
        if not src:
            continue
        taken = set()
        for name, ms in named + [(st["name"], st["ms"]) for st in out.values()]:
            try:
                hit = builds.college_match(name, ms, src)
            except Exception:  # noqa: BLE001
                hit = None
            if hit:
                taken.add(hit[0])
        for code, g in src.items():
            if code in taken:
                continue
            (c0, n0), (c1, n1) = g["teams"].items()
            eid, name = f"x:{code}", f"{c0} @ {c1}"
            side = lambda i, nm: {"outcomeId": f"{eid}:{i}", "name": nm, "subjectId": f"{eid}:s{i % 2}"}   # noqa: E731
            base = {"eventId": eid, "startsTs": g["starts"], "strike": 0, "volume": 0, "stub": True}
            ms = [dict(base, marketType="MONEY", description=name, outcomes=[side(0, c0), side(1, c1)]),
                  dict(base, marketType="TOTAL", description=f"{name} t0", outcomes=[dict(side(2, "Over"), subjectId=None), dict(side(3, "Under"), subjectId=None)])]
            ms += [dict(base, marketType="TEAM_TOTAL", description=f"{nm} 0 TEAM_TOTAL", outcomes=[side(4 + i, "Over"), side(4 + i, "Under")])
                   for i, nm in enumerate((n0, n1)) if nm]
            out[eid] = {"name": name, "ms": ms}
    return {eid: st["ms"] for eid, st in out.items()}


# The exchanges' kinds (cfb_games' mk) a college leg can be read off with no Novig market (college_lines)
COLLEGE_OWN = {"ml": ("ml", False), "cover": ("cover", False), "tot": ("tot", False), "tt": ("tt", False),
               "h1cover": ("cover", True), "h1tot": ("tot", True), "h1win": ("ml3", True), "h1tt": ("tt", True)}


def college_lines(b, mk, abbr, out, game_lines):
    """One exchange's own book on each line it lists in a college game, both sides, into out: {(stat, Novig's team,
    side, line in Novig's sign, half): {"books": [(book, bid, ask, size)], "ex": {book: {"id", "yes"}}}}, off its
    live feed. For the lines Novig doesn't list or has one side of (college_own_legs): Max, 12-14, "It shouldn't just
    use 'if Novig is tight'. We have a fair value list for this very reason". mk, abbr: the exchange's markets and
    {Novig's team: its code} (builds.college_match). "ml3" is the first half's winner where a tie loses."""
    inv = {bc: t for t, bc in abbr.items()}
    if len(inv) != 2:
        return
    for (kind, bc, ln), r in mk.items():
        if kind not in COLLEGE_OWN or (bc is not None and bc not in inv):
            continue
        stat, half = COLLEGE_OWN[kind]
        tm = inv.get(bc)
        other = next((t for t in abbr if t != tm), None)
        if stat in ("ml", "ml3"):
            sides = [((stat, tm, "over", 0.0, half), True)] + ([((stat, other, "over", 0.0, half), False)] if stat == "ml" else [])
        elif stat == "cover":   # "X wins by over ln": X -ln its Yes, the other team +ln its No
            if not ln:
                continue
            sides = [((stat, tm, "over", -float(ln), half), True), ((stat, other, "over", float(ln), half), False)]
        elif stat == "tot":
            sides = [((stat, None, "over", float(ln), half), True), ((stat, None, "under", float(ln), half), False)]
        else:
            sides = [((stat, tm, "over", float(ln), half), True), ((stat, tm, "under", float(ln), half), False)]
        try:
            got = game_lines.feed_book(b, r)
        except Exception:  # noqa: BLE001  no feed: that book adds nothing
            got = None
        if not got:
            continue
        for key, yes in sides:
            v = out.setdefault(key, {"books": [], "ex": {}})
            if b in v["ex"]:
                continue   # a moneyline is tried both ways round: the team's own market first come
            v["books"].append((b,) + ((got[0], got[1]) if yes else line_no(got[0], got[1])) + (got[2],))
            v["ex"][b] = game_lines.feed_id(b, r, yes)


def college_own_legs(eid, lines, legs, sizes=None):
    """Legs on the lines Kalshi or Polymarket lists and Novig doesn't (or has one side of), each priced off those
    exchanges' own books on the line by the one rule (line_fair), for the other books' college boards. Until 12-14 a
    leg was made only on a line with a two-sided Novig book (two_way), whatever the other books of the fair value
    list had on it (Max, 12-14: "We keep having errors like this"). A leg needs a book with size (book_util.THIN) on
    it: a thin exchange book alone has no Novig bid and ask to be held inside here. The leg carries "xonly" and "ex"
    (the markets it was read off, for the refresh: scan_kalshi.college_again), and no Novig outcome."""
    have = {(L["stat"], L["team"], L["side"], L["line"], L["half"]) for L in legs}
    out = []
    for key, v in (lines or {}).items():
        stat, team, side, line, half = key
        if key in have or (stat != "tot" and team is None):
            continue
        if not any(len(x) > 3 and x[3] is not None and x[3] >= book_util.THIN for x in v["books"]):
            continue
        nm = []
        f = line_fair(v["books"], 1.0, KALSHI["spread"], nm)
        if not f:
            continue
        h = "1H " if half else ""
        text = (f"{team} {h}ML" if stat == "ml" else f"{team} {h}winner" if stat == "ml3"
                else f"{h}{team} {'+' if line > 0 else ''}{line:g}" if stat == "cover"
                else f"{h}{'Over' if side == 'over' else 'Under'} {line:g}" if stat == "tot"
                else f"{team} {h}team total {'Over' if side == 'over' else 'Under'} {line:g}")
        L = {"id": f"x:{eid}:{stat}:{team}:{side}:{line:g}:{int(half)}", "line": line, "side": side, "half": half,
             "stat": "ml" if stat == "ml3" else stat, "team": team, "text": text, "p": f[0], "fair": sgp.american(f[0]),
             "width": f[2], "fvb": sorted(nm), "ex": dict(v["ex"]), "xonly": True}
        if stat == "ml3":
            L["tie_loses"] = True
        if sizes is not None:
            sizes[L["id"]] = books_size(v["books"], nm)   # for a rung moved off this line (curve_legs)
        out.append(L)
    return out


def books_size(books, names):
    """What is on the thinner side of the deepest of the books that priced a line: books as line_fair takes them
    ([(name, bid, ask, size)]), names the ones it counted. None where Novig counted and its size is not known (counted
    in full, as depth_fair counts it), or no counted book has one. A rung moved off the line along a curve is weighed
    by this (curve_blend's size, 12-19): a rung off a thin line is thin."""
    zs = []
    for b in books:
        if not b or b[0] not in (names or ()) or b[0] in ("curve", "books"):
            continue
        z = b[3] if len(b) > 3 else None
        if z is None and b[0] == "novig":
            return None
        if z is not None:
            zs.append(z)
    return max(zs) if zs else None


def ex_books(L):
    """[(book, bid, ask, size)] on the leg's own side, off the live feeds of the exchanges it was priced with on the
    pass (L["ex"]), for line_fair beside Novig's book. A feed that is not fresh gives no book."""
    out = []
    for b, e in (L.get("ex") or {}).items():
        try:
            got = live_books.book(b, e["id"])
        except Exception:  # noqa: BLE001
            got = None
        if got:
            out.append((b,) + ((got[0], got[1]) if e.get("yes", True) else line_no(got[0], got[1])) + (got[2],))
    return out


def line_width(t, a):
    """How wide a two_way game line is for a board's --max-spread: Novig's own book on Novig's boards; on another
    book's board (ProphetX's NHL game lines, 12-14) the widest side as the books that priced it have it
    (two_way's "w": a tight Kalshi or Polymarket book on a line Novig is wide on makes it a leg, as on the college
    boards). Max, 12-14: "It shouldn't just use 'if Novig is tight'. We have a fair value list for this very reason"."""
    return t["spread"]   # (two_way's: the books' width on every board since later on 12-14)


def nv_side(t, i):
    """Novig's book on outcome i of a two_way market as line_fair takes a book: ("novig", its bid, its ask, what is
    bid on its thinner side), the ask being 1 - the other side's bid. None without t."""
    # (the ask keeps the other side's top, turned round: the 5c rule reads the top of the book, depth.width)
    if not t:
        return None
    ask = depth.Px(1 - float(t["bids"][1 - i]), 1 - depth.top(t["bids"][1 - i]))
    ask.alt = depth.alt_inv(getattr(t["bids"][1 - i], "alt", None))   # (the depth study's)
    return ("novig", t["bids"][i], ask, t.get("qty"))


def nfl_slate(a, game):
    """This week's NFL board for the slips across markets: (the role
    correlations, {eventId: {"teams": (away, home), "lines": {market type:
    [two_way rows on tight books]}}}, {eventId: {team: [(player, his main
    lines by stat, start time)]}}, vol(player, "tgt_mean" | "car_mean"))."""
    d, S = json.load(open(NFL_DATA)), json.load(open(STACK_DATA))
    cur = str(max(d["seasons"]))
    vol = nfl_vol(d)   # (book_util.nfl_vol: the shared builders' too)
    by = {novig.norm(p["name"]): p for p in d["players"]}
    types = [novig.ALL_TYPES[s] for s in STACK_PROPS] + (list(LINE_TYPES.values()) if game else ["TOTAL"])
    items = novig.catalog({"league": "NFL", "eventStatus": "OPEN_PREGAME", "marketType": ",".join(types)})
    feed_blend(items, "nfl", a)
    props = [m for m in items if m["marketType"] in novig.STAT]
    events = {}
    for m in items:
        if m["marketType"] in novig.STAT:
            continue
        ev = events.setdefault(m["eventId"], {"teams": None, "lines": {}})
        if m["marketType"] == "TOTAL" and " @ " in m["description"]:
            ev["teams"] = tuple(m["description"].rsplit(" t", 1)[0].split(" @ "))
        t = two_way(m)
        if t and t["spread"] <= a.max_spread + 1e-9:
            ev["lines"].setdefault(m["marketType"], []).append(t)

    people = {}
    for nm in sorted({novig.player_name(m) for m in props}):
        p = by.get(novig.norm(nm))
        if not p:
            continue
        _, rows = novig.ladder(props, nm)
        kalshi_blend(nm, rows, a.max_spread, nfl=True)   # Kalshi's book on the same lines, as the Kalshi NFL board's legs
        p = with_carries(p, rows, cur)   # the r's by carries go by today's attempts or yards line, where Novig has one
        main = {s: main_line(v) for s in STACK_PROPS
                for v in [[r for r in rows.get(s, []) if usable(r, a.max_spread) and (s != "td" or r["line"] == 0.5)]] if v}
        eid = novig.event_of(props, nm)   # the game his ladder is read from (the sooner of two)
        teams = (events.get(eid) or {}).get("teams")
        if not main or not teams or p.get("team_abbr") not in teams:
            continue   # no tight book, or he has changed teams since the data was built
        starts = min(r["starts"] for v in rows.values() for r in v)
        if getattr(a, "events", None) and eid not in a.events:
            continue   # --events: not one of the games asked for
        people.setdefault(eid, {}).setdefault(p["team_abbr"], []).append((p, main, starts))
    return S, events, people, vol


def prop_leg(p, s, main, who="", side=1):
    L = leg(s, main[s], side)
    L["text"] = f"{who}{leg_text(L)}"
    if who and p:   # a QB's leg on his receiver's slip: his full name, so the minute refresh knows whose it is (legFair.legPlayer; 12-12)
        L["pl"] = p["name"]
    return L


SIDED = ("cover", "win", "h1cover", "h1win")   # lines whose r depends on who is favoured


BIG_FAV = 7.5   # a big favourite: favoured by this many points or more (nfl_stack_correlations.py BIG_FAV, its `bigfav` rows)


def nfl_side(by, fav=True):
    """'even', 'fav', 'bigfav' or 'dog' for a team `by` points from even (a
    spread's size) that is the favourite or not. A favourite of 7.5+ is priced
    off its own rows (Max, 12-17: "Can you add a new run for big favorites??").
    There is no big underdog: he asked for the favourites."""
    return "even" if by < 3.5 else "dog" if not fav else "bigfav" if by >= BIG_FAV else "fav"


def side_of(ev, team):
    """'dog', 'even', 'fav' or 'bigfav': his team against today's spread (3.5
    points either way; favoured by 7.5+ is bigfav), from Novig's main spread,
    else its moneyline (63.5% is about 3.5 points, 78% about 7.5). None when
    neither has a tight book."""
    ms = ev["lines"].get("SPREAD", [])
    if ms:
        m = min(ms, key=lambda m: (abs(m["p"][0] - 0.5) + m["spread"], -m["volume"]))
        for n in m["names"]:
            who, _, pts = n.partition(" ")
            try:
                if who == team:   # "TEN +10.5": he gets points, so favoured by -10.5
                    return nfl_side(abs(float(pts)), float(pts) < 0)
            except ValueError:
                pass
    for m in ev["lines"].get("MONEY", []):
        for n, q in zip(m["names"], m["p"]):
            if n.split()[0] == team:
                return "bigfav" if q >= 0.78 else "fav" if q >= 0.635 else "dog" if q <= 0.365 else "even"
    return None


def line_r(S, vol, p, s, line, side=None, at=None):
    """The role's r between his stat and a game line (`at`: a passing-TD
    leg's own line, see role_r). A back's rushing and
    his TD go by his carries, everything else by targets; a QB has one role.
    With the spread, the moneyline and their first-half versions the r is the
    one for his team's side of the spread (a QB's attempts go against his
    team covering at -0.44 as a favourite and -0.15 as an underdog; a
    favourite of 7.5+ has its own rows, `bigfav`)."""
    by_ = None if p["group"] == "QB" else "car" if p["group"] == "RB" and s in ("ryds", "car", "rry", "td") else "tgt"
    v = by_ and vol(p, by_ + "_mean")
    for sd in ((side, "fav") if side == "bigfav" else (side,)) if side and line in SIDED else ():   # no bigfav row (an older data file): fav's
        r = role_r(S["game"], v, at, line=line, stat=s, pos=p["group"], by=by_, side=sd)
        if r is not None:
            return r
    return role_r(S["game"], v, at, line=line, stat=s, pos=p["group"], by=by_, side=None)


def line_leg(ev, p, team, line, side):
    """The game-line leg nearest 50/50 on a tight book, or None. side > 0 is
    the Over, or his team (covering, winning, leading at the half); side < 0
    the Under, or the other team."""
    ms = ev["lines"].get(LINE_TYPES[line], [])
    if line == "tt":
        ms = [m for m in ms if m["desc"].startswith(p.get("team_name") or "?")]
    if not ms:
        return None
    m = min(ms, key=lambda m: (abs(m["p"][0] - 0.5) + m["spread"], -m["volume"]))
    half = " 1H" if line.startswith("h1") else ""
    if line in ("cover", "win", "h1cover", "h1win"):
        want = team if side > 0 else next(t for t in ev["teams"] if t != team)
        i = next((i for i, n in enumerate(m["names"]) if n.split()[0] == want), None)
        if i is None:
            return None
        text = m["names"][i] + half + (" moneyline" if line.endswith("win") else "")
    else:
        i = 0 if side > 0 else 1
        what = team + " team total" if line == "tt" else " @ ".join(ev["teams"]) + half
        text = f"{what} {'Over' if i == 0 else 'Under'} {m['strike']:g}"
    return ex_leg({"stat": line, "side": "over" if i == 0 else "under", "line": m["strike"], "p": m["p"][i],
                   "fair": sgp.american(m["p"][i]), "width": m["spread"], "id": m["ids"][i], "text": text}, m, i)


def _nfl_row(p, starts, la, lb, r, kind, tier, ta=None, tb=None):
    """One two-leg row of the Novig NFL board (ta, tb: the legs' words where they carry no "text")."""
    j = sgp.joint(r, la["p"], lb["p"])
    c = {"key": f"{la['id']},{lb['id']}", "tier": tier, "player": p["name"], "id": p["athlete_id"],
         "team": p.get("team_abbr") or "", "starts": starts, "legs": [la, lb]}
    if kind:
        c["kind"] = kind
    c.update({"label": f"{la['text'] if ta is None else ta} · {lb['text'] if tb is None else tb}", "r": r, "j": j, "forced": False,
              "devig_r": sgp.devig_r(j, la["p"], lb["p"]), "rough": max(la["width"], lb["width"]) > novig.MAX_SPREAD + 1e-9})
    return c


def nflx_candidates(a, game):
    """NFL bets across two markets in one game, priced with league-wide role
    correlations (scripts/nfl_stack_correlations.py, nflverse):
      stacks (game=False)  a QB's passing Over + one of his own receivers' Over
      lines (game=True)    a player's prop Over + a game line on the side that
                           goes with it: the game total, his team's spread,
                           moneyline or team total, or the first half's total,
                           spread or moneyline (QB pass attempts Over goes
                           with the OTHER team covering or winning)
    Stacks: his --per highest-r combos. Lines: for each kind of line his
    highest-r prop, and his --per highest over the total, spread and team
    total whatever the prop.
    Unders (unless --no-unders), with the same allowance again: each stack
    Under + Under, a QB's pass attempts or passing yards against his back's
    carries or rushing yards as Over + Under both ways (STACK_AGAINST), and
    each prop's Under with the line's other side. The r is the Overs': the
    copula r that gives how often both Overs hit gives both Unders too."""
    import builds
    S, events, people, vol = nfl_slate(a, game)
    row = _nfl_row
    out = []
    for eid, sides in people.items():
        ev = events[eid]
        for team, ps in sides.items():
            if not game:
                qbs = [x for x in ps if x[0]["group"] == "QB"]
                if not qbs:
                    continue
                qb, qmain, qstart = max(qbs, key=lambda x: x[0].get("att_mean") or 0)
                who = qb["name"].split()[-1] + " "
                qhave = {s: qmain[s]["line"] for s in qmain}
                for p, main, starts in ps:
                    if p["group"] == "QB":
                        continue
                    # the one builder every book runs (builds.nfl_stacks); Novig's --scope all adds STACK_MORE
                    out += builds.nfl_stacks(qhave, lambda s, q, qb=qb, qmain=qmain, who=who: prop_leg(qb, s, qmain, who, q), p,
                                             {s: main[s]["line"] for s in main}, lambda s, q, p=p, main=main: prop_leg(p, s, main, side=q),
                                             S, vol, a, lambda la, lb, r, p=p, starts=starts: row(p, starts, la, lb, r, "stack", 7),
                                             more=a.scope == "all", low=rules.get("novig", "nfl", "stack_low_r"))
                # his passing with the other team's QB's (builds.nfl_versus)
                them = [x for t, xs in sides.items() if t != team for x in xs if x[0]["group"] == "QB"]
                if them:
                    oq, omain, _ = max(them, key=lambda x: x[0].get("att_mean") or 0)
                    owho = oq["name"].split()[-1] + " "
                    out += builds.nfl_versus(qhave, lambda s, q: prop_leg(qb, s, qmain, who, q), {s: omain[s]["line"] for s in omain},
                                             lambda s, q: prop_leg(oq, s, omain, owho, q), S, a,
                                             lambda la, lb, r: row(qb, qstart, la, lb, r, "stack", 7))
                continue
            side = side_of(ev, team)
            for p, main, starts in ps:   # his props with the game's lines (builds.nfl_prop_lines)
                out += builds.nfl_prop_lines(p, {s: main[s]["line"] for s in main}, lambda s, q, p=p, main=main: prop_leg(p, s, main, side=q),
                                             lambda pl, line, way, ev=ev, team=team: line_leg(ev, pl, team, line, way), side, S, vol, a,
                                             lambda la, lb, r, line, p=p, starts=starts, ev=ev: nfl_void(row(p, starts, la, lb, r, line, 8), ev))
    out.sort(key=lambda c: -c["j"] / (c["legs"][0]["p"] * c["legs"][1]["p"]))
    return out[:a.max] if a.max else out


NFL_MATES = os.path.join(HERE, "..", "..", "..", "public", "data", "nfl_mate_correlations.json")
# what is asked of two teammates, by their kinds (R: a WR or TE, B: a back): (the first's stat, the second's)
NFL_MATE_STATS = {"RR": (("yds", "yds"), ("rec", "rec"), ("td", "td")), "BR": (("ryds", "yds"), ("td", "td")),
                  "BB": (("ryds", "ryds"), ("td", "td"))}


def nfl_mate_role(p, vol, edges):
    """'R3', 'B1', ... as scripts/nfl_mate_correlations.py names roles: a
    receiver by his targets a game, a back by his carries; None under the
    lowest edge or for a QB."""
    kind = "R" if p["group"] in ("WR", "TE") else "B" if p["group"] == "RB" else None
    v = kind and vol(p, "tgt_mean" if kind == "R" else "car_mean")
    if not v or v < edges[kind][0]:
        return None
    return kind + str(sum(v >= e for e in edges[kind]))


def nfl_mate_r(M, ra, rb, sa, sb):
    """(r, the fitted r) for two teammates' Overs: the cell's lower fit, with
    or without the games one of them was blanked, less one standard error.
    (None, None) for a pairing with no row."""
    for e in M["rows"]:
        if (e["a"], e["b"], e["sa"], e["sb"]) in ((ra, rb, sa, sb), (rb, ra, sb, sa)):
            return min(e["r"], e["r_filled"]) - max(e["se"], e["se_filled"]), e["r"]
    return None, None


def nfl_mate_candidates(a):
    """NFL teammates who are not a QB and his receiver, Over + Over at main
    lines: every two of a team's receivers with a role (by targets: R1 ...),
    their receiving yards, receptions and touchdowns; each back with a role (by
    carries) with each receiver, rushing yards and touchdown against his; every
    two backs' rushing yards and touchdowns. Until 12-8 the top three receivers
    by yards line, the lead back with the top two, the top two backs (at most 15
    slips a team); since, every pair the role r's cover (Max, 12-8: "as many
    slips as possible"): a pair of roles with no measured row has no slip.
    Ten seasons of nflverse say these legs are close to unrelated
    (scripts/nfl_mate_correlations.py: two receivers' yards -0.10 to +0.04,
    touchdowns -0.12 to +0.05, one back's yards with another's +0.03 to
    +0.20), league-wide by role, and each slip is priced at its
    role pair's r less one standard error. Novig's price sits on those
    numbers for most pairs and then charges -0.2 to -0.3 for some (11-28,
    347 quotes on 22 teams: Jefferson + Jennings yards -0.30, Mason + Jones
    rushing yards -0.23, Chase + Higgins touchdowns -0.24), which pays more
    than fair on Over + Over; the 14 slips at +3% or better all held on two
    more asks, 12 of them at the identical quote. One Over with the other's
    Under was never above fair (0 of 112) and is not asked. The r's are the
    same with the closing spread and team total taken out of each stat."""
    M = json.load(open(NFL_MATES))
    _, _, people, vol = nfl_slate(a, False)
    last = lambda p: p["name"].split(" ", 1)[-1]   # noqa: E731
    out = []
    for sides in people.values():
        for team, ps in sides.items():
            role = {p["athlete_id"]: nfl_mate_role(p, vol, M["roles"]["edges"]) for p, _, _ in ps}
            ps = [x for x in ps if role[x[0]["athlete_id"]]]
            recv = sorted((x for x in ps if role[x[0]["athlete_id"]][0] == "R" and "yds" in x[1]), key=lambda x: -x[1]["yds"]["line"])
            backs = sorted((x for x in ps if role[x[0]["athlete_id"]][0] == "B" and "ryds" in x[1]), key=lambda x: -x[1]["ryds"]["line"])
            pairs = list(itertools.combinations(recv, 2)) + [(b, x) for b in backs for x in recv] + list(itertools.combinations(backs, 2))
            for (pa, ma, starts), (pb, mb, _) in pairs:
                ra, rb = role[pa["athlete_id"]], role[pb["athlete_id"]]
                for sa, sb in NFL_MATE_STATS[ra[0] + rb[0]]:
                    r, fit = nfl_mate_r(M, ra, rb, sa, sb)
                    if r is None or sa not in ma or sb not in mb:
                        continue
                    la, lb = leg(sa, ma[sa], 1), leg(sb, mb[sb], 1)
                    la["text"], lb["text"] = f"{last(pa)} {leg_text(la)}", f"{last(pb)} {leg_text(lb)}"
                    j = sgp.joint(r, la["p"], lb["p"])
                    out.append({"key": f"{la['id']},{lb['id']}", "tier": 7, "player": f"{pa['name']} + {pb['name']}",
                                "id": f"{pa['athlete_id']}+{pb['athlete_id']}", "team": team, "starts": starts,
                                "legs": [la, lb], "kind": "mate", "label": f"{la['text']} · {lb['text']}",
                                "r": r, "fit_r": fit, "j": j, "forced": False, "devig_r": sgp.devig_r(j, la["p"], lb["p"]),
                                "rough": max(la["width"], lb["width"]) > novig.MAX_SPREAD + 1e-9})
    return out[:a.max] if a.max else out


def tri_safe(ps, rs):
    """Three legs' joint from their pairwise r's (legs a, b, c: r_ab, r_ac,
    r_bc). Role r's come from different samples, so three of them needn't be
    a possible set: shrink them together until they are. Never above the
    tightest pair's own joint."""
    rab, rac, rbc = rs
    while 1 + 2 * rab * rac * rbc - rab ** 2 - rac ** 2 - rbc ** 2 < 0.02:
        rab, rac, rbc = 0.97 * rab, 0.97 * rac, 0.97 * rbc
    j = price.tri_joint(ps, [[1, rab, rac], [rab, 1, rbc], [rac, rbc, 1]])
    return min(j, sgp.joint(rab, ps[0], ps[1]), sgp.joint(rac, ps[0], ps[2]), sgp.joint(rbc, ps[1], ps[2]))


NFL_LONG = os.path.join(HERE, "..", "..", "..", "public", "data", "nfl_longest_correlations.json")
NFL_LONG_ON = os.environ.get("NFL_LONGEST", "1") != "0"
LONG_TRI_FIX = 0.98   # his catches, yards and longest catch, all Over: 2% less often than the three pair r's say; all Under, as often


def nfl_long_r(rows, pos, catches, pair, over):
    """The r of two of a player's catches, receiving yards and longest catch (pair: "rec_yds", "rec_long", "yds_long";
    nfl_longest_correlations.json's rows): by the catches he is expected to have (catches_today) and by the average
    chance of the two Overs, read off the line between the measured points both ways. None under 2 catches, or for a position with no rows."""
    mine = [e for e in rows if e["pos"] == pos and e["pair"] == pair]
    lows = sorted({e["min"] for e in mine})
    if not lows or catches is None or catches < lows[0]:
        return None
    pts = []
    for n, lo in enumerate(lows):
        b = [e for e in mine if e["min"] == lo]
        hi = b[0]["max"]
        mid = (lo + hi) / 2 if hi is not None else lo + (lo - lows[n - 1]) / 2 if n else lo   # the open top bucket: as role_r's
        pts.append((mid, price.interp(sorted((e["over"], e["r"]) for e in b), over)))
    return price.interp(pts, catches)


CATCH_SPREAD = 1.2    # how a player's catches move from game to game: the variance over the mean (nflverse 2016-2026: 1.12 to 1.38)
YDS_MEDIAN = 0.9      # his middle game in receiving yards over his average one (0.8 to 0.95)


def catches_today(p, vol, rec=None, yds=None):
    """The catches a player is expected to have in this game (Max, 12-29: "should we use catches FV? Targets can move
    around based on injuries"): the average whose chance of going over his catches line is the leg's fair one. rec:
    (line, chance of the Over), or None. With no catches leg, his season's catches moved by his yards line (yds: the
    line) over his season's yards; None where he has neither."""
    if rec:
        line, over = rec
        k_ = int(math.floor(line))

        def chance(m):   # P(more than the line) of a negative binomial with mean m and variance CATCH_SPREAD x m
            q = 1 - 1 / CATCH_SPREAD
            n = m * (1 - q) / q
            t = s = (1 - q) ** n
            for i in range(1, k_ + 1):
                t *= (n + i - 1) / i * q
                s += t
            return 1 - s
        lo, hi = 0.01, 25.0
        for _ in range(40):
            mid = (lo + hi) / 2
            lo, hi = (mid, hi) if chance(mid) < over else (lo, mid)
        return (lo + hi) / 2
    c, y = vol(p, "rec_mean"), vol(p, "yds_mean")
    return c * yds / (YDS_MEDIAN * y) if c and y and yds is not None else None


def nfl_long_rows():
    """nfl_longest_correlations.json's rows; [] with no file or the build off (NFL_LONGEST=0): no such slips."""
    try:
        return json.load(open(NFL_LONG))["rows"] if NFL_LONG_ON else []
    except (OSError, ValueError, KeyError):
        return []


def nfl_long_candidates(a):
    """A player's longest reception (Novig's LONGEST_RECEPTION) with his receptions, with his receiving yards, and all
    three, each at its main line: builds.nfl_longs, the one builder every book runs. The longest catch's fair is every
    exchange's book on the line, as his other props' (Kalshi and Polymarket list it too, 12-29)."""
    import builds
    rows = nfl_long_rows()
    if not rows:
        return []
    d = json.load(open(NFL_DATA))
    vol, by = nfl_vol(d), {novig.norm(p["name"]): p for p in d["players"]}
    markets = novig.fetch("NFL", ("rec", "yds", "long"))
    out = []
    for nm in sorted({novig.player_name(m) for m in markets if m["marketType"] == novig.ALL_TYPES["long"]}):
        p = by.get(novig.norm(nm))
        if not p:
            continue
        _, lad = novig.ladder(markets, nm)
        kalshi_blend(nm, lad, a.max_spread, nfl=True)   # the other exchanges' books on the same lines, as on his other slips
        main = {s: main_line(v) for s in ("rec", "yds", "long") for v in [[r for r in lad.get(s, []) if usable(r, a.max_spread)]] if v}
        starts = min(r["starts"] for v in lad.values() for r in v)
        for kind, legs, rs, fix in builds.nfl_longs(p, {s: m["line"] for s, m in main.items()},
                                                    lambda s, side, p=p, main=main: prop_leg(p, s, main, side=side), rows, vol, a):
            if kind == "long":
                out.append(_nfl_row(p, starts, legs[0], legs[1], rs[0], "long", 2))
                continue
            out.append({"key": ",".join(x["id"] for x in legs), "tier": 9, "player": p["name"], "id": p["athlete_id"],
                        "team": p.get("team_abbr") or "", "starts": starts, "legs": legs, "kind": "long3",
                        "label": " · ".join(x["text"] for x in legs), "r": min(rs), "rs": [round(x, 3) for x in rs], "tri_fix": fix,
                        "j": tri_safe([x["p"] for x in legs], rs) * fix, "forced": False, "devig_r": None,
                        "rough": max(x["width"] for x in legs) > novig.MAX_SPREAD + 1e-9})
    out.sort(key=lambda c: -c["j"] / math.prod(x["p"] for x in c["legs"]))
    return out[:a.max] if a.max else out


def priceable(j):
    """A joint a fair value can be made of: a number strictly between 0 and 1
    (sgp.american divides by zero at either end, and a slip that sure or that
    impossible is a fault in its legs, not a bet)."""
    return isinstance(j, (int, float)) and 1e-6 < j < 1 - 1e-6


# An NBA player's three legs (points, rebounds, assists, threes) hit together a
# little less often than the three pair r's say: TRI_FIX (0.96, book_util.py, imported above; its comment has the
# measurement), the one number every board's three legs are cut by, so the same slip reads the same on every board.


# A QB prop + his receiver's prop + a game line hits less often than the
# three pair r's say: the pairs each reproduce their own history, the three
# together don't quite. Ten seasons, each game priced at the rates of that
# player-season's other games (11-15): 2+ pass TDs + WR TD + Over 1,699 hits
# against 1,802 modelled (0.94), with the team total 0.96, pass yards +
# receiving yards + Over 0.96, 3+ pass TDs 0.93, tight ends 0.96, pass yards
# + TD + Over 0.98. The slip's joint is scaled by this.
STACKLINE_FIX = 0.95


def nfl_tri_candidates(a):
    """NFL three-leg slips (part of the NFL pass; --kind tri alone), every leg at
    its main line and all three pulling the same way:
      own3       three of one player's props (receptions + yards + TD; a
                 QB's completions + passing yards + passing TDs)
      pairline   two of his props + a game line
      stackline  a QB's passing Over + his receiver's Over + a game line
      stack3     a QB's passing Over + two of one receiver's props, or two
                 of the QB's props + one of the receiver's
    The game line is any of LINE_TYPES, on the side that goes with both
    props (each at r 0.10 or better with it, one at --line-r). Pair r's: the
    player's own (nfl_correlations.json) for two of his props, the league-wide
    role r's (nfl_stack_correlations.json) across a QB and his receiver or
    with a game line. Each player leads every one, the most lift over unrelated
    legs first (until 12-8 his 3 best, at most two of one shape and one of each
    kind of game line). A slip
    where one leg decides another (1+ reception with his yards) is marked
    forced and priced as the other two legs (builds.nfl_three)."""
    import builds
    S, events, people, vol = nfl_slate(a, True)
    out, seen = [], set()
    for eid, sides in people.items():
        ev = events[eid]
        for team, ps in sides.items():
            qbs = [x for x in ps if x[0]["group"] == "QB"]
            qb, qmain, _ = max(qbs, key=lambda x: x[0].get("att_mean") or 0) if qbs else (None, {}, None)
            who = qb["name"].split()[-1] + " " if qb else ""
            for p, main, starts in ps:
                L = {s: prop_leg(p, s, main) for s in main}
                Q = {s: prop_leg(qb, s, qmain, who) for s in qmain} if qb and p is not qb else {}

                def row(shape, line, legs, rs, fix, j, forced, p=p, starts=starts, ev=ev):
                    c = {"key": ",".join(x["id"] for x in legs), "tier": 9, "player": p["name"], "id": p["athlete_id"],
                         "team": p.get("team_abbr") or "", "starts": starts, "legs": legs, "kind": shape, "line": line,
                         "label": " · ".join(x["text"] for x in legs), "r": min(rs), "rs": [round(r, 3) for r in rs],
                         "tri_fix": fix, "j": j, "forced": forced, "devig_r": None,   # tri_fix: what the joint was scaled by, for the refresh
                         "rough": max(x["width"] for x in legs) > novig.MAX_SPREAD + 1e-9}
                    if forced:   # a forced slip is the other two legs: it carries no pair r's and no cut (as the NBA's)
                        del c["rs"], c["tri_fix"]
                    return nfl_void(c, ev)   # a first-half moneyline in it: Novig's void on a tied half (12-15)
                # the one builder every book runs (builds.nfl_three)
                out += builds.nfl_three(BOOK.name, p, L, qb, Q, lambda pl, line, way, ev=ev, team=team: line_leg(ev, pl, team, line, way),
                                        side_of(ev, team), S, vol, a, seen, row)
    out.sort(key=lambda c: -c["j"] / (c["legs"][0]["p"] * c["legs"][1]["p"] * c["legs"][2]["p"]))
    return out[:a.max] if a.max else out


# (favourite's win probability up to, lift over unrelated legs) by goals leg:
# how much more often the whole slip hits than the product of its legs.
SOCCER_LIFT = {None: [(0.50, 1.33), (0.60, 1.29), (0.70, 1.26), (1.0, 1.25)],
               "1.5": [(0.50, 1.38), (0.60, 1.32), (0.70, 1.31), (1.0, 1.31)],
               "2.5": [(0.50, 1.61), (0.60, 1.51), (0.70, 1.40), (1.0, 1.42)]}
# The major leagues only (Max, 11-16): the top five, which the correlations
# were measured on, and the Champions League. MLS and Liga MX added 11-20
# (Max), priced on the top five's correlations: measured alone on 4,871 and
# 3,365 matches, the top five's fair value is within one standard error of
# each league's counted hit rate for every shape at 50-60% and 60-70%
# favourites, and under it more often than over ("by_league" in
# soccer_corner_correlations.json). Left out: Europa League, UEFA Nations
# League, FIFA World Cup, FIFA Club World Cup.
SOCCER_LEAGUES = ("EPL", "Serie A", "La Liga", "Bundesliga", "Ligue 1", "Champions League", "MLS", "Liga MX")


SOCCER_CORNERS = os.path.join(HERE, "..", "..", "..", "public", "data", "soccer_corner_correlations.json")
try:
    SOCCER_R = json.load(open(SOCCER_CORNERS))
except (OSError, ValueError):
    SOCCER_R = {}
SOCCER_SPREAD = rules.get(None, "soccer", "soccer_spread")   # 0.08: the widest three-way moneyline book read (rules.py)
SOCCER_DOG_MIN = rules.get(None, "soccer", "soccer_dog_min")   # 0.26: the mirror slip is asked in close games only (Max, 11-20: no big underdogs): the underdog is at least this to win, about +285 (rules.py)


def soccer_candidates(a):
    """Favourite ML + goals Over + favourite corners Under + underdog corners
    Over, per match, against the unrelated-legs price. Every leg's fair value
    is Pinnacle's no-vig price on that line (pinnacle.py), never Novig's own
    book (Max, 11-20): a match Pinnacle doesn't list, or a leg on a line it
    doesn't price, is not asked."""
    out, failed, alts, seen_alt, goals = [], [], [], set(), []
    try:
        import pinnacle
        pin = pinnacle.board()
    except Exception as e:
        raise SystemExit(f"Pinnacle didn't answer ({type(e).__name__}): soccer fair values are Pinnacle's only, so nothing was priced")
    for lg in SOCCER_LEAGUES:
        try:
            items = novig.catalog({"league": lg, "eventStatus": "OPEN_PREGAME",
                                   "marketType": "MONEYLINE_3_WAY_WIN,TOTAL,TEAM_TOTAL_CORNERS," + SOCCER_GOAL_TYPES})
        except Exception as e:   # one league not answering shouldn't lose the rest
            failed.append(f"{lg} ({getattr(e, 'code', None) or type(e).__name__})")
            continue
        time.sleep(0.4)   # twelve catalog calls in a row trip the per-IP throttle
        ev = {}
        for m in items:
            o = m["outcomes"]
            if len(o) != 2:
                continue
            # Novig's own book on the market, where it has one on both sides.
            # A corners or goals market needs none (Max, 11-20): its fair
            # value is Pinnacle's, so a one-sided or empty book is no reason
            # to skip the line. The win markets still need theirs: it is how
            # the favourite is told from the underdog and the match checked
            # against Pinnacle's.
            p, width = None, None
            if all(x.get("bid") for x in o):
                b0, b1 = float(o[0]["bid"]["price"]), float(o[1]["bid"]["price"])
                if 0 < b0 < 1 - b1 < 1:
                    p, width = sgp.devig_worst(1 - b1, 1 - b0), 1 - b1 - b0
            if p is None and m["marketType"] == "MONEYLINE_3_WAY_WIN":
                continue
            ev.setdefault(m["eventId"], []).append(
                {"type": m["marketType"], "desc": m["description"], "strike": m.get("strike"), "starts": m["startsTs"],
                 "subj": o[0].get("subjectId"), "p": p, "width": width, "ids": (o[0]["outcomeId"], o[1]["outcomeId"]),
                 "subjs": (o[0].get("subjectId"), o[1].get("subjectId")), "names": (o[0].get("name") or "", o[1].get("name") or "")})
        for eid, ms in ev.items():
            wins = sorted((m for m in ms if m["type"] == "MONEYLINE_3_WAY_WIN" and m["width"] <= SOCCER_SPREAD),
                          key=lambda m: -m["p"][0])
            if len(wins) < 2:
                continue
            fav, dog = (m["desc"].replace(" MONEYLINE_3_WAY_WIN", "") for m in wins[:2])
            subj = {fav: wins[0]["subj"], dog: wins[1]["subj"]}

            def his(m, team):
                """Is this corners market the team's? By Novig's id for the
                team, which the win market shares: the names differ too often
                (Man Utd / Manchester United FC, Inter Miami / Club
                Internacional de Futbol Miami, nearly all of Liga MX), and a
                match whose names differ was dropped without a word."""
                if m["type"] != "TEAM_TOTAL_CORNERS":
                    return False
                return m["subj"] == subj[team] if m["subj"] and subj[team] else m["desc"].startswith(team + " ")

            game, fside = pinnacle.match(pin, fav, dog, wins[0]["starts"] / 1000, wins[0]["p"][0])
            if not game:
                continue
            dside = "away" if fside == "home" else "home"
            goals += soccer_novig_goals(lg, eid, fav, dog, wins, ms, subj, his, game, fside, pinnacle)

            def crn(m, side, way):
                return game["corners"].get((side, float(m["strike"])), {}).get(way)

            def corners(team, side):
                """The team's line nearest 50/50 among the lines Pinnacle prices (by its price)."""
                sharp = [m for m in ms if his(m, team) and crn(m, side, "over")]
                return min(sharp, key=lambda m: abs(crn(m, side, "over")[0] - 0.5)) if sharp else None
            fc, dc = corners(fav, fside), corners(dog, dside)
            if not fc or not dc:
                continue

            def L(m, i, stat, text, sharp=None):
                """sharp: Pinnacle's (fair chance, American price) on this leg:
                every leg has one. width is None where Novig has no two-sided
                book on the market."""
                return {"stat": stat, "side": "under" if i else "over", "line": float(m["strike"] or 0), "p": sharp[0],
                        "fair": sgp.american(sharp[0]), "width": m["width"], "id": m["ids"][i], "text": text, "sharp": True}
            base = [L(wins[0], 0, "ml", f"{fav} win", game["ml"][fside]),
                    L(fc, 1, "crn", f"{fav} U{fc['strike']} corners", crn(fc, fside, "under")),
                    L(dc, 0, "crn", f"{dog} O{dc['strike']} corners", crn(dc, dside, "over"))]
            band = next((b for b in SOCCER_R.get("by_fav", []) if b["fav"][0] <= base[0]["p"] < b["fav"][1] + 1e-9), None)

            def slip(shape, legs, goals=None, alt=None):
                """shape 'fav': favourite wins (+ goals Over) + his corners
                Under + the underdog's Over; 'dog': underdog wins + the
                favourite's corners Over + the underdog's Under. The joint
                is the Gaussian copula's at the measured pair r's for this
                strength of favourite, times the shape's scale (see
                scripts/soccer_corner_correlations.py); with no correlations
                file, the old lift at the main lines."""
                ps, unrelated = [x["p"] for x in legs], math.prod(x["p"] for x in legs)
                if band:
                    r, g = band["r"], f"o{goals.replace('.', '')}" if goals else None
                    if shape == "dog":
                        prs, name = {(0, 1): r["dw_fo"], (0, 2): r["dw_du"], (1, 2): r["fu_do"]}, "dog"
                    elif g:
                        prs, name = {(0, 1): r[f"fw_{g}"], (0, 2): r["fw_fu"], (0, 3): r["fw_do"], (1, 2): r[f"fu_{g}"],
                                     (1, 3): r[f"do_{g}"], (2, 3): r["fu_do"]}, f"fav_{g}"
                    else:
                        prs, name = {(0, 1): r["fw_fu"], (0, 2): r["fw_do"], (1, 2): r["fu_do"]}, "fav"
                    R = [[1.0 if i == k else prs[(min(i, k), max(i, k))] for k in range(len(ps))] for i in range(len(ps))]
                    j = (price.tri_joint(ps, R) if len(ps) == 3 else price.quad_joint(ps, R)) * band["check"][name]["scale"]
                    rs = [round(v, 2) for v in prs.values()]
                else:
                    if shape == "dog" or alt:
                        return None
                    j, rs = unrelated * next(v for top, v in SOCCER_LIFT[goals] if base[0]["p"] <= top), None
                j = min(j, 0.99, min(ps))
                c = {"key": ",".join(x["id"] for x in legs), "tier": 5, "player": f"{fav} v {dog}", "id": eid,
                     "team": lg, "starts": wins[0]["starts"], "legs": [dict(x) for x in legs], "label": " · ".join(x["text"] for x in legs),
                     "r": None, "j": j, "forced": False, "devig_r": None, "pair_rs": rs,
                     "lift": j / unrelated, "unrelated_x": 1 / unrelated, "sharp": sum(1 for x in legs if x.get("sharp")),
                     "rough": False}   # every leg is Pinnacle's price
                if alt:
                    c.update(alt=alt["key"], alt_of=alt["label"])
                return c

            def beside(team, side, m0, i, way):
                """The team's corner legs on the next line each way from m0
                (one easier, one harder), where Pinnacle prices that line."""
                v = []
                for m in ms:
                    if not his(m, team) or m["strike"] == m0["strike"]:
                        continue
                    sharp = crn(m, side, way)
                    if not sharp:
                        continue
                    leg = L(m, i, "crn", f"{team} {'O' if i == 0 else 'U'}{m['strike']} corners", sharp)
                    if ALT_P[0] <= leg["p"] <= ALT_P[1]:
                        v.append(leg)
                near = lambda xs: [min(xs, key=lambda x: abs(x["line"] - float(m0["strike"])))] if xs else []   # noqa: E731
                p0 = L(m0, i, "crn", "", crn(m0, side, way))["p"]
                return near([x for x in v if x["p"] > p0]) + near([x for x in v if x["p"] < p0])

            def moved(shape, legs, c, spots):
                """c with one corner leg moved a line: [(index in legs, team, Pinnacle side, market, outcome, way)]."""
                for k, team, side, m0, i, way in spots:
                    for x in beside(team, side, m0, i, way):
                        v = slip(shape, [x if n == k else y for n, y in enumerate(legs)], alt=c)
                        if v and v["key"] not in seen_alt:
                            seen_alt.add(v["key"])
                            alts.append(v)
            c = slip("fav", base)
            out.append(c)
            if a.alts and band:
                moved("fav", base, c, [(1, fav, fside, fc, 1, "under"), (2, dog, dside, dc, 0, "over")])
            for line in ("1.5", "2.5"):
                # as numbers: Novig's strike can be 1.5 or "1.5", and a market may carry none
                t = next((m for m in ms if m["type"] == "TOTAL" and m["strike"] is not None and float(m["strike"]) == float(line)), None)
                sharp = game["goals"].get(float(line), {}).get("over")
                if t and sharp:
                    out.append(slip("fav", [base[0], L(t, 0, "tot", f"Over {line}", sharp)] + base[1:], goals=line))
            # The mirror (Max, 11-16): a favourite who is behind piles up
            # corners. Close games only (Max, 11-20): no slip on a big
            # underdog to win.
            dw = L(wins[1], 0, "ml", f"{dog} win", game["ml"][dside])
            if band and dw["p"] >= SOCCER_DOG_MIN and wins[1]["width"] <= SOCCER_SPREAD:
                mirror = [dw,
                          L(fc, 0, "crn", f"{fav} O{fc['strike']} corners", crn(fc, fside, "over")),
                          L(dc, 1, "crn", f"{dog} U{dc['strike']} corners", crn(dc, dside, "under"))]
                c = slip("dog", mirror)
                out.append(c)
                if a.alts:
                    moved("dog", mirror, c, [(1, fav, fside, fc, 0, "over"), (2, dog, dside, dc, 1, "under")])
    if failed and not out and not goals:
        raise SystemExit("Novig's catalog didn't answer for " + ", ".join(failed))
    out = out[:a.max] if a.max else out
    keys = {c["key"] for c in out}
    return out + [v for v in alts if v["alt"] in keys and v["key"] not in keys] + (goals[:a.max] if a.max else goals), {}


# The goals slips (Max, 12-8: "add more soccer on novig and kalshi, keep off of poly right now due to number
# of scans"). Two legs off one match's lines that go together, each leg's fair value Pinnacle's no-vig price
# on that line (pinnacle.board, .btts): win + Over, BTTS + Over, BTTS No + Under, BTTS No + the favourite,
# the favourite -1.5 + Over, his goals Over 1.5 + his win or the Over, first-half Over + Over, and a team's
# corners with the match's total corners. Novig's board and Kalshi's ask them, and ProphetX's (12-8) those whose
# legs it lists (scan_prophetx.soccer_candidates); Polymarket has no soccer board.
# The r is the pair's Gaussian copula r on 19,760 top-five-league matches (2015-16 on, football-data.co.uk,
# half-time scores too) by strength of favourite, shrunk toward every match's r
# (scripts/soccer_corner_correlations.py --goals: soccer_goal_correlations.json). League averages, as the
# corners slips' are.
SOCCER_GOALS = os.path.join(HERE, "..", "..", "..", "public", "data", "soccer_goal_correlations.json")
try:
    SOCCER_G = json.load(open(SOCCER_GOALS))
except (OSError, ValueError):
    SOCCER_G = {}
# A leg: (kind, whose, way, line). kind: ml (to win, 3-way: "no" is a draw or the other side), dr (a draw at
# 90 minutes), tot (goals), btts, tt (a team's goals), spr (wins by more than the line), h1 (first-half goals),
# crn (a team's corners), ctot (the match's corners). whose: "fav" / "dog" or None. way: over / under, or yes / no on
# ml, btts and spr. line None: the line both the book and Pinnacle have, nearest 50/50 by Pinnacle's price.
# Each shape: (its two legs, the r's name in the file). With both legs flipped the r is the same.
SOCCER_GOAL_SHAPES = {
    "fw_o25": ((("ml", "fav", "yes", 0.0), ("tot", None, "over", 2.5)), "fw_o25"),
    "fw_o35": ((("ml", "fav", "yes", 0.0), ("tot", None, "over", 3.5)), "fw_o35"),
    "fnw_u25": ((("ml", "fav", "no", 0.0), ("tot", None, "under", 2.5)), "fnw_u25"),
    "btts_o25": ((("btts", None, "yes", 0.0), ("tot", None, "over", 2.5)), "btts_o25"),
    "btts_o35": ((("btts", None, "yes", 0.0), ("tot", None, "over", 3.5)), "btts_o35"),
    "nbtts_u25": ((("btts", None, "no", 0.0), ("tot", None, "under", 2.5)), "nbtts_u25"),
    "nbtts_fw": ((("ml", "fav", "yes", 0.0), ("btts", None, "no", 0.0)), "nbtts_fw"),
    "ft15_fw": ((("ml", "fav", "yes", 0.0), ("tt", "fav", "over", 1.5)), "ft15_fw"),
    "ft15_o25": ((("tt", "fav", "over", 1.5), ("tot", None, "over", 2.5)), "ft15_o25"),
    "f2_o25": ((("spr", "fav", "yes", 1.5), ("tot", None, "over", 2.5)), "f2_o25"),
    "f2_o35": ((("spr", "fav", "yes", 1.5), ("tot", None, "over", 3.5)), "f2_o35"),
    "h05_o25": ((("h1", None, "over", 0.5), ("tot", None, "over", 2.5)), "h05_o25"),
    "h15_o25": ((("h1", None, "over", 1.5), ("tot", None, "over", 2.5)), "h15_o25"),
    "h15_o35": ((("h1", None, "over", 1.5), ("tot", None, "over", 3.5)), "h15_o35"),
    "fo_to": ((("crn", "fav", "over", None), ("ctot", None, "over", None)), "fo_to"),
    "fu_tu": ((("crn", "fav", "under", None), ("ctot", None, "under", None)), "fo_to"),
    "do_to": ((("crn", "dog", "over", None), ("ctot", None, "over", None)), "do_to"),
    "du_tu": ((("crn", "dog", "under", None), ("ctot", None, "under", None)), "do_to"),
    # (Max, 12-8: "add both") a draw with Under 2.5: 0-0 and 1-1 are both
    "dr_u25": ((("dr", None, "yes", 0.0), ("tot", None, "under", 2.5)), "dr_u25"),
}
# The slips of three and four legs with a team's corners (Max, 12-8: "add both"): the favourite not to win with his
# corners Over and the underdog's Under (a team behind piles up corners), with or without Under 2.5; the draw with
# Under 2.5 and the favourite's corners Over. Each: (its legs, {(i, j): the pair's r's name}). The joint is the
# copula's at the pairs' r's (price.tri_joint, quad_joint) times the slip's scale for this strength of favourite
# (the file's "check", fitted to the counted share of matches as the corners slips' is); a band with no scale for
# the slip, or a pair with no r, asks nothing.
_FN, _FO, _DU = ("ml", "fav", "no", 0.0), ("crn", "fav", "over", None), ("crn", "dog", "under", None)
_DR, _U25 = ("dr", None, "yes", 0.0), ("tot", None, "under", 2.5)
SOCCER_GOAL_MULTI = {
    "fnc": ((_FN, _FO, _DU), {(0, 1): "fnw_fo", (0, 2): "fnw_du", (1, 2): "fo_du"}),
    "fnc_u25": ((_FN, _U25, _FO, _DU), {(0, 1): "fnw_u25", (0, 2): "fnw_fo", (0, 3): "fnw_du", (1, 2): "fo_u25",
                                        (1, 3): "du_u25", (2, 3): "fo_du"}),
    "dr_u25_fo": ((_DR, _U25, _FO), {(0, 1): "dr_u25", (0, 2): "dr_fo", (1, 2): "fo_u25"}),
}
SOCCER_GOAL_P = (0.05, 0.95)   # a leg outside this is all but certain one way: the slip would be a single


def soccer_sharp(game, side, spec, line):
    """Pinnacle's (fair chance, American price or None) on one leg at this line, or None where it
    doesn't price it. side: {"fav": "home" / "away", "dog": ...}. A favourite not to win is one less
    his 3-way chance (Pinnacle has no price of its own on it), devigged worst case: one less the highest
    of the four devigs' shares for him (pinnacle.board's "nowin"), never above one less his "ml" share."""
    kind, who, way, _ = spec
    s = side.get(who)
    if kind == "ml":
        p = game["ml"].get(s)
        if not p or way == "yes":
            return p or None
        return (min(1 - p[0], (game.get("nowin") or {}).get(s, 1.0)), None)
    if kind == "dr":   # Pinnacle's own draw price, devigged worst case with the two sides' (pinnacle.board)
        return game.get("draw") if way == "yes" else None
    if kind == "spr":   # the side wins by more than the line: home -1.5, or the away side's -1.5 (home +1.5)
        k = -line if s == "home" else line
        return ((game.get("spread") or {}).get(k) or {}).get(s) if way == "yes" else None
    if kind == "btts":
        return (game.get("btts") or {}).get(way)
    book = {"tot": lambda: game["goals"].get(line), "tt": lambda: (game.get("tt") or {}).get((s, line)),
            "h1": lambda: (game.get("h1") or {}).get(line), "crn": lambda: game["corners"].get((s, line)),
            "ctot": lambda: (game.get("ctot") or {}).get(line)}[kind]()
    return (book or {}).get(way)


def soccer_goal_band(p_fav):
    return next((b for b in SOCCER_G.get("by_fav", []) if b["fav"][0] <= p_fav < b["fav"][1] + 1e-9), None)


def soccer_pick(game, side, find, own, specs):
    """Each spec's leg on the book: [(spec, line, handle, (p, price), sharp)], or None where one has none.
    A leg's fair value is Pinnacle's (soccer_sharp), else the book's own where it is tight (own)."""
    legs = []
    for spec in specs:
        got = []
        for line, h in find(spec):
            if spec[3] is not None and abs(line - spec[3]) > 1e-9:
                continue
            sh = soccer_sharp(game, side, spec, line)
            sharp = bool(sh)
            # A corners leg is Pinnacle's or is not asked, here as on the corners slips ("never Novig's own
            # book", Max, 11-20: soccer_candidates): the book's own price fills in a goals leg only.
            if not sh and own and spec[0] not in ("crn", "ctot"):
                p = own(h, spec)
                sh = (p, None) if p is not None else None
            if sh and SOCCER_GOAL_P[0] <= sh[0] <= SOCCER_GOAL_P[1]:
                got.append((spec, line, h, sh, sharp))
        if not got:
            return None
        legs.append(min(got, key=lambda x: (abs(x[3][0] - 0.5), x[1])))   # a corners leg: the line nearest 50/50
    return legs


# Soccer goals shapes a book no longer asks (Max, 12-15: "Can we study plays that are never EV?", then "Go." on the list): none at +3% in the 30 days to 12-15,
# each 20+ slips on that book.
SOCCER_DROP = {"novig": ("nbtts_fw", "f2_o25"),
               "kalshi": ("fw_o25", "nbtts_fw", "btts_o25", "nbtts_u25", "f2_o35", "f2_o25", "fo_to", "fu_tu", "do_to", "du_tu")}


def soccer_goal_slips(game, fside, find, own=None, book=None):
    """Every goals slip a book can ask on one match: [(shape, [(spec, line, handle, (p, price), sharp)], r, j)].
    find(spec) -> [(line, handle)]: the book's markets for that leg (the handle is the book's own). own(handle,
    spec) -> the book's own fair chance on the leg where its book is tight, or None: a leg Pinnacle doesn't
    price takes that (Novig's board; Kalshi's passes none, so there a leg Pinnacle doesn't price is not asked).
    The joint is the copula's at the pair's r for this strength of favourite (sgp.joint). The slips of three
    and four legs (SOCCER_GOAL_MULTI) come after the pairs, r a list of their pairs' r's in the shape's order."""
    side = {"fav": fside, "dog": "away" if fside == "home" else "home"}
    band = soccer_goal_band(game["ml"][fside][0])
    if not band:
        return []

    def pick(specs):
        return soccer_pick(game, side, find, own, specs)
    out = []
    for shape, (specs, rname) in SOCCER_GOAL_SHAPES.items():
        if shape in SOCCER_DROP.get(book, ()):
            continue
        r = band["r"].get(rname)
        if r is None or r <= 0:
            continue
        legs = pick(specs)
        if legs:
            out.append((shape, legs, r, sgp.joint(r, legs[0][3][0], legs[1][3][0])))
    for shape, (specs, pairs) in SOCCER_GOAL_MULTI.items():
        rs = {k: band["r"].get(v) for k, v in pairs.items()}
        scale = ((band.get("check") or {}).get(shape) or {}).get("scale")
        if any(v is None for v in rs.values()) or not scale:
            continue
        legs = pick(specs)
        if not legs:
            continue
        ps, n = [x[3][0] for x in legs], len(specs)
        R = [[1.0 if i == k else rs[(min(i, k), max(i, k))] for k in range(n)] for i in range(n)]
        # The scale never lifts the joint (12-8 review): it is fitted on the same matches it is checked on, and above 1
        # (1.10 to 1.14 at 60%+ favourites, on 62 to 183 matches a line combination, about 1.7 standard errors from
        # 1) it is a straight boost to fair value, part of it only undoing the r's shrinkage. Below 1 it still applies.
        j = (price.tri_joint(ps, R) if n == 3 else price.quad_joint(ps, R)) * min(scale, 1.0)
        out.append((shape, legs, [rs[k] for k in sorted(rs)], j))
    return out


# Three goals legs on one match (Max, 12-12: "make more 3 leg combos just for this game on scanner", Paris FC at
# PSG, where Novig paid 4.41x to 17x on win + his goals Over 1.5 + a third leg worth about 2x to 3.5x). The pairs'
# copula can't join these: the legs all but nest (a win by two is his Over 1.5), and the three r's are no
# correlation matrix (win, his O1.5, Over 2.5: 0.80, 0.38, 0.86). So the joint is a score model's: a Poisson
# goals model of each side, fitted to the match's own Pinnacle lines (3-way, goals totals, team totals). Its
# lift over the legs taken alone times the legs' own fair values (Pinnacle's, as every soccer leg) is the joint.
# Novig only; which matches: SOCCER_TRIPLES, names a match's team must contain (comma list), "*" every match,
# "0" none. Default PSG: Max asked for this game; "*" widens it once he has seen them.
SOCCER_TRIPLES = os.environ.get("SOCCER_TRIPLES", "Paris Saint-Germain,PSG")
SOCCER_FIT_MAX = 0.04   # a model that misses one of Pinnacle's lines by more than this prices nothing
_W, _F15, _F25 = ("ml", "fav", "yes", 0.0), ("tt", "fav", "over", 1.5), ("tt", "fav", "over", 2.5)
_O25, _O35, _U35 = ("tot", None, "over", 2.5), ("tot", None, "over", 3.5), ("tot", None, "under", 3.5)
_BY, _BN, _S15 = ("btts", None, "yes", 0.0), ("btts", None, "no", 0.0), ("spr", "fav", "yes", 1.5)
_D15U = ("tt", "dog", "under", 1.5)
SOCCER_TRIPLE_SHAPES = {
    "w_f15_o25": (_W, _F15, _O25), "w_f25_o35": (_W, _F25, _O35), "w_f15_by": (_W, _F15, _BY),
    "w_f15_bn": (_W, _F15, _BN), "w_f15_u35": (_W, _F15, _U35), "w_f25_by": (_W, _F25, _BY),
    "w_o35_by": (_W, _O35, _BY), "w_bn_u35": (_W, _BN, _U35), "w_f15_d15u": (_W, _F15, _D15U),
    "w_f25_d15u": (_W, _F25, _D15U), "s15_o25_by": (_S15, _O25, _BY), "s15_f25_o35": (_S15, _F25, _O35),
}


def soccer_leg_hit(spec, f, d):
    """Does this leg win at f goals to the favourite and d to the underdog (90 minutes)?"""
    kind, who, way, line = spec
    if who == "dog" and kind in ("ml", "spr"):
        f, d = d, f
    if kind == "ml":
        return (f > d) == (way == "yes")
    if kind == "spr":
        return (f - d > line) == (way == "yes")
    if kind == "btts":
        return (f > 0 and d > 0) == (way == "yes")
    n = f + d if kind == "tot" else (f if who == "fav" else d)
    return (n > line) == (way == "over")


def soccer_score_fit(game, fside):
    """A Poisson score grid {(f, d): chance} fitted to the match's Pinnacle lines, or None where it misses one
    by more than SOCCER_FIT_MAX. Least squares on the favourite's and underdog's win, the draw, every goals
    total and every team total Pinnacle prices; a coarse grid of the two means, then a fine one."""
    dside = "away" if fside == "home" else "home"
    side = {"home": "fav" if fside == "home" else "dog", "away": "fav" if fside == "away" else "dog"}
    tg = []
    if game["ml"].get(fside):
        tg.append((_W, game["ml"][fside][0]))
    if game["ml"].get(dside):
        tg.append((("ml", "dog", "yes", 0.0), game["ml"][dside][0]))
    if game.get("draw"):
        tg.append((("dr", None, "yes", 0.0), game["draw"][0]))
    for line, tw in (game.get("goals") or {}).items():
        if tw and line % 1:
            tg.append((("tot", None, "over", line), tw["over"][0]))
    for (s, line), tw in (game.get("tt") or {}).items():
        if tw and line % 1:
            tg.append((("tt", side[s], "over", line), tw["over"][0]))
    if len(tg) < 3:
        return None
    N = 11

    def pois(l):
        out, t = [], math.exp(-l)
        for k in range(N):
            out.append(t)
            t *= l / (k + 1)
        return out

    def grid(lf, ld):
        a, b = pois(lf), pois(ld)
        return {(f, d): a[f] * b[d] for f in range(N) for d in range(N)}

    def chance(G, spec):
        if spec[0] == "dr":
            return sum(v for (f, d), v in G.items() if f == d)
        return sum(v for (f, d), v in G.items() if soccer_leg_hit(spec, f, d))

    def err(lf, ld):
        G = grid(lf, ld)
        return max(abs(chance(G, sp) - p) for sp, p in tg), sum((chance(G, sp) - p) ** 2 for sp, p in tg)

    best = min(((lf / 10, ld / 10) for lf in range(3, 45) for ld in range(2, 35)), key=lambda x: err(*x)[1])
    best = min(((best[0] + i / 100, best[1] + k / 100) for i in range(-10, 11) for k in range(-10, 11)
                if best[0] + i / 100 > 0 and best[1] + k / 100 > 0), key=lambda x: err(*x)[1])
    if err(*best)[0] > SOCCER_FIT_MAX:
        return None
    return grid(*best)


def soccer_goal_triples(game, fside, fav, dog, find, own=None):
    """The three goals legs slips (SOCCER_TRIPLE_SHAPES) on one match, where SOCCER_TRIPLES names it:
    [(shape, legs, [], j)] as soccer_goal_slips gives them."""
    want = [w.strip().lower() for w in SOCCER_TRIPLES.split(",") if w.strip()]
    if not want or want == ["0"] or ("*" not in want and not any(w in f"{fav} {dog}".lower() for w in want)):
        return []
    G = soccer_score_fit(game, fside)
    if not G:
        return []
    side = {"fav": fside, "dog": "away" if fside == "home" else "home"}
    out = []
    for shape, specs in SOCCER_TRIPLE_SHAPES.items():
        legs = soccer_pick(game, side, find, own, specs)
        if not legs:
            continue
        both = sum(v for (f, d), v in G.items() if all(soccer_leg_hit(sp, f, d) for sp in specs))
        alone = math.prod(sum(v for (f, d), v in G.items() if soccer_leg_hit(sp, f, d)) for sp in specs)
        ps = [x[3][0] for x in legs]
        if both <= 0 or alone <= 0:
            continue
        out.append((shape, legs, [], min(both / alone * math.prod(ps), min(ps))))
    return out


# The spread with the favourite's own goals and corners (Max, 12-12: "Add spreads and these type of bets to soccer
# scanner. Stay around mainlines. Don't get to crazy", with Novig's PSG -1.5 + PSG O1.5 at 2.33x, + PSG O2.5 at
# 2.92x, and + PSG O5.5 corners at 3.59x). Every match, Novig's board. Four slips a match at most, all on the main
# lines: the favourite's spread at -1.5 or -2.5, whichever Pinnacle has nearer 50/50 (SOCCER_SPREAD_LINES), and
#   s_tt   his spread + his goals Over the same line (nested: a win by two is two goals; Novig pays it as two legs)
#   s_tt1  his spread + his goals Over one goal more (-1.5 + O2.5)
#   s_fu   his -1.5 + his corners Under at its line nearest 50/50 (r f2_fu, +0.13 to +0.18 by band: a side two up sits
#          back). The screenshot's corners Over goes the other way (the same r, negative) and is not asked.
#   s_tt_fu  -1.5 + his O1.5 + his corners Under: the first two as one leg (the score model's joint), then the copula
#          at f2_fu with the corners leg.
# The goals legs' joint is the score model's (soccer_score_fit, the triples' Poisson fit to the match's Pinnacle
# lines): its lift over the legs alone times the legs' own fair values, as soccer_goal_triples. A match the model
# can't fit within SOCCER_FIT_MAX asks only s_fu.
SOCCER_SPREAD_LINES = (1.5, 2.5)


def soccer_spread_slips(game, fside, find, own=None):
    """The spread slips on one match: [(shape, legs, r's, j)] as soccer_goal_slips gives them."""
    side = {"fav": fside, "dog": "away" if fside == "home" else "home"}
    band = soccer_goal_band(game["ml"][fside][0])
    spr = [x for x in (soccer_pick(game, side, find, own, [("spr", "fav", "yes", L)]) for L in SOCCER_SPREAD_LINES) if x]
    if not spr:
        return []
    main = min(spr, key=lambda x: abs(x[0][3][0] - 0.5))[0]
    L = main[1]
    G = soccer_score_fit(game, fside)

    def model(legs):
        specs = [(x[0][0], x[0][1], x[0][2], x[1]) for x in legs]
        both = sum(v for (f, d), v in G.items() if all(soccer_leg_hit(sp, f, d) for sp in specs))
        alone = math.prod(sum(v for (f, d), v in G.items() if soccer_leg_hit(sp, f, d)) for sp in specs)
        ps = [x[3][0] for x in legs]
        return min(both / alone * math.prod(ps), min(ps)) if both > 0 and alone > 0 else None
    out = []
    if G:
        for shape, tl in (("s_tt", L), ("s_tt1", L + 1)):
            tt = soccer_pick(game, side, find, own, [("tt", "fav", "over", tl)])
            if tt:
                j = model([main] + tt)
                if j:
                    out.append((shape, [main] + tt, [], j))
    r = ((band or {}).get("r") or {}).get("f2_fu")
    s15 = next((x[0] for x in spr if abs(x[0][1] - 1.5) < 1e-9), None)
    fu = soccer_pick(game, side, find, own, [("crn", "fav", "under", None)]) if r and r > 0 and s15 else None
    if fu:
        out.append(("s_fu", [s15] + fu, r, sgp.joint(r, s15[3][0], fu[0][3][0])))
        tt = soccer_pick(game, side, find, own, [("tt", "fav", "over", 1.5)]) if G else None
        q = model([s15] + tt) if tt else None
        if q:
            ps = [s15[3][0], tt[0][3][0], fu[0][3][0]]
            out.append(("s_tt_fu", [s15] + tt + fu, [r], min(sgp.joint(r, q, ps[2]), min(ps))))
    return out


def soccer_leg_text(spec, line, names):
    """The words for a goals slip's leg. names: {"fav": ..., "dog": ...}."""
    kind, who, way, _ = spec
    t, o = names.get(who, ""), "O" if way == "over" else "U"
    return {"ml": f"{t} win" if way == "yes" else f"{t} not to win", "dr": "Draw",
            "tot": f"{'Over' if way == 'over' else 'Under'} {line:g}",
            "btts": "Both teams score" if way == "yes" else "Both teams score: No", "tt": f"{t} {o}{line:g} goals",
            "spr": f"{t} -{line:g}", "h1": f"1H {'Over' if way == 'over' else 'Under'} {line:g}",
            "crn": f"{t} {o}{line:g} corners", "ctot": f"{o}{line:g} total corners"}[kind]


def joint_again(j, old2, new2):
    """Two legs' joint at their new prices, with the r that gave the joint j at the old ones."""
    lo, hi = -0.99, 0.99
    for _ in range(30):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if sgp.joint(mid, *old2) < j else (lo, mid)
    return sgp.joint((lo + hi) / 2, *new2)


def soccer_copula(ps, rs):
    """Three or four legs' joint from every pair's r, in the order the builders keep them (pair_rs: legs 0-1, 0-2, ...).
    ValueError where the row has no r for every pair."""
    n = len(ps)
    pairs = list(itertools.combinations(range(n), 2))
    if n not in (3, 4) or len(rs or []) != len(pairs):
        raise ValueError("not every pair's r is on the row")
    R = [[1.0] * n for _ in range(n)]
    for (i, k), r in zip(pairs, rs):
        R[i][k] = R[k][i] = float(r)
    return price.tri_joint(ps, R) if n == 3 else price.quad_joint(ps, R)


def soccer_spec(L, names):
    """A soccer row's leg as soccer_sharp reads it: ((kind, who, way, line), line), or None. Told from the leg's
    stat, side and words (soccer_leg_text, and the corners slips' "<team> win" / "<team> U4.5 corners"): who is the
    team its words start with, of names {"fav", "dog"}, the longer name first."""
    kind, text, over = L.get("stat"), str(L.get("text") or ""), L.get("side") != "under"
    line = float(L.get("line") or 0)
    who = None
    for k in sorted(names, key=lambda k: -len(names[k])):
        if names[k] and text.startswith(names[k] + " "):
            who = k
            break
    if kind == "ml":
        return ((kind, who, "no" if text.endswith(" not to win") else "yes", 0.0), 0.0) if who else None
    if kind == "dr":
        return (("dr", None, "yes", 0.0), 0.0)
    if kind == "btts":
        return (("btts", None, "yes" if over else "no", 0.0), 0.0)
    if kind == "spr":
        return (("spr", who, "yes", line), line) if who else None
    if kind in ("tt", "crn"):
        return ((kind, who, "over" if over else "under", line), line) if who else None
    if kind in ("tot", "h1", "ctot"):
        return ((kind, None, "over" if over else "under", line), line)
    return None


def soccer_combo_check(c, game, fside):
    """Pinnacle's own price on the whole slip, where it posts the slip's two legs as one combo market (pinnacle.combos:
    "Moneyline and Total Goals", "Both Teams To Score and Moneyline"). Sets c["pin_sgp"] = {"p": the combo's fair chance,
    devigged across all its outcomes worst case (the lowest of the four devigs' sums), "fair", "price" (Pinnacle's
    American where the slip is one outcome), "desc"}, or takes it off. Shown under the slip's legs as "Pinnacle SGP"
    (Max, 12-12: "Perform the 6 way devig on things we can and show SGP FV on app. I don't need to check the r"); the
    slip's own fair value and EV are not changed by it."""
    c.pop("pin_sgp", None)
    legs = c.get("legs") or []
    if len(legs) != 2:
        return None
    fav, _, dog = str(c.get("player") or "").partition(" v ")
    names = {"fav": fav, "dog": dog}
    side = {"fav": fside, "dog": "away" if fside == "home" else "home"}
    want = {}   # dim -> what an outcome's value must be
    for L in legs:
        sp = soccer_spec(L, names)
        if not sp:
            return None
        kind, who, way, line = sp[0]
        if kind == "ml" and who:
            dim, ok = "ml", ({side[who]} if way == "yes" else {"draw", side["dog" if who == "fav" else "fav"]})
        elif kind == "dr":
            dim, ok = "ml", {"draw"}
        elif kind == "btts":
            dim, ok = "btts", {way}
        elif kind == "tot":
            dim, ok = "tot", {(way, float(line))}
        else:
            return None
        if dim in want:
            return None
        want[dim] = ok
    try:
        import pinnacle
        markets = pinnacle.combos(game)
    except Exception:  # noqa: BLE001  a check only
        return None
    for mk in markets:
        if set(mk["outs"][0]) != set(want):
            continue
        hit = [i for i, o in enumerate(mk["outs"]) if all(o[d] in v for d, v in want.items())]
        if not hit:
            continue   # another line of the same market (Over 3.5 where the slip has 2.5)
        p = min(sum(sh[i] for i in hit) for sh in mk["shares"])
        if not 0 < p < 1:
            return None
        c["pin_sgp"] = {"p": p, "fair": sgp.american(p), "price": mk["price"][hit[0]] if len(hit) == 1 else None,
                        "desc": mk["desc"]}
        return c["pin_sgp"]
    return None


def soccer_repin(c):
    """A soccer row's Pinnacle legs read again off Pinnacle now, and its joint rebuilt as refair rebuilds one (two
    legs: the r that gave the row's joint; more: every pair's r on the row, soccer_copula). None, or why it can't be done.
    Max, 12-12 ("Wrong lines?"): a ↻ asked only the book's price again and kept the pass's fair values, an hour
    old and more on a match past Auto-scan's near window. Barcelona win + BTTS No showed BTTS No at +111 while
    Pinnacle said +149 (Kalshi's BTTS went 55c to 60c in that hour), and Villarreal U6.5 corners + U10.5 total
    corners -125 and -103 where Pinnacle said -116 and +107: the slips that look best are the ones whose fair
    went stale the right way. A leg off the book's own price (sharp False) is left as it was."""
    import pinnacle
    pins = [n for n, L in enumerate(c["legs"]) if L.get("sharp") is True or L.get("src") == "pinnacle"]
    if not pins:
        return None
    fav, _, dog = str(c.get("player") or "").partition(" v ")
    if not fav or not dog:
        return "its match could not be told from the row"
    names = {"fav": fav, "dog": dog}
    specs = {n: soccer_spec(c["legs"][n], names) for n in pins}
    if any(v is None for v in specs.values()):
        return "a leg's market could not be told from its words"
    win = next((c["legs"][n]["p"] for n, v in specs.items() if v[0][:3] == ("ml", "fav", "yes")), None)
    try:
        games = pinnacle.board_kept()
    except Exception as e:  # noqa: BLE001
        return f"Pinnacle didn't answer ({type(e).__name__}): its fair values were not read again"
    game, fside = pinnacle.match(games, fav, dog, float(c.get("starts") or 0) / 1000, win)
    if not game:
        return "Pinnacle no longer lists this match as it was (names, kickoff or 3-way price)"
    if any(v[0][0] == "btts" for v in specs.values()):
        try:
            pinnacle.btts(game)
        except Exception:  # noqa: BLE001
            game.setdefault("btts", None)
    side = {"fav": fside, "dog": "away" if fside == "home" else "home"}
    old = [L["p"] for L in c["legs"]]
    for n, (spec, line) in specs.items():
        sh = soccer_sharp(game, side, spec, line)
        if not sh or not 0 < sh[0] < 1:
            return f"Pinnacle no longer prices {c['legs'][n].get('text') or 'a leg'}"
        c["legs"][n].update(p=sh[0], fair=sgp.american(sh[0]))
    new = [L["p"] for L in c["legs"]]
    if new != old:
        j = c["j"]
        if len(new) == 2:
            j = joint_again(j, old, new)
        else:
            # Three or four legs with every pair's r on the row: the same copula at the new legs, times the cut the row
            # had over it. Scaled by the legs' move alone (until 12-22) a slip came back 3 to 6% too likely after its
            # legs all shortened 4 cents, and too long after they drifted.
            try:
                j *= soccer_copula(new, c.get("pair_rs")) / soccer_copula(old, c.get("pair_rs"))
            except (TypeError, ValueError, ZeroDivisionError):
                j *= math.prod(new) / math.prod(old)   # (a score model's slip: no r for every pair)
        c["j"] = min(j, 0.99, min(new))
        unrelated = math.prod(new)
        c.update(lift=c["j"] / unrelated, unrelated_x=1 / unrelated)
        if "legs_x" in c:
            c["legs_x"] = 1 / unrelated
    c["fv_at"] = time.time()
    soccer_combo_check(c, game, fside)
    return None

# Novig's markets the goals slips read, beside the corners slips' (one catalog call a league, as before)
SOCCER_GOAL_TYPES = "BOTH_TEAMS_TO_SCORE,SPREAD,TEAM_TOTAL,TOTAL_1H,TOTAL_CORNERS,MONEYLINE_3_WAY_DRAW"
SOCCER_NV_TYPE = {"dr": "MONEYLINE_3_WAY_DRAW", "tot": "TOTAL", "btts": "BOTH_TEAMS_TO_SCORE", "tt": "TEAM_TOTAL", "spr": "SPREAD", "h1": "TOTAL_1H",
                  "crn": "TEAM_TOTAL_CORNERS", "ctot": "TOTAL_CORNERS"}


def soccer_novig_goals(lg, eid, fav, dog, wins, ms, subj, his, game, fside, pinnacle):
    """The goals slips (soccer_goal_slips) on one Novig match, as rows. Each leg's fair value is
    Pinnacle's no-vig price on the line; where Pinnacle doesn't price it (most often both teams to
    score), Novig's own book on it when that is tight (novig.MAX_SPREAD), devigged worst case."""
    names = {"fav": fav, "dog": dog}
    try:
        pinnacle.btts(game)
    except Exception:   # no BTTS price: those legs take Novig's own book, or are not asked
        game.setdefault("btts", None)

    def find(spec):
        kind, who, way, line = spec
        t = names.get(who)
        if kind == "ml":
            return [(0.0, (wins[0] if who == "fav" else wins[1], 0 if way == "yes" else 1))]
        v = []
        for m in ms:
            if m["type"] != SOCCER_NV_TYPE[kind]:
                continue
            if kind == "spr":   # Novig's spread: one outcome is the side at -line ("Man Utd -1.5")
                k = next((k for k in (0, 1) if subj.get(t) and m["subjs"][k] == subj[t] and m["names"][k].endswith(f" -{line:g}")), None)
                if k is not None:
                    v.append((line, (m, k)))
                continue
            if kind == "tt" and not (subj.get(t) and m["subj"] == subj[t]):
                continue
            if kind == "crn" and not his(m, t):
                continue
            k = next((k for k in (0, 1) if m["names"][k].lower().startswith(way)), None)
            if k is not None:
                v.append((0.0 if kind == "btts" else float(m["strike"] or 0), (m, k)))
        return v

    def own(h, spec):
        m, k = h
        return m["p"][k] if m["p"] and m["width"] <= novig.MAX_SPREAD + 1e-9 else None

    out = []
    for shape, legs, r, j in soccer_goal_slips(game, fside, find, own, book="novig") + soccer_goal_triples(game, fside, fav, dog, find, own) \
            + soccer_spread_slips(game, fside, find, own):
        Ls = []
        for spec, line, (m, k), (p, price), sharp in legs:
            Ls.append({"stat": spec[0], "side": "over" if spec[2] in ("over", "yes") else "under", "line": line, "p": p,
                       "fair": sgp.american(p), "width": m["width"], "id": m["ids"][k], "text": soccer_leg_text(spec, line, names),
                       "sharp": sharp})
        ps = [x["p"] for x in Ls]
        unrelated = math.prod(ps)
        j = min(j, 0.99, min(ps))
        out.append({"key": ",".join(x["id"] for x in Ls), "tier": 5, "player": f"{fav} v {dog}", "id": eid, "team": lg,
                    "starts": wins[0]["starts"], "legs": Ls, "label": " · ".join(x["text"] for x in Ls), "kind": shape,
                    "r": None, "j": j, "forced": False, "devig_r": None, "pair_rs": [round(v, 2) for v in (r if isinstance(r, list) else [r])],
                    "lift": j / unrelated, "unrelated_x": 1 / unrelated, "sharp": sum(1 for x in Ls if x["sharp"]),
                    "rough": False})   # a leg off Novig's own book is one whose book is tight
        soccer_combo_check(out[-1], game, fside)
    return out


# How often the first half ends tied (12-9): college basketball's off 20,828 games in public/data/cbb_game_lines.json;
# college football's is the NFL's (2,761 games, nflverse 2016-2025): no college football half scores are on disk.
TIE_1H = {"cbb": 0.034, "cfb": 0.074, "nba": 0.033, "nfl": 0.074}   # (nba: 4,314 games in nba_game_lines.json, 12-15; nfl: nflverse)
# 12-15: both files now measure it by size of spread ("tie_1h", cbb_line_correlations.py): a close game ties more (CFB
# 8.7% inside a field goal, 3.5% past two touchdowns; 6.3% over all, not the NFL's 7.4%). TIE_1H is what is used
# without the file.
# A two-way first-half moneyline on Novig (Max, 12-15: "Novig 1h is 2 way. Not sure what a tie does to the SGP", with
# Novig's rule): a tied half voids the leg, the leg settles at its fair market value, and the slip pays its price
# times that value if the other legs win (Novig's help centre, "How Parlay Legs Settle"; its API's settlement page).
# So the slip is worth (1 - tie) x the chance all hit given no tie + tie x the chance the other legs hit in a tied
# game x the value. NOVIG_PUSH_FMV: the value a tied half's leg settles at, where Novig's is known to be a fixed
# number (0.5 in its examples); unset, the leg's own fair chance, which is what "fair market value" reads as.
# NOVIG_VOID=0 prices the slip given no tied half, as before 12-15.
NOVIG_VOID = os.environ.get("NOVIG_VOID", "1") != "0"
NOVIG_PUSH_FMV = float(os.environ.get("NOVIG_PUSH_FMV") or 0) or None


def void_fold(c, i, t, k=1.0):
    """Row c, whose leg i is a two-way first-half moneyline on Novig, with a tied half counted (NOVIG_VOID, above):
    its joint (the chance all legs hit given no tied half) becomes (1 - t) x that + t x the chance the other legs
    hit in a tied game x the value the voided leg settles at. t: how often the half is tied; k: the other legs'
    chance in a tied game over their chance in any game (1 where it isn't measured). The other legs' chance: the
    other leg's own, or the other two at their pair r where the row keeps its r's, else as unrelated legs. Kept in j
    (a pair's refresh reads its r back out of j) and in a triple's tri_fix, so every refresh keeps it. A forced slip
    (priced without one of its legs) is left as it is. Used by the NBA Team board's game-line slips and the NFL
    board's prop + 1H moneyline slips (Max, 12-15, on doing the NBA's and NFL's as the college ones: "Yes")."""
    ls, j = c["legs"], c["j"]
    if not NOVIG_VOID or c.get("forced") or c.get("void") or not (0 < j < 1 and t and 0 < t < 1):
        return c
    rest = [L["p"] for n, L in enumerate(ls) if n != i]
    others = (rest[0] if len(rest) == 1 else sgp.joint(c["rs"][2 - i], *rest) if len(rest) == 2 and c.get("rs")
              else max(math.prod(rest), j))   # rs: (ab, ac, bc), so the pair without leg i is rs[2 - i]
    q, v = min((k or 1.0) * others, 0.999), NOVIG_PUSH_FMV or ls[i]["p"]
    jv = (1 - t) * j + t * q * v
    c["void"] = {"tie": round(t, 4), "pays": round(v, 4), "rest": round(q, 4), "j_no_tie": round(j, 6)}
    if len(ls) == 3 and c.get("rs"):
        c["tri_fix"] = c.get("tri_fix", STACKLINE_FIX if c.get("kind") == "stackline" else 1.0) * jv / j
    c["j"] = jv
    if len(ls) == 2 and c.get("devig_r") is not None:
        c["devig_r"] = sgp.devig_r(jv, ls[0]["p"], ls[1]["p"])
    return c


def nfl_tie_half(spread):
    """How often an NFL first half ends tied at this size of spread (nfl_q1_td.json "h1_tie"); TIE_1H without it."""
    try:
        import builds
        t = NFL_TIE.get("t") or NFL_TIE.setdefault("t", json.load(open(builds.NFL_Q1_DATA)).get("h1_tie") or {"none": True})
    except (OSError, ValueError):
        t = {}
    if not t.get("p"):
        return TIE_1H["nfl"]
    for (lo, hi), v in zip(t.get("bands") or [], t.get("by_spread") or []):
        if spread is not None and lo <= spread < hi and (v.get("ties") or 0) >= 40 and v.get("p"):
            return v["p"]
    return t["p"]


NFL_TIE = {}


def nfl_spread(ev):
    """The size of a Novig NFL game's main spread (the rung nearest even money), or None."""
    ms = ev["lines"].get("SPREAD", [])
    return abs(min(ms, key=lambda m: (abs(m["p"][0] - 0.5) + m["spread"], -m["volume"]))["strike"]) if ms else None


def nfl_void(c, ev):
    """A Novig NFL row with one first-half moneyline leg (LINE_TYPES "h1win": Novig's MONEY_1H, two-way): the tied
    half counted (void_fold). A player's prop is taken to hit as often in a game tied at the half as in any."""
    at = [n for n, L in enumerate(c["legs"]) if L.get("stat") == "h1win"]
    return void_fold(c, at[0], nfl_tie_half(nfl_spread(ev))) if len(at) == 1 else c


def tie_half(measured, league, spread):
    """(how often a first half ends tied in a game of this spread, {the other legs' shape: how often they hit in a
    tied game over how often in any game}), off the file's "tie_1h"; (TIE_1H, {}) without it. A band of spread with
    under 40 tied games takes the all-games numbers."""
    t = (measured or {}).get("tie_1h")
    if not t or not t.get("p"):
        return TIE_1H[league], {}
    b = t
    for (lo, hi), v in zip(measured.get("buckets") or [], t.get("by_spread") or []):
        if spread is not None and lo <= spread < hi and (v.get("ties") or 0) >= 40:
            b = v
    return b["p"], {k: b["rest"].get(k) or t["rest"].get(k) for k in t["rest"]}
ALT_P = (rules.get(None, "cbb", "alt_lo"), rules.get(None, "cbb", "alt_hi"))   # (0.25, 0.75): a leg moved a line keeps a fair chance inside this (rules.py)
CFB_KAPPA = 0.5            # corr(favourite's margin, total) = CFB_KAPPA x spread / total
# Per board: Novig's league, the margin and total sd where a game's ladder is
# too short to fit, and whether the underdog-moneyline slips are asked.
# pin: college basketball's team-total and first-half slips and its other measured shapes are asked. (The name is
# from when those legs took Pinnacle's no-vig price; since 12-9 they are Novig's own book where it is tight.)
# own: the same slips, and the first-half total's, on Novig's own team-total
# and first-half books (tight in college football).
# Tennis (Max, 12-11: "Let's add a tennis scanner. I think we have the correlation. Use pinny as sharp"; "Just Novig
# for now"). The model and the slips are the novig-tennis-scan skill's (tennis.py): imported, not copied, so the skill
# and the board price a slip the same. Every leg is Pinnacle's no-vig price (L["sharp"] True, as soccer's), never
# Novig's own book; the joint is the score model fitted to Pinnacle's moneyline and the slip's own total and spread.
TENNIS_GRID_EV = -3.0   # a match's lines one either side are asked only where a main-line slip came back at this EV% or better (tennis.py --grid-ev)


def tennis_mod():
    sys.path.insert(0, os.path.join(HERE, "..", "novig-tennis-scan"))
    import tennis
    return tennis


def tennis_rows(g, rows, tier):
    """tennis.slips rows -> this scanner's candidates (the shape soccer's are in)."""
    out = []
    for r in rows:
        legs = []
        for oid, p, pin, text in zip(r["ids"], r["leg_fair"], r["pinnacle"], r["label"].split(" + ")):
            L = {"p": p, "fair": sgp.american(p), "width": None, "id": oid, "text": text, "sharp": True, "pin": pin}
            if text.startswith(("Over ", "Under ")):   # total games
                L.update(stat="tot", side=text.split()[0].lower(), line=float(text.split()[1]))
            elif text.endswith(" ML"):                  # "<player> ML"
                L.update(stat="ml", side="over", line=0.0, team=text[:-3])
            else:                                        # "<player> +4.5 games": games handicap
                who_, line = text[:-len(" games")].rsplit(" ", 1)
                L.update(stat="spread", side="over", line=float(line), team=who_)
            legs.append(L)
        unrelated = math.prod(L["p"] for L in legs)
        j = r["fair"]
        out.append({"key": ",".join(L["id"] for L in legs), "tier": tier, "player": r["match"], "id": g["id"], "event": g["id"],
                    "team": " · ".join(x for x in (g["league"], g.get("tournament")) if x),   # "ATP · Brisbane": the card's line
                    "tournament": g.get("tournament") or "", "starts": g["starts"], "legs": legs, "label": " · ".join(L["text"] for L in legs),
                    "kind": r["shape"], "r": None, "j": j, "j_hi": r["fair_hi"], "fair_hi": sgp.american(r["fair_hi"]) if priceable(r["fair_hi"]) else None,
                    "forced": False, "devig_r": None, "pair_rs": None, "lift": j / unrelated, "unrelated_x": 1 / unrelated,
                    "sharp": len(legs), "rough": False, "trim": r["trim"], "fit_miss": r["fit_miss"],
                    "pinnacle_match": g["pinnacle"]})
    return out


def tennis_candidates(a):
    """Every open best-of-three singles match Pinnacle prices: its four main-line slips (tier 1). The lines one either
    side come later (tennis_grid), for the matches whose main slips priced well enough. A match Pinnacle doesn't list,
    or a line it doesn't price, is left out and said on stderr."""
    tennis = tennis_mod()
    try:
        games, skipped = tennis.matches("")
    except Exception as e:  # noqa: BLE001
        raise SystemExit(f"Pinnacle or Novig didn't answer ({type(e).__name__}: {e}): tennis fair values are Pinnacle's only, so nothing was priced")
    for x in skipped:
        print("tennis, left out: " + x, file=sys.stderr)
    out = []
    for g in games:
        try:
            out += tennis_rows(g, tennis.slips(g, [g["sl"]], [g["tl"]]), 1)
        except Exception as e:  # noqa: BLE001  one match's fit failing leaves that match out, not the pass
            print(f"tennis, left out: {g['fav']} v {g['dog']} ({type(e).__name__}: {e})", file=sys.stderr)
    out = out[:a.max] if a.max else out
    return out, {"games": {g["id"]: g for g in games}}


def tennis_grid(ctx, rows, asked):
    """The lines one either side (spread and total, and the moneyline slips on the totals either side) of every match
    whose best main-line slip came back at TENNIS_GRID_EV or better; the slips already asked left out."""
    tennis = tennis_mod()
    best = {}
    for c in rows:
        best[c["id"]] = max(best.get(c["id"], -9.0), c["ev"])
    out = []
    for eid, g in ctx.get("games", {}).items():
        if best.get(eid, -9.0) * 100 < TENNIS_GRID_EV:
            continue
        try:
            more = tennis.slips(g, [g["sl"] - 1, g["sl"], g["sl"] + 1], [g["tl"] - 1, g["tl"], g["tl"] + 1])
        except Exception as e:  # noqa: BLE001
            print(f"tennis, other lines left out: {g['fav']} v {g['dog']} ({type(e).__name__}: {e})", file=sys.stderr)
            continue
        out += [c for c in tennis_rows(g, more, 2) if c["key"] not in asked]
    return out


LINE_BOARDS = {"cfb": {"league": "NCAAF", "sd": (14.6, 15.0), "dogml": True, "pin": False, "own": True},
               "cbb": {"league": "NCAAB", "sd": (12.0, 16.5), "dogml": False, "pin": True, "own": False}}
CBB_LINES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "public", "data", "cbb_line_correlations.json")
CFB_LINES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "public", "data", "cfb_line_correlations.json")   # 12-15
CFB_MIN_DOG = rules.get(None, "cfb", "dog_min")   # 0.10: no underdog-moneyline slips on a longer shot than this (rules.py; NBA game lines too)
CFB_MAX_FAIR = rules.get(None, "cfb", "cfb_max_fair")   # 500: a CFB slip is asked only at a fair value shorter than +500 (Max, 12-4: "FV<500"; rules.py)


def cfb_fit(points, default_sd):
    """(line, P(X > line)) pairs -> (mean, sd) of a normal by least squares on
    z. Under four points, or a fitted sd outside 8 to 22, the sd is the
    default and the mean comes from the line nearest even money."""
    pts = [(x, sgp.nppf(p)) for x, p in points if 0.08 < p < 0.92]
    if len(pts) >= 4:
        n, sx, sz = len(pts), sum(x for x, _ in pts), sum(z for _, z in pts)
        sxx, sxz = sum(x * x for x, _ in pts), sum(x * z for x, z in pts)
        b = (n * sxz - sx * sz) / ((n * sxx - sx * sx) or 1e-9)   # z = a + b x = (mu - x) / sd
        if b < 0 and 8 <= -1 / b <= 22:
            return -(sz - b * sx) / n / b, -1 / b
    x, p = min(points, key=lambda q: abs(q[1] - 0.5))
    return x + default_sd * sgp.nppf(p), default_sd


# Kalshi's college spreads and totals sit on a ladder with uneven gaps (Max, 12-9, with New Hampshire vs Marquette's:
# "Kalshi does a weird scale thing. Think we can model it out?": 20.5, 23.5, 26.5, 30.5, 35.5, 40.5 on the spread,
# 128.5, 133.5, 137.5, 141.5, 144.5 on the total), so its lines are seldom Novig's and the slip was not made. A Kalshi
# rung Novig does not list is priced off Novig's nearest tight line on the same side, moved along a normal curve of
# the margin or the total (curve_legs). Max chose, 12-9: "New slips on Kalshi rungs only": a leg on a line both list
# is priced as before. The sd's are from 18,948 CBB games in public/data/cbb_game_lines.json against their closing
# lines (12-9): the margin's is 11.0 to a 15-point spread, 11.6 to 20, 12.2 to 30 and 15.0 past it (within a cent of
# the hit rates 1 to 12 points either side of the line); the total's 16.0 (within 1 to 1.5 cents). CFB has no such
# file: its board's own sd's (LINE_BOARDS) are used.
CURVE_SD_CBB = ((0.0, 11.0), (12.0, 11.0), (17.0, 11.6), (25.0, 12.2), (35.0, 15.0))   # (|spread|, margin sd), between: a straight line
CURVE_TOT_SD_CBB = 16.0
CURVE_MAX = 8.0     # a rung more than this many points from Novig's nearest tight line is not priced off it
CURVE_RANK = 0.01   # pick ranks a curve leg as if its book were this much wider: a line both list wins a near tie


def curve_sd(league, stat, spread):
    """The sd of the margin (stat "cover") or the total ("tot") that a curve leg is moved along."""
    if league != "cbb":
        return LINE_BOARDS[league]["sd"][0 if stat == "cover" else 1]
    if stat == "tot":
        return CURVE_TOT_SD_CBB
    x = abs(spread)
    for (x0, s0), (x1, s1) in zip(CURVE_SD_CBB, CURVE_SD_CBB[1:]):
        if x <= x1:
            return s0 + (s1 - s0) * (x - x0) / (x1 - x0)
    return CURVE_SD_CBB[-1][1]


def curve_cut(stat, side, line):
    """What the leg's own score (the team's margin, the total, minus the total for an Under) must beat."""
    return line if stat == "tot" and side == "over" else -line


def curve_p(p, stat, side, line_from, line_to, sd):
    """The chance of the same leg moved from line_from (chance p) to line_to, along a normal curve of sd."""
    z = sgp.nppf(min(max(p, 1e-6), 1 - 1e-6)) + (curve_cut(stat, side, line_from) - curve_cut(stat, side, line_to)) / sd
    return sgp.ncdf(z)


def curve_legs(legs, lines, league, spread, max_spread, books=None, size=None):
    """Legs on the book's own full-game spread and total lines that Novig doesn't list (lines(stat, team) -> the
    book's lines for that team's spread, or the total's, in Novig's sign), each Novig's nearest tight leg on the same
    side moved there along the curve (curve_p). The leg carries "curve": {"nv": that leg's Novig outcome, "line",
    "sd", "ex"}, so a refresh moves the same line again (scan_kalshi.college_again).
    size(leg id) -> what is on the thinner side of the line the rung is moved from (cfb_candidates keeps it as it
    builds the legs: two_way's "sz"), for curve_blend; None, or no size: not known, the curve counts in full."""
    out, groups = [], {}
    for L in legs:
        if L["stat"] in ("cover", "tot") and not L["half"] and not L.get("sharp") and L["width"] <= max_spread + 1e-9:
            groups.setdefault((L["stat"], L["team"], L["side"]), []).append(L)
    # a line Novig lists with a wide book is no line to pick (pick holds a leg to --max-spread): the rung is moved
    # there along the curve too (12-9: Marquette -30.5, Kalshi's main line, was on Novig with a wide book, so neither
    # Novig's leg nor a curve leg could be picked, and the slip went to -35.5)
    have = {(L["stat"], L["team"], L["side"], L["line"]) for L in legs if L.get("sharp") or L["width"] <= max_spread + 1e-9}
    for (stat, team, side), g in groups.items():
        sd = curve_sd(league, stat, spread)
        for x in sorted(set(lines(stat, team) or ())):
            if (stat, team, side, x) in have:
                continue
            A = min(g, key=lambda L: (abs(L["line"] - x), L["width"]))
            if abs(A["line"] - x) > CURVE_MAX + 1e-9:
                continue
            p = curve_p(A["p"], stat, side, A["line"], x, sd)
            xb = (books(stat, team, side, x) if books else None) or []
            p, w, src = curve_blend(p, A["width"], xb, size(A["id"]) if size else None)
            text = f"{team} {'+' if x > 0 else ''}{x:g}" if stat == "cover" else f"{'Over' if side == 'over' else 'Under'} {x:g}"
            C = {k: v for k, v in A.items() if k != "ex"}
            C = {k: v for k, v in C.items() if k != "xonly"}
            C.update(id=f"{A['id']}@{x:g}", line=x, p=p, fair=sgp.american(p), text=text, width=w, curve_src=src,
                     # nv None: the line it was moved from is an exchange's own (college_own_legs), read again off "ex"
                     curve={"nv": None if A.get("xonly") else A["id"], "line": A["line"], "sd": round(sd, 2), "ex": A.get("ex"),
                            "text": A["text"], **({"by": list(A.get("fvb") or [])} if A.get("xonly") else {})})
            if src != "curve":   # the book's own book on the rung counted (the page's logos)
                C["fvb"] = sorted(set(A.get("fvb") or ["novig"]) | {b[0] for b in xb if b and b[0] in book_util.LINE_BOOKS})
            out.append(C)
    return out


def curve_blend(p, width, books, size=None):
    """(chance, width, src) of a rung: the curve's chance (Novig's line moved there, at that line's width) weighed with
    the exchanges' own books on the rung itself, [(name, bid, ask, size)] on the leg's side, by the one rule
    (book_util.depth_fair): a tight, deep Kalshi book on the rung carries it (Max, 12-9: "novig's price shouldnt
    dictate kalshi's board"). src "curve" where the curve carried it, else the book's name or "both".
    size: what is on the thinner side of the line the curve was moved from (books_size), so a rung off a thin line is
    weighed as thin beside the rung's own book (12-19: it counted in full whatever was behind it). None: not known,
    in full, as before."""
    ex = []
    for b in books:
        if not b:
            continue
        name, bid, ask = b[:3]
        bsize = b[3] if len(b) > 3 else None
        if bid is not None and ask is not None and 0 < bid < ask < 1 and depth.width(bid, ask) <= KALSHI["spread"] + 1e-9:
            ex.append((depth.width(bid, ask),) + tuple(sgp.devig_worst(ask, 1 - bid)) + (name, bsize))
    if not ex:
        return p, width, "curve"
    got = book_util.depth_fair((width, p, 1 - p, size), ex)
    return got[0], got[2], "curve" if got[3] == "novig" else got[3]


# The Novig CBB board's three-leg slips (Max, 12-12: "Let's go add 3 leg SGPs for cbb. Let's gets on novig"): legs that
# all lean the same way, near the main lines, the shape's name its three legs. Each is priced in a Gaussian copula at its
# three pairs' r's as measured on past games (cbb_line_correlations.json: "triples" names the pairs, every pair is a
# shape there, read for tonight's spread as a pair slip's is), times the triple's measured "fix": how often all three hit
# over how often the copula on those pairs says. A triple with a pair the file doesn't have is not made. Not
# both team totals with the game total (the total is all but their sum), nor a moneyline with its own spread (a cover
# is a win). Novig's board only: the other books' college boards (builds.cfb_candidates) build no triples.
# 12-14: eight more, all full game: a winner or a spread with the game total and a team total.
# CBB_TRIPLES=0 turns them off.
CBB_TRIPLES = os.environ.get("CBB_TRIPLES", "1") != "0"
CBB_TRIPLE_SHAPES = ("1h_over+over+fav_tt_over", "1h_under+under+fav_tt_under", "1h_over+over+dog_tt_over",
                     "1h_under+under+dog_tt_under", "fav_1h_cover+fav_cover+fav_tt_over",
                     "dog_1h_cover+dog_cover+fav_tt_under", "fav_1h_ml+fav_ml+fav_tt_over", "dog_1h_ml+dog_ml+dog_tt_over",
                     # 12-14 (Max, a Novig slip of Santa Clara to win, Over 153.5, Santa Clara Over 79.5: "Do we have 3 leg
                     # cbb like this on novig", "Do it"): a team to win, the game total, a team total, all full game
                     "fav_ml+over+fav_tt_over", "dog_ml+over+dog_tt_over", "fav_ml+under+dog_tt_under",
                     "dog_ml+under+fav_tt_under",
                     # the same day (QUOC -5.5, Over 167.5, Queens Over 85.5: "Like this too."): the spread in the moneyline's place
                     "fav_cover+over+fav_tt_over", "dog_cover+over+dog_tt_over", "fav_cover+under+dog_tt_under",
                     "dog_cover+under+fav_tt_under")
# College football's three-leg slips (Max, 12-15: "Do we have 3 leg CFB? If not, let's add.", then "You mean all the
# boards? And we do have real data we can build correlation with?"): the same shapes, on every book's CFB board (Kalshi,
# Polymarket, ProphetX through builds.cfb_candidates). Priced as CBB's off cfb_line_correlations.json (the same script
# with --sport cfb: ESPN's FBS finals, closing lines and halftime scores). A full-game one the file doesn't have yet is
# priced on the board's own score model (both_scores: the three legs are cuts of the same two scores); a first-half one
# isn't made without the file (the model takes the halves as unrelated, too rough for three legs). CFB_TRIPLES=0 turns
# them off.
CFB_TRIPLES = os.environ.get("CFB_TRIPLES", "1") != "0"
# The same day (Max, on measuring the three-way one for Kalshi and Polymarket: "yes"): a three-way first-half winner
# with the game moneyline and the team's total, measured with a tied half as a miss (fav_1h_win+..., dog_1h_win+...).
CFB_TRIPLE_SHAPES = CBB_TRIPLE_SHAPES + ("fav_1h_win+fav_ml+fav_tt_over", "dog_1h_win+dog_ml+dog_tt_over")
# Spread rungs a college slip is built on (Max, 12-15, UNT -12.5 the only North Texas spread on Novig's slips with -13.5
# as tight: "Why do we just do -12.5? -13.5 is also a tight spread and we have a good FV", "It just takes one MMs
# correlation to be off"). Until then a spread leg was the one rung nearest even money; now every slip with a spread in
# it (full game or first half) is built on each of the COLLEGE_SPREAD_RUNGS tight rungs nearest even (pick's own band,
# 12 points of 50%, and its order), every board and book. 2, as NBA's game lines (rules.py game_per_leg, Max 12-10:
# "That's too many" at more); 1 puts it back to one rung.
COLLEGE_SPREAD_RUNGS = max(1, int(os.environ.get("COLLEGE_SPREAD_RUNGS", "2")))


def cbb_tri(measured, shape, spread):
    """(rs, fix, n) of a CBB triple at this size of spread: its three pair r's (legs a, b, c: ab, ac, bc; cbb_r of each
    pair's shape) and its measured fix; None where the file lacks the triple or one of its pairs."""
    t = (measured.get("triples") or {}).get(shape)
    if not t or not t.get("fix"):
        return None
    got = [cbb_r(measured, pr, spread) for pr in t["pairs"]]
    if any(g is None for g in got):
        return None
    return [g["r"] for g in got], t["fix"], min(g["n"] for g in got)


def tri_pairs(measured, shape, spread):
    """(rs, fix, n) of a three-leg shape off its three pairs' own r's alone (legs a, b, c: ab, ac, bc), each read by
    cbb_r: for a shape the file measures the pairs of and not the triple (the underdog's moneyline, the game Under and
    his own total Over, which fight each other: the last pair is dog_tt_over+over turned). The fix is the file's where
    it has the triple, else 1: the copula on those pairs as it is (12-22, 7,900 FBS games: the script's own fix for that
    slip comes to 0.98; inside bands of the spread, at these r's, the three hit 1.08 times what this says, give or take
    0.04; the score model it takes the place of ran 15% over at spreads of 5 to 18). None where a pair is missing."""
    got = cbb_tri(measured, shape, spread)
    if got:
        return got
    x, y, z = shape.split("+")
    rs = [cbb_r(measured, f"{p}+{q}", spread) for p, q in ((x, y), (x, z), (y, z))]
    return None if any(g is None for g in rs) else ([g["r"] for g in rs], 1.0, min(g["n"] for g in rs))


# Against the grain (Max, 12-17, on Holy Cross +43.5 with Texas A&M's team total Over 104.5, a lead of the wide scan
# that Novig paid +684 on against a fair +585: "can we add that to the official app instead of here? make it a build
# just for novig"). The board's own pairs with one leg turned to its other side: two legs that fight each other, so a
# long price. Novig's CBB board only (kind "against"). Each is priced at minus the r of the pair the file measures
# (cbb_r). On 12-17 Novig's price on these sat within 0.05 of that r on 330 quotes and now and then well past it
# (-0.75 against -0.60 on the slip above); most rows are under fair, as the board's others. A game total with a team
# total turned (r -0.83) is not here: 16 of those quotes ran -11% to -30%.
# (The underdog's spread with his own total Under also fights, and is the board's already.) By size of spread where the
# file has a curve: the first is -0.55 at an 8-point spread and -0.73 at 35.
CBB_AGAINST = ("dog_cover+fav_tt_over", "fav_cover+fav_tt_under", "fav_cover+dog_tt_over",
               "dog_cover+fav_1h_cover", "fav_cover+dog_1h_cover", "fav_tt_over+dog_tt_under", "fav_tt_under+dog_tt_over")
# Total with the first half (Max, 12-18, on the wide scan's Over 146.5 + 1H Tulane -7.5, Mississippi Valley State @
# Tulane: Novig +436 against a fair +298, our r +0.04 and Novig's price -0.46: "Add this type of scan to CBB Novig"). The
# game total with the favourite's first-half spread, both on one side: his first-half spread with the Over, the
# underdog's with the Under (the same r, both legs turned). Novig's CBB board only (kind "h1x"). Each at its own r in
# cbb_line_correlations.json, by size of spread where the file has a curve; a game the file has no r for gets none.
# The underdog's first-half spread with the Over too (Max, 12-22, on the wide scan's Over 154.5 + 1H Indiana State
# +15.5, Indiana State @ Kansas: Novig +485 against a fair +351, our r -0.05 and Novig's price -0.46: "Add this build to
# cbb"). Its r is the first shape's with the sign turned (cbb_r). It was left out on 12-18 on the guess that Novig's r
# would be turned as well; the lead shows Novig's price fights the Over with either side, as in CBB_H1O below.
# The favourite's first-half spread with the Under is still not asked: no lead shows what Novig pays there.
CBB_H1X = ("fav_1h_cover+over", "dog_1h_cover+under", "dog_1h_cover+over")
# Shapes read off their curve by spread whatever the curve's z (Max, 12-22, on the three above: "Split up the r by
# spreads"). The curve goes from -0.04 on an even game to +0.10 on a favourite of 28 with the favourite's side, z 2.84
# where the file's own bar is 3.0, so one r (+0.017) was used at every spread. The third shape turns the first (cbb_r).
CBB_BY_SPREAD = ("fav_1h_cover+over", "dog_1h_cover+under")
# The first-half Over with a side (Max, 12-19, on three wide-scan leads: 1H Samford -2.5 + 1H Over 74.5, Wofford @
# Samford, Novig +355 against a fair +303, our r +0.01 and Novig's price -0.27; Abilene Christian ML + 1H Over 72.5,
# Novig +327 against +279, 0.00 and -0.29; Stetson +2.5 + 1H Over 72.5 in the same game, +10.2%: "Add these builds to
# Novig scan"). The first-half Over with either team's first-half spread, moneyline or spread. Novig's CBB board only
# (kind "h1o"). Each at its own r in cbb_line_correlations.json: +0.03 to +0.06 with the favourite's side, the same
# with its sign turned for the underdog's (19,243 games, one r at every spread). Both teams' sides, since the leads
# pay on the favourite's (Abilene Christian) and on the underdog's (Stetson) in one game: Novig's price fights the
# Over whichever side it is with. The first-half Under is not asked: no lead shows what Novig pays there.
CBB_H1O = ("fav_1h_cover+1h_over", "dog_1h_cover+1h_over", "fav_ml+1h_over", "dog_ml+1h_over", "fav_cover+1h_over", "dog_cover+1h_over")
# A team's first-half spread with a game team total (Max, 12-21, a Novig slip of 1H WMU +7.5 with Western Michigan's
# team total Over 21.5, Western Michigan @ Texas State, 3.40x: "Add builds to cfb", "Novig", then "Add it to cbb too"). Novig's
# CFB and CBB boards only (kind "h1c"). A team ahead of its first-half number with its own points Over (the slip is the underdog's), and with
# the other team's points Under: four shapes a game, each at its own r in the sport's file
# (cfb_line_correlations.json, cbb_line_correlations.json), only where the file measures it. Not kind "tt" (COLLEGE_DROP: the full-game team-total pairs never paid on Novig's CFB board):
# these have a first-half leg and their own kind, so the ranking and the builds' stats see them apart.
CFB_H1C = ("fav_1h_cover+fav_tt_over", "dog_1h_cover+dog_tt_over", "fav_1h_cover+dog_tt_under", "dog_1h_cover+fav_tt_under")
_CBB_TURN = {"over": "under", "under": "over", "fav_cover": "dog_cover", "dog_cover": "fav_cover", "fav_ml": "dog_ml", "dog_ml": "fav_ml",
             "fav_1h_cover": "dog_1h_cover", "dog_1h_cover": "fav_1h_cover", "1h_over": "1h_under", "1h_under": "1h_over"}


def cbb_turn(side):
    """A leg's other side by its name in a shape: "fav_tt_over" -> "fav_tt_under", "dog_cover" -> "fav_cover"; None for one not known."""
    if side in _CBB_TURN:
        return _CBB_TURN[side]
    for a_, b_ in (("_over", "_under"), ("_under", "_over")):
        if side.endswith(a_):
            return side[:-len(a_)] + b_
    return None


def cbb_r(measured, shape, spread):
    """A CBB shape's measured r at this size of spread ({"r", "n"}), or None
    for a shape that wasn't measured. Its curve by spread where the curve is
    a real change (cbb_line_correlations.py: both team totals Under falls
    from +0.37 to +0.22 at a 33-point spread; DraftKings paid more than the
    one-r fair on those, 11-17), else the all-games r. Spread bands on their
    own were tried first: four bands missed the fall and nine were noise.
    CBB_BY_SPREAD's shapes are read off their curve always."""
    v = (measured.get("shapes") or {}).get(shape)
    if not v:
        # A shape the file measures the other way round: one leg turned to its other side is the same r with its sign
        # turned (the Against the grain slips, CBB_AGAINST: the underdog's spread with the favourite's team total Over
        # is minus the r of that spread with the Under). Both legs turned is the same r.
        legs = shape.split("+") if isinstance(shape, str) else []
        if len(legs) == 2 and not getattr(cbb_r, "_turning", False):
            cbb_r._turning = True
            try:
                for a_, b_, sign in ((legs[0], cbb_turn(legs[1]), -1), (cbb_turn(legs[0]), legs[1], -1), (cbb_turn(legs[0]), cbb_turn(legs[1]), 1)):
                    for name in (f"{a_}+{b_}", f"{b_}+{a_}"):
                        got = cbb_r(measured, name, spread) if a_ and b_ else None
                        if got:
                            return {"r": round(sign * got["r"], 3), "n": got["n"]}
            finally:
                cbb_r._turning = False
        return None
    c = v.get("curve")
    if not (c and (c["used"] or shape in CBB_BY_SPREAD)):
        return v["all"]
    x = min(max(spread, c["at"][0]), c["at"][-1])
    i = min(int(x - c["at"][0]), len(c["at"]) - 2)
    r = c["r"][i] + (c["r"][i + 1] - c["r"][i]) * (x - c["at"][i])
    return {"r": round(r, 3), "n": v["all"]["n"]}


def race_r(a, b, j):
    """The Gaussian copula r that gives P(A and B) = j with P(A) = a and P(B) = b."""
    lo, hi = -0.99, 0.99
    for _ in range(30):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if sgp.joint(mid, a, b) < j else (lo, mid)
    return (lo + hi) / 2


def race_legs(eid, fav, dog, legs, mu_m, sd_m, mu_t, xs, book_of=None):
    """Each team's race to x for each x in xs (the book's), priced by the race model (race.py) at the favourite's chance
    to win (its moneyline leg: the exchanges' books devigged; with none, the margin's curve) and the total's mean (Max,
    12-9: "I don't care if that spread is tight. Right? We should be able to model it based on the spread and the
    over/under. Let's run those for p5 vs p5 teams"; which games is builds.cfb_candidates' on.races). Polymarket's own
    race books are mostly 10 to 25c wide; on the ones 10c or tighter the model was +0.1c from their middle, give or
    take 1.7c (12-9). book_of(team, x): (bid, ask, size) of that team's Yes, shown on the leg's "from" only.
    Legs of stat "race", line x; no Novig outcome (the id is the board's own, "race:"), so the one-minute refresh and
    legFair leave them alone; scan_kalshi.college_again prices them again off the moneyline it reads on ↻ and the Bet.
    Its "race": {"x", "fav" (the favourite's leg), "win", "total", "ml" (the moneyline leg's Novig outcome), "ml_ex"
    (the exchanges' books on it), "book" (Polymarket's bid and ask, or None), "cell" (the model there)}."""
    ml = next((L for L in legs if L["stat"] == "ml" and L["team"] == fav and not L["half"]), None)
    win = ml["p"] if ml else sgp.ncdf(mu_m / sd_m)
    cell = race.at(win, mu_t)
    if not cell:
        return []
    out = []
    for x in sorted(set(xs)):
        for team, f in ((fav, True), (dog, False)):
            p = race.p(cell, x, f)
            if p is None or not 0.02 < p < 0.98:
                continue
            got = book_of(team, x) if book_of else None
            out.append({"id": f"race:{eid}:{x:g}:{team}", "stat": "race", "team": team, "line": float(x), "side": "over", "half": False,
                        "p": p, "fair": sgp.american(p), "width": 0.0, "text": f"{team} race to {x:g}", "model": True,
                        "race": {"x": x, "fav": f, "win": win, "total": mu_t, "ml": ml["id"] if ml else None,
                                 "ml_ex": ml.get("ex") if ml else None, "book": list(got[:2]) if got else None, "cell": cell}})
    return out


# College kinds a book no longer asks (Max, 12-15: "Can we study plays that are never EV?", then "Go." on the list): none at +3% in the 30 days to 12-15 (the
# [builds] lines in the server's log). (book, league) -> kinds. Novig's board drops them here; another book's through
# builds.cfb_candidates' drop.
COLLEGE_DROP = {("novig", "cfb"): ("tt", "dogml"),   # team totals 148 slips, 0; the underdog's ML 52, 0 (best -2.8%)
                ("prophetx", "cbb"): ("half",)}       # the first half 601 slips, 1 (best +6.2%)


def cfb_candidates(a, listed=None, drop=None):
    """College football or basketball slips across one game's lines (see the module docstring).
    listed (builds.cfb_candidates, the other books' college boards): called once a game with its name and
    Novig markets, it returns None to leave the game out, or a test a leg must pass to be put
    on a slip (the line is on the other site too). The model is still fitted to every line."""
    board = LINE_BOARDS[a.league]
    items = novig.catalog({"league": board["league"], "eventStatus": "OPEN_PREGAME",
                           "marketType": "MONEY,SPREAD,TOTAL" + (",TEAM_TOTAL" if board["dogml"] or board["pin"] else "")
                                         + (",SPREAD_1H" if board["pin"] or board["own"] else "")
                                         + (",TOTAL_1H" if board["own"] or board["pin"] else "")
                                         + (",TEAM_TOTAL_1H" if a.league == "cfb" else "")   # a team's first half (12-17)
                                         + ",MONEY_1H"})   # the first half's moneyline, two-way (Max, 12-9: "add it everywhere, all books")
    # Pinnacle is not read (Max, 12-9: "Only FV we use pinny for is soccer"; "Everywhere should but soccer"): a CBB
    # team total or first half was Pinnacle's no-vig price, and is now Novig's own book where it is tight, as CFB's.
    # Measured leg-pair correlations by shape and size of spread
    # (scripts/cbb_line_correlations.py); a shape not in it keeps the model's r.
    measured = {}
    if a.league == "cbb" and os.path.exists(CBB_LINES):
        measured = json.load(open(CBB_LINES))
    if a.league == "cfb" and os.path.exists(CFB_LINES):
        # College football's, from 12-15 (the same script, --sport cfb): its pairs too, where the file has their shape
        measured = json.load(open(CFB_LINES))

    measured_r = lambda shape, spread: cbb_r(measured, shape, spread)   # noqa: E731
    games = {}
    for m in items:
        games.setdefault(m["eventId"], []).append(m)
    out, alts, seen_alt = [], [], set()
    feed = college_feed(a, a.league) if a.league in ("cbb", "cfb") else None   # Kalshi's and Polymarket's books on each line beside Novig's (12-9)
    if listed is not None and feed:
        # the games a book lists and Novig doesn't (12-14): the board's own where it has a start time, then Polymarket's
        games.update(college_stubs(games, [getattr(listed, "games", None), (getattr(feed, "books", None) or {}).get("polymarket")]))
    for eid, ms in games.items():
        money = next((m for m in ms if m["marketType"] == "MONEY"), None)
        name = next((m["description"].rsplit(" t", 1)[0] for m in ms if m["marketType"] == "TOTAL" and " @ " in m["description"]), None)
        ex_names = (feed(name, ms) or {}) if feed and name else {}
        tw = money and two_way(money)
        if not name:
            continue
        on = listed(name, ms) if listed else None
        if listed and not on:
            continue
        sub = {}   # Novig's subject id -> the team's short name, as the spread and moneyline spell it
        for m in ms:
            if m["marketType"] in ("MONEY", "SPREAD"):
                for o in m["outcomes"]:
                    sub[o.get("subjectId")] = o["name"] if m["marketType"] == "MONEY" else o["name"].rpartition(" ")[0]
        # Each team's full name by its short one, off Novig's team totals ("Oklahoma 80.5 TEAM_TOTAL"): the row's
        # team_names, which the Discord slip picture writes the teams in (Max, 12-8, with
        # DraftKings' "Alabama State @ Oklahoma" and "Under 79.5 | Oklahoma: Team Total Points").
        full = {m["outcomes"][0].get("subjectId"): m["description"].rsplit(" ", 2)[0] for m in ms if m["marketType"] == "TEAM_TOTAL"}
        ids = {v: k for k, v in sub.items()}
        team_names = {t: full[i] for t, i in ids.items() if t and i in full and full[i] != t}
        for t, nm in ex_names.items():   # a team with no team total on Novig: Kalshi's or Polymarket's name for it
            team_names.setdefault(t, nm)
        legs = []   # every side of every line with a fair value: Novig's two-sided book
        sizes = {}  # leg id -> what is on the thinner side of the books that priced it (not kept on the leg: the row's shape stands)
        for m in ms:
            t, typ = two_way(m), m["marketType"]
            half = typ.endswith("_1H")
            if m.get("strike") is None:   # no line to read: this market is left out, not the board (12-31)
                continue
            for i, o in enumerate(m["outcomes"]):
                L = {"id": o["outcomeId"], "line": float(m["strike"]), "side": "over", "half": half}
                if typ in ("MONEY", "MONEY_1H"):
                    L.update(stat="ml", team=o["name"], text=f"{o['name']} {'1H ' if half else ''}ML")
                elif typ in ("SPREAD", "SPREAD_1H"):
                    tm, _, ln = o["name"].rpartition(" ")
                    L.update(stat="cover", team=tm, line=float(ln), text=("1H " if half else "") + o["name"])
                elif typ in ("TOTAL", "TOTAL_1H"):
                    L.update(stat="tot", team=None, side="over" if i == 0 else "under",
                             text=f"{'1H ' if half else ''}{'Over' if i == 0 else 'Under'} {L['line']:g}")
                elif typ in ("TEAM_TOTAL", "TEAM_TOTAL_1H") and o.get("subjectId") in sub:   # (a team's first half: half True)
                    tm = sub[o["subjectId"]]
                    L.update(stat="tt", team=tm, side="over" if i == 0 else "under",
                             text=f"{tm} {'1H ' if half else ''}team total {'Over' if i == 0 else 'Under'} {L['line']:g}")
                else:
                    continue
                # Every leg is Novig's own book (pick holds it to --max-spread), and Kalshi's and
                # Polymarket's too where their feeds have it (college_feed). Until 12-9 a CBB team total or first
                # half was Pinnacle's no-vig price and Novig's book on it was never used.
                if t:
                    # On Kalshi's college board a leg is as wide as the books that priced it (Max, 12-9: "novig's price
                    # shouldnt dictate kalshi's board"): Kalshi's tight book on a line Novig is wide on makes it a leg
                    # (two_way's "w", off the live feeds). Every other board: Novig's own width, as before.
                    w = t["w"][i] if t.get("w") else t["spread"]   # (every board since 12-14, Novig's own too)
                    # fvb: the books the leg's fair came from (Novig's, and Kalshi's or Polymarket's where their feeds
                    # counted), for the page's logos (server.js nvLegBooks). Until 12-12 a college leg carried none, so
                    # its logo showed only once the one-minute refresh had priced it: a leg on a slip a pass had just
                    # found, or one the refresh had no read of, showed no logo (Max, 12-12: "No FV logo", Florida TT
                    # u89.5; FAU @ VCU 1H Under 73.5 and u157.5)
                    L.update(p=t["p"][i], fair=sgp.american(t["p"][i]), width=w, fvb=list(t["fvb"][i]))
                    sizes[L["id"]] = (t.get("sz") or (t.get("qty"),) * 2)[i]   # for a rung moved off this line (curve_legs)
                    ex_leg(L, t, i)
                else:
                    continue
                legs.append(L)
        three = bool(on is not None and getattr(on, "three_way", False))
        # The other books' boards: the lines Kalshi or Polymarket lists and Novig doesn't (or has one side of), off
        # those exchanges' own books (college_own_legs). Not Novig's board: it can't ask a line it doesn't list.
        # One table of the game's lines off all three books, whichever lists them (Max, 12-14: "matching vs Novig is
        # wrong ... always go back to the live feed we already make that combines all 3 books FVs"): the lines Novig
        # lists are already each book's on that line (two_way with college_feed); these are the lines only Kalshi or
        # Polymarket lists. The model is fitted to the whole table on every board, and each board then takes the legs
        # it lists itself (pick: on(L); Novig's own, the ones with a Novig outcome).
        xl = college_own_legs(eid, getattr(feed, "lines", None), legs, sizes) if feed else []
        h1 = {L["team"] for L in legs if L["stat"] == "ml" and L["half"]}
        # (a three-way first-half winner only on a board that lists one, and only where Novig's two-way isn't its base)
        xl = [L for L in xl if not L.get("tie_loses") or (three and L["team"] not in h1)]
        legs += xl
        if tw:
            f = 0 if tw["p"][0] >= 0.5 else 1
            fav, dog = tw["names"][f], tw["names"][1 - f]
        else:
            # No two-sided moneyline (a 30-point favourite): the favourite is
            # the side giving points on the spread nearest even money.
            sps = [t for t in (two_way(m) for m in ms if m["marketType"] == "SPREAD") if t]
            if sps:
                t = min(sps, key=lambda t: abs(t["p"][0] - 0.5) + t["spread"])
                f = 0 if t["names"][0].rpartition(" ")[2].startswith("-") else 1
                fav, dog = (t["names"][i].rpartition(" ")[0] for i in (f, 1 - f))
            else:
                # No two-sided Novig moneyline or spread: the exchanges' own (12-14), the moneyline, else the side
                # giving points on the spread nearest even money. None there either: no game.
                xm = [L for L in xl if L["stat"] == "ml" and not L["half"]]
                xs = [L for L in xl if L["stat"] == "cover" and not L["half"] and L["line"] < 0]
                top = max(xm, key=lambda L: L["p"]) if xm else min(xs, key=lambda L: abs(L["p"] - 0.5) + L["width"]) if xs else None
                teams = sorted({t for t in sub.values() if t})
                if top is None or top["team"] not in teams or len(teams) != 2:
                    continue
                fav, dog = top["team"], next(t for t in teams if t != top["team"])
        if three:
            # A book whose first-half winner has a tie that loses (Kalshi's, Polymarket's): Novig's two-way first-half
            # moneyline is the chance given no tied half, so the leg is that times (1 - TIE_1H), weighed with the
            # book's own three-way book where it is tight (on.win_books). The leg carries tie_loses, and "from" so the
            # one-minute refresh (which reads Novig's two-way book) leaves it to college_again.
            # (the tied half's chance at this game's spread, 12-15: the favourite's spread rung nearest even money)
            near = [L for L in legs if L["stat"] == "cover" and not L["half"] and L["team"] == fav and not L.get("xonly")]
            tie3 = tie_half(measured, a.league, abs(min(near, key=lambda L: abs(L["p"] - 0.5))["line"]) if near else None)[0]
            for L in legs:
                if L["stat"] == "ml" and L["half"] and not L.get("xonly"):
                    p3 = L["p"] * (1 - tie3)
                    L["tie"] = tie3   # for the refresh (scan_kalshi.college_again)
                    wb = (on.win_books(L["team"]) if getattr(on, "win_books", None) else None) or []
                    p3, w, src = curve_blend(p3, L["width"], wb, sizes.get(L["id"]))
                    if src != "curve":   # the book's own three-way book counted: its logo beside Novig's
                        L["fvb"] = sorted(set(L.get("fvb") or ["novig"]) | {b[0] for b in wb if b and b[0] in book_util.LINE_BOOKS})
                    L.update(p=p3, fair=sgp.american(p3), width=w, tie_loses=True, text=L["text"].replace("1H ML", "1H winner"),
                             **{"from": f"Novig's 1H ML less a tied half ({tie3:.1%})"})
        fit = [L for L in legs if L["width"] <= 0.05 + 1e-9 and not L["half"] and not L.get("sharp")]   # the ladders the model is fitted to
        sp = [(-L["line"], L["p"]) for L in fit if L["stat"] == "cover" and L["team"] == fav]
        to = [(L["line"], L["p"]) for L in fit if L["stat"] == "tot" and L["side"] == "over"]
        if not sp or not to:
            continue
        (mu_m, sd_m), (mu_t, sd_t) = cfb_fit(sp, board["sd"][0]), cfb_fit(to, board["sd"][1])
        if mu_t <= 0:
            continue
        if on is not None and getattr(on, "lines", None):
            # the book's own rungs Novig doesn't list, priced along the curve (curve_legs; Kalshi's, 12-9)
            legs += curve_legs(legs, on.lines, a.league, mu_m, a.max_spread, getattr(on, "books", None), sizes.get)
        if on is not None and getattr(on, "races", None) and a.league == "cbb":
            # Polymarket's race to X points (race.py; Max, 12-9: "so we'll do race to 10/15, etc, and then combo it w/
            # 1H ML and 1H spread"): each team's race on each X the book lists, priced and joined by the race model off
            # the game's moneyline and total, on the games on.races gives (power conferences: "p5 vs p5 teams")
            legs += race_legs(eid, fav, dog, legs, mu_m, sd_m, mu_t, on.races(), on.race_book)
        # The two scores: variances and covariance from the margin's and the
        # total's sd, the favourite's share of the variance from CFB_KAPPA.
        rho = min(0.6, max(0.0, CFB_KAPPA * mu_m / mu_t))
        both, cfd, diff = (sd_m ** 2 + sd_t ** 2) / 2, (sd_t ** 2 - sd_m ** 2) / 4, rho * sd_m * sd_t
        vf, vd = (both + diff) / 2, (both - diff) / 2

        def vec(L):
            """The leg as weights on (favourite's score, underdog's score), signed so it wins when that is high."""
            if L["stat"] in ("ml", "cover"):
                s = 1 if L["team"] == fav else -1
                return (s, -s)
            s = 1 if L["side"] == "over" else -1
            return (s, s) if L["stat"] == "tot" else (s, 0) if L["team"] == fav else (0, s)

        def corr(x, y):
            (a1, b1), (a2, b2) = vec(x), vec(y)
            cov = lambda p, q, r, t: p * r * vf + q * t * vd + (p * t + q * r) * cfd   # noqa: E731
            # A first-half leg sees half the game: half the variance (the two
            # halves taken as unrelated), and only that half in common with a
            # full-game leg. A first-half spread with the game's spread is 0.71.
            hx, hy = (0.5 if L["half"] else 1.0 for L in (x, y))
            return cov(a1, b1, a2, b2) * min(hx, hy) / math.sqrt(cov(a1, b1, a1, b1) * hx * cov(a2, b2, a2, b2) * hy)

        def both_scores(ls):
            """P(every leg hits) for three or more legs. They are all cuts of
            the same two scores, so their correlation matrix has no inverse
            and price.tri_joint can't take it: integrate over the first score
            and, at each value, take the stretch of the second that wins every leg."""
            l11 = math.sqrt(vf)
            l21 = cfd / l11
            l22 = math.sqrt(vd - l21 * l21)
            cuts = []
            for L in ls:
                wf, wd = vec(L)
                x, y = wf * l11 + wd * l21, wd * l22
                n = math.hypot(x, y)
                cuts.append((x / n, y / n, sgp.nppf(1 - L["p"])))   # hits when x X1 + y X2 > t
            n, tot = 2000, 0.0
            for i in range(n + 1):
                x1 = -8 + 16 * i / n
                lo, hi, ok = -math.inf, math.inf, True
                for x, y, t in cuts:
                    if abs(y) < 1e-12:
                        ok = ok and x * x1 > t
                    elif y > 0:
                        lo = max(lo, (t - x * x1) / y)
                    else:
                        hi = min(hi, (t - x * x1) / y)
                if ok and hi > lo:
                    w = 1 if i in (0, n) else 4 if i % 2 else 2
                    tot += w * math.exp(-x1 * x1 / 2) * (sgp.ncdf(hi) - sgp.ncdf(lo))
            return tot * (16 / n) / 3 / math.sqrt(2 * math.pi)

        def picks(stat, team=None, side="over", target=0.5, within=0.12, half=False):
            """Every leg of this kind the board may take, best first: nearest target, then the tighter book."""
            v = [L for L in legs if L["stat"] == stat and L["team"] == team and L["side"] == side and L["half"] == half
                 and (on(L) if on else not L.get("xonly")) and (L.get("sharp") or L["width"] <= a.max_spread + 1e-9) and abs(L["p"] - target) <= within]
            return sorted(v, key=lambda L: abs(L["p"] - target) + (0 if L.get("sharp") else L["width"])
                          + (CURVE_RANK if L.get("curve") else 0))

        def pick(stat, team=None, side="over", target=0.5, within=0.12, half=False):
            v = picks(stat, team, side, target, within, half)
            return v[0] if v else None

        def rungs(L):
            """A spread leg and the next tight rungs of the same spread (COLLEGE_SPREAD_RUNGS in all, pick's band and
            order); any other leg alone."""
            if L is None or L["stat"] != "cover":
                return [L]
            more = [x for x in picks("cover", L["team"], half=L["half"]) if x["id"] != L["id"]]
            return [L] + more[:COLLEGE_SPREAD_RUNGS - 1]
        dog_ml = pick("ml", dog, within=0.5) if board["dogml"] else None
        if dog_ml and dog_ml["p"] < CFB_MIN_DOG:
            dog_ml = None
        under, under_alt = pick("tot", side="under"), pick("tot", side="under", target=0.30, within=0.08)
        dog_tt = pick("tt", dog)
        # The underdog winning outright with the game Under, each at its measured r (cfb_line_correlations.json:
        # dog_ml+under, +0.03), the alt Under and the triple with his own total Over too (tri_pairs). Until 12-22 they
        # had no shape name and were priced off the board's score model (CFB_KAPPA, an assumption: r +0.06 to +0.15 at
        # spreads of 5 to 18), about 8% over how often the two hit in 3,700 games and 15% over on the triple.
        shapes = [("dogml", "dog_ml+under", [dog_ml, under]), ("dogml", "dog_ml+under", [dog_ml, under_alt]),
                  ("dogml", "dog_ml+under+dog_tt_over", [dog_ml, under, dog_tt]),
                  ("cover", "fav_cover+over", [pick("cover", fav), pick("tot")]), ("cover", "dog_cover+under", [pick("cover", dog), under])]
        if board["pin"] or board["own"]:
            fav_ttu, dog_ttu = pick("tt", fav, "under"), pick("tt", dog, "under")
            # The underdog covering with his own total Under: no game Under leg,
            # since those two all but force it (63.5 + 63.5 + 27.5 is under a 157.5 total).
            # Both team totals Under is asked before the underdog covering with his own total Under
            # (Max, 11-19: he likes the double Under more), so it is the one priced and alerted first.
            shapes += [("tt", "fav_tt_under+dog_tt_under", [fav_ttu, dog_ttu]), ("tt", "fav_tt_under+under", [fav_ttu, under]),
                       ("tt", "dog_cover+dog_tt_under", [pick("cover", dog), dog_ttu]),
                       ("half", "fav_1h_cover+fav_cover", [pick("cover", fav, half=True), pick("cover", fav)])]
        if board["own"]:
            shapes += [("half", "1h_under+under", [pick("tot", side="under", half=True), under])]
        # A team's first-half moneyline with its game moneyline, every college board and book (Max, 12-9: "add it
        # everywhere, all books. some MLs push, some are 3 way"). Two-way (a tied half no bet: Novig, ProphetX) is
        # measured as fav_1h_ml; three-way (a tied half loses: Kalshi, Polymarket) as fav_1h_win (cbb_line_correlations).
        hw = "win" if three else "ml"
        ml_fav, ml_dog2 = pick("ml", fav, within=0.5), pick("ml", dog, within=0.5)
        if ml_dog2 and ml_dog2["p"] < CFB_MIN_DOG:
            ml_dog2 = None
        shapes += [("half", f"fav_1h_{hw}+fav_ml", [pick("ml", fav, within=0.5, half=True), ml_fav]),
                   ("half", f"dog_1h_{hw}+dog_ml", [pick("ml", dog, within=0.5, half=True), ml_dog2])]
        if a.league == "cfb":
            # A team's first-half points (Max, 12-17: "use nba and cfb 1h team totals. lets add those into builds"), every
            # book's CFB board: Novig's TEAM_TOTAL_1H where it lists one, else Kalshi's KXNCAAF1HTEAMTOTAL and
            # Polymarket's football_team_first_half_total off their own books (college_own_legs; the other books'
            # boards). CFB_H1TT_SHAPES: each at its r in cfb_line_correlations.json (+0.39 to +0.82 on 8,000 FBS games).
            for w, tm, ml_ in (("fav", fav, ml_fav), ("dog", dog, ml_dog2)):
                tto, ttu = pick("tt", tm, half=True), pick("tt", tm, "under", half=True)
                shapes += [("h1tt", f"{w}_1h_tt_over+{w}_tt_over", [tto, pick("tt", tm)]),
                           ("h1tt", f"{w}_1h_tt_under+{w}_tt_under", [ttu, pick("tt", tm, "under")]),
                           ("h1tt", f"{w}_1h_tt_over+1h_over", [tto, pick("tot", half=True)]),
                           ("h1tt", f"{w}_1h_tt_under+1h_under", [ttu, pick("tot", side="under", half=True)]),
                           ("h1tt", f"{w}_1h_tt_over+over", [tto, pick("tot")]),
                           ("h1tt", f"{w}_1h_tt_under+under", [ttu, under]),
                           ("h1tt", f"{w}_1h_tt_over+{w}_1h_cover", [tto, pick("cover", tm, half=True)]),
                           ("h1tt", f"{w}_1h_tt_over+{w}_cover", [tto, pick("cover", tm)]),
                           ("h1tt", f"{w}_1h_tt_over+{w}_ml", [tto, ml_]),
                           # (the first-half moneyline first: Novig's void on a tied half reads it there, row's void)
                           ("h1tt", f"{w}_1h_{hw}+{w}_1h_tt_over", [pick("ml", tm, within=0.5, half=True), tto])]
        if listed is None:
            # A team's first-half spread with a game team total (CFB_H1C): Novig's boards only (CFB and CBB), only
            # where the sport's file measures the shape
            by = {"fav_1h_cover": pick("cover", fav, half=True), "dog_1h_cover": pick("cover", dog, half=True),
                  "fav_tt_over": pick("tt", fav), "dog_tt_over": pick("tt", dog),
                  "fav_tt_under": pick("tt", fav, "under"), "dog_tt_under": pick("tt", dog, "under")}
            shapes += [("h1c", sh, [by[x] for x in sh.split("+")]) for sh in CFB_H1C if measured_r(sh, abs(mu_m))]
        if board["pin"]:
            # College basketball, 12-8 (Max: "add what you can."): every other shape cbb_line_correlations.json
            # measures, each at its own r. The Overs of the team-total slips above, the favourite covering with his own
            # total Over, the underdog's first-half spread with his spread, the first-half total with the game's
            # (Novig's own first-half book, as the first-half spread's), and the underdog winning outright with his own
            # total Over (+0.55; the moneyline with the game total is -0.01, not asked). An underdog moneyline
            # shorter than CFB_MIN_DOG is left out, as on the CFB board.
            fav_tto, dog_tto, over = pick("tt", fav), dog_tt, pick("tot")
            ml_dog = pick("ml", dog, within=0.5)
            if ml_dog and ml_dog["p"] < CFB_MIN_DOG:
                ml_dog = None
            shapes += [("tt", "fav_tt_over+dog_tt_over", [fav_tto, dog_tto]), ("tt", "fav_tt_over+over", [fav_tto, over]),
                       ("tt", "dog_tt_under+under", [dog_ttu, under]), ("tt", "dog_tt_over+over", [dog_tto, over]),
                       ("tt", "fav_cover+fav_tt_over", [pick("cover", fav), fav_tto]),
                       ("tt", "dog_ml+dog_tt_over", [ml_dog, dog_tto]),
                       ("half", "dog_1h_cover+dog_cover", [pick("cover", dog, half=True), pick("cover", dog)]),
                       ("half", "1h_under+under", [pick("tot", side="under", half=True), under]),
                       ("half", "1h_over+over", [pick("tot", half=True), over])]
            if listed is None and a.league == "cbb":
                # Against the grain (CBB_AGAINST): Novig's board only, the pairs above with one leg turned
                fav_c, dog_c = pick("cover", fav), pick("cover", dog)
                by = {"fav_cover": fav_c, "dog_cover": dog_c, "fav_tt_over": fav_tto, "fav_tt_under": fav_ttu, "dog_tt_over": dog_tto,
                      "dog_tt_under": dog_ttu, "fav_1h_cover": pick("cover", fav, half=True), "dog_1h_cover": pick("cover", dog, half=True)}
                shapes += [("against", sh, [by[x] for x in sh.split("+")]) for sh in CBB_AGAINST]
                # Total with the first half (CBB_H1X): Novig's board only, only where the file measures the shape
                by.update({"over": over, "under": under})
                shapes += [("h1x", sh, [by[x] for x in sh.split("+")]) for sh in CBB_H1X if measured_r(sh, abs(mu_m))]
                # The first-half Over with a side (CBB_H1O): Novig's board only, only where the file measures the shape
                by.update({"1h_over": pick("tot", half=True), "fav_ml": ml_fav, "dog_ml": ml_dog})
                shapes += [("h1o", sh, [by[x] for x in sh.split("+")]) for sh in CBB_H1O if measured_r(sh, abs(mu_m))]
            if CBB_TRIPLES and listed is None and a.league == "cbb":
                # three legs each (CBB_TRIPLE_SHAPES), each the same leg the pair slips above take: Novig's board only
                h1o, h1u = pick("tot", half=True), pick("tot", side="under", half=True)
                fav_c, dog_c = pick("cover", fav), pick("cover", dog)
                fav_h1c, dog_h1c = pick("cover", fav, half=True), pick("cover", dog, half=True)
                fav_h1m, dog_h1m = pick("ml", fav, within=0.5, half=True), pick("ml", dog, within=0.5, half=True)
                shapes += [("triple", "1h_over+over+fav_tt_over", [h1o, over, fav_tto]),
                           ("triple", "1h_under+under+fav_tt_under", [h1u, under, fav_ttu]),
                           ("triple", "1h_over+over+dog_tt_over", [h1o, over, dog_tto]),
                           ("triple", "1h_under+under+dog_tt_under", [h1u, under, dog_ttu]),
                           ("triple", "fav_1h_cover+fav_cover+fav_tt_over", [fav_h1c, fav_c, fav_tto]),
                           ("triple", "dog_1h_cover+dog_cover+fav_tt_under", [dog_h1c, dog_c, fav_ttu]),
                           ("triple", "fav_1h_ml+fav_ml+fav_tt_over", [fav_h1m, ml_fav, fav_tto]),
                           ("triple", "dog_1h_ml+dog_ml+dog_tt_over", [dog_h1m, ml_dog, dog_tto]),
                           ("triple", "fav_ml+over+fav_tt_over", [ml_fav, over, fav_tto]),
                           ("triple", "dog_ml+over+dog_tt_over", [ml_dog, over, dog_tto]),
                           ("triple", "fav_ml+under+dog_tt_under", [ml_fav, under, dog_ttu]),
                           ("triple", "dog_ml+under+fav_tt_under", [ml_dog, under, fav_ttu]),
                           ("triple", "fav_cover+over+fav_tt_over", [fav_c, over, fav_tto]),
                           ("triple", "dog_cover+over+dog_tt_over", [dog_c, over, dog_tto]),
                           ("triple", "fav_cover+under+dog_tt_under", [fav_c, under, dog_ttu]),
                           ("triple", "dog_cover+under+fav_tt_under", [dog_c, under, fav_ttu])]
        if CFB_TRIPLES and a.league == "cfb":
            # three legs each (CFB_TRIPLE_SHAPES), each the same leg the pair slips above take: every book's CFB board
            fav_tto, dog_tto, over = pick("tt", fav), pick("tt", dog), pick("tot")
            fav_ttu, dog_ttu = pick("tt", fav, "under"), pick("tt", dog, "under")
            h1o, h1u = pick("tot", half=True), pick("tot", side="under", half=True)
            fav_c, dog_c = pick("cover", fav), pick("cover", dog)
            fav_h1c, dog_h1c = pick("cover", fav, half=True), pick("cover", dog, half=True)
            fav_h1m, dog_h1m = pick("ml", fav, within=0.5, half=True), pick("ml", dog, within=0.5, half=True)
            shapes += [("triple", "1h_over+over+fav_tt_over", [h1o, over, fav_tto]),
                       ("triple", "1h_under+under+fav_tt_under", [h1u, under, fav_ttu]),
                       ("triple", "1h_over+over+dog_tt_over", [h1o, over, dog_tto]),
                       ("triple", "1h_under+under+dog_tt_under", [h1u, under, dog_ttu]),
                       ("triple", "fav_1h_cover+fav_cover+fav_tt_over", [fav_h1c, fav_c, fav_tto]),
                       ("triple", "dog_1h_cover+dog_cover+fav_tt_under", [dog_h1c, dog_c, fav_ttu]),
                       # (a three-way first-half winner, Kalshi's and Polymarket's, is named fav_1h_win: its own
                       # measured triple, a tied half a miss)
                       ("triple", f"fav_1h_{hw}+fav_ml+fav_tt_over", [fav_h1m, ml_fav, fav_tto]),
                       ("triple", f"dog_1h_{hw}+dog_ml+dog_tt_over", [dog_h1m, ml_dog2, dog_tto]),
                       ("triple", "fav_ml+over+fav_tt_over", [ml_fav, over, fav_tto]),
                       ("triple", "dog_ml+over+dog_tt_over", [ml_dog2, over, dog_tto]),
                       ("triple", "fav_ml+under+dog_tt_under", [ml_fav, under, dog_ttu]),
                       ("triple", "dog_ml+under+fav_tt_under", [ml_dog2, under, fav_ttu]),
                       ("triple", "fav_cover+over+fav_tt_over", [fav_c, over, fav_tto]),
                       ("triple", "dog_cover+over+dog_tt_over", [dog_c, over, dog_tto]),
                       ("triple", "fav_cover+under+dog_tt_under", [fav_c, under, dog_ttu]),
                       ("triple", "dog_cover+under+fav_tt_under", [dog_c, under, fav_ttu])]
        gone = COLLEGE_DROP.get(("novig", a.league), ()) if drop is None and listed is None else (drop or ())
        shapes = [s for s in shapes if s[0] not in gone]
        # each spread leg on its next tight rungs too (COLLEGE_SPREAD_RUNGS): a slip a rung, the first the one it was
        shapes = [(k, sh, list(ls2)) for k, sh, ls in shapes for ls2 in itertools.product(*(rungs(L) for L in ls))]
        for L in [x for x in legs if x["stat"] == "race" and (not on or on(x))]:
            # each team's race with its own first-half spread, and with its own first-half moneyline where the board
            # has that leg (Max, 12-9: "combo it w/ 1H ML and 1H spread")
            mine = "fav" if L["team"] == fav else "dog"
            shapes += [("race", f"{mine}_race+{mine}_1h_cover", [L, pick("cover", L["team"], half=True)]),
                       ("race", f"{mine}_race+{mine}_1h_ml", [L, pick("ml", L["team"], within=0.5, half=True)])]

        def race_pair(ls):
            """(r, joint) of a race leg with a first-half spread or moneyline, off the model's cell the race leg was
            priced at (race.py): the spread at the model's r with the first-half margin; the moneyline at the r the
            model's own chances of the race with that team ahead at the half give. A first-half moneyline where a
            level half pushes (Novig's two-way) is the model's chances given no level half; one where it loses
            (L["tie_loses"], a three-way book's) the chances as they are. The r is then put on the legs' own chances
            (the first-half moneyline is the exchanges' price, not the model's). None for any other pair."""
            x, y = ls if ls[0]["stat"] == "race" else ls[::-1]
            cell, f = x["race"]["cell"], x["race"]["fav"]
            if y["stat"] == "cover" and y["half"]:
                r = race.r_h1_spread(cell, x["line"], y["team"] == x["team"])
                return (r, sgp.joint(r, x["p"], y["p"])) if r is not None else None
            if y["stat"] == "ml" and y["half"]:
                ahead = y["team"] == fav
                jm = race.h1_joint(cell, x["line"], f, ahead)
                pr, tie = race.p(cell, x["line"], f), cell["h1"]["tie"]
                lead = cell["h1"]["fav" if ahead else "dog"]
                if jm is None or pr is None:
                    return None
                if not y.get("tie_loses"):   # given no level half
                    jm, pr, lead = jm / (1 - tie), (pr - race.h1_joint(cell, x["line"], f, ahead, 1.0) + jm) / (1 - tie), lead / (1 - tie)
                if not (0 < pr < 1 and 0 < lead < 1):
                    return None
                r = race_r(pr, lead, jm)
                return r, sgp.joint(r, x["p"], y["p"])
            return None

        def row(kind, shape, ls):
            rc = race_pair(ls) if kind == "race" else None   # a race with a first-half leg: (r, joint) off the model
            if kind == "race" and not rc:
                return None   # a race pair the model has no r for: not made
            R = [[1.0 if i == j else (rc[0] if rc else corr(x, y)) for j, y in enumerate(ls)] for i, x in enumerate(ls)]
            seen = measured_r(shape, abs(mu_m)) if shape and len(ls) == 2 and not rc else None
            if seen:
                R[0][1] = R[1][0] = seen["r"]
            tri = cbb_tri(measured, shape, abs(mu_m)) if kind == "triple" else \
                tri_pairs(measured, shape, abs(mu_m)) if kind == "dogml" and len(ls) == 3 else None
            if kind == "triple" and not tri and a.league == "cfb" and not any(L["half"] for L in ls):
                # A full-game CFB triple the file doesn't measure (no file yet): the board's own score model, where
                # all three legs are cuts of the same two scores (both_scores, exact on the model). Carried as the
                # model's three pair r's and the fix that takes the copula on them to the model's joint, so every
                # refresh prices it as a measured one.
                rs = [round(corr(ls[0], ls[1]), 3), round(corr(ls[0], ls[2]), 3), round(corr(ls[1], ls[2]), 3)]
                jm, cop = both_scores(ls), tri_safe([L["p"] for L in ls], rs)
                if not (priceable(jm) and priceable(cop)):
                    return None
                tri = (rs, jm / cop, None)   # (the r's as the row keeps them: a refresh at the same legs gives jm again)
            if kind == "triple" and not tri:
                return None   # a triple the file has no r's for: not made
            if tri:
                rs, fix, n3 = tri
                R = [[1.0, rs[0], rs[1]], [rs[0], 1.0, rs[2]], [rs[1], rs[2], 1.0]]
                seen = {"n": n3} if n3 else None
            j = (rc[1] if rc else sgp.joint(R[0][1], ls[0]["p"], ls[1]["p"]) if len(ls) == 2
                 else min(tri_safe([L["p"] for L in ls], rs) * fix, min(L["p"] for L in ls)) if tri else both_scores(ls))
            void = None
            h1 = [L for L in ls if L["stat"] == "ml" and L["half"] and not L.get("tie_loses")]
            if NOVIG_VOID and listed is None and len(h1) == 1 and ls[0] is h1[0] and shape and shape.split("+")[0] in ("fav_1h_ml", "dog_1h_ml"):
                # Novig's two-way first-half moneyline: a tied half voids it and the slip pays its price times the leg's
                # fair market value if the rest win (NOVIG_VOID, above). j so far is the chance given no tied half.
                # Carried in j (a pair's refresh reads its r back out of j) and in a triple's tri_fix, so the
                # minute's refresh, the reprice and the pages keep it. Novig's board only: ProphetX's rule on a
                # tied half is not known.
                t, rest = tie_half(measured, a.league, abs(mu_m))
                k = rest.get(shape.split("+", 1)[1]) or 1.0
                others = ls[1]["p"] if len(ls) == 2 else sgp.joint(rs[2], ls[1]["p"], ls[2]["p"])
                q, v = min(k * others, 0.999), NOVIG_PUSH_FMV or ls[0]["p"]
                jv = (1 - t) * j + t * q * v
                void = {"tie": round(t, 4), "pays": round(v, 4), "rest": round(q, 4), "j_no_tie": round(j, 6)}
                if tri:
                    tri = (tri[0], tri[1] * jv / j, tri[2])
                j = jv
            return {"key": ",".join(L["id"] for L in ls), "tier": 9, "player": name, "id": eid, "team": board["league"],
                    "starts": ms[0]["startsTs"], "legs": [dict(L) for L in ls], "kind": kind, "shape": shape, **({"void": void} if void else {}),
                    "label": " · ".join(L["text"] for L in ls), "forced": False,
                    "r": min(R[i][k] for i in range(len(ls)) for k in range(i)), "j": j,
                    "devig_r": sgp.devig_r(j, ls[0]["p"], ls[1]["p"]) if len(ls) == 2 else None,
                    "sharp": sum(1 for L in ls if L.get("sharp")), **({"games": seen["n"]} if seen else {}),
                    "rough": any(L["width"] > novig.MAX_SPREAD + 1e-9 for L in ls if not L.get("sharp")),
                    **({"team_names": team_names} if team_names else {}),
                    **({"model": True, "curve": True} if any(L.get("curve") for L in ls) else {}),   # a leg off the curve: marked *
                    # a triple's pair r's and fix: every refresh prices it again the same way (refair's tri_safe x tri_fix,
                    # legFair.js moveJoint's three-leg rule)
                    **({"rs": [round(r, 3) for r in tri[0]], "tri_fix": tri[1]} if tri else {})}

        def beside(L):
            """The same leg on the next line each way (one easier, one
            harder), where that line has a fair value too."""
            v = [x for x in legs if x["id"] != L["id"] and not x.get("xonly") and all(x[k] == L[k] for k in ("stat", "team", "side", "half"))
                 and (x.get("sharp") or x["width"] <= a.max_spread + 1e-9) and ALT_P[0] <= x["p"] <= ALT_P[1]]
            near = lambda xs: [min(xs, key=lambda x: abs(x["line"] - L["line"]))] if xs else []   # noqa: E731
            return near([x for x in v if x["p"] > L["p"]]) + near([x for x in v if x["p"] < L["p"]])
        for kind, shape, ls in shapes:
            if any(L is None for L in ls) or len({L["id"] for L in ls}) < len(ls):
                continue
            c = row(kind, shape, ls)
            if c is None:
                continue
            out.append(c)
            # The same slip with one leg moved a line (Max, 11-16: U88 + U74
            # paid +230 where U88 + U76 paid +225; Novig's price doesn't move
            # with the line the way the fair value does). Asked only when the
            # slip itself comes back near fair (--alt-gate), see scan().
            if board["pin"] and a.alts and len(ls) == 2:
                for i, L in enumerate(ls):
                    for x in beside(L):
                        v = row(kind, shape, [x if k == i else y for k, y in enumerate(ls)])
                        if v["key"] not in seen_alt:
                            seen_alt.add(v["key"])
                            alts.append(dict(v, alt=c["key"], alt_of=c["label"]))
        if listed is None:
            # The forced slips (forced_total_slips), Novig's own board only: each team's two tight team-total lines
            # nearest even money, the game's Over on any book. The r of the two totals is the file's both-Overs shape
            # (fav_tt_over+dog_tt_over) at this spread, else the board's score model (corr); an Over with the other
            # team's Under is its negative.
            tts = [L for L in legs if L["stat"] == "tt" and not L["half"] and not L.get("xonly") and not L.get("curve")
                   and L["width"] <= a.max_spread + 1e-9 and 0.2 <= L["p"] <= 0.8]
            tots = [L for L in legs if L["stat"] == "tot" and L["side"] == "over" and not L["half"] and not L.get("xonly")]

            def tt_r(A, C):
                seen2 = measured_r("fav_tt_over+dog_tt_over", abs(mu_m))
                r = seen2["r"] if seen2 else corr(dict(A, side="over"), dict(C, side="over"))
                return r * (1 if A["side"] == C["side"] else -1)
            base = {"tier": 9, "player": name, "id": eid, "team": board["league"], "starts": ms[0]["startsTs"], "kind": "tt",
                    "sharp": 0, **({"team_names": team_names} if team_names else {})}
            for shape, ls, rr in forced_total_slips(tts, tots, tt_r, unders=a.league == "cfb"):
                out.append(forced_total_row(base, ls, rr, shape))
    out.sort(key=lambda c: c["starts"])
    if a.league == "cfb":
        # No long shots in college football (Max, 12-4: "Remove long shots (+500) from ever fetching for CFB. FV<500"):
        # a slip whose fair value is +500 or longer is never asked, on Novig or on the Kalshi, Polymarket and ProphetX
        # CFB boards (builds.cfb_candidates builds theirs from this list). Before the cut, so none takes a place.
        short = lambda c: sgp.american(c["j"]) < CFB_MAX_FAIR   # noqa: E731
        out, alts = [c for c in out if short(c)], [v for v in alts if short(v)]
    out = out[:a.max] if a.max else out
    keys = {c["key"] for c in out}
    return out + [v for v in alts if v["alt"] in keys and v["key"] not in keys], {}


NBA_LINES = os.path.join(HERE, "..", "..", "..", "public", "data", "nba_line_correlations.json")
NBA_TEAM = {"GS": "GSW", "NY": "NYK", "SA": "SAS", "NO": "NOP", "UTAH": "UTA", "WSH": "WAS"}   # the data's (ESPN's) code -> Novig's
NBA_TEAM_STATS = ("pts", "reb", "ast", "tpm", "pra")
NBA_MIN_GAMES = 400        # a spread band with fewer games than this uses the all-games r
NBA_MIN_MINUTES = rules.get(None, "nba", "line_minutes")   # 20.0: the prop + line r's are measured on players at 20+ minutes a game: nobody under it is asked (rules.py)
# A player's prop with a game line: the line in the data -> (kind on the page, the leg, whose).
NBA_PROP_LINES = {"cover": ("cover", "cover", "mine"), "h1cover": ("h1cover", "h1cover", "mine"), "tt": ("tt", "tt", "mine"),
                  "opp_tt": ("tt", "tt", "theirs"), "over": ("over", "tot", None), "h1over": ("h1over", "h1tot", None)}


def nba_season_avg(p, stat):
    """His average of the stat (PRA: the three added) in his latest season, or over every season in the data where he
    has under 5 games in it (as his minutes are read); None where the data has none."""
    now = (p.get("by_season") or {}).get(str(p.get("latest_season"))) or {}
    src = now if (now.get("games") or 0) >= 5 else p
    v = [src.get(f"{s}_mean") for s in (("pts", "reb", "ast") if stat == "pra" else (stat,))]
    return None if any(x is None for x in v) else sum(v)


def nba_role(stat, row, p=None):
    """The average that picks his role in the data. Roles there are season averages, so it is his own (p: his row of
    nba_correlations.json) since 12-22: it was read off the line, and Obi Toppin (11.3 a game) at Over 14.5 took the
    15 to 20 scorers' r with his team +10.5, +0.27 for +0.18. Measured on the box scores, a 10 to 15 scorer at a 14.5
    line on a 6+ point underdog reads +0.22, as at his own median line (+0.21); a 15 to 20 scorer +0.28.
    With no average, off the line: his expected count tonight. Points and PRA: his main line + 0.5. The
    low counts (rebounds, assists, threes): the Poisson mean whose chance of
    clearing the line is the Over's fair value, since a 2.5 threes line at
    +150 is a 2.3-a-game shooter and one at -110 a 2.9."""
    avg = nba_season_avg(p, stat) if p else None
    if avg is not None:
        return avg
    if stat in ("pts", "pra"):
        return row["line"] + 0.5
    need, lo, hi = math.floor(row["line"]) + 1, 0.01, 60.0
    for _ in range(40):
        mu = (lo + hi) / 2
        term = cdf = math.exp(-mu)
        for k in range(1, need):
            term *= mu / k
            cdf += term
        lo, hi = (mu, hi) if 1 - cdf < row["fo"] else (lo, mu)
    return (lo + hi) / 2


def nba_prop_r(T, stat, avg, ev, my_spread):
    """(the fitted r, the r to price at, player-games behind it) between a
    player's Over at about his median and a game line going his team's way,
    for a player averaging `avg` on a team with this spread (negative:
    favoured): the role's straight-line fit of r on the spread, and that
    fit less one standard error (toward unrelated). (None, None, 0) with no
    such role."""
    for e in T["props"]:
        if e["stat"] == stat and e["ev"] == ev and e["min"] <= avg < e["max"]:
            f = e["fit"]
            x = max(f["lo"], min(f["hi"], my_spread))
            r = f["a"] + f["b"] * x
            se = math.hypot(f["a_se"], (x - f["x0"]) * f["b_se"])
            return r, math.copysign(max(abs(r) - se, 0.0), r), e["all"]["n"]
    return None, None, 0

def leg_fair(m, t, i, L, who, away, home, ex_rows, max_spread):
    """{p, fair, width, and where a book besides Novig's priced it: src, lk} of one NBA Team board
    game-line leg (outcome i of Novig's market m, t its two_way), or None where nothing prices it: game_lines.price,
    the rule every book's NBA game-line board prices a leg by. Before 12-4 a leg was Novig's book, and a team total
    with a wide Novig book was Pinnacle's alone."""
    import game_lines
    stat, other = L["stat"], (home if who == away else away) if who else None
    line = L["line"] if stat.endswith("cover") or stat.endswith("tot") or stat.endswith("tt") else 0.0
    cs = game_lines.cands(stat, who, other, line, L["side"])
    nv = game_lines.novig_nv(m, i, two_way) if t else None
    return game_lines.price(cs, nv, ex_rows, max_spread)


def nba_pick(g, k):
    """The game's leg of this kind nearest 50/50, within rules.py's game_near (13 points; a moneyline: the only one), or None."""
    v = [L for L in g["legs"].get(k, []) if "ml" in k[0] or abs(L["p"] - 0.5) <= rules.get(None, "nba", "game_near")]
    return min(v, key=lambda L: abs(L["p"] - 0.5) + L["width"]) if v else None


# A game-line shape in the data is asked where its measured r is at least this (and every NBA_GAME_SHAPES): rules.py's
# game_r, 0 since 12-8 (Max: "Just don't want to miss plays like this where correlation is .04 or something but priced
# way off"; his was Kalshi's BKN moneyline with the Under, r +0.07). It was 0.30. Every book's NBA game-line board.
NBA_SHAPE_R = rules.get(None, "nba", "game_r")


def nba_line_games(a):
    """Every NBA game not started, off Novig's catalog: {event id: {name, fav, dog, spread (the favorite's, 0.0 where its
    main line is too far off even), starts, legs: {(stat, "fav" | "dog" | None, side): [leg]}}}, each leg's fair value
    leg_fair's. The NBA Team board's, and price_slips' for a bet no board has."""
    items = novig.catalog({"league": "NBA", "eventStatus": "OPEN_PREGAME",
                           "marketType": "MONEY,SPREAD,TOTAL,TEAM_TOTAL,SPREAD_1H,TOTAL_1H,MONEY_1H,TEAM_TOTAL_1H"})
    import game_lines
    # the prediction markets' books on every NBA game line, read once a pass (Max, 12-4: "We don't have to just use
    # pinny now for FVs. We have Pikkit linked. And all the PMs"; of those, only the PMs since 12-9: no Pinnacle
    # and no Pikkit book): leg_fair
    ex = game_lines.exchanges(books=game_lines.PRICED) if items and os.environ.get("NBA_GAME_PM", "1") != "0" else []
    for b, why in game_lines.ERRORS.items():
        print(f"{b} not read for the game lines ({why})", file=sys.stderr)
    # the moneyline and spread a game is admitted and sized by: off all three exchanges, as the legs are (12-14; a
    # game with no tight Novig spread was left out whole though each leg is priced by the blend)
    feed_blend(items, "nba", a)
    by_event = {}
    for m in items:
        by_event.setdefault(m["eventId"], []).append(m)
    games = {}   # event id -> {name, fav, dog, spread, starts, legs: {(stat, whose, side): [leg]}}
    for eid, ms in by_event.items():
        name = next((m["description"].rsplit(" t", 1)[0] for m in ms if m["marketType"] == "TOTAL" and " @ " in m["description"]), None)
        money = next((t for t in (two_way(m) for m in ms if m["marketType"] == "MONEY") if t), None)
        sps = [t for t in (two_way(m) for m in ms if m["marketType"] == "SPREAD") if t and t["spread"] <= a.max_spread + 1e-9]
        if not name or not money or not sps:
            continue
        f = 0 if money["p"][0] >= 0.5 else 1
        fav, dog = money["names"][f], money["names"][1 - f]
        main = min(sps, key=lambda t: (abs(t["p"][0] - 0.5) + t["spread"], -t["volume"]))
        spread = abs(main["strike"]) if main["p"][0] <= 0.75 else 0.0
        away, _, home = name.partition(" @ ")
        sub, full = {}, {}   # Novig's subject id -> the team's code; code -> full name
        for m in ms:
            if m["marketType"] == "MONEY":
                sub.update({o.get("subjectId"): o["name"] for o in m["outcomes"]})
        for m in ms:
            if m["marketType"] == "TEAM_TOTAL" and m["outcomes"][0].get("subjectId") in sub:
                full[sub[m["outcomes"][0]["subjectId"]]] = m["description"].rsplit(" ", 2)[0]
        # (a team with no team-total market on Novig has no full name here: its code alone. `[full[away]] * (away in full)`
        # read full[away] first, and the whole pass stopped with KeyError 'SAS', 12-2.)
        ex_rows = game_lines.for_game(ex, (away, home), ms[0]["startsTs"]) if ex else {}
        legs = {}
        for m in ms:
            t, typ = two_way(m), m["marketType"]
            h1 = "h1" if typ.endswith("_1H") else ""
            if m.get("strike") is None:   # no line to read: this market is left out, not the board (12-31)
                continue
            for i, o in enumerate(m["outcomes"]):
                L = {"id": o["outcomeId"], "line": float(m["strike"]), "side": "over"}
                if typ.startswith("MONEY"):
                    k = (h1 + "ml", "fav" if o["name"] == fav else "dog", "over")
                    L.update(stat=h1 + "ml", text=f"{o['name']} {'1H ' if h1 else ''}moneyline")
                elif typ.startswith("SPREAD"):
                    tm, _, ln = o["name"].rpartition(" ")
                    k = (h1 + "cover", "fav" if tm == fav else "dog", "over")
                    L.update(stat=h1 + "cover", line=float(ln), text=o["name"] + (" 1H" if h1 else ""))
                elif typ.startswith("TOTAL"):
                    side = "over" if i == 0 else "under"
                    k = (h1 + "tot", None, side)
                    L.update(stat=h1 + "tot", side=side, text=f"{name}{' 1H' if h1 else ''} {side.capitalize()} {L['line']:g}")
                elif typ.startswith("TEAM_TOTAL") and o.get("subjectId") in sub:   # (TEAM_TOTAL_1H: a team's first half, 12-17)
                    tm, side = sub[o["subjectId"]], "over" if i == 0 else "under"
                    k = (h1 + "tt", "fav" if tm == fav else "dog", side)
                    L.update(stat=h1 + "tt", side=side, text=f"{tm}{' 1H' if h1 else ''} team total {side.capitalize()} {L['line']:g}")
                else:
                    continue
                who = o["name"] if typ.startswith("MONEY") else tm if typ.startswith("SPREAD") or typ.startswith("TEAM_TOTAL") else None
                fair = leg_fair(m, t, i, L, who, away, home, ex_rows, a.max_spread)
                if not fair:
                    continue
                L.update(fair)
                legs.setdefault(k, []).append(L)
        games[eid] = {"name": name, "fav": fav, "dog": dog, "spread": spread, "starts": ms[0]["startsTs"], "legs": legs}
    return games


def nba_team_candidates(d, by, a):
    """NBA Team board (--league nba --kind team): slips with a game line in
    them. A game line's fair value is leg_fair's: Novig's, Kalshi's and
    Polymarket's books on the same line (the sportsbooks' side, Pikkit's
    and Pinnacle's, is out since 12-9).

    props: a player's main-line Over (points, or points + rebounds +
    assists) with a game line on the side that goes with it, and his Under
    with the other side: his team's spread, the game total, his team's
    total (builds.nba_star_lines). The r is league-wide for a player of
    his average on a team with tonight's spread (nba_line_correlations.json),
    asked where the fitted |r| is at least nba_builds.STAR_R (0.10); every
    player at 20+ minutes a game, every pairing, Over and Under.

    game: NBA_GAME_SHAPES across each game's own lines, at each shape's
    measured r for the game's size of spread."""
    import builds as B
    T = json.load(open(NBA_LINES))
    games = nba_line_games(a)

    def row(g, eid, ls, r, n, kind, who, pid, **more):
        j = sgp.joint(r, ls[0]["p"], ls[1]["p"])
        return dict({"key": ",".join(L["id"] for L in ls), "tier": 2, "player": who, "id": pid, "team": "NBA", "starts": g["starts"],
                     "legs": [dict(L) for L in ls], "kind": kind, "label": " · ".join(L["text"] for L in ls), "r": r, "j": j,
                     "forced": False, "devig_r": sgp.devig_r(j, ls[0]["p"], ls[1]["p"]), "games": n,
                     "sharp": sum(1 for L in ls if L.get("src")),
                     "rough": any(L["width"] > novig.MAX_SPREAD + 1e-9 for L in ls)}, **more)

    out = []
    if a.team in ("all", "game"):
        for eid, g in games.items():
            for shape, ls, r, n in B.nba_game_shapes(g, T, per_leg=rules.get("novig", "nba", "game_per_leg"), book="novig"):   # 0: every line within 13 points (rules.py; 1 until 12-8)
                c = row(g, eid, ls, r, n, "game", g["name"], eid, shape=shape)
                at = [k for k, L in enumerate(ls) if L.get("stat") == "h1ml"]
                if len(at) == 1:
                    # a two-way first-half moneyline: Novig's void on a tied half (void_fold; Max, 12-15: "Yes"), at
                    # the file's tied-half numbers for tonight's spread
                    t, rest = tie_half(T, "nba", g["spread"])
                    c = void_fold(c, at[0], t, rest.get(shape.split("+")[1 - at[0]] if shape.count("+") == 1 else ""))
                out.append(c)
            # The forced slips (forced_total_slips): both teams' totals Over with the game Over at their sum, at the
            # file's both-Overs r for tonight's spread. (No Over + Under shape: an NBA game total is never at one
            # team's line.)
            both = cbb_r(T, "fav_tt_over+dog_tt_over", g["spread"])
            if both:
                tts = [dict(L, team=w) for w in ("fav", "dog") for L in g["legs"].get(("tt", w, "over"), [])
                       if L["width"] <= a.max_spread + 1e-9 and 0.2 <= L["p"] <= 0.8]
                tots = g["legs"].get(("tot", None, "over"), [])
                base = {"tier": 3, "player": g["name"], "id": eid, "team": "NBA", "starts": g["starts"], "kind": "game",
                        "games": both["n"], "sharp": 0}
                for shape, ls, rr in forced_total_slips(tts, tots, lambda A, C: both["r"], unders=False):
                    out.append(forced_total_row(base, [{k: v for k, v in L.items() if k != "team"} for L in ls], rr, shape))
    if a.team in ("all", "props"):
        # The best players' builds (nba_builds: star_spread, star_total; Max, 12-4: "Spread with best player", "Total
        # with best players", each team's best "By tonight's points line"). His points or PRA main line with his team's
        # spread, or with the game total or his team's total (every player at 20+ minutes since 12-8; the top scorer
        # and the top two until then): his Over with the side
        # that goes with it, his Under with the other. Asked at the line data's r for his role and tonight's spread
        # where |r| is nba_builds.STAR_R or more. Until 12-4 this was any player at r 0.42 or better, the spread only:
        # 2 slips that night.
        markets = novig.fetch("NBA", NBA_TEAM_STATS)
        key = {novig.norm(n): n for n in by}
        seen = []   # (player, his game, his team, his ladder) for everyone with lines tonight
        for nm in sorted({novig.player_name(m) for m in markets}):
            p = by.get(key.get(novig.norm(nm)))
            eid = novig.event_of(markets, nm)   # the game his ladder is read from (the sooner of two)
            g = games.get(eid)
            team = p and NBA_TEAM.get(p.get("team_abbr"), p.get("team_abbr"))
            if not g or team not in (g["fav"], g["dog"]):
                continue   # no lines for his game, or he has changed teams since the data was built
            now = (p.get("by_season") or {}).get(str(p.get("latest_season"))) or {}
            if ((now if now.get("games", 0) >= 5 else p).get("min_mean") or 0) < NBA_MIN_MINUTES:
                # A bench player's numbers go the other way in a blowout (he
                # plays the fourth quarter): Novig quoted Collier's PRA with
                # Utah +15.5 as if they moved apart, 11-13.
                continue
            _, rows = novig.ladder(markets, nm)
            kalshi_blend(nm, rows, a.max_spread)
            seen.append((p, eid, g, team, rows))
        def pts_line(rows):   # his points main line tonight, or None
            ok = [r for r in rows.get("pts", []) if usable(r, a.max_spread)]
            return main_line(ok)["line"] if ok else None
        lines = [((eid, team), p["athlete_id"], pts_line(rows)) for p, eid, g, team, rows in seen]
        best = {n: nba_builds.best_players(lines, n) for n in (nba_builds.STAR_SPREAD_N, nba_builds.STAR_TOTAL_N)}
        builds = tuple(b for b in (("star_spread", nba_builds.STAR_SPREAD_N, ("cover",)), ("star_total", nba_builds.STAR_TOTAL_N, ("over", "tt"))) if b[0] not in nba_builds.DROPPED)   # Best players + total off since 12-10
        for p, eid, g, team, rows in seen:
            me, them = ("fav", "dog") if team == g["fav"] else ("dog", "fav")
            my_spread = -g["spread"] if me == "fav" else g["spread"]
            for build, n_best, evs in builds:
                if p["athlete_id"] not in best[n_best].get((eid, team), []):
                    continue
                mains = {}   # his main line of each stat, within near_even of 50%
                for s in nba_builds.STAR_STATS:
                    ok = [r for r in rows.get(s, []) if usable(r, a.max_spread)]
                    if ok and abs(main_line(ok)["fo"] - 0.5) <= rules.get("novig", "nba", "near_even"):
                        mains[s] = main_line(ok)

                def lleg(ev, way, g=g, me=me, them=them):
                    _, stat, whose = NBA_PROP_LINES[ev]
                    who = {"mine": me, "theirs": them}.get(whose)
                    if stat in ("cover", "h1cover"):
                        return nba_pick(g, (stat, who if way > 0 else {"fav": "dog", "dog": "fav"}[who], "over"))
                    return nba_pick(g, (stat, who, "over" if way > 0 else "under"))

                def his(s, over, mains=mains):
                    la = leg(s, mains[s], over)
                    la["text"] = leg_text(la)
                    return la
                # the one builder every book runs (builds.nba_star_lines)
                out += B.nba_star_lines(BOOK.name, p, {s: nba_role(s, m, p) for s, m in mains.items()}, his, evs, T, my_spread, lleg,
                                             lambda la, lb, r, n, ev, fit, g=g, eid=eid, p=p, team=team, my_spread=my_spread, build=build:
                                             row(g, eid, [la, lb], r, n, NBA_PROP_LINES[ev][0], p["name"], p["athlete_id"], team=team,
                                                 role=True, line=ev, spread=my_spread, fit_r=abs(fit), build=build))
    out.sort(key=lambda c: (c["starts"], -c["j"] / (c["legs"][0]["p"] * c["legs"][1]["p"])))
    return out[:a.max] if a.max else out


def candidates(markets, d, by, a):
    """(every 2-leg combo worth a quote, in quoting order; {player id: (player,
    his main-line rows by stat)} for the 3-leg pass)."""
    import builds
    key = {novig.norm(n): n for n in by}
    t1, dds, rest, ctx, ddm = [], [], [], {}, []
    for nm in sorted({novig.player_name(m) for m in markets}):
        p = by.get(key.get(novig.norm(nm), ""))
        if not p:
            continue
        _, rows = novig.ladder(markets, nm)
        kalshi_blend(nm, rows, a.max_spread)
        tight = {s: [r for r in rows.get(s, []) if usable(r, a.max_spread)] for s in STATS}
        main = {s: main_line(v) for s, v in tight.items() if v}
        # A stat whose real main line has a wide book has no main line here:
        # the nearest tight line can be a far milestone (Grant, 11-19: 10.5
        # points 5.5c wide, so 20+ points at +856 was taken as his main line
        # and asked with his threes, a ladder slip on the NBA board).
        drop_far(main, rows)
        starts = min((r["starts"] for v in rows.values() for r in v), default=None)
        # No slip on a player whose chance of 7+ points is under --pts-floor (rules.py; Max, 12-8: "Novig and px, use
        # 7"): Novig's own book on 6.5 where tight, else shifted from his points main line, held inside 6.5's book.
        # He is left out of every build here, teammates and three-leg slips too (ctx), as on Kalshi's board.
        if getattr(a, "pts_floor", 0):
            line = a.pts_floor_line - 0.5
            row = next((r for r in rows.get("pts", []) if r["line"] == line), None)
            got = floor_chance(p, a.pts_floor_line, row["fo"] if row and usable(row, a.max_spread) else None,
                               (main["pts"]["line"], main["pts"]["fo"]) if "pts" in main else None,
                               (row or {}).get("bid"), (row or {}).get("ask"))
            if got is not None and got < a.pts_floor - 1e-9:
                continue
        p = tonight(p, rows, a.max_spread)   # his minutes tonight, for the r's below and the three legs (ctx)
        ctx[p["athlete_id"]] = (p, main, starts)
        # the Usage swap's two rungs a leg (nba_swap_candidates): his main line and the tight line nearest even on its
        # other side (Max, 12-15: "Why didn't we also use [10+]?", Jokic's 9+ assists the main line at 54%, 10+ at 37%)
        NBA_RUNGS[p["athlete_id"]] = {s_: two_rungs(tight[s_], main[s_], s_) for s_ in ("ast", "pts") if s_ in main}

        def combo(tier, r, la, lb):
            r = max(-0.95, min(0.95, r + price.line_shift(la, lb)))   # where the lines sit (price.line_shift)
            same = la["side"] == lb["side"]
            # k threes are 3k points: a threes Over that forces the points
            # Over makes the parlay just the threes leg.
            forced = (same and la["stat"] == "pts" and lb["stat"] == "tpm" and la["side"] == "over"
                      and 3 * (math.floor(lb["line"]) + 1) > la["line"])
            j = min(la["p"], lb["p"]) if forced else sgp.joint(r if same else -r, la["p"], lb["p"])
            return {"key": f"{la['id']},{lb['id']}", "tier": tier, "player": p["name"], "id": p["athlete_id"],
                    "team": p.get("team_abbr") or "", "starts": starts, "legs": [la, lb],
                    "label": f"{leg_text(la)} · {leg_text(lb)}", "r": r, "j": j, "forced": forced,
                    "devig_r": sgp.devig_r(j, la["p"], lb["p"]),
                    "rough": max(la["width"], lb["width"]) > novig.MAX_SPREAD + 1e-9}

        if a.tier in (0, 1) and "pts" in main and "tpm" in main:
            r = price.shrunk_r(d, by, p, "pts", "tpm")[0]
            if r > 0:
                P, T = main["pts"], main["tpm"]
                threes = [T] + beside([x for x in rows.get("tpm", []) if usable(x, a.alt_spread)], T)
                # the one Points + Threes builder every book runs (builds.nba_pts_threes): his main points line with
                # his main threes line, and with the threes lines beside it on --scope all
                t1 += builds.nba_pts_threes(BOOK.name, {"pts": [leg("pts", P, 1)], "tpm": [leg("tpm", t, 1) for t in threes if t is T or a.scope == "all"]},
                                            r, lambda r, la, lb, first, forced, combo=combo: dict(combo(1, r, dict(la), dict(lb)), main=first))
        # Novig's own double-double market with his points main line (Max,
        # 11-30: the slip he was looking at, Doncic's double-double with 35+
        # points). One slip a player who has a tight double-double book whose
        # fair value is --dd-leg or better. The leg is that book's fair
        # value and its r with points is the double-double's own (dd.py).
        # Not held back by his Points + Threes price.
        # Asked only with --ddm: Novig's app prices these slips, but its keyless
        # quote refused all seven tried 11-30 (Doncic's and Kessler's
        # double-double with points, rebounds and threes lines: "400 Invalid
        # parlay combination"), so a pass would only list them as not priced.
        if a.ddm and "pts" in main:
            dq = next((q for q in rows.get("dd", []) if usable(q, a.max_spread) and "over" in q["ids"]), None)
            if dq and a.dd_leg - 1e-9 <= dq["fo"] <= 1 - a.dd_leg + 1e-9:
                c = combo(9, price.shrunk_r(d, by, p, "pts", "dd", main["pts"]["fo"])[0], leg("pts", main["pts"], 1), leg("dd", dq, 1))
                c["legs"][1]["text"] = leg_text(c["legs"][1])
                ddm.append(dict(c, ddm=True))
        if a.tier == 0 and a.dd:
            for x, y in (("pts", "reb"), ("pts", "ast"), ("reb", "ast")):
                rx = next((q for q in rows.get(x, []) if q["line"] == 9.5 and "over" in q["ids"]), None)
                ry = next((q for q in rows.get(y, []) if q["line"] == 9.5 and "over" in q["ids"]), None)
                if not rx or not ry or x not in main or y not in main or min(main[x]["line"], main[y]["line"]) < 5.5:
                    continue
                try:
                    c = combo(7, price.shrunk_r(d, by, p, x, y)[0], shifted(p, x, rx, main[x]), shifted(p, y, ry, main[y]))
                except (ValueError, ZeroDivisionError, OverflowError):
                    continue
                c.update(model=True, dd=True, fix=1.0, devig_r=None)
                dds.append(c)
        # Triple-doubles for the players who threaten one (rebounds and assists
        # main lines both 5.5+): 10+ rebounds, 10+ assists and points at the
        # lowest line listed from 10+, then the next two lines up, no higher
        # than his main line.
        if a.tier == 0 and a.dd and all(k in main for k in ("pts", "reb", "ast")) \
                and min(main["reb"]["line"], main["ast"]["line"]) >= 5.5:
            rr = next((q for q in rows["reb"] if q["line"] == 9.5 and "over" in q["ids"]), None)
            ra = next((q for q in rows["ast"] if q["line"] == 9.5 and "over" in q["ids"]), None)
            pts = [q for q in rows["pts"] if 9.5 <= q["line"] <= max(main["pts"]["line"], 9.5) and "over" in q["ids"]][:3]
            if rr and ra and pts:
                rpr, rpa, rra = (price.shrunk_r(d, by, p, x, y)[0] for x, y in (("pts", "reb"), ("pts", "ast"), ("reb", "ast")))
                for pq in pts:
                    try:
                        legs = [shifted(p, "pts", pq, main["pts"]), shifted(p, "reb", rr, main["reb"]), shifted(p, "ast", ra, main["ast"])]
                        j = price.tri_joint([L["p"] for L in legs], [[1, rpr, rpa], [rpr, 1, rra], [rpa, rra, 1]])
                    except (ValueError, ZeroDivisionError, OverflowError):
                        continue
                    dds.append({"key": ",".join(L["id"] for L in legs), "tier": 8, "player": p["name"], "id": p["athlete_id"],
                                "team": p.get("team_abbr") or "", "starts": starts, "legs": legs,
                                "label": " · ".join(leg_text(L) for L in legs), "r": min(rpr, rpa, rra), "j": j,
                                "forced": False, "devig_r": None, "model": True, "td": True, "fix": 1.0,
                                "rough": max(L["width"] for L in legs) > novig.MAX_SPREAD + 1e-9})
        # His other pairs, at main lines: the one builder every book runs (builds.nba_pairs). Max's cuts (11-10): no
        # Points + Assists or Rebounds + Assists, and Points + Rebounds only for big men; none has paid in any test
        # (rules.py's pair_cut, 1 on Novig). With --pr (Max, 11-19: Points + Rebounds is back on the NBA board, for
        # every player and not big men alone; Burries, a guard, 10+ points with 6+ rebounds on Kalshi: Novig paid the
        # same for that slip and this board never asked): main lines, r at --pr-r or better as on Kalshi NBA, and not
        # held back by his Points + Threes price (`pr`: the quoting loop's gate). Each leg at --pr-leg or better,
        # Kalshi NBA's floor: a "main line" is the tight book nearest even money, and where only a far line is tight
        # that is a long shot (Burries the same evening: 20+ points at 8%, the one tight book on his ladder).
        rest += builds.nba_pairs(BOOK.name, p, {s: [leg(s, main[s], 1)] for s in STATS if s in main},
                                 lambda x, y, p=p: price.shrunk_r(d, by, p, x, y)[0], a,
                                 lambda r, la, lb, first, kind, combo=combo: dict(combo(2, r, dict(la), dict(lb)), **({"pr": True} if kind else {})),
                                 big=big(p), pr=(a.pr_r, a.pr_leg) if a.pr and a.tier in (0, 1, 2) else None, plain=a.tier in (0, 2))
    t1.sort(key=lambda c: -c["r"])
    # Most lift over independent legs first: that's where a price can be off.
    rest.sort(key=lambda c: -c["j"] / (c["legs"][0]["p"] * c["legs"][1]["p"]))
    dds.sort(key=lambda c: -c["j"])
    ddm.sort(key=lambda c: -c["j"] / (c["legs"][0]["p"] * c["legs"][1]["p"]))
    seen = {c["key"] for c in t1 + rest}
    out = t1 + rest + ddm + [c for c in dds if c["key"] not in seen]
    return (out[:a.max] if a.max else out), ctx


def dd_hold(cands, markets, d, by, a):
    """A player's 10+ points, rebounds and assists legs held to his double-double's market, as the Kalshi board
    holds its own (price.dd_reconcile; builds.dd_setup). Max, 12-5: Zach Edey's "10+ PTS · 10+ REB" (tier 7,
    the two 10+ lines shifted from his main lines) at fair +567, sent to Discord at +23.6% on Polymarket, with
    Kalshi's double-double at 13 / 14. For a man who never gets 10 assists those are one event: his 10+ lines
    made 15.2% and the market 13.3%. The lower one prices it.
    The market is priced off Novig's double-double book and Kalshi's by the one rule (builds.pick_leg, Kalshi's read
    public, once a pass), from builds.DD_OTHER_MIN (10%). His 10+ chances are price.dd_parts' (Novig's 10+
    line where tight, else shifted), the r's of his three stats the board's own. Where the market is the lower,
    each 10+ leg's chance inside a slip is the lower of its own and the reconciled one, and the slip's chance is
    scaled by what that does to its joint at its r, so a row's fix or cap stays as it was. Two-leg Over slips of
    one player only; the leg is still shown at its own fair value and the row says why (dd_held). A refresh
    carries the hold at the r the row's joint implies (refair). Not held: three legs.
    ProphetX's pairs too since 12-28 (scan_prophetx.candidates and its requote; Max: "Make both").
    Returns the players (ids) whose double-double's market was read and laid against his 10+ lines."""
    import scan_kalshi as K
    read = set()

    def holdable(c):
        return (len(c["legs"]) == 2 and c.get("r") is not None and not c.get("kind") and " + " not in str(c.get("player") or "")
                and all(L["side"] == "over" for L in c["legs"]) and not any(L["stat"] == "dd" for L in c["legs"])
                and any(L["stat"] in price.DD_PARTS and L["line"] == 9.5 for L in c["legs"]))
    mine = [c for c in cands if holdable(c)]
    if not mine:
        return read
    try:
        kd = K.kalshi_props(getattr(a, "before", None), K.DD_SERIES)
    except (SystemExit, Exception) as e:  # noqa: BLE001  Kalshi unread: Novig's double-double book alone
        print(f"Kalshi's double-double markets were not read ({e})", file=sys.stderr)
        kd = {}
    try:
        nvdd = markets if getattr(a, "ddm", False) else novig.fetch(stats=("dd",))   # (--ddm: the pass read them already)
    except (SystemExit, Exception) as e:  # noqa: BLE001
        print(f"Novig's double-double markets were not read ({e})", file=sys.stderr)
        nvdd = []
    b = argparse.Namespace(**dict(vars(a), lo=K.DD_OTHER_MIN, hi=1 - 1e-6, kalshi_spread=getattr(a, "kalshi_spread", rules.get("novig", "nba", "book_spread"))))
    key = {novig.norm(n): n for n in by}
    by_player = {}
    for c in mine:
        by_player.setdefault(c["id"], []).append(c)
    for cs in by_player.values():
        p = by.get(key.get(novig.norm(cs[0]["player"]), ""))
        if not p:
            continue
        try:
            dd_rows = novig.ladder(nvdd, p["name"])[1].get("dd", []) if nvdd else []
            dd_rows = [q for q in dd_rows if live_books.same_start(q.get("starts"), cs[0].get("starts"))]   # his game on the slips (12-22)
            there = kd.get(novig.norm(p["name"]))
            if there and there["stats"].get("dd") and abs(there["starts"] - (cs[0].get("starts") or 0)) <= K.SAME_GAME_S * 1000:
                L = K.pick_leg("dd", there["stats"]["dd"], dd_rows, b)
                mkt = L["p"] if L else None
            else:   # no Kalshi market for this game: Novig's own book where it is tight
                q = next((q for q in dd_rows if usable(q, a.max_spread) and q.get("fo") is not None), None)
                mkt = q["fo"] if q and K.DD_OTHER_MIN - 1e-9 <= q["fo"] < 1 else None
            if mkt is None:
                continue
            pair = {}
            p = tonight(p, novig.ladder(markets, p["name"])[1], a.max_spread)

            def rfun(x, y, p=p, pair=pair):
                k = tuple(sorted((x, y), key=price.ORDER.index))
                if k not in pair:
                    pair[k] = price.shrunk_r(d, by, p, *k)[0]
                return pair[k]
            if any(rfun(x, y) is None for x, y in itertools.combinations(price.DD_PARTS, 2)):
                continue
            _, rows = novig.ladder(markets, p["name"])
            tens, _ = price.dd_parts(p, p["name"], rows, a.max_spread)
            _, fitted, note = price.dd_reconcile(mkt, tens, rfun)
        except (KeyError, TypeError, ValueError, ZeroDivisionError, OverflowError) as e:
            print(f"{cs[0]['player']}: his double-double hold was not worked out ({e})", file=sys.stderr)
            continue
        read.add(cs[0]["id"])
        for c in cs:
            ps = [L["p"] for L in c["legs"]]
            hp = [min(L["p"], fitted[L["stat"]]) if L["stat"] in price.DD_PARTS and L["line"] == 9.5 else L["p"] for L in c["legs"]]
            if hp == ps:
                continue
            if c.get("forced"):
                j = min(hp)
            else:
                j = c["j"] * sgp.joint(c["r"], *hp) / sgp.joint(c["r"], *ps)
            c.update(j=min(j, c["j"]), dd_held=note, dd_mkt=round(mkt, 4))
            if c.get("devig_r") is not None:
                c["devig_r"] = sgp.devig_r(c["j"], *ps)
    return read


# What a steals, blocks or steals + blocks leg is asked with. Points + rebounds + assists (Max, 12-1: "blocks
# + PRA and steals + PRA, since more minutes") is the stat that follows his minutes most closely, so it has
# the highest r's with these: steals + blocks +0.19 on average, steals +0.16, blocks +0.10.
STOCK_HI = rules.get("novig", "nba", "hi")   # 0.85: the top of a Steals + Blocks leg's fair value (its floor is --stock-leg)


def stock_candidates(markets, d, by, a):
    """NBA Steals + Blocks (--kind stocks; Max, 12-1: add steals / blocks and steals + blocks): a
    player's steals, blocks or steals + blocks Over with his points, rebounds, assists, threes or
    points + rebounds + assists Over at its main line, and steals with blocks (stock_pairs); and
    for a big man, points + rebounds + blocks as three legs (stock_trios). Novig's own books on these are 20c
    to 50c wide, so a stock leg is the line's fair value off Kalshi's book where that is inside
    KALSHI["spread"] (two_books, held inside Novig's bid and ask), on every line whose fair value is
    --stock-leg (30%) to 85%; a line Kalshi does not list, or has no tight book on, has no leg. The
    r's are small (+0.03 to +0.22, shrunk toward players of his minutes: nba_correlations.json), so
    a slip is asked only at --stock-r (0.15) or better, each player's --per best by lift (--per 0 since 12-8: every one)."""
    import builds
    key = {novig.norm(n): n for n in by}
    out = []
    for nm in sorted({novig.player_name(m) for m in markets}):
        p = by.get(key.get(novig.norm(nm), ""))
        if not p:
            continue
        _, rows = novig.ladder(markets, nm)
        kalshi_blend(nm, rows, a.max_spread)
        tight = {s: [r for r in rows.get(s, []) if usable(r, a.max_spread) and "over" in r["ids"]] for s in builds.STOCK_WITH + price.STOCKS}
        main = {s: main_line(tight[s]) for s in builds.STOCK_WITH if tight[s]}
        drop_far(main, rows)   # a far milestone is not his main line (candidates)
        ok = lambda r: a.stock_leg - 1e-9 <= r["fo"] <= STOCK_HI   # noqa: E731
        stocks = {s: [leg(s, r, 1) for r in tight[s] if ok(r)] for s in price.STOCKS}
        others = {s: [leg(s, main[s], 1)] for s in main if ok(main[s])}
        starts = min((r["starts"] for v in rows.values() for r in v), default=None)
        for r, la, lb in builds.stock_pairs(d, by, p, stocks, others, a.stock_r, a.per):
            j = sgp.joint(r, la["p"], lb["p"])
            out.append({"key": f"{la['id']},{lb['id']}", "tier": 2, "player": p["name"], "id": p["athlete_id"],
                        "team": p.get("team_abbr") or "", "starts": starts, "legs": [la, lb], "kind": "stocks",
                        "label": f"{leg_text(la)} · {leg_text(lb)}", "r": r, "j": j, "forced": False,
                        "devig_r": sgp.devig_r(j, la["p"], lb["p"]),
                        "rough": max(la["width"], lb["width"]) > novig.MAX_SPREAD + 1e-9})
        for rs, ls in builds.stock_trios(d, by, p, stocks, others):   # a big man's points + rebounds + blocks
            try:
                c = builds.stock_trio_row(rs, ls, [leg_text(L) for L in ls])
            except (ValueError, ZeroDivisionError, OverflowError):
                continue
            out.append(dict(c, player=p["name"], id=p["athlete_id"], team=p.get("team_abbr") or "", starts=starts,
                            rough=max(L["width"] for L in ls) > novig.MAX_SPREAD + 1e-9))
    out.sort(key=lambda c: -c["j"] / math.prod(L["p"] for L in c["legs"]))
    return out[:a.max] if a.max else out


# Two teammates' points Overs. Measured unrelated across the league (+0.02, see
# nba_mate_candidates), but priced at -0.05 since 11-18 (Max's number): one pair can sit well
# off the league's number and its own history is too short to say (Maxey +
# Embiid: points r -0.14 on 47 games together, both 25+ in 34% of them against
# 39% as unrelated legs), and the slip's whole edge is this one number. -0.05
# is a margin for that, not a measurement.
NBA_MATE_R = -0.05
NBA_MATE_MIN = rules.get(None, "nba", "mate_pts")   # 14.5: the second scorer's points line is at least this (rules.py; every book)


def two_sides(ra, rb, unders):
    """The sides a two-player slip is asked on: Over + Over, and Under + Under with unders where both lines have an
    Under (Max, 12-7: NBA player props Unders; Novig prices two players' Unders, not one player's)."""
    return (1, -1) if unders and ra["ids"].get("under") and rb["ids"].get("under") else (1,)


def nba_mate_candidates(markets, ctx, unders=False):
    """NBA teammates: each team's two highest points lines, Over + Over.
    Measured on four seasons of box scores (each player's line his median
    over his previous 15 games, 20+ minutes): a team's top two scorers both
    go Over as often as unrelated legs would, r +0.02 on 6,578 team-games
    (two-sigma range -0.03 to +0.06), the same at 20+ and 24+ points a game.
    Pairs don't differ from one another by more than chance (204 pairs with
    40+ games together: their r's spread 0.17, what 78 games each gives by
    itself), so every pair is priced at one number, NBA_MATE_R (the measured r
    less one standard error until 11-18; -0.05 since, see above). Novig prices many of them as if one scorer's night cost
    the other's: 11-16, 16 teams, its quotes implied r -0.05 at the median
    and -0.12 to -0.15 on Jokic + Murray, Davis + Young and Maxey + Brown,
    +6% to +10% against unrelated legs and the same on a second ask.
    Opposing stars it prices about right (8 slips, median -2.7%), and one
    player's Over + Under came back -6% to -30% (6 slips): neither is asked."""
    event = {}   # the game each player's ladder was read from (novig.event_of: the sooner of two, none for a shared name)
    for nm in sorted({novig.player_name(m) for m in markets}):
        event.setdefault(novig.norm(nm), novig.event_of(markets, nm))
    import builds
    teams = {}   # (game, team): the data's team can be out of date, so two teammates must also be in the same game
    for p, main, starts in ctx.values():
        ev = event.get(novig.norm(p["name"]))
        if "pts" in main and p.get("team_abbr") and ev:
            # his "legs": his main points row, made a leg on each side below
            teams.setdefault((ev, p["team_abbr"]), []).append((p, main["pts"]["line"], [main["pts"]], starts))
    last = lambda p: p["name"].split(" ", 1)[-1]   # noqa: E731
    out = []
    for (_, team), ps in teams.items():
        def mate(A, B, ra, rb, first, team=team):
            (pa, _, _, starts), (pb, *_) = A, B
            got = []
            for side in two_sides(ra, rb, unders):   # Under + Under at the same r: the copula's r gives both
                la, lb = leg("pts", ra, side), leg("pts", rb, side)
                j = sgp.joint(NBA_MATE_R, la["p"], lb["p"])
                got.append({"key": f"{la['id']},{lb['id']}", "tier": 2, "player": f"{pa['name']} + {pb['name']}",
                            "id": f"{pa['athlete_id']}+{pb['athlete_id']}", "team": team, "starts": starts, "legs": [la, lb], "kind": "mates",
                            "label": f"{last(pa)} {leg_text(la)} · {last(pb)} {leg_text(lb)}", "r": NBA_MATE_R, "j": j, "forced": False,
                            "devig_r": sgp.devig_r(j, la["p"], lb["p"]),
                            "rough": max(la["width"], lb["width"]) > novig.MAX_SPREAD + 1e-9, **({"under": True} if side < 0 else {})})
            return got
        out += builds.nba_mates(ps, mate)   # the team's top two (every book's builder)
    return out


def nba_feed_candidates(markets, ctx, pairs=None, unders=False):
    """Passer + scorer (nba_builds "feed"; Max, 12-7: "Yes. Build"): a passer's assists Over with the points Over of a
    teammate he feeds 1.5+ assists a game (nba_builds.feed_pairs), each at his main line, at the pairing's r
    (nba_builds.FEED_TIERS: 0.12 at 2+ a game, 0.08 at 1.5 to 2). Both must be in tonight's same game, as teammates."""
    pairs = nba_builds.feed_pairs() if pairs is None else pairs
    if not pairs:
        return []
    event = {}   # the game each player's ladder was read from, as nba_mate_candidates
    for nm in sorted({novig.player_name(m) for m in markets}):
        event.setdefault(novig.norm(nm), novig.event_of(markets, nm))
    last = lambda p: p["name"].split(" ", 1)[-1]   # noqa: E731
    out = []
    for (a_id, b_id), (r, rate) in pairs.items():
        if a_id not in ctx or b_id not in ctx:
            continue
        (pa, ma, starts), (pb, mb, _) = ctx[a_id], ctx[b_id]
        ev = event.get(novig.norm(pa["name"]))
        if "ast" not in ma or "pts" not in mb or not ev or ev != event.get(novig.norm(pb["name"])):
            continue
        for side in two_sides(ma["ast"], mb["pts"], unders):   # his assists Under with the scorer's points Under, same r
            la, lb = leg("ast", ma["ast"], side), leg("pts", mb["pts"], side)
            j = sgp.joint(r, la["p"], lb["p"])
            out.append({"key": f"{la['id']},{lb['id']}", "tier": 2, "player": f"{pa['name']} + {pb['name']}",
                        "id": f"{pa['athlete_id']}+{pb['athlete_id']}", "team": pa.get("team_abbr") or "", "starts": starts,
                        "legs": [la, lb], "kind": "feed", "build": "feed", "feeds": rate,
                        "label": f"{last(pa)} {leg_text(la)} · {last(pb)} {leg_text(lb)}", "r": r, "j": j, "forced": False,
                        "devig_r": sgp.devig_r(j, la["p"], lb["p"]),
                        "rough": max(la["width"], lb["width"]) > novig.MAX_SPREAD + 1e-9, **({"under": True} if side < 0 else {})})
    return out


def nba_split_candidates(markets, ctx, big=None):
    """Teammates split (nba_builds "split"; Max, 12-15: "we need to build the correlation first, and then check the
    bigs ones. have to limit it to not add 10,000 new combos"): two teammates' same stat, for the pairs with the
    biggest r this season alone (nba_builds.split_big: 15 a stat off public/data/nba_teammate_correlations.json), each
    at his main line, two ways: opposite ways where their r is below 0, the same way above it (split_sides), at the
    shrunk r less nba_builds.SPLIT_SE against the slip (split_copula). Both must be in tonight's same game."""
    big = nba_builds.split_big() if big is None else big
    if not big:
        return []
    event = {}   # the game each player's ladder was read from, as nba_mate_candidates
    for nm in sorted({novig.player_name(m) for m in markets}):
        event.setdefault(novig.norm(nm), novig.event_of(markets, nm))
    last = lambda p: p["name"].split(" ", 1)[-1]   # noqa: E731
    by = {str(k): v for k, v in ctx.items()}
    out = []
    for q in big:
        if q["a"] not in by or q["b"] not in by:
            continue
        (pa, ma, starts), (pb, mb, _) = by[q["a"]], by[q["b"]]
        st, ev = q["stat"], event.get(novig.norm(pa["name"]))
        if st not in ma or st not in mb or not ev or ev != event.get(novig.norm(pb["name"])):
            continue
        if pa.get("team_abbr") != pb.get("team_abbr"):   # one of them traded since the file was made: not teammates tonight
            continue
        ra, rb = ma[st], mb[st]
        for sa, sb in nba_builds.split_sides(st, q["rs"]):
            if not ra["ids"].get("over" if sa > 0 else "under") or not rb["ids"].get("over" if sb > 0 else "under"):
                continue
            la, lb = leg(st, ra, sa), leg(st, rb, sb)
            r = nba_builds.split_copula(q["rs"], sa, sb)
            j = sgp.joint(r, la["p"], lb["p"])
            if not priceable(j):
                continue
            out.append({"key": f"{la['id']},{lb['id']}", "tier": 2, "player": f"{pa['name']} + {pb['name']}",
                        "id": f"{pa['athlete_id']}+{pb['athlete_id']}", "team": pa.get("team_abbr") or "", "starts": starts, "legs": [la, lb],
                        "kind": "split", "build": "split", "split_r": q["rs"], "split_games": q.get("n"), "split_own": q.get("r"),
                        "label": f"{last(pa)} {leg_text(la)} · {last(pb)} {leg_text(lb)}", "r": r, "j": j, "forced": False,
                        "devig_r": sgp.devig_r(j, la["p"], lb["p"]),
                        "rough": max(la["width"], lb["width"]) > novig.MAX_SPREAD + 1e-9})
    return out


NBA_RUNGS = {}   # {player id: {"ast" | "pts": [main row, the other rung]}}, filled by candidates()


def two_rungs(rows, main, stat=None):
    """His main-line row and one more tight rung: the two lines a Usage swap leg is asked on. Points: the nearest of
    Kalshi's milestones (20+, 25+, 30+: a line ending .5 a point under a five) within five points, where his main line
    is not one (Max, 12-15: "a rung up [as] for Kalshi. Esp going from like 22 to 25? Don't really care about 7 to 10").
    Otherwise the tight line nearest even on the other side of 50% from his main (the nearest where there is none),
    as Kalshi's second milestone (Jokic's 9+ assists main at 54%, 10+ at 37%)."""
    rest = [r for r in rows if r is not main and r["line"] != main["line"]]
    if not rest:
        return [main]
    if stat == "pts":
        five = [r for r in rest if abs((r["line"] + 0.5) % 5) < 1e-9 and abs(r["line"] - main["line"]) <= 5]
        if five and abs((main["line"] + 0.5) % 5) > 1e-9:
            return [main, min(five, key=lambda r: abs(r["line"] - main["line"]))]
    other = [r for r in rest if (r["fo"] - 0.5) * (main["fo"] - 0.5) < 0] or rest
    return [main, min(other, key=lambda r: abs(r["line"] - main["line"]))]


def nba_swap_candidates(markets, ctx, pairs=None):
    """Usage swap (nba_builds "swap"; Max, 12-15: "Can you build this slip [just] for these 2. Add to bot"): A's
    assists Under and points Over with teammate B's assists Over and points Under, each at his main line, for the
    pairs in nba_builds.SWAP_PAIRS (Murray and Jokic), at the pair's six r's (nba_builds.swap_pairs: their own, shrunk
    toward the league's) under the four-leg copula (price.quad_joint). Both must be in tonight's same game. A ↻ moves
    the joint with its legs (refair's rule for four legs)."""
    pairs = nba_builds.swap_pairs() if pairs is None else pairs
    if not pairs:
        return []
    event = {}   # the game each player's ladder was read from, as nba_mate_candidates
    for nm in sorted({novig.player_name(m) for m in markets}):
        event.setdefault(novig.norm(nm), novig.event_of(markets, nm))
    last = lambda p: p["name"].split(" ", 1)[-1]   # noqa: E731
    out = []
    for (a_id, b_id), (rs, games) in pairs.items():
        if a_id not in ctx or b_id not in ctx:
            continue
        (pa, ma, starts), (pb, mb, _) = ctx[a_id], ctx[b_id]
        ev = event.get(novig.norm(pa["name"]))
        if not all(st in m for m in (ma, mb) for st in ("ast", "pts")) or not ev or ev != event.get(novig.norm(pb["name"])):
            continue
        main = {"a": ma, "b": mb}
        ids = {"a": a_id, "b": b_id}
        R = [[1.0 if i == k else rs[(min(i, k), max(i, k))] for k in range(4)] for i in range(4)]
        who = {"a": pa, "b": pb}
        # each leg on two rungs where Novig has them tight (NBA_RUNGS): his main line first, so the first slip is the
        # main lines' (alt 0), the rest alt 1 (12-15: Max's own slip had Jokic's 10+ assists, the rung past his main)
        # (nba_builds.SWAP_RUNGS: the main line alone since the evening of 12-15, "Stick to main lines")
        opts = [[r for r in ((NBA_RUNGS.get(ids[w]) or {}).get(st) or [main[w][st]]) if r["ids"].get("under" if sd < 0 else "over")][:nba_builds.SWAP_RUNGS]
                for w, st, sd in nba_builds.SWAP_LEGS]
        for n, rows4 in enumerate(itertools.product(*opts)):
            legs = [leg(st, r, sd) for (_, st, sd), r in zip(nba_builds.SWAP_LEGS, rows4)]
            try:
                j = price.quad_joint([L["p"] for L in legs], R)
            except (TypeError, ValueError, ZeroDivisionError, OverflowError):
                continue
            if not 0 < j < min(L["p"] for L in legs):
                continue
            out.append({"key": ",".join(L["id"] for L in legs), "tier": 4, "player": f"{pa['name']} + {pb['name']}",
                        "id": f"{pa['athlete_id']}+{pb['athlete_id']}", "team": pa.get("team_abbr") or "", "starts": starts,
                        "legs": legs, "kind": "swap", "build": "swap", "swap_games": games, "swap_alt": 0 if n == 0 else 1,
                        "label": " · ".join(f"{last(who[w])} {leg_text(L)}" for (w, _, _), L in zip(nba_builds.SWAP_LEGS, legs)),
                        "r": min(rs.values()), "rs4": [rs[k] for k in sorted(rs)], "j": j, "forced": False, "devig_r": None,
                        "rough": max(L["width"] for L in legs) > novig.MAX_SPREAD + 1e-9})
    return out


def triples(rows, ctx, stats, rfun, a):
    """Three-leg combos: the best two-leg Over + Over rows, each with one more
    stat's main-line Over. rfun(player, stat, stat) is the pair's r (or None)."""
    base = sorted((c for c in rows if len(c["legs"]) == 2 and not c.get("model") and not c.get("kind") and not c.get("ddm") and all(L["side"] == "over" for L in c["legs"])
                   and c["ev"] * 100 >= a.tri_min_ev), key=lambda c: -c["ev"])[:a.tri]
    out, seen = [], set()
    for c in base:
        if c["id"] not in ctx:   # a row from somewhere else: no main lines to add a leg from
            continue
        p, main, starts = ctx[c["id"]]
        la, lb = c["legs"]
        for s in stats:
            if s in (la["stat"], lb["stat"]) or s not in main:
                continue
            lc = leg(s, main[s], 1)
            ids = frozenset((la["id"], lb["id"], lc["id"]))
            if ids in seen:   # the same three legs, reached from another pair
                continue
            seen.add(ids)
            rac, rbc = (rfun(p, L["stat"], s) for L in (la, lb))
            if rac is None or rbc is None or min(rac, rbc) < 0:
                continue
            # Forced points (see candidates): the parlay is threes + the new leg.
            # Otherwise the three-way joint as the Kalshi board prices the same
            # slip: never above a pair's own joint (tri_safe), scaled by TRI_FIX.
            # (points with threes at its plain r: the pair's move for its lines, price.THREES_TILT, is for two legs)
            rab = rfun(p, la["stat"], lb["stat"]) if {la["stat"], lb["stat"]} == set(price.THREES_TILT) else c["r"]
            rs = (rab, rac, rbc)
            try:
                j = sgp.joint(rbc, lb["p"], lc["p"]) if c["forced"] else tri_safe([la["p"], lb["p"], lc["p"]], rs) * TRI_FIX
            except (TypeError, ValueError, ZeroDivisionError, OverflowError):   # one row's bad numbers: that slip is left out
                continue
            if not 0 < j < 1:
                continue
            row = {"key": f"{c['key']},{lc['id']}", "tier": 4, "player": c["player"], "id": c["id"], "team": c["team"],
                   "starts": starts, "legs": [la, lb, lc], "label": f"{c['label']} · {leg_text(lc)}",
                   "r": min(rs), "j": j, "forced": c["forced"], "devig_r": None,
                   "rough": c["rough"] or lc["width"] > novig.MAX_SPREAD + 1e-9}
            if not c["forced"]:   # the pair r's and the cut, for the refresh (refair); a forced slip is two legs and carries neither
                row.update(rs=[round(r, 3) for r in rs], tri_fix=TRI_FIX)
            out.append(row)
    return out


# Max's big-stat players (11-12): their three-leg slips are always asked, at
# main lines, whatever their two-leg price. --star-pts adds anyone whose points
# main line is that high, so the list needn't name every star.
STARS = ("Luka Doncic", "Stephen Curry", "Victor Wembanyama", "Shai Gilgeous-Alexander", "Ty Jerome",
         "Jayson Tatum", "Nikola Jokic")


def star_triples(ctx, rfun, a):
    """Every three-stat Over slip at main lines (points, rebounds, assists,
    threes: up to four a player) for the STARS and the --star-pts scorers."""
    import builds
    names = {novig.norm(n) for n in STARS}
    out = []
    for p, main, starts in ctx.values():
        pts = main.get("pts")
        if novig.norm(p["name"]) not in names and not (pts and a.star_pts and pts["line"] >= a.star_pts):
            continue

        def row(ls, rs, j, forced, first, p=p, starts=starts):
            legs = [dict(L) for L in ls]
            c = {"key": ",".join(L["id"] for L in legs), "tier": 4, "player": p["name"], "id": p["athlete_id"],
                 "team": p.get("team_abbr") or "", "starts": starts, "legs": legs,
                 "label": " · ".join(leg_text(L) for L in legs), "r": min(rs), "j": j, "forced": forced,
                 "devig_r": None, "star": True,
                 "rough": max(L["width"] for L in legs) > novig.MAX_SPREAD + 1e-9}
            if not forced:   # the pair r's and the cut, for the refresh (refair); a forced slip is two legs and carries neither
                c.update(rs=[round(r, 3) for r in rs], tri_fix=TRI_FIX)
            return c
        # the one three-leg builder every book runs (builds.nba_trios): Novig's rules.py lines ask any three of the four
        # (tri_need_pts 0), at any r (tri_r -1), and a threes leg that forces the points leg as the other two legs
        # (threes_forced 0: k threes are 3k points, so the slip is just the other two)
        out += builds.nba_trios(BOOK.name, {s: [leg(s, main[s], 1)] for s in STATS if s in main},
                                lambda x, y, p=p: rfun(p, x, y), rules.get(BOOK.name, "nba", "tri_r"), lambda L: L["p"], row)
    out.sort(key=lambda c: -c["j"])
    return out


class Pace:
    """Novig's limit is a 10-request burst per IP, then one a second. novig.parlay() keeps it now, for every script
    on the server at once (novig.gate); this is kept for the callers that still call wait(), and waits for nothing."""

    def __init__(self, burst=10, every=1.0):
        self.burst, self.every = burst, every

    def wait(self):
        return


TOO_GOOD = rules.get(None, None, "too_good")   # 1.0: a slip the makers price at over twice our fair payout: their fair value says ours is wrong (too_good)


def too_good(ev, x, book="Kalshi"):
    """Why a slip is not shown or bought when the book's answer is more than TOO_GOOD above fair, else
    None. A maker's quote is the book's own fair value for the combo: 11-29, 15.14x on a slip we had
    at 3.28x was Kalshi's makers pricing another game, not a +361% play. On every board of every book (12-8)."""
    if ev > TOO_GOOD:
        return f"not a play: {book} pays {x:.2f}x, {ev:+.0%} against our fair value. Its makers price this slip so far from ours that our fair value is wrong"
    return None


def flag_too_good(c, book="Kalshi"):
    """A slip over TOO_GOOD stays on the board (Max, 12-4: "Don't drop any over 100%. Fix that in scanner"), marked
    with why it may be a wrong fair value (row["too_good"]; the scan page shows a warning, ‼). Kalshi's Bet button still
    refuses it. Every book's rows since 12-8 (Max, asked about Novig and ProphetX: "sure")."""
    why = too_good(c["ev"], c["slip_x"], book)
    if why:
        c["too_good"] = why.replace("not a play: ", "Check before betting: ").replace("our fair value is wrong", "our fair value may be wrong")
    else:
        c.pop("too_good", None)
    return c


def finish(c, quote, unit, kelly):
    """Add the slip price, EV and stake to a quoted combo (and the mark of a price over 100% EV: flag_too_good)."""
    fair = sgp.american(c["j"])
    p, slip = sgp.prob(fair), novig.slip_multiplier(quote)   # EV at the FV as shown
    b = slip - 1
    qk = max(0.0, (p * b - (1 - p)) / b) * kelly * 100
    c.update(fair=fair, fair_x=1 / p, quote=quote, raw_x=1 / quote, slip_x=slip, slip=sgp.american(1 / slip),
             ev=p * slip - 1, qk=qk, wager=qk * unit, at=time.time())
    # When Novig's quote for these legs expires (ms), for the alerts: a price
    # is good for about 30 seconds.
    c["expires"] = novig.EXPIRES.get(",".join(L["id"] for L in c["legs"]))
    return flag_too_good(c, "Novig")


def catalog_leagues(league):
    """Novig's league names behind a board."""
    return {"nba": ("NBA",), "nfl": ("NFL",), "nhl": ("NHL",), "soccer": SOCCER_LEAGUES}.get(league) \
        or (LINE_BOARDS[league]["league"],)


def games(league):
    """Open pregame games for the page's game picker (--games): [{id, name,
    starts}], soonest first. The id is Novig's event id, which --events takes."""
    if league == "tennis":   # Novig files tennis under many tour names: its events by sport
        ev = tennis_mod().events()
        return sorted(({"id": k, "name": e["description"].replace(" @ ", " v "), "starts": e["startsTs"]} for k, e in ev.items()
                       if "/" not in e["description"] and not tennis_mod().challenger(e.get("league", ""))),
                      key=lambda g: (g["starts"], g["name"]))
    out = {}
    for lg in catalog_leagues(league):
        for m in novig.catalog({"league": lg, "eventStatus": "OPEN_PREGAME", "marketType": "TOTAL,MONEY"}):
            g = out.setdefault(m["eventId"], {"id": m["eventId"], "name": None, "starts": m["startsTs"]})
            if m["marketType"] == "TOTAL" and " @ " in m["description"]:
                g["name"] = m["description"].rsplit(" t", 1)[0]
            elif not g["name"] and len(m["outcomes"]) == 2:
                g["name"] = " v ".join(o["name"] for o in m["outcomes"])
    return sorted((g for g in out.values() if g["name"]), key=lambda g: (g["starts"], g["name"]))


def outcome_events(league):
    """{outcome id: event id} for every open pregame market on the board's
    league(s): which game a slip belongs to, whatever built it."""
    return {o["outcomeId"]: m["eventId"] for lg in catalog_leagues(league)
            for m in novig.catalog({"league": lg, "eventStatus": "OPEN_PREGAME"}) for o in m["outcomes"]}


# The boards whose legs are re-read off Novig's book (refair). College since 12-5 (Max: "And cbb. And cfb. Stop
# saying just one sport"): a CBB or CFB slip's spread, total and moneyline legs are Novig's book on the line, and
# are read again on the refresh and before a quote above fair as every other board's are; it used to keep the
# pass's. A leg priced off Pinnacle (L["sharp"] is True: a first half or team total on a row saved before 12-9; none
# is built since) keeps its fair value.
REFAIR = ("nba", "nfl", "nhl", "cbb", "cfb")
# A pass reads its legs' fair values once, before the first quote, and then asks for quotes for up to 50
# minutes. A slip quoted above fair on legs read more than REREAD_AFTER_S ago has them read again before
# it goes out (scan's reread), off one catalog pull the whole pass shares, made at most once every
# REREAD_EVERY_S: Novig throttles the catalog per IP, and a pull is every open market in the league.
REREAD_AFTER_S = 120
REREAD_EVERY_S = 150


FEED_HOLD_S = 3.0   # a pass's copy of the live feeds' files is read again after this long (novig.live_hold); a quote takes as long
KALSHI_READS = [0, 0.0]   # legs whose Kalshi book was asked for in refair with its feed lacking it, and the seconds that took
KEEP_EVERY_S = 60   # how often a running pass writes down what it has asked
ASKED_KEEP_S = 6 * 3600   # a last ask older than this says nothing about the order


def asked_file(league):
    return os.path.join(novig.live_dir(), f"novig_asked_{league}.json")


def load_asked(league):
    """{slip key: [when it was last asked (ms), its outcome ids, its legs' fair chances then, the pass's number, its EV
    (None: no price)]} from the passes before, or {}. (The last three since 12-22: book_util.novig_rests.)"""
    try:
        with open(asked_file(league)) as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def save_asked(league, asked):
    """This pass's asks over the ones before (the newer wins), the old ones let go; written whole and renamed."""
    if not asked:
        return
    try:
        cut = time.time() * 1000 - ASKED_KEEP_S * 1000
        d = {k: v for k, v in load_asked(league).items() if isinstance(v, list) and v and v[0] > cut}
        for k, v in asked.items():
            if v[0] >= (d.get(k) or [0])[0]:
                d[k] = v
        tmp = asked_file(league) + f".{os.getpid()}.tmp"
        with open(tmp, "w") as f:
            json.dump(d, f, separators=(",", ":"))
        os.replace(tmp, asked_file(league))
    except OSError:
        pass


def rest_pass(league, done=None):
    """The number of the board's Auto-scan pass (book_util.novig_rests), kept beside its asks; done: this pass ran to
    its end, so the next one is a number on."""
    path = os.path.join(novig.live_dir(), f"novig_rest_{league}.json")
    try:
        with open(path) as f:
            n = int(json.load(f)["n"])
    except (OSError, ValueError, KeyError, TypeError):
        n = 0
    if done is not None:
        try:
            tmp = f"{path}.{os.getpid()}.tmp"
            with open(tmp, "w") as f:
                json.dump({"n": done + 1}, f)
            os.replace(tmp, path)
        except OSError:
            pass
    return n


def open_outcomes(league):
    """{outcome id: (its market, the outcome's place in it)} for the league's open pregame markets: one catalog pull."""
    try:   # a board's own name ("cbb": Novig's NCAAB), else Novig's league as given ("NFL")
        lgs = catalog_leagues(league.lower())
    except KeyError:
        lgs = (league.upper(),)
    return {o["outcomeId"]: (m, i) for lg in lgs for m in novig.catalog({"league": lg, "eventStatus": "OPEN_PREGAME"})
            for i, o in enumerate(m["outcomes"])}


def outcomes_now(league, ids, cat=None):
    """{outcome id: (its market as now, the outcome's place in it)} for these Novig outcomes, a leg at a time: off the
    live feed where it holds the outcome (novig.live_some: the market with each side's levels, so two_way walks it to
    $1,000 as a pass does), and off the catalog (the top of the book alone) only for the ones the feed lacks. An id in
    neither is not in the answer: the leg has closed. cat() -> the catalog's {outcome id: (market, place)}, called
    only when an id is not on the feed (the caller keeps it between rows); none given: open_outcomes(league).
    Why (12-19): a ↻, a Bet and My bets asked novig.live_where for the whole slip, which is all or nothing, so one leg
    off the feed sent every leg to the catalog's top; and the Kalshi and Polymarket boards' game-line and college
    refreshes never asked the feed. The pass and the one-minute refresh price off the walk."""
    ids = [i for i in ids if i]
    try:
        out = dict(novig.live_some(ids)) if ids else {}
    except Exception:  # noqa: BLE001  the feed not read: the catalog
        out = {}
    if any(i not in out for i in ids):
        got = cat() if cat else open_outcomes(league)
        for i in ids:
            if i not in out and i in (got or {}):
                out[i] = got[i]
    return out


def over_first(m):
    """A player prop's market lists its Over first (two_way's p[0] is the Over). A market with no Over / Under
    names (a game line) is taken as it comes."""
    names = [str(o.get("name") or "").split(" ")[0].lower() for o in m.get("outcomes") or []]
    return "over" not in names or names[0] == "over"


def refair(c, league, max_spread, where=None, read=None, kbook=True):
    """A row's fair value at today's leg prices, no quote asked (requote's first
    half, and --review): None, or why it can't be done. `where`: the legs'
    outcomes (outcomes_now, open_outcomes), when the caller has them already;
    none: each leg off Novig's live feed where it holds it, walked to $1,000,
    and the catalog's top only for a leg it lacks (outcomes_now, 12-19: one leg
    off the feed sent every leg to the top). `read`, a list, is given the place
    of each leg that was read off a book again; the others kept their fair value.
    kbook False (the pass's own reread): with Kalshi's feed down a leg's Kalshi book is
    its listed top, as the pass read it off the list, and no order book is asked a leg."""
    where = outcomes_now(league, [L["id"] for L in c["legs"]]) if where is None else where
    if any(L["id"] not in where for L in c["legs"]):
        return "a leg is no longer open (the game has started or the line closed)"
    old = [L["p"] for L in c["legs"]]
    for n, L in enumerate(c["legs"]):
        m, i = where[L["id"]]
        t = two_way(m) if L.get("from") is None and not L.get("src") and L.get("sharp") is not True else None
        b = None
        sport = str(league).lower() if str(league).lower() in ("nba", "nfl", "nhl") else None
        who = (novig.player_name(m), L["stat"], t["strike"]) if t and L.get("stat") in novig.ALL_TYPES and sport else None
        # the exchanges' books on a line Kalshi didn't list on the pass, off their live feeds (Polymarket's; Kalshi's
        # if it lists it now), as kalshi_blend weighs them: none without a feed, and the line is Novig's as before
        more = feed_books(sport, who, starts=m.get("startsTs")) if t and who and not L.get("kal") and over_first(m) else []
        if t and (L.get("kal") or more) and over_first(m):   # a line an exchange lists too: the books again, by the same rule (two_books)
            st, kb, ka, kz = 200, None, None, None
            if L.get("kal"):
                # Kalshi's book off its live feed while it is fresh; else one REST read, as before
                got = live_books.book("kalshi", L["kal"])
                if got:
                    kb, ka, kz = got
                else:
                    import scan_kalshi
                    tk = time.time()
                    st, d = scan_kalshi.call("GET", "/markets/" + L["kal"], signed=False)
                    KALSHI_READS[0] += 1
                    KALSHI_READS[1] += time.time() - tk
                    # its order book walked to $1,000, as the feed's is (kalshi_api.rest_book, 12-19); not read: the
                    # market's listed top and the size at it, as before (counted: kalshi_api.TOPS)
                    got = scan_kalshi.kalshi_api.rest_book(L["kal"], scan_kalshi.call) if st == 200 and kbook else None
                    try:
                        kb, ka, kz = got or scan_kalshi.kalshi_api.yes_book(dict(d["market"], _why="the feed and the order book not read"))
                    except (KeyError, TypeError, ValueError):
                        kb = ka = kz = None
            # Novig's own row on the line as a pass hands it over (kalshi_blend): its real bid and ask, at any
            # width. two_books takes it as a book only inside max_spread, and holds a thin Kalshi book inside
            # that bid and ask (a refresh used to pass none: Novig 25 / 31 with Kalshi a thin 38 / 41 read
            # 0.310 on the pass and 0.394 on the refresh). two_way checked both bids are there.
            # And what is bid on its thinner side, as novig.quote has it on the pass: without it Novig's book
            # counted in full on the refresh and by its depth on the pass (12-5, "I want everything to be the same").
            # (two_way's bids: each side walked to $1,000 where the feed gave the levels, the top kept for the 5c rule;
            # its qty the contracts walked, else what is bid at the top: the same Novig book the boards price, 12-14)
            nv = {"spread": t["spread"], "fo": t["p"][0], "fu": t["p"][1], "qty": t.get("qty"),
                  "bid": t["bids"][0], "ask": nv_side(t, 0)[2], "starts": m.get("startsTs")}
            b = two_books(nv, kb, ka, max_spread, ksize=kz, who=(novig.player_name(m), L["stat"], t["strike"]),
                          kname="kalshi", sport=sport, more=more or None) if st == 200 else None
            if b:
                t = dict(t, p=(b[0], b[1]), spread=b[2])
        fvb = None
        if t and not b and L.get("ex"):   # a game line priced with Kalshi's or Polymarket's book on the pass (feed_blend): the same books again
            fvb, wd = [], []
            NV_LINE["max"] = max(max_spread, NV_LINE["max"])
            # the width too: the books' on the leg now, so a leg Novig has gone wide on is still read while an
            # exchange is tight on it (12-14; it was held to Novig's own width and kept its old fair value)
            t = dict(t, p=tuple(ex_p(L, t, k, fvb, wd) if k == i else t["p"][k] for k in (0, 1)))
            t["spread"] = wd[0] if wd else t["spread"]
        elif t and not b and "fvb" in L:   # a game line on Novig's book alone (a college leg's logo, 12-12)
            fvb = ["novig"]
        if t and t["spread"] <= max(max_spread, L["width"]) + 1e-9:
            L.update(p=t["p"][i], fair=sgp.american(t["p"][i]), width=t["spread"])
            if fvb:
                L["fvb"] = fvb
            L.pop("sharp", None)   # (a row saved before 12-9 carried the sportsbooks' note on the leg: not its price now)
            if read is not None:
                read.append(n)
    new = [L["p"] for L in c["legs"]]

    def again(old2, new2):
        """Two legs' joint at their new prices, with the r that gave this row's joint at the old ones."""
        return joint_again(c["j"], old2, new2)

    if new != old:
        if c.get("forced"):
            # Threes that clear the points line by themselves: the row was priced without its points leg
            # (candidates, triples, star_triples), and is again (book_util.forced_again, every book's rule).
            # An NFL three-leg slip whose yards win its 1+ receptions the same way (builds.nfl_three)
            c["j"] = book_util.forced_again(c, old, new)
            if len(new) == 2 and c.get("devig_r") is not None:
                c["devig_r"] = sgp.devig_r(c["j"], *new)
        elif len(new) == 2:
            c["j"] = again(old, new)
            if c.get("devig_r") is not None:
                c["devig_r"] = sgp.devig_r(c["j"], *new)
        elif len(new) == 3 and c.get("rs"):
            # The same three pair r's, and the same cut the pass took: tri_fix on the row (NBA's TRI_FIX,
            # a stackline's STACKLINE_FIX, 1 for the other NFL shapes). A row saved before it carried one
            # is told by its kind: a stackline's refresh used to come back without the 0.95.
            c["j"] = tri_safe(new, c["rs"]) * c.get("tri_fix", STACKLINE_FIX if c.get("kind") == "stackline" else 1.0)
        else:
            c["j"] = min(c["j"] * math.prod(new) / math.prod(old), min(new))
        c["rough"] = max(L["width"] for L in c["legs"]) > novig.MAX_SPREAD + 1e-9
    return None


def was_joint(c, was):
    """A re-priced row's joint at other leg prices and the same correlation (--review: `was`, the legs' fair
    chances when the bet was made). Max, 12-1: "We changed the correlation on this. Not right to show EV
    that went down": a bet's fair value when bet was built at the r of that day, today's at today's, so the
    change between them was the r's as much as the lines'. This is the fair value when bet as today's r has
    it, and what is left between the two is the lines' own move. Two legs: the r that gives the row's joint
    at its legs now, at the old prices. Three with pair r's: the same three-way joint, and the same cut the
    row carries over it. Otherwise the joint scaled by the legs' move. None where it can't be worked out."""
    try:
        new, j = [float(L["p"]) for L in c["legs"]], float(c["j"])
        was = [float(x) for x in was]
        if len(was) != len(new) or not all(0 < x < 1 for x in was + new) or not 0 < j < 1:
            return None
        if len(new) == 2:
            lo, hi = -0.99, 0.99
            for _ in range(30):
                mid = (lo + hi) / 2
                lo, hi = (mid, hi) if sgp.joint(mid, *new) < j else (lo, mid)
            out = sgp.joint((lo + hi) / 2, *was)
        elif len(new) == 3 and c.get("rs"):
            out = tri_safe(was, c["rs"]) * j / tri_safe(new, c["rs"])
        else:
            out = j * math.prod(was) / math.prod(new)
        out = min(out, min(was))
        return out if 0 < out < 1 else None
    except Exception:  # noqa: BLE001  a saved row missing a field: no restated value, the bet's own stands
        return None


def review(rows, league, max_spread):
    """--review (the page's Open bets): each row on stdin at today's fair value.
    Nothing is quoted or bought: one catalog pull for the league, the legs re-read
    and the joint rebuilt as a refresh would (refair). One answer a row, in order:
    {"key", "j", "legs": [{"p", "read"}], "at"}, or {"key", "why"} where it can't
    be priced now (its game has started, a line has closed)."""
    # Each row's legs off Novig's live feed where it watches them all, with each side's levels, so a leg is walked to
    # $1,000 as the boards price it (12-14: the catalog gives the top of the book alone); else one catalog pull.
    cat = {}

    def where_of(c):
        # leg by leg (outcomes_now, 12-19): a leg the feed lacks no longer sends the row's other legs to the catalog's top
        def pull():
            if "w" not in cat:
                cat["w"] = open_outcomes(league)
            return cat["w"]
        return outcomes_now(league, [L["id"] for L in c["legs"]], pull)
    out = []
    for c in rows:
        read = []
        if league == "soccer":
            # A soccer row's legs are Pinnacle's no-vig prices: read again off Pinnacle, as a refresh does (soccer_repin).
            # Max, 12-17, My bets' college and soccer bets at +0.0 since they were bet: "Why can't these be matched".
            try:
                why = soccer_repin(c)
            except Exception as e:  # noqa: BLE001  a saved row missing a field
                why = f"could not be priced again: {type(e).__name__} {e}"
            pins = [n for n, L in enumerate(c["legs"]) if L.get("sharp") is True or L.get("src") == "pinnacle"]
            out.append({"key": c.get("key"), "why": why} if why else
                       {"key": c.get("key"), "j": c["j"], "legs": [{"p": L["p"], "read": i in pins} for i, L in enumerate(c["legs"])], "at": time.time(),
                        **({"j0": was_joint(c, c["was"])} if c.get("was") else {})})
            continue
        try:
            where = where_of(c)
        except Exception as e:  # noqa: BLE001  Novig not read: the row says so
            out.append({"key": c.get("key"), "why": f"Novig's lines could not be read: {e}"})
            continue
        try:
            why = refair(c, league, max_spread, where, read)
        except Exception as e:  # noqa: BLE001  a saved row missing a field
            why = f"could not be priced again: {type(e).__name__} {e}"
        out.append({"key": c.get("key"), "why": why} if why else
                   {"key": c.get("key"), "j": c["j"], "legs": [{"p": L["p"], "read": i in read} for i, L in enumerate(c["legs"])], "at": time.time(),
                    **({"j0": was_joint(c, c["was"])} if c.get("was") else {})})
    return out


PROP_WORDS = {"pts": "points", "reb": "rebounds", "ast": "assists", "tpm": "threes", "pra": "PRA"}


def price_mixed(s, a, d, by, key, markets, kept):
    """One slip of price_slips' that is not one player's two stats: {"legs": [{"player", "stat", "line", "side"} or a game's
    line {"k": cov | tot | tt (h1 before it: the first half), "code", "line", "side"}], "codes": the game's two teams}.
    Two teammates' props: the pair's own r this season held toward the league's for two players of their size (the wide
    scan's, wide.pair_rs and nba_block_priors). A prop with a game line: the NBA Team board's r (nba_prop_r, for his role
    and tonight's spread). Two players of two teams, two game lines: no r is kept here, so {"why"}. A prop leg with "p"
    is priced at that (the fair value kept near the time of the bet), and nothing is read for it."""
    want = s.get("legs") or []
    if len(want) != 2 or not any(L.get("player") for L in want):
        return {"why": "priced here only for two legs, one of them a player's"}
    legs, ps, starts = [], [], None
    for L in want:
        if not L.get("player"):
            continue
        p = by.get(key.get(novig.norm(str(L["player"])), ""))
        st, line, over = L.get("stat"), float(L["line"]), L.get("side") != "under"
        if not p:
            return {"why": f"no correlation is kept for {L['player']}"}
        if st not in PROP_WORDS:
            return {"why": "priced here only for points, rebounds, assists, threes and PRA lines"}
        if isinstance(L.get("p"), (int, float)) and 0 < L["p"] < 1:
            g = {"id": "", "stat": st, "line": line, "side": "over" if over else "under", "p": L["p"], "fair": sgp.american(L["p"]), "width": 0.0}
            q = {"line": line, "fo": L["p"] if over else 1 - L["p"]}
        else:
            nm, rows = novig.ladder(markets, p["name"])
            if not nm:
                return {"why": f"Novig lists no open props for {p['name']} (the game has started, or he is out)"}
            kalshi_blend(nm, rows, a.max_spread)
            q = next((x for x in rows.get(st, []) if abs(x["line"] - line) < 1e-9), None)
            if not q or ("over" if over else "under") not in q["ids"]:
                return {"why": f"Novig lists no {PROP_WORDS[st]} line at {line:g} for {p['name']}"}
            if usable(q, a.max_spread):
                g = leg(st, q, 1 if over else -1)
            else:
                ok = [x for x in rows.get(st, []) if usable(x, a.max_spread)]
                if not over or not ok:
                    return {"why": f"Novig's book on {p['name']}'s {PROP_WORDS[st]} line at {line:g} is too wide to read a fair value from"}
                g = shifted(p, st, q, main_line(ok))
            starts = q.get("starts") or starts
        g["text"] = f"{math.floor(line) + 1}+ {PROP_WORDS[st]}" if over else f"under {line:g} {PROP_WORDS[st]}"
        legs.append(g)
        ps.append((p, q))
    way = 1
    if len(ps) == 2:
        import wide
        (pa, _), (pb, _) = ps
        if pa["athlete_id"] == pb["athlete_id"] or not pa.get("team_abbr") or pa.get("team_abbr") != pb.get("team_abbr"):
            return {"why": "two players of two teams: no correlation is kept for them"}
        sa, sb = legs[0]["stat"], legs[1]["stat"]
        if "pra" in (sa, sb):
            return {"why": "no correlation is kept for a teammate's PRA"}
        if "mates" not in kept:
            kept["mates"] = wide.pair_rs() + (wide.nba_block_priors()[0],)
        _, rs, prior, blocks = kept["mates"]
        got = rs.get((str(pa["athlete_id"]), str(pb["athlete_id"]), sa, sb))
        r, n = got[:2] if got else (float(prior.get(f"{sa}+{sb}", 0.0)), 0)
        cell = blocks.get((sa, sb, wide.nba_block(sa, legs[0]["line"]), wide.nba_block(sb, legs[1]["line"])))
        if cell:   # (wide.candidates' own rule)
            r = (n * got[2] + 150 * cell[0]) / (n + 150) if got else cell[0]
        way = 1 if legs[0]["side"] == legs[1]["side"] else -1
        kind, who, pid, last = "mates", f"{pa['name']} + {pb['name']}", pa["athlete_id"], [x["name"].split()[-1] for x in (pa, pb)]
    else:
        (p, q), x = ps[0], next(L for L in want if not L.get("player"))
        if "games" not in kept:
            kept["games"] = nba_line_games(a)
        codes = [NBA_TEAM.get(c, c) for c in s.get("codes") or []]
        team = NBA_TEAM.get(p.get("team_abbr"), p.get("team_abbr"))
        g = next((g for g in kept["games"].values() if {g["fav"], g["dog"]} == set(codes)), None)
        if not g:
            return {"why": "Novig lists no open lines for this game (it has started)"}
        if team not in codes:
            return {"why": f"{p['name']} is on neither team of this game in the data"}
        k, code, under = str(x.get("k") or ""), NBA_TEAM.get(x.get("code"), x.get("code")), x.get("side") == "under"
        h1, k = ("h1", k[2:]) if k.startswith("h1") else ("", k)
        stat = {"cov": "cover", "tot": "tot", "tt": "tt"}.get(k)
        if not stat:
            return {"why": "no correlation is kept for a prop with this kind of game line"}
        whose = None if stat == "tot" else "fav" if code == g["fav"] else "dog"
        lb = next((dict(v) for v in g["legs"].get((h1 + stat, whose, "under" if under else "over"), []) if abs(v["line"] - float(x["line"])) < 1e-9), None)
        if not lb:
            return {"why": "Novig's book on this game line is too wide, or it is not listed"}
        mine = code == team
        ev = {"cover": h1 + "cover", "tot": h1 + "over", "tt": "tt" if mine else "opp_tt"}[stat]
        if h1 and stat == "tt":
            return {"why": "no correlation is kept for a prop with a first-half team total"}
        my_spread = -g["spread"] if team == g["fav"] else g["spread"]
        _, r, n = nba_prop_r(json.load(open(NBA_LINES)), legs[0]["stat"], nba_role(legs[0]["stat"], q, p), ev, my_spread)
        if r is None:
            return {"why": "no correlation is kept for his role with this game line"}
        # his Over with his team covering, the game's or a team's Over: r; each leg the other way turns it
        way = (1 if legs[0]["side"] == "over" else -1) * (-1 if under or (stat == "cover" and not mine) else 1)
        legs.append(lb)
        kind, who, pid, starts, last = NBA_PROP_LINES[ev][0], p["name"], p["athlete_id"], g["starts"], None
        if want[0] is x:
            legs.reverse()
    j = sgp.joint(way * r, legs[0]["p"], legs[1]["p"])
    if not priceable(j):
        return {"why": "its fair value could not be worked out from its legs' prices"}
    return {"key": ",".join(L["id"] for L in legs), "tier": 2, "player": who, "id": pid, "team": ps[0][0].get("team_abbr") or "", "starts": starts,
            "legs": legs, "kind": kind, "label": " · ".join((last[i] + " " if last else "") + L["text"] for i, L in enumerate(legs)), "r": way * r, "j": j,
            "forced": False, "games": n, "model": any(L.get("from") is not None for L in legs),
            "rough": any(L["width"] > novig.MAX_SPREAD + 1e-9 for L in legs), "at": time.time(), "fv_at": time.time()}


def price_slips(slips, a):
    """--price (the page's Open bets, for a bet no board has a row of): each slip on stdin, {"player",
    "legs": [{"stat", "line", "side"}]}, as a row a pass would have built: two of one NBA player's points,
    rebounds, assists and threes lines, the legs' fair values off Novig's book and the pair's r from the
    data. Nothing is quoted. A leg is its own line's book where that is tight; an Over on a line whose book
    is wide is modelled from his main line, held inside the line's own bid and ask (shifted, as the 10+ / 10+
    board's legs are). One answer a slip, in order: the row, or {"why"}.
    A slip whose legs name their own player or a game's line (Max, 12-22: "These should priced when app first sees
    [it]"): two teammates' props, or a prop with a game line (price_mixed)."""
    try:
        d, by = sgp.load()
        # (every leg's fair chance handed in, a bet seen after its game began: nothing is read)
        live = any(not (isinstance(L.get("p"), (int, float)) and 0 < L["p"] < 1) for s in slips for L in s.get("legs") or [])
        pra = any(L.get("stat") == "pra" for s in slips for L in s.get("legs") or [])
        markets = novig.fetch(stats=tuple(novig.TYPES) + (("pra",) if pra and "pra" not in novig.TYPES else ())) if live else []
    except Exception as e:  # noqa: BLE001  Novig not read: every slip says so
        return [{"why": f"Novig's lines could not be read: {e}"} for _ in slips]
    key = {novig.norm(n): n for n in by}
    out = []
    kept = {}   # what price_mixed reads once for them all: the games' lines, the teammates' r
    for s in slips:
        try:
            if any(L.get("player") or L.get("k") for L in s.get("legs") or []):
                out.append(price_mixed(s, a, d, by, key, markets, kept))
                continue
            p = by.get(key.get(novig.norm(str(s.get("player") or "")), ""))
            want = s.get("legs") or []
            if not p:
                out.append({"why": "no correlation is kept for this player"})
                continue
            if len(want) != 2 or any(L.get("stat") not in STATS for L in want) or want[0]["stat"] == want[1]["stat"]:
                out.append({"why": "priced here only for two of one player's points, rebounds, assists and threes lines"})
                continue
            nm, rows = novig.ladder(markets, p["name"])
            if not nm:
                out.append({"why": "Novig lists no open props for this player (the game has started, or he is out)"})
                continue
            kalshi_blend(nm, rows, a.max_spread)
            main = {st: main_line(v) for st in STATS for v in [[r for r in rows.get(st, []) if usable(r, a.max_spread)]] if v}
            want = sorted(want, key=lambda L: STATS.index(L["stat"]))
            legs, why = [], None
            for L in want:
                st, side = L["stat"], -1 if L.get("side") == "under" else 1
                row = next((r for r in rows.get(st, []) if abs(r["line"] - float(L["line"])) < 1e-9), None)
                word = "over" if side > 0 else "under"
                if not row or word not in row["ids"]:
                    why = f"Novig lists no {LABEL[st]} line at {float(L['line']):g}"
                elif usable(row, a.max_spread):
                    legs.append(leg(st, row, side))
                elif side > 0 and st in main:
                    legs.append(shifted(p, st, row, main[st]))
                else:
                    why = f"Novig's book on his {LABEL[st]} line at {row['line']:g} is too wide to read a fair value from"
                if why:
                    break
            if why:
                out.append({"why": why})
                continue
            la, lb = legs
            for L in legs:   # the page's words for a leg: "16+ points", "under 4.5 assists"
                w = {"pts": "points", "reb": "rebounds", "ast": "assists", "tpm": "threes"}[L["stat"]]
                L["text"] = f"{math.floor(L['line']) + 1}+ {w}" if L["side"] == "over" else f"under {L['line']:g} {w}"
            r = price.shrunk_r(d, by, tonight(p, rows, a.max_spread), la["stat"], lb["stat"])[0]
            same = la["side"] == lb["side"]
            forced = (same and la["stat"] == "pts" and lb["stat"] == "tpm" and la["side"] == "over"
                      and 3 * (math.floor(lb["line"]) + 1) > la["line"])
            j = min(la["p"], lb["p"]) if forced else sgp.joint(r if same else -r, la["p"], lb["p"])
            model = any(L.get("from") is not None for L in legs)
            if model:   # never past what near-perfect dependence would give, as on the 10+ / 10+ slips
                j = min(j, sgp.joint(0.97, la["p"], lb["p"]))
            if not priceable(j):
                out.append({"why": "its fair value could not be worked out from its legs' prices"})
                continue
            out.append({"key": f"{la['id']},{lb['id']}", "tier": 6 if model else 1, "player": p["name"], "id": p["athlete_id"],
                        "team": p.get("team_abbr") or "", "starts": min((x["starts"] for v in rows.values() for x in v), default=None),
                        "legs": legs, "label": f"{leg_text(la)} · {leg_text(lb)}", "r": r, "j": j, "forced": forced,
                        "devig_r": None if model else sgp.devig_r(j, la["p"], lb["p"]), **({"model": True, "fix": 1.0} if model else {}),
                        "rough": max(la["width"], lb["width"]) > novig.MAX_SPREAD + 1e-9, "at": time.time(), "fv_at": time.time()})
        except Exception as e:  # noqa: BLE001  one slip's trouble is its own
            out.append({"why": f"could not be priced: {type(e).__name__} {e}"})
    return out


def price_only(c):
    """--price-only: a ↻ while the live leg refresh is fresh (server.js nvPriceOnly; Max, 12-8: "Refresh button should
    just pull new quote form the PMs", "PMs is all 4"). The row on stdin is at its legs' newest reads already
    (server.js nvBetRow: leg_refresh.py's, stamped read_at), so no leg and no book is read again here: each
    scanner's requote asks its own book for the slip's price and works out EV and stake (finish) at the fair
    value as it came. A leg with no read time of its own is given the row's "at" as it came, which is when it
    was last read: finish() renews "at", and the Bet's hold (HELD_S) counts from read_at, so a price asked now
    must not make an old leg look newly read. fv_at is kept as it came (place's age check on a college row)."""
    at = c.get("at")
    if at:
        for L in c.get("legs") or []:
            L.setdefault("read_at", at)
    return c


def carried(c, kelly):
    """The other books' prices a row carries (novig_x on a Kalshi row, kalshi_x on Polymarket's ...), their EV and
    quarter Kelly at the row's fair value as it is now. Nothing is asked of them (--price-only)."""
    j = c.get("j")
    if not (isinstance(j, (int, float)) and 0 < j < 1):
        return c
    for b in ("novig", "kalshi", "polymarket", "poly", "prophetx", "px"):
        x = c.get(b + "_x")
        if not (isinstance(x, (int, float)) and x > 1):
            continue
        if b + "_ev" in c:
            c[b + "_ev"] = j * x - 1
        if b + "_qk" in c:
            c[b + "_qk"] = max(0.0, (j * (x - 1) - (1 - j)) / (x - 1)) * kelly * 100
    return c


def requote(c, league, max_spread, unit, kelly, price_only_=False):
    """One slip again (the page's refresh button; --requote): (the row with
    today's leg prices, a new Novig quote and EV, None), or (None, why).
    NBA, NFL and NHL legs read off a book are re-read from Novig's catalog
    (one pull) and the fair value rebuilt with the same correlation: for two
    legs the r that gave the row's joint, for three legs with pair r's the
    same three-way joint, otherwise the joint scaled by the legs' move. A
    leg modelled from another line, or whose book has gone wider than it
    was (and than --max-spread), keeps its fair value, as does a college
    leg priced off Pinnacle (a row saved before 12-9; none since). A soccer row's Pinnacle legs are read off
    Pinnacle again (soccer_repin, 12-12; before, only the quote was new).
    price_only_ (--price-only): the legs as they came, only the quote is new (price_only)."""
    if price_only_:
        price_only(c)
    elif league in REFAIR:
        read, t = [], time.time()
        why = refair(c, league, max_spread, read=read)   # (each leg off the live feed where it holds it, the catalog for the rest)
        if why:
            return None, why
        if len(read) == len(c["legs"]):   # every leg read again: the row says so (fv_at, as a pass stamps it)
            c["fv_at"] = t
    elif league == "soccer":   # the Pinnacle legs read again (soccer_repin): before 12-12 only the quote was new
        why = soccer_repin(c)
        if why:
            return None, why
    if not priceable(c.get("j")):
        return None, "its fair value could not be worked out from its legs' prices"
    quote, why = novig.parlay([L["id"] for L in c["legs"]])
    if not quote:
        return None, why
    return carried(finish(c, quote, unit, kelly), kelly) if price_only_ else finish(c, quote, unit, kelly), None


def scan(a, emit):
    """Quote every candidate; emit(event dict) as things happen. Returns the priced rows."""
    t0 = time.time()
    if a.league == "soccer":
        d = {"generated_at": time.strftime("%Y-%m-%d")}
        cands, ctx = soccer_candidates(a)
        stats, rfun, a.tri = (), None, 0
    elif a.league == "tennis":
        d = {"generated_at": time.strftime("%Y-%m-%d")}
        cands, ctx = tennis_candidates(a)
        stats, rfun, a.tri = (), None, 0
    elif a.league in LINE_BOARDS:
        d = {"generated_at": time.strftime("%Y-%m-%d")}
        cands, ctx = cfb_candidates(a)
        stats, rfun, a.tri = (), None, 0
    elif a.league == "nfl":
        d = json.load(open(NFL_DATA))
        cands, ctx = [], {}
        if a.kind in ("all", "props"):
            cands, ctx = nfl_candidates(novig.fetch("NFL", NFL_STATS), {p["name"]: p for p in d["players"]}, a)
        if a.kind in ("all", "stacks"):
            cands = cands + nflx_candidates(a, False)
        if a.kind in ("all", "lines"):
            cands = cands + nflx_candidates(a, True)
        if a.kind in ("all", "tri"):   # three legs, asked with the rest of the NFL tab
            cands = cands + nfl_tri_candidates(a)
        if a.kind in ("all", "mates") and a.mates:   # two teammates, neither the QB
            cands = cands + nfl_mate_candidates(a)
        if a.kind == "long" or (a.kind == "all" and NFL_LONG_ON):   # his longest catch with his catches and yards (12-29)
            try:   # a read of it that fails leaves these out, not the NFL pass
                cands = cands + nfl_long_candidates(a)
            except Exception as e:  # noqa: BLE001
                print(f"NFL longest reception left out: {type(e).__name__}: {e}", file=sys.stderr)
        stats, rfun = NFL_STATS, nfl_r
    elif a.league == "nhl":
        d = json.load(open(NHL_DATA))
        markets = novig.fetch("NHL", NHL_STATS)
        # "all" is a skater's own props and teammates; game lines are their own
        # pass (--kind lines: the NHL Lines board), about as many quotes again.
        cands, ctx = nhl_candidates(markets, d, a) if a.kind in ("all", "props") else ([], {})
        if a.kind == "all" and not NHL_OWN_ON:
            cands = []   # one skater's own pairs: off on the Auto-scan pass since 12-15 (NHL_OWN_ON); --kind props still asks them
        if a.kind in ("all", "mates"):
            cands = cands + nhl_mate_candidates(markets, d, a)
        # Game lines (Max, 12-7: "let's add to scans with players"): a skater's points with a game line, and the
        # game's lines with each other, on the same pass as the props since 12-7 (the NHL Lines board, --kind
        # lines, still asks the first kind alone).
        if a.kind in ("all", "lines"):
            cands = cands + nhl_line_candidates(markets, d, a)
        if a.kind in ("all", "games"):
            cands = cands + nhl_game_candidates(a)
        if a.kind == "saves" or (a.kind == "all" and NHL_SAVES_ON):   # a goalie's saves with the game (12-8)
            try:   # a saves read that fails leaves the saves out, not the NHL pass (as on ProphetX)
                cands = cands + nhl_saves_candidates(markets, d, a)
            except Exception as e:
                print(f"NHL saves left out: {type(e).__name__}: {e}", file=sys.stderr)
        stats, rfun, a.tri = (), None, 0
    elif a.kind == "team":
        d, by = sgp.load()
        cands, ctx = nba_team_candidates(d, by, a), {}
        stats, rfun, a.tri, a.stars = (), None, 0, False
    elif a.kind == "stocks":
        import scan_kalshi
        d, by = sgp.load()
        KALSHI["series"], KALSHI["stocks"] = dict(scan_kalshi.SERIES, KXNBAPRA="pra", **scan_kalshi.STOCK_SERIES), True
        cands, ctx = stock_candidates(novig.fetch(stats=(*novig.TYPES, "pra", *novig.STOCK_TYPES)), d, by, a), {}
        stats, rfun, a.tri, a.stars = (), None, 0, False
    else:
        d, by = sgp.load()
        builds = getattr(a, "builds", False)
        if builds:
            # Every NBA build in one scan (nba_builds; Max, 12-4: "They should be builds. We don't really need to treat
            # them that different"): his pairs (not his Points + Threes alone, and whatever his Points + Threes
            # priced at: "All normal combo player props"), double-doubles, three of his own, teammates, steals +
            # blocks, the game's lines and the best players with the spread and the total. Higher lines are not
            # built (Max: drop them). Kalshi's books are read for the steals and blocks too.
            KALSHI["series"], KALSHI["stocks"] = dict(scan_kalshi_series(), KXNBAPRA="pra"), True
        markets = novig.fetch(stats=(*novig.TYPES, "dd") if a.ddm else tuple(novig.TYPES))
        cands, ctx = candidates(markets, d, by, a)
        if getattr(a, "dd_hold", True):
            dd_hold(cands, markets, d, by, a)
        if a.mates:   # not under --tier: the NBA board runs at --tier 1
            # Unders on the builds Novig prices them for (nba_builds.CANT_UNDER: two players' legs, not one's; Max,
            # 12-7: "lets add NBA player props unders"). On the NBA builds scan only; --no-unders leaves them out.
            cands = cands + nba_mate_candidates(markets, ctx, unders=builds and a.unders and "mates" not in nba_builds.CANT_UNDER["novig"])
        if builds:
            if "feed" not in nba_builds.CANT["novig"]:   # off since 12-10 (nba_builds.CANT)
                cands = cands + nba_feed_candidates(markets, ctx, unders=a.unders and "feed" not in nba_builds.CANT_UNDER["novig"])   # Passer + scorer (12-7)
            if "swap" not in nba_builds.CANT["novig"]:   # Usage swap, Murray and Jokic (Max, 12-15)
                cands = cands + nba_swap_candidates(markets, ctx)
            if "split" not in nba_builds.CANT["novig"]:   # Teammates split: the pairs with the biggest r this season (Max, 12-15)
                cands = cands + nba_split_candidates(markets, ctx)
            a.team = "all"
            cands = cands + nba_team_candidates(d, by, a)
            per, a.per = a.per, rules.get("novig", "nba", "per", "stocks")   # each player's steals / blocks slips, as on its own scan (0: all, since 12-8)
            cands = cands + stock_candidates(novig.fetch(stats=(*novig.TYPES, "pra", *novig.STOCK_TYPES)), d, by, a)
            a.per = per
        stats, rfun = STATS, lambda p, x, y: price.shrunk_r(d, by, p, x, y)[0]
    # Everything else waits for the main-line Points + Threes quotes: a player
    # whose best one isn't above --gate (0%: above fair) gets nothing more
    # asked, no higher lines, other pairs, double-doubles or three-leg slips.
    # Every big play on the 11-10 boards came from a player whose main line
    # was already good, and each quote is an auction sent to every pricer.
    # A player with no Points + Threes price at all (a big with no threes
    # line) has no signal either way, so his few combos are still asked.
    # Each slip is tagged with its game (Novig's event id), and --events
    # keeps only the games picked on the page.
    try:
        # (tennis: each slip carries its match's id already; Novig has no one league for tennis)
        where = {} if a.league == "tennis" else outcome_events(a.league) if a.events or a.league != "soccer" else {}
    except OSError:
        if a.events:
            raise
        where = {}

    def mine(cs):
        # --max-fair: an NFL slip whose fair value is longer than +600 is not
        # asked at all (Max, 11-15: keep the NFL FVs we scan under +600).
        # A slip whose chance is not a number strictly between 0 and 1 is left out
        # here, before anything turns it into odds: one such row ended the pass.
        for c in cs:
            if not priceable(c.get("j")):
                print(f"left out, its chance is {c.get('j')!r}: {c.get('player')} {c.get('label')}", file=sys.stderr)
        cs = [c for c in cs if priceable(c.get("j"))]
        for c in cs:
            c["event"] = where.get(c["legs"][0]["id"], c.get("event"))
        # --before: games starting later than that are left out (Auto-scan
        # prices today's games only).
        # --full-before: a game starting later than that keeps one slip
        # only, its QB's 2+ passing TDs with a teammate's TD (Max, 11-20:
        # Novig's NFL limits are too small until the day before).
        def early(c):
            ls = c["legs"]
            return (len(ls) == 2 and {x["stat"] for x in ls} == {"ptd", "td"} and all(x["side"] == "over" for x in ls)
                    and next(x for x in ls if x["stat"] == "ptd")["line"] == 1.5)
        return [c for c in cs if (not a.events or c["event"] in a.events)
                and (not a.before or not c.get("starts") or c["starts"] < a.before)
                and (not a.full_before or not c.get("starts") or c["starts"] < a.full_before or early(c))
                and (not a.max_fair or sgp.american(c["j"]) <= a.max_fair)]
    cands = mine(cands)
    moved = [c for c in cands if c.get("alt")]   # CBB: a slip with one leg moved a line, asked after its own slip
    cands = [c for c in cands if not c.get("alt")]
    # built: every slip this pass will ask, where none is added after the start (the NBA's three-leg and star slips
    # and tennis's other lines are): the server takes a row this pass did not build off the board at once, not when
    # the pass ends (Max, 12-17, a Leafs three-forward slip at +11.4% still listed 56 minutes after its last price,
    # dimmed, while the NHL pass ran: "If no play, why is this shown?", "But it's old. 56 minutes").
    whole = a.league not in ("nba", "tennis") and not (a.tri and a.tier in (0, 4))
    # A known loser rests on an Auto-scan pass (server.js sends NV_REST; rules.py NOVIG_REST_*, book_util.novig_rests): not
    # asked, and its row stays as it is (the "rest" event), until its turn comes or a leg's fair value moves. A Fetch, a
    # card's Rescan and a run by hand ask everything. gone: the resting slips with their last EV, for the tests below
    # that go by what a slip paid (the gate, the moved lines, the third legs).
    prev_asked, asked_now = load_asked(a.league), {}
    auto_rest, pass_n = os.environ.get("NV_REST") == "1", rest_pass(a.league)
    every, under, move = int(rules.budget("NOVIG_REST_EVERY")), -rules.budget("NOVIG_REST_EV") / 100, rules.budget("NOVIG_REST_MOVE") / 100
    gone, woke = [], [0]

    def awake(cs):
        out, now_ms = [], time.time() * 1000
        for c in cs:
            last = prev_asked.get(c["key"])
            how = book_util.novig_rests(c, last, pass_n if auto_rest else None, every, under, move, now_ms, ASKED_KEEP_S * 1000)
            if how == "rest":
                gone.append(dict(c, ev=last[4]))
            else:
                out.append(c)
                woke[0] += how == "moved"
        return out

    def say_rest(k):
        if len(gone) > k:
            emit({"type": "rest", "keys": [c["key"] for c in gone[k:]]})
    built = [c["key"] for c in cands + moved]
    cands = awake(cands)
    emit({"type": "start", "total": len(cands), "players": len({c["id"] for c in cands}),
          "league": a.league, "data": d["generated_at"][:10], "at": t0,
          "built": built if whole else None})
    say_rest(0)
    pace, rows, lock = Pace(), [], threading.Lock()

    # --first: the slips the last pass left at the top of the board, best
    # first. They are asked before the rest of their stage, so the rows being
    # looked at are minutes old early in a pass, not whenever a 50-minute NFL
    # pass reaches them (Max, 11-15: half the All tab was dimmed).
    lead = {}
    if a.first:
        try:
            lead = {k: i for i, k in enumerate(json.load(open(a.first)))}
        except (OSError, ValueError):
            lead = {}

    # The live feed (novig_live.py): a slip asked on an earlier pass whose legs have not moved on Novig's book since
    # is asked after the ones whose legs have, so the 1-a-second quotes go first where the price may have changed
    # (Max, 12-4). Every slip is still asked once a pass. Without the feed (or for a leg it doesn't watch) the
    # order is as it was. asked_now: this pass's asks, kept for the next pass (asked_file).
    def still(c):
        p = prev_asked.get(c["key"])
        if not p or time.time() * 1000 - p[0] > ASKED_KEEP_S * 1000:
            return 0
        return 1 if novig.moved_since([L["id"] for L in c["legs"]], p[0]) is False else 0

    # The NFL and NHL boards' passes are time-boxed (rules.BUDGETS NOVIG_NFL_PASS_MIN, 25 minutes; Max, 12-8: "as many
    # slips as possible on every board"; NOVIG_NHL_PASS_MIN, 15, Max, 12-8: 2,183 NHL slips "prob to many NHL plays
    # for Novig"): they ask in the one order every book asks in (book_util.rank_slips: last EV on Novig, else its kind's
    # average, then lift; never-asked slips take turns across kinds) and stop at the box. Every other Novig board has
    # no budget (no weekly limit): it asks everything, in the order below, as before.
    boxed = a.league in ("nfl", "nhl")
    box = book_util.TimeBox(rules.budget(f"NOVIG_{a.league.upper()}_PASS_MIN") * 60 if boxed else 0)
    nv_seen = nba_builds.load_ev("novig") if boxed else {}

    def soonest(cs):
        """The last pass's best rows first (--first), in that order; then, with the live feed, slips whose legs
        have moved since they were last asked before slips whose legs have not; then the earliest game first, so
        a slate's early games are priced before they start; within a game the order the candidates came in. On the
        time-boxed NFL and NHL boards, the one ranked order (book_util.rank_slips) in place of the game's start."""
        cs = list(cs)
        if boxed:
            at = {id(c): i for i, c in enumerate(book_util.rank_slips(cs, nv_seen, book_util.kind_of(a.league)))}
            return sorted(cs, key=lambda c: (lead.get(c["key"], len(lead)), still(c), at[id(c)]))
        return sorted(cs, key=lambda c: (lead.get(c["key"], len(lead)), still(c), c.get("starts") or float("inf")))

    # Every slip is asked once a pass (Max, 11-20). A slip above fair used to
    # be held and asked again 40 seconds later until two quotes agreed (11-14:
    # first quotes showed as plays and were gone on the slip). 11-20, WYO ML +
    # Under 37.5, 18 asks: the quote was 7.54x when the slip had been left
    # alone 90 seconds and 6.27x on about every other ask 36 seconds apart, so
    # the second ask was itself what found the worse price, and an ask from
    # the board shortly before the app's did the same to the app.
    # The legs read again in the middle of a pass. A quote is Novig's price now; the legs' fair values are
    # from the start of the pass, so a line that has moved since leaves a slip that looks above fair and
    # new (a QB's passing yards 50% -> 42% twenty minutes in: about +15% on a two-leg slip, none of it
    # there). Only a slip quoted above fair is read again, on the boards in REFAIR (soccer takes its fair
    # values from another book and stays as it was). The
    # catalog is one pull for every worker, behind its own lock: the worker that finds it old pulls it
    # and the others wait for that pull, so a burst of slips above fair costs one. A pull that fails is
    # not tried again inside the same REREAD_EVERY_S, and the slips that needed it are not shown.
    fresh, flock = {"where": None, "at": t0, "tried": None, "why": None}, threading.Lock()
    novig.live_hold(FEED_HOLD_S)
    live_books.hold(FEED_HOLD_S)
    # what the re-checks took, for the "done" line and the server's log (Max, 12-22: "time the re-check and speed it up")
    took = {"n": 0, "s": 0.0, "max": 0.0, "pulls": 0, "pull_s": 0.0}
    files0, kalshi0 = list(novig.LIVE_READS), list(KALSHI_READS)

    def reread(c):
        """A slip quoted above fair on old legs: its legs at Novig's book now and its fair value rebuilt,
        as the page's refresh does (refair). None, or why it is not shown: what a refresh says of a leg
        that has closed, or that Novig's lines could not be read. Its own copy of the legs is changed,
        never one another slip holds. fv_at becomes the pull's time when every leg was read from it; a
        slip with a leg refair leaves alone (one modelled from another line or priced off other books,
        or whose book has gone wider) keeps the start of the pass."""
        ids = [L["id"] for L in c["legs"]]
        try:   # the live feed: each leg it holds as it is now, no pull (leg by leg since 12-19: novig.live_some)
            some = novig.live_some(ids)
        except Exception:  # noqa: BLE001  the feed not read: the catalog
            some = {}
        live = some if all(i in some for i in ids) else None
        with flock:
            now = time.time()
            if live is not None:
                where, at, err = live, min(now, novig.live_read_at()), None
            elif fresh["tried"] is None or now - fresh["tried"] >= REREAD_EVERY_S:
                fresh["tried"] = now
                try:
                    fresh.update(where=open_outcomes(a.league), at=now, why=None)
                except Exception as e:  # noqa: BLE001  Novig not read: no slip is shown on the old legs
                    fresh.update(where=None, why=f"{type(e).__name__} {e}")
                took["pulls"] += 1
                took["pull_s"] += time.time() - now
            if live is None:
                where, at, err = fresh["where"], fresh["at"], fresh["why"]
                if where is not None and some:
                    # the legs the feed holds stay off the feed (walked); the catalog's top only for the rest
                    where = {**{i: where[i] for i in ids if i in where}, **some}
        old = f"above fair on leg prices read {(time.time() - c['fv_at']) / 60:.0f} minutes ago"
        if where is None:
            # Novig throttling the catalog is no reason to take every play off the board (a "miss" removes the
            # row, last pass's copy with it): the slip is shown on the legs it has, marked rough, with why.
            c["rough"] = True
            c["stale"] = f"{old}: Novig's lines could not be read again ({err})"[:200]
            return None
        legs0, j0 = c["legs"], c.get("j")
        c["legs"], read = [dict(L) for L in c["legs"]], []
        try:
            why = refair(c, a.league, a.max_spread, where, read, kbook=False)   # (no order book a leg inside a pass)
        except Exception as e:  # noqa: BLE001  one slip not re-read, not the pass: shown as it was, marked rough
            c["legs"], c["j"], c["rough"] = legs0, j0, True
            c["stale"] = f"{old}: it could not be priced again ({type(e).__name__} {e})"[:200]
            return None
        if why:
            return f"not shown: {old}, and {why}"
        if not priceable(c.get("j")):
            return "its fair value could not be worked out from its legs' prices"
        if len(read) == len(c["legs"]):
            c["fv_at"] = at
        return None

    kept = [time.time()]

    def one(c):
        if box.over():   # past the NFL or NHL pass's time box: not asked, and no "miss" (the last pass's row stays)
            with lock:
                box.skipped += 1
            return
        pace.wait()
        ask = [int(time.time() * 1000), [L["id"] for L in c["legs"]], [round(L["p"], 5) for L in c["legs"]], pass_n, None]
        quote, why = novig.parlay([L["id"] for L in c["legs"]])
        if quote and not priceable(c.get("j")):   # mine() leaves these out; never a reason to end the pass
            quote, why = None, "its fair value could not be worked out from its legs' prices"
        if quote:
            # c is this worker's alone until it is in rows, so it is priced outside the lock: a re-read
            # can wait on the catalog, and the other workers' rows should not wait with it.
            if a.league in REFAIR:
                c["fv_at"] = t0   # when its legs' fair values were read (unix seconds): not after the start of the pass
            finish(c, quote, a.unit, a.kelly)
            # Read again when the pass is old enough that its legs may have moved, or at once when the live feed
            # has these legs (a read off the feed costs no request: every slip above fair is checked against now).
            if a.league in REFAIR and c["ev"] > 0 and (time.time() - t0 > REREAD_AFTER_S
                                                       or novig.live_where([L["id"] for L in c["legs"]]) is not None):
                t1 = time.time()
                why = reread(c)
                t1 = time.time() - t1
                with lock:
                    took.update(n=took["n"] + 1, s=took["s"] + t1, max=max(took["max"], t1))
                if why:
                    quote = None
                else:
                    at0 = c.get("at")
                    finish(c, quote, a.unit, a.kelly)   # the same quote against the new fair value
                    if at0:
                        c["at"] = at0                   # ... and as old as it is: a wait on the catalog does not make it new
        with lock:
            ask[4] = round(float(c["ev"]), 4) if quote else None
            asked_now[c["key"]] = ask
            if time.time() - kept[0] > KEEP_EVERY_S:   # (a redeploy ends a pass with no word: what it asked counts all the same)
                kept[0] = time.time()
                save_asked(a.league, asked_now)
                nba_builds.save_ev("novig", rows, a.league)
            if quote:
                if a.league == "nba":
                    nba_builds.tag(c)   # the build it is (the pages filter by it)
                rows.append(c)
                emit(dict(c, type="row"))
            else:
                emit({"type": "miss", "key": c["key"], "player": c["player"], "label": c["label"], "why": why})

    with concurrent.futures.ThreadPoolExecutor(max_workers=a.workers) as pool:
        first = soonest(c for c in cands if c["tier"] == 1)
        list(pool.map(one, first))
        slept = [c for c in gone if c["tier"] == 1]   # (a resting main line counts at its last EV)
        best, asked = {}, {c["id"] for c in first + slept}
        for c in list(rows) + slept:
            best[c["id"]] = max(best.get(c["id"], -9.0), c["ev"])

        def go(c):
            return c.get("pr") or c.get("ddm") or c["id"] not in asked or best.get(c["id"], -9.0) * 100 > a.gate
        rest = [c for c in cands if c["tier"] != 1]
        if first or slept:   # leagues with no Points + Threes tier are not gated
            some = [c for c in rest if go(c)]
            emit({"type": "more", "add": len(some) - len(rest)})
        else:
            some = rest
        list(pool.map(one, soonest(some)))
        cands = first + some

        def more_of(cs):
            """Slips a later stage adds: the resting ones left out, the rest counted."""
            k = len(gone)
            cs = awake(cs)
            say_rest(k)
            if cs:
                emit({"type": "more", "add": len(cs)})
            return cs
        if a.league == "nba" and a.stars:
            asked_keys = {c["key"] for c in cands + gone}
            more = more_of(mine([c for c in star_triples(ctx, rfun, a) if c["key"] not in asked_keys]))
            if more:
                cands = cands + more
                list(pool.map(one, soonest(more)))
        if a.league == "tennis":   # a match's other lines, where its main-line slips priced near fair (tennis_grid)
            more = more_of(mine(tennis_grid(ctx, rows + gone, {c["key"] for c in cands + gone})))
            if more:
                cands = cands + more
                list(pool.map(one, soonest(more)))
        if moved:
            # Team-total and first-half slips: always asked. Novig's price on
            # those does not follow the line (11-16, ACU @ MOST: ACU +5.5 +
            # ACU Under 67.5 paid 4.04x, -39%, and ACU +6.5 + Under 67.5,
            # the easier slip, 5.95x, +10%), so the slip's own EV says nothing
            # about the line beside it. Spread + total slips track the model
            # (every one of 8 within 3% of its slip), so theirs are asked only
            # when the slip itself priced at --alt-gate or better.
            ev = {c["key"]: c["ev"] for c in rows + gone}
            more = more_of([c for c in moved if c.get("kind") != "cover" or ev.get(c["alt"], -9.0) * 100 >= a.alt_gate])
            if more:
                cands = cands + more
                list(pool.map(one, soonest(more)))
        if a.tri and a.tier in (0, 4):
            more = more_of(mine(triples([c for c in rows + gone if go(c)], ctx, stats, rfun, a)))
            cands = cands + more
            list(pool.map(one, soonest(more)))
    save_asked(a.league, asked_now)
    if auto_rest:
        rest_pass(a.league, done=pass_n)
    nba_builds.save_ev("novig", rows, a.league)   # what each priced slip paid (the NFL and NHL boards' next order; every board's record)
    if box.skipped:
        print(f"time box: {box.skipped} of {len(cands)} slips not asked ({box.seconds / 60:g} minutes a pass)", file=sys.stderr)
    emit({"type": "done", "quoted": len(cands) - box.skipped, "priced": len(rows), "seconds": time.time() - t0, "unasked": box.skipped, "resting": len(gone), "moved": woke[0], "at": time.time(),
          "reread": {"n": took["n"], "s": round(took["s"], 1), "max": round(took["max"], 1),
                     "files": novig.LIVE_READS[0] - files0[0], "files_s": round(novig.LIVE_READS[1] - files0[1], 1),
                     "pulls": took["pulls"], "pull_s": round(took["pull_s"], 1),
                     "kalshi": KALSHI_READS[0] - kalshi0[0], "kalshi_s": round(KALSHI_READS[1] - kalshi0[1], 1)},
          "novig_cache": dict(novig.CACHE_STATS)})
    return rows


def scan_kalshi_series():
    """Kalshi's NBA prop series with its steals and blocks ones (scan_kalshi, imported here only when needed)."""
    import scan_kalshi
    return dict(scan_kalshi.SERIES, **scan_kalshi.STOCK_SERIES)


# The options whose default is rules.py's: {option: rule}
RULE_OPTS = {"min_r": "min_r", "line_r": "line_r", "max_fair": "max_fair", "pts_floor": "pts_floor", "pts_floor_line": "pts_floor_line", "stock_r": "stock_r", "stock_leg": "stock_leg",
             "pr_r": "pr_r", "pr_leg": "pr_leg", "mate_r": "mate_r", "dd_leg": "dd_min", "nhl_game_r": "game_r",
             "mate_games": "mate_games", "line_share": "line_share", "nhl_own": "nhl_own", "nhl_new_line": "nhl_new_line", "nhl_new_cut": "nhl_new_cut", "nhl_zero": "nhl_zero", "nhl_two": "nhl_two", "nhl_max_fair": "nhl_max_fair",
             "per": "per", "tri": "tri", "tri_min_ev": "tri_min_ev", "star_pts": "star_pts", "alt_gate": "alt_gate",
             "alt_spread": "alt_spread"}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--league", default="nba", choices=("nba", "nfl", "nhl", "soccer", "cfb", "cbb", "tennis"))
    ap.add_argument("--kind", default="all", choices=("all", "props", "stacks", "lines", "tri", "mates", "team", "stocks", "games", "saves", "long"),
                    help="NFL: one kind of slip only (default: a player's own props, stacks, game lines, "
                         "then tri, the three-leg slips, mates, two teammates who are not the QB, and long, his longest catch). "
                         "NHL: props (a skater's own goals + assists; no shots since 12-8), mates (two teammates), lines (points + a game line) or saves (a goalie's saves + a game line). "
                         "NBA: team (the NBA Team board: a player's prop with a game line, and slips across a game's own lines), "
                         "or stocks (the NBA Steals + Blocks board: steals, blocks or steals + blocks with another of his stats)")
    ap.add_argument("--team", default="all", choices=("all", "props", "game"),
                    help="NBA Team board: props (a player's prop + a game line) or game (a game's own lines) only")
    ap.add_argument("--per", type=int, default=None,
                    help="NFL stacks / lines / three legs, NHL teammates: combos asked per player of each kind, highest r first "
                         "(rules.py per: 0, every one, since 12-8; it was 3, NHL lines 4, Steals + Blocks 2)")
    ap.add_argument("--line-r", type=float, default=None,
                    help="NFL / NHL lines: smallest |r| between a prop and a game line (rules.py line_r: 0.30). The NBA Team "
                         "board's prop + line slips are the best players' builds, asked from nba_builds.STAR_R")
    ap.add_argument("--scope", default="main", choices=("main", "all"),
                    help="main (default): NBA asks one slip a player, his main-line Points + Threes, and NFL asks no "
                         "three-leg slips. all: also the second threes milestone, other pairs, "
                         "double- and triple-doubles and three legs")
    ap.add_argument("--tier", type=int, default=0, choices=(0, 1, 2, 3), help="one two-leg group only (default: all, then three legs)")
    ap.add_argument("--tri", type=int, default=None, help="two-leg rows to extend to three legs (0 = none; rules.py tri: 12)")
    ap.add_argument("--tri-min-ev", type=float, default=None, help="only extend two-leg rows at this EV%% or better (rules.py tri_min_ev: -6)")
    ap.add_argument("--max", type=int, default=0, help="quote at most this many combos (default: all)")
    ap.add_argument("--max-fair", type=float, default=None,
                    help="ask only slips whose fair value is at most this in American odds (rules.py max_fair: NFL +700; "
                         "Novig NBA and the other leagues no cap; 0 = no cap)")
    ap.add_argument("--pts-floor", type=float, default=None,
                    help="NBA: no slip on a player whose chance of --pts-floor-line+ points is under this (0: no floor; 30%%)")
    ap.add_argument("--pts-floor-line", type=int, default=None, help="NBA: the points --pts-floor is the chance of (7: 7+)")
    ap.add_argument("--gate", type=float, default=None,
                    help="ask a player's other combos only if his best main-line PTS+3PM EV%% is above this (-100 = everyone; "
                         "rules.py gate 0; the NBA builds scan -100)")
    ap.add_argument("--no-stars", dest="stars", action="store_false",
                    help="NBA: skip the three-leg main-line slips always asked for the STARS list")
    ap.add_argument("--star-pts", type=float, default=None,
                    help="NBA: also ask those three-leg slips for anyone whose points main line is this high (0 = the list only; "
                         "rules.py star_pts 26.5; the NBA builds scan at most tri_pts, 19.5)")
    ap.add_argument("--alt-gate", type=float, default=None,
                    help="CBB: a spread + total slip at this EV%% or better is asked again with each leg moved one line "
                         "either way (rules.py alt_gate: -8); team-total and first-half slips always are")
    ap.add_argument("--no-mates", dest="mates", action="store_false", help="NBA: skip the teammates' points slips. NFL: skip the teammates slips")
    ap.add_argument("--no-alts", dest="alts", action="store_false", help="CBB: skip the moved-line versions")
    ap.add_argument("--no-unders", dest="unders", action="store_false",
                    help="NFL: ask no player-prop Unders (Under + Under, the Over + Under stacks, a prop's Under + a game line). "
                         "NBA builds: ask no teammates' or passer + scorer Under + Under")
    ap.add_argument("--no-dd", dest="dd", action="store_false", help="skip the build-your-own double-doubles")
    ap.add_argument("--no-dd-hold", dest="dd_hold", action="store_false",
                    help="NBA: don't hold 10+ points / rebounds / assists legs to his double-double's market (dd_hold)")
    ap.add_argument("--ddm", action="store_true",
                    help="NBA: also ask each player's double-double market + points main line slip. Off: Novig's keyless "
                         "quote refuses every slip with a double-double in it (400 Invalid parlay combination, 11-30)")
    ap.add_argument("--dd-leg", type=float, default=None,
                    help="NBA: that slip is asked where the double-double's fair value is at least this (and no more than 1 - this)")
    ap.add_argument("--min-r", type=float, default=None,
                    help="smallest r for an Over + Over on the other pairs (rules.py: NBA 0.15, else 0.25)")
    ap.add_argument("--no-pr", dest="pr", action="store_false",
                    help="NBA main scope: skip each player's main-line Points + Rebounds slip")
    ap.add_argument("--pr-r", type=float, default=None, help="NBA main scope: smallest r for that Points + Rebounds slip")
    ap.add_argument("--pr-leg", type=float, default=None, help="NBA main scope: each leg of that slip has a fair value of at least this")
    ap.add_argument("--stock-r", type=float, default=None, help="NBA --kind stocks: smallest r for a steals / blocks slip")
    ap.add_argument("--stock-leg", type=float, default=None, help="NBA --kind stocks: each leg has a fair value of at least this (and at most 85%%)")
    ap.add_argument("--line-stats", nargs="+", default=["pts"], choices=("pts", "g", "ast"),
                    help="NHL game lines: the skater legs asked with a game line (default: points)")
    ap.add_argument("--mate-r", type=float, default=None, help="NHL teammates: smallest r for a slip across two skaters")
    # Kalshi NHL's teammate tests, on this board too since 12-8 (rules.py; builds.nhl_candidates)
    ap.add_argument("--mate-games", type=int, default=None, help="NHL teammates: games together a pair needs (15)")
    ap.add_argument("--line-share", type=float, default=None, help="NHL teammates: share of the lighter one's 5-on-5 minutes on one line (0.5)")
    ap.add_argument("--nhl-own", type=float, default=None, help="NHL teammates: the pair's own r on their games, at least (0.25)")
    ap.add_argument("--nhl-new-line", type=int, default=None, help="NHL teammates: 1, two forwards on one F1 or F2 tonight need no --line-share and no --nhl-own (1)")
    ap.add_argument("--nhl-new-cut", type=float, default=None, help="NHL teammates: the r taken off such a pair short of --line-share (0.03)")
    ap.add_argument("--nhl-zero", type=int, default=None, help="NHL teammates: 1, 0 points + 0 points too (1)")
    ap.add_argument("--nhl-two", type=float, default=None, help="NHL teammates: a 2+ points leg's fair value, at least (0.25)")
    ap.add_argument("--nhl-max-fair", type=float, default=None, help="NHL teammates: the longest fair value, American (1000; 0: no limit)")
    ap.add_argument("--nhl-game-r", type=float, default=None, help="NHL: smallest r of two game lines (default: --line-r when given, else 0)")
    ap.add_argument("--no-tonight", dest="tonight", action="store_false",
                    help="NHL teammates: don't read tonight's lines off Daily Faceoff (nhl_tonight.py)")
    ap.add_argument("--nhl-points", action="store_true",
                    help="NHL: also ask pairs with the skater's points (Novig refused them on 11-12)")
    ap.add_argument("--max-spread", type=float, default=novig.MAX_SPREAD, help="widest Novig book for a leg (prob; rules.py max_spread: 0.05)")
    ap.add_argument("--alt-spread", type=float, default=None, help="widest book for the second threes milestone (rules.py alt_spread: 0.08)")
    ap.add_argument("--workers", type=int, default=8,
                    help="quotes in flight at once. Novig answers one in about 3.1 s (12-22), so 3 could never pass 0.97 a second, and "
                         "a worker busy with a +EV slip's legs was speed lost (NFL: 0.75 a second). novig.gate holds them all to Novig's limit")
    ap.add_argument("--unit", type=float, default=None, help="dollars per unit, 1u = 1%% of bankroll (250 on every board, NHL too since 12-4)")
    ap.add_argument("--kelly", type=float, default=0.25, help="Kelly fraction (default quarter)")
    ap.add_argument("--min-ev", type=float, default=None, help="print only rows at this EV%% or better")
    ap.add_argument("--top", type=int, default=25, help="rows to print (default 25; 0 = all)")
    ap.add_argument("--json", action="store_true", help="stream events as JSON lines instead of a table")
    ap.add_argument("--review", action="store_true",
                    help="re-price the rows given as a JSON list on stdin at today's leg prices, no quote asked; print the answers as JSON (the page's Open bets)")
    ap.add_argument("--price", action="store_true",
                    help="build the row of each slip given as a JSON list on stdin ({player, legs: [{stat, line, side}]}): "
                         "NBA, two of one player's lines, no quote asked; print the rows as JSON (the page's Open bets)")
    ap.add_argument("--requote", action="store_true",
                    help="price one slip again: a board row (JSON) on stdin, the row with today's leg prices and "
                         "a new quote on stdout, or {\"error\": why}")
    ap.add_argument("--price-only", action="store_true",
                    help="with --requote: the row's legs as they came (server.js: at the live refresh's reads), only "
                         "Novig's quote asked (price_only)")
    ap.add_argument("--events", nargs="+", default=None, metavar="ID",
                    help="only these games (Novig event ids, from --games): the page's game picker")
    ap.add_argument("--before", type=float, default=None, metavar="MS",
                    help="only games starting before this time (epoch ms): Auto-scan's end of today")
    ap.add_argument("--full-before", type=float, default=None, metavar="MS",
                    help="games starting at or after this time (epoch ms) keep only the QB 2+ passing TDs + teammate TD slip "
                         "(Auto-scan's NFL: everything else waits for the day before the game)")
    ap.add_argument("--first", default=None, metavar="FILE",
                    help="a JSON list of slip keys to ask before the rest, in that order (server.js: the last pass's best rows)")
    ap.add_argument("--games", action="store_true", help="list the league's open pregame games as JSON and stop")
    a = ap.parse_args()
    # The slip rules (rules.py): every option left at None takes Novig's value for the league (and --kind: NBA Team's
    # line r). Two NHL game lines were asked at --line-r, so a --line-r given here still sets them.
    if a.nhl_game_r is None and a.line_r is not None:
        a.nhl_game_r = a.line_r
    rules.fill(a, "novig", a.league, RULE_OPTS, None if a.kind == "all" else a.kind)
    a.events = set(a.events) if a.events else None
    novig.ONLY_EVENTS = a.events   # a player's props are read from a picked game (novig.one_event)
    if a.games:
        print(json.dumps(games(a.league)))
        return
    if a.review:
        print(json.dumps(review(json.load(sys.stdin), a.league, a.max_spread) if a.league in REFAIR or a.league == "soccer" else
                         [{"key": c.get("key"), "why": "this board's fair values are not re-read off a book"} for c in json.load(sys.stdin)]))
        return
    if a.price:
        slips = json.load(sys.stdin)
        print(json.dumps(price_slips(slips, a) if a.league == "nba" else [{"why": "priced here for NBA only"} for _ in slips]))
        return
    if a.requote:
        row, why = requote(json.load(sys.stdin), a.league, a.max_spread,
                           a.unit or 250.0, a.kelly, a.price_only)
        print(json.dumps(row if row else {"error": why}))
        return
    if a.unit is None:
        a.unit = 250.0   # every board, NHL too (Max, 12-4: "Make everything a $250 unit"; NHL was $500)
    # --min-r (NBA 0.15, else 0.25 since 12-8), --line-r (0.30 since 12-8; NBA Team 0.42 until 12-4: on 11-13, priced at
    # the fit less one standard error, prop + spread slips at a fitted r of 0.42 or better were above fair on 33 of 42
    # quotes (median +2.0%); at 0.30 to 0.42, 8 of 45 (median -4.0%)), --max-fair (NFL +700 since 12-8; Max, 11-15: NFL
    # only, +600), --per (0: no count, since 12-8) and the others in RULE_OPTS are set above, from rules.py.
    # The ones that hang on --scope are set here, from rules.py too.
    if a.gate is None:
        a.gate = rules.get("novig", a.league, "gate")   # 0
    if a.kind in ("team", "stocks") and a.league != "nba":
        raise SystemExit(f"--kind {a.kind} is NBA only")
    if a.kind == "tri" and a.league != "nfl":
        raise SystemExit("--kind tri is NFL only")
    # NBA with no --kind, --scope or --tier: every NBA build (nba_builds), in one scan. 12-4 (Max: "All normal combo
    # player props", "They should be builds") ends the main scope's one ask a player (Max, 11-10: every quote is an
    # auction the pricers see, and plays were being repriced while the wider scans ran). Higher lines are not built.
    a.builds = a.league == "nba" and a.kind == "all" and a.scope == "main" and not a.tier
    if a.builds:
        a.scope, a.gate = "all", -100.0
        a.pr = a.pr and True   # Points + Rebounds for every player (main scope's rule), beside the other pairs
        if a.star_pts:   # Three of his own: every scorer whose main points line is 19.5+ (nba_builds; rules.py tri_pts), not 26.5+ alone
            a.star_pts = min(a.star_pts, rules.get("novig", "nba", "tri_pts"))
    elif a.scope == "main":
        # Max, 11-10: every quote is an auction the pricers see, and plays were
        # being repriced while the wider scans ran. One ask per player.
        a.tri, a.dd = 0, False
        if a.league == "nba":
            a.tier = 1
    # Points + Rebounds for every player is the NBA board's slip (main scope, and every build); --scope all keeps its own rule (big men).
    a.pr = a.pr and a.league == "nba" and (a.scope == "main" or a.builds)

    if a.json:
        out = threading.Lock()

        def emit(e):
            with out:
                print(json.dumps(e), flush=True)
        scan(a, emit)
        return

    def emit(e):
        if e["type"] == "more" and e["add"]:
            print(f"+ {e['add']} more combos", file=sys.stderr)
        if e["type"] == "start":
            print(f"{e['total']} combos on {e['players']} players · r data {e['data']} · "
                  f"about {max(1, round(e['total'] * 1.1 / 60))} min", file=sys.stderr)
    rows = scan(a, emit)
    rows.sort(key=lambda c: -c["ev"])
    shown = [c for c in rows if a.min_ev is None or c["ev"] * 100 >= a.min_ev]
    shown = shown[:a.top] if a.top else shown
    print(f"Novig SGP scan · {time.strftime('%Y-%m-%d %H:%M UTC', time.gmtime())} · "
          f"{len(rows)} priced, {sum(c['ev'] > 0 for c in rows)} above fair")
    print("| Player | Legs | Leg fairs | r | Fair | Novig | EV | QK | Wager |")
    print("|---|---|---|---|---|---|---|---|---|")
    for c in shown:
        legs = " / ".join(f"{L['fair']:+d}" for L in c["legs"])
        rtxt = "unrel." if c["r"] is None else f"{c['r']:+.2f}"
        print(f"| {c['player']} {c['team']} | {c['label']}{' *' if c.get('model') else ''}{' ~' if c['rough'] else ''} | {legs} | {rtxt} | "
              f"{c['fair']:+d} | {c['slip_x']:.2f}x | {c['ev']:+.1%} | {c['qk']:.2f}u | ${c['wager']:,.0f} |")
    if any(c.get("model") for c in shown):
        print("* a higher line: fair value modelled from the main line, not read off a book")
    if any(c["rough"] for c in shown):
        print("~ a leg sits on a Novig book wider than 4c: rough fair value")


if __name__ == "__main__":
    main()
    _ka = sys.modules.get("kalshi_api")
    if _ka is not None:
        _ka.tops_say()   # one line where Kalshi books (kalshi_blend, a ↻) were priced off the top, not walked
