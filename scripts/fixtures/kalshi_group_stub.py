#!/usr/bin/env python3
# A stand-in for every Python script server.js runs (PYTHON=this file), for scripts/kalshi_group_e2e.js. It logs
# which key each run was given (never the key itself in full: its ID only) and answers what the Kalshi group asks:
#   scan_kalshi.py --tier        {"tier": "basic"}, or an error for a key ID that starts with BAD
#   scan_polymarket.py --check   "key accepted", or a refusal for a key ID that starts with BAD
#   scan_kalshi.py --bet         {"error": "stub: not bet"}; with STUB_BETOK=1 a bet on the Yes side, its combo
#                                ticker naming the account (KXMVE-<account or owner>-B1)
#                                (with STUB_BETREFUSE=x: refused as "Kalshi now pays x", the row sent back priced at x)
#   scan_kalshi.py --settlements one settled combo of the account's (KXMVE-<account or owner>-H1, two NBA legs, won);
#                                with STUB_SETTLE (a file), that file's list
#   scan_polymarket.py --history / --positions   [] (nothing held)
#   scan_kalshi.py --positions   [] (nothing held); with STUB_BETS (a file), one combo per --bet run when it
#                                begins, given STUB_POS_SECS seconds later (a slow read, to have one under way when a bet goes in)
#   --requote, scan_books.py     a refusal, and no other book's price (with STUB_REQUOTE=x: --requote prices the slip at x);
#                                scan_books.py takes 3 s while the file STUB_LOG + ".slow" is there (a slow Fetch PM),
#                                --requote 3 s while STUB_LOG + ".slowown" is there, and --bet 3 s while STUB_LOG + ".slowbet"
#                                is (scripts/fetch_pm_check.js),
#                                and answers that file's contents while STUB_LOG + ".books" is there (scripts/poly_adopt_e2e.js);
#                                while STUB_LOG + ".synth" is there ({legs: books}), it logs the row it was sent and answers
#                                the books for its legs ("stat|line|side" sorted, comma-joined) (scripts/synth_check.js)
#   scan_kalshi.py --json --league nbaall [--shard i/n --shard-id t]
#                                a pass: two rows a build (the NBA scan is one board since 12-4: its events name no
#                                board, its rows their build; keys still start with the old board's name), keyed by the
#                                account, a "builds" event, then done (STUB_SECS between). A single board (--league cbb,
#                                nhl, polycbb) is the same with no build.
#   scan_prophetx.py --json      the same pass (a ProphetX board's); with STUB_PXFAIL, a start and then an exit with
#                                ProphetX's refusal (scripts/px_pass_log_check.js)
#   leg_refresh.py --once        (scripts/leg_refresh_e2e.js) the watch the server wrote is noted (its legs); with
#                                STUB_LEGFV (a file, {key: {side: p}}), leg_fv.json is written with those of its legs
#                                the watch names, at the run's start; a summary line on stdout (STUB_LEGSECS: after a wait).
#                                While STUB_LOG + ".leghang" is there, a run writes nothing and hangs (the refresh gone stale).
#   scan_kalshi.py --leg-fair (with STUB_LEGFAIR, a chance) every market at it, its No at 1 less it
#   --review (with STUB_REVIEW)  (scripts/open_bets_live_check.js) each row as sent: its joint and its legs as they came
#                                (the catalog's read here is the row's own), and its fair value when bet at its r (j0)
#   live_odds.py (with STUB_ODDS, a chance)  every leg asked at it, and what was asked logged (scripts/bet_tracker_check.js)
#   anything else                {}
# STUB_MISS (a file): a row key the part that owns it says it got no price for.
# Every run logs the NV_HOLD_FILE it was given (hold), the NV_POLY_ROOM (room: an Auto-scan Polymarket pass) and when it began (t) (scripts/fetch_pm_check.js: the scans make
# way for a pressed Fetch PM).
import json, os, sys, time

