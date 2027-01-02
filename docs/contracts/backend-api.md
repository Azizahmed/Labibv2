# Backend API contract (phase 5.0)

What the Labib apps (desktop, later phone) ask of the cloud backend, derived from AppuBot's client code and tests, and
what `labib/server` answers. Written in English so the relay and headless tasks can read it; the plan is in Arabic
([PLAN.md](../PLAN.md), section 5, "المرحلة 5").

Sources read (all paths relative to the repository root):

| File | What it fixes |
|---|---|
| `packages/client/src/cloudApi.ts` | every HTTP request the apps make: method, path, auth, body, which schema checks the answer |
| `packages/protocol/src/cloud.ts` | the zod schemas of every request and answer, the error codes, the deep links |
| `packages/protocol/src/connectTicket.ts`, `connect.ts` | the relay pass, the relay's wire protocol, the end-to-end channel |
| `apps/desktop/src/main/core/services/cloudAccount.ts` | when the requests are made, how errors are handled, the sign-in and pairing flows |
| `apps/desktop/src/main/core/services/cloudFake.ts` | the fake backend: the rules each route keeps (teams, seats, states), the best statement of intended behaviour |
| `cloudAccount.test.ts`, `cloudAccount.teams.test.ts`, `cloudAccount.requests.test.ts`, `gateway.cloud.test.ts`, `connect.test.ts`, `testing/fakeRelay.ts` | the behaviour the app relies on |
| `apps/desktop/src/main/electron/cloudLinks.ts` | the deep links the browser hands back |

`cloudFiles.ts`, `cloudPages.ts`, `cloudCache.ts`, `cloudExport.ts` make **no backend request**: files, pages, caches and the
export zip travel over the end-to-end channel to the computer (or are local files). The backend is never in the data path.

Conventions marked **(assumed)** are not settled by the code: they are our decision or a guess to verify.

---

## 1. Conventions

- **Base URL**: `CoreDeps.cloudBackendUrl`, default `CLOUD_BACKEND_URL` (`cloudAccount.ts:36`, `https://account.appubot.com`). Labib's is
  `SITE.api` = `https://run.labib.bot` (`labib/packages/brand`). Phase 1's rebrand changes the constant (a line registered in
  `docs/UPSTREAM.md`).
- **Prefix**: every API route is under `/v1` (`CLOUD_API_PREFIX`, `cloud.ts:21`). Browser pages are at the root (`/sign-in`, `/account`, ...).
- **Format**: JSON in, JSON out, UTF-8. A request with a body sends `content-type: application/json`; every request sends `accept: application/json`.
  The client parses the answer even on errors; an empty body is read as `null`.
- **Auth**: `Authorization: Bearer <session token>` (the token is `cs_...`). Routes marked *public* take none (the client sends the
  header anyway when signed in, except `auth: false` calls: `/auth/token`).
- **Time zone header**: every request carries `x-appubot-time-zone: <IANA zone>` when the device can say (`TIME_ZONE_HEADER`, `cloud.ts:26`;
  `cloudApi.ts:75`). The backend keeps the owner's zone and tells their computer (`POST /control/locale`).
- **Language header**: the Windows app and the web app say `x-labib-language: ar|en` (`LANGUAGE_HEADER`) with their first request and again when
  the language changes there. The backend keeps the latest (`accounts.locale`) and tells the computer, whose agents write in it by default.
  Each heartbeat's answer carries `timeZone` and `locale` too, so a computer that was asleep hears of a change. A team's computer gets neither.
- **Timeouts** (client side, `cloudApi.ts`): 20 s by default; `pair`, `devices` and `devices/remove` wait up to `CLOUD_PAIR_WAIT_MS` = 240 s
  (the backend wakes the computer first); `repair` 40 s. The server waits for a waking computer at most 200 s.
- **Opening a sleeping computer's address wakes it** (`COMPUTE_PROVIDER=host`, as on Agent37 and CranL): nginx hands a request that
  gets no answer to labib-hostd's `/knock`, which (with nginx's knock token) starts a computer in idle sleep for `/secure` (the apps), `/telegram/…` (Telegram) and `/hooks/<platform>/<channel>` (WhatsApp, Teams).
  The backend learns it from the first heartbeat (`asleep` -> `running`, with a whole idle window before the next pause).
- **A read never wakes the computer** (`GET /overview`, `/computer`, `/computer/notices`, `/computer/access-log`, `/computer/backups`
  and `/computer/devices` in Labib). Wakes happen on `start`, `pair`, `desktop`, `export-start`.
- **Request budget**: the app reads `GET /overview` about every two minutes with the window open (`cloudAccount.requests.test.ts`), nothing for a
  free user; rate limits must leave room for that (the server allows 300 requests/min per address, 240 per account by default).
- **Idempotency**: `POST /computer/repair` with the same `requestId` is the same repair. `POST /webhooks/*` deliveries are idempotent. Other POSTs are not.

### 1.1 Errors

Every non-2xx answer is (`CloudErrorSchema`, `cloud.ts:1028`; parsed at `cloudApi.ts:87`):

```json
{ "error": { "code": "<CloudErrorCode>", "message": "<sentence for the user>", "retryAfter": 12 } }
```

`message` is shown to the user as is. `retryAfter` (seconds, optional) rides `429`. A body that isn't this shape becomes `unauthorized` (for 401) or
`internal` (anything else) on the client. A 2xx whose body fails the route's schema becomes `bad_answer` on the client ("update the app").

