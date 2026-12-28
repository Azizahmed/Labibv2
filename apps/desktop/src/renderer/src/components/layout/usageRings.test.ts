import type { LimitWindow, Provider, ProviderLimits } from '@appubot/protocol';
import { describe, expect, it } from 'vitest';
import { RING_OLD_MS, agentTexts, countdownParts, fitRings, ringAccounts, ringSlots, toneOf, usageRing as ringOf, usageRings, windowName, type RingEntry } from './usageRingModel';

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const win = (id: string, usedPercent: number, extra: Partial<LimitWindow> = {}): LimitWindow =>
  ({ id, label: id, minutes: 300, usedPercent, resetsAt: NOW + HOUR, scope: { kind: 'all' }, ...extra });
const lim = (windows: LimitWindow[], extra: Partial<ProviderLimits> = {}): ProviderLimits =>
  ({ providerId: 'claude-code', status: 'ok', windows, updatedAt: NOW, source: 'claude', ...extra });

const usageRing = (l: ProviderLimits | undefined, now: number) => ringOf(l, 'logged_in', now);

describe('usageRing', () => {
  it('draws what is left of the longer window outside and the shorter inside', () => {
    const r = usageRing(lim([win('5h', 20), win('week', 70, { minutes: 10_080, resetsAt: NOW + 5 * 24 * HOUR })]), NOW);
    expect(r.arcs.map((a) => [a.window.id, a.left, a.tone])).toEqual([['week', 30, 'ok'], ['5h', 80, 'ok']]);
    expect(r.why).toBeUndefined();
  });

  it('is green from 30% left, amber under it and red under 10%', () => {
    expect([toneOf(30), toneOf(29), toneOf(10), toneOf(9), toneOf(0)]).toEqual(['ok', 'low', 'low', 'out', 'out']);
  });

  it('has nothing left of a used-up window, or of every window past a spend limit', () => {
    expect(usageRing(lim([win('w', 100)]), NOW).arcs[0]!.left).toBe(0);
    expect(usageRing(lim([win('w', 40, { status: 'rejected' })]), NOW).arcs[0]!.left).toBe(0);
    expect(usageRing(lim([win('w', 10)], { spendLimitReached: true }), NOW).arcs[0]!.left).toBe(0);
  });

  it('reads a window whose reset has passed as full', () => {
    expect(usageRing(lim([win('w', 90, { resetsAt: NOW - 1 })]), NOW).arcs[0]!.left).toBe(100);
  });

  it("puts the pace mark at the share of the window's time still to come", () => {
    expect(usageRing(lim([win('w', 10, { resetsAt: NOW + 150 * 60_000 })]), NOW).arcs[0]!.timeLeft).toBeCloseTo(0.5);
    expect(usageRing(lim([win('w', 10, { minutes: undefined })]), NOW).arcs[0]!.timeLeft).toBeUndefined();
  });

  it("leaves a single model's own cap to the card when a window counts all the models", () => {
    const r = usageRing(lim([win('all', 10), win('opus', 95, { scope: { kind: 'family', families: ['opus'] } })]), NOW);
    expect(r.arcs.map((a) => a.window.id)).toEqual(['all']);
  });

  it('shows a model held on a limit the meters don’t show as used up, and the meters again once it’s over', () => {
    const held = win('held:opus', 100, { minutes: undefined, status: 'rejected', scope: { kind: 'models', slugs: ['opus'] } });
    expect(usageRing(lim([win('5h', 20), held]), NOW).arcs.map((a) => [a.window.id, a.left, a.tone])).toEqual([['held:opus', 0, 'out']]);
    expect(usageRing(lim([win('5h', 20), { ...held, status: undefined, usedPercent: 40 }]), NOW).arcs.map((a) => a.window.id)).toEqual(['5h']);
  });

  // LABIB: from here on, the rings that stay (the owner, 2026-12-28 #7)
  it('keeps its last numbers, and says why they are not fresh, when a read fails, they get old or the account is signed out', () => {
    expect(usageRing(lim([win('w', 40)], { status: 'error' }), NOW)).toMatchObject({ arcs: [{ left: 60 }], why: 'failed' });
    expect(usageRing(lim([win('w', 40)], { updatedAt: NOW - RING_OLD_MS - 1 }), NOW)).toMatchObject({ arcs: [{ left: 60 }], why: 'old' });
    expect(usageRing(lim([win('w', 40)], { updatedAt: NOW - RING_OLD_MS + 1 }), NOW).why).toBeUndefined();
    expect(ringOf(lim([win('w', 40)]), 'logged_out', NOW)).toMatchObject({ arcs: [{ left: 60 }], why: 'signed_out' });
  });

  it('is empty with its reason while there are no numbers', () => {
    expect(usageRing(undefined, NOW)).toEqual({ arcs: [], why: 'loading' });
    expect(usageRing(lim([], { status: 'error' }), NOW)).toEqual({ arcs: [], why: 'failed' });
    expect(usageRing(lim([], { status: 'unavailable' }), NOW)).toEqual({ arcs: [], why: 'none' });
    expect(usageRing(lim([]), NOW)).toEqual({ arcs: [], why: 'none' });
    expect(ringOf(lim([], { status: 'signed_out' }), 'logged_out', NOW)).toEqual({ arcs: [], why: 'signed_out' });
    // signed in again, not read yet
    expect(usageRing(lim([], { status: 'signed_out' }), NOW)).toEqual({ arcs: [], why: 'loading' });
  });

  it("shows OpenCode's numbers only with an OpenCode Go plan, else no limits", () => {
    const go = { providerId: 'opencode', source: 'opencode-go' as const };
    expect(usageRing(lim([win('w', 40)], go), NOW).arcs).toHaveLength(1);
    expect(usageRing(lim([], { ...go, status: 'unavailable' }), NOW)).toEqual({ arcs: [], why: 'none' });
    // a free model that ran out is not the plan's usage
    const held = win('held:big-pickle', 100, { minutes: undefined, status: 'rejected' });
    expect(usageRing(lim([held], { providerId: 'opencode', status: 'live', source: 'live' }), NOW)).toEqual({ arcs: [], why: 'none' });
    expect(usageRing(lim([held], { ...go, status: 'unavailable' }), NOW)).toEqual({ arcs: [], why: 'none' });
  });
});

