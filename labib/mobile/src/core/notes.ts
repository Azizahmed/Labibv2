/**
 * Notes on the phone (the Tasks tab's Notes side): the list as the computer keeps it (`notes.*`, labib/packages/notes),
 * read only once the person first opens Notes, and the open note's text with the `updatedAt` it was read at, so a save
 * from a stale copy is refused by the computer instead of writing over another screen's. Pure: the model
 * (platform/app.ts) holds them, the screens draw them.
 */
import type { Note, NoteSummary, Task } from '@appubot/protocol';
import { markSent, readChecklistLine, summaryOf } from '@labib/notes';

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

/** what Send to Tasks answers: sent (and the note as now saved, with its In Tasks mark), already sent, or failed */
export type LineSend = { ok: true; note: Note } | { ok: false; reason: 'sent' | 'failed' | 'unmarked'; note?: Note };

/**
 * Send to Tasks from the phone: checklist line `line` of the note made into a task of the person's (`add`, the
 * computer's `tasks.add` with the note's id), then the line marked `<!-- task:<id> -->` and saved from the copy read
 * (`save` with its `updatedAt`). When another screen saved first, the mark goes into the newer note, on the same item.
 * A line already sent is never sent again.
 */
export async function sendLine(
  note: Note,
  line: number,
  io: { add: (title: string, done: boolean) => Promise<Task | null>; save: (body: string, base: number) => Promise<NoteSave> },
): Promise<LineSend> {
  const item = readChecklistLine(note.body.split('\n')[line] ?? '', line);
  if (!item || !item.title) return { ok: false, reason: 'failed' };
  if (item.taskId) return { ok: false, reason: 'sent' };
  const task = await io.add(item.title, item.done);
  if (!task) return { ok: false, reason: 'failed' };
  let cur = note;
  for (let tries = 0; tries < 3; tries++) {
    const body = markSent(cur.body, line, item.title, task.id);
    if (body === null) return { ok: false, reason: 'unmarked', note: cur };
    const r = await io.save(body, cur.updatedAt);
    if (r.ok) return { ok: true, note: r.note };
    if (!r.conflict) break;
    cur = r.conflict;
  }
  return { ok: false, reason: 'unmarked', note: cur };
}
