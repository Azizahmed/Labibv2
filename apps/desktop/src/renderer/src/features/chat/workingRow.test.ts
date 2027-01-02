// @vitest-environment happy-dom
/**
 * A reply at work (the owner, 2027-01-02: "I don't want to see the seconds in the chat … put them inside the avatar
 * itself as animation"): the agent's face shows thinking, working, writing or that it waits for you, one word says the
 * same for who can't see it move, and no clock or count of time stands anywhere, however long the turn takes.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MotionGlobalConfig } from 'motion/react';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import type { Bot, Message, Part, Thread } from '@appubot/protocol';
import { installTranslations } from '@labib/ui/i18n';
import { STEADY_MS } from '@labib/ui/BotAvatar';

const SRC = join(__dirname, '../..');
const read = (f: string) => readFileSync(join(SRC, f), 'utf8');

const { setState } = await import('../../lib/store');
const { appearance } = await import('../../lib/appearance');
const { AgentTurn } = await import('./AgentTurn');
const { useMemberMood } = await import('../groups/groups');

const bot = { id: 'b1', name: 'Rana', color: '#16C47A', shape: 'circle' } as unknown as Bot;
const thread = (status: string, more: Partial<Thread> = {}) => ({ id: 'th1', botId: 'b1', status, source: 'desktop', ...more }) as unknown as Thread;
const reply = (parts: Part[], more: Partial<Message> = {}): Message =>
  ({ id: 'm1', threadId: 'th1', role: 'agent', status: 'streaming', via: 'desktop', parts, createdAt: Date.now(), updatedAt: Date.now(), ...more }) as unknown as Message;
const thought: Part = { type: 'thought', text: 'hm' };
const command = { type: 'tool_call', toolCallId: 'c1', title: 'npm test', kind: 'execute', status: 'in_progress', content: [], locations: [], startedAt: 1 } as unknown as Part;
const answer: Part = { type: 'text', text: 'Done.' };

let root: Root;
let host: HTMLDivElement;
const draw = (el: ReactElement) => act(async () => { root.render(el); });
const turn = (msg: Message) => draw(createElement(AgentTurn, { msg, botName: 'Rana', head: true }));
/** time passes; the second step lets a face that holds its word's change take it */
const wait = async (ms: number) => {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
};
/** everything a person can read or have read to them: the text and the names of controls */
const said = () => [host.textContent ?? '', ...[...host.querySelectorAll('[aria-label], [title]')].map((e) => `${e.getAttribute('aria-label')} ${e.getAttribute('title')}`)].join(' ').replace(/[\u2068\u2069]/g, '');
/** what the faces on screen show: the one over the reply and the one in the row never differ */
const faces = () => [...new Set([...host.querySelectorAll<HTMLElement>('.ff-host')].map((f) => f.dataset.state))];
const word = () => [...host.querySelectorAll('[data-slot="ai-status-label"]')].at(-1)?.textContent;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  MotionGlobalConfig.skipAnimations = true; // the label's own glide: not what is tested, and happy-dom can't cancel one
  installTranslations(); addTranslations(TRANSLATIONS); setLocale('en');
  setState({ bots: [bot], threads: [thread('running')], convo: {}, pendingPermissions: [] });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  document.body.replaceChildren();
  appearance.setWorkTrail(false);
  vi.useRealTimers();
});

