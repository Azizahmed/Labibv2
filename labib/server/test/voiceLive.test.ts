// A live call (item 83): `/v1/voice/live` as a WebSocket, against the fake voice. Who may call, what it costs, the
// frames both ways, the server's own count of the voice and its cut at the allowance's end, a tool called and answered,
// and nothing secret or said in the log.
import { connect as netConnect, type AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { serve } from '@hono/node-server';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { CloudVoiceLiveClientFrame, CloudVoiceLiveServerFrame } from '@appubot/protocol';
import { FakeLiveProvider } from '../src/adapters/speech/fake';
import { GeminiLiveProvider } from '../src/adapters/speech/geminiLive';
import type { LiveSocket } from '../src/adapters/speech/gemini';
import { SpeechError, type LiveEvents } from '../src/adapters/speech/types';
import { backendTokenFor } from '../src/context';
import { attachVoiceLive, scrubToken } from '../src/http/live';
import { harness, subscribe } from './helpers';

const open: (() => Promise<void>)[] = [];
afterEach(async () => { for (const f of open.splice(0)) await f(); });

async function calling(env: Record<string, string> = {}, relay: Parameters<typeof attachVoiceLive>[2] = {}) {
  const live = new FakeLiveProvider();
  const h = await harness(env, undefined, { live });
  const server = serve({ fetch: h.app.fetch, port: 0, hostname: '127.0.0.1' }) as Server;
  await new Promise<void>((r) => server.once('listening', () => r()));
  const relayed = attachVoiceLive(server, h.services, relay);
  open.push(async () => { await relayed.close(); await new Promise<void>((r) => server.close(() => r())); });
  const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/v1/voice/live`;
  return { h, live, url };
}

/** a call's socket: every frame it got, and a wait for the next one that fits */
function dial(url: string, token?: string, query = '') {
  const ws = new WebSocket(url + query, token ? { headers: { authorization: `Bearer ${token}` } } : {});
  const frames: CloudVoiceLiveServerFrame[] = [];
  const waiters: { fits: (f: CloudVoiceLiveServerFrame) => boolean; ok: (f: CloudVoiceLiveServerFrame) => void }[] = [];
  let closed: { code: number; reason: string } | null = null;
  const closing: ((c: { code: number; reason: string }) => void)[] = [];
  ws.on('message', (d) => {
    const f = JSON.parse(d.toString()) as CloudVoiceLiveServerFrame;
    frames.push(f);
    for (const w of waiters.filter((x) => x.fits(f))) { waiters.splice(waiters.indexOf(w), 1); w.ok(f); }
  });
  ws.on('close', (code, reason) => { closed = { code, reason: reason.toString() }; for (const c of closing) c(closed); });
  ws.on('error', () => undefined);
  open.push(async () => { ws.terminate(); });
  return {
    ws, frames,
    opened: () => new Promise<void>((r) => (ws.readyState === ws.OPEN ? r() : ws.once('open', () => r()))),
    send: (f: CloudVoiceLiveClientFrame) => ws.send(JSON.stringify(f)),
    next: <T extends CloudVoiceLiveServerFrame['type']>(type: T, from = 0) => new Promise<Extract<CloudVoiceLiveServerFrame, { type: T }>>((ok, no) => {
      const had = frames.slice(from).find((f) => f.type === type);
      if (had) { ok(had as never); return; }
      const t = setTimeout(() => no(new Error(`no ${type} frame; got ${frames.map((f) => f.type).join(',')}`)), 5000);
      waiters.push({ fits: (f) => f.type === type, ok: (f) => { clearTimeout(t); ok(f as never); } });
    }),
    closed: () => new Promise<{ code: number; reason: string }>((r) => (closed ? r(closed) : closing.push(r))),
  };
}

/** `ms` of 16 kHz 16-bit mono: a tone (speech, to the fake) or silence */
const mic = (ms: number, loud = true): string => {
  const pcm = new Int16Array(ms * 16);
  if (loud) for (let i = 0; i < pcm.length; i++) pcm[i] = Math.round(8000 * Math.sin(i / 5));
  return Buffer.from(pcm.buffer).toString('base64');
};
const ASK_AGENT = { name: 'ask_agent', description: 'Hand real work to the agent.', parameters: { type: 'object', properties: { task: { type: 'string' } }, required: ['task'] }, behavior: 'NON_BLOCKING' as const };

async function started(url: string, token: string, start: Partial<Extract<CloudVoiceLiveClientFrame, { type: 'start' }>> = {}) {
  const c = dial(url, token);
  await c.opened();
  c.send({ type: 'start', language: 'ar', ...start });
  await c.next('ready');
  return c;
}

/** what nothing caught while `run` went on: each of these would end the app */
async function uncaughtDuring(run: () => Promise<void>): Promise<string[]> {
  const caught: string[] = [];
  const before = process.listeners('uncaughtException');
  process.removeAllListeners('uncaughtException');
  process.on('uncaughtException', (e) => { caught.push(e.message); });
  try { await run(); } finally {
    process.removeAllListeners('uncaughtException');
    for (const l of before) process.on('uncaughtException', l);
  }
  return caught;
}

/** asks for a WebSocket at `path` and, once refused, breaks the connection off (a reset, not a goodbye) */
const refusedThenGone = (port: number, path: string) => new Promise<string>((resolve, reject) => {
  const s = netConnect({ port, host: '127.0.0.1', allowHalfOpen: true }, () => s.write(`GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\n\r\n`));
  s.on('error', reject);
  s.once('data', (d) => { s.resetAndDestroy(); setTimeout(() => resolve(d.toString().split('\r\n')[0]!), 100); });
});

describe('a live call: who may call', () => {
  it('outlives a refused socket that breaks off instead of saying goodbye', async () => {
    const { url } = await calling();
    const port = Number(new URL(url).port);
    const caught = await uncaughtDuring(async () => {
      for (let i = 0; i < 10; i++) expect(await refusedThenGone(port, '/nope')).toMatch(/ 404 /);
    });
    expect(caught).toEqual([]);
  });

  it('refuses a call without a session, with one frame and a close code of its own', async () => {
    const { url, live } = await calling();
    for (const c of [dial(url), dial(url, 'lbs_not-a-session-0000')]) {
      await c.opened();
      c.send({ type: 'start' });
      expect(await c.next('error')).toMatchObject({ code: 'unauthorized' });
      expect((await c.closed()).code).toBe(4401);
    }
    expect(live.sessions.length).toBe(0);
  });

  it('takes an account’s session in the header or as ?token=, and never logs the token', async () => {
    const { h, url, live } = await calling();
    const token = await h.signIn('you@example.com');
    const a = await started(url, token);
    const b = dial(url, undefined, `?token=${encodeURIComponent(token)}`);
    await b.opened();
    b.send({ type: 'start' });
    expect((await b.next('ready')).allowance.remainingSeconds).toBe(900);
    a.send({ type: 'stop' });
    b.send({ type: 'stop' });
    await Promise.all([a.closed(), b.closed()]);
    expect(live.sessions.length).toBe(2);
    expect(h.logs.join('\n')).not.toContain(token);
    expect(scrubToken(`GET /v1/voice/live?token=${token}&x=1 Bearer ${token}`)).not.toContain(token);
  });

  it('takes a cloud computer’s own token and counts against its owner', async () => {
    const { h, url, live } = await calling();
    const { token } = await subscribe(h);
    const computer = (await h.ctx.repo.computers.find({}))[0]!;
    live.replySeconds = 30;
    const c = await started(url, backendTokenFor(h.ctx, computer.id));
    c.send({ type: 'text', text: 'مرحبا' });
    await c.next('turnComplete');
    c.send({ type: 'stop' });
    expect((await c.next('ended')).durationMs).toBe(30_000);
    await c.closed();
    const a = (await h.call('GET', '/v1/voice/allowance', { token })).json;
    // the owner's plan hours pay first
    expect(a.plan.usedSeconds).toBe(30);
    // a token that is no computer's
    const bad = dial(url, 'bk_cmp_nope.' + '0'.repeat(48));
    await bad.opened();
    bad.send({ type: 'start' });
    expect((await bad.next('error')).code).toBe('unauthorized');
  });

  it('refuses every other upgrade and a first frame that is no start', async () => {
    const { h, url } = await calling({}, { startWithinMs: 150 });
    const other = new WebSocket(url.replace('/voice/live', '/voice/speak'));
    const err = await new Promise<Error>((r) => other.once('error', r));
    expect(err.message).toContain('404');
    const token = await h.signIn('you@example.com');
    const c = dial(url, token);
    await c.opened();
    c.send({ type: 'audio', pcm: mic(100) });
    // sound before `start` goes nowhere; a call that never starts is closed
    expect((await c.next('error')).code).toBe('invalid_request');
    expect((await c.closed()).code).toBe(4400);
    const d = dial(url, token);
    await d.opened();
    d.ws.send('not json');
    expect((await d.next('error')).code).toBe('invalid_request');
  });
});

describe('a live call: what it may cost', () => {
  it('refuses before the voice is opened when speech is off, the minutes are used up, or too many are under way', async () => {
    const off = await harness();
    const server = serve({ fetch: off.app.fetch, port: 0, hostname: '127.0.0.1' }) as Server;
    await new Promise<void>((r) => server.once('listening', () => r()));
    const relayed = attachVoiceLive(server, off.services);
    open.push(async () => { await relayed.close(); await new Promise<void>((r) => server.close(() => r())); });
    const c = dial(`ws://127.0.0.1:${(server.address() as AddressInfo).port}/v1/voice/live`, await off.signIn('you@example.com'));
    await c.opened();
    c.send({ type: 'start' });
    expect((await c.next('error')).code).toBe('voice_unavailable');
    expect((await c.closed()).code).toBe(4503);

    const { h, url, live } = await calling({ VOICE_FREE_SECONDS: '0' });
    const none = dial(url, await h.signIn('none@example.com'));
    await none.opened();
    none.send({ type: 'start' });
    expect((await none.next('error')).code).toBe('voice_allowance_ended');
    expect((await none.closed()).code).toBe(4402);
    expect(live.sessions.length).toBe(0);

    const many = await calling();
    const token = await many.h.signIn('you@example.com');
    const three = await Promise.all([started(many.url, token), started(many.url, token), started(many.url, token)]);
    const fourth = dial(many.url, token);
    await fourth.opened();
    fourth.send({ type: 'start' });
    expect(await fourth.next('error')).toMatchObject({ code: 'rate_limited', retryAfter: 1 });
    expect((await fourth.closed()).code).toBe(4429);
    // a call that ended frees its place
    three[0]!.send({ type: 'stop' });
    await three[0]!.closed();
    await started(many.url, token);
  });

  it('says voice_unavailable when the voice can’t be opened, with the provider’s words in the log only', async () => {
    const { h, url, live } = await calling();
    live.failWith = new SpeechError('auth', 'API key not valid.');
    const token = await h.signIn('you@example.com');
    const c = dial(url, token);
    await c.opened();
    c.send({ type: 'start' });
    const e = await c.next('error');
    expect(e.code).toBe('voice_unavailable');
    expect(e.message).not.toContain('API key');
    expect(h.logs.some((l) => l.includes('couldn’t open a live call (auth)'))).toBe(true);
    // its place is free again
    live.failWith = null;
    await started(url, token);
  });
});

