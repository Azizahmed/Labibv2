/**
 * Visual replies: a bot's `show_page` keeps its HTML (local images built in) as a `page` part, and the gateway serves it
 * to the chat's frame only with that page's own viewing key, themed and walled off from the network.
 * LABIB: and which of them Pages lists: the ones the person asked for, added or shared (feedback 2026-12-28 #5).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import type { Bot, FileAttachment, Thread } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import { buildHandlers, checkRole, type CallCtx } from '../handlers';
import { pageDocument } from '../pageDocument';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';

let core: Core;
let runtime: FakeRuntime;
let root: string;
let bot: Bot;
let thread: Thread;
let base: string;

beforeAll(async () => {
  // under the home folder: pages build in images from there or the temp folder only
  root = mkdtempSync(join(homedir(), '.appubot-pages-test-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, quiet: true,
  });
  await core.start();
  bot = core.services.bots.create({ name: 'Painter', providerId: 'claude-code' } as Parameters<typeof core.services.bots.create>[0]);
  thread = core.services.threads.chatFor(bot.id);
  base = `http://127.0.0.1:${core.gateway.port}`;
});

afterAll(async () => {
  await core.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('pageDocument', () => {
  it('puts the theme and the bootstrap first in the head, or wraps a fragment', () => {
    const full = pageDocument('<html><head><title>x</title></head><body>hi</body></html>', { id: 'p1', theme: 'light' });
    expect(full.indexOf('--fg:#1c1c1c')).toBeLessThan(full.indexOf('<title>'));
    expect(full).toContain('"p1"');
    const bare = pageDocument('<div>chart</div>', { id: 'p2', theme: 'dark' });
    expect(bare.startsWith('<!doctype html><html><head>')).toBe(true);
    expect(bare).toContain('<body><div>chart</div></body>');
  });

  it('gives the page the app’s look before its own styles, and lays its own outer card flat', () => {
    const doc = pageDocument('<html><head><style>h1{color:red}</style></head><body><div class="card">x</div></body></html>', { id: 'p3', theme: 'dark' });
    // the defaults come first, so what the page styles itself wins
    expect(doc.indexOf('h1{font-size:18px;}')).toBeGreaterThan(0);
    expect(doc.indexOf('h1{font-size:18px;}')).toBeLessThan(doc.indexOf('h1{color:red}'));
    expect(doc).toContain('--surface-2:');
    expect(doc).toContain('--radius:12px');
    // the step that takes a card the page draws round itself away (the chat's own card is the only one)
    expect(doc).toContain('data-appubot-flat');
    // no face of the app's own unless one is given: the system's
    expect(doc).not.toContain('@font-face');
    expect(doc).toContain('--font:-apple-system');
  });

  it('makes a preview that holds still only where asked', () => {
    const live = pageDocument('<p>hi</p>', { id: 'p6', theme: 'dark' });
    const still = pageDocument('<p>hi</p>', { id: 'p6', theme: 'dark', still: true });
    expect(live).toContain('if (false) {');
    expect(still).toContain('if (true) {');
    expect(still).toContain('animation-play-state:paused');
  });

  it('carries the app’s face inside the document when given one, and nothing that isn’t a font', () => {
    const doc = pageDocument('<p>hi</p>', { id: 'p4', theme: 'light', font: { family: 'Geist Variable', woff2: 'd09GMgABAAAA' } });
    expect(doc).toContain('@font-face{font-family:"Geist Variable"');
    expect(doc).toContain('src:url(data:font/woff2;base64,d09GMgABAAAA)');
    expect(doc).toContain('--font:"Geist Variable",-apple-system');
    for (const font of [{ family: 'Geist Variable', woff2: 'x");}body{display:none' }, { family: 'a";}*{color:red', woff2: 'd09G' }]) {
      const bad = pageDocument('<p>hi</p>', { id: 'p5', theme: 'light', font });
      expect(bad).not.toContain('@font-face');
      expect(bad).not.toContain('display:none');
      expect(bad).not.toContain('color:red');
    }
  });
});

describe('show_page', () => {
  it('keeps the page as a part, with local images built in', async () => {
    // LABIB: in the bot's own folder: a picture from another folder of the home is left out (labib/packages/file-access)
    const img = join(bot.workspace, 'dot.png');
    writeFileSync(img, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
    const res = await core.services.agentBridge.showPage({ threadId: thread.id, botId: bot.id }, 'Spending by month', `<img src="${img}"><img src="/etc/hosts">`);
    expect(res.ok).toBe(true);
    const msgs = core.services.threads.messages(thread.id, { limit: 10 });
    const part = msgs.flatMap((m) => m.parts).find((p) => p.type === 'page');
    expect(part?.type === 'page' && part.title).toBe('Spending by month');
    const file = part?.type === 'page' ? part.file : undefined;
    expect(file?.name).toBe('spending-by-month.html');

    const { path } = core.services.files.pageView(file!.id);
    const page = await fetch(base + path + '&theme=light');
    expect(page.status).toBe(200);
    expect(page.headers.get('content-security-policy')).toContain("default-src 'none'");
    const html = await page.text();
    // the home folder's image is built in; one outside home and temp stays a path (and can't load)
    expect(html).toContain('src="data:image/png;base64,');
    expect(html).toContain('src="/etc/hosts"');
    expect(html).toContain('--fg:#1c1c1c');

    // another key, or none, opens nothing
    expect((await fetch(`${base}/pages/${file!.id}?v=nope`)).status).toBe(404);
    expect((await fetch(`${base}/pages/${file!.id}`)).status).toBe(404);
  });
});

// LABIB: feedback 2026-12-28 #5: Pages holds only the pages the person asked for, like Claude's artifacts
describe('what Pages lists', () => {
  const show = (title: string, asked?: boolean, threadId = thread.id) => core.services.agentBridge.showPage({ threadId, botId: bot.id }, title, `<p>${title}</p>`, asked);
  const listed = (): string[] => core.services.files.list({ pages: true, limit: 5000 }).map((f) => f.id);
  const owner = { role: 'owner', deviceId: 'mac', via: 'desktop' } as unknown as CallCtx;
  const call = () => buildHandlers(core.ctx);
  /** a page as its chat's card reads it */
  const card = async (id: string): Promise<FileAttachment | undefined> => {
    const { messages } = await call()['threads.history']({ id: thread.id, limit: 500 } as never, owner);
    return messages.flatMap((m) => m.parts).flatMap((p) => (p.type === 'page' && p.file.id === id ? [p.file] : []))[0];
  };

  it('is a page the person asked for; a visual answer, or one that says nothing, stays in its chat and in Files', async () => {
    const asked = await show('School trip site', true);
    const answer = await show('Rent by month', false);
    const silent = await show('Fuel by month');
    expect([asked.inPages, answer.inPages, silent.inPages]).toEqual([true, false, false]);
    expect(listed()).toContain(asked.id);
    expect(listed()).not.toContain(answer.id);
    expect(listed()).not.toContain(silent.id);
    const files = core.services.files.list({ threadId: thread.id, limit: 5000 }).map((f) => f.id);
    expect(files).toEqual(expect.arrayContaining([asked.id, answer.id, silent.id]));
    expect((await card(asked.id!))?.inPages).toBe(true);
    expect((await card(answer.id!))?.inPages).toBe(false);
  });

  it('always has a page built for a message from Pages, whatever the agent says, one steered into that turn too', async () => {
    runtime.steering = true;
    runtime.steerThenStep = true;
    core.services.chat.send({ threadId: thread.id, text: 'something slow', attachments: [], images: [], pages: {} });
    await vi.waitFor(() => expect(runtime.prompts.some((p) => JSON.stringify(p.blocks).includes('wants a page built'))).toBe(true));
    expect((await show('From Pages', false)).inPages).toBe(true);
    core.services.chat.send({ threadId: thread.id, text: 'and make it blue', attachments: [], images: [] });
    await vi.waitFor(() => expect(runtime.steered.length).toBeGreaterThan(0));
    if (core.services.chat.isBusy(thread.id)) expect(core.services.chat.fromPages(thread.id)).toBe(true);
    await core.services.chat.cancel(thread.id);
    await vi.waitFor(() => expect(core.services.chat.isBusy(thread.id)).toBe(false));
    // the turn over, a page is an answer again
    expect((await show('After Pages')).inPages).toBe(false);
  });

  it('keeps a page’s place when it is built again under its title in the same chat, and only there', async () => {
    const v1 = await show('Budget', true);
    const v2 = await show('budget ', false);
    expect(v2.inPages).toBe(true);
    expect(listed()).toContain(v2.id);
    expect(listed()).not.toContain(v1.id);
    const other = core.services.threads.create({ botId: bot.id });
    expect((await show('Budget', false, other.id)).inPages).toBe(false);
    // a visual answer the person then asks to have as a page
    await show('Weather', false);
    expect((await show('Weather', true)).inPages).toBe(true);
  });

  it('adds a visual answer and takes a page out by hand, with its earlier versions; nothing is deleted, and it can come back', async () => {
    const events: FileAttachment[] = [];
    const off = core.ctx.bus.on((e) => { if (e.event === 'file.updated') events.push(e.payload as FileAttachment); });
    const answer = await show('Water by month', false);
    const added = await call()['files.setInPages']({ id: answer.id!, inPages: true }, owner);
    expect(added).toMatchObject({ id: answer.id, inPages: true, threadId: thread.id });
    expect(listed()).toContain(answer.id);
    expect((await card(answer.id!))?.inPages).toBe(true);
    expect(events.at(-1)).toMatchObject({ id: answer.id, inPages: true, threadId: thread.id });

    const again = await show('Water by month', false);
    await call()['files.setInPages']({ id: again.id!, inPages: false }, owner);
    expect(listed()).not.toContain(again.id);
    expect(listed()).not.toContain(answer.id);
    expect((await card(again.id!))?.inPages).toBe(false);
    expect(core.services.files.pageView(again.id!).path).toContain(again.id);
    // it stays out when the agent builds it again, and comes back when the person says so
    const third = await show('Water by month', true);
    expect(third.inPages).toBe(false);
    await call()['files.setInPages']({ id: third.id!, inPages: true }, owner);
    expect(listed()).toContain(third.id);
    off();
  });

  it('takes only a page an agent showed, from the person’s own devices', async () => {
    const upload = core.services.files.upload(new TextEncoder().encode('<p>mine</p>'), 'mine.html', 'text/html', thread.id);
    expect(() => core.services.files.setInPages(upload.id, true)).toThrow('Page not found');
    expect(() => core.services.files.setInPages('file_nope', true)).toThrow('Page not found');
    for (const role of ['agent', 'limited'] as const) expect(() => checkRole('files.setInPages', { id: upload.id, inPages: true }, { role } as CallCtx), role).toThrow(/not allowed/);
    expect(() => checkRole('files.setInPages', { id: upload.id, inPages: true }, { role: 'full' } as CallCtx)).not.toThrow();
  });

  it('keeps, of the pages from before the mark, those shared by link or made in a chat Pages started', async () => {
    const files = core.services.files;
    const started = core.services.threads.create({ botId: bot.id, title: 'صفحة جديدة' });
    const echoed = core.services.threads.create({ botId: bot.id, title: '[Labib: the user wrote the message below in Pages and wants a page built.' });
    const old = {
      shared: await show('Old shared'), plain: await show('Old plain'),
      started: await show('Old from Pages', false, started.id), echoed: await show('Old echoed', false, echoed.id),
    };
    const out = await show('Old but taken out');
    files.setInPages(out.id!, false);
    const ids = new Set(Object.values(old).map((r) => r.id));
    // as an older version wrote them: no mark
    core.ctx.store.files.update((l) => l.map(({ pages, ...f }) => (ids.has(f.id) || !pages ? f : { ...f, pages })));
    expect(listed()).not.toContain(old.shared.id);
    files.keepOldPages([old.shared.id!, out.id!]);
    expect(listed()).toEqual(expect.arrayContaining([old.shared.id, old.started.id, old.echoed.id]));
    expect(listed()).not.toContain(old.plain.id);
    expect(listed()).not.toContain(out.id);
    // still there, without a mark, so the other computer's evidence can still count
    expect(files.getRecord(old.plain.id!)).toMatchObject({ mimeType: 'text/html' });
    expect(files.getRecord(old.plain.id!)?.pages).toBeUndefined();
  });
});
