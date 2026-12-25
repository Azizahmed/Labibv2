/**
 * Labib's own agent on the phone (the owner, item 49): a screen reader says what the Office manager is in both
 * languages, it is known by the computer's `officeManagerId` (never a name), and it wears a leader's star
 * (leaderStar.test.ts). The phone renames no bot (`bots.update` only
 * changes a bot's level and apps here), so there is no name to lock.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { teamAr, teamEn } from './teamStrings';

const ROOT = join(__dirname, '../..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

describe('Labib’s own agent on the phone', () => {
  test('its words for a screen reader, in English and Arabic', () => {
    expect(teamEn['team.labibAgent']).toBe('Labib’s own agent, the Office manager');
    expect(teamAr['team.labibAgent']).toBe('وكيل لبيب نفسه، مدير المكتب');
  });

  test('it is known by the computer’s officeManagerId, not by a name', () => {
    const face = read('src/ui/BotFace.tsx');
    expect(face).toContain('useApp(shownManager)');
    expect(face).toContain('bot.id === managerId');
    expect(face).not.toMatch(/name ===|'Labib'|'لبيب'/);
  });

  test('the phone sends no new name for a bot', () => {
    for (const f of ['src/platform/team.ts', 'src/platform/app.ts']) expect(read(f), f).not.toMatch(/bots\.update[^\n]*name/);
  });
});
