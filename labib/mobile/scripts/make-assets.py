#!/usr/bin/env python3
"""
Makes the phone app's icons and splash from Labib's mark (labib/packages/brand/assets/logo/labib-mark.png, the owner's
new logo, 2026-12-15), with the
brand's renderer (labib/packages/brand/scripts/markraster.py), so the phone's icon is the computer's, drawn for the phone:
  - icon.png: iOS and the default icon, a full-bleed opaque square (Apple refuses transparency; the phone rounds it):
    the mark on the kit's cream
  - adaptive-icon.png: Android's foreground, the mark alone on transparent, inside the circle every launcher's mask
    keeps (its background is the same cream, app.config.js)
  - adaptive-icon-mono.png: Android 13's themed icon, the tile in white (its face and its darker side; the glasses
    cut out), inside the same circle
  - notification-icon.png: the same silhouette at 96 px (24 dp at xxxhdpi, the mark 20 dp)
  - brand/splash-mark.png: the mark for the splash screen, on the page's light or dark tone

Run from anywhere: py -3 labib/mobile/scripts/make-assets.py   (needs Pillow)
"""
import sys
from pathlib import Path

here = Path(__file__).resolve().parent
sys.dont_write_bytecode = True  # no __pycache__ beside the brand's scripts
sys.path.insert(0, str(here.parent.parent / 'packages/brand/scripts'))
from markraster import MARK, render  # noqa: E402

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


render(SIZE, SIZE * 0.70, background=MARK.cream).convert('RGB').save(out / 'icon.png', optimize=True)
largest_in_circle().save(out / 'adaptive-icon.png', optimize=True)
largest_in_circle(extruded=False, mono=WHITE).save(out / 'adaptive-icon-mono.png', optimize=True)
render(96, 80, extruded=False, mono=WHITE).save(out / 'notification-icon.png', optimize=True)
render(640, 640).save(out / 'brand' / 'splash-mark.png', optimize=True)
print('wrote', *sorted(str(p.relative_to(out)) for p in out.rglob('*.png')))
