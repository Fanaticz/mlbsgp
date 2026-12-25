#!/usr/bin/env python3
"""The split of one group pass between the pooled keys (scan_kalshi.shard_take; docs/kalshi_group_plan.md):
N processes, each with the slate it read itself, agree on who asks which game. Every game is asked by exactly
one, a game's slips on every board stay together, the shares are near even by slips, and a part whose partners
never write their lists still takes a share (sha1 of the game) rather than all of it or none. With each key's speed
noted (shard_speed_note, 12-6), a faster key takes the biggest games; new games go to the keys in turn (12-25).
No network, no key. Expected final line: "ALL SHARD CHECKS PASS"
"""
import argparse, multiprocessing as mp, os, sys, tempfile

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".claude", "skills", "nba-sgp-fv"))


def slate(miss=None):
    """Twelve games with 1 to 12 slips each, on two boards. miss: a game this part didn't list."""
    cands = []
    for g in range(12):
        if g == miss:
            continue
        for s in range(g + 1):
            cands.append({"starts": 1_800_000_000_000 + g * 1000, "event": f"KXNBAPTS-26DEC04G{g:02d}", "player": f"p{g}-{s}", "board": "a" if s % 2 else "b"})
    return cands


def part(i, n, token, d, miss, wait, q):
    os.environ["NBA_DATA_DIR"] = d
    import scan_kalshi as K
    K.SHARD_WAIT_S = wait
    K.ACCOUNT = f"acct{i:02d}"   # each part on its own key (its own speed note)
    ap = argparse.ArgumentParser()
    K.shard_args(ap)
    a = ap.parse_args(["--shard", f"{i}/{n}", "--shard-id", token])
    cands = slate(miss)
    boards = [(b, [c for c in cands if c["board"] == b]) for b in ("a", "b")]
    keep, bds = K.shard_take(a, cands, boards)
    q.put((i, sorted({K.shard_game(c) for c in keep}), len(keep), sum(len(cs) for _, cs in bds), K.SHARD["n"]))


def slate_part(i, n, token, d, mode, q):
    os.environ["NBA_DATA_DIR"] = d
    import time as T
    import scan_kalshi as K
    ap = argparse.ArgumentParser()
    K.shard_args(ap)
    a = ap.parse_args(["--shard", f"{i}/{n}", "--shard-id", token])
    a.dry = False
    did = []

    def build():
        did.append(1)
        T.sleep(1.0)
        if mode == "exit":
            raise SystemExit("Nothing listed yet")
        if mode == "fail" and i == 1:
            raise RuntimeError("part 1 broke")
        K.SEEN["kalshi"] = 7
        c = slate()
        for x in c:
            x["key"] = ("tuple", x["player"])
        return c, {"generated_at": "2026-12-06"}, [(None, c)]
    seen = {} if i == 1 else K.SEEN
    try:
        c, _, _ = K.shard_slate(a, build, (K.SEEN,))
        q.put((i, ("built" if did else "read", [(type(x["key"]).__name__, x["key"]) for x in c], dict(K.SEEN))))
    except SystemExit as e:
        q.put((i, ("exit", e.code)))
    except RuntimeError:
        q.put((i, ("failed",)))


def full_part(i, n, token, d, full, shared, q, env=None):
    """A part of a pass where the keys in `full` have made their week's new combos (room 0, 12-17). The slate is part
    1's (shared): every even slip of a game is marked known. shared False: as a part that built its own slate."""
    os.environ["NBA_DATA_DIR"] = d
    os.environ.update(env or {})
    import scan_kalshi as K
    K.ACCOUNT = f"acct{i:02d}"
    ap = argparse.ArgumentParser()
    K.shard_args(ap)
    a = ap.parse_args(["--shard", f"{i}/{n}", "--shard-id", token])
    a.new_max = 0 if i in full else 300
    a.league = os.environ.get("SHARD_CHECK_LEAGUE", "nba")
    K.SLATE["shared"] = shared
    cands = slate()
    for c in cands:
        c["id"] = c["player"].split("-")[0] + ("a" if int(c["player"].split("-")[1]) < 3 else "b")   # two players a game
        c[K.KNOWN] = int(c["player"].split("-")[1]) % 2 == 0
    keep, bds = K.shard_take(a, cands, [(None, cands)])
    q.put((i, [(c["player"], bool(c[K.KNOWN])) for c in keep], sum(len(cs) for _, cs in bds)))


