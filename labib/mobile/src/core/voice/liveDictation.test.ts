import { describe, expect, test } from 'vitest';
import { LiveDictation, wordsOf, type LiveEngine } from './liveDictation';

const second = (n = 1, value = 1) => new Int16Array(16_000 * n).fill(value);
const words = (...w: string[]) => w.map((text, i) => ({ text, start: i, end: i + 1 }));
const commit = (...w: string[]) => JSON.stringify([{ type: 'commit', words: words(...w) }]);

/** an engine that writes one word a push, in its language, and remembers what it was asked */
function engine(o: { told?: (string | null)[]; reread?: (id: number) => Promise<string[]>; fail?: 'open' | 'push' } = {}) {
  const did: string[] = [];
  const told = [...(o.told ?? [])];
  const lang = new Map<number, string>();
  const heard = new Map<number, number>();
  const e: LiveEngine = {
    open: async (id, l) => { if (o.fail === 'open') throw new Error('open'); lang.set(id, l); heard.set(id, 0); did.push(`open ${l}`); },
    push: async (id, pcm) => { if (o.fail === 'push' && heard.get(id)! > 0) throw new Error('push'); heard.set(id, heard.get(id)! + pcm.length); did.push(`push ${pcm.length / 16_000}`); return commit(`${lang.get(id)}${pcm.length / 16_000}`); },
    finish: async (id) => { did.push('finish'); return commit(`${lang.get(id)}.`); },
    reread: async (id) => (o.reread ? o.reread(id) : [JSON.stringify(words(...Array.from({ length: 12 }, (_, i) => `${lang.get(id)}-${i}`)))]),
    close: (id) => { did.push(`close ${lang.get(id) ?? '?'}`); },
    tell: async (pcm) => { did.push(`tell ${pcm.length / 16_000}`); return told.length ? told.shift()! : null; },
  };
  return { e, did, heard };
}

describe('live dictation on the phone', () => {
  test('the words show while they are said, and the second reading is the one kept', async () => {
    const { e } = engine();
    const seen: string[] = [];
    const d = new LiveDictation(e, ['en'], (t) => seen.push(t));
    d.push(second()); d.push(second());
    const text = await d.finish();
    expect(seen).toEqual(['en1', 'en1 en1', 'en1 en1 en.']);
    expect(text.split(' ')).toHaveLength(12);
  });

  test('a picked language is never asked about', async () => {
    const { e, did } = engine();
    const d = new LiveDictation(e, ['ar'], () => undefined);
    for (let i = 0; i < 9; i++) d.push(second());
    await d.finish();
    expect(did.filter((x) => x.startsWith('tell'))).toEqual([]);
  });

  test('the other language: it begins again in that one, with every second said so far, once', async () => {
    const { e, did, heard } = engine({ told: ['en', 'en'] });
    const seen: string[] = [];
    const d = new LiveDictation(e, ['ar', 'en'], (t) => seen.push(t));
    for (let i = 0; i < 10; i++) d.push(second());
    await d.finish();
    expect(did.filter((x) => /open|close|tell/.test(x))).toEqual(['open ar', 'tell 3', 'close ar', 'open en', 'tell 8', 'close en']);
    expect([...heard.values()].at(-1)).toBe(10 * 16_000);
    expect(seen.at(-1)).toMatch(/^en3 en1/);
  });

  test('told once more with more to go by: the first answer can be put right', async () => {
    const { e, did } = engine({ told: ['en', 'ar'] });
    const d = new LiveDictation(e, ['ar', 'en'], () => undefined);
    for (let i = 0; i < 9; i++) d.push(second());
    await d.finish();
    expect(did.filter((x) => x.startsWith('open'))).toEqual(['open ar', 'open en', 'open ar']);
  });

  test('a short one is told at its end; silence tells nothing, so it is asked again later', async () => {
    const short = engine({ told: ['en'] });
    const d = new LiveDictation(short.e, ['ar', 'en'], () => undefined);
    d.push(second());
    expect(await d.finish()).toContain('en-0');
    expect(short.did).toEqual(['open ar', 'push 1', 'tell 1', 'close ar', 'open en', 'push 1', 'finish', 'close en']);

    const quiet = engine({ told: [null, null, 'en', 'en'] });
    const q = new LiveDictation(quiet.e, ['ar', 'en'], () => undefined);
    for (let i = 0; i < 20; i++) q.push(second());
    await q.finish();
    // from the latest ten seconds at most
    expect(quiet.did.filter((x) => x.startsWith('tell'))).toEqual(['tell 3', 'tell 8', 'tell 10', 'tell 10']);
    expect(quiet.did.filter((x) => x.startsWith('open'))).toEqual(['open ar', 'open en']);
  });

  test('a second reading that is late, broken or loses words: the words seen are kept', async () => {
    for (const reread of [() => new Promise<string[]>(() => undefined), async () => { throw new Error('x'); }, async () => [JSON.stringify(words('one'))]]) {
      const { e, did } = engine({ reread });
      const d = new LiveDictation(e, ['en'], () => undefined, 20);
      d.push(second()); d.push(second());
      expect(await d.finish()).toBe('en1 en1 en.');
      expect(did.at(-1)).toBe('close en');
    }
  });

  test('an engine that fails says so, unless words were already heard', async () => {
    const none = new LiveDictation(engine({ fail: 'open' }).e, ['en'], () => undefined);
    none.push(second());
    await expect(none.finish()).rejects.toThrow('open');
    const some = new LiveDictation(engine({ fail: 'push' }).e, ['en'], () => undefined);
    some.push(second()); some.push(second());
    expect(await some.finish()).toBe('en1');
  });

  test('cancelled: it is closed, and what still waited is left out', async () => {
    const { e, did } = engine();
    const d = new LiveDictation(e, ['en'], () => undefined);
    d.push(second());
    d.cancel(); d.cancel();
    d.push(second());
    await new Promise((r) => setTimeout(r, 5));
    expect(did.filter((x) => x.startsWith('push'))).toEqual([]);
    expect(did.filter((x) => x.startsWith('close'))).toHaveLength(1);
  });
});

test('pieces of the engine as text', () => {
  expect(wordsOf([JSON.stringify(words('one', 'two')), JSON.stringify([{ text: ',', start: 0, end: 1, join: true }, ...words('three')])])).toBe('one two, three');
  expect(wordsOf([])).toBe('');
});
