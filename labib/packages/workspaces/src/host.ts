/**
 * The core's side of workspaces (`CoreDeps.workspaces`, `WorkspacesHost` in apps/desktop/src/main/core/context.ts):
 * `workspaces.*` for the owner, the `workspaces.updated` event, whether the running workspace is muted, when it was
 * last used, and the purge of old archives. One host lives in each core; the switch itself (stopping this core and
 * starting another) is the controller's (`WorkspaceSwitcher`, ./switcher.ts). Team workspaces (2C) come from the Labib
 * account (./teams.ts): joining by code, the requests an admin answers, a team made as a workspace, and deleting one.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { CloudAccountView, MethodParams, MethodResult, Workspace } from '@appubot/protocol';
import type { CoreCtx, WorkspacesHost } from '../../../../apps/desktop/src/main/core/context';
import { RpcError } from '../../../../apps/desktop/src/main/core/util';
import { seedSettings } from './carry';
import { copyBotToWorkspace, importPendingBots } from './copy';
import { markTaken, validMark } from './marks';
import { folderName, pathsFor, removeWorkspaceFolders, workspacesBotsRoot, type PathsLike } from './paths';
import { planGate, type PlanView } from './plan';
import { newWorkspaceId, PERSONAL_ID, WorkspaceError, type Registry, type WorkspaceItem } from './registry';
import { deleteOutcome, PURGE_EVERY_MS, purgeDue } from './rules';
import { syncTeams, teamItemId, teamMembers, teamRef, upsertTeam, type TeamAccount, type TeamRef } from './teams';

/** what the host asks of whoever switches cores (`WorkspaceSwitcher`) */
export interface WorkspaceController {
  readonly registry: Registry;
  /** Personal's paths, the root of every other workspace's */
  readonly personal: PathsLike;
  /** a switch running now */
  switching(): boolean;
  /**
   * Moves the computer to workspace `id` once this call's answer has gone out: the running core stops, another starts.
   * `thenRemove`: a workspace whose folders and entry go once its core has stopped (deleting the current one).
   */
  requestSwitch(id: string, o?: { thenRemove?: string }): void;
}

export interface WorkspacesHostOptions {
  now?: () => number;
  /** the Labib account's view, for the plan gate (default: the core's `cloudAccount`, when signed in) */
  planView?: () => Promise<PlanView | null>;
  /** the Labib account, for team workspaces (default: the core's `cloudAccount`; null: none, as on a cloud computer) */
  account?: () => TeamAccount | null;
}

/** a "used" stamp is written at most this often (the first one at once) */
const USED_EVERY_MS = 60_000;
/** how long the plan gate waits for the account's view before it counts as unknown */
const PLAN_WAIT_MS = 4000;

export function toWire(item: WorkspaceItem, current: string): Workspace {
  const team = teamRef(item);
  return {
    id: item.id, name: item.name, kind: item.kind, mark: { ...item.mark }, state: item.state, current: item.id === current,
    createdAt: item.createdAt, ...(item.usedAt !== undefined ? { usedAt: item.usedAt } : {}),
    ...(item.archivedAt !== undefined ? { archivedAt: item.archivedAt } : {}), muted: item.muted === true,
    ...(team ? { team: team.id } : {}), ...(team?.url ? { teamUrl: team.url } : {}),
  };
}

/** the account's refusals in the words of `workspaces.*`: signed out, offline or on a cloud computer are all `offline` */
function teamErr(e: unknown): unknown {
  const code = e instanceof RpcError ? e.code : undefined;
  if (code === 'signed_out' || code === 'cloud_unreachable' || code === 'unsupported' || code === 'sign_in_required') {
    return new RpcError('offline', 'Sign in to Labib (Settings › Account) to use team workspaces.');
  }
  return e;
}

/** the registry's refusals as the gateway's errors */
function rpc<T>(fn: () => T): T {
  try { return fn(); } catch (e) { throw asRpc(e); }
}
function asRpc(e: unknown): unknown {
  return e instanceof WorkspaceError ? new RpcError(e.code, e.message, e.data) : e;
}

