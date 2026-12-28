/** Settings › Appearance › Font, and the logo inside the app: the mark for a light ground and the one for a dark one. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import { markDarkSvg, markSvg } from '@labib/brand';
import { installTranslations } from '../src/i18n';
import { MARK_DARK_URL, MARK_URL } from '../src/rail/Mark';
import { FONT_KEY, FontTiles, LabibLogo, applyLabibFont, labibFont, paintFont, readFont } from '../src/theme';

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

describe('the logo inside the app', () => {
  const draw = (decorative?: boolean) => renderToStaticMarkup(h(LabibLogo, { size: 40, decorative, className: 'shrink-0' }));
  const svgOf = (url: string) => decodeURIComponent(url.slice(url.indexOf(',') + 1));

  it('is the brand\'s mark on light and its reverse on dark, by the app\'s own .dark and not the system\'s', () => {
    expect([svgOf(MARK_URL), svgOf(MARK_DARK_URL)]).toEqual([markSvg, markDarkSvg]);
    const html = draw();
    expect(html).toMatch(/<img src="[^"]+" [^>]*class="lb-on-light shrink-0"\/><img src="[^"]+" [^>]*class="lb-on-dark shrink-0"\/>/);
    expect(html).toContain(`src="${MARK_URL}"`);
    expect(html).toContain(`src="${MARK_DARK_URL}"`);
    const css = readFileSync(join(__dirname, '../src/rail/mark.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).toMatch(/html\.dark \.lb-on-light, html:not\(\.dark\) \.lb-on-dark \{ display: none; \}/);
    expect(css).not.toContain('prefers-color-scheme');
  });

  it('is named Labib in English and لبيب in Arabic, and silent where something beside it says what it is', async () => {
    expect(draw()).toContain('alt="Labib"');
    setLocale('ar');
    // Labib's Arabic joins the table once Arabic is picked (i18n.ts)
    await vi.waitFor(() => expect(draw()).toContain('alt="لبيب"'));
    expect(draw(true)).not.toMatch(/alt="[^"]/);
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
