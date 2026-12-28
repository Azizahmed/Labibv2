// LABIB: Google Live (Gemini Live API) as a cloud voice, against a fake Live WebSocket server on this computer: the
// session's setup, audio streamed in and out, the voices and their preview, each failure (a key refused, no quota, a
// region not served, no network) said in English and Arabic with this computer's voice taking over, and the key kept
// out of every log, result and error. No real key and no network: the key below is an obvious fake.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { type MethodName, type VoiceModelId } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import { checkRole, type CallCtx } from '../handlers';
import type { Logger } from '../util';
import { wavDecode } from '../audio/pcm';
import { VOICE_MODEL_SPECS, markerOf } from './voiceModels';
import type { VoiceEngine } from './voice';
import { GOOGLE_LIVE_PATH, GOOGLE_READER, GOOGLE_VOICES, failureOf } from './voiceCloud/google';
import { scrub } from './voiceCloud/http';
import { FakeRuntime } from '../testing/fakeRuntime';

/** an obvious fake: never a real key */
const KEY = 'sk-test-0000-google-live';

function placeModel(dataDir: string, id: VoiceModelId): void {
  const spec = VOICE_MODEL_SPECS[id];
  const dir = join(dataDir, 'voice-models', spec.dir);
  mkdirSync(dir, { recursive: true });
  for (const f of spec.files) { writeFileSync(join(dir, f.name), ''); truncateSync(join(dir, f.name), f.bytes); }
  writeFileSync(join(dir, '.ok'), markerOf(spec));
}

const sine = (n: number) => Int16Array.from({ length: n }, (_, i) => Math.round(Math.sin(i / 3) * 12000));
const b64pcm = (n: number) => { const s = sine(n); return Buffer.from(s.buffer, s.byteOffset, s.byteLength).toString('base64'); };
const pcm16k = (sec: number) => { const s = sine(16_000 * sec); return new Uint8Array(s.buffer, s.byteOffset, s.byteLength); };

class FakeEngine implements VoiceEngine {
  heard = 0;
  said: string[] = [];
  async transcribe() { this.heard++; return 'heard here'; }
  async shutdown() {}
}

/** one session as the fake server saw it */
interface Session { url: string; sent: Record<string, any>[]; ws: WebSocket } // eslint-disable-line @typescript-eslint/no-explicit-any
type Script = (s: Session, msg: Record<string, any>) => void; // eslint-disable-line @typescript-eslint/no-explicit-any

let root: string;
let core: Core;
let engine: FakeEngine;
let server: Server;
let wss: WebSocketServer;
let base: string;
let sessions: Session[];
let http: { url: string; headers: IncomingMessage['headers'] }[];
/** what the server does with each message from the client */
let script: Script;
/** a handshake refused with this status and body (no session at all) */
let refuse: { status: number; body: string } | null;
let restReply: (url: string) => { status: number; body: string };
const logged: string[] = [];

const log: Logger = {
  debug: (m, x) => { logged.push(`${m} ${JSON.stringify(x ?? '')}`); },
  info: (m, x) => { logged.push(`${m} ${JSON.stringify(x ?? '')}`); },
  warn: (m, x) => { logged.push(`${m} ${JSON.stringify(x ?? '')}`); },
  error: (m, x) => { logged.push(`${m} ${JSON.stringify(x ?? '')}`); },
} as Logger;

