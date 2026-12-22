#!/usr/bin/env python3
"""The promo finder: a simple slip on Novig for a promo token (Max, 12-17: "novig just added promos. want to make a
project to help me find plays for it. they plays can't be as crazy as our normal plays because want 25 people to get
them for $10 each. so these will have to be pretty simple plays"; "want to be able to just sent a screenshot of promo
and the project find a play on novig for it"; "i want the scribt to live in claude and i tell it when to run. out of
the app").

Not a board and not run by the server. A Claude session runs it when Max sends a promo (the novig-promo skill), on
that machine's own IP and Novig budget (10 quotes, then 1 a second).

  python3 .claude/skills/novig-promo/promo.py --league nfl --game "SF @ LAC" --app https://<the app>
  python3 .claude/skills/novig-promo/promo.py --league nba --kind boost --boost 25 --min-odds 250 --app ...

What a promo does to a slip's payout (--kind):
  nofee  the Parlay+ token ("Higher multipliers get a larger payout increase"). It takes Novig's parlay fee off: the
         slip pays 1 / quote in place of 1 / (quote x (1 + fee)) (novig.slip_multiplier). Read off Max's two slips of
         12-17, to the cent: 2.27x became 2.38x (a 0.420 quote: 1 / 0.42 = 2.381) and 8.18x became 9.17x (a 0.109
         quote: 1 / 0.109 = 9.174).
  boost  a profit boost of --boost percent: the slip pays 1 + (x - 1) x (1 + boost).

What it does:
  1. Reads the app's own Novig slips for the league (GET /api/nba/novig-slips, the read key): each slip's legs, its
     joint fair chance at the legs' newest reads, its r. So every fair value and every correlation is the app's; this
     script models nothing. A slip the app's builds do not ask is not priced here.
     For the NFL it also builds two shapes itself that the app does not ask (Max, 12-17, sending SF -10.5 with Over
     50.5, SF's moneyline with Over 50.5 and LAC's moneyline with Omarion Hampton's anytime TD: "i was just giving you
     an example of plays"; own_nfl): a team's moneyline or main spread, or the game Over, with one of its players'
     anytime TD (the r the app's own builds use for a prop with a game line: scan.line_r, nfl_stack_correlations.json
     "game"), and a moneyline or spread with the game Over or Under (the file's "line_pairs": about 0 on 7,000 games,
     so those are near break-even). Every leg's fair value is still the app's Live FV. --no-own turns these off.
  2. Keeps the ones a group can take: --min-legs to --max-legs legs (2 to 3), the promo's game (--game), no quarter,
     first touchdown, double-double, steals or blocks leg (--markets: simple is stricter, any keeps all), every leg's
     fair chance between --leg-lo and --leg-hi, read live off --min-books exchanges' books or more. A slip paying under
     --min-price with the promo on is left out (+400; Max, 12-17: "you dont have to stick that basic. you are allowed
     to cook a little. but dont send like +150 ones. at least +400").
  3. Asks Novig for each one's price now, best first on the app's last price, --max quotes at most.
  4. Prints the slips at --min-ev % or better WITH the promo: EV = joint x promo payout - 1, the dollars that is a
     person at --stake and for --people people, and the lowest promo payout still worth taking.

A row is a lead: the group's 25 orders are asked one by one and Novig's price can fall as they are taken, so the
"take down to" column is what to tell them.
"""
import argparse
import json
import math
import os
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "nba-sgp-fv"))
sys.path.insert(0, os.path.join(HERE, "..", "nba-ast-pts-sgp"))
import novig  # noqa: E402

