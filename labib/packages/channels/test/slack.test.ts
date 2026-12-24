/**
 * Slack over Socket Mode against a fake Slack: the Web API through `deps.fetch`, the socket through the host's factory.
 * Pairing (strangers refused, a wrong code, the right one), a DM and a mention each becoming a turn in a thread of
 * their own, the reply going back in Slack's format (in the mention's thread), a file the bot sends mid-turn uploaded
 * at once, every envelope acknowledged, a dropped socket and Slack's refresh reconnecting, and stop and start.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { STORE_FILE } from '../src';
import { channelThreads, fakeFetch, fakeSockets, startRig, until, type Hit, type Rig } from './harness';

const sockets = fakeSockets();
/** the sockets Slack has greeted: before its hello a connection isn't in use, and nothing else said on it counts */
const greeted = new Set<unknown>();
sockets.onOpen((s) => { s.push({ type: 'hello', num_connections: 1 }); greeted.add(s); });
const slack = fakeFetch((h: Hit) => {
  if (h.url.host === 'files.slack.test') return new Response('OK', { status: 200 });
  const method = h.url.pathname.replace('/api/', '');
  const auth = h.headers.get('authorization');
  if (method === 'apps.connections.open') return auth === 'Bearer xapp-1-A111-abcdefghij' ? { ok: true, url: `wss://wss.slack.test/link/?ticket=${sockets.all.length}` } : { ok: false, error: 'invalid_auth' };
  if (auth !== 'Bearer xoxb-111-222-abcdefghij') return { ok: false, error: 'invalid_auth' };
  if (method === 'auth.test') return { ok: true, user_id: 'UBOT', user: 'ledger', team: 'Acme' };
  if (method === 'users.info') return { ok: true, user: { profile: { display_name: 'Sam' } } };
  if (method === 'chat.postMessage') return { ok: true, ts: '9.9' };
  if (method === 'files.getUploadURLExternal') return { ok: true, upload_url: 'https://files.slack.test/upload/1', file_id: 'F1' };
  if (method === 'files.completeUploadExternal') return { ok: true, files: [{ id: 'F1' }] };
  return undefined;
});
const posts = () => slack.hits.filter((h) => h.url.pathname === '/api/chat.postMessage').map((h) => h.json as { channel: string; text: string; thread_ts?: string });

let rig: Rig;
let id = '';
let envelope = 0;
const event = (ev: Record<string, unknown>) => {
  const s = sockets.all.at(-1)!;
  const envelope_id = `env-${++envelope}`;
  s.push({ type: 'events_api', envelope_id, payload: { type: 'event_callback', event: ev } });
  return envelope_id;
};
const dm = (text: string, user = 'U1', ts = `${Date.now()}.${envelope}`) => event({ type: 'message', channel_type: 'im', channel: 'D1', user, text, ts, client_msg_id: `m-${ts}` });

beforeAll(async () => { rig = await startRig({ fetch: slack.fetch, socket: sockets.factory }); });
afterAll(async () => { await rig.stop(); });

