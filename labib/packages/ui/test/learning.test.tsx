import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import type { Part } from '@appubot/protocol';
import { installTranslations } from '../src/i18n';
import { LearnedNotice, isLearnedPart, type LearningCall } from '../src/Learning';

beforeAll(() => installTranslations());
const call: LearningCall = async () => undefined;
const part = (text: string, undone = false) => ({ type: 'system' as const, level: 'info' as const, text, learned: { id: 'learn_1', ...(undone ? { undone: true } : {}) } });
const html = (p: ReturnType<typeof part>) => renderToStaticMarkup(createElement(LearnedNotice, { part: p, call }));

describe('the chat\'s learned line', () => {
  it('says what was learned, with Undo, and once undone says so', () => {
    setLocale('en');
    const out = html(part('Learned: Prefers replies in Saudi Arabic'));
    expect(out).toContain('Learned: Prefers replies in Saudi Arabic');
    expect(out).toContain('>Undo</button>');
    expect(out).toContain('dir="auto"');
    const gone = html(part('Learned: Prefers replies in Saudi Arabic (undone)', true));
    expect(gone).toContain('Undone');
    expect(gone).not.toContain('<button');
    expect(gone).not.toContain('(undone)');
    expect(html(part('Learned a skill: monthly-close: Closes the month'))).toContain('Learned a skill: monthly-close: Closes the month');
  });

  it('reads in Arabic once the interface is', async () => {
    addTranslations(TRANSLATIONS);
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    const out = html(part('Learned: يفضّل الردود باللهجة السعودية'));
    expect(out).toContain('تعلّمتُ: يفضّل الردود باللهجة السعودية');
    expect(out).toContain('تراجع');
    setLocale('en');
  });

  it('is told apart from the app\'s other notes', () => {
    expect(isLearnedPart(part('Learned: x') as Part)).toBe(true);
    expect(isLearnedPart({ type: 'system', level: 'info', text: 'Learned: x' })).toBe(false);
    expect(isLearnedPart({ type: 'text', text: 'Learned: x' })).toBe(false);
  });
});
