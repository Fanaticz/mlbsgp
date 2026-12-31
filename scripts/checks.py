#!/usr/bin/env python3
"""The checks, picked and run (12-23, Max: "do it", to checks on every push and a shorter CLAUDE.md).

  python3 scripts/checks.py              the checks for what changed since origin/main (commits, edits, new files)
  python3 scripts/checks.py --base REF   ... since another commit
  python3 scripts/checks.py --all        every check (GitHub does this on every push: .github/workflows/checks.yml)
  python3 scripts/checks.py --list       only name them, with why each was picked
  python3 scripts/checks.py --shard 1/3  one third of the list (GitHub's three machines)
  python3 scripts/checks.py --jobs 4     how many at once

What is picked: a check that itself changed; a row of docs/CHECKS.md whose first column names a changed file or a
changed function; a check that names a changed file. A change it can place nowhere runs everything.

A check passes when it exits 0. The ones that time things (ALONE) run by themselves at the end: beside others they
fail for want of the machine, not for a fault. Nothing is run twice to make it pass.
"""
import argparse
import os
import queue
import re
import signal
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TABLE = os.path.join(ROOT, "docs", "CHECKS.md")
# not checks to run: one rewrites its data file, one prints a research table
SKIP = {"tennis_model_check.py", "nba_nested_check.py"}
ALONE = {"server_speed_check.js", "compare_speed_check.js", "kalshi_tab_speed_check.js", "novig_gate_check.py"}
LIMIT_S = 400
# too big for "this file changed" to say anything: known by the functions that changed in them
BIG = {"server.js", "scan.py", "scan_kalshi.py", "scan_polymarket.py", "scan_prophetx.py", "builds.py", "nba_scan.html",
       "best.html", "fmt.js"}
ANY_PY = {"scope_check.py", "module_attr_check.py"}
SCANNERS = {"builders_snapshot_check.py", "scanner_main_check.py", "rules_check.py"}
# files no check is about
QUIET = re.compile(r"(\.md$|^\.github/|^docs/|^share/|^novig-kit/|\.xlsx$|^public/logos/|^LICENSE|^\.gitignore$)")


