#!/usr/bin/env python3
"""A stand-in for Polymarket US, for scripts/poly_live_check.py: the public listing scan_polymarket.events reads
(GET /v2/leagues/{league}/events, GET /v1/events/slug/{slug}, on the gateway) and the signed markets websocket
(GET /v1/ws/markets) as docs.polymarket.us describes it: subscribe by requestId, at most 100 markets each and
10 subscriptions a connection, one
market-data message per market with its whole top of book, heartbeats, unsubscribe by requestId. The handshake's
Ed25519 signature is checked against one public key the check makes at run time (never a real key).

  FakePoly(events, key_id, public_key, beat_s=...).start() -> port
    events: {league: [{"slug", "startTime", "teams", "markets": [...]}]}  (edited in place: a relist sees it)
  .book(slug, bids, offers, state)   a market-data message to every subscriber: bids / offers [(px, qty)]
  .close(slug, state)                the market's state, not open     .drop()   every connection cut, no Close frame
  .mute()                            the open connections go quiet: no heartbeat, no Pong, no data
  .stats                             connections, subscribes (sizes, keys), unsubscribes, pings, bad signatures
"""
import base64
import hashlib
import json
import socket
import struct
import threading
import time
import urllib.parse

OPEN = "MARKET_STATE_OPEN"


