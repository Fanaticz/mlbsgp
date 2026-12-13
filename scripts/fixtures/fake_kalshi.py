#!/usr/bin/env python3
"""A stand-in for Kalshi, for scripts/kalshi_live_check.py: the unsigned REST listing (GET /trade-api/v2/markets,
by series, cursor paged) and the signed websocket (/trade-api/ws/v2) with the orderbook_delta channel as
docs.kalshi.com describes it: subscribe, update_subscription (add_markets, delete_markets), unsubscribe, a snapshot
a market, deltas, seq per subscription, a Ping every ping_s. The upgrade's signature is checked against one public
key the check makes at run time (never a real one).

  FakeKalshi(series, key_id, public_pem, page=3, ping_s=1.0).start() -> port
  .move(ticker, side, price, delta)    a book change, sent as a delta     .gap(...)  the same, one seq skipped
  .overflow(ticker, silent)            Kalshi ends a subscription (code 25), as on 12-13; per_conn() the markets a connection
  .add(series, market) / .close(ticker)   a market listed / no longer listed (closed)
  .drop()                              every connection cut, no Close frame
  .stats                               counters: listing calls, connections, bad signatures, commands, pongs
"""
import base64
import hashlib
import json
import socket
import struct
import threading
import time
import urllib.parse

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ed25519, padding
from cryptography.hazmat.primitives.serialization import load_pem_public_key

WS_PATH = "/trade-api/ws/v2"


