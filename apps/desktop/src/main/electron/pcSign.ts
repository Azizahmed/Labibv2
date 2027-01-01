/**
 * LABIB: the sign on the person's screen while an agent in the cloud uses this computer (core/services/pcControl.ts): a
 * small bar at the top of the main display with the agent's name and a Stop button, over every window until the agent is
 * done. It takes no focus, so the app the person or the agent is in stays in front, and it is kept out of screenshots
 * (Linux has no such thing). The page is a plain document with no script of its own and no bridge: Stop is a link, and
 * the window hears where it points.
 */
import { BrowserWindow, screen } from 'electron';
import { onWindowLanguage, pcSignWords } from '@labib/ui/chatWordsCore';
import { PC_SIGN_TITLE } from '../core/services/agentCursor';
import type { PcSignHost } from '../core/services/pcControl';

const STOP_URL = 'https://stop.labib.invalid/';
const HEIGHT = 64;
/** until the page has been measured */
const START_WIDTH = 360;
const TOP_GAP = 8;
/** a longer name ends in an ellipsis */
const WIDEST = 560;
/** the width the line needs, whatever the window has now (its own style caps it to the window) */
const MEASURE = '(() => { const m = document.querySelector("main"); m.style.maxWidth = "none"; const w = m.getBoundingClientRect().width; m.style.maxWidth = ""; return Math.ceil(w); })()';

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** the sign as a document (apart from the window, so a test can read it) */
export function pcSignPage(names: string[]): string {
  const w = pcSignWords(names);
  return `<!doctype html><html lang="${w.lang}" dir="${w.dir}"><head><meta charset="utf-8"><title>${PC_SIGN_TITLE}</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>
*{box-sizing:border-box;margin:0}html,body{height:100%;background:transparent;overflow:hidden;user-select:none;cursor:default}
body{display:flex;justify-content:center;align-items:center;font:500 14px/1.4 "Segoe UI",system-ui,-apple-system,"Noto Sans Arabic",sans-serif}
main{display:inline-flex;align-items:center;gap:12px;max-width:100%;height:44px;padding-inline:16px 6px;border-radius:22px;background:#17181b;color:#f5f5f6;border:1px solid #3a3c42;box-shadow:0 4px 10px rgba(0,0,0,.35);white-space:nowrap}
i{flex:none;width:8px;height:8px;border-radius:50%;background:#ff6a5e;animation:p 1.6s ease-in-out infinite}@keyframes p{50%{opacity:.35}}
span{overflow:hidden;text-overflow:ellipsis}
a{flex:none;display:inline-flex;align-items:center;height:32px;padding-inline:16px;border-radius:16px;background:#d9372c;color:#fff;font-weight:600;text-decoration:none;cursor:pointer}
a:hover{background:#c22e24}a:active{background:#a9261d}
@media (prefers-reduced-motion:reduce){i{animation:none}}
</style></head><body><main role="status"><i></i><span>${esc(w.line)}</span><a href="${STOP_URL}" draggable="false">${esc(w.stop)}</a></main></body></html>`;
}

type Box = { x: number; y: number; width: number; height: number };
/** Where the sign lies on the screen: in the middle of its top edge, or of its bottom one. */
export const pcSignBounds = (area: Box, width: number, low: boolean): Box => ({
  x: Math.round(area.x + (area.width - width) / 2), y: low ? area.y + area.height - TOP_GAP - HEIGHT : area.y + TOP_GAP, width, height: HEIGHT,
});
/** Is this point under the sign, or right beside it? */
export const pcSignCovers = (b: Box, pt: { x: number; y: number }): boolean => pt.x >= b.x - 8 && pt.x <= b.x + b.width + 8 && pt.y >= b.y - 8 && pt.y <= b.y + b.height + 8;

export function createPcSignHost(): PcSignHost {
  let win: BrowserWindow | null = null;
  let onStop: (() => void) | null = null;
  let names: string[] = [];
  /** what the window shows, so a step of the same agent doesn't draw it again */
  let drawn = '';
  /** at the top of the screen, or at its bottom while an agent works under the top one */
  let low = false;
  let wide = 200;

  const place = (width: number): void => {
    if (!win || win.isDestroyed()) return;
    const { workArea } = screen.getPrimaryDisplay();
    wide = Math.min(Math.max(200, width), WIDEST, workArea.width - 40);
    win.setBounds(pcSignBounds(workArea, wide, low));
  };

  const draw = (): void => {
    const page = pcSignPage(names);
    if (win && !win.isDestroyed() && page === drawn) { if (!win.isVisible()) win.showInactive(); return; }
    drawn = page;
    if (!win || win.isDestroyed()) {
      const w = new BrowserWindow({
        width: START_WIDTH, height: HEIGHT, show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
        resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, focusable: false,
        title: PC_SIGN_TITLE,
        // Windows: a tool window, which Alt+Tab and Task View leave out; macOS: a panel, over full-screen apps too
        ...(process.platform === 'win32' ? { type: 'toolbar' } : process.platform === 'darwin' ? { type: 'panel' as const, hiddenInMissionControl: true } : {}),
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
      });
      win = w;
      w.on('page-title-updated', (e) => e.preventDefault());
      w.setContentProtection(true);
      w.setAlwaysOnTop(true, 'screen-saver');
      if (process.platform !== 'win32') w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
      w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      w.webContents.on('will-navigate', (e, url) => { e.preventDefault(); if (url === STOP_URL) onStop?.(); });
      w.on('closed', () => { if (win === w) { win = null; drawn = ''; } });
    }
    const w = win;
    void w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`)
      .then(() => w.webContents.executeJavaScript(MEASURE, true))
      // a little room around it for its shadow; shown only while there still is an agent at work
      .then((width: number) => { if (w.isDestroyed() || !names.length) return; place(width + 32); w.showInactive(); })
      .catch(() => undefined);
  };
  onWindowLanguage(() => { if (names.length) draw(); });

  return {
    show(o) { names = o.names; onStop = o.onStop; draw(); },
    async clear(at) {
      if (!win || win.isDestroyed() || !win.isVisible()) return;
      // Windows gives physical pixels, the window's bounds are in the display's own scale
      const pt = process.platform === 'win32' ? screen.screenToDipPoint({ x: Math.round(at.x), y: Math.round(at.y) }) : at;
      if (!pcSignCovers(win.getBounds(), pt)) return;
      low = !low;
      place(wide);
      // the system has the window where it is now before the click goes out
      await new Promise((r) => setTimeout(r, 40));
    },
    hide() {
      low = false;
      names = [];
      onStop = null;
      drawn = '';
      if (win && !win.isDestroyed()) win.destroy();
      win = null;
    },
  };
}