const agent = (id: string, extra: Partial<Provider> = {}): Provider => ({ id, name: id, enabled: true, installed: true, authStatus: 'authenticated', auth: { state: 'logged_in', checkedAt: NOW }, ...extra } as Provider);
/** a provider the computer hasn't looked at yet since it started */
const unseen = (id: string): Provider => agent(id, { installed: false, authStatus: 'unknown', auth: undefined });

describe('usageRings', () => {
  const providers = [agent('claude-code'), agent('codex'), agent('opencode'), agent('claude-code@work'), agent('opencode@work')];
  const all = [
    lim([win('w', 50)]), lim([win('w', 90)], { providerId: 'codex', source: 'codex' }),
    lim([], { providerId: 'opencode', status: 'unavailable', source: 'opencode-go' }),
    lim([win('w', 5)], { providerId: 'claude-code@work' }), lim([win('w', 20)], { providerId: 'opencode@work', source: 'opencode-go' }),
  ];
  const keys = (limits: ProviderLimits[], list = providers, off?: string[]) => usageRings(limits, list, off, NOW).map((r) => r.key);
  const ORDER = ['claude-code', 'claude-code@work', 'codex', 'opencode', 'opencode@work'];

  it("is in one order, each agent's accounts together, whichever answered first and whatever is left", () => {
    expect(keys(all)).toEqual(ORDER);
    expect(keys(all, [agent('opencode'), agent('claude-code'), agent('claude-code@work'), agent('opencode@work'), agent('codex')])).toEqual(ORDER);
    expect(keys([...all].reverse())).toEqual(ORDER);
    expect(keys(all.map((l) => ({ ...l, windows: l.windows.map((w) => ({ ...w, usedPercent: 100 - w.usedPercent })) })))).toEqual(ORDER);
  });

  it('never loses one while numbers load, fail, go stale, or the computer has just restarted', () => {
    expect(keys([])).toEqual(ORDER);
    expect(keys(all.slice(0, 1))).toEqual(ORDER);
    expect(keys(all.map((l) => ({ ...l, status: 'error' as const })))).toEqual(ORDER);
    expect(keys(all.map((l) => ({ ...l, status: 'error' as const, windows: [], source: 'none' as const })))).toEqual(ORDER);
    expect(keys(all.map((l) => ({ ...l, updatedAt: NOW - 30 * 24 * HOUR })))).toEqual(ORDER);
    // restarted: the agents not looked for yet, the numbers those kept from before
    expect(keys(all, providers.map((p) => unseen(p.id)))).toEqual(ORDER);
    // a sign-in check that didn't answer, and an account signed out since
    expect(keys(all, providers.map((p) => ({ ...p, auth: { state: 'unknown' as const, checkedAt: NOW } })))).toEqual(ORDER);
    const out = usageRings([lim([], { providerId: 'codex', status: 'signed_out', source: 'codex' })], [agent('codex', { auth: { state: 'logged_out', checkedAt: NOW } })], [], NOW);
    expect(out.map((r) => [r.key, r.ring.why])).toEqual([['codex', 'signed_out']]);
  });

  it('leaves out an agent that is off, was never signed in, or has no usage Labib can read', () => {
    const never = agent('codex', { authStatus: 'needs_auth', auth: { state: 'logged_out', checkedAt: NOW } });
    expect(keys([], [never, agent('cursor', { enabled: false }), agent('copilot'), agent('claude-code')])).toEqual(['claude-code']);
    expect(keys([lim([], { providerId: 'codex', status: 'signed_out', source: 'none' })], [never])).toEqual([]);
    expect(keys([lim([], { providerId: 'kimi', status: 'unavailable', source: 'none' })], [unseen('kimi')])).toEqual([]);
    expect(keys([], [agent('agy', { registry: { id: 'antigravity-acp', version: '1.4.3' } })])).toEqual(['agy']);
  });

  it("follows the agent's switch, for all its accounts, and gives its place back", () => {
    expect(keys(all, providers, ['claude-code'])).toEqual(['codex', 'opencode', 'opencode@work']);
    expect(keys(all, providers, ['opencode', 'codex'])).toEqual(['claude-code', 'claude-code@work']);
    expect(keys(all, providers, [])).toEqual(ORDER);
    // Settings still lists it, to turn it on again
    expect(ringAccounts(all, providers).map((p) => p.id)).toEqual(ORDER);
  });
});