SPORTS = ("nba", "nfl", "nhl", "cbb", "cfb")
# Legs that are not simple: a group of 25 must find the market in Novig's app at a glance (Max's examples of 12-17: a
# moneyline with the game total, a moneyline with an anytime touchdown).
HARD = {"ftd", "dd", "stl", "blk", "stk", "int", "att", "cmp", "car", "rry", "p15", "pr", "pa", "ra"}
HARD_PRE = ("h1", "h2", "q1", "q2", "q3", "q4")
# --markets more, the default (Max, 12-17: "you dont have to stick that basic. you are allowed to cook a little"): halves,
# carries, attempts, completions and combined stats are in; quarters, the first touchdown, double-doubles, steals and
# blocks stay out.
ODD = {"ftd", "dd", "stl", "blk", "stk", "p15"}
ODD_PRE = ("q1", "q2", "q3", "q4")
WORDS = {"pts": "points", "reb": "rebounds", "ast": "assists", "tpm": "threes", "pra": "points + rebounds + assists",
         "rec": "receptions", "yds": "receiving yards", "ryds": "rushing yards", "pyds": "passing yards",
         "ptd": "passing TDs", "td": "TD", "g": "goals", "sog": "shots on goal"}
NHL_WORDS = {"pts": "points", "ast": "assists", "g": "goals"}


def get_json(url):
    req = urllib.request.Request(url, headers={"Accept": "application/json"})
    if os.environ.get("PAPER_READ_KEY"):
        req.add_header("x-paper-key", os.environ["PAPER_READ_KEY"])
    with urllib.request.urlopen(req, timeout=90) as r:
        return json.load(r)


def american(x):
    return f"+{round((x - 1) * 100)}" if x >= 2 else f"-{round(100 / (x - 1))}"


def from_american(a):
    """A decimal payout from American odds ("+250", "-110"); None for nothing given."""
    if a in (None, ""):
        return None
    a = float(str(a).replace("+", ""))
    return 1 + a / 100 if a > 0 else 1 + 100 / -a


def promo_x(x, raw, a):
    """What the slip pays a dollar with the promo on: x Novig's payout after its fee, raw 1 / its quote."""
    if a.kind == "nofee":
        return raw
    return 1 + (x - 1) * (1 + a.boost / 100)


def simple(stat, markets="simple"):
    if markets == "any":
        return True
    return stat not in (HARD if markets == "simple" else ODD) and not stat.startswith(HARD_PRE if markets == "simple" else ODD_PRE)


def leg_text(L, sport):
    """A leg in plain words, with the player's whole name."""
    who, side, stat = L.get("who") or "", L.get("side"), L.get("stat") or ""
    if side not in ("over", "under") or not who:
        return L.get("text") or f"{stat} {L.get('line')}"
    w = (NHL_WORDS if sport == "nhl" else {}).get(stat) or WORDS.get(stat, stat.upper())
    line = float(L["line"])
    if stat == "td" and line == 0.5:
        return f"{who} anytime TD" if side == "over" else f"{who} no TD"
    return f"{who} {math.floor(line) + 1}+ {w}" if side == "over" else f"{who} Under {line:g} {w}"


def game_hit(want, S):
    if not want:
        return True
    toks = [t for t in "".join(c if c.isalnum() else " " for c in want.upper()).split() if t not in ("AT", "VS")]
    hay = "".join(c if c.isalnum() else " " for c in f"{S.get('game', '')} {S.get('team', '')}".upper()).split()
    return any(t in hay for t in toks)


