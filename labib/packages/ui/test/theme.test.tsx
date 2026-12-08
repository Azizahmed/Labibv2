/**
 * Settings › Appearance › Theme (Jadawel 1171 #71): the app's default look stays the default, the Labib theme is a
 * choice beside it, switching repaints at once and is remembered, and its words are in both languages.
 */
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import { installTranslations } from '../src/i18n';
import { LabibLogo, THEME_KEY, ThemeTiles, applyLabibTheme, labibTheme, paintTheme, readTheme } from '../src/theme';

class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { this.data.set(k, v); }
}
const g = globalThis as unknown as { localStorage?: MemoryStorage; document?: { documentElement: { dataset: Record<string, string | undefined> } } };

beforeAll(() => {
  installTranslations();
  addTranslations(TRANSLATIONS);
});
afterEach(() => { delete g.localStorage; delete g.document; setLocale('en'); });

describe('which look', () => {
  it('is the app’s default look unless the Labib theme was chosen, and anything unknown is the default', () => {
    const s = new MemoryStorage();
    expect(readTheme(s)).toBe('default');
    expect(readTheme(null)).toBe('default');
    s.setItem(THEME_KEY, 'labib');
    expect(readTheme(s)).toBe('labib');
    s.setItem(THEME_KEY, 'labeeb');
    expect(readTheme(s)).toBe('default');
  });

  it('lets a page ask for one (the mock preview and screenshots) without saving it', () => {
    const s = new MemoryStorage();
    expect(readTheme(s, '?labib-theme=labib')).toBe('labib');
    s.setItem(THEME_KEY, 'labib');
    expect(readTheme(s, '?labib-theme=default')).toBe('default');
    expect(readTheme(s, '?labib-theme=bogus')).toBe('labib');
  });

  it('marks the page, switches at once and remembers the choice', () => {
    const storage = new MemoryStorage();
    const html = { dataset: {} as Record<string, string | undefined> };
    g.localStorage = storage;
    g.document = { documentElement: html };
    expect(applyLabibTheme()).toBe('default');
    expect(html.dataset.labibTheme).toBe('default');

    let heard = 0;
    const off = labibTheme.subscribe(() => { heard++; });
    labibTheme.set('labib');
    off();
    expect(html.dataset.labibTheme).toBe('labib');
    expect(storage.getItem(THEME_KEY)).toBe('labib');
    expect(labibTheme.get()).toBe('labib');
    expect(heard).toBe(1);
    // the next start draws it again
    html.dataset.labibTheme = undefined;
    expect(applyLabibTheme()).toBe('labib');
    expect(html.dataset.labibTheme).toBe('labib');
    labibTheme.set('default');
    expect(html.dataset.labibTheme).toBe('default');
  });

  it('paints any element it is given', () => {
    const el = { dataset: {} as Record<string, string | undefined> };
    paintTheme(el, 'labib');
    expect(el.dataset.labibTheme).toBe('labib');
  });
});

describe('the tiles', () => {
  it('offer the default look and the Labib theme, the chosen one checked', () => {
    labibTheme.set('default');
    const out = renderToStaticMarkup(h(ThemeTiles, { dark: false }));
    expect(out).toMatch(/^<div role="radiogroup" aria-label="Theme" class="lb-theme-tiles">/);
    expect(out).toContain('aria-checked="true" aria-label="Use the app’s default look" data-look="default"');
    expect(out).toContain('aria-checked="false" aria-label="Use the Labib theme: the brand’s cream and greens" data-look="labib"');
    expect(out).toContain('>Default</span>');
    expect(out).toContain('>Labib theme</span>');
    // each tile draws its own look: the Labib theme's on the kit's cream
    expect(out).toContain('fill="#f2efe1"');
    expect(renderToStaticMarkup(h(ThemeTiles, { dark: true }))).toContain('fill="#1c211b"');
  });

  it('speak Arabic', async () => {
    setLocale('ar');
    // Labib's Arabic joins the table once Arabic is picked (i18n.ts)
    await vi.waitFor(() => expect(t('labib.theme.title')).toBe('الثيم'));
    labibTheme.set('labib');
    const out = renderToStaticMarkup(h(ThemeTiles, { dark: false }));
    expect(out).toContain('aria-label="الثيم"');
    expect(out).toContain('>ثيم لبيب</span>');
    expect(out).toContain('>الافتراضي</span>');
    expect(out).toContain('aria-checked="true" aria-label="استخدم ثيم لبيب: ألوان العلامة الكريمية والخضراء"');
    labibTheme.set('default');
  });
});

describe('the logo inside the app is the new mark in every look (the owner, wave 4, 2026-12-08)', () => {
  const draw = (decorative?: boolean) => renderToStaticMarkup(h(LabibLogo, { size: 40, decorative }));

  it('is the brand kit\'s mark in the original look and in the Labib theme, never the owl or AppuBot\'s visor', () => {
    for (const look of ['default', 'labib'] as const) {
      labibTheme.set(look);
      const html = draw();
      expect(html).toContain('src="data:image/svg+xml;charset=utf-8,');
      expect(html).toContain(encodeURIComponent('fill="#779878"'));
      expect(html).not.toMatch(/owl|\.png|visor|appubot/i);
    }
    labibTheme.set('default');
  });

  it('is named Labib in English and لبيب in Arabic, and silent where something beside it says what it is', () => {
    expect(draw()).toContain('alt="Labib"');
    setLocale('ar');
    expect(draw()).toContain('alt="لبيب"');
    expect(draw(true)).toContain('alt=""');
  });
});
