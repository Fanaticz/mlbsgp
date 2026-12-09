# Kalshi group: shared scans, each person bets on their own account

Status: built on branch `claude/clever-keller-m42aed`, **not on `main`**, so nothing is live.
Written 12-4 after the braintrust thread ("we must share scans"; kshock: "if I hit scan and it
pops up on everyone's screen and then they hit scan before I finish looking at mine, it would be
annoying"). The shared board was settled the same day (Max: "it just keeps every combo and it
shows all of them, filtered by the min EV. People only update plays, they can't delete. If someone
is updating the board, that can only be a good thing").

## What it does

1. **Each person signs in as themselves.** They get their own Kalshi passcode and add their own
   Kalshi API key (and, if they want, their own Polymarket US key) on a join page. The owner keeps
   `KALSHI_TAB_KEY` and the keys already in `KALSHI_KEY_ID` / `KALSHI_PRIVATE_KEY` and
   `POLYMARKET_KEY_ID` / `POLYMARKET_SECRET_KEY`.
2. **Scans are pooled and split.** A group tab's pass (Kalshi NBA, Kalshi NFL, Polymarket NBA,
   Polymarket NFL; Fetch or Auto-scan) is split between every key in the pool, one process a key,
   so no game is asked from two keys. A single board's pass runs on the key with the most of its
   week left. A member can leave their key out of the pool. So can the owner, for Kalshi (12-6, the Group page). A combo any key has made is never made
   again by another.
3. **The board is shared and only grows.** A Fetch, anyone's, adds slips and prices them again.
   It isn't emptied at the start, so someone else's Fetch never empties your list. A slip a pass
   asked and got no price for comes off, and so do games that have started. A pass that runs to
   its end also takes off what it didn't price (Max, 12-4: "they should go away after one scan if
   no odds"); a stopped pass takes nothing away. Each
   row shows how old its price is. Everyone sees the same board, filtered by their own Min EV.
4. **Price-only asks use the pool.** A row's ↻, **Fetch all 4 books**, rescans and the Pikkit
   button's ↻ buy nothing, so they run on the pooled key with the most of its week left (Kalshi),
   and the pooled Polymarket key with the most left. Any key gives the same price, and a combo
   made once is reused by every key. A member with no Polymarket key still gets Polymarket's price.
5. **Bets, positions and the API tier use the caller's own key.** **Bet on Kalshi** buys on the
   account of whoever pressed it, and **On Kalshi** shows that person's positions. The same for
   Polymarket when the member has added a Polymarket key. Nobody can bet on someone else's account.
6. **Stop:** only the person who started a pass, or the owner, can stop it. Anyone else sees
   "Scanning (kshock)…" on the button.
7. **With no members, nothing changes.** Every route, page and file behaves as it does now: a
   Fetch empties a Kalshi board first, and a pass removes the rows it didn't price.

## Each person's own bets (12-4)

Max, 12-4: "let's let people log in to their own Pikkit as well. Some of them like the tracking", then
"We need to add user id in bet database". Every account has its own **book** (`server.js`, `nvLb`):
its ledger, its Pikkit session, and the jobs that keep them up to date.

- **Files:** the owner's are `bet_ledger.json` and `pikkit_session.json`, as before. A member's are
  `bet_ledger.m_<id>.json` and `pikkit_session.m_<id>.json` (mode 600). The session ID is never
  sent to a page or written to the log.
- **Requests:** Bet history, Open bets, the Kalshi positions strip and every Pikkit route
  (connect, sync, history, test) answer in the caller's own book. The account comes from the
  Kalshi passcode, set per request by a middleware (`AsyncLocalStorage`).
- **What goes into a book:** a member's "I bet" notes, their Bet button buys (Kalshi and
  Polymarket), their Pikkit sync, and their Kalshi and Polymarket history and settlements. The
  history and settlements are read with the member's own keys.