script, args = os.path.basename(sys.argv[1] if len(sys.argv) > 1 else ""), sys.argv[2:]
acct = os.environ.get("KALSHI_ACCOUNT", "")
log = os.environ.get("STUB_LOG")


def note(**k):
    if log:
        with open(log, "a") as f:
            f.write(json.dumps(dict({"script": script, "args": args, "account": acct, "kid": os.environ.get("KALSHI_KEY_ID", ""),
                                     "poly": os.environ.get("POLYMARKET_KEY_ID"), "hold": os.environ.get("NV_HOLD_FILE"),
                                     "room": os.environ.get("NV_POLY_ROOM"), "pass": os.environ.get("NV_POLY_PASS"),
                                     "t": time.time()}, **k)) + "\n")


def arg(name):
    return args[args.index(name) + 1] if name in args else None


if script == "combo_fv.py" and os.environ.get("STUB_COMBO"):   # (scripts/parlay_check.js: the legs' fairs, {leg: {...}})
    asked = json.load(sys.stdin)["legs"]
    note(legs=asked)
    first = not os.path.exists(log + ".combo")   # (the first run: Kalshi's feed not back yet)
    open(log + ".combo", "w").close()
    print(json.dumps({"at": time.time(), "legs": {k: v for k, v in json.loads(os.environ["STUB_COMBO"]).items() if k in asked}, "asked": len(asked), "ready": not first, "seconds": 0.1, "errors": []}))
    sys.exit(0)
if "--tier" in args:
    note()
    bad = os.environ.get("KALSHI_KEY_ID", "").startswith("BAD")
    print(json.dumps({"error": "Kalshi refused the key: 401 unauthorized"} if bad else {"tier": "basic", "read": 20, "write": 10}))
elif "--check" in args:
    note()
    if os.environ.get("POLYMARKET_KEY_ID", "").startswith("BAD"):
        raise SystemExit("Polymarket refused the key: 401")
    print("key accepted")
elif "--requote" in args and (os.environ.get("STUB_REQUOTE") or (log and os.path.exists(log + ".requote"))):   # the slip priced again at STUB_REQUOTE x (or the x in STUB_LOG + ".requote": scripts/bet_refused_check.js)
    row = json.load(sys.stdin)
    # the row as it was sent, as the --bet note has it (scripts/leg_refresh_e2e.js: a ↻ with --price-only gets the
    # row at the live refresh's reads, read_at stamped; without it, the stored row)
    note(key=row.get("key"), ps=[L.get("p") for L in row.get("legs") or []], j=row.get("j"), legfair="legfair" in row,
         reads=[L.get("read_at") for L in row.get("legs") or []], at=row.get("at"))
    x = float(os.environ.get("STUB_REQUOTE") or open(log + ".requote").read().strip())
    p = 1 / row["fair_x"] if row.get("fair_x") else row.get("j", 0.3)
    row.update(slip_x=x, ev=p * x - 1, at=time.time())
    if log and os.path.exists(log + ".requote_kx"):   # (scripts/bet_seen_check.js) a Novig row's ↻ that asked Kalshi too
        row.update(kalshi_x=float(open(log + ".requote_kx").read().strip()), kalshi_at=time.time())
    print(json.dumps(row))
elif script == "scan_books.py" or "--requote" in args:
    note()
    if script == "scan_books.py" and log and os.path.exists(log + ".slow"):
        time.sleep(3)
    if script != "scan_books.py" and log and os.path.exists(log + ".slowown"):   # (scripts/fetch_pm_check.js) a slow ↻
        time.sleep(3)
    if script == "scan_books.py" and log and os.path.exists(log + ".synth"):   # (scripts/synth_check.js) the answer by the slip's legs
        got = json.load(sys.stdin)
        legs = ",".join(sorted(f"{L['stat']}|{L['line']:g}|{L['side']}" for L in got["row"]["legs"]))
        note(row=got["row"], book=got.get("book"), ask=got.get("ask"), league=got.get("league"), legs=legs)
        print(json.dumps({"books": json.load(open(log + ".synth")).get(legs, {})}))
        sys.exit(0)
    if script == "scan_books.py" and log and os.path.exists(log + ".books"):
        print(open(log + ".books").read().strip())
        sys.exit(0)
    print(json.dumps({"books": {}} if script == "scan_books.py" else {"error": "stub: no requote"}))
