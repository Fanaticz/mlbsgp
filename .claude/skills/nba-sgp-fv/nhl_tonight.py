"""Tonight's NHL lines, off Daily Faceoff's team pages (Max, 12-5, Compare's NHL card: "Are these actually
correlated bets? They play together?", then "Yes please" to having the NHL boards read the day's lines).

The teammates file (nhl_teammate_correlations.json) says who has played together this season. It can't
see a coach's line change today. Daily Faceoff keeps each team's current lines, updated from practice,
morning skate and warmups, with the reporter it took them from and when. Its page carries them as data
(the __NEXT_DATA__ script: combinations.players, each with a group: f1-f4, d1-d3, pp1-pp2, pk1-pk2, g, ir).

  together(team, a, b) -> (True / False / None, why)
    True: on one forward line or defence pair tonight, or on one power-play unit.
    False: two forwards or two defencemen on neither the same line or pair nor the same unit; or one of
           them is not in tonight's lineup (injured, scratched, or not on the page).
    None: the page could not be read, or its lines are more than STALE_H hours old; or a forward with a
          defenceman, both in the lineup, not on one power-play unit (the page doesn't say which forwards
          a defence pair plays with). The pair is kept, as it was before this check, with the note.

Each team's page is read once every TTL_MIN minutes, kept in a file beside the boards (NBA_DATA_DIR, else
/data/nba, else the temp dir), so the scans (each its own process) share one read. On a failed read the
last good copy is used while it is under STALE_H hours old.

  python3 nhl_tonight.py TOR [MTL ...]     # print each team's lines as read
"""
import calendar
import json
import os
import re
import sys
import tempfile
import time
import urllib.request

import novig

URL = "https://www.dailyfaceoff.com/teams/{slug}/line-combinations"
TTL_MIN = float(os.environ.get("NHL_LINES_TTL_MIN") or 20)
STALE_H = 120.0  # lines older than this are not trusted. A team's last game's lines stand until it plays again
                 # (MTL's on 12-5 were 12-2's, "Last Game (2026-12-02)"), so this is a long road trip's gap
# The teammates file's team codes (and Novig's, where they differ) -> Daily Faceoff's page.
SLUG = {"ANA": "anaheim-ducks", "BOS": "boston-bruins", "BUF": "buffalo-sabres", "CGY": "calgary-flames",
        "CAR": "carolina-hurricanes", "CHI": "chicago-blackhawks", "COL": "colorado-avalanche",
        "CBJ": "columbus-blue-jackets", "DAL": "dallas-stars", "DET": "detroit-red-wings", "EDM": "edmonton-oilers",
        "FLA": "florida-panthers", "LA": "los-angeles-kings", "MIN": "minnesota-wild", "MTL": "montreal-canadiens",
        "NSH": "nashville-predators", "NJ": "new-jersey-devils", "NYI": "new-york-islanders",
        "NYR": "new-york-rangers", "OTT": "ottawa-senators", "PHI": "philadelphia-flyers",
        "PIT": "pittsburgh-penguins", "SJ": "san-jose-sharks", "SEA": "seattle-kraken", "STL": "st-louis-blues",
        "TB": "tampa-bay-lightning", "TOR": "toronto-maple-leafs", "UTA": "utah-mammoth",
        "VAN": "vancouver-canucks", "VGK": "vegas-golden-knights", "WSH": "washington-capitals",
        "WPG": "winnipeg-jets"}
SLUG.update({"LAK": SLUG["LA"], "NJD": SLUG["NJ"], "SJS": SLUG["SJ"], "TBL": SLUG["TB"], "UTAH": SLUG["UTA"],
             "MON": SLUG["MTL"], "NAS": SLUG["NSH"], "VEG": SLUG["VGK"], "WAS": SLUG["WSH"]})
EV = re.compile(r"^[fd][1-4]$")    # a forward line or a defence pair
PP = re.compile(r"^pp[12]$")
MEMO = {}   # slug -> lines, this process


def cache_dir():
    for d in (os.environ.get("NBA_DATA_DIR"), "/data/nba", tempfile.gettempdir()):
        if d:
            try:
                os.makedirs(os.path.join(d, "nhl_lines"), exist_ok=True)
                return os.path.join(d, "nhl_lines")
            except OSError:
                continue
    return None


def fetch_html(slug):
    req = urllib.request.Request(URL.format(slug=slug), headers={"User-Agent": "Mozilla/5.0", "Accept": "text/html"})
    with urllib.request.urlopen(req, timeout=15) as r:
        return r.read().decode("utf-8", "replace")


