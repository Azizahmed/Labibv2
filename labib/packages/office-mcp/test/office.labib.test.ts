/**
 * Item 49 (the owner's choice, option A): the first agent the system makes, the Office manager, is Labib («لبيب»), the
 * system's own agent; the core's first bot, which was Labib too, is the Assistant («المساعد»), so only one is Labib. An
 * install from before: a manager still called by its role becomes Labib, one the person renamed keeps their name; the
 * first bot still called Labib becomes the Assistant, once per workspace. Labib's name is fixed: the core refuses a new
 * one from the window, from an agent and from its own tool. Its authority is its id, never its name. Since 2026-12-14 a
 * new install has Labib alone; the first bot is there on older installs (`olderInstall`).
 */
import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ASSISTANT_JOB_AR, MANAGER_ROLE, NAMES_FILE } from '../src';
import { startOffice } from './harness';

const firstBot = (o: Awaited<ReturnType<typeof startOffice>>) =>
  o.core.services.bots.list().filter((b) => b.id !== o.managerId).sort((a, b) => a.createdAt - b.createdAt)[0]!;

describe('Labib, the system\'s own agent', () => {
  it('a new install: Labib alone, in its own folder', async () => {
    const o = await startOffice();
    try {
      const bots = o.core.services.bots.list();
      expect(bots.map((b) => [b.id, b.name])).toEqual([[o.managerId, 'Labib']]);
      expect(bots[0]!.workspace).toMatch(/office-manager$/);
    } finally { await o.stop(); }
  });

  it('an install with the core\'s first bot: the Office manager is Labib in its own folder, the first bot is the Assistant, and only one is Labib', async () => {
    const o = await startOffice({}, { olderInstall: true });
    try {
      const labib = o.core.services.bots.require(o.managerId);
      expect(labib.name).toBe('Labib');
      expect(labib.workspace).toMatch(/office-manager$/);
      expect(labib.instructions).toContain('You are Labib');
      expect(labib.instructions).toContain('Office manager');
      expect(firstBot(o).name).toBe('Assistant');
      expect(firstBot(o).workspace).toMatch(/labib$/); // its folder stays where the core made it
      expect(o.core.services.bots.list().filter((b) => b.name === 'Labib')).toHaveLength(1);
      expect(existsSync(join(o.root, 'data', NAMES_FILE))).toBe(true);
    } finally { await o.stop(); }
  });

  it('an Arabic system: لبيب and المساعد', async () => {
    const o = await startOffice({}, { olderInstall: true, systemLanguage: 'ar-SA' });
    try {
      expect(o.core.services.bots.require(o.managerId).name).toBe('لبيب');
      expect(firstBot(o).name).toBe('المساعد');
      expect(o.core.services.bots.require(o.managerId).instructions).toContain('أنت لبيب');
      // release check 3a7306c, Found A: its job beside the Arabic name is Arabic too, not the core's English
      expect(firstBot(o).job).toBe(ASSISTANT_JOB_AR);
    } finally { await o.stop(); }
  });

  it('an English system keeps the core\'s English job', async () => {
    const o = await startOffice({}, { olderInstall: true });
    try {
      expect(firstBot(o).job).toMatch(/^General assistant on this (Mac|PC|computer)$/);
    } finally { await o.stop(); }
  });

  it('an install the core already named «المساعد» with its English job says the job in Arabic at the next start; a job the person wrote stays', async () => {
    const root = mkdtempSync(join(tmpdir(), 'labib-office-job-'));
    try {
      const before = await startOffice({}, { root, keep: true, olderInstall: true, systemLanguage: 'ar-SA' });
      // as 2026.1206.1 left it: named «المساعد», the note written, the job still the core's English
      before.core.services.bots.update(firstBot(before).id, { job: 'General assistant on this computer' });
      const other = before.core.services.bots.create({ name: 'المساعد', job: 'يقرأ فواتيري' });
      await before.stop();
      const after = await startOffice({}, { root, keep: true, systemLanguage: 'ar-SA' });
      expect(firstBot(after).name).toBe('المساعد');
      expect(firstBot(after).job).toBe(ASSISTANT_JOB_AR);
      expect(after.core.services.bots.require(other.id).job).toBe('يقرأ فواتيري');
      await after.stop();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('an install from before: the manager still called Office manager or مدير المكتب becomes Labib, and the first bot the Assistant', async () => {
    for (const [role, labib, core, assistant] of [[MANAGER_ROLE.en, 'Labib', 'Labib', 'Assistant'], [MANAGER_ROLE.ar, 'لبيب', 'لبيب', 'المساعد']] as const) {
      const root = mkdtempSync(join(tmpdir(), 'labib-office-upgrade-'));
      try {
        const before = await startOffice({}, { root, keep: true, olderInstall: true });
        // as it was before item 49: the manager by its role, the core's first bot as Labib, no note yet
        before.core.services.bots.update(before.managerId, { name: role });
        before.core.services.bots.update(firstBot(before).id, { name: core });
        rmSync(join(root, 'data', NAMES_FILE));
        await before.stop();
        const after = await startOffice({}, { root, keep: true });
        expect(after.managerId).toBe(before.managerId);
        expect(after.core.services.bots.require(after.managerId).name).toBe(labib);
        expect(firstBot(after).name).toBe(assistant);
        await after.stop();
      } finally { rmSync(root, { recursive: true, force: true }); }
    }
  });

  it('an install from before: a manager and a first bot the person renamed keep their names', async () => {
    const root = mkdtempSync(join(tmpdir(), 'labib-office-renamed-'));
    try {
      const before = await startOffice({}, { root, keep: true, olderInstall: true });
      before.core.services.bots.update(before.managerId, { name: 'Hannah' });
      before.core.services.bots.update(firstBot(before).id, { name: 'Ledger' });
      rmSync(join(root, 'data', NAMES_FILE));
      await before.stop();
      const after = await startOffice({}, { root, keep: true });
      expect(after.core.services.bots.require(after.managerId).name).toBe('Hannah');
      expect(firstBot(after).name).toBe('Ledger');
      await after.stop();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('once a workspace\'s first bot was looked at, a bot the person names Labib stays Labib', async () => {
    const root = mkdtempSync(join(tmpdir(), 'labib-office-once-'));
    try {
      const first = await startOffice({}, { root, keep: true, olderInstall: true });
      first.core.services.bots.update(firstBot(first).id, { name: 'Labib' });
      await first.stop();
      const second = await startOffice({}, { root, keep: true });
      expect(firstBot(second).name).toBe('Labib');
      await second.stop();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});

describe('Labib\'s name is fixed', () => {
  it('the window (and the phone, the same method) can\'t rename it; its other fields, and other bots\' names, still change', async () => {
    const o = await startOffice({}, { olderInstall: true });
    try {
      const owner = await o.asOwner();
      await expect(owner.call('bots.update', { id: o.managerId, patch: { name: 'Hannah' } }))
        .rejects.toMatchObject({ code: 'forbidden', message: 'This is Labib’s own agent: its name can’t be changed.' });
      expect(o.core.services.bots.require(o.managerId).name).toBe('Labib');
      // the same name (a form that sends every field) and other fields pass
      const kept = await owner.call('bots.update', { id: o.managerId, patch: { name: 'Labib', job: 'Runs the office' } });
      expect(kept).toMatchObject({ name: 'Labib', job: 'Runs the office' });
      const other = await owner.call('bots.update', { id: firstBot(o).id, patch: { name: 'Ledger' } });
      expect(other.name).toBe('Ledger');
    } finally { await o.stop(); }
  });

  it('a manager the person renamed before keeps that name fixed too: it is known by its id', async () => {
    const o = await startOffice({}, { olderInstall: true });
    try {
      o.core.services.bots.update(o.managerId, { name: 'Hannah' }); // as an install from before item 49 left it
      const owner = await o.asOwner();
      await expect(owner.call('bots.update', { id: o.managerId, patch: { name: 'Sara' } })).rejects.toMatchObject({ code: 'forbidden', message: expect.stringContaining('Labib’s own agent') });
      // and a bot named Labib is not the manager: it may be renamed, and gets no office tools
      const other = await owner.call('bots.update', { id: firstBot(o).id, patch: { name: 'Labib' } });
      expect(other.name).toBe('Labib');
      const c = await o.asAgent(o.ctxOf(other));
      await expect(c.call('agent.office', { tool: 'office_overview', args: {} })).rejects.toMatchObject({ code: 'forbidden' });
    } finally { await o.stop(); }
  });

  it('an agent can\'t rename it, itself included, and its own office tool refuses too', async () => {
    const o = await startOffice({}, { olderInstall: true });
    try {
      const mgr = await o.asAgent(o.manager);
      const locked = { code: 'forbidden', message: 'This is Labib’s own agent: its name can’t be changed.' };
      await expect(mgr.call('agent.bots.update', { patch: { name: 'Boss' } })).rejects.toMatchObject(locked);
      const other = await o.asAgent(o.ctxOf(firstBot(o)));
      await expect(other.call('agent.bots.update', { id: o.managerId, patch: { name: 'Boss' } })).rejects.toMatchObject(locked);
      // its job still changes from an agent (only the name is fixed)
      await expect(mgr.call('agent.bots.update', { patch: { job: 'Runs the office' } })).resolves.toBeTruthy();
      const r = await mgr.call('agent.office', { tool: 'office_update_bot', args: { bot: 'Labib', name: 'Boss' } });
      expect(r.isError).toBe(true);
      expect(r.text).toContain('nothing was changed');
      expect(o.core.services.bots.require(o.managerId).name).toBe('Labib');
    } finally { await o.stop(); }
  });
});
