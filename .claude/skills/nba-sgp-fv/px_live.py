#!/usr/bin/env python3
"""ProphetX's single-line order books, kept current over its websocket, so its book counts in a leg's fair value
beside Novig's, Kalshi's and Polymarket's (Max, 12-24: "Let's add prophetX to FVs").

  python3 px_live.py --status        # what the feed last wrote: state, why, markets

It runs inside px_list.py --stream (server.js starts that with the ProphetX keys), not as a process of its own: the
two share one login and the lists px_list reads each minute. PX_LIVE=0 turns it off; the lists go on.

From 12-5 to 12-24 ProphetX's book never priced a leg: it was read off lists up to a minute old, with no size a taker
could trust. This has both: the websocket sends a market's whole book each time it changes, and each offer says the
dollars a taker can put on it now ("value").

How it works (docs.prophetx.co, "Integration with Websockets" and "Market Selections"):
  1. GET /websocket/connection-config gives the host and key; the socket speaks Pusher's protocol.
  2. POST /v4/mm/websocket names the channels wanted and gives each one's signature: one channel a game for its lines,
     halves and quarters ("event"), one a game and sub-type for props and team totals ("event_subtype"). A socket holds
     so many channels (channel_limit in the answer), so they are split across sockets of PX_LIVE_CHANNELS (300).
  3. Nothing is sent on subscribing: the books start from the list px_list.py reads next (the first list asked for
     again as soon as the channels are up). After that each message replaces the book of its strike, and each minute's
     list corrects what a message missed and takes off what has left the listing.

A book counts only while all of these hold, so none is ever written as live and frozen (Kalshi's, 12-13):
  - its channel is subscribed on a socket that is up (ProphetX's health_check comes every 5 s; nothing for 30 s, and the
    socket is made again);
  - it was read, on a list begun or by a message sent, after that channel was subscribed;
  - a list named it within PX_LIVE_UNREAD_S (300);
  - its market is trading (the tournament channel says when one stops).
With the websocket down or refused the feed says "down" and ProphetX is in no fair: a list a minute old is not enough.

Left out: a game line that can tie (a spread of 3, a total of 220, the first half's two-way moneyline). Since 12-16
ProphetX pays such a tie at $0.50 a contract where Novig gives the stake back, so its price is not the same bet's.
Player props still push, as Novig's. A game's own moneyline is kept (an NFL tie is 1 game in 400).

Each strike is written under both of its ids: ProphetX names a side, not a market (the Over's id, the Under's id), so
the Under's id is the same book turned round, and a leg is always "Yes" on its own id.

Files, beside the other feeds' (novig.live_dir(); live_books.py has the format and the reader):
  prophetx_live.json, prophetx_live_index.<gen>.json, prophetx_live_status.json
"""
import base64
import glob
import json
import os
import sys
import threading
import time
import urllib.parse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import depth  # noqa: E402  each side walked to $1,000
import novig  # noqa: E402  norm, live_dir
import scan_prophetx as X  # noqa: E402  the key, the markets' names
import sgp  # noqa: E402  prob
from novig_live import WS, Closed, UpgradeRefused, _num, now_ms  # noqa: E402  (Novig's feed: the same websocket client)

BOOK = "prophetx"
CHANNELS = 300        # channels a socket (PX_LIVE_CHANNELS); ProphetX's own limit is in its answer (400 in its docs)
UNREAD_S = 300.0      # a book no list has named for this long is dropped (PX_LIVE_UNREAD_S)
START_S = 180.0       # still starting after this long is down: a pass waits for a feed that is starting, not for one that never comes
SILENT_S = 30.0       # nothing at all on a socket for this long, a ping of ours unanswered in it: made again
SPORT = {str(X.NBA): "nba", str(X.NFL): "nfl", str(X.NHL): "nhl"}   # the tournaments whose props are indexed by player
# a player's market: {sport: {ProphetX's sub-type: (stat, what the market's name ends with)}}
PROPS = {"nba": X.NBA_PUB_SUB, "nfl": X.NFL_SUB, "nhl": dict(X.NHL_SUB, player_total_saves=("sv", " Total Saves"))}
# the game lines any board or fair reads, every sport's together
LINES = (set(X.NFL_GAME_SUB) | set(X.NBA_GAME_SUB) | set(X.NHL_GAME_SUB) | set(X.CFB_SUB) | set(X.PX_Q1_SUB)) - {"first_half_moneyline"}