def pick(slips, fv, a, sport, now):
    """The simple slips of one sport, each with its legs' live books looked up; one a set of legs (the newest)."""
    live = {f"{L['key']}#{L['side']}": L for L in fv.get("legs") or []}
    by, why = {}, {"legs": 0, "game": 0, "started": 0, "hard": 0, "band": 0, "books": 0, "no id": 0}
    for S in slips:
        legs = S.get("legs") or []
        if not a.min_legs <= len(legs) <= a.max_legs:
            why["legs"] += 1
            continue
        if not game_hit(a.game, S):
            why["game"] += 1
            continue
        st = float(S.get("starts") or 0) / 1000
        if st and (st <= now or st > now + a.hours * 3600):
            why["started"] += 1
            continue
        if not all(simple(L.get("stat") or "", a.markets) for L in legs):
            why["hard"] += 1
            continue
        if not all(L.get("id") for L in legs):
            why["no id"] += 1
            continue
        if not all(a.leg_lo <= float(L.get("p") or 0) <= a.leg_hi for L in legs):
            why["band"] += 1
            continue
        thin, ok = None, True
        for L in legs:
            e = live.get(f"{L.get('key')}#{L.get('side')}") or {}
            if not e.get("live") or len(e.get("src") or []) < a.min_books:
                ok = False
                break
            nv = (e.get("books") or {}).get("novig")
            # the dollars a taker can stake on this side within the walk of Novig's own book
            usd = float(nv[4] or 0) * max(0.0, 1 - float(nv[2])) if nv and len(nv) >= 5 and nv[2] is not None else 0.0
            thin = usd if thin is None else min(thin, usd)
            L["books"] = e.get("src") or []
        if not ok:
            why["books"] += 1
            continue
        S = dict(S, sport=sport, thin=thin or 0.0)
        k = ",".join(sorted(L["id"] for L in legs))
        if k not in by or (S.get("at") or 0) > (by[k].get("at") or 0):
            by[k] = S
    return list(by.values()), why


def app_key(name):
    """The app's key for a player (legFair.js norm, as wide.app_key)."""
    import unicodedata
    t = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower().replace("'", "").replace(".", "")
    return " ".join(w for w in "".join(c if c.isalnum() or c == " " else " " for c in t).split() if w not in novig.SUFFIXES)


def same_team(a, b):
    a, b = (a or "").upper(), (b or "").upper()
    return bool(a) and bool(b) and (a == b or a.startswith(b) or b.startswith(a))


