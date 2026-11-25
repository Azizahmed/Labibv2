/**
 * The built-in bot across runs and languages: made once, the same bot after a restart (even if the person renamed it), named
 * in Arabic for an Arabic system, remade only when it is gone. Which bot it is lives in a file only Labib writes.
 */
import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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

  it('is made again, once, when its bot is gone (the person’s data folder was cleaned)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'labib-office-gone-'));
    try {
      const first = await startOffice({}, { root, keep: true });
      await first.core.services.bots.delete(first.managerId, true);
      writeFileSync(join(root, 'data', MANAGER_FILE), JSON.stringify({ botId: first.managerId }));
      await first.stop();
      const second = await startOffice({}, { root, keep: true });
      expect(second.managerId).not.toBe(first.managerId);
      expect(second.core.services.bots.list().filter((b) => b.id === second.managerId)).toHaveLength(1);
      expect(second.core.services.bots.list().filter((b) => b.name === 'Office manager')).toHaveLength(1);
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

  it('is not made the manager by a bot being called that: the file, not a name, says which bot it is', async () => {
    const o = await startOffice();
    try {
      const imposter = o.core.services.bots.create({ name: 'مدير المكتب', providerId: o.core.services.settings.get().defaultProviderId, computerUse: false });
      expect(o.core.services.office!.isManager(imposter.id)).toBe(false);
      expect(o.core.services.office!.isManager(o.managerId)).toBe(true);
    } finally { await o.stop(); }
  });
});
