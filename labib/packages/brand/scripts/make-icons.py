#!/usr/bin/env python3
"""Labib's app icons and installer art, drawn from the mark's master picture (assets/logo/labib-mark.png, make-mark.py).

The owner's decision (2026-12-04): the app icon is Labib's mark for everyone, whatever theme they pick; since wave 4
(2026-12-08) the logo inside the app is the mark too. Since 2026-12-28 the mark is the owner's new logo (the charcoal
rounded tile with two white pill eyes), resampled from its master at every size, with a thin light edge on app icons. The old owl
pictures are still made here, apart, but nothing in the app or on the phone shows them.

Writes assets/icons/:
  icon.svg                 the icon as an SVG (the mark's picture on a 1024 canvas, the desktop margin)
  icon-1024/512/256.png    Linux and Windows: the window icon, the tray's fallback, the site's pictures
  png/<n>x<n>.png          Linux's icon set, 16 to 1024 (the .desktop entry, the AppImage, the dock)
  icon.ico                 Windows, 16 to 256, each size drawn on its own pixels
  icon.icns, icon-macos-1024.png
                           macOS, on Apple's grid (the body 824 of 1024); the png is the dev build's Dock icon
  app-icons/<look>.png, <look>-mac.png, <look>.ico, app-icons/<look>-256.png
                           the app icon's looks in Settings › Appearance (default, dark, amber, midnight): the mark
                           recoloured (markraster.recolour); the -256 pictures are the Appearance tiles
  apps/desktop/src/main/electron/trayPictures.ts
                           the tray's pictures (trayGlyph.ts): the mark in colour at each size Windows and Linux ask
                           for, and macOS's menu bar template glyph (the tile in black, the glasses cut out)
  favicon.svg, touch-180.png
                           the site's tab icon and the icon iOS puts on the home screen
  installerHeader.bmp, installerSidebar.bmp, background.tiff
                           the Windows installer's pictures and the macOS .dmg window
  logo-original-512.png, owl-original-512.png, cloud-promo.webp
                           the old owl's tile and the owl alone (shown nowhere since wave 4) and the cloud picture

Usage: py -3 labib/packages/brand/scripts/make-icons.py   (needs Pillow, and numpy for the recoloured looks)
Then copy them where the app takes them (labib/scripts/rebrand.mjs PICTURES lists each; the brand test checks them).
"""
import base64
import io
import os
import sys
import zlib

from PIL import Image, ImageDraw

sys.dont_write_bytecode = True  # no __pycache__ beside the scripts
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import markraster  # noqa: E402
from markraster import MARK, icon, recolour, render, wordmark  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, '..', 'assets')
OUT = os.path.join(ASSETS, 'icons')
# the logo's colours: the page is white, the words charcoal
PAPER = (0xFF, 0xFF, 0xFF)
WORD = MARK.tile
# the .dmg window's ground: a gray on which Finder's black (light mode) and white (dark mode) labels both read at about
# 4.6:1
DMG_GROUND = (0x76, 0x76, 0x78)
# the original look (in-app only)
NAVY = (0x19, 0x27, 0x32)
AMBER = (0xC8, 0x88, 0x40)

LINUX_SIZES = [16, 24, 32, 48, 64, 128, 256, 512, 1024]
ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
ICNS_SIZES = [16, 32, 64, 128, 256, 512, 1024]


def icon_svg() -> str:
    """The mark's picture placed as icon-1024.png places it (the same margin), so either can stand for the other."""
    side = int(round(markraster.layout(1024, 'desktop')))
    o = (1024 - side) // 2
    k = side / MARK.viewbox()
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024" role="img" '
            f'aria-label="Labib"><title>Labib</title><g transform="translate({o} {o}) scale({k:.6f})">{MARK.body()}</g></svg>\n')


# the .icns entries, each a PNG: 1x and 2x of every size Finder asks for (Pillow's writer leaves out 16 and 32 at 1x)
ICNS_TYPES = [(b'icp4', 16), (b'icp5', 32), (b'icp6', 64), (b'ic07', 128), (b'ic08', 256), (b'ic09', 512), (b'ic10', 1024),
              (b'ic11', 32), (b'ic12', 64), (b'ic13', 256), (b'ic14', 512)]


def icns(images: dict) -> bytes:
    body = b''
    for kind, n in ICNS_TYPES:
        buf = io.BytesIO()
        images[n].save(buf, 'PNG', optimize=True)
        body += kind + (8 + len(buf.getvalue())).to_bytes(4, 'big') + buf.getvalue()
    return b'icns' + (8 + len(body)).to_bytes(4, 'big') + body


def favicon_svg() -> str:
    """The mark edge to edge (a browser tab is small: no margin), reversed in a browser that is dark."""
    side = MARK.viewbox()
    tile, eyes = ('#%02x%02x%02x' % c for c in (MARK.tile, MARK.eyes))
    body = MARK.body().replace(f'fill="{tile}"', 'class="t"').replace(f'fill="{eyes}"', 'class="e"')
    style = (f'<style>.t{{fill:{tile}}}.e{{fill:{eyes}}}@media(prefers-color-scheme:dark){{.t{{fill:{eyes}}}.e{{fill:{tile}}}}}</style>')
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {side:g} {side:g}">{style}{body}</svg>\n'


