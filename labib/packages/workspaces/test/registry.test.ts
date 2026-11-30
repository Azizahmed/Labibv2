/** The registry, the marks, the paths, the rules, the plan gate and the hand-over: no core. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  carryComputerState, deleteOutcome, folderName, freeMark, markTaken, pathsFor, planGate, purgeDue, Registry, registryFile,
  removeWorkspaceFolders, sixMonthsAfter, validId, validMark, WorkspaceError, type PathsLike, type WorkspaceItem,
} from '../src';

let root: string;
let personal: PathsLike;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'labib-ws-'));
  personal = { dataDir: join(root, 'data'), botsRoot: join(root, 'home', 'Labib'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs') };
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const item = (over: Partial<WorkspaceItem> = {}): WorkspaceItem => ({ id: 'wabcdef12', name: 'Clients', kind: 'local', mark: { colour: 3, pattern: 4 }, state: 'active', createdAt: 1, folder: 'Clients', ...over });

describe('the registry', () => {
  it('has Personal, current, before any file exists, and writes nothing until something changes', () => {
    const reg = new Registry(registryFile(personal));
    expect(reg.current).toBe('personal');
    expect(reg.items().map((i) => [i.id, i.name, i.kind, i.state])).toEqual([['personal', 'Personal', 'local', 'active']]);
    expect(existsSync(registryFile(personal))).toBe(false);
  });

  it('writes { v: 1, current, items } and reads it back', () => {
    const reg = new Registry(registryFile(personal));
    reg.add(item());
    reg.setCurrent('wabcdef12');
    reg.patch('wabcdef12', { usedAt: 5, muted: true });
    const file = JSON.parse(readFileSync(registryFile(personal), 'utf8')) as { v: number; current: string; items: WorkspaceItem[] };
    expect(file.v).toBe(1);
    expect(file.current).toBe('wabcdef12');
    expect(file.items.map((i) => i.id)).toEqual(['personal', 'wabcdef12']);
    expect(statSync(registryFile(personal)).mode & 0o777).toBe(0o600);
    const again = new Registry(registryFile(personal));
    expect(again.current).toBe('wabcdef12');
    expect(again.get('wabcdef12')).toMatchObject({ name: 'Clients', usedAt: 5, muted: true, folder: 'Clients' });
    // undefined in a patch removes the field
    again.patch('wabcdef12', { muted: undefined });
    expect(new Registry(registryFile(personal)).get('wabcdef12')!.muted).toBeUndefined();
  });

  it('keeps an unreadable file aside and starts again from Personal', () => {
    mkdirSync(personal.dataDir, { recursive: true });
    writeFileSync(registryFile(personal), '{ not json');
    const reg = new Registry(registryFile(personal), () => 42);
    expect(reg.items().map((i) => i.id)).toEqual(['personal']);
    expect(readdirSync(personal.dataDir)).toContain('workspaces.json.unreadable-42');
  });

  it('drops entries with ids that could reach outside its folders, and a current that is gone', () => {
    mkdirSync(personal.dataDir, { recursive: true });
    writeFileSync(registryFile(personal), JSON.stringify({ v: 1, current: '../x', items: [item({ id: '../../etc' }), item()] }));
    const reg = new Registry(registryFile(personal));
    expect(reg.items().map((i) => i.id)).toEqual(['personal', 'wabcdef12']);
    expect(reg.current).toBe('personal');
    expect(validId('w..')).toBe(false);
    expect(validId('personal')).toBe(true);
  });

  it('never removes Personal; removing the current one makes Personal current', () => {
    const reg = new Registry(registryFile(personal));
    expect(() => reg.remove('personal')).toThrow(WorkspaceError);
    reg.add(item());
    reg.setCurrent('wabcdef12');
    reg.remove('wabcdef12');
    expect(reg.current).toBe('personal');
  });
});

describe('the marks', () => {
  it('knows a taken colour and pattern, apart from the item itself', () => {
    const items = [{ id: 'personal', mark: { colour: 0, pattern: 0 } }, { id: 'a', mark: { colour: 3, pattern: 4 } }];
    expect(markTaken(items, { colour: 3, pattern: 4 })).toBe(true);
    expect(markTaken(items, { colour: 3, pattern: 4 }, 'a')).toBe(false);
    expect(markTaken(items, { colour: 4, pattern: 3 })).toBe(false);
    expect(validMark({ colour: 12, pattern: 0 })).toBe(false);
    expect(validMark({ colour: 11, pattern: 11 })).toBe(true);
  });

  it('finds a free pair, and none once all 144 are worn', () => {
    const all = Array.from({ length: 144 }, (_, k) => ({ id: String(k), mark: { colour: Math.floor(k / 12), pattern: k % 12 } }));
    expect(freeMark(all)).toBeNull();
    const m = freeMark(all.slice(1), () => 0.99);
    expect(m).toEqual({ colour: 0, pattern: 0 });
  });
});

describe('the paths', () => {
  it('Personal is today\'s data where it is, with the computer\'s folder its own', () => {
    const p = pathsFor(personal, { id: 'personal' });
    expect(p).toEqual({ ...personal, systemDir: personal.dataDir });
    expect(p.agentDir).toBeUndefined();
  });

  it('another workspace keeps its data under workspaces/<id> and its bots beside ~/Labib, sharing systemDir and agentDir', () => {
    const p = pathsFor(personal, item());
    expect(p.dataDir).toBe(join(personal.dataDir, 'workspaces', 'wabcdef12'));
    expect(p.filesDir).toBe(join(personal.dataDir, 'workspaces', 'wabcdef12', 'files'));
    expect(p.botsRoot).toBe(join(root, 'home', 'Labib Workspaces', 'Clients'));
    expect(p.systemDir).toBe(personal.dataDir);
    expect(p.agentDir).toBe(personal.dataDir);
    expect(p.logsDir).toBe(personal.logsDir);
    // a cloud-style agentDir given for Personal is everyone's
    expect(pathsFor({ ...personal, agentDir: '/agents' }, item()).agentDir).toBe('/agents');
  });

  it('names the bots folder after the workspace, safely and once', () => {
    expect(folderName('عملاء الرياض', () => false)).toBe('عملاء الرياض');
    expect(folderName('a/b\\c:d', () => false)).toBe('a-b-c-d');
    expect(folderName('..', () => false)).toBe('Workspace');
    expect(folderName('Clients', (c) => c === 'Clients' || c === 'Clients 2')).toBe('Clients 3');
  });

  it('removes a workspace\'s two folders and nothing of Personal\'s', () => {
    const p = pathsFor(personal, item());
    for (const d of [p.dataDir, p.botsRoot, personal.botsRoot]) mkdirSync(d, { recursive: true });
    writeFileSync(join(personal.botsRoot, 'keep.md'), 'mine');
    expect(removeWorkspaceFolders(personal, item())).toEqual([p.dataDir, p.botsRoot]);
    expect(existsSync(p.dataDir) || existsSync(p.botsRoot)).toBe(false);
    expect(readFileSync(join(personal.botsRoot, 'keep.md'), 'utf8')).toBe('mine');
    expect(() => removeWorkspaceFolders(personal, item({ id: 'personal' }))).toThrow();
    expect(() => removeWorkspaceFolders(personal, item({ folder: '..' }))).toThrow(/refusing/);
  });
});

describe('deleting and purging', () => {
  const now = Date.UTC(2026, 10, 30);
  it('Personal is refused; never used is deleted; used is archived', () => {
    expect(deleteOutcome(item({ id: 'personal' }))).toBe('forbidden');
    expect(deleteOutcome(item())).toBe('deleted');
    expect(deleteOutcome(item({ usedAt: 2 }))).toBe('archived');
  });

  it('purges an archive six months on, unused since; never before, never Personal or the current one', () => {
    const archivedAt = Date.UTC(2026, 4, 1);
    const old = item({ state: 'archived', usedAt: archivedAt - 1000, archivedAt });
    expect(sixMonthsAfter(archivedAt)).toBe(Date.UTC(2026, 10, 1));
    expect(purgeDue(old, Date.UTC(2026, 9, 31), 'personal')).toBe(false);
    expect(purgeDue(old, now, 'personal')).toBe(true);
    expect(purgeDue(old, now, old.id)).toBe(false);
    expect(purgeDue({ ...old, usedAt: archivedAt + 1 }, now, 'personal')).toBe(false);
    expect(purgeDue({ ...old, state: 'active' }, now, 'personal')).toBe(false);
    expect(purgeDue({ ...old, id: 'personal' }, now, 'x')).toBe(false);
    // 31 August + six months: the end of February
    expect(new Date(sixMonthsAfter(Date.UTC(2026, 7, 31, 12))).getUTCDate()).toBe(28);
  });
});

describe('the plan gate', () => {
  it('allows a running plan, refuses none, and allows (unknown) when nothing can be read', () => {
    expect(planGate(null)).toEqual({ allowed: true, basis: 'unknown' });
    expect(planGate({ signedIn: false })).toEqual({ allowed: true, basis: 'unknown' });
    expect(planGate({ signedIn: true, account: { plan: 'pro' }, readAt: 1, error: 'offline' })).toEqual({ allowed: true, basis: 'unknown' });
    expect(planGate({ signedIn: true, account: { plan: 'pro', status: 'active' }, readAt: 1 })).toEqual({ allowed: true, basis: 'paid' });
    expect(planGate({ signedIn: true, account: {}, readAt: 1, teams: [{ team: { plan: 'team', status: 'active' } }] })).toEqual({ allowed: true, basis: 'paid' });
    expect(planGate({ signedIn: true, account: {}, readAt: 1 })).toEqual({ allowed: false });
    expect(planGate({ signedIn: true, account: { plan: 'pro', status: 'ended' }, readAt: 1 })).toEqual({ allowed: false });
  });
});

describe('handing the computer over', () => {
  it('carries the sign-in and the computer\'s settings, and leaves the workspace\'s own', () => {
    const a = join(root, 'a');
    const b = join(root, 'b');
    mkdirSync(a, { recursive: true });
    mkdirSync(b, { recursive: true });
    writeFileSync(join(a, 'cloud-account.json'), '{"token":"tok-test-0000"}');
    writeFileSync(join(a, 'settings.json'), JSON.stringify({ gateway: { port: 7999 }, onboarded: true, globalInstructions: 'A' }));
    writeFileSync(join(b, 'settings.json'), JSON.stringify({ gateway: { port: 7890 }, globalInstructions: 'B', defaultModelId: 'x' }));
    writeFileSync(join(b, 'cloud-view.json'), 'stale');
    carryComputerState(a, b);
    expect(readFileSync(join(b, 'cloud-account.json'), 'utf8')).toBe('{"token":"tok-test-0000"}');
    expect(statSync(join(b, 'cloud-account.json')).mode & 0o777).toBe(0o600);
    expect(existsSync(join(b, 'cloud-view.json'))).toBe(false);
    expect(JSON.parse(readFileSync(join(b, 'settings.json'), 'utf8'))).toEqual({ gateway: { port: 7999 }, onboarded: true, globalInstructions: 'B', defaultModelId: 'x' });
  });
});
