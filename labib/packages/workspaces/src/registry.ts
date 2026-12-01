/**
 * The registry of this computer's workspaces: `<Personal's dataDir>/workspaces.json`,
 * `{ v: 1, current, items: [...] }`. Personal is always there (`personal`), even before the file exists: it is today's
 * data, and nothing is written until a workspace is made, switched to or changed. One process owns the file (the
 * desktop app's main process), so the registry is read once and written through, atomically.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { PERSONAL_MARK, type Mark } from './marks';

export const PERSONAL_ID = 'personal';
/** Personal's name as stored; the window shows its own word for it (`labib.workspaces.personal`) */
export const PERSONAL_NAME = 'Personal';

export type WorkspaceKind = 'local' | 'team';
export type WorkspaceState = 'active' | 'archived';

export interface WorkspaceItem {
  id: string;
  name: string;
  /** `local`: a data set on this computer; `team`: a team's cloud computer (2C fills these in) */
  kind: WorkspaceKind;
  mark: Mark;
  state: WorkspaceState;
  createdAt: number;
  /** the last chat or bot activity in it; absent: never used */
  usedAt?: number;
  archivedAt?: number;
  /** its notifications are silenced */
  muted?: boolean;
  /** a local workspace other than Personal: its bots' folder under `Labib Workspaces/`, fixed when it is made */
  folder?: string;
  /** a team workspace: whatever 2C keeps to reach it (the team's id); never read here */
  team?: Record<string, unknown>;
}

export interface RegistryFile { v: 1; current: string; items: WorkspaceItem[] }

/** what the registry's rules refuse with: the host turns these into the gateway's errors */
export class WorkspaceError extends Error {
  constructor(public code: 'not_found' | 'forbidden' | 'mark_taken' | 'invalid' | 'busy' | 'plan_required' | 'unavailable' | 'archived', message: string, public data?: unknown) {
    super(message);
    this.name = 'WorkspaceError';
  }
}

const ID_RE = /^(personal|w[a-z0-9]{6,32})$/;
/** whether a string can be a workspace's id (ids name folders: nothing else gets near a path) */
export const validId = (id: string): boolean => ID_RE.test(id);

export function newWorkspaceId(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return `w${[...randomBytes(10)].map((b) => alphabet[b % alphabet.length]).join('')}`;
}

export function personalItem(createdAt: number): WorkspaceItem {
  return { id: PERSONAL_ID, name: PERSONAL_NAME, kind: 'local', mark: { ...PERSONAL_MARK }, state: 'active', createdAt };
}

function sane(raw: unknown): WorkspaceItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const mark = r.mark as Record<string, unknown> | undefined;
  if (typeof r.id !== 'string' || !validId(r.id) || typeof r.name !== 'string' || !mark || typeof mark.colour !== 'number' || typeof mark.pattern !== 'number') return null;
  return {
    id: r.id, name: r.name, kind: r.kind === 'team' ? 'team' : 'local',
    mark: { colour: mark.colour, pattern: mark.pattern, ...(typeof mark.logo === 'string' ? { logo: mark.logo } : {}) },
    state: r.state === 'archived' ? 'archived' : 'active',
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : 0,
    ...(typeof r.usedAt === 'number' ? { usedAt: r.usedAt } : {}),
    ...(typeof r.archivedAt === 'number' ? { archivedAt: r.archivedAt } : {}),
    ...(r.muted === true ? { muted: true } : {}),
    ...(typeof r.folder === 'string' && r.folder ? { folder: r.folder } : {}),
    ...(r.team && typeof r.team === 'object' ? { team: r.team as Record<string, unknown> } : {}),
  };
}

export class Registry {
  private data: RegistryFile;

  constructor(readonly file: string, private now: () => number = Date.now) {
    this.data = this.load();
  }

  private load(): RegistryFile {
    let raw: unknown = null;
    if (existsSync(this.file)) {
      try { raw = JSON.parse(readFileSync(this.file, 'utf8')); } catch {
        // unreadable: kept aside (the folders it listed are still on disk), and the registry starts again from Personal
        try { renameSync(this.file, `${this.file}.unreadable-${this.now()}`); } catch { /* left as is */ }
      }
    }
    const r = (raw && typeof raw === 'object' ? raw : {}) as { current?: unknown; items?: unknown };
    const items = (Array.isArray(r.items) ? r.items : []).flatMap((i) => { const s = sane(i); return s ? [s] : []; });
    const seen = new Set<string>();
    const unique = items.filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true)));
    if (!unique.some((i) => i.id === PERSONAL_ID)) unique.unshift(personalItem(this.now()));
    const current = typeof r.current === 'string' && unique.some((i) => i.id === r.current) ? r.current : PERSONAL_ID;
    return { v: 1, current, items: unique };
  }

  private save(): void {
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(this.data, null, 2)}\n`, { mode: 0o600 });
    try { renameSync(tmp, this.file); } catch (e) { rmSync(tmp, { force: true }); throw e; }
  }

  /** the id of the workspace the computer serves */
  get current(): string { return this.data.current; }

  items(): WorkspaceItem[] { return this.data.items.map((i) => ({ ...i, mark: { ...i.mark } })); }

  get(id: string): WorkspaceItem | undefined {
    const i = this.data.items.find((x) => x.id === id);
    return i ? { ...i, mark: { ...i.mark } } : undefined;
  }

  require(id: string): WorkspaceItem {
    const i = this.get(id);
    if (!i) throw new WorkspaceError('not_found', `Workspace not found: ${id}`);
    return i;
  }

  setCurrent(id: string): void {
    this.require(id);
    if (this.data.current === id) return;
    this.data.current = id;
    this.save();
  }

  add(item: WorkspaceItem): WorkspaceItem {
    if (!validId(item.id)) throw new WorkspaceError('invalid', 'That isn’t a workspace id.');
    if (this.data.items.some((i) => i.id === item.id)) throw new WorkspaceError('invalid', `Workspace ${item.id} already exists.`);
    this.data.items.push({ ...item, mark: { ...item.mark } });
    this.save();
    return this.require(item.id);
  }

  /** changes an item's fields; `undefined` in the patch removes that field */
  patch(id: string, patch: Partial<Omit<WorkspaceItem, 'id'>>): WorkspaceItem {
    const at = this.data.items.findIndex((i) => i.id === id);
    if (at < 0) throw new WorkspaceError('not_found', `Workspace not found: ${id}`);
    const next = { ...this.data.items[at]!, ...patch } as WorkspaceItem;
    for (const [k, v] of Object.entries(patch)) if (v === undefined) delete (next as unknown as Record<string, unknown>)[k];
    this.data.items[at] = next;
    this.save();
    return this.require(id);
  }

  remove(id: string): void {
    if (id === PERSONAL_ID) throw new WorkspaceError('forbidden', 'Personal can’t be deleted.');
    const before = this.data.items.length;
    this.data.items = this.data.items.filter((i) => i.id !== id);
    if (this.data.items.length === before) return;
    if (this.data.current === id) this.data.current = PERSONAL_ID;
    this.save();
  }
}
