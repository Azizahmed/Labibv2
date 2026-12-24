import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { installTranslations } from '../src/i18n';
import { SignInCard, timeLeft, type SignInItem } from '../src/signIn';
import { SIGN_IN_AR, SIGN_IN_EN } from '../src/signIn/strings';

const item: SignInItem = { id: 'r1', kind: 'sign-in', code: '012345', device: { name: 'Chrome on Windows', platform: 'web', browser: 'Chrome 146', os: 'Windows 11' }, createdAt: 0, expiresAt: 100_000 };
const html = (o: Partial<Parameters<typeof SignInCard>[0]> = {}) => renderToStaticMarkup(createElement(SignInCard, { item, now: 0, busy: false, failed: null, onAnswer: () => undefined, onClose: () => undefined, ...o }));

describe('a browser asking to sign in, on the window', () => {
  beforeAll(() => { installTranslations(); });
  afterAll(() => { setLocale('en'); });

  it('names the browser, shows its code, and puts the first focus on Refuse', () => {
    setLocale('en');
    const h = html();
    expect(h).toContain('Chrome on Windows wants to sign in');
    expect(h).toContain('012 345');
    expect(h).toMatch(/autofocus=""[^>]*>Refuse/i);
    expect(h).toContain('Ends in 1:40');
  });
  it('offers no answer once it ended', () => {
    for (const h of [html({ now: 100_001 }), html({ failed: 'gone' })]) {
      expect(h).toContain('This request has ended');
      expect(h).not.toContain('Approve</button>');
    }
    expect(html({ failed: 'failed' })).toContain('Approve</button>');
  });
  it('reads in Arabic, with the same strings in both', async () => {
    addTranslations(TRANSLATIONS);
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    expect(html()).toContain('Chrome on Windows يريد الدخول إلى حسابك');
    expect(Object.keys(SIGN_IN_AR).sort()).toEqual(Object.keys(SIGN_IN_EN).sort());
  });
  it('counts down', () => { expect([timeLeft(125_000, 0), timeLeft(1, 0), timeLeft(0, 1)]).toEqual(['2:05', '0:01', '']); });
});
