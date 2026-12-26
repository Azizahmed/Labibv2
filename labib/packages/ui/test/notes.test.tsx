/**
 * Notes in the window: the store that keeps the list and the open note in step with the computer (a stale write
 * refused and read again, nothing read before the tab opens), the formatting the toolbar and keys apply to the
 * Markdown, the slash menu's filter in both languages, tables drawn safely, and the page drawn in English and Arabic.
 */
import { createElement as h, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { EditorState, EditorSelection } from '@codemirror/state';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import type { MethodName, Note } from '@appubot/protocol';
import { installTranslations } from '../src/i18n';
import { TasksPage, resetTasksUi, setTasksUi, type TasksBridge, type TasksKit } from '../src/tasks';
import {
  editNote, flushNote, newNote, notesChanged, notesUi, previewNoteHandlers, reloadNotes, resetNotesUi, selectNote, setNotesUi, shownNotes, type NotesBridge,
} from '../src/notes';
import { NotesView, noteDate } from '../src/notes/View';
import { insertLink, markdownForFile, toggleLines, toggleWrap } from '../src/notes/editor/commands';
import { filterSlash, SLASH_ITEMS } from '../src/notes/editor/slash';
import { inlineHtml, newTableMarkdown, parseTable } from '../src/notes/editor/table';
import { blockDir } from '../src/notes/editor/dir';
import { NOTES_AR, NOTES_EN } from '../src/notes/strings';

beforeAll(async () => {
  installTranslations();
  addTranslations(TRANSLATIONS);
  setLocale('ar');
  await vi.waitFor(() => expect(t('labib.notes.new')).toBe('ملاحظة جديدة'));
  setLocale('en');
});
afterEach(() => { resetNotesUi(); resetTasksUi(); setLocale('en'); vi.useRealTimers(); });

const KIT: TasksKit = {
  Tooltip: ({ children }: { children: ReactNode }) => h('span', { className: 'tip' }, children),
  Popover: ({ open, children }) => (open ? h('div', { role: 'dialog' }, children) : null),
  Menu: ({ trigger, items }) => h('span', null, trigger({ onClick: () => {}, 'aria-expanded': false, 'aria-haspopup': 'menu' }), h('span', { role: 'menu' }, items.map((it) => h('span', { key: it.label, role: 'menuitem' }, it.label)))),
};

/** a bridge over the preview's book (the same book the computer runs), counting the calls */
function bookBridge(o: { empty?: boolean } = {}) {
  const calls: [string, unknown][] = [];
  const toasts: string[] = [];
  const handlers = previewNoteHandlers({ botId: 'b_ledger', botChat: 'th_ledger', lang: () => 'en', changed: () => {}, fail: (code, message) => Object.assign(new Error(message), { code }), ...o });
  const bridge: NotesBridge = {
    call: (async (method: MethodName, params: unknown) => {
      calls.push([method, params]);
      return (handlers as unknown as Record<string, (p: unknown) => unknown>)[method]!(params);
    }) as NotesBridge['call'],
    useBots: () => [],
    toast: (title) => { toasts.push(title); },
    confirm: () => {},
    upload: async (f) => ({ url: '/files/f_1', name: f.name, mimeType: f.type }),
    fileUrl: (s) => `http://computer${s}?token=x`,
    openLink: () => {},
    askBot: () => {},
    addTask: async () => { throw Object.assign(new Error('no'), { code: 'forbidden' }); },
  };
  return { bridge, calls, toasts, handlers };
}

describe('the store and the computer', () => {
  it('reads nothing until the tab opens (notes.changed alone does nothing)', async () => {
    const { calls } = bookBridge();
    notesChanged({});
    expect(calls).toEqual([]);
  });

  it('lists, opens, saves with the note\'s time, and keeps the list in step', async () => {
    vi.useFakeTimers();
    const { bridge, calls } = bookBridge();
    await reloadNotes(bridge);
    expect(notesUi().items.length).toBe(5);
    const first = notesUi().items[0]!;
    await selectNote(bridge, first.id);
    expect(notesUi().open?.id).toBe(first.id);
    editNote({ body: 'new words' }, bridge);
    editNote({ title: 'New title' }, bridge);
    expect(notesUi().save).toBe('saving');
    expect(notesUi().items[0]!.title).toBe('New title');
    await vi.advanceTimersByTimeAsync(800);
    const upd = calls.find(([m]) => m === 'notes.update')![1] as { patch: object; base: number };
    expect(upd).toMatchObject({ id: first.id, patch: { body: 'new words', title: 'New title' }, base: first.updatedAt });
    expect(notesUi().save).toBe('saved');
    expect(notesUi().open?.body).toBe('new words');
  });

  it('a write another screen beat is refused: the newer text comes into the editor and the person is told', async () => {
    const { bridge, toasts, handlers } = bookBridge();
    await reloadNotes(bridge);
    const id = notesUi().items[0]!.id;
    await selectNote(bridge, id);
    const key = notesUi().docKey;
    // the phone saves first
    const was = handlers['notes.get']({ id });
    handlers['notes.update']({ id, patch: { body: 'from the phone' }, base: was.updatedAt });
    editNote({ body: 'from the desktop' }, bridge);
    await flushNote(bridge);
    expect(handlers['notes.get']({ id }).body).toBe('from the phone');
    expect(notesUi().open?.body).toBe('from the phone');
    expect(notesUi().docKey).not.toBe(key);
    expect(toasts).toEqual([NOTES_EN['labib.notes.changedElsewhere']]);
    // and the next edit starts from the newer time, so it is written
    editNote({ body: 'from the phone, then the desktop' }, bridge);
    await flushNote(bridge);
    expect(handlers['notes.get']({ id }).body).toBe('from the phone, then the desktop');
  });

  it('a change from another screen reaches the open note when nothing typed here waits', async () => {
    const { bridge, handlers } = bookBridge();
    await reloadNotes(bridge);
    const id = notesUi().items[1]!.id;
    await selectNote(bridge, id);
    handlers['notes.update']({ id, patch: { body: 'edited on the phone' } });
    notesChanged({ id });
    await vi.waitFor(() => expect(notesUi().open?.body).toBe('edited on the phone'));
  });

  it('a new note takes the tag on screen; Pinned is the window\'s own filter', async () => {
    const { bridge } = bookBridge({ empty: true });
    await reloadNotes(bridge);
    setNotesUi({ filter: { kind: 'tag', tag: 'Ideas' } });
    const n = await newNote(bridge, 'failed');
    expect(n?.tags).toEqual(['Ideas']);
    expect(notesUi().selected).toBe(n?.id);
    expect(shownNotes({ items: notesUi().items, filter: { kind: 'pinned' } })).toEqual([]);
  });
});

describe('formatting', () => {
  const at = (doc: string, from: number, to = from) => EditorState.create({ doc, selection: EditorSelection.range(from, to) });
  const apply = (s: EditorState, spec: ReturnType<typeof toggleWrap>) => s.update(spec).state;

  it('wraps the selection, or the word at the cursor, and unwraps it again', () => {
    const s1 = apply(at('make this bold', 5, 9), toggleWrap(at('make this bold', 5, 9), 'bold'));
    expect(s1.doc.toString()).toBe('make **this** bold');
    expect(apply(s1, toggleWrap(s1, 'bold')).doc.toString()).toBe('make this bold');
    expect(apply(at('word here', 2), toggleWrap(at('word here', 2), 'italic')).doc.toString()).toBe('*word* here');
    expect(apply(at('كلمة عربية', 1), toggleWrap(at('كلمة عربية', 1), 'code')).doc.toString()).toBe('`كلمة` عربية');
  });

  it('turns lines into a checklist, a numbered list or a heading, and back', () => {
    const doc = 'one\n- two\n  three';
    const s = at(doc, 0, doc.length);
    const check = apply(s, toggleLines(s, 'checklist'));
    expect(check.doc.toString()).toBe('- [ ] one\n- [ ] two\n  - [ ] three');
    const back = apply(check, toggleLines(EditorState.create({ doc: check.doc.toString(), selection: EditorSelection.range(0, check.doc.length) }), 'checklist'));
    expect(back.doc.toString()).toBe('one\ntwo\n  three');
    expect(apply(s, toggleLines(s, 'numbered')).doc.toString()).toBe('1. one\n2. two\n  3. three');
    expect(apply(at('# Title', 0), toggleLines(at('# Title', 0), 'heading')).doc.toString()).toBe('Title');
  });

  it('a link selects its address to type over; files become a picture or a chip', () => {
    const s = at('see docs', 4, 8);
    const out = s.update(insertLink(s)).state;
    expect(out.doc.toString()).toBe('see [docs](https://)');
    expect(out.sliceDoc(out.selection.main.from, out.selection.main.to)).toBe('https://');
    expect(markdownForFile({ url: '/files/a', name: 'board.png', mimeType: 'image/png' })).toBe('![board.png](/files/a)');
    expect(markdownForFile({ url: '/files/b', name: 'report [v2].pdf', mimeType: 'application/pdf' })).toBe('[📎 report  v2 .pdf](/files/b)');
  });
});

describe('the slash menu, tables and direction', () => {
  it('has the blocks of gonote\'s menu this round brings, found in English or Arabic', () => {
    expect(SLASH_ITEMS.map((i) => i.key)).toEqual(['askAi', 'heading1', 'heading2', 'heading3', 'bulletList', 'numberedList', 'checklist', 'quote', 'callout', 'table', 'image', 'attach', 'codeBlock', 'math', 'divider']);
    const name = (it: { key: string }) => NOTES_EN[`labib.notes.slash.${it.key}`]!;
    expect(filterSlash('جدول', name).map((i) => i.key)).toEqual(['table']);
    expect(filterSlash('h2', name).map((i) => i.key)).toEqual(['heading2']);
    expect(filterSlash('معادلة', name).map((i) => i.key)).toEqual(['math']);
    expect(filterSlash('', name)).toHaveLength(15);
    for (const it of SLASH_ITEMS) expect(NOTES_AR[`labib.notes.slash.${it.key}`], it.key).toBeTruthy();
  });

  it('reads a table, and draws its cells with nothing let through but a few marks', () => {
    const md = newTableMarkdown((n) => `Col ${n}`, 2, 1);
    expect(parseTable(md)).toEqual({ head: ['Col 1', 'Col 2'], align: [null, null], rows: [['', '']] });
    expect(parseTable('| a | b \\| c |\n|:--|--:|\n| `x|y` | 2 |')).toEqual({ head: ['a', 'b | c'], align: ['left', 'right'], rows: [['`x|y`', '2']] });
    expect(inlineHtml('<img src=x onerror=alert(1)> **b** `<i>`')).toBe('&lt;img src=x onerror=alert(1)&gt; <strong>b</strong> <code>&lt;i&gt;</code>');
  });

  it('an Arabic line reads right to left, whatever its Markdown marks', () => {
    expect(blockDir('- [x] تم الإرسال')).toBe('rtl');
    expect(blockDir('## Agenda')).toBe('ltr');
    expect(blockDir('> [!note] ملاحظة')).toBe('rtl');
  });

  it('dates in the list: the time today, Yesterday, the day before', () => {
    const now = new Date(2026, 11, 3, 15, 0).getTime();
    expect(noteDate(now - 3_600_000, now, 'en')).toBe('2:00 PM');
    expect(noteDate(now - 3_600_000, now, 'ar')).toBe('2:00 م');
    expect(noteDate(now - 86_400_000, now, 'en')).toBe('Yesterday');
    expect(noteDate(new Date(2026, 10, 20).getTime(), now, 'ar')).toMatch(/20/);
  });
});

describe('the page', () => {
  const tasks: TasksBridge = { call: (async () => ({ items: [] })) as TasksBridge['call'], useBots: () => [], useTeamName: () => 'Personal', openChat: () => {}, toast: () => {}, confirm: () => {} };

  it('shows the tabs Tasks, Notes, Calendar in that order, Notes only when the window gives it the computer\'s notes', () => {
    setTasksUi({ loaded: true });
    expect(renderToStaticMarkup(h(TasksPage, { bridge: tasks, kit: KIT }))).not.toContain('data-id="notes"');
    const out = renderToStaticMarkup(h(TasksPage, { bridge: tasks, kit: KIT, notes: bookBridge().bridge }));
    expect(out.indexOf('data-id="tasks"')).toBeLessThan(out.indexOf('data-id="notes"'));
    expect(out.indexOf('data-id="notes"')).toBeLessThan(out.indexOf('data-id="schedule"'));
    expect(out).toMatch(/>Tasks<\/span><\/button>.*>Notes<\/span><\/button>.*>Calendar<\/span><\/button>/s);
    setLocale('ar');
    const ar = renderToStaticMarkup(h(TasksPage, { bridge: tasks, kit: KIT, notes: bookBridge().bridge }));
    expect(ar).toMatch(/>المهام<\/span><\/button>.*>الملاحظات<\/span><\/button>.*>التقويم<\/span><\/button>/s);
    expect(ar).not.toContain('الجدول');
  });

  it('draws the list and the open note, in English and in Arabic', async () => {
    const { bridge } = bookBridge();
    await reloadNotes(bridge);
    const id = notesUi().items.find((n) => n.image === undefined && n.tags.includes('Meeting'))!.id;
    await selectNote(bridge, id);
    const en = renderToStaticMarkup(h(NotesView, { bridge, kit: KIT }));
    expect(en).toContain('New note');
    expect(en).toContain('Team meeting — budget review');
    expect(en).toContain('Bold');
    expect(en).toContain('Ask AI');
    expect(en).toContain('By an agent');
    expect(en).toContain('dir="auto"');
    setLocale('ar');
    const ar = renderToStaticMarkup(h(NotesView, { bridge, kit: KIT }));
    expect(ar).toContain('ملاحظة جديدة');
    expect(ar).toContain('كل الملاحظات');
    expect(ar).toContain('سؤال الذكاء الاصطناعي');
    expect((notesUi().open as Note).title).toBe('Team meeting — budget review');
  });
});
