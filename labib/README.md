# labib/

Everything that is Labib's own lives here (docs/PLAN.md, section 8). The rest of the repository is AppuBot
(https://github.com/sarthakguptadev/AppuBot, Apache-2.0), changed as little as possible; every change to its
files is listed in docs/UPSTREAM.md and checked by `node labib/scripts/upstream-guard.mjs`.

| Folder | What |
|---|---|
| `packages/brand` | the logo, colours, the app's identity and the one site root (`labib.azoz.cloud` during the trial) |
| `packages/avatar` | the agents' faces: a TypeScript port of the Rust `labib-avatar` (catalogue, derive, SVG, live state, pick, line, studio), `LabibAvatar` for React and `avatarForBot`; held to the Rust output by fixtures (MIT AND Apache-2.0, see its NOTICE) |
| `packages/catalogue` | the "Hire a team" catalogue (30 skills, 12 starters, 12 teams, copied from Labib (Rust)), its `@@@` reader, the mapping to AppuBot's gateway and the new-agent page's state |
| `packages/ui` | `@labib/ui`: Labib's pieces of the window: the bot's face (`BotAvatar`, which AppuBot's `components/ui/BotAvatar.tsx` re-exports), the face picker (studio operations and "Surprise me"), the Hire a team gallery and the new-agent page (the catalogue bundled as text), and Labib's English and Arabic strings for `t()` |
| `packages/wiring` | `@labib/wiring`: the two seams. `renderer` (imported once from apps/desktop/src/renderer/src/main.tsx: Labib's theme and strings, the Hire a team overlay) and `main` (the main process, empty so far) |
| `scripts/rebrand.mjs` | the repeatable rebrand of what a person sees (`--check` verifies it) |
| `scripts/upstream-guard.mjs` | the edit budget: fails on any unregistered change to AppuBot's files |
