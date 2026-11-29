import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import type { InspectorEvent } from '@appubot/protocol';
import { installTranslations } from '../src/i18n';
import { InspectorPanel } from '../src/inspector/InspectorPanel';
import {
  clearInspector, closeInspector, getInspector, openInspector, resetInspectorForTests, setInspectorBridge, setInspectorEnabled, setInspectorPaused,
  setInspectorScope, toggleInspectorKind, type InspectorBridge,
} from '../src/inspector/inspectorStore';
import { clock, duration, exportFile, isInspectorShortcut, mergeEvents, shows } from '../src/inspector/view';

const ev = (id: number, o: Partial<InspectorEvent> = {}): InspectorEvent => ({ id, seq: id, ts: 1_700_000_000_000 + id, threadId: 't1', source: 'acp', dir: 'recv', kind: 'message', label: `event ${id}`, data: { n: id }, ...o });
const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));

/** a fake main process: what `inspector.read` and `inspector.set` were asked, and what is waiting to be read */
function fakeBridge(o: { enabled?: boolean; thread?: string | null } = {}) {
  let enabled = o.enabled ?? true;
  let thread = o.thread === undefined ? 't1' : o.thread;
  const queue: InspectorEvent[] = [];
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  let wake: (() => void) | null = null;
  const subs = new Set<() => void>();
  const bridge: InspectorBridge = {
    mac: false,
    local: () => true,
    openThread: () => thread,
    subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn); },
    describe: (id) => (id === 't1' ? 'Chat with Ada' : undefined),
    call: (async (method: string, params: Record<string, unknown>) => {
      calls.push({ method, params });
      if (method === 'inspector.set') {
        if (typeof params.enabled === 'boolean') enabled = params.enabled;
        return { enabled, events: queue.length, threads: 1 };
      }
      const after = Number(params.after ?? 0);
      const pick = () => queue.filter((e) => e.seq > after && (!params.threadId || e.threadId === params.threadId));
      if (!pick().length && Number(params.waitMs) > 0) await new Promise<void>((r) => { wake = r; setTimeout(r, 200); });
      const events = pick();
      return { enabled, seq: Math.max(after, ...events.map((e) => e.seq)), events, more: false };
    }) as InspectorBridge['call'],
  };
  return {
    bridge, calls,
    push: (...e: InspectorEvent[]) => { queue.push(...e); wake?.(); },
    switchTo: (id: string | null) => { thread = id; for (const s of subs) s(); },
  };
}

beforeAll(() => {
  installTranslations();
  addTranslations(TRANSLATIONS);
});
afterEach(() => resetInspectorForTests());

describe('the Inspector panel’s pure parts', () => {
  it('filters by kind and by every word of the search, through the label and the whole message', () => {
    const e = ev(1, { kind: 'tool', label: 'tool_call Write file', data: { params: { update: { rawInput: { path: '/tmp/report.txt' } } } } });
    expect(shows(e, new Set(), '')).toBe(true);
    expect(shows(e, new Set(['tool']), '')).toBe(false);
    expect(shows(e, new Set(), 'write REPORT.txt')).toBe(true);
    expect(shows(e, new Set(), 'write nothing')).toBe(false);
  });

  it('merges a grown entry in place, keeps order, and keeps the newest when there are too many', () => {
    const list = mergeEvents([ev(1), ev(2)], [ev(3), { ...ev(2), seq: 4, label: 'grown', count: 2 }]);
    expect(list.map((e) => [e.id, e.label])).toEqual([[1, 'event 1'], [2, 'grown'], [3, 'event 3']]);
    expect(mergeEvents(list, [ev(4)], 2).map((e) => e.id)).toEqual([3, 4]);
  });

  it('reads times and durations, and knows its shortcut by the key’s place (an Arabic keyboard too), not devtools’', () => {
    expect(clock(new Date(2026, 10, 29, 9, 5, 7, 42).getTime())).toBe('09:05:07.042');
    expect(duration(850)).toBe('850 ms');
    expect(duration(12_400)).toBe('12.4 s');
    expect(duration(125_000)).toBe('2 m 05 s');
    const key = { metaKey: false, ctrlKey: true, shiftKey: true, altKey: false, code: 'KeyD' };
    expect(isInspectorShortcut(key, false)).toBe(true);
    expect(isInspectorShortcut({ ...key, ctrlKey: false, metaKey: true }, true)).toBe(true);
    expect(isInspectorShortcut({ ...key, code: 'KeyI' }, false)).toBe(false); // Ctrl+Shift+I: devtools
    expect(isInspectorShortcut({ ...key, shiftKey: false }, false)).toBe(false);
    expect(isInspectorShortcut(key, true)).toBe(false);
  });

  it('exports a JSON file named for the chat and the time', () => {
    const f = exportFile([ev(1)], { threadId: 'thr_1', title: 'Chat with Ada', now: new Date(2026, 10, 29, 14, 3, 7).getTime() });
    expect(f.name).toBe('labib-inspector-thr_1-20261129-140307.json');
    expect(JSON.parse(f.text)).toMatchObject({ threadId: 'thr_1', title: 'Chat with Ada', count: 1, events: [{ id: 1 }] });
    expect(exportFile([], { threadId: null }).name).toMatch(/^labib-inspector-all-/);
  });
});

