// LABIB: the chat's sides in Arabic (owner, wave 2 #2): your messages on the right and the agents' on the left, as in
// English, with the words inside still right to left. The rows are logical, and chatSides.ts turns each back in Arabic.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AGENT_SIDE_BLOCK, AGENT_SIDE_BOX, AGENT_SIDE_COLUMN, AGENT_SIDE_NAME, AGENT_SIDE_SELF, SENT_SIDE, SENT_SIDE_COLUMN, SENT_SIDE_LINE, SIDE_ROW, detailsAlign } from './chatSides';
import { BUBBLE_CORNERS } from './AgentTurn';

const SRC = join(__dirname, '../..');
const read = (f: string) => readFileSync(join(SRC, f), 'utf8');
const count = (s: string, sub: string) => s.split(sub).length - 1;

describe("the chat's sides in Arabic", () => {
  it('changes nothing in English: every class applies in Arabic only', () => {
    for (const c of [AGENT_SIDE_BLOCK, AGENT_SIDE_COLUMN, AGENT_SIDE_NAME, AGENT_SIDE_SELF, SENT_SIDE, SENT_SIDE_COLUMN, SENT_SIDE_LINE, SIDE_ROW]) {
      for (const token of c.split(' ')) expect(token, c).toMatch(/^rtl:/);
    }
    // a box that holds a part of the reply is a plain flex row in English, packed to the left in Arabic
    expect(AGENT_SIDE_BOX).toBe('flex rtl:justify-end');
  });

  it('turns each row back to the physical side: yours to the right, the agent\'s to the left', () => {
    // a row packed at its end is packed at the right; a column hugging its end hugs the right; a row in English's order
    expect(SENT_SIDE).toBe('rtl:justify-start');
    expect(SENT_SIDE_COLUMN).toBe('rtl:items-start');
    expect(SIDE_ROW).toBe('rtl:flex-row-reverse');
    expect(AGENT_SIDE_COLUMN).toBe('rtl:items-end');
    expect(AGENT_SIDE_BLOCK).toBe('rtl:ms-auto');
    expect(AGENT_SIDE_SELF).toBe('rtl:self-end');
  });

  it('puts your message, its pictures, its actions and its lines (Not sent, Try again, Edit, Delete) on the right', () => {
    const src = read('features/chat/UserMessage.tsx');
    expect(src).toContain("className={cn('flex w-full justify-end', SENT_SIDE)}");
    expect(src).toContain("className={cn('group/msg flex max-w-[80%] min-w-0 flex-col items-end gap-px', SENT_SIDE_COLUMN)}");
    expect(src).toContain("className={cn('flex max-w-full min-w-0 items-center gap-1.5', SIDE_ROW)}");
    // waiting, Not sent with its actions, waits for the bot, not read (Send again), and the reaction line: each follows the bubble
    expect(count(src, 'SENT_SIDE_LINE)}')).toBe(5);
    expect(src).not.toMatch(/className="flex[^"]*justify-end[^"]*pe-0\.5/);
    expect(count(src, 'side="left" physical')).toBe(2);
  });

  it("puts the agent's bubbles, their actions, its picture and name and its working row on the left", () => {
    const turn = read('features/chat/AgentTurn.tsx');
    expect(turn).toContain("cn('group/msg flex min-w-0 items-center justify-start gap-1.5', SIDE_ROW)");
    expect(turn).toContain('side="right" physical');
    expect(turn).toContain("className={cn('py-1', SIDE_ROW, AGENT_SIDE_BLOCK)");
    expect(turn).toContain("cn('flex items-start gap-2', SIDE_ROW)");
    expect(turn).toContain("cn('mb-1 max-w-full truncate ps-1 text-note leading-4 font-semibold', AGENT_SIDE_NAME)");
    // the tight corners of a run stay on the left, where the bubbles are
    expect(BUBBLE_CORNERS.first).toContain('rtl:rounded-ee-[4px]');
    expect(BUBBLE_CORNERS.middle).toContain('rtl:rounded-e-[4px]');
    expect(BUBBLE_CORNERS.last).toContain('rtl:rounded-se-[4px]');
  });

  it('does the same in a team\'s room, and for a question answered in words', () => {
    const room = read('features/groups/GroupView.tsx');
    expect(room).toContain("cn('group/msg flex w-full items-center justify-end gap-1.5 px-1', SIDE_ROW, gap)");
    expect(room).toContain("cn('group/msg flex w-full items-start gap-2 px-1', SIDE_ROW, gap)");
    expect(room).toContain("cn('flex min-w-0 flex-1 flex-col items-start', AGENT_SIDE_COLUMN)");
    expect(room).toContain("cn('flex w-fit items-center gap-2 px-1 py-1', SIDE_ROW, AGENT_SIDE_BLOCK)");
    expect(room).toContain("cn('flex w-full items-end gap-2 px-1 pb-3.5', SIDE_ROW)");
    const answered = read('features/chat/Answered.tsx');
    expect(answered).toContain("cn('flex min-w-0 justify-end', SENT_SIDE)");
    expect(answered).toContain('AGENT_SIDE_SELF)');
  });

  it("keeps the Messages theme's tails and joined corners on each bubble's own side", () => {
    const css = read('themes/messages.css');
    expect(css).not.toMatch(/\.chat-bubble:dir\(rtl\) > \.chat-bubble-tail/);
    expect(css).toContain('.chat-bubble--in[data-spot="first"], .chat-bubble--in[data-spot="middle"] { border-bottom-left-radius: 7px; }');
    expect(css).toContain('.chat-bubble--out[data-spot="middle"], .chat-bubble--out[data-spot="last"] { border-top-right-radius: 7px; }');
    expect(css).toContain('.chat-reaction-row--out:dir(rtl) { justify-content: flex-start;');
    expect(css).toContain('.chat-reaction-row--in:dir(rtl) { justify-content: flex-end;');
  });

  it("keeps the agent's cards (a question, a form, what went wrong) on its side", () => {
    expect(read('index.css')).toContain('.chat-generative:dir(rtl) { margin-inline-start: auto; }');
    for (const f of ['features/chat/FailureCard.tsx', 'features/chat/QuestionCard.tsx', 'features/chat/FormCard.tsx']) expect(read(f), f).toMatch(/chat-generative[^"]*max-w-\[34rem\]/);
  });

  it("opens a message's ⋯ menu into the chat's middle in either language", () => {
    // English: the agent's ⋯ is right of its bubble and opens rightward (start); yours is left of it (end)
    expect(detailsAlign('right', false)).toBe('start');
    expect(detailsAlign('left', false)).toBe('end');
    // Arabic: Menu mirrors start and end, so the same physical sides need the other word
    expect(detailsAlign('right', true)).toBe('end');
    expect(detailsAlign('left', true)).toBe('start');
  });
});
