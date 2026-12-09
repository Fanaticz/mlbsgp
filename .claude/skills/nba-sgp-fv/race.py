"""College basketball's race to X points (Polymarket's "Race to 10 / 20 / ...": which team gets to X first), off the
model in scripts/cbb_race_model.py (Max, 12-9: "lets model this on Poly."; "so we'll do race to 10/15, etc, and then
combo it w/ 1H ML and 1H spread"). A race leg's fair value is the model's, read by the game's moneyline (the
exchanges' book on it, devigged) and its total (Max chose "The model, off the game's lines"); Polymarket's own book
on the race is not in it. The model's file holds, for each spread and total it was played at, the favourite's
chance to win, each team's chance to win each race, the race's chances with each half-time state (the favourite
ahead, level, behind) and its copula r with the first-half margin. at() reads it in between."""
import json
import os

FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "public", "data", "cbb_race_model.json")
_T = {}


def table():
    if "t" not in _T:
        try:
            _T["t"] = json.load(open(FILE))
        except (OSError, ValueError):
            _T["t"] = None
    return _T["t"]


def _mix(a, b, w):
    """a * (1 - w) + b * w, through nested dicts."""
    if isinstance(a, dict):
        return {k: _mix(a[k], b[k], w) for k in a if k in b}
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return a + (b - a) * w
    return a


def _on_total(cells, win):
    """One total's cells (by spread, the favourite's chance to win rising) read at the favourite's chance `win`."""
    if win <= cells[0]["win"]:
        return cells[0]
    for lo, hi in zip(cells, cells[1:]):
        if win <= hi["win"]:
            return _mix(lo, hi, (win - lo["win"]) / ((hi["win"] - lo["win"]) or 1e-9))
    return cells[-1]


def at(win, total):
    """The model at the favourite's chance to win `win` (0.5 or more) and the game's total: a cell of the file
    (scripts/cbb_race_model.py), read in between. None with no file, or outside it (a spread past 34 points)."""
    t = table()
    if not t or win is None or total is None:
        return None
    win = max(0.5, win)
    by = {}
    for c in t["cells"]:
        by.setdefault(c["total"], []).append(c)
    tots = sorted(by)
    for k in tots:
        by[k].sort(key=lambda c: c["win"])
    if win > min(by[k][-1]["win"] for k in tots):
        return None
    total = min(max(total, tots[0]), tots[-1])
    lo = max(k for k in tots if k <= total)
    hi = min(k for k in tots if k >= total)
    a, b = _on_total(by[lo], win), _on_total(by[hi], win)
    return a if hi == lo else _mix(a, b, (total - lo) / (hi - lo))


def races(cell):
    """The X's the model was played to."""
    return sorted(int(x) for x in cell["race"])


def p(cell, x, fav):
    """The chance the favourite (fav True) or the underdog gets to x first; None for an x the model has no row for."""
    r = cell["race"].get(str(int(x)))
    return None if r is None else r["fav" if fav else "dog"]


def h1_joint(cell, x, fav, lead_fav, tie=0.0):
    """P(this team gets to x first and the first-half winner leg wins): lead_fav True is the favourite ahead at the
    half, False the underdog; a level half counts `tie` (0 where it loses, 0.5 where a two-way book splits it)."""
    r = cell["race"].get(str(int(x)))
    if r is None:
        return None
    w = "fav" if fav else "dog"
    return r["h1"][f"{w}_{'fav' if lead_fav else 'dog'}"] + tie * r["h1"][f"{w}_tie"]


def r_h1_spread(cell, x, same):
    """The copula r of a team's race with a first-half spread: with its own side (same True), else the other's."""
    r = cell["race"].get(str(int(x)))
    return None if r is None else (r["r_h1_margin"] if same else -r["r_h1_margin"])
