import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { Recorder, SETTINGS_FILE, createInspectorHost } from '../src';

const read = (r: Recorder, p: Partial<{ threadId: string; after: number; waitMs: number; limit: number }> = {}) => r.read({ after: 0, waitMs: 0, limit: 1000, ...p });
const update = (sessionId: string, update: Record<string, unknown>) => ({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update } });

describe('the recorder', () => {
  it('keeps nothing and copies nothing while off', async () => {
    const r = new Recorder();
    let touched = false;
    const msg = new Proxy({}, { get: () => { touched = true; return undefined; }, ownKeys: () => { touched = true; return []; } });
    r.acp('t1', 'recv', msg);
    r.life('t1', 'started', {});
    expect(r.gateway('t1', 'b1', 'agent.say', {})).toBeUndefined();
    expect(touched).toBe(false);
    expect((await read(r)).events).toEqual([]);
    expect(r.status()).toEqual({ enabled: false, events: 0, threads: 0 });
  });

  it('records a turn: the prompt, the updates (chunks merged), the permission and its answer, the stop reason with the turn’s time', async () => {
    let now = 1000;
    const r = new Recorder({ now: () => now });
    r.setEnabled(true);
    r.noteSession('t1', 'b1', 'tok-abcdef123456');
    r.acp('t1', 'send', { jsonrpc: '2.0', id: 3, method: 'session/prompt', params: { sessionId: 's1', prompt: [{ type: 'text', text: 'hello there' }, { type: 'image', mimeType: 'image/png', data: 'AAAA' }] } });
    now += 10;
    r.acp('t1', 'recv', update('s1', { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Thinking' } }));
    r.acp('t1', 'recv', update('s1', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hel' } }));
    r.acp('t1', 'recv', update('s1', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'lo, ' } }));
    r.acp('t1', 'recv', update('s1', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'world' } }));
    r.acp('t1', 'recv', update('s1', { sessionUpdate: 'tool_call', toolCallId: 'c1', title: 'Write file', kind: 'edit', status: 'pending', rawInput: { path: '/tmp/a' } }));
    r.acp('t1', 'recv', { jsonrpc: '2.0', id: 0, method: 'session/request_permission', params: { sessionId: 's1', toolCall: { toolCallId: 'c1', title: 'Write file' }, options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }] } });
    now += 5;
    r.acp('t1', 'send', { jsonrpc: '2.0', id: 0, result: { outcome: { outcome: 'selected', optionId: 'allow' } } });
    r.acp('t1', 'recv', update('s1', { sessionUpdate: 'tool_call_update', toolCallId: 'c1', status: 'completed', rawOutput: { ok: true } }));
    r.acp('t1', 'recv', update('s1', { sessionUpdate: 'plan', entries: [{ content: 'a', status: 'completed' }, { content: 'b', status: 'pending' }] }));
    now += 1200;
    r.acp('t1', 'recv', { jsonrpc: '2.0', id: 3, result: { stopReason: 'end_turn', usage: { inputTokens: 10 } } });

    const { events, seq, enabled } = await read(r, { threadId: 't1' });
    expect(enabled).toBe(true);
    expect(events.map((e) => [e.kind, e.label])).toEqual([
      ['prompt', 'hello there [image]'],
      ['thought', 'Thinking'],
      ['message', 'Hello, world'],
      ['tool', 'tool_call Write file (edit) · pending'],
      ['permission', 'asks: Write file'],
      ['permission', 'answer: allow'],
      ['tool', 'tool_call_update c1 · completed'],
      ['plan', 'plan · 1/2 done'],
      ['result', 'stop: end_turn'],
    ]);
    const message = events[2]!;
    expect(message.count).toBe(3);
    expect((message.data as any).params.update.content.text).toBe('Hello, world');
    expect(events.every((e) => e.threadId === 't1' && e.botId === 'b1' && e.source === 'acp')).toBe(true);
    expect(events[5]).toMatchObject({ dir: 'send', method: 'session/request_permission', durationMs: 5 });
    expect(events[8]).toMatchObject({ dir: 'recv', method: 'session/prompt', rpcId: 3, durationMs: 1215 });
    expect(seq).toBe(Math.max(...events.map((e) => e.seq)));
    // read again from where it left: nothing new
    expect((await read(r, { threadId: 't1', after: seq })).events).toEqual([]);
  });

  it('answers an error, and the session’s life, and a bot’s gateway call with its time', async () => {
    let now = 0;
    const r = new Recorder({ now: () => now });
    r.setEnabled(true);
    r.acp('t1', 'send', { jsonrpc: '2.0', id: 7, method: 'session/set_model', params: { sessionId: 's1', modelId: 'opus' } });
    r.acp('t1', 'recv', { jsonrpc: '2.0', id: 7, error: { code: -32602, message: 'No such model' } });
    r.life('t1', 'started', { sessionId: 's1', providerId: 'claude-code', modelId: 'sonnet', resumed: false, pid: 42, mcpServers: [{ name: 'appubot', env: { APPUBOT_TOKEN: 'tok-zzzzzzzz' } }] });
    const done = r.gateway('t1', 'b1', 'agent.ask', { question: 'Which one?' })!;
    now += 250;
    done({ answer: 'the first' });
    const fail = r.gateway('t1', 'b1', 'agent.vault.fill', { id: 'v1', field: 'password' })!;
    fail(undefined, { code: 'forbidden', message: 'not allowed' });
    const { events } = await read(r);
    expect(events.map((e) => [e.source, e.kind, e.label])).toEqual([
      ['acp', 'rpc', 'session/set_model → opus'],
      ['acp', 'error', 'session/set_model: No such model (-32602)'],
      ['life', 'life', 'session started · claude-code · model sonnet · pid 42 · MCP: appubot'],
      ['gateway', 'gateway', 'agent.ask {"question":"Which one?"}'],
      ['gateway', 'gateway', 'agent.ask ✓ {"answer":"the first"}'],
      ['gateway', 'gateway', 'agent.vault.fill {"id":"v1","field":"password"}'],
      ['gateway', 'error', 'agent.vault.fill: not allowed (forbidden)'],
    ]);
    expect(events[4]!.durationMs).toBe(250);
    expect(events[4]!.rpcId).toBe(events[3]!.rpcId);
    expect(JSON.stringify(events)).not.toContain('tok-zzzzzzzz');
  });

  it('never keeps a known secret, the session’s token or one the computer knows', async () => {
    const r = new Recorder({ secrets: () => ['vault-secret-value-1'] });
    r.setEnabled(true);
    r.noteSession('t1', 'b1', 'agent-token-abcdef');
    r.acp('t1', 'send', { jsonrpc: '2.0', id: 1, method: 'session/prompt', params: { prompt: [{ type: 'text', text: 'use agent-token-abcdef and vault-secret-value-1' }] } });
    r.acp('t1', 'recv', update('s1', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ok vault-secret-' } }));
    r.acp('t1', 'recv', update('s1', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'value-1 done' } }));
    const all = JSON.stringify((await read(r)).events);
    expect(all).not.toContain('agent-token-abcdef');
    expect(all).not.toContain('vault-secret-value-1');
    // a secret split over two chunks is caught once the merged text holds it whole
    expect(all).toContain('ok [redacted] done');
  });

  it('keeps a bounded number of entries per chat and of chats, the oldest going first', async () => {
    const r = new Recorder({ perThread: 3, maxThreads: 2 });
    r.setEnabled(true);
    for (let i = 0; i < 5; i++) r.acp('t1', 'send', { jsonrpc: '2.0', method: `x/${i}` });
    expect((await read(r, { threadId: 't1' })).events.map((e) => e.method)).toEqual(['x/2', 'x/3', 'x/4']);
    r.acp('t2', 'send', { jsonrpc: '2.0', method: 'y' });
    r.acp('t3', 'send', { jsonrpc: '2.0', method: 'z' });
    expect(r.status()).toMatchObject({ threads: 2, events: 2 });
    expect((await read(r, { threadId: 't1' })).events).toEqual([]);
  });

  it('reads every chat in order, page by page', async () => {
    const r = new Recorder();
    r.setEnabled(true);
    r.acp('a', 'send', { jsonrpc: '2.0', method: 'a1' });
    r.acp('b', 'send', { jsonrpc: '2.0', method: 'b1' });
    r.acp('a', 'send', { jsonrpc: '2.0', method: 'a2' });
    const first = await read(r, { limit: 2 });
    expect(first.events.map((e) => e.method)).toEqual(['a1', 'b1']);
    expect(first.more).toBe(true);
    const next = await read(r, { after: first.seq });
    expect(next.events.map((e) => e.method)).toEqual(['a2']);
    expect(next.more).toBe(false);
  });

  it('waits for the next entry (the live view), only of the chat it reads, and answers at once when switched off', async () => {
    const r = new Recorder({ batchMs: 5 });
    r.setEnabled(true);
    const other = read(r, { threadId: 't2', waitMs: 2000 });
    const mine = read(r, { threadId: 't1', waitMs: 2000 });
    setTimeout(() => r.acp('t1', 'send', { jsonrpc: '2.0', method: 'hello' }), 20);
    expect((await mine).events.map((e) => e.method)).toEqual(['hello']);
    const waiting = read(r, { threadId: 't1', after: 99, waitMs: 2000 });
    r.setEnabled(false);
    expect(await waiting).toMatchObject({ enabled: false, events: [] });
    expect((await other).events).toEqual([]);
    // off forgets what it kept
    r.setEnabled(true);
    expect((await read(r)).events).toEqual([]);
  });

  it('gives up waiting after waitMs', async () => {
    const r = new Recorder();
    r.setEnabled(true);
    const t = Date.now();
    expect((await read(r, { waitMs: 50 })).events).toEqual([]);
    expect(Date.now() - t).toBeGreaterThanOrEqual(45);
  });
});

