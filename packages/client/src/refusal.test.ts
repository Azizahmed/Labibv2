/** LABIB: the client tells a device the computer dropped (`revoked`) from any other refusal, so the desktop can pair again. */
import { describe, expect, test } from 'vitest';
import { PROTOCOL_VERSION } from '@appubot/protocol';
import { GatewayClient } from './index';
import type { WebSocketLike } from './connect';

class FakeSocket implements WebSocketLike {
  readyState = 1;
  onopen: WebSocketLike['onopen'] = null;
  onmessage: WebSocketLike['onmessage'] = null;
  onerror: WebSocketLike['onerror'] = null;
  onclose: WebSocketLike['onclose'] = null;
  send() {}
  close() { this.readyState = 3; this.onclose?.({ code: 1000, reason: '' }); }
  frame(f: Record<string, unknown>) { this.onmessage?.({ data: JSON.stringify(f) }); }
}

const tick = () => new Promise((r) => setTimeout(r, 0));

async function open() {
  const sockets: FakeSocket[] = [];
  const c = new GatewayClient({
    baseUrl: 'http://127.0.0.1:1', token: 't', device: { id: 'p', name: 'p', platform: 'desktop' }, connectTimeoutMs: 0,
    openSocket: () => { const s = new FakeSocket(); sockets.push(s); queueMicrotask(() => s.onopen?.({})); return s; },
  });
  c.connect();
  await tick();
  return { c, ws: () => sockets.at(-1)! };
}

describe('why the computer refused this device', () => {
  test('a device the computer dropped is `revoked`; any other refusal is `unauthorized`; a hello leaves none', async () => {
    const a = await open();
    expect(a.c.refusal).toBeNull();
    a.ws().frame({ type: 'hello', ok: false, code: 'revoked', error: 'This device was removed from Labib. Pair again.' });
    expect(a.c.state).toBe('unauthorized');
    expect(a.c.refusal).toBe('revoked');
    a.c.close();

    const b = await open();
    b.ws().frame({ type: 'hello', ok: false, code: 'unauthorized', error: 'no' });
    expect(b.c.state).toBe('unauthorized');
    expect(b.c.refusal).toBe('unauthorized');
    b.c.close();

    const ok = await open();
    ok.ws().frame({ type: 'hello', ok: true, serverVersion: '1', protocolVersion: PROTOCOL_VERSION, deviceId: 'd', role: 'full', snapshot: {}, seq: 1 });
    expect(ok.c.state).toBe('connected');
    expect(ok.c.refusal).toBeNull();
    ok.c.close();
  });
});
