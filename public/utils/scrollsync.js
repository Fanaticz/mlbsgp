// A board that got shorter while its foot was on the screen (Max, 12-26, "Weird glitch": the Kalshi tab with a white
// block between its last card and the tabs, then a slip's pop-up standing 115px too high, its top and ✕ off the screen
// and the list showing under it). 115px is the height of the one slip row opened in that list. Read off the screenshots,
// not reproduced: the row folded away, the page was that much shorter, and the iPhone kept showing it at the old scroll
// place, past its new end, while the page's own scroll place was right. What is pinned to the screen (#sheet) is put by
// the page's own number, so it sat too high by the difference.
// The same on the Novig tab four minutes later ("Can't scroll"): five folded cards, all of which fit, held 131px too
// high with the toolbar cut off, and a page that fits can't be swiped back down.
// A scroll made by the page makes the iPhone take the page's place again, and one to where it already is does nothing.
// So: one px up and back, when the page has got shorter and is at its end, when a box is left (the keyboard going) and
// when a slip opens or closes (slipview.js sheetDraw). Phones only, in a tab's frame only (index.html holds its own page
// at the top: pinTop). Not while a finger is on the screen or a box is typed in: after it.
(function () {
  if (window.parent === window) return;
  var phone = function () { return !!window.matchMedia && window.matchMedia('(max-width:760px)').matches; };
  var touching = false, owed = false, busy = false;
  var typing = function () { var a = document.activeElement;
    return !!a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !/^(button|checkbox|radio|submit)$/i.test(a.type || ''); };
  var end = function () { return document.documentElement.scrollHeight - window.innerHeight; };
  var go = function (y) { window.scrollTo({ left: window.scrollX, top: y, behavior: 'instant' }); };
  function sync() {
    if (!phone() || busy) return;
    if (touching || typing()) { owed = true; return; }
    owed = false;
    var root = document.documentElement, y = Math.max(0, Math.min(window.scrollY, end())), pad = '';
    // a page with nothing to scroll has no px to give: made 2px taller for the moment it takes
    var flat = end() < 1;
    if (flat) { pad = root.style.minHeight; root.style.minHeight = (window.innerHeight + 2) + 'px'; }
    busy = true;
    var to = y >= 1 ? y - 1 : 1;
    go(to);
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      if (Math.abs(window.scrollY - to) < 2) go(y);   // (scrolled on by hand meanwhile: left there)
      if (flat) root.style.minHeight = pad;
      busy = false;
    }); });
  }
  // now, and once more when the phone's own scrolling has settled
  function soon() { sync(); setTimeout(sync, 400); }
  var atEnd = function () { return window.scrollY >= end() - 2; };
  document.addEventListener('touchstart', function () { touching = true; }, { passive: true });
  ['touchend', 'touchcancel'].forEach(function (t) { document.addEventListener(t, function (e) {
    touching = !!(e.touches && e.touches.length);
    if (!touching && owed) setTimeout(sync, 60);
    else if (!touching && end() < 1) setTimeout(sync, 400);   // nothing to scroll: a swipe can't free a page left too high, so this does
  }, { passive: true }); });
  document.addEventListener('focusout', function () { setTimeout(function () { if (owed || atEnd()) sync(); }, 400); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) soon(); });
  var was = 0;
  function watch() {
    if (!window.ResizeObserver || !document.body) return;
    new ResizeObserver(function () {
      var h = document.body.offsetHeight, less = h < was - 1; was = h;
      if (less && atEnd()) soon();
    }).observe(document.body);
  }
  if (document.body) watch(); else document.addEventListener('DOMContentLoaded', watch);
  window.scrollSync = soon;
})();
