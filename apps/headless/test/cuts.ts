/**
 * What the move tests share (homeCuts.*.e2e.test.ts, homeCases.e2e.test.ts): something of every kind a person has, a way
 * to say that all of it is there, to take both copies to the end of a move, and to say that only one of them runs.
 */
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';
import { MessageSchema, ThreadSchema } from '@appubot/protocol';
import type { Core } from '../../desktop/src/main/core/app';
import { digestOf } from '../../desktop/src/main/core/sync/digest';
import { backendTokenFor } from '../../../labib/server/src/context';
import { DAY, MINUTE } from '../../../labib/server/src/util';
import type { Copy, TwoCopies } from './twoCopies';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const until = (at: number) => sleep(Math.max(0, at - Date.now()));
/** waits for something a turn under way does by itself */
export async function seen(done: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 500 && !done(); i++) await sleep(20);
  expect(done(), what).toBe(true);
}
export const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

/** Telegram, that answers every bot and has nothing to say */
export const telegram = () => (async (url: string | URL | Request) => {
  const updates = String(url instanceof Request ? url.url : url).includes('getUpdates');
  if (updates) await new Promise((done) => setTimeout(done, 200).unref());
  return new Response(JSON.stringify({ ok: true, result: updates ? [] : { id: 111, is_bot: true, username: 'a_bot', first_name: 'Bot' } }), { headers: { 'content-type': 'application/json' } });
}) as typeof fetch;

/* ------------------------------------------------------------------------------------------------- what is there */

/** one thing that must be there: how it is read, and what it read as when it was made */
export interface Thing { what: string; has(c: Core): void }

let n = 0;
/** a chat with messages, as turns leave them */
export function say(c: Core, botId: string, ...words: string[]): string {
  const id = `thread_${Date.now().toString(36)}_${++n}`;
  const now = Date.now();
  c.ctx.store.threads.put(ThreadSchema.parse({ id, botId, title: words[0], providerId: 'claude-code', cwd: '/x', createdAt: now, updatedAt: now }));
  c.ctx.store.threads.setMessages(id, words.map((w, i) => MessageSchema.parse({ id: `msg_${id}_${i}`, threadId: id, role: i % 2 ? 'agent' : 'user', parts: [{ type: 'text', text: w }], status: 'complete', createdAt: now + i, updatedAt: now + i })));
  return id;
}
export const texts = (c: Core, botId: string): string[] => c.ctx.store.threads.list().filter((t) => t.botId === botId)
  .flatMap((t) => c.ctx.store.threads.getMessages(t.id)).flatMap((m) => m.parts).flatMap((p) => (p.type === 'text' ? [p.text] : []));

const chat = (botId: string, words: string[]): Thing => ({ what: `chat ${words[0]}`, has: (c) => expect(texts(c, botId), words[0]).toEqual(expect.arrayContaining(words)) });
const agentThing = (botId: string, name: string): Thing => ({ what: `agent ${name}`, has: (c) => expect(c.services.bots.get(botId)?.name, `agent ${name}`).toBe(name) });
export const memoryLine = (botId: string, line: string): Thing => ({ what: `memory ${line}`, has: (c) => expect(c.services.bots.getMemory(botId).memory, `memory: ${line}`).toContain(line) });
export const folderFile = (botId: string, rel: string, bytes: Buffer): Thing => ({
  what: `file ${rel}`,
  has: (c) => {
    let got: string | undefined;
    try { got = sha(readFileSync(join(c.services.bots.get(botId)!.workspace, ...rel.split('/')))); } catch (e) { got = String((e as { code?: string }).code); }
    expect(got, `file ${rel} of ${botId}`).toBe(sha(bytes));
  },
});
const chatFile = (id: string, name: string, bytes: Buffer): Thing => ({
  what: `chat file ${name}`,
  has: (c) => {
    let got: string | undefined;
    try { got = sha(readFileSync(c.services.files.getRecord(id)!.storedPath)); } catch (e) { got = String((e as { code?: string }).code ?? e); }
    expect(got, `chat file ${name}`).toBe(sha(bytes));
  },
});

