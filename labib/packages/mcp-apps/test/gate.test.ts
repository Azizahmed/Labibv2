import { describe, expect, it } from 'vitest';
import { PermissionGate } from '../src/gate';
import { RPC_DENIED } from '../src/session';

function gate(o: { allowed?: boolean; answer?: boolean; grantFails?: boolean } = {}) {
  const log: string[] = [];
  let answer: (yes: boolean) => void = () => undefined;
  const g = new PermissionGate({
    check: async () => { log.push('check'); return !!o.allowed; },
    grant: async () => { log.push('grant'); if (o.grantFails) throw new Error('disk full'); },
    ask: () => { log.push('ask'); return o.answer === undefined ? new Promise<boolean>((r) => { answer = r; }) : Promise.resolve(o.answer); },
  });
  return { g, log, answer: (yes: boolean) => answer(yes) };
}

describe('the permission gate', () => {
  it('lets an app the person already allowed in this chat act without asking', async () => {
    const t = gate({ allowed: true });
    await t.g.ensure();
    await t.g.ensure();
    expect(t.log).toEqual(['check']);
    expect(t.g.allowed).toBe(true);
  });

  it('asks once, however many requests wait, and records the yes', async () => {
    const t = gate();
    const waiting = [t.g.ensure(), t.g.ensure(), t.g.ensure()];
    await Promise.resolve();
    await Promise.resolve();
    t.answer(true);
    await Promise.all(waiting);
    await t.g.ensure();
    expect(t.log).toEqual(['check', 'ask', 'grant']);
  });

  it('refuses with a JSON-RPC error when the person says no, and doesn’t ask again while the frame is open', async () => {
    const t = gate({ answer: false });
    await expect(t.g.ensure()).rejects.toMatchObject({ code: RPC_DENIED });
    await expect(t.g.ensure()).rejects.toMatchObject({ code: RPC_DENIED });
    expect(t.log).toEqual(['check', 'ask']);
  });

  it('refuses when the yes can’t be recorded, and asks again after the core refused', async () => {
    const t = gate({ answer: true, grantFails: true });
    await expect(t.g.ensure()).rejects.toMatchObject({ code: RPC_DENIED, message: expect.stringContaining('disk full') });
    const u = gate({ allowed: true });
    await u.g.ensure();
    u.g.reset();
    await u.g.ensure();
    expect(u.log).toEqual(['check', 'check']);
  });
});
