#!/usr/bin/env python3
"""Polymarket's markets as its public gateway lists them, saved for reading (Max, 12-9: "Can we make a script where
the app saves all [markets] down and puts it in a place you can see it"). Claude's own sessions can't reach
Polymarket's API, so this runs in GitHub Actions (.github/workflows/poly-markets.yml) and the files go up as the run's
artifact ("poly-markets"), not into the repo: nothing is committed and Railway does not redeploy.

  python3 scripts/poly_market_dump.py --out poly_markets            # every league below
  python3 scripts/poly_market_dump.py --out poly_markets cbb nba    # some

No key: the same public reads scan_polymarket.events makes (/v2/leagues/<league>/events, /v1/events/slug/<slug>).
Writes <out>/<league>.json.gz (every game not yet started, each with all its markets as listed) and
<out>/summary.json (by league: games read, and each sportsMarketType with its count and one market of it in full).
"""
import argparse
import concurrent.futures
import gzip
import json
import os
import time
import urllib.request

GATEWAY = os.environ.get("POLYMARKET_GATEWAY", "https://gateway.polymarket.us")
LEAGUES = ("cbb", "nba", "nfl", "nhl", "cfb")


def get(path, query=None):
    url = GATEWAY + path + ("?" + "&".join(f"{k}={v}" for k, v in query.items()) if query else "")
    req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "mlbsgp-market-dump"})
    for i in range(4):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
        except Exception as e:  # noqa: BLE001  a few tries, then none
            err = e
            time.sleep(1 + 2 * i)
    print(f"  {path}: {err}")
    return None


def league(lg):
    d = get(f"/v2/leagues/{lg}/events", {"limit": 250}) or {}
    slugs = [e["slug"] for e in d.get("events") or [] if e.get("slug") and not e.get("closed")]

    def one(slug):
        time.sleep(0.1)   # well under the 25 a second Polymarket allows an address
        e = get(f"/v1/events/slug/{slug}")
        return e.get("event", e) if isinstance(e, dict) else None
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        return [e for e in pool.map(one, slugs) if e]


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--out", default="poly_markets")
    ap.add_argument("leagues", nargs="*", default=list(LEAGUES))
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    summary = {"read_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "leagues": {}}
    for lg in a.leagues:
        evs = league(lg)
        with gzip.open(os.path.join(a.out, f"{lg}.json.gz"), "wt") as f:
            json.dump(evs, f)
        types = {}
        for e in evs:
            for m in e.get("markets") or []:
                t = types.setdefault(m.get("sportsMarketType") or "?", {"count": 0, "example": m})
                t["count"] += 1
        summary["leagues"][lg] = {"games": len(evs), "types": dict(sorted(types.items()))}
        print(f"{lg}: {len(evs)} games, {sum(t['count'] for t in types.values())} markets, {len(types)} market types")
    with open(os.path.join(a.out, "summary.json"), "w") as f:
        json.dump(summary, f, indent=1)


if __name__ == "__main__":
    main()
