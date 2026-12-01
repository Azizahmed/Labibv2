/**
 * What the pool keeps (`<dataDir>/labib-accounts.json`, 0600): each agent's switch and settings, the accounts still
 * named automatically, the account each bot's last turn ran on, and the accounts passed over after a limit error.
 * No secret and no email ever lands here.
 */
import { chmodSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentTuning } from '@appubot/protocol';

export interface AgentState {
  pool: boolean;
  tuning: AgentTuning;
}

interface Stored {
  v: 1;
  agents: Record<string, AgentState>;
  /** accounts named "Account N" by Labib (no name given): their email shows instead, once known */
  autoLabels: string[];
  /** bot id -> the account its last turn ran on */
  lastRun: Record<string, string>;
  /** `<scope>\0<account id>` -> passed over until (ms) */
  skips: Record<string, number>;
}

const empty = (): Stored => ({ v: 1, agents: {}, autoLabels: [], lastRun: {}, skips: {} });

export class AccountsStore {
  private data: Stored;
  private readonly file: string;

  constructor(dataDir: string, private warn: (msg: string) => void) {
    this.file = join(dataDir, 'labib-accounts.json');
    this.data = this.read();
  }

  private read(): Stored {
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<Stored>;
      if (raw?.v !== 1) return empty();
      return { ...empty(), ...raw, v: 1 } as Stored;
    } catch {
      return empty();
    }
  }

  private save(): void {
    try {
      const tmp = `${this.file}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(this.data), { mode: 0o600 });
      renameSync(tmp, this.file);
      chmodSync(this.file, 0o600);
    } catch (e) { this.warn(`accounts: could not save: ${String(e)}`); }
  }

  agent(id: string): AgentState {
    return this.data.agents[id] ?? { pool: false, tuning: {} };
  }
  setAgent(id: string, patch: Partial<AgentState>): AgentState {
    const next = { ...this.agent(id), ...patch };
    this.data.agents[id] = next;
    this.save();
    return next;
  }

  isAutoLabel(accountId: string): boolean { return this.data.autoLabels.includes(accountId); }
  setAutoLabel(accountId: string, auto: boolean): void {
    const has = this.isAutoLabel(accountId);
    if (has === auto) return;
    this.data.autoLabels = auto ? [...this.data.autoLabels, accountId] : this.data.autoLabels.filter((x) => x !== accountId);
    this.save();
  }

  lastRun(botId: string): string | undefined { return this.data.lastRun[botId]; }
  /** true when it changed */
  setLastRun(botId: string, accountId: string): boolean {
    if (this.data.lastRun[botId] === accountId) return false;
    this.data.lastRun[botId] = accountId;
    this.save();
    return true;
  }

  skippedUntil(scope: string, accountId: string, now = Date.now()): number | undefined {
    const at = this.data.skips[`${scope}\u0000${accountId}`];
    return at && at > now ? at : undefined;
  }
  skip(scope: string, accountId: string, until: number): void {
    this.data.skips[`${scope}\u0000${accountId}`] = until;
    // the ones whose wait is over go
    const now = Date.now();
    for (const [k, at] of Object.entries(this.data.skips)) if (at <= now) delete this.data.skips[k];
    this.save();
  }

  /** an account went: everything kept about it goes too */
  forget(accountId: string): void {
    this.data.autoLabels = this.data.autoLabels.filter((x) => x !== accountId);
    for (const [bot, acc] of Object.entries(this.data.lastRun)) if (acc === accountId) delete this.data.lastRun[bot];
    for (const k of Object.keys(this.data.skips)) if (k.endsWith(`\u0000${accountId}`)) delete this.data.skips[k];
    this.save();
  }
}
