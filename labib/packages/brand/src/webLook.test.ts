/** the pages' shared look: the font's files and licence are here, the colours are the kit's, every state of the eyes has its rule */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LABIB_TOKENS, WEB_FONT, WEB_TITLE, markArt, webFontCss, webTitleCss, webVars } from './index';

const fonts = join(__dirname, '..', 'assets', 'fonts');
const css = readFileSync(join(__dirname, 'mark.css'), 'utf8');
const contrast = (a: string, b: string): number => {
  const lum = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i]!, 0);
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

describe('the web pages’ look', () => {
  it('writes its text in a free font whose files and licence are in the package', () => {
    for (const f of WEB_FONT.files) {
      expect(readFileSync(join(fonts, f.file)).subarray(0, 4).toString('latin1')).toBe('wOF2');
      expect(f.file).toMatch(/^IBMPlexSansArabic-/);
    }
    expect(existsSync(join(fonts, 'IBMPlexSansArabic-OFL.txt'))).toBe(true);
    expect(webFontCss((f) => `/x/${f}`)).toContain('url("/x/IBMPlexSansArabic-Regular.woff2") format("woff2")');
  });

  it('writes its titles in Thmanyah Serif Display, and serves no other face of Thmanyah', () => {
    expect(readFileSync(join(fonts, WEB_TITLE.file)).subarray(0, 4).toString('latin1')).toBe('wOF2');
    expect(webTitleCss((f) => `/x/${f}`)).toContain('url("/x/thmanyahserifdisplay-Bold.woff2") format("woff2")');
    expect(webFontCss((f) => f)).not.toMatch(/thmanyah/i);
    expect(WEB_TITLE.stack.endsWith(WEB_FONT.stack)).toBe(true);
  });

  it('takes its colours from the kit, and its words are readable on them', () => {
    for (const theme of ['light', 'dark'] as const) {
      const k = LABIB_TOKENS[theme];
      expect(webVars(theme)).toContain(`--page:${k.surface};`);
      for (const [words, on] of [[k.ink, k.surfaceRaised], [k.inkMuted, k.surfaceRaised], [k.inkMuted, k.surface], [k.sageDeep, k.surfaceRaised], [k.onMoss, k.moss], [k.danger, k.dangerSoft], [k.warning, k.warningSoft]] as const) {
        expect(contrast(words, on), `${theme} ${words} on ${on}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('draws one face in every state, for eyes only', () => {
    for (const kind of ['labib', 'computer', 'phone', 'cloud', 'browser'] as const) {
      const art = markArt(kind, 'closed', 'face');
      expect(art).toMatch(/^<svg class="mark" id="face" viewBox="[\d ]+" width="\d+" data-eyes="closed" aria-hidden="true"/);
      expect(art).not.toMatch(/style=|NaN|undefined/);
    }
    for (const eyes of ['open', 'closed', 'down', 'start', 'end', 'happy']) expect(css).toContain(`[data-eyes=${eyes}]`);
  });
});
