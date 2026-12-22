#!/usr/bin/env python3
"""The wide scan: two teammates' legs on Novig that no build asks (Max, 12-17, on a Flagg assists Over + Johnson
points Over slip Novig paid +342 where the books paid +215: "i want it to look for more random plays like this").

Not a board and not run by the server. It is run from outside (a Claude session), on that machine's own IP, so its
quotes come out of its own Novig budget (10, then 1 a second) and none of the app's.

  python3 .claude/skills/nba-sgp-fv/wide.py --app https://<the app>     # tonight's NBA, a table
  python3 .claude/skills/nba-sgp-fv/wide.py --league cbb --app ...       # college basketball: two of a game's lines
  python3 .claude/skills/nba-sgp-fv/wide.py --league nhl --app ...       # NHL, and --league nfl: two teammates' props
  python3 .claude/skills/nba-sgp-fv/wide.py --json out.json --max 900
  python3 .claude/skills/nba-sgp-fv/wide.py --league nfl --probe --json out.json   # asks in no order: Novig's own r by shape

The NBA is described here; college basketball, the NFL and the NHL each have a block of comments above their code.
The table says, for every slip, our r, the r Novig's price implies, and why ours is what it is (Max, 12-17: "what
correlation did you use that? and reason? can you add that to the final readback as well?").
What a probe of each found on 12-17 (--probe, a few hundred quotes each):
  college: Novig's r and ours agree within 0.05 on every shape (330 quotes), so few plays: 7 at +3% or better, all in
    games with a 30+ point spread, where the measured r has the fewest games behind it.
  NHL: 4 of 260 at +3% or better, all one skater's assists or points Under with a linemate's Over, where Novig's r was
    0.15 to 0.25 under ours. Shots on goal are not asked (see LOG_STATS). Those were not plays: until 12-22 our r for
    linemates was held toward every teammate pair's average, so it was too near 0 (see nhl_r).
  NFL: 2 of 280, both Over + Over (Novig's r -0.26 and -0.08); at the median its r is 0.1 above ours, which is its hold.

What it does:
  1. Reads Novig's open NBA points, rebounds, assists and threes markets.
  2. A leg's fair value is the app's own (GET /api/nba/live-fv: the exchanges' books, each side walked to $1,000),
     and only that (Max, 12-17: "can you tell the scanner to use the app vs just using the lines on novig"): a leg
     the app doesn't list is not priced, and with no --app, or the app not read, the run stops. --own-books brings
     back the old second way: Novig's own two-way book, devigged worst case, where it is no wider than --max-spread
     and has --min-size on its thinner side. A slip with a leg priced that way is marked "nv".
  3. Every two teammates, every stat with every stat, each player's line nearest even money (--lines: more of them),
     all four ways (Over + Over, Under + Under, Over + Under both ways). r is the pair's own this season, shrunk
     (public/data/nba_teammate_correlations.json "rs": the games both played 20+ minutes, 10 at least), else the
     league's r for the two stats ("prior"), marked so. Joined with the Gaussian copula.
  4. What to ask. Novig has its own r for two teammates, and it is not ours. On 162 quotes for random pairs (12-17,
     81 pairs, each Over + Over and Over + Under) the r its price implied was below 0 for most stat pairs the same
     way (points + points -0.14 at the median, points + rebounds -0.06, assists + points -0.03) and above 0 the
     opposite way by about as much, and it ran from -0.32 to +0.14 inside one stat pair. Its fee takes about 7% at
     these prices, so a play is a slip where Novig's r sits well under the real one: 6 of the 162 were +3% EV or
     better, all Over + Over. So before a quote is spent a slip is given the price Novig would pay at its median r
     for the two stats (NOVIG_R), and slips are asked best first on that guess, down to --min-pred % EV, until --max
     quotes or --minutes are spent. The guess only orders the asks: the hits are Novig's far prices, which only a
     quote shows.
     Pairs the app's own builds already ask are left out (Max, 12-17: "dont look for scans we are already doing on
     the app. tell it to look for other ones"): Passer + scorer's pairs (nba_builds.feed_pairs: his assists with
     that teammate's points), Top teammates (a team's two highest points lines, points + points), Teammates split's
     (nba_builds.split_big: the same stat), Murray and Jokic's assists and points (Usage swap), and with --app any
     two players' two stats the app priced a slip of in the last two days (/api/slips/history). --with-app asks them too.
  5. Prints the slips at --min-ev % or better on Novig's real price: EV = joint x payout - 1, quarter Kelly.

A row is a lead, not a bet: the pair's r rests on a few dozen games at most, and the other books' same-game price
(as Pikkit shows it) is the check this can't make.
"""
import argparse
import json
import math
import os
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "nba-ast-pts-sgp"))
import novig  # noqa: E402
import sgp  # noqa: E402

DATA = os.path.join(HERE, "..", "..", "..", "public", "data")
STATS = ("pts", "reb", "ast", "tpm")
NAMES = {"pts": "PTS", "reb": "REB", "ast": "AST", "tpm": "3PM",
         # the NFL's and NHL's, as the app's rows word them
         "rec": "REC", "yds": "REC YDS", "td": "TD", "car": "CAR", "ryds": "RUSH YDS", "rry": "RUSH + REC YDS", "att": "PASS ATT",
         "cmp": "CMP", "pyds": "PASS YDS", "ptd": "PASS TD", "int": "INT", "g": "G", "sog": "SOG", "blk": "BLK"}
# The r Novig's price implied for two teammates' legs the same way, at the median, by stat pair (12-17: 162 quotes on
# random pairs, see the docstring; its hold is inside it). The opposite way is taken as its negative.
NOVIG_R = {"ast+ast": -0.01, "ast+pts": -0.03, "ast+reb": 0.02, "ast+tpm": 0.09, "pts+pts": -0.14, "pts+reb": -0.06,
           "pts+tpm": -0.02, "reb+reb": -0.03, "reb+tpm": -0.01, "tpm+tpm": 0.06}


def app_key(name):
    """The app's key for a player (legFair.js norm): lower case, no accents, periods or suffixes, single spaces."""
    import unicodedata
    s = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower().replace("'", "").replace(".", "")
    return " ".join(w for w in "".join(c if c.isalnum() or c == " " else " " for c in s).split() if w not in novig.SUFFIXES)


def num(x):
    """A line as JavaScript writes it: 7.5, 10 (not 10.0)."""
    return str(int(x)) if float(x) == int(x) else str(float(x))


def app_fairs(url, sport="nba", max_age_s=1200):
    """{ "nba|player|stat|line|day": { "over": p, "under": p } } off the app's Live FVs ({ "cbb|o|<Novig outcome>": { "x": p } }
    for a game's line); {} where it can't be read."""
    if not url:
        return {}, "no --app"
    req = urllib.request.Request(url.rstrip("/") + f"/api/nba/live-fv?sport={sport}", headers={"Accept": "application/json"})
    if os.environ.get("PAPER_READ_KEY"):
        req.add_header("x-paper-key", os.environ["PAPER_READ_KEY"])
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            d = json.load(r)
    except Exception as e:  # noqa: BLE001  the scan goes on at Novig's own books
        return {}, f"{type(e).__name__}: {str(e)[:80]}"
    out, now = {}, float(d.get("now") or time.time())
    for L in d.get("legs") or []:
        p, at = L.get("p"), L.get("read") or L.get("at")
        if not L.get("live") or not isinstance(p, (int, float)) or not 0 < p < 1 or L.get("side") not in ("over", "under", "x"):
            continue
        if at and now - float(at) > max_age_s:
            continue
        out.setdefault(L["key"], {})[L["side"]] = float(p)
    return out, None


