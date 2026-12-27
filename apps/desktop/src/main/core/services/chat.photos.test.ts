/**
 * LABIB: a photo an agent makes shows in its reply as it was made (never re-encoded), goes to the messenger the turn
 * came from, and is not there twice when the agent also sends it as a file.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Bot } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';

let core: Core;
let runtime: FakeRuntime;
let root: string;
let bot: Bot;
let encodes = 0;
const photo = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), Buffer.alloc(700_000, 7)]);

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-photos-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    imageCodec: { encode: () => { encodes++; return { data: 'jjjj', mimeType: 'image/jpeg', width: 1, height: 1 }; } },
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test', log: silentLogger, validate: true, port: 0, quiet: true,
  });
  await core.start();
  bot = core.services.bots.create({ name: 'Painter', providerId: 'codex' } as Parameters<typeof core.services.bots.create>[0]);
});
afterAll(async () => { await core.stop(); rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

/** one turn in which the agent shows the photo, then does `then` */
async function turn(then?: (threadId: string) => void) {
  const thread = core.services.threads.chatFor(bot.id);
  const sent = vi.spyOn(core.services.channels, 'fileSent');
  runtime.reply = (text, sessionId) => {
    if (!text.includes('draw')) return 'ok';
    runtime.hooks.onTurnOp(sessionId, { op: 'part', partIndex: 1, part: { type: 'image', mimeType: 'image/png', data: photo.toString('base64') } });
    then?.(thread.id);
    return 'Here it is.';
  };
  const { userMessage } = core.services.chat.send({ threadId: thread.id, text: 'draw a cat', attachments: [], images: [] });
  await vi.waitFor(() => expect(core.services.threads.messages(thread.id).some((m) => m.role === 'agent' && m.createdAt >= userMessage.createdAt && m.parts.some((p) => p.type === 'image' || p.type === 'file'))).toBe(true));
  await vi.waitFor(() => expect(core.services.threads.require(thread.id).status).toBe('idle'));
  const reply = core.services.threads.messages(thread.id).filter((m) => m.role === 'agent').at(-1)!;
  const calls = sent.mock.calls.map(([, f]) => f);
  sent.mockRestore();
  return { reply, calls };
}

describe('a photo an agent made', () => {
  it('shows in the reply at full quality, and goes to the messenger once', async () => {
    const { reply, calls } = await turn();
    const shown = reply.parts.filter((p) => p.type === 'image');
    expect(shown).toHaveLength(1);
    const p = shown[0]!;
    if (p.type !== 'image') throw new Error('no picture');
    expect(p).toMatchObject({ mimeType: 'image/png', data: '' });
    expect(encodes).toBe(0);
    expect(readFileSync(core.services.files.getRecord(p.fileId!)!.storedPath).equals(photo)).toBe(true);
    expect(calls.map((f) => f.id)).toEqual([p.fileId]);
  });

  it('is not there twice when the agent sends it as a file as well', async () => {
    const path = join(bot.workspace, 'outbox', 'cat.png');
    mkdirSync(join(bot.workspace, 'outbox'), { recursive: true });
    writeFileSync(path, photo);
    const before = core.services.files.list({ limit: 500 }).length;
    const { reply, calls } = await turn((threadId) => core.services.files.sendToDevices(path, 'A cat', threadId, true));
    expect(reply.parts.filter((p) => p.type === 'image')).toEqual([]);
    const files = reply.parts.flatMap((p) => (p.type === 'file' ? [p.file] : []));
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({ name: 'cat.png', caption: 'A cat', mimeType: 'image/png' });
    // one record, under the id the messenger already has
    expect(calls.map((f) => f.id)).toEqual([files[0]!.id]);
    expect(core.services.files.list({ limit: 500 }).length).toBe(before + 1);
    expect(readFileSync(core.services.files.getRecord(files[0]!.id)!.storedPath).equals(photo)).toBe(true);
  });

  it('leaves another file beside the photo', async () => {
    const path = join(bot.workspace, 'outbox', 'other.png');
    writeFileSync(path, Buffer.concat([photo, Buffer.from('x')]));
    const { reply } = await turn((threadId) => core.services.files.sendToDevices(path, undefined, threadId, true));
    expect(reply.parts.map((p) => p.type).filter((t) => t === 'image' || t === 'file').sort()).toEqual(['file', 'image']);
  });
});
