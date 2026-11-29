/**
 * WhatsApp (Meta's Business Cloud API) against a fake Graph API. On a computer without a public address it says so
 * and doesn't pretend; on a cloud computer the gateway's `/hooks/whatsapp/<id>` answers Meta's verification with the
 * verify token, refuses deliveries without the app secret's signature, and a signed delivery becomes a turn in the
 * number's thread whose reply goes back in WhatsApp's format; pairing, a voice note, a file the bot sends, stop/start.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NO_PUBLIC_URL } from '../src';
import { channelThreads, fakeFetch, startRig, until, type Hit, type Rig } from './harness';

const SECRET = '0123456789abcdef0123456789abcdef';
const TOKEN = 'EAAGm0PX4ZCpsBAKZCZBkZD1234567890abcdefXYZ';
const PHONE = '123456789012345';
const graph = fakeFetch((h: Hit) => {
  if (h.url.host === 'lookaside.fbsbx.test') return new TextEncoder().encode('OggS voice bytes');
  if (h.headers.get('authorization') !== `Bearer ${TOKEN}`) return new Response(JSON.stringify({ error: { message: 'Invalid OAuth access token', code: 190 } }), { status: 401 });
  const path = h.url.pathname.replace('/v23.0/', '');
  if (path === PHONE && h.method === 'GET') return { display_phone_number: '1 555 010 0000', verified_name: 'Ledger', id: PHONE };
  if (path === `${PHONE}/messages`) return { messaging_product: 'whatsapp', messages: [{ id: `wamid.out${graph.hits.length}` }] };
  if (path === `${PHONE}/media`) return { id: 'upload-1' };
  if (path === 'media-voice') return { url: 'https://lookaside.fbsbx.test/voice', mime_type: 'audio/ogg', file_size: 16 };
  return undefined;
});
const sent = () => graph.hits.filter((h) => h.url.pathname === `/v23.0/${PHONE}/messages` && (h.json as { type?: string } | undefined)?.type);
const texts = () => sent().filter((h) => (h.json as { type: string }).type === 'text').map((h) => h.json as { to: string; text: { body: string }; context?: { message_id: string } });

const cloud = { publicUrl: 'https://ab12cd.c.labib.bot', controlToken: 'ctl', backendUrl: 'https://backend.test', backendToken: 'bk', maxLiveSessions: 3 };
let rig: Rig;
let id = '';
let n = 0;
const base = () => `http://127.0.0.1:${rig.core.gateway.port}`;
const sign = (body: string, secret = SECRET) => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
const deliver = (messages: unknown[], o: { secret?: string; unsigned?: boolean; to?: string } = {}) => {
  const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: 'WABA', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { display_phone_number: '15550100000', phone_number_id: PHONE }, contacts: [{ wa_id: '966500000001', profile: { name: 'Sara' } }], messages } }] }] });
  return fetch(`${base()}/hooks/whatsapp/${o.to ?? id}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(o.unsigned ? {} : { 'x-hub-signature-256': sign(body, o.secret) }) }, body });
};
const text = (body: string) => deliver([{ from: '966500000001', id: `wamid.in${++n}`, timestamp: '1', type: 'text', text: { body } }]);

beforeAll(async () => { rig = await startRig({ fetch: graph.fetch, cloud }); });
afterAll(async () => { await rig.stop(); });

describe('WhatsApp', () => {
  it('says plainly that it needs a public address on a computer without one', async () => {
    const desk = await startRig({ fetch: graph.fetch });
    try {
      const c = await desk.host.configure({ platform: 'whatsapp', enabled: true, credentials: { phoneNumberId: PHONE, accessToken: TOKEN, appSecret: SECRET } });
      expect(c).toMatchObject({ status: 'error', error: NO_PUBLIC_URL });
      expect(c.webhookUrl).toBeUndefined();
      expect(desk.host.list().publicUrl).toBeNull();
      expect(desk.host.listening()).toEqual([]);
    } finally { await desk.stop(); }
  });

  it('connects on the cloud computer, with the webhook address and verify token to give Meta', async () => {
    const c = await rig.host.configure({ platform: 'whatsapp', botId: rig.botId, enabled: true, credentials: { phoneNumberId: PHONE, accessToken: TOKEN, appSecret: SECRET } });
    id = c.id;
    expect(c).toMatchObject({ status: 'running', handle: 'Ledger (+1 555 010 0000)', webhookUrl: `https://ab12cd.c.labib.bot/hooks/whatsapp/${c.id}` });
    expect(c.verifyToken).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(rig.host.list().publicUrl).toBe('https://ab12cd.c.labib.bot');
  });

  it('answers Meta’s verification only with the verify token', async () => {
    const vt = rig.host.list().channels[0]!.verifyToken!;
    const ok = await fetch(`${base()}/hooks/whatsapp/${id}?hub.mode=subscribe&hub.verify_token=${vt}&hub.challenge=1158201444`);
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe('1158201444');
    expect((await fetch(`${base()}/hooks/whatsapp/${id}?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1`)).status).toBe(403);
    expect((await fetch(`${base()}/hooks/whatsapp/nope?hub.mode=subscribe&hub.verify_token=${vt}&hub.challenge=1`)).status).toBe(404);
    expect((await fetch(`${base()}/hooks/teams/${id}`, { method: 'POST', body: '{}' })).status).toBe(404);
  });

  it('refuses deliveries without the app secret’s signature', async () => {
    expect((await deliver([{ from: '966500000001', id: 'wamid.x', type: 'text', text: { body: 'hi' } }], { unsigned: true })).status).toBe(401);
    expect((await deliver([{ from: '966500000001', id: 'wamid.y', type: 'text', text: { body: 'hi' } }], { secret: 'f'.repeat(32) })).status).toBe(401);
    await new Promise((r) => setTimeout(r, 50));
    expect(texts()).toHaveLength(0);
  });

  it('tells a stranger how to pair (in Arabic to Arabic), and pairs with the code', async () => {
    expect((await text('مرحبا')).status).toBe(200);
    await until(() => texts().length === 1);
    expect(texts()[0]).toMatchObject({ to: '966500000001' });
    expect(texts()[0]!.text.body).toContain('لبيب هذا خاص');
    await text(`pair ${rig.host.list().channels[0]!.pairingCode}`);
    await until(() => texts().length === 2);
    expect(texts()[1]!.text.body).toContain('Paired');
    expect(rig.host.list().channels[0]!.allowedUsers).toEqual(['966500000001']);
  });

  it('turns a message into a turn in the number’s thread and replies in WhatsApp’s format', async () => {
    await text('hello');
    await until(() => texts().length === 3);
    expect(texts()[2]).toMatchObject({ to: '966500000001', text: { body: 'You said: hello. Here is *bold* and a link (https://example.com).', preview_url: false }, context: { message_id: `wamid.in${n}` } });
    expect(channelThreads(rig).map((t) => t.channel)).toEqual([`${id}:966500000001`]);
    // the same delivery twice (Meta retries) is one message
    const before = rig.runtime.prompts.length;
    await deliver([{ from: '966500000001', id: `wamid.in${n}`, type: 'text', text: { body: 'hello' } }]);
    await new Promise((r) => setTimeout(r, 100));
    expect(rig.runtime.prompts.length).toBe(before);
  });

  it('brings a voice note in as its recording (no speech model here) and says how to have it heard', async () => {
    const before = texts().length;
    await deliver([{ from: '966500000001', id: `wamid.in${++n}`, type: 'audio', audio: { id: 'media-voice', mime_type: 'audio/ogg; codecs=opus', voice: true } }]);
    await until(() => texts().length === before + 2);
    expect(texts()[before]!.text.body).toContain('speech model');
    expect(graph.hits.some((h) => h.url.host === 'lookaside.fbsbx.test' && h.headers.get('authorization') === `Bearer ${TOKEN}`)).toBe(true);
    expect(JSON.stringify(rig.runtime.prompts.at(-1)!.blocks)).toContain('A voice message');
  });

  it('uploads a file the bot sends as WhatsApp media, then sends it', async () => {
    const pdf = join(rig.root, 'invoice.pdf');
    writeFileSync(pdf, '%PDF-1.4 invoice');
    rig.runtime.reply = (t) => {
      const thread = channelThreads(rig)[0]!;
      if (t.includes('invoice')) rig.core.services.files.sendToDevices(pdf, 'Your invoice', thread.id);
      return 'Sent it.';
    };
    await text('the invoice please');
    await until(() => sent().some((h) => (h.json as { type: string }).type === 'document') && texts().at(-1)!.text.body === 'Sent it.');
    const up = graph.hits.find((h) => h.url.pathname === `/v23.0/${PHONE}/media`)!;
    expect(up.form!.get('type')).toBe('application/pdf');
    expect(up.form!.get('messaging_product')).toBe('whatsapp');
    expect(sent().find((h) => (h.json as { type: string }).type === 'document')!.json).toMatchObject({ to: '966500000001', document: { id: 'upload-1', filename: 'invoice.pdf', caption: 'Your invoice' } });
  });

  it('stops and starts with the core’s channels (a stopped channel takes no deliveries)', async () => {
    await rig.core.services.channels.stop();
    expect(rig.host.list().channels[0]!.status).toBe('stopped');
    expect((await text('anyone?')).status).toBe(404);
    await rig.core.services.channels.start();
    expect(rig.host.list().channels[0]!.status).toBe('running');
    expect((await text('back')).status).toBe(200);
  });
});
