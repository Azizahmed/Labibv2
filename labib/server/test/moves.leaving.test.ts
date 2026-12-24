import { describe, expect, it } from 'vitest';
import { DELETE_WAIT_DAYS } from '../src/services/deletion';
import { DAY, MINUTE } from '../src/util';
import { pgRepo } from '../src/db/repo';
import { pgSchemaUrl } from './helpers';
import { World } from './moveWorld';

/**
 * Account deletion (services/deletion.ts) and moves (services/moves.ts) at once, what the operators hear of a move, and
 * what the hourly clean-up of old rows leaves of one.
 */
const HOUR = 60 * MINUTE;
const account = async (w: World) => (await w.row()).ownerId;
/** its day has come: the deletion was asked for two weeks ago */
const due = async (w: World, status: 'waiting' | 'running' = 'waiting') => {
  const now = w.h.now();
  await w.h.ctx.repo.accountDeletions.insert({ id: await account(w), askedAt: now - DELETE_WAIT_DAYS * DAY, deleteAt: now - 1, by: 'person', unproved: false, status, stopped: [], startedAt: status === 'running' ? now : null, doneAt: null });
  await w.h.services.deletion.sweep();
};
const deleted = (w: World, id: string) => async () => (await w.h.ctx.repo.accountDeletions.get(id))?.status === 'done';
const alerts = async (w: World) => { await w.h.ctx.alerts.settled(); return (await w.h.ctx.repo.alerts.find({})).filter((a) => a.id.startsWith('move:')); };
/** nothing of the computer is anywhere: no machine on either server, no row of it, of its moves or their jobs */
const nothingLeft = async (w: World, said: string) => {
  const { repo } = w.h.ctx;
  expect([...w.h.compute.boxes.keys()], said).toEqual([]);
  expect(await repo.computers.count({}), said).toBe(0);
  expect(await repo.moves.count({}), said).toBe(0);
  expect((await repo.jobs.find({ status: { in: ['queued', 'running'] } })).filter((j) => j.kind.startsWith('computer.')), said).toEqual([]);
};

