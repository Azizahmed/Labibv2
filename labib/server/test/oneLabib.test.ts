/** Who has one synced Labib (services/oneLabib.ts, docs/SYNC-PLAN.md Phase 6): said to the person's computers and to their cloud computer alike, and never taken back once it has begun. */
import { describe, expect, it } from 'vitest';
import { CloudAccountSchema, CloudHeartbeatResponseSchema } from '@appubot/protocol';
import { backendTokenFor } from '../src/context';
import { parseSyncAccounts } from '../src/services/oneLabib';
import { harness, subscribe, type Harness } from './helpers';

async function world(h: Harness, email = 'you@example.com') {
  const { token } = await subscribe(h, email);
  const account = (await h.ctx.repo.accounts.find({ email }))[0]!;
  const row = (await h.ctx.repo.computers.find({ ownerId: account.id }))[0]!;
  const bk = backendTokenFor(h.ctx, row.id);
  return {
    row, bk,
    /** what the computer reads with the account, and what the cloud computer is answered */
    said: async () => {
      const a = CloudAccountSchema.parse((await h.call('GET', '/v1/account', { token })).json);
      const b = await h.call('POST', '/v1/computer/heartbeat', { token: bk, body: { busy: false, clients: 0, takeover: false, noticeSeq: 0 } });
      return [a.sync, CloudHeartbeatResponseSchema.parse(b.json).sync];
    },
  };
}
const day = (ms: number) => new Date(ms + 3 * 3_600_000).toISOString().slice(0, 10); // in Riyadh

describe('who has one synced Labib', () => {
  it('nobody, unless it is said', async () => {
    const w = await world(await harness());
    expect(await w.said()).toEqual([undefined, undefined]);
  });

  it('everyone, the accounts made from a day on, or the ones listed', async () => {
    const now = Date.now();
    for (const [set, on] of [
      ['all', true], [`since:${day(now)}`, true], [`since:${day(now + 48 * 3_600_000)}`, undefined],
      ['Someone@Else.com, YOU@example.com', true], ['someone@else.com', undefined], [`since:${day(now + 48 * 3_600_000)},you@example.com`, true],
    ] as const) expect([set, await (await world(await harness({ SYNC_ACCOUNTS: set }))).said()]).toEqual([set, [on, on]]);
  });

  it('keeps it once its cloud computer has begun, whatever is said later; another account’s doesn’t count', async () => {
    const h = await harness();
    const w = await world(h);
    const other = await world(h, 'other@example.com');
    expect((await h.call('POST', '/v1/computer/runner', { token: w.bk, body: { coveredTo: h.now() } })).status).toBe(200);
    expect(await w.said()).toEqual([true, true]);
    expect(await other.said()).toEqual([undefined, undefined]);
  });

  it('never a team’s computer', async () => {
    const h = await harness({ SYNC_ACCOUNTS: 'all' });
    const w = await world(h);
    await h.ctx.repo.computers.update(w.row.id, { ownerKind: 'team' });
    expect((await w.said())[1]).toBeUndefined();
  });

  it('refuses to start on a setting it can’t read', async () => {
    expect(parseSyncAccounts('')).toEqual({ all: false, since: null, emails: [] });
    expect(parseSyncAccounts(' since:2027-01-31 ').since).toBe(Date.parse('2027-01-30T21:00:00Z'));
    for (const bad of ['everyone', 'since:soon', 'since:2027-13-40', 'since:2027-01-01,since:2027-02-01', 'a@b']) expect(() => parseSyncAccounts(bad), bad).toThrow(/SYNC_ACCOUNTS/);
    await expect(harness({ SYNC_ACCOUNTS: 'on' })).rejects.toThrow(/SYNC_ACCOUNTS/);
  });
});
