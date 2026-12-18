'use strict';
// Daily Faceoff's lines against who really played together (Max, 12-18, on Copp / Raymond / Arvidsson's r's: "Should
// we start tracking lines?", then "Don't we have old scans showing lines in our history", "Go ahead").
//
// A teammates pair's r is moved to a share of ice time together tonight (scan.nhl_share_r): the pair's last 10 games
// together, held inside a range for what Daily Faceoff's page says tonight (nhl_tonight.SHARE_RANGE: two forwards on
// one line, 50 to 88%; one line and one power-play unit, 72 to 94%). A pair whose recent games had them apart is put
// at the floor. This says how much ice the pairs the boards priced really shared that night, off the NHL's shift
// charts (public/data/nhl_shift_shares.json), beside the share we priced at: whether the floor, the middle or the
// recent games are the better guess.
//
//   study(rows, shifts, skaters) -> { pairs, matched, by: [{ k, n, priced, real, floor, mid, under }], floor: [...] }
//
// rows: scanDb.nhlLineRows: { day: 'YYYYMMDD', player: 'A + B', team, line: 'DET F1', tonight: the row's note }.
// shifts: the shares file ({ pairs: { 'a|F|b|F': { r: [[game id, seconds together, lighter's seconds], ...] } },
//   dates: { game id: 'YYYYMMDD' } }); skaters: nhl_teammate_correlations.json's skaters ({ key: { name, team, grp } }).
// Reads only, and pure (the check runs it on made-up rows).

// nhl_tonight.SHARE_RANGE: (groups, same line, same power-play unit) -> [low, high]. Keep the two the same.
const RANGE = { 'FF|1|1': [0.72, 0.94], 'FF|1|0': [0.50, 0.88], 'FF|0|1': [0.05, 0.23], 'FF|0|0': [0.0, 0.15],
  'DD|1|1': [0.56, 0.97], 'DD|1|0': [0.56, 0.94], 'DD|0|1': [0.02, 0.45], 'DD|0|0': [0.0, 0.18],
  'DF|0|1': [0.26, 0.66], 'DF|0|0': [0.16, 0.48] };
// nhl_tonight.BELOW: a pair under its floor priced at what such pairs really shared (12-18). Keep the two the same.
const BELOW = { 'FF|1|1': 0.81, 'FF|1|0': 0.62 };
const NAMES = { '1|1': 'one line and one PP unit', '1|0': 'one line', '0|1': 'one PP unit only' };

const norm = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');

// 'F1, PP1 tonight · ...' -> [1, 1]; 'F2 tonight' -> [1, 0]; 'PP1 tonight (5-on-5 F1/F3)' -> [0, 1]; else null
function status(note) {
  const m = /^(?:([FD][1-4])(, PP[12])?|(PP[12])) tonight/.exec(String(note || ''));
  if (!m) return null;
  return m[3] ? [0, 1] : [1, m[2] ? 1 : 0];
}
const pct = (re, note) => { const m = re.exec(String(note || '')); return m ? Number(m[1]) / 100 : null; };

function study(rows, shifts, skaters) {
  const byName = new Map();   // team|name -> key; name -> [keys]
  for (const [k, s] of Object.entries(skaters || {})) {
    const n = norm(s.name);
    byName.set(String(s.team || '').toUpperCase() + '|' + n, k);
    byName.set(n, (byName.get(n) || []).concat(k));
  }
  const keyOf = (name, team) => {
    const n = norm(name), t = byName.get(String(team || '').toUpperCase() + '|' + n);
    if (t) return t;
    const any = byName.get(n);
    return Array.isArray(any) && any.length === 1 ? any[0] : null;
  };
  const dates = (shifts && shifts.dates) || {}, SP = (shifts && shifts.pairs) || {};
  const seen = new Set(), out = [];
  for (const r of rows || []) {
    const names = String(r.player || '').split(' + ');
    if (names.length !== 2) continue;
    const st = status(r.tonight);
    if (!st) continue;
    const team = r.team || String(r.line || '').split(' ')[0];
    const ka = keyOf(names[0], team), kb = keyOf(names[1], team);
    const day = String(r.day || '').replace(/-/g, '');
    const id = [day, ...[ka || names[0], kb || names[1]].sort()].join('|');
    if (seen.has(id)) continue;
    seen.add(id);
    const one = { day, team, a: names[0], b: names[1], line: r.line || null, st, priced: pct(/(\d+)% of ice time together tonight/, r.tonight),
      usual: pct(/usually (\d+)%/, r.tonight), real: null };
    if (ka && kb) {
      const grps = [ka, kb].map(k => k.split('|')[1]).sort().join('');
      one.grps = grps;
      one.range = RANGE[`${grps}|${st[0]}|${st[1]}`] || null;
      const e = SP[[ka, kb].sort().join('|')];
      const g = e && (e.r || []).find(x => dates[String(x[0])] === day);
      if (g && g[2] > 0) one.real = g[1] / g[2];
      // not both on the ice 10+ minutes that night (a scratch, an injury, a short night): not counted
    }
    out.push(one);
  }
  const groups = new Map(), floor = new Map();
  const put = (M, k, p) => { const a = M.get(k) || { k, n: 0, priced: 0, pricedN: 0, real: 0, under: 0, lo: p.range ? p.range[0] : null, mid: p.range ? (p.range[0] + p.range[1]) / 2 : null, reals: [] };
    a.n++; a.real += p.real; a.reals.push(p.real); if (p.priced != null) { a.priced += p.priced; a.pricedN++; }
    if (p.range && p.real < p.range[0]) a.under++; M.set(k, a); };
  for (const p of out) {
    if (p.real == null || !p.grps) continue;
    const k = `${p.grps} ${NAMES[p.st.join('|')]}`;
    put(groups, k, p);
    // priced at the floor of the range: their recent games had them together less than the lines say
    if (p.range && p.priced != null && Math.abs(p.priced - p.range[0]) < 0.006) put(floor, k + ', priced at the floor', p);
    // since 12-18 such a pair is priced at what these really shared (nhl_tonight.BELOW): kept apart to keep measuring it
    const lift = BELOW[`${p.grps}|${p.st[0]}|${p.st[1]}`];
    if (lift && p.priced != null && Math.abs(p.priced - lift) < 0.006) put(floor, k + ', priced at the measured share under the floor', p);
  }
  const fin = a => { const s = a.reals.sort((x, y) => x - y);
    return { k: a.k, n: a.n, priced: a.pricedN ? +(a.priced / a.pricedN).toFixed(3) : null, real: +(a.real / a.n).toFixed(3),
      median: +s[Math.floor(s.length / 2)].toFixed(3), floor: a.lo, mid: a.mid != null ? +a.mid.toFixed(3) : null,
      under: +(a.under / a.n).toFixed(2) }; };
  return { pairs: out.length, matched: out.filter(p => p.real != null).length,
    by: [...groups.values()].map(fin).sort((x, y) => y.n - x.n), floor: [...floor.values()].map(fin).sort((x, y) => y.n - x.n),
    rows: out };
}

module.exports = { study, status, RANGE };