describe('a live call: the frames', () => {
  it('sends the mic up and the voice down, with what both said and the turn’s end', async () => {
    const { h, url, live } = await calling();
    live.replySeconds = 1;
    const c = await started(url, await h.signIn('you@example.com'), { systemInstruction: `You are Appu.\u0000 ${'x'.repeat(20_000)}`, voice: 'Puck', tools: [ASK_AGENT] });
    c.send({ type: 'audio', pcm: mic(300) });
    c.send({ type: 'audio', pcm: mic(100, false) });
    expect((await c.next('inputTranscript')).text).toBe(live.heard);
    expect((await c.next('outputTranscript')).text).toBe(live.says);
    await c.next('turnComplete');
    const audio = c.frames.filter((f) => f.type === 'audio');
    expect(audio.every((f) => f.sampleRate === 24_000)).toBe(true);
    expect(audio.reduce((n, f) => n + Buffer.from(f.pcm, 'base64').byteLength, 0)).toBe(24_000 * 2);
    // the turn's end writes the count down and says what is left
    expect((await c.next('allowance')).allowance.remainingSeconds).toBe(899);
    const s = live.sessions[0]!;
    expect(s.audioBytes).toBe(400 * 32);
    // the setup is the server's: the instruction cleaned and cut, the voice and the tool passed on
    expect(s.setup).toMatchObject({ language: 'ar', voice: 'Puck', tools: [ASK_AGENT] });
    expect(s.setup.systemInstruction!.length).toBe(12_000);
    expect(s.setup.systemInstruction).not.toContain('\u0000');
    c.send({ type: 'audioEnd' });
    c.send({ type: 'text', text: 'and in writing' });
    await c.next('turnComplete', c.frames.length);
    expect(s.texts).toEqual(['and in writing']);
    expect(s.audioEnds).toBe(1);
    c.send({ type: 'stop' });
    expect(await c.next('ended')).toMatchObject({ why: 'stopped', durationMs: 2000 });
    expect((await c.closed()).code).toBe(1000);
    expect(s.closed).toBe(true);
  });

  it('stops the voice at once when the person talks over it', async () => {
    const { h, url, live } = await calling();
    live.replySeconds = 20;
    live.pace = 20; // 100 ms of voice every 5 ms
    const c = await started(url, await h.signIn('you@example.com'));
    c.send({ type: 'text', text: 'tell me a long story' });
    await c.next('audio');
    c.send({ type: 'audio', pcm: mic(200) });
    await c.next('interrupted');
    const at = c.frames.findIndex((f) => f.type === 'interrupted');
    await new Promise((r) => setTimeout(r, 60));
    // nothing of the old answer after it
    expect(c.frames.slice(at + 1).some((f) => f.type === 'audio')).toBe(false);
    c.send({ type: 'stop' });
    const ended = await c.next('ended');
    // only what was made is counted
    expect(ended.durationMs).toBeGreaterThan(0);
    expect(ended.durationMs).toBeLessThan(20_000);
    expect(ended.allowance!.remainingSeconds).toBeCloseTo(900 - ended.durationMs / 1000, 0);
  });

  it('passes a NON_BLOCKING tool call down and its answer up', async () => {
    const { h, url, live } = await calling();
    live.replySeconds = 1;
    live.callTool = { task: 'find last week’s invoices' };
    const c = await started(url, await h.signIn('you@example.com'), { tools: [ASK_AGENT] });
    c.send({ type: 'text', text: 'find my invoices' });
    const call = await c.next('toolCall');
    expect(call.calls).toEqual([{ id: 'fake-call-1', name: 'ask_agent', args: { task: 'find last week’s invoices' } }]);
    // it goes on talking meanwhile
    await c.next('turnComplete');
    const from = c.frames.length;
    c.send({ type: 'toolResponse', id: 'fake-call-1', name: 'ask_agent', response: { result: 'Three invoices, 4,200 SAR.' }, scheduling: 'WHEN_IDLE' });
    expect((await c.next('outputTranscript', from)).text).toContain('Three invoices');
    await c.next('turnComplete', from);
    expect(live.sessions[0]!.toolResponses).toEqual([{ id: 'fake-call-1', name: 'ask_agent', response: { result: 'Three invoices, 4,200 SAR.' }, scheduling: 'WHEN_IDLE' }]);
  });
});

