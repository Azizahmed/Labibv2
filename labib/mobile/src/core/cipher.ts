/**
 * The phone's AES-256-GCM for the encrypted channel: the native one (expo-crypto: CryptoKit on iOS, the platform's
 * on Android), shaped as the protocol's `ChannelCipher` and registered with `setChannelCipher` at startup. Pure
 * JavaScript in Hermes ran under 1 MB/s (protocol channelCipher.ts), which is why the channel uses the native cipher.
 *
 * It is written against the small `AesModule` below, not against expo-crypto itself, so it runs in Node tests (against
 * a fake made of node:crypto, held to the Mac's own cipher byte for byte) and stays out of the test's way.
 *
 * Asynchronous: every answer is a promise, which may settle in any order. The channel numbers a message when it is
 * sealed or opened and its user (the client's `RelaySession`) hands answers on in that order (client `InOrder`).
 */
import { CHANNEL_TAG, type ChannelCipher } from '@appubot/protocol';

/** The part of expo-crypto's AES the cipher uses. */
export interface AesModule {
  importKey(raw: Uint8Array): Promise<unknown>;
  /** the plaintext sealed under `key` with this 12-byte nonce: ciphertext, then the 16-byte tag */
  encrypt(key: unknown, nonce: Uint8Array, plain: Uint8Array): Promise<Uint8Array>;
  /** ciphertext and tag opened; rejects when it doesn't open */
  decrypt(key: unknown, nonce: Uint8Array, sealed: Uint8Array): Promise<Uint8Array>;
}

/** The pieces as one array (the one piece itself when there is just one). */
function joined(pieces: readonly Uint8Array[]): Uint8Array {
  if (pieces.length === 1) return pieces[0]!;
  let n = 0;
  for (const p of pieces) n += p.length;
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of pieces) { out.set(p, at); at += p.length; }
  return out;
}

export function nativeChannelCipher(aes: AesModule, name = 'native AES-256-GCM'): ChannelCipher<unknown, false> {
  return {
    name,
    async importKey(raw) {
      // the module copies it into a native key; ours is wiped as soon as that holds (the contract: `raw` is the cipher's)
      const key = await aes.importKey(raw.slice());
      raw.fill(0);
      return key;
    },
    async seal(key, nonce, plain, headroom) {
      const sealed = await aes.encrypt(key, nonce, joined(plain));
      if (!headroom) return sealed;
      const out = new Uint8Array(headroom + sealed.length);
      out.set(sealed, headroom);
      return out;
    },
    async open(key, nonce, sealed) {
      if (sealed.length < CHANNEL_TAG) return null;
      try { return await aes.decrypt(key, nonce, sealed); } catch { return null; }
    },
    // a native key object is only let go of (the platform wipes it when it is collected)
    drop: () => undefined,
  };
}
