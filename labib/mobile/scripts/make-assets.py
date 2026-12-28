#!/usr/bin/env python3
"""
Makes the phone app's icons and splash from Labib's mark (labib/packages/brand/assets/logo/labib-mark.png, the owner's
new logo, 2026-12-28), with the
brand's renderer (labib/packages/brand/scripts/markraster.py), so the phone's icon is the computer's, drawn for the phone:
  - icon.png: iOS and the default icon, a full-bleed opaque square (Apple refuses transparency; the phone rounds it):
    the mark on its charcoal
  - adaptive-icon.png: Android's foreground, the mark alone on transparent, inside the circle every launcher's mask
    keeps (its background is the same charcoal, app.config.js)
  - adaptive-icon-mono.png: Android 13's themed icon, the tile in white (its face and its darker side; the glasses
    cut out), inside the same circle
  - notification-icon.png: the same silhouette at 96 px (24 dp at xxxhdpi, the mark 20 dp)
  - brand/splash-mark.png: the mark for the splash screen, on the page's light or dark tone

Run from anywhere: py -3 labib/mobile/scripts/make-assets.py   (needs Pillow)
"""
import sys
from pathlib import Path
from PIL import Image, ImageChops

here = Path(__file__).resolve().parent
sys.dont_write_bytecode = True  # no __pycache__ beside the brand's scripts
sys.path.insert(0, str(here.parent.parent / 'packages/brand/scripts'))
from markraster import MARK, recolour, render  # noqa: E402

out = here.parent / 'assets'
(out / 'brand').mkdir(parents=True, exist_ok=True)
WHITE = (255, 255, 255)
SIZE = 1024
# Android's adaptive icon: 108 dp, of which a circle 66 dp across is never masked away
SAFE_RADIUS = SIZE * 33 / 108


def within_circle(img, radius):
    """Every pixel the mark paints lies within `radius` of the canvas's centre."""
    a = img.getchannel('A').load()
    c = img.width / 2
    return all(a[x, y] == 0 or (x + 0.5 - c) ** 2 + (y + 0.5 - c) ** 2 <= radius ** 2
               for y in range(img.height) for x in range(img.width))


def largest_in_circle(**kw):
    """The mark as large as it fits in Android's safe circle (searched on a quarter-size canvas, then drawn full size)."""
    lo, hi = 100, SIZE
    while hi - lo > 4:
        mid = (lo + hi) // 2
        if within_circle(render(SIZE // 4, mid / 4, **kw), SAFE_RADIUS / 4):
            lo = mid
        else:
            hi = mid
    return render(SIZE, lo - 4, **kw)


def eyes_only(side: int) -> Image.Image:
    """Only the white pill eyes of the mark on transparent, so full-bleed charcoal backgrounds have zero corner seam."""
    full = render(side, side, extruded=False)
    alpha = ImageChops.subtract(full.getchannel('A'), MARK.ink().resize((side, side), Image.LANCZOS))
    out = Image.new('RGBA', (side, side), (*MARK.eyes, 255))
    out.putalpha(alpha)
    return out


# Full-bleed charcoal icon for iOS & Android (no outer border, no rounded-corner seam)
full_icon = Image.new('RGBA', (SIZE, SIZE), (*MARK.tile, 255))
eyes_big = eyes_only(int(round(SIZE * 0.90)))
full_icon.alpha_composite(eyes_big, ((SIZE - eyes_big.width) // 2, (SIZE - eyes_big.height) // 2))
full_icon.convert('RGB').save(out / 'icon.png', optimize=True)

adaptive_fg = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
eyes_safe = eyes_only(int(round(SAFE_RADIUS * 1.9)))
adaptive_fg.alpha_composite(eyes_safe, ((SIZE - eyes_safe.width) // 2, (SIZE - eyes_safe.height) // 2))
adaptive_fg.save(out / 'adaptive-icon.png', optimize=True)

largest_in_circle(extruded=False, mono=WHITE).save(out / 'adaptive-icon-mono.png', optimize=True)
render(96, 80, extruded=False, mono=WHITE).save(out / 'notification-icon.png', optimize=True)
render(640, 640).save(out / 'brand' / 'splash-mark.png', optimize=True)
# the splash on a dark page: the mark reversed
render(640, 640, source=recolour(MARK.image, {'tile': MARK.eyes, 'eyes': MARK.tile})).save(out / 'brand' / 'splash-mark-dark.png', optimize=True)
print('wrote', *sorted(str(p.relative_to(out)) for p in out.rglob('*.png')))
