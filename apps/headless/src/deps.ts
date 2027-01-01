/**
 * `CoreDeps` for a Labib cloud computer: what apps/desktop/src/main/index.ts builds for a desktop, minus everything that
 * needs Electron or a person at the keyboard, plus what the cloud needs (`cloud`, `liveScreen`, `edge`).
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createAgentRuntime } from '@appubot/agent-runtime';
import type { CloudDeps, CoreDeps, GatewayEdge } from '../../desktop/src/main/core/context';
import desktopPackage from '../../desktop/package.json';
import type { Logger } from '../../desktop/src/main/core/util';
import type { HeadlessConfig } from './config';
import { resolveNetLeases, resolvePeople, userIds } from './agentUser';
import { People, guardLinks } from './people';
import { GidPool, leaseSessions, netTrust, readyFile, startNetHold } from './netHold';
import { SECRET_ENV, agentBin } from './env';
import type { LocaleState } from './locale';
import { xvncScreen } from './rfb';
import { genuiFromCore } from '@labib/genui/host';
import { createChatChannels } from '@labib/channels';
import { createAccountsHost } from '@labib/accounts';
import { createTasksHost } from '@labib/tasks/host';
import { createNotesHost } from '@labib/notes/host';
import { createOfficeHost } from '@labib/office-mcp';
import { hasTeam } from '../../desktop/src/main/core/memberAccess';
import { createMeetingsHost } from '@labib/meetings/host'; // LABIB: Meetings (text store only)
import { createKnowledgeHost } from '@labib/knowledge/host';
import { createPhotosHost, labibServer } from '@labib/photos/host';
import { createLearningHost } from '@labib/learning';
import { createShareHost, type ShareHostApi } from '@labib/share/host';
import { createWebMcpHost } from '@labib/webmcp';
import { createCdpBrowser, launchChromium } from '@labib/webmcp/cdp';
import { RpcError } from '../../desktop/src/main/core/util';
import { forwardedAddress } from '../../desktop/src/main/core/gateway';
import { cloudSecretBox } from '../../desktop/src/main/core/secretBox';

export interface BuildOptions {
  cloud: CloudDeps;
  edge: GatewayEdge;
  locale: LocaleState;
  log: Logger;
  /** the share links' host once the core made it: its public route goes on the gateway's edge (start.ts) */
  onShare?: (host: ShareHostApi) => void;
  /** replaces any dep (tests: a fake agent runtime, no screen) */
  override?: Partial<CoreDeps>;
}

/** the core's version: the desktop app's own, since the phones and the version policy compare it with theirs */
export const CORE_VERSION: string = desktopPackage.version;

/** Cua's entry, loaded when computer use starts (a name the bundle leaves to node_modules) */
function importCua(entry: '' | '/electron'): Promise<unknown> {
  const name = `@trycua/cua-driver${entry}`;
  return import(/* @vite-ignore */ name);
}

