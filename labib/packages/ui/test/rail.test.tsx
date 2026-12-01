/**
 * The sidebar's icon rail (the owner's reference, 2026-12-01): the workspace's mark, the top group, a flexible space,
 * then a short line over the foot with the avatar last; logical CSS only, so it mirrors in Arabic; its words in both
 * languages.
 */
import { createElement as h } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import { LabibRail, RAIL_BUTTON, RAIL_WIDTH } from '../src/rail';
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
  top: [btn('Search'), btn('New bot'), btn('Hire a team')],
  bottom: [btn('Computer'), btn('Marketplace'), h('span', { key: 'a', className: 'lb-rail-avatar' }, 'avatar')],
}));

describe('the icon rail', () => {
  it('stacks the mark, the top group, a flexible space, then the line over the foot with the avatar last', () => {
    const out = rail();
    const at = (s: string) => { const i = out.indexOf(s); expect(i, s).toBeGreaterThanOrEqual(0); return i; };
    const order = ['class="lb-rail-mark"', 'id="mark"', 'aria-label="Search"', 'aria-label="New bot"', 'aria-label="Hire a team"',
      'class="lb-rail-space"', 'class="lb-rail-line"', 'aria-label="Computer"', 'aria-label="Marketplace"', 'lb-rail-avatar'].map(at);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(out).toMatch(/^<nav class="lb-rail" aria-label="Quick actions">/);
    expect(out).toContain('<span class="lb-rail-line" aria-hidden="true"></span>');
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

  it('has its words in English and in Arabic', async () => {
    expect(Object.keys(RAIL_AR).sort()).toEqual(Object.keys(RAIL_EN).sort());
    setLocale('en');
    expect(t('labib.rail.label')).toBe('Quick actions');
    expect(t('labib.rail.account')).toBe('Account, Usage and Settings');
    setLocale('ar');
    // Labib's Arabic joins the table once Arabic is picked (i18n.ts)
    await vi.waitFor(() => expect(t('labib.rail.label')).toBe('الإجراءات السريعة'));
    expect(t('labib.rail.account')).toBe('الحساب والاستخدام والإعدادات');
    // Usage and Settings in the avatar's menu are the app's own words, in both languages
    expect(t('settings.page.usage')).toBe('الاستخدام');
    expect(t('common.settings')).toBe('الإعدادات');
    setLocale('en');
  });
});
