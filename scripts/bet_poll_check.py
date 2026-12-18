#!/usr/bin/env python3
"""The Bet button's wait for makers (Max, 12-8: "speed everything up"): scan_kalshi.place() and
scan_polymarket.place() read the answers about once every half second (Kalshi) or second (Polymarket) and take
the first that clears the price and EV asked for, instead of waiting the whole --wait. An answer under the price
still waits the whole --wait and is refused, as before. Also keepalive.urlopen against a local server: one
connection used for many calls, a 4xx raised as urllib's HTTPError, a dead kept connection replaced for a GET.
Kalshi and Polymarket are stood in for by stubs of call(); no network, no key.
Expected final line: "ALL BET POLL CHECKS PASS"
"""
import argparse, http.server, json, os, sys, tempfile, threading, time, urllib.error, urllib.request

os.environ.setdefault("NBA_DATA_DIR", tempfile.mkdtemp())
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".claude", "skills", "nba-sgp-fv"))
FAIL = []


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        FAIL.append(what)


def row():
    return {"j": 0.30, "key": "k", "player": "P", "legs": [{"id": "M1", "event": "E1", "yes": True}, {"id": "M2", "event": "E2", "yes": True}]}


def kalshi(answer_at, no_bid, want_x=None):
    """place() on a stubbed Kalshi whose one maker answers answer_at seconds after the request, at this No bid.
    (what place returned, seconds from the request to the acceptance or to the refusal)."""
    import scan_kalshi as K
    t = {"rfq": None, "accept": None, "held": 0.0}

    def call(method, path, body=None, query=None, **kw):
        if method == "POST" and path.startswith("/multivariate_event_collections/"):
            return 200, {"market_ticker": "KXCOMBO-1"}
        if method == "GET" and path == "/communications/quotes":
            if t["accept"]:
                return 200, {"quotes": [{"id": "q1", "status": "executed", "no_bid_dollars": str(no_bid)}]}
            if time.time() - t["rfq"] >= answer_at:
                return 200, {"quotes": [{"id": "q1", "status": "open", "no_bid_dollars": str(no_bid), "creator_id": "m"}]}
            return 200, {"quotes": []}
        if method == "PUT" and path.endswith("/accept"):
            t["accept"] = time.time()
            t["held"] = 50.0
            return 200, {}
        return 200, {}

    def open_rfq(ticker, stake, older=0):
        t["rfq"] = time.time()
        return 201, {"id": "r1"}

    K.call, K.open_rfq = call, open_rfq
    K.started = lambda c, league=None: False
    K.reprice = lambda c, a: None
    K.kalshi_check = lambda c: None
    K.note_created = lambda *x: None
    K.position = lambda ticker: (t["held"], t["held"] * 0.3)
    K.too_good = lambda ev, x: None
    K.finish = lambda c, yes, unit, kelly: c
    real_sleep = time.sleep
    K.time.sleep = lambda s: real_sleep(min(s, 0.05) if t["accept"] else s)   # after the acceptance: no need to wait on the stub
    a = argparse.Namespace(league="nba", stake=100.0, wait=3.0, polls=2, unit=250.0, kelly=0.25)
    try:
        got, why = K.place(row(), a, 100.0, 2.0, 0.0, want_x)
    finally:
        K.time.sleep = real_sleep
    took = (t["accept"] or time.time()) - t["rfq"]
    return got, why, took


