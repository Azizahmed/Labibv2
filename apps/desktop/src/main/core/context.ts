/** Shared types for the core: injected dependencies and the service registry. */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { OutwardGate, OutwardRecord } from '@labib/outward'; // LABIB: outward actions' countdown
import type { BrakeService } from './services/brake'; // LABIB
import type { LabibBridge } from '@labib/bridge/host'; // LABIB: Labib in Chrome
import type { FileAccessService } from './services/fileAccess'; // LABIB: the folders agents may use
import type { Duplex } from 'node:stream';
import type { AcpTrace, AgentRuntime, McpServerStdio, RuntimeHooks } from '@appubot/agent-runtime'; // LABIB: AcpTrace (InspectorHost)
import type { MethodParams, MethodResult, NotificationAccess } from '@appubot/protocol'; // LABIB: MethodParams, MethodResult (LearningHost, McpAppsHost, ChatChannelsHost)
import type { FileAttachment } from '@appubot/protocol'; // LABIB: the chat channels' host (`ChatChannelsHost`)
import type { Bot, Thread } from '@appubot/protocol'; // LABIB: the account pool's host (`AccountsHost`)
import type { VoiceOffer } from '@appubot/protocol'; // LABIB: what of the speech models people get
import type { AgentSharePreview } from '@appubot/protocol'; // LABIB: an agent shared as a link (`ShareHost.createAgent`)
import type { Store } from './store';
import type { EventBus } from './events';
import type { AgentContext, Auth } from './auth';
import type { Logger } from './util';
import type { SettingsService } from './services/settings';
import type { BotsService } from './services/bots';
import type { ThreadsService } from './services/threads';
import type { ChatService } from './services/chat';
import type { ProvidersService } from './services/providers';
import type { AcpRegistryService, PackageRunner } from './services/acpRegistry';
import type { ProviderUpdatesService, UpdateIo } from './services/providerUpdates';
import type { ComputerService, ComputerBackend } from './services/computer';
import type { BotScreenHost, BotScreens } from './services/botScreens';
import type { LiveViewService } from './services/liveView';
import type { TeachService } from './services/teach';
import type { SkillsService } from './services/skills';
import type { RoutinesService } from './services/routines';
import type { GroupsService } from './services/groups';
import type { HandoffService } from './services/handoffs';
import type { GoalsService } from './services/goals';
import type { ChannelsService } from './services/channels';
import type { MessengersService } from './services/messengers';
import type { PhotonOrigins } from './services/photon';
import type { ComposioService } from './services/composio';
import type { ComposioConnect } from './services/composioConnect';
import type { RemoteMcp } from './services/mcpRemote';
import type { FilesService } from './services/files';
import type { AgentBridgeService } from './services/agentBridge';
import type { DevicesService } from './services/devices';
import type { ConnectDeps, ConnectService } from './services/connect';
import type { PushService } from './services/push';
import type { TailscaleService } from './services/tailscale';
import type { SystemService } from './services/system';
import type { NotificationsService } from './services/notifications';
import type { HelperTransport } from './services/nativeHelper';
import type { AgentCursorHost } from './services/agentCursor';
import type { PowerHost, PowerService } from './services/power';
import type { AppUpdateService, AppUpdaterHost } from './services/appUpdate';
import type { AnalyticsConfig, AnalyticsService } from './services/analytics';
import type { InputWatchHost } from './services/inputRecorder';
import type { VoiceEngine, VoiceRuntime, VoiceService } from './services/voice';
import type { UsageService } from './services/usage';
import type { LimitsService } from './services/limits';
import type { LimitsFetch } from './services/limits/probes';
import type { ModelEndpointsService } from './services/modelEndpoints';
import type { VaultService } from './services/vault';
import type { ManagerBackend, PasswordManagersService } from './services/passwordManagers';
import type { PasswordManagerId } from '@appubot/protocol';
import type { ConnectorsService } from './services/connectors';
import type { GitHubService, GitIo } from './services/github';
import type { MacLinkService } from './services/macLink';
import type { PcControlService, PcSignHost } from './services/pcControl'; // LABIB
import type { PcUseService } from './services/pcUse'; // LABIB
import type { MacFilesService } from './services/macFiles';
import type { StorageService } from './services/storage';
import type { CharactersService } from './services/characters';
import type { CloudExportService } from './services/cloudExport';
import type { BackupService } from './services/backup';
import type { MemorySearchService } from './services/memorySearch';
import type { MachineLoad } from './services/machineLoad';
import type { MachineAlertsService } from './services/machineAlerts';
import type { DashboardService } from './services/dashboard';
import type { MessageSearchService } from './services/messageSearch';
import type { LibraryFoldersService } from './services/libraryFolders';
import type { LibraryTools } from './services/libraryTools';
import type { WorkflowsService } from './services/workflows';
import type { WorkflowTools } from './services/workflowTools';
import type { WorkflowChatService } from './services/workflowChat';
import type { OutsideApiService } from './services/outsideApi';
import type { Embedder } from './services/memoryEmbedder';
import type { BotBundleService } from './services/botBundle';
import type { AgentShareService } from './services/agentShare'; // LABIB: sharing an agent by link or file
import type { CloudAccountService } from './services/cloudAccount';
import type { LoginsService, LoginScope } from './services/logins';
import type { CreditService } from './services/credit';
import type { AgentSetupService } from './services/agentSetup';
import type { FreeAgentService } from './services/freeAgent';
import type { FreeDefaultService } from './services/freeDefault'; // LABIB
import type { installFreeAgent } from './services/freeAgentInstall';
import type { installNativeAgent } from './services/nativeInstall';
import type { DeviceLoginService } from './services/deviceLogin';
import type { SyncOps } from './sync/syncOps';
import type { SyncSwitch } from './sync/switch';
import type { CloudSyncLink } from './sync/cloudLink';
import type { Runner } from './sync/runner';
import type { SecretSource } from './sync/secretSource';
import type { DataSource } from './sync/dataSource';
import type { SecretShelf } from './sync/shelf';
import type { FirstMerge } from './sync/firstMerge';
import type { Home } from './sync/home';

export interface MemberUser { uid: number; gid: number; home: string; name?: string }

/** what a native notification came to */
export interface NotifyResult { shown: boolean; error?: string }

/**
 * This core runs on an AppuBot Cloud computer (its gateway), not on the user's own machine. Present,
 * the gateway serves only the end-to-end channel and Telegram webhooks to the internet (route `cloud`), Telegram uses
 * webhooks, Connect's relay stays off, routines and turns pause while the backend says the computer is on hold,
 * and the bots' instructions say where they run. Absent (the Mac, Windows, Linux desktops, tests), nothing changes.
 * The object is shared with the headless entry and mutable: `publicUrl` is '' until the backend's bootstrap says it.
 */
export interface CloudDeps {
  /** `https://<slug>.agent37.app`: the public port the phones, the desktop and Telegram reach this computer at */
  publicUrl: string;
  /** LABIB: the addresses it had on the hosts it was moved from: a Telegram webhook still set to one is its own */
  formerUrls?: string[];
  /** what the backend must send the control API (`Authorization: Bearer`), from the instance's env */
  controlToken: string;
  /** the AppuBot Cloud backend (`https://account.appubot.com`) and what this computer sends it */
  backendUrl: string;
  backendToken: string;
  /**
   * agent sessions kept up at once across every bot (the 4 GB computer's measured room: V2).
   * LABIB: the owner's plan's agents at the same time once the backend's heartbeat answer says it (apps/headless heartbeat.ts)
   */
  maxLiveSessions: number;
}

