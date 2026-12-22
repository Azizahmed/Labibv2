import { describe, expect, it } from 'vitest';
import { makeConnectTicket, roomIdForPublicKey, toBase64Url } from '@appubot/protocol';
import { ed25519 } from '@noble/curves/ed25519.js';
import { PASS_LEAD_MS, ROUTINE_LEAD_MS, buildWakePlan, gatherWake } from './plan';
import { Activity, coreBusy, type RestCore } from './signals';

const places = { stateDir: '/d/hibernate', controlSocket: '/d/hibernate/sleeper.sock', launch: { command: '/opt/Labib.AppImage', args: ['--hidden'] } };
const NOW = 1_800_000_000_000;

/** a core that is doing nothing, with what each test changes */
function fakeCore(p: Partial<{
  busyThreads: number; threads: { id: string; status: string; goal?: { status: string } }[]; online: number; nextRunAt: number;
  channels: { id: string; enabled: boolean; token?: string; error?: string }[]; paused: boolean; cloudOnly: boolean;
  connect: boolean; ticket: string | null; bind: string; learning: { running: boolean; nextAt?: number }; listening: string[];
  voice: { busy: { stt: boolean; tts: boolean }; models: { phase: string }[] }; activeThreadId: string; pairing: boolean;
  home: { quiet: boolean; step?: string };
}> = {}): RestCore {
  const seed = new Uint8Array(32).fill(3);
  return {
    deps: { version: '2026.1130.1', connect: { relayUrl: 'wss://relay.test/' } },
    paths: { dataDir: '/d', logsDir: '/d/logs' },
    gateway: { port: 7890, onlineDevices: () => new Set(Array.from({ length: p.online ?? 0 }, (_, i) => `d${i}`)) },
    bus: { on: () => () => undefined },
    log: { info: () => undefined, warn: () => undefined },
    s: {
      settings: { get: () => ({ gateway: { port: 7890, bind: p.bind ?? 'tailscale', allowLan: true }, rest: { enabled: true, afterMinutes: 120 } }) },
      chat: { busyThreads: () => p.busyThreads ?? 0 },
      threads: { list: () => p.threads ?? [{ id: 't1', status: 'idle' }] },
      voice: { status: () => p.voice ?? { busy: { stt: false, tts: false }, models: [{ phase: 'ready' }] } },
      liveView: { watcherCount: () => 0 },
      computer: { status: () => (p.activeThreadId ? { activeThreadId: p.activeThreadId } : {}) },
      teach: { status: () => null },
      devices: { pairingInfo: () => (p.pairing ? { code: '123456' } : null) },
      freeAgent: { busy: () => false },
      appUpdate: { status: () => ({ state: 'idle' }) },
      routines: { nextRunAt: () => p.nextRunAt },
      channels: { all: () => p.channels ?? [], paused: () => !!p.paused },
      connect: { active: () => !!p.connect, keys: { edSecret: seed }, relayPass: async () => p.ticket ?? null },
      cloudAccount: { cloudOnly: () => !!p.cloudOnly },
      ...(p.home ? { home: { quiet: p.home.quiet, status: () => (p.home!.step ? { move: { step: p.home!.step } } : {}) } } : {}),
      notifications: { notify: () => undefined },
      learning: { activity: () => p.learning ?? { running: false } },
      chatChannels: { listening: () => p.listening ?? [] },
    },
  };
}

describe('where Labib works (docs/HOME-DESIGN.md)', () => {
  it('wakes for no routine while it works elsewhere, and rests despite one that is soon', async () => {
    const core = fakeCore({ nextRunAt: NOW + 60_000, home: { quiet: true } });
    expect((await gatherWake(core, { now: NOW })).nextRoutineAt).toBeUndefined();
    expect(coreBusy(core, { now: NOW })).not.toContain('a routine due soon');
    expect(coreBusy(fakeCore({ nextRunAt: NOW + 60_000, home: { quiet: false } }), { now: NOW })).toContain('a routine due soon');
  });

  it('stays awake while its files move', () => {
    for (const step of ['copying', 'checking']) expect(coreBusy(fakeCore({ home: { quiet: false, step } }), { now: NOW })).toContain('Labib is moving');
    for (const step of ['waiting', 'ask', 'failed']) expect(coreBusy(fakeCore({ home: { quiet: false, step } }), { now: NOW })).not.toContain('Labib is moving');
  });
});

