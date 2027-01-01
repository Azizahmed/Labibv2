/**
 * The record of outward actions: what agents sent, posted, paid or deleted in the person's accounts, and what became of
 * each (it went, it failed, the person pressed Undo, the turn was stopped). It answers "did an agent send that?" after
 * the countdown's card has gone. It keeps what the card showed and nothing more: no message's words, no file. The core
 * writes it from the gate's own events, so no agent can leave an action out or take one away.
 *
 * It holds what passed the gate. A command an engine runs on Full access doesn't pass it, so it isn't here.
 */
import type { OutwardAction } from './action';
import type { OutwardHold, OutwardKind, OutwardOutcome, OutwardSettled } from './index';

export interface OutwardEntry {
  id: string;
  /** when it ended */
  at: number;
  threadId: string;
  botId: string;
  /** the agent's name then: it may have been renamed or removed since */
  bot?: string;
  kind: OutwardKind;
  labels: string[];
  actions: OutwardAction[];
  outcome: OutwardOutcome;
}

/** how many are kept; the oldest goes first */
export const RECORD_MAX = 500;

export interface RecordHost {
  load(): unknown;
  save(items: OutwardEntry[]): void;
  botName(botId: string): string | undefined;
  now?(): number;
}

const OUTCOMES: readonly OutwardOutcome[] = ['done', 'failed', 'undone', 'stopped'];
const isEntry = (x: unknown): x is OutwardEntry => {
  const e = x as Partial<OutwardEntry> | null;
  return !!e && typeof e === 'object' && [e.id, e.threadId, e.botId, e.kind].every((v) => typeof v === 'string') && typeof e.at === 'number'
    && Array.isArray(e.labels) && Array.isArray(e.actions) && OUTCOMES.includes(e.outcome!);
};

export class OutwardRecord {
  private kept: OutwardEntry[] | null = null;
  private waiting = new Map<string, OutwardHold>();
  constructor(private host: RecordHost) {}

  private items(): OutwardEntry[] {
    if (!this.kept) {
      const saved = this.host.load();
      this.kept = Array.isArray(saved) ? saved.filter(isEntry).slice(-RECORD_MAX) : [];
    }
    return this.kept;
  }

  pending(h: OutwardHold): void { this.waiting.set(h.id, h); }

  settled(s: OutwardSettled): void {
    const h = this.waiting.get(s.id);
    if (!h) return;
    this.waiting.delete(s.id);
    const bot = this.host.botName(h.botId);
    const items = this.items();
    items.push({
      id: h.id, at: this.host.now?.() ?? Date.now(), threadId: h.threadId, botId: h.botId, ...(bot ? { bot } : {}),
      kind: h.kind, labels: h.labels, actions: h.actions, outcome: s.outcome,
    });
    if (items.length > RECORD_MAX) items.splice(0, items.length - RECORD_MAX);
    this.host.save(items);
  }

  /** the newest first */
  list(): OutwardEntry[] { return [...this.items()].reverse(); }
}
