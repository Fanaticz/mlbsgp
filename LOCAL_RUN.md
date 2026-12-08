# Running it on your own machine

The app needs no local data files: the scanners fetch every book live. (This page was mostly about reaching
DraftKings from a home connection until 12-8, when DraftKings was taken out of the app. Max, 12-8: "Delete
everything related to DK. We don't need that anymore".)

## Setup

```bash
git clone https://github.com/Fanaticz/mlbsgp.git
cd mlbsgp
npm install
pip install -r requirements.txt      # cryptography (Kalshi signing, the group vault) + Pillow (alert pictures)
npm start                            # → http://localhost:3000
```

Requires **Node ≥18** and **Python 3**. On boot the server logs which
interpreter it resolved:

```
Python interpreter: python3 (override with PYTHON=...)
Listening on 0.0.0.0:3000
```

The scanners and the books each want their own keys; `CLAUDE.md` lists the environment variables that turn each
one on. With none set the correlation pages work and the scanner stays off.

### Platform notes

- **Windows** — the launcher is normally `python`, not `python3`, and a bare
  `python3` may hit the Microsoft Store stub (which surfaced as an opaque
  `exited with code 9009`). The interpreter is auto-detected, so this
  should just work; if it doesn't, set it explicitly:
  `set PYTHON=py` (cmd) or `$env:PYTHON="py"` (PowerShell).
- **macOS with Homebrew Python** — if `pip` maps to a different Python than
  `python3`, install with `python3 -m pip install -r requirements.txt` so
  the packages land in the interpreter the server actually spawns.
- **Linux (Debian/Ubuntu)** — an externally-managed Python needs either a venv
  or `pip install --break-system-packages -r requirements.txt`.

## Useful environment variables

| Variable | Purpose |
|---|---|
| `PYTHON` | Interpreter for the Python helpers. Auto-detected; override for Windows/venv setups. |
| `PORT` | HTTP port (default `3000`). |
| `NBA_DATA_DIR` | Where boards, ledgers and the Kalshi group vault are kept (default `/data/nba`, else the temp dir). |

## Security note

Bound to `0.0.0.0`, so it is reachable from your LAN. The scanner, the bets and the Kalshi group are behind their
passcodes; the correlation pages are open. To reach it remotely, front it with Tailscale or a Cloudflare Tunnel
rather than port-forwarding.
