/**
 * A real AppuBot core (its gateway, its services, a fake agent runtime) with the Office manager's host plugged in the
 * way the app does it (`CoreDeps.office`), for the tests of this package. Nothing is faked on the Office manager's side.
 */
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import type { Bot, EventPayload } from '@appubot/protocol';
import { createCore, type Core } from '../../../../apps/desktop/src/main/core/app';
import { createTasksHost } from '@labib/tasks/host';
import { FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { RpcError, silentLogger } from '../../../../apps/desktop/src/main/core/util';
import { AUDIT_FILE, createOfficeHost, ensureManager, type AuditLine, type OfficeHostOptions } from '../src';

export interface Office {
  core: Core;
  runtime: FakeRuntime;
  root: string;
  managerId: string;
  /** the Office manager's call context (its own chat) */
  manager: { botId: string; threadId: string };
  /** another bot's */
  ctxOf(bot: Bot): { botId: string; threadId: string };
  /** a gateway client signed in with an agent token of this bot's session: what the MCP bridge is */
  asAgent(bot: { botId: string; threadId: string }): Promise<GatewayClient>;
  /** the window: the owner's token */
  asOwner(): Promise<GatewayClient>;
  /** the next card (question) any bot raises */
  nextCard(): Promise<EventPayload<'question.asked'>>;
  audit(): AuditLine[];
  /** the whole data folder's text, to search for what must not be there */
  stop(): Promise<void>;
}

/**
 * `olderInstall`: the data folder was started once before the Office manager came with the app, as installs from then
 * were, so the core's own first bot (the Assistant) is there. A new install has Labib alone (app.ts, 2026-12-14).
 */
export async function startOffice(o: OfficeHostOptions = {}, extra: { root?: string; keep?: boolean; systemLanguage?: string; olderInstall?: boolean } = {}): Promise<Office> {
  const root = extra.root ?? mkdtempSync(join(tmpdir(), 'labib-office-'));
  const dataDir = join(root, 'data');
  let runtime!: FakeRuntime;
  const make = (office: boolean): Core => createCore({
    paths: { dataDir, botsRoot: join(root, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    ...(office ? { office: (ctx) => createOfficeHost(ctx, o) } : {}),
    // My tasks, as the app plugs them in (office_tasks, office_task_capture)
    tasks: (ctx) => createTasksHost(ctx, { fail: (code, message) => new RpcError(code, message) }),
    ...(extra.systemLanguage ? { systemLanguage: () => extra.systemLanguage } : {}),
  });
  if (extra.olderInstall) {
    const older = make(false);
    await older.start();
    await older.stop();
  }
  const core = make(true);
  await core.start();
  await core.services.providers.refresh();
  const managerId = ensureManager(core.ctx);
  const clients: GatewayClient[] = [];
  const connect = async (token: string, id: string): Promise<GatewayClient> => {
    const c = new GatewayClient({
      baseUrl: `http://127.0.0.1:${core.gateway.port}`, token, device: { id, name: id, platform: 'cli' },
      WebSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket, callTimeoutMs: 15_000,
    });
    clients.push(c);
    await new Promise<void>((resolve, reject) => {
      const off = c.onState((s, err) => { if (s === 'connected') { off(); resolve(); } if (s === 'unauthorized') { off(); reject(new Error(`unauthorized: ${err}`)); } });
      c.connect();
    });
    return c;
  };
  const ctxOf = (b: Bot) => ({ botId: b.id, threadId: core.services.threads.chatFor(b.id).id });
  return {
    core, runtime, root, managerId,
    manager: ctxOf(core.services.bots.require(managerId)),
    ctxOf,
    asAgent: (c) => connect(core.ctx.auth.issueAgentToken(c), `agent-${c.botId}`),
    asOwner: () => connect(core.ownerToken, 'owner-window'),
    nextCard: () => new Promise((resolve) => {
      const off = core.ctx.bus.on((e) => {
        if (e.event !== 'question.asked') return;
        off();
        resolve(e.payload as EventPayload<'question.asked'>);
      });
    }),
    audit: () => {
      const f = join(dataDir, AUDIT_FILE);
      return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as AuditLine) : [];
    },
    async stop() {
      for (const c of clients) c.close();
      await core.stop();
      if (!extra.keep) rmSync(root, { recursive: true, force: true });
    },
  };
}

export const until = async (ok: () => boolean, ms = 5000): Promise<void> => {
  const t0 = Date.now();
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
};
