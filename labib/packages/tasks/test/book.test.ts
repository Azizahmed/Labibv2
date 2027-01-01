import { describe, expect, it } from 'vitest';
import { TaskBook, TaskError, dueNowCount, addDays, dayKey, type TaskViewer } from '../src';

const owner: TaskViewer = { kind: 'person', admin: true };
const sara: TaskViewer = { kind: 'person', member: 'm_sara', admin: false };
const omar: TaskViewer = { kind: 'person', member: 'm_omar', admin: false };
const admin: TaskViewer = { kind: 'person', member: 'm_admin', admin: true };
const bot = (botId: string, o: Partial<Extract<TaskViewer, { kind: 'bot' }>> = {}): TaskViewer => ({ kind: 'bot', botId, manager: false, askedByPerson: () => true, ...o });

let n = 0;
const book = () => new TaskBook([], { now: () => 1_000, newId: () => `t${++n}` });

const code = (fn: () => unknown): string => {
  try { fn(); } catch (e) { return e instanceof TaskError ? e.code : `other: ${String(e)}`; }
  return 'none';
};

describe('the task book', () => {
  it('adds, edits, ticks off and removes a person\'s own task', () => {
    const b = book();
    const t = b.add({ title: '  Send the contract ', due: '2026-12-03', priority: 'high' }, owner);
    expect(t).toMatchObject({ title: 'Send the contract', status: 'todo', priority: 'high', due: '2026-12-03', assignee: { kind: 'person' }, source: { kind: 'person' }, shared: false });
    expect(t.review).toBeUndefined();
    const done = b.update(t.id, { status: 'done', due: null }, owner);
    expect(done.status).toBe('done');
    expect(done.doneAt).toBe(1_000);
    expect(done.due).toBeUndefined();
    expect(b.update(t.id, { status: 'todo' }, owner).doneAt).toBeUndefined();
    expect(b.remove(t.id, owner)).toBe(1);
    expect(b.list(owner)).toEqual([]);
  });

  it('moves a task between To do, In progress and Done, with the day it was done only while it is', () => {
    const b = book();
    const t = b.add({ title: 'Write the brief' }, owner);
    const started = b.update(t.id, { status: 'in_progress' }, owner);
    expect(started.status).toBe('in_progress');
    expect(started.doneAt).toBeUndefined();
    expect(b.list(owner)[0]!.status).toBe('in_progress');
    expect(b.update(t.id, { status: 'done' }, owner).doneAt).toBe(1_000);
    const back = b.update(t.id, { status: 'in_progress' }, owner);
    expect(back).toMatchObject({ status: 'in_progress' });
    expect(back.doneAt).toBeUndefined();
    expect(b.add({ title: 'Already going', status: 'in_progress' }, owner).status).toBe('in_progress');
  });

  it('on a team\'s computer, only the assignee (or an admin) starts a person\'s task, as they alone tick it off', () => {
    const b = book();
    const shared = b.add({ title: 'Team task', shared: true, assignee: { kind: 'person', id: 'm_sara' } }, sara);
    expect(code(() => b.update(shared.id, { status: 'in_progress' }, omar))).toBe('forbidden');
    expect(b.update(shared.id, { status: 'in_progress' }, sara).status).toBe('in_progress');
    expect(b.update(shared.id, { status: 'todo' }, admin).status).toBe('todo');
  });

  it('a bot starts its own task, never the person\'s', () => {
    const b = book();
    const own = b.add({ title: 'Research', assignee: { kind: 'bot' } }, bot('b_r'));
    expect(b.update(own.id, { status: 'in_progress' }, bot('b_r')).status).toBe('in_progress');
    const theirs = b.add({ title: 'Sign' }, owner);
    expect(code(() => b.update(theirs.id, { status: 'in_progress' }, bot('b_r', { manager: true })))).toBe('forbidden');
  });

  it('keeps subtasks under their parent, refuses a loop, and removes them with it', () => {
    const b = book();
    const p = b.add({ title: 'Website', team: 'Design' }, owner);
    const c = b.add({ title: 'Landing page', parentId: p.id }, owner);
    const g = b.add({ title: 'Hero image', parentId: c.id }, owner);
    expect(c.team).toBe('Design');
    expect(code(() => b.update(p.id, { parentId: g.id }, owner))).toBe('invalid_params');
    const other = b.add({ title: 'About page', blockedBy: [c.id] }, owner);
    expect(b.remove(p.id, owner)).toBe(3);
    expect(b.list(owner).map((t) => t.id)).toEqual([other.id]);
    expect(b.list(owner)[0]!.blockedBy).toEqual([]);
  });

  it('calls onChange with everything after each change', () => {
    const seen: number[] = [];
    const b = new TaskBook([], { onChange: (items) => seen.push(items.length) });
    const t = b.add({ title: 'a' }, owner);
    b.update(t.id, { notes: 'x' }, owner);
    b.remove(t.id, owner);
    expect(seen).toEqual([1, 1, 0]);
  });
});

