// The site's font is Thmanyah (the owner's decision and its licence: components/Root.tsx). Every font file the pages ask for is
// one scripts/brand-assets.mjs copies, and no other font is named. `pnpm check` says the same of the built site.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const site = join(__dirname, '..');
const read = (p: string) => readFileSync(join(site, p), 'utf8');

test('the fonts are said in one place, and each copied file is in the brand package', () => {
  for (const f of ['app/site.css', 'app/pages.css', 'app/account.css']) assert.doesNotMatch(read(f), /@font-face/, f);
  const copied = [...read('scripts/brand-assets.mjs').matchAll(/'(serif(?:display|text)-\w+)'/g)].map((m) => `thmanyah${m[1]}.woff2`);
  assert.equal(copied.length, 6);
  for (const f of copied) assert.ok(existsSync(join(site, '../packages/brand/assets/fonts', f)), f);
});

test('no page loads the fonts of the earlier design', () => {
  for (const f of ['components/Root.tsx', 'scripts/brand-assets.mjs', 'scripts/social-pictures.mjs']) assert.doesNotMatch(read(f), /Alexandria|IBMPlex|WEB_FONT/, f);
});
