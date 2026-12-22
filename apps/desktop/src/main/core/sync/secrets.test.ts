/** Secrets in one synced Labib (docs/SYNC-PLAN.md, Phase 4): sealed in the log, opened by the copies alone, and never lost to a key that isn't there. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CloudSealed, CloudSealedRequest } from '@appubot/protocol';
import { Store } from '../store';
import { silentLogger } from '../util';
import { Keyring, isSealed } from './keyring';
import { localPeer, syncWith } from './peer';
import type { SecretRecord, SecretSource, SecretSpec } from './secretSource';
import { SecretShelf, SignInUnsure, renewShared } from './shelf';
import { SyncOps } from './syncOps';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
const makeDir = (): string => { const d = mkdtempSync(join(tmpdir(), 'labib-secrets-')); dirs.push(d); return d; };
/** a box of one computer's: another's can't open what it sealed */
const box = (name: string) => ({
  encrypt: (p: string) => Buffer.from(`${name}|${p}`).toString('base64'),
  decrypt: (s: string) => { const [n, ...rest] = Buffer.from(s, 'base64').toString().split('|'); if (n !== name) throw new Error('another key'); return rest.join('|'); },
});

class Memory implements SecretSource {
  onWrite: (() => void) | null = null;
  fail = false;
  writes = 0;
  list: SecretRecord[] = [];
  read() { return this.list.map((r) => ({ ...r, fields: { ...r.fields } })); }
  write(records: SecretRecord[]) { if (this.fail) throw new Error('disk full'); this.writes++; this.list = records; }
  set(id: string, fields: Record<string, unknown> | null) { this.list = [...this.list.filter((r) => r.id !== id), ...(fields ? [{ id, fields }] : [])]; this.onWrite?.(); }
  get(id: string) { return this.list.find((r) => r.id === id)?.fields; }
}

const HOUR = 3_600_000;
interface Copy { dir: string; sync: SyncOps; vault: Memory; channels: Memory; keys: Keyring; start(): Copy }
function copy(name: string, clock: number, dir = makeDir(), kept?: { vault: Memory; channels: Memory }): Copy {
  let t = clock;
  const keys = new Keyring(join(dir, 'sync', 'keys.json'), box(name), silentLogger, () => t);
  const sync = new SyncOps(dir, silentLogger, { keyring: keys, now: () => t++ });
  sync.attach(new Store(dir, silentLogger));
  const vault = kept?.vault ?? new Memory();
  const channels = kept?.channels ?? new Memory();
  const specs: SecretSpec[] = [{ c: 'vault', source: vault }, { c: 'channels', source: channels, local: ['status'], defaults: { status: 'stopped' }, mine: (r) => r.fields.here === true }];
  sync.attachServices(specs);
  return { dir, sync, vault, channels, keys, start: () => { t += 1_000; return copy(name, t, dir, { vault, channels }); } };
}
const pair = () => [copy('mac', 1_800_000_000_000), copy('cloud', 1_800_000_000_000 + HOUR)] as const;
const everything = (dir: string): string => readdirSync(join(dir, 'sync')).map((f) => { try { return readFileSync(join(dir, 'sync', f), 'utf8'); } catch { return ''; } }).join('\n');

