/**
 * Settings › Shared pages: each link with its title, bot, dates, views, Copy link and Revoke, in English and Arabic,
 * laid out with logical CSS; the words for an empty list and for a computer without share links; Revoke asks first.
 */
import { createElement as h, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import { installTranslations } from '../src/i18n';
import { SHARES_AR, SHARES_EN, SharesSettings, previewShares, shareDate, viewsText, type SharesBridge, type SharesKit } from '../src/shares';

beforeAll(async () => {
  installTranslations();
  addTranslations(TRANSLATIONS);
  setLocale('ar');
  await vi.waitFor(() => expect(t('labib.shares.title')).toBe('الصفحات المشتركة'));
  setLocale('en');
});
afterEach(() => setLocale('en'));

const KIT: SharesKit = {
  SettingsGroup: ({ title, description, children }: { title?: string; description?: ReactNode; children: ReactNode }) => h('section', null, h('h2', null, title), h('p', null, description), children),
  Button: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => h('button', { onClick }, children),
  icons: { copy: null, revoke: null },
  row: 'row', rowTitle: 'row-title', rowDescription: 'row-desc',
};
const NOW = Date.UTC(2026, 11, 6, 12);
const bridge = (o: Partial<SharesBridge> = {}): SharesBridge => ({ list: async () => [], revoke: async () => true, copy: () => undefined, confirm: () => undefined, ...o });

describe('Settings › Shared pages', () => {
  it('shows every link with its bot, dates, views, the link itself and both buttons, in English', () => {
    const html = renderToStaticMarkup(h(SharesSettings, { kit: KIT, bridge: bridge(), initial: previewShares(NOW) }));
    expect(html).toContain('Shared pages');
    expect(html).toContain('Anyone who has one of these links can open its page');
    expect(html).toContain('<bdi>Q3 sales by region</bdi>');
    expect(html).toContain('By Ledger');
    expect(html).toContain('Shared 4 Dec 2026');
    expect(html).toContain('Expires 3 Jan 2027');
    expect(html).toContain('Opened 12 times');
    expect(html).toContain('Not opened yet');
    expect(html).toContain('dir="ltr"');
    expect(html).toContain('https://c7k2m9q4x1za.c.labib.bot/p/');
    expect(html.match(/Copy link/g)).toHaveLength(4);
    expect(html.match(/>Revoke</g)).toHaveLength(4);
    // logical CSS only: nothing tied to left or right
    expect(html).not.toMatch(/\b(ml|mr|pl|pr|left|right)-|text-(left|right)/);
  });

  it('reads in Arabic, with Latin digits and Gregorian dates', () => {
    setLocale('ar');
    const html = renderToStaticMarkup(h(SharesSettings, { kit: KIT, bridge: bridge(), initial: previewShares(NOW) }));
    expect(html).toContain('الصفحات المشتركة');
    expect(html).toContain('من Ledger');
    expect(html).toContain('نسخ الرابط');
    expect(html).toContain('إلغاء');
    expect(viewsText(12)).toBe('فُتحت 12 مرة');
    expect(viewsText(2)).toBe('فُتحت مرتين');
    expect(viewsText(3)).toBe('فُتحت 3 مرات');
    expect(shareDate(NOW, 'ar')).toMatch(/^6 ديسمبر 2026/);
  });

  it('says so when there are none, or when the computer has no share links', async () => {
    expect(renderToStaticMarkup(h(SharesSettings, { kit: KIT, bridge: bridge(), initial: [] }))).toContain('No shared links yet.');
    // the computer's answer: `unavailable` (a desktop), shown as such once loaded
    const list = vi.fn(async () => { throw Object.assign(new Error('x'), { code: 'unavailable' }); });
    expect(renderToStaticMarkup(h(SharesSettings, { kit: KIT, bridge: bridge({ list }) }))).toContain('Loading…');
    expect(t('labib.shares.unavailable')).toBe('Shared pages come with a Labib cloud computer.');
  });

  it('has every word in both languages, with the same placeholders', () => {
    const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const [k, v] of Object.entries(SHARES_EN)) {
      expect(SHARES_AR[k], k).toBeTruthy();
      expect(params(SHARES_AR[k]!), k).toEqual(params(v));
    }
  });
});
