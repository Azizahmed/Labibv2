import { describe, expect, it } from 'vitest';
import { VmdClient, VmdError } from './client';
import { FakeVmd, NEVER, Rpc } from './fakeVmd';
import { isUnchanged, type Frame } from './types';

const frame = (screen: string, seq: number): Frame => ({ screen, seq, width: 4, height: 3, screen_width: 8, screen_height: 6, format: 'jpeg', mime: 'image/jpeg', data: 'AAAA' });

describe('VmdClient', () => {
  it('sends JSON-RPC 2.0 requests and returns their results', async () => {
    const vmd = new FakeVmd({ status: () => ({ status: 'off', set_up: true }) });
    const c = new VmdClient(vmd);
    expect(await c.status()).toMatchObject({ status: 'off', set_up: true });
    expect(vmd.requests).toEqual([{ id: 1, method: 'status', params: {} }]);
  });

  it('turns an error answer into a VmdError with its code and kind', async () => {
    const vmd = new FakeVmd({ start: () => { throw new Rpc("the agents' computer is not set up yet", -32001, 'not_set_up'); } });
    const c = new VmdClient(vmd);
    const e = await c.start().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(VmdError);
    expect(e).toMatchObject({ code: -32001, kind: 'not_set_up' });
    expect((e as Error).message).toContain('not set up');
    // an unknown method is -32601
    await expect(c.request('nope')).rejects.toMatchObject({ code: -32601 });
  });

  it('matches answers to requests by id, in any order', async () => {
    const release: Array<() => void> = [];
    const vmd = new FakeVmd({
      run: (p) => new Promise((r) => release.push(() => r({ stdout: String(p.command), stderr: '', exit_code: 0, timed_out: false, cut: false }))),
    });
    const c = new VmdClient(vmd);
    const a = c.run('first');
    const b = c.run('second');
    await Promise.resolve();
    release[1]!();
    release[0]!();
    expect((await a).stdout).toBe('first');
    expect((await b).stdout).toBe('second');
  });

  it('turns notifications into events, and ignores noise', async () => {
    const vmd = new FakeVmd();
    const c = new VmdClient(vmd);
    const seen: unknown[] = [];
    c.on('status', (s) => seen.push(['status', s.status]));
    c.on('setup.progress', (p) => seen.push(['progress', p.step, p.done]));
    c.on('door.request', (d) => seen.push(['door', d.host]));
    c.on('screen.driver', (d) => seen.push(['driver', d.driver]));
    vmd.push('status.changed', { status: 'running' });
    vmd.push('setup.progress', { step: 'download', done: 5, total: 10 });
    vmd.push('door.request', { id: 1, host: 'deb.debian.org', port: 443, local: false, setup: true });
    vmd.push('screen.driver', { screen: 'a', driver: 'person' });
    vmd.pushRaw('not json');
    vmd.pushRaw(JSON.stringify({ jsonrpc: '2.0', id: 999, result: {} }));
    expect(seen).toEqual([['status', 'running'], ['progress', 'download', 5], ['door', 'deb.debian.org'], ['driver', 'person']]);
  });

  it('subscribes to frames of one screen and stops on unsubscribe', async () => {
    const vmd = new FakeVmd({ 'screen.frames': () => ({ subscribed: true }) });
    const c = new VmdClient(vmd);
    const got: number[] = [];
    const off = await c.subscribeFrames('a', { fps: 10, quality: 60 }, (f) => got.push(f.seq));
    expect(vmd.calls('screen.frames')[0]).toEqual({ screen: 'a', enable: true, fps: 10, quality: 60 });
    vmd.push('screen.frame', frame('a', 1));
    vmd.push('screen.frame', frame('b', 2));
    vmd.push('screen.frame', frame('a', 3));
    await off();
    vmd.push('screen.frame', frame('a', 4));
    expect(got).toEqual([1, 3]);
    expect(vmd.calls('screen.frames')[1]).toEqual({ screen: 'a', enable: false });
  });

  it('tells a new picture from an unchanged one', async () => {
    const vmd = new FakeVmd({ 'screen.shot': (p) => (p.after === 7 ? { unchanged: true, seq: 7 } : frame('a', 8)) });
    const c = new VmdClient(vmd);
    expect(isUnchanged(await c.shot('a', { after: 7 }))).toBe(true);
    const f = await c.shot('a', { max_width: 640, quality: 50 });
    expect(isUnchanged(f)).toBe(false);
    expect(vmd.calls('screen.shot')[1]).toEqual({ screen: 'a', max_width: 640, quality: 50 });
  });

  it('carries input with who and settle options', async () => {
    const vmd = new FakeVmd({ input: () => ({ ok: true, seq: 3 }) });
    const c = new VmdClient(vmd);
    expect(await c.input('a', { kind: 'click', x: 1, y: 2 }, { who: 'person', settle_ms: 0 })).toEqual({ ok: true, seq: 3 });
    expect(vmd.calls('input')[0]).toEqual({ screen: 'a', kind: 'click', x: 1, y: 2, who: 'person', settle_ms: 0 });
  });

  it('moves files as base64 and by path', async () => {
    const vmd = new FakeVmd({
      'files.write': (p) => ({ size: Buffer.from(String(p.data), 'base64').length }),
      'files.read': () => ({ size: 5, data: Buffer.from('héllo').toString('base64'), truncated: false }),
      'files.copy_in': () => ({ size: 10 }),
      'files.copy_out': () => ({ size: 11 }),
    });
    const c = new VmdClient(vmd);
    expect(await c.writeFile('/workspace/a', 'héllo')).toBe(6);
    expect(vmd.calls('files.write')[0]).toEqual({ path: '/workspace/a', data: Buffer.from('héllo').toString('base64') });
    const r = await c.readFile('/workspace/a');
    expect(r.data.toString('utf8')).toBe('héllo');
    expect(await c.copyIn('/home/me/x', '/workspace/x')).toBe(10);
    expect(await c.copyOut('/workspace/x', '/home/me/y', 100)).toBe(11);
    expect(vmd.calls('files.copy_out')[0]).toEqual({ from: '/workspace/x', to: '/home/me/y', max: 100 });
  });

  it('answers a door request through door.decide', async () => {
    const vmd = new FakeVmd({ 'door.decide': () => ({ ok: true }) });
    const c = new VmdClient(vmd);
    await c.decideDoor(4, { allow: false, reason: 'not today' });
    expect(vmd.calls('door.decide')[0]).toEqual({ id: 4, allow: false, reason: 'not today' });
  });

  it('fails a request that is not answered in time', async () => {
    const vmd = new FakeVmd({ status: () => NEVER });
    const c = new VmdClient(vmd, { timeoutMs: 30 });
    await expect(c.status()).rejects.toMatchObject({ kind: 'timeout' });
  });

  it('fails every waiting request when labib-vmd ends, and later ones at once', async () => {
    const vmd = new FakeVmd({ status: () => NEVER, setup: () => NEVER });
    const c = new VmdClient(vmd);
    const closed: unknown[] = [];
    c.on('close', (i) => closed.push(i));
    const a = c.status();
    const b = c.setup();
    vmd.exit(3, 'thread panicked\nat x');
    await expect(a).rejects.toMatchObject({ kind: 'closed' });
    await expect(b).rejects.toThrow(/code 3.*panicked/s);
    expect(closed).toHaveLength(1);
    expect(c.isClosed).toBe(true);
    await expect(c.status()).rejects.toMatchObject({ kind: 'closed' });
  });

  it('shuts labib-vmd down: shutdown, then the end of its input', async () => {
    const vmd = new FakeVmd({ shutdown: () => ({ ok: true }) });
    const c = new VmdClient(vmd);
    await c.close();
    expect(vmd.calls('shutdown')).toHaveLength(1);
    expect(vmd.ended).toBe(true);
    expect(vmd.killed).toBe(false);
  });
});
