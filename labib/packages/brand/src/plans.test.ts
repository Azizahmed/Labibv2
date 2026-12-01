import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MEMBER_MONTHLY_HALALAS, PLAN_CURRENCY, PLAN_MONTHLY_HALALAS, sarPrice } from './plans';

/** the backend's own table: read as text (the backend is a package of its own, not this one's dependency) */
const server = readFileSync(fileURLToPath(new URL('../../../server/src/plans.ts', import.meta.url)), 'utf8');

describe('the plans’ prices', () => {
  it('are the backend’s, plan by plan', () => {
    for (const [id, halalas] of Object.entries(PLAN_MONTHLY_HALALAS)) {
      const row = server.match(new RegExp(`\\b${id}: \\{ id: '${id}'.*?monthly: ([0-9_]+)`))?.[1];
      expect(Number(row?.replace(/_/g, '')), id).toBe(halalas);
    }
    expect(Number(server.match(/MEMBER_MONTHLY_HALALAS = ([0-9_]+)/)?.[1]?.replace(/_/g, ''))).toBe(MEMBER_MONTHLY_HALALAS);
    expect(server).toContain(`CURRENCY = '${PLAN_CURRENCY}'`);
  });
  it('are written as the backend writes them', () => {
    expect(sarPrice(8_900, 'month')).toEqual({ amount: 8_900, currency: 'SAR', display: 'SAR 89', interval: 'month', taxInclusive: true });
    expect(sarPrice(1_234, 'year').display).toBe('SAR 12.34');
  });
});
