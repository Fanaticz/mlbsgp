#!/usr/bin/env python3
"""NHL: how a game's own lines go together (a team's total with its moneyline,
with the puck line, with the game total, the two teams' totals). Feeds the NHL
Game lines boards (.claude/skills/nba-sgp-fv/scan.py --league nhlgame, and the
Kalshi and ProphetX boards built from it) and the NHL page's Team tab.

  python3 scripts/nhl_game_correlations.py --moneypuck          # seed: every regular-season final since 2015-16
  python3 scripts/nhl_game_correlations.py --fetch 2024 2025 2026 2027   # ESPN: finals and closing lines, seasons by the year they end
  python3 scripts/nhl_game_correlations.py --fetch              # this season's new days (the daily refresh)
  python3 scripts/nhl_game_correlations.py                      # rebuild the correlations from the games on disk

Where the games come from
-------------------------
MoneyPuck's team game-by-game file (https://moneypuck.com/data.htm; free for
non-commercial use, credit MoneyPuck.com): one row a team a game since 2008.
Only `situation == all`, regular season, 2015-16 on (3-on-3 overtime) is read.
It has no shootout winner (a shootout game is a tie after 65 minutes) and no
betting line.

ESPN: each day's finals from the scoreboard (the score as it is settled, a
shootout win counting one goal; how the game ended) and the closing moneyline,
total and puck line with their prices from its odds feed (one call a game).
An ESPN game replaces MoneyPuck's row for the same date and home team.

Games (public/data/nhl_game_lines.json), one row a game:
[date (US Eastern), home, away, home goals, away goals, end (0 regulation,
1 overtime, 2 shootout), home moneyline, away moneyline, total, over price,
under price, home's puck line (-1.5 or 1.5), its price, the away side's price].
Prices are American; None where there is none.

What is measured
----------------
A hockey score is two small counts, so two legs of one game don't go together
at one r the way two basketball lines do: a favourite at -200 winning with his
total over 3.5 is a different pair from a coin flip winning with his over 2.5.
So there are two things in public/data/nhl_game_correlations.json:

model: a score model (.claude/skills/nba-sgp-fv/nhl_game.py), fitted here by
maximum likelihood to the finals whose closing moneyline and total are known.
Regulation goals are two Poisson counts whose rates are solved from the
moneyline and the total; then the things Poisson misses, each a fitted number:
the two teams' goals leaning against each other, the trailing team pulling its goalie (the leader scores into the empty net,
or the trailer ties it), teams sitting on a tie late, and who wins overtime.
The boards price a slip by giving each leg its own market fair value and
taking only how the legs go together from the model (the Gaussian-copula r
that reproduces the model's joint chance at the model's own leg chances).

shapes: the check, and the page's table. For each pair of legs, by how big a
favourite the closing line made one side and by the closing total: how often
each leg hit, how often both did, the copula r that reproduces that, and the
r the model gives the same games. MoneyPuck's seasons before the lines begin
are measured too, overall only.
"""
import argparse
import concurrent.futures as cf
import csv
import datetime
import io
import json
import math
import os
import sys
import time
import urllib.request
from zoneinfo import ZoneInfo

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
import sgp  # noqa: E402  joint
import nhl_game  # noqa: E402  the score model
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _write import write_json  # noqa: E402  keeps the old file when only the date it was built changed

GAMES = os.path.join(ROOT, "public", "data", "nhl_game_lines.json")
OUT = os.path.join(ROOT, "public", "data", "nhl_game_correlations.json")
MONEYPUCK = "https://moneypuck.com/moneypuck/playerData/careers/gameByGame/all_teams.csv"
SITE = "https://site.web.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard"
CORE = "https://sports.core.api.espn.com/v2/sports/hockey/leagues/nhl/events"
ET = ZoneInfo("America/New_York")
FIRST_SEASON = 2015     # MoneyPuck's season (the year it starts): 3-on-3 overtime from here
TEAM = {"LAK": "LA", "NJD": "NJ", "SJS": "SJ", "TBL": "TB", "UTAH": "UTA", "L.A": "LA", "N.J": "NJ", "S.J": "SJ", "T.B": "TB"}
RETRY_ODDS_DAYS = 14    # a game left without a closing line is asked for again for this long
(D, HOME, AWAY, HG, AG, END, MLH, MLA, TOT, OV, UN, PL, PLH, PLA) = range(14)


