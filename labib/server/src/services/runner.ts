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
 *
 * The home (docs/HOME-DESIGN.md): once an account has one, it says who runs and the lease follows it. `cloud`: the cloud
 * computer alone, and nobody once the plan stops working. `computer`: that computer alone, on or off. It moves only by
 * `home()`, asked by a computer.
 */
import {
  RUNNER_TTL_MS, type CloudHomeRequestSchema, type CloudHomeResponse, type CloudRunner, type CloudRunnerRequestSchema,
} from '@appubot/protocol';
import type { z } from 'zod';
import { computerIdFromBackendToken, type Ctx } from '../context';
import type { ComputerRow, RunnerRow, SubscriptionRow } from '../db/tables';
import { E } from '../errors';
import { MINUTE, errMessage } from '../util';
import type { ComputerService } from './computers';
import { syncOn } from './oneLabib';
import { accountStatus, computerOf, homeOf, subOf } from './views';

type Ask = z.output<typeof CloudRunnerRequestSchema>;
type Move = z.output<typeof CloudHomeRequestSchema>;

/** a copy whose clock is this far ahead isn't believed further */
const CLOCK_AHEAD_MS = 10 * MINUTE;
/** states a cloud computer can run in, awake or once woken */
const USABLE = ['running', 'asleep', 'waking', 'stopped'];
/** states a cloud computer is in once its plan has stopped it, or it is gone: nothing runs there */
const STOPPED = ['on-hold', 'export-only', 'deleted'];

const held = (r: RunnerRow | undefined, now: number): boolean => !!r?.holder && r.cloudSeenAt !== null && (r.expiresAt ?? 0) > now;
/** a computer's lease that ran out; the home's never does */
const lapsed = (r: RunnerRow, now: number): boolean => !!r.holder && r.home !== 'computer' && (r.expiresAt ?? 0) <= now;
/** paid, or a failed payment still being tried: not on hold, not ended */
const planWorks = (s: SubscriptionRow | undefined): boolean => ['active', 'cancelling', 'past_due'].includes(accountStatus(s, undefined) ?? '');

