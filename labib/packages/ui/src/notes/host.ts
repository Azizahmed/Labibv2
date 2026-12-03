/**
 * What Notes takes from the window (apps/desktop's `features/tasks/TasksHost.tsx`), and the small store its list and
 * editor share. The computer on screen is the notes' server: every read and write is a `notes.*` call to it, and
 * `notes.changed` keeps every screen in step. Nothing is read until the Notes tab is first opened.
 *
 * Saving: an edit is shown at once and written ~0.7 s after the typing stops (and on leaving the note), carrying the
 * `updatedAt` the edit started from (`base`). A note another screen saved first is refused with `conflict`: the
 * editor reads the newer text and says so, and nothing is written over.
 */
import { useSyncExternalStore } from 'react';
import type { Bot, MethodName, MethodParams, MethodResult, Note, NotePatch, NoteSummary, Task } from '@appubot/protocol';
import { markSent } from '@labib/notes';

export type NotesMethod = Extract<MethodName, `notes.${string}`>;

export interface NotesBridge {
  /** a call to the computer on screen; it throws the computer's refusal (`code`) */
  call<M extends NotesMethod>(method: M, params: MethodParams<M>): Promise<MethodResult<M>>;
  /** the window's bots: Ask AI's choice, and the name on a bot's note */
  useBots(): readonly Bot[];
  /** a notice; `action` is a button on it (Send to Tasks' Open the task) */
  toast(title: string, level?: 'success' | 'error' | 'info', action?: { label: string; onClick: () => void }): void;
  confirm(o: { title: string; body: string; confirmLabel: string; danger?: boolean; onConfirm: () => void | Promise<void> }): void;
  /** a file the person added, kept on the computer (the gateway's upload): its `/files/<id>` address */
  upload(file: File): Promise<{ url: string; name: string; mimeType: string }>;
  /** the address a picture of the note is drawn from */
  fileUrl(src: string): string;
  /** a link of the note: a web address in the browser, one of the computer's files in its own app */
  openLink(href: string): void;
  /** Ask AI: the bot's chat opens with `text` waiting in its composer for the person's question */
  askBot(botId: string, text: string): void;
  /** Send to Tasks: a task of the person's on the computer on screen (`tasks.add`, as My tasks adds one); throws its refusal */
  addTask(input: MethodParams<'tasks.add'>): Promise<Task>;
}

/** what the list shows: every note, the pinned ones, or one tag's */
export type NotesFilter = { kind: 'all' } | { kind: 'pinned' } | { kind: 'tag'; tag: string };
export type SaveState = 'idle' | 'saving' | 'saved' | 'failed';

export interface NotesUi {
  items: NoteSummary[];
  tags: string[];
  /** the list was read at least once */
  loaded: boolean;
  /** the computer has no Notes (an older Labib) */
  unavailable: boolean;
  query: string;
  filter: NotesFilter;
  selected: string | null;
  /** the open note as the computer last gave it (or as this screen last saved it) */
  open: Note | null;
  /** changes when the editor must read `open.body` again */
  docKey: string;
  save: SaveState;
}

const initial = (): NotesUi => ({
  items: [], tags: [], loaded: false, unavailable: false, query: '', filter: { kind: 'all' }, selected: null, open: null, docKey: '', save: 'idle',
});
let state: NotesUi = initial();
const listeners = new Set<() => void>();

export function setNotesUi(patch: Partial<NotesUi>): void {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}
export const notesUi = (): NotesUi => state;
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export function useNotesUi<T>(pick: (s: NotesUi) => T): T {
  return useSyncExternalStore(subscribe, () => pick(state), () => pick(state));
}

/** the bridge Notes was opened with: `notes.changed` reaches only a screen that opened the tab */
let bridgeNow: NotesBridge | null = null;
let reading: Promise<void> | null = null;
let again = false;
/** words for the toasts, given by the page (the store has no `t()` of its own) */
let words = { saveFailed: 'Couldn’t save the note', changedElsewhere: 'This note changed on another device; its newer text is shown.' };
export function setNotesWords(w: typeof words): void { words = w; }

const isGone = (e: unknown) => (e as { code?: string })?.code === 'not_found';
const notThere = (e: unknown) => ['unavailable', 'method_not_found'].includes((e as { code?: string })?.code ?? '');

/** reads the list again from the computer on screen, with the search and the tag on screen */
export function reloadNotes(bridge: NotesBridge | null = bridgeNow): Promise<void> {
  if (!bridge) return Promise.resolve();
  bridgeNow = bridge;
  if (reading) { again = true; return reading; }
  const { query, filter } = state;
  reading = bridge.call('notes.list', { ...(query.trim() ? { query: query.trim() } : {}), ...(filter.kind === 'tag' ? { tag: filter.tag } : {}) }).then(
    (r) => setNotesUi({ items: r.items, tags: r.tags, loaded: true, unavailable: false }),
    (e) => setNotesUi({ loaded: true, ...(notThere(e) ? { unavailable: true, items: [], tags: [] } : {}) }),
  ).finally(() => {
    reading = null;
    if (again) { again = false; void reloadNotes(bridge); }
  });
  return reading;
}

