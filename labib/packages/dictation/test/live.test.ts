import { afterEach, describe, expect, it, vi } from 'vitest';
import { Ear, type EarDeps, type FromEar, type ToEar } from '../src/ear';
import type { Engine } from '../src/engine';
import { DictationRoom, SECOND_WAIT_MS, type WorkerLike } from '../src/live';
import type { EngineEvent, EngineWord } from '../src/words';

const words = (s: string): EngineWord[] => (s ? s.split(' ').map((text) => ({ text, start: 0, end: 0 })) : []);

/** workers in this process, on an engine that "hears" what the test says: a sample's value is the word's number */
function setup(o: { vocabulary: string[]; second?: (live: string[]) => string[]; open?: EarDeps['open'] }) {
  const made: { role?: string; ended: boolean; sent: ToEar[] }[] = [];
  const freed = { live: 0, second: 0 };
  const engine = {
    live() {
      const heard: string[] = [];
      return {
        push(pcm: Int16Array): EngineEvent[] { if (pcm[0]) heard.push(o.vocabulary[pcm[0] - 1]!); return [{ type: 'partial', open: [], tail: words(heard.join(' ')) }]; },
        finish: (): EngineEvent[] => [{ type: 'commit', words: words([...heard, 'end'].join(' ')) }],
        free: () => { freed.live++; },
      };
    },
    second() {
      const heard: string[] = [];
      return {
        push(pcm: Int16Array): EngineWord[] { for (const v of pcm) if (v) heard.push(o.vocabulary[v - 1]!); return []; },
        finish: () => words((o.second ?? ((h) => h))(heard).join(' ')),
        free: () => { freed.second++; },
      };
    },
  } as unknown as Engine;
  const make = (): WorkerLike => {
    const me: (typeof made)[number] = { ended: false, sent: [] };
    made.push(me);
    const w: WorkerLike = {
      onmessage: null, onerror: null,
      postMessage(m) { me.sent.push(m); if (m.type === 'load') me.role = m.role; void ear.handle(m); },
      terminate() { me.ended = true; },
    };
    const ear = new Ear({ open: o.open ?? (async (_l, _k, p) => { p(0.5); return { engine, code: 'ar' }; }), post: (m: FromEar) => { if (!me.ended) w.onmessage?.({ data: m } as MessageEvent<FromEar>); } });
    return w;
  };
  return { room: new DictationRoom(make, 1000), made, freed };
}
const pcm = (n: number) => Int16Array.from([n, 0]);
afterEach(() => vi.useRealTimers());

