/**
 * Labib's one seam in the desktop app's window (docs/PLAN.md, section 8.4): Labib's look (its colours and Arabic
 * font, loaded after AppuBot's CSS), and later its pages (Hire a team, the Office manager, the Computer), their menu
 * entries and the components Labib draws in place of AppuBot's (the avatar).
 * apps/desktop/src/renderer/src/main.tsx imports `@labib/wiring/renderer` with one `// LABIB:` line (registered in docs/UPSTREAM.md).
 */
import '@labib/brand/theme.css';

export interface LabibRendererSlots {
  /** extra pages, by route */
  routes: Record<string, never>;
}

export function labibRendererSlots(): LabibRendererSlots {
  return { routes: {} };
}
