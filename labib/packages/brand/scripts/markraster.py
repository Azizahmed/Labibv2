"""Labib's mark as pixels, read from its vector (assets/logo/labib-mark.svg, written by make-logo.mjs).

Shared by make-icons.py (the computer's icons and installer art) and labib/mobile/scripts/make-assets.py (the phone's),
so every icon is one drawing. Needs only Pillow: the mark is rounded rectangles and their sweep down and right, so it is
drawn hard-edged at a multiple of the size and averaged down, which gives each pixel its true coverage.

At every size the mark's edges land on whole pixels (the face square is a whole number of pixels, and so is every edge
inside it): a 16 px icon has a one-pixel cream ring and eye slots one pixel wide, crisp rather than a blur of sage.
"""
import os
import re
from PIL import Image, ImageChops, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
MARK_SVG = os.path.join(HERE, '..', 'assets', 'logo', 'labib-mark.svg')


def hex_rgb(s: str) -> tuple:
    s = s.lstrip('#')
    return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))


class Mark:
    """The mark's geometry, in the SVG's units: the face square, the rectangles drawn on it, and the extrusion."""

    def __init__(self, svg_path: str = MARK_SVG):
        src = open(svg_path, encoding='utf-8').read()
        self.svg = src
        vb = [float(v) for v in re.search(r'viewBox="([^"]+)"', src).group(1).split()]
        self.width, self.height = vb[2], vb[3]
        rects = []
        for attrs in re.findall(r'<rect ([^>]*?)/?>', src):
            a = dict(re.findall(r'([\w-]+)="([^"]*)"', attrs))
            rects.append({
                'x': float(a.get('x', 0)), 'y': float(a.get('y', 0)), 'w': float(a['width']), 'h': float(a['height']),
                'r': float(a.get('rx', 0)), 'fill': hex_rgb(a['fill']),
            })
        face = rects[0]
        assert face['x'] == 0 and face['y'] == 0 and face['w'] == face['h'], 'the mark starts with its face square'
        self.face = face
        self.rects = rects[1:]
        # the extrusion is the face swept to the viewBox's far corner (make-logo.mjs `extrusion()`), in the path's colour
        self.shadow = hex_rgb(re.search(r'<path [^>]*fill="([^"]+)"', src).group(1))
        self.dx, self.dy = self.width - face['w'], self.height - face['h']
        # the colour of the ring and the eyes (drawn over the face): holes in a one-colour version
        self.sage = face['fill']
        self.cream = self.rects[0]['fill']

    def body(self) -> str:
        """The SVG's drawing without its <svg>, <title> or label: to place the vector in another SVG."""
        inner = re.search(r'<svg[^>]*>(.*)</svg>', self.svg, re.S).group(1)
        return re.sub(r'<title>.*?</title>', '', inner, flags=re.S)


MARK = Mark()


