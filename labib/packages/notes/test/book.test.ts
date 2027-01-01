/** The note book and its rules, without a core: who sees, changes and removes which note; search, previews and files. */
import { describe, expect, it } from 'vitest';
import type { Note } from '@appubot/protocol';
import { NoteBook, formatNote, parseNote, previewOf, firstImage, fold, titleFrom, cleanTags, type NoteViewer } from '../src/index';

const owner: NoteViewer = { kind: 'person', admin: true };
const sara: NoteViewer = { kind: 'person', admin: false, member: 'm_sara' };
const omar: NoteViewer = { kind: 'person', admin: false, member: 'm_omar' };
const bot = (asked: boolean, member?: string): NoteViewer => ({ kind: 'bot', botId: 'bot_writer', ...(member ? { member } : {}), askedByPerson: () => asked });

const newBook = () => {
  let t = 1_000;
  let n = 0;
  const changes: [string, Note | null][] = [];
  const book = new NoteBook([], { now: () => (t += 10), newId: () => `note_${++n}`, onChange: (id, note) => changes.push([id, note]) });
  return { book, changes };
};

describe('a person\'s own computer', () => {
  it('the person makes, edits, pins and removes notes; the list is pinned first, then the latest change', () => {
    const { book, changes } = newBook();
    const a = book.add({ title: 'Groceries', body: '- milk\n- bread' }, owner);
    const b = book.add({ title: 'Ideas', body: 'Write the site', tags: ['#Ideas', 'ideas', ' Work '] }, owner);
    expect(b.tags).toEqual(['Ideas', 'Work']);
    expect(book.list(owner).items.map((x) => x.id)).toEqual([b.id, a.id]);
    book.update(a.id, { pinned: true }, owner);
    expect(book.list(owner).items.map((x) => x.id)).toEqual([a.id, b.id]);
    // pinning isn't a change of words: the note keeps its time
    expect(book.get(a.id, owner).updatedAt).toBe(a.updatedAt);
    const edited = book.update(b.id, { body: 'Write the new site' }, owner);
    expect(edited.updatedAt).toBeGreaterThan(b.updatedAt);
    book.remove(a.id, owner);
    expect(() => book.get(a.id, owner)).toThrow(/No note/);
    expect(changes.at(-1)).toEqual([a.id, null]);
  });

  it('searches title, tags and words, Arabic letters folded, the title\'s hits first', () => {
    const { book } = newBook();
    const meet = book.add({ title: 'إجتماع الفريق', body: 'نناقش الميزانية', tags: ['Meeting'] }, owner);
    const other = book.add({ title: 'Budget', body: 'بعد الاجتماع: نرسل العرض' }, owner);
    expect(book.list(owner, { query: 'اجتماع' }).items.map((x) => x.id)).toEqual([meet.id, other.id]);
    expect(book.list(owner, { query: 'meeting' }).items.map((x) => x.id)).toEqual([meet.id]);
    expect(book.list(owner, { tag: 'meeting' }).items.map((x) => x.id)).toEqual([meet.id]);
    expect(book.list(owner).tags).toEqual(['Meeting']);
    expect(book.list(owner, { query: 'nothing here' }).items).toEqual([]);
  });
});

describe('a team\'s computer', () => {
  it('a member sees their own and the shared ones; an admin no more than that; only the note\'s person or an admin removes or shares it', () => {
    const { book } = newBook();
    const mine = book.add({ title: 'Sara private' }, sara);
    const shared = book.add({ title: 'Team plan', shared: true }, sara);
    expect(mine.owner).toBe('m_sara');
    expect(book.list(omar).items.map((x) => x.id)).toEqual([shared.id]);
    expect(book.list(owner).items).toHaveLength(2);
    expect(book.list({ kind: 'person', admin: true, member: 'm_admin' }).items.map((x) => x.id)).toEqual([shared.id]);
    expect(() => book.get(mine.id, omar)).toThrow(/No note/);
    expect(() => book.update(mine.id, { body: 'x' }, omar)).toThrow(/No note/);
    // a shared note: anyone edits its words, only Sara (or an admin) unshares or removes it
    expect(book.update(shared.id, { body: 'Omar adds a line' }, omar).body).toBe('Omar adds a line');
    expect(() => book.update(shared.id, { shared: false }, omar)).toThrow(/who sees it/);
    expect(() => book.remove(shared.id, omar)).toThrow(/Only the person/);
    book.remove(shared.id, owner);
  });
});

