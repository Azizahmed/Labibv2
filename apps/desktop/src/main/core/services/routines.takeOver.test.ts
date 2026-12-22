/**
 * Routines on one of several synced copies (sync/runner.ts): what was missed runs once the copy is known to run them,
 * never what the copy before it covered.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCore, type Core } from '../app';
import { FakeRuntime } from '../testing/fakeRuntime';
import type { Runner } from '../sync/runner';
import { silentLogger } from '../util';

let core: Core;
let runtime: FakeRuntime;
let root: string;
const MIN = 60_000;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-takeover-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'pc', log: silentLogger, validate: true, port: 0, quiet: true, computerBackends: () => [], helperTransport: () => null,
  });
  await core.start();
  runtime.reply = () => 'done';
});
afterAll(async () => { await core.stop(); rmSync(root, { recursive: true, force: true }); });

it('runs what came due after the last copy’s word, once, and as the routine says of a missed run', async () => {
  const s = core.services;
  const asked: number[] = [];
  s.runner = { mayRun: async (due: number) => { asked.push(due); return true; }, epoch: 1, mine: true } as unknown as Runner;
  const now = Date.now();
  const at = new Date(now - 3 * MIN);
  const due = new Date(at).setSeconds(0, 0);
  const make = (name: string, when: Date, extra: object = {}) => {
    const r = s.routines.create({ botId: s.bots.list()[0]!.id, name, prompt: name, schedule: `${when.getMinutes()} ${when.getHours()} * * *`, enabled: true, deliverTo: 'thread', ...extra });
    core.ctx.store.routines.update((l) => l.map((x) => (x.id === r.id ? { ...x, createdAt: now - 48 * 60 * MIN } : x)));
    return r.id;
  };
  const recent = make('recent', at);
  const old = make('old', new Date(now - 60 * MIN));
  const oldAsk = make('oldAsk', new Date(now - 60 * MIN), { onMissed: 'once' });
  const ran = (id: string) => s.routines.list().find((r) => r.id === id)!.lastRunAt !== undefined;
  const settle = () => new Promise((r) => setTimeout(r, 200));

  s.routines.takeOver(due, now); // covered by the copy before
  await settle();
  expect(asked).toEqual([]);

  s.routines.takeOver(due - 1, now);
  await settle();
  expect([ran(recent), ran(old), ran(oldAsk)]).toEqual([true, false, false]);

  s.routines.takeOver(now - 90 * MIN, now);
  await settle();
  expect([ran(recent), ran(old), ran(oldAsk)]).toEqual([true, false, true]); // an hour late: only the one that asks for it
  expect(asked.filter((d) => d === due)).toHaveLength(1);
});