describe('team computers (decision 1)', () => {
  it('a member sees their own and the shared tasks; an admin sees no more than that', () => {
    const b = book();
    const mine = b.add({ title: 'Sara private' }, sara);
    const shared = b.add({ title: 'Team shared', shared: true }, sara);
    const his = b.add({ title: 'Omar private' }, omar);
    expect(b.list(sara).map((t) => t.id)).toEqual([mine.id, shared.id]);
    expect(b.list(omar).map((t) => t.id)).toEqual([shared.id, his.id]);
    expect(b.list(admin).map((t) => t.id)).toEqual([shared.id]);
    expect(code(() => b.update(mine.id, { title: 'x' }, admin))).toBe('not_found');
    // the account's own device is one more person there; alone on a computer, a person sees everything
    expect(b.list({ kind: 'person', admin: true, account: true }).map((t) => t.id)).toEqual([shared.id]);
    expect(b.list(owner)).toHaveLength(3);
  });

  it('a limited member cannot read, change or remove another member\'s private task', () => {
    const b = book();
    const his = b.add({ title: 'Omar private' }, omar);
    const limitedSara: TaskViewer = { kind: 'person', member: 'm_sara', admin: false };
    expect(b.list(limitedSara)).toEqual([]);
    expect(code(() => b.update(his.id, { status: 'done' }, limitedSara))).toBe('not_found');
    expect(code(() => b.remove(his.id, limitedSara))).toBe('not_found');
    expect(code(() => b.add({ title: 'sub', parentId: his.id }, limitedSara))).toBe('not_found');
    expect(code(() => b.add({ title: 'waits', blockedBy: [his.id] }, limitedSara))).toBe('not_found');
  });

  it('a member handing a task to another member puts it on the shared list, and only the assignee ticks it off', () => {
    const b = book();
    const t = b.add({ title: 'Review the deck', assignee: { kind: 'person', id: 'm_omar' } }, sara);
    expect(t.shared).toBe(true);
    expect(code(() => b.update(t.id, { status: 'done' }, sara))).toBe('forbidden');
    expect(b.update(t.id, { status: 'done' }, omar).status).toBe('done');
    // and only its owner or an admin removes it
    expect(code(() => b.remove(t.id, omar))).toBe('forbidden');
    expect(b.remove(t.id, admin)).toBe(1);
  });

  it('an admin giving a member a task makes it that member\'s own', () => {
    const b = book();
    const t = b.add({ title: 'Call the bank', assignee: { kind: 'person', id: 'm_sara' } }, admin);
    expect(t).toMatchObject({ owner: 'm_sara', shared: false });
    expect(b.list(sara).map((x) => x.id)).toEqual([t.id]);
    expect(b.list(omar)).toEqual([]);
    // who gave it follows it, and one handed over later reaches its new person
    expect(b.list(admin).map((x) => x.id)).toEqual([t.id]);
    const own = b.add({ title: 'Order paper' }, admin);
    b.update(own.id, { assignee: { kind: 'person', id: 'm_omar' } }, admin);
    expect(b.list(omar).map((x) => x.id)).toEqual([own.id]);
  });
});

