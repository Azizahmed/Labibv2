/**
 * The first merge (docs/SYNC-PLAN.md, Phase 5), end to end on two machines (twoCopies.ts): someone with agents on their
 * computer and in the cloud ends with one Labib, the cloud's, and can bring the computer's back; a cloud computer nobody
 * used yet takes the computer's instead.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Core } from '../../desktop/src/main/core/app';
import type { CoreDeps } from '../../desktop/src/main/core/context';
import { createOfficeHost } from '../../../labib/packages/office-mcp/src/host';
import { MessageSchema, ThreadSchema } from '@appubot/protocol';
import { syncStatus } from '../../desktop/src/main/core/sync/status';
import { twoCopies, type TwoCopies } from './twoCopies';

let two: TwoCopies;
afterEach(() => two?.stop());

const office: Partial<CoreDeps> = { office: (ctx) => createOfficeHost(ctx as never) as never };
const names = (c: Core) => c.services.bots.list().map((b) => b.name).sort();
const round = () => two.mac.core.services.cloudSync!.round('test');
let n = 0;
/** an agent with a memory, a skill file, a chat and a routine */
function agent(c: Core, name: string) {
  const s = c.services;
  const bot = s.bots.create({ name, providerId: 'claude-code', instructions: `You are ${name}`, role: `${name} role` });
  s.bots.setMemory(bot.id, `# Memory\n\n- ${name} remembers\n`);
  mkdirSync(join(bot.workspace, 'outbox'), { recursive: true });
  writeFileSync(join(bot.workspace, 'outbox', `${name}.txt`), `made by ${name}`);
  s.sync!.scanAgent(bot); // as after a turn
  say(c, bot.id, `hello ${name}`);
  const routine = s.routines.create({ botId: bot.id, name: `${name} brief`, prompt: 'Brief', schedule: '0 0 1 1 *', timeZone: 'Asia/Riyadh', enabled: true, deliverTo: 'thread' });
  return { bot, routine };
}
function say(c: Core, botId: string, text: string): string {
  const id = `thread_${++n}`;
  c.ctx.store.threads.put(ThreadSchema.parse({ id, botId, title: text, providerId: 'claude-code', cwd: '/x', createdAt: n, updatedAt: n }));
  c.ctx.store.threads.setMessages(id, [MessageSchema.parse({ id: `msg_${n}`, threadId: id, role: 'user', parts: [{ type: 'text', text }], status: 'complete', createdAt: n, updatedAt: n })]);
  return id;
}
const texts = (c: Core, botId: string) => c.ctx.store.threads.list().filter((t) => t.botId === botId).flatMap((t) => c.ctx.store.threads.getMessages(t.id)).flatMap((m) => m.parts).flatMap((p) => (p.type === 'text' ? [p.text] : []));
const logOf = (dataDir: string) => readFileSync(join(dataDir, 'sync', 'ops.jsonl'), 'utf8');

