/**
 * LABIB: Routines on the rail (wave 3, #5): a lightning after My tasks opens a page of every agent's routines in the main
 * area, grouped under each agent, enabled ones first and the soonest first. It takes the place of My tasks and Settings,
 * leaves for a bot or a chat, and is named Routines («الروتينات»).
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Bot, Routine } from '@appubot/protocol';

describe('the Routines page', async () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} }; });
  (await import('@labib/ui/i18n')).installTranslations();
  const { TRANSLATIONS, addTranslations, setLocale, t } = await import('@appubot/chat-core');
  addTranslations(TRANSLATIONS);
  const { getState, setState, ui, useStore } = await import('../../lib/store');
  const { openTasks, tasksUi, closeTasks } = await import('@labib/ui/tasks');
  const { closeRoutines, openRoutines, routinesOpen, toggleRoutines, leaveRoutinesOnNavigation } = await import('./routinesPage');
  const { routinesByAgent, RoutinesPage } = await import('./RoutinesView');
  const { RoutinesRailSlot } = await import('../rail/RailHost');

  const bots = [{ id: 'a', name: 'Appu' }, { id: 'b', name: 'سند' }, { id: 'c', name: 'Idle' }] as unknown as Bot[];
  const r = (id: string, botId: string, enabled: boolean, nextRunAt: number | null, name = id) => ({ id, botId, enabled, nextRunAt, name, schedule: '0 9 * * *', prompt: 'p' }) as unknown as Routine;

  beforeEach(() => {
    setLocale('en');
    closeTasks();
    closeRoutines();
    setState({ bots, routines: [], settingsSection: null, appsOpen: false, selectedBotId: 'a' });
  });

  it('groups routines under each agent that has some, enabled first and the soonest first', () => {
    const out = routinesByAgent(bots, [r('x', 'b', true, 50), r('p', 'a', false, 10), r('q', 'a', true, 90), r('s', 'a', true, 20)]);
    expect(out.map((g) => g.bot.id)).toEqual(['a', 'b']);
    expect(out[0]!.routines.map((x) => x.id)).toEqual(['s', 'q', 'p']);
  });

  it('takes the place of My tasks and Settings, toggles from the rail and leaves for a bot', () => {
    openTasks();
    setState({ settingsSection: 'general' });
    openRoutines();
    expect(routinesOpen()).toBe(true);
    expect(tasksUi().open).toBe(false);
    expect(getState().settingsSection).toBeNull();
    toggleRoutines();
    expect(routinesOpen()).toBe(false);
    toggleRoutines();
    leaveRoutinesOnNavigation();
    ui.selectBot('b');
    expect(routinesOpen()).toBe(false);
  });

  it('shows each agent\'s routines under its name, with a New routine for that agent', () => {
    // a server render reads the store's first state
    Object.assign(useStore.getInitialState(), { bots, selectedBotId: 'a', routines: [r('x', 'b', true, 50, 'Morning brief'), r('y', 'a', true, 10, 'Tidy')] });
    const html = renderToStaticMarkup(createElement(RoutinesPage));
    expect(html).toContain('<h1');
    expect(html).toContain('Routines');
    expect(html).toContain(t('labib.routines.desc'));
    expect(html).toMatch(/<h2[^>]*><bdi>Appu<\/bdi><\/h2>/);
    expect(html).toMatch(/<h2[^>]*><bdi>سند<\/bdi><\/h2>/);
    expect(html).not.toContain('Idle');
    expect(html).toContain('aria-label="New routine for Appu"');
    expect(html.indexOf('Appu')).toBeLessThan(html.indexOf('سند'));
    expect(html).toContain('Morning brief');
  });

  // LABIB: wave 3 follow-up: with the agent panel open the title and the line beside it shrank together, down to
  // «ا…»; the title keeps its width and the line gives way with its ellipsis
  it('keeps its title whole and lets the line beside it give way first', () => {
    const html = renderToStaticMarkup(createElement(RoutinesPage));
    const h1 = /<h1 class="([^"]*)"/.exec(html)![1]!.split(' ');
    expect(h1).toContain('shrink-0');
    expect(h1).not.toContain('min-w-0');
    expect(html).not.toMatch(/<span class="truncate">Routines<\/span>/);
    const line = new RegExp(`<p class="([^"]*)">${t('labib.routines.desc')}</p>`).exec(html)![1]!.split(' ');
    expect(line).toEqual(expect.arrayContaining(['min-w-0', 'flex-1', 'truncate']));
  });

  it('is a lightning on the rail named Routines, pressed while the page shows, and الروتينات in Arabic', async () => {
    const slot = () => renderToStaticMarkup(createElement(RoutinesRailSlot, { className: 'lb-rail-btn' }));
    expect(slot()).toContain('aria-label="Routines" aria-pressed="false"');
    openRoutines();
    expect(slot()).toContain('aria-pressed="true"');
    setLocale('ar');
    await vi.waitFor(() => expect(t('labib.rail.routines')).toBe('الروتينات'));
    expect(slot()).toContain('aria-label="الروتينات"');
    expect(t('labib.routines.newFor', { name: 'سند' })).toBe('روتين جديد للوكيل سند');
    setLocale('en');
  });
});
