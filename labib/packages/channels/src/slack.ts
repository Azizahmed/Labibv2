/**
 * Slack through Socket Mode: the app-level token (`xapp-…`, `connections:write`) opens a WebSocket from this computer
 * (`apps.connections.open`), so no public address is needed; the bot token (`xoxb-…`) answers through the Web API.
 * The bot hears direct messages (`message.im`) and @mentions in channels (`app_mention`); a mention's reply goes in
 * its Slack thread, which is its own conversation in Labib. Every envelope is acknowledged at once (else Slack sends
 * it again); a `disconnect` (Slack refreshes connections every few hours) opens the next socket before the old one
 * closes; a socket that drops reconnects with growing waits.
 */
import { fromSlack, platformChunks } from './format';
import { blobOf, call, download, refused } from './http';
import { BACKOFF_MS, ChannelError, isTransient, type Connector, type ConnectorEnv, type Incoming, type OutFile, type PlatformSpec, type Socket, type Target } from './types';

const API = 'https://slack.com/api/';
/** Slack errors that may pass by themselves */
const PASSING = new Set(['ratelimited', 'internal_error', 'fatal_error', 'service_unavailable', 'request_timeout']);

interface SlackFile { id: string; name?: string; mimetype?: string; size?: number; mode?: string; subtype?: string; duration_ms?: number; url_private?: string; url_private_download?: string }
interface SlackEvent {
  type: string; subtype?: string; channel?: string; channel_type?: string; user?: string; bot_id?: string; text?: string;
  ts?: string; thread_ts?: string; client_msg_id?: string; files?: SlackFile[];
}

export class SlackConnector implements Connector {
  private sock: Socket | null = null;
  private stopping = false;
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private botUserId = '';
  private names = new Map<string, string>();

  constructor(private env: ConnectorEnv) {}

  private get appToken(): string { return this.env.creds.appToken ?? ''; }
  private get botToken(): string { return this.env.creds.botToken ?? ''; }

  async start(): Promise<{ handle: string }> {
    this.stopping = false;
    const auth = await this.api<{ user_id: string; user?: string; team?: string }>('auth.test', {});
    this.botUserId = auth.user_id;
    await this.connect();
    return { handle: `@${auth.user ?? 'bot'}${auth.team ? ` · ${auth.team}` : ''}` };
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const s = this.sock;
    this.sock = null;
    s?.close(1000);
  }

