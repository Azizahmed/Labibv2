# The home: how it works

The technical side of `docs/HOME-PLAN.md`, parts 2 to 5. Read that first: it has what the customer sees and what the owner decided. The sync it builds on is in `docs/SYNC-PLAN.md`.

## One fact

**The home** is the one place an account's Labib works. The backend keeps it (`CloudHome` in `packages/protocol/src/cloud.ts`), and it is told with the account (`CloudAccount.home`) and with every answer about the lease (`CloudRunner.home`).

| Home | Who runs turns, routines, workflows, chat channels |
|---|---|
| absent | It never moved. Everything is as before: the lease decides (`services/runner.ts`), or each runs its own before the first merge |
| `cloud`, plan works | The cloud computer alone. No computer ever gets the lease |
| `cloud`, plan ended or on hold | Nobody, until a computer has moved it back. The cloud computer opens only to be copied from |
| `computer` (`copy`: which) | That computer alone, on or off. The cloud computer runs nothing scheduled, also when the plan works again, until the move up is done |

Moves happen only by `POST /v1/home`, asked by a computer that holds everything. There is never a moment with two homes, and none with no home except between a plan's end and the move back.

A backend that can't be asked changes nothing: a computer keeps the last word it heard (`sync/home.json`) and goes by it, offline and at launch too.

Accounts without sync (`SYNC_ACCOUNTS`) never have a home and work exactly as today. That must stay true everywhere.

## On a person's computer

`ctx.s.home` (`sync/home.ts`). `home.away` is true while the home is elsewhere. The one gate is `SystemService.cloudWorking()`: chats, groups, routines, workflows, handoffs and channels already obey it for a paused cloud computer, and it now says no here too. "Only in the cloud" (`settings.cloudOnly`) stays for accounts without a home, and has no effect and isn't shown once there is one.

What it holds while away is a copy to read, taken once a day.

### The daily copy

While the home is the cloud and the plan works: one round a day (`cloudLink.ts`), as Labib opens if the last is over 24 hours old, else when 24 hours have passed. It wakes the cloud computer if it sleeps. No other rounds: no "soon", no awake rounds. The round is the ordinary one.

### The move up (home absent or `computer` with this copy; the plan works)

1. The first merge, if these copies never met: **both sets stay** (below).
2. Rounds until nothing is left to send or fetch on either side. This computer goes on working.
3. When nobody works here: `away` is latched, one more round, and the two digests are compared.
4. Equal, and no file waited for on either side: `POST /v1/home {to:'cloud'}`. The answer makes it so. Not equal, or something failed: unlatched, and tried again later (waiting longer each time).
5. The answer didn't come: it stays latched until the backend says where the home is. It may have been moved.

