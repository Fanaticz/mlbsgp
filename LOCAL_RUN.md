# Running it on your own machine

## Setup

```bash
git clone https://github.com/Fanaticz/mlbsgp.git
cd mlbsgp
npm install
pip install -r requirements.txt      # cryptography (Kalshi, Polymarket and Novig request signing)
npm start                            # → http://localhost:3000
```

Requires **Node ≥18** and **Python 3**. On boot the server logs which
interpreter it resolved:

```
Python interpreter: python3 (override with PYTHON=...)
Listening on 0.0.0.0:3000
```

The pages and the correlation viewers work with nothing else set. Each scan
board, book and the ledger's extras turn on with their own environment
variables; `CLAUDE.md` lists them. With one unset, its feature is off and the
rest works.

### Platform notes

- **Windows**: the launcher is normally `python`, not `python3`, and a bare
  `python3` may hit the Microsoft Store stub (which surfaced as an opaque
  `exited with code 9009`). The interpreter is auto-detected, so this should
  just work; if it doesn't, set it explicitly:
  `set PYTHON=py` (cmd) or `$env:PYTHON="py"` (PowerShell).
- **macOS with Homebrew Python**: if `pip` maps to a different Python than
  `python3`, install with `python3 -m pip install -r requirements.txt` so the
  packages land in the interpreter the server actually spawns.
- **Linux (Debian/Ubuntu)**: an externally-managed Python needs either a venv
  or `pip install --break-system-packages -r requirements.txt`.

## Useful environment variables

| Variable | Purpose |
|---|---|
| `PYTHON` | Interpreter for the Python scripts. Auto-detected; override for Windows/venv setups. |
| `PORT` | HTTP port (default `3000`). |
| `NBA_DATA_DIR` | Where boards, ledgers and the Kalshi group vault are written (default `/data/nba`). Point it at a folder of your own, e.g. `nba_data_local/` (git ignores it). |

## Security note

The server binds to `0.0.0.0`, so it is reachable from your LAN. The scanner,
the Kalshi boards and the bets sit behind their passcodes, but the pages do
not. Keep it on a trusted network. To reach it remotely, front it with
Tailscale or a Cloudflare Tunnel rather than port-forwarding.
