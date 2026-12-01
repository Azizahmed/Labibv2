# Workspaces contract (2A, 2026-12-01)

Workspaces are separate data sets on one computer: **Personal** (today's data, where it always was) and others beside
it. The computer serves one workspace at a time; switching moves the whole computer, the window and every paired phone.
The decisions are in `builds/features/BACKLOG.md` §2. The code is `labib/packages/workspaces`.

## On disk

| What | Personal | Another workspace |
|---|---|---|
| `dataDir` (bots, threads, memory, Vault, rooms, routines, settings) | Electron's `userData` (or `APPUBOT_DATA_DIR`) | `<Personal's dataDir>/workspaces/<id>/` |
| `botsRoot` | `~/Labib` (or `APPUBOT_BOTS_ROOT`) | `Labib Workspaces/<folder>/` beside it: `~/Labib Workspaces/<name>/` |
| `systemDir` (paired devices, Connect, cloud state, version policy) | Personal's `dataDir` | the same: shared |
| `agentDir` (agents' programs, sign-in homes, speech models) | Personal's `dataDir` | the same: shared |
| `logsDir` | as before | the same: shared |

- The registry is `<Personal's dataDir>/workspaces.json`: `{ v: 1, current, items: [{ id, name, kind, mark, state, createdAt, usedAt?, archivedAt?, muted?, folder?, team? }] }`. It is not written until something changes; without it, Personal is current.
- `folder` is fixed when the workspace is made (a rename doesn't move files). `team` is 2C's to fill.
- At each switch the old core's account files (`cloud-account.json`, `cloud-device.json`, `cloud-view.json`) and the computer's settings (`COMPUTER_SETTINGS` in `src/carry.ts`) are handed to the new workspace's `dataDir`, so the Labib sign-in, Connect and the gateway's reach follow the computer. A new workspace's `settings.json` starts as a copy of the current one's, without `globalInstructions`.

## Protocol (`packages/protocol/src/wire.ts`)

| Method | Params | Result | Refusals |
|---|---|---|---|
| `workspaces.list` | `{}` | `{ items: Workspace[] }` (archived ones included) | |
| `workspaces.create` | `{ name, mark, switchTo = true }` | `Workspace` (as it is when the answer goes: `current` false until the switch) | `mark_taken`, `plan_required`, `invalid`, `busy` (with `switchTo`) |
| `workspaces.update` | `{ id, name?, mark?, muted? }` | `Workspace` | `not_found`, `mark_taken`, `invalid` |
| `workspaces.delete` | `{ id }` | `{ outcome: 'deleted' \| 'archived' }` | `forbidden` (Personal), `busy` (the current one, a bot mid-turn) |
| `workspaces.restore` | `{ id }` | `Workspace` | `not_found` |
| `workspaces.switch` | `{ id, force = false }` | `{ ok: true }` | `busy` (names the bots; `data: { botIds, names }`), `archived`, `unavailable` (a team workspace), `not_found` |

Event: `workspaces.updated` `{ items }` on every change.

Roles: the owner (desktop window) and a `full` phone. Refused to a `limited` device, to bots (`agent`) and to a team member on a team's computer (`checkRole`).

## Rules

- `switch` answers first; about 150 ms later the running core stops, the state is handed over and a new core starts on the same port. The window reloads itself and reads the new owner token (`appubot:getGateway`). Phones lose their socket and resume; their tokens hold, because paired devices live in `systemDir`. A phone sees a new `bootId` and resyncs in full.
- `busy` means a person's turn is running or a person's message is waiting (`ChatService.workToResume`). A bot's own greeting or opening line does not count. `force` cancels every turn (`chat.cancelAll`) and switches.
- "Used" is stamped on a person's message on any channel, a bot made, a routine or a room changed. The default bot and the Office manager made at the first start, and the opening line of a chat the window opens, don't count.
- `delete`: never used goes at once (folders and entry); used is archived (`archivedAt`); the current one is first switched to Personal. Archives purge after six calendar months unused, when a core starts and once a day.
- `muted`: `NotificationsService.notify` sends no phone push and no system notification for the running workspace; the in-app toast stays.
- The Office manager is the person's, not a workspace's (2E): one id and one folder (in Personal's bots folder), its state
  and audit in `systemDir`, a copy of its record in each workspace's `bots.json`; it reads the other workspaces from their
  files and acts only in the open one. See `docs/contracts/office-manager.md`, "One manager across workspaces".
- Plan gate on `create`: a running plan of the person's own or a team's is required when the account can be read; signed out, offline or not read yet: allowed (logged).

## Seams in AppuBot's files

`CoreDeps.workspaces` / `Services.workspaces` / `WorkspacesHost` (`context.ts`), one line each in `app.ts` `start()`/`stop()`,
`checkRole` and six handlers (`handlers.ts`), two lines in `notifications.ts`, `labibWorkspacePaths` in `resolvePaths()` and
`labibWorkspaceCore(createCore, …)` in `index.ts`, one `case` in the renderer's `lib/events.ts`, and the preview's mock.
