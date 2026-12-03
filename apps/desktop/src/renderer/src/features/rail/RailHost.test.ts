/**
 * LABIB: the rail's chats icon (finding #76): from My tasks, Settings, the Marketplace or Hire a team it goes back to the
 * chats, to the conversation last open, and opens the chats panel if it was hidden; it is active while the chat shows.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Bot } from '@appubot/protocol';

describe('the rail\'s chats icon', async () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} }; });
  (await import('@labib/ui/i18n')).installTranslations();
  const { getState, setState } = await import('../../lib/store');
  const { openTasks, tasksUi, closeTasks } = await import('@labib/ui/tasks');
  const { chatsPanelOpen, setChatsPanelOpen } = await import('@labib/ui/rail');
  const { getHireUi, openHire } = await import('@labib/ui/hire');
  const { ChatsRailSlot, goToChats } = await import('./RailHost');
  const bots = [{ id: 'bot_a', name: 'Appu' }, { id: 'bot_b', name: 'Ledger' }] as unknown as Bot[];
  const pressed = () => /aria-label="Chats" aria-pressed="(true|false)"/.exec(renderToStaticMarkup(createElement(ChatsRailSlot)))?.[1];

  beforeEach(() => {
    closeTasks();
    setChatsPanelOpen(true);
    setState({ bots, selectedBotId: 'bot_b', selectedGroupId: null, settingsSection: null, appsOpen: false });
  });

  it('leaves My tasks, Settings and the Marketplace for the bot last open, and opens the hidden panel', () => {
    openTasks();
    setState({ settingsSection: 'usage', appsOpen: true });
    setChatsPanelOpen(false);
    expect(pressed()).toBe('false');
    goToChats();
    expect(tasksUi().open).toBe(false);
    expect(getState()).toMatchObject({ settingsSection: null, appsOpen: false, selectedBotId: 'bot_b', selectedGroupId: null });
    expect(chatsPanelOpen()).toBe(true);
    expect(pressed()).toBe('true');
  });

  it('leaves Hire a team too', () => {
    openHire({} as Parameters<typeof openHire>[0]);
    expect(getHireUi().page).toBe('gallery');
    expect(pressed()).toBe('false');
    goToChats();
    expect(getHireUi().page).toBeNull();
    expect(pressed()).toBe('true');
  });

  it('goes back to a room when a room was open, and to the first bot when nothing was', () => {
    setState({ selectedGroupId: 'grp_1', settingsSection: 'general' });
    goToChats();
    expect(getState()).toMatchObject({ selectedGroupId: 'grp_1', settingsSection: null });
    setState({ selectedGroupId: null, selectedBotId: null });
    goToChats();
    expect(getState().selectedBotId).toBe('bot_a');
  });
});
