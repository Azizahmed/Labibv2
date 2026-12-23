/** `CloudApi.overview`: one request where the backend has `/v1/overview`; the parts, once it said 404, for an older one. */
import { describe, expect, it } from 'vitest';
import { LANGUAGE_HEADER } from '@appubot/protocol';
import { CloudApi } from './cloudApi';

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
