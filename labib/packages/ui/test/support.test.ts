/**
 * Support is email to Labib's own address (Jadawel 1171 #25): no chat service, nothing about the person in the link,
 * and its words in both languages. AppuBot's Crisp chat (which sent the customer's email and name to AppuBot's inbox)
 * is gone from the shared protocol.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as protocol from '@appubot/protocol';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import { SUPPORT_EMAIL, supportMailto } from '../src/support';
import { installTranslations } from '../src/i18n';

beforeAll(() => {
  installTranslations();
  addTranslations(TRANSLATIONS);
});

describe('support', () => {
  it('is email to support@labib.bot, with a subject and nothing else', () => {
    expect(SUPPORT_EMAIL).toBe('support@labib.bot');
    setLocale('en');
    const u = new URL(supportMailto());
    expect(u.protocol).toBe('mailto:');
    expect(u.pathname).toBe('support@labib.bot');
    expect([...u.searchParams.keys()]).toEqual(['subject']);
    expect(u.searchParams.get('subject')).toBe('Labib support');
  });

  it('speaks Arabic: «مراسلة الدعم», and the subject too', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    expect(t('labib.support.email')).toBe('مراسلة الدعم');
    expect(new URL(supportMailto()).searchParams.get('subject')).toBe('دعم لبيب');
    setLocale('en');
    expect(t('labib.support.email')).toBe('Email support');
  });

  it('has no Crisp chat left in the protocol', () => {
    const names = Object.keys(protocol);
    for (const gone of ['CRISP', 'crispChatUrl', 'isCrispPage']) expect(names).not.toContain(gone);
  });
});
