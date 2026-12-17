"""College team logos for the cards (Max, 12-16, after the NBA, NFL and NHL logos: "Now do college").

Reads ESPN's list of Division I schools (men's college basketball: football's FBS and FCS schools are all on it), saves each school's logo once (48 px, the
one drawn for a dark page where ESPN has it) to public/logos/teams/ncaa/<ESPN id>.png, and writes
public/utils/collegelogos.js: the school by its name, and by its short code, to that id. The pages find a row's team
by the name Novig gives it (the row's team_names), then by its code (public/utils/fmt.js collegeLogo).

Soccer too (soccer() below): the clubs of the eight leagues the soccer boards scan, public/logos/teams/soccer/ and
public/utils/soccerlogos.js.

Run by hand when a school or a club is missing: python3 scripts/college_logos_fetch.py   (needs the network; not in the daily job)
A logo already on disk is not fetched again; --all fetches every one.
"""
import json
import os
import re
import sys
import unicodedata
import urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public")
OUT = os.path.join(ROOT, "logos", "teams", "ncaa")
# Division I only: ESPN's basketball list is its 365 schools, and every FBS and FCS football school is one of them
# (its football list also holds some 500 small colleges no book lists; a school's id is the same in both sports).
LISTS = ("basketball/mens-college-basketball",)
# Names the books use that ESPN writes another way: the book's name -> ESPN's.
ALIAS = {"miami fl": "miami", "miami florida": "miami", "miami ohio": "miami oh", "ole miss": "ole miss", "mississippi": "ole miss",
         "connecticut": "uconn", "massachusetts": "umass", "pennsylvania": "penn", "southern california": "usc",
         "central florida": "ucf", "brigham young": "byu", "southern methodist": "smu", "texas christian": "tcu",
         "louisiana state": "lsu", "nevada las vegas": "unlv", "virginia commonwealth": "vcu", "north carolina state": "nc state",
         "saint johns ny": "saint johns", "loyola il": "loyola chicago", "loyola md": "loyola maryland",
         "saint marys ca": "saint marys", "hawaii": "hawaii", "san jose state": "san jose state", "appalachian state": "app state",
         "sam houston state": "sam houston", "louisiana lafayette": "louisiana", "louisiana monroe": "ul monroe",
         "texas san antonio": "utsa", "texas el paso": "utep", "alabama birmingham": "uab", "florida international": "fiu",
         "middle tennessee state": "middle tennessee", "southern mississippi": "southern miss", "pitt": "pittsburgh", "albany": "ualbany",
         "csu fullerton": "cal state fullerton", "csu northridge": "cal state northridge", "csu bakersfield": "cal state bakersfield"}


def norm(s):
    """A school's name the way fmt.js collegeKey writes it: small letters, no marks or accents, "St." State where it
    ends the name or follows Cal ("Mississippi St.", "Cal St. Fullerton"), Saint anywhere else ("Mount St. Mary's")."""
    s = unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode().lower()
    w = re.sub(r"[^a-z0-9]+", " ", re.sub(r"[.'`]", "", s).replace("&", " and ")).split()
    return " ".join(("state" if i == len(w) - 1 or (i and w[i - 1] == "cal") else "saint") if x == "st" else x for i, x in enumerate(w))


def get(url, raw=False):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        b = r.read()
    return b if raw else json.loads(b)


def logo(t, every):
    f = os.path.join(OUT, t["id"] + ".png")
    if os.path.exists(f) and not every:
        return True
    for var in ("500-dark", "500"):
        try:
            b = get("https://a.espncdn.com/combiner/i?img=/i/teamlogos/ncaa/%s/%s.png&h=48&w=48" % (var, t["id"]), raw=True)
        except Exception:
            continue
        if b[:4] == b"\x89PNG":
            with open(f, "wb") as fh:
                fh.write(b)
            return True
    return False


