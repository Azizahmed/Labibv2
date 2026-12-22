/**
 * A file that can't be read, or can't be put in place, while the home moves (docs/HOME-PLAN.md, "Every case"): it is
 * never taken for deleted, and no move finishes without it.
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Core } from '../../desktop/src/main/core/app';
import { agent, backendHome, finishCloud, folderFile, hasAll, look, lookUntil, movedBack, movedUp, sha, write } from './cuts';
import { stopTwo, two, use, workedInCloud } from './moves';
import { twoCopies } from './twoCopies';

/** read access taken away (a file another program holds shut, a folder with other rights); answers how to give it back */
function shut(path: string): () => void {
  if (process.platform === 'win32') {
    const who = userInfo().username;
    execFileSync('icacls', [path, '/deny', `${who}:(RD)`], { stdio: 'ignore' });
    return () => { execFileSync('icacls', [path, '/remove:d', who], { stdio: 'ignore' }); };
  }
  chmodSync(path, 0);
  return () => chmodSync(path, 0o755);
}

const opened: (() => void)[] = [];
afterEach(async () => {
  for (const open of opened.splice(0)) open();
  await stopTwo();
});
const lock = (path: string) => {
  const open = shut(path);
  opened.push(open);
  return () => { opened.splice(opened.indexOf(open), 1); open(); };
};

const path = (c: Core, botId: string, rel: string) => join(c.services.bots.get(botId)!.workspace, ...rel.split('/'));
const read = (p: string) => (existsSync(p) ? sha(readFileSync(p)) : 'gone');

/** tries the move a few times over */
async function tries(t: typeof two, n = 4): Promise<void> {
  for (let i = 0; i < n; i++) await look(t);
}

describe('a file on the computer that can’t be read as the home moves up', () => {
  it.each(['outbox/locked.bin', 'outbox/shut/inside.bin'])('%s: not deleted, the move waits, and it goes up once it can be read', async (rel) => {
    const made = await up();
    const { botId, things } = made;
    const bytes = write(two.mac.core, botId, rel, randomBytes(4000));
    two.mac.core.services.sync!.scanAgent(two.mac.core.services.bots.get(botId)!);
    const open = lock(path(two.mac.core, botId, rel.includes('shut') ? 'outbox/shut' : rel));
    // nothing remembers what was in it: Labib was started again
    await two.mac.restart();

    await tries(two);
    expect(await backendHome(two), 'the move finished without the file').not.toBe('cloud');

    open();
    expect(read(path(two.mac.core, botId, rel))).toBe(sha(bytes));
    await lookUntil(two, movedUp(two), 'moved up');
    for (const c of [two.mac.core, two.cloud.core]) hasAll(c, [...things, folderFile(botId, rel, bytes)]);
  }, 60_000);

  it('one made and never read: the move waits for it', async () => {
    const { botId, things } = await up();
    const bytes = write(two.mac.core, botId, 'outbox/new.bin', randomBytes(4000));
    const open = lock(path(two.mac.core, botId, 'outbox/new.bin'));

    await tries(two);
    expect(await backendHome(two), 'the move finished without the file').not.toBe('cloud');

    open();
    await lookUntil(two, movedUp(two), 'moved up');
    for (const c of [two.mac.core, two.cloud.core]) hasAll(c, [...things, folderFile(botId, 'outbox/new.bin', bytes)]);
  }, 60_000);
});

async function up(): Promise<{ botId: string; things: ReturnType<typeof agent>['things'] }> {
  const t = use(await twoCopies());
  t.h.ctx.config.syncAccounts.all = true;
  const made = agent(t.mac.core, 'Writer');
  await t.cloud.core.services.runner!.tick();
  await t.mac.core.services.runner!.tick();
  return { botId: made.id, things: made.things };
}

describe('a file in the cloud that can’t be read as the home moves back', () => {
  it.each([['read before', true], ['never read', false]] as const)('%s: the move waits, and it comes down once it can be read', async (_n, scanned) => {
    const { things, botId } = await workedInCloud();
    const rel = 'outbox/cloud-locked.bin';
    const bytes = write(two.cloud.core, botId, rel, randomBytes(4000));
    if (scanned) two.cloud.core.services.sync!.scanAgent(two.cloud.core.services.bots.get(botId)!);
    const p = path(two.cloud.core, botId, rel);
    const open = lock(p);
    await two.restartCloud();
    await finishCloud(two);

    await tries(two);
    expect(await backendHome(two), 'the move finished without the file').toBe('cloud');

    open();
    expect(read(p)).toBe(sha(bytes));
    await lookUntil(two, movedBack(two), 'moved back');
    hasAll(two.mac.core, [...things, folderFile(botId, rel, bytes)]);
  }, 60_000);
});

describe('a file that can’t be put in place on the other copy', () => {
  it('the move up waits for it, and nothing is deleted on the computer', async () => {
    const { botId, things } = await up();
    const rel = 'outbox/blocked.bin';
    const bytes = write(two.mac.core, botId, rel, randomBytes(4000));
    two.mac.core.services.sync!.scanAgent(two.mac.core.services.bots.get(botId)!);
    await two.mac.core.services.cloudSync!.round('first');
    const next = write(two.mac.core, botId, rel, randomBytes(5000));
    two.mac.core.services.sync!.scanAgent(two.mac.core.services.bots.get(botId)!);
    // something stands where it goes, there
    const there = path(two.cloud.core, botId, rel);
    expect(read(there)).toBe(sha(bytes));
    rmSync(there);
    mkdirSync(there);

    await tries(two);
    expect(await backendHome(two), 'the move finished without the file').not.toBe('cloud');
    expect(read(path(two.mac.core, botId, rel))).toBe(sha(next));

    rmSync(there, { recursive: true });
    await lookUntil(two, movedUp(two), 'moved up');
    for (const c of [two.mac.core, two.cloud.core]) hasAll(c, [...things, folderFile(botId, rel, next)]);
  }, 60_000);
});
