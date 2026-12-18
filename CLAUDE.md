# CLAUDE.md

Read this first. It says what the app is, how to check a change, and the house rules: what the code alone does not say.
`PROJECT_OVERVIEW.md` has the longer tour, the pricing math, the file map (section 7) and every environment variable
(section 8). `TESTING.md` has the check for each area.

## What this is

A private +EV parlay tool for Max and a small group. It prices same-game parlays (and a few cross-game slips) for
NBA, NFL, NHL, college basketball and football, soccer and tennis (Novig's Tennis board, 12-11). It ranks them by EV against what each
book or exchange pays: Novig, Kalshi, Polymarket US and ProphetX. (MLB and DraftKings were taken out 12-8.) It also keeps Max's bets, and each
group member's, in one ledger (Pikkit sync, Kalshi and Polymarket account history, a Postgres copy).

Fair value is the same idea everywhere:
- each leg's fair chance comes from the exchanges' own two-way books on it, devigged worst case: Novig's, Kalshi's
  and Polymarket's, each side walked to $1,000 and averaged by the dollars at each level (12-10, `depth.py`; which
  books count, the 5c rule, is still read off the top of the book), each that is tight weighed by its size over its width (`book_util.depth_fair`: one rule for a
  prop and a game line, 12-9; the other exchanges' books on a game line come off their live feeds: NBA, NFL, NHL and
  college basketball's and football's lines). The pages show which books priced each leg (`fvb`, `server.js nvLegBooks`; `node scripts/fv_books_check.js`). No sportsbook and no Pinnacle, except soccer, which is Pinnacle's no-vig price
  (Max, 12-9: "Only FV we use pinny for is soccer"), and a college basketball or football game line, where the
  sportsbooks' no-vig price (through Pikkit) counts as one more book while no exchange book on the line is deep (Max, 12-17:
  "for far our games, like CFB, its a good help for FV, where the liquidity might be low on PMs"; `book_fv.py`,
  `book_util.line_fair`'s "books", `server.js nvBookFvWrite`; the leg's `fvb` says "books"). The `/nba-sgp-fv` skill can still take a pasted Vulture or book price.
  The sportsbooks' prices on a leg (FanDuel, DraftKings, Pinnacle ... through Pikkit) are SHOWN under it and never used
  (Max, 12-9: "i liked showing the FVs from the other books. i just dont know if i want them used"); since 12-18 the play rating reads them, "if FV from book matches, another indicator", and nothing else does): the server reads
  them ahead and writes them on the row it sends a page (`server.js nvLegNotes`, `L.sharp`; the line is
  `public/utils/legbooks.js`: "other books (not in fair)"). No scanner reads them and there is no route for one to
  ask; `node scripts/book_prices_check.js` holds that. `BOOK_PRICES=0` turns the read and the line off.
  A book more than `BOOK_PRICES_FAR` (0.15, in chance) off the leg's fair is left off the line: a wrong read (`nvNoteNear`).
  One thing still reads a book outside that rule: tennis is a score model fitted to Pinnacle's lines. FanDuel's cap
  on a shifted double-double leg was taken out 12-9 (Max: "remove"; `books.py` is gone). The Ladder boards
  were taken out 12-9 (Max: "We don't use ladder board"); an old bet's board name (`ladder`, `nflladder`) stays in the ledgers.
- a correlation r comes from game logs. It is shrunk toward a league or role prior.
- the legs are joined with a Gaussian copula.
- EV% is `p_joint × decimal payout − 1`. Stakes are quarter Kelly: **$500 units for the owner (Max), $250 for everyone
  else** (12-17; `server.js nvUnitOf`, `utils/fmt.js unitNow`). Rows carry `qk` in units; each page multiplies by its viewer's unit.

## Where things are

`PROJECT_OVERVIEW.md` section 7 is the full map. What the file names do not tell you:

- `server.js` is the whole Express server and very long; `CHANGES.md` is over a megabyte. Grep them, because reading
  either whole fills the session.
