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
| the core's side (all `// LABIB:`, all in `docs/UPSTREAM.md`) | method `agent.office` (`packages/protocol/src/wire.ts`); `OfficeHost` and `CoreDeps.office` (`context.ts`); one line in `app.ts`; the handler, the `bots.delete` guard (`handlers.ts`); one line in `services/chat.ts` |

## The gate

- Which bot is the Office manager is a file of Labib's own, `<data folder>/labib-office.json` (`{ "botId": ..., "pinnedOnce": true }`),
  written once when the bot is made. No name, job or instruction can make another bot the manager.
- The manager is made pinned to the top of the sidebar. An install from before that is pinned once, and `pinnedOnce` records
  it, so a person's unpin stays across restarts. The computer tells the window and the phone which bot it is in
  `SystemInfo.officeManagerId`, so its pinned tile comes first; that id grants nothing.
- `agent.office` is in the agent role's allowed methods, but its **handler in the core** answers only when the bot behind the
  session's token is the manager (`OfficeHost.isManager`). Any other bot gets `forbidden` and an audit line
  `refused: office_only`. The host checks again (`call`), a second lock.
- The manager's tools are a second MCP server (`labib-office`, `dist/office-mcp.mjs`), added to the manager's sessions and no
  other bot's (`OfficeHost.mcpServers`). It carries the same session token the AppuBot bridge does.
- The bot is built in: `bots.delete` of it is `forbidden`. It starts on Approve for me with computer use off.
- Every office call is a line of `<data folder>/labib-office-audit.jsonl` (time, bot, thread, tool, outcome, the arguments with
  key-looking words hidden), written by the host in the main process.

## Tools

| Tool | Does | Card |
|---|---|---|
| `office_overview` | every bot and state, what waits for the person (permissions and unanswered questions), rooms, routines, engines (key "set" or not), the defaults | no |
| `office_conversations` | a bot's conversations | no |
| `office_read` | the latest 15 (at most 40) messages of any conversation, oldest first, 2,000 characters each and 12,000 in all, `before` pages back | no |
| `office_message` | says something to any bot through AppuBot's own `message_bot` path; waits for the reply for at most five minutes (`answered`, `still_running`, `stopped`, `sent`) | no |
| `office_present` | shows Markdown (up to 16,000 characters, no hidden or direction-changing characters) as the manager's own message in the chat its turn runs in | no |
| `setting_list`, `setting_suggest` | the plain preferences (default engine, model and effort, theme, chat view, notifications, voice language) | **yes** |
| `safety_list`, `safety_mode` | each bot's approval mode; suggest `auto` (Approve for me) for one bot or for new bots | **yes** |
| `safety_open` | asks the person to open a page where only they act (providers, vault, storage, updates, phone) | **yes** |
| `catalogue_teams`, `hire_team` | the ready-made teams; hires one (bots, skills, room), all or nothing, through `@labib/catalogue`'s `runHire` | **yes** |
| `office_create_bot`, `office_create_routine` | AppuBot's own bot and routine cards | **yes** |
| `office_update_bot` | name, job, instructions, colour, effort, model, pin: always a card with what it was and what it becomes | **yes** |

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

- `safety_rule_add` / `safety_rule_remove`: AppuBot has no approval rules, only the two modes (Approve for me, Full access).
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
(wait returns the reply, still running, present), `office.manager` (same bot across restarts, Arabic name), `office.server` and
`office.stdio` (the MCP server, end to end as a bundled process against a real core).
