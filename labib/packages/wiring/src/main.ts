/**
 * Labib's one seam in the desktop app's main process (docs/PLAN.md, section 8.4).
 *
 * AppuBot's core takes its parts from outside (`CoreDeps`, apps/desktop/src/main/core/context.ts). Labib adds its own
 * here instead of editing AppuBot's files: the Office manager (`office`, phase 4), learning from conversations
 * (`learning`, @labib/learning), the VM computer (`computerBackends`, `liveScreen`, phase 7), the backend address
 * (`cloudBackendUrl`, phase 5), the relay (`connect`, phase 5), MCP Apps (`mcpApps`: a connector tool's own interface
 * in the chat, its frames served on the gateway's port by `edge`), WebMCP's browser windows (`web`: a bot opens a
 * web page and uses the tools it offers; made on a bot's first `web_*` call or the Browser tab's first `web.*`, and
 * given the main window, where the Browser tab lays a page), the chat channels beside Telegram
 * (`chatChannels`: Slack, Discord, WhatsApp, Teams), and shared agent accounts (`accounts`, @labib/accounts: an
 * agent's sign-ins as accounts, the pool that picks each turn's account, Claude Code's cache and context settings), and
 * My tasks (`tasks`, @labib/tasks: the person's tasks in the workspace's data folder), and Notes (`notes`, @labib/notes:
 * the person's Markdown notes, one file each in the workspace's data folder).
 * apps/desktop/src/main/index.ts spreads this into `createCore` with one `// LABIB:` line (registered in
 * docs/UPSTREAM.md).
 *
 * The developer Inspector (`inspector`, labib/packages/inspector) is there too, off until Settings › About turns it on.
 *
 * Resting when idle (labib/packages/hibernate) is `labibBeforeStart(core)`, which index.ts awaits right before
 * `core.start()`: a sleeper still running steps aside and gives back the port, then the quiet is watched. The Inspector's
 * reads and MCP Apps' calls are stamped here (`activity`), so a panel or a frame that is open keeps Labib awake.
 *
 * The Office manager, the cards (`genui`) and learning are always on. The computer is added when its parts are passed in: `createLabibVm` makes them, and
 * `labibMainOverrides({ vm })` gives them to the core:
 *
 *   const vm = createLabibVm({ dataDir, onDoorRequest: (req) => askThePerson(req) });
 *   const deps = { ...coreDeps, ...labibMainOverrides({ vm }) };
 *   app.on('before-quit', () => void vm.dispose());
 */
import type { ComputerBackend } from '../../../../apps/desktop/src/main/core/services/computerBackend';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { pinWindowsIdentity, WINDOWS_APP_ID } from './winIdentity';
export { devAppId } from './winIdentity';
import { join } from 'node:path';
import type { CoreCtx, GatewayEdge, InspectorHost, PhotosHost, ScreenSource } from '../../../../apps/desktop/src/main/core/context';
import { createMcpAppsHost, type McpAppsCore, type McpAppsHostApi } from '@labib/mcp-apps/host';
import { VmService, type DoorHandler, type LocateOptions } from '@labib/vm-client';
import { createOfficeHost, MANAGER_JOB, MANAGER_ROLE_LINE, managerInstructions, type OfficeHostApi } from '@labib/office-mcp';
import { genuiFromCore, type GenuiHostApi } from '@labib/genui/host';
import { createLearningHost, type LearningCore, type LearningHostApi } from '@labib/learning';
import { RpcError } from '../../../../apps/desktop/src/main/core/util';
import { createInspectorHost, isSecretName } from '@labib/inspector';
import { createWebMcpHost, langOf, type WebCore, type WebMcpHostApi } from '@labib/webmcp';
import { createElectronBrowser } from '@labib/webmcp/electron';
import { createChatChannels, type ChannelsCore, type ChatChannelsService } from '@labib/channels';
import { createAccountsHost, type AccountsCore, type AccountsHostApi } from '@labib/accounts';
import { createTasksHost, type TasksCore, type TasksHostApi } from '@labib/tasks/host';
import { createNotesHost, type NotesCore, type NotesHostApi } from '@labib/notes/host';
import { createMeetingsHost, type MeetingsCore, type MeetingsHostApi } from '@labib/meetings/host'; // LABIB: Meetings
import { createKnowledgeHost, type KnowledgeCore, type KnowledgeHostApi } from '@labib/knowledge/host'; // LABIB: an agent's reference files
import { createPhotosHost, labibServer } from '@labib/photos/host'; // LABIB: photos by API
import { resolve } from 'node:path';
import { activity, type RestCore } from '@labib/hibernate';
import { jadawelMcpUrl } from '@labib/jadawel';
import type { AppLook } from './appLook';
import { readReport, rememberTitleBar, restoreTitleBar, serialiseTitleBar } from '@labib/ui/titleBarColors';
import { setWindowLanguage, windowLanguage } from '@labib/ui/chatWordsCore';
import type { Resting } from '@labib/hibernate/electron';
// workspaces (labib/packages/workspaces): index.ts's `resolvePaths()` returns `labibWorkspacePaths(...)`, and the core is
// made through `labibWorkspaceCore(createCore, deps)`, the stand-in that follows an in-process switch between workspaces
export { workspaceCore as labibWorkspaceCore, workspacePaths as labibWorkspacePaths } from '@labib/workspaces/electron';
// a team's join link (`labib://cloud/join?code=…`): electron/deeplinks.ts opens Join a workspace with it
export { parseJoinLink as labibJoinLink } from '@labib/workspaces';
export { parseTeamHireLink as labibHireLink } from '@labib/brand';
// the Office manager is the person's, not a workspace's: it sees every workspace through the switch (contract 2E)
import { officeWorkspaces } from '@labib/workspaces/electron';

