/**
 * Phone notifications: the service account, the sender against a local Google (fakeGoogle.ts), and `/push` over real
 * HTTP: the proof, the limits, what each answer of Firebase becomes, and what may never be in the log. No real key and no
 * call off the machine. The computer's real code against this endpoint is in pushreal.test.ts.
 */
import { generateKeyPairSync } from 'node:crypto';
import { request } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CONNECT_TICKET_HEADER, PUSH_HEADER, PUSH_LIMITS, createIdentity, signPush, type Identity, type PushMessage, type PushRefusal, type PushResponse } from '@appubot/protocol';
import { loadRelayConfig } from '../src/config';
import { ANDROID_PACKAGE, FcmSender, readServiceAccount, type FcmSenderOptions } from '../src/fcm';
import { ACCOUNT_B64, ACCOUNT_FILE, ACCOUNT_JSON, FakeGoogle, UNREGISTERED, account, fcmError } from './fakeGoogle';
import { OTHER_SECRET, TICKET_PUBLIC, sleep, startRelay, stopRelays, ticketFor, until, type ConfigOverrides } from './support';

let google: FakeGoogle;
let log: string[];
let clock: number;
beforeEach(async () => { google = await new FakeGoogle().start(); log = []; clock = Date.now(); });
afterEach(async () => { await stopRelays(); await google.stop(); });

const TOKEN = 'dEvIcE_token-1:APA91bSECRETTOKEN';
const message = (o: Partial<PushMessage> = {}): PushMessage => ({
  token: TOKEN, platform: 'android', title: 'Labib', body: 'The private words 12345', collapse: 'thr_1',
  data: { nid: 'ntf_1', kind: 'done', deviceId: 'dev_1', threadId: 'thr_1', botId: 'bot_1' }, ...o,
});
const sender = (o: Partial<FcmSenderOptions> = {}): FcmSender => new FcmSender({ account: account(), inFlight: 200, fetch: google.fetch, now: () => clock, random: () => 0, log: (l) => log.push(l), ...o });

/** nothing secret or private in what was logged */
function nothingSaid(): void {
  const all = log.join('\n');
  for (const s of [TOKEN, 'APA91b', 'private words', 'ya29', ACCOUNT_FILE.client_email, 'PRIVATE KEY', ACCOUNT_B64.slice(0, 40), 'kid0123456789']) expect(all).not.toContain(s);
}

