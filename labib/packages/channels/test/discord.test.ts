/**
 * Discord over its Gateway against a fake Discord: REST through `deps.fetch`, the Gateway through the host's socket
 * factory (Hello, Identify with the two intents, Ready, heartbeats, MESSAGE_CREATE, a resume after a drop, a refused
 * token). Pairing, a DM and a mention becoming turns in threads of their own, the reply quoting the message, files
 * the bot sends mid-turn as attachments, and stop and start.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DISCORD_INTENTS } from '../src';
import { channelThreads, fakeFetch, fakeSockets, startRig, until, type Hit, type Rig, type FakeSocket } from './harness';

const TOKEN = 'MTIzNDU2Nzg5MDEyMzQ1Njc4.GhIjKl.abcdefghijklmnopqrstuvwxyz0123';
const sockets = fakeSockets();
let seq = 0;
sockets.onOpen((s) => s.push({ op: 10, d: { heartbeat_interval: 60_000 } }));
const discord = fakeFetch((h: Hit) => {
  if (h.url.host === 'cdn.discord.test') return new TextEncoder().encode('picture bytes');
  if (h.headers.get('authorization') !== `Bot ${TOKEN}`) return new Response(JSON.stringify({ message: '401: Unauthorized', code: 0 }), { status: 401 });
  const path = h.url.pathname.replace('/api/v10', '');
  if (path === '/users/@me') return { id: '900', username: 'ledger' };
  if (path === '/gateway/bot') return { url: 'wss://gateway.discord.test', shards: 1 };
  if (/^\/channels\/\d+\/messages$/.test(path)) return { id: String(1000 + discord.hits.length), channel_id: path.split('/')[2] };
  if (/^\/channels\/\d+\/typing$/.test(path)) return new Response(null, { status: 204 });
  return undefined;
});
const messages = () => discord.hits.filter((h) => h.method === 'POST' && /\/messages$/.test(h.url.pathname));
const textOf = (h: Hit) => (h.json as { content?: string } | undefined)?.content ?? JSON.parse(String(h.form?.get('payload_json') ?? '{}')).content;

let rig: Rig;
let id = '';
let gw: FakeSocket;
let n = 0;
const dispatch = (t: string, d: unknown) => gw.push({ op: 0, t, s: ++seq, d });
const dm = (content: string, author = { id: '42', username: 'sam' }, extra: Record<string, unknown> = {}) =>
  dispatch('MESSAGE_CREATE', { id: String(5000 + ++n), channel_id: '777', content, author, mentions: [], attachments: [], ...extra });

/** Discord's side of a connection: Ready once it identifies (or Resumed once it resumes) */
async function handshake(s: FakeSocket): Promise<void> {
  await until(() => s.sent.some((m) => m.op === 2 || m.op === 6));
  const first = s.sent.find((m) => m.op === 2 || m.op === 6)!;
  if (first.op === 2) s.push({ op: 0, t: 'READY', s: ++seq, d: { session_id: 'sess1', resume_gateway_url: 'wss://resume.discord.test', user: { id: '900' } } });
  else s.push({ op: 0, t: 'RESUMED', s: ++seq, d: null });
}

beforeAll(async () => {
  rig = await startRig({ fetch: discord.fetch, socket: sockets.factory });
});
afterAll(async () => { await rig.stop(); });

