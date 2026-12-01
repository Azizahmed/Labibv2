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

## Team workspaces (2C, 2026-12-01)

A team the person is on (the Labib account's `teams`) is a `kind: 'team'` item in the registry: id `teamItemId(teamId)`
(`wt` and a hash), `team: { id, name, role, owner }`, no folder. The registry follows the account each time it is read
(`cloudAccount.updated`, and once when a core starts): a team joined or made appears with the mark it was made with
(or a free one when another workspace here wears it), a renamed team takes its new name (a name chosen here stays until
then), one its owner deleted shows `archived`, one left, removed or purged goes, and signing out drops them all. The
wire item carries `team` (the team's id), which is the cloud computer the window points at; `switch` still answers
`unavailable` for a team item, because the window moves itself there without restarting the core.

| Method | Params | Result | Refusals |
|---|---|---|---|
| `workspaces.invite` | `{ id }` (a team item) | `{ code, link, expiresAt }` | `invalid` (a local workspace), `not_admin`, `offline` |
| `workspaces.join` | `{ code }` (the code or its link) | `{ status: 'pending' \| 'joined', workspace?, team? }` (`team`: its name) | `invalid_code`, `expired`, `already_member`, `offline` |
| `workspaces.requests` | `{ id }` | `{ requests: [{ id, email, name?, at }] }` | `not_admin`, `offline` |
| `workspaces.answer` | `{ id, requestId, approve }` | `{ ok: true }` | `not_admin`, `not_found` (answered or lapsed), `seat_limit`, `plan_limit`, `conflict` (card declined), `offline` |
| `workspaces.team` | `{ name, mark }` | `{ status: 'created' \| 'checkout', workspace?, checkoutUrl? }` | `mark_taken`, `invalid`, `offline` |

- `checkout`: the window opens nothing itself; the core's account service has already opened the checkout in the browser
  (as billing does) and reads the account quickly until the payment lands, when the team appears.
- `delete` on a team item: only its owner (`not_admin` otherwise); the backend archives it for six months (`outcome:
  'archived'`). `restore` on an archived team item: only its owner; the team's plan is bought again through a checkout,
  and the item turns active once the account reads it paid. A team's archive is never purged by this computer.
- `offline` covers signed out, the backend out of reach, and a cloud computer (no account there).
- The plan gate reads the account fresh (`status(true)`); an archived team's plan doesn't count; unreadable: allowed and
  logged, as before. The backend's side is `docs/contracts/backend-api.md` §2.4.1.

## The phone (2D, 2026-12-01)

The phone (`labib/mobile`) is a screen onto one computer, so its switcher switches that whole computer. The model is
`src/core/workspaces.ts`; the pill and sheet are `src/ui/WorkspacePill.tsx` and `src/ui/WorkspaceSheet.tsx`.

- The phone reads `workspaces.list` on every hello and follows `workspaces.updated`. It keeps each paired computer's
  last list (`labib.workspaces.v1` in app storage), so the pill shows at once. A computer that answers `unavailable`,
  `unsupported`, `forbidden` (a limited phone) or `unknown_method` has none to show, and the switcher hides.
- Switching: `workspaces.switch`; `busy` shows the bots' names (`data.names`) with Switch anyway (`force: true`). The
  phone then shows "Switching to {name}…" until a hello arrives with another `bootId` than the one it had when it asked
  (the core restarted), or 45 s pass. A line that drops as the switch answers counts as switching.
- Team items: the wire item carries `teamUrl`, the team's computer's public address, once the account has read it
  (`CloudAccountView.teams[].computer.computer.publicUrl`, kept in the registry's `team.url`). The phone opens a team
  only when one of its paired computers has that address's host (a cloud computer's pairing host is its public
  address's); otherwise it says to open it from the computer or pair the phone with the team's computer. On a team's
  computer the phone shows that team, known from the person's own computer's list, and picking a local workspace takes
  the phone back to that computer (then switches it when needed).
- New workspace on the phone is Just me only (`workspaces.create` with `switchTo: false`, then the switch); a team
  workspace is paid for, so it is made on the computer. Join and Mute work as on the computer. Settings › Workspace on
  the phone is read only but for Mute.
