/**
 * LABIB: the person's phones that connected themselves to the cloud computer through this one (handlers.ts: a paired
 * phone's `cloudAccount.pairPhone`), and which cloud device each was given. A phone removed here is removed there too,
 * now or as soon as the cloud can be reached: kept on disk until then. One the person removed there is removed here.
 */
import { readFileSync } from 'node:fs';
import { writeFileAtomic } from '../store';
import { errMsg } from '../util';

export const PHONE_REMOVE_RETRY_MS = 60_000;

interface KeptPhone {
  /** the phone as it paired with this computer (its identity, which it keeps when it pairs again) */
  here: string;
  /** the id it pairs as with the cloud computer */
  there: string;
  account: string;
  /** removed here, not yet there: stays so even if the same phone pairs here again */
  gone?: true;
}

export class CloudPhones {
  private list: KeptPhone[] = [];
  private running: Promise<void> | null = null;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;

  constructor(private o: {
    file: string;
    /** the phones paired with this computer now */
    paired: () => string[];
    /** the account signed in, or null */
    account: () => string | null;
    remove: (there: string) => Promise<unknown>;
    /** remove the phone from this computer */
    forget: (here: string) => void;
    warn: (message: string, detail: string) => void;
  }) {
    try {
      const f = JSON.parse(readFileSync(o.file, 'utf8')) as { phones?: KeptPhone[] };
      this.list = (f.phones ?? []).filter((p) => typeof p.here === 'string' && typeof p.there === 'string' && typeof p.account === 'string');
    } catch { /* none yet */ }
  }

  /** the cloud device this phone was given before, under the account signed in */
  idFor(here: string): string | undefined {
    const account = this.o.account();
    return this.list.find((p) => !p.gone && p.here === here && p.account === account)?.there;
  }

  /** kept before the cloud is asked, so an answer that is lost still leaves something to remove */
  keep(here: string, there: string): void {
    const account = this.o.account();
    if (account === null || this.idFor(here) === there) return;
    this.list.push({ here, there, account });
    this.save();
  }

  /** the person removed these at the cloud: they go here too */
  removedThere(ids: readonly string[]): void {
    const account = this.o.account();
    for (const p of this.list.filter((x) => !x.gone && x.account === account && ids.includes(x.there))) {
      this.o.forget(p.here);
      this.list = this.list.filter((x) => x !== p);
      this.save();
    }
  }

  /** remove at the cloud what was removed here; asked again in a minute while the cloud can't be reached */
  sync(): Promise<void> {
    if (this.running) { this.again = true; return this.running; }
    this.running = (async () => {
      do { this.again = false; await this.pass(); } while (this.again && !this.stopped);
    })().finally(() => { this.running = null; });
    return this.running;
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private async pass(): Promise<void> {
    if (this.stopped || !this.list.length) return;
    const paired = new Set(this.o.paired());
    let marked = false;
    for (const p of this.list) if (!p.gone && !paired.has(p.here)) { p.gone = true; marked = true; }
    if (marked) this.save();
    let failed = false;
    // another account's wait for that account to sign in again
    for (const p of this.list.filter((x) => x.gone && x.account === this.o.account())) {
      try {
        await this.o.remove(p.there);
        this.list = this.list.filter((x) => x !== p);
        this.save();
      } catch (e) {
        failed = true;
        this.o.warn('cloud: a removed phone couldn’t be removed from the cloud computer yet', errMsg(e));
      }
    }
    if (failed && !this.timer && !this.stopped) {
      this.timer = setTimeout(() => { this.timer = null; void this.sync(); }, PHONE_REMOVE_RETRY_MS);
      this.timer.unref?.();
    }
  }

  private save(): void {
    try { writeFileAtomic(this.o.file, JSON.stringify({ phones: this.list }), 0o600); } catch (e) { this.o.warn('cloud: keeping the connected phones failed', errMsg(e)); }
  }
}