def own_nfl(fv, a, now, markets=None, data=None):
    """The NFL slips built here (the docstring's step 1): [slip] shaped as the app's, each leg at the app's Live FV.
    markets, data: the check's stand-ins for Novig's catalog and the two data files."""
    import scan
    import book_util
    import sgp
    if data is None:
        data = (json.load(open(scan.NFL_DATA)), json.load(open(scan.STACK_DATA)))
    d, T = data
    vol, people = book_util.nfl_vol(d), {novig.norm(p["name"]): p for p in d["players"]}
    pairs = {(e["a"], e["side"]): e for e in T.get("line_pairs") or []}
    live = {f"{L['key']}#{L['side']}": L for L in fv.get("legs") or []
            if L.get("live") and len(L.get("src") or []) >= a.min_books and a.leg_lo <= float(L.get("p") or 0) <= a.leg_hi}
    if markets is None:
        markets = novig.catalog({"league": "NFL", "eventStatus": "OPEN_PREGAME", "marketType": "MONEY,SPREAD,TOTAL,TOUCHDOWNS"})
    by = {}
    for m in markets:
        if m.get("status") == "OPEN":
            by.setdefault(m["eventId"], []).append(m)
    out = []
    for ms in by.values():
        game = next((m["description"].rsplit(" t", 1)[0] for m in ms if m["marketType"] == "TOTAL" and " @ " in m["description"]), None)
        st = float(ms[0].get("startsTs") or 0)
        if not game or not game_hit(a.game, {"game": game}) or (st and (st / 1000 <= now or st / 1000 > now + a.hours * 3600)):
            continue

        day = time.strftime("%Y-%m-%d", time.gmtime(st / 1000 - 5 * 3600)) if st else ""   # (a prop's key has its game's day: legFair.js gameDay)

        def leg(o, **k):
            e = live.get(f"nfl|o|{o['outcomeId']}#x")
            return e and dict(id=o["outcomeId"], key=e["key"], side="x", who="", p=float(e["p"]), line=0, **k)

        wins, covers, totals, pts = [], [], [], {}
        for m in ms:
            for o in m["outcomes"]:
                if m["marketType"] == "MONEY":
                    L = leg(o, stat="win", team=o["name"], text=f"{o['name']} moneyline")
                    wins += [L] if L else []
                elif m["marketType"] == "SPREAD":
                    tm, _, ln = o["name"].rpartition(" ")
                    L = leg(o, stat="cover", team=tm, text=o["name"])
                    if L:
                        covers.append(dict(L, line=float(ln)))
                elif m["marketType"] == "TOTAL":
                    L = leg(o, stat="over", team="", text=f"{o['name']} ({game})", yes=o["name"].startswith("Over"))
                    if L:
                        totals.append(dict(L, line=float(m["strike"])))
        # the main spread and total: the rung nearest even money
        if covers:
            best = abs(min(covers, key=lambda L: abs(L["p"] - 0.5))["line"])
            covers = [L for L in covers if abs(L["line"]) == best]
            pts = {L["team"]: L["line"] for L in covers}
        if totals:
            best = min(totals, key=lambda L: abs(L["p"] - 0.5))["line"]
            totals = [L for L in totals if L["line"] == best]

        def side_of(team):
            for t, ln in pts.items():
                if same_team(t, team):
                    return scan.nfl_side(abs(ln), ln < 0)
            for L in wins:
                if same_team(L["team"], team):
                    return "bigfav" if L["p"] >= 0.78 else "fav" if L["p"] >= 0.635 else "dog" if L["p"] <= 0.365 else "even"
            return None

        def slip(A, B, r, why):
            j = sgp.joint(r, A["p"], B["p"])
            if 0.01 < j < 0.95:
                out.append({"board": "promo", "label": f"{A['text']} + {B['text']}", "game": game, "team": "", "starts": st, "kind": "own",
                            "r": r, "why": why, "j": j, "x": None, "at": now, "own": True, "legs": [dict(A), dict(B)]})

        for m in ms:   # a team's moneyline, its main spread or the game Over with its player's anytime TD
            if m["marketType"] != "TOUCHDOWNS" or float(m.get("strike") or 0) != 0.5:
                continue
            name = novig.player_name(m)
            p, o = people.get(novig.norm(name)), next((o for o in m["outcomes"] if o["name"].startswith("Over")), None)
            e = live.get(f"nfl|{app_key(name)}|td|0.5|{day}#over")
            if not p or not o or not e:
                continue
            td = {"id": o["outcomeId"], "key": e["key"], "side": "over", "who": name, "stat": "td", "line": 0.5, "p": float(e["p"]), "text": "1+ TD"}
            sd = side_of(p.get("team_abbr"))
            for Ln in [L for L in wins + covers if same_team(L["team"], p.get("team_abbr"))] + [L for L in totals if L["yes"]]:
                r = scan.line_r(T, vol, p, "td", Ln["stat"], sd)
                if r is not None:
                    slip(Ln, td, r, f"the app's role r for a {p['group']}'s TD with his team's {Ln['stat']}" + (f" as {sd}" if Ln["stat"] != "over" and sd else ""))
        for Ln in wins + covers:   # a moneyline or the main spread with the game Over or Under
            e = pairs.get((Ln["stat"], side_of(Ln["team"])))
            for Tn in totals if e else ():
                slip(Ln, Tn, e["r"] if Tn["yes"] else -e["r"], f"measured: {e['games']:,} NFL games, a {e['side']}'s {Ln['stat']} with the Over")
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--league", default="nfl", help="nba, nfl, nhl, cbb, cfb; several with commas")
    ap.add_argument("--game", default="", help='the promo\'s game, by its teams\' codes as the app words them ("SF @ LAC"); none: every game')
    ap.add_argument("--kind", default="nofee", choices=("nofee", "boost"), help="nofee: the Parlay+ token (Novig's parlay fee taken off). boost: --boost %% more profit")
    ap.add_argument("--boost", type=float, default=0.0, help="a profit boost's percent (25)")
    ap.add_argument("--min-legs", type=int, default=2)
    ap.add_argument("--max-legs", type=int, default=3, help="the most legs (3)")
    ap.add_argument("--min-price", default="+400", help='the least payout with the promo on, American (Max, 12-17: "dont send like +150 ones. at least +400"); "" for none')
    ap.add_argument("--min-odds", default="", help='the promo\'s least price before the promo, American ("+250")')
    ap.add_argument("--max-odds", default="", help="its longest price, American")
    ap.add_argument("--stake", type=float, default=10.0, help="the promo's most dollars a slip (10)")
    ap.add_argument("--people", type=int, default=25, help="how many take it (25)")
    ap.add_argument("--hours", type=float, default=30.0, help="games starting in this many hours (30)")
    ap.add_argument("--markets", default="more", choices=("simple", "more", "any"),
                    help="simple: main lines and props only. more (the default): halves, carries, attempts, completions too. any: everything")
    ap.add_argument("--leg-lo", type=float, default=0.15, help="a leg is at least this likely (0.15)")
    ap.add_argument("--leg-hi", type=float, default=0.85, help="and at most this (0.85)")
    ap.add_argument("--min-books", type=int, default=2, help="exchanges a leg's fair value was read off, at least (2)")
    ap.add_argument("--max", type=int, default=40, help="quotes at most (40)")
    ap.add_argument("--min-ev", type=float, default=0.0, help="print slips at this EV%% or better with the promo (0)")
    ap.add_argument("--edge", type=float, default=3.0, help='"take down to": the promo payout that still leaves this EV%% (3)')
    ap.add_argument("--no-own", dest="own", action="store_false", help="NFL: only the app's own slips, none built here")
    ap.add_argument("--app", default=os.environ.get("WIDE_APP_URL", ""), help="the app's address")
    ap.add_argument("--json", default="", metavar="FILE", help="write every priced slip here")
    a = ap.parse_args(argv)
    a.max_legs = max(a.max_legs, a.min_legs)
    lo_x, hi_x, lo_px = from_american(a.min_odds), from_american(a.max_odds), from_american(a.min_price)
    if not a.app:
        print("promo: give --app (the app's address): every fair value is the app's.", file=sys.stderr)
        return 2
    cands, now = [], time.time()
    for sport in [s.strip().lower() for s in a.league.split(",") if s.strip()]:
        if sport not in SPORTS:
            print(f"promo: no league {sport} (one of {', '.join(SPORTS)})", file=sys.stderr)
            continue
        try:
            sl = get_json(a.app.rstrip("/") + f"/api/nba/novig-slips?sport={sport}")
            fv = get_json(a.app.rstrip("/") + f"/api/nba/live-fv?sport={sport}")
        except Exception as e:  # noqa: BLE001  the app not read: nothing is priced another way
            print(f"promo {sport}: the app was not read ({type(e).__name__}: {str(e)[:80]}): no slip priced.", file=sys.stderr)
            continue
        got, why = pick(sl.get("slips") or [], fv, a, sport, float(sl.get("now") or now))
        left = ", ".join(f"{n} {k}" for k, n in why.items() if n)
        print(f"promo {sport}: {len(sl.get('slips') or [])} Novig slips on the app, {len(got)} simple ones kept ({left or 'none left out'})", file=sys.stderr)
        cands += got
        if sport == "nfl" and a.own and a.min_legs <= 2:
            have = {",".join(sorted(L["id"] for L in S["legs"])) for S in cands}
            try:
                own = [dict(S, sport="nfl", thin=thin_of(S, fv)) for S in own_nfl(fv, a, float(sl.get("now") or now))]
            except Exception as e:  # noqa: BLE001  the app's slips still stand
                own = []
                print(f"promo nfl: the slips built here were not made ({type(e).__name__}: {str(e)[:80]})", file=sys.stderr)
            own = [S for S in own if ",".join(sorted(L["id"] for L in S["legs"])) not in have]
            print(f"promo nfl: {len(own)} slips built here (a game line with a TD, two game lines)", file=sys.stderr)
            cands += own
    # best first on the app's last price with the promo on, so the few quotes go to the likeliest plays
    for S in cands:
        x = float(S.get("x") or 0)
        if x <= 1:   # built here, never asked: Novig's price guessed with its legs unrelated
            raw = 1 / min(0.99, math.prod(float(L["p"]) for L in S["legs"]))
            x = novig.slip_multiplier(1 / raw)
        else:
            raw = 1 / novig_quote_of(x)
        S["pred"] = S["j"] * promo_x(x, raw, a) - 1
    cands.sort(key=lambda S: -S["pred"])
    done, short = [], 0
    if lo_px:   # a slip far under the least payout on its guessed price is not worth a quote
        cands = [S for S in cands if (S["pred"] + 1) / S["j"] >= lo_px * 0.85]
    for S in cands[:a.max]:
        q, err = novig.parlay([L["id"] for L in S["legs"]])
        if q is None:
            S["err"] = err
            continue
        x, raw = novig.slip_multiplier(q), 1 / q
        if (lo_x and x < lo_x - 1e-9) or (hi_x and x > hi_x + 1e-9):
            continue
        S.update(q=q, x_now=x, px=promo_x(x, raw, a))
        if lo_px and S["px"] < lo_px - 1e-9:
            short += 1
            continue
        S["ev_plain"], S["ev"] = S["j"] * x - 1, S["j"] * S["px"] - 1
        S["floor"] = (1 + a.edge / 100) / S["j"]
        done.append(S)
    done.sort(key=lambda S: -S["ev"])
    print(f"promo: {len(cands)} simple slips, {min(len(cands), a.max)} asked, {len(done)} priced inside the promo's price range"
          + (f", {short} under {a.min_price} with the promo on" if short else ""), file=sys.stderr)
    if a.json:
        with open(a.json, "w") as f:
            json.dump({"at": now, "slips": done}, f)
    hits = [S for S in done if S["ev"] * 100 >= a.min_ev]
    if not hits:
        print(f"No simple slip at {a.min_ev:g}% EV or better with the promo ({len(done)} priced).")
        return 0
    print("| EV with promo | Play | Game | Hits | Novig pays | With promo | Fair | Take down to | $ a person | $ the group | r | Priced by | EV no promo | Novig's own book |")
    print("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
    need = a.stake * a.people
    for S in hits:
        legs = " + ".join(f"{leg_text(L, S['sport'])} ({float(L['p']) * 100:.0f}%)" for L in S["legs"])
        r = "" if S.get("r") is None else f"{S['r']:+.2f}"
        book = f"${S['thin']:,.0f}" + (" (thin)" if S["thin"] < need else "")
        print(f"| {S['ev'] * 100:+.1f}% | {legs} | {S.get('game') or S.get('team') or ''} | {S['j'] * 100:.0f}% | {S['x_now']:.2f}x | "
              f"{S['px']:.2f}x | {1 / S['j']:.2f}x ({american(1 / S['j'])}) | {S['floor']:.2f}x | ${S['ev'] * a.stake:,.2f} | "
              f"${S['ev'] * need:,.0f} | {r} | {('here: ' + S['why']) if S.get('own') else 'the app'} | {S['ev_plain'] * 100:+.1f}% | {book} |")
    return 0


def thin_of(S, fv):
    """The least dollars a taker can stake within the walk of Novig's own book, over a slip's legs."""
    live = {f"{L['key']}#{L['side']}": L for L in fv.get("legs") or []}
    out = None
    for L in S["legs"]:
        nv = ((live.get(f"{L['key']}#{L['side']}") or {}).get("books") or {}).get("novig")
        usd = float(nv[4] or 0) * max(0.0, 1 - float(nv[2])) if nv and len(nv) >= 5 and nv[2] is not None else 0.0
        out = usd if out is None else min(out, usd)
    return out or 0.0


def novig_quote_of(x):
    """The quote behind a slip that pays x after Novig's parlay fee (slip_multiplier turned round)."""
    lo, hi = 1e-4, 0.9999
    for _ in range(50):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if novig.slip_multiplier(mid) > x else (lo, mid)
    return (lo + hi) / 2


if __name__ == "__main__":
    sys.exit(main())
