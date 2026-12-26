/**
 * The browser's own mouse, keyboard and camera for a shared tab, through `chrome.debugger`. A page can't tell this input
 * from the person's, so editors that ignore scripted events (Google Docs, canvas apps) take it, and a tab can be
 * pictured without being in front.
 *
 * While it is on, Chrome shows its own bar over the window ("Labib started debugging this browser"); its Cancel is the
 * person's Stop. So it is put on for the first step that needs it and taken off when the agent's turn ends. Who may do
 * what in the tab is decided before anything here is called (background/sharing.ts): this file only does it.
 */
import { parseKey } from '@labib/webmcp/page-tools';
import { ForAgent } from './forAgent';

const VERSION = '1.3';
const IDLE_MS = 90_000;
/** the bar pushes the page down as it opens: points are measured once it stands still */
const BAR_MS = 350;
/** the pointer the person sees glides there first (content/tab.ts) */
const GLIDE_MS = 260;
/** what an editing shortcut does on a Mac, where the browser and not the page reads it */
const MAC: Record<string, string> = { KeyA: 'selectAll', KeyC: 'copy', KeyX: 'cut', KeyZ: 'undo' };

export interface DebugDeps {
  /** Cancel on Chrome's bar */
  cancelled(tabId: number): void;
  /** where the mouse goes next, and whether its button goes down there: what the person sees of it */
  pointer?(tabId: number, x: number, y: number, down?: boolean): void;
  pause?: (ms: number) => Promise<void>;
}
export interface Picture { data: string; mimeType: string; width: number; height: number }

const dialogWords = (m: string): string => `The page shows a dialog of its own${m ? ` (“${m.slice(0, 300)}”)` : ''} and waits for its answer. Only the user can give it: tell them, then read the page again.`;

export class Debug {
  private on = new Map<number, Promise<boolean>>();
  private idle = new Map<number, ReturnType<typeof setTimeout>>();
  private dialogs = new Map<number, string>();
  private watching = new Map<number, Set<(e: Error) => void>>();
  private mac: Promise<boolean> | null = null;
  private pause: (ms: number) => Promise<void>;
  constructor(private o: DebugDeps) { this.pause = o.pause ?? ((ms) => new Promise((r) => { setTimeout(r, ms); })); }

  /** False: Chrome doesn't allow it on this tab now. */
  attach(tabId: number): Promise<boolean> {
    this.rest(tabId);
    let p = this.on.get(tabId);
    if (!p) {
      p = this.start(tabId).then((ok) => { if (!ok) this.on.delete(tabId); return ok; });
      this.on.set(tabId, p);
    }
    return p;
  }
  private async start(tabId: number): Promise<boolean> {
    try {
      try { await chrome.debugger.attach({ tabId }, VERSION); } catch (e) {
        // left on by a service worker that Chrome stopped since
        if (!/already attached/i.test(String((e as Error)?.message))) throw e;
        await chrome.debugger.detach({ tabId });
        await chrome.debugger.attach({ tabId }, VERSION);
      }
      await chrome.debugger.sendCommand({ tabId }, 'Page.enable');
      // a tab that isn't in front takes the keyboard too
      await chrome.debugger.sendCommand({ tabId }, 'Emulation.setFocusEmulationEnabled', { enabled: true });
      await this.pause(BAR_MS);
      return true;
    } catch { return false; }
  }

  /** Off by itself when nothing more happens in the tab. */
  private rest(tabId: number): void {
    clearTimeout(this.idle.get(tabId));
    this.idle.set(tabId, setTimeout(() => { void this.detach(tabId); }, IDLE_MS));
  }
  async detach(tabId: number): Promise<void> {
    clearTimeout(this.idle.get(tabId));
    this.idle.delete(tabId);
    const p = this.on.get(tabId);
    this.forget(tabId);
    if (p && (await p)) await chrome.debugger.detach({ tabId }).catch(() => undefined);
  }
  private forget(tabId: number): void { this.on.delete(tabId); this.dialogs.delete(tabId); }