describe('the key', () => {
  it('opens what it sealed, in the place it was sealed for, and nothing else', () => {
    const k = new Keyring(join(makeDir(), 'keys.json'), box('a'), silentLogger);
    const s = k.seal('hunter2', 'vault|1|secrets');
    expect(isSealed(s)).toBe(true);
    expect(s).not.toContain('hunter2');
    expect(k.open(s, 'vault|1|secrets')).toBe('hunter2');
    expect(() => k.open(s, 'vault|2|secrets')).toThrow();
    expect(() => k.open(`${s.slice(0, -6)}AAAAA=`, 'vault|1|secrets')).toThrow();
    expect(() => new Keyring(join(makeDir(), 'keys.json'), box('a'), silentLogger).open(s, 'vault|1|secrets')).toThrow();
  });

  it('is kept sealed by this computer’s own box, and one that box can’t open is put aside, not written over', () => {
    const file = join(makeDir(), 'keys.json');
    const k = new Keyring(file, box('a'), silentLogger);
    const s = k.seal('x', 'y');
    expect(readFileSync(file, 'utf8')).not.toContain(k.all()[0]!.key);
    expect(new Keyring(file, box('a'), silentLogger).open(s, 'y')).toBe('x');
    const other = new Keyring(file, box('b'), silentLogger);
    expect(other.size).toBe(0);
    expect(existsSync(file)).toBe(false);
    expect(readdirSync(join(file, '..')).some((f) => f.includes('.locked-'))).toBe(true);
  });

  it('is both copies’ after they met, and they agree on the oldest; a wrong one is refused', () => {
    const a = new Keyring(join(makeDir(), 'k'), box('a'), silentLogger, () => 1);
    const b = new Keyring(join(makeDir(), 'k'), box('b'), silentLogger, () => 2);
    const sa = a.seal('1', 'x'), sb = b.seal('2', 'x');
    b.add(a.all()); a.add(b.all());
    expect([a.open(sb, 'x'), b.open(sa, 'x')]).toEqual(['2', '1']);
    expect(b.seal('3', 'x').split(':')[1]).toBe(sa.split(':')[1]);
    expect(a.add([{ id: '0123456789abcdef', key: Buffer.alloc(32).toString('base64'), at: 0 }])).toBe(false);
  });
});

describe('secrets between two copies', () => {
  it('sync both ways, and neither log ever holds one in the clear', async () => {
    const [mac, cloud] = pair();
    mac.vault.set('v1', { name: 'Bank', secrets: { password: 'hunter2-bank' } });
    mac.channels.set('t1', { token: '123:telegram-token', enabled: true, status: 'running' });
    await syncWith(mac.sync, localPeer(cloud.sync));
    expect(cloud.vault.get('v1')).toEqual({ name: 'Bank', secrets: { password: 'hunter2-bank' } });
    expect(cloud.channels.get('t1')).toEqual({ token: '123:telegram-token', enabled: true, status: 'stopped' });
    cloud.vault.set('v1', { name: 'Bank', secrets: { password: 'changed-there' } });
    await syncWith(mac.sync, localPeer(cloud.sync));
    expect(mac.vault.get('v1')!.secrets).toEqual({ password: 'changed-there' });
    for (const c of [mac, cloud]) for (const word of ['hunter2-bank', 'telegram-token', 'changed-there', 'Bank']) expect(everything(c.dir)).not.toContain(word);
    mac.vault.set('v1', null);
    await syncWith(mac.sync, localPeer(cloud.sync));
    expect(cloud.vault.list).toEqual([]);
    // settled: a round more changes nothing
    const again = await syncWith(mac.sync, localPeer(cloud.sync));
    expect(again.sent + again.received).toBe(0);
  });

  it('keep what belongs to one computer there', async () => {
    const [mac, cloud] = pair();
    mac.channels.set('home', { token: 'x', here: true });
    mac.channels.set('t1', { token: 'y' });
    await syncWith(mac.sync, localPeer(cloud.sync));
    expect(cloud.channels.list.map((r) => r.id)).toEqual(['t1']);
    cloud.channels.set('t1', { token: 'z' });
    await syncWith(mac.sync, localPeer(cloud.sync));
    expect(mac.channels.list.map((r) => r.id).sort()).toEqual(['home', 't1']);
  });

  it('refuse one sent in the clear', () => {
    const [mac] = pair();
    expect(mac.sync.receive([{ h: '0abcdefgh-0000-zzzz', c: 'vault', k: 'v', f: 'name', v: 'plain' }])).toBe(0);
    expect(mac.vault.list).toEqual([]);
  });

  it('whose key comes later are written then, and not taken for deleted meanwhile', async () => {
    const [mac, cloud] = pair();
    mac.vault.set('v1', { secrets: { key: 'late' } });
    const ops = mac.sync.oplog.missing({}, 1_000).ops;
    cloud.sync.receive(ops);
    expect(cloud.vault.list).toEqual([]);
    cloud.vault.set('v2', { secrets: { key: 'own' } });
    const later = cloud.start();
    later.vault.onWrite!();
    expect(later.sync.state.keys('vault').sort()).toEqual(['v1', 'v2']);
    later.sync.swapKeys(mac.keys.all());
    expect(later.vault.get('v1')).toEqual({ secrets: { key: 'late' } });
    expect(later.vault.get('v2')).toEqual({ secrets: { key: 'own' } });
  });

  it('this computer can no longer open come back from the log, and are never sent as gone', async () => {
    const [mac, cloud] = pair();
    mac.vault.set('v1', { name: 'Bank', secrets: { password: 'p' } });
    await syncWith(mac.sync, localPeer(cloud.sync));
    mac.vault.list = [{ id: 'v1', fields: { name: 'Bank' }, locked: ['secrets'] }];
    const again = mac.start();
    expect(again.vault.get('v1')).toEqual({ name: 'Bank', secrets: { password: 'p' } });
    await syncWith(again.sync, localPeer(cloud.sync));
    expect(cloud.vault.get('v1')).toEqual({ name: 'Bank', secrets: { password: 'p' } });
  });

  it('that couldn’t be kept (a full disk) are kept later, over a restart too, not taken for deleted', async () => {
    const [mac, cloud] = pair();
    mac.vault.set('v1', { secrets: { key: 'k' } });
    cloud.vault.fail = true;
    await syncWith(mac.sync, localPeer(cloud.sync));
    expect(cloud.vault.list).toEqual([]);
    cloud.vault.onWrite!();
    let again = cloud.start();
    expect(again.sync.state.keys('vault')).toEqual(['v1']);
    cloud.vault.fail = false;
    again = again.start();
    expect(again.vault.get('v1')).toEqual({ secrets: { key: 'k' } });
  });

  it('say so: a secret changed here (for the shelf), and a channel connected (for a sleeping cloud), not what sync wrote', async () => {
    const [mac, cloud] = pair();
    const said: string[] = [];
    for (const [n, c] of [['mac', mac], ['cloud', cloud]] as const) { c.sync.onSecrets = () => said.push(`${n} secret`); c.sync.onUrgent = () => said.push(`${n} urgent`); }
    mac.vault.set('v1', { name: 'a' });
    expect(said).toEqual(['mac secret']);
    mac.channels.set('t1', { token: 'x', enabled: true });
    expect(said).toEqual(['mac secret', 'mac secret', 'mac urgent']);
    mac.channels.set('t1', { token: 'x', enabled: true, status: 'running' });
    await syncWith(mac.sync, localPeer(cloud.sync));
    expect(said).toHaveLength(3);
  });
});

