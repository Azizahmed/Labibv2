/**
 * LABIB: what a bot's bundle carries for Labib (Copy to…): its face (`avatarStyle`) both ways; the folder it works in
 * (`folder`) kept only when the bundle goes back into the computer that made it and that folder is there; a bundle
 * from an older computer, without either, still unpacks as it did; and a copy whose name is taken here becomes
 * "<name> (copy)", then "<name> (copy 2)".
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWriteStream, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Methods, type Bot } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';
import { ZipReader, importName, keptFolder } from './botBundle';
import { ZipWriter } from './cloudExport';

let a: Core;
let b: Core;
let root: string;
const FACE = { character: null, shape: 'cloud', colour: 7, expression: 'happy', eye_size: 1.2 };

function makeCore(dir: string, hostName: string): Core {
  const dataDir = join(dir, 'data');
  return createCore({
    paths: { dataDir, botsRoot: join(dir, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(dataDir, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName, log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
  });
}

/** packs `bot` on `from` and uploads the bundle to `to`, as the window carries it; `edit` changes it on the way */
async function carry(from: Core, to: Core, bot: Bot, edit?: (entries: Map<string, Buffer>) => void): Promise<string> {
  const { file } = await from.services.botBundle.export(bot.id);
  let bytes = readFileSync(from.services.files.getRecord(file.id)!.storedPath);
  if (edit) {
    const zip = new ZipReader(bytes);
    const entries = new Map(zip.entries().map((e) => [e.name, zip.read(e.name)!]));
    edit(entries);
    const path = join(root, `edited-${Date.now()}.zip`);
    const w = new ZipWriter(createWriteStream(path));
    for (const [name, data] of entries) await w.bytes(name, data);
    await w.finish();
    bytes = readFileSync(path);
  }
  return to.services.files.upload(bytes, file.name, 'application/zip').id;
}

const json = (b: Buffer) => JSON.parse(b.toString('utf8')) as Record<string, unknown>;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-bundle-'));
  a = makeCore(join(root, 'a'), 'My computer');
  b = makeCore(join(root, 'b'), 'Labib Cloud');
  await a.start();
  await b.start();
});