def pair_rs():
    """({ norm name: (id, team) }, { (a id, b id, x, y): (rs, n) }, { "x+y": prior r })."""
    logs = json.load(open(os.path.join(DATA, "nba_teammate_logs.json")))
    cor = json.load(open(os.path.join(DATA, "nba_teammate_correlations.json")))
    who = {novig.norm(p["name"]): (str(p["id"]), p["team"]) for p in logs["players"]}
    rs = {(str(p["a"]), str(p["b"]), p["x"], p["y"]): (float(p["rs"]), int(p["n"]), float(p.get("r") or 0)) for p in cor["pairs"]}
    # A same-stat pair (points with points) is in the file once, the lower id first; candidates() asks by name order, so
    # half of them were not found and took the league's r (12-22). Each is kept both ways round.
    for (ia, ib, x, y), v in list(rs.items()):
        rs.setdefault((ib, ia, y, x), v)
    return who, rs, cor.get("prior") or {}


def app_pairs(url, days=2, lg="nba"):
    """{ frozenset of two (norm name, stat) }: every two players' two stats the app priced an NBA slip of in the last days."""
    if not url:
        return set()
    req = urllib.request.Request(url.rstrip("/") + f"/api/slips/history?days={days}", headers={"Accept": "application/json"})
    if os.environ.get("PAPER_READ_KEY"):
        req.add_header("x-paper-key", os.environ["PAPER_READ_KEY"])
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            slips = json.load(r).get("slips") or []
    except Exception as e:  # noqa: BLE001  the builds' own lists still leave the app's pairs out
        print(f"wide: the app's slips were not read ({type(e).__name__}); its pairs are left out by its builds' lists alone", file=sys.stderr)
        return set()
    out = set()
    for x in slips:
        names = str(x.get("player") or "").split(" + ")
        legs = x.get("legs") or []
        if x.get("lg") == lg and len(names) == 2 and len(legs) == 2:
            out.add(frozenset((novig.norm(n), str(L.get("stat"))) for n, L in zip(names, legs)))
    return out


def app_builds(rows):
    """on(team key, id a, leg a, id b, leg b) -> the app's build that asks this pair, or None."""
    import nba_builds
    feed = nba_builds.feed_pairs()
    split = {(frozenset((q["a"], q["b"])), q["stat"]) for q in nba_builds.split_big()}
    swap = {frozenset(pair) for pair in nba_builds.SWAP_PAIRS}
    top = {}   # a team's two highest points lines tonight
    for key, players in rows.items():
        pts = sorted(((L["line"], pid) for (_, pid), ls in players.items() for L in ls if L["stat"] == "pts"), reverse=True)
        top[key] = {pid for _, pid in pts[:2]}

    def on(key, ia, A, ib, B):
        sa, sb = A["stat"], B["stat"]
        if (sa, sb) == ("ast", "pts") and (ia, ib) in feed or (sa, sb) == ("pts", "ast") and (ib, ia) in feed:
            return "feed"
        if sa == sb == "pts" and ia in top[key] and ib in top[key]:
            return "mates"
        if sa == sb and (frozenset((ia, ib)), sa) in split:
            return "split"
        if frozenset((ia, ib)) in swap and {sa, sb} <= {"ast", "pts"}:
            return "swap"
        return None
    return on


# The league's r by blocks (Max, 12-17, on Caldwell-Pope Over 1.5 assists priced at the league's +0.083 with a
# teammate's points: "should we update the R for a block of points and a block of assist? might need to make a new
# correlation table. like 2 isn't very many."). The file's prior is one number a stat pair, and it is measured only on
# players averaging 3+ assists, 10+ points, 4+ rebounds, 1.2+ threes (nba_teammate_correlations.py LOW): a 1.5 assists
# line was never in it. Here: every two current teammates, each season of the logs, the games both played 15+ minutes
# (10 at least), each leg hit or missed at the player's own median line, pooled by the two stats and by a block of
# each player's average; a block's r held toward the stat pair's by NBA_BLOCK_K games. 12-17, a teammate's assists
# with another's points: a passer under 2 a game with a 20+ scorer -0.02, with a 13 to 20 scorer +0.04; a 5.5+ passer
# with a 20+ scorer +0.14. Tonight's line picks the block.
NBA_BLOCKS = {"pts": (8, 13, 20), "reb": (3, 5, 8), "ast": (2, 3.5, 5.5), "tpm": (0.8, 1.6, 2.5)}
NBA_BLOCK_K, NBA_BLOCK_MIN = 3000, 15
_COL = {"pts": 3, "reb": 4, "ast": 5, "tpm": 6}


def nba_block(stat, v):
    return sum(v >= e for e in NBA_BLOCKS[stat])


def block_name(stat, i):
    e = NBA_BLOCKS[stat]
    return f"under {e[0]:g}" if i == 0 else f"{e[-1]:g}+" if i == len(e) else f"{e[i - 1]:g} to {e[i]:g}"


def nba_block_priors(path=None):
    """{ (x, y, block of A's x, block of B's y): (r, games) } and { (x, y): (r, games) } off the teammate logs."""
    import math
    import statistics
    d = json.load(open(path or os.path.join(DATA, "nba_teammate_logs.json")))
    teams = {}
    for p in d["players"]:
        teams.setdefault(p["team"], []).append(str(p["id"]))
    pool = {}
    for season in d["seasons"]:
        logs = {pid: {r[0]: r for r in rows if r[1] == season and r[2] >= NBA_BLOCK_MIN} for pid, rows in d["logs"].items()}
        for ids in teams.values():
            for ia in ids:
                for ib in ids:
                    if ia == ib:
                        continue
                    games = sorted(set(logs.get(ia, {})) & set(logs.get(ib, {})))
                    if len(games) < 10:   # (two who met as opponents share four games a season at most)
                        continue
                    for x, cx in _COL.items():
                        xs = [logs[ia][g][cx] for g in games]
                        lx, bx = math.floor(statistics.median(xs)) + 0.5, nba_block(x, sum(xs) / len(xs))
                        for y, cy in _COL.items():
                            ys = [logs[ib][g][cy] for g in games]
                            ly, by = math.floor(statistics.median(ys)) + 0.5, nba_block(y, sum(ys) / len(ys))
                            pool.setdefault((x, y, bx, by), []).extend((u > lx, v > ly) for u, v in zip(xs, ys))
    flat = {}
    for (x, y, _, _), rows in pool.items():
        flat.setdefault((x, y), []).extend(rows)
    flat = {k: (_two_by_two(v) or 0.0, len(v)) for k, v in flat.items()}
    out = {}
    for k, rows in pool.items():
        r, r0 = _two_by_two(rows), flat[k[:2]][0]
        out[k] = ((len(rows) * (r0 if r is None else r) + NBA_BLOCK_K * r0) / (len(rows) + NBA_BLOCK_K), len(rows))
    return out, flat


def top_usd(m):
    """The dollars a taker can stake at the top of the thinner side of a Novig market. A bid of q contracts
    at p is q x (1 - p) dollars for the taker of the other side (the catalog's qty is contracts: depth.novig_qty)."""
    try:
        return min(float(o["bid"]["qty"]) * (1 - float(o["bid"]["price"])) for o in m["outcomes"])
    except (KeyError, TypeError, ValueError):
        return 0.0


