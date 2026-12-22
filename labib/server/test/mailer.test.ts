import { describe, expect, it } from 'vitest';
import { CranlMailer } from '../src/adapters/messaging/cranl';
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