export interface CorePaths {
  /** app data (settings, threads, files registry) */
  dataDir: string;
  /**
   * AppuBot Cloud: the computer's own state, apart from the user's data so deleting that never unpairs or disconnects
   * the computer (`SYSTEM_FILES`: pairings, the Connect identity, the cloud state and credit, kept by the cloud
   * computer's gateway). Default `dataDir`.
   */
  systemDir?: string;
  // LABIB: Labib's hosts (CoreDeps seam): the core asks the host and never imports Labib's code
  /**
   * Labib: the agents' own folders (their programs, sign-in homes, profiles, scratch, the login link catcher, the speech
   * models), apart from `dataDir` on a computer whose agents run as a user of their own that cannot read the core's
   * data (labib/images/computer). Default `dataDir`.
   */
  agentDir?: string;
  /** ~/AppuBot - bot workspaces live here */
  botsRoot: string;
  /** copies of files delivered to devices */
  filesDir: string;
  logsDir: string;
  /** absolute path of packages/mcp-bridge/dist/bridge.mjs (dev) or resources/bridge/bridge.mjs (prod) */
  bridgePath: string;
  /** semantic memory search model / worker paths (optional; falls back to keyword search when absent) */
  memoryModelDir?: string;
  memoryWorkerPath?: string;
  memoryWasmPath?: string;
  /** absolute path of the Swift appubot-helper binary (may not exist) */
  helperPath?: string;
  /** absolute path of the voice host script (out/main/voiceHost.js): the process that runs the speech models (absent in tests) */
  voiceHostPath?: string;
}

/**
 * Re-encoding screenshots for the live view (Electron nativeImage in the app; none in tests): the picture shrunk so
 * its long edge is at most `maxDim` px, as JPEG at `quality` (0..1). Null when it can't (the frame goes out as is).
 */
export interface ImageCodec {
  encode(base64: string, o: { maxDim: number; quality: number }): { data: string; mimeType: string; width: number; height: number } | null;
}

/**
 * A picture of the whole screen for live view (`services/liveView.ts`) where the Mac's native helper isn't there (the
 * AppuBot Cloud computer: an RFB client to its own Xvnc, in its gateway). `frame` answers the
 * newest picture of the display when it changed since `after` (its number), at most `maxDim` px on the long edge as
 * JPEG (or PNG) at `quality` 0..1, else `{ unchanged: true }`; `bounds` is the display in the units input is given in
 * (pixels on X11). `stop` is called when the last device stops watching: nothing may keep running after it.
 */
export interface ScreenSource {
  frame(o: { maxDim: number; quality: number; after: number }): Promise<ScreenFrame>;
  stop(): void;
}
export interface ScreenFrame {
  unchanged?: boolean;
  seq?: number;
  /** base64 picture, when changed */
  image_base64?: string;
  width?: number;
  height?: number;
  bounds?: { x: number; y: number; width: number; height: number };
  cursor?: { x: number; y: number };
}

// LABIB: the Office manager's host (labib/packages/office-mcp), given by the app (`CoreDeps.office`, from
// `@labib/wiring/main`). The core only asks it three things: whether a bot is the Office manager (the one bot
// `agent.office` answers and `bots.delete` spares), what to run when a tool is called, and which extra MCP servers
// that bot's session gets. Absent (tests, the headless computer for now): no bot is the Office manager.
export interface OfficeHost {
  isManager(botId: string): boolean;
  /** one synced Labib (docs/SYNC-PLAN.md): another copy's changes came, and with them maybe its Office manager */
  follow?(merged?: boolean): void;
  /** a call the core refused (the caller was not the Office manager): for the audit */
  refused(a: AgentContext, tool: string): void;
  call(a: AgentContext, tool: string, args: Record<string, unknown>): Promise<{ text: string; isError?: boolean }>;
  /** the MCP servers a session of this bot gets besides AppuBot's own (none for any bot but the Office manager) */
  mcpServers(o: { botId: string; threadId: string; token: string; port: number; bridgePath: string; launcher?: { command: string; env: Record<string, string> } }): McpServerStdio[];
}

// LABIB: the host of a bot's cards (labib/packages/genui, `CoreDeps.genui` from `@labib/wiring/main`): what `agent.ui`
// and `chat.ui` do, and the line about the user's changes to them that opens the bot's next prompt. Absent (tests, an
// app that gave none): the card tools answer that cards aren't available.
export interface GenuiHost {
  call(a: AgentContext, op: string, args: Record<string, unknown>): Promise<{ text: string; isError?: boolean }>;
  event(p: { threadId: string; messageId: string; componentId: string; event: unknown }, via: 'desktop' | 'mobile', device?: string): Promise<{ ok: true; rev: number }>;
  takeNote(threadId: string): string | undefined;
  /** the card of an app a bot made in Jadawel (labib/packages/jadawel), shown by the computer itself; whether it is in the chat */
  showApp?(a: { botId: string; threadId: string }, app: { name: string; url: string; approval?: boolean }): boolean;
}

// LABIB: learning from conversations (labib/packages/learning), given by the app (`CoreDeps.learning`, from
// `@labib/wiring/main`): it watches the chats through the services, reflects in sessions of its own and answers
// `learning.*`. Absent (tests): bots learn only what they choose to remember.
export interface LearningHost {
  /** LABIB: its switches and lessons as one Labib on several computers keeps them (docs/SYNC-PLAN.md) */
  synced?: DataSource;
  get(p: MethodParams<'learning.get'>): MethodResult<'learning.get'>;
  update(p: MethodParams<'learning.update'>): MethodResult<'learning.update'>;
  undo(id: string): MethodResult<'learning.undo'>;
  /** a lesson that waits is written, or turned down */
  keep(id: string, text?: string): MethodResult<'learning.keep'>;
  discard(id: string): MethodResult<'learning.discard'>;
  /** a skill a bot wants to save (`save_skill`) waits for the person; `saved`: it is there already, word for word */
  propose(p: { botId: string; threadId: string; name: string; description: string; body: string }): 'waiting' | 'saved';
  /** whose lesson an id is (memberAccess.ts) */
  botOf(id: string): string | undefined;
  /** a reflection running now, and when the next one is due */
  activity?(): { running: boolean; nextAt?: number };
  /** stops its timers and any reflection running (the core is stopping) */
  stop(): void;
}

// LABIB: the developer Inspector (labib/packages/inspector), given by the app (`CoreDeps.inspector`, from
// `@labib/wiring/main`): a bounded record per chat of its agent's raw ACP traffic, the bot's gateway calls and the
// session's life, read by the computer's own window (`inspector.*`). While it is off each hook is a cheap check.
export interface InspectorHost {
  /** what a chat's agent session is made with: the raw ACP tap (`CreateSessionOptions.trace`) */
  session(o: { threadId: string; botId: string; providerId: string; token: string }): { trace?: AcpTrace };
  /** a moment of a chat's agent session (started, restart, idle, closed, error) */
  lifecycle(threadId: string, what: string, data?: Record<string, unknown>): void;
  /** a bot's gateway call (role `agent`): the function it returns is called with its answer */
  call(a: AgentContext | undefined, method: string, params: unknown): ((result: unknown, error?: { code: string; message: string }) => void) | undefined;
  read(p: { threadId?: string; after: number; waitMs: number; limit: number }): Promise<MethodResult<'inspector.read'>>;
  set(p: { enabled?: boolean; clear?: boolean; threadId?: string }): MethodResult<'inspector.set'>;
}

