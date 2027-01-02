#!/usr/bin/env python3
"""The study behind liveProject.js: how much of a leg's pregame chance is left once its game is under way.

Three parts, each against what happened after a point in a finished game:
  teams    public/data/nba_game_lines.json, cbb_, cfb_ (each game's period scores with its closing spread and total): what the
           points still to come are, off the line and the score so far, and how wide they fall.
  players  NBA games' play-by-play off ESPN (--games N, 120 by default; kept in --cache): each player's points, rebounds,
           assists and threes at 25, 50 and 75% of the game. His pregame mean is his last 20 games' before that day
           (public/data/nba_game_boxes.json), as no closing prop line is kept; a book's line knows more, so the pull of the
           pregame mean (k) is if anything a little low here.
  score    liveProject.js itself (node) on those same moments: bucketed chance against what happened, and its Brier score beside
           the pregame chance alone and the pace alone.
  late     (--late, alone) the last half hour of football and hockey: finished games of 2026 off ESPN's plays (about 240 NFL, 280
           college, 400 NHL; 900 requests, three at a time), at 30, 15, 10, 5, 2 and 1 minutes left: how wide the margin and the total still fall,
           how small leads ended, the overtimes, and legNow's chances against what happened.
Usage: python3 scripts/live_project_backtest.py [--games 120] [--cache DIR] [--late]
"""
import argparse, collections, concurrent.futures, json, math, os, random, statistics as st, subprocess, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'public', 'data')
FR = (0.25, 0.5, 0.75)
STATS = ('pts', 'reb', 'ast', 'tpm', 'pra')


def load(name):
    with open(os.path.join(DATA, name)) as f:
        return json.load(f)


def ols2(rows):
    """y = a x + b z, no constant."""
    a11 = sum(x * x for x, _, _ in rows); a12 = sum(x * z for x, z, _ in rows); a22 = sum(z * z for _, z, _ in rows)
    b1 = sum(x * y for x, _, y in rows); b2 = sum(z * y for _, z, y in rows)
    d = a11 * a22 - a12 * a12
    return ((b1 * a22 - b2 * a12) / d, (a11 * b2 - a12 * b1) / d) if d else (b1 / a11, 0.0)


def team_games(lg):
    """[(points by part home, away, final home, away, spread (home), total)], the parts quarters in the NBA, halves in college."""
    out = []
    for g in load(lg + '_game_lines.json')['games']:
        if lg == 'nba':
            h, a, sp, to = g[5], g[6], g[7], g[8]
            H, A = sum(h), sum(a)
        else:
            H, A, h1, a1, sp, to = g[2:8]
            if h1 is None or a1 is None:
                continue
            h, a = [h1, H - h1], [a1, A - a1]
        if sp is None or not to:
            continue
        out.append((h, a, H, A, sp, to))
    return out


def teams():
    for lg, marks in (('nba', (0, .25, .5, .75)), ('cbb', (0, .5)), ('cfb', (0, .5))):
        G = team_games(lg)
        print(f'\n{lg}: {len(G)} games')
        sd0 = {}
        for i, f in enumerate(marks):
            for what in ('margin', 'total', 'team'):
                rows = []
                for h, a, H, A, sp, to in G:
                    ch, ca = sum(h[:i]), sum(a[:i])
                    for pre, now, fin in ([(-sp, ch - ca, H - A)] if what == 'margin' else [(to, ch + ca, H + A)] if what == 'total' else [((to - sp) / 2, ch, H), ((to + sp) / 2, ca, A)]):
                        rows.append((pre * (1 - f), now - pre * f, fin - now))
                a, b = ols2(rows) if i else (1.0, 0.0)
                sd = st.pstdev([y - x - b * z for x, z, y in rows])
                sd0.setdefault(what, sd)
                print(f'  at {f:.2f} {what:6}  of the pregame share {a:.2f}, of the surprise so far {b:+.3f}, sd left {sd:5.2f} = start x {sd / sd0[what]:.3f}' + (f' ((1-f)^{math.log(sd / sd0[what]) / math.log(1 - f):.2f})' if i else ''))


