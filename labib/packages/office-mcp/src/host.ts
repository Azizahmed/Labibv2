/**
 * The Office manager's host, in the main process: what the core asks of it (`OfficeHost`, apps/desktop/src/main/core/
 * context.ts). The core decides who may call (`agent.office` is answered only when the session's bot is `isManager`),
 * this runs the tool and writes the audit. Nothing an agent writes reaches `isManager`: it reads a file of Labib's own.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, posix, resolve, win32 } from 'node:path';
import { pathKey, whichSync, type McpServerStdio } from '@appubot/agent-runtime';
import { BUILTIN_DIR, loadCatalogueFromDir } from '@labib/catalogue/node';
import { auditLine, writeAudit, type AuditLine, type AuditWhere } from './audit';
import * as act from './act';
import { isActing, NotOpen, otherWorkspaceOf, refuseElsewhere, workspacesWithBot } from './elsewhere';
import { ensureManager, forgetFirstName } from './manager';
import { conversations, lookUpBot, overview, readConversation } from './read';
import { OFFICE_SERVER_NAME, OFFICE_TOOLS, OFFICE_WAIT_MS, isOfficeTool, type OfficeAnswer, type OfficeToolName } from './spec';
import { currentWorkspace, fileView, findWorkspace, type OfficeWorkspaceItem, type OfficeWorkspaces, type ReadView } from './workspaces';
import type { CallerContext, OfficeCore } from './core';

/** The shape the core's `OfficeHost` asks for (apps/desktop/src/main/core/context.ts); the desktop's type-check holds them equal. */
export interface OfficeHostApi {
  isManager(botId: string): boolean;
  /** one synced Labib: the manager may be another one now (its other copy's); `merged`: the agents came from there just now */
  follow(merged?: boolean): void;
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
  /**
   * The computer's workspaces (`@labib/workspaces`' `officeWorkspacesOf`), asked at each call: where the manager's copies
   * and folder are, what the others hold, and the switch a card offers. Absent: one data set, nothing else to see.
   */
  workspaces?: () => OfficeWorkspaces | undefined;
  /**
   * A cloud computer: the Office manager is the one the person's computers agree on (the sync's), asked at each call, and
   * none is made, named or changed here. Nobody while it answers undefined: on a team's computer, where it would read
   * every colleague's chats, and on one whose person never had Labib on a computer of theirs.
   */
  agreed?: () => string | undefined;
  /** the secrets the computer knows (wiring's `knownSecrets`), hidden by value in the audit; absent: by shape only */
  secrets?: () => readonly string[];
}

/** packaged: `resources/bridge/office-mcp.mjs` beside `bridge.mjs`; development: `labib/packages/office-mcp/dist/office-mcp.mjs` */
export function defaultServerPath(bridgePath: string): string {
  const beside = join(dirname(bridgePath), 'office-mcp.mjs');
  if (existsSync(beside)) return beside;
  // <repo>/packages/mcp-bridge/dist/bridge.mjs -> <repo>/labib/packages/office-mcp/dist/office-mcp.mjs
  return resolve(dirname(bridgePath), '..', '..', '..', 'labib', 'packages', 'office-mcp', 'dist', 'office-mcp.mjs');
}

/**
 * The catalogue `catalogue_teams` and `hire_team` read. Packaged, the main process is one bundle inside app.asar and
 * the package's own `data/` isn't there: electron-builder ships it as `resources/catalogue/` (extraResources), beside
 * `resources/bridge/`. In development (and tests) it is the package's own folder.
 */
export function defaultCatalogueDir(bridgePath: string | undefined): string {
  if (bridgePath) {
    const shipped = join(dirname(bridgePath), '..', 'catalogue');
    if (existsSync(join(shipped, 'index.md'))) return shipped;
  }
  return BUILTIN_DIR;
}

const MIN_NODE_MAJOR = 20;
const NODE_PROBE_TIMEOUT_MS = 2000;

export interface OfficeLauncherProbe {
  isElectron?: () => boolean;
  execPath?: () => string;
  env?: () => NodeJS.ProcessEnv;
  findNode?: () => string | undefined;
}