def day_of(ms):
    """The day a game's props are keyed under on Live FVs (ET, legFair.js gameDay), or ""."""
    return time.strftime("%Y-%m-%d", time.gmtime(float(ms) / 1000 - 5 * 3600)) if ms else ""


def legs_of(markets, fairs, who, a, stats=STATS, sport="nba"):
    """{ (event, team): { player: [leg, ...] } }: each player's a.lines lines a stat nearest even money, both sides."""
    rows = {}
    for m in markets:
        if novig.STAT.get(m.get("marketType")) not in stats or m.get("status") != "OPEN":
            continue
        name = novig.player_name(m)
        me = who.get(novig.norm(name))
        if not me:
            continue
        try:
            q = novig.quote(m)
        except (KeyError, ValueError, TypeError):
            continue
        if "over" not in q["ids"] or "under" not in q["ids"]:
            continue
        app = fairs.get(f"{sport}|{app_key(name)}|{q['stat']}|{num(q['line'])}|{day_of(q.get('starts'))}") or {}   # this game's, not his next one's on the same line
        if app.get("over") or app.get("under"):
            # (the app lists the side its slips are on; a side it doesn't list is one less the other)
            fo = app.get("over") or 1 - app["under"]
            fu, src = app.get("under") or 1 - fo, "app"
        elif a.own_books and q["fo"] is not None and q["spread"] is not None and q["spread"] <= a.max_spread and top_usd(m) >= a.min_size:
            # Novig's own book prices a leg only with --min-size on its thinner side (Max, 12-17, on Ja Morant Under
            # 24.5 points + assists, $22 on one side and nothing on the other, in six leads: "this is not deep
            # enough to price FV"). The top of the book is all the catalog gives.
            fo, fu, src = q["fo"], q["fu"], "nv"
        else:
            continue
        if not a.leg_lo <= fo <= a.leg_hi:
            continue
        rows.setdefault((m["eventId"], me[1]), {}).setdefault((name, me[0]), {}).setdefault(q["stat"], []).append(
            {"stat": q["stat"], "line": q["line"], "fo": fo, "fu": fu, "src": src, "usd": top_usd(m), "ids": q["ids"], "starts": q["starts"],
             "ask": {"over": q["ask"], "under": 1 - q["bid"]}})
    for team in rows.values():
        for pl, by in team.items():
            team[pl] = [L for st in by.values() for L in sorted(st, key=lambda L: abs(L["fo"] - 0.5))[:a.lines]]
    return rows


def candidates(rows, rs, prior, a, asked=frozenset(), blocks=None):
    out, on = [], (lambda *x: None) if getattr(a, "with_app", False) else app_builds(rows)
    a.skipped = 0
    for (event, team), players in rows.items():
        ps = sorted(players.items())
        for i, ((na, ia), la) in enumerate(ps):
            for (nb, ib), lb in ps[i + 1:]:
                for A in la:
                    for B in lb:
                        if on((event, team), ia, A, ib, B) or (not getattr(a, "with_app", False) and
                                                               frozenset(((novig.norm(na), A["stat"]), (novig.norm(nb), B["stat"]))) in asked):
                            a.skipped += 1
                            continue
                        got = rs.get((ia, ib, A["stat"], B["stat"]))
                        p0 = float(prior.get(f"{A['stat']}+{B['stat']}", 0.0))
                        r, n = got[:2] if got else (p0, 0)
                        what = f"a teammate's {NAMES[A['stat']]} with another's {NAMES[B['stat']]}"
                        cell = blocks and blocks.get((A["stat"], B["stat"], nba_block(A["stat"], A["line"]), nba_block(B["stat"], B["line"])))
                        if cell:
                            # the league's r for players of these two sizes (nba_block_priors), and the pair's own
                            # read held toward that, by the file's 150 games, in place of the one r a stat pair
                            p0 = cell[0]
                            r = (n * got[2] + 150 * p0) / (n + 150) if got else p0
                            what = (f"a player at {block_name(A['stat'], nba_block(A['stat'], A['line']))} {NAMES[A['stat']]} with a teammate at "
                                    f"{block_name(B['stat'], nba_block(B['stat'], B['line']))} {NAMES[B['stat']]} ({cell[1]:,} games of such pairs)")
                        # why this r, for the readback (Max, 12-17: "what correlation did you use that? and reason?")
                        why = (f"their own: {n} games together read {got[2]:+.2f}, held toward the league's {p0:+.2f} for {what}" if got else
                               f"the league's r for {what}: under 10 games together")
                        nr = NOVIG_R.get("+".join(sorted((A["stat"], B["stat"]))), 0.0)
                        for sa, sb in (("over", "over"), ("under", "under"), ("over", "under"), ("under", "over")):
                            pa, pb = A["fo" if sa == "over" else "fu"], B["fo" if sb == "over" else "fu"]
                            way = 1 if sa == sb else -1   # the two legs as picked move together at r, or at -r
                            j = sgp.joint(way * r, pa, pb)
                            guess = min(0.99, max(0.01, sgp.joint(way * nr, pa, pb)))   # Novig's price at its own median r
                            pred = j * novig.slip_multiplier(guess) - 1
                            if pred * 100 < a.min_pred:
                                continue
                            out.append({"team": team, "event": event, "starts": A["starts"], "r": way * r, "n": n, "j": j, "pred": pred,
                                        "why": why, "legs": [leg(na, A, sa, pa), leg(nb, B, sb, pb)]})
    out.sort(key=lambda c: -c["pred"])
    return out


def leg(name, L, side, p):
    """A slip's leg as the table and the file carry it. text: the player's whole name (Max, 12-17: "always add last
    full player names"): two Johnsons on one team read as one."""
    return {"who": name, "stat": L["stat"], "line": L["line"], "side": side, "p": p, "src": L["src"], "usd": L.get("usd"), "id": L["ids"][side],
            "text": f"{name} {'O' if side == 'over' else 'U'}{num(L['line'])} {NAMES[L['stat']]}"}


def label(c):
    return " · ".join(L["text"] for L in c["legs"])


def implied_r(q, pa, pb):
    """The r at which the copula gives Novig's price q for legs at pa and pb: Novig's own r, its hold inside it."""
    lo, hi = -0.99, 0.99
    for _ in range(40):
        m = (lo + hi) / 2
        if sgp.joint(m, pa, pb) < q:
            lo = m
        else:
            hi = m
    return (lo + hi) / 2


