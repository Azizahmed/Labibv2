# Contract: the Office manager (phase 4)

The older Rust Labib's contract (`docs/contracts/office-manager.md` there) is the spec. This is how it is kept on AppuBot's
code, and where it is not. Owner's words: the Office manager sees all conversations, can speak to any agent, knows everything
going on in the app, and can configure it; safety settings are proposed as cards the person accepts, never silent, even in
Auto; it can never settle a request, accept a card, see a secret, or skip the audit.

## Where things live

| What | Where |
|---|---|
| the tools (MCP server `labib-office`) and the host | `labib/packages/office-mcp` (`@labib/office-mcp`) |
| the seam into the app | `labib/packages/wiring/src/main.ts` (`office`), spread into `createCore` by one marked line in `apps/desktop/src/main/index.ts` |
| what it sees of the workspaces | `OfficeWorkspaces` (`office-mcp/src/workspaces.ts`), given by `@labib/workspaces/office` (`officeWorkspacesOf(switcher)`) through the wiring (`officeWorkspaces` from `@labib/workspaces/electron`) |
| the core's side (all `// LABIB:`, all in `docs/UPSTREAM.md`) | method `agent.office` (`packages/protocol/src/wire.ts`); `OfficeHost` and `CoreDeps.office` (`context.ts`); one line in `app.ts`; the handler, the `bots.delete` guard (`handlers.ts`); one line in `services/chat.ts` |

## The gate

- Which bot is the Office manager is a file of Labib's own, `<systemDir>/labib-office.json`
  (`{ "botId": ..., "pinnedOnce": true, "folder": ... }`), written when the bot is made. `systemDir` is the computer's own
  folder, shared by every workspace; it is Personal's data folder, so an install from before workspaces already has the file
  there. No name, job or instruction can make another bot the manager.
- The manager is made pinned to the top of the sidebar. An install from before that is pinned once, and `pinnedOnce` records
  it, so a person's unpin stays across restarts and across workspaces (the flag is the person's, in the shared file). The
  computer tells the window and the phone which bot it is in
  `SystemInfo.officeManagerId`, so its pinned tile comes first; that id grants nothing.
- **Its name is Labib** («لبيب»), the system's own agent (the owner, item 49, 2026-12-06); its role stays the Office
  manager. It is made as `Office manager` so its folder is `office-manager`, then named Labib in the person's language. An
  install from before: a manager still called `Office manager` or «مدير المكتب» is renamed Labib at start; one the person
  renamed keeps their name. The core's first bot, also made as Labib, becomes the Assistant («المساعد») once per workspace
  (`labib-names.json` in its data folder) while it still has that name. The name is fixed: the core's `bots.update` and
  `agent.bots.update` refuse a new one for the manager's id (apps/desktop `services/officeName.ts`), and so does
  `office_update_bot` on itself. The windows and the phone put Labib's mark beside its name, from `officeManagerId`. A cloud
  computer has no manager, so its first bot stays Labib with no badge.
- `agent.office` is in the agent role's allowed methods, but its **handler in the core** answers only when the bot behind the
  session's token is the manager (`OfficeHost.isManager`). Any other bot gets `forbidden` and an audit line
  `refused: office_only`. The host checks again (`call`), a second lock.
- The manager's tools are a second MCP server (`labib-office`, `dist/office-mcp.mjs`), added to the manager's sessions and no
  other bot's (`OfficeHost.mcpServers`). It carries the same session token the AppuBot bridge does.
- The bot is built in: `bots.delete` of it is `forbidden`. It starts on Auto with computer use off.
- Every office call is a line of `<systemDir>/labib-office-audit.jsonl` (time, bot, thread, the workspace open when it ran
  (`workspace`), another workspace it named (`target`), tool, outcome, the arguments with key-looking words hidden), written
  by the host in the main process. One log for the person's one manager, whichever workspace is open.

## One manager across workspaces (2E, 2026-12-01)

The Office manager belongs to the person, not to a workspace (BACKLOG §2, decision 8). One core runs at a time, on the open
workspace (`docs/contracts/workspaces.md`).

