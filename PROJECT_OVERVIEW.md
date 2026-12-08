# Project overview

The longer tour of the repo, written to stand on its own, so it can also be pasted into a Claude Chat project as
background. `CLAUDE.md` has the short map, the checks and the house rules. `CHANGES.md` has the why behind each
piece. It is long: search it by board key, file or date.

Refreshed 2026-12-04. Code is cited by function name, not line number: `server.js` and `public/index.html` move
too fast for line numbers to stay right.

---

## 1. What it is

A private tool that finds +EV parlays and tracks the bets made on them. One Express server, plain HTML pages, and
Python scripts that the server runs as child processes.

**Sports:** NBA (the deepest), NFL, NHL, college basketball (CBB), college football (CFB), soccer, tennis.
(MLB, where the tool began, and DraftKings were taken out 12-8.)

**Where a slip is priced:**

| Book | How its price is read | Script |
| --- | --- | --- |
| Novig (exchange) | Its public parlay quote, after its 10% parlay fee. One quote a second, one bucket for the whole server (`NOVIG_QUOTE_BURST` / `NOVIG_QUOTE_RATE`). | `scan.py`, `novig.py` |
| Kalshi | Kalshi combos (RFQ), signed with the owner's key or a group member's. Bet button buys. | `scan_kalshi.py` |
| Polymarket US | Polymarket combos (RFQ). Each row also shows Novig's, and optionally Kalshi's, price. Bet button buys. | `scan_polymarket.py` |
| ProphetX | Its website's public parlay quote, less ProphetX's published parlay fee (`slip_x`). NBA, NFL and NHL; NFL needs no key. | `scan_prophetx.py` |

All scanner scripts live in `.claude/skills/nba-sgp-fv/`. The folder is named after the skill it started as.

**Bet tracking:** each person's ledger (`bet_ledger.json` on the volume, copied to Postgres) is filled from:
- Pikkit's sync, for books Pikkit links;
- the Kalshi and Polymarket accounts' own history and settlements;
- the Bet buttons;
- notes typed by hand.

Slips are graded off box scores (`boxScores.js`). The pages are My bets (`open_bets.html`) and Bet history
(`bet_review.html`).

**Kalshi group:** members join from an invite with their own Kalshi key, and optionally a Polymarket key. The
group shares the scan boards: a pass is split across everyone's keys, and the boards only grow. Each person bets
on their own account and has their own ledger and Pikkit. Plan and routes: `docs/kalshi_group_plan.md`. With no
member, everything behaves as before the group.

---

## 2. Pages (`public/`)

| Page | What it shows |
| --- | --- |
| `nba_scan.html` — "Novig SGP Scanner" | Every scan board, one tab each: All, NBA, NBA Ladder, NBA Team, NBA Stl + Blk, NFL, NFL Ladder, NHL, NHL Lines, Soccer, CFB, CBB, ProphetX NBA/NFL/NHL, Kalshi NBA/NFL/CBB/CFB/NHL/Soccer (and sub-boards), Polymarket NBA/NFL/CBB, DK NBA. Fetch, game picker, ↻ re-quote, Bet buttons. |
| `scanner.html` — "Scanner" | Auto-scan: which books and sports run on a cycle, and their status. Novig's live feed status. |
| `best.html` — "Compare" | One sport's slips side by side across books, with one Fetch for all of them. NBA, NFL, CBB, NHL. |
| `open_bets.html` / `bet_review.html` | My bets (open), Bet history (settled, by book and sport, with the EV that was shown). |
| `kalshi_group.html` | Members, invites, each key's weekly budget. |
| `index.html` — "Big4Bot" | The tab bar. Each tab is one of the pages here, in a frame. |
| `nba.html`, `nba_teammates.html`, `nba_quarters.html`, `nfl.html`, `nhl.html` | Correlation and model viewers: NBA points correlations, teammates, quarter splits, NFL receiving, NHL skaters. |

The scanner answers only to the passcode in `NOVIG_SCAN_KEY`. The Kalshi boards and Bet buttons answer only to
`KALSHI_TAB_KEY`, or to a group member's own passcode.

---

## 3. How a scan runs

