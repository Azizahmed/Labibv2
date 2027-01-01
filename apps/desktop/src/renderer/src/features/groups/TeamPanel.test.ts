/**
 * LABIB: a team's side panel (the owner's item 3, 2026-12-07). The team's name in its room's header opens it as a bot's
 * name opens the bot's panel, instead of a ⋯ menu; it is the agent panel's layout (picture, name, who is in it, the
 * panel's tabs) with the team's threads and New thread, its members (each opens that agent's own panel), Edit room,
 * Delete room and, on a remote computer, the computer's screen. It says room (غرفة), never group (مجموعة).
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import type { Bot, Group } from '@appubot/protocol';

describe('a team\'s side panel', async () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { innerWidth: 1400, addEventListener() {}, removeEventListener() {} }; });
  (await import('@labib/ui/i18n')).installTranslations();
  addTranslations(TRANSLATIONS);
  const { getState, setState, useStore } = await import('../../lib/store');
  // a page drawn on the server reads the store's first state: these tests draw what they set
  const seed = (p: Partial<ReturnType<typeof getState>>) => { setState(p); Object.assign(useStore.getInitialState(), p); };
  const { RightPanel } = await import('../../components/layout/RightPanel');
  const { GroupHeader } = await import('./GroupView');
  const { TeamMembers, firstTeamTab, openMember, teamAbout, teamMembers, teamTabs } = await import('./TeamPanel');
  const bots = [
    { id: 'bot_adel', name: 'Adel', job: 'Drafts customer replies' },
    { id: 'bot_rana', name: 'Rana', job: '' },
    { id: 'bot_hisham', name: 'Hisham' },
  ] as unknown as Bot[];
  const group = {
    id: 'grp_care', name: 'Customer care', botIds: ['bot_adel', 'bot_rana', 'bot_hisham'], leadId: 'bot_rana', working: [], workingIn: {},
    createdAt: 1, lastMessagePreview: '',
    chats: [{ id: 'grp_care', title: 'Refund for order 1182', lastMessagePreview: 'Sent the refund', createdAt: 1 }, { id: 'gch_2', title: '', lastMessagePreview: '', createdAt: 2 }],
    currentChatId: 'gch_2',
  } as unknown as Group;
  const panel = () => renderToStaticMarkup(createElement(RightPanel));

  beforeEach(() => {
    setLocale('en');
    seed({ bots, groups: [group], selectedBotId: 'bot_adel', selectedGroupId: 'grp_care', rightOpen: true, rightTab: 'threads', modal: null });
  });
  afterAll(() => { setLocale('en'); });

  it('opens beside a team\'s room with its picture, name, members line and tabs', () => {
    const html = panel();
    expect(html).toContain('aria-label="Room name: Customer care');
    expect(html).toContain('Adel, Rana and Hisham, led by Rana');
    expect(html).toMatch(/role="tab"[^>]*>.*Threads/);
    expect(html).toMatch(/role="tab"[^>]*>.*Members/);
    // the threads, latest first, with New thread at the tab's top
    expect(html).toContain('New thread');
    expect(html.indexOf('aria-selected="true"')).toBeLessThan(html.indexOf('Refund for order 1182'));
    // not the bot's own panel
    expect(html).not.toContain('Advanced');
  });

  it('has the computer\'s screen only on a remote computer', () => {
    expect(teamTabs(false)).toEqual(['threads', 'members']);
    expect(teamTabs(true)).toEqual(['threads', 'members', 'computer']);
    expect(firstTeamTab('computer', true)).toBe('computer');
    expect(firstTeamTab('computer', false)).toBe('threads');
    expect(firstTeamTab('bot', true)).toBe('threads');
  });

  it('says who is in the team, and who leads it', () => {
    expect(teamAbout(group, teamMembers(group, bots))).toBe('Adel, Rana and Hisham, led by Rana');
    expect(teamAbout({ ...group, leadId: undefined }, teamMembers(group, bots))).toBe('Adel, Rana and Hisham');
    expect(teamAbout(group, [])).toBe('No agents yet');
  });

  it('isolates each name in the members line once, in Arabic, so none of them goes blank', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 30));
    const line = teamAbout(group, teamMembers(group, bots));
    setLocale('en');
    // a name wrapped twice (FSI FSI … PDI PDI) is drawn 0 px wide when Noto Naskh leads the font stack
    expect(line).not.toMatch(/\u2068\u2068|\u2069\u2069/);
    for (const name of ['Adel', 'Rana', 'Hisham']) expect(line).toContain(`\u2068${name}\u2069`);
    expect(line).toContain('بقيادة');
  });

  it('lists the members, each opening its own panel, with Edit room and Delete room', () => {
    const html = renderToStaticMarkup(createElement(TeamMembers, { group, members: teamMembers(group, bots) }));
    for (const name of ['Adel', 'Rana', 'Hisham']) expect(html).toContain(`aria-label="Open ${name}’s panel"`);
    expect(html).toContain('Drafts customer replies');
    expect(html).toContain('>Lead<');
    expect(html).toContain('Edit room');
    expect(html).toContain('Delete room');
  });

  it('cuts an English name, job or message at its own end in the Arabic panel', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 30));
    const members = renderToStaticMarkup(createElement(TeamMembers, { group, members: teamMembers(group, bots) }));
    const threads = panel();
    setLocale('en');
    // each one-line text is its own paragraph (dir="auto" on the element that truncates), not a <bdi> inside an RTL one
    expect(members).toMatch(/<span dir="auto" class="[^"]*truncate[^"]*">Adel<\/span>/);
    expect(members).toMatch(/<span dir="auto" class="[^"]*truncate[^"]*">Drafts customer replies<\/span>/);
    expect(threads).toMatch(/<span dir="auto" class="[^"]*truncate[^"]*">Refund for order 1182<\/span>/);
    expect(threads).toMatch(/<span dir="auto" class="[^"]*truncate[^"]*">Sent the refund<\/span>/);
    expect(members + threads).not.toMatch(/truncate[^"]*"><bdi>/);
  });

  it('opens a member\'s own panel from the team\'s', () => {
    openMember('bot_hisham');
    expect(getState()).toMatchObject({ selectedBotId: 'bot_hisham', selectedGroupId: null, rightOpen: true, rightTab: 'threads' });
  });

  it('is opened and closed by the team\'s name in the room\'s header, which has no ⋯ menu any more', () => {
    seed({ rightOpen: false });
    const html = renderToStaticMarkup(createElement(GroupHeader, { group, chat: group.chats![1]! }));
    expect(html).toContain('aria-label="Customer care details"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('Group actions');
    expect(html).not.toContain('Delete group');
  });

  it('says room, never group or team, in English and Arabic', async () => {
    const { t } = await import('../../lib/i18n');
    expect(t('labib.ft.gr.delete')).toBe('Delete room');
    expect(t('labib.ft.gr.editTitle')).toBe('Edit room');
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 30));
    expect(t('labib.ft.gr.delete')).toBe('حذف الغرفة');
    expect(t('labib.ft.gr.deleteBody')).toContain('الغرفة');
    const html = panel();
    expect(html).toContain('الأعضاء');
    expect(html).toContain('بقيادة');
    expect(html).not.toContain('المجموعة');
    setLocale('en');
  });
});
