import type { Config } from './config';
import type { Repo } from './db/repo';
import { UniqueViolation } from './db/table';
import type { Alerts } from './services/alerts';
import type { InviteMailer, KeptMailer, OtpSender, PasswordResetMailer } from './adapters/messaging';
import type { GoogleOAuth } from './adapters/google';
import type { ComputerControl, ComputerProvider } from './adapters/compute/types';
import type { PaymentProvider } from './adapters/payment/types';
import type { LiveProvider, SpeechProvider } from './adapters/speech/types';
import { hmacHex, newId, safeEqual, sleep, type Clock } from './util';

/** everything the services share: configuration, the repository, the adapters and the clock */
export interface Ctx {
  config: Config;
  repo: Repo;
  payments: PaymentProvider;
  compute: ComputerProvider;
  control: ComputerControl;
  /** who reads replies aloud (SPEECH_PROVIDER); null: no speech, replies stay text */
  speech: SpeechProvider | null;
  /** who a live call talks with, speech to speech (the same SPEECH_PROVIDER); null or unset: no live calls */
  live?: LiveProvider | null;
  messenger: OtpSender & InviteMailer;
  /** the password-reset email (with no email service, the reset page points to support) */
  resetMailer: PasswordResetMailer;
  /** the emails before a kept computer is deleted (with no email service, nothing is sent) */
  keptMailer: KeptMailer;
  /** Sign in with Google, when GOOGLE_CLIENT_ID and _SECRET are set */
  google: GoogleOAuth | null;
  clock: Clock;
  log: (line: string) => void;
  /** tells the operators that something is broken; never throws (services/alerts.ts) */
  alerts: Alerts;
  /** the Ed25519 secret relay passes are signed with (null: relay passes are refused as `not_ready`) */
  connectTicketSecret: Uint8Array | null;
  /** how a wait sleeps (tests make it instant) */
  sleep: (ms: number) => Promise<void>;
  /** how the operator panel asks each host for its health (`GET /v1/info`); unset: the global `fetch`. Tests pass a fake. */
  hostFetch?: typeof fetch;
  /** notified when a job is queued so the in-process worker can run urgent jobs (like computer.wake) without waiting for the next poll tick */
  onEnqueue?: (kind: string) => void;
}

/** the token a cloud computer authenticates to this backend with (heartbeat, relay pass): `bk_<computer id>.<mac>` */
export function backendTokenFor(ctx: Ctx, computerId: string): string {
  return `bk_${computerId}.${hmacHex(ctx.config.serverSecret, `backend:${computerId}`).slice(0, 48)}`;
}
export function computerIdFromBackendToken(ctx: Ctx, token: string): string | null {
  const m = /^bk_([^.]+)\.([0-9a-f]{48})$/.exec(token);
  if (!m) return null;
  return safeEqual(hmacHex(ctx.config.serverSecret, `backend:${m[1]}`).slice(0, 48), m[2]!) ? m[1]! : null;
}
/** the token this backend sends a computer's control API */
export const controlTokenFor = (ctx: Ctx, computerId: string): string => `ctl_${hmacHex(ctx.config.serverSecret, `control:${computerId}`).slice(0, 48)}`;

/**
 * Put a job on the queue. With a `key`, one live job per key: a second one while the first is queued or running is dropped
 * (returns false); a finished one with that key is replaced.
 */
export async function enqueue(ctx: Ctx, kind: string, payload: Record<string, unknown>, o: { key?: string; runAt?: number; /** a finished job with this key is replaced (default); false: it stays and blocks */ replaceDone?: boolean } = {}): Promise<boolean> {
  const now = ctx.clock();
  if (o.key && o.replaceDone !== false) await ctx.repo.jobs.deleteWhere({ key: o.key, status: { in: ['done', 'failed'] } });
  try {
    await ctx.repo.jobs.insert({ id: newId('job'), key: o.key ?? null, kind, payload, runAt: o.runAt ?? now, attempts: 0, status: 'queued', lastError: null, createdAt: now, lockedUntil: null });
    ctx.onEnqueue?.(kind);
    return true;
  } catch (e) {
    if (e instanceof UniqueViolation) return false;
    throw e;
  }
}

export { sleep };
