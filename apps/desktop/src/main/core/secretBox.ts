/**
 * `CoreDeps.secretBox` where there is no OS keychain: AES-256-GCM with a key that is not kept beside what it seals.
 *  - A cloud computer derives its key from the control token (`cloudSecretBox`): the backend makes that token from its own
 *    secret and the computer's id (labib/server `controlTokenFor`), hands it over in the start's env file (deleted before
 *    any agent runs, `env.ts`) and it never lands on /data, so a backup of /data alone opens nothing.
 *  - A Linux desktop without a keyring keeps a random key in a 0600 file outside the data folder (`fileKey`), so a copy of
 *    the data folder alone opens nothing.
 * What it seals reads `lbk1:<base64 of nonce|tag|ciphertext>`, so a keychain's own sealed text and this one's can live in
 * the same file (`layeredSecretBox`). A wrong or missing key throws: callers show what could not be opened, never a guess.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, writeSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export interface SecretBox { encrypt(plain: string): string; decrypt(sealed: string): string }

export const SEALED_PREFIX = 'lbk1:';
const NONCE = 12;
const TAG = 16;

/** AES-256-GCM under `key` (32 bytes) */
export function keyedSecretBox(key: Uint8Array): SecretBox {
  if (key.length !== 32) throw new Error('a secret box key is 32 bytes');
  const k = Buffer.from(key);
  return {
    encrypt(plain) {
      const nonce = randomBytes(NONCE);
      const c = createCipheriv('aes-256-gcm', k, nonce, { authTagLength: TAG });
      const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
      return SEALED_PREFIX + Buffer.concat([nonce, c.getAuthTag(), body]).toString('base64');
    },
    decrypt(sealed) {
      if (!sealed.startsWith(SEALED_PREFIX)) throw new Error('not sealed by this computer’s key');
      const raw = Buffer.from(sealed.slice(SEALED_PREFIX.length), 'base64');
      if (raw.length < NONCE + TAG) throw new Error('sealed text is cut short');
      const d = createDecipheriv('aes-256-gcm', k, raw.subarray(0, NONCE), { authTagLength: TAG });
      d.setAuthTag(raw.subarray(NONCE, NONCE + TAG));
      try {
        return Buffer.concat([d.update(raw.subarray(NONCE + TAG)), d.final()]).toString('utf8');
      } catch {
        throw new Error('the key that sealed it is not this computer’s');
      }
    },
  };
}

/** A cloud computer's box: its key derived from the control token (never on disk) */
export function cloudSecretBox(controlToken: string): SecretBox {
  if (controlToken.length < 16) throw new Error('the control token is too short to derive a key from');
  return keyedSecretBox(new Uint8Array(hkdfSync('sha256', controlToken, 'labib', 'labib secret box v1', 32)));
}

/** Where a desktop without a keyring keeps its key: outside the data folder (`~/.local/state/Labib/secrets.key`) */
export function defaultKeyFile(env: NodeJS.ProcessEnv = process.env): string {
  if (env.LABIB_SECRETS_KEY_FILE) return env.LABIB_SECRETS_KEY_FILE;
  const state = env.XDG_STATE_HOME || join(homedir(), '.local', 'state');
  return join(state, 'Labib', 'secrets.key');
}

/**
 * The key in `file` (32 bytes, 0600). With `create`, a missing one is made (once: a racing second maker reads the first's);
 * else a missing one throws, so what an earlier key sealed shows as not opened instead of a new key being made for it.
 */
export function fileKey(file: string, create: boolean): Uint8Array {
  try {
    const k = readFileSync(file);
    if (k.length !== 32) throw new Error(`the secrets key file ${file} is not a key`);
    return new Uint8Array(k);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT' || !create) throw e;
  }
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const key = randomBytes(32);
  let fd: number;
  try { fd = openSync(file, 'wx', 0o600); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') return fileKey(file, false);
    throw e;
  }
  try { writeSync(fd, key); } finally { closeSync(fd); }
  return new Uint8Array(key);
}

/** A box on the key in `file`, made on the first seal (opening before any key exists throws) */
export function fileSecretBox(file: string): SecretBox {
  let box: SecretBox | undefined;
  const get = (create: boolean) => (box ??= keyedSecretBox(fileKey(file, create)));
  return { encrypt: (s) => get(true).encrypt(s), decrypt: (s) => get(false).decrypt(s) };
}

/**
 * The keychain where there is one, else `fallback`: new secrets are sealed by the keychain when it is there; what the
 * fallback sealed (`lbk1:`) is still opened by it, so a keyring that appears later loses nothing.
 */
export function layeredSecretBox(keychain: SecretBox | undefined, fallback: SecretBox): SecretBox {
  return {
    encrypt: (s) => (keychain ?? fallback).encrypt(s),
    decrypt: (s) => {
      if (s.startsWith(SEALED_PREFIX)) return fallback.decrypt(s);
      if (!keychain) throw new Error('the keychain that sealed it is not available');
      return keychain.decrypt(s);
    },
  };
}
