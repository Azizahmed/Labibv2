import { describe, expect, test } from 'vitest';
import type { Note, NoteSummary } from '@appubot/protocol';
import { emptyNotes, noteTitle, withNote } from './notes';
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
