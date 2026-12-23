/**
 * The first merge (docs/SYNC-PLAN.md, Phase 5; docs/HOME-DESIGN.md), end to end on two machines (twoCopies.ts): someone
 * with agents on their computer and in the cloud ends with one Labib that has both sets; a cloud computer nobody used yet
 * takes the computer's. Another account's never mixes: it takes this computer's place, after a backup.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCore, type Core } from '../../desktop/src/main/core/app';
import type { CoreDeps } from '../../desktop/src/main/core/context';
import { createOfficeHost } from '../../../labib/packages/office-mcp/src/host';
import { MessageSchema, ThreadSchema } from '@appubot/protocol';
import { CloudSyncLink } from '../../desktop/src/main/core/sync/cloudLink';
import { digestOf } from '../../desktop/src/main/core/sync/digest';
import { localPeer } from '../../desktop/src/main/core/sync/peer';
import { syncStatus } from '../../desktop/src/main/core/sync/status';
import { twoCopies, type TwoCopies } from './twoCopies';

let two: TwoCopies;
afterEach(() => two?.stop());

const office: Partial<CoreDeps> = { office: (ctx) => createOfficeHost(ctx as never) as never };
const names = (c: Core) => c.services.bots.list().map((b) => b.name).sort();
const botNamed = (c: Core, name: string) => c.services.bots.list().find((b) => b.name === name)!;
const round = () => two.mac.core.services.cloudSync!.round('test');
const retry = () => { (two.mac.core.services.cloudSync as unknown as { nextTry: number }).nextTry = 0; return round(); };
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
const texts = (c: Core, botId: string) => c.ctx.store.threads.list().filter((t) => t.botId === botId).flatMap((t) => c.ctx.store.threads.getMessages(t.id)).flatMap((m) => m.parts).flatMap((p) => (p.type === 'text' ? [p.text] : [])).sort();
/** the cloud computer has a manager of its own already: another computer of this account gave it one, and its starter's name with it */
function managed(c: Core): { id: string; workspace: string } {
  c.services.bots.update(botNamed(c, 'Labib').id, { name: 'Assistant' });
  const boss = c.services.bots.create({ name: 'Labib', providerId: 'claude-code' });
  c.services.sync!.setOfficeManager(boss.id);
  return boss;
}
/** an internet where nobody answers */
const nowhere = (async () => new Response("no", { status: 404 })) as typeof fetch;
/** Telegram, that answers every bot and has nothing to say */
const telegram = () => (async (url: string | URL | Request) => {
  const updates = String(url instanceof Request ? url.url : url).includes('getUpdates');
  if (updates) await new Promise((done) => setTimeout(done, 200).unref());
  return new Response(JSON.stringify({ ok: true, result: updates ? [] : { id: 111, is_bot: true, username: 'a_bot', first_name: 'Bot' } }), { headers: { 'content-type': 'application/json' } });
}) as typeof fetch;
function connect(c: Core, botId: string, token: string): void {
  const ch = c.services.channels.add({ botId });
  c.ctx.store.channels.update((l) => l.map((x) => (x.id === ch.id ? { ...x, token, enabled: true } : x)));
}
/** every kind of key and password there is, each side with its own values (`Search` the same on both) */
function secrets(c: Core, side: 'mac' | 'cloud', botId: string): void {
  const s = c.services;
  s.vault.save({ kind: 'apiKey', name: 'OpenAI', envName: 'OPENAI_API_KEY', secrets: { key: `sk-${side}` } });
  s.vault.save({ kind: 'apiKey', name: 'Search', envName: 'SEARCH_KEY', secrets: { key: 'sk-one' } });
  s.vault.save({ kind: 'login', name: 'Mail', username: 'sam', secrets: { password: `pw-${side}` } });
  s.providers.syncedKeys.write([{ id: 'claude-code', fields: { ANTHROPIC_API_KEY: `ak-${side}`, ...(side === 'mac' ? { ANTHROPIC_BASE_URL: 'https://mac.invalid' } : {}) } }], new Set(['claude-code']));
  s.endpoints.synced.write([{ id: `ep_${side}`, fields: { kind: 'custom', name: 'Server', baseUrl: 'https://models.invalid/v1', models: ['m'], providerKey: 'server', createdAt: 1, apiKey: `ep-${side}` } }], new Set([`ep_${side}`]));
  s.connectors.synced.write([{ id: `con_${side}`, fields: { name: 'Notes', transport: 'http', url: 'https://notes.invalid/mcp', args: [], off: [], bots: [botId], createdAt: 1, headers: [{ name: 'Authorization', value: `hd-${side}` }], env: [] } }], new Set([`con_${side}`]));
  s.passwordManagers.synced.write([{ id: 'onepassword', fields: { token: `op-${side}`, account: 'sam' } }], new Set(['onepassword']));
  for (const source of [s.providers.syncedKeys, s.endpoints.synced, s.connectors.synced, s.passwordManagers.synced]) source.onWrite?.();
}
/** Labib on the computer quit and started again on the same folder, signed in as it was */
async function restartMac(): Promise<void> {
  type Account = { account: { token: string }; view: object; api: { setToken(t: string): void } };
  const was = two.mac.core;
  const { account, view } = was.services.cloudAccount as unknown as Account;
  await was.stop();
  const core = createCore(was.ctx.deps);
  await core.start();
  Object.assign(core.services.cloudAccount, { account, view });
  (core.services.cloudAccount as unknown as Account).api.setToken(account.token);
  core.services.cloudSync = new CloudSyncLink(core.ctx, core.services.sync!, undefined, async () => {
    if (!two.net.online) throw new Error('offline');
    return { peer: localPeer(two.cloud.core.services.sync!), close: () => undefined };
  });
  two.mac.core = core;
}
const logOf = (dataDir: string) => readFileSync(join(dataDir, 'sync', 'ops.jsonl'), 'utf8');
const read = (c: Core, botId: string, ...path: string[]) => readFileSync(join(c.services.bots.get(botId)!.workspace, ...path), 'utf8');
const digests = () => [digestOf(two.mac.core.services.sync!), digestOf(two.cloud.core.services.sync!)] as const;
/** one round brings them together, the next takes back what that one made */
async function merge(): Promise<void> {
  expect(await round()).not.toBeNull();
  await round();
}
const backups = () => (existsSync(join(two.mac.dataDir, 'backups')) ? readdirSync(join(two.mac.dataDir, 'backups')) : []);

