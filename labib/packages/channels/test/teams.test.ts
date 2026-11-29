/**
 * Microsoft Teams (Bot Framework) against a fake Microsoft: its sign-in (client credentials), Bot Framework's OpenID
 * metadata and keys (a real RSA key made here signs the tokens), and the conversation service replies go to. The
 * gateway's `/hooks/teams/<id>` refuses a delivery whose token is missing, forged, for another bot or expired, or whose
 * service the token doesn't vouch for; a good one from a stranger is told how to pair, then a message becomes a turn
 * in its conversation's thread and the reply goes back as Markdown in reply to it; stop and start.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { NO_PUBLIC_URL } from '../src';
import { channelThreads, fakeFetch, startRig, until, type Hit, type Rig } from './harness';

const APP_ID = '11111111-2222-3333-4444-555555555555';
const SERVICE = 'https://smba.trafficmanager.test/emea';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'key1', use: 'sig', endorsements: ['msteams'] };

const ms = fakeFetch((h: Hit) => {
  if (h.url.href === 'https://login.botframework.com/v1/.well-known/openidconfiguration') return { issuer: 'https://api.botframework.com', jwks_uri: 'https://login.botframework.com/v1/.well-known/keys' };
  if (h.url.href === 'https://login.botframework.com/v1/.well-known/keys') return { keys: [jwk] };
  if (h.url.host === 'login.microsoftonline.com') {
    const form = new URLSearchParams(h.text);
    return form.get('client_secret') === 'a-good-secret-123' && form.get('client_id') === APP_ID && form.get('scope') === 'https://api.botframework.com/.default'
      ? { token_type: 'Bearer', expires_in: 3600, access_token: 'bot-token' }
      : new Response(JSON.stringify({ error: 'invalid_client', error_description: 'AADSTS7000215: Invalid client secret provided.' }), { status: 401 });
  }
  if (h.url.href.startsWith(`${SERVICE}/v3/conversations/`)) return h.headers.get('authorization') === 'Bearer bot-token' ? { id: 'reply-1' } : new Response('{}', { status: 401 });
  return undefined;
});
const replies = () => ms.hits.filter((h) => h.url.href.startsWith(`${SERVICE}/v3/`) && (h.json as { type?: string }).type === 'message');

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
function token(claims: Record<string, unknown> = {}, key: KeyObject = privateKey, kid = 'key1'): string {
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'RS256', typ: 'JWT', kid });
  const body = b64({ iss: 'https://api.botframework.com', aud: APP_ID, exp: now + 600, nbf: now - 10, serviceurl: SERVICE, ...claims });
  return `${head}.${body}.${sign('RSA-SHA256', Buffer.from(`${head}.${body}`), key).toString('base64url')}`;
}

const cloud = { publicUrl: 'https://ab12cd.c.labib.bot', controlToken: 'ctl', backendUrl: 'https://backend.test', backendToken: 'bk', maxLiveSessions: 3 };
let rig: Rig;
let id = '';
let n = 0;
const activity = (text: string, o: { from?: string; conv?: string; type?: string } = {}) => ({
  type: o.type ?? 'message', id: `act${++n}`, channelId: 'msteams', serviceUrl: SERVICE, text,
  from: { id: `29:${o.from ?? 'sam'}`, name: 'Sam', aadObjectId: `aad-${o.from ?? 'sam'}` },
  recipient: { id: `28:${APP_ID}`, name: 'Ledger' },
  conversation: { id: o.conv ?? 'a:personal-1', conversationType: o.conv ? 'channel' : 'personal' },
  entities: [{ type: 'mention', text: '<at>Ledger</at>', mentioned: { id: `28:${APP_ID}`, name: 'Ledger' } }],
});
const deliver = (body: unknown, auth: string | null = `Bearer ${token()}`) =>
  fetch(`http://127.0.0.1:${rig.core.gateway.port}/hooks/teams/${id}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(auth ? { authorization: auth } : {}) }, body: JSON.stringify(body) });

beforeAll(async () => { rig = await startRig({ fetch: ms.fetch, cloud }); });
afterAll(async () => { await rig.stop(); });

describe('Microsoft Teams', () => {
  it('needs a public address, and refuses a secret Microsoft refuses', async () => {
    const desk = await startRig({ fetch: ms.fetch });
    try {
      const c = await desk.host.configure({ platform: 'teams', enabled: true, credentials: { appId: APP_ID, appPassword: 'a-good-secret-123' } });
      expect(c).toMatchObject({ status: 'error', error: NO_PUBLIC_URL });
    } finally { await desk.stop(); }
    await expect(rig.host.configure({ platform: 'teams', credentials: { appId: 'not-a-guid' } })).rejects.toThrow(/GUID/);
    const bad = await rig.host.configure({ platform: 'teams', enabled: true, credentials: { appId: APP_ID, appPassword: 'the-wrong-secret' } });
    expect(bad.status).toBe('error');
    expect(bad.error).toContain('Invalid client secret');
    await rig.host.remove(bad.id);
  });

  it('connects with the app id and secret, and shows the messaging endpoint', async () => {
    const c = await rig.host.configure({ platform: 'teams', botId: rig.botId, enabled: true, credentials: { appId: APP_ID, appPassword: 'a-good-secret-123' } });
    id = c.id;
    expect(c).toMatchObject({ status: 'running', webhookUrl: `https://ab12cd.c.labib.bot/hooks/teams/${c.id}` });
  });

  it('refuses deliveries without a token Bot Framework signed for this bot', async () => {
    const now = Math.floor(Date.now() / 1000);
    expect((await deliver(activity('hi'), null)).status).toBe(401);
    expect((await deliver(activity('hi'), `Bearer ${token({}, other.privateKey)}`)).status).toBe(401);
    expect((await deliver(activity('hi'), `Bearer ${token({}, other.privateKey, 'unknown')}`)).status).toBe(401);
    expect((await deliver(activity('hi'), `Bearer ${token({ aud: '99999999-2222-3333-4444-555555555555' })}`)).status).toBe(401);
    expect((await deliver(activity('hi'), `Bearer ${token({ exp: now - 3600 })}`)).status).toBe(401);
    expect((await deliver(activity('hi'), `Bearer ${token({ iss: 'https://evil.test' })}`)).status).toBe(401);
    // the service the token vouches for is the only one replies may go to
    expect((await deliver({ ...activity('hi'), serviceUrl: 'https://evil.test' })).status).toBe(401);
    await new Promise((r) => setTimeout(r, 50));
    expect(replies()).toHaveLength(0);
  });

  it('tells a stranger how to pair, and pairs with the code', async () => {
    expect((await deliver(activity('<at>Ledger</at> hello'))).status).toBe(200);
    await until(() => replies().length === 1);
    expect((replies()[0]!.json as { text: string }).text).toContain('This Labib is private');
    expect(replies()[0]!.url.pathname).toBe(`/emea/v3/conversations/${encodeURIComponent('a:personal-1')}/activities/act${n}`);
    await deliver(activity(`pair ${rig.host.list().channels[0]!.pairingCode}`));
    await until(() => replies().length === 2);
    expect(rig.host.list().channels[0]!.allowedUsers).toEqual(['aad-sam']);
  });

  it('turns a message into a turn in the conversation’s thread and replies with Markdown', async () => {
    await deliver(activity('<at>Ledger</at> what is <b>new</b>?'));
    await until(() => replies().length === 3);
    expect(replies()[2]!.json).toMatchObject({ type: 'message', textFormat: 'markdown', text: 'You said: what is new?. Here is **bold** and a [link](https://example.com).', replyToId: `act${n}` });
    expect(ms.hits.some((h) => (h.json as { type?: string } | undefined)?.type === 'typing')).toBe(true);
    // a team channel's thread is a conversation of its own
    await deliver(activity('<at>Ledger</at> and here', { conv: '19:abc@thread.tacv2;messageid=1700' }));
    await until(() => replies().length === 4);
    expect(channelThreads(rig).map((t) => t.channel).sort()).toEqual([`${id}:19:abc@thread.tacv2;messageid=1700`, `${id}:a:personal-1`]);
    // what isn't a message (a member added) starts no turn
    const prompts = rig.runtime.prompts.length;
    await deliver(activity('', { type: 'conversationUpdate' }));
    await new Promise((r) => setTimeout(r, 50));
    expect(rig.runtime.prompts.length).toBe(prompts);
  });

  it('stops and starts with the core’s channels', async () => {
    await rig.core.services.channels.stop();
    expect((await deliver(activity('anyone?'))).status).toBe(404);
    await rig.core.services.channels.start();
    expect(rig.host.list().channels.find((c) => c.id === id)!.status).toBe('running');
    expect((await deliver(activity('back'))).status).toBe(200);
  });
});
