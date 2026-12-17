"""College team logos for the cards (Max, 12-16, after the NBA, NFL and NHL logos: "Now do college").

Reads ESPN's list of Division I schools (men's college basketball: football's FBS and FCS schools are all on it), saves each school's logo once (48 px, the
one drawn for a dark page where ESPN has it) to public/logos/teams/ncaa/<ESPN id>.png, and writes
public/utils/collegelogos.js: the school by its name, and by its short code, to that id. The pages find a row's team
by the name Novig gives it (the row's team_names), then by its code (public/utils/fmt.js collegeLogo).

Run by hand when a school is missing: python3 scripts/college_logos_fetch.py   (needs the network; not in the daily job)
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


if __name__ == "__main__":
    main()
