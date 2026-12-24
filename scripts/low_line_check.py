#!/usr/bin/env python3
"""No fair value guessed on a low line (Max, 12-16: "Don't guess on lines this low"; his slip: Kalshi's U0.5 threes at
fair +164, "from Novig 1.5").

  python3 scripts/low_line_check.py      # prints PASS

No network and no key. builds.shift_leg moves no fair onto a 0.5 line (1+) and still moves one onto a higher line;
builds.nba_under_leg makes no Under of a leg moved off another line; Kalshi's refresh (scan_kalshi.reprice's held
leg) refuses a No leg moved off another line.
"""
import os
import sys
import types

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-ast-pts-sgp"))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
import builds  # noqa: E402
import scan  # noqa: E402

bad = 0


def ok(cond, what):
    global bad
    print(("ok   " if cond else "FAIL ") + what)
    bad += 0 if cond else 1


# Novig's threes ladder: 1.5 tight at 0.40, 2.5 tight at 0.15; nothing on 0.5. Every line two_books reads is tight.
nv_rows = [{"line": 1.5, "fo": 0.40, "bid": 0.38, "ask": 0.42, "spread": 0.04, "volume": 100, "ids": {"over": "nv15"}},
           {"line": 2.5, "fo": 0.15, "bid": 0.13, "ask": 0.17, "spread": 0.04, "volume": 100, "ids": {"over": "nv25"}}]
def _nv_books(r, *x, **k):
    scan.LAST["names"] = ["novig"] if r else None
    return (r["fo"], 1 - r["fo"] - 0.01, 0.04, "novig") if r else None


scan.two_books = _nv_books
A = types.SimpleNamespace(max_spread=0.06, kalshi_spread=0.06, lo=0.05, hi=0.95)


def kal(line):
    return {"line": line, "ticker": f"KX3PT-{line}", "event": "EV", "bid": 0.30, "ask": 0.90, "size": 0}


main = nv_rows[0]
builds.SHIFT_MIN_LINE, _was = 0.0, builds.SHIFT_MIN_LINE
ok(builds.shift_leg("tpm", [kal(0.5)], nv_rows, A, {"name": "X"}, main, {0.5}) is not None, "(the test can see a moved leg: with no floor, 0.5 is moved)")
builds.SHIFT_MIN_LINE = _was
L = builds.shift_leg("tpm", [kal(0.5)], nv_rows, A, {"name": "X"}, main, {0.5})
ok(L is None, "a 0.5 line (1+ threes) with no book of its own: no leg, not Novig 1.5's fair")
L = builds.shift_leg("tpm", [kal(0.5), kal(1.5)], nv_rows[1:], A, {"name": "X"}, nv_rows[1], {0.5, 1.5})
ok(L is not None and L["line"] == 1.5 and L.get("from") == 2.5, "a 1.5 line (2+) still moved off Novig's 2.5, as before")

# 12-19 (Max, "Add it."): a moved fair only off a line a deep book priced. Jokic 25+ points took 54% off a thin Kalshi
# 30+ book alone (Kalshi's 30+ was about 31%).
_two, _feed = scan.two_books, scan.feed_books
pts = [{"line": x, "fo": f, "bid": 0.1, "ask": 0.9, "spread": 0.8, "volume": 1, "ids": {"over": f"nv{x}"},
        "who": ("Nikola Jokic", "pts", x)} for x, f in ((29.5, 0.54), (34.5, 0.20))]


def _kal_books(r, *x, **k):
    scan.LAST["names"] = ["kalshi"] if r else None
    return (r["fo"], 1 - r["fo"] - 0.01, 0.03, "kalshi") if r else None


