import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto';

/**
 * Passwords: scrypt (node:crypto, no native addon), stored as `scrypt$<N>$<r>$<p>$<salt>$<key>` (base64url), so the cost
 * can rise later and old hashes still verify. N=2^15, r=8, p=1 (about 32 MB and a few tens of ms per check).
 */
const N = 2 ** 15, R = 8, P = 1, KEYLEN = 64;
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 256;

const scrypt = (pw: string, salt: Buffer, keylen: number, o: ScryptOptions): Promise<Buffer> =>
  new Promise((res, rej) => scryptCb(pw.normalize('NFKC'), salt, keylen, o, (e, k) => (e ? rej(e) : res(k))));
const opts = (n: number, r: number, p: number): ScryptOptions => ({ N: n, r, p, maxmem: 256 * n * r + 1024 * 1024 });

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, KEYLEN, opts(N, R, P));
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const m = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([A-Za-z0-9_-]+)\$([A-Za-z0-9_-]+)$/.exec(stored);
  if (!m) return false;
  const [n, r, p] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (n > 2 ** 20 || r > 32 || p > 16) return false;
  const want = Buffer.from(m[5]!, 'base64url');
  const got = await scrypt(pw, Buffer.from(m[4]!, 'base64url'), want.length, opts(n, r, p));
  return got.length === want.length && timingSafeEqual(got, want);
}

/** a hash of nothing anyone knows: an email with no password is checked against it, so both answers take as long */
let dummy: Promise<string> | null = null;
export const dummyHash = (): Promise<string> => (dummy ??= hashPassword(randomBytes(24).toString('base64url')));

/**
 * The most common passwords in public breach lists (offline: no address leaves this server). Not a breach corpus: it only
 * stops the guesses an attacker tries first.
 */
const COMMON = new Set([
  '1234567890', '12345678910', '0123456789', '1111111111', '0000000000', '1234512345', '1q2w3e4r5t', 'qwertyuiop', 'qwerty1234',
  'qwerty123456', 'password12', 'password123', 'password1234', 'passw0rd123', 'iloveyou12', 'abcdefghij', 'abc1234567', 'abcd123456',
  'asdfghjkl1', 'asdfghjkl;', 'zxcvbnm123', 'letmein123', 'welcome123', 'admin12345', 'administrator', 'football12', 'princess12',
  'sunshine12', 'superman12', 'starwars12', 'whatever12', 'trustno1trustno1', 'changeme12', 'q1w2e3r4t5', '9876543210', '1122334455',
  '1234554321', 'aaaaaaaaaa', 'qazwsxedc1', 'qazwsxedcrfv', '1qaz2wsx3edc', 'pakistan123', 'india12345', 'saudiarabia', 'ksa1234567',
  'riyadh1234', 'labib12345', 'labibcloud', 'appubot123', 'mohammed12', 'abdullah12',
]);

/** why a password won't do (null: it will): too short or long, a common one, or the email itself */
export function passwordProblem(pw: string, email: string): 'short' | 'long' | 'common' | null {
  if (pw.length < PASSWORD_MIN) return 'short';
  if (pw.length > PASSWORD_MAX) return 'long';
  const low = pw.toLowerCase();
  const local = email.toLowerCase().split('@')[0] ?? '';
  if (COMMON.has(low) || low === email.toLowerCase() || (local.length >= 4 && low.startsWith(local) && low.length - local.length < 4) || /^(.)\1+$/.test(pw)) return 'common';
  return null;
}
