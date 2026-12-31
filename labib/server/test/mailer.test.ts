import { describe, expect, it } from 'vitest';
import { DevMessenger } from '../src/adapters/messaging';
import { CranlMailer } from '../src/adapters/messaging/cranl';
import { BackedMailer, EmailMessenger, mailName } from '../src/adapters/messaging/mailer';
import { SndrMailer } from '../src/adapters/messaging/sndr';
import { build } from '../src/build';
import { loadConfig } from '../src/config';
import { isRefusal } from '../src/errors';

const MSG = { key: 'kept:cmp_1:1800:30', to: 'sara@example.com', locale: 'ar' as const, subject: 'وكلاؤك وملفاتك', text: 'نحفظ كل شيء' };

function mailer(answer: () => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const m = new CranlMailer({
    apiKey: 'cranl_sk_test', from: 'Labib <support@labib.bot>', baseUrl: 'https://cranl.test/api/v1/',
    fetch: (async (url: string, init: RequestInit) => { calls.push({ url, init }); return answer(); }) as unknown as typeof fetch,
  });
  return { m, calls };
}

describe('email through CranL', () => {
  it('sends one message from the address set, with the key that makes a retry the same message', async () => {
    const { m, calls } = mailer(() => Response.json({ sent: true, email: { id: 'em_1' } }));
    expect(m.configured).toBe(true);
    await m.sendKept(MSG);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://cranl.test/api/v1/email/send');
    const headers = new Headers(calls[0]!.init.headers);
    expect(headers.get('authorization')).toBe('Bearer cranl_sk_test');
    expect(headers.get('idempotency-key')).toBe(MSG.key);
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ from: 'Labib <support@labib.bot>', to: MSG.to, subject: MSG.subject, text: expect.stringMatching(/^نحفظ كل شيء\n/), html: expect.stringMatching(/^<!doctype html>.*نحفظ كل شيء/s) });
  });

  it('a refusal is an error, so the message is tried again; it names neither the person nor the key', async () => {
    const { m } = mailer(() => Response.json({ error: { code: 'domain_not_verified', message: `can't send to ${MSG.to}` } }, { status: 422 }));
    const e = await m.sendKept(MSG).then(() => null, (x: Error) => x);
    expect(e?.message).toBe('the email was not sent (422 domain_not_verified)');
  });

  it('an answer that says it wasn’t sent is an error too', async () => {
    const { m } = mailer(() => Response.json({ sent: false }));
    await expect(m.sendKept(MSG)).rejects.toThrow('the email was not sent (200)');
  });

  it('no answer at all: an error without the address it was going to', async () => {
    const { m } = mailer(() => { throw new TypeError(`fetch failed for ${MSG.to}`); });
    const e = await m.sendKept(MSG).then(() => null, (x: Error) => x);
    expect(e?.message).toBe('the email service did not answer');
  });
});

describe('email through SNDR', () => {
  const sndr = (answer: () => Response | Promise<Response>) => {
    const calls: { url: string; init: RequestInit }[] = [];
    const m = new SndrMailer({
      apiKey: 'sndr_test', from: 'Labib <support@labib.bot>', baseUrl: 'https://sndr.test/v1/',
      fetch: (async (url: string, init: RequestInit) => { calls.push({ url, init }); return answer(); }) as unknown as typeof fetch,
    });
    return { m, calls };
  };
  const queued = () => Response.json({ id: 'eml_1', status: 'queued', to: [MSG.to] }, { status: 202 });
  const refused = (status: number, code: string) => async () => {
    const { m } = sndr(() => Response.json({ error: { code, message: `${MSG.to} can't get it`, request_id: 'req_1' } }, { status }));
    return (await m.sendKept(MSG).then(() => null, (x: Error) => x))!;
  };

  it('sends one message to one person, as a list, and takes 202 for a yes', async () => {
    const { m, calls } = sndr(queued);
    await m.sendKept(MSG);
    expect(calls.map((c) => c.url)).toEqual(['https://sndr.test/v1/send']);
    const headers = new Headers(calls[0]!.init.headers);
    expect([headers.get('authorization'), headers.get('idempotency-key')]).toEqual(['Bearer sndr_test', MSG.key]);
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ from: 'Labib <support@labib.bot>', to: [MSG.to], subject: MSG.subject, text: expect.stringMatching(/^نحفظ كل شيء\n/), html: expect.stringMatching(/^<!doctype html>.*نحفظ كل شيء/s) });
  });

  it('any other yes isn’t one, and no answer is worth another try', async () => {
    await expect(sndr(() => Response.json({ sent: true })).m.sendKept(MSG)).rejects.toThrow('the email was not sent (200)');
    const e = await sndr(() => { throw new TypeError(`fetch failed for ${MSG.to}`); }).m.sendKept(MSG).then(() => null, (x: Error) => x);
    expect([e?.message, isRefusal(e)]).toEqual(['the email service did not answer', false]);
  });

  it.each([[429, 'rate_limited'], [429, 'send_velocity'], [500, 'server_error'], [503, 'sends_frozen']])('%i %s is tried again', async (status, code) => {
    const e = await refused(status, code)();
    expect([e.message, isRefusal(e)]).toEqual([`the email was not sent (${status} ${code})`, false]);
  });

  it.each([[400, 'invalid_request'], [400, 'suppressed'], [401, 'unauthenticated'], [403, 'domain_not_verified'], [422, 'validation_failed']])('%i %s is not, and the log names nobody', async (status, code) => {
    const e = await refused(status, code)();
    expect([e.message, isRefusal(e), (e as { suppressed?: boolean }).suppressed]).toEqual([`the email was not sent (${status} ${code})`, true, code === 'suppressed']);
  });

  it('the month’s emails used up is an alert in the log', async () => {
    const e = await refused(402, 'quota_exceeded')();
    expect(e.message).toMatch(/^ALERT: SNDR's emails for this month are used up.*\(402 quota_exceeded\)$/);
    expect(isRefusal(e)).toBe(true);
  });
});

