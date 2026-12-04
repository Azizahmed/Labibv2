import { describe, expect, it } from 'vitest';
import { groupNoteWords } from './groupNotes';

describe('a group room’s own notes', () => {
  it('reads in Arabic as the desktop says them, a bot’s name and words kept', () => {
    expect(groupNoteWords('Goal paused: it used its 20 messages. Resume it to carry on.', 'ar')).toBe('أُوقف الهدف مؤقتًا: استنفد رسائله الـ20. استأنفه للمتابعة.');
    expect(groupNoteWords('Goal paused: it out of time. Resume it to carry on.', 'ar')).toBe('أُوقف الهدف مؤقتًا: نفد وقته. استأنفه للمتابعة.');
    expect(groupNoteWords('Paused: the bots have sent each other 8 messages since you last wrote. Send a message to carry on.', 'ar')).toBe('توقف مؤقتًا: تبادل الوكلاء 8 رسائل منذ آخر ما كتبت. أرسل رسالة للمتابعة.');
    expect(groupNoteWords('Ledger couldn\'t answer: timeout', 'ar')).toBe('لم يستطع ⁨Ledger⁩ الرد: timeout');
    expect(groupNoteWords('Goal on: Ship the Q3 report', 'ar')).toBe('بدأ العمل على الهدف: Ship the Q3 report');
    expect(groupNoteWords('Stopped.', 'ar')).toBe('أُوقف.');
    expect(groupNoteWords('Hello there', 'ar')).toBe('Hello there');
  });
  it('stays English in English', () => {
    expect(groupNoteWords('Stopped.', 'en')).toBe('Stopped.');
  });
});
