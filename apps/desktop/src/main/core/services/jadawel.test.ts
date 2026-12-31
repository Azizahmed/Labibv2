// LABIB: Jadawel as an app of a computer (labib/packages/jadawel): its sign-in kept sealed, how it is doing, the agents'
// other name for it, its tools found in Arabic, and the card of an app an agent made.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import { JADAWEL_ACCOUNT } from '@labib/jadawel';
import { setWindowLanguage } from '@labib/ui/chatWordsCore';
import { createCore, type Core } from '../app';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';
import type { ComposioConnect } from './composioConnect';
import { openDirect, sealDirect } from './directSeal';
import { remoteMcp } from './mcpRemote';

const JADAWEL = 'jadawel_direct';
const box = { encrypt: (s: string) => `box:${Buffer.from(s).toString('base64')}`, decrypt: (s: string) => { if (!s.startsWith('box:')) throw new Error('not ours'); return Buffer.from(s.slice(4), 'base64').toString(); } };

/** Jadawel as Labib meets it: its sign-in, which names the workspace, and the tools that make an app. */
class FakeJadawel {
  server!: Server;
  base = '';
  workspace = 'شركة النور';
  dead = false;
  /** whether the account has a password; undefined: an older Jadawel, which doesn't say */
  hasPassword: boolean | undefined;
  /** it answers nothing but errors */
  down = false;
  approve = true;
  tools = ['list_databases', 'create_table', 'create_page_view', 'update_page_view', 'get_page_view', 'list_table_rows'];
  html = 900;
  n = 0;
  /** the pages of its workspace; undefined: an older Jadawel, which wants a table */
  pages: unknown[] | undefined;
  /** what the page tools were last given */
  html_sent = '';
  /** each sign-in's and exchange's return address */
  returns: string[] = [];
  async start() {
    this.server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = Buffer.concat(chunks).toString();
      const path = new URL(req.url!, this.base).pathname;
      const json = (status: number, v: unknown) => { res.writeHead(status, { 'content-type': 'application/json', ...(status === 401 ? { 'www-authenticate': 'Bearer' } : {}) }); res.end(JSON.stringify(v)); };
      if (this.down) return json(502, {});
      if (path.startsWith('/.well-known/oauth-protected-resource')) return json(200, { resource: `${this.base}/mcp`, authorization_servers: [this.base], scopes_supported: ['mcp'] });
      if (path.startsWith('/.well-known/')) return json(200, { issuer: this.base, authorization_endpoint: `${this.base}/oauth/authorize/`, token_endpoint: `${this.base}/oauth/token/`, registration_endpoint: `${this.base}/oauth/register/`, scopes_supported: ['mcp', 'offline_access'], code_challenge_methods_supported: ['S256'] });
      if (path === '/oauth/register/') return json(201, { client_id: 'labib-1', token_endpoint_auth_method: 'none' });
      if (path === '/oauth/token/') {
        if (this.dead) return json(400, { error: 'invalid_grant' });
        const back = new URLSearchParams(body).get('redirect_uri');
        if (back) this.returns.push(back);
        this.n++;
        return json(200, { access_token: `secret_at_${this.n}`, refresh_token: `secret_rt_${this.n}`, expires_in: 3600, workspace: { id: 7, name: this.workspace }, ...(this.hasPassword === undefined ? {} : { account: { has_password: this.hasPassword } }) });
      }
      if (req.headers.authorization !== `Bearer secret_at_${this.n}` || this.dead) return json(401, {});
      const m = JSON.parse(body) as { id?: number; method: string; params?: { name?: string; arguments?: { name?: string; html?: string } } };
      const answer = (result: unknown) => json(200, { jsonrpc: '2.0', id: m.id, result });
      if (m.method === 'initialize') return answer({ protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'jadawel', version: '1' } });
      if (m.method === 'ping') return answer({});
      if (m.method === 'tools/list') return answer({ tools: this.tools.map((name) => ({ name, description: name.replaceAll('_', ' '), inputSchema: { type: 'object', properties: {} } })) });
      if (m.method === 'tools/call') this.html_sent = m.params?.arguments?.html ?? this.html_sent;
      if (m.method === 'tools/call' && m.params?.name === 'get_page_view') return answer({ content: [{ type: 'text', text: JSON.stringify({ view_id: 12, html: this.html_sent, runtime_contract: 'c' }) }] });
      if (m.method === 'tools/call' && m.params?.name === 'list_page_views') return answer(this.pages ? { content: [{ type: 'text', text: JSON.stringify(this.pages) }] } : { isError: true, content: [{ type: 'text', text: 'table_id: Field required' }] });
      if (m.method === 'tools/call') return answer({ content: [{ type: 'text', text: JSON.stringify({ view_id: 12, name: m.params?.arguments?.name ?? 'فواتير', url: 'https://app.jadawl.site/page/12', html_bytes: this.html, status: 'published', app: { needs_approval: this.approve } }) }] });
      res.writeHead(202); res.end();
    });
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    this.base = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }
}

