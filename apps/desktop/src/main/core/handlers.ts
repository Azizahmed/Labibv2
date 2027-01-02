/** RPC method table + role gating + hello snapshot. */
import type { z } from 'zod';
import { ACP_REGISTRY, VOICE_PCM_RATE, providerBase, type Message, type MethodName, type MethodResult, type Methods, type Snapshot } from '@appubot/protocol';
import type { AgentContext, Role } from './auth';
import type { AccountsViewer, CoreCtx, WebHost } from './context'; // LABIB: `WebHost` (WebMCP), `AccountsViewer` (the account pool)
import { agentKind } from './services/analytics';
import { errMsg, RpcError } from './util';
import { mayUse } from './memberAccess'; // LABIB: whose agent a tab is shared with
import { controlKey, type Watcher } from './services/liveView';
import { encodeOggOpus } from './audio/opus';
import { withoutCloud } from './services/voiceCloud'; // LABIB: cloud voice by API (contract 3)
import type { LiveCaller, VoiceLiveEvent } from './services/voiceLive'; // LABIB: live calls (item 83)
import { BridgeAnswerError } from '@labib/bridge/host'; // LABIB: Labib in Chrome
import { notRunText } from '@labib/outward'; // LABIB: what a bot hears when its outward action didn't run
import { refuseOfficeRename } from './services/officeName'; // LABIB: Labib's own agent keeps its name (item 49)
import { installSkill } from './services/skillInstall'; // LABIB: Marketplace › Upload skill (wave 4)
import { localPeer, type SyncPeer } from './sync/peer'; // LABIB: one synced Labib (docs/SYNC-PLAN.md)
import { syncStatus } from './sync/status'; // LABIB
import type { Op } from './sync/ops';

export interface CallCtx {
  role: Role;
  deviceId: string;
  agent?: AgentContext;
  /** the host:port the device reached the gateway at (its WebSocket's Host header), for links it opens itself */
  host?: string;
  /** the connection the call came on: live view sends its pictures to it alone */
  conn?: Watcher;
  /** a paired phone's connection: notes whether its app is in front (`devices.presence`) */
  presence?: (foreground: boolean, desk?: boolean) => void;
  /** a team's cloud computer: the team member this device belongs to (§6.11); absent elsewhere */
  member?: string;
  /** a team's cloud computer: a device of the computer's own account (no member), checked as one more person */
  account?: boolean;
}

/**
 * The agent sign-ins a team member's device may make on the team's shared computer, and only for an agent profile of
 * their own (`<agent>@<slug>`): the agents' own logins are the team's, set by an admin.
 */
/** gateway connections that have called computer.control: a phone with the Take control pill (the rest predate it) */
const controlAware = new WeakSet<object>();

const MEMBER_PROFILE_METHODS = new Set<MethodName>([
  'providers.authenticate', 'providers.logout', 'providers.setKeys', 'providers.clearKeys', 'providers.renameProfile', 'providers.delete',
  'providers.deviceLogin.start', 'providers.deviceLogin.code', 'providers.deviceLogin.cancel', 'providers.deviceLogin.finish',
]);
/** the provider id a call names (`id`), when it is an agent profile's */
function profileIdOf(params: unknown): string | null {
  const id = params && typeof params === 'object' ? (params as Record<string, unknown>).id : undefined;
  return typeof id === 'string' && providerBase(id) !== id ? id : null;
}
/**
 * LABIB: on a team's computer every sign-in is one member's own (labib/packages/accounts, the owner's decision of
 * 2026-12-01): a member's call (an admin's too) reaches only their own profiles; another member's, or one nobody owns,
 * reads as not there. Checked by member id against the host's owners, after `checkRole`.
 */
export function checkOwnAccount(method: MethodName, params: unknown, cx: CallCtx, s: CoreCtx['s']): void {
  if (!cx.member || !s.accounts || !(MEMBER_PROFILE_METHODS.has(method) || method === 'providers.deviceLogin.status')) return;
  const id = profileIdOf(params);
  if (id && !s.accounts.mayUse(id, s.logins.scopeOfCall(cx))) throw new RpcError('not_found', `Agent not found: ${id}`);
}

/** LABIB: an answer's messages, each page's card saying whether it is in Pages now (`FilesService.markPages`) */
const withPages = <T extends { messages: Message[] }>(s: CoreCtx['s'], r: T): T => ({ ...r, messages: s.files.markPages(r.messages) });

/** LABIB: who a live call is for: the device that started it (and on a team's computer, its member) */
const liveCaller = (cx: CallCtx): LiveCaller => ({ via: cx.role === 'owner' ? 'desktop' : 'mobile', deviceId: cx.deviceId, ...(cx.member ? { member: cx.member } : {}) });

/**
 * LABIB: a company's computer has one screen for everyone, and whoever holds it acts there as the computer itself (its
 * programs, its browser's sign-ins): the admins', who pair as owners. An employee's window or phone neither sees it nor
 * touches it; their agents have no use for it.
 */
const SHARED_SCREEN_METHODS = new Set<MethodName>([
  'computer.screenshot', 'computer.act', 'computer.batch', 'computer.setLiveView', 'computer.watch', 'computer.liveAck', 'computer.liveKey',
  'computer.control', 'computer.liveInput', 'computer.requestPermissions', 'computer.openSettings', 'teach.input',
]);
/** an employee's own device on a company's computer (an admin's pairs as an owner) */
const employee = (cx: CallCtx): boolean => !!cx.member && cx.role !== 'owner' && cx.role !== 'agent';

type Params<M extends MethodName> = z.output<(typeof Methods)[M]['params']>;
export type Handlers = { [M in MethodName]: (p: Params<M>, cx: CallCtx) => MethodResult<M> | Promise<MethodResult<M>> };

const LIMITED_ALLOWED = new Set<MethodName>([
  'bots.list', 'bots.memory.get', 'bots.history', 'characters.list', 'threads.list', 'threads.get', 'threads.commands', 'threads.messages', 'threads.history', 'threads.create', 'search.messages',
  'threads.start', 'threads.warm', 'threads.goal', /* LABIB: talking to a bot by voice (wave 4) */ 'threads.voice', 'threads.callEnded',
  'chat.send', 'chat.cancel', 'chat.hold', 'chat.answer', 'chat.answerForm', 'chat.react', /* LABIB: the user's clicks on a bot's card */ 'chat.ui', 'permissions.list', 'permissions.respond', /* LABIB: Undo on a bot's outward action */ 'outward.list', 'outward.undo', 'providers.list', 'providers.choices', 'providers.limits',
  'computer.status', 'computer.pause', 'computer.resume', 'skills.list', 'skills.get', 'teach.status',
  // watching the screen (using it from afar stays with full access)
  'computer.watch', 'computer.liveAck', 'computer.liveKey',
  'routines.list', 'routines.runs', 'groups.list', 'groups.history', 'groups.send', 'groups.stop', 'groups.goal', 'groups.newChat', 'groups.useChat', 'channels.list', 'messengers.list', 'apps.status', 'apps.catalog', 'apps.connections', 'devices.list', 'files.list', 'files.pageView', 'files.library', 'files.libraryPlaces', 'files.picture',
  // its own notifications, and whether its app is in front
  'devices.setPush', 'devices.presence',
  'settings.get', 'system.info', 'system.ping',
  // talking to a bot: hear a recording, read a reply aloud (downloading the models stays with full access)
  'voice.status', 'voice.transcribe', 'voice.speak', 'voice.speak.stop', 'voice.warm', 'voice.convert',
  // LABIB: a live call with a bot (item 83): what it has done goes through the bot's own chat turn, as `chat.send`
  'voice.live.start', 'voice.live.audio', 'voice.live.stop',
  // LABIB: how many spoken minutes are left (buying an hour stays with the owner: `voice.allowance.buy`)
  'voice.allowance',
  // LABIB: My tasks: a limited member's own and the team's shared ones only (labib/packages/tasks decides which)
  'tasks.list', 'tasks.add', 'tasks.update', 'tasks.remove',
  // LABIB: Notes: a limited member's own and the shared ones only (labib/packages/notes decides which)
  'notes.list', 'notes.get', 'notes.add', 'notes.update', 'notes.remove',
  // LABIB: Meetings: a limited member's own and shared ones only (labib/packages/meetings decides which)
  'meetings.list', 'meetings.get', 'meetings.start', 'meetings.append', 'meetings.finish', 'meetings.update', 'meetings.remove',
  // Dashboard: read-only board view for limited devices
  'dashboard.get',
  // Workflows: read-only view for limited devices
  'workflows.list', 'workflows.runs', 'workflows.places', 'workflows.roles',
]);
const AGENT_ALLOWED = new Set<MethodName>([
  'agent.ask', 'agent.askForm', 'agent.say', 'agent.notify', 'agent.sendFile', 'agent.showPage', 'agent.dashboard.list', 'agent.dashboard.set', 'agent.dashboard.remove', /* LABIB */ 'agent.dashboard.createBoard', 'agent.library.folders', 'agent.library.organize', 'agent.workflows.list', 'agent.workflows.get', 'agent.workflows.create', 'agent.workflows.update', 'agent.workflows.edit', 'agent.workflows.run', 'agent.workflows.runs', 'agent.transcribe', 'agent.speak', 'agent.remember', 'agent.memory.read', 'agent.memory.recall', 'agent.memory.update', 'agent.memory.forget',
  'agent.saveSkill', 'agent.context', 'agent.apps.search', 'agent.apps.schemas', 'agent.apps.execute', /* LABIB */ 'agent.apps.look', 'agent.apps.request', 'agent.telegram.request',
  'agent.bots.list', 'agent.bots.get', 'agent.bots.update', 'agent.bots.history', 'agent.bots.create', 'agent.react',
  'agent.routines.list', 'agent.routines.create', 'agent.routines.update', 'agent.routines.delete', /* LABIB: run_routine */ 'agent.routines.run',
  'agent.bots.message', 'agent.bots.broadcast', 'agent.groups.list', 'agent.groups.post', 'agent.groups.create', 'agent.goal.start', 'agent.goal.finish',
  'agent.vault.list', 'agent.vault.fill', 'agent.vault.key', 'agent.vault.request',
  'agent.connectors.tools', 'agent.connectors.call',
  'agent.mac.list', 'agent.mac.find', 'agent.mac.fetch', 'agent.mac.put',
  // LABIB: any agent session may knock; the handler below answers the Office manager's alone
  'agent.office',
  // LABIB: a bot's own role line, or its team's when it leads it (set_role, wave 2 item 3); the core checks whose
  'agent.setRole',
  // LABIB: a bot's cards (labib/packages/genui); the host only finds cards in the calling bot's own chat
  'agent.ui',
  // LABIB: WebMCP: a bot's web pages and their tools (`CoreDeps.web`); the host checks the tab's chat and the user's Allow
  'agent.web',
  // LABIB: My tasks (task_capture, task_list, task_update): a bot adds for the person and changes only its own, by its
  // bot id in the core (labib/packages/tasks); never removes one
  'tasks.list', 'tasks.add', 'tasks.update',
  // LABIB: Notes (note_list, note_read, note_create, note_update): a bot reads its member's notes, makes its own, changes
  // one only in a turn the person started, by its bot id in the core (labib/packages/notes); never removes one
  'notes.list', 'notes.get', 'notes.add', 'notes.update',
  // LABIB: Meetings (meeting_list, meeting_read, meeting_search, meeting_import, meeting_save_summary): host restricts
  // agent `start` to finished composio imports and `update` to person-initiated summary/link edits; no append/remove
  'meetings.list', 'meetings.get', 'meetings.start', 'meetings.update',
  // LABIB: Share links (share_page, list_shared_pages, revoke_shared_page): a bot shares only a page of its own chats and
  // only once the person taps Share on the card; it lists and revokes its own links (labib/packages/share, by its bot id)
  'agent.share.create', 'agent.share.list', 'agent.share.revoke',
  // LABIB: an agent's reference files (file_search, file_outline, file_read_section): only its own, by the bot id of its
  // session in the core (labib/packages/knowledge); adding, pinning and removing stay with the person
  'agent.knowledge.search', 'agent.knowledge.outline', 'agent.knowledge.read',
  // LABIB: photos by API (generate_photo), into the calling session's own chat (labib/packages/photos); the key, the
  // service and the day's limit stay with the person
  'agent.photos.make',
  'computer.act', 'computer.batch', 'computer.screenshot', 'computer.status', 'files.sendToDevices', 'system.ping',
]);

