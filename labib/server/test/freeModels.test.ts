import { afterEach, describe, expect, it } from 'vitest';
import { FREE_MODELS_PREFERRED, readFreeModelChoices } from '@appubot/protocol';
import { LIST_FOR_MS, OPENCODE_MODELS_URL, freeModelsOf } from '../src/services/freeModels';
import { pgRepo } from '../src/db/repo';
import { admin, harness, pgSchemaUrl, type Harness } from './helpers';

/** which free model of OpenCode's agents start on: the owner's page, its checks and its record, and the public answer the apps read */
const OWNER = 'owner@example.com';
const VIEWER = 'staff@example.com';
const model = (id: string, name: string, o: { price?: number; type?: string; tools?: boolean; cost?: unknown } = {}) => ({
  id, name, type: o.type ?? 'chat', modalities: { input: ['text', 'image/png'], output: ['text'] }, capabilities: { tools: { supported: o.tools ?? true } },
  cost: o.cost ?? { text: { input: { price: o.price ?? 0, cache: { read: o.price ?? 0 } }, output: { price: o.price ?? 0 } } },
});
const EMBER = 'opencode/muse-ember-1.1-free', DEEPSEEK = 'opencode/deepseek-v4.1-flash-free', PICKLE = 'opencode/big-pickle';
const LIST = [
  model('big-pickle', 'Big Pickle'), model('deepseek-v4.1-flash-free', 'DeepSeek V4.1 Flash 1214 Free'),
  model('muse-ember-1.1', 'Muse Ember 1.1', { price: 0.07 }), model('muse-ember-1.1-free', 'Muse Ember 1.1 Free'), model('claude-opus-5-6', 'Claude Opus 5.6', { price: 5 }),
];

let open: Harness[] = [];
afterEach(async () => { for (const h of open) await h.close(); open = []; });

/** OpenCode as the test says; `asked` counts how often it was */
async function start(pgUrl?: string) {
  const opencode = { list: LIST as unknown[] | null, asked: 0 };
  const modelsFetch = (async (url: string | URL | Request) => {
    expect(String(url)).toBe(OPENCODE_MODELS_URL);
    opencode.asked += 1;
    if (!opencode.list) throw new Error('getaddrinfo ENOTFOUND');
    return Response.json({ object: 'list', data: opencode.list });
  }) as typeof fetch;
  const h = await harness({ PANEL_OPERATORS: `${OWNER},${VIEWER}=viewer` }, pgUrl ? await pgRepo(pgUrl) : undefined, { modelsFetch });
  open.push(h);
  return { h, opencode };
}

describe('what counts as free', () => {
  const ids = (list: unknown[]) => freeModelsOf({ data: list }).map((m) => m.id);
  it('the free ones of the list, and never the paid one with nearly the same name', () => {
    expect(ids(LIST)).toEqual([PICKLE, DEEPSEEK, EMBER]);
  });
  it('an id that says free with any price on it is not, nor a price of nothing on an id that doesn’t say so', () => {
    expect(ids([model('x-free', 'X Free', { price: 0.01 })])).toEqual([]);
    expect(ids([model('x', 'X Free')])).toEqual([]);
    // paid past some length, paid to read from its cache, or no price said at all
    expect(ids([model('x-free', 'X', { cost: { text: { input: { price: 0, overrides: [{ when: {}, price: 0.3 }] }, output: { price: 0 } } } })])).toEqual([]);
    expect(ids([model('x-free', 'X', { cost: { text: { input: { price: 0, cache: { read: 0.1 } }, output: { price: 0 } } } })])).toEqual([]);
    for (const cost of [{}, { text: {} }, { text: { input: { price: '0' }, output: { price: 0 } } }]) expect(ids([model('x-free', 'X', { cost })])).toEqual([]);
  });
  it('one that can’t be an agent is left out, and a broken line harms nothing', () => {
    expect(ids([model('jev-1.13-free', 'Jev', { type: 'decision' }), model('y-free', 'Y', { tools: false }), null, 3, {}, model('../x-free', 'Z'), model('z-free', 'Z')])).toEqual(['opencode/z-free']);
    for (const bad of [null, {}, { data: 'x' }]) expect(() => freeModelsOf(bad)).toThrow();
  });
});

