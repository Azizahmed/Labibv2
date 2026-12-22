/**
 * The runner lease (docs/SYNC-PLAN.md, Phase 3): of the copies of an account's one Labib (its cloud computer and the
 * person's own computers), exactly one runs the routines and goals. This server is where that is decided: a copy asks
 * here before each run it starts, so whatever its clock or its connection, two never start the same one.
 *
 * - A computer takes the lease as Labib starts and renews it every 20 s. The last to take it holds it.
 * - Not renewed for `RUNNER_TTL_MS` (it slept, shut down, went offline), or given back as Labib quits: the cloud
 *   computer's, whose never lapses.
 * - `coveredTo`: the holder's word that every run due up to then was started. The next holder runs what came due after
 *   it and never what came before, so a run is neither missed nor made twice.
 *
 * The cloud computer sleeps while a computer holds the lease. Once it is the cloud's, it is woken for the next routine
 * (as ever, `ComputerService.sweep`), or at once for a goal under way.
 */
import { RUNNER_TTL_MS, type CloudRunner, type CloudRunnerRequestSchema } from '@appubot/protocol';
import type { z } from 'zod';
import { computerIdFromBackendToken, type Ctx } from '../context';
import type { ComputerRow, RunnerRow } from '../db/tables';
import { E } from '../errors';
import { MINUTE, errMessage } from '../util';
import type { ComputerService } from './computers';
import { computerOf } from './views';

type Ask = z.output<typeof CloudRunnerRequestSchema>;

/** a copy whose clock is this far ahead isn't believed further */
const CLOCK_AHEAD_MS = 10 * MINUTE;
/** states a cloud computer can run in, awake or once woken */
const USABLE = ['running', 'asleep', 'waking', 'stopped'];

const held = (r: RunnerRow | undefined, now: number): boolean => !!r?.holder && r.cloudSeenAt !== null && (r.expiresAt ?? 0) > now;

/** whether one of the person's own computers runs their routines now, so their cloud computer needn't wake for them */
export async function computerRuns(ctx: Ctx, c: ComputerRow, now: number): Promise<boolean> {
  return c.ownerKind === 'account' && held(await ctx.repo.runners.get(c.ownerId), now);
}

export class RunnerService {
  constructor(private ctx: Ctx, private computers: ComputerService) {}

  private fresh(accountId: string, now: number): RunnerRow {
    return { id: accountId, holder: null, holderName: null, epoch: 0, expiresAt: null, coveredTo: now, fromAt: now, nextDueAt: null, working: false, cloudSince: null, cloudSeenAt: null, updatedAt: now };
  }
  private toCloud(r: RunnerRow, now: number, said: Partial<RunnerRow> = {}): Partial<RunnerRow> {
    const coveredTo = said.coveredTo ?? r.coveredTo;
    return { ...said, holder: null, holderName: null, epoch: r.epoch + 1, expiresAt: null, coveredTo, fromAt: coveredTo, cloudSince: now, updatedAt: now };
  }
  private covered(r: RunnerRow, ask: Ask, now: number): number { return Math.max(r.coveredTo, Math.min(ask.coveredTo, now + CLOCK_AHEAD_MS)); }

  private view(r: RunnerRow, mine: boolean, c: ComputerRow | undefined): CloudRunner {
    return {
      shared: r.cloudSeenAt !== null, mine, holder: r.holder ? 'computer' : 'cloud', ...(r.holderName ? { name: r.holderName } : {}), epoch: r.epoch, fromAt: r.fromAt,
      cloudWorked: r.cloudSince === null || (c?.lastHeartbeatAt ?? 0) > r.cloudSince,
    };
  }

