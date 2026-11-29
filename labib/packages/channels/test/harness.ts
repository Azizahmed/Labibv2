/**
 * A real AppuBot core (its gateway, its services, a fake agent) with the chat channels' host plugged in the way the app
 * does it (`CoreDeps.chatChannels`), and each platform faked where it meets the network: its HTTP API through the
 * core's `deps.fetch` (as AppuBot's Telegram tests fake Telegram), its WebSocket through the host's socket factory.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCore, type Core } from '../../../../apps/desktop/src/main/core/app';
import type { CoreDeps } from '../../../../apps/desktop/src/main/core/context';
import { FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { silentLogger } from '../../../../apps/desktop/src/main/core/util';
import { createChatChannels, type ChatChannelsOptions, type ChatChannelsService, type SocketFactory, type SocketHandlers } from '../src';

/** One HTTP call a platform got. */
export interface Hit { method: string; url: URL; headers: Headers; text: string; json?: Record<string, unknown>; form?: FormData }
/** What a fake answers: a body (JSON), or a whole Response. */
export type Route = (h: Hit) => unknown;

export function fakeFetch(route: Route): { fetch: typeof fetch; hits: Hit[] } {
  const hits: Hit[] = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    const headers = new Headers(init?.headers);
    let text = '';
    let form: FormData | undefined;
    const body = init?.body;
    if (body instanceof FormData) form = body;
    else if (typeof body === 'string') text = body;
    else if (body instanceof Blob) text = `<${body.size} bytes>`;
    else if (body instanceof URLSearchParams) text = body.toString();
    let json: Record<string, unknown> | undefined;
    try { json = text && text.startsWith('{') ? JSON.parse(text) as Record<string, unknown> : undefined; } catch { /* not JSON */ }
    const hit: Hit = { method: init?.method ?? 'GET', url, headers, text, ...(json ? { json } : {}), ...(form ? { form } : {}) };
    hits.push(hit);
    const out = await route(hit);
    if (out instanceof Response) return out;
    if (out instanceof Uint8Array) return new Response(out, { status: 200 });
    if (out === undefined) throw new Error(`unexpected fetch ${hit.method} ${url}`);
    return new Response(JSON.stringify(out), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { fetch: f, hits };
}

export interface FakeSocket {
  url: string;
  /** what the connector sent, parsed */
  sent: Record<string, unknown>[];
  closed: boolean;
  /** the platform says something */
  push(o: unknown): void;
  /** the platform drops the connection */
  drop(code?: number): void;
}

export function fakeSockets(): { factory: SocketFactory; all: FakeSocket[]; onOpen: (fn: (s: FakeSocket) => void) => void } {
  const all: FakeSocket[] = [];
  let opened: ((s: FakeSocket) => void) | null = null;
  const factory: SocketFactory = (url: string, h: SocketHandlers) => {
    const s: FakeSocket = {
      url, sent: [], closed: false,
      push: (o) => { if (!s.closed) h.message(JSON.stringify(o)); },
      drop: (code = 1006) => { if (s.closed) return; s.closed = true; h.close(code, ''); },
    };
    all.push(s);
    setTimeout(() => { h.open(); opened?.(s); }, 0);
    return {
      send: (t) => { if (!s.closed) s.sent.push(JSON.parse(t) as Record<string, unknown>); },
      close: (code) => { if (s.closed) return; s.closed = true; setTimeout(() => h.close(code ?? 1000, ''), 0); },
    };
  };
  return { factory, all, onOpen: (fn) => { opened = fn; } };
}

export interface Rig {
  core: Core;
  runtime: FakeRuntime;
  host: ChatChannelsService;
  root: string;
  botId: string;
  stop(): Promise<void>;
}

export async function startRig(o: { fetch: typeof fetch; socket?: SocketFactory; cloud?: CoreDeps['cloud']; root?: string; platforms?: ChatChannelsOptions['platforms']; secretBox?: CoreDeps['secretBox'] }): Promise<Rig> {
  const root = o.root ?? mkdtempSync(join(tmpdir(), 'labib-channels-'));
  const dataDir = join(root, 'data');
  let runtime!: FakeRuntime;
  let host!: ChatChannelsService;
  const core = createCore({
    paths: { dataDir, botsRoot: join(root, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-mac',
    // LABIB_TEST_LOG=1 shows the core's log
    log: process.env.LABIB_TEST_LOG ? { debug: () => undefined, info: (m: string, x?: unknown) => console.log(m, x ?? ''), warn: (m: string, x?: unknown) => console.warn(m, x ?? ''), error: (m: string, x?: unknown) => console.error(m, x ?? '') } : silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    fetch: o.fetch,
    ...(o.cloud ? { cloud: o.cloud } : {}),
    ...(o.secretBox ? { secretBox: o.secretBox } : {}),
    chatChannels: (ctx) => (host = createChatChannels(ctx, { ...(o.socket ? { socket: o.socket } : {}), ...(o.platforms ? { platforms: o.platforms } : {}), retryDelays: [], backoffMs: [5] })),
  });
  await core.start();
  await core.services.providers.refresh();
  runtime.reply = (text) => `You said: ${text.trim()}. Here is **bold** and a [link](https://example.com).`;
  const botId = core.services.bots.list()[0]!.id;
  return {
    core, runtime, host, root, botId,
    async stop() {
      await core.stop();
      if (!o.root) rmSync(root, { recursive: true, force: true });
    },
  };
}

export const until = async (test: () => boolean, ms = 5000): Promise<void> => {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
};

/** the threads the chat channels made */
export const channelThreads = (rig: Rig) => rig.core.services.threads.list({ limit: 1000 }).filter((t) => t.source === 'channel');