describe('agents on the computer and in the cloud', () => {
  it('become the cloud’s everywhere, the computer’s kept in a backup they come back from', async () => {
    two = await twoCopies(undefined, { met: false, mac: office });
    const { mac, cloud } = two;
    const local = agent(mac.core, 'Local');
    const second = mac.core.services.bots.create({ name: 'Second', providerId: 'claude-code' });
    const theirs = agent(cloud.core, 'Cloudy');
    const group = mac.core.services.groups.create({ name: 'Room', botIds: [local.bot.id, second.id], leadId: local.bot.id });
    mac.core.services.groups.restore({ id: group.id, chats: [{ title: '', createdAt: 1, messages: [{ from: { kind: 'user' }, text: 'room talk', mentions: [local.bot.id], hop: 0, createdAt: 2 }] }] });
    const v = mac.core.services.vault;
    v.save({ kind: 'login', name: 'Bank', username: 'sam', secrets: { password: 'mine-only' } });
    v.save({ kind: 'login', name: 'Mail', username: 'sam', secrets: { password: 'same' } });
    cloud.core.services.vault.save({ kind: 'login', name: 'Mail', username: 'sam', secrets: { password: 'same' } });
    mac.core.services.channels.add({ botId: local.bot.id });
    const loose = mac.core.services.files.upload(Buffer.from('a plan'), 'plan.txt', 'text/plain');
    const manager = mac.core.ctx.s.system.info().officeManagerId!;

    // until they are one, each is its own
    await cloud.core.services.runner!.tick();
    await mac.core.services.runner!.tick();
    expect(mac.core.services.runner!.alone).toBe(true);
    const said: string[] = [];
    mac.core.ctx.bus.on((e) => { if (e.event === 'bot.deleted') said.push((e.payload as { id: string }).id); });

    expect(syncStatus(mac.core.ctx).labib).toBeUndefined();
    expect(await round()).not.toBeNull();
    await round();
    // the phone app shows the two as one by this
    expect(syncStatus(mac.core.ctx).labib).toBe(syncStatus(cloud.core.ctx).labib);
    expect(syncStatus(mac.core.ctx).labib).toBeTruthy();

    // one Labib: the cloud's agents and Labib's own, the same on both; the cloud's first agent is no second Labib
    expect(names(mac.core)).toEqual(['Assistant', 'Cloudy', 'Labib']);
    expect(names(cloud.core)).toEqual(names(mac.core));
    expect(mac.core.ctx.s.system.info().officeManagerId).toBe(manager);
    expect(cloud.core.ctx.s.system.info().officeManagerId).toBe(manager);
    expect(said).toContain(local.bot.id);
    const here = mac.core.services.bots.get(theirs.bot.id)!;
    expect(readFileSync(join(here.workspace, 'outbox', 'Cloudy.txt'), 'utf8')).toBe('made by Cloudy');
    expect(readFileSync(join(here.workspace, 'MEMORY.md'), 'utf8')).toContain('Cloudy remembers');
    expect(texts(mac.core, theirs.bot.id)).toEqual(['hello Cloudy']);
    expect(mac.core.services.routines.list().map((r) => r.name)).toEqual(['Cloudy brief']);
    expect(mac.core.services.groups.list()).toEqual([]);
    // nothing of the computer's agents ever went to the cloud, not even that they were deleted
    for (const word of [local.bot.id, second.id, 'hello Local', 'Local remembers', group.id]) {
      expect(logOf(cloud.dataDir)).not.toContain(word);
      expect(logOf(mac.dataDir)).not.toContain(word);
    }
    expect(existsSync(local.bot.workspace)).toBe(false);

    // what costs work to enter again came along, what both had once
    expect(cloud.core.services.vault.list().items.map((i) => i.name).sort()).toEqual(['Bank', 'Mail']);
    const bank = cloud.core.services.vault.list().items.find((i) => i.name === 'Bank')!;
    expect(cloud.core.services.vault.reveal(bank.id, 'password')).toEqual({ value: 'mine-only' });
    expect(mac.core.services.vault.list().items).toHaveLength(2);
    expect(mac.core.services.channels.list()).toEqual([]);
    expect(mac.core.services.files.getRecord(loose.id)).toBeTruthy();

    // the lease is shared from now on
    await cloud.core.services.runner!.tick();
    await mac.core.services.runner!.tick();
    const st = await mac.core.ctx.s.firstMerge!.status();
    expect(st).toMatchObject({ kept: 'cloud', backup: { agents: 2, groups: 1 } });

    // and the way back: new agents beside the others, on both
    expect(await mac.core.services.firstMerge!.bringBack()).toEqual({ agents: 2, failed: [] });
    await round();
    expect(names(cloud.core)).toEqual(names(mac.core));
    const back = cloud.core.services.bots.list().find((b) => b.name === 'Local')!;
    expect(back).toMatchObject({ role: 'Local role', instructions: 'You are Local' });
    expect(texts(cloud.core, back.id)).toEqual(['hello Local']);
    expect(readFileSync(join(back.workspace, 'outbox', 'Local.txt'), 'utf8')).toBe('made by Local');
    expect(readFileSync(join(back.workspace, 'MEMORY.md'), 'utf8')).toContain('Local remembers');
    expect(cloud.core.services.routines.list().find((r) => r.botId === back.id)).toMatchObject({ name: 'Local brief', enabled: true, timeZone: 'Asia/Riyadh' });
    const room = mac.core.services.groups.list()[0]!;
    const macBack = mac.core.services.bots.list().find((b) => b.name === 'Local')!;
    expect(room).toMatchObject({ name: 'Room', leadId: macBack.id });
    expect(mac.core.services.groups.history(room.id).messages).toMatchObject([{ text: 'room talk', mentions: [macBack.id] }]);
    // asked twice, nothing comes twice
    expect(await mac.core.services.firstMerge!.bringBack()).toEqual({ agents: 0, failed: [] });
  }, 60_000);

  it('waits while an agent works here, and starts over when something changed during the backup', async () => {
    two = await twoCopies(undefined, { met: false });
    const { mac, cloud } = two;
    const local = agent(mac.core, 'Local');
    agent(cloud.core, 'Cloudy');
    const thread = mac.core.ctx.store.threads.list().find((t) => t.botId === local.bot.id)!;
    mac.core.ctx.store.threads.put({ ...thread, status: 'running' });
    expect(await round()).toBeNull();
    expect(mac.core.services.cloudSync!.waiting).toBe('busy');
    expect(names(mac.core)).toContain('Local');
    mac.core.ctx.store.threads.put({ ...thread, status: 'idle' });

    const bundles = mac.core.services.botBundle;
    const pack = bundles.pack.bind(bundles);
    bundles.pack = async (...a) => { const r = await pack(...a); say(mac.core, local.bot.id, 'said during the backup'); return r; };
    expect(await round()).toBeNull();
    expect(names(mac.core)).toContain('Local');
    expect(readdirSync(join(mac.dataDir, 'backups'))).toEqual([]);

    bundles.pack = async () => { throw new Error('disk full'); };
    expect(await round()).toBeNull();
    expect(names(mac.core)).toContain('Local');
    expect(texts(mac.core, local.bot.id)).toContain('said during the backup');

    bundles.pack = pack;
    expect(await round()).not.toBeNull();
    expect(names(mac.core)).not.toContain('Local');
  }, 60_000);

  it('leaves an agent’s folder where it is when the backup couldn’t take all of it', async () => {
    two = await twoCopies(undefined, { met: false });
    const { mac, cloud } = two;
    const local = agent(mac.core, 'Local');
    const other = agent(mac.core, 'Other');
    // (a bundle leaves .git out)
    const coder = agent(mac.core, 'Coder');
    mkdirSync(join(coder.bot.workspace, 'site', '.git'), { recursive: true });
    writeFileSync(join(coder.bot.workspace, 'site', '.git', 'HEAD'), 'ref: refs/heads/main');
    agent(cloud.core, 'Cloudy');
    const bundles = mac.core.services.botBundle;
    const pack = bundles.pack.bind(bundles);
    bundles.pack = async (bot, ...a) => ({ ...(await pack(bot, ...a)), ...(bot.id === local.bot.id ? { left: 1 } : {}) });
    expect(await round()).not.toBeNull();
    expect(names(mac.core)).not.toContain('Local');
    expect(readFileSync(join(local.bot.workspace, 'outbox', 'Local.txt'), 'utf8')).toBe('made by Local');
    expect(existsSync(other.bot.workspace)).toBe(false);
    expect(existsSync(join(coder.bot.workspace, 'site', '.git', 'HEAD'))).toBe(true);
  }, 60_000);

  it('goes on where it was cut short, with the backup it made', async () => {
    two = await twoCopies(undefined, { met: false });
    const { mac, cloud } = two;
    const local = agent(mac.core, 'Local');
    agent(cloud.core, 'Cloudy');
    const sync = mac.core.services.sync as unknown as { materialize: (...a: unknown[]) => unknown };
    const materialize = sync.materialize.bind(sync);
    sync.materialize = () => { throw new Error('disk full'); };
    expect(await round()).toBeNull();
    // not one Labib yet: nothing is swapped, no lease is taken
    expect(mac.core.services.firstMerge!.done).toBe(false);
    expect(mac.core.services.firstMerge!.status()).toBeUndefined();
    sync.materialize = materialize;
    (mac.core.services.cloudSync as unknown as { nextTry: number }).nextTry = 0;
    expect(await round()).not.toBeNull();
    expect(names(mac.core)).toEqual(names(cloud.core));
    expect(names(cloud.core)).not.toContain('Local');
    expect(existsSync(local.bot.workspace)).toBe(false);
    expect(mac.core.services.firstMerge!.status()).toMatchObject({ kept: 'cloud', backup: { agents: 2 } });
    expect(await mac.core.services.firstMerge!.bringBack()).toMatchObject({ failed: [] });
    expect(texts(mac.core, mac.core.services.bots.list().find((b) => b.name === 'Local')!.id)).toEqual(['hello Local']);
  }, 60_000);

  it('never mixes two accounts: the other one’s Labib comes, and nothing of the first goes there', async () => {
    two = await twoCopies(undefined, { met: true });
    const { mac, cloud } = two;
    agent(mac.core, 'First');
    mac.core.services.vault.save({ kind: 'login', name: 'First bank', username: 'sam', secrets: { password: 'first-secret' } });
    // this computer was one with another account's cloud computer until now
    const file = join(mac.dataDir, 'sync', 'merged.json');
    const rec = { ...JSON.parse(readFileSync(file, 'utf8')), account: 'acc_other', cloud: 'othernode0' };
    const merge = mac.core.services.firstMerge as unknown as { rec: object; done: boolean };
    merge.rec = rec;
    expect(merge.done).toBe(false);
    const macKeys = mac.core.services.sync!.keyring!.all().map((k) => k.id);
    expect(await round()).not.toBeNull();
    expect(names(mac.core)).toEqual(names(cloud.core));
    expect(names(cloud.core)).not.toContain('First');
    expect(mac.core.services.vault.list().items).toEqual([]);
    expect(cloud.core.services.vault.list().items).toEqual([]);
    expect(logOf(cloud.dataDir)).not.toContain('First');
    expect(cloud.core.services.sync!.keyring!.all().filter((k) => macKeys.includes(k.id))).toEqual([]);
    expect(mac.core.services.firstMerge!.status()).toMatchObject({ kept: 'cloud', backup: { agents: 1 } });
  }, 60_000);
});

