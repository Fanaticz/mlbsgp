#!/usr/bin/env python3
"""Every scanner's real main(), end to end, on every board each one has: Novig's (scan.py), Kalshi's (scan_kalshi.py),
Polymarket's (scan_polymarket.py) and ProphetX's (scan_prophetx.py), each started as server.js starts a pass (--json and
the board's own arguments, NV_QUOTES=1, NV_HOLD_FILE), with the network replaced by stand-ins.

Why (12-8): two mistakes stopped whole scans that day (scan_kalshi.main and scan_prophetx.main each raised
UnboundLocalError on every pass) and every check passed: builders_snapshot_check stops at the builders, slip_rank_check
calls the queue and pacing helpers on their own, and the node checks use stand-ins for the Python scripts. This one runs
what the server runs, past the builders: the queue, the asks, the second go at Kalshi's combos, the Novig thread, the
time boxes, the EV record, the shard split, and the events the server reads (Max, 12-8: "Make this flawless and
consistent. Not more patchwork").

  python3 scripts/scanner_main_check.py                   # every case; last line: ALL SCANNER MAIN CHECKS PASS
  python3 scripts/scanner_main_check.py --only kalshi:nbaall prophetx:nfl   # some of the cases (by name)
  python3 scripts/scanner_main_check.py --list            # the cases
  python3 scripts/scanner_main_check.py --skill DIR       # the scanners in DIR (a copy of .claude/skills/nba-sgp-fv)

No network and no key. Each pass is a child process (as on the server), on the made-up slate of
builders_snapshot_check.py (its market lists, data files and stand-ins: stubs()), and on top of those:
- each book's ask is answered here, by a stand-in for the book's own endpoint (the scanner's own ask() runs whole):
  Kalshi's combo, request for quote, its answers and the withdrawal (scan_kalshi.call and kalshi_api.call);
  Polymarket's combo, request for quote and answers (scan_polymarket.call); ProphetX's public parlay price
  (scan_prophetx._http on its QUOTE address); Novig's keyless parlay quote (novig.parlay). Each slip's answer is
  fixed by a hash of its legs: about 8% refused as a combination, 6% no maker, the rest priced at 0.85x to 1.15x of
  fair. On Kalshi one in twenty combos is turned away with a 429 the first time (asked again in the pass's second go);
  on Polymarket one in a hundred is turned away as the week's combos used (the pause).
- the keys are stand-ins (each scanner's _signer), and every file a pass reads and writes (the EV record, Kalshi's
  combo memory and created file, Polymarket's known, created, paused and turned files, the shard lists and slate,
  the speed notes) is in a temp dir of its own (NBA_DATA_DIR).
- the clock is a made-up one that starts at the slate's NOW: time.sleep moves it on at once (and yields for a
  millisecond), so the pacing, the makers' waits and the time boxes all run, in seconds. Every thread's sleep moves the
  one clock, so it runs faster than a real pass's would: a time box is reached sooner. So the ordinary cases set every
  time box out of reach (the *_PASS_MIN variables, rules.budget) and check every slip was asked; the "box" cases set
  one small and check the pass stops asking (unasked > 0) and still ends with its "done". Novig's stand-in quote takes
  its second (novig.gate's pace) only on Novig's own pass: on the other books it is asked on a thread beside the asks,
  and its seconds would cut Kalshi's second go short on the one clock.
- Novig's catalog pull of every open market (scan.open_outcomes, a pass's re-read of a slip quoted above fair),
  Kalshi's markets by ticker (kalshi_check, Novig's re-read of a Kalshi leg) and Polymarket's market by slug
  (poly_check) are answered off the same slate (the snapshot's stand-ins answer the market lists only).
Nothing in the scanners is changed for this. The asks are wrapped only to note which slip a thread is asking (the
stand-in endpoints price it off its fair value); the real ask runs inside.

Each pass must: exit 0 with no traceback; print only JSON lines the server can read (no NaN or Infinity, which
JSON.parse refuses), each with a "type"; end with a "done" (only "quotes", the quote log's hand-over at exit, may
follow it); have every "row" in the shape server.js reads (key, player, label, legs, j, ev, slip_x, fair, qk, wager,
at, ...; a group's rows their board), every "miss" a key and a reason; count in its "done" what it emitted ("priced"
rows; "quoted" the slips asked, each a row or a miss; "unasked" what a time box left); and price at least one slip
where its board has any. Cases with two passes (the server's next Fetch) run the second on the first's files.
Split passes (--shard 1/2 and 2/2, one --shard-id, run side by side as server.js runs the Kalshi group) must ask no
game twice and ask between them what one pass asks; part 2 must read part 1's slate. The slate has one game a sport,
so one part gets every game and the other asks nothing (its empty share still ends with its "done"); the split of
several games between keys is scripts/kalshi_shard_check.py's.
"""
import hashlib
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import builders_snapshot_check as B  # noqa: E402  the made-up slate and its stand-ins

ROOT = B.ROOT
SKILL = B.SKILL
NOW = B.NOW
SCRIPT = {"novig": "scan.py", "kalshi": "scan_kalshi.py", "polymarket": "scan_polymarket.py", "prophetx": "scan_prophetx.py"}
# Every time box out of reach (minutes), for the ordinary cases: every slip is asked
NO_BOX = {"NOVIG_NFL_PASS_MIN": "100000", "NOVIG_NHL_PASS_MIN": "100000", "POLY_PASS_MIN": "100000", "PX_NBA_PASS_MIN": "100000", "PX_NFL_PASS_MIN": "100000",
          "PX_NHL_PASS_MIN": "100000", "PX_SOCCER_PASS_MIN": "100000"}