function commonNodeDirs(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string[] {
  if (platform === 'win32') {
    const pf = env.ProgramFiles ?? env.PROGRAMFILES;
    return pf ? [win32.join(pf, 'nodejs')] : [];
  }
  if (platform === 'darwin') return ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'];
  return ['/usr/local/bin', '/usr/bin', '/home/linuxbrew/.linuxbrew/bin'];
}

function findSystemNode(env: NodeJS.ProcessEnv, execPath: string, platform: NodeJS.Platform = process.platform): string | undefined {
  const pathMod = platform === 'win32' ? win32 : posix;
  const envPath = env[pathKey(env, platform)] ?? '';
  const seenDirs = new Set<string>();
  const dirs: string[] = [];
  for (const dir of [...envPath.split(pathMod.delimiter), ...commonNodeDirs(platform, env)]) {
    if (!dir) continue;
    const key = platform === 'win32' ? dir.toLowerCase() : dir;
    if (seenDirs.has(key)) continue;
    seenDirs.add(key);
    dirs.push(dir);
  }
  const seenBins = new Set<string>();
  for (const dir of dirs) {
    let candidate: string | undefined;
    try {
      candidate = whichSync('node', dir, platform, env);
    } catch {
      continue;
    }
    if (!candidate || candidate === execPath) continue;
    const key = platform === 'win32' ? candidate.toLowerCase() : candidate;
    if (seenBins.has(key)) continue;
    seenBins.add(key);
    try {
      const out = execFileSync(candidate, ['-v'], {
        encoding: 'utf8',
        timeout: NODE_PROBE_TIMEOUT_MS,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const m = /^v?(\d+)\./.exec(out.trim());
      if (m && Number(m[1]) >= MIN_NODE_MAJOR) return candidate;
    } catch {
      continue;
    }
  }
  return undefined;
}

let cachedSystemNode: string | null | undefined;
let launcherProbeOverride: OfficeLauncherProbe | undefined;

/** Test helper: resets the cached system `node` lookup and optionally overrides the probe hooks. */
export function resetOfficeLauncherForTest(probe?: OfficeLauncherProbe): void {
  cachedSystemNode = undefined;
  launcherProbeOverride = probe;
}

/**
 * Picks the Node binary to launch `office-mcp.mjs`. Under Electron, prefers a system `node` >= v20
 * (cached lazily) so the second MCP bridge avoids mapping the full Electron binary; falls back to
 * `process.execPath` with `ELECTRON_RUN_AS_NODE=1` when unavailable or when `APPUBOT_BRIDGE_USE_ELECTRON=1`.
 */
export function defaultOfficeLauncher(): { command: string; env: Record<string, string> } {
  const isElectron = launcherProbeOverride?.isElectron ? launcherProbeOverride.isElectron() : Boolean(process.versions.electron);
  const execPath = launcherProbeOverride?.execPath ? launcherProbeOverride.execPath() : process.execPath;
  if (!isElectron) return { command: execPath, env: {} };

  const env = launcherProbeOverride?.env ? launcherProbeOverride.env() : process.env;
  if (env.APPUBOT_BRIDGE_USE_ELECTRON === '1') {
    return { command: execPath, env: { ELECTRON_RUN_AS_NODE: '1' } };
  }

  if (cachedSystemNode === undefined) {
    const findNode = launcherProbeOverride?.findNode ?? (() => findSystemNode(env, execPath));
    try {
      cachedSystemNode = findNode() ?? null;
    } catch {
      cachedSystemNode = null;
    }
  }

  if (cachedSystemNode) return { command: cachedSystemNode, env: {} };
  return { command: execPath, env: { ELECTRON_RUN_AS_NODE: '1' } };
}

export function createOfficeHost(core: OfficeCore, o: OfficeHostOptions = {}): OfficeHostApi {
  const workspaces = () => o.workspaces?.();
  let managerId = o.agreed ? '' : ensureManager(core, { workspaces: workspaces() });
  const waitMs = o.waitMs ?? OFFICE_WAIT_MS;
  let catalogue: ReturnType<typeof loadCatalogueFromDir> | undefined;
  const load = () => (catalogue ??= (o.catalogue ?? (() => loadCatalogueFromDir(defaultCatalogueDir(core.paths.bridgePath))))());
  const isManager = (botId: string) => !!botId && botId === (o.agreed ? o.agreed() : managerId);
  const openId = (): string | undefined => currentWorkspace(workspaces())?.id;
  /** an audit line, with the computer's known secrets hidden by value (read at each call: the Vault changes) */
  const audit = (...p: Parameters<typeof auditLine>): AuditLine => {
    let known: readonly string[] = [];
    try { known = o.secrets?.() ?? []; } catch { /* the shapes still hold */ }
    return auditLine(p[0], p[1], p[2], p[3], p[4], known);
  };

  /** The workspace a read names, and what it reads there: the open one's services, or another's files (read only). */
  function readIn(args: Record<string, unknown>, where: AuditWhere): { view: ReadView; item?: OfficeWorkspaceItem } {
    const ws = workspaces();
    const item = typeof args.workspace === 'string' && args.workspace.trim() ? findWorkspace(ws, args.workspace) : currentWorkspace(ws);
    if (!item || item.current) return { view: core.s, ...(item ? { item } : {}) };
    where.target = item.id;
    if (item.kind === 'team') throw new Error(`"${item.name}" is a team workspace: it lives on its team's cloud computer, which this computer can't read.`);
    const dir = ws?.dataDir(item.id);
    if (!dir) throw new Error(`"${item.name}" has no files on this computer.`);
    return { view: fileView(dir), item };
  }

  /** A bot that isn't in the open workspace but is in others: where to look for it instead. */
  function botElsewhereHint(ref: string): string {
    const ws = workspaces();
    const holders = ws ? workspacesWithBot(ws, ref) : [];
    return holders.length ? ` It is in ${holders.map((w) => `the workspace "${w.name}"`).join(' and ')}: pass that as workspace.` : '';
  }

  async function run(tool: OfficeToolName, a: CallerContext, args: Record<string, unknown>, where: AuditWhere): Promise<string> {
    if (isActing(tool)) {
      const ws = workspaces();
      const other = otherWorkspaceOf(core, ws, args);
      if (ws && other) { where.target = other.id; await refuseElsewhere(core, ws, a, tool, other); }
    }
    switch (tool) {
      case 'office_overview': {
        const { view, item } = readIn(args, where);
        return overview(view, o.agreed?.() ?? managerId, { providers: core.s.providers.list(), ...(item ? { workspace: item } : {}), ...(workspaces() ? { workspaces: workspaces()!.list() } : {}) });
      }
      case 'office_conversations': {
        const { view } = readIn(args, where);
        const ref = String(args.bot);
        const bot = lookUpBot(view, ref);
        if (!bot) throw new Error(`No bot "${ref}" here. office_overview lists them.${view === core.s && !args.workspace ? botElsewhereHint(ref) : ''}`);
        return conversations(view, ref, bot);
      }
      case 'office_read': return readConversation(readIn(args, where).view, String(args.conversation), args.last as number | undefined, args.before as string | undefined);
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
      case 'office_tasks': return act.tasksList(core, a, args.done === true);
      case 'office_task_capture': return act.taskCapture(core, a, args);
    }
  }

  return {
    isManager,
    follow(merged) {
      if (o.agreed) return;
      if (merged) forgetFirstName(core);
      managerId = ensureManager(core, { workspaces: workspaces() });
    },

    refused(a, tool) {
      writeAudit(core, audit(a, tool, 'refused: office_only', undefined, { workspace: openId() }));
    },

    async call(a, tool, args) {
      const where: AuditWhere = { workspace: openId() };
      // the core has already refused anyone else; this is the second lock
      if (!isManager(a.botId)) {
        writeAudit(core, audit(a, tool, 'refused: office_only', undefined, where));
        return { text: 'Only the Office manager may use the office tools.', isError: true };
      }
      if (!isOfficeTool(tool)) {
        writeAudit(core, audit(a, tool, 'refused: unknown tool', undefined, where));
        return { text: `There is no office tool "${tool}".`, isError: true };
      }
      const parsed = OFFICE_TOOLS[tool].input.safeParse(args);
      if (!parsed.success) {
        const why = parsed.error.issues.map((i) => `${i.path.join('.') || 'arguments'}: ${i.message}`).join('; ');
        writeAudit(core, audit(a, tool, `refused: ${why}`, args, where));
        return { text: `Error: ${why}`, isError: true };
      }
      try {
        const text = await run(tool, a, parsed.data as Record<string, unknown>, where);
        writeAudit(core, audit(a, tool, 'ok', parsed.data, where));
        return { text };
      } catch (e) {
        if (e instanceof NotOpen) {
          writeAudit(core, audit(a, tool, e.outcome, parsed.data, { ...where, target: e.target }));
          return { text: e.text, isError: true };
        }
        const why = e instanceof Error ? e.message : String(e);
        writeAudit(core, audit(a, tool, `error: ${why}`, parsed.data, where));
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
      const l = launcher ?? defaultOfficeLauncher();
      return [{
        name: OFFICE_SERVER_NAME,
        command: l.command,
        args: [file],
        env: { ...l.env, APPUBOT_GATEWAY_URL: `http://127.0.0.1:${port}`, APPUBOT_TOKEN: token, APPUBOT_THREAD_ID: threadId, APPUBOT_BOT_ID: botId },
      }];
    },
  };
}
