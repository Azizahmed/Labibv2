/**
 * LABIB (item 87): the bot's Advanced › Details panel hides the Voice picker under Labib's `VOICE_OFFER`
 * (`providers: false`, `tts: []`), even when saved settings still name a local TTS model or cloud voice providers.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { SettingsSchema, VOICE_OFFER, type Bot, type Settings } from '@appubot/protocol';

// the server render reads the store's first state: here it reads the state the test sets
vi.mock('../../lib/store', async (orig) => {
  const real = await orig<typeof import('../../lib/store')>();
  return { ...real, useStore: Object.assign(<T,>(sel: (s: ReturnType<typeof real.getState>) => T): T => sel(real.getState()), real.useStore) };
});

// ModelPicker uses useSyncExternalStore without a getServerSnapshot; stub it for SSR
vi.mock('../providers/ModelPicker', async (orig) => {
  const real = await orig<typeof import('../providers/ModelPicker')>();
  return { ...real, ModelPicker: () => createElement('span', { 'data-testid': 'model-picker' }, 'ModelPicker') };
});

describe('BotPanel voice picker (item 87)', async () => {
  beforeAll(() => {
    (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} };
    addTranslations(TRANSLATIONS);
  });
  (await import('@labib/ui/i18n')).installTranslations();
  const { setState } = await import('../../lib/store');
  const { BotPanel } = await import('./BotPanel');

  const bot = {
    id: 'bot_1',
    slug: 'ledger',
    name: 'Ledger',
    emoji: '🤖',
    color: '#0E7C66',
    shape: 'hex',
    job: 'Keeps the books',
    instructions: '',
    providerId: 'claude-code',
    modelId: 'claude-sonnet-4-6',
    modeId: 'auto',
    effort: 'medium',
    fast: false,
    computerUse: false,
    autoApprove: 'safe',
    appsOff: [],
    chief: false,
    workspace: '/w/ledger',
    createdAt: 1,
    updatedAt: 1,
  } as unknown as Bot;

  const settingsWithVoice: Settings = {
    ...SettingsSchema.parse({}),
    voice: {
      ...SettingsSchema.parse({}).voice,
      ttsModel: 'supertonic-3',
      voice: 'F1',
      cloud: {
        providers: [{ id: 'google-1', kind: 'google', name: 'Google Live', voice: 'Kore', hasKey: true }],
        tts: 'google-1',
        noticeSeen: true,
      },
    },
  };

  beforeEach(() => {
    setState({
      bots: [bot],
      selectedBotId: bot.id,
      threads: [],
      selectedThreadId: null,
      providers: [],
      settings: settingsWithVoice,
    });
  });

  it('does not render the Voice picker row under Labib’s VOICE_OFFER in English', () => {
    expect(VOICE_OFFER.providers).toBe(false);
    expect(VOICE_OFFER.tts).toEqual([]);
    setLocale('en');
    const out = renderToStaticMarkup(createElement(BotPanel));
    expect(out).toContain('Model');
    expect(out).toContain('Permissions');
    expect(out).toContain('Chief');
    expect(out).toContain('Instructions');
    expect(out).not.toContain('As in Settings');
    expect(out).not.toContain('aria-label="Voice"');
    expect(out).not.toContain('>Voice<');
  });

  it('does not render the Voice picker row in Arabic either', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    const out = renderToStaticMarkup(createElement(BotPanel));
    expect(out).not.toContain('كما في الإعدادات');
    expect(out).not.toContain('aria-label="الصوت"');
    expect(out).not.toContain('>الصوت<');
    setLocale('en');
  });
});