async function boot(o: { lang?: string; timeoutMs?: number } = {}) {
  const dataDir = join(root, 'data');
  for (const id of ['cohere-transcribe-2-nano'] as VoiceModelId[]) placeModel(dataDir, id);
  engine = new FakeEngine();
  core = createCore({
    paths: { dataDir, botsRoot: join(root, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined,
    openTerminal: () => undefined,
    nativeNotify: () => undefined,
    version: '0.0.0-test',
    hostName: 'test-mac',
    log,
    validate: true,
    port: 0,
    quiet: true,
    computerBackends: () => [],
    helperTransport: () => null,
    voiceRuntime: { addonPath: __filename },
    voiceEngine: engine,
    voiceOffer: { providers: true }, // LABIB: they aren't offered to people today
    ...(o.lang ? { systemLanguage: () => o.lang } : {}),
  });
  await core.start();
  // Labib's server, which reads when a provider fails
  core.services.voice.speech.read = async (o) => { engine.said.push(o.text); return { reading: { pcm16: sine(4410), sampleRate: 44_100, durationMs: 100, language: o.language ?? 'en' }, words: o.text }; };
  // only a test of a session that never answers waits less than the app does: a slow machine can take longer than that to answer
  if (o.timeoutMs) core.services.voice.cloud.timeoutMs = o.timeoutMs;
  return core.services.voice;
}

/** Google Live, saved with its key and picked for both directions */
function addGoogle(more: { voice?: string; ttsModel?: string; sttModel?: string; baseUrl?: string } = {}) {
  const cloud = core.services.voice.cloud;
  const p = cloud.save({ provider: { id: 'g1', kind: 'google', name: 'Google Live', baseUrl: more.baseUrl ?? base, ...more }, key: KEY });
  cloud.use({ stt: 'g1', tts: 'g1' });
  return p;
}

/** the server as Google answers a reading: setupComplete, then the audio in three pieces, then the turn's end */
const reads: Script = (s, msg) => {
  if (msg.setup) { s.ws.send(JSON.stringify({ setupComplete: {} })); return; }
  if (msg.clientContent) {
    for (const n of [800, 800, 800]) s.ws.send(JSON.stringify({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: b64pcm(n) } }] } } }));
    s.ws.send(JSON.stringify({ serverContent: { generationComplete: true } }));
    s.ws.send(JSON.stringify({ serverContent: { turnComplete: true } }));
  }
};

/** the server as Google hears: the words in two pieces, the second after the turn's end (no order is promised) */
const hears: Script = (s, msg) => {
  if (msg.setup) { s.ws.send(JSON.stringify({ setupComplete: {} })); return; }
  if (msg.realtimeInput?.audioStreamEnd) {
    s.ws.send(JSON.stringify({ serverContent: { inputTranscription: { text: 'مرحبا ' } } }));
    s.ws.send(JSON.stringify({ serverContent: { turnComplete: true } }));
    setTimeout(() => s.ws.send(JSON.stringify({ serverContent: { inputTranscription: { text: ' بك' } } })), 50);
  }
};

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-voice-google-'));
  sessions = [];
  http = [];
  logged.length = 0;
  refuse = null;
  script = (s, msg) => { if (msg.setup) s.ws.send(JSON.stringify({ setupComplete: {} })); };
  restReply = () => ({ status: 404, body: '{"error":{"message":"Not found"}}' });
  wss = new WebSocketServer({ noServer: true });
  server = createServer((req, res) => {
    http.push({ url: req.url ?? '', headers: req.headers });
    const r = restReply(req.url ?? '');
    res.writeHead(r.status, { 'content-type': 'application/json' });
    res.end(r.body);
  });
  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (refuse) {
      socket.end(`HTTP/1.1 ${refuse.status} Refused\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(refuse.body)}\r\nConnection: close\r\n\r\n${refuse.body}`);
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const s: Session = { url: req.url ?? '', sent: [], ws };
      sessions.push(s);
      ws.on('message', (d) => { const m = JSON.parse(d.toString()); s.sent.push(m); script(s, m); });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await core?.stop();
  for (const c of wss.clients) c.terminate();
  wss.close();
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
  rmSync(root, { recursive: true, force: true });
});