scan.two_books = _kal_books
scan.feed_books = lambda sport, who, skip=None, starts=None: [("kalshi", 0.52, 0.56, 40 if who[2] == 29.5 else 900)]
L = builds.shift_leg("pts", [kal(24.5)], pts, A, {"name": "X"}, pts[0], {24.5})
ok(L is not None and L.get("from") == 34.5, "a thin Kalshi book alone on 29.5 moves no fair: the next line up, priced off a deep one, is taken")
scan.feed_books = lambda sport, who, skip=None, starts=None: [("kalshi", 0.52, 0.56, 40)]
ok(builds.shift_leg("pts", [kal(24.5)], pts, A, {"name": "X"}, pts[0], {24.5}) is None, "thin books on every line above: no leg")
scan.feed_books = lambda sport, who, skip=None, starts=None: [("kalshi", 0.52, 0.56, 900)]
L = builds.shift_leg("pts", [kal(24.5)], pts, A, {"name": "X"}, pts[0], {24.5})
ok(L is not None and L.get("from") == 29.5, "a deep Kalshi book on 29.5 still moves its fair, as before")

# 12-24 (Max on Dosunmu 4+ rebounds at -134: "Fair moved from 8+?"): a moved fair outside the milestone's own bid and ask
# is dropped for those books' own price. The leg says whose ("own"); its price, "from" and "fvb" are as they were.
def own_leg(bid, ask, size=0, nv=None):
    rows = ([nv] if nv else []) + [dict(pts[0], fo=0.08)]
    return builds.shift_leg("pts", [dict(kal(24.5), bid=bid, ask=ask, size=size)], rows, A, {"name": "X"}, pts[0], {24.5})


L = own_leg(0.54, 0.61)
ok(L and 0.54 < L["p"] < 0.61 and L.get("own") == ["kalshi"] and L["from"] == 29.5, "a moved fair under Kalshi's own bid: the leg is Kalshi's own book's, and says so")
wide = {"line": 24.5, "fo": None, "bid": 0.53, "ask": 0.62, "spread": 0.09, "volume": 1, "ids": {"over": "nvw"}}
L = own_leg(0.50, 0.66, 40, wide)
ok(L and L.get("own") == ["novig"], "a thin Kalshi book beside Novig's wide one: Novig's own")
L = own_leg(0.54, 0.64, 900, wide)
ok(L and L.get("own") == ["novig", "kalshi"], "the best bid Kalshi's and the best ask Novig's: both")
L = own_leg(0.05, 0.60)
ok(L and L["p"] == 0.08 and "own" not in L, "a moved fair inside the line's own bid and ask: moved, as before")
scan.two_books, scan.feed_books = _two, _feed

moved = {"stat": "tpm", "side": "over", "line": 1.5, "p": 0.40, "fair": 150, "width": 0.04, "id": "KX3PT-1.5",
         "text": "2+ threes", "from": 2.5}
ok(builds.nba_under_leg(moved) is None, "no Under of a leg moved off another line")
own = dict(moved)
own.pop("from")
U = builds.nba_under_leg(own)
ok(U is not None and abs(U["p"] - 0.60) < 1e-12, "a leg off its own book still has its Under")

