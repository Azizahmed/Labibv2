/**
 * Email through CranL's email service (`POST /email/send`; https://app.cranl.com/api/v1/openapi.json, read 2026-12-22),
 * from an address on a domain verified there. `Authorization: Bearer cranl_sk_...`, a key that may only send email.
 *
 * `Idempotency-Key`: a message asked for again (its answer never came) is the same message, not a second one. What goes
 * wrong is told without the person's address: errors end up in the log and with the job that failed.
 */
import { randomUUID } from 'node:crypto';
import type { InviteMailer, KeptMailer, KeptMessage, OtpMessage, OtpSender } from './index';

const TIMEOUT_MS = 20_000;

export interface CranlMailOptions { apiKey: string; /** "Labib <support@labib.bot>" */ from: string; baseUrl: string; fetch?: typeof fetch }

export class CranlMailer implements KeptMailer {
  readonly configured = true;
  constructor(private o: CranlMailOptions) {}

  sendKept(m: KeptMessage): Promise<void> { return this.send(m); }

  /** the sign-in code, in both languages: nobody is signed in yet, so the person's own isn't known */
  sendCode(to: string, code: string, ttlMinutes: number): Promise<void> {
    return this.send({
      key: `otp-${randomUUID()}`, to, subject: `${code} · رمز الدخول إلى لبيب · Your Labib sign-in code`,
      text: `رمز الدخول إلى لبيب: ${code}\nصالح لمدة ${ttlMinutes} دقائق ولمرة واحدة. لا تعطه لأحد. لبيب لن يطلبه منك أبدا.\nإذا لم تطلب هذا الرمز، تجاهل الرسالة.\n\nYour Labib sign-in code: ${code}\nIt works for ${ttlMinutes} minutes, once. Don't give it to anyone; Labib never asks for it.\nIf you didn't ask for it, ignore this email.\n`,
    });
  }

  private async send(m: { key: string; to: string; subject: string; text: string }): Promise<void> {
    let res: Response;
    try {
      res = await (this.o.fetch ?? fetch)(`${this.o.baseUrl.replace(/\/+$/, '')}/email/send`, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.o.apiKey}`, 'content-type': 'application/json', 'idempotency-key': m.key },
        body: JSON.stringify({ from: this.o.from, to: m.to, subject: m.subject, text: m.text }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch { throw new Error('the email service did not answer'); }
    const body = (await res.json().catch(() => null)) as { sent?: boolean; error?: { code?: unknown } } | null;
    if (res.ok && body?.sent) return;
    const code = typeof body?.error?.code === 'string' && /^[\w.-]{1,60}$/.test(body.error.code) ? ` ${body.error.code}` : '';
    throw new Error(`the email was not sent (${res.status}${code})`);
  }
}

/** `OTP_SENDER=email`: sign-in codes go by email. Team invites have no sender of their own yet, as before. */
export class EmailMessenger implements OtpSender, InviteMailer {
  constructor(private mailer: CranlMailer) {}
  async sendOtp(m: OtpMessage): Promise<void> {
    if (m.channel !== 'email') throw new Error('codes go by email only (OTP_SENDER=email)');
    await this.mailer.sendCode(m.to, m.code, m.ttlMinutes);
  }
  async sendInvite(): Promise<void> { throw new Error('no invite mailer is configured'); }
}