NBA_START_MS = B.NBA_START
CHILD_TIMEOUT_S = 240


# ---------------------------------------------------------------- the boards, as server.js starts them

def server_boards():
    """[(board, book, [args past the script and --json])] for every board in server.js's NV_BOARD_DEFS and NV_KGROUPS,
    with the arguments nvScanArgs and startKalshiGroup give it, and Novig's 'nba' (the default board)."""
    src = open(os.path.join(ROOT, "server.js")).read()
    defs = src[src.index("const NV_BOARD_DEFS = {"):]
    defs = defs[:defs.index("\n};")]
    out = [("nba", "novig", ["--league", "nba"])]
    for m in re.finditer(r"^\s+(\w+)\s*:\s*\{\s*book:\s*'(\w+)',\s*sport:\s*'(\w+)'(.*?)\}\s*,?\s*$", defs, re.M):
        board, book, _, rest = m.groups()
        args = re.search(r"args:\s*\[(.*?)\]", rest)
        if book == "novig":
            a = re.findall(r"'([^']*)'", args.group(1)) if args else ["--league", board]
        elif book in ("kalshi", "polymarket"):
            a = ["--league", board[6:]]              # NV_BOOKS scanArgs: the name past 'kalshi'
        elif book == "prophetx":
            a = [] if board == "pxnba" else ["--league", board[2:]]
        else:
            raise SystemExit(f"server.js: a board of a book this check does not know: {board} ({book})")
        out.append((board, book, a))
    groups = src[src.index("const NV_KGROUPS = {"):]
    groups = groups[:groups.index("};")]
    for g in re.findall(r"(kalshi\w+all)\s*:", groups):
        book = "polymarket" if g.startswith("kalshipoly") else "kalshi"
        if g not in {b for b, _, _ in out}:
            out.append((g, book, ["--league", g[6:]]))
    if len(out) < 30:
        raise SystemExit(f"server.js: read only {len(out)} boards off NV_BOARD_DEFS; has the table's shape changed?")
    return out


def script_leagues(skill):
    """{book: [--league values its main takes]}, read off each script: argparse's choices (its --help), Polymarket's
    BOARDS and GROUPS (it has no choices)."""
    code = ("import sys, json; sys.path[:0] = [sys.argv[1], sys.argv[2]]; import scan_polymarket as P; "
            "print(json.dumps(list(P.BOARDS) + list(P.GROUPS)))")
    env = child_env(tempfile.mkdtemp(prefix="smain-"), {})
    out = {}
    for book in ("novig", "kalshi", "prophetx"):
        p = subprocess.run([sys.executable, os.path.join(skill, SCRIPT[book]), "--help"], env=env, capture_output=True, text=True, timeout=120)
        m = re.search(r"--league \{([^}]*)\}", p.stdout)
        if not m:
            raise SystemExit(f"{SCRIPT[book]} --help: no --league choices read\n{p.stdout[-800:]}{p.stderr[-800:]}")
        out[book] = m.group(1).split(",")
    p = subprocess.run([sys.executable, "-c", code, skill, os.path.join(os.path.dirname(skill), "nba-ast-pts-sgp")], env=env,
                       capture_output=True, text=True, timeout=120)
    if p.returncode:
        raise SystemExit(f"scan_polymarket: BOARDS not read\n{p.stderr[-1500:]}")
    out["polymarket"] = json.loads(p.stdout.strip().splitlines()[-1])
    return out


# Boards whose pass reads a slate the builders' stand-ins don't have, run end to end through scan.main() by a check of
# their own: tennis (Pinnacle's tennis and Novig's tennis events: scripts/tennis_board_check.py, 12-11).
OWN_CHECK = {"tennis"}


