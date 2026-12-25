// LABIB: what people get of voice (logged items 76 and 77): Cohere Transcribe 2 Nano alone hears, Labib's server reads
// replies aloud within the account's minutes, and a reply that can't be spoken fails as `voice_unavailable` with why.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { VOICE_OFFER, type VoiceModelId } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import type { CoreDeps } from '../context';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';
import { wavDecode } from '../audio/pcm';
import { checkRole } from '../handlers';
import { CloudFakeBackend } from './cloudFake';
import { VOICE_MODEL_SPECS, markerOf } from './voiceModels';
import type { VoiceEngine } from './voice';

function placeModel(dataDir: string, id: VoiceModelId): void {
  const spec = VOICE_MODEL_SPECS[id];
  const dir = join(dataDir, 'voice-models', spec.dir);
  mkdirSync(dir, { recursive: true });
  for (const f of spec.files) { writeFileSync(join(dir, f.name), ''); truncateSync(join(dir, f.name), f.bytes); }
  writeFileSync(join(dir, '.ok'), markerOf(spec));
}

class FakeEngine implements VoiceEngine {
  heard: { model: string; language: string }[] = [];
  said: string[] = [];
  async transcribe(o: { pcm16: Int16Array; model: string; modelDir: string; language: string }) { this.heard.push({ model: o.model, language: o.language }); return 'مرحبا يا لبيب'; }
  async speak(o: { text: string }) { this.said.push(o.text); return { pcm16: new Int16Array(4410).fill(900), sampleRate: 44_100 }; }
  async shutdown() {}
}

let root: string;
let core: Core;
let engine: FakeEngine;
let fake: CloudFakeBackend;
const events: { event: string; payload: any }[] = [];
const opened: string[] = [];
const logged: string[] = [];

async function boot(o: { models?: VoiceModelId[]; deps?: Partial<CoreDeps>; signIn?: boolean } = {}) {
  const dataDir = join(root, 'data');
  for (const id of o.models ?? []) placeModel(dataDir, id);
  engine = new FakeEngine();
  fake = new CloudFakeBackend({ state: 'no-plan' });
  core = createCore({
    paths: { dataDir, botsRoot: join(root, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: (url: string) => { opened.push(url); }, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test', validate: true, port: 0, quiet: true,
    log: { ...silentLogger, warn: (m: string) => { logged.push(m); } },
    computerBackends: () => [], helperTransport: () => null,
    voiceRuntime: { addonPath: __filename }, voiceEngine: engine,
    cloudBackendUrl: 'https://cloud.test/', cloudFetch: fake.fetch,
    secretBox: { encrypt: (s) => `sealed:${s}`, decrypt: (s) => s.replace(/^sealed:/, '') },
    ...o.deps,
  });
  core.ctx.bus.on((e) => events.push({ event: e.event, payload: e.payload }));
  await core.start();
  if (o.signIn !== false) {
    const { state } = await core.services.cloudAccount.startSignIn();
    await core.services.cloudAccount.finishSignIn({ code: 'the-code', state });
  }
  return core.services.voice;
}

beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'labib-voice-speech-')); events.length = 0; opened.length = 0; logged.length = 0; });
afterEach(async () => { await core?.stop(); fake?.close(); rmSync(root, { recursive: true, force: true }); });

