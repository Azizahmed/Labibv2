/**
 * LABIB: the role line under an agent's or a team's name in the agents list (wave 2 item 3): its own few words, or
 * the start of its job until it writes them; "Needs you…" while it waits on the person, in the window's language.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { AR, EN, installTranslations } from '../src/i18n';
import { roleLine, rosterRoleWords } from '../src/appWords';

beforeAll(() => { installTranslations(); addTranslations(TRANSLATIONS); });
afterAll(() => setLocale('en'));

describe('the role line', () => {
  it('is the role, else the first five words of the job, else nothing', () => {
    expect(roleLine({ role: '  SEO   writer ', job: 'Writes the blog' })).toBe('SEO writer');
    expect(roleLine({ job: 'Writes the blog' })).toBe('Writes the blog');
    expect(roleLine({ job: 'Collects the NDI documents for every domain' })).toBe('Collects the NDI documents for…');
    expect(roleLine({ role: '', job: '' })).toBe('');
    expect(roleLine({})).toBe('');
  });

  it('replaces the last message in a bot\'s row; "Needs you…" still says when it waits, in both languages', () => {
    const bot = { role: 'كاتب محتوى', job: 'Writes' };
    expect(rosterRoleWords(bot, null)).toBe('كاتب محتوى');
    expect(rosterRoleWords(bot, 'working')).toBe('كاتب محتوى');
    expect(rosterRoleWords(bot, 'needs-you')).toBe('Needs you…');
    setLocale('ar');
    expect(rosterRoleWords(bot, 'needs-you')).toBe('يحتاج إليك…');
  });

  it('has its words in both languages', () => {
    for (const k of ['labib.role.label', 'labib.role.add', 'labib.role.addTeam', 'labib.role.tooLong', 'labib.role.failed']) {
      expect(EN[k], k).toBeTruthy();
      expect(AR[k], k).toBeTruthy();
    }
    expect(AR['labib.role.add']).toBe('أضف دورًا (خمس كلمات على الأكثر)');
  });
});