  /** A Web API call with the bot token (or the app token), JSON or form-encoded; Slack's `ok: false` is an error. */
  private async api<T>(method: string, body: Record<string, unknown>, o: { token?: string; form?: boolean } = {}): Promise<T> {
    const form = o.form ?? false;
    const { res, body: b } = await call<{ ok?: boolean; error?: string; needed?: string } & T>(this.env.fetch, `${API}${method}`, {
      method: 'POST', who: 'Slack',
      headers: { authorization: `Bearer ${o.token ?? this.botToken}`, 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json; charset=utf-8' },
      body: form ? new URLSearchParams(body as Record<string, string>).toString() : JSON.stringify(body),
    });
    if (!res.ok) throw refused('Slack', res, b);
    if (!b.ok) throw new ChannelError(`Slack: ${b.error ?? 'refused'}${b.needed ? ` (the app needs the ${b.needed} scope)` : ''}`, PASSING.has(b.error ?? ''));
    return b;
  }

  /** Opens a Socket Mode connection; resolves at Slack's hello. The one before (a refresh) closes then. */
  private async connect(): Promise<void> {
    const open = await this.api<{ url: string }>('apps.connections.open', {}, { token: this.appToken });
    await new Promise<void>((resolve, reject) => {
      let hello = false;
      const timer = setTimeout(() => { if (!hello) { s.close(); reject(new ChannelError('Slack did not say hello on its socket', true)); } }, 15_000);
      timer.unref?.();
      const s: Socket = this.env.socket(open.url, {
        open: () => undefined,
        message: (text) => {
          let m: { type?: string; envelope_id?: string; reason?: string; payload?: { event?: SlackEvent } };
          try { m = JSON.parse(text) as typeof m; } catch { return; }
          if (m.type === 'hello') {
            hello = true;
            clearTimeout(timer);
            this.attempt = 0;
            const old = this.sock;
            this.sock = s;
            if (old && old !== s) old.close(1000);
            if (this.stopping) s.close(1000);
            resolve();
            return;
          }
          this.frame(s, m);
        },
        close: (code) => {
          clearTimeout(timer);
          if (!hello) { reject(new ChannelError(`Slack closed its socket (${code})`, true)); return; }
          if (this.sock === s) { this.sock = null; this.reconnect(); }
        },
        error: (e) => this.env.log.warn(`slack ${this.env.id}: socket error`, e.message),
      });
    });
  }

  private reconnect(): void {
    if (this.stopping || this.timer) return;
    const waits = this.env.backoffMs ?? BACKOFF_MS;
    const ms = waits[Math.min(this.attempt, waits.length - 1)]!;
    this.attempt += 1;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.stopping) return;
      this.connect().catch((e: unknown) => {
        if (this.stopping) return;
        if (isTransient(e)) this.reconnect();
        else this.env.down(e instanceof Error ? e : new Error(String(e)));
      });
    }, ms);
    this.timer.unref?.();
  }

  private frame(s: Socket, m: { type?: string; envelope_id?: string; reason?: string; payload?: { event?: SlackEvent } }): void {
    // acknowledged at once, whatever it is: Slack sends again what isn't
    if (m.envelope_id) s.send(JSON.stringify({ envelope_id: m.envelope_id }));
    if (m.type === 'disconnect') {
      if (m.reason === 'link_disabled') { this.env.down(new ChannelError('Socket Mode was turned off for this Slack app', false)); return; }
      // a refresh: the next socket first, then this one goes (at its hello)
      if (this.sock === s && !this.stopping) this.connect().catch(() => { if (this.sock === s) { this.sock = null; s.close(1000); this.reconnect(); } });
      return;
    }
    if (m.type === 'events_api' && m.payload?.event) void this.event(m.payload.event).catch((e) => this.env.log.warn(`slack ${this.env.id}: an event failed`, e instanceof Error ? e.message : String(e)));
  }

  private async event(ev: SlackEvent): Promise<void> {
    if (ev.bot_id || !ev.user || ev.user === this.botUserId || !ev.channel) return;
    let direct: boolean;
    if (ev.type === 'message' && ev.channel_type === 'im' && (!ev.subtype || ev.subtype === 'file_share')) direct = true;
    else if (ev.type === 'app_mention') direct = false;
    else return;
    const text = fromSlack((ev.text ?? '').split(`<@${this.botUserId}>`).join('')).replace(/[ \t]+/g, ' ').trim();
    const thread = direct ? ev.thread_ts : (ev.thread_ts ?? ev.ts);
    const name = await this.nameOf(ev.user);
    const files = (ev.files ?? []).filter((f) => f.mode !== 'tombstone' && (f.url_private_download || f.url_private)).map((f) => ({
      name: f.name || `file-${f.id}`,
      ...(f.mimetype ? { mime: f.mimetype } : {}),
      ...(f.size !== undefined ? { size: f.size } : {}),
      ...(f.subtype === 'slack_audio' ? { voice: { seconds: (f.duration_ms ?? 0) / 1000 } } : {}),
      fetch: () => download(this.env.fetch, (f.url_private_download ?? f.url_private)!, { authorization: `Bearer ${this.botToken}` }, 'Slack'),
    }));
    const m: Incoming = {
      id: ev.client_msg_id ?? `${ev.channel}:${ev.ts}`,
      userId: ev.user, ...(name ? { userName: name } : {}),
      conversation: direct ? ev.channel : `${ev.channel}:${thread}`,
      title: direct ? name ?? 'DM' : `${name ?? 'a channel'} (thread)`,
      target: { channel: ev.channel, thread },
      text, direct, files,
    };
    this.env.receive(m);
  }

  /** a person's name (`users:read`), when Slack gives it */
  private async nameOf(user: string): Promise<string | undefined> {
    const known = this.names.get(user);
    if (known) return known;
    try {
      const r = await this.api<{ user?: { real_name?: string; name?: string; profile?: { display_name?: string; real_name?: string } } }>('users.info', { user }, { form: true });
      const n = r.user?.profile?.display_name || r.user?.profile?.real_name || r.user?.real_name || r.user?.name;
      if (n) this.names.set(user, n);
      return n;
    } catch { return undefined; }
  }

  async sendText(target: Target, markdown: string): Promise<void> {
    for (const text of platformChunks(markdown, 'slack')) {
      await this.api('chat.postMessage', { channel: target.channel, text, mrkdwn: true, unfurl_links: false, unfurl_media: false, ...(target.thread ? { thread_ts: target.thread } : {}) });
    }
  }

  /** Slack's upload: a URL to put the bytes at, then the file shared in the conversation. */
  async sendFile(target: Target, f: OutFile): Promise<boolean> {
    const up = await this.api<{ upload_url: string; file_id: string }>('files.getUploadURLExternal', { filename: f.name, length: String(f.bytes.byteLength) }, { form: true });
    const { res } = await call(this.env.fetch, up.upload_url, { method: 'POST', who: 'Slack', body: blobOf(f.bytes, f.mime), timeoutMs: 120_000 });
    if (!res.ok) throw new ChannelError(`Slack refused the upload (${res.status})`, false);
    await this.api('files.completeUploadExternal', {
      files: JSON.stringify([{ id: up.file_id, title: f.name }]), channel_id: target.channel ?? '',
      ...(target.thread ? { thread_ts: target.thread } : {}), ...(f.caption ? { initial_comment: f.caption } : {}),
    }, { form: true });
    return true;
  }
}

export const SLACK: PlatformSpec = {
  platform: 'slack',
  name: 'Slack',
  webhook: false,
  credentials: [
    { key: 'appToken', required: true, secret: true, pattern: /^xapp-[A-Za-z0-9-]{10,}$/, hint: 'an app-level token starts with xapp-' },
    { key: 'botToken', required: true, secret: true, pattern: /^xoxb-[A-Za-z0-9-]{10,}$/, hint: 'a bot token starts with xoxb-' },
  ],
  make: (env) => new SlackConnector(env),
};