// LABIB: MCP Apps (labib/packages/mcp-apps), given by the app (`CoreDeps.mcpApps`, from `@labib/wiring/main`): a
// connector tool's own interface shown in the chat. The core tells it of a connector tool a bot calls (`toolCall`, the
// tool's result then goes to what it returns) and passes on the window's `mcpApps.*` methods. Absent: no app is shown.
export interface McpAppsHost {
  /** what Labib's MCP client says of itself to a connector's server (`capabilities.extensions`) */
  capabilities(): { extensions?: Record<string, object> };
  /** a tool's interface and visibility, from its `_meta` (undefined: it has none) */
  toolUi(meta: unknown): { resourceUri?: string; visibility?: ('model' | 'app')[] } | undefined;
  toolCall(o: {
    threadId: string; botId: string; connectorId: string; connector: string;
    tool: { name: string; title?: string; description?: string; inputSchema: Record<string, unknown>; ui?: { resourceUri?: string; visibility?: ('model' | 'app')[] } };
    args: Record<string, unknown>;
  }): ((result: unknown) => Promise<void>) | undefined;
  view(appId: string): MethodResult<'mcpApps.view'>;
  call(appId: string, name: string, args: Record<string, unknown>): Promise<MethodResult<'mcpApps.call'>>;
  message(appId: string, content: unknown[]): Promise<{ ok: true }>;
  permission(appId: string, grant?: boolean): { allowed: boolean };
  /** a connector changed or went: its interfaces are read afresh */
  forget(connectorId: string): void;
}

// LABIB: WebMCP (labib/packages/webmcp): a bot opens web pages in Labib browser windows and uses the tools the pages
// offer. Given by the desktop app (`CoreDeps.web`, from `@labib/wiring/main`), made on the first `agent.web` call; the
// core only hands it the calls. The headless computer gives one over a windowless Chromium (`@labib/webmcp/cdp`, item 75).
// Absent (tests): `agent.web` says web pages are not available.
export interface WebHost {
  call(a: AgentContext, tool: string, args: Record<string, unknown>): Promise<{ text: string; isError?: boolean }>;
  // LABIB: the Browser tab of a bot's panel (`web.*`, the computer's own window only); false: there is no such tab
  tabs(botId: string): MethodResult<'web.tabs'>;
  dock(tabId: string | null, bounds?: MethodParams<'web.dock'>['bounds'], radius?: number): Promise<boolean>;
  nav(tabId: string, action: MethodParams<'web.nav'>['action']): Promise<boolean>;
  revoke(threadId: string, site: string): void;
}

// LABIB: Labib's other chat channels (labib/packages/channels: Slack, Discord, WhatsApp, Microsoft Teams), given by the
// app (`CoreDeps.chatChannels`). The core hands it what it hands Telegram's channels (`ChannelsService` forwards its
// start, stop, wake, and what a bot sends mid-turn), its three settings methods, and the gateway's `/hooks/:platform/:id`
// on a cloud computer. Absent (tests, an app that gives none): those methods answer `unavailable`.
export interface ChatChannelsHost {
  list(): MethodResult<'chatChannels.list'>;
  configure(p: MethodParams<'chatChannels.configure'>): Promise<MethodResult<'chatChannels.configure'>>;
  remove(id: string): Promise<{ ok: true }>;
  start(): Promise<void>;
  stop(markStopped?: boolean): Promise<void>;
  afterWake(why: string): Promise<void>;
  said(agentMessageId: string, text: string): void;
  fileSent(agentMessageId: string, file: FileAttachment): void;
  /** where a turn's reply goes back to, as plain data (kept over a restart), and set again after it */
  routeOf?(agentMessageId: string): Record<string, unknown> | undefined;
  reroute?(agentMessageId: string, turn: Record<string, unknown>): void;
  /** a platform's delivery to this computer's public port; null: no channel takes it (404) */
  webhook(platform: string, id: string, req: Request): Promise<Response | null>;
  listening(): string[];
  // one synced Labib, several copies (docs/SYNC-PLAN.md, Phase 4): the channels as they sync; each listening or resting as
  // `ChannelsService.mayListen` says now; none taking anything more in; whether there are any to hand over
  synced?: SecretSource;
  follow?(): Promise<void>;
  rest?(): Promise<void>;
  toHandOver?(): boolean;
}

// LABIB: workspaces (labib/packages/workspaces), given by the desktop app (`CoreDeps.workspaces`, from
// `@labib/wiring/main`): the computer's data sets, Personal and the others, and the switch between them (which stops this
// core and starts another on the other workspace's paths). Absent (tests, the headless computer): `workspaces.*` answers
// `unavailable` and notifications are never muted.
export interface WorkspacesHost {
  list(): MethodResult<'workspaces.list'>;
  create(p: MethodParams<'workspaces.create'>): Promise<MethodResult<'workspaces.create'>>;
  update(p: MethodParams<'workspaces.update'>): MethodResult<'workspaces.update'>;
  delete(p: MethodParams<'workspaces.delete'>): Promise<MethodResult<'workspaces.delete'>>;
  // LABIB: (team workspaces) restoring a team's archive asks the backend, so it may answer later
  restore(p: MethodParams<'workspaces.restore'>): MethodResult<'workspaces.restore'> | Promise<MethodResult<'workspaces.restore'>>;
  switch(p: MethodParams<'workspaces.switch'>): Promise<MethodResult<'workspaces.switch'>>;
  /** Copy to… another workspace here: the bot waits in its `pending-imports/` until it opens (6B) */
  copyBot(p: MethodParams<'bots.copyToWorkspace'>): Promise<MethodResult<'bots.copyToWorkspace'>>;
  // LABIB: team workspaces (through the Labib account): a join code, asking to join, the requests, answering, a new team
  invite(p: MethodParams<'workspaces.invite'>): Promise<MethodResult<'workspaces.invite'>>;
  join(p: MethodParams<'workspaces.join'>): Promise<MethodResult<'workspaces.join'>>;
  requests(p: MethodParams<'workspaces.requests'>): Promise<MethodResult<'workspaces.requests'>>;
  answer(p: MethodParams<'workspaces.answer'>): Promise<MethodResult<'workspaces.answer'>>;
  // LABIB: the members panel, as the phone reads it: a team workspace's people, and suspending one or letting them back in
  members(p: MethodParams<'workspaces.members'>): Promise<MethodResult<'workspaces.members'>>;
  suspendMember(p: MethodParams<'workspaces.suspendMember'>): Promise<MethodResult<'workspaces.suspendMember'>>;
  team(p: MethodParams<'workspaces.team'>): Promise<MethodResult<'workspaces.team'>>;
  /** the workspace this core serves has its notifications muted */
  muted(): boolean;
  /** stops its timers (the core is stopping) */
  stop(): void;
}

