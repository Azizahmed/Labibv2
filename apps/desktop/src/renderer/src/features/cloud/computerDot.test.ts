/**
 * LABIB: the rail's computer dot (wave 2 item 8): green only while the computer on screen runs and the window is
 * connected to it, gray otherwise, with the words for its hover label in both languages.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { installTranslations } from '@labib/ui/i18n';
import { DOT_CLASS, computerDot, computerDotWords } from './computerDot';

beforeAll(() => { installTranslations(); addTranslations(TRANSLATIONS); });

describe('the computer dot', () => {
  it('is green only while connected', () => {
    expect(computerDot('connected')).toBe('on');
    for (const conn of ['idle', 'connecting', 'reconnecting', 'closed', 'unauthorized', 'incompatible']) expect(computerDot(conn), conn).toBe('off');
    expect(DOT_CLASS.on).toBe('bg-success');
    expect(DOT_CLASS.off).not.toBe(DOT_CLASS.on);
    expect(Object.values(DOT_CLASS)).not.toContain('bg-unread'); // the old blue dot
  });

  it('says which in words, and that the button switches computers', async () => {
    setLocale('en');
    expect(computerDotWords('on')).toEqual({ state: 'Running and connected', hint: 'Click to switch computers' });
    expect(computerDotWords('off').state).toBe('Not connected');
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    expect(computerDotWords('on')).toEqual({ state: 'يعمل ومتصل', hint: 'اضغط لتبديل الكمبيوتر' });
    expect(computerDotWords('off').state).toBe('غير متصل');
    setLocale('en');
  });
});
