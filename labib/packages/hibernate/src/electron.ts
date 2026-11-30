/**
 * Resting in the desktop app (Electron main): `startResting` is called once, before the core takes its port
 * (`@labib/wiring/main` `labibBeforeStart`, from apps/desktop/src/main/index.ts). It
 *  1. has a sleeper that is still running step aside (Labib started again by the person, or woken by it), waits for
 *     its port, and remembers to say "Labib was resting" the next time the window opens;
 *  2. watches for quiet (idle.ts with signals.ts and the window, the voice bar and WebMCP's windows here);
 *  3. once quiet long enough, writes the wake plan, copies the sleeper out of the package and quits the way Quit does
 *     (core.stop: turns drained, the store flushed, agents stopped); the sleeper starts as Electron goes (`will-quit`,
 *     the gateway's port free by then).
 * Linux only for now (the sleeper is a Linux program; elsewhere `locateSleeper` finds none and nothing rests).
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { BrowserWindow, app, nativeImage, powerMonitor, session, type BrowserWindow as Win } from 'electron';
import { IdleDetector } from './idle';
import { buildWakePlan, gatherWake, type WakePlan } from './plan';
import { ACTIVE_EVENTS, activity, coreBusy, type RestCore } from './signals';
import { launchOf, locateSleeper, prepareSleeper, restPlaces, sleeperEnv, startSleeper, stepAside, writePrivate } from './sleeper';

/** resting's default quiet (Settings › General › Rest when idle) */
export const DEFAULT_AFTER_MINUTES = 120;
/** a wake due sooner than this (a routine) isn't worth resting for */
const MIN_REST_MS = 10 * 60_000;

/** What the app's window side gives (apps/desktop/src/main/electron/window.ts and voiceBar.ts, through the wiring). */
export interface RestHost {
  mainWindow(): Win | null;
  onWindowCreated(fn: (w: Win) => void): () => void;
  markQuitting(): void;
  isQuitting(): boolean;
  voiceCallOpen(): boolean;
  appIconPath(): string;
  /** a checkout's labib/vmd (development builds find the sleeper there) */
  devRoot?: string;
}

export interface Resting {
  detector: IdleDetector | null;
  /** whether this start ended a rest */
  rested: boolean;
  stop(): void;
}

const arabic = (lang?: string): boolean => !!lang && lang.toLowerCase().startsWith('ar');

function texts(lang?: string) {
  return arabic(lang)
    ? {
      title: 'لبيب', tooltip: 'لبيب يرتاح — انقر لفتحه', open: 'افتح لبيب', quit: 'أغلق لبيب',
      noticeTitle: 'كان لبيب يرتاح لتوفير الذاكرة',
      noticeBody: 'حين لم يكن هناك ما يعمله أغلق نفسه وأبقى برنامجًا صغيرًا يوقظه، ثم استيقظ عند الحاجة.',
    }
    : {
      title: 'Labib', tooltip: 'Labib is resting — click to open', open: 'Open Labib', quit: 'Quit Labib',
      noticeTitle: 'Labib was resting to save memory',
      noticeBody: 'With nothing going on it closed itself and left a small program to wake it, then woke up when it was needed.',
    };
}

/** The quiet that makes Labib rest: `LABIB_HIBERNATE_AFTER_MS` (tests), else the setting; null: off. */
export function afterMsOf(c: RestCore, env: Record<string, string | undefined> = process.env): number | null {
  const forced = Number(env.LABIB_HIBERNATE_AFTER_MS);
  if (env.LABIB_HIBERNATE_AFTER_MS && Number.isFinite(forced) && forced > 0) return forced;
  const rest = c.s.settings.get().rest;
  if (rest && !rest.enabled) return null;
  return (rest?.afterMinutes ?? DEFAULT_AFTER_MINUTES) * 60_000;
}

/** how soon a routine or reflection counts as now: ten minutes, or the quiet itself when that is shorter (tests) */
const restlessOf = (c: RestCore, env: Record<string, string | undefined>): number => Math.min(MIN_REST_MS, afterMsOf(c, env) ?? MIN_REST_MS);

/** The app's icon as raw ARGB32 for the sleeper's tray (BGRA from Electron, reordered). */
function writeTrayIcon(path: string, from: string): { path: string; width: number; height: number } | undefined {
  try {
    const img = nativeImage.createFromPath(from);
    if (img.isEmpty()) return undefined;
    const size = 32;
    const bgra = img.resize({ width: size, height: size, quality: 'best' }).toBitmap();
    if (bgra.length !== size * size * 4) return undefined;
    const argb = Buffer.alloc(bgra.length);
    for (let i = 0; i < bgra.length; i += 4) {
      argb[i] = bgra[i + 3]!; argb[i + 1] = bgra[i + 2]!; argb[i + 2] = bgra[i + 1]!; argb[i + 3] = bgra[i]!;
    }
    writePrivate(path, argb);
    return { path, width: size, height: size };
  } catch {
    return undefined;
  }
}

/** What is going on in the app's windows. */
function windowsBusy(host: RestHost): string[] {
  const out: string[] = [];
  const main = host.mainWindow();
  if (main && !main.isDestroyed() && main.isVisible()) out.push('the window is open');
  if (host.voiceCallOpen()) out.push('a voice call');
  let pages = 0;
  let others = 0;
  for (const w of BrowserWindow.getAllWindows()) {
    if (w.isDestroyed() || w === main) continue;
    // WebMCP's windows are the only ones on a session of their own (labib/packages/webmcp, `persist:labib-web`)
    if (w.webContents.session !== session.defaultSession) pages++;
    else if (w.isVisible()) others++;
  }
  if (pages) out.push(`${pages} web page(s) a bot opened`);
  if (others) out.push(`${others} other window(s) open`);
  return out;
}

