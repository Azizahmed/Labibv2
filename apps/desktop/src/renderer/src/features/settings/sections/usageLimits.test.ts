/**
 * Settings › Usage's Plan limits rendered over every mock state (dev/mockLimits.ts): a card per agent with limits,
 * the right words for low and used-up windows, a quiet line for sign-ins without limits, and nothing at all on a
 * computer from before plan limits.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { SettingsSchema } from '@appubot/protocol';

// server rendering reads a zustand store's initial state, so the page reads this one instead
const state: Record<string, unknown> = {};
vi.mock('../../../lib/store', async (orig) => {
  const real = await orig<typeof import('../../../lib/store')>();
  const useStore = Object.assign(<T,>(sel: (s: typeof state) => T): T => sel({ ...real.getState(), ...state }), {
    getState: () => ({ ...real.getState(), ...state }), setState: (p: Record<string, unknown>) => Object.assign(state, p), subscribe: () => () => {},
  });
  return { ...real, useStore, getState: useStore.getState, setState: useStore.setState };
});

describe('Settings › Usage › Plan limits', async () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {}, innerHeight: 900 }; });
  const { buildSeed, readOptions } = await import('../../../dev/mockData');
  const { mockLimits } = await import('../../../dev/mockLimits');
  const { setState } = await import('../../../lib/store');
  const { UsageSection } = await import('./Usage');
  const seed = buildSeed(readOptions());
  const providers = seed.snapshot.providers;
  const render = (state: Parameters<typeof mockLimits>[0] | 'none'): string => {
    setState({ providers, threads: seed.snapshot.threads, bots: seed.snapshot.bots, limits: state === 'none' ? [] : mockLimits(state, providers), limitsSupported: state !== 'none' });
    return renderToStaticMarkup(createElement(UsageSection)).replace(/<[^>]+>/g, ' ');
  };

  it('shows a card per agent with limits, each window with what is left and when it resets', () => {
    const html = render(undefined);
    expect(html).toContain('Plan limits');
    expect(html).toContain('Read from Claude and ChatGPT with your own sign-in.');
    expect(html).toMatch(/Claude Code\s+Max/);
    expect(html).toContain('62% left');
    expect(html).toMatch(/Resets in 3h (9|10)m/);
    expect(html).toContain('Week · Fable');
    expect(html).toContain('12% left');
    expect(html).toContain('$12.40 of $50 this month');
    expect(html).toMatch(/Codex\s+ChatGPT Plus/);
    expect(html).toContain('Back in 1h 1');
  });

  it('says low and used up where it is', () => {
    expect(render('low')).toContain('Running low');
    const out = render('out');
    expect(out).toContain('Used up');
    expect(out).toContain('Back in 3h');
  });

  it('an API-key sign-in gets a quiet line, and a computer from before shows no group', () => {
    const html = render('apikey');
    expect(html).toContain('Claude Code: Your own API key: pay as you go, no plan limits');
    expect(html).not.toMatch(/Claude Code\s+Max/);
    const none = render('none');
    expect(none).not.toContain('Plan limits');
    expect(none).toContain('What the agents used');
  });

  // LABIB: which engines keep a ring in the side rail (the owner, 2026-12-28 #7)
  it('has a switch for each signed-in engine’s ring, on until turned off, one for all its accounts', () => {
    const switches = (usageRailOff?: string[]) => {
      const more = { ...providers.find((p) => p.id === 'claude-code')!, id: 'claude-code@work' };
      setState({ providers: [...providers, more], limits: [], limitsSupported: true, settings: { ...seed.snapshot.settings, usageRailOff } });
      const html = renderToStaticMarkup(createElement(UsageSection));
      return [...html.matchAll(/role="switch"[^>]*aria-checked="(\w+)"[^>]*aria-label="Show ([^"]+) usage in the side rail"/g)].map((m) => [m[2], m[1]]);
    };
    expect(switches()).toEqual([['Claude Code', 'true'], ['OpenCode', 'true']]);
    expect(switches(['opencode'])).toEqual([['Claude Code', 'true'], ['OpenCode', 'false']]);
    expect(render('none')).not.toContain('In the side rail');
  });

  it('keeps the choice with the settings: none before, and one Labib can’t read counts as none', () => {
    expect(SettingsSchema.parse({}).usageRailOff).toBeUndefined();
    expect(SettingsSchema.parse({ usageRailOff: ['codex'] }).usageRailOff).toEqual(['codex']);
    expect(SettingsSchema.parse({ usageRailOff: 'codex' }).usageRailOff).toBeUndefined();
  });

  // LABIB: in Arabic the core's lines were English: "Your own … no plan limits", "على this computer" (each line of the
  // core is held to its Arabic in @labib/ui's serverWords.test.ts)
  it('reads in Arabic, the core’s own lines too', async () => {
    const { TRANSLATIONS, addTranslations, setLocale } = await import('@appubot/chat-core');
    const { installTranslations } = await import('@labib/ui/i18n');
    installTranslations(); addTranslations(TRANSLATIONS); setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    try {
      const key = render('apikey').replace(/[\u2068\u2069]/g, '');
      expect(key).toContain('مفتاح API خاص بك: الدفع حسب الاستخدام، بلا حدود باقة');
      expect(key).not.toContain('no plan limits');
      const html = render(undefined).replace(/[\u2068\u2069]/g, '');
      expect(html).not.toContain('no plan limits');
      expect(html).toContain('على هذا الجهاز');
      expect(html).not.toContain('this computer');
    } finally {
      setLocale('en');
    }
  });
});