/**
 * The bots a switch would stop mid-work, by name: a turn of the person's running, or a message of theirs waiting
 * (`ChatService.workToResume`, what a restart for an update stops). A bot's own opening line or greeting is not work
 * of the person's: it ends with the core and doesn't hold a switch up.
 */
export function busyBots(ctx: CoreCtx): { botIds: string[]; names: string[] } {
  const ids = new Set<string>();
  for (const w of ctx.s.chat.workToResume()) { const t = ctx.s.threads.get(w.threadId); if (t) ids.add(t.botId); }
  const botIds = [...ids];
  return { botIds, names: botIds.map((id) => ctx.s.bots.get(id)?.name ?? id) };
}

function refuseIfBusy(ctx: CoreCtx): void {
  const busy = busyBots(ctx);
  if (!busy.botIds.length) return;
  const who = busy.names.length === 1 ? `${busy.names[0]} is` : `${busy.names.join(', ')} are`;
  throw new RpcError('busy', `${who} still working. Stop ${busy.names.length === 1 ? 'it' : 'them'} first, or switch anyway.`, busy);
}

function cleanName(name: string): string {
  const n = name.replace(/\s+/g, ' ').trim();
  if (!n || n.length > 60) throw new RpcError('invalid', 'A workspace’s name is 1 to 60 characters.');
  return n;
}

