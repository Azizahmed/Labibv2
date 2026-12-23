import { describe, expect, it } from 'vitest';
import { DevMessenger } from '../src/adapters/messaging';
import { CranlMailer, EmailMessenger, mailName } from '../src/adapters/messaging/cranl';
import { build } from '../src/build';
import { loadConfig } from '../src/config';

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
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ from: 'Labib <support@labib.bot>', to: MSG.to, subject: MSG.subject, text: MSG.text });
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

describe('the settings', () => {
  const env = { MEMORY_DB: '1' };
  it('no key: nothing is sent', () => { expect(loadConfig(env).email).toBeNull(); });
  it('a key: from support, by Labib’s name', () => {
    expect(loadConfig({ ...env, EMAIL_API_KEY: 'cranl_sk_x' }).email).toEqual({ apiKey: 'cranl_sk_x', from: 'Labib <support@labib.bot>', baseUrl: 'https://app.cranl.com/api/v1' });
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

  it('the server wires them by EMAIL_API_KEY alone', async () => {
    const wire = async (env: Record<string, string>) => { const b = await build(loadConfig({ MEMORY_DB: '1', SERVER_SECRET: 's'.repeat(40), ...env }), { log: () => undefined }); await b.close(); return b.ctx; };
    const off = await wire({});
    expect([off.resetMailer.configured, off.keptMailer.configured, off.messenger instanceof DevMessenger]).toEqual([false, false, true]);
    const on = await wire({ EMAIL_API_KEY: 'k' });
    expect([on.resetMailer.configured, on.keptMailer.configured, on.messenger instanceof EmailMessenger, on.config.verifyByCode]).toEqual([true, true, true, true]);
  });
});
