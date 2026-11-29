/**
 * When a reflection runs, and how often: a chat with a signal waits until it has been quiet for `quietMs` (each new
 * turn or reaction pushes that back), then reflects at most once per `threadCooldownMs`, within a daily budget per
 * bot and for the whole computer. Pure: the clock is passed in, and the host keeps one timer for `nextAt()`.
 */
import type { Signal } from './signals';

export interface Limits {
  /** how long a chat must have been quiet after the turn with the signal */
  quietMs: number;
  /** a chat reflects at most once in this long */
  threadCooldownMs: number;
  /** reflections per bot per day */
  botPerDay: number;
  /** reflections per day, every bot together */
  perDay: number;
}

export const DEFAULT_LIMITS: Limits = {
  quietMs: 3 * 60_000,
  threadCooldownMs: 4 * 60 * 60_000,
  botPerDay: 6,
  perDay: 20,
};

/** the most signals kept per chat until it reflects */
export const SIGNALS_KEPT = 8;

/** What the budget remembers (persisted with the learned items). */
export interface BudgetState {
  /** per chat: when it last reflected, and the newest message that reflection read */
  threads: Record<string, { lastAt?: number; until?: number }>;
  /** today's count (local day `YYYY-MM-DD`): in all and per bot */
  day: { day: string; total: number; bots: Record<string, number> };
}

export const emptyBudget = (): BudgetState => ({ threads: {}, day: { day: '', total: 0, bots: {} } });

const pad = (n: number) => String(n).padStart(2, '0');
export const dayOf = (t: number): string => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

export type Verdict = { ok: true } | { ok: false; reason: 'cooldown' | 'bot_daily' | 'daily'; retryAt?: number };

/** May this chat reflect now? A chat in its cool-down may again once it ends; a spent day's budget drops the signals. */
export function mayReflect(state: BudgetState, threadId: string, botId: string, now: number, limits: Limits = DEFAULT_LIMITS): Verdict {
  const last = state.threads[threadId]?.lastAt;
  if (last !== undefined && now - last < limits.threadCooldownMs) return { ok: false, reason: 'cooldown', retryAt: last + limits.threadCooldownMs };
  const day = state.day.day === dayOf(now) ? state.day : { day: dayOf(now), total: 0, bots: {} };
  if (day.total >= limits.perDay) return { ok: false, reason: 'daily' };
  if ((day.bots[botId] ?? 0) >= limits.botPerDay) return { ok: false, reason: 'bot_daily' };
  return { ok: true };
}

/** A reflection ran (whatever it found): the chat's cool-down starts, the day's count goes up. */
export function recordReflection(state: BudgetState, threadId: string, botId: string, now: number, until: number): BudgetState {
  const day = state.day.day === dayOf(now) ? state.day : { day: dayOf(now), total: 0, bots: {} };
  return {
    threads: { ...state.threads, [threadId]: { lastAt: now, until } },
    day: { day: day.day, total: day.total + 1, bots: { ...day.bots, [botId]: (day.bots[botId] ?? 0) + 1 } },
  };
}

/** The chats waiting to reflect: their signals and when they are quiet enough. */
export class Pending {
  private map = new Map<string, { botId: string; signals: Signal[]; dueAt: number }>();

  constructor(private limits: Limits = DEFAULT_LIMITS) {}

  /** a turn (or a reaction) brought signals: the chat reflects once it has been quiet for `quietMs` */
  note(threadId: string, botId: string, signals: readonly Signal[], now: number): void {
    const prev = this.map.get(threadId);
    const merged = [...(prev?.signals ?? [])];
    for (const s of signals) if (!merged.some((m) => m.kind === s.kind && m.messageId === s.messageId)) merged.push(s);
    if (!merged.length) return;
    this.map.set(threadId, { botId, signals: merged.slice(-SIGNALS_KEPT), dueAt: now + this.limits.quietMs });
  }

  /** something happened in the chat: its quiet starts again */
  touch(threadId: string, now: number): void {
    const p = this.map.get(threadId);
    if (p) p.dueAt = Math.max(p.dueAt, now + this.limits.quietMs);
  }

  /** wait until `at` (a chat in its cool-down) */
  postpone(threadId: string, at: number): void {
    const p = this.map.get(threadId);
    if (p) p.dueAt = Math.max(p.dueAt, at);
  }

  has(threadId: string): boolean { return this.map.has(threadId); }
  get(threadId: string): { botId: string; signals: Signal[]; dueAt: number } | undefined { return this.map.get(threadId); }

  /** the chats quiet enough now, the longest waiting first */
  due(now: number): string[] {
    return [...this.map].filter(([, p]) => p.dueAt <= now).sort((a, b) => a[1].dueAt - b[1].dueAt).map(([id]) => id);
  }

  take(threadId: string): { botId: string; signals: Signal[] } | undefined {
    const p = this.map.get(threadId);
    this.map.delete(threadId);
    return p;
  }

  drop(threadId: string): void { this.map.delete(threadId); }
  dropBot(botId: string): void { for (const [id, p] of this.map) if (p.botId === botId) this.map.delete(id); }
  clear(): void { this.map.clear(); }

  /** when the next chat is due (undefined: none waits) */
  nextAt(): number | undefined {
    let at: number | undefined;
    for (const p of this.map.values()) if (at === undefined || p.dueAt < at) at = p.dueAt;
    return at;
  }
}
