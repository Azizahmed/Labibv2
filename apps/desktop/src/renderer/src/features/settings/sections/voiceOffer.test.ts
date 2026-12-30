/**
 * LABIB: Settings › Voice as people get it (logged items 76 and 77): hearing with the one model nobody picks or sees
 * named, and replies spoken by Labib's server within the account's minutes. No model, voice or provider to choose.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { VOICE_MODELS, type Settings, type VoiceAllowance, type VoiceStatus } from '@appubot/protocol';
import { installTranslations } from '@labib/ui/i18n';
import { useStore } from '../../../lib/store';
import { VoiceSection } from './Voice';

// a computer that wasn't updated yet still sends its old picks
const settings = { voice: { sttModel: 'parakeet-v3', ttsModel: 'kokoro-en', voice: 'af_heart', language: 'auto', telegramVoiceReplies: false } } as unknown as Settings;
const tiny = VOICE_MODELS[0]!;
const hears = (phase: 'ready' | 'missing'): VoiceStatus => ({
  supported: true, busy: { stt: false, tts: false },
  models: [{ id: tiny.id, kind: 'stt', name: tiny.name, bytes: tiny.bytes, phase, progress: null, message: null }],
});
const minutes = (usedSeconds: number, bought = 0): VoiceAllowance => ({
  signedIn: true,
  allowance: {
    available: true, remainingSeconds: 900 - usedSeconds + bought, free: { seconds: 900, usedSeconds }, bought: { seconds: bought, usedSeconds: 0 },
    extraHour: { amount: 1000, currency: 'SAR', display: 'SAR 10', interval: 'once', taxInclusive: true },
  },
});

function draw(voice: VoiceStatus | null, voiceAllowance: VoiceAllowance | null = minutes(380)): string {
  // a server render reads the store's initial state
  Object.assign(useStore.getInitialState(), { settings, voice, voiceAllowance });
  return renderToStaticMarkup(createElement(VoiceSection)).replace(/[\u2068\u2069]/g, '');
}

beforeAll(() => {
  installTranslations();
  addTranslations(TRANSLATIONS);
});

describe('Settings › Voice', () => {
  it('shows hearing without naming or offering a model, voice or provider', () => {
    setLocale('en');
    const out = draw(hears('ready'));
    expect(out).toContain('Dictation');
    expect(out).toContain('Ready');
    expect(out).toContain('The language you speak');
    for (const gone of ['TinyASR', 'Cohere', 'Parakeet', 'Whisper', 'Kokoro', 'Supertonic', 'Nabra', 'Cloud voices', 'Add a provider', 'Speech model', 'Voice model', 'Storage']) expect(out).not.toContain(gone);
  });

  it('offers the one download when hearing isn’t here yet', () => {
    setLocale('en');
    const out = draw(hears('missing'));
    // LABIB (item 83): the download is for dictation, and a live call doesn't need it
    expect(out).toContain('A one-time download (71 MB). It also starts by itself with the first voice note.');
    expect(out).toContain('Live calls don’t need this download.');
    expect(out).toContain('Download');
  });

  it('shows the minutes left, how the free ones were used, and an hour to add', () => {
    setLocale('en');
    const out = draw(hears('ready'));
    expect(out).toContain('Minutes left: 8');
    expect(out).toContain('Free minutes used: 6 of 15');
    expect(out).toContain('Add an hour · SAR 10');
    expect(out).not.toContain('Bought minutes');
  });

  it('says the minutes are used up, and counts a bought hour', () => {
    setLocale('en');
    expect(draw(hears('ready'), minutes(900))).toContain('Your voice minutes are used up. Add an hour to go on with live calls.');
    const out = draw(hears('ready'), minutes(900, 3600));
    expect(out).toContain('Minutes left: 60');
    expect(out).toContain('Bought minutes used: 0 of 60');
  });

  it('asks a signed-out person to sign in', () => {
    setLocale('en');
    const out = draw(hears('ready'), { signedIn: false, why: 'signed_out' });
    expect(out).toContain('Sign in to Labib to make live calls.');
    expect(out).toContain('Sign in');
    expect(out).not.toContain('Add an hour');
  });

  it('says why a computer can’t hear, and still shows the spoken replies', () => {
    setLocale('en');
    const out = draw({ supported: false, speaks: false, reason: 'Speech needs a newer processor.', models: [] } as unknown as VoiceStatus);
    expect(out).toContain('Speech needs a newer processor.');
    expect(out).toContain('Live calls');
    expect(out).not.toContain('The language you speak');
  });

  it('reads in Arabic too', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50)); // Labib's Arabic joins the table as the locale changes
    const out = draw(hears('ready'));
    expect(out).toContain('الإملاء الصوتي');
    expect(out).toContain('المكالمات المباشرة');
    expect(out).toContain('التحدث مع الوكيل مباشرة عبر صوت لبيب السحابي');
    expect(out).toContain('الدقائق المتبقية: 8');
    expect(out).toContain('إضافة ساعة · 10 ر.س');
    expect(out).not.toContain('Cohere');
    setLocale('en');
  });
});
