/**
 * What an agent knows after a move (docs/HOME-DESIGN.md), end to end on two machines (twoCopies.ts): each copy's agent
 * keeps a session of its own, and the first turn in a chat on either side brings what was said on the other, once.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { twoCopies, type Copy, type TwoCopies } from './twoCopies';

let two: TwoCopies;
let mac: Copy;
let cloud: Copy;
let threadId: string;

const until = async (what: string, test: () => boolean, ms = 15_000) => {
  const end = Date.now() + ms;
  while (!test()) { if (Date.now() > end) throw new Error(`timed out: ${what}`); await new Promise((r) => setTimeout(r, 20)); }
};
const meet = async () => { await mac.core.services.cloudSync!.round('test'); await mac.core.services.cloudSync!.round('test'); };
/** sends on one copy, waits for the turn, and gives what that copy's agent was asked */
async function ask(c: Copy, text: string): Promise<string> {
  const n = c.runtime.prompts.length;
  const r = c.core.services.chat.send({ threadId, text, attachments: [], images: [] }, 'desktop');
  await until(`an answer to ${text}`, () => c.core.services.threads.messages(threadId).some((m) => m.id === r.agentMessageId && m.status === 'complete') && !c.core.services.chat.isBusy(threadId));
  return c.runtime.prompts.slice(n).at(-1)!.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
}
const BRIEF = '<earlier-conversation>';
const lines = (c: Copy) => c.core.services.threads.messages(threadId).flatMap((m) => m.parts.flatMap((p) => (p.type === 'system' && p.text.startsWith('Labib') ? [p.text] : [])));

beforeAll(async () => {
  two = await twoCopies();
  ({ mac, cloud } = two);
  const bot = mac.core.services.bots.create({ name: 'Ada', providerId: 'claude-code' } as Parameters<typeof mac.core.services.bots.create>[0]);
  threadId = mac.core.services.threads.chatFor(bot.id).id;
}, 30_000);
afterAll(() => two?.stop());

describe('after a move', () => {
  it('the cloud’s agent is told what was said on the computer, then the computer’s what was said in the cloud', async () => {
    expect(await ask(mac, 'the first word is heron')).not.toContain(BRIEF);
    await meet();
    await until('the chat is in the cloud', () => cloud.core.services.threads.messages(threadId).length === 2);

    const up = await ask(cloud, 'the second word is otter');
    expect(up).toContain(BRIEF);
    expect(up).toContain('the first word is heron');
    expect(up).toContain('done on mac');
    expect(await ask(cloud, 'and a third: lynx')).not.toContain(BRIEF);

    await meet();
    await until('the chat is back', () => mac.core.services.threads.messages(threadId).length === 6);
    const back = await ask(mac, 'what did I just tell you?');
    expect(back).toContain(BRIEF);
    expect(back).toContain('the second word is otter');
    expect(back).toContain('lynx');
    expect(back).not.toContain('heron'); // the computer's session heard that one itself
    expect(await ask(mac, 'thanks')).not.toContain(BRIEF);

    // and back again: the cloud's session hears only what it missed
    await meet();
    await until('the cloud has it', () => cloud.core.services.threads.messages(threadId).length === 10);
    const again = await ask(cloud, 'still with me?');
    expect(again).toContain('what did I just tell you?');
    expect(again).not.toContain('otter');
    expect(again).not.toContain('heron');
  }, 60_000);

  it('the chat shows one line for a move on both sides, though both copies are told of it', async () => {
    await meet();
    const at = Date.now();
    mac.core.services.chat.noteMove('cloud', at);
    cloud.core.services.chat.noteMove('cloud', at);
    await meet();
    await until('both have it', () => lines(mac).length === 1 && lines(cloud).length === 1);
    await meet();
    expect(lines(mac)).toEqual(['Labib moved to the cloud']);
    expect(lines(cloud)).toEqual(['Labib moved to the cloud']);
  }, 60_000);
});