/** whether `params[key]` holds a secret to save: a non-empty string, or an object with one ('' only clears) */
function carriesSecret(params: unknown, key: string): boolean {
  const v = params && typeof params === 'object' ? (params as Record<string, unknown>)[key] : undefined;
  if (typeof v === 'string') return v !== '';
  return !!v && typeof v === 'object' && Object.values(v).some((x) => typeof x === 'string' && x !== '');
}

// LABIB: a paired phone asking for the person's cloud computer: one of this computer's own devices, on the person's own
// computer. Answers the identity it paired as, which it keeps when it pairs again
function phoneHere(ctx: CoreCtx, cx: CallCtx): string {
  const d = ctx.deps.cloud || cx.member ? undefined : ctx.store.devices.get().devices.find((x) => x.id === cx.deviceId);
  if (!d || d.memberId) throw new RpcError('forbidden', 'Your device is not allowed to do that');
  return d.identity ?? d.id;
}

/** LABIB: the settings of a team's computer an employee's app still changes: none that decides how the company's agents work */
const MEMBER_SETTINGS = new Set(['onboarded', 'rosterFolders', 'usageRailOff', 'voice', 'chatView']);

/** Throws `forbidden` when the role may not call the method with these params. */
// LABIB: what spends money or archives a team (accepting a join request, which may buy a seat; a new team; deleting a team
// workspace) is the owner's on the computer only: a paired phone (`full`) hears `desktop_only`. Joining, invite codes and
// declining a request stay open to it.
const desktopOnly = (): RpcError => new RpcError('desktop_only', 'Do this from Labib on your computer.');

export function checkRole(method: MethodName, params: unknown, cx: CallCtx): void {
  const deny = () => { throw new RpcError('forbidden', `Your device is not allowed to call ${method}`); };
  const isAgentMethod = method.startsWith('agent.');
  // LABIB: the developer Inspector is the computer's own window's alone: no bot, no phone (not even a cloud computer's owner)
  if (method.startsWith('inspector.') && !(cx.role === 'owner' && cx.deviceId === 'desktop')) deny();
  // LABIB: and so is the Browser tab (the Labib browser's pages, laid over the window itself): no bot, no phone
  if (method.startsWith('web.') && !(cx.role === 'owner' && cx.deviceId === 'desktop')) deny();
  // LABIB: workspaces are the owner's, on the computer or a full phone: never a limited device's, a bot's or a team member's
  // (and so is copying a bot into another of them)
  if ((method.startsWith('workspaces.') || method === 'bots.copyToWorkspace') && (cx.role === 'agent' || cx.role === 'limited' || cx.member)) deny();
  // LABIB: the company's shared screen is its admins'
  if (employee(cx) && SHARED_SCREEN_METHODS.has(method)) throw new RpcError('forbidden', 'Only the company’s admins can open its shared computer’s screen.');
  // LABIB: an hour of spoken replies is bought on the owner's own account: the owner, on the computer or a full phone
  if (method === 'voice.allowance.buy' && ((cx.role !== 'owner' && cx.role !== 'full') || cx.member)) deny();
  // LABIB: the account pool (contract 4): on a team's computer each member's accounts are their own (the owner's
  // decision, 2026-12-01), so a member reads and changes theirs (the host keeps every call to the caller's own); Claude
  // Code's settings and the admins' one-time note stay with the owner (a team's admin pairs as one) and the owner's own
  // phone; no limited device, no bot
  if (method.startsWith('accounts.') || method.startsWith('agents.tuning.')) {
    if (cx.role !== 'owner' && cx.role !== 'full') deny();
    if (cx.role === 'full' && cx.member && (method === 'agents.tuning.set' || method === 'accounts.dismissNotice')) deny();
    return;
  }
  // LABIB: one synced Labib (docs/SYNC-PLAN.md): the person's own computer swapping with their cloud computer; never a
  // team member, a limited device or a bot
  if (method.startsWith('sync.')) {
    if ((cx.role !== 'owner' && cx.role !== 'full') || cx.member) deny();
    // the key of every secret (Phase 4): the person's own computer alone, which is paired as the owner; no phone
    if ((method === 'sync.keys' || method === 'sync.phonesRemoved') && cx.role !== 'owner') deny();
    return;
  }
  // LABIB: Labib in Chrome (labib/packages/bridge): a sign-in to the account is answered by the person's own window or
  // phone; tabs are shared by a paired browser. Never a team member's or a limited device's, never a bot's
  if (method.startsWith('signin.') || method.startsWith('tabs.')) {
    if ((cx.role !== 'owner' && cx.role !== 'full') || (method.startsWith('signin.') && cx.member)) deny();
    if (method.startsWith('tabs.') && cx.deviceId === 'desktop') deny();
    return;
  }
  switch (cx.role) {
    case 'owner':
      if (isAgentMethod) deny();
      return;
    case 'agent':
      if (!AGENT_ALLOWED.has(method)) deny();
      return;
    case 'limited':
      if (!LIMITED_ALLOWED.has(method)) deny();
      return;
    case 'full': {
      // the Mac's AppuBot Cloud account is the Mac's own. LABIB: but for a phone connecting itself to the person's cloud
      // computer (never a team member, never a team's computer; the handlers check the rest)
      if (method.startsWith('cloudAccount.') && !(!cx.member && (method === 'cloudAccount.status'
        || (method === 'cloudAccount.pairPhone' && (params as { team?: unknown } | undefined)?.team === undefined)))) deny();
      // a team member on the team's shared computer signs in only agent profiles of their own; the shared logins are
      // the admins' (their keys too: a member's own profile's keys are theirs to set)
      if (cx.member && MEMBER_PROFILE_METHODS.has(method)) {
        if (!profileIdOf(params)) deny();
        if (method === 'providers.setKeys' || method === 'providers.clearKeys') return;
      }
      // an agent's keys stay with the computer itself: a secret would cross the network (encrypted on every route now,
      // the same Wi-Fi's too, but kept to the computer all the same), and so do the computer's other files
      // (`files.sendToDevices` takes any path under home);
      // `providers.upsert` only switches an existing agent on or off (its handler). A full phone may remove any paired
      // device, e.g. a lost one (on a team's computer only its own member's: the handler checks).
      if (isAgentMethod || method === 'providers.setKeys' || method === 'providers.clearKeys' || method === 'files.sendToDevices') deny();
      // so do the Vault's secrets and a model server's key: typed in and shown only on the computer (clearing one, or
      // anything else about an item or a server, works from a phone too)
      if (method === 'vault.reveal' || method === 'vault.managers.connect' || (method === 'vault.save' && carriesSecret(params, 'secrets'))) deny();
      // custom connectors start commands on the computer and keep its secrets: its own window only
      if (method.startsWith('connectors.')) deny();
      // keys that reach bots from outside the app are managed on the computer alone
      if (method.startsWith('api.')) deny();
      // a workflow's builder chat builds with the computer's own bots: admins only on a team computer
      if (method.startsWith('workflows.chat.') && cx.member) deny();
      // LABIB: and so do their apps (MCP Apps: drawn, and acting, in the computer's own window only)
      if (method.startsWith('mcpApps.')) deny();
      // what one of the person's computers hands another (a GitHub sign-in, a token to read its folders) passes
      // through the computer's own window only, like the Vault's secrets
      if (method.startsWith('github.') || method.startsWith('macLink.') || method === 'macFiles.link' || method === 'macFiles.unlink' || /* LABIB */ method === 'pcUse.link' || method === 'pcUse.unlink') deny();
      if (method === 'vault.saveMany' && ((params as { items?: unknown[] } | undefined)?.items ?? []).some((i) => carriesSecret(i, 'secrets'))) deny();
      // whose logins a bot runs on is an admin's call (§6.11)
      if (cx.member && method === 'bots.update' && params && typeof params === 'object' && 'memberId' in ((params as { patch?: object }).patch ?? {})) deny();
      if ((method === 'endpoints.save' || method === 'endpoints.probe') && carriesSecret(params, 'apiKey')) deny();
      // the person's shared skills are files of the computer's home: read and packed for the computer's own window only
      if (method === 'skills.getShared' || (method === 'bots.export' && Array.isArray((params as { sharedSkills?: unknown[] } | undefined)?.sharedSkills) && (params as { sharedSkills: unknown[] }).sharedSkills.length)) deny();
      // a phone can't switch off or replace the tunnel it may be talking through
      if (method === 'connect.set' || method === 'connect.reset') deny();
      // LABIB: a chat channel's credentials are typed in on the computer only, like an agent's keys
      if (method === 'chatChannels.configure' && carriesSecret(params, 'credentials')) deny();
      // LABIB: cloud voice providers and Vault keys are computer-wide: a non-admin team member may only list voices
      if (cx.member && method.startsWith('voice.cloud.') && method !== 'voice.cloud.voices') deny();
      // LABIB: and a cloud voice provider's key is typed on the computer only (the owner's phone may still pick, test and rename one)
      if (method === 'voice.cloud.save' && carriesSecret(params, 'key')) deny();
      // LABIB: and so for photos by API: the key, the service and the limit are the computer's owner's, a key typed on it only
      if (cx.member && method.startsWith('photos.') && method !== 'photos.get') deny();
      if (method === 'photos.save' && carriesSecret(params, 'key')) deny();
      if (method === 'settings.update' && params && typeof params === 'object' && 'gateway' in params) deny();
      if (method.startsWith('backup.') && cx.member) deny();
      if (method === 'dashboard.allow' || method === 'dashboard.allowNetwork') deny();
      if ((method === 'backup.restore' || method === 'backup.configure') && params && typeof params === 'object' && ('path' in params || 'folder' in params)) deny();
      // LABIB: stopping every agent, or their day's limit, is the computer's owner's: not one team member's for all
      if (cx.member && (method === 'agents.stopAll' || (method === 'settings.update' && params && typeof params === 'object' && ('agentsPaused' in params || 'dailyOwnRuns' in params)))) deny();
      // LABIB: and so is everything else every agent of the company runs by (the instructions all of them get, the
      // engine and permissions new ones start with…): an employee's own are on their own agents
      if (cx.member && method === 'settings.update' && params && typeof params === 'object' && Object.keys(params).some((k) => !MEMBER_SETTINGS.has(k))) deny();
      // LABIB: which folders bots may open is set on the computer itself, never widened from a phone
      if (method === 'settings.update' && params && typeof params === 'object' && 'fileAccess' in params) deny();
      // LABIB: a new team, or a join request accepted, spends money: the computer's own window only (deleting a team: its handler)
      if (method === 'workspaces.team' || (method === 'workspaces.answer' && (params as { approve?: unknown } | undefined)?.approve === true)) throw desktopOnly();
      return;
    }
  }
}

/**
 * What an agent may still do during a hidden turn (AppuBot asking what to remember, or about a reaction): its memory,
 * and reacting back to the user's message; nothing else the user would see.
 */
const HIDDEN_ALLOWED = new Set<MethodName>(['agent.remember', 'agent.memory.read', 'agent.memory.recall', 'agent.memory.update', 'agent.memory.forget', 'agent.context', 'agent.react', 'system.ping']);

/** Throws `forbidden` for an agent's call that would act or show in the chat while its thread runs a hidden turn. */
export function checkHiddenTurn(method: MethodName, cx: CallCtx, isHidden: (threadId: string) => boolean): void {
  if (cx.role !== 'agent' || !cx.agent || HIDDEN_ALLOWED.has(method) || !isHidden(cx.agent.threadId)) return;
  throw new RpcError('forbidden', 'Not now: no tools in this turn. Reply with text only.');
}

/** What a stopped version (the version policy) still answers: what updating takes, and what the window reads to show it. */
const STOPPED_ALLOWED = new Set<MethodName>([
  'system.info', 'system.ping', 'system.checkForUpdate', 'system.installUpdate', 'system.notificationAccess', 'settings.get',
]);

/** Throws `update_required` for anything else while this version is stopped. */
export function checkWorking(method: MethodName, stopped: { message: string } | undefined): void {
  if (stopped && !STOPPED_ALLOWED.has(method)) throw new RpcError('update_required', stopped.message);
}