describe('the settings', () => {
  const env = { MEMORY_DB: '1' };
  it('no key: nothing is sent', () => { expect(loadConfig(env).email).toBeNull(); });
  it('a key: from support, by Labib’s name', () => {
    expect(loadConfig({ ...env, EMAIL_API_KEY: 'cranl_sk_x' }).email).toEqual({ service: 'cranl', apiKey: 'cranl_sk_x', from: 'Labib <support@labib.bot>', baseUrl: 'https://app.cranl.com/api/v1' });
  });
  it('SNDR’s key: all email goes there, also beside CranL’s', () => {
    const sndr = { service: 'sndr', apiKey: 's', from: 'Labib <support@labib.bot>', baseUrl: 'https://api.sndr.sh/v1' };
    expect(loadConfig({ ...env, SNDR_API_KEY: 's' }).email).toEqual(sndr);
    expect(loadConfig({ ...env, SNDR_API_KEY: 's', EMAIL_API_KEY: 'c' }).email).toEqual(sndr);
    expect(loadConfig({ ...env, SNDR_API_KEY: 's', OTP_SENDER: 'email' })).toMatchObject({ otpSignIn: true, verifyByCode: true });
    expect(() => loadConfig({ ...env, OTP_SENDER: 'email' })).toThrow(/SNDR_API_KEY or EMAIL_API_KEY/);
  });
  it('a code to confirm an email is offered only where it can arrive: not by the log of a hosted test server', () => {
    const can = (PUBLIC_URL: string, more = {}) => loadConfig({ ...env, PUBLIC_URL, ...more }).verifyByCode;
    expect([can('http://localhost:8080'), can('https://api.test'), can('https://run.labib.bot'), can('https://run.labib.bot', { SNDR_API_KEY: 's' })]).toEqual([true, true, false, true]);
  });
});