class FakeKalshi:
    def __init__(self, series, key_id, public_pem, page=3, ping_s=1.0, unknown=()):
        self.series = series          # series ticker -> [market dicts, as the listing gives them]
        self.key_id, self.pub = key_id, load_pem_public_key(public_pem.encode())
        self.page, self.ping_s = page, ping_s
        self.unknown = set(unknown)   # listed, but the websocket says it doesn't know them (code 16)
        self.book = {}                # ticker -> {"yes": {price str: qty}, "no": {...}}
        self.closed = set()
        self.lock = threading.Lock()
        self.conns = []
        self.stats = {"listing": {}, "cursor_pages": 0, "connections": 0, "bad_sig": 0, "subscribe": 0, "add": [],
                      "delete": [], "unsubscribe": 0, "pongs": 0, "snapshots": 0, "refused": 0}

    # -- the market moving
    def set_book(self, ticker, yes, no):
        with self.lock:
            self.book[ticker] = {"yes": {p: q for p, q in yes}, "no": {p: q for p, q in no}}

    def move(self, ticker, side, price, delta, skip=0):
        with self.lock:
            b = self.book.setdefault(ticker, {"yes": {}, "no": {}})[side]
            q = round(float(b.get(price, "0")) + delta, 2)
            if q > 0:
                b[price] = f"{q:.2f}"
            else:
                b.pop(price, None)
            conns = [c for c in self.conns if ticker in c["subs"]]
        for c in conns:
            with c["sl"]:
                c["seq"] += 1 + skip   # skip: that many messages lost on the way
                self.send(c, {"type": "orderbook_delta", "sid": c["sid"], "seq": c["seq"],
                              "msg": {"market_id": "x", "market_ticker": ticker, "price_dollars": price,
                                      "delta_fp": f"{delta:.2f}", "side": side, "ts": "2026-12-05T00:00:00Z"}})

    def gap(self, ticker, side, price, delta):
        self.move(ticker, side, price, delta, skip=1)

    def overflow(self, ticker=None, silent=False):
        """Kalshi ends a subscription as it did on 12-13 ("Subscription buffer overflow", code 25): an error on the
        sid, then nothing more on it, and an update naming it is "Unknown subscription ID". The connection's whose
        subscription holds `ticker`, else every one. silent: no error sent (an end the feed never hears of)."""
        with self.lock:
            conns = list(self.conns)
        for c in conns:
            with c["sl"]:
                if c["sid"] is None or (ticker is not None and ticker not in c["subs"]):
                    continue
                c["seq"] += 1
                if not silent:
                    self.send(c, {"type": "error", "sid": c["sid"], "seq": c["seq"],
                                  "msg": {"code": 25, "msg": "Subscription buffer overflow"}})
                c["sid"], c["subs"] = None, set()
        self.stats["overflows"] = self.stats.get("overflows", 0) + 1

    def per_conn(self):
        """The markets on each live connection's subscription."""
        with self.lock:
            return [len(c["subs"]) for c in self.conns if c["sid"] is not None]

    def add(self, series, market):
        with self.lock:
            self.series.setdefault(series, []).append(market)

    def close(self, ticker):
        with self.lock:
            self.closed.add(ticker)

    def drop(self):
        with self.lock:
            conns = list(self.conns)
        for c in conns:
            c["alive"] = False
            try:
                c["sock"].shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

    def subs(self):
        with self.lock:
            return set().union(*[c["subs"] for c in self.conns]) if self.conns else set()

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
            head = data.split(b"\r\n\r\n", 1)[0]
            lines = head.decode().split("\r\n")
            method, target, _ = lines[0].split(" ", 2)
            h = {k.strip().lower(): v.strip() for k, v in (ln.split(":", 1) for ln in lines[1:] if ":" in ln)}
            u = urllib.parse.urlsplit(target)
            if u.path == WS_PATH:
                return self.ws(c, h, u)
            if u.path == "/trade-api/v2/markets" and method == "GET":
                return self.listing(c, dict(urllib.parse.parse_qsl(u.query)))
            return self.reply(c, 404, {"error": {"code": "not_found", "message": "not found"}})
        except OSError:
            pass
        finally:
            try:
                c.close()
            except OSError:
                pass

    def listing(self, c, q):
        s = q.get("series_ticker")
        with self.lock:
            self.stats["listing"][s] = self.stats["listing"].get(s, 0) + 1
            ms = [json.loads(json.dumps(m)) for m in self.series.get(s, []) if m["ticker"] not in self.closed]
        if q.get("status") != "open":
            return self.reply(c, 400, {"error": {"code": "bad_request", "message": "this fake lists open markets only"}})
        at = int(q.get("cursor") or 0)
        if at:
            self.stats["cursor_pages"] += 1
        part = ms[at:at + self.page]
        nxt = str(at + self.page) if at + self.page < len(ms) else ""
        return self.reply(c, 200, {"markets": part, "cursor": nxt})

    def reply(self, c, st, obj):
        b = json.dumps(obj).encode()
        c.sendall(f"HTTP/1.1 {st} X\r\nContent-Type: application/json\r\nContent-Length: {len(b)}\r\nConnection: close\r\n\r\n".encode() + b)

    def verify(self, h, path):
        try:
            if h.get("kalshi-access-key") != self.key_id:
                return False
            ts = h["kalshi-access-timestamp"]
            if abs(int(ts) - time.time() * 1000) > 30000:
                return False
            sig, text = base64.b64decode(h["kalshi-access-signature"]), (ts + "GET" + path).encode()
            if isinstance(self.pub, ed25519.Ed25519PublicKey):
                self.pub.verify(sig, text)
            else:
                self.pub.verify(sig, text, padding.PSS(mgf=padding.MGF1(hashes.SHA256()), salt_length=padding.PSS.DIGEST_LENGTH),
                                hashes.SHA256())
            return True
        except Exception:  # noqa: BLE001
            self.stats["bad_sig"] += 1
            return False

    # -- websocket
    def ws(self, c, h, u):
        if not self.verify(h, u.path):
            return self.reply(c, 401, {"error": {"code": "authentication_error", "message": "invalid signature"}})
        acc = base64.b64encode(hashlib.sha1((h["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode()
        c.sendall(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                   f"Sec-WebSocket-Accept: {acc}\r\n\r\n").encode())
        conn = {"sock": c, "subs": set(), "sid": None, "seq": 0, "next_sid": 0, "wl": threading.Lock(), "sl": threading.Lock(),
                "alive": True, "pong": time.time()}
        with self.lock:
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
                    self.command(conn, msg)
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

    def snapshots(self, conn, tickers):
        for t in tickers:
            with self.lock:
                b = self.book.get(t, {"yes": {}, "no": {}})
                msg = {"market_ticker": t, "market_id": "x"}
                for side in ("yes", "no"):   # an empty side is left out, as Kalshi does
                    if b[side]:
                        msg[f"{side}_dollars_fp"] = sorted([p, q] for p, q in b[side].items())
                self.stats["snapshots"] += 1
            conn["seq"] += 1
            self.send(conn, {"type": "orderbook_snapshot", "sid": conn["sid"], "seq": conn["seq"], "msg": msg})

    def command(self, conn, msg):
        n, cmd, p = msg.get("id"), msg.get("cmd"), msg.get("params") or {}
        with conn["sl"]:   # (a book change waits while a command's replies go out, so seq stays in order)
            tickers = list(p.get("market_tickers") or [])
            if cmd in ("subscribe", "update_subscription") and p.get("action", "add_markets") == "add_markets":
                bad = [t for t in tickers if t in self.unknown or not any(t == m["ticker"] for ms in self.series.values() for m in ms)]
                if bad:
                    self.stats["refused"] += 1
                    return self.send(conn, {"id": n, "type": "error", "msg": {"code": 16, "msg": "Market not found"}})
            if cmd == "subscribe":
                if p.get("channels") != ["orderbook_delta"]:
                    return self.send(conn, {"id": n, "type": "error", "msg": {"code": 8, "msg": "Unknown channel name"}})
                if conn["sid"] is not None:
                    # As Kalshi does (seen 12-13): a second subscribe on the channel is the one it has, the markets
                    # added to it, answered "ok" on its sid. One subscription a channel a connection.
                    conn["seq"] += 1
                    conn["subs"] |= set(tickers)
                    self.stats["subscribe_again"] = self.stats.get("subscribe_again", 0) + 1
                    self.send(conn, {"id": n, "sid": conn["sid"], "seq": conn["seq"], "type": "ok", "msg": {"market_tickers": sorted(conn["subs"])}})
                    return self.snapshots(conn, tickers)
                conn["next_sid"] += 1
                conn["sid"], conn["seq"], conn["subs"] = conn["next_sid"], 0, set(tickers)
                self.stats["subscribe"] += 1
                self.send(conn, {"id": n, "type": "subscribed", "msg": {"channel": "orderbook_delta", "sid": conn["sid"]}})
                return self.snapshots(conn, tickers)
            if cmd == "update_subscription":
                if p.get("sids") != [conn["sid"]]:
                    return self.send(conn, {"id": n, "type": "error", "msg": {"code": 7, "msg": "Unknown subscription ID"}})
                conn["seq"] += 1   # (the reply takes a seq too, as Kalshi's update reply carries one)
                if p.get("action") == "add_markets":
                    self.stats["add"].append(len(tickers))
                    conn["subs"] |= set(tickers)
                    self.send(conn, {"id": n, "sid": conn["sid"], "seq": conn["seq"], "type": "ok", "msg": {"market_tickers": sorted(conn["subs"])}})
                    return self.snapshots(conn, tickers)
                if p.get("action") == "delete_markets":
                    self.stats["delete"].append(list(tickers))
                    conn["subs"] -= set(tickers)
                    return self.send(conn, {"id": n, "sid": conn["sid"], "seq": conn["seq"], "type": "ok", "msg": {"market_tickers": sorted(conn["subs"])}})
                return self.send(conn, {"id": n, "type": "error", "msg": {"code": 13, "msg": "Unsupported action"}})
            if cmd == "unsubscribe":
                self.stats["unsubscribe"] += 1
                old = conn["sid"]
                if old in (p.get("sids") or []):
                    conn["sid"], conn["subs"] = None, set()
                return self.send(conn, {"id": n, "sid": old, "seq": conn["seq"] + 1, "type": "unsubscribed"})
            return self.send(conn, {"id": n, "type": "error", "msg": {"code": 5, "msg": "Unknown command"}})