def _rr(draw: ImageDraw.ImageDraw, x0, y0, x1, y1, r, fill):
    """A rounded rectangle covering [x0, x1) x [y0, y1) in (supersampled) pixels; Pillow's box includes its far edge."""
    x0, y0, x1, y1 = (round(v) for v in (x0, y0, x1, y1))
    if x1 <= x0 or y1 <= y0:
        return
    r = max(0, min(round(r), (x1 - x0) // 2, (y1 - y0) // 2))
    draw.rounded_rectangle([x0, y0, x1 - 1, y1 - 1], radius=r, fill=fill)


def _sweep(draw, x0, y0, side, r, dx, dy, fill):
    """The face square (side `side`, corners `r`) swept by (dx, dy): it, its copy, and the band between their corners."""
    _rr(draw, x0, y0, x0 + side, y0 + side, r, fill)
    _rr(draw, x0 + dx, y0 + dy, x0 + dx + side, y0 + dy + side, r, fill)
    if dx == 0 and dy == 0:
        return
    ln = (dx * dx + dy * dy) ** 0.5
    nx, ny = dy / ln, -dx / ln  # the side the sweep's top-right edge lies on
    tr = (x0 + side - r, y0 + r)
    bl = (x0 + r, y0 + side - r)
    quad = [
        (tr[0] + r * nx, tr[1] + r * ny), (tr[0] + dx + r * nx, tr[1] + dy + r * ny),
        (bl[0] + dx - r * nx, bl[1] + dy - r * ny), (bl[0] - r * nx, bl[1] - r * ny),
    ]
    draw.polygon(quad, fill=fill)


def fit(size: int, content: float, extruded: bool = True):
    """Where the mark goes in a `size` px square so its longest side is at most `content` px: the face square's side in
    whole pixels, the extrusion in whole pixels, and the top-left corner, centred on whole pixels."""
    m = MARK
    k = (m.width if extruded else m.face['w']) / m.face['w']
    face = max(4, int(content / k + 1e-9))
    dx = round(m.dx * face / m.face['w']) if extruded else 0
    dy = round(m.dy * face / m.face['w']) if extruded else 0
    w, h = face + dx, face + dy
    return face, dx, dy, (size - w) // 2, (size - h) // 2


def render(size: int, content: float, extruded: bool = True, mono=None, background=None, supersample=None) -> Image.Image:
    """The mark in a `size` px square (RGBA), its longest side `content` px, on `background` (an RGB tuple) or
    transparent. `mono` (an RGB tuple) draws it in one colour: the face, its border and the extrusion in that colour,
    the ring and the eyes cut out (Android's themed icon, the notification icon, the menu bar glyph)."""
    m = MARK
    face, dx, dy, ox, oy = fit(size, content, extruded)
    ss = supersample or (16 if size <= 64 else 8 if size <= 256 else 4)
    s = face / m.face['w']  # output pixels per SVG unit
    snap = lambda v: round(v * s)  # an edge inside the face, on a whole pixel
    big = Image.new('RGBA', (size * ss, size * ss), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    X, Y = ox * ss, oy * ss
    colour = (lambda c: (*mono, 255) if c != m.cream else (0, 0, 0, 0)) if mono else (lambda c: (*c, 255))
    if extruded:
        _sweep(d, X, Y, face * ss, m.face['r'] * s * ss, dx * ss, dy * ss, colour(m.shadow))
    _rr(d, X, Y, X + face * ss, Y + face * ss, m.face['r'] * s * ss, colour(m.sage))
    for r in m.rects:
        x0, y0, x1, y1 = snap(r['x']), snap(r['y']), snap(r['x'] + r['w']), snap(r['y'] + r['h'])
        # an eye keeps a whole pixel each way, however small the icon
        if x1 == x0:
            x1 += 1
        if y1 == y0:
            y1 += 1
        # under 4 px across, rounded corners only blur it (a 2 or 3 px eye would read as a plus): square
        radius = r['r'] * s * ss if min(x1 - x0, y1 - y0) >= 4 else 0
        _rr(d, X + x0 * ss, Y + y0 * ss, X + x1 * ss, Y + y1 * ss, radius, colour(r['fill']))
    img = big.convert('RGBa').reduce(ss).convert('RGBA')
    if background is not None:
        base = Image.new('RGBA', img.size, (*background, 255))
        base.alpha_composite(img)
        img = base
    return img


def layout(size: int, kind: str) -> float:
    """How much of a `size` px icon the mark fills (its longest side, in px).

    desktop: Linux docks and the Windows taskbar. A generous margin from 96 px up (the mark is a square, which reads
             larger than round icons), and only a pixel or two at 16 to 64 px, where every pixel counts.
    macos:   Apple's grid, the icon's body 824 of 1024 px (Finder and the Dock add the shadow around it).
    """
    if kind == 'macos':
        return size * 824 / 1024 if size >= 64 else size - 2 * round(size / 16)
    if size >= 96:
        return size * 0.86
    return size - 2 * int(size / 32 + 0.5)


def icon(size: int, kind: str = 'desktop') -> Image.Image:
    return render(size, layout(size, kind))


def tint(img: Image.Image, rgb) -> Image.Image:
    """`img`'s shape (its alpha) in one colour."""
    out = Image.new('RGBA', img.size, (*rgb, 255))
    out.putalpha(img.getchannel('A'))
    return out


def diff(a: Image.Image, b: Image.Image) -> int:
    return max(v for _, v in ImageChops.difference(a, b).getextrema())


WORDMARK_SVG = os.path.join(HERE, '..', 'assets', 'logo', 'labib-wordmark.svg')


def wordmark(height: int, rgb) -> Image.Image:
    """The wordmark LABIB (labib-wordmark.svg: the letters as outlines, only M, L, Q and Z) `height` px tall in one
    colour on transparent. Each outline is filled and XORed with the rest, so the counters of A and B stay open."""
    src = open(WORDMARK_SVG, encoding='utf-8').read()
    vb = [float(v) for v in re.search(r'viewBox="([^"]+)"', src).group(1).split()]
    ss = 8
    k = height * ss / vb[3]
    W, H = round(vb[2] * k) + 1, height * ss
    mask = Image.new('L', (W, H), 0)
    for d in re.findall(r' d="([^"]+)"', src):
        toks = re.findall(r'[MLQZ]|-?[\d.]+', d)
        polys, pts, i, cmd = [], [], 0, None
        while i < len(toks):
            t = toks[i]
            if t in 'MLQZ':
                cmd = t
                i += 1
                if cmd == 'Z':
                    polys.append(pts)
                    pts = []
                    continue
            n = [float(v) * k for v in toks[i:i + (4 if cmd == 'Q' else 2)]]
            i += len(n)
            if cmd == 'M' and pts:
                polys.append(pts)
                pts = []
            if cmd == 'Q':
                (x0, y0), (cx, cy, x1, y1) = pts[-1], n
                for j in range(1, 9):  # a quadratic curve as eight straight steps (each well under a pixel)
                    u = j / 8
                    pts.append(((1 - u) ** 2 * x0 + 2 * (1 - u) * u * cx + u * u * x1, (1 - u) ** 2 * y0 + 2 * (1 - u) * u * cy + u * u * y1))
            else:
                pts.append((n[0], n[1]))
        if pts:
            polys.append(pts)
        for p in polys:
            if len(p) < 3:
                continue
            one = Image.new('L', (W, H), 0)
            ImageDraw.Draw(one).polygon(p, fill=255)
            mask = ImageChops.logical_xor(mask.convert('1'), one.convert('1')).convert('L')
    out = Image.new('RGBA', (W, H), (*rgb, 255))
    out.putalpha(mask)
    return out.convert('RGBa').reduce(ss).convert('RGBA')
