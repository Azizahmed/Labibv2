# @labib/server

Labib's thin backend (docs/PLAN.md, phase 5): accounts and sign-in, subscriptions (EdfaPay), the cloud computers (containers on our own servers, or CranL sandboxes), teams, pairing.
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
    compute/           ComputerProvider: host.ts (labib-hostd, the live one), cranl.ts, fake.ts;  ComputerControl: control.ts (HTTP to the computer), fake.ts
    messaging/         codes, invites, reset links, reminders: sndr.ts and cranl.ts (email, real), template.ts (how every email looks), a dev one that logs, one that refuses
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

With `MEMORY_DB=1`, `PAYMENT_PROVIDER=fake`, `COMPUTE_PROVIDER=fake` and `OTP_SENDER=dev` it runs with no outside service: sign in with any email and the code printed in the log,
and there is no way to pay (the fake gateway has no page; the tests play the webhook). Point a desktop build at it with `cloudBackendUrl`.

```sh
pnpm --filter @labib/server typecheck
pnpm --filter @labib/server test                       # in-memory: always runs
DATABASE_URL=postgres://postgres:pw@127.0.0.1:5432/labib pnpm --filter @labib/server test   # also runs the Postgres tests
docker run -d --name labib-pg -e POSTGRES_PASSWORD=pw -e POSTGRES_DB=labib -p 5432:5432 postgres:17   # a database for them
```

The Postgres tests each use a schema of their own in that database, so they never meet one another's rows. On GitHub they always run, on the PostgreSQL 17 of `.github/workflows/labib-ci.yml`; a run there with no `DATABASE_URL` fails (`test/database.setup.ts`).

## Environment

The full list, with comments, is [.env.example](.env.example). Every secret comes from the environment; none is in the repository. **Production** (`NODE_ENV=production`) refuses to start unless these are set and are not fakes:

