/** What a person reads while a message waits for a free place on the cloud computer: the same words everywhere. */
import { describe, expect, it } from 'vitest';
import { placeWords } from '../src';

const all = (lang: 'en' | 'ar') => {
  const w = placeWords(lang);
  return [w.short, w.title, w.cancel, w.upgrade, w.agent('X'), ...[0, 1, 2, 3, 10, 11, 25].flatMap((n) => [w.body({ atOnce: n, ahead: n }), w.channel({ bot: 'X', atOnce: n, stop: '/stop' })])];
};

describe('placeWords', () => {
  it('says why it waits, how many are before it and that it starts by itself', () => {
    expect(placeWords('en').body({ atOnce: 2, ahead: 1 })).toBe('2 agents are already working on your cloud computer, which is as many as your plan allows at once. This message starts by itself when one finishes. One other chat is before it.');
    expect(placeWords('ar').body({ atOnce: 2, ahead: 0 })).toBe('عدد الوكلاء العاملين الآن على كمبيوترك السحابي 2، وهذا أقصى ما تتيحه باقتك في الوقت نفسه. تبدأ هذه الرسالة تلقائيا عندما ينتهي أحدهم.');
  });

  it('counts the chats before it as Arabic does', () => {
    const last = (n: number) => placeWords('ar').body({ atOnce: 0, ahead: n });
    expect(last(2)).toContain('قبلها محادثتان.');
    expect(last(3)).toContain('قبلها 3 محادثات.');
    expect(last(11)).toContain('قبلها 11 محادثة.');
    expect(last(103)).toContain('قبلها 103 محادثات.');
    expect(last(0)).not.toContain('قبلها');
  });

  it('tells a chat channel how to cancel, only where something there can', () => {
    expect(placeWords('en').channel({ bot: 'Ada', atOnce: 2, stop: '/stop' })).toContain('/stop');
    expect(placeWords('en').channel({ bot: 'Ada', atOnce: 2 })).not.toMatch(/cancel/);
  });

  it('keeps Labib’s way of writing: no long dashes, no tanween marks, Latin digits', () => {
    for (const s of [...all('en'), ...all('ar')]) expect(s).not.toMatch(/[\u2013\u2014\u064B-\u064D\u0660-\u0669]/);
    for (const s of all('ar')) expect(s.replace(/\u2068[^\u2069]*\u2069/g, '')).not.toMatch(/[A-Za-z]/);
  });
});
