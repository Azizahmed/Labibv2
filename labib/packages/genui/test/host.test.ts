import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Message, Part } from '@appubot/protocol';
import { describe, expect, it } from 'vitest';
import { createGenuiHost, type GenuiCore } from '../src/host';
import { checkProps, type ComponentPart } from '../src/schema';

/** A chat with one running turn, as the core's services would keep it. */
function fakeCore(o: { fetch?: typeof fetch } = {}) {
  const messages: Message[] = [];
  let live: Message | undefined = { id: 'm1', threadId: 't1', role: 'agent', parts: [], status: 'streaming', via: 'desktop', createdAt: 1, updatedAt: 1 };
  messages.push(live);
  const sent: { text: string; preface?: string; via: string }[] = [];
  const completed: ((e: { threadId: string; message: Message; status: string }) => void)[] = [];
  const core: GenuiCore = {
    threads: {
      require: (id) => { if (id !== 't1') throw new Error('no thread'); return {}; },
      messages: () => messages,
      findMessage: (_t, id) => messages.find((m) => m.id === id),
    },
    chat: {
      appendPart: (_t, part) => { live!.parts.push(part); return { messageId: live!.id, partIndex: live!.parts.length - 1 }; },
      updatePart: (_t, mid, i, part) => { messages.find((m) => m.id === mid)!.parts[i] = part; },
      currentAgentMessage: () => live,
      send: (p, via, opts) => { sent.push({ text: p.text, via, ...(opts.preface ? { preface: opts.preface } : {}) }); return { userMessage: {} as Message, agentMessageId: 'm2' }; },
      onTurnCompleted: (fn) => { completed.push(fn); return () => undefined; },
    },
    files: { checkDeliverablePath: (p) => { if (!p.startsWith(tmpdir())) throw new Error('forbidden'); return p; } },
    ...(o.fetch ? { fetch: o.fetch } : {}),
    log: { info: () => undefined, warn: () => undefined },
  };
  const end = (status = 'complete') => { const m = live!; live = undefined; m.status = 'complete'; for (const f of completed) f({ threadId: 't1', message: m, status }); };
  return { core, messages, sent, end, card: (i = 0) => messages[0]!.parts[i] as unknown as ComponentPart };
}
const a = { botId: 'b1', threadId: 't1' };
const idIn = (text: string) => /cmp_[a-z0-9]+/.exec(text)![0];

