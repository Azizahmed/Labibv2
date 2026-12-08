/**
 * LABIB: sharing an agent (services/agentShare.ts, @labib/share's link of kind `agent`). One computer (a cloud computer,
 * with share links) shares an agent; another adds it. What is packed is the name, description, face, instructions and
 * skills, never memory, chats, files, routines, connected apps or a secret (a skill file that looks like one stays
 * behind); a link is fetched only from a `*.c.labib.bot` share path, within the size cap; the link is a snapshot until
 * shared again and stops at Revoke; a taken name becomes "(copy)"; the new agent starts on Auto, never Full access.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { permissionChoice } from '@appubot/agent-runtime';
import { AGENT_SHARE, newId, parseAgentDeepLink, parseAgentShareUrl, type Message } from '@appubot/protocol';
import { createShareHost, type ShareHostApi } from '@labib/share/host';
import { AUTO_MODE_WORDS } from '@labib/share';
import { APP_WORDS_AR, APP_WORDS_EN } from '@labib/ui/appWordsStrings';
import { createCore, type Core } from '../app';
import { buildHandlers, checkRole } from '../handlers';
import { FakeRuntime } from '../testing/fakeRuntime';
import { RpcError, silentLogger } from '../util';
import { ZipReader } from './botBundle';
import { ZipWriter } from './cloudExport';
import { looksSecret, readPackage } from './agentShare';

const PUBLIC = 'https://ab12cd34ef.c.labib.bot';
let sharer: Core;
let receiver: Core;
let shares: ShareHostApi | undefined;
let root: string;
/** what the receiver's computer fetched */
const fetched: string[] = [];
/** the next answer the fake internet gives anything that isn't the sharer's computer */
let otherAnswer: () => Response = () => new Response('nope', { status: 500 });

/** the sharer's computer's public route, as a fetch: the request goes to its share host's `request` */
async function sharerRoute(url: string, init?: RequestInit): Promise<Response> {
  const u = new URL(url);
  const req = { url: `${u.pathname}${u.search}`, method: init?.method ?? 'GET', headers: { 'accept-language': 'ar' }, socket: { remoteAddress: '203.0.113.9' } } as unknown as IncomingMessage;
  let status = 0;
  let headers: Record<string, string> = {};
  const body: Buffer[] = [];
  const res = { writeHead: (s: number, h: Record<string, string>) => { status = s; headers = h; }, end: (b?: Buffer) => { if (b) body.push(Buffer.from(b)); } } as unknown as ServerResponse;
  if (!shares!.request(req, res)) return new Response('not this route', { status: 404 });
  return new Response(new Uint8Array(Buffer.concat(body)), { status, headers });
}

const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  fetched.push(url);
  if (url.startsWith(`${PUBLIC}/`)) return sharerRoute(url, init);
  return otherAnswer();
}) as typeof fetch;

