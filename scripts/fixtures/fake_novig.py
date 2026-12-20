#!/usr/bin/env python3
"""A stand-in for Novig, for scripts/novig_live_check.py: the public catalog, a signed GET /v3/limits, and the
signed websocket (GET /v3/ws) with the bbo channel as docs.novig.com/api/streaming describes it (a snapshot per
subscribe, seq per market, lifecycle deltas, a Ping every PING_S). Signatures are checked against one registered
public key (Novig's published Ed25519 test key; never a real one). The `stream` bucket is kept as Novig keeps it,
and a request over it is refused with RATE_LIMIT_EXCEEDED, so the check can see the feed never draws one.

  FakeNovig(markets, key_id, public_pem, cap=..., burst=..., rate=...).start() -> port
  .bid(mid, oid, price, qty)   a bbo delta     .gap(mid, oid, price)  the same, with one seq skipped
  .close_market(mid)           lifecycle CLOSE  .drop()               every connection cut, no Close frame
  .stats                       counters: catalog hits by league, subscribes, snapshots, refusals, pongs, connections
"""
import base64
import hashlib
import json
import socket
import struct
import threading
import time
import urllib.parse

from cryptography.hazmat.primitives.serialization import load_pem_public_key
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives import hashes


def canon(ts, method, path, query, body):
    pairs = sorted(p.partition("=")[::2] for p in query.split("&") if p) if query else []
    return "\n".join(["NOVIG-V3", ts, method, path, "&".join(f"{k}={v}" for k, v in pairs), hashlib.sha256(body).hexdigest()])


