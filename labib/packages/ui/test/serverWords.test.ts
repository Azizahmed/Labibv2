/**
 * What the backend says itself, in Arabic: a cloud computer's progress and failure lines and the refusals behind an
 * error notice. The backend's own source is read here, so a line or a refusal it adds fails until it has Arabic, and
 * English keeps the backend's exact words.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { CloudErrorCode } from '@appubot/protocol';
import { AR, installTranslations } from '../src/i18n';
import { errorWords, serverLineWords } from '../src/serverWords';
import { SERVER_WORDS_AR, SERVER_WORDS_EN } from '../src/serverWords/strings';

beforeAll(async () => { installTranslations(); addTranslations(TRANSLATIONS); setLocale('ar'); await new Promise((r) => setTimeout(r, 50)); });

const SERVER = join(__dirname, '../../../server/src');
const arabic = (s: string): boolean => /[؀-ۿ]/.test(s) && !/[A-Za-z]{3,}/.test(s);

describe('the backend’s own words in Arabic', () => {
  it('say every progress and failure line the backend writes into a cloud computer', () => {
    const src = readFileSync(join(SERVER, 'services/computers.ts'), 'utf8');
    const lines = [...new Set([...src.matchAll(/\b(?:progress|message): '([^']+)'/g)].map((m) => m[1]!))];
    expect(lines).toContain('Creating your computer');
    expect(lines.length).toBeGreaterThanOrEqual(4);
    for (const line of lines) {
      expect(serverLineWords(line, 'fallback', 'en'), line).toBe(line);
      const ar = serverLineWords(line, 'fallback', 'ar');
      expect(ar, `Arabic for "${line}"`).not.toBe('fallback');
      expect(arabic(ar), ar).toBe(true);
    }
    // with the ellipsis the window adds, and one it doesn't know yet: the phase's own Arabic line, never English
    expect(serverLineWords('Starting Labib…', 'x', 'ar')).toBe('يجري تشغيل لبيب عليه');
    expect(serverLineWords('Copying your files', 'يجري الإعداد', 'ar')).toBe('يجري الإعداد');
  });

  it('say each refusal of the backend by its code, with the backend’s own English kept', () => {
    const src = readFileSync(join(SERVER, 'errors.ts'), 'utf8');
    const defaults = [...src.matchAll(/\(m = '([^']+)'(?:,[^)]*)?\) => new ApiError\(\d+, '(\w+)'/g)].map((m) => ({ message: m[1]!, code: m[2]! }));
    expect(defaults.length).toBeGreaterThanOrEqual(15);
    for (const { code, message } of defaults) {
      if (code === 'not_found' || code === 'invalid_request') continue; // a route or a field: said by the core's own message
      const key = `labib.server.error.${code}`;
      expect(SERVER_WORDS_EN[key], key).toBe(message);
      expect(errorWords(code, message, 'en')).toBe(message);
      expect(arabic(errorWords(code, message, 'ar')), `Arabic for ${code}`).toBe(true);
    }
    // every code the backend can refuse with has Arabic, but those whose message is a particular field or route
    const general = CloudErrorCode.options.filter((c) => !['invalid_request', 'not_found', 'conflict'].includes(c));
    expect(general.filter((c) => !AR[`labib.server.error.${c}`])).toEqual([]);
  });

  it('keep the core’s particular messages, and anything without a known code, as they came', () => {
    expect(errorWords('internal', 'The bot’s folder is missing', 'ar')).toBe('The bot’s folder is missing');
    expect(errorWords('internal', 'Something went wrong on our side.', 'ar')).toBe('حدث خطأ من جهتنا.');
    expect(errorWords('invalid_params', 'name is required', 'ar')).toBe('name is required');
    expect(errorWords(undefined, 'Cancelled.', 'ar')).toBe('Cancelled.');
    expect(errorWords('on_hold', 'Your payment is on hold.', 'ar')).toBe('دفعتك معلّقة، فحدّث بطاقتك من إدارة الفوترة.');
    expect(errorWords('closed', 'socket closed', 'ar')).toBe('انقطع الاتصال بالكمبيوتر. حاول مجددًا بعد لحظة.');
  });

  it('have Arabic for every English line, and nothing else', () => {
    expect(Object.keys(SERVER_WORDS_AR).sort()).toEqual(Object.keys(SERVER_WORDS_EN).sort());
  });
});
