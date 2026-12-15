/**
 * The app icon is Labib's mark everywhere (the owner's decision, 2026-12-04): the computer app's icons and installer
 * art, the phone's launcher, adaptive and splash pictures, and the site's favicons are all made from the mark's master
 * picture (the owner's new logo, 2026-12-15: scripts/make-mark.py, make-icons.py, labib/mobile/scripts/make-assets.py),
 * each place holds the brand's current file, and no icon carries anything but the logo's own colours: nothing of
 * AppuBot's orange bot, the old navy owl or the old vector mark.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { LOGO_COLORS, markSvg } from './logoSvg';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const BRAND = join(ROOT, 'labib/packages/brand/assets');
const ICONS = join(BRAND, 'icons');
const read = (p: string) => readFileSync(join(ROOT, p));

/** an 8-bit, non-interlaced RGB or RGBA PNG as RGBA pixels (what Pillow writes for these icons) */
function png(buf: Buffer): { w: number; h: number; px: Uint8Array } {
  let at = 8, w = 0, h = 0, type = 0;
  const idat: Buffer[] = [];
  while (at < buf.length) {
    const len = buf.readUInt32BE(at);
    const kind = buf.toString('latin1', at + 4, at + 8);
    const data = buf.subarray(at + 8, at + 8 + len);
    if (kind === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4); type = data[9]!;
      if (data[8] !== 8 || data[12] !== 0 || (type !== 2 && type !== 6)) throw new Error('unexpected PNG format');
    } else if (kind === 'IDAT') idat.push(data);
    at += 12 + len;
  }
  const bpp = type === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const out = new Uint8Array(w * h * 4);
  const line = new Uint8Array(stride);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]!;
    for (let i = 0; i < stride; i++) {
      const x = raw[y * (stride + 1) + 1 + i]!;
      const a = i >= bpp ? line[i - bpp]! : 0, b = prev[i]!, c = i >= bpp ? prev[i - bpp]! : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pred = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      line[i] = (x + pred) & 0xff;
    }
    for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) out[(y * w + x) * 4 + k] = k < bpp ? line[x * bpp + k]! : 255;
    prev = line.slice();
  }
  return { w, h, px: out };
}

const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
/** the logo's colours (measured by make-mark.py): its face, its glasses, its darker side */
const MARK_COLOURS = [LOGO_COLORS.sage, LOGO_COLORS.cream, LOGO_COLORS.shadow];
const rgbOf = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const dot = (a: number[], b: number[]) => a.reduce((t, x, k) => t + x * b[k]!, 0);
/** how far colour `p` is from the segment between colours `a` and `b` */
function toSegment(p: number[], a: number[], b: number[]): number {
  const d = b.map((v, k) => v - a[k]!);
  const t = Math.min(1, Math.max(0, dot(d, p.map((v, k) => v - a[k]!)) / dot(d, d)));
  return Math.hypot(...p.map((v, k) => v - a[k]! - t * d[k]!));
}
/** how far colour `p` is from the triangle of colours `a`, `b`, `c` (inside: from its plane) */
function toTriangle(p: number[], a: number[], b: number[], c: number[]): number {
  const q = p.map((v, k) => v - a[k]!), u = b.map((v, k) => v - a[k]!), w = c.map((v, k) => v - a[k]!);
  const [uu, uw, ww, qu, qw] = [dot(u, u), dot(u, w), dot(w, w), dot(q, u), dot(q, w)];
  const det = uu * ww - uw * uw;
  const s = (qu * ww - qw * uw) / det, t = (qw * uu - qu * uw) / det;
  const edges = Math.min(toSegment(p, a, b), toSegment(p, b, c), toSegment(p, a, c));
  return s >= 0 && t >= 0 && s + t <= 1 ? Math.min(edges, Math.hypot(...q.map((v, k) => v - s * u[k]! - t * w[k]!))) : edges;
}
/** a colour of the logo's family: its sage, its cream and the shading between them and darker (the picture's grain,
 *  the shadows under the glasses, its edges); never a hue of its own, as AppuBot's orange or the old owl's navy are */
