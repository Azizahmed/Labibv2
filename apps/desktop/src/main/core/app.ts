/** createCore(deps): wires store, event bus, auth, services, runtime and the gateway. Electron-free. */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { CoreCtx, CoreDeps, Services } from './context';
import { systemDirOf } from './context';
import { Store, type StoredApps } from './store';
import { EventBus } from './events';
import { Auth } from './auth';
import { Gateway } from './gateway';
import { consoleLogger, errMsg } from './util';
import { SettingsService } from './services/settings';
import { moveOffRemovedGift } from './services/giftLeftovers'; // LABIB: after the launch gift's removal
import { NotificationsService } from './services/notifications';
import { TailscaleService } from './services/tailscale';
import { ConnectService } from './services/connect';
import { PushService } from './services/push';
import { SystemService } from './services/system';
import { PowerService } from './services/power';
import { AppUpdateService } from './services/appUpdate';
import { AnalyticsService } from './services/analytics';
import { BotsService } from './services/bots';
import { ThreadsService } from './services/threads';
import { ChatService } from './services/chat';
import { ProvidersService } from './services/providers';
import { AcpRegistryService } from './services/acpRegistry';
import { ProviderUpdatesService } from './services/providerUpdates';
import { ComputerService } from './services/computer';
import { BotScreens } from './services/botScreens';
import { LiveViewService } from './services/liveView';
import { SkillsService } from './services/skills';
import { TeachService } from './services/teach';
import { RoutinesService } from './services/routines';
import { GroupsService } from './services/groups';
import { HandoffService } from './services/handoffs';
import { GoalsService } from './services/goals';
import { ChannelsService } from './services/channels';
import { MessengersService } from './services/messengers';
import { ComposioService } from './services/composio';
import { LoginsService } from './services/logins';
import { CreditService } from './services/credit';
import { AgentSetupService } from './services/agentSetup';
import { FreeAgentService } from './services/freeAgent';
import { FreeDefaultService } from './services/freeDefault'; // LABIB
import { JsonFile } from './store';
import { FilesService } from './services/files';
import { AgentBridgeService } from './services/agentBridge';
import { DevicesService } from './services/devices';
import { VoiceService } from './services/voice';
import { UsageService } from './services/usage';
import { LimitsService } from './services/limits';
import { ModelEndpointsService } from './services/modelEndpoints';
import { VaultService } from './services/vault';
import { PasswordManagersService } from './services/passwordManagers';
import { ConnectorsService } from './services/connectors';
import { StorageService } from './services/storage';
import { CharactersService } from './services/characters';
import { CloudExportService } from './services/cloudExport';
import { applyPendingRestore, BackupService } from './services/backup';
import { MemorySearchService } from './services/memorySearch';
import { MachineLoad } from './services/machineLoad';
import { MachineAlertsService } from './services/machineAlerts';
import { DashboardService } from './services/dashboard';
import { MessageSearchService } from './services/messageSearch';
import { LibraryFoldersService } from './services/libraryFolders';
import { LibraryTools } from './services/libraryTools';
import { WorkflowsService } from './services/workflows';
import { WorkflowTools } from './services/workflowTools';
import { WorkflowChatService } from './services/workflowChat';
import { OutsideApiService } from './services/outsideApi';
import { BotBundleService } from './services/botBundle';
import { AgentShareService } from './services/agentShare'; // LABIB: sharing an agent
import { GitHubService } from './services/github';
import { MacLinkService } from './services/macLink';
import { PcControlService } from './services/pcControl'; // LABIB
import { PcUseService } from './services/pcUse'; // LABIB
import { MacFilesService } from './services/macFiles';
import { CloudAccountService } from './services/cloudAccount';
import { DeviceLoginService } from './services/deviceLogin';
import { createHelperTransport } from './services/nativeHelper';
import { traceMark } from './startupTrace';
// LABIB: a bot's outward actions wait with Undo (labib/packages/outward); always on, so no app can leave it out
import { createOutwardGate } from '@labib/outward';
import { outwardRecord } from './services/outwardRecord'; // LABIB: what became of each, kept
import { BrakeService } from './services/brake'; // LABIB: Stop all agents, and the day's limit
import { createLabibBridge } from '@labib/bridge/host'; // LABIB: Labib in Chrome
import { FileAccessService } from './services/fileAccess'; // LABIB: the folders agents may use
import { newId } from '@appubot/protocol';
import { FirstMerge } from './sync/firstMerge'; // LABIB
import { syncStatus } from './sync/status'; // LABIB
import { SYNC_DIR, SyncOps } from './sync/syncOps'; // LABIB: one synced Labib (docs/SYNC-PLAN.md)
import { Keyring } from './sync/keyring';
import { SecretShelf } from './sync/shelf';
import { dataSpecs } from './sync/dataSources';
import { secretSpecs } from './sync/secretSources';
import { announceSynced } from './sync/announce';
import { CloudSyncLink } from './sync/cloudLink';
import { Runner } from './sync/runner';
import { SyncSwitch } from './sync/switch';
import { Home, coreWorld } from './sync/home'; // LABIB: docs/HOME-DESIGN.md