def parse(html):
    """The page's lines: {"updated": epoch seconds or None, "source": who reported them,
    "players": {norm name: {"name", "ev": "f2" / "d1" / None, "pp": "pp1" / None, "out": "ir" / "dtd" / None,
    "gtd": bool}}}. None when the page has no lines in it."""
    m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', html, re.S)
    if not m:
        return None
    c = ((json.loads(m.group(1)).get("props") or {}).get("pageProps") or {}).get("combinations") or {}
    if not c.get("players"):
        return None
    up = c.get("updatedAt")
    try:
        updated = calendar.timegm(time.strptime(up[:19], "%Y-%m-%dT%H:%M:%S")) if up else None   # UTC ("...Z")
    except ValueError:
        updated = None
    players = {}
    for p in c["players"]:
        g, nm = (p.get("groupIdentifier") or "").lower(), p.get("name") or ""
        if not nm:
            continue
        e = players.setdefault(novig.norm(nm), {"name": nm, "ev": None, "pp": None, "out": None, "gtd": False})
        if EV.match(g):
            e["ev"] = g
        elif PP.match(g):
            e["pp"] = g
        elif g == "ir":
            e["out"] = p.get("injuryStatus") or "ir"
        e["gtd"] = e["gtd"] or bool(p.get("gameTimeDecision"))
    return {"updated": updated, "source": c.get("sourceName") or "", "players": players}


def keep(d, slug, L):
    """Each new version of a team's lines, added to history.jsonl beside the pages (Max, 12-18: "Should we start
    tracking lines?"). Daily Faceoff keeps only the current lines, so this is the only record of what it said
    before a game. Set beside the shift charts (nhl_shift_shares.json: who actually played together), it says how
    much ice two players listed on one line really share, and how that grows the longer the line has stood: the
    numbers SHARE_RANGE and share_tonight guess at today. One line a version (its "updated"), a few a team a day.
    NHL_LINES_KEEP=0 turns it off."""
    if os.environ.get("NHL_LINES_KEEP") == "0":
        return
    groups = {}
    for p in L["players"].values():
        for g in (p["ev"], p["pp"], p["out"] and "out"):
            if g:
                groups.setdefault(g, []).append(p["name"])
    row = {"team": slug, "updated": L.get("updated"), "read": L.get("read"), "source": L.get("source") or "",
           "lines": {g: sorted(v) for g, v in sorted(groups.items())}}
    try:
        with open(os.path.join(d, "history.jsonl"), "a") as f:
            f.write(json.dumps(row, separators=(",", ":")) + "\n")
    except OSError:
        pass


def lines(team):
    """The team's lines (parse's shape, plus "read": when they were read), or None."""
    slug = SLUG.get((team or "").upper())
    if not slug:
        return None
    now = time.time()
    got = MEMO.get(slug)
    if got and now - got["read"] < TTL_MIN * 60:
        return got
    d = cache_dir()
    path = os.path.join(d, f"{slug}.json") if d else None
    old = None
    if path and os.path.exists(path):
        try:
            old = json.load(open(path))
        except (OSError, ValueError):
            old = None
    if old and now - old.get("read", 0) < TTL_MIN * 60:
        MEMO[slug] = old
        return old
    try:
        new = parse(fetch_html(slug))
    except Exception as e:  # noqa: BLE001  a page not read: the last good copy, if any
        print(f"Daily Faceoff's {slug} lines not read ({e})", file=sys.stderr)
        new = None
    if new:
        new["read"] = now
        if d and (not old or old.get("updated") != new.get("updated")):
            keep(d, slug, new)
        if path:
            try:
                tmp = path + ".tmp"
                json.dump(new, open(tmp, "w"))
                os.replace(tmp, path)
            except OSError:
                pass
        MEMO[slug] = new
        return new
    if old and now - old.get("read", 0) < STALE_H * 3600:
        MEMO[slug] = old
        return old
    return None


def _who(L, name):
    key = novig.norm(name)
    if key in L["players"]:
        return L["players"][key]
    last = name.split()[-1] if name.split() else ""
    hits = [p for p in L["players"].values() if novig.norm(p["name"].split()[-1]) == novig.norm(last)]
    return hits[0] if len(hits) == 1 else None