/** the list as shown: the pinned filter is the window's own */
export const shownNotes = (s: Pick<NotesUi, 'items' | 'filter'>): NoteSummary[] => (s.filter.kind === 'pinned' ? s.items.filter((n) => n.pinned) : s.items);

/* ------------------------------------------------------------------ saving */

let draft: { id: string; patch: NotePatch } | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let saving: Promise<void> | null = null;
export const SAVE_DELAY_MS = 700;

/** an edit of the open note: shown at once, written once the typing stops */
export function editNote(patch: NotePatch, bridge: NotesBridge | null = bridgeNow): void {
  const open = state.open;
  if (!open || !bridge) return;
  draft = draft && draft.id === open.id ? { id: open.id, patch: { ...draft.patch, ...patch } } : { id: open.id, patch };
  const shown = { ...open, ...(patch.title !== undefined ? { title: patch.title } : {}), ...(patch.body !== undefined ? { body: patch.body } : {}), ...(patch.tags ? { tags: patch.tags } : {}) };
  setNotesUi({ open: shown, save: 'saving', items: state.items.map((n) => (n.id === open.id && patch.title !== undefined ? { ...n, title: patch.title } : n)) });
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { void flushNote(bridge); }, SAVE_DELAY_MS);
}

/** writes what is waiting now (leaving a note, closing the tab) */
export function flushNote(bridge: NotesBridge | null = bridgeNow): Promise<void> {
  if (timer) { clearTimeout(timer); timer = null; }
  if (saving) return saving.then(() => flushNote(bridge));
  if (!draft || !bridge) return Promise.resolve();
  const { id, patch } = draft;
  draft = null;
  const base = baseOf(id);
  saving = bridge.call('notes.update', { id, patch, ...(base !== undefined ? { base } : {}) }).then(
    (n) => {
      bases.set(id, n.updatedAt);
      if (state.open?.id === id) setNotesUi({ open: { ...n, ...(draft?.id === id ? pendingView(n) : {}) }, save: draft ? 'saving' : 'saved' });
      setNotesUi({ items: state.items.map((x) => (x.id === id ? { ...x, title: n.title, tags: n.tags, updatedAt: n.updatedAt } : x)) });
    },
    async (e: { code?: string }) => {
      if (e?.code === 'conflict') {
        // another screen saved first: its text wins, and the person is told (what was typed here since is dropped)
        if (draft?.id === id) draft = null;
        await readOpen(bridge, id, true);
        bridge.toast(words.changedElsewhere, 'info');
        setNotesUi({ save: 'idle' });
        return;
      }
      if (isGone(e)) { closeGone(id); return; }
      // kept to try again with the next edit
      draft = draft && draft.id === id ? { id, patch: { ...patch, ...draft.patch } } : { id, patch };
      setNotesUi({ save: 'failed' });
      bridge.toast(words.saveFailed, 'error');
    },
  ).finally(() => { saving = null; });
  return saving;
}

/** the edits still waiting, laid over a note the computer gave */
const pendingView = (n: Note): Partial<Note> => (draft ? { ...(draft.patch.title !== undefined ? { title: draft.patch.title } : {}), ...(draft.patch.body !== undefined ? { body: draft.patch.body } : {}) } : n);

/** the `updatedAt` each note's next write starts from */
const bases = new Map<string, number>();
const baseOf = (id: string): number | undefined => bases.get(id);

function closeGone(id: string): void {
  if (state.selected === id) setNotesUi({ selected: null, open: null, save: 'idle' });
  setNotesUi({ items: state.items.filter((n) => n.id !== id) });
}

/** reads the open note from the computer; `force`: into the editor even when its text looks the same */
async function readOpen(bridge: NotesBridge, id: string, force = false): Promise<void> {
  try {
    const n = await bridge.call('notes.get', { id });
    if (state.selected !== id) return;
    const before = state.open;
    bases.set(id, n.updatedAt);
    const changed = force || !before || before.id !== id || before.body !== n.body;
    setNotesUi({ open: n, ...(changed ? { docKey: `${id}:${n.updatedAt}:${Date.now()}` } : {}) });
  } catch (e) {
    if (isGone(e)) closeGone(id);
  }
}

/* ------------------------------------------------------------------ the person's actions */

