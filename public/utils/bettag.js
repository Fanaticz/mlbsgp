// A bet's tag, Scanner, Whale or Other, on My bets and Bet history (Max, 1-1: "Can we tag plays? Scanner, whale and other?").
// The server puts one on each bet by a rule (betTags.js); a tap on it opens the three, and the one tapped is kept.
//   betTag.chip(b)          the tag's button, b.tag and b.tagBy as the server sends them
//   betTag.picking(b)      whether its three are up: then the page puts chip(b) on a line of its own
//   betTag.on(root, save, draw)   the taps: save(id, tag) keeps one, draw() draws the page again
//   betTag.NAMES            { scanner: "Scanner", ... }
(function () {
  var NAMES = { scanner: "Scanner", whale: "Whale", other: "Other" }, open = null;
  var css = "button.btag{font-weight:700;font-size:10.5px;line-height:16px;font-family:inherit;height:auto!important;border:0;border-radius:4px;padding:0 6px!important;margin:0;vertical-align:1px;cursor:pointer;flex:none;position:relative;letter-spacing:.02em;white-space:nowrap}" +
    ".btag::after{content:'';position:absolute;inset:-9px -5px}" +   // (a finger's room round a small button)
    ".btag.scanner{background:#1f4a3a;color:#a9efcb}.btag.whale{background:#24477a;color:#c9e0ff}.btag.other{background:#3d4653;color:#dbe1e8}" +
    ".btagpick{display:flex;gap:8px;margin:7px 0 4px}.btagpick button.btag{font-size:13px;line-height:28px;padding:0 13px!important;border-radius:7px}.btagpick .btag::after{inset:-5px -3px}.btagpick .btag:not(.on){opacity:.55}.btagpick .btag.on{box-shadow:0 0 0 1.5px currentColor}";
  var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  var e = function (s) { return String(s === undefined || s === null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var WHY = { hand: "You set this. Tap to change.", copy: "Bought with Copy bet on Whale Watcher. Tap to change.", auto: "Set by the app. Tap to change." };
  function chip(b) {
    if (!b || !NAMES[b.tag] || !b.id) return "";
    if (open !== String(b.id)) return '<button type="button" class="btag ' + b.tag + '" data-btag="' + e(b.id) + '" title="' + e(WHY[b.tagBy] || WHY.auto) + '">' + NAMES[b.tag] + "</button>";
    return '<span class="btagpick">' + Object.keys(NAMES).map(function (k) { return '<button type="button" class="btag ' + k + (k === b.tag ? " on" : "") + '" aria-pressed="' + (k === b.tag) + '" data-btag="' + e(b.id) + '" data-to="' + k + '">' + NAMES[k] + "</button>"; }).join("") + "</span>";
  }
  // The three stand on a line of their own under the bet's name: chip(b) there only while they are up
  function picking(b) { return !!b && open === String(b.id); }
  // draw: the page drawn again (the three shown or put away)
  function on(root, save, draw) {
    root.addEventListener("click", function (ev) {
      var t = ev.target.closest && ev.target.closest("[data-btag]");
      if (!t) return;
      ev.stopPropagation(); ev.preventDefault();
      var id = t.dataset.btag, to = t.dataset.to;
      if (!to) { open = id; draw(); return; }
      open = null;
      if (t.classList.contains("on")) { draw(); return; }
      save(id, to);
    }, true);   // (before the card's own tap, which opens it)
  }
  window.betTag = { NAMES: NAMES, chip: chip, picking: picking, on: on };
})();
