#!/usr/bin/env python3
"""The mark at the top of Labib's emails (labib/server/src/adapters/messaging/template.ts): its upper part, looking over
the edge of the card as on the sign-in page. It has the app icons' thin light edge, so one picture shows on a light
page and on a dark one: Gmail reads no rule that would swap it. A PNG, because mail programs show no SVG; twice the
size it is shown at (96 by 70). The site serves it at /brand/email-mark.png (labib/site/scripts/brand-assets.mjs).

Usage: py -3 labib/packages/brand/scripts/make-email-mark.py   (needs Pillow)
"""
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from markraster import EDGE, render, tint  # noqa: E402

WIDTH, HEIGHT, LINE = 192, 140, 3
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'logo', 'email-mark.png')

img = tint(render(WIDTH, WIDTH), EDGE)
img.alpha_composite(render(WIDTH, WIDTH - 2 * LINE))
img.crop((0, 0, WIDTH, HEIGHT)).save(OUT, optimize=True)
print(f'{OUT}: {os.path.getsize(OUT)} bytes')
