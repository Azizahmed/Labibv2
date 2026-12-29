import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, test } from 'vitest';
import type { GroupMessage, Message, Part } from '@appubot/protocol';
import { blocksOf, clipLength, durationText, failedWords, isBusy, isPictureFile, liveStep, onlyOpening, previewLine, replyHeads, roomHeads, roomRows, rowOf, rowsOf, spotIn, stepWords, stepsTally, waveBars, workedFor, type Row, type RoomRow } from './chatView';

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

  test('a form card is a block of its own, not an option list', () => {
    const q: Part = { type: 'question', questionId: 'q1', question: 'Details?', options: [], form: { kind: 'form', fields: [] } };
    const r = rowOf(msg('a1', 'agent', [q, text('See the card.')]));
    expect(r && r.kind === 'agent' && r.question).toBeUndefined();
    expect(r && r.kind === 'agent' && r.blocks.map((b) => b.kind)).toEqual(['form', 'text']);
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
    // a new agent's greeting, until the person writes
    const hello = msg('a', 'agent', [text('x')]);
    expect(onlyOpening({ messages: [hello], loaded: true, hasMore: false })).toBe(true);
    expect(onlyOpening({ messages: [hello, msg('u', 'user', [text('y')])], loaded: true, hasMore: false })).toBe(false);
    expect(onlyOpening({ messages: [hello], loaded: true, hasMore: true })).toBe(false);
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

describe('a reply’s parts, in order', () => {
  const file = (id: string, name: string, mimeType: string) => ({ id, name, mimeType, size: 10, url: `/files/${id}` });
  const card: Part = { type: 'component', id: 'cmp_1', kind: 'tasks', status: 'ready', props: { items: [] }, rev: 1, text: '**List**' };
  test('words, a card, pictures side by side, a file tile, a page, a form, an app’s line and a lesson', () => {
    const parts: Part[] = [
      text('Here they are:'), card,
      { type: 'image', mimeType: 'image/png', data: 'AAAA' }, { type: 'file', file: file('f1', 'owl.png', 'image/png') },
      { type: 'file', file: file('f2', 'sheet.csv', 'text/csv') },
      { type: 'page', title: 'Report', file: file('f3', 'r.html', 'text/html') },
      { type: 'question', questionId: 'q1', question: 'Details?', options: [], form: { kind: 'form', fields: [] } },
      { type: 'app', appId: 'a', connector: 'Weather', tool: 'show', uri: 'ui://x', input: {}, result: { content: [] }, text: 'Sunny' },
      { type: 'system', text: 'Learned: answer in Arabic', level: 'info', learned: { id: 'l1' } },
      text('Done.'),
    ];
    const b = blocksOf(parts);
    expect(b.map((x) => x.kind)).toEqual(['text', 'card', 'pictures', 'file', 'page', 'form', 'app', 'note', 'text']);
    expect(b[2]).toMatchObject({ pictures: [{ kind: 'data', data: 'AAAA' }, { kind: 'file', file: { name: 'owl.png' } }] });
    expect(b[7]).toMatchObject({ learned: { id: 'l1', state: 'learned', lesson: 'answer in Arabic' } });
    const r = rowOf(msg('a1', 'agent', parts));
    // the words, for previews and copying: the cards are drawn, not read out
    expect(r).toMatchObject({ kind: 'agent', text: 'Here they are:\n\n[Weather · show] Sunny\n\nDone.' });
  });
  test('a question sits where it was asked', () => {
    const q: Part = { type: 'question', questionId: 'q2', question: 'Which?', options: ['A', 'B'], answer: 'A' };
    expect(blocksOf([q, text('A it is.')]).map((x) => x.kind)).toEqual(['question', 'text']);
    expect(blocksOf([q])[0]).toMatchObject({ question: { answered: true, answer: 'A' } });
  });
  test('a reply that only shows a card isn’t "working", nor one that asks', () => {
    expect(rowOf(msg('a1', 'agent', [card], { status: 'streaming' }))).toMatchObject({ working: false });
    expect(rowOf(msg('a2', 'agent', [{ type: 'question', questionId: 'q', question: 'Q?', options: ['x'] }], { status: 'streaming' }))).toMatchObject({ working: false });
  });
  test('the person’s pictures show as themselves, other files as names', () => {
    const r = rowOf(msg('u1', 'user', [text('look'), { type: 'file', file: file('f1', 'a.jpg', 'image/jpeg') }, { type: 'file', file: file('f2', 'b.pdf', 'application/pdf') }]));
    expect(r).toMatchObject({ kind: 'user', files: ['b.pdf'], pictures: [{ kind: 'file' }] });
    expect(isPictureFile({ name: 'x.svg', mimeType: 'image/svg+xml' })).toBe(false);
    expect(isPictureFile({ name: 'x.webp', mimeType: '' })).toBe(true);
  });
  test('a learned line in a system message has Undo', () => {
    const r = rowOf(msg('s1', 'agent', [{ type: 'system', text: 'Learned: x', level: 'info', learned: { id: 'l9', undone: true } }], { via: 'system' }));
    expect(r).toMatchObject({ kind: 'notice', learned: { id: 'l9', state: 'undone', lesson: 'x' } });
  });
});

describe('the work, folded', () => {
  test('how long it worked: its tools’ first start to their last end', () => {
    const t = { ...(tool('c1', 'Run ls', 'completed') as object), startedAt: 1000, endedAt: 9000 } as Part;
    expect(workedFor({ parts: [t], createdAt: 500, updatedAt: 21_000 })).toBe(20_500);
    expect(workedFor({ parts: [text('hi')], createdAt: 0, updatedAt: 5 })).toBeUndefined();
    expect(rowOf(msg('a1', 'agent', [t, text('ok')], { createdAt: 500, updatedAt: 21_000 }))).toMatchObject({ workedMs: 20_500 });
  });
  test('as the line says it, in either language', () => {
    expect(durationText(20_000, 'en')).toBe('20s');
    expect(durationText(62_000, 'en')).toBe('1m 2s');
    expect(durationText(3_720_000, 'en')).toBe('1h 2m');
    expect(durationText(20_000, 'ar')).toBe('20 ث');
    expect(durationText(200, 'en')).toBe('1s');
  });
  test('the step that runs now', () => {
    expect(liveStep([{ id: 'a', text: 'A', status: 'done' }, { id: 'b', text: 'B', status: 'running' }])?.id).toBe('b');
    expect(liveStep([{ id: 'a', text: 'A', status: 'done' }])).toBeUndefined();
  });
  test('a step says its verb in Arabic, the command kept in its own order (as the window does)', () => {
    expect(stepWords('Ran npm test', 'ar')).toBe('شغّل \u2068npm test\u2069');
    expect(stepWords('Read a file', 'ar')).toBe('قرأ ملفا');
    expect(stepWords('Ran npm test', 'en')).toBe('Ran npm test');
    expect(stepWords('Rang the bell', 'ar')).toBe('Rang the bell');
  });
  test('a run of bubbles joins at its corners', () => {
    expect([0, 1, 2].map((i) => spotIn(i, 3))).toEqual(['first', 'middle', 'last']);
    expect(spotIn(0, 1)).toBe('only');
  });
});

describe('a failed turn’s own words', () => {
  test('the core’s refusals read in Arabic, numbers kept whole; the agent’s words stay as they came', () => {
    const full = 'Your cloud computer has 64 agent sessions with programs still running. Stop a bot’s background work, or wait for it to finish, and try again.';
    expect(failedWords(full, 'ar')).toContain('بلغ كمبيوترك السحابي حدّه من جلسات الوكلاء، وهو \u206864\u2069');
    expect(failedWords(full, 'en')).toBe(full);
    // the same turn's line in the agents list: Arabic all through; an answer that only begins with the word stays as written
    const busy = 'Error: Your cloud computer is already running 3 agents at once. Wait for one to finish, or stop it, and try again.';
    expect(previewLine(busy, 'ar', true)).toMatch(/^لم يتمكن الوكيل من الإكمال: وصل عدد/);
    expect(previewLine(busy, 'ar', true)).not.toMatch(/[A-Za-z]/);
    expect(previewLine('Error: no such file', 'en', false)).toBe('Error: no such file');
    expect(failedWords('Your cloud computer is already running 3 bots at once. Wait for one to finish, or stop it, and try again.', 'ar')).not.toMatch(/[A-Za-z]/);
    expect(failedWords('Your cloud computer is already running 3 agents at once. Wait for one to finish, or stop it, and try again.', 'ar')).not.toMatch(/[A-Za-z]/);
    expect(failedWords('ECONNRESET', 'ar')).toBe('ECONNRESET');
  });
  test('a form card’s refusals from the computer read in Arabic too (ui/forms/FormCard.tsx)', () => {
    expect(failedWords('Write the expiry date as MM/YY.', 'ar')).toBe('اكتب تاريخ الانتهاء بصيغة MM/YY.');
    expect(failedWords('A card number has 12 to 19 digits.', 'ar')).toBe('رقم البطاقة من 12 إلى 19 رقما.');
    expect(failedWords('Write the expiry date as MM/YY.', 'en')).toBe('Write the expiry date as MM/YY.');
    const card = readFileSync(join(__dirname, '../ui/forms/FormCard.tsx'), 'utf8');
    expect(card).not.toContain("setError(r.message || t('form.failed'))");
    expect(card).toContain('failedWords(message, lang)');
  });
});

describe("the chat's look on the phone (wave 3 #1)", () => {
  const agent = (id: string, from?: string): Row => ({ kind: 'agent', id, text: 'hi', blocks: [], steps: [], streaming: false, working: false, stopped: false, ...(from ? { from } : {}), createdAt: 0 });
  const user = (id: string): Row => ({ kind: 'user', id, text: 'hi', files: [], pictures: [], state: 'sent', createdAt: 0 });

  it('names the agent over its first reply, and again only when another agent answers', () => {
    expect([...replyHeads([user('u1'), agent('a1'), user('u2'), agent('a2'), agent('a3', 'Ledger'), user('u3'), agent('a4')])]).toEqual(['a1', 'a3', 'a4']);
  });

  it("names a room's bot over the first of its run", () => {
    const r = (id: string, author: RoomRow['author'], botId?: string): RoomRow => ({ id, author, name: botId ?? 'You', text: 'x', createdAt: 0, sending: false, ...(botId ? { botId } : {}) });
    expect([...roomHeads([r('1', 'you'), r('2', 'bot', 'a'), r('3', 'bot', 'a'), r('4', 'bot', 'b'), r('5', 'you'), r('6', 'bot', 'b')])]).toEqual(['2', '4', '6']);
  });

  it("shows a spoken message as its words alone: no waveform (voices stay out of the chat, feedback 2026-12-21)", () => {
    const m = { id: 'm1', threadId: 't', role: 'user', via: 'phone', status: 'complete', createdAt: 0, updatedAt: 0, parts: [
      { type: 'voice', file: { id: 'f_rec', name: 'r.ogg', mimeType: 'audio/ogg', size: 1, url: '/f' }, durationMs: 4_000, kind: 'recording', transcript: 'وش عندي مهام؟' },
      { type: 'text', text: 'وش عندي مهام؟' },
    ] } as unknown as Message;
    const row = rowOf(m);
    expect(row).toMatchObject({ kind: 'user', text: 'وش عندي مهام؟' });
    expect(row).not.toHaveProperty('voice');
    expect(clipLength(4_000)).toBe('0:04');
    const bars = waveBars('f_rec');
    expect(bars).toHaveLength(28);
    expect(bars).toEqual(waveBars('f_rec'));
    expect(Math.min(...bars)).toBeGreaterThanOrEqual(0.2);
    expect(Math.max(...bars)).toBeLessThanOrEqual(1);
  });

  it("draws your bubble in your messages' own colour and the agent's reply in a soft raised card", () => {
    const src = readFileSync(join(__dirname, '../ui/Bubbles.tsx'), 'utf8');
    expect(src).not.toContain('sentBubble');
    expect(src).toMatch(/mine: \{[^}]*backgroundColor: t\.c\.sent/);
    expect(src).toMatch(/reply: \{[^}]*backgroundColor: t\.c\.raised/);
    expect(src).toContain("t('chat.look.worked', { time: durationText(workedMs, lang) })");
  });
});