// LABIB: shared agent accounts, the account pool (labib/packages/accounts, contract 4), given by the app
// (`CoreDeps.accounts`): the `accounts.*` and `agents.tuning.*` methods, the account each turn of a pooled bot runs on
// (`beforeTurn`, which may move the thread to another account: its session then starts afresh, primed with the
// conversation), and what Claude Code's sessions get in their environment (its cache and context settings).
// Absent (tests, an app that gave none): those methods answer `unavailable` and every turn runs where it is.
// On a team's computer every account is one member's own: `mayUse` says which run in a login scope (`providers.list`
// shows only those), `claim` makes a member's new profile theirs, and `ownThread` keeps every session off the others.
export interface AccountsViewer { scope: string; emails: boolean; here?: boolean; admin?: boolean; member?: string }
export interface AccountsHost {
  list(providerId: string, viewer: AccountsViewer): MethodResult<'accounts.list'>;
  add(p: MethodParams<'accounts.add'>, viewer: AccountsViewer): Promise<MethodResult<'accounts.add'>>;
  remove(id: string, viewer: AccountsViewer): Promise<{ ok: true }>;
  rename(id: string, label: string, viewer: AccountsViewer): Promise<MethodResult<'accounts.rename'>>;
  setPool(providerId: string, on: boolean, viewer: AccountsViewer): MethodResult<'accounts.pool'>;
  dismissNotice(notice: MethodParams<'accounts.dismissNotice'>['notice']): MethodResult<'accounts.dismissNotice'>;
  mayUse(providerId: string, scope: string): boolean;
  claim(providerId: string, memberId: string): void;
  ownThread(thread: Thread, bot: Bot): Thread;
  tuning(providerId: string): MethodResult<'agents.tuning.get'>;
  setTuning(providerId: string, patch: MethodParams<'agents.tuning.set'>['tuning']): MethodResult<'agents.tuning.set'>;
  beforeTurn(thread: Thread, bot: Bot): Thread;
  sessionEnv(providerId: string): Record<string, string>;
  stop(): void;
}

// LABIB: My tasks (labib/packages/tasks), given by the app (`CoreDeps.tasks`): the person's tasks in this workspace's
// data folder, and who may see and change which (from the caller's role, team member and bot id, `who`). Absent (tests,
// an app that gave none): `tasks.*` answers `unavailable`.
export interface TasksHost {
  /** LABIB: the tasks, and the calendar they are copied to, as one Labib on several computers keeps them (docs/SYNC-PLAN.md) */
  records?: DataSource;
  calendarChoice?: DataSource;
  /** LABIB: this copy of Labib writes the calendar from now */
  takeOver?(): void;
  list(p: MethodParams<'tasks.list'>, who: TaskCaller): MethodResult<'tasks.list'>;
  add(p: MethodParams<'tasks.add'>, who: TaskCaller): MethodResult<'tasks.add'>;
  update(p: MethodParams<'tasks.update'>, who: TaskCaller): MethodResult<'tasks.update'>;
  remove(p: MethodParams<'tasks.remove'>, who: TaskCaller): MethodResult<'tasks.remove'>;
  // LABIB: the calendar timed tasks are copied to (off by default), the person's alone
  syncGet(who: TaskCaller): Promise<MethodResult<'tasks.sync.get'>>;
  syncSet(p: MethodParams<'tasks.sync.set'>, who: TaskCaller): Promise<MethodResult<'tasks.sync.set'>>;
}
/** LABIB: who calls `tasks.*`, as the core knows it */
export interface TaskCaller { role: 'owner' | 'full' | 'limited' | 'agent'; member?: string; /** the computer's own account on a team's computer */ account?: boolean; agent?: { botId: string; threadId: string } }
// LABIB: Notes (labib/packages/notes), given by the app (`CoreDeps.notes`): the person's notes in this workspace's data
// folder, and who may see and change which (the caller's role, team member, bot id and the turn's origin, `who`, the
// same caller as My tasks'). Absent (tests, an app that gave none): `notes.*` answers `unavailable`.
export interface NotesHost {
  /** LABIB: the notes as one Labib on several computers keeps them (docs/SYNC-PLAN.md); `keepBeside`: words two copies changed at once */
  synced?: DataSource & { keepBeside(id: string, body: string): void };
  list(p: MethodParams<'notes.list'>, who: TaskCaller): MethodResult<'notes.list'>;
  get(p: MethodParams<'notes.get'>, who: TaskCaller): MethodResult<'notes.get'>;
  add(p: MethodParams<'notes.add'>, who: TaskCaller): MethodResult<'notes.add'>;
  update(p: MethodParams<'notes.update'>, who: TaskCaller): MethodResult<'notes.update'>;
  remove(p: MethodParams<'notes.remove'>, who: TaskCaller): MethodResult<'notes.remove'>;
}
// LABIB: Meetings (labib/packages/meetings), given by the app (`CoreDeps.meetings`): plain-text transcripts and minutes
// in this workspace's data folder; absent (tests, an app that gave none): `meetings.*` answers `unavailable`.
export interface MeetingsHost {
  list(p: MethodParams<'meetings.list'>, who: TaskCaller): MethodResult<'meetings.list'>;
  get(p: MethodParams<'meetings.get'>, who: TaskCaller): MethodResult<'meetings.get'>;
  start(p: MethodParams<'meetings.start'>, who: TaskCaller): MethodResult<'meetings.start'>;
  append(p: MethodParams<'meetings.append'>, who: TaskCaller): MethodResult<'meetings.append'>;
  finish(p: MethodParams<'meetings.finish'>, who: TaskCaller): MethodResult<'meetings.finish'>;
  update(p: MethodParams<'meetings.update'>, who: TaskCaller): MethodResult<'meetings.update'>;
  remove(p: MethodParams<'meetings.remove'>, who: TaskCaller): MethodResult<'meetings.remove'>;
}

// LABIB: photos by API (labib/packages/photos), given by the app (`CoreDeps.photos`): the person's own key for a photo
// service, and the `generate_photo` tool it gives the agents with no photo maker of their own. Absent (tests, an app that
// gave none): `photos.*` answers `unavailable` and no agent gets the tool.
export interface PhotosHost {
  get(refresh?: boolean): Promise<MethodResult<'photos.get'>>;
  /** signed in or out: the account may include photos */
  accountChanged(): void;
  save(p: MethodParams<'photos.save'>): MethodResult<'photos.save'>;
  remove(p: MethodParams<'photos.delete'>): MethodResult<'photos.delete'>;
  use(p: MethodParams<'photos.use'>): MethodResult<'photos.use'>;
  test(p: MethodParams<'photos.test'>): Promise<MethodResult<'photos.test'>>;
  models(p: MethodParams<'photos.models'>): Promise<MethodResult<'photos.models'>>;
  make(who: { botId: string; threadId: string }, p: MethodParams<'agent.photos.make'>): Promise<MethodResult<'agent.photos.make'>>;
  /** an agent on this provider gets the tool now */
  offered(providerId: string): boolean;
  /** the saved keys, for the Inspector to hide */
  keys(): string[];
}