export interface LabibMainOverrides {
  /** the thin backend's address (`CoreDeps.cloudBackendUrl`), once phase 5 has one */
  cloudBackendUrl?: string;
  /** Labib's computer as a computer-use backend (`CoreDeps.computerBackends`), phase 7 */
  computerBackends?: () => ComputerBackend[];
  /** live view's pictures of the computer's screen (`CoreDeps.liveScreen`), phase 7 */
  liveScreen?: () => ScreenSource | null;
  /** the Office manager's host (`CoreDeps.office`): its built-in bot, its tools, its audit */
  office?: (ctx: CoreCtx) => OfficeHostApi;
  /** the host of a bot's cards (`CoreDeps.genui`): show_component and the user's clicks and edits on them */
  genui?: (ctx: Parameters<typeof genuiFromCore>[0]) => GenuiHostApi;
  /** learning from conversations (`CoreDeps.learning`): signals, the reflection, the learned items, `learning.*` */
  learning?: (ctx: LearningCore) => LearningHostApi;
  /** the developer Inspector (`CoreDeps.inspector`) */
  inspector?: (ctx: CoreCtx) => InspectorHost;
  /** MCP Apps' host (`CoreDeps.mcpApps`) */
  mcpApps?: (ctx: McpAppsCore) => McpAppsHostApi;
  /** the gateway's routes that are Labib's (`CoreDeps.edge`): MCP Apps' frames, `/mcp-apps/…` */
  edge?: GatewayEdge;
  /** WebMCP (`CoreDeps.web`): the bots' web pages, in Electron windows of Labib's own browser session */
  web?: (ctx: WebCore & { paths: { dataDir: string } }) => WebMcpHostApi;
  /** pictures of an app an agent made in Jadawel (`CoreDeps.appLook`, ./appLook.ts), for the agent to check it */
  appLook?: (ctx: CoreCtx) => (url: string) => Promise<AppLook>;
  /** Slack, Discord, WhatsApp and Teams beside Telegram (`CoreDeps.chatChannels`, @labib/channels) */
  chatChannels?: (ctx: ChannelsCore) => ChatChannelsService;
  /** shared agent accounts, the account pool (`CoreDeps.accounts`, @labib/accounts, contract 4) */
  accounts?: (ctx: AccountsCore) => AccountsHostApi;
  /** My tasks (`CoreDeps.tasks`, @labib/tasks): the person's tasks in the workspace's data folder, `tasks.*` */
  tasks?: (ctx: TasksCore) => TasksHostApi;
  /** Notes (`CoreDeps.notes`, @labib/notes): the person's notes in the workspace's data folder, `notes.*` */
  notes?: (ctx: NotesCore) => NotesHostApi;
  /** Meetings (`CoreDeps.meetings`, @labib/meetings): plain-text meeting transcripts and minutes, `meetings.*` */
  meetings?: (ctx: MeetingsCore) => MeetingsHostApi;
  /** an agent's reference files (`CoreDeps.knowledge`, @labib/knowledge): `knowledge.*` and its search tools */
  knowledge?: (ctx: KnowledgeCore) => KnowledgeHostApi;
  /** photos by API (`CoreDeps.photos`, @labib/photos): the person's own key for a photo service or the photos their account includes, `photos.*` and generate_photo */
  photos?: (ctx: CoreCtx) => PhotosHost;
}

