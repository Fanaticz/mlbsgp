// The Bet buttons' queue (Max, 12-4: "Can we add the ability to queue taking bets for poly and Kalshi? Why can't
// they do it at the same time"). Used by the scan boards (nba_scan.html) and Compare (best.html).
//
// One lane a book. Kalshi's bets are placed one after another, Polymarket's one after another, and the two lanes run
// at the same time. Before this each page had one switch for every Bet button, so while a Kalshi bet was out (up to
// 60 seconds) a press on a Polymarket button did nothing at all, and the other way round. The server never needed
// that: it keeps one bet at a time per book and account (NV_KBET_BUSY, NV_PBET_BUSY in server.js), because each bet is
// read back off the account's position, and its two books' locks are separate.
//
// A press on a book that is busy queues the bet behind the one being placed. A press on a queued slip takes it out.
// The queue lives on the page: a reload or leaving the page drops what is still queued (a bet already sent goes on).
//
// BetQueue.make(onChange) -> { add, state, ahead, cancel, waiting }
//   add(book, id, go)  queue go() (an async function) on the book's lane. false if the slip id is already queued or
//                      being placed; else how many bets are ahead of it on that lane (0: it is placed now).
//   state(id)          "running", "queued" or null.   ahead(id): bets ahead of a queued slip (as add() said).
//   cancel(id)         take a queued slip out (true). One being placed can't be taken back (false).
//   waiting()          how many are queued, not yet sent.
// BetQueue.post(url, init, { onWait, wait, every, fetch }) -> { ok, status, j }
//   fetch, and on the server's 429 "another bet is being placed" (busy: true: another tab or device is placing one on
//   the same book and account) wait and ask again, every 3 seconds for up to 90 (the server gives a bet 60 or 75
//   seconds). Nothing is placed by a 429, so asking again is safe. Any other answer is returned as it is.
(function (root) {
  function make(onChange) {
    var lanes = {}, where = {};   // book -> { run: id or null, wait: [{ id, go }] }; id -> book
    var lane = function (b) { return lanes[b] || (lanes[b] = { run: null, wait: [] }); };
    var changed = function () { if (onChange) { try { onChange(); } catch (_) { /* the page's own trouble */ } } };
    function pump(b) {
      var L = lane(b);
      if (L.run != null || !L.wait.length) return;
      var j = L.wait.shift();
      L.run = j.id;
      changed();
      // go() runs after add() returns, so the page has said "placing" or "queued" first
      Promise.resolve().then(j.go).catch(function () { /* go() says its own errors */ })
        .then(function () { L.run = null; delete where[j.id]; changed(); pump(b); });
    }
    return {
      add: function (book, id, go) {
        if (where[id]) return false;
        where[id] = book;
        var L = lane(book), n = (L.run != null ? 1 : 0) + L.wait.length;
        L.wait.push({ id: id, go: go });
        pump(book);
        return n;
      },
      state: function (id) {
        var b = where[id];
        return !b ? null : lanes[b].run === id ? "running" : "queued";
      },
      ahead: function (id) {
        var b = where[id];
        if (!b || lanes[b].run === id) return 0;
        var L = lanes[b], i = L.wait.findIndex(function (w) { return w.id === id; });
        return i < 0 ? 0 : (L.run != null ? 1 : 0) + i;
      },
      cancel: function (id) {
        var b = where[id];
        if (!b || lanes[b].run === id) return false;
        var L = lanes[b], i = L.wait.findIndex(function (w) { return w.id === id; });
        if (i < 0) return false;
        L.wait.splice(i, 1);
        delete where[id];
        changed();
        return true;
      },
      waiting: function () { return Object.keys(lanes).reduce(function (t, b) { return t + lanes[b].wait.length; }, 0); }
    };
  }
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  async function post(url, init, opt) {
    opt = opt || {};
    var f = opt.fetch || root.fetch.bind(root), until = Date.now() + (opt.wait || 90000);
    for (;;) {
      var r = await f(url, init), j = await r.json().catch(function () { return {}; });
      if (r.status === 429 && j && j.busy && Date.now() < until) {
        if (opt.onWait) opt.onWait();
        await sleep(opt.every || 3000);
        continue;
      }
      return { ok: r.ok, status: r.status, j: j || {} };
    }
  }
  var api = { make: make, post: post };
  root.BetQueue = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
