/** What a request's body may weigh: anyone can send one, so it is refused before it fills the server's memory (http/app.ts `BODY_MAX`). */
import { describe, expect, it, vi } from 'vitest';
import { CLOUD_PHOTO_PICTURES_MAX_CHARS, SEALED_MAX } from '@appubot/protocol';
import { FakePhotos } from '../src/adapters/photo/fake';
import { harness, subscribe, type Harness } from './helpers';

const MB = 1024 * 1024;

/** a body of `total` bytes, sent in pieces with no length said ahead; `read`: how much of it the server took */
function pieces(total: number) {
  const piece = new Uint8Array(64 * 1024).fill(97);
  let read = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(c) { if (read >= total) { c.close(); return; } read += piece.length; c.enqueue(piece); },
  }, { highWaterMark: 0 });
  return { body, read: () => read };
}

describe('the size of a request', () => {
  // each reads its body its own way: the API's JSON, the raw text of a signed webhook, the panel's JSON, a page's sign-in
  for (const path of ['/v1/auth/otp/request', '/v1/auth/app/poll', '/v1/webhooks/edfapay', '/v1/webhooks/cranl', '/v1/admin/login', '/v1/hosts/enrol', '/v1/computer/heartbeat', '/sign-in/otp/request']) {
    it(`stops reading a body that is too large, with nobody signed in: ${path}`, async () => {
      const h = await harness({ CRANL_WEBHOOK_SECRET: 'w', PANEL_OPERATORS: 'op@example.com' });
      const big = pieces(20 * MB);
      const r = await h.app.request(path, { method: 'POST', body: big.body, duplex: 'half' } as RequestInit);
      expect(r.status).toBe(400);
      expect(await r.json()).toMatchObject({ error: { code: 'invalid_request', message: 'That request is too large.' } });
      expect(big.read()).toBeLessThan(2 * MB);
    });
  }

  it('refuses one whose length says so without reading it', async () => {
    const h = await harness();
    const big = pieces(20 * MB);
    const r = await h.app.request('/v1/auth/otp/request', { method: 'POST', headers: { 'content-length': String(20 * MB) }, body: big.body, duplex: 'half' } as RequestInit);
    expect(r.status).toBe(400);
    expect(big.read()).toBe(0);
  });

  it('still takes the largest there are: a full sealed shelf, and a photo’s pictures', async () => {
    const h = await harness({ PHOTO_PROVIDER: 'fake' });
    const { token } = await subscribe(h);
    expect((await h.call('POST', '/v1/sealed', { token, body: { rev: 0, data: 'x'.repeat(SEALED_MAX) } })).json).toMatchObject({ stored: true });
    const picture = `data:image/png;base64,${'A'.repeat(CLOUD_PHOTO_PICTURES_MAX_CHARS / 2)}`;
    expect((await h.call('POST', '/v1/photos/make', { token, body: { prompt: 'a cat', pictures: [picture] } })).status).toBe(200);
  });
});

describe('the memory photos may take', () => {
  /** a gate the provider waits at, and one account for each email */
  async function making(...emails: string[]) {
    const photo = new FakePhotos();
    const h = await harness({}, undefined, { photo });
    let open!: () => void;
    photo.gate = new Promise((r) => { open = r; });
    return { h, photo, open, tokens: await Promise.all(emails.map((e) => h.signIn(e))) };
  }
  const send = (h: Harness, token: string | null, body: BodyInit, length?: number) => h.app.request('/v1/photos/make', {
    method: 'POST', body, duplex: 'half', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(length ? { 'content-length': String(length) } : {}) },
  } as RequestInit);
  const large = JSON.stringify({ prompt: 'a cat', pictures: [`data:image/png;base64,${'A'.repeat(20 * MB)}`] });
  /** `large`, and whether any of it was read */
  function watched() {
    let read = false;
    const body = new ReadableStream<Uint8Array>({ pull(c) { read = true; c.enqueue(new TextEncoder().encode(large)); c.close(); } }, { highWaterMark: 0 });
    return { body, read: () => read };
  }

  it('reads nothing from someone who isn’t signed in, whether or not the length is said', async () => {
    const { h } = await making();
    for (const length of [undefined, 20 * MB]) {
      const big = pieces(20 * MB);
      expect((await send(h, null, big.body, length)).status).toBe(401);
      expect(big.read()).toBe(0);
    }
  });

  it('reads nothing of a fifth photo while four are under way', async () => {
    const { h, photo, open, tokens: [token] } = await making('you@example.com');
    const four = [1, 2, 3, 4].map(() => h.call('POST', '/v1/photos/make', { token, body: { prompt: 'a cat' } }));
    await expect.poll(() => photo.asked.length).toBe(4);
    const big = pieces(20 * MB);
    expect((await send(h, token!, big.body, 20 * MB)).status).toBe(429);
    expect(big.read()).toBe(0);
    open();
    expect((await Promise.all(four)).map((r) => r.status)).toEqual([200, 200, 200, 200]);
  });

  it('refuses a request of countless small pieces before taking it apart: they would fill the memory many times over', async () => {
    const { h, open, tokens: [token] } = await making('you@example.com');
    const parse = vi.spyOn(JSON, 'parse');
    try {
      for (const body of [`[${'{},'.repeat(1_000_000)}{}]`, `{"prompt":"a cat","x":${'['.repeat(1_000_000)}`, `{"prompt":"a cat","pictures":[${'"",'.repeat(1_000_000)}""]}`]) {
        const r = await send(h, token!, body, body.length);
        expect(r.status).toBe(400);
        expect(parse.mock.calls.some(([x]) => String(x).length > MB)).toBe(false);
      }
    } finally { parse.mockRestore(); }
    // the longest prompt there may be, all commas and brackets, is still one
    open();
    expect((await h.call('POST', '/v1/photos/make', { token, body: { prompt: ',[{"'.repeat(2000), pictures: Array(8).fill('data:image/png;base64,AAAA') } })).status).toBe(200);
  });

  it('holds two of the largest at once, for everyone together: the next waits unread, and small ones pass it', async () => {
    const { h, photo, open, tokens: [a, b, c] } = await making('a@example.com', 'b@example.com', 'c@example.com');
    const two = [send(h, a!, large, large.length), send(h, b!, large, large.length)];
    await expect.poll(() => photo.asked.length).toBe(2);
    const third = watched();
    const waits = send(h, c!, third.body, large.length);
    const small = h.call('POST', '/v1/photos/make', { token: c, body: { prompt: 'a cup' } });
    await expect.poll(() => photo.asked.length).toBe(3);
    expect(photo.asked[2]!.prompt).toBe('a cup');
    expect(third.read()).toBe(false);
    open();
    expect((await Promise.all([...two, waits])).map((r) => r.status)).toEqual([200, 200, 200]);
    expect((await small).status).toBe(200);
    expect(third.read()).toBe(true);
  });
});