/** a kept recording's file extension, from what the client said it is */
function extForMime(mime: string | undefined): string {
  const m = (mime ?? '').toLowerCase();
  if (m.includes('webm')) return 'webm';
  if (m.includes('mp4') || m.includes('m4a') || m.includes('aac')) return 'm4a';
  if (m.includes('mpeg') || m.includes('mp3')) return 'mp3';
  if (m.includes('wav')) return 'wav';
  if (m.includes('ogg') || m.includes('opus')) return 'ogg';
  return 'audio';
}

// LABIB: the Inspector, where the app has one
function inspectorOf(s: CoreCtx['s']): NonNullable<CoreCtx['s']['inspector']> {
  if (!s.inspector) throw new RpcError('unavailable', 'This app has no Inspector.');
  return s.inspector;
}

function agentCtx(cx: CallCtx): AgentContext {
  if (!cx.agent) throw new RpcError('forbidden', 'Only agent sessions may call agent.* methods');
  return cx.agent;
}

// LABIB: the account pool is Labib's (`CoreDeps.accounts`); a core without it says so. Who asks: whose logins they work
// with (a team member's are their own), whether they may see the emails of the accounts they see (their own), whether it
// is this computer's own window (a sign-in then opens here), and whether they are an admin (who sees who signed in)
function accountsOf(s: CoreCtx['s']): NonNullable<CoreCtx['s']['accounts']> {
  if (!s.accounts) throw new RpcError('unavailable', 'Shared accounts aren’t available on this computer.');
  return s.accounts;
}
function accountsViewer(s: CoreCtx['s'], cx: CallCtx): AccountsViewer {
  return {
    scope: s.logins.scopeOfCall(cx), emails: cx.role === 'owner' || cx.role === 'full', here: cx.role === 'owner' && cx.deviceId === 'desktop',
    admin: cx.role === 'owner', ...(cx.member ? { member: cx.member } : {}),
  };
}

// LABIB: My tasks are Labib's (`CoreDeps.tasks`); a core without them says so. Who calls is the connection's role, its
// team member and its agent session's bot, as the gateway knows them
function tasksOf(s: CoreCtx['s']): NonNullable<CoreCtx['s']['tasks']> {
  if (!s.tasks) throw new RpcError('unavailable', 'My tasks aren’t on this computer.');
  return s.tasks;
}
// LABIB: Notes are Labib's (`CoreDeps.notes`); a core without them says so. The caller is My tasks' (`taskCaller`)
function notesOf(s: CoreCtx['s']): NonNullable<CoreCtx['s']['notes']> {
  if (!s.notes) throw new RpcError('unavailable', 'Notes aren’t on this computer.');
  return s.notes;
}
// LABIB: Meetings are Labib's (`CoreDeps.meetings`); a core without them says so. Caller is My tasks' (`taskCaller`)
function meetingsOf(s: CoreCtx['s']): NonNullable<CoreCtx['s']['meetings']> {
  if (!s.meetings) throw new RpcError('unavailable', 'Meetings aren’t on this computer.');
  return s.meetings;
}
// LABIB: Share links are a cloud computer's (`CoreDeps.share`, labib/packages/share); a desktop says so
function shareOf(s: CoreCtx['s']): NonNullable<CoreCtx['s']['share']> {
  if (!s.share) throw new RpcError('unavailable', 'Share links come with a Labib cloud computer.');
  return s.share;
}
// LABIB: an agent's reference files are Labib's (`CoreDeps.knowledge`); a core without them says so
function knowledgeOf(s: CoreCtx['s']): NonNullable<CoreCtx['s']['knowledge']> {
  if (!s.knowledge) throw new RpcError('unavailable', 'Reference files aren’t on this computer.');
  return s.knowledge;
}
/**
 * LABIB: the agent a window's `knowledge.*` call names, when the caller may work with it: on a team's computer a member
 * only with their own agents (or the team's, which belong to no member). Then, after a change, the agent's instructions
 * are written again when it gained its first reference file or lost its last (they name its tools only then).
 */
async function withKnowledgeBot<T>(s: CoreCtx['s'], botId: string, cx: CallCtx, change: () => T | Promise<T>): Promise<T> {
  const bot = s.bots.get(botId);
  if (!bot || (cx.member && bot.memberId && bot.memberId !== cx.member)) throw new RpcError('not_found', `Agent not found: ${botId}`);
  const k = knowledgeOf(s);
  const had = k.hasReferences(botId);
  const out = await change();
  if (k.hasReferences(botId) !== had) s.bots.scaffold(s.bots.get(botId) ?? bot, false);
  return out;
}
// LABIB: photos by API are Labib's (`CoreDeps.photos`); a core without them says so
function photosOf(s: CoreCtx['s']): NonNullable<CoreCtx['s']['photos']> {
  if (!s.photos) throw new RpcError('unavailable', 'Photos by API aren’t on this computer.');
  return s.photos;
}
/** LABIB: the calling agent's own bot id, from its session (an agent's `knowledge` calls never name one) */
function agentBotId(cx: CallCtx): string {
  if (!cx.agent?.botId) throw new RpcError('forbidden', 'Only an agent session may search its files.');
  return cx.agent.botId;
}
const taskCaller = (cx: CallCtx) => ({ role: cx.role, ...(cx.member ? { member: cx.member } : {}), ...(cx.account ? { account: true } : {}), ...(cx.agent ? { agent: cx.agent } : {}) });

// LABIB: learning from conversations is Labib's (`CoreDeps.learning`); a core without it says so
function learningOf(s: CoreCtx['s']): NonNullable<CoreCtx['s']['learning']> {
  if (!s.learning) throw new RpcError('unavailable', 'Learning from conversations isn’t on this computer.');
  return s.learning;
}

// LABIB: workspaces are Labib's (`CoreDeps.workspaces`); a core without them says so
function workspacesOf(s: CoreCtx['s']): NonNullable<CoreCtx['s']['workspaces']> {
  if (!s.workspaces) throw new RpcError('unavailable', 'Workspaces aren’t on this computer.');
  return s.workspaces;
}

