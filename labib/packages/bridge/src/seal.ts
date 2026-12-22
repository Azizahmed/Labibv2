/**
 * A message only one key can open: X25519 with a fresh key each time, HKDF-SHA256 over both public keys, ChaCha20-Poly1305.
 * The computer seals a pairing for the extension with it, so the backend that carries it can't read or change it.
 * `context` (the request's challenge, which both sides know) is bound in: a sealed pairing can't be moved to another request.
 */
import { chacha20poly1305 } from '@noble/ciphers/chacha.js';
import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { z } from 'zod';
import { fromB64url, fromUtf8, toB64url, utf8 } from './bytes';

export interface SealKeys { secret: string; public: string }
export function newSealKeys(): SealKeys {
  const secret = crypto.getRandomValues(new Uint8Array(32));
  return { secret: toB64url(secret), public: toB64url(x25519.getPublicKey(secret)) };
}

const ZERO_NONCE = new Uint8Array(12); // each key is used for one message only
const concat = (...a: Uint8Array[]): Uint8Array => { const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of a) { out.set(x, at); at += x.length; } return out; };
const keyFor = (shared: Uint8Array, eph: Uint8Array, to: Uint8Array): Uint8Array => hkdf(sha256, shared, concat(eph, to), utf8('labib-seal-v1'), 32);

export function seal(to: string, context: string, value: unknown): string {
  const pub = fromB64url(to);
  if (!pub || pub.length !== 32) throw new Error('not a public key');
  const secret = crypto.getRandomValues(new Uint8Array(32));
  const eph = x25519.getPublicKey(secret);
  const key = keyFor(x25519.getSharedSecret(secret, pub), eph, pub);
  return toB64url(concat(eph, chacha20poly1305(key, ZERO_NONCE, utf8(context)).encrypt(utf8(JSON.stringify(value)))));
}

/** null: not for this key, not for this request, or changed on the way */
export function open(keys: SealKeys, context: string, sealed: string): unknown {
  const b = fromB64url(sealed);
  const secret = fromB64url(keys.secret);
  const pub = fromB64url(keys.public);
  if (!b || b.length < 48 || !secret || !pub) return null;
  try {
    const eph = b.slice(0, 32);
    const key = keyFor(x25519.getSharedSecret(secret, eph), eph, pub);
    return JSON.parse(fromUtf8(chacha20poly1305(key, ZERO_NONCE, utf8(context)).decrypt(b.slice(32)))) as unknown;
  } catch { return null; }
}

/** What the computer seals: a pairing code good once, for a few minutes, and where to use it (protocol `PairingInfo`). */
export const SealedPairingSchema = z.object({
  v: z.literal(1),
  code: z.string().regex(/^\d{6}$/),
  expiresAt: z.number(),
  hostName: z.string().max(200),
  port: z.number().int().min(1).max(65535),
  hosts: z.array(z.string().max(255)).max(20),
  /** the computer's key, which the extension pins, and its room on the relay */
  connectKey: z.string().max(80),
  connectId: z.string().max(80).optional(),
});
export type SealedPairing = z.infer<typeof SealedPairingSchema>;
export function openPairing(keys: SealKeys, challenge: string, sealed: string): SealedPairing | null {
  const r = SealedPairingSchema.safeParse(open(keys, challenge, sealed));
  return r.success ? r.data : null;
}
