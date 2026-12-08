#!/usr/bin/env python3
"""A name a file binds at the top (an import, a def) must not be imported again inside a function where that function
also uses it outside the import's reach. An import anywhere in a function makes the name local to all of it, so a use
before the import, or outside the `if` it sits in, reads a local that was never set and raises UnboundLocalError.
Two of these went live on 12-8 with the "one ranking" change: scan_kalshi.main called the file's queue() above a
later `import queue`, and scan_prophetx.main used nba_builds below an `import nba_builds` that only its NBA branch
runs. No check ran either scanner's main, so nothing caught them. This reads the source only: no network, no key.

    python3 scripts/scope_check.py [file.py ...]     (default: every .py of the skills and scripts/)
"""
import ast
import glob
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def top_names(tree):
    out = set()
    for n in tree.body:
        if isinstance(n, (ast.Import, ast.ImportFrom)):
            out |= {(a.asname or a.name).split(".")[0] for a in n.names}
        elif isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            out.add(n.name)
        elif isinstance(n, ast.Assign):
            out |= {t.id for t in n.targets if isinstance(t, ast.Name)}
    return out


def own(fn):
    """Every node of a function's own body, not of the functions and classes inside it, each with the blocks it sits in."""
    def walk(node, blocks):
        for ch in ast.iter_child_nodes(node):
            if isinstance(ch, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)):
                continue
            yield ch, blocks
            yield from walk(ch, blocks + [ch] if isinstance(ch, (ast.If, ast.Try, ast.For, ast.While, ast.With)) else blocks)
    yield from walk(fn, [])


def problems(path):
    tree = ast.parse(open(path).read(), path)
    top, out = top_names(tree), []
    for fn in ast.walk(tree):
        if not isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        nodes = list(own(fn))
        uses = {}
        for n, _ in nodes:
            if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load):
                uses.setdefault(n.id, []).append(n.lineno)
        for n, blocks in nodes:
            if not isinstance(n, (ast.Import, ast.ImportFrom)):
                continue
            for a in n.names:
                name = (a.asname or a.name).split(".")[0]
                if name not in top or name not in uses:
                    continue
                lo, hi = (blocks[0].lineno, blocks[0].end_lineno) if blocks else (n.lineno, fn.end_lineno)
                bad = [u for u in uses[name] if u < n.lineno or not lo <= u <= hi]
                if bad:
                    out.append(f"{os.path.relpath(path, ROOT)}:{n.lineno} {fn.name}(): `{name}` is imported here and used at line {bad[0]}"
                               f" where the import has not run (the file already has `{name}` at the top)")
    return out


def main():
    files = sys.argv[1:] or sorted(glob.glob(os.path.join(ROOT, ".claude/skills/*/*.py")) + glob.glob(os.path.join(ROOT, "scripts/*.py")))
    bad = [p for f in files for p in problems(f)]
    for p in bad:
        print("FAIL", p)
    if bad:
        sys.exit(1)
    print(f"{len(files)} files read")
    print("ALL SCOPE CHECKS PASS")


if __name__ == "__main__":
    main()
