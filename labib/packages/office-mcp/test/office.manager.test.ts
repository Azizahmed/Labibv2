/**
 * The built-in bot across runs and languages: made once, the same bot after a restart (even if the person renamed it), named
 * in Arabic for an Arabic system, remade only when it is gone. Which bot it is lives in a file only Labib writes.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MANAGER_FILE } from '../src';
import { startOffice } from './harness';

describe('the Office manager across runs', () => {
  it('is the same bot after a restart, and keeps the name the person gave it', async () => {
    const root = mkdtempSync(join(tmpdir(), 'labib-office-restart-'));
    try {
      const first = await startOffice({}, { root, keep: true });
      first.core.services.bots.update(first.managerId, { name: 'Hannah' });
      const botsBefore = first.core.services.bots.list().length;
      await first.stop();
      const second = await startOffice({}, { root, keep: true });
      expect(second.managerId).toBe(first.managerId);
      expect(second.core.services.bots.require(second.managerId).name).toBe('Hannah');
      expect(second.core.services.bots.list()).toHaveLength(botsBefore);
      await second.stop();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('comes back, once, as the same manager when its bot is gone from the list (the person’s data folder was cleaned)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'labib-office-gone-'));
    try {
      const first = await startOffice({}, { root, keep: true });
      const folder = first.core.services.bots.require(first.managerId).workspace;
      await first.core.services.bots.delete(first.managerId, true);
      writeFileSync(join(root, 'data', MANAGER_FILE), JSON.stringify({ botId: first.managerId }));
      await first.stop();
      const second = await startOffice({}, { root, keep: true });
      // the person has one manager: the same id and folder, never a second identity
      expect(second.managerId).toBe(first.managerId);
      expect(second.core.services.bots.require(second.managerId).workspace).toBe(folder);
      expect(second.core.services.bots.list().filter((b) => b.id === second.managerId)).toHaveLength(1);
      expect(second.core.services.bots.list().filter((b) => b.name === 'Office manager')).toHaveLength(1);
      expect(second.core.services.bots.require(second.managerId)).toMatchObject({ computerUse: false, pinned: true, shape: 'hex' });
      expect(existsSync(join(folder, 'MEMORY.md'))).toBe(true);
      await second.stop();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('is named مدير المكتب, with Arabic instructions, on an Arabic system, and its folder name stays Latin', async () => {
    const o = await startOffice({}, { systemLanguage: 'ar-SA' });
    try {
      const bot = o.core.services.bots.require(o.managerId);
      expect(bot.name).toBe('مدير المكتب');
      expect(bot.instructions).toContain('مدير المكتب');
      expect(bot.instructions).toContain('لا توافق على طلب');
      expect(bot.workspace).toMatch(/office-manager$/);
      expect(bot.job).toContain('يرى كل المحادثات');
    } finally { await o.stop(); }
  });

  it('is pinned on a new install, and the file says it was pinned once', async () => {
    const o = await startOffice();
    try {
      expect(o.core.services.bots.require(o.managerId).pinned).toBe(true);
      expect(JSON.parse(readFileSync(join(o.root, 'data', MANAGER_FILE), 'utf8'))).toEqual({ botId: o.managerId, pinnedOnce: true, folder: join(o.root, 'bots', 'office-manager') });
      // the window and the phone learn which bot it is from the computer's system info, to put its tile first
      expect(o.core.services.system.info().officeManagerId).toBe(o.managerId);
    } finally { await o.stop(); }
  });

  it('is pinned once on an install from before the pin (a file with its id only), and only once', async () => {
    const root = mkdtempSync(join(tmpdir(), 'labib-office-pin-once-'));
    try {
      const first = await startOffice({}, { root, keep: true });
      // what an older Labib left: the manager unpinned, and a file without the flag
      first.core.services.bots.update(first.managerId, { pinned: false });
      writeFileSync(join(root, 'data', MANAGER_FILE), JSON.stringify({ botId: first.managerId }));
      await first.stop();
      const second = await startOffice({}, { root, keep: true });
      expect(second.managerId).toBe(first.managerId);
      expect(second.core.services.bots.require(second.managerId).pinned).toBe(true);
      // the file now also records its one folder, as the bot's record has it
      expect(JSON.parse(readFileSync(join(root, 'data', MANAGER_FILE), 'utf8'))).toEqual({ botId: first.managerId, pinnedOnce: true, folder: join(root, 'bots', 'office-manager') });
      await second.stop();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('stays unpinned across restarts once the person unpins it', async () => {
    const root = mkdtempSync(join(tmpdir(), 'labib-office-unpin-'));
    try {
      const first = await startOffice({}, { root, keep: true });
      expect(first.core.services.bots.require(first.managerId).pinned).toBe(true);
      first.core.services.bots.update(first.managerId, { pinned: false });
      await first.stop();
      for (let i = 0; i < 2; i++) {
        const next = await startOffice({}, { root, keep: true });
        expect(next.managerId).toBe(first.managerId);
        expect(next.core.services.bots.require(next.managerId).pinned).toBe(false);
        await next.stop();
      }
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('is not made the manager by a bot being called that: the file, not a name, says which bot it is', async () => {
    const o = await startOffice();
    try {
      const imposter = o.core.services.bots.create({ name: 'مدير المكتب', providerId: o.core.services.settings.get().defaultProviderId, computerUse: false });
      expect(o.core.services.office!.isManager(imposter.id)).toBe(false);
      expect(o.core.services.office!.isManager(o.managerId)).toBe(true);
    } finally { await o.stop(); }
  });
});