describe('hearing: Cohere Transcribe 2 Nano is the one model people get', () => {
  it('lists the Nano alone, and no voice model', async () => {
    const voice = await boot({ signIn: false });
    expect(VOICE_OFFER).toEqual({ stt: ['cohere-transcribe-2-nano'], tts: [], providers: false, server: true });
    expect(voice.status().models.map((m) => [m.id, m.kind, m.phase])).toEqual([['cohere-transcribe-2-nano', 'stt', 'missing']]);
    expect(voice.ready('stt')).toBe(false);
  });

  it('hears with the Nano whatever Settings picked before, and never with an older model left on disk', async () => {
    const voice = await boot({ models: ['nemotron-3.5-asr', 'cohere-transcribe-2-nano'], signIn: false });
    core.services.settings.update({ voice: { ...core.services.settings.get().voice, sttModel: 'nemotron-3.5-asr' } });
    const r = await voice.transcribe({ audio: new Uint8Array(3200), format: 'pcm16', language: 'ar' });
    expect(r.text).toBe('مرحبا يا لبيب');
    expect(engine.heard).toEqual([{ model: 'cohere-transcribe-2-nano', language: 'ar' }]);
  });

  it('is not ready on an older model alone: the Nano is downloaded', async () => {
    const voice = await boot({ models: ['nemotron-3.5-asr'], signIn: false });
    expect(voice.ready('stt')).toBe(false);
    await expect(voice.transcribe({ audio: new Uint8Array(3200), format: 'pcm16' })).rejects.toMatchObject({ code: 'voice_not_ready' });
    const asked: string[] = [];
    core.ctx.deps.fetch = (async (url: string) => { asked.push(String(url)); return new Response('no', { status: 500 }); }) as unknown as typeof fetch;
    voice.prepare();
    await new Promise((r) => setTimeout(r, 30));
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every((u) => u.includes('choppli-cohere-transcribe-2-nano-sherpa/resolve/9a7bd0840fd99dc24dd6191544b72938b94448f1/'))).toBe(true);
  });

  it('tells the Nano the computer’s language when none is picked (it can’t find the language itself)', async () => {
    let voice = await boot({ models: ['cohere-transcribe-2-nano'], signIn: false, deps: { systemLanguage: () => 'en-US' } });
    await voice.transcribe({ audio: new Uint8Array(3200), format: 'pcm16' });
    expect(engine.heard.at(-1)!.language).toBe('en');
    await core.stop(); fake.close();
    voice = await boot({ models: ['cohere-transcribe-2-nano'], signIn: false, deps: { systemLanguage: () => 'ar-SA' } });
    await voice.transcribe({ audio: new Uint8Array(3200), format: 'pcm16' });
    expect(engine.heard.at(-1)!.language).toBe('ar');
    // a language it doesn't take: Arabic, its first
    await voice.transcribe({ audio: new Uint8Array(3200), format: 'pcm16', language: 'hi' });
    expect(engine.heard.at(-1)!.language).toBe('ar');
  });

  it('ignores a speech provider a person saved before: this computer hears', async () => {
    const voice = await boot({ models: ['cohere-transcribe-2-nano'], signIn: false });
    voice.cloud.save({ provider: { id: 'el', kind: 'elevenlabs', name: 'ElevenLabs', voice: 'v1' }, key: 'sk-test-0000' });
    voice.cloud.use({ stt: 'el', tts: 'el' });
    const before = fake.requests.length;
    await voice.transcribe({ audio: new Uint8Array(3200), format: 'pcm16' });
    expect(engine.heard.length).toBe(1);
    expect(fake.requests.length).toBe(before);
  });
});

