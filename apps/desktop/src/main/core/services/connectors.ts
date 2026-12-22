/**
 * Custom connectors (Settings › Apps › Custom connectors): MCP servers the person adds themselves. A remote one is
 * reached at its address over streamable HTTP or SSE, with the headers they gave and, when the server asks for one,
 * the standard MCP sign-in (`mcpRemote.ts`: the server names its authorization server, AppuBot registers itself,
 * PKCE, refresh tokens). A local one is a command AppuBot starts on this computer and talks to over stdio.
 *
 * AppuBot is the MCP client here, not the agents: the bridge every agent already loads offers each connector's tools
 * that are switched on, to the bots allowed to use it (`agent.connectors.tools`, named `<connector>__<tool>`), and runs
 * them through this service (`agent.connectors.call`). So every agent gets them the same way, a switched-off tool or a
 * bot that isn't allowed never sees it, and no header, variable or token reaches an agent, its config files or a log.
 *
 * Kept in `<dataDir>/connectors.json` (0600). Header values, environment values and sign-in tokens are sealed with the
 * OS keychain (`deps.secretBox`, as the Vault's are) where there is one; the wire only names them.
 */
import { createHash, randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { getPathString, resolveExecutable } from '@appubot/agent-runtime';
import {
  newId, type Connector, type ConnectorBots, type ConnectorReason, type ConnectorReasonCode, type ConnectorStatus, type MethodParams, type MethodResult,
} from '@appubot/protocol';
import type { CoreCtx } from '../context';
import type { SecretSource } from '../sync/secretSource'; // LABIB: one synced Labib
import { SignInUnsure, renewEarly, renewShared } from '../sync/shelf'; // LABIB: a sign-in two copies share
import { JsonFile } from '../store';
import { errMsg, notFound, RpcError } from '../util';
import { pkce } from './composioConnect';
import { RemoteHttpError, remoteMcp, type RemoteClient, type RemoteMcp, type RemoteSignIn } from './mcpRemote';

const FILE = 'connectors.json';
/** a local server started with npx may first download its package */
const CONNECT_TIMEOUT_MS = 60_000;
const LIST_TIMEOUT_MS = 30_000;
/** a tool may take its time (a search over a large account, a report) */
const CALL_TIMEOUT_MS = 3 * 60_000;
const TOOL_PAGES_MAX = 10;
const TOOLS_MAX = 500;
const SIGN_IN_TIMEOUT_MS = 10 * 60_000;
const REFRESH_EARLY_MS = 60_000;
/** the most of a local server's own complaints kept, for the reason it stopped */
const STDERR_KEPT = 2_000;
/** a tool's whole name as an agent sees it stays within what model APIs take (64), with `mcp__appubot__` before it */
const AGENT_NAME_MAX = 50;
const DESCRIPTION_MAX = 1_000;
const ANSWER_MAX_CHARS = 200_000;

/** A saved secret: sealed by the keychain (`enc`), else as typed (the file is this user's only). */
interface Sealed { v: string; enc?: boolean }

interface StoredTool {
  name: string; title?: string; description?: string; inputSchema?: Record<string, unknown>;
  // LABIB: MCP Apps: the tool's own interface (`_meta.ui.resourceUri`) and who may call it (`_meta.ui.visibility`)
  ui?: { resourceUri?: string; visibility?: ('model' | 'app')[] };
}

interface StoredConnector {
  id: string;
  name: string;
  transport: Connector['transport'];
  url?: string;
  command?: string;
  args: string[];
  headers: { name: string; value?: Sealed }[];
  env: { name: string; value?: Sealed }[];
  bots: ConnectorBots;
  /** tools switched off, by name */
  off: string[];
  /** its tools as it last listed them (the bridge offers these, so a bot's tools don't wait on the server) */
  tools: StoredTool[];
  server?: { name: string; version?: string };
  /** the standard MCP sign-in, when the server asked for one */
  oauth?: {
    at: RemoteSignIn;
    client: Omit<RemoteClient, 'clientSecret'> & { clientSecret?: Sealed; redirectUri: string };
    tokens?: { accessToken: Sealed; refreshToken?: Sealed; expiresAt?: number };
    account?: string;
  };
  createdAt: number;
}

interface StoredConnectors { connectors: StoredConnector[] }

/** A live connection to a connector's server. */
interface Link { client: Client; close: () => Promise<void> }

interface Live {
  status: ConnectorStatus;
  /** LABIB: why it can't be used now, as a code (the wire's `reason`, and `error` in English) (#84) */
  reason?: ConnectorReason;
  link?: Promise<Link>;
  /** what a local server said on stderr lately */
  stderr: string;
}

interface SignIn { id: string; verifier: string; at: RemoteSignIn; client: NonNullable<StoredConnector['oauth']>['client']; timer: ReturnType<typeof setTimeout> }

/** A name as a bot's tool names use it: lowercase letters, digits and single underscores. */
export function connectorSlug(name: string): string {
  return name.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20).replace(/_+$/, '') || 'connector';
}

/** A tool's name as an agent is offered it: `<connector>__<tool>`, within AGENT_NAME_MAX (a short hash keeps long ones apart). */
export function agentToolName(slug: string, tool: string): string {
  const full = `${slug}__${tool.replace(/[^A-Za-z0-9_-]+/g, '_')}`;
  if (full.length <= AGENT_NAME_MAX) return full;
  const hash = createHash('sha256').update(tool).digest('hex').slice(0, 6);
  return `${full.slice(0, AGENT_NAME_MAX - 7)}_${hash}`;
}

/** Whether a bot may use a connector. */
export function botMayUse(bots: ConnectorBots, botId: string): boolean {
  return bots === 'all' || bots.includes(botId);
}

/** LABIB: a connector whose saved values or sign-in the key here can't open (#81); in Arabic by @labib/outward `CORE_ERRORS` */
export const CONNECTOR_LOCKED = 'Its saved values or sign-in can’t be opened on this computer. Enter them again, or sign in again.';

/**
 * LABIB (#84): each reason's English, as the core has always said it (the wire's `error`, a bot's failed call). The
 * window says the code in its own language (`labib.ft.cn.err.<code>` in @labib/ui, the same English); `{detail}`, what
 * the server or its process said, follows it, or is the whole English where the code alone says nothing.
 */
