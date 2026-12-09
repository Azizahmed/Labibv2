/**
 * After the launch gift's removal (`services/giftLeftovers.ts`): a person's own computer that still has bots, a group,
 * threads or the agent for new bots on the gift's agent gets them back at start, from promo.json's restore record
 * when there is one and otherwise on the agent for new bots, once, with the person's files left where they are; a
 * cloud computer keeps the same id (there it is the plan's Labib AI). And a turn on an engine that is gone says so in
 * words a person can act on, never the engine's raw id.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { APPUBOT_AI_PROVIDER_ID, type Bot } from '@appubot/protocol';
import { refusalWords } from '@labib/outward';
import { createCore, type Core } from '../app';
import type { CoreDeps } from '../context';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';
import { ENGINE_GONE } from './chat';
import { moveOffRemovedGift } from './giftLeftovers';

const GIFT = APPUBOT_AI_PROVIDER_ID;
const roots: string[] = [];
const cores: Core[] = [];

function newRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'labib-gift-leftovers-'));
  mkdirSync(join(root, 'data'), { recursive: true });
  roots.push(root);
  return root;
}

function makeCore(root: string, extra: Partial<CoreDeps> = {}): { core: Core; logs: string[]; runtime: () => FakeRuntime } {
  const logs: string[] = [];
  let rt!: FakeRuntime;
  const log = { ...silentLogger, info: (...a: unknown[]) => { logs.push(a.map(String).join(' ')); }, warn: (...a: unknown[]) => { logs.push(a.map(String).join(' ')); } };
  const core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (rt = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-mac', log: log as typeof silentLogger, validate: true, port: 0, host: '127.0.0.1', quiet: true,
    ...extra,
  });
  cores.push(core);
  return { core, logs, runtime: () => rt };
}

/** a computer that took the gift: `bots` made, then left on its agent (with one thread each), as the removed service left them */
async function tookTheGift(root: string, o: { defaultOnGift?: boolean; groupOnGift?: boolean } = {}): Promise<Bot[]> {
  const { core } = makeCore(root);
  await core.start();
  const s = core.services;
  const made = [
    s.bots.create({ name: 'Writer', providerId: 'claude-code' } as Parameters<typeof s.bots.create>[0]),
    s.bots.create({ name: 'Coder', providerId: 'codex' } as Parameters<typeof s.bots.create>[0]),
  ];
  for (const b of made) s.threads.chatFor(b.id);
  if (o.groupOnGift) s.groups.create({ name: 'Room', botIds: made.map((b) => b.id) } as Parameters<typeof s.groups.create>[0]);
  const store = core.ctx.store;
  store.bots.update((l) => l.map((b) => ({ ...b, providerId: GIFT, modelId: 'claude-haiku-5-5' })));
  for (const t of store.threads.list()) store.threads.put({ ...t, providerId: GIFT });
  if (o.groupOnGift) store.groups.update((l) => l.map((g) => ({ ...g, providerId: GIFT })));
  if (o.defaultOnGift) store.settings.update((v) => ({ ...v, defaultProviderId: GIFT }));
  await core.stop();
  return made;
}