export function write(c: Core, botId: string, rel: string, bytes: Buffer | string): Buffer {
  const b = Buffer.from(bytes);
  const ws = c.services.bots.get(botId)!.workspace;
  mkdirSync(join(ws, ...rel.split('/').slice(0, -1)), { recursive: true });
  writeFileSync(join(ws, ...rel.split('/')), b);
  return b;
}

/** an agent with instructions, a memory, a file and a chat */
export function agent(c: Core, name: string): { id: string; things: Thing[] } {
  const bot = c.services.bots.create({ name, providerId: 'claude-code', instructions: `You are ${name}` });
  c.services.bots.setMemory(bot.id, `# Memory\n\n- ${name} remembers\n`);
  const bytes = write(c, bot.id, `outbox/${name}.txt`, `made by ${name}`);
  c.services.sync?.scanAgent(c.services.bots.get(bot.id)!);
  const words = [`hello ${name}`, `${name} at your service`];
  say(c, bot.id, ...words);
  return { id: bot.id, things: [agentThing(bot.id, name), memoryLine(bot.id, `${name} remembers`), folderFile(bot.id, `outbox/${name}.txt`, bytes), chat(bot.id, words)] };
}

/** something of every kind, on the computer; `big`: the bytes of the large files (more than one piece of a copy) */
export function everyKind(c: Core, big = 1_300_000): Thing[] {
  const s = c.services;
  const w = agent(c, 'Writer');
  const l = agent(c, 'Ledger');
  const things = [...w.things, ...l.things];
  const large = write(c, w.id, 'outbox/large.bin', randomBytes(big));
  things.push(folderFile(w.id, 'outbox/large.bin', large));
  const plan = randomBytes(700_000);
  const loose = s.files.upload(plan, 'plan.pdf', 'application/pdf');
  things.push(chatFile(loose.id, 'plan.pdf', plan));

  s.routines.create({ botId: w.id, name: 'Yearly brief', prompt: 'Brief', schedule: '0 0 1 1 *', timeZone: 'Asia/Riyadh', enabled: true, deliverTo: 'thread' });
  things.push({ what: 'routine', has: (x) => expect(x.services.routines.list().find((r) => r.name === 'Yearly brief'), 'routine').toMatchObject({ botId: w.id, enabled: true, schedule: '0 0 1 1 *', prompt: 'Brief' }) });

  const group = s.groups.create({ name: 'Room', botIds: [w.id, l.id], leadId: w.id });
  s.groups.restore({ id: group.id, chats: [{ title: '', createdAt: 1, messages: [{ from: { kind: 'user' }, text: 'room talk', mentions: [w.id], hop: 0, createdAt: 2 }] }] });
  things.push({ what: 'group', has: (x) => {
    expect(x.services.groups.list().find((g) => g.id === group.id), 'group').toMatchObject({ name: 'Room', leadId: w.id, botIds: [w.id, l.id] });
    expect(x.services.groups.history(group.id).messages.map((m) => m.text), 'room talk').toContain('room talk');
  } });

  const flow = s.workflows.create({
    name: 'Flow', enabled: false,
    nodes: [{ id: 'n0', x: 0, y: 0, kind: 'trigger', trigger: { type: 'manual' } }, { id: 'n1', x: 0, y: 0, kind: 'output', target: 'notify', action: 'post' }] as never,
    edges: [{ id: 'e0', from: 'n0', to: 'n1' }] as never,
  });
  things.push({ what: 'workflow', has: (x) => expect(x.services.workflows.list().find((f) => f.id === flow.id)?.nodes.length, 'workflow').toBe(2) });

  s.vault.save({ kind: 'apiKey', name: 'OpenAI', envName: 'OPENAI_API_KEY', secrets: { key: 'sk-secret-value' } });
  s.vault.save({ kind: 'login', name: 'Bank', username: 'sam', secrets: { password: 'bank-password' } });
  for (const [name, field, value] of [['OpenAI', 'key', 'sk-secret-value'], ['Bank', 'password', 'bank-password']] as const) {
    things.push({ what: `vault ${name}`, has: (x) => {
      const item = x.services.vault.list().items.find((i) => i.name === name);
      expect(item && x.services.vault.reveal(item.id, field).value, `vault ${name}`).toBe(value);
    } });
  }
  const ch = s.channels.add({ botId: w.id });
  c.ctx.store.channels.update((list) => list.map((x) => (x.id === ch.id ? { ...x, token: '111:aaa', enabled: true, allowedUsers: ['me'] } : x)));
  things.push({ what: 'channel', has: (x) => expect(x.ctx.store.channels.get().find((y) => y.token === '111:aaa'), 'channel').toMatchObject({ botId: w.id, enabled: true, allowedUsers: ['me'] }) });

  // lessons: one that waits, one kept (a skill in the agent's folder), one turned down, and an agent that doesn't learn
  const threadId = s.threads.list({ botId: w.id })[0]!.id;
  const lesson = (name: string) => {
    s.learning!.propose({ botId: w.id, threadId, name, description: `When to ${name}`, body: `1. Do ${name}` });
    return s.learning!.get({ botId: w.id }).items.find((i) => i.skill === name)!.id;
  };
  const waits = lesson('count-twice');
  const kept = lesson('cite-sources');
  s.learning!.keep(kept);
  const refused = lesson('shout-loud');
  s.learning!.discard(refused);
  s.learning!.update({ botId: l.id, learn: false });
  things.push({ what: 'lessons', has: (x) => {
    const of = (id: string) => x.services.learning!.get({ botId: w.id }).items.find((i) => i.id === id);
    expect(of(waits), 'a lesson that waits').toMatchObject({ status: 'waiting', proposal: { body: '1. Do count-twice' } });
    expect(of(kept), 'a lesson kept').toMatchObject({ skill: 'cite-sources' });
    expect(of(kept)!.status, 'a lesson kept').toBeUndefined();
    expect(of(refused)?.status, 'a lesson turned down').toBe('discarded');
    expect(x.services.skills.get(w.id, 'cite-sources').body, 'the skill kept').toContain('1. Do cite-sources');
    expect(x.services.skills.list(w.id).map((k) => k.name)).not.toContain('count-twice');
    expect(x.services.learning!.get({ botId: l.id }).bot?.learn, 'the switch').toBe(false);
  } });
  return things;
}