def get(url):
    for i in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=30) as r:
                return json.load(r)
        except Exception:
            if i == 3:
                return None
            time.sleep(1 + 2 * i)


def load():
    return json.load(open(GAMES)) if os.path.exists(GAMES) else {"days": [], "games": []}


def save(have):
    have["games"].sort(key=lambda g: (g[D], g[HOME]))
    have["days"] = sorted(set(have["days"]))
    write_json(GAMES, have, separators=(",", ":"))


def moneypuck():
    """Every regular-season final since FIRST_SEASON from MoneyPuck's team file, for the dates ESPN's rows don't
    cover. A shootout game stays a tie (end 2): the file has no winner."""
    have = load()
    seen = {(g[D], g[HOME]) for g in have["games"]}
    req = urllib.request.Request(MONEYPUCK, headers={"User-Agent": "Mozilla/5.0"})
    n = 0
    with urllib.request.urlopen(req, timeout=300) as r:
        for x in csv.DictReader(io.TextIOWrapper(r, encoding="utf-8")):
            if x["situation"] != "all" or x["playoffGame"] != "0" or x["home_or_away"] != "HOME" or int(x["season"]) < FIRST_SEASON:
                continue
            ice = float(x["iceTime"])
            if ice < 3600:
                continue   # a game cut short
            d, h, aw = x["gameDate"], TEAM.get(x["team"], x["team"]), TEAM.get(x["opposingTeam"], x["opposingTeam"])
            if (d, h) in seen:
                continue
            hg, ag = int(float(x["goalsFor"])), int(float(x["goalsAgainst"]))
            have["games"].append([d, h, aw, hg, ag, 0 if ice <= 3600 else 2 if hg == ag else 1] + [None] * 8)
            seen.add((d, h))
            n += 1
    save(have)
    print(f"MoneyPuck: {n} games added, {len(have['games'])} on disk", file=sys.stderr)


def american(v):
    try:
        v = float(v)
    except (TypeError, ValueError):
        return None
    return v if abs(v) >= 100 else None


def day(d):
    """A date's regular-season finals as rows without lines (+ ESPN's id at the end), or None when ESPN didn't answer."""
    j = get(f"{SITE}?dates={d}&limit=100")
    if j is None:
        return None
    out = []
    for e in j.get("events", []):
        c = e["competitions"][0]
        st = c["status"]["type"]
        if not st.get("completed") or e.get("season", {}).get("type") != 2:
            continue
        t = {x["homeAway"]: x for x in c["competitors"]}
        try:
            hg, ag = int(t["home"]["score"]), int(t["away"]["score"])
            periods = max(len(t[k].get("linescores") or []) for k in ("home", "away"))
        except (KeyError, ValueError, TypeError):
            continue
        det = (st.get("shortDetail") or st.get("detail") or "").upper()
        end = 2 if "SO" in det or periods >= 5 else 1 if "OT" in det or periods == 4 else 0
        if hg == ag or len(TEAM.get(t["home"]["team"]["abbreviation"], t["home"]["team"]["abbreviation"])) > 3:
            continue   # not a club game (an All-Star format), or no winner
        date = datetime.datetime.fromisoformat(e["date"].replace("Z", "+00:00")).astimezone(ET).strftime("%Y%m%d")
        out.append([date] + [TEAM.get(t[k]["team"]["abbreviation"], t[k]["team"]["abbreviation"]) for k in ("home", "away")]
                   + [hg, ag, end] + [None] * 8 + [e["id"]])
    return out