afterEach(async () => {
  for (const c of cores.splice(0)) await c.stop().catch(() => undefined);
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

describe('bots left on the removed gift', () => {
  it('go back to what they used, from promo.json’s restore record, at start and once', async () => {
    const root = newRoot();
    const [writer, coder] = await tookTheGift(root, { defaultOnGift: true, groupOnGift: true });
    const promo = join(root, 'data', 'promo.json');
    const credit = join(root, 'data', 'cloud-credit.json');
    const promoText = JSON.stringify({ id: 'free-claude-day', restore: { defaultProviderId: 'codex', defaultModelId: 'm1', bots: { [writer!.id]: { providerId: 'claude-code', modelId: 'm1', fast: true }, [coder!.id]: { providerId: 'codex' } } } });
    writeFileSync(promo, promoText);
    writeFileSync(credit, JSON.stringify({ token: 'cp_test_0000' }));

    const { core, logs } = makeCore(root);
    await core.start();
    const s = core.services;
    expect(s.bots.get(writer!.id)).toMatchObject({ providerId: 'claude-code', modelId: 'm1', fast: true });
    expect(s.bots.get(coder!.id)).toMatchObject({ providerId: 'codex' });
    expect(s.settings.get()).toMatchObject({ defaultProviderId: 'codex', defaultModelId: 'm1' });
    expect(s.groups.list().every((g) => g.providerId !== GIFT)).toBe(true);
    await vi.waitFor(() => expect(s.threads.list().filter((t) => t.providerId === GIFT)).toEqual([]));
    // the person's files stay, untouched
    expect(readFileSync(promo, 'utf8')).toBe(promoText);
    expect(existsSync(credit)).toBe(true);
    // the log counts and names agents only: no bot names, no tokens
    const line = logs.find((l) => l.includes('bots moved off'))!;
    // the two with a record, and the bot a first start makes (no record) on the record's agent for new bots
    expect(line).toContain('3 bots moved off');
    expect(line).toContain('2 back on what they used, 1 on codex');
    expect(logs.join('\n')).not.toMatch(/Writer|Coder|cp_test/);
    // once: nothing is left on it, so a second pass moves nothing
    expect(moveOffRemovedGift(core.ctx)).toBe(0);
  });

  it('go to the agent for new bots when there is no restore record', async () => {
    const root = newRoot();
    const [writer, coder] = await tookTheGift(root);
    const { core } = makeCore(root);
    core.ctx.store.settings.update((v) => ({ ...v, defaultProviderId: 'codex' }));
    await core.start();
    expect(core.services.bots.get(writer!.id)?.providerId).toBe('codex');
    expect(core.services.bots.get(coder!.id)?.providerId).toBe('codex');
    expect(core.services.bots.get(writer!.id)?.modelId).toBeUndefined();
  });

  it('go to Claude Code when the agent for new bots was the gift too, and a record’s agent that is gone is passed over', async () => {
    const root = newRoot();
    const [writer] = await tookTheGift(root, { defaultOnGift: true });
    writeFileSync(join(root, 'data', 'promo.json'), JSON.stringify({ restore: { defaultProviderId: 'retired-agent', bots: { [writer!.id]: { providerId: 'retired-agent' } } } }));
    const { core } = makeCore(root);
    await core.start();
    expect(core.services.bots.get(writer!.id)?.providerId).toBe('claude-code');
    expect(core.services.settings.get().defaultProviderId).toBe('claude-code');
  });

  it('stay on it on a cloud computer, where it is the plan’s Labib AI', async () => {
    const root = newRoot();
    const { core } = makeCore(root);
    await core.start();
    core.ctx.store.bots.update((l) => [...l.map((b) => ({ ...b, providerId: GIFT }))]);
    (core.ctx.deps as { cloud?: unknown }).cloud = {};
    expect(moveOffRemovedGift(core.ctx)).toBe(0);
    expect(core.services.bots.list().every((b) => b.providerId === GIFT)).toBe(true);
  });
});

describe('a turn on an engine no longer on the computer', () => {
  it('says so in words a person can act on, in English and Arabic, never the raw id', async () => {
    const root = newRoot();
    const { core, runtime } = makeCore(root);
    await core.start();
    // the engine refuses the way the agent runtime did before it had words of its own
    const real = runtime().createSession.bind(runtime());
    vi.spyOn(runtime(), 'createSession').mockImplementation(async (o) => {
      if (o.providerId === 'retired-agent@nowhere') throw new Error('Unknown provider: retired-agent@nowhere');
      return real(o);
    });
    const s = core.services;
    const bot = s.bots.create({ name: 'Left behind', providerId: 'claude-code' } as Parameters<typeof s.bots.create>[0]);
    const thread = s.threads.chatFor(bot.id);
    core.ctx.store.bots.update((l) => l.map((b) => (b.id === bot.id ? { ...b, providerId: 'retired-agent@nowhere' } : b)));
    core.ctx.store.threads.put({ ...s.threads.require(thread.id), providerId: 'retired-agent@nowhere' });
    s.chat.send({ botId: bot.id, text: 'hello', attachments: [], images: [] });
    await vi.waitFor(() => expect(s.threads.require(thread.id).status).toBe('error'));
    const msg = s.threads.messages(thread.id, { limit: 50 }).filter((m) => m.role === 'agent').at(-1)!;
    expect(msg.error).toBe(ENGINE_GONE);
    expect(msg.error).not.toMatch(/retired-agent|nowhere|unknown provider|appubot/i);
    expect(refusalWords(ENGINE_GONE, 'ar')).toBe('لم يعد محرّك هذا الوكيل متاحًا. اختر محرّكًا آخر من إعداداته.');
  });
});
