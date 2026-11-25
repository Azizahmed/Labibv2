#!/usr/bin/env node
/**
 * Renders docs/legal/*.md into legal/*.html for the site (Arabic first, right to left; each page's English part keeps
 * its own direction). Run after editing a legal draft: node labib/site/build-legal.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const require = createRequire(join(root, 'node_modules', '.pnpm', 'marked@16.4.2', 'node_modules', 'marked', 'package.json'));
const { marked } = require('marked');

const PAGES = { terms: 'الشروط · Terms', privacy: 'الخصوصية · Privacy', refunds: 'الاسترجاع · Refunds', 'acceptable-use': 'الاستخدام المقبول · Acceptable use' };
mkdirSync(join(here, 'legal'), { recursive: true });
for (const [name, title] of Object.entries(PAGES)) {
  const md = readFileSync(join(root, 'docs', 'legal', `${name}.md`), 'utf8').replace(/\]\(([a-z-]+)\.md\)/g, ']($1.html)');
  // every block decides its own direction (an English section reads left to right inside the Arabic page)
  const body = marked.parse(md).replace(/<(p|li|h[1-6]|td|th|blockquote)>/g, '<$1 dir="auto">');
  writeFileSync(join(here, 'legal', `${name}.html`), `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>لبيب · ${title}</title><link rel="icon" href="../assets/icon.png"><link rel="stylesheet" href="../assets/site.css">
<style>main{max-width:820px;margin-inline:auto}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ffffff22;padding:6px 10px}</style></head>
<body><div class="wrap"><header><a href="../"><img src="../assets/logo.png" alt="لبيب"></a><nav><a href="../">الرئيسية</a><a href="../en/" lang="en">English</a></nav></header>
<main>${body}</main></div></body></html>
`);
}
console.log('legal pages written to labib/site/legal/');
