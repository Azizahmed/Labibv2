/**
 * On a cloud computer the office tools answer only the agent its owner agreed to (`agreed`): none is made, named or
 * changed on its own, and nobody has them where there was no agreement (a team's computer).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOfficeHost, type OfficeHostApi } from '../src/host';
import { startOffice, type Office } from './harness';

let o: Office;
let host: OfficeHostApi;
let agreed: string | undefined;
beforeAll(async () => { o = await startOffice(); host = createOfficeHost(o.core as never, { agreed: () => agreed }); });
afterAll(async () => { await o.stop(); });

describe('the office tools by agreement', () => {
  it('make no agent of their own, and are nobody’s until one is agreed to', () => {
    const before = o.core.services.bots.list().length;
    const again = createOfficeHost(o.core as never, { agreed: () => undefined });
    again.follow(true);
    expect(o.core.services.bots.list()).toHaveLength(before);
    expect(again.isManager(o.managerId)).toBe(false);
    expect(again.isManager('')).toBe(false);
  });

  it('follow the agreement at once, and end with it', () => {
    const other = o.core.services.bots.create({ name: 'Sara', providerId: o.core.services.settings.get().defaultProviderId, computerUse: false });
    agreed = other.id;
    expect(host.isManager(other.id)).toBe(true);
    expect(host.isManager(o.managerId)).toBe(false);
    agreed = undefined;
    expect(host.isManager(other.id)).toBe(false);
  });
});
