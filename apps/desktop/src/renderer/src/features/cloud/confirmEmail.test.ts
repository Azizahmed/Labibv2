// @vitest-environment happy-dom
/**
 * LABIB: confirming the account's email in the window: what shows for each server (an older one, one that can't send),
 * the form from "Send me a code" to verified, the notice's "Not now", and a refusal that leads here. Both languages.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { CloudAccount, CloudAccountView } from '@appubot/protocol';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { installTranslations } from '@labib/ui/i18n';

const calls: { method: string; params: unknown }[] = [];
let answers: Record<string, (p: never) => unknown> = {};
vi.mock('../../lib/gateway', async (orig) => {
  const real = await orig<typeof import('../../lib/gateway')>();
  return { ...real, localGateway: () => ({ call: async (method: string, params: unknown) => { calls.push({ method, params }); return answers[method]!(params as never); }, onAny: () => () => undefined }) };
});

const { GatewayError } = await import('../../lib/gateway');
const { dismissToast, getState, ui } = await import('../../lib/store');
const { toastCallError } = await import('../../lib/actions');
const { buyCloud, useCloud } = await import('./cloudAccount');
const { codeDigits, emailStatus, useCodeWait } = await import('./emailAsk');
const { ConfirmEmailDialog, ConfirmEmailForm, EmailNotice } = await import('./ConfirmEmail');

const account = (more: Partial<CloudAccount> = {}): CloudAccount => ({ id: 'acc_1', email: 'sara@example.com', createdAt: 1, signupsOpen: true, ...more });
const show = (a: CloudAccount | undefined) => useCloud.setState({ view: { signedIn: !!a, paired: false, ...(a ? { account: a } : {}) } as CloudAccountView, supported: true, busy: {} });
const unverified = (more: Partial<NonNullable<CloudAccount['confirmEmail']>> = {}) => account({ emailVerified: false, confirmEmail: { password: false, ...more } });
const toasts = () => getState().toasts;
const notice = () => toasts().find((t) => t.id === 'confirm-email');

let root: Root;
let host: HTMLDivElement;
const draw = (el: ReactElement) => act(async () => { root.render(el); });
const words = () => (document.body.textContent ?? '').replace(/[\u2068\u2069]/g, '');
const button = (label: string | RegExp) => [...document.querySelectorAll('button')].find((b) => (typeof label === 'string' ? b.textContent === label : label.test(b.textContent ?? '')))!;
const press = (label: string | RegExp) => act(async () => { button(label).click(); });
const type = (sel: string, value: string) => act(async () => {
  const el = document.querySelector<HTMLInputElement>(sel)!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const CODE = 'input[autocomplete="one-time-code"]';

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  installTranslations(); addTranslations(TRANSLATIONS); setLocale('en');
  calls.length = 0;
  answers = {};
  useCodeWait.setState({ until: 0 });
  for (const t of toasts()) dismissToast(t.id);
  ui.closeModal();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => { root.unmount(); }); document.body.replaceChildren(); vi.useRealTimers(); });

describe('what an account says of its email', () => {
  it('is said when the server says it, and only as far as something can be done', () => {
    expect(emailStatus(account({ emailVerified: true }))).toBe('verified');
    expect(emailStatus(unverified())).toBe('unverified');
    // a server that can't send a code, and one from before any of it: nothing at all
    expect(emailStatus(account({ emailVerified: false }))).toBeNull();
    expect(emailStatus(account())).toBeNull();
    expect(emailStatus(undefined)).toBeNull();
  });

  it('draws no form, no dialog and no notice for those', async () => {
    for (const a of [undefined, account(), account({ emailVerified: false }), account({ emailVerified: true })]) {
      show(a);
      await draw(createElement('div', null, createElement(ConfirmEmailForm), createElement(EmailNotice), createElement(ConfirmEmailDialog, { open: true, onClose: () => undefined })));
      expect(document.querySelectorAll('button, input')).toHaveLength(0);
      expect(notice()).toBeUndefined();
    }
  });
});

describe('the form', () => {
  it('sends a code, counts down to another, tells a wrong and an old code apart, and is done at once when it’s right', async () => {
    show(unverified());
    await draw(createElement(ConfirmEmailForm));
    expect(words()).toContain('We’ll send a 6-digit code to sara@example.com.');
    answers['cloudAccount.emailCode'] = () => ({ state: 'sent', wait: 30 });
    await press('Send me a code');
    expect(button(/^Another code in (30|29) s$/).disabled).toBe(true);
    expect(button('Verify').disabled).toBe(true);
    // pasted in Arabic digits, with a space
    await type(CODE, '١٢٣ ٤٥٦');
    expect(document.querySelector<HTMLInputElement>(CODE)!.value).toBe('123456');
    for (const [state, line] of [['code', 'That code isn’t right.'], ['expired', 'That code has expired.'], ['wait', 'Too many tries.']] as const) {
      answers['cloudAccount.confirmEmail'] = () => ({ state });
      await press('Verify');
      expect(document.querySelector('[role="alert"]')?.textContent).toContain(line);
    }
    answers['cloudAccount.confirmEmail'] = () => ({ state: 'verified' });
    await press('Verify');
    expect(calls.at(-1)).toEqual({ method: 'cloudAccount.confirmEmail', params: { code: '123456' } });
    expect(emailStatus(useCloud.getState().view?.account)).toBe('verified');
    expect(document.querySelectorAll('button, input')).toHaveLength(0);
    expect(toasts().some((t) => t.title === 'Your email is verified' && t.level === 'success')).toBe(true);
  });

  it('starts at the code when the sign-up sent one already, and asks for the password of an account that has one', async () => {
    show(unverified({ password: true, codeUntil: Date.now() + 60_000 }));
    await draw(createElement(ConfirmEmailForm));
    await type(CODE, '123456');
    expect(button('Verify').disabled).toBe(true);
    await type('input[type="password"]', 'nope');
    answers['cloudAccount.confirmEmail'] = () => ({ state: 'password' });
    await press('Verify');
    expect(words()).toContain('That isn’t this account’s password.');
    expect(document.querySelector('input[type="password"]')!.getAttribute('aria-invalid')).toBe('true');
    expect(calls.at(-1)!.params).toEqual({ code: '123456', password: 'nope' });
  });

  it('says when mail can’t reach the address, and a failure in its own words, in Arabic', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50)); // the Arabic words load
    show(unverified());
    await draw(createElement(ConfirmEmailForm));
    answers['cloudAccount.emailCode'] = () => ({ state: 'undeliverable' });
    await press('أرسل لي رمزا');
    expect(words()).toContain('لا يمكن إيصال رسائلنا إلى هذا البريد. تأكّد من صحته، أو راسلنا على support@labib.bot.');
    answers['cloudAccount.emailCode'] = () => { throw new GatewayError('cloud_unreachable', 'fetch failed'); };
    await press('أرسل لي رمزا');
    expect(document.querySelector('[role="alert"]')!.textContent).toMatch(/^تعذّر الوصول/);
    expect(document.querySelector(CODE)).toBeNull();
  });

  it('takes a code in Arabic or Persian digits, six at most', () => {
    expect(codeDigits(' ۱۲۳-۴۵۶ ')).toBe('123456');
    expect(codeDigits('1234567')).toBe('123456');
  });
});

describe('the notice outside Settings', () => {
  it('stays until answered, opens the dialog, and "Not now" keeps it quiet for the session', async () => {
    show(unverified());
    await draw(createElement(EmailNotice));
    expect(notice()).toMatchObject({ sticky: true, level: 'info', title: 'Verify your email' });
    // Settings › Account has the form itself: the card stands aside, and comes back after
    await act(async () => ui.openSettings('account'));
    expect(notice()).toBeUndefined();
    await act(async () => ui.closeSettings());
    expect(notice()).toBeDefined();
    expect(getState().modal).toBeNull();
    await act(async () => { notice()!.actions!.find((a) => a.primary)!.onClick(); });
    expect(getState().modal).toEqual({ kind: 'confirm-email' });
    expect(notice()).toBeUndefined();
    await act(async () => ui.closeModal());
    // the view read again: still quiet
    await act(async () => show(unverified({ codeUntil: 5 })));
    expect(notice()).toBeUndefined();
    // another account: asked once more, and gone by itself once confirmed elsewhere
    await act(async () => show({ ...unverified(), id: 'acc_2' }));
    expect(notice()).toBeDefined();
    await act(async () => show(account({ id: 'acc_2', emailVerified: true })));
    expect(notice()).toBeUndefined();
  });

  it('the dialog closes by itself once the email is confirmed', async () => {
    show(unverified());
    const close = vi.fn();
    await draw(createElement(ConfirmEmailDialog, { open: true, onClose: close }));
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    await act(async () => show(account({ emailVerified: true })));
    expect(close).toHaveBeenCalled();
  });
});

describe('a refusal for an unconfirmed email', () => {
  const refused = () => { throw new GatewayError('email_unverified', 'Verify your email first, from Settings › Account in the Labib app or from your account page on the web.'); };

  it('leads to the code from its notice: buying a plan, and any other call', async () => {
    show(unverified());
    answers['cloudAccount.checkout'] = refused;
    await buyCloud('starter', 'monthly');
    const t = toasts().find((x) => x.level === 'error')!;
    expect(t.body).toContain('Verify your email first');
    t.actions!.find((a) => a.primary)!.onClick();
    expect(getState().modal).toEqual({ kind: 'confirm-email' });
    ui.closeModal();
    try { refused(); } catch (e) { toastCallError(e, 'No payment page'); }
    expect(toasts().find((x) => x.title === 'No payment page')!.actions).toHaveLength(1);
  });

  it('has no dead button where the code can’t be sent, nor on another refusal', async () => {
    show(account({ emailVerified: false }));
    try { refused(); } catch (e) { toastCallError(e, 'No code here'); }
    expect(toasts().find((x) => x.title === 'No code here')!.actions).toBeUndefined();
    show(unverified());
    toastCallError(new GatewayError('on_hold', 'Your payment is on hold.'), 'On hold');
    expect(toasts().find((x) => x.title === 'On hold')!.actions).toBeUndefined();
  });
});
