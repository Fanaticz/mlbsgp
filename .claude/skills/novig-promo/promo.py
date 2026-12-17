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
  2. Keeps the simple ones: --min-legs to --max-legs legs (2), the promo's game (--game), every leg a plain market
     (no quarter, half, first touchdown, attempts, completions ...: HARD; --markets any keeps them), every leg's fair
     chance between --leg-lo and --leg-hi, read live off --min-books exchanges' books or more.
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


def simple(stat):
    return stat not in HARD and not stat.startswith(HARD_PRE)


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
        if a.markets != "any" and not all(simple(L.get("stat") or "") for L in legs):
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


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--league", default="nfl", help="nba, nfl, nhl, cbb, cfb; several with commas")
    ap.add_argument("--game", default="", help='the promo\'s game, by its teams\' codes as the app words them ("SF @ LAC"); none: every game')
    ap.add_argument("--kind", default="nofee", choices=("nofee", "boost"), help="nofee: the Parlay+ token (Novig's parlay fee taken off). boost: --boost %% more profit")
    ap.add_argument("--boost", type=float, default=0.0, help="a profit boost's percent (25)")
    ap.add_argument("--min-legs", type=int, default=2)
    ap.add_argument("--max-legs", type=int, default=None, help="the most legs (the least: the simplest slip the promo takes)")
    ap.add_argument("--min-odds", default="", help='the promo\'s least price before the promo, American ("+250")')
    ap.add_argument("--max-odds", default="", help="its longest price, American")
    ap.add_argument("--stake", type=float, default=10.0, help="the promo's most dollars a slip (10)")
    ap.add_argument("--people", type=int, default=25, help="how many take it (25)")
    ap.add_argument("--hours", type=float, default=30.0, help="games starting in this many hours (30)")
    ap.add_argument("--markets", default="simple", choices=("simple", "any"), help="any: quarters, halves, attempts ... too")
    ap.add_argument("--leg-lo", type=float, default=0.25, help="a leg is at least this likely (0.25)")
    ap.add_argument("--leg-hi", type=float, default=0.80, help="and at most this (0.80)")
    ap.add_argument("--min-books", type=int, default=2, help="exchanges a leg's fair value was read off, at least (2)")
    ap.add_argument("--max", type=int, default=40, help="quotes at most (40)")
    ap.add_argument("--min-ev", type=float, default=0.0, help="print slips at this EV%% or better with the promo (0)")
    ap.add_argument("--edge", type=float, default=3.0, help='"take down to": the promo payout that still leaves this EV%% (3)')
    ap.add_argument("--app", default=os.environ.get("WIDE_APP_URL", ""), help="the app's address")
    ap.add_argument("--json", default="", metavar="FILE", help="write every priced slip here")
    a = ap.parse_args(argv)
    a.max_legs = a.max_legs or a.min_legs
    lo_x, hi_x = from_american(a.min_odds), from_american(a.max_odds)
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
    # best first on the app's last price with the promo on, so the few quotes go to the likeliest plays
    for S in cands:
        x = float(S.get("x") or 0)
        raw = 1 / novig_quote_of(x) if x > 1 else 0
        S["pred"] = S["j"] * promo_x(x, raw, a) - 1 if x > 1 else -1.0
    cands.sort(key=lambda S: -S["pred"])
    done = []
    for S in cands[:a.max]:
        q, err = novig.parlay([L["id"] for L in S["legs"]])
        if q is None:
            S["err"] = err
            continue
        x, raw = novig.slip_multiplier(q), 1 / q
        if (lo_x and x < lo_x - 1e-9) or (hi_x and x > hi_x + 1e-9):
            continue
        S.update(q=q, x_now=x, px=promo_x(x, raw, a))
        S["ev_plain"], S["ev"] = S["j"] * x - 1, S["j"] * S["px"] - 1
        S["floor"] = (1 + a.edge / 100) / S["j"]
        done.append(S)
    done.sort(key=lambda S: -S["ev"])
    print(f"promo: {len(cands)} simple slips, {min(len(cands), a.max)} asked, {len(done)} priced inside the promo's price range", file=sys.stderr)
    if a.json:
        with open(a.json, "w") as f:
            json.dump({"at": now, "slips": done}, f)
    hits = [S for S in done if S["ev"] * 100 >= a.min_ev]
    if not hits:
        print(f"No simple slip at {a.min_ev:g}% EV or better with the promo ({len(done)} priced).")
        return 0
    print("| EV with promo | Play | Game | Hits | Novig pays | With promo | Fair | Take down to | $ a person | $ the group | r | EV no promo | Novig's own book |")
    print("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
    need = a.stake * a.people
    for S in hits:
        legs = " + ".join(f"{leg_text(L, S['sport'])} ({float(L['p']) * 100:.0f}%)" for L in S["legs"])
        r = "" if S.get("r") is None else f"{S['r']:+.2f}"
        book = f"${S['thin']:,.0f}" + (" (thin)" if S["thin"] < need else "")
        print(f"| {S['ev'] * 100:+.1f}% | {legs} | {S.get('game') or S.get('team') or ''} | {S['j'] * 100:.0f}% | {S['x_now']:.2f}x | "
              f"{S['px']:.2f}x | {1 / S['j']:.2f}x ({american(1 / S['j'])}) | {S['floor']:.2f}x | ${S['ev'] * a.stake:,.2f} | "
              f"${S['ev'] * need:,.0f} | {r} | {S['ev_plain'] * 100:+.1f}% | {book} |")
    return 0


def novig_quote_of(x):
    """The quote behind a slip that pays x after Novig's parlay fee (slip_multiplier turned round)."""
    lo, hi = 1e-4, 0.9999
    for _ in range(50):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if novig.slip_multiplier(mid) > x else (lo, mid)
    return (lo + hi) / 2


if __name__ == "__main__":
    sys.exit(main())