describe('a live call: the count is the server’s', () => {
  it('writes the voice down while it talks, not only at the end', async () => {
    const { h, url, live } = await calling();
    live.replySeconds = 45;
    const token = await h.signIn('you@example.com');
    const c = await started(url, token);
    c.send({ type: 'text', text: 'talk' });
    await c.next('turnComplete');
    await c.next('allowance');
    // still in the call: the account already shows it
    expect((await h.call('GET', '/v1/voice/allowance', { token })).json.free.usedSeconds).toBe(45);
    c.send({ type: 'stop' });
    await c.closed();
  });

  it('cuts the call when the minutes end: voice_allowance_ended, then both sockets close', async () => {
    const { h, url, live } = await calling({ VOICE_FREE_SECONDS: '3' });
    live.replySeconds = 10;
    const token = await h.signIn('you@example.com');
    const c = await started(url, token);
    c.send({ type: 'text', text: 'talk for long' });
    expect((await c.next('error')).code).toBe('voice_allowance_ended');
    const ended = await c.next('ended');
    expect(ended.why).toBe('allowance');
    // the piece that passed the end was made: it takes what was left, and no more
    expect(ended.durationMs).toBe(3000);
    expect(ended.allowance!.remainingSeconds).toBe(0);
    expect((await c.closed()).code).toBe(4402);
    expect(live.sessions[0]!.closed).toBe(true);
    expect(c.frames.filter((f) => f.type === 'audio').length).toBe(30);
    expect((await h.call('GET', '/v1/voice/allowance', { token })).json.free).toEqual({ seconds: 3, usedSeconds: 3 });
    // and the next call is refused
    const again = dial(url, token);
    await again.opened();
    again.send({ type: 'start' });
    expect((await again.next('error')).code).toBe('voice_allowance_ended');
  });

  it('counts a call the app dropped, and keeps no word of it', async () => {
    const { h, url, live } = await calling();
    live.replySeconds = 5;
    live.heard = 'SECRET-HEARD-WORDS';
    live.says = 'SECRET-SAID-WORDS';
    const token = await h.signIn('you@example.com');
    const c = await started(url, token, { systemInstruction: 'SECRET-INSTRUCTION' });
    c.send({ type: 'audio', pcm: mic(200) });
    c.send({ type: 'audio', pcm: mic(100, false) });
    await c.next('turnComplete');
    c.ws.terminate();
    await new Promise((r) => setTimeout(r, 100));
    expect((await h.call('GET', '/v1/voice/allowance', { token })).json.free.usedSeconds).toBe(5);
    const log = h.logs.join('\n');
    expect(log).toMatch(/voice: live session on fake ended \(stopped\): 5000 ms of voice/);
    expect(log).not.toMatch(/SECRET/);
    expect(log).not.toContain(token);
  });

  it('opens a live call in the requested voice, and falls back to the server’s own when the provider refuses it (feedback 2026-12-20 #8)', async () => {
    const { h, url, live } = await calling();
    const token = await h.signIn('you@example.com');
    const c1 = await started(url, token, { voice: 'Varo' });
    expect(live.sessions[0]!.setup.voice).toBe('Varo');
    c1.ws.close();
    await c1.closed();

    live.refusesVoices = ['Varo'];
    const c2 = await started(url, token, { voice: 'Varo' });
    expect(live.sessions[1]!.setup.voice).toBeUndefined();
    c2.ws.close();
    await c2.closed();
  });
});

