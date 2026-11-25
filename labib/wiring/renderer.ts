/**
 * Labib's one seam in the desktop app's window (docs/PLAN.md, section 8.4): Labib's pages (Hire a team, the Office
 * manager, the Computer), their menu entries and the components Labib draws in place of AppuBot's (the avatar).
 * apps/desktop/src/renderer/src/App.tsx calls this with one `// LABIB:` line (registered in docs/UPSTREAM.md once
 * it is added).
 *
 * Empty in phase 0.
 */
export interface LabibRendererSlots {
  /** extra pages, by route */
  routes: Record<string, never>;
}

export function labibRendererSlots(): LabibRendererSlots {
  return { routes: {} };
}
