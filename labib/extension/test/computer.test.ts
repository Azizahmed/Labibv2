/** From the approval on a real computer to its chats, agents and shared tabs, straight and over the relay. */
import { afterEach, describe, expect, it } from 'vitest';
import type { GatewayClient } from '@appubot/client';
import { harness, type Harness } from '../../server/test/helpers';
import { App } from '../src/background/app';
import { hostPattern } from '../src/background/gate';
import { openPanel, tick, useChrome, type FakeChrome } from './fakeChrome';
import { computer, relayOnly, startRelay, stopRelays, type Computer } from './stack';

const API = 'https://api.test';
const stops: (() => unknown)[] = [];
afterEach(async () => { for (const s of stops.splice(0).reverse()) await s(); await stopRelays(); });
const until = async <T>(f: () => T, what: string): Promise<NonNullable<T>> => { for (let i = 0; i < 600; i++) { const v = f(); if (v) return v; await tick(20); } throw new Error(`waited for ${what}`); };

async function world(o: { relay?: boolean } = {}) {
  const h: Harness = await harness();
  const f = ((url: string, init?: RequestInit) => h.app.request(String(url).replace(API, ''), init)) as typeof fetch;
  const relay = o.relay ? await startRelay() : null;
  const token = await h.signIn('nora@example.com', { name: 'Nora’s PC', platform: 'windows' });
  const pc: Computer = await computer({ api: API, token, fetch: f, ...(relay ? { relayUrl: relay.url } : {}) });
  const c: FakeChrome = useChrome();
  const app = new App({ api: API, fetch: f, ...(relay ? { routeDeps: relayOnly(relay.url) } : {}), pause: () => tick() });
  c.heard = { updated: (...a) => app.sharing.onUpdated(...a), removed: (id) => app.sharing.onRemoved(id) };
  await app.start();
  const panel = openPanel(app);
  stops.push(async () => { app.computers.want(false); await pc.stop(); });
  return { h, pc, c, app, panel, relay };
}
type World = Awaited<ReturnType<typeof world>>;
/** the person's yes in the computer's own window */
async function approve(pc: Computer, code: string): Promise<void> {
  const [r] = await until(() => { const l = pc.core.services.bridge.signin.list(); return l.length ? l : null; }, 'the request to reach the computer');
  const shown = (await pc.owner.call('signin.list', {})).items;
  expect(shown.map((x) => x.code)).toEqual([code]);
  await pc.owner.call('signin.answer', { id: r!.id, approve: true });
}
async function signedIn(w: World) {
  await w.panel.call('signIn.apps', { identifier: 'nora@example.com' });
  await approve(w.pc, await w.panel.until((s) => s.signIn.step === 'waiting' && s.signIn.code));
  await w.panel.until((s) => s.conn?.phase === 'connected', 20_000);
  return until(() => w.panel.seen.filter((m) => m.t === 'hello' && m.snapshot).at(-1), 'the computer’s lists');
}
const chat = (pc: Computer) => { const b = pc.core.services.bots.list()[0]!; return { botId: b.id, threadId: pc.core.services.threads.create({ botId: b.id }).id }; };

