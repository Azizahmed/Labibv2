// @vitest-environment happy-dom
/**
 * LABIB: the Library's tiles on a remote computer, mounted for real over a counted channel: only pictures near the
 * screen are fetched, a few at once, and one computer's picture never stands in another's tile.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { LibraryItem } from '@appubot/protocol';

interface Ask { computer: string; id: string; end: (size?: number) => void; fail: (message: string) => void }
const net = vi.hoisted(() => ({ asks: [] as unknown[], now: 0, most: 0 }));
const asks = net.asks as Ask[];

vi.mock('@appubot/client', async (orig) => ({
  ...await orig<object>(),
  directSession: ({ url }: { url: string }) => ({
    request: (head: { path: string }, _b: unknown, o: { signal?: AbortSignal }) => new Promise((resolve, reject) => {
      net.now += 1;
      net.most = Math.max(net.most, net.now);
      let open = true;
      const end = (f: () => void) => { if (open) { open = false; net.now -= 1; f(); } };
      o.signal?.addEventListener('abort', () => end(() => reject(new Error('aborted'))));
      net.asks.push({
        computer: url.includes('team') ? 'team' : 'own', id: /files\/r\d+([^?]+)/.exec(head.path)![1],
        end: (size = 10) => end(() => resolve({ status: 200, body: new Uint8Array(size) })), fail: (m: string) => end(() => reject(new Error(m))),
      });
    }),
  }),
}));
vi.mock('../cloud/cloudAccount', async (orig) => ({
  ...await orig<object>(),
  cloudConnection: async (team?: string) => ({ url: '', publicUrl: `https://${team ? 'team' : 'own'}.example.test`, key: Buffer.alloc(32, 7).toString('base64url'), token: 't', deviceId: 'd' }),
}));

/** the browser's watchers: the test says what is on the screen */
const watchers: { cb: IntersectionObserverCallback; els: Set<Element> }[] = [];
const seen = (el: Element, on: boolean) => {
  for (const w of watchers) if (w.els.has(el)) w.cb([{ target: el, isIntersecting: on } as unknown as IntersectionObserverEntry], null as never);
};
class FakeObserver {
  me: (typeof watchers)[number];
  constructor(cb: IntersectionObserverCallback) { this.me = { cb, els: new Set() }; watchers.push(this.me); }
  observe(el: Element) { this.me.els.add(el); }
  unobserve(el: Element) { this.me.els.delete(el); }
  disconnect() { this.me.els.clear(); }
}

/** each test's files have ids of their own: what a visit keeps outlives a test */
let run = 0;
const items = (n: number, mimeType = 'image/gif'): LibraryItem[] => Array.from({ length: n }, (_, i) => ({
  key: `m${i}:0`, threadId: 't', botId: 'b', messageId: `m${i}`, part: 0, from: 'you', kind: mimeType.startsWith('image') ? 'image' : 'audio', createdAt: 1,
  file: { id: `r${run}f${i}`, name: `p${i}`, mimeType, size: 10, url: `/files/r${run}f${i}`, createdAt: 1 },
} as LibraryItem));

let root: Root;
let box: HTMLElement;
let made: Awaited<ReturnType<typeof open>>;
async function open() {
  const { GatewayClient } = await import('@appubot/client');
  const gw = await import('../../lib/gateway');
  const { useCloudLink } = await import('../cloud/cloudClient');
  const { useRemoteFiles } = await import('../cloud/remoteFiles');
  const { Grid } = await import('./LibraryItems');
  const client = new GatewayClient({ baseUrl: 'https://own.example.test', token: 't', device: { id: 'd', name: 'd', platform: 'desktop', appVersion: '0' } });
  let state = 'connected';
  Object.defineProperty(client, 'state', { get: () => state });
  const conn = (s: 'connected' | 'closed') => { state = s; useCloudLink.setState({ conn: s }); };
  gw.setCloudGateway(client);
  gw.setActiveComputer('cloud');
  return { useCloudLink, useRemoteFiles, Grid, conn };
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 5)); });
const draw = async (list: LibraryItem[]) => { await act(async () => { root.render(createElement(made.Grid, { items: list })); }); await settle(); };
const tiles = () => [...box.querySelectorAll('li > div')];
const scroll = async (from: number, to: number) => { await act(async () => { tiles().forEach((el, i) => seen(el, i >= from && i < to)); }); await settle(); };
const ready = () => box.querySelectorAll('[data-gallery-src]').length;
/** the computer answers everything asked of it until it is asked no more */
const answerAll = async (size?: number) => { for (let n = -1; n !== asks.length;) { n = asks.length; asks.forEach((a) => a.end(size)); await settle(); } };