/** the backend's shelf (labib/server services/sealed.ts), and whether it can be asked */
function backend() {
  const b = { rev: 0, data: '', down: false, asks: 0 };
  const ask = async (r: CloudSealedRequest): Promise<CloudSealed> => {
    b.asks++;
    if (b.down) throw new Error('offline');
    if (r.data !== undefined && r.rev === b.rev) { b.rev++; b.data = r.data; return { rev: b.rev, stored: true }; }
    return { rev: b.rev, stored: false, ...(b.rev && b.rev !== r.rev ? { data: b.data } : {}) };
  };
  return { b, ask };
}
const shelfOf = (c: Copy, ask: (r: CloudSealedRequest) => Promise<CloudSealed | null>) => {
  const s = new SecretShelf({ ask, sync: c.sync, log: silentLogger, pushAfterMs: 5 });
  c.sync.onSecrets = () => s.push();
  c.sync.onKeys = () => { void s.keysMet(); };
  return s;
};

describe('the sealed shelf', () => {
  it('has the newest for a copy that woke alone, sealed, and the log still brings the rest later', async () => {
    const [mac, cloud] = pair();
    const { b, ask } = backend();
    const ms = shelfOf(mac, ask);
    const cs = shelfOf(cloud, ask);
    mac.vault.set('v1', { secrets: { t: 'first' } });
    await syncWith(mac.sync, localPeer(cloud.sync));
    await vi.waitFor(() => expect(b.rev).toBeGreaterThan(0));
    // the cloud sleeps, and meanwhile the computer renews it and changes something else
    mac.vault.set('v1', { secrets: { t: 'renewed-one' } });
    mac.sync.emit([{ c: 'routines', k: 'r1', f: 'id', v: 'r1' }, { c: 'routines', k: 'r1', f: 'name', v: 'Brief' }]);
    await ms.flush();
    expect(b.data).not.toContain('renewed-one');
    expect(Buffer.from(b.data, 'base64').toString()).not.toContain('renewed-one');
    await cs.pull();
    expect(cloud.vault.get('v1')).toEqual({ secrets: { t: 'renewed-one' } });
    // it isn't in its log, which must not say it has what came before it, and survives a restart
    expect(cloud.sync.state.record('routines', 'r1')).toBeUndefined();
    const woke = cloud.start();
    expect(woke.vault.get('v1')).toEqual({ secrets: { t: 'renewed-one' } });
    woke.vault.onWrite!();
    await syncWith(mac.sync, localPeer(woke.sync));
    expect(woke.sync.state.record('routines', 'r1')).toMatchObject({ name: 'Brief' });
    expect(mac.vault.get('v1')).toEqual({ secrets: { t: 'renewed-one' } });
  });

  it('loses neither change when both write at once', async () => {
    const [mac, cloud] = pair();
    const { ask } = backend();
    cloud.sync.swapKeys(mac.keys.all());
    mac.keys.seal('x', 'y');
    cloud.keys.add(mac.keys.all());
    const ms = shelfOf(mac, ask), cs = shelfOf(cloud, ask);
    mac.vault.set('a', { n: 1 }); cloud.vault.set('b', { n: 2 });
    expect(await Promise.all([ms.flush(), cs.flush()])).toEqual([true, true]);
    await ms.pull();
    expect(mac.vault.list.map((r) => r.id).sort()).toEqual(['a', 'b']);
    expect(cloud.vault.list.map((r) => r.id).sort()).toEqual(['a', 'b']);
  });

  it('isn’t written over by a copy without its key until the two have met', async () => {
    const [mac, cloud] = pair();
    const { b, ask } = backend();
    const ms = shelfOf(mac, ask), cs = shelfOf(cloud, ask);
    mac.vault.set('a', { n: 1 });
    await ms.flush();
    const kept = b.data;
    cloud.vault.set('b', { n: 2 });
    expect(await cs.pull()).toBe(false);
    expect(await cs.flush()).toBe(false);
    expect(b.data).toBe(kept);
    await syncWith(mac.sync, localPeer(cloud.sync));
    await vi.waitFor(() => expect(b.data).not.toBe(kept));
    expect(cloud.vault.list.map((r) => r.id).sort()).toEqual(['a', 'b']);
  });

  it('is waited for only so long', async () => {
    const s = new SecretShelf({ ask: () => new Promise(() => undefined), sync: copy('x', 1_800_000_000_000).sync, log: silentLogger });
    expect(await s.pull(20)).toBe(false);
  });
});

