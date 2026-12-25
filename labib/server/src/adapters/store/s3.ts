import { createHash, createHmac } from 'node:crypto';
import type { Clock } from '../../util';

/**
 * A store that speaks S3, for the copies of the cloud computers kept off their servers (services/offsite.ts): just what
 * they need, with Node's own crypto. Asked of it: multipart uploads, HEAD, GET, DELETE, Signature Version 4 and presigned
 * addresses. It is never asked to list a bucket and needs no versions, so any vendor's will do.
 *
 * The store's keys stay in this process. The servers the computers run on get addresses signed here, each good for one part
 * of one copy (or for reading one) and for some hours, so a server that is broken into can't read or delete other copies.
 */
export interface StoreSettings { endpoint: string; region: string; bucket: string; accessKey: string; secretKey: string; /** bucket in the path (`https://host/bucket/…`), or before the host's name */ pathStyle: boolean }

/** what the store answered, without the address (a presigned one is a key of its own) */
export class StoreError extends Error {
  constructor(message: string, readonly status: number | null = null, readonly code = '') { super(message); this.name = 'StoreError'; }
}

const hex = (s: string): string => createHash('sha256').update(s).digest('hex');
const hmac = (k: string | Buffer, s: string): Buffer => createHmac('sha256', k).update(s).digest();
/** RFC 3986, as Signature Version 4 wants it */
export const encode = (s: string): string => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const TIMEOUT_MS = 30_000;
/** putting the parts of a large copy together can take the store minutes */
const COMPLETE_MS = 5 * 60_000;

export class S3Store {
  /** which store and bucket an object is in, to know it again after the settings changed */
  readonly id: string;
  private base: URL;
  constructor(private s: StoreSettings, private now: Clock) {
    this.base = new URL(s.endpoint);
    this.id = `${this.base.host}/${s.bucket}`;
  }

  private place(object: string): { host: string; path: string } {
    const root = this.base.pathname.replace(/\/+$/, '');
    const path = object.split('/').map(encode).join('/');
    return this.s.pathStyle ? { host: this.base.host, path: `${root}/${encode(this.s.bucket)}/${path}` } : { host: `${this.s.bucket}.${this.base.host}`, path: `${root}/${path}` };
  }
  private stamp(): { date: string; scope: string } {
    const date = new Date(this.now()).toISOString().replace(/[-:]|\.\d{3}/g, '');
    return { date, scope: `${date.slice(0, 8)}/${this.s.region}/s3/aws4_request` };
  }
  private query(q: Record<string, string>): string {
    return Object.entries(q).map(([k, v]) => [encode(k), encode(v)] as const).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map((p) => p.join('=')).join('&');
  }
  private signature(method: string, path: string, query: string, headers: Record<string, string>, body: string, date: string, scope: string): { signature: string; names: string } {
    const names = Object.keys(headers).sort();
    const request = [method, path, query, ...names.map((n) => `${n}:${headers[n]!.trim()}`), '', names.join(';'), body].join('\n');
    const key = hmac(hmac(hmac(hmac(`AWS4${this.s.secretKey}`, date.slice(0, 8)), this.s.region), 's3'), 'aws4_request');
    return { signature: hmac(key, ['AWS4-HMAC-SHA256', date, scope, hex(request)].join('\n')).toString('hex'), names: names.join(';') };
  }

  /** an address anyone who has it can use, for this one thing and this long (a week at most) */
  presign(method: 'GET' | 'PUT', object: string, seconds: number, q: Record<string, string> = {}): string {
    const { host, path } = this.place(object);
    const { date, scope } = this.stamp();
    const query = this.query({ ...q, 'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': `${this.s.accessKey}/${scope}`, 'X-Amz-Date': date, 'X-Amz-Expires': String(seconds), 'X-Amz-SignedHeaders': 'host' });
    const { signature } = this.signature(method, path, query, { host }, 'UNSIGNED-PAYLOAD', date, scope);
    return `${this.base.protocol}//${host}${path}?${query}&X-Amz-Signature=${signature}`;
  }
  /** the headers of a request made from here */
  headers(method: string, object: string, q: Record<string, string> = {}, body = '', more: Record<string, string> = {}): Record<string, string> {
    const { host, path } = this.place(object);
    const { date, scope } = this.stamp();
    const h = { host, 'x-amz-content-sha256': hex(body), 'x-amz-date': date, ...more };
    const { signature, names } = this.signature(method, path, this.query(q), h, h['x-amz-content-sha256'], date, scope);
    const { host: _, ...sent } = h;
    return { ...sent, authorization: `AWS4-HMAC-SHA256 Credential=${this.s.accessKey}/${scope}, SignedHeaders=${names}, Signature=${signature}` };
  }