| code | HTTP | meaning, and what the client does |
|---|---|---|
| `unauthorized` | 401 | no, unknown, expired or revoked session. **The client signs out** (`onUnauthorized`, `cloudAccount.ts:531`: forgets the token, saved view and caches) |
| `invalid_request` | 400 | body or query failed validation, or the body is too large: 1 MiB at most, except the sealed shelf's (4 MiB and a little) and `POST /photos/make`'s (its pictures' limit) |
| `not_found` | 404 | unknown route (the client then falls back: `/overview` 404 -> reads the parts, `cloudApi.ts:125`), or a team the person isn't on |
| `rate_limited` | 429 | with `retryAfter` and `Retry-After` header |
| `signups_closed` | 503 | "sold out for now", for new customers only; `account.signupsOpen` is `false` too. Someone who has or had a plan (or buys for a team that has one) is never refused with it, and reads `signupsOpen: true` |
| `no_subscription` | 409 | no plan / no computer (`start`, `desktop`, `pair`, `portal`...) |
| `not_ready` | 409 | still being set up, or setting up failed |
| `on_hold` | 409 | payment on hold |
| `export_only` | 409 | plan ended, computer stopped, kept until `exportUntil` |
| `suspended` | 409 | stopped by the operator |
| `email_unverified` | 403 | the account's email isn't proved to be its person's (made with a password; section 2.1, "Whose email it is"): checkout, buying spoken hours, sending invites, answering an invite by its id and asking to join a workspace are refused until it is |
| `conflict` | 409 | already subscribed, same plan, no change waiting, card declined on a change, a change's payment not confirmed yet... |
| `not_admin` | 403 | team: only an admin may |
| `seat_limit` | 409 | team: no free seat to invite; seats below the people on the team; a seat that can't be dropped |
| `plan_limit` | 409 | team: more people than the plan takes |
| `last_admin` | 409 | team: the last admin can't go |
| `invite_invalid` | 409 | invite gone, lapsed, used, or for another email |
| `repair_running` | 409 | a fix is running |
| `invalid_code` | 404 | team workspaces: no such join code, or its team is archived or gone |
| `expired` | 410 | team workspaces: the join code ran out (7 days) or was replaced |
| `already_member` | 409 | team workspaces: the person asking to join is on the team already |
| `provider_error` | 502 | CranL, EdfaPay or the computer's control API failed |
| `catalog_missing` | - | declared by the protocol; Labib's catalog is static, never sent |
| `internal` | 500 | |

`CloudApiError.isState` is true for `on_hold`, `export_only`, `suspended`, `not_ready`, `no_subscription`: the apps explain instead of retrying.
`device_limit` is **not** a backend code: the Mac raises it itself when the *computer* answers 409 to `/api/pair`.

---

## 2. Routes

(Team workspaces: §2.4.1.)

Auth: **P** public, **S** session token, **C** a cloud computer's backend token (`bk_...`), **W** signed webhook. Client = the call in `cloudApi.ts`
(line) and the service method in `cloudAccount.ts`. Schemas are in `packages/protocol/src/cloud.ts` (line).

### 2.1 Sign-in and session

| Method path | Auth | Request | Answer | Client |
|---|---|---|---|---|
| `GET /sign-in?challenge&state&redirect` | P | query `CloudSignInQuerySchema` (`cloud.ts:295`): `challenge` = 43 chars base64url (SHA-256 of the verifier), `state` 8-200, `redirect` <= 400 | HTML page (the browser round trip, section 3) | opened by `startSignIn`, `cloudAccount.ts:488`; URL built by `startPkce`, `cloudApi.ts:236` |
| `POST /v1/auth/token` | P | `CloudAuthPkceRequestSchema` (`cloud.ts:293`): `{ code (16-200), codeVerifier (43-128), device }` | `CloudAuthTokenResponseSchema` (`cloud.ts:279`): `{ token, session: { account, device, expiresAt } }` | `redeemGrant`, `cloudApi.ts:105`; `finishSignIn`, `cloudAccount.ts:511` |
| `GET /v1/auth/session` | S | - | `CloudSessionSchema` (`cloud.ts:276`) | `session`, `cloudApi.ts:110` |
| `POST /v1/auth/signout` | S | `{}` | `{ ok: true }` | `signOut`, `cloudApi.ts:111`; failures are ignored, the token is forgotten anyway |
| ~~`POST /v1/auth/firebase`~~ | | `CloudAuthFirebaseRequestSchema` (`cloud.ts:287`) | | `signInWithFirebase`, `cloudApi.ts:99`. **Removed in Labib** (404 `not_found`): no Firebase (PLAN decision 2). Nothing in the apps calls it (scripts and dev fakes only). Replaced by the next two rows |

`device` is `{ name: 1-80 chars, platform: macos|windows|linux|ios|android|web }` (`CloudDeviceSchema`, `cloud.ts:217`). The Mac sends its host name and
`process.platform` (`cloudAccount.ts:273`).

**Labib additions (not called by AppuBot's client)**, used by the sign-in page and by scripts or a phone without a browser:

| Method path | Auth | Request | Answer |
|---|---|---|---|
| `GET /sign-up?challenge&state&redirect` (or `?next`) | P | as `/sign-in` | the same HTML page as `/sign-in`: Google (when set), then an email and its code. A new email makes an account, a known one signs in; the page never says which |
| `GET /auth/google/start?challenge&state&redirect` (or `?next`) | P | as `/sign-in` | 302 to Google (OpenID Connect, code + PKCE, `state`, `nonce`); the flow waits in a signed cookie for 10 minutes | 404 without `GOOGLE_CLIENT_ID`/`_SECRET` |
| `GET /account/google` | web session | - | 302 to Google, as `/auth/google/start`, to connect Google to the account that is signed in (`/account` has the button and says when it is connected) | the account's own email must be confirmed. On the way back the session must still be open, and the Google account's email verified and the account's own; one that belongs to another account is refused without saying whose. A refusal changes nothing |
| `GET /auth/google/callback?code&state` | P | Google's answer | the app: a page that opens `<redirect>?code=<grant>&state=<state>`; the web: a page that goes on to `next` by itself (after a redirect the browser would hold back the `SameSite=Strict` session cookie) | the email must be verified by Google. Google's account id finds its account; else the same email's account is linked (one never verified is taken over: "Whose email it is"); else a new one |
| `GET /forgot-password`, `GET /reset-password` | P | | 302 to `/sign-in?lang=..` | customers have no password to reset: old links and bookmarks lead to sign-in. The `POST`s behind these pages, and `POST /sign-in/password` and `/sign-up/password`, are gone (404) |
| `POST /v1/auth/password/sign-in`, `/v1/auth/password/sign-up` | P | `{ email, password, name?, device }` | `CloudAuthTokenResponseSchema` | **kept only for the website as published before the one-step sign-in**; no app calls it. To be closed once the new website is out. A wrong email and a wrong password answer the same 401 (`reason: 'credentials'`); 30 a minute per client address, 10 per 10 minutes per account (`rate_limited`). Sign-up: 10+ characters, not a common one or the email (`invalid_request`, `reason: 'weak'`); a taken email is a sign-in; `signups_closed` when closed; the email is unverified and its code goes there at once |
| `GET /fonts/<hash>-<file>.woff2` | P | - | the pages' font, from `labib/packages/brand/assets/fonts`; kept a year (`immutable`), the name changes with the file |
| `POST /sign-in/otp/request` | P (served with `OTP_SENDER=email`, or `dev` outside production; 404 otherwise) | `{ identifier, locale? }` (email, or mobile with country code; `locale`: `ar` or `en`, the asking page's language for the email. Optional: without it `x-labib-language` is read, and an unknown value is ignored) | `{ sent: true, ttlSeconds: 600 }`. Never says whether the address has an account. 429 `rate_limited` past 1 per 30 s, 5 per 15 min or 20 a day per address, and past 30 emails in 15 minutes per client address (codes and an administrator's reset together). `provider_error` when the code couldn't be sent. A wrong or old code is `invalid_request` with `reason: 'code'`. With `email`, a phone number is refused (`invalid_request`), whoever's it is: codes go by email alone |
| `POST /sign-in/otp/complete` | P | `{ identifier, code (6 digits), challenge, state, redirect }`, or `{ ..., next }` for the website | `{ redirectUrl }`: `<redirect>?code=<grant>&state=<state>` (the page navigates there); with no `challenge` it sets the web session cookie and returns `next` |
| `POST /v1/auth/otp/request` | P (as above) | same as `/sign-in/otp/request` | same |
| `POST /v1/auth/otp/verify` | P (as above) | `{ identifier, code, device }` | `CloudAuthTokenResponseSchema`: the code straight for a session (what `/auth/firebase` was). Labib in Chrome's "Use an email code instead" |

**Whose email it is.** `CloudAccount.emailVerified` is true once someone proved the address: Google or a code sent there.
A sign-up with a password (the older website) proves nothing, so until then the account is its password's holder's and nothing meant for
the address reaches it: `CloudAccount.invites` is empty, `email_unverified` answers the requests listed in 1.1, "Send to my
Labib apps" finds no account, the operator panel doesn't know it, and the owner can't give it a free plan by email. Everything
else works as before: signing in, its own computer, a team it is already on. Two ways to prove it:

- **From inside the account**, which keeps its sessions (the password too, when it was given):

| Method path | Auth | Request | Answer |
|---|---|---|---|
| `POST /v1/account/verify-email/request` | S (also under `/app/v1`) | `{ locale? }`, as for the sign-in code | `{ sent, ttlSeconds: 600, waitSeconds: 30, emailVerified, password }`: a code to the account's own email (the one-time code's limits; `waitSeconds` until another may be asked for). `password: true`: ask for the account's password with the code. Verified already: `sent: false, emailVerified: true`. `invalid_request` with `reason: 'undeliverable'`: mail to this address came back before; only ever said here, to the person signed in (the signed-out code keeps its one answer). 404 where no code can be sent |
| `POST /v1/account/verify-email` | S (also under `/app/v1`) | `{ code, password? }` | `CloudAccountSchema`, with the invites that were waiting. `invalid_request` with `reason: 'password'` (missing or wrong; the code isn't used up), `'code'` (wrong) or `'expired'` (too old, used, or tried too often: a new one is the only way on) |

  The account page (`/account`) asks for the code alone, with `POST /account/verify-email/request` and `POST /account/verify-email`
  for its cookie. When the account has a password, that is a sign-in by code: the account is taken over as below, and the page
  gets a fresh session. The website does the same with `/v1/auth/otp/verify`. **What the apps go by** is `CloudAccount.confirmEmail`: `{ password, codeUntil? }`, there only while the email isn't
  verified and this server can send a code. `codeUntil`: a code is on its way already (a sign-up sends one), so the app starts at the
  code. Without it an app shows nothing about an unverified email, which keeps an app right on an older server and on one without an
  email service. The desktop app and the web version show it in Settings › Account, in a notice that closes for the session, and from
  any `email_unverified` refusal; the website on its account page. The phone app has no account screen: its refusals say where to go.
  The password is asked for
  because someone could register another person's email and get them signed in to that account; their code alone would then confirm
  an account whose password a stranger holds.
- **By signing in** with Google or an emailed code: the account is **taken over**. Its password, sessions, unused sign-in grants and
  account-page links stop working, and "Send to my Labib apps" requests made for it are dropped, since whoever chose that password
  never proved the address. Its data, plan and teams stay. A **verified** account that signs in with a code keeps everything,
  its stored password included.

**"Send to my Labib apps"** (Labib in Chrome; `src/services/appRequests.ts`). A browser asks, the account's own apps show who asks and a confirmation code, one of them answers, and the browser takes its session. The schemas and the exchange are in `labib/packages/bridge/src/requests.ts`.

| Method path | Auth | Request | Answer |
|---|---|---|---|
| `POST /v1/auth/app/request` | P | `CreateRequestSchema`: `{ identifier, challenge, publicKey, device: { name, platform, browser?, os? } }`; `challenge` = SHA-256 of a verifier the browser keeps, `publicKey` its one-time X25519 key | `{ id, expiresAt, ttlSeconds: 180 }`, the same with and without an account. 429 past 1 per 15 s or 5 per 15 min per address, and per client address |
| `POST /v1/auth/app/poll` | P (the `id` is the secret) | `{ id, wait: 0-25 }` seconds held open | `{ status: waiting\|approved\|refused\|ended, expiresAt }`. A refused sign-in, and one for an address with no account, both read `waiting` until they run out |
| `POST /v1/auth/app/redeem` | P | `{ id, verifier }` | `{ token, session, sealed? }`, once, within 2 minutes of the approval. A wrong verifier uses the request up. `sealed`: the approving computer's pairing, encrypted to `publicKey`; the backend carries it and can't read it |
| `POST /v1/auth/app/cancel` | P | `{ id, verifier }` | `{ ok: true }` whatever there was to cancel |
| `POST /v1/app-requests/connect` | S | the first row without `identifier` | the same: a browser that signed in another way asks the account's computers for a pairing. Its `redeem` answers `{ sealed }`, and its `poll` says `refused` |
| `POST /v1/app-requests/list` | S (not a browser's session) | `{ rev?, wait }` | `{ items: [{ id, kind, challenge, publicKey, device, createdAt, expiresAt }], rev }`, held open until `rev` changes |
| `POST /v1/app-requests/answer` | S (not a browser's session) | `{ id, approve, sealed? }` | `{ ok: true }`; 404 once answered, cancelled or run out |
| `POST /v1/computer/app-requests/list`, `/answer` | C | as the two above | the person's own cloud computer asks and answers for them (their phone is paired with it); never a team's |

- `GET /account/plan` (a page, with the sign-in pages' cookie; signed out it goes through `/sign-in`) and a personal plan's portal link both land on the website, `https://labib.bot[/en]/account/#plan&t=<pass>`. The pass is good once and for two minutes, travels only in the fragment, and `POST /v1/auth/site` (P) `{ t }` trades it for `{ token }`, a session of that browser's own. A team's billing stays at `/account/teams/:id`.
- The confirmation code is worked out from `challenge` and `publicKey` on each side; the backend neither makes nor sends it.
- The phone app has an account session too (`/v1/auth/otp/*`, or Google through `/auth/google/start` and `/v1/auth/token`): for signing in, the plans, paying and pairing with the cloud computer (`labib/mobile/src/core/cloudAccount.ts`). App requests stay as they were: it sees and answers requests through its paired computer (`signin.list`, `signin.answer`).
- The row keeps hashes: of the `id`, and of the address asked for (keyed). It goes after a day.
- A browser's own sign-in page returns to `https://<extension id>.chromiumapp.org/signed-in` for the ids in `EXTENSION_IDS`.

### 2.2 Account, overview, computer

| Method path | Auth | Request | Answer | Client |
|---|---|---|---|---|
| `GET /v1/overview` | S | - | `CloudOverviewSchema` (`cloud.ts:703`): `{ account, computer, teams: [{ team, computer? }], failedTeams? }` | `overview`, `cloudApi.ts:123`; the one read the timer makes (`doRefresh`, `cloudAccount.ts:437`). 404 makes the client read the next three rows instead |
| `GET /v1/account` | S | - | `CloudAccountSchema` (`cloud.ts:243`) | `account`, `cloudApi.ts:117`. `subscription.offer` (`{ price, regular, monthsLeft? }`) while the plan is charged an offer's price; `GET /v1/computer`'s `plan.price` is then the offer's. Labib: `home` (`CloudHomeSchema`) once the account's one Labib has one |
| `GET /v1/computer` | S | - | `CloudComputerSchema` (`cloud.ts:476`): `{ state: 'none', noticeSeq: 0 }` before a plan | `computer`, `cloudApi.ts:141` |
| `GET /v1/teams/:id/computer` | S | - | `CloudComputerSchema` with `team` | `cloudApi.ts:141` with `team` |
| `POST /v1/computer/start` | S | `{}` | `CloudComputerSchema` (`waking` at once when it was asleep) | `start`, `cloudApi.ts:142`; `cloudAccount.ts:621` |
| `POST /v1/runner` | S | `CloudRunnerRequestSchema` (`cloud.ts:902`): `{ copy, name?, epoch?, do?: renew\|take\|release, coveredTo, nextDueAt?, working? }` | `CloudRunnerSchema` (`cloud.ts:918`): `{ shared, mine, holder: computer\|cloud, name?, epoch, fromAt, cloudWorked }`. Which copy runs the routines and goals (`docs/SYNC-PLAN.md`, only with sync on); `shared: false`: each copy runs its own. Once there is a home (`docs/HOME-DESIGN.md`) the answer carries it, `shared` is true and the lease follows it: `cloud`, no computer is ever `mine` (nobody is while the plan is on hold or ended); `computer`, that copy alone is, with no lapse and with or without a cloud computer | `runner`, `cloudApi.ts:121`; every 20 s and before each scheduled run |
| `POST /v1/home` | S | `CloudHomeRequestSchema` (`cloud.ts:970`): `{ to: cloud\|computer, copy, name?, coveredTo, nextDueAt?, working?, instead? }` | `CloudHomeResponseSchema` (`cloud.ts:979`): `{ home: { where, since, copy?, name? }, runner: CloudRunnerSchema }`. Labib: moves the one place the account's Labib works; asked again, the same answer and no new `epoch`. Only with sync on, else `conflict`. `cloud`: `conflict` unless the plan works (a failed payment still being tried counts), the cloud computer has asked for the lease (it syncs), and the home is absent or this copy's (or `instead`); the lease goes to the cloud with `coveredTo`. `computer`: `conflict` while the home is the cloud and the plan works or the cloud computer isn't stopped yet; another computer's home needs `instead` | `home`, `cloudApi.ts:124` |
| `POST /v1/sealed` | S | `CloudSealedRequestSchema` (`cloud.ts:939`): `{ rev, data? }`, `rev` the number last read (0: none), `data` at most 4 MiB | `CloudSealedSchema` (`cloud.ts:946`): `{ rev, stored, data? }`. The newest secrets of the account's one Labib, sealed by its own computers (`docs/SYNC-PLAN.md`, only with sync on); kept only when `rev` is still the latest, else the newer text comes back in `data` | `sealed`, `cloudApi.ts:123`; as Labib starts, before a sign-in is renewed, 3 s after a secret changes |
| `POST /v1/computer/pair` | S | `CloudPairRequestSchema` (`cloud.ts:551`): `{ device, role?: 'owner'\|'full', identity? }` | `CloudPairResponseSchema` (`cloud.ts:552`): `{ code, hosts[], port, hostName, key, url, role, expiresAt, replaced? }` | `pair`, `cloudApi.ts:146`; `cloudAccount.ts:700` |
| `GET /v1/computer/devices` | S | - | `CloudPairedDevicesSchema` (`cloud.ts:535`): `{ devices[], max: 3 }` | `pairedDevices`, `cloudApi.ts:152` |
| `POST /v1/computer/devices/remove` | S | `{ id }` (`cloud.ts:537`) | `CloudPairedDevicesSchema` | `removePairedDevice`, `cloudApi.ts:155` |
| `POST /v1/computer/desktop` | S (owner; a team's admins) | `{}` | `CloudDesktopLinkSchema` (`cloud.ts:569`): `{ websocketUrl, expiresAt, pageUrl? }` (60 s; Labib's `pageUrl` is the high-definition view, voxl's page under `/screen/` signed for 8 hours, present only when the computer runs voxl and only as https). No `url` property: no page for a browser (`cloudAccount.test.ts`) | `desktopLink`, `cloudApi.ts:157` |
| `GET /v1/computer/notices?after=<seq>&kinds=<kind,…>` | S | query `after` >= 0; `kinds`: the newer kinds this app can read (`out_of_memory`), left out by older apps, which then don't get them | `CloudNoticesSchema` (`cloud.ts:581`): `{ seq, items[] }`, names and kinds only, never text | `notices`, `cloudApi.ts:158`; only when the overview's `noticeSeq` moved |
| `GET /v1/computer/access-log` | S | - | `CloudAccessLogSchema` (`cloud.ts:586`): `{ items: [{ at, action, actor: system\|user\|support, reason? }] }`, newest first | `cloudApi.ts:159` |
| `POST /v1/computer/export-start` | S | `{}` | `CloudComputerSchema`. Wakes a live computer for "Download my agents and files". One stopped by its plan (`on-hold`, `export-only`) is opened for the copy only: `copy.state` goes `starting` → `ready`, its owner pairs and downloads, nothing runs on it, and it closes when unused (6 hours at most). Refused for a team member who isn't an admin | `cloudApi.ts:161` |
| `POST /v1/computer/delete` | S | `CloudDeleteRequestSchema` `{ confirm: "delete" }` | `CloudComputerSchema`. Labib: deletes the person's own computer now, with its saved copies, once its plan ended or is on hold; `conflict` while the plan works | `packages/client/src/cloudApi.ts` `deleteComputer` |
| `GET /v1/computer/backups` | S (owner; a team's admins) | - | `CloudBackupListSchema` (`cloud.ts:440`): `{ backups: [{ id, kind: nightly\|manual, createdAt, sizeBytes? }], asOf }`, newest first | `cloudApi.ts:163` |
| `POST /v1/computer/repair` | S (owner; a team's admins) | `CloudRepairRequestSchema` (`cloud.ts:464`): `{ kind: update\|recover\|reset, backupId?, confirm?: 'reset', requestId? (8-80) }` | `CloudRepairResponseSchema` (`cloud.ts:472`): `{ repair, message? }`; `repair: null` + a message when Update has nothing to do. Progress rides `computer.repair` | `repair`, `cloudApi.ts:165` |
| `POST /v1/connect/ticket` | S, or C | `ConnectTicketRequestSchema` (`cloud.ts:540`): `{ publicKey }` (base64url Ed25519, 40-64 chars) | `ConnectTicketResponseSchema` (`cloud.ts:541`): `{ ticket, expiresAt }` | `connectTicket`, `cloudApi.ts:154`; a cloud computer calls it itself with its backend token, `cloudAccount.ts:288` |
| `GET /v1/promo` | P | - | `{ id, open, model }` | No app asks since 2026-12-09 (the launch gift was removed); kept for older desktops. Labib has no free Claude day: answers `{ id: 'none', open: false, model: 'none' }` |
| `POST /v1/promo/start` | S | `{}` | `{ enabled: false }` | No app asks since 2026-12-09; kept for older desktops. Answers `{ enabled: false }` |

**The free model agents start on** (`src/services/freeModels.ts`, table `free_models`). `GET /v1/free-models` (P, `cache-control: public, max-age=300`,
the address limit only) answers `{ first, second }`: ids of OpenCode's own (`opencode/muse-ember-1.1-free`), `second` null for none, both null while the owner
has chosen nothing. Every computer asks as Labib starts and every 6 hours (`apps/desktop/src/main/core/services/freeDefault.ts`), with no header but `accept`,
and keeps the last good answer. It trusts only ids that end in `-free`, or `opencode/big-pickle` (`freeModelChoice` in the protocol); one other id and the whole
answer is dropped. The panel takes a model only when, besides, every price OpenCode lists for it is 0 and it is a chat model that can use tools.

**Deleting the account** (`src/services/deletion.ts`, `src/http/deletion.ts`; labib/server/README.md, "Deleting an account"). No app calls these yet: an app may simply open `url`.

| Method path | Auth | Request | Answer |
|---|---|---|---|
| `GET /v1/account/deletion` | S | - | `{ deletion: { askedAt, deleteAt, started, by: person\|operator } \| null, waitDays: 14, ways: (code\|google)[], blockedBy: [{ id, name }], teamsDeleted: [{ id, name }], teamsUnpaid: [{ id, name }], paidUntil: ms \| null, url }`. Show it before asking. `ways` empty: the person writes to support; only `google`: open `url` (`/account/delete`) |
| `POST /v1/account/deletion` | S | `{ confirm: the account's email, code (6 digits, from /v1/auth/otp/request) }` | the same view, with `deletion`. Asked again: the same day. `invalid` (400) for another email; `invalid_request` with `reason: 'code'` for a wrong code; `email_unverified` (403) while the email isn't confirmed; `last_admin` (409) while `blockedBy` isn't empty; `rate_limited` |
| `POST /v1/account/deletion/undo` | S | `{}` | the same view; `conflict` (409) once `started`, or when nothing was asked |
| `GET /account/delete` | web session | - | the page: proof (a code or Google), the email typed, and calling it off. Without a session it asks to sign in and comes back |
| `POST /v1/admin/login` | P (404 without `PANEL_OPERATORS`) | `{ email, password, code? }` | without `code`: `{ step: 'totp', email, role }` and no session. With it: `{ token, panelToken, operator }`; `panelToken` goes in `X-Panel-Token`. `notEnrolled` (403): no authenticator yet, so run `panel-enrol` on the server. A wrong password, a customer and a stranger get the same 401 |
| `GET /v1/admin/customers?q=&show=&before=` | operator | - | `{ rows, more, next, counts }`, 100 a page, newest first. `show`: `all` (default) \| `paying` \| `free` \| `trial` \| `late` (`past_due`, `on_hold`) \| `cancelling` \| `none` \| `suspended`; a closed account is on `all` alone. `next`: pass it as `before` for the next page (`null`: no more). `counts`: how many of those `q` means each `show` has. `q`: email, name, account id, an order number, a computer id, a team's name or id (its members). A row carries `staff` (on the panel) and, when found by its order, computer or team, `via: { kind: order\|computer\|team, text }` |
| `GET /v1/admin/customers/:id` | operator | - | also `staff`, `canDelete` and `deletion: { askedAt, deleteAt, by, started } \| null`. `history` rows carry `targetName` |
| `POST /v1/admin/customers/:id/delete` | operator (owner role) | `{ reason, confirm: the customer's email, code }` | `{ deletion }`; the same wait and refusals as the person's own. `code`: the authenticator's, taken last |
| `POST /v1/admin/customers/:id/delete/undo` | operator (owner role) | `{ reason }` | `{ ok: true }` |
| `GET /v1/admin/overview` | operator | - | `{ overview, hostsCount, hostsReachable }`. The panel's own people are in none of the customer, plan and income figures (`staffAccounts` says how many they are); `received30Halalas` is what really came in |
| money (all `/v1/admin` answers) | - | - | only `owner`, `finance` and `viewer` get amounts. For `support` and `tech`: `overview`'s money figures are `null`, a customer's `payments` is `null`, and `plan.monthlyHalalas` and `plan.offer` are `null` on customers and teams; the plan's name, status and date stay |
| `GET /v1/admin/audit` | operator (`owner`, `viewer`) | - | `{ items }`, newest 200; each with `targetName: string \| null`: the email, team name, server name or record number of what was acted on |
| `GET /v1/admin/staff` | operator | - | `{ items }`; each has `email`, `role` and `writes`, the kinds of record that role can change |
| `POST /v1/admin/servers` | operator (owner role, else `hostOwner`) | `{ name, url, token, region?, provider?, computerDomain?, skipProbe?, code }` | `{ host, probeError? }`. `https://` only (`http` to localhost outside production). No answer: `hostSilent`, or with `skipProbe` saved as `draining`, which takes no new computers. `code` is taken last, so a slip in the form doesn't use it up |
| `POST /v1/admin/servers/enrol-token` | operator (owner role) | `{ name, region?, provider?, computerDomain?, code }` | `{ token, hostName, computerDomain, expiresAt, command }`, good for 15 minutes and once. The server that runs `command` joins only over `https://` and only if it answers |
| `POST /v1/admin/servers/:name/state` | operator (`owner`, `tech`; `removed`: owner) | `{ state: active\|draining\|removed, confirm: the server's name, reason?, code? }` | `{ ok: true }`. `active` needs an answer now (`hostSilent`). `removed` needs `reason` (3 to 500) and `code`, and is refused while computers (`hostBusy`), moves (`hostMoving`) or kept copies (`hostCopies`) are on it, or when no other active server would be left (`hostLast`) |
| `POST /v1/admin/servers/:name/test` | operator (`owner`, `tech`) | - | the server's line, asked now |
| `GET /v1/admin/models` | operator | - | `{ models: [{ id, name }] \| null, readAt, choice: { first, second, changedBy, changedAt } \| null, builtIn, gone }`: OpenCode's free models now (`null`: its list can't be read; read by this server, kept 5 minutes), the owner's choice, and which chosen ones are no longer offered |
| `POST /v1/admin/models` | operator (owner role) | `{ first, second: id \| null }` | the same page. `modelNotFree` (400): not among the free models OpenCode offers now; `modelTwice` (400); `modelListDown` (502): the list can't be read, nothing changed |

While a deletion waits, checkouts, plan changes and voice hours answer `conflict` (409); everything else works. Once it is done every session answers 401, and the same email makes a new account.

Every computer route (`/computer...`) also exists under `/v1/teams/:id/computer...` for a team's shared computer: any member may use it, only
admins `desktop`, `backups` and `repair`; a non-member gets 404 `not_found`. `devices` on a team's computer lists and removes only the caller's own devices.
The pairing role on a team follows the person's role (admin -> `owner`, member -> `full`); the request's `role` is not sent there.

Notes on **state refusals**. `usable()` in `labib/server/src/services/computers.ts` gives the refusal `requireMode` gave in the fake: no plan or deleted ->
`no_subscription`; `provisioning` or `failed` -> `not_ready`; `on-hold` -> `on_hold`; `export-only` -> `export_only`; `suspended` -> `suspended`.
It applies to `start`, `pair`, `desktop`, `export-start`, `backups`, `repair`. Reads never refuse.

Notes on **pair**. The backend wakes the computer and waits for it (up to 200 s), asks the computer's control API for a pairing (`POST /control/pairing`,
section 5), and answers its code and the X25519 key to pin. A computer that already keeps `PAIRED_DEVICES_MAX` = 3 devices makes room for a new one by
removing the one unused longest (`replaced`), unless `identity` is already paired (a device coming back takes its old place). The client then sends
`POST <publicUrl>/api/pair` over the end-to-end channel (`wss://<host>/secure`) with `{ code, device: { id: identity, name, platform: 'desktop', appVersion } }`;
that is the computer's API, not the backend's. `publicUrl` comes from the computer view's `computer.publicUrl` (`cloudAccount.ts:709`), so the view must carry it.

### 2.3 Billing

| Method path | Auth | Request | Answer | Client |
|---|---|---|---|---|
| `GET /v1/billing/catalog?v=2` | P | query `v` = `CLOUD_CATALOG_VERSION` (2) | `CloudCatalogSchema` (`cloud.ts:377`); read through `knownCatalogPlans` (`cloud.ts:396`), so plans with unknown ids are dropped. With no `v` (or 1) only `starter`, `pro`, `max` are listed (`CATALOG_PLANS_V1`). While a trial is on (`trialDays`), `trialPlans` names the plans that have it: `['starter']` (the server's `TRIAL_PLANS`); every other plan is charged at checkout whatever the app showed. While the pre-launch offer is on (`STARTER_OFFER`), the Starter plan carries `offer: { monthly, months?, endsAt? }` (`CloudPlanOfferSchema`): `monthly` stays the plan's own price. The route answers `Access-Control-Allow-Origin: *` (the website's pricing page reads it) | `catalog`, `cloudApi.ts:175`; fetched with the view at most hourly, also signed out |
| `POST /v1/billing/checkout` | S | `CloudCheckoutRequestSchema` (`cloud.ts:596`): `{ plan, interval, region?, members? (2-30), teamName? }` | `CloudCheckoutResponseSchema` (`cloud.ts:602`): `{ checkoutUrl, sessionId, trialDays? }` | `checkout`, `cloudApi.ts:177`; the app opens `checkoutUrl` in the browser, `cloudAccount.ts:569` The amount is the server's: the plan's price, the trial's small charge (Starter only), or the pre-launch offer's price for Starter monthly while `STARTER_OFFER` is on; nothing in the request changes it |
| `POST /v1/billing/portal` | S (a team's: admin, or whoever's card pays for it) | `{}` | `CloudPortalResponseSchema` (`cloud.ts:641`): `{ url, expiresAt }` | `portal`, `cloudApi.ts:178` |
| `POST /v1/billing/pay` | S | | `{ checkoutUrl, sessionId }`: pays what a personal plan owes (`past_due`, `on_hold`); 409 when nothing is owed. The website's account page uses it |
| `POST /v1/billing/change-plan/preview` | S (a team's: admin) | `CloudPlanChangeRequestSchema` (`cloud.ts:613`): `{ plan, interval, seats? }` | `CloudPlanChangePreviewSchema` (`cloud.ts:620`) | `cloudApi.ts:180` |
| `POST /v1/billing/change-plan` | S (a team's: admin) | same | `CloudPlanChangeResponseSchema` (`cloud.ts:635`): the preview plus `subscription` | `cloudApi.ts:182` |
| `POST /v1/billing/change-plan/cancel` | S (a team's: admin) | `{}` | `{ ok: true }` | `cloudApi.ts:184` |
| `POST /v1/teams/:id/billing/start-again` | admin | `{}` | `CloudCheckoutResponseSchema` | `startTeamAgain`. A team's plan that ended, while `startAgain: true` is on the team; else `conflict` |

The same four `/billing/portal` and `/billing/change-plan...` routes exist under `/v1/teams/:id/billing/...` (admin only, else `not_admin`;
`portal` also for a member, or a suspended one, whose card pays for the team: `yourCard` on the team).

Labib-specific rules (the gateway is EdfaPay, which has no subscriptions, so the **server owns the billing engine**):

- Prices are SAR halalas, **VAT (15%) included**, `taxInclusive: true`, `currency: 'SAR'`, `display: 'SAR 89'`. `starter` 89, `pro` 199, `max` 299, `ultra` 409 a month;
  yearly = 10 months. `team`, `business`, `scale` = the base of `pro`, `max`, `ultra` plus 75 SAR a month per member after the first (assumed mapping; PLAN section 6 does not name them).
- `checkoutUrl` is EdfaPay's hosted page; `sessionId` is our order id. EdfaPay sends the customer to `GET /checkout/return?order&status=success|failure`, a page that hands back to
  the app with `<APP_SCHEME>://cloud/checkout-done?status=<success|failure>&order=<id>` (`CLOUD_CHECKOUT_DONE_LINK`, `cloud.ts:30`; handled by `electron/cloudLinks.ts`, which reads the
  account again and polls quickly for 3 minutes: `afterCheckout`, `cloudAccount.ts:399`). The plan itself becomes active on EdfaPay's **webhook**, which may land after the redirect, or never:
  the server then finds the payment itself (section 4, "A payment page whose webhook is lost"). The page says what the order's row says: received, refused, or still being confirmed (the address proves nothing).
  A page can be paid after a refusal, so one its person came back from with `success` is "still being confirmed" until the list was read after the last look (`BillingService.saidOnReturn`).
- `team.yourCard: true`: the team's plan is charged to the card of the person asking, whatever their role. `/account/teams/:id` lets them take it off (`POST /account/teams/:id/subscription` with `do=card`),
  and `/account` lists such teams. The card is forgotten, as when they leave: the plan stays to the end of what is paid for, and then has no card.
- `team.startAgain: true` (`CloudTeamSummary`, only for an admin who isn't suspended): the team's plan ended and can be started again as it was: the plan and period it had, for its seats, or everyone on it and
  invited if that is more. The payment brings back the same team, computer and files while they are kept. Not for a team its owner deleted (`/restore`), nor one whose computer was suspended. `/account/teams/:id` has the same as a button
  (`POST /account/teams/:id/subscription` with `do=again`). An app from before the field shows the plan as ended, without a button.
- A checkout for a team that is there is used only while its buyer is on the team. Paid by someone who left or was removed, or for a team that was deleted meanwhile, nothing changes and all of it is refunded by itself;
  `/checkout/return` says so (`status=refunded` in the app's link). Paying gives nobody a place or a role on a team that exists.
- Every refusal a customer can meet here is in `BILLING_WORDS` or `CHANGE_WORDS` (`billing.ts`) and has Arabic in the apps (`serverWords`, whose test reads the source).
- `subscription.noCard: true`: an active plan that would renew and has no saved card, so it can't renew by itself. Its person is emailed on `periodEnd` (the plan is `past_due` for `GRACE_DAYS`) and pays with a card
  from the app (a checkout for the same plan) or the account page (`POST /account/subscription` or `/account/teams/:id/subscription` with `do=pay`, for a team's admins too), which keeps the card. A plan change that costs something now is `conflict` meanwhile.
- Upgrades charge the saved card at once (`chargeNow` = new cycle less the unused part of the old; seats alone: the difference for the time left); downgrades and fewer seats wait for the period's end
  (`subscription.scheduledChange`). `cancelAtPeriodEnd` is set from the account page (`/portal` link), not by the app.
- An upgrade whose charge got no clear answer is `conflict` with a line that says so (`CHANGE_WORDS` in `billing.ts`; the apps have them in Arabic): the plan changes by itself once the payment is confirmed,
  and until then no other charge of that plan is made (another change that costs something is `conflict` too). When the payment service couldn't be reached at all, nothing was charged and nothing changes.
- `cancelAtPeriodEnd` while `past_due`: the card isn't tried again, and the plan ends (`expired`, files kept as after any end) on `pastDueEndsAt`, not `periodEnd`.
- `portal` answers `{ url: <server>/portal?t=<signed token>, expiresAt }`: a signed link, valid a day, that becomes a web session and opens `/account` (or `/account/teams/:id`), where the person
  sees the plan and can cancel at the period's end or keep it. `accountPage` in the app opens `<backend>/account` (`cloudAccount.ts:576`) and `<backend>/account/teams/<id>` for a team: those routes exist.

### 2.4 Teams (Work plans)

`CloudTeamSchema` (`cloud.ts:681`) is the answer of every team route unless noted. The rules are those of `cloudFake.ts` (`teamRoute`).

| Method path | Auth | Request | Answer | Rules |
|---|---|---|---|---|
| `GET /v1/teams/:id` | S (member) | - | `CloudTeam` | 404 for a non-member |
| `POST /v1/teams/:id/rename` | admin | `{ name }` 1-60 | `CloudTeam` | |
| `POST /v1/teams/:id/logins` | admin | `{ logins: 'own' }` | `CloudTeam` | `shared` is refused (`invalid_request`): shared logins are retired (2026-12-01). Every team reads as `own`, a row saved as `shared` included, and so does the computer (`/control/state`, `bootstrap`) |
| `POST /v1/teams/:id/invites` | admin | `{ email, role?: admin\|member }` | `CloudTeam` | needs a free seat (`seat_limit`); `email_unverified` while the admin's own email isn't proved (the invite names them); `conflict` if on the team or invited; 5 invite emails an hour to one address from any team, 60 by one admin (`rate_limited`, nothing changes); the invitee gets an email with a link `<web>/invite?token=` (which opens `<scheme>://cloud/invite?token=`); 14 days |
| `POST /v1/teams/:id/invites/:inviteId/resend` | admin | `{}` | `CloudTeam` | new token, new 14 days; the same limits as an invite |
| `POST /v1/teams/:id/invites/:inviteId/revoke` | admin | `{ dropSeat? }` | `CloudTeam` | same answer if already gone; `dropSeat` schedules one seat less at the renewal |
| `POST /v1/teams/:id/members/:memberId/role` | admin | `{ role }` | `CloudTeam` | `last_admin`; made a member, their card comes off the team's plan first (section 4) |
| `POST /v1/teams/:id/members/:memberId/suspend` | admin | `{ suspended }` | `CloudTeam` | the members panel (item 80): suspending needs a Business or Scale plan (`plan_feature`), letting back in never does; never oneself or the owner; the member keeps place, role and seat, their devices lose the computer at once (`/control/members/suspend`, and every heartbeat's `suspendedMembers`) and they get `member_suspended` (403) on the team's computer routes; their card comes off the team's plan (section 4); state in `team_member_states` |
| `POST /v1/teams/:id/members/:memberId/remove` | admin | `{ dropSeat? }` | `CloudTeam` | their devices lose the computer at once; same answer if already gone; `last_admin` |
| `POST /v1/teams/:id/leave` | member | `{}` | `{ ok: true }` | `last_admin` |
| `POST /v1/invites/accept` | S | `{ inviteId }` or `{ token }` (`cloud.ts:735`) | `CloudTeam` | `invite_invalid` for another email, used or lapsed. By `inviteId`: a proved email only (`email_unverified`). By `token`, the secret in the emailed link, an account with that email that hasn't proved it gets in too; it stays unverified, since invites get passed on |
| `POST /v1/invites/decline` | S | `{ inviteId }` | `{ ok: true }` | `email_unverified` as above |

When an invite's email didn't go out the answer is still 200: the invite stands (its person sees it in Labib), and its row in
`people` carries `mailFailed: true` for the admins, until a resend goes out. Apps from before the field read the invite as sent.

`CloudAccount.invites` lists the open invites for the signed-in email once it is proved; `CloudAccount.teams` the teams (role, plan, seats, members).

**Whose AI logins a team's bots use (the owner's decision, 2026-12-01, review row #59).**
- Each member's bots use only that member's own AI logins: Claude, ChatGPT/Codex and the other agents. One member's subscription is never used by another member's bots.
- On the computer, an account belongs to the member who added it, by member id (`labib/packages/accounts`, `AccountsStore.ownerOf`). A bot picks only accounts owned by its member (`Bot.memberId`), and the core checks this on every session (`AccountsHost.ownThread`) and on every profile call (`checkOwnAccount`).
- The account pool is one person's several accounts: it rotates only among them, and each member has their own pool switch. A member with no account signed in is asked to sign in by their agent; their bots never borrow anyone else's login.
- Admins see which members have signed in and how many accounts each has (`accounts.list` `members`), never a login's email or name.
- A computer that was set to `shared` reads it as `own` (`SystemService`). Its admins see a one-time note in English and Arabic (`accounts.list` `notice: 'movedToOwn'`, closed with `accounts.dismissNotice`). Accounts added for the whole team while it was shared belong to nobody, so no bot runs on them.
- **One team on one Work plan is one customer with one shared computer.** That is allowed: PLAN decision 6 (a separate computer for each customer) holds, because the team is the customer. Sharing the computer never means sharing logins.

### 2.4.1 Team workspaces (2026-12-01, contract `builds/features/contracts/2-workspaces-wave2.md` §2C)

A team is a workspace: the desktop's registry lists each team in `CloudAccount.teams` as a `kind: 'team'` workspace
(`labib/packages/workspaces/src/teams.ts`), refreshed with the account. The server code is `services/workspaces.ts`.
`CloudTeamSummary` gained `owner` (the person asking is the team's first admin, who pays for it and alone deletes it),
`mark` (`{ colour, pattern }`, 0-11 each, the mark it was made with) and, once its owner deleted it, `archivedAt` and
`purgeAt`. The client calls are in `cloudApi.ts` and `cloudAccount.ts` (the block marked team workspaces).

| Method path | Auth | Request | Answer | Rules |
|---|---|---|---|---|
| `POST /v1/workspaces/team` | S | `{ name, mark, plan?, interval?, members?, region? }` (`CloudTeamWorkspaceRequestSchema`) | `{ status: 'checkout', checkoutUrl, sessionId }` or `{ status: 'created', team }` | the Work plan's checkout (default Team, monthly, 2 seats; the same validation as `/billing/checkout`); the team, with the buyer as admin and owner and the mark kept, is made when paid; `created` at once when nothing is due (a trial with `TRIAL_PRICE_HALALAS=0`) |
| `POST /v1/teams/:id/join-code` | admin | `{ rotate? }` | `{ code, link, expiresAt }` | `XXXX-XXXX` from `JOIN_CODE_ALPHABET` (no `0 O 1 I L`); one active code per team, the same one until it runs out (7 days) or `rotate`; `link` is `<JOIN_URL>/j/<code>` (`JOIN_URL` defaults to this server's `PUBLIC_URL`); `conflict` for an archived team |
| `POST /v1/join` | S | `{ code }` (the code in any case, with or without the dash, or the link) | `{ status: 'joined', team: { id, name } }` or `{ status: 'pending' }` (nothing about the team until an admin accepts) | `invalid_code`, `email_unverified`, `expired`, `already_member`; an open email invite to this person for the team accepts it (`joined`); asking again while a request waits is the same request; 10 a minute per account (`rate_limited`) |
| `GET /v1/teams/:id/join-requests` | admin | - | `{ requests: [{ id, email, name?, at, expiresAt }] }` | waiting ones only, oldest first, of people whose email is proved; a request lapses 7 days after it was made |
| `POST /v1/teams/:id/join-requests/:requestId` | admin | `{ approve }` | `{ ok: true }` | accept: a member on a free seat (members plus open invites, below the seats and any scheduled seat drop); with none free, one seat more through `/billing/change-plan`'s rules (75 SAR a month, the time left charged now on the card on file; `plan_limit`, `conflict` on a declined card, and nothing changes); `seat_limit` when only a scheduled seat drop is in the way. Decline: nothing is sent. `not_found` once answered or lapsed |
| `POST /v1/teams/:id/archive` | owner | `{}` | `{ archivedAt, purgeAt }` | the owner deletes the team workspace: its subscription ends now (`cancelled`, no renewal, no refund), its computer stops (`export-only`) and is kept until `purgeAt` (six calendar months), its join code and open invites end; repeated: the same answer. `not_admin` for anyone else |
| `POST /v1/teams/:id/restore` | owner | `{}` | as `/workspaces/team` | before the purge: the team's plan (its last Work plan and interval, at least its people's seats) bought again through the usual checkout; once paid the archive and its purge are called off and the computer wakes as it was |

The worker's `team.purge` job runs at `purgeAt`: unless the team was bought again, its computer is deleted
(`computer.delete`), its members, codes and requests go, and the team is marked deleted (it leaves every account).

**What is reused.** The archive stops the computer through `ComputerService.stopFor`, the path a plan that ended takes,
with the archive's six months in place of `KEEP_DAYS_AFTER_END` (60 days: it would delete what the archive promises to
keep). `GRACE_DAYS` does not apply: the archive ends the plan at once, so there is no renewal to retry; a plan past due
still counts as running for the desktop's plan gate. Seats on accepting reuse `changePlan`'s seat rules and charge.

**The join link.** `<JOIN_URL>/j/<code>`, by default on this server itself, so it works without the static site.
Older links on the site (`<WEB_URL>/j/<code>`) still work where the site forwards `/j/*` here. `GET /j/:code`
page shows the code to type into Join a workspace, with an Open Labib button (`<scheme>://cloud/join?code=`), in Arabic
and English.

### 2.5 The computer's own calls (not the apps')

| Method path | Auth | Request | Answer |
|---|---|---|---|
| `POST /v1/computer/heartbeat` | C | `CloudHeartbeatSchema` (`cloud.ts:743`) every minute while awake | `CloudHeartbeatResponseSchema` (`cloud.ts:775`): `{ state: ok\|on-hold\|export-only, idleSleepSeconds, noticeSeq, agentsAtOnce? }` (`agentsAtOnce`: the owner's plan's agents at the same time, 2 / 5 / 11 / 25; the computer's core holds to it) |
| `GET /v1/computer/standing` | C | - | `CloudStandingSchema`: `{ state, resetsAt? }`. Labib: asked once as the computer starts (3 s at most), before it runs anything, so one opened only for a download runs no routine and no channel | `apps/headless/src/start.ts` |
| `POST /v1/computer/runner` | C | `CloudRunnerRequestSchema` without `copy` | `CloudRunnerSchema`, the cloud computer's side of `POST /v1/runner`. With a home it is `mine` only when the home is `cloud` and the plan works |
| `POST /v1/computer/sealed` | C | `CloudSealedRequestSchema` | `CloudSealedSchema`, the cloud computer's side of `POST /v1/sealed`; 404 for a team's computer |
| `POST /v1/connect/ticket` | C | as above | as above (account = the owner) |

The backend token is `bk_<computerId>.<mac>`, given to the computer at creation (env, section 5). Labib: a computer that moved to
another host has `bk_<computerId>~<n>.<mac>`, `n` one higher each time; only the one its row names counts. A valid token of another `n`
(the old copy, or a new one that isn't switched to yet) gets `state: on-hold` from `heartbeat` and `standing`, and 401 elsewhere.
While it moves, the computer view is `waking` with a `progress` line, and afterwards `computer.movedFrom` lists its earlier addresses, so
an app that paired by one of them knows it (labib/hostd README, "Moving computers"). The heartbeat's `busy`, `clients`, `viewers` keep the computer awake (the idle sweep pauses
a computer unseen for `IDLE_MINUTES`); `nextWakeAt` is when a routine is due (the server wakes it then); `notices` are stored (<= 50 kept); `revision` is the image revision (`Fix your computer`).

### 2.5.1 Spoken replies (2026-12-09, logged items 76 and 77)

Labib's server reads replies aloud (Google Gemini Live; the key is `GEMINI_API_KEY` in the server's environment and never reaches an app) and counts the account's spoken minutes. Auth: S (a
session) or C (a computer's backend token, which speaks for its owner's account; a team's computer spends the team's plan hours and then the minutes of the team's owner, the first admin,
found on the server from the token and the ids on record).

| Method path | Auth | Request | Answer |
|---|---|---|---|
| `GET /v1/voice/allowance` | S or C | | `CloudVoiceAllowanceSchema`: `{ available, remainingSeconds, free{seconds,usedSeconds}, plan?{seconds,usedSeconds,renewsAt}, bought{seconds,usedSeconds}, extraHour: CloudPrice }` |
| `POST /v1/voice/speak` | S or C | `CloudVoiceSpeakRequestSchema` `{ text (<= 4000 chars), language? }` | `CloudVoiceSpeakResponseSchema` `{ audio (base64 PCM16 mono), sampleRate, durationMs, allowance }` |
| `POST /v1/voice/speak/stream` | S or C | the same | `application/x-ndjson`, written while the audio is made: `{ audio (base64 PCM16 mono), sampleRate }` lines in order, then `{ done: true, durationMs, cut?, allowance, timing? }` (`CloudVoiceStreamLineSchema`). Refused before any audio exactly as `/voice/speak` (its status and error); a failure after is an `{ error }` line. The app closing the connection stops the voice |
| `POST /v1/voice/warm` | S or C | `{ language? }` | `{ ok: true }`: a call is on, so a session is set up ahead for the next reading (only for a payer with minutes left); nothing is counted |
| `POST /v1/voice/checkout` | S | | `{ checkoutUrl }`: EdfaPay's hosted page for one more hour (`VOICE_HOUR_HALALAS`, SAR 10); the paid webhook adds 3600 s (`voice_purchases`) |

Counting: every account has `VOICE_FREE_SECONDS` (900) once. A reading's seconds are taken from the plan's month first (`plans.ts` `voiceHoursMonthly`: starter 2, pro 5, max 10, ultra 20, team 5, business 10,
scale 20, the owner's decision of 2026-12-10), then the free minutes, then bought hours. A team's plan hours are counted on a `voice_usage` row of the team's own id; what they don't cover
comes from the team owner's account row (free, then bought), whose own plan count is left alone. A reading that passes the end is charged up to what was left and the next is refused. Errors: `voice_allowance_ended` (402) when nothing
is left; `voice_unavailable` (503) when no speech provider is configured (`SPEECH_PROVIDER=none`) or the provider fails (nothing is charged). At most 3 readings run at once per account.
Speed (2026-12-10): a reading's Gemini Live session is opened ahead of time, by `/voice/warm` and after every reading for 45 s (`KEEP_WARM_MS`), so a sentence only sends its words; a session still
reads one turn and is closed. A streamed reading that is stopped (the person talked over the reply and the app hung up) is charged for the audio the voice had produced until then, which can be
a little more than was played; the server never takes the app's word for what played. One log line per reading holds its sizes and times (session ready ahead or opened now, ready, first audio, all), never its words.
Not checked live: the Gemini Live adapter (`adapters/speech/gemini.ts`, written from the documented `BidiGenerateContent` WebSocket API and tested against a fake socket), the EdfaPay charge
for an hour, and `Repo.voiceCharge` on PostgreSQL (tested on the memory repository).

### 2.5.1b Included photos (2026-12-27)

For the agents that make no photos themselves (Claude and others, not Codex or Antigravity), Labib's server has a photo made with its own key (`OPENROUTER_API_KEY`, which never reaches an app) and counts it against the
same payer as spoken replies. Auth: S or C, as above.

| Method path | Auth | Request | Answer |
|---|---|---|---|
| `GET /v1/photos/allowance` | S or C | | `CloudPhotoAllowanceSchema`: `{ available, remaining, free{photos,used}, plan?{photos,used,renewsAt}, bought{photos,used}, pack{photos, price} }` |
| `POST /v1/photos/make` | S or C | `CloudPhotoMakeRequestSchema` `{ prompt, shape?, pictures? }` (pictures as `data:` addresses only; about 18 MB together) | `{ photo (base64), model, allowance }` |
| `POST /v1/photos/checkout` | S | | `{ checkoutUrl, sessionId }`: the hosted page for one more pack (`PHOTO_PACK_COUNT` 100 for `PHOTO_PACK_HALALAS`, SAR 10); the paid webhook adds it (`photo_purchases`, purpose `photo_pack`). 503 while no photo provider is set: nothing is sold that can't be given |

Counting: `PHOTO_FREE_COUNT` (10) once for every account; a plan's month (`plans.ts` `photosMonthly`: starter 100, pro 200, max 400, ultra 1000, team 200, business 400, scale 1000) first, then the free ones, then
bought ones, which never expire. A photo is taken before it is asked for and given back when it couldn't be made. Errors: `photo_allowance_ended` (402), `photo_unavailable` (503). At most 4 at once per account. A request
over 1 MiB also needs room: two of the largest (about ten with one usual picture) are held at once for everyone together, and the next waits up to 30 s, then gets `rate_limited` (429). Send `Content-Length`: a request without it counts as the largest. The
operator is alerted when the provider refuses the key or has no credit left. Not checked live: a real photo through OpenRouter, a real payment, and the count on PostgreSQL (tested on the memory repository).

### 2.5.2 Live calls (2026-12-10, logged item 83)

A call is one WebSocket to `GET /v1/voice/live` (`CLOUD_VOICE_LIVE_PATH`), which the server relays to Gemini 4 Live speech to speech (`models/gemini-4-live`, audio out, no `thinkingConfig`,
the person's and the voice's words transcribed). The key stays in the server's environment. Auth: S or C as in §2.5.1, by `Authorization: Bearer` on the upgrade or `?token=` (never logged;
the token is cut from every logged URL). Any other upgrade path is answered 404. Frames are JSON text, one object each with a `type`
(`CloudVoiceLiveClientFrameSchema`, `CloudVoiceLiveServerFrameSchema` in `packages/protocol/src/cloud.ts`).

| From | Frame | Meaning |
|---|---|---|
| app | `start { instruction (<= 12000 chars), language?, tools? (<= 4) }` | first frame, within 10 s. The server checks the payer's minutes and the 3-at-once limit, then opens Google's session. Each tool is declared `NON_BLOCKING` |
| app | `audio { pcm }` | base64 PCM16 mono at 16 kHz (<= 180 000 chars a frame) |
| app | `audioEnd` | the microphone paused (muted) |
| app | `text { text }` | words typed into the call |
| app | `toolResponse { id, name, response, scheduling? }` | a tool's answer; `scheduling` is `INTERRUPT`, `WHEN_IDLE` or `SILENT` |
| app | `stop` | hang up |
| server | `ready { allowance }` | Google's session is set up; send audio now |
| server | `audio { pcm, sampleRate }` | base64 PCM16 mono, 24 kHz |
| server | `interrupted` | the person talked over the voice: drop any audio not yet played |
| server | `inputTranscript { text }`, `outputTranscript { text }` | pieces of what was heard and said |
| server | `turnComplete` | the voice finished a turn |
| server | `toolCall { calls: [{ id, name, args }] }`, `toolCallCancellation { ids }` | the voice asks for a tool, or takes the ask back |
| server | `allowance { allowance }` | the minutes after each count |
| server | `error { code, message }` | then the socket closes |
| server | `ended { why, durationMs, allowance? }` | `why`: `stopped`, `allowance`, `failed`, `limit` |

Counting is the server's alone: it adds up the PCM the voice produced (24 kHz, 2 bytes a sample), and charges it every 10 s (`LIVE_CHECKPOINT_MS`) and at the end, from the same counts as a
reading (§2.5.1). Only the voice's own audio is counted; listening is free. When the minutes end mid-call the server sends `error voice_allowance_ended`, `ended { why: 'allowance' }` and
closes. A call lasts at most an hour (`limit`). A refusal is an `error` frame and a close code: 4401 unauthorized, 4402 `voice_allowance_ended`, 4429 too many at once, 4503
`voice_unavailable`, 4400 anything else (a WebSocket has no HTTP status once it is open). The app closing the socket ends Google's session and counts what was produced.
`/voice/speak`, `/voice/speak/stream` and `/voice/warm` are unchanged (read aloud, older apps, the phone).
Not checked live: `adapters/speech/geminiLive.ts` was written from the documented `BidiGenerateContent` API and tested against a fake socket; no call has run against Google.

### 2.6 Webhooks (providers -> server)

| Method path | Auth | What |
|---|---|---|
| `POST /v1/webhooks/edfapay` | W: `X-EdfaPay-Signature` = hex HMAC-SHA256(webhook secret, raw body) | payment events (section 4). Always `200` for a valid delivery; `401` for a bad signature |
| `POST /v1/webhooks/cranl` | W: `CranL-Signature: t=<unix>,v1=<hex HMAC-SHA256("<t>.<body>")>`, within 10 minutes | sandbox state (`sandbox.sleeping`, `sandbox.running`, `sandbox.failed`, `sandbox.deleted`) and credit alerts (`credit.low`, `credit.depleted`, `budget.threshold`) |
| `GET /v1/health`, `GET /health` | P | `{ ok: true }`: the process answers |
| `GET /health/ready` | P | `200 { ok: true, database: 'ok', worker: 'ok' }`, or `503` with `database: 'down'` or `worker: 'late'`: for an outside monitor (labib/server/README.md, "Alerts") |

---

### 2.7 The web version (`/app`, 2026-12-22)

| Method path | Auth | Answer |
|---|---|---|
| `GET /app`, `/app/`, `/app/imessage/signed-in` | P | the web window's page: `cache-control: no-cache`, its own policy. 503 and a plain page while there is no build |
| `GET /app/web/assets/:file` | P | one of its files, cached for a year (the names carry their content's hash) |
| `GET /app/favicon.svg` | P | the mark |
| `GET`/`POST /app/v1/...` | web session cookie | the same route under `/v1`, for the list below only |

**What `/app/v1` takes.** The cookie (`__Host-labib_web`, the one the sign-in pages set) counts only with the header `x-labib-web: 1` **and** an `Origin` equal to the server's own, or, for a GET that names no origin, `Sec-Fetch-Site: same-origin`. Missing either: 403. No cookie: 401. A route outside the list: 404. There is no CORS on `/app`, and `/v1` never reads the cookie. Rate limits, session expiry and sign-out (`POST /account/sign-out`) are the website's and the API's own.

- GET: `overview`, `account`, `billing/catalog`, `teams/:id`, `computer`, `computer/devices`, `computer/notices`, `computer/access-log`, `computer/backups`, `voice/allowance`, `photos/allowance` (the `computer` ones also under `teams/:id/`).
- POST: `computer/start`, `pair`, `devices/remove`, `desktop`, `export-start`, `repair` and `billing/change-plan`, `.../preview`, `.../cancel` (these also under `teams/:id/`), `teams/:id/billing/start-again`, `computer/delete`, `billing/checkout`, `teams/:id/rename`, `logins`, `leave`, `invites`, `invites/:id/resend`, `invites/:id/revoke`, `members/:id/role`, `members/:id/remove`, `invites/accept`, `invites/decline`, `account/verify-email`, `account/verify-email/request`, `voice/checkout`, `photos/checkout`.
- So a computer's own calls, sync, reading aloud, making photos, webhooks, `/v1/admin`, hosts' enrolment and the sign-in routes are not reachable there.

There is no presence socket: the window reads `/overview` about every two minutes and when its tab comes back. It talks to the cloud computer directly (`wss://<id>.c.labib.bot/secure`, paired as any device).

A checkout started there returns to `/checkout/return?...&to=web`, which answers 303 to `/app?checkout=success|failure`, with `&confirming=1` while the payment isn't confirmed. The account pages' forms (`POST /account/*`) are refused (403) when the browser says they come from another site or a neighbouring one, which SameSite alone would let through.

### 2.8 Jadawel with a Labib account (2026-12-31)

| Method path | Auth | Answer |
|---|---|---|
| `POST /v1/jadawel/page` `{ url }` | S (also under `/app/v1`) | `{ url }`: Jadawel's page that connects at once. `url` is the `/oauth/authorize/` page one of the person's computers waits on; it must be on `JADAWEL_URL` and come back to a loopback address or to this server. 400 otherwise, 403 for an unverified email, 409 without a key. A computer's `bk_` token is refused |
| `POST /v1/jadawel/sign-in` `{ next }` | S | `{ url }`: Jadawel's page that only signs them in, then goes to `next`, one of their apps (`/page/<digits>`, 400 otherwise). For the desktop's own view of an app; refused as above |
| `GET /jadawel?request=` | web session | the phone's way in (`request`: that page's query, base64url): one Connect button. Signed out: sign-in first. No key or an unverified email: on to Jadawel's own approval page |
| `POST /jadawel` | web session, own form | on to Jadawel's page; only for a request that comes back to this server |
| `GET /jadawel?next=` | web session | "Continue with Labib" on Jadawel's sign-in page: signs in there and goes to `next` |

**The pass.** `v1.<payload>.<signature>`, both base64url: Ed25519 by `JADAWEL_LINK_SECRET_HEX` over `"labib-jadawel-pass-v1\n"` and the payload's bytes. The payload is JSON: `i` a random id (used once), `s` the account's id, `m` its verified email, `n` its name if any, `l` `ar`/`en`, `c` the request's `code_challenge` (absent when only signing in), `e` when it ends (10 minutes; Jadawel takes at most 15). It travels as `<JADAWEL_URL>/labib#pass=…&request=…` or `…&next=…`, behind the `#`, so no server or log is sent it. Jadawel holds only the public key (`docs/LABIB_ACCOUNT.md` there says what it does with a pass). The app falls back to the approval page whenever this route fails.

### 2.9 Support, help and operations (2027-01-01)

| Method path | Auth | Answer |
|---|---|---|
| `GET /v1/public/status` | P | `{ now, items }`: the incidents an operator chose to show, open ones and recent ones, in both languages |
| `GET /v1/public/help` | P | the help articles that are published, in both languages |
| `GET /v1/support/reports` | S | `{ items }`: the person's own reports, each with its reference, state and the answers they were sent |
| `POST /v1/support/reports` `{ category, text, app?, channel? }` | S | `{ ref, id }`. `category`: `complaint`, `problem`, `billing`, `account`, `suggestion` or `abuse`; `app`: what the app says about itself, only when the person left it on |
| `POST /v1/support/reports/:id/reply` `{ text }` | S | `{ items }`. Somebody else's report is `not_found` |
| `POST /v1/account/email/code` | S | a code to the address the account has now |
| `POST /v1/account/email` `{ email, code }` | S | `{ sent: true }`: a link to the new address, which changes nothing until it is opened there. `conflict` when another account has it, or for an operator's account |
| `POST /v1/billing/code` `{ code }` | S | a discount code, kept for the person's next checkout |

The panel's own are under `/v1/admin` (an operator's session, section "The operators' panel" of `labib/server/README.md`): `ops` and
`ops/kind/:kind`, `ops/record/:id` with `note`, `reply`, `renewed`, `readers`, `send` and `evidence`; `reports`; `invoices/missing`;
`payments/suspects` and `payments/:id/refund`; `customers/:id/days` and `customers/:id/email`; `teams/:id/admin`; `staff`. What
moves money, an account or a person's rights takes `{ reason, confirm, code }`: why, the customer's email typed out, and a fresh authenticator code.

**One refund, and what was done by hand.** EdfaPay takes one refund for a payment. `GET payments/:id/refund` answers `refunded: { halalas, at } | null`
beside what a refund would do. `POST` of part of the payment needs `once: true` (whoever asks knows the rest can't go back), else `refundOnce`, before the
code is taken. `POST payments/:id/settled` `{ reason }` (an owner): what a "paid, not delivered" payment was for was done by hand; `{ ok: true }`, or
`nothingToSettle`. The record of what failed stays, and nothing is sent to the customer.

**The first page.** `GET ops` also answers `now: [{ key, count, since, tab, id? }]`, the worst first, only what the role may see, never a zero: `incident`,
`serverDown`, `noServer`, `notDelivered`, `refundStuck`, `declines`, `ticket`, `noInvoice`. `since`: when the oldest began (null: not known). `id`, when
there is exactly one: the record (`incident`, `ticket`) or the customer's account (`notDelivered`, `refundStuck`, `declines`). No server is asked for the
page: `serverDown` is what the server watch found in its last look.

**What a record refuses.** Only what an edit sets is judged, so a record kept before a rule can still be noted, closed or put right.
An `issued` invoice needs its number and an amount (`invoiceNumber`); no other live one of its kind has that number, whatever its case (`invoiceTwice`);
its `orderId` exists (`noPayment`); `issuedAt` is today when empty. A `dispute`'s order is an approved payment (`noPayment`), which fills its customer and
amount when empty. An `active` cost has an amount (`costAmount`). An assignee's role can change that kind (`assigneeCannot`). An issued invoice with no
number, from before, counts as missing in `invoices/missing` and no customer is shown it.

---

## 3. The sign-in round trip (browser)

```
app (CloudAccountService.startSignIn)                 browser                         server
  verifier = 32 random bytes (base64url)
  challenge = base64url(SHA-256(verifier))
  state = 16 random bytes (base64url)
  open  GET <base>/sign-in?challenge=..&state=..&redirect=labib://cloud/signed-in  ----->  page (ar/en)
                                                       Continue with Google ------------>  GET /auth/google/start -> Google -> /auth/google/callback
                                                       or email, then a 6-digit code -->  POST /sign-in/otp/request, /sign-in/otp/complete
                                                       <-- { redirectUrl: appubot://cloud/signed-in?code=<grant>&state=<state> }
                                                       navigates to the deep link
  electron/cloudLinks.ts parses it (`parseSignedInLink`, cloudApi.ts:245) -> finishSignIn({ code, state })
  state must equal the one started (else RpcError sign_in_failed); expires after 15 min (sign_in_expired)
  POST /v1/auth/token { code, codeVerifier: verifier, device }  ---------------------------------------------->  checks SHA-256(verifier) = challenge, code unused and < 5 min old
  <-- { token, session }   token is kept (sealed with the OS keychain); the app then reads /v1/overview
```

Server rules: the grant `code` is `grant_<256 bits>`, stored hashed, single use (a wrong verifier burns it), valid 5 minutes. `redirect` must be one of
`ALLOWED_REDIRECTS` exactly (a query may follow). The default and the only value production accepts is `labib://cloud/signed-in`. Outside production the phone's Expo dev client may be
added as `exp://<host>:<port>/--/cloud/signed-in` with its exact host, port and path (`cloud.ts:27`); production refuses to start with any `exp://` or `appubot://` entry.
The one-time code is 6 digits, valid 10 minutes, 5 tries, stored as an HMAC. The deep link also carries `?error=` when the person cancels; the page doesn't produce it today.

**Checkout round trip**: app calls `POST /v1/billing/checkout` -> opens `checkoutUrl` (EdfaPay) -> customer pays (3-D Secure) -> EdfaPay redirects the browser to our `/checkout/return` and, independently, posts the
webhook -> the return page opens `<scheme>://cloud/checkout-done?status=...` -> the app calls `afterCheckout()` and polls `/v1/overview` every 15 s for 3 minutes, until `computer.state` leaves `provisioning`.

`APP_SCHEME` is the scheme the server hands browsers back to (checkout-done, invites). The sign-in uses whatever allowed `redirect` the app sent. Until phase 1 rebrands the app, set `APP_SCHEME=appubot`.

---

## 4. Payments (EdfaPay)

See `labib/server/src/adapters/payment/edfapay.ts` for the documented endpoints and the **assumptions**. Summary of the flow the server implements:

1. `POST /v1/billing/checkout` creates a `payments` row (`pending`, our `ord_...` id) and calls `POST {EDFAPAY}/api/v1/payment-gateway/initiate` (`X-API-KEY`, JSON: `orderId`, `amount` in SAR, `currency`, `customerDetails`, `auth: 'N'`,
   `recurringInit: 'Y'` to keep the card, `successUrl`, `failureUrl`). It answers EdfaPay's `data.redirectUrl`.
2. The webhook (`text/plain` JSON: `transactionId`, `orderId`, `amount`, `status` Redirect|Pending|Approved|Declined, `type`, `cardToken`) is verified over the raw body, recorded in `payment_events` (the idempotency key
   `<provider>:<transactionId>:<status>:<type>`: a retry changes nothing), matched to the order, and its **amount must equal the order's**. `Approved` for a `checkout` order activates the subscription, creates the team (Work plans) and queues the computer.
   - **A payment page whose webhook is lost** (`purpose` `checkout` `voice_hour` or `photo_pack`). The order stays `pending` and the server asks EdfaPay's list about it by our order id (`findByOrder`): 10 minutes, 40 minutes, 4 hours,
     1 day and 3 days after the page was opened, and once its person comes back with `status=success`, 30 seconds, 2 and 10 minutes after that (the job `billing.look`, set once per order: `meta.returnedAt`, and for 5 pages of an account in a day). That is 8 looks at most.
     The rounds of `billing.renewals` do the first five: at most 20 in a round, 3 of one account, and none more in a round once the list can't be read. A page older than 7 days isn't looked up.
     Most pages are simply closed: one nobody paid raises no alert and no email, and stays `pending`.
   - **A payment found there** runs through the webhook's own path (`apply`): the same amount check, leaving account, plan paid for already and page paid twice. One at a time works on an order (a lease in `pulses`,
     `order:<id>`, 2 minutes), so the webhook before, after or at the same moment changes nothing. Known to be paid and not started yet (`meta.paidThere`), it is tried again every round, and after 15 minutes the operators get
     `billing.paid`. One paid with another amount, or given back at EdfaPay already, isn't looked up again (`meta.passed`).
   - **The card.** EdfaPay's list has a `recurringToken` that may be empty. Without it the plan starts all the same (`meta.noCard` on the order, `subscription.noCard` for the apps); a webhook that comes later still saves the token
     (`keepCard`), unless a newer payment, a card, a free plan or the person's leaving took its place. The email about the new plan waits 10 minutes for it.
3. Renewals: at each period's end the worker charges the saved card (`POST /api/v1/payment-gateway/recurring`); a decline makes the plan `past_due` for `GRACE_DAYS` (retrying every 12 h), then `on_hold` and the computer is stopped; a new checkout restores it.
   A renewal cancelled while `past_due` isn't retried: the plan ends when the grace does.
   - **One charge at a time.** The order (`renewal` or `upgrade`, with what it pays for in `meta.renews` / `meta.change`) is written before the gateway is asked, in one step with a look at the subscription
     (`Repo.changeBilling`: its row is locked). While one is `pending` nothing else charges that subscription, whichever worker or request asks.
   - **A result nobody knows** (time-out, broken connection, 5xx, an answer that can't be read) leaves the order `pending`. It is not a decline: the plan stays as it is, and no email says the payment failed.
     Every round of `billing.renewals` asks the gateway about open orders (`GET /api/v1/transactions/filterTransaction?orderId=`), from 2 minutes on, an hour apart. An order that isn't listed proves nothing and stays open.
     The order is listed (`GET /v1/billing/payments`) under whose card it is (`cardOwner`), for a team too.
     After a day the operators get the alert `billing.open` and settle it: `pnpm --filter @labib/server settle <order id> paid <transaction id>`, or `… unpaid`.
   - **Settled once** (`settleCharge`), by whichever comes first: the answer, the webhook, the lookup or the operator. An approval counts also after a decline was written down.
   - **A request that never reached the gateway** (no connection, or 401, 403, 404, 429) made no payment: its order is removed, the renewal is tried in the next round, and the operators get `billing.renewals`.
   - **Money that can't be used** (the plan ended, another payment renewed it, an amount that isn't the order's, a page paid twice) changes nothing and raises the alert `payment:unapplied` with the order, to refund.
   - **Someone who left a team** isn't charged for it: their card is forgotten when they leave or are removed, and `mayCharge` looks once more before each charge. The team keeps its plan until the period's end;
     that renewal then has no card, so it is `past_due` and the first admin is told.
     The same when its payer is made a member or is suspended (`dropCard`, before the role or the suspension is written, so a stop halfway never leaves the card behind);
     then the card's owner and every admin left get an email at once. Being an admin again doesn't bring the card back.
4. Refunds (operator tool, `BillingService.refund`): `POST /api/v1/payment/refund`.
   - That a refund is asked for is written on the payment (`meta.refunding`, `refundDue`) before the gateway is asked, so of two at the same moment one goes. Confirmed, it is `meta.refund`.
   - No answer (time-out, 5xx, an answer that can't be read) means it may have been made: it is **never asked for again by itself**. Every round looks for it in the gateway's list, from 2 minutes on, an hour apart;
     after an hour the operators get `billing.refund` and run `refund <order id> done` (the money went back) or `refund <order id> again` (it did not).
   - A payment that arrives for an account being deleted is written down as paid and owed back in one step (`giveBack`), so a stop at any point leaves it for the next round. Not reached, the refund is sent again by itself; refused, it is told in the next round.
   - **A full refund of the current period's payment ends the plan** (`endRefunded`), once the money is known to have gone back, the way every plan ends: `expired` with `endedAt`, no card, no waiting change,
     the computer stops and is kept `KEEP_DAYS_AFTER_END` days. The end and `meta.ended` on the payment are one step; `refundDue` stays until what follows is done, so a round repeats it. The current period's payment is the newest
     paid checkout or renewal. A part, an older period, an upgrade, an hour of voice and money returned to an account being deleted end nothing. Until a full refund is settled the plan isn't charged.
   - **The list can't be read** (used for lost payments, unanswered charges and refunds): after an hour the operators get `billing.list`. It is tried every 10 minutes and is over by itself.
5. VAT: prices include 15%; `vatIn()` in `plans.ts` gives the VAT inside an amount. **ZATCA e-invoicing is not implemented** (PLAN 5.3, a separate task: it needs the owner's registration).

---

## 5. Computers (CranL) and the computer's side

**Backend -> provider** (`labib/server/src/adapters/compute/cranl.ts`, see its header for URLs and assumptions): create a persistent sandbox from the public image (`POST /sandboxes`, `keep: true`), publish the gateway port
publicly (`POST /sandboxes/{id}/ports`), `start`/`pause`/`stop`, resize, checkpoints (backups), delete (with CranL's confirmation token). The public URL is `https://<port>-<sandbox id>.sandbox.cranl.net`.

**Backend -> computer** control API (`HttpControl`): `POST <publicUrl>/control/<route>` with `Authorization: Bearer <controlToken>` (`CloudDeps.controlToken`, `context.ts:78`). Schemas exist for `bootstrap`
(`ControlBootstrapRequestSchema`, `cloud.ts:803`), `pairing` (`:821`), `state` (`:831`), `prepare` (`:839`), `locale` (`:798`), `members/revoke` (`:823`), `members/role` (`:826`). **(assumed)** `devices/revoke {id}` and `desktop {ttlSec}` have no schema.

**What a computer is created with** (env on the sandbox; the names are ours, for `apps/headless` to read and fill `CloudDeps`): `LABIB_CLOUD_CONTROL_TOKEN`, `LABIB_CLOUD_BACKEND_URL`, `LABIB_CLOUD_BACKEND_TOKEN`, `LABIB_CLOUD_PORT`.
The server bootstraps it right after creation (it retries while the gateway boots).

**Lifecycle the apps see** (`CloudComputerState`, `cloud.ts:304`): `provisioning` (plan paid, being created) -> `running` <-> `asleep` (idle pause) / `waking`; `on-hold`, `export-only` (stopped, kept
`KEEP_DAYS_AFTER_END` = 60 days, then `deleted`; `copy` says whether it is open for a download: `closed`, `starting`, `ready` with `until`); `suspended`; `failed` (creation gave up after 8 tries, or at once when the host refused its size). Subscribing again inside the 60 days brings the same computer back; after it, a new one is created.

**The task under way at a plan's end** (Labib, `docs/HOME-DESIGN.md`). With the home in the cloud, a plan that ends or goes on hold while the last heartbeat said an agent works (`busy`, for a turn or computer use: not for a screen watched or a channel connected) doesn't stop the computer yet. The stop waits until a heartbeat says it finished, 30 minutes at most. Meanwhile `GET /v1/computer` still says `running`, `POST /v1/computer/runner` answers `mine: false` (nothing new starts), and `POST /v1/home {to:'computer'}` is `conflict`.

**A size that doesn't happen.** A refusal that another try won't change (labib-hostd's `409 too_big`: a size above the host's caps) is not retried: the worker gives up at once (`E.providerRefused`). A plan's resize
(`computer.resize`) gives up after 5 tries or at that refusal: `resizing` ends, the computer keeps its size and state, and `message` says the size change didn't happen and to write to support@labib.bot (it stays through
sleeps until a resize works or the plan is bought again). A new computer the host refuses fails with its own line. The subscription stays as bought; the payment that paid for it (the plan change's `upgrade`, the
`renewal`, the `checkout`) gets `meta.notApplied` and the log an `ALERT:` line with the order id and amount (no personal data), to refund (`refund <order id>`) or apply by hand. Nothing is refunded by itself.

---

## 6. Relay (not built here): what the client expects

For the separate relay task. Sources: `packages/protocol/src/connect.ts`, `connectTicket.ts`, `packages/client/src/connect.ts`, `relaySession.ts`, `apps/desktop/src/main/core/services/connect.ts` and its test relay (`connect.test.ts`),
`testing/fakeRelay.ts`.

- **Address**: `CONNECT_RELAY_URL` (`connect.ts`), Labib's is `SITE.relay` = `wss://relay.labib.bot`. The relay terminates TLS and copies bytes it cannot read; everything inside is sealed end to end (`CHANNEL_VERSION` 3, AES-256-GCM).
- **Rooms**: `room = base32(SHA-256(ed25519 public key))[0:26]` (`roomIdForPublicKey`, `ROOM_ID_RE = /^[a-z2-7]{26}$/`).
- **Computer (host) side**: `WS <relay>/host` with header `x-connect-pubkey: <std base64 of the 32-byte Ed25519 public key>`. The relay sends text `{"t":"challenge","nonce":"<b64 32 bytes>"}`; the computer answers
  `{"t":"auth","sig":"<b64 Ed25519 over challengeMessage(nonce)>","ticket":"<relay pass>"}` (`challengeMessage` = `"appubot-connect-host-v1\n"` + nonce); the relay answers `{"t":"ready","room":"<id>"}` or
  `{"t":"error","reason":"..."}`. Reasons the client knows: `relay_full`, `relay_busy`, `rate_limited`, `challenge_timeout`, `bad_signature`, `bad_pubkey`, `ticket_required`. Close codes: `1012` (restart, reason `restart <seconds>` spreads the return), `4004` full,
  `4008` too many hosts from one address, `4009` replaced (another socket proved the same key), `4011` ticket required, `4029` rate limited. A second socket proving the same key replaces the first (`4009`). Before the upgrade a `429` with `Retry-After` is understood.
- **Relay pass**: `v1.<payload>.<signature>`; payload JSON `{ r: room, a: account id, e: expiry in unix seconds }`; signature = Ed25519 over `"appubot-connect-ticket-v1\n"` + payload bytes (`makeConnectTicket`, `connectTicket.ts`). The relay checks it with `verifyConnectTicket(ticket, publicKey, room, now)` using only
  the public key of `CONNECT_TICKET_SECRET_HEX` (`connectTicketPublicKey`): it never calls this backend. Passes last 7 days; the computer renews with < 24 h left. Send an `ticket_required` error/close `4011` when it is missing or bad.
  This server signs them at `POST /v1/connect/ticket`; it never stores them.
- **Phone side**: `WS <relay>/join/<room>`. The relay answers `{"t":"ready"}`, or `{"t":"no_host"}` (then closes), or `{"t":"error","reason":...}`; `reason: host_gone` as the close reason means the computer left.
- **Multiplexing** on the host socket, binary frames `[type u8][streamId u32 BE][payload]` (`RELAY_HEADER` = 5; `RelayFrame`: `OPEN` 1 (payload = the phone's address as text), `DATA` 2, `CLOSE` 3, `PING` 4 (echoed back)).
  Phone binary messages become `DATA` frames to the host and back. Single messages must stay under ~1 MB (`CHANNEL_FRAME_MAX` is 256 KiB sealed).
- **Wake** (PLAN 5.4, built: `labib/relay`, `labib/server`): the relay can't tell what a room is, so the backend records it: a cloud computer's own `POST /v1/connect/ticket` (backend token `bk_...`) stores `room -> computer`
  (table `relay_rooms`; the room follows the computer's key). When a phone joins a room with no host, the relay answers `no_host` as always and, without waiting, calls `POST /v1/relay/wake { room }` with `Authorization: Bearer <RELAY_TOKEN>`
  (the shared secret; the route is `404` until the server has `RELAY_TOKEN`, `401` for a wrong one, 30 wrong tries a minute per address). Answers: `200 { ok, state, woke }` (`woke: true` when a sleeping or stopped computer was queued to wake;
  a running or waking one is left alone), `404 not_found` (no computer has that room: a desktop's room), `409` with the state's own code (`on_hold`, `export_only`, `suspended`, `not_ready`: never woken). The relay asks about a room at most every 30 s
  and forgets a `404` room for 10 minutes. The phone isn't held: its next try finds the computer.
  **Phone notifications** (built: `labib/relay`): `GET` and `POST <relay>/push` (`packages/protocol/src/push.ts`), signed by the room's key and carrying the same relay pass in `x-connect-ticket`; this backend has no part in them.
  Cloud computers don't need the relay to be reached: the app dials `wss://<publicUrl host>/secure` directly (`cloudDirectUrl`, `connect.ts:85`).

---

## 7. Client-side gaps for the Labib build (found while writing this)

Fixed in phase 6 (registered in `docs/UPSTREAM.md`, marked `// LABIB:`) unless said otherwise.

1. **Fixed.** `isCloudUrl` (`packages/client/src/connect.ts`) and the gateway's `hostAllowed` (`apps/desktop/src/main/core/gateway.ts`) now know `*.sandbox.cranl.net` beside `*.agent37.app`.
   A sandbox's host name must be a DNS label (letters, digits, hyphens): the gateway's `HOST_RE` has no underscore, so CranL's real sandbox ids must be hyphenated (the in-memory fake's `sbx_1_ab` is not a real host name).
2. `CLOUD_BACKEND_URL` (`cloudAccount.ts:36`), `CLOUD_API_URL`, `CLOUD_SIGNED_IN_LINK`, `CLOUD_CHECKOUT_DONE_LINK` (`cloud.ts:19-30`), `CONNECT_RELAY_URL` (`connect.ts`): phase 1's rebrand (done by `labib/scripts/rebrand.mjs`).
3. **Fixed.** `CloudRegion` is now `'us'|'eu'|'ap-south'|'sa'`; the client never shows the region, and the server answers `sa` (Riyadh) by default.
4. **Done.** `apps/headless` serves `/control/*` (bootstrap, pairing, state, prepare, locale, members/revoke, members/role, devices/revoke, devices/save, devices/restore, desktop, status, health) on the gateway's own port and sends the heartbeat, reading the env of section 5.
   The two assumed routes are now defined by their implementation: `POST /control/devices/revoke {id}` (the id the device paired as, or the computer's own: `{ ok, revoked }`) and `POST /control/desktop {ttlSec}` -> `{ websocketUrl, expiresAt }`
   (`wss://<host>/websockify?token=<expiry>.<mac>`, bridged to Xvnc on localhost for noVNC). Also served: `GET /control/status` (`ControlStatusResponseSchema`) and `GET /control/health`.
5. **Done.** The pairing step of `CloudAccountService.pair` is exercised end to end by `apps/headless/test/e2e.test.ts` (this server in-process, a real headless process, the desktop's own account service).

## 8. Uncertain or assumed, in one list

- EdfaPay: card token field name (`cardToken` vs `recurringToken`), the recurring answer shape, decimal SAR amounts, no documented zero-amount verification (trial = a small charge), the webhook URL and secret are set by hand in the dashboard. See `edfapay.ts`.
- EdfaPay, to ask before real renewals: what `transactionId` in the recurring request must be (we send our new order id to `/api/v1/`; EdfaPay's Android example sends the id of the transaction that saved the card, to `/api/v2/`), whether a recurring charge sends a webhook with our order id, and that the list's filter by order is the query parameter `orderId`.
- EdfaPay, about a payment found without its webhook: that a hosted page's payment is in the list under our order id with the webhook's `transactionId`, and that `recurringToken` is filled there (the field is in the type their published SDK reads; nothing says when it has a value). See `edfapay.ts`, 10 to 12.
- CranL: sandbox answers are free-form in the OpenAPI (we read `id`, `status`); checkpoint list path and item fields; `rebuild` path (docs only); region is not selectable per sandbox; public sandbox URLs wake on use only for *sleeping* (not `paused`) sandboxes - unverified. See `cranl.ts`.
- Work plan names and prices (our mapping of PLAN section 6); `PAIRED_DEVICES_MAX` applies per person on a team's computer.
- `GET /computer/devices` reads the backend's own pairing record (it never wakes the computer); AppuBot's backend asked the computer.