def on():
    return os.environ.get("PX_LIVE") != "0" and X._keys()


def own_channel(sub):
    """Whether a sub-type has a channel of its own (props, team totals), or rides its game's (the game's lines, its
    halves and quarters)."""
    return sub.startswith(("player_", "team_", "to_score")) or "team_total" in sub


def offers(side):
    """[(a taker's price as a chance, dollars a taker can put on it)] of one outcome's offers, either shape (a list's
    "odds" / "stake", a message's "price" / "quantity"). "value" is those dollars; without it, the makers' dollars
    turned to the taker's side (quantity x p / (1 - p)). ProphetX's placeholders (scan_prophetx.DUST) are left out."""
    out = []
    for o in side or []:
        am = o["odds"] if "odds" in o else X.odds_of(o.get("price"))
        if am is None or am <= X.DUST:
            continue
        p = sgp.prob(am)
        if not 0 < p < 1:
            continue
        v = o.get("value")
        if v is None:
            q = o.get("quantity") if o.get("quantity") is not None else o.get("stake")
            v = float(q or 0) * p / (1 - p)
        if float(v) > 0:
            out.append((p, float(v)))
    return out


def top(yes, no):
    """(Yes bid, Yes ask, size) of a strike off the two outcomes' offers, as every feed gives a book (depth.two_sided).
    An offer on one outcome at p for v dollars is a resting bid of v / p contracts at 1 - p on the other."""
    bids = lambda other: [(1 - p, v / p) for p, v in other]   # noqa: E731
    return depth.two_sided(bids(no), bids(yes))


def strikes(m):
    """[(line, outcome, outcome, offers, offers)] of a market in the public shape: each line with its two outcomes."""
    groups = [m] if m.get("outcomes") else m.get("marketLines") or []
    for g in groups:
        oc, sel = g.get("outcomes") or [], g.get("selections") or []
        if len(oc) != 2 or not all(o.get("lineID") for o in oc) or oc[0]["lineID"] == oc[1]["lineID"]:
            continue
        # (each side's offers by its outcome's id, as scan_prophetx._two reads them; an empty side has none)
        by = {s[0].get("id"): s for s in sel if s}
        yield oc[0], oc[1], by.get(oc[0]["id"]), by.get(oc[1]["id"])


