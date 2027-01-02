/** `CloudApi.overview`: one request where the backend has `/v1/overview`; the parts, once it said 404, for an older one. */
import { describe, expect, it } from 'vitest';
import { LANGUAGE_HEADER } from '@appubot/protocol';
import { CloudApi, startPkce } from './cloudApi';

// LABIB
describe('the sign-in page’s address', () => {
  it('says the app’s language when it is known, and nothing about it otherwise', async () => {
    const ar = new URL((await startPkce('https://run.test/', undefined, undefined, 'ar')).url);
    expect([ar.origin, ar.pathname, ar.searchParams.get('lang')]).toEqual(['https://run.test', '/sign-in', 'ar']);
    expect(ar.searchParams.get('challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(new URL((await startPkce('https://run.test')).url).searchParams.has('lang')).toBe(false);
  });
});

const account = { id: 'acc_1', email: 'you@example.com', createdAt: 1, signupsOpen: true, emailVerified: true, teams: [{ id: 'team_1', name: 'Acme', role: 'admin', members: 1 }] };
const computer = { state: 'running', noticeSeq: 0 };
const team = { id: 'team_1', name: 'Acme', role: 'admin', members: 1, used: 1, minMembers: 2, maxMembers: 5, people: [], canManage: true };

function backend(withOverview: boolean) {
  const paths: string[] = [];
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const fetch = (async (input: string | URL | Request) => {
    const path = new URL(String(input)).pathname.replace(/^\/v1/, '');
    paths.push(path);
    if (path === '/overview') return withOverview ? json(200, { account, computer, teams: [{ team, computer }] }) : json(404, { error: { code: 'not_found', message: 'No such route.' } });
    if (path === '/account') return json(200, account);
    if (path === '/computer' || path === '/teams/team_1/computer') return json(200, computer);
    if (path === '/teams/team_1') return json(200, team);
    return json(404, { error: { code: 'not_found', message: 'No such route.' } });
  }) as typeof globalThis.fetch;
  return { paths, api: new CloudApi({ baseUrl: 'https://cloud.test', token: 'cs_x', fetch }) };
}

describe('CloudApi.overview', () => {
  it('is one request on a backend that has it', async () => {
    const b = backend(true);
    expect(await b.api.overview()).toMatchObject({ account: { email: 'you@example.com' }, computer: { state: 'running' }, teams: [{ team: { name: 'Acme' }, computer: { state: 'running' } }] });
    expect(b.paths).toEqual(['/overview']);
  });

  it('reads the parts from an older backend, and stops asking for /overview', async () => {
    const b = backend(false);
    const o = await b.api.overview();
    expect(o).toMatchObject({ account: { email: 'you@example.com' }, teams: [{ team: { name: 'Acme' } }] });
    expect(o.failedTeams).toBeUndefined();
    b.paths.length = 0;
    await b.api.overview();
    expect(b.paths.sort()).toEqual(['/account', '/computer', '/teams/team_1', '/teams/team_1/computer']);
  });
});

// LABIB: a team's plan that ended
describe('CloudApi.startTeamAgain', () => {
  it('asks for the team’s checkout, and reads the flag that says it may', async () => {
    const seen: string[] = [];
    const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      seen.push(`${init?.method} ${path}`);
      const body = path.endsWith('/start-again') ? { checkoutUrl: 'https://pay.test/p', sessionId: 'pay_1' } : { ...team, id: 'team/1', status: 'ended', startAgain: true };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof globalThis.fetch;
    const api = new CloudApi({ baseUrl: 'https://cloud.test', token: 'cs_x', fetch });
    expect(await api.team('team/1')).toMatchObject({ status: 'ended', startAgain: true });
    expect(await api.startTeamAgain('team/1')).toEqual({ checkoutUrl: 'https://pay.test/p', sessionId: 'pay_1' });
    expect(seen).toEqual(['GET /v1/teams/team%2F1', 'POST /v1/teams/team%2F1/billing/start-again']);
  });
});

// LABIB: the backend tells the cloud computer the language its agents write in
describe('CloudApi says the app’s language', () => {
  it('once, again when it changes or another account signs in, and not before it is known or taken', async () => {
    const heard: (string | null)[] = [];
    let status = 200;
    let language: string | undefined;
    const fetch = (async (_: unknown, init?: RequestInit) => {
      heard.push(new Headers(init?.headers).get(LANGUAGE_HEADER));
      return new Response(JSON.stringify(status === 200 ? account : {}), { status });
    }) as typeof globalThis.fetch;
    const api = new CloudApi({ baseUrl: 'https://cloud.test', token: 'cs_x', fetch, language: () => language });
    const ask = async () => { await api.account().catch(() => undefined); return heard.at(-1); };
    expect(await ask()).toBeNull();
    language = 'ar'; status = 500;
    expect(await ask()).toBe('ar');
    status = 200;
    expect(await ask()).toBe('ar');
    expect(await ask()).toBeNull();
    language = 'en';
    expect(await ask()).toBe('en');
    expect(await ask()).toBeNull();
    api.setToken('cs_y');
    expect(await ask()).toBe('en');
  });
});

// LABIB: Labib's backend has no `/auth/firebase` (AppuBot's Firebase sign-in); the apps sign in through its page and PKCE
describe('CloudApi sign-in', () => {
  it('has no Firebase sign-in', () => {
    expect('signInWithFirebase' in CloudApi.prototype).toBe(false);
    expect(typeof CloudApi.prototype.redeemGrant).toBe('function');
  });
});

// LABIB: a call's reading heard while the server makes it (`POST /v1/voice/speak/stream`)
describe('CloudApi.voiceSpeakStream', () => {
  const allowance = { available: true, remainingSeconds: 899, free: { seconds: 900, usedSeconds: 1 }, bought: { seconds: 0, usedSeconds: 0 }, extraHour: { amount: 1000, currency: 'SAR', display: 'SAR 10', interval: 'once', taxInclusive: true } };
  const b64 = (samples: number[]) => Buffer.from(new Int16Array(samples).buffer).toString('base64');
  /** a server that writes `chunks` one after another (a line may be split across two) */
  const serving = (status: number, chunks: string[], headers: Record<string, string> = { 'content-type': 'application/x-ndjson' }) => {
    const asked: { path: string; body: unknown }[] = [];
    const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      asked.push({ path: new URL(String(input)).pathname, body: JSON.parse(String(init?.body)) });
      const enc = new TextEncoder();
      return new Response(new ReadableStream<Uint8Array>({ start(c) { for (const x of chunks) c.enqueue(enc.encode(x)); c.close(); } }), { status, headers });
    }) as typeof globalThis.fetch;
    return { asked, api: new CloudApi({ baseUrl: 'https://cloud.test', token: 'cs_x', fetch }) };
  };

  it('hands on each piece as its line arrives, whole samples in order, and answers with the last line', async () => {
    const a = JSON.stringify({ audio: b64([1, 2, 3]), sampleRate: 24_000 });
    const b = JSON.stringify({ audio: b64([4]), sampleRate: 24_000 });
    const done = JSON.stringify({ done: true, durationMs: 4, allowance, timing: { warm: true, readyMs: 0, firstMs: 300, totalMs: 900 } });
    // the second line comes split in two, the last without a newline
    const s = serving(200, [`${a}\n${b.slice(0, 10)}`, `${b.slice(10)}\n`, done]);
    const got: number[][] = [];
    const r = await s.api.voiceSpeakStream({ text: 'مرحبا', language: 'ar' }, (pcm, rate) => { expect(rate).toBe(24_000); got.push([...new Int16Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 2)]); });
    expect(got).toEqual([[1, 2, 3], [4]]);
    expect(r).toMatchObject({ done: true, durationMs: 4, timing: { warm: true, firstMs: 300 } });
    expect(s.asked).toEqual([{ path: '/v1/voice/speak/stream', body: { text: 'مرحبا', language: 'ar' } }]);
  });

  it('fails with the server’s own code: refused before any audio, a failure in a line, a server from before, a stream that breaks off', async () => {
    const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: { code: string }) => e.code);
    const none = () => undefined;
    expect(await code(serving(402, [JSON.stringify({ error: { code: 'voice_allowance_ended', message: 'Used up.' } })], { 'content-type': 'application/json' }).api.voiceSpeakStream({ text: 'x' }, none))).toBe('voice_allowance_ended');
    expect(await code(serving(200, [`${JSON.stringify({ error: { code: 'voice_unavailable', message: 'No.' } })}\n`]).api.voiceSpeakStream({ text: 'x' }, none))).toBe('voice_unavailable');
    expect(await code(serving(404, ['Not Found'], { 'content-type': 'text/plain' }).api.voiceSpeakStream({ text: 'x' }, none))).toBe('not_found');
    expect(await code(serving(200, [`${JSON.stringify({ audio: b64([1]), sampleRate: 24_000 })}\n`]).api.voiceSpeakStream({ text: 'x' }, none))).toBe('network');
  });
});

