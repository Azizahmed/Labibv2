#!/usr/bin/env python3
"""Labib's app icons and installer art, made from the logo (labib/packages/brand/assets).

INTERIM: the logo we have is 669x373, so the owl is upscaled about 3.5x. Replace with renders from the SVG logo
when it arrives (docs/PLAN.md, phase 1, "الهوية البصرية"); the output names and sizes stay the same.

Usage: python3 labib/packages/brand/scripts/make-icons.py   (needs Pillow)
"""
import colorsys
import os
import base64
import io
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, '..', 'assets')
OUT = os.path.join(ASSETS, 'icons')
NAVY = (0x19, 0x27, 0x32)
MIST = (0xD9, 0xDC, 0xD9)
AMBER = (0xC8, 0x88, 0x40)


def owl() -> Image.Image:
    """The owl (the logo's "A"): the box around the logo's strongly coloured or dark pixels (the letters are light
    grey and fall outside it), cut whole so the cream face and glasses keep their pixels."""
    logo = Image.open(os.path.join(ASSETS, 'labib-logo-transparent.png')).convert('RGBA')
    px = logo.load()
    w, h = logo.size
    xs, ys = [], []
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 128:
                continue
            _, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            if s > 0.25 or v < 0.35:
                xs.append(x)
                ys.append(y)
    return logo.crop((min(xs) - 1, min(ys) - 1, max(xs) + 2, max(ys) + 2))


def tile(size: int, bird: Image.Image) -> Image.Image:
    """A navy rounded square (macOS-like 22% corners) with the owl centred on it."""
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    inset = round(size * 0.08)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([inset, inset, size - inset, size - inset], radius=round(size * 0.2), fill=NAVY + (255,))
    target = round((size - 2 * inset) * 0.78)
    scale = target / max(bird.size)
    b = bird.resize((round(bird.width * scale), round(bird.height * scale)), Image.LANCZOS)
    img.alpha_composite(b, ((size - b.width) // 2, (size - b.height) // 2 + round(size * 0.01)))
    return img


def flat(img: Image.Image, bg=NAVY) -> Image.Image:
    base = Image.new('RGB', img.size, bg)
    base.paste(img, mask=img.split()[3])
    return base


def wordmark(height: int) -> Image.Image:
    logo = Image.open(os.path.join(ASSETS, 'labib-logo-transparent.png')).convert('RGBA')
    logo = logo.crop(logo.getbbox())
    return logo.resize((round(logo.width * height / logo.height), height), Image.LANCZOS)


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    bird = owl()
    big = tile(1024, bird)
    big.save(os.path.join(OUT, 'icon-1024.png'))
    tile(512, bird).save(os.path.join(OUT, 'icon-512.png'))
    tile(256, bird).save(os.path.join(OUT, 'icon-256.png'))
    big.save(os.path.join(OUT, 'icon.icns'), sizes=[(16, 16), (32, 32), (64, 64), (128, 128), (256, 256), (512, 512), (1024, 1024)])
    big.save(os.path.join(OUT, 'icon.ico'), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    buf = io.BytesIO()
    big.save(buf, 'PNG')
    with open(os.path.join(OUT, 'icon.svg'), 'w') as f:
        f.write('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1024" height="1024" '
                'viewBox="0 0 1024 1024"><image width="1024" height="1024" xlink:href="data:image/png;base64,'
                + base64.b64encode(buf.getvalue()).decode() + '"/></svg>\n')

    # NSIS header 150x57 and sidebar 164x314 (24-bit BMP)
    header = Image.new('RGBA', (150, 57), NAVY + (255,))
    wm = wordmark(30)
    header.alpha_composite(wm, ((150 - wm.width) // 2, (57 - wm.height) // 2))
    flat(header).save(os.path.join(OUT, 'installerHeader.bmp'))
    side = Image.new('RGBA', (164, 314), NAVY + (255,))
    t = tile(140, bird)
    side.alpha_composite(t, (12, 40))
    wm = wordmark(26)
    if wm.width > 150:
        wm = wm.resize((150, round(wm.height * 150 / wm.width)), Image.LANCZOS)
    side.alpha_composite(wm, ((164 - wm.width) // 2, 200))
    flat(side).save(os.path.join(OUT, 'installerSidebar.bmp'))

    # the .dmg window 660x400: the app at (175,215), Applications at (485,215); a quiet arrow between
    bg = Image.new('RGBA', (660, 400), NAVY + (255,))
    d = ImageDraw.Draw(bg)
    d.line([(265, 215), (395, 215)], fill=AMBER + (255,), width=4)
    d.polygon([(395, 203), (415, 215), (395, 227)], fill=AMBER + (255,))
    wm = wordmark(40)
    bg.alpha_composite(wm, ((660 - wm.width) // 2, 40))
    flat(bg).save(os.path.join(OUT, 'background.tiff'))

    # the cloud picture (880x360) in place of AppuBot's (not licensed to us: AppuBot's NOTICE)
    promo = Image.new('RGBA', (880, 360), NAVY + (255,))
    for i in range(6):
        r = 120 + i * 40
        ImageDraw.Draw(promo).ellipse([660 - r, 180 - r, 660 + r, 180 + r], outline=AMBER + (40 - i * 6,), width=2)
    t = tile(240, bird)
    promo.alpha_composite(t, (540, 60))
    wm = wordmark(120)
    promo.alpha_composite(wm, (50, (360 - wm.height) // 2))
    flat(promo).save(os.path.join(OUT, 'cloud-promo.webp'), quality=90)
    print('icons written to', os.path.relpath(OUT))


if __name__ == '__main__':
    main()