elif "--bet" in args:
    got = json.load(sys.stdin)
    if log and os.path.exists(log + ".slowbet"):   # (scripts/fetch_pm_check.js) a bet that takes 3 s
        time.sleep(3)
    stake = got.get("stake")
    brow = got.get("row") or {}
    # ps / j: the slip as the server sent it (scripts/leg_fair_e2e.js: at its legs' newest reads); reads: each leg's
    # read_at as sent (scripts/leg_refresh_e2e.js: the live refresh's read time)
    note(stdin=stake, legs=[[L.get("id"), bool(L.get("sell"))] for L in brow.get("legs") or []],
         ps=[L.get("p") for L in brow.get("legs") or []], j=brow.get("j"), legfair="legfair" in brow,
         reads=[L.get("read_at") for L in brow.get("legs") or []], at=brow.get("at"))
    if os.environ.get("STUB_BETS"):
        with open(os.environ["STUB_BETS"], "a") as f:
            f.write(f"{acct or 'owner'}\n")
    if os.environ.get("STUB_BETREFUSE"):   # (scripts/bet_refused_check.js) refused: Kalshi now pays STUB_BETREFUSE x, the row sent back at it
        x = float(os.environ["STUB_BETREFUSE"])
        p = brow.get("j") or 0.3
        brow.update(quote=1 / x, slip_x=x, ev=p * x - 1, at=time.time())
        print(json.dumps({"error": f"not bet: Kalshi now pays {x:.2f}x for ${stake:g}, under the asked for", "row": brow}))
    elif os.environ.get("STUB_BETOK") == "1":
        print(json.dumps({"bet": {"ticker": f"KXMVE-{acct or 'owner'}-B1", "side": "yes", "x": 3.5, "contracts": 10, "stake": stake, "at": time.time()}}))
    else:
        print(json.dumps({"error": "stub: not bet"}))
elif "--settlements" in args and os.environ.get("STUB_SETTLE"):   # the account's settlements, as given (scripts/kalshi_rebuy_check.js);
    note()                                                          # the Wife account's (KALSHI_ACCOUNT spouse) from STUB_SETTLE_WIFE
    with open(os.environ["STUB_SETTLE_WIFE"] if acct == "spouse" and os.environ.get("STUB_SETTLE_WIFE") else os.environ["STUB_SETTLE"]) as f:
        print(f.read().strip())
elif "--settlements" in args:
    note()
    who = acct or "owner"
    print(json.dumps([{"ticker": f"KXMVE-{who}-H1", "title": f"history of {who}", "result": "yes", "yes": 10, "no": 0, "cost": 3.0, "fees": 0.1,
                       "revenue": 10.0, "at": int(time.time()) - 86400,
                       "legs": [{"id": "KXNBAPTS-26DEC03AAABBB-P20", "side": "yes"}, {"id": "KXNBA3PT-26DEC03AAABBB-P3", "side": "yes"}]}]))
elif "--positions" in args and script == "scan_kalshi.py" and os.environ.get("STUB_BETS"):
    note()
    try:   # the account as it is when the read begins
        with open(os.environ["STUB_BETS"]) as f:
            n = len([l for l in f if l.strip()])
    except OSError:
        n = 0
    time.sleep(float(os.environ.get("STUB_POS_SECS") or 0))
    print(json.dumps([{"ticker": f"KXMVE-{acct or 'owner'}-P{i + 1}", "contracts": 10, "cost": 3.0, "fees": 0.1, "title": "stub", "legs": []} for i in range(n)]))
