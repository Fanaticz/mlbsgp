#!/bin/bash
# .claude/hooks/on-stop.sh
# Runs when a Claude session wants to stop (.claude/settings.json, the Stop hook): scripts/check.sh has to pass first.
# The script is Anthropic's, as published 12-16 ("Rethinking Claude Code best practices"); with one addition: a session that changed only notes is let go.
# Only do this in a cloud session
[ "$CLAUDE_CODE_REMOTE" = "true" ] || exit 0
cd "$CLAUDE_PROJECT_DIR" || exit 2
# Nothing but docs changed since main: nothing to check, so Claude can stop
if git rev-parse --verify -q origin/main >/dev/null \
   && [ -z "$( { git diff --name-only origin/main; git ls-files --others --exclude-standard; } | grep -vE '\.md$')" ]; then
  exit 0
fi
# Your checks pass, so Claude can stop
if bash scripts/check.sh > /tmp/check.log 2>&1 < /dev/null; then
  rm -f /tmp/check.tries; exit 0
fi
# Still failing after three tries, so let Claude stop
echo try >> /tmp/check.tries
if [ "$(wc -l < /tmp/check.tries)" -gt 3 ]; then
  rm -f /tmp/check.tries
  echo '{"systemMessage": "scripts/check.sh is still failing after three tries"}'
  exit 0
fi
# Show Claude what failed, and send it back
echo "scripts/check.sh failed:" >&2
tail -n 80 /tmp/check.log | tail -c 8000 >&2
echo "If a check is wrong or you can't reach something, don't work around it. Say what's blocking you." >&2
echo "Checks failed"
exit 2