def odds(g):
    """The row with its closing lines (ESPN's id dropped): the first book with both moneylines and a total."""
    gid, g = g[-1], g[:14]
    o = get(f"{CORE}/{gid}/competitions/{gid}/odds")
    for it in (o or {}).get("items", []):
        if "live" in ((it.get("provider") or {}).get("name") or "").lower():
            continue
        h, a = it.get("homeTeamOdds") or {}, it.get("awayTeamOdds") or {}
        mh, ma = american(h.get("moneyLine")), american(a.get("moneyLine"))
        if mh is None or ma is None or it.get("overUnder") is None:
            continue
        g[MLH], g[MLA], g[TOT], g[OV], g[UN] = mh, ma, float(it["overUnder"]), american(it.get("overOdds")), american(it.get("underOdds"))
        ph, pa = american(h.get("spreadOdds")), american(a.get("spreadOdds"))
        if it.get("spread") is not None and abs(float(it["spread"])) == 1.5 and ph is not None and pa is not None:
            # ESPN's spread is the home side's line on most rows but not all: the side laying 1.5 is the one paid plus money
            g[PL], g[PLH], g[PLA] = (-1.5 if ph > pa else 1.5), ph, pa
        break
    return g


def fetch(seasons):
    have = load()
    done, today = set(have["days"]), datetime.datetime.now(ET).date()
    at = {(g[D], g[HOME]): i for i, g in enumerate(have["games"])}
    since = (today - datetime.timedelta(days=RETRY_ODDS_DAYS)).strftime("%Y%m%d")
    want = sorted({g[D] for g in have["games"] if g[D] in done and g[MLH] is None and g[D] >= since})   # asked again
    for y in seasons:
        d = datetime.date(y - 1, 10, 1)
        while d <= min(datetime.date(y, 4, 30), today - datetime.timedelta(days=1)):
            if d.strftime("%Y%m%d") not in done:
                want.append(d.strftime("%Y%m%d"))
            d += datetime.timedelta(days=1)
    want = sorted(set(want))
    with cf.ThreadPoolExecutor(8) as ex:
        for i in range(0, len(want), 20):
            chunk = want[i:i + 20]
            days = list(ex.map(day, chunk))
            for g in ex.map(odds, [g for gs in days if gs for g in gs]):
                k = (g[D], g[HOME])
                if k in at:
                    have["games"][at[k]] = g
                else:
                    at[k] = len(have["games"])
                    have["games"].append(g)
            have["days"] += [d for d, gs in zip(chunk, days) if gs is not None]
            save(have)
            at = {(g[D], g[HOME]): i for i, g in enumerate(have["games"])}
            print(f"{min(i + 20, len(want))} / {len(want)} days, {len(have['games'])} games, "
                  f"{sum(g[MLH] is not None for g in have['games'])} with a closing line", file=sys.stderr, flush=True)

# ---- the model, fitted ----------------------------------------------------------------------------------------
# nhl_game.py's score model again, on arrays (one row a game), so a fit over thousands of games takes seconds.
# build() checks the two give the same numbers.

N = nhl_game.MAXG + 1
BOUNDS = {"e1": (0.0, 0.50), "t1": (0.0, 0.40), "e2": (0.0, 0.50), "t2": (0.0, 0.30), "ot": (0.0, 1.5), "neg": (-0.03, 0.08)}
BANDS = [(0.50, 0.55), (0.55, 0.62), (0.62, 1.01)]   # the favourite's closing chance to win
TT = (2.5, 3.5)


def np_reg(lf, ld, P):
    import numpy as np
    k = np.arange(N)
    fact = np.array([math.factorial(int(x)) for x in k], dtype=float)

    def pois(lam):
        p = np.exp(-lam)[:, None] * lam[:, None] ** k / fact
        p[:, -1] += np.maximum(0.0, 1 - p.sum(1))
        return p
    base = pois(lf)[:, :, None] * pois(ld)[:, None, :] * np.exp(-P.get("neg", 0.0) * k[:, None] * k[None, :])
    base = base / base.sum((1, 2), keepdims=True)
    m = k[:, None] - k[None, :]
    out = np.zeros((len(lf), N + 1, N + 1))
    out[:, :N, :N] += base * (~np.isin(np.abs(m), (1, 2)))
    for a, e, t in ((1, P["e1"], P["t1"]), (2, P["e2"], P["t2"])):
        f, d = base * (m == a), base * (m == -a)
        out[:, :N, :N] += (f + d) * (1 - e - t)
        out[:, 1:, :N] += f * e + d * t
        out[:, :N, 1:] += f * t + d * e
    return out