describe('a cloud computer nobody used yet', () => {
  it('takes the computer’s agents and settings, and its first agent goes', async () => {
    two = await twoCopies(undefined, { met: false, mac: office });
    const { mac, cloud } = two;
    const local = agent(mac.core, 'Local');
    mac.core.services.settings.update({ theme: 'dark' });
    cloud.core.services.settings.update({ theme: 'light' });
    const before = names(mac.core);
    // cut short right after the choice: the next round goes on the same way
    const sync = cloud.core.services.sync!;
    const receive = sync.receive.bind(sync);
    let once = true;
    sync.receive = (ops) => { if (once) { once = false; receive(ops.slice(0, 5)); throw new Error('cut'); } return receive(ops); };
    expect(await round()).toBeNull();
    expect(names(mac.core)).toEqual(before);
    (mac.core.services.cloudSync as unknown as { nextTry: number }).nextTry = 0;
    expect(await round()).not.toBeNull();
    expect(names(mac.core)).toEqual(before);
    expect(names(cloud.core)).toEqual(before);
    expect(texts(cloud.core, local.bot.id)).toEqual(['hello Local']);
    expect([mac.core.services.settings.get().theme, cloud.core.services.settings.get().theme]).toEqual(['dark', 'dark']);
    expect(mac.core.services.firstMerge!.status()).toMatchObject({ kept: 'computer' });
    expect(mac.core.services.firstMerge!.status()!.backup).toBeUndefined();
  }, 60_000);
});

describe('“Only in the cloud” with one Labib', () => {
  it('leaves the lease to the cloud computer, and takes it back when turned off', async () => {
    two = await twoCopies();
    const { mac, cloud } = two;
    await cloud.core.services.runner!.tick();
    await mac.core.services.runner!.tick();
    expect(mac.core.services.runner!.mine).toBe(true);
    let only = true;
    mac.core.services.cloudAccount.cloudOnly = () => only;
    await mac.core.services.runner!.tick();
    await cloud.core.services.runner!.tick();
    expect([mac.core.services.runner!.mine, cloud.core.services.runner!.mine]).toEqual([false, true]);
    expect((await mac.core.services.runner!.tick(), mac.core.services.runner!.mine)).toBe(false);
    only = false;
    await mac.core.services.runner!.tick();
    expect(mac.core.services.runner!.mine).toBe(true);
  }, 30_000);
});
