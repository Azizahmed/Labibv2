/**
 * The Labib theme (Jadawel 1171 #71): the desktop's CSS carries the brand kit's tokens in light and dark, the logo
 * reads LABIB (the owner's decision: the product name stays Labib), and the kit's fonts ship with their licence.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LABIB_ACCENT, LABIB_TOKENS, LOGO_COLORS, isLabibThemeId, logoSvg, markSvg, wordmarkSvg, DEFAULT_LABIB_THEME } from './index';

const pkg = join(__dirname, '..');
const css = readFileSync(join(__dirname, 'labib-theme.css'), 'utf8');
/** A rule's body by its exact selector. */
const rule = (selector: string): string => {
  const at = css.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
};
const prop = (body: string, name: string): string | undefined => new RegExp(`(?:^|[;\\s])${name}:\\s*([^;]+);`).exec(body)?.[1]?.trim();

describe('the Labib theme’s CSS', () => {
  const light = rule('html[data-labib-theme="labib"]');
  const dark = rule('html[data-labib-theme="labib"].dark');

  it('maps the kit’s colours onto the app’s tokens, light and dark', () => {
    for (const [body, k] of [[light, LABIB_TOKENS.light], [dark, LABIB_TOKENS.dark]] as const) {
      expect(prop(body, '--ab-fg')).toBe(k.ink);
      expect(prop(body, '--ab-muted')).toBe(k.inkMuted);
      expect(prop(body, '--ab-border')).toBe(k.line);
      expect(prop(body, '--ab-primary')).toBe(k.moss);
      expect(prop(body, '--ab-primary-fg')).toBe(k.onMoss);
      expect(prop(body, '--ab-link')).toBe(k.sageDeep);
      expect(prop(body, '--ab-ring')).toBe(k.sageDeep);
      expect(prop(body, '--ab-success')).toBe(k.sageDeep);
      expect(prop(body, '--ab-warning')).toBe(k.warning);
      expect(prop(body, '--ab-danger')).toBe(k.danger);
      expect(prop(body, '--ab-danger-soft')).toBe(k.dangerSoft);
      expect(prop(body, '--lb-shadow-block')).toBe(`4px 4px 0 0 ${k.shadowInk}`);
    }
    expect(prop(light, '--ab-accent')).toBe(LABIB_ACCENT.light);
    expect(prop(dark, '--ab-accent')).toBe(LABIB_ACCENT.dark);
  });

  it('puts the page on the logo’s cream (dark: the green-black ground), a chosen background tint still winning', () => {
    expect(prop(light, '--ab-tone-page')).toBe(`var(--ab-bg-page-light, ${LABIB_TOKENS.light.surface})`);
    expect(prop(light, '--ab-tone-raised')).toBe(`var(--ab-bg-raised-light, ${LABIB_TOKENS.light.surfaceRaised})`);
    expect(prop(light, '--ab-tone-side')).toBe(`var(--ab-bg-side-light, ${LABIB_TOKENS.light.surfaceSunken})`);
    expect(prop(dark, '--ab-tone-page')).toBe(`var(--ab-bg-page-dark, ${LABIB_TOKENS.dark.surface})`);
    expect(prop(dark, '--ab-tone-side')).toBe(`var(--ab-bg-side-dark, ${LABIB_TOKENS.dark.surfaceSunken})`);
  });

  it('uses the kit’s corners and type', () => {
    expect(prop(light, '--radius-card')).toBe('14px');
    expect(prop(light, '--radius-control')).toBe('8px');
    expect(prop(light, '--font-display')).toMatch(/^"Barlow Condensed", "Noto Naskh Arabic", "Labib Plex"/);
    expect(prop(light, '--font-sans')).toMatch(/^"Noto Naskh Arabic", "Labib Plex"/);
  });

  it('applies only under the attribute, so the app’s own look stays the default', () => {
    const outside = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@font-face\s*\{[^}]*\}/g, '');
    for (const m of outside.matchAll(/(^|\})\s*([^{}]+)\{/g)) {
      for (const sel of m[2]!.split(/,(?![^(]*\))/)) expect(sel.trim(), sel).toMatch(/^html\[data-labib-theme="labib"\]/);
    }
    expect(DEFAULT_LABIB_THEME).toBe('labib');
    expect(isLabibThemeId('labib')).toBe(true);
    expect(isLabibThemeId('labeeb')).toBe(false);
  });

  it('loads Barlow Condensed for Latin only, from files shipped with their licence', () => {
    for (const m of css.matchAll(/url\('\.\.\/([^']+)'\)/g)) expect(existsSync(join(pkg, m[1]!)), m[1]).toBe(true);
    expect(css).toMatch(/font-family: 'Barlow Condensed'[^}]*unicode-range: U\+0000-024F/);
    expect(readFileSync(join(pkg, 'assets/fonts/BarlowCondensed-OFL.txt'), 'utf8')).toMatch(/^Copyright 2017 The Barlow Project Authors[\s\S]*SIL OPEN FONT LICENSE Version 1\.1/);
  });

  it('draws Settings in the kit’s palette, not the reference’s greys, with tokens alone (wave 2, #7)', () => {
    const sheet = rule('html[data-labib-theme="labib"] .settings-sheet');
    // the page the cream (dark: the green-black ground), the menu down its side the sidebar's sunken tone, cards raised
    expect(prop(sheet, '--ab-content')).toBe('var(--ab-tone-page)');
    expect(prop(rule('html[data-labib-theme="labib"] .settings-sheet > nav'), 'background')).toBe('var(--ab-tone-side)');
    expect(prop(sheet, '--st-card')).toBe('var(--ab-tone-raised)');
    expect(prop(sheet, '--ab-fg')).toBe('var(--lb-ink)');
    expect(prop(sheet, '--st-on')).toBe('var(--ab-accent)');
    // every colour Settings fixes for itself (light and .dark) is the kit's here, and none of them a fixed colour
    const settings = readFileSync(join(pkg, '../../../apps/desktop/src/renderer/src/features/settings/settings.css'), 'utf8');
    const fixed = (selector: string) => {
      const at = settings.indexOf(`${selector} {`);
      return [...settings.slice(at, settings.indexOf('}', at)).matchAll(/(--[\w-]+):\s*#/g)].map((m) => m[1]!);
    };
    const greys = new Set([...fixed('.settings-sheet'), ...fixed('.dark .settings-sheet')]);
    expect(greys.size).toBeGreaterThan(10);
    for (const name of greys) expect(prop(sheet, name), name).toMatch(/^(?:var|color-mix)\(/);
    expect(sheet).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
  });
});

describe('the logo', () => {
  it('reads LABIB, never the kit’s spelling, in the SVGs a person sees', () => {
    for (const svg of [markSvg, wordmarkSvg, logoSvg]) {
      expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 [\d.]+ [\d.]+" role="img" aria-label="LABIB"><title>LABIB<\/title>/);
      expect(svg).not.toMatch(/labeeb/i);
    }
    const files = readdirSync(join(pkg, 'assets/logo')).filter((f) => f.endsWith('.svg'));
    expect(files.sort()).toEqual(['labib-logo.svg', 'labib-mark.svg', 'labib-wordmark.svg']);
    // the owner's picture (2026-12-16), its master (transparent) and the same square on its cream: make-mark.py; the face at the top of every email: make-email-mark.py
    expect(readdirSync(join(pkg, 'assets/logo')).filter((f) => !f.endsWith('.svg')).sort()).toEqual(['email-mark.png', 'labib-logo-source.png', 'labib-mark-cream.jpg', 'labib-mark.png']);
    for (const f of files) expect(readFileSync(join(pkg, 'assets/logo', f), 'utf8').trim()).toBe({ 'labib-logo.svg': logoSvg, 'labib-mark.svg': markSvg, 'labib-wordmark.svg': wordmarkSvg }[f]);
  });

  it('draws the mark as the owner’s picture, and the word as outlines (no font needed)', () => {
    // the owner's new logo (2026-12-16): the master picture as one embedded PNG, square, nothing redrawn as vectors
    expect(markSvg).toMatch(/^<svg [^>]*viewBox="0 0 256 256"[^>]*><title>LABIB<\/title><image width="256" height="256" href="data:image\/png;base64,[A-Za-z0-9+/=]+"\/><\/svg>$/);
    expect(markSvg.length).toBeLessThan(24_000); // inlined in pages and the window's bundle: kept small
    expect(LOGO_COLORS).toEqual({ sage: '#6b8f73', cream: '#f4ecda', moss: '#627060' }); // measured on the picture
    expect(logoSvg).toContain('fill="#627060"');
    expect(logoSvg).not.toContain('<text');
    // the lockup is the mark, unchanged, then the word: five letters as one path
    expect(logoSvg).toContain(markSvg.replace(/^<svg[^>]*><title>LABIB<\/title>/, '').replace(/<\/svg>$/, ''));
    expect((wordmarkSvg.match(/<path /g) ?? []).length).toBe(1);
  });
});
