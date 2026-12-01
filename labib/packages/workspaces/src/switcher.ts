/**
 * The whole computer moves between workspaces by restarting AppuBot's core in the same process (contract 2A, the
 * preferred way): the running core stops cleanly (`core.stop()`: turns, agents, channels, routines, the gateway), the
 * computer's own state is handed over (./carry.ts), and a new core starts on the other workspace's paths on the same
 * gateway port. The window reloads and reads the new owner token over the IPC it already has (`appubot:getGateway`);
 * phones reconnect through their normal resume (paired devices live in the shared `systemDir`, so their tokens hold).
 *
 * Everything outside the core holds `switcher.core`, a stable stand-in that always answers for the core running now:
 * its `ctx`, `services`, `gateway` and `ownerToken` are the live core's, and listeners added on `ctx.bus` (the tray,
 * resting when idle) move to each new core's bus, so the main process's IPC, tray, links and quit prompt follow a
 * switch without being registered again.
 */
import type { Core } from '../../../../apps/desktop/src/main/core/app';
import type { CoreCtx, CoreDeps, CorePaths } from '../../../../apps/desktop/src/main/core/context';
import type { EventBus } from '../../../../apps/desktop/src/main/core/events';
import { carryComputerState } from './carry';
import { createWorkspacesHost, type WorkspaceController, type WorkspacesHostOptions } from './host';
import { pathsFor, removeWorkspaceFolders } from './paths';
import { PERSONAL_ID, type Registry } from './registry';

export interface SwitchInfo {
  from: string;
  to: string;
  /** the old core's stop */
  stopMs: number;
  /** handing the computer's state over, and removing a deleted workspace's folders */
  carryMs: number;
  /** making and starting the new core (its gateway listening) */
  startMs: number;
  totalMs: number;
}

export interface SwitcherOptions {
  /** Personal's paths (today's data): every other workspace's root */
  personal: CorePaths;
  registry: Registry;
  /** `createCore` */
  make: (deps: CoreDeps) => Core;
  /** the core's dependencies, with `paths` on the workspace to start in */
  deps: CoreDeps;
  /** after each switch, once the new core listens (the desktop reloads its window here) */
  afterSwitch?: (core: Core, info: SwitchInfo) => void | Promise<void>;
  /** how long a switch waits after it is asked for, so the answer to `workspaces.switch` goes out first */
  delayMs?: number;
  host?: WorkspacesHostOptions;
}

type Listener = Parameters<EventBus['on']>[0];

export class WorkspaceSwitcher implements WorkspaceController {
  readonly registry: Registry;
  readonly personal: CorePaths;
  /** what the rest of the app holds: always the core running now */
  readonly core: Core;
  private live: Core;
  private pending = false;
  private running: Promise<SwitchInfo> | null = null;
  private stopped = false;
  private sticky = new Map<Listener, () => void>();
  private switched = new Set<(info: SwitchInfo) => void>();
  last: SwitchInfo | null = null;

  constructor(private o: SwitcherOptions) {
    this.registry = o.registry;
    this.personal = o.personal;
    this.live = this.make(o.deps);
    this.core = this.standIn();
  }

  private make(deps: CoreDeps): Core {
    return this.o.make({ ...deps, workspaces: (ctx) => createWorkspacesHost(ctx, this, this.o.host) });
  }

  /** the core running now */
  current(): Core { return this.live; }

  switching(): boolean { return this.pending || !!this.running; }

  /** told after each switch */
  onSwitched(fn: (info: SwitchInfo) => void): () => void {
    this.switched.add(fn);
    return () => this.switched.delete(fn);
  }

  requestSwitch(id: string, o: { thenRemove?: string } = {}): void {
    const log = this.live.ctx.log;
    this.pending = true;
    setTimeout(() => {
      this.pending = false;
      void this.switchNow(id, o).catch((e) => log.error(`workspaces: switching to ${id} failed`, e instanceof Error ? e.message : String(e)));
    }, this.o.delayMs ?? 150);
  }

  /** Stops the running core and starts one on workspace `id`. One at a time. */
  switchNow(id: string, o: { thenRemove?: string } = {}): Promise<SwitchInfo> {
    if (this.stopped) return Promise.reject(new Error('the app is quitting'));
    if (this.running) return Promise.reject(new Error('a switch is already running'));
    const p = this.doSwitch(id, o).finally(() => { this.running = null; });
    this.running = p;
    return p;
  }