elif "--sold" in args and script == "scan_kalshi.py":   # the account's combos cashed out, as given (scripts/kalshi_sold_check.js)
    note()
    print(os.environ.get("STUB_SOLD") or "[]")
elif "--positions" in args and script == "scan_kalshi.py" and os.environ.get("STUB_POS"):   # the account's open positions, as given (scripts/bet_books_e2e.js)
    note()
    print(os.environ["STUB_POS"])
elif script == "scan_polymarket.py" and ("--history" in args or "--positions" in args) and os.environ.get("STUB_POLY"):   # (scripts/bet_tags_check.js: {"history": [...], "positions": [...]})
    print(json.dumps(json.load(open(os.environ["STUB_POLY"]))["history" if "--history" in args else "positions"]))
elif script == "combo_ids.py" and "--had" in args:   # (scripts/bet_tags_check.js: of the parlays asked, the ones in STUB_HAD)
    asked = json.load(sys.stdin)
    note(had=asked)
    print(json.dumps({b: [t for t, _ in asked.get(b) or [] if t in os.environ.get("STUB_HAD", "").split(",")] for b in ("kalshi", "poly")}))
elif "--history" in args or "--positions" in args:
    note()
    print("[]")
elif "--json" in args and script == "scan_prophetx.py" and os.environ.get("STUB_PXFAIL"):   # (scripts/px_pass_log_check.js) a pass turned away
    note()
    print(json.dumps({"type": "start", "total": 4, "players": 2}), flush=True)
    sys.exit("ProphetX is refusing the quotes (403). It is rate-limiting: wait a few minutes and Fetch again.")
elif "--json" in args and arg("--league"):
    note()
    league, shard = arg("--league"), arg("--shard")
    groups = {}   # (no group of boards is asked here now: the NFL tabs aren't in the e2e)
    nba = {"nbaall": ["kalshinba3", "kalshinba", "kalshinbatri"], "polynbaall": ["kalshipolynba3", "kalshipolynba"]}
    builds = {"kalshinba3": "pts3", "kalshinba": "pairs", "kalshinbatri": "three", "kalshipolynba3": "pts3", "kalshipolynba": "pairs"}
    boards, single = groups.get(league) or nba.get(league) or ["kalshi" + league], league not in groups
    tag = lambda b: {"build": builds[b]} if b in builds else {} if single else {"board": b}   # noqa: E731
    if league in nba:
        print(json.dumps({"type": "builds", "counts": {builds[b]: [2, 2] for b in boards}}), flush=True)
    who = acct or "owner"
    now = time.time()
    for b in boards if not single else boards[:1]:   # (one board: one start, for all its rows)
        print(json.dumps(dict({"type": "start", "total": 2 * (1 if not single else len(boards)), "players": 1}, **({} if single else tag(b)))), flush=True)
    miss = None
    try:
        miss = open(os.environ["STUB_MISS"]).read().strip() if os.environ.get("STUB_MISS") else None
    except OSError:
        pass
    for b in boards:
        for i in range(2):
            key = f"{b}-{who}-{i}"
            if key == miss:   # asked by this part (its own share), no price
                print(json.dumps(dict({"type": "miss", "key": key, "why": "no maker answered"}, **({} if single else tag(b)))), flush=True)
                continue
            print(json.dumps(dict(tag(b), **{"type": "row", "key": key, "player": f"Player {who} {i}", "label": "Pts o20.5 + 3s o2.5",
                              "ev": 0.06 + i / 100, "qk": 1, "wager": 250, "j": 0.3, "slip_x": 3.6, "r": 0.3, "at": now,
                              "starts": int((now + 3 * 3600) * 1000), "event": "g1",
                              "legs": [{"stat": "pts", "side": "over", "line": 20.5, "p": 0.6, "fair": -150, "text": "Pts o20.5"},
                                       {"stat": "fg3m", "side": "over", "line": 2.5, "p": 0.5, "fair": 100, "text": "3s o2.5"}]})), flush=True)
    time.sleep(float(os.environ.get("STUB_SECS", "1")))
    for b in boards if not single else []:   # (a single board's pass: its one "done" below)
        print(json.dumps({"type": "done", "board": b, "seconds": 1}), flush=True)
    print(json.dumps({"type": "done", "quoted": 2, "priced": 2, "seconds": 1}), flush=True)
