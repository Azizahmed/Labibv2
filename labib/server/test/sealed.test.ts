/** The sealed shelf (services/sealed.ts, docs/SYNC-PLAN.md Phase 4): one text per account, written only over the one last read, that this server can't read. */
import { describe, expect, it } from 'vitest';
import { CloudSealedSchema, SEALED_MAX, type CloudSealed } from '@appubot/protocol';
import { backendTokenFor } from '../src/context';
import { pgRepo } from '../src/db/repo';
import { harness, pgSchemaUrl, subscribe, type Harness } from './helpers';

async function world(h: Harness) {
  const { token } = await subscribe(h);
  const bk = backendTokenFor(h.ctx, (await h.ctx.repo.computers.find())[0]!.id);
  const ask = async (path: string, tok: string, body: Record<string, unknown>): Promise<CloudSealed> => {
    const r = await h.call('POST', path, { token: tok, body });
    if (r.status !== 200) throw new Error(JSON.stringify(r.json));
    return CloudSealedSchema.parse(r.json);
  };
  return { token, bk, computer: (b: Record<string, unknown>) => ask('/v1/sealed', token, b), cloud: (b: Record<string, unknown>) => ask('/v1/computer/sealed', bk, b) };
}

describe('the sealed shelf', () => {
  it('gives each copy what the other wrote, and only when it is newer than what it has', async () => {
    const w = await world(await harness());
    expect(await w.computer({ rev: 0 })).toEqual({ rev: 0, stored: false });
    expect(await w.computer({ rev: 0, data: 'one' })).toEqual({ rev: 1, stored: true });
    expect(await w.cloud({ rev: 0 })).toEqual({ rev: 1, stored: false, data: 'one' });
    expect(await w.cloud({ rev: 1 })).toEqual({ rev: 1, stored: false });
    expect(await w.cloud({ rev: 1, data: 'two' })).toEqual({ rev: 2, stored: true });
    // written meanwhile: the newer text comes back and nothing is lost
    expect(await w.computer({ rev: 1, data: 'three' })).toEqual({ rev: 2, stored: false, data: 'two' });
    expect(await w.computer({ rev: 2, data: 'three' })).toEqual({ rev: 3, stored: true });
  });

  it('is the account’s alone, asked for with its session or its cloud computer’s token', async () => {
    const h = await harness();
    const w = await world(h);
    await w.computer({ rev: 0, data: 'mine' });
    expect((await h.call('POST', '/v1/sealed', { body: { rev: 0 } })).status).toBe(401);
    expect((await h.call('POST', '/v1/computer/sealed', { body: { rev: 0 } })).status).toBe(401);
    expect((await h.call('POST', '/v1/computer/sealed', { token: w.token, body: { rev: 0 } })).status).toBe(401);
    expect((await h.call('POST', '/v1/sealed', { token: w.token, body: { rev: 0, data: 'x'.repeat(SEALED_MAX + 1) } })).status).toBe(400);
    expect((await h.ctx.repo.sealed.find()).map((r) => r.data)).toEqual(['mine']);
  });

  it('has nothing for a team’s computer, which isn’t one person’s', async () => {
    const h = await harness();
    const w = await world(h);
    await w.computer({ rev: 0, data: 'mine' });
    await h.ctx.repo.computers.update((await h.ctx.repo.computers.find())[0]!.id, { ownerKind: 'team' });
    const r = await h.call('POST', '/v1/computer/sealed', { token: w.bk, body: { rev: 0 } });
    expect(r.status).toBe(404);
    expect(JSON.stringify(r.json)).not.toContain('mine');
  });

  it('keeps one of several written at the same moment (Postgres too, when there is one)', async () => {
    const url = await pgSchemaUrl();
    const h = await harness({}, url ? await pgRepo(url) : undefined);
    const w = await world(h);
    const got = await Promise.all(['a', 'b', 'c', 'd'].map((data) => w.computer({ rev: 0, data })));
    expect(got.filter((g) => g.stored)).toHaveLength(1);
    expect((await w.cloud({ rev: 0 })).rev).toBe(1);
    await h.ctx.repo.close();
  });
});