def _iso(t):
    import datetime
    return datetime.datetime.fromtimestamp(t, datetime.timezone.utc).isoformat()


def listed_part(i, n, token, d, games, league, reshare, q):
    os.environ["NBA_DATA_DIR"] = d
    import scan_kalshi as K
    K.ACCOUNT, K.KALSHI_RESHARE = f"acct{i:02d}", reshare
    ap = argparse.ArgumentParser()
    K.shard_args(ap)
    a = ap.parse_args(["--shard", f"{i}/{n}", "--shard-id", token])
    a.league, a.new_max = league, 300
    cands = [{"starts": (1_798_000_000 + (int(g[:2]) - 22) * 86400) * 1000, "event": f"KXNBAPTS-26DEC{g}", "player": f"{g}-{s}"} for g, k in games.items() for s in range(k)]
    keep, _ = K.shard_take(a, cands, [(None, cands)])
    q.put((i, sorted({c["event"][-8:] for c in keep})))


def listed_pass(n, d, games, league="nbaall", reshare=""):
    """One pass on the data directory d with these games ({day and teams: slips}): {game: the part that asked it}."""
    q, ps, token = mp.Queue(), [], os.urandom(6).hex()
    for i in range(1, n + 1):
        p = mp.Process(target=listed_part, args=(i, n, token, d, games, league, reshare, q))
        p.start(); ps.append(p)
    out = [q.get(timeout=60) for _ in ps]
    for p in ps:
        p.join()
    return {g: i for i, gs in out for g in gs}


def run_full(n, full, shared=True, speeds=None, lock=None, env=None):
    # lock: {game code: part}, each game held by that part's key from an earlier pass (kalshi_game_key.json)
    d = tempfile.mkdtemp(prefix="kfull-")
    import json, time
    for i, rate in (speeds or {}).items():
        with open(os.path.join(d, f"kalshi_speed.acct{i:02d}.json"), "w") as h:
            json.dump({"rate": rate, "at": time.time()}, h)
    if lock:
        with open(os.path.join(d, "kalshi_game_key.json"), "w") as h:
            json.dump({g: [f"acct{k:02d}", time.time()] for g, k in lock.items()}, h)
    q, ps, token = mp.Queue(), [], os.urandom(6).hex()
    for i in range(1, n + 1):
        p = mp.Process(target=full_part, args=(i, n, token, d, full, shared, q, env))
        p.start(); ps.append(p)
    out = [q.get(timeout=60) for _ in ps]
    for p in ps:
        p.join()
    return {i: (keep, kb) for i, keep, kb in out}


LOCK_DIR = {}


def run(n, miss_of=None, only=None, wait=20, speeds=None, keep=None):
    # keep: a name (the same data directory on every run of that name, so the games' keys are remembered) or a directory
    d = keep if keep and os.path.isdir(keep) else LOCK_DIR.setdefault(keep, tempfile.mkdtemp(prefix="kshard-")) if keep else tempfile.mkdtemp(prefix="kshard-")
    import json, time
    for i, rate in (speeds or {}).items():   # each key's note, as its last passes left it
        with open(os.path.join(d, f"kalshi_speed.acct{i:02d}.json"), "w") as h:
            json.dump({"rate": rate, "at": time.time()}, h)
    q, ps = mp.Queue(), []
    token = os.urandom(6).hex()
    for i in range(1, n + 1):
        if only and i not in only:
            continue
        p = mp.Process(target=part, args=(i, n, token, d, (miss_of or {}).get(i), wait, q))
        p.start(); ps.append(p)
    out = [q.get(timeout=60) for _ in ps]
    for p in ps:
        p.join()
    return {i: (games, k, kb, sn) for i, games, k, kb, sn in out}


