/**
 * Sealed on-disk cache per computer (`Paths.document/labib-cache/<id>.bin`): one AES-256-GCM sealed file per
 * computer whose 32-byte key lives in `expo-secure-store`, so reading and writing recent conversations, notes, shared
 * pages, and pending outbox items takes a single fast file I/O instead of dozens of Keychain/Keystore IPC calls, while
 * remaining encrypted at rest and wiped completely on unpair or revocation.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync, getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { fromBase64Url, toBase64Url } from '@appubot/protocol';

const KEY_PREFIX = 'labib.cachekey.v1';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

const safeId = (computerId: string): string => computerId.replace(/[^A-Za-z0-9._-]/g, '_') || 'default';
const keyName = (computerId: string): string => `${KEY_PREFIX}.${safeId(computerId)}`;

function cacheDir(): Directory {
  const d = new Directory(Paths.document, 'labib-cache');
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
}

function cacheFile(computerId: string): File {
  return new File(cacheDir(), `${safeId(computerId)}.bin`);
}

const keyCache = new Map<string, AESEncryptionKey>();
const queues = new Map<string, Promise<unknown>>();
const queued = <T>(id: string, f: () => Promise<T>): Promise<T> => {
  const run = (queues.get(id) ?? Promise.resolve()).catch(() => undefined).then(f);
  queues.set(id, run);
  return run;
};

async function getKey(computerId: string, create: boolean): Promise<AESEncryptionKey | null> {
  const cached = keyCache.get(computerId);
  if (cached) return cached;
  const rawStr = await SecureStore.getItemAsync(keyName(computerId)).catch(() => null);
  let raw = rawStr ? fromBase64Url(rawStr) : null;
  if (!raw || raw.length !== 32) {
    if (!create) return null;
    raw = getRandomBytes(32);
    await SecureStore.setItemAsync(keyName(computerId), toBase64Url(raw));
  }
  const key = await AESEncryptionKey.import(raw);
  keyCache.set(computerId, key);
  return key;
}

const utf8Encode = (s: string): Uint8Array => new TextEncoder().encode(s);
const utf8Decode = (b: Uint8Array): string => new TextDecoder().decode(b);

export const sealedCache = {
  /** Read and decrypt the computer's cached JSON string, or null if absent/corrupt. */
  load(computerId: string): Promise<string | null> {
    return queued(computerId, async () => {
      try {
        const f = cacheFile(computerId);
        if (!f.exists) return null;
        const key = await getKey(computerId, false);
        if (!key) return null;
        const blob = await f.bytes();
        if (blob.length <= NONCE_BYTES + TAG_BYTES) return null;
        const nonce = blob.slice(0, NONCE_BYTES);
        const cipherAndTag = blob.slice(NONCE_BYTES);
        const sealed = AESSealedData.fromParts(nonce, cipherAndTag, TAG_BYTES);
        const plain = await aesDecryptAsync(sealed, key, { output: 'bytes' });
        return utf8Decode(plain);
      } catch {
        return null;
      }
    });
  },

  /** Encrypt and write the computer's cached JSON string. */
  save(computerId: string, json: string): Promise<void> {
    return queued(computerId, async () => {
      try {
        const key = await getKey(computerId, true);
        if (!key) return;
        const nonce = getRandomBytes(NONCE_BYTES);
        const sealed = await aesEncryptAsync(utf8Encode(json), key, { nonce: { bytes: nonce }, tagLength: TAG_BYTES });
        const body = await sealed.ciphertext({ includeTag: true });
        const out = new Uint8Array(NONCE_BYTES + body.length);
        out.set(nonce, 0);
        out.set(body, NONCE_BYTES);
        const f = cacheFile(computerId);
        f.create({ overwrite: true });
        f.write(out);
      } catch {
        /* best-effort cache */
      }
    });
  },

  /** Permanently wipe the computer's cache file and its SecureStore key. */
  clear(computerId: string): Promise<void> {
    return queued(computerId, async () => {
      keyCache.delete(computerId);
      try {
        const f = cacheFile(computerId);
        if (f.exists) f.delete();
      } catch { /* ignore */ }
      await SecureStore.deleteItemAsync(keyName(computerId)).catch(() => undefined);
    });
  },
};
