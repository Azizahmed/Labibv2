/**
 * LABIB: a new team's members are filed under a sidebar section of the team's name (`Settings.rosterFolders`,
 * `Bot.rosterFolder`); the team's own room stays out of it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Bot } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import { bringBack, writeMergeBackup } from '../sync/mergeBackup';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';

let core: Core;
let root: string;
let ada: Bot, bo: Bot, cy: Bot;
const warnings: string[] = [];

const sections = () => core.services.settings.get().rosterFolders ?? [];
const sectionOf = (b: Bot) => core.services.bots.require(b.id).rosterFolder;
const team = (name: string, members: Bot[]) => core.services.groups.create({ name, botIds: members.map((b) => b.id) });

beforeEach(async () => {
  warnings.length = 0;
  root = mkdtempSync(join(tmpdir(), 'appubot-sections-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-mac', log: { ...silentLogger, warn: (...a: unknown[]) => { warnings.push(a.join(' ')); } }, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
  });
  await core.start();
  await core.services.providers.refresh();
  ada = core.services.bots.update(core.services.bots.list()[0]!.id, { name: 'Ada' });
  bo = core.services.bots.create({ name: 'Bo', providerId: ada.providerId, computerUse: false });
  cy = core.services.bots.create({ name: 'Cy', providerId: ada.providerId, computerUse: false });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await core.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('a new team’s section', () => {
  it('is made at the end, holds every member, and not the team’s room', () => {
    core.services.settings.update({ rosterFolders: ['Home'] });
    const told: string[] = [];
    const off = core.ctx.bus.on((e) => { if (e.event === 'bot.updated' || e.event === 'settings.updated') told.push(e.event); });
    const g = team('  Results   team ', [ada, bo, cy]);
    off();
    expect(sections()).toEqual(['Home', 'Results team']);
    expect([ada, bo, cy].map(sectionOf)).toEqual(['Results team', 'Results team', 'Results team']);
    expect(g.rosterFolder).toBeUndefined();
    expect(core.services.groups.require(g.id).rosterFolder).toBeUndefined();
    // every open screen is told
    expect(told).toEqual(['settings.updated', 'bot.updated', 'bot.updated', 'bot.updated']);
  });

  it('reuses a section of the same name in another letter case, and takes a member out of the section it was in', () => {
    core.services.settings.update({ rosterFolders: ['SALES', 'Home'] });
    core.services.bots.update(bo.id, { rosterFolder: 'Home' });
    team('Sales', [ada, bo]);
    expect(sections()).toEqual(['SALES', 'Home']);
    expect([ada, bo].map(sectionOf)).toEqual(['SALES', 'SALES']);
    expect(sectionOf(cy)).toBeUndefined();
  });

  it('cuts a long team name to what a section’s name holds', () => {
    const g = team('A team whose name is much longer than forty letters', [ada]);
    expect(g.name).toBe('A team whose name is much longer than forty letters');
    expect(sections()).toEqual(['A team whose name is much longer than fo']);
    expect(sectionOf(ada)).toBe('A team whose name is much longer than fo');
  });

  it('only files: a member’s instructions, agent and chats are left alone', () => {
    const scaffold = vi.spyOn(core.services.bots, 'scaffold');
    const update = vi.spyOn(core.services.bots, 'update');
    team('Sales', [ada, bo]);
    expect(scaffold).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('is made when an agent makes the team', async () => {
    // the person says yes to the agent's question
    vi.spyOn(core.services.agentBridge as unknown as { ask(): Promise<{ answer: string }> }, 'ask').mockResolvedValue({ answer: 'Allow' });
    await core.services.agentBridge.createGroup({ botId: ada.id, threadId: core.services.threads.chatFor(ada.id).id }, { name: 'Made by Ada', botIds: [ada.id, bo.id] });
    expect([ada, bo].map(sectionOf)).toEqual(['Made by Ada', 'Made by Ada']);
  });

  it('is left alone when asked not to file (a restore or a transfer)', () => {
    core.services.settings.update({ rosterFolders: ['Home'] });
    core.services.bots.update(bo.id, { rosterFolder: 'Home' });
    core.services.groups.create({ name: 'Sales', botIds: [ada.id, bo.id], noSection: true });
    expect(sections()).toEqual(['Home']);
    expect([ada, bo].map(sectionOf)).toEqual([undefined, 'Home']);
  });

  it('is not made again when a team comes back from a backup: members keep the sections they had', async () => {
    const g = team('Sales', [bo, cy]);
    core.services.settings.update({ rosterFolders: ['Home'] });
    core.services.bots.update(bo.id, { rosterFolder: 'Home' });
    core.services.bots.update(cy.id, { rosterFolder: '' });
    const backup = await writeMergeBackup(core.ctx, [core.services.bots.require(bo.id), core.services.bots.require(cy.id)], [core.services.groups.require(g.id)]);
    await core.services.groups.delete(g.id);
    await core.services.bots.delete(bo.id, true);
    await core.services.bots.delete(cy.id, true);
    expect((await bringBack(core.ctx, backup.path)).failed).toEqual([]);
    expect(sections()).toEqual(['Home']);
    expect(core.services.bots.list().filter((b) => b.id !== ada.id).map((b) => b.rosterFolder).sort()).toEqual(['Home', undefined]);
  });

  it('that can’t be kept does not fail the team: a warning says so', () => {
    vi.spyOn(core.services.bots, 'fileUnder').mockImplementation(() => { throw new Error('disk full'); });
    const g = team('Sales', [ada, bo]);
    expect(core.services.groups.require(g.id).name).toBe('Sales');
    expect(warnings.join('\n')).toContain('disk full');
  });

  it('is not added to a full list, which would lose every name in it', () => {
    const full = Array.from({ length: 200 }, (_, i) => `S${i}`);
    core.services.settings.update({ rosterFolders: full });
    team('Sales', [ada]);
    expect(sections()).toEqual(full);
    expect(sectionOf(ada)).toBeUndefined();
  });
});

describe('later changes to a team', () => {
  it('files a member added later, and moves nobody when one is removed or the team is deleted', async () => {
    const g = team('Sales', [ada, bo]);
    core.services.groups.update(g.id, { botIds: [ada.id, cy.id] });
    expect([ada, bo, cy].map(sectionOf)).toEqual(['Sales', 'Sales', 'Sales']);
    await core.services.groups.delete(g.id);
    expect([ada, bo, cy].map(sectionOf)).toEqual(['Sales', 'Sales', 'Sales']);
    expect(sections()).toEqual(['Sales']);
  });

  it('leaves a member the person moved elsewhere where it is', () => {
    const g = team('Sales', [ada, bo]);
    core.services.bots.update(bo.id, { rosterFolder: 'Home' });
    core.services.groups.update(g.id, { botIds: [ada.id, bo.id, cy.id], pinned: true });
    expect([ada, bo, cy].map(sectionOf)).toEqual(['Sales', 'Home', 'Sales']);
  });

  it('does nothing once the section is gone, or for a team that never had one', () => {
    const g = team('Sales', [ada]);
    const old = core.services.groups.create({ name: 'Old', botIds: [bo.id], noSection: true });
    core.services.settings.update({ rosterFolders: [] });
    core.services.groups.update(g.id, { botIds: [ada.id, cy.id] });
    core.services.groups.update(g.id, { name: 'Marketing' });
    core.services.groups.update(old.id, { name: 'Older', botIds: [bo.id, cy.id] });
    expect(sections()).toEqual([]);
    expect(sectionOf(cy)).toBeUndefined();
    expect(sectionOf(bo)).toBeUndefined();
  });

  it('renames the section with the team, in its place, with everyone in it', () => {
    core.services.settings.update({ rosterFolders: ['Home'] });
    const g = team('Sales', [ada, bo]);
    core.services.settings.update({ rosterFolders: ['Home', 'Sales', 'Last'] });
    core.services.bots.update(cy.id, { rosterFolder: 'Sales' });
    core.services.groups.update(g.id, { rosterFolder: 'Sales' });
    core.services.groups.update(g.id, { name: 'Marketing' });
    expect(sections()).toEqual(['Home', 'Marketing', 'Last']);
    expect([ada, bo, cy].map(sectionOf)).toEqual(['Marketing', 'Marketing', 'Marketing']);
    expect(core.services.groups.require(g.id).rosterFolder).toBe('Marketing');
  });

  it('takes a new spelling of the same name', () => {
    const g = team('sales', [ada]);
    core.services.groups.update(g.id, { name: 'Sales' });
    expect(sections()).toEqual(['Sales']);
    expect(sectionOf(ada)).toBe('Sales');
  });

  it('files the members in a section that already has the new name, and drops the old one once empty', () => {
    core.services.settings.update({ rosterFolders: ['MARKETING'] });
    const g = team('Sales', [ada, bo]);
    core.services.groups.update(g.id, { name: 'Marketing', botIds: [ada.id, bo.id, cy.id] });
    expect(sections()).toEqual(['MARKETING']);
    expect([ada, bo, cy].map(sectionOf)).toEqual(['MARKETING', 'MARKETING', 'MARKETING']);
  });

  it('keeps the old section when something else is still in it', () => {
    core.services.settings.update({ rosterFolders: ['Marketing'] });
    const g = team('Sales', [ada]);
    core.services.bots.update(cy.id, { rosterFolder: 'Sales' });
    core.services.groups.update(g.id, { name: 'Marketing' });
    expect(sections()).toEqual(['Marketing', 'Sales']);
    expect([ada, cy].map(sectionOf)).toEqual(['Marketing', 'Sales']);
    expect(sectionOf(bo)).toBeUndefined();
  });
});