def poly(answer_at, buy, want_x=None):
    """place() on a stubbed Polymarket: one maker answering answer_at seconds in, at this buyPrice."""
    import scan_polymarket as P
    t = {"rfq": None, "accept": None}

    def call(method, path, body=None, query=None, **kw):
        if method == "POST" and path == "/v1/combos":
            return 200, {"combo": {"id": "caoc-1", "state": "INSTRUMENT_STATE_OPEN"}}
        if method == "POST" and path == "/v1/rfqs":
            t["rfq"] = time.time()
            return 201, {"rfqId": "r1"}
        if method == "GET" and path == "/v1/rfqs/quotes":
            if time.time() - t["rfq"] >= answer_at:
                return 200, {"quotes": [{"id": "q1", "status": "QUOTE_STATUS_ACTIVE", "buyPrice": str(buy), "buyQtyDecimal": "100"}]}
            return 200, {"quotes": []}
        if method == "PUT" and path.endswith("/accept"):
            t["accept"] = time.time()
            return 200, {}
        return 200, {}

    P.call = call
    P.K.started = lambda c, league=None: False
    P.K.note_created = lambda *x: None
    P.K.too_good = lambda ev, x: None
    P.reprice = lambda c, a: None
    P.position = lambda sym: (100.0, 20.0) if t["accept"] else (0.0, 0.0)
    P._quote = lambda rfq, qid: {"status": "QUOTE_STATUS_EXECUTED"}
    P.finish = lambda c, q, unit, kelly: c
    P.tidy = lambda c: None
    real_sleep = time.sleep
    P.time.sleep = lambda s: real_sleep(min(s, 0.05) if t["accept"] else s)
    a = argparse.Namespace(league="nba", stake=100.0, wait=3.0, polls=1, unit=250.0, kelly=0.25)
    try:
        got, why = P.place(row(), a, 100.0, 2.0, 0.0, want_x)
    finally:
        P.time.sleep = real_sleep
    return got, why, (t["accept"] or time.time()) - t["rfq"]


