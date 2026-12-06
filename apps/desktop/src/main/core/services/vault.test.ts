/**
 * The Vault: items kept for this user only with their secrets sealed, never on the wire (but to the owner's Show),
 * and bots using them without seeing them: a secret typed by AppuBot as a masked step, an API key in a private file,
 * each item's first use in a chat after the user's "Allow".
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Bot, ComputerAction, EventPayload } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';
import { VAULT_LOCKED, envLine } from './vault';
import { summarizeAction } from './computer';
import { checkRole } from '../handlers';
import { fileSecretBox, keyedSecretBox } from '../secretBox';

let core: Core;
let root: string;
let bot: Bot;
const typed: { action: ComputerAction; threadId: string }[] = [];
const events: { event: string; payload: unknown }[] = [];
const ctx = () => ({ botId: bot.id, threadId: core.services.threads.chatFor(bot.id).id });

/** a keychain stand-in: sealed text never holds the plain text */
const box = {
  encrypt: (s: string) => `sealed:${Buffer.from(s).toString('base64').split('').reverse().join('')}`,
  decrypt: (s: string) => Buffer.from(s.slice(7).split('').reverse().join(''), 'base64').toString(),
};

/** answer the next question in the chat with `answer` */
function answerNext(answer: string): void {
  const off = core.ctx.bus.on((e) => {
    if (e.event !== 'question.asked') return;
    off();
    queueMicrotask(() => core.services.agentBridge.answer((e.payload as { questionId: string }).questionId, answer));
  });
}

/** the next question asked in a chat */
function nextQuestion(): Promise<EventPayload<'question.asked'>> {
  return new Promise((resolve) => {
    const off = core.ctx.bus.on((e) => {
      if (e.event !== 'question.asked') return;
      off();
      resolve(e.payload as EventPayload<'question.asked'>);
    });
  });
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'appubot-vault-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined, secretBox: box,
    version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
  });
  await core.start();
  bot = core.services.bots.list()[0]!;
  // the computer: record what would be typed
  const computer = core.services.computer as unknown as { typeSecret: (a: ComputerAction, t: string) => Promise<{ ok: boolean }>; windowName: () => string };
  computer.typeSecret = async (action, threadId) => { typed.push({ action, threadId }); return { ok: true }; };
  computer.windowName = () => 'Safari (“Sign in · GitHub”)';
  core.ctx.bus.on((e) => { events.push(e as { event: string; payload: unknown }); });
});