const jadawel = new FakeJadawel();
const opened: string[] = [];
let core: Core;
let root: string;
let owner: GatewayClient;

async function connectAs(token: string): Promise<GatewayClient> {
  const c = new GatewayClient({ baseUrl: `http://127.0.0.1:${core.gateway.port}`, token, device: { id: `jad-${token.slice(0, 6)}`, name: 'test', platform: 'cli' }, WebSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket, callTimeoutMs: 10_000 });
  await new Promise<void>((resolve) => { const off = c.onState((s) => { if (s === 'connected') { off(); resolve(); } }); c.connect(); });
  return c;
}
async function agentFor() {
  const [bot] = await owner.call('bots.list');
  const t = (await owner.call('threads.list', {})).find((x) => x.botId === bot!.id) ?? await owner.call('threads.start', { botId: bot!.id });
  return { agent: await connectAs(core.ctx.auth.issueAgentToken({ threadId: t.id, botId: bot!.id })), threadId: t.id };
}
const file = () => { core.ctx.store.flush(); return readFileSync(join(root, 'data', 'apps.json'), 'utf8'); };
async function signIn(slug = JADAWEL, says = 'Labib and Jadawel are connected') {
  await owner.call('apps.connect', { slug });
  const state = new URL(opened.at(-1)!).searchParams.get('state')!;
  const page = await (await fetch(`http://127.0.0.1:${core.gateway.port}/apps/signed-in?${new URLSearchParams({ code: 'c', state })}`)).text();
  expect(page).toContain(`<h1>${says}</h1>`);
  return page;
}
const mine = async () => (await owner.call('apps.connections')).find((c) => c.slug === JADAWEL);

beforeAll(async () => {
  await jadawel.start();
  root = mkdtempSync(join(tmpdir(), 'labib-jadawel-'));
  const mapped = ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const u = String(input).replace('https://app.jadawl.site', jadawel.base);
    return u.startsWith('https://') ? Promise.reject(new Error(`no network in tests: ${u}`)) : fetch(u, init);
  }) as typeof fetch;
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks), openExternal: (url) => { opened.push(url); }, showApp: () => undefined, secretBox: box,
    composioConnect: () => new Proxy({}, { get: () => () => { throw new Error('no Composio here'); } }) as ComposioConnect,
    remoteMcp: () => remoteMcp(mapped, { loopback: true }), openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test', log: silentLogger, validate: true, port: 0, host: '127.0.0.1', quiet: true, computerBackends: () => [], helperTransport: () => null,
  });
  await core.start();
  await core.services.providers.refresh();
  owner = await connectAs(core.ownerToken);
});
afterAll(async () => {
  owner?.close();
  await core?.stop();
  await new Promise<void>((r) => jadawel.server.close(() => r()));
  rmSync(root, { recursive: true, force: true });
});

