# @labib/relay

Labib Connect's relay (docs/PLAN.md, 5.4): the one address, `wss://relay.labib.bot`, where a person's computer and their phone (or another computer) meet. It copies the
**end-to-end encrypted** channel between them and **never reads it**: the keys exist only on the two ends (the phone pins the computer's key from the pairing QR), so the relay
sees sealed bytes, five bytes of framing, and the address each side connected from. It also asks the backend to **wake a paused cloud computer** when a phone joins an empty room.

TypeScript on Node 22, [`ws`](https://github.com/websockets/ws), `@appubot/protocol` (the same `connect.ts` / `connectTicket.ts` the apps use). No database: all state is sockets.

The wire protocol is the one AppuBot's open clients already speak, so no client changed. It is written down in
[docs/contracts/backend-api.md](../../docs/contracts/backend-api.md), section 6, and played in miniature by the desktop's test relay (`apps/desktop/src/main/core/testing/fakeRelay.ts`).

```
src/
  relay.ts     the relay: HTTP + WebSocket upgrade, rooms, frames, limits, heartbeats, drain
  config.ts    every setting, from the environment (see .env.example)
  wake.ts      the call to the backend that wakes a room's computer (cooldown, negative cache, bounded concurrency)
  limits.ts    window counter, token bucket, tally
  main.ts      the process (SIGTERM drains)
  publicKey.ts prints the ticket public key from the backend's secret
test/          vitest: the protocol with raw sockets, units, and AppuBot's real client + a real desktop core through the relay
```

## The protocol, briefly

| | |
|---|---|
| Computer | `WS /host`, header `x-connect-pubkey` = base64 of its 32-byte Ed25519 key. The relay sends `{"t":"challenge","nonce"}`; the computer answers `{"t":"auth","sig","ticket"}`: its signature over `"appubot-connect-host-v1\n" + nonce`, and the **relay pass** the backend signed for this room. Then `{"t":"ready","room"}`, or `{"t":"error","reason"}` and a close. |
| Room | `base32(SHA-256(key))[0:26]`. Whoever proves the key owns it; a second socket proving the same key replaces the first (`4009`). |
| Relay pass | `v1.<payload>.<signature>` signed by the backend (`POST /v1/connect/ticket`); checked here with the backend's **public** key (`verifyConnectTicket`): it names the room and runs out after 7 days. No pass, a bad one, another room's, or an old one: `ticket_required`, close `4011`. |
| Phone | `WS /join/<room>`. `{"t":"ready"}` when the computer is there, else `{"t":"no_host"}` and a close (and the backend is asked to wake it). `host_gone` as the close reason when the computer leaves. |
| Frames | on the computer's socket, binary `[type u8][stream u32 BE][payload]`: `OPEN` (a phone came: its address), `DATA` (the phone's binary messages, and the computer's answers), `CLOSE`, `PING` (echoed). The payload is copied untouched. |
| Close codes | `1012` restart (`restart <seconds>` spreads the computers' return), `4004` full, `4008` too many computers from one address, `4009` replaced, `4011` pass required, `4029` rate limited; to a phone `1013` when it can't keep up, `1009` for a message over the limit, `1008` for a refusal. A `429` with `Retry-After` before the upgrade when an address dials too fast. |

Limits (all in [.env.example](.env.example)): frame size (1 MiB), computers and phones in total, per address and per room (32 phones), host dials / joins / wrong signatures per minute per address, messages per second per socket,
queued bytes for a phone or computer that doesn't read (past it the phone is dropped with `1013` and reconnects). Every socket is pinged every `HEARTBEAT_MS`; one that says nothing at all (no message, no pong, not a byte) through `HEARTBEAT_MISSES` beats in a row (3) is dropped, and the log says so.
On SIGTERM the relay stops taking sockets, tells every computer `1012 restart <n>` (n grows with how many there are: they come back spread over that long), closes the phones, and exits.

Other routes: `GET /health` (200, or 503 while draining), `GET /stats` (counts and refusals by reason; needs `STATS_TOKEN`).

### Wake on join

The relay can't tell what a room is: it sees only a key's fingerprint. The **backend** can: when a cloud computer asks for its relay pass with its backend token (`POST /v1/connect/ticket`), the backend records `room -> computer`
(table `relay_rooms`). When a phone joins an empty room the relay answers `no_host` as always and, without holding the join up, calls

```
POST {BACKEND_URL}/v1/relay/wake        Authorization: Bearer {BACKEND_TOKEN}        { "room": "<26 chars>" }
200 { ok, state, woke }   woken, waking or already running      404 no computer has that room      409 it may not run (on hold, ended, suspended)
```

and the backend queues the same wake job a client's `start` would. The phone's next try (the app retries) finds the computer. A room is asked about at most every 30 s; a room the backend doesn't know isn't asked about for 10 minutes;
only 8 calls are in flight. A failing backend never changes what the phone is told. A cloud computer's own address (`wss://<host>/secure`) doesn't need the relay at all; this is for rooms that do go through it.

## Run it

```sh
pnpm install                                   # repository root; ELECTRON_SKIP_BINARY_DOWNLOAD=1 skips the desktop app's binary
cp labib/relay/.env.example labib/relay/.env   # RELAY_TICKETS=off for a local relay with no backend
pnpm --filter @labib/relay dev                 # :8080
pnpm --filter @labib/relay typecheck
pnpm --filter @labib/relay test
```

To point a desktop build at a local relay, set `connect.relayUrl` in the core's deps (tests do), or the `APPUBOT_CONNECT_URL` environment variable.

## Environment

The full list, with comments, is [.env.example](.env.example). **Production** needs:

| Variable | What it is |
|---|---|
| `CONNECT_TICKET_PUBLIC_KEY_HEX` | 64 hex chars: the public key of the backend's `CONNECT_TICKET_SECRET_HEX`. `CONNECT_TICKET_SECRET_HEX=<secret> pnpm --filter @labib/relay public-key` prints it. The relay never holds the secret |
| `RELAY_TICKETS` | `require` (default). `off` is for development only: anyone could then use the relay |
| `BACKEND_URL`, `BACKEND_TOKEN` | `https://run.labib.bot` and the backend's **`RELAY_TOKEN`** (>= 32 chars, the same value on both): without them there is no wake |
| `TRUST_PROXY` | `1` behind CranL's edge, so the address of each phone and computer is the one the edge saw. If it is wrong, every client looks like it comes from the edge and the per-address limits bite everyone |
| `PORT` | the port the app listens on (8080) |

On the **backend** set `RELAY_TOKEN` (the route `POST /v1/relay/wake` is closed until it is) and `CONNECT_TICKET_SECRET_HEX` (already required).

## Deploying on CranL

The image was built and started locally; the CranL steps are written from its public documentation and were not run against the live service: check each in the dashboard.

1. **Image**: build from the repository root, `docker build -f Dockerfile.relay -t labib-relay .` (the Dockerfile copies the workspace and installs only the relay and what it needs). In CranL: a new **app** in the project that is in region
   **`riyadh-1`**, built from the repository with that Dockerfile path (or from a pushed image).
2. **Port and health**: the app listens on `PORT` (8080); health check `GET /health`. CranL's edge terminates TLS and forwards WebSocket upgrades: confirm in the app's settings that WebSockets and long-lived connections are allowed,
   and that its idle timeout is longer than `HEARTBEAT_MS` (20 s) twice over (the relay pings every socket, the computer pings every 10 s as well).
3. **Environment**: the variables above, as the app's secrets (`BACKEND_TOKEN`) and settings.
4. **One instance**: rooms live in this process's memory, so a computer and the phones that join it must reach **the same instance**. Run one (a 0.5-1 vCPU and 512 MB hold thousands of computers; the sockets are idle most of the time). More than one needs a
   shared room table and sticky routing by room, which this relay does not do.
5. **Domain**: `relay.labib.bot` -> this app (CNAME to what CranL gives), TLS certificate issued for it (PLAN.md, section 7, question 12).
6. **Check**: `curl https://relay.labib.bot/health` answers `{"ok":true}`; then sign in on a desktop build, pair a phone and watch `GET /stats` (`hosts`, `phones`).
7. **Deploys**: CranL stops the old instance with SIGTERM: the relay drains (every computer is told `restart <n>` and comes back spread over a few seconds, phones reconnect). Give it a stop grace period of at least `DRAIN_MS` + 5 s (20 s).

## What the tests prove

- `test/relay.test.ts` speaks the protocol with raw sockets: challenge, signature, every refusal and its close code, the pass, rooms kept apart, frames forwarded byte for byte (including bytes that look like the relay's own frames), presence (`no_host`, `host_gone`, replaced), limits, heartbeats, drain, wake on join, and that the source never touches the channel's keys.
- `test/units.test.ts`: configuration, the limiters, the wake call (cooldown, unknown rooms, a backend that is down).
- `test/realclients.test.ts` runs **AppuBot's real code through this relay**: a full desktop core as the computer (its `ConnectService` dials `/host`, signs, shows the pass, pings, redials), `packages/client` as the phone (`relaySession`, `relayFetch`, `GatewayClient`):
  pair by code, a gateway socket, a memory over three channel messages, a file of two windows up and down, several phones at once, two cores lending folders to each other, a relay restart, a bad pass, and a wake of a real `@labib/server` computer.
