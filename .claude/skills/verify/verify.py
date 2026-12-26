#!/usr/bin/env python3
"""Is the live app all right? Reads only (see SKILL.md beside this).

  python3 .claude/skills/verify/verify.py [--morning] [--app URL]

The app's read key goes in the x-paper-key header where PAPER_READ_KEY is set; a cloud session's proxy adds it itself.
"""
import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

APP = "https://big4bot.up.railway.app"
SPORTS = ["nba", "nhl", "nfl", "cbb", "cfb"]
OLD_LEG_S = 300      # half a sport's legs older than this: the minute refresh is not keeping up
OLD_PASS_H = 3       # a book on Auto-scan with no pass finished in this long
Z_LOOK = 2.5
N = {"ok": 0, "LOOK": 0, "BAD": 0}


def say(how, text):
    N[how] += 1
    print(f"{how:4} {text}", flush=True)


def get(app, path, secs=40):
    h = {"User-Agent": "verify"}
    if os.environ.get("PAPER_READ_KEY"):
        h["x-paper-key"] = os.environ["PAPER_READ_KEY"]
    with urllib.request.urlopen(urllib.request.Request(app + path, headers=h), timeout=secs) as r:
        return r.read().decode("utf-8")


def read(app, path, what):
    try:
        return json.loads(get(app, path))
    except urllib.error.HTTPError as e:
        say("LOOK" if e.code == 403 else "BAD", f"{what}: {path} answered {e.code}" + (" (no read key here)" if e.code == 403 else ""))
    except Exception as e:
        say("BAD", f"{what}: {path} not read ({type(e).__name__}: {e})")
    return None


def secs(t):
    t = float(t)
    return t / 1000 if t > 1e11 else t      # the app writes some times in seconds, some in ms


def passes(app):
    """Each book's last finished pass and its boards' errors (server.js /api/nba/health)."""
    d = read(app, "/api/nba/health", "each book's last pass")
    if not d:
        return
    now = secs(d["now"])
    print(f"     the server has been up {d['up'] / 3600:.1f} hours")
    for b in d.get("books") or []:
        name, boards = b["book"].capitalize(), b.get("boards") or []
        last = max([secs(x["finished"]) for x in boards if x.get("finished")] or [0])
        if not b.get("on"):
            print(f"     {name}: Auto-scan is off for it" + (f", last pass {(now - last) / 3600:.1f} hours ago" if last else ""))
        else:
            h = (now - last) / 3600
            why = "".join(f"; {k}: {json.dumps(b[k])[:160]}" for k in ("held", "paused") if b.get(k))
            say("ok" if last and h <= OLD_PASS_H else "LOOK", f"{name}: " + (f"last pass finished {h * 60:.0f} minutes ago" if last else "no pass finished yet") + why)
        errs = [f"{x['league']}: {str(x['error'])[:160]}" for x in boards if x.get("error") and x.get("picked")]
        if errs:
            say("LOOK", f"{name}: {len(errs)} board(s) with an error on the last pass: " + "; ".join(errs[:4]))