export function hasAll(c: Core, things: Thing[]): void {
  for (const t of things) t.has(c);
}

/* ------------------------------------------------------------------------------------------------ where it runs */

export const backendHome = async (two: TwoCopies) => (await two.h.ctx.repo.runners.find({}))[0]?.home ?? null;
export const computerRow = async (two: TwoCopies) => (await two.h.ctx.repo.computers.find({})).find((c) => c.state !== 'deleted')!;

/** whether a routine that came due now would start on this copy */
export async function runsOn(c: Core): Promise<boolean> {
  if (c.services.home?.quiet || !c.services.system.cloudWorking() || c.services.cloudAccount?.cloudOnly()) return false;
  return c.services.runner ? c.services.runner.mayRun(Date.now()) : true;
}

/** never two that run, and the computer quiet wherever the backend says the cloud is the home */
export async function oneAtMost(two: TwoCopies, when: string): Promise<void> {
  const mac = await runsOn(two.mac.core);
  const cloud = await runsOn(two.cloud.core);
  expect(mac && cloud, `both run ${when}`).toBe(false);
  if ((await backendHome(two)) === 'cloud') expect(mac, `the computer runs ${when}, though the home is the cloud`).toBe(false);
}

/** turns asked, on whichever copy and run of it, with these words as what was just said (not in what was said before) */
export const asked = (two: TwoCopies, words: string) => [...two.mac.runtimes, ...two.cloud.runtimes]
  .reduce((n2, r) => n2 + r.prompts.filter((p) => { const last = p.blocks.filter((b) => b.type === 'text').at(-1); return last?.type === 'text' && last.text.includes(words); }).length, 0);

/** a routine that comes due once, `ms` from now; answers when */
export function onceRoutine(c: Core, words: string, ms: number): number {
  const at = Date.now() + ms;
  c.services.routines.create({ botId: c.services.bots.list()[0]!.id, name: words, prompt: words, schedule: '', once: at, enabled: true, deliverTo: 'thread' });
  return at;
}

/* -------------------------------------------------------------------------------------------- taking it further */

/** the computer's clock for the move's waits (and the wait after a failure), which a test doesn't sit through */
let ahead = 0;
export function later(c: Core, ms = 5 * MINUTE): void {
  ahead += ms;
  const h = c.services.home as unknown as { o: { now?: () => number } } | undefined;
  if (h) h.o.now = () => Date.now() + ahead;
}

