import { createCipheriv, createDecipheriv } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { CHANNEL_TAG, Msg, acceptHello, channelNonce, createIdentity, localChannelCipher, phoneHandshake, textBytes, bytesText } from '@appubot/protocol';
import { nativeChannelCipher, type AesModule } from './cipher';

/** expo-crypto's AES, made of node:crypto, with the same shape and the same promises (it answers later, as a native one does). */
function fakeNative(): AesModule {
  const later = <T>(v: () => T) => new Promise<T>((resolve, reject) => setTimeout(() => { try { resolve(v()); } catch (e) { reject(e); } }, Math.random() * 3));
  return {
    importKey: (raw) => later(() => ({ raw: raw.slice() })),
    encrypt: (key, nonce, plain) => later(() => {
      const c = createCipheriv('aes-256-gcm', (key as { raw: Uint8Array }).raw, nonce, { authTagLength: CHANNEL_TAG });
      const body = Buffer.concat([c.update(plain), c.final()]);
      return new Uint8Array(Buffer.concat([body, c.getAuthTag()]));
    }),
    decrypt: (key, nonce, sealed) => later(() => {
      const d = createDecipheriv('aes-256-gcm', (key as { raw: Uint8Array }).raw, nonce, { authTagLength: CHANNEL_TAG });
      d.setAuthTag(sealed.subarray(sealed.length - CHANNEL_TAG));
      return new Uint8Array(Buffer.concat([d.update(sealed.subarray(0, sealed.length - CHANNEL_TAG)), d.final()]));
    }),
  };
}

describe('the phone’s native cipher', () => {
  const native = nativeChannelCipher(fakeNative());
  const mac = localChannelCipher();

  test('seals what the computer’s own cipher opens, and the other way', async () => {
    const raw = new Uint8Array(32).map((_, i) => i + 1);
    const nk = await native.importKey(raw.slice());
    const mk = mac.importKey(raw.slice());
    const nonce = channelNonce(1);
    const head = Uint8Array.of(3, 0, 0, 0, 9);
    const body = textBytes('مرحبا hello');
    const sealed = await native.seal(nk, nonce, [head, body], 0);
    const opened = mac.open(mk, nonce, sealed);
    expect(opened && Array.from(opened)).toEqual(Array.from([...head, ...body]));
    const back = mac.seal(mk, channelNonce(2), [head, body], 0);
    expect(await native.open(nk, channelNonce(2), back)).toEqual(new Uint8Array([...head, ...body]));
  });

  test('leaves room in front for the caller’s framing', async () => {
    const nk = await native.importKey(new Uint8Array(32).fill(1));
    const sealed = await native.seal(nk, channelNonce(1), [textBytes('x')], 7);
    expect(Array.from(sealed.subarray(0, 7))).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(sealed.length).toBe(7 + 1 + CHANNEL_TAG);
  });

  test('a message that doesn’t open is null, not a throw', async () => {
    const nk = await native.importKey(new Uint8Array(32).fill(1));
    const sealed = await native.seal(nk, channelNonce(1), [textBytes('secret')], 0);
    sealed[0]! ^= 1;
    expect(await native.open(nk, channelNonce(1), sealed)).toBeNull();
    expect(await native.open(nk, channelNonce(1), new Uint8Array(3))).toBeNull();
  });

  test('wipes the raw key it was given once the native key holds it', async () => {
    const raw = new Uint8Array(32).fill(5);
    await native.importKey(raw);
    expect(Array.from(raw)).toEqual(new Array(32).fill(0));
  });
});

describe('a whole handshake with the computer, the phone on the native cipher', () => {
  test('the phone opens the computer’s READY, and they talk both ways', async () => {
    const macId = createIdentity();
    const phone = phoneHandshake(macId.xPublic, nativeChannelCipher(fakeNative()));
    const accepted = acceptHello(macId, phone.hello);
    expect(accepted).not.toBeNull();
    const channel = await phone.finish(accepted!.reply);
    expect(channel).not.toBeNull();

    // phone → computer
    const up = await channel!.seal(Msg.WS_TEXT, 1, textBytes('{"type":"connect"}'));
    const got = accepted!.channel.open(up);
    expect(got && got.kind).toBe(Msg.WS_TEXT);
    expect(got && bytesText(got.payload)).toBe('{"type":"connect"}');
    // computer → phone
    const down = accepted!.channel.seal(Msg.WS_TEXT, 1, textBytes('{"type":"hello"}'));
    const heard = await channel!.open(down);
    expect(heard && bytesText(heard.payload)).toBe('{"type":"hello"}');
  });

  test('a computer that does not hold the pinned key is refused (an impostor in the middle)', async () => {
    const pinned = createIdentity();
    const impostor = createIdentity();
    const phone = phoneHandshake(pinned.xPublic, nativeChannelCipher(fakeNative()));
    const accepted = acceptHello(impostor, phone.hello);
    expect(await phone.finish(accepted!.reply)).toBeNull();
  });
});
