/**
 * Send to Tasks: a note's checklist line made into a task of the person's through `tasks.add` (the same book the
 * computer runs), once; the line then keeps an In Tasks mark in its Markdown, which survives the note being read
 * again; the task opens its note, and the mark opens the task. One way only: ticking either side leaves the other.
 */
import { readFileSync } from 'node:fs';
import { createElement as h, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { EditorSelection, EditorState, type TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import type { MethodName, MethodParams } from '@appubot/protocol';
import { readChecklistLine } from '@labib/notes';
import { installTranslations } from '../src/i18n';
import { TaskList, previewTaskHandlers, resetTasksUi, setTasksUi, showTask, tasksUi, type TasksBridge, type TasksKit } from '../src/tasks';
import { markSentLater, notesUi, previewNoteHandlers, reloadNotes, resetNotesUi, selectNote, showNote, type NotesBridge } from '../src/notes';
import { selectedLines, sendableLines, sendingField, sendLinesToTasks, type SendDeps } from '../src/notes/editor/send';
import { iconSvg, MIRRORED_ICONS } from '../src/notes/editor/icons';
import { Icon, sentNotice } from '../src/notes/View';
import { NOTES_AR, NOTES_EN } from '../src/notes/strings';

beforeAll(async () => {
  installTranslations();
  addTranslations(TRANSLATIONS);
  setLocale('ar');
  await vi.waitFor(() => expect(t('labib.notes.sendToTasks')).toBe('أرسل إلى المهام'));
  setLocale('en');
});
afterEach(() => { resetNotesUi(); resetTasksUi(); setLocale('en'); });

const KIT: TasksKit = {
  Tooltip: ({ children }: { children: ReactNode }) => h('span', null, children),
  Popover: ({ open, children }) => (open ? h('div', { role: 'dialog' }, children) : null),
  Menu: ({ trigger }) => h('span', null, trigger({ onClick: () => {}, 'aria-expanded': false, 'aria-haspopup': 'menu' })),
};
const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

/** the computer, as the preview runs it: the tasks book and the notes book, empty */
function computer() {
  const tasks = previewTaskHandlers({ ids: { appu: 'b_appu', ledger: 'b_ledger', office: 'b_office', officeChat: 'th_o', ledgerChat: 'th_l' }, lang: () => 'en', changed: () => {}, fail, empty: true });
  const notes = previewNoteHandlers({ botId: 'b_ledger', botChat: 'th_l', lang: () => 'en', changed: () => {}, fail, empty: true });
  const adds: MethodParams<'tasks.add'>[] = [];
  const toasts: string[] = [];
  const bridge: NotesBridge = {
    call: (async (m: MethodName, p: unknown) => (notes as unknown as Record<string, (p: unknown) => unknown>)[m]!(p)) as NotesBridge['call'],
    useBots: () => [], toast: (x) => { toasts.push(x); }, confirm: () => {}, upload: async () => ({ url: '', name: '', mimeType: '' }),
    fileUrl: () => '', openLink: () => {}, askBot: () => {},
    addTask: async (input) => { adds.push(input); return tasks['tasks.add'](input); },
  };
  const tasksBridge: TasksBridge = {
    call: (async (m: MethodName, p: unknown) => (tasks as unknown as Record<string, (p: unknown) => unknown>)[m]!(p)) as TasksBridge['call'],
    useBots: () => [], useTeamName: () => 'Personal', openChat: () => {}, toast: () => {}, confirm: () => {}, openNote: () => {},
  };
  return { tasks, notes, bridge, tasksBridge, adds, toasts };
}

/** an editor over the note's text, without a screen: its state and its dispatch, as the extensions see them */
function editorOn(doc: string, cursor = 0) {
  const view = { state: EditorState.create({ doc, selection: EditorSelection.cursor(cursor), extensions: [sendingField] }) } as { state: EditorState; dispatch: (s: TransactionSpec) => void };
  view.dispatch = (s) => { view.state = view.state.update(s).state; };
  return view as unknown as EditorView;
}

const deps = (c: ReturnType<typeof computer>, noteId: string): SendDeps => ({
  add: (title, done) => c.bridge.addTask({ title, note: noteId, ...(done ? { status: 'done' as const } : {}) }),
  markLater: (index, title, taskId) => markSentLater(c.bridge, noteId, index, title, taskId),
  sendingLabel: 'Sending…',
});

describe('Send to Tasks', () => {
  it('a line already in Tasks is not sent again, and the answer names its task', async () => {
    const c = computer();
    const view = editorOn('- [ ] Call the bank <!-- task:task_old -->\n- plain', 8);
    // the bar and Ctrl+Shift+Enter hand over every line the cursor touches, sent or not
    expect(selectedLines(view.state)).toEqual([1]);
    expect(sendableLines(view.state)).toEqual([]);
    expect(await sendLinesToTasks(view, selectedLines(view.state), deps(c, 'note_1'))).toEqual({ sent: 0, failed: 0, already: ['task_old'] });
    expect(c.adds).toHaveLength(0);
  });

  it('a selection mixing sent and unsent lines sends the unsent ones and counts the sent ones', async () => {
    const c = computer();
    const doc = '- [ ] One <!-- task:task_a -->\n- [ ] Two\n- plain\n- [ ] Three\n- [x] Four <!-- task:task_b -->';
    const view = editorOn(doc);
    view.dispatch({ selection: EditorSelection.range(3, doc.length) });
    expect(selectedLines(view.state)).toEqual([1, 2, 3, 4, 5]);
    expect(await sendLinesToTasks(view, selectedLines(view.state), deps(c, 'note_1'))).toEqual({ sent: 2, failed: 0, already: ['task_a', 'task_b'] });
    expect(c.adds.map((x) => x.title)).toEqual(['Two', 'Three']);
    // again: nothing left to send, all four are there
    expect((await sendLinesToTasks(view, selectedLines(view.state), deps(c, 'note_1'))).already).toHaveLength(4);
  });

  it('a line makes one task of the person\'s, titled from its words and linked to the note; the line keeps the mark', async () => {
    const c = computer();
    const note = c.notes['notes.add']({ title: 'Shop', body: '- [ ] Buy **milk**\n- [ ] Bread' });
    const view = editorOn(note.body);
    expect(await sendLinesToTasks(view, [1], deps(c, note.id))).toEqual({ sent: 1, failed: 0, already: [] });
    const [task] = c.tasks['tasks.list']({ dismissed: false }).items;
    expect(task).toMatchObject({ title: 'Buy milk', note: note.id, status: 'todo', source: { kind: 'person' }, assignee: { kind: 'person' } });
    expect(view.state.doc.line(1).text).toBe(`- [ ] Buy **milk** <!-- task:${task!.id} -->`);
    expect(view.state.doc.line(2).text).toBe('- [ ] Bread');
  });

  it('sending the same line again (or twice at once) makes no second task', async () => {
    const c = computer();
    const view = editorOn('- [ ] Call the bank');
    const [a, b] = await Promise.all([sendLinesToTasks(view, [1], deps(c, 'note_1')), sendLinesToTasks(view, [1], deps(c, 'note_1'))]);
    expect(a.sent + b.sent).toBe(1);
    expect(await sendLinesToTasks(view, [1], deps(c, 'note_1'))).toEqual({ sent: 0, failed: 0, already: [view.state.doc.line(1).text.match(/task:(\w+)/)![1]] });
    expect(c.adds).toHaveLength(1);
    expect(sendableLines(view.state)).toEqual([]);
  });

  it('several selected lines send each checklist line once, in order; other lines and empty items are left', async () => {
    const c = computer();
    const doc = '# Plan\n- [ ] One\n- plain\n- [x] Two\n- [ ] \n- [ ] Three <!-- task:task_old -->';
    const view = editorOn(doc);
    view.dispatch({ selection: EditorSelection.range(0, doc.length) });
    expect(sendableLines(view.state)).toEqual([2, 4]);
    await sendLinesToTasks(view, sendableLines(view.state), deps(c, 'note_1'));
    expect(c.adds.map((x) => [x.title, x.status])).toEqual([['One', undefined], ['Two', 'done']]);
    expect(view.state.doc.toString().match(/<!-- task:/g)).toHaveLength(3);
  });

  it('the mark follows the line when the person types above it while the task is made', async () => {
    const c = computer();
    const view = editorOn('- [ ] Pay rent');
    let release!: () => void;
    const slow: SendDeps = { ...deps(c, 'note_1'), add: async (title) => { await new Promise<void>((r) => { release = r; }); return c.bridge.addTask({ title, note: 'note_1' }); } };
    const sending = sendLinesToTasks(view, [1], slow);
    view.dispatch({ changes: { from: 0, insert: 'Intro\n' } });
    release();
    await sending;
    expect(view.state.doc.toString()).toMatch(/^Intro\n- \[ \] Pay rent <!-- task:task_mock\w+ -->$/);
  });

  it('a refused task says so and leaves the line to send again', async () => {
    const c = computer();
    const view = editorOn('- [ ] Nope');
    const r = await sendLinesToTasks(view, [1], { ...deps(c, 'note_1'), add: async () => { throw fail('forbidden', 'no'); } });
    expect(r).toEqual({ sent: 0, failed: 1, already: [] });
    expect(view.state.doc.toString()).toBe('- [ ] Nope');
    expect(sendableLines(view.state)).toEqual([1]);
  });

  it('the mark survives the note being saved and read again: the line is never offered again', async () => {
    const c = computer();
    const note = c.notes['notes.add']({ title: 'Shop', body: '- [ ] Buy milk' });
    const view = editorOn(note.body);
    await sendLinesToTasks(view, [1], deps(c, note.id));
    c.notes['notes.update']({ id: note.id, patch: { body: view.state.doc.toString() }, base: note.updatedAt });
    const again = c.notes['notes.get']({ id: note.id });
    expect(readChecklistLine(again.body.split('\n')[0]!)?.taskId).toBe(c.tasks['tasks.list']({ dismissed: false }).items[0]!.id);
    expect(sendableLines(editorOn(again.body).state)).toEqual([]);
    // and the list's preview reads the line as written
    expect(c.notes['notes.list']({}).items[0]!.preview).toBe('Buy milk');
  });

  it('a task that came back after the person left the note is marked in the saved note', async () => {
    const c = computer();
    const note = c.notes['notes.add']({ title: 'Shop', body: 'x\n- [ ] Eggs' });
    await reloadNotes(c.bridge);
    await markSentLater(c.bridge, note.id, 1, 'Eggs', 'task_9');
    expect(c.notes['notes.get']({ id: note.id }).body).toBe('x\n- [ ] Eggs <!-- task:task_9 -->');
  });

  it('one way only: ticking the task leaves the note, and ticking the line leaves the task', async () => {
    const c = computer();
    const view = editorOn('- [ ] Water plants');
    await sendLinesToTasks(view, [1], deps(c, 'note_1'));
    const task = c.tasks['tasks.list']({ dismissed: false }).items[0]!;
    c.tasks['tasks.update']({ id: task.id, patch: { status: 'done' } });
    expect(view.state.doc.toString()).toMatch(/^- \[ \] Water plants/);
    view.dispatch({ changes: { from: 3, to: 4, insert: 'x' } });
    expect(sendableLines(view.state)).toEqual([]);
    expect(c.tasks['tasks.list']({ dismissed: false }).items[0]!.status).toBe('done');
  });
});

describe('between the two tabs', () => {
  it('In Tasks opens the task: the Tasks tab, its group unfolded and the row lit; a removed task says no', () => {
    const c = computer();
    const task = c.tasks['tasks.add']({ title: 'From a note', note: 'note_1' });
    setTasksUi({ items: [task], loaded: true, view: 'notes', folded: ['todo'] });
    expect(showTask(task.id)).toBe(true);
    expect(tasksUi()).toMatchObject({ view: 'tasks', flash: task.id, folded: [] });
    expect(showTask('task_gone')).toBe(false);
  });

  it('the task shows Open its note, which opens that note; a deleted note says no', async () => {
    const c = computer();
    const note = c.notes['notes.add']({ title: 'Shop', body: '- [ ] Buy milk' });
    const task = c.tasks['tasks.add']({ title: 'Buy milk', note: note.id });
    setTasksUi({ items: [task], loaded: true });
    expect(renderToStaticMarkup(h(TaskList, { bridge: c.tasksBridge, kit: KIT }))).toContain('Open its note');
    setLocale('ar');
    expect(renderToStaticMarkup(h(TaskList, { bridge: c.tasksBridge, kit: KIT }))).toContain('افتح ملاحظتها');
    expect(await showNote(c.bridge, note.id)).toBe(true);
    expect(notesUi().open?.id).toBe(note.id);
    c.notes['notes.remove']({ id: note.id });
    await selectNote(c.bridge, null);
    expect(await showNote(c.bridge, note.id)).toBe(false);
  });

  it('says what happened: already in Tasks (with Open the task), how many were there, in English and Arabic', async () => {
    const said: { title: string; level?: string; action?: string }[] = [];
    const opened: string[] = [];
    const bridge = { toast: (title: string, level?: 'success' | 'error' | 'info', action?: { label: string; onClick: () => void }) => { said.push({ title, level, action: action?.label }); action?.onClick(); } };
    const say = (sent: number, already: number, failed = 0) => { said.length = 0; sentNotice({ sent, failed, already: Array.from({ length: already }, (_x, i) => `task_${i}`) }, bridge, (id) => opened.push(id)); return said.map((x) => x.title); };

    expect(say(0, 1)).toEqual(['This line is already in Tasks.']);
    expect(said[0]).toMatchObject({ level: 'info', action: 'Open the task' });
    expect(opened).toEqual(['task_0']);
    expect(say(2, 1)).toEqual(['Sent to Tasks. 1 line was already there.']);
    expect(say(1, 3)).toEqual(['Sent to Tasks. 3 lines were already there.']);
    expect(say(0, 4)).toEqual(['All 4 lines are already in Tasks.']);
    expect(said[0]!.action).toBeUndefined();
    expect(say(2, 0)).toEqual(['Sent to Tasks']);
    expect(say(0, 0)).toEqual(['Put the cursor on a checklist line, or select several, to send them to Tasks.']);
    expect(say(1, 1, 1)).toEqual(['Sent to Tasks. 1 line was already there.', 'Couldn’t send it to Tasks']);

    setLocale('ar');
    await vi.waitFor(() => expect(t('labib.notes.alreadyInTasks')).toBe('هذا البند في المهام بالفعل.'));
    expect(say(0, 1)).toEqual(['هذا البند في المهام بالفعل.']);
    expect(said[0]!.action).toBe('افتح المهمة');
    // the Arabic plural forms (one, two, few, many, other)
    expect(say(1, 1)).toEqual(['أُرسلت إلى المهام، وكان بند واحد فيها بالفعل.']);
    expect(say(1, 2)).toEqual(['أُرسلت إلى المهام، وكان بندان فيها بالفعل.']);
    expect(say(1, 3)).toEqual(['أُرسلت إلى المهام، وكانت 3 بنود فيها بالفعل.']);
    expect(say(1, 11)).toEqual(['أُرسلت إلى المهام، وكان 11 بندًا فيها بالفعل.']);
    expect(say(1, 100)).toEqual(['أُرسلت إلى المهام، وكان 100 بند فيها بالفعل.']);
    expect(say(0, 2)).toEqual(['البندان كلاهما في المهام بالفعل.']);
    expect(say(0, 5)).toEqual(['البنود الـ5 كلها في المهام بالفعل.']);
  });

  it('Send to Tasks\' icon (the bar\'s and the line\'s button) turns round in Arabic; icons with no direction do not', () => {
    expect([...MIRRORED_ICONS]).toEqual(['listPlus']);
    expect(iconSvg('listPlus', 13)).toContain('class="lb-notes-flip"');
    expect(iconSvg('bold')).not.toContain('lb-notes-flip');
    expect(renderToStaticMarkup(h(Icon, { name: 'listPlus' }))).toContain('lb-notes-flip');
    const css = readFileSync(new URL('../src/notes/notes.css', import.meta.url), 'utf8');
    expect(css).toMatch(/html\[dir='rtl'\] \.lb-notes-flip \{ transform: scaleX\(-1\); \}/);
    // the line's own button draws the same icon
    expect(readFileSync(new URL('../src/notes/editor/widgets.ts', import.meta.url), 'utf8')).toContain("iconSvg('listPlus', 13)");
  });

  it('the words, in English and Arabic', () => {
    expect([NOTES_EN['labib.notes.sendToTasks'], NOTES_EN['labib.notes.inTasks'], NOTES_EN['labib.notes.sentToTasks']]).toEqual(['Send to Tasks', 'In Tasks', 'Sent to Tasks']);
    expect([NOTES_AR['labib.notes.sendToTasks'], NOTES_AR['labib.notes.inTasks'], NOTES_AR['labib.notes.sentToTasks']]).toEqual(['أرسل إلى المهام', 'في المهام', 'أُرسلت إلى المهام']);
  });
});
