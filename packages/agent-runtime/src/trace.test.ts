// LABIB: the developer Inspector's tap (`CreateSessionOptions.trace`): every JSON-RPC message of a session, as it passes
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createAgentRuntime, type AgentRuntime } from './index';

const FAKE = resolve(fileURLToPath(new URL('.', import.meta.url)), '../test/fake-agent.mjs');

type Msg = { id?: number | string; method?: string; params?: { update?: { sessionUpdate?: string }; mcpServers?: unknown }; result?: { stopReason?: string; outcome?: unknown } };

describe('the session tap (the Inspector)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'appubot-trace-'));
  let runtime: AgentRuntime | undefined;
  afterEach(async () => { await runtime?.shutdown(); runtime = undefined; });
  afterAll(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

  const make = (): AgentRuntime => {
    const rt = createAgentRuntime({ hooks: { requestPermission: async () => 'allow', onTurnOp: () => {}, onSessionState: () => {}, log: () => {} } });
    rt.setProviders([{ id: 'fake', name: 'Fake', command: '$node', args: [FAKE], env: {} }]);
    return rt;
  };

  it('sees the handshake, the prompt, each session/update, the permission asked and answered, and the stop reason, unchanged', async () => {
    runtime = make();
    const seen: { dir: 'send' | 'recv'; msg: Msg }[] = [];
    const info = await runtime.createSession({ providerId: 'fake', cwd: dir, trace: (d, msg) => seen.push({ dir: d, msg: msg as Msg }) });
    const res = await runtime.prompt(info.id, [{ type: 'text', text: 'hello' }]);
    expect(res.stopReason).toBe('end_turn');

    const sent = seen.filter((s) => s.dir === 'send').map((s) => s.msg);
    const got = seen.filter((s) => s.dir === 'recv').map((s) => s.msg);
    expect(sent.map((m) => m.method).filter(Boolean)).toEqual(expect.arrayContaining(['initialize', 'session/new', 'session/prompt']));
    const updates = got.filter((m) => m.method === 'session/update').map((m) => m.params?.update?.sessionUpdate);
    expect(updates).toEqual(expect.arrayContaining(['agent_thought_chunk', 'agent_message_chunk', 'tool_call', 'tool_call_update', 'plan']));
    // the agent asks, and the answer goes back with the request's id
    const ask = got.find((m) => m.method === 'session/request_permission')!;
    expect(ask).toBeTruthy();
    expect(sent.find((m) => m.id === ask.id && !m.method)?.result?.outcome).toEqual({ outcome: 'selected', optionId: 'allow' });
    // the prompt's own answer: its stop reason
    const prompt = sent.find((m) => m.method === 'session/prompt')!;
    expect(got.find((m) => m.id === prompt.id && !m.method)?.result?.stopReason).toBe('end_turn');
  }, 30_000);

  it('never breaks the session when the tap throws', async () => {
    runtime = make();
    const info = await runtime.createSession({ providerId: 'fake', cwd: dir, trace: () => { throw new Error('boom'); } });
    expect((await runtime.prompt(info.id, [{ type: 'text', text: 'hello' }])).stopReason).toBe('end_turn');
  }, 30_000);
});
