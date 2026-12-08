#!/usr/bin/env python3
"""ProphetX's game lines read with the key (scan_prophetx.partner_markets, _from_partner, pub_games), 12-8.

No network, no key. scripts/fixtures/px_partner/public.json is prophetx.co's public data on one game a league (college
basketball, NFL, NHL; read 12-8, trimmed to the markets the readers use). Each market is written again in the Trading
API's shape (docs.prophetx.co, "Market Data Integration": v4 selections grouped a side, {outcome_id, name, price,
strike, strike_id, quantity}), in several forms, and every reader (px_nfl_games on the college, NFL and NHL game
lines; px_nfl_props; px_nhl_props) must give the same rows off it as off the public data. Then pub_games with its calls
stubbed: the key's answer used and no public market read; the public read where the key has nothing; the public read
stopped at its first 403 and paused after it; unread() counting games without lines.

The keyed answer's real shape is not checked here (no key in this check): px_list logs its field names once.
"""
import copy
import json
import os
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
os.environ.pop("PROPHETX_ACCESS_KEY", None)
os.environ.pop("PROPHETX_SECRET_KEY", None)
import scan_prophetx as X  # noqa: E402

FAIL = []


def ok(c, what):
    print(("ok   " if c else "FAIL ") + what)
    if not c:
        FAIL.append(what)


START = int(time.time() * 1000 + 3600e3)   # every game an hour off (one start, so two reads compare)
PUB = json.load(open(os.path.join(ROOT, "scripts", "fixtures", "px_partner", "public.json")))


def game_row(t):
    e = PUB[t]["event"]
    starts = START
    teams = {c["id"]: c.get("abbreviation") or "" for c in e.get("competitors") or []}
    names = {c.get("name") or "": c.get("abbreviation") or "" for c in e.get("competitors") or []}
    return [starts, e["id"], teams, names, None]


def side(sel, strike, cid=True, line=True):
    """A public side (a list of offers) in the Trading API's v4 shape."""
    out = []
    for o in sel:
        x = {"outcome_id": o["id"], "name": o.get("name"), "price": o.get("odds"), "quantity": o.get("stake"),
             "strike": strike, "strike_id": o["lineID"]}
        if cid and o.get("competitorId") is not None:
            x["competitor_id"] = o["competitorId"]
        if line and o.get("line") is not None:
            x["line"] = o["line"]
        out.append(x)
    return out


def partner(m, form):
    """A public market as the Trading API might send it. form: "strikes" (each line under market_strikes with its
    strike), "bare" (no competitor_id, no per-side line: the team off the name, a spread's points off the name)."""
    cid = line = form != "bare"
    p = {"id": m["id"], "name": m["name"], "type": m.get("type"), "sub_type": m["subType"], "status": m.get("status")}
    if m.get("marketLines"):
        strikes = []
        for ml in m["marketLines"]:
            sel = {o["id"]: [] for o in ml.get("outcomes") or []}
            for s in ml.get("selections") or []:
                if s:
                    sel.setdefault(s[0]["id"], []).extend(s)
            ln = next((o.get("line") for o in ml.get("outcomes") or [] if o.get("line") is not None), None)
            strike = abs(ln) if ln is not None else None
            sides = []
            for o in ml.get("outcomes") or []:
                offers = sel.get(o["id"]) or [dict(o, odds=None, stake=0)]
                offers = [dict(x, lineID=o["lineID"], competitorId=o.get("competitorId"), line=o.get("line"), name=o.get("name") or x.get("name")) for x in offers]
                sides.append(side(offers, strike, cid, line))
            strikes.append({"strike": strike, "selections": sides})
        p["market_strikes"] = strikes
    else:
        sel = {o["id"]: [] for o in m.get("outcomes") or []}
        for s in m.get("selections") or []:
            if s:
                sel.setdefault(s[0]["id"], []).extend(s)
        sides = []
        for o in m.get("outcomes") or []:
            offers = sel.get(o["id"]) or [dict(o, odds=None, stake=0)]
            offers = [dict(x, lineID=o["lineID"], competitorId=o.get("competitorId"), line=o.get("line"), name=o.get("name") or x.get("name")) for x in offers]
            sides.append(side(offers, None, cid, line))
        p["selections"] = sides
    return p