/** whether one of the person's own computers runs their routines now, so their cloud computer needn't wake for them */
export async function computerRuns(ctx: Ctx, c: ComputerRow, now: number): Promise<boolean> {
  if (c.ownerKind !== 'account') return false;
  const r = await ctx.repo.runners.get(c.ownerId);
  return r?.home ? r.home === 'computer' : held(r, now);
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
  private covered(r: RunnerRow, ask: { coveredTo: number }, now: number): number { return Math.max(r.coveredTo, Math.min(ask.coveredTo, now + CLOCK_AHEAD_MS)); }
  /** what a computer says of its own work as it asks */
  private said(r: RunnerRow, ask: Pick<Ask, 'coveredTo' | 'nextDueAt' | 'working'>, now: number): Partial<RunnerRow> {
    return { coveredTo: this.covered(r, ask, now), ...(ask.nextDueAt !== undefined ? { nextDueAt: ask.nextDueAt } : {}), ...(ask.working !== undefined ? { working: ask.working } : {}) };
  }

  private view(r: RunnerRow, mine: boolean, c: ComputerRow | undefined): CloudRunner {
    const home = homeOf(r);
    return {
      // with a home there is something to share even with no cloud computer: a copy told otherwise would run its own
      shared: !!home || r.cloudSeenAt !== null, mine, holder: home?.where ?? (r.holder ? 'computer' : 'cloud'), ...(r.holderName ? { name: r.holderName } : {}), epoch: r.epoch, fromAt: r.fromAt,
      cloudWorked: r.cloudSince === null || (c?.lastHeartbeatAt ?? 0) > r.cloudSince,
      ...(home ? { home } : {}),
    };
  }

  /** one of the person's own computers */
  async computer(accountId: string, ask: Ask): Promise<CloudRunner> {
    const now = this.ctx.clock();
    const copy = ask.copy;
    if (!copy) throw E.invalid('Which computer is asking?');
    const c = await computerOf(this.ctx, { kind: 'account', id: accountId });
    const kept = await this.ctx.repo.runners.get(accountId);
    const row = kept?.home || (c && USABLE.includes(c.state)) ? kept : undefined;
    // no home, and no cloud computer that can run or sync isn't on there: this computer runs its own, as ever
    if (!row || (!row.home && row.cloudSeenAt === null)) return { shared: false, mine: true, holder: 'computer', epoch: row?.epoch ?? 0, fromAt: now, cloudWorked: false };
    let released = false;
    const next = await this.ctx.repo.changeRunner(row, (r) => {
      released = false;
      // the home says who runs: nothing another copy asks changes it
      if (r.home) return r.home === 'computer' && r.homeCopy === copy ? this.atHome(r, ask, now) : null;
      const said = this.said(r, ask, now);
      const mine = r.holder === copy && r.epoch === ask.epoch;
      if (ask.do === 'release') { if (!mine) return null; released = true; return this.toCloud(r, now, said); }
      const holds = { holder: copy, holderName: ask.name ?? null, expiresAt: now + RUNNER_TTL_MS, updatedAt: now };
      if (ask.do === 'take') return { ...holds, ...said, coveredTo: r.coveredTo, fromAt: r.coveredTo, epoch: r.epoch + 1 };
      return mine ? { ...holds, ...said } : null;
    });
    if (released) await this.handed(next);
    if (next.home) return this.view(next, next.home === 'computer' && next.homeCopy === copy, c);
    return this.view(next, next.holder === copy && ask.do !== 'release' && (ask.do === 'take' || next.epoch === ask.epoch), c);
  }

  /**
   * The home computer's own ask: nothing to take or to lapse. Asked without the turn (Labib has just opened), it runs
   * what came due after what it had covered, as a computer that takes the lease does.
   */
  private atHome(r: RunnerRow, ask: Ask, now: number): Partial<RunnerRow> {
    const opened = ask.epoch !== r.epoch;
    return {
      ...this.said(r, ask, now), ...(opened ? { coveredTo: r.coveredTo, fromAt: r.coveredTo } : {}),
      ...(ask.name ? { holderName: ask.name, homeName: ask.name } : {}), updatedAt: now,
    };
  }

  /**
   * `POST /v1/home`: a computer that holds everything asks for the home to move (docs/HOME-DESIGN.md). Decided in one
   * change of the row, so two computers that ask at once make one home. Asked again, the same answer and no new turn.
   */
  async home(accountId: string, ask: Move): Promise<CloudHomeResponse> {
    const now = this.ctx.clock();
    const o = { kind: 'account', id: accountId } as const;
    const account = await this.ctx.repo.accounts.get(accountId);
    // without sync the copies aren't one Labib: there is nothing to have a home
    if (!account || !(await syncOn(this.ctx, account))) throw E.conflict('This account’s Labib stays where it is.');
    const c = await computerOf(this.ctx, o);
    const works = planWorks(await subOf(this.ctx, o));
    let refused = null as string | null;
    let moved = false;
    const next = await this.ctx.repo.changeRunner(this.fresh(accountId, now), (r) => {
      refused = null;
      moved = false;
      const mine = r.home === 'computer' && r.homeCopy === ask.copy;
      if (ask.to === 'cloud' ? r.home === 'cloud' : mine) return null; // asked again
      const another = r.home === 'computer' && !mine && !ask.instead;
      const said = this.said(r, ask, now);
      if (ask.to === 'cloud') {
        if (!works || !c || !USABLE.includes(c.state)) refused = 'Labib moves to the cloud only while your plan works.';
        else if (r.cloudSeenAt === null) refused = 'Your cloud computer isn’t ready to take Labib yet.';
        else if (another) refused = 'Another of your computers is Labib’s home.';
        if (refused) return null;
        moved = true;
        return { ...this.toCloud(r, now, said), home: 'cloud', homeSince: now, homeCopy: null, homeName: null };
      }
      // a plan that ended with the last task still finishing: the cloud computer works until it is stopped
      if (r.home === 'cloud' && (works || (c && !STOPPED.includes(c.state)))) refused = 'Labib stays in the cloud while the cloud computer works.';
      else if (another) refused = 'Another of your computers is Labib’s home.';
      if (refused) return null;
      return {
        ...said, home: 'computer', homeSince: now, homeCopy: ask.copy, homeName: ask.name ?? null,
        // as a computer taking the lease: it runs what came due after what the one before had covered
        holder: ask.copy, holderName: ask.name ?? null, expiresAt: null, epoch: r.epoch + 1, coveredTo: r.coveredTo, fromAt: r.coveredTo, updatedAt: now,
      };
    });
    if (refused) throw E.conflict(refused);
    if (moved) await this.handed(next);
    return { home: homeOf(next)!, runner: this.view(next, next.home === 'computer' && next.homeCopy === ask.copy, c) };
  }

  /** the account's cloud computer (a team's isn't one person's: it runs its own, as ever) */
  async cloud(bearer: string | null, ask: Ask): Promise<CloudRunner> {
    const id = bearer ? computerIdFromBackendToken(this.ctx, bearer) : null;
    const c = id ? await this.ctx.repo.computers.get(id) : undefined;
    if (!c || c.state === 'deleted') throw E.unauthorized('Unknown computer.');
    const now = this.ctx.clock();
    // on hold or after the plan ended: it is up for a copy only, and runs nothing
    if (!USABLE.includes(c.state)) {
      const home = c.ownerKind === 'account' ? homeOf(await this.ctx.repo.runners.get(c.ownerId)) : undefined;
      return { shared: true, mine: false, holder: home?.where ?? 'computer', epoch: 0, fromAt: now, cloudWorked: true, ...(home ? { home } : {}) };
    }
    if (c.ownerKind !== 'account') return { shared: false, mine: true, holder: 'cloud', epoch: 0, fromAt: now, cloudWorked: true };
    const works = planWorks(await subOf(this.ctx, { kind: 'account', id: c.ownerId }));
    const next = await this.ctx.repo.changeRunner(this.fresh(c.ownerId, now), (r) => {
      // the home is a computer, or the plan is over and only the last task finishes: nothing starts here, so nothing is covered
      if (r.home === 'computer' || (r.home === 'cloud' && !works)) return { cloudSeenAt: now, updatedAt: now };
      // a plan that ended before the home was ever set: it was here, where it ran. A computer that holds the lease keeps it
      if (!works && r.cloudSeenAt !== null && (!r.holder || lapsed(r, now))) {
        return { ...(r.holder ? this.toCloud(r, now) : {}), home: 'cloud', homeSince: now, homeCopy: null, homeName: null, cloudSeenAt: now, updatedAt: now };
      }
      if (lapsed(r, now)) return { ...this.toCloud(r, now), cloudSeenAt: now };
      return { cloudSeenAt: now, ...(r.holder ? {} : { coveredTo: this.covered(r, ask, now) }), updatedAt: now };
    });
    return this.view(next, next.home ? next.home === 'cloud' && works : !next.holder, c);
  }

  /** every few seconds (worker.ts): leases that lapsed go to the cloud computers */
  async sweep(): Promise<void> {
    const now = this.ctx.clock();
    for (const r of await this.ctx.repo.runners.find({ expiresAt: { lte: now } })) {
      try {
        let moved = false;
        const next = await this.ctx.repo.changeRunner(r, (x) => { moved = lapsed(x, now); return moved ? this.toCloud(x, now) : null; });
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
