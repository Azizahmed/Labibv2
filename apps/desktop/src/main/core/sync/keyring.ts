/**
 * LABIB: the key a synced Labib's secrets are sealed with (docs/SYNC-PLAN.md, Phase 4). It is made on one of the
 * person's copies and goes to the others only inside the end-to-end encrypted connection between them (`sync.keys`), so
 * the relay and the backend carry and keep only what it sealed. On disk (`sync/keys.json`) it is itself sealed with this
 * computer's own box (`CoreDeps.secretBox`): the keychain, or a cloud computer's key that is never on its disk.
 *
 * Two copies that each made a key before they met keep both: every sealed value names its key, and new ones use the
 * oldest key, so they come to agree by themselves.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync } from 'node:fs';
import type { Logger } from '../util';
import { writeFileAtomic } from '../store';

export interface KeyEntry { id: string; key: string; at: number }
interface Box { encrypt(plain: string): string; decrypt(sealed: string): string }

const PREFIX = 'lsk1:';
const NONCE = 12;
const TAG = 16;

export const isSealed = (v: unknown): v is string => typeof v === 'string' && /^lsk1:[0-9a-f]{16}:[A-Za-z0-9+/=]+$/.test(v);

/** a key's name is its own hash, so a damaged or mislabelled one is never taken in */
const idOf = (key: Buffer): string => createHash('sha256').update('labib sync key').update(key).digest('hex').slice(0, 16);

export class Keyring {
  private keys = new Map<string, { key: Buffer; at: number }>();

  constructor(private file: string, private box: Box | undefined, log: Logger, private now: () => number = Date.now) {
    if (!existsSync(file)) return;
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8')) as { sealed?: string; plain?: KeyEntry[] };
      if (raw.sealed && !box) throw new Error('the keychain that sealed it is not available');
      this.take(raw.sealed ? (JSON.parse(box!.decrypt(raw.sealed)) as KeyEntry[]) : (raw.plain ?? []));
    } catch {
      // kept aside, never written over: the keychain may come back, and the other copy has the key too
      const aside = `${file}.locked-${now()}`;
      try { renameSync(file, aside); } catch { /* left where it is */ }
      log.warn('sync: the key of the synced secrets can’t be opened on this computer; the other copy brings it back');
    }
  }

  get size(): number { return this.keys.size; }
  all(): KeyEntry[] { return [...this.keys].map(([id, k]) => ({ id, key: k.key.toString('base64'), at: k.at })); }

  private take(list: readonly KeyEntry[]): number {
    let n = 0;
    for (const e of list) {
      const key = Buffer.from(String(e?.key ?? ''), 'base64');
      if (key.length !== 32 || idOf(key) !== e.id || this.keys.has(e.id)) continue;
      this.keys.set(e.id, { key, at: Number.isFinite(e.at) ? e.at : this.now() });
      n++;
    }
    return n;
  }

  /** another account's: none of these keys goes to this one's copies */
  forget(): void { this.keys.clear(); this.save(); }

  /** another copy's keys; whether any was new here */
  add(list: readonly KeyEntry[]): boolean {
    if (!this.take(list)) return false;
    this.save();
    return true;
  }

  private save(): void {
    const all = this.all();
    writeFileAtomic(this.file, JSON.stringify(this.box ? { sealed: this.box.encrypt(JSON.stringify(all)) } : { plain: all }), 0o600);
  }

  /** the key new values are sealed with: the oldest one, made now when there is none */
  private current(): { id: string; key: Buffer } {
    if (!this.keys.size) {
      const key = randomBytes(32);
      const id = idOf(key);
      this.keys.set(id, { key, at: this.now() });
      // one that can't be kept is not used: what it sealed could not be opened after a restart
      try { this.save(); } catch (e) { this.keys.delete(id); throw e; }
    }
    const [id, k] = [...this.keys].sort(([ia, a], [ib, b]) => a.at - b.at || (ia < ib ? -1 : 1))[0]!;
    return { id, key: k.key };
  }

  /** `about` says what the value belongs to: sealed for one place, it doesn't open in another */
  seal(plain: string, about: string): string {
    const { id, key } = this.current();
    const nonce = randomBytes(NONCE);
    const c = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG });
    c.setAAD(Buffer.from(about));
    const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
    return `${PREFIX}${id}:${Buffer.concat([nonce, c.getAuthTag(), body]).toString('base64')}`;
  }

  /** throws when the key isn't here or the value isn't what was sealed */
  open(sealed: string, about: string): string {
    if (!isSealed(sealed)) throw new Error('not a sealed value');
    const [, id, data] = sealed.split(':') as [string, string, string];
    const k = this.keys.get(id);
    if (!k) throw new Error('the key that sealed it is not here');
    const raw = Buffer.from(data, 'base64');
    if (raw.length < NONCE + TAG) throw new Error('sealed value cut short');
    const d = createDecipheriv('aes-256-gcm', k.key, raw.subarray(0, NONCE), { authTagLength: TAG });
    d.setAAD(Buffer.from(about));
    d.setAuthTag(raw.subarray(NONCE, NONCE + TAG));
    return Buffer.concat([d.update(raw.subarray(NONCE + TAG)), d.final()]).toString('utf8');
  }
}
