/**
 * Wake on join (docs/PLAN.md, 5.4). A phone joins a room and no computer is in it: if that room is a cloud computer's,
 * and it is paused, the backend should start it, so that the phone's next try finds it. The relay can't tell what a room
 * is (it only ever sees a key's fingerprint); the backend can, because the computer's own call for a relay pass told it
 * (`POST /v1/connect/ticket` with its backend token, kept as room -> computer). So the relay asks:
 *
 *   POST {BACKEND_URL}/v1/relay/wake   Authorization: Bearer {BACKEND_TOKEN}   { "room": "<26 chars>" }
 *   200 { ok, state, woke }            the computer is awake, waking, or was just told to wake
 *   404                                no computer has that room (a desktop's room: nothing to wake)
 *   409 { error: { code } }            the computer may not run (on hold, ended, suspended, still being made)
 *
 * The call never holds up the phone's join and its failure never reaches it: the join is answered `no_host` either way.
 * A room is asked about at most once per cooldown (a phone that retries every few seconds doesn't make the backend
 * count wakes), a room the backend doesn't know is left alone for much longer (anyone can join a made-up room), and
 * only a few calls are in flight at once.
 */

export type WakeResult = 'woken' | 'awake' | 'unknown' | 'refused' | 'error' | 'skipped';

export interface Waker {
  /** Ask for the room's computer to be woken. Resolves (never rejects) with what came of it. */
  wake(room: string): Promise<WakeResult>;
}

export interface HttpWakerOptions {
  url: string;
  token: string;
  cooldownMs: number;
  unknownMs: number;
  timeoutMs: number;
  concurrency: number;
  fetch?: typeof fetch;
  now?: () => number;
  log?: (line: string) => void;
}

/** the most rooms remembered (a flood of made-up rooms can't grow it without end) */
const REMEMBER_MAX = 20_000;
/** after a failed call (the backend down), try the same room again no sooner than this */
const ERROR_RETRY_MS = 5_000;

export class HttpWaker implements Waker {
  private until = new Map<string, number>();
  private inflight = 0;
  /** every call made, for the stats */
  calls = 0;
  private fetchFn: typeof fetch;
  private now: () => number;

  constructor(private o: HttpWakerOptions) {
    this.fetchFn = o.fetch ?? fetch;
    this.now = o.now ?? Date.now;
  }

  private remember(room: string, until: number): void {
    // oldest first: a Map keeps insertion order, so the first key is the oldest
    this.until.delete(room);
    this.until.set(room, until);
    while (this.until.size > REMEMBER_MAX) this.until.delete(this.until.keys().next().value as string);
  }

  async wake(room: string): Promise<WakeResult> {
    const t = this.now();
    if ((this.until.get(room) ?? 0) > t) return 'skipped';
    if (this.inflight >= this.o.concurrency) return 'skipped';
    this.remember(room, t + this.o.cooldownMs);
    this.inflight += 1;
    this.calls += 1;
    try {
      const res = await this.fetchFn(`${this.o.url}/v1/relay/wake`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${this.o.token}` },
        body: JSON.stringify({ room }),
        signal: AbortSignal.timeout(this.o.timeoutMs),
      });
      if (res.status === 404) { this.remember(room, this.now() + this.o.unknownMs); await res.body?.cancel().catch(() => undefined); return 'unknown'; }
      if (res.status === 409) { await res.body?.cancel().catch(() => undefined); return 'refused'; }
      if (!res.ok) {
        this.o.log?.(`wake: the backend answered ${res.status}`);
        this.remember(room, this.now() + Math.min(ERROR_RETRY_MS, this.o.cooldownMs));
        await res.body?.cancel().catch(() => undefined);
        return 'error';
      }
      const j = (await res.json().catch(() => null)) as { woke?: unknown } | null;
      return j?.woke === true ? 'woken' : 'awake';
    } catch (e) {
      this.o.log?.(`wake: ${e instanceof Error ? e.message : String(e)}`);
      this.remember(room, this.now() + Math.min(ERROR_RETRY_MS, this.o.cooldownMs));
      return 'error';
    } finally {
      this.inflight -= 1;
    }
  }
}
