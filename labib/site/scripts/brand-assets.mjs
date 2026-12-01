#!/usr/bin/env node
/**
 * Copies what the site shows of Labib's brand from labib/packages/brand into public/brand/ (git-ignored), so the
 * owl, the logo and the IBM Plex Sans Arabic font have one home: @labib/brand. Runs before `next dev` and `next build`.
 */
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const site = join(dirname(fileURLToPath(import.meta.url)), '..');
const brand = join(site, '..', 'packages', 'brand', 'assets');
const out = join(site, 'public', 'brand');

const FILES = {
  'icons/icon-256.png': 'icon-256.png',
  'icons/icon-512.png': 'icon-512.png',
  'labib-logo-transparent.png': 'logo-light.png',
  'fonts/IBMPlexSansArabic-Regular.ttf': 'IBMPlexSansArabic-Regular.ttf',
  'fonts/IBMPlexSansArabic-SemiBold.ttf': 'IBMPlexSansArabic-SemiBold.ttf',
  'fonts/IBMPlexSansArabic-Bold.ttf': 'IBMPlexSansArabic-Bold.ttf',
  'fonts/IBMPlexSansArabic-OFL.txt': 'IBMPlexSansArabic-OFL.txt',
};

mkdirSync(out, { recursive: true });
for (const [from, to] of Object.entries(FILES)) copyFileSync(join(brand, from), join(out, to));
console.log(`brand assets copied to ${out}`);