def split(m):
    """The shape the key's answer has (px_list's log, 12-8: market fields category_name, id, name, selections, status,
    strike, sub_type, ...): one market a line, its strike on the market, selections a side; a yes / no with a strike."""
    p = partner(m, "strikes")
    if "market_strikes" not in p:
        if m["subType"] in ("to_score_a_touchdown", "player_to_score_a_goal"):
            p["strike"] = 0.5
        return [p]
    return [dict({k: v for k, v in p.items() if k != "market_strikes"}, strike=L["strike"], selections=L["selections"]) for L in p["market_strikes"]]


def comps(g):
    c = {code: t for t, code in g[2].items() if code}
    c.update({n: c.get(code) for n, code in g[3].items() if n})
    return c


def norm(rows):
    """Rows without the ticker's own TICK entry, sorted: what the boards read."""
    return json.loads(json.dumps(rows, sort_keys=True, default=str))


def readers(t, ms):
    g = game_row(t)
    g[4] = ms
    X.TICK.clear()
    a = type("A", (), {"before": None})()
    sub = {"648": X.CFB_SUB, "31": X.NFL_GAME_SUB, "234": X.NFL_GAME_SUB}[t]
    out = {"lines": X.px_nfl_games(a, lambda before: [g], sub)}
    if t == "31":
        X._NFL.clear()
        X._NFL["games"] = [g]
        out["props"] = X.px_nfl_props()
    if t == "234":
        X._NHLD.clear()
        X._NHLD["games"] = [g]
        out["props"] = X.px_nhl_props()
    out["tick"] = {k: {kk: vv for kk, vv in v.items()} for k, v in X.TICK.items()}
    return norm(out)


# 1. every reader the same off the key's shape as off the public data
for t, what in (("648", "college basketball"), ("31", "NFL"), ("234", "NHL")):
    pub = PUB[t]["markets"]
    want = readers(t, copy.deepcopy(pub))
    n_rows = sum(len(rows) for g in want["lines"].values() for rows in g.values() if isinstance(rows, list))
    ok(n_rows > 0, f"{what}: the public data gives game-line rows ({n_rows})")
    if "props" in want:
        ok(len(want["props"]) > 0, f"{what}: the public data gives props ({len(want['props'])} players)")
    for form in ("strikes", "bare"):
        g = game_row(t)
        conv = [X._from_partner(partner(m, form), comps(g)) for m in pub]
        conv = [c for c in conv if c]
        got = readers(t, conv)
        same = got == want
        if not same:
            for k in want:
                if want[k] != got.get(k):
                    print("   differs:", k, json.dumps(want[k])[:300], "|", json.dumps(got.get(k))[:300])
                    break
        ok(same, f"{what}: the key's shape ({form}) reads to the same rows, tickers and quote ids as the public data")
    g = game_row(t)
    conv = [c for m in pub for c in (X._from_partner(q, comps(g)) for q in split(m)) if c]
    got = readers(t, conv)
    ok(got == want, f"{what}: the key's real shape (a market a line, its strike on the market) reads the same")

# 1b. a skater whose markets give no row: no empty stat list (builds.nhl_candidates read a row off each, 12-8)
g = game_row("234")
gm = [m for m in PUB["234"]["markets"] if m["subType"] == "player_to_score_a_goal"][:1]
bad = dict(gm[0], outcomes=[], selections=[])
g[4] = [bad]
X._NHLD.clear()
X._NHLD["games"] = [g]
props = X.px_nhl_props()
ok(all(who["stats"] and all(who["stats"].values()) for who in props.values()), f"a goal market with no outcomes: no skater with an empty stat ({len(props)} skaters)")

# 2. a spread side whose points can't be told is left out, not guessed
m = partner(next(m for m in PUB["648"]["markets"] if m["subType"] == "spread"), "bare")
for s in m["market_strikes"]:
    for sd in s["selections"]:
        for x in sd:
            x["name"] = "Team"
ok(X._from_partner(m, {}) is None, "a spread whose sides don't say whose points: not read (the public read is tried)")
ok(X._from_partner({"id": 1, "name": "x"}, {}) is None, "a market with no sub_type: not read")

# 3. pub_games: the key's answer, the public read, the 403 pause
CALLS = {"pub_markets": 0, "partner": 0}
ev = {"data": [dict(PUB["648"]["event"], status="not_started",
                    scheduled=time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(time.time() + 7200)))]}
