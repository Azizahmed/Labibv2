import { describe, expect, test } from 'vitest';
import type { Note, NoteSummary, Task } from '@appubot/protocol';
import { emptyNotes, noteTitle, sendLine, withNote, type NoteSave } from './notes';
import { translate } from './i18n';

const note = (o: Partial<Note> & Pick<Note, 'id'>): Note => ({
  title: '', body: '', tags: [], shared: false, pinned: false, source: { kind: 'person' }, createdAt: 1, updatedAt: 1, ...o,
});
const summary = (n: Note): NoteSummary => { const { body, ...rest } = n; return { ...rest, preview: body.slice(0, 40) }; };

describe('Notes on the phone', () => {
  test('nothing is read until Notes opens', () => {
    expect(emptyNotes()).toEqual({ items: [], opened: false, loaded: false, unavailable: false, query: '' });
  });

  test('a saved note moves to the top, below the pinned, and is not listed twice', () => {
    const pinned = summary(note({ id: 'note_a', title: 'Pinned', pinned: true, updatedAt: 5 }));
    const old = summary(note({ id: 'note_b', title: 'Old', updatedAt: 3 }));
    const other = summary(note({ id: 'note_c', title: 'Other', updatedAt: 4 }));
    const next = withNote([pinned, other, old], note({ id: 'note_b', title: 'Old, changed', body: '# Hi\nسطر عربي', updatedAt: 9 }));
    expect(next.map((x) => x.id)).toEqual(['note_a', 'note_b', 'note_c']);
    expect(next[1]).toMatchObject({ title: 'Old, changed', updatedAt: 9 });
    expect(next[1]).not.toHaveProperty('body');
  });

  test('a note without a title shows its first words, else the word for none', () => {
    expect(noteTitle({ title: '', preview: 'قائمة المشتريات' }, 'Untitled')).toBe('قائمة المشتريات');
    expect(noteTitle({ title: '', preview: '' }, translate('ar', 'notes.untitled'))).toBe('بلا عنوان');
    expect(noteTitle({ title: 'Plan', preview: 'x' }, 'Untitled')).toBe('Plan');
  });

  test('the Notes words in both languages', () => {
    expect(translate('en', 'notes.tab')).toBe('Notes');
    expect(translate('ar', 'notes.tab')).toBe('الملاحظات');
    expect(translate('ar', 'notes.conflict')).toContain('جهاز آخر');
  });
});

describe('Send to Tasks on the phone', () => {
  const task = (id: string, title: string): Task => ({ id, title, notes: '', status: 'todo', priority: 'normal', assignee: { kind: 'person' }, shared: false, blockedBy: [], source: { kind: 'person' }, suggested: [], createdAt: 1, updatedAt: 1 });
  const io = (o: { conflictFirst?: Note } = {}) => {
    const added: [string, boolean][] = [];
    const saved: [string, number][] = [];
    let conflict = o.conflictFirst;
    return {
      added, saved,
      add: async (title: string, done: boolean) => { added.push([title, done]); return task(`task_${added.length}`, title); },
      save: async (body: string, base: number): Promise<NoteSave> => {
        saved.push([body, base]);
        if (conflict) { const c = conflict; conflict = undefined; return { ok: false, conflict: c }; }
        return { ok: true, note: note({ id: 'note_1', body, updatedAt: base + 1 }) };
      },
    };
  };

  test('a line makes one task and is saved with its mark, from the copy read', async () => {
    const x = io();
    const r = await sendLine(note({ id: 'note_1', body: '# Shop\n- [ ] Buy **milk**', updatedAt: 7 }), 1, x);
    expect(x.added).toEqual([['Buy milk', false]]);
    expect(x.saved).toEqual([['# Shop\n- [ ] Buy **milk** <!-- task:task_1 -->', 7]]);
    expect(r).toMatchObject({ ok: true });
  });

  test('a line already sent is not sent again', async () => {
    const x = io();
    expect(await sendLine(note({ id: 'note_1', body: '- [ ] Buy milk <!-- task:task_1 -->' }), 0, x)).toEqual({ ok: false, reason: 'sent' });
    expect(x.added).toEqual([]);
  });

  test('another screen saved first: the mark goes on the same item in the newer note', async () => {
    const newer = note({ id: 'note_1', body: 'Added on the desktop\n- [ ] Buy milk', updatedAt: 20 });
    const x = io({ conflictFirst: newer });
    const r = await sendLine(note({ id: 'note_1', body: '- [ ] Buy milk', updatedAt: 7 }), 0, x);
    expect(x.saved.at(-1)).toEqual(['Added on the desktop\n- [ ] Buy milk <!-- task:task_1 -->', 20]);
    expect(r.ok).toBe(true);
    expect(x.added).toHaveLength(1);
  });

  test('the Send to Tasks words in Arabic', () => {
    expect(translate('ar', 'notes.sendToTasks')).toBe('إرسال إلى المهام');
    expect(translate('ar', 'notes.inTasks')).toBe('في المهام');
  });
});
