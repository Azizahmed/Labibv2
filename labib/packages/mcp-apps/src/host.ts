/**
 * MCP Apps in the main process: the host side that needs the connectors and the chat.
 *
 *  - A bot calls a connector tool whose `_meta.ui.resourceUri` names an interface (`toolCall`, from
 *    ConnectorsService.call): the resource is read beside the call (resources.ts, cached per server and address), and
 *    once the tool answers, an `app` part joins the bot's running message, with the tool's input and result; a turn
 *    Telegram started gets the plain line at once (`fallbackLine`).
 *  - The window frames the app from the gateway's `/mcp-apps/<id>?v=<key>` (`serve`, through `CoreDeps.edge`): this
 *    run's viewing key for that one app, the HTML as its server sent it, and a Content-Security-Policy built from what
 *    its resource declared (csp.ts), sandbox included.
 *  - What the app asks of the host comes through the window (`mcpApps.*` methods): calling a tool of its own server
 *    that is visible to apps (`call`), writing into the chat as the person (`message`), both only once the person
 *    has allowed that app in that chat (`permission`: the gate, kept in store.ts).
 *
 * The core does not import this package: `CoreDeps.mcpApps` makes it (labib/packages/wiring), and `McpAppsCore` is
 * the structural type of what it needs, which the core's `CoreCtx` satisfies.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { Part } from '@appubot/protocol';
import { allowAttribute, approvedCsp, buildCsp, cleanOrigins, grantedPermissions } from './csp';
import { ResourceCache, type StoredResource } from './resources';
import { clientCapabilities, fallbackLine, keptInput, keptResult, resultText, toolUi, type ResourceCsp, type ResourcePermissions, type ToolInfo, type ToolResult, type ToolUi } from './spec';
import { AppStore, type AppRecord } from './store';

/** how long a tool's answer waits for its interface to be read before the bot goes on without it */
export const READ_WAIT_MS = 20_000;
/** the most of a tool's words an app part keeps for the places that can't draw it */
const TEXT_KEPT = 4_000;
const MESSAGE_MAX_CHARS = 20_000;
const MESSAGE_IMAGES_MAX = 4;
export const PATH_PREFIX = '/mcp-apps/';

export type AppPart = Extract<Part, { type: 'app' }>;

/** What the host needs of the core (the core's `CoreCtx` is one). */
export interface McpAppsCore {
  paths: { dataDir: string };
  log: { info(msg: string, ...a: unknown[]): void; warn(msg: string, ...a: unknown[]): void };
  s: {
    chat: {
      appendPart(threadId: string, part: Part): { messageId: string; partIndex: number };
      send(p: { threadId: string; text: string; attachments?: { id: string }[]; images?: { mimeType: string; data: string }[] }, via?: 'desktop'): unknown;
    };
    connectors: {
      /** `resources/read` on the connector's server: its result as sent */
      readResource(connectorId: string, uri: string): Promise<unknown>;
      /** `tools/call` on the connector's server for a view: refused unless the tool is the server's, on and visible to apps */
      appCall(connectorId: string, botId: string, tool: string, args: Record<string, unknown>): Promise<unknown>;
    };
    channels: { said(agentMessageId: string, text: string): void };
  };
}

/** A connector tool a bot is calling, as ConnectorsService knows it. */
export interface ToolCallInfo {
  threadId: string;
  botId: string;
  connectorId: string;
  /** the connector's name */
  connector: string;
  tool: ToolInfo & { ui?: ToolUi };
  args: Record<string, unknown>;
}

/** What the window needs to frame an app and answer its `ui/initialize` (`mcpApps.view`). */
export interface AppView {
  /** the gateway path the frame loads (this run's key in it) */
  path: string;
  tool: ToolInfo;
  /** the origins Labib honoured, and the features it granted (the view's `hostCapabilities.sandbox`) */
  csp: ResourceCsp;
  permissions: ResourcePermissions;
  /** the frame's `allow` attribute */
  allow: string;
  prefersBorder?: boolean;
}