# ---------------------------------------------------------------------------------------------------------------
# College basketball (--league cbb; Max, 12-17: "do CBB here as well. dont do builds form app, jsut here"). Novig
# lists no college player props, only a game's lines, so a slip is two of one game's lines: its spread, total,
# moneyline, each team's total, and the first half's spread, total and each team's total. The app's CBB board asks
# 41 shapes of those (the keys of public/data/cbb_line_correlations.json "shapes"); this asks every other pair, each
# way round. The first half's moneyline is left out (a tied half voids it on Novig: scan.void_fold's job).
# r is measured here the way the app's is (scripts/cbb_line_correlations.py): on every game of
# public/data/cbb_game_lines.json against its closing lines, the two legs' hit record turned into the copula's r,
# all games and by size of spread (a band's r held toward the all-games r by CBB_K games).
CBB_TYPES = "MONEY,SPREAD,TOTAL,TEAM_TOTAL,SPREAD_1H,TOTAL_1H,TEAM_TOTAL_1H"
CBB_BANDS = ((0, 6), (6, 12), (12, 20), (20, 99))
CBB_K = 3000
# group -> (the side that is its base, the other side); a pair's r is the two bases', its sign turned once a side
CBB_SIDES = {"cover": ("fav_cover", "dog_cover"), "tot": ("over", "under"), "ml": ("fav_ml", "dog_ml"),
             "fav_tt": ("fav_tt_over", "fav_tt_under"), "dog_tt": ("dog_tt_over", "dog_tt_under"),
             "h1cover": ("fav_1h_cover", "dog_1h_cover"), "h1tot": ("1h_over", "1h_under"),
             "fav_h1tt": ("fav_1h_tt_over", "fav_1h_tt_under"), "dog_h1tt": ("dog_1h_tt_over", "dog_1h_tt_under")}
# Novig's own r for two groups' bases, where a probe measured it (filled from a run's --json "novig_r"); a pair not
# here is guessed at our r, so its asks are ordered by nothing and come after the ones that are.
NOVIG_R_CBB = {}
# The pairs the app's Novig CBB board asks (scan.cfb_candidates): its own, then its later builds below. Until 12-22 every
# pair cbb_line_correlations.json measures was left out as the app's, and 16 of those no board asks (a moneyline with the
# total, a total with the other half's team total, a spread with a team total against it): asked here now (Max, 12-22: "And
# add"). The check holds these lists, together, to the pairs that board builds (scripts/fixtures/builders/golden.json).
CBB_PAIRS = ("fav_cover+over", "dog_cover+under", "fav_tt_under+dog_tt_under", "fav_tt_under+under", "dog_cover+dog_tt_under",
             "fav_1h_cover+fav_cover", "fav_1h_ml+fav_ml", "dog_1h_ml+dog_ml", "fav_tt_over+dog_tt_over", "fav_tt_over+over",
             "dog_tt_under+under", "dog_tt_over+over", "fav_cover+fav_tt_over", "dog_ml+dog_tt_over", "dog_1h_cover+dog_cover",
             "1h_under+under", "1h_over+over",
             "fav_1h_cover+fav_tt_over", "dog_1h_cover+dog_tt_over", "fav_1h_cover+dog_tt_under", "dog_1h_cover+fav_tt_under")   # (these four: scan.CFB_H1C)
# The app's Against the grain build (scan.CBB_AGAINST, 12-17: the board's pairs with one leg turned, once this scan's
# leads): the app's now, so left out here. The check holds this list to scan.py's.
CBB_AGAINST = ("dog_cover+fav_tt_over", "fav_cover+fav_tt_under", "fav_cover+dog_tt_over",
               "dog_cover+fav_1h_cover", "fav_cover+dog_1h_cover", "fav_tt_over+dog_tt_under", "fav_tt_under+dog_tt_over")
# The app's Total with the first half build (scan.CBB_H1X, 12-18: this scan's Over + 1H Tulane -7.5 lead): the app's
# now, so left out here too; the underdog's with the Over since 12-22 (this scan's Over + 1H Indiana State +15.5 lead).
# The check holds this list to scan.py's.
CBB_H1X = ("fav_1h_cover+over", "dog_1h_cover+under", "dog_1h_cover+over")
# The app's first-half Over with a side build (scan.CBB_H1O, 12-19: this scan's 1H Samford -2.5 + 1H Over 74.5,
# Abilene Christian ML + 1H Over 72.5 and Stetson +2.5 + 1H Over 72.5 leads): the app's now, so left out here too.
CBB_H1O = ("fav_1h_cover+1h_over", "dog_1h_cover+1h_over", "fav_ml+1h_over", "dog_ml+1h_over", "fav_cover+1h_over", "dog_cover+1h_over")


def cbb_rs(path=None):
    """{ (group a, group b): [r in each of CBB_BANDS], and ("all", a, b): (r, n) } off the games on disk."""
    d = json.load(open(path or os.path.join(DATA, "cbb_game_lines.json")))
    cor = json.load(open(os.path.join(DATA, "cbb_line_correlations.json")))
    slope, share = float(cor.get("first_half_slope") or 0.546), float(cor.get("first_half_share") or 0.471)
    hits = []   # (size of spread, { group: True / False / None (a push) })
    for g in d["games"]:
        try:
            hs, as_, h1, a1, sp, tot = (float(x) for x in g[2:8])
        except (TypeError, ValueError):
            continue
        if sp == 0:
            continue
        s = abs(sp)
        f, dg, f1, d1 = (hs, as_, h1, a1) if sp < 0 else (as_, hs, a1, h1)
        s1, t1 = s * slope, tot * share
        cmpv = lambda v, line: None if v == line else v > line   # noqa: E731
        hits.append((s, {"cover": cmpv(f - dg, s), "tot": cmpv(f + dg, tot), "ml": cmpv(f - dg, 0),
                         "fav_tt": cmpv(f, (tot + s) / 2), "dog_tt": cmpv(dg, (tot - s) / 2),
                         "h1cover": cmpv(f1 - d1, s1), "h1tot": cmpv(f1 + d1, t1),
                         "fav_h1tt": cmpv(f1, (t1 + s1) / 2), "dog_h1tt": cmpv(d1, (t1 - s1) / 2)}))

    def r_of(rows, x, y):
        ok = [(h[x], h[y]) for _, h in rows if h[x] is not None and h[y] is not None]
        n = len(ok)
        if n < 200:
            return None, n
        pa, pb, both = sum(u for u, _ in ok) / n, sum(v for _, v in ok) / n, sum(u and v for u, v in ok) / n
        if not (0.02 < pa < 0.98 and 0.02 < pb < 0.98):
            return None, n
        return implied_r(both, pa, pb), n

    out, gs = {}, list(CBB_SIDES)
    for i, x in enumerate(gs):
        for y in gs[i + 1:]:
            ra, na = r_of(hits, x, y)
            if ra is None:
                continue
            out[("all", x, y)] = (ra, na)
            band = []
            for lo, hi in CBB_BANDS:
                rb, nb = r_of([h for h in hits if lo <= h[0] < hi], x, y)
                band.append(ra if rb is None else (nb * rb + CBB_K * ra) / (nb + CBB_K))
            out[(x, y)] = band
    return out


def cbb_app_shapes():
    """The pairs the app's CBB board asks: { frozenset of two sides' names }."""
    return {frozenset(k.split("+")) for k in CBB_PAIRS + CBB_AGAINST + CBB_H1X + CBB_H1O}


def cbb_two_way(m, fairs, a):
    """[(outcome, fair, src), (outcome, fair, src)] for a two-outcome line, or None: the app's fair where it lists
    both sides, else Novig's own book where it is no wider than --max-spread, each side devigged worst case."""
    o = m.get("outcomes") or []
    if len(o) != 2:
        return None
    app = [(fairs.get(f"cbb|o|{x.get('outcomeId')}") or {}).get("x") for x in o]
    if all(app):
        return [(o[0], app[0], "app"), (o[1], app[1], "app")]
    if not a.own_books:   # the app's fair or none (main's --own-books)
        return None
    try:
        b0, b1 = float(o[0]["bid"]["price"]), float(o[1]["bid"]["price"])
    except (KeyError, TypeError, ValueError):
        return None
    if not 0 < b0 < 1 - b1 < 1 or (1 - b1) - b0 > a.max_spread:
        return None
    if top_usd(m) < a.min_size:   # (too thin to price a leg off: legs_of)
        return None
    p0, p1 = sgp.devig_worst(1 - b1, 1 - b0)
    return [(o[0], p0, "nv"), (o[1], p1, "nv")]


