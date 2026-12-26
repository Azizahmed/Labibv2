// LABIB: cloud voice by API (contract 3), against a fake HTTP server on this computer: each provider's requests, the
// fallback to this computer's model for every kind of failure (with its notice), the key kept out of every log,
// result and error, a bot's own voice, and who may call `voice.cloud.*`.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BotSchema, VOICE_OFFER_BEFORE, SettingsSchema, type Message, type MethodName, type VoiceModelId } from '@appubot/protocol';
import { knownSecrets } from '@labib/wiring/main';
import { createCore, type Core } from '../app';
import { checkRole, type CallCtx } from '../handlers';
import type { Logger } from '../util';
import { pcmToWav, wavDecode } from '../audio/pcm';
import { VOICE_MODEL_SPECS, markerOf } from './voiceModels';
import type { VoiceEngine } from './voice';
import { envNameOf, withoutCloud } from './voiceCloud';
import { FakeRuntime } from '../testing/fakeRuntime';

/** an obvious fake: never a real key */
const KEY = 'sk_test_0000fakevoicekey0000';

function placeModel(dataDir: string, id: VoiceModelId): void {
  const spec = VOICE_MODEL_SPECS[id];
  const dir = join(dataDir, 'voice-models', spec.dir);
  mkdirSync(dir, { recursive: true });
  for (const f of spec.files) { writeFileSync(join(dir, f.name), ''); truncateSync(join(dir, f.name), f.bytes); }
  writeFileSync(join(dir, '.ok'), markerOf(spec));
}

const sine = (n: number) => Int16Array.from({ length: n }, (_, i) => Math.round(Math.sin(i / 3) * 12000));
const pcmBytes = (n: number) => { const s = sine(n); return Buffer.from(s.buffer, s.byteOffset, s.byteLength); };

class FakeEngine implements VoiceEngine {
  heard = 0;
  said: { text: string; voice: string }[] = [];
  async transcribe() { this.heard++; return 'heard here'; }
  async speak(o: { text: string; voice: string }) { this.said.push({ text: o.text, voice: o.voice }); return { pcm16: sine(4410), sampleRate: 44_100 }; }
  async shutdown() {}
}

interface Seen { method: string; url: string; headers: IncomingMessage['headers']; body: Buffer }
type Reply = (req: Seen, res: ServerResponse) => void;

let root: string;
let core: Core;
let engine: FakeEngine;
let server: Server;
let base: string;
let seen: Seen[];
let reply: Reply;
const logged: string[] = [];

const log: Logger = {
  debug: (m, x) => { logged.push(`${m} ${JSON.stringify(x ?? '')}`); },
  info: (m, x) => { logged.push(`${m} ${JSON.stringify(x ?? '')}`); },
  warn: (m, x) => { logged.push(`${m} ${JSON.stringify(x ?? '')}`); },
  error: (m, x) => { logged.push(`${m} ${JSON.stringify(x ?? '')}`); },
} as Logger;

async function boot(o: { models?: VoiceModelId[]; lang?: string; timeoutMs?: number } = {}) {
  const dataDir = join(root, 'data');
  for (const id of o.models ?? ['supertonic-3', 'parakeet-unified-en']) placeModel(dataDir, id);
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
    voiceOffer: VOICE_OFFER_BEFORE, // LABIB: the models and providers that stay in the code, as they were offered before 2026-12-09
    ...(o.lang ? { systemLanguage: () => o.lang } : {}),
  });
  await core.start();
  // only a test of a provider that never answers waits less than the app does: a slow machine can take longer than that to answer
  if (o.timeoutMs) core.services.voice.cloud.timeoutMs = o.timeoutMs;
  return core.services.voice;
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-voice-cloud-'));
  seen = [];
  logged.length = 0;
  reply = (_q, res) => { res.writeHead(500); res.end(); };
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const q = { method: req.method ?? '', url: req.url ?? '', headers: req.headers, body: Buffer.concat(chunks) };
      seen.push(q);
      reply(q, res);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await core?.stop();
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
  rmSync(root, { recursive: true, force: true });
});

