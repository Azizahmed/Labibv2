/**
 * The chat channels as kept on disk: `<dataDir>/labib-chat-channels.json`, readable by this user only (0600), each
 * channel's credentials sealed with the OS keychain where there is one (`CoreDeps.secretBox`, as the Vault's secrets
 * are), else kept in that file as they are, as Telegram's token is in channels.json.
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
  /** the credentials, as JSON (sealed where the keychain is there) */
  secrets?: Sealed;
  /** conversation → its thread now (`/new` starts another) */
  threads?: Record<string, string>;
}

interface FileShape { channels: StoredChat[] }

export class ChatStore {
  private items: StoredChat[];
  readonly file: string;

  constructor(private core: Pick<ChannelsCore, 'paths' | 'deps'>, private log: ChannelsLog) {
    this.file = join(core.paths.dataDir, STORE_FILE);
    this.items = this.read();
  }

  private read(): StoredChat[] {
    if (!existsSync(this.file)) return [];
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<FileShape>;
      return (Array.isArray(raw.channels) ? raw.channels : []).filter((c) => c && typeof c.id === 'string' && typeof c.platform === 'string')
        .map((c) => ({ ...c, allowedUsers: Array.isArray(c.allowedUsers) ? c.allowedUsers : [], enabled: !!c.enabled, status: c.status ?? 'stopped' }));
    } catch (e) {
      this.log.warn('chat channels: the file could not be read; starting with none', e instanceof Error ? e.message : String(e));
      return [];
    }
  }

  private write(): void {
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, `${JSON.stringify({ channels: this.items } satisfies FileShape, null, 2)}\n`, { mode: 0o600 });
    renameSync(tmp, this.file);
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

  /** a channel's credentials ({} when there are none, or the keychain that sealed them is gone) */
  credentials(c: StoredChat): Record<string, string> {
    if (!c.secrets) return {};
    try {
      const box = this.core.deps.secretBox;
      if (c.secrets.enc && !box) throw new Error('the keychain that sealed them is not available');
      const plain = c.secrets.enc ? box!.decrypt(c.secrets.v) : c.secrets.v;
      const o = JSON.parse(plain) as unknown;
      return o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === 'string')) as Record<string, string> : {};
    } catch (e) {
      this.log.warn(`chat channel ${c.id}: its credentials could not be opened`, e instanceof Error ? e.message : String(e));
      return {};
    }
  }

  /** credentials as kept (sealed where it can) */
  seal(creds: Record<string, string>): Sealed | undefined {
    if (!Object.keys(creds).length) return undefined;
    const plain = JSON.stringify(creds);
    const box = this.core.deps.secretBox;
    if (box) {
      try { return { v: box.encrypt(plain), enc: true }; } catch (e) { this.log.warn('chat channels: the keychain refused to seal; kept in the 0600 file', e instanceof Error ? e.message : String(e)); }
    }
    return { v: plain };
  }
}
