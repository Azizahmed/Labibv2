// The site's fonts: Thmanyah may not be served from a website without a written licence, so nothing here names it, and
// every font file the pages ask for is one scripts/brand-assets.mjs copies. `pnpm check` says the same of the built site.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const site = join(__dirname, '..');
const read = (p: string) => readFileSync(join(site, p), 'utf8');
const sources = ['app', 'components', 'lib'].flatMap((d) => readdirSync(join(site, d), { recursive: true, encoding: 'utf8' }).map((f) => join(d, f))).filter((f) => /\.(tsx?|css)$/.test(f));

test('no page names Thmanyah, and none of its files is copied', () => {
  assert.ok(sources.length > 20);
  for (const f of sources) assert.doesNotMatch(read(f), /thmanyah|عائلة ثمانية/i, f);
  assert.doesNotMatch(read('scripts/brand-assets.mjs'), /thmanyah[\w-]*\.woff2/i);
});

test('every font file the pages ask for is copied, with its licence', () => {
  const copied = read('scripts/brand-assets.mjs') + readFileSync(join(site, '../packages/brand/src/webLook.ts'), 'utf8');
  const asked = [...read('app/site.css').matchAll(/url\('\/brand\/([^']+)'\)/g)].map((m) => m[1]!);
  assert.equal(asked.length, 4);
  for (const f of [...asked, 'IBMPlexSansArabic-OFL.txt']) assert.ok(copied.includes(`'${f}'`), f);
});
