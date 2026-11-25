import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** time as the whole server sees it, so tests move it (ms since the epoch) */
export type Clock = () => number;
export const systemClock: Clock = () => Date.now();

export const DAY = 86_400_000;
export const MINUTE = 60_000;

export const b64url = (b: Buffer | Uint8Array): string => Buffer.from(b).toString('base64url');
export const sha256hex = (s: string): string => createHash('sha256').update(s).digest('hex');
export const sha256b64url = (s: string): string => createHash('sha256').update(s).digest('base64url');
export const hmacHex = (key: string, data: string): string => createHmac('sha256', key).update(data).digest('hex');

/** a random id with a readable prefix: `acc_k3j...` */
export function newId(prefix: string, bytes = 9): string {
  return `${prefix}_${randomBytes(bytes).toString('base64url')}`;
}
/** a secret token (sessions, grants): the prefix says what it is, the rest is 256 bits */
export function newToken(prefix: string): string {
  return `${prefix}_${randomBytes(32).toString('base64url')}`;
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** a 6 digit code, uniformly */
export function newOtpCode(): string {
  const n = randomBytes(4).readUInt32BE(0) % 1_000_000;
  return String(n).padStart(6, '0');
}

export const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

export function errMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** a signed, expiring, stateless token: `<base64url(json)>.<hmac>` (portal links, invite links) */
export function signPayload(secret: string, payload: Record<string, unknown>): string {
  const body = b64url(Buffer.from(JSON.stringify(payload)));
  return `${body}.${hmacHex(secret, body)}`;
}
export function openPayload<T extends Record<string, unknown>>(secret: string, token: string): T | null {
  const [body, sig] = token.split('.');
  if (!body || !sig || !safeEqual(hmacHex(secret, body), sig)) return null;
  try { return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T; } catch { return null; }
}
