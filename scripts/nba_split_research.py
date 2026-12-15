#!/usr/bin/env python3
"""Two teammates' same stat, this season: is a pair's own r real? Research for the Teammates split build
(nba_builds "split"; Max, 12-15). Prints a table, not a PASS line; nothing on the boards reads this.

  python3 scripts/nba_split_research.py

Off public/data/nba_teammate_logs.json: each pair of current teammates, the games both played 20+ minutes, the r of
one's stat with the other's (each averaging at least `low`). For each pairing and season: the pairs' mean r, how far
their r's spread against what that many games give by chance (tau2 is what is left over: the true spread between
pairs, squared), a pair's r on its odd games against its even games, and last season's r against this season's.
"""
import collections
import json
import os
import numpy as np
d=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'data', 'nba_teammate_logs.json')))
team={p['id']:p['team'] for p in d['players']}; name={p['id']:p['name'] for p in d['players']}
ix={f:i for i,f in enumerate(d['log_fields'])}
STATS=('pts','reb','ast','tpm')
G={s:collections.defaultdict(dict) for s in (2026,2027)}
for pid,rows in d['logs'].items():
    for r in rows:
        if r[ix['min']]>=20: G[r[1]][pid][r[0]]=r
byteam=collections.defaultdict(list)
for p in d['players']: byteam[p['team']].append(p['id'])
def pair_r(season,a,b,sa,sb,half=None):
    ga,gb=G[season].get(a,{}),G[season].get(b,{})
    gs=sorted(set(ga)&set(gb))
    if half is not None: gs=gs[half::2]
    if len(gs)<8: return None,len(gs)
    x=np.array([ga[g][ix[sa]] for g in gs],float); y=np.array([gb[g][ix[sb]] for g in gs],float)
    if x.std()==0 or y.std()==0: return None,len(gs)
    return float(np.corrcoef(x,y)[0,1]),len(gs)
def avg(season,p,s):
    v=[r[ix[s]] for r in G[season].get(p,{}).values()]; return np.mean(v) if len(v)>=8 else 0
low={'pts':10,'reb':4,'ast':3,'tpm':1.2}
for sa in STATS:
  for sb in STATS:
    if STATS.index(sa)>STATS.index(sb): continue
    for season,minn in ((2027,15),(2026,40)):
        rs=[];ns=[];h0=[];h1=[];prev=[];cur=[]
        for t,ps in byteam.items():
            for a in ps:
                for b in ps:
                    if a==b or (sa==sb and a>b): continue
                    if avg(season,a,sa)<low[sa] or avg(season,b,sb)<low[sb]: continue
                    r,n=pair_r(season,a,b,sa,sb)
                    if r is None or n<minn: continue
                    rs.append(r);ns.append(n)
                    x,_=pair_r(season,a,b,sa,sb,0);y,_=pair_r(season,a,b,sa,sb,1)
                    if x is not None and y is not None: h0.append(x);h1.append(y)
                    if season==2027:
                        q,m=pair_r(2026,a,b,sa,sb)
                        if q is not None and m>=30: prev.append(q);cur.append(r)
        rs=np.array(rs);ns=np.array(ns)
        if len(rs)<10: continue
        samp=np.mean((1-rs**2)**2/(ns-1)); tau2=rs.var()-samp
        w=ns; mean=(rs*w).sum()/w.sum()
        print(f"{sa}+{sb} {season} pairs {len(rs):3d} games {ns.mean():4.0f} mean r {mean:+.3f} sd {rs.std():.3f} sampling {samp**.5:.3f} tau2 {tau2:+.4f}  odd/even {np.corrcoef(h0,h1)[0,1]:+.2f}" + (f"  last season -> this: {np.corrcoef(prev,cur)[0,1]:+.2f} ({len(prev)})" if len(prev)>8 else ""))