export const CONNECTOR_REASONS_EN: Record<ConnectorReasonCode, string> = {
  locked: CONNECTOR_LOCKED,
  noCommand: 'Couldn\'t start “{command}”: there\'s no such command on this computer.',
  notAllowedToRun: 'Couldn\'t start “{command}”: it isn\'t allowed to run.',
  noAnswer: 'It started but didn’t answer within a minute.',
  stopped: 'It stopped before answering.',
  startFailed: 'It couldn’t start.',
  needsSignIn: 'It refused the request (HTTP 401): it needs a sign-in, or a token in its headers.',
  refused: 'It refused the request (HTTP 403): the token or account isn’t allowed to use it.',
  notMcp: 'Nothing at that address speaks MCP (HTTP {status}). Check the address, or try {other}.',
  serverProblem: 'The server had a problem (HTTP {status}). Try again later.',
  nothingAnswered: 'Nothing answered at {host}.',
  hostNotFound: 'Couldn\'t find {host}: check the address and your connection.',
  certificate: '{host}\'s certificate isn\'t trusted.',
  tooSlow: '{host} didn’t answer in time.',
  unreachable: 'Couldn\'t reach {host}.',
  failed: 'It couldn’t be reached.',
  signInEnded: 'Its sign-in ended. Sign in again.',
  signInUnfinished: 'The sign-in didn\'t finish.',
  twice: 'The header {name} is there twice.',
  twiceEnv: 'The variable {name} is there twice.',
  localNoSignIn: 'A local server has no sign-in: give it what it needs in its environment.',
  cloudSignIn: 'Sign in to this connector from Labib on your own computer: the sign-in page comes back to the computer it runs on.',
  noSignIn: '{name} doesn\'t ask for a sign-in. If it wants a token, add it as a header.',
  signInRefused: '{name} didn\'t let Labib sign in.',
  noTool: '{name} has no tool called {tool}.',
};

/** codes whose English is what the server or its process said, when it said something */
const DETAIL_ONLY = new Set<string>(['startFailed', 'failed']);

/** A reason in English: its words with its names put in, and what was said after them (or alone, `DETAIL_ONLY`). */
export function reasonText(r: ConnectorReason): string {
  const words = (CONNECTOR_REASONS_EN as Record<string, string>)[r.code] ?? r.detail ?? r.code;
  const base = words.replace(/\{(\w+)\}/g, (m, k: string) => r.params?.[k] ?? m);
  if (!r.detail) return base;
  return DETAIL_ONLY.has(r.code) ? r.detail : `${base.replace(/\.$/, '')}: ${r.detail}`;
}

/**
 * What a server or its process said, as a person may see it: no secret of the connector's (`secrets`, its values as
 * typed), no token, no address's query or account, and a file's path cut to its name (`…/secrets.key`).
 */
