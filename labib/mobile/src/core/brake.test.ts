import { describe, expect, test } from 'vitest';
import { brakeRow } from './brake';

const at = { connected: true, role: 'full', team: false, why: null } as const;
describe('stop all agents on the phone', () => {
  test('offers the stop, and the start once they are stopped', () => {
    expect(brakeRow(at)).toBe('stop');
    expect(brakeRow({ ...at, why: 'limit' })).toBe('stop');
    expect(brakeRow({ ...at, why: 'paused' })).toBe('start');
  });
  test('is not there for a view-only phone, a team’s computer, an older computer or one that is away', () => {
    for (const o of [{ role: 'limited' }, { team: true }, { why: undefined }, { connected: false }]) expect(brakeRow({ ...at, ...o })).toBe('hidden');
  });
});