export function createWorkspacesHost(ctx: CoreCtx, ctl: WorkspaceController, o: WorkspacesHostOptions = {}): WorkspacesHost {
  const now = o.now ?? Date.now;
  const reg = ctl.registry;
  /** the workspace this core serves (the registry's current when it was made) */
  const mine = reg.current;
  const planView = o.planView ?? (async () => {
    const acc = ctx.s.cloudAccount;
    if (!acc.isSignedIn()) return null;
    const timeout = new Promise<null>((r) => setTimeout(() => r(null), PLAN_WAIT_MS).unref?.());
    // the plan as the backend has it now (a read a few seconds old is shared), not the last launch's
    return Promise.race([acc.status(true).catch(() => null), timeout]);
  });
  /** the Labib account (the core's own: `CloudAccountService` has every call a team workspace makes) */
  const anyAccount = (): TeamAccount | null => (o.account ? o.account() : ctx.s.cloudAccount ?? null);
  const account = (): TeamAccount => {
    const a = anyAccount();
    if (!a || !a.isSignedIn()) throw new RpcError('offline', 'Sign in to Labib (Settings › Account) to use team workspaces.');
    return a;
  };
  const viaAccount = async <T>(fn: (a: TeamAccount) => Promise<T>): Promise<T> => {
    const a = account();
    try { return await fn(a); } catch (e) { throw teamErr(e); }
  };
  /** a team workspace's team, or `invalid` for a workspace on this computer */
  const teamOf = (id: string): TeamRef => {
    const t = teamRef(rpc(() => reg.require(id)));
    if (!t) throw new RpcError('invalid', 'That workspace is on this computer: only a team workspace has members.');
    return t;
  };

  const items = (): Workspace[] => reg.items().map((i) => toWire(i, reg.current));
  const changed = (): void => { try { ctx.bus.emit('workspaces.updated', { items: items() }); } catch (e) { ctx.log.warn('workspaces: telling the clients failed', String(e)); } };
  const wire = (id: string): Workspace => toWire(reg.require(id), reg.current);

  // ---- "used": any chat or bot activity in this workspace, ever: a message from the person (on any channel), a bot,
  // a routine or a room made. Not the default bot and the Office manager the first start makes, nor a chat the window
  // opens by itself with the bot's opening line: a workspace only looked at is still deleted at once.
  const knownBots = new Set(ctx.s.bots.list().map((b) => b.id));
  let stampedAt = 0;
  const stampUsed = (why: string): void => {
    const t = now();
    const item = reg.get(mine);
    if (!item || (item.usedAt !== undefined && t - stampedAt < USED_EVERY_MS)) return;
    const first = item.usedAt === undefined;
    stampedAt = t;
    try {
      reg.patch(mine, { usedAt: t });
      if (first) { ctx.log.info(`workspaces: ${mine} is in use (${why})`); changed(); }
    } catch (e) { ctx.log.warn('workspaces: noting use failed', String(e)); }
  };
  // ---- team workspaces: the registry follows the account each time it is read
  const syncFrom = (view: CloudAccountView | null | undefined): void => {
    try { if (syncTeams(reg, view, now())) changed(); } catch (e) { ctx.log.warn('workspaces: following the account’s teams failed', String(e)); }
  };
  const offBus = ctx.bus.on(({ event, payload }) => {
    if (event === 'cloudAccount.updated') { syncFrom(payload as CloudAccountView); return; }
    const p = payload as { id?: string; role?: string } | undefined;
    if (event === 'message.created' && p?.role === 'user') stampUsed('a message');
    else if (event === 'bot.updated' && p?.id && !knownBots.has(p.id)) { knownBots.add(p.id); stampUsed('a new bot'); }
    else if (event === 'routine.updated' || event === 'group.updated' || event === 'group.message') stampUsed(event);
  });

  // ---- the purge: archives past six months, at start-up and once a day
  const purge = (): void => {
    let any = false;
    for (const item of reg.items()) {
      // a team's archive is purged by the backend, and the account then drops it
      if (item.kind === 'team' || !purgeDue(item, now(), reg.current)) continue;
      try {
        removeWorkspaceFolders(ctl.personal, item);
        reg.remove(item.id);
        any = true;
        ctx.log.info(`workspaces: purged ${item.id}, archived ${new Date(item.archivedAt!).toISOString()}`);
      } catch (e) { ctx.log.warn(`workspaces: purging ${item.id} failed`, String(e)); }
    }
    if (any) changed();
  };
  purge();
  const timer = setInterval(purge, PURGE_EVERY_MS);
  // the account as this computer last knew it (a read it starts lands as `cloudAccount.updated`)
  try {
    const a = anyAccount();
    if (a?.isSignedIn()) void a.status().then(syncFrom, () => undefined);
  } catch { /* no account here */ }
  timer.unref?.();

  // ---- bots copied here from another workspace while it was closed (6B, ./copy.ts): unpacked as it opens
  void importPendingBots(ctx).catch((e) => ctx.log.warn('workspaces: unpacking the bots copied here failed', String(e)));

  const notSwitching = (): void => { if (ctl.switching()) throw new RpcError('busy', 'Labib is already moving to another workspace.'); };

  return {
    list: () => ({ items: items() }),

    async create(p: MethodParams<'workspaces.create'>): Promise<MethodResult<'workspaces.create'>> {
      const name = cleanName(p.name);
      if (!validMark(p.mark)) throw new RpcError('invalid', 'That isn’t a mark.');
      if (markTaken(reg.items(), p.mark)) throw new RpcError('mark_taken', 'Another workspace on this computer already wears that mark.');
      const gate = planGate(await planView().catch(() => null));
      if (!gate.allowed) throw new RpcError('plan_required', 'A workspace beyond Personal needs a paid plan.');
      if (gate.basis === 'unknown') ctx.log.info('workspaces: no plan could be read (signed out or offline): allowed on this computer');
      if (p.switchTo) { notSwitching(); refuseIfBusy(ctx); }
      const id = newWorkspaceId();
      const bots = workspacesBotsRoot(ctl.personal);
      const folders = new Set(reg.items().flatMap((i) => (i.folder ? [i.folder.toLowerCase()] : [])));
      const folder = folderName(name, (c) => folders.has(c.toLowerCase()) || existsSync(join(bots, c)));
      const item: WorkspaceItem = { id, name, kind: 'local', mark: { ...p.mark }, state: 'active', createdAt: now(), folder };
      const paths = pathsFor(ctl.personal, item);
      mkdirSync(paths.dataDir, { recursive: true, mode: 0o700 });
      // its settings start as this workspace's (no onboarding again, the same agents), without the instructions for
      // every bot, which belong to the workspace they were written in
      const { globalInstructions: _g, ...settings } = ctx.s.settings.get();
      seedSettings(paths.dataDir, settings);
      rpc(() => reg.add(item));
      changed();
      if (p.switchTo) ctl.requestSwitch(id);
      return wire(id);
    },

    update(p: MethodParams<'workspaces.update'>): MethodResult<'workspaces.update'> {
      return rpc(() => {
        const item = reg.require(p.id);
        const patch: Partial<WorkspaceItem> = {};
        if (p.name !== undefined) patch.name = cleanName(p.name);
        if (p.mark) {
          if (!validMark(p.mark)) throw new RpcError('invalid', 'That isn’t a mark.');
          if (markTaken(reg.items(), p.mark, item.id)) throw new RpcError('mark_taken', 'Another workspace on this computer already wears that mark.');
          patch.mark = { ...p.mark };
        }
        if (p.muted !== undefined) patch.muted = p.muted ? true : undefined;
        reg.patch(item.id, patch);
        changed();
        return wire(item.id);
      });
    },

    async delete(p: MethodParams<'workspaces.delete'>): Promise<MethodResult<'workspaces.delete'>> {
      const item = rpc(() => reg.require(p.id));
      const team = teamRef(item);
      if (team) {
        // a team workspace: its owner deletes it for everyone (archived six months on the backend, then purged)
        if (!team.owner) throw new RpcError('not_admin', 'Only the workspace’s owner can delete it.');
        const r = await viaAccount((a) => a.archiveTeam(team.id));
        reg.patch(item.id, { state: 'archived', archivedAt: r.archivedAt });
        changed();
        return { outcome: 'archived' };
      }
      const outcome = deleteOutcome(item);
      if (outcome === 'forbidden') throw new RpcError('forbidden', 'Personal can’t be deleted.');
      const isCurrent = item.id === reg.current;
      // the current one: the computer moves to Personal first
      if (isCurrent) { notSwitching(); refuseIfBusy(ctx); }
      if (outcome === 'archived') {
        if (item.state !== 'archived') reg.patch(item.id, { state: 'archived', archivedAt: now() });
        if (isCurrent) ctl.requestSwitch(PERSONAL_ID);
      } else if (isCurrent) {
        ctl.requestSwitch(PERSONAL_ID, { thenRemove: item.id });
      } else {
        rpc(() => removeWorkspaceFolders(ctl.personal, item));
        reg.remove(item.id);
      }
      changed();
      return { outcome };
    },

    restore(p: MethodParams<'workspaces.restore'>): MethodResult<'workspaces.restore'> | Promise<MethodResult<'workspaces.restore'>> {
      const team = teamRef(rpc(() => reg.require(p.id)));
      if (team && reg.get(p.id)?.state === 'archived') {
        // a team's archive comes back when its owner buys its plan again (the checkout opens in the browser)
        if (!team.owner) throw new RpcError('not_admin', 'Only the workspace’s owner can bring it back.');
        return viaAccount((a) => a.restoreTeam(team.id)).then((r) => {
          if (r.status === 'created' && r.team && upsertTeam(reg, r.team, now())) changed();
          return wire(p.id);
        });
      }
      return rpc(() => {
        const item = reg.require(p.id);
        if (item.state === 'archived') reg.patch(item.id, { state: 'active', archivedAt: undefined });
        changed();
        return wire(item.id);
      });
    },

    async switch(p: MethodParams<'workspaces.switch'>): Promise<MethodResult<'workspaces.switch'>> {
      const item = rpc(() => reg.require(p.id));
      if (item.id === reg.current) return { ok: true };
      if (item.state === 'archived') throw new RpcError('archived', 'That workspace is archived: restore it first.');
      if (item.kind !== 'local') throw new RpcError('unavailable', 'A team workspace opens on its team’s computer.');
      notSwitching();
      if (p.force) await ctx.s.chat.cancelAll();
      else refuseIfBusy(ctx);
      ctl.requestSwitch(item.id);
      return { ok: true };
    },

    copyBot: (p) => copyBotToWorkspace(ctx, { registry: reg, personal: ctl.personal, mine, now, wire, changed }, p),
    async invite(p: MethodParams<'workspaces.invite'>): Promise<MethodResult<'workspaces.invite'>> {
      const team = teamOf(p.id);
      return viaAccount((a) => a.joinCode(team.id));
    },

    async join(p: MethodParams<'workspaces.join'>): Promise<MethodResult<'workspaces.join'>> {
      const r = await viaAccount((a) => a.join(p.code));
      if (r.status === 'joined' && r.team) {
        // an invite was waiting: the team is the person's now; the account was read again, so the registry follows it
        syncFrom(await account().status().catch(() => null));
        const item = reg.get(teamItemId(r.team.id));
        return { status: 'joined', team: r.team.name, ...(item ? { workspace: toWire(item, reg.current) } : {}) };
      }
      // a request waiting for an admin: the backend says nothing about the team until it is accepted
      return { status: r.status === 'joined' ? 'joined' : 'pending' };
    },

    async requests(p: MethodParams<'workspaces.requests'>): Promise<MethodResult<'workspaces.requests'>> {
      const team = teamOf(p.id);
      const r = await viaAccount((a) => a.joinRequests(team.id));
      return { requests: r.requests.map((q) => ({ id: q.id, email: q.email, ...(q.name ? { name: q.name } : {}), at: q.at })) };
    },

    async answer(p: MethodParams<'workspaces.answer'>): Promise<MethodResult<'workspaces.answer'>> {
      const team = teamOf(p.id);
      await viaAccount((a) => a.answerJoin(team.id, p.requestId, p.approve));
      return { ok: true };
    },

    // the members panel (item 80): the backend decides who may (an admin, by the account's id) and on which plan
    async members(p: MethodParams<'workspaces.members'>): Promise<MethodResult<'workspaces.members'>> {
      const team = teamOf(p.id);
      return teamMembers(await viaAccount((a) => a.team(team.id)));
    },

    async suspendMember(p: MethodParams<'workspaces.suspendMember'>): Promise<MethodResult<'workspaces.suspendMember'>> {
      const team = teamOf(p.id);
      return teamMembers(await viaAccount((a) => a.suspendMember(team.id, p.memberId, p.suspended)));
    },

    async team(p: MethodParams<'workspaces.team'>): Promise<MethodResult<'workspaces.team'>> {
      const name = cleanName(p.name);
      if (!validMark(p.mark)) throw new RpcError('invalid', 'That isn’t a mark.');
      if (markTaken(reg.items(), p.mark)) throw new RpcError('mark_taken', 'Another workspace on this computer already wears that mark.');
      const r = await viaAccount((a) => a.teamWorkspace({ name, mark: { colour: p.mark.colour, pattern: p.mark.pattern } }));
      if (r.status === 'checkout') {
        if (!r.checkoutUrl) throw new RpcError('cloud_error', 'The checkout didn’t come back.');
        // paid: the account's next read brings the team, and the registry follows it
        return { status: 'checkout', checkoutUrl: r.checkoutUrl };
      }
      if (!r.team) return { status: 'created' };
      if (upsertTeam(reg, r.team, now())) changed();
      // the window's own logo stays on this computer
      const id = teamItemId(r.team.id);
      if (p.mark.logo) reg.patch(id, { mark: { ...reg.require(id).mark, logo: p.mark.logo } });
      return { status: 'created', workspace: wire(id) };
    },

    muted: () => reg.get(mine)?.muted === true,

    stop() {
      clearInterval(timer);
      offBus();
    },
  };
}