class FakeNovig:
    def __init__(self, markets, key_id, public_pem, cap=8192, burst=512, rate=32.0, ping_s=1.0, ws_unknown=(),
                 key_cap=None, max_conns=None):
        self.markets = markets            # league -> [catalog items]
        self.key_id, self.pub = key_id, load_pem_public_key(public_pem.encode())
        self.cap, self.burst, self.rate, self.ping_s = cap, float(burst), float(rate), ping_s
        self.ws_unknown = set(ws_unknown)  # in the catalog, but not known to the websocket (MARKET_NOT_FOUND)
        # cap is a connection's, as Novig's docs say. key_cap: a cap across the key's connections too (what the docs
        # do not say; for the check of the feed's fallback). max_conns: a further upgrade is answered 429.
        self.key_cap, self.max_conns = key_cap, max_conns
        self.lock = threading.Lock()
        self.seq, self.closed = {}, set()
        self.conns = []
        self.stats = {"catalog": {}, "subscribe": [], "snapshot": 0, "refused": [], "pongs": 0, "connections": 0,
                      "bad_sig": 0, "limits": 0, "unsubscribe": 0}
        self.tokens, self.at = float(burst), time.time()

    # -- lookups
    def item(self, mid):
        for its in self.markets.values():
            for it in its:
                if it["marketId"] == mid:
                    return it
        return None

    def bbo(self, mid):
        it = self.item(mid)
        return {o["outcomeId"]: dict(o["bid"]) for o in it["outcomes"] if o.get("bid")}

    def verify(self, h, method, path, query, body):
        try:
            if h.get("novig-key-id") != self.key_id:
                return False
            ts = h["novig-timestamp"]
            if abs(int(ts) - time.time() * 1000) > 30000:
                return False
            sig = base64.b64decode(h["novig-signature"])
            text = canon(ts, method, path, query, body).encode()
            if isinstance(self.pub, ec.EllipticCurvePublicKey):
                self.pub.verify(sig, text, ec.ECDSA(hashes.SHA256()))
            else:
                self.pub.verify(sig, text)
            return True
        except Exception:  # noqa: BLE001
            self.stats["bad_sig"] += 1
            return False

    def take(self, cost):
        now = time.time()
        self.tokens, self.at = min(self.burst, self.tokens + (now - self.at) * self.rate), now
        cost = min(cost, self.burst)
        if self.tokens + 1e-6 < cost:
            return False
        self.tokens -= cost
        return True

    # -- server
    def start(self):
        self.srv = socket.socket()
        self.srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.srv.bind(("127.0.0.1", 0))
        self.srv.listen(16)
        self.port = self.srv.getsockname()[1]
        threading.Thread(target=self.accept, daemon=True).start()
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
            head, body = data.split(b"\r\n\r\n", 1)
            lines = head.decode().split("\r\n")
            method, target, _ = lines[0].split(" ", 2)
            h = {k.strip().lower(): v.strip() for k, v in (ln.split(":", 1) for ln in lines[1:] if ":" in ln)}
            n = int(h.get("content-length") or 0)
            while len(body) < n:
                body += c.recv(65536)
            u = urllib.parse.urlsplit(target)
            if u.path == "/v3/ws":
                return self.ws(c, h, u)
            if u.path == "/v3/public/catalog/markets":
                q = dict(urllib.parse.parse_qsl(u.query))
                lg = q.get("league")
                with self.lock:
                    self.stats["catalog"][lg] = self.stats["catalog"].get(lg, 0) + 1
                    types = set(q["marketType"].split(",")) if q.get("marketType") else None
                    items = [json.loads(json.dumps(it)) for it in self.markets.get(lg, [])
                             if it["marketId"] not in self.closed and (types is None or it["marketType"] in types)]
                return self.reply(c, 200, {"items": items, "next": None})
            if u.path == "/v3/limits":
                if not self.verify(h, method, u.path, u.query, body):
                    return self.reply(c, 401, {"code": "SIGNATURE_REJECTED", "message": "signature verification failed"})
                self.stats["limits"] += 1
                return self.reply(c, 200, {"stream": {"capacity": self.burst, "refillPerSec": self.rate}, "maxWatchedMarkets": self.cap})
            if u.path.startswith("/v3/echo") or u.path.startswith("/v3/account/subaccounts"):
                return self.account(c, h, method, u, body)
            return self.reply(c, 404, {"code": "NOT_FOUND"})
        except OSError:
            pass
        finally:
            try:
                c.close()
            except OSError:
                pass

    def account(self, c, h, method, u, body):
        """POST /v3/echo, GET/POST /v3/account/subaccounts, POST /v3/account/subaccounts/{id}/keys (the key script)."""
        if not self.verify(h, method, u.path, u.query, body):
            return self.reply(c, 401, {"code": "SIGNATURE_REJECTED", "message": "signature verification failed"})
        if h.get("content-length") and h.get("content-type") != "application/json":
            return self.reply(c, 400, {"code": "INVALID_BODY"})
        j = json.loads(body) if body else None
        subs = self.stats.setdefault("subaccounts", [])
        keys = self.stats.setdefault("keys", [])
        if u.path == "/v3/echo" and method == "POST":
            return self.reply(c, 200, j)
        if u.path == "/v3/account/subaccounts" and method == "GET":
            return self.reply(c, 200, [{"keyId": x["keyId"], "label": x["label"], "balance": "0.00000"} for x in subs])
        if u.path == "/v3/account/subaccounts" and method == "POST":
            load_pem_public_key(j["publicKey"].encode())
            x = {"keyId": f"sub-{len(subs) + 1:04d}-0000-0000-0000-000000000000", "label": j["label"], "algorithm": j["algorithm"]}
            subs.append(x)
            return self.reply(c, 201, dict(x, balance="0.00000"))
        parts = u.path.split("/")
        if len(parts) == 6 and parts[5] == "keys" and method == "POST":
            if parts[4] not in {x["keyId"] for x in subs}:
                return self.reply(c, 404, {"code": "SUBACCOUNT_NOT_FOUND"})
            load_pem_public_key(j["publicKey"].encode())
            k = {"keyId": f"read-{len(keys) + 1:04d}-0000-0000-0000-000000000000", "scope": j.get("scope"), "sub": parts[4],
                 "name": j.get("name"), "publicKey": j["publicKey"]}
            keys.append(k)
            return self.reply(c, 201, {"keyId": k["keyId"], "scope": k["scope"], "fingerprint": "sha256:x"})
        return self.reply(c, 404, {"code": "NOT_FOUND"})

    def reply(self, c, st, obj):
        b = json.dumps(obj).encode()
        c.sendall(f"HTTP/1.1 {st} X\r\nContent-Type: application/json\r\nContent-Length: {len(b)}\r\nConnection: close\r\n\r\n".encode() + b)

    # -- websocket
    def ws(self, c, h, u):
        if not self.verify(h, "GET", u.path, u.query, b""):
            return self.reply(c, 401, {"code": "SIGNATURE_REJECTED", "message": "signature verification failed"})
        with self.lock:
            if self.max_conns is not None and len(self.conns) >= self.max_conns:
                self.stats["refused"].append("TOO_MANY_CONNECTIONS")
                return self.reply(c, 429, {"code": "TOO_MANY_CONNECTIONS", "message": "too many connections"})
        acc = base64.b64encode(hashlib.sha1((h["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode()
        c.sendall(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                   f"Sec-WebSocket-Accept: {acc}\r\n\r\n").encode())
        conn = {"sock": c, "subs": set(), "wl": threading.Lock(), "alive": True, "pong": time.time()}
        with self.lock:
            self.take(32)   # (the upgrade costs 32 of the stream bucket)
            self.conns.append(conn)
            self.stats["connections"] += 1
        threading.Thread(target=self.pinger, args=(conn,), daemon=True).start()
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
                if op == 0xA:
                    conn["pong"] = time.time()
                    self.stats["pongs"] += 1
                    continue
                if op == 0x8:
                    break
                if op == 0x9:
                    self.send(conn, data, 0xA)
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

    def pinger(self, conn):
        while conn["alive"]:
            time.sleep(self.ping_s)
            if time.time() - conn["pong"] > 2 * self.ping_s + 1:   # no Pong between two Pings: dropped
                conn["alive"] = False
                try:
                    conn["sock"].shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass
                return
            self.send(conn, b"", 0x9)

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

    def snap(self, mids):
        out = {}
        for m in mids:
            it = self.item(m)
            out[m] = {"eventId": it["eventId"], "bbo": {"seq": self.seq.get(m, 0), "bbo": self.bbo(m)},
                      "lifecycle": {"seq": 1, "status": "CLOSED" if m in self.closed else "OPEN"}}
        return out

    def verb(self, conn, msg):
        n = msg.get("nonce")
        if "subscribe" in msg or "snapshot" in msg:
            sub = "subscribe" in msg
            mids = list(((msg.get("subscribe") or msg.get("snapshot")) or {}).get("markets", {}))
            with self.lock:
                if not self.take(8 * len(mids)):
                    self.stats["refused"].append("RATE_LIMIT_EXCEEDED")
                    # a frame that hits the throttle gets a reply with no nonce (Novig's Nonces section)
                    return self.send(conn, {"error": {"code": "RATE_LIMIT_EXCEEDED", "message": "Rate limit exceeded."}})
                if any(self.item(m) is None or m in self.ws_unknown for m in mids):
                    self.stats["refused"].append("MARKET_NOT_FOUND")
                    return self.send(conn, {"nonce": n, "error": {"code": "MARKET_NOT_FOUND", "message": "market not found"}})
                if sub and (len(conn["subs"] | set(mids)) > self.cap or (self.key_cap is not None and
                            len(set().union(*[x["subs"] for x in self.conns]) | set(mids)) > self.key_cap)):
                    self.stats["refused"].append("SUBSCRIPTION_LIMIT_EXCEEDED")
                    return self.send(conn, {"nonce": n, "error": {"code": "SUBSCRIPTION_LIMIT_EXCEEDED"}})
                if sub:
                    conn["subs"] |= set(mids)
                    self.stats["subscribe"].append((time.time(), len(mids)))
                else:
                    self.stats["snapshot"] += 1
                body = {"nonce": n, "ts": int(time.time() * 1000), "snapshot": self.snap(mids)}
                if sub:
                    body["subscribed"] = {"markets": {m: "bbo" for m in mids}, "events": {}, "private": []}
            return self.send(conn, body)
        if "unsubscribe" in msg:
            with self.lock:
                self.stats["unsubscribe"] += 1
                gone = [s.split(":", 1)[1] for s in msg["unsubscribe"] if s.startswith("market:")]
                conn["subs"] -= set(gone)
            return self.send(conn, {"nonce": n, "unsubscribed": {"markets": {m: "bbo" for m in gone}, "events": {}, "private": []}})
        return self.send(conn, {"nonce": n, "error": {"code": "INVALID_REQUEST"}})

    # -- the market moving
    def push(self, mid, body):
        with self.lock:
            conns = [c for c in self.conns if mid in c["subs"]]
        for c in conns:
            self.send(c, {"ts": int(time.time() * 1000), "delta": {mid: dict(body, eventId=self.item(mid)["eventId"])}})

    def _set(self, mid, oid, price, qty):
        for o in self.item(mid)["outcomes"]:
            if o["outcomeId"] == oid:
                if price is None:
                    o.pop("bid", None)
                else:
                    o["bid"] = {"price": price, "qty": qty}

    def bid(self, mid, oid, price, qty=100):
        with self.lock:
            self._set(mid, oid, price, qty)
            self.seq[mid] = self.seq.get(mid, 0) + 1
            s = self.seq[mid]
        self.push(mid, {"bbo": {"seq": s, "deltas": [{"outcomeId": oid, "bbo": {"price": price, "qty": qty}} if price else {"outcomeId": oid}]}})

    def gap(self, mid, oid, price, qty=100):
        """The price moves twice; the first message is lost."""
        with self.lock:
            self._set(mid, oid, price, qty)
            self.seq[mid] = self.seq.get(mid, 0) + 2
            s = self.seq[mid]
        self.push(mid, {"bbo": {"seq": s, "deltas": [{"outcomeId": oid, "bbo": {"price": price, "qty": qty}}]}})

    def close_market(self, mid):
        with self.lock:
            self.closed.add(mid)
        self.push(mid, {"lifecycle": {"seq": 2, "deltas": [{"kind": "CLOSE", "status": "CLOSED"}]}})

    def drop(self, only=None):
        """Close every connection, or only the one opened only-th (0 the first)."""
        with self.lock:
            conns = list(self.conns) if only is None else self.conns[only:only + 1]
        for c in conns:
            c["alive"] = False
            try:
                c["sock"].shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
