// LABIB: the agents' numbers in the window (the owner, 2026-12-28 #7): an answer for some agents never drops or moves the
// others, one ask never swallows another, and an answer from the computer left behind isn't taken for this one's
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProviderLimits } from '@appubot/protocol';

let on = 'local';
const asked: { params: { ids?: string[] }; answer: (limits: ProviderLimits[]) => void }[] = [];
vi.mock('../../lib/gateway', async (orig) => ({ ...await orig<typeof import('../../lib/gateway')>(), activeComputer: () => on }));
vi.mock('../../lib/actions', () => ({ call: (_m: string, params: { ids?: string[] }) => new Promise((r) => { asked.push({ params, answer: (limits) => r({ limits }) }); }) }));

const l = (providerId: string, used: number): ProviderLimits => ({ providerId, status: 'ok', source: 'claude', updatedAt: 1, windows: [{ id: 'w', label: 'Week', usedPercent: used, scope: { kind: 'all' } }] });
const settle = () => new Promise((r) => setTimeout(r));

describe('refreshLimits', async () => {
  const { refreshLimits, withLimits } = await import('./useLimits');
  const { getState, setState } = await import('../../lib/store');
  const used = () => getState().limits.map((x) => [x.providerId, x.windows[0]!.usedPercent]);
  beforeEach(() => { on = 'local'; asked.length = 0; setState({ limitsSupported: true, limits: [l('claude-code', 1), l('codex', 2), l('opencode', 3)] }); });

  it('lays an answer over the list, each in its place, none dropped', () => {
    expect(withLimits([l('a', 1), l('b', 2)], [l('c', 9), l('b', 5)]).map((x) => [x.providerId, x.windows[0]!.usedPercent])).toEqual([['a', 1], ['b', 5], ['c', 9]]);
    expect(withLimits([l('a', 1)], [])).toEqual([l('a', 1)]);
  });

  it('asks for the rail’s agents while a picker’s own ask runs, and not twice for the same ones', async () => {
    void refreshLimits('stale', ['codex']);
    void refreshLimits('stale', ['claude-code', 'codex']);
    void refreshLimits('stale', ['codex', 'claude-code']);
    expect(asked.map((a) => a.params.ids)).toEqual([['codex'], ['claude-code', 'codex']]);
    asked[0]!.answer([l('codex', 50)]);
    await settle();
    expect(used()).toEqual([['claude-code', 1], ['codex', 50], ['opencode', 3]]);
  });

  it('drops an answer that comes after a switch to another computer, and asks that one', async () => {
    void refreshLimits('stale', ['opencode']);
    on = 'cloud';
    setState({ limits: [l('opencode', 70)] });
    void refreshLimits('stale', ['opencode']);
    expect(asked).toHaveLength(2);
    asked[0]!.answer([l('opencode', 3)]);
    await settle();
    expect(used()).toEqual([['opencode', 70]]);
  });
});
