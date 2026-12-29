/**
 * Links with a password, shared dashboards, and links that stop with what they show (feedback 2026-12-29 #3, #5), over HTTP
 * against a real core with the host on its edge, as a cloud computer has it.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SHARE_LIMITS, inSharedDashboard, type DashboardSetParams, type SharedPage } from '@appubot/protocol';
import { createCore, type Core } from '../../../../apps/desktop/src/main/core/app';
import { buildHandlers, checkRole, type CallCtx } from '../../../../apps/desktop/src/main/core/handlers';
import { FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { RpcError, silentLogger } from '../../../../apps/desktop/src/main/core/util';
import { createShareHost, SHARES_DIR, type ShareHostApi } from '../src/host';
import { DASHBOARD_PAGE_WORDS, noteHtml } from '../src/dashboardPage';
import { chartSvg, ticks, withUnit } from '../src/dashboardCharts';
import { LOCKED } from '../src/strings';
import { keepPassword, passwordIs } from '../src/password';

let root: string;
let core: Core;
let host: ShareHostApi;
let clock = Date.now();
let ip = 'visitor-1';
const OWNER: CallCtx = { role: 'owner', deviceId: 'o' };
const PASSWORD = 'nakhla-2026';

const h = () => buildHandlers(core.ctx) as unknown as Record<string, (p: unknown, cx: CallCtx) => unknown>;
const call = async <T>(m: string, p: unknown, cx: CallCtx = OWNER): Promise<T> => await h()[m]!(p, cx) as T;
const codeOf = (f: () => unknown): Promise<string> => Promise.resolve().then(f).then(() => 'none', (e: { code?: string }) => e.code ?? 'error');
const local = (s: SharedPage) => `http://127.0.0.1:${core.gateway.port}${new URL(s.url).pathname}`;
const post = (s: SharedPage, password: string, headers: Record<string, string> = {}) => fetch(local(s), { method: 'POST', body: new URLSearchParams({ password }), headers });
const kept = () => readFileSync(join(root, 'data', SHARES_DIR, 'shares.json'), 'utf8');
const audit = () => readFileSync(join(root, 'data', SHARES_DIR, 'audit.jsonl'), 'utf8');

async function page(title: string, html = '<h1>Spending</h1><p>Rent 4,000 SAR</p>', bot = core.services.bots.create({ name: `Maker of ${title}` })) {
  const a = { botId: bot.id, threadId: core.services.threads.chatFor(bot.id).id };
  const r = await core.services.agentBridge.showPage(a, title, html, true);
  return { bot, a, id: r.id! };
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-share-protected-'));
  const dataDir = join(root, 'data');
  core = createCore({
    paths: { dataDir, botsRoot: join(root, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-computer', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null, systemLanguage: () => 'en-US',
    edge: { request: (req, res) => !!host?.request(req, res) },
    share: (ctx) => (host = createShareHost({ ...ctx, deps: { ...ctx.deps, cloud: { publicUrl: 'https://cabcdefghijk.c.labib.bot' } } }, { fail: (code, message) => new RpcError(code, message), now: () => clock, clientIp: () => ip })),
  });
  await core.start();
});
afterAll(async () => { await core.stop(); rmSync(root, { recursive: true, force: true }); });

describe('a link with a password', () => {
  it('shows nothing of the page, not even its title, until the right one is typed', async () => {
    const { id } = await page('Household budget');
    const s = await call<SharedPage>('shares.createPage', { pageId: id, password: PASSWORD });
    expect(s).toMatchObject({ password: true, pageId: id, views: 0 });

    const asked = await fetch(local(s));
    const html = await asked.text();
    expect(asked.status).toBe(200);
    for (const hidden of ['Household', 'budget', 'Spending', 'Rent', 'Maker', PASSWORD]) expect(html).not.toContain(hidden);
    for (const words of [LOCKED.ar.ask, LOCKED.en.ask]) expect(html).toContain(words);
    const csp = asked.headers.get('content-security-policy')!;
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("default-src 'none'");
    expect(csp).not.toContain('script-src');
    expect(html).not.toContain('<script');
    expect(asked.headers.get('x-robots-tag')).toContain('noindex');

    const wrong = await post(s, 'something-else');
    expect(wrong.status).toBe(403);
    const said = await wrong.text();
    expect(said).toContain(LOCKED.ar.wrong);
    expect(said).not.toContain('Spending');
    // the page asked for, or a wrong password, isn't an opening
    expect(host.list(OWNER).items.find((x) => x.id === s.id)!.views).toBe(0);

    const right = await post(s, ` ${PASSWORD} `);
    expect(right.status).toBe(200);
    expect(await right.text()).toContain('Rent 4,000 SAR');
    // an agent's page stays in its sandbox, posted for or not
    expect(right.headers.get('content-security-policy')).toContain('sandbox');
    expect(right.headers.get('set-cookie')).toBeNull();
    expect(host.list(OWNER).items.find((x) => x.id === s.id)!.views).toBe(1);
  });

  it('keeps only its hash, and writes neither it nor the key in the audit', () => {
    expect(kept()).not.toContain(PASSWORD);
    expect(audit()).not.toContain(PASSWORD);
    for (const s of host.list(OWNER).items) expect(audit()).not.toContain(s.url.split('/p/')[1]);
    expect(JSON.stringify(host.list(OWNER))).not.toMatch(/hash|salt/);
  });

  it('reads Arabic digits as Latin ones, and two links with one password share no hash', async () => {
    const k = keepPassword('كلمة ١٢٣٤');
    expect(await passwordIs(k, 'كلمة 1234')).toBe(true);
    expect(await passwordIs(k, 'كلمة ۱۲۳۴')).toBe(true);
    expect(await passwordIs(k, 'كلمة 1235')).toBe(false);
    expect(keepPassword('كلمة ١٢٣٤').hash).not.toBe(k.hash);
  });

  it('limits the tries of one visitor, then of everyone on the link, and opens again after a minute', async () => {
    clock += 120_000;
    const { id } = await page('Limited');
    const s = await call<SharedPage>('shares.createPage', { pageId: id, password: PASSWORD });
    ip = 'guesser';
    // together, so none is waiting for the one before
    const codes = await Promise.all(Array.from({ length: SHARE_LIMITS.passwordTriesPerVisitor + 3 }, () => post(s, 'guess-guess').then((r) => r.status)));
    expect(codes.filter((c) => c === 403)).toHaveLength(SHARE_LIMITS.passwordTriesPerVisitor);
    expect(codes.filter((c) => c === 429)).toHaveLength(3);
    // the right one is refused too while they wait, and someone else isn't held up by them
    expect((await post(s, PASSWORD)).status).toBe(429);
    ip = 'friend';
    expect((await post(s, PASSWORD)).status).toBe(200);
    let last = 0;
    for (let v = 0; v < SHARE_LIMITS.passwordTriesPerLink; v++) { ip = `crowd-${v}`; last = (await post(s, 'guess-guess')).status; }
    expect(last).toBe(429);
    clock += 61_000;
    ip = 'guesser';
    expect((await post(s, PASSWORD)).status).toBe(200);
    ip = 'visitor-1';
  }, 30_000);

  it('takes only its own small form, and an open link takes no post', async () => {
    clock += 120_000;
    const { id } = await page('Form');
    const s = await call<SharedPage>('shares.createPage', { pageId: id, password: PASSWORD });
    expect((await fetch(local(s), { method: 'POST', body: JSON.stringify({ password: PASSWORD }), headers: { 'content-type': 'application/json' } })).status).toBe(403);
    expect((await post(s, 'x'.repeat(5000))).status).toBe(403);
    expect((await fetch(local(s), { method: 'PUT', body: 'x' })).status).toBe(405);
    const open = await call<SharedPage>('shares.createPage', { pageId: (await page('Open')).id });
    expect(open.password).toBeUndefined();
    expect((await post(open, PASSWORD)).status).toBe(405);
    expect((await fetch(local({ ...s, url: `https://x/p/${'A'.repeat(43)}` }), { method: 'POST', body: new URLSearchParams({ password: PASSWORD }) })).status).toBe(404);
  });

  it('is set, changed and taken away on the same link; a short one is refused', async () => {
    clock += 120_000;
    const { id } = await page('Changing');
    const s = await call<SharedPage>('shares.createPage', { pageId: id });
    expect((await fetch(local(s))).status).toBe(200);
    // sharing it again with a password protects the live link
    const again = await call<SharedPage>('shares.createPage', { pageId: id, password: PASSWORD });
    expect(again).toMatchObject({ id: s.id, url: s.url, password: true });
    expect(await (await fetch(local(s))).text()).not.toContain('Rent');
    await call('shares.setPassword', { id: s.id, password: 'another-one' });
    expect((await post(s, PASSWORD)).status).toBe(403);
    expect((await post(s, 'another-one')).status).toBe(200);
    expect(await codeOf(() => call('shares.setPassword', { id: s.id, password: '  ab   ' }))).toBe('share_password');
    expect(await call('shares.setPassword', { id: s.id, password: null })).not.toHaveProperty('password');
    expect(await (await fetch(local(s))).text()).toContain('Rent');
  });

  it('is the person\'s to set: never an agent, a limited device, or another member', async () => {
    for (const m of ['shares.setPassword', 'shares.createDashboard', 'files.deletePage'] as const) {
      for (const role of ['owner', 'full'] as const) expect(() => checkRole(m, {}, { role, deviceId: 'd' })).not.toThrow();
      for (const role of ['agent', 'limited'] as const) expect(() => checkRole(m, {}, { role, deviceId: 'd' })).toThrow(/not allowed/);
    }
    const s = host.list(OWNER).items[0]!;
    expect(await codeOf(() => host.setPassword({ id: s.id, password: null }, { role: 'full', member: 'someone' }))).toBe('share_not_found');
  });
});

describe('a page that is deleted', () => {
  it('goes with every version of it, its links stop, and its chat says so', async () => {
    clock += 120_000;
    const first = await page('Trip plan', '<h1>First draft</h1>');
    const s1 = await call<SharedPage>('shares.createPage', { pageId: first.id });
    const second = await page('Trip plan', '<h1>Second draft</h1>', first.bot);
    const s2 = await call<SharedPage>('shares.createPage', { pageId: second.id, password: PASSWORD });
    const other = await page('Another', '<h1>Stays</h1>', first.bot);
    const listed = () => core.services.files.list({ pages: true }).map((f) => f.id);
    expect(listed()).toContain(second.id);

    const events: { id: string; deleted?: boolean; threadId?: string }[] = [];
    const off = core.ctx.bus.on((e) => { if (e.event === 'file.updated') events.push(e.payload as never); });
    const { deleted } = await call<{ deleted: string[] }>('files.deletePage', { id: second.id });
    off();
    expect(deleted.sort()).toEqual([first.id, second.id].sort());
    expect(events.filter((e) => e.deleted && e.threadId === first.a.threadId)).toHaveLength(2);
    expect(listed()).not.toContain(first.id);
    expect(listed()).toContain(other.id);
    expect((await fetch(local(s1))).status).toBe(404);
    expect((await post(s2, PASSWORD)).status).toBe(404);
    expect(host.list(OWNER).items.some((x) => x.id === s1.id || x.id === s2.id)).toBe(false);
    const cards = core.services.files.markPages(core.services.threads.messages(first.a.threadId)).flatMap((m) => m.parts.flatMap((p) => (p.type === 'page' ? [p.file] : [])));
    expect(cards.filter((f) => f.deleted).map((f) => f.id).sort()).toEqual([first.id, second.id].sort());
    expect(await codeOf(() => call('files.deletePage', { id: second.id }))).toBe('not_found');
  });
});

describe('a shared dashboard', () => {
  const set = (p: DashboardSetParams) => core.services.dashboard.agentSet({ botId: 'bot_x', threadId: 't' } as never, p);

  it('an agent makes one; its link shows its numbers as they are, and none of how they are found', async () => {
    clock += 120_000;
    const agent = core.services.bots.create({ name: 'Ledgerina' });
    const cx: CallCtx = { role: 'agent', deviceId: 'a', agent: { botId: agent.id, threadId: core.services.threads.chatFor(agent.id).id } };
    const made = await call<{ id: string; text: string }>('agent.dashboard.createBoard', { name: 'Café <sales>' }, cx);
    expect(made.text).toContain(made.id);
    await call('agent.dashboard.set', { id: 'sales', boardId: made.id, title: 'Sales today', kind: 'number', data: { value: 1200, unit: 'SAR' }, request: 'my secret question', refresh: { command: 'curl https://api.example.com?token=s3cret', everyMinutes: 5 } }, cx);
    await call('agent.dashboard.set', { id: 'calc', boardId: made.id, title: 'Calculator', kind: 'app', data: { html: '<script>evil()</script>' } }, cx);
    const other = await call<{ board: { id: string } }>('dashboard.createBoard', { name: 'Private' });
    await call('agent.dashboard.set', { id: 'private', boardId: other.board.id, title: 'Salaries', kind: 'number', data: { value: 99 } }, cx);

    const s = await call<SharedPage>('shares.createDashboard', { boardId: made.id });
    expect(s).toMatchObject({ kind: 'dashboard', boardId: made.id, title: 'Café <sales>' });
    expect(s.botId).toBeUndefined();
    const res = await fetch(local(s));
    const html = await res.text();
    expect(res.headers.get('content-security-policy')).not.toContain('script-src');
    expect(html).toContain('Café &lt;sales&gt;');
    expect(html).toContain('1,200');
    expect(html).toContain(DASHBOARD_PAGE_WORDS.en.leftOut);
    for (const hidden of ['s3cret', 'curl', 'api.example.com', 'secret question', 'Ledgerina', 'evil', 'Salaries', '<script', '<button', agent.id]) expect(html).not.toContain(hidden);

    await call('agent.dashboard.set', { id: 'sales', title: 'Sales today', kind: 'number', data: { value: 1350, unit: 'SAR' } }, cx);
    await call('dashboard.renameBoard', { id: made.id, name: 'Shop' });
    const later = await (await fetch(local(s))).text();
    expect(later).toContain('1,350');
    expect(later).toContain('<title>Shop</title>');
    expect(host.list(OWNER).items.find((x) => x.id === s.id)!.title).toBe('Shop');

    // with a password, then deleted
    expect((await call<SharedPage>('shares.createDashboard', { boardId: made.id, password: PASSWORD })).url).toBe(s.url);
    expect(await (await fetch(local(s))).text()).not.toContain('Shop');
    expect(await (await post(s, PASSWORD)).text()).toContain('1,350');
    await call('dashboard.deleteBoard', { id: made.id });
    expect((await fetch(local(s))).status).toBe(404);
    expect(await codeOf(() => call('shares.createDashboard', { boardId: made.id }))).toBe('share_not_found');
  });

  it('is the computer owner\'s to share, not a member\'s', async () => {
    const { board } = await call<{ board: { id: string } }>('dashboard.createBoard', { name: 'Team' });
    expect(await codeOf(() => host.createDashboard({ boardId: board.id }, { role: 'full', member: 'm1' }))).toBe('share_dashboard_owner');
    expect(host.createDashboard({ boardId: board.id }, { role: 'full' }).kind).toBe('dashboard');
    expect(host.list({ role: 'full', member: 'm1' }).items.some((x) => x.kind === 'dashboard')).toBe(false);
  });

  it('every one deleted leaves none, and the next card starts a new one', async () => {
    const d = () => core.services.dashboard.get();
    for (const b of d().boards!) await call('dashboard.deleteBoard', { id: b.id });
    expect(d()).toEqual({ boards: [], cards: [] });
    set({ id: 'again', title: 'Again', kind: 'number', data: { value: 1 } });
    expect(d().boards).toHaveLength(1);
    expect(d().boards![0]!.id).not.toBe('default');
    expect(d().cards[0]!.boardId).toBe(d().boards![0]!.id);
  });

  it('draws every kind of card and chart, in both languages', async () => {
    const { board } = await call<{ board: { id: string } }>('dashboard.createBoard', { name: 'Everything' });
    const picture = join(root, 'dot.png');
    writeFileSync(picture, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
    const months = ['Jan', 'Feb', 'Mar', 'Apr'];
    const two = [{ name: 'Sales', values: [120, 190, null, 240] }, { name: 'Costs', values: [80, 90, 100, 110] }];
    const cards: [string, string, Record<string, unknown>][] = [
      ['line', 'chart', { type: 'line', labels: ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'], series: two, unit: 'SAR' }],
      ['area', 'chart', { type: 'area', stacked: true, labels: months, series: two }],
      ['bar', 'chart', { type: 'bar', labels: months, series: two }],
      ['stacked', 'chart', { type: 'bar', stacked: true, labels: months, series: [two[0], { name: 'Refunds', values: [-10, -20, -5, 0] }] }],
      ['sideways', 'chart', { type: 'bar', horizontal: true, labels: ['Riyadh', 'Jeddah', 'Dammam'], series: [{ name: 'Orders', values: [420, 310, 150] }] }],
      ['pie', 'chart', { type: 'pie', labels: ['Coffee', 'Tea', 'Cake'], series: [{ name: 'Share', values: [60, 25, 15] }] }],
      ['funnel', 'chart', { type: 'funnel', labels: ['Visits', 'Sign-ups', 'Paid'], series: [{ name: 'Users', values: [4200, 610, 95] }] }],
      ['radar', 'chart', { type: 'radar', labels: ['Speed', 'Price', 'Care', 'Reach'], series: [{ name: 'Us', values: [8, 6, 9, 5] }, { name: 'Them', values: [6, 8, 5, 7] }] }],
      ['scatter', 'chart', { type: 'scatter', series: [{ name: 'Shops', points: [[1, 3], [4, 8], [9, 5]] }], axes: { x: 'Staff', y: 'Sales' } }],
      ['sankey', 'chart', { type: 'sankey', links: [{ source: 'Income', target: 'Rent', value: 4000 }, { source: 'Income', target: 'Food', value: 2100 }], unit: 'SAR' }],
      ['candles', 'chart', { type: 'candlestick', labels: ['2026-12-01', '2026-12-02', '2026-12-03'], candles: [{ open: 10, high: 14, low: 9, close: 13 }, { open: 13, high: 15, low: 11, close: 12 }, { open: 12, high: 18, low: 12, close: 17 }] }],
      ['gantt', 'chart', { type: 'gantt', tasks: [{ name: 'Design', start: '2026-12-01', end: '2026-12-05', group: 'A' }, { name: 'Build', start: '2026-12-04', end: '2026-12-15', group: 'B' }] }],
      ['note', 'note', { text: '# Plan\n**Bold** and `a<b` and [site](https://labib.bot) [bad](javascript:alert(1))\n\n- one\n- [x] two\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```chart\ntype: bar\nm,v\nJan,3\nFeb,5\n```\n<img src=x onerror=alert(1)>' }],
      ['table', 'table', { columns: ['Item', 'Price'], rows: [['Latte', 18], ['Tea', 9.5]] }],
      ['list', 'list', { items: [{ text: 'Renew the licence', meta: 'Fri', tone: 'warn' }, { text: 'Pay rent', done: true }] }],
      ['progress', 'progress', { items: [{ label: 'Goal', value: 72 }, { label: 'Books', value: 6, max: 24, tone: 'ok' }] }],
      ['image', 'image', { path: picture, alt: 'A dot' }],
      ['code', 'code', { code: 'SELECT count(*) FROM orders WHERE total < 5;', language: 'sql', filename: 'count.sql' }],
      ['mermaid', 'mermaid', { source: 'graph LR\n A-->B' }],
      ['kpis', 'kpis', { items: [{ label: 'MRR', value: '$12.4K', change: '+8%', trend: 'up' }, { label: 'Churn', value: 1.9, unit: '%' }] }],
      ['gauge', 'gauge', { value: 72, unit: '%', label: 'Disk used', tone: 'warn' }],
      ['heatmap', 'heatmap', { days: [{ date: '2026-12-01', value: 3 }, { date: '2026-12-09', value: 7 }], unit: 'commits' }],
      ['timeline', 'timeline', { items: [{ time: '09:40', title: 'Deployed 1.4', tone: 'ok' }, { time: '11:02', title: 'Error rate up', detail: 'API p95 1.8 s', tone: 'bad' }] }],
      ['kanban', 'kanban', { columns: [{ name: 'To do', cards: [{ text: 'Renew domain', meta: 'Fri' }] }, { name: 'Done', tone: 'ok', cards: [] }] }],
    ];
    for (const [id, kind, data] of cards) set({ id: `k-${id}`, boardId: board.id, title: `Card ${id}`, kind: kind as never, data });
    const s = await call<SharedPage>('shares.createDashboard', { boardId: board.id });
    const html = await (await fetch(local(s))).text();
    if (process.env.LABIB_SHARE_OUT) writeFileSync(process.env.LABIB_SHARE_OUT, html);
    for (const [id] of cards) expect(html).toContain(`Card ${id}`);
    expect(html).not.toMatch(/NaN|Infinity|undefined/);
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('javascript:alert');
    expect(html).toContain('data:image/png;base64,');
    expect(html.split(DASHBOARD_PAGE_WORDS.en.leftOut)).toHaveLength(2); // the diagram alone
    expect(core.services.dashboard.get().cards.filter((c) => c.boardId === board.id && !inSharedDashboard(c)).map((c) => c.id)).toEqual(['k-mermaid']);
  });
});

describe('the drawing', () => {
  it('writes numbers in their unit and picks round steps', () => {
    expect(withUnit(1200, 'SAR')).toMatch(/SAR.1,200/);
    expect(withUnit(12.5, '%')).toBe('12.5%');
    expect(withUnit(-3, '$')).toBe('-$3');
    expect(withUnit(7, 'commits')).toBe('7 commits');
    expect(ticks(0, 97)).toEqual([0, 25, 50, 75, 100]);
    expect(ticks(0, 0).length).toBeGreaterThan(1);
    expect(ticks(5, 5).at(-1)).toBeGreaterThanOrEqual(5);
  });

  it('thins a long line and never draws what isn\'t a number', () => {
    const values = Array.from({ length: 5000 }, (_, i) => Math.sin(i / 50) * 100);
    const svg = chartSvg({ type: 'line', labels: [], series: [{ name: 'a', values }] }, 'Long', 700, 220, 'en');
    expect(svg.length).toBeLessThan(20_000);
    for (const type of ['line', 'area', 'bar', 'pie', 'funnel', 'radar'] as const) {
      for (const v of [[], [null, null], [0, 0], [-5, -5], [7]] as (number | null)[][]) {
        expect(chartSvg({ type, labels: ['a', 'b', 'c'], series: [{ name: 'a', values: v }] }, 'Odd', 300, 200, 'ar')).not.toMatch(/NaN|Infinity/);
      }
    }
  });

  it('escapes what a note says inside its code, links and words', () => {
    const out = noteHtml('`</code><script>` [<b>x</b>](https://a.b/?q="><script>) **<i>**\n```js\n</pre><script>\n```', 'en');
    expect(out).not.toMatch(/<script|<b>|<i>/);
  });
});
