/**
 * The brake: what holds the work agents start by themselves (a routine's run, a workflow's scheduled or message run, a
 * message from one agent to another, a goal's next step). Two things press it, both the person's own: "Stop all agents"
 * (`Settings.agentsPaused`, until they are started again) and a day's limit (`Settings.dailyOwnRuns`, 0: none), so agents
 * that keep each other busy can't go on all night. What the person writes, or runs with their own click, is never held:
 * they are never locked out of their own agents. The core asks before each start, so no agent can get around it, and no
 * agent's call reaches the settings behind it.
 */
export type BrakeWhy = 'paused' | 'limit';
/** how many turns agents started by themselves on a day (the computer's own date) */
export interface BrakeDay { day: string; runs: number }

export interface BrakeHost {
  paused(): boolean;
  /** turns a day; 0: no limit */
  limit(): number;
  load(): unknown;
  save(d: BrakeDay): void;
  /** the day's limit has just been reached (once a day, and again when it is raised and reached again) */
  reached(limit: number): void;
  now?(): number;
}

export const dayOf = (at: number): string => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** what an agent hears when its message to another isn't taken */
export const BRAKE_REFUSAL: Record<BrakeWhy, string> = {
  paused: 'The user has stopped all agents. Don’t start or hand over any more work; if you are answering the user, tell them their agents are stopped and that they can start them again in Settings › General.',
  limit: 'Today’s limit on automatic work (what agents start by themselves) is used up. The limit is the user’s own, in Settings › General. Don’t try again today; finish with what you have and tell the user.',
};

export class Brake {
  private count: BrakeDay | null = null;
  constructor(private host: BrakeHost) {}

  /** turns agents started by themselves today */
  today(): number {
    const day = dayOf(this.host.now?.() ?? Date.now());
    if (!this.count) {
      const kept = this.host.load() as Partial<BrakeDay> | null | undefined;
      this.count = kept && typeof kept.day === 'string' && Number.isInteger(kept.runs) && kept.runs! >= 0 ? { day: kept.day, runs: kept.runs! } : { day, runs: 0 };
    }
    if (this.count.day !== day) this.count = { day, runs: 0 };
    return this.count.runs;
  }

  /** why nothing starts by itself now; null: it may */
  why(): BrakeWhy | null {
    if (this.host.paused()) return 'paused';
    const limit = this.host.limit();
    return limit > 0 && this.today() >= limit ? 'limit' : null;
  }

  /** one more turn started by itself */
  started(): void {
    const runs = this.today() + 1;
    this.count = { day: this.count!.day, runs };
    this.host.save(this.count);
    const limit = this.host.limit();
    if (limit > 0 && runs === limit) this.host.reached(limit);
  }
}