describe.each([['straight to it', false], ['over the relay', true]])('a computer connects with the approval, %s', (_n, relay) => {
  it('and the panel has its agents, chats, groups and folders, and works in them', async () => {
    const w = await world({ relay });
    const hello = await signedIn(w);
    const [mine] = w.panel.state.computers;
    expect(mine).toMatchObject({ name: 'Nora’s PC', active: true, cloud: false });
    expect(w.panel.state.conn).toMatchObject({ phase: 'connected', route: relay ? 'relay' : 'local' });
    if (relay) expect(w.relay!.relay.stats().bytesForwarded).toBeGreaterThan(1000);
    expect(hello.snapshot.bots.length).toBeGreaterThan(0);
    expect(w.pc.core.services.devices.list()).toMatchObject([{ platform: 'web' }]);

    // an agent, a group and a folder, made from the panel
    const bot = await w.panel.rpc('bots.create', { name: 'Dana', job: 'Buys tea', instructions: 'Be brief', providerId: 'claude-code' });
    await w.panel.rpc('bots.update', { id: bot.id, patch: { pinned: true, job: 'Buys coffee' } });
    const group = await w.panel.rpc('groups.create', { name: 'Kitchen', botIds: [bot.id, hello.snapshot.bots[0].id] });
    await w.panel.rpc('settings.update', { rosterFolders: ['Home'] });
    await w.panel.rpc('groups.update', { id: group.id, patch: { rosterFolder: 'Home' } });
    expect(w.pc.core.services.bots.list().find((b) => b.id === bot.id)).toMatchObject({ name: 'Dana', job: 'Buys coffee', pinned: true });
    await until(() => w.panel.seen.some((m) => m.t === 'event' && m.event === 'group.updated' && m.payload.rosterFolder === 'Home'), 'the group’s folder');

    // a chat, its answer streamed back
    w.pc.runtime.reply = () => 'Two bags, on their way.';
    const t = await w.panel.rpc('threads.start', { botId: bot.id });
    const sent = await w.panel.rpc('chat.send', { threadId: t.id, text: 'Order tea', clientId: 'local_1' });
    await until(() => w.panel.seen.some((m) => m.t === 'event' && m.event === 'message.completed'), 'the answer');
    const { messages } = await w.panel.rpc('threads.history', { id: t.id, limit: 10 });
    expect(messages.map((m: any) => m.parts.map((p: any) => p.text).join(''))).toEqual(['Order tea', 'Two bags, on their way.']);
    // the same message again is the same message
    expect((await w.panel.rpc('chat.send', { threadId: t.id, text: 'Order tea', clientId: 'local_1' })).userMessage.id).toBe(sent.userMessage.id);

    // what the panel may not say to the computer in the background's name
    await expect(w.panel.rpc('tabs.sync', { tabs: [] })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(w.panel.rpc('signin.list', {})).rejects.toMatchObject({ code: 'forbidden' });
  }, 60_000);
});

describe('with a computer connected', () => {
  it('an agent works in a shared tab, through the site’s yes and the step’s own', async () => {
    const w = await world();
    await signedIn(w);
    const a = chat(w.pc);
    const agent: GatewayClient = await w.pc.agentOf(a);
    const tab = w.c.open('https://shop.example/pay', '<h1>Tea shop</h1><button>Pay now</button><button>Like</button>', { title: 'Tea' });
    await w.panel.call('share.start', { tabIds: [tab.id], ...a });
    const list = (await agent.call('agent.web', { tool: 'web_tools', args: {} })).text;
    expect(list).toContain('https://shop.example'); expect(list).not.toContain('Tea');
    const ref = /Tab (\w+):/.exec(list)![1]!;

    const reading = agent.call('agent.web', { tool: 'web_read', args: { tab_id: ref } });
    const ask = await w.panel.until((s) => s.asks[0]);
    expect(ask).toMatchObject({ kind: 'site', site: 'https://shop.example' });
    w.c.granted.add(hostPattern(ask.site));
    await w.panel.call('ask.answer', { id: ask.id, answer: 'always' });
    const page = (await reading).text;
    expect(page).toContain('Tea shop');
    // the panel hears of it a moment later (`App.push` gathers changes for 16 ms), which the answer can outrun
    await w.panel.until((s) => s.shared[0]?.working); expect(w.c.groups.get(tab.groupId)?.title).toBe('Labib');

    const refOf = (name: string) => new RegExp(`\\[?(e\\d+)\\]?[^\\n]*${name}`).exec(page)![1]!;
    const paying = agent.call('agent.web', { tool: 'web_click', args: { tab_id: ref, ref: refOf('Pay now') } });
    const step = await w.panel.until((s) => s.asks[0]);
    expect(step).toMatchObject({ kind: 'sensitive', what: 'payment', label: 'Pay now' });
    // while it waits, a content script and the agent can't answer it
    w.app.onMessage({ labib: 'ask.answer', id: step.id, answer: 'once' } as never, { id: chrome.runtime.id, tab: { id: tab.id }, frameId: 0 } as never);
    expect(w.panel.state.asks).toHaveLength(1);
    await w.panel.call('share.stop', { tabId: tab.id });
    expect(await paying).toMatchObject({ isError: true, text: expect.stringContaining('stopped sharing') });
    expect(tab.dom.trustedClicks).toBe(0); await w.panel.until((s) => !s.shared.length && !s.asks.length); expect(tab.groupId).toBe(-1);
    expect((await agent.call('agent.web', { tool: 'web_read', args: { tab_id: ref } })).isError).toBe(true);
  }, 60_000);

  it('the page in front goes with a message once it is asked to, and all sites are open only with the browser’s own yes', async () => {
    const w = await world();
    await signedIn(w);
    const a = chat(w.pc);
    const tab = w.c.open('https://shop.example/tea', '<h1>Tea shop</h1>', { title: 'Tea' });
    await w.panel.call('page.attach', { ...a, windowId: 1 });
    expect(await w.panel.until((s) => s.shared[0])).toMatchObject({ tabId: tab.id, auto: true });
    expect(w.panel.state.old).toBe(false);
    expect(w.pc.core.services.bridge.tabs.note(a)).toContain('(shop.example)');
    await expect(w.panel.call('settings.set', { patch: { allSites: true } })).rejects.toMatchObject({ code: 'site_blocked' });
    for (const o of ['https://*/*', 'http://*/*']) w.c.granted.add(o);
    await w.panel.call('settings.set', { patch: { allSites: true } });
    const agent = await w.pc.agentOf(a);
    const ref = /tab (c\d+)/.exec(w.pc.core.services.bridge.tabs.note(a)!)![1]!;
    expect((await agent.call('agent.web', { tool: 'web_read', args: { tab_id: ref } })).text).toContain('Tea shop');
    expect(w.panel.state.asks).toEqual([]);
    // taken back in the browser's own settings: asked about again
    w.c.granted.clear(); await w.app.onAccessRemoved(['https://*/*', 'http://*/*']);
    await w.panel.until((s) => !s.settings.allSites);
    // switched off: given back, and the next message takes no page along
    await w.panel.call('settings.set', { patch: { page: false } });
    await w.panel.until((s) => !s.shared.length);
    await w.panel.call('page.attach', { ...a, windowId: 1 });
    expect(w.pc.core.services.bridge.tabs.note(a)).toBeUndefined();
  }, 60_000);

  it('a reply on X waits while the computer is off and arrives when it is back, once', async () => {
    const w = await world();
    await signedIn(w);
    const { botId } = chat(w.pc);
    w.pc.runtime.reply = () => 'Done.';
    await expect(w.panel.call('settings.set', { patch: { x: { on: true, handle: 'labib', botId, computerId: w.panel.state.computers[0].id } } })).rejects.toMatchObject({ code: 'site_blocked' });
    for (const o of ['https://x.com/*', 'https://twitter.com/*']) w.c.granted.add(o);
    await w.panel.call('settings.set', { patch: { x: { on: true, handle: '@labib', botId, computerId: w.panel.state.computers[0].id } } });
    expect(w.c.registered).toHaveLength(1);
    const from = (origin: string) => ({ id: chrome.runtime.id, tab: { id: 1 }, frameId: 0, origin, url: `${origin}/` }) as never;
    const reply = { text: '@labib save this for me', postUrl: 'https://x.com/sam/status/2', author: 'Sam', postText: 'Ten teas to try', thread: [] };
    // another site's script, and a reply without the name, are nobody's
    w.app.onMessage({ labib: 'x-reply', reply }, from('https://evil.example')); w.app.onMessage({ labib: 'x-reply', reply: { ...reply, text: 'hello' } }, from('https://x.com'));
    expect(w.app.x.items).toEqual([]);
    w.app.computers.want(false);
    w.app.onMessage({ labib: 'x-reply', reply }, from('https://x.com'));
    // the one in use is reached for the call alone while nothing else needs the line
    await until(() => w.app.x.items[0]?.status === 'sent', 'the reply to arrive');
    const texts = w.pc.core.services.threads.list().filter((t) => t.botId === botId).flatMap((t) => w.pc.core.services.threads.threadHistory(t.id, { limit: 20 }).messages).flatMap((m: any) => m.parts.map((p: any) => p.text ?? ''));
    expect(texts.filter((t: string) => t.includes('save this for me'))).toHaveLength(1);
    expect(texts.join('\n')).toContain('Ten teas to try');
    // off: nothing answers there
    const call = w.app.computers.callOn.bind(w.app.computers);
    w.app.computers.callOn = () => Promise.reject(Object.assign(new Error('off'), { code: 'not_connected' }));
    w.app.onMessage({ labib: 'x-reply', reply: { ...reply, text: '@labib and this' } }, from('https://x.com'));
    await until(() => w.panel.state.x[0]?.status === 'waiting' && w.panel.state.x[0].attempts === 1, 'the first try to fail');
    expect(((chrome.storage.local as any).all.x as any[]).at(-1)).toMatchObject({ status: 'waiting', reply: { text: '@labib and this' } });
    w.app.computers.callOn = call; w.app.onOnline();
    await until(() => w.panel.state.x[0]?.status === 'sent', 'it to be sent');
  }, 60_000);

  it('signing out frees its place on the computer', async () => {
    const w = await world();
    await signedIn(w);
    await w.panel.call('signOut');
    await until(() => w.pc.core.services.devices.list().length === 0, 'the computer to forget it');
    expect(Object.keys((chrome.storage.local as any).all).filter((k) => ['token', 'account', 'computers', 'computerTokens'].includes(k))).toEqual([]);
  }, 60_000);

  it('a browser signed in another way asks its computers, and one says yes', async () => {
    const w = await world();
    w.h.advance(60_000);
    await w.panel.call('signIn.code', { identifier: 'nora@example.com' });
    await w.panel.call('signIn.verify', { code: w.h.mail.lastCode('nora@example.com') });
    await w.panel.until((s) => s.account);
    expect(w.panel.state.computers).toEqual([]);
    void w.panel.call('connect.ask');
    const code = await w.panel.until((s) => s.connect.step === 'asking' && s.connect.code);
    await approve(w.pc, code.replace(/\s/g, ''));
    await w.panel.until((s) => s.conn?.phase === 'connected', 20_000);
  }, 60_000);
});