describe('an account deleted while its computer moves', () => {
  it('waits for the move at any point of it, and then nothing is left on either server', async () => {
    const map = await World.make();
    await map.start();
    const zero = map.n; const calls: string[] = [];
    map.before = (_, name) => { calls.push(name); };
    await map.until(map.over(), 'a whole move');
    expect(zero + calls.length).toBeGreaterThan(80);

    const ends = new Set<string>();
    for (let i = 0; i < calls.length; i += 20) {
      await Promise.all(calls.slice(i, i + 20).map(async (name, k) => {
        const n = i + k + 1, said = `the deletion came at call ${n} (${name})`;
        const w = await World.make(), who = await account(w), { id } = await w.start();
        const from = w.n;
        let step = '', ranAgain = false;
        w.before = async (x) => {
          if (x - from === n) { w.gone = true; await w.apart(() => due(w, 'running')); }
          // seen by the test alone: how the move ended, before its row goes, and that it never works on the old server again
          const m = await w.apart(() => w.h.ctx.repo.moves.get(id));
          if (m) step = m.step;
          if (m?.step === 'cancelled' && w.h.compute.boxes.get(m.fromProviderId)?.status === 'running' && m.closedAt) ranAgain = true;
        };
        await w.until(deleted(w, who), said);
        ends.add(step);
        await nothingLeft(w, said);
        expect(ranAgain, `${said}: started again on the old server`).toBe(false);
        expect(w.twice.concat(w.hosts.twice), said).toEqual([]);
        expect(await alerts(w), said).toEqual([]);
      }));
    }
    // before the switch it ended there; after it, it was finished first
    expect([...ends].sort()).toEqual(['cancelled', 'done']);
  }, 90_000);

  it('takes the old copy on the first server too, and is not done before it has gone', async () => {
    const w = await World.make(), who = await account(w);
    await w.start(); await w.until(w.over(), 'the move');
    expect(w.h.compute.boxes.size).toBe(2);
    // that server is away: the computer goes at once, the account isn't said to be deleted
    w.hosts.down.add('one'); w.gone = true;
    await due(w);
    await w.until(async () => ![...w.h.compute.boxes.keys()].some((k) => k.startsWith('two:')), 'the computer to go');
    for (let i = 0; i < 8; i++) { await w.h.work(); w.h.advance(20 * MINUTE); }
    expect(await deleted(w, who)()).toBe(false);
    expect([...w.h.compute.boxes.keys()].map((k) => k.split(':')[0])).toEqual(['one']);
    w.hosts.down.delete('one');
    for (let i = 0; i < 12; i++) { await w.h.work(); w.h.advance(10 * MINUTE); }
    expect(await deleted(w, who)()).toBe(true);
    await nothingLeft(w, 'after its server came back');
  });

  it('a server that never comes back: given up after a week, said to the operators, and the account is done', async () => {
    const w = await World.make(), who = await account(w);
    await w.start(); await w.until(w.over(), 'the move');
    w.hosts.down.add('one'); w.gone = true;
    await due(w);
    for (let i = 0; i < 9 * 24 && !(await deleted(w, who)()); i++) { await w.h.work(); w.h.advance(HOUR); }
    expect(await deleted(w, who)()).toBe(true);
    expect((await alerts(w)).find((a) => a.id === 'move:copy')?.items.map((x) => x.text).join()).toMatch(/one:\S+ couldn't be deleted for a week/);
    expect(await w.h.ctx.repo.moves.count({})).toBe(0);
  });

  it('in the middle of its second move: the first one leaves nothing behind either', async () => {
    const w = await World.make(), who = await account(w);
    await w.start(); await w.until(w.over(), 'the first move');
    await w.start('one');
    w.before = async (_, name) => { if (name === 'send') { w.before = null; w.gone = true; await w.apart(() => due(w, 'running')); } };
    await w.until(deleted(w, who), 'the deletion');
    await nothingLeft(w, 'after two moves');
  });

  it('a move isn’t begun for one whose deletion runs; one that only waits for its day moves as any other', async () => {
    const w = await World.make(), who = await account(w);
    await w.h.ctx.repo.accountDeletions.insert({ id: who, askedAt: w.h.now(), deleteAt: w.h.now() + 14 * DAY, by: 'person', unproved: false, status: 'waiting', stopped: [], startedAt: null, doneAt: null });
    await w.start(); await w.until(w.over(), 'the move');
    expect((await w.move()).step).toBe('done');
    expect(await w.wellOn('two')).toBeNull();
    await w.h.ctx.repo.accountDeletions.update(who, { status: 'running' });
    await expect(w.start('one')).rejects.toMatchObject({ code: 'leaving' });
    await expect(w.h.services.moves.goBack((await w.move()).id, false)).rejects.toMatchObject({ code: 'leaving' });
    const r = await w.h.services.moves.drain({ fromHost: 'two', toHost: 'one', by: 'boss@labib.bot' });
    expect(r).toMatchObject({ moves: [], refused: [{ computerId: w.id, code: 'leaving' }] });
  });

  it('a team’s computer: not while the account that takes the team with it is deleted', async () => {
    const w = await World.make(), { repo } = w.h.ctx, who = await account(w);
    await repo.teams.insert({ id: 'team_x', name: 'X', createdBy: who, createdAt: 1, deletedAt: null } as never);
    await repo.teamMembers.insert({ id: 'tm_1', teamId: 'team_x', accountId: who, role: 'admin', since: 1 } as never);
    await repo.computers.update(w.id, { ownerKind: 'team', ownerId: 'team_x' });
    await repo.accountDeletions.insert({ id: who, askedAt: 0, deleteAt: 1, by: 'person', unproved: false, status: 'running', stopped: [], startedAt: 1, doneAt: null });
    await expect(w.start()).rejects.toMatchObject({ code: 'leaving' });
  });
});

describe('what the operators hear of a move', () => {
  it('one that failed, once; not one that was cancelled', async () => {
    const w = await World.make();
    const c = await w.start();
    await w.h.services.moves.cancel(c.id); await w.until(w.over(), 'the cancel');
    expect(await alerts(w)).toEqual([]);

    const m = await w.start();
    w.before = (_, name) => { if (name === 'reserve') w.hosts.down.add('two'); };
    await w.until(w.over(), 'the failure');
    expect((await w.move(m.id)).step).toBe('failed');
    const a = await alerts(w);
    const failed = a.find((x) => x.id === 'move:failed')!;
    expect(failed).toMatchObject({ title: 'Moving a cloud computer to another server failed', seen: 1, closedAt: null });
    expect(failed.items).toHaveLength(1);
    expect(failed.items[0]!.text).toContain(m.id); expect(failed.items[0]!.text).toContain(w.id); expect(failed.items[0]!.text).toMatch(/It is still on one/);
    expect(JSON.stringify(a)).not.toMatch(/you@example\.com|https?:/);
    // said there, and not a second time by the catch-all that reads the log
    expect(await w.h.ctx.repo.alerts.get('log')).toBeUndefined();
  });

  it('one that is stuck after the switch, once however often it tries', async () => {
    const w = await World.make();
    const m = await w.start();
    // the old server goes away just as it is to be told
    w.before = (_, name) => { if (name === 'state') w.hosts.down.add('one'); };
    for (let i = 0; i < 30; i++) { await w.beat(); await w.h.work(); w.h.advance(5 * MINUTE); }
    expect(await w.move(m.id)).toMatchObject({ step: 'retiring', live: w.id });
    const stuck = (await alerts(w)).find((x) => x.id === 'move:stuck');
    expect(stuck?.items).toHaveLength(1);
    expect(stuck!.seen).toBeGreaterThan(3);
    expect(w.h.logs.filter((l) => /ALERT \[move:stuck\] (open|more)/.test(l))).toHaveLength(1);
    expect((await w.row()).state).toBe('running'); // the person has it all the while
    w.hosts.down.delete('one');
    await w.until(w.over(), 'the end');
    expect((await w.move(m.id)).step).toBe('done');
  });
});

/** the same on Postgres: skipped without DATABASE_URL */
const url = await pgSchemaUrl();
describe.skipIf(!url)('on Postgres', () => {
  it('moves, and is deleted in the middle of the next move, with the old copy', async () => {
    const w = await World.make({ repo: await pgRepo(url!) }), who = await account(w);
    const m = await w.start(); await w.until(w.over(), 'the move');
    expect((await w.move(m.id)).step).toBe('done');
    expect(await w.wellOn('two')).toBeNull();
    const back = await w.start('one');
    w.before = async (_, name) => { if (name === 'send') { w.before = null; w.gone = true; await w.apart(() => due(w, 'running')); } };
    await w.until(deleted(w, who), 'the deletion');
    expect(back.id).not.toBe(m.id);
    await nothingLeft(w, 'on Postgres');
    expect(await alerts(w)).toEqual([]);
    await w.h.close();
  });
});

describe('the clean-up of old rows', () => {
  it('leaves a move, its job and the day its old copy goes, however old they are', async () => {
    const w = await World.make(), { repo } = w.h.ctx;
    const m = await w.start(); await w.until(w.over(), 'the move');
    // six days on, with everything the hour brings
    for (let i = 0; i < 6 * 4; i++) { w.h.advance(6 * HOUR); await w.h.services.cleanup.run(); await w.h.services.computers.sweep(); }
    expect(await repo.moves.get(m.id)).toMatchObject({ step: 'done', copy: 'kept' });
    expect(await repo.jobs.one({ key: `move-clean:${m.id}`, status: 'queued' })).toBeTruthy();
    await w.beat();
    w.h.advance(2 * DAY); await w.h.work();
    expect((await w.move(m.id)).copy).toBe('deleted');
    // the row says which tokens were given out: a move years later doesn't give one again
    w.h.advance(400 * DAY); await w.h.services.cleanup.run();
    expect(await repo.moves.get(m.id)).toBeTruthy();
    expect((await w.start('one')).gen).toBeGreaterThan(m.gen);
  });
});
