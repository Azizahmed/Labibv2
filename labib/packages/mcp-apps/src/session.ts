/**
 * The host's side of one view's conversation (JSON-RPC 2.0 over postMessage, apps.mdx "Communication Protocol"), kept
 * apart from the DOM: the window hands it each message the frame posts (`handle`) and gives it a way to post back
 * (`post`); everything the host does for the view comes in as functions (`HostSessionDeps`).
 *
 * The lifecycle the specification sets: the view asks `ui/initialize` and is answered with the host's info,
 * capabilities and context; it says `ui/notifications/initialized`; only then does the host send anything of its own:
 * the tool's input (`ui/notifications/tool-input`, once), then its result (`ui/notifications/tool-result`), and later
 * context changes (`ui/notifications/host-context-changed`). Before the frame goes, `ui/resource-teardown`.
 *
 * What the view may ask: `tools/call` (its own server's tools, as the host allows), `ui/open-link`, `ui/message`,
 * `ui/request-display-mode` (inline is the only mode here), `ping`; and say: `ui/notifications/size-changed`,
 * `notifications/message`. Anything else asked gets "Method not found" (-32601); a malformed request "Invalid
 * Request" (-32600), wrong parameters "Invalid params" (-32602), and a refusal or failure the specification's
 * implementation-defined -32000.
 */
import { PROTOCOL_VERSION, type ToolInfo, type ToolResult } from './spec';

export type JsonRpcId = string | number;
export interface JsonRpcError { code: number; message: string; data?: unknown }
export interface JsonRpcMessage {
  jsonrpc: '2.0';
  id?: JsonRpcId;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: JsonRpcError;
}

export const RPC_INVALID_REQUEST = -32600;
export const RPC_METHOD_NOT_FOUND = -32601;
export const RPC_INVALID_PARAMS = -32602;
export const RPC_INTERNAL = -32603;
/** the specification's implementation-defined error: denied, or failed */
export const RPC_DENIED = -32000;

/** An answer the view gets as a JSON-RPC error with this code. */
export class AppRpcError extends Error {
  constructor(public code: number, message: string) { super(message); this.name = 'AppRpcError'; }
}

export type DisplayMode = 'inline' | 'fullscreen' | 'pip';

/** `McpUiHostContext`, the fields Labib sends. */
export interface HostContext {
  toolInfo?: { id?: JsonRpcId; tool: ToolInfo };
  theme?: 'light' | 'dark';
  styles?: { variables?: Record<string, string | undefined>; css?: { fonts?: string } };
  displayMode?: DisplayMode;
  availableDisplayModes?: DisplayMode[];
  containerDimensions?: { width?: number; maxWidth?: number; height?: number; maxHeight?: number };
  locale?: string;
  timeZone?: string;
  userAgent?: string;
  platform?: 'web' | 'desktop' | 'mobile';
  deviceCapabilities?: { touch?: boolean; hover?: boolean };
  [key: string]: unknown;
}

export interface HostSessionDeps {
  /** posts a message to the view */
  post(msg: JsonRpcMessage): void;
  hostInfo: { name: string; version: string };
  /** `McpUiHostCapabilities` as the view is told them */
  hostCapabilities: Record<string, unknown>;
  /** the context at the moment the view initializes */
  hostContext(): HostContext;
  toolInput: Record<string, unknown>;
  /** the tool's result, when it is already known (else `toolResult()` later) */
  toolResult?: ToolResult;
  /** `tools/call` for the view (the permission gate and the server's rules are the caller's to apply) */
  callTool(name: string, args: Record<string, unknown>): Promise<ToolResult>;
  openLink(url: string): Promise<void>;
  /** `ui/message`: the content written into the chat as the person */
  sendMessage(content: unknown[]): Promise<void>;
  sizeChanged(size: { width?: number; height?: number }): void;
  log?(level: string, data: unknown): void;
  now?: () => number;
}

/** links the view may ask to open (in the person's browser): the web and mail */
const LINK = /^(https?:\/\/|mailto:)/i;
/** a view may ask to open a link at most this often (it can't open anything by itself) */
export const OPEN_GAP_MS = 1000;
/** the most of a view's tool calls under way at once */
export const CALLS_MAX = 8;
const TEARDOWN_WAIT_MS = 500;
const URL_MAX = 8192;

/** methods of the specification and of MCP that Labib's host doesn't offer (it advertises none of them) */
const NOT_OFFERED: Record<string, string> = {
  'ui/update-model-context': 'Labib does not take model context from apps',
  'ui/download-file': 'Labib does not download files for apps',
  'resources/read': 'Labib does not read resources for apps',
  'resources/list': 'Labib does not list resources for apps',
  'resources/templates/list': 'Labib does not list resources for apps',
  'tools/list': 'Labib does not list tools for apps',
  'sampling/createMessage': 'Labib does not sample for apps',
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isId = (v: unknown): v is JsonRpcId => typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v));
const size = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(v, 100_000) : undefined);

