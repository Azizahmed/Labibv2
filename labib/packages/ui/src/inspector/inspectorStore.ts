/**
 * What the window knows about the Inspector: whether it is on (the main process's word), whether its panel is open,
 * which chat it follows, what it read, and the panel's filters. While the panel is open, on and not paused, it keeps
 * one waiting `inspector.read` going to this computer's own gateway (the live view); closed, paused or off, it asks
 * nothing.
 *
 * The app hands it its bridge once (`connectInspector`, from apps/desktop/src/renderer/src/main.tsx): the window's own
 * gateway, and the chat on screen.
 */
import type { InspectorEvent, MethodParams, MethodResult } from '@appubot/protocol';
import { mergeEvents } from './view';

type InspectorMethod = 'inspector.read' | 'inspector.set';

/** What the panel needs from the app. */
export interface InspectorBridge {
  /** a call to this computer's own gateway (the window's, never the computer on screen's) */
  call<M extends InspectorMethod>(method: M, params: MethodParams<M>, opts?: { timeoutMs?: number }): Promise<MethodResult<M>>;
  /** the chat on screen (null: none, or the computer on screen is another one) */
  openThread(): string | null;
  /** called whenever what is on screen may have changed; returns the unsubscribe */
  subscribe(fn: () => void): () => void;
  /** a chat's name, for the panel's header */
  describe?(threadId: string): string | undefined;
  /** the computer on screen is this one */
  local(): boolean;
  /** this is a Mac (the shortcut's key) */
  mac: boolean;
}

export type InspectorScope = 'chat' | 'all';

export interface InspectorUi {
  bridge: InspectorBridge | null;
  /** the main process's word (null until it answered) */
  enabled: boolean | null;
  open: boolean;
  scope: InspectorScope;
  /** the chat it follows (the one on screen) */
  threadId: string | null;
  local: boolean;
  paused: boolean;
  events: InspectorEvent[];
  error: string | null;
  /** kinds not shown */
  hidden: ReadonlySet<string>;
  search: string;
}

const LIVE_WAIT_MS = 15_000;
const RETRY_MS = 2000;
const PREFS = 'labib.inspector.panel';

let state: InspectorUi = {
  bridge: null, enabled: null, open: false, scope: 'chat', threadId: null, local: true, paused: false, events: [], error: null,
  hidden: new Set(), search: '',
};
let cursor = 0;
let gen = 0;
const listeners = new Set<() => void>();

function set(patch: Partial<InspectorUi>): void {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

export const getInspector = (): InspectorUi => state;
export const subscribeInspector = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
};

/* ------------------------------------------------------------ the app's bridge */

let offBridge: (() => void) | null = null;

/** Hands the store its bridge (once the window starts), and asks the main process whether the Inspector is on. */
export function setInspectorBridge(bridge: InspectorBridge): void {
  offBridge?.();
  set({ bridge, threadId: bridge.openThread(), local: bridge.local(), ...loadPrefs() });
  offBridge = bridge.subscribe(() => {
    const threadId = bridge.openThread();
    const local = bridge.local();
    if (threadId === state.threadId && local === state.local) return;
    set({ threadId, local });
    if (state.scope === 'chat') restart(true);
  });
  void askStatus(bridge, 0);
}

/** Whether it is on, asked until the window's gateway answers (it may not be connected yet as the window starts). */
async function askStatus(bridge: InspectorBridge, tries: number): Promise<void> {
  try {
    const s = await ask(() => bridge.call('inspector.set', {}));
    if (state.bridge === bridge) set({ enabled: s.enabled });
  } catch {
    if (state.bridge !== bridge || tries >= 60) return;
    await new Promise((r) => setTimeout(r, Math.min(500 * (tries + 1), 5000)));
    return askStatus(bridge, tries + 1);
  }
}

/** a call, its throw before it starts (no gateway yet) as a rejection */
const ask = <T>(fn: () => Promise<T>): Promise<T> => Promise.resolve().then(fn);

/* ------------------------------------------------------------ actions */

/** Switches the Inspector on or off in the main process (off forgets what it kept, and closes the panel). */
export async function setInspectorEnabled(on: boolean): Promise<void> {
  const b = state.bridge;
  if (!b) return;
  set({ enabled: on, ...(on ? {} : { open: false, events: [] }) });
  try {
    const s = await ask(() => b.call('inspector.set', { enabled: on }));
    set({ enabled: s.enabled, error: null });
  } catch (e) {
    set({ enabled: !on, error: errorText(e) });
  }
  restart(true);
}

