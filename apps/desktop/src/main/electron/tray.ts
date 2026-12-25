/**
 * Menu bar (macOS) / tray (Windows, Linux) icon, laid out like Amphetamine's: the status (plus any warning), "Talk to:"
 * with the bots talked to last (a voice call from the menu bar, `voiceBar.ts`; More Bots for the rest, End Call during
 * one), Open AppuBot, Quick Settings (pause computer use, work in the background, keep awake), Settings…, About,
 * Feedback & Support (the support chat widget, email, What's New, the site), Restart to Update once one is downloaded and Quit
 * (asks only while a bot is working). Shortcuts are shown, not registered (the app menu owns ⌘Q). LABIB: on macOS the icon is
 * Labib's mark as a template glyph (`trayGlyph.ts`); elsewhere it is the mark in its own colours, drawn at each size the
 * taskbar asks for, which a dark or light taskbar both show (a black template glyph would vanish on a dark one).
 */
import { Menu, Tray, app, nativeImage, shell, type MenuItemConstructorOptions, type NativeImage } from 'electron';
import { computerUseSupported, machineName, type EventName, type PowerStatus } from '@appubot/protocol';
import type { Core } from '../core/app';
import { drawGlyph, drawMark } from './trayGlyph';
import { mainWindow, showMainWindow } from './window';
import { closeVoiceBar, onVoiceBarChange, openVoiceBar, voiceBarBot } from './voiceBar';
// LABIB: no Crisp support chat (support is email to support@labib.bot)
import { onWindowLanguage, sitePage, trayWords, windowLanguage } from '@labib/ui/chatWordsCore'; // LABIB: the menu in the window's language (wave 5 fix)

function trayIcon(): NativeImage {
  // LABIB: Windows and Linux: the mark in colour, each size drawn on its own pixels rather than the app icon shrunk
  if (process.platform !== 'darwin') {
    // Linux tray hosts scale it themselves (a 22 to 24 px slot); Windows takes 16 px, and more on high-DPI screens
    const sizes: [scale: number, px: number][] = process.platform === 'win32' ? [[1, 16], [1.25, 20], [1.5, 24], [2, 32]] : [[1, 32], [2, 64]];
    const img = nativeImage.createEmpty();
    for (const [scaleFactor, px] of sizes) img.addRepresentation({ scaleFactor, width: px, height: px, buffer: drawMark(px) });
    return img;
  }
  // the mark as a template glyph, 18pt like the system's own menu bar icons
  const img = nativeImage.createFromBitmap(drawGlyph(18), { width: 18, height: 18, scaleFactor: 1 });
  img.addRepresentation({ scaleFactor: 2, width: 36, height: 36, buffer: drawGlyph(36) });
  img.setTemplateImage(true);
  return img;
}


/** bots listed under "Talk to:" before the rest go under More Bots */
const SHOWN_BOTS = 5;

/** A section title: macOS 14's menu header, else a greyed line. */
const header = (label: string): MenuItemConstructorOptions =>
  process.platform === 'darwin' ? { type: 'header', label } : { label, enabled: false };

/** Opens the window on a place in it (Settings, a bot). */
function go(to: { to: 'settings' | 'bot'; id?: string }): void {
  const w = showMainWindow();
  const send = () => mainWindow()?.webContents.send('appubot:navigate', to);
  if (w.webContents.isLoading()) w.webContents.once('did-finish-load', send); else send();
}

const REBUILD_ON = new Set<EventName>(['computer.status', 'thread.updated', 'thread.deleted', 'settings.updated', 'system.updated', 'bot.updated', 'bot.deleted', 'cloudAccount.updated', /* LABIB: where Labib works */ 'sync.updated']);

const SUPPORT_EMAIL = 'support@labib.bot';
const SITE = 'labib.bot';