def cbb_games(markets, fairs, a):
    """[{ game, starts, spread, legs: { group: [side leg, other side leg] } }]: each group's line nearest even money."""
    by = {}
    for m in markets:
        by.setdefault(m["eventId"], []).append(m)
    out = []
    for ms in by.values():
        name = next((m["description"].rsplit(" t", 1)[0] for m in ms if m["marketType"] == "TOTAL" and " @ " in m["description"]), None)
        if not name:
            continue
        sub = {}   # Novig's subject id -> the team's short name, as the spread and moneyline spell it (scan.cfb_candidates)
        for m in ms:
            if m["marketType"] in ("MONEY", "SPREAD"):
                for o in m["outcomes"]:
                    sub[o.get("subjectId")] = o["name"] if m["marketType"] == "MONEY" else o["name"].rpartition(" ")[0]
        full = {m["outcomes"][0].get("subjectId"): m["description"].rsplit(" ", 2)[0] for m in ms if m["marketType"] == "TEAM_TOTAL"}
        nm = {t: full.get(i, t) for i, t in sub.items()}   # the team's whole name where a team total gives it
        rungs = {}   # group -> [(|fair - 0.5|, [leg, leg])]
        # the favourite: the side giving points on the full-game spread nearest even money
        sps = [t for m in ms if m["marketType"] == "SPREAD" for t in [cbb_two_way(m, fairs, a)] if t]
        if not sps:
            continue
        t0 = min(sps, key=lambda t: abs(t[0][1] - 0.5))
        tm0, _, ln0 = t0[0][0]["name"].rpartition(" ")
        tm1 = t0[1][0]["name"].rpartition(" ")[0]
        fav, dog, spread = (tm0, tm1, abs(float(ln0))) if float(ln0) < 0 else (tm1, tm0, abs(float(ln0)))
        for m in ms:
            typ = m["marketType"]
            if typ not in CBB_TYPES.split(","):
                continue
            t = cbb_two_way(m, fairs, a)
            if not t or not all(a.leg_lo <= p <= a.leg_hi for _, p, _ in t):
                continue
            half, pre = typ.endswith("_1H"), "1H " if typ.endswith("_1H") else ""
            legs = []
            for i, (o, p, src) in enumerate(t):
                L = {"id": o["outcomeId"], "p": p, "src": src, "usd": top_usd(m), "line": float(m["strike"]), "who": ""}
                if typ == "MONEY":
                    if o["name"] not in (fav, dog):
                        break
                    L.update(group="ml", side="fav_ml" if o["name"] == fav else "dog_ml", text=f"{nm.get(o['name'], o['name'])} ML")
                elif typ in ("SPREAD", "SPREAD_1H"):
                    tm, _, ln = o["name"].rpartition(" ")
                    if tm not in (fav, dog):
                        break
                    g = "h1cover" if half else "cover"
                    L.update(group=g, line=float(ln), side=CBB_SIDES[g][0 if tm == fav else 1], text=f"{pre}{nm.get(tm, tm)} {ln}")
                elif typ in ("TOTAL", "TOTAL_1H"):
                    g = "h1tot" if half else "tot"
                    L.update(group=g, side=CBB_SIDES[g][i], text=f"{pre}{'Over' if i == 0 else 'Under'} {L['line']:g}")
                else:
                    tm = sub.get(o.get("subjectId"))
                    if tm not in (fav, dog):
                        break
                    g = ("fav" if tm == fav else "dog") + ("_h1tt" if half else "_tt")
                    L.update(group=g, side=CBB_SIDES[g][i], text=f"{pre}{nm.get(tm, tm)} team total {'Over' if i == 0 else 'Under'} {L['line']:g}")
                L["stat"] = L["side"]
                legs.append(L)
            if len(legs) == 2:
                rungs.setdefault(legs[0]["group"], []).append((abs(legs[0]["p"] - 0.5), legs))
        if len(rungs) < 2:
            continue
        out.append({"game": name, "starts": ms[0].get("startsTs"), "spread": spread,
                    "legs": {g: [L for _, pair in sorted(v, key=lambda x: x[0])[:a.lines] for L in pair] for g, v in rungs.items()}})
    return out


def cbb_candidates(games, rs, a):
    app = set() if getattr(a, "with_app", False) else cbb_app_shapes()
    out, a.skipped = [], 0
    for G in games:
        band = next((i for i, (lo, hi) in enumerate(CBB_BANDS) if lo <= G["spread"] < hi), len(CBB_BANDS) - 1)
        gs = [g for g in CBB_SIDES if g in G["legs"]]
        for i, x in enumerate(gs):
            for y in gs[i + 1:]:
                if (x, y) not in rs:
                    continue
                r0, n = rs[(x, y)][band], rs[("all", x, y)][1]
                if abs(r0) >= a.max_r:   # one leg all but decides the other (a moneyline and its spread): not a slip
                    continue
                nr0 = NOVIG_R_CBB.get(f"{x}+{y}")
                for A in G["legs"][x]:
                    for B in G["legs"][y]:
                        if frozenset((A["side"], B["side"])) in app:
                            a.skipped += 1
                            continue
                        way = (1 if A["side"] == CBB_SIDES[x][0] else -1) * (1 if B["side"] == CBB_SIDES[y][0] else -1)
                        j = sgp.joint(way * r0, A["p"], B["p"])
                        if not 0.02 < j < 0.9:
                            continue
                        guess = min(0.99, max(0.01, sgp.joint(way * nr0, A["p"], B["p"]) if nr0 is not None else j * 1.02))
                        pred = j * novig.slip_multiplier(guess) - 1
                        if pred * 100 < a.min_pred:
                            continue
                        out.append({"game": G["game"], "starts": G["starts"], "shape": f"{A['side']}+{B['side']}", "known": nr0 is not None,
                                    "r": way * r0, "n": n, "j": j, "pred": pred, "legs": [dict(A), dict(B)],
                                    "why": f"measured: {n:,} college games against their closing lines, games with a {CBB_BANDS[band][0]} to "
                                           f"{CBB_BANDS[band][1]} point spread held toward all games"})
    out.sort(key=lambda c: (not c["known"], -c["pred"]))
    return out


