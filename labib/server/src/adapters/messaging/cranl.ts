/**
 * Email through CranL's email service (`POST /email/send`; https://app.cranl.com/api/v1/openapi.json, read 2026-12-22),
 * from an address on a domain verified there. `Authorization: Bearer cranl_sk_...`, a key that may only send email.
 *
 * `Idempotency-Key`: a message asked for again (its answer never came) is the same message, not a second one. What goes
 * wrong is told without the person's address: errors end up in the log and with the job that failed.
 */
import type { KeptMailer, KeptMessage } from './index';

const TIMEOUT_MS = 20_000;

export interface CranlMailOptions { apiKey: string; /** "Labib <support@labib.bot>" */ from: string; baseUrl: string; fetch?: typeof fetch }

export class CranlMailer implements KeptMailer {
  readonly configured = true;
  constructor(private o: CranlMailOptions) {}

  sendKept(m: KeptMessage): Promise<void> { return this.send(m); }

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
