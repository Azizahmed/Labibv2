/**
 * The Office manager belongs to the person, not to a workspace (BACKLOG §2, decision 8; contract 2E). One core runs at a
 * time, on the workspace the computer has open; the manager reads the others from their files, read only, and acts
 * only in the open one. What it needs of the workspaces is this view, given by the app (`@labib/workspaces`'
 * `officeWorkspacesOf`, through `@labib/wiring/main`); without one (the tests of a single core, the headless computer)
 * there is one data set and nothing else to see.
 *
 * `fileView` reads a workspace that isn't open: its bots, threads, rooms, routines and settings, straight from its
 * JSON files, never writing (no `Store`: that one renames an unreadable file and makes folders).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BotSchema, GroupSchema, MessageSchema, RoutineSchema, SettingsSchema, ThreadSchema, type Bot, type Group, type Message, type PermissionRequest, type Routine, type Settings, type Thread } from '@appubot/protocol';

export interface OfficeWorkspaceItem {
  id: string;
  name: string;
  /** `local`: a data set on this computer; `team`: a team's cloud computer, which this computer can't read */
  kind: 'local' | 'team';
  archived: boolean;
  /** the one the computer has open */
  current: boolean;
}

export interface OfficeWorkspaces {
  /** every workspace on this computer, the open one marked */
  list(): OfficeWorkspaceItem[];
  /** a local workspace's data folder, to read from (never written); none for a team's */
  dataDir(id: string): string | undefined;
  /** where the manager's own folder goes: Personal's bots folder, which deleting a workspace never reaches */
  home(): string;
  /** the person agreed on a card: the computer moves to workspace `id` once nothing is running */
  open(id: string): void;
}

/** Looks a workspace up by id or name (an exact name first, then a prefix), as `findBot` looks up a bot. */
export function findWorkspace(ws: OfficeWorkspaces | undefined, ref: string): OfficeWorkspaceItem {
  const all = ws?.list() ?? [];
  const q = ref.trim().toLowerCase();
  const item = all.find((w) => w.id === ref.trim()) ?? all.find((w) => w.name.toLowerCase() === q) ?? all.find((w) => w.name.toLowerCase().startsWith(q));
  if (!item) {
    const names = all.map((w) => `"${w.name}"`).join(', ');
    throw new Error(all.length ? `No workspace "${ref}". The workspaces are ${names}.` : 'This Labib has one workspace only.');
  }
  return item;
}

export const currentWorkspace = (ws: OfficeWorkspaces | undefined): OfficeWorkspaceItem | undefined => ws?.list().find((w) => w.current);

/** What the manager reads of a workspace: the open one's services, or another one's files. */
export interface ReadView {
  settings: { get(): Settings };
  bots: { list(): Bot[]; get(id: string): Bot | undefined };
  threads: {
    list(o?: { botId?: string; limit?: number }): Thread[];
    get(id: string): Thread | undefined;
    messages(id: string, o?: { before?: number; limit?: number }): Message[];
    findMessage(threadId: string, messageId: string): Message | undefined;
  };
  chat: { listPermissions(): PermissionRequest[] };
  groups: { list(): Group[] };
  routines: { list(): Routine[] };
}

function readJson(file: string): unknown {
  if (!existsSync(file)) return undefined;
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return undefined; }
}

function parsed<T>(raw: unknown, schema: { safeParse(v: unknown): { success: true; data: T } | { success: false } }): T[] {
  return (Array.isArray(raw) ? raw : []).flatMap((v) => { const p = schema.safeParse(v); return p.success ? [p.data] : []; });
}

const byOrder = (a: Message, b: Message): number => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** A workspace's bots, from its `bots.json` (read only). */
export const botsIn = (dataDir: string): Bot[] => parsed<Bot>(readJson(join(dataDir, 'bots.json')), BotSchema);

/**
 * A workspace that isn't open, read from its files. Nothing runs there, so nothing is running or asking for a
 * permission; a question card left unanswered is still there to read. A long thread's archived chunks aren't read:
 * its recent messages (a thread file keeps hundreds) are.
 */
export function fileView(dataDir: string): ReadView {
  const bots = botsIn(dataDir);
  const threads = parsed<Thread>(readJson(join(dataDir, 'threads.json')), ThreadSchema)
    .map((t) => (t.status === 'running' ? { ...t, status: 'idle' as const } : t));
  const groups = parsed<Group>(readJson(join(dataDir, 'groups.json')), GroupSchema).map((g) => ({ ...g, working: [] }));
  const routines = parsed<Routine>(readJson(join(dataDir, 'routines.json')), RoutineSchema);
  const settingsRaw = SettingsSchema.safeParse(readJson(join(dataDir, 'settings.json')) ?? {});
  const settings = settingsRaw.success ? settingsRaw.data : SettingsSchema.parse({});
  const cache = new Map<string, Message[]>();
  const all = (id: string): Message[] => {
    let m = cache.get(id);
    if (!m) {
      const file = readJson(join(dataDir, 'threads', `${id}.json`)) as { messages?: unknown } | undefined;
      m = parsed<Message>(file?.messages, MessageSchema).sort(byOrder);
      cache.set(id, m);
    }
    return m;
  };
  const known = (id: string): boolean => threads.some((t) => t.id === id);
  return {
    settings: { get: () => settings },
    bots: { list: () => bots, get: (id) => bots.find((b) => b.id === id) },
    threads: {
      list: (o = {}) => threads.filter((t) => !o.botId || t.botId === o.botId).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, o.limit ?? 100),
      get: (id) => threads.find((t) => t.id === id),
      // as the core's `threads.messages`: the newest `limit` older than `before`, oldest first
      messages: (id, o = {}) => {
        if (!known(id)) return [];
        const older = o.before === undefined ? all(id) : all(id).filter((m) => m.createdAt < o.before!);
        return older.slice(-(o.limit ?? 200));
      },
      findMessage: (threadId, messageId) => (known(threadId) ? all(threadId).find((m) => m.id === messageId) : undefined),
    },
    chat: { listPermissions: () => [] },
    groups: { list: () => groups },
    routines: { list: () => routines },
  };
}
