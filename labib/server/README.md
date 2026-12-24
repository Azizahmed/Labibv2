# @labib/server

Labib's thin backend (docs/PLAN.md, phase 5): accounts and sign-in, subscriptions (EdfaPay), the cloud computers (CranL sandboxes), teams, pairing.
**It stores no chats and no memory**: each computer is the source of truth for its own data. The contract with the apps is
[docs/contracts/backend-api.md](../../docs/contracts/backend-api.md); read it first.

TypeScript on Node 22, [Hono](https://hono.dev), `zod` with the schemas of `@appubot/protocol` (the same ones the client checks answers with), PostgreSQL through a thin repository layer.
The WebSocket relay is `labib/relay` (`@labib/relay`); this server signs its passes and wakes a paused computer when the relay asks (`POST /v1/relay/wake`).

```
src/
  config.ts            every setting, from the environment (see .env.example)
  plans.ts             plans and SAR prices (VAT included)
  db/                  tables.ts (the only tables), table.ts (the repository interface), memory.ts, pg.ts, repo.ts
  adapters/
    payment/           PaymentProvider: edfapay.ts (real), fake.ts
    compute/           ComputerProvider: cranl.ts (real), fake.ts;  ComputerControl: control.ts (HTTP to the computer), fake.ts
    messaging/         codes, invites, reset links, reminders: cranl.ts (email, real), a dev one that logs, one that refuses
  services/            auth, billing (the subscription engine), computers, teams, views (what the apps read)
  worker/worker.ts     the provisioning worker (a job queue in Postgres)
  http/                app.ts (routes), pages.ts (sign-in, account, return pages), ratelimit.ts
  build.ts, main.ts    wiring and the process
test/                  vitest: unit tests with fakes, the real client against the server, Postgres runs
```

## Run it

```sh
pnpm install                                   # at the repository root (ELECTRON_SKIP_BINARY_DOWNLOAD=1 skips the app's binary)
cp labib/server/.env.example labib/server/.env # then fill it (see below)
pnpm --filter @labib/server dev                # API + worker, on :8080, with the fakes if you left them on
```

With `MEMORY_DB=1`, `PAYMENT_PROVIDER=fake`, `COMPUTE_PROVIDER=fake` and `OTP_SENDER=dev` it runs with no outside service: sign up with an email and a password, or use the one-time code printed in the log,
and there is no way to pay (the fake gateway has no page; the tests play the webhook). Point a desktop build at it with `cloudBackendUrl`.

```sh
pnpm --filter @labib/server typecheck
pnpm --filter @labib/server test                       # in-memory: always runs
DATABASE_URL=postgres://postgres:pw@127.0.0.1:5432/labib pnpm --filter @labib/server test   # also runs the Postgres tests
docker run -d --name labib-pg -e POSTGRES_PASSWORD=pw -e POSTGRES_DB=labib -p 5432:5432 postgres:17   # a database for them
```

The Postgres tests each use a schema of their own in that database, so they never meet one another's rows.

## Environment

The full list, with comments, is [.env.example](.env.example). Every secret comes from the environment; none is in the repository. **Production** (`NODE_ENV=production`) refuses to start unless these are set and are not fakes:

| Variable | What it is |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string. The tables are created at start (idempotent) |
| `SERVER_SECRET` | >= 32 chars. HMAC key for one-time codes, portal links and the tokens computers use against this backend and the backend uses against computers. Production refuses to start without it; elsewhere an unset one becomes a random secret for that process (with a warning), so links and tokens stop working on restart |
| `CONNECT_TICKET_SECRET_HEX` | 64 hex chars (an Ed25519 secret). Relay passes are signed with it; the relay is given its public key (`pnpm --filter @labib/relay public-key` prints it) |
| `RELAY_TOKEN` | >= 32 chars, the secret the relay shows at `POST /v1/relay/wake` (the relay's `BACKEND_TOKEN`). Unset: that route is closed and a paused computer is not woken by a phone joining the relay |
| `PAYMENT_PROVIDER=edfapay`, `EDFAPAY_API_KEY`, `EDFAPAY_WEBHOOK_SECRET` | the EdfaPay merchant API key, and the webhook secret you set in its dashboard |
| `SPEECH_PROVIDER=gemini`, `GEMINI_API_KEY`, `GEMINI_LIVE_MODEL`, `GEMINI_VOICE` | spoken replies (contract 2.5.1): Google Gemini Live reads them here, so the key never reaches an app. `GEMINI_LIVE_MODEL` defaults to `gemini-4-live`, `GEMINI_VOICE` to `Sulafat`. `SPEECH_PROVIDER=none` (the default): replies arrive as text. `fake` is for tests and refused in production. **Never run against the live API** |
| `VOICE_FREE_SECONDS`, `VOICE_HOUR_HALALAS` | the free spoken minutes every account gets once (default 900), and the price of one more hour in halalas (default 1000, SAR 10). Hours per paid plan are `voiceHoursMonthly` in `src/plans.ts` (2, 5, 10, 20 by price; a team's computer spends its team's hours, then its owner's minutes) |
| `COMPUTE_PROVIDER=cranl`, `CRANL_API_KEY`, `CRANL_PROJECT_ID`, `CRANL_IMAGE` | a CranL API key (scopes `sandboxes:read`, `sandboxes:write`, `billing:spend`; set a monthly spend cap on it), the project in `riyadh-1`, the computer's Docker image |
| `SNDR_API_KEY`, `EMAIL_API_KEY`, `EMAIL_FROM` | Email, through one of two services: SNDR (`SNDR_API_KEY`, a key with the scope `send` alone), or CranL (`EMAIL_API_KEY`, the scope `email:send` alone), used only when there is no SNDR key. `EMAIL_FROM` is the sender (`Labib <support@labib.bot>`), on a domain verified with the service used. SNDR's free plan sends 3,000 emails a month; past it nothing goes out and the log says `ALERT: SNDR's emails for this month are used up`. With either key, team invites, password resets, the code that confirms an email and the reminders before a kept computer is deleted are sent, whatever `OTP_SENDER` is. Without it none is: an invite is marked `mailFailed` for the admins, and the reset page points to `SUPPORT_EMAIL` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Sign in with Google (OpenID Connect, code + PKCE). Register `{PUBLIC_URL}/auth/google/callback` as the redirect URI. Both or neither; without them the button isn't shown. Steps: "Sign in with Google, set up" below |
| `SUPPORT_EMAIL` | default `support@labib.bot`: the forgot-password page says to write there when no reset email can be sent (neither email key) |
| `OTP_SENDER` | the one-time sign-in code. `dev` (the default outside production, refused in it) logs codes; `email` sends them with the email key above, to email addresses only; `none` (the default in production) removes the sign-in code's routes (confirming an email from inside an account still works with an email key). Labib in Chrome's "Use an email code instead" needs `email` in production; without it people sign in with Google, a password or from their Labib apps |

| `ALLOWED_REDIRECTS` | where a browser sign-in may return to. Default and the only value production takes: `labib://cloud/signed-in`. Outside production an Expo dev client can be added with its exact host: `exp://192.168.1.5:8081/--/cloud/signed-in` |
| `EXTENSION_IDS` | the ids of Labib in Chrome a browser sign-in may return to, comma separated. Default: the build in `labib/extension` (`EXTENSION.id` in `@labib/brand`). The Chrome Web Store gives its own id unless the same key is uploaded: add it here. Empty: none |
| `TRUST_PROXY` | how many proxies in front append to `X-Forwarded-For` (CranL: 1). The client address is read that many entries from the right, as the relay does; default 1 in production, 0 (the socket) elsewhere |
| `JOIN_URL` | the origin of join and invite links (`/j/<code>`, `/invite`). Default: `PUBLIC_URL`, since this server serves both |
| `ALERT_ACCOUNTS` | Labib's operator accounts (emails): their own computers get a `credit_low` notice, at most once a day, when the compute provider's prepaid credit runs low. Customers never see it |
| `SYNC_ACCOUNTS` | who has one synced Labib (`docs/SYNC-PLAN.md`). Empty (the default): nobody begins. `since:2027-01-31`: accounts made from that day on (Riyadh). Emails, comma separated, also beside a `since`: those accounts. `all`: everyone. Read by the apps with the account and by a cloud computer with its heartbeat. An account that has begun keeps it when it is no longer named here: its computers hold the same agents by then, and apart each would run everything twice |
| `STARTER_OFFER`, `STARTER_OFFER_HALALAS`, `STARTER_OFFER_MONTHS`, `STARTER_OFFER_UNTIL` | the pre-launch offer on Starter, paid monthly. `STARTER_OFFER=1` switches it on: the catalog's Starter carries `offer` and a Starter monthly checkout is charged `STARTER_OFFER_HALALAS` (default 4400, SAR 44, VAT included) in place of the plan's SAR 89, for the subscriber's first `STARTER_OFFER_MONTHS` billing months (default 1; 0: for as long as they stay on Starter monthly), then the plan's price. `STARTER_OFFER_UNTIL` (`YYYY-MM-DD`, to the end of that day in Riyadh) closes it to newcomers; empty: until switched off. Off (the default): SAR 89 everywhere, no code change; whoever joined during the offer keeps what they were promised (`subscription_offers`). The price in `plans.ts` never changes |
| `PANEL_OPERATORS` | who may sign in to the operator panel at `/panel` (emails, comma separated; `email=viewer` for a read-only role, the default is `owner`). Empty (the default): no panel, every `/panel` address answers 404. See "The operator panel" below |

Also: `PUBLIC_URL` / `WEB_URL` (default the brand's `SITE.api` and `SITE.web`), `APP_SCHEME`, `CRANL_WEBHOOK_SECRET`, `COMPUTER_PORT`, `COMPUTER_IMAGE_REVISION`, `TRIAL_DAYS`,
`IDLE_MINUTES`, `KEEP_DAYS_AFTER_END`, `GRACE_DAYS`, the rate limits, `RUN_WORKER`.

Things you set up by hand at the providers:

1. **EdfaPay dashboard** -> Configuration -> Webhook: URL `https://run.labib.bot/v1/webhooks/edfapay`, a secret (that is `EDFAPAY_WEBHOOK_SECRET`), events for transactions. Ask EdfaPay support to enable recurring (card token) payments for the merchant.
2. **CranL**: a project in `riyadh-1`; an API key with a spend cap; (optionally) an account webhook `POST /api/v1/sandboxes/webhooks` to `.../v1/webhooks/cranl` for `sandbox.*` and `credit.*`; prepaid credit (the worker logs `ALERT` when it runs low).
3. **DNS**: `run.labib.bot` to this app on CranL (PLAN.md, section 7, question 12).

### Sign in with Google, set up

In the [Google Cloud console](https://console.cloud.google.com/auth/overview), a project for Labib, then **Google Auth Platform**:

1. **Branding**: app name `Labib`; user support email; home page (the website); privacy policy (`<website>/legal/privacy/`); terms (`<website>/legal/terms/`); authorized domain `labib.bot` (and the website's own while it is elsewhere); developer contact email. The home page and the policy have to open for anyone.
2. **Audience**: `External`, then **Publish app** (`In production`). In `Testing` only the listed test users (100 at most) can sign in.
3. **Data Access**: `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`, nothing else. These aren't sensitive, so the app needs no review; showing the name and a logo on Google's page needs brand verification.
4. **Clients** -> Create client -> **Web application**: authorized redirect URI `https://run.labib.bot/auth/google/callback` (`{PUBLIC_URL}/auth/google/callback`, exactly). No JavaScript origin is needed. Copy the secret then: it is shown once.
5. The two values go in this app's environment as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. The button shows after a restart.

## The web version (`/app`)

`https://run.labib.bot/app` is the desktop window built for a browser (`apps/desktop/vite.web.config.ts`, the design in [HOME-DESIGN.md](../../docs/HOME-DESIGN.md), "The web"). `Dockerfile.server` builds it in a stage of its own and copies only its output into the image. From source: `pnpm --filter @appubot/desktop build:web`, then start the server; `WEB_APP_DIR` names another folder. With nothing built, `/app` answers a short page saying so (503).

For work on the window, `pnpm --filter @appubot/desktop dev:web` serves it at `http://localhost:5199/app` against `LABIB_WEB_BACKEND` (default `https://run.labib.bot`).

## The operator panel (`/panel`)

Labib's own panel for running the business, served by this server (`src/panel`): an overview (customers, paying
customers, monthly income), customers and teams (plan, status, members), payments as recorded here, each host's health
(hostd `GET /v1/info`), and an audit log. Arabic and English. It is in this server, not an app beside it, because it reads
the same tables through the same repository and deploys with it; nothing new holds the database's address.

- **Who gets in**: three checks on every request, each made here against ids. An account session (the usual sign-in), that
  account's email in `PANEL_OPERATORS` (and confirmed), and a panel session opened with an authenticator code (TOTP). Anyone else gets the
  same 404 as an address that doesn't exist. The panel session lasts 12 hours, 30 minutes idle.
- **Enrol an authenticator**: `pnpm --filter @labib/server panel-enrol <email> [--replace]`, run where the server runs.
  Like the refund there is no HTTP route for it. The secret is printed once and kept sealed under `SERVER_SECRET`, so
  rotating that secret means enrolling again.
- **What it changes**: suspending a customer or lifting it (owner role; the operator types the customer's email and a
  reason). Refunds stay on the `refund` command. Every sign-in, refused code and change is a row in `panel_audit`.
- **Free computers** (the website's admin console, Customers; owner role): the owner gives anyone a personal plan for
  nothing, on the server they pick (`POST /v1/admin/free`, `PanelService.giveFree`). No order, payment or card, and no
  renewal charge: `subscriptions.free` marks it, and it counts in no income figure. An email with no account gets one, with
  a 30-minute link that sets its password for the owner to pass on. With an end date it ends by itself; without, its months
  roll on until the owner ends it (`POST /v1/admin/customers/:id/free/end`); either way the files are kept
  `KEEP_DAYS_AFTER_END` days. `computers.wantHost` keeps the picked server: the computer is made there or fails, never on
  another. A computer already made stays on its server (there is no move yet), and someone who pays needs a confirmation,
  since their card is forgotten. Tests: `test/freePlans.test.ts`.
- **What it never shows**: chats and agent memory are not in this database; tokens, card tokens, computer keys and
  addresses are never put on a page (`panel/service.ts` names every field it returns; `test/panel.test.ts` checks it).
- Next: hosts in the database and one-command enrolment, `docs/design/panel-hosts.md`.

## Where it runs (CranL, test deploy since 2026-11-26)

| What | CranL (project **Labib**, region Riyadh) | Address |
|---|---|---|
| API and worker | app `labib-api`, Dockerfile path `Dockerfile.server`, port 8080 | `https://run.labib.bot` (CNAME `labib-api-mr8ehr.cranl.net`) |
| Relay | app `labib-relay`, Dockerfile path `Dockerfile.relay`, port 8080 | `wss://relay.labib.bot` (CNAME `labib-relay-qit2np.cranl.net`) |
| Database | `labib-db`, PostgreSQL 17 | internal host only, `DATABASE_URL` of `labib-api` |
| Cloud computers | **Hostinger** `76.13.5.113` (not CranL): `labib-hostd` + `docker-socket-proxy` (compose project `labib-hostd`), image `labib-computer:latest` (with voxl), at most 1 computer of 1 CPU / 2500 MB | API `https://host1.labib.bot`; computers `https://<id>.c.labib.bot` (A records `host1`, `*.c`) |

DNS for `labib.bot` is at Namecheap (BasicDNS): two CNAME records, `run` and `relay`. CranL issues the certificates.
Both apps build from `main` of this repository. CranL builds with the Dockerfile's own folder as the context, which is why both Dockerfiles are at the root.
The secrets (`SERVER_SECRET`, `CONNECT_TICKET_SECRET_HEX`, `RELAY_TOKEN`; the relay's `CONNECT_TICKET_PUBLIC_KEY_HEX` and `BACKEND_TOKEN`) live only in each app's environment on CranL.

**This is a test deploy**: `NODE_ENV=development`, `PAYMENT_PROVIDER=fake`, `OTP_SENDER=dev` (sign-in codes appear in the app's log on CranL), `TRUST_PROXY=1`,
`COMPUTE_PROVIDER=host` with `COMPUTE_HOSTS` (host1; its token is the host's `HOSTD_TOKEN` in `/srv/labib/hostd.env`) and `TEST_CHECKOUT_EMAILS` (Aziz's
account only): that account's checkout opens the test page (Pay (test)), which creates a real computer on host1. Everyone else's checkout goes nowhere.
On host1: `/srv/labib/hostd-deploy` (compose), nginx sites `/etc/nginx/http.d/20-labib-computers.conf` and `21-labib-hostd.conf`, certificates in
`/etc/nginx/labib/certs` (acme.sh, renewed by the host's daily cron), `labib-nginx-sync` (OpenRC), backups in `/srv/labib/backups`; see labib/hostd/README.md. Production needs the EdfaPay keys, an email or SMS sender for the codes, a CranL key for sandboxes, and `NODE_ENV=production`.

## How it works, briefly

- **Sign-in**: the app opens `/sign-in?challenge&state&redirect`; the page offers Google, an email and a password, or a one-time code, as configured; the grant goes back through the deep link; the app redeems it at `/v1/auth/token` with its PKCE verifier.
- **Whose email it is**: a sign-up with a password proves nothing about its email (`accounts.emailVerified` is false). Whatever is meant for an address (invites, join requests, the operator list, a free plan given by email) asks for `emailVerified` before it trusts `account.email`; so must anything new. It is proved by Google, a code or a reset link (`services/auth.ts`, contract 2.1; `test/verifiedEmail.test.ts`).
- **Emails people cause** are limited per address, per sender and per client address (`auth.ts`, `teams.ts`, `http/app.ts`; the invite and reset limits are in memory, per process), and logs never hold an address.
- **Billing engine**: EdfaPay has hosted checkout, webhooks and a saved-card token, but no subscriptions, so `services/billing.ts` is the engine: periods, trial, renewal by charging the card token, a 3-day grace then on hold, upgrades with proration, scheduled downgrades, cancel at the period's end, one-day keep after the plan ends, refunds.
- **Computers**: a paid plan queues `computer.create`; the worker creates the sandbox, publishes its port, and bootstraps the computer through its control API. Idle computers are paused; a request wakes them; an ended plan stops the computer and deletes it a day later.
- **Worker**: `jobs` table, claimed with `FOR UPDATE SKIP LOCKED`; retries with backoff; periodic work is queued once per time slot, so several processes can run it. Run the API and worker together (default) or `RUN_WORKER=0` on API-only instances plus a separate worker process.
- **Security**: per-address and per-account rate limits (in memory, per process: put an edge limit in front for more), one-time codes and grants stored hashed, session tokens stored as SHA-256, webhooks verified over the raw body, CSP with nonces on every page, secrets only from the environment. Computers authenticate with HMAC-derived tokens that are never stored.

## What is real, what is not

Real: every route of the contract except the ones below; the EdfaPay and CranL adapters (written from their public docs, **never run against the live services**: see the assumptions in the headers of `edfapay.ts` and `cranl.ts` and section 8 of the contract); the Postgres repository (tested against Postgres 17).

Not done: SMS; an email service run against the live CranL (written from its public API document); VAT invoices come from EdfaPay (the owner's decision), but its API returns no invoice or receipt link to show on the account page yet (`adapters/payment/edfapay.ts`, "VAT invoices"); EdfaPay's older hash-signed API (this is the v2 JSON one); account deletion; an admin panel (refunds and suspensions are service methods).
Transactions: each repository call is atomic, a flow across several is not (a webhook that fails halfway forgets its delivery so the gateway's retry redoes it; the steps are written to be repeatable).
