// The owner's second Kalshi account on the Bet button (Max, 12-6: "my wife wants me to set up her on the scanner too
// ... a button that says Wife at the top and a toggle it on and then can place a bet that way. Just Kalshi. I don't
// want to ever scan with it"). The server says whether there is one (GET /api/nba/kalshi-alt, the owner's passcode
// only) and its name; the button then shows in the page's header. On: a Kalshi Bet press is sent with X-Kalshi-As
// and is bought on that account. Nothing else changes: the scans, the prices, the positions and My bets stay the
// owner's. It is off again at every load of the page, so a bet is never hers by a switch left on yesterday.
(function () {
  const A = { name: "", id: "", on: false, change: null };
  let asked = "", btn = null;
  function draw() {
    if (!A.name) { if (btn) btn.style.display = "none"; return; }
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button"; btn.id = "kaltBtn";
      btn.onclick = A.flip;
      (document.querySelector("header") || document.body).appendChild(btn);
    }
    btn.style.cssText = "display:inline-block;margin-top:6px;padding:6px 14px;border-radius:6px;font:inherit;font-weight:600;cursor:pointer;" +
      (A.on ? "background:#b4361f;color:#fff;border:1px solid #e0573d;" : "background:transparent;color:inherit;border:1px solid #556;");
    btn.textContent = A.on ? A.name + ": ON · Kalshi bets go to " + A.name + "’s account" : A.name;
    btn.title = A.on ? "On: a Bet on Kalshi is bought on " + A.name + "’s Kalshi account, at the slip’s whole QK $. Press to go back to your own."
      : "Press to place Kalshi bets on " + A.name + "’s account. Scans, prices and positions stay your own.";
  }
  // The switch itself: the header's button and the slip page's (A.small) both press this.
  A.flip = () => { A.on = !A.on; draw(); if (A.change) A.change(); };
  // The same switch in a slip's own page on a phone, at the right of its Back bar (Max, 12-10: "Add wife button
  // here", circled beside Back): the page covers the header, so its button was out of reach while a slip was open.
  // Short, as the bar is narrow: the name, and "ON" in red while it is on. Nothing without a second account.
  A.small = () => !A.name ? "" :
    `<button type="button" class="kalt${A.on ? " on" : ""}" data-kalt="1" title="${A.on ? "On: a Bet on Kalshi is bought on " + A.name + "’s Kalshi account. Press to go back to your own." : "Press to place Kalshi bets on " + A.name + "’s account. Scans, prices and positions stay your own."}">${A.name}${A.on ? ": ON" : ""}</button>`;
  // Asked once a passcode (the poll calls this every time).
  A.load = async (key, kkey) => {
    if (!key || !kkey) { asked = ""; A.name = ""; A.on = false; return draw(); }
    if (asked === kkey) return;
    asked = kkey;
    try {
      const j = await (await fetch("/api/nba/kalshi-alt", { cache: "no-store", headers: { "X-Scan-Key": key, "X-Kalshi-Key": kkey } })).json();
      A.name = (j && j.name) || ""; A.id = (j && j.id) || "";
    } catch (_) { asked = ""; }
    if (!A.name) A.on = false;
    draw();
  };
  // A Kalshi Bet press's headers.
  A.head = H => (A.on && A.id ? Object.assign({}, H, { "X-Kalshi-As": A.id }) : H);
  window.KALT = A;
})();
