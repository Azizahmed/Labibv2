/** A team's room as a person reads it: who says what to whom in a line, what opens, and what is meant for the person. */
import { describe, expect, it } from 'vitest';
import type { GroupMessage } from '@appubot/protocol';
import { cardWords, firstWords, isCarryOn, leadMention, linkPaths, pathOfHref, pausedAfter, plainLine, roomItems, talkRows, type RoomItem } from '../src/chatLook/room';

const hind = { id: 'h', name: 'هند' }, mansour = { id: 'm', name: 'منصور' }, sultan = { id: 's', name: 'سلطان' };
const team = [sultan, hind, mansour];
let n = 0;
const msg = (from: 'user' | 'system' | typeof hind, text: string, extra: Partial<GroupMessage> = {}): GroupMessage => ({
  id: `x${++n}`, groupId: 'g', from: typeof from === 'string' ? { kind: from } : { kind: 'bot', botId: from.id, name: from.name },
  text, mentions: team.filter((b) => text.includes('@' + b.name)).map((b) => b.id), hop: 0, createdAt: n, ...extra,
});
const PAUSE = 'Paused: the bots have sent each other 3 messages since you last wrote. Send a message to carry on.';
const shape = (items: RoomItem[]) => items.map((x) => (x.kind === 'talk' ? x.parts.map((p) => (p.kind === 'row' ? `${p.row.m.from.name}>${p.row.to.map((b) => b.name).join('+')}` : p.kind === 'pause' ? `pause ${p.count} ${p.went}` : 'note')) : x.kind));

describe('a message in one line', () => {
  it('is its first sentence, and the rest opens', () => {
    expect(firstWords('ينقص قسم المصادر تاريخ القراءة. أضفه من فضلك.\n\nشكرا')).toEqual({ gist: 'ينقص قسم المصادر تاريخ القراءة', body: 'أضفه من فضلك.\n\nشكرا' });
    expect(firstWords('ثلاثة أمور يجب تغييرها:\n\n1. الأول\n2. الثاني')).toEqual({ gist: 'ثلاثة أمور يجب تغييرها', body: '1. الأول\n2. الثاني' });
    expect(firstWords('## Venue booked\n\nBy the airport.')).toEqual({ gist: 'Venue booked', body: 'By the airport.' });
  });
  it('joins a first sentence too short to say anything, and leaves nothing to open when that is all', () => {
    expect(firstWords('Thanks. I will book it now.')).toEqual({ gist: 'Thanks. I will book it now', body: '' });
    expect(firstWords('Done.')).toEqual({ gist: 'Done', body: '' });
  });
  it('shortens a long opening and keeps the whole message under it', () => {
    const long = 'word '.repeat(60).trim();
    const w = firstWords(long);
    expect(w.gist.length).toBeLessThanOrEqual(121);
    expect(w.gist.endsWith('…')).toBe(true);
    expect(w.body).toBe(long);
    expect(firstWords('- one\n- two')).toEqual({ gist: 'one two', body: '- one\n- two' });
  });
  it('never cuts bold words or a version number in two', () => {
    expect(firstWords('**Fixed. Really fixed** in v2.1 today').gist).toBe('Fixed. Really fixed in v2.1 today');
    expect(plainLine('see [the sheet](https://x.y) and `a.md`')).toBe('see the sheet and a.md');
  });
});

describe('who a message is said to', () => {
  it('reads the name it opens with, and only then', () => {
    expect(leadMention('@هند: احذفي الجملة', team)).toMatchObject({ bot: hind, rest: 'احذفي الجملة' });
    expect(leadMention('- **@هند:** احذفي', team)).toMatchObject({ bot: hind, rest: 'احذفي' });
    expect(leadMention('@هندسة الملف', team)).toBeNull();
    expect(leadMention("@هند's numbers", team)).toBeNull();
    expect(leadMention('اسأل @هند', team)).toBeNull();
  });
  it('gives each its own row when each has its own part', () => {
    const rows = talkRows(msg(mansour, '@هند احذفي الجملة الثانية.\n\n@سلطان ينقص التاريخ في المصادر.'), [hind, sultan], team);
    expect(rows.map((r) => [r.to[0]!.name, r.gist])).toEqual([['هند', 'احذفي الجملة الثانية'], ['سلطان', 'ينقص التاريخ في المصادر']]);
    // words for both, or names inside a sentence: one row
    expect(talkRows(msg(mansour, 'الملف جاهز.\n@هند راجعيه\n@سلطان انشره'), [hind, sultan], team)).toHaveLength(1);
    expect(talkRows(msg(mansour, '@هند و@سلطان راجعا الملف'), [hind, sultan], team)).toHaveLength(1);
  });
  it('shows the line the agent wrote, and its message without the name it opens with', () => {
    expect(talkRows(msg(hind, '@منصور طبّقت الملاحظتين.', { gist: 'الملف جاهز' }), [mansour], team)[0]).toMatchObject({ gist: 'الملف جاهز', body: 'طبّقت الملاحظتين.' });
  });
});