// LABIB: an agent's reference files (labib/packages/knowledge), given by the app (`CoreDeps.knowledge`): the files the
// person added for an agent, read on this computer and searchable by that agent alone. The window's calls name the agent
// (`botId`, checked in handlers.ts against the caller's team member); an agent's calls take its session's bot id, never a
// param. Absent (tests, an app that gave none): `knowledge.*` answers `unavailable` and no agent gets the tools.
export interface KnowledgeHost {
  /** LABIB: the agents' files as one Labib on several computers keeps them (docs/SYNC-PLAN.md) */
  synced?: DataSource;
  /** LABIB: a stored file's bytes came from another copy of Labib */
  arrived?(fileId: string): void;
  list(p: MethodParams<'knowledge.list'>): MethodResult<'knowledge.list'>;
  add(p: MethodParams<'knowledge.add'>): Promise<MethodResult<'knowledge.add'>>;
  pin(p: MethodParams<'knowledge.pin'>): Promise<MethodResult<'knowledge.pin'>>;
  remove(p: MethodParams<'knowledge.remove'>): MethodResult<'knowledge.remove'>;
  reindex(p: MethodParams<'knowledge.reindex'>): MethodResult<'knowledge.reindex'>;
  search(botId: string, p: MethodParams<'agent.knowledge.search'>): MethodResult<'agent.knowledge.search'>;
  outline(botId: string, p: MethodParams<'agent.knowledge.outline'>): MethodResult<'agent.knowledge.outline'>;
  read(botId: string, p: MethodParams<'agent.knowledge.read'>): MethodResult<'agent.knowledge.read'>;
  /** a file sent to the agent in a chat: searchable, not one of its reference files */
  attach(botId: string, fileId: string): Promise<void>;
  /** the agent has reference files: its bridge offers the three tools, its instructions name them */
  hasReferences(botId: string): boolean;
  /** the list of its reference files that opens a new session, or null */
  preface(botId: string): string | null;
  forgetBot(botId: string): void;
  stop(): void;
}

// LABIB: Share links (labib/packages/share), given by a cloud computer (`CoreDeps.share`, apps/headless): a page a bot
// showed, published at the computer's own address once the person allows it, listed and revoked by the person and by the
// bot that shared it (`who`, the same caller as My tasks'). Absent (a desktop, tests): `agent.share.*` and `shares.*`
// answer `unavailable`.
export interface ShareHost {
  create(p: MethodParams<'agent.share.create'>, who: TaskCaller): Promise<MethodResult<'agent.share.create'>>;
  list(who: TaskCaller): MethodResult<'shares.list'>;
  revoke(p: MethodParams<'shares.revoke'>, who: TaskCaller): MethodResult<'shares.revoke'>;
  /**
   * LABIB: an agent the person shares (`bots.share.link`): its package as packed now (the link's snapshot) and what it
   * shows; the core checked who asks and which agent is theirs. The same agent again: its live link, unchanged.
   */
  createAgent(p: { botId: string; days?: number; pkg: Buffer; preview: AgentSharePreview; slug: string }, who: TaskCaller): MethodResult<'shares.list'>['items'][number];
  /** LABIB: a page the person shares from the rail's Pages (`shares.createPage`): their click is the approval (2026-12-19 #4) */
  createPage(p: MethodParams<'shares.createPage'>, who: TaskCaller): MethodResult<'shares.createPage'>;
  /** LABIB: a dashboard its owner shares, and a live link's password (feedback 2026-12-29 #3, #5) */
  createDashboard(p: MethodParams<'shares.createDashboard'>, who: TaskCaller): MethodResult<'shares.createDashboard'>;
  setPassword(p: MethodParams<'shares.setPassword'>, who: TaskCaller): MethodResult<'shares.setPassword'>;
  /** LABIB: pages or a dashboard were deleted: their links stop */
  dropped(o: { pageIds?: readonly string[]; boardId?: string }): void;
  /** LABIB: the pages with a link that still works, by file id: they stay in Pages (`FilesService.keepOldPages`) */
  sharedPageIds(): string[];
  stop(): void;
}

// LABIB: the headless computer (apps/headless) answers its own routes on the gateway's port, before the gateway sees them
export interface GatewayEdge {
  /** true: the request is handled here (the gateway never sees it) */
  request?(req: IncomingMessage, res: ServerResponse): boolean;
  /** true: the upgrade is handled here */
  upgrade?(req: IncomingMessage, socket: Duplex, head: Buffer): boolean;
}

