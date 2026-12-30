import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HostRequest } from './voiceHostCore';
import { HostVoiceEngine, IDLE_MS, STT_TIMEOUT_MS, VoiceEngineError, type HostChild } from './voiceEngine';

class FakeChild extends EventEmitter implements HostChild {
  sent: HostRequest[] = [];
  connected = true;
  killed = false;
  constructor(private reply?: (req: HostRequest) => unknown) { super(); }
  send(msg: unknown): boolean {
    const req = msg as HostRequest;
    this.sent.push(req);
    const res = this.reply?.(req);
    if (res) queueMicrotask(() => this.emit('message', res));
    return true;
  }
  kill(): boolean { this.killed = true; this.connected = false; queueMicrotask(() => this.emit('exit', null, 'SIGTERM')); return true; }
}

afterEach(() => vi.useRealTimers());

function engine(reply?: (req: HostRequest) => unknown, idleMs?: number) {
  const children: FakeChild[] = [];
  const e = new HostVoiceEngine({ hostPath: '/x/voiceHost.js', addonPath: '/x/addon.node', idleMs, spawn: () => { const c = new FakeChild(reply); children.push(c); return c; } });
  return { e, children };
}

const NANO = 'cohere-transcribe-2-nano';
const echo = (req: HostRequest) => (req.type === 'transcribe' ? { id: req.id, text: `heard ${req.pcm16.length}` } : { id: req.id, ok: true });

describe('HostVoiceEngine', () => {
  it('hears in one host, matching answers by id', async () => {
    const { e, children } = engine(echo);
    const [a, b] = await Promise.all([
      e.transcribe({ model: NANO, pcm16: new Int16Array(5), modelDir: '/m/n', language: 'ar' }),
      e.transcribe({ model: NANO, pcm16: new Int16Array(7), modelDir: '/m/n', language: 'en' }),
    ]);
    expect([a, b]).toEqual(['heard 5', 'heard 7']);
    expect(children.length).toBe(1);
    expect(children[0]!.sent[0]).toMatchObject({ type: 'transcribe', addonPath: '/x/addon.node', modelDir: '/m/n', language: 'ar' });
    await e.shutdown();
    expect(children[0]!.killed).toBe(true);
  });

  it('hears with TinyASR without sherpa-onnx, every language it may be told to the host', async () => {
    const child = new FakeChild((req) => (req.type === 'tiny.transcribe' ? { id: req.id, text: req.languages.join() } : { id: req.id, ok: true }));
    const e = new HostVoiceEngine({ hostPath: '/x/voiceHost.js', spawn: () => child });
    await e.warm({ model: 'tinyasr', modelDir: '/m/t', language: 'ar', languages: ['ar', 'en'] });
    await expect(e.transcribe({ model: 'tinyasr', pcm16: new Int16Array(5), modelDir: '/m/t', language: 'ar', languages: ['ar', 'en'] })).resolves.toBe('ar,en');
    expect(child.sent.map((r) => r.type)).toEqual(['tiny.warm', 'tiny.transcribe']);
    // the other languages' model needs the addon this computer hasn't
    await expect(e.transcribe({ model: NANO, pcm16: new Int16Array(5), modelDir: '/m/n', language: 'de' })).rejects.toMatchObject({ code: 'runtime-unavailable' });
    await e.shutdown();
  });

  it('passes the host’s errors on with their kind', async () => {
    const { e } = engine((req) => ({ id: req.id, error: 'model-load-failed', detail: 'bad file' }));
    const err = await e.transcribe({ model: NANO, pcm16: new Int16Array(1), modelDir: '/m', language: '' }).catch((x: unknown) => x);
    expect(err).toBeInstanceOf(VoiceEngineError);
    expect(err).toMatchObject({ code: 'model-load-failed', message: 'bad file' });
  });

  it('a host that exits fails what it was asked; the next request starts a new one', async () => {
    const { e, children } = engine();
    const p = e.transcribe({ model: NANO, pcm16: new Int16Array(1), modelDir: '/m', language: '' });
    children[0]!.emit('exit', 1, null);
    await expect(p).rejects.toMatchObject({ code: 'host-exited' });
    const q = e.transcribe({ model: NANO, pcm16: new Int16Array(1), modelDir: '/m', language: '' });
    expect(children.length).toBe(2);
    children[1]!.emit('message', { id: children[1]!.sent[0]!.id, text: 'ok' });
    await expect(q).resolves.toBe('ok');
  });

  it('times out a stuck request and lets an idle host go', async () => {
    vi.useFakeTimers();
    const stuck = engine();
    const p = stuck.e.transcribe({ model: NANO, pcm16: new Int16Array(1), modelDir: '/m', language: '' });
    const caught = p.catch((x: unknown) => x);
    vi.advanceTimersByTime(STT_TIMEOUT_MS + 1);
    expect(await caught).toMatchObject({ code: 'timeout' });
    expect(stuck.children[0]!.killed).toBe(true);

    const idle = engine(echo, 1000);
    const r = idle.e.warm({ model: NANO, modelDir: '/m', language: '' });
    await vi.advanceTimersByTimeAsync(0);
    await r;
    expect(idle.children[0]!.killed).toBe(false);
    vi.advanceTimersByTime(999);
    expect(idle.children[0]!.killed).toBe(false);
    vi.advanceTimersByTime(2);
    expect(idle.children[0]!.killed).toBe(true);

    // default idle timeout releases the voice host after 30s
    expect(IDLE_MS).toBe(30_000);
    const defaultIdle = engine(echo);
    const d = defaultIdle.e.warm({ model: NANO, modelDir: '/m', language: '' });
    await vi.advanceTimersByTimeAsync(0);
    await d;
    vi.advanceTimersByTime(IDLE_MS - 1);
    expect(defaultIdle.children[0]!.killed).toBe(false);
    vi.advanceTimersByTime(2);
    expect(defaultIdle.children[0]!.killed).toBe(true);
  });

  it('keeps a host up while a lease runs, then lets it go once idle', async () => {
    vi.useFakeTimers();
    const { e, children } = engine(echo, 1000);
    e.hold(5000);
    const w = e.warm({ model: NANO, modelDir: '/m', language: 'ar' });
    await vi.advanceTimersByTimeAsync(0);
    await w;
    expect(children.length).toBe(1);
    // idle past `idleMs`, but held
    vi.advanceTimersByTime(4000);
    expect(children[0]!.killed).toBe(false);
    // renewed before it ran out
    e.hold(5000);
    vi.advanceTimersByTime(4900);
    expect(children[0]!.killed).toBe(false);
    vi.advanceTimersByTime(200);
    expect(children[0]!.killed).toBe(true);
  });
});
