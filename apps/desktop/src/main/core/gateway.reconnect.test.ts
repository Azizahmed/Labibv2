/**
 * LABIB: a device that comes back is sent only what changed (protocol snapshotPatch.ts, 10x Win Hunt), and the window
 * keeps the chats it read. What must never change for that: whatever happened while it was away, it ends with what a
 * device that took everything afresh has, and with nothing it may no longer see. The real gateway, the real client and
 * the window's real store, on a team's computer.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import WebSocket from 'ws';
import { GatewayClient, type WebSocketLike } from '@appubot/client';
import { PROTOCOL_VERSION, type Bot, type EventName, type Message, type Snapshot } from '@appubot/protocol';
import { createCore, type Core } from './app';
import { BATCH_WINDOW_MS } from './gateway';
import { FakeRuntime } from './testing/fakeRuntime';
import { silentLogger } from './util';

interface Convo { ids: string[]; byId: Record<string, Message>; loaded: boolean }
interface WindowState { convo: Record<string, Convo>; [k: string]: unknown }
/** the window's own modules, by path: this folder's type check doesn't reach the renderer */
const renderer = <T>(file: string): Promise<T> => import(/* @vite-ignore */ pathToFileURL(join(import.meta.dirname, '../../renderer/src/lib', file)).href) as Promise<T>;
let applyEvent: (event: EventName | 'hello', payload: unknown) => void;
let store: { getState(): WindowState; setState(s: Partial<WindowState>): void; mergeConversation(id: string, messages: Message[], page?: { newest?: boolean; hasMore?: boolean }): void };
let kept: { helloChats(client: object, snap: Snapshot): void; storeSwapped(): void };

let core: Core;
let runtime: FakeRuntime;
let root: string;
const open: GatewayClient[] = [];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function freeze<T>(v: T): T {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.freeze(v); Object.values(v).forEach(freeze); }
  return v;
}

interface Device { c: GatewayClient; token: string; hellos: Record<string, unknown>[]; bytes: number[]; errors: unknown[] }

async function pair(member: string, role: 'owner' | 'full', device = `${member}-pc`): Promise<string> {
  const info = await core.services.devices.startPairing(120, { role, member: { id: member, email: `${member}@acme.test` } });
  const [status, body] = await core.services.devices.pair({ code: info.code, device: { id: device, name: device, platform: 'desktop' } }, '127.0.0.1');
  expect(status).toBe(200);
  return (body as { token: string }).token;
}

/** a device's connection */
function device(token: string): Device {
  const d: Device = { c: null as never, token, hellos: [], bytes: [], errors: [] };
  d.c = new GatewayClient({
    baseUrl: `http://127.0.0.1:${core.gateway.port}`, token, device: { id: 'x', name: 'x', platform: 'desktop' }, callTimeoutMs: 10_000,
    openSocket: (url) => {
      const ws = new WebSocket(url);
      ws.on('message', (raw) => { const text = String(raw); if (text.startsWith('{"type":"hello"')) { d.hellos.push(JSON.parse(text) as Record<string, unknown>); d.bytes.push(text.length); } });
      return ws as unknown as WebSocketLike;
    },
    log: (...args) => { d.errors.push(args); },
  });
  open.push(d.c);
  return d;
}

/** up, and everything that was replayed is in (an answer comes after it) */
async function up(d: Device): Promise<void> {
  const before = d.hellos.length;
  d.c.connect();
  await vi.waitFor(() => { expect(d.hellos.length).toBe(before + 1); expect(d.c.state).toBe('connected'); });
  await d.c.call('system.ping');
}

/** the window follows this device, as lib/boot.ts and features/cloud/cloudClient.ts wire it */
function onScreen(d: Device): Device {
  kept.storeSwapped();
  store.setState({ bots: [], threads: [], convo: {}, convoLru: [], selectedBotId: null, selectedThreadId: null, threadPick: {}, conn: 'connected' });
  d.c.onAny((event, payload) => {
    // the snapshot a device keeps is what the next difference is laid on: nothing may write into it
    if ((event as string) === 'hello') { freeze(payload); kept.helloChats(d.c, payload as Snapshot); }
    applyEvent(event, payload);
  });
  return d;
}

