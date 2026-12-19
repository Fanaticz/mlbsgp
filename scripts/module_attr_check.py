#!/usr/bin/env python3
"""Every `scan.x`, `K.x` (scan_kalshi), `P.x` (scan_polymarket), `book_util.x`, `builds.x`, `depth.x`, `novig.x`,
`live_books.x` the scanners name is a real attribute of that module. A name taken out of one module and still
called from another only fails on the line's own path: `scan.noted`, gone since the 12-9 cleanup, stopped a
Polymarket NFL Bet on 12-18 ("AttributeError: module 'scan' has no attribute 'noted'"). No network, no key.
Expected final line: "ALL MODULE ATTR CHECKS PASS"
"""
import glob, importlib, os, re, sys, tempfile

os.environ.setdefault("NBA_DATA_DIR", tempfile.mkdtemp())
os.environ.setdefault("INJURY_REPORT", "0")
HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".claude", "skills", "nba-sgp-fv")
sys.path.insert(0, HERE)
NAMES = {"scan": "scan", "K": "scan_kalshi", "P": "scan_polymarket", "book_util": "book_util", "builds": "builds",
         "depth": "depth", "novig": "novig", "live_books": "live_books", "game_lines": "game_lines"}
BIND = {"K": r"scan_kalshi as K\b", "P": r"scan_polymarket as P\b"}
mods, bad, seen = {}, [], 0
for f in sorted(glob.glob(os.path.join(HERE, "*.py"))):
    src = open(f).read()
    code = re.sub(r"#.*", "", src)
    code = re.sub(r'("""|\'\'\')[\s\S]*?\1', "", code)   # docstrings: words, not calls
    code = re.sub(r'"[^"\n]*"|\'[^\'\n]*\'', '""', code)
    for alias, mod in NAMES.items():
        if os.path.basename(f) == mod + ".py":
            continue
        if not re.search(BIND.get(alias, r"^\s*(import|from)\s[^\n]*\b" + alias + r"\b"), src, re.M):
            continue
        refs = set(re.findall(r"(?<![\w.])" + alias + r"\.([A-Za-z_]\w*)", code))
        if not refs:
            continue
        M = mods.get(mod) or importlib.import_module(mod)
        mods[mod] = M
        for a in refs:
            seen += 1
            if not hasattr(M, a):
                bad.append(f"{os.path.basename(f)}: {alias}.{a}")
for b in bad:
    print("FAIL " + b + " is not in its module")
print(f"{seen} names read across {len(mods)} modules")
print("ALL MODULE ATTR CHECKS PASS" if not bad else f"{len(bad)} FAILED")
sys.exit(1 if bad else 0)
