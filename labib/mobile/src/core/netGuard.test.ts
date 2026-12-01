import { describe, expect, test } from 'vitest';
import { installPlainGuard, isLocalHost, plainAllowed, PlainRefused } from './netGuard';

describe('plain traffic goes only to the local network', () => {
  test('private, link-local, loopback and Tailscale addresses, and local names, are local', () => {
    for (const h of ['192.168.1.20', '10.0.0.5', '172.16.4.1', '172.31.255.1', '169.254.3.3', '127.0.0.1', '::1', 'localhost',
      '100.101.102.103', 'fd7a:115c:a1e0::1', 'fe80::1%wlan0', 'fd12:3456::9', '[fe80::2]', 'desktop-7k2', 'my-pc.local', 'my-pc.tail1234.ts.net', 'nas.home.arpa', '10.0.2.2']) {
      expect(isLocalHost(h), h).toBe(true);
    }
  });

  test('public addresses and names are not', () => {
    for (const h of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '192.169.0.1', '2001:4860::8888', 'example.com', 'relay.labib.bot',
      'evil.com\\@pc.local', '192.168.1.5@evil.com', 'evil.com\t.local', 'local.evil.com', '', '1.2.3']) {
      expect(isLocalHost(h), h).toBe(false);
    }
  });

  test('plain http and ws only to a local host; TLS anywhere', () => {
    expect(plainAllowed('http://192.168.1.20:7890/health')).toBe(true);
    expect(plainAllowed('ws://[fd7a:115c:a1e0::1]:7890/ws')).toBe(true);
    expect(plainAllowed('http://203.0.113.9:7890/health')).toBe(false);
    expect(plainAllowed('ws://relay.labib.bot/join/r1')).toBe(false);
    expect(plainAllowed('HTTP://example.com/')).toBe(false);
    expect(plainAllowed('http://evil.com\\@pc.local/')).toBe(false);
    expect(plainAllowed('https://abc123.c.labib.bot/')).toBe(true);
    expect(plainAllowed('wss://relay.labib.bot/join/r1')).toBe(true);
    expect(plainAllowed('file:///data/x')).toBe(true);
  });

  test('the guard wraps fetch, XMLHttpRequest and WebSocket, once', async () => {
    const fetched: string[] = [];
    const opened: string[] = [];
    const sockets: string[] = [];
    class Xhr { open(_m: string, url: string) { opened.push(url); } }
    class Ws { constructor(url: string) { sockets.push(url); } }
    const g = { fetch: async (u: unknown) => { fetched.push(String(u)); return 'ok'; }, XMLHttpRequest: Xhr, WebSocket: Ws } as never;
    installPlainGuard(g);
    installPlainGuard(g);
    const G = g as unknown as { fetch: (u: string) => Promise<unknown>; XMLHttpRequest: typeof Xhr; WebSocket: typeof Ws };

    await expect(G.fetch('http://192.168.1.20:7890/health')).resolves.toBe('ok');
    await expect(G.fetch('http://203.0.113.9:7890/health')).rejects.toBeInstanceOf(PlainRefused);
    await expect(G.fetch('https://run.labib.bot/v1')).resolves.toBe('ok');
    expect(fetched).toEqual(['http://192.168.1.20:7890/health', 'https://run.labib.bot/v1']);

    new G.XMLHttpRequest().open('GET', 'http://10.0.0.5:7890/x');
    expect(() => new G.XMLHttpRequest().open('GET', 'http://example.com/x')).toThrow(PlainRefused);
    expect(opened).toEqual(['http://10.0.0.5:7890/x']);

    new G.WebSocket('ws://my-pc.local:7890/ws');
    expect(() => new G.WebSocket('ws://example.com/ws')).toThrow(PlainRefused);
    new G.WebSocket('wss://relay.labib.bot/join/r1');
    expect(sockets).toEqual(['ws://my-pc.local:7890/ws', 'wss://relay.labib.bot/join/r1']);
  });
});