def cases(skill):
    """Every case: {name, book, args, env, passes, box, shard, first}. The server's boards first, then each script's
    --league values no server board starts, then the server's other ways of starting a pass (Auto-scan's --before and
    room, Novig's wide books and --first, the Kalshi group's split), the time boxes, and a
    second pass on the first one's files."""
    out = []
    seen = {}
    for board, book, args in server_boards():
        if board in OWN_CHECK:
            continue
        out.append({"name": f"{book}:{board}", "book": book, "args": ["--json"] + args})
        if "--league" in args:
            seen.setdefault(book, set()).add(args[args.index("--league") + 1].replace("poly", "", 1) if book == "polymarket" else args[args.index("--league") + 1])
        elif book == "prophetx":
            seen.setdefault(book, set()).add("nba")
    for book, lgs in script_leagues(skill).items():
        for lg in lgs:
            if lg not in seen.get(book, set()) and lg not in OWN_CHECK:   # a --league the script takes that no server board starts
                out.append({"name": f"{book}:{lg} (script only)", "book": book, "args": ["--json", "--league", lg]})
    before = str(NBA_START_MS + 6 * 3600 * 1000)     # Auto-scan's end of today
    out += [
        # Novig: the wide books (server.js: wide), Auto-scan's --before and --full-before
        {"name": "novig:nba wide", "book": "novig", "args": ["--json", "--league", "nba", "--max-spread", "0.08", "--alt-spread", "0.10"]},
        {"name": "novig:nfl wide", "book": "novig", "args": ["--json", "--league", "nfl", "--max-spread", "0.08", "--alt-spread", "0.10"]},
        {"name": "novig:nba auto", "book": "novig", "args": ["--json", "--league", "nba", "--before", before]},
        {"name": "novig:nfl auto", "book": "novig", "args": ["--json", "--league", "nfl", "--before", str(B.NFL_START + 86400000),
                                                             "--full-before", str(B.NFL_START - 3600000)]},
        # Kalshi: Auto-scan's room and --before; a group member's key (KALSHI_ACCOUNT)
        {"name": "kalshi:nbaall auto", "book": "kalshi", "args": ["--json", "--league", "nbaall"], "env": {"NV_KALSHI_ROOM": "300"}},
        {"name": "kalshi:nba before", "book": "kalshi", "args": ["--json", "--league", "nba", "--before", before]},
        {"name": "kalshi:nflall member", "book": "kalshi", "args": ["--json", "--league", "nflall"], "env": {"KALSHI_ACCOUNT": "member01"}},
        # Polymarket: Auto-scan's room
        {"name": "polymarket:polynbaall auto", "book": "polymarket", "args": ["--json", "--league", "polynbaall"],
         "env": {"NV_POLY_ROOM": "200", "NV_POLY_CAP": "3000"}},
        # ProphetX: --before
        {"name": "prophetx:nba before", "book": "prophetx", "args": ["--json", "--before", before]},
        # The Kalshi group's split: two keys, one --shard-id, side by side
        {"name": "kalshi:nbaall shard", "book": "kalshi", "args": ["--json", "--league", "nbaall"], "shard": 2, "whole": "kalshi:kalshinbaall"},
        {"name": "kalshi:nflall shard", "book": "kalshi", "args": ["--json", "--league", "nflall"], "shard": 2, "whole": "kalshi:kalshinflall"},
        {"name": "polymarket:polynbaall shard", "book": "polymarket", "args": ["--json", "--league", "polynbaall"], "shard": 2,
         "whole": "polymarket:kalshipolynbaall"},
        # The budgets: a time box reached, Kalshi's new combos a pass
        {"name": "novig:nfl box", "book": "novig", "args": ["--json", "--league", "nfl"], "box": {"NOVIG_NFL_PASS_MIN": "0.2"}},
        {"name": "novig:nhl box", "book": "novig", "args": ["--json", "--league", "nhl"], "box": {"NOVIG_NHL_PASS_MIN": "0.05"}},
        {"name": "polymarket:polynbaall box", "book": "polymarket", "args": ["--json", "--league", "polynbaall"], "box": {"POLY_PASS_MIN": "0.5"}},
        {"name": "polymarket:polynflall box", "book": "polymarket", "args": ["--json", "--league", "polynflall"], "box": {"POLY_PASS_MIN": "0.5"}},
        {"name": "prophetx:nba box", "book": "prophetx", "args": ["--json"], "box": {"PX_NBA_PASS_MIN": "0.5"}},
        {"name": "prophetx:nfl box", "book": "prophetx", "args": ["--json", "--league", "nfl"], "box": {"PX_NFL_PASS_MIN": "0.5"}},
        {"name": "prophetx:nhl box", "book": "prophetx", "args": ["--json", "--league", "nhl"], "box": {"PX_NHL_PASS_MIN": "0.3"}},
        {"name": "kalshi:nbaall new cap", "book": "kalshi", "args": ["--json", "--league", "nbaall"], "box": {"KALSHI_NEW_A_PASS": "5"}},
        # The next Fetch on the same files: Kalshi's combos remembered, Polymarket's known, the EV record ranking the queue
        {"name": "kalshi:nbaall twice", "book": "kalshi", "args": ["--json", "--league", "nbaall"], "passes": 2},
        {"name": "polymarket:polynflall twice", "book": "polymarket", "args": ["--json", "--league", "polynflall"], "passes": 2},
        {"name": "prophetx:nfl twice", "book": "prophetx", "args": ["--json", "--league", "nfl"], "passes": 2},
        {"name": "prophetx:soccer twice", "book": "prophetx", "args": ["--json", "--league", "soccer"], "passes": 2},   # (12-8)
        {"name": "novig:nfl twice --first", "book": "novig", "args": ["--json", "--league", "nfl"], "passes": 2, "first": True},
    ]
    for c in out:
        c.setdefault("env", {})
        c.setdefault("passes", 1)
        if c["name"] == "polymarket:kalshipolynflq1":
            c["env"]["POLY_NFLQ1"] = "1"   # off since 12-15 (scan_polymarket.NFLQ1_ON); its machinery still checked here
    return out


# ---------------------------------------------------------------- the child: one pass of one scanner

def verdict(key):
    """A slip's answer, fixed by its legs: ("refuse" | "nomaker" | "429" | "full" | price factor)."""
    h = int(hashlib.sha1(str(key).encode()).hexdigest()[:8], 16) % 100
    if h < 8:
        return "refuse"
    if h < 14:
        return "nomaker"
    if h < 19:
        return "429"    # Kalshi: the combo not made the first time (its second go makes it); elsewhere priced
    if h == 19:
        return "full"   # Polymarket: the week's combos used (the pause); elsewhere priced
    return 0.85 + (h % 31) / 100.0


def factor(v):
    return v if isinstance(v, float) else 1.0


def american(p):
    p = min(0.97, max(0.02, p))
    return -round(100 * p / (1 - p)) if p >= 0.5 else round(100 * (1 - p) / p)


class Clock:
    """The made-up clock: NOW (or SMAIN_CLOCK), moved on by every sleep."""

    def __init__(self, start):
        self.t, self.lock = start, threading.Lock()
        self.real_sleep = time.sleep

    def time(self):
        with self.lock:
            return self.t

    def sleep(self, s):
        try:
            s = float(s)
        except (TypeError, ValueError):
            s = 0.0
        if s > 0:
            with self.lock:
                self.t += s
        self.real_sleep(0.001 if s > 0 else 0)