describe('buildWakePlan', () => {
  it('wakes a minute before the next routine, on the gateway port, with the Telegram bots', () => {
    const plan = buildWakePlan({ now: NOW, nextRoutineAt: NOW + 3 * 3600_000, gateway: { port: 7890, bind: 'tailscale', allowLan: true }, telegram: [{ id: 'tg', token: '1:a' }] }, places);
    expect(plan).toMatchObject({
      version: 1, stateDir: '/d/hibernate', launch: { command: '/opt/Labib.AppImage', args: ['--hidden'] },
      wakeAt: NOW + 3 * 3600_000 - ROUTINE_LEAD_MS, wakeAtReason: 'a routine is due',
      gateway: { port: 7890, allow: 'tailscale', allowLan: true },
      telegram: { apiBase: 'https://api.telegram.org', bots: [{ id: 'tg', token: '1:a' }] },
    });
    expect(plan.relay).toBeUndefined();
  });

  it('has no timer with no routine, no Telegram without bots, and the test API when asked', () => {
    const plan = buildWakePlan({ now: NOW, gateway: { port: 7890, bind: 'all', allowLan: false }, telegram: [] }, { ...places, telegramApi: 'http://127.0.0.1:9' });
    expect(plan.wakeAt).toBeUndefined();
    expect(plan.telegram).toBeUndefined();
    const t = buildWakePlan({ now: NOW, telegram: [{ id: 'x', token: '2:b' }] }, { ...places, telegramApi: 'http://127.0.0.1:9' });
    expect(t.telegram?.apiBase).toBe('http://127.0.0.1:9');
    expect(t.gateway).toBeUndefined();
  });

  it('wakes before the relay pass runs out when that comes first', () => {
    const secret = new Uint8Array(32).fill(9);
    const room = roomIdForPublicKey(ed25519.getPublicKey(new Uint8Array(32).fill(3)));
    const ticket = makeConnectTicket(secret, { room, account: 'acc', expiresAt: NOW + 2 * 3600_000 });
    const plan = buildWakePlan({ now: NOW, nextRoutineAt: NOW + 5 * 3600_000, telegram: [], relay: { url: 'wss://r', seed: 'x', ticket } }, places);
    expect(Math.abs(plan.wakeAt! - (NOW + 2 * 3600_000 - PASS_LEAD_MS))).toBeLessThan(1000);
    expect(plan.wakeAtReason).toMatch(/pass/);
  });

  it('a time already past wakes at once', () => {
    expect(buildWakePlan({ now: NOW, nextRoutineAt: NOW + 10_000, telegram: [] }, places).wakeAt).toBe(NOW);
  });
});

describe('gatherWake', () => {
  it('reads the port, the bind, the routine and the Telegram bots that listen here', async () => {
    const w = await gatherWake(fakeCore({
      nextRunAt: NOW + 3600_000,
      channels: [
        { id: 'tg', enabled: true, token: '1:a' },
        { id: 'off', enabled: false, token: '2:b' },
        { id: 'empty', enabled: true },
        { id: 'cloud', enabled: true, token: '3:c', error: 'This Telegram bot is connected to another Labib computer. Disconnect it there first, then connect it here.' },
      ],
    }), { now: NOW });
    expect(w).toEqual({ now: NOW, nextRoutineAt: NOW + 3600_000, gateway: { port: 7890, bind: 'tailscale', allowLan: true }, telegram: [{ id: 'tg', token: '1:a' }] });
  });

  it('leaves routines and Telegram out while only the cloud is used', async () => {
    const w = await gatherWake(fakeCore({ nextRunAt: NOW + 3600_000, cloudOnly: true, paused: true, channels: [{ id: 'tg', enabled: true, token: '1:a' }] }), { now: NOW });
    expect(w.nextRoutineAt).toBeUndefined();
    expect(w.telegram).toEqual([]);
  });

  it('takes the relay, the key and a fresh pass while Labib Connect runs', async () => {
    const w = await gatherWake(fakeCore({ connect: true, ticket: 'v1.pass' }), { now: NOW, env: {} });
    expect(w.relay).toEqual({ url: 'wss://relay.test', seed: toBase64Url(new Uint8Array(32).fill(3)), ticket: 'v1.pass', userAgent: 'Labib/2026.1130.1' });
    expect((await gatherWake(fakeCore({ connect: false }))).relay).toBeUndefined();
  });
});

describe('coreBusy', () => {
  it('is empty for a core doing nothing', () => {
    expect(coreBusy(fakeCore(), { now: NOW })).toEqual([]);
  });

  it('names what keeps Labib awake', () => {
    const marks = new Activity(() => NOW);
    marks.stamp('the Inspector is open');
    const reasons = coreBusy(fakeCore({
      busyThreads: 1, threads: [{ id: 'a', status: 'waiting' }, { id: 'b', status: 'idle', goal: { status: 'active' } }], online: 2,
      voice: { busy: { stt: false, tts: false }, models: [{ phase: 'downloading' }] }, activeThreadId: 'a', pairing: true,
      learning: { running: true }, listening: ['slack-1'], nextRunAt: NOW + 60_000,
    }), { now: NOW, marks });
    expect(reasons).toEqual([
      '1 turn(s) running or queued', '1 bot(s) working or waiting on you', '1 goal(s) on', 'computer use', 'a voice model downloading',
      '2 device(s) connected', 'a pairing code is shown', 'a learning reflection running', '1 Slack or Discord channel(s) connected',
      'the Inspector is open', 'a routine due soon',
    ]);
  });

  it('counts a reflection due soon, and forgets old marks', () => {
    let t = NOW;
    const marks = new Activity(() => t);
    marks.stamp('an MCP app is open');
    t += 3 * 60_000;
    expect(coreBusy(fakeCore({ learning: { running: false, nextAt: t + 60_000 } }), { now: t, marks })).toEqual(['a learning reflection due']);
    expect(coreBusy(fakeCore({ learning: { running: false, nextAt: t + 3600_000 } }), { now: t, marks })).toEqual([]);
  });
});
