"""keepalive.urlopen: urllib.request.urlopen, but the connection to a host is kept open and used again.

Every scanner call used to open a new connection: a TCP handshake and a TLS handshake before the request, a few
round trips to Kalshi, Polymarket, Novig or ProphetX on every call, and a pass makes hundreds (Max, 12-8: "Is there
any way we can speed everything up"). This keeps up to POOL_MAX idle connections a host and sends the next request
down one of them.

A drop-in for the callers' use of urlopen: it takes a urllib Request (or a URL) and a timeout, gives back something
with .status, .headers, .read() that works in a `with`, and raises urllib.error.HTTPError for a 4xx or 5xx (with
.code, .headers, .read()) and an OSError (urllib.error.URLError) when the host can't be reached, as urlopen does.
The whole body is read before it returns, so the connection is free for the next call at once.

A connection idle longer than IDLE_S is closed, not used: CloudFront, in front of Kalshi, Novig and ProphetX, drops
an idle client connection after about 5 seconds, and a request sent down a connection the far end is closing fails.
Before a kept connection is used it is looked at: one the far end has closed (its socket reads as ready, the close
waiting there) is let go, so a POST or PUT is not sent down it.
When a reused connection fails anyway, the request is sent once more on a new one, but only where that can't place
anything twice: always for a GET, HEAD or DELETE; for a POST or PUT only when it failed while being sent (the
server never had it), never once it was sent and the answer didn't come.

Every request asks for its answer gzipped (12-17, Max: "how can we optimize the app for lower bill?") and the body
is unpacked here, so a caller reads what it always read. The books' lists are JSON of many MB: one Polymarket game is
3.4 MB plain and 0.15 MB gzipped, Kalshi's open markets 4.6 MB and 0.5 MB. Plain, the server took in about 350 GB a
day, and Railway bills what goes out to acknowledge it. A caller that names its own Accept-Encoding is left alone.
KEEPALIVE_GZIP=0 asks plain again.

With an HTTPS_PROXY / HTTP_PROXY set (this repo's cloud sessions; not Railway), or KEEPALIVE=0, it is plain
urllib.request.urlopen, as before.
"""
import http.client
import io
import os
import select
import ssl
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib

IDLE_S = float(os.environ.get("KEEPALIVE_IDLE_S") or 4.0)
POOL_MAX = 8
_CTX = ssl.create_default_context()
_POOL = {}          # (scheme, host, port) -> [(connection, last used)], newest last
_LOCK = threading.Lock()
STATS = {"new": 0, "reused": 0, "retried": 0}
_SAFE = {"GET", "HEAD", "DELETE", "OPTIONS"}
_STALE = (http.client.RemoteDisconnected, ConnectionResetError, BrokenPipeError, ConnectionAbortedError,
          http.client.BadStatusLine, ssl.SSLEOFError, ssl.SSLZeroReturnError)   # the ssl two: a TLS close
_UA = "Python-urllib/%d.%d" % __import__("sys").version_info[:2]   # what urllib sends when the caller names none


def _gzip_on():
    return os.environ.get("KEEPALIVE_GZIP", "1") != "0"


def _unpack(r, raw):
    """The body as the caller expects it: a gzip (or deflate) answer unpacked, its two headers that no longer fit
    taken off. A body that does not unpack is handed back as it came."""
    enc = (r.headers.get("Content-Encoding") or "").strip().lower()
    if enc not in ("gzip", "x-gzip", "deflate") or not raw:
        return raw
    try:
        out = zlib.decompress(raw, 47) if enc != "deflate" else zlib.decompress(raw)
    except zlib.error:
        try:
            out = zlib.decompress(raw, -15)   # (a deflate answer with no zlib header)
        except zlib.error:
            return raw
    del r.headers["Content-Encoding"]
    del r.headers["Content-Length"]
    STATS["gz_in"] = STATS.get("gz_in", 0) + len(raw)
    STATS["gz_out"] = STATS.get("gz_out", 0) + len(out)
    return out


def _off():
    if os.environ.get("KEEPALIVE", "1") == "0":
        return True
    return any(os.environ.get(k) for k in ("HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"))


class Response:
    """What urlopen's answer is used for here: .status, .headers, .read(), getcode(), and `with`."""

    def __init__(self, url, status, reason, headers, body):
        self.url, self.status, self.code, self.reason, self.headers, self.msg = url, status, status, reason, headers, reason
        self._fp = io.BytesIO(body)

    def read(self, amt=None):
        return self._fp.read() if amt is None else self._fp.read(amt)

    def getcode(self):
        return self.status

    def info(self):
        return self.headers

    def geturl(self):
        return self.url

    def close(self):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def _dropped(conn):
    """True when a kept connection's far end has closed it: an idle socket with something to read has its close
    (or stray bytes) waiting, and is no use for the next request."""
    sock = conn.sock
    if sock is None:
        return True
    if isinstance(sock, ssl.SSLSocket) and sock.pending():
        return True
    try:
        return bool(select.select([sock], [], [], 0)[0])
    except (OSError, ValueError):
        return True


