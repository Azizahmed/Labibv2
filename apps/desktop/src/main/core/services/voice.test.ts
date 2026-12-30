import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { VOICE_WARM_MS, type EventPayload, type Message, type VoiceModelId } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import type { CoreDeps } from '../context';
import { FakeRuntime } from '../testing/fakeRuntime';
import { RpcError, silentLogger } from '../util';
import { decodeOggOpus, encodeOggOpus } from '../audio/opus';
import { pcmToWav, wavDecode } from '../audio/pcm';
import { VOICE_MODEL_SPECS, markerOf } from './voiceModels';
import type { VoiceEngine } from './voice';

const TINY = 'tinyasr'; // LABIB: what hears Arabic and English
const NANO = 'cohere-transcribe-2-nano'; // the other languages
const down = (async () => new Response('no', { status: 503 })) as unknown as typeof fetch;

/** a model's files as they'd be after a download: sparse files of the right sizes and the marker */
function placeModel(dataDir: string, id: VoiceModelId): void {
  const spec = VOICE_MODEL_SPECS[id];
  const dir = join(dataDir, 'voice-models', spec.dir);
  mkdirSync(dir, { recursive: true });
  // sparse: the right sizes without the bytes
  for (const f of spec.files) { writeFileSync(join(dir, f.name), ''); truncateSync(join(dir, f.name), f.bytes); }
  writeFileSync(join(dir, '.ok'), markerOf(spec));
}

const sine = (sec: number, rate: number, hz = 440) => Int16Array.from({ length: Math.round(sec * rate) }, (_, i) => Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 12000));

class FakeEngine implements VoiceEngine {
  heard: { model: string; pcm16: Int16Array; modelDir: string; language: string; languages?: string[] }[] = [];
  warmed: string[] = [];
  held: number[] = [];
  async transcribe(o: FakeEngine['heard'][number]) { this.heard.push(o); return '  hello\n  world '; }
  async warm(o: { modelDir: string; language: string }) { this.warmed.push(`${o.modelDir.split(/[\\/]/).pop()}:${o.language}`); }
  hold(ms: number) { this.held.push(ms); }
  async shutdown() {}
}

let root: string;
let core: Core;
let engine: FakeEngine;
const events: { event: string; payload: unknown }[] = [];

async function boot(o: { models?: VoiceModelId[]; deps?: Partial<CoreDeps> } = {}) {
  const dataDir = join(root, 'data');
  for (const id of o.models ?? []) placeModel(dataDir, id);
  engine = new FakeEngine();
  core = createCore({
    paths: { dataDir, botsRoot: join(root, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined,
    openTerminal: () => undefined,
    nativeNotify: () => undefined,
    version: '0.0.0-test',
    hostName: 'test-mac',
    log: silentLogger,
    validate: true,
    port: 0,
    quiet: true,
    computerBackends: () => [],
    helperTransport: () => null,
    voiceRuntime: { addonPath: __filename },
    voiceEngine: engine,
    systemLanguage: () => 'ar-SA',
    ...o.deps,
  });
  core.ctx.bus.on((e) => events.push({ event: e.event, payload: e.payload }));
  await core.start();
  // LABIB: Labib's server, which reads replies aloud (voiceSpeech.test.ts covers it)
  core.services.voice.speech.read = async (o) => ({ reading: { pcm16: sine(0.3, 24_000), sampleRate: 24_000, durationMs: 300, language: 'en' }, words: o.text });
  return core.services.voice;
}

beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'appubot-voice-')); events.length = 0; });
afterEach(async () => { await core?.stop(); rmSync(root, { recursive: true, force: true }); });

