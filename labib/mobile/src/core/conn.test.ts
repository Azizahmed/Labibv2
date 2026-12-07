import { describe, expect, test } from 'vitest';
import { GatewayError } from '@appubot/client';
import { codedError, errorCode, errorKey } from './conn';
import { translate } from './i18n';
import { en } from './strings';

/** what the copy sheet, the hire screen and a card show when a call fails */
const failure = (lang: 'ar' | 'en', e: unknown) => ({
  copy: translate(lang, 'copy.failed', { reason: translate(lang, errorKey(e)) }),
  hire: translate(lang, 'hire.failed', { error: translate(lang, errorKey(e)) }),
  card: translate(lang, 'card.couldNot', { error: translate(lang, errorKey(e)) }),
});

describe('errors in the person’s words', () => {
  test('the computer’s refusals each have their own line', () => {
    for (const code of ['forbidden', 'not_found', 'unavailable', 'unsupported', 'update_required', 'too_large', 'timeout']) {
      const key = errorKey(new GatewayError(code, 'Bot b1 not found'));
      expect(key).toBe(`err.${code}`);
      expect(key in en).toBe(true);
    }
  });

  test('an unknown code or a plain error falls back to the generic line', () => {
    expect(errorKey(new GatewayError('internal', 'ENOENT: no such file'))).toBe('err.generic');
    expect(errorKey(new Error('Request failed with status 500'))).toBe('err.generic');
    expect(errorKey('boom')).toBe('err.generic');
  });

  test('an Arabic failure line holds no English from the error’s message', () => {
    for (const e of [new GatewayError('not_found', 'Bot b1 not found'), new Error('fetch failed: socket hang up'), new GatewayError('internal', 'TypeError: x is undefined')]) {
      const ar = failure('ar', e);
      for (const line of Object.values(ar)) expect(line).not.toMatch(/[A-Za-z]/);
      const en = failure('en', e);
      for (const line of Object.values(en)) expect(line).not.toMatch(/not found|socket|TypeError/);
    }
  });

  test('the phone’s own coded errors are told by code', () => {
    const e = codedError('no_opener');
    expect(errorCode(e)).toBe('no_opener');
    expect(errorKey(e)).toBe('err.no_opener');
    expect(translate('ar', errorKey(e))).toBe('لا يوجد على هذا الجوال تطبيق يفتح هذا الملف.');
  });
});
