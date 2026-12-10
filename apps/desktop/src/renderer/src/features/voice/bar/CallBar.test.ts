/**
 * LABIB (item 87): CallBar's Settings panel does not render a voice picker under Labib's `VOICE_OFFER`
 * (`providers: false`, `tts: []`), while keeping language and reasoning effort controls available.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { SettingsSchema, VOICE_OFFER, type Bot, type Settings, type Thread } from '@appubot/protocol';

vi.mock('../../../lib/store', async (orig) => {
  const real = await orig<typeof import('../../../lib/store')>();
  return { ...real, useStore: Object.assign(<T,>(sel: (s: ReturnType<typeof real.getState>) => T): T => sel(real.getState()), real.useStore) };
});

describe('CallBar settings voice picker (item 87)', async () => {
  beforeAll(() => {
    (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} };
    (globalThis as { navigator?: unknown }).navigator ??= { language: 'en-US' };
    addTranslations(TRANSLATIONS);
  });
  (await import('@labib/ui/i18n')).installTranslations();
  const { setState } = await import('../../../lib/store');
  const { CallSettings } = await import('./CallBar');

  const bot = {
    id: 'bot_1',
    name: 'Ledger',
    effort: 'medium',
  } as unknown as Bot;

  const thread = {
    id: 't_1',
    botId: 'bot_1',
    effortId: 'medium',
    efforts: [
      { id: 'low', name: 'Low' },
      { id: 'medium', name: 'Medium' },
      { id: 'high', name: 'High' },
    ],
  } as unknown as Thread;

  const settingsWithVoice: Settings = {
    ...SettingsSchema.parse({}),
    voice: {
      ...SettingsSchema.parse({}).voice,
      ttsModel: 'supertonic-3',
      voice: 'F1',
      language: 'auto',
    },
  };

  beforeEach(() => {
    setState({ settings: settingsWithVoice });
  });

  it('hides the Voice dropdown under Labib’s VOICE_OFFER while keeping effort and language', () => {
    expect(VOICE_OFFER.providers).toBe(false);
    expect(VOICE_OFFER.tts).toEqual([]);
    setLocale('en');
    const out = renderToStaticMarkup(createElement(CallSettings, { bot, thread }));
    expect(out).not.toContain('aria-label="Voice"');
    expect(out).not.toContain('Female 1');
    expect(out).toContain('aria-label="Language"');
    expect(out).toContain('Reasoning effort');
  });

  it('hides the Voice dropdown in Arabic as well', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    const out = renderToStaticMarkup(createElement(CallSettings, { bot, thread }));
    expect(out).not.toContain('aria-label="الصوت"');
    expect(out).not.toContain('صوت نسائي');
    setLocale('en');
  });
});
