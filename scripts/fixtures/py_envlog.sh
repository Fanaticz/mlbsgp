#!/bin/sh
# A PYTHON for scripts/novig_live_server_check.js: notes which script ran and whether it was given the Novig read
# key's private half (only novig_live.py should be), then runs the real python.
printf '%s key=%s\n' "$(basename "$1")" "${NOVIG_READ_KEY:+yes}" >> "$ENVLOG"
exec python3 "$@"