describe('speaking: Labib’s server reads replies aloud', () => {
  it('sends the words to the server as the account and answers with its audio; no voice model is needed', async () => {
    const voice = await boot();
    expect(voice.ready('tts')).toBe(true);
    const r = await voice.speak({ text: '**مرحبًا** بك في لبيب.', format: 'wav', live: true });
    expect(r.mimeType).toBe('audio/wav');
    expect(r.language).toBe('ar');
    const wav = wavDecode(r.audio);
    expect(wav.sampleRate).toBe(24_000);
    expect(wav.pcm16.length).toBeGreaterThan(1000);
    const asked = fake.requests.filter((x) => x.path === '/voice/speak');
    // plain words (no Markdown), the language, and nothing that names a key or a provider
    expect(asked.map((x) => x.body)).toEqual([{ text: 'مرحبًا بك في لبيب.', language: 'ar' }]);
    expect(engine.said).toEqual([]);
  });

  it('tells every app the allowance as it moves', async () => {
    const voice = await boot();
    fake.voice.seconds = 60;
    expect(await voice.speech.allowance()).toMatchObject({ signedIn: true, allowance: { remainingSeconds: 900, free: { seconds: 900, usedSeconds: 0 } } });
    await voice.speak({ text: 'Hello there.', format: 'wav' });
    const sent = events.filter((e) => e.event === 'voice.allowance').at(-1)!;
    expect(sent.payload).toMatchObject({ signedIn: true, allowance: { remainingSeconds: 840, free: { usedSeconds: 60 } } });
    expect((await voice.speech.allowance()).why).toBeUndefined();
  });

  it('stops speaking when the minutes end, with why, in the computer’s language', async () => {
    const voice = await boot({ deps: { systemLanguage: () => 'ar-SA' } });
    fake.voice.seconds = 900;
    await voice.speak({ text: 'الجملة الأولى.', format: 'wav' });
    expect(events.filter((e) => e.event === 'voice.allowance').at(-1)!.payload).toMatchObject({ why: 'allowance', allowance: { remainingSeconds: 0 } });
    await expect(voice.speak({ text: 'الجملة الثانية.', format: 'wav' })).rejects.toMatchObject({ code: 'voice_unavailable', data: { why: 'allowance' }, message: 'انتهت دقائق الصوت لديك.' });
    expect(await voice.speech.allowance()).toMatchObject({ why: 'allowance' });
    // an hour bought: it speaks again
    expect(await voice.speech.buy()).toEqual({ checkoutUrl: 'https://cloud.test/checkout/voice-hour' });
    // the window or the phone that asked opens it: not the core as well
    expect(opened.filter((u) => u.includes('/checkout/'))).toEqual([]);
    expect(await voice.speech.allowance()).toMatchObject({ signedIn: true, allowance: { remainingSeconds: 3600, bought: { seconds: 3600 } } });
    expect((await voice.speech.allowance()).why).toBeUndefined();
    expect((await voice.speak({ text: 'الجملة الثانية.', format: 'wav' })).mimeType).toBe('audio/wav');
  });

  it('says why when nobody is signed in, the server can’t be reached, or speech is off there', async () => {
    const voice = await boot({ signIn: false });
    await expect(voice.speak({ text: 'Hello.', format: 'wav' })).rejects.toMatchObject({ code: 'voice_unavailable', data: { why: 'signed_out' }, message: 'Sign in to Labib to hear replies aloud.' });
    expect(await voice.speech.allowance()).toEqual({ signedIn: false, why: 'signed_out' });
    expect(fake.requests.some((x) => x.path.startsWith('/voice/'))).toBe(false);
    const { state } = await core.services.cloudAccount.startSignIn();
    await core.services.cloudAccount.finishSignIn({ code: 'c', state });
    fake.voice.available = false;
    expect(await voice.speech.allowance(true)).toMatchObject({ signedIn: true, why: 'off' });
    await expect(voice.speak({ text: 'Hello.', format: 'wav' })).rejects.toMatchObject({ code: 'voice_unavailable', data: { why: 'off' } });
    fake.voice.available = true;
    await voice.speech.allowance(true);
    fake.voice.fail = { status: 503, code: 'voice_unavailable' };
    await expect(voice.speak({ text: 'Hello.', format: 'wav' })).rejects.toMatchObject({ code: 'voice_unavailable', data: { why: 'failed' } });
    core.ctx.deps.cloudFetch = undefined;
    expect(logged.some((l) => /the reply wasn’t spoken \(failed\)/.test(l))).toBe(true);
  });

  it('never reads with a voice model left on disk from before, nor with a provider a person saved', async () => {
    const voice = await boot({ models: ['supertonic-3', 'kokoro-en'] });
    voice.cloud.save({ provider: { id: 'el', kind: 'elevenlabs', name: 'ElevenLabs', voice: 'v1' }, key: 'sk-test-0000' });
    voice.cloud.use({ tts: 'el' });
    fake.voice.fail = { status: 503, code: 'voice_unavailable' };
    await expect(voice.speak({ text: 'Hello.', format: 'wav' })).rejects.toMatchObject({ code: 'voice_unavailable' });
    expect(engine.said).toEqual([]);
    expect(voice.status().models.some((m) => m.kind === 'tts')).toBe(false);
  });

  it('keeps a slot for a local voice: one that is offered and downloaded reads when the server can’t, and says so', async () => {
    const voice = await boot({ models: ['kokoro-en'], deps: { voiceOffer: { ...VOICE_OFFER, tts: ['kokoro-en'] } } });
    expect(voice.status().models.map((m) => m.id)).toEqual(['cohere-transcribe-2-nano', 'kokoro-en']);
    fake.voice.fail = { status: 503, code: 'voice_unavailable' };
    const r = await voice.speak({ text: 'Hello there.', format: 'wav' });
    expect(engine.said).toEqual(['Hello there.']);
    expect(r.notice).toBe('The voice isn’t available right now.');
    // the server reads when it can
    fake.voice.fail = undefined;
    await voice.speak({ text: 'Hello again.', format: 'wav' });
    expect(engine.said).toEqual(['Hello there.']);
  });

  it('a cloud computer speaks for its owner with the token it already has', async () => {
    const seen: { url: string; auth: string | null }[] = [];
    const voice = await boot({
      signIn: false,
      deps: {
        cloud: { publicUrl: 'https://c.test', controlToken: 'ctl', backendUrl: 'https://api.test', backendToken: 'bk_fake.0000', maxLiveSessions: 3 },
        cloudFetch: (async (url: string, init?: RequestInit) => {
          seen.push({ url: String(url), auth: new Headers(init?.headers).get('authorization') });
          return new Response(JSON.stringify({
            audio: Buffer.from(new Int16Array(2400).buffer).toString('base64'), sampleRate: 24_000, durationMs: 100,
            allowance: { available: true, remainingSeconds: 899.9, free: { seconds: 900, usedSeconds: 0.1 }, bought: { seconds: 0, usedSeconds: 0 }, extraHour: { amount: 1000, currency: 'SAR', display: 'SAR 10', interval: 'once', taxInclusive: true } },
          }), { status: 200, headers: { 'content-type': 'application/json' } });
        }) as unknown as typeof fetch,
      },
    });
    expect((await voice.speak({ text: 'Hello.', format: 'wav' })).durationMs).toBe(100);
    expect(seen).toEqual([{ url: 'https://api.test/v1/voice/speak', auth: 'Bearer bk_fake.0000' }]);
    await expect(voice.speech.buy()).rejects.toMatchObject({ code: 'unsupported' });
  });
});