describe('fitRings', () => {
  const entry = (key: string, left: number): RingEntry => ({ key, provider: agent(key), ring: { arcs: [{ window: win('w', 100 - left), left, tone: toneOf(left) }] } });
  const rings = [entry('claude-code', 80), entry('claude-code@work', 5), entry('codex', 40), entry('grok', 60), entry('kimi', 0)];

  it('shows every ring when they fit', () => {
    expect(fitRings(rings, 5)).toEqual({ shown: rings, hidden: [] });
  });

  it('else keeps the first ones in order and the rest behind "+N", whatever is left of each', () => {
    const { shown, hidden } = fitRings(rings, 4);
    expect(shown.map((r) => r.key)).toEqual(['claude-code', 'claude-code@work', 'codex']);
    expect(hidden.map((r) => r.key)).toEqual(['grok', 'kimi']);
    for (const slots of [0, 1, 2, 3, 4]) {
      const fit = fitRings(rings, slots);
      expect([...fit.shown, ...fit.hidden]).toEqual(rings);
    }
    expect(fitRings(rings, 0).shown).toHaveLength(0);
  });

  it('counts the slots a rail has room for', () => {
    expect(ringSlots(undefined)).toBe(5);
    expect(ringSlots(10)).toBe(1);
    expect(ringSlots(36 + 12)).toBe(1);
    expect(ringSlots(5 * 42 - 6 + 12)).toBe(5);
  });
});

describe('the card', () => {
  it('names a window from its length', () => {
    expect([300, 301, 1440, 10_080, 43_200, 40_320].map((m) => windowName(m).kind)).toEqual(['5h', '5h', 'day', 'week', 'month', 'month']);
    expect(windowName(120)).toEqual({ kind: 'hours', count: 2 });
    expect(windowName(45)).toEqual({ kind: 'minutes', count: 45 });
    expect(windowName(undefined)).toEqual({ kind: 'limit' });
  });

  it('counts down to the next minute, nothing once passed', () => {
    expect(countdownParts(13 * 60_000 + 1)).toEqual({ d: 0, h: 0, m: 14 });
    expect(countdownParts(2 * HOUR + 14 * 60_000)).toEqual({ d: 0, h: 2, m: 14 });
    expect(countdownParts(4 * 24 * HOUR + 6 * HOUR)).toEqual({ d: 4, h: 6, m: 0 });
    expect(countdownParts(0)).toBeUndefined();
  });
});

describe('agentTexts', () => {
  it('lists the custom agents that answered a usage command, on and signed in, in the agents’ order', () => {
    const agent = (id: string, extra: Partial<Provider> = {}) => ({ id, name: id, usageCommand: '/usage', enabled: true, ...extra }) as Provider;
    const said = (providerId: string, text?: string): ProviderLimits => ({ providerId, status: 'ok', windows: [], ...(text !== undefined ? { text } : {}), updatedAt: NOW, source: 'none' });
    const providers = [agent('b'), agent('a'), agent('off', { enabled: false }), agent('quiet'), agent('plain', { usageCommand: undefined })];
    const limits = [said('a', 'A: 3 of 10'), said('b', ' B \n'), said('off', 'x'), said('quiet', ''), said('plain', 'y')];
    expect(agentTexts(limits, providers).map((x) => [x.provider.id, x.text])).toEqual([['b', 'B'], ['a', 'A: 3 of 10']]);
  });
});