export function openInspector(): void {
  if (!state.enabled || state.open) return;
  set({ open: true });
  restart(true);
}
export function closeInspector(): void {
  if (!state.open) return;
  set({ open: false });
  restart(false);
}
export function toggleInspector(): void {
  if (state.open) closeInspector(); else openInspector();
}

export function setInspectorScope(scope: InspectorScope): void {
  if (scope === state.scope) return;
  set({ scope });
  savePrefs();
  restart(true);
}

export function setInspectorPaused(paused: boolean): void {
  if (paused === state.paused) return;
  set({ paused });
  // on resume it goes on from where it was: the main process kept what came meanwhile
  restart(false);
}

/** Forgets what is shown, and what the main process kept, for the chat followed (or all). */
export async function clearInspector(): Promise<void> {
  const b = state.bridge;
  set({ events: [] });
  if (!b) return;
  try {
    await ask(() => b.call('inspector.set', { clear: true, ...(state.scope === 'chat' && state.threadId ? { threadId: state.threadId } : {}) }));
  } catch (e) {
    set({ error: errorText(e) });
  }
  restart(true);
}

export function toggleInspectorKind(kind: string): void {
  const hidden = new Set(state.hidden);
  if (hidden.has(kind)) hidden.delete(kind); else hidden.add(kind);
  set({ hidden });
  savePrefs();
}
export function showAllInspectorKinds(): void {
  set({ hidden: new Set() });
  savePrefs();
}
export function setInspectorSearch(search: string): void { set({ search }); }

/* ------------------------------------------------------------ the live view */

/** The chat read (undefined: all), or null when following a chat and none is on screen. */
function target(): string | undefined | null {
  if (state.scope === 'all') return undefined;
  return state.threadId && state.local ? state.threadId : null;
}

/** Stops the read going on; `fresh` starts the list again from the start. Then reads again if it should. */
function restart(fresh: boolean): void {
  gen++;
  if (fresh) { cursor = 0; set({ events: [], error: null }); }
  if (state.open && state.enabled && !state.paused && state.bridge && target() !== null) void loop(gen);
}

async function loop(my: number): Promise<void> {
  while (my === gen) {
    const b = state.bridge;
    const thread = target();
    if (!b || thread === null || !state.open || !state.enabled || state.paused) return;
    try {
      const r = await ask(() => b.call('inspector.read', { ...(thread ? { threadId: thread } : {}), after: cursor, waitMs: LIVE_WAIT_MS, limit: 1000 }, { timeoutMs: LIVE_WAIT_MS + 15_000 }));
      if (my !== gen) return;
      cursor = r.seq;
      set({ events: mergeEvents(state.events, r.events), error: null, ...(r.enabled ? {} : { enabled: false, open: false }) });
      if (!r.enabled) return;
    } catch (e) {
      if (my !== gen) return;
      set({ error: errorText(e) });
      await new Promise((r) => setTimeout(r, RETRY_MS));
    }
  }
}

/* ------------------------------------------------------------ small things */

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** the panel's own choices kept in this window (the scope and the hidden kinds; never anything recorded) */
function loadPrefs(): Partial<InspectorUi> {
  try {
    const raw = globalThis.localStorage?.getItem(PREFS);
    if (!raw) return {};
    const p = JSON.parse(raw) as { scope?: unknown; hidden?: unknown };
    return {
      ...(p.scope === 'all' || p.scope === 'chat' ? { scope: p.scope } : {}),
      ...(Array.isArray(p.hidden) ? { hidden: new Set(p.hidden.filter((k): k is string => typeof k === 'string')) } : {}),
    };
  } catch { return {}; }
}
function savePrefs(): void {
  try { globalThis.localStorage?.setItem(PREFS, JSON.stringify({ scope: state.scope, hidden: [...state.hidden] })); } catch { /* not kept */ }
}

/** for tests: back to the start */
export function resetInspectorForTests(): void {
  offBridge?.();
  offBridge = null;
  gen++;
  cursor = 0;
  state = { bridge: null, enabled: null, open: false, scope: 'chat', threadId: null, local: true, paused: false, events: [], error: null, hidden: new Set(), search: '' };
  for (const l of listeners) l();
}
