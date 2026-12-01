/**
 * The core's side of workspaces (`CoreDeps.workspaces`, `WorkspacesHost` in apps/desktop/src/main/core/context.ts):
 * `workspaces.*` for the owner, the `workspaces.updated` event, whether the running workspace is muted, when it was
 * last used, and the purge of old archives. One host lives in each core; the switch itself (stopping this core and
 * starting another) is the controller's (`WorkspaceSwitcher`, ./switcher.ts).
 */
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { MethodParams, MethodResult, Workspace } from '@appubot/protocol';
import type { CoreCtx, WorkspacesHost } from '../../../../apps/desktop/src/main/core/context';
import { RpcError } from '../../../../apps/desktop/src/main/core/util';
import { seedSettings } from './carry';
import { copyBotToWorkspace, importPendingBots } from './copy';
import { markTaken, validMark } from './marks';
import { folderName, pathsFor, removeWorkspaceFolders, workspacesBotsRoot, type PathsLike } from './paths';
import { planGate, type PlanView } from './plan';
import { newWorkspaceId, PERSONAL_ID, WorkspaceError, type Registry, type WorkspaceItem } from './registry';
import { deleteOutcome, PURGE_EVERY_MS, purgeDue } from './rules';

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
}

/** a "used" stamp is written at most this often (the first one at once) */
const USED_EVERY_MS = 60_000;
/** how long the plan gate waits for the account's view before it counts as unknown */
const PLAN_WAIT_MS = 4000;

export function toWire(item: WorkspaceItem, current: string): Workspace {
  return {
    id: item.id, name: item.name, kind: item.kind, mark: { ...item.mark }, state: item.state, current: item.id === current,
    createdAt: item.createdAt, ...(item.usedAt !== undefined ? { usedAt: item.usedAt } : {}),
    ...(item.archivedAt !== undefined ? { archivedAt: item.archivedAt } : {}), muted: item.muted === true,
  };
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
    return Promise.race([acc.status().catch(() => null), timeout]);
  });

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
  const offBus = ctx.bus.on(({ event, payload }) => {
    const p = payload as { id?: string; role?: string } | undefined;
    if (event === 'message.created' && p?.role === 'user') stampUsed('a message');
    else if (event === 'bot.updated' && p?.id && !knownBots.has(p.id)) { knownBots.add(p.id); stampUsed('a new bot'); }
    else if (event === 'routine.updated' || event === 'group.updated' || event === 'group.message') stampUsed(event);
  });

  // ---- the purge: archives past six months, at start-up and once a day
  const purge = (): void => {
    let any = false;
    for (const item of reg.items()) {
      if (!purgeDue(item, now(), reg.current)) continue;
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
  timer.unref?.();

  // ---- bots copied here from another workspace while it was closed (6B, ./copy.ts): unpacked as it opens
  void importPendingBots(ctx).catch((e) => ctx.log.warn('workspaces: unpacking the bots copied here failed', String(e)));

  const notSwitching = (): void => { if (ctl.switching()) throw new RpcError('busy', 'Labib is already moving to another workspace.'); };

  return {
    list: () => ({ items: items() }),

    async create(p: MethodParams<'workspaces.create'>): Promise<MethodResult<'workspaces.create'>> {
      const name = cleanName(p.name);
      if (!validMark(p.mark)) throw new RpcError('invalid', 'That isn’t a mark.');
      if (markTaken(reg.items(), p.mark)) throw new RpcError('mark_taken', 'Another workspace on this computer already wears that colour and pattern.');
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
          if (markTaken(reg.items(), p.mark, item.id)) throw new RpcError('mark_taken', 'Another workspace on this computer already wears that colour and pattern.');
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

    restore(p: MethodParams<'workspaces.restore'>): MethodResult<'workspaces.restore'> {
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

    muted: () => reg.get(mine)?.muted === true,

    stop() {
      clearInterval(timer);
      offBus();
    },
  };
}
