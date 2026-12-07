// LABIB: the chat's look of wave 3 (owner's reference wave3-01): outside the Messages theme your messages sit in a
// quiet bubble of the theme's surface tone, the agent's replies are plain text under a line with its picture, its name
// and what the turn took, with small icon actions under them; a spoken message is one bubble, its waveform over its
// transcript; a team's room reads the same with each agent's name in its colour. Wave 2's sides stay.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { QUIET_BUBBLE, REPLY_HEAD } from './ReplyHead';

const SRC = join(__dirname, '../..');
const read = (f: string) => readFileSync(join(SRC, f), 'utf8');
const classes = (s: string) => s.split(/\s+/);

describe("the chat's look (wave 3 #1)", () => {
  it('puts your message in the theme\'s quiet surface tone, never the agent\'s or the accent colour', () => {
    expect(classes(QUIET_BUBBLE)).toEqual(expect.arrayContaining(['bg-surface-2', 'text-fg', 'rounded-[18px]']));
    expect(QUIET_BUBBLE).not.toMatch(/accent|style=/);
    const sent = read('features/chat/UserMessage.tsx');
    expect(sent).toContain('<div className={`${QUIET_BUBBLE} max-w-full');
    expect(sent).not.toMatch(/sentBubble\(/);
    expect(sent).not.toMatch(/backgroundColor: bubble\.fill/);
  });

  it('draws a spoken message as one bubble: its waveform over the words heard', () => {
    const sent = read('features/chat/UserMessage.tsx');
    expect(sent).toContain('const voiceInside = !themed && voices.length > 0;');
    // inside the bubble's content, before the words
    const inside = sent.slice(sent.indexOf('const inside = ('), sent.indexOf('const dimmed'));
    expect(inside.indexOf('chat-voice-in-bubble')).toBeGreaterThan(-1);
    expect(inside.indexOf('chat-voice-in-bubble')).toBeLessThan(inside.indexOf('<ChatMarkdown'));
    expect(read('features/chat/chatLook.css')).toContain('.chat-bubble-quiet .chat-voice-in-bubble > div:first-child { background: transparent; }');
  });

  it("sets the agent's reply as plain text outside the Messages theme, with the line over it and its actions under it", () => {
    const turn = read('features/chat/AgentTurn.tsx');
    expect(turn).toContain('const flat = !useMessagesTheme();');
    expect(turn).toContain('return ctx.bubble && !ctx.flat');
    expect(turn).toContain("className={ctx.flat ? 'chat-reply-flat' : undefined");
    expect(turn).toContain('{flat ? <TurnHead msg={msg} ctx={ctx} head={!!head} live={live} endAt={endAt} trail={trail} /> : null}');
    // react, copy, ⋯ under the reply, in English's order on the left in Arabic too
    expect(turn).toMatch(/answerText && answers && ctx\.flat \? \([\s\S]*?<MessageActions text=\{answerText\} msg=\{msg\} at=\{endAt\} side="right" physical/);
    // the line opens the turn's steps, the chat's own tool rows
    expect(turn).toContain('<DisclosureRegion open={open} className="mb-2 space-y-1.5">{foldedRows(work, { ...ctx, folded: true })}</DisclosureRegion>');
  });

  it("keeps the line on the agent's side, the left, in Arabic too", () => {
    const head = read('features/chat/ReplyHead.tsx');
    expect(head).toContain('<div className={cn(REPLY_HEAD, SIDE_ROW, AGENT_SIDE_BLOCK, className)}>');
    expect(REPLY_HEAD).not.toMatch(/\b(ml|mr|pl|pr|left|right)-/);
  });

  it('names the first reply of each run, worked out once for the rows on screen', () => {
    const list = read('features/chat/Transcript.tsx');
    expect(list).toContain('const flags = replyGroupHeads(rows);');
    expect(list).toContain('head={heads.has(item.id) /* LABIB: wave 3 #1 */}');
  });

  it("does the same in a team's room, each agent's name in its colour", () => {
    const room = read('features/groups/GroupView.tsx');
    expect(room).toContain("<div className={cn(QUIET_BUBBLE, 'max-w-[80%]')}>");
    expect(room).toContain('{first ? <ReplyHead bot={bot} name={name} colored /> : null}');
    expect(room).toContain('<ChatMarkdown text={text} className="chat-reply-flat" />');
  });
});