def main():
    import scan_kalshi as K
    # a maker at 0.30 No bid: Yes at 0.70 is far under 2x; at 0.80 No bid Yes costs 0.20, about 4.6x after the fee
    got, why, took = kalshi(0.6, 0.80)
    ok(got and got.get("bet"), f"Kalshi: a maker answering at 0.6 s at a price that clears is bet ({why or 'bet'})")
    ok(took < 1.6, f"  and accepted {took:.2f} s after the request, not at the 3 s --wait")
    got, why, took = kalshi(0.0, 0.30)
    ok(not got and "now pays" in (why or ""), f"Kalshi: an answer under the price asked is refused ({why})")
    ok(took >= 2.9, f"  after the whole --wait ({took:.2f} s), as before")
    got, why, took = kalshi(9.0, 0.80)
    ok(not got and "no maker" in (why or ""), f"Kalshi: no answer in --wait: no maker answered ({why})")

    # Polymarket: the first read is a second in (READ_S), not 1.5 s, and a clearing answer is taken there
    for answer_at, buy, want in ((0.3, 0.20, "bet"), (0.0, 0.70, "refused")):
        got, why, took = poly(answer_at, buy)
        if want == "bet":
            ok(got and got.get("bet"), f"Polymarket: a maker answering at 0.3 s at a price that clears is bet ({why or 'bet'})")
            ok(took < 1.4, f"  and accepted {took:.2f} s after the request (the first read, a second in), not at 1.5 s")
        else:
            ok(not got and "now pays" in (why or ""), f"Polymarket: an answer under the price asked is refused ({why})")
            ok(took >= 2.9, f"  after the whole --wait ({took:.2f} s), as before")

    # 12-18 (Max: "Can we accept this small of a slip??"): the server asks for the page's price less BET_SLIP_PCT
    # (min_x) and names the page's price less 1% (want_x). An answer between the two is bet, but only near the end of the wait,
    # so a better maker answering late is not lost; an answer at want_x is still taken at once.
    got, why, took = kalshi(0.0, 0.80, want_x=10.0)
    ok(got and got.get("bet"), f"Kalshi: an answer under want_x but at min_x is bet ({why or 'bet'})")
    ok(took >= 2.9, f"  after the whole --wait ({took:.2f} s), not at once")
    got, why, took = kalshi(0.6, 0.80, want_x=3.0)
    ok(got and got.get("bet") and took < 1.6, f"Kalshi: an answer at want_x is still taken at once ({took:.2f} s)")
    got, why, took = poly(0.0, 0.20, want_x=10.0)
    ok(got and got.get("bet"), f"Polymarket: an answer under want_x but at min_x is bet ({why or 'bet'})")
    ok(took >= 1.9, f"  near the end of --wait ({took:.2f} s), not the first read")
    got, why, took = poly(0.3, 0.20, want_x=3.0)
    ok(got and got.get("bet") and took < 1.4, f"Polymarket: an answer at want_x is still taken at once ({took:.2f} s)")

    # keepalive.urlopen
    for k in ("HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"):
        os.environ.pop(k, None)
    import keepalive as KA
    ports, seen, conns = set(), [], []

    class H(http.server.BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *x):
            pass

        def do_POST(self):
            n = int(self.headers.get("Content-Length") or 0)
            self.rfile.read(n)
            self.do_GET("POST")

        def do_GET(self, method="GET"):
            ports.add(self.client_address[1])
            seen.append((method, self.path, self.client_address[1], self.headers.get("User-Agent")))
            conns.append(self.connection)
            if self.path == "/redir":
                self.send_response(302)
                self.send_header("Location", "/landed")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            code = 429 if self.path == "/limited" else 200
            b = json.dumps({"path": self.path}).encode()
            self.send_response(code)
            self.send_header("Content-Length", str(len(b)))
            self.send_header("X-Ratelimit-Remaining", "0")
            self.end_headers()
            self.wfile.write(b)

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}"
    for i in range(5):
        with KA.urlopen(urllib.request.Request(base + f"/a{i}"), timeout=5) as r:
            assert json.loads(r.read())["path"] == f"/a{i}"
    ok(len(ports) == 1, f"keepalive: five calls on one connection ({KA.STATS})")
    try:
        KA.urlopen(base + "/limited", timeout=5)
        ok(False, "keepalive: a 429 raises HTTPError")
    except urllib.error.HTTPError as e:
        ok(e.code == 429 and e.headers.get("X-Ratelimit-Remaining") == "0" and json.loads(e.read())["path"] == "/limited",
           "keepalive: a 429 raises urllib's HTTPError, with its headers and body")
    for conn, _ in KA._POOL[("http", "127.0.0.1", srv.server_address[1])]:
        conn.sock.close()
        conn.sock = __import__("socket").socket()
    try:
        with KA.urlopen(base + "/after", timeout=5) as r:
            ok(json.loads(r.read())["path"] == "/after", "keepalive: a GET on a dead kept connection is sent again on a new one")
    except OSError as e:
        ok(False, f"keepalive: a GET on a dead kept connection is sent again on a new one ({e})")

    # the far end closes a kept connection while it sits idle: a POST is not sent down it, and goes out once
    seen.clear()
    with KA.urlopen(base + "/before", timeout=5) as r:
        r.read()
    conns[-1].shutdown(__import__("socket").SHUT_RDWR)
    time.sleep(0.2)
    retried = KA.STATS["retried"]
    try:
        with KA.urlopen(urllib.request.Request(base + "/order", data=b"{}", method="POST"), timeout=5) as r:
            r.read()
        posts = [x for x in seen if x[0] == "POST"]
        ok(len(posts) == 1 and posts[0][2] != seen[0][2] and KA.STATS["retried"] == retried,
           "keepalive: a connection the far end closed is let go before use; the POST goes out once, on a new one")
    except OSError as e:
        ok(False, f"keepalive: a POST after the far end closed the kept connection ({e})")
    ok(all((x[3] or "").startswith("Python-urllib/") for x in seen), "keepalive: a request with no User-Agent gets urllib's, as before")

    # a redirect is followed without sending the request twice
    seen.clear()
    with KA.urlopen(base + "/redir", timeout=5) as r:
        ok(json.loads(r.read())["path"] == "/landed" and [x[1] for x in seen].count("/redir") == 1,
           "keepalive: a GET's redirect is followed, the first request sent once")
    seen.clear()
    with KA.urlopen(urllib.request.Request(base + "/redir", data=b"{}", method="POST"), timeout=5) as r:
        ok(json.loads(r.read())["path"] == "/landed" and [x[:2] for x in seen] == [("POST", "/redir"), ("GET", "/landed")],
           "keepalive: a POST's 302 is sent once, then followed as a GET (urllib's rule)")
    try:
        KA.urlopen("http://127.0.0.1:1/x", timeout=2)
        ok(False, "keepalive: an unreachable host raises")
    except urllib.error.URLError:
        ok(True, "keepalive: an unreachable host raises URLError (an OSError), as urlopen does")
    srv.shutdown()

    print("ALL BET POLL CHECKS PASS" if not FAIL else f"{len(FAIL)} BET POLL CHECK(S) FAILED")
    sys.exit(1 if FAIL else 0)


if __name__ == "__main__":
    main()
