import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from './store';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'appubot-store-voice-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const load = (voice: unknown) => {
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ theme: 'dark', voice }));
  return new Store(dir).settings.get();
};

describe('voice settings saved by another version', () => {
  // LABIB: the older speech models and the local voices are gone
  it('falls back quietly from a speech model that is gone or not known yet, and keeps every other setting', () => {
    for (const sttModel of ['whisper-turbo', 'a-newer-model']) {
      const s = load({ sttModel, language: 'en', ttsModel: 'kokoro-en', voice: 'af_heart', telegramVoiceReplies: false });
      expect(s.theme).toBe('dark');
      expect(s.voice).toEqual({ sttModel: 'cohere-transcribe-2-nano', language: 'en', telegramVoiceReplies: false });
    }
  });
});
