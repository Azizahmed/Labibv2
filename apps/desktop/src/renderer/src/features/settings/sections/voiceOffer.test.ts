/**
 * LABIB: Settings › Voice on a computer that can't run speech itself still shows Cloud voices, because a provider is
 * then its only way to hear and speak. A computer that runs speech shows them too, below its own models.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import type { Settings, VoiceStatus } from '@appubot/protocol';
import { installTranslations } from '@labib/ui/i18n';
import { useStore } from '../../../lib/store';
import { VoiceSection } from './Voice';

const settings = { voice: { sttModel: 'parakeet-v3', ttsModel: 'kokoro-en', voice: 'af_heart', telegramVoiceReplies: false } } as unknown as Settings;

function draw(voice: VoiceStatus | null): string {
  // a server render reads the store's initial state
  Object.assign(useStore.getInitialState(), { settings, voice });
  return renderToStaticMarkup(createElement(VoiceSection));
}

beforeAll(() => {
  installTranslations();
  addTranslations(TRANSLATIONS);
});

describe('Settings › Voice without local speech', () => {
  it('shows why local speech is off, and Cloud voices below it', () => {
    setLocale('en');
    const out = draw({ supported: false, speaks: false, reason: 'Speech needs a newer processor.', models: [] } as unknown as VoiceStatus);
    expect(out).toContain('Speech needs a newer processor.');
    expect(out).toContain('Cloud voices');
    expect(out).toContain('Add a provider');
  });

  it('reads in Arabic too', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50)); // Labib's Arabic joins the table as the locale changes
    const out = draw({ supported: false, speaks: false, reason: 'x', models: [] } as unknown as VoiceStatus);
    expect(out).toContain('الأصوات السحابية');
    setLocale('en');
  });

  it('shows no Cloud voices when the computer has no voice service at all (an older Labib)', () => {
    setLocale('en');
    const out = draw(null);
    expect(out).toContain('Voice needs a newer version of Labib.');
    expect(out).not.toContain('Cloud voices');
  });
});