describe('Discord', () => {
  it('identifies with the DM and server-message intents and connects', async () => {
    const configuring = rig.host.configure({ platform: 'discord', botId: rig.botId, enabled: true, credentials: { botToken: TOKEN } });
    await until(() => sockets.all.length === 1);
    gw = sockets.all[0]!;
    expect(gw.url).toBe('wss://gateway.discord.test/?v=10&encoding=json');
    await handshake(gw);
    const c = await configuring;
    id = c.id;
    expect(c).toMatchObject({ status: 'running', handle: '@ledger' });
    expect(gw.sent.find((m) => m.op === 2)!.d).toMatchObject({ token: TOKEN, intents: DISCORD_INTENTS });
    expect(DISCORD_INTENTS).toBe(4608);
  });

  it('answers a stranger with how to pair, and pairs with the code', async () => {
    dm('hi');
    await until(() => messages().length === 1);
    expect(textOf(messages()[0]!)).toContain('This Labib is private');
    expect(channelThreads(rig)).toHaveLength(0);
    dm(`pair ${rig.host.list().channels[0]!.pairingCode}`);
    await until(() => messages().length === 2);
    expect(textOf(messages()[1]!)).toContain('Paired');
    expect(rig.host.list().channels[0]!.allowedUsers).toEqual(['42']);
  });

  it('turns a DM into a turn in its thread, shows typing, and replies quoting the message', async () => {
    dm('how are **things**');
    await until(() => messages().length === 3);
    const reply = messages()[2]!.json as { content: string; message_reference?: { message_id: string }; allowed_mentions: unknown };
    expect(reply.content).toBe('You said: how are **things**. Here is **bold** and a [link](https://example.com).');
    expect(reply.message_reference?.message_id).toBe(String(5000 + n));
    expect(reply.allowed_mentions).toEqual({ parse: [] });
    expect(discord.hits.some((h) => h.url.pathname.endsWith('/channels/777/typing'))).toBe(true);
    expect(channelThreads(rig).map((t) => t.channel)).toEqual([`${id}:777`]);
  });

  it('hears a mention in a server only when it names the bot, in that channel’s own thread', async () => {
    const before = messages().length;
    dispatch('MESSAGE_CREATE', { id: '6001', channel_id: '888', guild_id: '1', content: 'just chatting', author: { id: '42', username: 'sam' }, mentions: [], attachments: [] });
    dispatch('MESSAGE_CREATE', { id: '6002', channel_id: '888', guild_id: '1', content: '<@900> summarise', author: { id: '42', username: 'sam' }, mentions: [{ id: '900' }], attachments: [] });
    await until(() => messages().length === before + 1);
    expect(textOf(messages().at(-1)!)).toBe('You said: summarise. Here is **bold** and a [link](https://example.com).');
    expect(messages().at(-1)!.url.pathname).toContain('/channels/888/');
    expect(channelThreads(rig).map((t) => t.channel).sort()).toEqual([`${id}:777`, `${id}:888`]);
    // bots (itself included) are never heard
    dispatch('MESSAGE_CREATE', { id: '6003', channel_id: '777', content: 'beep', author: { id: '900', username: 'ledger', bot: true }, mentions: [], attachments: [] });
    await new Promise((r) => setTimeout(r, 100));
    expect(messages()).toHaveLength(before + 1);
  });

  it('takes an attachment in and sends a file the bot makes as one', async () => {
    const out = join(rig.root, 'chart.png');
    writeFileSync(out, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    rig.runtime.reply = (text) => {
      const thread = channelThreads(rig).find((t) => t.channel === `${id}:777`)!;
      if (text.includes('chart')) rig.core.services.files.sendToDevices(out, 'The chart', thread.id);
      return 'Here.';
    };
    const before = messages().length;
    dm('make a chart of this', undefined, { attachments: [{ id: 'a1', filename: 'data.png', content_type: 'image/png', size: 13, url: 'https://cdn.discord.test/a1/data.png' }] });
    await until(() => messages().length === before + 2);
    const upload = messages().find((h) => h.form)!;
    expect(JSON.parse(String(upload.form!.get('payload_json')))).toMatchObject({ content: 'The chart', attachments: [{ id: 0, filename: 'chart.png' }] });
    expect((upload.form!.get('files[0]') as File).name).toBe('chart.png');
    expect(textOf(messages().at(-1)!)).toBe('Here.');
    // the photo it was sent came along to the bot
    const prompt = rig.runtime.prompts.at(-1)!.blocks;
    expect(JSON.stringify(prompt)).toContain('data.png');
  });

  it('resumes after the connection drops, and stops for good on a refused token', async () => {
    gw.drop(1006);
    await until(() => sockets.all.length === 2);
    const again = sockets.all[1]!;
    expect(again.url).toBe('wss://resume.discord.test/?v=10&encoding=json');
    await handshake(again);
    expect(again.sent.find((m) => m.op === 6)!.d).toMatchObject({ token: TOKEN, session_id: 'sess1' });
    gw = again;
    expect(rig.host.listening()).toEqual([id]);
    gw.drop(4004);
    await until(() => rig.host.list().channels[0]!.status === 'error');
    expect(rig.host.list().channels[0]!.error).toBe('Discord refused the bot token');
  });

  it('stops and starts with the core’s channels', async () => {
    const count = sockets.all.length;
    const starting = rig.core.services.channels.start();
    await until(() => sockets.all.length === count + 1);
    gw = sockets.all.at(-1)!;
    await handshake(gw);
    await starting;
    expect(rig.host.list().channels[0]!.status).toBe('running');
    await rig.core.services.channels.stop();
    expect(gw.closed).toBe(true);
    expect(rig.host.list().channels[0]!.status).toBe('stopped');
  });
});
