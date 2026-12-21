/**
 * LABIB (wave 4): files that reach an agent whole. `skills.install` (Marketplace › Upload skill): a SKILL.md or a
 * `.skill` package into agents' skills folders, refused when unsafe (a path out of the folder, a symbolic link), never
 * over a skill of the same name unless asked, and only for the person (not a limited device, not a bot). And a team's
 * room: files the person attaches (`groups.send attachments`) land in each answering member's own inbox, and its turn
 * names them there.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Methods, SKILL_UPLOAD, type Bot, type MethodParams } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import { FakeRuntime } from '../testing/fakeRuntime';
import { RpcError, silentLogger } from '../util';
import { checkRole, buildHandlers } from '../handlers';
import { DESIGN_SKILLS, DESIGN_SKILLS_RECORD } from '@labib/doc-output/design-skills';

let core: Core;
let root: string;
let runtime: FakeRuntime;
let ada: Bot, bo: Bot;
const until = async (ok: () => boolean, ms = 5000) => { const t0 = Date.now(); while (!ok()) { if (Date.now() - t0 > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 20)); } };

const enc = new TextEncoder();
const SKILL = '---\nname: tidy-downloads\ndescription: Sorts the Downloads folder by kind.\nallowed-tools: Bash\n---\n\nRun scripts/tidy.sh.\n';

/** A Unix .zip built here (mode in each entry's external attributes). */
function makeZip(entries: { path: string; data: string; mode?: number; deflate?: boolean }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.path);
    const raw = Buffer.from(e.data);
    const data = e.deflate ? deflateRawSync(raw) : raw;
    const local = Buffer.alloc(30 + name.length + data.length);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(e.deflate ? 8 : 0, 8);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(name.length, 26);
    name.copy(local, 30); data.copy(local, 30 + name.length);
    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE((3 << 8) | 20, 4); central.writeUInt16LE(e.deflate ? 8 : 0, 10);
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(((e.mode ?? 0o100644) << 16) >>> 0, 38); central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    locals.push(local); centrals.push(central); offset += local.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const owner = { role: 'owner' as const, deviceId: 'desktop' };
let handlers: ReturnType<typeof buildHandlers>;
/** a call as the gateway makes it: the role first, the params through the schema, then the handler */
async function call<M extends 'skills.install' | 'groups.send'>(method: M, params: unknown, cx: Parameters<typeof checkRole>[2] = owner) {
  checkRole(method, params, cx);
  const p = Methods[method].params.parse(params) as MethodParams<M>;
  return (handlers[method] as (p: MethodParams<M>, cx: unknown) => unknown)(p, cx);
}
const pkg = (fileName: string, bytes: Uint8Array | Buffer) => ({ fileName, data: Buffer.from(bytes).toString('base64') });
const skillDir = (b: Bot, name = 'tidy-downloads') => join(b.workspace, '.claude', 'skills', name);
async function refusal(p: Promise<unknown> | unknown): Promise<{ code: string; message: string }> {
  try { await p; } catch (e) { if (e instanceof RpcError) return { code: e.code, message: e.message }; throw e; }
  throw new Error('not refused');
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-uploads-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
  });
  await core.start();
  await core.services.providers.refresh();
  handlers = buildHandlers(core.ctx);
  ada = core.services.bots.update(core.services.bots.list()[0]!.id, { name: 'Ada', chief: true });
  bo = core.services.bots.create({ name: 'Bo', providerId: ada.providerId, computerUse: false });
});
afterAll(async () => {
  await core.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('skills.install: who may', () => {
  it('is the person’s (the computer’s window, a full phone), never a limited device’s or a bot’s', () => {
    const p = { botIds: [ada.id], package: pkg('x.md', enc.encode(SKILL)) };
    expect(() => checkRole('skills.install', p, owner)).not.toThrow();
    expect(() => checkRole('skills.install', p, { role: 'full', deviceId: 'phone' })).not.toThrow();
    expect(() => checkRole('skills.install', p, { role: 'limited', deviceId: 'tablet' })).toThrow(/not allowed/);
    expect(() => checkRole('skills.install', p, { role: 'agent', deviceId: 'agent', agent: { botId: ada.id, threadId: 't', sessionId: 's' } as never })).toThrow(/not allowed/);
  });

  it('takes no package bigger than the limit', () => {
    const big = 'A'.repeat(Math.ceil(SKILL_UPLOAD.packageMax / 3) * 4 + 8);
    expect(Methods['skills.install'].params.safeParse({ botIds: [ada.id], package: { fileName: 'x.skill', data: big } }).success).toBe(false);
    expect(Methods['skills.install'].params.safeParse({ botIds: [], package: { fileName: 'x.md', data: '' } }).success).toBe(false);
  });
});

describe('skills.install: a SKILL.md', () => {
  it('lands in the agent’s skills folder as it was written, listed like the wizard’s skills', async () => {
    const seen: string[] = [];
    const off = core.ctx.bus.on((e) => { if (e.event === 'skill.updated') seen.push((e.payload as { name: string }).name); });
    const out = await call('skills.install', { botIds: [ada.id], package: pkg('Tidy.md', enc.encode(SKILL)) }) as { name: string; botId: string }[];
    off();
    expect(out.map((k) => [k.name, k.botId])).toEqual([['tidy-downloads', ada.id]]);
    expect(readFileSync(join(skillDir(ada), 'SKILL.md'), 'utf8')).toBe(SKILL);
    expect(core.services.skills.list(ada.id).map((k) => k.name)).toContain('tidy-downloads');
    expect(core.services.skills.get(ada.id, 'tidy-downloads').description).toBe('Sorts the Downloads folder by kind.');
    expect(seen).toEqual(['tidy-downloads']);
  });

  it('is refused without frontmatter, a name or a description, and nothing is written', async () => {
    const r1 = await refusal(call('skills.install', { botIds: [bo.id], package: pkg('a.md', enc.encode('# Steps\nDo it.\n')) }));
    expect(r1).toMatchObject({ code: 'invalid_params', message: 'skill:noFrontmatter' });
    expect((await refusal(call('skills.install', { botIds: [bo.id], package: pkg('a.md', enc.encode('---\ndescription: x\n---\n')) }))).message).toBe('skill:noName');
    expect((await refusal(call('skills.install', { botIds: [bo.id], package: pkg('a.md', enc.encode('---\nname: a-b\n---\n')) }))).message).toBe('skill:noDescription');
    // LABIB: nothing beside Labib's design skills, which every bot has (feedback 2026-12-21 #6)
    const labibOwn = new Set([DESIGN_SKILLS_RECORD, ...DESIGN_SKILLS.map((d) => d.name)]);
    expect((existsSync(join(bo.workspace, '.claude', 'skills')) ? readdirSync(join(bo.workspace, '.claude', 'skills')) : []).filter((n) => !labibOwn.has(n))).toEqual([]);
  });

  it('never overwrites a skill of that name unless asked, then replaces it whole', async () => {
    const again = '---\nname: tidy-downloads\ndescription: A newer one.\n---\nNew steps.\n';
    const r = await refusal(call('skills.install', { botIds: [ada.id], package: pkg('tidy.md', enc.encode(again)) }));
    expect(r.code).toBe('conflict');
    expect(readFileSync(join(skillDir(ada), 'SKILL.md'), 'utf8')).toBe(SKILL);
    await call('skills.install', { botIds: [ada.id], package: pkg('tidy.md', enc.encode(again)), replace: true });
    expect(readFileSync(join(skillDir(ada), 'SKILL.md'), 'utf8')).toBe(again);
  });
});

describe('skills.install: a .skill package', () => {
  it('lands whole, its script keeping its execute bit, and nothing is left beside it', async () => {
    const zip = makeZip([
      { path: 'tidy/SKILL.md', data: SKILL, deflate: true },
      { path: 'tidy/scripts/tidy.sh', data: '#!/bin/sh\necho tidy\n', mode: 0o100755 },
      { path: 'tidy/references/kinds.md', data: 'pdf, docx', deflate: true },
    ]);
    await call('skills.install', { botIds: [bo.id], package: pkg('tidy.skill', zip) });
    const dir = skillDir(bo);
    expect(readFileSync(join(dir, 'SKILL.md'), 'utf8')).toBe(SKILL);
    expect(readFileSync(join(dir, 'references', 'kinds.md'), 'utf8')).toBe('pdf, docx');
    expect(statSync(join(dir, 'scripts', 'tidy.sh')).mode & 0o111).not.toBe(0);
    expect(statSync(join(dir, 'references', 'kinds.md')).mode & 0o111).toBe(0);
    expect(readdirSync(join(bo.workspace, '.claude')).filter((n) => n.startsWith('.skill-incoming'))).toEqual([]);
  });

  it('refuses a path out of the skill folder (zip slip), an absolute path and a symbolic link, writing nothing', async () => {
    const before = readdirSync(root);
    for (const [bad, reason] of [
      [{ path: '../../../../escaped.txt', data: 'x' }, 'unsafePath'],
      [{ path: '/tmp/labib-absolute.txt', data: 'x' }, 'unsafePath'],
      [{ path: 'link', data: '/etc/passwd', mode: 0o120777 }, 'symlink'],
    ] as const) {
      const zip = makeZip([{ path: 'SKILL.md', data: SKILL.replace('tidy-downloads', 'evil') }, bad]);
      const r = await refusal(call('skills.install', { botIds: [ada.id], package: pkg('evil.skill', zip) }));
      expect(r).toMatchObject({ code: 'invalid_params', message: `skill:${reason}` });
    }
    expect(existsSync(skillDir(ada, 'evil'))).toBe(false);
    expect(existsSync('/tmp/labib-absolute.txt')).toBe(false);
    expect(readdirSync(root)).toEqual(before);
    expect(readdirSync(join(ada.workspace, '.claude')).filter((n) => n.startsWith('.skill-incoming'))).toEqual([]);
  });

  it('copies one agent’s skill folder whole to another (`from`), files and all', async () => {
    const cy = core.services.bots.create({ name: 'Cy', providerId: ada.providerId, computerUse: false });
    const out = await call('skills.install', { botIds: [cy.id], from: { botId: bo.id, name: 'tidy-downloads' } }) as { botId: string }[];
    expect(out.map((k) => k.botId)).toEqual([cy.id]);
    expect(readFileSync(join(skillDir(cy), 'scripts', 'tidy.sh'), 'utf8')).toContain('echo tidy');
    expect((await refusal(call('skills.install', { botIds: [cy.id], from: { botId: bo.id, name: 'tidy-downloads' } }))).code).toBe('conflict');
  });

  it('won’t write through a skills folder that leads out of the agent’s own folder', async () => {
    const dee = core.services.bots.create({ name: 'Dee', providerId: ada.providerId, computerUse: false });
    const outside = join(root, 'outside');
    mkdirSync(outside);
    mkdirSync(join(dee.workspace, '.claude'), { recursive: true });
    rmSync(join(dee.workspace, '.claude', 'skills'), { recursive: true, force: true });
    symlinkSync(outside, join(dee.workspace, '.claude', 'skills'));
    expect(lstatSync(join(dee.workspace, '.claude', 'skills')).isSymbolicLink()).toBe(true);
    expect((await refusal(call('skills.install', { botIds: [dee.id], package: pkg('t.md', enc.encode(SKILL)) }))).code).toBe('forbidden');
    expect(readdirSync(outside)).toEqual([]);
  });
});

describe('a team’s room: attached files', () => {
  it('reach each answering member in its own inbox, and its turn names the file there', async () => {
    const g = core.services.groups.create({ name: 'Desk', botIds: [ada.id, bo.id] });
    const file = core.services.files.upload(enc.encode('# My skill\n'), 'notes.skill', 'application/octet-stream');
    const before = runtime.prompts.length;
    runtime.reply = () => 'NO_REPLY'; // one member at a time: each answers at once, quietly
    const msg = await call('groups.send', { id: g.id, text: '@Ada @Bo read this', attachments: [{ id: file.id }] }) as { files?: { name: string; size: number }[] };
    expect(msg.files?.map((f) => [f.name, f.size])).toEqual([['notes.skill', 11]]);
    await until(() => runtime.prompts.length >= before + 2);
    for (const b of [ada, bo]) {
      const copy = join(b.workspace, 'inbox', 'notes.skill');
      expect(readFileSync(copy, 'utf8')).toBe('# My skill\n');
      const said = runtime.prompts.slice(before).map((p) => p.blocks.map((k) => ('text' in k ? k.text : '')).join('\n')).join('\n');
      expect(said).toContain(copy);
    }
    // a message of files alone goes too; one with neither is refused
    const solo = await call('groups.send', { id: g.id, text: '', attachments: [{ id: file.id }] }) as { text: string; files?: unknown[] };
    expect([solo.text, solo.files?.length]).toEqual(['', 1]);
    expect((await refusal(call('groups.send', { id: g.id, text: '  ' }))).code).toBe('invalid_params');
  });
});