export interface Core {
  ctx: CoreCtx;
  gateway: Gateway;
  services: Services;
  /** owner token for the local renderer */
  ownerToken: string;
  start(): Promise<void>;
  stop(): Promise<void>;
}

export function createCore(deps: CoreDeps): Core {
  const log = deps.log ?? consoleLogger;
  const paths = deps.paths;
  for (const d of [paths.dataDir, paths.botsRoot, paths.filesDir, paths.logsDir]) mkdirSync(d, { recursive: true });
  applyPendingRestore(paths, log);
  const store = new Store(paths.dataDir, log, systemDirOf(paths));
  const bus = new EventBus({ validate: deps.validate, log });
  const auth = new Auth(store);
  const depsWithHelper: CoreDeps = { ...deps, helperTransport: deps.helperTransport ?? (() => createHelperTransport(paths.helperPath, log)) };

  const ctx = {
    deps: depsWithHelper, paths, store, bus, auth, log,
    runtime: undefined as unknown as CoreCtx['runtime'],
    s: {} as Services,
    gateway: { port: 0, disconnectDevice: () => undefined, reconnectDevice: () => undefined, onlineDevices: () => new Set<string>(), inFront: () => false, atDesk: () => false },
    startedAt: Date.now(),
  } as CoreCtx;

  // construction order matters: services subscribing to others in their constructors come later
  const s = ctx.s;
  s.settings = new SettingsService(ctx);
  s.notifications = new NotificationsService(ctx);
  s.tailscale = deps.tailscale ?? new TailscaleService();
  s.system = new SystemService(ctx);
  s.power = new PowerService(ctx);
  s.appUpdate = new AppUpdateService(ctx);
  s.analytics = new AnalyticsService(ctx);
  s.bots = new BotsService(ctx);
  s.threads = new ThreadsService(ctx);
  s.files = new FilesService(ctx);
  s.fileAccess = new FileAccessService(ctx); // LABIB: the folders each bot's agent may use (labib/packages/file-access)
  s.voice = new VoiceService(ctx);
  s.usage = new UsageService(ctx);
  s.limits = new LimitsService(ctx);
  s.storage = new StorageService(ctx);
  s.characters = new CharactersService(ctx);
  s.skills = new SkillsService(ctx);
  s.providers = new ProvidersService(ctx);
  s.endpoints = new ModelEndpointsService(ctx);
  s.vault = new VaultService(ctx);
  s.passwordManagers = new PasswordManagersService(ctx);
  s.connectors = new ConnectorsService(ctx);
  s.acpRegistry = new AcpRegistryService(ctx);
  s.providerUpdates = new ProviderUpdatesService(ctx);
  s.computer = new ComputerService(ctx);
  s.screens = new BotScreens(ctx);
  s.liveView = new LiveViewService(ctx);
  s.devices = new DevicesService(ctx);
  s.connect = new ConnectService(ctx);
  s.push = new PushService(ctx);
  s.logins = new LoginsService(ctx);
  s.credit = new CreditService(ctx);
  s.agentSetup = new AgentSetupService(ctx);
  s.freeAgent = new FreeAgentService(ctx);
  s.freeDefault = new FreeDefaultService(ctx); // LABIB
  s.composio = new ComposioService(ctx);
  // a team member's connected apps live in their own file (`LoginsService`); made on first use, flushed with the rest
  const composios = new Map<string, ComposioService>();
  s.composioFor = (scope) => {
    if (!scope) return s.composio;
    let c = composios.get(scope);
    if (!c) {
      const file = new JsonFile<StoredApps>(s.logins.fileOf(scope, 'apps.json'), () => ({}), 150, ctx.log, undefined, 0o600);
      c = new ComposioService(ctx, file);
      composios.set(scope, c);
    }
    return c;
  };
  s.chat = new ChatService(ctx);
  s.agentBridge = new AgentBridgeService(ctx);
  s.teach = new TeachService(ctx);
  s.routines = new RoutinesService(ctx);
  s.groups = new GroupsService(ctx);
  s.handoffs = new HandoffService(ctx);
  s.goals = new GoalsService(ctx);
  s.channels = new ChannelsService(ctx);
  s.messengers = new MessengersService(ctx);
  s.cloudExport = new CloudExportService(ctx);
  s.backup = new BackupService(ctx);
  s.memory = new MemorySearchService(ctx);
  // LABIB: every write to synced data becomes operations in this copy's log (docs/SYNC-PLAN.md, Phase 1), once the account
  // has one synced Labib (sync/switch.ts)
  const openSync = () => {
    try {
      s.sync = new SyncOps(paths.dataDir, log, {
        botsRoot: paths.botsRoot, filesDir: paths.filesDir,
        keyring: new Keyring(join(paths.dataDir, SYNC_DIR, 'keys.json'), deps.secretBox, log), // Phase 4: secrets sync sealed
      });
      s.sync.onApplied = (changes) => announceSynced(ctx, changes);
      s.sync.attach(store);
      s.sync.attachBus(bus);
      // LABIB: where the account's Labib works (docs/HOME-DESIGN.md), its last word read before anything starts here
      if (!deps.cloud) s.home = new Home({ dir: s.sync.dataDir, copy: s.sync.node, name: deps.hostName, world: coreWorld(ctx, s.sync), log });
      log.info(`sync: operations on (copy ${s.sync.node}, ${s.sync.oplog.size} in the log)`);
    } catch (e) { log.error('sync: could not start the operations log', String(e)); s.sync = undefined; }
  };
  s.syncSwitch = new SyncSwitch(ctx, () => beginSync());
  if (s.syncSwitch.on) openSync();
  s.machineLoad = new MachineLoad(paths.dataDir);
  s.machineAlerts = new MachineAlertsService(ctx);
  s.dashboard = new DashboardService(ctx);
  s.search = new MessageSearchService(ctx);
  s.libraryFolders = new LibraryFoldersService(ctx);
  s.libraryTools = new LibraryTools(ctx);
  s.workflows = new WorkflowsService(ctx);
  s.workflowTools = new WorkflowTools(ctx);
  s.workflowChat = new WorkflowChatService(ctx);
  s.api = new OutsideApiService(ctx);
  s.botBundle = new BotBundleService(ctx);
  s.agentShare = new AgentShareService(ctx); // LABIB: sharing an agent by link or file
  s.github = new GitHubService(ctx);
  s.macLink = new MacLinkService(ctx);
  s.pcControl = new PcControlService(ctx); // LABIB: this computer, used by the person's agents in the cloud
  s.pcUse = new PcUseService(ctx); // LABIB: and their end of it
  s.macFiles = new MacFilesService(ctx);
  s.cloudAccount = new CloudAccountService(ctx);
  s.deviceLogin = new DeviceLoginService(ctx);

  s.inspector = deps.inspector?.(ctx); // LABIB: the developer Inspector (labib/packages/inspector)
  // LABIB: sending, posting, paying or deleting in the person's accounts waits `settings.undoSeconds` with Undo
  // (labib/packages/outward), in the core itself so every app and every bot meets it
  s.outwardRecord = outwardRecord(ctx);
  s.outward = createOutwardGate({
    delayMs: () => deps.undoDelayMs ?? s.settings.get().undoSeconds * 1000,
    pending: (h) => { s.outwardRecord.pending(h); bus.emit('outward.pending', h); },
    settled: (e) => { s.outwardRecord.settled(e); bus.emit('outward.settled', e); },
    newId: () => newId('out'),
  });
  s.brake = new BrakeService(ctx); // LABIB
  s.bridge = createLabibBridge(ctx); // LABIB: Labib in Chrome (labib/packages/bridge)
  ctx.runtime = deps.runtime(s.chat.hooks);
  const gateway = new Gateway(ctx);
  ctx.gateway = { get port() { return gateway.port; }, disconnectDevice: (id) => gateway.disconnectDevice(id), reconnectDevice: (id, reason) => gateway.reconnectDevice(id, reason), onlineDevices: () => gateway.onlineDevices(), inFront: (id) => gateway.inFront(id), atDesk: (member) => gateway.atDesk(member) };

  let started = false;
  let offWake: (() => void) | null = null;
  let placesTimer: ReturnType<typeof setTimeout> | undefined; // LABIB: when what waits for a free place starts after a restart

  // LABIB: the person's secrets sync too, sealed (docs/SYNC-PLAN.md, Phase 4): once every service that keeps some stands,
  // and before another copy can connect
  const joinServices = () => {
    if (!s.sync || s.shelf) return;
    const sync = s.sync;
    try {
      // (Phase 5: until this computer is one of the copies, the merge done to its end, the shelf isn't its own to read or write)
      if (!deps.cloud) s.firstMerge = new FirstMerge(ctx, sync);
      const merged = () => deps.cloud || !!s.firstMerge?.whole;
      s.shelf = new SecretShelf({ ask: async (req) => (merged() ? s.cloudAccount.sealed(req) : null), sync, log });
      sync.onSecrets = () => s.shelf?.push();
      sync.onKeys = () => { void s.shelf?.keysMet(); };
      sync.attachServices(secretSpecs(ctx), dataSpecs(ctx));
      s.firstMerge?.resume();
    } catch (e) { log.error('sync: the secrets could not be made ready to sync', errMsg(e)); }
  };

  // LABIB: which copy of the person's one Labib runs the routines and goals (docs/SYNC-PLAN.md, Phase 3)
  const shareRuns = () => {
    if (!s.sync || s.runner) return;
    const sync = s.sync;
    if (!deps.cloud) {
      s.cloudSync = new CloudSyncLink(ctx, sync);
      sync.onUrgent = () => s.cloudSync?.soon();
    }
    s.runner = new Runner({
      kind: deps.cloud ? 'cloud' : 'computer', log,
      // Phase 5: before the two are one Labib, this computer's routines are its own and run here
      ask: async (req) => {
        const r = deps.cloud || s.firstMerge?.done ? await s.cloudAccount.runner({ ...req, copy: sync.node, name: deps.hostName.slice(0, 80) }) : null;
        // LABIB: the answer names the home: a computer keeps it, the cloud computer's chats say when it moved
        if (r?.home) { if (deps.cloud) s.chat.noteMove(r.home.where, r.home.since); else s.home?.heard(r.home); }
        return r;
      },
      yields: () => !!s.home?.elsewhere || !!s.cloudAccount?.cloudOnly(),
      pull: async () => !!(await s.cloudSync?.round('takeover')),
      work: () => {
        const next = [s.routines.nextRunAt(), s.workflows.nextWakeAt()].filter((x): x is number => x !== undefined);
        return { nextDueAt: next.length ? Math.min(...next) : null, working: s.goals.working || s.groups.goalOn || s.workflows.handed || (!deps.cloud && s.channels.toHandOver()) };
      },
    });
    s.runner.onGained((fromAt) => {
      if (s.home?.quiet) return; // LABIB: an answer from before a move
      s.routines.takeOver(fromAt); s.goals.takeOver(); s.groups.takeOver(); s.workflows.takeOver(fromAt); s.tasks?.takeOver?.();
    });
    // LABIB: a move cut short by a restart: still held, until the backend says where the home is
    if (s.home?.latched) void s.runner.hold(s.home.latched.covered);
    // Phase 5: what the app says of it
    const runner = s.runner;
    let said = '';
    const tell = () => {
      const st = syncStatus(ctx);
      const now = JSON.stringify({ ...st, lastAt: 0 });
      if (now !== said) { said = now; bus.emit('sync.updated', st); }
    };
    runner.onChange(tell);
    if (s.cloudSync) s.cloudSync.onRound = tell;
    if (s.firstMerge) s.firstMerge.onChange = () => { s.home?.look(); tell(); void runner.tick(); };
    // LABIB: what the runs under way here do once Labib works elsewhere, and what the app and the lease are told
    s.home?.onChange(() => { if (s.home?.quiet) s.workflows.handOver(); tell(); s.cloudAccount.homeChanged(); void runner.tick(); });
    s.cloudAccount?.onCloudOnlyChange(() => { void runner.tick(); });
  };

  /** LABIB: the same in a Labib that already runs, when the account is first heard to have one synced Labib (Phase 6). */
  const beginSync = () => {
    openSync();
    if (!s.sync || !started) return;
    const manager = s.office && s.bots.list().find((b) => s.office!.isManager(b.id));
    if (manager) s.sync.setOfficeManager(manager.id);
    joinServices();
    shareRuns();
    s.workflows.claim();
    s.channels.followRunner();
    if (deps.quiet) return;
    s.cloudSync?.start();
    void s.shelf?.pull(5_000);
    s.runner?.start();
    s.home?.start();
  };
  const core: Core = {
    ctx, gateway, services: s, ownerToken: auth.ownerToken,

    async start() {
      if (started) return;
      started = true;
      s.providers.applyCustom();
      s.providers.migrateRetired();
      s.logins.adopt();
      // LABIB: bots left on the removed launch gift's agent go back to what they used (services/giftLeftovers.ts)
      moveOffRemovedGift(ctx);
      // LABIB: Labib's own leader agent (the Office manager) is created first on local installs so a fresh install
      // starts with Labib alone (no separate Assistant bot). Where no office host exists (cloud or bare tests),
      // ensureDefault() seeds a single starter bot.
      s.office = deps.office?.(ctx);
      if (!s.office || deps.cloud) s.bots.ensureDefault(); // LABIB: a cloud computer's office host makes no agent of its own
      // LABIB: a company's computer: each bot's folder is its person's alone, before any turn runs, and from the moment
      // the backend says the computer is a company's (apps/headless/src/people.ts)
      if (deps.people) {
        s.logins.keepBotFolders();
        s.system.onCloudState((now, prev) => { if (now.logins && !prev?.logins) s.logins.keepBotFolders(); });
      }
      // LABIB: the host of a bot's cards (labib/packages/genui)
      s.genui = deps.genui?.(ctx);
      // LABIB: learning from conversations (labib/packages/learning) watches the chats once they stand
      s.learning = deps.learning?.(ctx);
      s.mcpApps = deps.mcpApps?.(ctx); // LABIB: MCP Apps' host (`CoreDeps.mcpApps`), before the gateway serves its frames
      // LABIB: the chat channels (Slack, Discord, WhatsApp, Teams) beside Telegram's; `s.channels` starts them
      s.chatChannels = deps.chatChannels?.(ctx);
      s.workspaces = deps.workspaces?.(ctx); // LABIB: workspaces (labib/packages/workspaces), once the default bots stand
      s.accounts = deps.accounts?.(ctx); // LABIB: the account pool (labib/packages/accounts), before any turn runs
      s.tasks = deps.tasks?.(ctx); // LABIB: My tasks (labib/packages/tasks), in this workspace's data folder
      s.notes = deps.notes?.(ctx); // LABIB: Notes (labib/packages/notes), in this workspace's data folder
      s.meetings = deps.meetings?.(ctx); // LABIB: Meetings (labib/packages/meetings), in this workspace's data folder
      s.share = deps.share?.(ctx); // LABIB: Share links (labib/packages/share), a cloud computer's alone
      s.files.keepOldPages(s.share?.sharedPageIds() ?? []); // LABIB: pages from before the mark (feedback 2026-12-28 #5)
      // LABIB: an agent's reference files (labib/packages/knowledge); the agents that have some are told of their tools in
      // their instructions, written before this host stood
      s.knowledge = deps.knowledge?.(ctx);
      for (const b of s.bots.list()) if (s.knowledge?.hasReferences(b.id)) s.bots.scaffold(b, false);
      s.photos = deps.photos?.(ctx); // LABIB: photos by API (labib/packages/photos); the agents it is for are told of its tool, as above
      for (const b of s.bots.list()) if (s.photos?.offered(b.providerId)) s.bots.scaffold(b, false);
      s.netHold = deps.netHold?.(ctx); // LABIB: the network hold (apps/headless netHold.ts), before any turn runs
      joinServices(); // LABIB: one synced Labib (docs/SYNC-PLAN.md)
      traceMark('core:stores');
      // threads that were mid-turn when the app quit
      for (const t of s.threads.list({ limit: 100_000 })) if (t.status !== 'idle') store.threads.put({ ...t, status: 'idle' });
      s.chat.restorePlaces(); // LABIB: what waited for a free place on the cloud computer, before anything new comes in
      // before anything that can fail: it also undoes lid mode a crashed run left on
      await s.power.start().catch((e) => log.error('power start failed', errMsg(e)));
      traceMark('core:power');

      const settings = s.settings.get();
      const port = await gateway.listen(deps.port ?? settings.gateway.port, { host: deps.host });
      if (deps.port === undefined && port !== settings.gateway.port) s.settings.update({ gateway: { ...settings.gateway, port } });
      log.info(`gateway listening on port ${port}`);
      s.api.start();
      traceMark('core:gateway');

      // computer use starts beside the window rather than before it (Cua's driver and permission check take ~0.2s,
      // ~70ms of it on this thread): once the window's page is loading (CoreDeps.computerStartAfter), else on the next
      // turn of the event loop. The gateway's hello waits for it, so the first snapshot still says what it can do
      void s.computer.init({ after: deps.computerStartAfter ?? new Promise<void>((r) => setImmediate(r)) }).catch((e) => log.error('computer init failed', errMsg(e))).then(() => traceMark('core:computer'));
      s.screens.start();
      if (deps.cloud) s.pcUse.start(); // LABIB
      try { s.voice.start(); } catch (e) { log.error('voice start failed', errMsg(e)); }
      s.system.startLoginItem();
      s.freeDefault.start({ net: !deps.quiet }); // LABIB: the owner's choice of free model, before any turn starts
      // LABIB: which copy of the person's one Labib runs the routines and goals (docs/SYNC-PLAN.md, Phase 3), before they start
      shareRuns();
      s.routines.start();
      s.workflows.start();
      s.workflowChat.start();
      traceMark('core:voice-routines');
      // AppuBot Connect runs only while a phone is paired (a no-op otherwise)
      void s.connect.start('launch');
      // after a sleep its relay socket may look open and be long dead: checked at once
      offWake = deps.onWake?.((why) => { s.connect.nudge(why); void s.channels.afterWake(why); }) ?? null;
      s.bridge.start({ signin: !deps.quiet }); // LABIB: Labib in Chrome: sign-in requests, and the browser's shared tabs
      if (!deps.cloud) s.cloudAccount.watchPhones(); // LABIB: a phone removed here is removed at the cloud computer too
      if (!deps.quiet) {
        // the user's own computer: their AppuBot Cloud account's notices while the window is hidden (nothing without one)
        if (!deps.cloud) s.cloudAccount.startPolling();
        // LABIB: the person's own computer keeps their cloud computer's copy up to date (docs/SYNC-PLAN.md, Phase 2)
        s.cloudSync?.start();
        s.runner?.start(); // LABIB: Phase 3
        s.home?.start(); // LABIB: moving it, where a move is due
        void s.tailscale.status(true).then(() => bus.emit('system.updated', s.system.info())).catch(() => undefined);
        s.system.watchNetwork();
        void s.providers.refreshQuiet();
        // an AppuBot Cloud computer: Claude Code installs itself where it is missing (the launch bonus runs on it)
        s.agentSetup.start();
        // every computer: OpenCode, the agent that needs no account, installed where missing and made the default where it should be
        s.freeAgent.start();
        s.providerUpdates.start();
        s.appUpdate.start();
        s.analytics.start();
        s.storage.start();
        s.backup.start();
        s.machineAlerts.start();
        s.dashboard.start();
        s.search.start();
        s.providers.warmChoices();
        s.limits.start();
        s.chat.restoreHolds();
        const signIns = () => {
          if (!started) return;
          void s.channels.start().catch((e) => log.error('channels start failed', errMsg(e)));
          // check (or make) the bots' Composio sessions before their first turns need them
          void s.composio.warm();
          // the person's own MCP servers, so their status is known and their tools are fresh
          s.connectors.start();
        };
        // LABIB: with what the other copy connected or renewed while this one was off (docs/SYNC-PLAN.md, Phase 4)
        if (s.shelf) void s.shelf.pull(5_000).then(signIns);
        else signIns();
        // the work a restart for an update stopped
        s.appUpdate.scheduleResume();
      }
      // LABIB: once the chat channels had a moment to connect: a reply to Telegram goes out there
      if (deps.quiet) s.chat.openPlaces();
      else placesTimer = setTimeout(() => s.chat.openPlaces(), 5000);
    },

    async stop() {
      const step = async (name: string, fn: () => unknown) => {
        try { await fn(); } catch (e) { log.warn(`shutdown: ${name} failed`, errMsg(e)); }
      };
      // first: index.ts gives stop() only 8s, and sleep must come back on
      await step('power', () => s.power.stop());
      clearTimeout(placesTimer); // LABIB: nothing that waits for a place starts as Labib closes
      s.chat.shutPlaces();
      offWake?.();
      offWake = null;
      s.syncSwitch?.stop();
      s.home?.stop(); // LABIB: no move begins as Labib quits
      // LABIB: what changed here since the last round goes to the cloud computer before Labib quits (at most 5s of the 8)
      s.cloudSync?.stop();
      // (and nothing more is taken in from the chat channels here: the cloud computer answers them next)
      // (the workflow runs under way are left for it to go on with, in that same round)
      await step('workflow runs', () => s.workflows.handOver());
      await step('cloudSync', () => Promise.all([
        s.cloudSync?.final(4_000),
        Promise.race([s.channels.handOver(), new Promise((r) => setTimeout(r, 3_000).unref?.())]),
      ]));
      s.sync?.settle();
      const shelved = s.shelf?.stop(2_000);
      // LABIB: and the routines and goals to the cloud computer (at most 2s; else it has them a minute from now)
      await step('runner', () => Promise.race([s.runner?.stop(), new Promise((r) => setTimeout(r, 2_000).unref?.())]));
      await step('shelf', () => shelved);
      await step('connect', () => s.connect.stop('shutdown'));
      s.push.stop();
      s.bridge.stop(); // LABIB: no sign-in request is asked for any more, and the browser's shared tabs are let go
      s.cloudAccount.shutdown();
      s.deviceLogin.stopAll();
      s.outward.stop(); // LABIB: an outward action still counting down never runs
      await step('netHold', async () => { await s.netHold?.stop(); }); // LABIB: the egress refuses what is held from now on
      s.learning?.stop(); // LABIB: learning's timers and any reflection running
      s.workspaces?.stop(); // LABIB: the workspaces' timers (labib/packages/workspaces)
      s.accounts?.stop(); // LABIB: the account pool's timers (compacting before the cache expires)
      s.share?.stop(); // LABIB: the share links' expiry sweep
      s.knowledge?.stop(); // LABIB: reference files: the reading queue stops, the database closes
      s.system.stopWatching();
      s.backup.stop();
      s.machineAlerts.stop();
      await step('dashboard', () => s.dashboard.stop());
      await step('search', () => s.search.shutdown());
      s.memory?.shutdown();
      s.providers.shutdown();
      s.providerUpdates.stop();
      s.agentSetup.stop();
      s.freeAgent.stop();
      s.freeDefault.stop(); // LABIB
      s.appUpdate.stop();
      s.storage.stop();
      s.characters.shutdown();
      await step('analytics', () => s.analytics.stop());
      s.providers.stopWarm();
      s.limits.stop();
      await step('teach', () => s.teach.shutdown());
      await step('routines', () => s.routines.stop());
      await step('workflows', () => s.workflows.stop());
      s.workflowChat.stop();
      s.groups.shutdown();
      s.handoffs.shutdown();
      s.goals.shutdown();
      await step('channels', () => s.channels.stop(false));
      await step('apps', () => s.composio.shutdown());
      await step('connectors', () => s.connectors.shutdown());
      await step('agent bridge', () => s.agentBridge.shutdown());
      await step('chat', () => s.chat.shutdown());
      await step('runtime', () => Promise.race([ctx.runtime.shutdown(), new Promise((r) => setTimeout(r, 4000))]));
      s.liveView.shutdown();
      await step('pc control', () => s.pcControl.shutdown()); // LABIB
      await step('bot screens', () => s.screens.shutdown());
      await step('computer', () => s.computer.shutdown());
      await step('voice', () => s.voice.shutdown());
      await step('gateway', () => gateway.close());
      bus.dispose();
      await step('store', () => store.flush());
      started = false;
    },
  };
  return core;
}
