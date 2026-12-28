import type { Config } from './config';
import type { Repo } from './db/repo';
import type { ComputerRow } from './db/tables';
import { UniqueViolation } from './db/table';
import type { Alerts } from './services/alerts';
import type { InviteMailer, KeptMailer, OtpSender, PasswordResetMailer } from './adapters/messaging';
import type { GoogleOAuth } from './adapters/google';
import type { ComputerControl, ComputerProvider } from './adapters/compute/types';
import type { S3Store } from './adapters/store/s3';
import type { PaymentProvider } from './adapters/payment/types';
import type { PhotoProvider } from './adapters/photo/types';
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
  /** who makes the included photos (PHOTO_PROVIDER); null: none are made */
  photo: PhotoProvider | null;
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
  /** where copies of the computers go off their servers (OFFSITE_S3_*); null or unset: nowhere */
  store?: S3Store | null;
  /** the Ed25519 secret relay passes are signed with (null: relay passes are refused as `not_ready`) */
  connectTicketSecret: Uint8Array | null;
  /** how a wait sleeps (tests make it instant) */
  sleep: (ms: number) => Promise<void>;
  /** how the operator panel asks each host for its health (`GET /v1/info`); unset: the global `fetch`. Tests pass a fake. */
  hostFetch?: typeof fetch;
  /** how OpenCode's list of models is read (services/freeModels.ts); unset: the global `fetch`. Tests pass a fake. */
  modelsFetch?: typeof fetch;
  /** notified when a job is queued so the in-process worker can run urgent jobs (like computer.wake) without waiting for the next poll tick */
  onEnqueue?: (kind: string) => void;
}

/**
 * The token a cloud computer authenticates to this backend with (heartbeat, relay pass): `bk_<computer id>.<mac>`, and after
 * a move to another host `bk_<computer id>~<generation>.<mac>`. Each move gives the computer it makes the next generation,
 * and the row says which one counts (`ComputerRow.tokenGen`): the copy a move leaves behind can't speak for it.
 */
export function backendTokenFor(ctx: Ctx, computerId: string, gen = 0): string {
  const who = gen ? `${computerId}~${gen}` : computerId;
  return `bk_${who}.${hmacHex(ctx.config.serverSecret, `backend:${who}`).slice(0, 48)}`;
}
export function readBackendToken(ctx: Ctx, token: string | null): { id: string; gen: number } | null {
  const m = /^bk_(([^.~]+)(?:~([1-9]\d{0,8}))?)\.([0-9a-f]{48})$/.exec(token ?? '');
  if (!m || !safeEqual(hmacHex(ctx.config.serverSecret, `backend:${m[1]}`).slice(0, 48), m[4]!)) return null;
  return { id: m[2]!, gen: Number(m[3] ?? 0) };
}
/** the computer a backend token speaks for; undefined: none, or a copy that isn't it any more (or yet) */
export async function computerFromBackendToken(ctx: Ctx, token: string | null): Promise<ComputerRow | undefined> {
  const t = readBackendToken(ctx, token);
  const c = t ? await ctx.repo.computers.get(t.id) : undefined;
  return c && t!.gen === (c.tokenGen ?? 0) ? c : undefined;
}
/** what apps/headless reads at boot (docs/contracts/backend-api.md, "The computer's side") */
export const computerEnv = (ctx: Ctx, computerId: string, gen = 0): Record<string, string> => ({
  LABIB_CLOUD_CONTROL_TOKEN: controlTokenFor(ctx, computerId), LABIB_CLOUD_BACKEND_URL: ctx.config.publicUrl, LABIB_CLOUD_BACKEND_TOKEN: backendTokenFor(ctx, computerId, gen),
  LABIB_CLOUD_PORT: String(ctx.config.COMPUTER_PORT),
});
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
