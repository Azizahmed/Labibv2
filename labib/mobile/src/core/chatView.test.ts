import { describe, expect, test } from 'vitest';
import type { GroupMessage, Message, Part } from '@appubot/protocol';
import { isBusy, roomRows, rowOf, rowsOf, stepsTally } from './chatView';

const msg = (id: string, role: Message['role'], parts: Part[], over: Partial<Message> = {}): Message => ({ id, threadId: 't1', role, parts, status: 'complete', via: 'desktop', createdAt: 1, updatedAt: 1, ...over });
const text = (t: string): Part => ({ type: 'text', text: t });
const tool = (id: string, title: string, status: 'pending' | 'in_progress' | 'completed' | 'failed', kind: 'execute' | 'read' = 'execute', rawInput?: unknown): Part =>
  ({ type: 'tool_call', toolCallId: id, title, kind, status, content: [], locations: [], rawInput });

describe('the person’s messages', () => {
  test('words, with the desktop’s "Files:" lines as chips', () => {
    const r = rowOf(msg('u1', 'user', [text('look at this\nFiles: /Users/a/report.pdf')]));
    expect(r).toMatchObject({ kind: 'user', text: 'look at this', files: ['report.pdf'], state: 'sent' });
  });
  test('a local copy still on its way, and one that failed', () => {
    expect(rowOf(msg('local:1', 'user', [text('hi')]))).toMatchObject({ state: 'sending' });
    expect(rowOf(msg('local:1', 'user', [text('hi')]), new Set(['local:1']))).toMatchObject({ state: 'failed' });
  });
  test('a spoken message reads as what was said', () => {
    const voice: Part = { type: 'voice', kind: 'recording', durationMs: 1000, transcript: 'hello there', file: { id: 'f', name: 'v', mimeType: 'audio/ogg', size: 1, url: '/files/f' } };
    expect(rowOf(msg('u2', 'user', [voice]))).toMatchObject({ text: 'hello there' });
  });
  test('an empty one is nothing to draw', () => {
    expect(rowOf(msg('u3', 'user', []))).toBeNull();
  });
});

