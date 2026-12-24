#!/usr/bin/env python3
"""scripts/replay.py and pricingVersion.js on made-up slips (12-24). No network, no key.
  1. Slips made to hit together at r 0.45 and priced at r 0.10: the idea that says 0.45 wins in both halves; the same
     idea the wrong way loses in both; no idea moves nothing.
  2. What is left out: a third leg, a push, a chance not its legs joined at its r. The same slip on two books is one slip.
  3. --fit finds the step up on the older half; one build alone moves with a rule for it.
  4. The pricing version: a comment changed is the same version, a line of code or a setting is another.
Expected final line: "ALL REPLAY CHECKS PASS"
"""
import json
import os
import random
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import replay  # noqa: E402
sgp = replay.sgp
fails = 0


def ok(c, what):
    global fails
    print(("ok   " if c else "FAIL ") + what)
    fails += 0 if c else 1


def slip(i, y1, y2, p1, p2, r, **more):
    d = {"lg": "nba", "day": f"202612{1 + i % 20:02d}", "player": f"P{i}", "game": f"G{i}", "build": "pts3" if i % 2 else "own", "kind": "",
         "legs": [{"stat": "pts", "line": 20.5, "side": "over", "text": "Over 20.5 points"}, {"stat": "tpm", "line": 2.5, "side": "over", "text": "Over 2.5 threes"}],
         "res": "won" if y1 and y2 else "lost", "got": [{"hit": y1}, {"hit": y2}],
         "last": [{"book": "novig", "at": 1000 + i, "p": round(sgp.joint(r, p1, p2), 4), "r": r, "x": 3.4, "legs_p": [p1, p2], "pv": None}]}
    d.update(more)
    return d


def run(path, *args):
    q = subprocess.run([sys.executable, os.path.join(HERE, "replay.py"), "--file", path, *args], capture_output=True, text=True)
    return q.stdout + q.stderr


if __name__ == "__main__":
    rnd = random.Random(7)
    slips = []
    for i in range(6000):
        a = rnd.gauss(0, 1)
        b = 0.45 * a + (1 - 0.45 ** 2) ** 0.5 * rnd.gauss(0, 1)
        slips.append(slip(i, a < 0, b < 0, 0.5, 0.5, 0.10))
    good = len(slips)
    base = slips[0]
    slips.append(dict(base, player="three", legs=base["legs"] * 2))
    slips.append(dict(base, player="push", got=[{"hit": True}, {"push": True}]))
    slips.append(dict(base, player="odd", last=[dict(base["last"][0], p=0.5)]))
    slips[1]["last"].append(dict(slips[1]["last"][0], book="kalshi", x=3.6, at=5))
    with tempfile.TemporaryDirectory() as d:
        f = os.path.join(d, "s.json")
        with open(f, "w") as h:
            json.dump({"slips": slips}, h)
        rows, out = replay.flat({"slips": slips})
        ok(len(rows) == good + 1 and len(replay.newest(rows)) == good, f"two books' readings of a slip are one slip ({len(rows)} readings, {len(replay.newest(rows))} slips)")
        ok(out["three legs or more"] == 1 and out["no result, or a leg with none"] == 1 and out["priced another way"] == 1, f"a third leg, a push and a chance made some other way are left out ({out})")
        replay.price(rows, {"r": compile("0.45", "r", "eval")})
        t = replay.versus(replay.newest(rows), "q")
        ok(abs(t[3] - sgp.joint(0.45, 0.5, 0.5)) < 1e-9 and t[7] > 4 and t[6] < t[5], f"the r they were made at is nearer what happened (z {t[7]:.1f}, says {t[3]:.3f}, hit {t[4]:.3f})")
        ok("Nearer what happened in both halves" in run(f, "--r", "0.45"), "... and it says so of both halves")
        ok("Further from what happened in both halves" in run(f, "--r", "-0.2"), "an r the wrong way: further in both")
        ok("moves no slip" in run(f, "--r", "r"), "an idea that changes nothing says so")
        w = run(f, "--fit")
        ok("likes r x 1.5 best" in w, "--fit goes to the end of its steps for an r that is far too low")
        rows, _ = replay.flat({"slips": slips})
        replay.price(rows, {"r": compile("r*2 if build=='pts3' else r", "r", "eval")})
        ok(all((o["q"] != o["p"]) == (o["build"] == "pts3") for o in rows), "a rule for one build moves that build alone")
        n, ev, roi, pm = replay.plays(rows, "p")
        ok(n == 0, f"at r 0.10 none is a play at 3.4x or 3.6x ({n})")
        for o in rows:
            o["q"] = sgp.joint(0.45, 0.5, 0.5)
        n, ev, roi, pm = replay.plays(rows, "q")
        ok(n == good + 1 and abs(roi - ev) < 0.06, f"at 0.45 all are, and return about what they showed ({ev:+.3f} shown, {roi:+.3f} back)")
        js = """
const fs=require('fs'),path=require('path');const V=require(path.join(%s,'pricingVersion.js'));const d=%s;
for(const f of V.FILES){fs.mkdirSync(path.dirname(path.join(d,f)),{recursive:true});fs.copyFileSync(path.join(%s,f),path.join(d,f));}
const a=V.version(d,{}).id,p=path.join(d,V.FILES[0]),was=fs.readFileSync(p,'utf8');
fs.writeFileSync(p,was+'\\n\\n    # a word more\\n');const b=V.version(d,{}).id;
fs.writeFileSync(p,was+'\\nX_NEW = 1\\n');const c=V.version(d,{});
fs.writeFileSync(p,was);const e=V.version(d,{LEG_DEPTH_USD:'500'});
console.log(JSON.stringify([a,b,c.id,e.id,V.version(d,{}).id,e.set,Object.values(V.version(d,{}).files).includes('none')]));
""" % (json.dumps(ROOT), json.dumps(d), json.dumps(ROOT))
        a, b, c, e, z, st, none = json.loads(subprocess.run(["node", "-e", js], capture_output=True, text=True, check=True).stdout)
        ok(a == b == z and c != a and e != a and c != e and st == {"LEG_DEPTH_USD": "500"} and not none, f"the version: a comment keeps it ({a}), code ({c}) and a setting ({e}) do not; every file is there")
    print("ALL REPLAY CHECKS PASS" if not fails else f"{fails} REPLAY CHECK(S) FAILED")
    sys.exit(1 if fails else 0)
