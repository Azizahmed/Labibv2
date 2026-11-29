/**
 * The Inspector panel's pure parts: which entries show (kind filters and search), how a time reads, the shortcut, and
 * the export file. Kept apart from the components so they are tested without a window.
 */
import type { InspectorEvent } from '@appubot/protocol';

/** the kinds the panel filters by, in the order its chips show (the main process's `KINDS`) */
export const INSPECTOR_KINDS = ['prompt', 'message', 'thought', 'tool', 'plan', 'update', 'permission', 'result', 'error', 'rpc', 'gateway', 'life'] as const;
export type InspectorKind = (typeof INSPECTOR_KINDS)[number];

const searchText = new WeakMap<InspectorEvent, string>();
/** everything a search looks through: the label, the method, the kind and the whole message */
function haystack(e: InspectorEvent): string {
  let s = searchText.get(e);
  if (s === undefined) {
    let data = '';
    try { data = JSON.stringify(e.data) ?? ''; } catch { /* a value JSON can't write */ }
    s = `${e.label}\n${e.method ?? ''}\n${e.kind}\n${e.error ?? ''}\n${data}`.toLowerCase();
    searchText.set(e, s);
  }
  return s;
}

/** whether an entry shows: its kind not hidden, and every word of the search somewhere in it */
export function shows(e: InspectorEvent, hidden: ReadonlySet<string>, search: string): boolean {
  if (hidden.has(e.kind)) return false;
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const h = haystack(e);
  return words.every((w) => h.includes(w));
}

/** 14:03:07.215, in the computer's own time */
export function clock(ts: number): string {
  const d = new Date(ts);
  const p = (n: number, w = 2): string => String(n).padStart(w, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

/** 850 ms, 12.4 s, 2 m 05 s */
export function duration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const m = Math.floor(ms / 60_000);
  return `${m} m ${String(Math.round((ms % 60_000) / 1000)).padStart(2, '0')} s`;
}

/** The new entries into the list: a grown one (same `id`) replaces its old copy; at most `max` are kept, the newest. */
export function mergeEvents(list: readonly InspectorEvent[], incoming: readonly InspectorEvent[], max = 5000): InspectorEvent[] {
  if (!incoming.length) return list as InspectorEvent[];
  const out = list.slice();
  const at = new Map<number, number>();
  out.forEach((e, i) => at.set(e.id, i));
  for (const e of incoming) {
    const i = at.get(e.id);
    if (i !== undefined) out[i] = e;
    else { at.set(e.id, out.length); out.push(e); }
  }
  out.sort((a, b) => a.id - b.id);
  return out.length > max ? out.slice(out.length - max) : out;
}

/** ⌘⇧D on a Mac, Ctrl+Shift+D elsewhere (by the key's place, so it works on an Arabic keyboard too) */
export function isInspectorShortcut(e: Pick<KeyboardEvent, 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'code'>, mac: boolean): boolean {
  return (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && e.shiftKey && !e.altKey && e.code === 'KeyD';
}
export const shortcutLabel = (mac: boolean): string => (mac ? '⌘⇧D' : 'Ctrl+Shift+D');

/** The export: a JSON file of the entries shown, named for the chat (or all) and the time. */
export function exportFile(events: readonly InspectorEvent[], o: { threadId: string | null; title?: string; now?: number }): { name: string; text: string } {
  const now = new Date(o.now ?? Date.now());
  const p = (n: number): string => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  const name = `labib-inspector-${(o.threadId ?? 'all').replace(/[^\w-]/g, '_')}-${stamp}.json`;
  const text = `${JSON.stringify({ exportedAt: now.toISOString(), threadId: o.threadId, ...(o.title ? { title: o.title } : {}), count: events.length, events }, null, 2)}\n`;
  return { name, text };
}