/** A link a bot or a login wants opened: shown in the desktop's browser, where the person can see it through the screen view. */
function openOnDisplay(cfg: HeadlessConfig, url: string): void {
  if (!/^https?:\/\//i.test(url)) return;
  const child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore', env: { ...process.env, DISPLAY: cfg.display } });
  child.on('error', () => undefined);
  child.unref();
}

export function buildDeps(cfg: HeadlessConfig, o: BuildOptions): CoreDeps {
  // the network hold (`netHold.ts`): each agent session's programs in a group of their own, and the egress's socket
  const pool = cfg.netHold ? new GidPool() : undefined;
  resolveNetLeases(pool ? (key) => pool.groupOf(key) : undefined);
  // a company's people, each a user of their own (`people.ts`); nobody on a personal computer
  const people = cfg.agentUser ? new People({
    file: join(cfg.systemDir, 'people.json'), membersDir: join(cfg.agentDir, 'members'), botsRoot: cfg.botsRoot, coreDirs: [cfg.dataDir, cfg.systemDir], shared: userIds(cfg.agentUser),
  }) : undefined;
  if (people) {
    resolvePeople({ byKey: (key) => people.byKey(key), homes: join(cfg.agentDir, 'members') });
    guardLinks(people);
  }
  const own = people ? (path: string) => people.own(path) : undefined;
  let leased: ReturnType<typeof leaseSessions> | undefined;
  // on once the start script's network check has passed, which may be after this core started (`startNetHold`)
  let hold: ReturnType<typeof startNetHold> | undefined;
  return {
    paths: { dataDir: cfg.dataDir, systemDir: cfg.systemDir, agentDir: cfg.agentDir, botsRoot: cfg.botsRoot, filesDir: cfg.filesDir, logsDir: cfg.logsDir, bridgePath: cfg.bridgePath, ...(cfg.voiceHostPath ? { voiceHostPath: cfg.voiceHostPath } : {}) },
    // the runtime's folder holds only the agents' own (their sign-in homes, scratch, the browser catcher)
    runtime: (hooks) => {
      const rt = createAgentRuntime({ hooks, dataDir: cfg.agentDir, extraPath: [agentBin(cfg.home)], hideEnv: [...SECRET_ENV], ...(own ? { own } : {}) });
      return pool ? (leased = leaseSessions(rt, pool, o.log, netTrust(cfg.netHold!.caDir), () => hold?.on() ?? false, () => hold?.waitReady() ?? Promise.resolve())) : rt;
    },
    homeDir: cfg.home,
    ...(own ? { agentOwn: own } : {}),
    ...(people ? { people } : {}),
    openExternal: (url) => openOnDisplay(cfg, url),
    openTerminal: () => { throw new Error('A cloud computer has no terminal window: Labib runs the install command itself.'); },
    nativeNotify: async () => ({ shown: false, error: 'headless' }),
    version: CORE_VERSION,
    hostName: cfg.hostName,
    systemLanguage: () => o.locale.get().locale,
    log: o.log,
    port: cfg.port,
    ...(cfg.host ? { host: cfg.host } : {}),
    // a cloud computer is the account's own: no sign-in to ask for before pairing a phone
    accountRequired: false,
    threadOpeners: true,
    quiet: cfg.quiet,
    // no keychain here: secrets (the Vault, connectors, chat channels) are sealed with a key derived from the control
    // token, which never lands on /data, so a backup of it alone opens none of them (core/secretBox.ts)
    secretBox: cloudSecretBox(o.cloud.controlToken),
    cloud: o.cloud,
    edge: o.edge,
    // a bot's cards in the chat (show_component), as on the desktop
    genui: (ctx) => genuiFromCore(ctx),
    // the screen for live view comes from Xvnc on this machine; input and computer use go through Cua on X11
    liveScreen: xvncScreen({ port: cfg.vncPort, ...(cfg.vncSocket ? { path: cfg.vncSocket } : {}), log: (m) => o.log.debug(m) }),
    importCua,
    // Slack, Discord, WhatsApp and Teams beside Telegram: the cloud computer has the public address WhatsApp and Teams need
    chatChannels: (ctx) => createChatChannels(ctx),
    // shared agent accounts (contract 4): on a team's computer each member's own, used only by that member's bots
    accounts: (ctx) => createAccountsHost(ctx, { fail: (code, message) => new RpcError(code, message) }),
    // Labib's own agent keeps its office tools when the person's Labib works here (it came from their computer): never on
    // a team's computer, where they would open every colleague's chats to one person
    office: (ctx) => createOfficeHost(ctx, { agreed: () => (hasTeam(ctx) ? undefined : ctx.s.sync?.officeManager()) }),
    // My tasks (@labib/tasks): on a team's computer each member sees their own and the team's shared ones, an admin too
    tasks: (ctx) => createTasksHost(ctx, { fail: (code, message) => new RpcError(code, message) }),
    // Notes (@labib/notes): on a team's computer each member sees their own and the shared ones, an admin too
    notes: (ctx) => createNotesHost(ctx, { fail: (code, message) => new RpcError(code, message) }),
    // Meetings (@labib/meetings): plain-text transcripts and minutes only (zero audio/WASM load on cloud computer)
    meetings: (ctx) => createMeetingsHost(ctx, { fail: (code, message) => new RpcError(code, message) }),
    // an agent's reference files (@labib/knowledge): read with the image's `labib-doc read` and `pdftotext`, which run as
    // the agents' user on a copy given to it
    knowledge: (ctx) => createKnowledgeHost(ctx, { fail: (code, message) => new RpcError(code, message), extractor: 'cloud', ...(own ? { own } : {}) }),
    // photos by API (@labib/photos), as on the desktop: the person's own key or the photos the owner's account includes, and generate_photo for the agents that need it
    photos: (ctx) => createPhotosHost(ctx, { fail: (code, message) => new RpcError(code, message), server: labibServer(ctx.s.voice.speech) }),
    // learning from conversations (@labib/learning), as on the desktop: lessons and skills wait for the person. Not once the
    // plan is over and only the last work finishes
    learning: (ctx) => createLearningHost(ctx, { runs: () => !ctx.s.system.finishing(), fail: (code, message) => new RpcError(code, message) }),
    // Share links (@labib/share): a page a bot showed, at this computer's public address once the person allows it
    share: (ctx) => {
      const host = createShareHost(ctx, { fail: (code, message) => new RpcError(code, message), clientIp: (req) => forwardedAddress(req.headers, req.socket.remoteAddress) });
      o.onShare?.(host);
      return host;
    },
    // the page tools (web_open, web_read…, item 75): no Labib window here, so a page opens in a Chromium without one,
    // started on the first page and gone with the last. It runs as the agents' user like every program the core starts
    // (agentUser.ts), keeps its profile (emptied at each start) among the agents' own, and is driven over a pipe only
    // the core holds, so no agent reaches it past the host's rules.
    web: (ctx) => createWebMcpHost(ctx, createCdpBrowser({
      launch: () => launchChromium({
        userDataDir: join(cfg.agentDir, 'labib-web'),
        ...(own ? { prepare: own } : {}),
        // the image's start script leaves this where the host can't give Chromium's sandbox its namespaces (no gVisor)
        noSandbox: existsSync('/run/labib/chromium-no-sandbox'),
        log: (level, msg) => o.log[level](msg),
      }),
      log: (level, msg) => o.log[level](msg),
    }), { windowless: true, fastFetch: globalThis.fetch }),
    ...(pool && cfg.netHold ? { netHold: (ctx) => (hold = startNetHold(ctx, { pool, runtime: leased, socketPath: cfg.netHold!.socketPath, ready: readyFile(cfg.netHold!.readyPath), starting: readyFile(join(dirname(cfg.netHold!.readyPath), 'net-starting')), ...(cfg.netHold!.group !== undefined ? { group: cfg.netHold!.group } : {}), log: o.log })) } : {}),
    ...o.override,
  };
}