class Feed:
    """The books, the files and the sockets. take() is called by px_list.py with each list it reads."""

    def __init__(self, out_dir):
        self.dir = out_dir
        self.lock, self.stop = threading.RLock(), threading.Event()   # (R: px_list.py's signal handler closes it from inside take())
        self.again = threading.Event()   # a list is wanted now (px_list.py's loop waits on it)
        # A strike's book by its first outcome's id: {"ids": (id, id), "off": [offers, offers], "at": when what it holds
        # was read, "seen": when a list last named it, "ch": its channel, "mid", "eid", "part", "starts", "top", "t", "chg", "seq"}
        self.books, self.side = {}, {}   # side: an outcome's id -> (its book's key, 0 or 1)
        self.shut = {}                   # market (event, id) or strike id -> when ProphetX said it stopped trading
        self.want = {}                   # channel -> starts ms: ("event", "18756") or ("event_subtype", "18756:player_total_points")
        self.tours, self.props = {}, {}
        self.conns, self.cap = [], max(1, int(_num("PX_LIVE_CHANNELS", CHANNELS)))
        self.idx, self.state, self.why, self.written = None, "connecting", None, 0.0
        self.starting = None             # since when it has been "connecting" (s)
        self.began = 0.0                 # when the last list read was begun
        self.moved = None                # when the websocket last sent a strike's book (ms): the status file's
        gens = [int(g) for g in (os.path.basename(f).split(".")[1] for f in glob.glob(self.path("prophetx_live_index.*.json"))) if g.isdigit()]
        self.gen = self.gen0 = max(gens or [0])

    # -- files (as kalshi_live.py writes its own)
    def path(self, name):
        return os.path.join(self.dir, name)

    def _write(self, name, obj):
        tmp = self.path(f".{name}.{os.getpid()}.{threading.get_ident()}.tmp")
        with open(tmp, "w") as f:
            json.dump(obj, f, separators=(",", ":"))
        os.replace(tmp, self.path(name))

    def write_index(self, idx):
        self.gen += 1
        self._write(f"prophetx_live_index.{self.gen}.json", dict(idx, gen=self.gen))
        for f in glob.glob(self.path("prophetx_live_index.*.json")):   # (the one before is kept for a reader mid-read)
            g = os.path.basename(f).split(".")[1]
            if g.isdigit() and int(g) < self.gen - 1:
                try:
                    os.remove(f)
                except OSError:
                    pass
        self.idx = idx

    def live_books(self):
        """[(ids, top, changed ms)]: the books that may price a leg now (the rules at the top of this file)."""
        now, nms = time.time(), now_ms()
        unread = _num("PX_LIVE_UNREAD_S", UNREAD_S)
        with self.lock:
            up = {}
            for c in self.conns:
                if c.up:
                    up.update(c.subbed)
            todo = [b for b in self.books.values() if b["starts"] > nms and b["ch"] in up and b["at"] >= up[b["ch"]]
                    and now - b["seen"] <= unread and (str(b["eid"]), str(b["mid"])) not in self.shut
                    and not any(i in self.shut for i in b["ids"])]
            for b in todo:
                if b["chg"]:
                    tp = top(*b["off"])
                    b["chg"] = False
                    if tp != b["top"]:
                        b["top"], b["t"] = tp, nms
            # (a side with nothing on it prices nothing: not written)
            return [(b["ids"], b["top"], b["t"]) for b in todo if b["top"][2] is not None], up

    def write_live(self):
        books, up = self.live_books()
        with self.lock:
            if not self.stop.is_set():
                conns = [c for c in self.conns]
                down = next((c.why for c in conns if c.why), None)
                # live once a list has been read under the channels (or a list has no game to watch); until then it is
                # still starting, and a pass waits for it (live_books.wait_live)
                read = self.began >= max(up.values()) if up else bool(self.began) and not self.want
                if up and books or read:
                    self.state, self.why = "live", None
                elif up or not down:
                    self.state, self.why = "connecting", None
                else:
                    self.state, self.why = "down", down
                self.starting = (self.starting or time.time()) if self.state == "connecting" else None
                if self.starting and time.time() - self.starting > START_S:
                    self.state, self.why = "down", ("no list of ProphetX's markets has been read" if not self.began else
                                                    "ProphetX confirmed no channel" if not up else "no list read under the channels")
            mine = self.gen > self.gen0
            head = {"book": BOOK, "gen": self.gen if mine else 0, "index": f"prophetx_live_index.{self.gen}.json" if mine else None,
                    "at": round(time.time(), 2), "state": self.state, "why": self.why, "watched": len(self.books),
                    "channels": sum(len(c.subbed) for c in self.conns if c.up), "of": len(self.want), "moved": self.moved, "pid": os.getpid()}
        m = {}
        if head["state"] == "live":
            for ids, tp, at in books:
                r = depth.row(tp)
                m[ids[0]] = r[:3] + [at] + r[3:]
                bid, ask = depth.flip(tp[0], tp[1])   # the other outcome's id: the same book turned round
                r = depth.row((bid, ask, tp[2]))
                m[ids[1]] = r[:3] + [at] + r[3:]
        self._write("prophetx_live.json", dict(head, n=len(books), m=m))
        self._write("prophetx_live_status.json", dict(head, n=len(books)))
        self.written = time.time()
        if up and not books and not read:
            self.again.set()   # (the books start from a list read under the channels: ask for it now)

    # -- the lists
    def take(self, tid, began, games):
        """One tournament's list as px_list.py read it (scan_prophetx.pub_games' rows), begun at `began` (s): its books
        merged under any message newer than that, its channels wanted, its players indexed."""
        tid, now, nms, self.began = str(tid), time.time(), now_ms(), began
        sport, chans, props, named = SPORT.get(tid), {}, {}, set()
        with self.lock:
            for starts, eid, _, _, markets in games:
                if starts <= nms:
                    continue
                for m in markets or []:
                    sub, mid = m.get("subType"), m.get("id")
                    prop = PROPS.get(sport, {}).get(sub)
                    if (not prop and sub not in LINES) or m.get("status") != "active":
                        continue
                    ch = ("event_subtype", f"{eid}:{sub}") if own_channel(sub) else ("event", str(eid))
                    who = novig.norm(m["name"][:-len(prop[1])]) if prop and (m.get("name") or "").endswith(prop[1]) else None
                    for a, b, oa, ob in strikes(m):
                        ln = abs(float(a.get("line") or 0))
                        if not prop and ln and ln.is_integer():
                            continue   # a tie pays half here, and is no bet on Novig
                        # the Over (a Yes) first: the index names it
                        if b["id"] in (X.OVER, X.YES) and {a["id"], b["id"]} in ({X.OVER, X.UNDER}, {X.YES, X.NO}):
                            a, b, oa, ob = b, a, ob, oa
                        k = a["lineID"]
                        named.add(k)
                        cur = self.books.get(k)
                        new = [offers(oa), offers(ob)]
                        if cur is None or cur["ids"] != (a["lineID"], b["lineID"]):
                            cur = self.books[k] = {"ids": (a["lineID"], b["lineID"]), "off": new, "at": began, "top": None, "t": nms,
                                                   "chg": True, "seq": 0}
                            self.side[a["lineID"]], self.side[b["lineID"]] = (k, 0), (k, 1)
                        elif cur["at"] < began:   # (a message since the list was begun is the newer read)
                            cur["at"] = began
                            if cur["off"] != new:
                                cur["off"], cur["chg"] = new, True
                        cur.update(seen=now, ch=ch, mid=mid, eid=eid, part=tid, starts=starts)
                        chans[ch] = starts
                        # listed as trading on a list begun after it was said to have stopped: it is back
                        for x in ((str(eid), str(mid)), a["lineID"], b["lineID"]):
                            if x in self.shut and self.shut[x] < began:
                                del self.shut[x]
                        if who:
                            line = 0.5 if prop[0] in ("dd", "g", "td") else float(a.get("line") or 0)
                            props.setdefault(who, {}).setdefault((starts, str(eid)), []).append((prop[0], str(float(line)), k))
            for k in [k for k, b in self.books.items() if b["part"] == tid and k not in named or b["starts"] <= nms]:
                for i in self.books.pop(k)["ids"]:   # left the listing, or its game is on
                    self.side.pop(i, None)
            self.tours[tid] = chans
            self.want = {c: s for part in self.tours.values() for c, s in part.items() if s > nms}
            if sport:
                # one game a player, the soonest, as the other feeds': tomorrow's line never answers for tonight's leg
                got = {}
                for who, by in props.items():
                    for stat, line, k in sorted(by[min(by)]):
                        got.setdefault(who, {}).setdefault(stat, {})[line] = k
                self.props[sport] = got
            idx = {"props": {s: self.props.get(s, {}) for s in PROPS},
                   "starts": {i: b["starts"] for k, b in sorted(self.books.items()) for i in b["ids"]}}
        if idx != self.idx:
            self.write_index(idx)

    # -- the messages
    def message(self, body):
        """One v2.market_selections: the whole book of one strike."""
        self.moved = now_ms()
        info = body.get("info") or {}
        ids, off = [], []
        for side in info.get("selections") or []:
            side = [x for x in (side if isinstance(side, list) else [side]) if isinstance(x, dict)]
            if side and side[0].get("strike_id"):
                ids.append(side[0]["strike_id"])
                off.append(offers(side))
        if len(ids) != 2:
            return
        seq = info.get("sequence_number") or 0
        with self.lock:
            a, b = self.side.get(ids[0]), self.side.get(ids[1])
            if not a or not b or a[0] != b[0] or a[1] == b[1]:
                return   # a strike no list has named yet: the next list brings it
            cur = self.books[a[0]]
            if isinstance(seq, (int, float)) and seq < cur["seq"]:
                return
            new = off if a[1] == 0 else off[::-1]
            cur["seq"], cur["at"] = seq, time.time()
            if cur["off"] != new:
                cur["off"], cur["chg"] = new, True

    def status(self, kind, op, body):
        """A market (kind "market") or a strike ("market_strike") that stopped trading (op "d"), or trades again."""
        info = body.get("info") or {}
        key = (str(info.get("sport_event_id") or body.get("sport_event_id")), str(info.get("id"))) if kind == "market" else info.get("strike_id")
        if not key:
            return
        with self.lock:
            if op == "d" or str(info.get("status") or "active") != "active":
                self.shut[key] = time.time()
            else:
                self.shut.pop(key, None)

    # -- the sockets
    def share(self):
        """Each wanted channel given to a socket, one it already has kept there; a new socket where they are full."""
        with self.lock:
            left = dict(self.want)
            for c in self.conns:
                c.mine = {ch for ch in c.mine if ch in left}
                for ch in c.mine:
                    left.pop(ch)
            for ch in sorted(left):
                c = next((c for c in self.conns if len(c.mine) < self.cap), None)
                if c is None:
                    c = Conn(self, len(self.conns))
                    self.conns.append(c)
                    c.thread = threading.Thread(target=c.run, daemon=True)
                    c.thread.start()
                c.mine.add(ch)

    def run(self):
        """The writer: the file each second. On a thread px_list.py starts; it calls share() after each of its reads."""
        while not self.stop.is_set():
            try:
                if time.time() - self.written >= 1.0:
                    self.write_live()
            except Exception as e:  # noqa: BLE001  (the next second tries again; a file not written goes stale and isn't read)
                print(f"px_live: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
            self.stop.wait(0.2)

    def close(self):
        self.stop.set()
        for c in self.conns:
            c.shut()
        with self.lock:
            self.state, self.why = "down", "stopped"
        try:
            self.write_live()
        except OSError:
            pass


class Conn:
    """One socket and its share of the channels. Mended on its own; the others go on."""

    def __init__(self, feed, i):
        self.feed, self.i, self.thread, self.ws = feed, i, None, None
        self.mine = set()     # the channels it should hold
        self.subbed = {}      # the ones ProphetX has confirmed -> when (s)
        self.up, self.why, self.names, self.asked, self.odd = False, None, {}, set(), 0
        self.tours = set()

    def log(self, text):
        print(f"px_live[{self.i}]: {text}", file=sys.stderr, flush=True)

    def shut(self):
        ws = self.ws
        if ws is not None:
            try:
                ws.close()
            except OSError:
                pass

    def send(self, event, data):
        self.ws.send_json({"event": event, "data": data})

    def register(self, sid, chans, tours):
        """ProphetX's signatures for these channels ({"data": ...}). A socket already full is Closed: a new one starts
        from nothing. One full from its first registration: fewer channels a socket from now on."""
        subs = [{"type": t, "ids": sorted(i for k, i in chans if k == t)} for t in ("event", "event_subtype")]
        subs = [s for s in subs if s["ids"]] + ([{"type": "tournament", "ids": sorted(tours)}] if tours else [])
        try:
            j = X.get("/v4/mm/websocket", _body={"socket_id": sid, "service": "pusher", "subscriptions": subs},
                      _headers={"X-CFTC-Terminology": "true"}, _whole=True)
        except X.Refused as e:
            said = json.dumps(e.body)[:200] if e.body else ""
            if "exceed_subscription_count" in said and not self.subbed:
                self.feed.cap = max(20, self.feed.cap // 2)
                with self.feed.lock:   # (the rest go to other sockets: Feed.share)
                    self.mine = set(sorted(self.mine)[:self.feed.cap])
            raise Closed(f"ProphetX refused the registration ({e.status}): {said}")
        d = (j or {}).get("data") or {}
        lim = d.get("channel_limit")
        if isinstance(lim, int) and 0 < lim < self.feed.cap:
            self.feed.cap = lim
        if d.get("rejected"):
            self.log(f"channels refused: {json.dumps(d['rejected'])[:300]}")
        return d

    def sync(self, sid, first=False):
        """The channels ProphetX has made to match this socket's share."""
        with self.feed.lock:
            mine, tours = set(self.mine), set(self.feed.tours) if self.i == 0 else set()
        gone = [n for n, ch in self.names.items() if ch not in mine]
        for n in gone:
            self.send("pusher:unsubscribe", {"channel": n})
            with self.feed.lock:
                self.subbed.pop(self.names.pop(n), None)
        self.asked &= mine
        if not first and not (mine - self.asked) and tours <= self.tours:
            return
        d = self.register(sid, mine, tours)
        new = mine - self.asked
        self.asked, self.tours = mine, tours
        if first:
            au = d.get("authenticated") or {}
            if au.get("auth"):
                self.send("pusher:signin", {"auth": au["auth"], "user_data": au.get("user_data") or ""})
        for c in d.get("authorized_channel") or []:
            name, sc = c.get("channel_name"), c.get("scope") or {}
            if not name or not c.get("auth"):
                continue
            if sc.get("event_id") is not None:
                ch = ("event_subtype", f"{sc['event_id']}:{sc['sub_type']}") if sc.get("sub_type") else ("event", str(sc["event_id"]))
                if ch not in new or name in self.names:
                    continue
                self.names[name] = ch
            elif not first:   # the private channel (the health check) and the broadcast one: once a socket
                continue
            self.send("pusher:subscribe", {"channel": name, "auth": c["auth"]})

    def on(self, msg):
        ev, data = msg.get("event"), msg.get("data")
        if ev == "pusher:ping":
            self.send("pusher:pong", {})
        elif ev == "pusher_internal:subscription_succeeded":
            ch = self.names.get(msg.get("channel"))
            if ch:
                with self.feed.lock:
                    self.subbed[ch] = time.time()
        elif ev in ("pusher:error", "pusher:subscription_error", "pusher_internal:subscription_error"):
            if self.odd < 10:
                self.odd += 1
                self.log(f"ProphetX said {json.dumps(msg)[:300]}")
        elif isinstance(ev, str) and not ev.startswith("pusher"):
            env = json.loads(data) if isinstance(data, str) else data or {}
            kind = env.get("change_type")
            if ev == "v2.market_selections" or kind in ("market", "market_strike"):
                body = json.loads(base64.b64decode(env.get("payload") or "e30="))
                if ev == "v2.market_selections":
                    self.feed.message(body)
                else:
                    self.feed.status(kind, env.get("op"), body)

    def session(self):
        cfg = X.get("/websocket/connection-config", _whole=True) or {}
        cfg = cfg.get("data") if isinstance(cfg.get("data"), dict) else cfg
        host, key = str(cfg.get("ws_host") or ""), cfg.get("key")
        if not host or not key:
            raise Closed("ProphetX's connection-config named no host or key")
        base = os.environ.get("PX_WS_URL") or (host if "://" in host else "wss://" + host)
        self.ws = ws = WS(f"{base}/app/{urllib.parse.quote(str(key))}?protocol=7&client=nba-sgp-fv&version=1.0", {})
        raw = ws.recv(timeout=20)
        hello = json.loads(raw) if raw else {}
        if hello.get("event") != "pusher:connection_established":
            raise Closed(f"no greeting from ProphetX: {str(raw)[:200]}")
        d = hello.get("data")
        sid = (json.loads(d) if isinstance(d, str) else d or {}).get("socket_id")
        self.names, self.asked, self.tours, self.odd = {}, set(), set(), 0
        self.sync(sid, first=True)
        with self.feed.lock:
            self.up, self.why = True, None
        self.log(f"connected: {len(self.names)} channels asked for")
        last = looked = time.time()
        while not self.feed.stop.is_set():
            raw = ws.recv(timeout=5.0)
            now = time.time()
            if raw is not None:
                last = now
                try:
                    self.on(json.loads(raw))
                except (ValueError, KeyError, TypeError, AttributeError) as e:   # one message not in its shape: the next list has the book
                    if self.odd < 10:
                        self.odd += 1
                        self.log(f"a message was not read ({type(e).__name__}: {e}): {str(raw)[:200]}")
            elif now - last > SILENT_S:
                raise Closed(f"nothing from ProphetX in {SILENT_S:.0f} s")
            else:
                self.send("pusher:ping", {})
            if now - looked > 2:
                looked = now
                self.sync(sid)

    def run(self):
        wait = 5.0
        while not self.feed.stop.is_set():
            t0 = time.time()
            try:
                self.session()
            except UpgradeRefused as e:
                why = f"ProphetX refused the websocket: {e.code} {e.body.strip()[:160]}".strip()
            except (Closed, OSError, SystemExit) as e:
                why = str(e).replace("Novig", "ProphetX")[:240]
            except Exception as e:  # noqa: BLE001  an answer not in the shape its docs give: said, and tried again
                why = f"{type(e).__name__}: {e}"[:240]
            else:
                break
            self.shut()
            with self.feed.lock:   # every book on it out till its channel is back and a list has been read since
                self.up, self.why, self.subbed = False, why, {}
            if self.feed.stop.is_set():
                break
            self.log(why)
            if time.time() - t0 > 120:
                wait = 5.0
            self.feed.stop.wait(wait)
            wait = min(300.0, wait * 2)


def main():
    try:
        j = json.load(open(os.path.join(novig.live_dir(), "prophetx_live_status.json")))
    except (OSError, ValueError) as e:
        print(f"no feed file in {novig.live_dir()}: {e}")
        return 1
    j["age_s"] = round(time.time() - (j.get("at") or 0), 1)
    print(json.dumps(j, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
