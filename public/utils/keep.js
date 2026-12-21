/* The two passcodes kept on the phone through a close of the Home Screen app (Max, 12-21: "I closed the app and
   it's asking for my pw again now"). The pages keep them in localStorage (nbaScanKey, nbaScanKalshiKey), and an
   iPhone's Home Screen app can come back with that empty. So they are kept a second way too: a cookie of 400 days
   (b4keep). The tab bar page (index.html) loads this in its head, before any tab's frame:
   - at the start, and each time the app comes back on screen, a passcode missing from localStorage is put back
     from the cookie;
   - a passcode a page writes is written to the cookie too (every few seconds, and when the app is put away);
   - a passcode a page forgets (the server said it was wrong: removeItem in a tab's frame, which this page hears as
     a storage event) is taken out of the cookie, so it is never put back to be tried again. localStorage emptied by
     the phone sends no such event, so that never empties the cookie.
   It asks the browser to keep this site's storage (navigator.storage.persist) as well. */
(function () {
  var NAMES = ['nbaScanKey', 'nbaScanKalshiKey'], CK = 'b4keep', AGE = 400 * 24 * 3600;
  function cookieGet() {
    try {
      var m = document.cookie.match(/(?:^|;\s*)b4keep=([^;]*)/);
      var j = m ? JSON.parse(decodeURIComponent(m[1])) : null;
      return j && typeof j === 'object' ? j : {};
    } catch (_) { return {}; }
  }
  var last = null;
  function cookieSet(o) {
    var s = JSON.stringify(o);
    if (s === last) return;
    last = s;
    try {
      var has = NAMES.some(function (n) { return o[n]; });
      var sec = location.protocol === 'https:' ? '; Secure' : '';
      document.cookie = CK + '=' + (has ? encodeURIComponent(s) : '') + '; Path=/; Max-Age=' + (has ? AGE : 0) + '; SameSite=Strict' + sec;
    } catch (_) {}
  }
  function lsGet(n) { try { return localStorage.getItem(n) || ''; } catch (_) { return ''; } }
  // Put back what localStorage lost.
  function restore() {
    var kept = cookieGet();
    NAMES.forEach(function (n) { if (!lsGet(n) && kept[n]) try { localStorage.setItem(n, String(kept[n])); } catch (_) {} });
  }
  // The cookie takes each passcode localStorage has (never drops one for being missing there).
  function save() {
    var o = cookieGet(), now = {};
    NAMES.forEach(function (n) { var v = lsGet(n) || o[n]; if (v) now[n] = v; });
    cookieSet(now);
  }
  restore();
  last = JSON.stringify(cookieGet());
  save();
  setInterval(save, 3000);
  window.addEventListener('storage', function (e) {
    if (NAMES.indexOf(e.key) < 0) return;
    if (e.newValue) return save();
    var o = cookieGet(); delete o[e.key]; cookieSet(o);   // a page forgot it on purpose
  });
  document.addEventListener('visibilitychange', function () { if (document.hidden) save(); else restore(); });
  window.addEventListener('pagehide', save);
  window.addEventListener('pageshow', restore);
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); } catch (_) {}
})();