export async function startResting(core: { ctx: RestCore }, host: RestHost, env: Record<string, string | undefined> = process.env): Promise<Resting> {
  const c = core.ctx;
  const log = (m: string) => c.log.info(m);
  // the computer's own folder (workspaces share it: a sleeper left by one is found whichever workspace starts next)
  const places = restPlaces(c.paths.systemDir ?? c.paths.dataDir, env);
  const aside = await stepAside(places, { log }).catch((e: unknown) => { c.log.warn('hibernate: stepping the sleeper aside failed', String(e)); return { stopped: false, stale: false } as { stopped: boolean; stale: boolean; woke?: string }; });
  const rested = aside.stopped || !!aside.woke;
  if (aside.woke) log(`hibernate: woken from rest (${aside.woke})`);
  const offNotice = rested ? noticeOnceShown(c, host) : () => undefined;

  const source = c.deps.cloud ? undefined : locateSleeper({ env, ...(host.devRoot ? { devRoot: host.devRoot } : {}) });
  if (!source) {
    if (!c.deps.cloud) log(`hibernate: no labib-sleeper for ${process.platform} in this build: Labib won't rest when idle`);
    return { detector: null, rested, stop: offNotice };
  }

  const detector = new IdleDetector({
    busy: () => [...coreBusy(c, { marks: activity, restlessMs: restlessOf(c, env) }), ...windowsBusy(host)],
    afterMs: () => afterMsOf(c, env),
    onIdle: ({ quietMs }) => goToRest(quietMs),
    log,
  });

  async function goToRest(quietMs: number): Promise<boolean> {
    if (host.isQuitting()) return false;
    const lang = c.deps.systemLanguage?.();
    const tx = texts(lang);
    const wake = await gatherWake(c, { env });
    const icon = writeTrayIcon(places.icon, host.appIconPath());
    const plan: WakePlan = buildWakePlan(wake, {
      stateDir: places.stateDir,
      controlSocket: places.socket,
      logFile: join(c.paths.logsDir, 'sleeper.log'),
      launch: launchOf({ env, execPath: process.execPath, packaged: app.isPackaged, appPath: app.getAppPath(), home: homedir() }),
      ...(env.LABIB_TELEGRAM_API ? { telegramApi: env.LABIB_TELEGRAM_API } : {}),
      tray: { title: tx.title, tooltip: tx.tooltip, openLabel: tx.open, quitLabel: tx.quit, ...(icon ? { icon } : { iconName: 'labib' }) },
    });
    const minRest = Math.min(MIN_REST_MS, afterMsOf(c, env) ?? MIN_REST_MS);
    if (plan.wakeAt !== undefined && plan.wakeAt - Date.now() < minRest) { log(`hibernate: not resting: ${plan.wakeAtReason} soon`); return false; }
    // gathering took a moment: something may have started meanwhile
    const busy = [...coreBusy(c, { marks: activity, restlessMs: restlessOf(c, env) }), ...windowsBusy(host)];
    if (busy.length) { log(`hibernate: not resting: ${busy.join(', ')}`); return false; }
    const binary = prepareSleeper(source!, places);
    writePrivate(places.plan, JSON.stringify(plan));
    const watching = [plan.gateway && `port ${plan.gateway.port}`, plan.telegram && `${plan.telegram.bots.length} Telegram bot(s)`, plan.relay && 'the Labib Connect room', plan.wakeAt && `a timer at ${new Date(plan.wakeAt).toISOString()} (${plan.wakeAtReason})`].filter(Boolean).join(', ');
    log(`hibernate: quiet for ${Math.round(quietMs / 60_000)} min: resting; the sleeper watches ${watching || 'nothing but its tray'}`);
    const sleeperEnvNow = sleeperEnv(env);
    app.once('will-quit', () => {
      try { log(`hibernate: labib-sleeper started (pid ${startSleeper(binary, places, sleeperEnvNow)})`); } catch (e) { c.log.warn('hibernate: the sleeper did not start', String(e)); }
    });
    host.markQuitting();
    app.quit();
    return true;
  }

  const offBus = c.bus.on((e) => { if (ACTIVE_EVENTS.has(e.event)) detector.touch(e.event); });
  const touch = () => detector.touch('wake');
  powerMonitor.on('resume', touch);
  const offWindow = host.onWindowCreated((w) => { w.on('show', () => detector.touch('window')); w.on('focus', () => detector.touch('window')); });
  detector.start();
  const after = afterMsOf(c, env);
  log(`hibernate: ${after === null ? 'resting is off' : `resting after ${Math.round(after / 1000)} s of quiet`} (sleeper: ${source})`);
  return {
    detector,
    rested,
    stop: () => { detector.stop(); offBus(); offWindow(); offNotice(); powerMonitor.off('resume', touch); },
  };
}

/** "Labib was resting": once, the first time the window shows with its page loaded after a rest. */
function noticeOnceShown(c: RestCore, host: RestHost): () => void {
  let pending = true;
  const fire = (w: Win) => {
    if (!pending || w.isDestroyed() || !w.isVisible()) return;
    if (w.webContents.isLoading()) { w.webContents.once('did-finish-load', () => fire(w)); return; }
    pending = false;
    // the page connects to the core after loading: a moment, so the notice reaches it
    setTimeout(() => {
      const tx = texts(c.deps.systemLanguage?.());
      try { c.s.notifications.notify({ title: tx.noticeTitle, body: tx.noticeBody, level: 'info', native: false }); } catch { /* only a notice */ }
    }, 2500).unref?.();
  };
  return host.onWindowCreated((w) => { w.on('show', () => fire(w)); fire(w); });
}
