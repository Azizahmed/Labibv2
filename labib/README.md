# labib/

Everything that is Labib's own lives here (docs/PLAN.md, section 8). The rest of the repository is AppuBot
(https://github.com/sarthakguptadev/AppuBot, Apache-2.0), changed as little as possible; every change to its
files is listed in docs/UPSTREAM.md and checked by `node labib/scripts/upstream-guard.mjs`.

| Folder | What |
|---|---|
| `packages/brand` | the logo, colours, the app's identity and the one site root (`labib.azoz.cloud` during the trial) |
| `wiring/main.ts` | the one seam in the main process (empty in phase 0) |
| `wiring/renderer.ts` | the one seam in the window (empty in phase 0) |
| `server` | the thin backend (`@labib/server`): accounts, EdfaPay billing, CranL computers, teams; its contract is `docs/contracts/backend-api.md` |
| `scripts/upstream-guard.mjs` | the edit budget: fails on any unregistered change to AppuBot's files |
