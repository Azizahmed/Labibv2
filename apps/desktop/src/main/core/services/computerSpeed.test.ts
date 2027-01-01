/**
 * LABIB: computer use with few turns (the owner, 2027-01-01: "so slow"). A turn of the model costs ten seconds and more, a step
 * on the computer well under one: so a whole job fits in one call (a step waits for its label to show), and every step
 * says what it changed, which saves the look after it.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ComputerAction } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';
import type { ComputerBackend, WindowSnapshot } from './computer';

let core: Core;
let root: string;
const acted: ComputerAction[] = [];
/** what the window lists now: [role, label, value]; `later` comes in at a look's count */
let rows: [string, string, string?][] = [];
let later: { at: number; rows: [string, string, string?][] } | null = null;
let looks = 0;
/** the window is a browser's page */
let page = false;
let onAct: ((a: ComputerAction) => void) | null = null;

const snapshot = (pid: number, windowId: number): WindowSnapshot => {
  looks++;
  if (later && looks >= later.at) { rows = later.rows; later = null; }
  const id = `s${looks}`;
  const list = { title: 'Form', app: 'Notes', shown: '', rows: rows.map(([role, label, value], index) => ({ index, token: `${id}:${index}`, role, label, value: value ?? '' })) };
  return {
    shot: { data: 'AAAA', mimeType: 'image/png', width: 1000, height: 800 },
    geometry: {
      target: { pid, windowId, app: 'Notes', bounds: { x: 0, y: 0, width: 1000, height: 800 } }, shotWidth: 1000, shotHeight: 800, snapshotId: id,
      elements: new Map(list.rows.map((r) => [r.token, { px: { x: 100, y: 100 + r.index * 60 }, pt: { x: 100, y: 100 + r.index * 60 }, role: r.role, label: r.label }])), web: page ? [{ x: 0, y: 0, w: 1000, h: 800 }] : [], browser: page,
    },
    list, text: `whole list: ${list.rows.map((r) => `[${r.index}] ${r.label}`).join(', ')}`,
  };
};
const backend: ComputerBackend = {
  name: 'native', init: async () => undefined, permissions: async () => ({ accessibility: true, screenRecording: true }), requestPermissions: async () => undefined,
  screenSize: async () => ({ width: 1000, height: 800, scale: 1 }), screenshot: async () => ({ data: 'AAAA', mimeType: 'image/png', width: 1000, height: 800 }),
  act: async (a) => { acted.push(a); onAct?.(a); return a.type === 'open_app' ? { text: 'Opened.', opened: { pid: 43, windowId: 9 } } : { text: 'ok' }; },
  windowSnapshot: async ({ pid, windowId }) => snapshot(pid, windowId),
  windowShot: async ({ pid, windowId }) => ({ shot: { data: 'AAAA', mimeType: 'image/png', width: 1000, height: 800 }, target: { pid, windowId, bounds: { x: 0, y: 0, width: 1000, height: 800 } } }),
  readsBack: true, isFront: async () => true, shutdown: async () => undefined,
};

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'appubot-speed-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks), openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test', log: silentLogger, validate: true, port: 0, host: '127.0.0.1', quiet: true, computerBackends: () => [backend], helperTransport: () => null,
  });
  await core.start();
  core.services.computer.settleMs = 0;
});
afterAll(async () => { await core.stop(); rmSync(root, { recursive: true, force: true }); });
let n = 0;
let thread = '';
beforeEach(() => { acted.length = 0; looks = 0; later = null; onAct = null; page = false; core.services.computer.labelWaitMs = null; rows = [['Button', 'Save'], ['Edit', 'Name']]; thread = `thr_${n++}`; });
const at = { pid: 43, windowId: 9 };

