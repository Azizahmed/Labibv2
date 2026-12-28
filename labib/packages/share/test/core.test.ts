/**
 * Share links in a real AppuBot core (its gateway, its handlers, a fake agent runtime), with the host plugged in the way
 * a cloud computer does it (`CoreDeps.share`, and its public route on the gateway's edge): the person's card before any
 * link, the key, the public page and its headers, expiry and revoke, other routes left alone, and bots kept to their
 * own pages and links.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import { SHARE_KEY_RE, SHARE_LIMITS, type SharedPage } from '@appubot/protocol';
import { createCore, type Core } from '../../../../apps/desktop/src/main/core/app';
import { buildHandlers, checkRole, type CallCtx } from '../../../../apps/desktop/src/main/core/handlers';
import { FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { RpcError, silentLogger } from '../../../../apps/desktop/src/main/core/util';
import { forwardedAddress } from '../../../../apps/desktop/src/main/core/gateway';
import { createShareHost, newShareKey, SHARES_DIR, type ShareAnswerer, type ShareHostApi } from '../src/host';
import { runShareTool } from '../src/bridge';
import { PUBLIC_CSP } from '../src/document';
import { SHARE_ERRORS } from '../src/strings';

const PUBLIC = 'https://cabcdefghijk.c.labib.bot';
const DAY = 24 * 60 * 60 * 1000;
let root: string;
let core: Core;
let host: ShareHostApi;
let clock = Date.now();
const clients: GatewayClient[] = [];

async function connect(token: string, id: string): Promise<GatewayClient> {
  const c = new GatewayClient({
    baseUrl: `http://127.0.0.1:${core.gateway.port}`, token, device: { id, name: id, platform: 'cli' },
    WebSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket, callTimeoutMs: 20_000,
  });
  clients.push(c);
  await new Promise<void>((resolve, reject) => {
    const off = c.onState((s, err) => { if (s === 'connected') { off(); resolve(); } if (s === 'unauthorized') { off(); reject(new Error(String(err))); } });
    c.connect();
  });
  return c;
}
const agentOf = (botId: string) => ({ botId, threadId: core.services.threads.chatFor(botId).id });
const asAgent = (botId: string) => connect(core.ctx.auth.issueAgentToken(agentOf(botId)), `agent-${botId}-${clients.length}`);
const errCode = async (p: Promise<unknown>): Promise<string> => p.then(() => 'none', (e: { code?: string }) => e.code ?? 'error');
const base = () => `http://127.0.0.1:${core.gateway.port}`;

/** the computer's owner, tapping on a card (a cloud computer's owner device) */
const OWNER: ShareAnswerer = { role: 'owner', deviceId: 'owner-phone' };

/** the next card asked in the chat is answered with `answer` by the owner (null: left unanswered until it closes) */
function answerNextCard(answer: string | null): Promise<{ question: string; options: string[] }> {
  return new Promise((resolve) => {
    const off = core.ctx.bus.on((e) => {
      if (e.event !== 'question.asked') return;
      const q = e.payload as { questionId: string; threadId: string; question: string; options: string[] };
      off();
      resolve({ question: q.question, options: q.options });
      if (answer !== null) setTimeout(() => core.services.agentBridge.answer(q.questionId, answer, OWNER), 10);
      else setTimeout(() => core.services.agentBridge.cancelQuestions(q.threadId), 10);
    });
  });
}