describe('speaking in a call: the reading is heard while it is made', () => {
  /** a streamed reading: the pieces as they came, with when (ms since asked) */
  async function streamed(voice: Awaited<ReturnType<typeof boot>>, text: string, o: { id?: string; stopAfter?: number } = {}) {
    const t0 = Date.now();
    const pieces: { seq: number; samples: number; rate: number; at: number }[] = [];
    const id = o.id ?? 'sp_test0001';
    const r = await voice.speakStreamed({ text, live: true }, id, (seq, pcm16, sampleRate) => {
      pieces.push({ seq, samples: pcm16.length, rate: sampleRate, at: Date.now() - t0 });
      if (o.stopAfter && pieces.length >= o.stopAfter) voice.stopStream(id);
      return true;
    });
    return { r, pieces, ms: Date.now() - t0 };
  }

  it('hands the first audio on long before the reading is over, on a voice as slow as a real one', async () => {
    const voice = await boot();
    // a session takes 150 ms to open, the first audio comes 100 ms after the words, audio is made at twice real time
    // (six seconds of it: a machine that stands still for a second doesn't make the first piece look late)
    fake.tune({ voiceSlow: { openMs: 150, firstMs: 100, pace: 2 } });
    fake.voice.seconds = 6;
    const { r, pieces, ms } = await streamed(voice, 'عاصمة فرنسا هي باريس.');
    expect(pieces.map((p) => p.seq)).toEqual(pieces.map((_, i) => i));
    expect(pieces.reduce((n, p) => n + p.samples, 0)).toBe(144_000);
    expect(r).toMatchObject({ durationMs: 6000, language: 'ar', timing: { server: { warm: false } } });
    expect(r.cut).toBeUndefined();
    // the whole reading took over three seconds to make; its first piece was here in about a quarter of one
    expect(ms).toBeGreaterThan(3150);
    expect(pieces[0]!.at).toBeLessThan(1600);
    expect(r.timing.firstMs).toBeLessThan(1600);
    expect(fake.requests.filter((x) => x.path === '/voice/speak/stream').map((x) => x.body)).toEqual([{ text: 'عاصمة فرنسا هي باريس.', language: 'ar' }]);
    // the minutes are counted there and told here
    expect((await voice.speech.allowance()).allowance!.remainingSeconds).toBe(894);
  });

  it('asks the server to get its voice ready while a call is on, so the next sentence waits for no session', async () => {
    const voice = await boot({ deps: { systemLanguage: () => 'ar-SA' } });
    fake.tune({ voiceSlow: { openMs: 1500, firstMs: 20, pace: 50 } });
    fake.voice.seconds = 0.5;
    // voice mode's own call, every 20 s while it is open
    await voice.warm('voice');
    await new Promise((res) => setTimeout(res, 1750));
    expect(fake.requests.filter((x) => x.path === '/voice/warm').map((x) => x.body)).toEqual([{ language: 'ar' }]);
    const first = await streamed(voice, 'أهلًا بك.');
    expect(first.r.timing.server).toMatchObject({ warm: true });
    expect(first.pieces[0]!.at).toBeLessThan(1250); // less than a session takes to open
    // asked again at once, the server is not: once every while is enough
    await voice.warm('voice');
    expect(fake.requests.filter((x) => x.path === '/voice/warm').length).toBe(1);
  });

  it('stops the server’s voice when the reading is stopped, and only what was made is counted', async () => {
    const voice = await boot();
    fake.tune({ voiceSlow: { openMs: 0, firstMs: 0, pace: 1 } });
    fake.voice.seconds = 30;
    const { r, pieces } = await streamed(voice, 'جواب طويل جدًا.', { stopAfter: 3 });
    expect(r.cut).toBe(true);
    expect(pieces.length).toBeLessThan(10);
    expect(r.durationMs).toBeLessThan(1000);
    await new Promise((res) => setTimeout(res, 100));
    const left = (await voice.speech.allowance(true)).allowance!.remainingSeconds;
    expect(left).toBeGreaterThan(895);
    expect(left).toBeLessThan(900);
  });

  it('asks a server from before for the whole reading and hands it on in one piece', async () => {
    const voice = await boot();
    fake.tune({ voiceStream: false });
    fake.voice.seconds = 1;
    const a = await streamed(voice, 'مرحبًا.');
    expect(a.pieces.map((p) => p.samples)).toEqual([24_000]);
    expect(a.r.durationMs).toBe(1000);
    // and doesn't ask for a stream again for a while
    await streamed(voice, 'مرحبًا.', { id: 'sp_test0002' });
    expect(fake.requests.filter((x) => x.path === '/voice/speak/stream').length).toBe(1);
    expect(fake.requests.filter((x) => x.path === '/voice/speak').length).toBe(2);
  });

  it('refuses as the whole reading does when the minutes are gone or nobody is signed in: the call writes the reply instead', async () => {
    const voice = await boot();
    fake.voice.usedSeconds = 900;
    const e = await streamed(voice, 'مرحبًا.').catch((x: unknown) => x as { code: string; data: { why: string } });
    expect(e).toMatchObject({ code: 'voice_unavailable', data: { why: 'allowance' } });
    await core.services.cloudAccount.signOut();
    const out = await streamed(voice, 'مرحبًا.', { id: 'sp_test0003' }).catch((x: unknown) => x as { code: string; data: { why: string } });
    expect(out).toMatchObject({ code: 'voice_unavailable', data: { why: 'signed_out' } });
  });
});

describe('who may ask', () => {
  const cx = (role: 'owner' | 'full' | 'limited' | 'agent', member = false) => ({ role, deviceId: role === 'owner' ? 'desktop' : 'd1', ...(member ? { member: { id: 'm1' } } : {}) }) as never;
  it('lets a limited phone read the allowance and speak, and only the owner buy an hour', () => {
    expect(() => checkRole('voice.allowance', {}, cx('limited'))).not.toThrow();
    expect(() => checkRole('voice.speak', {}, cx('limited'))).not.toThrow();
    expect(() => checkRole('voice.speak.stop', {}, cx('limited'))).not.toThrow();
    expect(() => checkRole('voice.allowance.buy', {}, cx('owner'))).not.toThrow();
    expect(() => checkRole('voice.allowance.buy', {}, cx('full'))).not.toThrow();
    for (const who of [cx('limited'), cx('agent'), cx('full', true)]) expect(() => checkRole('voice.allowance.buy', {}, who)).toThrow(/not allowed/);
    expect(() => checkRole('voice.allowance', {}, cx('agent'))).toThrow(/not allowed/);
  });
});