describe('Slack', () => {
  it('refuses tokens that are not Slack tokens, and connects with good ones', async () => {
    await expect(rig.host.configure({ platform: 'slack', credentials: { appToken: 'nope' } })).rejects.toThrow(/xapp-/);
    const c = await rig.host.configure({ platform: 'slack', botId: rig.botId, enabled: true, credentials: { appToken: 'xapp-1-A111-abcdefghij', botToken: 'xoxb-111-222-abcdefghij' } });
    id = c.id;
    expect(c).toMatchObject({ platform: 'slack', status: 'running', handle: '@ledger · Acme', saved: ['appToken', 'botToken'], allowedUsers: [] });
    expect(c.pairingCode).toMatch(/^\d{6}$/);
    expect(sockets.all).toHaveLength(1);
    // the credentials never come back, and the file is the user's alone
    expect(JSON.stringify(rig.host.list())).not.toContain('abcdefghij');
    expect(statSync(join(rig.root, 'data', STORE_FILE)).mode & 0o777).toBe(0o600);
  });

  it('acknowledges every envelope, tells a stranger how to pair, refuses a wrong code and pairs with the right one', async () => {
    const e = dm('hello there');
    await until(() => posts().length === 1);
    expect(sockets.all.at(-1)!.sent).toContainEqual({ envelope_id: e });
    expect(posts()[0]!.text).toContain('This Labib is private');
    expect(channelThreads(rig)).toHaveLength(0);
    expect(rig.runtime.prompts).toHaveLength(0);

    const code = rig.host.list().channels[0]!.pairingCode!;
    dm(`pair ${code === '000000' ? '111111' : '000000'}`);
    await until(() => posts().length === 2);
    expect(posts()[1]!.text).toContain("isn't right");
    expect(rig.host.list().channels[0]!.allowedUsers).toEqual([]);

    dm(`pair ${code}`);
    await until(() => posts().length === 3);
    expect(posts()[2]!.text).toContain('Paired');
    const after = rig.host.list().channels[0]!;
    expect(after.allowedUsers).toEqual(['U1']);
    expect(after.pairingCode).not.toBe(code);
  });

  it('turns a DM into a turn in its own thread and sends the reply back in Slack’s format', async () => {
    dm('what is *up* &');
    await until(() => posts().length === 4);
    const threads = channelThreads(rig);
    expect(threads).toHaveLength(1);
    // (its title is the agent's own once it names the chat)
    expect(threads[0]).toMatchObject({ botId: rig.botId, channel: `${id}:D1`, source: 'channel' });
    expect(posts()[3]).toMatchObject({ channel: 'D1', text: 'You said: what is _up_ &amp;. Here is *bold* and a <https://example.com|link>.' });
    expect(posts()[3]!.thread_ts).toBeUndefined();
    // the next DM goes on in the same thread
    dm('and again');
    await until(() => posts().length === 5);
    expect(channelThreads(rig)).toHaveLength(1);
  });

  it('answers a mention in a channel in its Slack thread, a conversation of its own', async () => {
    event({ type: 'app_mention', channel: 'C1', user: 'U1', text: '<@UBOT> plan the week', ts: '200.1' });
    await until(() => posts().length === 6);
    expect(posts()[5]).toMatchObject({ channel: 'C1', thread_ts: '200.1', text: 'You said: plan the week. Here is *bold* and a <https://example.com|link>.' });
    expect(channelThreads(rig).map((t) => t.channel).sort()).toEqual([`${id}:C1:200.1`, `${id}:D1`]);
    // someone else mentioning it is a stranger
    event({ type: 'app_mention', channel: 'C1', user: 'U2', text: '<@UBOT> hi', ts: '201.1' });
    await until(() => posts().length === 7);
    expect(posts()[6]!.text).toContain('private');
    // its own messages and other bots' are not heard
    event({ type: 'message', channel_type: 'im', channel: 'D1', user: 'UBOT', text: 'echo', ts: '202.1' });
    event({ type: 'message', channel_type: 'im', channel: 'D1', bot_id: 'B9', user: 'U9', text: 'beep', ts: '203.1' });
    await new Promise((r) => setTimeout(r, 100));
    expect(posts()).toHaveLength(7);
  });

  it('uploads a file the bot sends mid-turn at once', async () => {
    const file = join(rig.root, 'report.txt');
    writeFileSync(file, 'the report');
    rig.runtime.reply = (text) => {
      const thread = channelThreads(rig).find((t) => t.channel === `${id}:D1`)!;
      if (text.includes('file')) rig.core.services.files.sendToDevices(file, 'Here it is', thread.id);
      return 'Sent.';
    };
    dm('send me the file');
    await until(() => slack.hits.some((h) => h.url.pathname === '/api/files.completeUploadExternal') && posts().length === 8);
    const done = slack.hits.find((h) => h.url.pathname === '/api/files.completeUploadExternal')!;
    const form = new URLSearchParams(done.text);
    expect(form.get('channel_id')).toBe('D1');
    expect(form.get('initial_comment')).toBe('Here it is');
    expect(JSON.parse(form.get('files')!)).toEqual([{ id: 'F1', title: 'report.txt' }]);
    expect(new URLSearchParams(slack.hits.find((h) => h.url.pathname === '/api/files.getUploadURLExternal')!.text).get('length')).toBe('10');
    expect(posts()[7]!.text).toBe('Sent.');
    // sent once: not again with the reply
    expect(slack.hits.filter((h) => h.url.pathname === '/api/files.completeUploadExternal')).toHaveLength(1);
  });

  it('reconnects after a dropped socket and after Slack asks for a refresh', async () => {
    const before = sockets.all.length;
    sockets.all.at(-1)!.drop(1006);
    await until(() => sockets.all.length === before + 1 && greeted.has(sockets.all[before]));
    sockets.all.at(-1)!.push({ type: 'disconnect', reason: 'refresh_requested' });
    await until(() => sockets.all.length === before + 2 && sockets.all[before]!.closed);
    expect(rig.host.list().channels[0]!.status).toBe('running');
    expect(rig.host.listening()).toEqual([id]);
  });

  it('stops and starts with the core’s channels', async () => {
    await rig.core.services.channels.stop();
    expect(rig.host.list().channels[0]!.status).toBe('stopped');
    expect(sockets.all.at(-1)!.closed).toBe(true);
    expect(rig.core.services.channels.listening()).toEqual([]);
    const opened = sockets.all.length;
    await rig.core.services.channels.start();
    expect(rig.host.list().channels[0]!.status).toBe('running');
    expect(sockets.all.length).toBe(opened + 1);
    expect(rig.core.services.channels.listening()).toEqual([id]);
    // switched off: it stops listening for good
    await rig.host.configure({ id, enabled: false });
    expect(rig.host.list().channels[0]).toMatchObject({ status: 'stopped', enabled: false });
    expect(sockets.all.at(-1)!.closed).toBe(true);
  });

  it('marks the channel down when Slack turns Socket Mode off', async () => {
    await rig.host.configure({ id, enabled: true });
    sockets.all.at(-1)!.push({ type: 'disconnect', reason: 'link_disabled' });
    await until(() => rig.host.list().channels[0]!.status === 'error');
    expect(rig.host.list().channels[0]!.error).toContain('Socket Mode was turned off');
  });
});