def install_clock(start):
    ck = Clock(start)
    real_gm, real_local, real_strf = time.gmtime, time.localtime, time.strftime
    time.time = ck.time
    time.sleep = ck.sleep
    time.gmtime = lambda s=None: real_gm(ck.time() if s is None else s)
    time.localtime = lambda s=None: real_local(ck.time() if s is None else s)
    time.strftime = lambda fmt, t=None: real_strf(fmt, real_local(ck.time()) if t is None else t)
    return ck


TL = threading.local()   # the slip this thread is asking (set by the wrapped asks)
SEEN_429 = {}   # Kalshi: a combo's makes turned away so far (a 429 verdict: every collection's, the first time it is asked)
LOCK = threading.Lock()
LOG = {"novig": 0, "kalshi_combo": 0, "kalshi_rfq": 0, "poly_combo": 0, "poly_rfq": 0, "px_quote": 0}


def noting(real):
    """The scanner's own ask, run whole; the slip it is asking noted for the stand-in endpoints."""
    def ask(c, *a, **k):
        prev = getattr(TL, "c", None)
        TL.c = c
        try:
            return real(c, *a, **k)
        finally:
            TL.c = prev
    ask.__wrapped__ = real
    return ask


def slip_j(default=0.3):
    c = getattr(TL, "c", None) or {}
    j = c.get("j")
    return j if isinstance(j, (int, float)) and 0 < j < 1 else default


def legs_key():
    c = getattr(TL, "c", None) or {}
    return "|".join(str(L.get("id")) for L in c.get("legs") or [])


def fakes(books, book):
    """The stand-ins for each book's ask, on top of builders_snapshot_check.stubs(). book: whose pass this is."""
    import kalshi_api
    import novig
    import scan_kalshi as K
    import scan_polymarket as PM
    import scan_prophetx as X

    # ---- Novig's keyless parlay quote: the legs' book chances multiplied, at the slip's factor; one a second
    pace_novig = book == "novig"
    p_of = {}
    for b in books:
        for m in b["novig"]:
            for o in m["outcomes"]:
                p_of[o["outcomeId"]] = min(0.97, float(o["bid"]["price"]) + 0.01)

    def parlay(ids):
        if pace_novig:   # (novig.gate: one quote a second for the server.) Only on Novig's own pass: on the other books the
            time.sleep(1.0)   # quote is asked on a thread beside the asks, and its seconds would eat the one clock's time boxes

        with LOCK:
            LOG["novig"] += 1
        v = verdict(",".join(sorted(ids)))
        if v in ("refuse", "nomaker") or not ids or not all(i in p_of for i in ids):
            return None, "no price for these legs right now"
        p = math.prod(p_of[i] for i in ids)
        return min(0.95, max(0.003, p / factor(v))), None
    novig.parlay = parlay
    # A catalog pull of every open market (scan.open_outcomes: a pass's re-read of the legs of a slip quoted above fair,
    # two minutes in): the stub answers a pull by market type only, so this one is answered here off the same slate
    base_cat = novig.http_catalog
    all_nv = [m for b in books for m in b["novig"]]

    def catalog(query):
        if query.get("marketType"):
            return base_cat(query)
        lg = query.get("league") or "NFL"
        return json.loads(json.dumps([m for m in all_nv if B.NV_LEAGUE.get(m["eventId"]) == lg]))
    novig.http_catalog = catalog

    # ---- Kalshi: the combo, the request for quote, the makers' answers, the withdrawal
    def keyed():
        return ("stub-key", lambda b: b"stub-signature")
    K._signer = keyed
    kalshi_api._signer = keyed
    K.ask = noting(K.ask)
    base_k = K.call
    # Kalshi's markets by ticker (kalshi_check's read of a college or soccer slip's legs; Novig's re-read of a leg on
    # Kalshi's book): the slate's listing rows, open
    by_ticker = {m["ticker"]: dict(m, status="active", title=m.get("title") or m.get("yes_sub_title") or m["ticker"])
                 for b in books for ms in b["kalshi"].values() for m in ms}

    def kcall(method, path, body=None, query=None, signed=True, retry=True):
        if method == "GET" and path == "/markets" and (query or {}).get("tickers"):
            return 200, {"markets": [json.loads(json.dumps(by_ticker[t])) for t in query["tickers"].split(",") if t in by_ticker], "cursor": ""}
        if method == "GET" and path.startswith("/markets/") and path[9:] in by_ticker:
            return 200, {"market": json.loads(json.dumps(by_ticker[path[9:]]))}
        if method == "POST" and path.startswith("/multivariate_event_collections/"):
            legs = body.get("selected_markets") or []
            key = "|".join(f"{m['market_ticker']}:{m['side']}" for m in legs)
            v = verdict(key)
            with LOCK:
                LOG["kalshi_combo"] += 1
                SEEN_429[key] = SEEN_429.get(key, 0) + 1
                first = SEEN_429[key] <= len(K.COLLECTIONS)
            if v == "refuse":
                return 400, {"code": "invalid_market_combination", "message": "stand-in"}
            if v == "429" and first:
                return 429, {"code": "too_many_requests", "message": "stand-in (not the token bucket)"}
            return 201, {"market_ticker": "KXMVESTUB-" + hashlib.sha1(key.encode()).hexdigest()[:12].upper()}
        if method == "POST" and path == "/communications/rfqs":
            with LOCK:
                LOG["kalshi_rfq"] += 1
            return 201, {"id": "rfq-" + hashlib.sha1(str(body.get("market_ticker")).encode()).hexdigest()[:10]}
        if method == "GET" and path == "/communications/rfqs":
            return 200, {"rfqs": []}
        if method == "GET" and path == "/communications/quotes":
            c = getattr(TL, "c", None) or {}
            v = verdict(K.combo_key(c) if c.get("legs") else (query or {}).get("rfq_id"))
            if v == "nomaker":
                return 200, {"quotes": []}
            yes = min(0.97, max(0.01, slip_j() / factor(v)))
            return 200, {"quotes": [{"id": "q1", "creator_id": "maker-a", "status": "open", "no_bid_dollars": f"{1 - yes:.4f}"},
                                    {"id": "q2", "creator_id": "maker-b", "status": "open", "no_bid_dollars": f"{max(0.0, 1 - yes - 0.02):.4f}"}]}
        if method == "DELETE" and path.startswith("/communications/rfqs/"):
            return 200, {}
        return base_k(method, path, body, query, signed, retry)
    K.call = kcall
    kalshi_api.call = kcall

    # ---- Polymarket: the combo, the request for quote, the answers
    PM._signer = lambda: ("stub-key", lambda b: b"stub-signature")
    PM.ask = noting(PM.ask)
    base_p = PM.call
    # one market by its slug (poly_check's read of a college slip's legs): the slate's listing
    by_slug = {m["slug"]: m for es in B.pm_books()["events"].values() for e in es for m in e["markets"]}

    def pcall(method, path, body=None, query=None, signed=True, retry=True, patient=True):
        if method == "GET" and path.startswith("/v1/market/slug/") and path[16:] in by_slug:
            return 200, {"market": json.loads(json.dumps(by_slug[path[16:]]))}
        if signed and method == "POST" and path == "/v1/combos":
            key = "|".join(f"{L['symbol']}:{L['side']}" for L in body.get("legs") or [])
            v = verdict(key)
            with LOCK:
                LOG["poly_combo"] += 1
            if v == "refuse":
                return 400, {"message": "stand-in: these legs can't be combined"}
            if v == "full":
                return 429, {"message": "The server was unable to process your request"}
            return 200, {"combo": {"id": "caoc-" + hashlib.sha1(key.encode()).hexdigest()[:16], "state": "INSTRUMENT_STATE_OPEN"}}
        if signed and method == "POST" and path == "/v1/rfqs":
            with LOCK:
                LOG["poly_rfq"] += 1
            return 200, {"rfqId": "prfq-" + hashlib.sha1(str(body.get("symbol")).encode()).hexdigest()[:10]}
        if signed and method == "GET" and path == "/v1/rfqs/quotes":
            v = verdict(PM.leg_key((getattr(TL, "c", None) or {}).get("legs") or []))
            if v == "nomaker":
                return 200, {"quotes": []}
            bp = min(0.97, max(0.01, slip_j() / factor(v)))
            return 200, {"quotes": [{"id": "pq1", "creatorRfqUserId": "maker-a", "status": "QUOTE_STATUS_ACTIVE", "buyPrice": f"{bp:.4f}"},
                                    {"id": "pq2", "creatorRfqUserId": "maker-b", "status": "QUOTE_STATUS_ACTIVE", "buyPrice": f"{min(0.99, bp + 0.02):.4f}"}]}
        if signed and method == "DELETE" and path.startswith("/v1/rfqs/"):
            return 200, {}
        return base_p(method, path, body, query, signed, retry, patient)
    PM.call = pcall

    # ---- ProphetX: the public parlay price
    X.ask = noting(X.ask)
    base_x = X._http

    def xhttp(url, body=None, headers=None, timeout=30):
        if url == X.QUOTE:
            time.sleep(0.5)
            with LOCK:
                LOG["px_quote"] += 1
            v = verdict("|".join(str(m.get("lineId")) for m in (body or {}).get("marketLines") or []))
            if v == "refuse":
                return 400, {"error": "invalid_params"}
            if v == "nomaker":
                return 412, {"error": "no_offers_found"}
            p = min(0.95, max(0.02, slip_j() / factor(v)))
            return 200, {"data": {"offers": [{"odds": american(p), "stake": 60}, {"odds": american(min(0.97, p * 1.03)), "stake": 120}]}}
        return base_x(url, body, headers, timeout)
    X._http = xhttp


