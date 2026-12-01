/**
 * Discord through its Gateway (a WebSocket from this computer, so no public address) and its REST API, with the bot's
 * token. A thin client rather than discord.js: it identifies with the two intents it needs, direct messages and
 * server messages (1 << 12 | 1 << 9; Discord gives a message's content without the privileged intent when it is a DM
 * or mentions the bot, which are the only ones it answers), keeps the heartbeat, resumes after a drop (or identifies
 * again when Discord says the session is gone), and stops for good on a refused token or intents.
 * Each Discord channel (a DM, a server channel, a thread) is its own conversation in Labib.
 */
import { SITE } from '@labib/brand';
import { platformChunks } from './format';
import { blobOf, call, download, refused } from './http';
import { BACKOFF_MS, ChannelError, type Connector, type ConnectorEnv, type Incoming, type OutFile, type PlatformSpec, type Socket, type Target } from './types';

const API = 'https://discord.com/api/v10';
export const DISCORD_INTENTS = (1 << 9) | (1 << 12);
/** a message flag: a voice message (an OGG/Opus attachment) */
const IS_VOICE_MESSAGE = 1 << 13;
/** close codes after which reconnecting can't help */
const FATAL_CLOSE: Record<number, string> = {
  4004: 'Discord refused the bot token',
  4010: 'Discord refused the shard', 4011: 'This bot is in too many servers for one connection',
  4012: 'Discord refused the gateway version', 4013: 'Discord refused the intents', 4014: 'Discord refused the intents (turn them on in the Developer Portal)',
};
/** a bot may upload up to 10 MB per message */
const UPLOAD_MAX = 10 * 1024 * 1024;

interface Attachment { id: string; filename: string; content_type?: string; size?: number; url: string; duration_secs?: number }
interface DiscordMessage {
  id: string; channel_id: string; guild_id?: string; content?: string; flags?: number;
  author?: { id: string; username?: string; global_name?: string | null; bot?: boolean };
  mentions?: { id: string }[]; attachments?: Attachment[];
}

export class DiscordConnector implements Connector {
  readonly typingEveryMs = 8000;
  private sock: Socket | null = null;
  private stopping = false;
  private botId = '';
  private seq: number | null = null;
  private session: { id: string; url: string } | null = null;
  private gatewayUrl = '';
  private beat: ReturnType<typeof setInterval> | null = null;
  private acked = true;
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private ready: { resolve: () => void; reject: (e: Error) => void } | null = null;

  constructor(private env: ConnectorEnv) {}

  private get token(): string { return this.env.creds.botToken ?? ''; }

  private async rest<T>(method: string, path: string, body?: unknown): Promise<T> {
    const form = body instanceof FormData;
    const { res, body: b } = await call<T>(this.env.fetch, `${API}${path}`, {
      method, who: 'Discord',
      headers: { authorization: `Bot ${this.token}`, 'user-agent': `DiscordBot (${SITE.web}, 1)`, ...(body !== undefined && !form ? { 'content-type': 'application/json' } : {}) },
      ...(body !== undefined ? { body: form ? body : JSON.stringify(body) } : {}),
      retryAfterMs: (_r, j) => { const s = (j as { retry_after?: number } | null)?.retry_after; return typeof s === 'number' ? s * 1000 : undefined; },
      timeoutMs: form ? 120_000 : 30_000,
    });
    if (!res.ok) throw refused('Discord', res, b);
    return b;
  }