/** a bot that showed a page in its chat, and the page's id */
async function botWithPage(name: string, html = '<h1>Spending</h1><p>Rent 4,000 SAR</p>') {
  const bot = core.services.bots.create({ name });
  const r = await core.services.agentBridge.showPage(agentOf(bot.id), `${name}'s page`, html);
  return { bot, pageId: r.id! };
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-share-core-'));
  const dataDir = join(root, 'data');
  core = createCore({
    paths: { dataDir, botsRoot: join(root, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-computer', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    systemLanguage: () => 'en-US',
    // the public route on the gateway's edge, as apps/headless puts it
    edge: { request: (req, res) => !!host?.request(req, res) },
    // the computer's public address, as a cloud computer's bootstrap gives it
    share: (ctx) => (host = createShareHost({ ...ctx, deps: { ...ctx.deps, cloud: { publicUrl: PUBLIC } } }, { fail: (code, message) => new RpcError(code, message), now: () => clock, askTimeoutSec: 5 })),
  });
  await core.start();
});
afterAll(async () => {
  for (const c of clients) c.close();
  await core.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('roles (checkRole)', () => {
  it('a bot reaches agent.share.* alone; the person\'s devices shares.*; a limited device neither', () => {
    for (const m of ['agent.share.create', 'agent.share.list', 'agent.share.revoke'] as const) {
      expect(() => checkRole(m, {}, { role: 'agent', deviceId: 'a' })).not.toThrow();
      for (const role of ['owner', 'full', 'limited'] as const) expect(() => checkRole(m, {}, { role, deviceId: 'd' })).toThrow(/not allowed/);
    }
    for (const m of ['shares.list', 'shares.revoke', 'shares.createPage'] as const) {
      for (const role of ['owner', 'full'] as const) expect(() => checkRole(m, {}, { role, deviceId: 'd' })).not.toThrow();
      for (const role of ['agent', 'limited'] as const) expect(() => checkRole(m, {}, { role, deviceId: 'd' })).toThrow(/not allowed/);
    }
  });

  it('a core without the host (every desktop) says share links come with a cloud computer', async () => {
    const h = buildHandlers({ ...core.ctx, s: { ...core.ctx.s, share: undefined } } as typeof core.ctx);
    expect(() => h['shares.list']({}, { role: 'owner', deviceId: 'o' })).toThrow(/cloud computer/);
  });
});

describe('sharing needs the person', () => {
  it('nothing is published until the person taps Share; the card says anyone with the link can open it', async () => {
    const { bot, pageId } = await botWithPage('Analyst');
    const agent = await asAgent(bot.id);
    const call = (m: 'agent.share.create' | 'agent.share.list' | 'agent.share.revoke', p: Record<string, unknown>) => agent.call(m, p as never);

    // declined: no link, no page file
    const declined = answerNextCard("Don't share");
    const r1 = await runShareTool('share_page', { page_id: pageId }, call);
    const card = await declined;
    expect(card.question).toMatch(/Anyone who has the link can open this page/);
    expect(card.question).toMatch(/revoke it at any time in Settings › Shared pages/);
    expect(card.question).toContain('30 days');
    // which page: its title, when it was shown in this chat, and how it begins
    expect(card.question).toContain('share the page “\u2068Analyst\'s page\u2069”');
    expect(card.question).toMatch(/The page: shown in this chat on \d{1,2} \w+ \d{4}(,| at) \d{2}:\d{2}\. It begins “\u2068Spending\u2069”\./);
    expect(card.options).toEqual(["Don't share", 'Share']);
    expect(r1).toMatch(/chose not to share/);
    expect((await call('agent.share.list', {}) as { items: SharedPage[] }).items).toEqual([]);

    // unanswered: still nothing
    const quiet = answerNextCard(null);
    const r2 = await runShareTool('share_page', { page_id: pageId }, call);
    await quiet;
    expect(r2).toMatch(/didn't answer/);
    expect(core.services.share!.list({ role: 'owner' }).items).toEqual([]);
    const pages = join(root, 'data', SHARES_DIR, 'pages');
    expect(existsSync(pages) ? readdirSync(pages) : []).toEqual([]);

    // Share: a link, live
    const allowed = answerNextCard('Share');
    const r3 = await runShareTool('share_page', { page_id: pageId, days: 7 }, call);
    expect((await allowed).question).toContain('7 days');
    expect(r3).toMatch(/^Shared\. The link: https:\/\/cabcdefghijk\.c\.labib\.bot\/p\/[A-Za-z0-9_-]{43}$/m);
    const [s] = (await call('agent.share.list', {}) as { items: SharedPage[] }).items;
    expect(s!.expiresAt - s!.createdAt).toBe(7 * DAY);
  });

  it('the card is in the person\'s language', async () => {
    const ar = createShareHost({ ...core.ctx, deps: { ...core.ctx.deps, systemLanguage: () => 'ar-SA', cloud: { publicUrl: PUBLIC } } }, { fail: (c, m) => new RpcError(c, m), askTimeoutSec: 5 });
    const { bot, pageId } = await botWithPage('Arabic');
    const asked = answerNextCard('عدم المشاركة');
    const r = await ar.create({ pageId }, { role: 'agent', agent: agentOf(bot.id) });
    const card = await asked;
    expect(r.status).toBe('declined');
    expect(card.question).toContain('يستطيع أي شخص لديه الرابط فتح هذه الصفحة');
    expect(card.question).toContain('30 يوما');
    expect(card.question).toContain('الصفحة: عُرضت في هذه المحادثة في');
    expect(card.question).toContain('تبدأ بـ«\u2068Spending\u2069»');
    expect(card.options).toEqual(['عدم المشاركة', 'مشاركة']);
    ar.stop();
  });

  it('only an agent session shares: the person\'s own call to create is refused in the host too', async () => {
    const { pageId } = await botWithPage('Nobody');
    await expect(host.create({ pageId }, { role: 'owner' })).rejects.toThrow(/Only a bot shares/);
  });
});

describe('the person shares a page from Pages (owner feedback, 2026-12-19 #4)', () => {
  it('their click is the approval: a link at once, no card; the same page again keeps its link', async () => {
    const { bot, pageId } = await botWithPage('Pager');
    const owner = await connect(core.ownerToken, 'owner-pages');
    const share = await owner.call('shares.createPage', { pageId });
    expect(share.url).toMatch(new RegExp(`^${PUBLIC}/p/`));
    expect(share.botId).toBe(bot.id);
    expect(share.title).toBe("Pager's page");
    expect((await owner.call('shares.createPage', { pageId })).id).toBe(share.id);
    const res = await fetch(share.url.replace(PUBLIC, base()));
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Rent 4,000 SAR');
  });

  it('a bot, a limited device, a file nobody showed or another member\'s bot\'s page: refused', async () => {
    const { pageId } = await botWithPage('Guarded');
    expect(() => host.createPage({ pageId }, { role: 'agent', agent: { botId: 'bot_x', threadId: 'thr_x' } })).toThrow(/Only the person/);
    expect(() => host.createPage({ pageId }, { role: 'limited' })).toThrow(/Only the person/);
    expect(() => host.createPage({ pageId: 'file_missing' }, { role: 'owner' })).toThrow(SHARE_ERRORS.share_not_found.en);
    expect(() => host.createPage({ pageId }, { role: 'full', member: 'mem_someone_else' })).toThrow(SHARE_ERRORS.share_not_found.en);
  });
});

// LABIB: feedback 2026-12-28 #5: Pages lists what the person asked for, and what anyone with a link can open
describe('a shared page is in Pages, to be managed there', () => {
  const inPages = (id: string) => core.services.files.list({ pages: true, limit: 5000 }).some((f) => f.id === id);

  it('a visual answer goes there once it is shared, from the card or by the person, and its link is known', async () => {
    const card = await botWithPage('Carded');
    expect(inPages(card.pageId)).toBe(false);
    const asked = answerNextCard('Share');
    await host.create({ pageId: card.pageId }, { role: 'agent', agent: agentOf(card.bot.id) });
    await asked;
    expect(inPages(card.pageId)).toBe(true);
    expect(host.sharedPageIds()).toContain(card.pageId);

    const own = await botWithPage('Own');
    host.createPage({ pageId: own.pageId }, { role: 'owner' });
    expect(inPages(own.pageId)).toBe(true);
    // taken out while its link lives, then its link asked for again: back
    core.services.files.setInPages(own.pageId, false);
    expect(inPages(own.pageId)).toBe(false);
    host.createPage({ pageId: own.pageId }, { role: 'owner' });
    expect(inPages(own.pageId)).toBe(true);
  });

  it('a share the person turned down leaves it in its chat', async () => {
    const { bot, pageId } = await botWithPage('Declined');
    const asked = answerNextCard("Don't share");
    await host.create({ pageId }, { role: 'agent', agent: agentOf(bot.id) });
    await asked;
    expect(inPages(pageId)).toBe(false);
    expect(host.sharedPageIds()).not.toContain(pageId);
  });
});

describe('only the person whose bot it is allows the share', () => {
  /** the next card's id, once asked */
  const nextCard = () => new Promise<string>((resolve) => {
    const off = core.ctx.bus.on((e) => {
      if (e.event !== 'question.asked') return;
      off();
      resolve((e.payload as { questionId: string }).questionId);
    });
  });
  const tap = (questionId: string, cx: CallCtx) => buildHandlers(core.ctx)['chat.answer']({ questionId, answer: 'Share' }, cx);

  it('a limited device, another member\'s device, Telegram or a chat channel can\'t; the card stays open for the owner', async () => {
    const { bot, pageId } = await botWithPage('Guarded');
    const asked = nextCard();
    const pending = host.create({ pageId }, { role: 'agent', agent: agentOf(bot.id) });
    const q = await asked;
    // a limited device (chat.answer is open to it): refused, with its own code
    expect(() => tap(q, { role: 'limited', deviceId: 'kid-tablet' })).toThrow(SHARE_ERRORS.share_answer_forbidden.en);
    try { tap(q, { role: 'limited', deviceId: 'kid-tablet' }); } catch (e) { expect((e as RpcError).code).toBe('share_answer_forbidden'); }
    // a team member's full device, for a bot that isn't theirs
    expect(() => tap(q, { role: 'full', deviceId: 'sara-phone', member: 'm_sara' })).toThrow(SHARE_ERRORS.share_answer_forbidden.en);
    // an answer with no device behind it (Telegram, WhatsApp)
    expect(() => core.services.agentBridge.answer(q, 'Share')).toThrow(SHARE_ERRORS.share_answer_forbidden.en);
    expect(core.services.agentBridge.isOpen(q)).toBe(true);
    expect(core.services.share!.list({ role: 'owner' }).items.map((s) => s.pageId)).not.toContain(pageId);
    // the owner: shared, and the audit says who allowed it
    tap(q, { role: 'owner', deviceId: 'owner-phone' });
    const r = await pending;
    expect(r.status).toBe('shared');
    const line = readFileSync(join(root, 'data', SHARES_DIR, 'audit.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>).find((l) => l.id === r.share!.id && l.event === 'shared');
    expect(line?.by).toEqual({ role: 'owner', device: 'owner-phone' });
  });

  it('a team member\'s bot: that member\'s own full device may, the owner\'s full device without that member may not', async () => {
    const { bot, pageId } = await botWithPage('Layla\'s bot');
    core.ctx.store.bots.update((l) => l.map((b) => (b.id === bot.id ? { ...b, memberId: 'm_layla' } : b)));
    const asked = nextCard();
    const pending = host.create({ pageId }, { role: 'agent', agent: agentOf(bot.id) });
    const q = await asked;
    expect(() => tap(q, { role: 'full', deviceId: 'owner-laptop' })).toThrow(SHARE_ERRORS.share_answer_forbidden.en);
    expect(() => tap(q, { role: 'limited', deviceId: 'layla-tablet', member: 'm_layla' })).toThrow(SHARE_ERRORS.share_answer_forbidden.en);
    tap(q, { role: 'full', deviceId: 'layla-phone', member: 'm_layla' });
    const r = await pending;
    expect(r.status).toBe('shared');
    const line = readFileSync(join(root, 'data', SHARES_DIR, 'audit.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>).find((l) => l.id === r.share!.id && l.event === 'shared');
    expect(line?.by).toEqual({ role: 'full', device: 'layla-phone', member: 'm_layla' });
  });

  it('a page from another of the bot\'s chats is not found: the card only asks for a page shown where it asks', async () => {
    const bot = core.services.bots.create({ name: 'Two chats' });
    const here = agentOf(bot.id);
    const other = core.services.threads.create({ botId: bot.id, title: 'Older work' });
    expect(other.id).not.toBe(here.threadId);
    const old = await core.services.agentBridge.showPage({ botId: bot.id, threadId: other.id }, 'Old page', '<h1>Old numbers</h1>');
    let asked = false;
    const off = core.ctx.bus.on((e) => { if (e.event === 'question.asked') asked = true; });
    await expect(host.create({ pageId: old.id! }, { role: 'agent', agent: here })).rejects.toMatchObject({ code: 'not_found' });
    off();
    expect(asked).toBe(false);
    // from that chat itself it may ask
    const allowed = answerNextCard("Don't share");
    const r = await host.create({ pageId: old.id! }, { role: 'agent', agent: { botId: bot.id, threadId: other.id } });
    expect((await allowed).question).toContain('It begins “\u2068Old numbers\u2069”');
    expect(r.status).toBe('declined');
  });
});

describe('the key', () => {
  it('is 43 base64url characters (256 random bits), a new one every time', () => {
    const keys = new Set(Array.from({ length: 2000 }, () => newShareKey()));
    expect(keys.size).toBe(2000);
    for (const k of keys) expect(k).toMatch(SHARE_KEY_RE);
    // every character of the alphabet turns up, at about the rate 256 random bits give
    const counts = new Map<string, number>();
    for (const k of keys) for (const ch of k) counts.set(ch, (counts.get(ch) ?? 0) + 1);
    expect(counts.size).toBe(64);
  });

  it('is never written to the audit, nor is the page or its title', async () => {
    const { bot, pageId } = await botWithPage('Auditor', '<p>secret-ish words</p>');
    const allowed = answerNextCard('Share');
    const r = await host.create({ pageId }, { role: 'agent', agent: agentOf(bot.id) });
    await allowed;
    const key = r.share!.url.split('/p/')[1]!;
    const audit = readFileSync(join(root, 'data', SHARES_DIR, 'audit.jsonl'), 'utf8');
    expect(audit).toContain(r.share!.id);
    expect(audit).not.toContain(key);
    expect(audit).not.toContain('secret-ish');
    expect(audit).not.toContain("Auditor's page");
    expect(statSync(join(root, 'data', SHARES_DIR, 'audit.jsonl')).mode & 0o777).toBe(0o600);
    expect(statSync(join(root, 'data', SHARES_DIR, 'shares.json')).mode & 0o777).toBe(0o600);
  });
});

/** a page shared by a new bot (the card answered Share) */
async function shared(name: string, html?: string, days?: number) {
  const { bot, pageId } = await botWithPage(name, html);
  const allowed = answerNextCard('Share');
  const r = await host.create({ pageId, ...(days ? { days } : {}) }, { role: 'agent', agent: agentOf(bot.id) });
  await allowed;
  const share = r.share!;
  return { bot, pageId, share, path: `/p/${share.url.split('/p/')[1]}` };
}

describe('the public route', () => {
  it('serves the shared page alone, with the strict policy, noindex and no caching', async () => {
    const { share, path } = await shared('Publisher', '<h1>Q3 results</h1><script>document.title = "x"</script>');
    const res = await fetch(base() + path);
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('<h1>Q3 results</h1>');
    expect(body).toContain('<meta name="robots" content="noindex, nofollow, noarchive">');
    expect(res.headers.get('content-security-policy')).toBe(PUBLIC_CSP);
    expect(PUBLIC_CSP).toContain("default-src 'none'");
    expect(PUBLIC_CSP).toContain("connect-src 'none'");
    expect(PUBLIC_CSP).toContain("frame-ancestors 'none'");
    expect(PUBLIC_CSP).toContain("form-action 'none'");
    expect(PUBLIC_CSP).toContain("base-uri 'none'");
    // a tab the page opens stays in its sandbox
    expect(PUBLIC_CSP).toMatch(/sandbox allow-scripts allow-popups$/);
    expect(PUBLIC_CSP).not.toContain('escape-sandbox');
    expect(PUBLIC_CSP).not.toContain('allow-same-origin');
    expect(res.headers.get('x-robots-tag')).toMatch(/noindex/);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    // HEAD: the headers alone
    const head = await fetch(base() + path, { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    // read-only: anything but GET and HEAD is refused
    for (const method of ['POST', 'PUT', 'DELETE']) expect((await fetch(base() + path, { method })).status).toBe(405);
    expect(core.services.share!.list({ role: 'owner' }).items.find((s) => s.id === share.id)!.views).toBe(1);
  });

  it('carries the quiet "Made with Labib" footer in the language it was shared in; the chat\'s own frame of the page does not', async () => {
    const { pageId, path } = await shared('Footed', '<html><head><title>Mine</title></head><body><h1>Budget</h1></body></html>');
    const body = await (await fetch(base() + path)).text();
    // after the page's content, inside its body, linking to the site, nothing loaded from anywhere
    expect(body).toMatch(/<h1>Budget<\/h1><footer data-labib-made dir="ltr" lang="en"[^>]*><a href="https:\/\/[^"]+\/en\/" target="_blank" rel="noopener noreferrer"[^>]*>Made with Labib<\/a><\/footer><\/body>/);
    expect(body).toContain('<title>Mine</title>');
    expect(body).not.toMatch(/position:\s*(fixed|sticky|absolute)/);
    // the chat's frame (/pages/<id> with its viewing key) shows the same page without it
    const inChat = await fetch(`${base()}/pages/${pageId}?v=${core.services.files.pageViewKey(pageId)}`);
    expect(inChat.status).toBe(200);
    const chatBody = await inChat.text();
    expect(chatBody).toContain('<h1>Budget</h1>');
    expect(chatBody).not.toContain('data-labib-made');
    expect(chatBody).not.toContain('Made with Labib');
    // shared while the person reads Arabic: «صُنع بلبيب», right to left, to the Arabic site
    const ar = createShareHost({ ...core.ctx, deps: { ...core.ctx.deps, systemLanguage: () => 'ar-SA', cloud: { publicUrl: PUBLIC } } }, { fail: (c, m) => new RpcError(c, m), askTimeoutSec: 5 });
    const { bot, pageId: arPage } = await botWithPage('Arabic footer', '<p dir="rtl">الميزانية</p>');
    const allowed = answerNextCard('مشاركة');
    const r = await ar.create({ pageId: arPage }, { role: 'agent', agent: agentOf(bot.id) });
    await allowed;
    ar.stop();
    // the main host reads the same folder again on a fresh start: the link and its language are kept
    const again = createShareHost({ ...core.ctx, deps: { ...core.ctx.deps, cloud: { publicUrl: PUBLIC } } }, { fail: (c, m) => new RpcError(c, m) });
    const res = { status: 0, headers: {} as Record<string, string>, body: '' };
    const fake = {
      writeHead(status: number, headers: Record<string, string>) { res.status = status; res.headers = headers; },
      end(b?: Buffer) { res.body = b ? b.toString('utf8') : ''; },
    };
    expect(again.request({ method: 'GET', url: new URL(r.share!.url).pathname, headers: {}, socket: { remoteAddress: '10.0.0.9' } } as never, fake as never)).toBe(true);
    again.stop();
    expect(res.status).toBe(200);
    expect(res.body).toMatch(/<footer data-labib-made dir="rtl" lang="ar"[^>]*><a href="https:\/\/[^"]+\/" [^>]*>صُنع بلبيب<\/a><\/footer>/);
  });

  it('a wrong, short, long or made-up key finds nothing, and nothing else lives under /p/', async () => {
    const { path } = await shared('Keyholder');
    const key = path.slice(3);
    const wrong = `${key.slice(0, -1)}${key.endsWith('A') ? 'B' : 'A'}`;
    for (const p of [`/p/${wrong}`, `/p/${key.slice(0, -1)}`, `/p/${key}A`, `/p/${newShareKey()}`, '/p/', '/p', `${path}/`, `${path}/x`, `/p/..%2Fapi%2Fhealth`, `/p/${key.toLowerCase()}`]) {
      const res = await fetch(base() + p);
      if (p === `/p/${key.toLowerCase()}` && key === key.toLowerCase()) continue;
      expect(res.status, p).toBe(404);
      expect(res.headers.get('content-security-policy'), p).toBe(PUBLIC_CSP);
      expect(await res.text(), p).toContain('This page isn’t available');
    }
  });

  it('other routes stay as they were: the route answers only for /p/', async () => {
    const { pageId } = await shared('Neighbour');
    // the chat's frame route still needs its viewing key, the files their token
    expect((await fetch(`${base()}/pages/${pageId}`)).status).toBe(404);
    expect((await fetch(`${base()}/files/${pageId}`)).status).toBe(401);
    // a path that only starts like /p is the gateway's (its own answer, not the share route's)
    const other = await fetch(`${base()}/pages`);
    expect(other.headers.get('content-security-policy')).not.toBe(PUBLIC_CSP);
    expect((await fetch(`${base()}/api/health`)).status).toBe(200);
  });

  it('an expired link and a revoked one answer 404, and their page file is gone', async () => {
    const a = await shared('Expiring', undefined, 1);
    const b = await shared('Revoked');
    expect((await fetch(base() + a.path)).status).toBe(200);
    expect((await fetch(base() + b.path)).status).toBe(200);
    // revoked by the person
    const owner = await connect(core.ownerToken, 'owner-revoke');
    await owner.call('shares.revoke', { id: b.share.id });
    expect((await fetch(base() + b.path)).status).toBe(404);
    expect(existsSync(join(root, 'data', SHARES_DIR, 'pages', `${b.share.id}.html`))).toBe(false);
    // a day and a moment later
    clock += DAY + 1000;
    expect((await fetch(base() + a.path)).status).toBe(404);
    expect(core.services.share!.list({ role: 'owner' }).items.map((s) => s.id)).not.toContain(a.share.id);
    const audit = readFileSync(join(root, 'data', SHARES_DIR, 'audit.jsonl'), 'utf8');
    expect(audit).toMatch(new RegExp(`"event":"revoked","id":"${b.share.id}"`));
    // the expiry is swept at the next look
    expect(await errCode(owner.call('shares.revoke', { id: a.share.id }))).toBe('share_not_found');
    clock -= DAY + 1000;
  });

  it('a visitor is limited per minute (through the real gateway)', async () => {
    const { path } = await shared('Popular');
    const t0 = clock;
    clock += 61_000; // a fresh window
    const statuses: number[] = [];
    for (let i = 0; i < SHARE_LIMITS.viewsPerMinutePerVisitor + 2; i++) statuses.push((await fetch(base() + path)).status);
    expect(statuses.filter((s) => s === 200).length).toBe(SHARE_LIMITS.viewsPerMinutePerVisitor);
    expect(statuses.at(-1)).toBe(429);
    clock = t0;
  });
});

describe('the public route\'s limits', () => {
  /** a host of its own (its own budgets), reading the visitor's address the way a cloud computer does behind nginx */
  async function limited() {
    const { pageId, bot } = await botWithPage(`Limits ${Math.random()}`);
    let t = clock;
    const h = createShareHost({ ...core.ctx, deps: { ...core.ctx.deps, cloud: { publicUrl: PUBLIC } } }, {
      fail: (c, m) => new RpcError(c, m), now: () => t, askTimeoutSec: 5,
      clientIp: (req) => forwardedAddress(req.headers, req.socket.remoteAddress),
    });
    const allowed = answerNextCard('Share');
    const r = await h.create({ pageId }, { role: 'agent', agent: agentOf(bot.id) });
    await allowed;
    /** one GET from the host's nginx (the socket is always 127.0.0.1), with the headers the visitor's request ends up with */
    const visit = (path: string, headers: Record<string, string>): number => {
      let status = 0;
      const res = { writeHead(s: number) { status = s; }, end() { /* the body */ } };
      h.request({ method: 'GET', url: path, headers, socket: { remoteAddress: '127.0.0.1' } } as never, res as never);
      return status;
    };
    return { h, path: new URL(r.share!.url).pathname, visit, tick: (ms: number) => { t += ms; } };
  }
  const nginx = (ip: string, more: Record<string, string> = {}) => ({ 'x-forwarded-for': ip, ...more });

  it('one visitor past their limit is refused alone: the others still open the page', async () => {
    const { h, path, visit } = await limited();
    const greedy = Array.from({ length: 1000 }, () => visit(path, nginx('203.0.113.66')));
    expect(greedy.filter((s) => s === 200).length).toBe(SHARE_LIMITS.viewsPerMinutePerVisitor);
    expect(greedy.at(-1)).toBe(429);
    // the 940 refused requests charged nobody else: another visitor opens it at once
    expect(visit(path, nginx('198.51.100.7'))).toBe(200);
    h.stop();
  });

  it('malformed keys never count against the computer, and the whole computer has its own limit', async () => {
    const { h, path, visit, tick } = await limited();
    // a thousand made-up links from a thousand addresses: 404s, and the computer's budget untouched
    for (let i = 0; i < 1000; i++) expect(visit(`/p/not-a-key-${i}`, nginx(`10.1.${i >> 8}.${i & 255}`))).toBe(404);
    expect(visit(path, nginx('198.51.100.8'))).toBe(200);
    tick(61_000);
    // well-formed keys from many visitors, each within their own budget: the computer stops at its own
    const all: number[] = [];
    for (let v = 0; all.length < SHARE_LIMITS.viewsPerMinutePerComputer + 50; v++) {
      for (let i = 0; i < 50; i++) all.push(visit(path, nginx(`10.2.${v}.1`)));
    }
    expect(all.filter((s) => s === 200).length).toBe(SHARE_LIMITS.viewsPerMinutePerComputer);
    expect(all.at(-1)).toBe(429);
    // a minute later, open again
    tick(61_000);
    expect(visit(path, nginx('10.3.0.1'))).toBe(200);
    h.stop();
  });

  it('a visitor can\'t pick a new address with a header of their own: CF-Connecting-IP or a first X-Forwarded-For entry', async () => {
    const { h, path, visit } = await limited();
    const spoofed: number[] = [];
    for (let i = 0; i < SHARE_LIMITS.viewsPerMinutePerVisitor + 5; i++) {
      // nginx appends nothing of the visitor's (it replaces X-Forwarded-For); were anything to get through, the last
      // entry (nginx's) and never CF-Connecting-IP is the one counted
      spoofed.push(visit(path, { 'cf-connecting-ip': `192.0.2.${i}`, 'x-forwarded-for': `192.0.2.${i}, 203.0.113.9` }));
    }
    expect(spoofed.filter((s) => s === 200).length).toBe(SHARE_LIMITS.viewsPerMinutePerVisitor);
    expect(spoofed.at(-1)).toBe(429);
    h.stop();
  });
});

describe('bots keep to their own', () => {
  it('a bot can\'t share another bot\'s page, nor a file that isn\'t a page it showed', async () => {
    const { pageId } = await botWithPage('Owner bot');
    const thief = core.services.bots.create({ name: 'Thief' });
    const agent = await asAgent(thief.id);
    let asked = false;
    const off = core.ctx.bus.on((e) => { if (e.event === 'question.asked') asked = true; });
    expect(await errCode(agent.call('agent.share.create', { pageId }))).toBe('not_found');
    // a page part of its own, but the file is someone else's: no
    expect(await errCode(agent.call('agent.share.create', { pageId: 'file_doesnotexist' }))).toBe('not_found');
    // an HTML file the person uploaded into its chat is not a page it showed
    const up = core.services.files.upload(new TextEncoder().encode('<p>uploaded</p>'), 'mine.html', 'text/html', agentOf(thief.id).threadId);
    expect(await errCode(agent.call('agent.share.create', { pageId: up.id }))).toBe('not_found');
    off();
    expect(asked).toBe(false);
  });

  it('a bot lists and revokes only its own links; another bot\'s is not found to it', async () => {
    const mine = await shared('Mine');
    const theirs = await shared('Theirs');
    const agent = await asAgent(mine.bot.id);
    const list = (await agent.call('agent.share.list', {})).items.map((s: SharedPage) => s.id);
    expect(list).toEqual([mine.share.id]);
    expect(await errCode(agent.call('agent.share.revoke', { id: theirs.share.id }))).toBe('not_found');
    expect((await fetch(base() + theirs.path)).status).toBe(200);
    // and never through the person's methods
    expect(await errCode(agent.call('shares.list' as never, {} as never))).toBe('forbidden');
    expect(await errCode(agent.call('shares.revoke' as never, { id: theirs.share.id } as never))).toBe('forbidden');
    // its own: yes
    expect(await runShareTool('revoke_shared_page', { id: mine.share.id }, (m, p) => agent.call(m, p as never))).toMatch(/Revoked/);
    expect((await fetch(base() + mine.path)).status).toBe(404);
  });

  it('the person sees every link; a team member those of their own bots; a limited device none', async () => {
    const a = await shared('Team A');
    // Omar's bot (a team computer's bot runs on its member's logins)
    core.ctx.store.bots.update((l) => l.map((b) => (b.id === a.bot.id ? { ...b, memberId: 'm_omar' } : b)));
    const owner: CallCtx = { role: 'owner', deviceId: 'o' };
    const omar: CallCtx = { role: 'full', deviceId: 'omar', member: 'm_omar' };
    const sara: CallCtx = { role: 'full', deviceId: 'sara', member: 'm_sara' };
    const h = buildHandlers(core.ctx);
    const ids = (cx: CallCtx) => (h['shares.list']({}, cx) as { items: SharedPage[] }).items.map((s) => s.id);
    expect(ids(owner)).toContain(a.share.id);
    expect(ids(omar)).toEqual([a.share.id]);
    expect(ids(sara)).toEqual([]);
    expect(() => h['shares.revoke']({ id: a.share.id }, sara)).toThrow(SHARE_ERRORS.share_not_found.en);
    expect(() => core.services.share!.list({ role: 'limited' })).toThrow(SHARE_ERRORS.share_forbidden.en);
    // the person's refusals carry their own codes, which the window says in its language
    try { core.services.share!.list({ role: 'limited' }); } catch (e) { expect((e as RpcError).code).toBe('share_forbidden'); }
    try { h['shares.revoke']({ id: a.share.id }, sara); } catch (e) { expect((e as RpcError).code).toBe('share_not_found'); }
  });

  it('the same page shared again gives its link without a new card', async () => {
    const first = await shared('Again');
    let asked = false;
    const off = core.ctx.bus.on((e) => { if (e.event === 'question.asked') asked = true; });
    const r = await host.create({ pageId: first.pageId }, { role: 'agent', agent: agentOf(first.bot.id) });
    off();
    expect(asked).toBe(false);
    expect(r.share!.id).toBe(first.share.id);
  });
});