def child(skill, book, args):
    """One pass: the scanner's real main() with sys.argv as server.js gives it; its stdout is this process's."""
    start = float(os.environ.get("SMAIN_CLOCK") or NOW)
    ck = install_clock(start)
    B.no_network()
    sys.path[:0] = [skill, os.path.join(os.path.dirname(skill), "nba-ast-pts-sgp")]
    books = [B.nba_books(), B.nfl_books(), B.lines_books("nfl"), B.lines_books("nba"), B.q1_books(), B.nhl_books(),
             B.college_books("cbb"), B.college_books("cfb"), B.soccer_books()]
    real_out = sys.stdout
    sys.stdout = sys.stderr   # (anything the stand-ins' imports print)
    try:
        B.stubs(books)
        fakes(books, book)
    finally:
        sys.stdout = real_out
    import scan_kalshi as K
    if os.environ.get("SMAIN_SHARD_WAIT"):   # a split pass: its partner's list and slate are waited for on the made-up clock
        K.SHARD_WAIT_S = K.SLATE_WAIT_S = float(os.environ["SMAIN_SHARD_WAIT"])
    import atexit

    def said():
        print(f"SMAIN clock {ck.time() - start:.0f}s asks {json.dumps(LOG)} refused {json.dumps(sorted(set(B.BLOCKED)))}", file=sys.stderr)
    atexit.register(said)
    mod = __import__(SCRIPT[book][:-3])
    sys.argv = [os.path.join(skill, SCRIPT[book])] + list(args)
    mod.main()


# ---------------------------------------------------------------- the parent: run every case, read what it printed