elif script == "leg_refresh.py" and "--once" in args:
    if log and os.path.exists(log + ".leghang"):   # (scripts/leg_refresh_e2e.js) a run that hangs: nothing written
        note(hang=True)
        time.sleep(20)
        sys.exit(1)
    t0 = time.time()
    d = os.environ.get("NOVIG_LIVE_DIR") or ""
    try:
        with open(os.path.join(d, "leg_watch.json")) as f:
            watch = json.load(f).get("legs") or {}
    except (OSError, ValueError):
        watch = {}
    moves = {}
    if os.environ.get("STUB_LEGFV"):
        try:
            with open(os.environ["STUB_LEGFV"]) as f:
                moves = json.load(f)
        except (OSError, ValueError):
            moves = {}
        note(watch=watch, t=t0)
    books = moves.pop("__books__", {}) if isinstance(moves.get("__books__"), dict) else {}   # (scripts/live_fv_check.js: leg_fv.json "books")
    legs = {k: v for k, v in moves.items() if k in watch}
    if os.environ.get("STUB_LEGFV"):
        tmp = os.path.join(d, "leg_fv.json.stub.tmp")
        with open(tmp, "w") as f:
            json.dump({"at": t0, "legs": legs, "src": {k: "kalshi+novig" for k in legs},
                       "books": {k: v for k, v in books.items() if k in legs}}, f)
        os.replace(tmp, os.path.join(d, "leg_fv.json"))
    time.sleep(float(os.environ.get("STUB_LEGSECS") or 0))   # a slow run: the server must not start another meanwhile
    print(json.dumps({"type": "done", "legs": len(watch), "priced": len(legs), "props": len(legs), "lines": 0,
                      "left": len(watch) - len(legs), "started": 0, "seconds": 0.01, "timed_out": False, "errors": []}))
elif "--leg-fair" in args and os.environ.get("STUB_LEGFAIR"):   # (scripts/kalshi_extra_leg_check.js) every market at this fair, Yes side
    legs = json.load(sys.stdin)
    note(legfair=[L.get("id") for L in legs])
    p = float(os.environ["STUB_LEGFAIR"])
    print(json.dumps([{"id": L.get("id"), "p": p if L.get("yes", True) else 1 - p, "width": 0.01} for L in legs]))
elif script == "live_odds.py" and os.environ.get("STUB_ODDS"):   # (scripts/bet_tracker_check.js: every live leg at it, what was asked noted)
    legs = json.load(sys.stdin)
    note(odds=legs)
    print(json.dumps([{"id": L.get("id") or "KX-FOUND", "p": float(os.environ["STUB_ODDS"]), "width": 0.02} for L in legs]))
elif "--review" in args and os.environ.get("STUB_REVIEW"):
    rows = json.load(sys.stdin)
    note(review=[c.get("key") for c in rows])
    out = []
    for c in rows:
        o = {"key": c.get("key"), "j": c["j"], "legs": [{"p": L["p"], "read": True} for L in c["legs"]], "at": time.time()}
        if c.get("was"):   # the same r at the legs when bet: a two-leg row's joint scaled as scan.was_joint's own would be close enough here
            o["j0"] = c["j"] * c["was"][0] * c["was"][1] / (c["legs"][0]["p"] * c["legs"][1]["p"])
        out.append(o)
    print(json.dumps(out))
else:
    print("{}")
