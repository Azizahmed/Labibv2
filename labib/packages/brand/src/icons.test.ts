/**
 * The app icon is Labib's mark everywhere (the owner's decision, 2026-12-04): the computer app's icons and installer
 * art, the phone's launcher, adaptive and splash pictures, and the site's favicons are all made from the vector mark
 * (scripts/make-icons.py, labib/mobile/scripts/make-assets.py), each place holds the brand's current file, and no icon
 * carries anything but the mark's own colours: nothing of AppuBot's orange bot or the old navy owl.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { markSvg } from './logoSvg';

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
/** the mark's colours (make-logo.mjs): its face, its ring and eyes, its extrusion */
const MARK_COLOURS = ['#779878', '#f2efe1', '#5e6d5a'];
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
/** a blend of the mark's colours (an antialiased edge inside it, where two or three of them meet), within rounding */
const nearMark = (c: string) => toTriangle(rgbOf(c), ...(MARK_COLOURS.map(rgbOf) as [number[], number[], number[]])) <= 3;
/** the colours an icon paints fully, the most used first */
function solidColours(file: string): string[] {
  const { px } = png(read(file));
  const n = new Map<string, number>();
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] === 255) n.set(hex(px[i]!, px[i + 1]!, px[i + 2]!), (n.get(hex(px[i]!, px[i + 1]!, px[i + 2]!)) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}
/** the colours an icon is mostly made of (antialiased edges blend two of them) */
const mainColours = (file: string) => solidColours(file).slice(0, 3).sort();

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

  it('every icon is drawn in the mark\'s colours alone, at every size', () => {
    const files = [
      ...['icon-1024.png', 'icon-512.png', 'icon-256.png', 'icon-macos-1024.png'].map((f) => `labib/packages/brand/assets/icons/${f}`),
      ...readdirSync(join(ICONS, 'png')).map((f) => `labib/packages/brand/assets/icons/png/${f}`),
      'labib/packages/brand/assets/icons/touch-180.png',
      'labib/mobile/assets/icon.png',
      'labib/mobile/assets/adaptive-icon.png',
      'labib/mobile/assets/brand/splash-mark.png',
    ];
    for (const f of files) {
      // fully painted pixels are the mark's colours or a blend of two of them where they meet, nothing else
      const off = solidColours(f).filter((c) => !nearMark(c));
      expect(off, f).toEqual([]);
      // and mostly the three themselves: the 16 px icon still has all three
      expect(mainColours(f), f).toEqual([...MARK_COLOURS].sort());
    }
    // transparent around the desktop icon (a dock or taskbar draws it on its own ground); opaque for iOS
    expect(png(read('labib/packages/brand/assets/icons/icon-1024.png')).px[3]).toBe(0);
    expect(png(read('labib/mobile/assets/icon.png')).px[3]).toBe(255);
  }, 30_000); // every pixel of every icon, in plain JS: slow under a full parallel run

  it('the phone\'s one-colour icons are the mark\'s silhouette in white', () => {
    for (const f of ['labib/mobile/assets/adaptive-icon-mono.png', 'labib/mobile/assets/notification-icon.png']) {
      const { w, px } = png(read(f));
      for (let i = 0; i < px.length; i += 4) if (px[i + 3]! > 0) expect(hex(px[i]!, px[i + 1]!, px[i + 2]!), f).toBe('#ffffff');
      // the centre is the face (ink), the ring around it is cut out
      const at = (x: number, y: number) => px[(y * w + x) * 4 + 3];
      expect(at(w / 2, w / 2), f).toBe(255);
    }
  });

  it('the vector icons hold the mark\'s own drawing', () => {
    const body = markSvg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '').replace(/<title>.*?<\/title>/, '');
    for (const f of ['icons/icon.svg', 'icons/favicon.svg']) {
      const svg = readFileSync(join(BRAND, f), 'utf8');
      expect(svg, f).toContain(body);
      expect(svg, f).not.toContain('<image');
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
