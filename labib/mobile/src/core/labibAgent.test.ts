/**
 * Labib's own agent on the phone (the owner, item 49): the badge beside the Office manager's name says what it is in
 * both languages, it is known by the computer's `officeManagerId` (never a name), and every screen that names a bot in
 * the team, the chats list, the chat's header and its settings draws it. The phone renames no bot (`bots.update` only
 * changes a bot's level and apps here), so there is no name to lock.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { teamAr, teamEn } from './teamStrings';

const ROOT = join(__dirname, '../..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

describe('Labib’s own agent on the phone', () => {
  test('the badge’s words, in English and Arabic', () => {
    expect(teamEn['team.labibAgent']).toBe('Labib’s own agent, the Office manager');
    expect(teamAr['team.labibAgent']).toBe('وكيل لبيب نفسه، مدير المكتب');
  });

  test('it is known by the computer’s officeManagerId, not by a name', () => {
    const badge = read('src/ui/LabibAgentBadge.tsx');
    expect(badge).toContain('m.data.system?.officeManagerId');
    expect(badge).toContain('botId === managerId');
    expect(badge).not.toMatch(/name ===|'Labib'|'لبيب'/);
  });

  test('the team, the chats list, the chat’s header and its settings draw it beside the name', () => {
    for (const screen of ['app/(tabs)/team.tsx', 'app/(tabs)/index.tsx', 'app/bot/[id].tsx', 'app/bot-settings/[id].tsx']) {
      expect(read(screen), screen).toMatch(/<LabibAgentBadge botId=\{(bot|item\.bot|r\.bot|bot\?)\??\.id\}/);
    }
  });

  test('the phone sends no new name for a bot', () => {
    for (const f of ['src/platform/team.ts', 'src/platform/app.ts']) expect(read(f), f).not.toMatch(/bots\.update[^\n]*name/);
  });
});