afterAll(async () => {
  await core.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('vault', () => {
  it('keeps items for this user only, secrets sealed and never listed', () => {
    const v = core.services.vault;
    const login = v.save({ kind: 'login', name: 'GitHub', site: 'github.com', username: 'me@example.com', secrets: { password: 'hunter2' } });
    const card = v.save({ kind: 'card', name: 'Work card', expiry: '08/29', secrets: { number: '4242 4242 4242 4242', cvc: '123' } });
    expect(login.secrets).toEqual(['password']);
    expect(card).toMatchObject({ hint: '4242', brand: 'Visa', secrets: ['number', 'cvc'] });

    const file = join(root, 'data', 'vault.json');
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600);
    const raw = readFileSync(file, 'utf8');
    for (const s of ['hunter2', '4242424242424242', '"123"']) expect(raw).not.toContain(s);
    const wire = JSON.stringify([v.list(), v.agentList(ctx())]);
    for (const s of ['hunter2', '4242424242424242', 'sealed:']) expect(wire).not.toContain(s);
    expect(v.reveal(login.id, 'password')).toEqual({ value: 'hunter2' });

    // a secret left out stays; '' clears it
    expect(v.save({ id: card.id, kind: 'card', name: 'Work card', expiry: '09/30' }).secrets).toEqual(['number', 'cvc']);
    expect(v.save({ id: card.id, kind: 'card', name: 'Work card', secrets: { cvc: '' } }).secrets).toEqual(['number']);
    expect(() => v.save({ id: card.id, kind: 'login', name: 'x' })).toThrow(/kind/);
    expect(() => v.save({ kind: 'card', name: 'Bad', expiry: '13/40', secrets: { number: '4242424242424242' } })).toThrow(/MM\/YY/);
    expect(() => v.save({ kind: 'apiKey', name: 'No name', secrets: { key: 'k' } })).toThrow(/variable/);
  });

  it('types a secret only after the Allow, once per chat, masked', async () => {
    const v = core.services.vault;
    const login = v.agentList(ctx(), 'login').items[0]!;
    const before = typed.length;
    answerNext("Don't allow");
    await expect(v.fill(ctx(), { id: login.id, field: 'password', pid: 1, windowId: 2 })).rejects.toThrow(/didn't allow/);
    expect(typed.length).toBe(before);

    // computer use must be on for the bot
    core.services.bots.update(bot.id, { computerUse: true });
    answerNext('Allow');
    const asked = events.length;
    const r = await v.fill(ctx(), { id: login.id, field: 'password', pid: 1, windowId: 2, label: 'Password' });
    expect(r.ok).toBe(true);
    expect(r.text).not.toContain('hunter2');
    const q = events.slice(asked).find((e) => e.event === 'question.asked')!.payload as { question: string };
    expect(q.question).toMatch(/type your “GitHub” password \(saved for github.com\) into Safari/);
    expect(typed.at(-1)!.action).toMatchObject({ type: 'type', text: 'hunter2', pid: 1, windowId: 2, label: 'Password' });

    // the same chat doesn't ask again; the username (not secret) never asks
    const n = events.filter((e) => e.event === 'question.asked').length;
    await v.fill(ctx(), { id: login.id, field: 'password', pid: 1, windowId: 2 });
    await v.fill(ctx(), { id: login.id, field: 'username', pid: 1, windowId: 2 });
    expect(events.filter((e) => e.event === 'question.asked').length).toBe(n);
    expect(typed.at(-1)!.action.text).toBe('me@example.com');
    await expect(v.fill(ctx(), { id: login.id, field: 'cvc', pid: 1, windowId: 2 })).rejects.toThrow(/no security code/);
  });

  it('puts an API key in the bot\'s private keys file after the Allow, and takes it out again', async () => {
    const v = core.services.vault;
    const key = v.save({ kind: 'apiKey', name: 'OpenAI', envName: 'OPENAI_API_KEY', secrets: { key: 'sk-abc$1' } });
    expect(key.hint).toBe('c$1'.padStart(4, 'b'));
    answerNext('Allow');
    const r = await v.key(ctx(), key.id);
    expect(r.envName).toBe('OPENAI_API_KEY');
    if (process.platform !== 'win32') expect(statSync(r.path).mode & 0o777).toBe(0o600);
    expect(readFileSync(r.path, 'utf8')).toBe("OPENAI_API_KEY='sk-abc$1'\n");
    v.delete(key.id);
    expect(readFileSync(r.path, 'utf8')).toBe('');
  });

  it('never shows a secret step\'s text in the action feed', () => {
    expect(summarizeAction({ type: 'type', text: 'hunter2', secret: true })).toBe('Typed a saved item from the Vault');
    expect(summarizeAction({ type: 'type', text: 'hello' })).toBe('Typed "hello"');
  });

  it('keeps secrets to the computer: a paired phone may not see or type one, nor a model server\'s key', () => {
    const phone = { role: 'full' as const, deviceId: 'p1' };
    expect(() => checkRole('vault.reveal', { id: 'v1', field: 'password' }, phone)).toThrow(/not allowed/);
    expect(() => checkRole('vault.save', { kind: 'login', name: 'GitHub', secrets: { password: 'hunter2' } }, phone)).toThrow(/not allowed/);
    // renaming, clearing a secret and deleting work from a phone too
    expect(() => checkRole('vault.save', { id: 'v1', kind: 'login', name: 'GitHub', secrets: { password: '' } }, phone)).not.toThrow();
    expect(() => checkRole('vault.save', { id: 'v1', kind: 'login', name: 'GitHub' }, phone)).not.toThrow();
    expect(() => checkRole('vault.delete', { id: 'v1' }, phone)).not.toThrow();
    expect(() => checkRole('vault.list', {}, { role: 'limited', deviceId: 'p2' })).toThrow(/not allowed/);
    expect(() => checkRole('endpoints.save', { kind: 'openai', name: 'X', baseUrl: 'https://x', apiKey: 'sk-1', models: ['m'] }, phone)).toThrow(/not allowed/);
    expect(() => checkRole('endpoints.probe', { baseUrl: 'https://x', apiKey: 'sk-1' }, phone)).toThrow(/not allowed/);
    expect(() => checkRole('endpoints.save', { id: 'e1', kind: 'openai', name: 'X', baseUrl: 'https://x', models: ['m'] }, phone)).not.toThrow();
    expect(() => checkRole('vault.reveal', { id: 'v1', field: 'password' }, { role: 'owner', deviceId: 'mac' })).not.toThrow();
    // many at once: a secret in any of them keeps the whole call to the computer
    expect(() => checkRole('vault.saveMany', { items: [{ kind: 'login', name: 'A' }, { kind: 'login', name: 'B', secrets: { password: 'x' } }] }, phone)).toThrow(/not allowed/);
    expect(() => checkRole('vault.saveMany', { items: [{ kind: 'contact', name: 'Home' }] }, phone)).not.toThrow();
    // what one of the person's computers hands another goes through the computer's own window only
    for (const m of ['github.local', 'github.localToken', 'github.setup', 'macLink.create', 'macLink.setFolders', 'macLink.setWritable', 'macLink.status', 'macFiles.link', 'macFiles.unlink'] as const) {
      expect(() => checkRole(m, {}, phone)).toThrow(/not allowed/);
      expect(() => checkRole(m, {}, { role: 'limited', deviceId: 'p2' })).toThrow(/not allowed/);
      expect(() => checkRole(m, {}, { role: 'agent', deviceId: 'a1' })).toThrow(/not allowed/);
    }
    // a bot reads the linked computer's lent folders through its own tools, and nothing else of the link
    expect(() => checkRole('agent.mac.fetch', { path: '/x' }, { role: 'agent', deviceId: 'a1' })).not.toThrow();
    expect(() => checkRole('agent.mac.put', { path: '/x', text: 'y' }, { role: 'agent', deviceId: 'a1' })).not.toThrow();
    expect(() => checkRole('agent.mac.put', { path: '/x', text: 'y' }, phone)).toThrow(/not allowed/);
    expect(() => checkRole('macFiles.status', {}, { role: 'agent', deviceId: 'a1' })).toThrow(/not allowed/);
  });

  it('saves many items in one write, all or nothing', () => {
    const v = core.services.vault;
    const before = v.list().items.length;
    const { items } = v.saveMany([
      { kind: 'login', name: 'Zoho', site: 'zoho.com', username: 'me', secrets: { password: 'pw-one' } },
      { kind: 'login', name: 'Stripe', site: 'stripe.com', username: 'me', secrets: { password: 'pw-two' } },
    ]);
    expect(items.map((i) => i.name)).toEqual(['Zoho', 'Stripe']);
    expect(v.list().items).toHaveLength(before + 2);
    expect(v.reveal(items[1]!.id, 'password')).toEqual({ value: 'pw-two' });
    const raw = readFileSync(join(root, 'data', 'vault.json'), 'utf8');
    expect(raw).not.toContain('pw-one');
    // one bad item refuses the lot, named by its place, and the file is as it was
    expect(() => v.saveMany([
      { kind: 'login', name: 'Fine', secrets: { password: 'pw-three' } },
      { kind: 'card', name: 'Bad card', expiry: '99/99', secrets: { number: '4242424242424242' } },
    ])).toThrow(/Item 2 \(“Bad card”\).*MM\/YY/);
    expect(v.list().items).toHaveLength(before + 2);
    expect(readFileSync(join(root, 'data', 'vault.json'), 'utf8')).toBe(raw);
    // the next single change still writes (and leaves the Vault as the tests after this one expect it)
    v.delete(items[0]!.id);
    expect(readFileSync(join(root, 'data', 'vault.json'), 'utf8')).not.toBe(raw);
    v.delete(items[1]!.id);
    expect(v.list().items).toHaveLength(before);
  });

  it('asks for a missing item on a card in the chat: its secrets go straight into the Vault, never to the bot', async () => {
    const v = core.services.vault;
    const bridge = core.services.agentBridge;
    // a card's fields are AppuBot's own; a phone may pick or decline but not type a secret in
    let asked = nextQuestion();
    const req = v.request(ctx(), { kind: 'login', name: 'GST portal', site: 'gst.gov.in', reason: 'To file GSTR-3B.' });
    let q = await asked;
    expect(q.form).toMatchObject({ kind: 'vault', vault: { kind: 'login', reason: 'To file GSTR-3B.', saved: [{ name: 'GitHub', detail: 'me@example.com · github.com' }] } });
    expect(q.form!.fields.map((f) => [f.id, f.type, f.value])).toEqual([['name', 'text', 'GST portal'], ['site', 'text', 'gst.gov.in'], ['username', 'text', undefined], ['password', 'secret', undefined]]);
    expect(() => bridge.answer(q.questionId, 'my password is hunter3')).toThrow(/card/);
    await expect(bridge.answerForm({ questionId: q.questionId, values: { name: 'GST portal', password: 'pw-123' } }, 'full')).rejects.toThrow(/on your computer/);
    await expect(bridge.answerForm({ questionId: q.questionId, values: { name: 'GST portal' } }, 'owner')).rejects.toThrow(/Password: Required/);
    expect(await bridge.answerForm({ questionId: q.questionId, values: { name: 'GST portal', site: 'gst.gov.in', username: 'ACME01', password: 'pw-123' } }, 'owner')).toEqual({ ok: true });
    const got = await req;
    expect(got.item).toMatchObject({ kind: 'login', name: 'GST portal', username: 'ACME01', secrets: ['password'] });
    expect(JSON.stringify(got)).not.toContain('pw-123');
    expect(v.reveal(got.item!.id, 'password')).toEqual({ value: 'pw-123' });
    // the chat keeps what isn't secret
    const kept = JSON.stringify(events.filter((e) => e.event === 'message.part' || e.event === 'question.asked'));
    expect(kept).toContain('Saved “GST portal” to the Vault');
    expect(kept).not.toContain('pw-123');

    // saved from the card: this chat may type it without another Allow
    const n = events.filter((e) => e.event === 'question.asked').length;
    await v.fill(ctx(), { id: got.item!.id, field: 'password', pid: 1, windowId: 2 });
    expect(events.filter((e) => e.event === 'question.asked').length).toBe(n);
    expect(typed.at(-1)!.action.text).toBe('pw-123');

    // or one already saved, picked; or turned down
    asked = nextQuestion();
    const pick = v.request(ctx(), { kind: 'login', name: 'GitHub' });
    q = await asked;
    const github = q.form!.vault!.saved.find((s) => s.name === 'GitHub')!;
    bridge.answerForm({ questionId: q.questionId, values: {}, savedId: github.id }, 'full');
    expect(await pick).toMatchObject({ item: { name: 'GitHub' }, picked: true });
    asked = nextQuestion();
    const no = v.request(ctx(), { kind: 'apiKey', name: 'OpenAI', envName: 'openai_api_key' });
    q = await asked;
    expect(q.form!.fields.find((f) => f.id === 'envName')!.value).toBe('OPENAI_API_KEY');
    bridge.answerForm({ questionId: q.questionId, values: {}, decline: true }, 'owner');
    expect(await no).toEqual({ item: null, declined: true });
  });

  it('asks for details on a form card, never for a secret', async () => {
    const bridge = core.services.agentBridge;
    await expect(bridge.askForm(ctx(), { question: 'Sign in', fields: [{ id: 'pw', label: 'Password', type: 'secret' }] })).rejects.toThrow(/vault_request/);
    await expect(bridge.askForm(ctx(), { question: 'Pick', fields: [{ id: 'r', label: 'Room', type: 'choice' }] })).rejects.toThrow(/no options/);
    let asked = nextQuestion();
    const fields = [
      { id: 'check_in', label: 'Check-in', type: 'date' as const, required: true },
      { id: 'room', label: 'Room', type: 'choice' as const, options: ['Standard', 'Suite'] },
      { id: 'extras', label: 'Extras', type: 'multichoice' as const, options: ['Breakfast', 'Pickup'] },
      { id: 'refundable', label: 'Refundable', type: 'toggle' as const },
    ];
    const form = bridge.askForm(ctx(), { question: 'Hotel details', fields });
    let q = await asked;
    expect(q.form).toMatchObject({ kind: 'form', fields: [{ id: 'check_in', required: true, options: [] }, { id: 'room' }, { id: 'extras' }, { id: 'refundable' }] });
    await expect(bridge.answerForm({ questionId: q.questionId, values: { room: 'Suite' } }, 'full')).rejects.toThrow(/Check-in: Required/);
    await expect(bridge.answerForm({ questionId: q.questionId, values: { check_in: '2026-12-04', room: 'Penthouse' } }, 'full')).rejects.toThrow(/Room: Pick one/);
    await bridge.answerForm({ questionId: q.questionId, values: { check_in: '2026-12-04', room: 'Suite', extras: ['Breakfast'], junk: 'x' } }, 'limited');
    expect(await form).toEqual({ values: { check_in: '2026-12-04', room: 'Suite', extras: ['Breakfast'], refundable: false } });
    // answered in words (an older app, Telegram): the bot gets them as they are
    asked = nextQuestion();
    const words = bridge.askForm(ctx(), { question: 'Hotel details', fields });
    q = await asked;
    bridge.answer(q.questionId, 'Dec 4, a suite');
    expect(await words).toEqual({ values: null, answer: 'Dec 4, a suite' });
  });

  it('writes env lines a shell and dotenv both read', () => {
    expect(envLine('A', 'sk-123_abc')).toBe('A=sk-123_abc');
    expect(envLine('A', "it's $x")).toBe("A='it'\\''s $x'");
  });
});

describe('vault: secrets kept as typed before there was a key', () => {
  const PASSWORD = 'sk-test-0000-fake-password';
  const MEMBER_KEY = 'sk-test-0000-fake-member-key';
  const realBox = keyedSecretBox(new Uint8Array(32).fill(7));
  const plainFile = (items: unknown[]) => JSON.stringify({ v: 1, items });

  it('are sealed on the first read, the computer’s file and a team member’s own, with no plain copy left', async () => {
    const r = mkdtempSync(join(tmpdir(), 'appubot-vault-plain-'));
    const dataDir = join(r, 'data');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, 'vault.json'), plainFile([{ id: 'vlt_1', kind: 'login', name: 'Test', username: 'me', secrets: { password: { v: PASSWORD } }, createdAt: 1, updatedAt: 1 }]), { mode: 0o600 });
    const member = 'member:acc_test';
    const memberFile = join(dataDir, 'members', 'acc_test', 'vault.json');
    mkdirSync(join(dataDir, 'members', 'acc_test'), { recursive: true });
    writeFileSync(memberFile, plainFile([{ id: 'vlt_2', kind: 'apiKey', name: 'Key', envName: 'TEST_KEY', secrets: { key: { v: MEMBER_KEY } }, createdAt: 1, updatedAt: 1 }]), { mode: 0o600 });
    const c = createCore({
      paths: { dataDir, botsRoot: join(r, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(r, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
      runtime: (hooks) => new FakeRuntime(hooks),
      openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined, secretBox: realBox,
      version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, port: 0, quiet: true,
      computerBackends: () => [], helperTransport: () => null,
    });
    try {
      await c.start();
      expect(c.ctx.s.logins.fileOf(member, 'vault.json')).toBe(memberFile);
      expect(c.services.vault.reveal('vlt_1', 'password').value).toBe(PASSWORD);
      expect(c.services.vault.reveal('vlt_2', 'key', member).value).toBe(MEMBER_KEY);
      for (const [file, secret] of [[join(dataDir, 'vault.json'), PASSWORD], [memberFile, MEMBER_KEY]] as const) {
        const text = readFileSync(file, 'utf8');
        expect(text).not.toContain(secret);
        expect(text).not.toContain('test-0000');
        expect(text).toMatch(/"enc": true/);
      }
    } finally {
      await c.stop();
      rmSync(r, { recursive: true, force: true });
    }
  });

  it('one the key refuses to seal stays as it was, still readable', async () => {
    const r = mkdtempSync(join(tmpdir(), 'appubot-vault-refuse-'));
    const dataDir = join(r, 'data');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, 'vault.json'), plainFile([{ id: 'vlt_1', kind: 'login', name: 'Test', secrets: { password: { v: PASSWORD } }, createdAt: 1, updatedAt: 1 }]), { mode: 0o600 });
    const warned: string[] = [];
    const c = createCore({
      paths: { dataDir, botsRoot: join(r, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(r, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
      runtime: (hooks) => new FakeRuntime(hooks),
      openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
      secretBox: { encrypt: () => { throw new Error('refused'); }, decrypt: (s) => s },
      version: '0.0.0-test', hostName: 'test-mac', log: { ...silentLogger, warn: (m: string, d?: unknown) => { warned.push(`${m} ${String(d ?? '')}`); } }, port: 0, quiet: true,
      computerBackends: () => [], helperTransport: () => null,
    });
    try {
      await c.start();
      expect(c.services.vault.reveal('vlt_1', 'password').value).toBe(PASSWORD);
      expect(JSON.parse(readFileSync(join(dataDir, 'vault.json'), 'utf8')).items[0].secrets.password).toEqual({ v: PASSWORD });
      expect(warned.join('\n')).not.toContain('test-0000');
    } finally {
      await c.stop();
      rmSync(r, { recursive: true, force: true });
    }
  });
});

describe('vault: the key that sealed its secrets is missing or another (#81)', () => {
  const KEY = 'sk-test-0000-TKEY';
  const PASSWORD = 'sk-test-0000-fake-password';
  const PLAIN = 'sk-test-0000-fake-plain';

  /** a core on the Vault in `dataDir`, its secrets sealed with the key in `keyFile` (a desktop without a keyring) */
  const coreOn = (r: string, keyFile: string, warned: string[]) => createCore({
    paths: { dataDir: join(r, 'data'), botsRoot: join(r, 'bots'), filesDir: join(r, 'data', 'files'), logsDir: join(r, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined, secretBox: fileSecretBox(keyFile),
    version: '0.0.0-test', hostName: 'test-mac', port: 0, quiet: true, computerBackends: () => [], helperTransport: () => null,
    log: { ...silentLogger, warn: (m: string, d?: unknown) => { warned.push(`${m} ${String(d ?? '')}`); } },
  });

  it('lists an item it can’t open as locked, refuses Show and bots in plain words, keeps what is stored, and unlocks on a new secret', async () => {
    const r = mkdtempSync(join(tmpdir(), 'appubot-vault-locked-'));
    const keyFile = join(r, 'state', 'Labib', 'secrets.key');
    const vaultFile = join(r, 'data', 'vault.json');
    const warned: string[] = [];
    let ids: { key: string; login: string; card: string };
    const first = coreOn(r, keyFile, warned);
    try {
      await first.start();
      const v = first.services.vault;
      ids = {
        key: v.save({ kind: 'apiKey', name: 'Test key', envName: 'TEST_API_KEY', secrets: { key: KEY } }).id,
        login: v.save({ kind: 'login', name: 'Site', username: 'me', secrets: { password: PASSWORD } }).id,
        card: v.save({ kind: 'card', name: 'Card', expiry: '08/29', secrets: { number: '4242424242424242' } }).id,
      };
      v.save({ kind: 'contact', name: 'Home', contact: { fullName: 'Test', email: '', phone: '', company: '', address1: '', address2: '', city: '', region: '', postalCode: '', country: '' } });
    } finally { await first.stop(); }
    expect(existsSync(keyFile)).toBe(true);
    // the key goes; a secret saved as typed meanwhile (an older version's) waits beside the sealed ones
    rmSync(keyFile);
    const stored = JSON.parse(readFileSync(vaultFile, 'utf8')) as { v: number; items: { id: string; secrets: Record<string, unknown> }[] };
    stored.items.push({ id: 'vlt_plain', kind: 'login', name: 'Old', secrets: { password: { v: PLAIN } }, createdAt: 1, updatedAt: 1 } as never);
    writeFileSync(vaultFile, JSON.stringify(stored), { mode: 0o600 });
    const sealedBefore = (id: string) => JSON.stringify(stored.items.find((i) => i.id === id)!.secrets);

    const c = coreOn(r, keyFile, warned);
    try {
      await c.start();
      const v = c.services.vault;
      const listed = v.list().items;
      const of = (id: string) => listed.find((i) => i.id === id)!;
      expect(of(ids!.key)).toMatchObject({ name: 'Test key', envName: 'TEST_API_KEY', secrets: ['key'], locked: true });
      expect(of(ids!.key).hint).toBeUndefined();
      expect(of(ids!.login).locked).toBe(true);
      expect(of(ids!.card)).toMatchObject({ locked: true, secrets: ['number'] });
      expect(listed.find((i) => i.name === 'Home')!.locked).toBeUndefined();
      expect(of('vlt_plain').locked).toBeUndefined();

      // Show: a code and words a person can read, never the key's error or its file
      let refused: unknown;
      try { v.reveal(ids!.key, 'key'); } catch (e) { refused = e; }
      expect(refused).toMatchObject({ code: 'secret_locked', message: VAULT_LOCKED });
      expect(String((refused as Error).message)).not.toMatch(/ENOENT|secrets\.key|\//);

      // a bot: told plainly, before the user is asked anything
      const b = c.services.bots.list()[0]!;
      const asked: string[] = [];
      const off = c.ctx.bus.on((e) => { if (e.event === 'question.asked') asked.push('asked'); });
      const a = { botId: b.id, threadId: c.services.threads.chatFor(b.id).id };
      const toBot = await c.services.vault.key(a as never, ids!.key).catch((e: unknown) => e);
      expect(toBot).toMatchObject({ code: 'secret_locked' });
      expect((toBot as Error).message).toContain('Settings › Vault');
      expect((toBot as Error).message).not.toMatch(/ENOENT|secrets\.key/);
      off();
      expect(asked).toEqual([]);

      // reading made no key, sealed nothing new, and kept every stored secret as it was
      expect(existsSync(keyFile)).toBe(false);
      const onDisk = JSON.parse(readFileSync(vaultFile, 'utf8')) as typeof stored;
      for (const id of [ids!.key, ids!.login, ids!.card]) expect(JSON.stringify(onDisk.items.find((i) => i.id === id)!.secrets)).toBe(sealedBefore(id));

      // a change that keeps the secret keeps its sealed text (a locked card number is not opened to be checked)
      v.save({ id: ids!.card, kind: 'card', name: 'Card renamed', expiry: '09/30' });
      expect(JSON.stringify((JSON.parse(readFileSync(vaultFile, 'utf8')) as typeof stored).items.find((i) => i.id === ids!.card)!.secrets)).toBe(sealedBefore(ids!.card));
      expect(v.list().items.find((i) => i.id === ids!.card)).toMatchObject({ name: 'Card renamed', locked: true });

      // the secret entered again: unlocked, shown, and its hint back
      const saved = v.save({ id: ids!.key, kind: 'apiKey', name: 'Test key', envName: 'TEST_API_KEY', secrets: { key: KEY } });
      expect(saved.locked).toBeUndefined();
      expect(saved.hint).toBe('TKEY');
      expect(v.reveal(ids!.key, 'key').value).toBe(KEY);
      expect(v.list().items.find((i) => i.id === ids!.key)!.locked).toBeUndefined();
      // the others are still locked until theirs are entered again
      expect(v.list().items.find((i) => i.id === ids!.login)!.locked).toBe(true);

      // the log names the item, never a secret or the key's file
      const log = warned.join('\n');
      expect(log).toContain(ids!.key);
      expect(log).not.toContain('test-0000');
      expect(log).not.toContain(keyFile);
    } finally {
      await c.stop();
      rmSync(r, { recursive: true, force: true });
    }
  });

  it('is locked under another computer’s key too', async () => {
    const r = mkdtempSync(join(tmpdir(), 'appubot-vault-wrongkey-'));
    const keyFile = join(r, 'secrets.key');
    const warned: string[] = [];
    const first = coreOn(r, keyFile, warned);
    let id: string;
    try {
      await first.start();
      id = first.services.vault.save({ kind: 'apiKey', name: 'Test key', envName: 'TEST_API_KEY', secrets: { key: KEY } }).id;
    } finally { await first.stop(); }
    writeFileSync(keyFile, Buffer.alloc(32, 9), { mode: 0o600 });
    const c = coreOn(r, keyFile, warned);
    try {
      await c.start();
      expect(c.services.vault.list().items[0]).toMatchObject({ id: id!, locked: true });
      expect(() => c.services.vault.reveal(id!, 'key')).toThrow(VAULT_LOCKED);
    } finally {
      await c.stop();
      rmSync(r, { recursive: true, force: true });
    }
  });
});