  onEvent(tabId: number | undefined, method: string, params: unknown): void {
    if (tabId === undefined || !this.on.has(tabId)) return;
    if (method === 'Page.javascriptDialogClosed') this.dialogs.delete(tabId);
    if (method !== 'Page.javascriptDialogOpening') return;
    const m = String((params as { message?: unknown } | undefined)?.message ?? '');
    this.dialogs.set(tabId, m);
    for (const f of this.watching.get(tabId) ?? []) f(new ForAgent(dialogWords(m)));
  }
  onDetach(tabId: number | undefined, reason: string): void {
    if (tabId === undefined || !this.on.has(tabId)) return;
    this.forget(tabId);
    if (reason === 'canceled_by_user') this.o.cancelled(tabId);
  }

  /** `p`, unless the page opens a dialog meanwhile: nothing in the page answers until the person did. */
  async guard<T>(tabId: number, p: Promise<T>): Promise<T> {
    const open = this.dialogs.get(tabId);
    if (open !== undefined) { p.catch(() => undefined); throw new ForAgent(dialogWords(open)); }
    if (!this.on.has(tabId)) return p;
    const all = this.watching.get(tabId) ?? new Set();
    this.watching.set(tabId, all);
    let stop!: (e: Error) => void;
    const dialog = new Promise<never>((_r, reject) => { stop = reject; });
    all.add(stop);
    try { return await Promise.race([p, dialog]); } finally { all.delete(stop); if (!all.size) this.watching.delete(tabId); }
  }
  private send<T = unknown>(tabId: number, method: string, params: Record<string, unknown> = {}): Promise<T> {
    this.rest(tabId);
    return this.guard(tabId, chrome.debugger.sendCommand({ tabId }, method, params) as Promise<T>);
  }

  /** (x, y) in the page's own pixels, whatever the tab's zoom */
  private mouse(tabId: number, x: number, y: number): (type: string, o?: Record<string, unknown>) => Promise<unknown> {
    return (type, o = {}) => this.send(tabId, 'Input.dispatchMouseEvent', { type, x, y, pointerType: 'mouse', ...o });
  }
  private async glide(tabId: number, x: number, y: number): Promise<void> { if (!this.o.pointer) return; this.o.pointer(tabId, x, y); await this.pause(GLIDE_MS); }
  async hover(tabId: number, x: number, y: number): Promise<void> { await this.glide(tabId, x, y); await this.mouse(tabId, x, y)('mouseMoved'); }

  /** `still` is asked when the pointer is there already: a page that puts something else under it gets no press. */
  async click(tabId: number, x: number, y: number, o: { times?: number; still?: () => Promise<boolean> } = {}): Promise<void | false> {
    const mouse = this.mouse(tabId, x, y);
    await this.glide(tabId, x, y);
    await mouse('mouseMoved');
    await this.pause(30);
    if (o.still && !(await o.still())) return false;
    this.o.pointer?.(tabId, x, y, true);
    for (let n = 1; n <= (o.times ?? 1); n++) {
      await mouse('mousePressed', { button: 'left', buttons: 1, clickCount: n });
      await mouse('mouseReleased', { button: 'left', buttons: 0, clickCount: n });
    }
  }

  /** Pressed at one point, moved in steps as a hand does, let go at the other. The button never stays down. */
  async drag(tabId: number, from: { x: number; y: number }, to: { x: number; y: number }, still: () => Promise<boolean>): Promise<void | false> {
    await this.glide(tabId, from.x, from.y);
    await this.mouse(tabId, from.x, from.y)('mouseMoved');
    await this.pause(30);
    if (!(await still())) return false;
    this.o.pointer?.(tabId, from.x, from.y, true);
    let last = from;
    await this.mouse(tabId, from.x, from.y)('mousePressed', { button: 'left', buttons: 1, clickCount: 1 });
    try {
      await this.pause(120);
      this.o.pointer?.(tabId, to.x, to.y);
      const steps = Math.min(30, Math.max(6, Math.round(Math.hypot(to.x - from.x, to.y - from.y) / 25)));
      for (let i = 1; i <= steps; i++) {
        last = { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps };
        await this.mouse(tabId, last.x, last.y)('mouseMoved', { button: 'left', buttons: 1 });
        await this.pause(16);
      }
      await this.pause(120);
    } finally { await this.mouse(tabId, last.x, last.y)('mouseReleased', { button: 'left', buttons: 0, clickCount: 1 }); }
  }

