/**
 * The emails Labib sends, whichever service carries them (sndr.ts, cranl.ts): their words, one recipient each, as HTML and
 * plain text in one look (template.ts), and what a service's refusal means. What goes wrong is told without the person's
 * address: errors end up in the log and with the job that failed, and a service's own message can hold the address, so only
 * its code is kept.
 *
 * `key` is the email's `Idempotency-Key`: a message asked for again (its answer never came) is the same message, not a
 * second one.
 */
import { randomUUID } from 'node:crypto';
import { sha256hex } from '../../util';
import { bodyText, mailBodies, mailName, named, namedAddress, subjectLine, textDoc, type MailBlock, type MailDoc, type MailLang, type MailLook } from './template';
import type { InviteMailer, InviteMessage, KeptMailer, KeptMessage, OtpMessage, OtpSender, PasswordResetMailer, ResetMessage } from './index';

export { mailName } from './template';

export const MAIL_TIMEOUT_MS = 20_000;
/** a message somebody is waiting for: the apps give up on a request after 20 s, and this must answer before that */
const WAITED_MS = 12_000;

export interface MailOptions extends MailLook { apiKey: string; /** "Labib <support@labib.bot>" */ from: string; baseUrl: string; fetch?: typeof fetch }
export interface Mail { key: string; to: string; subject: string; text: string; html: string }

/** An email that didn't go. `refused`: another try won't change it (errors.ts `isRefusal`: a job gives up at once) */
export class MailError extends Error {
  constructor(message: string, readonly refused = false, /** mail to this address came back before: the service won't try it */ readonly suppressed = false) {
    super(message);
    this.name = 'MailError';
  }
}
/** a service's error code, if it reads like one: nothing else of its answer is kept */
export const errorCode = (body: unknown): string => {
  const code = (body as { error?: { code?: unknown } } | null)?.error?.code;
  return typeof code === 'string' && /^[\w.-]{1,60}$/.test(code) ? code : '';
};

/** the POST every service takes; no answer in time is a `MailError` worth another try */
export async function postMail(o: MailOptions, path: string, key: string, body: unknown, timeoutMs: number): Promise<{ status: number; ok: boolean; body: unknown }> {
  let res: Response;
  try {
    res = await (o.fetch ?? fetch)(`${o.baseUrl.replace(/\/+$/, '')}${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${o.apiKey}`, 'content-type': 'application/json', 'idempotency-key': key },
      body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
    });
  } catch { throw new MailError('the email service did not answer'); }
  return { status: res.status, ok: res.ok, body: await res.json().catch(() => null) };
}

/** the same message asked for again has the same key; what it is made from (a link) can't be read out of it */
const keyOf = (kind: string, ...parts: string[]): string => `${kind}-${sha256hex(parts.join('\n')).slice(0, 40)}`;

/** a code's email in the language of the page that asked for it, or in both, Arabic first, when that isn't known (an older app) */
const inLocale = (locale: 'ar' | 'en' | undefined, doc: Omit<MailDoc, 'preview'> & { preview: Record<MailLang, string> }): MailDoc => ({
  ...doc,
  parts: locale ? doc.parts.filter((p) => p.lang === locale) : doc.parts,
  preview: locale ? doc.preview[locale] : `${doc.preview.ar} · ${doc.preview.en}`,
});
const codeSubject = (code: string, locale: 'ar' | 'en' | undefined, s: Record<MailLang, string>): string => `${code} · ${locale ? s[locale] : `${s.ar} · ${s.en}`}`;

/** Every email here is in both languages, Arabic first, but a code's (above) and the kept computer's (its person's language is known). */
export abstract class Mailer implements KeptMailer, PasswordResetMailer, InviteMailer {
  readonly configured = true;
  constructor(private look: MailLook = {}) {}
  /** hand one email to the service; anything but its yes throws a `MailError` */
  protected abstract send(m: Mail, timeoutMs?: number): Promise<void>;
  /** the same, for a mailer that stands before this one (`BackedMailer`) */
  deliver(m: Mail, timeoutMs?: number): Promise<void> { return this.send(m, timeoutMs); }

  private go(key: string, to: string, subject: string, doc: MailDoc, timeoutMs?: number, text = bodyText(doc)): Promise<void> {
    const line = subjectLine(subject);
    return this.send({ key, to, subject: line, ...mailBodies(doc, line, this.look, text) }, timeoutMs);
  }

