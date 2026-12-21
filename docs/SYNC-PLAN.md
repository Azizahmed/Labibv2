# One Labib: syncing the local computer and the cloud

Plan for issue #6, item 3 (owner feedback 2026-12-21). Approved by the owner 2026-12-21; being built phase by phase (see Progress). This replaces the "two separate computers" model in `docs/PLAN.md` §2.

## What the owner decided

| Question | Decision |
|---|---|
| What syncs | **Everything**: agents, setup, chats, memory, skills, files, pages, tasks, routines, groups, settings |
| Who runs things | **Local runs, the cloud mirrors.** While the user's computer is on, it runs every chat, routine, Telegram reply and scheduled task, and the cloud keeps an up-to-date copy. When the computer goes off, the cloud takes over right away |
| Changes made while the computer was off | Come back to the local copy when it starts |
| Secrets (agents' keys, the Vault, Telegram and app tokens) | **Synced end-to-end encrypted**, entered once. The backend never sees them in the clear |
| The same thing changed on both sides | **The latest change wins**, item by item. Chats and memory are merged, so nothing is lost |
| The first merge, when a user already has agents in both places | **The cloud's set is kept and the computer's is deleted** (2026-12-21). Before deleting, Labib writes the computer's agents to one backup file, so a mistake can be undone. A cloud with no agents yet takes the computer's instead |
| Several of the user's own computers on at once | **The last one to take the lease runs**; the others follow like the cloud (2026-12-21) |

## How it works today

- Each computer (Mac, PC, cloud) has its own store (`apps/desktop/src/main/core/store.ts`: one JSON file per collection, a file per thread with archived chunks) and its own agent folders. Nothing is merged.
- The app reaches a cloud computer over an end-to-end encrypted channel (`packages/protocol/src/connect.ts`: X25519 Noise-NK handshake, AES-256-GCM frames through a relay that can't read them).
- What already moves between them, one way and by hand: Settings › Transfer (`packages/protocol/src/transfer.ts`, `services/botBundle.ts`) copies agents with their memory and skills from the Mac to the cloud. Secrets never travel.
- The window keeps a read-only copy of a cloud computer for showing it while it wakes (`services/cloudCache.ts`).
- "Only in the cloud" (`packages/chat-core/src/cloudOnly.ts`) stops the local computer from running agents and turns the app into a screen for the cloud.
- The cloud computer reports to the backend with heartbeats (`labib/server`, `POST /v1/computer/heartbeat`), which also wake it for its next routine.

## The design

### 1. One account, two copies, one runner

Each account has one Labib. Its own cloud computer holds one copy. Each of the user's own computers that has signed in holds another copy. At any moment exactly one copy is **the runner**: the only one that starts agent turns, runs routines and goals, answers Telegram and the other channels, and sends notifications. The other copies apply what the runner does and accept the user's edits.

**The runner lease** lives on the backend (a new `runner` row per account: holder, lease expiry, epoch):

- The local computer takes the lease when Labib starts and can reach the backend, and renews it every 20 s with its heartbeat. Its epoch goes up by one each time it takes the lease.
- When the lease lapses (about 60 s with no renewal: the computer slept, shut down or went offline), the backend hands it to the cloud computer, waking it if needed (`/v1/relay/wake` exists).
- Every job checks the lease before it starts and carries its epoch. A copy that has lost the lease finishes nothing new: a turn already running when the lease moves completes, but its outward actions (messages, Telegram, notifications) are dropped if the epoch is stale. So nothing runs twice.
- Only one of the user's own computers can be the runner: the one that took the lease last.

### 2. What a change looks like

Every change to synced data becomes an **operation** with a hybrid logical clock (HLC) stamp, so "latest" is well defined across machines whose clocks differ:

- **Records** (an agent, a routine, a task, a group, a setting, a page's metadata, a library folder): the latest change wins **per field**, by HLC. Deleting leaves a tombstone, so a deleted record doesn't come back from the other copy.
- **Chats**: messages are merged by id, never replaced. Edits to a message (its parts while streaming, reactions) are latest-wins per message.
- **Memory** (`MEMORY.md`): merged by entry (the `remember` / `update_memory` / `forget` tools already work entry by entry), latest change wins per entry. An edit of the whole file in the editor counts as one change to every entry it touched.
- **Agent folders** (skills, inbox, outbox, the user's files) and **files** (attachments, pages, voice): content-addressed by SHA-256. A file is stored once and fetched when a copy needs it, in the background, newest first. A file changed on both sides keeps the latest, and the other is kept beside it as `name (other copy).ext`, so no work is lost.
- **Secrets** (Vault, agents' keys, channel tokens, app connections): sealed with a key only the user's devices hold. It is made on the first computer, and other devices get it at pairing, inside the existing end-to-end handshake. The backend and the relay carry only sealed bytes.

### 3. Moving the operations

- Each copy keeps an **append-only operation log** beside its store, and a **version vector** (the last operation it has from each copy).
- Over the existing end-to-end channel, the two copies swap what the other lacks: on connect, each sends its vector and gets the missing operations. While connected, operations stream as they happen.
- When the computer starts after time off, it pulls first (the cloud's changes come back to it), then takes the lease and starts running.
- Logs are compacted into a snapshot once both copies have seen an operation.
- If the computer can't reach the cloud, it keeps working and keeps the lease as long as it can reach the backend. Its operations queue and go out when the channel returns.

### 4. What stays on one machine

Some things belong to a machine and don't sync: computer use and its permissions, folders the user lent an agent on this disk (`fileAccess`, work folders), the agent programs' own sign-ins (Claude Code, Codex: each machine signs in for itself), device pairings, voice models downloaded, and window state. An agent working in a local folder keeps that folder, and the cloud copy shows the folder as "on <computer name>".

## Phases

| # | What | Done when |
|---|---|---|
| 1 | **Operations in the store.** HLC, operation log and tombstones in `store.ts` for every collection, threads and messages, memory entries and agent folders, behind a switch that is off | Every write makes an operation; replaying the log rebuilds the same store (tests) |
| 2 | **Sync over the channel.** Version vectors, swapping missing operations, streaming, content-addressed files fetched in the background, compaction | Two cores in a test converge after edits on both sides, after time apart and after a crash mid-sync |
| 3 | **The runner lease.** Backend `runner` row, renew with the heartbeat, hand-over to the cloud, epochs on every job and outward action | Pulling the network from the computer moves routines and Telegram to the cloud within about a minute, and back when it returns, with nothing sent twice |
| 4 | **Secrets.** Account key at pairing, sealed Vault, keys and tokens in the operations | A key entered on the computer works on the cloud without being entered again; the backend's database holds only sealed bytes |
| 5 | **First merge and the app.** The first time sync is turned on, the cloud's data replaces the computer's (backup first; an empty cloud takes the computer's instead); one Labib in the app with a line saying where it runs now; "Only in the cloud" and Transfer reworked | An existing user with agents in both places ends with one Labib |
| 6 | **Rollout.** `docs/PLAN.md` §2 rewritten, switch on for new accounts, then for existing ones after their first merge | |

## Still to decide

- **Team computers.** A team's shared cloud computer is the team's, not one person's. This plan covers each person's own Labib; teams keep working as they do now.

## Progress

| Phase | State |
|---|---|
| 1 | **Done** (`apps/desktop/src/main/core/sync/`, on with `LABIB_SYNC=1`). Every write to the settings, agents, routines and their runs, groups, files, Library folders and threads becomes operations in `<dataDir>/sync/ops.jsonl`; so do every thread's messages (merged by id), each agent's memory (line by line) and the files of its folder (by SHA-256, looked at again after each turn). Fields that are one machine's stay out (an agent's folder path, computer use, a thread's session, pairing…). Tests: replaying the log rebuilds the same data; a restart adds nothing; a change made while sync was off is found, and only it. Left for later phases: a reply is logged once it settles, not while it is written; channels, messengers, apps and providers wait for sealed secrets (Phase 4); files over 256 MB are listed by size and time only, and the log is read whole at start until it is compacted (Phase 2) |
| 2 | **Done** (on with `LABIB_SYNC=1` on both computers). The computer drives: it opens its own end-to-end connection to the paired cloud computer, sends what the cloud lacks and takes what it lacks (pages of up to 500 operations, by version vectors, so a dropped round just starts again), then the agent files either side still waits for (in 512 KB pieces, checked by SHA-256), and closes the connection so the cloud computer can sleep. Timing (`sync/cloudLink.ts`, `DEFAULT_TIMING`): while the cloud computer is awake, every minute when something changed and every 10 minutes when nothing did; while it sleeps, woken at most every 6 hours, and only with something to bring; once more as Labib quits (at most 5 s); a failed round waits 1, 2, 4… minutes, at most an hour. What comes in is written into the store, then logged, and the windows hear the same events as for a change made here; a new agent gets a folder of its own; a changed routine is scheduled again. Methods `sync.*` (owner or full devices only, never a team computer). The log is compacted at start when it is over 1,000 operations and twice the data. Tests: two copies converge after edits on both sides, the latest change wins, chats and memory merge, a file edited on both sides keeps the other copy, deletes travel, a round that fails halfway or a restart picks up where it was, unsafe paths are refused, and a real gateway round carries an agent, its memory and a 1.3 MB file. Left: which copy runs replies and routines (Phase 3: until then, with sync on, both can run a routine) |
| 3 | Next |