describe('the cards host', () => {
  it('shows a card, checked, with its words for elsewhere', async () => {
    const f = fakeCore();
    const h = createGenuiHost(f.core);
    const r = await h.call(a, 'show', { component: 'tasks', props: { title: 'Today', items: [{ text: 'Call Ali' }] } });
    expect(r.isError).toBeUndefined();
    expect(f.card()).toMatchObject({ type: 'component', kind: 'tasks', title: 'Today', status: 'ready', rev: 1, text: '**Today**\n- [ ] Call Ali' });
    const bad = await h.call(a, 'show', { component: 'chart', props: { kind: 'bar', labels: [], series: [] } });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain('Fix the props');
  });

  it('fills in a loading card, and fails one its turn left loading', async () => {
    const f = fakeCore();
    const h = createGenuiHost(f.core);
    const r = await h.call(a, 'show', { component: 'cards', status: 'loading', message: 'Searching flights…', props: { title: 'Flights', items: 'nope' } });
    const id = idIn(r.text);
    expect(f.card()).toMatchObject({ status: 'loading', message: 'Searching flights…', props: { title: 'Flights' } });
    const u = await h.call(a, 'update', { id, props: { title: 'Flights', items: [{ id: 'sv1', title: 'SV 1020' }] } });
    expect(u.text).toContain('ready, rev 2');
    expect(f.card()).toMatchObject({ status: 'ready', rev: 2 });
    expect(f.card().message).toBeUndefined();

    await h.call(a, 'show', { component: 'stats', status: 'loading', props: {} });
    f.end();
    expect(f.card(1)).toMatchObject({ status: 'error', message: 'The bot finished without filling this in.' });
  });

  it('changes a card with ops and refuses a change that would not draw', async () => {
    const f = fakeCore();
    const h = createGenuiHost(f.core);
    const id = idIn((await h.call(a, 'show', { component: 'timeline', props: { items: [{ id: 'a', title: 'Book' }, { id: 'b', title: 'Pay' }] } })).text);
    await h.call(a, 'update', { id, ops: [{ op: 'set', path: '/items/@a/status', value: 'done' }] });
    expect((f.card().props.items as { status: string }[])[0]!.status).toBe('done');
    const bad = await h.call(a, 'update', { id, ops: [{ op: 'set', path: '/items/@a/status', value: 'maybe' }] });
    expect(bad.isError).toBe(true);
    expect(f.card().rev).toBe(2);
    expect((await h.call(a, 'update', { id: 'cmp_none', props: {} })).isError).toBe(true);
  });

  it('shares the card: the user ticks, the bot reads it and hears of it once', async () => {
    const f = fakeCore();
    const h = createGenuiHost(f.core);
    const id = idIn((await h.call(a, 'show', { component: 'tasks', props: { title: 'Groceries', items: [{ id: 'milk', text: 'Milk' }] } })).text);
    f.end();
    await h.event({ threadId: 't1', messageId: 'm1', componentId: id, event: { type: 'toggle', item: 'milk', done: true } }, 'desktop');
    await h.event({ threadId: 't1', messageId: 'm1', componentId: id, event: { type: 'add', text: 'Eggs' } }, 'mobile');
    expect(f.card().rev).toBe(3);
    expect(f.card().text).toContain('- [x] Milk');
    const read = await h.call(a, 'read', { id });
    expect(read.text).toContain('"done":true');
    expect(read.text).toContain('Eggs');
    const note = h.takeNote('t1');
    expect(note).toContain('ticked “Milk”; added “Eggs”');
    expect(h.takeNote('t1')).toBeUndefined();
    await expect(h.event({ threadId: 't1', messageId: 'm1', componentId: id, event: { type: 'toggle', item: 'ghost', done: true } }, 'desktop')).rejects.toThrow('No item');
  });

  it('sends a button press to the bot as the user\'s message, and keeps the pick', async () => {
    const f = fakeCore();
    const h = createGenuiHost(f.core);
    const id = idIn((await h.call(a, 'show', { component: 'cards', props: { title: 'Hotels', items: [{ id: 'h1', title: 'Hilton', actions: [{ id: 'book', label: 'Book' }] }] } })).text);
    await h.event({ threadId: 't1', messageId: 'm1', componentId: id, event: { type: 'action', action: 'book', item: 'h1' } }, 'mobile');
    expect(f.sent).toEqual([{ text: 'Book · Hilton', via: 'mobile', preface: expect.stringContaining('“Hotels” card') }]);
    expect(f.card().picks).toEqual([{ action: 'book', item: 'h1', at: expect.any(Number) }]);
  });

  it('builds images in: a local one from home or temp, a web one fetched; others dropped', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'genui-'));
    const png = join(dir, 'a.png');
    writeFileSync(png, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const fetched: string[] = [];
    const f = fakeCore({ fetch: (async (u: string) => { fetched.push(u); return new Response(new Uint8Array([1, 2]), { headers: { 'content-type': 'image/jpeg' } }); }) as unknown as typeof fetch });
    const h = createGenuiHost(f.core);
    await h.call(a, 'show', { component: 'cards', props: { items: [{ title: 'L', image: png }, { title: 'W', image: 'https://x.sa/p.jpg' }, { title: 'X', image: '/etc/passwd' }] } });
    const items = f.card().props.items as { image?: string }[];
    expect(items[0]!.image).toBe('data:image/png;base64,iVBORw==');
    expect(items[1]!.image).toBe('data:image/jpeg;base64,AQI=');
    expect(items[2]!.image).toBeUndefined();
    expect(fetched).toEqual(['https://x.sa/p.jpg']);
  });

  // item 75: a match's badges are built in like a card's pictures, and a real one still passes the window's check
  it('builds a match\'s badges in, drops one that is no picture, and the card still checks', async () => {
    const big = new Uint8Array(40_000).fill(7);
    const f = fakeCore({ fetch: (async (u: string) => (u.endsWith('.png') ? new Response(big, { headers: { 'content-type': 'image/png' } }) : new Response('<html>', { headers: { 'content-type': 'text/html' } }))) as unknown as typeof fetch });
    const h = createGenuiHost(f.core);
    const r = await h.call(a, 'show', { component: 'match', props: { home: { name: 'Falcons', logo: 'https://x.sa/falcons.png', score: 2 }, away: { name: 'Palms', logo: 'https://x.sa/palms', score: 2 } } });
    expect(r.isError).toBeUndefined();
    const p = f.card().props as { home: { logo?: string }; away: { logo?: string; name: string } };
    expect(p.home.logo).toMatch(/^data:image\/png;base64,/);
    expect(p.home.logo!.length).toBeGreaterThan(2048);
    expect(p.away).toEqual({ name: 'Palms', score: 2 });
    expect(checkProps('match', f.card().props).ok).toBe(true);
    expect(f.card().text).toContain('**Falcons 2 – 2 Palms**');
  });

  it('lists the bot\'s cards in its chat', async () => {
    const f = fakeCore();
    const h = createGenuiHost(f.core);
    expect((await h.call(a, 'read', {})).text).toBe('You have shown no cards in this chat.');
    await h.call(a, 'show', { component: 'stats', props: { title: 'Sales', items: [{ label: 'Today', value: 12 }] } });
    expect((await h.call(a, 'read', {})).text).toMatch(/cmp_\w+ \(stats, “Sales”, ready, rev 1\)/);
  });
});

// keep Part referenced: the fake core's parts are the protocol's
export type _P = Part;

describe('an app made in Jadawel', () => {
  const app = { name: 'فواتير', url: 'https://app.jadawl.site/page/7' };
  it('is one card a reply, kept as the app is now', () => {
    const f = fakeCore();
    const h = createGenuiHost(f.core);
    expect(h.showApp(a, { ...app, approval: true })).toBe(true);
    expect(f.card()).toMatchObject({ kind: 'app', rev: 1, props: { ...app, approval: true } });
    expect(h.showApp(a, { ...app, name: 'فواتير المتجر' })).toBe(true);
    expect(f.messages[0]!.parts).toHaveLength(1);
    expect(f.card()).toMatchObject({ rev: 2, props: { name: 'فواتير المتجر' } });
    expect(h.showApp(a, { name: 'x', url: 'https://app.jadawl.site/page/8' })).toBe(true);
    expect(f.messages[0]!.parts).toHaveLength(2);
  });
  it('opens nothing but a page of Jadawel, and no bot can make one itself', async () => {
    const f = fakeCore();
    const h = createGenuiHost(f.core);
    for (const url of ['https://evil.example/page/7', 'https://app.jadawl.site.evil.example/page/7', 'https://app.jadawl.site/settings', 'javascript:alert(1)']) expect(h.showApp(a, { ...app, url }), url).toBe(false);
    expect((await h.call(a, 'show', { component: 'app', props: app })).isError).toBe(true);
    expect(f.messages[0]!.parts).toHaveLength(0);
  });
});
