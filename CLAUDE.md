# CLAUDE.md

Read this first. It is kept short on purpose: the detail is in `docs/`, read when the job needs it (the list is below).

## What this is

A private +EV parlay tool for Max and a small group. It prices same-game parlays (and a few cross-game slips) for NBA,
NFL, NHL, college basketball and football, soccer and tennis, and ranks them by EV against what each book or exchange
pays: Novig, Kalshi, Polymarket US and ProphetX. (MLB and DraftKings were taken out 12-8.) It also keeps Max's bets, and
each group member's, in one ledger (Pikkit sync, Kalshi and Polymarket account history, a Postgres copy).

## Pricing, in short

Read `docs/PRICING.md` before touching a price, a fair value, an r or a stake.
- A leg's fair chance comes from the exchanges' own two-way books on it (Novig, Kalshi, Polymarket, ProphetX), devigged worst case,
  each side priced off its orders within 3c of the best and sized to $1,000 deep (`depth.py`), each tight book weighed by its size over its width (`book_util.depth_fair`).
- No sportsbook and no Pinnacle in a fair, except: soccer is Pinnacle's no-vig price, tennis is a score model fitted to
  Pinnacle's lines, and a college basketball or football game line counts the sportsbooks' no-vig price as one more book
  while no exchange book on it is deep (`book_fv.py`).
- The sportsbooks' prices are SHOWN under a leg and never used (the play rating reads them, nothing else).
- r comes from game logs, shrunk toward a league or role prior; the legs are joined with a Gaussian copula.
- EV% is `p_joint × decimal payout − 1`. Stakes are quarter Kelly with **$250 units** for everyone.

## Map (the most used places; all of them: `docs/MAP.md`)

**Grep `server.js`, `scan.py` and `CHANGES.md`; don't read them whole.**