def np_final(lf, ld, P):
    """(regulation, final, the favourite's chance in overtime): arrays [game, favourite's goals, underdog's goals]."""
    import numpy as np
    reg = np_reg(lf, ld, P)
    i = np.arange(N + 1)
    up, dn, eye = i[:, None] > i[None, :], i[:, None] < i[None, :], np.eye(N + 1, dtype=bool)
    wf, wd = (reg * up).sum((1, 2)), (reg * dn).sum((1, 2))
    q = 0.5 + P["ot"] * (wf - wd) / (wf + wd) / 2
    fin = np.zeros((len(lf), N + 2, N + 2))
    fin[:, :N + 1, :N + 1] = reg * ~eye
    diag = reg[:, i, i]
    fin[:, i + 1, i] += diag * q[:, None]
    fin[:, i, i + 1] += diag * (1 - q)[:, None]
    return reg, fin, q


def np_solve(p_win, line, p_over, P):
    """nhl_game.solve for arrays: Newton's method on (goals, the favourite's share)."""
    import numpy as np
    i = np.arange(N + 2)
    tot, up = i[:, None] + i[None, :], i[:, None] > i[None, :]

    def targets(T, s):
        _, fin, _ = np_final(T * s, T * (1 - s), P)
        over = (fin * (tot[None] > line[:, None, None])).sum((1, 2))
        push = (fin * (tot[None] == line[:, None, None])).sum((1, 2))
        return (fin * up).sum((1, 2)) - p_win, over / (1 - push) - p_over
    T, s = line + 0.2, 0.5 + (p_win - 0.5) * 0.6
    for _ in range(40):
        a, b = targets(T, s)
        if max(np.abs(a).max(), np.abs(b).max()) < 1e-9:
            break
        h = 1e-5
        aT, bT = targets(T + h, s)
        aS, bS = targets(T, s + h)
        j11, j12, j21, j22 = (aT - a) / h, (aS - a) / h, (bT - b) / h, (bS - b) / h
        det = j11 * j22 - j12 * j21
        dT, dS = (a * j22 - b * j12) / det, (b * j11 - a * j21) / det
        T, s = np.clip(T - np.clip(dT, -1, 1), 1.0, 14.0), np.clip(s - np.clip(dS, -0.1, 0.1), 0.02, 0.98)
    else:
        raise SystemExit("the rates didn't solve")
    return T * s, T * (1 - s)


def implied(am1, am2):
    """Two American prices -> the first side's chance, the hold taken out in proportion."""
    a, b = ((-x / (-x + 100) if x < 0 else 100 / (x + 100)) for x in (am1, am2))
    return a / (a + b)


def season_of(d):
    return int(d[:4]) - (int(d[4:6]) < 9)


def lined(games):
    """The games with a closing line as arrays, the favourite first: p_win, line, p_over, f, d, end."""
    import numpy as np
    rows = []
    for g in games:
        if g[MLH] is None or g[TOT] is None or not 4.5 <= g[TOT] <= 8:   # 11.5 is on one row: not a closing total
            continue
        ph = implied(g[MLH], g[MLA])
        home_fav = ph >= 0.5
        po = implied(g[OV], g[UN]) if g[OV] is not None and g[UN] is not None else 0.5
        if not 0.2 < po < 0.8:
            continue
        pl = None   # the favourite's chance at -1.5, where the favourite is the side laying it
        if g[PL] is not None and (g[PL] < 0) == home_fav:
            pl = implied(g[PLH], g[PLA]) if home_fav else implied(g[PLA], g[PLH])
        rows.append((max(ph, 1 - ph), g[TOT], po, g[HG] if home_fav else g[AG], g[AG] if home_fav else g[HG], g[END],
                     -1.0 if pl is None else pl, int(g[D])))
    return np.array(rows, dtype=float)


