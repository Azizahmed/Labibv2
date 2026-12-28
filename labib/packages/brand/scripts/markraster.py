"""Labib's mark as pixels, from its master picture (assets/logo/labib-mark.png, written by make-mark.py from the owner's
logo, 2026-12-28: the charcoal rounded tile with two white pill eyes).

Shared by make-icons.py (the computer's icons and installer art) and labib/mobile/scripts/make-assets.py (the phone's),
so every icon is one picture. Needs only Pillow. Nothing is redrawn: each size is the master resampled (Lanczos, which
keeps the glasses' cream edges crisp), and from 64 px down lightly sharpened so the glasses still read at 16 px.
"""
import os
import re
from PIL import Image, ImageChops, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
MASTER_PNG = os.path.join(HERE, '..', 'assets', 'logo', 'labib-mark.png')
MARK_SVG = os.path.join(HERE, '..', 'assets', 'logo', 'labib-mark.svg')
LOGO_TS = os.path.join(HERE, '..', 'src', 'logoSvg.ts')


def hex_rgb(s: str) -> tuple:
    s = s.lstrip('#')
    return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))


class Mark:
    """The master picture (a square, the tile on transparency) and the colours make-mark.py measured on it."""

    def __init__(self):
        self.image = Image.open(MASTER_PNG).convert('RGBA')
        self.width = self.height = self.image.width
        self.svg = open(MARK_SVG, encoding='utf-8').read()
        ts = open(LOGO_TS, encoding='utf-8').read()
        c = dict(re.findall(r"(\w+): '(#[0-9a-f]{6})'", re.search(r'LOGO_COLORS = \{([^}]*)\}', ts).group(1)))
        self.tile, self.eyes = hex_rgb(c['tile']), hex_rgb(c['eyes'])
        self._ink = None

    def body(self) -> str:
        """The SVG's shapes without its <svg>, <title> or label: to place the picture in another SVG, in
        the SVG's own units (a square `viewbox()` wide)."""
        return re.search(r'</title>(.*)</svg>', self.svg, re.S).group(1)

    def viewbox(self) -> float:
        return float(re.search(r'viewBox="0 0 ([\d.]+) ', self.svg).group(1))

    def ink(self) -> Image.Image:
        """The tile as one colour's coverage (L): every part of it but the glasses' cream, which is cut out (how a
        one-colour icon shows the glasses)."""
        if self._ink is None:
            rgb = self.image.convert('RGB')
            # how cream a pixel is: none up to well past the face's lightness (its grain stays solid ink), all of it near
            # the glasses' cream, so their antialiased edges cut out by as much as they are cream
            lum = rgb.convert('L')
            face, cream = sum(self.tile) / 3, sum(self.eyes) / 3
            lo, hi = face + 0.35 * (cream - face), face + 0.8 * (cream - face)
            cream = lum.point(lambda v: max(0, min(255, round((v - lo) / (hi - lo) * 255))))
            self._ink = ImageChops.multiply(self.image.getchannel('A'), ImageChops.invert(cream))
        return self._ink


MARK = Mark()


def _scaled(img: Image.Image, side: int) -> Image.Image:
    out = img.resize((side, side), Image.LANCZOS, reducing_gap=3.0)
    if side <= 64:
        # a light unsharp mask: the 16 to 64 px icons keep the glasses' rims and pupils distinct from the face
        out = out.filter(ImageFilter.UnsharpMask(radius=0.6, percent=60, threshold=0))
    return out


def recolour(img: Image.Image, to: dict) -> Image.Image:
    """The picture in other colours: each pixel projected along the segment from the tile's colour to the eyes', then mapped to `to`'s
    `tile` and `eyes` (RGB tuples), keeping a fraction of the residual grain. For the app icon's other looks
    (Settings › Appearance). Needs numpy."""
    import numpy as np
    src = np.asarray(img).astype(float)
    rgb, alpha = src[..., :3], src[..., 3:]
    a0, a1 = np.array(MARK.tile, float), np.array(MARK.eyes, float)
    b0, b1 = np.array(to['tile'], float), np.array(to['eyes'], float)
    d = a1 - a0
    t = np.clip(((rgb - a0) @ d) / (d @ d), 0.0, 1.0)[..., None]
    rest = rgb - (a0 + t * d)
    out = b0 + t * (b1 - b0) + 0.4 * rest
    return Image.fromarray(np.dstack([np.clip(out, 0, 255), alpha]).round().astype(np.uint8), 'RGBA')


def render(size: int, content: float, extruded: bool = True, mono=None, background=None, supersample=None,
           source: Image.Image = None) -> Image.Image:
    """The mark in a `size` px square (RGBA), its side `content` px, centred, on `background` (an RGB tuple) or
    transparent. `mono` (an RGB tuple) draws it in one colour: the tile (its face and its darker side) in that colour,
    the glasses cut out (Android's themed icon, the notification icon). `source` draws another picture of the same
    square (a `recolour`ed one). `extruded` and `supersample` are the vector mark's and no longer matter: the picture
    has its own side."""
    side = max(4, int(round(content)))
    if mono is not None:
        a = _scaled(MARK.ink().convert('RGB'), side).convert('L')
        art = Image.new('RGBA', (side, side), (*mono, 255))
        art.putalpha(a)
    else:
        # resample premultiplied so the transparent edge never drags in a dark fringe
        art = _scaled((source or MARK.image).convert('RGBa'), side).convert('RGBA')
    img = Image.new('RGBA', (size, size), (*background, 255) if background is not None else (0, 0, 0, 0))
    img.alpha_composite(art, ((size - side) // 2, (size - side) // 2))
    return img


def layout(size: int, kind: str) -> float:
    """How much of a `size` px icon the mark fills (its side, in px).

    desktop: Linux docks and the Windows taskbar. A generous margin from 96 px up (the tile is a square, which reads
             larger than round icons), and only a pixel or two at 16 to 64 px, where every pixel counts.
    macos:   Apple's grid, the icon's body 824 of 1024 px (Finder and the Dock add the shadow around it).
    """
    if kind == 'macos':
        return size * 824 / 1024 if size >= 64 else size - 2 * round(size / 16)
    if size >= 96:
        return size * 0.86
    return size - 2 * int(size / 32 + 0.5)


EDGE = (0xDD, 0xDF, 0xE3)


def icon(size: int, kind: str = 'desktop', source: Image.Image = None) -> Image.Image:
    """An app icon: the mark inside a thin light edge, so the charcoal tile stands out on a dark taskbar or dock."""
    side = max(4, int(round(layout(size, kind))))
    w = max(1, round(side * 0.018))
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    o = (size - side) // 2
    shape = _scaled((source or MARK.image).getchannel('A').convert('RGB'), side).convert('L')
    img.paste(Image.new('RGBA', (side, side), (*EDGE, 255)), (o, o), shape)
    img.alpha_composite(render(side, side - 2 * w, source=source), (o, o))
    return img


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
