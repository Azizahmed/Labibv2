/**
 * The chat channels as kept on disk: `<dataDir>/labib-chat-channels.json`, readable by this user only (0600), each
 * channel's credentials sealed with `CoreDeps.secretBox` (the OS keychain, or where there is none a key kept apart from
 * the data folder: apps/desktop/src/main/core/secretBox.ts), as the Vault's secrets are. Credentials an older version kept
 * as they are are sealed the first time the file is read with a box, and the plain copy is gone with that write.
 * Credentials that can't be opened (the key that sealed them is gone or another) stay as they are and the channel shows
 * as locked: connect it again. A token is never logged.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { ChatPlatform } from '@appubot/protocol';
import type { ChannelsCore, ChannelsLog } from './core';

export const STORE_FILE = 'labib-chat-channels.json';

export interface Sealed { v: string; enc?: true }

export interface StoredChat {
  id: string;
  platform: ChatPlatform;
  botId?: string;
  enabled: boolean;
  status: 'stopped' | 'running' | 'error';
  error?: string;
  allowedUsers: string[];
  pairingCode?: string;
  handle?: string;
  /** WhatsApp: what Meta echoes back when it checks the webhook (made here) */
  verifyToken?: string;
  /** the credentials, as JSON (sealed by the box: `enc`; as they are only where there is no box, in tests) */
  secrets?: Sealed;
  /** conversation → its thread now (`/new` starts another) */
  threads?: Record<string, string>;
}

/** One channel as it syncs between the person's copies of Labib (the core's `SecretSource`, sync/secretSource.ts). */
export interface SyncedChat { id: string; fields: Record<string, unknown>; locked?: readonly string[] }

interface FileShape { channels: StoredChat[] }

export class ChatStore {
  private items: StoredChat[] = [];
  readonly file: string;
  /** channels whose credentials could not be opened, said in the log once */
  private warned = new Set<string>();

  constructor(private core: Pick<ChannelsCore, 'paths' | 'deps'>, private log: ChannelsLog) {
    this.file = join(core.paths.dataDir, STORE_FILE);
    this.items = this.read();
  }

