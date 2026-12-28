# Going back

What to do when a deploy or a data file broke the app. Written 12-28 from the code and the workflows. **None of it has
been rehearsed**: the parts not tried are listed at the end.

A Railway rollback does not last by itself. The next push to `main`, the daily data job's included, deploys `main` again,
bad code and all. So it is always three steps: old deployment up, data job off, bad commit reverted.

## 1. First, if prices or bets are wrong: stop them

There is no one switch. Set these on Railway (service `mlbsgp`, Variables). Setting one restarts the app.

| Stop | Set | What still happens |
| --- | --- | --- |
| Kalshi bets | `KALSHI_BET_MAX=1` | A bet over $1 is refused. It is a cap, not an off switch: a $1 bet still goes. |
| Polymarket bets | `POLY_BET_MAX=1` | The same. |
| Phone alerts | `PUSH=0` | |
| Discord alerts | `ALERTS_AUTO=0` | The page's Discord button still posts. `ALERTS_ENABLED=0` stops that too. |
| Passes by themselves | Auto-scan off, on the page | Fetch still works. |

Slips bet by hand on Novig or ProphetX can't be stopped from here: tell the group. Write down what each variable was.

## 2. Bad code

1. Railway: `mlbsgp`, Deployments, the last good one, its menu, **Redeploy** (or Rollback). About when it went wrong:
   `/api/pricing/versions` gives each pricing version's commit and first use.
2. Turn the data job off, so that it does not deploy the bad code again:
   `gh workflow disable refresh-data.yml --repo Fanaticz/mlbsgp`, or on GitHub: Actions, "Refresh NBA + NFL + NHL data",
   the menu, Disable workflow.
3. Take the commit out on `main` with a new commit, never by rewriting history:

   ```bash
   git checkout main && git pull --rebase
   git revert --no-edit <bad commit>        # several: <oldest bad>^..<newest bad>
   python3 scripts/checks.py
   git push origin main
   ```

4. When the checks pass and Railway has deployed that push, turn the job on again: `gh workflow enable refresh-data.yml
   --repo Fanaticz/mlbsgp`.
5. Say what was taken out, and why, in `CHANGES.md`.

## 3. A bad data file

The code is fine and one file in `public/data/` is not. Put that file alone back:

```bash
git log --oneline -5 -- public/data/nfl_correlations.json      # the last good one
git checkout <good commit> -- public/data/nfl_correlations.json
git commit -m "Put back nfl_correlations.json as of <date>" && git push origin main
```

The next run builds the file again. If what broke it is still there, disable the job (2.2) until it is fixed.
`scripts/_write.py guard` stops a file that lost more than about 5% of what it held, and the run ends red. When the drop
is real (NFL cut-down day), run the job by hand with **allow_shrink** ticked.

The pricing version is made of code files only, so slips priced off a bad data file can't be told apart by it: go by the
hours the file was up.

## 4. After going back

1. `python3 .claude/skills/verify/verify.py`. It gives the running commit where the server gives it, else read it off
   Railway. A feed or leg line that is BAD in the first five minutes: once more after five.
2. The boards come back from the volume, so slips priced by the bad version are still up: Fetch each board again.
3. List the bets made while it was up (My bets, or `/api/bets/history?days=1`) and look at each open one.
4. Put the variables of step 1 back.

## 5. Before a risky deploy: copies

- **The volume** (boards, ledgers, bet switches, group vault): Railway, the volume, Backups, Create backup.
- **Postgres** (bets, slips, scans): the same on the Postgres service, or
  `pg_dump "$DATABASE_URL" -Fc -f mlbsgp-<date>.dump` with the URL from Railway. Both hold bets and keys: never commit
  one, and never print the URL.
- Going back does not need the database taken back: changes to the tables have only added columns, but for one early
  key on `bets`. Restore a copy only when rows were lost or spoiled. It takes away every bet written since.

## Not tried

- A Railway redeploy of an old deployment on this service, and how long it takes.
- A restore of the volume or of Postgres, and whether backups are on in Railway's settings.
- Old code reading state files the newer code wrote.
- `KALSHI_BET_MAX=1` and `POLY_BET_MAX=1` on the live app: read in `server.js` only.