describe('invites, password resets and codes', () => {
  const sent = (calls: { init: RequestInit }[], i = 0) => ({ ...(JSON.parse(String(calls[i]!.init.body)) as { to: string; subject: string; text: string }), key: new Headers(calls[i]!.init.headers).get('idempotency-key')! });
  const ok = () => Response.json({ sent: true });
  const INVITE = { to: 'bob@acme.test', teamName: 'Acme', invitedBy: 'alice@acme.test', link: 'https://run.labib.bot/invite?token=invtok_1', ttlDays: 14 };

  it('an invite says who, which team and where, in both languages; the same one has the same key, a resent one its own', async () => {
    const { m, calls } = mailer(ok);
    await m.sendInvite(INVITE);
    await m.sendInvite(INVITE);
    await m.sendInvite({ ...INVITE, link: 'https://run.labib.bot/invite?token=invtok_2' });
    const [a, b, c] = [sent(calls, 0), sent(calls, 1), sent(calls, 2)];
    expect(a.to).toBe('bob@acme.test');
    expect(a.subject).toBe('دعوة إلى فريق «Acme» في لبيب · Invitation to the team “Acme” on Labib');
    expect(a.text).toContain('دعاك alice@acme.test إلى الانضمام إلى فريق «Acme»');
    expect(a.text).toContain('alice@acme.test invited you to join the team “Acme”');
    expect(a.text.split(INVITE.link)).toHaveLength(3);
    expect(b.key).toBe(a.key);
    expect(c.key).not.toBe(a.key);
    expect(a.key).not.toContain('invtok');
  });

  it('a team’s name can’t carry a link, more lines or a flipped direction into a stranger’s mailbox', () => {
    expect(mailName('Acme')).toBe('Acme');
    expect(mailName('فريق المبيعات')).toBe('فريق المبيعات');
    expect(mailName('Win\r\nBcc: x\u202egnp')).toBe('Win Bcc: x gnp');
    const link = mailName('go to https://evil.com now');
    expect(link).not.toMatch(/https:\/\/|evil\.com/);
    expect(link.replace(/\u200b/g, '')).toBe('go to https://evil.com now');
    expect(mailName('x'.repeat(500))).toHaveLength(60);
  });

  it('a reset link and a confirming code go out in both languages', async () => {
    const { m, calls } = mailer(ok);
    await m.sendReset({ to: 'bob@acme.test', link: 'https://run.labib.bot/reset-password?t=abc', ttlMinutes: 30 });
    await new EmailMessenger(m).sendOtp({ channel: 'email', to: 'bob@acme.test', code: '123456', ttlMinutes: 10, purpose: 'verify' });
    expect(sent(calls, 0)).toMatchObject({ subject: 'إعادة تعيين كلمة المرور في لبيب · Reset your Labib password' });
    expect(sent(calls, 0).text.split('https://run.labib.bot/reset-password?t=abc')).toHaveLength(3);
    expect(sent(calls, 1).subject).toBe('123456 · رمز تأكيد بريدك في لبيب · Confirm your email for Labib');
    // where to type it: the apps take it too
    expect(sent(calls, 1).text).toContain('اكتبه في تطبيق لبيب (الإعدادات › الحساب) أو في صفحة الحساب على الويب');
    expect(sent(calls, 1).text).toContain('Type it in the Labib app (Settings › Account) or on your account page on the web');
  });

  it('a code goes in the language of the page that asked for it, and only in that one', async () => {
    const { m, calls } = mailer(ok);
    const otp = new EmailMessenger(m);
    await otp.sendOtp({ channel: 'email', to: 'bob@acme.test', code: '123456', ttlMinutes: 10, locale: 'ar' });
    await otp.sendOtp({ channel: 'email', to: 'bob@acme.test', code: '123456', ttlMinutes: 10, purpose: 'verify', locale: 'en' });
    expect([sent(calls, 0).subject, sent(calls, 1).subject]).toEqual(['123456 · رمز الدخول إلى لبيب', '123456 · Confirm your email for Labib']);
    expect(sent(calls, 0).text).not.toContain('sign-in code');
    expect(sent(calls, 1).text).not.toMatch(/[\u0600-\u06ff]/);
  });

  it('with the key set, invites and confirming codes are real while sign-in codes stay in the development log', async () => {
    const { m, calls } = mailer(ok);
    const dev = new DevMessenger(() => undefined);
    const both = new EmailMessenger(m, dev);
    await both.sendOtp({ channel: 'email', to: 'a@b.co', code: '111111', ttlMinutes: 10 });
    expect([dev.otps.length, calls.length]).toEqual([1, 0]);
    await both.sendOtp({ channel: 'email', to: 'a@b.co', code: '222222', ttlMinutes: 10, purpose: 'verify' });
    await both.sendInvite(INVITE);
    expect([dev.otps.length, dev.invites.length, calls.length]).toEqual([1, 0, 2]);
  });

  it('the server wires them by an email key alone, SNDR’s first', async () => {
    const wire = async (env: Record<string, string>) => { const b = await build(loadConfig({ MEMORY_DB: '1', SERVER_SECRET: 's'.repeat(40), ...env }), { log: () => undefined }); await b.close(); return b.ctx; };
    const off = await wire({});
    expect([off.resetMailer.configured, off.keptMailer.configured, off.messenger instanceof DevMessenger]).toEqual([false, false, true]);
    const on = await wire({ EMAIL_API_KEY: 'k' });
    expect([on.resetMailer.configured, on.keptMailer.configured, on.messenger instanceof EmailMessenger, on.config.verifyByCode]).toEqual([true, true, true, true]);
    expect(on.keptMailer).toBeInstanceOf(CranlMailer);
    const both = await wire({ SNDR_API_KEY: 's', EMAIL_API_KEY: 'k' });
    expect(both.keptMailer).toBeInstanceOf(BackedMailer);
    expect(both.messenger).toBeInstanceOf(EmailMessenger);
  });
});
