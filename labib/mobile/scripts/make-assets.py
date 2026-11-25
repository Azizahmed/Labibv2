#!/usr/bin/env python3
"""
Makes the phone app's store icons from the brand's icon (labib/packages/brand/assets/icons/icon-1024.png).

The brand icon is a rounded square on a transparent margin, which suits the desktop. The stores want something else:
  - iOS: a full-bleed opaque square (Apple refuses an icon with transparency; the phone rounds it itself)
  - Android adaptive icon: the owl alone on transparent, inside the inner two thirds (the launcher masks the rest)

Run from anywhere: python3 labib/mobile/scripts/make-assets.py   (needs Pillow)
"""
from pathlib import Path
from PIL import Image, ImageDraw

NAVY = (0x19, 0x27, 0x32, 255)
here = Path(__file__).resolve().parent
src = Image.open(here.parent.parent / 'packages/brand/assets/icons/icon-1024.png').convert('RGBA')
out = here.parent / 'assets'
out.mkdir(exist_ok=True)

# iOS and the default icon: the rounded square's own area, stretched to the full canvas over navy
card = src.crop((82, 82, 942, 942)).resize((1024, 1024), Image.LANCZOS)
base = Image.new('RGBA', (1024, 1024), NAVY)
base.alpha_composite(card)
base.convert('RGB').save(out / 'icon.png')

# Android foreground: the owl on transparent, scaled into the safe zone. The navy that reaches the edge (a flood fill
# from the corner) is the background; navy inside the owl (its pupils) stays.
flat = base.convert('RGB')
SENTINEL = (255, 0, 255)
ImageDraw.floodfill(flat, (4, 4), SENTINEL, thresh=45)
owl = base.copy()
fp0, op = flat.load(), owl.load()
for y in range(owl.height):
    for x in range(owl.width):
        if fp0[x, y] == SENTINEL:
            op[x, y] = (0, 0, 0, 0)
owl = owl.crop(owl.getbbox())
scale = 600 / max(owl.size)
owl = owl.resize((round(owl.width * scale), round(owl.height * scale)), Image.LANCZOS)
fg = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
fg.alpha_composite(owl, ((1024 - owl.width) // 2, (1024 - owl.height) // 2))
fg.save(out / 'adaptive-icon.png')

# monochrome (Android 13 themed icons, and the notification icon): the owl's silhouette in white
mono = Image.new('RGBA', fg.size, (0, 0, 0, 0))
mp, fp = mono.load(), fg.load()
for y in range(fg.height):
    for x in range(fg.width):
        if fp[x, y][3] > 0:
            mp[x, y] = (255, 255, 255, fp[x, y][3])
mono.save(out / 'adaptive-icon-mono.png')
mono.crop(mono.getbbox()).resize((96, 96), Image.LANCZOS).save(out / 'notification-icon.png')
print('wrote', *sorted(p.name for p in out.glob('*.png')))
