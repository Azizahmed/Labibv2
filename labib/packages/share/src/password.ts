/**
 * A link's password (feedback 2026-12-29 #3): the person chooses it, whoever opens the link types it, and the computer keeps
 * only a salted scrypt hash of it (`shares.json`), never the password, in any file, log or answer.
 *
 * Read the same however it was typed: compatibility forms joined (NFKC), the spaces around it dropped, and Arabic digits
 * as Latin ones, since one person writes ١٢٣ where another writes 123.
 */
import { randomBytes, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { SHARE_LIMITS } from '@appubot/protocol';

export interface KeptPassword { salt: string; hash: string }

const KEY_BYTES = 32;
const COST = { N: 16384, r: 8, p: 1 } as const;
/** the most a visitor's form may hold: the longest password, percent-encoded */
const FORM_BYTES_MAX = 4096;
const FORM_WAIT_MS = 10_000;

export const readPassword = (s: string): string => s.normalize('NFKC')
  .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660))
  .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
  .trim();

/** whether it may be a link's password, once read */
export const passwordFits = (s: string): boolean => {
  const n = readPassword(s).length;
  return n >= SHARE_LIMITS.passwordMin && n <= SHARE_LIMITS.passwordMax;
};

export function keepPassword(password: string): KeptPassword {
  const salt = randomBytes(16);
  return { salt: salt.toString('base64url'), hash: scryptSync(readPassword(password), salt, KEY_BYTES, COST).toString('base64url') };
}

/** whether `typed` is the password kept; off the main thread, since a visitor asks for it */
export function passwordIs(kept: KeptPassword, typed: string): Promise<boolean> {
  const want = Buffer.from(kept.hash, 'base64url');
  return new Promise((resolve) => {
    scrypt(readPassword(typed), Buffer.from(kept.salt, 'base64url'), KEY_BYTES, COST, (err, got) => {
      resolve(!err && got.length === want.length && timingSafeEqual(got, want));
    });
  });
}

/** the password a visitor's form sent, or null when it isn't that form, is too long or never ends */
export function typedPassword(req: IncomingMessage): Promise<string | null> {
  if (!/^application\/x-www-form-urlencoded\b/i.test(req.headers['content-type'] ?? '') || Number(req.headers['content-length'] ?? 0) > FORM_BYTES_MAX) {
    req.resume();
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    const done = (v: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      req.off('data', onData);
      req.resume();
      resolve(v);
    };
    const onData = (c: Buffer) => {
      size += c.length;
      if (size > FORM_BYTES_MAX) { done(null); return; }
      chunks.push(c);
    };
    const timer = setTimeout(() => done(null), FORM_WAIT_MS);
    timer.unref?.();
    req.on('data', onData);
    req.once('end', () => done(new URLSearchParams(Buffer.concat(chunks).toString('utf8')).get('password')));
    req.once('error', () => done(null));
    req.once('close', () => done(null));
  });
}