type State = 'new' | 'initializing' | 'ready' | 'closed';

export class AppHostSession {
  private state: State = 'new';
  private result: ToolResult | undefined;
  private resultSent = false;
  private pendingContext: HostContext | null = null;
  private lastOpen = -Infinity;
  private calls = 0;
  private nextId = 1;
  private waiting = new Map<JsonRpcId, (m: JsonRpcMessage) => void>();
  private readonly now: () => number;
  /** what the view said of itself in `ui/initialize` */
  appInfo: { name?: string; version?: string } = {};
  appDisplayModes: DisplayMode[] | undefined;

  constructor(private d: HostSessionDeps) {
    this.result = d.toolResult;
    this.now = d.now ?? Date.now;
  }

  get ready(): boolean { return this.state === 'ready'; }

  /** One message from the view. Resolves once it has been answered (tests wait on it). */
  async handle(data: unknown): Promise<void> {
    if (this.state === 'closed') return;
    if (!isObj(data) || data.jsonrpc !== '2.0') {
      // not JSON-RPC at all: a request that can be answered is told so, anything else is left alone
      if (isObj(data) && isId(data.id) && typeof data.method === 'string') this.error(data.id, RPC_INVALID_REQUEST, 'Invalid Request: jsonrpc must be "2.0"');
      return;
    }
    const { id, method } = data;
    if (method === undefined) {
      // an answer to the host's own request
      if (isId(id)) { const w = this.waiting.get(id); if (w) { this.waiting.delete(id); w(data as unknown as JsonRpcMessage); } }
      return;
    }
    if (typeof method !== 'string' || (id !== undefined && !isId(id))) {
      if (isId(id)) this.error(id, RPC_INVALID_REQUEST, 'Invalid Request');
      return;
    }
    if (id === undefined) { this.notification(method, data.params); return; }
    try {
      this.reply(id, await this.request(method, data.params));
    } catch (e) {
      if (e instanceof AppRpcError) this.error(id, e.code, e.message);
      else this.error(id, RPC_DENIED, e instanceof Error ? e.message : String(e));
    }
  }

  /** The tool's result, when it comes after the view was set up (sent once the view is ready). */
  toolResult(r: ToolResult): void {
    this.result = r;
    if (this.state === 'ready' && !this.resultSent) this.sendResult();
  }

  /** Part of the host's context changed (theme, size): the view is told once it is ready. */
  contextChanged(partial: HostContext): void {
    if (this.state === 'closed') return;
    if (this.state !== 'ready') { this.pendingContext = { ...this.pendingContext, ...partial }; return; }
    this.notify('ui/notifications/host-context-changed', partial);
  }

  /** The frame is about to go: the view is asked to wrap up (`ui/resource-teardown`), and not waited on for long. */
  async teardown(): Promise<void> {
    if (this.state !== 'ready') { this.state = 'closed'; return; }
    const id = `host-${this.nextId++}`;
    const answered = new Promise<void>((resolve) => {
      const t = setTimeout(() => { this.waiting.delete(id); resolve(); }, TEARDOWN_WAIT_MS);
      this.waiting.set(id, () => { clearTimeout(t); resolve(); });
    });
    this.d.post({ jsonrpc: '2.0', id, method: 'ui/resource-teardown', params: {} });
    await answered;
    this.state = 'closed';
  }

  /** The conversation stops (the frame went somewhere else, or is gone): nothing more is sent or answered. */
  close(): void { this.state = 'closed'; this.waiting.clear(); }

  /* ------------------------------------------------------------------ */

