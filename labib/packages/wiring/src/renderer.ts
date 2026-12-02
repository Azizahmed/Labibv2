/**
 * Labib's one seam in the desktop app's window (docs/PLAN.md, section 8.4): Labib's look (its colours and Arabic
 * font, loaded after AppuBot's CSS), its strings, its pages (Hire a team now; later the Office manager and the Computer),
 * and the components Labib draws in place of AppuBot's (the avatar: `BotAvatar.tsx` re-exports `@labib/ui`).
 * apps/desktop/src/renderer/src/main.tsx imports `@labib/wiring/renderer` with one `// LABIB:` line (registered in docs/UPSTREAM.md).
 */
import '@labib/brand/theme.css';
// the Labib theme (Settings › Appearance › Theme): its rules apply only under html[data-labib-theme="labib"]
import '@labib/brand/labib-theme.css';
import { installTranslations } from '@labib/ui/i18n';
import { mountHire } from '@labib/ui/mount';
import { applyLabibTheme } from '@labib/ui/theme';

// Labib's English and Arabic strings join AppuBot's `t()`, and the Hire a team overlay gets its root (it opens from the
// sidebar's button: apps/desktop/src/renderer/src/components/layout/Sidebar.tsx)
installTranslations();
mountHire();
// the look this device chose, painted before the window's first frame (main.tsx imports this before it renders)
applyLabibTheme();

export interface LabibRendererSlots {
  /** extra pages, by route */
  routes: Record<string, never>;
}

export function labibRendererSlots(): LabibRendererSlots {
  return { routes: {} };
}
