#!/usr/bin/env python3
"""Is a Novig parlay of unrelated legs (different games, nothing shared) ever above fair?

  python3 unrelated_legs.py [two-leg slips, default 110] [three-leg slips, default 60]

Draws main lines with a book at most 1.5c wide and 20,000+ volume, starting
30+ minutes out, one side each from different games, asks Novig's quote, and
prices each leg at its own book's fair value. Prints the EV after the parlay
fee, the quote against fair before the fee, against the legs' asks multiplied,
and against the same legs taken as singles and rolled over.
12-1 (170 slips): none above fair. The quote itself is about fair (median 0.8%
under on two legs, 1.6% on three, and 1% better than the asks multiplied); the
parlay fee, 0.038 x -log2(quote), is then 8% of the stake on two legs and 11%
on three. EV median -8.0% and -11.1%, best -1.4%. See third_leg.py for a leg
from another game added to a Points + Threes slip.
"""
import sys, json, math, collections, concurrent.futures, urllib.request, urllib.parse, random, time, os
HERE=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,HERE); sys.path.insert(0,os.path.join(HERE,"..","nba-ast-pts-sgp"))
import novig, sgp, scan
def cat(lg, types):
    q={"league":lg,"eventStatus":"OPEN_PREGAME","limit":5000,"marketType":types}
    req=urllib.request.Request(f"{novig.HOST}/v3/public/catalog/markets?{urllib.parse.urlencode(q)}",headers={"Accept":"application/json","User-Agent":"nba-sgp-fv"})
    try: return json.load(urllib.request.urlopen(req,timeout=30)).get("items",[])
    except Exception as e: return []
legs=[]
for lg in ("ATP","WTA","NBA","NHL","NFL","NCAAB","NCAAF","UFC","MLS"):
    best={}
    for m in cat(lg,"MONEY,SPREAD,TOTAL"):
        o=m["outcomes"]
        if len(o)!=2 or not all(x.get("bid") for x in o): continue
        b0,b1=float(o[0]["bid"]["price"]),float(o[1]["bid"]["price"]); sp=1-b1-b0
        if not 0<b0<1-b1<1 or sp>0.015 or (m.get("volume") or 0)<20000: continue
        if m["startsTs"]/1000-time.time()<1800: continue
        f=sgp.devig_worst(1-b1,1-b0); k=(m["eventId"],m["marketType"])
        c=dict(lg=lg,ev=m["eventId"],type=m["marketType"],desc=m["description"],starts=m["startsTs"],sp=sp,f=f,ask=(1-b1,1-b0),ids=[x["outcomeId"] for x in o],names=[x["name"] for x in o])
        if k not in best or abs(f[0]-.5)<abs(best[k]["f"][0]-.5): best[k]=c
    legs+=list(best.values())
sides=[dict(c,i=i,p=c["f"][i],a=c["ask"][i],name=c["names"][i]) for c in legs for i in (0,1) if .2<=c["f"][i]<=.8]
print(len(legs),"tight liquid main lines,",len(sides),"sides",collections.Counter(c["lg"] for c in legs))
random.seed(7); todo=[]
N2,N3=(int(sys.argv[1]),int(sys.argv[2])) if len(sys.argv)>2 else (110,60)
while len(todo)<N2+N3:
    k=2 if len(todo)<N2 else 3
    pick=random.sample(sides,k)
    if len({c["ev"] for c in pick})<k: continue
    todo.append(dict(legs=pick,k=k))
pace=scan.Pace()
def one(t): pace.wait(); t["q"],t["why"]=novig.parlay([c["ids"][c["i"]] for c in t["legs"]])
with concurrent.futures.ThreadPoolExecutor(3) as ex: list(ex.map(one,todo))
ok=[t for t in todo if t["q"]]
print("fails:",collections.Counter(t["why"] for t in todo if not t["q"]).most_common(4))
for t in ok:
    t["fair"]=math.prod(c["p"] for c in t["legs"]); t["asks"]=math.prod(c["a"] for c in t["legs"])
    t["slip"]=novig.slip_multiplier(t["q"]); t["ev"]=t["fair"]*t["slip"]-1
    t["margin"]=t["fair"]/t["q"]-1     # quote against fair, before the fee
    t["vs_asks"]=t["asks"]/t["q"]-1     # >0: the parlay quote beats taking each leg at its ask
    t["singles"]=math.prod(c["p"]*novig.straight_multiplier(c["a"]) for c in t["legs"])-1  # rolling the singles over
for k in (2,3):
    v=[t for t in ok if t["k"]==k]
    if not v: continue
    med=lambda key: sorted(t[key] for t in v)[len(v)//2]
    print(f"\n{k} unrelated legs, n {len(v)}: EV after fee median {med('ev'):+.1%}, best {max(t['ev'] for t in v):+.1%}, worst {min(t['ev'] for t in v):+.1%}; above fair: {sum(t['ev']>0 for t in v)}")
    print(f"  quote vs fair before the fee: median {med('margin'):+.1%}, best {max(t['margin'] for t in v):+.1%}; quote vs the legs' asks multiplied: median {med('vs_asks'):+.1%}; the same legs as singles rolled over: median {med('singles'):+.1%}")
    for t in sorted(v,key=lambda t:-t["ev"])[:6]:
        print("   ",f"EV {t['ev']:+.1%} quote-vs-fair {t['margin']:+.1%} slip {t['slip']:.2f}x fair {1/t['fair']:.2f}x |"," + ".join(f"{c['lg']} {c['desc'][:22]} {c['name'][:12]} {sgp.american(c['p']):+d}" for c in t["legs"]))
