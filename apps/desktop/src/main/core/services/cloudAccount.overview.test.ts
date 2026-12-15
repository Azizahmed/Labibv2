/**
 * LABIB: Billing showed "Plans appear when Labib connects to its servers" to a signed-in owner (Windows 2026.1215.1).
 * The backend answered `GET /v1/overview` 200, but a Labib host reports a computer's real memory with tenths
 * (`computer.computer.shape.memory: 2.4`), the protocol wanted a whole number, the whole overview was refused, and the
 * catalog was only read after a good overview. These play that answer (the fake backend's own, with the real one's
 * extra fields) and a failing account read, and check the plans show either way and the failure reaches the log.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CoreCtx } from '../context';
import type { Logger } from '../util';
import { CloudAccountService } from './cloudAccount';
import { CloudFakeBackend } from './cloudFake';

let root: string;
let acc: CloudAccountService | null = null;
let fake: CloudFakeBackend | null = null;

afterEach(() => {
  acc?.shutdown();
  fake?.close();
  acc = null; fake = null;
  rmSync(root, { recursive: true, force: true });
});

/** what the real backend sent the owner's app beside the fake's answer: a host's memory in tenths, a finished repair */
function likeTheOwners(o: any): any {
  o.computer.computer.shape = { cpu: 2, disk: 12, memory: 2.4 };
  o.computer.computer.nextWakeAt = 1797300000000;
  o.computer.repair = {
    id: 'rep_test', kind: 'update', state: 'done', notes: [], message: 'Updated.', startedAt: 1797200000000, updatedAt: 1797200600000,
    finishedAt: 1797200600000, fromVersion: 2, toVersion: 3, backup: { id: 'bk_test', kind: 'manual', createdAt: 1797199000000, sizeBytes: 123456 },
  };
  return o;
}

function make(answer: (path: string, res: Response) => Promise<Response>) {
  root = mkdtempSync(join(tmpdir(), 'labib-cloud-overview-'));
  const dataDir = join(root, 'data');
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(join(dataDir, 'cloud-fake.json'), JSON.stringify({ state: 'running' }));
  writeFileSync(join(dataDir, 'cloud-account.json'), JSON.stringify({ token: 'cs_fake_test', sealed: false, email: 'you@example.com', signedInAt: 0 }));
  fake = new CloudFakeBackend({ state: 'running', file: join(dataDir, 'cloud-fake.json'), pairing: async () => { throw new Error('not here'); }, publicUrl: () => 'http://127.0.0.1:1' });
  const paths: string[] = [];
  const warned: string[] = [];
  const log: Logger = { debug() {}, info() {}, error() {}, warn: (...a: unknown[]) => { warned.push(a.map(String).join(' ')); } };
  const f = fake.fetch;
  const cloudFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const path = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url).pathname;
    paths.push(path);
    return answer(path, await f(input, init));
  }) as typeof fetch;
  const ctx = {
    deps: { cloudBackendUrl: 'https://cloud.test/', cloudFetch, hostName: 'PC', version: '0', openExternal: () => undefined, windowHidden: () => false, log },
    paths: { dataDir }, log, bus: { emit: () => undefined },
    s: { notifications: { notify: () => undefined } }, gateway: { port: 0 },
  } as unknown as CoreCtx;
  acc = new CloudAccountService(ctx);
  return { acc, paths, warned };
}

describe('Billing’s plans and the account read', () => {
  it('reads an overview whose computer has memory in tenths, with the plans', async () => {
    const { acc, paths, warned } = make(async (path, res) => (path.endsWith('/overview') ? Response.json(likeTheOwners(await res.json())) : res));
    const v = await acc.refresh();
    expect(v.error).toBeUndefined();
    expect(v.account?.email).toBe('you@example.com');
    expect(v.computer?.computer?.shape?.memory).toBe(2.4);
    expect(v.computer?.repair?.state).toBe('done');
    expect(v.catalog?.plans.length).toBeGreaterThan(0);
    expect(paths.some((p) => p.endsWith('/billing/catalog'))).toBe(true);
    expect(warned).toEqual([]);
  });

  it('still lists the plans when the account can’t be read, and says why in the log without the token or email', async () => {
    const { acc, paths, warned } = make(async (path, res) => (path.endsWith('/overview') ? Response.json({ account: { id: 'acc_1' }, computer: 'what' }) : res));
    const v = await acc.refresh();
    expect(v.error).toMatch(/shape this app doesn’t know/);
    expect(v.account).toBeUndefined();
    expect(v.catalog?.plans.map((p) => p.id)).toContain('starter');
    expect(paths.filter((p) => p.endsWith('/billing/catalog'))).toHaveLength(1);
    expect(warned.some((l) => l.startsWith('cloud: reading the account failed'))).toBe(true);
    expect(warned.join('\n')).not.toMatch(/cs_fake_test|you@example\.com/);
  });

  it('says a failed catalog read in the log', async () => {
    const { acc, warned } = make(async (path, res) => (path.endsWith('/billing/catalog') ? new Response('{"error":{"code":"x","message":"down"}}', { status: 503, headers: { 'content-type': 'application/json' } }) : res));
    const v = await acc.refresh();
    expect(v.account).toBeDefined();
    expect(v.catalog).toBeUndefined();
    expect(warned.some((l) => l.startsWith('cloud: reading the catalog failed'))).toBe(true);
  });
});
