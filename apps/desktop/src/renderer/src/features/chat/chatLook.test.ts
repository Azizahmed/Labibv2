// LABIB: the chat's look of wave 3 (owner's reference wave3-01): outside the Messages theme your messages sit in a
// solid bubble of the theme's accent, the agent's replies are plain text under a line with its picture, its name
// and what the turn took, with small icon actions under them; a spoken message is one bubble, its waveform over its
// transcript. Since 2026-12-28 (owner): bigger type on open lines, a 40px face on every answer, your bubble solid, and
// a team's room of its own (features/groups/RoomTalk.tsx).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FACE, QUIET_BUBBLE, REPLY_HEAD } from './ReplyHead';

const SRC = join(__dirname, '../..');
const read = (f: string) => readFileSync(join(SRC, f), 'utf8');
const classes = (s: string) => s.split(/\s+/);

describe("the chat's look (wave 3 #1)", () => {
  it('puts your message in a solid bubble of the chosen theme\'s accent, never the agent\'s colour', () => {
    expect(classes(QUIET_BUBBLE)).toEqual(expect.arrayContaining(['chat-bubble-quiet', 'rounded-[20px]']));
    const css = read('index.css');
    expect(css).toContain(':is(.chat-bubble-quiet, .chat-bubble-sent, .wf-chat-bubble[data-own]) { background-color: var(--ab-sent); color: var(--ab-sent-fg); }');
    // light and dark alike: no scheme takes the accent back
    expect(css + read('features/chat/chatLook.css')).not.toMatch(/\.dark [^{}]*chat-bubble-(quiet|sent)[^{}]*\{[^}]*background(-color)?:/);
    const sent = read('features/chat/UserMessage.tsx');
    expect(sent).toContain('<div className={`${QUIET_BUBBLE} max-w-full');
    expect(sent).not.toMatch(/sentBubble\(/);
    expect(sent).not.toMatch(/backgroundColor: bubble\.fill/);
  });

  // LABIB: feedback 2026-12-21: voices stay out of the chat (and are deleted after a day): a spoken message is its words
  it('draws a spoken message as the words heard, with no recording', () => {
    const sent = read('features/chat/UserMessage.tsx');
    expect(sent).not.toContain('<VoiceNote');
    expect(sent).toContain("const raw = typed.trim() ? typed : msg.parts.flatMap((p) => (p.type === 'voice' && p.transcript?.trim() ? [p.transcript.trim()] : [])).join('\\n');");
    expect(read('features/chat/AgentTurn.tsx')).not.toContain('<VoiceNote');
  });

  it("sets the agent's reply as plain text outside the Messages theme, with the line over it and its actions under it", () => {
    const turn = read('features/chat/AgentTurn.tsx');
    expect(turn).toContain('const flat = !useMessagesTheme();');
    expect(turn).toContain('return ctx.bubble && !ctx.flat');
    expect(turn).toContain("className={ctx.flat ? 'chat-reply-flat' : undefined");
    expect(turn).toContain('{flat ? <TurnHead msg={msg} ctx={ctx} head={!!head} live={live} endAt={endAt} trail={trail} /> : null}');
    // react, copy, ⋯ under the reply
    expect(turn).toMatch(/answerText && answers && ctx\.flat \? \([\s\S]*?<MessageActions text=\{answerText\} msg=\{msg\} at=\{endAt\} side="right"/);
    // the line opens the turn's steps, the chat's own tool rows
    expect(turn).toContain('<DisclosureRegion open={open} className="chat-reply-body mb-3 space-y-1.5">{foldedRows(work, { ...ctx, folded: true })}</DisclosureRegion>');
  });

  it('reads easily: 16px words on open lines under a 40px face, in both chats', () => {
    const css = read('features/chat/chatLook.css');
    expect(css).toMatch(/\.chat-bubble-quiet \.chat-markdown, \.chat-reply-flat\.chat-markdown \{ font-size: 16px;/);
    expect(css).toContain('.chat-reply-flat.chat-markdown { line-height: 29px; }');
    expect(FACE).toBe(40);
    expect(read('features/chat/AgentTurn.tsx')).toContain('{flat ? <div className="chat-reply-body flex min-w-0 flex-col">{reply}</div> : reply}');
    expect(REPLY_HEAD).not.toMatch(/\b(ml|mr|pl|pr|left|right)-/);
  });

  it('names the first reply of each run, worked out once for the rows on screen', () => {
    const list = read('features/chat/Transcript.tsx');
    expect(list).toContain('const flags = replyGroupHeads(rows);');
    expect(list).toContain('head={heads.has(item.id) /* LABIB: wave 3 #1 */}');
  });

  it("wears the same in a team's room", () => {
    const room = read('features/groups/GroupView.tsx');
    expect(room).toContain("<div className={cn(QUIET_BUBBLE, 'max-w-[80%]')}>");
    expect(read('features/groups/RoomTalk.tsx')).toContain('className="chat-reply-flat room-talk-words"');
  });
});