export interface LabibVmOptions {
  /** Labib's data folder: the machine lives in `<dataDir>/computer/` */
  dataDir: string;
  /**
   * The person's yes or no when the machine wants to reach a host (a card in the app). Without it every request is
   * refused: the computer reaches the internet only with approval.
   */
  onDoorRequest?: DoorHandler;
  /** where labib-vmd is (default: beside the app in `lib/labib/`; `LABIB_VMD` overrides) */
  locate?: LocateOptions;
  /** the fake hypervisor, for demos and tests: no machine boots */
  fake?: boolean;
  log?: (level: 'info' | 'warn', msg: string) => void;
}

/** What the main process holds for the computer: the service (status, set-up, settings for the pages) and its parts. */
export interface LabibVm {
  service: VmService;
  computerBackends: () => ComputerBackend[];
  liveScreen: () => ScreenSource | null;
  /** stops the machine and labib-vmd (on quit) */
  dispose(): Promise<void>;
}

export function createLabibVm(o: LabibVmOptions): LabibVm {
  const service = new VmService({
    dataDir: o.dataDir,
    ...(o.onDoorRequest ? { onDoorRequest: o.onDoorRequest } : {}),
    ...(o.locate ? { locate: o.locate } : {}),
    ...(o.fake ? { fake: true } : {}),
    ...(o.log ? { log: o.log } : {}),
  });
  return {
    service,
    // one backend per call: ComputerService shuts the ones it does not use, and this one's `shutdown` leaves the machine alone
    computerBackends: () => [service.backend()],
    liveScreen: () => service.screenSource(),
    dispose: () => service.dispose(),
  };
}

export function labibMainOverrides(o: { vm?: LabibVm } = {}): LabibMainOverrides {
  // made with the core's services (`mcpApps`), asked by the gateway from its first request (`edge`)
  let apps: McpAppsHostApi | undefined;
  return {
    office: (ctx) => createOfficeHost(ctx, { workspaces: officeWorkspaces, secrets: () => knownSecrets(ctx) }),
    genui: (ctx) => genuiFromCore(ctx),
    learning: (ctx) => createLearningHost(ctx, { runs: () => !(ctx as unknown as CoreCtx).s.home?.away, fail: (code, message) => new RpcError(code, message) }),
    inspector: (ctx) => stampInspector(createInspectorHost({ dataDir: ctx.paths.dataDir, secrets: () => knownSecrets(ctx), log: (m) => ctx.log.warn(m) })),
    mcpApps: (ctx) => (apps = stampMcpApps(createMcpAppsHost(ctx))),
    edge: { request: (req, res) => { const served = apps?.serve(req, res) ?? false; if (served) activity.stamp(MCP_APP_OPEN); return served; } },
    web: (ctx) => {
      // the main window, where the Browser tab lays a page (`web.dock`): the desktop's window module, loaded only here,
      // as hibernate loads it (the core's tests import these overrides under plain Node)
      const windows = () => import('../../../../apps/desktop/src/main/electron/window');
      let quitting: (() => boolean) | undefined;
      void windows().then((w) => { quitting = w.isQuitting; }, () => undefined);
      return createWebMcpHost(ctx, createElectronBrowser({
        dataDir: ctx.paths.dataDir,
        lang: () => langOf(ctx.deps.systemLanguage?.()),
        log: (level, msg) => ctx.log[level](msg),
        mainWindow: async () => (await windows()).mainWindow(),
        isQuitting: () => quitting?.() ?? false,
      }), { windowless: true, fastFetch: globalThis.fetch });
    },
    appLook: (ctx) => {
      // Electron's side is loaded on the first look, as the Browser tab's is
      const made = Promise.all([import('electron'), import('./appLook')]).then(([{ app }, { createAppLook }]) => createAppLook({ ...jadawelWindow(ctx), version: app.getVersion(), signedIn: () => !!ctx.s.cloudAccount?.accountKey() }));
      return async (url) => (await made)(url);
    },
    chatChannels: (ctx) => createChatChannels(ctx),
    accounts: (ctx) => createAccountsHost(ctx, { fail: (code, message) => new RpcError(code, message) }),
    tasks: (ctx) => createTasksHost(ctx, { fail: (code, message) => new RpcError(code, message) }),
    notes: (ctx) => createNotesHost(ctx, { fail: (code, message) => new RpcError(code, message) }),
    meetings: (ctx) => createMeetingsHost(ctx, { fail: (code, message) => new RpcError(code, message) }),
    // an agent's reference files, searched by its file_search / file_outline / file_read_section (@labib/knowledge); the
    // desktop reads Word, PowerPoint, Excel, OpenDocument, HTML, RTF and text with Labib's own readers, PDFs not yet
    knowledge: (ctx) => createKnowledgeHost(ctx, { fail: (code, message) => new RpcError(code, message), extractor: 'desktop' }),
    photos: (ctx) => createPhotosHost(ctx, { fail: (code, message) => new RpcError(code, message), server: labibServer(ctx.s.voice.speech) }),
    ...(o.vm ? { computerBackends: o.vm.computerBackends, liveScreen: o.vm.liveScreen } : {}),
  };
}

