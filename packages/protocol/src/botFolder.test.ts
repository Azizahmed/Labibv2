/**
 * LABIB: a new bot's folder name (`botFolderName`). Arabic names used to become `bot` because the name was cut to
 * ASCII; they are now written in Latin letters, and the result is always a safe single folder name on Linux, macOS,
 * Windows and the cloud computer.
 */
import { describe, expect, it } from 'vitest';
import { botFolderName } from './botFolder';
import { slugify } from './util';

/** what every result must be: one plain ASCII folder name, at most 40 characters, nothing Windows refuses */
const SAFE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const expectSafe = (name: string): void => {
  expect(name).toMatch(SAFE);
  expect(name.length).toBeLessThanOrEqual(40);
  expect(name).not.toMatch(/^(con|prn|aux|nul|com\d|lpt\d)$/);
};

describe('a new bot’s folder name', () => {
  it('writes an Arabic name in Latin letters, as its owners spell it', () => {
    // before: every one of these was `bot`
    expect(slugify('رائد')).toBe('bot');
    expect(botFolderName('رائد')).toBe('raed');
    expect(botFolderName('حصة')).toBe('hessa');
    expect(botFolderName('نورة')).toBe('noura');
    expect(botFolderName('عبدالله')).toBe('abdullah');
    // the catalogue’s Saudi ready agents keep the catalogue’s own spelling
    expect(botFolderName('لولوة')).toBe('lulwa');
    expect(botFolderName('نوّاف')).toBe('nawaf');
  });

  it('reads the same name however it is typed: harakat, tatweel, hamza, ة or ه, presentation forms', () => {
    expect(botFolderName('مُحَمَّد')).toBe('mohammed');
    expect(botFolderName('حـــصـــة')).toBe('hessa');
    expect(botFolderName('حصه')).toBe('hessa');
    expect(botFolderName('احمد')).toBe(botFolderName('أحمد'));
    expect(botFolderName('ﺭﺍﺋﺪ')).toBe('raed');
    expect(botFolderName('\u200fرائد\u200e')).toBe('raed');
  });

  it('spells unknown Arabic words letter by letter, with the article and the long vowels', () => {
    expect(botFolderName('الدوسري')).toBe('aldousri');
    expect(botFolderName('الراشد')).toBe('alrashed');
    expect(botFolderName('خليل')).toBe('khaleel');
    expect(botFolderName('مدير المكتب')).toBe('mudeer-almaktab');
    for (const n of ['كاتب المقالات', 'غزلان', 'ثريا', 'ظافر', 'ﷲ']) expectSafe(botFolderName(n));
  });

  it('keeps a name written in both scripts as one word, and Latin names as before', () => {
    expect(botFolderName('Raed رائد')).toBe('raed');
    expect(botFolderName('Sales مساعد')).toBe('sales-musaed');
    expect(botFolderName('رائد 2')).toBe('raed-2');
    expect(botFolderName('مساعد ٢')).toBe('musaed-2');
    for (const n of ['Ada', 'Café Bot', 'Office manager', 'My  Research__Bot!', 'Zoë-2']) expect(botFolderName(n)).toBe(slugify(n));
  });

  it('falls back to `bot` when nothing in the name can be written: emoji, symbols, empty', () => {
    expect(botFolderName('🤖🎉')).toBe('bot');
    expect(botFolderName('حصة 🌸')).toBe('hessa');
    expect(botFolderName('…؟!')).toBe('bot');
    expect(botFolderName('   ')).toBe('bot');
  });

  it('is always one safe folder name: no separators, dots, spaces or reserved names, and not too long', () => {
    expect(botFolderName('../../etc/passwd')).toBe('etc-passwd');
    expect(botFolderName('C:\\Windows\\رائد')).toBe('c-windows-raed');
    expect(botFolderName('ends with dots...  ')).toBe('ends-with-dots');
    expect(botFolderName('Con')).toBe('con-bot');
    expect(botFolderName('nul')).toBe('nul-bot');
    expect(botFolderName('COM1')).toBe('com1-bot');
    expect(botFolderName('عبدالرحمن '.repeat(10))).toBe('abdulrahman');
    const long = botFolderName('المساعد الشخصي للمدير التنفيذي في الشركة السعودية');
    expectSafe(long);
    expect(long.endsWith('-')).toBe(false);
    for (const n of ['رائد', 'حصة', '🤖', 'Raed رائد', 'x'.repeat(80), '-'.repeat(41) + 'a', `${'a'.repeat(39)} b`]) expectSafe(botFolderName(n));
  });
});
