# Deepest Hole World server: run, deploy, switch off

The World server gives Deepest Hole two online features (ROADMAP Phase 5, `NEXT.md` #1 and #2):

- **The weekly World Depth Board.** Signed-in CrazyGames players send their record depth and rebirths; the
  hub's World section shows this week's top 50 and your own rank. Guests can read it, not join it.
- **Shared fields** (their own flag). Players digging the same field number share a room of up to 7 (you
  + 6); real players take rival lanes on the Depth Board and in the world, AI crews fill the rest.

It is one Node process with **no npm dependencies** (`node:http`, `node:crypto`, `node:sqlite`, `node:fs`).
Everything online is **off by default** in the game: with no server URL configured it makes no request at
all and plays exactly as before.

---

## 1. Run it locally

Needs Node 22.13 or newer (Node 24 recommended; `node:sqlite` works there without flags).

```bash
cd server

# 1. A local test key and two test tokens (written to ./data, which git ignores).
node tools/devtoken.mjs --user dev-1 --name Tester_One > data/tok1.txt
node tools/devtoken.mjs --user dev-2 --name Tester_Two > data/tok2.txt

# 2. The server, accepting those tokens and the local game's origins.
PORT=8787 CG_GAME_ID=local-dev JWKS_FILE=./data/dev-jwks.json \
  ALLOWED_ORIGINS='http://localhost:*,http://127.0.0.1:*' node server.mjs
```

PowerShell instead of bash for step 2:

```powershell
$env:PORT='8787'; $env:CG_GAME_ID='local-dev'; $env:JWKS_FILE='./data/dev-jwks.json'
$env:ALLOWED_ORIGINS='http://localhost:*,http://127.0.0.1:*'; node server.mjs
```

Then, from the repo root, run the game (`npx vite`) and open it with the local test switches:

```
http://localhost:5173/?online=http://127.0.0.1:8787&shared=1&mockToken=<contents of data/tok1.txt>
```

- `?online=<url>` points the game at a server (`?online=off` forces it off), `?shared=1` turns shared fields
  on, `?mockToken=<jwt>` is the user token. These switches work **only** on the mock platform and in the
  CrazyGames SDK's `local` environment (localhost). On CrazyGames itself no URL parameter is read, so no
  link can send a real player's token anywhere else.
- A second tab with `tok2.txt` is a second player in the same field. A tab without `mockToken` (or with
  `&token_response=logged_out`, the SDK's own local switch) is a guest: it reads the board, joins the field
  as "Guest 1234", and is told to sign in to join the board.
- Debug hooks (not on CrazyGames): `__dh.online.status()`, `__dh.online.submit()`, `__dh.online.board()`.
- Health check: `curl http://127.0.0.1:8787/health`.

The tests start the server in-process on a random port: `npx vitest run tests/p5-w-server.test.ts`.

---

## 2. Environment variables

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `8787` | Listening port (hosts set it for you). |
| `HOST` | `0.0.0.0` | Listening address. |
| `DATA_DIR` | `./data` | Where `board.sqlite` lives. Put it on a persistent volume. |
| `DB_FILE` | `$DATA_DIR/board.sqlite` | The database file (`:memory:` for throwaway runs). |
| `CG_GAME_ID` | *(empty)* | **Required.** The game's CrazyGames id. Tokens from other games are refused; while empty, every token is refused (everyone counts as a guest). |
| `ALLOWED_ORIGINS` | `https://*.crazygames.com,capacitor://*.crazygames.com` | CORS allow-list, comma separated. Exact origins, `scheme://*.domain` (subdomains only), or `scheme://host:*` (any port). |
| `JWKS_URL` | CrazyGames' JWKS | Public signing keys (`https://userportal.crazygames.com/.well-known/jwks.json`). |
| `JWKS_FILE` | *(empty)* | A local JWKS file instead (local tests with `tools/devtoken.mjs`). Never in production. |
| `TRUST_PROXY` | `0` | `0`: the socket address is the player. `N`: behind N proxies, take the Nth address from the right of `X-Forwarded-For`. Use `1` on Fly.io and Render. |
| `BOARD` | `1` | `0` turns the World Board off (503; the game stays quiet). |
| `SHARED_FIELDS` | `1` | `0` turns shared fields off (503; the game keeps its AI crews). |
| `RETAIN_WEEKS` | `2` | Weeks of board rows kept (this week and the last). Older rows are deleted hourly. |
| `BOARD_ROWS` | `50` | Rows in the top list. |
| `ROOM_SIZE` | `7` | Players per shared field room (2..8). 7 leaves every player's nemesis lane to an AI crew (see DECISIONS). |
| `MEMBER_TIMEOUT_S` | `15` | A player silent this long leaves the room; empty rooms are deleted. |
| `TICK_MS` | `500` | How often clients tick (sent to them on join). |
| `MAX_DEPTH`, `MAX_REBIRTHS` | `100000`, `1000` | Plausibility ceilings for a record. |
| `RECORD_RATE_MPS`, `RECORD_SLACK_M` | `15`, `60` | A record may grow at most this fast since the player's last accepted one. |
| `REBIRTH_EVERY_S` | `300` | One more rebirth allowed per this many seconds (plus one). |
| `FIELD_RATE_MPS`, `FIELD_SLACK_M` | `15`, `5` | In a room, a hole grows at most this fast (faster reports are clamped). |
| `BODY_LIMIT` | `4096` | Largest request body (bytes). |

No secret is needed anywhere: the server only checks signatures with CrazyGames' **public** keys.

**Your `CG_GAME_ID`:** the id CrazyGames gives the game (developer portal). It is also the `gameId` claim in
any real user token of the game.

---

## 3. Deploy

Run **one** instance: rooms and rate limits live in memory, and SQLite wants one writer. One small machine
carries thousands of players (see costs below). Both hosts below terminate HTTPS for you.

### Fly.io

1. Install `flyctl` and sign in (`fly auth login`).
2. In `server/`, create the app without deploying: `fly launch --no-deploy` (it finds the `Dockerfile`; pick a
   region near your players, e.g. `ams` or `fra` for Europe).
3. Make `fly.toml` look like this (keep the app name it chose):

   ```toml
   app = "deepest-hole-world"
   primary_region = "ams"

   [env]
     DATA_DIR = "/data"
     TRUST_PROXY = "1"
     ALLOWED_ORIGINS = "https://*.crazygames.com,capacitor://*.crazygames.com"

   [mounts]
     source = "world_data"
     destination = "/data"

   [http_service]
     internal_port = 8787
     force_https = true
     auto_stop_machines = "off"
     min_machines_running = 1

   [[http_service.checks]]
     interval = "30s"
     timeout = "5s"
     method = "GET"
     path = "/health"
   ```

4. Create the volume (1 GB is plenty): `fly volumes create world_data --size 1 --region ams`.
5. Set the game id: `fly secrets set CG_GAME_ID=<your game id>` (not secret, but kept out of the repo).
6. Deploy: `fly deploy`, then check `curl https://<app>.fly.dev/health`.
7. Keep it at one machine: `fly scale count 1`.

### Render

1. New > **Web Service** > connect the repository.
2. Root directory: `server`. Runtime: **Docker** (uses `server/Dockerfile`), or **Node** with build command
   `echo none` and start command `node server.mjs` (set `NODE_VERSION=24` then).
3. Instance type: a paid one (the free tier sleeps and has no disk). Instances: 1.
4. **Disks** > add a disk mounted at `/var/data`, 1 GB.
5. Environment: `DATA_DIR=/var/data`, `TRUST_PROXY=1`, `CG_GAME_ID=<your game id>`, `ALLOWED_ORIGINS` as above.
6. Health check path: `/health`. Deploy, then `curl https://<service>.onrender.com/health`.

On any other host (Railway, a VPS): run `node server.mjs` (or the Docker image) with `PORT`, `DATA_DIR` on a
persistent disk, `CG_GAME_ID`, and `TRUST_PROXY` matching the number of proxies in front. If the rate limits
ever treat all players as one address, `TRUST_PROXY` is too low.

### The data volume

`DATA_DIR` holds `board.sqlite` (plus SQLite's `-wal` and `-shm` files while it runs). That is the only state.
Losing it loses this week's board, nothing else; backups are optional. Rooms are never written to disk.

---

## 4. Point the game at it

Either set it in code, or at build time:

- `src/config/balance.ts`: `BALANCE.online.url = 'https://<your server>'`, and `sharedFields: true` once the
  shared fields have been tried.
- Or build with env vars (no code change): `VITE_DH_ONLINE_URL=https://<your server> VITE_DH_SHARED=1 npm run build`
  (PowerShell: `$env:VITE_DH_ONLINE_URL='https://...'; npm run build`).

**CORS:** the defaults already allow the game on CrazyGames (`https://*.crazygames.com`, which covers
`<game>.game-files.crazygames.com`, and the iOS app's `capacitor://*.crazygames.com`). For the GitHub Pages
play-test build add its origin, e.g. `ALLOWED_ORIGINS=https://*.crazygames.com,capacitor://*.crazygames.com,https://<user>.github.io`.
(Off CrazyGames there is no CrazyGames account, so Pages players are guests: they read the board and can share
fields as "Guest 1234".)

---

## 5. Protocol

All bodies are JSON. The game posts them as `text/plain` (a CORS "simple" request: no preflight, one round trip,
no cookies). Errors: `400` bad input, `401` token refused (`reason`: `guest`, `expired`, `signature`, `game`, ...),
`403` origin not allowed, `413` body too large, `422` implausible record, `429` rate limit (`Retry-After`), `503`
feature off.

| Endpoint | Body | Answer |
|---|---|---|
| `GET /health` | | `{ ok, week, board, sharedFields }` |
| `GET /v1/board` | | `{ week, endsAt, total, top: [{ rank, name, depth, rebirths }], you: null, guest: true }` |
| `POST /v1/board` | `{ token? }` | the same, `top[i].you` and `you: { rank, depth, rebirths }` for a valid token |
| `POST /v1/board/submit` | `{ token, depth, rebirths }` | `{ ok, week, best: { depth, rebirths }, rank, total }` |
| `POST /v1/field/join` | `{ token?, field, depth, rb, ls, lt, ld }` | `{ sid, room, field, me, players, tickMs, size }` |
| `POST /v1/field/tick` | `{ sid, depth, rb, ls, lt, ld }` | `{ room, depth, players }`, or `404 { error: 'gone' }` (join again) |
| `POST /v1/field/leave` | `{ sid }` | `{ ok }` |

A player in `players`: `{ id, name, guest, n, depth, rb, ls, lt, ld, age }`: a random per-session id (never
the CrazyGames id), the verified username (null for a guest, who shows as "Guest n"), hole depth, rebirths,
lift (`ls` 0 at the bottom, 1 riding up, 2 on the lawn, 3 riding down; `lt` ride progress; `ld` ride
seconds), and `age` (ms since their last tick).

**Token verification** (docs.crazygames.com/sdk/user, `getUserToken`): the game asks the SDK for a fresh
token with `{ signingKeyType: 'IN_GAME_AUTH' }` each time (tokens live one hour; the SDK refreshes them;
the game never stores one). The server checks: compact JWS, `alg` exactly `RS256`, the signature against the
JWKS key with the token's `kid` (keys cached 6 h, re-fetched at most once a minute on an unknown `kid` or a
failed signature), `exp` (30 s leeway), `iat`/`nbf` not in the future, and `gameId` equal to `CG_GAME_ID`.
The docs name no issuer or audience claim, so none is checked. Usernames must match CrazyGames' rule (letters,
digits, `.` and `_`).

---

## 6. Costs

Per player, per minute:

- **World Board only:** about 1 request (at most one record submission a minute, after a sell or a new
  record; one board fetch each time the World section is opened; nothing while it is closed).
- **With shared fields:** about 120 more (a tick every 0.5 s, ~150 bytes up, ~100 bytes per other player
  down), plus a join per field and per network hiccup.

A tick costs microseconds of CPU, so one small machine (shared CPU, 256-512 MB) handles a few thousand
concurrent shared-field players; the board is a handful of indexed SQLite queries per request.

---

## 7. Privacy

- **Stored on disk (the board):** per player and week, the CrazyGames user id, username, record depth,
  rebirths and timestamps. Nothing else: no avatar, no IP address, no device data. Rows older than
  `RETAIN_WEEKS` (2) weeks are deleted, so a player's data is gone two weeks after they stop playing.
- **Public:** the board shows usernames, depths and rebirths (never user ids).
- **In memory only:** shared field rooms (username or guest number, depth, lift, rebirths), shown to the
  other players of the same room and gone 15 s after the player leaves; IP addresses, user ids and session
  ids as rate-limit keys, forgotten after 10 idle minutes.
- The server writes no per-request logs.
- Guests (no CrazyGames account) never reach the disk.
- Suggested line for the game's privacy text: "If you are signed in to CrazyGames, your username, deepest
  record and rebirth count appear on the weekly World Depth Board for two weeks."

---

## 8. Turn it off

- **In the game:** leave `BALANCE.online.url` empty (the default) and build without `VITE_DH_ONLINE_URL`:
  no request, no World tab, AI crews only. `sharedFields: false` keeps the board and drops shared fields.
- **On the server, without a new game build:** `BOARD=0` and/or `SHARED_FIELDS=0` and restart. The game
  gets 503 and quietly keeps its AI crews and its old board.
- **Stop the server:** the game notices nothing beyond an error line in the World section ("can't be reached
  right now"); shared fields fall back to AI crews after three failed ticks (1.5 s when the server refuses
  connections, up to 18 s when requests hang until their 6 s timeout) and retry with a back-off of 4 s up to
  a minute. (Browsers do print failed requests in the developer console.)
