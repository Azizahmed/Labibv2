#!/usr/bin/env node
/**
 * Draws the picture a shared link shows (public/social/ar.png and en.png, 1200 x 630), from the first screen's title and
 * the sales team's faces on the Sadu cloth. The pictures are kept in git. Run it by hand after `pnpm build` when the title, the font or the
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
  const title = /<h1[^>]*><span class="sr">([^<]+)</.exec(page)[1];
  const name = lang === 'ar' ? 'لبيب' : 'Labib';
  // the cloth, as the first screen draws it
  const cloth = /<svg[^>]*class="sadu[\s\S]*?<\/svg>/.exec(page)[0];
  const faces = [0, 1, 2, 3, 4].map((i) => `<img src="${url(`faces/sales-floor-${i}.svg`, 'image/svg+xml')}">`).join('');
  const html = `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><meta charset="utf-8"><style>
@font-face{font-family:W;font-weight:700;src:url("${url(`brand/Alexandria-${lang === 'ar' ? 'arabic' : 'latin'}.woff2`, 'font/woff2')}")}
:root{--sadu-r:#a92027;--sadu-o:#e0962a;--sadu-g:#2f7d52;--sadu-b:#2f5ba8;--sadu-w:#f3eee0;--sadu-k:#17120f}
*{box-sizing:border-box;margin:0}html,body{width:1200px;height:630px;overflow:hidden}body{position:relative;padding:56px 76px;background:#0b0d0b;color:#f4f5f0;font:700 78px/1.24 W}
.b{display:flex;align-items:center;gap:20px;font-size:44px;line-height:1}.b img{width:66px}h1{margin-top:62px;font-size:${lang === 'ar' ? 76 : 92}px;line-height:${lang === 'ar' ? 1.3 : 1.12};white-space:nowrap;letter-spacing:${lang === 'ar' ? 0 : '-.02em'}}
.s{position:absolute;inset:auto 0 0;height:236px;overflow:hidden}.s svg{display:block;width:100%;height:760px}.f{position:absolute;inset-inline:76px;bottom:48px;display:flex;justify-content:space-between}.f img{width:140px;border-radius:26%;box-shadow:0 0 0 6px #0b0d0b}</style>
<div class="b"><img src="${url('brand/favicon.svg', 'image/svg+xml')}"><span>${name}</span></div><h1>${title}</h1><div class="s">${cloth}</div><div class="f">${faces}</div></html>`;
  const file = join(dir, `${lang}.html`);
  writeFileSync(file, html);
  execFileSync(chrome, ['--headless=new', '--hide-scrollbars', `--user-data-dir=${join(dir, 'profile')}`, '--window-size=1200,630', '--virtual-time-budget=2000', `--screenshot=${join(site, 'public', 'social', `${lang}.png`)}`, pathToFileURL(file).href], { stdio: 'ignore' });
}
try { rmSync(dir, { recursive: true, force: true }); } catch { /* Chrome may still hold its profile for a moment */ }
