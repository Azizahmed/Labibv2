/**
 * LABIB (owner, wave 2 #13): in the agent's and the team's side panels, New chat («محادثة جديدة») sits at the row's
 * start, the right in Arabic and the left in English, and a thread row's two lines (its title and its last message)
 * align the same way: to the panel's start, each in its own direction (dir="auto") so an English line cuts at its own end.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import type { Bot, Group, Thread } from '@appubot/protocol';

describe('New chat and the thread rows in the side panels', async () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { innerWidth: 1400, addEventListener() {}, removeEventListener() {} }; });
  (await import('@labib/ui/i18n')).installTranslations();
  addTranslations(TRANSLATIONS);
  const { getState, setState, useStore } = await import('../../lib/store');
  const seed = (p: Partial<ReturnType<typeof getState>>) => { setState(p); Object.assign(useStore.getInitialState(), p); };
  const { RightPanel } = await import('../../components/layout/RightPanel');
  const { ThreadRow } = await import('./ThreadSwitcher');
  const bots = [{ id: 'bot_hisham', name: 'Hisham', job: 'Help-page writer', color: '#c0602f' }] as unknown as Bot[];
  const group = {
    id: 'grp_care', name: 'Customer care', botIds: ['bot_hisham'], leadId: 'bot_hisham', working: [], workingIn: {}, createdAt: 1, lastMessagePreview: '',
    chats: [{ id: 'grp_care', title: 'Refund for order 1182', lastMessagePreview: 'Sent the refund', createdAt: 1 }], currentChatId: 'grp_care',
  } as unknown as Group;
  const thread = { id: 'thr_1', botId: 'bot_hisham', title: 'Help-page writer setup', lastMessagePreview: "No, I can't create photos", status: 'idle', createdAt: 1, updatedAt: 2 } as unknown as Thread;
  const panel = () => renderToStaticMarkup(createElement(RightPanel));
  /** the row that holds New chat: its classes */
  const newChatRow = (html: string, label: string) => html.slice(0, html.indexOf(label)).split('<div class="').pop()!.split('"')[0]!;

  beforeEach(() => { setLocale('en'); });
  afterAll(() => { setLocale('en'); });

  it("puts New chat at the start of the agent's panel", () => {
    seed({ bots, groups: [], threads: [thread], selectedBotId: 'bot_hisham', selectedGroupId: null, rightOpen: true, rightTab: 'threads', modal: null });
    const row = newChatRow(panel(), 'New thread');
    expect(row).toContain('justify-start');
    expect(row).not.toContain('justify-end');
  });

  it("puts New chat at the start of the team's panel", () => {
    seed({ bots, groups: [group], selectedBotId: 'bot_hisham', selectedGroupId: 'grp_care', rightOpen: true, rightTab: 'threads', modal: null });
    const row = newChatRow(panel(), 'New thread');
    expect(row).toContain('justify-start');
    expect(row).not.toContain('justify-end');
  });

  it("aligns a thread row's title and last message to the panel's start, each in its own direction", () => {
    const html = renderToStaticMarkup(createElement(ThreadRow, {
      t: thread, active: false, onScreen: false, unread: false, waiting: false, now: 3, renaming: false,
      onHover: () => undefined, onOpen: () => undefined, onRename: () => undefined, onRenamed: () => undefined,
    }));
    // the title sits at the start of its row (a flex row); the preview, a line of its own, follows the panel's side
    expect(html).toMatch(/<span dir="auto" class="[^"]*\[text-align:-webkit-match-parent\][^"]*">No, I can/);
    expect(html).toMatch(/<span dir="auto" class="min-w-0 truncate[^"]*">Help-page writer setup/);
  });

  it('asks for the panel\'s alignment in the only spelling Chromium reads (-webkit-match-parent; plain match-parent is dropped)', () => {
    for (const f of ['ThreadSwitcher.tsx', '../groups/TeamPanel.tsx']) {
      const src = readFileSync(join(__dirname, f), 'utf8');
      expect(src, f).toContain('[text-align:-webkit-match-parent]');
      expect(src, f).not.toContain('[text-align:match-parent]');
    }
  });

  it("does the same in the team's thread rows", () => {
    seed({ bots, groups: [group], selectedBotId: 'bot_hisham', selectedGroupId: 'grp_care', rightOpen: true, rightTab: 'threads', modal: null });
    expect(panel()).toMatch(/<span dir="auto" class="[^"]*\[text-align:-webkit-match-parent\][^"]*">Sent the refund/);
  });
});
