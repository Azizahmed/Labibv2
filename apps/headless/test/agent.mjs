#!/usr/bin/env node
// An ACP agent over stdio for the end-to-end test: answers "Hello, world" at once, never asks for a permission (a routine
// runs with nobody there to say yes), and `env:NAME` answers what its own environment holds under NAME (`(unset)` if nothing).
import { AGENT_METHODS, CLIENT_METHODS, PROTOCOL_VERSION, agent, ndJsonStream } from '@agentclientprotocol/sdk';
import { Readable, Writable } from 'node:stream';

const MODES = [{ id: 'default', name: 'Default' }, { id: 'yolo', name: 'YOLO', description: 'Approve everything' }];
const MODELS = [{ value: 'fast', name: 'Fast model' }];
const config = () => [{ id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: 'fast', options: MODELS }];

let n = 1;
agent()
  .onRequest(AGENT_METHODS.initialize, async () => ({
    protocolVersion: PROTOCOL_VERSION,
    agentCapabilities: { loadSession: true, promptCapabilities: { image: false, audio: false, embeddedContext: true }, mcpCapabilities: { http: false, sse: false } },
    authMethods: [],
    agentInfo: { name: 'e2e-agent', version: '0.0.1' },
  }))
  .onRequest(AGENT_METHODS.session_new, async () => ({
    sessionId: `e2e-${process.pid}-${n++}`,
    modes: { currentModeId: 'default', availableModes: MODES },
    configOptions: config(),
  }))
  .onRequest(AGENT_METHODS.session_load, async () => ({
    modes: { currentModeId: 'default', availableModes: MODES },
    configOptions: config(),
  }))
  .onRequest(AGENT_METHODS.session_set_mode, async () => ({}))
  .onRequest(AGENT_METHODS.session_set_config_option, async () => ({ configOptions: config() }))
  .onRequest(AGENT_METHODS.authenticate, async () => ({}))
  .onNotification(AGENT_METHODS.session_cancel, async () => {})
  .onRequest(AGENT_METHODS.session_prompt, async ({ params, client }) => {
    const text = params.prompt.filter((b) => b.type === 'text').map((b) => b.text).join('');
    // the core may put its own lines before what the person wrote: the question is the last line
    const last = text.trim().split('\n').pop() ?? '';
    const answer = last.startsWith('env:') ? process.env[last.slice(4)] ?? '(unset)' : 'Hello, world';
    await client.notify(CLIENT_METHODS.session_update, { sessionId: params.sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: answer } } });
    return { stopReason: 'end_turn' };
  })
  .connect(ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)));
