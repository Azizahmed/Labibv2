/**
 * Labib's one seam in the desktop app's main process (docs/PLAN.md, section 8.4).
 *
 * AppuBot's core takes its parts from outside (`CoreDeps`, apps/desktop/src/main/core/context.ts). Labib adds its own
 * here instead of editing AppuBot's files: the Office manager (`office`, phase 4), and later the VM computer
 * (`computerBackends`, phase 7), the backend address (`cloudBackendUrl`, phase 5), the relay (`connect`, phase 5).
 * apps/desktop/src/main/index.ts spreads this into `createCore` with one `// LABIB:` line (registered in
 * docs/UPSTREAM.md).
 */
import { createOfficeHost, type OfficeCore, type OfficeHostApi } from '@labib/office-mcp';

export interface LabibMainOverrides {
  /** the thin backend's address (`CoreDeps.cloudBackendUrl`), once phase 5 has one */
  cloudBackendUrl?: string;
  /** the Office manager's host (`CoreDeps.office`): its built-in bot, its tools, its audit */
  office?: (ctx: OfficeCore) => OfficeHostApi;
}

export function labibMainOverrides(): LabibMainOverrides {
  return {
    office: (ctx) => createOfficeHost(ctx),
  };
}