/** a socket that answers as Google's Live API does */
class GoogleSocket implements LiveSocket {
  binaryType = '';
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null = null;
  sent: any[] = [];
  closed = false;
  constructor(readonly url: string) { queueMicrotask(() => this.onopen?.({})); }
  send(data: string): void { const m = JSON.parse(data); this.sent.push(m); if (m.setup) queueMicrotask(() => this.say({ setupComplete: {} })); }
  close(): void { this.closed = true; }
  say(m: object): void { this.onmessage?.({ data: JSON.stringify(m) }); }
}

describe('a live call: what Google is sent', () => {
  const KEY = 'AIzaTEST-not-a-real-key-0000';
  const events = () => {
    const got: any[] = [];
    const e: LiveEvents = {
      onAudio: (pcm, rate) => got.push(['audio', pcm.byteLength, rate]), onInterrupted: () => got.push(['interrupted']),
      onInputTranscript: (t) => got.push(['in', t]), onOutputTranscript: (t) => got.push(['out', t]), onTurnComplete: () => got.push(['turnComplete']),
      onToolCall: (c) => got.push(['toolCall', c]), onToolCallCancellation: (ids) => got.push(['cancel', ids]), onClose: (err) => got.push(['close', err?.kind ?? null, err?.message ?? null]),
    };
    return { got, e };
  };
  const provider = () => {
    const sockets: GoogleSocket[] = [];
    const p = new GeminiLiveProvider({ apiKey: KEY, model: 'gemini-4-live', voice: 'Sulafat', baseUrl: 'https://generativelanguage.googleapis.com', connect: (url) => { const s = new GoogleSocket(url); sockets.push(s); return s; } });
    return { p, sockets };
  };

  it('sets the session up for speech to speech, with Sulafat voice and no thinking level', async () => {
    const { p, sockets } = provider();
    const { e } = events();
    await p.open({ language: 'ar', systemInstruction: 'You are Appu.', tools: [ASK_AGENT] }, e);
    const s = sockets[0]!;
    expect(s.url).toBe(`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${KEY}`);
    expect(s.sent[0]).toEqual({ setup: {
      model: 'models/gemini-4-live',
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Sulafat' } }, languageCode: 'ar' } },
      systemInstruction: { parts: [{ text: 'You are Appu.' }] },
      tools: [{ functionDeclarations: [ASK_AGENT] }],
      inputAudioTranscription: {}, outputAudioTranscription: {},
    } });
    // Gemini 4 Live refuses thinkingLevel MINIMAL (400): nothing about thinking is sent
    expect(JSON.stringify(s.sent[0])).not.toMatch(/thinking/i);
  });

  it('relays both ways in Google’s shapes', async () => {
    const { p, sockets } = provider();
    const { got, e } = events();
    const session = await p.open({}, e);
    const s = sockets[0]!;
    session.audio(new Uint8Array([1, 0, 2, 0]));
    session.audioEnd();
    session.text('hello');
    session.toolResponse({ id: 'c1', name: 'ask_agent', response: { result: 'done' }, scheduling: 'WHEN_IDLE' });
    expect(s.sent.slice(1)).toEqual([
      { realtimeInput: { audio: { data: 'AQACAA==', mimeType: 'audio/pcm;rate=16000' } } },
      { realtimeInput: { audioStreamEnd: true } },
      { clientContent: { turns: [{ role: 'user', parts: [{ text: 'hello' }] }], turnComplete: true } },
      { toolResponse: { functionResponses: [{ id: 'c1', name: 'ask_agent', response: { result: 'done', scheduling: 'WHEN_IDLE' } }] } },
    ]);
    s.say({ serverContent: { inputTranscription: { text: 'مرحبا' } } });
    s.say({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(480).toString('base64') } }] }, outputTranscription: { text: 'أهلا' } } });
    s.say({ toolCall: { functionCalls: [{ id: 'c1', name: 'ask_agent', args: { task: 'x' } }] } });
    s.say({ toolCallCancellation: { ids: ['c1'] } });
    s.say({ serverContent: { interrupted: true } });
    s.say({ serverContent: { turnComplete: true } });
    expect(got).toEqual([
      ['in', 'مرحبا'], ['audio', 480, 24_000], ['out', 'أهلا'], ['toolCall', [{ id: 'c1', name: 'ask_agent', args: { task: 'x' } }]], ['cancel', ['c1']], ['interrupted'], ['turnComplete'],
    ]);
    session.close();
    expect(s.closed).toBe(true);
    expect(got.at(-1)).toEqual(['close', null, null]);
  });

  it('never lets the key out in a failure’s words', async () => {
    const { p, sockets } = provider();
    const { e } = events();
    const opening = p.open({}, e);
    await Promise.resolve();
    sockets[0]!.onmessage?.({ data: JSON.stringify({ error: { code: 400, status: 'INVALID_ARGUMENT', message: `Bad request for key=${KEY} (${KEY})` } }) });
    const err = await opening.catch((x: unknown) => x as SpeechError);
    expect(err).toBeInstanceOf(SpeechError);
    expect((err as SpeechError).message).not.toContain(KEY);
    // and one that breaks off mid-call is told as a close
    const two = provider();
    const ev = events();
    await two.p.open({}, ev.e);
    two.sockets[0]!.onclose?.({ code: 1011, reason: `internal error key=${KEY}` });
    expect(ev.got.at(-1)![1]).toBe('server');
    expect(String(ev.got.at(-1)![2])).not.toContain(KEY);
  });
});
