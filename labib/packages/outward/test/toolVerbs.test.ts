import { describe, expect, test } from 'vitest';
import { TOOL_VERBS, toolLineText, toolSentenceText } from '../src';

const ISO = (s: string) => `⁨${s}⁩`;

describe('a tool call’s sentence in Arabic (the window and the phone say the same verbs)', () => {
  test('every verb has its Arabic, once', () => {
    const verbs = TOOL_VERBS.map(([en]) => en);
    expect(new Set(verbs).size).toBe(verbs.length);
    for (const [en, ar] of TOOL_VERBS) {
      expect(en).toMatch(/^[A-Z]/);
      expect(ar).toMatch(/[؀-ۿ]/);
    }
  });

  test('the verb is said, what it acted on kept in its own order', () => {
    expect(toolSentenceText({ verb: 'Ran', object: 'npm test' }, 'ar')).toBe(`شغّل ${ISO('npm test')}`);
    expect(toolSentenceText({ verb: 'Read', object: 'a file' }, 'ar')).toBe('قرأ ملفًا');
    expect(toolSentenceText({ verb: 'Ran', object: 'npm test' }, 'en')).toBe('Ran npm test');
    expect(toolSentenceText({ verb: 'Clicked at', object: '120, 300' }, 'ar')).toBe('Clicked at 120, 300');
  });

  test('a line already made one: the longest verb it starts with', () => {
    expect(toolLineText('Ran npm test', 'ar')).toBe(`شغّل ${ISO('npm test')}`);
    expect(toolLineText('Proposed a goal', 'ar')).toBe('اقترح هدفًا');
    expect(toolLineText('Reading', 'ar')).toBe('يقرأ');
    expect(toolLineText('Ran npm test', 'en')).toBe('Ran npm test');
    expect(toolLineText('Rang the bell', 'ar')).toBe('Rang the bell');
  });
});