# ---------------------------------------------------------------------------------------------------------------
# NFL and NHL (--league nfl, nhl; Max, 12-17: "add nfl as well, and nhl."): two teammates, any two stats, all four
# ways, as the NBA's. r comes off the game logs here, since the app's files hold only the pairs its builds ask:
#   the pair's own: the games both played for one team, each leg hit or missed at tonight's line, as the copula's r;
#   a prior: every two current teammates in the league with LOG_MIN games together, by their positions and the two
#     stats, each leg hit or missed at the player's own median, pooled into one r;
#   the pair's own held toward the prior by LOG_K games (150, the NBA file's k: an NFL pair has 30 games at most, so it is mostly the prior).
# The NHL's r is not that one but the app's own (12-22; nhl_r): the league's average is over all teammates, most of whom
# hardly share the ice, and it was held on linemates too.
# Left to the app: NFL, a QB with a teammate where the stacks file has the two stats' row (QB stacks), and two
# non-QB teammates' Over + Over on the stats Teammates asks (scan.NFL_MATE_STATS); NHL, Over + Over for two skaters
# the teammates file gives r 0.20 or better, their own 0.25, half their 5-on-5 minutes on one line (rules.py
# mate_r, nhl_own, line_share), or two forwards on one first or second line tonight, and those pairs' 0 points + 0 points (12-22); and with --app any two players' two stats the app priced in two days.
LOG_MIN, LOG_K = 8, 150
# NHL: no shots on goal. On 12-17 Novig's price for a shots leg with any teammate's leg implied an r of +0.3 to +0.99
# whichever way the two were picked (119 quotes, none within 9% of fair): its hold on those, not a view.
LOG_STATS = {"nfl": ("rec", "yds", "td", "car", "ryds", "rry", "att", "cmp", "pyds", "ptd", "int"), "nhl": ("g", "ast", "pts", "blk")}
LOG_LEAGUE = {"nfl": "NFL", "nhl": "NHL"}


def sport_logs(league):
    """{ id: { name, team, grp, games: { game key: { stat: value } } } }: a game key is the same for two players
    only where they played that game for one team."""
    out = {}
    if league == "nfl":
        d = json.load(open(os.path.join(DATA, "nfl_correlations.json")))
        for p in d["players"]:
            games = p.get("games")
            games = json.loads(games) if isinstance(games, str) else games or []
            by = {}
            for g in games:
                v = {k: float(g[k]) for k in ("rec", "yds", "td", "car", "ryds", "att", "cmp", "pyds", "ptd", "int") if isinstance(g.get(k), (int, float))}
                if "ryds" in v and "yds" in v:
                    v["rry"] = v["ryds"] + v["yds"]
                by[(g.get("s"), g.get("wk"), g.get("opp"))] = v
            out[str(p["athlete_id"])] = {"name": p["name"], "team": p["team_abbr"], "grp": p["group"], "games": by}
    else:
        d = json.load(open(os.path.join(DATA, "nhl_game_logs.json")))
        cur = {p["key"]: p for p in json.load(open(os.path.join(DATA, "nhl_correlations.json")))["players"]}
        for key, p in d["players"].items():
            c = cur.get(key)
            if not c:
                continue
            by = {(g[0], g[1]): {"g": float(g[2]), "ast": float(g[3]), "pts": float(g[2] + g[3]), "sog": float(g[4]), "blk": float(g[5])}
                  for g in p["games"] if len(g) >= 7 and g[6] >= 600}   # 10+ minutes, as the app's files count a game
            out[key] = {"name": c["name"], "team": c["team_abbr"], "grp": c["grp"], "games": by}
    return out


def _two_by_two(rows):
    """The copula's r of [(hit a, hit b)], or None where a leg nearly always or never hits."""
    n = len(rows)
    if not n:
        return None
    pa, pb, both = sum(u for u, _ in rows) / n, sum(v for _, v in rows) / n, sum(u and v for u, v in rows) / n
    if not (0.03 < pa < 0.97 and 0.03 < pb < 0.97):
        return None
    return implied_r(both, pa, pb)


def log_priors(players, stats):
    """{ (grp a, grp b, stat x, stat y): (r, games) } pooled over every two current teammates with LOG_MIN games together."""
    import statistics
    teams = {}
    for pid, p in players.items():
        teams.setdefault(p["team"], []).append(pid)
    med = {pid: {s: statistics.median(v) for s in stats for v in [[g[s] for g in p["games"].values() if s in g]] if len(v) >= LOG_MIN}
           for pid, p in players.items()}
    pool = {}
    for ids in teams.values():
        for i, ia in enumerate(ids):
            for ib in ids[i + 1:]:
                A, B = players[ia], players[ib]
                shared = [k for k in A["games"] if k in B["games"]]
                if len(shared) < LOG_MIN:
                    continue
                for x, mx in med[ia].items():
                    for y, my in med[ib].items():
                        rows = [(A["games"][k][x] > mx, B["games"][k][y] > my) for k in shared if x in A["games"][k] and y in B["games"][k]]
                        pool.setdefault((A["grp"], B["grp"], x, y), []).extend(rows)
                        pool.setdefault((B["grp"], A["grp"], y, x), []).extend((v, u) for u, v in rows)
    out = {}
    for k, rows in pool.items():
        r = _two_by_two(rows) if len(rows) >= 300 else None
        if r is not None:
            out[k] = (r, len(rows))
    return out


def log_r(players, prior, ia, A, ib, B):
    """(r, games together, why) for teammates ia's leg A and ib's leg B, both as Overs; None with nothing to go on."""
    pa, pb = players[ia], players[ib]
    pr = prior.get((pa["grp"], pb["grp"], A["stat"], B["stat"]))
    rows = [(ga[A["stat"]] > A["line"], gb[B["stat"]] > B["line"]) for k, ga in pa["games"].items() for gb in [pb["games"].get(k)]
            if gb and A["stat"] in ga and B["stat"] in gb]
    own = _two_by_two(rows) if len(rows) >= LOG_MIN else None
    if pr is None and own is None:
        return None
    p0 = pr[0] if pr else 0.0
    what = f"a {pa['grp']}'s {NAMES[A['stat']]} with a teammate {pb['grp']}'s {NAMES[B['stat']]}"
    if own is None:
        return p0, 0, f"the league's r for {what} ({pr[1]:,} games of such pairs): under {LOG_MIN} games together"
    return ((len(rows) * own + LOG_K * p0) / (len(rows) + LOG_K), len(rows),
            f"their own: {len(rows)} games together read {own:+.2f} at these lines, held toward the league's {p0:+.2f} for {what}")


# What the teammates file has no numbers for (nhl_r), measured 12-22 on its own pairs by the share of ice they skate
# together, two forwards (r over all of them, then at 60% of ice or more):
#   blocks with a teammate's points +0.01, -0.03; with his assists +0.01, -0.02; with his goal +0.01, -0.01; with his blocks +0.02, +0.04
#   assists with a teammate's points +0.12, +0.46; a goal with a teammate's goal -0.02, +0.05
# So a blocks leg's r does not hang on the line, and the old way (log_r) is right for it. The others' does: not priced.
NHL_FLAT = ("blk",)


def nhl_lines_read(teams):
    """The teams whose lines tonight can be read off Daily Faceoff (nhl_tonight). Asked once a team here: a page that
    can't be read is asked again at every call, and a run prices thousands of pairs."""
    import nhl_tonight
    return {t for t in teams if nhl_tonight.lines(t)}