- `.claude/skills/nba-sgp-fv/` is the scanner engine for every sport and book, despite the name. The server starts its
  scripts as child processes. `NV_BOOKS` and `NV_BOARD_DEFS` near the top of `server.js` are the one table of books and
  the one table of boards.
- `wide.py` and the `novig-promo` skill are run from a Claude session, never by the server: they have their own IP and
  Novig budget.
- `public/` is plain HTML with no build step. A look or behaviour change goes to every tab (Max, 12-8: "ALWAYS do
  everything to all tabs. consistency is key.").
- `public/data/*.json` is rewritten daily by `.github/workflows/refresh-data.yml`, so a hand edit is lost.
- `novig_3s_combos.xlsx`, `share/` and `novig-kit/` are old or standalone. Leave them alone.

## Run

```bash
npm ci && pip install -r requirements.txt   # Node ≥18, Python 3 (cryptography, Pillow)
npm start                                    # http://localhost:3000
```

Deploy: Railway builds from `main` (`nixpacks.toml`; `Dockerfile` also works). State that must outlive a redeploy
(boards, ledgers, the Bet button's off switch, Kalshi group vault) is written to `NBA_DATA_DIR`, else `/data/nba`,
else the temp dir. The server logs at boot whether that is a mounted volume.

Each feature is switched on by its environment variables; with one unset, that feature is off and the rest works.
`PROJECT_OVERVIEW.md` section 8 lists every one. Add a new variable there, not here.

A key's value is not printed, logged or committed: the logs and the repo are read by more people than hold the keys.

## Checks

```bash
bash scripts/check.sh          # the fast set, about a minute; must pass before a push
bash scripts/check.sh --all    # and the slow ones; CI runs this on every push to main (.github/workflows/checks.yml)
```

No test runner. Each check is a script that prints a final "PASS" line and needs no network and no real key.
`scripts/check.sh` is the gate: in a cloud session the Stop hook (`.claude/hooks/on-stop.sh`) runs it before the
session may end. It covers the shared parts, not every area, so also run the rows of `TESTING.md`'s table ("Which
check for which area") for what you touched, and say in `CHANGES.md` which you ran. A check added for a shared part
goes in `scripts/check.sh` too.

`scripts/rules_check.py` fails on main as of 12-18 ("prophetx nhl: builders") and is left out of the gate until that
is settled. `scripts/tennis_model_check.py` rewrites `public/data/tennis_model_check.json`; that change is committed
only when the model changed.

`.claude/settings.json` denies what cannot be taken back (reading `.env`, throwing away uncommitted work, Railway's
delete, restore and redeploy tools, placing a brokerage order) and edits to the hook and to the settings themselves,
so a session cannot switch its own gate off. If one of those must change, say so and leave it to Max.

## House rules

- Commit and push directly to `main`. No feature branches or PRs unless asked. The daily data job also pushes
  to `main`, so `git pull --rebase` before pushing.
- **Every change gets a `CHANGES.md` entry**, newest at the top under `## YYYY-MM-DD session (topic)`. Quote
  Max's request with its date (`(Max, 12-4: "…")`). Name the files and functions. End with what was
  **checked** (which script, against what) and what was **not checked** (e.g. the live API). Say plainly what
  is unverified.
- Write the way the repo already does, in code comments, page text and `CHANGES.md`: plain, short sentences;
  say what a thing does and why; quote Max where his words are the reason.
- Units: the owner's $500 (`OWNER_UNIT`), every group member's $250; quarter Kelly. Server-side `wager` and the NHL line
  caps stay at $250 a unit; the pages scale them.
- No floor (an r cut, a leg band) may take out a whole build (Max, 12-8: "no floor should ever take out a full build").
  If a rule leaves a build with no slips on real data, lower it for that build; the ranking decides what is asked.
- Leave a book's or sport's behaviour alone unless asked. Many boards differ on purpose: Fetch-only versus
  Auto-scan, leg floors, which books carry which sport. Search `CHANGES.md` for the board's key (e.g.
  `kalshinba3`, `pxnfl`) before changing it.
- With no Kalshi group member, everything must behave as it did before the group existed.
- Don't commit generated data by hand, `.env` files, keys, `/data/` or `nba_data_local/`.
