/**
 * Email through CranL's email service (`POST /email/send`; https://app.cranl.com/api/v1/openapi.json, read 2026-12-22),
 * from an address on a domain verified there. `Authorization: Bearer cranl_sk_...`, a key that may only send email. Used
 * when there is no SNDR key (sndr.ts).
 */
import { MAIL_TIMEOUT_MS, MailError, Mailer, errorCode, postMail, type Mail, type MailOptions } from './mailer';

export class CranlMailer extends Mailer {
  constructor(private o: MailOptions) { super(o); }

  protected async send(m: Mail, timeoutMs = MAIL_TIMEOUT_MS): Promise<void> {
    const r = await postMail(this.o, '/email/send', m.key, { from: this.o.from, to: m.to, subject: m.subject, text: m.text, html: m.html }, timeoutMs);
    if (r.ok && (r.body as { sent?: boolean } | null)?.sent) return;
    throw new MailError(`the email was not sent (${[r.status, errorCode(r.body)].filter(Boolean).join(' ')})`);
  }
}
