# Labib: main list before the production test

Started 2026-12-23. Sub-agents do the work, several steps at the same time where they don't depend on each other
(the owner's word, 2026-12-23). Merging goes one by one, each checked first. Merging to `main` updates the live
backend, so every merge needs the owner's yes.

**Now (2026-12-24): 2, 3 and 4 are joined, checked and ready to go live together (local branch `release/email-and-website`, `4dbf6a41`), waiting for the owner's yes. Built, not merged: 7 and 14 (`feat/alerts-and-account-deletion`), 9 (`feat/move-computer`). Design for 5 and 6 approved ("yes all"): sign-in pages first. Done: 1. Merge order: 2, 3 and 4, then 7 and 14, then 9.**

States: `To do` · `Doing` · `Waiting for owner` · `Done`

## The steps

| # | Step | State | Needs from the owner | Done when |
|---|---|---|---|---|
| | **Foundation** | | | |
| 1 | Automatic tests on GitHub (Actions is off and has never run) | **Done 2026-12-24** (PR #12 merged; backend, relay and web app updated and answering) | Nothing | AppuBot's old workflows are off, Labib's tests run on every pull request and pass |
| 2 | Website on `labib.bot`, with its wrong facts corrected (part A below) | Waiting for owner (built, not merged) | Yes to merge (the domain works); is the Gemini key on a paid plan | The site and its privacy page open on `labib.bot`, and every row of part A is right |
| 3 | Connect email: codes, team invites, alerts | Waiting for owner (built, not merged) | Yes to merge (the SNDR key is saved) | A real code and a real invite arrive |
| 4 | Google sign-in, and close the team-invite hole (password sign-up never checks the email) | Waiting for owner (built, not merged) | Own account is verified; a Google sign-in key; decide: Google only, or Google and an email code; yes to merge | Nobody can accept an invite sent to an address they don't own |
| 5 | Redesign the website (part B below) | Waiting for owner (design ready) | Approval of the design; which first screen; the font (Thmanyah needs a written yes); "Recommended" or "Most popular" | The owner approves it in Arabic and English |
| 6 | Redesign the sign-in and connecting pages | Waiting for owner (design ready) | Approval of the design; Google and an email code, or Google only | They match the website and the app |
| | **Servers** | | | |
| 7 | Alerts when something breaks, and a health check that tests the database | Waiting for owner (built, not merged) | The email address alerts go to (not `@labib.bot`); the CranL email key of step 3; a free outside uptime monitor; yes to merge | A stopped service sends a message |
| 8 | Full trial of the Oracle server, and backups kept off the server | To do | - | One computer is made, used, slept, woken, backed up and restored. The database is restored once too |
| 9 | Move a computer to another server. **By 2027-01-13** (Oracle credit ends 2027-01-20) | Waiting for owner (built, not merged) | Yes to merge; then update both servers and move one of our own computers as the trial. The target is `host1` until OVH is bought | A computer moves with nothing lost |
| 10 | "One home" trial: phone, Telegram, closed laptop, lost internet, plan ending | To do | Try it with me | Nothing is lost or sent twice |
| | **Payments** | | | |
| 11 | Connect EdfaPay | To do | API key and webhook secret (private box, never chat); saved-card payments on | A real payment, renewal and refund work |
| 12 | Production mode (it refuses to start without step 11) | To do | - | The live backend runs in production mode |
| 13 | Web app for paid users | To do | A second test account | Paid, unpaid and ended plans each show the right page |
| | **Apps and stores** | | | |
| 14 | Account deletion, and clean-up of old sessions, codes and access logs | Waiting for owner (built, not merged) | Yes to: 14 days to change their mind, the access log kept 12 months; yes to merge | It does what the privacy page promises |
| 15 | Phone look and feel changes | To do | Screenshots or comments | The owner approves them |
| 16 | Phone notifications, and a test on a real iPhone | To do | Firebase project; an iPhone | A message reaches both phones |
| 17 | Publish the Chrome extension (0.3.0 is on `feat/chrome-extension`) | To do | Chrome developer account; word that it is finished | It installs from the store and signs in |
| 18 | Publish on Google Play | To do | Google developer account | It installs from the store |
| 19 | Publish on the App Store | To do | Apple developer account | It installs from the store |
| 20 | New signed Windows version (the public one is from 2026-12-17) | To do | A signing certificate | It installs and updates by itself |
| | **Opening** | | | |
| 21 | Legal review and the production server (OVH) | To do | Registration number, VAT number, address, a lawyer | Ready for real customers |

No outside tester before step 10 is done. If a step waits on the owner, the next one that doesn't depend on it may go first.

## Website: what it says, and what is true

Checked 2026-12-23 against the code, the live plans and the latest release. The site's code is in `labib/site`.

### A. Wrong now (step 2)

| Where | It says | True |
|---|---|---|
| Home, top | "44 SAR first month" | The live offer is 44 SAR for the first **3 months**, then 89 |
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

- **Trial:** the live backend offers 3 days of Starter for 1 SAR to first-time subscribers (`TRIAL_DAYS` is set). The terms and refund pages say there is no free trial, and the new pages don't mention it. Keep it and write it down, or turn it off.

## Smaller items

- `oci1` has no computers on it (checked 2026-12-23), so nothing has to be saved from it yet. Once testers are on it, start moving them by 2027-01-06: the old copies stay 7 days, which ends by 2027-01-13. It is x86 (`VM.Standard.E5.Flex`, 8 threads, 31 GB) like `host1`; `labib/hostd/README.md` and `docs/DEV-PLAN.md` say ARM64 and need correcting.
- When merging 9 after 7 and 14: keep both sides in the four files, add `computer.move` to `JOB_NAMES`, send its stuck-move warnings to the alerts, and make account deletion wait for a move (`services/deletion.ts`). After the first real move, never put an older backend back.
- Privacy page, section 9: say that an account is deleted from the account page, 14 days after asking, and that the access log is kept 12 months. Together with the merge of 14.
- A "Delete my account" button in the phone app, opening `/account/delete`: before steps 18 and 19, both stores ask for it.
- Billing faults found while building 14, not fixed: an admin who pays for a team and only leaves it is still charged; a plan with a failed payment whose renewal was cancelled is still tried again. Fix before step 11 takes real money.
- Nothing watches a server's free disk space.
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
