import { describe, expect, it } from 'vitest';
import type { ComputerAction } from '@appubot/protocol';
import { VM_PID, VM_WINDOW, VmBackend, VmUnavailableError, normalizeCombo, shellQuote } from './backend';
import { VmdClient } from './client';
import { FakeVmd, Rpc } from './fakeVmd';
import { VmScreenSource } from './screenSource';
import type { VmSettings } from './types';

const settings: VmSettings = { on: true, cpus: 2, memory_mib: 4096, disk_gib: 32, sleep_after_min: 20 };
const SCREEN = { width: 1280, height: 800 };

function rig(over: Record<string, (p: Record<string, unknown>) => unknown> = {}) {
  const vmd = new FakeVmd({
    status: () => ({ status: 'off', set_up: true, hypervisor: 'fake', settings, screens: [] }),
    'screen.open': () => ({ screen: 'main', display: 10, ...SCREEN, driver: 'agent' }),
    'screen.shot': (p) => {
      const width = Math.min(Number(p.max_width ?? SCREEN.width), SCREEN.width);
      const height = Math.round((width * SCREEN.height) / SCREEN.width);
      return { screen: 'main', seq: 5, width, height, screen_width: SCREEN.width, screen_height: SCREEN.height, format: 'jpeg', mime: 'image/jpeg', data: 'QUJD' };
    },
    input: () => ({ ok: true, seq: 6 }),
    'screen.control': () => ({ ok: true }),
    run: () => ({ stdout: '', stderr: '', exit_code: 0, timed_out: false, cut: false }),
    ...over,
  });
  const client = new VmdClient(vmd);
  return { vmd, client, backend: new VmBackend(client) };
}

const action = (a: Partial<ComputerAction> & { type: ComputerAction['type'] }): ComputerAction => a as ComputerAction;

describe('VmBackend: whether the computer can be used', () => {
  it('starts nothing at init (the first look or action does)', async () => {
    const { vmd, backend } = rig();
    await backend.init();
    expect(vmd.requests.map((r) => r.method)).toEqual(['status']);
    expect(await backend.screenSize()).toEqual({ width: 1280, height: 800, scale: 1 });
    expect(await backend.permissions()).toEqual({ accessibility: true, screenRecording: true });
    expect(String(backend.name)).toBe('vm');
  });

  it.each([
    [{ status: 'not_set_up' }, 'not_set_up', /not set up/],
    [{ status: 'not_available', reason: 'this computer has no KVM', unavailable: 'no_kvm' }, 'no_kvm', /no KVM/],
    [{ status: 'setting_up' }, 'setting_up', /being set up/],
    [{ status: 'off', settings: { ...settings, on: false } }, 'turned_off', /turned off/],
  ])('refuses at init when %j, so AppuBot falls back to its other backends', async (st, kind, message) => {
    const { backend } = rig({ status: () => ({ set_up: true, hypervisor: 'fake', settings, screens: [], ...st }) });
    const e = await backend.init().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(VmUnavailableError);
    expect(e).toMatchObject({ kind });
    expect((e as Error).message).toMatch(message);
  });

  it.each([
    ['windows_home', true, 'Windows Home has no Hyper-V'],
    ['macos_too_old', true, 'needs macOS 13'],
    ['hyperv_off', false, 'Hyper-V is not turned on'],
    ['hyperv_denied', false, 'may not manage virtual machines'],
    ['not_entitled', false, 'not signed'],
  ])('carries the app\'s text key and the cloud cue for %s', async (kind, cloud, reason) => {
    const { backend } = rig({ status: () => ({ status: 'not_available', set_up: false, hypervisor: 'none', settings, screens: [], reason, unavailable: kind, cloud_instead: cloud }) });
    const e = (await backend.init().catch((x: unknown) => x)) as VmUnavailableError;
    expect(e).toBeInstanceOf(VmUnavailableError);
    expect(e).toMatchObject({ kind, textKey: `computer.unavailable.${kind}`, cloudInstead: cloud });
    expect(e.message).toBe(reason);
  });
});

