// Giving a free computer (lib/freePlan.ts): the server's rules, its refusals in both languages, and the end date.
import { readFileSync } from 'node:fs';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { FREE_REFUSALS, endOfDay, refusalText, serverBlocked, type ServerRoom } from '../lib/freePlan';

test('every refusal the server can give has words here, and no other', () => {
  const src = readFileSync(new URL('../../server/src/panel/service.ts', import.meta.url), 'utf8');
  const codes = [.../export type FreeRefusalCode = ([^;]+);/.exec(src)![1]!.matchAll(/'(\w+)'/g)].map((m) => m[1]!);
  assert.ok(codes.length > 10);
  assert.deepEqual(Object.keys(FREE_REFUSALS).sort(), codes.sort());
  for (const [k, v] of Object.entries(FREE_REFUSALS)) assert.match(v.ar, /[\u0600-\u06FF]/, k);
});

test('an unknown refusal keeps the server’s words', () => {
  assert.equal(refusalText('serverFull', 'x', 'en'), FREE_REFUSALS.serverFull.en);
  assert.equal(refusalText('toString', 'Something else', 'ar'), 'Something else');
});

const oci1: ServerRoom = { name: 'oci1', state: 'active', reachable: true, computers: 0, maxComputers: 10, memAvailableMb: 30_000, imagePresent: true, maxCpus: 4, maxMemoryMb: 8192, maxDiskGb: 20 };
test('a server is offered only for the plans it can take', () => {
  assert.equal(serverBlocked(oci1, 'starter'), null);
  assert.equal(serverBlocked(oci1, 'pro'), null);
  assert.equal(serverBlocked(oci1, 'max'), 'tooBig');
  assert.equal(serverBlocked({ ...oci1, computers: 10 }, 'starter'), 'serverFull');
  assert.equal(serverBlocked({ ...oci1, reachable: false, computers: null, maxComputers: null, imagePresent: null }, 'starter'), 'serverDown');
  assert.equal(serverBlocked({ ...oci1, state: 'draining' }, 'starter'), 'serverDraining');
  assert.equal(serverBlocked({ ...oci1, imagePresent: false }, 'starter'), 'serverNoImage');
  // a server that doesn't say its limits isn't refused for them
  assert.equal(serverBlocked({ ...oci1, maxCpus: null, maxMemoryMb: null, maxDiskGb: null }, 'ultra'), null);
});

test('an end date lasts to the end of that day in Riyadh', () => {
  assert.equal(new Date(endOfDay('2027-01-20')!).toISOString(), '2027-01-20T20:59:59.000Z');
  assert.equal(endOfDay(''), null);
  assert.equal(endOfDay('nonsense'), null);
});
