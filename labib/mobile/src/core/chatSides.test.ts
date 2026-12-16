import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chatSides } from './chatSides';

describe("the chat's sides (owner, wave 2 #2)", () => {
  it('keeps English as it was: yours at the end, the agent\'s at the start', () => {
    expect(chatSides(false)).toEqual({ mine: 'flex-end', agent: 'flex-start', row: 'row', corner: 'start' });
  });

  it('puts yours on the right and the agent\'s on the left in Arabic too, where start is the right', () => {
    expect(chatSides(true)).toEqual({ mine: 'flex-start', agent: 'flex-end', row: 'row-reverse', corner: 'end' });
  });

  it('is what a chat and a room draw with: your column, the agent\'s column and its face (no bubble corners since wave 3)', () => {
    const src = readFileSync(join(__dirname, '../ui/Bubbles.tsx'), 'utf8');
    expect(src).toContain('chatSides(rtl)');
    expect(src).toMatch(/\[s\.mineWrap, \{ alignItems: side\.mine \}\]/);
    expect(src).toMatch(/\[s\.bot, \{ alignItems: side\.agent \}/);
    // wave 3 #1: the agent's words are plain text, so no joined corners are left to keep on its side
    expect(src).not.toContain('corners(spot');
    expect(src).toContain("flexDirection: side.row");
    // no fixed side left in the styles for either column
    expect(src).not.toMatch(/mineWrap: \{[^}]*alignItems/);
    expect(src).not.toMatch(/bot: \{[^}]*alignItems/);
  });
});

describe("the chat header (AppuBot pill + team role line)", () => {
  it("shows a compact agent pill on bot chat and the team's short description on group chat", () => {
    const botSrc = readFileSync(join(__dirname, '../../app/bot/[id].tsx'), 'utf8');
    expect(botSrc).toContain('<BotFace');
    expect(botSrc).toContain('numberOfLines={1}');
    const groupSrc = readFileSync(join(__dirname, '../../app/group/[id].tsx'), 'utf8');
    expect(groupSrc).toContain("import { roleLine } from '../../src/core/team'");
    expect(groupSrc).toMatch(/<AppText size="note" tone="muted" numberOfLines=\{1\} auto style=\{\{ flexShrink: 1 \}\}>\{roleLine\(group\)\}<\/AppText>/);
  });
});