// the window's code is loaded once: on a busy machine that alone takes a while
beforeAll(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('IntersectionObserver', FakeObserver);
  made = await open();
}, 120_000);
afterAll(() => { vi.unstubAllGlobals(); });
beforeEach(() => {
  run += 1;
  asks.length = 0; net.now = 0; net.most = 0;
  made.useRemoteFiles.setState({ srcs: {}, progress: {} });
  made.conn('connected');
  made.useCloudLink.setState({ computer: 'cloud', team: undefined, ready: true });
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(async () => { await act(async () => root.unmount()); box.remove(); });

describe('the Library on a remote computer', () => {
  it('asks for nothing off the screen, and only a few at once', async () => {
    await draw(items(200));
    expect(asks).toHaveLength(0);
    await scroll(0, 12);
    expect(asks.map((a) => a.id)).toEqual(['f0', 'f1', 'f2', 'f3']);
    await answerAll();
    expect(asks).toHaveLength(12);
    expect(ready()).toBe(12);
    expect(net.most).toBeLessThanOrEqual(4);
  });

  it('a page flown past is not fetched, and coming back asks for nothing again', async () => {
    await draw(items(200));
    await scroll(0, 12);
    for (let at = 12; at < 180; at += 12) await scroll(at, at + 12);
    await scroll(180, 192);
    await answerAll();
    // the first four were on their way; the pages in between never asked for more than that
    expect(asks.length).toBeLessThanOrEqual(16);
    expect(asks.map((a) => a.id)).toContain('f191');
    const before = asks.length;
    await scroll(0, 0);
    await scroll(180, 192);
    await answerAll();
    expect(asks).toHaveLength(before);
  });

  it('the connection goes in the middle: everything on the screen comes once it is back', async () => {
    await draw(items(30));
    await scroll(0, 12);
    await act(async () => { asks[0]!.end(); made.conn('closed'); asks.forEach((a) => a.fail('Lost the connection')); });
    await settle();
    expect(asks).toHaveLength(4);
    await act(async () => made.conn('connected'));
    await settle();
    await answerAll();
    expect(ready()).toBe(12);
  });

  it('another computer’s tiles never show the last one’s pictures, though the files have the same ids', async () => {
    await draw(items(30));
    await scroll(0, 12);
    const own = [...asks];
    await act(async () => made.useCloudLink.setState({ team: 'acme' }));
    await settle();
    // the last computer answers only now
    own.forEach((a) => a.end());
    await settle();
    expect(ready()).toBe(0);
    await scroll(0, 12);
    await answerAll();
    expect(asks.filter((a) => a.computer === 'own')).toHaveLength(4);
    const srcs = made.useRemoteFiles.getState().srcs;
    const team = new Set(Object.entries(srcs).filter(([k]) => k.startsWith('team-acme:')).map(([, v]) => v));
    const shown = [...box.querySelectorAll('[data-gallery-src]')].map((e) => e.getAttribute('data-gallery-src')!);
    expect(shown).toHaveLength(12);
    expect(shown.every((s) => team.has(s))).toBe(true);
  });

  it('keeps the pictures of a visit within its memory limit, and never drops one on the screen', async () => {
    const MB = 1024 * 1024;
    await draw(items(40));
    for (let at = 0; at < 20; at += 4) { await scroll(at, at + 4); await answerAll(12 * MB); expect(ready()).toBeGreaterThanOrEqual(4); }
    const { srcs } = made.useRemoteFiles.getState();
    expect(Object.keys(srcs).length * 12).toBeLessThanOrEqual(128);
    for (let i = 16; i < 20; i++) expect(srcs[`own:r${run}f${i}`]).toBeTruthy();
  }, 60_000);

  it('a song’s tile draws nothing of it, so it is not fetched', async () => {
    await draw(items(8, 'audio/mpeg'));
    await scroll(0, 8);
    expect(asks).toHaveLength(0);
  });
});