def loglik(P, L, keys):
    """The log likelihood of the finals, each at the rates its closing lines give."""
    import numpy as np
    ll = 0.0
    if True:
        uniq, inv = keys
        try:
            lf, ld = np_solve(uniq[:, 0], uniq[:, 1], uniq[:, 2], P)
        except SystemExit:
            return -1e18   # numbers no rates fit the lines at
        reg, _, q = np_final(lf, ld, P)
        f, d, end = L[:, 3].astype(int), L[:, 4].astype(int), L[:, 5]
        k = np.minimum(f, d)
        rf, rd = np.where(end > 0, k, f), np.where(end > 0, k, d)
        p = reg[inv, np.minimum(rf, N), np.minimum(rd, N)] * np.where(end > 0, np.where(f > d, q[inv], 1 - q[inv]), 1.0)
        ll += np.log(np.maximum(p, 1e-12)).sum()
    return float(ll)


def fit(L, keys, rounds=3):
    """The model's numbers by maximum likelihood: each in turn by golden-section search, a few times round."""
    P = dict(nhl_game.DEFAULT)
    g = (math.sqrt(5) - 1) / 2
    for _ in range(rounds):
        for name, (lo, hi) in BOUNDS.items():
            f = lambda x: -loglik(dict(P, **{name: x}), L, keys)   # noqa: E731
            a, b = lo, hi
            c, d = b - g * (b - a), a + g * (b - a)
            fc, fd = f(c), f(d)
            for _ in range(16):
                if fc < fd:
                    b, d, fd = d, c, fc
                    c = b - g * (b - a)
                    fc = f(c)
                else:
                    a, c, fc = c, d, fd
                    d = a + g * (b - a)
                    fd = f(d)
            P[name] = round((a + b) / 2, 4)
    return P


def measure(a, b, ma=None, mb=None, mj=None):
    """Two arrays of hits (and the model's chances of each and of both, a game) -> the hit rates, the share both
    hit, the copula r, and the model's for the same games. None under 150 games."""
    n = len(a)
    if n < 150:
        return None
    pa, pb, j = float(a.mean()), float(b.mean()), float((a & b).mean())
    if not (0.02 < pa < 0.98 and 0.02 < pb < 0.98) or j <= 0 or j >= min(pa, pb):
        return None
    cr = nhl_game.copula_r
    se = math.sqrt(max(j * (1 - j), 1e-9) / n)
    out = {"n": n, "pa": round(pa, 4), "pb": round(pb, 4), "both": round(j, 4), "se": round(se, 4), "r": round(cr(j, pa, pb), 3),
           "r_lo": round(cr(max(j - 2 * se, 1e-4), pa, pb), 3), "r_hi": round(cr(min(j + 2 * se, min(pa, pb) - 1e-4), pa, pb), 3)}
    if ma is not None:
        xa, xb, xj = float(ma.mean()), float(mb.mean()), float(mj.mean())
        out.update(model_pa=round(xa, 4), model_pb=round(xb, 4), model_both=round(xj, 4), model_r=round(cr(xj, xa, xb), 3))
    return out


