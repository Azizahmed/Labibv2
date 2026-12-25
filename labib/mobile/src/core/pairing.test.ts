import { describe, expect, test } from 'vitest';
import { translate } from './i18n';
import { buildPairUrl, toBase64Url } from '@appubot/protocol';
import { codeDigits, fetchWithSignal, isAbort, isPairLink, manualPairing, pairBack, pairLinkFromParams, parseAddress, parsePairingText, pairShown } from './pairing';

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

  test('the six boxes take what is typed or pasted: spaces and words left out, Arabic digits as Latin ones', () => {
    expect(codeDigits('123 456')).toBe('123456');
    expect(codeDigits('Code: 123-456.')).toBe('123456');
    expect(codeDigits('٤٨٢٩١٣')).toBe('482913');
    expect(codeDigits('۴۸۲')).toBe('482');
    expect(codeDigits('1234567')).toBe('123456');
    expect(codeDigits('abc')).toBe('');
  });

  test('an address and a code make a pairing with no key', () => {
    expect(manualPairing('100.64.0.1:7890', '123 456')).toEqual({ ok: true, info: { hosts: ['100.64.0.1'], port: 7890, code: '123456', hostName: '100.64.0.1' } });
    expect(manualPairing('100.64.0.1', '12345')).toEqual({ ok: false, reason: 'bad_code' });
    expect(manualPairing('??', '123456')).toEqual({ ok: false, reason: 'bad_address' });
    expect(manualPairing('', '123456')).toEqual({ ok: false, reason: 'empty' });
  });
});

describe('Android’s back on the pairing screen (#19: the app closed when the person tried to pair again)', () => {
  test('leaves the screen only from its first view; anywhere deeper it goes one step in', () => {
    expect(pairBack({ mode: 'home', phase: 'idle' })).toBe('leave');
    // the three ways to start: back to the first view, even with an error or a question showing
    for (const mode of ['scan', 'paste', 'manual'] as const) {
      expect(pairBack({ mode, phase: 'idle' })).toBe('home');
      expect(pairBack({ mode, phase: 'error' })).toBe('home');
    }
    // an error or a question over the first view is cleared first
    expect(pairBack({ mode: 'home', phase: 'error' })).toBe('idle');
    expect(pairBack({ mode: 'home', phase: 'confirm' })).toBe('idle');
  });

  test('a pairing under way is stopped, whatever else the screen shows', () => {
    expect(pairBack({ mode: 'home', phase: 'working' })).toBe('cancel');
    expect(pairBack({ mode: 'scan', phase: 'working' })).toBe('cancel');
  });
});

describe('giving up on a pairing', () => {
  let calls = 0;
  /** a fetch that never answers until its signal says stop */
  const slow = ((_url: string, init?: RequestInit) => new Promise<Response>((_res, rej) => {
    calls++;
    const aborted = () => rej(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    if (init?.signal?.aborted) aborted();
    else init?.signal?.addEventListener('abort', aborted, { once: true });
  })) as unknown as typeof fetch;

  test('the person’s cancel stops the request that is out, as an abort', async () => {
    calls = 0;
    const ctl = new AbortController();
    const pending = fetchWithSignal(slow, ctl.signal)('https://x/api/pair', { method: 'POST' });
    ctl.abort();
    const e = await pending.catch((x: unknown) => x);
    expect(isAbort(e)).toBe(true);
    expect(calls).toBe(1);
  });

  test('the request’s own time limit still stops it, and a cancel already made stops it at once', async () => {
    const own = new AbortController();
    const pending = fetchWithSignal(slow, new AbortController().signal)('https://x/api/pair', { signal: own.signal });
    own.abort();
    expect(isAbort(await pending.catch((x: unknown) => x))).toBe(true);
    const done = new AbortController();
    done.abort();
    expect(isAbort(await fetchWithSignal(slow, done.signal)('https://x/api/pair').catch((x: unknown) => x))).toBe(true);
  });

  test('an answer that comes first is passed on', async () => {
    const ok = (async () => new Response('{}')) as typeof fetch;
    const res = await fetchWithSignal(ok, new AbortController().signal)('https://x/api/pair');
    expect(res.status).toBe(200);
    expect(isAbort(new Error('x'))).toBe(false);
    expect(isAbort(null)).toBe(false);
  });
});

describe('a pairing link reaching the app while it runs (it opened nothing when the pairing screen was already showing)', () => {
  test('a labib://pair link is one, whatever its case or spaces; others and nothing are not', () => {
    expect(isPairLink('labib://pair?h=10.0.2.2&p=7911&c=123456')).toBe(true);
    expect(isPairLink('  LABIB://pair?h=a&c=1')).toBe(true);
    expect(isPairLink('labib://bot/b1')).toBe(false);
    expect(isPairLink('https://labib.sa/pair')).toBe(false);
    expect(isPairLink(null)).toBe(false);
    expect(isPairLink(undefined)).toBe(false);
  });
});

describe('a pairing link’s confirm step shows where it points (#61)', () => {
  const info = (hosts: string[], hostName = 'My laptop') => ({ hosts, port: 7890, code: '123456', hostName });

  test('the addresses the link names, isolated left to right, under its name', () => {
    expect(pairShown(info(['192.168.1.20', 'my-pc.tail1.ts.net']))).toEqual({ name: 'My laptop', where: '\u2066192.168.1.20, my-pc.tail1.ts.net\u2069' });
    expect(pairShown(info(['abc123.c.labib.bot'], 'Cloud')).where).toBe('\u2066abc123.c.labib.bot\u2069');
    expect(pairShown(info(['10.0.0.1', '10.0.0.2', '10.0.0.3', '10.0.0.4'])).where).toBe('\u206610.0.0.1, 10.0.0.2, 10.0.0.3, …\u2069');
  });

  test('a link with no address reaches the computer only through Labib Connect', () => {
    expect(pairShown(info([])).where).toBeNull();
  });

  test('direction and control characters a link hides in its name or address are dropped', () => {
    const shown = pairShown(info(['203.0.113.9\u202e', '\u2066evil\u2069'], 'My \u202elaptop\u0007'));
    expect(shown.name).toBe('My laptop');
    expect(shown.where).toBe('\u2066203.0.113.9, evil\u2069');
    expect(pairShown(info([], '\u202e')).name).toBe('Labib');
  });

  test('the words say where in both languages', () => {
    const where = pairShown(info(['192.168.1.20'])).where!;
    expect(translate('en', 'pair.confirm.where', { where })).toBe('The link points to \u2066192.168.1.20\u2069.');
    expect(translate('ar', 'pair.confirm.where', { where })).toBe('يشير الرابط إلى \u2066192.168.1.20\u2069.');
    expect(translate('ar', 'pair.confirm.relay')).toContain('اتصال لبيب');
  });
});

describe('the pairing link holds what buildPairUrl’s doc says, and nothing else (#61)', () => {
  test('labib://pair with h, p, c, n, then r only beside k; no token', () => {
    const q = new URL(link.replace('labib://', 'https://x/')).searchParams;
    expect(link.startsWith('labib://pair?')).toBe(true);
    expect([...q.keys()]).toEqual(['h', 'p', 'c', 'n', 'r', 'k']);
    expect(q.get('h')).toBe('192.168.1.5,100.64.0.9');
    const noKey = buildPairUrl({ hosts: [], port: 7890, code: '123456', hostName: 'Mac', connectId: room });
    expect([...new URL(noKey.replace('labib://', 'https://x/')).searchParams.keys()]).toEqual(['h', 'p', 'c', 'n']);
    expect(link).not.toMatch(/token|secret/i);
  });
});
