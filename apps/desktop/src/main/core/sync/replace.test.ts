/** One copy made the other's (`SyncOps.replaceWith`, docs/SYNC-PLAN.md, Phase 5), and Labib stopped in the middle of it. */
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BotSchema, MessageSchema, ThreadSchema } from '@appubot/protocol';
import { Store } from '../store';
import { silentLogger } from '../util';
import { Keyring } from './keyring';
import { localPeer, syncWith } from './peer';
import type { SecretRecord, SecretSource } from './secretSource';
import { SyncOps } from './syncOps';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

class Memory implements SecretSource {
  onWrite: (() => void) | null = null;
  list: SecretRecord[] = [];
  read() { return this.list.map((r) => ({ ...r, fields: { ...r.fields } })); }
  write(records: SecretRecord[]) { this.list = records; }
  add(id: string, name: string) { this.list.push({ id, fields: { name } }); this.onWrite?.(); }
  get names() { return this.list.map((r) => r.fields.name).sort(); }
}

let t = 1_800_000_000_000;
function copy(dir = '', kept?: Memory) {
  if (!dir) { dir = mkdtempSync(join(tmpdir(), 'labib-replace-')); dirs.push(dir); }
  const keys = new Keyring(join(dir, 'sync', 'keys.json'), undefined, silentLogger, () => t);
  const sync = new SyncOps(dir, silentLogger, { keyring: keys, now: () => t++ });
  const store = new Store(dir, silentLogger);
  const vault = kept ?? new Memory();
  sync.attach(store);
  sync.attachServices([{ c: 'vault', source: vault, twin: (r) => String(r.fields.name) }]);
  const add = (id: string, threadId?: string) => {
    const workspace = join(dir, 'bots', id);
    if (!store.bots.get().some((b) => b.id === id)) {
      mkdirSync(workspace, { recursive: true });
      writeFileSync(join(workspace, 'MEMORY.md'), `- ${id} knows\n`);
      store.bots.update((l) => [...l, BotSchema.parse({ id, slug: id, name: `Agent ${id}`, providerId: 'claude-code', workspace, createdAt: 1, updatedAt: 1 })]);
    }
    const th = threadId ?? `thread_${id}`;
    store.threads.put(ThreadSchema.parse({ id: th, botId: id, title: th, providerId: 'claude-code', cwd: '/x', createdAt: 1, updatedAt: 1 }));
    store.threads.setMessages(th, [MessageSchema.parse({ id: `msg_${th}`, threadId: th, role: 'user', parts: [{ type: 'text', text: `hi ${th}` }], status: 'complete', createdAt: 1, updatedAt: 1 })]);
    store.flush();
    sync.scanAgent({ id, workspace });
  };
  return { dir, sync, store, vault, keys, add, again: () => copy(dir, vault) };
}
type Copy = ReturnType<typeof copy>;

/** a computer with two agents of its own, and a cloud computer with another */
function setup() {
  const mac = copy(), cloud = copy();
  mac.add('mine'); mac.add('office');
  mac.vault.add('v1', 'Bank'); mac.vault.add('v2', 'Mail');
  cloud.add('theirs');
  cloud.vault.add('w1', 'Mail');
  mac.keys.add(cloud.keys.all());
  return { mac, cloud };
}
const what = (c: Copy) => ({ bots: c.store.bots.get().map((b) => b.id).sort(), threads: c.store.threads.list().map((x) => x.id).sort(), vault: c.vault.names });
const after = { bots: ['office', 'theirs'], threads: ['thread_office', 'thread_theirs'], vault: ['Bank', 'Mail'] };
const log = (c: Copy) => readFileSync(join(c.dir, 'sync', 'ops.jsonl'), 'utf8');
const HOW = { keepBot: 'office', secrets: 'merge' } as const;
/** what a stop there leaves: nothing after `method` is entered happens */
function stopAt(c: Copy, method: string): void {
  const s = c.sync as unknown as Record<string, () => unknown>;
  s[method] = () => { throw new Error('stopped'); };
  if (method !== 'replaced') s.replaced = () => undefined;
}

async function whole(mac: Copy, cloud: Copy) {
  expect(what(mac)).toEqual(after);
  expect(log(mac)).not.toMatch(/"mine"|thread_mine/);
  expect(existsSync(join(mac.dir, 'sync', 'joining.json'))).toBe(false);
  expect(readFileSync(join(mac.store.bots.get().find((b) => b.id === 'theirs')!.workspace, 'MEMORY.md'), 'utf8')).toBe('- theirs knows\n');
  await syncWith(mac.sync, localPeer(cloud.sync));
  expect(what(cloud)).toEqual(after);
}

describe('a copy made the other one’s', () => {
  it('has the other’s agents and chats, the one that stays, and its own secrets once', async () => {
    const { mac, cloud } = setup();
    mac.sync.replaceWith(cloud.sync.state.toOps(), HOW);
    await whole(mac, cloud);
    expect(what(mac.again())).toEqual(after);
  });

  it.each(['replaceStore', 'materialize', 'catchUp', 'markStored', 'replaceSecrets', 'replaced'])('is finished at the next start when Labib stopped at %s', async (method) => {
    const { mac, cloud } = setup();
    const ops = cloud.sync.state.toOps();
    stopAt(mac, method);
    expect(() => mac.sync.replaceWith(ops, HOW)).toThrow('stopped');
    await whole(mac.again(), cloud);
  });

  it('keeps what the person did after the agents were in place, when only the secrets were left', async () => {
    const { mac, cloud } = setup();
    stopAt(mac, 'replaceSecrets');
    expect(() => mac.sync.replaceWith(cloud.sync.state.toOps(), HOW)).toThrow('stopped');
    mac.add('theirs', 'thread_new');
    const again = mac.again();
    expect(again.store.threads.list().map((x) => x.id)).toContain('thread_new');
    expect(log(again)).toContain('thread_new');
    expect(again.vault.names).toEqual(['Bank', 'Mail']);
  });

  it('is done again on the same run when the disk failed on it', async () => {
    const { mac, cloud } = setup();
    const s = mac.sync as unknown as { materialize: (...a: unknown[]) => unknown };
    const materialize = s.materialize.bind(s);
    let fail = true;
    s.materialize = (...a) => { if (fail) throw new Error('disk full'); return materialize(...a); };
    expect(() => mac.sync.replaceWith(cloud.sync.state.toOps(), HOW)).toThrow('disk full');
    fail = false;
    mac.sync.finishReplacing();
    await whole(mac, cloud);
  });

  it('drops its own secrets when they are another account’s', () => {
    const { mac, cloud } = setup();
    mac.sync.replaceWith(cloud.sync.state.toOps(), { secrets: 'replace' });
    expect(what(mac)).toEqual({ bots: ['theirs'], threads: ['thread_theirs'], vault: ['Mail'] });
    expect(mac.vault.list.map((r) => r.id)).toEqual(['w1']);
  });
});