def shape_list():
    """{name: (leg, leg)} in nhl_game's legs; a total's line is None: the game's own closing total."""
    o = {}
    for me, other in (("fav", "dog"), ("dog", "fav")):
        pl = ("pl", me, -1.5 if me == "fav" else 1.5)
        for s in TT:
            o[f"{me}_ml+{me}_tt_over_{s}"] = (("ml", me), ("tt", me, "over", s))
            o[f"{me}_ml+{other}_tt_under_{s}"] = (("ml", me), ("tt", other, "under", s))
            o[f"{me}_pl+{me}_tt_over_{s}"] = (pl, ("tt", me, "over", s))
            o[f"{me}_pl+{other}_tt_under_{s}"] = (pl, ("tt", other, "under", s))
            o[f"{me}_tt_over_{s}+over"] = (("tt", me, "over", s), ("tot", "over", None))
            o[f"{me}_tt_under_{s}+under"] = (("tt", me, "under", s), ("tot", "under", None))
        for side in ("over", "under"):
            o[f"{me}_ml+{side}"] = (("ml", me), ("tot", side, None))
            o[f"{me}_pl+{side}"] = (pl, ("tot", side, None))
    for s in TT:
        for t in TT:
            o[f"fav_tt_over_{s}+dog_tt_over_{t}"] = (("tt", "fav", "over", s), ("tt", "dog", "over", t))
            o[f"fav_tt_under_{s}+dog_tt_under_{t}"] = (("tt", "fav", "under", s), ("tt", "dog", "under", t))
            o[f"fav_tt_over_{s}+dog_tt_under_{t}"] = (("tt", "fav", "over", s), ("tt", "dog", "under", t))
            o[f"fav_tt_under_{s}+dog_tt_over_{t}"] = (("tt", "fav", "under", s), ("tt", "dog", "over", t))
    return o


def leg_mask(leg, line):
    """The final scores [favourite's goals, underdog's goals] at which the leg wins; None on a push."""
    import numpy as np
    i = np.arange(N + 2)
    f, d = np.broadcast_arrays(i[:, None], i[None, :])
    if leg[0] == "tot" and leg[2] is None:
        leg = ("tot", leg[1], line)
    return np.vectorize(lambda x, y: nhl_game.hits(leg, x, y))(f, d)


HIST = {"home_ml+home_tt_over_3.5": (("ml", "fav"), ("tt", "fav", "over", 3.5)), "home_ml+away_tt_under_2.5": (("ml", "fav"), ("tt", "dog", "under", 2.5)),
        "home_-1.5+home_tt_over_3.5": (("pl", "fav", -1.5), ("tt", "fav", "over", 3.5)), "away_ml+away_tt_over_2.5": (("ml", "dog"), ("tt", "dog", "over", 2.5)),
        "home_tt_over_3.5+over_6.5": (("tt", "fav", "over", 3.5), ("tot", "over", 6.5)), "away_tt_over_2.5+over_5.5": (("tt", "dog", "over", 2.5), ("tot", "over", 5.5)),
        "home_tt_over_3.5+away_tt_under_2.5": (("tt", "fav", "over", 3.5), ("tt", "dog", "under", 2.5)),
        "home_tt_over_3.5+away_tt_over_3.5": (("tt", "fav", "over", 3.5), ("tt", "dog", "over", 3.5)), "home_ml+over_6.5": (("ml", "fav"), ("tot", "over", 6.5))}


def history(games):
    """HIST's pairs (the home team in the favourite's place) on the finals with no closing line and on those with
    one. A MoneyPuck shootout has no winner: those games are left out of a pair with a moneyline or puck line."""
    import numpy as np
    out = {}
    for name, (x, y) in HIST.items():
        sided = any(v[0] in ("ml", "pl") for v in (x, y))
        row = {}
        for label, part in (("before_lines", [g for g in games if g[MLH] is None]), ("with_lines", [g for g in games if g[MLH] is not None])):
            part = [g for g in part if not (g[HG] == g[AG] and sided)]
            if True:   # a shootout tie is settled one goal higher
                part = [g if g[HG] != g[AG] else g[:HG] + [g[HG] + 1, g[AG]] + g[END:] for g in part]
            a = np.array([nhl_game.hits(x, g[HG], g[AG]) for g in part])
            b = np.array([nhl_game.hits(y, g[HG], g[AG]) for g in part])
            row[label] = measure(a, b) if len(part) else None
        out[name] = row
    return out