describe('the bot’s reply', () => {
  test('its words, its tool calls folded into steps in chat-core’s sentences', () => {
    const r = rowOf(msg('a1', 'agent', [
      tool('c1', 'Run ls', 'completed', 'execute', { command: 'ls -la' }),
      tool('c2', 'Read /a/b/c.ts', 'failed', 'read', { file_path: '/a/b/c.ts' }),
      text('Done.'),
    ]));
    expect(r?.kind).toBe('agent');
    if (r?.kind !== 'agent') return;
    expect(r.text).toBe('Done.');
    expect(r.steps).toEqual([
      { id: 'c1', text: expect.stringMatching(/^Ran /), status: 'done' },
      { id: 'c2', text: expect.stringMatching(/^Read /), status: 'failed' },
    ]);
    expect(stepsTally(r.steps)).toEqual({ count: 2, running: 0, failed: 1 });
  });

  test('a connector’s app (MCP Apps) reads as one plain line: the app, then the tool’s words', () => {
    const app: Part = { type: 'app', appId: 'app_1', connector: 'Weather', tool: 'show_weather', title: 'Show weather', uri: 'ui://weather/view', input: { city: 'Riyadh' }, result: { content: [{ type: 'text', text: 'Sunny' }] }, text: 'Sunny in\nRiyadh, 31°C' };
    const r = rowOf(msg('a9', 'agent', [app, text('Here it is.')]));
    expect(r).toMatchObject({ kind: 'agent', text: '[Weather · Show weather] Sunny in Riyadh, 31°C\n\nHere it is.' });
    expect(rowOf(msg('a10', 'agent', [{ ...app, title: undefined, text: '' }]))).toMatchObject({ text: '[Weather · show_weather]' });
  });

  test('while it streams: a running step, and "working" until it says something', () => {
    const r = rowOf(msg('a1', 'agent', [tool('c1', 'Run ls', 'in_progress')], { status: 'streaming' }));
    expect(r).toMatchObject({ kind: 'agent', streaming: true, working: true });
    if (r?.kind === 'agent') expect(r.steps[0]!.status).toBe('running');
    expect(rowOf(msg('a1', 'agent', [text('Hi')], { status: 'streaming' }))).toMatchObject({ working: false, streaming: true });
  });

  test('a step left unfinished by a stopped turn does not spin for ever', () => {
    const r = rowOf(msg('a1', 'agent', [tool('c1', 'Run ls', 'in_progress')], { status: 'cancelled' }));
    if (r?.kind === 'agent') expect(r.steps[0]!.status).toBe('done');
  });

  test('thoughts are not shown; an empty finished reply is nothing', () => {
    expect(rowOf(msg('a1', 'agent', [{ type: 'thought', text: 'hmm' }]))).toBeNull();
  });

  test('errors, stops and questions', () => {
    expect(rowOf(msg('a1', 'agent', [text('Partial')], { status: 'error', error: 'out of credit' }))).toMatchObject({ error: 'out of credit' });
    expect(rowOf(msg('a1', 'agent', [text('Partial')], { status: 'cancelled' }))).toMatchObject({ stopped: true });
    const q: Part = { type: 'question', questionId: 'q1', question: 'Which one?', options: ['A', 'B'] };
    expect(rowOf(msg('a1', 'agent', [q], { status: 'streaming' }))).toMatchObject({ question: { id: 'q1', text: 'Which one?', options: ['A', 'B'], answered: false } });
    expect(rowOf(msg('a1', 'agent', [{ ...q, answer: 'A' } as Part]))).toMatchObject({ question: { answered: true } });
  });

  test('a form card is the computer’s to fill in, not an option list', () => {
    const q: Part = { type: 'question', questionId: 'q1', question: 'Details?', options: [], form: { kind: 'form', fields: [] } };
    const r = rowOf(msg('a1', 'agent', [q, text('See the card.')]));
    expect(r && r.kind === 'agent' && r.question).toBeUndefined();
  });

  test('a hand-off names the other bot', () => {
    expect(rowOf(msg('a1', 'agent', [text('Mine')], { from: { botId: 'b2', name: 'Writer' } }))).toMatchObject({ from: 'Writer' });
  });

  test('a system notice', () => {
    expect(rowOf(msg('s1', 'agent', [{ type: 'system', text: 'Paused', level: 'warning' }], { via: 'system' }))).toMatchObject({ kind: 'notice', text: 'Paused', level: 'warning' });
  });
});

describe('a thread', () => {
  test('rows in order, busy while a reply streams', () => {
    const list = [msg('u', 'user', [text('hi')]), msg('a', 'agent', [text('...')], { status: 'streaming' })];
    expect(rowsOf(list).map((r) => r.kind)).toEqual(['user', 'agent']);
    expect(isBusy(list)).toBe(true);
    expect(isBusy([msg('a', 'agent', [text('x')])])).toBe(false);
  });
});

describe('a room', () => {
  const gm = (id: string, from: GroupMessage['from'], t: string): GroupMessage => ({ id, groupId: 'g', from, text: t, mentions: [], hop: 0, createdAt: 1 });
  test('who said what; a bot that stayed quiet leaves nothing', () => {
    const rows = roomRows([
      gm('1', { kind: 'user' }, 'hello team'),
      gm('2', { kind: 'bot', botId: 'b1', name: 'Scout' }, 'On it.'),
      gm('3', { kind: 'bot', botId: 'b2', name: 'Writer' }, 'NO_REPLY'),
      gm('4', { kind: 'system' }, 'Paused after 8 messages'),
    ], 'You');
    expect(rows.map((r) => [r.author, r.name, r.text])).toEqual([
      ['you', 'You', 'hello team'], ['bot', 'Scout', 'On it.'], ['system', expect.any(String), 'Paused after 8 messages'],
    ]);
  });
});
