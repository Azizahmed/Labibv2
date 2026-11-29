import { describe, expect, test } from 'vitest';
import { voiceModelMarker, type VoiceModelSpec } from '@appubot/protocol';
import { MARKER, ModelStore, errorCode, type ModelFs } from './modelStore';

const SPEC: VoiceModelSpec = {
  id: 'nemotron-3.5-asr', dir: 'tiny', base: 'https://example.test/r/',
  files: [
    { name: 'a.onnx', bytes: 10, sha256: 'a'.repeat(64) },
    { name: 'sub/b.txt', bytes: 5, sha256: 'b'.repeat(64) },
  ],
};

/** a phone's files in memory; downloads take `steps` and can be made to fail or wait */
function fakeFs() {
  const files = new Map<string, number>();
  const parts = new Map<string, number>();
  const text = new Map<string, string>();
  const fetched: string[] = [];
  const cancelled: string[] = [];
  let failNext: string | null = null;
  let hold: { resolve: () => void } | null = null;
  const fs: ModelFs = {
    stat: async (paths) => paths.map((p) => ({ size: files.get(p) ?? -1, part: parts.get(p) ?? -1 })),
    readText: async (p) => text.get(p) ?? null,
    writeText: async (p, t) => { text.set(p, t); },
    remove: async (p) => { for (const m of [files, parts, text]) for (const k of [...m.keys()]) if (k === p || k.startsWith(`${p}/`)) m.delete(k); },
    usage: async (p) => [...files.entries()].filter(([k]) => k.startsWith(`${p}/`)).reduce((n, [, v]) => n + v, 0),
    sha256: async (p) => (p.endsWith('a.onnx') ? 'a'.repeat(64) : 'b'.repeat(64)),
    download: async (o, onBytes) => {
      fetched.push(o.url);
      const start = parts.get(o.dest) ?? 0;
      onBytes(start + 1);
      if (hold) await new Promise<void>((r) => { hold = { resolve: r }; });
      if (failNext) { const code = failNext; failNext = null; parts.set(o.dest, start + 2); throw Object.assign(new Error(code), { code }); }
      parts.delete(o.dest);
      files.set(o.dest, o.bytes);
      onBytes(o.bytes);
    },
    cancel: (id) => { cancelled.push(id); hold?.resolve(); failNext = 'ERR_DOWNLOAD_CANCELLED'; },
  };
  return { fs, files, parts, text, fetched, cancelled, fail: (c: string) => { failNext = c; }, holdNext: () => { hold = { resolve: () => undefined }; } };
}

const store = (f: ReturnType<typeof fakeFs>) => new ModelStore('/root', f.fs, { 'nemotron-3.5-asr': SPEC });

describe('a model’s download on the phone', () => {
  test('every file to its folder from its pinned URL, then the desktop’s marker', async () => {
    const f = fakeFs();
    const s = store(f);
    await s.download('nemotron-3.5-asr');
    expect(f.fetched).toEqual(['https://example.test/r/a.onnx', 'https://example.test/r/sub/b.txt']);
    expect(f.text.get(`/root/tiny/${MARKER}`)).toBe(voiceModelMarker(SPEC));
    expect(s.state('nemotron-3.5-asr')).toMatchObject({ phase: 'ready', have: 15, total: 15, used: 15 });
  });

  test('ready is seen again from the files and the marker, without hashing', async () => {
    const f = fakeFs();
    await store(f).download('nemotron-3.5-asr');
    const again = store(f);
    expect((await again.refresh('nemotron-3.5-asr')).phase).toBe('ready');
    f.text.set(`/root/tiny/${MARKER}`, '[]');
    expect((await again.refresh('nemotron-3.5-asr')).phase).toBe('missing');
  });

  test('a failed download keeps what was checked, says why, and the next try goes on from there', async () => {
    const f = fakeFs();
    const s = store(f);
    await s.download('nemotron-3.5-asr').then(() => undefined, () => undefined);
    f.files.delete('/root/tiny/sub/b.txt');
    f.text.clear();
    f.fail('ERR_DOWNLOAD_NETWORK');
    await expect(s.download('nemotron-3.5-asr')).rejects.toMatchObject({ code: 'network' });
    expect(s.state('nemotron-3.5-asr')).toMatchObject({ phase: 'error', error: 'network' });
    // a.onnx was there: hashed, not fetched; b.txt's .part is resumed by the native downloader
    expect((await s.refresh('nemotron-3.5-asr')).partial).toBe(true);
    f.fetched.length = 0;
    await s.download('nemotron-3.5-asr');
    expect(f.fetched).toEqual(['https://example.test/r/sub/b.txt']);
    expect(s.ready('nemotron-3.5-asr')).toBe(true);
  });

  test('cancel stops it at once and keeps the part for later', async () => {
    const f = fakeFs();
    const s = store(f);
    f.holdNext();
    const p = s.download('nemotron-3.5-asr');
    await new Promise((r) => setTimeout(r, 0));
    expect(s.downloading('nemotron-3.5-asr')).toBe(true);
    s.cancel('nemotron-3.5-asr');
    await p;
    expect(f.cancelled).toEqual(['nemotron-3.5-asr']);
    expect(s.state('nemotron-3.5-asr')).toMatchObject({ phase: 'missing', partial: true });
  });

  test('delete takes the whole folder, and refuses while it downloads', async () => {
    const f = fakeFs();
    const s = store(f);
    await s.download('nemotron-3.5-asr');
    await s.remove('nemotron-3.5-asr');
    expect([...f.files.keys()]).toEqual([]);
    expect(s.state('nemotron-3.5-asr')).toMatchObject({ phase: 'missing', used: 0 });
    f.holdNext();
    const p = s.download('nemotron-3.5-asr');
    await new Promise((r) => setTimeout(r, 0));
    await expect(s.remove('nemotron-3.5-asr')).rejects.toMatchObject({ code: 'downloading' });
    s.cancel('nemotron-3.5-asr');
    await p;
  });

  test('progress is the bytes there, files and parts', async () => {
    const f = fakeFs();
    const s = store(f);
    const seen: number[] = [];
    s.subscribe(() => seen.push(s.state('nemotron-3.5-asr').have));
    await s.download('nemotron-3.5-asr');
    expect(seen.at(-1)).toBe(15);
    expect(seen.every((v, i) => i === 0 || v >= seen[i - 1]!)).toBe(true);
  });

  test('error codes from the native downloader', () => {
    expect(errorCode({ code: 'ERR_DOWNLOAD_NOSPACE' })).toBe('nospace');
    expect(errorCode({ code: 'ERR_DOWNLOAD_CHECKSUM' })).toBe('checksum');
    expect(errorCode(new Error('x'))).toBe('unknown');
  });
});