def build():
    import numpy as np
    have = load()
    games = have["games"]
    L = lined(games)
    if len(L) < 1000:
        raise SystemExit(f"only {len(L)} games with a closing line: run --fetch 2024 2025 2026 2027 first")
    # one solve a (moneyline, total, over price) to the nearest half a point of chance
    L[:, 0], L[:, 2] = np.round(L[:, 0] * 200) / 200, np.round(L[:, 2] * 200) / 200
    keys = np.unique(L[:, :3], axis=0, return_inverse=True)
    keys = (keys[0], keys[1].ravel())
    P = fit(L, keys)
    # the two versions of the model agree
    lf, ld = np_solve(np.array([0.6]), np.array([6.5]), np.array([0.48]), P)
    assert max(abs(x - y) for x, y in zip(nhl_game.solve(0.6, 6.5, 0.48, P), (lf[0], ld[0]))) < 1e-4
    fin0 = np_final(lf, ld, P)[1][0]
    dist, _ = nhl_game.final(lf[0], ld[0], P)
    assert all(abs(fin0[i, j] - p) < 1e-9 for (i, j), p in dist.items())

    uniq, inv = keys
    lf, ld = np_solve(uniq[:, 0], uniq[:, 1], uniq[:, 2], P)
    reg, fin, q = np_final(lf, ld, P)
    f, d = L[:, 3].astype(int), L[:, 4].astype(int)
    F = fin[inv]                                    # each game's own chances of every final score
    seen = np.zeros(F.shape, dtype=bool)
    seen[np.arange(len(L)), f, d] = True
    lines = sorted(set(L[:, 1].tolist()))
    masks = {}

    def per_game(leg):
        """(did it hit, the model's chance) a game; a pushed total is NaN in the second."""
        if leg not in masks:
            hit, ch = np.zeros(len(L), dtype=bool), np.zeros(len(L))
            for ln in (lines if leg[0] == "tot" else [None]):
                rows = (L[:, 1] == ln) if ln is not None else np.ones(len(L), dtype=bool)
                m = leg_mask(leg, ln)
                hit[rows] = (seen[rows] & m).any((1, 2))
                ch[rows] = (F[rows] * m).sum((1, 2))
            masks[leg] = (hit, ch)
        return masks[leg]
    push = (f + d) == L[:, 1]
    shapes = {}
    for name, (x, y) in shape_list().items():
        (hx, cx), (hy, cy) = per_game(x), per_game(y)
        lx, ly = (leg_mask(v, None) if v[0] != "tot" else None for v in (x, y))
        cj = np.zeros(len(L))
        for ln in lines:
            rows = L[:, 1] == ln
            cj[rows] = (F[rows] * leg_mask(x, ln) * leg_mask(y, ln)).sum((1, 2))
        ok = ~push if "tot" in (x[0], y[0]) else np.ones(len(L), dtype=bool)

        def at(rows):
            rows = rows & ok
            return measure(hx[rows], hy[rows], cx[rows], cy[rows], cj[rows])
        allv = at(np.ones(len(L), dtype=bool))
        if not allv:
            continue
        shapes[name] = {"legs": [list(x), list(y)], "all": allv,
                        "by_fav": [at((L[:, 0] >= lo) & (L[:, 0] < hi)) for lo, hi in BANDS],
                        "by_total": {f"{ln:g}": at(L[:, 1] == ln) for ln in lines if (L[:, 1] == ln).sum() >= 400}}
    fam = {}
    for name, v in shapes.items():
        a = v["all"]
        c = fam.setdefault(nhl_game.family(*shape_list()[name]), [0.0, 0])
        c[0] += (a["r"] - a["model_r"]) * (1 if a["model_r"] >= 0 else -1) * a["n"]
        c[1] += a["n"]
    fam = {k: round(c[0] / c[1], 3) for k, c in fam.items()}
    # single legs the model was not fitted to: its chance against how often they hit, and against the closing price
    cal = {}
    for name, leg in (("fav -1.5", ("pl", "fav", -1.5)), ("fav over 2.5", ("tt", "fav", "over", 2.5)), ("fav over 3.5", ("tt", "fav", "over", 3.5)),
                      ("dog over 2.5", ("tt", "dog", "over", 2.5)), ("dog over 3.5", ("tt", "dog", "over", 3.5))):
        h, c = per_game(leg)
        cal[name] = {"n": len(L), "hit": round(float(h.mean()), 4), "model": round(float(c.mean()), 4)}
    has = L[:, 6] >= 0
    cal["fav -1.5"].update(n_priced=int(has.sum()), hit_priced=round(float(per_game(("pl", "fav", -1.5))[0][has].mean()), 4),
                           model_priced=round(float(per_game(("pl", "fav", -1.5))[1][has].mean()), 4), close=round(float(L[has, 6].mean()), 4))
    ot = L[:, 5] > 0
    cal["overtime"] = {"n": len(L), "hit": round(float(ot.mean()), 4), "model": round(float(reg[inv][:, np.arange(N + 1), np.arange(N + 1)].sum(1).mean()), 4)}
    cal["fav wins overtime"] = {"n": int(ot.sum()), "hit": round(float((f > d)[ot].mean()), 4), "model": round(float(q[inv][ot].mean()), 4)}
    # the page's grid: the model's r by the favourite's chance and the total (Over at even money)
    grid = []
    for pw in (0.50, 0.55, 0.60, 0.65, 0.70):
        for ln in (5.5, 6.5):
            dist, _ = nhl_game.final(*nhl_game.solve(pw, ln, 0.5, P), P)
            row = {"p_win": pw, "total": ln, "r": {}, "p": {}}
            for name, (x, y) in shape_list().items():
                x, y = (("tot", v[1], ln) if v[0] == "tot" else v for v in (x, y))
                r = nhl_game.pair_r(dist, x, y)
                if r is not None:
                    row["r"][name] = round(r, 3)
            for name, leg in (("fav -1.5", ("pl", "fav", -1.5)), ("fav over 2.5", ("tt", "fav", "over", 2.5)), ("fav over 3.5", ("tt", "fav", "over", 3.5)),
                              ("dog over 2.5", ("tt", "dog", "over", 2.5)), ("dog over 3.5", ("tt", "dog", "over", 3.5))):
                row["p"][name] = round(nhl_game.chance(dist, leg), 4)
            grid.append(row)
    out = {
        "generated_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d"),
        "credit": "Data: MoneyPuck.com; closing lines and finals from ESPN",
        "games": len(games), "lined": len(L), "days": [games[0][D], games[-1][D]],
        "lined_days": [str(int(L[:, 7].min())), str(int(L[:, 7].max()))],
        "model": P,
        "model_note": "e1 / t1: a one-goal game late, the leader scores into the empty net / the trailer ties it; e2 / t2: the same "
                      "two goals apart; neg: how much the two teams' regulation goals lean against each other; ot: the share of its regulation edge the better team keeps in overtime. Fitted to the games with a closing line.",
        "families": fam,
        "families_note": "by kind of pair: the measured r less the model's, each shape turned so its r is positive, weighted by games. "
                         "The boards take the model's r, pulled toward 0 by this where the model is the stronger (nhl_game.board_r).",
        "history": history(games),
        "history_note": "the same pairs by home and away at fixed lines, no closing line needed: MoneyPuck's seasons before the "
                        "lines begin beside the seasons with them.",
        "bands": BANDS, "shapes": shapes, "calibration": cal, "grid": grid,
    }
    write_json(OUT, out, separators=(",", ":"))
    print(f"{len(L)} lined games of {len(games)}. model {P}; measured less model by kind {fam}", file=sys.stderr)
    for k, v in cal.items():
        print(f"  {k}: {v}", file=sys.stderr)



if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--moneypuck", action="store_true", help="seed the games file from MoneyPuck's team game-by-game file (129 MB)")
    ap.add_argument("--fetch", type=int, nargs="*", default=None, metavar="SEASON",
                    help="read ESPN's finals and closing lines for the days not on disk (seasons by the year they end; default: this one)")
    ap.add_argument("--no-build", action="store_true", help="games only")
    a = ap.parse_args()
    if a.moneypuck:
        moneypuck()
    if a.fetch is not None:
        now = datetime.datetime.now(ET).date()
        fetch(a.fetch or [now.year + (now.month >= 9)])
    if not a.no_build:
        build()
