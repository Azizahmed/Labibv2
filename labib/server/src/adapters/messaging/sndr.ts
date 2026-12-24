/**
 * Email through SNDR (`POST /v1/send`; https://sndr.sh/docs/sending.md and https://sndr.sh/docs/errors.md, read
 * 2026-12-24), from an address on a domain verified there. A key with the scope `send` alone. It takes an email with 202
 * and delivers it afterwards, so a yes here means "on its way".
 *
 * A 429, a 5xx and no answer are worth another try; any other refusal is not. The free plan is 3,000 emails a month and
 * one recipient each, which is all Labib sends. Its documentation has no open or click tracking to turn off; `{{ … }}` in
 * a subject or body is SNDR's to fill, so none of ours has any (template.ts `inert`).
 */
import { MAIL_TIMEOUT_MS, MailError, Mailer, errorCode, postMail, type Mail, type MailOptions } from './mailer';

export const SNDR_BASE_URL = 'https://api.sndr.sh/v1';

export class SndrMailer extends Mailer {
  constructor(private o: MailOptions) { super(o); }

  protected async send(m: Mail, timeoutMs = MAIL_TIMEOUT_MS): Promise<void> {
    const r = await postMail(this.o, '/send', m.key, { from: this.o.from, to: [m.to], subject: m.subject, text: m.text, html: m.html }, timeoutMs);
    if (r.status === 202) return;
    const code = errorCode(r.body);
    const what = `the email was not sent (${[r.status, code].filter(Boolean).join(' ')})`;
    if (code === 'quota_exceeded') throw new MailError(`ALERT: SNDR's emails for this month are used up, and none goes out until they are back or its plan is raised: ${what}`, true);
    throw new MailError(what, r.status !== 429 && r.status < 500, code === 'suppressed');
  }
}