export interface CoreDeps {
  paths: CorePaths;
  // LABIB: the Office manager's host, made once the core's services stand (`OfficeHost`)
  office?: (ctx: CoreCtx) => OfficeHost;
  // LABIB: the host of a bot's cards, made once the core's services stand (`GenuiHost`)
  genui?: (ctx: CoreCtx) => GenuiHost;
  // LABIB: learning from conversations, made once the core's services stand (`LearningHost`)
  learning?: (ctx: CoreCtx) => LearningHost;
  // LABIB: the developer Inspector (`InspectorHost`), made before the agent runtime
  inspector?: (ctx: CoreCtx) => InspectorHost;
  // LABIB: MCP Apps' host, made once the core's services stand (`McpAppsHost`)
  mcpApps?: (ctx: CoreCtx) => McpAppsHost;
  // LABIB: WebMCP's host (`WebHost`), with the app's browser windows in it
  web?: (ctx: CoreCtx) => WebHost;
  // LABIB: pictures of an app an agent made in Jadawel (`agent.apps.look`), for the agent to check it; absent without a window
  appLook?: (ctx: CoreCtx) => (url: string) => Promise<MethodResult<'agent.apps.look'>>;
  // LABIB: the chat channels' host (`ChatChannelsHost`), made once the core's services stand
  chatChannels?: (ctx: CoreCtx) => ChatChannelsHost;
  // LABIB: the workspaces' host (`WorkspacesHost`), made once the core's services stand
  workspaces?: (ctx: CoreCtx) => WorkspacesHost;
  // LABIB: the account pool (`AccountsHost`), made once the core's services stand
  accounts?: (ctx: CoreCtx) => AccountsHost;
  // LABIB: My tasks (`TasksHost`), made once the core's services stand
  tasks?: (ctx: CoreCtx) => TasksHost;
  /** LABIB: how long outward actions wait, in place of `settings.undoSeconds` (tests) */
  undoDelayMs?: number;
  // LABIB: Notes (`NotesHost`), made once the core's services stand
  notes?: (ctx: CoreCtx) => NotesHost;
  // LABIB: Meetings (`MeetingsHost`), made once the core's services stand
  meetings?: (ctx: CoreCtx) => MeetingsHost;
  // LABIB: Share links (`ShareHost`), made once the core's services stand; a cloud computer's alone
  share?: (ctx: CoreCtx) => ShareHost;
  // LABIB: an agent's reference files (`KnowledgeHost`), made once the core's services stand
  knowledge?: (ctx: CoreCtx) => KnowledgeHost;
  // LABIB: photos by API (`PhotosHost`), made once the core's services stand
  photos?: (ctx: CoreCtx) => PhotosHost;
  // LABIB: the network hold on a cloud computer (apps/headless `netHold.ts`), made once the core's services stand
  netHold?: (ctx: CoreCtx) => NetHoldHost;
  /** Factory: the core owns the hooks, so it constructs the runtime itself. */
  runtime: (hooks: RuntimeHooks) => AgentRuntime;
  imageCodec?: ImageCodec;
  openExternal: (url: string) => Promise<void> | void;
  openTerminal: (command: string) => Promise<void> | void;
  /** SVG → JPEG bytes at `size`px (the Telegram bot's profile photo; Electron offscreen window; absent in tests). */
  svgToJpeg?: (svg: string, size: number) => Promise<Uint8Array>;
  /**
   * The app's own face for a bot's visual page (a variable WOFF2 as base64, with its family name): sent inside the page's
   * document to an app that asks for it (`/pages/:id?font=app`: the desktop window, which is set in it). Absent or null:
   * the system's face.
   */
  pageFont?: () => { family: string; woff2: string } | null;
  /** turn the ACP registry on though `ACP_REGISTRY` is off (tests) */
  acpRegistry?: boolean;
  /** override HTTP fetches made for the ACP registry, its agents' downloads, update checks and AppuBot Connect (tests) */
  fetch?: typeof fetch;
  /** AppuBot Connect's service URL and connector (tests) */
  connect?: ConnectDeps;
  /**
   * Pairing a phone and AppuBot Connect need this computer signed in to AppuBot (`cloudAccount.isSignedIn`):
   * `pairing.start` refuses `sign_in_required` and the relay isn't dialled while signed out. Set by the app; off in tests
   * unless they ask. An AppuBot Cloud computer is the account's own: always signed in.
   */
  accountRequired?: boolean;
  /**
   * A thread never sits empty: the bot opens a new one itself with a short line (`ChatService.openThread`, a turn of
   * AppuBot's own). Set by the apps; off in tests unless they ask (a turn per new thread would run under each of them).
   */
  threadOpeners?: boolean;
  /** override how agent updates look at and run the CLIs on this Mac (tests) */
  updateIo?: Partial<UpdateIo>;
  /** override how git, the GitHub CLI and ssh-keygen are found and run (tests: `services/github.ts`) */
  gitIo?: Partial<GitIo>;
  /** override how OpenCode, the free agent, is downloaded and installed (tests) */
  freeAgentInstall?: typeof installFreeAgent;
  /** Claude Code's, Codex's and Copilot's own download (`nativeInstall.ts`), swapped in tests */
  nativeInstall?: typeof installNativeAgent;
  /** override how the ACP registry's npm / Python packages are installed (tests) */
  packageRunner?: Partial<PackageRunner>;
  /** override the home folder searched for agent profiles (`~/.claude-*`, Synara's) and for the agents' logs Usage reads (tests) */
  homeDir?: string;
  // LABIB: storage minimization hooks (Electron web HTTP cache sweep, temp dir & statfs overrides in tests)
  clearWebCache?: () => Promise<void>;
  storageTmpDir?: string;
  statfs?: (path: string) => Promise<{ bsize: number; blocks: number; bavail: number }>;
  // LABIB: Labib's hosts (CoreDeps seam): the core asks the host and never imports Labib's code
  /**
   * Labib: on a computer whose agents run as a user of their own, hands a file or folder the core made for them (with a
   * mode that leaves others out) to that user. Absent elsewhere.
   */
  agentOwn?: (path: string) => void;
  /**
   * LABIB: a company's computer (apps/headless/src/people.ts): each person's agents, their folders and their home are a
   * system user's of their own, so no colleague's agent can open them. Absent elsewhere.
   */
  people?: {
    /** added to the environment of a program started for a person (`LoginEnv.personEnv`) */
    env(scope: string): Record<string, string>;
    /** the folder and all in it is that person's alone */
    keep(dir: string, scope: string): boolean;
    /** whether that person could read (or write) it themselves */
    may(scope: string, path: string, write?: boolean): boolean;
  };
  /** override Composio's MCP and sign-in (tests) */
  composioConnect?: () => ComposioConnect;
  /** where Photon (a bot's iMessage) answers; tests point it at a stand-in */
  photon?: PhotonOrigins;
  /** override the client for apps on their own servers (tests) */
  remoteMcp?: () => RemoteMcp;
  /** Show a path in Finder: folders open, files are revealed (never launched). Falls back to openExternal(file://). */
  openPath?: (path: string) => Promise<void> | void;
  /** open a file in its default app (only AppuBot's own files go here: `files.open`) */
  openFile?: (path: string) => Promise<void> | void;
  /** moves a file to the OS's Trash (Electron `shell.trashItem`): the old version of a file a bot on another computer replaced (`macLink.put`) */
  trashItem?: (path: string) => Promise<void>;
  /** OS Downloads folder (default ~/Downloads) */
  downloadsDir?: () => string;
  /** shows a notification; resolves with whether the OS took it (`error` says why not) */
  nativeNotify: (title: string, body: string, onClick?: () => void) => Promise<NotifyResult> | void;
  /** whether the OS shows AppuBot's notifications (absent: `unknown`) */
  notificationAccess?: () => Promise<NotificationAccess>;
  /** asks the OS to allow them (macOS: its prompt, while not asked yet) */
  requestNotifications?: () => Promise<NotificationAccess>;
  /** opening AppuBot at login (absent in dev and test instances, which must not register themselves) */
  loginItem?: { get(): boolean; set(on: boolean): void };
  /**
   * How to load `@trycua/cua-driver` (`''`) or its `/electron` entry. Packaged builds load it from app.asar.unpacked:
   * Cua hands its dylib path straight to dlopen, which cannot read inside app.asar. Default: a plain import.
   */
  importCua?: (entry: '' | '/electron') => Promise<unknown>;
  /**
   * When computer use may start its backend at launch (Cua's driver takes ~70ms of the main thread): the desktop
   * resolves it once the window's page has started loading, so that work runs while the renderer is busy. Absent:
   * right after `core.start()` returns.
   */
  computerStartAfter?: Promise<unknown>;
  /** Draws the bot's pointer on the Mac's screen while it uses the computer (Electron overlay; absent in tests). */
  agentCursor?: AgentCursorHost;
  /** LABIB: the sign and its Stop button while an agent in the cloud uses this computer (Electron; absent in tests) */
  pcSign?: PcSignHost;
  /**
   * Teach mode's recording on Windows and Linux: global mouse/keyboard hooks, the window in front, display pictures
   * (Electron + uiohook-napi; absent on macOS, where the Swift helper records, and in tests).
   */
  inputWatch?: InputWatchHost;
  /** Keeps the Mac awake (Electron powerSaveBlocker/powerMonitor + pmset; macOS app only, never dev-harness instances). */
  power?: PowerHost;
  /** AppuBot's own updates (electron-updater; the packaged real app only, and only builds that can update themselves) */
  appUpdater?: AppUpdaterHost;
  /** where the version policy is read (the packaged real app only): a stopped version refuses everything but updating */
  versionPolicyUrl?: string;
  /** anonymous usage analytics (PostHog; the packaged real app only) */
  analytics?: AnalyticsConfig;
  /** Electron main only, after app ready: `requestMacOSPermissions()` from @trycua/cua-driver/electron */
  requestCuaPermissions?: () => Promise<{ accessibility: boolean; screenRecording: boolean }> | { accessibility: boolean; screenRecording: boolean };
  version: string;
  /** this computer's name (a Mac's as Finder shows it, `electron/computerName.ts`); main updates it on a rename */
  hostName: string;
  /** the device's language, as a BCP 47 tag ("hi-IN"): bots write in it by default (absent: no such line in their instructions) */
  systemLanguage?: () => string | undefined;
  log?: Logger;
  /** validate snapshots/results/events against the protocol schemas (dev/test) */
  validate?: boolean;
  /** override workflow retry delays in tests (ms) */
  workflowRetryMs?: readonly number[];
  /** override password manager backends in tests */
  passwordManagers?: Partial<Record<PasswordManagerId, ManagerBackend>>;
  /** override the gateway port (0 = ephemeral, used by tests) */
  port?: number;
  /** bind host override (default '::' falling back to 0.0.0.0) */
  host?: string;
  isAppFocused?: () => boolean;
  showApp?: (threadId?: string) => void;
  /** a voice call from the menu bar is open (`electron/voiceBar.ts`): a downloaded update doesn't restart meanwhile */
  voiceCallOpen?: () => boolean;
  /** the main window is out of sight (menu bar only): the relaunch after an update stays that way */
  windowHidden?: () => boolean;
  /**
   * How long since the user last touched the keyboard or mouse, in ms (Electron's powerMonitor: whole seconds). Background
   * computer use waits for a pause with it where the native helper can't say (Windows, Linux, an older helper).
   */
  systemIdleMs?: () => number;
  /** the screen is locked (Electron's powerMonitor): the user isn't at this computer, whatever the idle time says */
  screenLocked?: () => boolean;
  /**
   * Calls `fn` when the computer wakes from sleep or its screen is unlocked (Electron's powerMonitor `resume` and
   * `unlock-screen`); returns the unsubscribe. AppuBot Connect checks its relay socket then (`ConnectService.nudge`).
   */
  onWake?: (fn: (why: string) => void) => () => void;
  /** override computer backends (tests; `screen`: a bot's own screen, `botScreens`); default: [Cua, Native] */
  computerBackends?: (screen?: string) => ComputerBackend[];
  /** your AppuBot computer: a display of its own per bot (`services/botScreens.ts`); absent: the bots share one screen */
  botScreens?: BotScreenHost;
  /**
   * Live view's pictures where there is no native helper (the AppuBot Cloud computer's screen through its own VNC
   * display, `ScreenSource`); input then goes through the computer-use backend's desktop scope. Made on the first
   * watch, so nothing runs until a device watches; null where the screen can't be read.
   */
  liveScreen?: () => ScreenSource | null;
  /** override the native helper transport factory (tests) */
  helperTransport?: () => HelperTransport | null;
  /** override tailscale CLI lookup (tests) */
  tailscale?: TailscaleService;
  /** how to launch the MCP bridge: defaults to process.execPath (+ ELECTRON_RUN_AS_NODE=1 under Electron) */
  bridgeLauncher?: { command: string; env: Record<string, string> };
  /** where the sherpa-onnx addon for this OS and chip is (Electron main resolves it; absent: voice unsupported) */
  voiceRuntime?: VoiceRuntime;
  /** override what runs the speech model (tests) */
  voiceEngine?: VoiceEngine;
  /** LABIB: how a live call's socket to Labib's server is opened (services/voiceLive.ts); unset: Node's, the token in a header. Tests pass a fake. */
  voiceLiveConnect?: import('@appubot/client').VoiceLiveConnect;
  // LABIB: what of voice people get (protocol `VOICE_OFFER`); the tests of the providers by API key turn them on
  voiceOffer?: VoiceOffer;
  /**
   * Decodes a compressed recording (WebM/Opus, MP3, M4A, WAV…) to 16 kHz mono PCM (Electron offscreen window; absent
   * in tests, where only PCM and OGG/Opus are read).
   */
  decodeAudio?: (bytes: Uint8Array, mimeType: string) => Promise<{ pcm16: Int16Array; sampleRate: number }>;
  /**
   * Encrypts the Vault's secrets with the OS's keychain (Electron safeStorage). Absent (tests, or no keychain), they
   * are kept as they are in a file only this user can read.
   */
  secretBox?: { encrypt(plain: string): string; decrypt(sealed: string): string };
  /** skip starting background things like provider detection/channels (tests) */
  quiet?: boolean;
  /** this is an AppuBot Cloud computer (see `CloudDeps`); absent everywhere else */
  cloud?: CloudDeps;
  // LABIB: the backend's `/control/*` API and the desktop's screen socket, served by apps/headless on the gateway's own port
  edge?: GatewayEdge;
  /**
   * The AppuBot Cloud backend the Mac's `cloudAccount` service talks to (default `https://account.appubot.com`; a staging
   * backend, or a fake in tests). Only read on the user's own computer, never on the cloud one.
   */
  cloudBackendUrl?: string;
  /** fetch for the AppuBot Cloud backend alone (a staging backend's, a test's fake); default `fetch` */
  cloudFetch?: typeof fetch;
  /**
   * A fake AppuBot Cloud backend in this process (`services/cloudFake.ts`; dev only: `APPUBOT_CLOUD_FAKE=<state>`):
   * `state` to start in, `file` to watch for changes (default `<dataDir>/cloud-fake.json`). Never on a cloud computer.
   */
  cloudFake?: { state?: string; file?: string };
  /** override how the agents' plan limits are read (tests); default `services/limits/probes.ts` */
  limitsFetch?: Partial<LimitsFetch>;
  /** what `providers.deviceLogin.start` runs for an agent (tests); default the agent's own CLI login */
  deviceLoginCommand?: (providerId: string, methodId?: string) => Promise<{ command: string; args: string[]; env: Record<string, string>; pty?: boolean; token?: boolean } | null>;
  /** restart the app (used by `backup.restore` after unpacking a restore staging folder) */
  relaunch?: () => void;
  /** per-member OS user isolation on a shared team cloud computer (Linux/macOS) */
  memberUsers?: (scope: string) => MemberUser | undefined;
  /** override semantic memory embedder (tests) */
  memoryEmbedder?: Embedder;
}