def age(L, now=None):
    """'5h ago' for when the lines were last updated."""
    if not L or not L.get("updated"):
        return "time unknown"
    s = max(0, (now or time.time()) - L["updated"])
    return f"{int(s // 60)}m ago" if s < 3600 else f"{s / 3600:.0f}h ago" if s < 48 * 3600 else f"{s / 86400:.0f}d ago"


def together(team, a, b, now=None):
    """(True / False / None, why) for skaters a and b (names) on team tonight. See the top of the file."""
    L = lines(team)
    if not L:
        return None, "tonight's lines not read"
    now = now or time.time()
    if L.get("updated") and now - L["updated"] > STALE_H * 3600:
        return None, f"Daily Faceoff's lines are {age(L, now)}"
    src = f"Daily Faceoff, {age(L, now)}" + (f" ({L['source']})" if L.get("source") else "")
    pa, pb = _who(L, a), _who(L, b)
    for nm, p in ((a, pa), (b, pb)):
        if not p or (not p["ev"] and not p["pp"]):
            why = f"out ({p['out']})" if p and p["out"] else "not in the lineup"
            return False, f"{nm.split()[-1]} {why} · {src}"
    gtd = " · game-time decision" if pa["gtd"] or pb["gtd"] else ""
    if pa["ev"] and pa["ev"] == pb["ev"]:
        unit = pa["ev"].upper() + (f", {pa['pp'].upper()}" if pa["pp"] and pa["pp"] == pb["pp"] else "")
        return True, f"{unit} tonight{gtd} · {src}"
    if pa["pp"] and pa["pp"] == pb["pp"]:
        return True, f"{pa['pp'].upper()} tonight (5-on-5 {(pa['ev'] or '-').upper()}/{(pb['ev'] or '-').upper()}){gtd} · {src}"
    if pa["ev"] and pb["ev"] and pa["ev"][0] != pb["ev"][0]:
        # a forward with a defenceman: never one line, and the page doesn't say which forwards a pair is out with.
        # Not judged (kept, as the Kalshi board has kept them on their own r since 12-3), both being in the lineup
        return None, f"{pa['ev'].upper()} + {pb['ev'].upper()} tonight, not on one power-play unit{gtd} · {src}"
    return False, f"apart tonight: {(pa['ev'] or '-').upper()}/{(pb['ev'] or '-').upper()} · {src}"


# What share of the lighter one's ice time a pair spends together, by tonight's status: the middle 80% of
# each pair's share in its last game, against Daily Faceoff's lines for it (12-5, all 32 teams; mostly the
# last game's lines). Keyed (positions, sorted: "DD", "DF", "FF"; same line or pair; same power-play unit).
# A pair's own recent share is held inside its status's range (Max, 12-5: Lafreniere and Zibanejad, 79% of
# 5-on-5 together this season, both on PP1 but on two lines tonight: their linemates' r is too high).
SHARE_RANGE = {("FF", True, True): (0.72, 0.94), ("FF", True, False): (0.50, 0.88),
               ("FF", False, True): (0.05, 0.23), ("FF", False, False): (0.0, 0.15),
               ("DD", True, True): (0.56, 0.97), ("DD", True, False): (0.56, 0.94),
               ("DD", False, True): (0.02, 0.45), ("DD", False, False): (0.0, 0.18),
               ("DF", False, True): (0.26, 0.66), ("DF", False, False): (0.16, 0.48)}
# 12-18, off the boards' own pairs (nhlLineStudy.js: 1,107 pair-nights since 12-5, Daily Faceoff's lines as read before
# the game, the shift charts after it). Two forwards on one power-play unit only really shared 23% (priced near the
# old 38% top: their recent games had them on one line), so that top is 23%. Two forwards on one line whose recent
# games had them under the range's floor really shared 62% (99 nights; floor 50%), and with one PP unit too 81% (128
# nights; floor 72%): such a pair is priced at that, not the floor (Max, 12-18, on Copp + Arvidsson held at 50%:
# "Whatever you think is best").
BELOW = {("FF", True, True): 0.81, ("FF", True, False): 0.62}


def line_of(team, a, b, now=None):
    """The line a and b play on together tonight, as Compare groups slips by it (Max, 12-5: "Group by lines"):
    "TB F2" for one forward line or defence pair, else "TB PP1" for one power-play unit, else None (the lines not
    read or too old, a skater not on them, or the two on neither together)."""
    L = lines(team)
    now = now or time.time()
    if not L or (L.get("updated") and now - L["updated"] > STALE_H * 3600):
        return None
    pa, pb = _who(L, a), _who(L, b)
    if not pa or not pb:
        return None
    if pa["ev"] and pa["ev"] == pb["ev"]:
        return f"{team} {pa['ev'].upper()}"
    if pa["pp"] and pa["pp"] == pb["pp"]:
        return f"{team} {pa['pp'].upper()}"
    return None