function makeCore(dir: string, o: { cloud: boolean }): Core {
  const dataDir = join(dir, 'data');
  return createCore({
    paths: { dataDir, botsRoot: join(dir, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(dataDir, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'Test', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null, fetch: fakeFetch,
    ...(o.cloud ? {
      cloud: { publicUrl: PUBLIC, controlToken: 'ctl', backendUrl: 'https://cloud.test', backendToken: 'bk', maxLiveSessions: 3 },
      share: (ctx) => (shares = createShareHost(ctx, { fail: (code, message) => new RpcError(code, message) })),
    } : {}),
  });
}

const OWNER = { role: 'owner' as const, deviceId: 'desktop' };

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-agent-share-'));
  sharer = makeCore(join(root, 'sharer'), { cloud: true });
  receiver = makeCore(join(root, 'receiver'), { cloud: false });
  await sharer.start();
  await receiver.start();
});

afterAll(async () => {
  await sharer.stop();
  await receiver.stop();
  rmSync(root, { recursive: true, force: true });
});

/** an agent with everything a person keeps around it: memory, a chat with a file, a routine, an app, a Vault value */
function makeAgent(name: string) {
  const s = sharer.services;
  const bot = s.bots.create({ name, job: 'Keeps the books', instructions: 'Answer in short lines.', providerId: 'claude-code', computerUse: true });
  writeFileSync(join(bot.workspace, 'MEMORY.md'), '# Memory\n- the owner’s bank is Alrajhi\n');
  mkdirSync(join(bot.workspace, 'outbox'), { recursive: true });
  writeFileSync(join(bot.workspace, 'outbox', 'report.txt'), 'private report');
  s.skills.save(bot.id, 'file-invoice', 'Files an invoice', '1. Open the folder\n2. Drop it in');
  const skillDir = join(bot.workspace, '.claude', 'skills', 'file-invoice');
  writeFileSync(join(skillDir, 'template.md'), 'Invoice for {{client}}');
  // files that look like secrets inside a skill: by name, by shape, and a value this computer keeps in its Vault
  writeFileSync(join(skillDir, '.env'), 'OPENAI_API_KEY=whatever');
  writeFileSync(join(skillDir, 'notes.txt'), 'use sk-test-00000000000000000000 for the API');
  writeFileSync(join(skillDir, 'bank.txt'), 'the bank password is fake-vault-pw-0000');
  s.vault.save({ kind: 'login', name: 'Bank', username: 'owner', secrets: { password: 'fake-vault-pw-0000' } });
  // a skill whose SKILL.md itself holds a key stays behind whole
  const leaky = join(bot.workspace, '.claude', 'skills', 'leaky');
  mkdirSync(leaky, { recursive: true });
  writeFileSync(join(leaky, 'SKILL.md'), '---\nname: leaky\ndescription: d\n---\nghp_000000000000000000000000000000000000\n');
  writeFileSync(join(leaky, 'run.md'), 'fine');
  const thread = s.threads.chatFor(bot.id);
  const att = s.files.upload(new TextEncoder().encode('an invoice'), 'invoice.pdf', 'application/pdf', thread.id);
  const now = Date.now();
  const messages: Message[] = [
    { id: newId('msg'), threadId: thread.id, role: 'user', parts: [{ type: 'text', text: 'the secret plan' }, { type: 'file', file: att }], status: 'complete', via: 'desktop', rev: 1, createdAt: now, updatedAt: now },
  ];
  sharer.ctx.store.threads.setMessages(thread.id, messages);
  s.routines.create({ botId: bot.id, name: 'Morning', prompt: 'Check the inbox', schedule: '0 9 * * *', enabled: true, deliverTo: 'notify' });
  s.bots.update(bot.id, { appsOff: ['gmail'], folder: root });
  sharer.ctx.store.flush();
  return s.bots.require(bot.id);
}

describe('what a shared agent carries', () => {
  it('packs its name, description, face, instructions and skills, never memory, chats, files, routines, apps or secrets', async () => {
    const bot = makeAgent('Ledger');
    const contents = sharer.services.agentShare.contents(bot.id);
    expect(contents).toMatchObject({ name: 'Ledger', job: 'Keeps the books', instructions: 'Answer in short lines.' });
    expect(contents.avatarStyle).toBeTruthy();
    expect(contents.skills.map((s) => s.name)).toEqual(['file-invoice']);
    expect(contents.skills[0]!.files.map((f) => f.path).sort()).toEqual(['SKILL.md', 'template.md']);
    expect(contents.skills[0]!.files.find((f) => f.path === 'SKILL.md')!.text).toContain('Drop it in');
    expect(contents.leftOut).toEqual(expect.arrayContaining([
      { path: 'file-invoice/.env', reason: 'secret' },
      { path: 'file-invoice/notes.txt', reason: 'secret' },
      { path: 'file-invoice/bank.txt', reason: 'secret' },
      { path: 'leaky/SKILL.md', reason: 'secret' },
    ]));
    expect(contents.blocked).toBeUndefined();

    const { file } = await sharer.services.agentShare.file(bot.id);
    expect(file.name).toBe(`ledger${AGENT_SHARE.ext}`);
    const bytes = readFileSync(sharer.services.files.getRecord(file.id)!.storedPath);
    const names = new ZipReader(bytes).entries().map((e) => e.name).sort();
    expect(names).toEqual(['bot.json', 'manifest.json', 'workspace/.claude/skills/file-invoice/SKILL.md', 'workspace/.claude/skills/file-invoice/template.md']);
    const all = bytes.toString('latin1');
    for (const never of ['MEMORY', 'Alrajhi', 'private report', 'secret plan', 'invoice.pdf', 'Morning', 'gmail', 'sk-test-0000', 'fake-vault-pw', 'OPENAI_API_KEY', 'ghp_', root, 'claude-code', 'computerUse']) {
      expect(all, never).not.toContain(never);
    }
    const botJson = JSON.parse(new ZipReader(bytes).read('bot.json')!.toString('utf8'));
    expect(Object.keys(botJson).sort()).toEqual(['avatarStyle', 'instructions', 'job', 'name']);
  });

  it('won’t share instructions that hold a key', async () => {
    const bot = sharer.services.bots.create({ name: 'Leaky', instructions: 'Use the key sk-test-00000000000000000000 always.', providerId: 'claude-code' });
    expect(sharer.services.agentShare.contents(bot.id).blocked).toBe('instructions_secret');
    await expect(sharer.services.agentShare.file(bot.id)).rejects.toMatchObject({ code: 'agent_share_secret' });
  });

  it('knows a secret by its name, its shape or a value kept here', () => {
    expect(looksSecret('id_rsa', Buffer.from('x'))).toBe(true);
    expect(looksSecret('keys/server.pem', Buffer.from('x'))).toBe(true);
    expect(looksSecret('a.md', Buffer.from('-----BEGIN OPENSSH PRIVATE KEY-----'))).toBe(true);
    expect(looksSecret('a.md', Buffer.from('token 123456789:AA00000000000000000000000000000000'))).toBe(true);
    expect(looksSecret('a.md', Buffer.from('set OPENAI_API_KEY to your key'))).toBe(false);
    expect(looksSecret('a.md', Buffer.from('my value is kept-0000'), ['kept-0000'])).toBe(true);
  });
});

describe('a shared agent’s link', () => {
  it('is made on a cloud computer, shows its page, and the receiver adds it after the preview, on Auto', async () => {
    const bot = makeAgent('Mizan');
    const share = shares!.createAgent({ botId: bot.id, pkg: (await sharer.services.agentShare.pack(bot.id)).bytes, preview: sharer.services.agentShare.contents(bot.id), slug: bot.slug }, OWNER);
    expect(share).toMatchObject({ kind: 'agent', title: 'Mizan', botId: bot.id });
    expect(parseAgentShareUrl(share.url)).toBe(share.url);
    expect(shares!.list(OWNER).items.find((x) => x.id === share.id)?.kind).toBe('agent');

    // the page: the reader's language, the agent's skills by name, Add to Labib, the file; no script
    const page = await sharerRoute(share.url);
    expect(page.status).toBe(200);
    expect(page.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(page.headers.get('content-security-policy')).not.toContain('script-src');
    const html = await page.text();
    expect(html).toContain('dir="rtl"');
    expect(html).toContain('إضافة إلى لبيب');
    expect(html).toContain('file-invoice');
    expect(html).toContain('صُنع بلبيب');
    expect(html).not.toContain('Answer in short lines');
    expect(parseAgentDeepLink(/href="(labib:[^"]+)"/.exec(html)![1]!.replace(/&amp;/g, '&'))).toBe(share.url);
    const pkg = await sharerRoute(`${share.url}?get=package`);
    expect(pkg.headers.get('content-type')).toBe(AGENT_SHARE.mime);
    expect(pkg.headers.get('content-disposition')).toContain('mizan.labib-agent');

    // the receiver: the settings default is Full access; the added agent is on Auto anyway
    receiver.services.settings.update({ defaultModeId: 'bypassPermissions' });
    const opened = await receiver.services.agentShare.open({ url: share.url });
    expect(fetched.at(-1)).toBe(`${share.url}?get=package`);
    expect(opened.from).toBe('ab12cd34ef.c.labib.bot');
    expect(opened.preview).toMatchObject({ name: 'Mizan', instructions: 'Answer in short lines.' });
    expect(opened.preview.skills[0]!.files.find((f) => f.path === 'SKILL.md')!.text).toContain('Drop it in');
    const { bot: added } = await receiver.services.agentShare.add({ fileId: opened.fileId });
    expect(added).toMatchObject({ name: 'Mizan', job: 'Keeps the books', instructions: 'Answer in short lines.', computerUse: false });
    expect(added.providerId).toBe(receiver.services.settings.get().defaultProviderId);
    expect(permissionChoice(added.providerId, added.modeId)).toBe('auto');
    expect(added.folder).toBeUndefined();
    expect(added.avatarStyle).toEqual(sharer.services.agentShare.contents(bot.id).avatarStyle);
    expect(readFileSync(join(added.workspace, '.claude', 'skills', 'file-invoice', 'SKILL.md'), 'utf8')).toContain('Drop it in');
    expect(statSync(join(added.workspace, '.claude', 'skills', 'file-invoice', 'SKILL.md')).mode & 0o111).toBe(0);
    expect(existsSync(join(added.workspace, '.claude', 'skills', 'file-invoice', '.env'))).toBe(false);
    expect(existsSync(join(added.workspace, '.claude', 'skills', 'leaky'))).toBe(false);
    expect(readFileSync(join(added.workspace, 'MEMORY.md'), 'utf8')).not.toContain('Alrajhi');
    expect(receiver.services.routines.list().filter((r) => r.botId === added.id)).toEqual([]);
    expect(receiver.services.threads.list({ limit: 100 }).filter((t) => t.botId === added.id && t.title === 'the secret plan')).toEqual([]);
    // the preview's copy is used up by Add
    expect(receiver.services.files.getRecord(opened.fileId)).toBeUndefined();

    // a name taken here becomes "(copy)"
    const again = await receiver.services.agentShare.open({ url: share.url });
    const { bot: copy } = await receiver.services.agentShare.add({ fileId: again.fileId, nameIfTaken: 'Mizan (copy)' });
    expect(copy.name).toBe('Mizan (copy)');
  });

  it('is a snapshot until shared again, and stops at Revoke', async () => {
    const bot = makeAgent('Snap');
    const make = async () => shares!.createAgent({ botId: bot.id, pkg: (await sharer.services.agentShare.pack(bot.id)).bytes, preview: sharer.services.agentShare.contents(bot.id), slug: bot.slug }, OWNER);
    const first = await make();
    sharer.services.bots.update(bot.id, { instructions: 'New orders.' });
    expect((await receiver.services.agentShare.open({ url: first.url })).preview.instructions).toBe('Answer in short lines.');
    // shared again: the same link, with the agent as it is now
    const second = await make();
    expect(second.url).toBe(first.url);
    expect((await receiver.services.agentShare.open({ url: first.url })).preview.instructions).toBe('New orders.');
    expect(shares!.list(OWNER).items.filter((x) => x.botId === bot.id)).toHaveLength(1);

    shares!.revoke({ id: first.id }, OWNER);
    expect((await sharerRoute(first.url)).status).toBe(404);
    await expect(receiver.services.agentShare.open({ url: first.url })).rejects.toMatchObject({ code: 'agent_share_gone' });
    expect(readdirSync(join(sharer.ctx.paths.dataDir, 'labib-shares', 'agents')).filter((f) => f.startsWith(first.id))).toEqual([]);
  });

  it('is the person’s to make: never a bot or a limited device, and a team member only their own agents', async () => {
    const bot = makeAgent('Guarded');
    const pack = await sharer.services.agentShare.pack(bot.id);
    const p = { botId: bot.id, pkg: pack.bytes, preview: pack.contents, slug: bot.slug };
    expect(() => shares!.createAgent(p, { role: 'agent', agent: { botId: bot.id, threadId: 't' } })).toThrow(/Only the person/);
    expect(() => shares!.createAgent(p, { role: 'limited' })).toThrow(/Only the person/);
    expect(() => shares!.createAgent(p, { role: 'full', member: 'acc_other' })).toThrow(/whose agent/);
    for (const m of ['bots.share.contents', 'bots.share.file', 'bots.share.link', 'bots.share.open', 'bots.share.add'] as const) {
      expect(() => checkRole(m, { id: bot.id }, { role: 'limited', deviceId: 'd1' } as never), m).toThrow(/not allowed/);
      expect(() => checkRole(m, { id: bot.id }, { role: 'agent', deviceId: 'd1', agent: { botId: bot.id, threadId: 't' } } as never), m).toThrow(/not allowed/);
      expect(() => checkRole(m, { id: bot.id }, { role: 'full', deviceId: 'd1' } as never), m).not.toThrow();
    }
    // a desktop has no share links: the link is `unavailable` there, the file works
    await expect(buildHandlers(receiver.ctx)['bots.share.link']({ id: receiver.services.bots.list()[0]!.id }, { role: 'owner', deviceId: 'desktop' } as never)).rejects.toMatchObject({ code: 'unavailable' });
  });
});

describe('fetching a link', () => {
  it('fetches only https://<id>.c.labib.bot/p/<key>: no other host, scheme, port, user, path or query', async () => {
    const key = 'A'.repeat(43);
    for (const bad of [
      `http://ab12.c.labib.bot/p/${key}`, `https://evil.example/p/${key}`, `https://ab12.c.labib.bot.evil.example/p/${key}`, `https://127.0.0.1/p/${key}`,
      `https://ab12.c.labib.bot:8443/p/${key}`, `https://user@ab12.c.labib.bot/p/${key}`, `https://ab12.c.labib.bot/control/status`, `https://ab12.c.labib.bot/p/${key}?x=1`,
      `https://a.b.c.labib.bot/p/${key}`, `https://ab12.c.labib.bot/p/${key}/../x`, 'file:///etc/passwd', `https://run.labib.bot/p/${key}`,
    ]) {
      const n = fetched.length;
      await expect(receiver.services.agentShare.open({ url: bad }), bad).rejects.toMatchObject({ code: 'agent_share_link' });
      expect(fetched.length, bad).toBe(n);
    }
    expect(parseAgentShareUrl(`https://AB12.c.labib.bot/p/${key}`)).toBe(`https://ab12.c.labib.bot/p/${key}`);
  });

  it('follows no redirect and stops past the size cap as the body comes', async () => {
    const url = `https://zz99.c.labib.bot/p/${'B'.repeat(43)}`;
    otherAnswer = () => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } });
    await expect(receiver.services.agentShare.open({ url })).rejects.toMatchObject({ code: 'agent_share_unreachable' });
    expect(fetched.filter((u) => u.includes('169.254'))).toEqual([]);
    // a body past the cap, without a length to warn of it
    let sent = 0;
    otherAnswer = () => new Response(new ReadableStream({
      pull(c) { if (sent > AGENT_SHARE.packageBytesMax * 2) { c.close(); return; } sent += 1_000_000; c.enqueue(new Uint8Array(1_000_000)); },
    }), { status: 200, headers: { 'content-type': AGENT_SHARE.mime } });
    await expect(receiver.services.agentShare.open({ url })).rejects.toMatchObject({ code: 'agent_share_too_large' });
    expect(sent).toBeLessThanOrEqual(AGENT_SHARE.packageBytesMax + 2_000_000);
    otherAnswer = () => new Response('nope', { status: 500 });
  });
});