// LABIB: confirming the account's email (docs/contracts/backend-api.md, "Whose email it is")
describe('CloudApi confirms the account’s email', () => {
  const answering = (status: number, body: unknown) => {
    const asked: { path: string; body: unknown }[] = [];
    let out = 0;
    const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      asked.push({ path: new URL(String(input)).pathname, body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify(body), { status });
    }) as typeof globalThis.fetch;
    return { asked, signedOut: () => out, api: new CloudApi({ baseUrl: 'https://cloud.test', token: 'cs_x', fetch, onUnauthorized: () => { out += 1; } }) };
  };
  const refusal = (reason?: string, more: object = {}) => ({ error: { code: 'invalid_request', message: 'No.', ...(reason ? { reason } : {}), ...more } });

  it('asks for a code: sent with its wait, confirmed already, too soon, an address mail can’t reach', async () => {
    const sent = answering(200, { sent: true, emailVerified: false, ttlSeconds: 600, waitSeconds: 45, password: false });
    expect(await sent.api.emailCode()).toEqual({ state: 'sent', wait: 45 });
    expect(sent.asked).toEqual([{ path: '/v1/account/verify-email/request', body: {} }]);
    // a server from before it said how long
    expect(await answering(200, { sent: true, emailVerified: false, ttlSeconds: 600 }).api.emailCode()).toEqual({ state: 'sent', wait: 30 });
    expect(await answering(200, { sent: false, emailVerified: true, ttlSeconds: 0 }).api.emailCode()).toEqual({ state: 'verified' });
    expect(await answering(429, { error: { code: 'rate_limited', message: 'Wait.', retryAfter: 11.2 } }).api.emailCode()).toEqual({ state: 'wait', wait: 12 });
    expect(await answering(400, refusal('undeliverable')).api.emailCode()).toEqual({ state: 'undeliverable' });
    await expect(answering(404, { error: { code: 'not_found', message: 'No such route.' } }).api.emailCode()).rejects.toMatchObject({ code: 'not_found' });
    await expect(answering(502, { error: { code: 'provider_error', message: 'Down.' } }).api.emailCode()).rejects.toMatchObject({ code: 'provider_error' });
  });

  it('sends a report to support, marked as the app’s, and keeps only its number', async () => {
    const r = answering(200, { ref: 'S-1001', id: 'ops_1' });
    expect(await r.api.report({ category: 'problem', text: 'It stopped.', app: 'Labib 1' })).toEqual({ ref: 'S-1001' });
    expect(r.asked).toEqual([{ path: '/v1/support/reports', body: { category: 'problem', text: 'It stopped.', app: 'Labib 1', channel: 'app' } }]);
  });

  it('gives the code back, with the password only where there is one, and tells the refusals apart', async () => {
    const ok = answering(200, account);
    expect(await ok.api.confirmEmail('123456')).toMatchObject({ state: 'verified', account: { emailVerified: true } });
    await ok.api.confirmEmail('123456', 'a password');
    expect(ok.asked.map((a) => a.body)).toEqual([{ code: '123456' }, { code: '123456', password: 'a password' }]);
    for (const reason of ['code', 'expired', 'password']) {
      const b = answering(400, refusal(reason));
      expect(await b.api.confirmEmail('123456')).toEqual({ state: reason });
      expect(b.signedOut()).toBe(0);
    }
    expect(await answering(429, { error: { code: 'rate_limited', message: 'Wait.', retryAfter: 60 } }).api.confirmEmail('123456')).toEqual({ state: 'wait', wait: 60 });
    await expect(answering(400, refusal()).api.confirmEmail('123456')).rejects.toMatchObject({ code: 'invalid_request' });
  });

  it('reads an account that says nothing of it, or says it in a way this app doesn’t know', async () => {
    const read = async (more: object) => { const { emailVerified: _, ...old } = account; return new CloudApi({ baseUrl: 'https://cloud.test', token: 'cs_x', fetch: (async () => new Response(JSON.stringify({ ...old, ...more }))) as unknown as typeof globalThis.fetch }).account(); };
    expect(await read({})).not.toHaveProperty('confirmEmail');
    expect((await read({ emailVerified: false, confirmEmail: { password: true, codeUntil: 5 } })).confirmEmail).toEqual({ password: true, codeUntil: 5 });
    expect((await read({ emailVerified: false, confirmEmail: 'later' })).confirmEmail).toBeUndefined();
  });
});

