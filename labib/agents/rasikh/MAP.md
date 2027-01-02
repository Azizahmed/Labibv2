# MAP: Labib's code, area by area

This map covers what you can't see by listing a folder: the seams, the flows, the reasons behind them and the gotchas. For commands, read the `package.json` scripts. For a package's exports, read its `package.json`. Code is cited by symbol (a function, constant or type) rather than by line number, because line numbers drift. When this map and the code disagree, the code is right; fix this file.

## Contents

1. [The shape](#1-the-shape)
2. [Seams](#2-seams)
3. [Desktop core](#3-desktop-core-appsdesktopsrcmain)
4. [Renderer](#4-renderer-appsdesktopsrcrenderersrc)
5. [Shared packages](#5-shared-packages-packages)
6. [Labib packages](#6-labib-packages-labibpackages)
7. [Voice](#7-voice)
8. [Cloud](#8-cloud-backend-relay-hosts-cloud-computer)
9. [Local computer](#9-local-computer-labibvmd)
10. [Phone](#10-phone-labibmobile)
11. [Site and legal](#11-site-and-legal)
12. [Tooling and CI](#12-tooling-and-ci)
13. [Tests](#13-tests)

## 1. The shape

The repository is a pnpm 11 and turbo monorepo on Node 22 or later. The root `package.json` is still named `appubot`.

| Folder | Whose code | What it is |
|---|---|---|
| `apps/desktop` | AppuBot | The Electron app. `src/main/core` is an Electron-free core; `src/renderer` is React. |
| `apps/headless` | Labib | The same core with no window, running on a cloud computer. |
| `packages/{protocol,client,chat-core,agent-runtime,mcp-bridge,theme}` | AppuBot | Shared by the desktop app, the headless app, the server and the phone. |
| `native/appubot-helper` | AppuBot | A Swift helper for macOS. Building it needs `swift`, so `pnpm check` fails on Linux. |
| `labib/packages/*` | Labib | Labib's features as packages. See §6. |
| `labib/{server,relay,hostd}` | Labib | The cloud side. See §8. |
| `labib/vmd` | Labib (Rust) | The local computer and the hibernation sleeper. Not part of the pnpm workspace. |
| `labib/mobile` | Labib | The phone app (Expo). |
| `labib/site`, `docs/legal` | Labib | The site and the legal drafts. |
| `labib/images/computer` | Labib | The cloud computer's image. |
| `docs/` | Labib | Plans, contracts, the `UPSTREAM.md` register and `BASELINE.md`. |
| `builds/` | local only | Release checks. Excluded through `.git/info/exclude`, so it is never committed. |

Branches:
- `upstream` is pristine AppuBot. It is currently at `19ea88b`, v2026.1128.4. There is no upstream remote; its source is `github.com/sarthakguptadev/AppuBot`.
- `main` is the working line, and what is ready. `live` is what CranL deploys (since 2026-12-28), and it moves up to `main` only when the owner says "publish".
- `origin` is `github.com/Azizahmed/Labibv2` (private).

## 2. Seams

Labib attaches to AppuBot only at these seams. Each one is marked `// LABIB:` in AppuBot's file and has a row in `docs/UPSTREAM.md`.

| Seam | Where | Carries |
|---|---|---|
| Main process overrides | `apps/desktop/src/main/index.ts` spreads `...labibMainOverrides()` into `createCore`, then calls `await labibBeforeStart(core)` before `core.start()` | Everything in `@labib/wiring/main` |
| `CoreDeps` hosts | `apps/desktop/src/main/core/context.ts` | Optional fields: `office`, `genui`, `learning`, `inspector`, `mcpApps`, `edge`, `web`, `chatChannels`, `knowledge`, `computerBackends`, `liveScreen`. Each one becomes `Services.<name>` in `core/app.ts` `start()` (`s.office = deps.office?.(ctx)`) |
| Gateway edge | `core/gateway.ts` `listen` asks `deps.edge` before AppuBot's own handler | MCP Apps views on the gateway port; `/control/*` and the screen on headless |
| Renderer | `apps/desktop/src/renderer/src/main.tsx` imports `@labib/wiring/renderer` after `index.css` | The brand theme, `installTranslations()` and `mountHire()` |
| Direct UI imports | Renderer files under `apps/desktop/src/renderer/src/`: `App.tsx`, `main.tsx`, `lib/store.ts`, `components/ui/{BotAvatar,Dialog}.tsx` (BotAvatar a re-export), `components/layout/{Sidebar,RightPanel}.tsx`, `features/apps/{MarketAgents,MarketSkills,marketKit}.tsx`, `features/bots/{BotHero,BotPanel,BrowserTab,CopyBotDialog,NewBotDialog}.tsx`, `features/chat/{AgentTurn,CardPart,Notices}.tsx` and `chat/mcpAppsBridge.ts`, `features/cloud/{CloudWelcome,DesktopView}.tsx`, `features/memory/MemoryPanel.tsx`, `features/settings/SettingsView.tsx` and `settings/sections/{About,Channels,General,Instructions,Providers,Voice}.tsx`, `features/support/support.ts`, `features/voice/{CallCanvas,Dictation,VoiceView}.tsx` and `voice/{callFace,speech,useVoiceConversation}.ts`, `features/workspaces/WorkspacesHost.tsx`; the mock preview's `dev/{MockGateway,mockCall,mockHandlers,mockMessages}.ts` | Components, strings and helpers from `@labib/ui/*` (and `@labib/genui`, `@labib/avatar`, `@labib/catalogue` for the market and the mocks) |
| Core and main imports | `core/services/{agentCursor,telegramRunner}.ts` (`@labib/avatar/core`), `core/services/voiceCloud.ts` (`@labib/ui/voiceCloudNotice`, the fallback line's words), `core/gateway.ts` (`isComputerHost` through `@appubot/client`), `electron/deeplinks.ts` and `index.ts` (`@labib/wiring/main`) | Faces, cloud voice's words, Labib's computer addresses, the main seam |
| Shared packages | `packages/client/src/connect.ts` (`@labib/brand` `isComputerHost`), `packages/protocol` (`@labib/avatar`) | Which hosts are Labib's computers; `avatarStyle` |
| MCP bridge | `packages/mcp-bridge/src/bridge.ts` calls `registerGenuiTools` and `addWebTools` (and `registerKnowledgeTools` when `APPUBOT_KNOWLEDGE=1`) | The tools bots use for cards and web pages |
| Protocol | `packages/protocol/src/{entities,wire,groups,cloud}.ts` | `avatarStyle`, `hopsMax`, the `component` and `app` parts, `learned`, `signIn`, and the methods `agent.office`, `agent.ui`, `chat.ui`, `agent.web`, `learning.*`, `inspector.*`, `mcpApps.*` |

Gotchas:
- A Labib method returns `unavailable` when its host is not injected, which is the case in tests and on headless for most hosts.
- `apps/headless/src/deps.ts` wires `genuiFromCore`, `createChatChannels` and (item 75) `web`: `createWebMcpHost` over `createCdpBrowser` from `@labib/webmcp/cdp`, a windowless Chromium.
- **The local VM is not wired into the desktop app.** `createLabibVm` exists in wiring, but `index.ts` calls `labibMainOverrides()` without `vm`. `cloudBackendUrl` is declared and never set.
- Wiring imports Electron only dynamically, so the core's tests can import the overrides under plain Node.

## 3. Desktop core (`apps/desktop/src/main`)

### Startup and authority

- **`index.ts`** sets the app name to `Labib`, takes the single-instance lock and calls `resolvePaths()`.
  - Bots live in `~/Labib` (`APPUBOT_BOTS_ROOT`). Data lives in Electron's `userData` (`APPUBOT_DATA_DIR`).
  - Other dev variables: `APPUBOT_PORT`, `APPUBOT_DEV_INFO` (writes `{url, token}` for `scripts/rpc.mjs`), `APPUBOT_DEV_CAPTURE` (send `kill -USR2` to get a PNG of the window), `APPUBOT_CLOUD_FAKE=<state>`, `APPUBOT_PAIR_WITHOUT_ACCOUNT=1`, `APPUBOT_DEBUG`.
- **`core/app.ts` `createCore(deps)`** builds the store, the event bus, auth and every service. Construction order matters.
  - `ctx.runtime` is created after `ChatService` exists.
  - `start()` resets threads stuck mid-turn, listens on the gateway, starts the routines and Connect, and attaches the Labib hosts.
- **`core/auth.ts`** has four roles: `owner`, `full` (a paired phone), `limited` and `agent`.
  - The owner token is new on every launch and is handed over IPC.
  - An agent token belongs to one ACP session and lives in memory only.
- **`core/handlers.ts`** decides what each role may call.
  - `checkRole`: the owner may not call `agent.*`. `full` is denied secrets, `connectors.*`, `mcpApps.*`, `cloudAccount.*` and `github.*`. `inspector.*` is allowed only for the owner on the desktop.
  - `AGENT_ALLOWED` covers `agent.*`, `computer.act/batch/screenshot/status`, `files.sendToDevices` and `system.ping`. `LIMITED_ALLOWED` is the limited list.
  - `buildHandlers` maps each method to a service.
- **`core/gateway.ts`** is Hono plus `ws` on `/ws`, default port 7890.
  - `peerPolicy` sorts each connection onto a route: `local`, `tailscale`, `lan`, `connect` or `cloud`. Plain LAN reaches only the health check and the encrypted channel.
  - `hostAllowed` accepts `*.c.labib.bot` and `*.sandbox.cranl.net`.
  - `onReq` runs: check the role, check hidden turns, check the working state, parse the params with zod, call the handler, and validate the result only when `deps.validate` is on (unpackaged builds). **Schema drift passes silently in production.**

### A chat turn

1. The renderer calls `rpc('chat.send')`. The handler calls `ChatService.send`, which queues a job, and `runTurn` takes it from there.
2. `openSession` issues an agent token and builds the MCP bridge spec (`bridgeEnv.ts`, stdio, env `APPUBOT_GATEWAY_URL/TOKEN/THREAD_ID/BOT_ID`).
   - It adds the Office manager's MCP server for the manager's sessions only.
   - It then calls `runtime.createSession({providerId, cwd: thread.cwd || bot.workspace, mcpServers})` and `runtime.prompt`.
3. `packages/agent-runtime` spawns the ACP agent (Claude Code, Codex, OpenCode and others). The agent spawns the bridge, and the bridge calls back as role `agent`.
4. Agent output comes back as `hooks.onTurnOp`. That updates the store and emits `message.*` events on the bus, which the renderer's `lib/events.ts` applies to its zustand store. A permission prompt becomes a `PermissionRequest` event that the person answers with `permissions.respond`.
5. **Attachments (wave 4):** the window sends every attached file as itself, on this computer too (never a `Files: /path` line: the bot may not read the person's disk, see `file-access`). The outbox uploads it first (`POST /api/files`, through the channel to a cloud computer), `chat.send {attachments}` copies it into the bot's `inbox/` (`FilesService.ensureInInbox`) and `buildBlocks` names that path in the turn. A team's room does the same with `groups.send {attachments}`: each answering member gets its own inbox copy. 200 MB a file (`ATTACH_MAX_BYTES`). The phone's composer has no attach button.
6. Idle sessions close after 5 minutes (`SESSION_IDLE_MS`). The desktop caps how many sessions stay live (`DESKTOP_MAX_LIVE_SESSIONS`).

### Services (`core/services`)

| Service | What it does |
|---|---|
| `chat` | The biggest file. Sessions, the job queue, steering, permissions, hidden "remember" turns and reaping. |
| `bots` | Workspaces, the generated `CLAUDE.md`/`AGENTS.md`, and **memory** (`MEMORY.md`). There is no separate memory service. |
| `skills`, `skillInstall` | `<ws>/.claude/skills/<name>/SKILL.md`. Labib's `skillInstall.ts` answers `skills.install` (Marketplace › Upload skill): a SKILL.md or a `.skill` zip sent as base64 in the call, checked again on the computer by `@labib/ui/skillPackage` (frontmatter name and description, `SKILL_UPLOAD` sizes, no `..`, absolute path or symlink), staged in `.claude/.skill-incoming-*` and moved into place; a taken name is `conflict` unless `replace`. `from` copies one agent's skill folder whole. |
| `teach` | Records what the person does, then the bot writes a skill from it. |
| `groups`, `handoffs` | Rooms with a lead, `hopsMax`, and @mentions. A new team's members are filed under a sidebar section of its name (`Bot.rosterFolder`, never the room itself; `newTeamFiling`/`changedTeamFiling` in chat-core `rosterFolders.ts`, the browser mock uses the same); `groups.create {noSection}` for restore and transfer. |
| `routines` | Croner schedules. |
| `goals`, `agentBridge` | `agent.*` and goal loops. |
| `providers`, `acpRegistry`, `freeAgent`, `nativeInstall`, `limits`, `logins` | Which agents are available, installing them and signing in. OpenCode is the free default. Its sign-in is read from `opencode auth list` and from its own files together (agent-runtime `openCodeStore.ts`: plan names and the email, never keys), so a slow or empty list never signs anyone out; only both saying "nobody" shows "Free models". One OpenCode account holds several plans (`ProviderAuth.plans`). |
| `freeDefault` | Which free OpenCode model chats start on: the owner's first and second choice from the admin panel (`GET /v1/free-models`, read at start and every 6 hours, kept in `free-models.json`), then the built-in list (protocol `freeModelsBuiltIn.ts`). `Thread.freePick` is the model Labib itself chose: while it is still the chat's model, the chat moves to a new choice at its next turn. A model a person picked, for the chat or the agent, stays. |
| `computer`, `cuaBackend`, `nativeHelperBackend`, `liveView`, `agentCursor` | Control of the real apps. The Cua driver loads lazily on Linux and Windows. |
| `pcUse` (cloud end), `pcControl` (PC end) | **Agents in the cloud use the apps on the person's own computer, never the cloud computer's screen** (the owner, 2027-01-01). The person still watches and opens that screen: the side panel's Computer tab and the header's screen button (`features/cloud/ComputerPanel.tsx`, `DesktopView.tsx`), always the computer's own screen. Settings › Computer use on the PC makes a computer-only link (`macLink.create {for:'computer'}`) and hands it to the cloud (`pcUse.link`, `<systemDir>/pc-use.json`). Every `computer_*` step of a cloud agent goes over Labib Connect to `POST /api/link/computer`. First use in each chat waits for `chat.confirmComputer`; the PC shows `electron/pcSign.ts` with Stop, which ends that yes. A purchase button comes back as `confirm` and is asked in the chat. Off, asleep, locked or paused is said before anyone is asked. Speed: a model turn costs 10 s, a step under 1 s, so a job goes out as one `computer_batch` (steps wait for their label, `LABEL_WAIT_MS`) and each step returns only what changed (`computerView.ts`). No teams, no Vault typing, no Labib windows. |
| `composio`, `connectors`, `mcpRemote` | Connected apps (the directory loads lazily) and custom MCP servers. |
| `vault` | Secrets, sealed with `secretBox`. |
| `voice`, `voiceEngine`, `voiceHostCore`, `voiceModels`, `voiceSpeech`, `voiceLive` | Speech. See §7. |
| `channels`, `telegramRunner` | Telegram through grammY, one runner per bot. Labib's other platforms are in `@labib/channels`. |
| `files`, `cloudPages` | Uploads, what agents hand over, and pages (`show_page`). **Pages lists only what the person asked for**: `FileRecord.pages` is `in` (the agent said `user_asked_for_page`, the message came from Pages, or the person added or shared it), `no` (a visual answer: in its chat and in Files) or `out` (the person took it out, so building it again doesn't bring it back). A page built again under its title in the same chat keeps its place. Windows get it as `inPages` on the file (`files.list({pages})`, chat history, `file.updated`) and change it with `files.setInPages`; no `inPages` means an older computer, whose Pages lists every page. Pages from before the mark: `keepOldPages` at each start puts in those with a live share link or in a chat Pages started. |
| `connect`, `connectPhone`, `devices`, `push` | The encrypted relay channel, phone pairing, and push through the relay. |
| `cloudAccount`, `cloudFake`, `cloudCache`, `phonePairing` | The cloud computer as seen from the desktop. Labib added `pairPhone` and `forgetLink`. |

### Data on disk

- **`dataDir`** holds `settings.json` and `bots.json`, plus:
  - `threads.json` with `threads/<id>.json`, and old messages in `threads/<id>.archive/`.
  - `groups/`, `routines.json`, `vault.json` and `vault-keys/`.
  - `labib-office.json` (the manager's id) and `labib-office-audit.jsonl`.
- **`systemDir`** holds `devices.json`, `connect.json` and `cloud-state.json`.
- **A bot workspace** is `~/Labib/<slug>/`, holding:
  - a generated `CLAUDE.md` and `AGENTS.md`, rewritten only while they still start with `<!-- Generated by Labib.`;
  - `MEMORY.md` (never overwritten);
  - `inbox/`, `outbox/`, `.claude/skills/`, and `.agents/skills`, a symlink to it.
- An optional `bot.folder` is the bot's working folder (the "solo agent working folder" feature).
- **On a cloud computer**, `CorePaths.agentDir` (`agentDirOf()`) moves agent homes out of the core's data, because agents run as user `labib` and the core runs as `labib-core`. `agentOwn` hands files the core creates over to the agents' user.

## 4. Renderer (`apps/desktop/src/renderer/src`)

- **State:** `lib/store.ts` is the zustand store, `lib/events.ts` applies bus events to it, `lib/actions.ts` holds user actions, and `lib/gateway.ts` has `rpc()` and switches between the local and the cloud computer.
- **i18n:** `lib/i18n.ts` wraps chat-core's `t()`, and `OFFERED` limits the languages to `en` and `ar`. Labib's own strings live in `@labib/ui` (see §6 and `skills/bilingual-ui`).
- **Mock preview without Electron:** set `VITE_APPUBOT_MOCK=1` and `initGateway` loads `dev/MockGateway.ts`.
  - `node apps/desktop/bench/renderer.mjs` builds and serves it.
  - URL switches are listed in the header of `MockGateway.ts`: `?onboarding=1`, `?settings=…`, `?panel=…`, `?cloud=…`, `?theme=dark`, `?bot=…`, `?thread=cards`, `?call=…` and `?learning=1&approval=0`.
  - `dev/mockHandlers.ts` must answer **every** method, and typecheck fails when one is missing.
- **Bars of choices:** every tab row and switch is `@labib/ui/segmented` `Segmented`, except the chat's tabs, which are its sibling `TabStrip` (same bar and block, tabs that close and shrink, a "+" after the last tab, kept at the bar's end when the tabs overflow). A bar wider than its room scrolls inside itself, fades the hidden side and keeps the chosen entry in view; its wrapper must be no wider than the room (`max-w-full`, or the agent panel's `-mx-3 max-w-[calc(100%+24px)]`), or a centred bar spills past both edges. The narrowest case is the agent panel (280 px) at the 1040-px first-start window.
- **The rail's usage rings:** `components/layout/UsageRings.tsx`, rules in `usageRingModel.ts`. One per signed-in account whose limits `LimitsService` can read (`RING_AGENTS`, in that order), unless its agent is off in Settings › Usage (`Settings.usageRailOff`, base ids; it syncs like the other settings). A ring never goes by itself: without fresh numbers it is dimmed or empty and its card says why (`RingWhy`). OpenCode has numbers only with an OpenCode Go plan, each account from its own folder. With too little room the last ones go behind "+N". The last numbers are kept in `provider-limits.json`, and `LimitsService.list` gives them right after a restart. Preview: `?limits=go|failed|old|loading`.
- **The chat's tabs (wave 5):** `lib/chatTabs.ts` (pure) and the store's `chatTabs`: per agent, the threads open as tabs after Home (`VOICE` is the Conversation tab) and the one on screen; with `threadPick` (Home's thread) they are kept in localStorage `labib:chatTabs:v1` (wave 4's `labib:voiceTab:v1` read in once). `threadFor` shows the tab on screen's thread; `homeThreadFor` never returns a thread open as a tab. `ui.openThread` (the Threads tab, sidebar, palette) opens or focuses a tab; Home's thread shows Home. `startThread` (the bar's "+", New thread, ⌘N) opens a tab and asks `threads.start` with `fresh` when the core's empty current chat is already on screen. Closing a tab never deletes its thread. Header: `features/chat/ChatTabs.tsx` on `AGENT_HEADER_STRIP`; a team's room keeps `HEADER_STRIP` and no tabs.

## 5. Shared packages (`packages/`)

These export TypeScript source (`main: ./src/index.ts`) and have no build step, except `mcp-bridge`.

- **`protocol`** is zod throughout.
  - `entities.ts` holds the entities, `PROTOCOL_VERSION` and the `PartSchema` parts. `wire.ts` holds the `Methods` table (about 290 entries) and `Events`. Then there are `groups.ts`, `cloud.ts`, `connect.ts` (the Noise-style end-to-end channel), `voiceModels.ts` and `voiceModelFiles.ts`.
  - It depends on `@labib/avatar`.
  - The server, the relay, the phone and the desktop all use it, so a change here reaches every one of them.
- **`client`**: `GatewayClient`, pairing, uploads, relay sessions and `cloudApi`. `isCloudUrl` knows Labib's domains.
- **`chat-core`**: UI-free transcript logic, `t()`, the translations and `firstStrongDir`. It is shared with the phone.
- **`agent-runtime`**: ACP sessions and `BUILTIN_PROVIDERS`. Labib added the `trace` option, which feeds the Inspector.
- **`mcp-bridge`**: the stdio MCP server whose tools are defined in `tools.ts`. **Build it with `pnpm -C packages/mcp-bridge build` before any dev run**, or bots get no tools.

## 6. Labib packages (`labib/packages/`)

Each package is private ESM, run as source, and tested with `pnpm --filter @labib/<pkg> test`.

| Package | Plugs in via | Remember |
|---|---|---|
| `wiring` | Both seams | Only typecheck, no tests. |
| `office-mcp` | `CoreDeps.office`; its tools show up as `mcp__labib-office__*` | **Build it** (`dist/office-mcp.mjs`) for dev. Packaged builds ship it as `resources/bridge/office-mcp.mjs`. There are 16 tools; contract in `docs/contracts/office-manager.md`. Cards (`askPerson`) are answered only through the person's `chat.answer`, even in Auto mode. The audit is JSONL, mode 0600, redacted, written by the host. `safety_rule_*` and hidden work during calls are not built. |
| `catalogue` | Hire a team and the Marketplace | The `@@@` format (see `skills/catalogue-entry`); every entry is made for Saudi Arabia (owner, 2026-12-04). **A file not listed in `data/index.md` is not loaded.** The renderer bundles the data through `import.meta.glob`. |
| `avatar` | `BotAvatar`, Telegram profile pictures, the agent cursor | Held to the Rust output by fixtures (`fidelity.test.ts`). Faces since 2026-12-26: the owner's twenty characters, drawn as they are (`character=man-1..11|woman-1..9`, pictures in `portraitArt.ts`), on their own background or `colour=13-23` (his eleven), `12` Labib's sage. A face suits the agent's name (`gender.ts`: `genderOfName`, `suitName`; a man's name never draws a woman's face), unless the person picked it. Older faces (kit characters, shapes) still parse and are worn as one of the twenty (`wornStyle`); the kit's drawing code stays for the fixtures. |
| `ui` | Direct imports | Strings (`src/i18n.ts`), BotWizard (name and look, instructions, skills, folder, review), Hire (`hireStore`, `HireHost`), `market/`, `CloseButton` (the one ✕, with Esc), the Inspector panel and genui. Tests render with `renderToStaticMarkup`. |
| `genui` | `CoreDeps.genui`, `agent.ui`/`chat.ui` | `show_component`, `update_component` and `read_component`. Cards live as `component` parts in messages; Telegram and the phone get a text version. Kinds are the zod `KINDS` in `src/schema.ts` (a new kind: schema, `text.ts`, `words.ts`, `bridge.ts` KIND_GUIDE, `samples.ts`, then `labib/packages/ui/src/genui/kinds.tsx` + `ComponentCard.tsx` and `labib/mobile/src/ui/cards/`). `match` is a score box; `cards` items carry `source`, `date`, `unconfirmed`. The three tools carry `anthropic/alwaysLoad` (`registerGenuiTools`): without it Claude Code keeps them behind its tool search and the agent answers in text. `show_component`'s description holds the rules (which kind for which question, names in the chat's language, old news apart) and `CARD_EXAMPLE_CALLS`, checked against the schema in `test/bridge.test.ts`. |
| `jadawel` | `directApps.ts` (slug `jadawel_direct`, alias `jadawel`), genui kind `app`, `@labib/ui/jadawel` | Apps agents make live in Jadawel, not here: Labib signs in over MCP (OAuth, sealed in `apps.json`) and shows a card with Open. One press connects it: labib/server signs a pass for the person's own session (`services/jadawel.ts`, contract §2.8), and Jadawel's `/labib` page finds or makes their account and a workspace named «لبيب»/"Labib" that holds every app, with no question asked. Signed out, unverified, or no key on the server: Jadawel's approval page as before, which starts at reading only, so `readOnly` on the connection says when agents can't build. Its own page is in the rail (`sideView: 'jadawel'`, preview `&page=jadawel`). Only the computer makes an `app` card (`GenuiHost.showApp`), and it opens nothing but `/page/<id>`. Try it on a local Jadawel with `LABIB_JADAWEL_URL=http://localhost:<port>/mcp`. From a cloud computer, the web or a phone the sign-in comes back through `GET /apps/signed-in` (labib/server, opens `labib://apps/signed-in`) or `/app/apps/signed-in` (web), then `apps.finishSignIn`; only those pages are taken (`isAppsReturn`), and they must be live before it works. `made.ts` adds the opening and the "Made with Labib and Jadawel" line to each page saved, and takes them off what the agent reads. |
| `learning` | `CoreDeps.learning` | Signals in English and Arabic, a cool-down per chat and a daily budget, and secrets are never stored. A stated preference goes into memory with Undo; a lesson from a correction and any skill (`save_skill` through `propose`, not Teach) wait for `learning.keep` or `learning.discard` (`status` `waiting`/`discarded`; none means kept). `corrections.ts` counts corrected requests from the chats and stores nothing. The headless computer has no learning host, so there `save_skill` saves at once. Plan: `docs/LEARNING-PLAN.md`. |
| `webmcp` | `CoreDeps.web`, `agent.web` | `web_open`, `web_tools`, `web_call` and `web_close`. Uses the `persist:labib-web` session. The first call on a site asks the person. On the cloud computer (`src/cdp.ts`): a windowless Chromium over a DevTools pipe, a profile wiped at each start, 6 tabs at most, closed after 10 idle minutes, and no site tools (`CLOUD_WEB_TOOL_NAMES`). `LABIB_WEB_CHROME=<path>` runs its real-browser test. `TabInfo.status` is what the site answered for the page: at 400 or more `refusalNote` tells the agent the tab holds the site's notice and to name the source it could not read (nothing gets around a refusal; the user agent stays the browser's own). The cloud browser tries a load once more when the network failed under it (`passingLoadError`) and waits for the page's text to stop growing (`textSettled`); the desktop's `web_open` reads a page as it is after 25 s (`OPEN_MS`). A ref may come back as a bare number ("17" for `e17`). |
| `channels` | `CoreDeps.chatChannels` (desktop and headless) | Slack, Discord, WhatsApp and Teams. Pairing is owner-only. WhatsApp and Teams need the cloud computer's public `/hooks/<platform>/<id>`. |
| `share` | `CoreDeps.share` (headless only), `agent.share.*`, `shares.*`, the public `/p/<key>` route on the headless gateway's edge | Share links: a page a bot showed, published once the person taps Share on the card, and then listed in Pages too. The key is the link (256 bits); pages stay in `<dataDir>/labib-shares/`. Strict CSP sandbox, noindex, «صُنع بلبيب» footer, 404 once expired or revoked. A bot shares and revokes only its own. `SHARE_LIMITS` in wire.ts holds every limit. hostd's `wakesFor` wakes a sleeping computer for `/p/<43 chars>` and shows a bilingual waiting page. Also a shared agent (`bots.share.*`, `kind: 'agent'`): name, description, face, instructions and skills only, a no-script page with Add to Labib (`labib://agent/add`) and the file; the receiver's core fetches only `https://*.c.labib.bot/p/<key>` with a 5 MB cap and adds it on Auto (desktop `AgentShareService`, phone `app/agent/`). Contract: `docs/contracts/share-links.md`. A link may ask for a password (`password.ts`: only its hash is kept; the visitor gets `lockedDocument`, which names nothing, and tries are limited) and may show a whole dashboard, drawn again at each visit without scripts (`dashboardPage.ts`, `dashboardCharts.ts`; `inSharedDashboard` says which cards). The person shares from the menus in Pages and the Dashboard (`features/share/ShareLinkDialog.tsx`). |
| `inspector` | `CoreDeps.inspector` | Off by default. Turn it on in Settings › About › Developer, then open it with Ctrl+Shift+D. Redacts by name, by value (`knownSecrets`) and by shape. |
| `mcp-apps` | `CoreDeps.mcpApps` and `edge` | MCP Apps (`io.modelcontextprotocol/ui`): the CSP the resource declares, plus a permission per app per chat. |
| `hibernate` | `labibBeforeStart` | After 2 h idle (`settings.rest.afterMinutes`), Labib quits into `labib-sleeper` (about 5.5 MB) and wakes on a routine, the gateway, Telegram, the relay or the tray. Linux only. Slack and Discord keep it awake. Test variables: `LABIB_HIBERNATE_AFTER_MS`, `LABIB_SLEEPER`. |
| `vm-client` | `createLabibVm` | The client for `labib-vmd`, with `fakeVmd.ts`. Not wired into the desktop app (see §2). |
| `doc-output` | The cloud computer's image (`/opt/labib/doc`), and `DOC_OUTPUT_INSTRUCTION` in `bots.ts` `CLOUD_PARAGRAPH` | `labib-doc`, plain Node with no packages: Markdown into DOCX, PDF, PPTX or one-file HTML, and `labib-doc read` (Word, PowerPoint, Excel into Markdown). Weavon is pinned in the Dockerfile and never patched; the add-on is Lua filters, `templates/labib.html` and an OOXML post-processor. A new file under `filters/`, `templates/` or `src/` must also be added to the Dockerfile's `COPY` lines. `read` refuses PDFs (Weavon reverses their Arabic). The golden test runs it all against the real Weavon. |
| `accounts` | `CoreDeps.accounts`, `accounts.*`; its page is `labib/packages/ui/src/accounts` | Several accounts of Claude Code, Codex and OpenCode (`ACCOUNT_AGENTS`), up to 20 each. The agent's own sign-in is account 1; every other one is a profile (`<agent>@<slug>`) with a folder of its own (`PROFILE_HOME_ENV`; for OpenCode `XDG_DATA_HOME` and `XDG_STATE_HOME`, `profileHomeEnv`). A chat moved to another account starts a fresh session that opens with the conversation. The pool is only for Claude Code and Codex (`POOL_AGENTS`): most OpenCode plans don't say how much is left. OpenCode's account 1 on free models counts as not signed in. |
| `file-access` | `FileAccessService` (desktop core), `CreateSessionOptions.folders` in agent-runtime, `checkDeliverablePath(p, botThread)` | An agent on this computer may use only its own folder, its working folder and the folders in `settings.fileAccess.folders` (Settings › Agent capabilities › Folders), for all agents or one. On Linux with bubblewrap each engine, terminal and command runs in a sandbox that hides the private places (`/home`, `/media`…) except those folders; elsewhere only Claude Code's and OpenCode's own rules and Labib's own checks apply, and Settings says so. Codex's own sandbox can't start inside it on Ubuntu (AppArmor blocks nested user namespaces). Not on the cloud computer. |
| `knowledge` | `CoreDeps.knowledge` (desktop `extractor: 'desktop'` in wiring, headless `'cloud'`), `agent.knowledge.*`, `knowledge.*`, `APPUBOT_KNOWLEDGE` | An agent's reference files: `node:sqlite` with FTS5 in `<dataDir>/knowledge.sqlite` (works in Electron 45's main and Node 22), text once per sha256 with a pointer row per agent. Arabic matching is light stemming in `normalize.ts` (measured against trigram in `test/arabicSearch.test.ts`). PDFs: `pdftotext` on the cloud only (GPL, never the AppImage); the desktop lists them as not searchable (pdf.js failed the golden test). The tools exist only for an agent with a reference file, and the core takes the agent from its token. |
| `photos` | `CoreDeps.photos` (wiring and headless), `photos.*`, `agent.photos.make`, `APPUBOT_PHOTOS`, `@labib/ui/photos` | Photos by API. Keys are Vault items (`LABIB_PHOTOS_OPENROUTER`, `LABIB_PHOTOS_MUSE`); settings only say `hasKey`. The day's count is `<dataDir>/photos-day.json`, taken before the request and given back when the service turned it down. The photo is written in the bot's `outbox/` and handed over by `files.sendToDevices`. Photos Codex and Antigravity make themselves come through `agent-runtime` `madePhotos.ts` instead. With no key in use, `host.ts` asks Labib's server (`labibServer`, `POST /v1/photos/make`, `labib/server/src/services/photos.ts`; contract §2.5.1b), counted by plan like voice minutes. What is left and buying more (photos, voice hours): `cloudAccount.extras` and `cloudAccount.buyExtra`, drawn by `@labib/ui/extras` in Settings › Billing and Photos, and by the website's `/account/#plan` (`labib/site/components/AccountParts.tsx`) |
| `brand` | The app, website, backend pages, emails, phone and extension | `SITE` (the domain setting), `APP`, `LABIB_TOKENS` (charcoal `#2e3136` and white; green only means it worked or is available), `webVars`. The logo is drawn from numbers in `scripts/make-mark.py` (the owner's picture is kept as `assets/logo/labib-logo-source.jpg`), which writes `labib-mark*.svg` and `src/logoSvg.ts` (`markSvg`, `markDarkSvg`, `LOGO_COLORS`). On dark it is reversed: a white tile with dark eyes; an app icon keeps the dark tile with a thin light edge. `scripts/make-icons.py` makes every icon, the app-icon looks and `trayPictures.ts`; `rebrand.mjs` copies them into the app. |

## 7. Voice

- **What people get (2026-12-30, `feat/tinyasr-everywhere`):** two hearing models (`VOICE_MODELS` in `packages/protocol/src/voiceModels.ts`), never named or picked: the language decides (`hearingModel`). `tinyasr` (70 MB) is the default, for Arabic, English and no picked language: it tells the two apart by itself (tinylid). `cohere-transcribe-2-nano` ("Nano", int4, 688 MB, sherpa-onnx's Cohere engine) is for the 12 other languages, and for everything on an iPhone. TinyASR downloads by itself when hearing is first needed; until it is there, a Nano downloaded before hears. No voice on the device: Labib's server speaks. The other models and the voices on the device (Supertonic, Kokoro, Nabra, Parakeet, Whisper and more) were deleted on 2026-12-28; a saved setting that names one falls back to the default (`tidyVoiceSettings`). Their downloaded folders are never deleted by themselves: the computer lists them in Settings › Storage, the phone counts them in Settings › Voice (`OLD_MODEL_DIRS`). A person's own speech providers (`services/voiceCloud*`, `@labib/ui` `voiceCloud`) are still in the code behind `VOICE_OFFER.providers` (false); no screen shows them.
  - Speaking: `voice.speak` → `services/voiceSpeech.ts` → Labib's server `POST /v1/voice/speak` (`labib/server/src/services/voice.ts`, `adapters/speech/gemini.ts`; contract §2.5.1). The key lives only in the server's environment. Minutes are counted per account there: a plan's hours a month (`plans.ts` `voiceHoursMonthly`, 2/5/10/20 by price), 15 free minutes once, then bought hours. A team's computer spends its team's plan hours (a `voice_usage` row by the team's id), then the minutes of the team's owner (`VoiceService.payerOfComputer`) (`voice_usage`, `voice_purchases`; `voice.allowance`, `voice.allowance.buy`, event `voice.allowance`).
  - Speed (2026-12-10, `fix/voice-speed`): a call's reading is streamed. The window asks `voice.speak` with a `stream` id; the core (`VoiceService.speakStreamed` → `voiceSpeech.readStream`) reads `POST /v1/voice/speak/stream` (lines of JSON) and sends each piece to the asking connection alone as `voice.speak.audio` (the gateway's `Watcher.send`, no seq); `Speaker` (`speech.ts`) plays from the first piece and sets each next one to start where the last ends. `voice.speak.stop` (the person talked over it) aborts the request: the server stops Gemini and counts what it had produced. The server keeps a Gemini session set up ahead (`GeminiSpeechProvider.warm`/`spare`: `/v1/voice/warm` from the core's `voice.warm`, and 45 s after each reading); one session still reads one turn. A server without the route (404) is asked for whole readings for 10 minutes. The phone still gets whole readings (`platform/voice.ts`), with the ready-ahead session. Each turn's line in the voice log: `timing quiet … heard … sent … first words … first piece … audio in … first sound`, and one `speech …` line per part with the computer's and the server's own times. The fake cloud can be as slow as a real voice (`cloud-fake.json` `voiceSlow`, `voiceStream`, `voiceSpare`).
  - Live calls (2026-12-10, item 83, `feat/voice-live-s2s`): a desktop call is speech to speech. The window (`features/voice/liveCall.ts` `LiveSession`) sends the microphone's 16 kHz PCM in 100 ms pieces as `voice.live.audio` and plays the `voice.live.event` audio (24 kHz) back to back in `livePlayer.ts`, dropping what's queued on `interrupted`. It needs no hearing model. The core's `VoiceLiveService` (`services/voiceLive.ts`) opens one WebSocket to the server's `/v1/voice/live` (`packages/client/src/voiceLive.ts`; contract §2.5.2; server `http/live.ts`, `adapters/speech/geminiLive.ts`, `VoiceService.live`), which relays Gemini 4 Live and counts the voice's audio. The instruction is the agent's persona and memory, never its saved secrets. The voice has one tool, `ask_agent` (`NON_BLOCKING`): the core runs a real chat turn in the voice thread (`ChatService.send` with a `preface`), the voice says a short line meanwhile, and the result goes back as a `toolResponse` with `scheduling: 'WHEN_IDLE'`. What was heard and said is written to the voice thread as messages; the voice's holding line and its reading of the agent's result are not written twice. Why a call can't start: the same `why` values as speaking. A computer without `voice.live.start` (`unknown_method`) gets the older turn-by-turn call (`Session` in `useVoiceConversation.ts`: the hearing model hears, `/voice/speak/stream` reads). Dictation hears on the device, and the core downloads no hearing model in the background for calls (`VoiceService.start`). The phone's call is unchanged. Mock preview: `?call=1`, `?live=work`. Never run against Google.
  - The pause that ends a turn (`endpoint.ts`, shared with the phone): 500 ms after a finished sentence (450 in English), 1500 after an open phrase (1300). Nano writes a finished Arabic sentence with its mark and an unfinished one without.
  - When speech can't be had the core answers `voice_unavailable` with `data.why` (`signed_out`, `allowance`, `unreachable`, `off`, `failed`). The window's `Speaker` emits `unspoken`, the call keeps going, and `CallCanvas` writes the whole reply with one line of why (`callCanvas.ts` `UnspokenItem`; the phone the same in `core/voice/{speaker,call,callCanvas}.ts`).
  - Live dictation (2026-12-30, `feat/live-dictation`): in Arabic and English the window hears by itself with TinyASR (`labib/packages/dictation`), whatever computer is on screen, so the web and cloud computers have dictation too. No protocol method and nothing native: TinyASR's own WebAssembly builds (`assets/`, their sha256 pinned in the tests) in two workers. One hears live; the other reads the same recording again with a wider search, and Done keeps that text unless it lost words or takes over 4 s (`finalText`, `SECOND_WAIT_MS`). About 120 MB of memory each, released a minute after the last dictation.
    - Models come from `raw.githubusercontent.com` at a pinned commit (`packs.ts`: 33 MB for Arabic, checked by sha256, kept in IndexedDB). Both windows' CSPs allow that host. What is said during the download is kept and heard after it.
    - `Dictation.tsx` `onLive` gives the words to `Composer.tsx`, which places them at the end of the draft (`placeNext`). Enter is Done and does not send; Escape throws them away; a group room's ↑ sends. The computer's voice host is the backup when live fails, and hears voice notes, Telegram and the other languages.
    - Measured here, words wrong: FLEURS Arabic 4.7% (Nano 3.8%), Saudi TV speech 26.3% (Nano 30.9%), English 6.7% (Nano 3.5%), Arabic mixed with English 38.5% (Nano 32.8%). TinyASR writes English words in Arabic letters inside Arabic speech.
  - Settings › Voice is `@labib/ui/SpeechSettings` (hearing, the language you speak, spoken minutes, add an hour). Mock preview: `?speech=ended|out|down`, `?call=text`.
  - Nano measured here (Ryzen AI 9 HX 370, 4 threads, sherpa-onnx 2.0.3, 100 FLEURS Arabic sentences): real-time factor 0.054, WER 10.2%, CER 1.7%, about 1.4 GB of memory. Not tried on a phone (the APK's sherpa-onnx is 2.0.0).
- **Pinned files:** `voiceModelFiles.ts` pins the Hugging Face revision and a sha256 for every file.
  - A placeholder revision makes the pin test fail. That is on purpose.
- **Desktop and cloud computer:** downloads in `voiceModels.ts`, and a forked voice host that hears (`voiceHostCore.ts`). Idle voice processes exit after 30 s.
  - TinyASR runs there as WebAssembly (`@labib/dictation/recording`; the two `tinyasr*.wasm` lie beside the host), so it needs no native addon: a cloud computer hears too (`apps/headless/scripts/voiceHost.mjs` packs `voiceHost.cjs`; it needs a new image). Nano needs sherpa-onnx's addon, which a cloud computer has not.
  - The host (`src/main/voiceHost.ts`) is built on its own by `apps/desktop/scripts/voiceHost.mjs` (a plugin of main's build) into one self-contained `out/main/voiceHost.js`, in `app.asar.unpacked` with its two wasm files. The build fails if it requires anything but Node's own modules; `voiceHostBundle.test.ts` starts it alone in a folder. Built as a second input of main (until 2026-12-09), Rolldown (Vite 8) made it `require("./index.js")`, so packaged voice died from 2026.1203.4 to 1208.2.
- **Phone:** `labib/mobile/src/core/voice/` (`phoneModels.ts`, `phonePack.ts`) and the native module `modules/labib-voice`. It only hears, with a model downloaded after install; the APK carries none. Android: TinyASR (`Tiny.kt`, `TinyNative.kt`; our 1 MB library in `android/tinyasr`, rebuilt with its `build.sh`, checked in for arm64-v8a and x86_64), sherpa-onnx for Nano. iPhone: Nano in Core ML only. Replies are read by the server, through the paired computer.
  - Dictation on Android is live (`liveDictation.ts`): it starts in Labib's language, asks which is spoken after 3 s and 5 s later, begins again with the same sound when it was the other one, and keeps a second, wider reading at the end. A call hears phrase by phrase.
  - No espeak-ng or piper-phonemize in the APK (owner's decision, 2026-12-01, Jadawel 1171 #37).
  - Guards: `checkNoEspeak` in `modules/labib-voice/android/build.gradle` fails the build on a JNI library with espeak-ng's functions; `src/core/voice/noEspeak.test.ts` checks the sources.
- **Benchmarks:** `scripts/voice-latency.mjs`.
- **The voice conversation (wave 4):** a call talks in the agent's own voice thread (`Thread.voice`, made once by `threads.voice`), never in its chat. `currentChat` and `botThreads` pass it by, `markActive`/`chat.send` never make it current, it keeps `lastActiveAt` 0 (older apps never open it) and gets no opening line. Desktop: the chat header's tabs (`features/chat/ChatTabs.tsx`, `conversationTab.ts`; the store's `chatTabs`, its entry `VOICE` since wave 5, see §4): Home is the chat and can't close; Conversation shows the call (`VoiceView`) or, with none on, the thread's history and a start button; closing it ends the call (`voiceCallOffScreen`), Home on screen keeps it on. The panel's Threads tab has a Voice conversation row that reopens it. The menu bar call and the phone's call (`callThreadFor`) use the same thread; the phone's call screen opens it in the chat screen (its Conversation button). When a call ends (desktop `Session.end` → `noteCallEnded`, phone `endCall`), `threads.callEnded` runs the chat's remember step (`ChatService.leave` → `saveMemoryFrom`) on the voice thread: after its turns, only when it had turns since the last save. A computer from before has no `threads.voice` (`unknown_method`): the call runs in the chat as it did.

## 8. Cloud: backend, relay, hosts, cloud computer

| Piece | Code | Runs at |
|---|---|---|
| Backend `labib-api` and its worker | `labib/server`, built from `Dockerfile.server` | CranL, `run.labib.bot` |
| Relay `labib-relay` | `labib/relay`, built from `Dockerfile.relay` | CranL, `relay.labib.bot`. **One instance only**, because its rooms live in memory |
| Database | Postgres 17, `labib-db` | CranL, internal |
| `labib-hostd` | `labib/hostd`, built from `Dockerfile.hostd`, with `deploy/` | Oracle in Riyadh, `oci1.labib.bot`, and Hostinger `76.13.5.113`, `host1.labib.bot` (settings in `/srv/labib/hostd.env` on each) |
| Cloud computers | `labib/images/computer` plus `apps/headless` | Containers `lc-<id>`: at `<id>.oci1.c.labib.bot` on `oci1`, at `<id>.c.labib.bot` on `host1` (one at a time within its memory) |

**Backend** (`labib/server`):
- Built with Hono, zod and `pg`, run through `tsx` with no build step. All routes are in `src/http/app.ts` (`/v1/*` plus HTML pages). The contract is `docs/contracts/backend-api.md`.
- Adapters are chosen by setting:
  - `COMPUTE_PROVIDER=host|cranl|fake`, with `COMPUTE_HOSTS` listing the hosts.
  - `PAYMENT_PROVIDER=edfapay|fake`.
  - `OTP_SENDER=email|dev|none`. Live, codes go out by email through SNDR (`adapters/messaging/sndr.ts`). There is no SMS.
- Tables are created at startup (`CREATE TABLE IF NOT EXISTS`); there are no migration files.
- Local run: `cp .env.example .env`, then either set `MEMORY_DB=1` or point at a Postgres, then `pnpm --filter @labib/server dev`. Sign-in codes are printed in the log.
- The EdfaPay and CranL adapters have never been run against the live services.
- The operator panel is on the website: `labib/site/components/pages/AdminConsole.tsx` and `AdminRecords.tsx`, at `https://labib.bot/admin/` and `/en/admin/`. Its API is `src/panel` (`api.ts` for the routes under `/v1/admin`, `service.ts`, `moves.ts`, `totp.ts`). It is off unless `PANEL_OPERATORS` is set. An operator is an account session, an email on that list and a TOTP code (`panel-enrol` command); one without an authenticator is refused. Every change is written to `panel_audit`. The old address, `/panel` on the backend, leads there (`routes.ts`).
- Operations in the panel (complaints, disputes, incidents, suppliers, invoices, leads, staff, refunds, notices, reports): `labib/server/src/ops`, screens in `labib/site/components/ops`. A person's report from the app is `cloudAccount.report` to `POST /v1/support/reports` (`features/support/ReportDialog.tsx`).
- The test checkout page works only with fake payments, outside production, and for `TEST_CHECKOUT_EMAILS`.

**Relay:**
- Computers connect on `WS /host` and phones on `WS /join/<room>`.
- When a phone joins an empty room, the relay asks the backend to wake the computer.
- `BACKEND_TOKEN` must equal the server's `RELAY_TOKEN`.

**hostd:**
- A narrow API for create, start, pause, stop, delete, resize, rebuild and backup (keeping the last 7).
- It reaches Docker only through `docker-socket-proxy`.
- A watchdog stops computers when the host has less than 800 MB free.
- `labib-nginx-sync` issues an HTTP-01 certificate for each computer. Namecheap's API is deliberately off.

**Headless** (`apps/headless`):
- `/control/*` is the API the backend calls; it checks a token. The screen comes over RFB from Xvnc, or from voxl at `/screen/`.
- `agentUser.ts` (loaded first, through `agentGuard.ts`) runs every child process as `labib`, with no capabilities and `no-new-privs`.
- The core runs as `labib-core` with six capabilities. Its data is in `/data/core` (mode 0700) and agent homes are in `/data/home/.labib`.
- On a company's computer each person's agents run as a system user of their own, `labib-p000` to `labib-p199` (uid 4000 to 4199, `setup.sh`). `apps/headless/src/people.ts` keeps who has which (`people.json` in the core's system folder), closes their home and their agents' folders to the others, and refuses links that lead out of them (`guardLinks`, under `node:fs` itself). The core says whose a program is with `LoginEnv.personEnv`; a program in a person's home without it is refused. A new place that starts a program for a bot must pass `logins.loginEnv(scope)` or `logins.personEnv(scope)`, and a path a bot names must go through `fileAccess.checkHandOver`. Tests on a real Linux: `LABIB_HEADLESS_DOCKER=1`, `people.docker.test.ts`.
- A company's computer has one shared screen, its admins' only: the backend's `POST /v1/teams/:id/computer/desktop`, the core's `SHARED_SCREEN_METHODS` (`handlers.ts`) and the app's `features/cloud/screenAccess.ts` all keep an employee out. Inside the machine the display, Xvnc and voxl are closed to every user but `labib` and the core (`labib-computer` `desktop_start`).
- `scripts/pack.mjs` bundles it into `/opt/labib/headless`.
- Run the Docker tests with `LABIB_HEADLESS_DOCKER=1`.
- Antigravity on a cloud computer: its home folder (mode 0700) is handed to the agents' user (`RuntimeOptions.own`), it is told of it by `--gemini-dir`, and it signs in with a link and a pasted code (`acp --login`). Needs a computer image from after 2026-12-27.

**Image** (`labib/images/computer`):
- Debian trixie, Xfce on TigerVNC, Chromium, Arabic fonts and voxl. Build with `docker build -f labib/images/computer/Dockerfile .`; `--build-arg WITH_VOXL=0` skips the slow voxl step.
- The published port is `COMPUTER_PORT=7443`, despite the `EXPOSE` line.

**Before any outside tester** (DEV-PLAN §3, stage F): gVisor on every host, a real OTP sender, the test checkout closed, and `NODE_ENV=production`.

## 9. Local computer (`labib/vmd`)

- **Crates:** `labib-vm-guest` (static musl), `labib-vm` (the `Hypervisor` trait over Cloud Hypervisor/KVM, Virtualization.framework through `macos/labib-vz`, Hyper-V, and a fake), `labib-vmd` (JSON-RPC over stdio, one line each, at most 1 MiB) and `labib-sleeper`.
- **Toolchain:** Rust edition 2024 with `rust-version` 1.85. Write code without let-chains.
- **Building:** `build.sh` stages `dist/lib/labib/`, which is gitignored. The AppImage picks up whatever is there.
- **Tools:** `fetch-vm-tools.sh` pins cloud-hypervisor v54.1 and `CLOUDHV.fd` by sha256.
- **The door:** the VM asks before it reaches the network (`door.request`, then `door.decide`). A request nobody answers is refused after 120 s.
- **Machine checks:** `/dev/kvm` exists on the owner's machine (through an ACL). macOS and Windows are checked only in `labib-platforms.yml`.

## 10. Phone (`labib/mobile`)

- **Platform:** Expo SDK 58 with expo-router. The package is `sa.labib.app` and the link scheme is `labib://`.
- **What it does:** it is a screen onto a computer. It pairs by QR or with `labib://pair`, then shows chats, rooms, approvals, the team, the Marketplace and calls over the end-to-end channel.
- **First run with an account:** `app/welcome.tsx` offers two ways in, and `app/start.tsx` does the rest: sign in, plans, payment page, setting up, opening. What it shows is worked out in `src/core/cloudStart.ts` (the web version's rules, `@labib/ui` `webScreen`); `src/core/cloudAccount.ts` talks to the backend. The browser comes back through `labib://cloud/...` (`app/cloud/`). A team just bought opens `app/team-invite.tsx` once, which Settings › Account also leads to.
- **Plans, on every screen:** the switch says Individuals | Businesses (أفراد | أعمال) with one line that changes with it, from `@labib/ui` `paywallKindWords`/`paywallKindLine` (the site has the same words in `lib/strings.ts`). Business plans mark the smallest one that takes everybody (`labibPaywallView`), show how a team starts (`teamStartSteps`), and the site's buttons open `/app/?plans=business&people=N` (`features/cloud/siteChoice.ts`).
- **Strings:**
  - The interface text is in `src/core/strings.ts`, `startStrings.ts`, `teamStrings.ts` and `voiceStrings.ts`.
  - `locales/*.json` holds only the iOS permission strings.
  - The tab bar sets its own direction. Other screens pick up Android's mirroring only at the next launch.
- **Demo:** `pnpm -C labib/mobile demo` runs a real core with a fake agent.
- **APK:**
  - Run `expo prebuild`, then `./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a`. The APK is signed with the debug key.
  - `scripts/build-android.sh` builds a debug APK.
  - `android/` and `ios/` are generated and gitignored.
- **Usual pattern:** most phone features mirror a desktop feature in the same round of work, and the commits are titled "Phone: …".

## 11. Site and legal

- **Site:** `labib/site` is static. Arabic is `index.html` and English is `en/`.
- **Legal pages:** `build-legal.mjs` renders `docs/legal/*.md` into `legal/*.html`. The pages are drafts awaiting a lawyer's review.

## 12. Tooling and CI

**Root scripts:**
- `pnpm check` assumes macOS, because it needs `swift`. On Linux, run CI's sequence instead (AGENTS.md, step 4).

**`scripts/`:**
- `rpc.mjs` calls one gateway method using the `APPUBOT_DEV_INFO` file.
- `e2e-smoke.mjs` pairs and chats with a running app.
- `launch-smoke.mjs` smoke-tests a built app (use `xvfb-run` on Linux).
- `cu-bench.mjs` and `voice-latency.mjs` are benchmarks.
- `free-models.mjs` writes the owner's current choice of free model into the built-in list. Run it by hand before a release's commit is pinned (skill `release-check`, step 1). Without internet it changes nothing and doesn't fail.
- `stamp-version.mjs` and `version-policy.mjs` still point at AppuBot's release repo. Treat any change there as a decision for the owner.

**`labib/scripts/`:**
- `rebrand.mjs` changes only what a person sees. Run it after every upstream merge; `--check` verifies the result.
- `upstream-guard.mjs` compares the tree with `refs/heads/upstream`, or with `LABIB_UPSTREAM_REF` when set.
- `build-appimage.sh [--local] <version>` builds in Docker, or locally with `--local`. Versions look like `YYYY.MMDD.n`.

**Workflows:**
- `labib-ci.yml` (Linux, on every pull request and on pushes to `main`; a push whose content a pull request already passed with is not tested again, so merge after the checks pass) and `labib-platforms.yml` (macOS and Windows, only when `labib/vmd/**` changes).
- AppuBot's own workflows sit in the same folder but are disabled on GitHub.

## 13. Tests

**Desktop:**
- `apps/desktop/vitest.config.ts` uses a Node environment with a 20 s timeout.
- It collects tests from `src/main/core/**`, `src/main/electron/**` and `src/renderer/src/{lib,components,features}/**`. A test placed anywhere else is silently never run.
- Labib's tests in the core go in `core/services/labib.test.ts` or a new `*.test.ts` registered in `UPSTREAM.md`.

**Usual core test:**
1. Make a temp dir.
2. Call `createCore({paths, bridgePath: '/nonexistent', runtime: h => new FakeRuntime(h)})`.
3. Connect a real `GatewayClient` over `ws` (see `gateway.test.ts`).

**Fakes:**
- `core/testing/fakeRuntime.ts`, `core/testing/fakeRelay.ts`, `core/testing/channelPhone.ts`, `services/cloudFake.ts` and `services/fixtures/`.
- Elsewhere: `labib/hostd/test/fakeDocker.ts`, the server's fake adapters, and `vm-client`'s `fakeVmd.ts`.

**Opt-in suites:**
- `LABIB_HOSTD_DOCKER=1` and `LABIB_HEADLESS_DOCKER=1` run against real Docker.
- `DATABASE_URL` runs the server's Postgres e2e tests.

**Baseline:**
- `docs/BASELINE.md` lists 3 failures that come from the build environment and predate Labib.
- Last full run (`builds/2026-11-30-b52731b/REPORT.md`): typecheck 28 of 28 tasks, desktop 1660 passed.
