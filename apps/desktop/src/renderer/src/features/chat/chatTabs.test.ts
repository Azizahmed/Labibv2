/**
 * LABIB (wave 4, wave 5): the chat's tabs. Home is the agent's chat and has no ✕; Conversation, its voice conversation, opens
 * (made on the computer the first time), closes and opens again with what was said; a call runs in that thread, never
 * in Home; a call goes on while Home is on screen and ends when its tab closes; its end is told to the computer, which
 * has the agent remember what was said.
 * Wave 5: Home reads the agent's picture and name; "+" opens a new thread in a tab; a thread opened from the Threads
 * tab opens or comes back in its tab, and closing it closes the tab only; each agent keeps its own tabs, kept on this
 * device across launches.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Bot, Message, Thread } from '@appubot/protocol';

// this device's storage (the store keeps the tabs there)
const storage = vi.hoisted(() => {
  const m = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k),
  };
  return m;
});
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
const bot2 = { id: 'b2', name: 'Nour', shape: 'circle', color: '#4C8DFF', pinned: false } as unknown as Bot;
const older: Thread = { ...base, id: 'thr_older', botId: 'b1', title: 'Invoices', createdAt: 0, lastActiveAt: 3, updatedAt: 3 };
const other: Thread = { ...base, id: 'thr_b2', botId: 'b2', title: 'Hello', createdAt: 1, lastActiveAt: 4 };
const said: Message = { id: 'm1', threadId: talk.id, role: 'user', parts: [{ type: 'text', text: 'Said in the call' }], status: 'complete', via: 'desktop', createdAt: 3, updatedAt: 3 };

describe("the chat's tabs (wave 4)", async () => {
  beforeAll(async () => {
    (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {}, innerWidth: 1280, location: { search: '' } };
    (await import('@labib/ui/i18n')).installTranslations();
  });
  const store = await import('../../lib/store');
  const { ChatTabs, chatTabsOf } = await import('./ChatTabs');
  const { BotAvatar } = await import('../../components/ui');
  const { closeConversation, openConversation, showHome } = await import('./conversationTab');
  const actions = await import('../../lib/actions');
  const { tabsOf, VOICE } = await import('../../lib/chatTabs');
  const { getState, setState, mergeConversation, ui } = store;
  const { noteCallEnded } = await import('../voice/callEnded');

  beforeEach(() => {
    setState({ bots: [bot, bot2], threads: [home, older, other], selectedBotId: 'b1', selectedThreadId: home.id, selectedGroupId: null, settingsSection: null, threadPick: {}, chatTabs: {}, voiceMode: null, convo: {}, convoLru: [], unread: {}, hydrated: true });
    made = 0;
    gateway.rpc.mockImplementation(async (method: string, p: { botId?: string; id?: string; fresh?: boolean }) => {
      if (method === 'threads.callEnded') return { ok: true };
      if (method === 'threads.voice') return talk;
      if (method === 'threads.start') { made++; return { ...home, id: `thr_new${made}`, title: 'New thread', createdAt: 10 + made, lastActiveAt: 10 + made, fresh: p.fresh }; }
      if (method === 'threads.history') return { messages: [], hasMore: false };
      if (method === 'threads.list') return getState().threads.filter((x) => x.botId === p.botId);
      if (method === 'threads.delete') return { ok: true };
      throw new Error(`unexpected ${method}`);
    });
  });
  let made = 0;
  afterEach(() => { vi.clearAllMocks(); });

  const tabsHtml = (b: Bot = bot) => renderToStaticMarkup(createElement(ChatTabs, { bot: b }));
  const closeButtons = (html: string) => html.match(/aria-label="Close the Conversation tab"/g)?.length ?? 0;
  const tabNames = (html: string) => [...html.matchAll(/role="tab" aria-selected="(true|false)"[^>]*?(?:title="([^"]*)"|aria-label="([^"]*)")/g)].map((m) => `${m[1] === 'true' ? '*' : ''}${m[2] ?? m[3]}`);
  const tabs = () => tabsOf(getState().chatTabs, 'b1');

  it('always shows Home, which has no ✕: only the Conversation tab closes', async () => {
    expect(chatTabsOf({ tabs: { open: [], on: null }, threads: [] })).toEqual({ tabs: ['home'], current: 'home' });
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
    expect(html.slice(html.indexOf('data-id="voice"'))).toContain('aria-label="Close the Conversation tab"');
    // Home on screen: the Conversation tab stays in the bar, Home still has no ✕
    showHome('b1');
    expect(getState().selectedThreadId).toBe(home.id);
    expect(chatTabsOf({ tabs: tabs(), threads: getState().threads })).toEqual({ tabs: ['home', 'voice'], current: 'home' });
    expect(closeButtons(tabsHtml())).toBe(1);
  });

  it('opens the Conversation tab, closes it, and opens it again with what was said', async () => {
    await openConversation('b1');
    expect(gateway.rpc).toHaveBeenCalledWith('threads.voice', { botId: 'b1' });
    expect(tabs()).toEqual({ open: [VOICE], on: VOICE });
    expect(getState().selectedThreadId).toBe(talk.id);
    mergeConversation(talk.id, [said]);

    closeConversation('b1');
    expect(tabs()).toEqual({ open: [], on: null });
    expect(getState().selectedThreadId).toBe(home.id);
    // the thread and what was said in it stay
    expect(getState().threads.some((t) => t.id === talk.id)).toBe(true);

    await openConversation('b1');
    // found in the store this time: not made again
    expect(gateway.rpc).toHaveBeenCalledTimes(1);
    expect(getState().selectedThreadId).toBe(talk.id);
    expect(getState().convo[talk.id]?.byId.m1).toMatchObject({ parts: [{ text: 'Said in the call' }] });
  });

  it('deletes the voice conversation from its row, once the person agreed: its tab closes, Home stays, and it can be made again', async () => {
    const { VoiceConversationRow } = await import('./ThreadsPanel');
    const { deleteConversation } = await import('./conversationTab');
    const row = () => renderToStaticMarkup(createElement(VoiceConversationRow, { botId: 'b1' }));
    const bin = 'aria-label="Delete the voice conversation"';
    const asked = () => getState().modal as unknown as { title: string; onConfirm: () => void } | null;
    setState({ modal: null });
    // nothing said yet: nothing to delete
    expect(row()).not.toContain(bin);
    deleteConversation('b1');
    expect(asked()).toBeNull();

    await openConversation('b1');
    expect(row()).toContain(bin);
    // not while a call is on
    setState({ voiceMode: { botId: 'b1', threadId: talk.id } });
    expect(row()).not.toContain(bin);
    setState({ voiceMode: null });

    deleteConversation('b1');
    // asked first: nothing has gone
    expect(asked()?.title).toBeTruthy();
    expect(getState().threads.some((t) => t.id === talk.id)).toBe(true);
    expect(tabs().open).toEqual([VOICE]);

    asked()!.onConfirm();
    await vi.waitFor(() => expect(gateway.rpc).toHaveBeenCalledWith('threads.delete', { id: talk.id }));
    expect(getState().threads.some((t) => t.id === talk.id)).toBe(false);
    expect(tabs()).toEqual({ open: [], on: null });
    expect(getState().selectedThreadId).toBe(home.id);
    expect(row()).not.toContain(bin);

    await openConversation('b1');
    expect(gateway.rpc.mock.calls.filter(([m]) => m === 'threads.voice')).toHaveLength(2);
  });

  it("asks before deleting an agent in the interface's language", async () => {
    const { TRANSLATIONS, addTranslations, setLocale } = await import('@appubot/chat-core');
    addTranslations(TRANSLATIONS);
    const title = () => (getState().modal as unknown as { title: string }).title;
    actions.deleteBot(bot, { body: '', confirmLabel: '' });
    expect(title()).toBe('Delete Echo?');
    setLocale('ar');
    try {
      // the Arabic words load a moment after the switch
      await vi.waitFor(() => { actions.deleteBot(bot, { body: '', confirmLabel: '' }); expect(title()).toBe('حذف Echo؟'); });
    } finally { setLocale('en'); }
  });

  it("asks before removing one of an app's accounts in the interface's language", async () => {
    const { TRANSLATIONS, addTranslations, setLocale } = await import('@appubot/chat-core');
    addTranslations(TRANSLATIONS);
    const { accountName, removeAccount } = await import('../apps/appsData');
    const asked = () => {
      const c = { connectedAccountId: 'ca1', slug: 'gmail' } as unknown as Parameters<typeof removeAccount>[1];
      removeAccount({ name: 'Gmail' }, c, accountName(c, 1));
      return getState().modal as unknown as { title: string; body: string; confirmLabel: string };
    };
    expect(asked()).toMatchObject({ title: 'Remove Account 2?', confirmLabel: 'Remove' });
    setLocale('ar');
    try {
      await vi.waitFor(() => expect(asked()).toMatchObject({ title: 'إزالة الحساب 2؟', confirmLabel: 'إزالة' }));
      expect(asked().body).toBe('لن يصل الوكلاء إلى هذا الحساب في Gmail، وتبقى حساباتك الأخرى فيه مربوطة.');
    } finally { setLocale('en'); }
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
    setState({ chatTabs: { b1: { open: [VOICE], on: VOICE } }, selectedBotId: 'b2' });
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
  // ---------- wave 5 ----------

  it("reads Home as the agent's face and name, with no ✕: the face the agents list draws, chosen look or not", () => {
    let html = tabsHtml();
    expect(html).toContain('aria-label="Echo, Home"');
    expect(html).toContain('>Echo<');
    expect(html).toContain('>Home<');
    // wave 5 fix: an agent that never picked a look wears its default face here too, as in the list (not Labib's mark)
    const face = (h: string) => h.slice(h.indexOf('data-fixed="true"'), h.indexOf('lb-tab-add'));
    expect(face(html)).toContain('lb-bot');
    expect(face(html)).not.toMatch(/<img[^>]*src=/);
    // the very face the agents list draws for it (Sidebar: `<BotAvatar bot={b} … still />`)
    const listFace = renderToStaticMarkup(createElement(BotAvatar, { bot, size: 18, still: true }));
    // (its drawing's ids are React's own, different in each render)
    const shape = (h: string) => h.replace(/lb-_R_[A-Za-z0-9]+_/g, 'lb-id');
    expect(shape(face(html))).toContain(shape(listFace));
    html = tabsHtml({ ...bot, avatarStyle: { kind: 'shape' } } as unknown as Bot);
    expect(html.match(/class="lb-bot"/g)).toHaveLength(1);
    expect(html).not.toMatch(/data-fixed="true"[^]*?aria-label="Close/);
  });

  it('lets Home give way in a short bar so the tab on screen keeps its words and its ✕', async () => {
    const { HOME_NAME, HOME_FULL_ONLY } = await import('./ChatTabs');
    // under 420 px of bar: no "· Home", a shorter name; under 300 px: the picture alone
    expect(HOME_FULL_ONLY).toContain('@max-[420px]/tabs:hidden');
    expect(HOME_NAME).toContain('@max-[420px]/tabs:max-w-24');
    expect(HOME_NAME).toContain('@max-[300px]/tabs:hidden');
    // the bar's column is the container they measure
    const { readFileSync } = await import('node:fs');
    expect(readFileSync(new URL('./ChatHeader.tsx', import.meta.url), 'utf8')).toMatch(/className="@container\/tabs [^"]*"><ChatTabs bot=\{bot\} \/>/);
    // with only its picture showing, Home is still named, and says its name as a tooltip
    const html = tabsHtml();
    expect(html).toMatch(/title="Echo, Home" aria-label="Echo, Home"/);
    // the tab on screen keeps room for its words and its ✕
    const css = readFileSync(new URL('../../../../../../../labib/packages/ui/src/segmented/segmented.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.lb-tab\[data-on\]:not\(\[data-fixed\]\) \{ min-width: 112px; \}/);
  });

  // re-check of b849cc9: with "·" and "Home" in `display: contents` spans their text ran together in one flex item, so
  // the tab's gap fell before the dot only ("Assistant ·Home", «Assistant ·الرئيسية»)
  it('reads "Name · Home" with the gap on both sides of the dot', async () => {
    const { HOME_FULL_ONLY } = await import('./ChatTabs');
    expect(HOME_FULL_ONLY.split(/\s+/)).not.toContain('contents');
    const html = tabsHtml();
    // the dot and "Home" are flex items of their own, each a sibling of the name
    expect(html).toContain(`<span aria-hidden="true" class="text-muted ${HOME_FULL_ONLY}">·</span><span class="${HOME_FULL_ONLY}">Home</span>`);
  });

  // the owner, 2026-12-09: the "+" follows the last tab, as a browser's does (it sat right after Home before)
  const strip = (html: string) => [...html.matchAll(/data-id="([^"]+)"|class="(lb-tab-add)"/g)].map((m) => m[1] ?? m[2]);
  it('puts the "+" right after Home while only Home is open, named and with a tooltip', () => {
    expect(strip(tabsHtml())).toEqual(['home', 'lb-tab-add']);
    expect(tabsHtml()).toMatch(/<button type="button" class="lb-tab-add" aria-label="New thread">/);
  });

  it('puts the "+" after the last tab once tabs are open, the Conversation tab among them, in either language', async () => {
    ui.openTab('b1', older.id);
    await openConversation('b1');
    expect(strip(tabsHtml())).toEqual(['home', older.id, 'voice', 'lb-tab-add']);
    // in Arabic the order is the same (the bar's direction puts it on the left, after the last tab in reading order)
    const { TRANSLATIONS, addTranslations, setLocale } = await import('@appubot/chat-core');
    addTranslations(TRANSLATIONS);
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    try {
      const ar = tabsHtml();
      expect(strip(ar)).toEqual(['home', older.id, 'voice', 'lb-tab-add']);
      expect(ar).toContain('class="lb-tab-add" aria-label="محادثة جديدة"');
    } finally { setLocale('en'); }
  });

  it('"+" makes a new thread on the computer and opens it in a tab after the others, on screen', async () => {
    ui.openTab('b1', older.id);
    const t1 = await actions.startThread('b1');
    // Home's empty chat is on screen already: the computer is asked for a new one
    // Home's empty chat is on screen already: the computer is asked for a new one, a quiet one (no opening turn)
    expect(gateway.rpc).toHaveBeenCalledWith('threads.start', { botId: 'b1', fresh: true, quiet: true });
    expect(t1?.id).toBe('thr_new1');
    expect(tabs()).toEqual({ open: [older.id, 'thr_new1'], on: 'thr_new1' });
    expect(getState().selectedThreadId).toBe('thr_new1');
    // Home keeps its thread although the new one is now the agent's current chat
    expect(store.homeThreadFor(getState(), 'b1')).toBe(home.id);
    await actions.startThread('b1');
    expect(tabs()).toEqual({ open: [older.id, 'thr_new1', 'thr_new2'], on: 'thr_new2' });
    expect(tabNames(tabsHtml())).toEqual(['Echo, Home', 'Invoices', 'New thread', '*New thread']);
  });

  it('"+" on a fresh start (nothing pinned yet) still opens a tab and leaves Home its chat', async () => {
    expect(getState().threadPick).toEqual({});
    await actions.startThread('b1');
    expect(tabs()).toEqual({ open: ['thr_new1'], on: 'thr_new1' });
    expect(getState().threadPick).toEqual({ b1: home.id });
    showHome('b1');
    expect(getState().selectedThreadId).toBe(home.id);
  });

  it('opens a new thread tab quiet, and closing it unused leaves no empty thread behind; a used one stays', async () => {
    const t1 = await actions.startThread('b1');
    await vi.waitFor(() => expect(getState().convo[t1!.id]?.loaded).toBe(true));
    expect(gateway.rpc).toHaveBeenCalledWith('threads.start', expect.objectContaining({ quiet: true }));
    // titled "New thread" until the person writes (no greeting turn names it)
    expect(tabNames(tabsHtml())).toContain('*New thread');
    actions.closeThreadTab('b1', t1!.id);
    expect(tabs()).toEqual({ open: [], on: null });
    expect(gateway.rpc).toHaveBeenCalledWith('threads.delete', { id: t1!.id, ifEmpty: true });
    // a thread with something in it only closes its tab
    gateway.rpc.mockClear();
    await actions.openThread(older.id);
    setState({ threads: getState().threads.map((x) => (x.id === older.id ? { ...x, lastMessagePreview: 'March invoices' } : x)) });
    actions.closeThreadTab('b1', older.id);
    expect(tabs()).toEqual({ open: [], on: null });
    expect(gateway.rpc).not.toHaveBeenCalledWith('threads.delete', expect.anything());
    // nor one with words typed and not sent yet
    const t2 = await actions.startThread('b1');
    await vi.waitFor(() => expect(getState().convo[t2!.id]?.loaded).toBe(true));
    const { drafts } = await import('./attachments');
    drafts.set(`thread:${t2!.id}`, 'half a thought');
    actions.closeThreadTab('b1', t2!.id);
    expect(gateway.rpc).not.toHaveBeenCalledWith('threads.delete', expect.anything());
    drafts.delete(`thread:${t2!.id}`);
  });

  it('opens a thread from the Threads tab in its tab, or brings its tab back; Home\'s thread shows Home', async () => {
    await actions.openThread(older.id);
    expect(tabs()).toEqual({ open: [older.id], on: older.id });
    expect(getState().selectedThreadId).toBe(older.id);
    showHome('b1');
    expect(getState().selectedThreadId).toBe(home.id);
    await actions.openThread(older.id);
    expect(tabs()).toEqual({ open: [older.id], on: older.id });
    await actions.openThread(home.id);
    expect(tabs()).toEqual({ open: [older.id], on: null });
    expect(getState().selectedThreadId).toBe(home.id);
  });

  it('closes a thread tab only: the thread stays and opens again from the Threads tab', async () => {
    await actions.openThread(older.id);
    expect(tabsHtml()).toContain('aria-label="Close Invoices"');
    ui.closeTab('b1', older.id);
    expect(tabs()).toEqual({ open: [], on: null });
    expect(getState().selectedThreadId).toBe(home.id);
    expect(getState().threads.some((x) => x.id === older.id)).toBe(true);
    expect(gateway.rpc).not.toHaveBeenCalledWith('threads.delete', expect.anything());
    await actions.openThread(older.id);
    expect(tabs()).toEqual({ open: [older.id], on: older.id });
    // Home never closes
    ui.closeTab('b1', 'home');
    ui.closeTab('b1', home.id);
    expect(tabs()).toEqual({ open: [older.id], on: older.id });
  });

  it('keeps each agent its own tabs and the one on screen when switching away and back', async () => {
    await actions.openThread(older.id);
    await openConversation('b1');
    await actions.openThread(older.id);
    ui.selectBot('b2');
    expect(getState().selectedThreadId).toBe(other.id);
    expect(tabsOf(getState().chatTabs, 'b2')).toEqual({ open: [], on: null });
    expect(tabNames(tabsHtml(bot2))).toEqual(['*Nour, Home']);
    ui.selectBot('b1');
    expect(tabs()).toEqual({ open: [older.id, VOICE], on: older.id });
    expect(getState().selectedThreadId).toBe(older.id);
  });

  it('keeps a call on while another of the agent\'s tabs is on screen', async () => {
    await openConversation('b1', { call: true });
    setState({ voiceMode: { botId: 'b1', threadId: talk.id } });
    await actions.openThread(older.id);
    expect(store.voiceCallOffScreen(getState(), getState().voiceMode!)).toBe(false);
    await actions.startThread('b1');
    expect(store.voiceCallOffScreen(getState(), getState().voiceMode!)).toBe(false);
    expect(voice.endVoice).not.toHaveBeenCalled();
  });

  it('keeps the tabs, the one on screen and Home\'s thread on this device, and finds them again after a restart', async () => {
    await actions.openThread(older.id);
    await openConversation('b1');
    showHome('b1');
    await actions.openThread(older.id);
    const kept = JSON.parse(storage.get('labib:chatTabs:v1') ?? '{}');
    expect(kept.b1).toEqual({ open: [older.id, VOICE], on: older.id, home: home.id });
    // a new start of the app reads them back
    vi.resetModules();
    const again = await import('../../lib/store');
    expect(again.getState().chatTabs).toEqual({ b1: { open: [older.id, VOICE], on: older.id } });
    expect(again.getState().threadPick).toEqual({ b1: home.id });
    expect(again.threadFor({ threads: [home, older], threadPick: again.getState().threadPick, chatTabs: again.getState().chatTabs }, 'b1')).toBe(older.id);
  });
});