/**
 * The secrets this computer knows, for the Inspector to look for by value (it also redacts by name and by shape): the
 * window's token, the keys saved for the agents (`providers.secretEnv`, the ones whose name says key or token), and the
 * Vault's: every saved password, card number, security code and API key, and what the bots' keys files hold
 * (`<dataDir>/vault-keys/*.env`, the files a bot reads its API keys from). Read at most every 30 seconds while it is on.
 */
export function knownSecrets(ctx: CoreCtx): string[] {
  const out: string[] = [ctx.auth.ownerToken];
  try {
    for (const p of ctx.runtime.getProviders()) {
      for (const [k, v] of Object.entries(ctx.s.providers.secretEnv(p.id) ?? {})) if (isSecretName(k)) out.push(v);
    }
  } catch { /* the agents' keys: the other nets still hold */ }
  try {
    for (const item of ctx.s.vault.list().items) {
      for (const field of item.secrets) {
        try { out.push(ctx.s.vault.reveal(item.id, field).value); } catch { /* a secret the keychain won't open is one nobody sees */ }
      }
    }
  } catch { /* the Vault */ }
  // the cloud voice providers' keys (contract 3): Vault items already, named here too, so they stay covered should
  // they ever be kept elsewhere
  try { out.push(...ctx.s.voice.cloud.keys()); } catch { /* no cloud voice */ }
  try { out.push(...(ctx.s.photos?.keys() ?? [])); } catch { /* no photos by API */ }
  try {
    const dir = join(ctx.paths.dataDir, 'vault-keys');
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.env')) continue;
      for (const line of readFileSync(join(dir, f), 'utf8').split('\n')) {
        const at = line.indexOf('=');
        if (at > 0) out.push(line.slice(at + 1).trim().replace(/^(["'])(.*)\1$/, '$2'));
      }
    }
  } catch { /* no keys files */ }
  return out;
}

const INSPECTOR_OPEN = 'the Inspector is open';
const MCP_APP_OPEN = 'an MCP app is open';

/** the Inspector's panel reads all the time while it is open: each read keeps Labib awake a while (hibernate) */
function stampInspector(host: InspectorHost): InspectorHost {
  const read = host.read.bind(host);
  host.read = (p) => { activity.stamp(INSPECTOR_OPEN); return read(p); };
  return host;
}

/** an MCP app's frame calling in (its view, its tools, its messages) keeps Labib awake a while (hibernate) */
function stampMcpApps(host: McpAppsHostApi): McpAppsHostApi {
  const h = host as unknown as Record<string, (...a: unknown[]) => unknown>;
  for (const k of ['view', 'call', 'message', 'permission']) {
    const f = h[k]!.bind(host);
    h[k] = (...a: unknown[]) => { activity.stamp(MCP_APP_OPEN); return f(...a); };
  }
  return host;
}

let resting: Resting | null = null;

/** The file beside the window's own state that keeps the window buttons' last colours, one pair per scheme. */
const TITLE_BAR_FILE = 'title-bar.json';
/** the window's language as it last said it, for the core's own notifications at the next launch */
const LANGUAGE_FILE = 'window-language.txt';

/**
 * The window's language for what main says by itself (a bot's question as a system notification, @labib/ui
 * chatWordsCore `questionTitle`): the window reports it (`labib:language`, the preload's `language`) at start and on
 * each change; main keeps it, and in a file so a launch that starts hidden still speaks it. Never throws.
 */
async function syncLanguage(core: { ctx: CoreCtx }): Promise<void> {
  try {
    const { app, ipcMain } = await import('electron');
    const file = join(app.getPath('userData'), LANGUAGE_FILE);
    // Labib's onboarding defaults to Arabic on fresh installs until the window reports otherwise
    try { setWindowLanguage(readFileSync(file, 'utf8').trim()); } catch { setWindowLanguage('ar'); }
    const syncManagerAndInstructions = () => {
      const lang = windowLanguage() === 'ar' ? 'ar' : 'en';
      const other = lang === 'ar' ? 'en' : 'ar';
      const mgr = core.ctx.s.bots.list().find((b) => core.ctx.s.office?.isManager(b.id));
      if (mgr) {
        const patch: { role?: string; job?: string; instructions?: string } = {};
        if (!mgr.role?.trim() || mgr.role === MANAGER_ROLE_LINE[other]) patch.role = MANAGER_ROLE_LINE[lang];
        if (mgr.job === MANAGER_JOB[other]) patch.job = MANAGER_JOB[lang];
        if (mgr.instructions === managerInstructions(other)) patch.instructions = managerInstructions(lang);
        if (Object.keys(patch).length) core.ctx.s.bots.update(mgr.id, patch);
      }
      for (const b of core.ctx.s.bots.list()) core.ctx.s.bots.scaffold(b, false);
    };
    syncManagerAndInstructions();
    ipcMain.on('labib:language', (_e, lang: unknown) => {
      if (!setWindowLanguage(lang)) return;
      try { writeFileSync(file, windowLanguage()); } catch { /* kept in memory */ }
      syncManagerAndInstructions();
    });
  } catch (e) {
    core.ctx.log.warn('language: could not follow the window', e instanceof Error ? e.message : String(e));
  }
}
const TITLE_BAR_SAVE_MS = 1500;

/**
 * Windows and Linux: the window buttons (Electron's titleBarOverlay) on the colour the window paints under them and in
 * its ink (@labib/ui `titleBar`). The window reports each new pair (`labib:titleBar`, the preload's `titleBar`); main
 * puts that window's buttons on it at once and remembers it per scheme, in memory for `titleBarOverlay()` (a new
 * window, a light/dark switch) and in a file for the next launch. Registered before the window exists, as it reads the
 * file. macOS draws its traffic lights on the window's own glass and has no overlay. Never throws.
 */
async function syncTitleBar(core: { ctx: CoreCtx }): Promise<void> {
  if (process.platform === 'darwin') return;
  try {
    // Electron's side is loaded here, never with this module (as below)
    const { app, BrowserWindow, ipcMain } = await import('electron');
    const file = join(app.getPath('userData'), TITLE_BAR_FILE);
    try { restoreTitleBar(readFileSync(file, 'utf8')); } catch { /* none yet: AppuBot's palette until the first report */ }
    let saveTimer: ReturnType<typeof setTimeout> | null = null;
    // a dialog's dimming is reported too: saved only once the colours have stayed a moment
    const save = () => {
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        saveTimer = null;
        try { writeFileSync(file, serialiseTitleBar()); } catch { /* kept at the next change */ }
      }, TITLE_BAR_SAVE_MS);
      saveTimer.unref?.();
    };
    ipcMain.on('labib:titleBar', (e, input: unknown) => {
      const report = readReport(input);
      const win = BrowserWindow.fromWebContents(e.sender);
      if (!report || !win || win.isDestroyed()) return;
      const colors = { color: report.color, symbolColor: report.symbolColor };
      // what the window painted, whichever scheme main thinks it is in (the window can be a step ahead of it)
      try { win.setTitleBarOverlay(colors); } catch { /* a window with no overlay (the call bar) */ }
      if (rememberTitleBar(report.dark ? 'dark' : 'light', colors)) save();
    });
  } catch (e) {
    core.ctx.log.warn('title bar: could not follow the theme', e instanceof Error ? e.message : String(e));
  }
}

/** Where Jadawel is, the language its pages open in, and the pass that signs the person in to it. */
const jadawelWindow = (ctx: CoreCtx) => ({
  origin: new URL(jadawelMcpUrl(process.env.LABIB_JADAWEL_URL)).origin,
  language: (): 'ar' | 'en' => (windowLanguage() === 'ar' ? 'ar' : 'en'),
  signIn: async (path: string) => (await ctx.s.cloudAccount.asAccount((api) => api.jadawelSignIn(path))).url,
});

/** The apps agents made, opened inside the main window (./jadawelView.ts). Never throws. */
async function followAppView(core: { ctx: CoreCtx }): Promise<void> {
  try {
    const [{ app }, { registerAppView }, { mainWindow }, { openExternalSafe }] = await Promise.all([
      import('electron'), import('./jadawelView'), import('../../../../apps/desktop/src/main/electron/window'), import('../../../../apps/desktop/src/main/electron/ipc'),
    ]);
    registerAppView({
      ...jadawelWindow(core.ctx), version: app.getVersion(), mainWindow,
      account: () => core.ctx.s.cloudAccount?.accountKey(),
      openExternal: openExternalSafe,
      log: (m) => core.ctx.log.warn(m),
    });
  } catch (e) {
    core.ctx.log.warn('apps: could not make the view for them', e instanceof Error ? e.message : String(e));
  }
}

/**
 * Resting when idle (labib/packages/hibernate), awaited right before `core.start()`: a sleeper still running (Labib
 * started again, or woken by it) steps aside and its port is free before the gateway takes it; then the quiet is
 * watched, and after it Labib quits to the sleeper. Never throws: Labib starts whatever happens here.
 */
export async function labibBeforeStart(core: { ctx: CoreCtx }): Promise<void> {
  await syncTitleBar(core);
  await followAppView(core);
  await syncLanguage(core);
  // Windows: the taskbar shows Labib's logo and name, never a development Electron's (winIdentity.ts)
  if (process.platform === 'win32') {
    try {
      const { app, shell } = await import('electron');
      const programs = process.env.APPDATA ? [join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs')] : [];
      pinWindowsIdentity({
        // a built copy with a data folder of its own (index.ts APART) leaves the Start menu alone
        appId: WINDOWS_APP_ID, exe: process.execPath, packaged: app.isPackaged && !process.env.APPUBOT_DATA_DIR, platform: process.platform, programsDirs: programs,
        list: (dir) => readdirSync(dir), readShortcut: (p) => shell.readShortcutLink(p), remove: (p) => rmSync(p, { force: true }), log: core.ctx.log,
      });
    } catch (e) {
      core.ctx.log.warn('windows: could not set the taskbar identity', e instanceof Error ? e.message : String(e));
    }
  }
  try {
    // Electron's side is loaded here, never with this module: the core's tests import the overrides under Node
    const [{ app }, { startResting }, { appIconPath, isQuitting, mainWindow, markQuitting, onWindowCreated }, { voiceBarBot }] = await Promise.all([
      import('electron'),
      import('@labib/hibernate/electron'),
      import('../../../../apps/desktop/src/main/electron/window'),
      import('../../../../apps/desktop/src/main/electron/voiceBar'),
    ]);
    resting = await startResting({ ctx: core.ctx as unknown as RestCore }, {
      mainWindow, onWindowCreated, markQuitting, isQuitting, appIconPath,
      voiceCallOpen: () => voiceBarBot() !== null,
      ...(app.isPackaged ? {} : { devRoot: resolve(app.getAppPath(), '../../labib/vmd') }),
    });
    app.once('will-quit', () => resting?.stop());
  } catch (e) {
    core.ctx.log.warn('hibernate: could not start', e instanceof Error ? e.message : String(e));
  }
}
