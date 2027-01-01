/**
 * LABIB: the + beside the workspace switcher (the owner's mock, 2026-12-04): its menu holds Search, New agent and Hire a
 * team, which left the rail's top group, and each row does what its rail button did: the palette (⌘K / Ctrl+K), the
 * new-agent wizard, the Hire a team gallery. The menu opens under the + toward the panel's inside in both directions, and
 * the keys move through its three rows.
 */
import { createElement, isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

describe('the + menu beside the workspace switcher', async () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} }; });
  (await import('@labib/ui/i18n')).installTranslations();
  const { TRANSLATIONS, addTranslations, setLocale, t } = await import('@appubot/chat-core');
  addTranslations(TRANSLATIONS); // the app's own Arabic (Search, بحث), which Labib's joins once Arabic is picked
  const { shortcut } = await import('../../lib/platform');
  const { getState, setState } = await import('../../lib/store');
  const { closeHire, getHireUi } = await import('@labib/ui/hire');
  const { menuTarget } = await import('../../components/ui/menuKeys');
  const { PlusMenu, plusActions, plusMenuAlign, plusMenuItems } = await import('./PlusMenu');

  beforeEach(() => {
    setLocale('en');
    setState({ modal: null });
    if (getHireUi().page) closeHire();
  });

  it('is a square menu button named Search and add, closed until clicked', () => {
    const out = renderToStaticMarkup(createElement(PlusMenu));
    expect(out).toMatch(/^<span class="inline-flex lb-rail-plus-anchor"><button type="button" aria-expanded="false" aria-haspopup="menu" aria-label="Search and add" class="lb-rail-plus /);
    expect(out).not.toContain('role="menu"');
  });

  it('lists Search with its shortcut, New agent and Hire a team, in that order', () => {
    const items = plusMenuItems();
    expect(items.map((i) => i.label)).toEqual(['Search', 'New agent', 'Add an agent team']);
    expect(items.map((i) => i.icon?.displayName)).toEqual(['Search', 'Plus', 'Users']);
    // the palette's own shortcut, read left to right in Arabic too; the other two have none
    expect(isValidElement(items[0]!.hint)).toBe(true);
    expect(renderToStaticMarkup(items[0]!.hint as ReactElement)).toBe(`<span dir="ltr" class="text-note text-muted">${shortcut('K')}</span>`);
    expect(items[1]!.hint).toBeUndefined();
    expect(items[2]!.hint).toBeUndefined();
  });

  it('Search opens the palette, as the rail\'s magnifier and ⌘K / Ctrl+K do', () => {
    plusMenuItems()[0]!.onSelect();
    expect(getState().modal).toEqual({ kind: 'quick' });
  });

  it('New agent opens the new-agent page on its two ways in, not the gallery behind it', () => {
    plusMenuItems()[1]!.onSelect();
    expect(getHireUi().page).toBe('agent');
    expect(getHireUi().fromGallery).toBeUndefined();
    expect(getState().modal).toBeNull();
    closeHire();
  });

  it('Hire a team opens the gallery, as the rail\'s people icon did', () => {
    expect(getHireUi().page).toBeNull();
    plusMenuItems()[2]!.onSelect();
    expect(getHireUi().page).toBe('gallery');
    closeHire();
  });

  it('calls the one action each row names, nothing else', () => {
    const spies = [vi.spyOn(plusActions, 'search'), vi.spyOn(plusActions, 'newAgent'), vi.spyOn(plusActions, 'hire')];
    for (const s of spies) s.mockImplementation(() => {});
    try {
      plusMenuItems().forEach((item, i) => {
        item.onSelect();
        expect(spies.map((s) => s.mock.calls.length)).toEqual(spies.map((_, k) => (k <= i ? 1 : 0)));
      });
    } finally {
      for (const s of spies) s.mockRestore();
    }
  });

  it('says بحث · وكيل جديد · وظّف فريقا in Arabic, and the + says البحث والإضافة', async () => {
    setLocale('ar');
    await vi.waitFor(() => expect(t('labib.rail.newAgent')).toBe('وكيل جديد'));
    expect(plusMenuItems().map((i) => i.label)).toEqual(['بحث', 'وكيل جديد', 'إضافة فريق وكلاء']);
    expect(plusMenuItems({ folders: true }).map((i) => i.label)).toEqual(['بحث', 'وكيل جديد', 'إضافة فريق وكلاء', 'فاصل جديد']);
    expect(renderToStaticMarkup(createElement(PlusMenu))).toContain('aria-label="البحث والإضافة"');
    setLocale('en');
    expect(plusMenuItems({ folders: true }).map((i) => i.label)).toEqual(['Search', 'New agent', 'Add an agent team', 'New section']);
  });

  it('opens toward the panel\'s inside: its right edge on the +\'s in English, its left edge in Arabic', () => {
    // the app's menu: `end` lines its right edge up with the trigger's, `start` its left edge
    expect(plusMenuAlign(false)).toBe('end');
    expect(plusMenuAlign(true)).toBe('start');
  });

  it('moves through its three rows with the arrows, wrapping, and Home and End jump to the ends', () => {
    const n = plusMenuItems().length;
    expect(menuTarget('ArrowDown', -1, n)).toBe(0);
    expect(menuTarget('ArrowDown', 0, n)).toBe(1);
    expect(menuTarget('ArrowDown', 2, n)).toBe(0);
    expect(menuTarget('ArrowUp', 0, n)).toBe(2);
    expect(menuTarget('Home', 2, n)).toBe(0);
    expect(menuTarget('End', 0, n)).toBe(2);
    // Escape and Tab are the menu's to close it, not to move (the live check: builds/2026-12-04-rail-plus-menu)
    expect(menuTarget('Escape', 1, n)).toBeNull();
  });
});