def _take(key, timeout):
    """An idle connection to this host that is young enough, or a new one: (connection, reused?)."""
    now = time.monotonic()
    with _LOCK:
        idle = _POOL.get(key) or []
        while idle:
            conn, at = idle.pop()
            if now - at <= IDLE_S and not _dropped(conn):
                STATS["reused"] += 1
                if conn.sock is not None:
                    conn.sock.settimeout(timeout)
                conn.timeout = timeout
                return conn, True
            conn.close()
        STATS["new"] += 1
    scheme, host, port = key
    if scheme == "https":
        return http.client.HTTPSConnection(host, port, timeout=timeout, context=_CTX), False
    return http.client.HTTPConnection(host, port, timeout=timeout), False


def _give(key, conn):
    with _LOCK:
        idle = _POOL.setdefault(key, [])
        idle.append((conn, time.monotonic()))
        while len(idle) > POOL_MAX:
            idle.pop(0)[0].close()


def _redirect(req, url, r, raw, timeout):
    """A 3xx, as urllib's redirect handler takes it, without sending the request a second time: a GET or HEAD goes
    to the new address; a POST after a 301, 302 or 303 goes there as a GET without its body; anything else (a POST
    after a 307 or 308, a PUT) is an HTTPError, as urllib raises it."""
    method = req.get_method()
    if not (method in ("GET", "HEAD") or (method == "POST" and r.status in (301, 302, 303))):
        raise urllib.error.HTTPError(url, r.status, r.reason, r.headers, io.BytesIO(raw))
    to = urllib.parse.urljoin(url, r.headers["Location"]).replace(" ", "%20")
    skip = ("content-length", "content-type")
    hdrs = {k: v for k, v in req.header_items() if k.lower() not in skip}
    return urllib.request.urlopen(urllib.request.Request(to, headers=hdrs, method="HEAD" if method == "HEAD" else "GET"),
                                  timeout=timeout)


def urlopen(req, data=None, timeout=30):
    if _off():
        return urllib.request.urlopen(req, data=data, timeout=timeout)
    if isinstance(req, str):
        req = urllib.request.Request(req, data=data)
    elif data is not None:
        req.data = data
    url = req.full_url
    u = urllib.parse.urlsplit(url)
    if u.scheme not in ("http", "https"):
        return urllib.request.urlopen(req, timeout=timeout)
    key = (u.scheme, u.hostname, u.port or (443 if u.scheme == "https" else 80))
    path = (u.path or "/") + ("?" + u.query if u.query else "")
    method = req.get_method()
    body = req.data
    headers = dict(req.header_items())
    if not any(k.lower() == "user-agent" for k in headers):
        headers["User-Agent"] = _UA
    asked = _gzip_on() and method != "HEAD" and not any(k.lower() == "accept-encoding" for k in headers)
    if asked:
        headers["Accept-Encoding"] = "gzip"
    if body is not None and not any(k.lower() == "content-length" for k in headers):
        headers["Content-Length"] = str(len(body))
    if body is not None and not any(k.lower() == "content-type" for k in headers):
        headers["Content-Type"] = "application/x-www-form-urlencoded"   # as urllib sets it
    for tries in range(2):
        conn, reused = _take(key, timeout)
        sent = False
        try:
            conn.request(method, path, body=body, headers=headers)
            sent = True
            r = conn.getresponse()
            raw = r.read()
        except _STALE as e:
            conn.close()
            # a reused connection the far end had closed: send again on a new one, where that can't place twice
            if reused and tries == 0 and (method in _SAFE or not sent):
                STATS["retried"] += 1
                continue
            raise urllib.error.URLError(e)
        except TimeoutError:   # as urlopen: a read that timed out is a TimeoutError (an OSError)
            conn.close()
            raise
        except (OSError, http.client.HTTPException) as e:
            conn.close()
            raise e if isinstance(e, urllib.error.URLError) else urllib.error.URLError(e)
        if r.will_close:
            conn.close()
        else:
            _give(key, conn)
        if asked:
            raw = _unpack(r, raw)
        if r.status in (301, 302, 303, 307, 308) and r.headers.get("Location"):
            return _redirect(req, url, r, raw, timeout)
        if r.status >= 400:
            raise urllib.error.HTTPError(url, r.status, r.reason, r.headers, io.BytesIO(raw))
        return Response(url, r.status, r.reason, r.headers, raw)
    raise urllib.error.URLError("no connection")