afterAll(async () => {
  await a.stop();
  await b.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('a bot’s bundle, for Labib', () => {
  it('keeps its face, and its working folder on the same computer while the folder is there', async () => {
    const work = join(root, 'work', 'ledgers');
    const bot = a.services.bots.create(Methods['bots.create'].params.parse({ name: 'Faced', providerId: 'claude-code', avatarStyle: FACE, folder: work }));
    expect(bot.folder).toBe(work);
    const r = await a.services.botBundle.import({ fileId: await carry(a, a, bot) });
    expect(r.bot.id).not.toBe(bot.id);
    expect(r.bot.avatarStyle).toEqual(bot.avatarStyle);
    expect(r.bot.avatarStyle).toMatchObject({ shape: 'cloud', colour: 7, expression: 'happy' });
    expect(r.bot.folder).toBe(work);
    expect(r.notes.join('\n')).not.toMatch(/folder/);
  });

  it('drops the working folder on another computer, and keeps the face there', async () => {
    const bot = a.services.bots.list().find((x) => x.name === 'Faced')!;
    const r = await b.services.botBundle.import({ fileId: await carry(a, b, bot) });
    expect(r.bot.avatarStyle).toEqual(bot.avatarStyle);
    expect(r.bot.folder).toBeUndefined();
    expect(r.notes.join('\n')).toMatch(/its own folder/);
    // the bundle named the computer it came from, and that isn't this one
    expect(r.manifest.from.computerId).toBeTruthy();
  });

  it('drops the working folder on the same computer when the folder is gone', async () => {
    const gone = join(root, 'work', 'gone');
    const bot = a.services.bots.create({ name: 'Wanderer', providerId: 'claude-code', folder: gone });
    const fileId = await carry(a, a, bot);
    rmSync(gone, { recursive: true, force: true });
    const r = await a.services.botBundle.import({ fileId });
    expect(r.bot.folder).toBeUndefined();
  });

  it('still unpacks a bundle from an older computer, with no face, folder or computer id', async () => {
    const bot = a.services.bots.list().find((x) => x.name === 'Faced')!;
    const fileId = await carry(a, a, bot, (entries) => {
      const fields = json(entries.get('bot.json')!);
      delete fields.avatarStyle;
      delete fields.folder;
      entries.set('bot.json', Buffer.from(JSON.stringify(fields)));
      const manifest = json(entries.get('manifest.json')!) as { from: Record<string, unknown> };
      delete manifest.from.computerId;
      entries.set('manifest.json', Buffer.from(JSON.stringify(manifest)));
    });
    const r = await a.services.botBundle.import({ fileId });
    expect(r.bot.name).toBe('Faced');
    expect(r.bot.avatarStyle).toBeUndefined();
    expect(r.bot.folder).toBeUndefined();
    expect(r.bot.color).toBe(bot.color);
  });

  it('ignores a face the avatar rules refuse, and a folder from another computer that happens to exist here', async () => {
    const here = join(root, 'shared');
    mkdirSync(here, { recursive: true });
    const bot = a.services.bots.list().find((x) => x.name === 'Faced')!;
    const fileId = await carry(a, b, bot, (entries) => {
      entries.set('bot.json', Buffer.from(JSON.stringify({ ...json(entries.get('bot.json')!), avatarStyle: { shape: 'nope', colour: 'red' }, folder: here })));
    });
    const r = await b.services.botBundle.import({ fileId });
    expect(r.bot.avatarStyle).toBeUndefined();
    expect(r.bot.folder).toBeUndefined();
  });

  it('names a copy “(copy)” when its name is taken there, then adds a number', async () => {
    const bot = b.services.bots.create({ name: 'Rasikh', providerId: 'claude-code' });
    const first = await b.services.botBundle.import({ fileId: await carry(b, b, bot), nameIfTaken: 'Rasikh (copy)' });
    expect(first.bot.name).toBe('Rasikh (copy)');
    const second = await b.services.botBundle.import({ fileId: await carry(b, b, bot), nameIfTaken: 'Rasikh (copy)' });
    expect(second.bot.name).toBe('Rasikh (copy 2)');
    // in Arabic the window sends its own words
    const third = await b.services.botBundle.import({ fileId: await carry(b, b, bot), nameIfTaken: 'Rasikh (نسخة)' });
    expect(third.bot.name).toBe('Rasikh (نسخة)');
    // a free name stays as it is; without `nameIfTaken` (Move, Transfer) the name is kept as before
    const other = await a.services.botBundle.import({ fileId: await carry(b, a, bot), nameIfTaken: 'Rasikh (copy)' });
    expect(other.bot.name).toBe('Rasikh');
    const plain = await b.services.botBundle.import({ fileId: await carry(b, b, bot) });
    expect(plain.bot.name).toBe('Rasikh');
  });
});

describe('importName and keptFolder', () => {
  it('pick the first free name, case aside', () => {
    expect(importName('Ada', 'Ada (copy)', ['Bo'])).toBe('Ada');
    expect(importName('Ada', 'Ada (copy)', ['ada'])).toBe('Ada (copy)');
    expect(importName('Ada', 'Ada (copy)', ['Ada', 'Ada (copy)', 'Ada (copy 2)'])).toBe('Ada (copy 3)');
    expect(importName('Ada', 'Ada copy', ['Ada', 'Ada copy'])).toBe('Ada copy 2');
    expect(importName('Ada', undefined, ['Ada'])).toBe('Ada');
    expect(importName('Ada', '  ', ['Ada'])).toBe('Ada');
  });

  it('keep a folder only when it is from here, absolute and a folder', () => {
    expect(keptFolder(root, true)).toBe(root);
    expect(keptFolder(root, false)).toBeUndefined();
    expect(keptFolder('relative/path', true)).toBeUndefined();
    expect(keptFolder(join(root, 'nope'), true)).toBeUndefined();
    expect(keptFolder(42, true)).toBeUndefined();
  });
});