const read = async (d: Device, threadId: string) => {
  const page = await d.c.call('threads.history', { id: threadId, limit: 100 });
  store.mergeConversation(threadId, page.messages, { newest: true, hasMore: page.hasMore });
};

/** without what moves by itself between two looks */
function still(snap: Snapshot): Snapshot {
  const s = json(snap);
  s.system.uptimeSec = 0;
  for (const d of s.devices) { d.lastSeenAt = 0; d.online = true; }
  return s;
}
const LISTS = ['bots', 'threads', 'routines', 'groups', 'channels', 'messengers', 'skills', 'characters', 'pendingPermissions', 'providers'] as const;
const sorted = (v: unknown) => json((v as { id?: string; botId?: string; name?: string }[]) ?? []).map((x) => { delete (x as { commands?: unknown }).commands; return x; }).sort((a, b) => `${a.id ?? a.botId}/${a.name}`.localeCompare(`${b.id ?? b.botId}/${b.name}`));
const shown = (m: Message) => ({ id: m.id, role: m.role, parts: m.parts, status: m.status, stopReason: m.stopReason, error: m.error, reactions: m.reactions ?? [], followUps: m.followUps ?? [] });

/**
 * the device and the window hold what the same device would be given if it had never been here before (`since`: more
 * happened after its hello, which the window followed and the hello's own snapshot is too early for)
 */
async function sameAsFresh(d: Device, since = false): Promise<void> {
  const fresh = device(d.token);
  await up(fresh);
  expect(fresh.hellos[0]!.snapshot).toBeTruthy();
  if (!since) expect(still(d.c.snapshot!)).toEqual(still(fresh.c.snapshot!));
  const s = store.getState();
  for (const k of LISTS) expect(sorted(s[k]), k).toEqual(sorted(fresh.c.snapshot![k]));
  expect(json(s.settings)).toEqual(json(fresh.c.snapshot!.settings));
  for (const [id, c] of Object.entries(s.convo)) {
    if (!c.loaded) continue;
    const page = await fresh.c.call('threads.history', { id, limit: 100 });
    expect(c.ids.map((x) => json(shown(c.byId[x]!))), id).toEqual(page.messages.map((m) => json(shown(m))));
  }
  expect(d.errors).toEqual([]);
  fresh.c.close();
}

const settle = async () => { await wait(60); core.ctx.bus.flush(); };
async function say(threadId: string, text: string, clientId?: string): Promise<void> {
  await core.services.chat.send({ threadId, text, attachments: [], images: [], ...(clientId ? { clientId } : {}) } as never);
  await vi.waitFor(() => { const m = core.services.threads.messages(threadId).at(-1)!; expect(m.role).toBe('agent'); expect(m.status).not.toBe('streaming'); });
}

let bo: string;
let ada: string;
let boBot: Bot;
let adaBot: Bot;
const bot = (name: string, memberId: string, shared = false): Bot => {
  const b = core.services.bots.create({ name, providerId: 'claude-code' } as Parameters<typeof core.services.bots.create>[0]);
  return core.services.bots.update(b.id, { memberId, shared });
};
/** each agent's first chat, the one that is read */
const chats = new Map<string, string>();
const chatOf = (b: Bot) => chats.get(b.id)!;

beforeAll(async () => {
  (globalThis as { document?: unknown }).document ??= { visibilityState: 'visible', hasFocus: () => true, documentElement: { lang: '', dir: '' }, addEventListener() {}, removeEventListener() {} };
  ({ applyEvent } = await renderer<{ applyEvent: typeof applyEvent }>('events.ts'));
  store = await renderer('store.ts');
  kept = await renderer('keptChats.ts');
  root = mkdtempSync(join(tmpdir(), 'labib-reconnect-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: async () => ({ shown: false, error: 'headless' }),
    version: '2027.1.2', hostName: 'Acme', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    cloud: { publicUrl: 'https://ab12cd34ef.agent37.app', controlToken: 'ctl', backendUrl: 'https://cloud.test', backendToken: 'bk', maxLiveSessions: 6 },
  });
  await core.start();
  runtime.reply = (text) => `you said: ${text.slice(-40)}`;
  await core.services.providers.refresh();
  core.services.system.setCloudState({ state: 'ok', logins: 'own' });
  ada = await pair('acc_ada', 'owner');
  bo = await pair('acc_bo', 'full');
  boBot = bot('Bo bot', 'acc_bo');
  adaBot = bot('Ada bot', 'acc_ada', true);
  for (const b of [boBot, adaBot]) { chats.set(b.id, core.services.threads.chatFor(b.id).id); await say(chatOf(b), 'hello'); for (let i = 0; i < 12; i++) core.services.threads.create({ botId: b.id, title: `Chat ${i}` }); }
  await settle();
}, 180_000); // the window's modules are many, and a busy machine takes its time over them

