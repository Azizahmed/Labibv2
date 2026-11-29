/**
 * What the host does the same for every platform, through a fake connector in a real core: a person locked out after
 * five wrong pairing codes, `!new`, `!help` and `!stop`, a bot's question and approval asked in the chat and answered
 * by a reply, a file the platform can't take said to be in Labib, and the credentials sealed with the keychain.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DISCORD, STORE_FILE, type ConnectorEnv, type Incoming, type PlatformSpec, type Target } from '../src';
import { channelThreads, fakeFetch, startRig, until, type Rig } from './harness';

const said: { target: Target; text: string }[] = [];
let env: ConnectorEnv | null = null;
const FAKE: PlatformSpec = {
  ...DISCORD,
  make: (e) => {
    env = e;
    return { start: async () => ({ handle: '@fake' }), stop: async () => undefined, sendText: async (target, text) => { said.push({ target, text }); }, sendFile: async () => false };
  },
};
const box = { encrypt: (s: string) => `sealed:${Buffer.from(s).toString('base64')}`, decrypt: (s: string) => Buffer.from(s.replace(/^sealed:/, ''), 'base64').toString() };

let rig: Rig;
let id = '';
let n = 0;
const send = (text: string, userId = 'owner', conversation = 'c1') => {
  const m: Incoming = { id: `m${++n}`, userId, userName: userId, conversation, title: userId, target: { conversation }, text, direct: true, files: [] };
  env!.receive(m);
};
const last = () => said.at(-1)?.text ?? '';
const settle = () => new Promise((r) => setTimeout(r, 60));

beforeAll(async () => {
  rig = await startRig({ fetch: fakeFetch(() => undefined).fetch, platforms: { discord: FAKE }, secretBox: box });
  const c = await rig.host.configure({ platform: 'discord', botId: rig.botId, enabled: true, credentials: { botToken: 'MTIzNDU2Nzg5MDEyMzQ1Njc4.GhIjKl.abcdefghijklmnopqrstuvwxyz0123' } });
  id = c.id;
});
afterAll(async () => { await rig.stop(); });

describe('the chat channels’ host', () => {
  it('seals the credentials with the keychain', () => {
    const file = readFileSync(join(rig.root, 'data', STORE_FILE), 'utf8');
    expect(file).not.toContain('abcdefghijklmnopqrstuvwxyz0123');
    expect(file).toContain('sealed:');
    expect(rig.host.list().channels[0]!.saved).toEqual(['botToken']);
  });

  it('locks a person out after five wrong codes, even from the right one, and lets another pair', async () => {
    for (let i = 0; i < 5; i++) { send('pair 000001', 'mallory'); await settle(); }
    expect(last()).toContain('Too many wrong codes');
    send(`pair ${rig.host.list().channels[0]!.pairingCode}`, 'mallory');
    await settle();
    expect(last()).toContain('Too many wrong codes');
    expect(rig.host.list().channels[0]!.allowedUsers).toEqual([]);
    send(`pair ${rig.host.list().channels[0]!.pairingCode}`, 'owner');
    await until(() => last().includes('Paired'));
    expect(rig.host.list().channels[0]!.allowedUsers).toEqual(['owner']);
  });

  it('starts a new chat with !new, shows help, and stops a turn with !stop', async () => {
    send('hello');
    await until(() => last().startsWith('You said: hello'));
    expect(channelThreads(rig)).toHaveLength(1);
    send('!new');
    await until(() => last().includes('New chat started'));
    send('again');
    await until(() => last().startsWith('You said: again'));
    expect(channelThreads(rig)).toHaveLength(2);
    send('/help');
    await until(() => last().includes('!new starts a new chat'));
    let release!: () => void;
    rig.runtime.reply = () => new Promise<string>((r) => { release = () => r('late'); });
    const cancel = vi.spyOn(rig.core.services.chat, 'cancel');
    send('take your time');
    await until(() => !!release);
    send('!stop');
    await until(() => last().includes('Stopped'));
    expect(cancel).toHaveBeenCalled();
    release();
    cancel.mockRestore();
  });

  it('asks the bot’s question in the chat and answers it with the reply (a number picks an option)', async () => {
    let release!: (s: string) => void;
    rig.runtime.reply = () => new Promise<string>((r) => { release = r; });
    send('ask me something');
    await until(() => !!release);
    const thread = channelThreads(rig).find((t) => t.status === 'running')!;
    const answer = vi.spyOn(rig.core.services.agentBridge, 'answer').mockImplementation(() => ({ ok: true }));
    rig.core.ctx.bus.emit('question.asked', { threadId: thread.id, messageId: 'm', questionId: 'q1', question: 'Which colour?', options: ['Red', 'Blue'] });
    await until(() => last().includes('Which colour?'));
    expect(last()).toContain('1. Red\n2. Blue');
    send('2');
    await until(() => answer.mock.calls.length === 1);
    expect(answer).toHaveBeenCalledWith('q1', 'Blue');
    // an approval: answered with "allow"
    const respond = vi.spyOn(rig.core.services.chat, 'respondPermission').mockImplementation(() => ({ ok: true }));
    rig.core.ctx.bus.emit('permission.requested', { id: 'p1', threadId: thread.id, botId: rig.botId, title: 'Run ls', kind: 'execute', content: [], options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }, { optionId: 'no', name: 'Reject', kind: 'reject_once' }], createdAt: Date.now() });
    await until(() => last().includes('Approval needed: Run ls'));
    send('allow');
    await until(() => last().includes('Allowed'));
    expect(respond).toHaveBeenCalledWith('p1', 'yes', 'discord');
    // a card whose secrets belong in Labib is never filled in here
    rig.core.ctx.bus.emit('question.asked', { threadId: thread.id, messageId: 'm', questionId: 'q2', question: 'Save your card', options: [], form: { kind: 'vault', fields: [] } });
    await until(() => last().includes("Don't send passwords"));
    answer.mockRestore();
    respond.mockRestore();
    release('done');
    await until(() => last() === 'done');
  });

  it('says a file the platform can’t take is in Labib', async () => {
    const file = join(rig.root, 'deck.pptx');
    writeFileSync(file, 'pptx');
    rig.runtime.reply = () => {
      const thread = channelThreads(rig).find((t) => t.status === 'running')!;
      rig.core.services.files.sendToDevices(file, undefined, thread.id);
      return 'Made it.';
    };
    send('make the deck');
    await until(() => last() === 'Made it.');
    expect(said.some((s) => s.text.includes("deck.pptx: Discord doesn't take this kind of file"))).toBe(true);
  });

  it('is removed with its connection', async () => {
    await rig.host.remove(id);
    expect(rig.host.list().channels).toEqual([]);
    expect(rig.host.listening()).toEqual([]);
  });
});
