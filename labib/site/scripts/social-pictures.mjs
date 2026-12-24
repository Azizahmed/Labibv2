#!/usr/bin/env node
/**
 * Draws the picture a shared link shows (public/social/ar.png and en.png, 1200 x 630), from the first screen's title and
 * the sales team's faces. The pictures are kept in git. Run it by hand after `pnpm build` when the title, the font or the
 * mark changes: node scripts/social-pictures.mjs "<path to Chrome>"
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const chrome = process.argv[2] ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const site = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(site, 'out');
const url = (path, type) => `data:${type};base64,${readFileSync(join(out, path)).toString('base64')}`;
const dir = mkdtempSync(join(tmpdir(), 'labib-social-'));
mkdirSync(join(site, 'public', 'social'), { recursive: true });

for (const lang of ['ar', 'en']) {
  const page = readFileSync(join(out, lang === 'ar' ? 'index.html' : 'en/index.html'), 'utf8');
  const title = /<h1[^>]*>([^<]+)<\/h1>/.exec(page)[1];
  const name = lang === 'ar' ? 'لبيب' : 'Labib';
  const faces = [0, 1, 2, 3, 4].map((i) => `<img src="${url(`faces/sales-floor-${i}.svg`, 'image/svg+xml')}">`).join('');
  const html = `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><meta charset="utf-8"><style>
@font-face{font-family:W;font-weight:700;src:url("${url('brand/IBMPlexSansArabic-Bold.woff2', 'font/woff2')}")}
*{box-sizing:border-box;margin:0}html,body{width:1200px;height:630px;overflow:hidden}body{position:relative;padding:64px 76px;background:#f3efe0;color:#262c24;font:700 78px/1.24 W}
.b{display:flex;align-items:center;gap:20px;font-size:44px;line-height:1}.b img{width:66px}h1{max-width:900px;margin-top:44px;font-size:${lang === 'ar' ? 84 : 76}px;line-height:${lang === 'ar' ? 1.3 : 1.12};text-wrap:balance;letter-spacing:${lang === 'ar' ? 0 : '-.02em'}}
.f{position:absolute;inset-inline:76px;bottom:-26px;display:flex;justify-content:space-between}.f img{width:176px}</style>
<div class="b"><img src="${url('brand/favicon.svg', 'image/svg+xml')}"><span>${name}</span></div><h1>${title}</h1><div class="f">${faces}</div></html>`;
  const file = join(dir, `${lang}.html`);
  writeFileSync(file, html);
  execFileSync(chrome, ['--headless=new', '--hide-scrollbars', `--user-data-dir=${join(dir, 'profile')}`, '--window-size=1200,630', '--virtual-time-budget=2000', `--screenshot=${join(site, 'public', 'social', `${lang}.png`)}`, pathToFileURL(file).href], { stdio: 'ignore' });
}
try { rmSync(dir, { recursive: true, force: true }); } catch { /* Chrome may still hold its profile for a moment */ }
