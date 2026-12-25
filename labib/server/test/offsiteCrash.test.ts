import { describe, expect, it, vi } from 'vitest';
import { DAY, MINUTE } from '../src/util';
import { OffsiteWorld } from './offsiteWorld';

vi.setConfig({ testTimeout: 90_000 }); // days go by, over real servers' work

/** this server dies at every call it makes to a server, the store or for the row it works on, before the call or after it, and goes on when it starts again */
function death(things: [unknown, string[]][], dieAt: number, after: boolean) {
  const d = { dead: false, names: [] as string[], revive: () => { d.dead = false; for (const f of back) f(); } };
  const back: (() => void)[] = [];
  for (const [thing, only] of things) {
    const x = thing as Record<string, unknown>;
    for (const name of only) {
      const f = x[name] as (...a: unknown[]) => Promise<unknown>;
      x[name] = async (...a: unknown[]) => {
        if (d.dead) throw new Error('the process is dead');
        // asking again how far the work is changes nothing, and how often it is asked depends on the machine: it counts once
        if (name === 'work' && d.names.at(-1) === 'work') return f.apply(x, a);
        const at = d.names.push(name);
        if (at === dieAt && !after) { d.dead = true; throw new Error('the process is dead'); }
        const r = await f.apply(x, a);
        if (at === dieAt) { d.dead = true; throw new Error('the process is dead'); }
        return r;
      };
      back.push(() => { delete x[name]; if (x[name] !== f) x[name] = f; });
    }
  }
  return d;
}
const night = async (w: OffsiteWorld, id: string) => { w.h.advance(DAY); await w.h.ctx.compute.createBackup((await w.computer(id)).providerId!, 'nightly'); };
const whole = async (w: OffsiteWorld, id: string) => { const r = await w.row(id); return !!r?.copy && !r.next && !r.trashed; };
const first = async (w: OffsiteWorld, id: string) => { await night(w, id); await w.h.services.offsite.queue(id); await w.until(() => whole(w, id), 'the first copy'); };

const copying = async (dieAt: number, after: boolean) => {
  const w = await OffsiteWorld.make({ servers: ['one'] });
  try {
    const p = await w.person('one@x.test', 1_300_000);
    await first(w, p.id);
    const old = (await w.row(p.id))!.copy!;
    await night(w, p.id);
    const { ctx } = w.h;
    const d = death([[ctx.store, ['create', 'complete', 'size', 'abort', 'delete']], [ctx.compute.mover, ['work', 'offsiteSend', 'offsiteCheck']], [ctx.repo, ['changeOffsite']]], dieAt, after);
    for (let i = 0; i < 80 && !d.dead; i++) {
      const at = await w.h.services.offsite.run(p.id).catch(() => 0);
      if (at === null) break;
      w.h.advance(at && at > w.h.now() ? Math.min(at - w.h.now(), 20_000) : 1000);
      await new Promise((r) => setTimeout(r, 4));
    }
    const died = d.dead;
    d.revive();
    await w.h.services.offsite.queue(p.id);
    await w.until(async () => (await whole(w, p.id)) && (await w.row(p.id))!.copy!.backupAt > old.backupAt, `one copy after dying ${after ? 'after' : 'before'} call ${dieAt} (${d.names.at(-1)})`, 300, 5 * MINUTE);
    expect([...w.s3.objects.keys()], d.names.join()).toEqual([(await w.row(p.id))!.copy!.object]);
    // (an upload begun whose id was never written down can't be found again: the README says how the store clears those)
    expect(w.s3.uploads.size, d.names.join()).toBe(died && (after ? d.names.at(-1) : d.names.at(-2)) === 'create' ? 1 : 0);
    expect(w.s3.bad).toEqual([]);
    return d.names.length;
  } finally { await w.close(); }
};

const restoring = async (dieAt: number, after: boolean) => {
  const w = await OffsiteWorld.make();
  try {
    const p = await w.person('one@x.test', 1_300_000);
    await first(w, p.id);
    const from = (await w.computer(p.id)).providerId!.split(':')[0]!;
    const to = from === 'one' ? 'two' : 'one';
    w.servers.get(from)!.down = true;
    w.h.advance(20 * MINUTE);
    const m = await w.h.services.moves.restore({ computerId: p.id, toHost: to, by: 'command' });
    const { ctx } = w.h;
    const d = death([[ctx.compute.mover, ['reserve', 'answers', 'work', 'offsiteFetch', 'fill', 'moved']], [ctx.repo, ['changeMove']], [ctx.store, ['size']]], dieAt, after);
    const over = async () => (await w.repo.moves.get(m.id))!.live === null;
    await w.until(async () => d.dead || (await over()), 'the end, or death', 300, 5000);
    d.revive();
    if (dieAt && after) await w.servers.get(to)!.restart(); // the new server starts again too, and has forgotten what it was asked
    await w.until(over, `back after dying ${after ? 'after' : 'before'} call ${dieAt} (${d.names.at(-1)})`, 300, 5000);
    expect((await w.repo.moves.get(m.id))!, d.names.join()).toMatchObject({ step: 'done', error: null });
    expect((await w.computer(p.id)).providerId!.split(':')[0]).toBe(to);
    expect((await w.files(p.id)).equals(p.data)).toBe(true);
    expect(w.servers.get(to)!.docker.containers.size).toBe(1);
    expect(w.s3.bad).toEqual([]);
    return d.names.length;
  } finally { await w.close(); }
};

// (more calls than the undisturbed way makes, which the first test counts)
const CALLS = 24;
describe.each([['a copy goes off a server', copying], ['a computer is brought back', restoring]] as const)('this server dies while %s', (_n, go) => {
  it('the undisturbed way', async () => { const n = await go(0, false); expect(n).toBeGreaterThan(10); expect(n).toBeLessThanOrEqual(CALLS); });
  it.each(Array.from({ length: CALLS }, (_, i) => i + 1))('at call %i: the next run goes on, and all is well', async (at) => { await go(at, false); await go(at, true); });
});
