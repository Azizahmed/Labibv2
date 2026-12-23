/** Labib's real pieces for a test: the account server, a computer (AppuBot's core with a scripted agent), and a relay. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient, RelaySession, relaySession } from '@appubot/client';
import { makeConnectTicket, roomIdForPublicKey } from '@appubot/protocol';
import { realRouteDeps, type RouteDeps } from '@labib/mobile/src/core/route';
import { createAgentRuntime } from '../../../packages/agent-runtime/src';
import { createCore, type Core } from '../../../apps/desktop/src/main/core/app';
import { FakeRuntime } from '../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { silentLogger } from '../../../apps/desktop/src/main/core/util';
import { createWebMcpHost } from '../../packages/webmcp/src';
import { FakeBrowser } from '../../packages/webmcp/test/fakePage';
import { TICKET_SECRET, startRelay, stopRelays } from '../../relay/test/support';

export interface Computer { core: Core; runtime: FakeRuntime; owner: GatewayClient; agentOf(a: { botId: string; threadId: string }): Promise<GatewayClient>; stop(): Promise<void> }
const client = async (core: Core, token: string, id: string): Promise<GatewayClient> => {
  const c = new GatewayClient({ baseUrl: `http://127.0.0.1:${core.gateway.port}`, token, device: { id, name: id, platform: 'cli' }, WebSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket, callTimeoutMs: 15_000 });
  await new Promise<void>((resolve, reject) => { c.onState((s, err) => { if (s === 'connected') resolve(); if (s === 'unauthorized') reject(new Error(err)); }); c.connect(); });
  return c;
};

/** a computer signed in to the account of `token`, answering sign-in requests as the desktop does */
export async function computer(o: { api: string; token: string; fetch?: typeof fetch; name?: string; relayUrl?: string; /** real agents (test/agent.test.ts): this bridge, and the CLIs installed here */ bridgePath?: string }): Promise<Computer> {
  const root = mkdtempSync(join(tmpdir(), 'labib-ext-'));
  let runtime!: FakeRuntime;
  const clients: GatewayClient[] = [];
  const core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: o.bridgePath ?? '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (o.bridgePath ? createAgentRuntime({ hooks, dataDir: join(root, 'data') }) : (runtime = new FakeRuntime(hooks))), openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: o.name ?? 'Nora’s PC', log: silentLogger, validate: true, port: 0, quiet: true, undoDelayMs: 0,
    computerBackends: () => [], helperTransport: () => null, web: (ctx) => createWebMcpHost(ctx, new FakeBrowser({})),
    ...(o.relayUrl ? { connect: { relayUrl: o.relayUrl, spreadMs: 0 } } : {}),
  });
  core.services.cloudAccount.bridgeAccess = () => ({ baseUrl: o.api, token: o.token, computer: false, ...(o.fetch ? { fetch: o.fetch } : {}) });
  core.services.cloudAccount.connectTicket = async (pub) => { const expiresAt = Date.now() + 3600_000; return { ticket: makeConnectTicket(TICKET_SECRET, { room: roomIdForPublicKey(pub), account: 'acc_1', expiresAt }), expiresAt }; };
  await core.start();
  core.services.bridge.signin.start();
  const owner = await client(core, core.ownerToken, 'owner');
  clients.push(owner);
  return {
    core, get runtime() { return runtime; }, owner,
    async agentOf(a) { const c = await client(core, core.ctx.auth.issueAgentToken(a), `agent-${a.threadId}`); clients.push(c); return c; },
    async stop() { for (const c of clients) c.close(); await core.stop(); rmSync(root, { recursive: true, force: true }); },
  };
}

/** routes with no way straight to the computer: everything goes over this relay */
export function relayOnly(relayUrl: string): RouteDeps & { sessions: RelaySession[] } {
  const sessions: RelaySession[] = [];
  return { ...realRouteDeps, sessions, probe: async () => null, relay: (connectId, macKey) => { const s = relaySession({ connectId, macKey, relayUrl }); if (!sessions.includes(s)) sessions.push(s); return s; } };
}
export { startRelay, stopRelays };
