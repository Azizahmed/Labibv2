/**
 * LABIB (wave 4): the chat's tabs. Home is the agent's chat and has no ✕; Conversation, its voice conversation, opens
 * (made on the computer the first time), closes and opens again with what was said; a call runs in that thread, never
 * in Home; a call goes on while Home is on screen and ends when its tab closes; its end is told to the computer, which
 * has the agent remember what was said.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Bot, Message, Thread } from '@appubot/protocol';

// the call itself (microphone, speech) isn't run here: what the tab asks of it is
const voice = vi.hoisted(() => ({ startVoice: vi.fn(), endVoice: vi.fn() }));
vi.mock('../voice/useVoiceConversation', () => voice);
// the computer: `threads.voice` answers with the agent's voice conversation
const gateway = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../../lib/gateway', async (orig) => ({ ...(await orig<typeof import('../../lib/gateway')>()), rpc: gateway.rpc }));
// a server render reads a store's first state: read this one as the test sets it
vi.mock('../../lib/store', async (orig) => {
  const real = await orig<typeof import('../../lib/store')>();
  const useStore = Object.assign(<T,>(sel: (s: ReturnType<typeof real.getState>) => T): T => sel(real.getState()), real.useStore);
  return { ...real, useStore };
});

const base = { providerId: 'claude-code', cwd: '/x', status: 'idle', modes: [], models: [], efforts: [], fastAvailable: false, fast: false, commands: [], source: 'desktop', lastMessagePreview: '', updatedAt: 1 } satisfies Partial<Thread>;
const home: Thread = { ...base, id: 'thr_home', botId: 'b1', title: 'Chat', createdAt: 1, lastActiveAt: 5 };
const talk: Thread = { ...base, id: 'thr_voice', botId: 'b1', title: 'New thread', createdAt: 2, lastActiveAt: 0, voice: true };
const bot = { id: 'b1', name: 'Echo', shape: 'circle', color: '#4C8DFF', pinned: false } as unknown as Bot;
const said: Message = { id: 'm1', threadId: talk.id, role: 'user', parts: [{ type: 'text', text: 'Said in the call' }], status: 'complete', via: 'desktop', createdAt: 3, updatedAt: 3 };

describe("the chat's tabs (wave 4)", async () => {
  beforeAll(async () => {
    (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {}, innerWidth: 1280, location: { search: '' } };
    (await import('@labib/ui/i18n')).installTranslations();
  });
  const store = await import('../../lib/store');
  const { ChatTabs, chatTabsOf } = await import('./ChatTabs');
  const { closeConversation, openConversation, showHome } = await import('./conversationTab');
  const { getState, setState, mergeConversation } = store;
  const { noteCallEnded } = await import('../voice/callEnded');

  beforeEach(() => {
    setState({ bots: [bot], threads: [home], selectedBotId: 'b1', selectedThreadId: home.id, selectedGroupId: null, settingsSection: null, threadPick: {}, voiceTab: {}, voiceMode: null, convo: {}, convoLru: [], unread: {} });
    gateway.rpc.mockImplementation(async (method: string) => {
      if (method === 'threads.callEnded') return { ok: true };
      if (method !== 'threads.voice') throw new Error(`unexpected ${method}`);
      return talk;
    });
  });
  afterEach(() => { vi.clearAllMocks(); });

  const tabsHtml = () => renderToStaticMarkup(createElement(ChatTabs, { bot }));
  const closeButtons = (html: string) => html.match(/aria-label="Close the Conversation tab"/g)?.length ?? 0;

  it('always shows Home, which has no ✕: only the Conversation tab closes', async () => {
    expect(chatTabsOf({ voiceTab: undefined, onVoice: false })).toEqual({ tabs: ['home'], current: 'home' });
    let html = tabsHtml();
    expect(html).toContain('>Home<');
    expect(html).not.toContain('>Conversation<');
    expect(closeButtons(html)).toBe(0);

    await openConversation('b1');
    html = tabsHtml();
    expect(html).toMatch(/role="tab" aria-selected="false"[^>]*>.*Home/);
    expect(html).toMatch(/role="tab" aria-selected="true"[^>]*>.*Conversation/);
    // one ✕, and it is the Conversation tab's
    expect(closeButtons(html)).toBe(1);
    expect(html.slice(html.indexOf('data-chat-tab="voice"'))).toContain('aria-label="Close the Conversation tab"');
    // Home on screen: the Conversation tab stays in the bar, Home still has no ✕
    showHome('b1');
    expect(getState().selectedThreadId).toBe(home.id);
    expect(chatTabsOf({ voiceTab: getState().voiceTab.b1, onVoice: false })).toEqual({ tabs: ['home', 'voice'], current: 'home' });
    expect(closeButtons(tabsHtml())).toBe(1);
  });

  it('opens the Conversation tab, closes it, and opens it again with what was said', async () => {
    await openConversation('b1');
    expect(gateway.rpc).toHaveBeenCalledWith('threads.voice', { botId: 'b1' });
    expect(getState().voiceTab).toEqual({ b1: 'shown' });
    expect(getState().selectedThreadId).toBe(talk.id);
    mergeConversation(talk.id, [said]);

    closeConversation('b1');
    expect(getState().voiceTab).toEqual({});
    expect(getState().selectedThreadId).toBe(home.id);
    // the thread and what was said in it stay
    expect(getState().threads.some((t) => t.id === talk.id)).toBe(true);

    await openConversation('b1');
    // found in the store this time: not made again
    expect(gateway.rpc).toHaveBeenCalledTimes(1);
    expect(getState().selectedThreadId).toBe(talk.id);
    expect(getState().convo[talk.id]?.byId.m1).toMatchObject({ parts: [{ text: 'Said in the call' }] });
  });

  it('runs a call in the voice conversation, never in Home', async () => {
    await openConversation('b1', { call: true });
    expect(voice.startVoice).toHaveBeenCalledWith('b1', talk.id);
    expect(voice.startVoice).not.toHaveBeenCalledWith('b1', home.id);
    // Home's thread is still Home's: the pick and the current chat never become the voice one
    showHome('b1');
    expect(store.threadFor(getState(), 'b1')).toBe(home.id);
    // a call already on there isn't started again
    setState({ voiceMode: { botId: 'b1', threadId: talk.id } });
    await openConversation('b1', { call: true });
    expect(voice.startVoice).toHaveBeenCalledTimes(1);
  });

  it('ends a live call when the Conversation tab closes, and only then (Home on screen keeps it on)', async () => {
    await openConversation('b1', { call: true });
    setState({ voiceMode: { botId: 'b1', threadId: talk.id } });
    const vm = getState().voiceMode!;
    expect(store.voiceCallOffScreen(getState(), vm)).toBe(false);
    showHome('b1');
    expect(store.voiceCallOffScreen(getState(), vm)).toBe(false);
    expect(voice.endVoice).not.toHaveBeenCalled();

    closeConversation('b1');
    expect(voice.endVoice).toHaveBeenCalledTimes(1);
    expect(store.voiceCallOffScreen(getState(), vm)).toBe(true);
    // leaving the agent ends it as before
    setState({ voiceTab: { b1: 'shown' }, selectedBotId: 'b2' });
    expect(store.voiceCallOffScreen(getState(), vm)).toBe(true);
  });

  it('tells the computer a call in the Conversation thread ended, once per call, so the agent remembers it', async () => {
    await openConversation('b1');
    noteCallEnded(talk.id);
    expect(gateway.rpc).toHaveBeenCalledWith('threads.callEnded', { id: talk.id });
    // a call in the chat (a computer from before the tab), or none: no word (leaving the chat does it there)
    gateway.rpc.mockClear();
    noteCallEnded(home.id);
    noteCallEnded(null);
    expect(gateway.rpc).not.toHaveBeenCalled();
    // every way a call ends goes through the session's end, which says it once (only while the call was alive)
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../voice/useVoiceConversation.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/end\(\): void \{\s*\/\/[^\n]*\n\s*if \(this\.alive\) noteCallEnded\(this\.threadId\);\s*this\.alive = false;/);
  });
});