# the app icon's looks (Settings › Appearance, apps/desktop/src/main/electron/appIcon.ts): the mark's face and its
# eyes in each look's colours, as the looks were before the new logo (ddf15f77)
LOOKS = {
    'dark': {'tile': (0x0B, 0x0B, 0x0C), 'eyes': (0xFF, 0xFF, 0xFF)},
    'amber': {'tile': (0xC8, 0x88, 0x40), 'eyes': (0xFF, 0xFF, 0xFF)},
    'midnight': {'tile': (0x19, 0x27, 0x32), 'eyes': (0xE8, 0xB8, 0x68)},
}
LOOK_ICO_SIZES = [16, 24, 32, 48, 64, 128, 256]


def app_icon_looks(desktop: dict) -> None:
    """Each look: <look>.png (Linux's window, 512), <look>-mac.png (the Dock, Apple's grid, 1024), <look>.ico (Windows),
    and <look>-256.png, the Appearance tile; the default look is the app's own icon (its tile is default-256.png)."""
    out = os.path.join(OUT, 'app-icons')
    os.makedirs(out, exist_ok=True)
    desktop[256].save(os.path.join(out, 'default-256.png'), optimize=True)
    for look, tones in LOOKS.items():
        pic = recolour(MARK.image, tones)
        sizes = {n: icon(n, source=pic) for n in set(LOOK_ICO_SIZES + [512])}
        sizes[512].save(os.path.join(out, f'{look}.png'), optimize=True)
        sizes[256].save(os.path.join(out, f'{look}-256.png'), optimize=True)
        icon(1024, 'macos', source=pic).save(os.path.join(out, f'{look}-mac.png'), optimize=True)
        sizes[256].save(os.path.join(out, f'{look}.ico'), sizes=[(n, n) for n in LOOK_ICO_SIZES], append_images=[sizes[n] for n in LOOK_ICO_SIZES])


TRAY_TS = os.path.join(HERE, '..', '..', '..', '..', 'apps', 'desktop', 'src', 'main', 'electron', 'trayPictures.ts')
TRAY_MARK_SIZES = [16, 20, 24, 32, 64]
TRAY_GLYPH_SIZES = [18, 36]


def bgra(img: Image.Image) -> bytes:
    """Premultiplied BGRA, what Electron's nativeImage takes as a bitmap."""
    r, g, b, a = img.convert('RGBa').split()
    return Image.merge('RGBA', (b, g, r, a)).tobytes()


def tray_pictures() -> None:
    """The tray's pictures as code (deflated, base64), so the tray draws them with no file to find at run time."""
    pics = {}
    for n in TRAY_MARK_SIZES:
        # with the icon's light edge: a tray is as often dark as light
        pics[f'mark{n}'] = icon(n)
    for n in TRAY_GLYPH_SIZES:
        pad = max(1, round(n / 36))
        pics[f'glyph{n}'] = render(n, n - 2 * pad, mono=(0, 0, 0))
    lines = [
        '// Generated by labib/packages/brand/scripts/make-icons.py from the mark\'s master picture (the owner\'s logo,',
        '// 2026-12-28): edit the script, not this file. Each picture is premultiplied BGRA, deflated, in base64.',
        '',
        '/** The mark in colour (Windows\' and Linux\'s tray), by size in px. */',
        'export const TRAY_MARK: Record<number, string> = {',
        *[f"  {n}: '{base64.b64encode(zlib.compress(bgra(pics[f'mark{n}']), 9)).decode()}'," for n in TRAY_MARK_SIZES],
        '};',
        '',
        '/** macOS\'s menu bar template glyph (black with alpha: the tile, the glasses cut out), by size in px. */',
        'export const TRAY_GLYPH: Record<number, string> = {',
        *[f"  {n}: '{base64.b64encode(zlib.compress(bgra(pics[f'glyph{n}']), 9)).decode()}'," for n in TRAY_GLYPH_SIZES],
        '};',
        '',
    ]
    with open(os.path.normpath(TRAY_TS), 'w', encoding='utf-8', newline='\n') as fh:
        fh.write('\n'.join(lines))


def flat(img: Image.Image, bg) -> Image.Image:
    base = Image.new('RGB', img.size, bg)
    base.paste(img, mask=img.split()[3])
    return base


