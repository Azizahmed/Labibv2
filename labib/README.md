# labib/

Everything that is Labib's own lives here (docs/PLAN.md, section 8). The rest of the repository is AppuBot
(https://github.com/sarthakguptadev/AppuBot, Apache-2.0), changed as little as possible; every change to its
files is listed in docs/UPSTREAM.md and checked by `node labib/scripts/upstream-guard.mjs`.

| Folder | What |
|---|---|
| `packages/brand` | the logo, colours, the app's identity and the one site root (`labib.azoz.cloud` during the trial) |
| `vmd/` | `labib-vmd`, the Rust sidecar that runs the agents' computer (a private VM): JSON-RPC over stdio, Hypervisor trait, Cloud Hypervisor on Linux, a fake for tests (phase 7) |
| `packages/vm-client` | `@labib/vm-client`: the TypeScript client of `labib-vmd`, `VmService`, `VmBackend` (AppuBot's `ComputerBackend`) and the live-view `ScreenSource` (phase 7) |
| `wiring/main.ts` | the one seam in the main process (empty unless `createLabibVm` is passed in; phase 7 adds the computer) |
| `wiring/renderer.ts` | the one seam in the window (empty in phase 0) |
| `scripts/upstream-guard.mjs` | the edit budget: fails on any unregistered change to AppuBot's files |
