/**
 * The core's English on a form card (a goal's fields and question, a routine's choices, a bot's rows) on the phone
 * in Arabic, as the desktop says it (release check 2026-12-04, Found B: Goals); a bot's own words kept.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { coreWord } from './coreWords';

const plain = (s: string) => s.replace(/[⁨⁩]/g, '');

describe('the core’s words on a phone card', () => {
  test('a goal card in Arabic', () => {
    expect(coreWord('Goal', 'ar', true)).toBe('الهدف');
    expect(coreWord('Turns at most', 'ar', true)).toBe('أقصى عدد للدورات');
    expect(coreWord('Work on this until it’s done?', 'ar')).toBe('هل يعمل على هذا حتى يُنجزه؟');
    expect(plain(coreWord('Let Team A work on this until it’s done?', 'ar'))).toBe('هل تعمل Team A على هذا حتى تُنجزه؟');
  });

  test('a routine’s choices, its days field and a bot’s rows', () => {
    expect(coreWord('Sunday to Thursday', 'ar')).toBe('من الأحد إلى الخميس');
    expect(coreWord('Weekdays', 'ar')).toBe('من الاثنين إلى الجمعة');
    expect(coreWord('Thu', 'ar')).toBe('الخميس');
    expect(coreWord('On', 'ar', true)).toBe('الأيام');
    expect(coreWord('On', 'ar')).toBe('مفعّل');
    expect(coreWord('On: this Mac’s apps, mouse and keyboard', 'ar')).toBe('مفعّل: تطبيقات هذا الكمبيوتر والماوس ولوحة المفاتيح');
    expect(coreWord('Computer use', 'ar')).toBe('استخدام الكمبيوتر');
  });

  test('English and a bot’s own words stay as they came', () => {
    expect(coreWord('Turns at most', 'en', true)).toBe('Turns at most');
    expect(coreWord('On', 'en', true)).toBe('On');
    expect(coreWord('Your favourite colour', 'ar', true)).toBe('Your favourite colour');
  });

  test('the phone’s form card says them through coreWord', () => {
    const src = readFileSync(join(__dirname, '../ui/forms/FormCard.tsx'), 'utf8');
    expect(src).toMatch(/coreWord\(formTitle\(part\), lang\)/);
    expect(src).toMatch(/label: coreWord\(r\.label, lang\), value: coreWord\(r\.value, lang\)/);
    expect(src).toMatch(/coreWord\([^)]*, lang, true\)/);
  });
});