const nearMark = (c: string) => {
  const [r, g, b] = rgbOf(c) as [number, number, number];
  return g >= Math.max(r, b) - 10 || toTriangle([r, g, b], ...(MARK_COLOURS.map(rgbOf) as [number[], number[], number[]])) <= 12;
};
/** the colours an icon paints fully, the most used first */
function solidColours(file: string): string[] {
  const { px } = png(read(file));
  const n = new Map<string, number>();
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] === 255) n.set(hex(px[i]!, px[i + 1]!, px[i + 2]!), (n.get(hex(px[i]!, px[i + 1]!, px[i + 2]!)) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}
/** the fully painted pixels of an icon nearest each of the logo's colours, as shares of all of them */
function shares(file: string): number[] {
  const { px } = png(read(file));
  const n = [0, 0, 0];
  let all = 0;
  const anchors = MARK_COLOURS.map(rgbOf);
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] !== 255) continue;
    const p = [px[i]!, px[i + 1]!, px[i + 2]!];
    const d = anchors.map((a) => Math.hypot(...a.map((v, k) => v - p[k]!)));
    n[d.indexOf(Math.min(...d))]! += 1;
    all++;
  }
  return n.map((v) => v / all);
}

describe('the app icon is Labib\'s mark', () => {
  it('the computer app takes each icon from the brand, unchanged', async () => {
    const { PICTURES } = (await import(/* @vite-ignore */ join(ROOT, 'labib/scripts/rebrand.mjs'))) as { PICTURES: Record<string, string> };
    const copies: Record<string, string> = {
      ...PICTURES,
      // Labib's own: Windows' .ico and Linux's icon set (electron-builder.yml)
      'apps/desktop/resources/icon.ico': 'icons/icon.ico',
      ...Object.fromEntries(readdirSync(join(ICONS, 'png')).map((f) => [`apps/desktop/resources/icons/${f}`, `icons/png/${f}`])),
    };
    for (const [to, from] of Object.entries(copies)) expect(read(to).equals(readFileSync(join(BRAND, from))), to).toBe(true);
    expect(readdirSync(join(ROOT, 'apps/desktop/resources/icons')).sort()).toEqual(
      ['16', '24', '32', '48', '64', '128', '256', '512', '1024'].map((n) => `${n}x${n}.png`).sort(),
    );
  });

  it('electron-builder packs the mark for each system, and AppuBot\'s icon sources are gone', () => {
    const yml = read('apps/desktop/electron-builder.yml').toString();
    expect(yml).toMatch(/^mac:[\s\S]*?^ {2}icon: resources\/compiled-icon\/Icon\.icns$/m);
    expect(yml).toMatch(/^win:[\s\S]*?^ {2}icon: resources\/icon\.ico$/m);
    expect(yml).toMatch(/^linux:[\s\S]*?^ {2}icon: resources\/icons$/m);
    for (const gone of ['apps/desktop/resources/AppuBot.icon', 'apps/desktop/resources/compiled-icon/Assets.car']) expect(existsSync(join(ROOT, gone)), gone).toBe(false);
    // the owl is shown nowhere in the app any more (the owner, wave 4): its in-app pictures are gone too
    for (const gone of ['apps/desktop/src/renderer/src/assets/app-icon.png', 'apps/desktop/src/renderer/src/assets/labib-owl.png']) expect(existsSync(join(ROOT, gone)), gone).toBe(false);
  });

  it('every icon is the logo in its own colours alone, at every size', () => {
    const files = [
      ...['icon-1024.png', 'icon-512.png', 'icon-256.png', 'icon-macos-1024.png'].map((f) => `labib/packages/brand/assets/icons/${f}`),
      ...readdirSync(join(ICONS, 'png')).map((f) => `labib/packages/brand/assets/icons/png/${f}`),
      'labib/packages/brand/assets/icons/touch-180.png',
      'labib/mobile/assets/icon.png',
      'labib/mobile/assets/adaptive-icon.png',
      'labib/mobile/assets/brand/splash-mark.png',
    ];
    for (const f of files) {
      // fully painted pixels are the logo's colours or a blend of them (its grain, its shading), nothing else
      const off = solidColours(f).filter((c) => !nearMark(c));
      expect(off, f).toEqual([]);
      // mostly the sage face, then the darker side and the cream glasses (on the phone's icon, the cream ground too):
      // the 16 px icon still has all three
      const [sage, cream, shadow] = shares(f);
      expect(sage, f).toBeGreaterThan(0.25);
      expect(cream, f).toBeGreaterThan(0.04);
      expect(shadow, f).toBeGreaterThan(0.04);
    }
    // transparent around the desktop icon (a dock or taskbar draws it on its own ground); opaque for iOS
    expect(png(read('labib/packages/brand/assets/icons/icon-1024.png')).px[3]).toBe(0);
    expect(png(read('labib/mobile/assets/icon.png')).px[3]).toBe(255);
  }, 30_000); // every pixel of every icon, in plain JS: slow under a full parallel run

  it('the phone\'s one-colour icons are the mark\'s silhouette in white', () => {
    for (const f of ['labib/mobile/assets/adaptive-icon-mono.png', 'labib/mobile/assets/notification-icon.png']) {
      const { w, px } = png(read(f));
      for (let i = 0; i < px.length; i += 4) if (px[i + 3]! > 0) expect(hex(px[i]!, px[i + 1]!, px[i + 2]!), f).toBe('#ffffff');
      // the face below the glasses is ink; the glasses (above it) are cut out somewhere along their row
      const at = (x: number, y: number) => px[(y * w + x) * 4 + 3]!;
      expect(at(Math.round(w * 0.45), Math.round(w * 0.64)), f).toBe(255);
      const row = Math.round(w * 0.47);
      expect([...Array(w).keys()].some((x) => at(x, row) === 0 && x > w * 0.3 && x < w * 0.7), f).toBe(true);
    }
  });

  it('the SVG icons hold the mark\'s own picture', () => {
    const picture = /<image [^>]*\/>/.exec(markSvg)![0];
    for (const f of ['icons/icon.svg', 'icons/favicon.svg']) {
      const svg = readFileSync(join(BRAND, f), 'utf8');
      expect(svg, f).toContain(picture);
      expect(svg, f).not.toMatch(/<(rect|path)\b/); // nothing of the old vector mark
    }
  });

  it('the app icon\'s looks in Settings › Appearance are the new logo, recoloured', () => {
    const tile = (look: string) => `apps/desktop/src/renderer/src/assets/app-icons/${look}.png`;
    // the default look is the app's own icon
    expect(read(tile('default')).equals(readFileSync(join(ICONS, 'app-icons/default-256.png')))).toBe(true);
    expect(png(read(tile('default'))).w).toBe(256);
    // each other look is mostly its own face colour (dark, amber, midnight), not the sage
    const faces: Record<string, string> = { dark: '#252b24', amber: '#c88840', midnight: '#192732' };
    for (const [look, face] of Object.entries(faces)) {
      const { px } = png(read(tile(look)));
      const want = rgbOf(face);
      let near = 0, all = 0;
      for (let i = 0; i < px.length; i += 4) {
        if (px[i + 3] !== 255) continue;
        all++;
        if (Math.hypot(px[i]! - want[0]!, px[i + 1]! - want[1]!, px[i + 2]! - want[2]!) < 40) near++;
      }
      expect(near / all, look).toBeGreaterThan(0.3);
    }
  });

  it('the site and the phone point at the new pictures', () => {
    const assets = read('labib/site/scripts/brand-assets.mjs').toString();
    for (const f of ["'icons/favicon.svg': 'favicon.svg'", "'icons/icon.ico': 'favicon.ico'", "'icons/touch-180.png': 'apple-touch-icon.png'"]) expect(assets).toContain(f);
    const config = read('labib/mobile/app.config.js').toString();
    expect(config).toContain("image: './assets/brand/splash-mark.png'");
    expect(config).toMatch(/backgroundColor: MARK_CREAM/);
  });
});