describe('bots (decisions 2 and 6)', () => {
  it('any bot captures a task for the person without asking: pending, linked to its chat', () => {
    const b = book();
    const t = b.add({ title: 'Sign the lease', due: '2026-12-04', priority: 'urgent', status: 'done' }, bot('b_writer'), { threadId: 'th_1' });
    expect(t).toMatchObject({ assignee: { kind: 'person' }, source: { kind: 'bot', id: 'b_writer', threadId: 'th_1' }, review: 'pending', status: 'todo', priority: 'normal', suggested: [] });
    expect(b.list(owner).map((x) => x.id)).toEqual([t.id]);
  });

  it('a bot cannot complete, keep, dismiss or remove the person\'s task, even one it captured', () => {
    const b = book();
    const t = b.add({ title: 'Pay the invoice' }, bot('b_writer'));
    expect(code(() => b.update(t.id, { status: 'done' }, bot('b_writer')))).toBe('forbidden');
    expect(code(() => b.update(t.id, { review: 'kept' }, bot('b_writer')))).toBe('forbidden');
    expect(code(() => b.remove(t.id, bot('b_writer')))).toBe('forbidden');
    const mine = b.add({ title: 'Mine' }, owner);
    expect(code(() => b.update(mine.id, { status: 'done' }, bot('b_writer')))).toBe('forbidden');
    expect(b.update(t.id, { review: 'kept' }, owner).review).toBe('kept');
    expect(b.update(t.id, { status: 'done' }, owner).status).toBe('done');
  });

  it('a bot updates and completes a task assigned to itself, but not who it is for', () => {
    const b = book();
    const t = b.add({ title: 'Research competitors', assignee: { kind: 'bot' }, status: 'in_progress' }, bot('b_research'));
    expect(t).toMatchObject({ assignee: { kind: 'bot', id: 'b_research' }, status: 'in_progress', review: 'pending' });
    expect(b.update(t.id, { status: 'done', notes: 'Report in the chat' }, bot('b_research')).status).toBe('done');
    expect(code(() => b.update(t.id, { assignee: { kind: 'person' } }, bot('b_research')))).toBe('forbidden');
    expect(code(() => b.update(t.id, { shared: true }, bot('b_research')))).toBe('forbidden');
    // another of the person's bots reads it and can't change it; a colleague's bot doesn't see it
    expect(b.list(bot('b_other')).map((x) => x.id)).toEqual([t.id]);
    expect(code(() => b.update(t.id, { status: 'todo' }, bot('b_other')))).toBe('forbidden');
    expect(b.list(bot('b_sara', { member: 'm_sara' }))).toEqual([]);
  });

  it('a bot\'s own task needs the person to have asked: a routine\'s turn is refused', () => {
    const b = book();
    expect(code(() => b.add({ title: 'Daily digest', assignee: { kind: 'bot' } }, bot('b_news', { askedByPerson: () => false })))).toBe('forbidden');
    expect(code(() => b.add({ title: 'x', assignee: { kind: 'bot', id: 'b_someone_else' } }, bot('b_news')))).toBe('forbidden');
    expect(code(() => b.add({ title: 'x', assignee: { kind: 'person', id: 'm_omar' } }, bot('b_news', { member: 'm_sara' })))).toBe('forbidden');
  });

  it('a bot on a member\'s logins captures for that member, privately', () => {
    const b = book();
    const t = b.add({ title: 'Renew passport' }, bot('b_sara', { member: 'm_sara' }));
    expect(t).toMatchObject({ owner: 'm_sara', assignee: { kind: 'person', id: 'm_sara' } });
    expect(b.list(sara)).toHaveLength(1);
    expect(b.list(omar)).toHaveLength(0);
  });

  it('the Office manager reads its own person\'s tasks and its priority and due day are marked as suggestions', () => {
    const b = book();
    b.add({ title: 'Omar private' }, omar);
    const t = b.add({ title: 'Send the contract', priority: 'high', due: '2026-12-03' }, bot('b_office', { manager: true }));
    expect(t).toMatchObject({ priority: 'high', due: '2026-12-03', suggested: ['priority', 'due'], review: 'pending' });
    expect(b.list(bot('b_office', { manager: true })).map((x) => x.id)).toEqual([t.id]);
    // the person setting it takes the mark off
    expect(b.update(t.id, { priority: 'low' }, owner).suggested).toEqual(['due']);
  });

  it('a bot reads what its person wrote and what the team shares, never a colleague\'s private task', () => {
    const b = book();
    const mine = b.add({ title: 'Sara private' }, sara);
    const shared = b.add({ title: 'Team shared', shared: true }, omar);
    b.add({ title: 'Omar private' }, omar);
    expect(b.list(bot('b_sara', { member: 'm_sara' })).map((t) => t.id)).toEqual([mine.id, shared.id]);
  });

  it('a dismissed capture leaves the list unless asked for', () => {
    const b = book();
    const t = b.add({ title: 'Maybe' }, bot('b_writer'));
    b.update(t.id, { review: 'dismissed' }, owner);
    expect(b.list(owner)).toEqual([]);
    expect(b.list(owner, { dismissed: true })).toHaveLength(1);
  });
});

describe('a task sent from a note (Notes\' Send to Tasks)', () => {
  it('keeps the note it came from, owned by the member who sent it under the usual team rules', () => {
    const b = book();
    const t = b.add({ title: 'Call the bank', note: 'note_1' }, sara);
    expect(t).toMatchObject({ note: 'note_1', owner: 'm_sara', shared: false, assignee: { kind: 'person', id: 'm_sara' }, source: { kind: 'person', id: 'm_sara' } });
    expect(b.list(omar)).toEqual([]);
    expect(b.add({ title: 'No note' }, owner).note).toBeUndefined();
  });

  it('a bot\'s call does not carry a note link', () => {
    expect(book().add({ title: 'Captured', note: 'note_1' }, bot('bot_a')).note).toBeUndefined();
  });
});

describe('days', () => {
  it('counts open tasks of the person due today or overdue (the rail badge)', () => {
    const b = book();
    const today = '2026-12-01';
    b.add({ title: 'overdue', due: '2026-11-28' }, owner);
    b.add({ title: 'today', due: today }, owner);
    b.add({ title: 'tomorrow', due: addDays(today, 1) }, owner);
    b.add({ title: 'no day' }, owner);
    b.add({ title: 'done', due: today, status: 'done' }, owner);
    b.add({ title: 'a bot\'s own', due: today, assignee: { kind: 'bot' } }, bot('b_x'));
    const dismissed = b.add({ title: 'dismissed', due: today }, bot('b_x'));
    b.update(dismissed.id, { review: 'dismissed' }, owner);
    expect(dueNowCount(b.all(), today)).toBe(2);
  });

  it('reads days in local time', () => {
    expect(dayKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});