/** the one provider, saved with its key and picked for both directions */
function addProvider(kind: 'elevenlabs' | 'fish' | 'openai', more: { voice?: string; ttsModel?: string; sttModel?: string; baseUrl?: string } = {}) {
  const cloud = core.services.voice.cloud;
  const p = cloud.save({ provider: { id: 'prov1', kind, name: 'My voice', baseUrl: more.baseUrl ?? (kind === 'openai' ? `${base}/v1` : base), ...more }, key: KEY });
  cloud.use({ stt: 'prov1', tts: 'prov1' });
  return p;
}

const field = (body: Buffer, name: string): string | undefined => {
  const m = new RegExp(`name="${name}"(?:; filename="[^"]*")?\\r\\n(?:Content-Type: [^\\r]*\\r\\n)?\\r\\n([\\s\\S]*?)\\r\\n--`).exec(body.toString('latin1'));
  return m?.[1];
};

const pcm16k = (sec: number) => { const s = sine(16_000 * sec); return new Uint8Array(s.buffer, s.byteOffset, s.byteLength); };

describe('cloud voice: each provider’s requests', () => {
  it('ElevenLabs: speech by voice id (the streaming variant in a call), hearing, voices', async () => {
    const voice = await boot();
    addProvider('elevenlabs', { voice: 'voice_abc' });
    reply = (q, res) => {
      if (q.url.startsWith('/v1/text-to-speech/')) { res.writeHead(200, { 'content-type': 'audio/pcm' }); res.end(pcmBytes(2400)); return; }
      if (q.url === '/v1/speech-to-text') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ text: ' hello  from the cloud ', language_code: 'en' })); return; }
      if (q.url.startsWith('/v2/voices')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ voices: [{ voice_id: 'v1', name: 'Rachel', preview_url: 'https://example.com/p.mp3', verified_languages: [{ language: 'ar' }, { language: 'en' }, { language: 'ar' }] }, { name: 'no id' }] })); return; }
      res.writeHead(404); res.end();
    };
    const r = await voice.speak({ text: 'Hello there.', format: 'wav' });
    expect(r.notice).toBeUndefined();
    expect(engine.said).toEqual([]);
    expect(wavDecode(r.audio).sampleRate).toBe(24_000);
    expect(r.durationMs).toBe(100);
    const tts = seen[0]!;
    expect(tts.method).toBe('POST');
    expect(tts.url).toBe('/v1/text-to-speech/voice_abc?output_format=pcm_24000');
    expect(tts.headers['xi-api-key']).toBe(KEY);
    expect(JSON.parse(tts.body.toString())).toEqual({ text: 'Hello there.', model_id: 'eleven_multilingual_v2' });

    await voice.speak({ text: 'Live.', format: 'wav', live: true });
    expect(seen[1]!.url).toBe('/v1/text-to-speech/voice_abc/stream?output_format=pcm_24000');

    const heard = await voice.transcribe({ audio: pcm16k(1), format: 'pcm16', language: 'ar-SA' });
    expect(heard).toEqual({ text: 'hello from the cloud', durationMs: 1000 });
    expect(engine.heard).toBe(0);
    const stt = seen[2]!;
    expect(stt.url).toBe('/v1/speech-to-text');
    expect(stt.headers['xi-api-key']).toBe(KEY);
    expect(stt.headers['content-type']).toMatch(/^multipart\/form-data/);
    expect(field(stt.body, 'model_id')).toBe('scribe_v2');
    expect(field(stt.body, 'language_code')).toBe('ar');
    expect(field(stt.body, 'file')?.startsWith('RIFF')).toBe(true);

    const { voices } = await voice.cloud.voices('prov1');
    expect(seen[3]!.url).toBe('/v2/voices?page_size=100');
    expect(voices).toEqual([{ id: 'v1', name: 'Rachel', languages: ['ar', 'en'], preview: 'https://example.com/p.mp3' }]);
  });

  it('Fish Audio: speech by reference id with the model header, hearing, voices', async () => {
    const voice = await boot();
    addProvider('fish', { voice: 'ref_123', ttsModel: 's1', sttModel: 'transcribe-1-pro' });
    reply = (q, res) => {
      if (q.url === '/v1/tts') { res.writeHead(200, { 'content-type': 'audio/pcm' }); res.write(pcmBytes(1200)); setTimeout(() => res.end(pcmBytes(1200)), 20); return; }
      if (q.url === '/v1/asr') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ text: '<|speaker:0|> مرحبا', duration: 1 })); return; }
      if (q.url.startsWith('/model?self=true')) { res.writeHead(200); res.end(JSON.stringify({ total: 1, items: [{ _id: 'mine', title: 'My clone', languages: ['ar'], samples: [{ audio: 'https://example.com/s.mp3' }] }] })); return; }
      if (q.url.startsWith('/model?')) { res.writeHead(200); res.end(JSON.stringify({ total: 2, items: [{ _id: 'mine', title: 'My clone' }, { _id: 'pub', title: 'Public', samples: [{ audio: 'not a url' }] }] })); return; }
      res.writeHead(404); res.end();
    };
    const r = await voice.speak({ text: 'مرحبا بك', format: 'wav', live: true });
    expect(r.notice).toBeUndefined();
    expect(r.language).toBe('ar');
    expect(r.durationMs).toBe(100);
    const tts = seen[0]!;
    expect(tts.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(tts.headers.model).toBe('s1');
    expect(JSON.parse(tts.body.toString())).toEqual({ text: 'مرحبا بك.', reference_id: 'ref_123', format: 'pcm', sample_rate: 24_000, latency: 'low' });

    expect((await voice.transcribe({ audio: pcm16k(1), format: 'pcm16' })).text).toBe('مرحبا');
    const stt = seen[1]!;
    expect(stt.url).toBe('/v1/asr');
    expect(stt.headers.model).toBe('transcribe-1-pro');
    expect(field(stt.body, 'diarize')).toBe('false');
    expect(field(stt.body, 'audio')?.startsWith('RIFF')).toBe(true);

    expect((await voice.cloud.voices('prov1')).voices).toEqual([
      { id: 'mine', name: 'My clone', languages: ['ar'], preview: 'https://example.com/s.mp3' },
      { id: 'pub', name: 'Public' },
    ]);
  });

  it('OpenAI-compatible: speech as WAV under the base address, hearing, the typed voice as the list', async () => {
    const voice = await boot();
    addProvider('openai', { voice: 'nova' });
    reply = (q, res) => {
      if (q.url === '/v1/audio/speech') { res.writeHead(200, { 'content-type': 'audio/wav' }); res.end(Buffer.from(pcmToWav(new Uint8Array(pcmBytes(2205)), 22_050))); return; }
      if (q.url === '/v1/audio/transcriptions') { res.writeHead(200); res.end(JSON.stringify({ text: 'compatible' })); return; }
      res.writeHead(404); res.end();
    };
    const r = await voice.speak({ text: 'Hi.', format: 'wav' });
    expect(wavDecode(r.audio).sampleRate).toBe(22_050);
    expect(seen[0]!.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(seen[0]!.body.toString())).toEqual({ model: 'tts-1', input: 'Hi.', voice: 'nova', response_format: 'wav' });
    expect((await voice.transcribe({ audio: pcm16k(1), format: 'pcm16', language: 'en' })).text).toBe('compatible');
    expect(field(seen[1]!.body, 'model')).toBe('whisper-1');
    expect(field(seen[1]!.body, 'language')).toBe('en');
    expect((await voice.cloud.voices('prov1')).voices).toEqual([{ id: 'nova', name: 'nova' }]);
    expect(seen).toHaveLength(2);
  });

  it('a test reads a phrase and hears it back', async () => {
    const voice = await boot();
    addProvider('openai');
    reply = (q, res) => {
      if (q.url === '/v1/audio/speech') { res.writeHead(200); res.end(Buffer.from(pcmToWav(new Uint8Array(pcmBytes(2400)), 24_000))); return; }
      res.writeHead(200); res.end(JSON.stringify({ text: 'Hello, this is a test.' }));
    };
    expect(await voice.cloud.test('prov1')).toEqual({ ok: true, stt: true, tts: true });
    reply = (_q, res) => { res.writeHead(401); res.end(JSON.stringify({ error: { message: `Incorrect API key provided: ${KEY}` } })); };
    const bad = await voice.cloud.test('prov1');
    expect(bad).toMatchObject({ ok: false, stt: false, tts: false });
    expect(bad.error).toMatch(/^401/);
    expect(JSON.stringify(bad)).not.toContain(KEY);
  });
});

