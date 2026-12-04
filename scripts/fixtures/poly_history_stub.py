#!/usr/bin/env python3
import json, sys, time
a = sys.argv[1:]
if "--history" in a:
    t = int(time.time()) - 3600
    L = lambda i, s="yes": {"id": i, "side": s, "text": i, "player": "", "stat": "", "line": None}
    print(json.dumps([
        {"ticker": "caoc-A", "contracts": 14.4, "cost": 49, "fees": 1, "sold": 0, "proceeds": 0, "at": t - 80000, "result": "won", "revenue": 14.4, "settled": t, "legs": [L("a-1"), L("a-2")], "title": "A"},
        {"ticker": "caoc-B", "contracts": 20, "cost": 45, "fees": 1, "sold": 0, "proceeds": 0, "at": t - 80000, "result": "lost", "revenue": 0, "settled": t, "legs": [L("m-1"), L("m-2", "no")], "title": "B"},
        {"ticker": "caoc-C", "contracts": 10, "cost": 30, "fees": 1, "sold": 10, "proceeds": 50, "at": t - 80000, "result": None, "revenue": None, "settled": None, "legs": [L("c-1"), L("c-2")], "title": "C"},
        {"ticker": "caoc-D", "contracts": 10, "cost": 30, "fees": 1, "sold": 0, "proceeds": 0, "at": t - 80000, "result": "won", "revenue": 10, "settled": t, "legs": [L("d-1"), L("d-2")], "title": "D"},
        {"ticker": "caoc-F", "contracts": 10, "cost": 30, "fees": 1, "sold": 0, "proceeds": 0, "at": t - 80000, "result": "lost", "revenue": 0, "settled": t, "legs": [L("f-1"), L("f-2")], "title": "F"},
        {"ticker": "caoc-G", "contracts": 10, "cost": 30, "fees": 1, "sold": 0, "proceeds": 0, "at": t - 80000, "result": None, "revenue": None, "settled": None, "legs": [L("g-1"), L("g-2")], "title": "G"},
        {"ticker": "caoc-E", "contracts": 10, "cost": 30, "fees": 1, "sold": 0, "proceeds": 0, "at": t - 80000, "result": "lost", "revenue": 0, "settled": t, "legs": [L("e-1"), L("e-2")], "title": "E"}]))
else:
    print("[]")
