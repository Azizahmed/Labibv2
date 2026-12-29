# Labib: main list before the production test

Started 2026-12-23. Sub-agents do the work, several steps at the same time where they don't depend on each other
(the owner's word, 2026-12-23). Merging goes one by one, each checked first. Merging to `main` updates the live
backend, so every merge needs the owner's yes.

**Now (night of 2026-12-25): everything that can be built without the owner is built and live, up to PR #44. Labib for Windows 2026.1225.3 and the Android app 0.2.2 are published. The next thing is the owner's own test: `docs/OWNER-TEST.md`. Waiting for the owner: OVH (9, 21), EdfaPay's key (11), a lawyer (21). On hold: the store accounts of 17, 18 and 19, until the owner's company exists. `host1` stays as it is.**

States: `To do` · `Doing` · `Waiting for owner` · `Done`

## The steps

| # | Step | State | Needs from the owner | Done when |
|---|---|---|---|---|
| | **Foundation** | | | |
| 1 | Automatic tests on GitHub (Actions is off and has never run) | **Done 2026-12-24** (PR #12 merged; backend, relay and web app updated and answering) | Nothing | AppuBot's old workflows are off, Labib's tests run on every pull request and pass |
| 2 | Website on `labib.bot`, with its wrong facts corrected (part A below) | **Live 2026-12-24** (PR #13) | Is the Gemini key on a paid plan | The site and its privacy page open on `labib.bot`, and every row of part A is right |
| 3 | Connect email: codes, team invites, alerts | **Live 2026-12-24** (PR #13; `OTP_SENDER=email`, a real code sent). Alerts come with 7 | The code arrived in the inbox (owner, 2026-12-24). Try one team invite | A real code and a real invite arrive |
| 4 | Google sign-in, and close the team-invite hole (password sign-up never checks the email) | Invite hole closed, live 2026-12-24 (PR #13). Google sign-in: the Google project is set up and open to everyone (2026-12-25); key saved and button live 2026-12-25; Google accepts the request | The owner signs in once with Google; then the first, unused Google secret is deleted. Decided 2026-12-24: Google and an email code, no customer passwords | Nobody can accept an invite sent to an address they don't own |
| 5 | Redesign the website (part B below) | **Live 2026-12-25** (PR #23) | Nothing | The owner approves it in Arabic and English |
| 6 | Redesign the sign-in and connecting pages | **Live 2026-12-25** (PR #19) | Nothing | They match the website and the app |
| | **Servers** | | | |
| 7 | Alerts when something breaks, and a health check that tests the database | **Live 2026-12-24** (PR #14) | A free outside uptime monitor, writing to an address that isn't `@labib.bot` | A stopped service sends a message |
| 8 | Full trial of the Oracle server, and backups kept off the server | Server trial passed 2026-12-25, nothing lost (PR #28, `labib/hostd/TRIAL-2026-12.md`). Server updated and checked again the same day (PR #30, then #43). Encrypted copies off the server are built and live but off (PR #42): they need a store. Left: the owner's own trial with the real apps, the store. The database restore passed 2026-12-25: the backup of 00:35 UTC into a copy in 22 s, the same 37 tables, 338 columns, 78 indexes and 48 constraints | - | One computer is made, used, slept, woken, backed up and restored. The database is restored once too |
| 9 | Move a computer to another server. **By 2027-01-13** (Oracle credit ends 2027-01-20) | Backend live 2026-12-24 (PR #15), no real move yet | Update both servers and move one of our own computers as the trial. The target is `host1` until OVH is bought | A computer moves with nothing lost |
| 10 | "One home" trial: phone, Telegram, closed laptop, lost internet, plan ending | To do | Try it with me | Nothing is lost or sent twice |
| | **Payments** | | | |
| 11 | Connect EdfaPay | To do | API key and webhook secret (private box, never chat); saved-card payments on | A real payment, renewal and refund work |
| 12 | Production mode (it refuses to start without step 11) | To do | - | The live backend runs in production mode |
| 13 | Web app for paid users | To do | A second test account | Paid, unpaid and ended plans each show the right page |
| | **Apps and stores** | | | |
| 14 | Account deletion, and clean-up of old sessions, codes and access logs | **Live 2026-12-24** (PR #14); in the desktop app's and the phone's settings since 2026-12-25 | Nothing | It does what the privacy page promises |
| 15 | Phone look and feel changes | **Published 2026-12-25** (Android 0.2.1) | Look at it on the phone (0.2.2 is the newest) | The owner approves them |
| 16 | Phone notifications, and a test on a real iPhone | **On since 2026-12-25** (Android 0.2.1) | See one arrive on the phone; an iPhone and the Apple account later | A message reaches both phones |
| 17 | Publish the Chrome extension (0.3.0 is on `feat/chrome-extension`) | On hold: the company | Chrome developer account; word that it is finished | It installs from the store and signs in |
| 18 | Publish on Google Play | On hold: the company | Google developer account | It installs from the store |
| 19 | Publish on the App Store | On hold: the company | Apple developer account | It installs from the store |
| 20 | New signed Windows version | 2026.1225.3 published 2026-12-25, not signed yet | A signing certificate | It installs and updates by itself |
| | **Opening** | | | |
| 21 | Legal review and the production server (OVH) | To do | Registration number, VAT number, address, a lawyer | Ready for real customers |

No outside tester before step 10 is done. If a step waits on the owner, the next one that doesn't depend on it may go first.

## Website: what it says, and what is true

Checked 2026-12-23 against the code, the live plans and the latest release. The site's code is in `labib/site`.

### A. Wrong now (step 2)

| Where | It says | True |
|---|---|---|
| Home, top | "44 SAR first month" | The offer is 44 SAR for the **first month only**, then 89 (the owner, 2026-12-29) |
| Home, top | "A private Saudi cloud computer" | Only the Oracle test server is known to be in Riyadh. `docs/legal` says Hostinger may be outside the Kingdom. OVH was planned for Frankfurt |
| Download, questions | Linux today, Windows soon | Windows and Android are in the latest release. The Linux link gives "not found" |
| Questions, "Which AI" | Only your own account | Also free models that need no account |
| Privacy | Voice goes to Google only if you add your own key | Labib's own voice minutes use Google Gemini through our server |
| Privacy | Hostinger hosts the cloud computers | Oracle does too |
| Terms, privacy | - | Registration number, VAT number and address are empty |
| Site address | `labib.azoz.cloud` | It sends people to the backend. The site opens only on its CranL address |

### B. Missing or old (step 5)

| What | Today |
|---|---|
| Where you use Labib | Windows, Android, the web app and the Chrome extension. iPhone is written but not tested on a real one. The site knows only Linux and Android |
| What you get when you subscribe | Your whole Labib moves to the cloud and works all day. You open it from the computer, the phone and the web. A copy comes down to your computer once a day |
| When a plan ends | Labib goes back to your computer. The cloud keeps your data for 60 days |
| Never mentioned | Tasks, Notes, Workflows, Pages, agents that learn from your corrections, the Chrome extension, the web app |
| Look | The design is from 2026-12-12 |
| Text | Rewrite in both languages with the humanizer skill and a marketing skill (none installed yet) |

"One home" is on for the owner's account only. The site may promise it after step 10.

### C. Right today, keep it right

- **Personal, monthly:** Starter 89, Pro 199, Max 299, Ultra 409 SAR. Agents at once: 2, 5, 11, 25. Voice hours: 2, 5, 10, 20. Storage: 12, 20, 40, 80 GB.
- **Teams, monthly:** Team 199 (up to 5 people), Business 299 (15), Scale 409 (30), and 75 SAR for each member after the first.
- A year costs 10 months. VAT is included. Full refund within 14 days of the first payment.
- 14 ready teams and 24 ready agents. There are also 51 skills, which the site doesn't say.
- 15 free voice minutes for every account.

### D. Not proved yet: check before saying it again

- "1,500+ apps": counted on 2026-12-23, the app lists 1,949. Right.
- "Sending, paying and deleting wait for your approval": check it for every permission choice, including Full access.

### E. Decided by the owner (2026-12-23)

- **Plans:** the ones in the Labib app now are right (part C). The website follows them.
- **Where data is:** account data is in Saudi Arabia, at CranL. The cloud computers run globally. A computer hosted in Saudi Arabia is available on demand for business plans, at a different price.
- So the website doesn't call every cloud computer "Saudi" (part A). It offers Saudi hosting to businesses on request. The price isn't set yet.

### F. The owner decides

- **Trial: turned off 2026-12-25, the owner's yes (`TRIAL_DAYS=0`).** Before that, the live backend offered 3 days of Starter for 1 SAR to first-time subscribers (`TRIAL_DAYS` is set). The terms and refund pages say there is no free trial, and the new pages don't mention it. Keep it and write it down, or turn it off.

## Smaller items

- `oci1` has no computers on it (checked 2026-12-23), so nothing has to be saved from it yet. Once testers are on it, start moving them by 2027-01-06: the old copies stay 7 days, which ends by 2027-01-13. It is x86 (`VM.Standard.E5.Flex`, 8 threads, 31 GB) like `host1`; `labib/hostd/README.md` and `docs/DEV-PLAN.md` say ARM64 and need correcting.
- When merging 9 after 7 and 14: keep both sides in the four files, add `computer.move` to `JOB_NAMES`, send its stuck-move warnings to the alerts, and make account deletion wait for a move (`services/deletion.ts`). After the first real move, never put an older backend back.
- Privacy page, section 9: say that an account is deleted from the account page, 14 days after asking, and that the access log is kept 12 months. Together with the merge of 14.
- A "Delete my account" button in the phone app, opening `/account/delete`: before steps 18 and 19, both stores ask for it.
- Billing faults found while building 14, not fixed: an admin who pays for a team and only leaves it is still charged; a plan with a failed payment whose renewal was cancelled is still tried again. Fix before step 11 takes real money.
- A server's free disk space is watched since 2026-12-25 (PR #29): an email under 30 GB and an urgent one under 12 GB. Not seen yet with a real alert. `host1`'s disk size is unknown: check that 30 GB fits it.
- Four high-severity package warnings: three in the phone app, one in the desktop app, none in the backend.
- Six tests of the server-host service failed on Windows because of line endings: fixed in PR #12.
- **Fixed live 2026-12-24 (PR #12):** a stranger could stop the backend by opening a refused WebSocket and breaking it off (nothing caught the error). The desktop app had the same fault, from a device on the same network. Fixed and tested in PR #12 (2026-12-24). The published Windows app needs a new version to get it.
- Hostinger's backups and isolation settings weren't checked: there was no login to it.
- **Admin sign-in (2026-12-24):** the website admin page skips the 6-digit code for an admin with no authenticator, so a password alone was enough. The owner now has one. For any new admin: run `panel-enrol` before adding them to `PANEL_OPERATORS`, or change the page to refuse them.
- **Domain live (2026-12-24):** `labib.bot` and `www.labib.bot` open the website over https (Namecheap ALIAS `@` and CNAME `www`; the certificate is from CranL). All Zoho and email records kept. Next: step 2 (`fix/website-facts`), then Google sign-in.
- **Two admin panels (owner, 2026-12-24: "why is this not aligned with the Labib design?"):** the old one at `run.labib.bot/panel` (dark blue) and the new one on the website (`/admin`, `/en/admin`). Proposed: keep only the new one, add "Email verified" to its customer page, and send the old address there. Waiting for the owner's yes.
- **Email set up (2026-12-24):** SNDR (behind CranL's Emails page), workspace `labib`, domain `labib.bot` verified. A send-only key `labib-api live` is saved on `labib-api` as `SNDR_API_KEY`; test emails were delivered. It starts working for customers when steps 3 and 4 are merged. After that merge: set `OTP_SENDER=email` (now `dev`, which writes sign-in codes to the server's log). Free plan: 3,000 emails a month, one key, no sending to several people at once.
- **`support@labib.bot` receives email** (owner checked in Zoho). An early test on 2026-12-22 bounced before Zoho was ready, so SNDR blocked the address; the block was removed and a new test sent on 2026-12-24.
- **Email verification, built and checked (2026-12-24, same branch as 3 and 4):** status and code entry in the desktop and web app and on the website account page; "Email verified" in the new admin panel; a code sent by itself after sign-up; sending through SNDR. The phone app has no account screen, so it only says where to verify. After the merge: `OTP_SENDER=email`, one real code, and a new desktop release.
- **For the lawyer:** SNDR runs in Saudi Arabia, the EU and the US (its privacy page, read 2026-12-24). The privacy page now says so in sections 7 and 8.
- **New admin panel:** the customers table calls its first column "Operator email"; it should be "Customer email".
- **GitHub checks on `main` (2026-12-24, after PR #12), not caused by PR #13:** (1) `homeEveryCase.e2e.test.ts`, "the backend out of reach for days": the move to the cloud was still waiting after the backend came back. It passed in PR #13's first run, so it fails now and then; find out if it is the test or a real fault in the move. (2) "Labib platforms" fails on Mac (Swift: a missing `.restoring` case) and on Windows (`labib-vmd`). It runs only on `main`.
- **Store accounts (rules read 2026-12-24):** Apple 99 USD a year; as a company it needs a D-U-N-S number (free) and shows the company as seller, as a person it shows the legal name. Google Play 25 USD once; a new personal account must first run a closed test with 12 testers for 14 days in a row, a company account needs the D-U-N-S number instead (up to 30 days). Chrome: small one-time fee, 2-step verification, and its email can never be changed, so use an address made for publishing. Decided 2026-12-24: the publishing address is `dev@labib.bot` (added on Zoho, arrives in the same mailbox as `support@labib.bot`). Apple and Google Play go under a different company of the owner, not Code92; its details come later. If that company is the seller, the company named on the privacy, terms and refund pages must be checked against it. **On hold (owner, 2026-12-24): the company is still being registered, so no store account is made until then.** On the Chrome page choose "trader"; its legal name, address and phone are shown publicly, so wait for the company's.
- **Email design (owner, 2026-12-24):** every email from Labib gets one template in the look of the new website. **Built 2026-12-24** on `feat/email-templates` (`e6aee276`), not merged: waiting for the owner to approve the look (`docs/design/emails/index.html` there). Not seen yet in a real Gmail, Apple Mail, Outlook or Zoho. The picture of the mark comes from the website, so the website must be updated first or together. Emails that are missing: a renewal that fails (first), the offer ending (44 to 89), first payment, renewal cancelled, refund made, free plan given.
- **`support@labib.bot` is the main address for everything for now (owner, 2026-12-24).** To split up later, when there are customers. Alerts there don't arrive if the domain or its email breaks, so the outside uptime monitor should write somewhere else too.
- **PR #14 (steps 7 and 14) opened 2026-12-24**, waiting for GitHub's tests and the owner's yes. With the merge: `ALERT_EMAILS=support@labib.bot` and `RELAY_HEALTH_URL=https://relay.labib.bot/health` on `labib-api`; an outside uptime check on `https://run.labib.bot/health/ready` and the relay.
- **Database backups are stored outside Saudi Arabia (found 2026-12-24):** CranL's backup location for `labib-db` is "other", while the site and the privacy page say account data is in Riyadh. CranL can store them in Saudi Arabia; the old copies are deleted after the first new one. **Done 2026-12-24** with the owner's yes; the first backup there succeeded.
- Backups against the 30-day promise: daily ones are kept 7 (14 + 7 days is within 30), but copies made by hand are kept by number (10), not by age. Delete old ones by hand before real customers.
- The desktop app's Account page still says only support can delete an account. Point it to `/account/delete` in the next desktop version.
- **Step 9 joined with 7 and 14 (2026-12-24):** `feat/move-computer` at `9288229e`, all tests pass (backend 538, host service 70, website 53, protocol 240). Not tried on real servers. The checklist for the first real move is `labib/hostd/FIRST-MOVE.md` on that branch. **Open: where the computers of `oci1` go.** `host1` was set up for one small computer and may refuse a Starter; OVH isn't bought. Decide by 2027-01-06.
- **The two faults in the checks on `main` (PR #17, merged 2026-12-24):** the move to the cloud never got stuck, the test was impatient. The Mac helper (Labib's local computer on a Mac) could not be built at all; it builds now, and the Mac and Windows checks pass.
- **After PR #19** (the terms and the privacy page are corrected in it; the texts went through the humanizer in both languages): A phone number typed by somebody who only claimed an address should go when its real owner takes the account over. The Google button on the website's account page needs a small new flow once the keys exist. Phone app and extension: the new look, six-box code and `locale` in their next versions. Close `/v1/auth/password/*` after that. The live website and web app change from Thmanyah to IBM Plex Sans Arabic (`feat/web-font-plex`). Emails being built (`feat/missing-emails`): payment failed, offer ending, first payment, renewal cancelled, refund, free plan given.
- **Two tests that failed at random on GitHub (2026-12-24):** pressing Undo within 0.6 seconds (`outward.test.ts`), and two messages in one millisecond (`learning/test/host.test.ts`). The app is right in both; the tests are fixed in PR #20 and #21.
- **Before EdfaPay takes real money (step 11), found 2026-12-24 while building the plan emails:** (1) **a possible double charge, read in the code:** when a renewal charge gets no answer in time it is written down as declined, a later "approved" from the payment service is ignored, and the card is charged again 12 hours later. An unanswered charge has to stay open and be asked about first. (2) A team can't pay with another card: its page has no button, so the email sends them to support. (3) `SIGNUPS_OPEN=false` also stops existing customers from paying again. (4) A refund doesn't end the plan.
- **For the lawyer, or to correct:** `refunds.md` section 6 says files are kept "until the payment goes through", but they are deleted 60 days after the computer stops. `terms.md` promises 30 days' notice of a price change; the email about the end of the offer goes 7 days before (the full price is also in the first email).
- **The backend's tests on GitHub run without a real Postgres**, so the database tests are skipped there. Run by hand 2026-12-25 on Postgres 18: all pass, with the six new emails. Added 2026-12-25 (PR #31): PostgreSQL 17 on every run, and a run without a database fails.
- **Nine test emails** were sent to the owner on 2026-12-25 through the live setup, one of each kind.
- **PR #24 (billing, 2026-12-25):** an unanswered charge stays open, EdfaPay is asked about it, nothing is charged meanwhile, and after a day the owner is alerted (`settle <order> paid|unpaid`). Still to ask EdfaPay before step 11: what `transactionId` and which API version the recurring charge needs, whether recurring charges send a webhook with our order id, and whether orders can be looked up by `orderId`. Not fixed: (1) a first payment whose webhook is lost is never looked up, so the customer has paid and nothing starts; (2) a payer who is demoted or suspended in a team is still charged and can't cancel; (3) a team's renewals are listed under its first admin, whoever's card paid; (4) most other "conflict" refusals have no Arabic.
- **PR #25 (Windows 2026.1225.1, 2026-12-25):** not tested: running the installer and updating a real 2026.1217.1. Old voice recordings are deleted at the first start after the update (kept 24 hours, the owner's choice of 2026-12-21). The release must carry the APK, or the website's Android link breaks. `pnpm audit` shows 32 high-severity warnings in 7 packages; none found that can be reached in the Windows app.
- **The trial text (seen 2026-12-25 in the app):** while `TRIAL_DAYS` is on, the app says "Try free for 3 days, then from 89", but the trial costs 1 SAR and the offer after it is 44. With the trial off, the app shows "See plans" by itself; no new version is needed.
- **PR #27 (a first payment whose webhook is lost, 2026-12-25):** the order is looked up in EdfaPay's list 10 min, 40 min, 4 h, 1 day and 3 days after its page was opened, and sooner when the customer comes back with success. It depends on one thing only a real payment can show: that a hosted-page payment is listed under our order id with the webhook's transaction id. Closes (1) of PR #24 and lets a team's admins pay with another card. Still open before real payments: `SIGNUPS_OPEN=false` stops existing customers from paying again; `giveBack` marks an order paid before it refunds, so a stop between the two loses the refund silently; a list that can't be read for long is only in the log; a card declined on a plan change points to "Manage billing", which can't change a card while the plan is active; a page declined once and then paid says "Nothing was charged" until the look (30 s) finds the payment. Ask EdfaPay: our renewals call `/api/v1`, their SDK `/api/v2/payment-gateway/recurring`.
- **PR #28 (Oracle server trial, 2026-12-25):** five faults mended in code, none on the server until it is updated: a computer could reach the host's ssh, nginx logs never rotated, sleep cut Labib off without warning, a backup could hold a 156 MB installer, a deleted computer's certificate key stayed. Not mended: no alert for free disk and a backup doesn't check the room left (10 testers with 1 GB each fit, with 2 GB not); making a computer doesn't check the host's memory, and a shortage makes the watchdog stop everyone; no limit on disk speed; nobody is told when a security update needs a reboot; no `pip` or `venv` in the computer. Off-server copies: CranL storage recommended (newest copy only, encrypted), if CranL confirms it is kept in Saudi Arabia (its docs don't say it for plain buckets; asked support@cranl.com from support@labib.bot on 2026-12-25). The account is on Enterprise (checked 2026-12-25), listed with 50 GB of storage, so the newest copies of 10 testers fit. Server-down alert still untried.
- **PR #32 (a backup checks for free space, 2026-12-25):** it measures the files first and leaves 10 GB free (`BACKUP_RESERVE_MB`); without room it writes nothing, tries again every 3 hours that day, and the owner gets `backups:no-room`. Recover then keeps the files as they are; the app's confirmation text doesn't say so yet (next app version). `oci1` runs it since 2026-12-25 (the old image is `labib-hostd:before-backup-check`); `host1` still needs it.
- **Database restore trial (2026-12-25):** the copy `labib-db-restored-1225-1008` is deleted (for good on 2027-01-01). CranL keeps the backups in Jeddah.
- **`host1` is short of memory (alert open since 2026-12-24 17:00 UTC):** 4,713 MB free at the start, and it needs 4,896 to take one more Starter. So it can't be the target of a Starter's move as it is: decide where the computers of `oci1` go by 2027-01-06.
- **PR #33 (payment leftovers, 2026-12-25):** closed sign-ups stop only new customers; a refund survives a stop and is never sent twice by itself (`billing.refund`, commands `refund <order> done|again`); `billing.list` when EdfaPay's list can't be read for an hour; "Take my card off" for a team's payer; renewals are listed under whose card paid; Arabic for the billing refusals. **Decided by the owner (2026-12-25):** a full refund ends the plan at once, files kept 60 days; the card of a demoted or suspended payer comes off by itself and the admins are told; an existing customer may start a new team while sign-ups are closed. Being built on `feat/refund-policy`. The website's build broke after #33 (a test read a package its image doesn't have); fixed in PR #34, and GitHub now builds the site's image on every pull request. `terms.md` says the team's owner pays, but any admin's card can.
- **Decided by the owner (2026-12-25):** OVH is the server for the computers of `oci1` (to buy by 2027-01-06; `labib/hostd/README.md` has the machine, SYS-GAME-2). EdfaPay's key comes later: only prepare. The phone app: no cloud badge on avatars, no Labib mark beside the name, the golden star on leaders (being built on `feat/apps-finish`).
- **Phone notifications:** the relay had no `/push` (found 2026-12-25; being built on `feat/phone-push`). Firebase goes into the existing Google project "Labib" (the account has reached its project limit); its terms wait for the owner's yes. iPhone waits for the Apple account.
- **`host1` stays as it is (owner, 2026-12-25):** his own computer isn't moved to `oci1`. So `host1` isn't updated either: it has no free-space check before backups, and the first real move is still to come. The same machine serves `bb.azoz.cloud` and `b.azoz.cloud`. Its login: ask the owner first.
- **Firebase:** added to the Google project "Labib" (`labib-518807`) on 2026-12-25 with the owner's yes, pay-as-you-go plan, Google Analytics off. Android app `sa.labib.app` registered; `google-services.json` is in `labib/mobile/` of the main folder (never committed). Left: the relay's key (a service account that may only send messages), after `feat/phone-push` is live, and a new Android version.
- **PR #35 (servers, 2026-12-25):** making a computer checks the server's memory first and tries the next server; one email when a server's update needs a restart; the desktop app says when the computer restarted for lack of memory (next desktop version). `oci1` needs `setup-host.sh` without `LABIB_SKIP_BUILD` afterwards.
- **Phone notifications, the sending side (#36): live 2026-12-25, switched off** (the relay's `/health` says `push: false`) until the key is added.
- **Live 2026-12-25:** #35 servers (memory check before making a computer, one email when a server waits for a restart), #37 apps (delete account, sign-in look, golden star, "باقة"; the phone, extension and desktop parts reach people with their next versions), #38 refunds and a team payer's card. `oci1` updated to #35 the same day.
- **Waiting for the owner: the privacy page.** It says the relay can't read traffic; a notification's title and up to 240 characters of text can be read by the relay and Google. The Firebase key (`FIREBASE_SERVICE_ACCOUNT` on `labib-relay`) isn't added until the owner says yes to the correction in both languages.
- **#39 billing gaps (live 2026-12-25):** paying never gives a removed person their place back (the money returns by itself); a team's admins can start an ended plan again (web page and app); an ended plan's computer always stops; admins hear when a payer leaves; one email after a refund; Google on the account page. Checked in the live records: the new 10-minute stop has nothing to stop today.
- **Published 2026-12-25 (PR #40): Windows 2026.1225.2 and Android 0.2.0**, on `labib-releases`; the public files match the checked ones. Not tried: the installer on a clean computer, the update from 2026.1225.1, the APK on a real phone.
- **Labib's own Android key (owner's yes, 2026-12-25; PR #41):** in `C:\Users\Aziz\labib-keys`, outside the repository, with its password; a backup elsewhere is the owner's to make. Every APK before 0.2.1 had the public key of Expo's template. From 0.2.1 on, an older app is removed once and paired again.
- **Privacy page and notifications (owner's yes, 2026-12-25; PR #41):** the page says what a notification passes through the relay and Google. The Google account `labib-relay-push` may only send notifications; its key is on `labib-relay` (`FIREBASE_SERVICE_ACCOUNT`) since the evening of 2026-12-25, and `/health` says `push: true`. Not seen on a real phone yet.
- **Refunds (owner, 2026-12-25):** in the first 14 days of a first plan, upgrades and added seats are refunded too. The `refund` command names them (PR #41). For the lawyer: refunds.md 2 should say so.
- **Google sign-in worked for the owner (2026-12-25).** The first, unused client secret (10:40:31) is deleted, with the owner's yes. `abdulaziz@code92.dev` may pay with test money (`TEST_CHECKOUT_EMAILS`).
- **For the lawyer, from #38:** refunds.md 1, 2, 3, 7 and terms.md 5, 7, privacy.md (Google can also be connected from the account page) (a full refund ends the plan; any admin's card can pay for a team). Proposed sentences in both languages are in the sub-agent's report. Owner to decide: is an upgrade or added seat paid within the 14 days refunded too?
- **EdfaPay, made ready (2026-12-25):** what to ask EdfaPay, what the owner gives, the order of the switch and the one real test are in `docs/EDFAPAY-READY.md`. The live server runs on test payments; the owner's own Pro plan was paid that way and needs a free plan before the switch.
- **"App not installed" on the owner's phone (Honor, 2026-12-25), solved:** the old app was removed, but the phone's App Twin still held a record of it, and Android refuses an app with another key while one is left. Removed over USB (`adb uninstall sa.labib.app`), and 0.2.1 installed and opened. Only people who had an app older than 0.2.1 can meet this: uninstall for all users, also in twin apps, a second space or a work profile.
- **Copies off the server (step 8), CranL's reply of 2026-12-25:** "many regions, including Saudi Arabia, via the dashboard or MCP" and 50 GB included. Checked the same day: the new-bucket form and the MCP tool offer only automatic, North America, Europe, Asia-Pacific and Oceania, no Saudi choice. CranL's Neon service has file storage that stays in Saudi Arabia, but its region says "not available" today. So the store isn't chosen: ask CranL again. The code is being built for any S3 store (`feat/offsite-backups`), encrypted before it leaves.
- **PR #42 (encrypted copies off the servers, live 2026-12-25, switched off):** each nightly backup can go to any S3 store, encrypted before it leaves (AES-256-GCM, a key for each computer from `SERVER_SECRET`), and a lost server's computers can be brought back on another. It does nothing until `OFFSITE_S3_*` is set on `labib-api`. To switch it on: choose the store (waits for CranL's second reply), try it with a test bucket, set the values, bring one computer back as a rehearsal, bucket versioning off and a 7-day rule for unfinished uploads. The owner keeps `SERVER_SECRET` in a password manager: without it the copies can't be opened. The terms and privacy page need a line about the store (lawyer).
- **PR #43 (small leftovers, live 2026-12-25):** a message waits when the cloud computer is full, repair notes in Arabic, Labib's own pages open in the app's language, package updates (32 high warnings before, 26 after; the rest are in build tools or wait for the packages above them). Not tried: the waiting message with a real Telegram bot, and on a phone.
- **Published 2026-12-25 (PR #44): Windows 2026.1225.3 and Android 0.2.2**; the public files match the checked ones. The dead Docs button in Settings › API is gone. Not tried: running the installer, the update from 2026.1225.2, the APK on a phone.
- **`oci1` updated from PR #44's code (2026-12-25):** the computer check passed. To go back: images `labib-hostd:before-places` and `labib-computer:before-places`, code in `/root/before-places-2026-12-25`.
- **`jadawel-backups` was public, private since 2026-12-25 (owner's yes):** Jadawel's nightly database copies could be opened by anyone with the address. Old addresses answer 403 now. No record of downloads was found. To check on 2026-12-26: the 23:00 UTC copy arrived.
