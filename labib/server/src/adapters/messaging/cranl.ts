/**
 * Email through CranL's email service (`POST /email/send`; https://app.cranl.com/api/v1/openapi.json, read 2026-12-22),
 * from an address on a domain verified there. `Authorization: Bearer cranl_sk_...`, a key that may only send email.
 *
 * `Idempotency-Key`: a message asked for again (its answer never came) is the same message, not a second one. What goes
 * wrong is told without the person's address: errors end up in the log and with the job that failed.
 */
import { randomUUID } from 'node:crypto';
import { sha256hex } from '../../util';
import type { InviteMailer, InviteMessage, KeptMailer, KeptMessage, OtpMessage, OtpSender, PasswordResetMailer, ResetMessage } from './index';

const TIMEOUT_MS = 20_000;
/** a message somebody is waiting for: the apps give up on a request after 20 s, and this must answer before that */
const WAITED_MS = 12_000;

export interface CranlMailOptions { apiKey: string; /** "Labib <support@labib.bot>" */ from: string; baseUrl: string; fetch?: typeof fetch }

/**
 * A name somebody chose (a team's), as it may stand in an email to a stranger: one line, no longer than a name, nothing
 * that reorders the text around it, and nothing a mail app turns into a link (a zero-width space after the dot or colon
 * breaks "evil.com" and "https://…" without changing how they look). The emails are plain text, so there is no markup.
 */
export function mailName(name: string): string {
  const one = name.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ').trim();
  return Array.from(one).slice(0, 60).join('').replace(/([.:@])(?=\S)/g, '$1\u200b');
}

/** the same message asked for again has the same key; what it is made from (a link) can't be read out of it */
const keyOf = (kind: string, ...parts: string[]): string => `${kind}-${sha256hex(parts.join('\n')).slice(0, 40)}`;

/** Every email here is in both languages, Arabic first, but the kept computer's (its person's language is known). */
export class CranlMailer implements KeptMailer, PasswordResetMailer, InviteMailer {
  readonly configured = true;
  constructor(private o: CranlMailOptions) {}

  sendKept(m: KeptMessage): Promise<void> { return this.send(m); }

  /** the sign-in code, in both languages: nobody is signed in yet, so the person's own isn't known */
  sendCode(to: string, code: string, ttlMinutes: number): Promise<void> {
    return this.send({
      key: `otp-${randomUUID()}`, to, subject: `${code} · رمز الدخول إلى لبيب · Your Labib sign-in code`,
      text: `رمز الدخول إلى لبيب: ${code}\nيعمل مدة ${ttlMinutes} دقائق ومرة واحدة. لا تعطه لأحد، ولبيب لا يطلبه منك.\nإن لم تطلبه فتجاهل هذه الرسالة.\n\nYour Labib sign-in code: ${code}\nIt works for ${ttlMinutes} minutes, once. Don't give it to anyone; Labib never asks for it.\nIf you didn't ask for it, ignore this email.\n`,
    }, WAITED_MS);
  }

  /** the code that confirms the email of an account somebody is signed in to */
  sendVerifyCode(to: string, code: string, ttlMinutes: number): Promise<void> {
    return this.send({
      key: `verify-${randomUUID()}`, to, subject: `${code} · رمز تأكيد بريدك في لبيب · Confirm your email for Labib`,
      text: `رمز تأكيد بريدك في لبيب: ${code}\nاكتبه في صفحة حسابك في لبيب. يعمل مدة ${ttlMinutes} دقائق ومرة واحدة. لا تعطه لأحد.\nإن لم تنشئ حسابا في لبيب بهذا البريد فتجاهل هذه الرسالة.\n\nThe code to confirm your email for Labib: ${code}\nType it on your Labib account page. It works for ${ttlMinutes} minutes, once. Don't give it to anyone.\nIf you didn't make a Labib account with this email, ignore this message.\n`,
    }, WAITED_MS);
  }

  sendInvite(m: InviteMessage): Promise<void> {
    const team = mailName(m.teamName);
    return this.send({
      key: keyOf('invite', m.to, m.link), to: m.to, subject: `دعوة إلى فريق «${team}» في لبيب · Invitation to the team “${team}” on Labib`,
      text: `دعاك ${m.invitedBy} إلى الانضمام إلى فريق «${team}» في لبيب.\nللانضمام، افتح هذا الرابط وسجّل الدخول بهذا البريد نفسه:\n${m.link}\nتعمل الدعوة مدة ${m.ttlDays} يوما. إن كنت لا تعرف من دعاك فتجاهل هذه الرسالة.\n\n${m.invitedBy} invited you to join the team “${team}” on Labib.\nTo join, open this link and sign in with this same email:\n${m.link}\nThe invitation works for ${m.ttlDays} days. If you don't know who invited you, ignore this email.\n`,
    }, WAITED_MS);
  }

  sendReset(m: ResetMessage): Promise<void> {
    return this.send({
      key: keyOf('reset', m.to, m.link), to: m.to, subject: 'إعادة تعيين كلمة المرور في لبيب · Reset your Labib password',
      text: `طلب أحد تعيين كلمة مرور جديدة لحسابك في لبيب. لاختيارها، افتح هذا الرابط:\n${m.link}\nيعمل مدة ${m.ttlMinutes} دقيقة ومرة واحدة. لا تعطه لأحد.\nإن لم تطلبه فتجاهل هذه الرسالة، وتبقى كلمة مرورك كما هي.\n\nSomeone asked for a new password for your Labib account. To choose one, open this link:\n${m.link}\nIt works for ${m.ttlMinutes} minutes, once. Don't give it to anyone.\nIf it wasn't you, ignore this email and your password stays as it is.\n`,
    }, WAITED_MS);
  }

  private async send(m: { key: string; to: string; subject: string; text: string }, timeoutMs = TIMEOUT_MS): Promise<void> {
    let res: Response;
    try {
      res = await (this.o.fetch ?? fetch)(`${this.o.baseUrl.replace(/\/+$/, '')}/email/send`, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.o.apiKey}`, 'content-type': 'application/json', 'idempotency-key': m.key },
        body: JSON.stringify({ from: this.o.from, to: m.to, subject: m.subject, text: m.text }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch { throw new Error('the email service did not answer'); }
    const body = (await res.json().catch(() => null)) as { sent?: boolean; error?: { code?: unknown } } | null;
    if (res.ok && body?.sent) return;
    const code = typeof body?.error?.code === 'string' && /^[\w.-]{1,60}$/.test(body.error.code) ? ` ${body.error.code}` : '';
    throw new Error(`the email was not sent (${res.status}${code})`);
  }
}

/**
 * What goes to people when the email service is set: invites, and the code that confirms an email. The sign-in code goes
 * the same way with `OTP_SENDER=email`; otherwise `signIn` has it (the dev one, or the one that refuses).
 */
export class EmailMessenger implements OtpSender, InviteMailer {
  constructor(private mailer: CranlMailer, private signIn?: OtpSender) {}
  async sendOtp(m: OtpMessage): Promise<void> {
    if (m.purpose !== 'verify' && this.signIn) return this.signIn.sendOtp(m);
    if (m.channel !== 'email') throw new Error('codes go by email only (OTP_SENDER=email)');
    await (m.purpose === 'verify' ? this.mailer.sendVerifyCode(m.to, m.code, m.ttlMinutes) : this.mailer.sendCode(m.to, m.code, m.ttlMinutes));
  }
  sendInvite(m: InviteMessage): Promise<void> { return this.mailer.sendInvite(m); }
}
