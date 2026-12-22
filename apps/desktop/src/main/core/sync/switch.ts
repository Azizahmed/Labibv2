/**
 * LABIB: whether this copy syncs at all (docs/SYNC-PLAN.md, Phase 6). The account says so: a person's computer reads it
 * with their account (`CloudAccount.sync`), the cloud computer with its heartbeat's answer. Heard once, it is kept
 * (`sync/on.json`) and Labib starts with it from then on, whatever is said later, signed out too: the copies hold the same
 * agents by then, and apart each would run every routine of its own accord.
 *
 * Labib is running when it is first heard, so sync begins there and then (`begin`, app.ts), at a moment nobody works
 * here: a turn or a run under way was begun without the marks that say which copy carries it.
 *
 * `LABIB_SYNC=1` has it on without the account's word (tests), `LABIB_SYNC=0` keeps it off whatever was heard.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { systemDirOf, type CoreCtx } from '../context';
import { writeFileAtomic } from '../store';
import { errMsg } from '../util';
import { SYNC_DIR } from './syncOps';

const LOOK_AGAIN_MS = 30_000;

/** Someone or something works here now: an agent's turn, a group's, or a workflow run. */
export function atWork({ s }: Pick<CoreCtx, 's'>): boolean {
  return s.threads.list({ limit: 100_000 }).some((t) => t.status !== 'idle') || s.groups.list().some((g) => g.working.length > 0) || s.workflows.busy
    || !!s.learning?.activity?.().running; // it writes what it learned when it ends
}

export class SyncSwitch {
  private readonly file: string;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;

  /** `begin`: makes everything sync needs, in a Labib that already runs */
  constructor(private ctx: CoreCtx, private begin: () => void, private lookAgainMs = LOOK_AGAIN_MS) {
    this.file = join(ctx.paths.dataDir, SYNC_DIR, 'on.json');
  }

  /** On a person's computer their Personal workspace alone: the others share its account, not its data, and must never mix. */
  private get may(): boolean {
    const { deps, paths } = this.ctx;
    return process.env.LABIB_SYNC !== '0' && (!!deps.cloud || systemDirOf(paths) === paths.dataDir);
  }

  /** Labib starts with sync */
  get on(): boolean { return this.may && (process.env.LABIB_SYNC === '1' || existsSync(this.file)); }

  /** What the account service says of this account. Only its yes changes anything. */
  said(sync: boolean | undefined): void {
    if (!sync || this.stopped || this.ctx.s.sync || !this.may || this.timer || existsSync(this.file)) return;
    if (atWork(this.ctx)) {
      this.timer = setTimeout(() => { this.timer = null; this.said(true); }, this.lookAgainMs);
      this.timer.unref?.();
      return;
    }
    try {
      mkdirSync(join(this.ctx.paths.dataDir, SYNC_DIR), { recursive: true });
      writeFileAtomic(this.file, JSON.stringify({ at: Date.now() }), 0o600);
    } catch (e) { this.ctx.log.warn('sync: could not note that it is on; trying again', errMsg(e)); return; }
    this.ctx.log.info('sync: the account has one synced Labib; beginning');
    try { this.begin(); } catch (e) { this.ctx.log.error('sync: could not begin; it does as Labib next starts', errMsg(e)); }
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
