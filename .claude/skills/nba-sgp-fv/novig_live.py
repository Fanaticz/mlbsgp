#!/usr/bin/env python3
"""Novig's live order books, kept current over its websocket (GET /v3/ws), for every script on the server.

  python3 novig_live.py --stream        # run the feed (server.js starts it when a read key is set)
  python3 novig_live.py --status        # what the feed last wrote: state, markets, which boards it covers

Why (Max, 12-4: "Let's use websocket"): the scanners read Novig's leg prices from the public catalog, once at
the start of a pass and again for a slip that priced above fair, so a leg can be minutes old by the time its slip
is quoted. The feed holds each watched market's best bid on each side as Novig changes it. novig.catalog()
answers from it, with no catalog request, when it covers what was asked; otherwise it reads the catalog as before.
It does NOT make slip quotes faster: those are still Novig's keyless parlay quote, 10 at once then 1 a second.

The key: the websocket takes a `trading` or `trading::read` key (docs.novig.com/api/streaming/connection). A
read key can watch books but never place or cancel. scripts/novig_read_key.py makes one from the management key.
  NOVIG_READ_KEY_ID   the key's UUID (Novig-Key-Id)
  NOVIG_READ_KEY      its private half: the PKCS#8 PEM, or that PEM in base64 on one line (NOVIG_READ_KEY_FILE: a path)

What it watches: the open pregame markets of NOVIG_STREAM_LEAGUES (default NBA,NHL,NFL,NCAAB,NCAAF; the two
college leagues since 12-13, in whatever room the pro leagues leave), the market types the scanners use, up to the
connection's cap (GET /v3/limits maxWatchedMarkets, 8,192 at the base tier) times NOVIG_STREAM_CONNS (4) connections
(12-20: the cap is a connection's, so two hold twice the markets; Feed.conns, share, more). First the markets the boards' legs are
on, in every league (leg_watch.json, which server.js writes each minute: Feed.board_legs; 12-19). Then, in the room
left, a whole (league, market type) at a time, the leagues in that order: the groups watched last minute that still
fit before any new one. "cover" lists only the groups watched whole; a board's market of another group is watched
by itself ("held" in the status file) and readers take it a market at a time (novig.live_over, live_where).
The `book` channel since 12-10 (every resting order, 16 tokens a market; NOVIG_BOOK=0: `bbo`, the best bid of each
outcome, which is what the catalog gives, 8 tokens): a leg is priced off each side walked to $1,000 (depth.py; Max,
12-10: "But a big wall sitting at under? We are counting that."). The tokens to subscribe: the `stream` bucket, 512 at 32 a second at the base tier, is kept here). The market list is read again
from the catalog every NOVIG_STREAM_REFRESH_S (60): new markets are added, closed ones dropped.

Files, beside the boards (NOVIG_LIVE_DIR, else NBA_DATA_DIR, else the temp dir), written whole and renamed:
  novig_live_markets.<gen>.json  {"gen", "leagues": {league: [catalog items]}}   a new one when the market list changes
  novig_live.json        {"gen", "markets": that file's name, "at", "state", "cover",
                          "m": {market id: [changed ms, {outcome id: [price, qty]}, {outcome id: [[price, qty], ...]}]}}
                         (the third, off the book channel: each outcome's bids walked to LEG_DEPTH_USD, best first)
                         every second (a heartbeat when nothing changed). A reader takes it only while "at" is under
                         NOVIG_LIVE_MAX_AGE_S (10) old, with the markets file it names. A market in that file and not
                         in "m" has gone (closed, started) since the list was written, or has missed a message
                         and waits for its snapshot (GAP_SERVE_S): a reader takes the catalog's for it.
                         "held": the boards' markets watched one by one; "board": all of the boards' markets found;
                         "past": {league: [market types]} left past the cap.
                         "conns": the connections open; "room": the markets they can watch together.
                         "moved": when Novig last sent a change of a market (ms), its own doing (Feed.quiet).
  novig_live_status.json  novig_live.json without "m", for the server's Scanner page
"""
import base64
import glob
import hashlib
import json
import os
import random
import socket
import ssl
import struct
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import depth  # novig_qty: Novig's qty in contracts (same folder)

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

HOST = os.environ.get("NOVIG_HOST", "https://api.novig.com")
# Market types the scanners read (novig.ALL_TYPES and the game lines in scan.py, scan_kalshi.py, scan_books.py).
GAME_LINES = ("MONEY", "SPREAD", "TOTAL", "TEAM_TOTAL", "MONEY_1H", "SPREAD_1H", "TOTAL_1H", "TEAM_TOTAL_1H")
GONE = {"START", "GOLIVE", "CLOSE", "GRADE", "END"}   # lifecycle kinds after which a market is not open pregame
# The leagues watched, in this order (NOVIG_STREAM_LEAGUES overrides). The college leagues came last on 12-13 (Max:
# "Can you double check Novig has no live cbb?"): Novig lists them in the same catalog and its websocket takes any
# market by id, the feed simply never asked for them, so a CBB or CFB leg moved only on the once-a-minute refresh.
# Last, they take only the room under the cap the pro leagues leave (whole groups, larger first), so nothing that
# was watched before is dropped for them.
DEFAULT_LEAGUES = "NBA,NHL,NFL,NCAAB,NCAAF"
OLD_LIST_S = 600   # an earlier run's market list is removed once this old (write_markets)
BAD_S = 600   # a market the websocket refused (MARKET_NOT_FOUND): not asked for again for this long
# A market that missed a message (a seq gap) keeps its old bids until its snapshot comes. It is served that long and
# no longer (12-19 audit: a gapped market sat frozen in the file while the main loop was busy subscribing, and
# novig.live_where gave its old bids as live). Past this it is left out of the file's "m" and its group out of "cover",
# so a reader takes the catalog's for it; it is back with its snapshot.
GAP_SERVE_S = 5.0
# A connection that answers pings and sends no change of any market (12-28, Max: "Fix all", on "I'd reconnect a silent
# feed and drop its books until it's back"). recv()'s time limit starts again with every Ping, so such a one was never
# ended and its books were served as live, frozen. Kalshi's feed has had this guard since 12-13 (Conn.quiet).
QUIET_S = 300.0     # no change on a connection's markets this long: asked whether one was missed (NOVIG_LIVE_QUIET_S; 0: never; Feed.quiet)
QUIET_MIN = 50      # with fewer markets than this on it, five minutes with no change can be a quiet night: left alone
QUIET_ASK = 30      # the markets asked for (16 tokens each, under the bucket's 512)
WATCH = "leg_watch.json"   # the legs the boards hold (server.js nvLegRefresh, once a minute; leg_refresh.py's docstring)
SPORT_LEAGUE = {"nba": "NBA", "nfl": "NFL", "nhl": "NHL", "cbb": "NCAAB", "cfb": "NCAAF"}   # a board's sport -> Novig's league


def channel():
    """"book" (every resting order, 16 tokens a market: each side walked to LEG_DEPTH_USD, depth.py; Max, 12-10), or
    "bbo" (the best bid alone, 8 tokens, as before) with NOVIG_BOOK=0."""
    return "bbo" if os.environ.get("NOVIG_BOOK") == "0" else "book"


def cost():
    return 16 if channel() == "book" else 8


def from_orders(orders):
    """({outcome id: [best price, contracts there]}, {outcome id: [[price, contracts], ...]}) of a market's resting
    orders ({order id: [outcome id, price, contracts]}): the best bid of each outcome as the bbo channel gives it, and
    its levels walked to LEG_DEPTH_USD (depth.levels_to), all the file keeps of the book."""
    import depth
    by = {}
    for o, p, q in orders.values():
        if q > 0:
            by.setdefault(o, {})
            by[o][p] = by[o].get(p, 0.0) + q
    bids, lv = {}, {}
    for o, at in by.items():
        best = max(at, key=float)
        q = at[best]
        bids[o] = [best, int(q) if q == int(q) else q]
        lv[o] = depth.levels_to([(float(p), q) for p, q in at.items()])
    return bids, lv


