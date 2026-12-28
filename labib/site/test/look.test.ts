// Light is what everyone gets; dark is the reader's own choice, from the first press, and remembered (lib/look.ts). The brand's
// colours are the logo's charcoal and white (@labib/brand); the green and cream of the logo before it are gone.
import { afterEach, test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOOK_KEY, LOOK_SCRIPT, turnLook } from '../lib/look';
import { viewport } from '../lib/meta';
import { PAGE_COLOR, siteVars } from '../lib/palette';

/** a page as it opens in a browser that remembers `saved`, on a device set to dark */
function open(saved?: string) {
  const kept = new Map(saved ? [[LOOK_KEY, saved]] : []);
  const root = { dataset: {} as Record<string, string> };
  const bars: { name?: string; content?: string }[] = [];
  vi.stubGlobal('window', {});
  vi.stubGlobal('document', { documentElement: root, head: { prepend: (m: object) => bars.unshift(m) }, createElement: () => ({}) });
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  new Function(LOOK_SCRIPT)();
  return { theme: () => root.dataset.theme, bar: () => bars[0]?.content ?? viewport.themeColor, kept: () => kept.get(LOOK_KEY), bars };
}
afterEach(() => vi.unstubAllGlobals());

test('a first visit is light, whatever the device is set to, and the first press turns it dark', () => {
  const page = open();
  assert.equal(page.theme(), undefined);
  assert.equal(page.bar(), PAGE_COLOR.light);
  turnLook();
  assert.deepEqual([page.theme(), page.bar(), page.kept()], ['dark', PAGE_COLOR.dark, 'dark']);
  turnLook();
  assert.deepEqual([page.theme(), page.bar(), page.kept()], [undefined, PAGE_COLOR.light, 'light']);
  assert.equal(page.bars.length, 1);
});

test('a chosen dark is there before the page draws', () => {
  const page = open('dark');
  assert.deepEqual([page.theme(), page.bar()], ['dark', PAGE_COLOR.dark]);
  assert.equal(open('light').theme(), undefined);
});

const site = join(import.meta.dirname, '..');
const files = (dir: string): string[] => readdirSync(join(site, dir), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(`${dir}/${f.name}`) : /\.(css|tsx?|mjs)$/.test(f.name) ? [`${dir}/${f.name}`] : []));

test('nothing on the site asks the device for dark, or keeps the old logo’s colours', () => {
  for (const f of ['app', 'components', 'lib', 'scripts'].flatMap(files)) {
    const s = readFileSync(join(site, f), 'utf8');
    assert.doesNotMatch(s, /prefers-color-scheme:\s*dark/, f);
    assert.doesNotMatch(s, /#(6b8f73|f4ecda|627060|1f4a34|8fc7a4|10331f|1f6b45|1c6340|12442b|a6c8a5|86cfa4|8fd6ac|74bd83)\b/i, f);
  }
  // the charcoal, the buttons and the states are the kit's: the site doesn't set its own over them
  for (const look of Object.values(siteVars)) assert.doesNotMatch(look, /--(moss|deep|soft|ok|mark-\w+):/);
});