def installer_art() -> None:
    # NSIS: the header (150x57, right of each page's title) and the sidebar (164x314, the welcome and finish pages, and
    # the uninstaller's), 24-bit BMPs: the mark and the wordmark on the kit's cream page
    header = Image.new('RGBA', (150, 57), (*PAPER, 255))
    m = render(41, 41)
    wm = wordmark(22, WORD)
    x = (150 - (m.width + 8 + wm.width)) // 2
    header.alpha_composite(m, (x, 8))
    header.alpha_composite(wm, (x + m.width + 8, (57 - wm.height) // 2 + 1))
    flat(header, PAPER).save(os.path.join(OUT, 'installerHeader.bmp'))
    side = Image.new('RGBA', (164, 314), (*PAPER, 255))
    m = render(104, 104)
    side.alpha_composite(m, ((164 - m.width) // 2, 74))
    wm = wordmark(30, WORD)
    side.alpha_composite(wm, ((164 - wm.width) // 2, 200))
    flat(side, PAPER).save(os.path.join(OUT, 'installerSidebar.bmp'))

    # the .dmg window, 660x400: the app at (175,215), Applications at (485,215) (electron-builder.yml `dmg`), a quiet
    # arrow between; the wordmark in cream at the top
    bg = Image.new('RGBA', (660, 400), (*DMG_GROUND, 255))
    d = ImageDraw.Draw(bg)
    d.line([(265, 215), (395, 215)], fill=(*PAPER, 255), width=4)
    d.polygon([(395, 203), (415, 215), (395, 227)], fill=(*PAPER, 255))
    wm = wordmark(40, PAPER)
    bg.alpha_composite(wm, ((660 - wm.width) // 2, 48))
    flat(bg, DMG_GROUND).save(os.path.join(OUT, 'background.tiff'))


# ---------- the original look (in-app only): the owl from the first logo, unchanged since it was made ----------

def owl() -> Image.Image:
    """The owl (the logo's "A"): the box around the logo's strongly coloured or dark pixels (the letters are light
    grey and fall outside it), cut whole so the cream face and glasses keep their pixels."""
    import colorsys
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


def owl_wordmark(height: int) -> Image.Image:
    logo = Image.open(os.path.join(ASSETS, 'labib-logo-transparent.png')).convert('RGBA')
    logo = logo.crop(logo.getbbox())
    return logo.resize((round(logo.width * height / logo.height), height), Image.LANCZOS)


def original_look() -> None:
    bird = owl()
    # the old owl's tile (until wave 4 the original look's in-app logo; shown nowhere now)
    tile(512, bird).save(os.path.join(OUT, 'logo-original-512.png'))
    # the owl alone on transparent (until wave 4 a team's tile in the original look; shown nowhere now)
    scale = 512 / max(bird.size)
    alone = bird.resize((round(bird.width * scale), round(bird.height * scale)), Image.LANCZOS)
    square = Image.new('RGBA', (512, 512), (0, 0, 0, 0))
    square.alpha_composite(alone, ((512 - alone.width) // 2, (512 - alone.height) // 2))
    square.save(os.path.join(OUT, 'owl-original-512.png'), optimize=True)
    # the cloud picture (880x360) in place of AppuBot's (not licensed to us: AppuBot's NOTICE)
    promo = Image.new('RGBA', (880, 360), NAVY + (255,))
    for i in range(6):
        r = 120 + i * 40
        ImageDraw.Draw(promo).ellipse([660 - r, 180 - r, 660 + r, 180 + r], outline=AMBER + (40 - i * 6,), width=2)
    promo.alpha_composite(tile(240, bird), (540, 60))
    wm = owl_wordmark(120)
    promo.alpha_composite(wm, (50, (360 - wm.height) // 2))
    flat(promo, NAVY).save(os.path.join(OUT, 'cloud-promo.webp'), quality=90)


def main() -> None:
    os.makedirs(os.path.join(OUT, 'png'), exist_ok=True)
    with open(os.path.join(OUT, 'icon.svg'), 'w', encoding='utf-8', newline='\n') as f:
        f.write(icon_svg())
    desktop = {n: icon(n) for n in sorted(set(LINUX_SIZES + ICO_SIZES))}
    for n in LINUX_SIZES:
        desktop[n].save(os.path.join(OUT, 'png', f'{n}x{n}.png'), optimize=True)
    for n in (1024, 512, 256):
        desktop[n].save(os.path.join(OUT, f'icon-{n}.png'), optimize=True)
    # each size of the .ico and the .icns is its own drawing, not the big one shrunk
    desktop[256].save(os.path.join(OUT, 'icon.ico'), sizes=[(n, n) for n in ICO_SIZES], append_images=[desktop[n] for n in ICO_SIZES])
    mac = {n: icon(n, 'macos') for n in ICNS_SIZES}
    with open(os.path.join(OUT, 'icon.icns'), 'wb') as f:
        f.write(icns(mac))
    mac[1024].save(os.path.join(OUT, 'icon-macos-1024.png'), optimize=True)
    # the site (labib/site/scripts/brand-assets.mjs): the tab's icon as a vector, and the touch icon iOS puts on the home
    # screen, opaque (iOS fills transparency with black) and rounded by the phone itself, the mark on white
    with open(os.path.join(OUT, 'favicon.svg'), 'w', encoding='utf-8', newline='\n') as f:
        f.write(favicon_svg())
    render(180, 180 * 0.70, background=PAPER).convert('RGB').save(os.path.join(OUT, 'touch-180.png'), optimize=True)
    app_icon_looks(desktop)
    tray_pictures()
    installer_art()
    original_look()
    print('icons written to', os.path.relpath(OUT))


if __name__ == '__main__':
    main()
