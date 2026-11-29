/**
 * What Labib keeps of each app it showed (`<dataDir>/mcp-apps/apps.json`, 0600): where it came from (the chat, the
 * bot, the connector, the resource and the hash of its HTML), what its resource declared, and the tool as the view
 * is told of it; and the person's yes to an app acting in a chat (the permission gate: once per app per chat).
 * A chat message carries only the app's id; everything the core checks lives here, on this computer.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { ResourceUi, ToolInfo } from './spec';

export interface AppRecord {
  appId: string;
  threadId: string;
  botId: string;
  connectorId: string;
  /** the connector's name as the person called it */
  connector: string;
  uri: string;
  /** the HTML's hash (resources.ts) */
  sha: string;
  ui: ResourceUi;
  tool: ToolInfo;
  createdAt: number;
}

interface Saved { apps: Record<string, AppRecord>; grants: string[] }

/** the most apps remembered (the oldest go first) */
export const APPS_KEPT = 5000;

/** An app's place in the permission gate: one chat, one connector, one resource. */
export const grantKey = (r: Pick<AppRecord, 'threadId' | 'connectorId' | 'uri'>): string => `${r.threadId}\n${r.connectorId}\n${r.uri}`;

export class AppStore {
  private data: Saved;

  constructor(private file: string) {
    this.data = { apps: {}, grants: [] };
    try {
      if (existsSync(file)) {
        const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<Saved>;
        this.data = {
          apps: raw.apps && typeof raw.apps === 'object' ? raw.apps : {},
          grants: Array.isArray(raw.grants) ? raw.grants.filter((g): g is string => typeof g === 'string') : [],
        };
      }
    } catch { /* a broken file starts afresh: an app's card then says it can't be shown */ }
  }

  get(appId: string): AppRecord | undefined {
    return Object.prototype.hasOwnProperty.call(this.data.apps, appId) ? this.data.apps[appId] : undefined;
  }

  put(r: AppRecord): void {
    this.data.apps[r.appId] = r;
    const ids = Object.keys(this.data.apps);
    if (ids.length > APPS_KEPT) {
      ids.sort((a, b) => this.data.apps[a]!.createdAt - this.data.apps[b]!.createdAt);
      for (const id of ids.slice(0, ids.length - APPS_KEPT)) delete this.data.apps[id];
    }
    this.save();
  }

  allowed(r: AppRecord): boolean { return this.data.grants.includes(grantKey(r)); }

  allow(r: AppRecord): void {
    const k = grantKey(r);
    if (this.data.grants.includes(k)) return;
    this.data.grants.push(k);
    this.save();
  }

  private save(): void {
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data), { encoding: 'utf8', mode: 0o600 });
    renameSync(tmp, this.file);
  }
}
