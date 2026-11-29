/**
 * Microsoft Teams through the Bot Framework: an Azure Bot (its app id and client secret, and its tenant for a
 * single-tenant bot) whose messaging endpoint is this computer's `/hooks/teams/<channel id>`, so, as with WhatsApp,
 * only a computer with a public address (a Labib cloud computer) can take it. Every delivery's token is checked
 * (jwt.ts) before anything in it is read; replies go to the conversation's `serviceUrl` the token vouched for, with a
 * token of the bot's own from Microsoft's sign-in (client credentials, kept until shortly before it expires).
 * A personal chat, a group chat and each thread of a team's channel are each their own conversation in Labib.
 * Files: Teams takes no files from a bot without its upload-consent flow (OneDrive), which this does not do; a small
 * picture goes inline, anything else is said to be in Labib instead.
 */
import { fromTeamsHtml, platformChunks } from './format';
import { call, download, refused } from './http';
import { BotFrameworkKeys, verifyBotToken } from './jwt';
import { ChannelError, type Connector, type ConnectorEnv, type Incoming, type IncomingFile, type OutFile, type PlatformSpec, type Target } from './types';

const SCOPE = 'https://api.botframework.com/.default';
/** pictures up to this size go inline (as data: URLs) */
const INLINE_IMAGE_MAX = 256 * 1024;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Activity {
  type?: string; id?: string; serviceUrl?: string; channelId?: string; text?: string;
  from?: { id?: string; name?: string; aadObjectId?: string };
  recipient?: { id?: string };
  conversation?: { id?: string; conversationType?: string; name?: string };
  entities?: { type?: string; text?: string; mentioned?: { id?: string } }[];
  attachments?: { contentType?: string; contentUrl?: string; name?: string; content?: { downloadUrl?: string; fileType?: string } }[];
}

export class TeamsConnector implements Connector {
  readonly typingEveryMs = 5000;
  private token: { value: string; until: number } | null = null;
  private running = false;
  readonly keys: BotFrameworkKeys;

  constructor(private env: ConnectorEnv) {
    this.keys = new BotFrameworkKeys(env.fetch);
  }

  private get appId(): string { return this.env.creds.appId ?? ''; }

