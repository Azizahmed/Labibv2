/**
 * LABIB: Settings is a page in the main area (wave 3, #4). Going back (Esc, its back control, or the rail's gear pressed
 * again: `ui.closeSettings`) returns to where the person was: My tasks on its view, the Routines page, the Marketplace on
 * its view, or the chat. Moving between Settings' own pages keeps that place; leaving for a bot does not come back.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

describe('going back from Settings', async () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} }; });
  const { getState, setState, ui } = await import('../../lib/store');
  const { openTasks, tasksUi, closeTasks } = await import('@labib/ui/tasks');
  const { settingsBack } = await import('./settingsPlace');

  beforeEach(() => {
    closeTasks();
    setState({ settingsSection: null, settingsTarget: null, appsOpen: false, sideView: null, mainPage: null });
  });

  it('returns to My tasks on the view it had, after taking its place', () => {
    openTasks('notes');
    const view = tasksUi().view;
    ui.openSettings('general');
    expect(tasksUi().open).toBe(false);
    expect(getState().settingsSection).toBe('general');
    ui.openSettings('folders'); // a page from Settings' own column keeps the place
    expect(settingsBack()).toEqual({ kind: 'tasks', view });
    ui.closeSettings();
    expect(getState().settingsSection).toBeNull();
    expect(tasksUi()).toMatchObject({ open: true, view });
  });

  it('returns to the Planning page', () => {
    ui.openPage('planning');
    ui.openSettings('instructions');
    expect(getState().sideView).toBeNull();
    ui.closeSettings();
    expect(getState().sideView).toBe('planning');
  });

  it('returns to the Marketplace on its view', () => {
    ui.openApps('skills');
    const view = getState().appsView;
    ui.openSettings('apps');
    expect(getState().appsOpen).toBe(false);
    ui.closeSettings();
    expect(getState()).toMatchObject({ appsOpen: true, appsView: view, settingsSection: null });
  });

  it('returns to the chat when it came from the chat', () => {
    ui.openSettings('about');
    ui.closeSettings();
    expect(getState().settingsSection).toBeNull();
    expect(tasksUi().open).toBe(false);
    expect(getState().sideView).toBeNull();
    expect(getState().appsOpen).toBe(false);
  });

  it('does not come back after the person left Settings another way', () => {
    ui.openPage('planning');
    ui.openSettings('general');
    setState({ settingsSection: null }); // left for a bot, a chat or My tasks
    ui.closeSettings();
    expect(getState().sideView).toBeNull();
  });
});