  async sendKept(m: KeptMessage): Promise<void> {
    await this.go(m.key, m.to, m.subject, m.doc ?? textDoc(m.subject, m.text, m.locale ?? 'ar'), undefined, m.text);
  }

  /** the sign-in code. Nobody is signed in yet: the language is the page's that asked */
  async sendCode(to: string, code: string, ttlMinutes: number, locale?: 'ar' | 'en'): Promise<void> {
    await this.go(`otp-${randomUUID()}`, to, codeSubject(code, locale, { ar: 'رمز الدخول إلى لبيب', en: 'Your Labib sign-in code' }), inLocale(locale, {
      code, preview: { ar: `يعمل مرة واحدة خلال ${ttlMinutes} دقائق`, en: `Works once, for ${ttlMinutes} minutes` },
      parts: [
        { lang: 'ar', heading: 'رمز الدخول إلى لبيب', blocks: [
          { p: `يعمل مرة واحدة خلال ${ttlMinutes} دقائق. لا تعطه لأحد، فلبيب لن يطلبه منك.` },
          { note: 'إذا لم تطلبه فتجاهل هذه الرسالة.' },
        ] },
        { lang: 'en', heading: 'Your Labib sign-in code', blocks: [
          { p: `It works once, for ${ttlMinutes} minutes. Don’t give it to anyone. Labib will never ask you for it.` },
          { note: 'If you didn’t ask for it, ignore this email.' },
        ] },
      ],
      why: { ar: 'وصلتك هذه الرسالة لأن أحدا طلب رمز دخول بهذا البريد.', en: 'You got this because someone asked for a sign-in code with this email.' },
    }), WAITED_MS);
  }

  /** the code that confirms the email of an account somebody is signed in to */
  async sendVerifyCode(to: string, code: string, ttlMinutes: number, locale?: 'ar' | 'en'): Promise<void> {
    await this.go(`verify-${randomUUID()}`, to, codeSubject(code, locale, { ar: 'رمز تأكيد بريدك في لبيب', en: 'Confirm your email for Labib' }), inLocale(locale, {
      code, preview: { ar: `يعمل مرة واحدة خلال ${ttlMinutes} دقائق`, en: `Works once, for ${ttlMinutes} minutes` },
      parts: [
        { lang: 'ar', heading: 'رمز تأكيد بريدك في لبيب', blocks: [
          { p: `اكتبه في تطبيق لبيب (الإعدادات › الحساب) أو في صفحة الحساب على الويب. يعمل مرة واحدة خلال ${ttlMinutes} دقائق. لا تعطه لأحد.` },
          { note: 'إذا لم تنشئ حسابا في لبيب بهذا البريد فتجاهل هذه الرسالة.' },
        ] },
        { lang: 'en', heading: 'The code to confirm your email for Labib', blocks: [
          { p: `Type it in the Labib app (Settings › Account) or on your account page on the web. It works once, for ${ttlMinutes} minutes. Don’t give it to anyone.` },
          { note: 'If you didn’t make a Labib account with this email, ignore this message.' },
        ] },
      ],
      why: { ar: 'وصلتك هذه الرسالة لأن حسابا في لبيب يستخدم هذا البريد.', en: 'You got this because a Labib account uses this email.' },
    }), WAITED_MS);
  }

  async sendInvite(m: InviteMessage): Promise<void> {
    const plain = mailName(m.teamName);
    const [team, by] = [named(m.teamName), namedAddress(m.invitedBy)];
    await this.go(keyOf('invite', m.to, m.link), m.to, `دعوة إلى فريق «${plain}» في لبيب · Invitation to the team “${plain}” on Labib`, {
      preview: `دعاك ${by} · ${by} invited you`,
      parts: [
        { lang: 'ar', heading: 'دعوة إلى فريق في لبيب', blocks: [
          { p: `دعاك ${by} إلى الانضمام إلى فريق «${team}» في لبيب.` },
          { p: 'للانضمام، افتح الدعوة وسجّل الدخول بهذا البريد نفسه.' },
          { link: { label: 'فتح الدعوة', href: m.link } },
          { note: `تعمل الدعوة مدة ${m.ttlDays} يوما. إذا كنت لا تعرف من دعاك فتجاهل هذه الرسالة.` },
        ] },
        { lang: 'en', heading: 'Invitation to a team on Labib', blocks: [
          { p: `${by} invited you to join the team “${team}” on Labib.` },
          { p: 'To join, open the invitation and sign in with this same email.' },
          { link: { label: 'Open the invitation', href: m.link } },
          { note: `The invitation works for ${m.ttlDays} days. If you don’t know who invited you, ignore this email.` },
        ] },
      ],
      why: { ar: 'وصلتك هذه الرسالة لأن مشرفا على فريق في لبيب دعا هذا البريد.', en: 'You got this because a team’s admin on Labib invited this email.' },
    }, WAITED_MS);
  }