  /** one of the person's own computers */
  async computer(accountId: string, ask: Ask): Promise<CloudRunner> {
    const now = this.ctx.clock();
    const copy = ask.copy;
    if (!copy) throw E.invalid('Which computer is asking?');
    const c = await computerOf(this.ctx, { kind: 'account', id: accountId });
    const row = c && USABLE.includes(c.state) ? await this.ctx.repo.runners.get(accountId) : undefined;
    // no cloud computer that can run, or sync isn't on there: this computer runs its own, as ever
    if (!c || !row || row.cloudSeenAt === null) return { shared: false, mine: true, holder: 'computer', epoch: row?.epoch ?? 0, fromAt: now, cloudWorked: false };
    let released = false;
    const next = await this.ctx.repo.changeRunner(row, (r) => {
      released = false;
      const said = { coveredTo: this.covered(r, ask, now), ...(ask.nextDueAt !== undefined ? { nextDueAt: ask.nextDueAt } : {}), ...(ask.working !== undefined ? { working: ask.working } : {}) };
      const mine = r.holder === copy && r.epoch === ask.epoch;
      if (ask.do === 'release') { if (!mine) return null; released = true; return this.toCloud(r, now, said); }
      const holds = { holder: copy, holderName: ask.name ?? null, expiresAt: now + RUNNER_TTL_MS, updatedAt: now };
      if (ask.do === 'take') return { ...holds, ...said, coveredTo: r.coveredTo, fromAt: r.coveredTo, epoch: r.epoch + 1 };
      return mine ? { ...holds, ...said } : null;
    });
    if (released) await this.handed(next);
    return this.view(next, next.holder === copy && ask.do !== 'release' && (ask.do === 'take' || next.epoch === ask.epoch), c);
  }

  /** the account's cloud computer (a team's isn't one person's: it runs its own, as ever) */
  async cloud(bearer: string | null, ask: Ask): Promise<CloudRunner> {
    const id = bearer ? computerIdFromBackendToken(this.ctx, bearer) : null;
    const c = id ? await this.ctx.repo.computers.get(id) : undefined;
    if (!c || c.state === 'deleted') throw E.unauthorized('Unknown computer.');
    const now = this.ctx.clock();
    // on hold or after the plan ended: it is up for a copy only, and runs nothing
    if (!USABLE.includes(c.state)) return { shared: true, mine: false, holder: 'computer', epoch: 0, fromAt: now, cloudWorked: true };
    if (c.ownerKind !== 'account') return { shared: false, mine: true, holder: 'cloud', epoch: 0, fromAt: now, cloudWorked: true };
    const next = await this.ctx.repo.changeRunner(this.fresh(c.ownerId, now), (r) => {
      if (r.holder && (r.expiresAt ?? 0) <= now) return { ...this.toCloud(r, now), cloudSeenAt: now };
      return { cloudSeenAt: now, ...(r.holder ? {} : { coveredTo: this.covered(r, ask, now) }), updatedAt: now };
    });
    return this.view(next, !next.holder, c);
  }

  /** every few seconds (worker.ts): leases that lapsed go to the cloud computers */
  async sweep(): Promise<void> {
    const now = this.ctx.clock();
    for (const r of await this.ctx.repo.runners.find({ expiresAt: { lte: now } })) {
      try {
        let moved = false;
        const next = await this.ctx.repo.changeRunner(r, (x) => { moved = !!x.holder && (x.expiresAt ?? 0) <= now; return moved ? this.toCloud(x, now) : null; });
        if (moved) await this.handed(next);
      } catch (e) { this.ctx.log(`runner: handing ${r.id} over failed: ${errMessage(e)}`); }
    }
  }

  /** the lease is the cloud computer's now: it is woken for what the computer said was next, or at once for a goal */
  private async handed(r: RunnerRow): Promise<void> {
    const c = await computerOf(this.ctx, { kind: 'account', id: r.id });
    if (!c || c.state !== 'asleep') return; // awake, it learns with its next ask; stopped, it isn't to run
    await this.ctx.repo.computers.update(c.id, { nextWakeAt: r.nextDueAt });
    if (r.working) await this.computers.wake(c, 'routine');
  }
}
