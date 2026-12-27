import { beforeEach, describe, expect, it } from 'vitest';
import { callJson, PhotoError, scrub } from '../src/http';
import { forgetModels, SERVICES } from '../src/services';

const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(40, 1)]);
const MODELS = { data: [
  { id: 'google/gemini-3.1-flash-image', name: 'Nano Banana 2', supported_parameters: { aspect_ratio: { values: ['1:1', '16:9'] }, input_references: {} } },
  { id: 'words/only', name: 'Words only', supported_parameters: { aspect_ratio: { values: ['1:1'] } } },
  { id: 'some/vector-model', name: 'Drawings', supported_parameters: {} },
] };
type Sent = { url: string; auth?: string; body?: Record<string, unknown>; redirect?: string };

function service(answer: (url: string) => Response) {
  const sent: Sent[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    sent.push({ url, auth: (init.headers as Record<string, string>).authorization, body: init.body ? JSON.parse(init.body as string) : undefined, redirect: init.redirect });
    return answer(url);
  }) as unknown as typeof fetch;
  return { sent, call: { key: 'sk-or-v1-verysecretkey', fetch: fake, timeoutMs: 1000 } };
}
const ok = (url: string) => Response.json(url.endsWith('/images/models') ? MODELS : { data: [{ b64_json: PNG.toString('base64') }] });
const kindOf = (p: Promise<unknown>) => p.then(() => 'none', (e: PhotoError) => e.kind);

beforeEach(forgetModels);

describe('OpenRouter', () => {
  it('sends the words, the shape and the pictures, and gives the photo back', async () => {
    const { sent, call } = service(ok);
    const photo = await SERVICES.openrouter.make(call, { model: 'google/gemini-3.1-flash-image', prompt: 'a cat', shape: '16:9', pictures: ['data:image/png;base64,AA=='] });
    expect(photo.equals(PNG)).toBe(true);
    const made = sent.find((s) => s.url === 'https://openrouter.ai/api/v1/images')!;
    expect(made.auth).toBe('Bearer sk-or-v1-verysecretkey');
    expect(made.redirect).toBe('error');
    expect(made.body).toMatchObject({ model: 'google/gemini-3.1-flash-image', prompt: 'a cat', n: 1, aspect_ratio: '16:9', input_references: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AA==' } }] });
  });

  it('asks for the list without the key, and once', async () => {
    const { sent, call } = service(ok);
    await SERVICES.openrouter.models(call);
    expect((await SERVICES.openrouter.models(call)).map((m) => m.id)).toEqual(['google/gemini-3.1-flash-image', 'words/only']);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.auth).toBeUndefined();
  });

  it('says a shape in words when the model doesn’t take it', async () => {
    const { sent, call } = service(ok);
    await SERVICES.openrouter.make(call, { model: 'words/only', prompt: 'a cat', shape: '9:16', pictures: [] });
    expect(sent.at(-1)!.body).not.toHaveProperty('aspect_ratio');
    expect(sent.at(-1)!.body!.prompt).toContain('9:16');
  });

  it('refuses a picture for a model of words only, before anything is paid for', async () => {
    const { sent, call } = service(ok);
    expect(await kindOf(SERVICES.openrouter.make(call, { model: 'words/only', prompt: 'x', pictures: ['data:,'] }))).toBe('rejected');
    expect(sent.some((s) => s.url.endsWith('/images'))).toBe(false);
  });

  it('still makes a photo when the list can’t be read', async () => {
    const { call } = service((url) => (url.endsWith('/models') ? new Response('no', { status: 500 }) : ok(url)));
    expect((await SERVICES.openrouter.make(call, { model: 'a/b', prompt: 'x', shape: '1:1', pictures: [] })).length).toBe(PNG.length);
  });
});

describe('Muse', () => {
  it('turns a shape into pixels, and uses the edits address with pictures', async () => {
    const { sent, call } = service(ok);
    await SERVICES.muse.make(call, { model: 'muse-image-2.0', prompt: 'a cat', shape: '16:9', pictures: [] });
    await SERVICES.muse.make(call, { model: 'muse-image-2.0', prompt: 'a cat', pictures: ['data:image/png;base64,AA=='] });
    expect(sent[0]).toMatchObject({ url: 'https://api.meta.ai/v1/images/generations', body: { size: '2048x1152', model: 'muse-image-2.0' } });
    expect(sent[1]).toMatchObject({ url: 'https://api.meta.ai/v1/images/edits', body: { images: [{ image_url: 'data:image/png;base64,AA==' }] } });
    expect(sent[1]!.body).not.toHaveProperty('size');
  });
});

describe('failures', () => {
  it.each([
    [401, { error: { message: 'User not found.' } }, 'auth'],
    [402, { error: { message: 'Insufficient credits' } }, 'credit'],
    [403, { error: { message: 'Muse Image is not available in your country' } }, 'region'],
    [429, {}, 'busy'], [503, {}, 'server'], [400, { error: { message: 'bad prompt' } }, 'rejected'],
  ] as const)('%i is told apart', async (status, body, kind) => {
    const { call } = service(() => Response.json(body, { status }));
    expect(await kindOf(callJson(call, 'https://x.test/'))).toBe(kind);
  });

  it('never carries the key', async () => {
    const { call } = service(() => Response.json({ error: { message: 'Bad key sk-or-v1-verysecretkey, or sk-other12345678' } }, { status: 401 }));
    const e = await callJson(call, 'https://x.test/').catch((x: Error) => x) as Error;
    expect(e.message).not.toMatch(/verysecretkey|other12345678/);
    expect(scrub('LLM|123456789|abcdef', '')).toBe('•••');
  });

  it('an answer with no photo, no JSON, no network, or too late', async () => {
    const s = (r: () => Response) => ({ ...service(r).call });
    expect(await kindOf(SERVICES.muse.make(s(() => Response.json({ data: [] })), { model: 'm', prompt: 'x', pictures: [] }))).toBe('reply');
    expect(await kindOf(callJson(s(() => new Response('<html>')), 'https://x.test/'))).toBe('reply');
    expect(await kindOf(callJson(s(() => { throw new TypeError('down'); }), 'https://x.test/'))).toBe('network');
    const slow = ((_: string, init: RequestInit) => new Promise((_r, no) => init.signal!.addEventListener('abort', () => no(new Error('aborted'))))) as unknown as typeof fetch;
    expect(await kindOf(callJson({ key: 'k', fetch: slow, timeoutMs: 20 }, 'https://x.test/'))).toBe('timeout');
  });
});