def biggest():
    return max(slate(), key=lambda c: int(c["event"][-2:]))


fails = 0


def ok(c, what):
    global fails
    print(("ok   " if c else "FAIL ") + what)
    fails += 0 if c else 1


if __name__ == "__main__":
    import scan_kalshi as K
    every = {K.shard_game(c) for c in slate()}

    r = run(3)
    games = [g for v in r.values() for g in v[0]]
    ok(sorted(games) == sorted(every) and len(games) == len(set(games)), "3 parts: every game asked once, by one part")
    ok(all(v[1] == v[2] for v in r.values()), "a part's boards hold the same slips as its list")
    ok(all(v[3] == 3 for v in r.values()), "the Novig pace is shared: SHARD n = 3")
    loads = sorted(v[1] for v in r.values())
    ok(loads[-1] - loads[0] <= 12, f"near even by slips: {loads} of 78")

    # a game only one part saw (it was listed late for the others): still asked once
    r = run(3, miss_of={1: 11, 2: 11})
    games = [g for v in r.values() for g in v[0]]
    ok(sorted(set(games)) == sorted(every) and len(games) == len(set(games)), "a game one part alone listed: asked once, by one part")

    # partners that never write their lists: a share by sha1, not the whole slate
    r = run(3, only={2}, wait=1)
    ok(0 < len(r[2][0]) < len(every), f"no partners: this part takes a share ({len(r[2][0])} of {len(every)} games)")

    # speeds noted: 12-5's keys, one 2.5x the others' speed (a slip a second against one every 2.5)
    r = run(3, speeds={1: 0.4, 2: 0.4, 3: 1.0})
    games = [g for v in r.values() for g in v[0]]
    ok(sorted(games) == sorted(every) and len(games) == len(set(games)), "speeds noted: every game still asked once")
    big = K.shard_game(biggest())
    ok(big in r[3][0], "the biggest game goes to the fastest key (part 3), not part 1")
    # since 12-25 the keys take games in turn (Max: "Share by games. Just a rolling share by sport"); the speed breaks a tie
    ok([len(r[i][0]) for i in (1, 2, 3)] == [4, 4, 4], "four games each, whatever the speeds")
    ok(r[3][1] > max(r[1][1], r[2][1]), f"the fast key takes the bigger games: {[r[i][1] for i in (1, 2, 3)]} slips")

    # the lock (Max, 12-12: "lock that scan to that key"): the same keys the next pass, each game on the key it was on
    r1 = run(3, speeds={1: 0.4, 2: 0.4, 3: 1.0}, keep="lock")
    r2 = run(3, speeds={1: 1.0, 2: 0.4, 3: 0.4}, keep="lock")   # the speeds turned round: the games still stay
    ok(all(r1[i][0] == r2[i][0] for i in (1, 2, 3)), "a second pass: every game on the key that asked it before, whatever the speeds")
    games = [g for v in r2.values() for g in v[0]]
    ok(sorted(games) == sorted(every) and len(games) == len(set(games)), "locked: every game still asked once")
    # a key gone from the pool: its games are shared out, the others' stay
    r3 = run(2, keep="lock")
    games = [g for v in r3.values() for g in v[0]]
    ok(sorted(games) == sorted(every) and len(games) == len(set(games)), "one key fewer: every game asked once")
    ok(set(r1[1][0]) <= set(r3[1][0]) and set(r1[2][0]) <= set(r3[2][0]), "and the two keys left keep their own games")
    # no note yet: a game goes to the key that made its combos
    import json as _j, time as _t
    d0 = tempfile.mkdtemp(prefix="kseed-")
    g0 = K.shard_game(biggest()).split("|", 1)[1]
    with open(os.path.join(d0, "kalshi_combos.json"), "w") as h:
        _j.dump({f"KXNBAPTS-{g0}-A:yes|KXNBAREB-{g0}-B:yes": ["T1", _t.time(), "acct01"], f"KXNBAPTS-{g0}-C:yes|KXNBAAST-{g0}-B:no": ["T2", _t.time(), "acct01"],
                 f"KXNBAPTS-{g0}-D:yes|KXNBAAST-{g0}-B:no": ["T3", _t.time(), "acct02"]}, h)
    r = run(3, speeds={1: 0.4, 2: 0.4, 3: 1.0}, keep=d0)
    ok(K.shard_game(biggest()) in r[1][0], "no note: the biggest game goes to the key that made most of its combos (part 1), not the fastest")

    # one key noted, the others not: they count as it, so the split is even
    r = run(3, speeds={2: 0.7})
    loads = sorted(v[1] for v in r.values())
    ok(loads[-1] - loads[0] <= 12, f"one note only: still near even {loads}")

    # the note itself: too few slips is not noted; a note is averaged with the one before; an old one is not used
    import json, time
    d = tempfile.mkdtemp(prefix="kspeed-")
    os.environ["NBA_DATA_DIR"] = d
    K.ACCOUNT = "acct09"
    K.shard_speed_note(10, 5)
    ok(K.shard_speed() is None, "a pass of 10 slips: not noted")
    K.shard_speed_note(100, 100)
    ok(abs(K.shard_speed() - 1.0) < 1e-9, "100 slips in 100 s: 1 a second")
    K.shard_speed_note(100, 250)
    ok(abs(K.shard_speed() - 0.7) < 1e-9, f"then 100 in 250 s: averaged to 0.7 ({K.shard_speed()})")
    ok(os.path.exists(os.path.join(d, "kalshi_speed.acct09.json")), "one file a key and book")
    with open(os.path.join(d, "kalshi_speed.acct09.json"), "w") as h:
        json.dump({"rate": 2.0, "at": time.time() - 4 * 86400}, h)
    ok(K.shard_speed() is None, "a note 4 days old: not used")
    K.ACCOUNT = ""
    K.shard_speed_note(50, 50)
    ok(os.path.exists(os.path.join(d, "kalshi_speed.json")), "the owner's key: kalshi_speed.json")

    # one part, or no --shard: everything, unsplit
    import argparse as A
    ap = A.ArgumentParser(); K.shard_args(ap)
    c = slate(); keep, _ = K.shard_take(ap.parse_args([]), c, [(None, c)])
    ok(len(keep) == len(c), "no --shard: every slip")
    keep, _ = K.shard_take(ap.parse_args(["--shard", "1/1", "--shard-id", "abcdef"]), c, [(None, c)])
    ok(len(keep) == len(c), "--shard 1/1: every slip")

    # keys out of new combos for the week (12-17: the Kalshi NFL pass ran on the two keys Kalshi charges 50 and 100
    # tokens an RFQ, while the keys at 10 and 20 were left out for having made their 5,000): they ask known slips only
    every_slip = sorted(c["player"] for c in slate())
    r = run_full(3, {3}, speeds={1: 0.5, 2: 1.0, 3: 5.0})
    got = sorted(p for v in r.values() for p, _ in v[0])
    ok(got == every_slip, f"a key out of combos in the pass: every slip asked once ({len(got)} of {len(every_slip)})")
    ok(r[3][0] and all(k for _, k in r[3][0]), f"the key out of combos asks only slips already made ({len(r[3][0])} of them)")
    ok(all(v[1] == len(v[0]) for v in r.values()), "a part's boards hold the same slips as its list")
    new_on = {p.split("-")[0] for i in (1, 2) for p, k in r[i][0] if not k}
    ok(not any(not k for _, k in r[3][0]) and len(new_on) == 11, "every game's new slips on a key that can make them (11 games have one)")
    pl = {}
    for i, v in r.items():
        for p, k in v[0]:
            if k:
                pl.setdefault(p.split("-")[0] + ("a" if int(p.split("-")[1]) < 3 else "b"), set()).add(i)
    ok(all(len(x) == 1 for x in pl.values()), "a player's known slips stay on one key")
    r = run_full(3, {3}, shared=False)
    got = sorted(p for v in r.values() for p, _ in v[0])
    ok(got == every_slip and not r[3][0], "a part built its own slate: the key out of combos sits it out, every slip still asked once")
    r = run_full(2, {1, 2})
    got = sorted(p for v in r.values() for p, _ in v[0])
    ok(got == every_slip and r[1][0] and r[2][0], "every key out of combos: the games split as before")
    r = run_full(3, set())
    got = sorted(p for v in r.values() for p, _ in v[0])
    ok(got == every_slip and all(v[0] for v in r.values()), "no key out: as before")

    # 12-22's Kalshi NBA passes, as logged: three keys on a 550-slip game each that night while the five Christmas games
    # were listed one or two at a time with 4 to 12 slips. All five went to the other two keys (Max, 12-25: "Why did they
    # get assigned unevenly to begin with? That's the problem"). Now each key has one of the five.
    d = tempfile.mkdtemp(prefix="kxmas-")
    with open(os.path.join(d, "kalshi_game_key.json"), "w") as h:
        json.dump({"26DEC22DETOKC": ["acct01", time.time()], "26DEC22DALGSW": ["acct04", time.time()], "26DEC22TORWAS": ["acct05", time.time()]}, h)
    for i, rate in {1: 4.2, 2: 4.5, 3: 0.7, 4: 4.2, 5: 4.2}.items():
        with open(os.path.join(d, f"kalshi_speed.acct{i:02d}.json"), "w") as h:
            json.dump({"rate": rate, "at": time.time()}, h)
    tonight = {"22DETOKC": 586, "22DALGSW": 527, "22TORWAS": 552}
    passes = [{**tonight, "25OKCMIN": 6, "25MIABOS": 4}, {**tonight, "25SASNYK": 8}, {**tonight, "25OKCMIN": 6, "25MIABOS": 4, "25PHILAL": 12},
              {**tonight, "25DENGSW": 4, "25MIABOS": 4}, {"25OKCMIN": 548, "25SASNYK": 475, "25DENGSW": 309, "25MIABOS": 493, "25PHILAL": 303}]
    seen, moved = {}, []
    for games in passes:
        got = listed_pass(5, d, games)
        moved += [g for g, k in got.items() if seen.get(g, k) != k]
        seen.update(got)
    xmas = {g: k for g, k in seen.items() if g.startswith("25")}
    ok(sorted(xmas.values()) == [1, 2, 3, 4, 5], f"five games listed a few at a time, three keys busy that night: one on each key ({xmas})")
    ok(not moved and [seen[g] for g in tonight] == [1, 4, 5], "and no game left the key that had it")
    more = {f"26G{x:04d}": 5 + x for x in range(7)}
    got = listed_pass(5, d, more)
    ok(sorted(list(got.values()).count(k) for k in range(1, 6)) == [1, 1, 1, 2, 2], f"seven games the next day, on from there: {got}")
    # KALSHI_RESHARE (12-25): games given to a key before its time are shared out in turn once, then stay; another sport's stay
    d2, five = tempfile.mkdtemp(prefix="kreshare-"), {"25OKCMIN": 548, "25SASNYK": 475, "25DENGSW": 495, "25MIABOS": 493, "25PHILAL": 489}
    now = time.time()
    two = {"25OKCMIN": 1, "25SASNYK": 1, "25DENGSW": 2, "25MIABOS": 2, "25PHILAL": 2}
    with open(os.path.join(d2, "kalshi_game_key.json"), "w") as h:
        json.dump({"26DEC" + g: [f"acct{k:02d}", now - 86400] for g, k in two.items()}, h)
    with open(os.path.join(d2, "kalshi_combos.json"), "w") as h:
        json.dump({f"KXNBAPTS-26DEC{g}-A:yes|KXNBAREB-26DEC{g}-B:yes": ["T", now - 80000, f"acct{k:02d}"] for g, k in two.items()}, h)
    at = _iso(now - 60)
    ok(listed_pass(5, d2, five, reshare="nfl:" + at) == two, "a re-share of the NFL: the NBA games stay on their two keys")
    one = listed_pass(5, d2, five, reshare="nba:" + at)
    ok(sorted(one.values()) == [1, 2, 3, 4, 5], f"a re-share of the NBA: one game a key {one}")
    ok(listed_pass(5, d2, five, reshare="nba:" + at) == one == listed_pass(5, d2, five, reshare=""), "once: the next passes keep them there")
    nfl = listed_pass(5, d, {"27NFLAAA": 9}, "nflall")
    ok(nfl["27NFLAAA"] == 2, "another sport has its own turns (no key has had an NFL game: the fastest key)")

    # every game locked on two slow keys (12-19: the NFL weekend on Jimmy's and Johnny's keys). KALSHI_UNLOCK_UNTIL
    # ahead, on an NFL pass: the games shared out by speed over every key, every slip once; an NBA pass stays locked
    import datetime as _dt
    lock = {f"26DEC04G{g:02d}": 1 if g % 2 else 2 for g in range(12)}
    game_of = lambda p: f"26DEC04G{int(p.split('-')[0][1:]):02d}"   # noqa: E731
    speeds = {1: 0.2, 2: 0.5, 3: 1.0, 4: 1.0, 5: 1.0}
    soon = (_dt.datetime.now(_dt.timezone.utc) + _dt.timedelta(hours=1)).isoformat()
    gone = (_dt.datetime.now(_dt.timezone.utc) - _dt.timedelta(hours=1)).isoformat()
    on_keys = lambda r: {i for i, v in r.items() if v[0]}   # noqa: E731
    r = run_full(5, set(), speeds=speeds, lock=lock, env={"SHARD_CHECK_LEAGUE": "nfl", "KALSHI_UNLOCK_UNTIL": gone})
    ok(on_keys(r) == {1, 2} and all(lock[game_of(p)] == i for i, v in r.items() for p, _ in v[0]), "the unlock past: every game on its locked key")
    r = run_full(5, set(), speeds=speeds, lock=lock, env={"SHARD_CHECK_LEAGUE": "nfl", "KALSHI_UNLOCK_UNTIL": soon})
    got = sorted(p for v in r.values() for p, _ in v[0])
    ok(got == every_slip and on_keys(r) == {1, 2, 3, 4, 5}, f"unlocked NFL pass: every slip once, on every key ({[len(r[i][0]) for i in sorted(r)]})")
    ok(all(len({i for i, v in r.items() for p, _ in v[0] if game_of(p) == g}) == 1 for g in lock), "each game still on one key")
    r = run_full(5, set(), speeds=speeds, lock=lock, env={"SHARD_CHECK_LEAGUE": "nba", "KALSHI_UNLOCK_UNTIL": soon})
    ok(on_keys(r) == {1, 2}, "unlocked for NFL only: an NBA pass keeps the lock")

    # the slate built once, by part 1, and read by the others (shard_slate, Max 12-6: "Don't rebuild the slate")
    for mode in ("ok", "exit", "fail"):
        tok = "slate" + mode
        q2 = mp.Queue()
        ps = [mp.Process(target=slate_part, args=(i, 3, tok, d, mode, q2)) for i in (1, 2, 3)]
        for x in ps:
            x.start()
        got = {}
        for _ in ps:
            i, r = q2.get(timeout=60)
            got[i] = r
        for x in ps:
            x.join()
        if mode == "ok":
            ok(got[1][0] == "built" and got[2][0] == "read" and got[3][0] == "read", f"part 1 builds, parts 2 and 3 read it: {[got[i][0] for i in (1, 2, 3)]}")
            ok(all(got[i][1] == got[1][1] for i in (2, 3)), "every part has the same slips, the same types (a tuple stays a tuple)")
            ok(all(got[i][2] == {"kalshi": 7} for i in (2, 3)), "and part 1's SEEN")
        elif mode == "exit":
            ok(all(got[i] == ("exit", "Nothing listed yet") for i in (1, 2, 3)), f"part 1's \"nothing to ask\" ends every part the same way: {got}")
        else:
            ok(got[2][0] == "built" and got[3][0] == "built", f"part 1 failed: parts 2 and 3 build their own: {[got[i][0] for i in (2, 3)]}")

    print(f"{fails} SHARD CHECK(S) FAILED" if fails else "ALL SHARD CHECKS PASS")
    sys.exit(1 if fails else 0)