describe('the Inspector store', () => {
  it('asks nothing until opened, then follows the chat on screen live, and stops when closed', async () => {
    const f = fakeBridge();
    setInspectorBridge(f.bridge);
    await tick();
    expect(getInspector().enabled).toBe(true);
    expect(f.calls.map((c) => c.method)).toEqual(['inspector.set']);
    openInspector();
    await tick();
    f.push(ev(1), ev(2, { threadId: 't2' }));
    await tick(30);
    expect(getInspector().events.map((e) => e.id)).toEqual([1]);
    expect(f.calls.filter((c) => c.method === 'inspector.read').every((c) => c.params.threadId === 't1' && Number(c.params.waitMs) > 0)).toBe(true);
    // a grown entry replaces its copy
    f.push({ ...ev(1), seq: 3, label: 'grown', count: 2 });
    await tick(30);
    expect(getInspector().events.map((e) => e.label)).toEqual(['grown']);
    // another chat on screen: it starts again there
    f.switchTo('t2');
    await tick(30);
    expect(getInspector().events.map((e) => e.id)).toEqual([2]);
    // all chats
    setInspectorScope('all');
    await tick(30);
    expect(getInspector().events.map((e) => e.id)).toEqual([1, 2]);
    closeInspector();
    await tick(250);
    const n = f.calls.length;
    f.push(ev(5));
    await tick(250);
    expect(f.calls.length).toBe(n);
  });

  it('pauses (reading nothing) and goes on where it was, clears, and switches off', async () => {
    const f = fakeBridge();
    setInspectorBridge(f.bridge);
    await tick();
    openInspector();
    f.push(ev(1));
    await tick(30);
    setInspectorPaused(true);
    f.push(ev(2));
    await tick(250);
    expect(getInspector().events.map((e) => e.id)).toEqual([1]);
    setInspectorPaused(false);
    await tick(30);
    expect(getInspector().events.map((e) => e.id)).toEqual([1, 2]);
    await clearInspector();
    expect(f.calls.some((c) => c.method === 'inspector.set' && c.params.clear === true && c.params.threadId === 't1')).toBe(true);
    toggleInspectorKind('message');
    expect(getInspector().hidden.has('message')).toBe(true);
    await setInspectorEnabled(false);
    expect(getInspector()).toMatchObject({ enabled: false, open: false, events: [] });
    openInspector();
    expect(getInspector().open).toBe(false);
  });
});

describe('the Inspector panel', () => {
  it('lists the entries with their time, direction, kind, label and time taken, in English', async () => {
    const f = fakeBridge();
    setInspectorBridge(f.bridge);
    await tick();
    openInspector();
    f.push(ev(1, { kind: 'prompt', dir: 'send', label: 'hello there' }), ev(2, { kind: 'result', label: 'stop: end_turn', durationMs: 1215 }), ev(3, { kind: 'message', label: 'Hi', count: 4 }));
    await tick(30);
    setLocale('en');
    const out = renderToStaticMarkup(createElement(InspectorPanel));
    expect(out).toContain('Inspector');
    expect(out).toContain('Chat with Ada');
    expect(out).toContain('hello there');
    expect(out).toContain('1.2 s');
    expect(out).toContain('×4');
    expect(out).toContain('3 events');
    expect(out.match(/class="lb-insp-row"/g)).toHaveLength(3);
    expect(out).toContain('Prompts');
    expect(out).toContain('Export');
  });

  it('reads in Arabic, and says when it is off', async () => {
    const f = fakeBridge({ enabled: false });
    setInspectorBridge(f.bridge);
    await tick();
    setLocale('ar');
    await tick(50);
    // the panel can't open while off; drawn anyway it says so
    const out = renderToStaticMarkup(createElement(InspectorPanel));
    expect(out).toContain('المفتش متوقف');
    expect(out).toContain('شغّل');
    expect(out).toContain('لا أحداث');
    setLocale('en');
  });
});
