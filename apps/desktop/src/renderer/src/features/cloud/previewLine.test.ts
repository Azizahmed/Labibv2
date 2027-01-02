import { afterEach, describe, expect, test, vi } from 'vitest';
import { PREVIEWS_AT_ONCE, PreviewLine, type Claim, type Near } from './previewLine';

const tick = () => new Promise<void>((r) => queueMicrotask(() => queueMicrotask(() => queueMicrotask(r))));

function setup(atOnce = 2) {
  const here = new Set<string>();
  const started: string[] = [];
  const stopped: string[] = [];
  const fast = new Set<string>();
  const ends = new Map<string, { ok: () => void; lost: () => void }>();
  let now = 1000;
  let most = 0;
  let up = true;
  const line = new PreviewLine({ needed: (k) => up && !here.has(k), stoppable: (k) => !fast.has(k), now: () => now }, atOnce);
  const claim = (key: string, near?: Near): Claim => {
    const c = line.claim(key, (signal) => new Promise<void>((resolve, reject) => {
      started.push(key);
      most = Math.max(most, ends.size + 1);
      const end = (f: () => void) => () => { ends.delete(key); f(); };
      ends.set(key, { ok: end(() => { here.add(key); resolve(); }), lost: end(() => reject(new Error('closed'))) });
      signal.addEventListener('abort', () => { stopped.push(key); ends.get(key)!.lost(); });
    }));
    if (near) c.near(near);
    return c;
  };
  return {
    line, claim, here, started, stopped, fast, most: () => most, later: (ms = 500) => { now += ms; }, setUp: (v: boolean) => { up = v; },
    finish: async (k: string) => { ends.get(k)!.ok(); await tick(); }, lose: async (k: string) => { ends.get(k)!.lost(); await tick(); },
  };
}

afterEach(() => { vi.useRealTimers(); });

describe('the line a remote computer’s pictures wait in', () => {
  test('stays far under the 24 requests a computer takes from one device', () => {
    expect(PREVIEWS_AT_ONCE).toBeLessThanOrEqual(8);
  });

  test('a thousand pictures: only those near the screen come, never more than a few at once', async () => {
    const s = setup(4);
    const claims = Array.from({ length: 1000 }, (_, i) => s.claim(`p${i}`));
    await tick();
    expect(s.started).toEqual([]);
    for (let i = 0; i < 12; i++) claims[i]!.near(2);
    await tick();
    expect(s.started).toEqual(['p0', 'p1', 'p2', 'p3']);
    for (let i = 0; i < 12; i++) await s.finish(`p${i}`);
    expect(s.started).toHaveLength(12);
    expect(s.most()).toBe(4);
  });

  test('on the screen before about to be, then the newest need, then from the top', async () => {
    const s = setup(1);
    s.claim('busy', 2);
    await tick();
    s.later();
    s.claim('ahead', 1);
    s.claim('old1', 2);
    s.claim('old2', 2);
    s.later();
    s.claim('new1', 2);
    s.claim('new2', 2);
    for (const k of ['busy', 'new1', 'new2', 'old1', 'old2']) await s.finish(k);
    expect(s.started).toEqual(['busy', 'new1', 'new2', 'old1', 'old2', 'ahead']);
  });

  test('scrolled past before its turn: never fetched', async () => {
    const s = setup(1);
    s.claim('a', 2);
    const b = s.claim('b', 2);
    const c = s.claim('c', 2);
    s.claim('d', 2);
    await tick();
    b.near(0);
    c.end();
    await s.finish('a');
    expect(s.started).toEqual(['a', 'd']);
    // and back: it is asked for again
    b.near(2);
    await s.finish('d');
    expect(s.started).toEqual(['a', 'd', 'b']);
  });

  test('one on its way that scrolled away gives its place only to one on the screen', async () => {
    const s = setup(2);
    const a = s.claim('a', 2);
    const b = s.claim('b', 2);
    await tick();
    a.near(0);
    b.near(0);
    await tick();
    expect(s.stopped).toEqual([]);
    s.claim('ahead', 1);
    await tick();
    expect(s.stopped).toEqual([]);
    s.fast.add('a'); // mostly here (or not heard from yet): left to finish
    s.claim('seen', 2);
    await tick();
    expect(s.stopped).toEqual(['b']);
    expect(s.started).toEqual(['a', 'b', 'seen']);
    // stopped, then wanted again: fetched afresh, and the old one's end frees nothing twice
    b.near(2);
    await s.finish('seen');
    expect(s.started).toEqual(['a', 'b', 'seen', 'b']);
    expect(s.most()).toBe(2);
  });

  test('one that turns out to be here already takes nobody’s place', async () => {
    const s = setup(1);
    const a = s.claim('a', 2);
    await tick();
    a.near(0);
    s.claim('b', 2);
    s.here.add('b');
    await tick();
    expect(s.stopped).toEqual([]);
    expect(s.started).toEqual(['a']);
  });

  test('one the person opened never waits', async () => {
    const s = setup(1);
    s.claim('a', 2);
    await tick();
    s.claim('open', 3);
    await tick();
    expect(s.started).toEqual(['a', 'open']);
  });

  test('two places that show one picture ask once, and it stays wanted until both are gone', async () => {
    const s = setup(1);
    const a = s.claim('a', 2);
    const again = s.claim('a', 1);
    await tick();
    expect(s.started).toEqual(['a']);
    a.end();
    expect(s.line.near('a')).toBe(1);
    again.end();
    expect(s.line.near('a')).toBe(0);
  });

  test('the connection goes: the rest wait instead of failing one after another', async () => {
    vi.useFakeTimers();
    const s = setup(1);
    for (const k of ['a', 'b', 'c']) s.claim(k, 2);
    await tick();
    await s.lose('a');
    expect(s.started).toEqual(['a']);
    s.setUp(false);
    await vi.advanceTimersByTimeAsync(1500);
    expect(s.started).toEqual(['a']);
    s.setUp(true);
    for (const k of ['a', 'b', 'c']) s.line.again(k);
    await tick();
    await s.finish('a');
    expect(s.started).toEqual(['a', 'a', 'b']);
  });
});