  private async call(method: string, object: string, q: Record<string, string> = {}, body = '', timeoutMs = TIMEOUT_MS): Promise<{ status: number; text: string; length: number | null }> {
    const { host, path } = this.place(object);
    const query = this.query(q);
    let res: Response;
    let text: string;
    try {
      res = await fetch(`${this.base.protocol}//${host}${path}${query ? `?${query}` : ''}`, { method, headers: this.headers(method, object, q, body), ...(body ? { body } : {}), redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
      text = await res.text();
    } catch (e) {
      const why = (e as { cause?: { code?: string } }).cause?.code ?? ((e as Error).name === 'TimeoutError' ? 'no answer in time' : 'the connection failed');
      throw new StoreError(`the store ${this.base.host} can't be reached (${why})`);
    }
    // a store that has begun its 200 can only say what went wrong in the body
    const code = /<Error>[\s\S]*?<Code>([A-Za-z0-9.]{1,60})<\/Code>/.exec(text)?.[1] ?? '';
    if (!res.ok || code) throw new StoreError(`the store ${this.base.host} answered ${res.status}${code ? ` ${code}` : ''}`, res.ok ? 500 : res.status, code);
    const length = res.headers.get('content-length');
    return { status: res.status, text, length: length === null ? null : Number(length) };
  }

  /** begin an upload in parts; its id */
  async create(object: string): Promise<string> {
    const { text } = await this.call('POST', object, { uploads: '' });
    const id = /<UploadId>([^<]+)<\/UploadId>/.exec(text)?.[1];
    if (!id) throw new StoreError(`the store ${this.base.host} gave no id for an upload`);
    return id.replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, x: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" })[x]!);
  }
  async complete(object: string, uploadId: string, etags: string[]): Promise<void> {
    const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const body = `<CompleteMultipartUpload xmlns="http://s3.amazonaws.com/doc/2006-03-01/">${etags.map((e, i) => `<Part><PartNumber>${i + 1}</PartNumber><ETag>${xml(e)}</ETag></Part>`).join('')}</CompleteMultipartUpload>`;
    await this.call('POST', object, { uploadId }, body, COMPLETE_MS);
  }
  /** give an upload up, with the parts that came; one the store no longer knows is given up already */
  async abort(object: string, uploadId: string): Promise<void> { await this.gone(this.call('DELETE', object, { uploadId })); }
  async delete(object: string): Promise<void> { await this.gone(this.call('DELETE', object)); }
  private async gone(p: Promise<unknown>): Promise<void> {
    try { await p; } catch (e) { if (!(e instanceof StoreError && e.status === 404)) throw e; }
  }
  /** its size; null: there is no such object */
  async size(object: string): Promise<number | null> {
    try { return (await this.call('HEAD', object)).length; } catch (e) {
      if (e instanceof StoreError && e.status === 404) return null;
      throw e;
    }
  }
}

/** OFFSITE_S3_*: all of them or none; what is wrong with them goes to `problems` */
export function parseStore(e: { OFFSITE_S3_ENDPOINT?: string; OFFSITE_S3_REGION?: string; OFFSITE_S3_BUCKET?: string; OFFSITE_S3_ACCESS_KEY?: string; OFFSITE_S3_SECRET_KEY?: string; OFFSITE_S3_PATH_STYLE?: string }, problems: string[]): StoreSettings | null {
  const v = (k: keyof typeof e) => e[k]?.trim() ?? '';
  const must = ['OFFSITE_S3_ENDPOINT', 'OFFSITE_S3_BUCKET', 'OFFSITE_S3_ACCESS_KEY', 'OFFSITE_S3_SECRET_KEY'] as const;
  if (must.every((k) => !v(k))) return null;
  const missing = must.filter((k) => !v(k));
  if (missing.length) { problems.push(`${missing.join(', ')}: missing. The OFFSITE_S3_ settings go together (labib/hostd/README.md, "Copies off the server")`); return null; }
  let u: URL | null = null;
  try { u = new URL(v('OFFSITE_S3_ENDPOINT')); } catch { /* said below */ }
  const local = !!u && ['127.0.0.1', 'localhost'].includes(u.hostname);
  if (!u || (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) || u.username || u.password || u.search || u.hash) problems.push('OFFSITE_S3_ENDPOINT is the store’s https address, without the bucket');
  if (!/^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$/i.test(v('OFFSITE_S3_BUCKET'))) problems.push('OFFSITE_S3_BUCKET is not a bucket’s name');
  const region = v('OFFSITE_S3_REGION') || 'us-east-1';
  if (!/^[a-z0-9-]{1,40}$/i.test(region)) problems.push('OFFSITE_S3_REGION is not a region’s name');
  const style = (v('OFFSITE_S3_PATH_STYLE') || '1').toLowerCase();
  if (!['1', '0', 'true', 'false', 'on', 'off'].includes(style)) problems.push('OFFSITE_S3_PATH_STYLE is 1 or 0');
  return { endpoint: v('OFFSITE_S3_ENDPOINT').replace(/\/+$/, ''), region, bucket: v('OFFSITE_S3_BUCKET'), accessKey: v('OFFSITE_S3_ACCESS_KEY'), secretKey: v('OFFSITE_S3_SECRET_KEY'), pathStyle: ['1', 'true', 'on'].includes(style) };
}
