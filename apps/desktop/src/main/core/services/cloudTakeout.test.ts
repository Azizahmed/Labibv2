/**
 * LABIB: the download of what is on a cloud computer (`cloudTakeout.ts`) when things go wrong on the way: a piece that
 * fails or comes cut, a refused pairing, a computer that doesn't open, a download stopped half way.
 * One from a real cloud core: `cloudAccount.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { CloudComputer, CloudConnection, CloudTakeout as Takeout } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { silentLogger } from '../util';
import { CloudTakeout, LinkRefused, type TakeoutLink, type TakeoutOptions } from './cloudTakeout';

const MB = 1024 * 1024;
const kept = (state: 'closed' | 'starting' | 'ready', message?: string): CloudComputer => ({ state: 'export-only', noticeSeq: 0, copy: { state }, ...(message ? { message } : {}) });
const LINK = { publicUrl: 'https://c.test', key: 'k', token: 't', deviceId: 'd', hostName: 'Cloud', role: 'owner', pairedAt: 1 } as CloudConnection;

let dir: string;
let said: (Takeout | undefined)[];
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'labib-takeout-')); said = []; });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

function make(zip: Buffer, o: Partial<TakeoutOptions> & { piece?: TakeoutLink['piece'] } = {}): { t: CloudTakeout; asked: [number, number][]; closed: () => number } {
  const asked: [number, number][] = [];
  let closed = 0;
  const { piece, ...rest } = o;
  const t = new CloudTakeout({ log: silentLogger, deps: { downloadsDir: () => dir } } as unknown as CoreCtx, {
    open: async () => kept('ready'), computer: async () => kept('ready'), connection: () => LINK, pair: async () => undefined, forgetLink: () => undefined,
    link: async () => ({
      pack: async () => ({ fileId: 'f', size: zip.length }),
      piece: async (id, from, to) => { asked.push([from, to]); return piece ? piece(id, from, to) : zip.subarray(from, to); },
      close: () => { closed++; },
    }),
    onChange: (x) => said.push(x), lookEveryMs: 1, retryAfterMs: 1, ...rest,
  });
  return { t, asked, closed: () => closed };
}
const end = async (): Promise<Takeout> => {
  await expect.poll(() => said.at(-1)?.step, { interval: 5 }).toMatch(/done|failed/);
  return said.at(-1)!;
};

describe('downloading what is on a cloud computer', () => {
  it('a piece that fails or comes cut is asked for again, and the file is whole', async () => {
    const zip = randomBytes(20 * MB);
    let n = 0;
    const { t, asked, closed } = make(zip, { piece: async (_id, from, to) => { n++; if (n === 2) throw new Error('the connection closed'); return n === 3 ? zip.subarray(from, to - 5) : zip.subarray(from, to); } });
    t.start();
    const done = await end();
    expect(done).toMatchObject({ step: 'done', size: zip.length });
    expect(readFileSync(done.path!).equals(zip)).toBe(true);
    expect(asked).toEqual([[0, 8 * MB], [8 * MB, 16 * MB], [8 * MB, 16 * MB], [8 * MB, 16 * MB], [16 * MB, 20 * MB]]);
    expect(readdirSync(dir)).toHaveLength(1);
    expect(closed()).toBe(1);
  });

  it('gives up on a piece that never comes, says so, and leaves no half file', async () => {
    const { t, asked, closed } = make(randomBytes(1000), { piece: async () => { throw new Error('Your cloud computer didn’t answer. Try again in a moment.'); } });
    t.start();
    expect(await end()).toEqual({ step: 'failed', error: 'Your cloud computer didn’t answer. Try again in a moment.' });
    expect(asked).toHaveLength(6);
    expect(readdirSync(dir)).toEqual([]);
    expect(closed()).toBe(1);
    expect(t.active).toBe(false);
  });

  it('stopped half way: nothing is left and nothing more is said; started again, it works', async () => {
    const zip = randomBytes(1000);
    let go!: () => void;
    const held = new Promise<void>((r) => { go = r; });
    let first = true;
    const { t, closed } = make(zip, { piece: async (_id, from, to) => { if (first) { first = false; await held; } return zip.subarray(from, to); } });
    t.start();
    await expect.poll(() => said.at(-1)?.step, { interval: 5 }).toBe('downloading');
    t.clear();
    go();
    await expect.poll(closed, { interval: 5 }).toBe(1);
    expect(said.at(-1)).toBeUndefined();
    expect(readdirSync(dir)).toEqual([]);
    t.start();
    expect((await end()).step).toBe('done');
  });

  it('waits for the computer to open, past a read that fails, and never writes over a file of the same name', async () => {
    let looks = 0;
    const { t } = make(randomBytes(10), { open: async () => kept('starting'), computer: async () => { looks++; if (looks === 2) throw new Error('offline'); return kept(looks < 4 ? 'starting' : 'ready'); } });
    const d = new Date();
    const name = `Labib ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.zip`;
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name), 'mine');
    t.start();
    const done = await end();
    expect(looks).toBe(4);
    expect(done.path).not.toBe(join(dir, name));
    expect(readFileSync(join(dir, name), 'utf8')).toBe('mine');
  });

  it('a computer that couldn’t be opened fails with the backend’s own words', async () => {
    const { t } = make(randomBytes(10), { open: async () => kept('starting'), computer: async () => kept('closed', 'It couldn’t be opened.') });
    t.start();
    expect(await end()).toEqual({ step: 'failed', error: 'It couldn’t be opened.' });
  });

  it('pairs again once when the computer refuses this one, and not a second time', async () => {
    let has: CloudConnection | null = LINK;
    let refuse = 1; let pairs = 0;
    const o = (): Partial<TakeoutOptions> => ({
      connection: () => has, forgetLink: () => { has = null; }, pair: async () => { pairs++; has = LINK; },
      link: async () => { if (refuse-- > 0) throw new LinkRefused('unknown device'); return { pack: async () => ({ fileId: 'f', size: 3 }), piece: async () => new Uint8Array(3), close: () => undefined }; },
    });
    make(Buffer.alloc(3), o()).t.start();
    expect((await end()).step).toBe('done');
    expect(pairs).toBe(1);
    said = []; refuse = 2;
    make(Buffer.alloc(3), o()).t.start();
    expect((await end()).step).toBe('failed');
    expect(pairs).toBe(2);
  });

  it('one at a time: another computer’s is refused while one runs', () => {
    const { t } = make(randomBytes(10), { open: () => new Promise(() => undefined) });
    t.start();
    expect(() => t.start('team_1')).toThrow(/Another download is running/);
    t.clear();
    const words = said.length;
    t.clear(); // nothing there: nothing said
    expect(said).toHaveLength(words);
    expect(t.start('team_1')).toEqual({ step: 'opening', team: 'team_1' });
    t.clear();
  });
});
