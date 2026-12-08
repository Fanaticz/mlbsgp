// Small helpers the Compare page (best.html) and the scanner's book tabs (nba_scan.html) both use.
// Plain script, no modules: load it before the page's own script. Each name is declared here only.

// A phone: its links open the apps, not the sites.
const PHONE = /iphone|ipad|ipod|android/i.test(navigator.userAgent);

// A percent with its sign: "+4.5%".
const pct = v => (v >= 0 ? "+" : "−") + Math.abs(100 * v).toFixed(1) + "%";
// Dollars, to the cent, with commas.
const usd = v => "$" + (Math.round(v * 100) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 });
// A time of day, and the same with its weekday ("" with no time).
const clock = ms => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const tip = ms => ms ? new Date(ms).toLocaleDateString([], { weekday: "short" }) + " " + clock(ms) : "";

// A name with no accents, lower case, letters and single spaces only: for matching one book's words to another's.
const plain = v => String(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
// A position is on a card when every name of the card is in its title: a two-player card's name ("Dylan Holloway +
// Robert Thomas") is never in Kalshi's words for the combo whole, and its bets were counted nowhere (Max, 12-4).
const inTitle = (x, who) => { const t = plain(x.title || ""), ws = String(who || "").split("+").map(plain).filter(Boolean); return ws.length > 0 && ws.every(w => t.includes(w)); };
// A slip's legs as one key, whatever their order.
const legKey = legs => legs.map(L => `${L.id}:${L.side}`).sort().join("|");
// The slip's fair chance: a book's EV is fairP x its price - 1.
const fairP = c => (c.j > 0 && c.j < 1 ? c.j : c.fair_x > 1 ? 1 / c.fair_x : null);

// ProphetX's add-to-slip link (Max, 12-2: ProphetX links don't work). prophetx.co's own code (its web bundle,
// read 12-2) reads ?action=addtobetslip&line_ids=<market line ids>&partner_id=<code>, needs a partner_id, looks
// each line up and puts it on the trade slip. That page is a "better on your phone" wall on a phone (Max, 12-3),
// and the app does not take prophetx.co links there, so a phone gets the app's own link instead: ProphetX's
// OneLink, app.prophetx.co/E5Yi (its web bundle's oneLinkUrl, read 12-3), whose apple-app-site-association gives
// /E5Yi/* to the app. The app reads deep_link_value=addtobetslip, deep_link_sub1 = partner, deep_link_sub2 = line
// ids, as the site does; pid sends a phone without the app to the store.
const pxUrl = ids => !(Array.isArray(ids) && ids.length && ids.every(i => /^[0-9A-Za-z-]{8,64}$/.test(i || ""))) ? "" :
  PHONE ? "https://app.prophetx.co/E5Yi/?pid=ProphetX&deep_link_value=addtobetslip&deep_link_sub1=ProphetX&deep_link_sub2=" + ids.map(encodeURIComponent).join(",") :
  "https://www.prophetx.co/?action=addtobetslip&line_ids=" + ids.map(encodeURIComponent).join(",") + "&partner_id=ProphetX";
