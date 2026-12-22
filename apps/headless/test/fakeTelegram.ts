/**
 * Telegram for one bot, as two copies of Labib meet it: one listener at a time (a `getUpdates` while a webhook is set, or
 * while another copy's is open, is refused with 409), each update given again until it was confirmed.
 */
type Update = { update_id: number; message: Record<string, unknown> };

export class FakeTelegram {
  /** what was sent to people: by which copy, and the text */
  sent: { by: string; text: string }[] = [];
  /** every call that changes who listens */
  moves: string[] = [];
  webhook = '';
  private secret = '';
  private queue: Update[] = [];
  private seq = 0;
  private open: { by: string; end: (conflict: boolean) => void } | null = null;
  /** gets what goes to the webhook to the computer behind it */
  deliver: (path: string, secret: string, body: string) => Promise<boolean> = async () => false;

  /** updates nobody has taken yet */
  get waiting(): number { return this.queue.length; }

  async say(text: string): Promise<void> {
    const n = ++this.seq;
    this.queue.push({ update_id: n, message: { message_id: n, date: 1, chat: { id: 100, type: 'private' }, from: { id: 100, is_bot: false, first_name: 'Sam' }, text } });
    this.open?.end(false);
    await this.push();
  }

  private async push(): Promise<void> {
    while (this.webhook && this.queue.length) {
      const u = this.queue[0]!;
      if (!(await this.deliver(new URL(this.webhook).pathname, this.secret, JSON.stringify(u)))) return;
      this.queue = this.queue.filter((x) => x !== u);
    }
  }

  fetch(by: string): typeof fetch {
    return (async (input: string | URL | Request, init?: RequestInit) => {
      const m = /api\.telegram\.org\/bot[^/]+\/(\w+)/.exec(String(input instanceof Request ? input.url : input));
      if (!m) throw new Error('nothing else on the internet');
      let p: Record<string, unknown> = {};
      try { p = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {}; } catch { /* multipart */ }
      const answer = (result: unknown) => new Response(JSON.stringify({ ok: true, result }), { status: 200, headers: { 'content-type': 'application/json' } });
      const conflict = () => new Response(JSON.stringify({ ok: false, error_code: 409, description: 'Conflict: another listener' }), { status: 409, headers: { 'content-type': 'application/json' } });
      switch (m[1]) {
        case 'getMe': return answer({ id: 7, is_bot: true, first_name: 'Ledger', username: 'ledger_bot' });
        case 'getWebhookInfo': return answer({ url: this.webhook, has_custom_certificate: false, pending_update_count: this.queue.length });
        case 'setWebhook':
          this.webhook = String(p.url); this.secret = String(p.secret_token);
          this.moves.push(`${by} webhook`);
          this.open?.end(true);
          setImmediate(() => { void this.push(); });
          return answer(true);
        case 'deleteWebhook':
          if (this.webhook) this.moves.push(`${by} no webhook`);
          this.webhook = '';
          return answer(true);
        case 'getUpdates': {
          if (this.webhook) return conflict();
          this.open?.end(true); // the newer one listens
          const offset = Number(p.offset ?? 0);
          this.queue = this.queue.filter((u) => u.update_id >= offset);
          if (!this.queue.length && p.timeout) {
            const lost = await new Promise<boolean>((resolve, reject) => {
              const me = { by, end: (c: boolean) => { clearTimeout(t); if (this.open === me) this.open = null; resolve(c); } };
              const t = setTimeout(() => me.end(false), 200);
              init?.signal?.addEventListener('abort', () => { me.end(false); reject(new DOMException('aborted', 'AbortError')); });
              this.open = me;
            });
            if (lost) return conflict();
          }
          return answer(this.queue.slice(0, 10));
        }
        case 'sendMessage': this.sent.push({ by, text: String(p.text) }); return answer({ message_id: 1000 + this.sent.length, date: 0, chat: { id: 100, type: 'private' }, text: '' });
        default: return answer(true);
      }
    }) as typeof fetch;
  }
}
