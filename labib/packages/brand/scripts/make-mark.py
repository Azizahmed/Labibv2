#!/usr/bin/env python3
"""Labib's mark from the owner's picture (2026-12-15): the sage tile, slightly 3D with its darker side, wearing round
cream glasses with tall cream pupils.

Reads assets/logo/labib-logo-source.jpg (2168x1920, the tile on a cream backdrop) and writes:
  assets/logo/labib-mark.png        the master: the tile alone on transparency (the backdrop removed, the tile's own dark
                                    side kept), cropped tightly to a square, MASTER px
  assets/logo/labib-mark-cream.jpg  the same square on the source's own cream (for places that need an opaque picture)
  assets/logo/labib-mark.svg        the master as an SVG (an embedded PNG, EMBED px, 128 colours): what `markSvg` is
  assets/logo/labib-logo.svg        the mark, then the wordmark LABIB (labib-wordmark.svg, made by make-logo.mjs)
  src/logoSvg.ts                    `markSvg`, `wordmarkSvg`, `logoSvg` and `LOGO_COLORS` for the code

Nothing is redrawn: every pixel inside the tile is the source's own, resampled. The tile is convex (a rounded square and
its extrusion), so its outline is the convex hull of its green pixels; that hull, drawn antialiased, is the alpha. The
glasses' arms run to the tile's edges in cream, so a colour key alone would cut them off; the hull keeps them. Edge
pixels (a blend of the tile and the backdrop) take the colour of the tile just inside them, so no cream fringe shows on a
dark page.

Usage: py -3 labib/packages/brand/scripts/make-mark.py   (needs Pillow and numpy)
Then make-icons.py and labib/mobile/scripts/make-assets.py draw every icon from the master.
"""
import base64
import io
import json
import os
import re
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
PKG = os.path.join(HERE, '..')
LOGO = os.path.join(PKG, 'assets', 'logo')
SOURCE = os.path.join(LOGO, 'labib-logo-source.jpg')
MASTER = 1536  # the master's side (the tile is about 1590 px across in the source: close to its own resolution)
EMBED = 256  # the PNG inside markSvg: sharp up to 128 CSS px at 2x (the rail, the sign-in logo, the badges)
SS = 4  # supersampling for the hull's antialiased edge


def hull(points: np.ndarray) -> list:
    """The convex hull (Andrew's monotone chain) of integer points, counter-clockwise."""
    pts = sorted(set(map(tuple, points.tolist())))

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    lower, upper = [], []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return lower[:-1] + upper[:-1]


def tile_alpha(rgb: np.ndarray) -> np.ndarray:
    """The tile's coverage (0..255): the convex hull of its green pixels, drawn at SS x and averaged down."""
    # the tile is every pixel clearly off the backdrop's cream (its green, its dark side, its pale rim), keyed on the
    # backdrop sampled along the picture's border; the cream inside it (the glasses) is enclosed by the hull below
    border = np.concatenate([rgb[:8].reshape(-1, 3), rgb[-8:].reshape(-1, 3), rgb[:, :8].reshape(-1, 3), rgb[:, -8:].reshape(-1, 3)])
    back = np.median(border, 0)
    green = np.sqrt(((rgb.astype(float) - back) ** 2).sum(-1)) > 26
    # keep the tile's own pixels: drop specks of JPEG noise in the backdrop (a pixel with too few tile neighbours)
    m = Image.fromarray((green * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))
    green = np.asarray(m) > 0
    ys, xs = np.nonzero(green)
    # the outline only needs each row's ends
    rows = {}
    for x, y in zip(xs.tolist(), ys.tolist()):
        lo, hi = rows.get(y, (x, x))
        rows[y] = (min(lo, x), max(hi, x))
    edge = np.array([(x, y) for y, (lo, hi) in rows.items() for x in (lo, hi + 1)] +
                    [(x, y + 1) for y, (lo, hi) in rows.items() for x in (lo, hi + 1)])
    poly = hull(edge)
    h, w = rgb.shape[:2]
    big = Image.new('L', (w * SS, h * SS), 0)
    # the green pixels sit half a pixel inside the true edge, which the hull of their corners already covers; pull the
    # outline in by half a pixel so the edge row is the blend, not a cream rim
    cx, cy = np.mean([p[0] for p in poly]), np.mean([p[1] for p in poly])

    def inset(p):
        dx, dy = p[0] - cx, p[1] - cy
        d = (dx * dx + dy * dy) ** 0.5
        return ((p[0] - 0.5 * dx / d) * SS, (p[1] - 0.5 * dy / d) * SS)

    ImageDraw.Draw(big).polygon([inset(p) for p in poly], fill=255)
    return np.asarray(big.reduce(SS)).astype(np.uint8)


def bleed(rgb: np.ndarray, solid: np.ndarray, steps: int = 10) -> np.ndarray:
    """Pixels outside `solid` take the average colour of their solid neighbours, ring by ring (no backdrop in edges)."""
    out = rgb.astype(float).copy()
    have = solid.copy()
    for _ in range(steps):
        acc = np.zeros_like(out)
        n = np.zeros(have.shape, float)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dx == 0 and dy == 0:
                    continue
                sh = np.roll(np.roll(have, dy, 0), dx, 1)
                acc += np.roll(np.roll(out, dy, 0), dx, 1) * sh[..., None]
                n += sh
        grow = (~have) & (n > 0)
        out[grow] = acc[grow] / n[grow][:, None]
        have = have | grow
    return out