SOCCER = ("eng.1", "esp.1", "ita.1", "ger.1", "fra.1", "uefa.champions", "usa.1", "mex.1")   # scan.SOCCER_LEAGUES
SOCCER_OUT = os.path.join(ROOT, "logos", "teams", "soccer")
SOCCER_DROP = {"fc", "cf", "afc", "sc", "cd", "club", "de"}   # fmt.js soccerKey drops the same words
# A book's short name for a club -> ESPN's name for it. These go before the short names worked out below.
SOCCER_ALIAS = {"inter": "internazionale", "inter milan": "internazionale", "psg": "paris saint germain", "wolves": "wolverhampton wanderers",
                "spurs": "tottenham hotspur", "man utd": "manchester united", "man united": "manchester united", "man city": "manchester city",
                "atletico": "atletico madrid", "athletic bilbao": "athletic club", "bayern": "bayern munich", "leverkusen": "bayer leverkusen",
                "dortmund": "borussia dortmund", "gladbach": "borussia monchengladbach", "monchengladbach": "borussia monchengladbach",
                "betis": "real betis", "sociedad": "real sociedad", "milan": "ac milan", "roma": "as roma", "napoli": "napoli",
                "nottm forest": "nottingham forest", "sporting": "sporting cp", "sporting lisbon": "sporting cp", "marseille": "marseille",
                "lyon": "lyon", "psv": "psv eindhoven", "ajax": "ajax amsterdam", "benfica": "benfica", "porto": "fc porto",
                "club america": "america", "chivas": "guadalajara", "pumas": "pumas unam", "tigres": "tigres uanl", "lafc": "lafc",
                "la galaxy": "la galaxy", "nycfc": "new york city fc", "ny red bulls": "new york red bulls", "rb leipzig": "rb leipzig",
                "leipzig": "rb leipzig", "frankfurt": "eintracht frankfurt", "stuttgart": "vfb stuttgart", "celta": "celta vigo"}


def soccer_norm(s):
    """A club's name the way fmt.js soccerKey writes it: norm(), less the words every club has (FC, CF ...)."""
    w = [x for x in norm(s).split() if x not in SOCCER_DROP]
    return " ".join(w)


def soccer_logo(t, every):
    f = os.path.join(SOCCER_OUT, t["id"] + ".png")
    if os.path.exists(f) and not every:
        return True
    for var in ("500-dark", "500"):
        try:
            b = get("https://a.espncdn.com/combiner/i?img=/i/teamlogos/soccer/%s/%s.png&h=48&w=48" % (var, t["id"]), raw=True)
        except Exception:
            continue
        if b[:4] == b"\x89PNG":
            with open(f, "wb") as fh:
                fh.write(b)
            return True
    return False


