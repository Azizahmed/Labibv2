/** The plan refusals the account page says in Arabic: every one the backend has, with the apps' words. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { REFUSALS_AR, refusalText } from '../lib/billingWords';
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

it('leaves English, and a line it doesn’t know, as they came', () => {
  const line = 'You’re on that plan already.';
  expect(refusalText(new Error(line), 'en')).toBe(line);
  expect(refusalText(new Error(line), 'ar')).toBe('هذه باقتك الحالية.');
  expect(refusalText(new Error('Something else'), 'ar')).toBe('Something else');
  expect(refusalText('x', 'ar')).toBe('x');
});
