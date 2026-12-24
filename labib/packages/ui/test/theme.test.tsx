/**
 * Settings › Appearance › Theme (Jadawel 1171 #71): the app's default look stays the default, the Labib theme is a
 * choice beside it, switching repaints at once and is remembered, and its words are in both languages.
 */
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import { markSvg } from '@labib/brand';
import { installTranslations } from '../src/i18n';
import { MARK_URL } from '../src/rail/Mark';
import { FONT_KEY, FontTiles, LabibLogo, THEME_KEY, ThemeTiles, applyLabibFont, applyLabibTheme, labibFont, labibTheme, paintFont, paintTheme, readFont, readTheme } from '../src/theme';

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
  it('defaults to the Labib theme unless Default was chosen, and anything unknown falls back to Labib', () => {
    const s = new MemoryStorage();
    expect(readTheme(s)).toBe('labib');
    expect(readTheme(null)).toBe('labib');
    s.setItem(THEME_KEY, 'default');
    expect(readTheme(s)).toBe('default');
    s.setItem(THEME_KEY, 'labib');
    expect(readTheme(s)).toBe('labib');
    s.setItem(THEME_KEY, 'labeeb');
    expect(readTheme(s)).toBe('labib');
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
    expect(applyLabibTheme()).toBe('labib');
    expect(html.dataset.labibTheme).toBe('labib');

    let heard = 0;
    const off = labibTheme.subscribe(() => { heard++; });
    labibTheme.set('default');
    off();
    expect(html.dataset.labibTheme).toBe('default');
    expect(storage.getItem(THEME_KEY)).toBe('default');
    expect(labibTheme.get()).toBe('default');
    expect(heard).toBe(1);
    // the next start draws it again
    html.dataset.labibTheme = undefined;
    expect(applyLabibTheme()).toBe('default');
    expect(html.dataset.labibTheme).toBe('default');
    labibTheme.set('labib');
    expect(html.dataset.labibTheme).toBe('labib');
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

  it('is the brand\'s mark in the original look and in the Labib theme, never the owl or AppuBot\'s visor', () => {
    for (const look of ['default', 'labib'] as const) {
      labibTheme.set(look);
      const html = draw();
      // the owner's new logo (2026-12-15): markSvg, the logo's picture, the rail's MARK_URL
      expect(html).toContain(`src="${MARK_URL}"`);
      expect(decodeURIComponent(MARK_URL.slice(MARK_URL.indexOf(',') + 1))).toBe(markSvg);
      // outside the picture's own bytes, nothing of the owl, a PNG file or AppuBot
      expect(html.replace(/base64%2C.*?%22/, '')).not.toMatch(/owl|\.png|visor|appubot/i);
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

describe('which font (Settings › Appearance › Font)', () => {
  it('defaults to Thmanyah Sans, remembers chosen fonts, and ignores unknown values', () => {
    const s = new MemoryStorage();
    expect(readFont(s)).toBe('thmanyah');
    expect(readFont(null)).toBe('thmanyah');
    s.setItem(FONT_KEY, 'thmanyah-serif');
    expect(readFont(s)).toBe('thmanyah-serif');
    s.setItem(FONT_KEY, 'plex');
    expect(readFont(s)).toBe('plex');
    s.setItem(FONT_KEY, 'comic-sans');
    expect(readFont(s)).toBe('thmanyah');
  });

  it('supports query override without saving it', () => {
    const s = new MemoryStorage();
    expect(readFont(s, '?labib-font=naskh')).toBe('naskh');
    s.setItem(FONT_KEY, 'plex');
    expect(readFont(s, '?labib-font=system')).toBe('system');
    expect(readFont(s, '?labib-font=bogus')).toBe('plex');
  });

  it('paints html[data-labib-font], switches immediately, and persists', () => {
    const storage = new MemoryStorage();
    const html = { dataset: {} as Record<string, string | undefined> };
    g.localStorage = storage;
    g.document = { documentElement: html };
    expect(applyLabibFont()).toBe('thmanyah');
    expect(html.dataset.labibFont).toBe('thmanyah');

    let heard = 0;
    const off = labibFont.subscribe(() => { heard++; });
    labibFont.set('thmanyah-serif');
    off();
    expect(html.dataset.labibFont).toBe('thmanyah-serif');
    expect(storage.getItem(FONT_KEY)).toBe('thmanyah-serif');
    expect(labibFont.get()).toBe('thmanyah-serif');
    expect(heard).toBe(1);

    const el = { dataset: {} as Record<string, string | undefined> };
    paintFont(el, 'naskh');
    expect(el.dataset.labibFont).toBe('naskh');
    labibFont.set('thmanyah');
  });

  it('draws IBM Plex in place of Thmanyah on the web, offers no Thmanyah there, and leaves a saved choice alone', async () => {
    vi.stubEnv('VITE_APPUBOT_WEB', '1');
    vi.resetModules();
    try {
      const web = await import('../src/theme');
      const s = new MemoryStorage();
      const html = { dataset: {} as Record<string, string | undefined> };
      g.localStorage = s;
      g.document = { documentElement: html };
      expect(web.readFont(s)).toBe('plex');
      for (const id of ['thmanyah', 'thmanyah-serif']) {
        s.setItem(FONT_KEY, id);
        expect(web.applyLabibFont()).toBe('plex');
        expect(html.dataset.labibFont).toBe('plex');
        expect(s.getItem(FONT_KEY)).toBe(id);
        // the desktop reads the same choice as it was
        expect(readFont(s)).toBe(id);
        expect(web.readFont(s, `?labib-font=${id}`)).toBe('plex');
      }
      const out = renderToStaticMarkup(h(web.FontTiles));
      expect([...out.matchAll(/data-font="([^"]+)"/g)].map((m) => m[1])).toEqual(['plex', 'naskh', 'system']);
      expect(out).toMatch(/aria-checked="true"[^>]*data-font="plex"/);
      s.setItem(FONT_KEY, 'naskh');
      expect(web.readFont(s)).toBe('naskh');
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it('renders the five font specimen tiles in English and Arabic', async () => {
    labibFont.set('thmanyah');
    const enOut = renderToStaticMarkup(h(FontTiles));
    expect(enOut).toContain('role="radiogroup" aria-label="Font"');
    expect(enOut).toContain('aria-checked="true" aria-label="Use Thmanyah Sans as the system font (default)" data-font="thmanyah"');
    expect(enOut).toContain('>Thmanyah Sans</span>');
    expect(enOut).toContain('>Thmanyah Serif</span>');
    expect(enOut).toContain('>Noto Naskh</span>');
    expect(enOut).toContain('>IBM Plex</span>');
    expect(enOut).toContain('>System</span>');

    setLocale('ar');
    await vi.waitFor(() => expect(t('labib.font.title')).toBe('الخط'));
    const arOut = renderToStaticMarkup(h(FontTiles));
    expect(arOut).toContain('aria-label="الخط"');
    expect(arOut).toContain('>ثمانية سانس</span>');
    expect(arOut).toContain('>ثمانية سيريف</span>');
    expect(arOut).toContain('>خط النظام</span>');
  });
});
