/**
 * A tool's UI resource, read with `resources/read` on its connector's server and kept: the HTML as a file named by
 * its content's hash (one copy however many times the app is shown, and a message points at it, never carries it),
 * and the read itself remembered per server and address for a while (the specification lets a host cache UI
 * resources). Two reads of one resource at once are one request.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RESOURCE_MIME_TYPE, resourceUi, type ResourceUi } from './spec';

/** a view is a page, not a download: past this it isn't shown */
export const HTML_MAX_BYTES = 5 * 1024 * 1024;
/** how long a read resource is used again before it is read afresh */
export const RESOURCE_TTL_MS = 10 * 60_000;
const CACHE_MAX = 200;

export interface StoredResource {
  /** sha-256 of the HTML (hex): the file's name */
  sha: string;
  size: number;
  ui: ResourceUi;
}

/** reads a resource on a connector's server (`resources/read`), its result as the server sent it */
export type ReadResource = (connectorId: string, uri: string) => Promise<unknown>;

const sameMime = (m: unknown): boolean => typeof m === 'string' && m.replace(/\s+/g, '').toLowerCase() === RESOURCE_MIME_TYPE;

/** The view's HTML and its `_meta.ui` out of a `resources/read` result; an error in plain words when it has none. */
export function pickContent(result: unknown, uri: string): { html: string; ui: ResourceUi } {
  const contents = Array.isArray((result as { contents?: unknown } | null)?.contents) ? (result as { contents: unknown[] }).contents : [];
  const items = contents.filter((c): c is Record<string, unknown> => !!c && typeof c === 'object');
  const item = items.find((c) => c.uri === uri && sameMime(c.mimeType)) ?? items.find((c) => sameMime(c.mimeType));
  if (!item) throw new Error(`the server sent no ${RESOURCE_MIME_TYPE} content for ${uri}`);
  let html: string;
  if (typeof item.text === 'string') html = item.text;
  else if (typeof item.blob === 'string') html = Buffer.from(item.blob, 'base64').toString('utf8');
  else throw new Error(`${uri} has neither text nor blob`);
  if (!html.trim()) throw new Error(`${uri} is empty`);
  if (Buffer.byteLength(html) > HTML_MAX_BYTES) throw new Error(`${uri} is larger than ${HTML_MAX_BYTES / 1024 / 1024} MB`);
  return { html, ui: resourceUi(item._meta) ?? {} };
}

export class ResourceCache {
  private reads = new Map<string, { at: number; job: Promise<StoredResource> }>();
  private readonly now: () => number;
  private readonly ttlMs: number;

  constructor(private o: { dir: string; read: ReadResource; ttlMs?: number; now?: () => number }) {
    this.now = o.now ?? Date.now;
    this.ttlMs = o.ttlMs ?? RESOURCE_TTL_MS;
  }

  /** The resource, read now or a while ago. */
  get(connectorId: string, uri: string): Promise<StoredResource> {
    const key = `${connectorId}\n${uri}`;
    const had = this.reads.get(key);
    if (had && this.now() - had.at < this.ttlMs) return had.job;
    const job = (async () => {
      const { html, ui } = pickContent(await this.o.read(connectorId, uri), uri);
      return { sha: this.store(html), size: Buffer.byteLength(html), ui };
    })();
    this.reads.delete(key);
    if (this.reads.size >= CACHE_MAX) this.reads.delete(this.reads.keys().next().value!);
    this.reads.set(key, { at: this.now(), job });
    // a read that failed is tried again next time
    job.catch(() => { if (this.reads.get(key)?.job === job) this.reads.delete(key); });
    return job;
  }

  /** A connector's resources are read afresh next time (it changed, or reconnected). */
  forget(connectorId: string): void {
    for (const k of [...this.reads.keys()]) if (k.startsWith(`${connectorId}\n`)) this.reads.delete(k);
  }

  /** The HTML kept under a hash, or null. */
  html(sha: string): string | null {
    if (!/^[0-9a-f]{64}$/.test(sha)) return null;
    const p = join(this.o.dir, `${sha}.html`);
    return existsSync(p) ? readFileSync(p, 'utf8') : null;
  }

  private store(html: string): string {
    const sha = createHash('sha256').update(html).digest('hex');
    const p = join(this.o.dir, `${sha}.html`);
    if (!existsSync(p)) {
      mkdirSync(this.o.dir, { recursive: true });
      const tmp = `${p}.${process.pid}.tmp`;
      writeFileSync(tmp, html, { encoding: 'utf8', mode: 0o600 });
      renameSync(tmp, p);
    }
    return sha;
  }
}
