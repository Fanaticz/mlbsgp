# Checks

Each check is a script. It needs no network and no real key, takes seconds, and ends on the line shown.
`CLAUDE.md` says which ones go with which part of the app. Run the ones for what you touched before pushing.

```bash
# Kalshi group, boards, Compare, Auto-scan, splitting passes
node scripts/kalshi_group_e2e.js          # ALL KALSHI GROUP E2E CHECKS PASS
node scripts/kalshi_group_check.js        # ALL KALSHI GROUP CHECKS PASS
python3 scripts/kalshi_shard_check.py     # ALL SHARD CHECKS PASS
python3 scripts/rfq_kill_check.py         # ALL RFQ KILL CHECKS PASS

# Bets, ledgers, Pikkit, Bet history; grading off box scores
node scripts/bet_books_e2e.js             # ALL BET BOOK E2E CHECKS PASS
node scripts/box_scores_check.js          # PASS

# Polymarket results on the ledger
node scripts/poly_grade_check.js          # PASS
python3 scripts/poly_history_check.py     # PASS

# Novig quoting, rate limits, live feed
python3 scripts/novig_gate_check.py       # ALL NOVIG GATE CHECKS PASS
python3 scripts/novig_live_check.py       # ALL NOVIG LIVE CHECKS PASS
node scripts/novig_live_server_check.js   # ALL NOVIG LIVE SERVER CHECKS PASS

# Novig alerts
node scripts/novig_alerts_check.js        # novig alerts: all checks passed

# The paper account's rules, grading and routes (paperTrade.js, server.js /api/paper)
node scripts/paper_check.js               # ALL PAPER CHECKS PASS

# ProphetX
python3 scripts/prophetx_http_check.py    # prophetx_http_check: PASS

# Worst-case devig (tennis, soccer, a book's main line)
python3 scripts/devig_worst_check.py      # ALL DEVIG CHECKS PASS

# Any Python: every script must parse (CI stops on one that doesn't)
python -m py_compile scripts/*.py .claude/skills/*/*.py
```

`scripts/tennis_model_check.py` rewrites `public/data/tennis_model_check.json`. Don't commit that change unless the
model changed.

The MLB walkthrough, the DraftKings and soccer-tab checks and the NBA +EV Finder checks were deleted 12-4 with
those pages.