def nhl_r(players, prior, M, ia, A, ib, B, tonight=False):
    """(r, games together, why) for two NHL teammates' legs, both as Overs: the app's own r (scan.nhl_mate_r off M, the
    teammates file): the pair's shrunk r on their games, else a + b x their share of ice time for their positions,
    each at tonight's share (tonight: the team's lines were read; else their last 10 games' share). None where it can't
    be priced: a stat pair or line the file has no numbers for (blocks aside: NHL_FLAT), or a pair whose share of ice
    is not known. Until 12-22 every pair was held toward one league average whoever skated with whom (+0.14 for two
    forwards' points, held by 150 games), so Necas + MacKinnon's points came out +0.31 where the app has +0.57, and an
    Under with a linemate's Over looked like +EV."""
    if A["stat"] in NHL_FLAT or B["stat"] in NHL_FLAT:
        return log_r(players, prior, ia, A, ib, B)
    import scan
    P = {i: {"key": i, "grp": players[i]["grp"], "name": players[i]["name"], "team_abbr": players[i]["team"], "toi_mean": 0.0} for i in (ia, ib)}
    for p, X, q, Y in ((ia, A, ib, B), (ib, B, ia, A)):   # (the file has a goal with a teammate's points, not the other way)
        kind, lines = f"{X['stat']}_{Y['stat']}", f"{float(X['line'])}|{float(Y['line'])}"
        if lines not in (M["priors"]["values"].get(P[p]["grp"] + P[q]["grp"], {}).get(kind) or {}):
            continue
        r, n, note = scan.nhl_mate_r(M, P[p], P[q], X["stat"], float(X["line"]), Y["stat"], float(Y["line"]), tonight=tonight)
        if r is None or (not n and not note):
            return None   # (no share of ice known: what is left is the average at their ice time, linemates or not)
        what = f"a {P[p]['grp']}'s {NAMES[X['stat']]} with a teammate {P[q]['grp']}'s {NAMES[Y['stat']]}"
        if n:
            own = M["pairs"][f"{p}>{q}"][kind][lines]
            why = f"the app's r: {n} games together read {own[1]:+.2f} at these lines, held toward pairs who share as much ice: {own[0]:+.2f}"
        else:
            why = f"the app's r for {what} by share of ice (too few games of their own)"
        return r, n, why + (f"; {note}" if note else "")
    return None


def log_app(league, players):
    """on(ia, A, ib, B, side a, side b) -> True where the app's own builds ask this slip."""
    if league == "nfl":
        try:
            stack = {(e["qb"], e["stat"]) for e in json.load(open(os.path.join(DATA, "nfl_stack_correlations.json"))).get("stack") or []}
        except (OSError, ValueError):
            stack = set()
        mates = {"RR": {("yds", "yds"), ("rec", "rec"), ("td", "td")}, "BR": {("ryds", "yds"), ("td", "td")},
                 "RB": {("yds", "ryds"), ("td", "td")}, "BB": {("ryds", "ryds"), ("td", "td")}}   # scan.NFL_MATE_STATS
        kind = lambda g: "R" if g in ("WR", "TE") else "B" if g == "RB" else "Q"   # noqa: E731

        def on(ia, A, ib, B, sa, sb):
            ka, kb = kind(players[ia]["grp"]), kind(players[ib]["grp"])
            if ka == "Q" or kb == "Q":
                q, o = (A, B) if ka == "Q" else (B, A)
                return (q["stat"], o["stat"]) in stack
            return sa == sb == "over" and (A["stat"], B["stat"]) in mates.get(ka + kb, ())
        return on
    try:
        M = json.load(open(os.path.join(DATA, "nhl_teammate_correlations.json"))).get("pairs") or {}
    except (OSError, ValueError):
        M = {}
    KINDS = {("pts", "pts"), ("g", "pts"), ("g", "ast"), ("ast", "ast")}   # scan.NHL_MATE_KINDS

    def on(ia, A, ib, B, sa, sb):
        zero = sa == sb == "under" and A["stat"] == B["stat"] == "pts" and A["line"] == B["line"] == 0.5
        if not (sa == sb == "over" or zero):   # (0 points + 0 points: the app's since 12-22)
            return False
        # two forwards on one first or second line tonight: the app asks them whatever their past (12-22; rules.py nhl_new_line)
        if players[ia]["grp"] == players[ib]["grp"] == "F" and (A["stat"], B["stat"]) in KINDS | {(y, x) for x, y in KINDS}:
            import nhl_tonight
            on_ = nhl_tonight.line_of(players[ia]["team"], players[ia]["name"], players[ib]["name"])
            if on_ and on_.split(" ")[-1] in ("F1", "F2"):
                return True
        for a_, b_, x, y in ((ia, ib, A, B), (ib, ia, B, A)):
            e = M.get(f"{a_}>{b_}") or {}
            v = (e.get(f"{x['stat']}_{y['stat']}") or {}).get(f"{num(x['line'])}|{num(y['line'])}")
            if v and v[0] >= 0.20 and v[1] >= 0.25 and (e.get("line") or [0, 0])[1] >= 0.5:
                return True
        return False
    return on


def log_candidates(rows, players, prior, a, asked=frozenset(), mates=None):
    """mates: the NHL's teammates file, read here when not given."""
    on = (lambda *x: False) if a.with_app else log_app(a.league, players)
    if a.league == "nhl":
        M = mates or json.load(open(os.path.join(DATA, "nhl_teammate_correlations.json")))
        read = nhl_lines_read({team for _, team in rows})
    out, a.skipped = [], 0
    for (event, team), ps in rows.items():
        ps = sorted(ps.items())
        for i, ((na, ia), la) in enumerate(ps):
            for (nb, ib), lb in ps[i + 1:]:
                for A in la:
                    for B in lb:
                        got = nhl_r(players, prior, M, ia, A, ib, B, team in read) if a.league == "nhl" else log_r(players, prior, ia, A, ib, B)
                        if got is None:
                            continue
                        r, n, why = got
                        hist = not a.with_app and frozenset(((novig.norm(na), A["stat"]), (novig.norm(nb), B["stat"]))) in asked
                        for sa, sb in (("over", "over"), ("under", "under"), ("over", "under"), ("under", "over")):
                            if hist or on(ia, A, ib, B, sa, sb):
                                a.skipped += 1
                                continue
                            pa, pb = A["fo" if sa == "over" else "fu"], B["fo" if sb == "over" else "fu"]
                            way = 1 if sa == sb else -1
                            j = sgp.joint(way * r, pa, pb)
                            if not 0.02 < j < 0.9:
                                continue
                            pred = j * novig.slip_multiplier(min(0.99, pa * pb)) - 1   # Novig's price guessed at r 0
                            if pred * 100 < a.min_pred:
                                continue
                            out.append({"team": team, "event": event, "starts": A["starts"], "r": way * r, "n": n, "j": j, "pred": pred,
                                        "why": why, "legs": [leg(na, A, sa, pa), leg(nb, B, sb, pb)]})
    out.sort(key=lambda c: -c["pred"])
    return out


