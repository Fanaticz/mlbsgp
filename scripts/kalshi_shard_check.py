#!/usr/bin/env python3
"""The split of one group pass between the pooled keys (scan_kalshi.shard_take; docs/kalshi_group_plan.md):
N processes, each with the slate it read itself, agree on who asks which game. Every game is asked by exactly
one, a game's slips on every board stay together, the shares are near even by slips, and a part whose partners
never write their lists still takes a share (sha1 of the game) rather than all of it or none.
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
    ap = argparse.ArgumentParser()
    K.shard_args(ap)
    a = ap.parse_args(["--shard", f"{i}/{n}", "--shard-id", token])
    cands = slate(miss)
    boards = [(b, [c for c in cands if c["board"] == b]) for b in ("a", "b")]
    keep, bds = K.shard_take(a, cands, boards)
    q.put((i, sorted({K.shard_game(c) for c in keep}), len(keep), sum(len(cs) for _, cs in bds), K.SHARD["n"]))


def run(n, miss_of=None, only=None, wait=20, d=None, token=None):
    d = d or tempfile.mkdtemp(prefix="kshard-")
    q, ps = mp.Queue(), []
    token = token or os.urandom(6).hex()
    for i in range(1, n + 1):
        if only and i not in only:
            continue
        p = mp.Process(target=part, args=(i, n, token, d, (miss_of or {}).get(i), wait, q))
        p.start(); ps.append(p)
    out = [q.get(timeout=60) for _ in ps]
    for p in ps:
        p.join()
    return {i: (games, k, kb, sn) for i, games, k, kb, sn in out}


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

    # a part that gave up waiting (hash split) and partners that came late and found every list: they must split
    # the same way, by the hash, or games are asked twice and others never
    d, token = tempfile.mkdtemp(prefix="kshard-"), os.urandom(6).hex()
    r1 = run(3, only={1}, wait=1, d=d, token=token)
    r23 = run(3, only={2, 3}, wait=20, d=d, token=token)
    games = r1[1][0] + r23[2][0] + r23[3][0]
    ok(sorted(games) == sorted(every) and len(games) == len(set(games)), "a part that timed out and two late partners: every game asked once")

    # one part, or no --shard: everything, unsplit
    import argparse as A
    ap = A.ArgumentParser(); K.shard_args(ap)
    c = slate(); keep, _ = K.shard_take(ap.parse_args([]), c, [(None, c)])
    ok(len(keep) == len(c), "no --shard: every slip")
    keep, _ = K.shard_take(ap.parse_args(["--shard", "1/1", "--shard-id", "abcdef"]), c, [(None, c)])
    ok(len(keep) == len(c), "--shard 1/1: every slip")

    print(f"{fails} SHARD CHECK(S) FAILED" if fails else "ALL SHARD CHECKS PASS")
    sys.exit(1 if fails else 0)
