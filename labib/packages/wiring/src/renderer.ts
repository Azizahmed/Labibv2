/**
 * Labib's one seam in the desktop app's window (docs/PLAN.md, section 8.4): Labib's Arabic
 * font (loaded after AppuBot's CSS), its strings, its pages (Hire a team now; later the Office manager and the Computer),
 * and the components Labib draws in place of AppuBot's (the avatar: `BotAvatar.tsx` re-exports `@labib/ui`).
 * apps/desktop/src/renderer/src/main.tsx imports `@labib/wiring/renderer` with one `// LABIB:` line (registered in docs/UPSTREAM.md).
 */
import '@labib/brand/theme.css';
// selectable system fonts (Settings › Appearance › Font): loaded after theme.css so the chosen font wins
import '@labib/brand/fonts.css';
import { installTranslations } from '@labib/ui/i18n';
import { mountHire } from '@labib/ui/mount';
import { applyLabibFont } from '@labib/ui/theme';
import { watchTitleBar } from '@labib/ui/titleBar';
import { watchWindowLanguage } from '@labib/ui/chatWords';

// Labib's English and Arabic strings join AppuBot's `t()`, and the Hire a team overlay gets its root (it opens from the
// sidebar's button: apps/desktop/src/renderer/src/components/layout/Sidebar.tsx)
installTranslations();
mountHire();
// the font this device chose, painted before the window's first frame (main.tsx imports this before it renders)
applyLabibFont();
// Windows and Linux: the window buttons sit on the colour painted under them and in its ink, in every theme and scheme,
// and follow every change at once (macOS draws its traffic lights on the glass; a browser preview has no buttons)
startTitleBar();
// the window's language, for what main says by itself (a bot's question as a system notification)
startLanguage();

function startLanguage(): void {
  const send = (globalThis as { appubot?: { language?: (lang: string) => void } }).appubot?.language;
  if (!send) return;
  watchWindowLanguage(send);
}

function startTitleBar(): void {
  const bridge = (globalThis as { appubot?: { platform?: string; titleBar?: (c: { color: string; symbolColor: string; dark: boolean }) => void } }).appubot;
  const send = bridge?.titleBar;
  // the menu bar's call bar is a window of its own with no buttons
  if (!send || bridge.platform === 'darwin' || typeof document === 'undefined' || new URLSearchParams(location.search).get('view') === 'voicebar') return;
  // with <body> there to watch: React mounting the page under it is a change, which reads the corner again
  const start = () => { watchTitleBar((c) => send(c)); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}

export interface LabibRendererSlots {
  /** extra pages, by route */
  routes: Record<string, never>;
}

export function labibRendererSlots(): LabibRendererSlots {
  return { routes: {} };
}