// LABIB: a notice's kind this app doesn't know would refuse the whole answer, so it says which newer ones it can read
it('CloudApi.notices names the newer kinds it can read', async () => {
  const asked: string[] = [];
  const fetch = (async (input: string | URL | Request) => { asked.push(new URL(String(input)).search); return Response.json({ seq: 4, items: [{ seq: 4, at: 1, bot: 'Labib', kind: 'out_of_memory' }] }); }) as typeof globalThis.fetch;
  const api = new CloudApi({ baseUrl: 'https://cloud.test', token: 'cs_x', fetch });
  expect((await api.notices(3)).items.map((n) => n.kind)).toEqual(['out_of_memory']);
  expect(asked).toEqual(['?after=3&kinds=out_of_memory']);
});

// LABIB: the phone's own sign-in screen
describe('signing in with an emailed code', () => {
  it('asks with no session, and keeps the one the code gives', async () => {
    const seen: { path: string; auth: string | null; body: unknown }[] = [];
    const api = new CloudApi({
      baseUrl: 'https://cloud.test',
      fetch: (async (input: string | URL | Request, init?: RequestInit) => {
        const path = new URL(String(input)).pathname;
        seen.push({ path, auth: new Headers(init?.headers).get('authorization'), body: init?.body ? JSON.parse(String(init.body)) : undefined });
        const out = path.endsWith('/request') ? { sent: true } : path.endsWith('/verify') ? { token: 'cs_new', session: { account, device: { id: 'd1', name: 'Pixel 9', platform: 'android', current: true, createdAt: 1, lastSeenAt: 1 }, expiresAt: 9 } } : account;
        return new Response(JSON.stringify(out), { status: 200, headers: { 'content-type': 'application/json' } });
      }) as typeof globalThis.fetch,
    });
    await api.askSignInCode('you@example.com', 'ar');
    await api.signInWithCode('you@example.com', '123456', { name: 'Pixel 9', platform: 'android' });
    await api.account();
    expect(seen).toMatchObject([
      { path: '/v1/auth/otp/request', auth: null, body: { identifier: 'you@example.com', locale: 'ar' } },
      { path: '/v1/auth/otp/verify', auth: null, body: { identifier: 'you@example.com', code: '123456', device: { name: 'Pixel 9', platform: 'android' } } },
      { path: '/v1/account', auth: 'Bearer cs_new' },
    ]);
  });
});