/** The shape the core's `McpAppsHost` asks for (apps/desktop/src/main/core/context.ts). */
export interface McpAppsHostApi {
  capabilities(): ReturnType<typeof clientCapabilities>;
  toolUi(meta: unknown): ToolUi | undefined;
  toolCall(o: ToolCallInfo): ((result: unknown) => Promise<void>) | undefined;
  view(appId: string): AppView;
  call(appId: string, name: string, args: Record<string, unknown>): Promise<ToolResult>;
  message(appId: string, content: unknown[]): Promise<{ ok: true }>;
  permission(appId: string, grant?: boolean): { allowed: boolean };
  /** a connector changed or went: its resources are read afresh */
  forget(connectorId: string): void;
  /** the gateway's `/mcp-apps/…` requests (true: answered here) */
  serve(req: IncomingMessage, res: ServerResponse): boolean;
}

/** An error the gateway passes on with its code (`forbidden`, `not_found`, `invalid_params`). */
export class McpAppsError extends Error {
  constructor(public code: string, message: string) { super(message); this.name = 'McpAppsError'; }
}

/** The headers an app's document is served with. */
export function documentHeaders(csp: ResourceCsp | undefined): Record<string, string> {
  return {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': buildCsp(csp),
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-resource-policy': 'same-origin',
  };
}

const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T> => new Promise<T>((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`timed out after ${ms / 1000}s`)), ms);
  t.unref?.();
  p.then((v) => { clearTimeout(t); resolve(v); }, (e: unknown) => { clearTimeout(t); reject(e); });
});

const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** A `ui/message`'s content as a chat message: its text blocks, and its pictures (base64 PNG, JPEG, GIF or WebP). */
export function messageFrom(content: unknown[]): { text: string; images: { mimeType: string; data: string }[] } {
  const texts: string[] = [];
  const images: { mimeType: string; data: string }[] = [];
  for (const raw of content) {
    const c = raw as { type?: unknown; text?: unknown; data?: unknown; mimeType?: unknown } | null;
    if (c?.type === 'text' && typeof c.text === 'string' && c.text.trim()) texts.push(c.text);
    else if (c?.type === 'image' && typeof c.data === 'string' && typeof c.mimeType === 'string' && /^image\/(png|jpeg|gif|webp)$/.test(c.mimeType) && images.length < MESSAGE_IMAGES_MAX) images.push({ mimeType: c.mimeType, data: c.data });
  }
  const text = texts.join('\n\n').trim();
  if (text.length > MESSAGE_MAX_CHARS) throw new McpAppsError('invalid_params', `The app's message is longer than ${MESSAGE_MAX_CHARS} characters.`);
  if (!text && !images.length) throw new McpAppsError('invalid_params', 'The app sent an empty message.');
  return { text, images };
}

