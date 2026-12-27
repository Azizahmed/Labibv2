import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CloudPhotoAllowance, CloudPhotoMakeRequest, PhotoSettings } from '@appubot/protocol';
import { madeWords, registerPhotoTool } from '../src/bridge';
import { createPhotosHost, envNameOf, photoName, pictureKind, type PhotosServer } from '../src/host';
import { forgetModels } from '../src/services';

const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(40, 1)]);
const KEY = 'sk-or-v1-verysecretkey';
const ASK = { prompt: 'a cat', count: 1, pictures: [] as string[] };
const WHO = { botId: 'bot_1', threadId: 'th_1' };

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'photos-')); mkdirSync(join(dir, 'ws')); forgetModels(); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function setup(answer: () => Response = () => Response.json({ data: [{ b64_json: PNG.toString('base64') }] }), server?: PhotosServer) {
  type Item = { id: string; kind: string; name: string; envName: string; secrets: string[]; key: string };
  const items: Item[] = [];
  let settings: { photos?: PhotoSettings } = {};
  let clock = new Date(2026, 11, 27, 12).getTime();
  const asked: string[] = [];
  const warned: string[] = [];
  const sent: unknown[][] = [];
  const rescaffold = vi.fn();
  const core = {
    paths: { dataDir: dir },
    deps: { fetch: (async (url: string) => { asked.push(url); return url.endsWith('/images/models') ? Response.json({ data: [] }) : answer(); }) as unknown as typeof fetch },
    log: { warn: (...a: unknown[]) => { warned.push(a.join(' ')); } },
    store: { settings: { get: () => settings, set: (v: typeof settings) => { settings = v; } } },
    s: {
      settings: { get: () => settings, update: () => settings },
      vault: {
        list: () => ({ items }),
        save: (i: { id?: string; kind: 'apiKey'; name: string; envName: string; secrets?: { key: string } }) => {
          const old = items.find((x) => x.id === i.id);
          if (old) old.key = i.secrets!.key; else items.push({ id: `v${items.length}`, kind: i.kind, name: i.name, envName: i.envName, secrets: ['key'], key: i.secrets!.key });
        },
        delete: (id: string) => { items.splice(items.findIndex((i) => i.id === id), 1); },
        reveal: (id: string) => ({ value: items.find((i) => i.id === id)!.key }),
      },
      bots: { get: (id: string) => (id === 'bot_1' ? { id, workspace: join(dir, 'ws') } : undefined), rescaffold },
      files: { checkDeliverablePath: (p: string) => p, sendToDevices: (...a: unknown[]) => { sent.push(a); } },
    },
  };
  const make = () => createPhotosHost(core, { fail: (code, m) => Object.assign(new Error(m), { code }), now: () => clock, ...(server ? { server } : {}) });
  return { host: make(), again: make, core, items, asked, warned, sent, rescaffold, settings: () => settings, nextDay: () => { clock += 86_400_000; } };
}

describe('keys and picks', () => {
  it('keeps a key in the Vault only, puts the first in use, and tells the agents', async () => {
    const t = setup();
    expect(t.host.offered('claude')).toBe(false);
    expect(t.host.save({ service: 'openrouter', key: ` ${KEY} ` })).toMatchObject({ use: 'openrouter', openrouter: { hasKey: true }, muse: { hasKey: false } });
    expect(t.items).toMatchObject([{ envName: envNameOf('openrouter'), key: KEY }]);
    expect(JSON.stringify([t.settings(), await t.host.get()])).not.toContain('secretkey');
    expect(t.rescaffold).toHaveBeenCalledTimes(1);
    expect(t.host.offered('claude')).toBe(true);
    expect(t.host.offered('codex')).toBe(false);
    expect(t.host.offered('antigravity-acp')).toBe(false);
    expect(t.host.keys()).toEqual([KEY]);
  });

  it('a second key replaces nothing in use; removing the one in use moves to the other, then to none', () => {
    const t = setup();
    t.host.save({ service: 'openrouter', key: KEY });
    expect(t.host.save({ service: 'muse', key: 'LLM|1|2' }).use).toBe('openrouter');
    expect(t.host.remove({ service: 'openrouter' }).use).toBe('muse');
    expect(t.host.remove({ service: 'muse' }).use).toBeUndefined();
    expect(t.host.offered('claude')).toBe(false);
    expect(t.rescaffold).toHaveBeenCalledTimes(2);
  });

  it('saves a model and goes back to the default; no service without a key; no key with a space', () => {
    const t = setup();
    expect(t.host.save({ service: 'openrouter', model: 'a/b' }).openrouter.model).toBe('a/b');
    expect(t.host.save({ service: 'openrouter', model: null }).openrouter.model).toBeUndefined();
    expect(() => t.host.use({ service: 'muse' })).toThrow(/Save a key/);
    expect(() => t.host.save({ service: 'muse', key: 'two words' })).toThrow(/no spaces/);
  });

  it('checks a key, and says why it was refused without showing it', async () => {
    const t = setup(() => Response.json({ error: { message: `No user for ${KEY}` } }, { status: 401 }));
    expect(await t.host.test({ service: 'openrouter' })).toEqual({ ok: false, why: 'setup' });
    t.host.save({ service: 'openrouter', key: KEY });
    const r = await t.host.test({ service: 'openrouter' });
    expect(r).toMatchObject({ ok: false, why: 'auth' });
    expect(JSON.stringify([r, t.warned])).not.toContain('secretkey');
  });
});