describe('the working row', () => {
  it('sweeps its label with a CSS animation every 1.1s, linear, a bright band over a dim grey', () => {
    expect(read('components/rare/AiStatus.tsx')).toContain('className="ai-status-sweep bg-clip-text text-transparent"');
    const css = read('index.css');
    expect(css).toMatch(/\.ai-status-sweep \{[^}]*animation: ai-status-sweep 1\.1s linear infinite;/);
    expect(css).toMatch(/\.ai-status-sweep \{[^}]*background-size: 300% 100%;/);
  });

  it('shows what the bot is doing in its face and one word, from the moment you send, and never how long', async () => {
    const msg = reply([]);
    await turn(msg);
    expect(faces()).toEqual(['thinking']);
    expect(word()).toBe('Thinking');
    await wait(125_000);
    expect(said()).not.toMatch(/\d/);

    await turn({ ...msg, parts: [command] });
    await wait(1_000);
    expect(faces()).toEqual(['working']);
    expect(word()).toBe('Running a command'); // the step's own words where it has them
    expect(host.querySelector('.ff-cog')).not.toBeNull();
    await turn({ ...msg, parts: [command, answer] });
    await wait(1_000);
    expect(faces()).toEqual(['writing']);
    expect(word()).toBe('Writing');
    await wait(3_600_000);
    expect(said().replace(/No reply for a while/, '')).not.toMatch(/\d|Working for|elapsed/);
  });

  it('does not flicker over a tool that takes 200 ms, and says at once that it waits for you', async () => {
    const msg = reply([thought]);
    await turn(msg);
    await wait(STEADY_MS);
    await turn({ ...msg, parts: [thought, command] });
    await wait(0);
    expect(faces()).toEqual(['working']);
    await wait(200);
    await turn({ ...msg, parts: [thought, command, thought] });
    // still the tool's: the face and the word stay, then move on together
    expect(faces()).toEqual(['working']);
    expect(word()).toBe('Running a command');
    await wait(STEADY_MS);
    expect(faces()).toEqual(['thinking']);
    expect(word()).toBe('Thinking');

    await act(async () => { setState({ threads: [thread('waiting')] }); });
    expect(faces()).toEqual(['notification']);
    expect(word()).toBe('Waiting for you');
  });

  it('says it in Arabic too', async () => {
    setLocale('ar');
    await wait(100);
    const msg = reply([command]);
    await turn(msg);
    expect(word()).toBe('ينفّذ خطوة على الكمبيوتر');
    await turn({ ...msg, parts: [command, answer] });
    await wait(STEADY_MS);
    expect(word()).toBe('يكتب');
    await wait(65_000);
    expect(said()).not.toMatch(/\d|منذ|مضت/);
  });

  it('a task handed to another agent says that agent is working, until its answer is in', async () => {
    await turn(reply([], { from: { botId: 'b2', name: 'Sara' } }));
    setState({ bots: [bot, { ...bot, id: 'b2', name: 'Sara' }] });
    await wait(STEADY_MS);
    expect(said()).toContain('Sara is working');
    expect(faces()).toContain('working');
  });

  it('a task that waits for a free place rests, over the reply as in the row', async () => {
    const msg = reply([], { from: { botId: 'b2', name: 'Sara' } });
    setState({ bots: [bot, { ...bot, id: 'b2', name: 'Sara' }], threads: [thread('running'), thread('running', { id: 'th2', botId: 'b2', place: { position: 1 } } as unknown as Partial<Thread>)] });
    await turn(msg);
    expect(faces()).toEqual(['idle']);
  });

  it('with the work shown above the reply, its line says the same and no clock', async () => {
    appearance.setWorkTrail(true);
    const msg = reply([command]);
    await turn(msg);
    await wait(90_000);
    const line = host.querySelector('.wt [role="status"]');
    expect(line?.textContent).toBe('Working');
    expect(said()).not.toMatch(/\d|Working for|elapsed/);
  });

  it('a finished reply says what it ran and not how long it took', async () => {
    const done = reply([{ ...command, status: 'completed', endedAt: 64_000 } as Part, answer], { status: 'complete', createdAt: 1_000, updatedAt: 64_000 });
    setState({ threads: [thread('idle')] });
    await turn(done);
    expect(said()).toContain('1 tool action');
    expect(said()).not.toMatch(/worked|Worked|\bsec\b|\bmin\b/);
    await turn({ ...done, id: 'm2', status: 'cancelled' });
    expect(said()).toContain('Stopped · 1 tool action');
    expect(said()).not.toMatch(/Stopped after/);
  });
});

describe('a member at work in a team', () => {
  const Probe = () => createElement('i', null, useMemberMood('g1', 'b1') ?? '-');
  const mine = (status: string) => thread(status, { source: 'group', groupId: 'g1' } as Partial<Thread>);

  it('shows what it does in that room, read from the thread it answers in', async () => {
    setState({ threads: [mine('running')], convo: { th1: { ids: ['m1'], byId: { m1: reply([command]) } } } as never });
    await draw(createElement(Probe));
    expect(host.textContent).toBe('tool');
    await act(async () => { setState({ threads: [mine('waiting')] }); });
    expect(host.textContent).toBe('needs-you');
    await act(async () => { setState({ threads: [mine('idle'), thread('running', { id: 'own' } as Partial<Thread>)] }); });
    // its own chat at work says nothing about this room
    expect(host.textContent).toBe('-');
  });
});