beforeEach(() => settle());

// a test that failed leaves nothing writing into the next one's window
afterEach(() => { for (const c of open.splice(0)) c.close(); });

afterAll(async () => {
  await core.stop();
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('coming back', () => {
  it('with nothing missed: a few hundred bytes, and the chats read stay', async () => {
    const d = onScreen(device(bo));
    await up(d);
    await read(d, chatOf(boBot));
    d.c.close();
    await settle();
    await up(d);
    expect(d.c.caughtUp).toBe(true);
    expect(d.hellos[1]!.snapshot).toBeUndefined();
    // its own "last seen" and the uptime changed, and nothing else goes
    const patch = d.hellos[1]!.snapshotPatch as { set?: object; lists?: object };
    expect(Object.keys(patch.set ?? {}).filter((k) => k !== 'system')).toEqual([]);
    expect(Object.keys(patch.lists ?? {}).filter((k) => k !== 'devices')).toEqual([]);
    expect(d.bytes[1]! * 5).toBeLessThan(d.bytes[0]!);
    expect(store.getState().convo[chatOf(boBot)]!.loaded).toBe(true);
    await sameAsFresh(d);
    d.c.close();
  });

  it('after any mix of changes, said by an event or not: the same as a device that took everything', async () => {
    const d = onScreen(device(bo));
    await up(d);
    await read(d, chatOf(boBot));
    await read(d, chatOf(adaBot));
    const s = core.services;
    const st = core.ctx.store;
    const mine = () => s.threads.list({ limit: 200 }).filter((t) => t.botId === boBot.id && t.id !== chatOf(boBot));
    let n = 0;
    const changes: Record<string, () => unknown> = {
      'a chat renamed': () => s.threads.rename(mine()[0]!.id, `Renamed ${++n}`),
      'a chat made': () => s.threads.create({ botId: boBot.id, title: `New ${++n}` }),
      'a chat deleted': () => s.threads.delete(mine().at(-1)!.id),
      'a chat archived': () => s.threads.archive(mine()[1]!.id, n++ % 2 === 0),
      'a message and its reply': () => say(chatOf(boBot), `message ${++n}`),
      'a message deleted': async () => { await say(chatOf(boBot), `gone ${++n}`); s.threads.deleteMessage(chatOf(boBot), s.threads.messages(chatOf(boBot)).at(-1)!.id); },
      'a reaction': () => s.chat.react(chatOf(boBot), s.threads.messages(chatOf(boBot)).at(-1)!.id, 'user', ['👍', '🎉'][n++ % 2]!),
      'an agent changed': () => s.bots.update(boBot.id, { emoji: ['🐪', '🌴'][n++ % 2]! }),
      'an agent made': () => bot(`Made ${++n}`, 'acc_bo'),
      'an agent deleted': async () => { const b = bot(`Short ${++n}`, 'acc_bo'); await s.bots.delete(b.id, false as never); },
      'another person’s agent': () => bot(`Ada’s ${++n}`, 'acc_ada'),
      'a routine': () => s.routines.create({ botId: boBot.id, name: `Routine ${++n}`, prompt: 'x', schedule: '0 9 * * *', enabled: false } as never),
      'a skill': () => s.skills.save(boBot.id, `skill-${++n}`, 'd', 'b'),
      'a setting': () => s.settings.update({ globalInstructions: `Say ${++n}` }),
      // none of these says an event
      'a setting, unsaid': () => st.settings.set({ ...st.settings.get(), voice: { ...st.settings.get().voice, language: ['ar', 'en'][n++ % 2] } } as never),
      'a chat, unsaid': () => { const t = mine()[2]!; st.threads.put({ ...t, title: `Unsaid ${++n}` }); },
      'a chat gone, unsaid': () => st.threads.delete(mine().at(-2)!.id),
      'the order of the agents, unsaid': () => st.bots.set([...st.bots.get()].reverse()),
    };
    const names = Object.keys(changes);
    for (let round = 0; round < 6; round++) {
      d.c.close();
      const now = round < 2 ? names.filter((_, i) => i % 2 === round) : names.filter((_, i) => (i * 7 + round * 5) % 11 < 4);
      for (const name of now) await changes[name]!();
      await settle();
      await up(d);
      expect(d.c.caughtUp, now.join(', ')).toBe(true);
      expect(store.getState().convo[chatOf(boBot)]!.loaded).toBe(true);
      await sameAsFresh(d);
    }
    d.c.close();
  }, 60_000);

  it('a message sent from here whose answer was lost with the line: once, as the computer has it', async () => {
    const d = onScreen(device(bo));
    await up(d);
    const chat = chatOf(boBot);
    await read(d, chat);
    const clientId = `local:${Date.now()}-a`;
    const now = Date.now();
    store.mergeConversation(chat, [{ id: clientId, clientId, threadId: chat, role: 'user', parts: [{ type: 'text', text: 'are you there' }], status: 'complete', via: 'desktop', createdAt: now, updatedAt: now } as Message]);
    d.c.close();
    await say(chat, 'are you there', clientId);
    await settle();
    await up(d);
    const c = store.getState().convo[chat]!;
    expect(c.ids.filter((id) => JSON.stringify(c.byId[id]!.parts).includes('are you there')).filter((id) => c.byId[id]!.role === 'user')).toHaveLength(1);
    await sameAsFresh(d);
    d.c.close();
  });
});

describe('a reply under way when the line drops', () => {
  const words = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => `w${from + i} `).join('');
  const stream = async () => {
    const d = onScreen(device(bo));
    await up(d);
    const chat = chatOf(boBot);
    await read(d, chat);
    const real = runtime.prompt.bind(runtime);
    let go = { now: () => undefined as void };
    const step = () => new Promise<void>((r) => { go = { now: r }; });
    runtime.prompt = async (sessionId) => {
      const op = runtime.hooks.onTurnOp.bind(runtime.hooks, sessionId);
      // a part that comes with its first words, then goes on
      op({ op: 'part', partIndex: 0, part: { type: 'text', text: 'One ' } } as never);
      for (let i = 0; i < 30; i++) {
        // and another such, begun and gone on with while nobody is there
        if (i === 10) op({ op: 'part', partIndex: 1, part: { type: 'text', text: 'Two ' } } as never);
        op({ op: 'delta', partIndex: i < 10 ? 0 : 1, partType: 'text', delta: `w${i} ` } as never);
        if (i % 10 === 9) await step();
      }
      return { stopReason: 'end_turn' } as never;
    };
    try {
      await core.services.chat.send({ threadId: chat, text: 'go', attachments: [], images: [] } as never);
      const text = () => JSON.stringify(core.services.threads.messages(chat).at(-1)!.parts);
      await vi.waitFor(() => expect(text()).toContain('w9'));
      await settle();
      // cut off mid-stream, twice, the second time before it can have read what it missed
      d.c.reconnectNow();
      d.c.close();
      go.now();
      await vi.waitFor(() => expect(text()).toContain('w19'));
      await settle();
      const hello = d.hellos.length;
      d.c.connect();
      await vi.waitFor(() => expect(d.hellos.length).toBeGreaterThan(hello));
      d.c.close();
      go.now();
      await vi.waitFor(() => expect(text()).toContain('w29'));
      await up(d);
      expect(d.c.caughtUp).toBe(true);
      go.now();
      await vi.waitFor(() => expect(core.services.threads.messages(chat).at(-1)!.status).toBe('complete'));
      await settle();
      await wait(200);
      const c = store.getState().convo[chat]!;
      expect(c.loaded).toBe(true);
      expect(c.byId[c.ids.at(-1)!]!.parts).toEqual([{ type: 'text', text: `One ${words(0, 10)}` }, { type: 'text', text: `Two ${words(10, 30)}` }]);
      await sameAsFresh(d, true);
    } finally { runtime.prompt = real; d.c.close(); }
  };
  it('is whole again, word for word', stream, 30_000);
  it('also where events go packed together (AppuBot Connect)', async () => {
    BATCH_WINDOW_MS.local = 120;
    try { await stream(); } finally { delete BATCH_WINDOW_MS.local; }
  }, 30_000);
});

describe('what it may see changed while away', () => {
  it('an agent no longer shared: gone with its chats and their messages; shared again: back', async () => {
    const d = onScreen(device(bo));
    await up(d);
    const chat = chatOf(adaBot);
    await read(d, chat);
    d.c.close();
    core.services.bots.update(adaBot.id, { shared: false });
    await say(chat, 'for Ada alone');
    await settle();
    await up(d);
    expect(d.c.caughtUp).toBe(true);
    const told = JSON.stringify([d.c.snapshot, store.getState().bots, store.getState().threads, store.getState().convo]);
    expect(told).not.toContain(adaBot.id);
    expect(told).not.toContain(chat);
    expect(JSON.stringify(d.hellos.at(-1))).not.toContain('Ada alone');
    await sameAsFresh(d);

    d.c.close();
    core.services.bots.update(adaBot.id, { shared: true });
    await settle();
    await up(d);
    expect(d.c.snapshot!.threads.some((t) => t.id === chat)).toBe(true);
    await sameAsFresh(d);
    d.c.close();
  });

  it('another role, or someone else naming this snapshot: everything afresh', async () => {
    const d = onScreen(device(bo));
    await up(d);
    await read(d, chatOf(boBot));
    d.c.close();
    core.services.devices.setMemberRole('acc_bo', 'owner');
    await settle();
    await up(d);
    expect(d.c.caughtUp).toBe(false);
    expect(d.hellos[1]!.snapshot).toBeTruthy();
    expect(store.getState().convo[chatOf(boBot)]!.loaded).toBe(false);
    await sameAsFresh(d);
    d.c.close();
    core.services.devices.setMemberRole('acc_bo', 'full');

    const hello = await raw({ token: ada, lastSeq: core.ctx.bus.seq, bootId: core.ctx.bus.bootId, snapshotId: d.hellos.at(-1)!.snapshotId, features: ['snapshot-patch'] });
    expect(hello.snapshot).toBeTruthy();
    expect(hello.snapshotPatch).toBeUndefined();
  });
});

describe('as it always was', () => {
  it('more missed than is kept: everything, and the chats are read again', async () => {
    const d = onScreen(device(bo));
    await up(d);
    await read(d, chatOf(boBot));
    d.c.close();
    const t = core.services.threads.create({ botId: boBot.id, title: 'Busy' });
    for (let i = 0; i < 1300; i++) core.services.threads.rename(t.id, `Busy ${i}`);
    await settle();
    await up(d);
    expect(d.hellos[1]).toMatchObject({ gap: true });
    expect(d.hellos[1]!.snapshot).toBeTruthy();
    expect(d.c.caughtUp).toBe(false);
    expect(store.getState().convo[chatOf(boBot)]!.loaded).toBe(false);
    await sameAsFresh(d);
    d.c.close();
  }, 30_000);

  it('an older app gets a whole snapshot and nothing it doesn’t know', async () => {
    const hello = await raw({ token: bo, lastSeq: core.ctx.bus.seq, bootId: core.ctx.bus.bootId, features: ['batch'] });
    expect(hello.snapshot).toBeTruthy();
    expect(hello).not.toHaveProperty('snapshotId');
    expect(hello).not.toHaveProperty('snapshotPatch');
  });

  it('the store showed another computer meanwhile: its chats are read again', async () => {
    const d = onScreen(device(bo));
    await up(d);
    await read(d, chatOf(boBot));
    d.c.close();
    kept.storeSwapped();
    await up(d);
    expect(d.c.caughtUp).toBe(true);
    expect(store.getState().convo[chatOf(boBot)]!.loaded).toBe(false);
    d.c.close();
  });
});

/** a connect frame of one's own making, and the hello it gets */
function raw(connect: Record<string, unknown>): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${core.gateway.port}/ws`);
    ws.on('error', reject);
    ws.on('open', () => ws.send(JSON.stringify({ type: 'connect', protocolVersion: PROTOCOL_VERSION, device: { id: 'raw', name: 'raw', platform: 'desktop' }, ...connect })));
    ws.on('message', (d) => { ws.close(); resolve(JSON.parse(String(d)) as Record<string, unknown>); });
  });
}
