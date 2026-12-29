// LABIB: the themes (packages/theme `palettes.ts`): Mono is the default and the first, tokens.css holds the same colours, every
// theme writes all of its own, and every word reads on every ground it is drawn on (4.5 to 1), in each of them, light and dark.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILT_IN_THEMES } from '@appubot/protocol';
import { DEFAULT_PALETTE, PALETTES, accentFill, contrast, dark, light, paletteCss, paletteOf, paletteVars, type Palette, type PaletteScheme } from '@appubot/theme';

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const hex = (c: Rgb): string => `#${c.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`;
/** a theme variable as it lands on a ground: a plain colour, or `color-mix(in srgb, #x N%, transparent)` */
function on(value: string, ground: string): string {
  if (/^#[0-9a-f]{6}$/i.test(value)) return value;
  const m = /^color-mix\(in srgb, (#[0-9a-f]{6}) ([\d.]+)%, transparent\)$/i.exec(value);
  if (!m) throw new Error(`not a colour this test reads: ${value}`);
  const [top, under, a] = [rgb(m[1]!), rgb(ground), Number(m[2]) / 100];
  return hex(top.map((c, i) => c * a + under[i]! * (1 - a)) as Rgb);
}
const mix = (ink: string, pct: number, ground: string): string => on(`color-mix(in srgb, ${ink} ${pct}%, transparent)`, ground);

const DESIGNED: Palette[] = [
  { id: 'c1', name: 'Neon', light: { side: '#fff3c4', page: '#fffbea', raised: '#ffffff', ink: '#2b2100', accent: '#ffd400' }, dark: { side: '#0a0a14', page: '#10101c', raised: '#1a1a2a', ink: '#e8e8ff', accent: '#3a2bff' } },
];
const ALL = [...PALETTES, ...DESIGNED];
const schemes = (p: Palette): [string, PaletteScheme, boolean][] => [[`${p.id} light`, p.light, false], [`${p.id} dark`, p.dark, true]];

describe('the themes', () => {
  it('open on Mono, the first of them, in the same order the bots know them by', () => {
    expect(DEFAULT_PALETTE).toBe('mono');
    expect(PALETTES[0]!.id).toBe('mono');
    expect(PALETTES.map((p) => p.id)).toEqual([...BUILT_IN_THEMES]);
    for (const id of [undefined, null, '', 'gone', 'labib']) expect(paletteOf(id).id, String(id)).toBe('mono');
  });

  it('have the default’s colours in tokens.css and in the plain objects, for the frame before a theme is painted', () => {
    const css = readFileSync(join(__dirname, '../../../../../../packages/theme/src/tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const mono = PALETTES[0]!;
    for (const [selector, scheme, isDark, plain] of [[':root', mono.light, false, light], ['.dark', mono.dark, true, dark]] as const) {
      const body = new RegExp(`(?:^|\\})\\s*${selector.replace('.', '\\.')} \\{([^}]*--ab-tone-page[^}]*)\\}`).exec(css)![1]!;
      const has = Object.fromEntries([...body.matchAll(/(--ab-[\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
      for (const [name, value] of Object.entries(paletteVars(scheme, isDark))) expect(has[name], `${selector} ${name}`).toBe(value);
      expect([plain.bg, plain.surface, plain.fg, plain.accent]).toEqual([scheme.page, scheme.raised, scheme.ink, accentFill(scheme.accent).fill]);
    }
  });

  it('each write every colour, the default and Orange as much as the rest: none leans on another', () => {
    const names = Object.keys(paletteVars(PALETTES[0]!.light, false)).sort();
    for (const p of ALL) {
      const css = paletteCss(p);
      for (const [label, scheme, isDark] of schemes(p)) {
        const vars = paletteVars(scheme, isDark);
        expect(Object.keys(vars).sort(), label).toEqual(names);
        for (const [k, v] of Object.entries(vars)) expect(css, label).toContain(`${k}:${v}`);
      }
    }
    const orange = paletteVars(paletteOf('appubot').light, false);
    expect(orange['--ab-sent']).toBe('#ee7944');
    expect(orange['--ab-agent-bubble']).toContain('#ee7944');
  });

  it('read everywhere: 4.5 to 1 for every word, on every ground, in every theme, light and dark', () => {
    for (const [label, scheme, isDark] of ALL.flatMap(schemes)) {
      const v = paletteVars(scheme, isDark);
      const { page, raised, side } = scheme;
      const grounds = {
        page, raised, side,
        'a reply’s bubble': on(v['--ab-agent-bubble']!, page),
        'a badge': on(v['--ab-accent-soft']!, page),
        'a badge on a card': on(v['--ab-accent-soft']!, raised),
        'a settings card': mix(scheme.ink, 4, page),
        'a well': on(v['--ab-surface-2']!, page),
      };
      for (const [ground, bg] of Object.entries(grounds)) {
        for (const word of ['--ab-fg', '--ab-fg-2', '--ab-muted', '--ab-link', '--ab-accent-strong']) {
          expect(contrast(on(v[word]!, bg), bg), `${label}: ${word} on ${ground}`).toBeGreaterThanOrEqual(4.5);
        }
      }
      // white on Orange itself reads 2.9: its ink is dark. An accent that carries white is taken down to where white reads
      expect(contrast(v['--ab-on-accent']!, v['--ab-accent']!), `${label}: on the accent`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(v['--ab-primary-fg']!, v['--ab-primary']!), `${label}: on a button`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(v['--ab-sent-fg']!, v['--ab-sent']!), `${label}: your message`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(v['--ab-sent-fg']!, v['--ab-sent-well']!), `${label}: code in your message`).toBeGreaterThanOrEqual(4.5);
      for (const bg of [v['--ab-sent']!, v['--ab-sent-well']!]) expect(contrast(on(v['--ab-sent-muted']!, bg), bg), `${label}: your message’s small words`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('paint your message and a reply’s bubble visibly, in Mono charcoal with white words, a soft gray in dark', () => {
    for (const [label, scheme, isDark] of PALETTES.flatMap(schemes)) {
      const v = paletteVars(scheme, isDark);
      // a gray of its own (Mono in dark) is the owner's own, softer than an accent (2026-12-29 #1)
      expect(contrast(v['--ab-sent']!, scheme.page), `${label}: your message on the page`).toBeGreaterThanOrEqual(scheme.sent ? 1.25 : 1.9);
      expect(on(v['--ab-agent-bubble']!, scheme.page), label).not.toBe(scheme.page);
    }
    const [mono] = PALETTES;
    expect([paletteVars(mono!.light, false)['--ab-sent'], paletteVars(mono!.light, false)['--ab-sent-fg']]).toEqual(['#2e2e2e', '#ffffff']);
    expect([paletteVars(mono!.dark, true)['--ab-sent'], paletteVars(mono!.dark, true)['--ab-sent-fg']]).toEqual(['#393937', '#eceae2']);
  });
});
