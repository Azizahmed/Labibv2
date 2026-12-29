// LABIB: whole file. The agents' talk in a team's room is open from the start (owner, 2026-12-29), and folds on a press.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Bot, GroupMessage } from '@appubot/protocol';
import { roomItems } from '@labib/ui/chatLook';
import { Talk, useOpenRows } from './RoomTalk';

// the words alone: the Markdown view needs a browser
vi.mock('../chat/Markdown', () => ({ ChatMarkdown: ({ text }: { text: string }) => text }));

const bot = (id: string, name: string) => ({ id, name, color: '#888888' }) as Bot;
const team = [bot('b1', 'Sultan'), bot('b2', 'Hind'), bot('b3', 'Mansour')];
const said = (id: string, from: Bot, to: Bot, text: string) =>
  ({ id, text, from: { kind: 'bot', botId: from.id, name: from.name }, mentions: [to.id], createdAt: 1 }) as unknown as GroupMessage;

function Room({ messages, fold }: { messages: GroupMessage[]; fold?: string }) {
  const rows = useOpenRows('chat');
  const item = roomItems(messages.map((m) => ({ m, label: null })), team, team[0])[0]!;
  if (item.kind !== 'talk') throw new Error('not a talk');
  return createElement(Talk, { item, members: team, leaderId: 'b1', rows: fold ? { ...rows, isOpen: (k: string) => k !== fold && rows.isOpen(k) } : rows, details: () => null });
}
const html = (messages: GroupMessage[], fold?: string) => renderToStaticMarkup(createElement(Room, { messages, fold }));

describe("the agents' talk", () => {
  const talk = [said('m1', team[0]!, team[1]!, 'Here is the plan for today.\n\nWrite the draft first.'), said('m2', team[1]!, team[2]!, 'The draft is ready now.\n\nPlease check the sources.')];

  it('shows every message whole, under its title, without a press', () => {
    const out = html(talk);
    for (const w of ['Here is the plan for today', 'Write the draft first.', 'The draft is ready now', 'Please check the sources.']) expect(out).toContain(w);
    expect(out).not.toContain('aria-expanded="false"');
  });

  it('folds one message and leaves the others open', () => {
    const out = html(talk, 'm1');
    expect(out).toContain('Here is the plan for today');
    expect(out).not.toContain('Write the draft first.');
    expect(out).toContain('Please check the sources.');
  });

  it('says a long opening once: cut while folded, whole while open', () => {
    const long = [said('m1', team[0]!, team[1]!, `${'many words here '.repeat(20)}and the end`)];
    expect(html(long)).not.toContain('…');
    expect(html(long)).toContain('and the end');
    expect(html(long, 'm1')).toContain('…');
  });
});
