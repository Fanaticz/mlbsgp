// Phone alerts (Web Push) for the scan boards: a notification on a phone that has the site on its Home Screen
// (Max, 12-10: "The push notifications is what I want").
//
// server.js hands every row a pass or a refresh prices to consider() (the same place the Discord alerts get them,
// novigAlerts.js), on every book's board. Nothing is priced here: a row carries its fair value, EV and stake. Each
// phone that switched alerts on (the bell in the tab bar, public/utils/push.js) has its own bar: a slip at or over
// its Min EV, on a book and a sport it picked, is pushed to it once. Nothing here places a bet.
//
// Not to buzz the phone a pass long: a phone's new slips are held PUSH_BATCH_S and go as one notification (the best
// slip, and how many more), and a phone gets at most PUSH_MAX_HOUR notifications in an hour (the rest are counted,
// and named in the next one). A slip sent is not sent again to that phone (kept 36 hours), whatever its EV does.
//
// Settings (all from the environment):
//   PUSH                 0 turns phone alerts off. On otherwise.
//   VAPID_PUBLIC_KEY     the push keys. Unset, a pair is made once and kept in the state directory
//   VAPID_PRIVATE_KEY    (push_vapid.json): it must outlive a redeploy (a volume), or every phone has to switch
//                        alerts on again. Never logged or sent to a page (the public key is, as it must be).
//   VAPID_SUBJECT        who the push services may write to: PUBLIC_URL / Railway's address, else a mailto.
//   PUSH_BATCH_S         seconds a phone's new slips are held to go as one notification: 30
//   PUSH_DRY_RUN         1 to write would-be notifications to the log and send nothing
//   PUSH_MAX_HOUR        most notifications a phone gets in an hour: 12
//   PUSH_MIN_EV          a new phone's Min EV, in %: 10 (each phone changes its own)
//   PARLAY_PUSH          (server.js nvParlayPush) 0 stops the alerts on popular Kalshi parlays
//   PUSH_BET_SHARE       (server.js nvBetEnough) a slip with this share of its QK $ already bet is not pushed: 0.9
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const num = (v, d) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : d);
const BOOKS = ['novig', 'kalshi', 'polymarket', 'prophetx'];
const SPORTS = ['nba', 'nfl', 'nhl', 'cbb', 'cfb', 'soccer', 'tennis'];   // tennis: Novig's (12-11)
const BOOK_NAME = { novig: 'Novig', kalshi: 'Kalshi', polymarket: 'Polymarket', prophetx: 'ProphetX' };
const SPORT_NAME = { nba: 'NBA', nfl: 'NFL', nhl: 'NHL', cbb: 'CBB', cfb: 'CFB', soccer: 'Soccer' };
// The tab a notification opens: the book's own, or Compare for slips on more than one book.
const BOOK_TAB = { novig: 'nbascan', kalshi: 'kalshiscan', polymarket: 'polyscan', prophetx: 'pxscan' };
const KEEP_MS = 36 * 3600 * 1000;
const american = x => (x >= 2 ? '+' + Math.round((x - 1) * 100) : String(Math.round(-100 / (x - 1))));
const pct = v => (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '%';
// A phone is known by its push address, which is long and is the secret that reaches it: kept, never shown whole.
const idOf = endpoint => crypto.createHash('sha256').update(String(endpoint)).digest('hex').slice(0, 16);

function settings(env) {
  const base = String(env.PUBLIC_URL || (env.RAILWAY_PUBLIC_DOMAIN ? 'https://' + env.RAILWAY_PUBLIC_DOMAIN : '')).trim().replace(/\/+$/, '');
  return {
    on: String(env.PUSH || '').trim() !== '0',
    pub: String(env.VAPID_PUBLIC_KEY || '').trim(),
    priv: String(env.VAPID_PRIVATE_KEY || '').trim(),
    subject: String(env.VAPID_SUBJECT || '').trim() || (/^https:/.test(base) ? base : 'mailto:alerts@big4bot.invalid'),
    batch: Math.max(0, num(env.PUSH_BATCH_S, 30)),
    perHour: Math.max(1, Math.round(num(env.PUSH_MAX_HOUR, 12))),
    minEv: num(env.PUSH_MIN_EV, 10),
    dry: /^(1|true|yes|on)$/i.test(String(env.PUSH_DRY_RUN || '').trim()),
  };
}

// What a phone asked for, cleaned: a Min EV in %, and the books and sports it wants (all of them when it named none).
function clean(o, S) {
  o = o || {};
  const pick = (v, all) => { const a = (Array.isArray(v) ? v : []).map(s => String(s).toLowerCase()).filter(s => all.includes(s)); return a.length ? a : all.slice(); };
  const ev = num(o.minEv, S.minEv);
  return { minEv: Math.min(500, Math.max(-50, ev)), books: pick(o.books, BOOKS), sports: pick(o.sports, SPORTS) };
}

// opts: { env, dir (where the phones and what was sent are kept), log, now, webpush (a stand-in for the checks) }
function create(opts) {
  opts = opts || {};
  const S = settings(opts.env || process.env);
  const log = opts.log || (s => console.log(s));
  const now = opts.now || Date.now;
  const dir = opts.dir || null;
  const file = n => (dir ? path.join(dir, n) : null);
  const read = (n, d) => { try { const f = file(n); return f ? Object.assign(d, JSON.parse(fs.readFileSync(f, 'utf8'))) : d; } catch (_) { return d; } };
  const write = (n, o) => {
    const f = file(n); if (!f) return;
    const tmp = f + '.' + process.pid + '.' + Date.now() + '.tmp';
    fs.writeFile(tmp, JSON.stringify(o), e => { if (e) fs.unlink(tmp, () => {}); else fs.rename(tmp, f, () => {}); });
  };
  let wp = opts.webpush || null;
  if (!wp && S.on) { try { wp = require('web-push'); } catch (e) { log('[push] off: the web-push package is not installed'); } }
  const ready = S.on && !!wp;

  // The keys: the environment's, else the pair kept in the state directory, else a new pair (kept there).
  let keys = null;
  if (ready) {
    if (S.pub && S.priv) keys = { publicKey: S.pub, privateKey: S.priv, from: 'env' };
    else {
      const k = read('push_vapid.json', {});
      if (k.publicKey && k.privateKey) keys = Object.assign(k, { from: 'file' });
      else { keys = Object.assign(wp.generateVAPIDKeys(), { from: 'new' }); write('push_vapid.json', { publicKey: keys.publicKey, privateKey: keys.privateKey }); }
    }
    try { wp.setVapidDetails(S.subject, keys.publicKey, keys.privateKey); } catch (e) { log('[push] off: ' + e.message); keys = null; }
  }
  const on = ready && !!keys;

  // The phones: id -> { sub, name, minEv, books, sports, made, hour: [times sent], held: n not sent for the hour's cap }
  const P = read('push_subs.json', { phones: {} });
  // What each phone was sent: "id|book|row key" -> when. Kept 36 hours.
  const SENT = read('push_sent.json', { slips: {} });
  const saveP = () => write('push_subs.json', P);
  let sentDirty = false;
  const saveSent = () => {
    const t = now();
    for (const [k, at] of Object.entries(SENT.slips)) if (t - at > KEEP_MS) delete SENT.slips[k];
    write('push_sent.json', SENT); sentDirty = false;
  };
  const queue = new Map();   // id -> { rows: [...], timer }
  let pushed = 0, lastError = null;

  // One notification to one phone. A phone the push service says is gone (404, 410) is dropped.
  async function send(id, msg) {
    const ph = P.phones[id];
    if (!ph) return false;
    if (S.dry) { log(`[push dry] ${ph.name || id}: ${msg.title} | ${String(msg.body).split('\n').join(' / ')}`); pushed++; return true; }
    try {
      await wp.sendNotification(ph.sub, JSON.stringify(msg), { TTL: 15 * 60, urgency: 'high', topic: msg.topic });
      pushed++; lastError = null;
      return true;
    } catch (e) {
      const code = e && e.statusCode;
      if (code === 404 || code === 410) { delete P.phones[id]; saveP(); log(`[push] ${ph.name || id}: the phone's subscription is gone (${code}), dropped`); }
      else { lastError = 'push service answered ' + (code || (e && e.name) || 'error') + (e && e.body ? ': ' + String(e.body).replace(/\s+/g, ' ').slice(0, 80) : ''); log(`[push] ${ph.name || id}: not sent (${lastError})`); }
      return false;
    }
  }

  // A slip's line: who and what, then its price and EV ("Jokic 27+ PTS, Murray 22+ PTS · +275 · +14.2%").
  const slipLine = it => `${it.heading} · ${american(it.row.slip_x)} · ${pct(it.row.ev)}`;
  // A tap opens the slip on the site (Max, 12-10: "Clicking notification should open up bet slip in app", then "Not in
  // the Novig app, for example, but to the website"): its book's tab, the slip opened on it and scrolled to
  // (?slip=<board>|<key>: index.html passSlip, nba_scan.html jump). A notification of several opens the best one's.
  const slipPage = it => '/?sport=' + BOOK_TAB[it.book] + (it.board && it.row.key ? '&slip=' + encodeURIComponent(it.board + '|' + it.row.key) : '');
  function message(items, held) {
    items.sort((a, b) => b.row.ev - a.row.ev);
    const top = items[0];
    const url = slipPage(top);
    const more = items.length - 1 + (held || 0);
    if (items.length === 1) {
      const r = top.row, qk = Number(r.qk) || 0;
      return { title: `${pct(r.ev)} EV · ${BOOK_NAME[top.book]} ${SPORT_NAME[top.sport] || ''}`.trim(),
               body: [top.heading, [top.game, american(r.slip_x), qk > 0 ? 'QK ' + qk.toFixed(2) + 'u' : ''].filter(Boolean).join(' · '),
                      held ? `and ${held} more held back this hour` : ''].filter(Boolean).join('\n'),
               url, topic: 'slip' + idOf(top.book + top.row.key).slice(0, 8) };
    }
    return { title: `${items.length} new slips · best ${pct(top.row.ev)} EV`,
             body: items.slice(0, 3).map(i => `${BOOK_NAME[i.book]}: ${slipLine(i)}`).join('\n') + (more > 2 ? `\nand ${more - 2} more` : '') + '\nTap for the best one',
             url, topic: 'newslips' };   // (base64url, so never a length one over a multiple of 4: "batch" was turned away, 12-22)
  }

  function flush(id) {
    const q = queue.get(id); queue.delete(id);
    const ph = P.phones[id];
    if (!q || !ph) return Promise.resolve(false);
    const t = now();
    // Started games are gone by now; what is left goes as one notification, if the hour has room.
    const items = q.rows.filter(i => !(i.row.starts && i.row.starts <= t));
    if (!items.length) return Promise.resolve(false);
    ph.hour = (ph.hour || []).filter(x => t - x < 3600 * 1000);
    if (ph.hour.length >= S.perHour) { ph.held = (ph.held || 0) + items.length; saveP(); log(`[push] ${ph.name || id}: ${items.length} slip(s) held back (${S.perHour} notifications this hour)`); return Promise.resolve(false); }
    const msg = message(items, ph.held || 0);
    ph.hour.push(t); ph.held = 0; saveP();
    return send(id, msg).then(ok => { if (ok) log(`[push] ${ph.name || id}: ${msg.title}`); return ok; });
  }

  // Why a row is not for this phone, or null when it is. Reads only.
  function verdict(ph, id, row, info) {
    if (!row || !(row.slip_x > 1) || !Number.isFinite(row.ev)) return 'no price';
    if (!ph.books.includes(info.book)) return 'book not picked';
    if (!ph.sports.includes(info.sport)) return 'sport not picked';
    if (row.ev * 100 < ph.minEv - 1e-9) return 'under the EV bar';
    if (row.starts && row.starts <= now()) return 'game started';
    if (row.rough) return 'rough fair value';
    if (info.out) return 'player out';
    if (SENT.slips[id + '|' + info.book + '|' + row.key]) return 'already sent';
    // (asked last: it reads the ledger) bet already, at 90% of its QK or more, or flagged (Max, 12-10). Not kept as
    // sent: a slip he has not bet enough of is still pushed later, if it is still over the bar.
    if (typeof info.bet === 'function' ? info.bet() : info.bet) return 'already bet';
    return null;
  }

  // A row a pass priced. info: { book, sport, game, heading, out, wide, bet (true, or a function saying, that it is bet
// already), board (the row's board, for the tap to open the slip on) }
  function consider(row, info) {
    if (!on || !row || !info || info.wide) return;
    const ids = Object.keys(P.phones);
    if (!ids.length) return;
    const t = now();
    for (const id of ids) {
      const ph = P.phones[id];
      if (verdict(ph, id, row, info)) continue;
      SENT.slips[id + '|' + info.book + '|' + row.key] = t; sentDirty = true;
      const item = { row: Object.assign({}, row), book: info.book, board: info.board || '', sport: info.sport, game: info.game || '', heading: info.heading || String(row.label || '') };
      let q = queue.get(id);
      if (!q) { q = { rows: [] }; queue.set(id, q); q.timer = setTimeout(() => flush(id), S.batch * 1000); if (q.timer.unref) q.timer.unref(); }
      const same = q.rows.findIndex(i => i.book === item.book && i.row.key === row.key);
      if (same >= 0) q.rows[same] = item; else q.rows.push(item);
    }
    if (sentDirty) saveSent();
  }

  // A parlay people are piling into on Kalshi (server.js nvParlayPush; Max, 12-31): not a slip we price, so no EV bar.
  // Once per key to each phone that has Kalshi picked, at most `max` of them an hour, inside the phone's own hour cap.
  // always: one the person asked for by name (a followed bettor's), past both hourly limits and counted in neither, so a busy hour of other alerts can't keep it back.
  async function tell(key, msg, max, always) {
    if (!on) return 0;
    const t = now(); let n = 0;
    for (const id of Object.keys(P.phones)) {
      const ph = P.phones[id], k = id + (always ? '|follow|' : '|parlay|') + key;
      if (!ph.books.includes('kalshi') || SENT.slips[k]) continue;
      ph.hour = (ph.hour || []).filter(x => t - x < 3600 * 1000);
      const mine = Object.entries(SENT.slips).filter(([s, at]) => s.startsWith(id + '|parlay|') && t - at < 3600 * 1000).length;
      if (!always && (mine >= max || ph.hour.length >= S.perHour)) continue;
      SENT.slips[k] = t; saveSent();
      if (await send(id, msg)) { n++; if (!always) ph.hour.push(t); saveP(); log(`[push] ${ph.name || id}: ${msg.title}`); }
    }
    return n;
  }

  // A phone switching alerts on, or changing its bar. sub: the browser's PushSubscription as JSON.
  function subscribe(sub, o, who) {
    if (!on) throw new Error('phone alerts are off on the server');
    if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) throw new Error('not a push subscription');
    const id = idOf(sub.endpoint), was = P.phones[id];
    P.phones[id] = Object.assign({ made: now(), hour: [], held: 0 }, was || {}, clean(o, S),
      { sub: { endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) } },
        name: String((who && who.name) || (was && was.name) || o.device || 'phone').slice(0, 40) });
    saveP();
    if (!was) log(`[push] ${P.phones[id].name}: alerts on (Min EV ${P.phones[id].minEv}%, ${P.phones[id].books.join('/')}, ${P.phones[id].sports.join('/')})`);
    return mine(sub.endpoint);
  }
  function unsubscribe(endpoint) {
    const id = idOf(endpoint), had = !!P.phones[id];
    if (had) { log(`[push] ${P.phones[id].name || id}: alerts off`); delete P.phones[id]; queue.delete(id); saveP(); }
    return { ok: true, had };
  }
  // A phone's own settings, or null when it has none.
  function mine(endpoint) {
    const ph = P.phones[idOf(endpoint)];
    return ph ? { on: true, minEv: ph.minEv, books: ph.books, sports: ph.sports, name: ph.name } : null;
  }
  async function test(endpoint) {
    const id = idOf(endpoint);
    if (!P.phones[id]) throw new Error('this phone has no alerts on');
    const ok = await send(id, { title: 'Big4Bot alerts are on', body: `You'll get slips at ${pct(P.phones[id].minEv / 100)} EV or better here.`, url: '/?sport=scanctl', topic: 'test' });
    if (!ok) throw new Error(lastError || 'the push service refused it');
    return { ok: true };
  }

  const status = () => ({ on, keys: keys ? keys.from : null, phones: Object.keys(P.phones).length, batch: S.batch, perHour: S.perHour, pushed, lastError });
  return { S, on, publicKey: () => (keys ? keys.publicKey : null), consider, tell, subscribe, unsubscribe, mine, test, status, verdict,
           flush: id => flush(id), flushAll: () => Promise.all([...queue.keys()].map(flush)), BOOKS, SPORTS };
}

module.exports = { create, settings, clean, idOf, BOOKS, SPORTS };