  async start(): Promise<{ handle: string }> {
    this.stopping = false;
    const me = await this.rest<{ id: string; username: string }>('GET', '/users/@me');
    this.botId = me.id;
    const gw = await this.rest<{ url: string }>('GET', '/gateway/bot');
    this.gatewayUrl = gw.url;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { this.ready = null; reject(new ChannelError('Discord did not get ready', true)); }, 20_000);
      timer.unref?.();
      this.ready = { resolve: () => { clearTimeout(timer); resolve(); }, reject: (e) => { clearTimeout(timer); reject(e); } };
      this.open(false);
    });
    return { handle: `@${me.username}` };
  }

  async stop(): Promise<void> {
    this.stopping = true;
    this.halt();
    this.session = null;
    this.seq = null;
  }

  private halt(): void {
    if (this.beat) { clearInterval(this.beat); this.beat = null; }
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const s = this.sock;
    this.sock = null;
    s?.close(1000);
  }

  private open(resume: boolean): void {
    const base = resume && this.session ? this.session.url : this.gatewayUrl;
    const s: Socket = this.env.socket(`${base.replace(/\/+$/, '')}/?v=10&encoding=json`, {
      open: () => undefined,
      message: (text) => this.frame(s, text, resume),
      close: (code) => this.closed(s, code),
      error: (e) => this.env.log.warn(`discord ${this.env.id}: socket error`, e.message),
    });
    this.sock = s;
  }

  private send(s: Socket, op: number, d: unknown): void { s.send(JSON.stringify({ op, d })); }

  private frame(s: Socket, text: string, resuming: boolean): void {
    if (this.sock !== s) return;
    let p: { op: number; d?: unknown; s?: number | null; t?: string | null };
    try { p = JSON.parse(text) as typeof p; } catch { return; }
    if (typeof p.s === 'number') this.seq = p.s;
    switch (p.op) {
      case 10: {
        const every = (p.d as { heartbeat_interval?: number } | undefined)?.heartbeat_interval ?? 41_250;
        this.acked = true;
        if (this.beat) clearInterval(this.beat);
        this.beat = setInterval(() => {
          if (!this.acked) { this.env.log.warn(`discord ${this.env.id}: no heartbeat ack; reconnecting`); s.close(4000); return; }
          this.acked = false;
          this.send(s, 1, this.seq);
        }, every);
        this.beat.unref?.();
        if (resuming && this.session) this.send(s, 6, { token: this.token, session_id: this.session.id, seq: this.seq });
        else this.send(s, 2, { token: this.token, intents: DISCORD_INTENTS, properties: { os: process.platform, browser: 'labib', device: 'labib' } });
        return;
      }
      case 11: this.acked = true; return;
      case 1: this.send(s, 1, this.seq); return;
      case 7: s.close(4000); return; // reconnect: resumed on close
      case 9: {
        // the session is gone: identify afresh (after the 1–5 s Discord asks for), unless it may be resumed
        if (!p.d) { this.session = null; this.seq = null; }
        s.close(4000);
        return;
      }
      case 0: this.dispatch(p.t ?? '', p.d); return;
    }
  }

  private dispatch(t: string, d: unknown): void {
    if (t === 'READY') {
      const r = d as { session_id: string; resume_gateway_url: string; user?: { id: string } };
      this.session = { id: r.session_id, url: r.resume_gateway_url };
      if (r.user?.id) this.botId = r.user.id;
      this.attempt = 0;
      this.ready?.resolve();
      this.ready = null;
      return;
    }
    if (t === 'RESUMED') { this.attempt = 0; return; }
    if (t === 'MESSAGE_CREATE') this.message(d as DiscordMessage);
  }

  private closed(s: Socket, code: number): void {
    if (this.sock !== s) return;
    this.sock = null;
    if (this.beat) { clearInterval(this.beat); this.beat = null; }
    if (this.stopping) return;
    const fatal = FATAL_CLOSE[code];
    if (fatal) {
      const e = new ChannelError(fatal, false);
      if (this.ready) { this.ready.reject(e); this.ready = null; } else this.env.down(e);
      return;
    }
    const waits = this.env.backoffMs ?? BACKOFF_MS;
    const ms = waits[Math.min(this.attempt, waits.length - 1)]!;
    this.attempt += 1;
    this.timer = setTimeout(() => { this.timer = null; if (!this.stopping) this.open(!!this.session); }, ms);
    this.timer.unref?.();
  }

  private message(d: DiscordMessage): void {
    const author = d.author;
    if (!author || author.bot || author.id === this.botId) return;
    const direct = !d.guild_id;
    if (!direct && !(d.mentions ?? []).some((u) => u.id === this.botId)) return;
    const text = (d.content ?? '').replace(new RegExp(`<@!?${this.botId}>`, 'g'), '').replace(/[ \t]+/g, ' ').trim();
    const voice = ((d.flags ?? 0) & IS_VOICE_MESSAGE) !== 0;
    const name = author.global_name || author.username;
    const m: Incoming = {
      id: d.id, userId: author.id, ...(name ? { userName: name } : {}),
      conversation: d.channel_id,
      title: direct ? name ?? 'DM' : `${name ?? 'a server'} (server channel)`,
      target: { channel: d.channel_id, replyTo: d.id },
      text, direct,
      files: (d.attachments ?? []).map((a, i) => ({
        name: a.filename, ...(a.content_type ? { mime: a.content_type } : {}), ...(a.size !== undefined ? { size: a.size } : {}),
        ...(voice && i === 0 ? { voice: { seconds: a.duration_secs ?? 0 } } : {}),
        fetch: () => download(this.env.fetch, a.url, {}, 'Discord'),
      })),
    };
    this.env.receive(m);
  }

  async sendText(target: Target, markdown: string): Promise<void> {
    let first = true;
    for (const content of platformChunks(markdown, 'discord')) {
      await this.rest('POST', `/channels/${target.channel}/messages`, {
        content, allowed_mentions: { parse: [] },
        ...(first && target.replyTo ? { message_reference: { message_id: target.replyTo, fail_if_not_exists: false } } : {}),
      });
      first = false;
    }
  }

  async sendFile(target: Target, f: OutFile): Promise<boolean> {
    if (f.bytes.byteLength > UPLOAD_MAX) return false;
    const form = new FormData();
    form.append('payload_json', JSON.stringify({ content: (f.caption ?? '').slice(0, 2000), allowed_mentions: { parse: [] }, attachments: [{ id: 0, filename: f.name }] }));
    form.append('files[0]', blobOf(f.bytes, f.mime), f.name);
    await this.rest('POST', `/channels/${target.channel}/messages`, form);
    return true;
  }

  async typing(target: Target): Promise<void> { await this.rest('POST', `/channels/${target.channel}/typing`); }
}

export const DISCORD: PlatformSpec = {
  platform: 'discord',
  name: 'Discord',
  webhook: false,
  credentials: [
    { key: 'botToken', required: true, secret: true, pattern: /^[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{20,}$/, hint: 'a bot token from the Developer Portal (Bot → Reset Token)' },
  ],
  make: (env) => new DiscordConnector(env),
};
