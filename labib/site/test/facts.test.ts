// What the site claims about Labib, held to what Labib has: the numbers it writes, the app's own words, and claims that
// were wrong before. `pnpm check` says the same of the built pages.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { counts, readFaces, readTeams } from '../lib/catalogue';
import { FACTS } from '../lib/facts';
import { YEARLY_MONTHS } from '../lib/plans';
import { STRINGS, t, type Key } from '../lib/strings';
import { WHOLE_LABIB_IN_CLOUD } from '../lib/switches';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const json = (path: string) => JSON.parse(read(path));
const count = (kind: string) => readdirSync(join(ROOT, 'labib/packages/catalogue/data', kind)).filter((f) => f.endsWith('.md')).length;
const both = (key: Key) => [STRINGS[key].en, STRINGS[key].ar];
const all = Object.entries(STRINGS).map(([key, v]) => `${key}: ${v.en} ${v.ar}`);
const number = (path: string, re: RegExp) => Number(re.exec(read(path))![1]);

test('over 1,500 apps: the app lists that many it can connect', () => {
  const services = 'apps/desktop/src/main/core/services';
  const gone = new Set(Object.keys(json(`${services}/composioUnavailable.json`).unavailable));
  const listed = (json(`${services}/composioDirectory.json`).toolkits as { slug: string }[]).filter((a) => !gone.has(a.slug));
  assert.ok(listed.length > 1_500, `only ${listed.length} apps are listed`);
  for (const s of both('faq.apps.a')) assert.match(s, /1,500/);
});

test('the ready teams, agents and skills are counted from the catalogue, and no string writes a number of its own', () => {
  assert.deepEqual(counts(), { teams: count('teams'), starters: count('starters'), skills: count('skills') });
  assert.equal(readTeams().length, count('teams'));
  // the Arabic line counts its nouns as 11 to 99 do (فريقا، وكيلا): outside that it needs new words
  for (const n of Object.values(counts())) assert.ok(n % 100 >= 11, `${n}: read work.counts again`);
  for (const s of both('work.counts')) assert.doesNotMatch(s, /\d/);
  const agents = readTeams().reduce((n, x) => n + x.agents.length, 0);
  assert.equal(readFaces().size, agents + count('starters'), 'two agents share a picture name');
});

test('the teams the pages show have the agents their words speak of', () => {
  const names = (id: string) => readTeams().find((x) => x.id === id)!.agents.map((a) => a.name.en);
  // the first screen: who leads, finds, writes, quotes and follows up (components/Demo.tsx `roles`)
  assert.equal(names('sales-floor').length, 5);
  assert.equal(readTeams().find((x) => x.id === 'sales-floor')!.agents[3]!.role.en, 'Proposal builder');
  // one line for each of the Founding team's eight, in the catalogue's order
  assert.deepEqual(names('founding-team'), ['Raed', 'Hamad', 'Waleed', 'Alanoud', 'Thamer', 'Deema', 'Lina', 'Mishal']);
});

test('numbers set elsewhere: the countdown, free voice, how long data is kept, the refund', () => {
  const outward = 'labib/packages/outward/src/index.ts', config = 'labib/server/src/config.ts';
  assert.deepEqual(FACTS.undo, { usual: number(outward, /UNDO_SECONDS_DEFAULT = (\d+)/), min: number(outward, /UNDO_SECONDS_MIN = (\d+)/), max: number(outward, /UNDO_SECONDS_MAX = (\d+)/) });
  assert.equal(FACTS.freeVoiceMinutes * 60, number(config, /VOICE_FREE_SECONDS: int\((\d+)\)/));
  assert.equal(FACTS.freePhotos, number(config, /PHOTO_FREE_COUNT: int\(([\d_]+)\)/));
  assert.equal(FACTS.photoPack.photos, number(config, /PHOTO_PACK_COUNT: int\(([\d_]+)\)/));
  assert.equal(FACTS.photoPack.sar * 100, Number(/PHOTO_PACK_HALALAS: int\(([\d_]+)\)/.exec(read(config))![1]!.replace(/_/g, '')));
  assert.equal(FACTS.keepDays, number(config, /KEEP_DAYS_AFTER_END: int\((\d+)\)/));
  const refunds = read('docs/legal/refunds.md');
  assert.ok(refunds.includes(`within ${FACTS.refundDays} days`) && refunds.includes(`خلال ${FACTS.refundDays} يوما`));
  // two months free is what paying for ten means
  assert.equal(YEARLY_MONTHS, 10);
  assert.match(t('en', 'pricing.yearly.gift'), /^2 months/);
});

test('the four permission choices are the app’s, word for word', () => {
  const app = [...read('labib/packages/ui/src/appWords/strings.ts').matchAll(/'labib\.app\.mode\.(desc\.)?(\w+)': '([^']+)'/g)];
  for (const mode of ['default', 'acceptEdits', 'auto', 'bypassPermissions'] as const) {
    const words = (desc: boolean) => app.filter((m) => !!m[1] === desc && m[2] === mode).map((m) => m[3]);
    assert.deepEqual(both(`mode.${mode}`), words(false));
    assert.deepEqual(both(`mode.${mode}.desc`), words(true));
  }
});

test('nothing the site can’t stand behind', () => {
  // cloud computers run on global hosting, and an idle one sleeps; the installer is not a sealed virtual computer
  for (const s of all) assert.doesNotMatch(s, /24\/7|never sleeps|around the clock|على مدار الساعة|Saudi cloud|سحابي سعودي|virtual computer|جهاز افتراضي/i);
  // hosting in Saudi Arabia is said with "on request" and "a different price", never as what everyone gets
  for (const key of ['hosting.business', 'faq.hosting.a'] as const) {
    assert.match(STRINGS[key].en, /on request, at a different price/);
    assert.match(STRINGS[key].ar, /عند الطلب، وبسعر مختلف/);
  }
  // no store has Labib's apps, and signing in is by an email code alone
  for (const s of all) assert.doesNotMatch(s, /App Store|Google Play|Web Store|TestFlight|apps\.apple|play\.google|chromewebstore|(with|through|using) Google\b|(عبر|بحساب) Google\b/i);
  for (const s of all) assert.doesNotMatch(s, /Most popular|الأكثر (طلبا|شيوعا|اختيارا)|\b(first|best|most secure) in\b|الأول في|الأفضل في/i);
});

test('the whole Labib in the cloud is off, and its words stand apart', () => {
  assert.equal(WHOLE_LABIB_IN_CLOUD, false, 'turn it on after step 10 of docs/LAUNCH-LIST.md, then change this test');
  for (const [key, v] of Object.entries(STRINGS)) {
    if (/^(whole\.|row\.whole)/.test(key)) continue;
    assert.doesNotMatch(`${v.en} ${v.ar}`, /whole Labib|لبيب كله|once a day|مرة كل يوم/i, key);
  }
});

test('the words: no tanween marks, no dashes, no exclamation marks, and a plan is باقة', () => {
  for (const [key, v] of Object.entries(STRINGS)) {
    assert.doesNotMatch(v.ar, /[\u064B-\u064D]/, key);
    assert.doesNotMatch(`${v.en} ${v.ar}`, /[—–!]/, key);
    assert.doesNotMatch(v.ar, /خطة|خطط|الخطة/, key);
  }
});
