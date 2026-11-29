/**
 * WhatsApp through Meta's official WhatsApp Business Cloud API (never WhatsApp Web, which its terms forbid for this).
 * Meta delivers messages to a webhook, so this works only where the computer has a public address: a Labib cloud
 * computer, at `/hooks/whatsapp/<channel id>` on its public port. Meta checks that address once with a GET carrying
 * the verify token Labib made (shown in Settings, typed into Meta's webhook settings); every delivery after that is
 * signed with the app's secret (`X-Hub-Signature-256`), and an unsigned or badly signed one is refused.
 * Each WhatsApp number that writes is its own conversation. Replies go out within WhatsApp's 24-hour window, which a
 * message from the person opens; files go up as media first.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { platformChunks } from './format';
import { blobOf, call, download, refused } from './http';
import { ChannelError, type Connector, type ConnectorEnv, type Incoming, type IncomingFile, type OutFile, type PlatformSpec, type Target } from './types';

export const GRAPH = 'https://graph.facebook.com/v23.0';

/** what Meta takes as each kind of media (bytes, types), else a document */
const MEDIA: { kind: 'image' | 'video' | 'audio'; types: RegExp; max: number }[] = [
  { kind: 'image', types: /^image\/(jpeg|png)$/, max: 5 * 1024 * 1024 },
  { kind: 'video', types: /^video\/(mp4|3gpp)$/, max: 16 * 1024 * 1024 },
  { kind: 'audio', types: /^audio\/(aac|mp4|mpeg|amr|ogg)$/, max: 16 * 1024 * 1024 },
];
const DOCUMENT_MAX = 100 * 1024 * 1024;
/** the document types Meta accepts; anything else (a bot's HTML page) goes up as text with its own name */
const DOCUMENT_TYPES = /^(text\/plain|application\/pdf|application\/vnd\.ms-(excel|powerpoint)|application\/msword|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|presentationml\.presentation|spreadsheetml\.sheet))$/;

interface WaMedia { id: string; mime_type?: string; caption?: string; filename?: string; voice?: boolean }
interface WaMessage {
  from: string; id: string; type: string;
  text?: { body?: string };
  image?: WaMedia; video?: WaMedia; audio?: WaMedia; document?: WaMedia; sticker?: WaMedia;
  location?: { latitude: number; longitude: number; name?: string; address?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
  button?: { text?: string };
  context?: { id?: string };
}
interface WaValue { metadata?: { phone_number_id?: string }; contacts?: { wa_id?: string; profile?: { name?: string } }[]; messages?: WaMessage[] }

/** `X-Hub-Signature-256: sha256=<hex HMAC of the body with the app secret>` */
export function validSignature(body: string, header: string | null, secret: string): boolean {
  if (!header?.startsWith('sha256=') || !secret) return false;
  const want = createHmac('sha256', secret).update(body, 'utf8').digest();
  const got = Buffer.from(header.slice(7), 'hex');
  return got.length === want.length && timingSafeEqual(got, want);
}

export class WhatsAppConnector implements Connector {
  private running = false;

  constructor(private env: ConnectorEnv) {}

  private get token(): string { return this.env.creds.accessToken ?? ''; }
  private get phoneId(): string { return this.env.creds.phoneNumberId ?? ''; }

  private async graph<T>(method: string, path: string, body?: unknown): Promise<T> {
    const form = body instanceof FormData;
    const { res, body: b } = await call<T>(this.env.fetch, `${GRAPH}/${path}`, {
      method, who: 'WhatsApp',
      headers: { authorization: `Bearer ${this.token}`, ...(body !== undefined && !form ? { 'content-type': 'application/json' } : {}) },
      ...(body !== undefined ? { body: form ? body : JSON.stringify(body) } : {}),
      timeoutMs: form ? 120_000 : 30_000,
    });
    if (!res.ok) throw refused('WhatsApp', res, b);
    return b;
  }

  async start(): Promise<{ handle: string }> {
    const me = await this.graph<{ display_phone_number?: string; verified_name?: string }>('GET', `${this.phoneId}?fields=display_phone_number,verified_name`);
    this.running = true;
    const number = me.display_phone_number ? `+${me.display_phone_number.replace(/^\+/, '')}` : this.phoneId;
    return { handle: me.verified_name ? `${me.verified_name} (${number})` : number };
  }

  async stop(): Promise<void> { this.running = false; }

  async webhook(req: Request): Promise<Response> {
    if (req.method === 'GET') {
      // Meta's check of the address: echo its challenge when the verify token is ours
      const q = new URL(req.url).searchParams;
      const ok = q.get('hub.mode') === 'subscribe' && !!this.env.verifyToken && q.get('hub.verify_token') === this.env.verifyToken;
      return ok ? new Response(q.get('hub.challenge') ?? '', { status: 200, headers: { 'content-type': 'text/plain' } }) : new Response('Forbidden', { status: 403 });
    }
    const raw = await req.text();
    if (!validSignature(raw, req.headers.get('x-hub-signature-256'), this.env.creds.appSecret ?? '')) return new Response('Bad signature', { status: 401 });
    let body: { object?: string; entry?: { changes?: { field?: string; value?: WaValue }[] }[] };
    try { body = JSON.parse(raw) as typeof body; } catch { return new Response('Bad JSON', { status: 400 }); }
    if (this.running) {
      for (const e of body.entry ?? []) for (const ch of e.changes ?? []) {
        if (ch.field !== 'messages' || !ch.value || ch.value.metadata?.phone_number_id !== this.phoneId) continue;
        for (const m of ch.value.messages ?? []) this.message(m, ch.value);
      }
    }
    // answered at once: Meta sends again what isn't taken within seconds
    return new Response('ok', { status: 200 });
  }

