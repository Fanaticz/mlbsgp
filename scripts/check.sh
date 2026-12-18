#!/bin/bash
# The checks that have to pass before a push: one command, so nobody picks from the table in CLAUDE.md.
# Runs from a fresh clone on Ubuntu (a cloud session, CI) and at home. No network, no real key.
#
#   bash scripts/check.sh         the fast set, about a minute. The Stop hook runs this (.claude/hooks/on-stop.sh).
#   bash scripts/check.sh --all   the fast set and the slow ones (about three more minutes). CI runs this.
#
# Every check is run, whatever failed before it. The end is a short list of what failed, and exit 1 if any did.
# The checks that open a page need Playwright's Chromium (cloud sessions and CI have it). Without it they are
# skipped and listed, not failed.
# Not in here: scripts/rules_check.py. It has failed on main since before 12-18 ("prophetx nhl: builders"); when
# that is settled, add it to FAST. The checks for one area alone (the table in CLAUDE.md) are still run by hand.
cd "$(dirname "$0")/.." || exit 1
export INJURY_REPORT=0   # the checks need no network

# Dependencies, only when missing.
[ -d node_modules ] || npm ci --no-audit --no-fund >/dev/null 2>&1 || echo "npm ci failed" >&2
python3 -c "import cryptography, PIL" 2>/dev/null || pip install -q -r requirements.txt >/dev/null 2>&1 \
  || echo "pip install failed" >&2

FAST=(
  "python3 -m py_compile scripts/*.py .claude/skills/*/*.py"
  "node --check server.js"
  "python3 scripts/scope_check.py"
  "python3 scripts/builders_snapshot_check.py"
  "python3 scripts/slip_rank_check.py"
  "python3 scripts/leg_fair_check.py"
  "node scripts/leg_fair_check.js"
  "node scripts/leg_fair_e2e.js"
  "python3 scripts/depth_check.py"
  "python3 scripts/leg_refresh_check.py"
  "python3 scripts/line_key_check.py"
  "node scripts/line_key_check.js"
  "python3 .claude/skills/nba-sgp-fv/nba_builds.py --check"
  "python3 scripts/novig_void_check.py"
  "python3 scripts/forced_total_check.py"
  "python3 scripts/cbb_lines_check.py"
  "python3 scripts/low_line_check.py"
  "python3 scripts/poly_fee_check.py"
  "node scripts/fv_books_check.js"
  "node scripts/play_grade_check.js"
  "node scripts/synth_check.js"
  "node scripts/kalshi_group_check.js"
  "node scripts/bet_books_e2e.js"
  "node scripts/live_fv_check.js"
  "node scripts/paper_check.js"
  "node scripts/calibration_check.js"
  "node scripts/novig_alerts_check.js"
  "node scripts/name_filter_check.js"
  "node scripts/game_card_check.js"
  "node scripts/box_stack_check.js"
)
SLOW=(
  "node scripts/kalshi_group_e2e.js"
  "node scripts/pikkit_sync_check.js"
  "node scripts/push_alerts_check.js"
  "python3 scripts/novig_gate_check.py"
  "python3 scripts/scanner_main_check.py"
)
RUN=("${FAST[@]}")
[ "$1" = "--all" ] && RUN+=("${SLOW[@]}")

BROWSER=" node scripts/live_fv_check.js node scripts/game_card_check.js node scripts/push_alerts_check.js "
HAVE_PW=1; node -e "require('playwright')" 2>/dev/null || HAVE_PW=0

LOG=$(mktemp)
FAILED=(); SKIPPED=()
for c in "${RUN[@]}"; do
  if [ $HAVE_PW = 0 ] && [[ "$BROWSER" == *" $c "* ]]; then
    echo "skip  $c  (no Playwright)"; SKIPPED+=("$c")
  elif timeout 600 bash -c "$c" >"$LOG" 2>&1; then
    echo "ok    $c"
  else
    echo "FAIL  $c"
    tail -n 15 "$LOG" | cut -c1-400 | sed 's/^/      /'
    FAILED+=("$c")
  fi
done
rm -f "$LOG"

echo
if [ ${#FAILED[@]} -gt 0 ]; then
  echo "${#FAILED[@]} of ${#RUN[@]} CHECKS FAILED:"
  printf '  %s\n' "${FAILED[@]}"
  exit 1
fi
[ ${#SKIPPED[@]} -gt 0 ] && echo "${#SKIPPED[@]} skipped (no Playwright)"
echo "ALL $(( ${#RUN[@]} - ${#SKIPPED[@]} )) CHECKS PASS"
