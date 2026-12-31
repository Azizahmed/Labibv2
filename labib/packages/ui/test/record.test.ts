/** What agents sent or deleted (src/notices/RecordList.tsx): each line in the person's language, with what became of it. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import { installTranslations } from '../src/i18n';
import { RecordList, outcomeLabel, type RecordEntry } from '../src/notices';

const e = (o: Partial<RecordEntry>): RecordEntry => ({ id: 'o1', at: Date.UTC(2027, 0, 1, 9), threadId: 't', botId: 'b1', bot: 'Old name', kind: 'send', labels: ['Gmail · send email'], actions: [{ app: 'Gmail', verb: 'send', object: 'email' }], outcome: 'done', ...o });
const html = (items: RecordEntry[]) => renderToStaticMarkup(createElement(RecordList, { items, botName: (id) => (id === 'b1' ? 'Ada' : undefined), onOpen: () => undefined }));
beforeAll(() => { installTranslations(); addTranslations(TRANSLATIONS); });
afterEach(() => setLocale('en'));
/** Labib's Arabic joins the table once Arabic is picked (i18n.ts) */
const arabic = async (): Promise<void> => { setLocale('ar'); await vi.waitFor(() => expect(t('labib.record.open')).toBe('عرض')); };

describe('the list of what agents did', () => {
  it('reads in both languages', async () => {
    expect(html([e({})])).toContain('Gmail · send email');
    expect(html([])).toContain('Nothing yet.');
    await arabic();
    expect(html([e({})])).toContain('إرسال بريد إلكتروني');
    expect(html([])).toContain('لا شيء حتى الآن.');
  });
  it('opens the chat of an agent that is still here, by its name now; one that is gone keeps the name it had', () => {
    expect(html([e({})])).toMatch(/<button[^>]*>.*Ada/);
    const gone = html([e({ botId: 'b2' })]);
    expect(gone).toContain('Old name');
    expect(gone).not.toContain('<button');
  });
  it('has words for every ending, in both languages', async () => {
    for (const lang of ['en', 'ar'] as const) {
      if (lang === 'ar') await arabic();
      for (const outcome of ['done', 'failed', 'undone', 'stopped'] as const) for (const kind of ['send', 'post', 'pay', 'delete'] as const) expect(outcomeLabel({ kind, outcome })).not.toMatch(/^labib\./);
    }
  });
});