/** one look of everything that looks by itself in a running Labib (`on`: the computer that looks) */
export async function look(two: TwoCopies, on: Copy = two.mac): Promise<void> {
  const { cloud } = two;
  const mac = on;
  later(mac.core);
  await mac.core.services.cloudAccount.refresh().catch(() => undefined);
  await mac.core.services.home?.tick();
  await two.h.work();
  await cloud.core.services.runner?.tick();
  await mac.core.services.runner?.tick();
  await sleep(30);
}

/**
 * Looks until it is done. A move waits while an agent works on the computer, so the looks are for a computer at rest: on
 * a slow machine a turn takes longer than all of them together.
 */
export async function lookUntil(two: TwoCopies, done: () => Promise<boolean> | boolean, what: string, times = 12, on: Copy = two.mac): Promise<void> {
  for (let i = 0; i < times; i++) {
    if (await done()) return;
    await seen(() => on.core.services.chat.busyThreads() === 0, `${what}: the agents on the computer finished`);
    await look(two, on);
  }
  expect(await done(), `${what}: ${JSON.stringify(on.core.services.home?.status())}`).toBe(true);
}

export const movedUp = (two: TwoCopies) => async () => {
  const home = two.mac.core.services.home!;
  return (await backendHome(two)) === 'cloud' && home.where === 'cloud' && !home.status().move && !home.latched;
};
export const movedBack = (two: TwoCopies) => async () => {
  const home = two.mac.core.services.home!;
  return (await backendHome(two)) === 'computer' && !home.away && !home.status().move;
};

/** the two copies hold the same, with nothing waited for */
export function sameOnBoth(two: TwoCopies): void {
  const read = (c: Core) => {
    for (const b of c.ctx.store.bots.get()) c.services.sync!.scanAgent(b);
    return digestOf(c.services.sync!);
  };
  const [a, b] = [read(two.mac.core), read(two.cloud.core)];
  // (named record by record, so a failure says which)
  const records = (c: Core) => Object.fromEntries(Object.keys(a.collections).flatMap((coll) => [...c.services.sync!.state.keys(coll)].map((k) => [`${coll} ${k}`, Object.fromEntries(c.services.sync!.state.live(coll, k)!)])));
  if (JSON.stringify(a.collections) !== JSON.stringify(b.collections)) expect(records(two.mac.core)).toEqual(records(two.cloud.core));
  expect(a.collections).toEqual(b.collections);
  expect([a.wanted, b.wanted]).toEqual([0, 0]);
}

/* -------------------------------------------------------------------------------------------------- the plan */

/** the cloud computer's word to the backend that an agent is at work there (or none is) */
export const beat = async (two: TwoCopies, busy: boolean) => two.h.call('POST', '/v1/computer/heartbeat', {
  token: backendTokenFor(two.h.ctx, (await computerRow(two)).id), body: { busy, busyWhy: busy ? ['1 turn'] : [], clients: 0, takeover: false, noticeSeq: 0 },
});
export const backendTick = async (two: TwoCopies) => { await two.h.services.runner.sweep(); await two.h.worker.schedule(); await two.h.work(); };

/** the subscription runs out, with an agent at work in the cloud (`finishCloud` ends it) */
export async function endPlan(two: TwoCopies): Promise<void> {
  const sub = (await two.h.ctx.repo.subscriptions.find({}))[0]!;
  await two.h.ctx.repo.subscriptions.update(sub.id, { cancelAtPeriodEnd: true });
  two.h.advance(30 * DAY + 1000);
  await two.h.ctx.repo.computers.update((await computerRow(two)).id, { state: 'running' });
  await beat(two, true);
  await backendTick(two);
  expect((await two.h.ctx.repo.subscriptions.find({}))[0]!.status).toBe('expired');
}

/** its last task is done: the backend stops the cloud computer, and it hears that it may not work */
export async function finishCloud(two: TwoCopies): Promise<void> {
  two.h.advance(MINUTE);
  await beat(two, false);
  await backendTick(two);
  expect((await computerRow(two)).state).toBe('export-only');
  await two.beatCloud();
}
