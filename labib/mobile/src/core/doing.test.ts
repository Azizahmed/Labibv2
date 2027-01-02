import type { Message, Part } from '@appubot/protocol';
import { live } from '@labib/avatar';
import { afterAll, describe, expect, it } from 'vitest';
import { activityOf, botNow, chatNow, doingWords, holdNows, listNows, memberNow, membersNow, newLines, replyNow, MIN_SHOWN_MS, type Doing, type Held, type Now, type Shown } from './doing';
import { applyLanguage, translate } from './i18n';

afterAll(() => applyLanguage('en'));

const msg = (id: string, parts: Part[], over: Partial<Message> = {}): Message => ({ id, threadId: 't1', role: 'agent', parts, status: 'streaming', via: 'desktop', createdAt: 1, updatedAt: 1, ...over });
const text = (t: string, said?: boolean): Part => ({ type: 'text', text: t, ...(said ? { said } : {}) }) as Part;
const thought: Part = { type: 'thought', text: 'hmm' };
const tool = (status: 'pending' | 'in_progress' | 'completed', title = 'Run npm test', kind: 'execute' | 'fetch' | 'other' = 'execute'): Part =>
  ({ type: 'tool_call', toolCallId: 'c', title, kind, status, content: [], locations: [], rawInput: kind === 'fetch' ? { query: 'dates' } : undefined });
const question: Part = { type: 'question', questionId: 'q', question: 'Which?', options: ['a'] };

describe('what a reply is doing, from its parts', () => {
  const cases: [string, Part[], Doing][] = [
    ['sent, nothing back yet', [], 'thinking'],
    ['a thought', [thought], 'thinking'],
    ['a tool running', [thought, tool('in_progress')], 'working'],
    ['a tool asked for', [tool('pending')], 'working'],
    ['a tool still running under new words', [tool('in_progress'), text('Looking')], 'working'],
    ['a tool done, its result being read', [text('Let me see'), tool('completed')], 'thinking'],
    ['words coming in', [tool('completed'), text('Here')], 'writing'],
    ['a message it sent on the way is not its reply', [tool('completed'), text('Starting now', true)], 'thinking'],
    ['its memory works quietly', [text('Here'), tool('in_progress', 'Remember', 'other')], 'writing'],
    ['a question', [text('One thing'), question], 'waiting'],
    ['an answered question', [{ ...question, answer: 'a' } as Part], 'thinking'],
  ];
  it.each(cases)('%s', (_, parts, doing) => {
    expect(replyNow(parts).doing).toBe(doing);
  });
});

describe('a chat', () => {
  it('has nothing to show when no turn runs, unless a request waits for the person', () => {
    expect(chatNow([msg('a1', [text('done')], { status: 'complete' })])).toBeNull();
    expect(chatNow([], true)).toEqual({ doing: 'waiting' });
  });
  it('draws the state on the reply being written, not on the empty one queued under it', () => {
    expect(chatNow([msg('a1', [text('Hi')]), msg('a2', [])])).toEqual({ doing: 'writing', replyId: 'a1' });
    expect(chatNow([msg('a1', [])])).toEqual({ doing: 'thinking', replyId: 'a1' });
  });
  it('puts a waiting request before what the reply does', () => {
    expect(chatNow([msg('a1', [tool('in_progress')])], true)).toEqual({ doing: 'waiting', replyId: 'a1' });
  });
});

const thread = (id: string, over: Record<string, unknown> = {}) => ({ id, botId: 'b1', source: 'chat', status: 'running', updatedAt: 1, ...over }) as unknown as Held['threads'][number];
const data = (over: Partial<Held> = {}): Held => ({ threads: [], messages: {}, pending: [], ...over });

describe('an agent in a list', () => {
  it('follows the roster: waiting, or working with what its running chat does, or nothing', () => {
    const d = data({ threads: [thread('t1')], messages: { t1: [msg('a1', [text('Hi')])] } });
    expect(botNow(d, 'b1', 'needs-you')).toEqual({ doing: 'waiting' });
    expect(botNow(d, 'b1', 'working')?.doing).toBe('writing');
    expect(botNow(d, 'b1', null)).toBeNull();
  });
  it('thinks when the chat’s messages are not here, and nothing while it waits for a free place', () => {
    expect(botNow(data({ threads: [thread('t1')] }), 'b1', 'working')).toEqual({ doing: 'thinking' });
    expect(botNow(data({ threads: [thread('t1', { place: { messages: [] } })] }), 'b1', 'working')).toBeNull();
  });
});

const group = { id: 'g1', working: ['b1', 'b2'], workingIn: { b1: 'g1', b2: 'other' } };
const hidden = (over: Record<string, unknown> = {}) => thread('h1', { source: 'group', groupId: 'g1', ...over });

