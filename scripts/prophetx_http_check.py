#!/usr/bin/env python3
"""Check for scan_prophetx.py's _http (12-4). No network, no key.

A dropped connection, a timeout or an answer that isn't JSON used to raise out
of _http; through pool.map in main() it ended the whole pass. Now _http gives
(0, None) for those and ask() reads it as no price for that slip.

Run: python3 scripts/prophetx_http_check.py
Expected final line: "prophetx_http_check: PASS"
"""
import http.client
import os
import socket
import sys
import urllib.error

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, ".claude", "skills", "nba-sgp-fv"))
import scan_prophetx as px  # noqa: E402

failures = []


def check(ok, label):
    print(("  ok: " if ok else "  FAIL: ") + label)
    if not ok:
        failures.append(label)


class _Body:
    def __init__(self, raw, status=200):
        self.raw, self.status = raw, status

    def read(self):
        return self.raw

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def opener(what):
    def urlopen(req, timeout=None):
        if isinstance(what, BaseException):
            raise what
        return what
    return urlopen


cases = [("a refused connection", urllib.error.URLError("connection refused")),
         ("a timeout", socket.timeout("timed out")),
         ("a dropped answer", http.client.RemoteDisconnected("closed")),
         ("an answer that isn't JSON", _Body(b"<html>busy</html>")),
         ("a reset", ConnectionResetError("reset"))]
for label, what in cases:
    px.urllib.request.urlopen = opener(what)
    try:
        got = px._http("https://example.invalid/q", {"x": 1})
    except BaseException as e:  # noqa: BLE001
        got = "raised " + type(e).__name__
    check(got == (0, None), f"{label} gives (0, None) (got {got})")

px.urllib.request.urlopen = opener(_Body(b'{"data": {"offers": []}}'))
check(px._http("https://example.invalid/q") == (200, {"data": {"offers": []}}), "a good answer reads as before")

# ask() on no answer: no price for this slip, not a crash, and not counted as "refused".
px.urllib.request.urlopen = opener(urllib.error.URLError("down"))
px.AGAIN_S = 0
c = {"event": 1, "legs": [{"market": 2, "side": "over", "id": 3, "line": 4.5}]}
try:
    got = px.ask(c, 100)
except BaseException as e:  # noqa: BLE001
    got = "raised " + type(e).__name__
check(isinstance(got, tuple) and got[0] is None and got[1] != "refused", f"ask() with no answer is no price (got {got})")

print()
if failures:
    print(f"prophetx_http_check: FAIL ({len(failures)})")
    sys.exit(1)
print("prophetx_http_check: PASS")
