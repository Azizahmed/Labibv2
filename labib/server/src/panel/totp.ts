import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { safeEqual } from '../util';

/**
 * The operator panel's second sign-in step: a time-based one-time code (RFC 6238: HMAC-SHA1, 6 digits, 30 seconds), the
 * kind every authenticator app makes. Nothing is fetched and no service is asked: the secret is made here, shown once at
 * enrolment (`admin/panelEnrol.ts`) and kept encrypted in the database.
 */
export const TOTP_STEP_MS = 30_000;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(b: Uint8Array): string {
  let bits = 0, value = 0, out = '';
  for (const byte of b) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s: string): Buffer {
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of s.toUpperCase().replace(/[\s=-]/g, '')) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('not base32');
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

/** a new secret: 160 bits, base32 (what authenticator apps take) */
export const newTotpSecret = (): string => base32Encode(randomBytes(20));

/** the code of one 30-second step */
export function totpAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const o = mac[mac.length - 1]! & 15;
  const n = ((mac[o]! & 127) << 24) | (mac[o + 1]! << 16) | (mac[o + 2]! << 8) | mac[o + 3]!;
  return String(n % 1_000_000).padStart(6, '0');
}

/**
 * The step a code belongs to, or null when it is wrong: this step, the one before or the one after (a phone's clock is
 * rarely exact). A step at or before `lastStep` is refused, so a code seen over a shoulder can't be used again.
 */
export function totpStep(secret: string, code: string, now: number, lastStep = -1): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const cur = Math.floor(now / TOTP_STEP_MS);
  let found: number | null = null;
  // every candidate is compared, so the time taken doesn't say which one matched
  for (const step of [cur - 1, cur, cur + 1]) if (safeEqual(totpAt(secret, step), code) && step > lastStep && found === null) found = step;
  return found;
}

/** what the authenticator app scans or is given: `otpauth://totp/Labib:<email>?secret=…&issuer=Labib` */
export const otpauthUri = (email: string, secret: string, issuer = 'Labib'): string =>
  `otpauth://totp/${encodeURIComponent(`${issuer}:${email}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

/* the secret at rest: AES-256-GCM under a key derived from SERVER_SECRET, so a copy of the database alone makes no codes */
const keyOf = (serverSecret: string): Buffer => createHash('sha256').update(`panel-totp:${serverSecret}`).digest();
export function sealSecret(serverSecret: string, secret: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keyOf(serverSecret), iv);
  const body = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return `v1.${iv.toString('base64url')}.${body.toString('base64url')}.${c.getAuthTag().toString('base64url')}`;
}
/** null: sealed under another SERVER_SECRET (it was rotated), or not ours */
export function openSecret(serverSecret: string, sealed: string): string | null {
  const [v, iv, body, tag] = sealed.split('.');
  if (v !== 'v1' || !iv || !body || !tag) return null;
  try {
    const d = createDecipheriv('aes-256-gcm', keyOf(serverSecret), Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(body, 'base64url')), d.final()]).toString('utf8');
  } catch { return null; }
}
