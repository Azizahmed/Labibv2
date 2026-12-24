// Moving computers from the console (lib/moves.ts): the server's steps and refusals all have words, in both languages.
import { readFileSync } from 'node:fs';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { MOVE_ERRORS, MOVE_STEPS, isLive, minutesAway, moveErrorText, otherProcessor, type MoveHost } from '../lib/moves';

const src = (f: string) => readFileSync(new URL(`../../server/src/${f}`, import.meta.url), 'utf8');
const names = (type: string, text: string) => [...new RegExp(`export type ${type} =([^;]+);`).exec(text)![1]!.matchAll(/'(\w+)'/g)].map((m) => m[1]!);

test('every step and every refusal of the server has words here, and no other', () => {
  assert.deepEqual(Object.keys(MOVE_STEPS).sort(), names('MoveStep', src('db/tables.ts')).sort());
  assert.deepEqual(Object.keys(MOVE_ERRORS).sort(), [...names('MoveErrorCode', src('services/moves.ts')), 'readOnly', 'confirmMismatch'].sort());
});
test('the Arabic is Arabic, without tanween', () => {
  const page = readFileSync(new URL('../components/MoveComputers.tsx', import.meta.url), 'utf8');
  for (const s of [...Object.values(MOVE_STEPS).map((x) => x.ar), ...Object.values(MOVE_ERRORS).map((x) => x.ar), page]) {
    assert.match(s, /[\u0600-\u06FF]/);
    assert.doesNotMatch(s, /[\u064B-\u064D]/, s.slice(0, 80));
  }
});
test('a refusal is said by its code in Arabic, and in the server’s own words in English', () => {
  assert.equal(moveErrorText('full', 'oci1 is full (10 of 10).', 'ar'), MOVE_ERRORS.full!.ar);
  assert.equal(moveErrorText('full', 'oci1 is full (10 of 10).', 'en'), 'oci1 is full (10 of 10).');
  assert.equal(moveErrorText('toString', 'Something else', 'ar'), 'Something else');
});
test('how long its person was without it, and what is still under way', () => {
  assert.equal(minutesAway({ closedAt: null, backAt: null }, 1), null);
  assert.equal(minutesAway({ closedAt: 1, backAt: 1 + 7 * 60_000 }, 99), 7);
  assert.equal(minutesAway({ closedAt: 0 + 1, backAt: null }, 1 + 3 * 60_000), 3);
  assert.equal(isLive({ step: 'copying' }), true);
  assert.equal(isLive({ step: 'undone' }), false);
});
test('two kinds of processor are told apart only when both are known', () => {
  const h = (name: string, arch: string | null) => ({ name, arch }) as MoveHost;
  assert.equal(otherProcessor([h('a', 'arm64'), h('b', 'amd64')], 'a', 'b'), true);
  assert.equal(otherProcessor([h('a', 'arm64'), h('b', 'arm64')], 'a', 'b'), false);
  assert.equal(otherProcessor([h('a', null), h('b', 'arm64')], 'a', 'b'), false);
});
