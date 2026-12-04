import { describe, expect, it, test } from 'vitest';
import { TOOL_VERBS, toolLineText, toolPhraseText, toolSentenceText } from '../src';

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

describe('whole sentences the verb table could not say (release check a3af6a0, leftovers)', () => {
  const ar = (line: string) => toolLineText(line, 'ar').replace(/[⁨⁩]/g, '');
  it('say a computer action in Arabic, its coordinates, keys, text and app kept whole', () => {
    expect(ar('Clicked (120, 300) in Safari')).toBe('نقر (120, 300) في Safari');
    expect(ar('Double-clicking (5, 6)')).toBe('ينقر نقرًا مزدوجًا (5, 6)');
    expect(ar('Scrolled down (10, 20)')).toBe('مرّر للأسفل (10, 20)');
    expect(ar('Dragged (1, 2) → (3, 4)')).toBe('سحب (1, 2) → (3, 4)');
    expect(ar('Moved the pointer (3, 4)')).toBe('حرّك المؤشر (3, 4)');
    expect(ar('Typed “hello” in Notes')).toBe('كتب “hello” في Notes');
    expect(ar('Pressed ⌘C')).toBe('ضغط ⌘C');
    expect(ar('Opened Safari')).toBe('فتح Safari');
    expect(ar('Opening an app')).toBe('يفتح تطبيقًا');
    expect(ar('Read Safari’s controls')).toBe('قرأ عناصر Safari');
  });
  it('say a bot’s change of itself or another bot', () => {
    expect(ar('Updated its name and job')).toBe('حدّث اسمه ووظيفته');
    expect(ar('Updating a bot’s look')).toBe('يحدّث المظهر لوكيل');
    expect(toolSentenceText({ verb: 'Updated its', object: 'name, look and instructions' }, 'ar')).toBe('حدّث اسمه، مظهره وتعليماته');
  });
  it('leave the verb table’s own sentences and English as they were', () => {
    expect(ar('Looked at a bot')).toBe('اطّلع على وكيل');
    expect(ar('Read report.md')).toBe('قرأ report.md');
    expect(ar('Moved a.txt → b.txt')).toBe('نقل a.txt → b.txt');
    expect(toolLineText('Clicked (1, 2)', 'en')).toBe('Clicked (1, 2)');
    expect(toolPhraseText('Clicked (1, 2)', undefined, 'en')).toBeUndefined();
  });
});
