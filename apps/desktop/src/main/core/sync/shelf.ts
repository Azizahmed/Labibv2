/**
 * LABIB: the sealed shelf (docs/SYNC-PLAN.md, Phase 4): the newest of the person's secrets, kept by the backend as one
 * text it can't read (labib/server services/sealed.ts). The two copies swap changes only while both are up; this is for
 * when one is gone. A cloud computer woken an hour after the laptop closed finds here the sign-in the laptop renewed
 * last. Without it, it would renew with the one before, which many services answer by ending the sign-in altogether.
 *
 * - `push`: a secret changed here; the shelf gets it a few seconds later (at once after a renewal, `flush`).
 * - `pull`: what another copy put there. Done as Labib starts, before this copy starts answering chats, and before
 *   any sign-in is renewed.
 */
import type { CloudSealed, CloudSealedRequest } from '@appubot/protocol';
import { SEALED_MAX } from '@appubot/protocol';
import { errMsg, type Logger } from '../util';
import type { Keyring } from './keyring';
import type { Op } from './ops';

/** A sign-in was refused while the shelf couldn't be asked whether another copy had renewed it: it isn't known to have ended. */
export class SignInUnsure extends Error {
  constructor() { super('Its sign-in can’t be renewed right now. Labib tries again.'); }
}

/**
 * How long before it runs out a sign-in is renewed. The copy that isn't running things waits until it has: two copies
 * renewing at the same moment is what ends a sign-in whose token changes with each renewal.
 */
export const renewEarly = (s: { runner?: { readonly mine: boolean } }, ms: number): number => (s.runner && !s.runner.mine ? 0 : ms);

/**
 * Renews a sign-in the copies share (`renew` does and saves it; `held` is the refresh token kept now): one another copy
 * renewed meanwhile is taken from the shelf instead, and one renewed here goes there at once. Without a shelf, just `renew`.
 */
export async function renewShared(shelf: Pick<SecretShelf, 'pull' | 'flush'> | undefined, o: { held: () => string | undefined; renew: () => Promise<void>; refused: (e: unknown) => boolean }): Promise<void> {
  if (!shelf) return o.renew();
  const had = o.held();
  const asked = await shelf.pull();
  if (o.held() !== had) return;
  try { await o.renew(); } catch (e) {
    if (!o.refused(e)) throw e;
    // the other copy may have renewed it at the same moment
    const again = await shelf.pull();
    if (o.held() !== had) return;
    if (!asked && !again) throw new SignInUnsure();
    throw e;
  }
  void shelf.flush();
}

const ABOUT = 'shelf';
const PUSH_AFTER_MS = 3_000;
const TRIES = 4;

export interface ShelfOptions {
  /** asks the backend; null: there is no shelf (not signed in, no cloud computer, an older backend) */
  ask: (req: CloudSealedRequest) => Promise<CloudSealed | null>;
  sync: { readonly keyring?: Keyring; sealedOps(): Op[]; peek(ops: readonly Op[]): number };
  log: Logger;
  pushAfterMs?: number;
}

export class SecretShelf {
  private rev = 0;
  /** what is there now is sealed with a key this copy doesn't have: not written over until the copies met */
  private locked = false;
  private met = false;
  private last = '';
  private timer: ReturnType<typeof setTimeout> | null = null;
  private job: Promise<unknown> = Promise.resolve();
  private stopped = false;

  constructor(private o: ShelfOptions) {}

  private queue<T>(fn: () => Promise<T>): Promise<T> {
    const r = this.job.then(fn);
    this.job = r.catch(() => undefined);
    return r;
  }

  /** Newer secrets from the shelf, taken in. False when it couldn't be asked or read: this copy's may not be the newest. */
  pull(timeoutMs = 10_000): Promise<boolean> {
    const done = this.queue(async () => {
      try {
        const r = await this.o.ask({ rev: this.rev });
        if (r) this.take(r);
        return !this.locked;
      } catch (e) {
        this.o.log.warn('sync: the shelf of sealed secrets can’t be asked', errMsg(e));
        return false;
      }
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<boolean>((r) => { timer = setTimeout(() => r(false), timeoutMs); timer.unref?.(); });
    return Promise.race([done, late]).finally(() => clearTimeout(timer));
  }

  private take(r: CloudSealed): void {
    if (r.data === undefined) { this.rev = r.rev; return; }
    let ops: Op[];
    try { ops = JSON.parse(this.o.sync.keyring!.open(r.data, ABOUT)) as Op[]; } catch {
      if (!this.locked) this.o.log.info('sync: the sealed secrets on the shelf wait for their key');
      this.locked = true;
      // once the copies have swapped their keys, one none of them has is lost: written over from then on
      if (this.met) this.rev = r.rev;
      return;
    }
    this.locked = false;
    this.rev = r.rev;
    const n = this.o.sync.peek(ops);
    if (n) this.o.log.info(`sync: ${n} newer secret${n === 1 ? '' : 's'} taken from the shelf`);
  }

  /** This computer became another copy (firstMerge.ts): nothing it knew of the shelf holds any more. */
  restart(): void {
    this.rev = 0;
    this.last = '';
    this.locked = false;
    this.met = false;
    void this.keysMet();
  }

  /** The copies swapped their keys: what waited for one is read now, and what this copy has goes there. */
  async keysMet(): Promise<void> {
    if (this.met && !this.locked) return;
    this.met = true;
    await this.pull();
    this.push();
  }

  /** A secret changed here. */
  push(): void {
    if (this.timer || this.stopped) return;
    this.timer = setTimeout(() => { this.timer = null; void this.flush(); }, this.o.pushAfterMs ?? PUSH_AFTER_MS);
    this.timer.unref?.();
  }

  /** What this copy has goes to the shelf now; whether it is there. */
  flush(): Promise<boolean> {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    return this.queue(async () => {
      try {
        for (let i = 0; i < TRIES; i++) {
          const ops = this.o.sync.sealedOps();
          const text = JSON.stringify(ops);
          if (!ops.length || text === this.last) return true;
          if (this.locked && !this.met) return false;
          const data = this.o.sync.keyring!.seal(text, ABOUT);
          if (data.length > SEALED_MAX) { this.o.log.warn('sync: the secrets are too large for the shelf; they sync only while both computers are on'); return false; }
          const r = await this.o.ask({ rev: this.rev, data });
          if (!r) return false;
          if (r.stored) { this.rev = r.rev; this.last = text; this.locked = false; return true; }
          this.take(r); // another copy wrote meanwhile: its changes in, then again
        }
      } catch (e) { this.o.log.warn('sync: the shelf didn’t take the sealed secrets; trying again with the next change', errMsg(e)); }
      return false;
    });
  }

  /** As Labib quits: what waits goes now (`timeoutMs` at most). */
  async stop(timeoutMs = 2_000): Promise<void> {
    this.stopped = true;
    if (!this.timer) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([this.flush(), new Promise((r) => { timer = setTimeout(r, timeoutMs); })]);
    clearTimeout(timer);
  }
}