second = dict(ev["data"][0], id=ev["data"][0]["id"] + 1)
ev["data"].append(second)
REFUSE = {"on": False}


def fake_pget(path, **q):
    if path.endswith("/events"):
        return ev
    CALLS["pub_markets"] += 1
    if REFUSE["on"]:
        raise SystemExit(f"ProphetX's {path} answered 403.")
    return {"data": {"markets": PUB["648"]["markets"]}}


KEYED = {"on": True}


def fake_get(path, **q):
    CALLS["partner"] += 1
    ids = q["event_ids"].split(",")
    g = game_row("648")
    return {i: {"markets": [partner(m, "strikes") for m in PUB["648"]["markets"]]} for i in ids if KEYED["on"] and i == str(g[1])}


X._pget, X.get = fake_pget, fake_get
os.environ["PROPHETX_ACCESS_KEY"], os.environ["PROPHETX_SECRET_KEY"] = "test", "test"
games = X.pub_games(648, 36 * 3600)
ok(len(games) == 2 and CALLS["partner"] == 1, f"two games, one keyed call for both ({CALLS})")
ok(bool(games[0][4]) and CALLS["pub_markets"] == 1, "the game the key has lines on: no public read; the other: one public read")
ok(X.unread(games) == 0, "unread: none without lines")

CALLS.update(pub_markets=0, partner=0)
KEYED["on"], REFUSE["on"] = False, True
games = X.pub_games(648, 36 * 3600)
ok(CALLS["pub_markets"] == 1, f"the key with nothing, the public read refused: it stops at the first 403 ({CALLS['pub_markets']} asked of 2)")
ok(X.unread(games) == 2, "unread: both games without lines")
CALLS.update(pub_markets=0)
X.pub_games(648, 36 * 3600)
ok(CALLS["pub_markets"] == 0, "within PUB_BACKOFF_S of the 403: no public read at all")
X._PUB["refused_at"] = time.time() - X.PUB_BACKOFF_S - 1
REFUSE["on"] = False
games = X.pub_games(648, 36 * 3600)
ok(CALLS["pub_markets"] == 2 and X.unread(games) == 0, "after the pause: read again")

os.environ.pop("PROPHETX_ACCESS_KEY")
CALLS.update(pub_markets=0, partner=0)
X.pub_games(648, 36 * 3600)
ok(CALLS["partner"] == 0 and CALLS["pub_markets"] == 2, "no key: the public read, as before")

# 4. the keyed reads spaced, a 429 asked again (get)
import importlib  # noqa: E402
X2 = importlib.reload(X)
SLEPT, HTTP = [], []
X2.time.sleep = lambda s: SLEPT.append(round(s, 1))
ANS = []


def fake_http(url, body=None, headers=None, timeout=30):
    HTTP.append(url)
    if url.endswith("/auth/login"):
        return 200, {"data": {"access_token": "t"}}
    return ANS.pop(0) if ANS else (200, {"data": {"ok": 1}})


X2._http = fake_http
os.environ["PROPHETX_ACCESS_KEY"], os.environ["PROPHETX_SECRET_KEY"] = "test", "test"
ANS[:] = [(429, None), (200, {"data": {"ok": 2}})]
got = X2.get("/v4/mm/get_multiple_markets", event_ids="1")
ok(got == {"ok": 2} and 3 in SLEPT, f"a 429 is asked again after 3 s and its answer used ({SLEPT})")
SLEPT.clear()
ANS[:] = [(429, None), (429, None), (429, None)]
try:
    X2.get("/v4/mm/get_multiple_markets", event_ids="1")
    ok(False, "three 429s: an error")
except SystemExit as e:
    ok("429" in str(e) and 3 in SLEPT and 8 in SLEPT, f"three 429s: asked three times (waits {SLEPT}), then the error")
SLEPT.clear()
X2._SESSION["last"] = X2.time.time()
X2.get("/x")
ok(any(0 < s <= X2.KEY_GAP_S for s in SLEPT), f"two keyed reads in a row: the second waits for KEY_GAP_S ({SLEPT})")

print("ALL PX PARTNER CHECKS PASS" if not FAIL else f"{len(FAIL)} PX PARTNER CHECK(S) FAILED")
sys.exit(1 if FAIL else 0)