| Variable | What it is |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string. The tables are created at start (idempotent) |
| `SERVER_SECRET` | >= 32 chars. **Keep a copy outside CranL**: the keys of the copies off the servers are sealed under it, and without it no computer can be brought back from one. HMAC key for one-time codes, portal links and the tokens computers use against this backend and the backend uses against computers. Production refuses to start without it; elsewhere an unset one becomes a random secret for that process (with a warning), so links and tokens stop working on restart |
| `CONNECT_TICKET_SECRET_HEX` | 64 hex chars (an Ed25519 secret). Relay passes are signed with it; the relay is given its public key (`pnpm --filter @labib/relay public-key` prints it) |
| `JADAWEL_LINK_SECRET_HEX` | 64 hex chars (an Ed25519 secret of its own, not the relay's). Passes for Jadawel are signed with it, so one press connects it. Jadawel is given its public key as `JADAWEL_LABIB_PUBLIC_KEY` (`pnpm --filter @labib/relay public-key <hex>` prints it). Unset: Jadawel asks the person itself, as before |
| `JADAWEL_URL` | Jadawel's address. Default `https://app.jadawl.site` |
| `RELAY_TOKEN` | >= 32 chars, the secret the relay shows at `POST /v1/relay/wake` (the relay's `BACKEND_TOKEN`). Unset: that route is closed and a paused computer is not woken by a phone joining the relay |
| `PAYMENT_PROVIDER=edfapay`, `EDFAPAY_API_KEY`, `EDFAPAY_WEBHOOK_SECRET` | the EdfaPay merchant API key, and the webhook secret you set in its dashboard |
| `SPEECH_PROVIDER=gemini`, `GEMINI_API_KEY`, `GEMINI_LIVE_MODEL`, `GEMINI_VOICE` | spoken replies (contract 2.5.1): Google Gemini Live reads them here, so the key never reaches an app. `GEMINI_LIVE_MODEL` defaults to `gemini-4-live`, `GEMINI_VOICE` to `Sulafat`. `SPEECH_PROVIDER=none` (the default): replies arrive as text. `fake` is for tests and refused in production. **Never run against the live API** |
| `VOICE_FREE_SECONDS`, `VOICE_HOUR_HALALAS` | the free spoken minutes every account gets once (default 900), and the price of one more hour in halalas (default 1000, SAR 10). Hours per paid plan are `voiceHoursMonthly` in `src/plans.ts` (2, 5, 10, 20 by price; a team's computer spends its team's hours, then its owner's minutes) |
| `PHOTO_PROVIDER=openrouter`, `OPENROUTER_API_KEY`, `PHOTO_MODEL` | included photos (contract 2.5.1b): made through OpenRouter with Labib's own key, which never reaches an app. `PHOTO_MODEL` defaults to `meta/muse-image-2`, about USD 0.01 a photo; look at a dearer model's price first, since 100 photos sell for SAR 10. `PHOTO_PROVIDER=none` (the default): none are made and none are sold. `fake` is for tests and refused in production. **Never run against the live API** |
| `PHOTO_FREE_COUNT`, `PHOTO_PACK_COUNT`, `PHOTO_PACK_HALALAS` | the free photos every account gets once (default 10), and the pack bought on top (default 100 for 1000 halalas, SAR 10). Photos per paid plan are `photosMonthly` in `src/plans.ts` (100, 200, 400, 1000 by price) |
| `COMPUTE_PROVIDER=cranl`, `CRANL_API_KEY`, `CRANL_PROJECT_ID`, `CRANL_IMAGE` | a CranL API key (scopes `sandboxes:read`, `sandboxes:write`, `billing:spend`; set a monthly spend cap on it), the project in `riyadh-1`, the computer's Docker image |
| `SNDR_API_KEY`, `EMAIL_API_KEY`, `EMAIL_FROM` | Email, through one of two services: SNDR (`SNDR_API_KEY`, a key with the scope `send` alone), or CranL (`EMAIL_API_KEY`, the scope `email:send` alone). With both, SNDR sends and CranL takes over an email SNDR can't send, so sign-in codes keep going out when one of them is down. `EMAIL_FROM` is the sender (`Labib <support@labib.bot>`), on a domain verified with the service used. SNDR's free plan sends 3,000 emails a month; past it nothing goes out and the log says `ALERT: SNDR's emails for this month are used up`. With either key, team invites, an administrator's password reset, the code that confirms an email, the emails about a plan and its money, and the reminders before a kept computer is deleted are sent, whatever `OTP_SENDER` is. Without it none is: an invite is marked `mailFailed` for the admins |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Sign in with Google (OpenID Connect, code + PKCE). Register `{PUBLIC_URL}/auth/google/callback` as the redirect URI. Both or neither; without them the button isn't shown. Steps: "Sign in with Google, set up" below |
| `SUPPORT_EMAIL` | default `support@labib.bot`: where the pages say to write, for example when a sign-in code can't be sent |
| `OTP_SENDER` | the one-time sign-in code, which with Google is how customers sign in. `dev` (the default outside production, refused in it) logs codes; `email` (the default in production) sends them with the email key above, to email addresses only; `none` removes the sign-in code's routes: without Google keys **nobody can sign in** then, and the server says so in its log as it starts |

| `ALLOWED_REDIRECTS` | where a browser sign-in may return to. Default and the only value production takes: `labib://cloud/signed-in`. Outside production an Expo dev client can be added with its exact host: `exp://192.168.1.5:8081/--/cloud/signed-in` |
| `EXTENSION_IDS` | the ids of Labib in Chrome a browser sign-in may return to, comma separated. Default: the build in `labib/extension` (`EXTENSION.id` in `@labib/brand`). The Chrome Web Store gives its own id unless the same key is uploaded: add it here. Empty: none |
| `TRUST_PROXY` | how many proxies in front append to `X-Forwarded-For` (CranL: 1). The client address is read that many entries from the right, as the relay does; default 1 in production, 0 (the socket) elsewhere |
| `JOIN_URL` | the origin of join and invite links (`/j/<code>`, `/invite`). Default: `PUBLIC_URL`, since this server serves both |
| `ALERT_ACCOUNTS` | Labib's operator accounts (emails): their own computers get a `credit_low` notice, at most once a day, when the compute provider's prepaid credit runs low. Customers never see it |
| `ALERT_EMAILS` | who gets an email when something breaks (5 addresses at most, comma separated; they need no Labib account). Empty: the addresses in `ALERT_ACCOUNTS`. Neither, or no email service (`SNDR_API_KEY` or `EMAIL_API_KEY`): alerts are lines in the log only. See "Alerts" below |
| `RELAY_HEALTH_URL` | the relay's health address, looked at every minute. Unset: `https://relay.labib.bot/health` with `NODE_ENV=production`, nothing otherwise (so set it on a deploy that runs in development mode); `none`: not looked at |
| `SYNC_ACCOUNTS` | who has one synced Labib (`docs/SYNC-PLAN.md`). Empty (the default): nobody begins. `since:2027-01-31`: accounts made from that day on (Riyadh). Emails, comma separated, also beside a `since`: those accounts. `all`: everyone. Read by the apps with the account and by a cloud computer with its heartbeat. An account that has begun keeps it when it is no longer named here: its computers hold the same agents by then, and apart each would run everything twice |
| `STARTER_OFFER`, `STARTER_OFFER_HALALAS`, `STARTER_OFFER_MONTHS`, `STARTER_OFFER_UNTIL` | the pre-launch offer on Starter, paid monthly. `STARTER_OFFER=1` switches it on: the catalog's Starter carries `offer` and a Starter monthly checkout is charged `STARTER_OFFER_HALALAS` (default 4400, SAR 44, VAT included) in place of the plan's SAR 89, for the subscriber's first `STARTER_OFFER_MONTHS` billing months (default 1; 0: for as long as they stay on Starter monthly), then the plan's price. `STARTER_OFFER_UNTIL` (`YYYY-MM-DD`, to the end of that day in Riyadh) closes it to newcomers; empty: until switched off. Off (the default): SAR 89 everywhere, no code change; whoever joined during the offer keeps what they were promised (`subscription_offers`). The price in `plans.ts` never changes |
| `PANEL_OPERATORS` | who may sign in to the operators' panel, at `<WEB_URL>/admin/` (emails, comma separated; `email=role`, the default is `owner`; the roles are under "The operators' panel"). Each needs an authenticator first (`panel-enrol`). Empty (the default): no panel, every `/v1/admin` and `/panel` address answers 404. See "The operators' panel" below |
| `OFFSITE_S3_ENDPOINT`, `OFFSITE_S3_REGION`, `OFFSITE_S3_BUCKET`, `OFFSITE_S3_ACCESS_KEY`, `OFFSITE_S3_SECRET_KEY`, `OFFSITE_S3_PATH_STYLE` | a store that speaks S3, for an encrypted copy of each cloud computer's newest nightly copy off its server. The endpoint, bucket and both keys together, or none (the default: no such copies). Only with `COMPUTE_PROVIDER=host`. What it does, what the store must offer, switching it on and bringing computers back: labib/hostd README, "Copies off the server" |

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

## Emails

Every email goes as HTML and as plain text, both made from one `MailDoc` by `adapters/messaging/template.ts`: the mark over a card,
a heading, short text, one button or a large code, a footer that says why it came. Colours come from `@labib/brand`. The mark is
`https://labib.bot/brand/email-mark.png` (`WEB_URL`), served by the website, so a picture changed there needs the website put
out first. Mail programs are not browsers: keep to tables and inline styles, no SVG, no web font, no script, nothing that
counts who opened or clicked.

- See them all: `docs/design/emails/index.html`. After changing one: `pnpm --filter @labib/server email-preview`.
- A new email: write its `MailDoc`, add it to `test/emailExamples.ts`; the preview and `test/emails.test.ts` take it from there.
- What a customer chose (a team's name, an address) goes in through `named` or `namedAddress` and nothing else: they keep it
  from being a link, a phone number, a new line, an end to the quotation marks, or one of SNDR's `{{placeholders}}`.

### About a plan and its money

`services/planNews.ts` decides when and to whom, `services/planMail.ts` has the words.

| Email | When | To |
|---|---|---|
| a renewal wasn't paid | once the card was refused, never while the result isn't known; after the first try of a period; its other tries (every 12 hours, for `GRACE_DAYS`) are quiet, and the kept computer's email goes when it stops | who pays |
| the pre-launch price ends | 7 days before the first renewal at the plan's own price | who pays |
| a plan was paid for | every checkout of a plan, also after it had ended; not a renewal, a plan change or an hour of voice. One that started without its webhook waits 10 minutes for the saved card, and says so if there is none | the buyer |
| the renewal was cancelled | when the person cancels it, also while a payment is owed: the card isn't tried again, and the date is the end of the grace days | who pays |
| a refund was made | after the payment service took it. When it ended the plan, it says so, until when the files are kept and how to come back; the ordinary "kept until" email isn't sent beside it to the same person (its later reminders are) | whose card it was |
| a card was taken off a team's plan | its payer was made a member, was suspended, left, was removed, deleted their account or took the card off, and their card was on the plan. Not to the admins when the renewal is cancelled or another card is there by then | each admin left who isn't suspended; the card's owner only when they were made a member or suspended |
| a free plan was given | from the admin console; not when the same plan and end are given again | its person |

"Who pays" for a team is whoever's card it is while they are on the team, else its first admin; with no card saved, an admin who
isn't suspended. All go to a confirmed email
only; a free plan's also to an account that has no password (one the console made for that address).

Billing only queues them (`mail.plan`), and an error there is a log line: no email can fail a payment, a renewal or a refund.
The job reads everything again before it writes, so what is no longer true isn't sent. Once each: the job's key, a row in
`pulses` once it went, and the same `Idempotency-Key` if a process dies in between. A service that doesn't answer is left alone
for 5 minutes, one that refuses for 6 hours, and after 7 days an email is let go.

## Alerts

When something breaks, the operators get an email (`ALERT_EMAILS`, through the same service as every other email: SNDR with `SNDR_API_KEY`, else CranL) and the
log gets a line starting with `ALERT`. The mail has ids only, never a customer's name or address: addresses, tokens and
what a customer's computer answered are cut from an error's words (`plain`). `services/alerts.ts` decides
what is told, `services/watch.ts` looks every minute, beside the job queue so a long backup doesn't hold it up.

| What | Told |
|---|---|
| a server (`compute_hosts`, active or draining) doesn't answer `GET /v1/info` | after 2 minutes away |
| a server has 90% of its computers taken; has under 4896 MB free (one Starter computer and hostd's own reserve); or lacks the computers' image | after 10 minutes |
| a server's disk has under 30 GB free (`host:<name>:disk`); over at 38 GB. A server whose hostd doesn't report `diskFreeMb` is left out | after 10 minutes |
| a server's disk has under 12 GB free (`host:<name>:disk-urgent`); over at 20 GB. When it is full no computer there can write | after 2 minutes |
| a server had no room for a computer's nightly copy, so it was skipped (`backups:no-room`, hostd's `503 backup_no_room`); all such computers in one alert. The copy is tried again every 3 hours that day, then with the next day's. Over when none was skipped for 7 hours | at once |
| a server installed an update that works only after a restart (`host:<name>:reboot`, hostd's `rebootRequired`). Told once, without reminders, and once when it is done. A server that doesn't say (Alpine, an older hostd) is left out | after 10 minutes |
| the relay's `/health` isn't 200 | after 2 minutes |
| a job failed for good (making, waking, resizing, stopping, deleting a computer, a nightly copy, the minute check…); a computer or resize that was paid for and not given, with its order | at once |
| moving a computer to another server failed (it went back to the old one), has been stuck for over 30 minutes after the switch, or left a copy that can't be deleted; not one that was cancelled | at once |
| renewals that end in an error (not a declined card: that is the customer's) | at once |
| a charge whose result nobody knows (`billing.open`), with its order | after a day |
| a customer paid on the payment page and what they paid for can't be started (`billing.paid`), with its order; not a page that nobody paid | after 15 minutes |
| a payment from someone who isn't on its team any more, or for a team that was deleted (`payment:team`), and one from an account that is being deleted (`payment:leaving`), once it was refunded by itself | at once |
| a payment that came and couldn't be used: the plan had ended or was paid by another order, an unknown order, a wrong amount, a page paid twice (`payment:unapplied`) | at once |
| EdfaPay's list can't be read (`billing.list`): payments whose webhook got lost aren't found, and plans with an unanswered charge don't renew. Tried again every 10 minutes | after an hour |
| money that has to go back and hasn't (`billing.refund`), with its order and the command to run | in the next round when the gateway refused; after an hour when nobody knows, or it can't be reached |
| the newest nightly copy of a running or sleeping computer is over 36 hours old (looked at hourly; a new computer has 48 hours) | within the hour |
| a running or sleeping computer's copy off its server is over 48 hours old, or it has none 48 hours after it was first looked at (`offsite:late`, only with a store set up); all of them in one alert, each with what stops it. Over by itself at the next look after the copy is made | after 90 minutes, looked at hourly |
| something deleted is still in the store after 2 days (`offsite:delete`); its key is gone already when its computer was deleted | within the hour |
| copies are left in a store that is no longer the one in the settings (`offsite:old-store`): that bucket is deleted by hand | at once, once a week at most |
| 10 answers with a 500 within 5 minutes, in one process | at once |
| the compute credit is low (hourly), or CranL's webhook says so | at once |
| an error nobody handles (`unhandledRejection`) | at once |
| any other log line with `ALERT:` at its beginning, or at the beginning of the error it ends with (so new code has only to log one; SNDR's month being used up is one) | at once |

**A charge nobody knows about** keeps its plan from being charged again until it is settled. Look the order up in EdfaPay's dashboard, then run
`pnpm --filter @labib/server settle <order id> paid <transaction id>` (the plan renews or changes, or you are told to refund it)
or `pnpm --filter @labib/server settle <order id> unpaid` (a renewal is tried again in the next round). It charges nothing itself. How it works: contract, section 4.

**A refund nobody knows about** is never sent again by itself, because it may have been made. Look the order up in EdfaPay's dashboard, then run
`pnpm --filter @labib/server refund <order id> done` when the money went back (also when you gave it back there yourself; it only writes it down), or
`pnpm --filter @labib/server refund <order id> again` when it did not.

**What a refund does to the plan.** `refund <order id> [halalas]` first prints it, then refunds, then says whether the plan ended.
- A **full** refund of the payment for the current period (the newest checkout or renewal) ends the plan as soon as the money is known to have
  gone back: from the gateway's answer, from its list, or from `refund <order id> done`. No more charges, its card and a waiting plan change
  are dropped, the computer stops, and the files are kept `KEEP_DAYS_AFTER_END` days. Buying again before then brings them back.
- A **part** of it changes nothing. Nor does a refund of an older period, an upgrade's charge, an hour of voice, or a payment
  returned because nothing could start for it (its account is being deleted, or the next paragraph).
- In the first 14 days of a first plan, an upgrade or a seat paid since goes back too: the command names each such order and the command to run.
- While a full refund is asked for and not known yet, the plan isn't charged.
- After a crash the next round (10 minutes) does what is left. A refund finished before this was written ends nothing afterwards.

**A team's payer who is made a member, or suspended**, has their card taken off in the same action and isn't charged for the team again, also if
they become an admin again. The team keeps its plan to the end of the paid period; from that day an admin has to pay with a card.

**A payment page still open when its person leaves the team, is removed from it, or the team is deleted**: if it is paid afterwards, nothing starts and all of it goes
back by itself, with the ordinary refund email. Paying never gives a place on a team: only whoever makes a new one by paying becomes its admin. Someone made a member or
suspended meanwhile has paid for the team's plan, stays what they are, and their card isn't kept. A page of EdfaPay's can't be closed from here.

**A team's plan that ended** is started again by any of its admins, on the team's page or in the app (Settings › Billing): the same plan and period through the ordinary checkout, for
its seats or everyone on it. The team, its computer and its files come back while they are kept.

**A computer left running after its plan ended or went on hold** (the server stopped between the two): the billing round finds it and stops it.

**Not flooding**: a problem is told once, then once a day while it goes on (a full server: once a week; one that waits for a restart: never), and once when it is
over (right for 10 minutes; for things that happen, like a failed job, not again for 24 hours). What else it happens to is
gathered and told together, an hour later at the earliest. The state is the `alerts` table, changed under a row lock, so a
restart repeats nothing and of several processes one sends. Raising an alert never throws: the work that raised it goes on.

**The month's emails** (SNDR's free plan: 3,000, one address each) are shared with the codes people sign up with, so alerts
have a share they can't pass: `MAILS_A_DAY` (15) emails in 24 hours go out by themselves, each address counted; what comes
after waits and goes together, one mail to each address every 4 hours. Nothing is left out. If something broke every hour all
month, that is about 630 emails with one address, 990 with three, 1,350 with five; an ordinary problem is two or three.

**A mail that doesn't go** is tried again after ten minutes, or after six hours when the service refuses it (the month is used
up). An address whose mail bounced is left out and the log says which (by its place in `ALERT_EMAILS`). One address that
fails holds up neither the others nor the next news. After three days a mail is let go.

**`ALERT_EMAILS` beside `ALERT_ACCOUNTS`**: the second names Labib accounts, whose own computers show the `credit_low` notice
in the app. A mail needs only an address, and the right one may have no account (a shared mailbox, another provider), so it
has a setting of its own and falls back to the accounts.

**Health**: `GET /health` says only that the process answers; the platform restarts by it, so it stays that cheap.
`GET /health/ready` says whether the backend can work: the database answered within 2 seconds, and a worker (this process's or
another's) was alive in the last 3 minutes. 200, or 503 with which of the two it is, and nothing else. It is kept for 5
seconds, so it may be asked often. Don't give it to the platform as the restart check: a restart doesn't cure a database.

**What the backend can't tell** is its own death, the death of its database (that is where the alerts are kept), or of the
email service. For that, set up a monitor outside CranL (any free uptime service):

1. `https://run.labib.bot/health/ready`, every 5 minutes or oftener, expecting status 200, told after 2 failures in a row.
2. `https://relay.labib.bot/health`, the same.
3. Told by email to an address that doesn't depend on Labib (not `@labib.bot`), and by the service's phone app if it has one.

**Try it** after setting `ALERT_EMAILS`: the log's first lines say `alerts are emailed to 1 address(es)`. Enrol a server with a
wrong address in the admin console ("save without live probe"), wait three minutes for the mail, then remove it: the mail
that says it is over comes about ten minutes later.

An unhandled rejection doesn't end this process, as it doesn't the relay's or hostd's: it is logged and told. An exception
nobody caught still does, and the platform starts it again.

## The copies off the servers

`services/offsite.ts`, `adapters/store/s3.ts`; how it works and the steps after a lost server: labib/hostd README, "Copies off the server". The command, run where
the server runs, with its environment. There is no address for it on purpose:

```sh
pnpm --filter @labib/server offsite status                                  # each computer's copy: how old, and what is wrong
pnpm --filter @labib/server offsite restore <computer id> <server> [now]    # bring one whose server is lost back on another
pnpm --filter @labib/server offsite restore server:<lost> <server> [now]    # everyone the lost server had
pnpm --filter @labib/server offsite new-key <computer id | all> [now]       # a new key and a new copy: after SERVER_SECRET was changed
```

Without `now`, `restore` and `new-key` only say what they would do.

The database: a table of its own (`offsite_copies`) and one column that may be empty (`computer_moves.fromCopy`), both made at start. The version before this one reads and
writes neither, so both can run during a deploy. Going back to it later is safe too, except while a computer is being brought back: let that end first. A computer that
the older version deletes meanwhile is found here by the hourly look, and its key and copy go then.

## Deleting an account

A person deletes their own account at `/account/delete` (linked on the account page, and what the app stores' listings can
point to), or through `/v1/account/deletion` in the apps. An operator does it for someone who wrote to support
(`POST /v1/admin/customers/:id/delete`, owner role, the customer's email typed, a reason and an authenticator code, in `panel_audit`).
`services/deletion.ts`, `services/leaving.ts`, `http/deletion.ts`.

1. **Asking** needs a proof made now (being signed in isn't one): a code to the account's email
   (`OTP_SENDER=email`, and only an email that was confirmed; the page sends the person to confirm it first), or Google; and the account's email, typed. The page says
   what goes, until when the plan is paid, and which teams go or lose their card. The only admin of a team other people are
   on is refused until there is another admin or the team is deleted. Someone with no way to prove it writes to support.
2. **At once** nothing is charged any more: the renewal stops, a payment that failed isn't tried again, a team's plan isn't
   charged to this person's card, nothing can be bought, and a payment page paid too late is refunded by itself
   (a stop halfway is taken up in the next round; one the gateway refuses or doesn't answer is told, `billing.refund`). An email
   says the day and where to call it off (asking and calling off in turn sends 4 emails a day at most).
3. **`DELETE_WAIT_DAYS` (14) days** everything works as before, and it can be called off: the plan then renews as it did.
   The privacy page promises 30 days, so 16 are left for a server that is down. A request made from an account whose email
   was never confirmed is void once the email's owner has taken the account over.
4. **Then the worker** (`accounts.deletions` hourly, `account.delete` per account) closes the account; ends its plan and
   forgets its card; removes sessions, grants, password and Google identity; takes it off its teams; writes the last email;
   blanks its email, name and number everywhere; removes voice use, sealed secrets, own computers and join requests; and
   last deletes the cloud computer with its volume and copies, the one a move left on another server too. Its copy off the server
   goes first: the key at once, so nobody can read it, then the copy; a store that is away is asked every hour until it is gone, and after 2 days the operators are told. A move under way
   is let end first (labib/hostd README, "Moving computers"). Each step can be done again, so a crash is taken up where it
   stopped. Two days late, the operators get an alert.

**Teams**: one nobody else is on goes with the account. If the person became the only admin while it waited, the member who
has been there longest becomes one, and the operators are told. A team its owner had already archived, and that no other
admin could restore, goes too.

**What stays**: `payments` (the law), with the account's id and no name, email or team name; `panel_audit`; the emptied
`accounts` row (`deleted+<id>@deleted.invalid`) and its `account_deletions` row, so those ids point at something. The email
is free at once: signing up with it is a new account. EdfaPay keeps its own records and card token (its API as used here has
no call to remove one; nothing here can charge it any more), and CranL's database backups hold the old rows until they roll
over. Paid time that is left isn't refunded by itself: `docs/legal/refunds.md` applies.

An account in `PANEL_OPERATORS` can't be deleted until it is taken out of there.

## How long rows are kept

Hourly (`rows.clean`, `services/cleanup.ts`), 500 at a time and 10,000 of a kind at most in a round. The constants and
`docs/legal/privacy.md` must say the same.

| Rows | Go |
|---|---|
| sessions | 7 days after they ran out or were signed out |
| one-time codes, sign-in grants | 1 day after they ran out |
| the operators' panel sessions | 30 days after they ended (the audit stays) |
| a server's enrol token | 7 days after it ran out |
| team join codes, requests to join, invites | 30 days after they ran out; an answered request 30 days after its answer |
| jobs | done: 3 days; failed for good: 30 days |
| webhook ids (`payment_events`) | 90 days |
| a cloud computer's access log | 365 days |
| an alert that is over; the watch's times; which emails about plans went out | 90 days |
| a browser's request to sign in through the app | 1 day |

Never by age: accounts, teams, subscriptions, payments, `panel_audit`, and anything open, queued or unsent. Nor a computer's
moves (`computer_moves`): they say where a copy is still kept and which tokens were given out, and go with their computer when its
account is deleted.

A computer's row in `offsite_copies` (its key and what the store holds of it) goes when the computer is deleted and the store has nothing of it left, also
60 days after its plan ended (`KEEP_DAYS_AFTER_END`). While the plan has ended its last copy stays, and no new one is made.

## The operators' panel (`<WEB_URL>/admin/`)

Labib's own panel for running the business: an overview (customers, paying customers, monthly income), customers and teams
(plan, status, members), payments as recorded here, the servers and moving computers between them, free computers, and an
audit log. Arabic at `https://labib.bot/admin/`, English at `https://labib.bot/en/admin/`. Its pages are the website's
(`labib/site/components/pages/AdminConsole.tsx`); everything they show and do comes from here, `/v1/admin/*`
(`src/panel/api.ts`, with the rules in `src/panel/service.ts`).

Until 2026-12-25 this server had pages of its own for it at `/panel`. Every address under `/panel` now leads a browser to the
website's panel, in the language asked for (`?lang=`), remembered, or the browser's (`src/panel/routes.ts`).

- **Who gets in**: three checks on every request, each made here against ids. An account session, that account's email in
  `PANEL_OPERATORS` (and confirmed), and a panel session opened with an authenticator code (TOTP). An account that isn't an
  operator's gets the same 404 as an address that doesn't exist. The panel session lasts 12 hours, 30 minutes idle.
- **Signing in** (`POST /v1/admin/login`): the operator's email and password, then the authenticator's code. A wrong password, an
  account that isn't an operator's and an unknown email get one answer. A forgotten password is set again with a code by email
  (`/v1/auth/otp/reset-password`), which is why the authenticator is never skipped: an operator who has none is refused
  (`notEnrolled`, 403) and told to run the command below first.
- **Enrol an authenticator**: `pnpm --filter @labib/server panel-enrol <email> [--replace]`, run where the server runs.
  This first one has no HTTP route; an owner then adds staff from the panel, who get theirs there. The secret is printed once and kept sealed under `SERVER_SECRET`, so
  rotating that secret means enrolling again. It ends every panel session that operator had.
- **What it changes**, besides servers, moves and free computers: suspending a customer or lifting it (owner role; the operator types the customer's email and a
  reason), and what is under "Operations" below. Unanswered charges stay on the `settle` command. Every sign-in, refused code and change is a row in `panel_audit`.
- **Roles** (`CAN` in `src/panel/service.ts`): `owner` does everything; `viewer` reads, with the money and the audit log;
  `support` reads customers and answers them; `finance` reads the money too; `tech` looks after the servers. `support` and
  `tech` get no amount from any route, only a plan's name, status and date.
  Whoever `PANEL_OPERATORS` names stays until it changes; an owner adds and removes others under Staff (never another owner), each with an authenticator of their own.
  A new role leaves them only the open records it can change.
- **Servers**: `tech` and the owner test one, stop it taking new computers, start it again and move what is on it, typing its
  name each time. Only the owner adds, enrols or removes one, with a fresh authenticator code; removing also needs a reason,
  and the last server that takes new computers stays. A server is reached over `https://` alone (`http` to this computer
  outside production) and takes new computers only if it answers: one saved without an answer waits until it is activated.
  Every server that comes, goes or stops is in `panel_audit` and raises an alert.
- **Customers**: lists of who pays, is late, is leaving and so on, searched by email, name, order number, computer or team.
  Labib's own people (the operators' addresses) are marked, and are in none of the overview's customer and income figures.
- **Operations** (`src/ops`; one table of records, `src/ops/kinds.ts` says what each kind holds and who may see it): complaints
  and reports from the app, disputes with the bank, privacy requests, incidents, suppliers and renewals, server costs,
  invoices, leads, business contracts, offers, policies and notices to customers. `src/ops/acts.ts` holds what an owner does for
  one customer: a refund (the same rules as the `refund` command), free days, another email, another admin for a team. Each
  asks for a reason, the customer's email typed out and a fresh authenticator code, and is a row in `panel_audit`.
  `src/ops/reports.ts`: profit, customers lost, and who costs more than they pay. The routes are in the contract, section 2.9.
- **Free computers** (Customers; owner role): the owner gives anyone a personal plan for
  nothing, on the server they pick (`POST /v1/admin/free`, `PanelService.giveFree`). No order, payment or card, and no
  renewal charge: `subscriptions.free` marks it, and it counts in no income figure. An email with no account gets one, with
  the sign-in page's link for the owner to pass on: its person gets in with a code to that email. With an end date it ends by itself; without, its months
  roll on until the owner ends it (`POST /v1/admin/customers/:id/free/end`); either way the files are kept
  `KEEP_DAYS_AFTER_END` days. `computers.wantHost` keeps the picked server: the computer is made there or fails, never on
  another. A computer already made stays on its server (it is moved under Servers), and someone who pays needs a confirmation,
  since their card is forgotten. Tests: `test/freePlans.test.ts`.
- **The free model** (owner role): which of OpenCode's free models people's agents start on, first and second, from the
  list OpenCode offers now (`src/services/freeModels.ts`). Every Labib reads it at `GET /v1/free-models`. Tests: `test/freeModels.test.ts`.
- **Deleting a customer's account** they asked support for (owner role): "Deleting an account" above. From the customer's
  page, with a reason, their email typed and a fresh authenticator code; called off from the same page while it waits. An
  account that runs the panel is never deleted from it.
- **What it never shows**: chats and agent memory are not in this database; tokens, card tokens, computer keys and
  addresses are in no answer (`panel/service.ts` names every field it returns; `test/panel.test.ts` checks it).

## Where it runs (CranL, test deploy since 2026-11-26)

| What | CranL (project **Labib**, region Riyadh) | Address |
|---|---|---|
| API and worker | app `labib-api`, Dockerfile path `Dockerfile.server`, port 8080 | `https://run.labib.bot` (CNAME `labib-api-mr8ehr.cranl.net`) |
| Relay | app `labib-relay`, Dockerfile path `Dockerfile.relay`, port 8080 | `wss://relay.labib.bot` (CNAME `labib-relay-qit2np.cranl.net`) |
| Database | `labib-db`, PostgreSQL 17 | internal host only, `DATABASE_URL` of `labib-api` |
| Website | app `labib-site`, Dockerfile path `Dockerfile.site` | `https://labib.bot` |
| Cloud computers, `oci1` | **Oracle**, Riyadh (not CranL): `labib-hostd`, computers up to Pro | API `https://oci1.labib.bot`; computers `https://<id>.oci1.c.labib.bot` |
| Cloud computers, `host1` | **Hostinger** `76.13.5.113` (not CranL): `labib-hostd` + `docker-socket-proxy` (compose project `labib-hostd`), image `labib-computer:latest` (with voxl), at most 1 computer of 1 CPU / 2500 MB | API `https://host1.labib.bot`; computers `https://<id>.c.labib.bot` (A records `host1`, `*.c`) |

DNS for `labib.bot` is at Namecheap (BasicDNS): two CNAME records, `run` and `relay`. CranL issues the certificates.
The three apps build from the branch `live` of this repository, which moves up to `main` when the owner says "publish" (root `AGENTS.md`, Rules). CranL builds with the Dockerfile's own folder as the context, which is why their Dockerfiles are at the root.
The secrets (`SERVER_SECRET`, `CONNECT_TICKET_SECRET_HEX`, `RELAY_TOKEN`; the relay's `CONNECT_TICKET_PUBLIC_KEY_HEX` and `BACKEND_TOKEN`) live only in each app's environment on CranL.

**This is a test deploy**: `NODE_ENV=development`, `PAYMENT_PROVIDER=fake`, `OTP_SENDER=email` (sign-in codes go out through SNDR), `TRUST_PROXY=1`,
`COMPUTE_PROVIDER=host` with `COMPUTE_HOSTS` (each host's token is its `HOSTD_TOKEN` in `/srv/labib/hostd.env`) and `TEST_CHECKOUT_EMAILS` (the owner's
accounts only): their checkout opens the test page (Pay (test)), which creates a real computer. Everyone else's checkout goes nowhere.
On host1: `/srv/labib/hostd-deploy` (compose), nginx sites `/etc/nginx/http.d/20-labib-computers.conf` and `21-labib-hostd.conf`, certificates in
`/etc/nginx/labib/certs` (acme.sh, renewed by the host's daily cron), `labib-nginx-sync` (OpenRC), backups in `/srv/labib/backups`; see labib/hostd/README.md. Production needs the EdfaPay keys and `NODE_ENV=production` (docs/EDFAPAY-READY.md).

## How it works, briefly

- **Sign-in**: the app opens `/sign-in?challenge&state&redirect`; the page offers Google (when its keys are set), then an email and its code; the grant goes back through the deep link; the app redeems it at `/v1/auth/token` with its PKCE verifier.
- **Whose email it is**: a sign-up with a password proves nothing about its email (`accounts.emailVerified` is false). Whatever is meant for an address (invites, join requests, the operator list, a free plan given by email) asks for `emailVerified` before it trusts `account.email`; so must anything new. It is proved by Google or a code (`services/auth.ts`, contract 2.1; `test/verifiedEmail.test.ts`).
- **Emails people cause** are limited per address, per sender and per client address (`auth.ts`, `teams.ts`, `http/app.ts`; the invite limits are in memory, per process), and logs never hold an address.
- **Billing engine**: EdfaPay has hosted checkout, webhooks and a saved-card token, but no subscriptions, so `services/billing.ts` is the engine: periods, trial, renewal by charging the card token, a 3-day grace then on hold, upgrades with proration, scheduled downgrades, cancel at the period's end, `KEEP_DAYS_AFTER_END` (60) days kept after the plan ends, refunds.
- **Computers**: a paid plan queues `computer.create`; the worker creates the computer, publishes its port, and bootstraps the computer through its control API. Idle computers are paused; a request wakes them; an ended plan stops the computer and deletes it 60 days later.
- **Worker**: `jobs` table, claimed with `FOR UPDATE SKIP LOCKED`; retries with backoff; periodic work is queued once per time slot, so several processes can run it. Run the API and worker together (default) or `RUN_WORKER=0` on API-only instances plus a separate worker process.
- **Security**: per-address and per-account rate limits (in memory, per process: put an edge limit in front for more), one-time codes and grants stored hashed, session tokens stored as SHA-256, webhooks verified over the raw body, CSP with nonces on every page, secrets only from the environment. Computers authenticate with HMAC-derived tokens that are never stored.

## What is real, what is not

Real: every route of the contract except the ones below; the EdfaPay and CranL adapters (written from their public docs, **never run against the live services**: see the assumptions in the headers of `edfapay.ts` and `cranl.ts` and section 8 of the contract); the Postgres repository (tested against Postgres 17).

Not done: SMS; CranL's own email service run live (written from its public API document; the live one is SNDR); VAT invoices come from EdfaPay (the owner's decision), but its API returns no invoice or receipt link to show on the account page yet (`adapters/payment/edfapay.ts`, "VAT invoices"); EdfaPay's older hash-signed API (this is the v2 JSON one); refunds from the operators' panel (they are the `refund` command).
Transactions: each repository call is atomic, a flow across several is not (a webhook that fails halfway forgets its delivery so the gateway's retry redoes it; the steps are written to be repeatable).