  private async doSwitch(id: string, o: { thenRemove?: string }): Promise<SwitchInfo> {
    const t0 = Date.now();
    const old = this.live;
    const from = this.registry.current;
    const target = this.registry.require(id);
    const oldPaths = old.ctx.paths;
    const nextPaths = pathsFor(this.personal, target);
    const port = old.gateway.port || this.o.deps.port;
    const hostName = old.ctx.deps.hostName;
    const log = old.ctx.log;
    log.info(`workspaces: switching from ${from} to ${id}`);

    await old.stop();
    const t1 = Date.now();
    carryComputerState(oldPaths.dataDir, nextPaths.dataDir);
    if (o.thenRemove && o.thenRemove !== PERSONAL_ID) {
      const gone = this.registry.get(o.thenRemove);
      if (gone) {
        try { removeWorkspaceFolders(this.personal, gone); } catch (e) { log.warn(`workspaces: removing ${gone.id}'s folders failed`, String(e)); }
        this.registry.remove(gone.id);
      }
    }
    this.registry.setCurrent(id);
    const t2 = Date.now();

    let next: Core;
    try {
      next = await this.startOn(nextPaths, port, hostName);
    } catch (e) {
      // the other workspace wouldn't start: back where it was, so the computer is never left without a core
      log.error(`workspaces: ${id} did not start; back to ${from}`, e instanceof Error ? e.message : String(e));
      const back = this.registry.get(from) ? from : PERSONAL_ID;
      this.registry.setCurrent(back);
      carryComputerState(nextPaths.dataDir, pathsFor(this.personal, this.registry.require(back)).dataDir);
      await this.startOn(pathsFor(this.personal, this.registry.require(back)), port, hostName);
      throw e;
    }
    const t3 = Date.now();
    const info: SwitchInfo = { from, to: id, stopMs: t1 - t0, carryMs: t2 - t1, startMs: t3 - t2, totalMs: t3 - t0 };
    this.last = info;
    next.ctx.log.info(`workspaces: now on ${id} (${info.totalMs} ms: stop ${info.stopMs}, hand-over ${info.carryMs}, start ${info.startMs})`);
    try { await this.o.afterSwitch?.(next, info); } catch (e) { next.ctx.log.warn('workspaces: after the switch', String(e)); }
    for (const fn of this.switched) { try { fn(info); } catch { /* a listener's own problem */ } }
    return info;
  }

  private async startOn(paths: CorePaths, port: number | undefined, hostName: string): Promise<Core> {
    const next = this.make({ ...this.o.deps, paths, hostName, ...(port !== undefined ? { port } : {}) });
    // listeners held through the stand-in move to the new bus before anything starts on it
    for (const fn of this.sticky.keys()) this.sticky.set(fn, next.ctx.bus.on(fn));
    this.live = next;
    try {
      await next.start();
    } catch (e) {
      await next.stop().catch(() => undefined);
      throw e;
    }
    return next;
  }

  /** The app is quitting: a switch under way finishes first, then the running core stops. */
  async stop(): Promise<void> {
    this.stopped = true;
    await this.running?.catch(() => undefined);
    await this.live.stop();
  }

  private standIn(): Core {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    const bus = new Proxy({} as EventBus, {
      get(_t, k) {
        if (k === 'on') {
          return (fn: Listener) => {
            self.sticky.set(fn, self.live.ctx.bus.on(fn));
            return () => { self.sticky.get(fn)?.(); self.sticky.delete(fn); };
          };
        }
        const v = Reflect.get(self.live.ctx.bus, k) as unknown;
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(self.live.ctx.bus) : v;
      },
    });
    const ctx = new Proxy({} as CoreCtx, {
      get: (_t, k) => (k === 'bus' ? bus : Reflect.get(self.live.ctx, k)),
      set: (_t, k, v) => Reflect.set(self.live.ctx, k, v),
      has: (_t, k) => Reflect.has(self.live.ctx, k),
    });
    return {
      get ctx() { return ctx; },
      get gateway() { return self.live.gateway; },
      get services() { return self.live.services; },
      get ownerToken() { return self.live.ownerToken; },
      start: () => self.live.start(),
      stop: () => self.stop(),
    };
  }
}
