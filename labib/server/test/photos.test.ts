import { describe, expect, it } from 'vitest';
import { PhotoError } from '@labib/photos';
import { FakePhotos } from '../src/adapters/photo/fake';
import { OpenRouterPhotos } from '../src/adapters/photo/openrouter';
import { loadConfig } from '../src/config';
import { backendTokenFor } from '../src/context';
import { PLANS } from '../src/plans';
import { harness, subscribe, type Harness } from './helpers';

const DAY = 86_400_000;
async function making(env: Record<string, string> = {}) {
  const photo = new FakePhotos();
  return { h: await harness(env, undefined, { photo }), photo };
}
const make = (h: Harness, token: string, body: Record<string, unknown> = { prompt: 'قهوة على طاولة خشب' }) => h.call('POST', '/v1/photos/make', { token, body });
const left = async (h: Harness, token: string) => (await h.call('GET', '/v1/photos/allowance', { token })).json;
const makeMany = async (h: Harness, token: string, n: number) => { for (let i = 0; i < n; i++) expect((await make(h, token)).status).toBe(200); };

describe('included photos: the allowance', () => {
  it('gives every account 10 photos once, and says what 100 more cost', async () => {
    const { h } = await making();
    const token = await h.signIn('you@example.com');
    expect(await left(h, token)).toEqual({
      available: true, remaining: 10, free: { photos: 10, used: 0 }, bought: { photos: 0, used: 0 },
      pack: { photos: 100, price: { amount: 1000, currency: 'SAR', display: 'SAR 10', interval: 'once', taxInclusive: true } },
    });
    expect((await h.call('GET', '/v1/photos/allowance')).status).toBe(401);
    expect((await h.call('POST', '/v1/photos/make', { body: { prompt: 'x' } })).status).toBe(401);
  });

  it('makes a photo, counts it, and stops at the last one', async () => {
    const { h, photo } = await making({ PHOTO_FREE_COUNT: '2' });
    const token = await h.signIn('you@example.com');
    const other = await h.signIn('b@example.com');
    const r = await make(h, token, { prompt: 'a cup', shape: '1:1', pictures: ['data:image/png;base64,AAAA'] });
    expect(r.status).toBe(200);
    expect(Buffer.from(r.json.photo, 'base64').readUInt32BE(0)).toBe(0x89504e47);
    expect(r.json).toMatchObject({ model: 'fake-photo', allowance: { remaining: 1, free: { photos: 2, used: 1 } } });
    expect(photo.asked).toEqual([{ prompt: 'a cup', shape: '1:1', pictures: ['data:image/png;base64,AAAA'] }]);
    await make(h, token);
    const over = await make(h, token);
    expect([over.status, over.json.error.code]).toEqual([402, 'photo_allowance_ended']);
    expect(photo.asked).toHaveLength(2);
    // another account's are its own; and once per account, a year on too
    expect((await left(h, other)).remaining).toBe(2);
    h.advance(400 * DAY);
    expect((await make(h, await h.signIn('you@example.com'))).status).toBe(402);
  });

  it('never gives the last photo to two at once, and allows four under way', async () => {
    const { h, photo } = await making({ PHOTO_FREE_COUNT: '1' });
    const token = await h.signIn('you@example.com');
    const both = await Promise.all([make(h, token), make(h, token)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 402]);
    const { h: h2, photo: p2 } = await making();
    const t2 = await h2.signIn('you@example.com');
    let open!: () => void;
    p2.gate = new Promise((r) => { open = r; });
    const four = [1, 2, 3, 4].map(() => make(h2, t2));
    await expect.poll(() => p2.asked.length).toBe(4);
    expect((await make(h2, t2)).status).toBe(429);
    open();
    expect((await Promise.all(four)).map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect((await left(h2, t2)).remaining).toBe(6);
    expect(photo.asked).toHaveLength(1);
  });

  it('gives a photo back when none came, and says why without the provider’s key', async () => {
    const { h, photo } = await making();
    const token = await h.signIn('you@example.com');
    photo.failWith = new PhotoError('timeout', 'No answer in 90 seconds.');
    expect((await make(h, token)).json.error.code).toBe('photo_unavailable');
    photo.failWith = new PhotoError('rejected', '400: not allowed');
    const no = await make(h, token);
    expect([no.status, no.json.error.code]).toEqual([400, 'invalid_request']);
    expect(no.json.error.message).toContain('not allowed');
    photo.failWith = new PhotoError('credit', '402: no credit');
    expect((await make(h, token)).status).toBe(503);
    expect(await left(h, token)).toMatchObject({ remaining: 10, free: { used: 0 } });
    await expect.poll(async () => (await h.ctx.repo.alerts.find({})).some((a) => a.id.includes('photos'))).toBe(true);
  });

  it('refuses a picture that is an address, an empty prompt, and pictures too large together', async () => {
    const { h, photo } = await making();
    const token = await h.signIn('you@example.com');
    expect((await make(h, token, { prompt: 'x', pictures: ['http://169.254.169.254/'] })).status).toBe(400);
    expect((await make(h, token, { prompt: '  ' })).status).toBe(400);
    expect((await make(h, token, { prompt: 'x', pictures: Array(3).fill(`data:image/png;base64,${'A'.repeat(9_000_000)}`) })).status).toBe(400);
    expect(photo.asked).toEqual([]);
  });

  it('says photos are off with no provider', async () => {
    const h = await harness();
    const token = await h.signIn('you@example.com');
    expect((await left(h, token)).available).toBe(false);
    expect((await make(h, token)).json.error.code).toBe('photo_unavailable');
    // and sells none
    expect((await h.call('POST', '/v1/photos/checkout', { token, body: {} })).status).toBe(503);
    expect(await h.ctx.repo.payments.count({})).toBe(0);
  });
});

describe('included photos: a plan and packs', () => {
  it('has the owner’s photos per plan', () => {
    expect(Object.fromEntries(Object.values(PLANS).map((p) => [p.id, p.photosMonthly]))).toEqual({ starter: 100, pro: 200, max: 400, ultra: 1000, team: 200, business: 400, scale: 1000 });
  });

  it('takes the plan’s photos first, then the free, then the bought, and starts the month again', async () => {
    const { h } = await making({ PHOTO_FREE_COUNT: '1', PHOTO_PACK_COUNT: '2' });
    const { token } = await subscribe(h, 'you@example.com', { plan: 'starter', interval: 'yearly' });
    const id = (await h.ctx.repo.accounts.one({ email: 'you@example.com' }))!.id;
    const start = (await left(h, token));
    expect(start).toMatchObject({ remaining: 101, plan: { photos: 100, used: 0 } });
    const co = await h.call('POST', '/v1/photos/checkout', { token, body: {} });
    await h.pay(co.json.sessionId);
    await makeMany(h, token, 1);
    expect(await left(h, token)).toMatchObject({ plan: { used: 1 }, free: { used: 0 }, bought: { used: 0 } });
    // the month used up
    await h.ctx.repo.photoUsage.update(id, { planUsed: 100 });
    await makeMany(h, token, 1);
    expect(await left(h, token)).toMatchObject({ remaining: 2, plan: { used: 100 }, free: { used: 1 }, bought: { photos: 2, used: 0 } });
    await makeMany(h, token, 2);
    expect((await make(h, token)).status).toBe(402);
    h.advance(31 * DAY);
    const again = await h.signIn('you@example.com');
    expect(await left(h, again)).toMatchObject({ remaining: 100, plan: { photos: 100, used: 0 }, bought: { used: 2 } });
  });

  it('sells 100 photos for SAR 10, once per paid order, as often as wanted', async () => {
    const { h } = await making();
    const token = await h.signIn('you@example.com');
    const co = await h.call('POST', '/v1/photos/checkout', { token, body: {} });
    expect(co.json.checkoutUrl).toMatch(/^https?:\/\//);
    expect(await h.ctx.repo.payments.get(co.json.sessionId)).toMatchObject({ purpose: 'photo_pack', amount: 1000, status: 'pending', meta: { photos: 100 } });
    expect((await left(h, token)).bought.photos).toBe(0);
    await h.pay(co.json.sessionId);
    await h.pay(co.json.sessionId);
    expect((await left(h, token))).toMatchObject({ remaining: 110, bought: { photos: 100, used: 0 } });
    const two = await h.call('POST', '/v1/photos/checkout', { token, body: {} });
    await h.pay(two.json.sessionId);
    expect((await left(h, token)).remaining).toBe(210);
    const no = await h.call('POST', '/v1/photos/checkout', { token, body: {} });
    await h.pay(no.json.sessionId, { status: 'Declined' });
    expect((await left(h, token)).remaining).toBe(210);
    // the payment page's return says what was added
    const back = await h.call('GET', `/checkout/return?order=${co.json.sessionId}&status=success&lang=en`);
    expect(back.json).toContain('The extra photos are on your account');
    const web = await h.call('GET', `/checkout/return?order=${co.json.sessionId}&status=success&lang=en&to=web`);
    expect([web.status, web.json.includes('href="/app"')]).toEqual([200, true]);
  });

  it('counts a cloud computer’s photos against its owner, and only its own token', async () => {
    const { h } = await making();
    const { token } = await subscribe(h);
    const c = (await h.ctx.repo.computers.find({}))[0]!;
    const bk = backendTokenFor(h.ctx, c.id);
    expect((await make(h, bk)).json.allowance.plan).toMatchObject({ photos: 100, used: 1 });
    expect((await left(h, token)).plan.used).toBe(1);
    expect((await make(h, `${bk.slice(0, -4)}0000`)).status).toBe(401);
    // buying is the person's, never the computer's
    expect((await h.call('POST', '/v1/photos/checkout', { token: bk, body: {} })).status).toBe(401);
  });

  it('a team’s computer spends the team’s month, then its owner’s free photos, and leaves the owner’s own plan alone', async () => {
    const { h } = await making({ PHOTO_FREE_COUNT: '2' });
    const { token } = await subscribe(h, 'boss@example.com');
    const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'team', interval: 'monthly', members: 2, teamName: 'Noon' } });
    await h.pay(co.json.sessionId);
    await h.work();
    const c = (await h.ctx.repo.computers.find({ ownerKind: 'team' }))[0]!;
    const bk = backendTokenFor(h.ctx, c.id);
    expect((await make(h, bk)).json.allowance).toMatchObject({ remaining: 201, plan: { photos: 200, used: 1 } });
    await h.ctx.repo.photoUsage.update(c.ownerId, { planUsed: 200 });
    expect((await make(h, bk)).json.allowance).toMatchObject({ remaining: 1, free: { used: 1 } });
    expect((await left(h, token))).toMatchObject({ plan: { photos: 100, used: 0 }, free: { used: 1 } });
    // one that fails goes back to the owner's free ones, not the plan
    expect((await h.ctx.repo.photoUsage.get(c.ownerId))!.planUsed).toBe(200);
  });
});

