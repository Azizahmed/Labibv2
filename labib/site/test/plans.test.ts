// The pricing page's numbers are the server's (labib/server/src/plans.ts): this fails when either side changes alone.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MEMBER_MONTHLY_SAR, PERSONAL, VAT_PERCENT, WORK, YEARLY_MONTHS } from '../lib/plans';

const src = readFileSync(join(import.meta.dirname, '..', '..', 'server', 'src', 'plans.ts'), 'utf8');
const halalas = (s: string) => Number(s.replace(/_/g, '')) / 100;

function serverPlan(id: string) {
  const m = new RegExp(`\\b${id}: \\{[^}]*shape: \\{ cpu: (\\d+), memory: (\\d+), disk: (\\d+) \\}, monthly: ([\\d_]+)[^}]*?(?:maxMembers: (\\d+))?\\s*\\}`).exec(src);
  assert.ok(m, `plans.ts has no plan ${id}`);
  return { shape: { cpu: +m[1]!, memory: +m[2]!, disk: +m[3]! }, monthly: halalas(m[4]!), maxMembers: m[5] ? +m[5] : undefined };
}

test('personal plans match the server', () => {
  for (const p of PERSONAL) {
    const s = serverPlan(p.id);
    assert.equal(p.monthly, s.monthly, `${p.id} price`);
    assert.deepEqual(p.shape, s.shape, `${p.id} shape`);
  }
});

test('team plans match the server', () => {
  for (const p of WORK) {
    const s = serverPlan(p.id);
    assert.equal(p.monthly, s.monthly, `${p.id} price`);
    assert.deepEqual(p.shape, s.shape, `${p.id} shape`);
    assert.equal(p.maxMembers, s.maxMembers, `${p.id} members`);
  }
});

test('member seat, VAT and the yearly price match the server', () => {
  assert.equal(MEMBER_MONTHLY_SAR, halalas(/MEMBER_MONTHLY_HALALAS = ([\d_]+)/.exec(src)![1]!));
  assert.equal(VAT_PERCENT / 100, Number(/VAT_RATE = ([\d.]+)/.exec(src)![1]));
  assert.match(src, new RegExp(`interval === 'yearly' \\? ${YEARLY_MONTHS} : 1`));
});