describe('a whole job in one call', () => {
  it('waits for what an earlier step opens, then goes on', async () => {
    rows = [];
    later = { at: 4, rows: [['Edit', 'Search']] };
    const r = await core.services.computer.batch([{ type: 'open_app', app: 'Notes' }, { type: 'type', label: 'Search', text: 'hello' }, { type: 'key', key: 'enter' }], 'window', thread);
    expect(r).toMatchObject({ ok: true, done: 3 });
    expect(acted.map((a) => a.type)).toEqual(['open_app', 'type', 'key']);
  });

  it('stops at a label that never shows, and says so', async () => {
    core.services.computer.labelWaitMs = 100;
    const r = await core.services.computer.batch([{ type: 'click', label: 'Nowhere', ...at }, { type: 'key', key: 'enter' }], 'none', thread);
    expect(r).toMatchObject({ ok: false, done: 0 });
    expect(r.text).toContain('Nothing labelled "Nowhere"');
    expect(acted).toEqual([]);
  });

  it('ends a wait the moment its text shows', async () => {
    later = { at: 2, rows: [['Text', 'Saved at noon']] };
    const from = Date.now();
    expect(await core.services.computer.act({ type: 'wait', label: 'Saved', detail: '9000', ...at }, thread)).toMatchObject({ ok: true });
    expect(Date.now() - from).toBeLessThan(3000);
    core.services.computer.labelWaitMs = 50;
    expect(await core.services.computer.act({ type: 'wait', label: 'Gone for good', detail: '9000', ...at }, thread)).toMatchObject({ ok: false, text: expect.stringContaining('did not show') });
  });

  it('never presses a purchase button that only showed up during the call', async () => {
    rows = [];
    later = { at: 2, rows: [['Button', 'Place order now']] };
    const r = await core.services.computer.batch([{ type: 'open_app', app: 'Notes' }, { type: 'click', label: 'now' }], 'none', thread);
    expect(r.ok).toBe(false);
    expect(r.text).toContain("spends the user's money");
    expect(acted.map((a) => a.type)).toEqual(['open_app']);
  });
});

describe('typing into a field of a web page', () => {
  const type: ComputerAction = { type: 'type', label: 'Name', text: 'Ada', ...at };
  it('clicks the field, types, and does it once more where the field is now when nothing arrived', async () => {
    page = true;
    let typed = 0;
    onAct = (a) => { if (a.type === 'type') rows = ++typed === 1 ? [['Text', 'Moved down'], ['Button', 'Save'], ['Edit', 'Name']] : [['Button', 'Save'], ['Edit', 'Name', 'Ada']]; };
    expect(await core.services.computer.act(type, thread)).toMatchObject({ ok: true });
    expect(acted.map((a) => [a.type, a.y])).toEqual([['click', 160], ['type', undefined], ['click', 220], ['type', undefined]]);
  });

  it('says so when the field never takes it, and the rest of the call is not done', async () => {
    page = true;
    const r = await core.services.computer.batch([type, { type: 'key', key: 'enter', ...at }], 'none', thread);
    expect(r).toMatchObject({ ok: false, done: 0, text: expect.stringContaining('did not take the text') });
    expect(acted.filter((a) => a.type === 'key')).toEqual([]);
  });
});

describe('what a step says it changed', () => {
  it('gives the list whole once, then only the rows that are new, changed or gone', async () => {
    expect((await core.services.computer.act({ type: 'window', ...at }, thread)).text).toContain('whole list');
    onAct = () => { rows = [['Button', 'Save'], ['Edit', 'Name', 'Ada'], ['Text', 'Saved']]; };
    const r = await core.services.computer.act({ type: 'click', label: 'Save', ...at }, thread);
    expect(r.text).not.toContain('whole list');
    expect(r.text).toContain('+ [2] Text "Saved"');
    expect(r.text).toContain('~ [1] Edit "Name" = "Ada"');
    onAct = null;
    expect((await core.services.computer.act({ type: 'key', key: 'tab', ...at }, thread)).text).toContain('as you last read them');
    // a look the bot asks for is whole again, and another chat's first one too
    expect((await core.services.computer.act({ type: 'window', ...at }, thread)).text).toContain('whole list');
  });

  it('keeps the numbers the bot knows when the window numbers its rows anew', async () => {
    await core.services.computer.act({ type: 'window', ...at }, thread);
    // a row comes in above: the driver's [0] is now another button
    onAct = (a) => { if (a.type === 'key') rows = [['Button', 'Delete all'], ['Button', 'Save'], ['Edit', 'Name']]; };
    await core.services.computer.act({ type: 'key', key: 'tab', ...at }, thread);
    acted.length = 0;
    await core.services.computer.act({ type: 'click', element: '0', ...at }, thread);
    expect(acted[0]).toMatchObject({ type: 'click', x: 100, y: 160 });
    // and one that left is refused, never another in its place
    onAct = (a) => { if (a.type === 'key') rows = [['Button', 'Delete all']]; };
    await core.services.computer.act({ type: 'key', key: 'tab', ...at }, thread);
    acted.length = 0;
    expect((await core.services.computer.act({ type: 'click', element: '0', ...at }, thread)).ok).toBe(false);
    expect(acted).toEqual([]);
  });
});
