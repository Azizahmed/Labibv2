/** What a request's body may weigh: anyone can send one, so it is refused before it fills the server's memory (http/app.ts `BODY_MAX`). */
import { describe, expect, it } from 'vitest';
import { CLOUD_PHOTO_PICTURES_MAX_CHARS, SEALED_MAX } from '@appubot/protocol';
import { harness, subscribe } from './helpers';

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
