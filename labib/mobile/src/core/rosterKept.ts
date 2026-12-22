/**
 * The agents as this phone last saw them on each computer, kept after the app is closed (the owner asked for it,
 * 2026-12-22): Home shows them at once at the next launch, dimmed, while the computer wakes and answers, instead of an
 * empty screen. Only what the lists draw is kept: names, faces, roles, the last line of a chat and when it was. No
 * instructions, no messages. What was running or waiting then is not kept: nobody knows it now.
 *
 * In the phone's secure store, in pieces and per computer, as My tasks are (tasksKept.ts), and gone with them: when the
 * phone unpairs, forgets the computer or was removed there. Pure but for the store it is handed.
 */
import { BotSchema, GroupSchema, ThreadSchema, currentChat, shownPreview, stripMarkdown, type Bot, type Group, type Thread } from '@appubot/protocol';
import type { Data } from './store';
import { TASKS_KEPT_PIECE, TASKS_KEPT_PIECES_MAX, ascii, cutPieces, keeper, keptKey, unpackPieces, type Keeper, type KeptStore } from './tasksKept';

export interface KeptRoster {
  bots: Bot[];
  threads: Thread[];
  groups: Group[];
  managerId?: string;
}

/** a chat's last line is one row on the screen: this many characters of it */
export const PREVIEW_KEPT = 90;
export const keptRosterKey = (computerId: string, part: 'head' | number): string => keptKey('labib.roster.v1', computerId, part);

const line = (s: string): string => stripMarkdown(shownPreview(s)).replace(/\s+/g, ' ').trim().slice(0, PREVIEW_KEPT);

/** What the lists draw of a computer's agents: each with the chat a tap opens and the one its last line comes from. */
export function rosterToKeep(d: Pick<Data, 'bots' | 'threads' | 'groups' | 'system'>): KeptRoster {
  const threads = d.bots.flatMap((b) => {
    const own = d.threads.filter((t) => t.botId === b.id && t.source !== 'group');
    let latest: Thread | undefined;
    for (const t of own) if (shownPreview(t.lastMessagePreview) && (!latest || t.updatedAt > latest.updatedAt)) latest = t;
    return [...new Set([currentChat(own, b.id), latest])].filter((t): t is Thread => !!t);
  });
  return {
    bots: d.bots.map((b): Bot => ({
      id: b.id, slug: b.slug, name: b.name, emoji: b.emoji, color: b.color, shape: b.shape, job: b.job.slice(0, 120), instructions: '', providerId: b.providerId,
      ...(b.modeId ? { modeId: b.modeId } : {}), effort: b.effort, fast: b.fast, workspace: '', computerUse: b.computerUse, autoApprove: b.autoApprove, appsOff: [], pinned: b.pinned,
      ...(b.order !== undefined ? { order: b.order } : {}), chief: b.chief, ...(b.avatarStyle ? { avatarStyle: b.avatarStyle } : {}), ...(b.role ? { role: b.role } : {}),
      createdAt: b.createdAt, updatedAt: b.updatedAt,
    })),
    threads: threads.map((t): Thread => ({
      id: t.id, botId: t.botId, title: '', providerId: t.providerId, cwd: '', status: 'idle', modes: [], models: [], efforts: [], fastAvailable: false, fast: false, commands: [], source: t.source,
      ...(t.voice ? { voice: true } : {}), ...(t.workflow ? { workflow: t.workflow } : {}), lastMessagePreview: line(t.lastMessagePreview),
      createdAt: t.createdAt, updatedAt: t.updatedAt, ...(t.lastActiveAt !== undefined ? { lastActiveAt: t.lastActiveAt } : {}),
    })),
    groups: d.groups.map((g): Group => ({
      id: g.id, name: g.name, botIds: g.botIds, ...(g.pinned ? { pinned: true } : {}), ...(g.role ? { role: g.role } : {}), lastMessagePreview: '', working: [], workingIn: {}, chats: [],
      createdAt: g.createdAt, updatedAt: g.updatedAt, ...(g.lastActiveAt !== undefined ? { lastActiveAt: g.lastActiveAt } : {}),
    })),
    ...(d.system?.officeManagerId ? { managerId: d.system.officeManagerId } : {}),
  };
}

/** In pieces for the secure store. Too much for it: the last lines go first, then the agents at the end of the list. */
export function packRoster(kept: KeptRoster): string[] {
  const budget = TASKS_KEPT_PIECE * TASKS_KEPT_PIECES_MAX;
  let r = kept;
  let text = ascii(JSON.stringify(r));
  if (text.length > budget) {
    r = { ...r, threads: r.threads.map((t) => ({ ...t, lastMessagePreview: '' })) };
    text = ascii(JSON.stringify(r));
  }
  while (text.length > budget && r.bots.length) {
    const bots = r.bots.slice(0, Math.floor(r.bots.length * 0.8));
    const ids = new Set(bots.map((b) => b.id));
    r = { ...r, bots, threads: r.threads.filter((t) => ids.has(t.botId)) };
    text = ascii(JSON.stringify(r));
  }
  return cutPieces(text.length > budget ? ascii(JSON.stringify({ bots: [], threads: [], groups: [] })) : text);
}

const readAll = <T>(raw: unknown, schema: { safeParse(x: unknown): { success: true; data: unknown } | { success: false } }): T[] =>
  (Array.isArray(raw) ? raw : []).flatMap((x) => { const r = schema.safeParse(x); return r.success ? [r.data as T] : []; });

/** Back from its pieces; what doesn't read is left out, and no agent at all is nothing kept. */
export function unpackRoster(head: string | null, pieces: readonly (string | null)[]): KeptRoster | null {
  const raw = unpackPieces(head, pieces) as Partial<Record<keyof KeptRoster, unknown>> | null;
  if (!raw || typeof raw !== 'object') return null;
  const bots = readAll<Bot>(raw.bots, BotSchema);
  if (!bots.length) return null;
  return {
    bots, threads: readAll<Thread>(raw.threads, ThreadSchema), groups: readAll<Group>(raw.groups, GroupSchema),
    ...(typeof raw.managerId === 'string' ? { managerId: raw.managerId } : {}),
  };
}

export const rosterKeeper = (store: KeptStore): Keeper<KeptRoster> => keeper(store, keptRosterKey, packRoster, unpackRoster);

/** What the lists draw now: what the computer said, or until it has, what was kept of it. */
export type ShownRoster = Pick<Data, 'bots' | 'threads' | 'groups'>;
export const shownRoster = (m: { data: Data; kept: KeptRoster | null }): ShownRoster => (m.data.hydrated || !m.kept ? m.data : m.kept);
export const shownManager = (m: { data: Data; kept: KeptRoster | null }): string | undefined =>
  m.data.hydrated || !m.kept ? m.data.system?.officeManagerId : m.kept.managerId;
/** there are agents to draw (or it is known that there are none) */
export const hasRoster = (m: { data: Data; kept: KeptRoster | null }): boolean => m.data.hydrated || !!m.kept;
