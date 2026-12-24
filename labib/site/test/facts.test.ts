// What the site claims about Labib, held to what Labib has: the counts it writes, and claims that were wrong before.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { STRINGS } from '../lib/strings';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const json = (path: string) => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
const count = (kind: string) => readdirSync(join(ROOT, 'labib/packages/catalogue/data', kind)).length;
const both = (key: keyof typeof STRINGS) => [STRINGS[key].en, STRINGS[key].ar];

test('over 1,500 apps: the app lists that many it can connect', () => {
  const services = 'apps/desktop/src/main/core/services';
  const gone = new Set(Object.keys(json(`${services}/composioUnavailable.json`).unavailable));
  const listed = (json(`${services}/composioDirectory.json`).toolkits as { slug: string }[]).filter((a) => !gone.has(a.slug));
  assert.ok(listed.length > 1_500, `only ${listed.length} apps are listed`);
  for (const s of both('features.apps.title')) assert.match(s, /1,500/);
});

test('the ready teams, agents and skills are as many as the site says', () => {
  for (const s of both('teams.sub')) assert.ok(s.includes(String(count('teams'))), `${count('teams')} teams: ${s}`);
  for (const s of both('teams.starters')) assert.ok(s.includes(String(count('starters'))), `${count('starters')} agents: ${s}`);
  assert.ok(count('skills') > 50);
});

test('nothing the site can’t stand behind', () => {
  const all = Object.entries(STRINGS).map(([key, v]) => `${key}: ${v.en} ${v.ar}`);
  // cloud computers run on global hosting, and an idle one sleeps; the installer is not a sealed virtual computer
  for (const s of all) assert.doesNotMatch(s, /24\/7|never sleeps|around the clock|على مدار الساعة|Saudi cloud|سحابي سعودي|virtual computer|جهاز افتراضي/i);
  // hosting in Saudi Arabia is said with "on request" and "a different price", never as what everyone gets
  for (const key of ['hosting.business', 'faq.hosting.a'] as const) {
    assert.match(STRINGS[key].en, /on request, at a different price/);
    assert.match(STRINGS[key].ar, /عند الطلب، وبسعر مختلف/);
  }
});

test('Arabic without tanween marks', () => {
  for (const [key, v] of Object.entries(STRINGS)) assert.doesNotMatch(v.ar, /[\u064B-\u064D]/, key);
});