describe('VmBackend: pictures', () => {
  it('opens the screen on the first look and gives a JPEG shot', async () => {
    const { vmd, backend } = rig();
    await backend.init();
    const shot = await backend.screenshot({ maxWidth: 640, quality: 0.85 });
    expect(shot).toEqual({ data: 'QUJD', mimeType: 'image/jpeg', width: 640, height: 400 });
    expect(vmd.requests.map((r) => r.method)).toEqual(['status', 'screen.open', 'screen.shot']);
    expect(vmd.calls('screen.shot')[0]).toEqual({ screen: 'main', max_width: 640, quality: 85, format: 'jpeg' });
    // the screen is open now: no second open
    await backend.screenshot({ maxWidth: 640, quality: 0.5 });
    expect(vmd.calls('screen.open')).toHaveLength(1);
    expect(vmd.calls('screen.shot')[1]).toMatchObject({ quality: 50 });
  });

  it('shows the whole screen as one window, with its geometry', async () => {
    const { backend } = rig();
    await backend.init();
    const snap = await backend.windowSnapshot({ pid: VM_PID, windowId: VM_WINDOW, maxElements: 100, maxWidth: 800 });
    expect(snap.shot).toMatchObject({ width: 800, height: 500, mimeType: 'image/jpeg' });
    expect(snap.geometry.target).toMatchObject({ pid: VM_PID, windowId: VM_WINDOW, app: 'Labib computer', bounds: { x: 0, y: 0, width: 1280, height: 800 } });
    expect(snap.geometry).toMatchObject({ shotWidth: 800, shotHeight: 500, browser: false });
    expect(snap.geometry.elements.size).toBe(0);
    expect(snap.text).toMatch(/one window/);
    const w = await backend.windowShot({ pid: VM_PID, windowId: VM_WINDOW, maxWidth: 400 });
    expect(w.target.windowId).toBe(VM_WINDOW);
    await expect(backend.windowSnapshot({ pid: 99, windowId: 1, maxElements: 1, maxWidth: 100 })).rejects.toThrow(/one window/);
    expect(await backend.isFront(VM_PID, VM_WINDOW)).toBe(true);
    expect(await backend.isFront(2, 2)).toBe(false);
  });

  it('opens the screen again once when it had ended', async () => {
    let shots = 0;
    const { vmd, backend } = rig({
      'screen.shot': () => {
        if (shots++ === 0) throw new Rpc('the screen "main" is not open', -32003, 'screen_not_open');
        return { screen: 'main', seq: 1, width: 10, height: 8, screen_width: 1280, screen_height: 800, format: 'jpeg', mime: 'image/jpeg', data: 'QQ==' };
      },
    });
    await backend.init();
    const shot = await backend.screenshot({ maxWidth: 10, quality: 0.8 });
    expect(shot.width).toBe(10);
    expect(vmd.calls('screen.open')).toHaveLength(2);
    // but not for ever
    const bad = rig({ 'screen.shot': () => { throw new Rpc('gone', -32003, 'screen_not_open'); } });
    await expect(bad.backend.screenshot({ maxWidth: 10, quality: 0.8 })).rejects.toMatchObject({ kind: 'screen_not_open' });
  });
});

