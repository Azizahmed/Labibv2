import { describe, expect, it } from 'vitest';
import { SharedTabs } from './tabs';
import type { TabRequest } from './wire';

const A = { botId: 'b1', threadId: 't1' };
const tab = (tabId: number, o = {}) => ({ tabId, ...A, url: 'https://a.example', title: '', tools: [], ...o });
function make(o: { timeoutMs?: number; graceMs?: number } = {}) {
  const sent: TabRequest[] = [], cancelled: string[] = [];
  let n = 0;
  return { sent, cancelled, tabs: new SharedTabs({ request: (r) => sent.push(r), cancel: (c) => cancelled.push(c.id), newId: () => `r${++n}`, ...o }) };
}
const read = { op: 'read', maxChars: 1, maxItems: 1 } as never;

describe('tabs shared from a browser', () => {
  it('a browser that started again (`fresh`) fails what it was in the middle of, and keeps its tabs', async () => {
    const { tabs, sent, cancelled } = make();
    const [t] = tabs.sync('d1', [tab(1)]);
    const [other] = tabs.sync('d2', [tab(1)]);
    const mine = tabs.ask(t!.ref, read), theirs = tabs.ask(other!.ref, read);
    // the same list again, from a browser that only reconnected, ends nothing
    tabs.sync('d1', [tab(1)]);
    expect(tabs.isWaiting('r1')).toBe(true);
    expect(tabs.sync('d1', [tab(1)], { fresh: true })[0]!.ref).toBe(t!.ref);
    await expect(mine).rejects.toThrow(/started again/);
    expect(cancelled).toEqual(['r1']);
    expect(tabs.isWaiting('r2')).toBe(true);
    tabs.result('d2', { id: sent[1]!.id, ok: true, value: 1 });
    expect(await theirs).toBe(1);
  });
  it('one browser can’t answer for another, and an answer counts once', async () => {
    const { tabs } = make();
    const [t] = tabs.sync('d1', [tab(1)]);
    const asked = tabs.ask(t!.ref, read);
    expect(tabs.result('d2', { id: 'r1', ok: true, value: 'forged' })).toBe(false);
    expect(tabs.result('d1', { id: 'r1', ok: true, value: 'real' })).toBe(true);
    expect(tabs.result('d1', { id: 'r1', ok: true, value: 'again' })).toBe(false);
    expect(await asked).toBe('real');
  });
  it('a browser away too long loses its tabs; one that comes back in time keeps them', async () => {
    const { tabs } = make({ graceMs: 20 });
    const [t] = tabs.sync('d1', [tab(1)]);
    tabs.away('d1'); tabs.back('d1');
    await new Promise((r) => setTimeout(r, 40));
    expect(tabs.info(t!.ref)).toBeTruthy();
    const asked = tabs.ask(t!.ref, read);
    tabs.away('d1');
    await expect(asked).rejects.toThrow(/not connected/);
    expect(tabs.list(A)).toEqual([]);
  });
});
