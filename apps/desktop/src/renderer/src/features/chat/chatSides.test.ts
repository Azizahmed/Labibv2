// LABIB: the chat's sides (owner, 2026-12-28, in place of wave 2 #2): the agents sit where reading starts (the right in
// Arabic, the left in English) and your messages opposite them, so nothing in a chat's rows holds a fixed side.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUBBLE_CORNERS } from './AgentTurn';

const SRC = join(__dirname, '../..');
const read = (f: string) => readFileSync(join(SRC, f), 'utf8');

describe("the chat's sides", () => {
  it('follow the reading direction: no row turns itself back in Arabic', () => {
    expect(existsSync(join(SRC, 'features/chat/chatSides.ts'))).toBe(false);
    for (const f of ['UserMessage', 'AgentTurn', 'Answered', 'MessageActions', 'PlaceBar', 'ReplyHead'].map((x) => `features/chat/${x}.tsx`).concat('features/groups/GroupView.tsx', 'features/groups/RoomTalk.tsx')) {
      const src = read(f);
      expect(src, f).not.toMatch(/rtl:(?:justify|items|flex-row-reverse|ms-auto|self|text-end|rounded)/);
      expect(src, f).not.toMatch(/className=[^>]*[\s"'](?:ml|mr|pl|pr|text-left|text-right)-/);
    }
  });

  it('puts your messages at the end and the agent at the start', () => {
    const sent = read('features/chat/UserMessage.tsx');
    expect(sent).toContain('className="flex w-full justify-end"');
    expect(sent).toContain('className="group/msg flex max-w-[80%] min-w-0 flex-col items-end gap-px"');
    expect(read('features/chat/AgentTurn.tsx')).toContain('className="group/msg flex min-w-0 items-center justify-start gap-1.5"');
    expect(BUBBLE_CORNERS).toEqual({ only: 'squircle rounded-[16px]', first: 'squircle rounded-[16px] rounded-es-[4px]', middle: 'squircle rounded-[16px] rounded-s-[4px]', last: 'squircle rounded-[16px] rounded-ss-[4px]' });
  });

  it("turns the Messages theme's tails and corners with them", () => {
    const css = read('themes/messages.css');
    expect(css).toContain('.chat-bubble:dir(rtl) > .chat-bubble-tail { left: auto; right:');
    expect(css).toContain('.chat-bubble--out:dir(rtl) > .chat-bubble-tail { right: auto; left:');
    expect(css).toContain('.chat-bubble--in[data-spot="first"], .chat-bubble--in[data-spot="middle"] { border-end-start-radius: 7px; }');
    expect(css).not.toMatch(/border-(?:top|bottom)-(?:left|right)-radius: 7px/);
    expect(css).not.toMatch(/chat-reaction-row--(?:in|out):dir\(rtl\)/);
    expect(read('index.css')).not.toContain('.chat-generative:dir(rtl)');
  });
});
