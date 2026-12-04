/**
 * The window buttons on Windows and Linux sit on the colour the window paints under them, in its ink: the Labib
 * theme's cream and its dark green-black, a tinted background, the sidebar under them in Arabic, a dialog's dimming.
 * Main applies only checked `#rrggbb` pairs and remembers one per scheme for a new window and the next launch.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { LABIB_TOKENS } from '@labib/brand';
import {
  blockX, cornerColors, flatten, forgetTitleBar, over, parseColor, readReport, recallTitleBar, rememberTitleBar, restoreTitleBar,
  serialiseTitleBar, toHex, type CornerPage, type Rgba,
} from '../src/titleBar';

/** A page as a chain of elements from the one at the corner outwards, each with its background. */
interface Box { name: string; bg: string; parent: Box | null }
function chain(...from: Array<[string, string]>): Box {
  let parent: Box | null = null;
  for (const [name, bg] of [...from].reverse()) parent = { name, bg, parent };
  return parent!;
}
function page(top: Box | null, opts: { ink: string; dark?: boolean; width?: number; area?: { x: number; width: number } }): CornerPage<Box> & { asked: Array<[number, number]> } {
  const asked: Array<[number, number]> = [];
  return {
    asked,
    width: opts.width ?? 1200,
    area: opts.area ?? null,
    elementAt: (x, y) => { asked.push([x, y]); return top; },
    parentOf: (el) => el.parent,
    backgroundOf: (el) => el.bg,
    ink: opts.ink,
    dark: !!opts.dark,
    toRgba: parseColor,
  };
}

afterEach(() => { forgetTitleBar(); });

describe('reading the corner', () => {
  it('puts the buttons on the Labib theme’s cream in light and its own dark tone in dark, not AppuBot’s white or grey', () => {
    const l = LABIB_TOKENS.light;
    const light = cornerColors(page(chain(['header', 'rgba(0, 0, 0, 0)'], ['main', l.surface], ['body', '#fdfdfd']), { ink: l.ink }));
    expect(light).toEqual({ color: l.surface, symbolColor: l.ink, dark: false });

    const d = LABIB_TOKENS.dark;
    const dark = cornerColors(page(chain(['header', 'transparent'], ['main', d.surface]), { ink: d.ink, dark: true }));
    expect(dark).toEqual({ color: d.surface, symbolColor: d.ink, dark: true });
  });

  it('takes the sidebar’s tone when the sidebar is under the buttons (Arabic on Windows and Linux)', () => {
    const sunken = LABIB_TOKENS.light.surfaceSunken;
    const r = cornerColors(page(chain(['sidebar strip', 'rgba(0,0,0,0)'], ['aside', sunken], ['main', LABIB_TOKENS.light.surface]), { ink: '#262c24' }));
    expect(r?.color).toBe(sunken);
  });

  it('composites see-through layers onto what is under them, as a dialog’s dimming does', () => {
    // black at 40% over the cream
    const r = cornerColors(page(chain(['backdrop', 'rgba(0, 0, 0, 0.4)'], ['body', '#f2efe1']), { ink: '#262c24' }));
    expect(r?.color).toBe(toHex({ r: 0xf2 * 0.6, g: 0xef * 0.6, b: 0xe1 * 0.6, a: 1 }));
  });

  it('lays a see-through ink over the background (an ink written with alpha)', () => {
    const r = cornerColors(page(chain(['main', '#ffffff']), { ink: 'rgba(0, 0, 0, 0.5)' }));
    expect(r?.symbolColor).toBe('#808080');
  });

  it('falls back to the window’s own background where nothing on the page is opaque', () => {
    expect(cornerColors(page(null, { ink: '#1c1c1c' }))?.color).toBe('#fdfdfd');
    expect(cornerColors(page(chain(['x', 'transparent']), { ink: '#fcfcfc', dark: true }))?.color).toBe('#121212');
  });

  it('reads inside the buttons’ block at the top right, clear of the edge', () => {
    const p = page(chain(['main', '#fff']), { ink: '#000', width: 900 });
    cornerColors(p);
    expect(p.asked).toEqual([[888, 12]]);
    expect(cornerColors(page(null, { ink: '#000', width: 0 }))).toBeNull();
  });

  it('reads the block at its inner edge, where it meets the page’s strip, on whichever side the system puts it', () => {
    // the app in Arabic on an English system: the block stays on the right, over the rail and the chats panel's top
    const p = page(chain(['panel strip', 'transparent'], ['body', '#e8e4d2']), { ink: '#262c24', width: 1040, area: { x: 0, width: 927 } });
    expect(cornerColors(p)?.color).toBe('#e8e4d2');
    expect(p.asked).toEqual([[939, 12]]);
    // a right-to-left system: Chromium puts the block on the left
    expect(blockX(1040, { x: 113, width: 927 })).toBe(101);
    // no overlay (hidden, or none): the window's top right
    expect(blockX(1040, { x: 0, width: 0 })).toBe(1028);
    expect(blockX(1040, null)).toBe(1028);
  });
});

