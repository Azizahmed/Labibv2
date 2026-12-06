---
name: labib-feature
description: Add a Labib capability the way the existing ones are built: a package in labib/packages, a host injected through CoreDeps, a protocol method with role checks, bot tools on the MCP bridge, and the window's pieces in @labib/ui.
---

# Adding a Labib capability

The pattern used by genui, learning, inspector, mcp-apps, webmcp and channels is: **the core asks a host, and never imports Labib code.**

## Steps

1. **Package.** Create `labib/packages/<name>`: private ESM, `main: ./src/index.ts`, vitest, and a `typecheck` script. Copy the shape of `labib/packages/learning` (`package.json`, `tsconfig.json`). Split exports by runtime: `.` holds pure code, `./host` holds the Node core side, and `./electron` holds the Electron-only side, imported dynamically. Run `pnpm install` so the workspace picks the package up. **Done when** `pnpm --filter @labib/<name> typecheck` passes.

2. **Host seam in the core.** This is AppuBot's file, so use `skills/upstream-edit`.
   - In `apps/desktop/src/main/core/context.ts`, add an interface `<Name>Host`, an optional `CoreDeps.<name>?: (ctx) => <Name>Host`, and an optional `Services.<name>?`.
   - In `core/app.ts` `start()`, add one line: `s.<name> = deps.<name>?.(ctx)`. If the host has timers, also add `s.<name>?.stop()` in `stop()`.

   **Done when** the core compiles with the host absent, and nothing changes when it is absent.

3. **Wire it.** Add the field to `LabibMainOverrides` in `labib/packages/wiring/src/main.ts`. Decide whether headless gets it too (`apps/headless/src/deps.ts`): a feature that needs Electron or a window stays desktop-only. **Done when** the override is set.

4. **Protocol method**, if the window, a phone or a bot calls it.
   - Add the schema in `packages/protocol/src/wire.ts` `Methods`.
   - Add the handler in `core/handlers.ts`. It throws `RpcError('unavailable')` when the host is missing; see `learningOf`.
   - Add the role rules in `checkRole`, `AGENT_ALLOWED` and `LIMITED_ALLOWED`. Decide deliberately what a paired phone (`full`) and a bot (`agent`) may do, and default to deny.
   - Add the mock reply in `apps/desktop/src/renderer/src/dev/mockHandlers.ts`.

   **Done when** typecheck passes and a test proves each role's allow or deny.

5. **Bot tools**, if bots use the feature. Add a `register<Name>Tools` in the package's `./bridge` export, and call it once from `packages/mcp-bridge/src/bridge.ts` (register the change). If the tools belong to one bot only, follow `office-mcp`: run a separate MCP server, attach it in `chat.ts` `openSession` for that bot's sessions only, and check the bot id **in the core handler**. Rebuild the bridge. **Done when** a bot session lists the tools, and a bot that shouldn't have them is refused in the core.

6. **Window and phone.**
   - Put the components in `@labib/ui/<name>` and import them at one point in AppuBot's file.
   - Write the strings in English and Arabic (`skills/bilingual-ui`).
   - If the phone has the matching screen, mirror it in `labib/mobile` within the same round of work.
   - Data shown on a phone or in Telegram needs a text version.

   **Done when** both languages render and the mock preview shows the feature.

7. **Docs.** Add a row to the table in `labib/README.md`, and update `MAP.md` §6. Add a contract in `docs/contracts/` if other programs speak to the feature. **Done when** a new reader can find the feature from the README.

## Safety rules for every feature

- Secrets never reach a log, the inspector, the audit, a learned lesson or a reply. Use the existing redaction (`knownSecrets`, `redact`).
- Anything that acts for the person in a new way, or opens a new site or app, asks first with a card. Only the person can answer it, in every approval mode.
- When a bot can trigger a new path to data, test it as a hostile bot would use it.
