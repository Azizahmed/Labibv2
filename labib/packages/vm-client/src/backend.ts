/**
 * VmBackend: Labib's computer (the private VM behind labib-vmd) as AppuBot's computer-use backend
 * (`ComputerBackend`, apps/desktop/src/main/core/services/computerBackend.ts), so the main process can offer it through
 * `CoreDeps.computerBackends` (labib/wiring/main.ts).
 *
 * AppuBot's bots work in app windows (its pointer actions need a window's pid and window_id). The VM has a desktop, not
 * a window manager the backend can list, so the backend presents the machine's whole screen as ONE window,
 * `VM_PID`/`VM_WINDOW`: `open_app` starts the program in the machine and answers with that window, `windowSnapshot`
 * gives the screen's picture, and x/y are pixels of the picture the bot saw last (scaled back to the screen's own).
 */
import type { ComputerAction, ComputerTarget } from '@appubot/protocol';
import type { ActOptions, ComputerBackend, Opened, Perms, ScreenInfo as AppScreenInfo, Shot, WindowSnapshot } from '../../../../apps/desktop/src/main/core/services/computerBackend';
import type { VmdClient } from './client';
import { VmdError } from './client';
import { describeUnavailable } from './unavailable';
import type { Driver, Frame, ScreenInfo, VmInput } from './types';

/** the one window the machine's screen is, as the backend names it to AppuBot */
export const VM_PID = 1;
export const VM_WINDOW = 1;
export const VM_APP = 'Labib computer';
const DEFAULT_SCREEN = { width: 1280, height: 800 };
const MAX_TYPED = 10_000;

/**
 * The computer cannot be used now (not set up, no KVM, no Hyper-V, being set up): AppuBot falls back to its other backends.
 * `textKey` and `cloudInstead` are the app's cue for its own words and for offering the cloud computer (`unavailable.ts`).
 */
export class VmUnavailableError extends Error {
  /** the app's string-table key for the reason (`computer.unavailable.<kind>`) */
  readonly textKey: string;
  /** offer "use the cloud computer instead": nothing on this computer makes the local one run */
  readonly cloudInstead: boolean;
  constructor(message: string, readonly kind: string, cloudInstead?: boolean) {
    super(message);
    this.name = 'VmUnavailableError';
    const text = describeUnavailable(kind);
    this.textKey = text.key;
    this.cloudInstead = cloudInstead ?? text.cloudInstead;
  }
}

export interface VmBackendOptions {
  /** the machine's screen the bots use (one, shared: AppuBot's computer service takes turns on it) */
  screen?: string;
}

function parseDetail(detail: string | undefined): Record<string, unknown> {
  if (!detail) return {};
  try {
    const v = JSON.parse(detail) as unknown;
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : { value: v };
  } catch { return { value: detail }; }
}

const MOD_ALIAS: Record<string, string> = {
  cmd: 'ctrl', command: 'ctrl', control: 'ctrl', ctrl: 'ctrl', option: 'alt', opt: 'alt', alt: 'alt', shift: 'shift',
  meta: 'super', super: 'super', win: 'super', windows: 'super',
};

/** A key combination as the machine's keyboard takes it: a Mac's Cmd is Ctrl and Option is Alt, as on any Linux. */
export function normalizeCombo(combo: string): string {
  const raw = combo.trim();
  // "ctrl++" is ctrl and plus
  const plus = raw.endsWith('++') || raw === '+';
  const parts = (plus ? raw.slice(0, -1) : raw).split('+').map((p) => p.trim()).filter(Boolean);
  const mapped = parts.map((p, i) => (i < parts.length - 1 || plus ? MOD_ALIAS[p.toLowerCase()] ?? p : p));
  if (plus) mapped.push('+');
  return mapped.join('+');
}

