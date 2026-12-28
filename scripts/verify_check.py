#!/usr/bin/env python3
"""What the verify skill says of made-up answers (.claude/skills/verify/verify.py plays_line, guards, job_line). No network."""
import calendar
import contextlib
import io
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".claude", "skills", "verify"))
import verify as V  # noqa: E402

BAD = []


def ok(good, what):
    print(("ok   " if good else "FAIL ") + what)
    if not good:
        BAD.append(what)


P = dict(n=12990, games=479, z=-1.3)
how, t = V.plays_line(dict(P, ev=.069, roi=-.002, pm=.062, gz=-2.24), 14)      # 12-28's own
ok(how == "LOOK" and "within noise" not in t and "not a reason to change a price" in t, "+6.9% shown, -0.2% +- 6.2 returned: LOOK")
ok(V.plays_line(dict(P, ev=.069, roi=.028, pm=.063, gz=-1.26), 60)[0] == "ok", "+6.9% shown, +2.8% +- 6.3: ok")
ok(V.plays_line(dict(P, ev=.07, roi=.25, pm=.1, gz=3.5), 14)[0] == "LOOK", "far more than shown is a LOOK too")
ok("too few games" in V.plays_line(dict(P, ev=.07, roi=-1, pm=None, gz=None, z=None), 3)[1], "under five games: too few to say")


def said(guard, month=12):
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        V.guards({"now": 1798480000000, "guard": guard}, month)
    return out.getvalue()


MIN = 60000
good = {"feeds": {b: {"quiet": 2} for b in ("novig", "kalshi", "polymarket", "prophetx")}, "saveFail": None, "commit": "63b02d7abc", "apart": 3,
        "injuries": {lg: {"at": 1798480000000 - 5 * MIN, "ok": True, "n": 90, "err": None} for lg in ("nfl", "nba", "nhl")}}
g = said(good)
ok("LOOK" not in g and "BAD" not in g and "63b02d7" in g, "all well: nothing to look at")
ok("does not give them yet" in said(None), "a server with no guard: a plain line")
ok("LOOK novig feed" in said(dict(good, feeds={"novig": {"quiet": 900}})), "a feed silent for 15 minutes: LOOK")
ok("LOOK" not in said(dict(good, feeds={"novig": {"quiet": None}, "kalshi": None})), "a silence not known is not a fault")
inj = lambda **k: dict(good, injuries={"nfl": dict(good["injuries"]["nfl"], **k)})   # noqa: E731
ok("BAD  NFL" in said(inj(at=None, n=0, ok=False, err="ESPN answered 500")), "an injury list never read, in season: BAD")
ok("BAD" not in said(inj(at=None, n=0, ok=False), 7), "the same in July: nothing")
ok("LOOK NFL" in said(inj(at=1798480000000 - 60 * MIN)), "an injury list an hour old: LOOK")
ok("LOOK NFL" in said(inj(n=0)), "an empty injury list in season: LOOK")
ok("BAD  a state file" in said(dict(good, saveFail={"file": "ledger.json", "why": "ENOSPC", "at": 1798480000000})), "a save that failed: BAD")
ok("LOOK 20 legs" in said(dict(good, apart=20)), "many legs with one book apart: LOOK")

R = dict(status="completed", conclusion="success", event="schedule", run_started_at="2026-12-27T17:12:54Z", updated_at="2026-12-27T17:42:52Z", html_url="u")
now = calendar.timegm((2026, 12, 27, 20, 0, 0))
ok(V.job_line(R, now)[0] == "LOOK" and "17:42" in V.job_line(R, now)[1], "a scheduled data job done at 17:42 UTC: LOOK")
E = dict(R, run_started_at="2026-12-27T12:10:00Z", updated_at="2026-12-27T12:40:00Z")
ok(V.job_line(E, now)[0] == "ok" and "8 hours" in V.job_line(E, now)[1], "done at 12:40 UTC: ok, and its age is right")
ok(V.job_line(dict(E, conclusion="failure"), now)[0] == "LOOK", "a failed one: LOOK")
ok(V.job_line(dict(R, event="workflow_dispatch"), now)[0] == "ok", "run by hand in the afternoon: ok")
print("PASS" if not BAD else f"FAIL: {len(BAD)}")
sys.exit(1 if BAD else 0)
