#!/usr/bin/env python3
"""The mark at the top of Labib's emails (labib/server/src/adapters/messaging/template.ts): its upper part, looking over
the edge of the card as on the sign-in page. A PNG, because mail programs show no SVG; twice the size it is shown at
(96 by 70). The site serves it at /brand/email-mark.png (labib/site/scripts/brand-assets.mjs).

Usage: py -3 labib/packages/brand/scripts/make-email-mark.py   (needs Pillow)
"""
import os
import sys

from PIL import Image

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from markraster import MARK  # noqa: E402

WIDTH, HEIGHT = 192, 140
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'logo', 'email-mark.png')

MARK.image.resize((WIDTH, WIDTH), Image.LANCZOS).crop((0, 0, WIDTH, HEIGHT)).save(OUT, optimize=True)
print(f'{OUT}: {os.path.getsize(OUT)} bytes')
