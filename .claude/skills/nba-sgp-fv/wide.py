#!/usr/bin/env python3
"""The wide scan: two teammates' legs on Novig that no build asks (Max, 12-17, on a Flagg assists Over + Johnson
points Over slip Novig paid +342 where the books paid +215: "i want it to look for more random plays like this").

Not a board and not run by the server. It is run from outside (a Claude session), on that machine's own IP, so its
quotes come out of its own Novig budget (10, then 1 a second) and none of the app's.

  python3 .claude/skills/nba-sgp-fv/wide.py --app https://<the app>     # tonight's NBA, a table
  python3 .claude/skills/nba-sgp-fv/wide.py --json out.json --max 900

What it does:
  1. Reads Novig's open NBA points, rebounds, assists and threes markets.
  2. A leg's fair value is the app's own (GET /api/nba/live-fv: the exchanges' books, each side walked to $1,000),
     where the app lists the leg and --app is given. Else Novig's own two-way book, devigged worst case, where it is
     no wider than --max-spread. A slip with a leg priced that second way is marked "nv".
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
NAMES = {"pts": "PTS", "reb": "REB", "ast": "AST", "tpm": "3PM"}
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


def app_fairs(url, max_age_s=1200):
    """{ "nba|player|stat|line": { "over": p, "under": p } } off the app's Live FVs; {} where it can't be read."""
    if not url:
        return {}, "no --app"
    req = urllib.request.Request(url.rstrip("/") + "/api/nba/live-fv?sport=nba", headers={"Accept": "application/json"})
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
        if not L.get("live") or not isinstance(p, (int, float)) or not 0 < p < 1 or L.get("side") not in ("over", "under"):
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
    rs = {(str(p["a"]), str(p["b"]), p["x"], p["y"]): (float(p["rs"]), int(p["n"])) for p in cor["pairs"]}
    return who, rs, cor.get("prior") or {}


def app_pairs(url, days=2):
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
        if x.get("lg") == "nba" and len(names) == 2 and len(legs) == 2:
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


def legs_of(markets, fairs, who, a):
    """{ (event, team): { player: [leg, ...] } }: each player's a.lines lines a stat nearest even money, both sides."""
    rows = {}
    for m in markets:
        if novig.STAT.get(m.get("marketType")) not in STATS or m.get("status") != "OPEN":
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
        app = fairs.get(f"nba|{app_key(name)}|{q['stat']}|{num(q['line'])}") or {}
        if app.get("over") and app.get("under"):
            fo, fu, src = app["over"], app["under"], "app"
        elif q["fo"] is not None and q["spread"] is not None and q["spread"] <= a.max_spread:
            fo, fu, src = q["fo"], q["fu"], "nv"
        else:
            continue
        if not a.leg_lo <= fo <= a.leg_hi:
            continue
        rows.setdefault((m["eventId"], me[1]), {}).setdefault((name, me[0]), {}).setdefault(q["stat"], []).append(
            {"stat": q["stat"], "line": q["line"], "fo": fo, "fu": fu, "src": src, "ids": q["ids"], "starts": q["starts"],
             "ask": {"over": q["ask"], "under": 1 - q["bid"]}})
    for team in rows.values():
        for pl, by in team.items():
            team[pl] = [L for st in by.values() for L in sorted(st, key=lambda L: abs(L["fo"] - 0.5))[:a.lines]]
    return rows


def candidates(rows, rs, prior, a, asked=frozenset()):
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
                        r, n = got if got else (float(prior.get(f"{A['stat']}+{B['stat']}", 0.0)), 0)
                        nr = NOVIG_R.get("+".join(sorted((A["stat"], B["stat"]))), 0.0)
                        for sa, sb in (("over", "over"), ("under", "under"), ("over", "under"), ("under", "over")):
                            pa, pb = A["fo" if sa == "over" else "fu"], B["fo" if sb == "over" else "fu"]
                            way = 1 if sa == sb else -1   # the two legs as picked move together at r, or at -r
                            j = sgp.joint(way * r, pa, pb)
                            guess = min(0.99, max(0.01, sgp.joint(way * nr, pa, pb)))   # Novig's price at its own median r
                            pred = j * novig.slip_multiplier(guess) - 1
                            if pred * 100 < a.min_pred:
                                continue
                            out.append({"team": team, "event": event, "starts": A["starts"], "a": na, "b": nb, "r": way * r, "n": n, "j": j,
                                        "pred": pred, "legs": [(na, A, sa, pa), (nb, B, sb, pb)]})
    out.sort(key=lambda c: -c["pred"])
    return out


def word(name, L, side):
    # the player's whole name (Max, 12-17: "always add last full player names"): two Johnsons on one team read as one
    return f"{name} {'O' if side == 'over' else 'U'}{num(L['line'])} {NAMES[L['stat']]}"


