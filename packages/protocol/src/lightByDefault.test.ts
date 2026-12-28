// LABIB: the app opens in light (2026-12-28), once also for whoever is still on the old default, the system's
import { describe, expect, it } from 'vitest';
import { SettingsSchema, lightByDefault } from './entities';

const open = (saved: unknown) => SettingsSchema.parse(lightByDefault(saved));

describe('the colour scheme a person opens on', () => {
  it('is light for someone new, and for a saved `system` from before light was the default', () => {
    expect(open({}).theme).toBe('light');
    expect(open({ theme: 'system', onboarded: true })).toMatchObject({ theme: 'light', onboarded: true });
  });

  it('is what was picked: dark and light as they were, and the system’s once picked since', () => {
    expect(open({ theme: 'dark' }).theme).toBe('dark');
    expect(open({ theme: 'light' }).theme).toBe('light');
    const picked = { ...open({ theme: 'system' }), theme: 'system' };
    expect(open(JSON.parse(JSON.stringify(picked))).theme).toBe('system');
  });

  it('leaves what it can’t read to the schema', () => {
    for (const raw of [null, undefined, 'x', 3, []]) expect(lightByDefault(raw)).toBe(raw);
  });
});