describe('the host', () => {
  const dir = mkdtempSync(join(tmpdir(), 'labib-inspector-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('remembers whether it is on across restarts, and clears a chat or all', async () => {
    const a = createInspectorHost({ dataDir: dir });
    expect(a.set({})).toEqual({ enabled: false, events: 0, threads: 0 });
    a.set({ enabled: true });
    expect(JSON.parse(readFileSync(join(dir, SETTINGS_FILE), 'utf8'))).toEqual({ enabled: true });
    const { trace } = a.session({ threadId: 't1', botId: 'b1', providerId: 'claude-code', token: 'tok-123456789' });
    trace!('send', { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    a.lifecycle('t2', 'idle', { sessionId: 's2' });
    expect(a.call({ threadId: 't1', botId: 'b1' }, 'agent.say', { text: 'hi' })).toBeTypeOf('function');
    expect(a.call(undefined, 'agent.say', {})).toBeUndefined();
    expect(a.set({ clear: true, threadId: 't2' })).toEqual({ enabled: true, events: 2, threads: 1 });
    expect(a.set({ clear: true })).toEqual({ enabled: true, events: 0, threads: 0 });
    const b = createInspectorHost({ dataDir: dir });
    expect(b.recorder.enabled).toBe(true);
    b.set({ enabled: false });
    expect(createInspectorHost({ dataDir: dir }).recorder.enabled).toBe(false);
  });
});