describe('VmBackend: actions', () => {
  it('scales x/y from the picture the bot saw back to the screen', async () => {
    const { vmd, backend } = rig();
    await backend.init();
    await backend.screenshot({ maxWidth: 640, quality: 0.85 });
    await backend.act(action({ type: 'click', x: 320, y: 200 }));
    await backend.act(action({ type: 'double_click', x: 10, y: 10 }));
    await backend.act(action({ type: 'right_click', x: 639, y: 399 }));
    await backend.act(action({ type: 'move', x: 5000, y: 5000 }));
    await backend.act(action({ type: 'drag', x: 0, y: 0, toX: 320, toY: 200 }));
    const inputs = vmd.calls('input');
    expect(inputs[0]).toMatchObject({ screen: 'main', kind: 'click', x: 640, y: 400, who: 'agent' });
    expect(inputs[1]).toMatchObject({ kind: 'double_click', x: 20, y: 20 });
    expect(inputs[2]).toMatchObject({ kind: 'right_click', x: 1278, y: 798 });
    // outside is held at the screen's edge
    expect(inputs[3]).toMatchObject({ kind: 'move', x: 1279, y: 799 });
    expect(inputs[4]).toMatchObject({ kind: 'drag', x: 0, y: 0, to_x: 640, to_y: 400 });
  });

  it('with no picture seen yet, x/y are the screen\'s own', async () => {
    const { vmd, backend } = rig();
    await backend.act(action({ type: 'click', x: 100, y: 120 }));
    expect(vmd.calls('input')[0]).toMatchObject({ x: 100, y: 120 });
  });

  it('maps click details, typing, keys, hotkeys and scrolling', async () => {
    const { vmd, backend } = rig();
    await backend.act(action({ type: 'click', x: 1, y: 1, detail: JSON.stringify({ button: 'right' }) }));
    await backend.act(action({ type: 'click', x: 1, y: 1, detail: JSON.stringify({ count: 2 }) }));
    await backend.act(action({ type: 'type', text: 'x'.repeat(25_000) }));
    await backend.act(action({ type: 'key', key: 'Return' }));
    await backend.act(action({ type: 'key', key: 'cmd+s' }));
    await backend.act(action({ type: 'hotkey', key: 'command + shift + t' }));
    await backend.act(action({ type: 'scroll', x: 100, y: 100, detail: JSON.stringify({ direction: 'up', amount: 7 }) }));
    await backend.act(action({ type: 'scroll' }));
    const inputs = vmd.calls('input');
    expect(inputs[0]).toMatchObject({ kind: 'click', button: 'right' });
    expect(inputs[1]).toMatchObject({ kind: 'double_click' });
    const typed = inputs.filter((i) => i.kind === 'type').map((i) => String(i.text).length);
    expect(typed).toEqual([10_000, 10_000, 5_000]);
    expect(inputs.filter((i) => i.kind === 'key').map((i) => i.combo)).toEqual(['Return', 'ctrl+s', 'ctrl+shift+t']);
    const scrolls = inputs.filter((i) => i.kind === 'scroll');
    expect(scrolls[0]).toMatchObject({ x: 100, y: 100, direction: 'up', steps: 7 });
    expect(scrolls[1]).toMatchObject({ x: 640, y: 400, direction: 'down', steps: 5 });
    await expect(backend.act(action({ type: 'scroll', detail: JSON.stringify({ direction: 'left' }) }))).rejects.toThrow(/Horizontal/);
    await expect(backend.act(action({ type: 'click', x: 1 }))).rejects.toThrow(/x and y/);
  });

  it('starts a program on the screen and names the one window', async () => {
    const { vmd, backend } = rig();
    const r = await backend.act(action({ type: 'open_app', app: "fire fox's", detail: JSON.stringify({ url: 'https://example.com/?a=1&b=2' }) }));
    expect(r.opened).toEqual({ pid: VM_PID, windowId: VM_WINDOW });
    expect(r.text).toMatch(/pid 1, window_id 1/);
    expect(vmd.calls('run')[0]).toEqual({
      command: `setsid -f 'fire fox'\\''s' 'https://example.com/?a=1&b=2' >/dev/null 2>&1`,
      screen: 'main',
      timeout_s: 30,
    });
    await expect(backend.act(action({ type: 'open_app' }))).rejects.toThrow(/needs the program/);
    const failing = rig({ run: () => ({ stdout: '', stderr: 'nope: not found', exit_code: 127, timed_out: false, cut: false }) });
    await expect(failing.backend.act(action({ type: 'open_app', app: 'nope' }))).rejects.toThrow(/could not start nope.*not found/);
  });

  it('lists its one window and refuses what a VM cannot do', async () => {
    const { backend } = rig();
    const list = await backend.act(action({ type: 'other', detail: JSON.stringify({ cmd: 'list_windows' }) }));
    expect(JSON.parse(list.text!)).toEqual([expect.objectContaining({ pid: 1, window_id: 1 })]);
    expect((await backend.act(action({ type: 'focus_window', pid: 1, windowId: 1 }))).text).toMatch(/always in front/);
    await expect(backend.act(action({ type: 'clipboard' }))).rejects.toThrow(/clipboard/);
    await expect(backend.act(action({ type: 'accessibility' }))).rejects.toThrow(/accessibility/);
    await expect(backend.act(action({ type: 'other', detail: JSON.stringify({ cmd: 'x' }) }))).rejects.toThrow(/Unsupported/);
  });

  it('takes the controls for the user\'s own hand and gives them back for a bot\'s', async () => {
    const { vmd, backend } = rig();
    await backend.act(action({ type: 'move', x: 1, y: 1 }), { desktop: false });
    expect(vmd.calls('screen.control')).toHaveLength(0);
    await backend.act(action({ type: 'click', x: 2, y: 2 }), { desktop: true });
    await backend.act(action({ type: 'click', x: 3, y: 3 }), { desktop: true });
    await backend.act(action({ type: 'click', x: 4, y: 4 }), { desktop: false });
    expect(vmd.calls('screen.control')).toEqual([{ screen: 'main', driver: 'person' }, { screen: 'main', driver: 'agent' }]);
    expect(vmd.calls('input').map((i) => i.who)).toEqual(['agent', 'person', 'person', 'agent']);
  });

  it('passes the machine\'s refusals on (the person has the controls)', async () => {
    const { backend } = rig({ input: () => { throw new Rpc('the person has the controls', -32002, 'person_drives'); } });
    await expect(backend.act(action({ type: 'move', x: 1, y: 1 }))).rejects.toMatchObject({ kind: 'person_drives', code: -32002 });
  });

  it('follows the screen\'s driver as the machine says it', async () => {
    const { vmd, backend, client } = rig();
    await backend.init();
    await backend.act(action({ type: 'move', x: 1, y: 1 }));
    // someone else (live view, through the sidecar) took the controls
    vmd.push('screen.driver', { screen: 'main', driver: 'person' });
    await backend.act(action({ type: 'move', x: 2, y: 2 }));
    expect(vmd.calls('screen.control')).toEqual([{ screen: 'main', driver: 'agent' }]);
    expect(client.isClosed).toBe(false);
  });

  it('forgets the screen when the machine stops or labib-vmd ends', async () => {
    const { vmd, backend } = rig();
    await backend.init();
    await backend.screenshot({ maxWidth: 100, quality: 0.5 });
    vmd.push('status.changed', { status: 'off' });
    await backend.screenshot({ maxWidth: 100, quality: 0.5 });
    expect(vmd.calls('screen.open')).toHaveLength(2);
  });
});

