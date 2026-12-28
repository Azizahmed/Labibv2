/**
 * LABIB: the rail's usage rings as drawn (the owner, 2026-12-28 #7): the same buttons in the same places while the numbers
 * load, fail, get old or come back, each saying why it is dimmed or empty, in both languages.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Provider, ProviderLimits } from '@appubot/protocol';

const state: Record<string, unknown> = {};
vi.mock('../../lib/store', async (orig) => {
  const real = await orig<typeof import('../../lib/store')>();
  const useStore = Object.assign(<T,>(sel: (s: typeof state) => T): T => sel({ ...real.getState(), ...state }), {
    getState: () => ({ ...real.getState(), ...state }), setState: (p: Record<string, unknown>) => Object.assign(state, p), subscribe: () => () => {},
  });
  return { ...real, useStore, getState: useStore.getState, setState: useStore.setState };
});

const NOW = Date.now();
const provider = (id: string, name: string): Provider => ({ id, name, enabled: true, installed: true, builtin: true, authStatus: 'authenticated', auth: { state: 'logged_in', checkedAt: NOW } } as Provider);
const providers = [provider('claude-code', 'Claude Code'), provider('codex', 'Codex'), provider('opencode', 'OpenCode')];
const limits = (providerId: string, source: ProviderLimits['source'], used: number, extra: Partial<ProviderLimits> = {}): ProviderLimits =>
  ({ providerId, status: 'ok', source, updatedAt: NOW, windows: [{ id: 'w', label: 'Week', minutes: 10_080, usedPercent: used, resetsAt: NOW + 3_600_000, scope: { kind: 'all' } }], ...extra });

describe('the rail’s usage rings', async () => {
  const { setLocale, addTranslations, TRANSLATIONS } = await import('@appubot/chat-core');
  const { installTranslations } = await import('@labib/ui/i18n');
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} }; installTranslations(); addTranslations(TRANSLATIONS); setLocale('en'); });
  afterAll(() => setLocale('en'));
  const { UsageRings } = await import('./UsageRings');
  const { setState } = await import('../../lib/store');
  /** each ring: its agent, how it is drawn, and what it says */
  const rings = (list: ProviderLimits[], more: Record<string, unknown> = {}) => {
    setState({ conn: 'connected', providers, limits: list, limitsSupported: true, settings: null, ...more } as never);
    return [...renderToStaticMarkup(createElement(UsageRings)).matchAll(/<button[^>]*aria-label="([^"]*)"[^>]*data-provider="([^"]*)" data-ring="([^"]*)"/g)]
      .map((m) => [m[2], m[3], m[1]!.replace(/[\u2068\u2069]/g, '')]);
  };
  const go = limits('opencode', 'opencode-go', 0, { status: 'unavailable', windows: [], message: 'No OpenCode Go subscription' });

  it('are all there from the first moment, and stay', () => {
    expect(rings([])).toEqual([
      ['claude-code', 'loading', 'Claude Code: Not read yet. Click to open Usage.'],
      ['codex', 'loading', 'Codex: Not read yet. Click to open Usage.'],
      ['opencode', 'loading', 'OpenCode: Not read yet. Click to open Usage.'],
    ]);
    const three = 3 * 3_600_000;
    const list = [go, limits('codex', 'codex', 60, { updatedAt: NOW - three }), limits('claude-code', 'claude', 25, { status: 'error', message: 'no network', updatedAt: NOW - three })];
    expect(rings(list)).toEqual([
      ['claude-code', 'failed', expect.stringMatching(/^Claude Code: Weekly 75% left\. .*no network.* · Updated 3 ?h ago\. /)],
      ['codex', 'old', expect.stringMatching(/^Codex: Weekly 40% left\. Updated 3 ?h ago\. /)],
      ['opencode', 'none', 'OpenCode: No OpenCode Go subscription. Click to open Usage.'],
    ]);
    expect(rings([limits('claude-code', 'claude', 25), limits('opencode', 'opencode-go', 10)]).map((r) => r.slice(0, 2))).toEqual([['claude-code', 'ok'], ['codex', 'loading'], ['opencode', 'ok']]);
  });

  it('follow the switches in Settings › Usage, and a computer from before plan limits has none', () => {
    expect(rings([], { settings: { usageRailOff: ['codex'] } }).map((r) => r[0])).toEqual(['claude-code', 'opencode']);
    expect(rings([], { settings: { usageRailOff: ['claude-code', 'codex', 'opencode'] } })).toEqual([]);
    expect(rings([], { limitsSupported: false })).toEqual([]);
  });

  it('say why in Arabic', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    const said = rings([go, limits('claude-code', 'claude', 25, { status: 'error', message: 'Claude answered without usage numbers', updatedAt: NOW - 7_200_000 })]).map((r) => r[2]);
    expect(said[0]).toContain('تعذّرت قراءته: ردّ Claude دون أرقام الاستخدام · حُدّث قبل 2 س');
    expect(said[1]).toContain('لم تُقرأ الأرقام بعد');
    expect(said[2]).toContain('لا اشتراك في OpenCode Go');
  });
});