describe('VoiceService', () => {
  it('says why it is unavailable without a runtime, and that models are missing', async () => {
    const voice = await boot({ deps: { voiceEngine: undefined } });
    const st = voice.status();
    expect(st.supported).toBe(false);
    expect(st.reason).toMatch(/missing from this build/);
    expect(st.models.map((m) => m.phase)).toEqual(['missing', 'missing']);
    expect(voice.ready('stt')).toBe(false);
    expect(voice.hears()).toBe(false);
    expect(() => voice.download(NANO)).toThrow(RpcError);
    expect(voice.prepare().supported).toBe(false);
  });

  // LABIB: a cloud computer, or a chip sherpa-onnx has no build for
  it('hears Arabic and English where sherpa-onnx is missing, and says so for the rest', async () => {
    const voice = await boot({ models: [TINY], deps: { voiceRuntime: { error: 'Voice needs a 64-bit Mac, Windows or Linux computer.' } } });
    expect(voice.status()).toMatchObject({ supported: true, models: [{ id: TINY, phase: 'ready' }] });
    expect(voice.status().models).toHaveLength(1);
    expect(voice.ready('stt')).toBe(true);
    expect((await voice.transcribe({ audio: new Uint8Array(3200), format: 'pcm16' })).text).toBe('hello world');
    await expect(voice.transcribe({ audio: new Uint8Array(3200), format: 'pcm16', language: 'fr' })).rejects.toMatchObject({ code: 'voice_not_ready', message: expect.stringMatching(/Arabic and English only/) });
    expect(() => voice.download(NANO)).toThrow(/64-bit/);
  });

  it('fetches TinyASR for the first recording, and says why when it can’t', async () => {
    let asked = 0;
    const voice = await boot({ deps: { fetch: (async () => { asked++; return new Response('no', { status: 503 }); }) as unknown as typeof fetch } });
    expect(voice.status().supported).toBe(true);
    expect(voice.ready('stt')).toBe(true); // it comes by itself
    expect(asked).toBe(0);
    await expect(voice.transcribe({ audio: new Uint8Array(320), format: 'pcm16' })).rejects.toMatchObject({ code: 'voice_not_ready', message: expect.stringMatching(/503/) });
    expect(asked).toBeGreaterThan(0);
    expect(engine.heard).toEqual([]);
  });

  it('goes on with the model from before while TinyASR downloads', async () => {
    const voice = await boot({ models: [NANO], deps: { fetch: down } });
    await voice.transcribe({ audio: new Uint8Array(3200), format: 'pcm16', language: 'en' });
    expect(engine.heard[0]).toMatchObject({ model: NANO, language: 'en', languages: ['en'] });
    placeModel(join(root, 'data'), TINY);
    await voice.transcribe({ audio: new Uint8Array(3200), format: 'pcm16', language: 'en' });
    expect(engine.heard[1]).toMatchObject({ model: TINY, language: 'en', languages: ['en'] });
  });

  it('tells the languages apart only when none was picked, and leaves another language to its own model', async () => {
    const voice = await boot({ models: [TINY] });
    const hear = async (language?: string) => { await voice.transcribe({ audio: new Uint8Array(3200), format: 'pcm16', ...(language ? { language } : {}) }); return engine.heard.at(-1)!; };
    expect(await hear()).toMatchObject({ model: TINY, languages: ['ar', 'en'] }); // the computer's own first
    expect((await hear('ar')).languages).toEqual(['ar']);
    core.services.settings.update({ voice: { ...core.services.settings.get().voice, language: 'en' } });
    expect((await hear()).languages).toEqual(['en']);
    core.services.settings.update({ voice: { ...core.services.settings.get().voice, language: 'de' } });
    expect(voice.ready('stt')).toBe(false);
    await expect(hear()).rejects.toMatchObject({ code: 'voice_not_ready', message: expect.stringMatching(/not downloaded yet/) });
    placeModel(join(root, 'data'), NANO);
    expect(voice.ready('stt')).toBe(true);
    expect(await hear()).toMatchObject({ model: NANO, languages: ['de'] });
  });

  it('transcribes 16 kHz PCM, WAV and OGG/Opus', async () => {
    const voice = await boot({ models: [TINY] });
    expect(voice.ready('stt')).toBe(true);
    expect(voice.ready('tts')).toBe(true);
    const pcm = sine(1.5, 16_000);
    const bytes = new Uint8Array(pcm.buffer);
    const r = await voice.transcribe({ audio: bytes, format: 'pcm16' });
    expect(r).toEqual({ text: 'hello world', durationMs: 1500 });
    expect(engine.heard[0]).toMatchObject({ language: 'ar' });
    expect(engine.heard[0]!.pcm16.length).toBe(24_000);

    // an odd offset (a pooled Buffer) still reads
    const odd = new Uint8Array(bytes.byteLength + 1);
    odd.set(bytes, 1);
    expect((await voice.transcribe({ audio: odd.subarray(1), format: 'pcm16', language: 'en-US' })).durationMs).toBe(1500);
    expect(engine.heard[1]!.language).toBe('en');

    const wav = pcmToWav(new Uint8Array(sine(1, 48_000).buffer), 48_000);
    expect((await voice.transcribe({ audio: wav, format: 'encoded', mimeType: 'audio/wav' })).durationMs).toBe(1000);
    expect(engine.heard[2]!.pcm16.length).toBe(16_000);

    const ogg = encodeOggOpus(sine(2, 48_000), 48_000);
    const o = await voice.transcribe({ audio: ogg, format: 'ogg' });
    expect(o.text).toBe('hello world');
    expect(Math.abs(o.durationMs - 2000)).toBeLessThan(30);
    expect(Math.abs(engine.heard[3]!.pcm16.length - 32_000)).toBeLessThan(500);

    // anything else needs the desktop's decoder
    await expect(voice.transcribe({ audio: new Uint8Array([1, 2, 3, 4]), format: 'encoded', mimeType: 'audio/webm' })).rejects.toMatchObject({ code: 'unsupported' });
    await expect(voice.transcribe({ audio: new Uint8Array(3), format: 'pcm16' })).rejects.toMatchObject({ code: 'invalid_params' });
    await expect(voice.transcribe({ audio: new Uint8Array(181 * 16_000 * 2), format: 'pcm16' })).rejects.toMatchObject({ code: 'invalid_params' });
  });

  it('converts a stored OGG/Opus recording to a WAV file once, and answers a WAV as it is', async () => {
    const voice = await boot({ models: [] });
    const ogg = core.services.files.upload(encodeOggOpus(sine(2, 48_000), 48_000), 'note.ogg', 'audio/ogg');
    const wav = await voice.convert(ogg.id);
    expect(wav).toMatchObject({ name: 'note.wav', mimeType: 'audio/wav' });
    expect(wav.id).not.toBe(ogg.id);
    const decoded = wavDecode(new Uint8Array(readFileSync(core.services.files.getRecord(wav.id)!.storedPath)));
    expect(decoded.sampleRate).toBe(48_000);
    expect(Math.abs(decoded.pcm16.length - 96_000)).toBeLessThan(5000);
    // the same copy next time; a WAV needs no copy; a missing file is said
    expect((await voice.convert(ogg.id)).id).toBe(wav.id);
    expect((await voice.convert(wav.id)).id).toBe(wav.id);
    await expect(voice.convert('file_nope')).rejects.toMatchObject({ code: 'not_found' });
  });

  it('decodes other recordings with deps.decodeAudio', async () => {
    const voice = await boot({ models: [NANO], deps: { decodeAudio: async () => ({ pcm16: sine(0.5, 48_000), sampleRate: 48_000 }) } });
    const r = await voice.transcribe({ audio: new Uint8Array(10), format: 'encoded', mimeType: 'audio/webm' });
    expect(r.durationMs).toBe(500);
    expect(engine.heard[0]!.pcm16.length).toBe(8000);
  });

  it('speaks a reply as OGG/Opus, or as a WAV for a live conversation', async () => {
    const voice = await boot();
    const r = await voice.speak({ text: 'Hello there.' });
    expect(r).toMatchObject({ mimeType: 'audio/ogg', language: 'en' });
    expect(Math.abs((decodeOggOpus(r.audio).pcm16.length / 48) - r.durationMs)).toBeLessThan(25);
    const w = await voice.speak({ text: 'Hello there.', format: 'wav', live: true });
    expect(w.mimeType).toBe('audio/wav');
    const wav = wavDecode(w.audio);
    expect(wav.sampleRate).toBe(24_000);
    expect(Math.abs(wav.pcm16.length / 24 - w.durationMs)).toBeLessThan(2);
  });

  it('warms nothing while the model is missing', async () => {
    const voice = await boot();
    expect(await voice.warm()).toEqual({ stt: false, tts: false });
    expect(engine.held).toEqual([]);
  });

  it('warms the model on disk in the language it will hear, and holds it for a while', async () => {
    const voice = await boot({ models: [TINY] });
    expect(await voice.warm()).toEqual({ stt: true, tts: false });
    expect(engine.held).toEqual([VOICE_WARM_MS]);
    expect(engine.warmed).toEqual(['tinyasr-ar-en:ar']);
  });

  it('leaves the speech model alone for a client that hears by itself', async () => {
    const voice = await boot({ models: [TINY] });
    expect(await voice.warm('voice')).toEqual({ stt: false, tts: false });
    expect(engine.warmed).toEqual([]);
    expect(await voice.warm('speech')).toEqual({ stt: true, tts: false });
  });

  it('keeps a message’s reading as a voice part', async () => {
    const voice = await boot();
    const bot = core.services.bots.list()[0]!;
    const thread = core.services.threads.create({ botId: bot.id });
    const now = Date.now();
    const msg: Message = { id: 'msg_test1', threadId: thread.id, role: 'agent', parts: [{ type: 'text', text: 'Hello there.' }], status: 'complete', via: 'desktop', createdAt: now, updatedAt: now };
    core.services.threads.addMessage(msg);
    const r = await voice.speakForMessage(thread.id, msg.id, { text: 'Hello there.' });
    expect(r.file.mimeType).toBe('audio/ogg');
    const part = events.find((e) => e.event === 'message.part')?.payload as EventPayload<'message.part'>;
    expect(part).toMatchObject({ threadId: thread.id, messageId: msg.id, partIndex: 1, part: { type: 'voice', kind: 'reply', transcript: 'Hello there.', file: { id: r.file.id } } });
    const rec = core.services.files.getRecord(r.file.id)!;
    expect(rec.threadId).toBeUndefined();
    expect(readFileSync(rec.storedPath).byteLength).toBe(r.audio.byteLength);
    await expect(voice.speakForMessage(thread.id, 'msg_nope', { text: 'x' })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('says it is busy while it hears', async () => {
    const voice = await boot({ models: [TINY] });
    await voice.transcribe({ audio: new Uint8Array(3200), format: 'pcm16' });
    const busy = events.filter((e) => e.event === 'voice.status').map((e) => (e.payload as EventPayload<'voice.status'>).busy.stt);
    expect(busy).toEqual([true, false]);
  });

  it('sends voice.status while a model downloads, and on cancel', async () => {
    let release: () => void = () => undefined;
    const fakeFetch = (async (_url: string, init?: RequestInit) => {
      let sent = false;
      const body = new ReadableStream<Uint8Array>({
        async pull(c) {
          if (!sent) { sent = true; c.enqueue(new Uint8Array(100_000)); return; }
          await new Promise<void>((resolve, reject) => { release = resolve; init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))); });
        },
      });
      return new Response(body);
    }) as unknown as typeof fetch;
    const voice = await boot({ deps: { fetch: fakeFetch } });
    // a client that hears by itself needs nothing downloaded here
    expect(voice.prepare('voice').models.map((m) => m.phase)).toEqual(['missing', 'missing']);
    expect(voice.prepare().models.map((m) => m.phase)).toEqual(['downloading', 'missing']);
    const statuses = () => events.filter((e) => e.event === 'voice.status').map((e) => e.payload as EventPayload<'voice.status'>);
    const moving = () => statuses().some((s) => (s.models[0]!.progress ?? 0) > 0);
    for (let i = 0; i < 100 && !moving(); i++) await new Promise((r) => setTimeout(r, 20));
    expect(moving()).toBe(true);
    await expect(voice.remove(TINY)).rejects.toMatchObject({ code: 'busy' });
    expect(voice.cancel(TINY).models[0]!.phase).toBe('missing');
    release();
    await new Promise((r) => setTimeout(r, 50));
    expect(statuses().at(-1)!.models.map((m) => m.phase)).toEqual(['missing', 'missing']);
    expect((await voice.remove(TINY)).models[0]!.phase).toBe('missing');
  });

  it('a failed download shows as an error', async () => {
    const voice = await boot({ deps: { fetch: down } });
    voice.download(TINY);
    for (let i = 0; i < 50 && voice.status().models[0]!.phase !== 'error'; i++) await new Promise((r) => setTimeout(r, 10));
    const m = voice.status().models[0]!;
    expect(m.phase).toBe('error');
    expect(m.message).toMatch(/503/);
  });
});