describe('a live dictation', () => {
  it('says the words as they come, and keeps the second reading', async () => {
    const { room, freed } = setup({ vocabulary: ['رتب', 'لي', 'اجتماعا'], second: (h) => ['لو سمحت', ...h] });
    const seen: string[] = [];
    const d = room.start({ language: 'ar', onText: (t) => seen.push(t) });
    d.push(pcm(1)); d.push(pcm(2)); d.push(pcm(3));
    expect(await d.finish()).toBe('لو سمحت رتب لي اجتماعا');
    expect(seen).toEqual(['رتب', 'رتب لي', 'رتب لي اجتماعا']);
    await vi.waitFor(() => expect(freed).toEqual({ live: 1, second: 1 }));
    room.close();
  });

  it('keeps the live words when the second reading lost some', async () => {
    const { room } = setup({ vocabulary: ['a', 'b', 'c', 'd'], second: (h) => h.slice(0, 1) });
    const d = room.start({ language: 'ar', onText: () => undefined });
    for (const n of [1, 2, 3, 4]) d.push(pcm(n));
    expect(await d.finish()).toBe('a b c d end');
    room.close();
  });

  it('keeps the live words when the second reading takes too long', async () => {
    vi.useFakeTimers();
    const { room } = setup({ vocabulary: ['a', 'b'], open: async (_l, kept) => (kept ? new Promise<never>(() => undefined) : { engine: fake(['a', 'b']), code: 'ar' }) });
    const d = room.start({ language: 'ar', onText: () => undefined });
    d.push(pcm(1)); d.push(pcm(2));
    const text = d.finish();
    await vi.advanceTimersByTimeAsync(SECOND_WAIT_MS + 10);
    expect(await text).toBe('a b');
    room.close();
  });

  it('takes what is said while the model downloads', async () => {
    let arrive!: () => void;
    const here = new Promise<void>((r) => { arrive = r; });
    const { room } = setup({
      vocabulary: ['a', 'b'],
      open: async (_l, kept, p) => { if (!kept) { p(0.25); await here; } return { engine: fake(['a', 'b']), code: 'ar' }; },
    });
    const progress: (number | null)[] = [];
    const seen: string[] = [];
    const d = room.start({ language: 'ar', onText: (t) => seen.push(t), onProgress: (p) => progress.push(p) });
    d.push(pcm(1)); d.push(pcm(2));
    await vi.waitFor(() => expect(progress).toEqual([0.25]));
    expect(seen).toEqual([]);
    arrive();
    expect(await d.finish()).toBe('a b');
    expect(progress).toEqual([0.25, null]);
    room.close();
  });

  it('fails when the model can’t be had, and tries again the next time', async () => {
    let tries = 0;
    const { room, made } = setup({ vocabulary: ['a'], open: async () => { tries++; throw new Error('offline'); } });
    const failed = vi.fn();
    const d = room.start({ language: 'ar', onText: () => undefined, onFailed: failed });
    d.push(pcm(1));
    await expect(d.finish()).rejects.toThrow('offline');
    expect(failed).toHaveBeenCalledOnce();
    await expect(room.start({ language: 'ar', onText: () => undefined }).finish()).rejects.toThrow('offline');
    expect(tries).toBe(2);
    expect(made.every((m) => m.ended)).toBe(true);
    room.close();
  });

  it('says nothing more once thrown away, and a new one starts clean', async () => {
    const { room } = setup({ vocabulary: ['a', 'b'] });
    const seen: string[] = [];
    const first = room.start({ language: 'ar', onText: (t) => seen.push(`1:${t}`) });
    first.push(pcm(1));
    first.cancel();
    first.push(pcm(2));
    const next = room.start({ language: 'ar', onText: (t) => seen.push(`2:${t}`) });
    next.push(pcm(2));
    expect(await next.finish()).toBe('b');
    expect(seen).toEqual(['2:b']);
    room.close();
  });

  it('says so when a dictation that was thrown away is asked for its text', async () => {
    const { room } = setup({ vocabulary: ['a'] });
    const d = room.start({ language: 'ar', onText: () => undefined });
    d.cancel();
    await expect(d.finish()).rejects.toThrow('thrown away');
    room.close();
  });

  it('keeps its workers for the next one, then lets them go', async () => {
    vi.useFakeTimers();
    const { room, made } = setup({ vocabulary: ['a'] });
    for (let i = 0; i < 2; i++) { const d = room.start({ language: 'ar', onText: () => undefined }); d.push(pcm(1)); await d.finish(); }
    expect(made).toHaveLength(2);
    expect(made.map((m) => m.role)).toEqual(['live', 'second']);
    await vi.advanceTimersByTimeAsync(1100);
    expect(made.every((m) => m.ended)).toBe(true);
  });

  it('opens another pair for another language', async () => {
    const { room, made } = setup({ vocabulary: ['a'] });
    await room.prepare('ar', () => undefined);
    await room.prepare('en', () => undefined);
    expect(made).toHaveLength(4);
    expect(made.slice(0, 2).every((m) => m.ended)).toBe(true);
    room.close();
  });
});

function fake(vocabulary: string[]): Engine {
  const reading = () => { const h: string[] = []; return h; };
  return {
    live: () => { const h = reading(); return { push: (p: Int16Array) => { if (p[0]) h.push(vocabulary[p[0] - 1]!); return [{ type: 'partial', open: [], tail: words(h.join(' ')) }]; }, finish: (): EngineEvent[] => [], free: () => undefined }; },
    second: () => { const h = reading(); return { push: (p: Int16Array) => { for (const v of p) if (v) h.push(vocabulary[v - 1]!); return []; }, finish: () => words(h.join(' ')), free: () => undefined }; },
  } as unknown as Engine;
}