describe('Google Live: the session', () => {
  it('sets a reading up as Google documents it, and streams its audio back in pieces', async () => {
    const voice = await boot();
    addGoogle({ voice: 'Puck' });
    script = reads;
    const r = await voice.speak({ text: 'مرحبا بك في لبيب', format: 'wav', live: true });
    expect(r.notice).toBeUndefined();
    expect(engine.said).toEqual([]);
    // three pieces of 800 samples at 24 kHz: one reading of 100 ms
    expect(wavDecode(r.audio).sampleRate).toBe(24_000);
    expect(wavDecode(r.audio).pcm16.length).toBe(2400);
    expect(r.durationMs).toBe(100);
    expect(r.language).toBe('ar');

    const s = sessions[0]!;
    // the documented address, the key in it as Google's WebSocket takes it
    const url = new URL(s.url, base);
    expect(url.pathname).toBe(GOOGLE_LIVE_PATH);
    expect(url.searchParams.get('key')).toBe(KEY);
    // the first message is the setup, and nothing is sent before it is confirmed
    expect(s.sent[0]).toEqual({
      setup: {
        model: 'models/gemini-4-live',
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } }, languageCode: 'ar' } },
        systemInstruction: { parts: [{ text: GOOGLE_READER }] },
      },
    });
    expect(s.sent[1]).toEqual({ clientContent: { turns: [{ role: 'user', parts: [{ text: 'مرحبا بك في لبيب.' }] }], turnComplete: true } });
    expect(s.sent).toHaveLength(2);
  });

  it('uses the models Settings names, and Sulafat when no voice is chosen', async () => {
    const voice = await boot();
    addGoogle({ ttsModel: 'gemini-3.8-live', sttModel: 'models/gemini-4-live' });
    script = (s, msg) => { reads(s, msg); if (msg.realtimeInput?.audioStreamEnd) hears(s, msg); };
    await voice.speak({ text: 'Hello there.', format: 'wav' });
    expect(sessions[0]!.sent[0]!.setup.model).toBe('models/gemini-3.8-live');
    expect(sessions[0]!.sent[0]!.setup.generationConfig.speechConfig).toEqual({ voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Sulafat' } }, languageCode: 'en' });
    // a conversational model asked to hear answers in audio (the only way it answers), told only to listen
    await voice.transcribe({ audio: pcm16k(1), format: 'pcm16' });
    const setup = sessions[1]!.sent[0]!.setup;
    expect(setup.model).toBe('models/gemini-4-live');
    expect(setup.generationConfig).toEqual({ responseModalities: ['AUDIO'] });
    expect(setup.inputAudioTranscription).toEqual({});
    expect(setup.systemInstruction.parts[0].text).toMatch(/Do not reply/);
  });

  it('streams a recording in half-second pieces of 16 kHz PCM, ends it, and keeps words that come after the turn', async () => {
    const voice = await boot();
    addGoogle();
    script = hears;
    const heard = await voice.transcribe({ audio: pcm16k(2), format: 'pcm16', language: 'ar-SA' });
    expect(heard).toEqual({ text: 'مرحبا بك', durationMs: 2000 });
    expect(engine.heard).toBe(0);
    const s = sessions[0]!;
    expect(s.sent[0]).toEqual({ setup: { model: 'models/gemini-3.5-transcribe-live', generationConfig: { responseModalities: ['TEXT'] }, inputAudioTranscription: {} } });
    const audio = s.sent.slice(1, -1);
    expect(audio).toHaveLength(4);
    for (const m of audio) {
      expect(m.realtimeInput.audio.mimeType).toBe('audio/pcm;rate=16000');
      expect(Buffer.from(m.realtimeInput.audio.data, 'base64').byteLength).toBe(16_000);
    }
    // the pieces are the recording, in order
    const back = Buffer.concat(audio.map((m) => Buffer.from(m.realtimeInput.audio.data, 'base64')));
    expect(back.equals(Buffer.from(pcm16k(2)))).toBe(true);
    expect(s.sent.at(-1)).toEqual({ realtimeInput: { audioStreamEnd: true } });
  });

  it('a test reads a phrase and hears it back', async () => {
    await boot();
    addGoogle();
    script = (s, msg) => { reads(s, msg); hears(s, msg); };
    expect(await core.services.voice.cloud.test('g1')).toEqual({ ok: true, stt: true, tts: true });
  });
});

