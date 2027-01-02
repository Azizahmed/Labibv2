// Where the panel is, after `#` in its address (lib/adminPlace.ts): it comes back as it was written, and nothing a person
// typed is read from it or put in it.
import { readFileSync } from 'node:fs';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { CUSTOMER_SHOWS, GROUPS, readPlace, writePlace, type Place } from '../lib/adminPlace';

const src = (f: string) => readFileSync(new URL(`../../server/src/${f}`, import.meta.url), 'utf8');
// (by its address, so this site's own typecheck doesn't read the server's packages)
const { KINDS } = (await import(/* @vite-ignore */ new URL('../../server/src/ops/kinds.ts', import.meta.url).href)) as { KINDS: Record<string, unknown> };

test('a place comes back from its address as it was written', () => {
  const places: [Place, string][] = [
    [{ tab: 'overview' }, ''],
    [{ tab: 'servers' }, '#servers'],
    [{ tab: 'ticket', id: 'ops_Ab-1_x' }, '#ticket/ops_Ab-1_x'],
    [{ tab: 'customers', id: 'acc_1' }, '#customers/acc_1'],
    [{ tab: 'customers', show: 'late' }, '#customers?show=late'],
    // one customer of a list that was cut: the way back is to the same list
    [{ tab: 'customers', id: 'acc_1', show: 'paying' }, '#customers/acc_1?show=paying'],
    [{ tab: 'payments', id: 'ord_1' }, '#payments/ord_1'],
    [{ tab: 'payments', id: 'ord_1', settle: true }, '#payments/ord_1?do=settle'],
  ];
  for (const [place, address] of places) {
    assert.equal(writePlace(place), address);
    assert.deepEqual(readPlace(address), place);
  }
  assert.equal(writePlace({ tab: 'customers', show: 'all' }), '#customers');
});

test('a word the panel doesn’t know gives the first page', () => {
  for (const hash of ['', '#', '#main', '#nothing', '#nothing/acc_1', '#customers/acc_1/more', '#customers/%40', '#toString', '#overview']) {
    assert.deepEqual(readPlace(hash), { tab: 'overview' }, hash);
  }
  assert.deepEqual(readPlace('#customers?show=everyone&q=sara'), { tab: 'customers' });
  assert.deepEqual(readPlace('#teams?show=late'), { tab: 'teams' });
});

test('an email or a name never gets into the address, nor out of it', () => {
  assert.equal(writePlace({ tab: 'customers', id: 'sara@example.com' }), '#customers');
  assert.equal(writePlace({ tab: 'customers', id: 'سارة' }), '#customers');
  assert.deepEqual(readPlace('#customers/sara@example.com'), { tab: 'overview' });
});

test('every kind of record has its section, and the chips are the server’s own', () => {
  const sections: string[] = GROUPS.flatMap(([, tabs]): string[] => [...tabs]);
  for (const k of Object.keys(KINDS)) assert.ok(sections.includes(k), `${k} has no section`);
  const shows = /CUSTOMER_SHOWS = \[([^\]]+)\]/.exec(src('panel/service.ts'))![1]!;
  assert.deepEqual([...CUSTOMER_SHOWS], [...shows.matchAll(/'(\w+)'/g)].map((m) => m[1]));
});