describe('colours', () => {
  it('parses what getComputedStyle and a canvas give back', () => {
    expect(parseColor('rgb(242, 239, 225)')).toEqual({ r: 242, g: 239, b: 225, a: 1 });
    expect(parseColor('rgba(28,28,28,0.05)')).toEqual({ r: 28, g: 28, b: 28, a: 0.05 });
    expect(parseColor('rgb(28 28 28 / 50%)')).toEqual({ r: 28, g: 28, b: 28, a: 0.5 });
    expect(parseColor('#abc')).toEqual({ r: 0xaa, g: 0xbb, b: 0xcc, a: 1 });
    expect(parseColor('#00000080')?.a).toBeCloseTo(0.502, 2);
    expect(parseColor('transparent')?.a).toBe(0);
    expect(parseColor('oklch(0.9 0.02 90)')).toBeNull();
  });

  it('composites source-over', () => {
    const white: Rgba = { r: 255, g: 255, b: 255, a: 1 };
    expect(over({ r: 0, g: 0, b: 0, a: 0 }, white)).toEqual(white);
    expect(toHex(flatten([{ r: 0, g: 0, b: 0, a: 0.5 }, { r: 255, g: 0, b: 0, a: 0.5 }], white))).toBe('#804040');
  });
});

describe('what main applies and remembers', () => {
  it('takes only two #rrggbb colours and a scheme', () => {
    expect(readReport({ color: '#F2EFE1', symbolColor: '#262c24', dark: false })).toEqual({ color: '#f2efe1', symbolColor: '#262c24', dark: false });
    expect(readReport({ color: 'red', symbolColor: '#262c24', dark: false })).toBeNull();
    expect(readReport({ color: '#f2efe1', symbolColor: 'url(x)', dark: false })).toBeNull();
    expect(readReport({ color: '#f2efe1', symbolColor: '#262c24' })).toBeNull();
    expect(readReport(null)).toBeNull();
  });

  it('remembers one pair per scheme, says when it changed, and keeps them across a launch', () => {
    expect(recallTitleBar('light')).toBeUndefined();
    expect(rememberTitleBar('light', { color: '#f2efe1', symbolColor: '#262c24' })).toBe(true);
    expect(rememberTitleBar('light', { color: '#f2efe1', symbolColor: '#262c24' })).toBe(false);
    rememberTitleBar('dark', { color: '#1c211b', symbolColor: '#eeebdd' });
    const saved = serialiseTitleBar();
    forgetTitleBar();
    restoreTitleBar(saved);
    expect(recallTitleBar('light')).toEqual({ color: '#f2efe1', symbolColor: '#262c24' });
    expect(recallTitleBar('dark')).toEqual({ color: '#1c211b', symbolColor: '#eeebdd' });
  });

  it('restores nothing from a broken or tampered file', () => {
    restoreTitleBar('{not json');
    restoreTitleBar(JSON.stringify({ light: { color: 'javascript:1', symbolColor: '#000000' } }));
    expect(recallTitleBar('light')).toBeUndefined();
  });
});