describe('the room', () => {
  it('keeps the agents\' talk together, folds a pause you only sent on, and sets apart what is for you', () => {
    const rows = [msg('user', 'اكتبوا المنشور'), msg(sultan, '@هند اكتبي المسودة'), msg(hind, 'المسودة جاهزة'), msg('system', PAUSE), msg('user', 'متابعة.'), msg(mansour, '@سلطان راجعت الأرقام'), msg(sultan, 'المنشور جاهز')].map((m) => ({ m, label: null }));
    expect(shape(roomItems(rows, team, sultan))).toEqual(['mine', ['سلطان>هند', 'هند>سلطان', 'pause 3 true', 'منصور>سلطان'], 'card']);
  });
  it('keeps what you wrote when it says more than go on', () => {
    const rows = [msg(hind, 'المسودة جاهزة'), msg('system', PAUSE), msg('user', 'متابعة، لكن احذفوا الرقم')].map((m) => ({ m, label: null }));
    expect(shape(roomItems(rows, team, sultan))).toEqual([['هند>سلطان', 'pause 3 false'], 'mine']);
    expect(isCarryOn({ from: { kind: 'user' }, text: 'Go on!' })).toBe(true);
    expect(isCarryOn({ from: { kind: 'bot' }, text: 'continue' })).toBe(false);
  });
  it('never loses a message: a date line, another note and an agent who left', () => {
    const gone = msg(sultan, '@رائد أرسل الملف', { mentions: ['r'] });
    const rows = [{ m: msg(hind, 'جاهز'), label: 'Today' }, { m: msg('system', 'Stopped.'), label: null }, { m: gone, label: null }, { m: msg('user', 'متابعة'), label: 'Later' }];
    expect(shape(roomItems(rows, team, sultan))).toEqual(['date', ['هند>سلطان', 'note', 'سلطان>'], 'date', 'mine']);
    expect(pausedAfter(rows[1]!.m)).toBeNull();
  });
  it('titles a card with its line or its heading, and leaves plain words plain', () => {
    expect(cardWords({ text: 'أخذت بالملاحظات.', gist: 'النص جاهز' })).toEqual({ title: 'النص جاهز', body: 'أخذت بالملاحظات.' });
    // the line said again by the message itself is not shown twice
    expect(cardWords({ text: 'النص النهائي جاهز الآن. أخذت بالملاحظات.', gist: 'النص النهائي جاهز الآن' })).toEqual({ title: 'النص النهائي جاهز الآن', body: 'أخذت بالملاحظات.' });
    expect(cardWords({ text: '## النص جاهز\n\nأخذت بها.' })).toEqual({ title: 'النص جاهز', body: 'أخذت بها.' });
    expect(cardWords({ text: 'أبدأ الآن.' })).toEqual({ title: '', body: 'أبدأ الآن.' });
  });
});

describe('a file\'s path in a message', () => {
  it('becomes the file\'s name, and gives its path back', () => {
    const out = linkPaths('الملف `/home/labib/agents/hind/outbox/post (1).md` و C:\\Users\\a\\b.pdf.');
    expect(out).toMatch(/\[post \(1\)\.md\]\(#labib-path:/);
    expect(out).toMatch(/\[b\.pdf\]\(#labib-path:[^)]*\)\.$/);
    expect(pathOfHref(/\((#labib-path:[^)]*)\)/.exec(out)![1])).toBe('/home/labib/agents/hind/outbox/post (1).md');
  });
  it('leaves web links, code and other words alone', () => {
    for (const s of ['https://x.com/home/a.html', 'and/or', '`npm run dev`', '```\n/home/a/b.md\n```', '[x](/home/a/b.md)']) expect(linkPaths(s)).toBe(s);
    expect(pathOfHref('https://x.y')).toBeNull();
    expect(pathOfHref('#labib-path:%E0%A4%A')).toBeNull();
  });
});
