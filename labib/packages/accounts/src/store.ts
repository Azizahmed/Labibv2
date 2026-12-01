/**
 * What the pool keeps (`<dataDir>/labib-accounts.json`, 0600): each agent's switch and settings, the accounts still
 * named automatically, the account each bot's last turn ran on, the accounts passed over after a limit error, and on a
 * team's computer whose member each account is and the admins' one-time note.
 * No secret and no email ever lands here.
 */
import { chmodSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AccountsNotice, AgentTuning } from '@appubot/protocol';

export interface AgentState {
  pool: boolean;
  tuning: AgentTuning;
}

interface Stored {
  v: 1;
  /** `<agent>` for the computer's own (its tuning, and the pool off a team's computer); `<scope>\0<agent>` a member's pool */
  agents: Record<string, AgentState>;
  /** accounts named "Account N" by Labib (no name given): their email shows instead, once known */
  autoLabels: string[];
  /** bot id -> the account its last turn ran on */
  lastRun: Record<string, string>;
  /** `<scope>\0<account id>` -> passed over until (ms) */
  skips: Record<string, number>;
  /** a team's computer: account (profile) id -> the member whose own it is; an account not here is nobody's there */
  owners: Record<string, string>;
  /** the admins' one-time notes: when each began, and whether an admin closed it */
  notices: Partial<Record<AccountsNotice, { at: number; dismissed?: number }>>;
  /** when the profiles made before accounts had owners were given to their members (once) */
  ownersAt?: number;
  /** `<scope>\0<agent>` -> the name a member gave their own default sign-in (the computer's own is the agent's `profileName`) */
  names: Record<string, string>;
}

const empty = (): Stored => ({ v: 1, agents: {}, autoLabels: [], lastRun: {}, skips: {}, owners: {}, notices: {}, names: {} });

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

  /** `scope` '' (the computer's own) keeps the agent's own key; a member's pool switch is theirs */
  agent(id: string, scope = ''): AgentState {
    const own = this.data.agents[id] ?? { pool: false, tuning: {} };
    if (!scope) return own;
    // a member's switch is their own; the agent's settings (Claude Code's cache) stay the computer's
    return { pool: this.data.agents[`${scope}\u0000${id}`]?.pool ?? false, tuning: own.tuning };
  }
  setAgent(id: string, patch: Partial<AgentState>, scope = ''): AgentState {
    if (scope && patch.pool !== undefined) {
      const key = `${scope}\u0000${id}`;
      this.data.agents[key] = { pool: patch.pool, tuning: {} };
      this.save();
      return this.agent(id, scope);
    }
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

  /** the member whose own account it is (a team's computer), none for the computer's own */
  ownerOf(accountId: string): string | undefined { return this.data.owners[accountId]; }
  setOwner(accountId: string, memberId: string): void {
    if (this.data.owners[accountId] === memberId) return;
    this.data.owners[accountId] = memberId;
    this.save();
  }

  ownersSettled(): boolean { return !!this.data.ownersAt; }
  settleOwners(now = Date.now()): void { this.data.ownersAt = now; this.save(); }

  /** a member's name for their own default sign-in */
  defaultName(scope: string, agent: string): string | undefined { return this.data.names[`${scope}\u0000${agent}`]; }
  setDefaultName(scope: string, agent: string, name: string): void { this.data.names[`${scope}\u0000${agent}`] = name; this.save(); }

  notice(n: AccountsNotice): { at: number; dismissed?: number } | undefined { return this.data.notices[n]; }
  /** true the first time only: a note an admin already saw (or closed) never comes back */
  raiseNotice(n: AccountsNotice, now = Date.now()): boolean {
    if (this.data.notices[n]) return false;
    this.data.notices[n] = { at: now };
    this.save();
    return true;
  }
  dismissNotice(n: AccountsNotice, now = Date.now()): void {
    const cur = this.data.notices[n];
    if (!cur || cur.dismissed) return;
    this.data.notices[n] = { ...cur, dismissed: now };
    this.save();
  }

  /** an account went: everything kept about it goes too */
  forget(accountId: string): void {
    this.data.autoLabels = this.data.autoLabels.filter((x) => x !== accountId);
    for (const [bot, acc] of Object.entries(this.data.lastRun)) if (acc === accountId) delete this.data.lastRun[bot];
    for (const k of Object.keys(this.data.skips)) if (k.endsWith(`\u0000${accountId}`)) delete this.data.skips[k];
    delete this.data.owners[accountId];
    this.save();
  }
}