def soccer(every):
    """The clubs of the leagues the soccer boards scan (Max, 12-16: "So big team soccer logos"): each club's logo to
    public/logos/teams/soccer/<ESPN id>.png and public/utils/soccerlogos.js, a club by its name. A name is ESPN's own
    (in full, short, its nickname), then SOCCER_ALIAS, then any first word or words only one club starts with
    ("tottenham", "west ham"; never "manchester" or "real")."""
    teams = {}
    for lg in SOCCER:
        try:
            d = get("https://site.api.espn.com/apis/site/v2/sports/soccer/%s/teams?limit=200" % lg)
        except Exception as e:
            print("soccer %s: not read (%s)" % (lg, e))
            continue
        for x in d["sports"][0]["leagues"][0]["teams"]:
            teams.setdefault(str(x["team"]["id"]), x["team"])
    os.makedirs(SOCCER_OUT, exist_ok=True)
    ts = sorted(teams.values(), key=lambda t: int(t["id"]))
    with ThreadPoolExecutor(8) as ex:
        have = dict(zip((t["id"] for t in ts), ex.map(lambda t: soccer_logo(t, every), ts)))
    ts = [t for t in ts if have[t["id"]]]
    names, full = {}, {}
    for t in ts:
        ks = [soccer_norm(t.get(k)) for k in ("displayName", "shortDisplayName", "name", "location", "nickname")]
        for k in ks:
            if k:
                names.setdefault(k, int(t["id"]))
        full[int(t["id"])] = [k for k in ks if k]
    for book, espn in SOCCER_ALIAS.items():
        if soccer_norm(espn) in names:
            names.setdefault(soccer_norm(book), names[soccer_norm(espn)])
    starts = {}
    for i, ks in full.items():
        for k in ks:
            w = k.split()
            for n in range(1, len(w)):
                starts.setdefault(" ".join(w[:n]), set()).add(i)
    for k, ids in starts.items():
        if len(ids) == 1 and len(k) > 3:
            names.setdefault(k, next(iter(ids)))
    # each club's short name, for a card's title (Max, 12-17: "Can we shorten some of these soccer names?"): ESPN's
    # short name where it is shorter than the full one
    # each club's code, for a slip's legs on a phone (Max, 12-17, the legs set smaller to fit: "That's ugly", then
    # "B", the club codes: "RBL U5.5 corners"): ESPN's abbreviation
    code = {str(t["id"]): str(t["abbreviation"]).upper() for t in ts if t.get("abbreviation")}
    short = {str(t["id"]): t["shortDisplayName"] for t in ts
             if t.get("shortDisplayName") and len(t["shortDisplayName"]) < len(t.get("displayName") or "")}
    js = ("// Soccer clubs' logos (scripts/college_logos_fetch.py writes this; don't hand-edit). A club by its name as\n"
          "// utils/fmt.js soccerKey writes it, to its file in logos/teams/soccer/<id>.png (ESPN's id for the club).\n"
          "window.SOCCER_LOGO = " + json.dumps({"names": dict(sorted(names.items())), "short": short, "code": code}, separators=(",", ":"), ensure_ascii=False) + ";\n")
    p = os.path.join(ROOT, "utils", "soccerlogos.js")
    old = open(p).read() if os.path.exists(p) else ""
    if js != old:
        with open(p, "w") as fh:
            fh.write(js)
    print("soccer: %d clubs, %d logos, %d names" % (len(teams), len(ts), len(names)))


def main():
    every = "--all" in sys.argv
    teams = {}
    for path in LISTS:
        d = get("https://site.api.espn.com/apis/site/v2/sports/%s/teams?limit=1000" % path)
        for x in d["sports"][0]["leagues"][0]["teams"]:
            t = x["team"]
            teams.setdefault(str(t["id"]), t)
    os.makedirs(OUT, exist_ok=True)
    ts = sorted(teams.values(), key=lambda t: int(t["id"]))
    with ThreadPoolExecutor(8) as ex:
        have = dict(zip((t["id"] for t in ts), ex.map(lambda t: logo(t, every), ts)))
    names, codes, dup = {}, {}, set()
    for t in ts:
        if not have[t["id"]]:
            continue
        for k in {norm(t.get("location")), norm(t.get("shortDisplayName")), norm(t.get("nickname"))} - {""}:
            names.setdefault(k, int(t["id"]))
        a = str(t.get("abbreviation") or "").upper()
        if a in codes and codes[a] != int(t["id"]):
            dup.add(a)   # two schools on one code: a code is never guessed
        elif a:
            codes[a] = int(t["id"])
    for a in dup:
        codes.pop(a, None)
    for book, espn in ALIAS.items():
        if norm(espn) in names:
            names.setdefault(norm(book), names[norm(espn)])
    js = ("// College teams' logos (scripts/college_logos_fetch.py writes this; don't hand-edit). A school by its name as\n"
          "// utils/fmt.js collegeKey writes it, and by its short code where one school has it, to its file in\n"
          "// logos/teams/ncaa/<id>.png (ESPN's id for the school, the same in basketball and football).\n"
          "window.COLLEGE_LOGO = " + json.dumps({"names": dict(sorted(names.items())), "codes": dict(sorted(codes.items()))},
                                               separators=(",", ":")) + ";\n")
    p = os.path.join(ROOT, "utils", "collegelogos.js")
    old = open(p).read() if os.path.exists(p) else ""
    if js != old:
        with open(p, "w") as fh:
            fh.write(js)
    missing = [t.get("location") for t in ts if not have[t["id"]]]
    print("%d schools, %d logos, %d names, %d codes (%d codes shared, left out); no logo: %s"
          % (len(ts), sum(have.values()), len(names), len(codes), len(dup), ", ".join(missing) or "none"))
    soccer(every)


if __name__ == "__main__":
    main()