describe('the service account', () => {
  it('is read as the file or its base64, line breaks and all', () => {
    for (const raw of [ACCOUNT_JSON, ACCOUNT_B64, `  ${ACCOUNT_B64.replace(/(.{76})/g, '$1\n')}\n`]) {
      const r = readServiceAccount(raw);
      expect(r).toMatchObject({ account: { projectId: 'labib-test', clientEmail: ACCOUNT_FILE.client_email, keyId: 'kid0123456789' } });
    }
  });

  it('says what is wrong with one that can’t be used, without a word of it', () => {
    const small = generateKeyPairSync('rsa', { modulusLength: 1024, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } }).privateKey;
    const ec = generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } }).privateKey;
    const bad: Array<[string, RegExp]> = [
      ['not a key!', /neither/],
      [ACCOUNT_B64.slice(0, 900), /cut/],
      [ACCOUNT_JSON.slice(0, 700), /cut/],
      ['[1]', /JSON/],
      [JSON.stringify({ project_info: { project_id: 'labib-test' }, client: [] }), /google-services\.json/],
      [JSON.stringify({ ...ACCOUNT_FILE, type: 'authorized_user' }), /service_account/],
      [JSON.stringify({ ...ACCOUNT_FILE, project_id: '../x' }), /project_id/],
      [JSON.stringify({ ...ACCOUNT_FILE, client_email: 'nobody' }), /client_email/],
      [JSON.stringify({ ...ACCOUNT_FILE, private_key: undefined }), /private_key is missing/],
      [JSON.stringify({ ...ACCOUNT_FILE, private_key: ACCOUNT_FILE.private_key.slice(0, 600) }), /can't be read/],
      [JSON.stringify({ ...ACCOUNT_FILE, private_key: small }), /2048/],
      [JSON.stringify({ ...ACCOUNT_FILE, private_key: ec }), /RSA/],
    ];
    for (const [raw, says] of bad) {
      const r = readServiceAccount(raw) as { problem: string };
      expect(r.problem).toMatch(says);
      expect(r.problem).not.toMatch(/MII|labib-test|nobody|BEGIN/);
    }
  });

  it('a broken one never stops the relay: its configuration loads, notifications off, and prints no key', () => {
    const env = { CONNECT_TICKET_PUBLIC_KEY_HEX: Buffer.from(TICKET_PUBLIC).toString('hex') };
    expect(loadRelayConfig(env).push).toEqual({ account: null, problem: null });
    const broken = loadRelayConfig({ ...env, FIREBASE_SERVICE_ACCOUNT: 'nonsense' }).push;
    expect(broken.account).toBeNull();
    expect(broken.problem).toBeTruthy();
    const good = loadRelayConfig({ ...env, FIREBASE_SERVICE_ACCOUNT: ACCOUNT_B64, PUSHES_PER_PHONE_PER_MIN: '3' });
    expect(good.push.problem).toBeNull();
    expect(good.limits.pushesPerPhonePerMin).toBe(3);
    expect(JSON.stringify(good)).not.toMatch(/PRIVATE|MII/);
  });
});

