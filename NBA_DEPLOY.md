# Deploy: the data volume

State that must outlive a redeploy is written to a Railway Volume: the scan boards, every ledger, the Kalshi bet
log, the Bet button's off switch, the Kalshi group vault, the combos already made and the alerts already sent.
Nothing of it lives in git.

## Railway Volume

Create a Volume on the Railway service and mount it at `/data`.

- Dashboard flow: **Service → Variables → Volumes → New Volume**
- Mount path: `/data`
- Size: 1 GB (the smallest tier) is plenty.

Cost (checked against Railway's pricing docs, April 2026): Volumes bill at USD 0.00000006 per GB-second, about
USD 0.16 per GB per month. A 1 GB volume costs about USD 0.16 a month, well under the USD 5 monthly credit of the
Hobby plan. Check Railway's current pricing page in case the rate has moved.

## Environment variables

Optional: `NBA_DATA_DIR`. Defaults to `/data/nba`, else the temp dir. Set it only to write somewhere else (for
local dev without a volume, `NBA_DATA_DIR=./nba_data_local`; git ignores that folder).

## First-deploy check

1. Boot the service. It must not crash on an empty `/data/nba/`.
2. The boot log says where state is kept, and whether that is a volume:
   `State kept in: /data/nba (a volume: it outlives a redeploy)`. If it says `NOT a volume`, the Volume is not
   mounted at `/data`.
3. Fetch a board, then redeploy. The board is still there: the Volume survives deploys.

The NBA correlations upload and its rollback were removed 12-4 with the NBA +EV Finder tab. The NBA page reads
`public/data/nba_correlations.json`, which CI rebuilds daily.
