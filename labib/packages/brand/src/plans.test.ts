import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MEMBER_MONTHLY_HALALAS, PLAN_AGENTS_AT_ONCE, PLAN_CURRENCY, PLAN_MONTHLY_HALALAS, PLAN_PHOTOS, PLAN_VOICE_HOURS, sarPrice } from './plans';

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
  it('come with the backend’s agents at the same time: 2, 5, 11 and 25, a team’s as its personal twin’s', () => {
    for (const [id, agents] of Object.entries(PLAN_AGENTS_AT_ONCE)) {
      const row = server.match(new RegExp(`\\b${id}: \\{ id: '${id}'.*?agentsAtOnce: ([0-9]+)`))?.[1];
      expect(Number(row), id).toBe(agents);
    }
    expect(PLAN_AGENTS_AT_ONCE).toEqual({ starter: 2, pro: 5, max: 11, ultra: 25, team: 5, business: 11, scale: 25 });
  });
  it('come with the backend’s hours of voice a month: 2, 5, 10 and 20 by price, a team’s as its personal twin’s', () => {
    for (const [id, hours] of Object.entries(PLAN_VOICE_HOURS)) {
      const row = server.match(new RegExp(`\\b${id}: \\{ id: '${id}'.*?voiceHoursMonthly: ([0-9]+)`))?.[1];
      expect(Number(row), id).toBe(hours);
    }
    expect(PLAN_VOICE_HOURS).toEqual({ starter: 2, pro: 5, max: 10, ultra: 20, team: 5, business: 10, scale: 20 });
  });
  it('come with the backend’s photos a month: 100, 200, 400 and 1000 by price, a team’s as its personal twin’s', () => {
    for (const [id, photos] of Object.entries(PLAN_PHOTOS)) {
      const row = server.match(new RegExp(`\\b${id}: \\{ id: '${id}'.*?photosMonthly: ([0-9_]+)`))?.[1];
      expect(Number(row?.replace(/_/g, '')), id).toBe(photos);
    }
    expect(PLAN_PHOTOS).toEqual({ starter: 100, pro: 200, max: 400, ultra: 1000, team: 200, business: 400, scale: 1000 });
  });
  it('are written as the backend writes them', () => {
    expect(sarPrice(8_900, 'month')).toEqual({ amount: 8_900, currency: 'SAR', display: 'SAR 89', interval: 'month', taxInclusive: true });
    expect(sarPrice(1_234, 'year').display).toBe('SAR 12.34');
  });
});