def get(ev, cache):
    p = os.path.join(cache, ev + '.json')
    if os.path.exists(p):
        with open(p) as f:
            return json.load(f)
    with urllib.request.urlopen('https://site.web.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=' + ev, timeout=30) as r:
        d = json.load(r)
    keep = [[q['period']['number'], q['clock']['displayValue'], q.get('scoringPlay'), q.get('scoreValue'), q.get('text', ''),
             [x['athlete']['id'] for x in q.get('participants') or [] if x.get('athlete')], q.get('homeScore'), q.get('awayScore')] for q in d.get('plays') or []]
    with open(p, 'w') as f:
        json.dump(keep, f)
    return keep


def secs(c):
    m = c.split(':')
    return int(m[0]) * 60 + float(m[1]) if len(m) == 2 else float(c)


def moments(n, cache):
    """[{f, stat, mu, x, fin, lead}] of the players with 20 minutes or more a game over their last 20."""
    os.makedirs(cache, exist_ok=True)
    boxes, games = load('nba_game_boxes.json'), load('nba_game_lines.json')['games']
    past = collections.defaultdict(list)
    use = set(g[1] for g in random.Random(7).sample(games[-900:], n))
    out = []
    for g in games:
        ev, box = g[1], boxes.get(g[1])
        if not box:
            continue
        rows = [r for side in box.values() for r in side]
        if ev in use:
            try:
                plays = get(ev, cache)
            except Exception as e:
                print('  not read:', ev, e); plays = []
            if plays:
                at, done = {f: collections.defaultdict(lambda: dict(pts=0, reb=0, ast=0, tpm=0)) for f in FR}, collections.defaultdict(lambda: dict(pts=0, reb=0, ast=0, tpm=0))
                lead = {}
                for per, clk, sc, val, text, who, hs, as_ in plays:
                    t = (per * 720 - secs(clk)) / 2880 if per <= 4 else 2
                    add = []
                    if sc and who:
                        add.append((who[0], 'pts', val or 0))
                        if val == 3: add.append((who[0], 'tpm', 1))
                        if 'assists)' in text and len(who) > 1: add.append((who[1], 'ast', 1))
                    if ' rebound' in text and 'team' not in text.lower() and who: add.append((who[0], 'reb', 1))
                    for w, k, v in add:
                        done[w][k] += v
                        for f in FR:
                            if t <= f: at[f][w][k] += v
                    for f in FR:
                        if t <= f and hs is not None: lead[f] = abs(hs - as_)
                for r in rows:
                    h = past[r[0]][-20:]
                    if len(h) < 8 or sum(x[1] for x in h) / len(h) < 20 or r[0] not in done:
                        continue
                    mu = dict(pts=sum(x[2] for x in h) / len(h), reb=sum(x[3] for x in h) / len(h), ast=sum(x[4] for x in h) / len(h), tpm=sum(x[5] for x in h) / len(h))
                    mu['pra'] = mu['pts'] + mu['reb'] + mu['ast']
                    for f in FR:
                        x, d = at[f][r[0]], done[r[0]]
                        for s in STATS:
                            v = (lambda o: o['pts'] + o['reb'] + o['ast'] if s == 'pra' else o[s])
                            out.append(dict(f=f, stat=s, mu=mu[s], x=v(x), fin=v(d), lead=lead.get(f, 0), g=ev))
        for r in rows:
            if r[1] and r[1] >= 8:
                past[r[0]].append(r)
    # each stat's spread over a whole game, off every game kept: the variance over the mean, around his last 20
    past = collections.defaultdict(list); vr = collections.defaultdict(list)
    for g in games:
        for side in (boxes.get(g[1]) or {}).values():
            for r in side:
                if not r[1] or r[1] < 8:
                    continue
                h = past[r[0]][-20:]
                if len(h) == 20 and sum(x[1] for x in h) / 20 >= 20:
                    val = lambda q, s: q[2] + q[3] + q[4] if s == 'pra' else q[2 + STATS.index(s)]
                    for s in STATS:
                        m = sum(val(x, s) for x in h) / 20
                        vr[s].append((m, (val(r, s) - m) ** 2))
                past[r[0]].append(r)
    print('\nNBA players, a whole game: variance over the mean, around the last 20 games (the mean\'s own noise, a twentieth, taken off)')
    for s in STATS:
        v = vr[s]
        q = sorted(v); cut = [q[i * len(q) // 3:(i + 1) * len(q) // 3] for i in range(3)]
        print(f'  {s}: {sum(b for _, b in v) / sum(a for a, _ in v) / 1.05:.2f} over {len(v)}; by thirds of the mean ' + ', '.join(f'{sum(a for a, _ in c) / len(c):.1f} -> {sum(b for _, b in c) / sum(a for a, _ in c) / 1.05:.2f}' for c in cut))
    return out


def players(M):
    print(f'\nNBA players at a moment: {len(M)} ({len(set(m["g"] for m in M))} games)')
    for s in STATS:
        for f in FR:
            R = [m for m in M if m['stat'] == s and m['f'] == f and m['mu'] > 0.3]
            rows = [((1 - f) * m['mu'], m['x'] - f * m['mu'], m['fin'] - m['x']) for m in R]
            a, b = ols2(rows)
            res = [(y - x - b * z) for x, z, y in rows]
            k = (1 - f) / b - f if b > 0.001 else float('inf')
            vr = sum(r * r for r in res) / sum(x for x, _, _ in rows)
            big = [r for r, m in zip(res, R) if m['lead'] >= 18]
            print(f'  {s:3} at {f:.2f}: of the pregame share {a:.2f}, of the surprise {b:+.3f} (k {k:5.1f}), variance over mean of the rest {vr:.2f}' + (f'; up or down 18+: {sum(big) / len(big):+.2f} against it (n {len(big)})' if f > .25 and big else ''))


NODE = """const L=require('%s');const q=JSON.parse(require('fs').readFileSync(0,'utf8'));
process.stdout.write(JSON.stringify(q.map(a=>L.legNow(a.lg,a.L,a.at,a.p0).p)))""" % os.path.join(ROOT, 'liveProject.js').replace('\\', '/')
NODE_PRE = """const L=require('%s');const q=JSON.parse(require('fs').readFileSync(0,'utf8'));
process.stdout.write(JSON.stringify(q.map(a=>L.overAt(a.fam,a.mu,a.line))))""" % os.path.join(ROOT, 'liveProject.js').replace('\\', '/')


def node(js, rows):
    return json.loads(subprocess.run(['node', '-e', js], input=json.dumps(rows), capture_output=True, text=True, check=True).stdout)


def report(name, rows):
    """rows: [(f, p, hit, pregame p, pace p)]"""
    print(f'\n{name}')
    for f in sorted(set(r[0] for r in rows)):
        R = [r for r in rows if r[0] == f]
        br = lambda i: sum((r[i] - r[2]) ** 2 for r in R) / len(R)
        print(f'  at {f:.2f} (n {len(R)}): Brier {br(1):.4f}; pregame alone {br(3):.4f}; pace alone {br(4):.4f}')
        cells = []
        for lo in (0, .1, .25, .4, .6, .75, .9):
            hi = {0: .1, .1: .25, .25: .4, .4: .6, .6: .75, .75: .9, .9: 1.01}[lo]
            c = [r for r in R if lo <= r[1] < hi]
            if c: cells.append(f'{sum(r[1] for r in c) / len(c):.2f} said, {sum(r[2] for r in c) / len(c):.2f} came ({len(c)})')
        print('     ' + '; '.join(cells))


def score(M):
    ask = []
    for m in M:
        if m['mu'] < 0.8: continue
        for d in (-0.25, 0, 0.25):   # a line below, at and above his mean, as alternates are bet
            line = math.floor(m['mu'] * (1 + d)) + 0.5
            ask.append((m, line))
    fam = lambda s: dict(lg='nba', st=s)
    p0 = node(NODE_PRE, [dict(fam=fam(m['stat']), mu=m['mu'], line=l) for m, l in ask])
    keep = [(m, l, p) for (m, l), p in zip(ask, p0) if 0.1 < p < 0.9 and m['x'] < l]
    ps = node(NODE, [dict(lg='nba', L=dict(stat=m['stat'], side='over', line=l), p0=p, at=dict(st=m['stat'], per=None, v=m['x'], line=l, side='over', hit=None, pfrac=m['f'], g=dict(state='in', lg='nba', frac=m['f'], left=2880 * (1 - m['f']), lead=m['lead']))) for m, l, p in keep])
    pace = node(NODE_PRE, [dict(fam=fam(m['stat']), mu=max(.05, m['x'] * (1 - m['f']) / m['f']), line=l - m['x']) for m, l, _ in keep])
    for s in STATS:
        report('NBA ' + s + ' Overs not in yet', [(m['f'], p, m['fin'] > l, q, r) for (m, l, q), p, r in zip(keep, ps, pace) if m['stat'] == s])
    for lg in ('nba', 'cbb', 'cfb'):
        marks = (.25, .5, .75) if lg == 'nba' else (.5,)
        for what in ('cover', 'ml', 'tot', 'tt'):
            A, B = [], []
            for h, a, H, A_, sp, to in team_games(lg)[-4000:]:
                for i, f in enumerate(marks, 1):
                    ch, ca = sum(h[:i]), sum(a[:i])
                    mu, now, fin = {'cover': (-sp, ch - ca, H - A_), 'ml': (-sp, ch - ca, H - A_), 'tot': (to, ch + ca, H + A_), 'tt': ((to - sp) / 2, ch, H)}[what]
                    ln = {'cover': sp, 'ml': 0, 'tot': to, 'tt': math.floor(mu) + .5}[what]
                    beat = fin + ln if what in ('cover', 'ml') else fin - ln
                    if beat == 0 or (what == 'ml' and abs(sp) > 20): continue
                    A.append(dict(fam=dict(lg=lg, st=what), mu=mu, line=-ln if what in ('cover', 'ml') else ln))
                    B.append((f, mu, now, ln, beat > 0, ch, ca))
            p0 = node(NODE_PRE, A)
            ps = node(NODE, [dict(lg=lg, L=dict(stat=what, side='over', line=b[3]), p0=p, at=dict(st=what, per=None, v=b[2], line=b[3], side='over', hit=None, me=b[5], them=b[6], pfrac=b[0], g=dict(state='in', lg=lg, frac=b[0]))) for b, p in zip(B, p0)])
            pace = node(NODE_PRE, [dict(fam=a['fam'], mu=b[2] / b[0], line=a['line']) for a, b in zip(A, B)])
            report(f'{lg} {what}', [(b[0], p, b[4], q, r) for b, p, q, r in zip(B, ps, p0, pace)])


ESPN = 'https://site.web.api.espn.com/apis/site/v2/sports/'
LATE = {'nfl': ('football/nfl', [f'seasontype=2&week={w}&dates=2026' for w in range(1, 18)], 999, 12.8),
        'cfb': ('football/college-football', [f'groups=80&limit=200&seasontype=2&week={w}&dates=2026' for w in range(2, 14)], 280, 15.4),
        'nhl': ('hockey/nhl', [f'dates=2026{m:02d}{d:02d}' for m, a, b in ((10, 10, 32), (11, 1, 31), (12, 1, 24)) for d in range(a, b)], 400, 2.5)}


def late_games(lg, cache):
    """[{sp: the home side's closing spread, ou, pl: [[period, clock, home, away] ...], h, a}], kept in the cache."""
    p = os.path.join(cache, 'late_' + lg + '.json')
    if os.path.exists(p):
        with open(p) as f:
            return json.load(f)
    os.makedirs(cache, exist_ok=True)
    path, boards, n, _ = LATE[lg]
    ask = lambda u: json.load(urllib.request.urlopen(ESPN + path + '/' + u, timeout=15))
    ids = [e['id'] for b in boards for e in ask('scoreboard?' + b)['events'] if e['status']['type']['completed']]
    random.Random(3).shuffle(ids)

    def one(i):
        try:
            d = ask('summary?event=' + i)
            pc = (d.get('pickcenter') or [{}])[0]
            plays = d.get('plays') or [q for dr in d.get('drives', {}).get('previous', []) for q in dr.get('plays', [])]
            s = {c['homeAway']: int(c['score']) for c in d['header']['competitions'][0]['competitors']}
            return dict(sp=pc.get('spread'), ou=pc.get('overUnder'), h=s['home'], a=s['away'],
                        pl=[[q['period']['number'], q['clock']['displayValue'], q.get('homeScore'), q.get('awayScore')] for q in plays])
        except Exception:
            return None
    with concurrent.futures.ThreadPoolExecutor(3) as ex:
        out = [g for g in ex.map(one, ids[:n]) if g]
    with open(p, 'w') as f:
        json.dump(out, f)
    return out


def late(cache):
    for lg in LATE:
        N, L = (3, 1200) if lg == 'nhl' else (4, 900)
        G = [g for g in late_games(lg, cache) if g['sp'] is not None and g['ou']]
        print(f'\n{lg}: {len(G)} games')
        for left in (1800, 900, 600, 300, 120, 60):
            M = []   # home, away, the two at the end of regulation, and at the end
            for g in G:
                pl = [q for q in g['pl'] if q[2] is not None and q[0] <= N]
                # (hockey's clock counts up in ESPN's plays)
                at = [q for q in pl if (N - q[0]) * L + (L - secs(q[1]) if lg == 'nhl' else secs(q[1])) >= left]
                if at: M.append((g, at[-1][2], at[-1][3], max(q[2] for q in pl), max(q[3] for q in pl)))
            mar, tot = [(H - A) - (h - a) + g['sp'] * left / 3600 for g, h, a, H, A in M], [H + A - h - a for _, h, a, H, A in M]
            cells = []
            for lo, hi in ((1, 1), (2, 2), (3, 3), (4, 6), (7, 7), (8, 8)):
                e = [(H - A) * (1 if h > a else -1) for _, h, a, H, A in M if lo <= abs(h - a) <= hi]
                if e: cells.append(f'up {lo}' + (f'-{hi}' if hi > lo else '') + f' (n {len(e)}) behind {sum(x < 0 for x in e) / len(e):.2f} level {sum(x == 0 for x in e) / len(e):.2f} by 1 {sum(x == 1 for x in e) / len(e):.2f}')
            print(f'  {left // 60:2} min left: margin sd {st.pstdev(mar):.2f}, points to come {st.mean(tot):.2f} sd {st.pstdev(tot):.2f}; ' + '; '.join(cells))
            for what in ('ml', 'cover', 'tot'):
                q, hit = [], []
                for g, h, a, _, _ in M:
                    line = None if what == 'ml' else (-1.5 if lg == 'nhl' else -3.5) if what == 'cover' else int(g['ou']) + .5
                    end = g['h'] + g['a'] - line if what == 'tot' else g['h'] - g['a'] + (line or 0)
                    if end == 0: continue
                    # (hockey's spread is the puck line, no measure of the favourite: even on the winner, 32% on -1.5)
                    p0 = .5 if what == 'tot' or (lg == 'nhl' and what == 'ml') else .32 if lg == 'nhl' else st.NormalDist(0, LATE[lg][3]).cdf(-g['sp'] + (line or 0))
                    q.append(dict(lg=lg, p0=min(.97, max(.03, p0)), L=dict(stat=what, side='over'), at=dict(st=what, per=None, v=h + a if what == 'tot' else h - a, line=line, side='over', hit=None, pfrac=1 - left / 3600,
                                  g=dict(state='in', lg=lg, frac=1 - left / 3600, left=left, home=dict(score=h), away=dict(score=a)))))
                    hit.append(end > 0)
                ps = node(NODE, q)
                cells = []
                for lo, hi in ((.1, .35), (.35, .65), (.65, .9), (.9, 1.01)):
                    c = [(x, y) for x, y in zip(ps, hit) if lo <= x < hi]
                    if c: cells.append(f'{sum(x for x, _ in c) / len(c):.2f} said, {sum(y for _, y in c) / len(c):.2f} came ({len(c)})')
                print(f'       {what:5} Brier {sum((x - y) ** 2 for x, y in zip(ps, hit)) / len(ps):.4f}: ' + '; '.join(cells))
        ot = collections.Counter((abs(g['h'] - g['a']), g['h'] + g['a'] - H - A) for g, _, _, H, A in M if H == A)
        print('  overtimes, (won by, points in it) x how many:', dict(ot))


if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('--games', type=int, default=120); ap.add_argument('--cache', default='/tmp/live_project'); ap.add_argument('--late', action='store_true')
    a = ap.parse_args()
    if a.late:
        late(a.cache); raise SystemExit
    teams()
    M = moments(a.games, a.cache)
    players(M)
    if os.path.exists(os.path.join(ROOT, 'liveProject.js')): score(M)