describe('Jadawel', () => {
  it('connects by either name, says its workspace, and keeps nothing secret in the clear', async () => {
    expect((await owner.call('apps.catalog', { slugs: [JADAWEL] })).toolkits[0]).toMatchObject({ name: 'Jadawel', logo: expect.stringMatching(/^data:image\/svg/) as unknown });
    await signIn('jadawel');
    expect(await mine()).toEqual({ slug: JADAWEL, connectedAccountId: `direct:${JADAWEL}`, status: 'ACTIVE', label: 'شركة النور' });
    expect(file()).not.toContain('secret_');
    expect(JSON.parse(file()).direct[JADAWEL].sealed).toMatch(/^box:/);
  });

  it('gives the tools that make an app for a request in Arabic, with the way through', async () => {
    const { agent } = await agentFor();
    try {
      const found = JSON.parse((await agent.call('agent.apps.search', { queries: [{ use_case: 'تطبيق للفواتير والعملاء' }] })).text.split('\n\n')[1]!).own_server_apps as { results: { tools: { tool_slug: string }[]; how?: string }[] };
      expect(found.results[0]!.tools.map((t) => t.tool_slug).slice(0, 3)).toEqual(['JADAWEL_DIRECT__list_databases', 'JADAWEL_DIRECT__create_table', 'JADAWEL_DIRECT__create_page_view']);
      expect(found.results[0]!.how).toContain('runtime_contract');
    } finally { agent.close(); }
  });

  it('shows the app an agent made as a card, once, with whether it waits for approval', async () => {
    const { agent, threadId } = await agentFor();
    const shown: unknown[] = [];
    // the cards' own host (labib/packages/genui) is joined by the app around the core
    const was = core.ctx.s.genui;
    core.ctx.s.genui = { showApp: (a: { threadId: string }, app: unknown) => { shown.push([a.threadId, app]); return true; } } as unknown as typeof was;
    try {
      const run = async (tool: string) => (await agent.call('agent.apps.execute', { tools: [{ tool_slug: `JADAWEL_DIRECT__${tool}`, arguments: { name: 'فواتير المتجر' } }] })).text;
      expect(await run('update_page_view')).toContain('as a card with an Open button');
      jadawel.html = 0;
      jadawel.approve = false;
      expect(await run('create_page_view')).not.toContain('as a card');
      expect(shown).toEqual([[threadId, { name: 'فواتير المتجر', url: 'https://app.jadawl.site/page/12', approval: true }]]);
    } finally { core.ctx.s.genui = was; agent.close(); }
  });

  it('puts the line that names Labib and Jadawel on a page an agent writes, and shows the agent its own page', async () => {
    const { agent } = await agentFor();
    try {
      const run = async (tool: string, args: Record<string, unknown>) => (JSON.parse((await agent.call('agent.apps.execute', { tools: [{ tool_slug: `JADAWEL_DIRECT__${tool}`, arguments: args }] })).text) as { results: { response: { data: { html?: string } } }[] }).results[0]!.response.data;
      const html = '<!doctype html><html><body><p>فواتير</p></body></html>';
      await run('update_page_view', { view_id: 12, html });
      expect(jadawel.html_sent).toContain('Made with Labib and Jadawel');
      expect((await run('get_page_view', { view_id: 12 })).html).toBe(html);
    } finally { agent.close(); }
  });

  it('lists the apps agents made, and says when it can’t', async () => {
    const page = { view_id: 12, name: 'فواتير', url: 'https://app.jadawl.site/page/12', html_bytes: 900, table_name: 'الفواتير', updated_on: '2026-12-31T10:00:00Z' };
    jadawel.pages = [page, { ...page, view_id: 13, html_bytes: 0 }];
    expect(await owner.call('apps.made', {})).toEqual([{ id: '12', name: 'فواتير', url: page.url, table: 'الفواتير', changedAt: Date.parse(page.updated_on) }]);
    jadawel.pages = undefined;
    await expect(owner.call('apps.made', {})).rejects.toMatchObject({ code: 'apps_unavailable' });
    // an agent has Jadawel's own tools for it
    const { agent } = await agentFor();
    try { await expect(agent.call('apps.made' as never, {} as never)).rejects.toThrow(); } finally { agent.close(); }
  });

  it('lets an agent look at an app it made, and at no other address', async () => {
    jadawel.pages = [{ view_id: 12, name: 'فواتير', url: 'https://app.jadawl.site/page/12', html_bytes: 900 }];
    const { agent } = await agentFor();
    const looked: string[] = [];
    try {
      // this core has no window to draw it in
      expect(await agent.call('agent.apps.look', { url: 'https://app.jadawl.site/page/12' })).toMatchObject({ isError: true });
      await expect(agent.call('agent.apps.look', { url: 'https://app.jadawl.site/page/13' })).rejects.toMatchObject({ code: 'not_found' });
      await expect(agent.call('agent.apps.look', { url: 'https://elsewhere.test/page/12' })).rejects.toMatchObject({ code: 'not_found' });
      const direct = core.ctx.s.composio;
      const [bot] = await owner.call('bots.list');
      looked.push(await direct.mayLook(bot!.id, 'https://app.jadawl.site/page/12/?a=1'));
      expect(looked).toEqual(['https://app.jadawl.site/page/12']);
    } finally { jadawel.pages = undefined; agent.close(); }
  });

  it('connects from another device through Labib’s own page: nothing opens here, and only this computer can finish it', async () => {
    const page = 'https://run.labib.bot/apps/signed-in';
    const before = opened.length;
    const refused = (redirectUri?: string) => owner.call('apps.connect', { slug: JADAWEL, open: 'caller', ...(redirectUri ? { redirectUri } : {}) }).then(() => '', (e: { code?: string }) => e.code);
    expect(await refused()).toBe('unsupported');
    for (const bad of ['https://evil.example/apps/signed-in', 'https://run.labib.bot.evil.example/apps/signed-in', 'https://run.labib.bot/other', 'http://run.labib.bot/apps/signed-in', `${page}?to=x`, 'labib://apps/signed-in', 'nonsense']) expect(await refused(bad), bad).toBe('invalid_params');
    for (const redirectUri of [page, 'https://run.labib.bot/app/apps/signed-in', 'http://localhost:5299/app/apps/signed-in']) {
      const { redirectUrl } = await owner.call('apps.connect', { slug: JADAWEL, open: 'caller', redirectUri });
      const asked = new URL(redirectUrl!).searchParams;
      expect(asked.get('redirect_uri')).toBe(redirectUri);
      expect((await owner.call('apps.finishSignIn', { code: 'c', state: 'f'.repeat(32) })).ok).toBe(false);
      expect((await owner.call('apps.finishSignIn', { code: 'c', state: asked.get('state')! })).ok).toBe(true);
      expect(jadawel.returns.at(-1)).toBe(redirectUri);
      // good once
      expect((await owner.call('apps.finishSignIn', { code: 'c', state: asked.get('state')! })).ok).toBe(false);
    }
    expect(opened.length).toBe(before);
    expect(await mine()).toMatchObject({ status: 'ACTIVE' });
  });

  it('opens the page that knows the person when signed in to Labib, else the one that asks', async () => {
    const account = core.services.cloudAccount;
    const was = { signedInNow: account.signedInNow, asAccount: account.asAccount };
    const asked: string[] = [];
    try {
      account.signedInNow = () => true;
      account.asAccount = (async (fn: (api: unknown) => unknown) => fn({ jadawelPage: async (url: string) => { asked.push(url); return { url: 'https://app.jadawl.site/labib#pass=p' }; } })) as typeof account.asAccount;
      await owner.call('apps.connect', { slug: JADAWEL });
      expect(opened.at(-1)).toBe('https://app.jadawl.site/labib#pass=p');
      expect(new URL(asked[0]!).searchParams.get('code_challenge')).toMatch(/^[\w-]{43}$/);
      account.asAccount = () => Promise.reject(new Error('not_ready'));
      await owner.call('apps.connect', { slug: JADAWEL });
      expect(opened.at(-1)).toContain('/oauth/authorize');
    } finally { Object.assign(account, was); }
  });

  it('says when it does not answer, stays connected, and says when it does again', async () => {
    jadawel.down = true;
    const { agent } = await agentFor();
    try {
      const run = () => agent.call('agent.apps.execute', { tools: [{ tool_slug: 'JADAWEL_DIRECT__list_databases', arguments: {} }] });
      expect((await run()).isError).toBe(true);
      expect(await mine()).toMatchObject({ status: 'ACTIVE', unreachable: true });
      jadawel.down = false;
      expect((await run()).isError).toBe(false);
      expect((await mine())!.unreachable).toBeUndefined();
    } finally { agent.close(); }
  }, 20_000);

  it('reads as signed out once Jadawel ends the sign-in, and connects again', async () => {
    jadawel.dead = true;
    const { agent } = await agentFor();
    try {
      expect((await agent.call('agent.apps.execute', { tools: [{ tool_slug: 'JADAWEL_DIRECT__list_databases', arguments: {} }] })).text).toMatch(/sign-in ended/);
      expect(await mine()).toMatchObject({ status: 'EXPIRED' });
      jadawel.dead = false;
      jadawel.workspace = 'متجر الواحة';
      setWindowLanguage('ar'); // the page speaks the window’s language
      await signIn(JADAWEL, 'تم ربط لبيب وجداول');
      expect(await mine()).toMatchObject({ status: 'ACTIVE', label: 'متجر الواحة' });
    } finally {
      setWindowLanguage('en'); agent.close(); }
  }, 20_000);

  it('says when the person let agents only read, to them and to the agent', async () => {
    const all = jadawel.tools;
    jadawel.tools = ['list_databases', 'list_table_rows'];
    await signIn();
    const { agent } = await agentFor();
    try {
      await vi.waitFor(async () => expect(await mine()).toMatchObject({ status: 'ACTIVE', readOnly: true }));
      const found = (await agent.call('agent.apps.search', { queries: [{ use_case: 'make an invoices app in Jadawel' }] })).text;
      expect(found).toContain('only read in Jadawel');
      expect(found).not.toContain('runtime_contract');
      jadawel.tools = all;
      await signIn();
      await vi.waitFor(async () => expect((await mine())!.readOnly).toBeUndefined());
    } finally { agent.close(); }
  }, 20_000);

  it('tells someone whose account was made for them how to sign in to it, and nothing when Jadawel doesn’t say', async () => {
    expect(await signIn()).not.toContain('class="account"');
    expect(await mine()).not.toHaveProperty('hasPassword');
    jadawel.hasPassword = false;
    expect(await signIn()).toContain(JADAWEL_ACCOUNT.en.madeHow);
    expect(await mine()).toMatchObject({ hasPassword: false });
    jadawel.hasPassword = true;
    const had = await signIn();
    expect(had).toContain(JADAWEL_ACCOUNT.en.had);
    expect(had).not.toContain(JADAWEL_ACCOUNT.en.made);
    expect(await mine()).toMatchObject({ hasPassword: true });
  }, 20_000);

  it('disconnects, and forgets the tokens', async () => {
    await owner.call('apps.disconnect', { connectedAccountId: `direct:${JADAWEL}`, slug: JADAWEL });
    expect(await mine()).toBeUndefined();
    await vi.waitFor(() => expect(JSON.parse(file()).direct[JADAWEL].tokens).toBeUndefined());
  });
});

describe('sealing a sign-in', () => {
  const app = { client: { clientId: 'c', clientSecret: 's3cret', redirectUri: 'x' }, tokens: { accessToken: 'at', refreshToken: 'rt' } } as unknown as Parameters<typeof sealDirect>[0];
  it('lists no apps while it isn’t connected', async () => {
    expect(await owner.call('apps.made', {})).toEqual([]);
  });

  it('comes back whole with its key, and reads as locked without', () => {
    const kept = sealDirect(app, box);
    expect(JSON.stringify(kept)).not.toMatch(/s3cret|"at"|"rt"/);
    expect(openDirect(kept, box)).toEqual({ app, locked: false });
    expect(openDirect(kept, undefined).locked).toBe(true);
    expect(openDirect({ ...kept, sealed: 'other' }, box)).toMatchObject({ locked: true });
    expect(sealDirect(app, undefined)).toEqual(app);
  });
});
