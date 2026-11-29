# labib/

Everything that is Labib's own lives here (docs/PLAN.md, section 8). The rest of the repository is AppuBot
(https://github.com/sarthakguptadev/AppuBot, Apache-2.0), changed as little as possible; every change to its
files is listed in docs/UPSTREAM.md and checked by `node labib/scripts/upstream-guard.mjs`.

| Folder | What |
|---|---|
| `packages/brand` | the logo, colours, the app's identity and the one site root (`labib.azoz.cloud` during the trial) |
| `packages/avatar` | the agents' faces: a TypeScript port of the Rust `labib-avatar` (catalogue, derive, SVG, live state, pick, line, studio), `LabibAvatar` for React and `avatarForBot`; held to the Rust output by fixtures (MIT AND Apache-2.0, see its NOTICE) |
| `packages/catalogue` | the "Hire a team" catalogue (30 skills, 12 starters, 12 teams, copied from Labib (Rust)), its `@@@` reader, the mapping to AppuBot's gateway and the new-agent page's state |
| `packages/office-mcp` | `@labib/office-mcp`: the Office manager (phase 4): its built-in bot, its tools as an MCP server (`dist/office-mcp.mjs`), the host that answers them, the audit; see docs/contracts/office-manager.md |
| `packages/webmcp` | `@labib/webmcp`: WebMCP. A bot opens a web page in a Labib browser window the user sees (its own session, `persist:labib-web`) and uses the tools the page offers (`document.modelContext`, Chromium's own behind the `WebMCP` Blink feature, and the explainer's `navigator.modelContext`, given by the window's preload) instead of clicking through it: `web_open`, `web_tools`, `web_call` (input checked against the tool's schema, the first call on a site in a chat asks the user) and `web_close` on AppuBot's bridge (`./bridge`), the host the core runs for `agent.web` (no Electron), and the windows (`./electron`) |
| `packages/ui` | `@labib/ui`: Labib's pieces of the window: the bot's face (`BotAvatar`, which AppuBot's `components/ui/BotAvatar.tsx` re-exports), the face picker (studio operations and "Surprise me"), the Hire a team gallery and the new-agent page (the catalogue bundled as text), and Labib's English and Arabic strings for `t()` |
| `packages/wiring` | `@labib/wiring`: the two seams. `renderer` (imported once from apps/desktop/src/renderer/src/main.tsx: Labib's theme and strings, the Hire a team overlay) and `main` (the main process: the Office manager's host, and `createLabibVm` + `labibMainOverrides` give the computer to AppuBot's core) |
| `mobile` | `@labib/mobile`: the phone app (Expo, React Native; phase 9). A screen for a computer: pairs by QR, then bots, chats, approvals and groups over the end-to-end encrypted channel, built on AppuBot's shared `protocol`, `client` and `chat-core` packages. See its README for running it and for what the owner must do to reach the stores |
| `scripts/rebrand.mjs` | the repeatable rebrand of what a person sees (`--check` verifies it) |
| `server` | the thin backend (`@labib/server`): accounts, EdfaPay billing, CranL computers, teams; its contract is `docs/contracts/backend-api.md` |
| `vmd/` | `labib-vmd`, the Rust sidecar that runs the agents' computer (a private VM): JSON-RPC over stdio, Hypervisor trait, Cloud Hypervisor on Linux, a fake for tests (phase 7) |
| `packages/vm-client` | `@labib/vm-client`: the TypeScript client of `labib-vmd`, `VmService`, `VmBackend` (AppuBot's `ComputerBackend`) and the live-view `ScreenSource` (phase 7) |
| `relay` | Labib Connect's relay (`@labib/relay`): copies the end-to-end encrypted channel between a phone and its computer without reading it; asks the backend to wake a paused cloud computer when a phone joins an empty room |
| `../apps/headless` | `@labib/headless`: AppuBot's core without Electron on the cloud computer: the `/control/*` API for the backend, heartbeats, the screen (RFB to Xvnc), agents installed on demand; packed by `scripts/pack.mjs` into `/opt/labib/headless` |
| `images/computer` | the cloud computer's image: `setup.sh`, the start script, the Dockerfile (builds `apps/headless` into `/opt/labib/headless`) |
| `scripts/upstream-guard.mjs` | the edit budget: fails on any unregistered change to AppuBot's files |