export function scrubDetail(text: string, secrets: readonly string[] = []): string {
  let out = text;
  for (const v of [...secrets].filter((x) => x.length >= 4).sort((a, b) => b.length - a.length)) out = out.split(v).join('•••');
  out = out
    .replace(/\b(Bearer|Basic|token|key|secret|password)([\s=:]+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1$2•••')
    .replace(/(https?:\/\/)[^\s/@]+@/g, '$1')
    .replace(/(https?:\/\/[^\s?#'"”)]+)[?#][^\s'"”)]*/g, '$1')
    .replace(/(^|[\s'"“‘(=,])((?:[A-Za-z]:|~)?(?:[\\/][^\s\\/'"”’),:]+){2,})/g, (_m, pre: string, path: string) => `${pre}…${path.includes('\\') && !path.includes('/') ? '\\' : '/'}${path.split(/[\\/]/).pop()}`);
  return out.replace(/\s+/g, ' ').trim().slice(0, 300);
}

/** a command as a person typed it, by its name alone (a path to it says where it lives) */
const commandName = (command: string | undefined): string => (command ?? '').trim().split(/[\\/]/).pop() || (command ?? '');

/** Why a connector can't be used, as a code with its names, from what went wrong while reaching it. */
export function connectorReason(e: unknown, c: Pick<StoredConnector, 'transport' | 'url' | 'command'>, stderr = '', secrets: readonly string[] = []): ConnectorReason {
  // LABIB: a saved value the key here can't open says so (its ENOENT is the key's file, not a missing command) (#81)
  if ((e as { locked?: unknown })?.locked) return { code: 'locked' };
  const msg = errMsg(e);
  const code = (e as { code?: unknown })?.code;
  // what it says and what it was caused by (fetch's `cause`, a connection's several tries)
  const parts: string[] = [];
  const walk = (x: unknown, depth: number) => {
    if (!x || typeof x !== 'object' || depth > 4) return;
    parts.push(`${errMsg(x)} ${String((x as { code?: unknown }).code ?? '')}`);
    walk((x as { cause?: unknown }).cause, depth + 1);
    for (const y of (x as { errors?: unknown[] }).errors ?? []) walk(y, depth + 1);
  };
  walk(e, 0);
  const all = parts.join(' ') || msg;
  const host = c.url ? (() => { try { return new URL(c.url).host; } catch { return scrubDetail(c.url); } })() : '';
  const lastSaid = stderr.trim().split('\n').map((l) => l.trim()).filter(Boolean).slice(-1)[0];
  const said = (text: string): { detail?: string } => { const d = scrubDetail(text, secrets); return d ? { detail: d } : {}; };
  if (c.transport === 'stdio') {
    const command = { command: commandName(c.command) };
    // Windows starts a command through cmd.exe, which says so itself instead of failing with ENOENT
    if (/ENOENT/.test(all) || /is not recognized as an internal or external command/i.test(stderr)) return { code: 'noCommand', params: command };
    if (/EACCES/.test(all)) return { code: 'notAllowedToRun', params: command };
    if (/timed out|timeout/i.test(all)) return { code: 'noAnswer' };
    if (/closed|exited|EPIPE/i.test(all)) return { code: 'stopped', ...(lastSaid ? said(lastSaid.slice(0, 200)) : {}) };
    return { code: 'startFailed', ...said(lastSaid ? `${msg.slice(0, 160)} (${lastSaid.slice(0, 160)})` : msg.slice(0, 300)) };
  }
  const status = typeof code === 'number' ? code : Number(/HTTP (\d{3})/.exec(all)?.[1] ?? /\b(40[0-9]|50[0-9])\b/.exec(all)?.[1] ?? NaN);
  if (/Unauthorized/i.test(all) || status === 401) return { code: 'needsSignIn' };
  if (status === 403) return { code: 'refused' };
  if (status === 404 || status === 405) return { code: 'notMcp', params: { status: String(status), other: c.transport === 'http' ? 'SSE' : 'streamable HTTP' } };
  if (status >= 500) return { code: 'serverProblem', params: { status: String(status) } };
  if (/ECONNREFUSED|ECONNRESET/.test(all)) return { code: 'nothingAnswered', params: { host } };
  if (/ENOTFOUND|EAI_AGAIN/.test(all)) return { code: 'hostNotFound', params: { host } };
  if (/CERT|certificate|self.signed/i.test(all)) return { code: 'certificate', params: { host } };
  if (/timed out|timeout|aborted/i.test(all)) return { code: 'tooSlow', params: { host } };
  if (/fetch failed/i.test(all)) return { code: 'unreachable', params: { host } };
  return { code: 'failed', ...said(msg.slice(0, 300)) };
}

/** Why a connector can't be used, in plain English words (a bot's failed call, the wire's `error`). */
export function plainReason(e: unknown, c: Pick<StoredConnector, 'transport' | 'url' | 'command'>, stderr = '', secrets: readonly string[] = []): string {
  return reasonText(connectorReason(e, c, stderr, secrets));
}

/** LABIB (#84): a refusal of the editor's calls with its code, for the window to say in its own language */
const refusal = (rpcCode: string, reason: ConnectorReason): RpcError => new RpcError(rpcCode, reasonText(reason), { reason });

/** A tool's answer as the bridge hands it on: text and pictures, anything else said in words. */
export function answerContent(res: { content?: unknown; structuredContent?: unknown; toolResult?: unknown }): MethodResult<'agent.connectors.call'>['content'] {
  const out: MethodResult<'agent.connectors.call'>['content'] = [];
  for (const raw of Array.isArray(res.content) ? res.content : []) {
    const c = raw as Record<string, unknown>;
    if (c.type === 'text' && typeof c.text === 'string') out.push({ type: 'text', text: c.text });
    else if (c.type === 'image' && typeof c.data === 'string' && typeof c.mimeType === 'string') out.push({ type: 'image', data: c.data, mimeType: c.mimeType });
    else if (c.type === 'resource' && c.resource && typeof (c.resource as { text?: unknown }).text === 'string') out.push({ type: 'text', text: (c.resource as { text: string }).text });
    else if (c.type === 'resource' || c.type === 'resource_link') {
      const r = (c.type === 'resource' ? c.resource : c) as { uri?: unknown; name?: unknown };
      out.push({ type: 'text', text: `[${c.type === 'resource' ? 'resource' : 'link'}: ${String(r.name ?? r.uri ?? '')}${r.uri && r.name ? ` (${String(r.uri)})` : ''}]` });
    } else if (c.type === 'audio') out.push({ type: 'text', text: '[audio the tool returned]' });
  }
  if (!out.length && res.structuredContent !== undefined) out.push({ type: 'text', text: JSON.stringify(res.structuredContent) });
  if (!out.length && res.toolResult !== undefined) out.push({ type: 'text', text: JSON.stringify(res.toolResult) });
  let room = ANSWER_MAX_CHARS;
  return out.map((c) => {
    if (c.type !== 'text') return c;
    const text = c.text.length > room ? `${c.text.slice(0, Math.max(0, room))}… (cut: the answer was longer)` : c.text;
    room = Math.max(0, room - c.text.length);
    return { type: 'text' as const, text };
  });
}

/** `http(s)://…` or an error worded for people. */
function cleanUrl(raw: string | undefined): string {
  let u: URL;
  try { u = new URL((raw ?? '').trim()); } catch { throw new RpcError('invalid_params', 'Enter the server’s address, like https://example.com/mcp.'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new RpcError('invalid_params', 'The address should start with https:// or http://.');
  u.hash = '';
  return u.toString();
}

const withTimeout = <T>(p: Promise<T>, ms: number, what: string): Promise<T> => new Promise<T>((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`${what} timed out`)), ms);
  t.unref?.();
  p.then((v) => { clearTimeout(t); resolve(v); }, (e: unknown) => { clearTimeout(t); reject(e); });
});

export class ConnectorsService {
  private file: JsonFile<StoredConnectors>;
  private live = new Map<string, Live>();
  private signIns = new Map<string, SignIn>();
  private refreshing = new Map<string, Promise<void>>();
  private api: RemoteMcp;

  constructor(private ctx: CoreCtx) {
    this.file = new JsonFile<StoredConnectors>(join(ctx.paths.dataDir, FILE), () => ({ connectors: [] }), 150, ctx.log, (raw) => ({
      connectors: Array.isArray((raw as StoredConnectors)?.connectors) ? (raw as StoredConnectors).connectors : [],
    }), 0o600);
    this.sealPlain();
    this.file.onWrite = () => this.synced.onWrite?.(); // LABIB
    // a server on this computer may have its sign-in on this computer too (http://localhost)
    this.api = ctx.deps.remoteMcp?.() ?? remoteMcp(ctx.deps.fetch ?? fetch, { loopback: true });
  }

  /** LABIB: the connectors as they sync, their values and sign-ins opened (docs/SYNC-PLAN.md, Phase 4) */
  readonly synced: SecretSource = {
    onWrite: null,
    flush: () => this.file.flush(),
    read: () => this.all().map((c) => {
      const { id, headers, env, oauth, ...fields } = c;
      const locked: string[] = [];
      const opened = (f: string, make: () => unknown) => { try { const v = make(); if (v !== undefined) (fields as Record<string, unknown>)[f] = v; } catch { locked.push(f); } };
      const plain = (l: { name: string; value?: Sealed }[]) => l.map((h) => ({ name: h.name, ...(h.value ? { value: this.open(h.value) } : {}) }));
      opened('headers', () => plain(headers));
      opened('env', () => plain(env));
      opened('oauth', () => oauth && {
        ...oauth, client: this.openClientKept(oauth.client),
        ...(oauth.tokens ? { tokens: { ...oauth.tokens, accessToken: this.open(oauth.tokens.accessToken), ...(oauth.tokens.refreshToken ? { refreshToken: this.open(oauth.tokens.refreshToken) } : {}) } } : {}),
      });
      return { id, fields, ...(locked.length ? { locked } : {}) };
    }),
    write: (records, changed) => {
      const before = new Map(this.all().map((c) => [c.id, c]));
      const sealAll = (l: unknown) => (Array.isArray(l) ? l as { name: string; value?: string }[] : []).map((h) => ({ name: h.name, ...(h.value !== undefined ? { value: this.seal(h.value) } : {}) }));
      const next = records.map((r): StoredConnector => {
        const had = before.get(r.id);
        if (had && !changed.has(r.id)) return had;
        const { headers, env, oauth, ...rest } = r.fields;
        const o = oauth as { client: { clientSecret?: string }; tokens?: { accessToken: string; refreshToken?: string } } | undefined;
        return {
          args: [], off: [], bots: 'all', tools: [], ...rest, id: r.id,
          headers: r.locked?.includes('headers') ? had?.headers ?? [] : sealAll(headers),
          env: r.locked?.includes('env') ? had?.env ?? [] : sealAll(env),
          ...(r.locked?.includes('oauth') ? (had?.oauth ? { oauth: had.oauth } : {}) : o ? {
            oauth: {
              ...o, client: { ...o.client, ...(o.client.clientSecret ? { clientSecret: this.seal(o.client.clientSecret) } : {}) },
              ...(o.tokens ? { tokens: { ...o.tokens, accessToken: this.seal(o.tokens.accessToken), ...(o.tokens.refreshToken ? { refreshToken: this.seal(o.tokens.refreshToken) } : {}) } } : {}),
            },
          } : {}),
        } as unknown as StoredConnector;
      });
      // what it is reached with: a sign-in only renewed doesn't cut a call under way
      const how = (c: StoredConnector | undefined) => { try { return c && JSON.stringify([c.transport, c.url, c.command, c.args, c.headers.map((h) => [h.name, h.value && this.open(h.value)]), c.env.map((v) => [v.name, v.value && this.open(v.value)]), !!c.oauth?.tokens]); } catch { return ''; } };
      const again = [...changed].filter((id) => how(before.get(id)) !== how(next.find((c) => c.id === id)));
      this.file.set({ connectors: next });
      this.file.flush();
      setImmediate(() => {
        for (const id of again) {
          void this.drop(id).then(() => {
            if (this.all().some((c) => c.id === id)) return this.reach(id);
            this.live.delete(id);
            return undefined;
          }).catch(() => undefined);
        }
        this.emit();
      });
    },
  };

  /** Reaches every connector in the background (app start). */
  start(): void {
    for (const c of this.all()) void this.reach(c.id).catch(() => undefined);
  }

  /* ------------------------------------------------------------ the store */

  private all(): StoredConnector[] { return this.file.get().connectors; }

  private stored(id: string): StoredConnector {
    const c = this.all().find((x) => x.id === id);
    if (!c) throw notFound('Connector', id);
    return c;
  }

  private put(next: StoredConnector): void {
    this.file.update((f) => ({ connectors: f.connectors.some((c) => c.id === next.id) ? f.connectors.map((c) => (c.id === next.id ? next : c)) : [...f.connectors, next] }));
  }

  private patch(id: string, fn: (c: StoredConnector) => StoredConnector): StoredConnector | undefined {
    const c = this.all().find((x) => x.id === id);
    if (!c) return undefined;
    const next = fn(c);
    this.put(next);
    return next;
  }

  /**
   * Values kept as typed (saved while this computer had nothing to seal them with) are sealed the first time the file
   * is read with a `secretBox`, and the file is written at once without them. One that can't be sealed stays as it was.
   */
  private sealPlain(): void {
    const box = this.ctx.deps.secretBox;
    if (!box) return;
    let sealed = 0;
    const one = <T extends Sealed | undefined>(s: T): T => {
      if (!s || s.enc) return s;
      try { const v = box.encrypt(s.v); sealed++; return { v, enc: true } as T; } catch (e) {
        this.ctx.log.warn('connectors: a saved value could not be sealed; kept as it was', errMsg(e));
        return s;
      }
    };
    const next = this.all().map((c): StoredConnector => ({
      ...c,
      headers: (c.headers ?? []).map((h) => (h.value ? { ...h, value: one(h.value) } : h)),
      env: (c.env ?? []).map((e) => (e.value ? { ...e, value: one(e.value) } : e)),
      ...(c.oauth ? {
        oauth: {
          ...c.oauth,
          client: { ...c.oauth.client, ...(c.oauth.client.clientSecret ? { clientSecret: one(c.oauth.client.clientSecret) } : {}) },
          ...(c.oauth.tokens ? { tokens: { ...c.oauth.tokens, accessToken: one(c.oauth.tokens.accessToken), ...(c.oauth.tokens.refreshToken ? { refreshToken: one(c.oauth.tokens.refreshToken) } : {}) } } : {}),
        },
      } : {}),
    }));
    if (!sealed) return;
    this.file.set({ connectors: next });
    this.file.flush();
    this.ctx.log.info(`connectors: sealed ${sealed} saved value${sealed === 1 ? '' : 's'} that had been kept as typed`);
  }

  private seal(plain: string): Sealed {
    const box = this.ctx.deps.secretBox;
    return box ? { v: box.encrypt(plain), enc: true } : { v: plain };
  }

  private open(s: Sealed): string {
    if (!s.enc) return s.v;
    const box = this.ctx.deps.secretBox;
    // LABIB: one the key here can't open fails in words a person can read, never the key's error (it can name its file) (#81)
    try {
      if (!box) throw new Error('the keychain that sealed it is not available');
      return box.decrypt(s.v);
    } catch (e) {
      this.ctx.log.warn('connectors: a saved value can’t be opened on this computer', (e as { code?: unknown })?.code ?? 'the key here does not open it');
      throw Object.assign(new Error(CONNECTOR_LOCKED), { locked: true });
    }
  }

  /**
   * LABIB (#84): the connector's secrets as typed, kept out of what a server or its process said before a person or a
   * bot sees it. One the key here can't open is left out quietly (it can't be in what was said in the clear either).
   */
  private secretsOf(c: StoredConnector): string[] {
    const box = this.ctx.deps.secretBox;
    const out: string[] = [];
    const one = (s: Sealed | undefined) => { if (!s) return; try { out.push(s.enc ? box!.decrypt(s.v) : s.v); } catch { /* not opened here */ } };
    for (const h of c.headers) one(h.value);
    for (const v of c.env) one(v.value);
    one(c.oauth?.client.clientSecret);
    one(c.oauth?.tokens?.accessToken);
    one(c.oauth?.tokens?.refreshToken);
    return out;
  }

  /** what was said, as `detail`, without the connector's secrets or a file's path (#84) */
  private said(text: string, c: StoredConnector): { detail?: string } {
    const detail = scrubDetail(text, this.secretsOf(c));
    return detail ? { detail } : {};
  }

  private liveOf(id: string): Live {
    let l = this.live.get(id);
    if (!l) { l = { status: 'connecting', stderr: '' }; this.live.set(id, l); }
    return l;
  }

  /** Bot-facing slugs, unique among the connectors (two named alike get `_2`). */
  private slugs(): Map<string, string> {
    const out = new Map<string, string>();
    const taken = new Set<string>();
    for (const c of [...this.all()].sort((a, b) => a.createdAt - b.createdAt)) {
      const base = connectorSlug(c.name);
      let s = base;
      for (let n = 2; taken.has(s); n++) s = `${base}_${n}`;
      taken.add(s);
      out.set(c.id, s);
    }
    return out;
  }

  private toWire(c: StoredConnector): Connector {
    const l = this.live.get(c.id);
    const tokens = !!c.oauth?.tokens;
    let status: ConnectorStatus = l?.status ?? (c.tools.length ? 'connected' : 'connecting');
    if (!l && c.oauth && !tokens) status = 'signIn';
    return {
      id: c.id, name: c.name, transport: c.transport,
      ...(c.url ? { url: c.url } : {}), ...(c.command ? { command: c.command } : {}), args: c.args,
      headers: c.headers.map((h) => ({ name: h.name, saved: !!h.value })),
      env: c.env.map((v) => ({ name: v.name, saved: !!v.value })),
      bots: c.bots, status,
      // LABIB: the reason in English as before, and as its code for the window to say in its language (#84)
      ...(l?.reason && status !== 'connected' ? { error: reasonText(l.reason), reason: l.reason } : {}),
      ...(c.oauth ? { signedIn: tokens } : {}),
      ...(c.oauth?.account ? { account: c.oauth.account } : {}),
      ...(c.server ? { server: c.server } : {}),
      tools: c.tools.map((t) => ({ name: t.name, ...(t.title ? { title: t.title } : {}), ...(t.description ? { description: t.description } : {}), on: !c.off.includes(t.name) })),
      createdAt: c.createdAt,
    };
  }

  private emit(): void { this.ctx.bus.emit('connectors.updated', { connectors: this.all().map((c) => this.toWire(c)) }); }

  /* ------------------------------------------------------ the owner's editor */

  list(): MethodResult<'connectors.list'> {
    return { connectors: this.all().map((c) => this.toWire(c)), encrypted: !!this.ctx.deps.secretBox };
  }

  get(id: string): Connector { return this.toWire(this.stored(id)); }

  async save(p: MethodParams<'connectors.save'>): Promise<Connector> {
    const prev = p.id ? this.stored(p.id) : undefined;
    const inHeaders = p.headers ?? [];
    const inEnv = p.env ?? [];
    const remote = p.transport !== 'stdio';
    const url = remote ? cleanUrl(p.url) : undefined;
    const command = remote ? undefined : (p.command ?? '').trim();
    if (!remote && !command) throw new RpcError('invalid_params', 'Enter the command that starts the server, like npx.');
    const keep = <T extends { name: string; value?: Sealed }>(list: T[] | undefined, name: string) => list?.find((x) => x.name === name)?.value;
    const dupe = (names: string[], what: string) => {
      const seen = new Set<string>();
      for (const n of names) { const k = what === 'header' ? n.toLowerCase() : n; if (seen.has(k)) throw refusal('invalid_params', { code: what === 'header' ? 'twice' : 'twiceEnv', params: { name: n } }); seen.add(k); }
    };
    dupe(inHeaders.map((h) => h.name), 'header');
    dupe(inEnv.map((v) => v.name), 'variable');
    const headers = remote ? inHeaders.map((h) => {
      const value = h.value !== undefined ? h.value.trim() : undefined;
      const sealed = value !== undefined ? (value ? this.seal(value) : undefined) : keep(prev?.headers, h.name);
      return { name: h.name, ...(sealed ? { value: sealed } : {}) };
    }) : [];
    const env = remote ? [] : inEnv.map((v) => {
      const sealed = v.value !== undefined ? (v.value ? this.seal(v.value) : undefined) : keep(prev?.env, v.name);
      return { name: v.name, ...(sealed ? { value: sealed } : {}) };
    });
    const bots = p.bots === undefined ? prev?.bots ?? 'all' : p.bots === 'all' ? 'all' : p.bots.filter((id) => !!this.ctx.s.bots.get(id));
    // another server: its tools, switches and sign-in were the old one's
    const sameServer = !!prev && prev.transport === p.transport && prev.url === url && prev.command === command;
    const next: StoredConnector = {
      id: prev?.id ?? newId('con'), name: p.name.trim(), transport: p.transport,
      ...(url ? { url } : {}), ...(command ? { command } : {}), args: remote ? [] : (p.args ?? []).filter((a) => a.trim() !== ''),
      headers, env, bots,
      off: sameServer ? prev.off : [], tools: sameServer ? prev.tools : [],
      ...(sameServer && prev.server ? { server: prev.server } : {}),
      ...(sameServer && prev.oauth ? { oauth: prev.oauth } : {}),
      createdAt: prev?.createdAt ?? Date.now(),
    };
    this.put(next);
    await this.drop(next.id);
    this.ctx.log.info(`connectors: ${prev ? 'changed' : 'added'} ${next.name} (${next.transport})`);
    await this.reach(next.id).catch(() => undefined);
    return this.get(next.id);
  }

  async remove(id: string): Promise<{ ok: true }> {
    const c = this.stored(id);
    await this.drop(id);
    this.live.delete(id);
    for (const [state, s] of this.signIns) if (s.id === id) { clearTimeout(s.timer); this.signIns.delete(state); }
    this.file.update((f) => ({ connectors: f.connectors.filter((x) => x.id !== id) }));
    this.ctx.log.info(`connectors: removed ${c.name}`);
    this.emit();
    return { ok: true };
  }

  async check(id: string): Promise<Connector> {
    this.stored(id);
    await this.drop(id);
    await this.reach(id).catch(() => undefined);
    return this.get(id);
  }

  setTool(id: string, tool: string, on: boolean): Connector {
    const c = this.stored(id);
    if (!c.tools.some((t) => t.name === tool)) throw refusal('not_found', { code: 'noTool', params: { name: c.name, tool } });
    this.put({ ...c, off: on ? c.off.filter((t) => t !== tool) : [...new Set([...c.off, tool])] });
    this.emit();
    return this.get(id);
  }

  setBots(id: string, bots: ConnectorBots): Connector {
    const c = this.stored(id);
    this.put({ ...c, bots: bots === 'all' ? 'all' : [...new Set(bots)].filter((b) => !!this.ctx.s.bots.get(b)) });
    this.emit();
    return this.get(id);
  }

  /* ----------------------------------------------------------- the sign-in */

  private redirectUri(): string { return `http://127.0.0.1:${this.ctx.gateway.port}/connectors/signed-in`; }

  /** Opens the server's own sign-in page in this computer's browser; it comes back to `/connectors/signed-in`. */
  async signIn(id: string): Promise<{ redirectUrl: string }> {
    const c = this.stored(id);
    if (c.transport === 'stdio' || !c.url) throw refusal('invalid_params', { code: 'localNoSignIn' });
    // an AppuBot Cloud computer has no browser of the person's for the sign-in to come back to
    if (this.ctx.deps.cloud) throw refusal('unsupported', { code: 'cloudSignIn' });
    let at: RemoteSignIn | null;
    try { at = await this.api.signIn(c.url); }
    // LABIB: why, by its code (the toast's title already says the sign-in couldn't start) (#84)
    catch (e) { const reason = connectorReason(e, c, '', this.secretsOf(c)); throw new RpcError('unavailable', `Couldn't start the sign-in: ${reasonText(reason)}`, { reason }); }
    if (!at) throw refusal('invalid_params', { code: 'noSignIn', params: { name: c.name } });
    const redirectUri = this.redirectUri();
    let client = c.oauth?.client.redirectUri === redirectUri && c.oauth.at.tokenUrl === at.tokenUrl ? c.oauth.client : undefined;
    if (!client) {
      let made: RemoteClient;
      try { made = await this.api.register(at, redirectUri); }
      catch (e) { throw refusal('unavailable', { code: 'signInRefused', params: { name: c.name }, ...this.said(errMsg(e), c) }); }
      client = { clientId: made.clientId, authMethod: made.authMethod, redirectUri, ...(made.clientSecret ? { clientSecret: this.seal(made.clientSecret) } : {}) };
      this.put({ ...this.stored(id), oauth: { at, client } });
    }
    for (const [state, s] of this.signIns) if (s.id === id) { clearTimeout(s.timer); this.signIns.delete(state); }
    const { verifier, challenge } = pkce();
    const state = randomBytes(16).toString('hex');
    const timer = setTimeout(() => { if (this.signIns.delete(state)) this.emit(); }, SIGN_IN_TIMEOUT_MS);
    timer.unref?.();
    this.signIns.set(state, { id, verifier, at, client, timer });
    const url = this.api.authorizeUrl({ at, client: this.openClient(client), redirectUri, challenge, state });
    await Promise.resolve(this.ctx.deps.openExternal(url)).catch((e: unknown) => this.ctx.log.warn('connectors: could not open the sign-in page', errMsg(e)));
    return { redirectUrl: url };
  }

  private openClientKept(c: NonNullable<StoredConnector['oauth']>['client']): Record<string, unknown> {
    return { ...c, ...(c.clientSecret ? { clientSecret: this.open(c.clientSecret) } : {}) };
  }

  private openClient(c: NonNullable<StoredConnector['oauth']>['client']): RemoteClient {
    return { clientId: c.clientId, authMethod: c.authMethod, ...(c.clientSecret ? { clientSecret: this.open(c.clientSecret) } : {}) };
  }

  /** The connector whose sign-in carries this `state`, if one does. */
  signingIn(state: string | undefined): string | undefined {
    const s = state ? this.signIns.get(state) : undefined;
    return s ? this.all().find((c) => c.id === s.id)?.name : undefined;
  }

  /** The browser came back: `undefined` when the return isn't one of these sign-ins, else whether it worked. */
  async finish(q: { code?: string; state?: string; error?: string }): Promise<boolean | undefined> {
    const s = q.state ? this.signIns.get(q.state) : undefined;
    if (!s || !q.state) return undefined;
    clearTimeout(s.timer);
    this.signIns.delete(q.state);
    const c = this.all().find((x) => x.id === s.id);
    if (!c) return false;
    if (q.error || !q.code) { this.emit(); return false; }
    let tokens;
    try { tokens = await this.api.exchange({ at: s.at, client: this.openClient(s.client), redirectUri: s.client.redirectUri, code: q.code, verifier: s.verifier }); }
    catch (e) {
      this.ctx.log.warn(`connectors: the ${c.name} sign-in did not finish`, errMsg(e));
      const l = this.liveOf(c.id);
      l.status = 'signIn';
      l.reason = { code: 'signInUnfinished', ...this.said(errMsg(e), c) };
      this.emit();
      return false;
    }
    this.put({
      ...c,
      oauth: {
        at: s.at, client: s.client,
        tokens: { accessToken: this.seal(tokens.accessToken), ...(tokens.refreshToken ? { refreshToken: this.seal(tokens.refreshToken) } : {}), ...(tokens.expiresAt ? { expiresAt: tokens.expiresAt } : {}) },
        ...(tokens.account ? { account: tokens.account } : {}),
      },
    });
    this.ctx.deps.showApp?.();
    await this.drop(c.id);
    await this.reach(c.id).catch(() => undefined);
    return this.liveOf(c.id).status === 'connected';
  }

  async signOut(id: string): Promise<Connector> {
    const c = this.stored(id);
    if (c.oauth) this.put({ ...c, oauth: { at: c.oauth.at, client: c.oauth.client } });
    await this.drop(id);
    const l = this.liveOf(id);
    l.status = 'signIn';
    l.reason = undefined;
    this.emit();
    return this.get(id);
  }

  /** A valid access token, renewed when it is about to run out (none without a sign-in). */
  private async accessToken(id: string, force = false): Promise<string | undefined> {
    const c = this.stored(id);
    const t = c.oauth?.tokens;
    if (!t) return undefined;
    // LABIB: a sign-in the person's other copy may renew too (sync/shelf.ts)
    if (!force && (!t.expiresAt || t.expiresAt - renewEarly(this.ctx.s, REFRESH_EARLY_MS) > Date.now())) return this.open(t.accessToken);
    const refused = (e: unknown) => e instanceof RemoteHttpError && (e.status === 400 || e.status === 401);
    const kept = () => { const r = this.all().find((x) => x.id === id)?.oauth?.tokens?.refreshToken; try { return r && this.open(r); } catch { return undefined; } };
    let job = this.refreshing.get(id);
    if (!job) {
      job = renewShared(this.ctx.s.shelf, { held: kept, refused, renew: async () => {
        if (!t.refreshToken || !c.oauth) throw new Error('its sign-in ended');
        const next = await this.api.refresh({ at: c.oauth.at, client: this.openClient(c.oauth.client), refreshToken: this.open(t.refreshToken) });
        this.patch(id, (now) => (now.oauth ? {
          ...now,
          oauth: {
            ...now.oauth,
            tokens: {
              accessToken: this.seal(next.accessToken),
              ...(next.refreshToken ? { refreshToken: this.seal(next.refreshToken) } : t.refreshToken ? { refreshToken: t.refreshToken } : {}),
              ...(next.expiresAt ? { expiresAt: next.expiresAt } : {}),
            },
          },
        } : now));
      } }).finally(() => this.refreshing.delete(id));
      this.refreshing.set(id, job);
    }
    try { await job; }
    catch (e) {
      this.ctx.log.warn(`connectors: renewing the ${c.name} sign-in failed`, errMsg(e));
      // LABIB: a sign-in is the same on every copy: only one the server itself refused has ended
      if (this.ctx.s.shelf && t.refreshToken && !refused(e)) throw e;
      this.patch(id, (now) => (now.oauth ? { ...now, oauth: { at: now.oauth.at, client: now.oauth.client } } : now));
      throw Object.assign(new Error('its sign-in ended'), { signIn: true });
    }
    const after = this.stored(id).oauth?.tokens;
    return after ? this.open(after.accessToken) : undefined;
  }

  /* ---------------------------------------------------------- connections */

  /** Closes the connection (a local server stops). */
  private async drop(id: string): Promise<void> {
    const l = this.live.get(id);
    const link = l?.link;
    if (l) l.link = undefined;
    if (link) await link.then((k) => k.close()).catch(() => undefined);
  }

  private async transportFor(c: StoredConnector, live: Live): Promise<Transport> {
    if (c.transport === 'stdio') {
      const env: Record<string, string> = { ...getDefaultEnvironment(), PATH: await getPathString().catch(() => process.env.PATH ?? '') };
      for (const v of c.env) if (v.value) env[v.name] = this.open(v.value);
      const command = (await resolveExecutable(c.command!).catch(() => undefined)) ?? c.command!;
      const t = new StdioClientTransport({ command, args: c.args, env, cwd: homedir(), stderr: 'pipe' });
      t.stderr?.on('data', (d: Buffer) => { live.stderr = (live.stderr + d.toString('utf8')).slice(-STDERR_KEPT); });
      return t;
    }
    const headers: Record<string, string> = {};
    for (const h of c.headers) if (h.value) headers[h.name] = this.open(h.value);
    const token = await this.accessToken(c.id);
    if (token) headers.Authorization = `Bearer ${token}`;
    const url = new URL(c.url!);
    const fetchImpl = this.ctx.deps.fetch ?? fetch;
    if (c.transport === 'sse') {
      return new SSEClientTransport(url, {
        requestInit: { headers },
        eventSourceInit: {
          fetch: (u, init) => {
            const all = new Headers(init?.headers);
            for (const [k, v] of Object.entries(headers)) all.set(k, v);
            return fetchImpl(u, { ...init, headers: all });
          },
        },
        fetch: fetchImpl,
      });
    }
    return new StreamableHTTPClientTransport(url, { requestInit: { headers }, fetch: fetchImpl });
  }

  /** The connection to a connector's server, made when there is none. */
  private link(id: string): Promise<Link> {
    const live = this.liveOf(id);
    if (live.link) return live.link;
    const c = this.stored(id);
    const job = (async (): Promise<Link> => {
      // LABIB: Labib says it draws MCP Apps (the `io.modelcontextprotocol/ui` extension), so servers send their interfaces
      const client = new Client({ name: 'Labib', version: this.ctx.deps.version }, { capabilities: this.ctx.s.mcpApps?.capabilities() ?? {} });
      live.stderr = '';
      const transport = await this.transportFor(c, live);
      try { await withTimeout(client.connect(transport, { timeout: CONNECT_TIMEOUT_MS }), CONNECT_TIMEOUT_MS + 1_000, 'connecting'); }
      catch (e) { await transport.close().catch(() => undefined); throw e; }
      client.onclose = () => {
        // a local server that stopped, or a remote session that ended: the next use reaches it again
        if (live.link !== job) return;
        live.link = undefined;
        if (live.status === 'connected' && c.transport === 'stdio') {
          live.status = 'error';
          live.reason = connectorReason(new Error('closed'), c, live.stderr, this.secretsOf(c));
          this.emit();
        }
      };
      return { client, close: () => client.close() };
    })();
    live.link = job;
    job.catch(() => { if (live.link === job) live.link = undefined; });
    return job;
  }

  /** Reaches a connector and reads its tools; its status says how that went. */
  async reach(id: string, retried = false): Promise<void> {
    const live = this.liveOf(id);
    const c = this.stored(id);
    if (c.oauth && !c.oauth.tokens) { live.status = 'signIn'; live.reason = undefined; this.emit(); return; }
    live.status = 'connecting';
    live.reason = undefined;
    this.emit();
    try {
      const link = await this.link(id);
      const tools: StoredTool[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < TOOL_PAGES_MAX && tools.length < TOOLS_MAX; page++) {
        const res = await link.client.listTools(cursor ? { cursor } : {}, { timeout: LIST_TIMEOUT_MS });
        for (const t of res.tools) {
          const ui = this.ctx.s.mcpApps?.toolUi(t._meta); // LABIB: MCP Apps
          tools.push({
            name: t.name, ...(t.title ? { title: t.title } : t.annotations?.title ? { title: t.annotations.title } : {}),
            ...(t.description ? { description: t.description.slice(0, 4_000) } : {}),
            inputSchema: (t.inputSchema ?? { type: 'object' }) as Record<string, unknown>,
            // LABIB: MCP Apps from custom connectors
            ...(ui ? { ui } : {}),
          });
        }
        cursor = res.nextCursor;
        if (!cursor) break;
      }
      this.ctx.s.mcpApps?.forget(id); // LABIB: MCP Apps: a server reached again has its interfaces read afresh
      const info = link.client.getServerVersion();
      this.patch(id, (now) => ({ ...now, tools, ...(info?.name ? { server: { name: info.name, ...(info.version ? { version: info.version } : {}) } } : {}) }));
      live.status = 'connected';
      live.reason = undefined;
    } catch (e) {
      await this.drop(id);
      const now = this.all().find((x) => x.id === id);
      if (!now) return;
      // a server that wants a sign-in AppuBot can do: say so, rather than an error
      // LABIB: the other copy may have renewed (or ended) this sign-in: its own is tried before it is taken for ended
      const was = now.oauth?.tokens && this.ctx.s.shelf && !(e instanceof SignInUnsure) ? JSON.stringify(now.oauth.tokens) : undefined;
      if (was && !retried && /401|Unauthorized/i.test(errMsg(e))) {
        const asked = await this.ctx.s.shelf!.pull();
        const then = this.all().find((x) => x.id === id);
        if (!then) return;
        if (then.oauth?.tokens?.refreshToken && JSON.stringify(then.oauth.tokens) !== was) return this.reach(id, true);
        if (!asked) { live.status = 'error'; live.reason = connectorReason(new SignInUnsure(), now); this.emit(); return; }
      }
      if (now.transport !== 'stdio' && /401|Unauthorized|sign-in ended/i.test(`${errMsg(e)} ${String((e as { code?: unknown }).code ?? '')}`) && !now.headers.some((h) => /^authorization$/i.test(h.name))) {
        const at = await this.api.signIn(now.url!).catch(() => null);
        if (at) {
          live.status = 'signIn';
          live.reason = now.oauth?.tokens ? { code: 'signInEnded' } : undefined;
          if (now.oauth?.tokens) this.put({ ...now, oauth: { at: now.oauth.at, client: now.oauth.client } });
          else if (!now.oauth) this.put({ ...now, oauth: { at, client: { clientId: '', authMethod: 'none', redirectUri: '' } } });
          this.emit();
          return;
        }
      }
      live.status = 'error';
      live.reason = connectorReason(e, now, live.stderr, this.secretsOf(now));
      this.ctx.log.warn(`connectors: ${now.name} can't be reached`, reasonText(live.reason));
    }
    this.emit();
  }

  /* ------------------------------------------------------------- the bots */

  /** The tools of the connectors this bot may use that are switched on, as its agent is offered them. */
  toolsFor(botId: string): MethodResult<'agent.connectors.tools'>['tools'] {
    const slugs = this.slugs();
    const out: MethodResult<'agent.connectors.tools'>['tools'] = [];
    const taken = new Set<string>();
    for (const c of this.all()) {
      if (!botMayUse(c.bots, botId)) continue;
      if (c.oauth && !c.oauth.tokens) continue;
      for (const t of c.tools) {
        if (c.off.includes(t.name)) continue;
        // LABIB: MCP Apps: a tool only its app may call (`visibility: ["app"]`) is never offered to the agent
        if (t.ui?.visibility && !t.ui.visibility.includes('model')) continue;
        const name = agentToolName(slugs.get(c.id)!, t.name);
        if (taken.has(name)) continue;
        taken.add(name);
        const about = (t.description ?? t.title ?? '').replace(/\s+/g, ' ').trim();
        out.push({ name, description: `${c.name} (custom connector): ${about || t.name}`.slice(0, DESCRIPTION_MAX), inputSchema: t.inputSchema ?? { type: 'object' } });
      }
    }
    return out;
  }

  /** What changes this bot's tools: a new one restarts its agent (resuming the chat), as apps do. */
  signature(botId: string): string {
    const tools = this.toolsFor(botId);
    return tools.length ? createHash('sha256').update(JSON.stringify(tools)).digest('hex').slice(0, 16) : '';
  }

  /** Runs one of a bot's connector tools on its server. */
  // LABIB: `threadId` (the calling session's chat): a tool with its own interface shows it there (MCP Apps)
  async call(botId: string, name: string, args: Record<string, unknown>, threadId?: string): Promise<MethodResult<'agent.connectors.call'>> {
    const slugs = this.slugs();
    let found: { c: StoredConnector; tool: string; t: StoredTool } | undefined;
    for (const c of this.all()) {
      // LABIB: MCP Apps: an app-only tool (`visibility: ["app"]`) isn't the agent's to call
      const t = c.tools.find((x) => agentToolName(slugs.get(c.id)!, x.name) === name && (!x.ui?.visibility || x.ui.visibility.includes('model')));
      if (t) { found = { c, tool: t.name, t }; break; }
    }
    const fail = (text: string) => ({ content: [{ type: 'text' as const, text }], isError: true });
    if (!found) return fail(`There's no connector tool called ${name}. It may have been removed: the tools you have are the ones listed now.`);
    const { c, tool } = found;
    if (!botMayUse(c.bots, botId)) return fail(`This bot isn't allowed to use ${c.name}. The user can allow it in Labib → Settings → Apps.`);
    if (c.off.includes(tool)) return fail(`${tool} is switched off for ${c.name}. The user can switch it on in Labib → Settings → Apps.`);
    // LABIB: MCP Apps: its interface is read beside the call, and shown in the chat with the result
    const t = found.t;
    const shown = threadId && t.ui?.resourceUri ? this.ctx.s.mcpApps?.toolCall({ threadId, botId, connectorId: c.id, connector: c.name, tool: { name: t.name, ...(t.title ? { title: t.title } : {}), ...(t.description ? { description: t.description } : {}), inputSchema: t.inputSchema ?? { type: 'object' }, ui: t.ui }, args }) : undefined;
    for (let attempt = 0; ; attempt++) {
      let link: Link;
      try { link = await this.link(c.id); }
      catch (e) {
        const live = this.liveOf(c.id);
        if ((e as { signIn?: boolean }).signIn) { live.status = 'signIn'; this.emit(); return fail(`${c.name}'s sign-in ended: ask the user to sign in again in Labib → Settings → Apps.`); }
        live.status = 'error';
        live.reason = connectorReason(e, c, live.stderr, this.secretsOf(c));
        this.emit();
        return fail(`${c.name} can't be reached: ${reasonText(live.reason)}`);
      }
      try {
        const res = await link.client.callTool({ name: tool, arguments: args }, undefined, { timeout: CALL_TIMEOUT_MS, resetTimeoutOnProgress: true });
        if (this.liveOf(c.id).status !== 'connected') { this.liveOf(c.id).status = 'connected'; this.liveOf(c.id).reason = undefined; this.emit(); }
        await shown?.(res); // LABIB: MCP Apps
        const content = answerContent(res as Parameters<typeof answerContent>[0]);
        return { content: content.length ? content : [{ type: 'text', text: res.isError ? 'The tool reported an error.' : 'Done (the tool returned nothing).' }], isError: !!res.isError };
      } catch (e) {
        // a session the server ended, or a token that ran out: once more, afresh
        const msg = `${errMsg(e)} ${String((e as { code?: unknown }).code ?? '')}`;
        await this.drop(c.id);
        if (attempt === 0 && /401|404|Unauthorized|session|closed|Not connected/i.test(msg)) {
          if (/401|Unauthorized/.test(msg) && c.oauth?.tokens) await this.accessToken(c.id, true).catch(() => undefined);
          continue;
        }
        return fail(`${c.name}: ${plainReason(e, c, this.liveOf(c.id).stderr, this.secretsOf(c))}`);
      }
    }
  }

  /* ---------------------------------------------------- LABIB: MCP Apps */

  /** One request on a connector's server, for MCP Apps (`resources/read`, a view's `tools/call`); a dropped session once more. */
  private async rawRequest<T>(id: string, run: (client: Client) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const link = await this.link(id);
      try { return await run(link.client); }
      catch (e) {
        if (attempt > 0 || !/401|404|Unauthorized|session|closed|Not connected/i.test(`${errMsg(e)} ${String((e as { code?: unknown }).code ?? '')}`)) throw e;
        await this.drop(id);
      }
    }
  }

  /** `resources/read` on a connector's server (a tool's interface, `ui://…`): its result as the server sent it. */
  async readResource(id: string, uri: string): Promise<unknown> {
    const c = this.stored(id);
    if (!c.tools.some((t) => t.ui?.resourceUri === uri)) throw new RpcError('forbidden', `${c.name} has no tool showing ${uri}.`);
    return this.rawRequest(id, (client) => client.readResource({ uri }, { timeout: LIST_TIMEOUT_MS }));
  }

  /**
   * `tools/call` for an app a connector showed: only a tool of that same server, switched on and visible to apps
   * (`visibility` includes "app", the default), and only while the app's bot may still use the connector.
   */
  async appCall(id: string, botId: string, tool: string, args: Record<string, unknown>): Promise<unknown> {
    const c = this.all().find((x) => x.id === id);
    if (!c) throw new RpcError('not_found', 'That connector was removed.');
    if (!botMayUse(c.bots, botId)) throw new RpcError('forbidden', `This bot isn't allowed to use ${c.name} any more.`);
    if (c.oauth && !c.oauth.tokens) throw new RpcError('forbidden', `${c.name} needs a sign-in in Labib → Settings → Apps.`);
    const t = c.tools.find((x) => x.name === tool);
    if (!t) throw new RpcError('not_found', `${c.name} has no tool called ${tool}.`);
    if (t.ui?.visibility && !t.ui.visibility.includes('app')) throw new RpcError('forbidden', `${tool} isn't one ${c.name}'s app may call.`);
    if (c.off.includes(tool)) throw new RpcError('forbidden', `${tool} is switched off for ${c.name}.`);
    return this.rawRequest(id, (client) => client.callTool({ name: tool, arguments: args }, undefined, { timeout: CALL_TIMEOUT_MS, resetTimeoutOnProgress: true }));
  }

  async shutdown(): Promise<void> {
    for (const s of this.signIns.values()) clearTimeout(s.timer);
    this.signIns.clear();
    await Promise.all([...this.live.keys()].map((id) => this.drop(id)));
    this.file.flush();
  }
}