describe('included photos: OpenRouter', () => {
  it('asks for the model in the settings with the server’s key, and needs one', async () => {
    const calls: { url: string; auth: string | null; body: any }[] = [];
    const p = new OpenRouterPhotos({ apiKey: 'sk-or-server', model: 'meta/muse-image-2', fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, auth: new Headers(init.headers).get('authorization'), body: init.body ? JSON.parse(String(init.body)) : null });
      return Response.json(url.endsWith('/images/models') ? { data: [{ id: 'meta/muse-image-2', supported_parameters: { aspect_ratio: { values: ['1:1'] }, input_references: {} } }] } : { data: [{ b64_json: 'AAAA' }] });
    }) as unknown as typeof fetch });
    await p.make({ prompt: 'a cup', shape: '1:1', pictures: [] });
    expect(calls.at(-1)).toMatchObject({ url: 'https://openrouter.ai/api/v1/images', auth: 'Bearer sk-or-server', body: { model: 'meta/muse-image-2', prompt: 'a cup', aspect_ratio: '1:1', n: 1 } });
    expect(calls[0]!.auth).toBeNull();
    expect(() => loadConfig({ MEMORY_DB: '1', PHOTO_PROVIDER: 'openrouter' })).toThrow(/OPENROUTER_API_KEY/);
  });
});
