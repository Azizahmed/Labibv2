// LABIB: the chat's header of wave 3 #2 (owner's reference wave3-02): the agent's (or team's) picture, name and role
// line on one line, a row of icon buttons at its end mapped to what Labib already does, and a panel that opens with a
// small title and a close button. Logical classes only, so Arabic mirrors it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HEAD_BUTTON, HEAD_ID, HEAD_NAME, HEAD_ROLE, HEAD_TOOLS } from './HeaderTools';
import { HEADER_STRIP } from './ChatHeader';

const SRC = join(__dirname, '../..');
const read = (f: string) => readFileSync(join(SRC, f), 'utf8');

describe("the chat's header (wave 3 #2)", () => {
  it('puts the picture, the name and the role line on one line, the role line giving way first', () => {
    expect(HEAD_ID).toMatch(/\bflex\b/);
    expect(HEAD_ID).not.toMatch(/flex-col|flex-wrap/);
    expect(HEAD_NAME).toContain('shrink-0');
    expect(HEAD_ROLE).toEqual(expect.stringContaining('truncate'));
    expect(HEAD_ROLE).toContain('text-muted');
    const header = read('features/chat/ChatHeader.tsx');
    expect(header).toContain('role={roleLine(bot)}');
  });

  it('maps each button to what Labib has: the call, the Computer tab on a cloud computer, the Browser tab on this one, the panel', () => {
    const tools = read('features/chat/HeaderTools.tsx');
    expect(tools).toContain("{voice ? <HeadButton icon={VoiceWave}");
    expect(tools).toContain("onClick={() => toggleTab('computer')}");
    expect(tools).toContain("onClick={() => toggleTab('browser')}");
    expect(tools).toMatch(/<HeadButton icon=\{PanelSide\} mirror label=\{panel\} pressed=\{open\}/);
    const header = read('features/chat/ChatHeader.tsx');
    expect(header).toContain('<HeaderButtons voice={hears ? () => startVoice(bot.id, thread?.id ?? null) : undefined} screen={remote} browser={!remote} />');
  });

  it('gives a team the same header: its tile, name and role line, the screen and its panel (no call, no browser)', () => {
    const room = read('features/groups/GroupView.tsx');
    expect(room).toContain('<HeaderIdentity picture={<GroupTile members={members} size={24} bare />} name={group.name} role={roleLine(group)}');
    expect(room).toContain('<HeaderButtons screen={remote} team />');
  });

  it('opens the panel with a small title and its close button', () => {
    const panel = read('components/layout/RightPanel.tsx');
    expect(panel).toContain("{t(inGroup ? 'labib.chatLook.panel.team' : 'labib.chatLook.panel.agent')}</h2>");
    expect(panel).toMatch(/<\/h2>\s*<CloseButton place="away"/);
  });

  // LABIB: wave 3 follow-up: with the agent panel open the buttons spilled over the role line (two equal side columns
  // gave the end one less room than its buttons take); the end column now keeps their width and the middle gives way
  it('never lets the buttons run over the name and role line: the end column keeps their width, the middle truncates', () => {
    const cols = /grid-cols-\[([^\]]+)\]/.exec(HEADER_STRIP)?.[1]?.split('_');
    expect(cols).toEqual(['minmax(0,1fr)', 'minmax(0,auto)', 'minmax(min-content,1fr)']);
    expect(HEAD_TOOLS).toContain('shrink-0');
    expect(HEAD_ID).toContain('min-w-0');
    expect(HEAD_ROLE).toMatch(/\bmin-w-0\b.*\btruncate\b/);
  });

  it('uses no physical side, so it mirrors in Arabic', () => {
    for (const c of [HEAD_ID, HEAD_NAME, HEAD_ROLE, HEAD_TOOLS, HEAD_BUTTON]) expect(c).not.toMatch(/(^|\s)(ml|mr|pl|pr|left|right)-/);
  });
});