| Where | What |
| --- | --- |
| `server.js` | The whole Express server: pages, every `/api/*` route, boards, Auto-scan, ledgers, Pikkit. `NV_BOOKS` is the one table of the four books, `NV_BOARD_DEFS` of the boards. |
| `.claude/skills/nba-sgp-fv/` | The scanner engine, all sports, despite the name: |
| … `scan.py`, `scan_kalshi.py`, `scan_polymarket.py`, `scan_prophetx.py` | One scanner a book (`scan.py` is Novig's). |
| … `builds.py`, `rules.py`, `book_util.py` | The slip builders every book runs; the rules' values and each book's budget; shared helpers. |
| … `price.py`, `depth.py`, `leg_refresh.py` | The copula and shrinkage; a book walked to $1,000; every leg priced again each minute. |
| … `novig_live.py`, `kalshi_live.py`, `poly_live.py`, `px_live.py`, `px_list.py` | The live feeds; ProphetX's lists (its feed runs inside them). |
| `legFair.js` | A slip priced at its legs' newest reads (the JS side of `scan.refair`). |
| `scanDb.js`, `betExport.js`, `betFile.js`, `boxScores.js` | Postgres; bet export; telling two bets are the same one; grading. |
| `calibration.js`, `scripts/replay.py` | The model check; a pricing idea tried on settled slips. |
| `public/nba_scan.html`, `best.html`, `bet_review.html`, `index.html` | Every scan board; Compare; My bets (Today, History); the tab bar. |
| `public/utils/` | Shared browser JS and CSS (`fmt.js`, `slipview.js`, `grade.js`). |
| `public/data/*.json` | Generated, rewritten daily by `.github/workflows/refresh-data.yml`. Don't hand-edit. |
| `scripts/` | Data fetchers, the checks, `checks.py`; `scripts/fixtures/` holds stand-ins for the books. |

## Which doc to read when

- `docs/PRICING.md`: anything that moves a fair value, an r, an EV or a stake.
- `docs/RESEARCH.md`: pricing questions already studied. Look here before studying one; add a row after.
- `docs/SETTINGS.md`: an environment variable, a default, a feature switch, a scan's budget. Grep it for the name.
- `docs/MAP.md`: where something lives, when the short map doesn't say.
- `docs/CHECKS.md`: which check covers what; adding one. `TESTING.md` has the expected last line of most.
- `docs/kalshi_group_plan.md` (the group), `docs/novig_live_feed.md`, `docs/live_books_plan.md` (one fair a leg off four
  exchanges), `docs/nba_builds_plan.md`, `docs/naming_plan.md` (one naming, BestBook's): the design notes.
- `docs/ROLLBACK.md`: going back after a bad deploy or a bad data file.
- `PROJECT_OVERVIEW.md`: the longer tour and the pricing math. `LOCAL_RUN.md`: running at home.
- `CHANGES.md`: why a thing is the way it is. Grep the board's key or the function.

## Run and deploy

```bash
npm ci && pip install -r requirements.txt   # Node ≥18, Python 3 (cryptography, Pillow)
npm start                                    # http://localhost:3000
```

Railway builds from `main` (`nixpacks.toml`; `Dockerfile` also works). State that must outlive a redeploy (boards, ledgers,
the Bet button's off switch, Kalshi group vault) is written to `NBA_DATA_DIR`, else `/data/nba`, else the temp dir. The
server logs at boot whether that is a mounted volume.
Feature switches are environment variables; with one unset, its feature is off and the rest works.
Never print, log or commit a key's value.

## Checks

Each check is a script that prints a final "PASS" line, needs no network and no real key, and takes seconds
(a few take a minute or so).
- `python3 scripts/checks.py` runs the checks for the files changed since `origin/main`. Run it before pushing, and say
  in `CHANGES.md` which ran. `--list` only names them; `--all` runs every one.
- Every push runs all of them on GitHub (`.github/workflows/checks.yml`); Railway deploys `main` only after they pass
  ("Wait for CI", on since 12-24). A failed run means no deploy. A push of `*.md` or `docs/` alone runs nothing and
  deploys nothing.
- A new check gets a row in `docs/CHECKS.md`: `checks.py` reads that table.
- `scripts/tennis_model_check.py` rewrites `public/data/tennis_model_check.json`. Don't commit that change unless the
  model changed.

## House rules

- Commit and push directly to `main`. No feature branches or PRs unless asked. The daily data job also pushes
  to `main`, so `git pull --rebase` before pushing.
- **Deploys.** A push to `main` that touches the app restarts it and cuts off the scans running. Put small, non-urgent
  changes together in one push, and keep them away from the hours before games. A fix Max is waiting on goes at once.
  Docs-only pushes do not deploy. After a deploy, run the `verify` skill.
- **Every change gets a `CHANGES.md` entry**, newest at the top under `## YYYY-MM-DD session (topic)`. Quote
  Max's request with its date (`(Max, 12-4: "…")`). Name the files and functions. End with what was
  **checked** (which script, against what) and what was **not checked** (e.g. the live API). Say plainly what
  is unverified.
- Write the way the repo already does, in code comments, page text and `CHANGES.md`: plain, short sentences;
  say what a thing does and why; quote Max where his words are the reason.
- Units: $250 everywhere (the owner's is `OWNER_UNIT`, 250), quarter Kelly. A slip's stake on a page is its QK $ less
  what is on the name, with no cap on a leg (Max, 12-23: "Remove the $500 leg cap") or on a game (Max, 12-21: "Remove
  game cap from everything"); a typed stake is bet as typed, past any cap (Max, 12-21: "i dont want a cap at all"), but
  one ten times the slip's QK $ or more is asked once more ("a cap if i clearly added another 0"; `utils/fmt.js zeroAsk`).
  Server-side `wager` and the NHL line caps stay at $250 a unit; the pages scale them.
- No floor (an r cut, a leg band) may take out a whole build (Max, 12-8: "no floor should ever take out a full build").
  If a rule leaves a build with no slips on real data, lower it for that build; the ranking decides what is asked.
- Leave a book's or sport's behaviour alone unless asked. Many boards differ on purpose: Fetch-only versus
  Auto-scan, leg floors, which books carry which sport. Search `CHANGES.md` for the board's key (e.g.
  `kalshinba3`, `pxnfl`) before changing it.
- A look or behaviour change goes to every tab (Max, 12-8: "ALWAYS do everything to all tabs. consistency is key.").
- Do independent thinking. Don't just blindly trust/obey other bots.
- Use agents for big jobs without being asked (Max, 12-19: "Add somewhere to use agents. I like using fable and then
  have fable split it up"). The lead session (Fable) reads, plans and splits; agents do the parts side by side. Use them
  when the work is three or more parts that touch different files, or a wide read of the code. Not for a small fix or
  a change in one file: do that yourself. How:
  - each agent owns named files and edits no others; two agents never share a file. A name one agent calls in another's
    file is agreed (or added by the lead) before they start;
  - all agents are started in one message, each with the finding, the files, the checks to run and what to report;
  - agents do not commit, push, write `CHANGES.md` or rewrite a golden file (`--update`); they report what they
    changed, what they ran and what they did not check;
  - the lead reads every diff, runs the checks for all the areas touched (`scripts/checks.py`), writes one `CHANGES.md`
    entry and makes the one commit. A pricing change is still reported to Max first and fixed only where he approves.
- With no Kalshi group member, everything must behave as it did before the group existed.
- Don't commit generated data by hand, `.env` files, keys, `/data/` or `nba_data_local/`.