describe('a team’s room', () => {
  it('reads each member from its own hidden thread, in the chat it works in', () => {
    const d = data({ threads: [hidden()], messages: { h1: [msg('a1', [tool('in_progress')])] } });
    expect(memberNow(d, group, 'b1', 'g1')?.doing).toBe('working');
    expect(memberNow(d, group, 'b2', 'g1')).toBeNull();
    expect(Object.keys(membersNow(d, group, 'g1'))).toEqual(['b1']);
    expect(memberNow(d, group, 'b9', 'g1')).toBeNull();
  });
  it('waits for the person on its thread’s status or a request, and thinks when nothing has arrived', () => {
    expect(memberNow(data({ threads: [hidden({ status: 'waiting' })] }), group, 'b1')?.doing).toBe('waiting');
    expect(memberNow(data({ threads: [hidden()], pending: [{ threadId: 'h1' }] }), group, 'b1')?.doing).toBe('waiting');
    expect(memberNow(data(), group, 'b1')?.doing).toBe('thinking');
  });
  it('is keyed by team and member in a list of both', () => {
    const d = data({ threads: [thread('t1')] });
    expect(Object.keys(listNows(d, [{ bot: { id: 'b1' }, presence: 'working' }], [group]))).toEqual(['b1', 'g1:b1', 'g1:b2']);
  });
});

describe('the face and the word beside it', () => {
  const states: [Doing, string, string, string][] = [
    ['thinking', 'thinking', 'Thinking', 'يفكّر'],
    ['working', 'working', 'Working', 'يعمل'],
    ['writing', 'writing', 'Writing', 'يكتب'],
    ['waiting', 'notification', 'Waiting for you', 'ينتظرك'],
  ];
  it.each(states)('%s: the face moves and the word is in both languages', (doing, face, en, ar) => {
    expect(live(activityOf(doing))).toEqual({ state: face, animate: true });
    expect(doingWords({ doing }, 'en')).toBe(en);
    expect(doingWords({ doing }, 'ar')).toBe(ar);
    expect(translate('ar', `state.${doing}`)).not.toMatch(/[ً-ٍ]/);
  });
  it('says the step it is on where there is one, in the app’s language', () => {
    const search = [tool('in_progress', 'Search', 'fetch')];
    applyLanguage('en');
    expect(doingWords(replyNow(search), 'en')).toBe('Searching the web for “dates”');
    applyLanguage('ar');
    expect(doingWords(replyNow(search), 'ar')).toContain('يبحث في الويب');
  });
  it('is still while nothing runs', () => {
    expect(live(activityOf(undefined)).state).toBe('idle');
  });
});

describe('no flashing', () => {
  const now = (doing: Doing): Record<string, Now> => ({ a: { doing } });
  const at = (shown: Shown, doing: Doing, t: number) => holdNows(shown, now(doing), t);

  it('keeps a tool of 200 ms on screen for the minimum time, then moves on', () => {
    let s = at({}, 'thinking', 0);
    s = at(s.shown, 'working', 5_000);
    expect(s.shown.a?.now.doing).toBe('working');
    const after = at(s.shown, 'thinking', 5_200);
    expect(after.shown.a?.now.doing).toBe('working');
    expect(after.wake).toBe(MIN_SHOWN_MS - 200);
    expect(at(after.shown, 'thinking', 5_000 + MIN_SHOWN_MS).shown.a?.now.doing).toBe('thinking');
  });
  it('keeps the held state on the reply when a send is confirmed and the reply takes its real id', () => {
    const s = holdNows({}, { a: { doing: 'thinking', replyId: 'local:1' } }, 0);
    expect(holdNows(s.shown, { a: { doing: 'working', replyId: 'm1' } }, 100).shown.a?.now).toEqual({ doing: 'thinking', replyId: 'm1' });
  });
  it('shows waiting for the person, and the end of a turn, at once', () => {
    const s = at({}, 'working', 0);
    expect(at(s.shown, 'waiting', 10).shown.a?.now.doing).toBe('waiting');
    expect(holdNows(s.shown, {}, 10)).toEqual({ shown: {}, wake: 0 });
  });
  it('lets the step change while the state stays, without starting its time again', () => {
    const s = holdNows({}, { a: { doing: 'working', step: 'Reading a file' } }, 0);
    const next = holdNows(s.shown, { a: { doing: 'working', step: 'Searching the web' } }, 600);
    expect(next.shown.a).toEqual({ now: { doing: 'working', step: 'Searching the web' }, since: 0 });
  });
  it('tells a screen reader each change once', () => {
    expect(newLines([], ['Thinking'])).toBe('Thinking');
    expect(newLines(['Thinking'], ['Thinking'])).toBe('');
    expect(newLines(['Noor: Thinking', 'Adel: Working'], ['Noor: Writing', 'Adel: Working'])).toBe('Noor: Writing');
  });
});