describe('bots (the owner\'s decision of 2026-12-03)', () => {
  it('a bot makes notes marked as its own, never shared or pinned', () => {
    const { book } = newBook();
    const n = book.add({ title: 'Summary', body: 'x', shared: true, pinned: true }, bot(false), { threadId: 'th_1' });
    expect(n.source).toEqual({ kind: 'bot', id: 'bot_writer', threadId: 'th_1' });
    expect(n.shared).toBe(false);
    expect(n.pinned).toBe(false);
  });

  it('a bot changes a note only in a turn the person started, and only its words and tags', () => {
    const { book } = newBook();
    const n = book.add({ title: 'Plan', body: 'one' }, owner);
    expect(() => book.update(n.id, { body: 'two' }, bot(false))).toThrow(/only when the person asked/);
    expect(book.get(n.id, owner).body).toBe('one');
    expect(book.update(n.id, { body: 'two', tags: ['Plan'] }, bot(true)).body).toBe('two');
    expect(() => book.update(n.id, { pinned: true }, bot(true))).toThrow(/only the person can/);
    expect(() => book.update(n.id, { shared: true }, bot(true))).toThrow(/only the person can/);
  });

  it('a bot never removes a note, its own included', () => {
    const { book } = newBook();
    const own = book.add({ title: 'Mine' }, bot(true));
    expect(() => book.remove(own.id, bot(true))).toThrow(/Only the person removes/);
  });

  it('on a team\'s computer a bot sees only its member\'s notes and the shared ones', () => {
    const { book } = newBook();
    const sarasNote = book.add({ title: 'Sara private' }, sara);
    const omarsNote = book.add({ title: 'Omar private' }, omar);
    const shared = book.add({ title: 'Team', shared: true }, omar);
    const sarasBot = bot(true, 'm_sara');
    expect(book.list(sarasBot).items.map((x) => x.id).sort()).toEqual([sarasNote.id, shared.id].sort());
    expect(() => book.get(omarsNote.id, sarasBot)).toThrow(/No note/);
    expect(() => book.update(omarsNote.id, { body: 'x' }, sarasBot)).toThrow(/No note/);
    expect(book.add({ title: 'From the bot' }, sarasBot).owner).toBe('m_sara');
  });
});

describe('words and files', () => {
  it('previews drop the marks, code and tables; the first picture and a title are found', () => {
    const body = '# Team meeting\n\n> [!note] Agenda\n- [ ] **Budget** for [Q1](https://x)\n```js\nconst a = 1\n```\n| a | b |\n|---|---|\n![Board|320](/files/f_1)';
    expect(previewOf(body)).toBe('Team meeting Agenda Budget for Q1 a b');
    // inline math reads as its signs; prices keep theirs
    expect(previewOf('Yearly is $p_y = 12 \\times p_m$. Costs $5 and $10.')).toBe('Yearly is p_y = 12 × p_m. Costs $5 and $10.');
    expect(firstImage(body)).toBe('/files/f_1');
    expect(titleFrom('\n\n## Hello *there*\nmore')).toBe('Hello there');
    expect(fold('إِجْتِماعٌ')).toBe('اجتماع');
    expect(cleanTags(['a', 'A', '', '#b'])).toEqual(['a', 'b']);
  });

  it('a note survives its file; a plain .md dropped in the folder reads as a note', () => {
    const { book } = newBook();
    const n = book.add({ title: 'العنوان: "quoted"', body: '---\nnot a header\n---\nبعده', tags: ['Meeting'], shared: true }, sara);
    expect(parseNote(formatNote(n), n.id, 0)).toEqual(n);
    const plain = parseNote('# Shopping\n- eggs', 'shopping-list', 1_700_000_000_000);
    expect(plain).toMatchObject({ id: 'shopping-list', title: 'Shopping', body: '# Shopping\n- eggs', createdAt: 1_700_000_000_000 });
    expect(parseNote('x', '../escape', 0)).toBeNull();
  });
});

describe('two screens on one note', () => {
  it('a write from a stale copy is refused and changes nothing; the fresh copy writes', () => {
    const { book } = newBook();
    const n = book.add({ title: 'Shared', body: 'one' }, owner);
    // the desktop and the phone both opened it at `n.updatedAt`; the phone saves first
    const phone = book.update(n.id, { body: 'from the phone' }, owner, n.updatedAt);
    expect(() => book.update(n.id, { body: 'from the desktop' }, owner, n.updatedAt)).toThrow(/changed on another screen/);
    expect(book.get(n.id, owner).body).toBe('from the phone');
    // the desktop reads it again and saves on top of it
    expect(book.update(n.id, { body: 'from the phone, then the desktop' }, owner, phone.updatedAt).body).toBe('from the phone, then the desktop');
  });
});