  private read(): StoredChat[] {
    if (!existsSync(this.file)) return [];
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<FileShape>;
      const items = (Array.isArray(raw.channels) ? raw.channels : []).filter((c) => c && typeof c.id === 'string' && typeof c.platform === 'string')
        .map((c) => ({ ...c, allowedUsers: Array.isArray(c.allowedUsers) ? c.allowedUsers : [], enabled: !!c.enabled, status: c.status ?? 'stopped' }));
      return this.sealPlain(items);
    } catch (e) {
      // a JSON error quotes the text around it, which could be a token: only its kind
      this.log.warn('chat channels: the file could not be read; starting with none', e instanceof SyntaxError ? 'not JSON' : e instanceof Error ? e.message : String(e));
      return [];
    }
  }

  /** the channels as they sync (docs/SYNC-PLAN.md, Phase 4), their credentials opened: what goes on is sealed there */
  readonly synced: { read(): SyncedChat[]; write(records: SyncedChat[], changed: ReadonlySet<string>): void; onWrite: (() => void) | null } = {
    onWrite: null,
    read: () => this.items.map((c) => {
      const { id, secrets, ...fields } = c;
      if (!secrets) return { id, fields };
      const credentials = this.open(c);
      return credentials ? { id, fields: { ...fields, credentials } } : { id, fields, locked: ['credentials'] };
    }),
    write: (records, changed) => {
      const before = new Map(this.items.map((c) => [c.id, c]));
      const next = records.map((r): StoredChat => {
        const had = before.get(r.id);
        if (had && !changed.has(r.id)) return had;
        const { credentials, ...fields } = r.fields;
        const secrets = r.locked?.includes('credentials') ? had?.secrets : this.seal((credentials ?? {}) as Record<string, string>);
        return { allowedUsers: [], enabled: false, status: 'stopped', ...fields, id: r.id, ...(secrets ? { secrets } : {}) } as unknown as StoredChat;
      });
      const was = this.items;
      this.items = next;
      try { this.write(); } catch (e) { this.items = was; throw e; }
    },
  };

  private write(): void {
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, `${JSON.stringify({ channels: this.items } satisfies FileShape, null, 2)}\n`, { mode: 0o600 });
    renameSync(tmp, this.file);
    this.synced.onWrite?.();
  }

  all(): StoredChat[] { return this.items; }

  get(id: string): StoredChat | undefined { return this.items.find((c) => c.id === id); }

  add(c: StoredChat): StoredChat {
    this.items = [...this.items, c];
    this.write();
    return c;
  }

  update(id: string, patch: Partial<StoredChat>): StoredChat {
    const prev = this.get(id);
    if (!prev) throw new Error(`no chat channel ${id}`);
    const next: StoredChat = { ...prev, ...patch, id };
    for (const k of Object.keys(next) as (keyof StoredChat)[]) if (next[k] === undefined) delete next[k];
    this.items = this.items.map((c) => (c.id === id ? next : c));
    this.write();
    return next;
  }

  remove(id: string): void {
    this.items = this.items.filter((c) => c.id !== id);
    this.write();
  }

  /** a channel's credentials ({} when there are none, or they can't be opened: `locked` tells which) */
  credentials(c: StoredChat): Record<string, string> {
    return this.open(c) ?? {};
  }

  /** its credentials are kept but can't be opened here (the key that sealed them is gone or another): connect it again */
  locked(c: StoredChat): boolean {
    return !!c.secrets && this.open(c) === null;
  }

  /** the credentials, or null when they can't be opened (said once per channel in the log, without them) */
  private open(c: StoredChat): Record<string, string> | null {
    if (!c.secrets) return {};
    try {
      const box = this.core.deps.secretBox;
      if (c.secrets.enc && !box) throw new Error('the keychain that sealed them is not available');
      const plain = c.secrets.enc ? box!.decrypt(c.secrets.v) : c.secrets.v;
      const o = JSON.parse(plain) as unknown;
      if (!o || typeof o !== 'object') throw new Error('they are not credentials');
      this.warned.delete(c.id);
      return Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
    } catch (e) {
      if (!this.warned.has(c.id)) {
        this.warned.add(c.id);
        // a decrypt or parse error never carries the secret; a JSON error on plain text could quote it, so only its kind
        this.log.warn(`chat channel ${c.id}: its credentials could not be opened; connect it again`, e instanceof SyntaxError ? 'not JSON' : e instanceof Error ? e.message : String(e));
      }
      return null;
    }
  }

  /** credentials as kept: sealed by the box (one that refuses throws: they are not kept in the clear beside it) */
  seal(creds: Record<string, string>): Sealed | undefined {
    if (!Object.keys(creds).length) return undefined;
    const plain = JSON.stringify(creds);
    const box = this.core.deps.secretBox;
    if (!box) return { v: plain };
    try { return { v: box.encrypt(plain), enc: true }; } catch (e) {
      this.log.warn('chat channels: the credentials could not be sealed; not saved', e instanceof Error ? e.message : String(e));
      throw new Error('The credentials could not be encrypted on this computer, so they were not saved.');
    }
  }

  /** credentials kept as they are (by an older version, or before there was a box) sealed now; the file rewritten without them */
  private sealPlain(items: StoredChat[]): StoredChat[] {
    const box = this.core.deps.secretBox;
    if (!box || !items.some((c) => c.secrets && !c.secrets.enc)) return items;
    let sealed = 0;
    const next = items.map((c) => {
      if (!c.secrets || c.secrets.enc) return c;
      try {
        const v = box.encrypt(c.secrets.v);
        sealed++;
        return { ...c, secrets: { v, enc: true as const } };
      } catch (e) {
        this.log.warn(`chat channel ${c.id}: its credentials could not be sealed yet; kept as they were`, e instanceof Error ? e.message : String(e));
        return c;
      }
    });
    if (!sealed) return items;
    try {
      this.items = next;
      this.write();
      this.log.info(`chat channels: sealed the credentials of ${sealed} channel(s) kept unsealed`);
      return next;
    } catch (e) {
      this.log.warn('chat channels: the sealed credentials could not be written; kept as they were', e instanceof Error ? e.message : String(e));
      return items;
    }
  }
}
