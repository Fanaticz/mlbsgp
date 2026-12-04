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

**Sports:** NBA (the deepest), NFL, NHL, MLB, college basketball (CBB), college football (CFB), soccer, tennis,
the World Cup.

**Where a slip is priced:**

| Book | How its price is read | Script |
| --- | --- | --- |
| Novig (exchange) | Its public parlay quote, after its 10% parlay fee. One quote a second, one bucket for the whole server (`NOVIG_QUOTE_BURST` / `NOVIG_QUOTE_RATE`). | `scan.py`, `novig.py` |
| Kalshi | Kalshi combos (RFQ), signed with the owner's key or a group member's. Bet button buys. | `scan_kalshi.py` |
| Polymarket US | Polymarket combos (RFQ). Each row also shows Novig's, and optionally Kalshi's, price. Bet button buys. | `scan_polymarket.py` |
| ProphetX | Its website's public parlay quote, less ProphetX's published parlay fee (`slip_x`). NBA, NFL and NHL; NFL needs no key. | `scan_prophetx.py` |
| DraftKings | `calculateBets` through `curl_cffi` TLS impersonation. Akamai blocks datacenter IPs, so it works best from home (`LOCAL_RUN.md`). | `dk_api.py`, `scan_dk.py` |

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
| `index.html` — "Big4Bot" | The original MLB tool (pitcher SGP +EV, teammate SGP +EV, screenshot OCR, DK pricing). Also the NBA EV tab, soccer, tennis and World Cup tabs, and links to the pages below. |
| `nba.html`, `nba_teammates.html`, `nba_quarters.html`, `nba_dunk.html`, `nfl.html`, `nhl.html` | Correlation and model viewers: NBA points correlations, teammates, quarter splits, first dunk, NFL receiving, NHL skaters. |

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

## 5. MLB (the original tool, `index.html`)

**Data.** Box-score `.xlsx` files for 2023–2025, and the 2026 feed with ESPN's supplement
(`scripts/fetch_espn_2026_pitchers.py` → `espn-2026-pitcher-supplement.json`), are built into `public/data/` by:
- `build_pitcher_data.py`: starters only, slim per-start rows in `pitchers_YYYY.json` and `manifest.json`;
- `build_aggregates.py`: per pitcher, weighted Pearson on 0/1 leg-hit indicators for pairs and triples (binary
  phi), plus `raw_corr` for the display-only Margin column. Pooled schemes: `dyn_1_3`, `dyn_4_8`, `dyn_9_15`,
  `dyn_16plus`, `static` and `unweighted`. The scheme is chosen by the pitcher's 2026 sample;
- `build_teammate_aggregates.py`: batter pairs by team with slot-pair baselines (`slot_pair_baselines.json`), and
  HRR = H + R + RBI.

`combo_spec.json` whitelists the legal DK pitcher combos: 166 pairs and 690 triples.

**Math** (`index.html`, `public/utils/sgpMath.js`):
- `resolveR` reads binary phi, not r_margin. `resolveRMargin` / `resolveRBinary` are for display.
- Shrinkage (`_blendWeights`): `w = n_eff / (n_eff + K)`.
  - Pairs: `K_2WAY = 25`, with a floor of `BLEND_MIN_STARTS = 5`. Below the floor, the global prior is used.
  - Triples (`resolveAll3`): `K_3WAY = 80`, with a floor of 15.
  - `n_eff` comes from `computeNEff`: a lag-1 autocorrelation and seasons-spanned penalty.
- `jointFrechet(pa, pb, r)` blends linearly from independence toward the upper (r ≥ 0) or lower (r < 0) Fréchet
  bound.
- `evComputeCombo` sums the pairwise log-ratios `log(p_ab) − log(p_a·p_b)` onto the independent joint, then gives
  EV% and Kelly against DK's decimal price.
- With DK unreachable, it runs in FV-only mode (`fvFallback.js`).

**NBA EV tab** (`public/utils/nbaEvTab.js`): the same Fréchet pipeline, with correlations uploaded at runtime to
the volume (`NBA_DEPLOY.md`).

---

## 6. Data refresh

`.github/workflows/refresh-data.yml` runs daily at 11:00 UTC and pushes to `main` with `[skip ci]`. It:
- fetches the new MLB starts and rebuilds the pitcher aggregates;
- refreshes NBA correlations, quarters, teammate logs, game-line correlations and the first-dunk model;
- refreshes CBB game-line correlations;
- refreshes NFL receiving, stack, game-line and teammate correlations (nflverse);
- refreshes NHL skater logs and correlations (ESPN on top of the MoneyPuck seed).

Each fetch step carries on past a failure. Every script writes through `scripts/_write.py`, so an unchanged file
makes no commit. A Python script that doesn't parse stops the run.

---

## 7. Deploy and state

- Railway builds `main` with `nixpacks.toml`: Node 20, Python 3.11 and `requirements.txt`. The `Dockerfile` is an
  alternative.
- State that must outlive a redeploy is kept in `NBA_DATA_DIR`, else `/data/nba`, else the temp dir. That covers
  the boards, ledgers, the Bet button's off switch, the group vault, alerts already sent, and NBA correlation
  uploads. Mount a volume at `/data`. The boot log says whether it is one.
- Postgres (`DATABASE_URL`) holds every bet, every slip priced and every reading of it (`bets`, `slips`, `scans`,
  the `scan_ev` view), so a lost volume loses no history.
- Each feature is switched on by its environment variables (list in `CLAUDE.md`). With them unset, that feature
  is off and the rest runs.
