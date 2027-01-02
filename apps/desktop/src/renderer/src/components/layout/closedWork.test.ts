// @vitest-environment happy-dom
/**
 * LABIB: a reply nobody is looking at costs the window nothing but its own words (2027-01-02). The closed search and the
 * agents' rows used to go through every chat for each streamed piece of any reply. Counted here in drawings and in
 * chats read, never in time: the dialogs draw nothing while closed, and the rows of agents at rest read no chat. And the
 * mark of an agent that waits for a place is right after every way the app changes its list of chats.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Profiler, act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TRANSLATIONS, addTranslations, botWaits, setLocale } from '@appubot/chat-core';
import type { Bot, Message, Snapshot, Thread } from '@appubot/protocol';
import { installTranslations } from '@labib/ui/i18n';

const { getState, setState, ui, updateMessage, upsertThread, upsertThreads, dropThreads, hydrate, useStore } = await import('../../lib/store');
// the sidebar asks the window's gateway for its workspaces: the in-memory one answers, never connected
vi.stubEnv('VITE_APPUBOT_MOCK', '1');
await (await import('../../lib/gateway')).initGateway();
const { ModalHost } = await import('./ModalHost');
const { Sidebar } = await import('./Sidebar');

const BOTS = 12, EACH = 5;
const bot = (i: number) => ({ id: `b${i}`, name: `Agent ${i}`, job: 'Books', color: '#16C47A', shape: 'circle', order: i, createdAt: i }) as unknown as Bot;
const thread = (i: number, k: number, more: Partial<Thread> = {}) =>
  ({ id: `t${i}_${k}`, botId: `b${i}`, title: `Chat ${k}`, status: 'idle', source: 'desktop', lastMessagePreview: 'Done', commands: [], models: [], modes: [], efforts: [], createdAt: 1, updatedAt: 1, ...more }) as unknown as Thread;
const reply = { id: 'm1', threadId: 't3_0', role: 'agent', status: 'streaming', via: 'desktop', parts: [{ type: 'text', text: '' }], createdAt: 1, updatedAt: 1 } as unknown as Message;
const all = () => Array.from({ length: BOTS }, (_, i) => Array.from({ length: EACH }, (_, k) => thread(i, k))).flat();
/** one more piece of agent 3's reply, in a chat that is not on screen */
const piece = () => act(async () => { updateMessage('t3_0', 'm1', (m) => { m.parts = [{ type: 'text', text: `${(m.parts[0] as { text: string }).text}word ` }]; }); });
const searchOpen = () => !!document.querySelector('[role=dialog] [role=listbox]');
const key = (k: string) => act(async () => { (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); });

let root: Root;
const draw = (el: ReactElement) => act(async () => { root.render(el); });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  installTranslations(); addTranslations(TRANSLATIONS); setLocale('en');
  setState({
    hydrated: true, bots: Array.from({ length: BOTS }, (_, i) => bot(i)), threads: all(), selectedBotId: 'b0', selectedThreadId: 't0_0', modal: null, pendingPermissions: [],
    convo: { t3_0: { ids: ['m1'], byId: { m1: reply }, hasMore: false, loaded: true } } as unknown as ReturnType<typeof getState>['convo'],
  });
  const host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  document.body.replaceChildren();
});

describe('a reply in a chat that is not on screen', () => {
  it('draws no dialog while all are closed, before the search was ever open and after', async () => {
    let drawn = 0;
    await draw(createElement(Profiler, { id: 'dialogs', onRender: () => { drawn++; } }, createElement(ModalHost)));
    drawn = 0;
    for (let i = 0; i < 5; i++) await piece();
    expect(drawn).toBe(0);

    await act(async () => { ui.openModal({ kind: 'quick' }); });
    expect(searchOpen()).toBe(true);
    await key('Escape');
    expect(searchOpen()).toBe(false);
    drawn = 0;
    for (let i = 0; i < 5; i++) await piece();
    expect(drawn).toBe(0);
  });

  it('makes no agent at rest look through the chats', async () => {
    let reads = 0;
    const counted = all().map((t) => Object.defineProperty({ ...t }, 'botId', { enumerable: true, get: () => { reads++; return t.botId; } }));
    setState({ threads: counted });
    await draw(createElement(Sidebar));
    expect(document.body.textContent).toContain('Agent 11');
    reads = 0;
    for (let i = 0; i < 5; i++) await piece();
    expect(reads).toBe(0);
  });
});

describe('the search, opened again', () => {
  it('starts afresh, with what was picked last time at the top', async () => {
    await draw(createElement(ModalHost));
    const open = () => act(async () => { ui.openModal({ kind: 'quick' }); });
    const field = () => document.querySelector<HTMLInputElement>('[role=dialog] input')!;
    const rows = () => [...document.querySelectorAll('[role=dialog] [role=option]')].map((r) => r.textContent ?? '');
    await open();
    await act(async () => { rows(); [...document.querySelectorAll<HTMLElement>('[role=dialog] [role=option]')].find((r) => r.textContent?.includes('Agent 7'))!.click(); });
    expect(searchOpen()).toBe(false);
    expect(getState().selectedBotId).toBe('b7');
    await open();
    expect(field().value).toBe('');
    expect(rows()[0]).toContain('Agent 7');
    // into a page and out of the window from there: the next opening is the first page again
    await act(async () => { [...document.querySelectorAll<HTMLElement>('[role=dialog] [role=option]')].find((r) => r.id && /theme/i.test(r.textContent ?? ''))!.click(); });
    expect(rows()).toHaveLength(3);
    await act(async () => { ui.closeModal(); });
    await open();
    expect(rows().length).toBeGreaterThan(3);
  });
});

describe('the mark of an agent that waits for a place', () => {
  it('is right after every way the store changes its chats, none of which changes a list in place', () => {
    const place = { state: 'waiting' } as unknown as Thread['place'];
    // every list the store ever holds is frozen, its chats too: a change in place would throw
    const freeze = () => { Object.freeze(getState().threads); getState().threads.forEach(Object.freeze); };
    const off = useStore.subscribe(freeze);
    const marks = () => getState().bots.filter((b) => botWaits(getState().threads, b.id)).map((b) => b.id);
    const searched = () => getState().bots.filter((b) => getState().threads.some((t) => t.botId === b.id && t.source !== 'group' && !!t.place)).map((b) => b.id);
    const is = (...ids: string[]) => { expect(marks()).toEqual(ids); expect(searched()).toEqual(ids); };
    try {
      freeze();
      is();
      upsertThread(thread(2, 0, { place, updatedAt: 2 })); is('b2');
      upsertThreads([thread(4, 1, { place, updatedAt: 2 }), thread(5, 9, { place })]); is('b2', 'b4', 'b5');
      upsertThread(thread(2, 0, { updatedAt: 3 })); is('b4', 'b5');
      upsertThread(thread(6, 0, { place, source: 'group', updatedAt: 3 } as Partial<Thread>)); is('b4', 'b5');
      dropThreads(['t5_9']); is('b4');
      const s = getState();
      hydrate({ bots: s.bots, threads: [thread(1, 0, { place })], providers: [], devices: [], settings: s.settings, computer: s.computer, skills: [], routines: [], channels: [], pendingPermissions: [], system: s.system } as unknown as Snapshot);
      is('b1');
    } finally { off(); }
  });
});