  /** the bot's own token for Bot Framework (client credentials), kept until five minutes before it expires */
  private async bearer(): Promise<string> {
    if (this.token && this.token.until > Date.now()) return this.token.value;
    const tenant = this.env.creds.tenantId || 'botframework.com';
    const { res, body } = await call<{ access_token?: string; expires_in?: number; error_description?: string }>(this.env.fetch, `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
      method: 'POST', who: 'Microsoft',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: this.appId, client_secret: this.env.creds.appPassword ?? '', scope: SCOPE }).toString(),
    });
    if (!res.ok || !body.access_token) throw new ChannelError(`Microsoft refused the bot's app id or secret${body.error_description ? ` (${body.error_description.split(/\r?\n/)[0]})` : ` (${res.status})`}`, false);
    this.token = { value: body.access_token, until: Date.now() + Math.max(60, (body.expires_in ?? 3600) - 300) * 1000 };
    return body.access_token;
  }

  async start(): Promise<{ handle: string }> {
    await this.bearer();
    this.running = true;
    return { handle: `Azure Bot ${this.appId.slice(0, 8)}…` };
  }

  async stop(): Promise<void> { this.running = false; this.token = null; }

  async webhook(req: Request): Promise<Response> {
    if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    const auth = req.headers.get('authorization') ?? '';
    if (!/^bearer /i.test(auth)) return new Response('Unauthorized', { status: 401 });
    let a: Activity;
    const raw = await req.text();
    try { a = JSON.parse(raw) as Activity; } catch { return new Response('Bad JSON', { status: 400 }); }
    try {
      const claims = await verifyBotToken(auth.slice(7).trim(), { appId: this.appId, keys: this.keys, ...(a.channelId ? { channelId: a.channelId } : {}) });
      if (claims.serviceurl && claims.serviceurl !== a.serviceUrl) throw new Error('the activity names another service');
    } catch (e) {
      this.env.log.warn(`teams ${this.env.id}: a delivery was refused`, e instanceof Error ? e.message : String(e));
      return new Response('Unauthorized', { status: 401 });
    }
    if (this.running && a.type === 'message') this.message(a);
    return new Response(null, { status: 200 });
  }

  private message(a: Activity): void {
    const user = a.from?.aadObjectId ?? a.from?.id;
    const conv = a.conversation?.id;
    if (!user || !conv || !a.serviceUrl || !/^https:\/\//.test(a.serviceUrl) || a.from?.id === a.recipient?.id) return;
    let text = a.text ?? '';
    for (const e of a.entities ?? []) if (e.type === 'mention' && e.mentioned?.id === a.recipient?.id && e.text) text = text.split(e.text).join('');
    text = fromTeamsHtml(text).replace(/[ \t]+/g, ' ').trim();
    const files: IncomingFile[] = [];
    for (const at of a.attachments ?? []) {
      if (at.contentType === 'application/vnd.microsoft.teams.file.download.info' && at.content?.downloadUrl) {
        const url = at.content.downloadUrl;
        files.push({ name: at.name || `file.${at.content.fileType ?? 'bin'}`, fetch: () => download(this.env.fetch, url, {}, 'Teams') });
      } else if (at.contentType?.startsWith('image/') && at.contentUrl) {
        const url = at.contentUrl;
        files.push({ name: at.name || `picture.${at.contentType.split('/')[1]}`, mime: at.contentType, fetch: async () => download(this.env.fetch, url, { authorization: `Bearer ${await this.bearer()}` }, 'Teams') });
      }
    }
    const direct = !a.conversation?.conversationType || a.conversation.conversationType === 'personal';
    const name = a.from?.name;
    const m: Incoming = {
      id: a.id ?? `${conv}:${Date.now()}`, userId: user, ...(name ? { userName: name } : {}),
      conversation: conv,
      title: direct ? name ?? 'Chat' : `${a.conversation?.name ?? name ?? 'a team'} (thread)`,
      target: { serviceUrl: a.serviceUrl.replace(/\/+$/, ''), conversation: conv, replyTo: a.id },
      text, direct, files,
    };
    this.env.receive(m);
  }

  private async post(target: Target, activity: Record<string, unknown>): Promise<void> {
    const path = `${target.serviceUrl}/v3/conversations/${encodeURIComponent(target.conversation ?? '')}/activities${target.replyTo ? `/${encodeURIComponent(target.replyTo)}` : ''}`;
    const { res, body } = await call(this.env.fetch, path, {
      method: 'POST', who: 'Teams',
      headers: { authorization: `Bearer ${await this.bearer()}`, 'content-type': 'application/json' },
      body: JSON.stringify({ ...activity, ...(target.replyTo ? { replyToId: target.replyTo } : {}) }),
    });
    if (!res.ok) throw refused('Teams', res, body);
  }

  async sendText(target: Target, markdown: string): Promise<void> {
    for (const text of platformChunks(markdown, 'teams')) await this.post(target, { type: 'message', text, textFormat: 'markdown' });
  }

  async sendFile(target: Target, f: OutFile): Promise<boolean> {
    if (!/^image\/(png|jpeg|gif)$/.test(f.mime) || f.bytes.byteLength > INLINE_IMAGE_MAX) return false;
    await this.post(target, {
      type: 'message', ...(f.caption ? { text: f.caption } : {}),
      attachments: [{ contentType: f.mime, contentUrl: `data:${f.mime};base64,${Buffer.from(f.bytes).toString('base64')}`, name: f.name }],
    });
    return true;
  }

  async typing(target: Target): Promise<void> { await this.post({ ...target, replyTo: undefined }, { type: 'typing' }); }
}

export const TEAMS: PlatformSpec = {
  platform: 'teams',
  name: 'Microsoft Teams',
  webhook: true,
  credentials: [
    { key: 'appId', required: true, secret: false, pattern: GUID, hint: 'the Azure Bot\'s Microsoft App ID (a GUID)' },
    { key: 'appPassword', required: true, secret: true, pattern: /^\S{10,}$/, hint: 'a client secret of that app (Certificates & secrets)' },
    { key: 'tenantId', required: false, secret: false, pattern: GUID, hint: 'the Directory (tenant) ID, for a single-tenant bot (a GUID)' },
  ],
  make: (env) => new TeamsConnector(env),
};