1. A Fetch (or Auto-scan's cycle, or Compare) asks `server.js` for a board, e.g. `kalshinba3` or `pxnfl`.
   `NV_PY_LEAGUE` maps the board to its sport, and `NV_OWN_SCRIPT` to its script (default `scan.py`).
2. The server starts the script with `--json --league … [--kind …] [--events …] [--shard i/n]`. With a Kalshi group
   member, it starts one per pooled key, each on its own slice of the games.
3. The script builds the candidate slips, prices each leg's fair value, asks the book for the slip's price, and
   prints one JSON line per row as quotes land.
4. The server puts the rows on the board (`NV_BOARDS`, saved to `novig_scan_boards.json` on the volume). It also
   writes each reading to Postgres (`scanDb.js`) and sends Discord alerts for the plays that pass the rules
   (`novigAlerts.js`).
5. The page polls the board, filters by min EV, and offers ↻ (re-quote one slip) and Bet.

Board rules differ on purpose. Search `CHANGES.md` for a board's key before changing one. Examples:
- which boards are Fetch only and which are in Auto-scan;
- the 30% leg floor on some Kalshi NBA boards (25% for a double-double leg);
- which books carry which sport.

---

## 4. Pricing (scanners)

`price.py` (the CLI is also the `/nba-sgp-fv` skill) and `scan.py`'s docstring are the reference.

**Leg fair value.**
- Novig's book at the leg's line, devigged worst case: the lowest of multiplicative, additive, power and Shin
  (`novig.py`).
- If that line is missing or wider than `--novig-spread`, the nearest tight line is used, shifted with the
  player's game-log spread (normal for points, normal + count model for threes).
- Where Kalshi lists the same line, the tighter of the two books is used.
- `sharp.py` blends in sportsbooks' two-way prices from Pikkit and Pinnacle, so the exchanges leaning one way get
  caught.
- ProphetX legs also use ProphetX's own best offers both ways.
- Soccer legs are priced off Pinnacle.

**Correlation.**
- Each player's r between two stats is fitted on his game logs.
- It is shrunk toward a role prior (`shrunk_r`, `role_prior`).
- Teammates, NFL stacks, NHL linemates and prop-with-game-line pairs have their own league-wide tables in
  `public/data/*_correlations.json`, rebuilt daily.

**Joint chance.** A Gaussian copula on the legs' quantiles:
- `sgp.joint` for two legs (in `.claude/skills/nba-ast-pts-sgp/sgp.py`);
- `tri_joint` / `quad_joint` for three and four legs (numerical integration);
- `mc_joint` for more legs (Monte Carlo);
- Unders by inclusion-exclusion (`hit_all`).

Double-doubles use Novig's own market where it is tight. Otherwise they are built from the 10+ points, rebounds and
assists lines (`dd.py`, the `dd_*` functions).

**Output.**
- EV% = `p_joint × payout − 1`.
- Stake = quarter Kelly in $250 units.
- The tennis model is separate: `.claude/skills/novig-tennis-scan/tennis.py`, a score model fitted to Pinnacle's
  no-vig lines.

---

## 5. Data refresh

`.github/workflows/refresh-data.yml` runs daily at 11:00 UTC and pushes to `main` with `[skip ci]`. It:
- refreshes NBA correlations, quarters, teammate logs, and game-line correlations;
- refreshes CBB game-line correlations;
- refreshes NFL receiving, stack, game-line and teammate correlations (nflverse);
- refreshes NHL skater logs and correlations (ESPN on top of the MoneyPuck seed).

Each fetch step carries on past a failure. Every script writes through `scripts/_write.py`, so an unchanged file
makes no commit. A Python script that doesn't parse stops the run.

---

## 6. Deploy and state

- Railway builds `main` with `nixpacks.toml`: Node 20, Python 3.11 and `requirements.txt`. The `Dockerfile` is an
  alternative.
- State that must outlive a redeploy is kept in `NBA_DATA_DIR`, else `/data/nba`, else the temp dir. That covers
  the boards, ledgers, the Bet button's off switch, the group vault and alerts already sent. Mount a volume at `/data`. The boot log says whether it is one.
- Postgres (`DATABASE_URL`) holds every bet, every slip priced and every reading of it (`bets`, `slips`, `scans`,
  the `scan_ev` view), so a lost volume loses no history.
- Each feature is switched on by its environment variables (list in `CLAUDE.md`). With them unset, that feature
  is off and the rest runs.
