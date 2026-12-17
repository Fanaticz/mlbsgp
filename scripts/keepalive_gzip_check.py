#!/usr/bin/env python3
"""keepalive.urlopen asks every book for a gzipped answer and unpacks it (12-17, Max: "how can we optimize the app
for lower bill?"). Against a local server, no network and no key: a gzipped 200 reads as the plain JSON; a server that
answers plain is read as before; a gzipped 4xx's body is unpacked in the HTTPError; a body marked gzip that isn't is
handed back as it came; a caller's own Accept-Encoding is left alone; KEEPALIVE_GZIP=0 asks plain; the kept
connection is still reused.
Expected final line: "ALL KEEPALIVE GZIP CHECKS PASS"
"""
import gzip, http.server, json, os, sys, threading, urllib.error, urllib.request

for k in ("HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"):
    os.environ.pop(k, None)   # (with a proxy set keepalive is plain urllib: the pooled path is what is checked)
os.environ.pop("KEEPALIVE", None)
os.environ.pop("KEEPALIVE_GZIP", None)
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".claude", "skills", "nba-sgp-fv"))
import keepalive  # noqa: E402

FAIL, SEEN = [], []
BIG = {"markets": [{"slug": f"nba-game-{i}", "line": i / 2, "status": "MARKET_STATUS_OPEN"} for i in range(4000)]}
PLAIN = json.dumps(BIG).encode()


def ok(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        FAIL.append(what)


class H(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def do_GET(self):
        ae = self.headers.get("Accept-Encoding")
        self.rfile.read(int(self.headers.get("Content-Length") or 0))
        SEEN.append((self.path, ae, self.client_address[1]))
        body, enc, status = PLAIN, None, 200
        if self.path == "/plain":
            pass
        elif self.path == "/bad":
            enc = "gzip"   # (says gzip, is not)
        elif self.path == "/err":
            status, body = 429, json.dumps({"message": "slow down"}).encode()
            if ae and "gzip" in ae:
                body, enc = gzip.compress(body), "gzip"
        elif ae and "gzip" in ae:
            body, enc = gzip.compress(PLAIN), "gzip"
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        if enc:
            self.send_header("Content-Encoding", enc)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    do_POST = do_GET


srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{srv.server_address[1]}"

with keepalive.urlopen(base + "/list", timeout=5) as r:
    raw = r.read()
ok(SEEN[-1][1] == "gzip", "the request asks for gzip")
ok(raw == PLAIN and json.loads(raw) == BIG, "a gzipped answer reads as the plain JSON")
ok(r.headers.get("Content-Encoding") is None, "the answer's Content-Encoding is taken off once unpacked")
ok(keepalive.STATS.get("gz_in", 0) * 5 < keepalive.STATS.get("gz_out", 0), f"fewer bytes came in ({keepalive.STATS.get('gz_in')} for {keepalive.STATS.get('gz_out')})")

with keepalive.urlopen(base + "/plain", timeout=5) as r:
    ok(r.read() == PLAIN, "a server that answers plain is read as before")
ok(SEEN[-1][2] == SEEN[-2][2], "the kept connection is used again after a gzipped answer")

with keepalive.urlopen(base + "/bad", timeout=5) as r:
    ok(r.read() == PLAIN, "a body marked gzip that is not is handed back as it came")

try:
    keepalive.urlopen(base + "/err", timeout=5)
    ok(False, "a 429 raises")
except urllib.error.HTTPError as e:
    ok(e.code == 429 and json.loads(e.read()) == {"message": "slow down"}, "a gzipped 429's body is unpacked in the HTTPError")

with keepalive.urlopen(urllib.request.Request(base + "/list", headers={"Accept-Encoding": "identity"}), timeout=5) as r:
    ok(SEEN[-1][1] == "identity" and r.read() == PLAIN, "a caller's own Accept-Encoding is left alone")

with keepalive.urlopen(urllib.request.Request(base + "/list", data=b'{"a":1}', method="POST",
                                              headers={"Content-Type": "application/json"}), timeout=5) as r:
    ok(SEEN[-1][1] == "gzip" and r.read() == PLAIN, "a POST's answer is asked gzipped and unpacked too")

os.environ["KEEPALIVE_GZIP"] = "0"
with keepalive.urlopen(base + "/list", timeout=5) as r:
    ok(SEEN[-1][1] in (None, "identity") and r.read() == PLAIN, "KEEPALIVE_GZIP=0 asks plain")

srv.shutdown()
print("FAILED: " + "; ".join(FAIL) if FAIL else "ALL KEEPALIVE GZIP CHECKS PASS")
sys.exit(1 if FAIL else 0)
