#!/usr/bin/env node
/**
 * Copies what the site shows of Labib's brand from labib/packages/brand into public/brand/ (git-ignored), so the
 * mark, the icons, the logo and the IBM Plex Sans Arabic font have one home: @labib/brand. Runs before `next dev` and `next build`.
 */
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const site = join(dirname(fileURLToPath(import.meta.url)), '..');
const brand = join(site, '..', 'packages', 'brand', 'assets');
const out = join(site, 'public', 'brand');

const FILES = {
  // the app icon is Labib's mark (the owner, 2026-12-04): the tab's icon, the home screen's, the share card's and the
  // header's are all made from its master picture (the owner's new logo, 2026-12-15; scripts/make-mark.py, make-icons.py)
  'icons/favicon.svg': 'favicon.svg',
  'icons/icon.ico': 'favicon.ico',
  'icons/touch-180.png': 'apple-touch-icon.png',
  'icons/icon-512.png': 'icon-512.png',
  'logo/labib-mark.svg': 'mark.svg',
  // the emails' (labib/server/src/adapters/messaging/template.ts): its address stays, or emails already sent lose their picture
  'logo/email-mark.png': 'email-mark.png',
  'labib-logo-transparent.png': 'logo-light.png',
  'fonts/IBMPlexSansArabic-Regular.ttf': 'IBMPlexSansArabic-Regular.ttf',
  'fonts/IBMPlexSansArabic-SemiBold.ttf': 'IBMPlexSansArabic-SemiBold.ttf',
  'fonts/IBMPlexSansArabic-Bold.ttf': 'IBMPlexSansArabic-Bold.ttf',
  'fonts/IBMPlexSansArabic-OFL.txt': 'IBMPlexSansArabic-OFL.txt',
  'fonts/thmanyahsans-Regular.woff2': 'thmanyahsans-Regular.woff2',
  'fonts/thmanyahsans-Medium.woff2': 'thmanyahsans-Medium.woff2',
  'fonts/thmanyahsans-Bold.woff2': 'thmanyahsans-Bold.woff2',
  'fonts/thmanyahserifdisplay-Medium.woff2': 'thmanyahserifdisplay-Medium.woff2',
  'fonts/thmanyahserifdisplay-Bold.woff2': 'thmanyahserifdisplay-Bold.woff2',
  'fonts/thmanyahserifdisplay-Black.woff2': 'thmanyahserifdisplay-Black.woff2',
};

// the sign-in's font, as named in the one place that says it (packages/brand/src/webLook.ts)
for (const [, f] of readFileSync(join(brand, '..', 'src', 'webLook.ts'), 'utf8').matchAll(/file: '([^']+\.woff2)'/g)) FILES[`fonts/${f}`] = f;

mkdirSync(out, { recursive: true });
for (const [from, to] of Object.entries(FILES)) copyFileSync(join(brand, from), join(out, to));
// at the root too: browsers and feed readers ask for /favicon.ico whatever the page says (git-ignored as well)
copyFileSync(join(brand, 'icons/icon.ico'), join(site, 'public', 'favicon.ico'));
console.log(`brand assets copied to ${out}`);
