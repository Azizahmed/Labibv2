import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { Engine } from '../src/engine';
import { fetchAll, haveAll, shelfKey, type Shelf } from '../src/files';
import { LIVE_LANGUAGES, packBytes, packFor, VAD_FILE, type PackFile } from '../src/packs';

const shelf = (): Shelf & { m: Map<string, Uint8Array> } => {
  const m = new Map<string, Uint8Array>();
  return { m, get: async (k) => m.get(k), put: async (k, b) => { m.set(k, b); }, keys: async () => [...m.keys()], drop: async (k) => { m.delete(k); } };
};
const text = 'a model '.repeat(200);
const gz = gzipSync(text);
const file: PackFile = { name: 'x.tzf', url: 'https://example.test/x', bytes: gz.length, sha256: createHash('sha256').update(gz).digest('hex') };
const serve = (b: Uint8Array, status = 200) => vi.fn(async () => new Response(new Uint8Array(b), { status })) as unknown as typeof fetch & ReturnType<typeof vi.fn>;

describe('the model’s files', () => {
  it('are downloaded once, unpacked and kept', async () => {
    const s = shelf();
    const get = serve(gz);
    const progress: number[] = [];
    expect(await haveAll([file], s)).toBe(false);
    const [b] = await fetchAll([file], s, (p) => progress.push(p), get);
    expect(new TextDecoder().decode(b)).toBe(text);
    expect(progress.at(-1)).toBe(1);
    expect(await haveAll([file], s)).toBe(true);
    await fetchAll([file], s, undefined, get);
    expect(get).toHaveBeenCalledOnce();
  });
  it('are refused when they aren’t the ones expected', async () => {
    const s = shelf();
    const other = Buffer.from(gz); other[20]! ^= 1;
    await expect(fetchAll([file], s, undefined, serve(other))).rejects.toThrow('not the file');
    await expect(fetchAll([file], s, undefined, serve(gz.subarray(0, 30)))).rejects.toThrow('not the file');
    await expect(fetchAll([file], s, undefined, serve(Buffer.concat([gz, gz])))).rejects.toThrow('larger');
    await expect(fetchAll([file], s, undefined, serve(gz, 404))).rejects.toThrow('404');
    expect(s.m.size).toBe(0);
  });
  it('work without room to keep them', async () => {
    const s = shelf();
    s.put = async () => { throw new Error('quota'); };
    expect(await fetchAll([file], s, undefined, serve(gz))).toHaveLength(1);
  });
  it('are pinned to one commit, with a fingerprint each', () => {
    expect(LIVE_LANGUAGES).toEqual(['ar', 'en']);
    for (const f of [VAD_FILE, ...LIVE_LANGUAGES.map((l) => packFor(l)!.file)]) {
      expect(f.url).toMatch(/^https:\/\/raw\.githubusercontent\.com\/dkaraush\/tinyasr\/[0-9a-f]{40}\/models\//);
      expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(shelfKey(f)).toContain(f.sha256.slice(0, 16));
    }
    expect(packFor('fr')).toBeUndefined();
    expect(packFor('constructor')).toBeUndefined();
    expect(packBytes('ar')).toBeLessThan(40e6);
  });
});

describe('the engine’s builds', () => {
  it.each([['tinyasr-relaxed.wasm', '02f5b68c069a71596817992adfdfeb1657e979b39fdb9463c48ecbef7acf1e1d'], ['tinyasr.wasm', 'feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7']])('%s is TinyASR’s own and says why a model is no good', async (name, sha) => {
    const wasm = readFileSync(new URL(`../assets/${name}`, import.meta.url));
    expect(createHash('sha256').update(wasm).digest('hex')).toBe(sha);
    await expect(Engine.load({ wasm, model: new Uint8Array([1, 2, 3, 4]), vad: new Uint8Array([1]) })).rejects.toThrow(/tinyasr: .+/);
  });
});