def git(*a):
    r = subprocess.run(["git", *a], cwd=ROOT, capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(f"git {' '.join(a)}: {r.stderr.strip()}")
    return r.stdout


def every():
    return sorted(f for f in os.listdir(os.path.join(ROOT, "scripts"))
                  if re.search(r"(_check\.(py|js)|_e2e\.js)$", f) and f not in SKIP)


def rows():
    """docs/CHECKS.md's table: [(names in the first column, checks in the second)]"""
    out = []
    with open(TABLE, encoding="utf-8") as f:
        for ln in f:
            if not ln.startswith("|") or ln.startswith("| ---") or ln.startswith("| Touched"):
                continue
            cut = [m.start() for m in re.finditer(r"(?<!\\)\|", ln)]
            if len(cut) < 3:
                continue
            left, right = ln[cut[0] + 1:cut[1]], ln[cut[1] + 1:cut[-1]]
            names = set()
            for tick in re.findall(r"`([^`]+)`", left):
                names |= set(re.findall(r"[A-Za-z_][\w-]*(?:\.(?:py|js|html|json|css))?", tick))
            out.append((names, set(re.findall(r"scripts/([\w-]+\.(?:py|js))", right))))
    return out


def changed(base):
    """{file: the names on its changed lines and the functions they sit in}"""
    start = git("merge-base", base, "HEAD").strip()
    files = {f: set() for f in git("diff", "--name-only", start).split("\n") if f}
    cur = None
    for ln in git("diff", "-U0", start).split("\n"):
        if ln.startswith("+++ ") or ln.startswith("--- "):
            p = ln[4:].strip()
            cur = p[2:] if p[:2] in ("a/", "b/") else cur
        elif cur in files and (ln.startswith("@@") or ln[:1] in "+-") and len(ln) < 4000:
            files[cur] |= set(re.findall(r"[A-Za-z_]\w{4,}", ln))
    for f in git("ls-files", "--others", "--exclude-standard").split("\n"):
        if f:
            files[f] = set()
    return files


def pick(base):
    have, table, why = set(every()), rows(), {}

    def add(names, reason):
        for n in names:
            if n in have:
                why.setdefault(n, reason)

    text = {c: open(os.path.join(ROOT, "scripts", c), encoding="utf-8").read() for c in have}
    for f, names in sorted(changed(base).items()):
        b, n0 = os.path.basename(f), len(why)
        if QUIET.search(f):
            continue
        if b in have:
            add({b}, "it changed")
            continue
        placed = False
        if f.endswith(".py"):
            add(ANY_PY, f"{b}: any Python")
        if f.startswith(".claude/skills/nba-sgp-fv/") and f.endswith(".py"):
            add(SCANNERS, f"{b}: the scanners")
            placed = True
        for keys, checks in table:
            hit = (b in keys and b not in BIG) or (names & {k for k in keys if "." not in k and len(k) > 4})
            if hit:
                add(checks, f"{b}: docs/CHECKS.md" + ("" if hit is True else " (" + ", ".join(sorted(hit)[:3]) + ")"))
                placed = placed or bool(checks & have)
        if b not in BIG:
            stem = re.escape(b[:-3] if b.endswith((".py", ".js")) else b)
            for c, t in text.items():
                if re.search(r"(?<![\w-])" + stem + r"(?![\w-])", t):
                    add({c}, f"{b}: the check names it")
                    placed = True
        if not placed and len(why) == n0:
            return {c: f"{f}: no row or check names it, so everything" for c in have}
    return why


def run(c, ports="20000-32000"):
    t = time.time()
    cmd = [sys.executable if c.endswith(".py") else "node", os.path.join("scripts", c)]
    with tempfile.TemporaryFile("w+", encoding="utf-8", errors="replace") as out:
        # its own process group: a check that hangs takes the server or browser it started with it
        p = subprocess.Popen(cmd, cwd=ROOT, stdout=out, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, start_new_session=True,
                             env={**os.environ, "CHECK_PORTS": ports})
        try:
            code = p.wait(timeout=LIMIT_S)
        except subprocess.TimeoutExpired:
            code = f"stopped after {LIMIT_S} s"
            os.killpg(p.pid, signal.SIGKILL)
            p.wait()
        out.seek(0)
        return c, code, time.time() - t, out.read()


def main():
    ap = argparse.ArgumentParser(description="Pick and run the checks.")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--base", default="origin/main")
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--shard", default="1/1")
    ap.add_argument("--jobs", type=int, default=min(4, os.cpu_count() or 2))
    a = ap.parse_args()
    why = {c: "every check" for c in every()} if a.all else pick(a.base)
    i, n = (int(x) for x in a.shard.split("/"))
    if not 1 <= i <= n:
        raise SystemExit("--shard is I/N, I from 1 to N")
    names = [c for k, c in enumerate(sorted(why)) if k % n == i - 1]
    if a.list:
        for c in names:
            print(f"{c:40} {why[c]}")
        print(f"{len(names)} of {len(every())} checks")
        return 0
    print(f"{len(names)} of {len(every())} checks, {a.jobs} at once", flush=True)
    bad, t0 = [], time.time()

    def said(r):
        c, code, secs, text = r
        print(f"{'ok  ' if code == 0 else 'FAIL'} {c} ({secs:.0f} s)", flush=True)
        if code != 0:
            bad.append(c)
            lines = text.rstrip().split("\n")
            keep = [x for x in lines[:-40] if re.match(r"\s*(FAIL|not ok|✗|Traceback)", x)]
            print("\n".join("     " + x[:400] for x in [f"exit {code}"] + keep + lines[-40:]), flush=True)

    # each check running side by side has its own ports (scripts/_port.js), given back when it is done
    wide, free = 12000 // a.jobs, queue.Queue()
    for k in range(a.jobs):
        free.put(f"{20000 + k * wide}-{20000 + (k + 1) * wide}")

    def beside(c):
        ports = free.get()
        try:
            return run(c, ports)
        finally:
            free.put(ports)

    with ThreadPoolExecutor(a.jobs) as ex:
        for r in ex.map(beside, [c for c in names if c not in ALONE]):
            said(r)
    for c in names:
        if c in ALONE:
            said(run(c))
    print(f"ALL {len(names)} CHECKS PASS ({time.time() - t0:.0f} s)" if not bad else f"{len(bad)} CHECK(S) FAILED: {', '.join(bad)}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