def american(x):
    return f"+{round((x - 1) * 100)}" if x >= 2 else f"-{round(100 / (x - 1))}"


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--league", default="nba", choices=("nba", "cbb", "nfl", "nhl"),
                    help="nba, nfl, nhl: two teammates' props. cbb: two of a game's lines")
    ap.add_argument("--max-r", type=float, default=0.9, help="cbb: leave out a pair whose |r| is this or more (0.9)")
    ap.add_argument("--probe", action="store_true", help="ask in no order (a sample of every shape), to measure Novig's own r")
    ap.add_argument("--app", default=os.environ.get("WIDE_APP_URL", ""), help="the app's address, for its Live FVs: every leg's fair value")
    ap.add_argument("--own-books", action="store_true", help="price a leg the app doesn't list off Novig's own book (off: the app's fair or none)")
    ap.add_argument("--lines", type=int, default=1, help="lines a player's stat, nearest even money first (1)")
    ap.add_argument("--leg-lo", type=float, default=0.25, help="a leg's Over is at least this likely (0.25)")
    ap.add_argument("--leg-hi", type=float, default=0.75, help="and at most this (0.75)")
    ap.add_argument("--min-size", type=float, default=100, help="least dollars at the top of the thinner side of Novig's book for a leg the app doesn't list (100)")
    ap.add_argument("--max-spread", type=float, default=novig.MAX_SPREAD, help="widest Novig book for a leg the app doesn't list (0.05)")
    ap.add_argument("--min-pred", type=float, default=None, help="ask only slips at this EV%% or better on the guessed price (nba -6, nfl and nhl -9, cbb -12)")
    ap.add_argument("--workers", type=int, default=3, help="quotes in flight at once (3; Novig's pace is kept by novig.gate)")
    ap.add_argument("--max", type=int, default=600, help="quotes at most (600: ten minutes)")
    ap.add_argument("--minutes", type=float, default=20.0, help="stop asking after this long (20)")
    ap.add_argument("--min-ev", type=float, default=3.0, help="print slips at this EV%% or better (3)")
    ap.add_argument("--unit", type=float, default=250.0, help="dollars a unit (250, everyone's)")
    ap.add_argument("--json", default="", metavar="FILE", help="write every asked slip here")
    ap.add_argument("--with-app", action="store_true", help="ask the pairs the app's own builds ask too")
    ap.add_argument("--dry", action="store_true", help="list what would be asked and stop: no quote")
    a = ap.parse_args()

    if a.min_pred is None:
        a.min_pred = -100.0 if a.probe else {"nba": -6.0, "cbb": -12.0}.get(a.league, -9.0)
    fairs, why = app_fairs(a.app, a.league)
    if not fairs and not a.own_books:
        # (Max, 12-17: "use the app vs just using the lines on novig") nothing is priced off Novig's lines in its place
        print(f"wide {a.league}: the app's Live FVs were not read ({why or 'it lists no ' + a.league + ' leg now'}): "
              "no slip priced. Give --app and PAPER_READ_KEY; --own-books prices off Novig's own books.", file=sys.stderr)
        return
    if a.league == "cbb":
        markets = novig.catalog({"league": "NCAAB", "eventStatus": "OPEN_PREGAME", "marketType": CBB_TYPES})
        games = cbb_games(markets, fairs, a)
        cands = cbb_candidates(games, cbb_rs(), a)
        nlegs, where = sum(len(v) for G in games for v in G["legs"].values()), f"{len(games)} games"
    else:
        if a.league == "nba":
            who, rs, prior = pair_rs()
            markets = novig.fetch("NBA", STATS)
            rows = legs_of(markets, fairs, who, a)
            cands = candidates(rows, rs, prior, a, set() if a.with_app else app_pairs(a.app), nba_block_priors()[0])
        else:
            players = sport_logs(a.league)
            who = {novig.norm(p["name"]): (pid, p["team"]) for pid, p in players.items()}
            markets = novig.fetch(LOG_LEAGUE[a.league], LOG_STATS[a.league])
            rows = legs_of(markets, fairs, who, a, LOG_STATS[a.league], a.league)
            cands = log_candidates(rows, players, log_priors(players, LOG_STATS[a.league]), a,
                                   set() if a.with_app else app_pairs(a.app, lg=a.league))
        # the game a row is in (Max, 12-17: "can you list the game this is?"): the two teams with legs in its event
        games = {}
        for event, team in rows:
            games.setdefault(event, set()).add(team)
        for c in cands:
            c["game"] = " vs ".join([c["team"]] + sorted(games[c["event"]] - {c["team"]}))
        nlegs, where = sum(len(v) for t in rows.values() for v in t.values()), f"{len(rows)} teams"
    if a.probe:
        import random
        random.Random(7).shuffle(cands)
    print(f"wide {a.league}: {len(markets)} Novig markets, {len(fairs)} legs off the app's Live FVs{' (' + why + ')' if why else ''}, "
          f"{nlegs} legs kept on {where}, {len(cands)} slips at {a.min_pred:g}%+ on the guessed price, "
          f"{a.skipped} left to the app's builds", file=sys.stderr)
    if a.dry:
        for c in cands[:40]:
            print(f"{c['pred'] * 100:+5.1f}%  r {c['r']:+.3f} n {c['n']:5d}  {c['game']}  {label(c)}")
        return
    from concurrent.futures import ThreadPoolExecutor
    done, t0 = [], time.time()

    def ask(c):
        if time.time() - t0 > a.minutes * 60:
            return c, None, "out of time"
        return (c,) + tuple(novig.parlay([L["id"] for L in c["legs"]]))

    asked = 0
    with ThreadPoolExecutor(max(1, a.workers)) as pool:
        answers = list(pool.map(ask, cands[:a.max]))
    for c, price, err in answers:
        if err == "out of time":
            continue
        asked += 1
        if price is None:
            c["err"] = err
            continue
        x = novig.slip_multiplier(price)
        c["x"], c["q"], c["ev"] = x, price, c["j"] * x - 1
        c["nr"] = implied_r(price, c["legs"][0]["p"], c["legs"][1]["p"])
        b = x - 1
        c["qk"] = max(0.0, (c["j"] * b - (1 - c["j"])) / b) * 0.25 * 100   # units, as scan.py's rows
        c["at"] = time.time()
        done.append(c)
    done.sort(key=lambda c: -c["ev"])
    errs = sum(1 for c in cands if c.get("err"))
    print(f"wide: asked {asked} in {time.time() - t0:.0f}s, {len(done)} priced, {errs} refused, {len(cands) - asked} not asked", file=sys.stderr)
    if a.json:
        keep = [{"league": a.league, "game": c["game"], "starts": c["starts"], "label": label(c), "shape": c.get("shape"),
                 "r": c["r"], "n": c["n"], "why": c.get("why"), "novig_r": round(c["nr"], 3), "j": round(c["j"], 4), "x": round(c["x"], 4), "ev": round(c["ev"], 4),
                 "pred": round(c["pred"], 4), "qk": round(c["qk"], 2), "at": c["at"],
                 "legs": [dict(L, p=round(L["p"], 4)) for L in c["legs"]]} for c in done]
        with open(a.json, "w") as f:
            json.dump({"at": time.time(), "asked": asked, "slips": keep}, f)
    hits = [c for c in done if c["ev"] * 100 >= a.min_ev]
    if not hits:
        print(f"No slip at {a.min_ev:g}% EV or better ({len(done)} priced).")
        return
    # Our r, Novig's (the r its price implies) and why ours is what it is: a play is the gap between the two
    print("| EV | Slip | Game | Novig | Fair | Our r | Novig's r | Why our r | QK $ | Fair from |")
    print("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
    for c in hits:
        srcs = {L["src"] for L in c["legs"]}
        src = "app" if srcs == {"app"} else "nv" if srcs == {"nv"} else "app + nv"
        thin = [L["usd"] for L in c["legs"] if L["src"] == "nv" and L.get("usd") is not None]
        if thin:   # how much stood behind the thinnest leg Novig's own book priced
            src += f" (${min(thin):,.0f} at the top)"
        legs = " · ".join(f"{L['text']} ({L['p'] * 100:.0f}%)" for L in c["legs"])
        print(f"| {c['ev'] * 100:+.1f}% | {legs} | {c['game']} | {american(c['x'])} | {american(1 / c['j'])} | "
              f"{c['r']:+.2f} | {c['nr']:+.2f} | {c.get('why') or ''} | ${c['qk'] * a.unit:,.0f} | {src} |")


if __name__ == "__main__":
    main()