  private message(m: WaMessage, v: WaValue): void {
    const name = v.contacts?.find((c) => c.wa_id === m.from)?.profile?.name;
    const lines: string[] = [];
    const files: IncomingFile[] = [];
    const media = (x: WaMedia | undefined, fallback: string, voice = false) => {
      if (!x) return;
      if (x.caption) lines.push(x.caption);
      const ext = (x.mime_type ?? '').split('/')[1]?.split(';')[0] ?? 'bin';
      files.push({
        name: x.filename || `${fallback}-${m.id.slice(-8)}.${ext === 'mpeg' ? 'mp3' : ext}`,
        ...(x.mime_type ? { mime: x.mime_type.split(';')[0]! } : {}),
        ...(voice ? { voice: {} } : {}),
        fetch: () => this.fetchMedia(x.id),
      });
    };
    if (m.text?.body) lines.push(m.text.body);
    media(m.image, 'photo');
    media(m.video, 'video');
    media(m.audio, m.audio?.voice ? 'voice' : 'audio', !!m.audio?.voice);
    media(m.document, 'file');
    if (m.sticker) { media(m.sticker, 'sticker'); lines.push('(A sticker)'); }
    if (m.location) lines.push(`📍 ${[m.location.name, m.location.address].filter(Boolean).join(', ')}${m.location.name || m.location.address ? ' ' : ''}(${m.location.latitude}, ${m.location.longitude})`);
    const reply = m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? m.button?.text;
    if (reply) lines.push(reply);
    if (!lines.length && !files.length) return;
    const msg: Incoming = {
      id: m.id, userId: m.from, ...(name ? { userName: name } : {}),
      conversation: m.from, title: name ? `${name} (+${m.from})` : `+${m.from}`,
      target: { to: m.from, replyTo: m.id },
      text: lines.join('\n'), direct: true, files,
    };
    this.env.receive(msg);
    // read, with the "typing…" WhatsApp shows while the reply is made (best effort)
    void this.graph('POST', `${this.phoneId}/messages`, { messaging_product: 'whatsapp', status: 'read', message_id: m.id, typing_indicator: { type: 'text' } }).catch(() => undefined);
  }

  private async fetchMedia(id: string): Promise<Uint8Array> {
    const info = await this.graph<{ url?: string }>('GET', id);
    if (!info.url) throw new ChannelError('WhatsApp gave no address for the file', false);
    return download(this.env.fetch, info.url, { authorization: `Bearer ${this.token}` }, 'WhatsApp');
  }

  async sendText(target: Target, markdown: string): Promise<void> {
    let first = true;
    for (const body of platformChunks(markdown, 'whatsapp')) {
      await this.graph('POST', `${this.phoneId}/messages`, {
        messaging_product: 'whatsapp', recipient_type: 'individual', to: target.to, type: 'text', text: { body, preview_url: false },
        ...(first && target.replyTo ? { context: { message_id: target.replyTo } } : {}),
      });
      first = false;
    }
  }

  async sendFile(target: Target, f: OutFile): Promise<boolean> {
    const mime = f.mime.split(';')[0]!.toLowerCase();
    const as = MEDIA.find((x) => x.types.test(mime) && f.bytes.byteLength <= x.max);
    const kind = as?.kind ?? 'document';
    if (kind === 'document' && f.bytes.byteLength > DOCUMENT_MAX) return false;
    const type = kind !== 'document' || DOCUMENT_TYPES.test(mime) ? mime : 'text/plain';
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', type);
    form.append('file', blobOf(f.bytes, type), f.name);
    const up = await this.graph<{ id: string }>('POST', `${this.phoneId}/media`, form);
    const caption = f.caption ? { caption: f.caption.slice(0, 1024) } : {};
    await this.graph('POST', `${this.phoneId}/messages`, {
      messaging_product: 'whatsapp', recipient_type: 'individual', to: target.to, type: kind,
      [kind]: { id: up.id, ...(kind === 'document' ? { filename: f.name, ...caption } : kind === 'audio' ? {} : caption) },
    });
    return true;
  }
}

export const WHATSAPP: PlatformSpec = {
  platform: 'whatsapp',
  name: 'WhatsApp',
  webhook: true,
  credentials: [
    { key: 'phoneNumberId', required: true, secret: false, pattern: /^\d{6,25}$/, hint: 'the Phone number ID from Meta\'s WhatsApp → API Setup (digits)' },
    { key: 'accessToken', required: true, secret: true, pattern: /^[A-Za-z0-9_-]{30,}$/, hint: 'a permanent access token (a system user\'s) from Meta' },
    { key: 'appSecret', required: true, secret: true, pattern: /^[a-f0-9]{32}$/i, hint: 'the App secret from the Meta app\'s Basic settings (32 hex characters)' },
  ],
  make: (env) => new WhatsAppConnector(env),
};