export function buildHandlers(ctx: CoreCtx): Handlers {
  // LABIB: one synced Labib (docs/SYNC-PLAN.md)
  const syncPeer = (): SyncPeer => {
    if (!ctx.s.sync) throw new RpcError('unavailable', 'Sync is off on this computer.');
    return localPeer(ctx.s.sync);
  };
  const s = ctx.s;
  // the cloud computer has no Office manager's host, but knows which synced agent it is on the person's computers
  const syncedOffice = { isManager: (id: string) => s.sync?.officeManager() === id };
  // LABIB: the chat channels' host (`CoreDeps.chatChannels`), or `unavailable` where the app gave none
  const chatChannels = () => { if (!s.chatChannels) throw new RpcError('unavailable', 'Chat channels are not available on this computer.'); return s.chatChannels; };
  /** whose logins a device's call works with (a team member's own on a team's computer set so, §6.11; else the computer's) */
  const scopeOf = (cx: CallCtx): string => s.logins.scopeOfCall(cx);
  /** the connected apps of the caller's scope */
  const appsOf = (cx: CallCtx) => s.composioFor(scopeOf(cx));
  /** the connected apps of the calling bot's person */
  const botApps = (cx: CallCtx) => s.composioFor(s.logins.scopeOfBotId(agentCtx(cx).botId));
  // LABIB: MCP Apps' host, where the app gave one; without it `unavailable`, as every Labib host
  const mcpApps = () => { if (!s.mcpApps) throw new RpcError('unavailable', 'Apps from connectors aren’t shown on this computer.'); return s.mcpApps; };
  // LABIB: WebMCP's host, once made (`agent.web`); null: this app gives none
  let web: WebHost | null | undefined;
  // LABIB: the Browser tab's `web.*` ask the same host (made here if no bot has opened a page yet), or `unavailable`
  const webOf = (): WebHost => {
    web ??= ctx.deps.web?.(ctx) ?? null;
    if (!web) throw new RpcError('unavailable', 'The Labib browser is only on a computer with a screen.');
    return web;
  };
  // LABIB: pictures of an app a bot made (`CoreDeps.appLook`); null: this app gives none
  let appLook: ReturnType<NonNullable<typeof ctx.deps.appLook>> | null | undefined;
  const noTab = (id: string) => new RpcError('not_found', `There is no page ${id} in the Labib browser.`);
  return {
    'bots.list': () => s.bots.list(),
    'bots.create': (p, cx) => {
      const { greet, ...fields } = p;
      // on a team's cloud computer the bot belongs to the person whose device made it (its logins, §6.11)
      const bot = s.bots.create(fields, { ...(cx.member ? { memberId: cx.member } : {}) });
      s.analytics.capture('bot_created', { agent: agentKind(bot.providerId), computer_use: bot.computerUse });
      // the new bot says hello and asks what you'd like (only the bot editors ask for this)
      if (greet) s.chat.greet(bot.id);
      return bot;
    },
    // LABIB: Labib's own agent (the Office manager) keeps its name (item 49)
    'bots.update': (p) => { refuseOfficeRename(s.office ?? syncedOffice, s.bots.require(p.id), p.patch); return s.bots.update(p.id, p.patch); },
    // LABIB: the Office manager is built in: it is never deleted
    'bots.delete': (p) => {
      if (s.office?.isManager(p.id) || s.sync?.officeManager() === p.id) throw new RpcError('forbidden', 'The Office manager is built in and cannot be deleted.');
      return s.bots.delete(p.id, p.deleteWorkspace);
    },
    'bots.duplicate': (p, cx) => s.bots.duplicate(p.id, cx.member),
    // LABIB: one synced Labib, the cloud computer's side (sync/peer.ts); `unavailable` where sync is off
    'sync.hello': () => syncPeer().hello(),
    'sync.status': () => syncStatus(ctx),
    'sync.seen': () => { s.firstMerge?.seen(); return syncStatus(ctx); },
    'sync.bringBack': async () => {
      if (!s.firstMerge) throw new RpcError('unavailable', 'Sync is off on this computer.');
      try { return await s.firstMerge.bringBack(); } catch (e) { throw e instanceof RpcError ? e : new RpcError('internal', errMsg(e)); }
    },
    'sync.keys': async (p) => ({ keys: await syncPeer().keys(p.keys) }),
    'sync.receive': (p) => syncPeer().receive(p.ops as Op[]),
    'sync.missing': (p) => syncPeer().missing(p.vector, p.limit),
    'sync.wanted': () => syncPeer().wanted(),
    'sync.digest': () => {
      const peer = syncPeer();
      for (const b of ctx.store.bots.get()) s.sync!.scanAgent(b); // as this copy's folders stand now, not as last read
      return peer.digest();
    },
    'sync.phonesRemoved': () => s.devices.removedPhones(),
    'sync.home': (p) => { s.home?.again(p.here); return syncStatus(ctx); },
    'sync.blob': (p) => syncPeer().blob(p.sha, p.at, p.len),
    'sync.putBlob': (p) => syncPeer().putBlob(p.sha, p.at, p.total, p.data),
    'bots.export': (p, cx) => s.botBundle.export(p.id, cx.member, { include: p.include, sharedSkills: p.sharedSkills }),
    'bots.exportable': (_p, cx) => s.botBundle.exportable(cx.member),
    // LABIB: sharing an agent (services/agentShare.ts): the person's own click is the approval; a team member shares only
    // their own agents (checked in the service by member id). A link is a cloud computer's share link (`CoreDeps.share`,
    // `unavailable` on a desktop, asked before anything is packed); the link keeps the package as packed now.
    'bots.share.contents': (p, cx) => s.agentShare.contents(p.id, cx.member),
    'bots.share.file': (p, cx) => s.agentShare.file(p.id, cx.member),
    'bots.share.link': async (p, cx) => {
      const host = shareOf(s);
      const { bytes, contents, bot } = await s.agentShare.pack(p.id, cx.member);
      const { leftOut: _left, blocked: _blocked, ...preview } = contents;
      return { share: host.createAgent({ botId: bot.id, ...(p.days ? { days: p.days } : {}), pkg: bytes, preview, slug: bot.slug }, taskCaller(cx)), contents };
    },
    'bots.share.open': (p) => s.agentShare.open(p),
    'bots.share.add': (p, cx) => s.agentShare.add(p, cx.member),
    'bots.copyToWorkspace': (p) => workspacesOf(s).copyBot(p), // LABIB: Copy to… another workspace (labib/packages/workspaces)
    'bots.import': (p, cx) => s.botBundle.import({ fileId: p.fileId, name: p.name, routines: p.routines, nameIfTaken: p.nameIfTaken /* LABIB: Copy to… */, ...(cx.member ? { member: cx.member } : {}) }),
    'bots.memory.get': (p) => s.bots.getMemory(p.id),
    'bots.memory.set': (p) => s.bots.setMemory(p.id, p.memory),
    'user.about.get': (_p, cx) => s.bots.getAbout(cx.member), // LABIB: each person's own on a team's computer
    'user.about.set': (p, cx) => s.bots.setAbout(p.about, cx.member), // LABIB
    'bots.history': (p) => withPages(s, s.threads.history(p.id, p)),

    'characters.list': () => s.characters.list(),
    // drawn with the user's own agent, for whoever asks from their own devices (not bots: AGENT_ALLOWED leaves it out)
    'characters.generate': (p, cx) => s.characters.generate(p, cx.deviceId),
    'characters.cancel': (p, cx) => s.characters.cancel(cx.deviceId, p.requestId),
    'characters.save': (p) => s.characters.save(p),
    'characters.rename': (p) => s.characters.rename(p.id, p.name),
    'characters.delete': (p) => s.characters.delete(p.id),

    'threads.list': (p) => s.threads.list({ botId: p.botId, limit: p.limit }),
    // older phones call this whenever they open a bot: they get its current thread, never a new one
    'threads.create': (p) => s.threads.chatFor(s.bots.require(p.botId).id),
    // LABIB: the agent's voice conversation, made on first use (wave 4)
    'threads.voice': (p) => s.threads.voiceFor(s.bots.require(p.botId).id),
    // LABIB: a call there ended: what was said in it is remembered (wave 4)
    'threads.callEnded': (p) => { s.chat.callEnded(p.id); return { ok: true as const }; },
    'threads.start': (p, cx) => s.chat.startThread(p.botId, cx.role === 'owner' ? 'desktop' : 'mobile', p.fresh === true, p.quiet === true), // LABIB: `fresh`, `quiet` (wave 5)
    'threads.get': (p) => withPages(s, s.threads.getWithMessages(p.id)),
    'threads.commands': (p) => {
      const t = s.threads.get(p.id);
      if (!t) throw new RpcError('not_found', 'No such thread');
      return { commands: t.commands ?? [] };
    },
    'threads.messages': (p) => s.files.markPages(s.threads.messages(p.id, { before: p.before, limit: p.limit })),
    'threads.history': (p) => withPages(s, s.threads.threadHistory(p.id, p)),
    'threads.rename': (p) => s.threads.rename(p.id, p.title),
    // LABIB: `ifEmpty` (wave 5 fix): a thread with any message stays
    'threads.delete': (p) => (p.ifEmpty && !s.threads.isEmpty(p.id) ? { ok: true as const, kept: true } : s.threads.delete(p.id)),
    'threads.deleteMessage': (p) => s.threads.deleteMessage(p.threadId, p.messageId),
    // a thread's picker changes run one at a time, in the order sent (quick High → Low → Medium lands on Medium)
    'threads.setMode': (p) => s.chat.inOrder(p.id, () => s.chat.setMode(p.id, p.modeId)),
    'threads.setModel': (p) => s.chat.inOrder(p.id, () => s.chat.setModel(p.id, p.modelId)),
    // the bot keeps the pick, so its next chats and restarted sessions start with it
    'threads.setEffort': (p) => s.chat.inOrder(p.id, async () => {
      const thread = await s.chat.setEffort(p.id, p.effortId);
      if (s.bots.require(thread.botId).effort !== p.effortId) s.bots.update(thread.botId, { effort: p.effortId });
      return thread;
    }),
    'threads.setFast': (p) => s.chat.inOrder(p.id, async () => {
      const thread = await s.chat.setFast(p.id, p.fast);
      if (s.bots.require(thread.botId).fast !== p.fast) s.bots.update(thread.botId, { fast: p.fast });
      return thread;
    }),
    'threads.goal': (p) => s.goals.act(p.id, p.action),
    'threads.warm': (p) => { s.chat.warm(p.botId, p.threadId, { session: p.session }); return { ok: true as const }; },

    'chat.send': (p, cx) => s.chat.send(p, cx.role === 'owner' ? 'desktop' : 'mobile', { device: cx.deviceId }),
    // taking one message back stops nothing
    'chat.cancel': (p) => s.chat.cancel(p.threadId, { keepQueued: p.keepQueued, messageId: p.messageId }),
    'chat.hold': (p, c) => s.chat.answerHold(p, c.role),
    'chat.answer': (p, cx) => s.chat.answer(p, cx.deviceId, { role: cx.role, deviceId: cx.deviceId, ...(cx.member ? { member: cx.member } : {}) }), // LABIB: who answered (a share card checks it)
    'chat.answerForm': (p, cx) => s.chat.answerForm(p, cx.role, cx.deviceId),
    'chat.react': (p) => { s.chat.react(p.threadId, p.messageId, 'user', p.emoji); return { ok: true as const }; },
    // LABIB: the user's click or edit on a bot's card (labib/packages/genui); a button press sends their message as chat.send does
    'chat.ui': async (p, cx) => {
      if (!s.genui) throw new RpcError('unavailable', 'Cards are not available on this computer');
      try { return await s.genui.event(p, cx.role === 'owner' ? 'desktop' : 'mobile', cx.deviceId); } catch (e) {
        if (e instanceof RpcError) throw e;
        throw new RpcError('invalid_params', e instanceof Error ? e.message : String(e));
      }
    },

    'permissions.list': () => s.chat.listPermissions(),
    'permissions.respond': (p, cx) => s.chat.respondPermission(p.id, p.optionId, cx.deviceId),
    // LABIB: Stop all agents, and what the brake holds now (labib/packages/outward `Brake`)
    'agents.stopAll': () => s.brake.stopAll(),
    'agents.brake': () => s.brake.state(),
    // LABIB: outward actions counting down, the person's Undo, and the ones that ended (labib/packages/outward); no bot reaches these
    'outward.list': () => ({ items: s.outward.list(), ...(s.netHold && (s.netHold.on?.() ?? true) ? { netHold: true } : {}) }),
    'outward.history': () => ({ items: s.outwardRecord.list() }),
    'outward.undo': (p, cx) => ({ undone: s.outward.undo(p.id, cx.deviceId) }),

    'providers.list': (_p, cx) => s.providers.list(scopeOf(cx)),
    'providers.choices': (p) => s.providers.choices(p.id),
    'providers.limits': (p, cx) => s.limits.request(scopeOf(cx), p.ids, p.refresh, cx.role === 'limited'),
    'providers.refresh': async (p, cx) => {
      const targets = p.ids ?? s.providers.list().map((x) => x.id);
      for (const id of targets) s.providers.forgetChoices(id);
      const scope = scopeOf(cx);
      if (scope) { await s.providers.refresh(p.ids); return s.providers.refreshSignIn(p.ids, scope); }
      return p.signIn ? s.providers.refreshSignIn(p.ids) : s.providers.refresh(p.ids);
    },
    'providers.upsert': async (p, cx) => {
      if (cx.role === 'owner') return s.providers.upsert(p);
      // a phone only switches an existing agent on or off: a custom command would run anything on the computer
      const cur = (await s.providers.list()).find((x) => x.id === p.id);
      if (!cur) throw new RpcError('forbidden', 'Add agents in Labib on the computer');
      return s.providers.upsert({ id: cur.id, name: cur.name, description: cur.description, command: cur.command, args: cur.args, env: cur.env, icon: cur.icon, enabled: p.enabled ?? cur.enabled, installHint: cur.installHint });
    },
    'providers.delete': (p) => s.providers.delete(p.id),
    'providers.install': (p) => s.providers.install(p.id),
    'providers.registry': (p) => s.acpRegistry.list(p.refresh),
    'providers.addFromRegistry': (p) => {
      if (!(ctx.deps.acpRegistry ?? ACP_REGISTRY)) throw new RpcError('invalid_params', 'Adding agents from the ACP registry is off for now.');
      return s.acpRegistry.add(p.id);
    },
    'providers.authenticate': (p, cx) => s.providers.authenticate(p.id, p.methodId, scopeOf(cx)),
    'providers.setKeys': (p, cx) => s.providers.setKeys(p.id, p.methodId, p.values, scopeOf(cx)),
    'providers.clearKeys': (p, cx) => s.providers.clearKeys(p.id, scopeOf(cx)),
    'providers.logout': (p, cx) => s.providers.logout(p.id, scopeOf(cx)),
    'providers.deviceLogin.start': (p, cx) => s.deviceLogin.start(p.id, p.methodId, scopeOf(cx), p.here),
    'providers.deviceLogin.status': (p) => s.deviceLogin.status(p.id),
    'providers.deviceLogin.code': (p) => s.deviceLogin.code(p.id, p.code),
    'providers.deviceLogin.cancel': (p) => s.deviceLogin.cancel(p.id),
    'providers.deviceLogin.finish': (p) => s.deviceLogin.finish(p.id, p.url),
    // LABIB: the account pool (contract 4, `CoreDeps.accounts`); `checkRole` above decides who may call which
    'accounts.list': (p, cx) => accountsOf(s).list(p.providerId, accountsViewer(s, cx)),
    'accounts.add': (p, cx) => accountsOf(s).add(p, accountsViewer(s, cx)),
    'accounts.remove': (p, cx) => accountsOf(s).remove(p.id, accountsViewer(s, cx)),
    'accounts.rename': (p, cx) => accountsOf(s).rename(p.id, p.label, accountsViewer(s, cx)),
    'accounts.pool': (p, cx) => accountsOf(s).setPool(p.providerId, p.on, accountsViewer(s, cx)),
    'accounts.dismissNotice': (p) => accountsOf(s).dismissNotice(p.notice),
    'agents.tuning.get': (p) => accountsOf(s).tuning(p.providerId),
    'agents.tuning.set': (p) => accountsOf(s).setTuning(p.providerId, p.tuning),
    // LABIB: My tasks (labib/packages/tasks); `checkRole` lets the roles in, the host decides which tasks by who calls
    'tasks.list': (p, cx) => tasksOf(s).list(p, taskCaller(cx)),
    'tasks.add': (p, cx) => tasksOf(s).add(p, taskCaller(cx)),
    'tasks.update': (p, cx) => tasksOf(s).update(p, taskCaller(cx)),
    'tasks.remove': (p, cx) => tasksOf(s).remove(p, taskCaller(cx)),
    // LABIB: My tasks' calendar sync: not a bot's nor a limited device's (`checkRole`); the host lets only the person in
    'tasks.sync.get': (_p, cx) => tasksOf(s).syncGet(taskCaller(cx)),
    'tasks.sync.set': (p, cx) => tasksOf(s).syncSet(p, taskCaller(cx)),
    // LABIB: Notes (labib/packages/notes); `checkRole` lets the roles in, the host decides which notes by who calls
    'notes.list': (p, cx) => notesOf(s).list(p, taskCaller(cx)),
    'notes.get': (p, cx) => notesOf(s).get(p, taskCaller(cx)),
    'notes.add': (p, cx) => notesOf(s).add(p, taskCaller(cx)),
    'notes.update': (p, cx) => notesOf(s).update(p, taskCaller(cx)),
    'notes.remove': (p, cx) => notesOf(s).remove(p, taskCaller(cx)),
    // LABIB: Meetings (labib/packages/meetings); `checkRole` lets the roles in, the host decides permissions by caller
    'meetings.list': (p, cx) => meetingsOf(s).list(p, taskCaller(cx)),
    'meetings.get': (p, cx) => meetingsOf(s).get(p, taskCaller(cx)),
    'meetings.start': (p, cx) => meetingsOf(s).start(p, taskCaller(cx)),
    'meetings.append': (p, cx) => meetingsOf(s).append(p, taskCaller(cx)),
    'meetings.finish': (p, cx) => meetingsOf(s).finish(p, taskCaller(cx)),
    'meetings.update': (p, cx) => meetingsOf(s).update(p, taskCaller(cx)),
    'meetings.remove': (p, cx) => meetingsOf(s).remove(p, taskCaller(cx)),
    // LABIB: Share links (labib/packages/share): the host decides by who calls (a bot: its own links only; the person: all,
    // a team member: their own bots'); a limited device never reaches them (`LIMITED_ALLOWED` leaves them out)
    // LABIB: an agent's reference files (labib/packages/knowledge)
    'knowledge.list': (p, cx) => withKnowledgeBot(s, p.botId, cx, () => knowledgeOf(s).list(p)),
    'knowledge.add': (p, cx) => withKnowledgeBot(s, p.botId, cx, () => knowledgeOf(s).add(p)),
    'knowledge.pin': (p, cx) => withKnowledgeBot(s, p.botId, cx, () => knowledgeOf(s).pin(p)),
    'knowledge.remove': (p, cx) => withKnowledgeBot(s, p.botId, cx, () => knowledgeOf(s).remove(p)),
    'knowledge.reindex': (p, cx) => withKnowledgeBot(s, p.botId, cx, () => knowledgeOf(s).reindex(p)),
    'agent.knowledge.search': (p, cx) => knowledgeOf(s).search(agentBotId(cx), p),
    'agent.knowledge.outline': (p, cx) => knowledgeOf(s).outline(agentBotId(cx), p),
    'agent.knowledge.read': (p, cx) => knowledgeOf(s).read(agentBotId(cx), p),
    // LABIB: photos by API (labib/packages/photos); a key is typed on the computer only (`checkRole`)
    'photos.get': (p) => photosOf(s).get(p.refresh),
    'photos.save': (p) => photosOf(s).save(p),
    'photos.delete': (p) => photosOf(s).remove(p),
    'photos.use': (p) => photosOf(s).use(p),
    'photos.test': (p) => photosOf(s).test(p),
    'photos.models': (p) => photosOf(s).models(p),
    'agent.photos.make': (p, cx) => {
      if (!cx.agent?.botId || !cx.agent.threadId) throw new RpcError('forbidden', 'Only an agent session may make a photo.');
      return photosOf(s).make({ botId: cx.agent.botId, threadId: cx.agent.threadId }, p);
    },
    'agent.share.create': (p, cx) => shareOf(s).create(p, taskCaller(cx)),
    'agent.share.list': (_p, cx) => shareOf(s).list(taskCaller(cx)),
    'agent.share.revoke': (p, cx) => shareOf(s).revoke(p, taskCaller(cx)),
    'shares.list': (_p, cx) => shareOf(s).list(taskCaller(cx)),
    'shares.revoke': (p, cx) => shareOf(s).revoke(p, taskCaller(cx)),
    // LABIB: the person shares a page from the rail's Pages (2026-12-19 #4); the host checks who calls and whose page it is
    'shares.createPage': (p, cx) => shareOf(s).createPage(p, taskCaller(cx)),
    'shares.createDashboard': (p, cx) => shareOf(s).createDashboard(p, taskCaller(cx)),
    'shares.setPassword': (p, cx) => shareOf(s).setPassword(p, taskCaller(cx)),
    'providers.profiles': () => s.providers.profiles(),
    // LABIB: a team member's new profile is their own (labib/packages/accounts): no one else's bot runs on it
    'providers.addProfile': async (p, cx) => { const made = await s.providers.addProfile(p, scopeOf(cx)); if (cx.member) s.accounts?.claim(made.id, cx.member); return made; },
    'vault.list': (_p, cx) => s.vault.list(scopeOf(cx)),
    'vault.save': (p, cx) => s.vault.save(p, scopeOf(cx)),
    'vault.saveMany': (p, cx) => s.vault.saveMany(p.items, scopeOf(cx)),
    'vault.delete': (p, cx) => s.vault.delete(p.id, scopeOf(cx)),
    'vault.reveal': (p, cx) => s.vault.reveal(p.id, p.field, scopeOf(cx)),
    'connectors.list': () => s.connectors.list(),
    'connectors.save': (p) => s.connectors.save(p),
    'connectors.remove': (p) => s.connectors.remove(p.id),
    'connectors.check': (p) => s.connectors.check(p.id),
    'connectors.setTool': (p) => s.connectors.setTool(p.id, p.tool, p.on),
    'connectors.setBots': (p) => s.connectors.setBots(p.id, p.bots),
    'connectors.signIn': (p) => s.connectors.signIn(p.id),
    'connectors.signOut': (p) => s.connectors.signOut(p.id),

    // git and GitHub carried between the person's computers (the computer's own window: `checkRole`)
    'github.local': (_p, cx) => s.github.local(scopeOf(cx)),
    'github.localToken': (_p, cx) => s.github.localToken(scopeOf(cx)),
    'github.status': (_p, cx) => s.github.status(scopeOf(cx)),
    'github.setup': (p, cx) => s.github.setup(p, scopeOf(cx)),
    // this computer's folders lent to the bots on another of the person's computers, and the other end
    'macLink.status': () => s.macLink.status(),
    'macLink.setFolders': (p) => s.macLink.setFolders(p.folders),
    'macLink.create': (p) => s.macLink.create(p.name, p.for /* LABIB */),
    'macLink.revoke': (p) => s.macLink.revoke(p.id),
    'macLink.setWritable': (p) => s.macLink.setWritable(p.folder, p.on),
    'macFiles.status': () => s.macFiles.status(),
    'macFiles.link': (p, cx) => {
      // one person's files for a whole team's bots is nobody's intent: a person's own AppuBot computer only
      if (cx.member || s.system.cloudLogins()) throw new RpcError('forbidden', 'A team’s computer can’t be linked to one person’s files.');
      return s.macFiles.link(p);
    },
    'macFiles.unlink': () => s.macFiles.unlink(),
    'macFiles.check': () => s.macFiles.check(),
    // LABIB: the person's own computer, used by their agents here (`pcUse.ts`): never a team's
    'pcUse.status': () => s.pcUse.status(),
    'pcUse.link': (p, cx) => {
      if (cx.member || s.system.cloudLogins()) throw new RpcError('forbidden', 'A team’s computer can’t use one person’s computer.');
      return s.pcUse.link(p);
    },
    'pcUse.unlink': () => s.pcUse.unlink(),
    'pcUse.check': () => s.pcUse.check(),
    'endpoints.list': () => s.endpoints.list(),
    'endpoints.probe': (p) => s.endpoints.probe(p),
    'endpoints.save': (p) => s.endpoints.save(p),
    'endpoints.delete': (p) => s.endpoints.delete(p.id),
    'providers.renameProfile': (p) => s.providers.renameProfile(p.id, p.name),
    'providers.checkUpdates': (p) => s.providerUpdates.check(p.ids, true),
    'providers.update': (p) => s.providerUpdates.update(p.id),

    // the app's own ask re-checks the grants (macOS applies a new one without a restart); a bot gets what is known
    'computer.status': (_p, cx) => (cx.agent ? s.computer.status() : s.computer.refreshPermissions()),
    'computer.screenshot': async (p, cx) => {
      // LABIB: an agent in the cloud never sees the cloud computer's screen, only the person's own computer
      if (cx.agent && ctx.deps.cloud) {
        const r = await s.pcUse.act({ type: 'screenshot', ...(p.maxWidth ? { detail: String(p.maxWidth) } : {}) }, cx.agent.threadId);
        if (!r.frame) throw new RpcError('screenshot_failed', r.text ?? 'There is no picture of the screen.');
        return r.frame;
      }
      return s.computer.screenshot(p.maxWidth, p.quality);
    },
    // a bot's steps go to its own screen where it has one (your AppuBot computer: `botScreens.ts`)
    // LABIB: in the cloud an agent's steps go to the person's own computer, and nowhere else (`pcUse.ts`)
    'computer.act': async (p, cx) => { if (cx.agent && ctx.deps.cloud) return s.pcUse.act(p.action, cx.agent.threadId); const t = cx.agent?.threadId ?? p.threadId; return (await s.screens.forThread(t)).act(p.action, t); },
    'computer.batch': async (p, cx) => { if (cx.agent && ctx.deps.cloud) return s.pcUse.batch(p.steps, p.look, cx.agent.threadId); const t = cx.agent?.threadId ?? p.threadId; return (await s.screens.forThread(t)).batch(p.steps, p.look, t); },
    'computer.pause': () => s.computer.pause(),
    'computer.resume': () => s.computer.resume(),
    'computer.setLiveView': (p) => s.computer.setLiveView(p.enabled),
    'computer.watch': async (p, cx) => {
      if (!cx.conn) throw new RpcError('unavailable', 'Live view needs a connection of its own');
      // leaving the view hands control back to the bots
      if (!p.on) s.computer.releaseControl(controlKey(cx.conn.id));
      return s.liveView.watch(cx.conn, p.on, p.video);
    },
    'computer.liveAck': (p, cx) => { if (cx.conn) s.liveView.ack(cx.conn.id, p.seq); return { ok: true as const }; },
    'computer.liveKey': (_p, cx) => { if (cx.conn) s.liveView.needKey(cx.conn.id); return { ok: true as const }; },
    'computer.control': (p, cx) => {
      if (!cx.conn) throw new RpcError('unavailable', 'Taking control needs a connection of its own');
      controlAware.add(cx.conn);
      const key = controlKey(cx.conn.id);
      if (!p.on) {
        s.computer.releaseControl(key);
        return { ok: true as const, control: s.computer.control.current(), mine: false };
      }
      const device = cx.deviceId ? s.devices.get(cx.deviceId) : undefined;
      const control = s.computer.takeControl({ key, name: device?.name || ctx.deps.hostName || 'Someone', via: 'live' });
      return { ok: true as const, control, mine: true };
    },
    'computer.liveInput': (p, cx) => {
      // a connection that never used Take control is a phone from before it (store builds up to 2026.11.01): its input
      // takes control while nobody holds it, as it did before control existed
      const legacy = cx.conn && !controlAware.has(cx.conn) ? { name: (cx.deviceId ? s.devices.get(cx.deviceId)?.name : undefined) || 'A phone' } : undefined;
      return s.liveView.input(p, cx.conn?.id, legacy);
    },
    'computer.requestPermissions': () => s.computer.requestPermissions(),
    'computer.openSettings': (p) => s.computer.openSettings(p.pane),

    'skills.list': (p) => s.skills.list(p.botId),
    'skills.get': (p) => s.skills.get(p.botId, p.name),
    'skills.save': (p) => s.skills.save(p.botId, p.name, p.description, p.body),
    'skills.delete': (p) => s.skills.delete(p.botId, p.name),
    // LABIB: an uploaded skill (or one agent's copied whole) into agents' folders: the person's (owner, full phone);
    // a limited device and a bot never (LIMITED_ALLOWED and AGENT_ALLOWED leave it out)
    'skills.install': (p) => installSkill(ctx, p),
    'skills.getShared': (p) => s.botBundle.sharedSkill(p.name),
    // LABIB: an employee describes the steps instead: recording them is done on the shared screen
    'teach.start': (p, cx) => s.teach.start(p.botId, p.name, p.goal, { describe: employee(cx) }),
    'teach.stop': (p) => s.teach.stop(p.id, p.cancel),
    'teach.status': () => s.teach.status(),
    'teach.support': (_p, cx) => (employee(cx) ? { recording: false } : s.teach.support()), // LABIB
    'teach.input': (p) => s.teach.viewerInput(p),

    'routines.list': () => s.routines.list(),
    'routines.runs': (p) => s.routines.runsSoon(p.from, p.to), // LABIB: a slice at a time
    'routines.create': (p) => {
      const routine = s.routines.create(p);
      s.analytics.capture('routine_created', { deliver_to: routine.deliverTo });
      return routine;
    },
    'routines.update': (p) => s.routines.update(p.id, p.patch),
    'routines.delete': (p) => s.routines.delete(p.id),
    'routines.runNow': (p) => s.routines.run(p.id),

    'groups.list': () => s.groups.list(),
    'groups.create': (p) => s.groups.create(p),
    'groups.update': (p) => s.groups.update(p.id, p.patch),
    'groups.delete': (p) => s.groups.delete(p.id),
    'groups.deleteMessage': (p) => s.groups.deleteMessage(p),
    'groups.history': (p) => s.groups.history(p.id, { chatId: p.chatId, before: p.before, limit: p.limit }),
    'groups.newChat': (p) => s.groups.newChat(p.id),
    'groups.useChat': (p) => s.groups.useChat(p.id, p.chatId),
    'groups.restore': (p) => s.groups.restore(p),
    'groups.send': (p, cx) => s.groups.send(p, cx.role === 'owner' ? 'desktop' : 'mobile'),
    'groups.stop': (p) => s.groups.stop(p.id),
    'groups.goal': (p) => s.groups.goalAct(p.id, p.chatId, p.action),

    'channels.list': () => s.channels.list(),
    'channels.configure': (p) => s.channels.configure(p),
    'channels.add': (p) => {
      const channel = s.channels.add(p);
      s.analytics.capture('telegram_added');
      return channel;
    },
    'channels.remove': (p) => s.channels.remove(p.id),
    'messengers.list': () => s.messengers.list(),
    'messengers.add': (p) => s.messengers.add(p),
    'messengers.configure': (p) => s.messengers.configure(p),
    'messengers.remove': (p) => s.messengers.remove(p.id),
    'messengers.answer': (p) => s.messengers.answer(p),
    'messengers.signIn': (p) => s.messengers.signIn(p),
    'messengers.finishSignIn': (p) => s.messengers.finishSignIn(p),
    // LABIB: Labib's other chat channels (Slack, Discord, WhatsApp, Teams), answered by their host
    'chatChannels.list': () => chatChannels().list(),
    'chatChannels.configure': (p) => chatChannels().configure(p),
    'chatChannels.remove': (p) => chatChannels().remove(p.id),

    'apps.status': (_p, cx) => appsOf(cx).status(),
    'apps.signIn': (p, cx) => appsOf(cx).signIn(p.redirectUri),
    'apps.finishSignIn': async (p, cx) => ({ ok: await appsOf(cx).finishSignIn(p), status: appsOf(cx).status() }),
    'apps.signOut': (_p, cx) => appsOf(cx).signOut(),
    'apps.catalog': (p, cx) => appsOf(cx).catalog(p),
    'apps.connections': (_p, cx) => appsOf(cx).connections(),
    'apps.made': (_p, cx) => appsOf(cx).made(), // LABIB
    'apps.connect': (p, cx) => appsOf(cx).connect(p.slug, p.open === 'caller', p.redirectUri),
    'apps.disconnect': (p, cx) => appsOf(cx).disconnect(p.connectedAccountId, p.slug),
    'apps.setDefault': (p, cx) => appsOf(cx).setDefault(p.connectedAccountId, p.slug),

    'devices.list': () => s.devices.list(),
    'devices.revoke': (p, cx) => {
      // a team member's phone (full) may remove its own devices, never an admin's or another member's; admins (owner) any
      if (cx.role === 'full' && cx.member && s.devices.memberOf(p.id) !== cx.member) throw new RpcError('forbidden', 'Only an admin can remove another person’s device.');
      s.devices.phoneRemoved(ctx.store.devices.get().devices.find((d) => d.id === p.id && !d.memberId)?.identity); // LABIB
      return s.devices.revoke(p.id);
    },
    'devices.rename': (p) => s.devices.rename(p.id, p.name),
    'devices.setPush': (p, cx) => {
      if (!cx.presence) throw new RpcError('forbidden', 'Only a paired phone gets notifications from here');
      return s.devices.setPush(cx.deviceId, p.push, p.turnOn);
    },
    'devices.setNotifications': (p) => s.devices.setNotifications(p.id, p.on),
    'devices.presence': (p, cx) => {
      cx.presence?.(p.foreground, p.desk);
      return { ok: true as const };
    },
    'pairing.start': (p) => s.devices.startPairing(p.ttlSec),
    'connect.status': () => s.connect.info(),
    'connect.set': (p) => s.connect.set(p.enabled),
    'connect.reset': () => s.connect.reset(),
    'pairing.cancel': () => s.devices.cancelPairing(),

    'files.list': (p) => s.files.list({ threadId: p.threadId, limit: p.limit, ...(p.pages ? { pages: true } : {}) }),
    'files.setInPages': (p) => s.files.setInPages(p.id, p.inPages), // LABIB: Add to Pages, Remove from Pages
    'files.deletePage': (p) => s.files.deletePage(p.id), // LABIB: Delete page, from Pages
    'files.library': (p) => s.search.library(p),
    'files.libraryPlaces': (p) => s.search.libraryPlaces(p.recentSince),
    'files.picture': (p) => s.search.picture(p.messageId, p.part),
    'files.delete': (p) => s.files.remove(p.ids),
    'files.saveToDownloads': (p) => s.files.saveToDownloads(p.id),
    'files.folders': () => s.libraryFolders.list(),
    'files.folderChange': (p) => s.libraryFolders.change(p.change),
    'files.open': (p) => s.files.open(p.id),
    'files.pageView': (p) => s.files.pageView(p.id),
    // LABIB: a bot's own call is held to its folders (`agent`)
    'files.sendToDevices': (p, cx) => s.files.sendToDevices(p.path, p.caption, cx.agent?.threadId ?? p.threadId, !!cx.agent),
    'search.messages': (p) => s.search.search(p.query, { botId: p.botId, limit: p.limit }),

    // LABIB: MCP Apps (`CoreDeps.mcpApps`, labib/packages/mcp-apps): the window's frame of an `app` part
    'mcpApps.view': (p) => mcpApps().view(p.appId),
    'mcpApps.call': (p) => mcpApps().call(p.appId, p.name, p.arguments),
    'mcpApps.message': (p) => mcpApps().message(p.appId, p.content),
    'mcpApps.permission': (p) => mcpApps().permission(p.appId, p.grant),

    'agent.ask': (p, cx) => s.agentBridge.ask(agentCtx(cx), p.question, p.options, p.timeoutSec),
    'agent.askForm': (p, cx) => s.agentBridge.askForm(agentCtx(cx), p),
    'agent.say': (p, cx) => {
      const text = p.text.trim();
      const { messageId, text: note } = s.chat.say(agentCtx(cx).threadId, text);
      s.channels.said(messageId, note);
      return { ok: true as const };
    },
    'agent.notify': (p, cx) => s.agentBridge.notify(agentCtx(cx), p.title, p.body),
    'agent.setRole': (p, cx) => s.agentBridge.setRole(agentCtx(cx), p), // LABIB: a role line (wave 2 item 3)
    'agent.apps.search': (p, cx) => botApps(cx).search(agentCtx(cx).botId, p.queries),
    'agent.apps.schemas': (p, cx) => botApps(cx).schemas(agentCtx(cx).botId, p.tool_slugs),
    // LABIB: sending, posting, paying or deleting waits its countdown with Undo first (labib/packages/outward); a tool the
    // bot may not use is refused before it
    'agent.apps.execute': async (p, cx) => {
      const a = agentCtx(cx);
      await botApps(cx).checkTools(a.botId, p);
      return s.outward.hold(a, p.tools.map((t) => t.tool_slug), () => botApps(cx).execute(a.botId, p, a.threadId), (kind, outcome, labels) => ({ text: notRunText(kind, outcome, labels), isError: true }), (r) => r.isError);
    },
    // LABIB: a bot looks at an app it made, as the person would see it (labib/packages/wiring/src/appLook.ts)
    'agent.apps.look': async (p, cx) => {
      const url = await botApps(cx).mayLook(agentCtx(cx).botId, p.url);
      appLook ??= ctx.deps.appLook?.(ctx) ?? null;
      return appLook ? appLook(url) : { text: 'Apps can be looked at only in the Labib app on a computer with a screen, not here. Check the page\'s code instead.', isError: true };
    },
    'agent.apps.request': (p, cx) => botApps(cx).request(agentCtx(cx), p),
    'agent.telegram.request': (p, cx) => s.channels.request(agentCtx(cx), p),
    'agent.sendFile': (p, cx) => s.agentBridge.sendFile(agentCtx(cx), p.path, p.caption),
    'agent.showPage': (p, cx) => s.agentBridge.showPage(agentCtx(cx), p.title, p.html, p.asked),
    'agent.transcribe': (p, cx) => s.agentBridge.transcribe(agentCtx(cx), p.path, p.language),
    'agent.speak': (p, cx) => s.agentBridge.speak(agentCtx(cx), p),
    'agent.remember': (p, cx) => s.agentBridge.remember(agentCtx(cx), p.text),
    'agent.memory.read': (_p, cx) => s.agentBridge.readMemory(agentCtx(cx)),
    'agent.memory.recall': (p, cx) => s.bots.recall(agentCtx(cx).botId, p.query, p.limit),
    'agent.dashboard.list': (p, cx) => s.dashboard.agentList(agentCtx(cx), p.id, p.boardId),
    'agent.dashboard.set': (p, cx) => s.dashboard.agentSet(agentCtx(cx), p),
    'agent.dashboard.remove': (p, cx) => s.dashboard.agentRemove(agentCtx(cx), p.id),
    'agent.dashboard.createBoard': (p, cx) => { agentCtx(cx); return s.dashboard.agentCreateBoard(p.name); }, // LABIB
    'agent.library.folders': (p, cx) => s.libraryTools.folders(agentCtx(cx), p),
    'agent.library.organize': (p, cx) => s.libraryTools.organize(agentCtx(cx), p),
    'agent.workflows.list': () => s.workflowTools.list(),
    'agent.workflows.get': (p) => s.workflowTools.get(p.id),
    'agent.workflows.create': (p, cx) => s.workflowTools.create(agentCtx(cx), p),
    'agent.workflows.update': (p, cx) => s.workflowTools.update(agentCtx(cx), p.id, p.patch),
    'agent.workflows.edit': (p, cx) => s.workflowChat.edit(agentCtx(cx), p),
    'agent.workflows.run': (p, cx) => s.workflowTools.run(agentCtx(cx), p),
    'agent.workflows.runs': (p) => s.workflowTools.runs(p.id, p.limit),
    'agent.memory.update': (p, cx) => s.agentBridge.updateMemory(agentCtx(cx), p.find, p.text),
    'agent.memory.forget': (p, cx) => s.agentBridge.forgetMemory(agentCtx(cx), p.text),
    'agent.saveSkill': (p, cx) => s.agentBridge.saveSkill(agentCtx(cx), p.name, p.description, p.body),
    'agent.context': (_p, cx) => s.agentBridge.context(agentCtx(cx)),
    'agent.bots.list': (_p, cx) => s.agentBridge.listBots(agentCtx(cx)),
    'agent.bots.get': (p, cx) => s.agentBridge.getBot(agentCtx(cx), p.id),
    'agent.bots.update': (p, cx) => s.agentBridge.updateBot(agentCtx(cx), p.id, p.patch),
    'agent.bots.history': (p, cx) => s.agentBridge.botHistory(agentCtx(cx), p.id, p.before, p.limit),
    'agent.bots.create': (p, cx) => s.agentBridge.createBot(agentCtx(cx), p),
    'agent.routines.list': (p, cx) => s.agentBridge.listRoutines(agentCtx(cx), p.botId),
    'agent.routines.create': (p, cx) => s.agentBridge.createRoutine(agentCtx(cx), p),
    'agent.routines.update': (p, cx) => s.agentBridge.updateRoutine(agentCtx(cx), p.id, p.patch),
    'agent.routines.delete': (p, cx) => s.agentBridge.deleteRoutine(agentCtx(cx), p.id),
    'agent.routines.run': (p, cx) => s.agentBridge.runRoutine(agentCtx(cx), p.id), // LABIB: run_routine (item 75)
    'agent.bots.message': (p, cx) => s.agentBridge.messageBot(agentCtx(cx), p),
    'agent.bots.broadcast': (p, cx) => s.agentBridge.broadcast(agentCtx(cx), p),
    'agent.groups.list': (_p, cx) => s.agentBridge.listGroups(agentCtx(cx)),
    'agent.groups.post': (p, cx) => s.agentBridge.postToGroup(agentCtx(cx), p.group, p.text),
    'agent.goal.start': (p, cx) => s.agentBridge.startGoal(agentCtx(cx), p),
    'agent.goal.finish': (p, cx) => s.agentBridge.finishGoal(agentCtx(cx), p),
    'agent.groups.create': (p, cx) => s.agentBridge.createGroup(agentCtx(cx), p),
    'agent.vault.list': (p, cx) => s.vault.agentListAll(agentCtx(cx), p.kind),
    'agent.vault.fill': (p, cx) => s.vault.fill(agentCtx(cx), p),
    'agent.vault.key': (p, cx) => s.vault.key(agentCtx(cx), p.id),
    'agent.connectors.tools': (_p, cx) => ({ tools: s.connectors.toolsFor(agentCtx(cx).botId) }),
    // LABIB: its chat (MCP Apps); an outward tool waits its countdown with Undo first (labib/packages/outward)
    'agent.connectors.call': (p, cx) => s.outward.hold(agentCtx(cx), [p.name], () => s.connectors.call(agentCtx(cx).botId, p.name, p.arguments, agentCtx(cx).threadId), (kind, outcome, labels) => ({ content: [{ type: 'text' as const, text: notRunText(kind, outcome, labels) }], isError: true }), (r) => r.isError),
    'agent.mac.list': (p, cx) => s.macFiles.agentList(agentCtx(cx), p.path),
    'agent.mac.find': (p, cx) => s.macFiles.agentFind(agentCtx(cx), p.query, p.path),
    'agent.mac.fetch': (p, cx) => s.macFiles.agentFetch(agentCtx(cx), p.path),
    'agent.mac.put': (p, cx) => s.macFiles.agentPut(agentCtx(cx), p),
    'agent.vault.request': (p, cx) => s.vault.request(agentCtx(cx), p),
    'agent.react': (p, cx) => s.agentBridge.react(agentCtx(cx), p.emoji, p.messageId),
    // LABIB: the check is here, in the core, on the bot the session's token belongs to; nothing a bot writes can change it
    'agent.office': (p, cx) => {
      const a = agentCtx(cx);
      const office = s.office;
      if (!office?.isManager(a.botId)) {
        office?.refused(a, p.tool);
        throw new RpcError('forbidden', 'Only the Office manager may use the office tools.');
      }
      return office.call(a, p.tool, p.args);
    },
    // LABIB: a bot's cards (labib/packages/genui), always in the calling session's own chat
    'agent.ui': (p, cx) => s.genui ? s.genui.call(agentCtx(cx), p.op, p.args) : { text: 'Cards are not available on this computer; answer in words (or show_page).', isError: true },
    // LABIB: learning from conversations (labib/packages/learning); not a limited device's, like the bots' settings
    'learning.get': (p) => learningOf(s).get(p),
    'learning.update': (p) => learningOf(s).update(p),
    'learning.undo': (p) => learningOf(s).undo(p.id),
    'learning.keep': (p) => learningOf(s).keep(p.id, p.text),
    'learning.discard': (p) => learningOf(s).discard(p.id),
    // LABIB: workspaces (labib/packages/workspaces); the owner's only (`checkRole`)
    'workspaces.list': () => workspacesOf(s).list(),
    'workspaces.create': (p) => workspacesOf(s).create(p),
    'workspaces.update': (p) => workspacesOf(s).update(p),
    'workspaces.delete': (p, cx) => {
      // LABIB: deleting a team workspace archives the team: the owner's on the computer only (`desktopOnly`)
      if (cx.role === 'full' && workspacesOf(s).list().items.some((w) => w.id === p.id && w.kind === 'team')) throw desktopOnly();
      return workspacesOf(s).delete(p);
    },
    'workspaces.restore': (p, cx) => {
      // LABIB: restoring an archived team workspace starts a checkout: the owner's on the computer only (`desktopOnly`)
      if (cx.role === 'full' && workspacesOf(s).list().items.some((w) => w.id === p.id && w.kind === 'team')) throw desktopOnly();
      return workspacesOf(s).restore(p);
    },
    'workspaces.switch': (p) => workspacesOf(s).switch(p),
    // LABIB: team workspaces (labib/packages/workspaces); the owner's only, as above; the team's admins are the backend's to decide
    'workspaces.invite': (p) => workspacesOf(s).invite(p),
    'workspaces.join': (p) => workspacesOf(s).join(p),
    'workspaces.requests': (p) => workspacesOf(s).requests(p),
    'workspaces.answer': (p) => workspacesOf(s).answer(p),
    'workspaces.members': (p) => workspacesOf(s).members(p),
    'workspaces.suspendMember': (p) => workspacesOf(s).suspendMember(p),
    'workspaces.team': (p) => workspacesOf(s).team(p),

    // LABIB: the developer Inspector (`CoreDeps.inspector`); only the computer's own window gets here (`checkRole`)
    'inspector.read': (p) => inspectorOf(s).read(p),
    'inspector.set': (p) => inspectorOf(s).set(p),
    // LABIB: WebMCP's host (`CoreDeps.web`), made on the first call; absent (the headless computer, tests): says so
    'agent.web': (p, cx) => {
      web ??= ctx.deps.web?.(ctx) ?? null;
      if (!web) return { text: 'Web pages with tools (WebMCP) open only in the Labib app on a computer with a screen, not here.', isError: true };
      return web.call(agentCtx(cx), p.tool, p.args);
    },
    // LABIB: the Browser tab of a bot's panel (labib/packages/webmcp); only the computer's own window gets here (`checkRole`)
    'web.tabs': (p) => webOf().tabs(p.botId),
    'web.dock': async (p) => { if (!(await webOf().dock(p.tabId, p.bounds, p.radius))) throw noTab(p.tabId ?? ''); return { ok: true as const }; },
    'web.nav': async (p) => { if (!(await webOf().nav(p.tabId, p.action))) throw noTab(p.tabId); return { ok: true as const }; },
    'web.revoke': (p) => { webOf().revoke(p.threadId, p.site); return { ok: true as const }; },

    // LABIB: Labib in Chrome (labib/packages/bridge, `s.bridge`)
    'signin.list': () => ({ items: s.bridge.signin.list() }),
    'signin.answer': async (p, cx) => {
      // one browser doesn't let another in: the answer is the person's, on their computer or phone
      if (s.devices.list().find((d) => d.id === cx.deviceId)?.platform === 'web') throw new RpcError('forbidden', 'Answer this in Labib on your computer or phone.');
      try { await s.bridge.signin.answer(p.id, p.approve); } catch (e) { throw e instanceof BridgeAnswerError ? new RpcError(e.code, e.message) : e; }
      return { ok: true as const };
    },
    'tabs.sync': (p, cx) => {
      for (const t of p.tabs) {
        const bot = s.bots.get(t.botId);
        if (!bot || !mayUse(bot, cx)) throw new RpcError('not_found', 'That agent isn’t on this computer.');
        if (t.threadId && s.threads.get(t.threadId)?.botId !== t.botId) throw new RpcError('not_found', 'That chat isn’t on this computer.');
      }
      // a chat that is gone meanwhile opens nothing, and takes nothing else with it
      const browsers = (p.browsers ?? []).filter((b) => { const bot = s.bots.get(b.botId); return !!bot && mayUse(bot, cx) && s.threads.get(b.threadId)?.botId === b.botId; });
      return { opens: true as const, tabs: s.bridge.tabs.sync(cx.deviceId, p.tabs, { fresh: p.fresh, browsers }) };
    },
    'tabs.result': (p, cx) => {
      if (!s.bridge.tabs.result(cx.deviceId, p)) throw new RpcError('not_found', 'Nothing waits for this answer any more.');
      return { ok: true as const };
    },

    'settings.get': () => s.settings.get(),
    // LABIB: the cloud voice providers change through `voice.cloud.*` alone (their keys, their addresses), and photos by
    // API through `photos.*`
    'settings.update': (p) => s.settings.update(withoutCloud(p)),
    'fileAccess.status': () => s.fileAccess.status(), // LABIB: Settings › Agent capabilities › Folders
    // LABIB: the person's own screens: this computer's window, and their devices on a cloud computer. A phone paired with
    // their own computer doesn't look through its folders, nor does a team member through the team's
    'folders.browse': (p, cx) => {
      if (cx.role !== 'owner' && (cx.role !== 'full' || cx.member || !ctx.deps.cloud)) throw new RpcError('forbidden', 'Your device is not allowed to do that');
      return s.fileAccess.browse(p.path);
    },
    'system.info': () => s.system.info(),
    'system.openPath': (p) => s.system.openPath(p.path),
    'system.ping': () => s.system.ping(),
    'system.load': () => s.machineLoad.read('meter'),
    'system.testNotification': () => s.notifications.test(),
    'system.openNotificationSettings': () => s.notifications.openSettings(),
    'system.notificationAccess': () => s.notifications.access(),
    'system.requestNotifications': () => s.notifications.request(),
    'system.checkForUpdate': () => s.appUpdate.check(),
    'system.installUpdate': () => s.appUpdate.install(),
    'usage.summary': (p) => s.usage.summary(p.range, p.scope),
    'storage.summary': () => s.storage.summary(),
    'storage.clean': () => s.storage.clean(),
    'storage.list': async (p, cx) => ({ entries: await s.storage.list(p.part, cx) }),
    'storage.remove': (p, cx) => s.storage.remove(p.part, p.ids, cx),

    // the first switch-on asks for the Mac's password, so only the Mac itself can do that part
    'power.setLidClosed': (p, cx) => s.power.setLidClosed(p.on, { forgetRule: p.forgetRule, onMac: cx.role === 'owner' }),

    // AppuBot Cloud: the Mac's account (owner only, see checkRole) and the cloud computer's export
    'cloudAccount.status': (p, cx) => { if (cx.role !== 'full') return s.cloudAccount.status(p.refresh); phoneHere(ctx, cx); return s.cloudAccount.phoneStatus(); }, // LABIB: a phone hears less
    'cloudAccount.signIn': () => s.cloudAccount.startSignIn(),
    'cloudAccount.finishSignIn': (p) => s.cloudAccount.finishSignIn(p),
    'cloudAccount.signOut': () => s.cloudAccount.signOut(),
    'cloudAccount.checkout': (p) => s.cloudAccount.checkout(p),
    'cloudAccount.portal': (p) => s.cloudAccount.portal(p.team),
    'cloudAccount.emailCode': () => s.cloudAccount.emailCode(), // LABIB
    'cloudAccount.confirmEmail': (p) => s.cloudAccount.confirmEmail(p), // LABIB
    'cloudAccount.report': (p) => s.cloudAccount.report(p), // LABIB
    'cloudAccount.extras': () => s.cloudAccount.extras(), // LABIB
    'cloudAccount.jadawelPage': (p) => s.cloudAccount.asAccount((api) => api.jadawelPage(p.url)), // LABIB
    'cloudAccount.buyExtra': (p) => s.cloudAccount.buyExtra(p.extra), // LABIB
    'cloudAccount.accountPage': (p) => s.cloudAccount.accountPage(p.team, p.page), // LABIB: `page`
    'cloudAccount.previewPlanChange': (p) => s.cloudAccount.previewPlanChange(p),
    'cloudAccount.changePlan': (p) => s.cloudAccount.changePlan(p),
    'cloudAccount.cancelPlanChange': (p) => s.cloudAccount.cancelPlanChange(p.team),
    'cloudAccount.startTeamAgain': (p) => s.cloudAccount.startTeamAgain(p.team), // LABIB
    'cloudAccount.pair': (p) => s.cloudAccount.pair(p.team),
    // LABIB: authority in code, not instructions (the Office manager, the built-in bot that can't be deleted), and Labib's methods
    // LABIB: a phone connects itself only while Labib works in the cloud
    'cloudAccount.pairPhone': (p, cx) => {
      if (cx.role !== 'full') return s.cloudAccount.pairPhone(p.team, p.deviceId);
      const here = phoneHere(ctx, cx);
      if (s.home?.where !== 'cloud') throw new RpcError('forbidden', 'Labib works on your computer. There is nothing else to connect to.');
      return s.cloudAccount.phonePair(here, p.deviceId);
    },
    'cloudAccount.devices': (p) => s.cloudAccount.devices(p.team),
    'cloudAccount.removeDevice': (p) => s.cloudAccount.removeDevice(p.id, p.team),
    // LABIB: the round asks the cloud computer which phones were removed there (sync/cloudLink.ts)
    'cloudAccount.phonesChanged': () => {
      if (s.home?.where === 'cloud' && s.firstMerge?.done) void s.cloudSync?.own({}).catch((e) => ctx.log.warn('cloud: could not ask which phones were removed', errMsg(e)));
      return { ok: true as const };
    },
    'cloudAccount.connection': (p) => s.cloudAccount.connection(p.team),
    // LABIB: authority in code, not instructions (the Office manager, the built-in bot that can't be deleted), and Labib's methods
    'cloudAccount.forgetLink': (p) => s.cloudAccount.forgetLink(p.team), // LABIB
    'cloudAccount.cacheGet': (p) => s.cloudAccount.cacheGet(p.team),
    'cloudAccount.cacheSet': (p) => s.cloudAccount.cacheSet(p.team, p.data),
    'cloudAccount.pageGet': (p) => s.cloudAccount.pageGet(p.team, p.id),
    'cloudAccount.pageSet': (p) => s.cloudAccount.pageSet(p.team, p.id, p.html),
    'cloudAccount.desktopLink': (p) => s.cloudAccount.desktopLink(p.team),
    'cloudAccount.start': (p) => s.cloudAccount.start(p.team),
    'cloudAccount.notices': (p) => s.cloudAccount.notices(p.after, p.team),
    'cloudAccount.accessLog': (p) => s.cloudAccount.accessLog(p.team),
    'cloudAccount.exportStart': (p) => s.cloudAccount.exportStart(p.team),
    'cloudAccount.takeout': (p) => s.cloudAccount.takeout(p.team), // LABIB
    'cloudAccount.takeoutClear': () => s.cloudAccount.takeoutClear(), // LABIB
    'cloudAccount.deleteComputer': () => s.cloudAccount.deleteComputer(), // LABIB
    'cloudAccount.team': (p) => s.cloudAccount.team(p.team),
    'cloudAccount.invite': (p) => s.cloudAccount.invite(p.team, p.email, p.role),
    'cloudAccount.resendInvite': (p) => s.cloudAccount.resendInvite(p.team, p.inviteId),
    'cloudAccount.revokeInvite': (p) => s.cloudAccount.revokeInvite(p.team, p.inviteId, { ...(p.dropSeat ? { dropSeat: true } : {}) }),
    'cloudAccount.setMemberRole': (p) => s.cloudAccount.setMemberRole(p.team, p.memberId, p.role),
    'cloudAccount.suspendMember': (p) => s.cloudAccount.suspendMember(p.team, p.memberId, p.suspended),
    'cloudAccount.removeMember': (p) => s.cloudAccount.removeMember(p.team, p.memberId, { ...(p.dropSeat ? { dropSeat: true } : {}) }),
    'cloudAccount.renameTeam': (p) => s.cloudAccount.renameTeam(p.team, p.name),
    'cloudAccount.setTeamLogins': (p) => s.cloudAccount.setTeamLogins(p.team, p.logins),
    'cloudAccount.leaveTeam': (p) => s.cloudAccount.leaveTeam(p.team),
    'cloudAccount.acceptInvite': (p) => s.cloudAccount.acceptInvite({ inviteId: p.inviteId }),
    'cloudAccount.declineInvite': (p) => s.cloudAccount.declineInvite(p.inviteId),
    'cloudAccount.backups': (p) => s.cloudAccount.backups(p.team),
    'cloudAccount.repair': (p) => s.cloudAccount.repair(p),
    'cloud.export': async () => {
      if (!ctx.deps.cloud) throw new RpcError('unsupported', 'Download my bots is for a Labib Cloud computer; this computer’s files are on its own disk.');
      const r = await s.cloudExport.export();
      return { fileId: r.id, name: r.name, size: r.size };
    },

    'voice.status': () => s.voice.status(),
    'voice.models.download': (p) => s.voice.download(p.id),
    'voice.models.cancel': (p) => s.voice.cancel(p.id),
    'voice.models.remove': (p) => s.voice.remove(p.id),
    'voice.prepare': (p) => s.voice.prepare(p.only),
    'voice.transcribe': async (p) => {
      const audio = Buffer.from(p.audio, 'base64');
      const r = await s.voice.transcribe({ audio: new Uint8Array(audio.buffer, audio.byteOffset, audio.byteLength), format: p.format, mimeType: p.mimeType, language: p.language });
      if (!p.keep) return r;
      // the recording as a file (never copied into a bot's inbox: the bot gets only the words); PCM is kept as
      // OGG/Opus (about 4 KB a second, an eighth of WAV), a compressed recording as it came
      const ogg = p.format === 'pcm16';
      const ext = p.format === 'ogg' || ogg ? 'ogg' : extForMime(p.mimeType);
      const mime = p.format === 'ogg' || ogg ? 'audio/ogg' : p.mimeType || 'application/octet-stream';
      const bytes = ogg ? encodeOggOpus(new Int16Array(audio.buffer, audio.byteOffset, audio.byteLength >> 1), VOICE_PCM_RATE) : new Uint8Array(audio.buffer, audio.byteOffset, audio.byteLength);
      const recording = s.files.upload(bytes, `voice-${new Date().toISOString().replace(/[:.]/g, '-')}.${ext}`, mime, undefined, { voice: true }); // LABIB: never in Files (feedback 2026-12-20 #3)
      return { ...r, recording };
    },
    'voice.warm': (p) => s.voice.warm(p.only, p.botId),
    'voice.convert': (p) => s.voice.convert(p.fileId),
    // LABIB: cloud voice by API (services/voiceCloud.ts); a key is typed on the computer only (`checkRole`)
    'voice.cloud.save': (p) => s.voice.cloud.save(p),
    'voice.cloud.delete': (p) => s.voice.cloud.delete(p.id),
    'voice.cloud.test': (p) => s.voice.cloud.test(p.id),
    'voice.cloud.voices': (p) => s.voice.cloud.voices(p.id),
    'voice.cloud.use': (p) => s.voice.cloud.use(p),
    'voice.cloud.preview': (p) => s.voice.cloud.preview(p), // LABIB: a voice heard before it is picked
    // LABIB: spoken replies from Labib's server (services/voiceSpeech.ts)
    'voice.allowance': (p) => s.voice.speech.allowance(p.refresh),
    'voice.allowance.buy': () => s.voice.speech.buy(),
    'voice.speak.stop': (p) => { s.voice.stopStream(p.stream); return { ok: true as const }; }, // LABIB
    // LABIB: a live call (services/voiceLive.ts): its events go to the connection that started it alone (no seq), else
    // to every app (a caller without a connection of its own: the tests, an embedded core)
    'voice.live.start': (p, cx) => {
      const conn = cx.conn;
      const send = conn?.send as unknown as ((event: 'voice.live.event', payload: VoiceLiveEvent) => boolean | void) | undefined;
      return s.voice.live.start(p, liveCaller(cx), send ? (e) => send('voice.live.event', e) : (e) => { ctx.bus.emit('voice.live.event', e); });
    },
    'voice.live.audio': (p, cx) => s.voice.live.audio(p, liveCaller(cx)),
    'voice.live.stop': (p, cx) => s.voice.live.stop(p, liveCaller(cx)),
    'voice.speak': async (p, cx) => {
      const o = { text: p.text, language: p.language, voice: p.voice, live: p.live, /* LABIB: its own voice */ botId: p.botId };
      // LABIB: a call's reading goes to the asking connection piece by piece while Labib's server makes it
      const conn = cx.conn;
      if (p.stream && conn && p.format === 'wav' && !p.messageId && s.voice.streamsReadings()) {
        const id = p.stream;
        const send = conn.send as unknown as (event: 'voice.speak.audio', payload: { stream: string; seq: number; audio: string; sampleRate: number }) => boolean | void;
        const r = await s.voice.speakStreamed(o, id, (seq, pcm16, sampleRate) => send('voice.speak.audio', { stream: id, seq, audio: Buffer.from(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength).toString('base64'), sampleRate }) !== false);
        return { audio: '', mimeType: 'audio/wav' as const, durationMs: r.durationMs, language: r.language, streamed: true, ...(r.cut ? { cut: true } : {}), timing: r.timing };
      }
      const out = (r: Awaited<ReturnType<typeof s.voice.speak>>) => ({ audio: Buffer.from(r.audio.buffer, r.audio.byteOffset, r.audio.byteLength).toString('base64'), mimeType: r.mimeType, durationMs: r.durationMs, language: r.language, /* LABIB: the cloud provider failed */ ...(r.notice ? { notice: r.notice } : {}) });
      // a reading kept on a message is OGG whatever was asked: every client plays it again
      if (p.threadId && p.messageId) {
        const r = await s.voice.speakForMessage(p.threadId, p.messageId, o);
        return { ...out(r), file: r.file };
      }
      return out(await s.voice.speak({ ...o, format: p.format }));
    },

    'backup.status': () => s.backup.status(),
    'backup.configure': (p) => s.backup.configure(p),
    'backup.run': () => s.backup.run(),
    'backup.delete': (p) => s.backup.delete(p.id),
    'backup.download': (p) => s.backup.download(p.id),
    'backup.restore': (p) => s.backup.restore(p),

    'dashboard.get': () => s.dashboard.get(),
    'dashboard.move': (p) => s.dashboard.move(p.id, p.before),
    'dashboard.resize': (p) => s.dashboard.resize(p.id, p.w, p.h),
    'dashboard.remove': (p) => s.dashboard.remove(p.id),
    'dashboard.restore': (p) => s.dashboard.restore(p.id),
    'dashboard.refresh': (p) => s.dashboard.refresh(p.id),
    'dashboard.allow': (p) => s.dashboard.allow(p.id, p.target),
    'dashboard.deny': (p) => s.dashboard.deny(p.id),
    'dashboard.allowNetwork': (p) => s.dashboard.allowNetwork(p.id, p.origins),
    'dashboard.denyNetwork': (p) => s.dashboard.denyNetwork(p.id),
    'dashboard.createBoard': (p) => s.dashboard.createBoard(p.name),
    'dashboard.renameBoard': (p) => s.dashboard.renameBoard(p.id, p.name),
    'dashboard.deleteBoard': (p) => s.dashboard.deleteBoard(p.id),

    'workflows.list': () => s.workflows.list(),
    'workflows.create': (p) => s.workflows.create(p),
    'workflows.update': (p) => s.workflows.update(p.id, p.patch, p.base),
    'workflows.delete': (p) => s.workflows.delete(p.id),
    'workflows.versions': (p) => s.workflows.versions(p.id),
    'workflows.version': (p) => s.workflows.version(p.id, p.versionId),
    'workflows.restore': (p) => s.workflows.restore(p.id, p.versionId),
    'workflows.folders': () => s.workflows.folders(),
    'workflows.folder': (p) => s.workflows.folderAction(p),
    'workflows.run': (p) => s.workflows.run(p.id, { input: p.input, dryRun: p.dryRun, from: p.from, only: p.only, replay: p.replay }),
    'workflows.runs': (p) => s.workflows.runs(p.id, p.limit, p.before),
    'workflows.stop': (p) => s.workflows.cancelRun(p.runId),
    'workflows.retry': (p) => s.workflows.retry(p.runId),
    'workflows.answer': (p) => s.workflows.answer(p),
    'workflows.chat.get': (p) => s.workflowChat.get(p.id),
    'workflows.chat.send': (p) => s.workflowChat.send(p),
    'workflows.chat.stop': (p) => s.workflowChat.stopReply(p.id),
    'workflows.chat.pick': (p) => s.workflowChat.pick(p.id, p.pick),
    'workflows.places': () => s.workflows.places(),
    'workflows.roles': (p) => s.messengers.roles(p.via),
    'api.status': () => s.api.status(),
    'api.createKey': (p) => s.api.createKey(p.botId),
    'api.revokeKey': (p) => s.api.revokeKey(p.botId),
    'api.set': (p) => s.api.set(p),
    'vault.managers': (_p, cx) => s.passwordManagers.list(scopeOf(cx)),
    'vault.managers.connect': (p, cx) => s.passwordManagers.connect(p.id, p.token, scopeOf(cx)),
    'vault.managers.disconnect': (p, cx) => s.passwordManagers.disconnect(p.id, scopeOf(cx)),
  };
}

export function buildSnapshot(ctx: CoreCtx, role: Role): Snapshot {
  const s = ctx.s;
  const base = { computer: s.computer.status(), settings: s.settings.get(), system: s.system.info() };
  if (role === 'agent') {
    return { bots: [], threads: [], providers: [], pendingPermissions: [], devices: [], routines: [], channels: [], skills: [], ...base };
  }
  return {
    bots: s.bots.list(),
    threads: s.threads.list({ limit: 200 }),
    providers: s.providers.list(),
    pendingPermissions: s.chat.listPermissions(),
    devices: s.devices.list(),
    routines: s.routines.list(),
    groups: s.groups.list(),
    channels: s.channels.list(),
    messengers: s.messengers.list(),
    skills: s.skills.list(),
    voice: s.voice.status(),
    characters: s.characters.list(),
    limits: s.limits.list(),
    ...base,
  };
}
