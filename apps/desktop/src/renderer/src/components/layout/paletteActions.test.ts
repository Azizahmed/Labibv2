/**
 * LABIB: New agent and Hire a team in ⌘K's palette (the owner's call, 2026-12-04): the + beside the workspace switcher
 * hides with the chats panel, so the palette Search opens lists both too. They are Actions rows with no query, found by
 * their words in English and in Arabic whichever language the window is in, and each runs what the + menu's row runs.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

describe('New agent and Hire a team in the palette', async () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} }; });
  (await import('@labib/ui/i18n')).installTranslations();
  const { TRANSLATIONS, addTranslations, setLocale, t } = await import('@appubot/chat-core');
  addTranslations(TRANSLATIONS);
  const { setState } = await import('../../lib/store');
  const { closeHire, getHireUi } = await import('@labib/ui/hire');
  const { plusActions, plusMenuItems } = await import('../../features/rail/PlusMenu');
  const { findActions, listedActions } = await import('./QuickSwitcher');

  const first = (q: string) => findActions(q)[0]?.key;
  const arabic = async () => { setLocale('ar'); await vi.waitFor(() => expect(t('labib.rail.newAgent')).toBe('وكيل جديد')); };

  beforeEach(() => {
    setLocale('en');
    setState({ modal: null, selectedBotId: null, selectedThreadId: null });
    if (getHireUi().page) closeHire();
  });

  it('lists both with no query, named as the + menu names them, with its icons', () => {
    const rows = listedActions();
    const agent = rows.find((r) => r.key === 'action:new-bot');
    const hire = rows.find((r) => r.key === 'action:hire');
    const [, plusAgent, plusHire] = plusMenuItems();
    expect(agent?.label).toBe('New agent');
    expect(hire?.label).toBe('Hire a team');
    expect([agent?.label, hire?.label]).toEqual([plusAgent!.label, plusHire!.label]);
    expect([agent?.icon?.displayName, hire?.icon?.displayName]).toEqual([plusAgent!.icon?.displayName, plusHire!.icon?.displayName]);
    expect(rows.indexOf(hire!)).toBe(rows.indexOf(agent!) + 1);
  });

  it('finds them by their English words in English', () => {
    for (const q of ['new agent', 'new', 'agent', 'create agent']) expect(first(q), q).toBe('action:new-bot');
    for (const q of ['hire', 'team', 'hire a team', 'teams']) expect(first(q), q).toBe('action:hire');
  });

  it('finds them by their Arabic words in English too', () => {
    for (const q of ['وكيل', 'وكيل جديد']) expect(first(q), q).toBe('action:new-bot');
    for (const q of ['فريق', 'وظف', 'وظّف فريقًا']) expect(first(q), q).toBe('action:hire');
  });

  it('in Arabic: names them وكيل جديد and وظّف فريقًا, and finds them in either language', async () => {
    await arabic();
    const rows = listedActions();
    expect(rows.find((r) => r.key === 'action:new-bot')?.label).toBe('وكيل جديد');
    expect(rows.find((r) => r.key === 'action:hire')?.label).toBe('وظّف فريقًا');
    for (const q of ['وكيل', 'وكيل جديد', 'new agent', 'agent']) expect(first(q), q).toBe('action:new-bot');
    // "new" alone also names What's new, whose label stays English: New agent is listed, found by its keyword
    expect(findActions('new').map((r) => r.key)).toContain('action:new-bot');
    for (const q of ['فريق', 'وظّف', 'وظف', 'hire', 'team']) expect(first(q), q).toBe('action:hire');
  });

  it('runs what the + menu runs: the new-agent page and the Hire a team gallery', () => {
    findActions('new agent')[0]!.run!();
    expect(getHireUi().page).toBe('agent');
    closeHire();
    findActions('hire')[0]!.run!();
    expect(getHireUi().page).toBe('gallery');
    closeHire();
  });

  it('calls the + menu\'s own actions, each once', () => {
    const agent = vi.spyOn(plusActions, 'newAgent').mockImplementation(() => {});
    const hire = vi.spyOn(plusActions, 'hire').mockImplementation(() => {});
    try {
      findActions('agent')[0]!.run!();
      expect([agent.mock.calls.length, hire.mock.calls.length]).toEqual([1, 0]);
      findActions('team')[0]!.run!();
      expect([agent.mock.calls.length, hire.mock.calls.length]).toEqual([1, 1]);
    } finally {
      agent.mockRestore();
      hire.mockRestore();
    }
  });
});

/** LABIB: Usage, a rail entry (item 49), is in the palette too (rail entries are in the search, 2026-12-05) */
describe('Usage in the palette', async () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} }; });
  (await import('@labib/ui/i18n')).installTranslations();
  const { TRANSLATIONS, addTranslations, setLocale, t } = await import('@appubot/chat-core');
  addTranslations(TRANSLATIONS);
  const { getState, setState } = await import('../../lib/store');
  const { findActions, listedActions } = await import('./QuickSwitcher');

  beforeEach(() => { setLocale('en'); setState({ settingsSection: null }); });

  it('lists Usage with no query and opens Settings › Usage, found by its words in either language', async () => {
    expect(listedActions().find((r) => r.key === 'action:usage')?.label).toBe('Usage');
    for (const q of ['usage', 'limits', 'الاستخدام']) expect(findActions(q)[0]?.key, q).toBe('action:usage');
    findActions('usage')[0]!.run!();
    expect(getState().settingsSection).toBe('usage');
    setLocale('ar');
    await vi.waitFor(() => expect(t('settings.page.usage')).toBe('الاستخدام'));
    expect(listedActions().find((r) => r.key === 'action:usage')?.label).toBe('الاستخدام');
    expect(findActions('usage')[0]?.key).toBe('action:usage');
    setLocale('en');
  });
});

// LABIB: Routines in the palette (wave 3, #5): the rail's new entry is in the search list too, and opens the Routines page
describe('Routines in the palette', async () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} }; });
  (await import('@labib/ui/i18n')).installTranslations();
  const { TRANSLATIONS, addTranslations, setLocale, t } = await import('@appubot/chat-core');
  addTranslations(TRANSLATIONS);
  const { setState } = await import('../../lib/store');
  const { closeRoutines, routinesOpen } = await import('../../features/routines/routinesPage');
  const { findActions, listedActions } = await import('./QuickSwitcher');

  beforeEach(() => { setLocale('en'); closeRoutines(); setState({ settingsSection: null }); });

  it('lists Routines with no query and opens the Routines page, found by its words in either language', async () => {
    expect(listedActions().find((r) => r.key === 'action:routines')?.label).toBe('Routines');
    for (const q of ['routines', 'schedule', 'الروتينات', 'جدولة']) expect(findActions(q).map((r) => r.key), q).toContain('action:routines');
    findActions('routines')[0]!.run!();
    expect(routinesOpen()).toBe(true);
    setLocale('ar');
    await vi.waitFor(() => expect(t('labib.rail.routines')).toBe('الروتينات'));
    expect(listedActions().find((r) => r.key === 'action:routines')?.label).toBe('الروتينات');
    setLocale('en');
  });
});