describe('helpers', () => {
  it('normalizes key combinations for a Linux keyboard', () => {
    expect(normalizeCombo('cmd+shift+t')).toBe('ctrl+shift+t');
    expect(normalizeCombo('Option+Left')).toBe('alt+Left');
    expect(normalizeCombo('ctrl++')).toBe('ctrl++');
    expect(normalizeCombo('command++')).toBe('ctrl++');
    expect(normalizeCombo('super')).toBe('super');
    expect(normalizeCombo('F5')).toBe('F5');
    expect(normalizeCombo('win+d')).toBe('super+d');
  });

  it('quotes words for bash', () => {
    expect(shellQuote("a'b")).toBe(`'a'\\''b'`);
    expect(shellQuote('$(rm -rf /)')).toBe(`'$(rm -rf /)'`);
  });
});

describe('VmScreenSource', () => {
  const shotFor = (seq: number) => ({ screen: 'main', seq, width: 640, height: 400, screen_width: 1280, screen_height: 800, format: 'jpeg', mime: 'image/jpeg', data: 'QUJD' });

  it('answers live view\'s frames in AppuBot\'s ScreenFrame shape, and unchanged when nothing is newer', async () => {
    const vmd = new FakeVmd({
      status: () => ({ status: 'running', screens: ['main'] }),
      'screen.shot': (p) => (p.after === 9 ? { unchanged: true, seq: 9 } : shotFor(9)),
    });
    const src = new VmScreenSource(new VmdClient(vmd));
    const f = await src.frame({ maxDim: 640, quality: 0.7, after: -1 });
    expect(f).toEqual({ seq: 9, image_base64: 'QUJD', width: 640, height: 400, bounds: { x: 0, y: 0, width: 1280, height: 800 } });
    expect(vmd.calls('screen.shot')[0]).toEqual({ screen: 'main', max_width: 640, quality: 70, format: 'jpeg' });
    expect(await src.frame({ maxDim: 640, quality: 0.7, after: 9 })).toEqual({ unchanged: true, seq: 9 });
    expect(vmd.calls('screen.shot')[1]).toMatchObject({ after: 9 });
  });

  it('does not start the machine for a watcher, and stops for good', async () => {
    const vmd = new FakeVmd({ status: () => ({ status: 'off', screens: [] }) });
    const src = new VmScreenSource(new VmdClient(vmd));
    await expect(src.frame({ maxDim: 640, quality: 0.7, after: -1 })).rejects.toThrow(/not running/);
    expect(vmd.requests.map((r) => r.method)).toEqual(['status']);
    src.stop();
    await expect(src.frame({ maxDim: 640, quality: 0.7, after: -1 })).rejects.toThrow(/stopped/);
  });
});
