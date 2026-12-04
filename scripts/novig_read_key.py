#!/usr/bin/env python3
"""Make the read-only Novig key the scanner's live feed uses (novig_live.py). Run it on your own computer, once.

  pip install cryptography
  python3 novig_read_key.py --key-id <management key ID> --pem novig-api-key-<nickname>.pem

What you need first: your Novig management key. On novig.com: Profile -> Settings -> Novig API -> Create Key.
The browser downloads novig-api-key-<nickname>.pem and shows the key ID. Keep that file to yourself: it runs your
account. This script uses it here, on your computer, and never sends it anywhere (Novig only ever gets public keys).

What it does, signed with the management key (docs.novig.com/api/api-keys):
  1. POST /v3/echo                              checks the key, the clock and the signature
  2. GET  /v3/account/subaccounts               your subaccounts
  3. POST /v3/account/subaccounts               opens one called "scanner-feed", with no money in it (unless
                                                you name one with --subaccount, or one by that label is there)
  4. POST /v3/account/subaccounts/{id}/keys     a `trading::read` key on it: it can watch order books, and can't
                                                place, cancel, or move money

Opening a subaccount makes its `trading` key too. Its private half is made here and thrown away, so no one holds
it; the subaccount has no money, so it couldn't trade anything anyway. A read key that leaks can do nothing but
read prices; revoke it on the Novig API screen if you ever want it gone.

It prints the two settings for the server (Railway -> the service -> Variables):
  NOVIG_READ_KEY_ID   the read key's ID
  NOVIG_READ_KEY      the read key's private half, as one line of base64 (also saved to novig-read-key.pem)

Run it from where you normally use Novig: not over a VPN or proxy, and not from AZ, MI or NV (Novig's location
check refuses those, with a 451). Open the Novig app on your phone first if it hasn't checked your location lately.
"""
import argparse
import base64
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request

try:
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec, ed25519
except ImportError:
    sys.exit("This needs the cryptography package: pip install cryptography")


def load(pem_path):
    with open(pem_path, "rb") as f:
        return serialization.load_pem_private_key(f.read(), None)


def sign(key, text):
    if isinstance(key, ed25519.Ed25519PrivateKey):
        return base64.b64encode(key.sign(text.encode())).decode()
    if isinstance(key, ec.EllipticCurvePrivateKey):
        return base64.b64encode(key.sign(text.encode(), ec.ECDSA(hashes.SHA256()))).decode()
    sys.exit("That PEM is not an Ed25519 or P-256 key")


def call(host, key_id, key, method, path, body=None):
    data = b"" if body is None else json.dumps(body).encode()
    ts = str(int(time.time() * 1000))
    text = "\n".join(["NOVIG-V3", ts, method, path, "", hashlib.sha256(data).hexdigest()])
    h = {"Novig-Key-Id": key_id, "Novig-Timestamp": ts, "Novig-Signature": sign(key, text),
         "Accept": "application/json", "User-Agent": "nba-sgp-fv-keysetup"}
    if body is not None:
        h["Content-Type"] = "application/json"
    req = urllib.request.Request(host + path, data=data if body is not None else None, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            raw, st = r.read().decode(), r.status
    except urllib.error.HTTPError as e:
        raw, st = e.read().decode(errors="replace"), e.code
    try:
        return st, json.loads(raw) if raw else {}
    except ValueError:
        return st, raw[:300]


def keypair():
    k = ed25519.Ed25519PrivateKey.generate()
    pem = k.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
    pub = k.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo).decode()
    return pem, pub


def fail(step, st, j):
    code = j.get("code") if isinstance(j, dict) else None
    hint = {
        "SIGNATURE_REJECTED": "the key ID and the .pem don't go together, or this computer's clock is off by more than 30 s",
        "SCOPE_INSUFFICIENT": "that is not the management key (make it on novig.com: Profile -> Settings -> Novig API)",
        "ACCOUNT_RULE_REFUSED": "Novig's account rules refused it (10 subaccounts at most, 128 read keys at most)",
    }.get(code or "")
    if st == 451:
        hint = "Novig's location check: no VPN or proxy, not AZ/MI/NV, and open the Novig app so your phone checks in"
    sys.exit(f"{step} failed: {st} {json.dumps(j) if isinstance(j, dict) else j}" + (f"\n  -> {hint}" if hint else ""))


def main():
    ap = argparse.ArgumentParser(description="Make a read-only Novig key for the scanner's live feed.")
    ap.add_argument("--key-id", required=True, help="your management key's ID (shown beside it on the Novig API screen)")
    ap.add_argument("--pem", required=True, help="your management key's file, novig-api-key-<nickname>.pem")
    ap.add_argument("--subaccount", help="put the read key on this subaccount (its keyId) instead of a new one")
    ap.add_argument("--label", default="scanner-feed", help="the subaccount's label (default scanner-feed)")
    ap.add_argument("--out", default="novig-read-key.pem", help="where to save the read key's private half")
    ap.add_argument("--host", default="https://api.novig.com", help="https://api.paper.novig.com for Paper")
    a = ap.parse_args()
    mgmt = load(a.pem)

    st, j = call(a.host, a.key_id, mgmt, "POST", "/v3/echo", {"hello": "scanner"})
    if st != 200:
        fail("Checking the management key", st, j)
    print("1. The management key works.")

    sub = a.subaccount
    if not sub:
        st, rows = call(a.host, a.key_id, mgmt, "GET", "/v3/account/subaccounts")
        if st != 200:
            fail("Listing subaccounts", st, rows)
        mine = [r for r in rows if isinstance(r, dict) and r.get("label") == a.label]
        if mine:
            sub = mine[0]["keyId"]
            print(f"2. Using your subaccount \"{a.label}\" ({sub[:8]}…).")
        else:
            _, pub = keypair()   # its trading key: the private half is not kept
            st, j = call(a.host, a.key_id, mgmt, "POST", "/v3/account/subaccounts",
                         {"label": a.label, "publicKey": pub, "algorithm": "Ed25519"})
            if st not in (200, 201):
                fail("Opening the subaccount", st, j)
            sub = j["keyId"]
            print(f"2. Opened a subaccount \"{a.label}\" ({sub[:8]}…), with no money in it.")
    else:
        print(f"2. Using the subaccount {sub[:8]}….")

    pem, pub = keypair()
    st, j = call(a.host, a.key_id, mgmt, "POST", f"/v3/account/subaccounts/{sub}/keys",
                 {"name": "scanner-feed-read", "publicKey": pub, "algorithm": "Ed25519", "scope": "trading::read"})
    if st not in (200, 201):
        fail("Making the read key", st, j)
    kid = j["keyId"]
    fd = os.open(a.out, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(pem)
    print(f"3. Made a read-only key ({j.get('scope', 'trading::read')}). Its private half is saved in {a.out}.")
    print()
    print("Put these two in the server's variables (Railway -> the service -> Variables), then redeploy:")
    print()
    print(f"NOVIG_READ_KEY_ID={kid}")
    print(f"NOVIG_READ_KEY={base64.b64encode(pem.encode()).decode()}")
    print()
    print("The second is the read key's private half. It can only watch prices, but keep it to the server's variables.")


if __name__ == "__main__":
    main()