export function createTray(core: Core, quit: () => void): Tray {
  const tray = new Tray(trayIcon());
  const rebuild = (): void => {
    // LABIB: every word in the window's language (@labib/ui chatWordsCore `trayWords`), drawn again when it changes
    const w = trayWords();
    const name = app.getName();
    tray.setToolTip(w.tooltip);
    const cs = core.services.computer.status();
    const running = core.services.threads.list({ limit: 200 }).filter((t) => t.status !== 'idle').length;
    const power = core.services.settings.get().power;
    const ps = core.services.power.status();
    const lid = ps && power.keepAwake && power.lidClosed ? w.lid(ps.lidClosed as PowerStatus['lidClosed']) : null;
    const update = core.services.appUpdate.status();
    const bots = core.services.bots.list();
    // bots by when you last talked to them (their non-Telegram chats), newest first
    const lastAt = new Map<string, number>();
    for (const t of core.services.threads.list({ limit: 200 })) {
      if (t.source === 'channel') continue;
      const at = t.lastActiveAt ?? t.createdAt;
      if (at > (lastAt.get(t.botId) ?? -1)) lastAt.set(t.botId, at);
    }
    const byRecent = [...bots].sort((a, b) => (lastAt.get(b.id) ?? -1) - (lastAt.get(a.id) ?? -1));
    const inCall = voiceBarBot();
    const callee = inCall ? bots.find((b) => b.id === inCall) : undefined;
    const call = (id: string) => () => openVoiceBar(id);
    // a voice call from the menu bar: the bots talked to last, the rest under More Bots
    const talk: MenuItemConstructorOptions[] = inCall
      ? [{ label: w.endCall(callee?.name), click: () => closeVoiceBar() }]
      : [
        ...byRecent.slice(0, SHOWN_BOTS).map((b) => ({ label: b.name, click: call(b.id) })),
        ...(byRecent.length > SHOWN_BOTS ? [{ label: w.moreBots, submenu: byRecent.slice(SHOWN_BOTS).map((b) => ({ label: b.name, click: call(b.id) })) }] : []),
      ];
    const quick: MenuItemConstructorOptions[] = [
      // computer use: macOS, Windows and Linux
      ...(computerUseSupported(process.platform) ? [{
        label: w.pauseComputerUse, type: 'checkbox' as const, checked: cs.paused,
        click: () => { if (cs.paused) core.services.computer.resume(); else core.services.computer.pause(); },
      }, {
        // background mode: bots' windows stay behind the user's while they keep working
        label: w.background, type: 'checkbox' as const, checked: cs.background,
        click: () => { const c = core.services.settings.get().computer; core.services.settings.update({ computer: { ...c, background: !c.background } }); },
      }] : []),
      ...(ps ? [{
        label: w.keepAwake(machineName(process.platform)), type: 'checkbox' as const, checked: power.keepAwake,
        click: () => { core.services.settings.update({ power: { ...power, keepAwake: !power.keepAwake } }); },
      }] : []),
    ];
    const notes = [
      ...(update.required ? [w.updateRequired] : []),
      ...(lid ? [lid] : []),
      // background mode: a bot's step that needs its window in front waits for the user to pause
      ...(cs.waiting ? [w.waitingFor(cs.waiting.app ?? undefined)] : []),
    ];
    tray.setContextMenu(Menu.buildFromTemplate([
      header(w.status(name, running)),
      ...notes.map((label) => ({ label, enabled: false })),
      { type: 'separator' },
      // "Only in the cloud": this computer's bots aren't offered for a call (one already on stays, to be ended)
      ...(bots.length && (inCall || !(core.services.cloudAccount.cloudOnly() || core.services.home?.away /* LABIB: it works elsewhere */)) ? [header(inCall ? w.onCall : w.talkTo), ...talk, { type: 'separator' as const }] : []),
      { label: w.open(name), accelerator: 'CommandOrControl+O', registerAccelerator: false, click: () => showMainWindow() },
      ...(quick.length ? [{ label: w.quickSettings, submenu: quick }] : []),
      { label: w.settings, accelerator: 'CommandOrControl+,', registerAccelerator: false, click: () => go({ to: 'settings' }) },
      { type: 'separator' },
      { label: w.about(name), click: () => go({ to: 'settings', id: 'about' }) },
      {
        label: w.support,
        submenu: [
          // LABIB: no Crisp support chat (it went to AppuBot's inbox): support is email only
          { label: w.email(SUPPORT_EMAIL), click: () => void shell.openExternal(`mailto:${SUPPORT_EMAIL}`) },
          { type: 'separator' },
          { label: w.whatsNew, click: () => go({ to: 'settings', id: 'whats-new' }) },
          { label: SITE, click: () => void shell.openExternal(sitePage(windowLanguage())) },
        ],
      },
      { type: 'separator' },
      // a downloaded update (it would install at the next quit anyway)
      ...(update.state === 'ready' ? [{ label: w.restartToUpdate(update.version ?? undefined), click: () => { core.services.appUpdate.install(); } }] : []),
      { label: w.quit(name), accelerator: 'CommandOrControl+Q', registerAccelerator: false, click: quit },
    ]));
  };
  rebuild();
  // Windows: a click on the tray icon opens the window (the menu is on right-click); macOS and Linux show the menu
  if (process.platform === 'win32') tray.on('click', () => showMainWindow());
  let timer: NodeJS.Timeout | null = null;
  onVoiceBarChange(() => { if (!tray.isDestroyed()) rebuild(); });
  // LABIB: the window changed language: the menu follows at once
  onWindowLanguage(() => { if (!tray.isDestroyed()) rebuild(); });
  core.ctx.bus.on(({ event }) => {
    if (!REBUILD_ON.has(event)) return;
    if (!timer) timer = setTimeout(() => { timer = null; if (!tray.isDestroyed()) rebuild(); }, 250);
  });
  return tray;
}
