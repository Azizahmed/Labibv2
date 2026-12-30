/** Settings › Voice's live dictation row: this window's own hearing, whatever the computer on screen can do. */
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { addTranslations, setLocale, TRANSLATIONS } from '@appubot/chat-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installTranslations } from '../src/i18n';
import { HearingSettings, type LiveHearing, type SpeechSettingsKit } from '../src/voiceSpeech/SpeechSettings';

const part = (tag: string) => (p: { title?: ReactNode; description?: ReactNode; children?: ReactNode }) => createElement(tag, null, p.title, ' ', p.description, ' ', p.children);
const kit = { SettingsGroup: part('section'), SettingRow: part('div'), Button: part('button'), Select: part('select'), Badge: part('b') } as unknown as SpeechSettingsKit;
const nothing = () => undefined;
const draw = (live: Partial<LiveHearing> | null): string => renderToStaticMarkup(createElement(HearingSettings, {
  kit, model: undefined, reason: 'This computer can’t hear.', language: 'auto', languages: ['ar', 'en', 'fr'], onLanguage: nothing, onDownload: nothing, onCancel: nothing,
  ...(live ? { live: { state: 'missing', bytes: 33e6, languages: ['ar', 'en'], onDownload: nothing, ...live } } : {}),
})).replace(/[\u2068\u2069]/g, '');

beforeAll(() => { installTranslations(); addTranslations(TRANSLATIONS); setLocale('en'); });
afterAll(() => setLocale('en'));

describe('the live dictation row', () => {
  it('offers its small download, and the languages it hears, where the computer hears nothing', () => {
    const out = draw({});
    expect(out).toContain('Live dictation');
    expect(out).toContain('A one-time download (33 MB)');
    expect(out).toContain('Arabic');
    expect(out).not.toContain('French');
    expect(out).toContain('This computer can’t hear.');
  });
  it('says how far the download is, that it is ready, or that it didn’t finish', () => {
    expect(draw({ state: 'downloading', progress: 0.426 })).toContain('42%');
    expect(draw({ state: 'ready' })).toContain('Ready');
    expect(draw({ state: 'failed' })).toContain('The download didn’t finish.');
  });
  it('is not there where the window can’t hear', () => {
    const out = draw(null);
    expect(out).not.toContain('Live dictation');
    expect(out).not.toContain('The language you speak');
  });
});
