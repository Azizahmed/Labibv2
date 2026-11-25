/**
 * The Office manager's host, in the main process: what the core asks of it (`OfficeHost`, apps/desktop/src/main/core/
 * context.ts). The core decides who may call (`agent.office` is answered only when the session's bot is `isManager`),
 * this runs the tool and writes the audit. Nothing an agent writes reaches `isManager`: it reads a file of Labib's own.
 */
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { McpServerStdio } from '@appubot/agent-runtime';
import { loadCatalogueFromDir } from '@labib/catalogue/node';
import { auditLine, writeAudit } from './audit';
import * as act from './act';
import { ensureManager } from './manager';
import { conversations, overview, readConversation } from './read';
import { OFFICE_SERVER_NAME, OFFICE_TOOLS, OFFICE_WAIT_MS, isOfficeTool, type OfficeAnswer, type OfficeToolName } from './spec';
import type { CallerContext, OfficeCore } from './core';

/** The shape the core's `OfficeHost` asks for (apps/desktop/src/main/core/context.ts); the desktop's type-check holds them equal. */
export interface OfficeHostApi {
  isManager(botId: string): boolean;
  refused(a: CallerContext, tool: string): void;
  call(a: CallerContext, tool: string, args: Record<string, unknown>): Promise<OfficeAnswer>;
  mcpServers(o: { botId: string; threadId: string; token: string; port: number; bridgePath: string; launcher?: { command: string; env: Record<string, string> } }): McpServerStdio[];
}

export interface OfficeHostOptions {
  /** where the server's file is, given the bridge's (default: beside it when packaged, its build in the repo in development) */
  serverPath?: (bridgePath: string) => string;
  /** how long `office_message` waits for a reply (default five minutes; shorter in tests) */
  waitMs?: number;
  /** the catalogue `hire_team` reads (default Labib's own folder) */
  catalogue?: () => ReturnType<typeof loadCatalogueFromDir>;
}

/** packaged: `resources/bridge/office-mcp.mjs` beside `bridge.mjs`; development: `labib/packages/office-mcp/dist/office-mcp.mjs` */
export function defaultServerPath(bridgePath: string): string {
  const beside = join(dirname(bridgePath), 'office-mcp.mjs');
  if (existsSync(beside)) return beside;
  // <repo>/packages/mcp-bridge/dist/bridge.mjs -> <repo>/labib/packages/office-mcp/dist/office-mcp.mjs
  return resolve(dirname(bridgePath), '..', '..', '..', 'labib', 'packages', 'office-mcp', 'dist', 'office-mcp.mjs');
}

const defaultLauncher = (): { command: string; env: Record<string, string> } => ({ command: process.execPath, env: process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {} });

export function createOfficeHost(core: OfficeCore, o: OfficeHostOptions = {}): OfficeHostApi {
  const managerId = ensureManager(core);
  const waitMs = o.waitMs ?? OFFICE_WAIT_MS;
  let catalogue: ReturnType<typeof loadCatalogueFromDir> | undefined;
  const load = () => (catalogue ??= (o.catalogue ?? (() => loadCatalogueFromDir()))());
  const isManager = (botId: string) => botId === managerId;

  async function run(tool: OfficeToolName, a: CallerContext, args: Record<string, unknown>): Promise<string> {
    switch (tool) {
      case 'office_overview': return overview(core, managerId);
      case 'office_conversations': return conversations(core, String(args.bot));
      case 'office_read': return readConversation(core, String(args.conversation), args.last as number | undefined, args.before as string | undefined);
      case 'office_message': return act.message(core, a, args, waitMs);
      case 'office_present': return act.present(core, a, String(args.markdown));
      case 'setting_list': return act.settingList(core);
      case 'setting_suggest': return act.settingSuggest(core, a, args);
      case 'safety_list': return act.safetyList(core);
      case 'safety_mode': return act.safetyMode(core, a, args);
      case 'safety_open': return act.safetyOpen(core, a, args.area as Parameters<typeof act.safetyOpen>[2]);
      case 'catalogue_teams': return act.catalogueTeams(core, load);
      case 'hire_team': return act.hireTeam(core, a, args, load);
      case 'office_create_bot': return act.createBot(core, a, args);
      case 'office_update_bot': return act.updateBot(core, a, args);
      case 'office_create_routine': return act.createRoutine(core, a, args);
    }
  }

  return {
    isManager,

    refused(a, tool) {
      writeAudit(core, auditLine(a, tool, 'refused: office_only'));
    },

    async call(a, tool, args) {
      // the core has already refused anyone else; this is the second lock
      if (!isManager(a.botId)) {
        writeAudit(core, auditLine(a, tool, 'refused: office_only'));
        return { text: 'Only the Office manager may use the office tools.', isError: true };
      }
      if (!isOfficeTool(tool)) {
        writeAudit(core, auditLine(a, tool, 'refused: unknown tool'));
        return { text: `There is no office tool "${tool}".`, isError: true };
      }
      const parsed = OFFICE_TOOLS[tool].input.safeParse(args);
      if (!parsed.success) {
        const why = parsed.error.issues.map((i) => `${i.path.join('.') || 'arguments'}: ${i.message}`).join('; ');
        writeAudit(core, auditLine(a, tool, `refused: ${why}`, args));
        return { text: `Error: ${why}`, isError: true };
      }
      try {
        const text = await run(tool, a, parsed.data as Record<string, unknown>);
        writeAudit(core, auditLine(a, tool, 'ok', parsed.data));
        return { text };
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        writeAudit(core, auditLine(a, tool, `error: ${why}`, parsed.data));
        return { text: `Error: ${why}`, isError: true };
      }
    },

    mcpServers({ botId, threadId, token, port, bridgePath, launcher }) {
      if (!isManager(botId)) return [];
      const file = (o.serverPath ?? defaultServerPath)(bridgePath);
      if (!existsSync(file)) {
        core.log.warn(`the Office manager's tools are not built (${file}): run pnpm -C labib/packages/office-mcp build`);
        return [];
      }
      const l = launcher ?? defaultLauncher();
      return [{
        name: OFFICE_SERVER_NAME,
        command: l.command,
        args: [file],
        env: { ...l.env, APPUBOT_GATEWAY_URL: `http://127.0.0.1:${port}`, APPUBOT_TOKEN: token, APPUBOT_THREAD_ID: threadId, APPUBOT_BOT_ID: botId },
      }];
    },
  };
}
