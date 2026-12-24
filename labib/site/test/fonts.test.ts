// The site's fonts: Thmanyah may not be served from a website without a written licence, so nothing here names it, and
// every font file the pages ask for is one scripts/brand-assets.mjs copies. `pnpm check` says the same of the built site.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { WEB_FONT } from '@labib/brand';

const site = join(__dirname, '..');
const read = (p: string) => readFileSync(join(site, p), 'utf8');
const sources = ['app', 'components', 'lib'].flatMap((d) => readdirSync(join(site, d), { recursive: true, encoding: 'utf8' }).map((f) => join(d, f))).filter((f) => /\.(tsx?|css)$/.test(f));

test('no page names Thmanyah, and none of its files is copied', () => {
  assert.ok(sources.length > 20);
  for (const f of sources) assert.doesNotMatch(read(f), /thmanyah|عائلة ثمانية/i, f);
  assert.doesNotMatch(read('scripts/brand-assets.mjs'), /thmanyah[\w-]*\.woff2/i);
});

test('every font file the pages ask for is copied, with its licence', () => {
  // one home for the font: @labib/brand's webLook.ts names its files, and the copy script reads them from there
  const script = read('scripts/brand-assets.mjs');
  assert.match(script, /webLook\.ts/);
  const copied = script + readFileSync(join(site, '../packages/brand/src/webLook.ts'), 'utf8');
  const asked = WEB_FONT.files.map((f) => f.file);
  assert.equal(asked.length, 2);
  for (const f of ['app/site.css', 'app/pages.css']) assert.doesNotMatch(read(f), /@font-face/, f);
  for (const f of [...asked, 'IBMPlexSansArabic-OFL.txt']) assert.ok(copied.includes(`'${f}'`), f);
});