describe('making a photo', () => {
  it('saves it in the outbox under a free name and hands it to the chat', async () => {
    const t = setup();
    t.host.save({ service: 'openrouter', key: KEY });
    const r = await t.host.make(WHO, { ...ASK, count: 2, name: '../قطة جميلة.png', caption: 'هنا' });
    expect(readdirSync(join(dir, 'ws', 'outbox')).sort()).toEqual(['قطة-جميلة-2.png', 'قطة-جميلة.png']);
    expect(readFileSync(r.paths[0]!).equals(PNG)).toBe(true);
    expect(t.sent.map((s) => s.slice(1))).toEqual([['هنا', 'th_1', true], ['هنا', 'th_1', true]]);
    expect(r).toMatchObject({ model: 'google/gemini-3.1-flash-image', left: 28 });
  });

  it('stops at the day’s limit, also after a restart, and starts again the next day', async () => {
    const t = setup();
    t.host.save({ service: 'openrouter', key: KEY });
    t.host.use({ perDay: 2 });
    await t.host.make(WHO, { ...ASK });
    await expect(t.host.make(WHO, { ...ASK, count: 2 })).rejects.toThrow(/Only 1 more photo today/);
    await t.host.make(WHO, { ...ASK });
    const before = t.asked.length;
    await expect(t.again().make(WHO, { ...ASK })).rejects.toMatchObject({ code: 'forbidden' });
    expect(t.asked.length).toBe(before);
    t.nextDay();
    expect((await t.host.make(WHO, { ...ASK })).left).toBe(1);
  });

  it('two at once can’t pass the limit together', async () => {
    const t = setup();
    t.host.save({ service: 'openrouter', key: KEY });
    t.host.use({ perDay: 1 });
    const r = await Promise.allSettled([t.host.make(WHO, { ...ASK }), t.host.make(WHO, { ...ASK })]);
    expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('gives a refused photo back to the day, and counts one that may have been paid for', async () => {
    const no = setup(() => Response.json({ error: { message: 'no credits' } }, { status: 402 }));
    no.host.save({ service: 'openrouter', key: KEY });
    await expect(no.host.make(WHO, { ...ASK })).rejects.toThrow(/no credit left/);
    expect((await no.host.get()).today).toBe(0);
    rmSync(join(dir, 'photos-day.json'), { force: true });
    const empty = setup(() => Response.json({ data: [] }));
    empty.host.save({ service: 'openrouter', key: KEY });
    await expect(empty.host.make(WHO, { ...ASK })).rejects.toMatchObject({ code: 'unavailable' });
    expect((await empty.host.get()).today).toBe(1);
  });

  it('says so with no service, and refuses what isn’t a picture', async () => {
    const t = setup();
    await expect(t.host.make(WHO, { ...ASK })).rejects.toThrow(/Settings › Photos/);
    t.host.save({ service: 'openrouter', key: KEY });
    const notes = join(dir, 'ws', 'secret.png');
    writeFileSync(notes, 'just some words, long enough to look at');
    await expect(t.host.make(WHO, { ...ASK, pictures: [notes] })).rejects.toThrow(/Not a PNG/);
    expect((await t.host.get()).today).toBe(0);
  });

  it('never writes through an outbox that leads elsewhere', async () => {
    const t = setup();
    t.host.save({ service: 'openrouter', key: KEY });
    mkdirSync(join(dir, 'elsewhere'));
    symlinkSync(join(dir, 'elsewhere'), join(dir, 'ws', 'outbox'), 'junction');
    await expect(t.host.make(WHO, { ...ASK })).rejects.toThrow(/leads out/);
    expect(readdirSync(join(dir, 'elsewhere'))).toEqual([]);
  });
});

it('names and kinds', () => {
  expect(photoName(undefined)).toBe('photo');
  expect(photoName('../../etc/passwd')).toBe('etc-passwd');
  expect(photoName('شعار.PNG')).toBe('شعار');
  expect(pictureKind(PNG)?.ext).toBe('png');
  expect(pictureKind(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">'))).toBeUndefined();
});

it('the tool sends one call, and tells the agent not to send the photo again', async () => {
  let run!: (a: Record<string, unknown>) => Promise<{ content: { text: string }[]; isError?: boolean }>;
  const call = vi.fn(async () => ({ paths: ['/w/outbox/cat.png'], model: 'm', left: 3 }));
  registerPhotoTool((name, _d, r) => { expect(name).toBe('generate_photo'); run = r as typeof run; }, call);
  expect((await run({ prompt: 'a cat' })).content[0]!.text).toMatch(/in the chat now[\s\S]*cat\.png[\s\S]*Don't send it again/);
  expect(call).toHaveBeenCalledWith('agent.photos.make', { prompt: 'a cat' });
  call.mockRejectedValueOnce(new Error('The day is used up'));
  expect(await run({ prompt: 'x' })).toMatchObject({ isError: true, content: [{ text: 'Error: The day is used up' }] });
  expect(madeWords({ paths: ['a', 'b'], model: 'm', left: 0, missed: 'busy' })).toContain('The rest couldn\'t be made: busy');
});

describe('the photos an account includes', () => {
  const allowance = (remaining: number, available = true): CloudPhotoAllowance => ({
    available, remaining, free: { photos: 10, used: 10 - remaining }, bought: { photos: 0, used: 0 }, pack: { photos: 100, price: { amount: 1000, currency: 'SAR', display: 'SAR 10', interval: 'once', taxInclusive: true } },
  });
  const refuse = (code: string, message = 'no') => Object.assign(new Error(message), { code });
  function labib(o: { left?: number; available?: boolean } = {}) {
    const st = { in: true, left: o.left ?? 10, available: o.available ?? true, fail: null as Error | null, asked: [] as CloudPhotoMakeRequest[] };
    const server: PhotosServer = {
      signedIn: () => st.in,
      allowance: async () => { if (st.fail) throw st.fail; return allowance(st.left, st.available); },
      make: async (req) => {
        st.asked.push(req);
        if (st.fail) throw st.fail;
        if (st.left <= 0) throw refuse('photo_allowance_ended');
        st.left--;
        return { photo: PNG.toString('base64'), model: 'meta/muse-image-2', allowance: allowance(st.left) };
      },
    };
    return { st, server };
  }

  it('makes photos with no key at all, and counts none against the day’s own limit', async () => {
    const { st, server } = labib();
    const t = setup(undefined, server);
    expect(t.host.offered('claude')).toBe(true);
    expect(t.host.offered('codex')).toBe(false);
    const r = await t.host.make(WHO, { ...ASK, count: 3, shape: '1:1' });
    expect(r).toMatchObject({ model: 'meta/muse-image-2', left: 7, included: true });
    expect(r.paths).toHaveLength(3);
    expect(t.sent).toHaveLength(3);
    expect(st.asked[0]).toEqual({ prompt: 'a cat', shape: '1:1' });
    expect(t.asked).toEqual([]);
    expect(await t.host.get()).toMatchObject({ signedIn: true, today: 0, included: { remaining: 7 } });
    expect(madeWords(r)).toContain('7 left of the photos in the user\'s Labib plan');
  });

  it('uses the person’s own key once one is in use, and the included ones again when it is taken off', async () => {
    const { st, server } = labib();
    const t = setup(undefined, server);
    t.host.save({ service: 'openrouter', key: KEY });
    expect((await t.host.make(WHO, ASK)).included).toBeUndefined();
    expect(st.asked).toEqual([]);
    t.host.use({ service: null });
    expect((await t.host.make(WHO, ASK)).included).toBe(true);
    // the tool was there all along: nothing to tell the agents
    expect(t.rescaffold).not.toHaveBeenCalled();
  });

  it('says what to do when they are used up, and keeps those that were made', async () => {
    const { server } = labib({ left: 1 });
    const t = setup(undefined, server);
    const some = await t.host.make(WHO, { ...ASK, count: 2 });
    expect(some.paths).toHaveLength(1);
    expect(some.missed).toContain('Settings › Billing');
    await expect(t.host.make(WHO, ASK)).rejects.toMatchObject({ code: 'unavailable', message: expect.stringContaining('buy more in Settings › Billing') });
  });

  it('passes on why a request was turned down, and refuses pictures too large together', async () => {
    const { st, server } = labib();
    const t = setup(undefined, server);
    st.fail = refuse('invalid_request', 'The photo service turned this request down: a real person');
    await expect(t.host.make(WHO, ASK)).rejects.toMatchObject({ code: 'invalid_params', message: expect.stringContaining('a real person') });
    const big = join(dir, 'big.png');
    writeFileSync(big, Buffer.concat([PNG, Buffer.alloc(10_000_000)]));
    st.asked.length = 0;
    await expect(t.host.make(WHO, { ...ASK, pictures: [big, big] })).rejects.toMatchObject({ code: 'invalid_params' });
    expect(st.asked).toEqual([]);
  });

  it('gives no agent the tool when the server has none, or nobody is signed in', async () => {
    const { st, server } = labib({ available: false });
    const t = setup(undefined, server);
    await vi.waitFor(() => expect(t.host.offered('claude')).toBe(false));
    expect(t.rescaffold).toHaveBeenCalledTimes(1);
    // turned on there since, and read by the settings page
    st.available = true;
    await t.host.get(true);
    expect(t.host.offered('claude')).toBe(true);
    st.in = false;
    t.host.accountChanged();
    expect(t.host.offered('claude')).toBe(false);
    await expect(t.host.make(WHO, ASK)).rejects.toMatchObject({ code: 'unavailable', message: expect.stringContaining('signs in to Labib') });
    // a server from before them
    const old = labib();
    old.st.fail = refuse('not_found');
    const u = setup(undefined, old.server);
    await vi.waitFor(() => expect(u.host.offered('claude')).toBe(false));
  });
});
