# @labib/relay

Labib Connect's relay (docs/PLAN.md, 5.4): the one address, `wss://relay.labib.bot`, where a person's computer and their phone (or another computer) meet. It copies the
**end-to-end encrypted** channel between them and **never reads it**: the keys exist only on the two ends (the phone pins the computer's key from the pairing QR), so the relay
sees sealed bytes, five bytes of framing, and the address each side connected from. **The one exception is a phone notification** (below): its title and text pass here readable, on their way to Google. It also asks the backend to **wake a paused cloud computer** when a phone joins an empty room.

TypeScript on Node 22, [`ws`](https://github.com/websockets/ws), `@appubot/protocol` (the same `connect.ts` / `connectTicket.ts` the apps use). No database: all state is sockets.

The wire protocol is the one AppuBot's open clients already speak, so no client changed. It is written down in
[docs/contracts/backend-api.md](../../docs/contracts/backend-api.md), section 6, and played in miniature by the desktop's test relay (`apps/desktop/src/main/core/testing/fakeRelay.ts`).

```
src/
  relay.ts     the relay: HTTP + WebSocket upgrade, rooms, frames, limits, heartbeats, drain
  config.ts    every setting, from the environment (see .env.example)
  push.ts      /push: phone notifications: who may send, limits, what is let through
  fcm.ts       Firebase: the service account, the access token, one message, what each answer means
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
queued bytes for a phone or computer that doesn't read (past it the phone is dropped with `1013` and reconnects). Every socket is pinged every `HEARTBEAT_MS`; one that says nothing at all (no message, no pong, not a byte) through `HEARTBEAT_MISSES` beats in a row (3) is dropped, and the log says so. A phone is also pinged after every 64 KB sent to it, so one still downloading a long message on a slow link is heard from as its pieces arrive.
On SIGTERM the relay stops taking sockets, tells every computer `1012 restart <n>` (n grows with how many there are: they come back spread over that long), closes the phones, and exits.

Other routes: `GET /health` (200 `{"ok":true,"push":true|false}`, `push` being whether phone notifications can go out; 503 while draining), `GET /stats` (counts and refusals by reason; needs `STATS_TOKEN`), `/push` (next).

### Wake on join

The relay can't tell what a room is: it sees only a key's fingerprint. The **backend** can: when a cloud computer asks for its relay pass with its backend token (`POST /v1/connect/ticket`), the backend records `room -> computer`
(table `relay_rooms`). When a phone joins an empty room the relay answers `no_host` as always and, without holding the join up, calls

```
POST {BACKEND_URL}/v1/relay/wake        Authorization: Bearer {BACKEND_TOKEN}        { "room": "<26 chars>" }
200 { ok, state, woke }   woken, waking or already running      404 no computer has that room      409 it may not run (on hold, ended, suspended)
```

and the backend queues the same wake job a client's `start` would. The phone's next try (the app retries) finds the computer. A room is asked about at most every 30 s; a room the backend doesn't know isn't asked about for 10 minutes;
only 8 calls are in flight. A failing backend never changes what the phone is told. A cloud computer's own address (`wss://<host>/secure`) doesn't need the relay at all; this is for rooms that do go through it.

## Phone notifications (`/push`)

A phone whose app is closed hears of a finished or waiting bot through Firebase Cloud Messaging. The phone gives each computer it pairs with its Firebase token over the encrypted channel;
the computer asks the relay to send; the relay, which holds the one Firebase key, sends. The contract is `packages/protocol/src/push.ts`, the computer's side `apps/desktop/src/main/core/services/push.ts`.

```
GET  /push   200 { nonce }
POST /push   { messages: [{ token, platform, title?, body, collapse?, data }] }     1 to 10, 32 KiB at most
             x-push-key, x-push-nonce, x-push-sig   the computer's Ed25519 key, the nonce, its signature over "appubot-push-v1\n" + nonce + SHA-256(body)
             x-connect-ticket                       the relay pass
200 { results: [{ status, retryAfter? }], nonce }   sent; drop (the token is dead: the computer forgets it); retry; limited; failed
else { error, nonce?, retryAfter? }                 401 auth, 400 bad_request, 413 too_big, 403 blocked, 429 rate_limited, 503 push_unavailable
```

**Who may send.** All three are needed: the signature of the computer's own key over a nonce that opens one request and lives five minutes; the relay pass the backend signed for that key's room (always, whatever `RELAY_TICKETS` says), which
only a computer signed in to a Labib account has; and the phone's token, which only the computers it paired with were told. Google refuses a token of any other app (`restricted_package_name`), so the key can't be used to
notify anything but Labib. When a person unpairs a computer or switches notifications off, the phone ends its token, so a computer that kept it can't use it.

**Limits** (all in [.env.example](.env.example)): 240 calls a minute per address, 30 requests a minute per computer, 120 messages a minute per account, 20 a minute and 200 an hour per phone whoever sends, 200 on their way to Google at once, 10 wrong
signatures a minute per address. Only the contract's fields are passed on; long texts are cut (120 and 400 characters).

**When Firebase is in trouble** the relay tries nothing again by itself: the computer has a queue (4 tries in 2 minutes) and is told how long to wait. After three failures in a row, or a "too many" (429), nothing at all goes to Google until a wait
is over (10 s doubling to 5 minutes; a minute for 429; or its `Retry-After`). If Google refuses the key itself (deleted, no role, the API off), `/push` answers `push_unavailable`, `/health` says `"push":false`, and Google is asked again every 10 minutes.
Without a key the relay does everything else as before, and a computer that asks is told to leave it for an hour.

**Who can read a notification.** The relay (in memory, until Google has answered; nothing is stored or logged) and Google (Firebase Cloud Messaging carries it to the phone and keeps it for up to a day while the phone is off) can read its title and text, up to 240 characters of what the bot
said, and the ids that open the chat. This is outside the end-to-end encryption. With **previews off** in the phone's settings the computer sends only "Ada finished" and the like. Sealing the text for the phone would take a data-only message and native code in the phone app that opens it with the app closed.

### Switching it on (the owner, once)

1. **Firebase project**: [console.firebase.google.com](https://console.firebase.google.com), Create a project (Google Analytics is not needed). In it: Add app, **Android**, package name `sa.labib.app` exactly, no SHA-1 needed. Download **`google-services.json`**: it is for the phone app's build, not for the relay
   ([labib/mobile/README.md](../mobile/README.md), "Push notifications").
2. Project settings, Cloud Messaging: **Firebase Cloud Messaging API (V1)** must say Enabled.
3. **Service account**: [console.cloud.google.com](https://console.cloud.google.com), the same project, IAM & Admin, Service Accounts, Create service account, name `labib-relay-push`. Role: **Firebase Cloud Messaging API Admin** (`roles/firebasecloudmessaging.admin`), no other. (Smaller still: a custom role holding only
   `cloudmessaging.messages.create`, the one permission the relay uses.) Don't use the "Generate new private key" button in Firebase's own settings: that account can do far more than send.
4. Open the account, Keys, Add key, Create new key, **JSON**. A file is downloaded once.
5. Its base64, on Windows, straight to the clipboard: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\path\to\key.json")) | Set-Clipboard` (Linux: `base64 -w0 key.json`; Mac: `base64 -i key.json | pbcopy`).
6. On CranL, the relay's app (`relay.labib.bot`), environment variables: **`FIREBASE_SERVICE_ACCOUNT`** = that text, as a secret. Redeploy.
7. `curl https://relay.labib.bot/health` must answer `{"ok":true,"push":true}`: the relay asks Google at start whether the key may send (nothing is sent). If it says `false`, the app's log says why in one line starting with `push:`.
8. Delete the downloaded key file and empty the clipboard. To change the key: make a new one, set it, redeploy, then delete the old one in Google Cloud.

A computer that asked before the key was there asks again within about an hour, or at once when Labib is restarted on it.

### Left for the iPhone

Off until there is an Apple Developer account: the phone app registers no iPhone (`IOS_FCM_READY=false`), and the relay answers `failed` for one. To do then: an APNs key (.p8) from the Apple account uploaded in the Firebase project (Cloud Messaging, Apple app configuration); an Apple app `sa.labib.app` in the project and its
`GoogleService-Info.plist` in the build; `@react-native-firebase/messaging` in the phone app for a Firebase token in place of the APNs one, then `IOS_FCM_READY=true`; and in the relay an `apns` block beside `androidMessage` in `src/fcm.ts` (`apns-collapse-id`, `apns-priority`, sound) with `ios` let through in `src/push.ts`.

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
| `FIREBASE_SERVICE_ACCOUNT` | base64 of the Firebase service account's JSON: phone notifications. Optional: without it, or with one that can't be used, everything else works and `/health` says `"push":false` ("Switching it on", above) |
| `TRUST_PROXY` | `1` behind CranL's edge, so the address of each phone and computer is the one the edge saw. If it is wrong, every client looks like it comes from the edge and the per-address limits bite everyone |
| `PORT` | the port the app listens on (8080) |

On the **backend** set `RELAY_TOKEN` (the route `POST /v1/relay/wake` is closed until it is) and `CONNECT_TICKET_SECRET_HEX` (already required).

## Deploying on CranL

The image was built and started locally; the CranL steps are written from its public documentation and were not run against the live service: check each in the dashboard.

1. **Image**: build from the repository root, `docker build -f Dockerfile.relay -t labib-relay .` (the Dockerfile copies the workspace and installs only the relay and what it needs). In CranL: a new **app** in the project that is in region
   **`riyadh-1`**, built from the repository with that Dockerfile path (or from a pushed image).
2. **Port and health**: the app listens on `PORT` (8080); health check `GET /health`. CranL's edge terminates TLS and forwards WebSocket upgrades: confirm in the app's settings that WebSockets and long-lived connections are allowed,
   and that its idle timeout is longer than `HEARTBEAT_MS` (20 s) twice over (the relay pings every socket, the computer pings every 10 s as well).
3. **Environment**: the variables above, as the app's secrets (`BACKEND_TOKEN`, `FIREBASE_SERVICE_ACCOUNT`) and settings.
4. **One instance**: rooms live in this process's memory, so a computer and the phones that join it must reach **the same instance**. Run one (a 0.5-1 vCPU and 512 MB hold thousands of computers; the sockets are idle most of the time). More than one needs a
   shared room table and sticky routing by room, which this relay does not do.
5. **Domain**: `relay.labib.bot` -> this app (CNAME to what CranL gives), TLS certificate issued for it (PLAN.md, section 7, question 12).
6. **Check**: `curl https://relay.labib.bot/health` answers `{"ok":true,...}`; then sign in on a desktop build, pair a phone and watch `GET /stats` (`hosts`, `phones`).
7. **Deploys**: CranL stops the old instance with SIGTERM: the relay drains (every computer is told `restart <n>` and comes back spread over a few seconds, phones reconnect). Give it a stop grace period of at least `DRAIN_MS` + 5 s (20 s).

## What the tests prove

- `test/relay.test.ts` speaks the protocol with raw sockets: challenge, signature, every refusal and its close code, the pass, rooms kept apart, frames forwarded byte for byte (including bytes that look like the relay's own frames), presence (`no_host`, `host_gone`, replaced), limits, heartbeats, drain, wake on join, and that the source never touches the channel's keys.
- `test/push.test.ts`: the service account (good, broken, never quoted), the sender against a local Google (`test/fakeGoogle.ts`: access token kept and renewed, dead tokens, Firebase down, a refused key), and `/push` over HTTP: right and wrong proof, passes, limits, sizes, and nothing secret or private in the log.
- `test/pushreal.test.ts`: the desktop's **real** notification code through this relay: phones reached, a dead token forgotten, a relay restart, and quiet when notifications are off.
- `test/units.test.ts`: configuration, the limiters, the wake call (cooldown, unknown rooms, a backend that is down).
- `test/realclients.test.ts` runs **AppuBot's real code through this relay**: a full desktop core as the computer (its `ConnectService` dials `/host`, signs, shows the pass, pings, redials), `packages/client` as the phone (`relaySession`, `relayFetch`, `GatewayClient`):
  pair by code, a gateway socket, a memory over three channel messages, a file of two windows up and down, several phones at once, two cores lending folders to each other, a relay restart, a bad pass, and a wake of a real `@labib/server` computer.
