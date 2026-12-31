// The panel's records (lib/opsWords.ts): every kind, field, status and choice the server has is named in both languages,
// and the words keep to how Labib writes.
import { readFileSync } from 'node:fs';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { bodyOf, dayInput, dayMs, formOf, type KindDef, type RecordLine } from '../lib/ops';
import { AMOUNT_WORDS, DUE_WORDS, FIELD_WORDS, KIND_WORDS, OPS, OPTION_WORDS, READY_WORDS, STATUS_WORDS, TITLE_WORDS } from '../lib/opsWords';

// (by its address, so this site's own typecheck doesn't read the server's packages)
const { KINDS } = (await import(/* @vite-ignore */ new URL('../../server/src/ops/kinds.ts', import.meta.url).href)) as { KINDS: Record<string, KindDef> };
const all = (x: unknown, at = ''): [string, string][] => (typeof x === 'string' ? [[at, x]] : Object.entries(x as object).flatMap(([k, v]) => all(v, `${at}.${k}`)));
const has = (m: object, ...keys: string[]) => assert.ok(keys.some((k) => Object.hasOwn(m, k)), `no words for ${keys[0]}`);

test('every kind, status, field and choice of the server has words', () => {
  assert.deepEqual(Object.keys(KIND_WORDS).sort(), Object.keys(KINDS).sort());
  for (const [kind, def] of Object.entries(KINDS)) {
    for (const s of def.statuses) has(STATUS_WORDS, `${kind}.${s}`, s);
    for (const [f, d] of Object.entries(def.fields)) { has(FIELD_WORDS, `${kind}.${f}`, f); for (const o of d.options ?? []) has(OPTION_WORDS, `${f}.${o}`); }
    if (def.due) has(DUE_WORDS, kind);
  }
  const ready = /export type ReadyKey = ([^;]+);/.exec(readFileSync(new URL('../../server/src/ops/reports.ts', import.meta.url), 'utf8'))![1]!;
  assert.deepEqual(Object.keys(READY_WORDS).sort(), [...ready.matchAll(/'(\w+)'/g)].map((m) => m[1]!).sort());
});
test('both languages say the same things, with no tanween marks, dashes or exclamation marks', () => {
  assert.deepEqual(all(OPS.ar).map(([k]) => k).sort(), all(OPS.en).map(([k]) => k).sort());
  const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), en = new Map(all(OPS.en));
  for (const [k, s] of all(OPS.ar)) assert.deepEqual(params(s), params(en.get(k)!), k);
  for (const [k, s] of all([OPS, KIND_WORDS, STATUS_WORDS, FIELD_WORDS, OPTION_WORDS, READY_WORDS, TITLE_WORDS, AMOUNT_WORDS, DUE_WORDS])) {
    assert.doesNotMatch(s, /[\u064B-\u064D\u0660-\u0669—–!]|خطة|موبايل|حاسوب/, `${k}: ${s}`);
    if (/\.ar(\.|$)/.test(k)) assert.match(s, /[\u0600-\u06FF]|^\{from\}/, k);
  }
});
test('a form sends back what it was given, and only the day that was changed', () => {
  const def = KINDS.breach!, due = Date.parse('2027-01-03T09:30:00Z');
  const r = { title: 'A leak', status: 'open', assignee: null, dueAt: due, amount: null, data: { what: 'A list got out', people: 3 } } as unknown as RecordLine;
  const s = formOf(def, r);
  assert.equal(s.due, '2027-01-03');
  const same = bodyOf(def, s, r);
  assert.ok(!('dueAt' in same), 'the hour the server set was lost');
  assert.deepEqual(same.data, { people: 3, what: 'A list got out', toldAuthority: false, toldPeople: false, about: null });
  // a day typed is due until its last minute in Riyadh
  assert.equal(bodyOf(def, { ...s, due: '2027-01-04' }, r).dueAt, Date.parse('2027-01-04T20:59:00Z'));
  assert.equal(bodyOf(def, { ...s, due: '' }, r).dueAt, null);
  assert.equal(dayInput(dayMs('2027-01-04')), '2027-01-04');
  assert.equal(dayInput(dayMs('2027-01-04T14:05'), true), '2027-01-04T14:05');
  // money in its smallest unit, tags apart, and a required choice picked already
  const cost = KINDS.cost!, c = formOf(cost);
  assert.equal(c['f.currency'], 'SAR');
  assert.equal(bodyOf(cost, { ...c, title: 'Server', amount: '79.99' }).amount, 7999);
  const file = KINDS.profile!;
  assert.deepEqual((bodyOf(file, { ...formOf(file), 'f.tags': 'مهم، شركة, new' }).data as { tags: string[] }).tags, ['مهم', 'شركة', 'new']);
});
