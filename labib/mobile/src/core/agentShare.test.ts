/**
 * Sharing an agent on the phone: only a Labib share link (or the app's own link to one) is handed to the computer, the
 * link a `labib://agent/add` opened the screen with is read back, and a refusal reads as its own words.
 */
import { describe, expect, test } from 'vitest';
import { agentDeepLink } from '@appubot/protocol';
import { agentLinkFromParams, agentShareErrorKey, pastedAgentLink } from './agentShare';
import { agentShareAr, agentShareEn } from './agentShareStrings';
import { ar, en } from './strings';
import { translate } from './i18n';

const LINK = `https://ab12cd34ef.c.labib.bot/p/${'Z'.repeat(43)}`;

describe('a shared agent on the phone', () => {
  test('a pasted share link, or the app’s own link to one', () => {
    expect(pastedAgentLink(`  ${LINK}\n`)).toBe(LINK);
    expect(pastedAgentLink(LINK.replace('ab12cd34ef', 'AB12CD34EF'))).toBe(LINK);
    expect(pastedAgentLink(agentDeepLink(LINK))).toBe(LINK);
    expect(pastedAgentLink('LABIB://agent/add?link=' + encodeURIComponent(LINK))).toBe(LINK);
  });

  test('anything else is refused before it reaches the computer', () => {
    for (const bad of [
      '', '   ', null, undefined,
      LINK.replace('https:', 'http:'),
      LINK.replace('.c.labib.bot', '.c.labib.bot.evil.com'),
      LINK.replace('ab12cd34ef.c.labib.bot', '127.0.0.1'),
      `${LINK}?x=1`,
      `https://ab12cd34ef.c.labib.bot/files/${'Z'.repeat(43)}`,
      'labib://pair?h=1',
      `labib://agent/add?link=${encodeURIComponent('https://example.com/p/' + 'Z'.repeat(43))}`,
    ]) expect(pastedAgentLink(bad), String(bad)).toBeNull();
  });

  test('the link a labib://agent/add opened the screen with', () => {
    expect(agentLinkFromParams({ link: LINK })).toBe(LINK);
    expect(agentLinkFromParams({ link: [LINK, 'x'] })).toBe(LINK);
    expect(agentLinkFromParams({})).toBeNull();
    expect(agentLinkFromParams({ link: 'https://example.com/' })).toBeNull();
  });

  test('a refusal reads as its own words', () => {
    expect(agentShareErrorKey({ code: 'agent_share_gone' }, 'agentShare.failed')).toBe('agentShare.error.agent_share_gone');
    expect(agentShareErrorKey({ code: 'unavailable' }, 'agentShare.failed')).toBe('unavailable');
    expect(agentShareErrorKey({ code: 'something_else' }, 'agentShare.failed')).toBe('agentShare.failed');
    expect(agentShareErrorKey(new Error('x'), 'agentShare.failed')).toBe('agentShare.failed');
    expect(agentShareErrorKey(null, 'agentShare.failed')).toBe('agentShare.failed');
  });

  test('the words are in both languages, an agent is «وكيل» and a phone «الجوال»', () => {
    expect(Object.keys(agentShareAr).sort()).toEqual(Object.keys(agentShareEn).sort());
    for (const [k, v] of Object.entries(agentShareEn)) {
      expect((en as Record<string, string>)[k]).toBe(v);
      expect((ar as Record<string, string>)[k]).toBe(agentShareAr[k as keyof typeof agentShareAr]);
    }
    const arabic = Object.values(agentShareAr).join(' ');
    expect(arabic).not.toMatch(/بوت/);
    expect(arabic).not.toMatch(/الهاتف/);
    expect(agentShareAr['agentShare.row']).toBe('مشاركة الوكيل');
    expect(agentShareAr['agentShare.add.add']).toBe('إضافة إلى لبيب');
  });
});

describe('how an added agent arrives on the phone', () => {
  test('says Auto and Full access in the level picker’s own words', () => {
    for (const lang of ['en', 'ar'] as const) {
      const w = translate(lang, 'agentShare.add.arrives', { mode: translate(lang, 'level.auto'), desc: translate(lang, 'level.auto.body'), full: translate(lang, 'level.bypassPermissions') });
      expect(w).toContain(translate(lang, 'level.auto.body'));
      expect(w).not.toMatch(/\{\w+\}/);
    }
    expect(translate('ar', 'level.auto.body')).toBe('يمضي في الخطوات الآمنة وحده، ويسألك عن الباقي.');
  });
});