const pgUrl = await pgSchemaUrl();
for (const [name, url] of [['memory', undefined], ...(pgUrl ? [['postgres', pgUrl] as const] : [])] as [string, string | undefined][]) {
  it(`the owner chooses, it is written down, and everyone can read it (${name})`, async () => {
    const { h } = await start(url);
    const get = () => h.call('GET', '/v1/free-models');
    // nothing chosen: the apps are told so, and their built-in list holds
    expect((await get()).json).toEqual({ first: null, second: null });
    const a = await admin(h, OWNER);
    const before = (await a.call('GET', '/v1/admin/models')).json;
    expect(before).toMatchObject({ choice: null, builtIn: FREE_MODELS_PREFERRED.slice(0, 2), gone: [], readAt: expect.any(Number) });
    expect(before.models).toEqual([{ id: PICKLE, name: 'Big Pickle' }, { id: DEEPSEEK, name: 'DeepSeek V4.1 Flash 1214 Free' }, { id: EMBER, name: 'Muse Ember 1.1 Free' }]);

    const saved = await a.call('POST', '/v1/admin/models', { first: DEEPSEEK, second: EMBER });
    expect([saved.status, saved.json.choice]).toEqual([200, { first: DEEPSEEK, second: EMBER, changedBy: OWNER, changedAt: expect.any(Number) }]);
    expect((await a.call('POST', '/v1/admin/models', { first: EMBER, second: null })).json.choice).toMatchObject({ first: EMBER, second: null });

    // the public answer: the two ids, nothing of who chose them, kept a while, and one the apps trust
    const r = await get();
    expect([r.status, r.json, r.res.headers.get('cache-control')]).toEqual([200, { first: EMBER, second: null }, 'public, max-age=300']);
    expect(readFreeModelChoices(r.json)).toEqual([EMBER]);
    const log = (await a.call('GET', '/v1/admin/audit')).json.items.filter((x: { action: string }) => x.action === 'models.free_default');
    expect(log).toHaveLength(2);
    expect(log.find((x: { detail: { first: string } }) => x.detail.first === EMBER)).toMatchObject({ operator: OWNER, targetId: EMBER, detail: { first: EMBER, second: null, was: { first: DEEPSEEK, second: EMBER } } });
  });
}

describe('what it refuses', () => {
  it('the paid model, one OpenCode doesn’t offer, the same one twice, and a broken body: nothing changes', async () => {
    const { h } = await start();
    const a = await admin(h, OWNER);
    const post = (first: unknown, second: unknown = null) => a.call('POST', '/v1/admin/models', { first, second });
    for (const [first, second] of [['opencode/muse-ember-1.1', null], ['opencode/nowhere-free', null], [EMBER, 'opencode/muse-ember-1.1'], ['muse-ember-1.1-free', null], ['', null], [EMBER, '']]) {
      const r = await post(first, second);
      expect([r.status, r.json.error.code], `${first} ${second}`).toEqual([400, 'modelNotFree']);
    }
    expect((await post(EMBER, EMBER)).json.error.code).toBe('modelTwice');
    for (const first of [null, 3, 'x'.repeat(200)]) expect((await post(first)).status).toBe(400);
    expect((await h.call('GET', '/v1/free-models')).json).toEqual({ first: null, second: null });
    expect(await h.ctx.repo.panelAudit.count({ action: 'models.free_default' })).toBe(0);
  });

  it('a viewer sees it and can’t change it; anyone else gets nothing', async () => {
    const { h } = await start();
    const v = await admin(h, VIEWER);
    expect((await v.call('GET', '/v1/admin/models')).status).toBe(200);
    const r = await v.call('POST', '/v1/admin/models', { first: EMBER, second: null });
    expect([r.status, r.json.error.code]).toEqual([403, 'readOnly']);
    for (const method of ['GET', 'POST']) expect((await h.call(method, '/v1/admin/models', method === 'POST' ? { body: { first: EMBER, second: null } } : {})).status).toBe(401);
    const customer = await h.signIn('someone@example.com');
    expect((await h.call('POST', '/v1/admin/models', { token: customer, headers: { 'x-panel-token': v.panelToken }, body: { first: EMBER, second: null } })).status).toBe(404);
    expect(await h.ctx.repo.freeModels.count({})).toBe(0);
  });
});

describe('OpenCode’s list', () => {
  it('is asked for once in a while, and a chosen model that is gone from it is said', async () => {
    const { h, opencode } = await start();
    const a = await admin(h, OWNER);
    await a.call('POST', '/v1/admin/models', { first: EMBER, second: DEEPSEEK });
    await a.call('GET', '/v1/admin/models');
    expect(opencode.asked).toBe(1);
    // the free time of Muse Ember is over: only the paid one is left
    opencode.list = LIST.filter((m) => m.id !== 'muse-ember-1.1-free');
    h.advance(LIST_FOR_MS);
    const page = (await a.call('GET', '/v1/admin/models')).json;
    expect(opencode.asked).toBe(2);
    expect(page.gone).toEqual([EMBER]);
    expect(page.choice.first).toBe(EMBER);
    // the apps still read it: each skips what it doesn't have and takes the second
    expect((await h.call('GET', '/v1/free-models')).json).toEqual({ first: EMBER, second: DEEPSEEK });
  });

  it('can’t be read: the choice still shows, no model is called gone, and nothing can be changed blind', async () => {
    const { h, opencode } = await start();
    const a = await admin(h, OWNER);
    await a.call('POST', '/v1/admin/models', { first: EMBER, second: null });
    h.advance(LIST_FOR_MS);
    for (const list of [null, 'nonsense' as unknown as unknown[]]) {
      opencode.list = list;
      expect((await a.call('GET', '/v1/admin/models')).json).toMatchObject({ models: null, readAt: null, gone: [], choice: { first: EMBER } });
    }
    const r = await a.call('POST', '/v1/admin/models', { first: DEEPSEEK, second: null });
    expect([r.status, r.json.error.code]).toEqual([502, 'modelListDown']);
    expect((await h.call('GET', '/v1/free-models')).json.first).toBe(EMBER);
  });
});
