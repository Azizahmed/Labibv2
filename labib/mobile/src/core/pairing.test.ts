import { describe, expect, test } from 'vitest';
import { buildPairUrl, toBase64Url } from '@appubot/protocol';
import { manualPairing, pairLinkFromParams, parseAddress, parsePairingText } from './pairing';

const key = toBase64Url(new Uint8Array(32).fill(7));
const room = 'abcdefghijklmnopqrstuvwxyz';
const link = buildPairUrl({ hosts: ['192.168.1.5', '100.64.0.9'], port: 7890, code: '123456', hostName: 'Aziz’s Mac', connectKey: key, connectId: room });

describe('parsePairingText', () => {
  test('reads the QR’s link, with its key and room', () => {
    const r = parsePairingText(link);
    expect(r).toEqual({ ok: true, info: { hosts: ['192.168.1.5', '100.64.0.9'], port: 7890, code: '123456', hostName: 'Aziz’s Mac', connectKey: key, connectId: room } });
  });

  test('finds the link inside surrounding text, and ignores trailing punctuation', () => {
    const r = parsePairingText(`  Here you go: ${link}.\nSee you!`);
    expect(r.ok && r.info.code).toBe('123456');
  });

  test('a link without a key still pairs where the computer answers plainly', () => {
    const r = parsePairingText('labib://pair?h=100.64.0.9&p=7890&c=654321&n=Mac');
    expect(r).toEqual({ ok: true, info: { hosts: ['100.64.0.9'], port: 7890, code: '654321', hostName: 'Mac' } });
  });

  test('says what is wrong rather than guessing', () => {
    expect(parsePairingText('   ')).toEqual({ ok: false, reason: 'empty' });
    expect(parsePairingText('123 456')).toEqual({ ok: false, reason: 'code_only' });
    expect(parsePairingText('123456')).toEqual({ ok: false, reason: 'code_only' });
    expect(parsePairingText('https://example.com/pair')).toEqual({ ok: false, reason: 'not_a_link' });
    // a Labib link with no host and no room, or a short code
    expect(parsePairingText('labib://pair?p=7890&c=123456')).toEqual({ ok: false, reason: 'bad_link' });
    expect(parsePairingText('labib://pair?h=1.2.3.4&p=7890&c=12')).toEqual({ ok: false, reason: 'bad_link' });
  });

  test('a key that is not 32 bytes is dropped, never trusted', () => {
    const r = parsePairingText('labib://pair?h=192.168.1.5&p=7890&c=123456&k=short');
    expect(r.ok && r.info.connectKey).toBeUndefined();
  });
});

describe('a cloud computer’s link', () => {
  const cloud = `${buildPairUrl({ hosts: ['abc123.c.labib.bot'], port: 443, code: '654321', hostName: 'Aziz’s Labib computer', connectKey: key })}&d=ph_laptop01`;

  test('carries the id the phone pairs as, next to the address and key', () => {
    expect(parsePairingText(cloud)).toEqual({ ok: true, info: { hosts: ['abc123.c.labib.bot'], port: 443, code: '654321', hostName: 'Aziz’s Labib computer', connectKey: key, deviceId: 'ph_laptop01' } });
  });

  test('a link that arrives as route parameters (opened by the system) keeps it', () => {
    const q = Object.fromEntries(new URL(cloud.replace('labib://', 'https://x/')).searchParams);
    const r = parsePairingText(pairLinkFromParams(q));
    expect(r.ok && r.info.deviceId).toBe('ph_laptop01');
    expect(r.ok && r.info.hosts).toEqual(['abc123.c.labib.bot']);
  });

  test('a link of the Wi-Fi kind has no such id', () => {
    const r = parsePairingText(link);
    expect(r.ok && 'deviceId' in r.info).toBe(false);
  });
});

describe('pairLinkFromParams', () => {
  test('the route parameters become the link again', () => {
    const q = Object.fromEntries(new URL(link.replace('labib://', 'https://x/')).searchParams);
    const r = parsePairingText(pairLinkFromParams(q));
    expect(r.ok && r.info.connectKey).toBe(key);
    expect(r.ok && r.info.hosts).toEqual(['192.168.1.5', '100.64.0.9']);
  });
  test('takes the first of a repeated parameter', () => {
    expect(pairLinkFromParams({ h: ['1.2.3.4', '5.6.7.8'], p: '7890', c: '123456' })).toBe('labib://pair?h=1.2.3.4&p=7890&c=123456');
  });
});

describe('manual pairing', () => {
  test('addresses', () => {
    expect(parseAddress('100.64.0.1')).toEqual({ host: '100.64.0.1', port: 7890 });
    expect(parseAddress('100.64.0.1:7000')).toEqual({ host: '100.64.0.1', port: 7000 });
    expect(parseAddress('http://mac.tail1234.ts.net:7890/')).toEqual({ host: 'mac.tail1234.ts.net', port: 7890 });
    expect(parseAddress('[fd7a:115c:a1e0::1]:7890')).toEqual({ host: 'fd7a:115c:a1e0::1', port: 7890 });
    expect(parseAddress('fd7a:115c:a1e0::1')).toEqual({ host: 'fd7a:115c:a1e0::1', port: 7890 });
    expect(parseAddress('')).toBeNull();
    expect(parseAddress('mac with spaces')).toBeNull();
    expect(parseAddress('1.2.3.4:99999')).toBeNull();
    expect(parseAddress('1.2.3.4:abc')).toBeNull();
  });

  test('an address and a code make a pairing with no key', () => {
    expect(manualPairing('100.64.0.1:7890', '123 456')).toEqual({ ok: true, info: { hosts: ['100.64.0.1'], port: 7890, code: '123456', hostName: '100.64.0.1' } });
    expect(manualPairing('100.64.0.1', '12345')).toEqual({ ok: false, reason: 'bad_code' });
    expect(manualPairing('??', '123456')).toEqual({ ok: false, reason: 'bad_address' });
    expect(manualPairing('', '123456')).toEqual({ ok: false, reason: 'empty' });
  });
});
