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
| `packages/wiring` | `@labib/wiring`: the two seams. `renderer` (imported once from apps/desktop/src/renderer/src/main.tsx: Labib's theme, later its pages) and `main` (the main process: hands `createCore` the Office manager) |
| `scripts/rebrand.mjs` | the repeatable rebrand of what a person sees (`--check` verifies it) |
| `scripts/upstream-guard.mjs` | the edit budget: fails on any unregistered change to AppuBot's files |