def square_box(alpha: np.ndarray) -> tuple:
    ys, xs = np.nonzero(alpha)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    side = max(x1 - x0, y1 - y0)
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    return int(round(cx - side / 2)), int(round(cy - side / 2)), int(side)


def crop_square(img: Image.Image, box: tuple, fill) -> Image.Image:
    x, y, side = box
    out = Image.new(img.mode, (side, side), fill)
    out.paste(img, (-x, -y))
    return out


def colours(rgb: np.ndarray, alpha: np.ndarray) -> dict:
    """The tile's colours as the source paints them: its face, its dark side, the cream of the glasses, and the backdrop."""
    inside = alpha == 255
    px = rgb[inside].astype(int)
    g = px[:, 1] - px[:, 0]
    lum = px.sum(1)
    face = px[(g > 25) & (lum > 330)]
    side = px[(g > 12) & (lum < 300)]
    cream = px[(g < 6) & (lum > 690)]
    back = rgb[alpha == 0].astype(int)
    hexed = lambda a: '#' + ''.join(f'{int(round(v)):02x}' for v in np.median(a, 0))
    return {'sage': hexed(face), 'shadow': hexed(side), 'cream': hexed(cream), 'backdrop': hexed(back)}


def png_bytes(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, 'PNG', optimize=True)
    return buf.getvalue()


def main() -> None:
    src = Image.open(SOURCE).convert('RGB')
    rgb = np.asarray(src)
    alpha = tile_alpha(rgb)
    solid = np.asarray(Image.fromarray(alpha).filter(ImageFilter.MinFilter(9))) == 255
    clean = bleed(rgb, solid)
    rgba = np.dstack([np.clip(clean, 0, 255).astype(np.uint8), alpha])
    tile = Image.fromarray(rgba, 'RGBA')
    box = square_box(alpha)
    master = crop_square(tile, box, (0, 0, 0, 0)).resize((MASTER, MASTER), Image.LANCZOS)
    master.save(os.path.join(LOGO, 'labib-mark.png'), optimize=True)
    tones = colours(rgb, alpha)
    backdrop = tuple(int(tones['backdrop'][i:i + 2], 16) for i in (1, 3, 5))
    crop_square(src, box, backdrop).resize((MASTER, MASTER), Image.LANCZOS).save(os.path.join(LOGO, 'labib-mark-cream.jpg'), quality=94)

    # the mark as an SVG: the master, small enough to inline in every page and the window's bundle
    # 128 colours with their alpha: the same to the eye at this size, a seventh of the bytes
    small = master.resize((EMBED, EMBED), Image.LANCZOS).quantize(colors=128, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    data = base64.b64encode(png_bytes(small)).decode('ascii')
    image = f'<image width="{EMBED}" height="{EMBED}" href="data:image/png;base64,{data}"/>'
    mark = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {EMBED} {EMBED}" role="img" aria-label="LABIB">'
            f'<title>LABIB</title>{image}</svg>')
    # the full logo: the mark, then LABIB, the wordmark's cap height 132/168 of the mark's as before
    wm = open(os.path.join(LOGO, 'labib-wordmark.svg'), encoding='utf-8').read().strip()
    wvb = [float(v) for v in re.search(r'viewBox="([^"]+)"', wm).group(1).split()]
    wbody = re.sub(r'<title>.*?</title>', '', re.search(r'<svg[^>]*>(.*)</svg>', wm, re.S).group(1))
    cap = EMBED * 132 / 168
    k = cap / wvb[3]
    gap = EMBED * 30 / 168
    width = EMBED + gap + wvb[2] * k
    f = lambda n: f'{n:.2f}'.rstrip('0').rstrip('.')
    logo = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {f(width)} {EMBED}" role="img" aria-label="LABIB">'
            f'<title>LABIB</title>{image}<g transform="translate({f(EMBED + gap)} {f((EMBED - cap) / 2)}) scale({k:.6f})">'
            f'{wbody}</g></svg>')
    with open(os.path.join(LOGO, 'labib-mark.svg'), 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(mark + '\n')
    with open(os.path.join(LOGO, 'labib-logo.svg'), 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(logo + '\n')
    moss = re.search(r'fill="(#[0-9a-fA-F]{6})"', wm).group(1)
    ts = [
        '// Generated by scripts/make-mark.py from the owner\'s logo picture (2026-12-15): edit the script, not this file.',
        '',
        '/** Labib\'s mark alone: the sage tile with its darker side, wearing round cream glasses (app icon, avatar, small',
        ' *  spaces). The owner\'s picture itself, its backdrop removed, as a PNG inside an SVG. */',
        f'export const markSvg = {json.dumps(mark)};',
        '',
        '/** The wordmark LABIB alone (Barlow Condensed Bold, as outlines), for where the mark already shows nearby. */',
        f'export const wordmarkSvg = {json.dumps(wm)};',
        '',
        '/** The full logo: the mark, then LABIB. Headers, documents, the splash. */',
        f'export const logoSvg = {json.dumps(logo)};',
        '',
        '/** The logo\'s colours, measured on the picture: its face, its darker side, the glasses\' cream; and the wordmark. */',
        f"export const LOGO_COLORS = {{ sage: '{tones['sage']}', cream: '{tones['cream']}', shadow: '{tones['shadow']}', moss: '{moss}' }} as const;",
        '',
    ]
    with open(os.path.join(PKG, 'src', 'logoSvg.ts'), 'w', encoding='utf-8', newline='\n') as fh:
        fh.write('\n'.join(ts))
    print('mark written:', tones, f'square {box[2]} px from the source, markSvg {len(mark) // 1024} KB')


if __name__ == '__main__':
    main()
