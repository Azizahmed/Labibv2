/**
 * What the Office manager sees of the workspaces (`OfficeWorkspaces` in @labib/office-mcp, held equal by the wiring's
 * type-check): the person's one manager reads the other workspaces from their files and acts only in the open one
 * (contract 2E). Built on the switcher, so it always answers for the core running now.
 */
import type { CorePaths } from '../../../../apps/desktop/src/main/core/context';
import { busyBots } from './host';
import { pathsFor } from './paths';
import type { Registry } from './registry';
import type { WorkspaceSwitcher } from './switcher';

export interface OfficeWorkspaceItemView { id: string; name: string; kind: 'local' | 'team'; archived: boolean; current: boolean }

export interface OfficeWorkspacesView {
  list(): OfficeWorkspaceItemView[];
  dataDir(id: string): string | undefined;
  home(): string;
  open(id: string): void;
}

/** what the view needs of the switcher */
export type OfficeSwitch = Pick<WorkspaceSwitcher, 'switching' | 'requestSwitch' | 'current'> & { readonly registry: Registry; readonly personal: CorePaths };

export interface OfficeOpenOptions {
  /** how often an accepted switch looks whether the work running has ended */
  pollMs?: number;
  /** when it gives up (the person can still switch in the window) */
  giveUpMs?: number;
}

/** one accepted switch waiting at a time, per computer */
const waiting = new WeakMap<object, { id: string; timer: ReturnType<typeof setInterval> }>();

export function officeWorkspacesOf(sw: OfficeSwitch, o: OfficeOpenOptions = {}): OfficeWorkspacesView {
  const reg = sw.registry;
  return {
    list: () => reg.items().map((i) => ({ id: i.id, name: i.name, kind: i.kind, archived: i.state === 'archived', current: i.id === reg.current })),

    dataDir(id) {
      const item = reg.get(id);
      if (!item || item.kind !== 'local') return undefined;
      try { return pathsFor(sw.personal, item).dataDir; } catch { return undefined; }
    },

    // Personal's bots folder: never deleted, and where the manager of every install from before workspaces already is
    home: () => sw.personal.botsRoot,

    /**
     * The person accepted the card: the computer moves to `id` once nothing of the person's is running (the manager's
     * own turn, which asked, ends first). Gives up after `giveUpMs`, logged; the window's switcher is still there.
     */
    open(id) {
      const was = waiting.get(sw);
      if (was) clearInterval(was.timer);
      const log = sw.current().ctx.log;
      const t0 = Date.now();
      const giveUp = o.giveUpMs ?? 30 * 60_000;
      const timer = setInterval(() => {
        const item = reg.get(id);
        const done = (why?: string) => { clearInterval(timer); if (waiting.get(sw)?.timer === timer) waiting.delete(sw); if (why) log.info(`workspaces: the Office manager's switch to ${id}: ${why}`); };
        if (!item || item.kind !== 'local' || item.state !== 'active') return done('that workspace is not there to open');
        if (reg.current === id) return done();
        if (Date.now() - t0 > giveUp) return done('gave up waiting for the running work to end');
        if (sw.switching() || busyBots(sw.current().ctx).botIds.length) return;
        done();
        sw.requestSwitch(id);
      }, o.pollMs ?? 1000);
      timer.unref?.();
      waiting.set(sw, { id, timer });
    },
  };
}
