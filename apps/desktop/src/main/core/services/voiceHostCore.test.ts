import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { COHERE_MAX_SEC, LONG_PART_SEC, STT_RATE, VoiceHostCore, cleanText, coherePad, quietCuts, type HostRequest, type SherpaAddon } from './voiceHostCore';

/** a fake addon: counts calls and hears each part's length */
function fakeAddon(o: { failCreate?: boolean; failDecode?: boolean } = {}) {
  const calls: string[] = [];
  const heard: number[] = [];
  const configs: { modelConfig: { cohereTranscribe: { language: string } } }[] = [];
  const addon: SherpaAddon = {
    async createOfflineRecognizerAsync(c) { calls.push('createRec'); configs.push(c as never); if (o.failCreate) throw new Error('no such file'); return { rec: true }; },
    offlineRecognizerSetConfig(_r, c) { calls.push('setConfig'); configs.push(c as never); },
    createOfflineStream() { return { samples: 0 }; },
    acceptWaveformOffline(stream, w) { (stream as { samples: number }).samples = w.samples.length; },
    async decodeOfflineStreamAsync() { if (o.failDecode) throw new Error('boom'); },
    getOfflineStreamResultAsJson(stream) {
      heard.push((stream as { samples: number }).samples);
      return JSON.stringify({ text: ` part${heard.length} `, lang: '<|en|>' });
    },
  };
  return { addon, calls, heard, configs };
}

const base = { addonPath: '/x/sherpa-onnx.node', modelDir: '/m/nano' };

describe('quietCuts', () => {
  it('cuts 70 s at the quiet points of each part’s last 4 s', () => {
    const n = 70 * STT_RATE;
    const s = new Int16Array(n);
    // loud everywhere, with a short silence at 26 s and at 51 s
    for (let i = 0; i < n; i++) s[i] = i % 2 ? 8000 : -8000;
    const hush = (sec: number) => { for (let i = sec * STT_RATE; i < sec * STT_RATE + 800; i++) s[i] = 0; };
    hush(26);
    hush(51);
    const cuts = quietCuts(s, STT_RATE, 28, 4);
    expect(cuts.length).toBe(2);
    expect(Math.abs(cuts[0]! - 26 * STT_RATE)).toBeLessThan(800);
    expect(Math.abs(cuts[1]! - 51 * STT_RATE)).toBeLessThan(800);
    // never longer than 28 s
    let start = 0;
    for (const c of [...cuts, n]) { expect(c - start).toBeLessThanOrEqual(28 * STT_RATE); start = c; }
  });

  it('leaves short audio whole', () => {
    expect(quietCuts(new Int16Array(LONG_PART_SEC * STT_RATE), STT_RATE)).toEqual([]);
  });
});

describe('coherePad', () => {
  it('gives each part half its length in silence, at least half a second, within one pass', () => {
    expect(coherePad(4 * STT_RATE)).toBe(2 * STT_RATE);
    expect(coherePad(STT_RATE / 10)).toBe(STT_RATE / 2);
    expect(coherePad(25 * STT_RATE)).toBe((COHERE_MAX_SEC - 25) * STT_RATE);
    expect(coherePad(COHERE_MAX_SEC * STT_RATE)).toBe(0);
  });
});

describe('VoiceHostCore', () => {
  it('hears with Cohere Transcribe, long audio in pieces, each padded, the words joined', async () => {
    const f = fakeAddon();
    const core = new VoiceHostCore({ loadAddon: () => f.addon, numThreads: 2 });
    const pcm16 = new Int16Array(60 * STT_RATE).fill(9000);
    const r = await core.handle({ id: 1, type: 'transcribe', language: 'ar', pcm16, ...base });
    expect(r).toEqual({ id: 1, text: 'part1 part2 part3' });
    expect(f.configs).toEqual([{
      featConfig: { sampleRate: STT_RATE, featureDim: 80 },
      modelConfig: {
        cohereTranscribe: { encoder: join('/m', 'nano', 'encoder.onnx'), decoder: join('/m', 'nano', 'decoder.onnx'), language: 'ar', usePunct: 1, useItn: 1 },
        tokens: join('/m', 'nano', 'tokens.txt'), numThreads: 2, provider: 'cpu', debug: 0,
      },
    }]);
    // no piece longer than one pass, each with silence after it (Cohere stops early without), still within one pass
    const ends = [...quietCuts(pcm16, STT_RATE), pcm16.length];
    expect(f.heard).toEqual(ends.map((end, k) => end - (ends[k - 1] ?? 0)).map((n) => n + coherePad(n)));
    for (const h of f.heard) expect(h).toBeLessThanOrEqual(COHERE_MAX_SEC * STT_RATE);
  });

  it('keeps the model loaded: another language only reconfigures it, a warm-up loads it ahead', async () => {
    const f = fakeAddon();
    const core = new VoiceHostCore({ loadAddon: () => f.addon });
    const pcm16 = new Int16Array(STT_RATE);
    expect(await core.handle({ id: 1, type: 'warm', language: 'ar', ...base })).toEqual({ id: 1, ok: true });
    await core.handle({ id: 2, type: 'transcribe', language: 'ar', pcm16, ...base });
    expect(f.calls).toEqual(['createRec']);
    await core.handle({ id: 3, type: 'transcribe', language: 'en', pcm16, ...base });
    expect(f.calls).toEqual(['createRec', 'setConfig']);
    expect(f.configs[1]!.modelConfig.cohereTranscribe.language).toBe('en');
    // it always needs a language
    await core.handle({ id: 4, type: 'warm', language: '', ...base });
    expect(f.configs[2]!.modelConfig.cohereTranscribe.language).toBe('en');
  });

  it('hears nothing in an empty recording', async () => {
    const f = fakeAddon();
    const core = new VoiceHostCore({ loadAddon: () => f.addon });
    expect(await core.handle({ id: 1, type: 'transcribe', language: 'ar', pcm16: new Int16Array(0), ...base })).toEqual({ id: 1, text: '' });
    expect(f.heard).toEqual([]);
  });

  it('answers failures with their kind and runs one request at a time, in order', async () => {
    const req: HostRequest = { id: 1, type: 'transcribe', language: 'ar', pcm16: new Int16Array(100), ...base };
    expect(await new VoiceHostCore({ loadAddon: () => { throw new Error('dlopen failed'); } }).handle(req)).toEqual({ id: 1, error: 'runtime-unavailable', detail: 'dlopen failed' });
    expect(await new VoiceHostCore({ loadAddon: () => fakeAddon({ failCreate: true }).addon }).handle(req)).toMatchObject({ error: 'model-load-failed', detail: 'no such file' });
    expect(await new VoiceHostCore({ loadAddon: () => fakeAddon({ failDecode: true }).addon }).handle(req)).toMatchObject({ id: 1, error: 'inference-failed', detail: 'boom' });

    const order: number[] = [];
    const core = new VoiceHostCore({ loadAddon: () => fakeAddon().addon });
    await Promise.all([1, 2, 3].map((id) => core.handle({ ...req, id }).then((r) => order.push(r.id))));
    expect(order).toEqual([1, 2, 3]);
  });
});

describe('cleanText', () => {
  it('takes the model’s tags and unknown words out', () => {
    expect(cleanText('<|ar|> مرحبا  <unk> يا لبيب ')).toBe('مرحبا يا لبيب');
  });
});
