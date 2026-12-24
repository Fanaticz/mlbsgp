#!/usr/bin/env python3
"""A stand-in for ProphetX, for scripts/px_live_check.py: its public list of games, the Trading API's login and
markets (/v4/mm/get_multiple_markets), and its websocket as docs.prophetx.co describes it (Pusher's protocol): the
connection-config, the registration that signs each channel (POST /v4/mm/websocket), subscribe, health_check, and
v2.market_selections with its base64 payload.

  FakeProphetx(games, limit=400).start() -> port
      games: {tournament id: {event id: {"starts": s, "teams": [(id, code, name), ...], "markets": [v4 market, ...]}}}
  .offer(strike id, [(price, quantity, value), ...], tell=True)   one side's offers; tell: sent to its channel
  .status(event id, market id, op)      a market that stops trading ("d") or trades again ("u"), on the tournament's channel
  .drop()                               every socket cut
  .refuse = (status, body)              the registration answers this; None: as usual
  .stats                                counters: logins, lists, registers (the bodies), subscribed channels, bad auth
"""
import base64
import hashlib
import json
import socket
import struct
import threading
import time
import urllib.parse


class FakeProphetx:
    def __init__(self, games, limit=400):
        self.games, self.limit, self.refuse = games, limit, None
        self.lock, self.conns, self.seq, self.n = threading.RLock(), [], 0, 0
        self.stats = {"login": 0, "lists": 0, "registers": [], "signin": 0, "bad": 0, "pings": 0, "unsubscribed": []}

    # -- the markets
    def strikes(self):
        """(tournament, event id, market, strike dict) of every strike."""
        for t, evs in self.games.items():
            for eid, e in evs.items():
                for m in e["markets"]:
                    for s in m.get("market_strikes") or [m]:
                        yield t, eid, m, s

    def offer(self, sid, offers, tell=True):
        with self.lock:
            for t, eid, m, s in self.strikes():
                for side in s["selections"]:
                    if side[0]["strike_id"] != sid:
                        continue
                    base = {k: side[0][k] for k in ("outcome_id", "strike_id", "name", "line", "competitor_id") if k in side[0]}
                    side[:] = [dict(base, price=p, quantity=q, **({} if v is None else {"value": v})) for p, q, v in offers] or [dict(base, price=None)]
                    if tell:
                        self.seq += 1
                        self.event(self.channel(eid, m["sub_type"]), "v2.market_selections", "market_selections", "c",
                                   {"sport_event_id": eid, "info": {"sequence_number": self.seq, "selections": s["selections"]}})
                    return
        raise KeyError(sid)

    def status(self, t, eid, mid, op):
        self.event(f"private-tournament-{t}", "market", "market", op, {"info": {"id": mid, "sport_event_id": eid, "status": "active" if op != "d" else "deactivated"}})

    @staticmethod
    def channel(eid, sub):
        own = sub.startswith(("player_", "team_", "to_score"))
        return f"private-event-{eid}-{sub}" if own else f"private-event-{eid}"

    def event(self, channel, name, kind, op, body):
        env = {"change_type": kind, "op": op, "payload": base64.b64encode(json.dumps(body).encode()).decode(), "timestamp": int(time.time() * 1000)}
        for c in list(self.conns):
            if channel in c["subs"]:
                self.send(c, {"event": name, "channel": channel, "data": json.dumps(env)})

    def subs(self):
        return set().union(*[c["subs"] for c in self.conns]) if self.conns else set()

    def drop(self):
        for c in list(self.conns):
            c["alive"] = False
            try:
                c["sock"].shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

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
            while len(body) < int(h.get("content-length") or 0):
                body += c.recv(65536)
            u = urllib.parse.urlsplit(target)
            if u.path.startswith("/app/"):
                return self.ws(c, h)
            st, obj = self.answer(method, u.path, dict(urllib.parse.parse_qsl(u.query)), json.loads(body) if body else None, h)
            b = json.dumps(obj).encode()
            c.sendall(f"HTTP/1.1 {st} X\r\nContent-Type: application/json\r\nContent-Length: {len(b)}\r\nConnection: close\r\n\r\n".encode() + b)
        except OSError:
            pass
        finally:
            try:
                c.close()
            except OSError:
                pass

    def answer(self, method, path, q, body, h):
        iso = lambda s: time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(s))   # noqa: E731
        with self.lock:
            if path.startswith("/public/v1/tournaments/"):
                evs = self.games.get(path.split("/")[4], {})
                return 200, {"data": [{"id": int(i), "scheduled": iso(e["starts"]), "status": "not_started",
                                       "competitors": [{"id": a, "abbreviation": b, "name": n} for a, b, n in e["teams"]]} for i, e in evs.items()]}
            if path == "/partner/auth/login":
                self.stats["login"] += 1
                return 200, {"data": {"access_token": "tok"}}
            if h.get("authorization") != "Bearer tok":
                return 401, {"error": "unauthorized"}
            if path == "/partner/websocket/connection-config":
                return 200, {"key": "appkey", "ws_host": "ws.invalid"}
            if path == "/partner/v4/mm/get_multiple_markets":
                self.stats["lists"] += 1
                want = set(str(q.get("event_ids") or "").split(","))
                return 200, {"data": {i: {"markets": json.loads(json.dumps(e["markets"]))} for evs in self.games.values() for i, e in evs.items() if i in want}}
            if path == "/partner/v4/mm/websocket" and method == "POST":
                self.stats["registers"].append(body)
                if self.refuse:
                    return self.refuse
                if h.get("x-cftc-terminology") != "true" or body.get("service") != "pusher":
                    return 400, {"error": "bad_request"}
                out = [{"channel_name": "private-user-1", "auth": self.sign(body["socket_id"], "private-user-1"), "scope": {}}]
                for s in body["subscriptions"]:
                    for i in s["ids"]:
                        name, sc = {"tournament": lambda i: (f"private-tournament-{i}", {"tournament_id": int(i)}),
                                    "event": lambda i: (f"private-event-{i}", {"event_id": int(i)}),
                                    "event_subtype": lambda i: ("private-event-" + i.replace(":", "-"),
                                                                {"event_id": int(i.split(":")[0]), "sub_type": i.split(":")[1]})}[s["type"]](i)
                        out.append({"channel_name": name, "auth": self.sign(body["socket_id"], name), "scope": sc})
                if len(out) - 1 > self.limit:
                    return 400, {"error": "exceed_subscription_count"}
                return 200, {"data": {"authenticated": {"auth": "in:" + body["socket_id"], "user_data": "{}"}, "authorized_channel": out,
                                      "channel_limit": self.limit}}
        return 404, {"error": "not_found"}

    @staticmethod
    def sign(sid, name):
        return "k:" + hashlib.sha256(f"{sid}:{name}".encode()).hexdigest()[:16]

    def ws(self, c, h):
        acc = base64.b64encode(hashlib.sha1((h["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode()
        c.sendall(f"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {acc}\r\n\r\n".encode())
        with self.lock:
            self.n += 1
            conn = {"sock": c, "subs": set(), "alive": True, "sid": f"{self.n}.{self.n}", "wl": threading.Lock()}
            self.conns.append(conn)
        self.send(conn, {"event": "pusher:connection_established", "data": json.dumps({"socket_id": conn["sid"], "activity_timeout": 120})})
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
            while conn["alive"]:
                b0, b1 = read(2)
                n = b1 & 0x7F
                n = struct.unpack(">H", read(2))[0] if n == 126 else struct.unpack(">Q", read(8))[0] if n == 127 else n
                mask = read(4) if b1 & 0x80 else b"\0\0\0\0"
                data = bytes(x ^ mask[i % 4] for i, x in enumerate(read(n)))
                if b0 & 0x0F == 0x8:
                    break
                if b0 & 0x0F == 0x1:
                    self.said(conn, json.loads(data))
        except (OSError, ValueError):
            pass
        finally:
            conn["alive"] = False
            with self.lock:
                self.conns.remove(conn)

    def said(self, conn, msg):
        ev, d = msg.get("event"), msg.get("data") or {}
        if ev == "pusher:ping":
            self.stats["pings"] += 1
            self.send(conn, {"event": "pusher:pong", "data": {}})
        elif ev == "pusher:signin":
            self.stats["signin"] += d.get("auth") == "in:" + conn["sid"]
        elif ev == "pusher:subscribe":
            if d.get("auth") != self.sign(conn["sid"], d["channel"]):
                self.stats["bad"] += 1
                return self.send(conn, {"event": "pusher:subscription_error", "channel": d["channel"], "data": {"status": 401}})
            conn["subs"].add(d["channel"])
            self.send(conn, {"event": "pusher_internal:subscription_succeeded", "channel": d["channel"], "data": "{}"})
        elif ev == "pusher:unsubscribe":
            conn["subs"].discard(d["channel"])
            self.stats["unsubscribed"].append(d["channel"])

    def send(self, conn, obj):
        p = json.dumps(obj).encode()
        n = len(p)
        head = b"\x81" + (bytes([n]) if n < 126 else bytes([126]) + struct.pack(">H", n) if n < 65536 else bytes([127]) + struct.pack(">Q", n))
        try:
            with conn["wl"]:
                conn["sock"].sendall(head + p)
        except OSError:
            conn["alive"] = False
