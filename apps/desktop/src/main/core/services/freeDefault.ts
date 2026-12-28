/**
 * LABIB: which free model of OpenCode's people start on (docs/FEEDBACK.md 2026-12-28, item 9). The owner picks a first
 * and a second in the admin panel, and every computer, a person's own and a cloud one alike, reads them from the backend
 * (`GET /v1/free-models`: no sign-in, and nothing about the person or the computer goes with it): as Labib starts, then
 * every few hours. The last good answer is kept in `free-models.json` for when there is no internet; an answer that names
 * anything but a free model of OpenCode's is dropped whole, and with no answer at all the built-in list holds
 * (protocol `freeModelsBuiltIn.ts`). `ChatService` puts the chats Labib picked for on the new choice at their next turn.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { freeModelsPreferred, readFreeModelChoices, setFreeModelChoices } from '@appubot/protocol';
import { systemDirOf, type CoreCtx } from '../context';
import { writeFileAtomic } from '../store';
import { errMsg } from '../util';

export const FREE_DEFAULT_EVERY_MS = 6 * 60 * 60_000;
/** the wait after a read that failed */
export const FREE_DEFAULT_RETRY_MS = 15 * 60_000;
const TIMEOUT_MS = 10_000;
/** the answer is two names: anything longer isn't it */
const ANSWER_MAX = 4_000;
/** what Labib put chats on before it noted its picks (`Thread.freePick`) */
const OLD_DEFAULT = 'opencode/big-pickle';

interface Saved { first?: string | null; second?: string | null; /** the older chats were gone through (`noteOldPicks`) */ notedAt?: number }

export class FreeDefaultService {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private readonly file: string;
  private saved: Saved = {};

  constructor(private ctx: CoreCtx) {
    this.file = join(systemDirOf(ctx.paths), 'free-models.json');
    try { this.saved = (JSON.parse(readFileSync(this.file, 'utf8')) as Saved | null) ?? {}; } catch { /* never read yet */ }
    setFreeModelChoices(readFreeModelChoices(this.saved) ?? []);
  }

  /** `net` false: what is kept here holds and nobody is asked (tests) */
  start(o: { net: boolean }): void {
    this.stopped = false;
    this.noteOldPicks();
    if (o.net) void this.round();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private async round(): Promise<void> {
    const ok = await this.refresh();
    if (this.stopped) return;
    this.timer = setTimeout(() => void this.round(), ok ? FREE_DEFAULT_EVERY_MS : FREE_DEFAULT_RETRY_MS);
    this.timer.unref?.();
  }

  /** Read the owner's choice; false when there was no answer to trust, and what was known stays. */
  async refresh(): Promise<boolean> {
    try {
      const { cloud, cloudFetch, fetch: f } = this.ctx.deps;
      const base = (cloud?.backendUrl || this.ctx.s.cloudAccount.backendUrl).replace(/\/+$/, '');
      const res = await (cloudFetch ?? f ?? fetch)(`${base}/v1/free-models`, { headers: { accept: 'application/json' }, credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new Error(`the backend answered ${res.status}`);
      const text = await res.text();
      const picks = text.length > ANSWER_MAX ? null : readFreeModelChoices(JSON.parse(text));
      if (!picks) throw new Error('the answer names something that is not a free model');
      const before = freeModelsPreferred().join(' ');
      setFreeModelChoices(picks);
      const next = { first: picks[0] ?? null, second: picks[1] ?? null };
      if (this.saved.first !== next.first || this.saved.second !== next.second) this.save(next);
      const now = freeModelsPreferred().join(' ');
      if (now !== before) this.ctx.log.info(`free models: chats start on ${now}`);
      return true;
    } catch (e) {
      this.ctx.log.info('free models: the choice could not be read; the last one stays', errMsg(e));
      return false;
    }
  }

  private save(next: Saved): void {
    this.saved = { ...this.saved, ...next };
    try { writeFileAtomic(this.file, JSON.stringify(this.saved)); } catch (e) { this.ctx.log.warn('free models: saving the choice failed', errMsg(e)); }
  }

  /**
   * Once per computer: the chats from before Labib noted its picks. Nothing in them says who chose the model, so only
   * Big Pickle counts as Labib's (it was the default), and only where the agent itself has no model picked. Another free
   * model there may be a person's choice, and stays.
   */
  private noteOldPicks(): void {
    if (this.saved.notedAt) return;
    const s = this.ctx.s;
    let n = 0;
    for (const t of s.threads.list({ limit: 100_000 })) {
      if (t.freePick || t.modelId !== OLD_DEFAULT || s.bots.get(t.botId)?.modelId) continue;
      s.threads.update(t.id, { freePick: OLD_DEFAULT }, false);
      n++;
    }
    this.save({ notedAt: Date.now() });
    if (n) this.ctx.log.info(`free models: ${n} chats were on ${OLD_DEFAULT} by Labib's pick, and follow the choice from now on`);
  }
}