export function createMcpAppsHost(core: McpAppsCore): McpAppsHostApi {
  const dir = join(core.paths.dataDir, 'mcp-apps');
  const cache = new ResourceCache({ dir: join(dir, 'html'), read: (id, uri) => core.s.connectors.readResource(id, uri) });
  const store = new AppStore(join(dir, 'apps.json'));
  /** this run's key for the apps' view links: a link opens that one app, never anything else */
  const viewKey = randomBytes(32);
  const keyOf = (appId: string) => createHmac('sha256', viewKey).update(appId).digest('base64url');

  const record = (appId: string): AppRecord => {
    const r = store.get(appId);
    if (!r) throw new McpAppsError('not_found', 'That app is no longer here.');
    return r;
  };
  const gate = (r: AppRecord) => {
    if (!store.allowed(r)) throw new McpAppsError('forbidden', `The person hasn't allowed ${r.connector}'s app to act in this chat.`);
  };

  async function show(o: ToolCallInfo, resource: Promise<StoredResource>, raw: unknown): Promise<void> {
    const uri = o.tool.ui!.resourceUri!;
    let r: StoredResource;
    try { r = await withTimeout(resource, READ_WAIT_MS); }
    catch (e) { core.log.warn(`mcp-apps: ${o.connector}'s ${uri} can't be shown`, errMsg(e)); return; }
    const appId = `app_${randomBytes(12).toString('hex')}`;
    const result = keptResult(raw);
    const tool: ToolInfo = { name: o.tool.name, ...(o.tool.title ? { title: o.tool.title } : {}), ...(o.tool.description ? { description: o.tool.description } : {}), inputSchema: o.tool.inputSchema };
    store.put({ appId, threadId: o.threadId, botId: o.botId, connectorId: o.connectorId, connector: o.connector, uri, sha: r.sha, ui: r.ui, tool, createdAt: Date.now() });
    // the specification's audit trail: what each app was allowed to reach, and what it asked for that wasn't honoured
    const dropped = Object.values(r.ui.csp ?? {}).flatMap((l) => cleanOrigins(l).dropped);
    core.log.info(`mcp-apps: ${o.connector} shows ${uri} (${r.size} bytes) for ${o.tool.name}; policy: ${buildCsp(r.ui.csp)}${dropped.length ? `; refused origins: ${dropped.join(' ')}` : ''}`);
    const text = resultText(result).slice(0, TEXT_KEPT);
    const part: AppPart = {
      type: 'app', appId, connector: o.connector, tool: o.tool.name, ...(o.tool.title ? { title: o.tool.title } : {}), uri,
      input: keptInput(o.args), result, text, ...(r.ui.prefersBorder !== undefined ? { prefersBorder: r.ui.prefersBorder } : {}),
    };
    try {
      const { messageId } = core.s.chat.appendPart(o.threadId, part);
      core.s.channels.said(messageId, fallbackLine({ connector: o.connector, tool: o.tool.title ?? o.tool.name, text }));
    } catch (e) { core.log.warn(`mcp-apps: ${o.connector}'s app couldn't join the chat`, errMsg(e)); }
  }

  return {
    capabilities: clientCapabilities,
    toolUi,

    toolCall(o) {
      if (!o.tool.ui?.resourceUri) return undefined;
      // read beside the call (the specification's lifecycle: the tool runs while its view gets ready)
      const resource = cache.get(o.connectorId, o.tool.ui.resourceUri);
      resource.catch(() => undefined);
      return (raw) => show(o, resource, raw);
    },

    view(appId) {
      const r = record(appId);
      const permissions = grantedPermissions(r.ui.permissions);
      return {
        path: `${PATH_PREFIX}${encodeURIComponent(appId)}?v=${keyOf(appId)}`,
        tool: r.tool, csp: approvedCsp(r.ui.csp), permissions, allow: allowAttribute(permissions),
        ...(r.ui.prefersBorder !== undefined ? { prefersBorder: r.ui.prefersBorder } : {}),
      };
    },

    async call(appId, name, args) {
      const r = record(appId);
      gate(r);
      core.log.info(`mcp-apps: ${r.connector}'s app calls ${name}`);
      return keptResult(await core.s.connectors.appCall(r.connectorId, r.botId, name, args));
    },

    async message(appId, content) {
      const r = record(appId);
      gate(r);
      const { text, images } = messageFrom(content);
      core.log.info(`mcp-apps: ${r.connector}'s app writes in the chat`);
      core.s.chat.send({ threadId: r.threadId, text, attachments: [], images }, 'desktop');
      return { ok: true };
    },

    permission(appId, grant) {
      const r = record(appId);
      if (grant) { store.allow(r); core.log.info(`mcp-apps: the person allowed ${r.connector}'s app (${r.uri}) in a chat`); }
      return { allowed: store.allowed(r) };
    },

    forget(connectorId) { cache.forget(connectorId); },

    serve(req, res) {
      const url = req.url ?? '';
      if (!url.startsWith(PATH_PREFIX)) return false;
      const notFound = () => { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }); res.end('Not found'); };
      if (req.method !== 'GET' && req.method !== 'HEAD') { notFound(); return true; }
      const u = new URL(url, 'http://gateway');
      let appId: string;
      try { appId = decodeURIComponent(u.pathname.slice(PATH_PREFIX.length)); } catch { notFound(); return true; }
      const want = Buffer.from(keyOf(appId));
      const got = Buffer.from(u.searchParams.get('v') ?? '');
      const r = got.length === want.length && timingSafeEqual(got, want) ? store.get(appId) : undefined;
      const html = r ? cache.html(r.sha) : null;
      if (!r || html === null) { notFound(); return true; }
      res.writeHead(200, documentHeaders(r.ui.csp));
      res.end(req.method === 'HEAD' ? undefined : html);
      return true;
    },
  };
}
