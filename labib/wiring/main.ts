/**
 * Labib's one seam in the desktop app's main process (docs/PLAN.md, section 8.4).
 *
 * AppuBot's core takes its parts from outside (`CoreDeps`, apps/desktop/src/main/core/context.ts). Labib adds its own
 * here instead of editing AppuBot's files: the VM computer (`computerBackends`, phase 7), the backend address
 * (`cloudBackendUrl`, phase 5), the relay (`connect`, phase 5). apps/desktop/src/main/index.ts calls this with one
 * `// LABIB:` line (registered in docs/UPSTREAM.md once it is added, phase 1).
 *
 * Empty in phase 0: it returns no overrides, so the app runs exactly as AppuBot does.
 */
export interface LabibMainOverrides {
  /** the thin backend's address (`CoreDeps.cloudBackendUrl`), once phase 5 has one */
  cloudBackendUrl?: string;
}

export function labibMainOverrides(): LabibMainOverrides {
  return {};
}