def usd_of(orders):
    """{outcome id: dollars} of a market's resting orders: what a taker could stake against each outcome's bids, the
    whole book within reach (depth.side_usd), not stopped at LEG_DEPTH_USD as the levels are. For the play rating."""
    import depth
    by = {}
    for o, p, q in orders.values():
        if q > 0:
            by.setdefault(o, []).append((float(p), q))
    return {o: depth.side_usd(v) for o, v in by.items()}


def _num(name, dflt):
    try:
        v = float(os.environ.get(name) or dflt)
        return v if v > 0 else dflt
    except ValueError:
        return dflt


def now_ms():
    return int(time.time() * 1000)


# ---------------------------------------------------------------------------------------------------- signing
# NOVIG-V3 (docs.novig.com/api/signing): six lines joined by LF, signed with the key's Ed25519 or P-256 half.
# Checked against Novig's published vectors (scripts/novig_live_check.py, fixtures/novig_signing_vectors.json).

_UNRESERVED = set(b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")


def _pct_decode(part):
    """Only %XX with two hex digits decodes; anything else (a bare +, a stray %) stays as it is."""
    raw, out, i = part.encode(), bytearray(), 0
    while i < len(raw):
        h = raw[i + 1:i + 3]
        if raw[i] == 0x25 and len(h) == 2 and all(c in b"0123456789abcdefABCDEF" for c in h):
            out.append(int(h, 16))
            i += 3
            continue
        out.append(raw[i])
        i += 1
    return bytes(out)


def _pct_encode(b):
    return "".join(chr(c) if c in _UNRESERVED else "%%%02X" % c for c in b)


def canonical_query(raw):
    """The canonical query: split on &, each pair at its first =, %XX decoded (a + stays a +), re-encoded with
    only ALPHA DIGIT - . _ ~ kept, sorted by name then value, joined by &."""
    pairs = []
    for p in (raw or "").split("&"):
        if not p:
            continue
        k, _, v = p.partition("=")
        pairs.append((_pct_encode(_pct_decode(k)), _pct_encode(_pct_decode(v))))
    pairs.sort(key=lambda kv: (kv[0].encode(), kv[1].encode()))
    return "&".join(f"{k}={v}" for k, v in pairs)


def string_to_sign(ts, method, path, query="", body=b""):
    if isinstance(body, str):
        body = body.encode()
    return "\n".join(["NOVIG-V3", str(ts), method.upper(), path, canonical_query(query),
                      hashlib.sha256(body or b"").hexdigest()])


def load_key(text):
    """A private key from PEM text, or from that PEM in base64 on one line (an env var that won't take newlines),
    or with literal \\n for its newlines."""
    from cryptography.hazmat.primitives.serialization import load_pem_private_key
    t = (text or "").strip()
    if "BEGIN" not in t:
        try:
            t = base64.b64decode(t).decode()
        except (ValueError, UnicodeDecodeError):
            raise ValueError("NOVIG_READ_KEY is neither a PEM nor a base64 PEM")
    t = t.replace("\\n", "\n")
    return load_pem_private_key(t.encode(), None)


def sign(key, text):
    """The signature, standard padded base64: Ed25519 over the text, or P-256 ECDSA/SHA-256 in DER."""
    from cryptography.hazmat.primitives.asymmetric import ec, ed25519
    from cryptography.hazmat.primitives import hashes
    if isinstance(key, ed25519.Ed25519PrivateKey):
        sig = key.sign(text.encode())
    elif isinstance(key, ec.EllipticCurvePrivateKey):
        sig = key.sign(text.encode(), ec.ECDSA(hashes.SHA256()))   # DER SEQUENCE {r, s}, as Novig wants
    else:
        raise ValueError("Novig takes Ed25519 or P-256 keys")
    return base64.b64encode(sig).decode()


def headers(key_id, key, method, path, query="", body=b"", ts=None):
    ts = now_ms() if ts is None else ts
    return {"Novig-Key-Id": key_id, "Novig-Timestamp": str(ts),
            "Novig-Signature": sign(key, string_to_sign(ts, method, path, query, body))}


def call(key_id, key, method, path, query="", body=None, host=None, timeout=30):
    """A signed REST call: (status, parsed reply or text)."""
    data = b"" if body is None else json.dumps(body).encode()
    h = headers(key_id, key, method, path, query, data)
    h.update({"Accept": "application/json", "User-Agent": "nba-sgp-fv"})
    if body is not None:
        h["Content-Type"] = "application/json"
    url = (host or HOST) + path + (f"?{query}" if query else "")
    req = urllib.request.Request(url, data=data if body is not None else None, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read().decode(errors="replace")
            st = r.status
    except urllib.error.HTTPError as e:
        raw, st = e.read().decode(errors="replace"), e.code
    try:
        return st, json.loads(raw) if raw else {}
    except ValueError:
        return st, raw[:300]


# ---------------------------------------------------------------------------------------------------- websocket
# RFC 6455, client side, the standard library only (no package to add to the image): text frames out (masked),
# text/binary in, fragments joined, Ping answered with Pong (Novig pings every 15 s and drops a client that
# misses one), Close ends it.

class Closed(Exception):
    pass


class WS:
    def __init__(self, url, hdrs, timeout=20):
        u = urllib.parse.urlsplit(url)
        secure = u.scheme in ("wss", "https")
        port = u.port or (443 if secure else 80)
        raw = socket.create_connection((u.hostname, port), timeout=timeout)
        if secure:
            ctx = ssl.create_default_context()
            ca = os.environ.get("SSL_CERT_FILE") or os.environ.get("REQUESTS_CA_BUNDLE")
            if ca and os.path.exists(ca):
                ctx.load_verify_locations(ca)
            raw = ctx.wrap_socket(raw, server_hostname=u.hostname)
        self.sock, self.wlock, self.buf = raw, threading.Lock(), b""
        key = base64.b64encode(os.urandom(16)).decode()
        path = (u.path or "/") + (f"?{u.query}" if u.query else "")
        lines = [f"GET {path} HTTP/1.1", f"Host: {u.hostname}" + (f":{u.port}" if u.port else ""),
                 "Upgrade: websocket", "Connection: Upgrade", f"Sec-WebSocket-Key: {key}",
                 "Sec-WebSocket-Version: 13", "User-Agent: nba-sgp-fv"] + [f"{k}: {v}" for k, v in hdrs.items()]
        self.sock.sendall(("\r\n".join(lines) + "\r\n\r\n").encode())
        head = b""
        while b"\r\n\r\n" not in head:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise Closed("the server closed the connection during the upgrade")
            head += chunk
            if len(head) > 1 << 16:
                raise Closed("no upgrade reply")
        head, self.buf = head.split(b"\r\n\r\n", 1)
        status = head.split(b"\r\n", 1)[0].decode(errors="replace")
        code = int(status.split()[1]) if len(status.split()) > 1 and status.split()[1].isdigit() else 0
        if code != 101:
            body = self.buf
            try:   # what Novig said: {"code": ..., "message": ...}
                self.sock.settimeout(3)
                while len(body) < 4096:
                    c = self.sock.recv(4096)
                    if not c:
                        break
                    body += c
            except OSError:
                pass
            self.sock.close()
            err = UpgradeRefused(code, body.decode(errors="replace")[:300])
            raise err
        want = base64.b64encode(hashlib.sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode()
        acc = [ln.split(b":", 1)[1].strip().decode() for ln in head.split(b"\r\n")[1:]
               if ln.lower().startswith(b"sec-websocket-accept:")]
        if acc and acc[0] != want:
            self.sock.close()
            raise Closed("bad Sec-WebSocket-Accept")

    def _read(self, n):
        while len(self.buf) < n:
            c = self.sock.recv(max(65536, n - len(self.buf)))
            if not c:
                raise Closed("connection closed")
            self.buf += c
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def _frame(self):
        b0, b1 = self._read(2)
        fin, op, masked, n = b0 & 0x80, b0 & 0x0F, b1 & 0x80, b1 & 0x7F
        if n == 126:
            n = struct.unpack(">H", self._read(2))[0]
        elif n == 127:
            n = struct.unpack(">Q", self._read(8))[0]
        mask = self._read(4) if masked else None
        data = self._read(n)
        if mask:
            data = _xor(data, mask) if data else data
        return bool(fin), op, data

    def send(self, payload, op=0x1):
        if isinstance(payload, str):
            payload = payload.encode()
        n, mask = len(payload), os.urandom(4)
        head = bytes([0x80 | op])
        if n < 126:
            head += bytes([0x80 | n])
        elif n < 1 << 16:
            head += bytes([0x80 | 126]) + struct.pack(">H", n)
        else:
            head += bytes([0x80 | 127]) + struct.pack(">Q", n)
        body = _xor(payload, mask) if n else payload
        with self.wlock:
            self.sock.sendall(head + mask + body)

    def send_json(self, obj):
        self.send(json.dumps(obj, separators=(",", ":")))

    def recv(self, timeout=None):
        """The next message (str, or bytes for a binary one), or None when nothing came in `timeout` seconds.
        Pings are answered here; a Close raises Closed."""
        self.sock.settimeout(timeout)
        parts, op0 = [], None
        while True:
            try:
                fin, op, data = self._frame()
            except socket.timeout:
                if parts:   # (part of a message read: wait for the rest)
                    self.sock.settimeout(30)
                    continue
                return None
            if op == 0x9:
                self.send(data, 0xA)
                continue
            if op == 0xA:
                continue
            if op == 0x8:
                code = struct.unpack(">H", data[:2])[0] if len(data) >= 2 else 1005
                try:
                    self.send(data[:2], 0x8)
                except OSError:
                    pass
                raise Closed(f"closed by Novig: {code} {data[2:].decode(errors='replace')}".strip())
            if op in (0x1, 0x2):
                op0, parts = op, [data]
            elif op == 0x0:
                parts.append(data)
            if fin and parts:
                msg = b"".join(parts)
                return msg.decode() if op0 == 0x1 else msg

    def close(self):
        try:
            self.send(struct.pack(">H", 1000), 0x8)
        except OSError:
            pass
        try:   # (closing alone does not wake a reader waiting on the socket in another thread)
            self.sock.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
        try:
            self.sock.close()
        except OSError:
            pass


def _xor(payload, mask):
    """Mask a long payload fast: XOR as big integers, 4 bytes of mask repeated."""
    n = len(payload)
    m = (mask * (n // 4 + 1))[:n]
    return (int.from_bytes(payload, "big") ^ int.from_bytes(m, "big")).to_bytes(n, "big")


class UpgradeRefused(Closed):
    def __init__(self, code, body):
        self.code, self.body = code, body
        try:
            j = json.loads(body)
            why = j.get("code") or j.get("message") or body
        except ValueError:
            why = body.strip()[:120] or "no reason given"
        super().__init__(f"Novig refused the websocket: {code} {why}")


# ---------------------------------------------------------------------------------------------------- the feed

def find_code(msg):
    """An error code in a reply, wherever Novig puts it ({"code"}, {"error": {"code"}}, {"error": "..."}), or None."""
    if not isinstance(msg, dict):
        return None
    e = msg.get("error")
    if isinstance(e, dict):
        return str(e.get("code") or e.get("message") or "ERROR")
    if isinstance(e, str):
        return e
    if msg.get("code") and not msg.get("snapshot") and not msg.get("subscribed"):
        return str(msg["code"])
    return None


class Bucket:
    """The `stream` throttle, kept here so a subscribe is never refused for it: capacity tokens, refill a second.
    A request costs min(cost, capacity), and one at the capacity goes only when the bucket is full."""

    def __init__(self, cap, rate):
        self.cap, self.rate, self.t, self.at = float(cap), float(rate), float(cap), time.time()

    def take(self, cost, stop=None):
        cost = min(float(cost), self.cap)
        while True:
            now = time.time()
            self.t, self.at = min(self.cap, self.t + (now - self.at) * self.rate), now
            if self.t >= cost - 1e-9:
                self.t -= cost
                return True
            if stop is not None and stop.is_set():
                return False
            time.sleep(min(1.0, (cost - self.t) / self.rate + 0.01))

    def empty(self):
        self.t, self.at = 0.0, time.time()


class Conn:
    """One websocket connection: its socket, its own nonces and replies, the markets subscribed on it. The books
    themselves (Feed.mk) are the feed's, whichever connection a market came in on."""

    def __init__(self, i):
        self.i = i
        self.ws, self.nonce, self.replies, self.rcv = None, 0, {}, threading.Condition()
        self.pending, self.odd, self.why_closed = None, 0, None
        self.late = set()     # nonces given up on: a reply that comes after all is still read (Feed.reader)
        self.subs = set()     # market ids subscribed on this connection
        self.cut = None       # Novig refused a subscribe for its limit: this connection holds no more than this
        self.rt = None        # its reader thread
        self.retry, self.wait = 0.0, 30.0   # (a further connection that did not open: when it is tried again)
        self.last = 0.0       # when a change of a market last came on it unasked (or, till one has, when it opened): quiet()


def _first(name):   # the first connection's own state, under the names the feed had with one connection
    return property(lambda self: getattr(self.conns[0], name), lambda self, v: setattr(self.conns[0], name, v))


class Feed:
    ws, nonce, replies, rcv = _first("ws"), _first("nonce"), _first("replies"), _first("rcv")
    pending, odd, late, why_closed = _first("pending"), _first("odd"), _first("late"), _first("why_closed")

    def __init__(self, key_id, key, leagues, out_dir, host=None):
        import novig
        self.novig, self.key_id, self.key, self.leagues = novig, key_id, key, leagues
        self.host = host or HOST
        self.dir = out_dir
        self.lock, self.stop = threading.Lock(), threading.Event()
        # The connections (Max, 12-20: "Build the second connection now ... We can probably just do 2"). Novig's cap
        # on watched markets is a connection's (docs.novig.com/api/throttling: "Watched markets per connection"),
        # so each one more holds that many more. NOVIG_STREAM_CONNS (4; 2 on 12-20's first build; 1 to 8): how many. They share the one `stream`
        # bucket (the subaccount's). The first is the feed's own: when it ends, every one is opened again. A further
        # one that ends or will not open is tried again by itself; its markets are read from the catalog meanwhile.
        self.conns = [Conn(i) for i in range(max(1, min(8, int(_num("NOVIG_STREAM_CONNS", 4)))))]
        self.on = {}          # market id -> the connection it is subscribed on
        self.one_only = None  # why the further connections were given up (Novig counts the cap across them)
        self.mk = {}          # market id -> {"bids": {oid: [price, qty]}, "seq", "lseq", "live", "t", "gap"}
        self.items = {}       # market id -> catalog item (structure), for the markets watched
        self.league_of = {}   # market id -> league
        self.groups = {}      # (league, type) -> [market ids] watched (whole groups only)
        self.singles = set()  # the boards' markets watched one by one: their (league, type) is not watched whole
        self.held_n = 0       # the boards' markets found in the catalog (in a whole group or not), for the status file
        self.past = {}        # league -> [market types] left past the cap
        self.rank = {}        # market id -> its place in the order markets are subscribed (the boards' first, then group by group)
        self.names = {}       # a market's description -> its player's match key (novig.norm), kept between plans
        self.gen, self.dirty, self.state, self.why, self.up = 0, True, "starting", None, None
        self.cap = int(_num("NOVIG_STREAM_CAP", 8192))
        self.chunk = int(_num("NOVIG_STREAM_CHUNK", 2000))
        self.bucket = Bucket(_num("NOVIG_STREAM_BURST", 512), _num("NOVIG_STREAM_RATE", 32))
        self.resnap = set()   # markets with a gap, waiting for a snapshot
        self.moved = None     # when Novig last sent a change of a market (ms), on any connection: the status file's
        self.order = {}       # market id -> its place in the catalog's list (the files keep the catalog's order)
        self.bad = {}         # market id -> when the websocket said it doesn't know it: left out for BAD_S
        self.written, self.why_closed = 0.0, None
        types = set(novig.ALL_TYPES.values()) | set(GAME_LINES)
        extra = [t.strip().upper() for t in (os.environ.get("NOVIG_STREAM_TYPES") or "").split(",") if t.strip()]
        self.types = sorted(types | set(extra))

    # -- files
    def path(self, name):
        return os.path.join(self.dir, name)

    def _write(self, name, obj):
        tmp = self.path(f".{name}.{os.getpid()}.{threading.get_ident()}.tmp")
        with open(tmp, "w") as f:
            json.dump(obj, f, separators=(",", ":"))
        os.replace(tmp, self.path(name))

    def write_markets(self):
        with self.lock:
            self.gen += 1
            by = {}
            for mid, it in self.items.items():
                by.setdefault(self.league_of[mid], []).append(it)
            for lg in by:
                by[lg].sort(key=lambda it: self.order.get(it["marketId"], 0))
            obj = {"v": 1, "gen": self.gen, "at": now_ms(), "leagues": by}
            gen = self.gen
        # One file a generation, named in novig_live.json: a reader always gets the list its bids go with, however
        # the two writes fall. The two before it are kept a while for a reader still on one; older ones go.
        # An earlier run's too (12-23): the count starts at 1 again with every run, so the last files of a run that got
        # further were never reached, and every redeploy left some on the volume. A higher number is an earlier run's:
        # it goes once OLD_LIST_S old (a reader may still be on the last run's until novig_live.json names this one).
        self._write(f"novig_live_markets.{gen}.json", obj)
        for f in glob.glob(self.path("novig_live_markets.*.json")):
            g = os.path.basename(f).split(".")[1]
            try:
                if g.isdigit() and (int(g) < gen - 2 or (int(g) > gen and time.time() - os.path.getmtime(f) > OLD_LIST_S)):
                    os.remove(f)
            except OSError:
                pass
        self.dirty = True

    def cover(self):
        """{league: [market types]} every market of which is live now (a gap under GAP_SERVE_S still counts: past it
        the market is out of the file's "m", and a covered type must have every open market there)."""
        out, now = {}, time.time()
        for (lg, t), mids in self.groups.items():
            ok = True
            for mid in mids:
                s = self.mk.get(mid)
                if not s or not s["live"] or (s["gap"] and now - s["gap"] > GAP_SERVE_S):
                    ok = False
                    break
            if ok:
                out.setdefault(lg, []).append(t)
        return {lg: sorted(v) for lg, v in out.items()}

    def write_live(self):
        with self.lock:
            live = self.state == "live"
            now = time.time()
            obj = {"v": 1, "gen": self.gen, "markets": f"novig_live_markets.{self.gen}.json" if self.gen else None,
                   "at": now_ms(), "up": self.up, "pid": os.getpid(), "state": self.state,
                   "why": self.why, "watched": len(self.items), "moved": self.moved,
                   # conns: the connections open; room: the markets they can watch together
                   "conns": sum(1 for c in self.conns if c.ws is not None), "room": self.room(), "cover": self.cover() if live else {},
                   # held: the boards' markets watched one by one (their type not watched whole); board: all of the
                   # boards' markets found; past: the types left past the cap (novig.catalog says so in its log line)
                   "held": len(self.singles), "board": self.held_n, "past": {lg: list(v) for lg, v in self.past.items()},
                   # each market's bids copied here, under the lock: the reader changes them while the file is
                   # written, and json.dump then stopped the writer for good ("dictionary changed size", 12-6)
                   # (and, off the book channel, each outcome's levels walked to LEG_DEPTH_USD: novig.quote prices from them)
                   # (then each outcome's whole-book dollars, usd_of: for the play rating)
                   "m": {mid: [s["t"], dict(s["bids"])] + ([dict(s["lv"]), dict(s.get("usd") or {})] if s.get("lv") is not None else [])
                         for mid, s in self.mk.items() if s["live"] and mid in self.items
                         # (a market waiting on a snapshot past GAP_SERVE_S: not served frozen)
                         and not (s["gap"] and now - s["gap"] > GAP_SERVE_S)} if live else {}}
            obj["live"] = len(obj["m"])
            self.dirty = False
        self._write("novig_live.json", obj)
        self._write("novig_live_status.json", {k: v for k, v in obj.items() if k != "m"})   # (for the server's page)
        self.written = time.time()

    def set_state(self, state, why=None):
        with self.lock:
            self.state, self.why, self.dirty = state, why, True
        try:
            self.write_live()
        except OSError:
            pass

    # -- the market list
    def structure(self):
        """The catalog's open pregame markets of the types watched, by league (the public catalog, no key)."""
        out = {}
        for lg in self.leagues:
            try:
                out[lg] = self.novig.http_catalog({"league": lg, "eventStatus": "OPEN_PREGAME", "marketType": ",".join(self.types)})
            except Exception as e:  # noqa: BLE001  a league not read: its markets stay as they were
                out[lg] = None
                print(f"novig_live: the catalog for {lg} could not be read: {type(e).__name__} {e}", file=sys.stderr, flush=True)
        return out

    def board_legs(self):
        """(Novig outcome ids, {(league, player's match key, stat, line)}) of the legs the boards hold: a game line by
        its outcome id, a prop by its player, stat and line (leg_watch.json, which server.js writes once a minute;
        legFair.js watch). None with no file, or one that can't be read: the plan is then whole groups alone, as before.
        A leg whose game has started is left out."""
        try:
            with open(self.path(WATCH)) as f:
                legs = (json.load(f) or {}).get("legs")
        except (OSError, ValueError, AttributeError):
            return None
        if not isinstance(legs, dict):
            return None
        ids, props, now = set(), set(), now_ms()
        for leg in legs.values():
            try:
                if leg.get("starts") and float(leg["starts"]) <= now:
                    continue
                if leg.get("nv"):
                    ids.add(str(leg["nv"]))
                elif leg.get("player") and leg.get("stat"):
                    props.add((SPORT_LEAGUE.get(str(leg.get("sport") or "").lower()), self.novig.norm(str(leg["player"])),
                               str(leg["stat"]), float(leg["line"])))
            except (AttributeError, KeyError, TypeError, ValueError):
                continue
        return ids, props

    def on_board(self, lg, m, board):
        """True where a board's leg is on this catalog market: one of its outcomes is a line's, or it is a prop's
        player, stat and line. The player by novig.norm of Novig's name alone: scan.NHL_ALIAS is not read here (the
        feed does not load the scanner), so the four skaters Novig spells another way are not found by name. Their
        markets are still watched where their group is watched whole."""
        ids, props = board
        try:
            if ids and any(o.get("outcomeId") in ids for o in m.get("outcomes") or []):
                return True
            stat = self.novig.STAT.get(m.get("marketType"))
            if not props or not stat:
                return False
            d = m["description"]
            if d not in self.names:
                if len(self.names) > 50000:
                    self.names.clear()
                self.names[d] = self.novig.norm(self.novig.player_name(m))
            return (lg, self.names[d], stat, float(m["strike"])) in props
        except (AttributeError, KeyError, TypeError, ValueError):
            return False

    def plan(self, cat, room):
        """What to watch under the cap. First the markets the boards' legs are on, in every league (board_legs; Max's
        rule is a leg's book walked to $1,000, and only a watched market has its levels: on 12-19 NFL legs were 30%
        walked and college 0%, their groups past the cap). Then whole (league, type) groups in the room left: the
        groups watched whole last time that still fit, leagues in order, larger first, before any new group, so the
        set does not change from one minute to the next with a group's size (it did on 12-19: 16:53, 16:55, 17:00).
        Sets self.singles (the boards' markets whose group is not watched whole), self.past, self.rank."""
        board, total = self.board_legs(), room
        groups, items, league_of, order, left, singles = {}, {}, {}, {}, [], set()
        by, held, now = {}, {}, now_ms()
        self.bad = {k: t for k, t in self.bad.items() if time.time() - t < BAD_S}
        for lg in self.leagues:
            ms = cat.get(lg)
            if ms is None:
                continue
            by[lg] = {}
            for i, m in enumerate(ms):
                if (m.get("startsTs") and m["startsTs"] <= now) or m["marketId"] in self.bad:
                    continue
                by[lg].setdefault(m["marketType"], []).append(m)
                order[m["marketId"]] = i
                if board and self.on_board(lg, m, board):
                    held.setdefault(lg, []).append(m)
        # 1. the boards' markets, every league, before any whole group
        for lg in self.leagues:
            if lg in by:
                mine = held.get(lg, [])
            else:   # not read this time: the ones watched for it stay as they were
                mine = [self.items[mid] for mid in sorted(self.singles) if self.league_of.get(mid) == lg and mid in self.items]
            for m in mine:
                if room <= 0:
                    break
                if m["marketId"] not in items:
                    items[m["marketId"]], league_of[m["marketId"]] = m, lg
                    singles.add(m["marketId"])
                    room -= 1
        n_held = len(items)
        # 2. whole groups in the room left: last time's first, then new ones; leagues in order, larger first
        cands = []
        for lg in self.leagues:
            if lg in by:
                mine = [(t, mm) for t, mm in sorted(by[lg].items(), key=lambda kv: -len(kv[1]))]
            else:   # not read this time: keep what was watched for it
                mine = [(t, [self.items[mid] for mid in mids if mid in self.items]) for (g_lg, t), mids in self.groups.items() if g_lg == lg]
            cands += [(lg, t, mm) for t, mm in mine if mm]
        rank = {mid: (0, 0) for mid in items}
        for was in (True, False):
            for lg, t, mm in cands:
                if ((lg, t) in self.groups) != was:
                    continue
                need = [m for m in mm if m["marketId"] not in items]   # (a board's market of it is counted already)
                if len(need) > room:
                    left.append((lg, t, len(mm)))
                    continue
                groups[(lg, t)] = [m["marketId"] for m in mm]
                room -= len(need)
                for m in mm:
                    items[m["marketId"]], league_of[m["marketId"]] = m, lg
                    singles.discard(m["marketId"])
                    rank.setdefault(m["marketId"], (1, len(groups)))
        left.sort(key=lambda x: (self.leagues.index(x[0]), -x[2], x[1]))
        past = {}
        for lg, t, _ in left:
            past.setdefault(lg, []).append(t)
        self.singles, self.held_n, self.rank, self.past = singles, n_held, rank, {lg: sorted(v) for lg, v in past.items()}
        # The groups past the cap, said once each time they change: a leg of one is priced off the catalog's top, not
        # walked to $1,000 (12-19, Sanders 33+ attempts), but for the boards' own markets, watched one by one.
        said = [f"{lg} {t} ({n})" for lg, t, n in left]
        if said != getattr(self, "left_out", None):
            self.left_out = said
            if said:
                print(f"novig_live: past the {total} cap, read from the catalog: {', '.join(said)}"
                      + (f" ({len(singles)} of the boards' markets in them watched one by one)" if singles else ""), file=sys.stderr, flush=True)
        return groups, items, league_of, order

    # -- requests
    def room(self):
        """The markets the open connections can watch together: the cap for each, less where Novig refused one
        sooner. With none open (before the first, or in a check), one connection's cap."""
        caps = [self.cap if c.cut is None else min(self.cap, c.cut) for c in self.conns if c.ws is not None]
        return sum(caps) if caps else self.cap

    def free(self, c):
        return (self.cap if c.cut is None else min(self.cap, c.cut)) - len(c.subs)

    def request(self, body, timeout=40, conn=None):
        """Send a verb on a connection (the first, unless given) with its next nonce and wait for its reply:
        (reply or None, error code or None)."""
        c = conn or self.conns[0]
        ws = c.ws
        if ws is None:
            return None, "NO_REPLY"
        with c.rcv:
            c.nonce += 1
            n = c.nonce
            c.pending = n   # (one request at a time: a refusal with no nonce is this one's)
        try:
            ws.send_json(dict(body, nonce=n))
        except OSError:
            if c.i == 0:
                raise
            return None, "NO_REPLY"   # (a further connection gone: the session's loop sees its reader has ended)
        end = time.time() + timeout
        with c.rcv:
            while n not in c.replies:
                left = end - time.time()
                if left <= 0 or self.stop.is_set() or c.ws is None or (c.rt is not None and not c.rt.is_alive()):
                    c.late.add(n)   # (its answer may still come: the reader takes a snapshot in it)
                    return None, "NO_REPLY"
                c.rcv.wait(min(left, 1.0))
            msg = c.replies.pop(n)
        return msg, find_code(msg)

    def share(self, mids):
        """[(connection, [market ids])]: each market on the connection it is on already, a new one on the first open
        connection with room, in the order given (the boards' markets first, so on the first connection)."""
        out, open_ = {}, [c for c in self.conns if c.ws is not None]
        with self.lock:
            for m in mids:
                c = self.on.get(m)
                if c is None or c.ws is None:
                    c = next((x for x in open_ if self.free(x) > 0), None)
                    if c is None:
                        continue   # (no room on any: it stays on the catalog, and is asked again on the next refresh)
                    self.on[m] = c
                    c.subs.add(m)
                out.setdefault(c.i, (c, []))[1].append(m)
        return [out[i] for i in sorted(out)]

    def subscribe(self, mids):
        """Subscribe these markets on channel() (book, or bbo), a chunk at a time, each when the bucket has room. A refusal for a market
        that has gone (MARKET_NOT_FOUND names none) splits the chunk until the gone ones are found and left out."""
        for c, mine in self.share(list(mids)):
            self.subscribe_on(c, mine)

    def subscribe_on(self, c, mids):
        todo = [list(mids[i:i + self.chunk]) for i in range(0, len(mids), self.chunk)]
        while todo and not self.stop.is_set() and c.ws is not None:
            part = todo.pop(0)
            if not self.bucket.take(cost() * len(part), self.stop):
                return
            msg, code = self.request({"subscribe": {"markets": {m: channel() for m in part}}}, conn=c)
            if code is None and msg is not None:
                self.apply_snapshot(msg.get("snapshot") or {})
                continue
            if code in ("RATE_LIMIT_EXCEEDED",):
                self.bucket.empty()
                todo.insert(0, part)
            elif code in ("MARKET_NOT_FOUND",) and len(part) > 1:
                h = len(part) // 2
                todo[:0] = [part[:h], part[h:]]
            elif code in ("MARKET_NOT_FOUND",):
                with self.lock:   # the catalog lists it, the websocket doesn't know it: left out of its group a while
                    self.items.pop(part[0], None)
                    self.bad[part[0]] = time.time()
                    self.off(part[0])
            elif code == "SUBSCRIPTION_LIMIT_EXCEEDED":
                # Novig took none of this request: the connection holds what it had. The rest stays on the catalog and
                # is planned again, in the smaller room, on the next refresh.
                with self.lock:
                    for m in part + [m for p in todo for m in p]:
                        self.off(m)
                    c.cut = len(c.subs)
                if c.i and not c.subs:
                    # A further connection refused its first market: Novig counts the cap across the key's connections
                    # after all. One connection from here on, as before 12-20.
                    self.one_only = "Novig counts the watched markets across connections"
                    print(f"novig_live: connection {c.i + 1} was refused its first subscribe (SUBSCRIPTION_LIMIT_EXCEEDED): "
                          f"{self.one_only}. One connection from here on.", file=sys.stderr, flush=True)
                    self.shut(c)
                else:
                    print(f"novig_live: Novig's cap on watched markets was reached on connection {c.i + 1}; "
                          f"watching at most {c.cut} on it, {self.room()} in all", file=sys.stderr, flush=True)
                return
            elif code == "NO_REPLY":
                if c.i and (c.ws is None or c.rt is None or not c.rt.is_alive()):
                    return   # (a further connection gone: the session's loop opens it again)
                if len(part) <= 50:
                    if c.i:
                        self.shut(c, "no reply to a subscribe")
                        return
                    raise Closed("no reply to a subscribe")
                # (a request too big to answer in time, or lost: smaller ones, after a full bucket)
                self.chunk = max(50, len(part) // 2)
                print(f"novig_live: no reply to a subscribe of {len(part)}: asking {self.chunk} at a time", file=sys.stderr, flush=True)
                self.bucket.empty()
                h = len(part) // 2
                todo[:0] = [part[:h], part[h:]]
            else:
                print(f"novig_live: subscribe refused: {code}", file=sys.stderr, flush=True)

    def off(self, mid):
        """A market no longer on any connection (the lock held)."""
        c = self.on.pop(mid, None)
        if c is not None:
            c.subs.discard(mid)

    def unsubscribe(self, mids):
        by = {}
        for m in mids:
            c = self.on.get(m) or self.conns[0]
            by.setdefault(c.i, (c, []))[1].append(m)
        for c, mine in by.values():
            for i in range(0, len(mine), 500):
                part = mine[i:i + 500]
                if not self.bucket.take(len(part), self.stop):
                    return
                self.request({"unsubscribe": [f"market:{m}" for m in part]}, timeout=20, conn=c)
                with self.lock:
                    for m in part:
                        self.mk.pop(m, None)
                        self.off(m)

    # -- messages
    def apply_snapshot(self, snap):
        t = now_ms()
        with self.lock:
            for mid, s in snap.items():
                bb, lc = s.get("bbo") or {}, s.get("lifecycle") or {}
                if lc.get("status") and lc["status"] != "OPEN":
                    self.gone(mid)
                    continue
                cur = self.mk.get(mid)
                bk = s.get("book")
                if bk is not None:   # the book channel: every resting order, by outcome (best first)
                    orders = {}
                    for o, rows in (bk.get("orders") or {}).items():
                        for r in rows or []:
                            try:
                                orders[r["orderId"]] = [o, str(r["price"]), depth.novig_qty(r["qty"]) + 0.0]
                            except (KeyError, TypeError, ValueError):
                                continue
                    bids, lv = from_orders(orders)
                    usd = usd_of(orders)
                    seq = bk.get("seq", 0)
                else:
                    orders, lv, usd = None, None, None
                    bids = {o: [str(v.get("price")), depth.novig_qty(v.get("qty"))] for o, v in (bb.get("bbo") or {}).items() if v}
                    seq = bb.get("seq", 0)
                changed = not cur or cur["bids"] != bids or cur.get("lv") != lv
                self.mk[mid] = {"bids": bids, "orders": orders, "lv": lv, "usd": usd, "seq": seq, "lseq": lc.get("seq", 0),
                                "live": True, "t": t if changed else cur["t"], "gap": None}
                self.resnap.discard(mid)
            self.dirty = True

    def gone(self, mid):
        """A market that is no longer open pregame (started, live, closed, graded): not served again."""
        self.mk.pop(mid, None)
        self.items.pop(mid, None)
        self.resnap.discard(mid)
        self.singles.discard(mid)
        self.off(mid)
        for mids in self.groups.values():
            if mid in mids:
                mids.remove(mid)
        self.dirty = True

    def apply_delta(self, delta):
        t = now_ms()
        with self.lock:
            for mid, d in delta.items():
                s = self.mk.get(mid)
                if s is None:
                    continue
                lc = d.get("lifecycle")
                if lc:
                    if any(x.get("kind") in GONE or (x.get("status") and x["status"] != "OPEN") for x in lc.get("deltas") or []):
                        self.gone(mid)
                        continue
                    s["lseq"] = lc.get("seq", s["lseq"])
                bk = d.get("book")
                bb = bk if bk is not None and s.get("orders") is not None else d.get("bbo")
                if not bb:
                    continue
                seq = bb.get("seq")
                if seq is None or seq <= s["seq"]:
                    continue   # (already in the snapshot)
                if seq != s["seq"] + 1 or s["gap"]:
                    # a missed message: this market's bids are not trusted until a snapshot comes
                    if not s["gap"]:
                        s["gap"] = time.time()
                    self.resnap.add(mid)
                    continue
                if bb is bk:   # the book channel: orders added, partly filled, removed; then the levels again
                    od = s["orders"]
                    for x in bb.get("deltas") or []:
                        k, oid = x.get("kind"), x.get("orderId")
                        try:
                            if k == "add" and oid and x.get("outcomeId"):
                                od[oid] = [x["outcomeId"], str(x["price"]), depth.novig_qty(x["qty"]) + 0.0]
                            elif k == "update" and oid in od:
                                od[oid][2] = depth.novig_qty(x["remaining"]) + 0.0
                            elif k == "remove":
                                od.pop(oid, None)
                        except (KeyError, TypeError, ValueError):
                            continue
                    bids, lv = from_orders(od)
                    s["usd"] = usd_of(od)
                    if bids != s["bids"] or lv != s["lv"]:
                        s["bids"], s["lv"], s["t"] = bids, lv, t
                    s["seq"] = seq
                    self.dirty = True
                    continue
                for x in bb.get("deltas") or []:
                    o, v = x.get("outcomeId"), x.get("bbo")
                    if not o:
                        continue
                    if v:
                        s["bids"][o] = [str(v.get("price")), depth.novig_qty(v.get("qty"))]
                    else:
                        s["bids"].pop(o, None)
                s["seq"], s["t"] = seq, t
                self.dirty = True

    def reader(self, ws, conn=None):
        """Read every message of a connection (the first, unless given) until it ends (pings answered inside recv)."""
        c = conn or self.conns[0]
        try:
            while not self.stop.is_set():
                raw = ws.recv(timeout=40)
                if raw is None:
                    raise Closed("nothing from Novig in 40 s")
                if isinstance(raw, bytes):
                    import zlib
                    raw = zlib.decompress(raw, -15).decode()
                msg = json.loads(raw)
                n = msg.get("nonce")
                if isinstance(n, int):
                    if n in c.late:
                        # The answer to a request given up on (a subscribe Novig took longer than the wait to answer).
                        # Novig did subscribe these, and their changes come from here on, so the snapshot is taken
                        # where it is newer than what is held. It was dropped before, and the markets asked for again.
                        c.late.discard(n)
                        snap = msg.get("snapshot") if find_code(msg) is None else None
                        if isinstance(snap, dict):
                            with self.lock:
                                new = {mid: v for mid, v in snap.items() if mid in self.items and self.newer(mid, v)}
                            self.apply_snapshot(new)
                        continue
                    with c.rcv:
                        c.replies[n] = msg
                        c.rcv.notify_all()
                    continue
                code = find_code(msg) if not (msg.get("delta") or msg.get("snapshot") or msg.get("unsubscribed")) else None
                if code:
                    # Novig answers a frame that hit the throttle (or didn't parse) with no nonce: it is the answer
                    # to the request waiting now (docs.novig.com/api/streaming/connection, Nonces).
                    print(f"novig_live: Novig said {json.dumps(msg)[:300]}", file=sys.stderr, flush=True)
                    with c.rcv:
                        if c.pending and c.pending not in c.replies:
                            c.replies[c.pending] = msg
                        c.rcv.notify_all()
                    continue
                if msg.get("delta"):
                    c.last, self.moved = time.time(), now_ms()
                    self.apply_delta(msg["delta"])
                elif msg.get("unsubscribed"):
                    with self.lock:
                        for mid in (msg["unsubscribed"].get("markets") or {}):
                            self.gone(mid)
                elif msg.get("snapshot"):   # resent after we fell behind: every subscription again
                    c.last, self.moved = time.time(), now_ms()
                    self.apply_snapshot(msg["snapshot"])
                elif c.odd < 5:   # something not in the docs: shown, a few a connection
                    c.odd += 1
                    print(f"novig_live: unexpected message: {raw[:300]}", file=sys.stderr, flush=True)
        except (Closed, OSError, ValueError) as e:
            c.why_closed = f"{type(e).__name__}: {e}" if not isinstance(e, Closed) else str(e)
        finally:
            with c.rcv:
                c.rcv.notify_all()

    # -- one connection
    def limits(self):
        st, j = call(self.key_id, self.key, "GET", "/v3/limits", host=self.host)
        if st == 200 and isinstance(j, dict):
            s = j.get("stream") or {}
            if s.get("capacity") and not os.environ.get("NOVIG_STREAM_BURST"):
                # The tokens left are kept across a reconnect (12-19: a new, full bucket was made on every connection,
                # the first subscribe went at once and Novig answered RATE_LIMIT_EXCEEDED: its own bucket was still
                # down from the connection before). The first connection starts full, as it is.
                old = self.bucket
                old.take(0)   # (brought up to now)
                self.bucket = Bucket(float(s["capacity"]), float(s.get("refillPerSec") or old.rate))
                self.bucket.t = min(self.bucket.cap, old.t)
            if j.get("maxWatchedMarkets"):
                self.cap = min(int(_num("NOVIG_STREAM_CAP", 1e9)), int(j["maxWatchedMarkets"]))
        return st, j

    def session(self):
        url = self.host.replace("https://", "wss://").replace("http://", "ws://") + "/v3/ws"
        self.set_state("connecting")
        try:
            self.limits()
        except OSError:
            pass
        ws = WS(url, headers(self.key_id, self.key, "GET", "/v3/ws"))
        self.ws, self.nonce, self.replies, self.why_closed, self.pending, self.odd = ws, 0, {}, None, None, 0
        self.bucket.take(32, self.stop)   # (opening the socket costs 32 of the stream bucket: Novig's Connection page)
        with self.lock:
            self.mk, self.resnap, self.late, self.on = {}, set(), set(), {}
            for c in self.conns:
                c.subs, c.cut, c.retry, c.wait = set(), None, 0.0, 30.0
        rt = threading.Thread(target=self.reader, args=(ws,), daemon=True)
        self.conns[0].rt, self.conns[0].last = rt, time.time()
        rt.start()
        done = threading.Event()

        def writer():   # the file every second, whatever the main loop is waiting on (a subscribe's turn, a catalog read)
            while not done.is_set():
                if self.dirty or time.time() - self.written >= 2:
                    try:
                        self.write_live()
                    except Exception as e:   # any error, not only a disk one: a dead writer left the file stale until a redeploy
                        print(f"novig_live: could not write the feed file: {e!r}", file=sys.stderr, flush=True)
                done.wait(0.5)
        wt = threading.Thread(target=writer, daemon=True)
        wt.start()
        self.up = now_ms()
        refresh, last_read = _num("NOVIG_STREAM_REFRESH_S", 60), 0.0
        try:
            while not self.stop.is_set() and rt.is_alive():
                if self.more(url):
                    last_read = 0.0   # (a further connection opened or ended: the plan again, in the room there is now)
                if time.time() - last_read >= refresh:
                    last_read = time.time()
                    self.refresh()
                    if self.state != "live" and rt.is_alive():
                        self.set_state("live")
                self.mend()
                self.quiet()
                time.sleep(0.25)
        finally:
            self.ws = None
            done.set()
            ws.close()
            for c in self.conns[1:]:
                self.shut(c)
            rt.join(timeout=5)
            wt.join(timeout=5)
        raise Closed(self.why_closed or "the connection ended")

    def shut(self, c, why=None):
        """Close a further connection and forget what was on it: its markets are out of the file (a reader takes the
        catalog's for them) until they are subscribed again."""
        ws, c.ws = c.ws, None
        if ws is not None:
            try:
                ws.close()
            except OSError:
                pass
        with self.lock:
            for m in list(c.subs):
                self.mk.pop(m, None)
                self.resnap.discard(m)
                self.on.pop(m, None)
            c.subs = set()
            self.dirty = True
        with c.rcv:
            c.rcv.notify_all()
        if why:
            print(f"novig_live: connection {c.i + 1} ended ({why}); its markets are read from the catalog until it is back", file=sys.stderr, flush=True)

    def more(self, url):
        """Open the further connections that are not open, and close one whose reader has ended. True where the
        number open changed. One that will not open is tried again after 30 s, then twice as long each time, to 10 minutes."""
        changed = False
        for c in self.conns[1:]:
            if c.ws is not None and (c.rt is None or not c.rt.is_alive()):
                self.shut(c, c.why_closed or "the connection ended")
                c.retry, changed = 0.0, True   # (opened again at once, below: the plan does not shrink for a blip)
            if c.ws is not None or self.one_only or self.stop.is_set() or time.time() < c.retry:
                continue
            try:
                if not self.bucket.take(32, self.stop):
                    return changed
                ws = WS(url, headers(self.key_id, self.key, "GET", "/v3/ws"))
            except (Closed, OSError) as e:
                c.retry, c.wait = time.time() + c.wait, min(600.0, c.wait * 2)
                print(f"novig_live: connection {c.i + 1} did not open: {str(e)[:200]}; one tried again in {c.wait / 2:.0f} s", file=sys.stderr, flush=True)
                continue
            c.nonce, c.replies, c.why_closed, c.pending, c.odd, c.late, c.cut = 0, {}, None, None, 0, set(), None
            c.rt = threading.Thread(target=self.reader, args=(ws, c), daemon=True)
            c.ws, c.last = ws, time.time()
            c.rt.start()
            c.wait, changed = 30.0, True
            print(f"novig_live: connection {c.i + 1} open: {self.cap} markets each, {self.room()} in all", file=sys.stderr, flush=True)
        return changed

    def newer(self, mid, snap):
        """True where a market's snapshot is newer than what is held for it (or nothing is held)."""
        cur = self.mk.get(mid)
        if cur is None:
            return True
        try:
            return ((snap.get("book") or snap.get("bbo") or {}).get("seq") or 0) > cur["seq"]
        except (AttributeError, TypeError):
            return False

    def mend(self):
        """Ask a snapshot of the markets that missed a message (one request, the bucket's turn waited for)."""
        if not self.resnap:
            return
        with self.lock:
            want = sorted(self.resnap)
            c = self.on.get(want[0]) or self.conns[0] if want else None
            want = [m for m in want if (self.on.get(m) or self.conns[0]) is c][:self.chunk]   # (one connection's a request)
        if want and self.bucket.take(cost() * len(want), self.stop):
            msg, code = self.request({"snapshot": {"markets": {m: channel() for m in want}}}, conn=c)
            if code is None and msg:
                self.apply_snapshot(msg.get("snapshot") or {})
            elif code == "MARKET_NOT_FOUND":
                with self.lock:
                    for m in want:
                        self.gone(m)

    def quiet(self):
        """A connection with QUIET_MIN markets or more and no change on any of them for NOVIG_LIVE_QUIET_S (300; 0:
        never) is asked for the books of QUIET_ASK of them. All as held (each book has a number that goes up with every
        change): a quiet night, and the count starts again. One newer than held, or no answer: the changes have stopped
        coming, so the connection is closed, its books are out of the file, and it is opened and subscribed again.
        Asked first because a reconnect is dear here: 8,192 markets at 32 tokens a second is minutes off the feed.
        Only a change Novig sent unasked counts as life: the answers to our own subscribes, one a minute, do not."""
        try:
            q = float(os.environ.get("NOVIG_LIVE_QUIET_S") or QUIET_S)
        except ValueError:
            q = QUIET_S
        for c in self.conns:
            if q <= 0 or c.ws is None or time.time() - c.last <= q:
                continue
            with self.lock:
                have = [m for m in c.subs if m in self.mk and not self.mk[m]["gap"]]
            if len(have) < QUIET_MIN:
                continue
            want = random.sample(have, min(QUIET_ASK, len(have)))
            if not self.bucket.take(cost() * len(want), self.stop):
                return
            msg, code = self.request({"snapshot": {"markets": {m: channel() for m in want}}}, timeout=20, conn=c)
            if time.time() - c.last <= q:
                continue   # (a change came meanwhile)
            if code == "RATE_LIMIT_EXCEEDED":
                self.bucket.empty()
                continue
            if code == "MARKET_NOT_FOUND":   # (one has gone since: it answered; another handful next time round)
                continue
            snap = (msg or {}).get("snapshot") or {}
            if code is None and snap:
                with self.lock:
                    missed = [m for m, s in snap.items() if self.newer(m, s) or (s.get("lifecycle") or {}).get("status") not in (None, "OPEN")]
                if not missed:
                    c.last = time.time()
                    continue
                why = f"no change sent for {time.time() - c.last:.0f} s, and {len(missed)} of {len(want)} markets asked for had changed"
            else:
                why = f"no change sent for {time.time() - c.last:.0f} s, and no answer to a snapshot ({code})"
            print(f"novig_live: connection {c.i + 1} has gone silent ({len(have)} markets): {why}: opening it again", file=sys.stderr, flush=True)
            if c.i == 0:
                raise Closed(f"silent: {why}")
            self.shut(c, "silent")
            c.retry = 0.0

    def refresh(self):
        """Read the market list again; subscribe what is new, drop what is gone or no longer fits."""
        cat = self.structure()
        groups, items, league_of, order = self.plan(cat, self.room())
        with self.lock:
            had = set(self.mk) | set(self.items)
        want = set(items)
        drop = sorted(m for m in had - want if m in self.mk)
        # the boards' markets first, then a whole group at a time (so a group is whole, and in "cover", as soon as
        # its own markets are in), each in the catalog's order
        add = sorted((m for m in want if m not in self.mk), key=lambda m: (self.rank.get(m, (2, 0)), order.get(m, 0)))
        with self.lock:
            self.groups, self.items, self.league_of, self.order = groups, items, league_of, order
        if drop:
            self.unsubscribe(drop)
        self.write_markets()
        # Live from here, not after the last subscribe (12-19: a reconnect was "connecting" for about 6 minutes, 21
        # subscribes of 396 each waiting 16 s for a full bucket, and every reader was on the catalog's top all that
        # while). Safe: "cover" lists a group only once every market of it is live, and "m" holds only live markets,
        # so a reader gets off the feed what is in already and the catalog's for the rest.
        if self.state == "connecting" and self.ws is not None:
            self.set_state("live")
        if add:
            self.subscribe(add)
        with self.lock:   # a market subscribed but gone before its snapshot: out of its group
            for (lg, t), mids in self.groups.items():
                mids[:] = [m for m in mids if m in self.items]
            self.singles = {m for m in self.singles if m in self.items}
        self.dirty = True

    def run(self):
        wait = 5.0
        ppid = os.getppid()

        def parent():   # the server gone (this process orphaned): stop, so no one is left holding the socket
            while not self.stop.wait(5):
                if os.getppid() != ppid:
                    self.stop.set()
        threading.Thread(target=parent, daemon=True).start()
        while not self.stop.is_set():
            t0 = time.time()
            try:
                self.session()
            except UpgradeRefused as e:
                self.set_state("refused", str(e))
                print(f"novig_live: {e}", file=sys.stderr, flush=True)
                # a key Novig doesn't take (401/403) or a location check (451): no point asking every few seconds
                wait = 300.0 if e.code in (401, 403, 451) else max(wait, 30.0)
            except (Closed, OSError) as e:
                self.set_state("reconnecting", str(e)[:200])
                print(f"novig_live: {e}", file=sys.stderr, flush=True)
            if time.time() - t0 > 120:
                wait = 5.0   # it was up a while: try again soon
            self.stop.wait(wait)
            wait = min(300.0, wait * 2)


def key_from_env():
    kid = (os.environ.get("NOVIG_READ_KEY_ID") or "").strip()
    text = os.environ.get("NOVIG_READ_KEY") or ""
    f = os.environ.get("NOVIG_READ_KEY_FILE")
    if not text and f:
        text = open(f).read()
    if not kid or not text.strip():
        return None, None
    return kid, load_key(text)


def main():
    import argparse
    import novig
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--stream", action="store_true", help="run the feed until stopped")
    ap.add_argument("--status", action="store_true", help="print what the feed last wrote")
    ap.add_argument("--rebate", action="store_true", help="print the account's taker rebate tier (one JSON line)")
    a = ap.parse_args()
    if a.rebate:
        # The account's taker rebate tier and Trailing 30-Day Effective Volume (GET /v3/account/taker-rebate; any
        # key on the account reads it, the read key included; docs.novig.com/taker-rebate-program). Max, 12-11:
        # "Can you go see my tier?" Read only: nothing in the pricing uses it.
        kid, key = key_from_env()
        if not kid:
            print("novig_live: NOVIG_READ_KEY_ID and NOVIG_READ_KEY are not both set", file=sys.stderr)
            return 2
        try:
            st, j = call(kid, key, "GET", "/v3/account/taker-rebate", timeout=20)
        except OSError as e:
            st, j = 0, str(e)[:200]
        print(json.dumps({"status": st, "reply": j}), flush=True)
        return 0 if st == 200 else 1
    d = novig.live_dir()
    if a.status:
        try:
            j = json.load(open(os.path.join(d, "novig_live.json")))
        except (OSError, ValueError) as e:
            print(f"no feed file in {d}: {e}")
            return 1
        j.pop("m", None)
        j["age_s"] = round((now_ms() - j.get("at", 0)) / 1000, 1)
        print(json.dumps(j, indent=1))
        return 0
    if not a.stream:
        ap.print_help()
        return 2
    kid, key = key_from_env()
    if not kid:
        print("novig_live: NOVIG_READ_KEY_ID and NOVIG_READ_KEY are not both set", file=sys.stderr)
        return 2
    leagues = [x.strip().upper() for x in (os.environ.get("NOVIG_STREAM_LEAGUES") or DEFAULT_LEAGUES).split(",") if x.strip()]
    feed = Feed(kid, key, leagues, d)
    import signal

    def bye(*_):
        feed.stop.set()
    signal.signal(signal.SIGTERM, bye)
    signal.signal(signal.SIGINT, bye)
    print(f"novig_live: watching {','.join(leagues)} on {feed.host} (key {kid[:8]}…)", file=sys.stderr, flush=True)
    feed.run()
    feed.set_state("stopped")
    return 0


if __name__ == "__main__":
    sys.exit(main())
