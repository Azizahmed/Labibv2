import { describe, expect, test } from 'vitest';
import { translate } from './i18n';
import { computerCloud, computerCloudLines, providerLabel } from './voiceCloud';

const providers = [
  { id: 'eleven-1', kind: 'elevenlabs' as const, name: 'ElevenLabs', voice: 'v-rachel', hasKey: true },
  { id: 'openai-1', kind: 'openai' as const, name: 'Studio server', baseUrl: 'http://192.168.1.20:8000/v1', hasKey: false },
];
const en = (k: string, p?: Record<string, string>) => translate('en', k as never, p);
const ar = (k: string, p?: Record<string, string>) => translate('ar', k as never, p);

describe('the computer’s cloud voice on the phone', () => {
  test('says which provider hears and which speaks, by name and kind only', () => {
    const c = computerCloud({ providers, tts: 'eleven-1', stt: 'openai-1', noticeSeen: true });
    expect(c).toEqual({ hearing: { name: 'Studio server', kind: 'openai' }, speaking: { name: 'ElevenLabs', kind: 'elevenlabs' } });
    // nothing else of a provider reaches the screen: no address, no voice, nothing about its key
    expect(JSON.stringify(c)).not.toMatch(/baseUrl|hasKey|192\.168|v-rachel/);
  });

  test('a computer from before, none picked, or a provider since removed: its own models', () => {
    expect(computerCloud(undefined)).toEqual({});
    expect(computerCloud({ providers, noticeSeen: false })).toEqual({});
    expect(computerCloud({ providers, tts: 'gone', noticeSeen: true })).toEqual({});
    expect(computerCloudLines({}, 'Mac mini', en)).toEqual(['Mac mini hears and speaks with its own models.']);
    expect(computerCloudLines({}, 'Mac mini', ar)).toEqual(['يسمع Mac mini ويتكلم بنماذجه الخاصة.']);
  });

  test('reads in English and Arabic', () => {
    const c = computerCloud({ providers, tts: 'eleven-1', noticeSeen: true });
    expect(computerCloudLines(c, 'Mac mini', en)).toEqual(['Hearing: the computer’s own model', 'Speaking: ElevenLabs']);
    expect(computerCloudLines(c, 'Mac mini', ar)).toEqual(['السمع: نموذج الكمبيوتر نفسه', 'النطق: ElevenLabs']);
    expect(providerLabel({ name: 'Studio server', kind: 'openai' }, en)).toBe('Studio server (OpenAI-compatible)');
    expect(providerLabel({ name: 'Studio server', kind: 'openai' }, ar)).toBe('Studio server (متوافق مع OpenAI)');
  });

  test('Google Live on the computer reads the same way, in both languages', () => {
    const google = [{ id: 'google-1', kind: 'google' as const, name: 'Google Live', voice: 'Kore', hasKey: true }];
    const c = computerCloud({ providers: google, stt: 'google-1', tts: 'google-1', noticeSeen: true });
    expect(c).toEqual({ hearing: { name: 'Google Live', kind: 'google' }, speaking: { name: 'Google Live', kind: 'google' } });
    expect(computerCloudLines(c, 'Mac mini', en)).toEqual(['Hearing: Google Live', 'Speaking: Google Live']);
    expect(computerCloudLines(c, 'Mac mini', ar)).toEqual(['السمع: Google Live', 'النطق: Google Live']);
    expect(providerLabel({ name: 'My Gemini', kind: 'google' }, ar)).toBe('My Gemini (Google Live)');
  });
});
