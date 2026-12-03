/**
 * Notes on the phone (the Tasks tab's Notes side): the list as the computer keeps it (`notes.*`, labib/packages/notes),
 * read only once the person first opens Notes, and the open note's text with the `updatedAt` it was read at, so a save
 * from a stale copy is refused by the computer instead of writing over another screen's. Pure: the model
 * (platform/app.ts) holds them, the screens draw them.
 */
import type { Note, NoteSummary } from '@appubot/protocol';
import { summaryOf } from '@labib/notes';

export interface PhoneNotes {
  items: NoteSummary[];
  /** the person turned to Notes: from then on the list follows the computer (its changes, a reconnect) */
  opened: boolean;
  /** the list was read at least once */
  loaded: boolean;
  /** the computer has no Notes (an older Labib) */
  unavailable: boolean;
  /** the search on screen */
  query: string;
}
export const emptyNotes = (): PhoneNotes => ({ items: [], opened: false, loaded: false, unavailable: false, query: '' });

/** the list with this note as the computer now has it: pinned first, then the latest change first */
export function withNote(items: readonly NoteSummary[], n: Note): NoteSummary[] {
  const next = [summaryOf(n), ...items.filter((x) => x.id !== n.id)];
  return next.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
}

/** a note's title in the list: its own, or the first words, or the word for none */
export const noteTitle = (n: Pick<NoteSummary, 'title' | 'preview'>, untitled: string): string => n.title || n.preview.slice(0, 60) || untitled;

/** what a save answers: written, refused because another screen saved first (its newer note), or failed */
export type NoteSave = { ok: true; note: Note } | { ok: false; conflict: Note } | { ok: false; conflict?: undefined };
