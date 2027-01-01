/**
 * The sidebar's icon rail (the owner's reference, 2026-12-01): Labib's mark, the top group, a flexible space, then a
 * short line over the foot with the avatar last; logical CSS only, so it mirrors in Arabic; its words in both
 * languages. The chats icon under the mark closes and opens the chats panel, and the choice is kept (findings #72, #73).
 */
import { createElement as h, type ReactElement, type ReactNode } from 'react';
import { existsSync, readFileSync } from 'node:fs';
import { markSvg } from '@labib/brand';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import {
  CHATS_PANEL_KEY, ChatsRailButton, PanelToggleButton, LabibMark, LabibRail, RAIL_BUTTON, RAIL_WIDTH, chatsPanelOpen, isChatsPanelShortcut, reloadChatsPanel,
  setChatsPanelOpen, toggleChatsPanel,
} from '../src/rail';
import { MARK_URL } from '../src/rail/Mark';
import { RAIL_AR, RAIL_EN } from '../src/rail/strings';
import { installTranslations } from '../src/i18n';

beforeAll(() => {
  installTranslations();
  addTranslations(TRANSLATIONS);
});

const btn = (label: string) => h('button', { type: 'button', 'aria-label': label, className: RAIL_BUTTON }, label);
const rail = (o: { mac?: boolean; mark?: boolean } = {}) => renderToStaticMarkup(h(LabibRail, {
  label: 'Quick actions',
  mac: o.mac ?? false,
  ...(o.mark === false ? {} : { mark: h('span', { id: 'mark' }) }),
  top: [btn('Hide chats'), btn('Chats'), btn('My tasks')],
  bottom: [btn('Computer'), btn('Marketplace'), h('span', { key: 'a', className: 'lb-rail-avatar' }, 'avatar')],
}));