export interface Services {
  settings: SettingsService;
  bots: BotsService;
  threads: ThreadsService;
  chat: ChatService;
  providers: ProvidersService;
  acpRegistry: AcpRegistryService;
  providerUpdates: ProviderUpdatesService;
  computer: ComputerService;
  /** which screen a bot's computer use goes to: its own (your AppuBot computer), else `computer` */
  screens: BotScreens;
  liveView: LiveViewService;
  teach: TeachService;
  skills: SkillsService;
  routines: RoutinesService;
  /** groups of bots talking with each other (`services/groups.ts`) */
  groups: GroupsService;
  /** a task handed to another bot with @Name in a bot's chat, its answer posted back there (`services/handoffs.ts`) */
  handoffs: HandoffService;
  /** goals bots work toward on their own (`services/goals.ts`) */
  goals: GoalsService;
  channels: ChannelsService;
  /** the bots' Slack, Discord, WhatsApp and iMessage accounts (`services/messengers.ts`); started and stopped with `channels` */
  messengers: MessengersService;
  composio: ComposioService;
  /** the connected apps of a login scope (a team member's own on a team's computer; `''` is `composio`) */
  composioFor(scope: LoginScope): ComposioService;
  /** whose logins a bot or a device runs on (§6.11) */
  logins: LoginsService;
  /** an AppuBot Cloud computer's included Claude credit and its AppuBot AI agent (`services/credit.ts`, §6.13); present everywhere, idle off the cloud */
  credit: CreditService;
  /** an AppuBot Cloud computer setting Claude Code up at its first start (`services/agentSetup.ts`); idle off the cloud */
  agentSetup: AgentSetupService;
  /** OpenCode, the agent that needs no account: installed, switched on and made the default where it should be (`services/freeAgent.ts`) */
  freeAgent: FreeAgentService;
  /** LABIB: which of OpenCode's free models chats start on: the owner's choice, read from the backend (`services/freeDefault.ts`) */
  freeDefault: FreeDefaultService;
  backup: BackupService;
  memory?: MemorySearchService;
  /** LABIB: whether this copy syncs, and the account's word on it (sync/switch.ts) */
  syncSwitch?: SyncSwitch;
  /** LABIB: the operations one synced Labib is made of (docs/SYNC-PLAN.md, Phase 1); none while sync is off */
  sync?: SyncOps;
  /** LABIB: this computer and its cloud computer becoming one Labib (sync/firstMerge.ts); a person's computer alone has it */
  firstMerge?: FirstMerge;
  /** LABIB: where the person's one Labib works, and the moves between (sync/home.ts); a person's computer alone has it */
  home?: Home;
  /** LABIB: this computer keeping its cloud computer's copy up to date (sync/cloudLink.ts), where it has one */
  cloudSync?: CloudSyncLink;
  /** LABIB: the newest synced secrets, sealed, kept by the backend for when the other copy is gone (sync/shelf.ts) */
  shelf?: SecretShelf;
  /** LABIB: whether this copy runs the routines and goals (sync/runner.ts); none while sync is off: it does */
  runner?: Runner;
  machineLoad: MachineLoad;
  machineAlerts: MachineAlertsService;
  dashboard: DashboardService;
  search: MessageSearchService;
  libraryFolders: LibraryFoldersService;
  libraryTools: LibraryTools;
  workflows: WorkflowsService;
  workflowTools: WorkflowTools;
  workflowChat: WorkflowChatService;
  api: OutsideApiService;
  files: FilesService;
  agentBridge: AgentBridgeService;
  devices: DevicesService;
  connect: ConnectService;
  push: PushService;
  tailscale: TailscaleService;
  system: SystemService;
  notifications: NotificationsService;
  power: PowerService;
  appUpdate: AppUpdateService;
  analytics: AnalyticsService;
  voice: VoiceService;
  usage: UsageService;
  /** the agents' plan limits: what's left of each subscription, per window and model (`providers.limits`) */
  limits: LimitsService;
  endpoints: ModelEndpointsService;
  vault: VaultService;
  passwordManagers: PasswordManagersService;
  /** MCP servers the person added (Settings › Apps › Custom connectors), offered to the bots through the bridge */
  connectors: ConnectorsService;
  storage: StorageService;
  characters: CharactersService;
  /** "Download my bots" on an AppuBot Cloud computer (a zip over the channel) */
  cloudExport: CloudExportService;
  /** one bot packed for another computer, and unpacked from one (`bots.export` / `bots.import`) */
  botBundle: BotBundleService;
  /** LABIB: one agent shared as a link or a file, and added from one (`bots.share.*`) */
  agentShare: AgentShareService;
  /** git's name and email and the GitHub sign-in, carried between the person's computers (`services/github.ts`) */
  github: GitHubService;
  /** this computer's folders lent to the bots on another of the person's computers (`services/macLink.ts`) */
  macLink: MacLinkService;
  // LABIB: computer use on the person's own computer for their agents in the cloud: this computer's end, and the cloud's
  pcControl: PcControlService;
  pcUse: PcUseService;
  /** the other end: another computer's lent folders, read for this one's bots (`services/macFiles.ts`) */
  macFiles: MacFilesService;
  /** the user's AppuBot Cloud account, on their own computer (sign-in, the meter, pairing, notices while hidden) */
  cloudAccount: CloudAccountService;
  /** an agent's CLI login run here for a phone (`providers.deviceLogin.*`) */
  deviceLogin: DeviceLoginService;
  // LABIB: the Office manager (`CoreDeps.office`); absent where the app gave none
  office?: OfficeHost;
  // LABIB: the host of a bot's cards (`CoreDeps.genui`); absent where the app gave none
  genui?: GenuiHost;
  // LABIB: learning from conversations (`CoreDeps.learning`); absent where the app gave none
  learning?: LearningHost;
  // LABIB: the developer Inspector (`CoreDeps.inspector`); absent where the app gave none
  inspector?: InspectorHost;
  // LABIB: MCP Apps (`CoreDeps.mcpApps`); absent where the app gave none
  mcpApps?: McpAppsHost;
  // LABIB: the chat channels (`CoreDeps.chatChannels`); absent where the app gave none
  chatChannels?: ChatChannelsHost;
  // LABIB: workspaces (`CoreDeps.workspaces`); absent where the app gave none
  workspaces?: WorkspacesHost;
  // LABIB: the account pool (`CoreDeps.accounts`); absent where the app gave none
  accounts?: AccountsHost;
  // LABIB: My tasks (`CoreDeps.tasks`); absent where the app gave none
  tasks?: TasksHost;
  // LABIB: Notes (`CoreDeps.notes`); absent where the app gave none
  notes?: NotesHost;
  // LABIB: Meetings (`CoreDeps.meetings`); absent where the app gave none
  meetings?: MeetingsHost;
  // LABIB: Share links (`CoreDeps.share`); absent where the app gave none (every desktop)
  share?: ShareHost;
  // LABIB: an agent's reference files (`CoreDeps.knowledge`); absent where the app gave none
  knowledge?: KnowledgeHost;
  // LABIB: photos by API (`CoreDeps.photos`); absent where the app gave none
  photos?: PhotosHost;
  // LABIB: the countdown with Undo a bot's outward actions wait through (labib/packages/outward); always there
  outward: OutwardGate;
  outwardRecord: OutwardRecord; // LABIB: the ones that ended
  brake: BrakeService; // LABIB: Stop all agents, and the day's limit on what they start by themselves
  // LABIB: Labib in Chrome (labib/packages/bridge): sign-in requests waiting for an answer, tabs shared from the browser; always there
  bridge: LabibBridge;
  // LABIB: the network hold (`CoreDeps.netHold`); absent where the app gave none
  netHold?: NetHoldHost;
  // LABIB: the folders each bot's agent may use (labib/packages/file-access); always there, idle on a cloud computer
  fileAccess: FileAccessService;
}

