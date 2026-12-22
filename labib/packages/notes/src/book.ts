/**
 * The note book: every note of one workspace, and the only place they change. Pure (no files): the host (host.ts)
 * gives it what was on disk and keeps what it hands to `onChange`; the window's preview runs the same book in memory.
 */
import type { Note, NoteInput, NotePatch, NoteSummary } from '@appubot/protocol';
import { NOTE_BODY_MAX } from '@appubot/protocol';
import { canSee, checkChange, checkRemove, NoteError, type NoteViewer } from './rules';
import { cleanTags, firstImage, fold, matches, previewOf, terms } from './text';

export interface NoteBookOptions {
  now?: () => number;
  newId?: () => string;
  /** a note was made or changed (`note`), or removed (`note` null) */
  onChange?: (id: string, note: Note | null) => void;
}

/** where a bot's note came from: its chat */
export interface NoteFrom { threadId?: string }

let seq = 0;
const defaultId = (): string => `note_${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** a note as the list shows it */
export function summaryOf(n: Note): NoteSummary {
  const { body, ...rest } = n;
  const image = firstImage(body);
  return { ...rest, preview: previewOf(body), ...(image ? { image } : {}) };
}

export class NoteBook {
  private readonly items = new Map<string, Note>();
  private readonly now: () => number;
  private readonly newId: () => string;

  constructor(items: Note[] = [], private readonly o: NoteBookOptions = {}) {
    for (const n of items) this.items.set(n.id, n);
    this.now = o.now ?? Date.now;
    this.newId = o.newId ?? defaultId;
  }

  all(): Note[] { return [...this.items.values()]; }

  get(id: string, v: NoteViewer): Note {
    const n = this.items.get(id);
    if (!n || !canSee(n, v)) throw new NoteError('not_found', `No note ${id}.`);
    return n;
  }

  /**
   * The notes `v` may see, as the list shows them: pinned first, then the latest change first; with a search, the
   * ones whose title holds it come before the ones whose words do. `tags`: every tag on the notes `v` sees.
   */
  list(v: NoteViewer, o: { query?: string; tag?: string } = {}): { items: NoteSummary[]; tags: string[] } {
    const seen = this.all().filter((n) => canSee(n, v));
    const tagSet = new Map<string, string>();
    for (const n of seen) for (const t of n.tags) if (!tagSet.has(fold(t))) tagSet.set(fold(t), t);
    const words = terms(o.query ?? '');
    const tag = o.tag ? fold(o.tag) : null;
    const hits = seen.filter((n) => (!tag || n.tags.some((t) => fold(t) === tag)) && matches(n, words));
    const inTitle = (n: Note) => (words.length && words.every((w) => fold(n.title).includes(w)) ? 1 : 0);
    hits.sort((a, b) => Number(b.pinned) - Number(a.pinned) || inTitle(b) - inTitle(a) || b.updatedAt - a.updatedAt);
    return { items: hits.map(summaryOf), tags: [...tagSet.values()].sort((a, b) => a.localeCompare(b)) };
  }

  add(input: NoteInput, v: NoteViewer, from: NoteFrom = {}): Note {
    const now = this.now();
    const body = input.body ?? '';
    if (body.length > NOTE_BODY_MAX) throw new NoteError('invalid_params', 'The note is too long.');
    const note: Note = {
      id: this.newId(),
      title: (input.title ?? '').trim(),
      body,
      tags: cleanTags(input.tags ?? []),
      ...(v.member ? { owner: v.member } : {}),
      // a bot's note is the member's own: who sees it and where it sits stay the person's to choose
      shared: v.kind === 'person' ? !!input.shared : false,
      pinned: v.kind === 'person' ? !!input.pinned : false,
      source: v.kind === 'bot'
        ? { kind: 'bot', id: v.botId, ...(from.threadId ? { threadId: from.threadId } : {}) }
        : { kind: 'person', ...(v.member ? { id: v.member } : {}) },
      createdAt: now,
      updatedAt: now,
    };
    this.items.set(note.id, note);
    this.o.onChange?.(note.id, note);
    return note;
  }

  /**
   * `base`: the `updatedAt` the caller's edit starts from. A note changed since (another screen saved first) is refused
   * with `conflict` and stays as it is, so two screens never write over each other; the caller reads it again.
   */
  update(id: string, patch: NotePatch, v: NoteViewer, base?: number): Note {
    const before = this.items.get(id);
    if (!before) throw new NoteError('not_found', `No note ${id}.`);
    checkChange(before, patch, v);
    if (base !== undefined && base !== before.updatedAt) throw new NoteError('conflict', 'This note changed on another screen since it was opened. Read it again.');
    const next: Note = {
      ...before,
      ...(patch.title !== undefined ? { title: patch.title.trim() } : {}),
      ...(patch.body !== undefined ? { body: patch.body } : {}),
      ...(patch.tags !== undefined ? { tags: cleanTags(patch.tags) } : {}),
      ...(patch.shared !== undefined ? { shared: patch.shared } : {}),
      ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}),
    };
    const same = next.title === before.title && next.body === before.body && next.shared === before.shared && next.pinned === before.pinned && next.tags.join('\n') === before.tags.join('\n');
    if (same) return before;
    // pinning moves a note in the list without making it the latest change
    const words = next.title !== before.title || next.body !== before.body || next.tags.join('\n') !== before.tags.join('\n');
    const note = { ...next, updatedAt: words ? Math.max(this.now(), before.updatedAt + 1) : before.updatedAt };
    this.items.set(id, note);
    this.o.onChange?.(id, note);
    return note;
  }

  find(id: string): Note | undefined { return this.items.get(id); }

  /** What a note said on this copy, when another copy's words took its place at the same time: a note of its own beside it. */
  beside(id: string, body: string): Note | undefined {
    const n = this.items.get(id);
    if (!n) return undefined;
    const now = this.now();
    const { pinned: _p, ...rest } = n;
    const note: Note = { ...rest, id: this.newId(), title: `${n.title || previewOf(body).slice(0, 60)} (other copy)`.trim(), body, pinned: false, updatedAt: now };
    this.items.set(note.id, note);
    this.o.onChange?.(note.id, note);
    return note;
  }

  /** A note as another copy of Labib has it (none: it was removed there): no one's change here, so nobody is asked and nothing is told. */
  put(id: string, note: Note | undefined): void { if (note) this.items.set(id, note); else this.items.delete(id); }

  remove(id: string, v: NoteViewer): void {
    const n = this.items.get(id);
    if (!n) throw new NoteError('not_found', `No note ${id}.`);
    checkRemove(n, v);
    this.items.delete(id);
    this.o.onChange?.(id, null);
  }
}
