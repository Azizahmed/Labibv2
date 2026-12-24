import { describe, expect, it } from 'vitest';
import type { MoveStep } from '../src/db/tables';
import { World } from './moveWorld';

/**
 * A move is cut at every single call it makes (to a server, to a computer, to the database), one run per call: the process
 * dies there, the call fails once, or a server goes away for good. After each the computer works, whole, in one place.
 */
const AFTER: MoveStep[] = ['opening', 'retiring', 'done'];
/** the calls one whole move makes, and in which step each falls */
async function map(o: { asleep?: boolean } = {}): Promise<{ calls: { n: number; name: string }[] }> {
  const w = await ready(o);
  await w.start();
  const from = w.n; const calls: { n: number; name: string }[] = [];
  w.before = (n, name) => { calls.push({ n: n - from, name }); };
  await w.until(w.over(), 'a whole move');
  if ((await w.move()).step !== 'done') throw new Error('the move to learn from failed');
  return { calls };
}
async function ready(o: { asleep?: boolean }): Promise<World> {
  const w = await World.make();
  if (o.asleep) { await w.h.compute.pause((await w.row()).providerId!); await w.h.ctx.repo.computers.update(w.id, { state: 'asleep' }); }
  return w;
}
/** in groups, so a run doesn't hold hundreds of servers in memory */
async function each<T>(items: T[], f: (x: T) => Promise<void>): Promise<void> { for (let i = 0; i < items.length; i += 20) await Promise.all(items.slice(i, i + 20).map(f)); }

for (const asleep of [false, true]) {
  describe(asleep ? 'a computer that sleeps' : 'a computer that works', () => {
    for (const when of ['before', 'after'] as const) {
      it(`goes on after the server died ${when} any call`, async () => {
        const { calls } = await map({ asleep });
        expect(calls.length).toBeGreaterThan(80);
        await each(calls, async ({ n, name }) => {
          const w = await ready({ asleep });
          await w.start();
          const from = w.n;
          w[when] = (k) => { if (k - from === n) w.dead = true; };
          await w.until(w.over(), `died ${when} ${n} ${name}`);
          const said = `died ${when} call ${n} (${name})`;
          expect((await w.move()).step, said).toBe('done');
          expect(await w.wellOn('two'), said).toBeNull();
        });
      }, 90_000);
    }

    it('goes on after any call failed once', async () => {
      const { calls } = await map({ asleep });
      await each(calls.filter((c) => !/^(jobs|moves|computers|repo)\./.test(c.name)), async ({ n, name }) => {
        const w = await ready({ asleep });
        await w.start();
        const from = w.n;
        w.before = (k) => { if (k - from === n) throw new Error('the line was cut'); };
        await w.until(w.over(), `cut at ${n} ${name}`);
        const said = `cut at call ${n} (${name})`;
        expect((await w.move()).step, said).toBe('done');
        expect(await w.wellOn('two'), said).toBeNull();
      });
    }, 90_000);

    it('works on the old server when the new one goes away for good before the switch', async () => {
      const { calls } = await map({ asleep });
      const seen = new Set<string>();
      await each(calls, async ({ n, name }) => {
        const w = await ready({ asleep });
        await w.start();
        const from = w.n;
        let step = '';
        w.before = (k) => {
          if (k - from !== n) return;
          w.hosts.down.add('two'); for (const id of w.h.compute.boxes.keys()) if (id.startsWith('two:')) w.hosts.silent.add(`${id.split(':')[1]}.two.fake.test`);
        };
        await w.until(async () => { const m = await w.move(); if (m.step !== step) step = m.step; return m.live === null; }, `new server gone at ${n} ${name}`);
        const m = await w.move();
        const said = `new server gone at call ${n} (${name}), ended ${m.step}: ${m.error?.code}`;
        seen.add(m.step);
        expect(w.twice, said).toEqual([]); expect(w.hosts.twice, said).toEqual([]);
        if (AFTER.includes(m.step)) return; // switched already: the computer lives there now
        // what couldn't be deleted there is remembered, and never works
        if ([...w.h.compute.boxes.keys()].some((id) => id.startsWith('two:'))) expect(m.copy, said).toBe('kept');
        const c = await w.row();
        if (asleep) { expect(c.state, said).toBe('asleep'); await w.h.services.computers.wake(c, 'test'); }
        expect(await w.wellOn('one'), said).toBeNull();
      });
      expect([...seen].sort()).toEqual(['done', 'failed']);
    }, 90_000);

    it('finishes on the new server when the old one goes away for good after the switch', async () => {
      const w = await ready({ asleep });
      await w.start();
      // the first thing said to a computer after the switch: that it may work
      w.before = (_n, name) => { if (name === 'state') w.hosts.down.add('one'); };
      await w.until(async () => { const c = await w.row(); return c.tokenGen === 1 && c.state === 'running'; }, 'open');
      expect(await w.wellOn('two')).toBeNull();
      expect((await w.move()).step).toBe('retiring');
      await w.until(w.over(), 'given up telling it', 7000);
      expect(w.h.logs.some((l) => /was never told/.test(l))).toBe(true);
      expect(await w.wellOn('two')).toBeNull();
    }, 60_000);
  });
}

for (const all of [false, true]) {
  it(`leaves nothing on either server when the computer is deleted at any call${all ? ', its row too' : ''}`, async () => {
    const { calls } = await map();
    await each(calls, async ({ n, name }) => {
      const w = await ready({});
      await w.start();
      const from = w.n;
      w.before = async (k) => { if (k - from === n) await w.deleteNow(all); };
      await w.until(w.over(), `deleted at ${n} ${name}`);
      w.h.advance(15_000); await w.h.work();
      const said = `deleted at call ${n} (${name}), ended ${(await w.move()).step}`;
      expect([...w.h.compute.boxes.keys()], said).toEqual([]);
      expect((await w.move()).copy, said).not.toBe('kept');
      expect(w.hosts.twice, said).toEqual([]);
    });
  }, 90_000);
}
