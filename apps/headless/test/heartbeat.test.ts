/**
 * The heartbeat to the backend: the request is the protocol's `CloudHeartbeat` with the backend token, it says what keeps
 * the computer awake, and the answer's state, members and notice number are applied.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CloudHeartbeatSchema } from '@appubot/protocol';
import { windowLanguage } from '../../../labib/packages/ui/src/chatWords/core';
import { BACKEND_TOKEN, cleanup, makeHeadless } from './support';

afterEach(cleanup);

interface Call { url: string; auth: string | null; body: any }

/** a backend that answers every heartbeat with `answer()`, and every other request as the real network would */
function backend(answer: () => Record<string, unknown> | number = () => ({ state: 'ok', idleSleepSeconds: 900, noticeSeq: 0 })) {
  const calls: Call[] = [];
  const f: typeof fetch = async (input, init) => {
    const url = String(input);
    if (!url.endsWith('/v1/computer/heartbeat')) return fetch(input, init);
    calls.push({ url, auth: new Headers(init?.headers).get('authorization'), body: JSON.parse(String(init?.body)) });
    const a = answer();
    return typeof a === 'number' ? new Response('nope', { status: a }) : new Response(JSON.stringify(a), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { calls, f };
}

const ENV = { LABIB_CLOUD_BACKEND_URL: 'https://api.labib.test/', LABIB_CLOUD_BACKEND_TOKEN: BACKEND_TOKEN, LABIB_HEARTBEAT_MS: '3600000', LABIB_WAKE_REASON: 'routine' };

describe('the heartbeat', () => {
  it('sends the protocol’s heartbeat with the backend token to /v1/computer/heartbeat, and the first one says how it woke', async () => {
    const b = backend();
    const h = await makeHeadless({ env: ENV, fetch: b.f });
    await h.heartbeat.tick();
    await h.heartbeat.tick();
    const [first, second] = b.calls.slice(-2) as [Call, Call];
    expect(first.url).toBe('https://api.labib.test/v1/computer/heartbeat');
    expect(first.auth).toBe(`Bearer ${BACKEND_TOKEN}`);
    const hb = CloudHeartbeatSchema.parse(first.body);
    expect(hb).toMatchObject({ busy: false, clients: 0, takeover: false, viewers: 0, liveSessions: 0, state: 'ok', revision: 1, noticeSeq: 0 });
    expect(hb.bootId).toBe(h.core.ctx.bus.bootId);
    expect(hb.startedAt).toBeLessThanOrEqual(Date.now());
    expect(hb.version).toBe(h.core.ctx.deps.version);
    // only the first heartbeat after a start says how the computer came up (unless an earlier one already did)
    const firstOfAll = b.calls[0]!;
    expect(CloudHeartbeatSchema.parse(firstOfAll.body).wake).toMatchObject({ reason: 'routine', cold: true });
    expect(CloudHeartbeatSchema.parse(second.body).wake).toBeUndefined();
  });

  it('says what keeps it awake: a turn, a screen being watched, and a routine about to run', async () => {
    const b = backend();
    const h = await makeHeadless({ env: ENV, fetch: b.f });
    const s = h.core.ctx.s;
    const bot = s.bots.list()[0]!;
    // a routine due in a minute
    const at = new Date(Date.now() + 60_000);
    s.routines.create({ botId: bot.id, name: 'soon', prompt: 'hi', schedule: `${at.getMinutes()} ${at.getHours()} * * *` });
    await h.heartbeat.tick();
    const hb = CloudHeartbeatSchema.parse(b.calls.at(-1)!.body);
    expect(hb.nextWakeAt).toBeGreaterThan(Date.now());
    expect(hb.busy).toBe(true);
    expect(hb.busyWhy).toContain('routine due');
  });

  it('keeps awake while a Slack or Discord channel holds its socket open, but not for a webhook channel', async () => {
    const b = backend();
    const h = await makeHeadless({ env: ENV, fetch: b.f });
    const host = h.core.ctx.s.chatChannels!;
    let channels: { platform: string; status: string }[] = [{ platform: 'whatsapp', status: 'running' }, { platform: 'slack', status: 'stopped' }];
    host.list = (() => ({ channels, publicUrl: null })) as unknown as typeof host.list;
    await h.heartbeat.tick();
    expect(CloudHeartbeatSchema.parse(b.calls.at(-1)!.body).busy).toBe(false);
    channels = [...channels, { platform: 'discord', status: 'running' }];
    await h.heartbeat.tick();
    const hb = CloudHeartbeatSchema.parse(b.calls.at(-1)!.body);
    expect(hb.busy).toBe(true);
    expect(hb.busyWhy).toContain('1 chat channel connected');
  });

  it('says a chat that only waits for an answer apart from an agent at work', async () => {
    const b = backend();
    const h = await makeHeadless({ env: ENV, fetch: b.f });
    const chat = h.core.ctx.s.chat;
    let turns = 1;
    chat.busyThreads = () => turns;
    chat.askingThreads = () => 1;
    await h.heartbeat.tick();
    const hb = CloudHeartbeatSchema.parse(b.calls.at(-1)!.body);
    expect(hb.busy).toBe(true);
    expect(hb.busyWhy).toEqual(['1 waiting for an answer']);
    turns = 3;
    await h.heartbeat.tick();
    expect(CloudHeartbeatSchema.parse(b.calls.at(-1)!.body).busyWhy).toEqual(['2 turns', '1 waiting for an answer']);
  });

  it('keeps awake for a lesson about to be drawn from a chat, not for one hours away', async () => {
    const b = backend();
    const h = await makeHeadless({ env: ENV, fetch: b.f });
    const learning = h.core.ctx.s.learning!;
    let next = 4 * 3_600_000;
    learning.activity = () => ({ running: false, nextAt: Date.now() + next });
    await h.heartbeat.tick();
    expect(CloudHeartbeatSchema.parse(b.calls.at(-1)!.body).busy).toBe(false);
    next = 60_000;
    await h.heartbeat.tick();
    expect(CloudHeartbeatSchema.parse(b.calls.at(-1)!.body).busyWhy).toContain('learning from a chat');
  });

  it('applies the answer: a state the backend changed, members it dropped, and the notice number it holds', async () => {
    let answer: Record<string, unknown> = { state: 'ok', idleSleepSeconds: 900, noticeSeq: 0 };
    const b = backend(() => answer);
    const h = await makeHeadless({ env: ENV, fetch: b.f });
    const pair = async (member: string) => {
      const info = await h.core.ctx.s.devices.startPairing(120, { role: 'full', member: { id: member, email: `${member}@example.com` } });
      const r = await fetch(`${h.url}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: info.code, device: { id: `dev_${member}`, name: member, platform: 'ios' } }) });
      expect(r.status).toBe(200);
    };
    await pair('acc_gone');
    await pair('acc_stays');
    answer = { state: 'on-hold', idleSleepSeconds: 900, noticeSeq: 4, revokedMembers: ['acc_gone'] };
    await h.heartbeat.tick();
    expect(h.core.ctx.s.system.cloudState()).toBe('on-hold');
    expect(h.core.ctx.s.devices.list().map((d) => d.name)).toEqual(['acc_stays']);
    answer = { state: 'ok', idleSleepSeconds: 900, noticeSeq: 4 };
    await h.heartbeat.tick();
    expect(h.core.ctx.s.system.cloudState()).toBe('ok');
  });

  it('holds to the plan’s agents at the same time as the backend says them, and keeps its own number while the backend says none', async () => {
    let answer: Record<string, unknown> = { state: 'ok', idleSleepSeconds: 900, noticeSeq: 0 };
    const b = backend(() => answer);
    const h = await makeHeadless({ env: { ...ENV, LABIB_MAX_SESSIONS: '3' }, fetch: b.f });
    const cap = () => h.core.ctx.deps.cloud!.maxLiveSessions;
    await h.heartbeat.tick();
    expect(cap()).toBe(3);
    // Starter: 2 agents at the same time
    answer = { ...answer, agentsAtOnce: 2 };
    await h.heartbeat.tick();
    expect(cap()).toBe(2);
    // the owner moved to Max: 11 from the next heartbeat, with nothing restarted
    answer = { ...answer, agentsAtOnce: 11 };
    await h.heartbeat.tick();
    expect(cap()).toBe(11);
    // a number that makes no sense is the whole answer refused, and the last good one stays
    answer = { ...answer, agentsAtOnce: 0 };
    await h.heartbeat.tick();
    expect(cap()).toBe(11);
  });

  it('starts what waits for a free place once the owner moved to a larger plan', async () => {
    let answer: Record<string, unknown> = { state: 'ok', idleSleepSeconds: 900, noticeSeq: 0, agentsAtOnce: 1 };
    const b = backend(() => answer);
    const h = await makeHeadless({ env: ENV, fetch: b.f });
    await h.heartbeat.tick();
    const s = h.core.ctx.s;
    const providerId = s.bots.list()[0]!.providerId;
    const say = (name: string, text: string) => s.chat.send({ botId: s.bots.create({ name, providerId }).id, text, attachments: [], images: [] });
    const first = say('Ada', 'slow work');
    const second = say('Ben', 'hello');
    const placeOf = () => s.threads.require(second.userMessage.threadId).place;
    expect(placeOf()).toMatchObject({ atOnce: 1, ahead: 0 });
    await h.heartbeat.tick();
    expect(CloudHeartbeatSchema.parse(b.calls.at(-1)!.body).busy).toBe(true);
    answer = { ...answer, agentsAtOnce: 5 };
    await h.heartbeat.tick();
    await expect.poll(() => s.threads.findMessage(second.userMessage.threadId, second.agentMessageId), { timeout: 5000 }).toBeDefined();
    expect(placeOf()).toBeUndefined();
    await s.chat.cancel(first.userMessage.threadId);
  });

  it('reports the devices paired here by the identity the backend knows them by, and never a token', async () => {
    const b = backend();
    const h = await makeHeadless({ env: ENV, fetch: b.f });
    const info = await h.core.ctx.s.devices.startPairing(120, { role: 'owner' });
    const r = await fetch(`${h.url}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: info.code, device: { id: 'dev_mac_identity', name: 'Mac', platform: 'desktop' } }) });
    expect(r.status).toBe(200);
    const { token } = (await r.json()) as { token: string };
    await h.heartbeat.tick();
    const raw = JSON.stringify(b.calls.at(-1)!.body);
    const hb = CloudHeartbeatSchema.parse(b.calls.at(-1)!.body);
    expect(hb.devices).toEqual([{ id: 'dev_mac_identity', lastSeenAt: expect.any(Number) }]);
    expect(raw).not.toContain(token);
    expect(raw).not.toContain('tokenHash');
  });

  it('sends the notices bots raised, numbered after the last one the backend holds, once each, and keeps counting across a restart', async () => {
    let held = 7;
    const b = backend(() => ({ state: 'ok', idleSleepSeconds: 900, noticeSeq: held }));
    const first = await makeHeadless({ env: ENV, fetch: b.f });
    // the backend already holds 7 from earlier runs: this run's first notice is 8
    await first.heartbeat.tick();
    const notice = (kind: 'done' | 'failed' | 'needs-you', botName: string) => first.core.ctx.s.notifications.notify({ title: botName, push: { kind, botId: 'bot_1', botName, text: '' }, threadId: 'thr_1', native: false });
    expect(first.heartbeat.payload(first.core).noticeSeq).toBe(7);
    notice('done', 'Ada');
    notice('failed', 'Ada');
    const hb = CloudHeartbeatSchema.parse(first.heartbeat.payload(first.core));
    expect(hb.noticeSeq).toBe(9);
    expect(hb.notices).toMatchObject([{ seq: 8, bot: 'Ada', kind: 'done', threadId: 'thr_1' }, { seq: 9, bot: 'Ada', kind: 'failed' }]);
    // acknowledged: not sent again
    held = 9;
    await first.heartbeat.tick();
    expect(first.heartbeat.payload(first.core).notices).toBeUndefined();
    notice('needs-you', 'Omar');
    expect(first.heartbeat.payload(first.core).notices).toMatchObject([{ seq: 10, bot: 'Omar', kind: 'needs-you' }]);
    held = 10;
    await first.heartbeat.tick();
    // the process restarts: its own counter is 0 again, the numbers on the wire go on from 10
    const root = first.root;
    await first.stop();
    const second = await makeHeadless({ env: ENV, fetch: b.f, root });
    second.core.ctx.s.notifications.notify({ title: 'Ada', push: { kind: 'done', botId: 'bot_1', botName: 'Ada', text: '' }, native: false });
    expect(second.heartbeat.payload(second.core)).toMatchObject({ noticeSeq: 11, notices: [{ seq: 11, bot: 'Ada' }] });
  });

  it('takes the owner’s language and time zone from the answer: the agents’ instructions and what the computer says follow', async () => {
    let locale = 'ar';
    const b = backend(() => ({ state: 'ok', idleSleepSeconds: 900, noticeSeq: 0, locale, timeZone: 'Asia/Riyadh' }));
    const h = await makeHeadless({ env: ENV, fetch: b.f });
    const bot = h.core.ctx.s.bots.list()[0]!;
    const told = () => readFileSync(join(h.core.ctx.paths.botsRoot, bot.slug, 'CLAUDE.md'), 'utf8').match(/device is set to (\w+)/)?.[1];
    await h.heartbeat.tick();
    expect(h.locale.get()).toEqual({ locale: 'ar', timeZone: 'Asia/Riyadh' });
    expect(told()).toBe('Arabic');
    expect(windowLanguage()).toBe('ar');
    locale = 'en';
    await h.heartbeat.tick();
    expect(told()).toBe('English');
    expect(windowLanguage()).toBe('en');
  });

  it('survives a backend that is down or refuses, tries again, and sends nothing without an address and token', async () => {
    let status: number | null = 503;
    const b = backend(() => status ?? ({ state: 'ok', idleSleepSeconds: 900, noticeSeq: 0 }));
    const h = await makeHeadless({ env: ENV, fetch: b.f });
    await h.heartbeat.tick();
    await h.heartbeat.tick();
    expect(h.core.ctx.s.system.cloudState()).toBe('ok');
    status = null;
    const n = b.calls.length;
    await h.heartbeat.tick();
    expect(b.calls.length).toBe(n + 1);
    // the wake is told until a heartbeat got through
    expect(CloudHeartbeatSchema.parse(b.calls.at(-1)!.body).wake).toBeDefined();
    const none = backend();
    const bare = await makeHeadless({ env: { LABIB_HEARTBEAT_MS: '3600000' }, fetch: none.f });
    expect(bare.heartbeat.enabled).toBe(false);
    await bare.heartbeat.tick();
    expect(none.calls).toEqual([]);
  });
});
