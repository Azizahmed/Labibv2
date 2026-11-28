/** A turn that stopped on a missing sign-in is the card "Sign in to <agent> on <computer> to continue", in either language. */
import { beforeAll, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import type { Message, Provider, Thread } from '@appubot/protocol';
import { installTranslations } from '@labib/ui/i18n';
import { machineParams } from '../../lib/i18n';
import { useStore } from '../../lib/store';
import { FailureCard } from './FailureCard';

const msg = (over: Partial<Message> = {}): Message => ({
  id: 'm2', threadId: 't1', role: 'agent', status: 'error', via: 'desktop', createdAt: 2, updatedAt: 2,
  parts: [{ type: 'system', level: 'error', text: 'Claude Code needs you to sign in on this computer to continue.', signIn: { providerId: 'claude-code' } }],
  error: 'Claude Code needs you to sign in on this computer to continue.', ...over,
} as Message);

const user: Message = { id: 'm1', threadId: 't1', role: 'user', status: 'complete', via: 'desktop', createdAt: 1, updatedAt: 1, parts: [{ type: 'text', text: 'hello' }] } as Message;

beforeAll(() => {
  installTranslations();
  addTranslations(TRANSLATIONS);
  // a server render reads the store's initial state, so the state this test draws is put there
  Object.assign(useStore.getInitialState(), {
    threads: [{ id: 't1', botId: 'b1', providerId: 'claude-code' } as Thread],
    providers: [{ id: 'claude-code', name: 'Claude Code', profile: undefined } as unknown as Provider],
    convo: { t1: { ids: ['m1', 'm2'], byId: { m1: user, m2: msg() } } },
  });
});

const draw = (m: Message) => renderToStaticMarkup(createElement(FailureCard, { msg: m, botName: 'Office manager' }));

describe('the failure card of a missing sign-in', () => {
  it('says to sign in to the agent on this computer, with a Sign in button', () => {
    setLocale('en');
    const out = draw(msg());
    expect(out).toContain(`Sign in to Claude Code on ${machineParams().thisMachine} to continue`);
    expect(out).toContain('>Sign in<');
    expect(out).not.toContain('Authentication required');
  });

  it('is the same in Arabic', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50)); // Labib's Arabic joins the table as the locale changes
    const out = draw(msg());
    expect(out).toContain(`سجّل الدخول إلى Claude Code على ${machineParams().thisMachine} للمتابعة`);
    expect(out).toContain('>تسجيل الدخول<');
    setLocale('en');
  });

  it("is also read from an older computer's own words (no mark on the note)", () => {
    setLocale('en');
    const out = draw(msg({ parts: [{ type: 'system', level: 'error', text: 'Claude Code: Authentication required' }], error: 'Claude Code: Authentication required' } as Partial<Message>));
    expect(out).toContain(`Sign in to Claude Code on ${machineParams().thisMachine} to continue`);
  });

  it('leaves other failures as they were', () => {
    setLocale('en');
    const out = draw(msg({ parts: [{ type: 'system', level: 'error', text: 'Agent crashed' }], error: 'Agent crashed' } as Partial<Message>));
    expect(out).not.toContain('Sign in to');
  });
});