def child_env(data, more):
    env = dict(os.environ, TZ="UTC", PYTHONHASHSEED="0", BOOK_LIVE="0", BOOK_LIST="0", NOVIG_LIVE="0", NBA_GAME_PM="1",
               KEEPALIVE="0", PX_LIST="0", LEG_REFRESH="0", NBA_DATA_DIR=data, NOVIG_LIVE_DIR=data, PROPHETX_ACCESS_KEY="stub",
               PROPHETX_SECRET_KEY="stub", NV_QUOTES="1", NV_HOLD_FILE=os.path.join(data, "nv_hold"), PYTHONUNBUFFERED="1")
    for k in ("KALSHI_KEY_ID", "KALSHI_PRIVATE_KEY", "POLYMARKET_KEY_ID", "POLYMARKET_SECRET_KEY", "KALSHI_ACCOUNT",
              "HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy", "ALL_PROXY", "NOVIG_HOST", "KALSHI_HOST",
              "POLYMARKET_GATEWAY", "POLYMARKET_HOST", "PROPHETX_API", "PROPHETX_PUBLIC", "NV_KALSHI_ROOM", "NV_POLY_ROOM", "NV_POLY_CAP",
              "NV_POLY_PASS", "SMAIN_CLOCK", "SMAIN_SHARD_WAIT", "NOVIG_READ_KEY_ID", "NOVIG_READ_KEY", "KALSHI_WIFE_KEY_ID",
              "KALSHI_WIFE_PRIVATE_KEY", *NO_BOX, "KALSHI_NEW_A_PASS", "KALSHI_NEW_A_DAY", "KALSHI_WEEK_CAP"):
        env.pop(k, None)
    env.update(more)
    return env


def start(skill, case, data, tmp, extra_args=(), more_env=None):
    env = child_env(data, dict(NO_BOX, TMPDIR=tmp, **(case.get("box") or {}), **case["env"], **(more_env or {})))
    if case["book"] == "polymarket":
        env["NV_POLY_PASS"] = "1"   # server.js: every Polymarket scan
    return subprocess.Popen([sys.executable, os.path.abspath(__file__), "--child", skill, case["book"]] + case["args"] + list(extra_args),
                            env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)


def finish(p, label):
    try:
        out, err = p.communicate(timeout=CHILD_TIMEOUT_S)
    except subprocess.TimeoutExpired:
        p.kill()
        out, err = p.communicate()
        return {"label": label, "code": "timeout", "out": out, "err": err}
    return {"label": label, "code": p.returncode, "out": out, "err": err}


def strict(line):
    def bad(x):
        raise ValueError(f"{x} is not JSON (JSON.parse refuses it)")
    return json.loads(line, parse_constant=bad)