  async rightClick(tabId: number, x: number, y: number, still: () => Promise<boolean>): Promise<void | false> {
    const mouse = this.mouse(tabId, x, y);
    await this.glide(tabId, x, y);
    await mouse('mouseMoved');
    await this.pause(30);
    if (!(await still())) return false;
    this.o.pointer?.(tabId, x, y, true);
    await mouse('mousePressed', { button: 'right', buttons: 2, clickCount: 1 });
    await mouse('mouseReleased', { button: 'right', buttons: 0, clickCount: 1 });
  }

  async wheel(tabId: number, x: number, y: number, dx: number, dy: number): Promise<void> {
    await this.glide(tabId, x, y);
    await this.mouse(tabId, x, y)('mouseWheel', { deltaX: dx, deltaY: dy });
  }

  async insertText(tabId: number, text: string): Promise<void> { await this.send(tabId, 'Input.insertText', { text }); }

  async press(tabId: number, name: string): Promise<void> {
    this.mac ??= chrome.runtime.getPlatformInfo().then((i) => i.os === 'mac', () => false);
    const mac = await this.mac;
    const k = parseKey(name, mac);
    if ('error' in k) throw new ForAgent(k.error);
    const base = { modifiers: k.modifiers, key: k.key, code: k.code, windowsVirtualKeyCode: k.keyCode, nativeVirtualKeyCode: k.keyCode };
    const command = mac && k.modifiers === 4 ? MAC[k.code] : undefined;
    await this.send(tabId, 'Input.dispatchKeyEvent', { ...base, type: k.text ? 'keyDown' : 'rawKeyDown', ...(k.text ? { text: k.text, unmodifiedText: k.text } : {}), ...(command ? { commands: [command] } : {}) });
    await this.send(tabId, 'Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
  }

  /** Key by key, for an editor that listens to the keyboard; a line break stays a line break, and sends nothing. */
  async typeKeys(tabId: number, text: string): Promise<void> {
    for (const c of text.replace(/\r\n?/g, '\n')) {
      if (c === '\n') { await this.press(tabId, 'Shift+Enter'); continue; }
      const k = parseKey(c === '+' ? '+' : c);
      const o = 'error' in k ? { key: c, code: '', keyCode: 0 } : k;
      const base = { key: c, code: o.code, windowsVirtualKeyCode: o.keyCode, nativeVirtualKeyCode: o.keyCode };
      await this.send(tabId, 'Input.dispatchKeyEvent', { ...base, type: 'keyDown', text: c, unmodifiedText: c });
      await this.send(tabId, 'Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
    }
  }

  /** What is in view, small enough to send. */
  async picture(tabId: number): Promise<Picture> {
    const { data } = await this.send<{ data: string }>(tabId, 'Page.captureScreenshot', { format: 'jpeg', quality: 85 });
    return shrink(data);
  }
}

const MAX_WIDTH = 1280, MAX_HEIGHT = 1600, MAX_CHARS = 900_000;
async function shrink(data: string): Promise<Picture> {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  const image = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
  const k = Math.min(1, MAX_WIDTH / image.width, MAX_HEIGHT / image.height);
  const width = Math.max(1, Math.round(image.width * k)), height = Math.max(1, Math.round(image.height * k));
  const canvas = new OffscreenCanvas(width, height);
  const g = canvas.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, 0, 0, width, height);
  image.close();
  let out = '';
  for (const quality of [0.72, 0.5, 0.3]) {
    const b = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality })).arrayBuffer());
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    out = btoa(s);
    if (out.length <= MAX_CHARS) break;
  }
  return { data: out, mimeType: 'image/jpeg', width, height };
}