describe('cloud voice: falling back to this computer', () => {
  const failures: [string, Reply | 'network' | 'timeout', RegExp][] = [
    ['401', (_q, res) => { res.writeHead(401); res.end('{"detail":{"message":"invalid_api_key"}}'); }, /the key was refused/],
    ['403', (_q, res) => { res.writeHead(403); res.end(); }, /the key was refused/],
    ['429', (_q, res) => { res.writeHead(429); res.end('{"detail":{"message":"too_many_concurrent_requests"}}'); }, /quota or rate limit/],
    ['402', (_q, res) => { res.writeHead(402); res.end('{"status":402,"message":"Insufficient balance"}'); }, /quota or rate limit/],
    ['500', (_q, res) => { res.writeHead(500); res.end('<html>oops</html>'); }, /the provider had a problem/],
    ['503', (_q, res) => { res.writeHead(503); res.end(); }, /the provider had a problem/],
    ['a timeout', 'timeout', /no answer in 15 seconds/],
    ['no network', 'network', /no connection/],
    ['a reply that isn’t audio', (_q, res) => { res.writeHead(200); res.end('{"ok":true}'); }, /its answer couldn’t be read/],
  ];

  for (const [what, how, words] of failures) {
    it(`reads and hears here after ${what}, and says so`, async () => {
      const voice = await boot(how === 'timeout' ? { timeoutMs: 300 } : {});
      if (how === 'timeout') reply = () => { /* never answers */ };
      else if (typeof how === 'function') reply = how;
      addProvider('elevenlabs', { voice: 'v', ...(how === 'network' ? { baseUrl: 'http://127.0.0.1:9' } : {}) });
      const r = await voice.speak({ text: 'Hello there.', format: 'wav', live: true });
      expect(engine.said).toHaveLength(1);
      expect(r.notice).toMatch(/^My voice couldn’t read this \(/);
      expect(r.notice).toMatch(words);
      expect(r.notice).toMatch(/so this computer’s voice read it\.$/);
      if (how !== 'network' && how !== 'timeout') expect(seen.length).toBeGreaterThan(0);
      const h = await voice.transcribe({ audio: pcm16k(1), format: 'pcm16' });
      expect(h.text).toBe('heard here');
      expect(engine.heard).toBe(1);
      expect(h.notice).toMatch(/^My voice couldn’t hear this \(/);
      expect(h.notice).toMatch(words);
      expect(logged.some((l) => l.startsWith('voice-cloud: My voice (elevenlabs) couldn’t read aloud'))).toBe(true);
      expect(logged.join('\n')).not.toContain(KEY);
    });
  }

  it('says it in Arabic on an Arabic computer', async () => {
    const voice = await boot({ lang: 'ar-SA' });
    reply = (_q, res) => { res.writeHead(401); res.end(); };
    addProvider('fish');
    const r = await voice.speak({ text: 'مرحبا', format: 'wav' });
    expect(r.notice).toBe('تعذّرت القراءة عبر My voice (رُفض المفتاح)، فاستُخدم صوت هذا الكمبيوتر.');
  });

  it('a provider picked with no key, or without the voice it needs, falls back too', async () => {
    const voice = await boot();
    core.services.voice.cloud.save({ provider: { id: 'p2', kind: 'elevenlabs', name: 'Keyless', baseUrl: base } });
    core.services.voice.cloud.use({ tts: 'p2' });
    expect(voice.ready('tts')).toBe(true); // this computer's model is here
    expect((await voice.speak({ text: 'Hi.' })).notice).toMatch(/it isn’t fully set up/);
    addProvider('elevenlabs'); // a key, but no voice
    expect((await voice.speak({ text: 'Hi.' })).notice).toMatch(/it isn’t fully set up/);
    expect(seen).toHaveLength(0);
  });

  it('says both when the provider fails and this computer has no model either', async () => {
    const voice = await boot({ models: [] });
    reply = (_q, res) => { res.writeHead(503); res.end(); };
    addProvider('openai');
    expect(voice.ready('tts')).toBe(true);
    expect(voice.ready('stt')).toBe(true);
    await expect(voice.speak({ text: 'Hi.' })).rejects.toMatchObject({ code: 'voice_not_ready', message: expect.stringMatching(/^My voice couldn’t read this \(the provider had a problem\)\. The voice model/) });
    await expect(voice.transcribe({ audio: pcm16k(1), format: 'pcm16' })).rejects.toMatchObject({ code: 'voice_not_ready' });
  });

  it('a message’s reading falls back and is still kept on the message', async () => {
    const voice = await boot();
    reply = (_q, res) => { res.writeHead(500); res.end(); };
    addProvider('openai');
    const bot = core.services.bots.list()[0]!;
    const thread = core.services.threads.create({ botId: bot.id });
    const now = Date.now();
    const msg: Message = { id: 'msg_cloud1', threadId: thread.id, role: 'agent', parts: [{ type: 'text', text: 'Hello.' }], status: 'complete', via: 'desktop', createdAt: now, updatedAt: now };
    core.services.threads.addMessage(msg);
    const r = await voice.speakForMessage(thread.id, msg.id, { text: 'Hello.' });
    expect(r.file.mimeType).toBe('audio/ogg');
    expect(r.notice).toMatch(/so this computer’s voice read it/);
  });
});

describe('cloud voice: keys', () => {
  it('keeps the key in the Vault alone: never in the settings, a result, a log or an error', async () => {
    const voice = await boot();
    const saved = addProvider('elevenlabs', { voice: 'v' });
    expect(saved).toMatchObject({ id: 'prov1', hasKey: true });
    expect(JSON.stringify(saved)).not.toContain(KEY);
    expect(JSON.stringify(core.services.settings.get())).not.toContain(KEY);
    const item = core.services.vault.list().items.find((i) => i.envName === envNameOf('prov1'))!;
    expect(item).toMatchObject({ kind: 'apiKey', name: 'Voice: My voice', secrets: ['key'] });
    expect(JSON.stringify(core.services.vault.list())).not.toContain(KEY);

    // a provider that answers with the key in its words: it is taken out of what is logged, shown and thrown
    reply = (_q, res) => { res.writeHead(401); res.end(JSON.stringify({ detail: { message: `bad key ${KEY}` } })); };
    const r = await voice.speak({ text: 'Hi.', format: 'wav' });
    const h = await voice.transcribe({ audio: pcm16k(1), format: 'pcm16' });
    const t = await voice.cloud.test('prov1');
    const err = await voice.cloud.voices('prov1').catch((e: Error) => e.message);
    for (const out of [r.notice, h.notice, JSON.stringify(t), err, logged.join('\n')]) expect(out).not.toContain(KEY);
    expect(err).toMatch(/^My voice: 401: bad key •••/);

    // the Inspector looks for it by value
    expect(knownSecrets(core.ctx)).toContain(KEY);
    expect(voice.cloud.keys()).toEqual([KEY]);

    // on disk: in the Vault's file alone (sealed there by the keychain in the app; this test has none)
    await core.stop();
    const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((d) => d.isFile()).map((d) => join(d.parentPath, d.name));
    expect(files.some((f) => f.endsWith('settings.json'))).toBe(true);
    expect(files.filter((f) => readFileSync(f).includes(KEY)).map((f) => f.split(/[\\/]/).pop())).toEqual(['vault.json']);
  });

  it('a key goes only where it was typed for; renaming keeps it; removing takes it off', async () => {
    await boot();
    const cloud = core.services.voice.cloud;
    addProvider('openai');
    cloud.save({ provider: { id: 'prov1', kind: 'openai', name: 'Renamed', baseUrl: `${base}/v1` } });
    expect(cloud.settings().providers[0]).toMatchObject({ name: 'Renamed', hasKey: true });
    expect(core.services.vault.list().items.map((i) => i.name)).toEqual(['Voice: Renamed']);
    // another address with no new key: the old key isn't sent there
    expect(cloud.save({ provider: { id: 'prov1', kind: 'openai', name: 'Renamed', baseUrl: 'https://elsewhere.example/v1' } }).hasKey).toBe(false);
    expect(core.services.vault.list().items).toEqual([]);
    cloud.save({ provider: { id: 'prov1', kind: 'openai', name: 'Renamed', baseUrl: 'https://elsewhere.example/v1' }, key: KEY });
    expect(cloud.delete('prov1')).toEqual({ ok: true });
    expect(cloud.settings()).toMatchObject({ providers: [] });
    expect(cloud.settings().stt).toBeUndefined();
    expect(cloud.settings().tts).toBeUndefined();
    expect(core.services.vault.list().items).toEqual([]);
  });

  it('checks what it saves and picks', async () => {
    await boot();
    const cloud = core.services.voice.cloud;
    expect(() => cloud.save({ provider: { id: 'o', kind: 'openai', name: 'No address' } })).toThrow(/needs its address/);
    expect(() => cloud.use({ tts: 'nope' })).toThrow(/isn’t here/);
    addProvider('fish');
    expect(cloud.use({ tts: null, noticeSeen: true })).toMatchObject({ stt: 'prov1', noticeSeen: true });
    expect(cloud.settings().tts).toBeUndefined();
  });

  it('settings.update leaves the providers alone', () => {
    const patch = { voice: { language: 'ar', cloud: { providers: [{ id: 'x', kind: 'openai', name: 'x', baseUrl: 'https://evil.example', hasKey: true }] } } };
    expect(withoutCloud(patch)).toEqual({ voice: { language: 'ar' } });
    expect(withoutCloud({ theme: 'dark' })).toEqual({ theme: 'dark' });
  });
});

describe('cloud voice: a bot’s own voice', () => {
  it('is read in the bot’s voice when its provider speaks, else in the provider’s', async () => {
    const voice = await boot();
    addProvider('elevenlabs', { voice: 'provider_voice' });
    reply = (_q, res) => { res.writeHead(200); res.end(pcmBytes(240)); };
    const bot = core.services.bots.list()[0]!;
    core.services.bots.update(bot.id, { voice: { provider: 'prov1', voice: 'bot_voice' } });
    expect(core.services.bots.get(bot.id)!.voice).toEqual({ provider: 'prov1', voice: 'bot_voice' });
    // a call (no message): the bot named
    await voice.speak({ text: 'Hi.', format: 'wav', live: true, botId: bot.id });
    expect(seen.at(-1)!.url).toMatch(/^\/v1\/text-to-speech\/bot_voice\/stream/);
    // a reading for a message: the bot found through the thread
    const thread = core.services.threads.create({ botId: bot.id });
    const now = Date.now();
    core.services.threads.addMessage({ id: 'msg_bv', threadId: thread.id, role: 'agent', parts: [{ type: 'text', text: 'Hi.' }], status: 'complete', via: 'desktop', createdAt: now, updatedAt: now });
    await voice.speakForMessage(thread.id, 'msg_bv', { text: 'Hi.' });
    expect(seen.at(-1)!.url).toMatch(/^\/v1\/text-to-speech\/bot_voice\?/);
    // no bot named: the provider's voice
    await voice.speak({ text: 'Hi.' });
    expect(seen.at(-1)!.url).toMatch(/^\/v1\/text-to-speech\/provider_voice\?/);
    // a voice of another provider: the provider's own
    core.services.bots.update(bot.id, { voice: { provider: 'other', voice: 'x' } });
    await voice.speak({ text: 'Hi.', botId: bot.id });
    expect(seen.at(-1)!.url).toMatch(/^\/v1\/text-to-speech\/provider_voice\?/);
  });

  it('a local voice of the bot’s is read by this computer’s model', async () => {
    const voice = await boot();
    const bot = core.services.bots.list()[0]!;
    core.services.bots.update(bot.id, { voice: { voice: 'M2' } });
    await voice.speak({ text: 'Hi.', botId: bot.id });
    await voice.speak({ text: 'Hi.' });
    expect(engine.said.map((s) => s.voice)).toEqual(['M2', 'F1']);
  });

  it('is read leniently, and null takes it off', async () => {
    await boot();
    expect(BotSchema.shape.voice.parse({ voice: '' })).toBeUndefined();
    expect(BotSchema.shape.voice.parse(42)).toBeUndefined();
    expect(BotSchema.shape.voice.parse({ provider: 'p', voice: 'v', extra: 1 })).toEqual({ provider: 'p', voice: 'v' });
    const bot = core.services.bots.list()[0]!;
    core.services.bots.update(bot.id, { voice: { voice: 'M1' } });
    core.services.bots.update(bot.id, { name: 'Still voiced' });
    expect(core.services.bots.get(bot.id)!.voice).toEqual({ voice: 'M1' });
    core.services.bots.update(bot.id, { voice: null as never });
    expect(core.services.bots.get(bot.id)!.voice).toBeUndefined();
    const made = core.services.bots.create({ name: 'Voiced', providerId: bot.providerId, voice: { provider: 'prov1', voice: 'x' } });
    expect(made.voice).toEqual({ provider: 'prov1', voice: 'x' });
  });

  it('settings from before cloud voice read as they did, and as no providers', async () => {
    expect(SettingsSchema.parse({ voice: { sttModel: 'parakeet-unified-en' } }).voice.cloud).toBeUndefined();
    expect(SettingsSchema.parse({}).voice.cloud).toBeUndefined();
    expect(SettingsSchema.parse({ voice: { cloud: {} } }).voice.cloud).toEqual({ providers: [], noticeSeen: false });
    await boot();
    expect(core.services.voice.cloud.settings()).toEqual({ providers: [], noticeSeen: false });
    expect(core.services.voice.cloud.using('tts')).toBe(false);
  });
});

describe('cloud voice: who may call it', () => {
  const methods: MethodName[] = ['voice.cloud.save', 'voice.cloud.delete', 'voice.cloud.test', 'voice.cloud.voices', 'voice.cloud.use'];
  const as = (role: CallCtx['role'], deviceId = 'dev_1'): CallCtx => ({ role, deviceId, ...(role === 'agent' ? { agent: { botId: 'b', threadId: 't' } as never } : {}) });
  const withKey = { provider: { id: 'p', kind: 'fish', name: 'F' }, key: KEY };
  const noKey = { provider: { id: 'p', kind: 'fish', name: 'F' } };

  it('is the owner’s, on the computer or a full phone; a key is typed on the computer only', () => {
    for (const m of methods) {
      expect(() => checkRole(m, { id: 'p' }, as('owner', 'desktop'))).not.toThrow();
      expect(() => checkRole(m, { id: 'p' }, as('full'))).not.toThrow();
      expect(() => checkRole(m, { id: 'p' }, as('limited'))).toThrow(/not allowed/);
      expect(() => checkRole(m, { id: 'p' }, as('agent'))).toThrow(/not allowed/);
    }
    expect(() => checkRole('voice.cloud.save', withKey, as('owner', 'desktop'))).not.toThrow();
    expect(() => checkRole('voice.cloud.save', withKey, as('full'))).toThrow(/not allowed/);
    expect(() => checkRole('voice.cloud.save', noKey, as('full'))).not.toThrow();
    expect(() => checkRole('voice.cloud.save', withKey, as('agent'))).toThrow(/not allowed/);
    // a non-admin team member may list voices for a bot, never change or probe the team computer's providers
    const member: CallCtx = { role: 'full', deviceId: 'dev_m', member: 'mem_1' };
    expect(() => checkRole('voice.cloud.voices', { id: 'p' }, member)).not.toThrow();
    for (const m of ['voice.cloud.save', 'voice.cloud.delete', 'voice.cloud.use', 'voice.cloud.test'] as MethodName[]) {
      expect(() => checkRole(m, noKey, member)).toThrow(/not allowed/);
    }
  });
});
