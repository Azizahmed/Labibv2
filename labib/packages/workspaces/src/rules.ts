/**
 * Deleting, archiving and purging (BACKLOG §2 decision 10, confirmed 2026-11-30):
 * - Personal can't be deleted;
 * - a workspace never used (no chat and no bot activity, ever) is deleted at once, folders and entry;
 * - a used one is archived: hidden from switching, restorable;
 * - an archive older than six months with no use since is purged (on start-up and once a day).
 */
import { PERSONAL_ID, type WorkspaceItem } from './registry';

/** how often the purge looks again while the app runs */
export const PURGE_EVERY_MS = 24 * 60 * 60_000;

/** the moment six calendar months after `t` */
export function sixMonthsAfter(t: number): number {
  const d = new Date(t);
  const day = d.getDate();
  d.setMonth(d.getMonth() + 6);
  // 31 August + 6 months is 3 March by setMonth's arithmetic: the last day of February instead
  if (d.getDate() !== day) d.setDate(0);
  return d.getTime();
}

export const wasUsed = (item: Pick<WorkspaceItem, 'usedAt'>): boolean => item.usedAt !== undefined;

/** what `workspaces.delete` does to this item */
export function deleteOutcome(item: Pick<WorkspaceItem, 'id' | 'usedAt' | 'state'>): 'forbidden' | 'deleted' | 'archived' {
  if (item.id === PERSONAL_ID) return 'forbidden';
  return wasUsed(item) || item.state === 'archived' ? 'archived' : 'deleted';
}

/** an archive past its six months, unused since it was archived (never Personal, never the current one) */
export function purgeDue(item: WorkspaceItem, now: number, current: string): boolean {
  if (item.id === PERSONAL_ID || item.id === current || item.state !== 'archived' || item.archivedAt === undefined) return false;
  if (item.usedAt !== undefined && item.usedAt > item.archivedAt) return false;
  return now >= sixMonthsAfter(item.archivedAt);
}