describe('a sign-in two copies renew', () => {
  const refused = (e: unknown) => (e as Error).message === 'refused';
  const world = (o: { newer?: string[]; down?: boolean }) => {
    const w = { held: 'old', renewed: 0, pulls: 0, flushed: 0 };
    const shelf = { pull: async () => { const n = o.newer?.[w.pulls++]; if (n) w.held = n; return !o.down; }, flush: async () => { w.flushed++; return true; } };
    return { w, shelf, held: () => w.held };
  };
  it('is taken from the shelf when the other renewed it, and put there when renewed here', async () => {
    const a = world({ newer: ['theirs'] });
    await renewShared(a.shelf, { held: a.held, refused, renew: async () => { a.w.renewed++; } });
    expect(a.w).toMatchObject({ held: 'theirs', renewed: 0 });
    const b = world({});
    await renewShared(b.shelf, { held: b.held, refused, renew: async () => { b.w.held = 'mine'; } });
    expect(b.w).toMatchObject({ held: 'mine', flushed: 1 });
  });
  it('has ended only when that is known: not when the other renewed it that moment, nor when nobody can say', async () => {
    const a = world({ newer: ['', 'theirs'] });
    await renewShared(a.shelf, { held: a.held, refused, renew: async () => { throw new Error('refused'); } });
    expect(a.w.held).toBe('theirs');
    const down = world({ down: true });
    await expect(renewShared(down.shelf, { held: down.held, refused, renew: async () => { throw new Error('refused'); } })).rejects.toBeInstanceOf(SignInUnsure);
    const ended = world({});
    await expect(renewShared(ended.shelf, { held: ended.held, refused, renew: async () => { throw new Error('refused'); } })).rejects.toThrow('refused');
  });
});