describe('Google Live: voices', () => {
  it('lists the curated voices, then the catalogue’s Arabic ones, asked with the key in a header', async () => {
    await boot();
    addGoogle();
    restReply = (url) => (url.startsWith('/v1beta/voices')
      ? { status: 200, body: JSON.stringify({ voices: [{ type: 'prebuilt', id: 'Kore', display_name: 'Kore' }, { type: 'prebuilt', id: 'Najm', display_name: 'Najm', language_code: 'ar-SA' }, { display_name: 'no id' }], next_page_token: '' }) }
      : { status: 404, body: '' });
    const { voices } = await core.services.voice.cloud.voices('g1');
    expect(voices.slice(0, GOOGLE_VOICES.length).map((v) => v.id)).toEqual(GOOGLE_VOICES.map(([id]) => id));
    expect(voices.find((v) => v.id === 'Kore')).toEqual({ id: 'Kore', name: 'Kore' });
    expect(voices.at(-1)).toEqual({ id: 'Najm', name: 'Najm', languages: ['ar-SA'] });
    expect(voices).toHaveLength(GOOGLE_VOICES.length + 1);
    expect(http[0]!.url).toBe('/v1beta/voices?type=prebuilt&language_code=ar&page_size=200');
    expect(http[0]!.headers['x-goog-api-key']).toBe(KEY);
  });

  it('the curated voices stand when the catalogue can’t answer; a refused key is said', async () => {
    await boot();
    addGoogle();
    restReply = () => ({ status: 500, body: '' });
    expect((await core.services.voice.cloud.voices('g1')).voices).toHaveLength(GOOGLE_VOICES.length);
    restReply = () => ({ status: 400, body: JSON.stringify({ error: { code: 400, message: `API key not valid. Please pass a valid API key. (${KEY})`, status: 'INVALID_ARGUMENT' } }) });
    const err = await core.services.voice.cloud.voices('g1').then(() => null, (e: Error) => e);
    expect(err?.message).toMatch(/^Google Live: 400: API key not valid/);
    expect(err?.message).not.toContain(KEY);
  });

  it('a voice is heard before it is picked: a short phrase in that voice, as a WAV', async () => {
    await boot({ lang: 'ar-SA' });
    addGoogle({ voice: 'Kore' });
    script = reads;
    const r = await core.services.voice.cloud.preview({ id: 'g1', voice: 'Sulafat' });
    expect(r.mimeType).toBe('audio/wav');
    expect(r.durationMs).toBe(100);
    expect(wavDecode(Buffer.from(r.audio, 'base64')).sampleRate).toBe(24_000);
    const setup = sessions[0]!.sent[0]!.setup;
    expect(setup.generationConfig.speechConfig).toEqual({ voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Sulafat' } }, languageCode: 'ar' });
    expect(sessions[0]!.sent[1]!.clientContent.turns[0].parts[0].text).toMatch(/^مرحبا/);
    // a failed preview says why, in the computer's language, and reads nothing here
    script = (s, msg) => { if (msg.setup) s.ws.close(1007, 'API key not valid. Please pass a valid API key.'); };
    await expect(core.services.voice.cloud.preview({ id: 'g1', voice: 'Kore', language: 'en' })).rejects.toMatchObject({ code: 'unavailable', message: 'تعذّر على Google Live قراءة هذا (رُفض المفتاح).' });
    expect(engine.said).toEqual([]);
  });
});

describe('Google Live: failures fall back to this computer and say why', () => {
  type How = { close: [number, string] } | { refuse: [number, string] } | 'network' | 'silent';
  const cases: [string, How, RegExp, string][] = [
    ['a bad key', { close: [1007, `API key not valid. Please pass a valid API key. key=${KEY}`] }, /the key was refused/, 'رُفض المفتاح'],
    ['a key refused at the handshake', { refuse: [403, JSON.stringify({ error: { code: 403, message: 'Permission denied: Consumer has been suspended.', status: 'PERMISSION_DENIED' } })] }, /the key was refused/, 'رُفض المفتاح'],
    ['no quota', { close: [1011, 'You exceeded your current quota, please check your plan and billing details.'] }, /the quota or rate limit was reached/, 'نفد الرصيد أو بلغ حد الطلبات'],
    ['quota at the handshake', { refuse: [429, JSON.stringify({ error: { code: 429, message: 'Resource has been exhausted (e.g. check quota).', status: 'RESOURCE_EXHAUSTED' } })] }, /the quota or rate limit was reached/, 'نفد الرصيد أو بلغ حد الطلبات'],
    ['a region not served', { close: [1007, 'User location is not supported for the API use.'] }, /it isn’t offered in this country or region/, 'الخدمة غير متاحة في هذا البلد أو المنطقة'],
    ['a region not served at the handshake', { refuse: [400, JSON.stringify({ error: { code: 400, message: 'User location is not supported for the API use.', status: 'FAILED_PRECONDITION' } })] }, /it isn’t offered in this country or region/, 'الخدمة غير متاحة في هذا البلد أو المنطقة'],
    ['no network', 'network', /no connection/, 'لا اتصال'],
    ['a session that never answers', 'silent', /no answer in 15 seconds/, 'لم يُجب خلال 15 ثانية'],
  ];

  for (const [what, how, words, arabic] of cases) {
    it(`after ${what}: this computer reads and hears, and says so in English and Arabic`, async () => {
      const quick = how === 'silent' ? { timeoutMs: 400 } : {};
      const voice = await boot(quick);
      if (how === 'silent') script = () => { /* never answers, not even the setup */ };
      else if (typeof how === 'object' && 'close' in how) script = (s, msg) => { if (msg.setup) s.ws.close(how.close[0], how.close[1]); };
      else if (typeof how === 'object' && 'refuse' in how) refuse = { status: how.refuse[0], body: how.refuse[1] };
      addGoogle({ voice: 'Kore', ...(how === 'network' ? { baseUrl: 'http://127.0.0.1:9' } : {}) });
      const r = await voice.speak({ text: 'Hello there.', format: 'wav', live: true });
      expect(engine.said).toEqual(['Hello there.']);
      expect(r.notice).toMatch(/^Google Live couldn’t read this \(/);
      expect(r.notice).toMatch(words);
      expect(r.notice).toMatch(/so Labib’s voice read it\.$/);
      const h = await voice.transcribe({ audio: pcm16k(1), format: 'pcm16' });
      expect(h.text).toBe('heard here');
      expect(engine.heard).toBe(1);
      expect(h.notice).toMatch(/^Google Live couldn’t hear this \(/);
      expect(h.notice).toMatch(words);
      // the Test says what kind of failure it was, for the window to say in its language
      const t = await core.services.voice.cloud.test('g1');
      expect(t.ok).toBe(false);
      expect(t.why).toBe(how === 'silent' ? 'timeout' : how === 'network' ? 'network' : words.source.includes('key') ? 'auth' : words.source.includes('quota') ? 'quota' : 'region');
      // the key is nowhere: not in a log, a notice or the Test's words
      const all = [logged.join('\n'), r.notice, h.notice, t.error].join('\n');
      expect(all).not.toContain(KEY);
      expect(logged.some((l) => l.startsWith('voice-cloud: Google Live (google) couldn’t read aloud'))).toBe(true);

      // on an Arabic computer the same line is in Arabic
      await core.stop();
      const ar = await boot({ lang: 'ar-SA', ...quick });
      core.services.voice.cloud.use({ stt: 'g1', tts: 'g1' });
      const r2 = await ar.speak({ text: 'مرحبا', format: 'wav' });
      expect(r2.notice).toBe(`تعذّرت القراءة عبر Google Live (${arabic})، فاستُخدم صوت لبيب.`);
    });
  }

  it('sorts Google’s words, and takes a Google key out of any message', () => {
    expect(failureOf('API key not valid. Please pass a valid API key.')).toBe('auth');
    expect(failureOf('Your API key was reported as leaked. Please use another API key.')).toBe('auth');
    expect(failureOf('You exceeded your current quota', 1011)).toBe('quota');
    expect(failureOf('User location is not supported for the API use.')).toBe('region');
    expect(failureOf('Internal error encountered.', 500)).toBe('server');
    expect(failureOf('models/nope is not found for API version v1beta', 404)).toBe('rejected');
    const fakeGoogleKey = 'AIzaTEST0000fake0000fake0000';
    expect(scrub(`bad key ${fakeGoogleKey} at wss://x/ws?key=${fakeGoogleKey}&alt=1`, '')).toBe('bad key ••• at wss://x/ws?key=•••&alt=1');
  });
});

describe('Google Live: who may hear a voice before it is picked', () => {
  const as = (role: CallCtx['role'], deviceId = 'dev_1'): CallCtx => ({ role, deviceId, ...(role === 'agent' ? { agent: { botId: 'b', threadId: 't' } as never } : {}) });
  it('the owner, on the computer or a full phone; not a limited device, a bot or a non-admin member', () => {
    const m: MethodName = 'voice.cloud.preview';
    expect(() => checkRole(m, { id: 'g1' }, as('owner', 'desktop'))).not.toThrow();
    expect(() => checkRole(m, { id: 'g1' }, as('full'))).not.toThrow();
    expect(() => checkRole(m, { id: 'g1' }, as('limited'))).toThrow(/not allowed/);
    expect(() => checkRole(m, { id: 'g1' }, as('agent'))).toThrow(/not allowed/);
    expect(() => checkRole(m, { id: 'g1' }, { role: 'full', deviceId: 'dev_m', member: 'mem_1' })).toThrow(/not allowed/);
  });
});
