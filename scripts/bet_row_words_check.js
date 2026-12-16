// A bet's row under a player's card worded as the card's slips are: no player's name, the slips' order
// (utils/legtext.js legTextOn; Max, 12-16: "Worded weird"). No network, no server. Last line PASS.
global.window = {};
require("../public/utils/legtext.js");
const f = window.legTextOn;
let bad = 0;
const t = (got, want, what) => { const ok = got === want; if (!ok) bad++; console.log((ok ? "ok   " : "FAIL ") + what + ": " + got + (ok ? "" : "  (want " + want + ")")); };
t(f("Khaman Maluach 2+ AST · Khaman Maluach 5+ PTS", "Khaman Maluach"), "5+ PTS · 2+ AST", "Maluach's Kalshi bet, as his slips read");
t(f("Nikola Jokić over 9.5 assists · Nikola Jokić under 25.5 points", "Nikola Jokic"), "U25.5 PTS · 10+ AST", "a name with an accent, a bet's own words");
t(f("Jokic 10+ AST · Jamal Murray U6.5 AST", "Jamal Murray"), "Jokic 10+ AST · U6.5 AST", "a teammate's leg keeps his name, first");
t(f("James Harden 20+ PTS · LeBron James 5+ AST", "LeBron James"), "James Harden 20+ PTS · 5+ AST", "a first name that is the card's last name is not cut");
t(f("Falcons ML · o44.5", "Falcons @ Browns"), "Falcons ML · o44.5", "a game's card: as before");
t(f("Murray 25+ PTS · Jokic 10+ AST", "Jamal Murray + Nikola Jokic"), window.legText("Murray 25+ PTS · Jokic 10+ AST"), "a two-player card: as before");
console.log(bad ? "FAIL (" + bad + ")" : "ALL BET ROW WORDS CHECKS PASS");