def american(x):
    return f"+{round((x - 1) * 100)}" if x >= 2 else f"-{round(100 / (x - 1))}"


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--app", default=os.environ.get("WIDE_APP_URL", ""), help="the app's address, for its Live FVs (else Novig's own books)")
    ap.add_argument("--lines", type=int, default=1, help="lines a player's stat, nearest even money first (1)")
    ap.add_argument("--leg-lo", type=float, default=0.25, help="a leg's Over is at least this likely (0.25)")
    ap.add_argument("--leg-hi", type=float, default=0.75, help="and at most this (0.75)")
    ap.add_argument("--max-spread", type=float, default=novig.MAX_SPREAD, help="widest Novig book for a leg the app doesn't list (0.05)")
    ap.add_argument("--min-pred", type=float, default=-6.0, help="ask only slips at this EV%% or better on the guessed price (-6)")
    ap.add_argument("--workers", type=int, default=3, help="quotes in flight at once (3; Novig's pace is kept by novig.gate)")
    ap.add_argument("--max", type=int, default=600, help="quotes at most (600: ten minutes)")
    ap.add_argument("--minutes", type=float, default=20.0, help="stop asking after this long (20)")
    ap.add_argument("--min-ev", type=float, default=3.0, help="print slips at this EV%% or better (3)")
    ap.add_argument("--unit", type=float, default=500.0, help="dollars a unit (500, the owner's)")
    ap.add_argument("--json", default="", metavar="FILE", help="write every asked slip here")
    ap.add_argument("--with-app", action="store_true", help="ask the pairs the app's own builds ask too")
    ap.add_argument("--dry", action="store_true", help="list what would be asked and stop: no quote")
    a = ap.parse_args()

    fairs, why = app_fairs(a.app)
    who, rs, prior = pair_rs()
    markets = novig.fetch("NBA", STATS)
    rows = legs_of(markets, fairs, who, a)
    cands = candidates(rows, rs, prior, a, set() if a.with_app else app_pairs(a.app))
    # the game a row is in (Max, 12-17: "can you list the game this is?"): the two teams with legs in its event
    games = {}
    for event, team in rows:
        games.setdefault(event, set()).add(team)
    for c in cands:
        c["game"] = " vs ".join([c["team"]] + sorted(games[c["event"]] - {c["team"]}))
    nlegs = sum(len(v) for t in rows.values() for v in t.values())
    print(f"wide: {len(markets)} Novig markets, {len(fairs)} legs off the app's Live FVs{' (' + why + ')' if why else ''}, "
          f"{nlegs} legs kept on {len(rows)} teams, {len(cands)} slips at {a.min_pred:g}%+ on the guessed price, "
          f"{a.skipped} pairs left to the app's builds", file=sys.stderr)
    if a.dry:
        for c in cands[:40]:
            print(f"{c['pred'] * 100:+5.1f}%  r {c['r']:+.3f} n {c['n']:2d}  {c['game']}  {' · '.join(word(n, L, s) for n, L, s, _ in c['legs'])}")
        return
    from concurrent.futures import ThreadPoolExecutor
    done, t0 = [], time.time()

    def ask(c):
        if time.time() - t0 > a.minutes * 60:
            return c, None, "out of time"
        return (c,) + tuple(novig.parlay([L["ids"][s] for _, L, s, _ in c["legs"]]))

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
        b = x - 1
        c["qk"] = max(0.0, (c["j"] * b - (1 - c["j"])) / b) * 0.25 * 100   # units, as scan.py's rows
        c["at"] = time.time()
        done.append(c)
    done.sort(key=lambda c: -c["ev"])
    errs = sum(1 for c in cands if c.get("err"))
    print(f"wide: asked {asked} in {time.time() - t0:.0f}s, {len(done)} priced, {errs} refused, {len(cands) - asked} not asked", file=sys.stderr)
    if a.json:
        keep = [{"team": c["team"], "game": c["game"], "starts": c["starts"], "label": " · ".join(word(n, L, s) for n, L, s, _ in c["legs"]),
                 "players": [c["a"], c["b"]], "r": c["r"], "n": c["n"], "j": round(c["j"], 4), "x": round(c["x"], 4), "ev": round(c["ev"], 4),
                 "pred": round(c["pred"], 4), "qk": round(c["qk"], 2), "at": c["at"],
                 "legs": [{"player": n, "stat": L["stat"], "line": L["line"], "side": s, "p": round(p, 4), "src": L["src"], "id": L["ids"][s]}
                          for n, L, s, p in c["legs"]]} for c in done]
        with open(a.json, "w") as f:
            json.dump({"at": time.time(), "asked": asked, "slips": keep}, f)
    hits = [c for c in done if c["ev"] * 100 >= a.min_ev]
    if not hits:
        print(f"No slip at {a.min_ev:g}% EV or better ({len(done)} priced).")
        return
    print("| EV | Slip | Game | Novig | Fair | r (games) | QK $ | Fair from |")
    print("| --- | --- | --- | --- | --- | --- | --- | --- |")
    for c in hits:
        src = "app" if all(L["src"] == "app" for _, L, _, _ in c["legs"]) else "nv" if all(L["src"] == "nv" for _, L, _, _ in c["legs"]) else "app + nv"
        legs = " · ".join(f"{word(n, L, s)} ({p * 100:.0f}%)" for n, L, s, p in c["legs"])
        print(f"| {c['ev'] * 100:+.1f}% | {legs} | {c['game']} | {american(c['x'])} | {american(1 / c['j'])} | "
              f"{c['r']:+.2f} ({c['n'] or 'prior'}) | ${c['qk'] * a.unit:,.0f} | {src} |")


if __name__ == "__main__":
    main()