/** Quotes a word for the machine's bash. */
export function shellQuote(s: string): string { return `'${s.replace(/'/g, `'\\''`)}'`; }

export class VmBackend implements ComputerBackend {
  /**
   * AppuBot's interface names its two backends in a union ('cua-driver' | 'native'); this one is 'vm' (shown in its log
   * line). The cast is the one place that union is wrong for Labib; nothing branches on it.
   */
  readonly name = 'vm' as unknown as ComputerBackend['name'];

  private info: ScreenInfo | null = null;
  /** the size of the picture the bot last saw: its x/y are pixels of that picture */
  private seen: { width: number; height: number } | null = null;
  private driver: Driver = 'agent';
  private opening: Promise<ScreenInfo> | null = null;
  private off: Array<() => void> = [];
  private readonly screen: string;
  private getClient: () => Promise<VmdClient>;

  constructor(client: VmdClient | (() => Promise<VmdClient>), opts: VmBackendOptions = {}) {
    this.getClient = typeof client === 'function' ? client : () => Promise.resolve(client);
    this.screen = opts.screen ?? 'main';
  }

  private reset(): void { this.info = null; this.opening = null; this.driver = 'agent'; }

  /** Checks the computer can be used (it is set up and can run here); starts nothing: the first look or action does. */
  async init(): Promise<void> {
    const c = await this.getClient();
    const st = await c.status();
    switch (st.status) {
      case 'not_available': throw new VmUnavailableError(st.reason ?? "Labib's computer cannot run here", st.unavailable ?? 'not_available', st.cloud_instead);
      case 'not_set_up': throw new VmUnavailableError("Labib's computer is not set up yet (Settings > Computer)", 'not_set_up');
      case 'setting_up': throw new VmUnavailableError("Labib's computer is being set up", 'setting_up');
      default: break;
    }
    if (!st.settings.on) throw new VmUnavailableError("Labib's computer is turned off in Settings", 'turned_off');
    this.off.forEach((f) => f());
    this.off = [
      c.on('screen.ended', (e) => { if (e.screen === this.screen) this.reset(); }),
      c.on('status', (s) => { if (s.status === 'off' || s.status === 'failed' || s.status === 'not_set_up') this.reset(); }),
      c.on('screen.driver', (e) => { if (e.screen === this.screen) this.driver = e.driver; }),
      c.on('close', () => this.reset()),
    ];
  }

  async permissions(): Promise<Perms> { return { accessibility: true, screenRecording: true }; }
  async requestPermissions(): Promise<void> { /* nothing to grant: the machine is ours */ }

  /** The screen's size (the machine's own pixels); the default until the screen has been opened (nothing starts for it). */
  async screenSize(): Promise<AppScreenInfo> {
    const i = this.info;
    return { width: i?.width ?? DEFAULT_SCREEN.width, height: i?.height ?? DEFAULT_SCREEN.height, scale: 1 };
  }

  /** Opens the screen (starting or waking the machine when needed). */
  private openScreen(): Promise<ScreenInfo> {
    if (this.info) return Promise.resolve(this.info);
    this.opening ??= this.getClient().then((c) => c.openScreen(this.screen)).then((i) => { this.info = i; this.driver = i.driver; return i; }).finally(() => { this.opening = null; });
    return this.opening;
  }

  /** Runs `fn` on the open screen; when the screen had ended (the machine slept long, stopped), opens it again once. */
  private async withScreen<T>(fn: (c: VmdClient) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      await this.openScreen();
      const c = await this.getClient();
      try { return await fn(c); }
      catch (e) {
        const again = e instanceof VmdError && (e.kind === 'screen_not_open' || e.kind === 'screen_ended') && attempt === 0;
        if (!again) throw e;
        this.reset();
      }
    }
  }

  private remember(f: Frame): void {
    this.seen = { width: f.width, height: f.height };
    if (this.info) this.info = { ...this.info, width: f.screen_width, height: f.screen_height };
  }

  async screenshot(o: { maxWidth: number; quality: number }): Promise<Shot> {
    const f = await this.shotFrame(o.maxWidth, o.quality);
    return { data: f.data, mimeType: f.mime, width: f.width, height: f.height };
  }

  private async shotFrame(maxWidth: number, quality: number): Promise<Frame> {
    const r = await this.withScreen((c) => c.shot(this.screen, { max_width: maxWidth, quality: toPercent(quality), format: 'jpeg' }));
    if ('unchanged' in r) throw new Error('the computer sent no picture');
    this.remember(r);
    return r;
  }

  /** The bot's x/y (pixels of the picture it saw) as the screen's own pixels. */
  private toScreen(x: number | undefined, y: number | undefined): { x: number; y: number } {
    if (x === undefined || y === undefined) throw new Error('x and y are required');
    const i = this.info ?? { ...DEFAULT_SCREEN };
    const fx = this.seen && this.seen.width > 0 ? i.width / this.seen.width : 1;
    const fy = this.seen && this.seen.height > 0 ? i.height / this.seen.height : 1;
    const clamp = (v: number, max: number) => Math.max(0, Math.min(max - 1, Math.round(v)));
    return { x: clamp(x * fx, i.width), y: clamp(y * fy, i.height) };
  }

  /** Whose hand is on the screen: an action for the user (`desktop`) takes the controls, a bot's gives them back. */
  private async hand(desktop: boolean): Promise<void> {
    const want: Driver = desktop ? 'person' : 'agent';
    if (this.driver === want) return;
    const c = await this.getClient();
    await c.control(this.screen, want);
    this.driver = want;
  }

  private async send(input: VmInput, desktop: boolean): Promise<void> {
    await this.withScreen(async (c) => {
      await this.hand(desktop);
      await c.input(this.screen, input, { who: desktop ? 'person' : 'agent' });
    });
  }

  async act(a: ComputerAction, o?: ActOptions): Promise<{ text?: string; opened?: Opened }> {
    const desktop = !!o?.desktop;
    const d = parseDetail(a.detail);
    switch (a.type) {
      case 'click': {
        const p = this.toScreen(a.x, a.y);
        const times = Number(d.count ?? 1);
        const button = d.button === 'right' || d.button === 'middle' ? d.button : 'left';
        await this.send({ kind: times >= 2 ? 'double_click' : 'click', ...p, button }, desktop);
        return {};
      }
      case 'double_click': await this.send({ kind: 'double_click', ...this.toScreen(a.x, a.y) }, desktop); return {};
      case 'right_click': await this.send({ kind: 'right_click', ...this.toScreen(a.x, a.y) }, desktop); return {};
      case 'move': await this.send({ kind: 'move', ...this.toScreen(a.x, a.y) }, desktop); return {};
      case 'drag': {
        const from = this.toScreen(a.x, a.y);
        const to = this.toScreen(a.toX, a.toY);
        await this.send({ kind: 'drag', x: from.x, y: from.y, to_x: to.x, to_y: to.y }, desktop);
        return {};
      }
      case 'type': {
        const text = a.text ?? '';
        for (let i = 0; i < text.length; i += MAX_TYPED) await this.send({ kind: 'type', text: text.slice(i, i + MAX_TYPED) }, desktop);
        return {};
      }
      case 'key': await this.send({ kind: 'key', combo: normalizeCombo(a.key ?? '') }, desktop); return {};
      case 'hotkey': await this.send({ kind: 'key', combo: normalizeCombo((a.key ?? '').split('+').map((s) => s.trim()).filter(Boolean).join('+')) }, desktop); return {};
      case 'scroll': {
        const dir = String(d.direction ?? 'down');
        if (dir === 'left' || dir === 'right') throw new Error("Horizontal scrolling is not supported in Labib's computer yet; scroll up or down.");
        const amount = Math.max(1, Math.min(50, Math.round(Number(d.amount ?? 5)) || 5));
        const i = this.info ?? { ...DEFAULT_SCREEN };
        const p = a.x !== undefined && a.y !== undefined ? this.toScreen(a.x, a.y) : { x: Math.floor(i.width / 2), y: Math.floor(i.height / 2) };
        await this.send({ kind: 'scroll', ...p, direction: dir === 'up' ? 'up' : 'down', steps: amount }, desktop);
        return {};
      }
      case 'open_app': return this.openApp(a, d);
      case 'focus_window':
        return { text: `${VM_APP} has one window, the whole screen (pid ${VM_PID}, window_id ${VM_WINDOW}); it is always in front.` };
      case 'other': {
        if (d.cmd === 'list_windows' || d.cmd === 'list_apps') return { text: this.windowsText() };
        throw new Error(`Unsupported computer command: ${String(d.cmd)}`);
      }
      case 'accessibility': throw new Error("Labib's computer has no accessibility tree; use computer_window for its picture.");
      case 'clipboard': throw new Error("Labib's computer has no shared clipboard; type the text instead.");
      default: throw new Error(`Unsupported action: ${a.type}`);
    }
  }

  private windowsText(): string {
    return JSON.stringify([{ pid: VM_PID, window_id: VM_WINDOW, app: VM_APP, title: 'Screen', note: "the whole screen of Labib's computer, as one window" }]);
  }

  /** Starts a program on the machine's screen (not waiting for it); the answer names the screen's one window. */
  private async openApp(a: ComputerAction, d: Record<string, unknown>): Promise<{ text?: string; opened?: Opened }> {
    const app = (a.app ?? (typeof d.name === 'string' ? d.name : '')).trim();
    if (!app) throw new Error('open_app needs the program to start (app)');
    const url = typeof d.url === 'string' ? d.url : undefined;
    const command = `setsid -f ${shellQuote(app)}${url ? ` ${shellQuote(url)}` : ''} >/dev/null 2>&1`;
    const r = await this.withScreen((c) => c.run(command, { screen: this.screen, timeout_s: 30 }));
    if (r.exit_code !== 0) throw new Error(`could not start ${app} on the computer: ${(r.stderr || r.stdout || `exit ${r.exit_code}`).trim().slice(0, 300)}`);
    return { text: `Started ${app} on ${VM_APP}'s screen. The screen is one window (pid ${VM_PID}, window_id ${VM_WINDOW}).`, opened: { pid: VM_PID, windowId: VM_WINDOW } };
  }

  private target(width: number, height: number): ComputerTarget & { bounds: NonNullable<ComputerTarget['bounds']> } {
    return { pid: VM_PID, windowId: VM_WINDOW, app: VM_APP, title: 'Screen', bounds: { x: 0, y: 0, width, height } };
  }

  private checkWindow(pid: number, windowId: number): void {
    if (pid !== VM_PID || windowId !== VM_WINDOW) throw new Error(`${VM_APP} has one window: pid ${VM_PID}, window_id ${VM_WINDOW}.`);
  }

  async windowSnapshot(o: { pid: number; windowId: number; maxElements: number; maxWidth: number }): Promise<WindowSnapshot> {
    this.checkWindow(o.pid, o.windowId);
    const f = await this.shotFrame(o.maxWidth, 0.85);
    return {
      shot: { data: f.data, mimeType: f.mime, width: f.width, height: f.height },
      geometry: { target: this.target(f.screen_width, f.screen_height), shotWidth: f.width, shotHeight: f.height, elements: new Map(), web: [], browser: false },
      text: `The whole screen of ${VM_APP} (a Linux desktop in a private virtual machine) is one window: pid ${VM_PID}, window_id ${VM_WINDOW}. Aim with x/y pixels of this picture; it has no accessibility elements.`,
    };
  }

  async windowShot(o: { pid: number; windowId: number; maxWidth: number }): Promise<{ shot: Shot; target: ComputerTarget }> {
    this.checkWindow(o.pid, o.windowId);
    const f = await this.shotFrame(o.maxWidth, 0.85);
    return { shot: { data: f.data, mimeType: f.mime, width: f.width, height: f.height }, target: this.target(f.screen_width, f.screen_height) };
  }

  /** The screen is one window and always in front. */
  async isFront(pid: number, windowId: number): Promise<boolean> { return pid === VM_PID && windowId === VM_WINDOW; }
  async raise(): Promise<void> { /* always in front */ }

  async shutdown(): Promise<void> {
    this.off.forEach((f) => f());
    this.off = [];
    this.reset();
    // the machine and labib-vmd are VmService's to stop, not the backend's
  }
}

/** AppuBot gives quality as 0..1; labib-vmd takes 1..100. */
function toPercent(q: number): number { return Math.max(1, Math.min(100, Math.round(q <= 1 ? q * 100 : q))); }