describe('the icon rail', () => {
  it('stacks the mark, the top group, a flexible space, then the line over the foot with the avatar last', () => {
    const out = rail();
    const at = (s: string) => { const i = out.indexOf(s); expect(i, s).toBeGreaterThanOrEqual(0); return i; };
    const order = ['class="lb-rail-mark"', 'id="mark"', 'aria-label="Hide chats"', 'aria-label="Chats"', 'aria-label="My tasks"',
      'class="lb-rail-space"', 'class="lb-rail-line"', 'aria-label="Computer"', 'aria-label="Marketplace"', 'lb-rail-avatar'].map(at);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(out).toMatch(/^<nav class="lb-rail" aria-label="Quick actions">/);
    expect(out).toContain('<span class="lb-rail-line" aria-hidden="true"></span>');
    // the usage rings find the empty room by this mark (UsageRings.tsx): without it they would all sit behind "+N"
    expect(out).toContain('<div class="lb-rail-space" data-rail-space=""></div>');
    expect(readFileSync(new URL('../../../../apps/desktop/src/renderer/src/components/layout/UsageRings.tsx', import.meta.url), 'utf8')).toContain("closest('.lb-rail')?.querySelector<HTMLElement>('[data-rail-space]')");
    expect(out.indexOf('lb-rail-avatar')).toBeGreaterThan(out.lastIndexOf('<button'));
  });

  it('starts under the traffic lights only on a Mac, and leaves out the mark where there is none', () => {
    expect(rail({ mac: true })).toContain('data-mac=""');
    expect(rail()).not.toContain('data-mac');
    expect(rail({ mark: false })).not.toContain('lb-rail-mark');
  });

  it('is 60px wide, and its CSS is logical only, so it mirrors in Arabic', () => {
    expect(RAIL_WIDTH).toBe(60);
    const css = readFileSync(join(__dirname, '../src/rail/rail.css'), 'utf8');
    expect(css).toContain(`width: ${RAIL_WIDTH}px`);
    expect(css).toContain('border-inline-end: 1px solid');
    expect(css).not.toMatch(/(?:margin|padding|border)-(?:left|right)\b|\b(?:left|right):|text-align: (?:left|right)/);
  });

  it('starts at the window\'s top in Arabic as in English on Windows and Linux: the window\'s buttons sit at the other end', () => {
    // Labib draws them at the top strip's inline end (windowButtons.css), away from the rail; the headers there clear them
    const css = readFileSync(join(__dirname, '../src/rail/rail.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).not.toContain('--wco-top');
    expect(css).not.toMatch(/\[dir='rtl'\]\[data-platform/);
    const buttons = readFileSync(join(__dirname, '../src/windowButtons/windowButtons.css'), 'utf8');
    expect(buttons).toContain('inset-inline-end: 0');
  });

  it('has its words in English and in Arabic', async () => {
    // Arabic counts with more forms than English (zero, two, few, many)
    expect(Object.keys(RAIL_AR).filter((k) => !/_(zero|two|few|many)$/.test(k)).sort()).toEqual(Object.keys(RAIL_EN).sort());
    setLocale('en');
    expect(t('labib.rail.label')).toBe('Quick actions');
    expect(t('labib.rail.chats.hide')).toBe('Hide chats');
    expect(t('labib.rail.chats.show')).toBe('Show chats');
    expect(t('labib.rail.account')).toBe('Account, Usage and Settings');
    expect(t('labib.rail.plus')).toBe('Search and add');
    expect(t('labib.rail.newAgent')).toBe('New agent');
    setLocale('ar');
    // Labib's Arabic joins the table once Arabic is picked (i18n.ts)
    await vi.waitFor(() => expect(t('labib.rail.label')).toBe('الإجراءات السريعة'));
    expect(t('labib.rail.account')).toBe('الحساب والاستخدام والإعدادات');
    expect(t('labib.rail.chats.hide')).toBe('إخفاء المحادثات');
    expect(t('labib.rail.chats.show')).toBe('إظهار المحادثات');
    expect(t('labib.rail.mark')).toBe('لبيب');
    // the + beside the workspace switcher and its New agent row (Search and Hire a team are the app's words)
    expect(t('labib.rail.plus')).toBe('البحث والإضافة');
    expect(t('labib.rail.newAgent')).toBe('وكيل جديد');
    expect(t('common.search')).toBe('بحث');
    expect(t('labib.hire.open')).toBe('إضافة فريق وكلاء');
    // Usage and Settings in the avatar's menu are the app's own words, in both languages
    expect(t('settings.page.usage')).toBe('الاستخدام');
    expect(t('common.settings')).toBe('الإعدادات');
    setLocale('en');
  });
});

describe('Labib\'s mark at the rail\'s top', () => {
  it('is the brand kit\'s mark, a picture with no word and no button', () => {
    setLocale('en');
    const out = renderToStaticMarkup(h(LabibMark));
    expect(out).toMatch(/^<img src="data:image\/svg\+xml;charset=utf-8,[^"]+" width="32" height="32" alt="Labib" draggable="false" class="lb-on-light lb-rail-logo"\/><img /);
    expect(out).not.toContain('<button');
  });

  it('is drawn from markSvg, the brand\'s logo file (the owner\'s logo, 2026-12-28)', () => {
    const src = decodeURIComponent(MARK_URL.slice(MARK_URL.indexOf(',') + 1));
    expect(src).toBe(markSvg);
    expect(src).toBe(readFileSync(join(__dirname, '../../brand/assets/logo/labib-mark.svg'), 'utf8').trim());
    expect(existsSync(join(__dirname, '../../brand/assets/labib-mark.png'))).toBe(false);
  });

  it('keeps its alt text in Arabic', () => {
    installTranslations();
    setLocale('ar');
    expect(renderToStaticMarkup(h(LabibMark))).toContain('alt="لبيب"');
    setLocale('en');
  });
});

describe('the panel toggle under the mark (finding #76: no longer the chats icon)', () => {
  const store = new Map<string, string>();
  beforeAll(() => {
    (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
    (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} };
  });
  const tooltip = ({ label, children }: { label: ReactNode; children: ReactElement }) => h('span', { 'data-tip': '' }, h('em', null, label), children);
  const button = () => renderToStaticMarkup(h(PanelToggleButton, { kit: { Tooltip: tooltip }, shortcut: 'Ctrl+B', controls: 'lb-chats-panel', className: RAIL_BUTTON }));

  it('closes and opens the panel, and keeps the choice for the next start', () => {
    store.clear();
    reloadChatsPanel();
    expect(chatsPanelOpen()).toBe(true); // open the first time
    toggleChatsPanel();
    expect(chatsPanelOpen()).toBe(false);
    expect(store.get(CHATS_PANEL_KEY)).toBe('closed');
    reloadChatsPanel(); // the window starts again
    expect(chatsPanelOpen()).toBe(false);
    toggleChatsPanel();
    expect(store.get(CHATS_PANEL_KEY)).toBe('open');
    reloadChatsPanel();
    expect(chatsPanelOpen()).toBe(true);
  });

  it('says Hide chats or Show chats, in English and in Arabic, with the shortcut beside it', async () => {
    setLocale('en');
    setChatsPanelOpen(true);
    let out = button();
    expect(out).toContain('aria-label="Hide chats"');
    expect(out).toContain('aria-expanded="true"');
    expect(out).toContain('aria-controls="lb-chats-panel"');
    expect(out).toContain('<em>Hide chats <bdi dir="ltr">Ctrl+B</bdi></em>');
    // a sidebar icon (a rectangle, its divider on the start side, flipped in Arabic), not the speech bubble
    expect(out).toContain('<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lb-rail-flip"');
    expect(out).toContain('<path d="M9 3v18"></path>');
    expect(out).not.toContain('M21 15a2 2 0 0 1-2 2H7l-4 4V5');
    setChatsPanelOpen(false);
    out = button();
    expect(out).toContain('aria-label="Show chats"');
    expect(out).toContain('aria-expanded="false"');
    setLocale('ar');
    await vi.waitFor(() => expect(button()).toContain('aria-label="إظهار المحادثات"'));
    setChatsPanelOpen(true);
    expect(button()).toContain('aria-label="إخفاء المحادثات"');
    expect(button()).toContain('<bdi dir="ltr">Ctrl+B</bdi>');
    setLocale('en');
  });

  it('answers ⌘B on a Mac and Ctrl+B elsewhere, on any keyboard layout, and nothing else', () => {
    const k = (o: Partial<KeyboardEvent>) => ({ key: 'b', code: 'KeyB', metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...o });
    expect(isChatsPanelShortcut(k({ ctrlKey: true }), false)).toBe(true);
    expect(isChatsPanelShortcut(k({ metaKey: true }), true)).toBe(true);
    expect(isChatsPanelShortcut(k({ ctrlKey: true, key: 'لا' }), false)).toBe(true); // the Arabic layout's B key
    expect(isChatsPanelShortcut(k({ ctrlKey: true }), true)).toBe(false);
    expect(isChatsPanelShortcut(k({ metaKey: true }), false)).toBe(false);
    expect(isChatsPanelShortcut(k({ ctrlKey: true, shiftKey: true }), false)).toBe(false);
    expect(isChatsPanelShortcut(k({ ctrlKey: true, key: 'k', code: 'KeyK' }), false)).toBe(false);
    expect(isChatsPanelShortcut(k({}), false)).toBe(false);
  });
});

describe('the chats icon under the panel toggle (finding #76)', () => {
  const tooltip = ({ label, children }: { label: ReactNode; children: ReactElement }) => h('span', { 'data-tip': '' }, h('em', null, label), children);
  const button = (active: boolean, onOpen = () => {}) => renderToStaticMarkup(h(ChatsRailButton, { kit: { Tooltip: tooltip }, active, onOpen, className: RAIL_BUTTON }));

  it('says Chats in English and «المحادثات» in Arabic, a speech bubble, and toggles nothing', async () => {
    setLocale('en');
    setChatsPanelOpen(true);
    const out = button(false);
    expect(out).toContain('<em>Chats</em>');
    expect(out).toContain('aria-label="Chats"');
    expect(out).toContain('M21 15a2 2 0 0 1-2 2H7l-4 4V5');
    expect(out).not.toContain('aria-expanded');
    expect(out).not.toContain('aria-controls');
    setLocale('ar');
    await vi.waitFor(() => expect(button(false)).toContain('aria-label="المحادثات"'));
    setLocale('en');
  });

  it('shows as active while the chat is on screen', () => {
    expect(button(true)).toMatch(/aria-pressed="true" data-open=""/);
    expect(button(false)).toContain('aria-pressed="false"');
    expect(button(false)).not.toContain('data-open');
  });
});
