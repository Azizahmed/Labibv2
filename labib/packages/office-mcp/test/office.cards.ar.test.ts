/**
 * The Office manager's cards in Arabic (Jadawel 1171 #38): when the system's language is Arabic, every card it raises
 * (a setting, a safety change, a settings page, a hire, a bot's change) and its answers are in Arabic, and «اسمح» is
 * the only answer that lets a change through.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EventPayload } from '@appubot/protocol';
import { startOffice, type Office } from './harness';

let o: Office;
const providerId = () => o.core.services.settings.get().defaultProviderId;

beforeAll(async () => {
  o = await startOffice({}, { systemLanguage: 'ar-SA' });
  o.core.services.bots.create({ name: 'Ada', job: 'Keeps the books', providerId: providerId(), computerUse: false, modeId: 'bypassPermissions' });
});
afterAll(async () => { await o.stop(); });

async function propose(tool: string, args: Record<string, unknown>) {
  const card = o.nextCard();
  const done = o.core.services.office!.call(o.manager, tool, args);
  return { card: await card, done };
}
const answer = (card: EventPayload<'question.asked'>, a: string) => o.core.services.agentBridge.answer(card.questionId, a);
/** no Latin words on the card beyond the names, ids and values it quotes */
const english = /\b(suggests|wants|asks|Allow|Approve for me|Full access|was|now|Name|Job|Pinned|setting|page)\b/;

describe('the Office manager’s cards in Arabic', () => {
  it('a setting: Arabic title, the setting’s Arabic name and values, Arabic answers; «اسمح» applies it', async () => {
    const { card, done } = await propose('setting_suggest', { key: 'theme', value: 'dark' });
    expect(card.question).toContain('يقترح مدير المكتب تغيير إعداد:');
    expect(card.question).toContain('• المظهر: داكن (الآن: حسب النظام)');
    expect(card.question).toContain('مظهر النافذة');
    expect(card.question).not.toMatch(english);
    expect(card.options).toEqual(['اسمح', 'لا تسمح']);
    answer(card, 'اسمح');
    expect((await done).text).toBe('Done: theme is now dark.');
    expect(o.core.services.settings.get().theme).toBe('dark');
  });

  it('«لا تسمح» changes nothing', async () => {
    const { card, done } = await propose('setting_suggest', { key: 'chat_view', value: 'everything' });
    answer(card, 'لا تسمح');
    expect((await done).text).toContain('did not allow');
    expect(o.core.services.settings.get().chatView).toBe('answers');
  });

  it('a safety change and a settings page', async () => {
    const a = await propose('safety_mode', { bot: 'Ada', mode: 'auto' });
    expect(a.card.question).toContain('يقترح مدير المكتب تغييرًا في الأمان:');
    expect(a.card.question).toContain('• وضع الموافقة لدى Ada: «وافق عنّي» (الآن: «وصول كامل»)');
    expect(a.card.question).not.toMatch(english);
    answer(a.card, 'لا تسمح');
    await a.done;
    const b = await propose('safety_open', { area: 'vault' });
    expect(b.card.question).toContain('يطلب منك مدير المكتب فتح صفحة في الإعدادات:');
    expect(b.card.question).toContain('صفحة الخزنة');
    expect(b.card.question).toContain('لا يراه مدير المكتب أبدًا');
    expect(b.card.question).not.toMatch(english);
    answer(b.card, 'لا تسمح');
    await b.done;
  });

  it('a bot’s change names each field in Arabic', async () => {
    const { card, done } = await propose('office_update_bot', { bot: 'Ada', job: 'Chases invoices', pinned: true });
    expect(card.question).toContain('يريد مدير المكتب تغيير Ada:');
    expect(card.question).toContain('• الوظيفة: Chases invoices (كانت: Keeps the books)');
    expect(card.question).toContain('• مثبّت: نعم');
    expect(card.options).toEqual(['اسمح', 'لا تسمح']);
    answer(card, 'اسمح');
    expect((await done).text).toContain('Done: Ada changed');
  });

  it('a hire: the card is in Arabic and so is the team', async () => {
    const { card, done } = await propose('hire_team', { team: 'operations-office' });
    expect(card.question).toContain('يريد مدير المكتب توظيف فريق:');
    expect(card.options).toEqual(['اسمح', 'لا تسمح']);
    answer(card, 'لا تسمح');
    expect((await done).text).toContain('did not allow');
  });
});