describe('agents on the computer and in the cloud', () => {
  it('all stay, on both, with what was theirs', async () => {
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
    const loose = mac.core.services.files.upload(Buffer.from('a plan'), 'plan.txt', 'text/plain');
    const manager = mac.core.ctx.s.system.info().officeManagerId!;

    // until they are one, each is its own
    await cloud.core.services.runner!.tick();
    await mac.core.services.runner!.tick();
    expect(mac.core.services.runner!.alone).toBe(true);
    expect(syncStatus(mac.core.ctx).labib).toBeUndefined();
    await merge();
    // the phone app shows the two as one by this
    expect(syncStatus(mac.core.ctx).labib).toBe(syncStatus(cloud.core.ctx).labib);
    expect(syncStatus(mac.core.ctx).labib).toBeTruthy();

    // both sets and one manager; the cloud's first agent is no second Labib, the computer's unused starter is gone
    expect(names(mac.core)).toEqual(['Assistant', 'Cloudy', 'Labib', 'Local', 'Second']);
    expect(names(cloud.core)).toEqual(names(mac.core));
    expect(mac.core.ctx.s.system.info().officeManagerId).toBe(manager);
    expect(cloud.core.ctx.s.system.info().officeManagerId).toBe(manager);
    for (const c of [mac.core, cloud.core]) {
      for (const [bot, name] of [[local.bot, 'Local'], [theirs.bot, 'Cloudy']] as const) {
        expect(read(c, bot.id, 'outbox', `${name}.txt`)).toBe(`made by ${name}`);
        expect(read(c, bot.id, 'MEMORY.md')).toContain(`${name} remembers`);
        expect(texts(c, bot.id)).toEqual([`hello ${name}`]);
      }
      expect(c.services.routines.list().filter((r) => r.enabled).map((r) => r.name).sort()).toEqual(['Cloudy brief', 'Local brief']);
      const room = c.services.groups.list()[0]!;
      expect(room).toMatchObject({ name: 'Room', leadId: local.bot.id });
      expect(c.services.groups.history(room.id).messages).toMatchObject([{ text: 'room talk' }]);
      expect(c.services.vault.list().items.map((i) => i.name).sort()).toEqual(['Bank', 'Mail']);
    }
    const bank = cloud.core.services.vault.list().items.find((i) => i.name === 'Bank')!;
    expect(cloud.core.services.vault.reveal(bank.id, 'password')).toEqual({ value: 'mine-only' });
    expect(cloud.core.services.files.getRecord(loose.id)).toBeTruthy();

    // nothing was taken away, so there is no backup
    expect(await mac.core.ctx.s.firstMerge!.status()).toMatchObject({ kept: 'both' });
    expect(mac.core.services.firstMerge!.status()!.backup).toBeUndefined();
    expect(backups()).toEqual([]);

    // two rounds later both hold the same, and one message more on one side shows
    const [a, b] = digests();
    expect(a).toEqual(b);
    expect(a.wanted).toBe(0);
    say(mac.core, local.bot.id, 'one more');
    const [c, d] = digests();
    expect(c.collections.messages!.hash).not.toBe(d.collections.messages!.hash);

    // the lease is shared from now on
    await cloud.core.services.runner!.tick();
    await mac.core.services.runner!.tick();
    expect(mac.core.services.runner!.alone).toBe(false);
  }, 60_000);

  it('are told apart where their names are the same, and a routine that ran on the cloud already runs once', async () => {
    two = await twoCopies(undefined, { met: false });
    const { mac, cloud } = two;
    const local = agent(mac.core, 'Writer');
    const theirs = agent(cloud.core, 'Writer');
    await merge();
    for (const c of [mac.core, cloud.core]) {
      expect(c.services.bots.get(local.bot.id)!.name).toBe('Writer (from your computer)');
      expect(c.services.bots.get(theirs.bot.id)!.name).toBe('Writer');
      expect(c.services.routines.list().map((r) => [r.botId, r.enabled]).sort()).toEqual([[local.bot.id, false], [theirs.bot.id, true]].sort());
    }
    expect(names(cloud.core)).toEqual(['Labib', 'Writer', 'Writer (from your computer)']);
    expect(digests()[0]).toEqual(digests()[1]);
  }, 60_000);

  it('keep one of a chat bot both have connected, and whoever either let write to it still may', async () => {
    two = await twoCopies(() => telegram(), { met: false });
    const { mac, cloud } = two;
    const people = (c: Core, token: string) => c.ctx.store.channels.get().filter((x) => x.token === token).map((x) => [...x.allowedUsers].sort());
    for (const [c, side] of [[mac.core, 'mac'], [cloud.core, 'cloud']] as const) {
      const { bot } = agent(c, side === 'mac' ? 'Local' : 'Cloudy');
      // the first channel has the same id on both, the second one of its own
      for (const token of ['111:aaa', '222:bbb']) {
        connect(c, bot.id, token);
        c.ctx.store.channels.update((l) => l.map((x) => (x.token === token ? { ...x, allowedUsers: ['both', side] } : x)));
      }
    }
    await merge();
    for (const c of [mac.core, cloud.core]) for (const token of ['111:aaa', '222:bbb']) expect(people(c, token)).toEqual([['both', 'cloud', 'mac']]);
  }, 60_000);

  it('are told apart in the language of the interface', async () => {
    two = await twoCopies(undefined, { met: false, mac: { systemLanguage: () => 'ar-SA' } });
    const local = agent(two.mac.core, 'كاتب');
    agent(two.cloud.core, 'كاتب');
    await merge();
    expect(two.cloud.core.services.bots.get(local.bot.id)!.name).toBe('كاتب (من جهازك)');
  }, 60_000);

  it('have one manager: the cloud’s stays, with the computer’s chats, files and memory', async () => {
    two = await twoCopies(undefined, { met: false, mac: office });
    const { mac, cloud } = two;
    const manager = mac.core.ctx.s.system.info().officeManagerId!;
    const boss = managed(cloud.core);
    const local = agent(mac.core, 'Local');
    for (const [c, id, memory, note] of [[mac.core, manager, '- Likes tea\n- Has a cat', 'computer notes'], [cloud.core, boss.id, '- Likes tea\n- Works at night', 'cloud notes']] as const) {
      c.services.bots.setMemory(id, `# Memory\n\n${memory}\n`);
      writeFileSync(join(c.services.bots.get(id)!.workspace, 'notes.txt'), note);
      c.services.sync!.scanAgent(c.services.bots.get(id)!);
    }
    say(mac.core, manager, 'hello from the computer');
    say(cloud.core, boss.id, 'hello from the cloud');
    mac.core.services.routines.create({ botId: manager, name: 'Weekly', prompt: 'Sum up', schedule: '0 0 2 1 *', timeZone: 'Asia/Riyadh', enabled: true, deliverTo: 'thread' });
    const group = mac.core.services.groups.create({ name: 'Room', botIds: [manager, local.bot.id], leadId: manager });
    await merge();

    for (const c of [mac.core, cloud.core]) {
      expect(c.ctx.s.system.info().officeManagerId).toBe(boss.id);
      expect(c.services.bots.get(manager)).toBeFalsy();
      expect(names(c)).toEqual(['Assistant', 'Labib', 'Local']);
      expect(texts(c, boss.id)).toEqual(['hello from the cloud', 'hello from the computer']);
      const memory = read(c, boss.id, 'MEMORY.md');
      expect(memory.startsWith('# Memory\n\n- Likes tea\n- Works at night')).toBe(true);
      expect(memory).toMatch(/## From your computer\n\n[\s\S]*- Has a cat/);
      expect(memory.match(/Likes tea/g)).toHaveLength(1);
      expect(read(c, boss.id, 'notes.txt')).toBe('cloud notes');
      expect(read(c, boss.id, 'notes (from your computer).txt')).toBe('computer notes');
      expect(c.services.routines.list().find((r) => r.name === 'Weekly')).toMatchObject({ botId: boss.id, enabled: true });
      expect(c.services.groups.list().find((g) => g.id === group.id)).toMatchObject({ leadId: boss.id, botIds: [boss.id, local.bot.id] });
    }
    expect(digests()[0]).toEqual(digests()[1]);
  }, 60_000);

  it('each keep a Telegram channel that works, and one bot connected on both is connected once', async () => {
    const chatOn = (c: Core, botId: string, text: string) => {
      const id = say(c, botId, text);
      c.ctx.store.threads.put({ ...c.ctx.store.threads.get(id)!, channel: 'telegram:555' });
      return id;
    };
    for (const same of [false, true]) {
      two = await twoCopies(telegram, { met: false });
      const { mac, cloud } = two;
      const local = agent(mac.core, 'Local');
      const theirs = agent(cloud.core, 'Cloudy');
      connect(mac.core, local.bot.id, '111:aaa');
      connect(cloud.core, theirs.bot.id, same ? '111:bbb' : '222:bbb');
      const thread = chatOn(mac.core, local.bot.id, 'from my phone');
      await merge();
      const own = `telegram-${mac.core.services.sync!.node}`;
      for (const c of [mac.core, cloud.core]) {
        const got = c.ctx.store.channels.get().map((x) => [x.id, x.botId, x.token]).sort();
        expect(got).toEqual(same ? [['telegram', theirs.bot.id, '111:bbb']] : [['telegram', theirs.bot.id, '222:bbb'], [own, local.bot.id, '111:aaa']]);
        // the chat stays with the agent it was with
        expect(c.ctx.store.threads.get(thread)).toMatchObject({ botId: local.bot.id, channel: `${same ? 'telegram' : own}:555` });
      }
      // a token that differs for the same bot is kept too
      expect(cloud.core.services.vault.list().items.map((i) => i.name)).toEqual(same ? ['Telegram token (from your computer)'] : []);
      expect(digests()[0]).toEqual(digests()[1]);
      if (!same) await two.stop();
    }
  }, 90_000);

  it('keep both values where a key or password differs: the computer’s under another name, used by nothing', async () => {
    two = await twoCopies(() => nowhere, { met: false });
    const { mac, cloud } = two;
    const local = agent(mac.core, 'Local');
    const theirs = agent(cloud.core, 'Cloudy');
    secrets(mac.core, 'mac', local.bot.id);
    secrets(cloud.core, 'cloud', theirs.bot.id);
    await merge();

    for (const c of [mac.core, cloud.core]) {
      const items = c.services.vault.list().items;
      const item = (name: string) => items.find((i) => i.name === name)!;
      const value = (name: string, field: 'key' | 'password' = 'key') => c.services.vault.reveal(item(name).id, field).value;
      expect(items.map((i) => i.name).sort()).toEqual([
        '1Password token (from your computer)', 'ANTHROPIC_API_KEY (from your computer)', 'ANTHROPIC_BASE_URL (from your computer)',
        'Mail', 'Mail (from your computer)', 'OpenAI', 'OpenAI (from your computer)', 'Search', 'Server key (from your computer)',
      ]);
      // the cloud computer's stays where it was
      expect([value('OpenAI'), value('Mail', 'password'), value('Search')]).toEqual(['sk-cloud', 'pw-cloud', 'sk-one']);
      expect(item('OpenAI').envName).toBe('OPENAI_API_KEY');
      expect([value('OpenAI (from your computer)'), value('Mail (from your computer)', 'password')]).toEqual(['sk-mac', 'pw-mac']);
      expect(item('OpenAI (from your computer)').envName).toBe('OPENAI_API_KEY_FROM_COMPUTER');
      expect([value('ANTHROPIC_API_KEY (from your computer)'), item('ANTHROPIC_API_KEY (from your computer)').envName]).toEqual(['ak-mac', 'ANTHROPIC_API_KEY_FROM_COMPUTER']);
      expect([value('ANTHROPIC_BASE_URL (from your computer)'), value('Server key (from your computer)'), value('1Password token (from your computer)')]).toEqual(['https://mac.invalid', 'ep-mac', 'op-mac']);
      // a provider's sign-in is the cloud computer's alone, nothing of the computer's mixed into it
      expect(c.services.providers.syncedKeys.read()).toEqual([{ id: 'claude-code', fields: { ANTHROPIC_API_KEY: 'ak-cloud' } }]);
      expect(c.services.endpoints.synced.read().map((r) => r.fields.apiKey)).toEqual(['ep-cloud']);
      expect(c.services.passwordManagers.synced.read().map((r) => r.fields.token)).toEqual(['op-cloud']);
      // a connection has a second place: the computer's is there too, for no agent; its agents use the cloud's
      const connections = Object.fromEntries(c.services.connectors.synced.read().map((r) => [r.fields.name, r.fields]));
      expect(Object.keys(connections).sort()).toEqual(['Notes', 'Notes (from your computer)']);
      expect([...(connections.Notes!.bots as string[])].sort()).toEqual([local.bot.id, theirs.bot.id].sort());
      expect(connections['Notes (from your computer)']).toMatchObject({ bots: [], headers: [{ name: 'Authorization', value: 'hd-mac' }] });
    }

    const changed = mac.core.services.firstMerge!.status()!.changed!;
    expect(changed.keys!.map((k) => k.from).sort()).toEqual(['1Password token', 'ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL', 'Mail', 'Notes', 'OpenAI', 'Server key']);
    expect(changed.keys!.find((k) => k.from === 'OpenAI')).toEqual({ from: 'OpenAI', to: 'OpenAI (from your computer)' });
    // the values are nowhere in the clear: not in the note, nor in either log
    const note = readFileSync(join(mac.dataDir, 'sync', 'merged.json'), 'utf8');
    for (const value of ['sk-mac', 'sk-cloud', 'pw-mac', 'ak-mac', 'ep-mac', 'op-mac', 'hd-mac']) {
      for (const text of [note, logOf(mac.dataDir), logOf(cloud.dataDir)]) expect(text).not.toContain(value);
    }
    expect(digests()[0]).toEqual(digests()[1]);
  }, 60_000);

  it('keep the Library’s folders, everyone’s instructions, and workflows on a Telegram channel that took a new id', async () => {
    two = await twoCopies(telegram, { met: false, mac: office });
    const { mac, cloud } = two;
    const manager = mac.core.ctx.s.system.info().officeManagerId!;
    const boss = managed(cloud.core);
    const local = agent(mac.core, 'Local');
    const theirs = agent(cloud.core, 'Cloudy');
    mac.core.services.bots.update(manager, { instructions: 'Answer in French' });
    mac.core.services.settings.update({ globalInstructions: 'Be brief' });
    cloud.core.services.settings.update({ globalInstructions: 'Be kind' });
    const folder = (id: string, botId: string, name: string) => ({ id, botId, parentId: null, name, createdAt: 1 });
    mac.core.ctx.store.libraryFolders.set({ rev: 1, folders: [folder('fld_mac', manager, 'Trips')], placed: { file_mac: 'fld_mac' } });
    cloud.core.ctx.store.libraryFolders.set({ rev: 3, folders: [folder('fld_cloud', theirs.bot.id, 'Bills')], placed: { file_cloud: 'fld_cloud' } });
    connect(mac.core, local.bot.id, '111:aaa');
    connect(cloud.core, theirs.bot.id, '222:bbb');
    const flow = (c: Core, name: string) => c.services.workflows.create({
      name, enabled: false,
      nodes: [
        { id: 'n0', x: 0, y: 0, kind: 'trigger', trigger: { type: 'telegram', via: 'telegram', conv: '555' } },
        { id: 'n1', x: 0, y: 0, kind: 'output', target: 'telegram', action: 'post', via: 'telegram', conv: '555' },
      ] as never,
      edges: [{ id: 'e0', from: 'n0', to: 'n1' }] as never,
    });
    const mine = flow(mac.core, 'Mine');
    const cloudFlow = flow(cloud.core, 'Theirs');
    await merge();

    const own = `telegram-${mac.core.services.sync!.node}`;
    for (const c of [mac.core, cloud.core]) {
      const folders = c.ctx.store.libraryFolders.get();
      expect(folders.folders.map((f) => [f.id, f.botId, f.name]).sort()).toEqual([['fld_cloud', theirs.bot.id, 'Bills'], ['fld_mac', boss.id, 'Trips']]);
      expect(folders.placed).toEqual({ file_cloud: 'fld_cloud', file_mac: 'fld_mac' });
      expect(read(c, boss.id, 'Instructions (from your computer).md')).toBe('Answer in French');
      expect(c.services.settings.get().globalInstructions).toBe('Be kind\n\n## From your computer\n\nBe brief');
      const via = (id: string) => c.services.workflows.list().find((w) => w.id === id)!.nodes.map((x) => (x.kind === 'trigger' ? (x.trigger as { via?: string }).via : (x as { via?: string }).via));
      expect(via(mine.id)).toEqual([own, own]);
      expect(via(cloudFlow.id)).toEqual(['telegram', 'telegram']);
    }
    expect(digests()[0]).toEqual(digests()[1]);
  }, 60_000);

  it('go on after Labib is quit and started again in the middle', async () => {
    two = await twoCopies(() => nowhere, { met: false, mac: office });
    const { mac, cloud } = two;
    const boss = managed(cloud.core);
    const local = agent(mac.core, 'Writer');
    const theirs = agent(cloud.core, 'Writer');
    // the computer's are the newer: left alone, they would win
    secrets(cloud.core, 'cloud', theirs.bot.id);
    secrets(mac.core, 'mac', local.bot.id);

    // quit as soon as the two are noted as one, before anything came in
    (mac.core.services.sync as unknown as { yieldTo: () => never }).yieldTo = () => { throw new Error('quit'); };
    expect(await round()).toBeNull();
    await restartMac();
    // and again while the cloud computer's comes in
    (mac.core.services.sync as unknown as { materialize: () => never }).materialize = () => { throw new Error('quit'); };
    expect(await round()).toBeNull();
    await restartMac();
    expect(mac.core.services.bots.get(theirs.bot.id)).toBeFalsy();

    // and again half way through what is left to do: the start finishes it, with nobody else there
    const bots = mac.core.services.bots;
    const update = bots.update.bind(bots);
    bots.update = (id, patch) => { if (patch.name?.includes('from your computer')) throw new Error('quit'); return update(id, patch); };
    expect(await round()).toBeNull();
    two.net.online = false;
    await restartMac();
    expect(mac.core.services.bots.get(local.bot.id)!.name).toBe('Writer (from your computer)');
    two.net.online = true;
    await merge();

    for (const c of [mac.core, cloud.core]) {
      expect(names(c)).toEqual(['Assistant', 'Labib', 'Writer', 'Writer (from your computer)']);
      expect(c.ctx.s.system.info().officeManagerId).toBe(boss.id);
      expect(texts(c, local.bot.id)).toEqual(['hello Writer']);
      expect(c.services.routines.list()).toHaveLength(2);
      expect(c.services.vault.list().items).toHaveLength(9);
      expect(c.services.providers.syncedKeys.read()).toEqual([{ id: 'claude-code', fields: { ANTHROPIC_API_KEY: 'ak-cloud' } }]);
      expect(c.services.passwordManagers.synced.read().map((r) => r.fields.token)).toEqual(['op-cloud']);
      expect(c.services.connectors.synced.read()).toHaveLength(2);
    }
    expect(mac.core.services.firstMerge!.status()!.changed).toMatchObject({ agents: [{ from: 'Writer', to: 'Writer (from your computer)' }], routines: ['Writer brief'] });
    expect(digests()[0]).toEqual(digests()[1]);
  }, 60_000);

  it('keep the cloud computer’s keys, also when Labib is quit in the middle for longer than its own wait for the shelf', async () => {
    two = await twoCopies(() => nowhere, { met: false, mac: office });
    const { mac, cloud } = two;
    const local = agent(mac.core, 'Writer');
    const theirs = agent(cloud.core, 'Writer');
    secrets(cloud.core, 'cloud', theirs.bot.id);
    secrets(mac.core, 'mac', local.bot.id); // the newer
    // cut short once the two are noted as one, before this computer's gave way; what waits for the shelf goes there now
    const sync = mac.core.services.sync as unknown as { yieldTo?: () => never };
    sync.yieldTo = () => { throw new Error('cut'); };
    expect(await round()).toBeNull();
    await mac.core.services.shelf!.flush();
    delete sync.yieldTo;
    await restartMac();
    await merge();
    for (const c of [mac.core, cloud.core]) await c.services.shelf!.flush();
    await merge();
    for (const c of [mac.core, cloud.core]) {
      await c.services.shelf!.pull();
      expect(c.services.providers.syncedKeys.read()).toEqual([{ id: 'claude-code', fields: { ANTHROPIC_API_KEY: 'ak-cloud' } }]);
      expect(c.services.passwordManagers.synced.read().map((r) => r.fields.token)).toEqual(['op-cloud']);
    }
    expect(digests()[0]).toEqual(digests()[1]);
  }, 60_000);

  it('wait while an agent works here', async () => {
    two = await twoCopies(undefined, { met: false });
    const { mac, cloud } = two;
    const local = agent(mac.core, 'Local');
    agent(cloud.core, 'Cloudy');
    const thread = mac.core.ctx.store.threads.list().find((t) => t.botId === local.bot.id)!;
    mac.core.ctx.store.threads.put({ ...thread, status: 'running' });
    expect(await round()).toBeNull();
    expect(mac.core.services.cloudSync!.waiting).toBe('busy');
    expect(names(cloud.core)).not.toContain('Local');
    mac.core.ctx.store.threads.put({ ...thread, status: 'idle' });
    await merge();
    expect(names(cloud.core)).toEqual(['Cloudy', 'Labib', 'Local']);
  }, 60_000);

  it('go on where they were cut short: nothing doubled, nothing lost', async () => {
    two = await twoCopies(undefined, { met: false, mac: office });
    const { mac, cloud } = two;
    const manager = mac.core.ctx.s.system.info().officeManagerId!;
    const boss = managed(cloud.core);
    const local = agent(mac.core, 'Writer');
    const theirs = agent(cloud.core, 'Writer');
    say(mac.core, manager, 'hello manager');
    mac.core.services.vault.save({ kind: 'login', name: 'Bank', username: 'sam', secrets: { password: 'mine' } });
    mac.core.services.bots.setMemory(manager, '# Memory\n\n- Has a cat\n');

    // cut while the cloud computer's comes in
    const sync = mac.core.services.sync as unknown as { materialize: (...a: unknown[]) => unknown };
    const materialize = sync.materialize.bind(sync);
    sync.materialize = () => { throw new Error('disk full'); };
    expect(await round()).toBeNull();
    sync.materialize = materialize;

    // and again after it came, half way through what is left to do: as at a start, that needs nobody else
    const bots = mac.core.services.bots;
    const update = bots.update.bind(bots);
    bots.update = (id, patch) => { if (patch.name?.includes('from your computer')) throw new Error('quit'); return update(id, patch); };
    expect(await retry()).toBeNull();
    bots.update = update;
    two.net.online = false;
    mac.core.services.firstMerge!.resume();
    expect(bots.get(local.bot.id)!.name).toBe('Writer (from your computer)');
    two.net.online = true;
    expect(await retry()).not.toBeNull();
    await round();

    for (const c of [mac.core, cloud.core]) {
      expect(names(c)).toEqual(['Assistant', 'Labib', 'Writer', 'Writer (from your computer)']);
      expect(texts(c, local.bot.id)).toEqual(['hello Writer']);
      expect(texts(c, theirs.bot.id)).toEqual(['hello Writer']);
      expect(texts(c, boss.id)).toEqual(['hello manager']);
      expect(c.services.routines.list()).toHaveLength(2);
      expect(c.services.vault.list().items.map((i) => i.name)).toEqual(['Bank']);
      expect(read(c, boss.id, 'MEMORY.md').match(/Has a cat/g)).toHaveLength(1);
      expect(read(c, local.bot.id, 'outbox', 'Writer.txt')).toBe('made by Writer');
    }
    expect(digests()[0]).toEqual(digests()[1]);
  }, 60_000);
});

describe('another account signed in', () => {
  /** this computer was one with another account's cloud computer until now */
  function switched(): void {
    const rec = { ...JSON.parse(readFileSync(join(two.mac.dataDir, 'sync', 'merged.json'), 'utf8')), account: 'acc_other', cloud: 'othernode0' };
    const merge = two.mac.core.services.firstMerge as unknown as { rec: object; done: boolean };
    merge.rec = rec;
    expect(merge.done).toBe(false);
  }

  it('never mixes the two: its Labib comes, and nothing of the first goes there', async () => {
    two = await twoCopies();
    const { mac, cloud } = two;
    agent(mac.core, 'First');
    mac.core.services.vault.save({ kind: 'login', name: 'First bank', username: 'sam', secrets: { password: 'first-secret' } });
    switched();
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

  it('keeps the first one’s agents in a backup they come back from', async () => {
    two = await twoCopies();
    const { mac, cloud } = two;
    const local = agent(mac.core, 'Local');
    const second = mac.core.services.bots.create({ name: 'Second', providerId: 'claude-code' });
    const group = mac.core.services.groups.create({ name: 'Room', botIds: [local.bot.id, second.id], leadId: local.bot.id });
    mac.core.services.groups.restore({ id: group.id, chats: [{ title: '', createdAt: 1, messages: [{ from: { kind: 'user' }, text: 'room talk', mentions: [local.bot.id], hop: 0, createdAt: 2 }] }] });
    agent(cloud.core, 'Cloudy');
    switched();
    const said: string[] = [];
    mac.core.ctx.bus.on((e) => { if (e.event === 'bot.deleted') said.push((e.payload as { id: string }).id); });
    await merge();
    expect(names(mac.core)).toEqual(names(cloud.core));
    expect(names(mac.core)).not.toContain('Local');
    expect(said).toContain(local.bot.id);
    expect(mac.core.services.groups.list()).toEqual([]);
    // nothing of the computer's agents ever went to the cloud, not even that they were deleted
    for (const word of [local.bot.id, second.id, 'hello Local', 'Local remembers', group.id]) {
      expect(logOf(cloud.dataDir)).not.toContain(word);
      expect(logOf(mac.dataDir)).not.toContain(word);
    }
    expect(existsSync(local.bot.workspace)).toBe(false);
    expect(mac.core.services.firstMerge!.status()).toMatchObject({ kept: 'cloud', backup: { agents: 2, groups: 1 } });

    // and the way back: new agents beside the others, on both
    expect(await mac.core.services.firstMerge!.bringBack()).toEqual({ agents: 2, failed: [] });
    await round();
    expect(names(cloud.core)).toEqual(names(mac.core));
    const back = botNamed(cloud.core, 'Local');
    expect(back).toMatchObject({ role: 'Local role', instructions: 'You are Local' });
    expect(texts(cloud.core, back.id)).toEqual(['hello Local']);
    expect(read(cloud.core, back.id, 'outbox', 'Local.txt')).toBe('made by Local');
    expect(read(cloud.core, back.id, 'MEMORY.md')).toContain('Local remembers');
    expect(cloud.core.services.routines.list().find((r) => r.botId === back.id)).toMatchObject({ name: 'Local brief', enabled: true, timeZone: 'Asia/Riyadh' });
    const room = mac.core.services.groups.list()[0]!;
    const macBack = botNamed(mac.core, 'Local');
    expect(room).toMatchObject({ name: 'Room', leadId: macBack.id });
    expect(mac.core.services.groups.history(room.id).messages).toMatchObject([{ text: 'room talk', mentions: [macBack.id] }]);
    // asked twice, nothing comes twice
    expect(await mac.core.services.firstMerge!.bringBack()).toEqual({ agents: 0, failed: [] });
  }, 60_000);

  it('waits while an agent works here, and starts over when something changed during the backup', async () => {
    two = await twoCopies();
    const { mac, cloud } = two;
    const local = agent(mac.core, 'Local');
    agent(cloud.core, 'Cloudy');
    switched();
    const thread = mac.core.ctx.store.threads.list().find((t) => t.botId === local.bot.id)!;
    mac.core.ctx.store.threads.put({ ...thread, status: 'running' });
    expect(await round()).toBeNull();
    expect(mac.core.services.cloudSync!.waiting).toBe('busy');
    expect(names(mac.core)).toContain('Local');
    mac.core.ctx.store.threads.put({ ...thread, status: 'idle' });

    const bundles = mac.core.services.botBundle;
    const pack = bundles.pack.bind(bundles);
    bundles.pack = async (...a) => { const r = await pack(...a); say(mac.core, local.bot.id, 'said during the backup'); return r; };
    expect(await retry()).toBeNull();
    expect(names(mac.core)).toContain('Local');
    expect(backups()).toEqual([]);

    bundles.pack = async () => { throw new Error('disk full'); };
    expect(await retry()).toBeNull();
    expect(names(mac.core)).toContain('Local');
    expect(texts(mac.core, local.bot.id)).toContain('said during the backup');

    bundles.pack = pack;
    expect(await retry()).not.toBeNull();
    expect(names(mac.core)).not.toContain('Local');
  }, 60_000);

  it('leaves an agent’s folder where it is when the backup couldn’t take all of it', async () => {
    two = await twoCopies();
    const { mac, cloud } = two;
    const local = agent(mac.core, 'Local');
    const other = agent(mac.core, 'Other');
    // (a bundle leaves .git out)
    const coder = agent(mac.core, 'Coder');
    mkdirSync(join(coder.bot.workspace, 'site', '.git'), { recursive: true });
    writeFileSync(join(coder.bot.workspace, 'site', '.git', 'HEAD'), 'ref: refs/heads/main');
    agent(cloud.core, 'Cloudy');
    switched();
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
    two = await twoCopies();
    const { mac, cloud } = two;
    const local = agent(mac.core, 'Local');
    agent(cloud.core, 'Cloudy');
    switched();
    const sync = mac.core.services.sync as unknown as { materialize: (...a: unknown[]) => unknown };
    const materialize = sync.materialize.bind(sync);
    sync.materialize = () => { throw new Error('disk full'); };
    expect(await round()).toBeNull();
    // not one Labib yet: nothing is swapped, no lease is taken
    expect(mac.core.services.firstMerge!.done).toBe(false);
    expect(mac.core.services.firstMerge!.status()).toBeUndefined();
    sync.materialize = materialize;
    expect(await retry()).not.toBeNull();
    expect(names(mac.core)).toEqual(names(cloud.core));
    expect(names(cloud.core)).not.toContain('Local');
    expect(existsSync(local.bot.workspace)).toBe(false);
    expect(mac.core.services.firstMerge!.status()).toMatchObject({ kept: 'cloud', backup: { agents: 1 } });
    expect(await mac.core.services.firstMerge!.bringBack()).toMatchObject({ failed: [] });
    expect(texts(mac.core, botNamed(mac.core, 'Local').id)).toEqual(['hello Local']);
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
