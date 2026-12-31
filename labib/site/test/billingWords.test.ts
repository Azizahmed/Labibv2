/** The plan refusals the account page says in Arabic: every one the backend has, with the apps' words. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { COMPUTER_AR, REFUSALS_AR, refusalText, SUPPORT_AR } from '../lib/billingWords';
import { SERVER_WORDS_AR, SERVER_WORDS_EN } from '../../packages/ui/src/serverWords/strings';

const read = (f: string): string => readFileSync(new URL(`../../server/src/services/${f}`, import.meta.url), 'utf8');

it('has each line of the backend’s, and says it as the apps do', () => {
  const billing = read('billing.ts');
  const lines = ['BILLING_WORDS = {', 'CHANGE_WORDS = {'].flatMap((name) => {
    const from = billing.indexOf(name);
    expect(from, name).toBeGreaterThan(0);
    return [...billing.slice(from, billing.indexOf('};', from)).matchAll(/^ {2}\w+: '([^']+)'/gm)].map((m) => m[1]!);
  });
  lines.push(/LEAVING_WORDS = '([^']+)'/.exec(read('leaving.ts'))![1]!);
  expect(Object.keys(REFUSALS_AR).sort()).toEqual([...lines].sort());
  for (const line of lines) {
    const key = Object.keys(SERVER_WORDS_EN).find((k) => SERVER_WORDS_EN[k] === line);
    expect(REFUSALS_AR[line], line).toBe(SERVER_WORDS_AR[key!]);
  }
});

it('says the computer’s own refusals as the apps do', () => {
  for (const [en, ar] of Object.entries(COMPUTER_AR)) {
    const key = Object.keys(SERVER_WORDS_EN).find((k) => SERVER_WORDS_EN[k] === en);
    expect(ar, en).toBe(SERVER_WORDS_AR[key!]);
  }
  expect(refusalText('Your cloud computer is already on the newest version (14). If it isn’t working, try Recover.', 'ar')).toBe('الكمبيوتر السحابي على أحدث إصدار (14). إذا كان لا يعمل فجرّب الاستعادة.');
});

it('knows the lines about support, the email and codes as the backend writes them', () => {
  const said = ['services/deletion.ts', 'ops/api.ts', 'ops/service.ts', 'ops/codes.ts', 'errors.ts'].map((f) => readFileSync(new URL(`../../server/src/${f}`, import.meta.url), 'utf8')).join('\n');
  for (const [en, ar] of Object.entries(SUPPORT_AR)) { expect(said, en).toContain(en); expect(ar).not.toMatch(/[\u064B-\u064D!]/); }
});

it('leaves English, and a line it doesn’t know, as they came', () => {
  const line = 'You’re on that plan already.';
  expect(refusalText(new Error(line), 'en')).toBe(line);
  expect(refusalText(new Error(line), 'ar')).toBe('هذه باقتك الحالية.');
  expect(refusalText(new Error('Something else'), 'ar')).toBe('Something else');
  expect(refusalText('x', 'ar')).toBe('x');
});