describe('a package', () => {
  const zipOf = async (entries: Record<string, string | Buffer>): Promise<Buffer> => {
    const chunks: Buffer[] = [];
    const zip = new ZipWriter(new Writable({ write(c: Buffer, _e, done) { chunks.push(Buffer.from(c)); done(); } }));
    for (const [name, data] of Object.entries(entries)) await zip.bytes(name, Buffer.isBuffer(data) ? data : Buffer.from(data));
    await zip.finish();
    return Buffer.concat(chunks);
  };
  const base = { 'manifest.json': JSON.stringify({ kind: 'labib-agent', version: 1, createdAt: 1 }), 'bot.json': JSON.stringify({ name: 'X', instructions: 'hi' }) };

  it('is read only when every entry is one it may hold', async () => {
    expect(readPackage(await zipOf({ ...base, 'workspace/.claude/skills/s/SKILL.md': 'x' })).skills.get('s')).toHaveLength(1);
    for (const extra of ['workspace/MEMORY.md', 'routines.json', 'threads/t.json', 'workspace/.claude/skills/../../MEMORY.md', 'workspace/.claude/skills/s/../../x', 'workspace/.claude/skills/.hidden/SKILL.md']) {
      await expect(zipOf({ ...base, 'workspace/.claude/skills/s/SKILL.md': 'x', [extra]: 'y' }).then(readPackage), extra).rejects.toMatchObject({ code: 'agent_share_invalid' });
    }
    // a skill without its SKILL.md, a missing manifest, a bad bot.json
    await expect(zipOf({ ...base, 'workspace/.claude/skills/s/run.md': 'x' }).then(readPackage)).rejects.toMatchObject({ code: 'agent_share_invalid' });
    await expect(zipOf({ 'bot.json': base['bot.json'] }).then(readPackage)).rejects.toMatchObject({ code: 'agent_share_invalid' });
    await expect(zipOf({ ...base, 'bot.json': '{"name":""}' }).then(readPackage)).rejects.toMatchObject({ code: 'agent_share_invalid' });
    expect(() => readPackage(Buffer.from('not a zip'))).toThrow(/isn’t a shared Labib agent/);
  });

  it('refuses one too large, before it is inflated', async () => {
    // a small zip that inflates past the cap of one file
    const bomb = await zipOf({ ...base, 'workspace/.claude/skills/s/SKILL.md': Buffer.alloc(AGENT_SHARE.fileBytesMax + 1, 'a') });
    expect(bomb.length).toBeLessThan(100_000);
    expect(() => readPackage(bomb)).toThrow(/too large/);
    expect(() => readPackage(Buffer.alloc(AGENT_SHARE.packageBytesMax + 1))).toThrow(/too large/);
  });

  it('comes as an uploaded file too, and a bad one is dropped', async () => {
    const good = receiver.services.files.upload(await zipOf({ ...base, 'workspace/.claude/skills/s/SKILL.md': '---\nname: s\ndescription: Says hi\n---\nhi' }), 'x.labib-agent', AGENT_SHARE.mime);
    const opened = await receiver.services.agentShare.open({ fileId: good.id });
    expect(opened.preview.skills).toEqual([{ name: 's', description: 'Says hi', files: [expect.objectContaining({ path: 'SKILL.md' })] }]);
    const bad = receiver.services.files.upload(await zipOf({ ...base, 'workspace/MEMORY.md': 'x' }), 'y.labib-agent', AGENT_SHARE.mime);
    await expect(receiver.services.agentShare.open({ fileId: bad.id })).rejects.toMatchObject({ code: 'agent_share_invalid' });
    expect(receiver.services.files.getRecord(bad.id)).toBeUndefined();
  });
});

describe('the words for how an added agent arrives', () => {
  it('are the permission picker’s own Auto name and description, on the link page too', () => {
    expect(AUTO_MODE_WORDS.en).toEqual({ name: APP_WORDS_EN['labib.app.mode.auto'], desc: APP_WORDS_EN['labib.app.mode.desc.auto'] });
    expect(AUTO_MODE_WORDS.ar).toEqual({ name: APP_WORDS_AR['labib.app.mode.auto'], desc: APP_WORDS_AR['labib.app.mode.desc.auto'] });
  });
});
