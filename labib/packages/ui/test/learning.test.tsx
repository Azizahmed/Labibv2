import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import type { Part } from '@appubot/protocol';
import { installTranslations } from '../src/i18n';
import { LearnedNotice, Suggestion, correctionsLine, isLearnedPart, type LearningCall } from '../src/Learning';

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

  it('is a suggestion with Keep, Edit and Discard while it waits, with the person\'s own words', () => {
    setLocale('en');
    const waits = { type: 'system' as const, level: 'info' as const, text: 'Suggested lesson: يراجع المجموع', learned: { id: 'l', status: 'waiting' as const, quote: 'نسيت المجموع' } };
    const out = html(waits as never);
    expect(out).toContain('Suggested lesson');
    expect(out).toContain('>يراجع المجموع</p>');
    expect(out).toContain('From your words: “نسيت المجموع”');
    for (const b of ['Keep', 'Edit', 'Discard']) expect(out).toContain(`>${b}</button>`);
    expect(out).not.toContain('Undo');
    const gone = html({ ...waits, text: 'Suggested lesson: x (discarded)', learned: { id: 'l', status: 'discarded', undone: true } } as never);
    expect(gone).toContain('Discarded');
    expect(gone).not.toContain('<button');
    expect(gone).not.toContain('(discarded)');
  });

  it('shows a skill\'s old text beside the new when it would change one', () => {
    const item = { id: 's', botId: 'b', kind: 'skill' as const, status: 'waiting' as const, text: 'close: Closes', skill: 'close', signals: [], createdAt: 1, proposal: { description: 'Closes', body: 'NEW STEPS', before: { description: 'Closes', body: 'OLD STEPS' } } };
    const out = renderToStaticMarkup(createElement(Suggestion, { id: 's', skill: true, lesson: item.text, item, call }));
    expect(out).toContain('Suggested change to a skill');
    expect(out.indexOf('OLD STEPS')).toBeGreaterThan(out.indexOf('Now'));
    expect(out.indexOf('NEW STEPS')).toBeGreaterThan(out.indexOf('After the change'));
    const fresh = renderToStaticMarkup(createElement(Suggestion, { id: 's', skill: true, lesson: item.text, item: { ...item, proposal: { description: '', body: 'NEW' } }, call }));
    expect(fresh).toContain('Suggested skill');
    expect(fresh).not.toContain('After the change');
  });

  it('is told apart from the app\'s other notes', () => {
    expect(isLearnedPart(part('Learned: x') as Part)).toBe(true);
    expect(isLearnedPart({ type: 'system', level: 'info', text: 'Learned: x' })).toBe(false);
    expect(isLearnedPart({ type: 'text', text: 'Learned: x' })).toBe(false);
  });
});

describe('the corrections line', () => {
  const weeks = (now: [number, number], before: [number, number]) => [...Array.from({ length: 7 }, (_, i) => ({ start: i, requests: i < 3 ? 999 : before[0], corrected: i < 3 ? 999 : before[1] })), { start: 7, requests: now[0], corrected: now[1] }];
  it('sets the last seven days against the four weeks before, per 100 requests', () => {
    setLocale('en');
    expect(correctionsLine(weeks([50, 3], [25, 3]))).toBe('Corrected in the last 7 days: 6 of every 100 requests. In the four weeks before: 12.');
  });
  it('says so when there is too little to compare, and nothing with no requests', () => {
    expect(correctionsLine(weeks([19, 1], [50, 5]))).toBe('Corrected in the last five weeks: 21. Requests: 219. Too few yet to compare weeks.');
    expect(correctionsLine(weeks([0, 0], [0, 0]))).toBeUndefined();
    expect(correctionsLine(undefined)).toBeUndefined();
  });
});
