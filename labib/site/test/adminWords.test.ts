// The operators' panel (lib/adminWords.ts): the server's refusals and every action it writes down have words in both
// languages, and the words keep to how Labib writes.
import { readFileSync } from 'node:fs';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { ADMIN, AUDIT_ACTIONS, REFUSALS, actionText, adminErrorText, computerState, enrolCommand, planName, purposeText, standing } from '../lib/adminWords';
import { ApiClientError } from '../lib/api';

const src = (f: string) => readFileSync(new URL(`../../server/src/${f}`, import.meta.url), 'utf8');
/** every string in a tree of words, with where it is */
const all = (x: unknown, at = ''): [string, string][] => (typeof x === 'string' ? [[at, x]] : Object.entries(x as object).flatMap(([k, v]) => all(v, `${at}.${k}`)));

test('every refusal of the panel has words here, and no other', () => {
  const body = /const REFUSALS = \{([\s\S]*?)\n\} as const;/.exec(src('panel/service.ts'))![1]!;
  assert.deepEqual(Object.keys(REFUSALS).sort(), [...body.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]!).sort());
});
test('every action the server writes in the audit log has words', () => {
  const code = ['panel/api.ts', 'panel/moves.ts', 'panel/service.ts', 'ops/service.ts', 'ops/acts.ts', 'ops/api.ts'].map(src).join('\n');
  const said = new Set([...code.matchAll(/'((?:sign_in|sign_out|customer|server|operator|computer|models|record|notice|payment|team|staff)(?:\.[a-z_]+)?)'/g)].map((m) => m[1]!).filter((a) => a.includes('.') || a.startsWith('sign_')));
  for (const state of ['active', 'draining', 'removed']) said.add(`server.${state}`);
  assert.ok(said.size > 15, 'the actions were not found in the server');
  for (const a of said) assert.ok(Object.hasOwn(AUDIT_ACTIONS, a), `${a} has no words`);
  assert.equal(actionText('something.new', 'ar'), 'something.new');
});
test('states of plans, computers and payments are words, whichever the server says', () => {
  const tables = src('db/tables.ts');
  const list = (re: RegExp) => [...re.exec(tables)![1]!.matchAll(/'([\w-]+)'/g)].map((m) => m[1]!);
  for (const lang of ['ar', 'en'] as const) {
    for (const s of list(/export type ComputerState = ([^;]+);/)) assert.notEqual(computerState(s, lang).text, s, s);
    for (const s of list(/purpose: ('checkout'[^;]+);/)) assert.notEqual(purposeText(s, lang), s, s);
    for (const s of ['pending', 'past_due', 'on_hold', 'paused', 'cancelled', 'failed', 'expired']) assert.notEqual(standing({ plan: { plan: 'pro', status: s, monthlyHalalas: 1 } }, lang).text, s, s);
  }
  assert.equal(planName('starter', 'ar'), 'أساسي');
  assert.equal(planName('toString', 'en'), 'toString');
});
test('a suspended customer reads as suspended, whatever their plan', () => {
  const plan = { plan: 'pro', status: 'active', monthlyHalalas: 1 };
  assert.deepEqual(standing({ suspended: true, plan }, 'en'), { text: 'Suspended', tone: 'danger' });
  assert.equal(standing({ deleted: true, suspended: true, plan }, 'en').text, 'Deleted');
  assert.equal(standing({ plan: { ...plan, cancelling: true } }, 'en').text, 'Ends with its period');
  assert.equal(standing({ plan }, 'en').text, 'Active');
  assert.equal(standing({ plan: null }, 'en').text, 'No plan');
  // an older server says less of a team's plan
  assert.equal(standing({ plan: { plan: 'team', monthlyHalalas: 1 } }, 'en').text, 'Active');
});
test('the first column of the customers is the customer’s email', () => {
  assert.equal(ADMIN.en.customerEmail, 'Customer email');
  assert.equal(ADMIN.ar.customerEmail, 'بريد العميل');
});
test('what went wrong is said in the operator’s language, by the server’s code', () => {
  const e = (status: number, code: string, message = code) => new ApiClientError(status, code, message);
  // a server from before this says its code as its message
  assert.equal(adminErrorText(e(400, 'confirmMismatch'), 'en'), REFUSALS.confirmMismatch!.en);
  assert.equal(adminErrorText(e(403, 'notEnrolled', 'English'), 'ar', 'sign-in'), REFUSALS.notEnrolled!.ar);
  assert.match(adminErrorText(e(401, 'unauthorized'), 'en', 'sign-in'), /password/);
  assert.match(adminErrorText(e(401, 'unauthorized'), 'en'), /session ended/);
  assert.match(adminErrorText(e(429, 'rate_limited'), 'en'), /Too many/);
  assert.match(adminErrorText(new TypeError('Failed to fetch'), 'en'), /isn’t answering/);
  assert.equal(adminErrorText(e(400, 'bad_request', 'Server "host2" already exists.'), 'ar'), 'Server "host2" already exists.');
});
test('the command it tells an operator to run is the server’s own', () => {
  assert.equal(enrolCommand(' Owner@Example.com '), 'pnpm --filter @labib/server panel-enrol owner@example.com');
  assert.ok(src('panel/service.ts').includes('pnpm --filter @labib/server panel-enrol {email}'));
  assert.ok(JSON.parse(readFileSync(new URL('../../server/package.json', import.meta.url), 'utf8')).scripts['panel-enrol']);
});
test('the words: both languages say the same things, no tanween marks, no dashes, no exclamation marks', () => {
  assert.deepEqual(all(ADMIN.ar).map(([k]) => k).sort(), all(ADMIN.en).map(([k]) => k).sort());
  const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  const en = new Map(all(ADMIN.en));
  for (const [k, s] of all(ADMIN.ar)) assert.deepEqual(params(s), params(en.get(k)!), k);
  for (const [k, s] of [...all(ADMIN), ...all(REFUSALS), ...all(AUDIT_ACTIONS)]) {
    assert.doesNotMatch(s, /[\u064B-\u064D\u0660-\u0669—–!]|خطة|موبايل|حاسوب/, `${k}: ${s}`);
    if (/\.ar(\.|$)/.test(k) && k !== '.ar.hostToken') assert.match(s, /[\u0600-\u06FF]/, k);
  }
});