describe('sending through Firebase', () => {
  it('trades a signed claim for an access token, and sends what a phone needs to show and open it', async () => {
    expect(await sender().send(message())).toEqual({ status: 'sent' });
    const c = google.claims[0]!;
    expect(c).toMatchObject({ iss: ACCOUNT_FILE.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token' });
    expect(Number(c.exp) - Number(c.iat)).toBe(3600);
    expect(google.sends[0]!.message).toEqual({
      token: TOKEN,
      notification: { title: 'Labib', body: 'The private words 12345' },
      data: { nid: 'ntf_1', kind: 'done', deviceId: 'dev_1', threadId: 'thr_1', botId: 'bot_1', tag: 'thr_1' },
      android: { priority: 'HIGH', ttl: '86400s', restricted_package_name: ANDROID_PACKAGE, notification: { channel_id: 'default', tag: 'thr_1' } },
    });
    expect(log).toEqual([]);
  });

  it('asks for one access token however many send at once, keeps it, and renews it before it runs out', async () => {
    const s = sender();
    await Promise.all(Array.from({ length: 10 }, () => s.send(message())));
    expect(google.tokensGiven).toBe(1);
    clock += 54 * 60_000;
    await s.send(message());
    expect(google.tokensGiven).toBe(1);
    clock += 2 * 60_000; // 56 of its 60 minutes
    await Promise.all([s.send(message()), s.send(message())]);
    expect(google.tokensGiven).toBe(2);
  });

  it('goes on with the old access token when renewing it fails, and asks again a minute later', async () => {
    const s = sender();
    await s.send(message());
    google.tokenAnswer = () => ({ status: 503 });
    clock += 56 * 60_000;
    expect(await s.send(message())).toEqual({ status: 'sent' });
    expect(await s.send(message())).toEqual({ status: 'sent' });
    expect(s.calls.token).toBe(2);
    google.tokenAnswer = () => null;
    clock += 61_000;
    await s.send(message());
    expect(google.tokensGiven).toBe(2);
  });

  it('gets a new access token when Google stops taking the one it has, once', async () => {
    const s = sender();
    await s.send(message());
    google.live.clear();
    expect(await s.send(message())).toEqual({ status: 'sent' });
    expect(google.tokensGiven).toBe(2);
  });

  it('a dead, malformed or foreign token is dropped; another bad request isn’t the token’s fault', async () => {
    const s = sender();
    const cases = [
      [UNREGISTERED, 'drop'],
      [fcmError(400, 'INVALID_ARGUMENT', 'INVALID_ARGUMENT', 'The registration token is not a valid FCM registration token'), 'drop'],
      [fcmError(400, 'INVALID_ARGUMENT', undefined, 'x', [{ '@type': 'type.googleapis.com/google.rpc.BadRequest', fieldViolations: [{ field: 'message.token', description: TOKEN }] }]), 'drop'],
      [fcmError(403, 'PERMISSION_DENIED', 'SENDER_ID_MISMATCH'), 'drop'],
      [fcmError(400, 'INVALID_ARGUMENT', undefined, `Invalid value 'The private words' for ${TOKEN}`, [{ fieldViolations: [{ field: 'message.data[0].value' }] }]), 'failed'],
      [fcmError(429, 'RESOURCE_EXHAUSTED', 'QUOTA_EXCEEDED', 'Device quota exceeded.'), 'limited'],
      [fcmError(401, 'UNAUTHENTICATED', 'THIRD_PARTY_AUTH_ERROR'), 'failed'],
    ] as const;
    for (const [a, status] of cases) {
      google.answer = () => a;
      expect(await s.send(message())).toEqual({ status });
    }
    expect(s.ready).toBe(true);
    nothingSaid();
  });

  it('Firebase down: after three failures nothing is sent to it until a wait is over, longer each time, then all is well again', async () => {
    const s = sender();
    google.answer = () => fcmError(503, 'UNAVAILABLE', 'UNAVAILABLE');
    for (let i = 0; i < 3; i += 1) expect(await s.send(message())).toEqual({ status: 'retry', retryAfter: 10 });
    expect(google.sends).toHaveLength(3);
    await Promise.all(Array.from({ length: 100 }, () => s.send(message())));
    expect(google.sends).toHaveLength(3);
    const waits: number[] = [];
    for (let i = 0; i < 8; i += 1) { clock += (waits.at(-1) ?? 10) * 1000; const r = await s.send(message()); waits.push((r as { retryAfter: number }).retryAfter); }
    expect(waits).toEqual([20, 40, 80, 160, 300, 300, 300, 300]);
    expect(google.sends).toHaveLength(11);
    google.answer = () => ({ status: 200 });
    clock += 300_000;
    expect(await s.send(message())).toEqual({ status: 'sent' });
    expect(await s.send(message())).toEqual({ status: 'sent' });
    nothingSaid();
  });

  it('"too many": everything waits a minute at least, or what Retry-After says', async () => {
    google.answer = () => fcmError(429, 'RESOURCE_EXHAUSTED', 'QUOTA_EXCEEDED');
    const a = sender();
    expect(await a.send(message())).toEqual({ status: 'retry', retryAfter: 60 });
    clock += 30_000;
    expect(await a.send(message())).toEqual({ status: 'retry', retryAfter: 30 });
    expect(google.sends).toHaveLength(1);
    google.answer = () => ({ ...fcmError(503, 'UNAVAILABLE'), headers: { 'retry-after': '90' } });
    const b = sender();
    expect(await b.send(message())).toEqual({ status: 'retry', retryAfter: 90 });
    expect(await b.send(message())).toEqual({ status: 'retry', retryAfter: 90 });
    expect(google.sends).toHaveLength(2);
  });

  it('Google unreachable, or its token endpoint failing, is a retry and never a word of the request', async () => {
    const s = sender({ fetch: (() => Promise.reject(new Error(`connect failed for ${TOKEN}`))) as typeof fetch });
    expect(await s.send(message())).toMatchObject({ status: 'retry' });
    google.tokenAnswer = () => ({ status: 500, body: '<html>oops</html>' });
    expect(await sender().send(message())).toMatchObject({ status: 'retry' });
    expect(log.length).toBeGreaterThan(0);
    nothingSaid();
  });

  it('a key Google refuses turns notifications off, asked again every ten minutes only', async () => {
    for (const refuse of [
      () => { google.tokenAnswer = () => ({ status: 400, body: { error: 'invalid_grant', error_description: `Invalid grant: account not found ${ACCOUNT_FILE.client_email}` } }); },
      () => { google.tokenAnswer = () => null; google.answer = () => fcmError(403, 'PERMISSION_DENIED', undefined, `Permission 'cloudmessaging.messages.create' denied for ${ACCOUNT_FILE.client_email}`); },
    ]) {
      refuse();
      const s = sender();
      expect(await s.check()).toBe('refused');
      expect(s.ready).toBe(false);
      const before = s.calls.token + s.calls.send;
      expect(await s.send(message())).toEqual({ status: 'off', retryAfter: 600 });
      expect(s.calls.token + s.calls.send).toBe(before);
      google.tokenAnswer = () => null;
      google.answer = () => ({ status: 200 });
      clock += 600_000;
      expect(await s.send(message())).toEqual({ status: 'sent' });
      expect(s.ready).toBe(true);
    }
    expect(log.join('\n')).toMatch(/invalid_grant[\s\S]*PERMISSION_DENIED/);
    nothingSaid();
  });

  it('checks the key without sending anything', async () => {
    const s = sender();
    expect(await s.check()).toBe('ok');
    expect(google.sends).toHaveLength(1);
    expect(google.sends[0]).toMatchObject({ validateOnly: true });
    expect(google.sends[0]!.message.token).toBeUndefined();
  });

  it('holds only so many on their way at once', async () => {
    const s = sender({ inFlight: 3 });
    const r = await Promise.all(Array.from({ length: 5 }, () => s.send(message())));
    expect(r.filter((x) => x.status === 'sent')).toHaveLength(3);
    expect(r.filter((x) => x.status === 'retry')).toHaveLength(2);
  });
});

/* ------------------------------------------------------------------ /push */

type Res = { status: number; json: PushResponse & PushRefusal; headers: Headers };
const read = async (r: Response): Promise<Res> => ({ status: r.status, json: (await r.json()) as Res['json'], headers: r.headers });

class Computer {
  constructor(private url: string, readonly id: Identity = createIdentity(), public ticket: string | null = null, private ip = '10.0.0.1') { this.ticket ??= ticketFor(this.id); }
  async nonce(): Promise<string> { return (await read(await fetch(`${this.url}/push`, { headers: { 'x-forwarded-for': this.ip } }))).json.nonce!; }
  async raw(body: string, headers: Record<string, string>): Promise<Res> {
    return read(await fetch(`${this.url}/push`, { method: 'POST', body, headers: { 'x-forwarded-for': this.ip, ...headers } }));
  }
  headers(nonce: string, body: string): Record<string, string> {
    return { ...signPush(this.id.edSecret, this.id.edPublic, nonce, new TextEncoder().encode(body)), ...(this.ticket ? { [CONNECT_TICKET_HEADER]: this.ticket } : {}) };
  }
  async push(messages: unknown, nonce?: string): Promise<Res> {
    const body = JSON.stringify({ messages });
    return this.raw(body, this.headers(nonce ?? await this.nonce(), body));
  }
}

const start = (o: ConfigOverrides = {}, s: FcmSender | null = sender({ now: Date.now })) => startRelay(o, { push: s, log: (l) => log.push(l) });

describe('/push: who may send', () => {
  it('takes a signed request with a pass, and hands the next nonce with each answer', async () => {
    const { httpUrl, relay } = await start();
    const c = new Computer(httpUrl);
    const a = await c.push([message(), message({ token: 'other-phone', title: undefined })]);
    expect(a).toMatchObject({ status: 200, json: { results: [{ status: 'sent' }, { status: 'sent' }] } });
    expect(await c.push([message()], a.json.nonce)).toMatchObject({ status: 200 });
    expect(google.sends.map((s) => s.token)).toEqual([TOKEN, 'other-phone', TOKEN]);
    expect(google.sends[1]!.message.notification).toEqual({ body: 'The private words 12345' });
    expect(relay.stats().push).toMatchObject({ on: true, requests: 2, sent: 3 });
    expect(await (await fetch(`${httpUrl}/health`)).json()).toEqual({ ok: true, push: true });
    nothingSaid();
  });

  it('refuses a request without the proof, or with a wrong one: no nonce, a made-up one, a used one, another body, another key', async () => {
    const { httpUrl } = await start({ limits: { authFailsPerMin: 100 } });
    const c = new Computer(httpUrl);
    const body = JSON.stringify({ messages: [message()] });
    const n = await c.nonce();
    const good = c.headers(n, body);
    const other = new Computer(httpUrl);
    const madeUp = Buffer.from(n, 'base64url'); madeUp[8]! ^= 1;
    const wrong: Array<[string, Record<string, string>]> = [
      [body, {}],
      [body, { ...good, [PUSH_HEADER.nonce]: '' }],
      [body, { ...good, [PUSH_HEADER.sig]: 'AAAA' }],
      [body, c.headers(madeUp.toString('base64url'), body)],
      [body.replace('12345', '99999'), good],
      [body, { ...good, [PUSH_HEADER.key]: other.headers(n, body)[PUSH_HEADER.key]! }],
    ];
    for (const [b, h] of wrong) {
      const r = await c.raw(b, h);
      expect(r).toMatchObject({ status: 401, json: { error: 'auth' } });
      expect(r.json.nonce).toBeTruthy();
    }
    expect(google.sends).toHaveLength(0);
    // the right one still works, once; replayed, and in another spelling of the same bytes, it doesn't
    expect((await c.raw(body, good)).status).toBe(200);
    expect((await c.raw(body, good)).status).toBe(401);
    const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const respelt = n.slice(0, -1) + abc[abc.indexOf(n.at(-1)!) ^ 1]!;
    expect(Buffer.from(respelt, 'base64url')).toEqual(Buffer.from(n, 'base64url'));
    expect((await c.raw(body, { ...good, [PUSH_HEADER.nonce]: respelt })).status).toBe(401);
    expect(google.sends).toHaveLength(1);
  });

  it('a nonce lives five minutes, and not past a restart', async () => {
    let t = Date.now();
    const a = await startRelay({}, { push: sender({ now: Date.now }), now: () => t });
    const c = new Computer(a.httpUrl, undefined, null);
    const [n1, n2] = [await c.nonce(), await c.nonce()];
    t += 4 * 60_000;
    expect((await c.push([message()], n1)).status).toBe(200);
    t += 61_000;
    expect((await c.push([message()], n2)).status).toBe(401);
    const b = await start();
    expect((await new Computer(b.httpUrl, c.id).push([message()], await c.nonce())).status).toBe(401);
  });

  it('refuses a computer without a pass of its own in force, even where the relay lets one in without', async () => {
    for (const tickets of ['require', 'allow', 'off'] as const) {
      const { httpUrl } = await start({ tickets });
      const id = createIdentity();
      for (const t of ['', 'v1.x.y', ticketFor(id, { secret: OTHER_SECRET }), ticketFor(createIdentity()), ticketFor(id, { expiresAt: Date.now() - 1000 })]) {
        const r = await new Computer(httpUrl, id, t).push([message()]);
        expect(r).toMatchObject({ status: 403, json: { error: 'blocked', retryAfter: 600 } });
      }
    }
    expect(google.sends).toHaveLength(0);
  });

  it('slows an address that keeps sending wrong signatures', async () => {
    const { httpUrl } = await start({ limits: { authFailsPerMin: 2 } });
    const c = new Computer(httpUrl);
    const statuses: number[] = [];
    for (let i = 0; i < 4; i += 1) { const n = await c.nonce(); statuses.push((await c.raw('{"messages":[1]}', c.headers(n, 'other'))).status); }
    expect(statuses).toEqual([401, 401, 429, 429]);
  });
});

describe('/push: limits', () => {
  it('per address, before anything is read', async () => {
    const { httpUrl } = await start({ limits: { pushCallsPerIpPerMin: 3 } });
    const c = new Computer(httpUrl);
    for (let i = 0; i < 3; i += 1) await c.nonce();
    const r = await read(await fetch(`${httpUrl}/push`, { headers: { 'x-forwarded-for': '10.0.0.1' } }));
    expect(r).toMatchObject({ status: 429, json: { error: 'rate_limited' } });
    expect(Number(r.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await new Computer(httpUrl, undefined, null, '10.0.0.2').nonce()).toBeTruthy();
  });

  it('per computer, per account over all its computers, and per phone whoever sends', async () => {
    const one = await start({ limits: { pushCallsPerComputerPerMin: 2 } });
    const c = new Computer(one.httpUrl);
    expect([(await c.push([message()])).status, (await c.push([message()])).status, (await c.push([message()])).status]).toEqual([200, 200, 429]);
    expect((await new Computer(one.httpUrl).push([message()])).status).toBe(200);

    const two = await start({ limits: { pushesPerAccountPerMin: 3 } });
    const [a, b] = [createIdentity(), createIdentity()];
    expect((await new Computer(two.httpUrl, a, ticketFor(a, { account: 'acc_x' })).push([message(), message()])).status).toBe(200);
    expect((await new Computer(two.httpUrl, b, ticketFor(b, { account: 'acc_x' })).push([message(), message()]))).toMatchObject({ status: 429, json: { error: 'rate_limited' } });
    expect((await new Computer(two.httpUrl, b, ticketFor(b, { account: 'acc_y' })).push([message()])).status).toBe(200);

    google.sends = [];
    const three = await start({ limits: { pushesPerPhonePerMin: 3 } });
    const first = await new Computer(three.httpUrl).push([message(), message()]);
    const second = await new Computer(three.httpUrl).push([message(), message(), message({ token: 'another-phone' })]);
    expect([...first.json.results, ...second.json.results].map((r) => r.status)).toEqual(['sent', 'sent', 'sent', 'limited', 'sent']);
    expect(google.sends).toHaveLength(4);
    nothingSaid();
  });

  it('refuses a request over the size, said beforehand or not', async () => {
    const { httpUrl } = await start();
    const c = new Computer(httpUrl);
    expect(await c.push([message({ body: 'x'.repeat(PUSH_LIMITS.bodyBytes) })])).toMatchObject({ status: 413, json: { error: 'too_big' } });
    const chunked = await new Promise<number>((resolve, reject) => {
      const r = request(`${httpUrl}/push`, { method: 'POST' }, (res) => { res.resume(); resolve(res.statusCode!); });
      r.on('error', reject);
      for (let i = 0; i < 5; i += 1) r.write(Buffer.alloc(10_000, 120));
    });
    expect(chunked).toBe(413);
    expect(google.sends).toHaveLength(0);
  });

  it('takes one to ten messages, cuts long texts, and lets only the contract’s fields through', async () => {
    const { httpUrl } = await start();
    const c = new Computer(httpUrl);
    for (const m of [undefined, [], 'x', Array.from({ length: 11 }, () => message())]) expect(await c.push(m)).toMatchObject({ status: 400, json: { error: 'bad_request' } });
    const n = await c.nonce();
    expect((await c.raw('{not json', c.headers(n, '{not json'))).status).toBe(400);
    const r = await c.push([
      { ...message({ title: 'ع'.repeat(300), body: `${'x'.repeat(PUSH_LIMITS.text - 1)}😀 and more` }), topic: 'everyone', android: { priority: 'NORMAL' }, data: { ...message().data, 'google.x': '1', extra: 'y' } },
      message({ platform: 'ios' }),
      message({ token: 'has a space' }),
      message({ data: { nid: 'n', kind: 'advert' as never, deviceId: 'd' } }),
      message({ body: ' \n ' }),
      null,
    ]);
    expect(r.json.results.map((x) => x.status)).toEqual(['sent', 'failed', 'failed', 'failed', 'failed', 'failed']);
    expect(google.sends).toHaveLength(1);
    const m = google.sends[0]!.message;
    expect(m.notification.title).toHaveLength(PUSH_LIMITS.title);
    expect(m.notification.body).toBe('x'.repeat(PUSH_LIMITS.text - 1));
    expect(Object.keys(m).sort()).toEqual(['android', 'data', 'notification', 'token']);
    expect(Object.keys(m.data).sort()).toEqual(['botId', 'deviceId', 'kind', 'nid', 'tag', 'threadId']);
    // Firebase takes at most 4096 bytes of payload
    expect(Buffer.byteLength(JSON.stringify({ n: m.notification, d: m.data }))).toBeLessThan(4096);
    nothingSaid();
  });
});

describe('/push: when notifications can’t go', () => {
  it('without a key the relay runs, /health says push is off, and /push says so for an hour', async () => {
    const { httpUrl } = await start({}, null);
    expect(await (await fetch(`${httpUrl}/health`)).json()).toEqual({ ok: true, push: false });
    for (const method of ['GET', 'POST']) {
      const r = await read(await fetch(`${httpUrl}/push`, { method }));
      expect(r).toMatchObject({ status: 503, json: { error: 'push_unavailable' } });
      expect(r.json.retryAfter).toBeGreaterThanOrEqual(3600);
    }
    expect((await fetch(`${httpUrl}/push`, { method: 'PUT' })).status).toBe(405);
  });

  it('a key Google refuses: the same answer, /health false, and nothing about the key anywhere', async () => {
    google.answer = () => fcmError(403, 'PERMISSION_DENIED', undefined, ACCOUNT_FILE.client_email);
    const { httpUrl } = await start();
    const c = new Computer(httpUrl);
    const r = await c.push([message()]);
    expect(r).toMatchObject({ status: 503, json: { error: 'push_unavailable' } });
    expect(await (await fetch(`${httpUrl}/health`)).json()).toEqual({ ok: true, push: false });
    expect((await fetch(`${httpUrl}/push`)).status).toBe(503);
    expect(JSON.stringify(r.json)).not.toContain('labib-test');
    nothingSaid();
  });

  it('tells the computer of a dead token, and of one to try again', async () => {
    google.answer = (s) => (s.token === 'dead' ? UNREGISTERED : s.token === 'busy' ? fcmError(500, 'INTERNAL') : { status: 200 });
    const { httpUrl } = await start();
    const r = await new Computer(httpUrl).push([message(), message({ token: 'dead' }), message({ token: 'busy' })]);
    expect(r.json.results).toEqual([{ status: 'sent' }, { status: 'drop' }, { status: 'retry', retryAfter: 10 }]);
  });

  it('a deploy waits for the messages on their way, and sends new ones to the next instance', async () => {
    let release = () => undefined as void;
    const gate = new Promise<void>((r) => { release = r; });
    const slow = { ready: true, offFor: 0, send: async () => { await gate; return { status: 'sent' as const }; } };
    const { httpUrl, relay } = await startRelay({}, { push: slow });
    const c = new Computer(httpUrl);
    const n = await c.nonce();
    const going = c.push([message()], n);
    await sleep(50);
    const draining = relay.drain(1);
    await until(() => relay.stats().draining);
    expect(await read(await fetch(`${httpUrl}/push`))).toMatchObject({ status: 429, json: { error: 'rate_limited' } });
    release();
    expect((await going).json.results).toEqual([{ status: 'sent' }]);
    await draining;
  });
});
