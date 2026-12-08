"""Two NHL linemates' points with a game line of their team's, three legs (scan.nhl_trio_candidates): how often
all three hit against the three-way joint the scan prices (scan.tri_safe on the pair's shrunk r and each skater's
league r with the line). Pairs with 40+ games together of 10+ minutes each, half the lighter one's 5-on-5 minutes
on one line, their own r 0.25+; each leg's rate on those games taken as its fair value. Reads public/data only.
  python3 scripts/nhl_trio_backtest.py
ratio: hits / priced (over 1: the slip hits more often than priced). "two-leg" is the pair alone, the same way."""
import json,sys,math,collections
import os
ROOT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..')
os.chdir(ROOT)
sys.path.insert(0,'.claude/skills/nba-ast-pts-sgp'); sys.path.insert(0,'.claude/skills/nba-sgp-fv')
import sgp, scan
M=json.load(open('public/data/nhl_teammate_correlations.json'))
T=json.load(open('public/data/nhl_line_correlations.json'))
L=json.load(open('public/data/nhl_game_logs.json'))
G=L['players']; S=L['scores']
def role(grp,toi,line,ev,strike):
    for e in T['game']:
        if e['grp']==grp and e['stat']=='pts' and e['line']==line and e['ev']==ev and e['strike']==strike and e['min']<=toi and (e['max'] is None or toi<e['max']): return e['r']
EV={'win':lambda f,a:f>a,'m15':lambda f,a:f-a>=2}
for s in (2.5,3.5): EV[('tt',s)]=(lambda s:lambda f,a:f>s)(s)
for s in (5.5,6.5): EV[('over',s)]=(lambda s:lambda f,a:f+a>s)(s)
agg=collections.defaultdict(lambda:[0,0.0,0.0,0.0,0])  # hits, pred tri, pred indep-of-event(pair j * pe), pred 2leg, games ; 
two=collections.defaultdict(lambda:[0,0.0,0])
seen=set(); used=set()
for k,p in M['pairs'].items():
    ka,kb=k.split('>')
    if (kb,ka) in seen: continue
    seen.add((ka,kb))
    if p['n']<40 or not p.get('line') or p['line'][1]<0.5 or ka not in G or kb not in G: continue
    A={g[0]:g for g in G[ka]['games'] if g[6]>=600}; B={g[0]:g for g in G[kb]['games'] if g[6]>=600}
    ds=[d for d in sorted(set(A)&set(B)) if A[d][1]==B[d][1] and str(d) in S and A[d][1] in S[str(d)]]
    if len(ds)<40: continue
    toia=sum(A[d][6] for d in ds)/len(ds)/60; toib=sum(B[d][6] for d in ds)/len(ds)/60
    ga,gb=ka[-1],kb[-1]
    for la,lb in ((0.5,0.5),(1.5,1.5),(1.5,0.5),(0.5,1.5)):
        v=(p.get('pts_pts') or {}).get(f'{la}|{lb}')
        if not v or v[1]<0.25: continue
        ha=[A[d][2]+A[d][3]>la for d in ds]; hb=[B[d][2]+B[d][3]>lb for d in ds]
        pa,pb=sum(ha)/len(ds),sum(hb)/len(ds)
        if min(pa,pb)<0.15 or max(pa,pb)>0.85: continue
        rab=v[0]; used.add((ka,kb))
        t=two[(la,lb)]; t[0]+=sum(x and y for x,y in zip(ha,hb)); t[1]+=sgp.joint(rab,pa,pb)*len(ds); t[2]+=len(ds)
        for ev,f in EV.items():
            en,es=(ev,None) if isinstance(ev,str) else ev
            he=[f(*S[str(d)][A[d][1]]) for d in ds]; pe=sum(he)/len(ds)
            if not 0.15<=pe<=0.85: continue
            rae,rbe=role(ga,toia,la,en,es),role(gb,toib,lb,en,es)
            if rae is None or rbe is None: continue
            j=scan.tri_safe([pa,pb,pe],(rab,rae,rbe))
            a=agg[(la,lb,ev)]; a[0]+=sum(x and y and z for x,y,z in zip(ha,hb,he)); a[1]+=j*len(ds); a[2]+=sgp.joint(rab,pa,pb)*pe*len(ds); a[4]+=len(ds)
            a[3]+=rae+rbe
print(len(used),'pairs')
print('two-leg', {k:(v[0],round(v[1],1),round(v[0]/v[1],3),v[2]) for k,v in two.items()})
for k,a in sorted(agg.items(),key=str):
    se=math.sqrt(a[0])/a[1]
    print(k,'hits',a[0],'pred',round(a[1],1),'ratio',round(a[0]/a[1],3),'±',round(se,3),'lift over pair×line',round(a[0]/a[2],3),'games',a[4])
