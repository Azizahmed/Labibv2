import { describe, expect, it } from 'vitest';
import { confirmationCode, newSealKeys, newVerifier, open, openPairing, seal, spacedCode, toB64url } from './index';

describe('the confirmation code', () => {
  it('is six digits both sides work out, and another key gives another code', () => {
    const { challenge } = newVerifier();
    const a = newSealKeys(), b = newSealKeys();
    const code = confirmationCode({ challenge, publicKey: a.public });
    expect(code).toMatch(/^\d{6}$/);
    expect(confirmationCode({ challenge, publicKey: a.public })).toBe(code);
    expect(confirmationCode({ challenge, publicKey: b.public })).not.toBe(code);
    expect(spacedCode('012345')).toBe('012 345');
  });
  it('makes a PKCE pair as the server checks it', async () => {
    const { verifier, challenge } = newVerifier();
    expect(verifier).toHaveLength(43);
    expect(challenge).toBe(toB64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))));
  });
});

describe('a sealed pairing', () => {
  const pairing = { v: 1 as const, code: '123456', expiresAt: 1, hostName: 'Nora’s PC', port: 7890, hosts: ['127.0.0.1'], connectKey: 'k'.repeat(43), connectId: 'r'.repeat(26) };
  it('opens with its key, for its request', () => {
    const k = newSealKeys();
    expect(openPairing(k, 'req1', seal(k.public, 'req1', pairing))).toEqual(pairing);
  });
  it('does not open for another key, another request, or once changed', () => {
    const k = newSealKeys();
    const s = seal(k.public, 'req1', pairing);
    expect(open(newSealKeys(), 'req1', s)).toBeNull();
    expect(open(k, 'req2', s)).toBeNull();
    expect(open(k, 'req1', `${s.slice(0, -2)}${s.endsWith('AA') ? 'BB' : 'AA'}`)).toBeNull();
    expect(open(k, 'req1', 'nonsense!')).toBeNull();
  });
  it('refuses something sealed that is not a pairing', () => {
    const k = newSealKeys();
    expect(openPairing(k, 'r', seal(k.public, 'r', { ...pairing, code: 'abc' }))).toBeNull();
  });
});
