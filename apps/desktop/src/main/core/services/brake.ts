/**
 * LABIB: the brake on what agents start by themselves, joined to the core (labib/packages/outward `Brake` holds the
 * rules): "Stop all agents" and the day's limit, both of the person's settings. The count of the day is kept in the
 * data folder, so a restart doesn't start it again.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BRAKE_REFUSAL, Brake, type BrakeWhy } from '@labib/outward';
import type { MethodResult } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { writeFileAtomic } from '../store';
import { RpcError, errMsg } from '../util';

/** why a goal paused, as `goals.ts` and `groups.ts` note it ("Goal paused: it …"); in Arabic: @labib/ui/chatWords/notices */
export const BRAKE_PAUSE: Record<BrakeWhy, string> = { paused: 'was stopped by you', limit: 'reached today’s limit on automatic work' };

export class BrakeService {
  private brake: Brake;
  constructor(private ctx: CoreCtx) {
    const file = join(ctx.paths.dataDir, 'own-runs.json');
    this.brake = new Brake({
      paused: () => ctx.s.settings.get().agentsPaused,
      limit: () => ctx.s.settings.get().dailyOwnRuns,
      load: () => { try { return JSON.parse(readFileSync(file, 'utf8')) as unknown; } catch { return null; } },
      save: (d) => { try { writeFileAtomic(file, JSON.stringify(d)); } catch (e) { ctx.log.warn('the day’s count of agents’ own work wasn’t saved', errMsg(e)); } },
      reached: () => ctx.s.notifications.notify({
        title: 'Your agents reached today’s limit', level: 'warning',
        body: 'They start nothing by themselves until tomorrow. You can still write to them, or raise the limit in Settings › General.',
      }),
    });
  }

  why(): BrakeWhy | null { return this.brake.why(); }
  started(): void { this.brake.started(); }
  /** throws when nothing may start by itself now */
  check(): void {
    const why = this.brake.why();
    if (why) throw new RpcError('unavailable', BRAKE_REFUSAL[why]);
  }
  state(): MethodResult<'agents.brake'> { return { why: this.brake.why(), today: this.brake.today(), limit: this.ctx.s.settings.get().dailyOwnRuns }; }

  /** Everything ends now, and nothing starts by itself until the person starts the agents again. */
  async stopAll(): Promise<MethodResult<'agents.stopAll'>> {
    const { s, log } = this.ctx;
    // first of all, so nothing the ending turns set off starts again
    s.settings.update({ agentsPaused: true });
    const stopped = s.chat.busyThreads();
    const part = async (what: string, fn: () => unknown): Promise<void> => { try { await fn(); } catch (e) { log.warn(`stopping all agents: ${what}`, errMsg(e)); } };
    await part('workflows', () => s.workflows.stopAll());
    await part('goals', () => s.goals.pauseAll());
    for (const g of s.groups.list()) await part(`group ${g.id}`, () => s.groups.stop(g.id));
    await part('chats', () => s.chat.cancelAll({ held: true }));
    log.info(`all agents stopped by the person (${stopped} at work)`);
    return { stopped };
  }
}