def num(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


ROW_NEEDS = {"key": str, "player": str, "label": str, "legs": list}


def read_pass(r, case):
    """(facts, [problems]) of one pass's output."""
    bad = []
    if r["code"] == "timeout":
        return {}, [f"did not end within {CHILD_TIMEOUT_S}s"]
    tb = r["err"].rfind("Traceback (most recent call last)")
    if r["code"] != 0 or tb >= 0:
        lines = [x for x in r["err"].strip().splitlines() if not x.startswith("SMAIN clock")]
        tail = r["err"][tb:] if tb >= 0 else (lines[-1] if lines else "(nothing on stderr)")
        bad.append(f"exit {r['code']}: " + "\n         ".join(x for x in tail.strip()[-2500:].splitlines() if not x.startswith("SMAIN clock")))
    events, junk = [], []
    for ln in r["out"].splitlines():
        if not ln.strip():
            continue
        if not ln.lstrip().startswith("{"):
            junk.append(ln)
            continue
        try:
            e = strict(ln)
        except ValueError as x:
            bad.append(f"a line the server can't read ({x}): {ln[:160]}")
            continue
        if not isinstance(e, dict) or not isinstance(e.get("type"), str):
            bad.append(f"an event with no type: {ln[:160]}")
            continue
        events.append(e)
    if junk:
        bad.append(f"{len(junk)} lines on stdout that are not JSON (the server passes over them): {junk[0][:120]!r}")
    m = re.search(r"SMAIN clock (\d+)s asks (\{.*?\}) refused (\[.*?\])", r["err"])
    facts = {"events": events, "clock": int(m.group(1)) if m else None, "asks": json.loads(m.group(2)) if m else {},
             "refused": json.loads(m.group(3)) if m else []}
    if facts["refused"]:
        bad.append(f"connections the stand-ins don't answer: {facts['refused']}")
    if bad and r["code"] != 0:
        return facts, bad
    tail = [e for e in events if e["type"] != "quotes"]
    if not tail or tail[-1]["type"] != "done" or tail[-1].get("board"):
        bad.append("its last event is not the pass's \"done\"" + (f" (it is {json.dumps(tail[-1])[:160]})" if tail else " (no events)"))
        return facts, bad
    done = tail[-1]
    for k in ("seconds", "at"):
        if not num(done.get(k)):
            bad.append(f"done.{k} is not a number: {done.get(k)!r}")
    for k in ("quoted", "priced"):
        if not isinstance(done.get(k), int) or done[k] < 0:
            bad.append(f"done.{k} is not a count: {done.get(k)!r}")
    rows = [e for e in events if e["type"] == "row"]
    miss = [e for e in events if e["type"] == "miss"]
    starts = [e for e in events if e["type"] == "start"]
    more = sum(e.get("add") or 0 for e in events if e["type"] == "more")
    boards = {e.get("board") for e in starts if e.get("board")}
    group = bool(boards)
    book = case["book"]
    for e in rows:
        why = []
        for k, t in ROW_NEEDS.items():
            if not isinstance(e.get(k), t) or not e[k]:
                why.append(k)
        if not all(isinstance(L, dict) and L.get("id") not in (None, "") for L in e.get("legs") or [None]):
            why.append("legs[].id")
        if not (num(e.get("j")) and 0 < e["j"] < 1):
            why.append("j")
        for k in ("ev", "qk", "wager", "at"):
            if not num(e.get(k)):
                why.append(k)
        if not (num(e.get("slip_x")) and e["slip_x"] > 1):
            why.append("slip_x")
        if not isinstance(e.get("fair"), int):
            why.append("fair")
        if "starts" in e and e["starts"] is not None and not num(e["starts"]):
            why.append("starts")
        if book in ("kalshi", "polymarket") and not isinstance(e.get("combo"), str):
            why.append("combo")
        if book == "kalshi" and not isinstance(e.get("url"), str):
            why.append("url")
        if group and e.get("board") not in boards:
            why.append(f"board ({e.get('board')!r} is not one this pass started)")
        if why:
            bad.append(f"a row the server can't file ({', '.join(why)}): {json.dumps(e)[:220]}")
            break
    for e in miss:
        if not e.get("key") or not isinstance(e.get("why"), str) or not e["why"]:
            bad.append(f"a miss with no key or reason: {json.dumps(e)[:200]}")
            break
        if group and e.get("board") not in boards:
            bad.append(f"a miss on no board this pass started: {json.dumps(e)[:200]}")
            break
    for e in events:
        if e["type"] == "novig" and not (e.get("key") and isinstance(e.get("set"), dict) and num(e["set"].get("novig_x"))):
            bad.append(f"a Novig price the server can't set: {json.dumps(e)[:200]}")
            break
        if e["type"] == "builds" and not all(isinstance(v, list) and len(v) == 2 and all(isinstance(x, int) for x in v) for v in (e.get("counts") or {}).values()):
            bad.append(f"a builds count the server can't add: {json.dumps(e)[:200]}")
            break
        if e["type"] == "start" and not (isinstance(e.get("total"), int) and isinstance(e.get("players"), int) and isinstance(e.get("data"), str)):
            bad.append(f"a start the server can't read: {json.dumps(e)[:200]}")
            break
    if not starts:
        bad.append("no \"start\" event")
    if not bad:
        total = sum(e["total"] for e in starts) + more
        unasked = done.get("unasked", 0) or 0
        if done.get("priced") != len(rows):
            bad.append(f"done says {done.get('priced')} priced, the pass sent {len(rows)} rows")
        if book == "kalshi":
            again = len({(e.get("board"), e["key"]) for e in rows} & {(e.get("board"), e["key"]) for e in miss})
            if len(rows) + len(miss) - again != done["quoted"]:
                bad.append(f"done says {done['quoted']} asked, the pass sent {len(rows)} rows and {len(miss)} misses ({again} priced on the second go)")
            if total != done["quoted"]:
                bad.append(f"its starts say {total} slips, done says {done['quoted']} asked")
        else:
            if len(rows) + len(miss) != done["quoted"]:
                bad.append(f"done says {done['quoted']} asked, the pass sent {len(rows)} rows and {len(miss)} misses")
            if total != done["quoted"] + unasked:
                bad.append(f"its starts say {total} slips, done says {done['quoted']} asked and {unasked} not")
        if group:
            per = {e["board"]: e for e in events if e["type"] == "done" and e.get("board")}
            if set(per) != boards:
                bad.append(f"a board with no \"done\": {sorted(boards - set(per))}")
        if total and not rows:
            bad.append(f"{total} slips and none priced")
        if case.get("box"):
            q = re.search(r"queue: (\d+) of (\d+) asked, (\d+) of them new \(this pass may make (\d+)\)", r["err"])
            if book == "kalshi":
                if not q or not int(q.group(1)) < int(q.group(2)) or int(q.group(3)) > int(q.group(4)):
                    bad.append(f"the new-combo budget did not cut the queue ({q.group(0) if q else 'no queue line'})")
            elif not unasked:
                bad.append(f"the time box ({case['box']}) was not reached: every slip was asked")
        elif unasked:
            bad.append(f"{unasked} slips not asked with every time box out of reach")
        facts.update(rows=rows, miss=miss, done=done, total=total, unasked=unasked)
    return facts, bad


def run_case(skill, case, warm):
    """Every pass of one case: [(label, facts, problems)]."""
    data = tempfile.mkdtemp(prefix="smain-data-")
    tmp = tempfile.mkdtemp(prefix="smain-tmp-")
    for f in os.listdir(warm):
        if f.startswith("nba_dd_prior_"):
            shutil.copy(os.path.join(warm, f), tmp)
    out = []
    try:
        if case.get("shard"):
            n, sid = case["shard"], "smain" + hashlib.sha1(case["name"].encode()).hexdigest()[:8]
            ps = [start(skill, case, data, tmp, ["--shard", f"{i + 1}/{n}", "--shard-id", sid],
                        dict({"SMAIN_SHARD_WAIT": "100000"}, **({"KALSHI_ACCOUNT": f"member{i:02d}"} if i else {})))
                  for i in range(n)]
            rs = [finish(p, f"part {i + 1}/{n}") for i, p in enumerate(ps)]
            for i, r in enumerate(rs):
                f, b = read_pass(r, case)
                if i and "slate read from part 1" not in r["err"]:
                    b.append("part 2 built the slate itself (not read from part 1's)")
                out.append((r["label"], f, b))
            return out
        clock = NOW
        for k in range(case["passes"]):
            extra = []
            if k and case.get("first"):   # server.js: the last pass's best rows asked first (--first)
                lead = [e["key"] for e in sorted(out[-1][1].get("rows") or [], key=lambda e: -e["ev"]) if e["ev"] > 0][:20]
                f = os.path.join(data, "first.json")
                json.dump(lead, open(f, "w"))
                extra = ["--first", f]
            r = finish(start(skill, case, data, tmp, extra, {"SMAIN_CLOCK": str(clock)}), f"pass {k + 1}")
            f, b = read_pass(r, case)
            if k and case["book"] == "kalshi" and not b:
                lim = [e for e in f["events"] if e["type"] == "limits"]
                if not lim or not (lim[-1].get("combos") or {}).get("reused"):
                    b.append("the second pass reused none of the first pass's combos")
            if case["passes"] > 1 and not b and f.get("rows"):
                ev = os.path.join(data, f"nba_ev_{case['book']}.json")
                if not os.path.exists(ev):
                    b.append(f"no EV record written ({os.path.basename(ev)})")
            out.append((r["label"], f, b))
            clock = NOW + (f.get("clock") or 0) + 60
            if b:
                break
        return out
    finally:
        shutil.rmtree(data, ignore_errors=True)
        shutil.rmtree(tmp, ignore_errors=True)


def main():
    args = sys.argv[1:]
    skill = os.path.abspath(args[args.index("--skill") + 1]) if "--skill" in args else SKILL
    t0 = time.time()
    every = cases(skill)
    if "--list" in args:
        for c in every:
            print(f"  {c['name']:34s} {SCRIPT[c['book']]} {' '.join(c['args'])}" + (f"  {c['env']}" if c["env"] else "")
                  + (f"  {c['box']}" if c.get("box") else "") + (f"  x{c['passes']}" if c["passes"] > 1 else "") + (f"  shard {c['shard']}" if c.get("shard") else ""))
        return 0
    if "--only" in args:
        only = [a for a in args[args.index("--only") + 1:] if not a.startswith("--")]
        if "--skill" in only:
            only = only[:only.index("--skill")]
        every = [c for c in every if c["name"] in only or c["name"].split(" ")[0] in only]
        if not every:
            raise SystemExit("--only: no such case (--list names them)")
    # The first NBA pass fits dd.py's double-double priors (seconds); every other starts with its saved fits
    warm = tempfile.mkdtemp(prefix="smain-warm-")
    import concurrent.futures
    results = {}
    first = next((c for c in every if c["name"] == "kalshi:kalshinba"), None)
    if first:
        d = tempfile.mkdtemp(prefix="smain-data-")
        f, b = read_pass(finish(start(skill, first, d, warm), "pass 1"), first)
        results[first["name"]] = [("pass 1", f, b)]
        shutil.rmtree(d, ignore_errors=True)
    rest = [c for c in every if c["name"] not in results]
    with concurrent.futures.ThreadPoolExecutor(max(2, min(6, os.cpu_count() or 2))) as pool:
        for c, got in zip(rest, pool.map(lambda c: run_case(skill, c, warm), rest)):
            results[c["name"]] = got
    shutil.rmtree(warm, ignore_errors=True)
    failed = []
    by_name = {c["name"]: c for c in every}
    for c in every:
        got = results[c["name"]]
        problems = [(lbl, p) for lbl, f, b in got for p in b]
        if c.get("shard") and not problems:   # no game asked on two keys; between them, what one pass asks
            keys = [{(e.get("board"), e["key"]) for e in f["rows"] + f["miss"]} for _, f, _ in got]
            both = set.intersection(*keys)
            if both:
                problems.append(("parts", f"{len(both)} slips asked on two keys: {sorted(both)[:3]}"))
            whole = results.get(c.get("whole"))
            if whole and not any(b for _, _, b in whole):
                w = whole[0][1]["done"]["quoted"]
                s = sum(f["done"]["quoted"] for _, f, _ in got)
                if s != w:
                    problems.append(("parts", f"the parts asked {s} slips between them, one pass asks {w} ({c['whole']})"))
        def more(f):
            lim = [e for e in f["events"] if e["type"] == "limits"]
            k = (lim[-1].get("second") or {}).get("priced", 0) if lim else 0
            r = (lim[-1].get("combos") or {}).get("reused", 0) if lim else 0
            nv = sum(1 for e in f["events"] if e["type"] in ("novig", "kalshi"))
            return "".join([f", {k} on the second go" if k else "", f", {r} combos reused" if r else "",
                            f", {nv} other-book prices" if nv else ""])
        line = "  ".join(f"{lbl}: {f['total']} slips, {f['done']['quoted']} asked, {f['done']['priced']} priced"
                         + (f", {f['unasked']} unasked" if f.get("unasked") else "") + more(f) + f" ({f.get('clock')}s on the clock)"
                         for lbl, f, b in got if f.get("done") and not b)
        print(f"  {'FAIL' if problems else 'ok  '} {c['name']:34s} {line}")
        for lbl, p in problems:
            print(f"       {lbl}: {p}")
        if problems:
            failed.append(c["name"])
    print(f"\n{len(every)} cases, {sum(len(results[c['name']]) for c in every)} passes ({time.time() - t0:.1f}s)")
    if failed:
        print(f"SCANNER MAIN CHECK FAILED: {', '.join(failed)}")
        return 1
    print("ALL SCANNER MAIN CHECKS PASS")
    return 0


if __name__ == "__main__":
    if sys.argv[1:2] == ["--child"]:
        child(sys.argv[2], sys.argv[3], sys.argv[4:])
        sys.exit(0)
    sys.exit(main())