/**
 * LABIB: the network hold's side in the core (apps/headless `netHold.ts`, docs/design/network-hold.md): agents' requests
 * held at the network wait the same countdown; what the chat service tells it is that a command already did.
 */
export interface NetHoldHost {
  /** a terminal command that waited its countdown went: its session's first matching request makes no second card */
  commandWent(threadId: string, command: string): void;
  /** the hold is on now (a cloud computer may pass its network check after the core started); absent: always */
  on?(): boolean;
  stop(): Promise<void>;
}

export interface CoreCtx {
  deps: CoreDeps;
  paths: CorePaths;
  store: Store;
  bus: EventBus;
  auth: Auth;
  log: Logger;
  runtime: AgentRuntime;
  s: Services;
  /** filled once the gateway listens */
  gateway: { port: number; disconnectDevice(id: string): void; reconnectDevice(id: string, reason?: string): void; onlineDevices(): Set<string>; inFront(deviceId: string): boolean; atDesk(member: string | undefined): boolean };
  startedAt: number;
}

/** the files kept in `CorePaths.systemDir` (the core's; the cloud gateway adds its own `cloud*.json`) */
export const SYSTEM_FILES = ['devices.json', 'connect.json', 'sent-ids.json', 'cloud-state.json', 'cloud-credit.json', 'version-policy.json'] as const;
/** where the computer's own state goes: `paths.systemDir`, else the data folder */
export function systemDirOf(paths: CorePaths): string { return paths.systemDir ?? paths.dataDir; }
// LABIB: where the agents' own folders go (`CorePaths.agentDir`)
export function agentDirOf(paths: CorePaths): string { return paths.agentDir ?? paths.dataDir; }