def line_names(team, a, b, now=None):
    """Everyone on the line a and b share tonight (line_of's), in the page's order: ["Vincent Trocheck", "J.T. Miller",
    "Tye Kartye"] for a forward line, the unit's five for a power play. Compare heads a line's card with them and counts
    a bet on any two of them against the line (Max, 12-7: "I want to list the whole line. All 3 players. So I don't
    overbet on one line"). [] when line_of is None."""
    L = lines(team)
    now = now or time.time()
    if not L or (L.get("updated") and now - L["updated"] > STALE_H * 3600):
        return []
    pa, pb = _who(L, a), _who(L, b)
    if not pa or not pb:
        return []
    for k in ("ev", "pp"):
        if pa[k] and pa[k] == pb[k]:
            return [p["name"] for p in L["players"].values() if p[k] == pa[k]]
    return []


def ev_line(team, name, now=None):
    """The forward line or defence pair a skater is on tonight ("f1", "d2"), or None: the lines not read or too old,
    or he is not on them. For the three-forward slips (scan.nhl_line3_candidates), which are built off the page alone."""
    L = lines(team)
    now = now or time.time()
    if not L or (L.get("updated") and now - L["updated"] > STALE_H * 3600):
        return None
    p = _who(L, name)
    return (p or {}).get("ev") or None


# The bottom six (Max, 12-8, "yes cut F3 and F4, all books"): two forwards on the third or fourth line tonight are not
# paired unless they also share a power-play unit. On the teammates file, F1 pairs run r 0.38 and get a point 56% of
# games; F3 pairs r 0.32 and 33%, F4 0.32 and 30%, on about 13 minutes a night (F1 18).
LOW_LINES = ("f3", "f4")


def low_line(team, a, b, now=None):
    """'F3' or 'F4' when a and b are on that forward line together tonight and on no power-play unit together, else
    None (a higher line, a shared power play, or the lines not read: nothing is cut on lines we can't see)."""
    L = lines(team)
    now = now or time.time()
    if not L or (L.get("updated") and now - L["updated"] > STALE_H * 3600):
        return None
    pa, pb = _who(L, a), _who(L, b)
    if not pa or not pb or not pa["ev"] or pa["ev"] != pb["ev"] or pa["ev"] not in LOW_LINES:
        return None
    if pa["pp"] and pa["pp"] == pb["pp"]:
        return None
    return pa["ev"].upper()


def unit(team, a, b, now=None):
    """(same line or defence pair, same power-play unit) for a and b on tonight's lines, or None: the lines not
    read or too old, or either skater not on them."""
    L = lines(team)
    now = now or time.time()
    if not L or (L.get("updated") and now - L["updated"] > STALE_H * 3600):
        return None
    pa, pb = _who(L, a), _who(L, b)
    if not pa or not pb or not (pa["ev"] or pa["pp"]) or not (pb["ev"] or pb["pp"]):
        return None
    return bool(pa["ev"] and pa["ev"] == pb["ev"]), bool(pa["pp"] and pa["pp"] == pb["pp"])


def share_tonight(grps, u, recent, usual):
    """The share of ice time together to price tonight at: the pair's recent share (else its usual one) held
    inside the range for tonight's status u (unit()), or that range's middle with no share of its own; under the
    range, what such pairs really shared (BELOW) where it is measured.
    With u None (lines not read): the recent share, else the usual one, else None."""
    own = recent if recent is not None else usual
    if u is None:
        return own
    rng = SHARE_RANGE.get(("".join(sorted(grps)), u[0], u[1]))
    if not rng:
        return own
    if own is None:
        return (rng[0] + rng[1]) / 2
    if own < rng[0]:
        return BELOW.get(("".join(sorted(grps)), u[0], u[1]), rng[0])
    return min(own, rng[1])


if __name__ == "__main__":
    for t in sys.argv[1:]:
        L = lines(t)
        if not L:
            print(t, "not read")
            continue
        print(f"{t}: updated {age(L)} ({L['source']})")
        groups = {}
        for p in L["players"].values():
            for g in (p["ev"], p["pp"]):
                if g:
                    groups.setdefault(g, []).append(p["name"])
        for g in sorted(groups):
            print(f"  {g.upper()}: {', '.join(groups[g])}")