- **Background jobs** (closing prices, box scores, results, trims) go round every book.
- **The database:** `bets` has an `acct` column, `'owner'` or the member's id. Its key is
  `(acct, id)`, so two people holding the same combo are two rows. Rows from before are the
  owner's. A member taken out loses their files and their rows.
- **Pikkit's limits stay one for the server** (Pikkit limits our address): the budget, the
  pacing and a 429's pause, kept in `pikkit_limits.json`. A session's 401/403 refusal is its own
  book's. The boards' Pikkit prices (the Sportsbooks button's SGP prices) use the owner's
  session. (The read-ahead of every book's lines and its probes were taken out 12-9.)

## Owner only (as today)

- The database's numbers (`/api/nba/db`), the Pikkit SGP and lines probes, and Clear all on the
  shared boards.
- A member with no Polymarket key can read the Polymarket boards but not start a Polymarket pass
  or bet there (the owner's Polymarket account is never used for a member).

## Design

### Accounts (`kalshiAccounts.js`, new)

- File `kalshi_members.json` beside the boards on the volume, written by write-and-rename, mode 0600.
- Each member has: `id` (random), `name`, a passcode hash (scrypt, its own salt), their Kalshi
  key and optional Polymarket key **encrypted** (AES-256-GCM, key derived from the
  `KALSHI_VAULT_KEY` env var), `pool` (on by default), the Bet button's off switch per book, when
  they joined and when their key last checked out, and their Kalshi API tier.
- **Invites:** the owner makes a one-time code for a name (good for 48 hours, stored as a hash).
  The member opens `/kalshi_group.html?invite=CODE` (with the scanner passcode the owner gives
  them), picks a passcode (8+ characters, not anyone else's), and pastes their key ID and private
  key. The server checks the key with Kalshi (`scan_kalshi.py --tier` under that key), and a
  Polymarket key with `scan_polymarket.py --check`, before saving anything. The owner's own keys
  are refused.
- **Without `KALSHI_VAULT_KEY`, the group is off:** no invites, no joins, and nothing changes.
- Private keys are never sent back by any route. They are decrypted only to start a child
  process, and passed in its environment.
- **Passcode check:** `nvCheck(req, 'kalshi')` now says *who* the caller is: `{ ok, acct }`, with
  `acct = { id: 'owner', owner: true }` for `KALSHI_TAB_KEY`, or the member. A passcode that has
  already checked out is cached in memory (keyed by its SHA-256), so polls don't run scrypt each
  time. The wrong-passcode lockout is unchanged.

### Which key a child process uses

`nvAcctEnv(acct)` gives a child process its environment. For the owner, that is `process.env` as
today. For a member, it sets `KALSHI_KEY_ID`, `KALSHI_PRIVATE_KEY`, `KALSHI_ACCOUNT=<id>` and
their Polymarket key, or removes the owner's Polymarket key when they have none.

| Call                                            | Key used                                          |
|-------------------------------------------------|---------------------------------------------------|
| Group tab pass (Fetch, Auto-scan)               | every pooled key, the games split between them    |
| Single Kalshi board (the Ladder's asks: gone 12-9) | the pooled key with the most left                 |
| ↻ on a row, Fetch all 4 books, rescan, Pikkit ↻ | pooled: most left, per book (`nvPriceEnv`)        |
| Bet on Kalshi, Bet on Polymarket                | caller's                                          |
| Positions, API tier                             | caller's                                          |
| Settlements, backfill, ledger, Open bets        | owner's (owner only)                              |

### Splitting a group pass (`--shard i/n --shard-id token`)

- `startKalshiGroup` starts one process per pooled key with at least 1 combo of its week left,
  the most left first. With more than one, each gets `--shard i/n` and a shared token.
- Each process reads the slate itself, writes `shard_<token>_<i>.json` (game → slips) beside the
  boards, and waits up to 120 seconds for the others. Then every process makes the same split from
  the union: each game, the biggest first, to the part with the fewest slips so far **among the
  parts that listed it** (a game only one part saw goes to that part). If the others' lists never
  come, a process takes the games whose sha1 lands on it.
- A game's slips on every board of the tab stay in one part. The Novig quote pace is multiplied by
  n, since the n parts share one IP's Novig limit.
- The pass ends when every part has closed. A part that failed: the board says "part of the games
  were not priced" and whose share it was. The shard files are deleted.

### Counting each key's week

- `note_created` writes `kalshi_created.json` for the owner (as now) and
  `kalshi_created.<id>.json` for a member; Polymarket the same with `polymarket_created`.
- The combo cache `kalshi_combos.json` stores `[ticker, when, account]` and is merged with the
  file under a lock, since the parts of a pass write it at once.
- `nvCreated()` returns a count per account and the total. The tab line shows
  `Combo creations (7d) 6,210 / 15,000 · 3 keys · yours 1,020 / 5,000 · next pass split between
  kshock, Max, sam · Group`. With only the owner's key it shows exactly what it shows today.
- Auto-scan is held when no key in the pool has 300 (Polymarket: 200) or more left.

### The shared board

- **Start of a pass:** with members, the board is not emptied. Only games that have started come
  off. With no members, a Kalshi board is emptied as today.
- **A row priced:** replaces the old one, and carries `via` (whose key priced it).
- **A miss** (asked, no price): the row comes off.
- **End of a pass:** a pass that ran to its end takes off the rows in its reach it didn't price,
  with members or without (12-4). A pass stopped part-way, or with a key's share failed, keeps them.
- Rows that come off are kept in memory for 30 minutes (`NV_GONE`), so a Bet or ↻ on a row that
  is still open on someone's page works. The Bet button prices the legs again and refuses anything
  more than 1% worse anyway.
- With members, rows aren't dimmed while someone's pass runs: each row shows its own age.
- Every board answer carries `me`, `pass: { started, by, byName, auto, via, viaName }` and
  `run: { by, byName, auto, canStop }`. A refused Stop says why (`stopRefused`), and a Polymarket
  Fetch without a Polymarket key says so (`ownerOnly`).

### The Scanner tab and Compare's Fetch (from `main`, 12-4)

- **Auto-scan is one per book for the whole server**, shared by everyone. Only the owner switches it and picks its
  sports, because it runs on everyone's pooled keys. Kalshi and Polymarket Auto-scan passes are split across
  every pooled key with 300 (Polymarket: 200) of its week left.
- **Each book's card says whose Fetch is running** ("kshock's Compare NBA Fetch"). Stop shows only to the person
  who started it, or the owner. Auto-scan's pass: the owner.
- **Compare's Fetch goes first:**
  - It puts aside Auto-scan's pass and the caller's own Fetch. Each comes back after, as whoever started it.
  - Another member's own Fetch is not put aside: that book is reported busy (`held`). A book already on that
    sport's boards is left to finish, as before.
- **Combo count:** Kalshi's and Polymarket's week shows as the pool's ("15,000 · 3 keys").
- **Novig and ProphetX get no faster with more people.** Their limit is per IP. Every keyless Novig quote on the
  server now waits on one shared bucket at Novig's documented limit (`novig.gate`).

### `public/kalshi_group.html` (new)

- **Owner:** members (name, Kalshi key OK, Polymarket key, in pool, combos this week, joined),
  invite by name (the link to send), remove a member (deletes their keys).
- **Member:** who you are, this week's count on your keys, the pool switch, replace your Kalshi
  key, add or remove your Polymarket key, change your passcode, leave the group (deletes your keys).
- **Invite link:** the join form.
- A **Group** link sits in the scanner's tab line once `KALSHI_VAULT_KEY` is set.

### Routes (`/api/kalshi/group/*`, all behind the scanner passcode)

| Route                               | Who    | What                                                     |
|-------------------------------------|--------|----------------------------------------------------------|
| `GET me`                            | anyone | who the Kalshi passcode is, this week's count            |
| `GET invite?code=`                  | anyone | who an invite is for (the join page)                     |
| `POST invite {name}`                | owner  | a one-time code and link                                 |
| `POST join {code, name, pass, ...}` | anyone | keys checked with Kalshi / Polymarket, then saved        |
| `GET members`                       | owner  | the list (no keys)                                       |
| `DELETE members/:id`                | owner  | remove a member                                          |
| `POST me {pool, pass, keys...}`     | member | change your own (new keys are checked first)             |
| `DELETE me`                         | member | leave                                                    |

## ProphetX and Novig

- **ProphetX can't be split by account.** Its price is a public quote that needs no key, plus a
  Novig quote. More accounts add nothing there.
- **Novig's keyless quote is limited per IP:** a burst of 10, then 1 a second
  (`POST /rfq/v2/quote/unauthenticated`), and a repeat ask counts too. So the parts of a split pass
  share one Novig pace (n times slower each), and more keys don't make Novig faster.
  - Novig's docs say to contact them for a higher limit (affiliates@novig.co), and not to
    create keys to raise it.
  - Spreading asks across IPs or proxies to get around the limit is evasion: not done.
  - What would help within the rules: `scan.py`'s `Pace(burst=5, every=1.1)` to the documented
    `burst=10, every=1.0` (about 10% faster); asking fewer slips that can't make Min EV; not
    asking a slip twice in a pass; and their websocket book stream instead of reading the catalog.

## Env vars (Railway, set when going live)

- `KALSHI_VAULT_KEY`: any long random string (32+ characters). It encrypts the members' keys.
  **If it is lost, members have to add their keys again.** Without it, the group is off.
- Optional `KALSHI_OWNER_NAME`: the owner's name in the Group page and tab line (default "Owner").

## Open questions

- Whether Kalshi counts an attempt to make a combo that already exists against the asking
  account. The scanner never asks for a cached combo, so passes don't. The Bet path does ask
  again each time (as it does today), so a member's bet on a combo made by another key may or may
  not count one creation on the member's key.
- Each member has to make their own Kalshi API key (Account → API Keys) and paste it in
  themselves.

## Tests

- `node scripts/kalshi_group_check.js`: the vault round trip (a wrong vault key fails), no key in
  the file, passcode identify and cache, invite expiry and one-time use, each account's env, the
  pool pick and split, per-account counts. Last line `ALL KALSHI GROUP CHECKS PASS`.
- `python3 scripts/kalshi_shard_check.py`: 3 real processes split one slate (each game once, near
  even, a game one part alone saw, partners that never answer). Last line `ALL SHARD CHECKS PASS`.
- `node scripts/kalshi_group_e2e.js`: a real server on a temp state directory with a stand-in
  Python (`scripts/fixtures/kalshi_group_stub.py`). It covers: no members = as before; invite and
  join (keys Kalshi or Polymarket refuse are not kept); the owner's list; a group Fetch split three
  ways, each part on its own key; Stop refused to someone else; the board only growing (a later
  pass adds, a slip with no price comes off, the rest stays); Bet on the caller's key; owner-only
  routes refused; Fetch all 4 books on the pool's freshest keys, not the caller's; Polymarket
  Fetch refused without a Polymarket key; leaving and removing; no key
  in any answer, file or log line. Last line `ALL KALSHI GROUP E2E CHECKS PASS`.
- `node scripts/bet_books_e2e.js`: each person's own bets, on a real server with the same stand-in
  Python and a stand-in Pikkit. The owner and a member each connect and sync their own Pikkit (each
  ask on that person's session); each ledger holds only its own bets; a note, a Bet button buy and
  the Kalshi history go in the caller's book, read on the caller's key; the files are separate
  (600); removing a member removes their files and their database rows; no session ID in any
  answer or log line. With `BETBOOKS_PG=postgres://...` it also checks the `bets` table (each row
  under its account). Last line `ALL BET BOOK E2E CHECKS PASS`.