class FakePoly:
    def __init__(self, events, key_id, public_key, beat_s=0.5, unknown=(), max_subs=10):
        self.events = events
        self.key_id, self.pub = key_id, public_key
        self.beat_s = beat_s
        self.unknown = set(unknown)   # listed, but the websocket refuses a subscription naming it
        self.lock = threading.Lock()
        self.books = {}               # slug -> {"bids", "offers", "state"}
        self.conns = []
        self.max_subs = max_subs
        self.stats = {"connections": 0, "subscribe": [], "unsubscribe": [], "pings": 0, "bad_sig": 0, "refused": 0,
                      "listing": 0, "keys": set()}

    # -- the market list
    def market(self, slug):
        for evs in self.events.values():
            for ev in evs:
                for m in ev.get("markets") or []:
                    if m.get("slug") == slug:
                        return m
        return None

    def state(self, slug):
        b = self.books.get(slug)
        if b is None:   # a market not yet moved: a book 0.45 / 0.50, 100 bid and 50 offered
            b = self.books[slug] = {"bids": [(0.45, 100)], "offers": [(0.50, 50)], "state": OPEN}
        return b

    def md(self, slug):
        b = self.state(slug)
        px = lambda v: {"value": f"{v:.3f}", "currency": "USD"}   # noqa: E731
        return {"marketSlug": slug, "bids": [{"px": px(p), "qty": f"{q:.2f}"} for p, q in b["bids"]],
                "offers": [{"px": px(p), "qty": f"{q:.2f}"} for p, q in b["offers"]], "state": b["state"],
                "stats": {}, "transactTime": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}

    def verify(self, h, path):
        try:
            if h.get("x-pm-access-key") != self.key_id:
                return False
            ts = h["x-pm-timestamp"]
            if abs(int(ts) - time.time() * 1000) > 30000:
                return False
            self.pub.verify(base64.b64decode(h["x-pm-signature"]), (ts + "GET" + path).encode())
            return True
        except Exception:  # noqa: BLE001
            self.stats["bad_sig"] += 1
            return False

    # -- server
    def start(self):
        self.srv = socket.socket()
        self.srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.srv.bind(("127.0.0.1", 0))
        self.srv.listen(32)
        self.port = self.srv.getsockname()[1]
        threading.Thread(target=self.accept, daemon=True).start()
        threading.Thread(target=self.beats, daemon=True).start()
        return self.port

    def accept(self):
        while True:
            try:
                c, _ = self.srv.accept()
            except OSError:
                return
            threading.Thread(target=self.handle, args=(c,), daemon=True).start()

    def handle(self, c):
        try:
            data = b""
            while b"\r\n\r\n" not in data:
                ch = c.recv(65536)
                if not ch:
                    return
                data += ch
            head = data.split(b"\r\n\r\n", 1)[0]
            lines = head.decode().split("\r\n")
            method, target, _ = lines[0].split(" ", 2)
            h = {k.strip().lower(): v.strip() for k, v in (ln.split(":", 1) for ln in lines[1:] if ":" in ln)}
            u = urllib.parse.urlsplit(target)
            parts = u.path.strip("/").split("/")
            if u.path == "/v1/ws/markets":
                return self.ws(c, h, u.path)
            if method == "GET" and len(parts) == 4 and parts[:2] == ["v2", "leagues"] and parts[3] == "events":
                with self.lock:
                    self.stats["listing"] += 1
                    evs = [{k: v for k, v in ev.items() if k != "markets"} for ev in self.events.get(parts[2], [])]
                return self.reply(c, 200, {"events": evs})
            if method == "GET" and len(parts) == 4 and parts[:3] == ["v1", "events", "slug"]:
                with self.lock:
                    ev = next((ev for evs in self.events.values() for ev in evs if ev["slug"] == parts[3]), None)
                    ev = json.loads(json.dumps(ev)) if ev else None
                return self.reply(c, 200, {"event": ev}) if ev else self.reply(c, 404, {"message": "not found"})
            return self.reply(c, 404, {"message": "not found"})
        except OSError:
            pass
        finally:
            try:
                c.close()
            except OSError:
                pass

    def reply(self, c, st, obj):
        b = json.dumps(obj).encode()
        c.sendall(f"HTTP/1.1 {st} X\r\nContent-Type: application/json\r\nContent-Length: {len(b)}\r\nConnection: close\r\n\r\n".encode() + b)

    # -- websocket
    def ws(self, c, h, path):
        if not self.verify(h, path):
            return self.reply(c, 401, {"code": 16, "message": "invalid signature"})
        acc = base64.b64encode(hashlib.sha1((h["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode()
        c.sendall(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                   f"Sec-WebSocket-Accept: {acc}\r\n\r\n").encode())
        conn = {"sock": c, "subs": {}, "wl": threading.Lock(), "alive": True, "mute": False}
        with self.lock:
            self.conns.append(conn)
            self.stats["connections"] += 1
        buf = [b""]

        def read(n):
            while len(buf[0]) < n:
                ch = c.recv(65536)
                if not ch:
                    raise OSError("closed")
                buf[0] += ch
            out, buf[0] = buf[0][:n], buf[0][n:]
            return out
        try:
            parts = []
            while conn["alive"]:
                b0, b1 = read(2)
                op, n = b0 & 0x0F, b1 & 0x7F
                if n == 126:
                    n = struct.unpack(">H", read(2))[0]
                elif n == 127:
                    n = struct.unpack(">Q", read(8))[0]
                mask = read(4) if b1 & 0x80 else b"\0\0\0\0"
                data = bytes(x ^ mask[i % 4] for i, x in enumerate(read(n)))
                if op == 0x8:
                    break
                if op == 0x9:
                    self.stats["pings"] += 1
                    if not conn["mute"]:
                        self.send(conn, data, 0xA)
                    continue
                if op == 0xA:
                    continue
                parts.append(data)
                if b0 & 0x80:
                    msg, parts = json.loads(b"".join(parts)), []
                    self.verb(conn, msg)
        except (OSError, ValueError):
            pass
        finally:
            conn["alive"] = False
            with self.lock:
                if conn in self.conns:
                    self.conns.remove(conn)

    def beats(self):
        while True:
            time.sleep(self.beat_s)
            with self.lock:
                conns = [c for c in self.conns if not c["mute"]]
            for c in conns:
                self.send(c, {"heartbeat": {}})

    def send(self, conn, payload, op=0x1):
        if isinstance(payload, (dict, list)):
            payload = json.dumps(payload).encode()
        n = len(payload)
        head = bytes([0x80 | op]) + (bytes([n]) if n < 126 else bytes([126]) + struct.pack(">H", n) if n < 65536 else bytes([127]) + struct.pack(">Q", n))
        try:
            with conn["wl"]:
                conn["sock"].sendall(head + payload)
        except OSError:
            conn["alive"] = False

    def verb(self, conn, msg):
        if "subscribe" in msg:
            s = msg["subscribe"] or {}
            rid = s.get("requestId") or s.get("request_id")
            slugs = s.get("marketSlugs") or s.get("market_slugs") or []
            typ = s.get("subscriptionType") or s.get("subscription_type")
            with self.lock:
                self.stats["subscribe"].append(len(slugs))
                self.stats["keys"] |= set(s)
                full = len(conn["subs"]) >= self.max_subs   # (Polymarket, 12-6: the 11th on a connection is turned away)
                bad = (len(slugs) > 100 or not rid or typ not in ("SUBSCRIPTION_TYPE_MARKET_DATA", 1)
                       or rid in conn["subs"] or any(self.market(x) is None or x in self.unknown for x in slugs))
                if full:
                    self.stats["full"] = self.stats.get("full", 0) + 1
                elif bad:
                    self.stats["refused"] += 1
                else:
                    conn["subs"][rid] = list(slugs)
                    mds = [self.md(x) for x in slugs]
            if full:
                return self.send(conn, {"requestId": rid, "error": "max subscriptions per connection reached"})
            if bad:
                return self.send(conn, {"requestId": rid, "error": "subscription refused"})
            for md in mds:   # each market's book as it is now
                self.send(conn, {"requestId": rid, "subscriptionType": "SUBSCRIPTION_TYPE_MARKET_DATA", "marketData": md})
            return
        if "unsubscribe" in msg:
            s = msg["unsubscribe"] or {}
            rid = s.get("requestId") or s.get("request_id")
            with self.lock:
                self.stats["unsubscribe"].append(rid)
                conn["subs"].pop(rid, None)
            return
        self.send(conn, {"error": "unknown request"})

    # -- the market moving
    def push(self, slug):
        with self.lock:
            md = self.md(slug)
            to = [(c, rid) for c in self.conns if not c["mute"] for rid, ss in c["subs"].items() if slug in ss]
        for c, rid in to:
            self.send(c, {"requestId": rid, "subscriptionType": "SUBSCRIPTION_TYPE_MARKET_DATA", "marketData": md})

    def book(self, slug, bids, offers, state=OPEN):
        with self.lock:
            self.books[slug] = {"bids": list(bids), "offers": list(offers), "state": state}
        self.push(slug)

    def close(self, slug, state="MARKET_STATE_EXPIRED"):
        with self.lock:
            self.state(slug)["state"] = state
        self.push(slug)

    def subscribed(self):
        """Every slug some open connection is subscribed to, and the size of each subscription."""
        with self.lock:
            subs = [ss for c in self.conns for ss in c["subs"].values()]
        return {x for ss in subs for x in ss}, [len(ss) for ss in subs]

    def mute(self):
        with self.lock:
            for c in self.conns:
                c["mute"] = True

    def drop(self):
        with self.lock:
            conns = list(self.conns)
        for c in conns:
            c["alive"] = False
            try:
                c["sock"].shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
