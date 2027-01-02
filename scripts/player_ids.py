#!/usr/bin/env python3
"""ESPN's id of every player in the daily files, for his picture on Whale Watcher's slips (betGames.js).

Reads public/data/{nba,nfl,nhl}_correlations.json and writes public/data/player_ids.json: {"nba": {"paul george": "4251"}, ...}, the name as
betGames.js word() writes it. Two players of one name in a league: neither, never the wrong face. No network. Run after the fetchers
(.github/workflows/refresh-data.yml).
"""
import json, os, re, sys, unicodedata

D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "data")
DROP = {"fc", "cf", "afc", "sc", "cd", "club", "de"}


def word(s):
    s = re.sub(r"[̀-ͯ]", "", unicodedata.normalize("NFKD", s)).lower().replace("&", " and ")
    w = [x for x in re.sub(r"[^a-z0-9]+", " ", s).split() if x not in DROP]
    return " ".join("state" if x == "st" and i else x for i, x in enumerate(w))


def main():
    out = {}
    for lg in ("nba", "nfl", "nhl"):
        with open(os.path.join(D, lg + "_correlations.json"), encoding="utf-8") as f:
            P = json.load(f)["players"]
        ids = {}
        for p in P if isinstance(P, list) else P.values():
            if str(p.get("athlete_id") or "").isdigit() and p.get("name"):   # (one seeded from MoneyPuck has its own id, "mp84...": no picture)
                ids.setdefault(word(p["name"]), set()).add(str(p["athlete_id"]))
        out[lg] = {k: next(iter(v)) for k, v in sorted(ids.items()) if len(v) == 1}
        if len(out[lg]) < 100:
            sys.exit(f"player_ids: only {len(out[lg])} {lg} players: the old file stands")
    path = os.path.join(D, "player_ids.json")
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
    os.replace(path + ".tmp", path)
    print("player_ids:", {k: len(v) for k, v in out.items()})


if __name__ == "__main__":
    main()
