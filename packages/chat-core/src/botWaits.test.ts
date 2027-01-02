/**
 * LABIB: which agents' rows say a message waits for a free place. Every row asks on every change of the app's store, so
 * the answer is worked out once per list of chats, and it is always the one a plain search of that list gives.
 */
import { describe, expect, it } from 'vitest';
import type { Thread } from '@appubot/protocol';
import { botWaits } from './roster';

type T = Pick<Thread, 'botId' | 'source' | 'place'>;
const place = { state: 'waiting' } as unknown as Thread['place'];
const plain = (threads: readonly T[], botId: string) => threads.some((t) => t.botId === botId && t.source !== 'group' && !!t.place);

describe('botWaits', () => {
  it('reads a list once, however many rows ask and however often', () => {
    let reads = 0;
    const threads = Array.from({ length: 300 }, (_, i): T => ({ source: 'desktop', place: undefined, get botId() { reads++; return `b${i % 60}`; } }));
    threads.push({ source: 'desktop', place, get botId() { reads++; return 'b7'; } });
    for (let piece = 0; piece < 20; piece++) for (let b = 0; b < 60; b++) expect(botWaits(threads, `b${b}`)).toBe(b === 7);
    expect(reads).toBeLessThanOrEqual(threads.length);
  });

  it('says what a plain search says after every change of the list', () => {
    let seed = 7;
    const pick = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const make = (): T => ({ botId: `b${pick(8)}`, source: pick(4) ? 'desktop' : 'group', place: pick(3) ? undefined : place });
    let list: T[] = [];
    for (let step = 0; step < 500; step++) {
      const at = pick(Math.max(1, list.length));
      const kind = pick(3);
      list = kind === 0 ? [...list, make()] : kind === 1 ? list.filter((_, i) => i !== at) : list.map((t, i) => (i === at ? { ...t, place: t.place ? undefined : place } : t));
      for (let b = 0; b < 8; b++) expect(botWaits(list, `b${b}`)).toBe(plain(list, `b${b}`));
    }
  });

  it('answers no for no agent', () => expect(botWaits([{ botId: 'b1', source: 'desktop', place }], undefined)).toBe(false));
});