export async function selectNote(bridge: NotesBridge, id: string | null): Promise<void> {
  if (id === state.selected) return;
  await flushNote(bridge);
  setNotesUi({ selected: id, open: null, save: 'idle' });
  if (id) await readOpen(bridge, id, true);
}

export async function newNote(bridge: NotesBridge, failed: string): Promise<Note | null> {
  await flushNote(bridge);
  try {
    const f = state.filter;
    const n = await bridge.call('notes.add', { title: '', body: '', ...(f.kind === 'tag' ? { tags: [f.tag] } : {}), ...(f.kind === 'pinned' ? { pinned: true } : {}) });
    bases.set(n.id, n.updatedAt);
    const { body: _b, ...rest } = n;
    setNotesUi({ items: [{ ...rest, preview: '' }, ...state.items.filter((x) => x.id !== n.id)], selected: n.id, open: n, docKey: `${n.id}:new`, save: 'idle', query: '' });
    return n;
  } catch {
    bridge.toast(failed, 'error');
    return null;
  }
}

/** pin, share and tags: written at once (they aren't typing) */
export async function setNoteFlags(bridge: NotesBridge, id: string, patch: Pick<NotePatch, 'pinned' | 'shared' | 'tags'>, failed: string): Promise<void> {
  await flushNote(bridge);
  try {
    const n = await bridge.call('notes.update', { id, patch });
    bases.set(id, n.updatedAt);
    if (state.open?.id === id) setNotesUi({ open: n });
    void reloadNotes(bridge);
  } catch (e) {
    if ((e as { code?: string })?.code === 'conflict') { await readOpen(bridge, id, true); return; }
    bridge.toast(failed, 'error');
  }
}

export async function removeNote(bridge: NotesBridge, id: string, failed: string): Promise<void> {
  if (draft?.id === id) draft = null;
  try {
    await bridge.call('notes.remove', { id });
    closeGone(id);
    void reloadNotes(bridge);
  } catch {
    bridge.toast(failed, 'error');
  }
}

/** a task's link back to its note: that note opened (on the Notes tab); false when it is gone or not this person's */
export async function showNote(bridge: NotesBridge, id: string): Promise<boolean> {
  await selectNote(bridge, id);
  return state.selected === id && state.open?.id === id;
}

/**
 * Send to Tasks finished after the person left the note: the mark is written into the note as the computer keeps it,
 * from the copy just read (`base`), so nothing typed elsewhere is written over.
 */
export async function markSentLater(bridge: NotesBridge, noteId: string, index: number, title: string, taskId: string): Promise<void> {
  await flushNote(bridge);
  const n = await bridge.call('notes.get', { id: noteId });
  const body = markSent(n.body, index, title, taskId);
  if (body === null) return;
  const saved = await bridge.call('notes.update', { id: noteId, patch: { body }, base: n.updatedAt });
  bases.set(noteId, saved.updatedAt);
  if (state.open?.id === noteId && !draft) setNotesUi({ open: saved, docKey: `${noteId}:${saved.updatedAt}` });
}

export function setNotesQuery(query: string): void { setNotesUi({ query }); }
export function setNotesFilter(filter: NotesFilter): void { setNotesUi({ filter }); void reloadNotes(); }

/**
 * `notes.changed` from the computer on screen (lib/events.ts): the list is read again, and the open note too when it
 * is the one that changed and nothing typed here is waiting. A screen that never opened Notes reads nothing.
 */
export function notesChanged(p: { id?: string } = {}): void {
  const bridge = bridgeNow;
  if (!bridge) return;
  void reloadNotes(bridge);
  const id = state.selected;
  if (id && (!p.id || p.id === id) && !draft && !saving) {
    void bridge.call('notes.get', { id }).then((n) => {
      if (state.selected !== id || draft || saving) return;
      if (state.open && n.updatedAt === state.open.updatedAt) return;
      bases.set(id, n.updatedAt);
      setNotesUi({ open: n, ...(state.open?.body !== n.body ? { docKey: `${id}:${n.updatedAt}` } : {}) });
    }, (e) => { if (isGone(e)) closeGone(id); });
  }
}

/** the computer on screen changed (a reconnect, a switch of computer): what was read belongs to the other one */
export function notesComputerChanged(): void {
  if (!bridgeNow) return;
  void flushNote(bridgeNow).finally(() => {
    setNotesUi({ selected: null, open: null, save: 'idle' });
    void reloadNotes(bridgeNow);
  });
}

/** for tests: start again */
export function resetNotesUi(patch: Partial<NotesUi> = {}): void {
  state = { ...initial(), ...patch };
  bridgeNow = null;
  reading = null;
  draft = null;
  saving = null;
  bases.clear();
  if (timer) { clearTimeout(timer); timer = null; }
  for (const l of listeners) l();
}
