/**
 * "Send to my Labib apps": the messages between the extension, the backend and the person's apps.
 *
 * 1. The extension makes a PKCE pair and a one-time X25519 key pair, and posts `{ identifier, challenge, publicKey,
 *    device }`. The answer is the same whether or not the address has an account: an id and when it expires.
 * 2. The backend holds the request for the apps signed in to that account. They show the device and the confirmation code
 *    (`confirmationCode`, worked out on each side from the challenge and the key, so the backend can't show one code and
 *    pass on another key by accident; the person compares the two).
 * 3. An app approves. A computer approving can hand over a pairing with it, sealed for the extension's key (./seal.ts):
 *    the backend carries it and can't read it.
 * 4. The extension redeems the request with its verifier, once: a session, and the sealed pairing when there is one.
 *
 * `connect` is the same without a new session: the extension is signed in already (by the website or an email code) and
 * asks the account's computers for a pairing.
 */
import { sha256 } from '@noble/hashes/sha2.js';
import { z } from 'zod';
import { toB64url, utf8 } from './bytes';

/** how long a request waits for an answer */
export const REQUEST_TTL_MS = 3 * 60_000;
/** how long an approved request waits for the extension to take it */
export const REDEEM_TTL_MS = 2 * 60_000;
/** the longest one poll is held open */
export const MAX_WAIT_S = 25;

const B64_32 = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const Line = (max: number) => z.string().trim().min(1).max(max).regex(/^[^\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]*$/);

export const RequestDeviceSchema = z.object({
  /** "Chrome on Windows" */
  name: Line(80),
  platform: z.string().max(20).default('web'),
  /** "Chrome 146" */
  browser: Line(60).optional(),
  os: Line(60).optional(),
});
export type RequestDevice = z.infer<typeof RequestDeviceSchema>;

export const RequestKind = z.enum(['sign-in', 'connect']);
export type RequestKind = z.infer<typeof RequestKind>;

export const CreateRequestSchema = z.object({ identifier: z.string().min(3).max(254), challenge: B64_32, publicKey: B64_32, device: RequestDeviceSchema });
export const CreateConnectSchema = CreateRequestSchema.omit({ identifier: true });
export const CreatedRequestSchema = z.object({ id: z.string(), expiresAt: z.number(), ttlSeconds: z.number() });
export type CreatedRequest = z.infer<typeof CreatedRequestSchema>;

/**
 * `waiting` also covers a request nobody has an account for and one the person refused: saying "refused" would tell
 * whoever asked that the address has an account.
 */
export const RequestStatus = z.enum(['waiting', 'approved', 'refused', 'ended']);
export const PollRequestSchema = z.object({ id: z.string().min(8).max(80), wait: z.number().int().min(0).max(MAX_WAIT_S).default(0) });
export const PolledRequestSchema = z.object({ status: RequestStatus, expiresAt: z.number() });

export const RedeemRequestSchema = z.object({ id: z.string().min(8).max(80), verifier: z.string().min(43).max(128) });
export const RedeemedSchema = z.object({
  /** none for a `connect` request: the extension has a session already */
  token: z.string().optional(),
  session: z.unknown().optional(),
  sealed: z.string().nullable(),
});
export type Redeemed = z.infer<typeof RedeemedSchema>;

/** what an app sees of a request (the code is worked out by the app, not sent) */
export const PendingRequestSchema = z.object({
  id: z.string(), kind: RequestKind, challenge: B64_32, publicKey: B64_32, device: RequestDeviceSchema, createdAt: z.number(), expiresAt: z.number(),
});
export type PendingRequest = z.infer<typeof PendingRequestSchema>;
export const PendingListSchema = z.object({ items: z.array(PendingRequestSchema), rev: z.string() });
export type PendingList = z.infer<typeof PendingListSchema>;
/** `rev`: the list the app holds; with `wait` the answer comes when it changes */
export const PendingQuerySchema = z.object({ rev: z.string().max(80).optional(), wait: z.number().int().min(0).max(MAX_WAIT_S).default(0) });

export const AnswerRequestSchema = z.object({ id: z.string().min(8).max(80), approve: z.boolean(), sealed: z.string().max(8000).optional() });

/** The six digits both screens show, from what the extension sent. */
export function confirmationCode(r: { challenge: string; publicKey: string }): string {
  const h = sha256(utf8(`labib-app-request-v1\n${r.challenge}\n${r.publicKey}`));
  const n = ((h[0]! << 24) | (h[1]! << 16) | (h[2]! << 8) | h[3]!) >>> 0;
  return String(n % 1_000_000).padStart(6, '0');
}
/** "123 456" */
export const spacedCode = (code: string): string => `${code.slice(0, 3)} ${code.slice(3)}`;

export function newVerifier(): { verifier: string; challenge: string } {
  const verifier = toB64url(crypto.getRandomValues(new Uint8Array(32)));
  return { verifier, challenge: toB64url(sha256(utf8(verifier))) };
}
