/**
 * Registers expo-crypto's native AES-256-GCM as the encrypted channel's cipher (core/cipher.ts holds the logic).
 * Called once at startup from app/_layout.tsx, after polyfills.ts.
 */
import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync } from 'expo-crypto';
import { setChannelCipher } from '@appubot/protocol';
import { nativeChannelCipher, type AesModule } from '../core/cipher';

const GCM_TAG = 16;

const aes: AesModule = {
  importKey: (raw) => AESEncryptionKey.import(raw),
  async encrypt(key, nonce, plain) {
    const sealed = await aesEncryptAsync(plain, key as AESEncryptionKey, { nonce: { bytes: nonce }, tagLength: GCM_TAG });
    return sealed.ciphertext({ includeTag: true });
  },
  async decrypt(key, nonce, sealed) {
    const data = AESSealedData.fromParts(nonce, sealed, GCM_TAG);
    return aesDecryptAsync(data, key as AESEncryptionKey, { output: 'bytes' });
  },
};

let done = false;
export function installCipher(): void {
  if (done) return;
  done = true;
  setChannelCipher(nativeChannelCipher(aes, 'expo-crypto AES-256-GCM'));
}