src = open(os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv", "scan_kalshi.py")).read()
ok("its Under can't be read off another line" in src and "its Under can't be read off another Novig line" in src,
   "Kalshi's refresh refuses a No leg moved off another line (held leg and novig_leg)")
src = open(os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv", "scan_polymarket.py")).read()
ok('if L.get("from") is not None and L.get("sell"):' in src, "Polymarket's refresh refuses a sold leg moved off another line")

ok(src.count('isinstance(L.get("from"), (int, float)) and L.get("sell")') == 1, "Polymarket's price-only ↻ reads a sold moved leg again")
src = open(os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv", "scan_kalshi.py")).read()
ok('isinstance(L.get("from"), (int, float)) and not L.get("yes", True)' in src, "Kalshi's price-only ↻ reads a No moved leg again")

# server.js: such a row off every board (nvDropGuessed) and no price-only ↻ on it (nvPriceOnly)
import subprocess  # noqa: E402
js = r"""
const src = require('fs').readFileSync(process.argv[1], 'utf8');
const a = src.indexOf('const nvGuessLeg'), b = src.indexOf('nvDropGuessed();', a);
const NV_BOARDS = new Map(), nvSaveBoards = () => {}, quiet = { log() {} };
const f = new Function('NV_BOARDS', 'nvSaveBoards', 'console', src.slice(a, b) + '; return { nvGuessed, nvDropGuessed };');
const { nvGuessed, nvDropGuessed } = f(NV_BOARDS, nvSaveBoards, quiet);
const mob = { key: 'm', legs: [{ line: 19.5, yes: false }, { line: 0.5, yes: false, from: 1.5 }] };
const over05 = { key: 'o', legs: [{ line: 19.5 }, { line: 0.5, from: 1.5 }] };
const over15 = { key: 'k', legs: [{ line: 19.5 }, { line: 1.5, from: 2.5 }] };
const curve = { key: 'c', legs: [{ line: 0.5, yes: false, from: "Kalshi's book on the line, with Novig's 220.5 on the curve" }] };
NV_BOARDS.set('kalshinbaall:0', { rows: new Map([mob, over05, over15, curve].map(r => [r.key, r])) });
const n = nvDropGuessed(), left = [...NV_BOARDS.get('kalshinbaall:0').rows.keys()].join(',');
const po = src.slice(src.indexOf('function nvPriceOnly'), src.indexOf('function nvPriceOnly') + 1200).includes('if (nvGuessed(row)) return { on: false');
console.error(JSON.stringify({ n, left, mob: nvGuessed(mob), po }));
"""
out = subprocess.run(["node", "-e", js, os.path.join(ROOT, "server.js")], capture_output=True, text=True)
import json  # noqa: E402
try:
    got = json.loads(out.stderr.strip().splitlines()[-1])
except (ValueError, IndexError):
    got = {}
    print(out.stderr)
ok(got.get("n") == 2 and got.get("left") == "k,c", f"server: the Under 0.5 and the Over 0.5 moved rows off the board, 2+ off 2.5 and a curve leg kept ({got})")
ok(got.get("po") is True, "server: no price-only ↻ on such a row (nvPriceOnly)")

# the page's words and logos (utils/slipview.js)
js = r"""
const fs = require('fs'), R = process.argv[1], window = { bookLogo: b => '[' + b + ']', legRank: () => 0, legText: t => t };
const src = fs.readFileSync(R + '/public/utils/slipview.js', 'utf8');
const cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));
const list = new Function('window', 'esc', 'am', 'legTrend', cut('const FVB_NAME', '// A leg\'s words where') + cut('function legOwn', '// Pinnacle\'s own price on the whole slip') + '; return legList;')(window, String, String, () => '');
const leg = { text: '4+ REB', fair: -134, from: 7.5, fvb: ['novig', 'kalshi', 'polymarket'] };
console.log(JSON.stringify({ moved: list([leg]), own: list([Object.assign({}, leg, { own: ['kalshi'] })]), plain: list([{ text: 'x', fvb: ['novig'], own: ['kalshi'] }]) }));
"""
out = subprocess.run(["node", "-e", js, ROOT], capture_output=True, text=True)
try:
    got = json.loads(out.stdout)
except ValueError:
    got = {}
    print(out.stderr)
ok("fair moved from 8+" in got.get("moved", "") and "[novig][kalshi][polymarket]" in got.get("moved", ""), "page: a moved leg reads as before")
ok("fair from its own wide book" in got.get("own", "") and "moved from" not in got.get("own", "") and "[kalshi]" in got.get("own", "") and "[novig]" not in got.get("own", ""), "page: a leg off its own wide book says so, with that book's logo alone")
ok("own wide book" not in got.get("plain", "") and "[novig]" in got.get("plain", ""), "page: a leg that was never moved is untouched")

print(("ALL LOW LINE CHECKS PASS" if not bad else f"{bad} LOW LINE CHECK(S) FAILED"))
sys.exit(1 if bad else 0)