  async sendReset(m: ResetMessage): Promise<void> {
    const link = (label: string): MailBlock => ({ link: { label, href: m.link } });
    await this.go(keyOf('reset', m.to, m.link), m.to, 'إعادة تعيين كلمة المرور في لبيب · Reset your Labib password', {
      preview: `يعمل الرابط مرة واحدة خلال ${m.ttlMinutes} دقيقة · The link works once, for ${m.ttlMinutes} minutes`,
      parts: [
        { lang: 'ar', heading: 'كلمة مرور جديدة', blocks: [
          { p: 'وصل طلب لتعيين كلمة مرور جديدة لحسابك في لبيب.' },
          link('اختيار كلمة مرور جديدة'),
          { p: `يعمل الرابط مرة واحدة خلال ${m.ttlMinutes} دقيقة. لا تعطه لأحد.` },
          { note: 'إذا لم تطلبه فتجاهل هذه الرسالة، وتبقى كلمة مرورك كما هي.' },
        ] },
        { lang: 'en', heading: 'A new password', blocks: [
          { p: 'Someone asked for a new password for your Labib account.' },
          link('Choose a new password'),
          { p: `The link works once, for ${m.ttlMinutes} minutes. Don’t give it to anyone.` },
          { note: 'If it wasn’t you, ignore this email and your password stays as it is.' },
        ] },
      ],
      why: { ar: 'وصلتك هذه الرسالة لأن أحدا طلب كلمة مرور جديدة لحساب بهذا البريد.', en: 'You got this because someone asked for a new password for an account with this email.' },
    }, WAITED_MS);
  }
}

/**
 * What goes to people when the email service is set: invites, and the code that confirms an email. The sign-in code goes
 * the same way with `OTP_SENDER=email`; otherwise `signIn` has it (the dev one, or the one that refuses).
 */
/**
 * Two services: what the first can't send goes through the second, and the operators hear of it. Not an address whose mail
 * came back before: the second would only spoil its own name with it. A first that never answered may have sent it all the
 * same, so now and then an email comes twice; a sign-in code that never comes is worse.
 */
export class BackedMailer extends Mailer {
  constructor(look: MailLook, private first: Mailer, private second: Mailer, private log: (line: string) => void) { super(look); }
  protected async send(m: Mail, timeoutMs = MAIL_TIMEOUT_MS): Promise<void> {
    try { await this.first.deliver(m, Math.round(timeoutMs * 0.6)); } catch (e) {
      if (e instanceof MailError && e.suppressed) throw e;
      try { await this.second.deliver(m, Math.round(timeoutMs * 0.4)); } catch { throw e; }
      this.log(`ALERT: the first email service didn’t take an email, so the second one sent it: ${e instanceof Error ? e.message.replace(/^ALERT: /, '') : 'no reason given'}`);
    }
  }
}

export class EmailMessenger implements OtpSender, InviteMailer {
  constructor(private mailer: Mailer, private signIn?: OtpSender) {}
  async sendOtp(m: OtpMessage): Promise<void> {
    if (m.purpose !== 'verify' && this.signIn) return this.signIn.sendOtp(m);
    if (m.channel !== 'email') throw new Error('codes go by email only (OTP_SENDER=email)');
    await (m.purpose === 'verify' ? this.mailer.sendVerifyCode(m.to, m.code, m.ttlMinutes, m.locale) : this.mailer.sendCode(m.to, m.code, m.ttlMinutes, m.locale));
  }
  sendInvite(m: InviteMessage): Promise<void> { return this.mailer.sendInvite(m); }
}