  private async request(method: string, params: unknown): Promise<unknown> {
    const p = isObj(params) ? params : {};
    if (params !== undefined && !isObj(params)) throw new AppRpcError(RPC_INVALID_PARAMS, 'Invalid params: an object is expected');
    switch (method) {
      case 'ui/initialize': return this.initialize(p);
      case 'ping': return {};
    }
    if (NOT_OFFERED[method]) throw new AppRpcError(RPC_METHOD_NOT_FOUND, `Method not found: ${method} (${NOT_OFFERED[method]})`);
    const known = method === 'tools/call' || method === 'ui/open-link' || method === 'ui/message' || method === 'ui/request-display-mode';
    if (!known) throw new AppRpcError(RPC_METHOD_NOT_FOUND, `Method not found: ${method}`);
    if (this.state === 'new') throw new AppRpcError(RPC_INVALID_REQUEST, 'Invalid Request: send ui/initialize first');
    switch (method) {
      case 'tools/call': {
        if (typeof p.name !== 'string' || !p.name || p.name.length > 128) throw new AppRpcError(RPC_INVALID_PARAMS, 'Invalid params: name must be a tool name');
        if (p.arguments !== undefined && !isObj(p.arguments)) throw new AppRpcError(RPC_INVALID_PARAMS, 'Invalid params: arguments must be an object');
        if (this.calls >= CALLS_MAX) throw new AppRpcError(RPC_DENIED, 'Too many tool calls at once');
        this.calls++;
        try { return await this.d.callTool(p.name, (p.arguments as Record<string, unknown> | undefined) ?? {}); }
        finally { this.calls--; }
      }
      case 'ui/open-link': {
        if (typeof p.url !== 'string' || p.url.length > URL_MAX || !LINK.test(p.url)) throw new AppRpcError(RPC_INVALID_PARAMS, 'Invalid URL: only http, https and mailto links open');
        try { new URL(p.url); } catch { throw new AppRpcError(RPC_INVALID_PARAMS, 'Invalid URL'); }
        if (this.now() - this.lastOpen < OPEN_GAP_MS) throw new AppRpcError(RPC_DENIED, 'Policy violation: one link a second');
        this.lastOpen = this.now();
        await this.d.openLink(p.url);
        return {};
      }
      case 'ui/message': {
        if (p.role !== 'user') throw new AppRpcError(RPC_INVALID_PARAMS, 'Invalid message format: role must be "user"');
        // the stable text shows a single block; the schema an array of them
        const content = Array.isArray(p.content) ? p.content : isObj(p.content) ? [p.content] : null;
        if (!content?.length) throw new AppRpcError(RPC_INVALID_PARAMS, 'Invalid message format: content is required');
        await this.d.sendMessage(content);
        return {};
      }
      case 'ui/request-display-mode':
        // the chat shows apps inline only: the mode that is set, whatever was asked
        return { mode: 'inline' };
    }
    throw new AppRpcError(RPC_METHOD_NOT_FOUND, `Method not found: ${method}`);
  }

  private initialize(p: Record<string, unknown>): unknown {
    if (isObj(p.appInfo)) this.appInfo = { ...(typeof p.appInfo.name === 'string' ? { name: p.appInfo.name } : {}), ...(typeof p.appInfo.version === 'string' ? { version: p.appInfo.version } : {}) };
    const caps = isObj(p.appCapabilities) ? p.appCapabilities : {};
    if (Array.isArray(caps.availableDisplayModes)) this.appDisplayModes = caps.availableDisplayModes.filter((m): m is DisplayMode => m === 'inline' || m === 'fullscreen' || m === 'pip');
    if (this.state === 'new') this.state = 'initializing';
    this.pendingContext = null;
    return { protocolVersion: PROTOCOL_VERSION, hostInfo: this.d.hostInfo, hostCapabilities: this.d.hostCapabilities, hostContext: this.d.hostContext() };
  }

  private notification(method: string, params: unknown): void {
    const p = isObj(params) ? params : {};
    switch (method) {
      case 'ui/notifications/initialized': {
        if (this.state !== 'initializing') return;
        this.state = 'ready';
        this.notify('ui/notifications/tool-input', { arguments: this.d.toolInput });
        if (this.result) this.sendResult();
        if (this.pendingContext) { const c = this.pendingContext; this.pendingContext = null; this.notify('ui/notifications/host-context-changed', c); }
        return;
      }
      case 'ui/notifications/size-changed': {
        const width = size(p.width);
        const height = size(p.height);
        if (width !== undefined || height !== undefined) this.d.sizeChanged({ ...(width !== undefined ? { width } : {}), ...(height !== undefined ? { height } : {}) });
        return;
      }
      case 'notifications/message':
        this.d.log?.(typeof p.level === 'string' ? p.level : 'info', p.data);
        return;
      default:
        // `ui/notifications/request-teardown` (an inline app stays), sandbox-proxy messages, anything new: nothing to do
        return;
    }
  }

  private sendResult(): void {
    this.resultSent = true;
    this.notify('ui/notifications/tool-result', this.result);
  }

  private notify(method: string, params: unknown): void {
    if (this.state === 'closed') return;
    this.d.post({ jsonrpc: '2.0', method, params });
  }

  private reply(id: JsonRpcId, result: unknown): void {
    if (this.state === 'closed') return;
    this.d.post({ jsonrpc: '2.0', id, result });
  }

  private error(id: JsonRpcId, code: number, message: string): void {
    if (this.state === 'closed') return;
    this.d.post({ jsonrpc: '2.0', id, error: { code, message } });
  }
}
