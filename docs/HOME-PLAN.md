# One home at a time

**Status: agreed with the owner 2026-12-22. Part 1 is live since 2026-12-22 (backend, the owner's cloud computer and Windows app).** It changes the direction of `docs/SYNC-PLAN.md` (issue #6, item 3).

## The idea

A customer's Labib lives in one place, and the customer never has to think about where.

- **Free:** it lives on their computer.
- **Subscribed:** it lives in the cloud. Every chat, routine and Telegram reply runs there, and their computer, their phone and the web are windows onto it.
- **Plan ended:** it lives on their computer again, with everything that happened in the cloud.

It moves twice: once when they subscribe, once when the plan ends. There is no setting for it.

## What the owner decided

| Question | Decision |
|---|---|
| Where a subscriber's agents run | Always in the cloud. No "run on my computer" choice |
| Where a free customer's agents run | Always on their computer |
| How long the cloud's data is kept after a plan ends | **60 days** (today: 1 day) |
| While subscribed | The cloud sends a **backup copy to the computer once a day**. It only goes down, and nothing runs from it |
| Where a subscriber uses Labib | The computer app, the phone app and the web: the same Labib in all three |
| Someone with agents in both places who subscribes | **Both sets are kept** (for new subscribers; replaces the 2026-12-21 rule) |
| Keys | The computer makes the key. Secrets travel sealed, and the backend can't read them |

The daily copy is a safety net: if the cloud can't be reached on the day a plan ends, the computer has yesterday's Labib. The move back then brings the rest.

## What is wrong today

1. The cloud computer is deleted, with its backups, **one day** after a plan ends (`KEEP_DAYS_AFTER_END`). A failed payment gets 3 days first (`GRACE_DAYS`).
2. During that day the customer **can't reach their data**: once a plan is on hold or ended, the backend refuses to wake the computer, for "Download my agents" too (`computers.ts`, `usable`). The terms and the refund page tell them to download before the plan ends.
3. With sync on, a reply under way stops when the computer closes, and an agent that comes back to the computer doesn't know what was said in the cloud.

Number 3 goes away while subscribed, because nothing changes place. It still has to be handled at the two moves.

## The three moments

### Subscribing: the move up

1. The new cloud computer starts. The computer goes on running everything meanwhile.
2. Agents, chats, memory, files, routines and sealed secrets go up. The app shows how far it is.
3. When no agent is working, and the cloud confirms it has everything, the cloud becomes the home. The app opens on it.
4. The customer signs in to their AI accounts (Claude, ChatGPT and so on) on the cloud. These sign-ins can't move. The app asks once, right then, for the ones they use.

If it is cut short, the computer is still the home and it goes on later. There is never a moment with no home.

### While subscribed

- The computer runs nothing. It shows the cloud, and takes the backup copy once a day while Labib is open (at the next opening if a day was missed).
- **Without internet:** chats and files can be read from the last daily copy, with its date and a line saying why nothing can be sent.
- **A failed payment:** the cloud goes on for the 3 days, and the app says what to do and by when.

### The plan ends: the move back

1. **Before:** the app and an email say the date, what will change (agents work only while the computer is on), and that nothing is lost.
2. **At the end:** the task under way may finish, for up to 30 minutes. Then the cloud stops working for them.
3. **The last copy:** when Labib is next open on a computer, the backend wakes the cloud computer for the copy only. No agent, routine or channel runs there.
4. **Checked:** the computer compares what it holds with what the cloud holds. Only when they match does it become the home. Routines and Telegram start there.
5. **After:** the cloud's data stays, stopped, for 60 days, then it is deleted. The customer can also delete it at once.

## Every case

| Case | What happens |
|---|---|
| The computer is off when the plan ends | The data waits 60 days. The move back happens when Labib opens |
| It isn't opened for weeks | Emails at the end, and at 30, 7 and 1 days before deletion |
| Phone or web only, no computer | They download their agents and files for 60 days, or install Labib on a computer and it takes everything |
| The computer was lost | They sign in on a new one within the 60 days, and it takes everything from the cloud |
| Two computers | Both hold the copy. At the end, the first one opened offers to be the home |
| They pay again within 60 days | The same cloud computer starts again and takes what the computer did since |
| They pay again later | As the first time: a new cloud computer takes everything |
| The computer has too little space | The app says how much is needed. The cloud's data stays until there is room |
| An agent used a program or folder in the cloud | Files come back. Programs installed in the cloud don't, and the agent is told |
| WhatsApp linked to a phone, local model servers | They belong to one computer. The app lists what must be linked again |
| Teams | Not part of this. A team's computer is the team's, and there is no one computer to go back to |

## Settled questions (2026-12-22)

The owner said yes to every suggestion below.

| # | Part | Question | Decision |
|---|---|---|---|
| 1 | 1 | What sends the emails | CranL's email service, to the address the customer registered with. The owner connects it |
| 2 | 1 | How customers hear of the new terms | After the legal check: a short notice in the app and one email |
| 3 | 2 | What the daily backup holds | Everything: agents, chats, memory, files. Secrets stay sealed |
| 4 | 2 | How many stay on the computer | The latest one. The cloud keeps its seven nightly copies |
| 5 | 2 | Folders on the customer's computer | Cloud agents may use the folders the customer allowed, while that computer is on |
| 6 | 3 | When the move up starts | By itself after payment; they go on working meanwhile |
| 7 | 3 | Files that don't fit the plan | Said before paying, with a bigger plan suggested. Nothing is dropped silently |
| 8 | 3 | Two agents of the same name | Both kept, one marked "from your computer" |
| 9 | 3 | Subscribing from the phone or the web | The cloud starts at once; the computer's agents join when Labib next opens there |
| 10 | 4 | Automatic, or asked | Automatic, the next time Labib opens on their computer |
| 11 | 4 | Two computers | Asked once: "Make this computer Labib's home?" |
| 12 | 4 | Teams | No move. An admin downloads everything within the 60 days |
| 13 | 5 | How much an agent rereads after a move | A short summary of the older messages and the latest ones in full |
| 14 | 5 | Whether the customer sees it | One small line in the chat: "Labib moved to the cloud" |
| 15 | 6 | The web address | `run.labib.bot/app` |
| 16 | 6 | A free customer on the web | The plans, and a link to the computer app |
| 17 | 7 | Whose plan is ended in the trial | A separate test account's |
| 18 | 7 | Who gets it after the owner | New customers after one good week, then everyone |
| 19 | 7 | Real payments | After the trial and the legal check |
| 20 | 2-4 | Released one by one | Together: nobody is moved up before there is a way back |

## The build

| # | What | Done when |
|---|---|---|
| 1 | **Nobody loses data.** 60 days for personal plans. The data can be fetched and downloaded in that time, and "Delete now" is there. New emails, app texts, terms, refund page and privacy page | A test customer whose plan ended gets everything back on day 59, and it is gone on day 61 |
| 2 | **The cloud is the home.** While a plan is good, the lease is always the cloud's, the window opens there, and the computer starts no agent. The backup comes down once a day. "Only in the cloud" leaves Settings | Closing the computer in the middle of a reply changes nothing: the same session finishes it |
| 3 | **The move up** | It is cut at every step (network, quit, restart), and one place is always the home, with nothing lost or run twice |
| 4 | **The move back**, with the check before the computer takes over | The same, and both copies are identical, collection by collection |
| 5 | **The agent knows after a move.** Its first message in each chat brings what was said elsewhere | An agent asked "what did I just tell you?" after a move answers right |
| 6 | **The web version is published.** The window's code is there (`apps/desktop/src/renderer/src/web`, `build:web`), but the backend neither serves it nor takes its sign-in yet | A subscriber signs in on the web and sees the same agents and chats as on the phone and the computer; with no plan, the web says so and offers one |
| 7 | **Tried for real** on the owner's account: a phone, the web, Telegram, a plan that ends, and one that starts again | The owner says so |

Part 1 is worth releasing by itself. Until parts 2 to 6 are done, `SYNC_ACCOUNTS` stays as it is: the owner's account only.

### Kept from the sync work

The operation log, the exchange, files by content, sealed secrets, the lease, and the first merge with its backup. Edits on both sides at once become rare, but the merge rules stay for the moves and for paying again.

### Changed

- **The lease** (`labib/server/src/services/runner.ts`): the plan decides who holds it, not which computer is on.
- **Copying after a plan ends** needs its own permission: today `usable` refuses everything once the plan is on hold or ended.
- **The words**: `CLOUD_KEEP_DAYS` and `CLOUD_ENDED_KEEP_DAYS` in chat-core, and one day in `docs/legal/terms.md`, `refunds.md` and `privacy.md`, in both languages. Keeping personal data for longer should be checked by whoever reviews the legal pages.
- **Storage**: a stopped computer keeps its disk for 60 days. The owner's own computer is about 250 MB, 73 MB as a backup; one customer isn't enough to plan from, so the total has to be watched.

## What the owner has to arrange

- **An email service** for the reminders (and password resets, which wait for one too). Until there is one, the app shows the date and no email is sent.
- **The legal pages**: someone to check the new wording.