def live(app):
    feeds, refresh, any_legs = None, None, 0
    for sp in SPORTS:
        d = read(app, f"/api/nba/live-fv?sport={sp}", f"{sp.upper()} live fair values")
        if not d or d.get("sport") != sp:
            continue
        now, legs = secs(d["now"]), d.get("legs") or []
        feeds, refresh = d.get("feeds") or {}, d.get("refresh") or {}
        # (a game under way is not priced again: only legs still to start)
        up = [L for L in legs if (L.get("starts") or 0) / 1000 > now]
        any_legs += len(up)
        if not up:
            print(f"     {sp.upper()}: no leg on a game still to start")
            continue
        ages = sorted(now - secs(L["read"]) for L in up if L.get("read"))
        none = sum(1 for L in up if L.get("p") is None)
        mid = ages[len(ages) // 2] if ages else None
        text = f"{sp.upper()}: {len(up)} legs to come, half read within {mid:.0f} s, {none} with no fair value" if ages else f"{sp.upper()}: {len(up)} legs, none read"
        say("BAD" if mid is None else "LOOK" if mid > OLD_LEG_S or none > len(up) / 5 else "ok", text)
    if feeds is None:
        return
    for b in ("novig", "kalshi", "polymarket", "prophetx"):
        f = feeds.get(b) or {}
        n = f.get("live", f.get("n"))
        say("ok" if f.get("state") == "live" else "BAD" if f.get("on") else "LOOK",
            f"{b} feed: {f.get('state') or 'off'}, {n if n is not None else '?'} markets" + (f" ({f['why']})" if f.get("why") else ""))
    r = refresh.get("last") or {}
    if refresh.get("on") and any_legs:
        ago = time.time() - secs(refresh["at"]) if refresh.get("at") else None
        bad = ago is None or ago > OLD_LEG_S or r.get("code") not in (0, None) or r.get("timed_out")
        say("LOOK" if bad or r.get("errors") else "ok", f"the minute refresh: last {'never' if ago is None else f'{ago:.0f} s ago'}, "
            f"{r.get('priced')} of {r.get('legs')} legs priced in {r.get('seconds')} s" + (f"; errors {str(r['errors'])[:200]}" if r.get("errors") else ""))


def morning(app):
    for days in (3, 14):
        d = read(app, f"/api/calibration?days={days}", "the model against results")
        if not d:
            continue
        a = d.get("all") or {}
        if not a.get("n"):
            say("LOOK", f"the model, {days} days: no graded slip")
            continue
        rows = [("all", a)] + [(x["k"].upper(), x) for x in d.get("byLg") or []]
        for k, x in rows:
            off = abs(x.get("z") or 0) > Z_LOOK
            if k == "all" or off:
                say("LOOK" if off else "ok", f"the model, {days} days, {k}: said {100 * x['pred']:.1f}%, hit {100 * x['real']:.1f}% "
                    f"({x['n']:,} slips, {x['games']} games, z {x['z']})")
        # The plays by themselves (12-26): nearly every slip above is one nobody would bet.
        p = (d.get("plays") or {}).get("first")
        if p is None:
            print(f"     the plays, {days} days: this server does not give them yet")
        elif not p.get("n"):
            print(f"     the plays, {days} days: no slip showed +3% EV")
        else:
            off = max(abs(p.get("gz") or 0), abs(p.get("z") or 0)) > Z_LOOK
            pm = "" if p.get("pm") is None else f" +- {100 * p['pm']:.1f}"
            say("LOOK" if off else "ok", f"the plays, {days} days: showed {100 * p['ev']:+.1f}%, returned {100 * p['roi']:+.1f}%{pm} "
                f"({p['n']:,} at +3% when first shown, {p['games']} games, " + ("too few games to say)" if p.get("gz") is None else "past noise)" if off else "within noise)"))
    try:      # the repository is public: no key
        u = "https://api.github.com/repos/Fanaticz/mlbsgp/actions/workflows/refresh-data.yml/runs?per_page=1"
        h = {"User-Agent": "verify", "Accept": "application/vnd.github+json"}
        with urllib.request.urlopen(urllib.request.Request(u, headers=h), timeout=20) as r:
            run = json.load(r)["workflow_runs"][0]
        h = (time.time() - time.mktime(time.strptime(run["run_started_at"], "%Y-%m-%dT%H:%M:%SZ")) + time.timezone) / 3600
        good = run["conclusion"] == "success" and h < 26
        say("ok" if good or run["status"] != "completed" else "LOOK", f"the daily data job: {run['conclusion'] or run['status']}, {h:.0f} hours ago ({run['html_url']})")
    except Exception as e:
        say("LOOK", f"the daily data job: not read ({type(e).__name__}); look with gh api repos/fanaticz/mlbsgp/actions/workflows/refresh-data.yml/runs")


def main():
    ap = argparse.ArgumentParser(description="Reads the live app and says whether it is all right.")
    ap.add_argument("--app", default=APP)
    ap.add_argument("--morning", action="store_true", help="also the model against results and the daily data job")
    a = ap.parse_args()
    app = a.app.rstrip("/")
    try:
        t = time.time()
        up = get(app, "/healthz").strip() == "ok"
        say("ok" if up else "BAD", f"the server answers ({time.time() - t:.1f} s)")
        v = re.search(r'data-v="(\w+)"', get(app, "/"))
        say("ok" if v and v.group(1) == json.loads(get(app, "/api/app-version")).get("v") else "BAD", "the tab bar page and its version agree")
    except Exception as e:
        say("BAD", f"the server does not answer ({type(e).__name__}: {e})")
        print("NOT OK: the app is down")
        return 1
    live(app)
    passes(app)
    if a.morning:
        morning(app)
    print(f"{'NOT OK' if N['BAD'] else 'OK, WITH THINGS TO LOOK AT' if N['LOOK'] else 'ALL OK'}: {N['ok']} ok, {N['LOOK']} to look at, {N['BAD']} bad")
    return 1 if N["BAD"] else 0


if __name__ == "__main__":
    sys.exit(main())