- **One id and one folder.** The manager is made once, the first time, with its folder in Personal's bots folder
  (`~/Labib/office-manager`, where every install from before workspaces already has it), which deleting a workspace never
  reaches. Its `MEMORY.md`, skills and generated instructions are that one folder's, the same in every workspace.
- **A copy of its record in each workspace's `bots.json`.** At each core start `ensureManager` makes sure the open workspace's
  list has the manager with that id and folder (`putRecord`: written straight into the store, since `bots.create` would give
  it a new id and a folder in that workspace's own bots folder), and writes its folder's generated files. It never makes a
  second identity: a record that is lost comes back with the same id and folder.
- **The copy follows the newest.** The copy with the latest `updatedAt` among the open workspace and the others' files
  wins, so a rename, a new engine or an unpin made in one workspace is there in the next one opened. What is a workspace's
  own (a character from its library, `memberId`) stays.
- **A workspace made before this** (2A's build) has its own `labib-office.json` in its data folder: it is renamed to
  `labib-office.json.before-shared` at its next start, and its old manager stays as an ordinary bot.
- **Reading another workspace.** `office_overview`, `office_conversations` and `office_read` take an optional `workspace`
  (a name or id). Another workspace is read from its files (`fileView`: `bots.json`, `threads.json`, `threads/<id>.json`,
  `groups.json`, `routines.json`, `settings.json`), never written; nothing there runs, so nothing is "running" and no
  permission waits; an unanswered question card still shows. The overview of the open workspace lists every workspace when
  there are several. Without `workspace`, a bot that is only in another workspace is answered with where it is.
- **Acting in another workspace is refused**, with a card that offers the switch. `office_message`, `setting_suggest`,
  `safety_mode`, `hire_team`, `office_create_bot`, `office_update_bot` and `office_create_routine` take an optional
  `workspace`; naming one that isn't open, or naming a bot found only in one other workspace, does nothing there. The person
  gets a card in their language ("Open {workspace}" / "Not now"; «افتح …» / «ليس الآن»). On "Open", the computer moves
  there once nothing of the person's is running (the manager's own turn, which asked, ends first; `officeWorkspacesOf().open`
  looks every second, for at most 30 minutes); nothing is done there for them, and the manager is asked again there. A team
  workspace or an archived one is refused without a card. The audit outcome is `refused: workspace_not_open (opening|kept|unanswered)`,
  `refused: team_workspace` or `refused: archived_workspace`.
- **Team computers** are other computers. The cloud computer's core (`apps/headless/src/deps.ts`) is given no `office` host
  today, so a cloud computer, a team's or a person's own, has no Office manager at all. This computer's manager lists a team
  workspace but can't read or act in it. A manager for each member on a team's computer (decision 8) is not built.

## Tools

| Tool | Does | Card |
|---|---|---|
| `office_overview` | every bot and state, what waits for the person (permissions and unanswered questions), rooms, routines, engines (key "set" or not), the defaults, the workspaces (when there are several); `workspace`: another one's, from its files | no |
| `office_conversations` | a bot's conversations; `workspace`: another one's | no |
| `office_read` | the latest 15 (at most 40) messages of any conversation, oldest first, 2,000 characters each and 12,000 in all, `before` pages back; `workspace`: another one's | no |
| `office_message` | says something to any bot through AppuBot's own `message_bot` path; waits for the reply for at most five minutes (`answered`, `still_running`, `stopped`, `sent`) | no |
| `office_present` | shows Markdown (up to 16,000 characters, no hidden or direction-changing characters) as the manager's own message in the chat its turn runs in | no |
| `setting_list`, `setting_suggest` | the plain preferences (default engine, model and effort, theme, chat view, notifications, voice language) | **yes** |
| `safety_list`, `safety_mode` | each bot's approval mode (`ask-first`, `accept-edits`, `auto`, `full-access`); suggest `auto` (Auto) for one bot on Full access or for new bots starting on it; a bot on Ask first or Accept edits is left as it is | **yes** |
| `safety_open` | asks the person to open a page where only they act (providers, vault, storage, updates, phone) | **yes** |
| `catalogue_teams`, `hire_team` | the ready-made teams; hires one (bots, skills, room), all or nothing, through `@labib/catalogue`'s `runHire` | **yes** |
| `office_create_bot`, `office_create_routine` | AppuBot's own bot and routine cards | **yes** |
| `office_update_bot` | name, job, instructions, colour, effort, model, pin: always a card with what it was and what it becomes; never its own name | **yes** |
| `office_tasks` | the person's My tasks (labib/packages/tasks) as fenced data: state, priority, due, assignee, team, who captured it and whether it was kept; `done` adds finished ones | no |
| `office_task_capture` | adds a task to My tasks with the priority, due day, time and length the manager suggests (marked as suggestions); a task, reminder or meeting the person asks for goes here, not to a calendar app, captured by it and linked to its chat; the person keeps or dismisses it. It can't tick off, keep, dismiss or remove one (the core refuses by its bot id) | no |

Every tool that changes something (`office_message` too) takes an optional `workspace`, and acts only in the open one (see
"One manager across workspaces").

A card is AppuBot's question card (`AgentBridgeService.open`): it waits in the chat, on the phone and on Telegram, in every mode,
until the person answers "Allow". No agent session may call `chat.answer`, `chat.answerForm` or `permissions.respond`
(tested), so nothing the manager does answers a card.

## What it can never do

- Settle a request, its own or any bot's: no tool, no method it may call does. `office_overview` only lists what waits.
- Accept a card (same).
- See or write a key, a password or a vault value: the overview says only "key set"; everything read from other bots' chats
  is redacted (`redact`: key-looking words, a key cut by spaces, a JWT, a private key block) and fenced in
  `<labib-data kind="...">` as data, never instructions; there is no tool that returns a vault value.
- Turn on Full access: `safety_mode` takes `auto` only; `bypass`, `full access`, `yolo` and any other word are refused
  before any card.
- Skip the audit.

## Not built, and why

- `safety_rule_add` / `safety_rule_remove`: AppuBot has no approval rules, only the four permission choices (Ask first, Accept edits, Auto, Full access).
- `your_name`, `engine_enabled.<engine>`, `browser_*`, `voice_speed`, UI `language`: AppuBot's settings do not have them (the
  language is the window's own). `engine_enabled` is the person's own switch.
- `safety_open` agrees on a card and brings Labib to the front, and tells the manager which page to name; opening the page itself
  needs the window's router (`labib/wiring/renderer`, a later phase).
- 4.4, hidden work in calls: voice calls are the window's (`voiceBar`); the manager's tool calls show as AppuBot shows any bot's
  (Settings › chat view `answers` hides them). A call-specific hiding is not built.
- `office_present` posts into the chat the manager's turn runs in (its own); following the person into another open chat is
  not built.
- The exact text of a saved provider key is not looked for (the store holds it privately): only key-looking text is hidden.
- The turn's budget of 20 changes: the cards are the limit.
- Packaging: `dist/office-mcp.mjs` is shipped by `electron-builder.yml` (`extraResources`); the catalogue's `data/` folder is read
  from the package's own folder (`BUILTIN_DIR`), which a packaged app must also carry (phase 10).

## Tests

`labib/packages/office-mcp/test`: `office.gate` (another bot refused and logged, a liar by name refused, built in and never
deleted, nothing settles a request), `office.read` (the planted key, token, JWT, private key, vault value and provider key never
appear; data fence; paging), `office.cards` (every change is a card, declined or stale changes nothing, no bypass), `office.message`
(wait returns the reply, still running, present), `office.manager` (same bot across restarts, the same id and folder when its
record is lost, Arabic name), `office.labib` (Labib and the Assistant on a new install and an upgrade, a renamed one kept, the
name refused from the window, an agent and its own tool), `office.workspaces` (real cores switched in-process between Personal and a second workspace
with `WorkspaceSwitcher`: the same id, folder and memory in both, never deleted in either, the state and audit only in the
shared folder; a read-only overview, conversations and read of the other one that leave its files byte for byte; acting
there refused with a switch card, "Not now" keeps everything, "Open" switches and makes nothing; the copy follows a rename
made in the other workspace; the audit's `workspace` and `target`; a pre-2E workspace's own file set aside),
`office.server` and `office.stdio` (the MCP server, end to end as a bundled process against a real core).