An account that is one Labib already (the owner's) goes through 2 to 5 as it is.

### The move back (home `cloud`; the plan ended or is on hold)

1. `cloudAccount.exportStart()` opens the cloud computer; wait for `copy.state` `ready`; pair again if refused.
2. Rounds until nothing is left. The cloud computer runs nothing, so it doesn't change.
3. The digests are compared. Equal and no file waited for: `POST /v1/home {to:'computer'}`, and this computer works.
4. No cloud computer any more (deleted after 60 days, or never one): the last copy is what there is, and it becomes the home.

It begins by itself as Labib runs. With the home on **another** computer (or two computers, the other one took it first), nothing moves: this one stays away and `move.step` is `ask`; `sync.home {here:true}` is the person's yes, sent as `instead: true`.

Too little space: `room`, with the bytes needed. Nothing is deleted anywhere by a move.

### Both sets stay

For copies that never met (`firstMerge.ts`): the computer's agents and the cloud's are all kept, on both. Same name: the computer's is renamed "Name (from your computer)" / «الاسم (من جهازك)». Labib's own manager is one per account: the cloud's stays, and the computer's chats with its own manager are kept, as chats of the one that stays. A cloud computer that holds only what Labib makes by itself just takes the computer's. Another account's data never mixes: that case stays as it is (replaced, after a backup).

### The digest

`sync.digest`: for each synced collection, how many records and a hash of them (keys and fields sorted, so equal data gives equal text whatever the order it came in), without what is this computer's alone. Two copies with the same operations give the same digest.

## On the backend

`RunnerRow` gets nullable `home`, `homeSince`, `homeCopy`, `homeName`. `POST /v1/home`:

- `cloud`: refused (`conflict`) unless the plan works, the cloud computer syncs (`cloudSeenAt`), and the home is absent or this copy's (or `instead`). The lease goes to the cloud as when a computer releases it, with `coveredTo`.
- `computer`: refused (`conflict`) while the plan works and the home is the cloud. Otherwise this copy's, if the home is the cloud, absent, or already this copy's; another copy's needs `instead`.
- The same request again gives the same answer.

The lease then follows the home (table above), in `RunnerService.computer`, `.cloud`, `.sweep` and `computerRuns`. With the home `cloud`, a computer's `take` changes nothing. With the cloud computer gone (none, or deleted) and the home `cloud`, it stays `cloud` until a computer asks to be the home.

A plan that ends (or goes on hold) while the last heartbeat said an agent works: the stop waits for it to finish, 30 minutes at most.

## The window

`status.home` and `status.move` in `sync.status` say it all.

- Home in the cloud and the plan works: the window opens on the cloud computer and has no choice about it. The person's own computer isn't in the computer menu (teams' are).
- The cloud can't be reached: the last daily copy can be opened, to read only, with its date and why nothing can be sent.
- A move shows as one quiet line with how far it is. It never blocks the window.
- After the move back the window is on the computer again.

## The person's phones

With the home in the cloud, a phone paired with the person's computer connects itself to the cloud computer: it asks the computer (`cloudAccount.pairPhone`), which gives it an id of its own there (`ph_…`, kept in `cloud-phones.json`). Only the person's own full-access phone, never a team member's or a limited one.

- **Removed in one place is removed in both.** Removed on the computer: the computer tells the backend, again and again until it is taken. Removed on the cloud computer by the person: it keeps the id (`removedPhones`), never lets it pair again, and the computer reads the list with each round (`sync.phonesRemoved`), at once when the window removed it (`cloudAccount.phonesChanged`). A device the backend removed to make room for another isn't one the person removed, and connects again.
- **The account stays in the window.** A phone hears only whether the plan stopped and until when the copy is kept; `cloudAccount.*` events go to no paired device.

## What an agent knows after a move

The agent program's own session file doesn't move. When a turn starts in a chat whose session isn't here, or that holds messages from another copy since the last turn here, the turn begins with a briefing: a short summary of the older messages and the latest ones in full. The chat shows one small line at the place it moved.

## The web

`run.labib.bot/app` is the desktop window in a browser. It has no Labib of its own: it shows the one in the cloud.

What a signed-in person sees (`webRules.ts`):

- The plan works and the home isn't a computer: the window, on the cloud computer, opened and paired by itself.
- No plan: the plans, and "Labib also works free on your computer" with the download.
- The plan works and the home is a computer: that is said, with the computer's name. The empty cloud Labib is never shown.
- The plan ended or a payment didn't go through: until when everything is kept, how it comes back, and the plans. Paying again wakes a held computer.
- Paid and not ready yet, suspended, or failed: said, with a way to try again or write to support.
- Signed out: the website's own sign-in page, then back to `/app` (`?app=` kept). A payment also comes back to `/app`.

A cloud computer keeps a few paired devices. A browser that another device replaced pairs again by itself once; if it is replaced again, the window says it was disconnected and offers "Connect again". It never retries in a loop.

The page shares its origin with the account pages and the operators' panel, so:

- It has its own strict policy (`labib/server/src/http/webApp.ts`): scripts from this origin only, no `eval`, no frames but `blob:`, and it can't be framed.
- **Agent-made pages don't run there**: a page in a chat, a dashboard's own card and a connector's own interface are not framed; the window says so in their place.
- A file that a browser would open as a document (HTML, XML) is handed over as text. A link in a chat goes to another site or nowhere.
- The session cookie is `__Host-`, so a cloud computer’s page (the same domain) can’t plant one.
- Signing out empties the browser: chats, pairings and drafts. Only the language, the news seen and the browser’s device id stay.

In a narrow window (a phone’s browser) the list of agents starts closed and closes again when one is opened.

## Rules for the code

- Tests first for the rules above. Cut each move at every step (network, quit, restart) and show one home at most, nothing lost, nothing run twice.
- Words the customer reads exist in English and Arabic, in the files where their neighbours are.
- Changes to upstream files carry a `LABIB` comment, as the ones around them do.
