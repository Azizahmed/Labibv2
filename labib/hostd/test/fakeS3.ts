import { createHash, createHmac, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A small store that speaks the part of S3 Labib uses, for the tests here and in labib/server: multipart uploads, HEAD, GET
 * with a range, DELETE. It can't list and keeps no versions, and it checks every signature with its own arithmetic
 * (header and presigned, AWS Signature Version 4), so nothing in the code under test vouches for itself.
 */
export const ACCESS = 'AKIDLABIBTEST';
export const SECRET = 'store-secret-never-in-a-log-0123456789';
const hmac = (k: string | Buffer, s: string) => createHmac('sha256', k).update(s).digest();
const hex = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export interface Seen { method: string; key: string; what: 'create' | 'part' | 'complete' | 'abort' | 'head' | 'get' | 'delete' | 'other'; n?: number; bytes: number; presigned: boolean; range?: string }
type Fault = number | 'cut' | 'hang' | 'error200' | undefined | void;

export async function fakeS3(o: { bucket?: string; now?: () => number } = {}) {
  const bucket = o.bucket ?? 'labib-copies';
  const objects = new Map<string, Buffer>();
  const uploads = new Map<string, { key: string; parts: Map<number, { etag: string; body: Buffer }> }>();
  const s = {
    bucket, objects, uploads, seen: [] as Seen[], url: '', down: false,
    /** what goes wrong with a request, before it does anything (`cut`: halfway through the bytes) */
    fault: undefined as undefined | ((r: Seen) => Fault | Promise<Fault>),
    now: o.now ?? Date.now, bad: [] as string[],
    close: async () => { srv.closeAllConnections(); await new Promise((r) => srv.close(r)); },
  };
  const signed = (req: IncomingMessage, u: URL): string | null => {
    const q = [...u.searchParams];
    const date = u.searchParams.get('X-Amz-Date') ?? String(req.headers['x-amz-date'] ?? '');
    const at = Date.parse(date.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z'));
    const canon = (names: string[], pairs: [string, string][], body: string, scope: string) => {
      const query = pairs.map(([k, v]) => [enc(k), enc(v)] as const).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1)).map((p) => p.join('=')).join('&');
      const c = [req.method, u.pathname, query, ...names.map((n) => `${n}:${String(req.headers[n]).trim()}`), '', names.join(';'), body].join('\n');
      const [day, region] = scope.split('/');
      const key = hmac(hmac(hmac(hmac(`AWS4${SECRET}`, day!), region!), 's3'), 'aws4_request');
      return hmac(key, ['AWS4-HMAC-SHA256', date, scope, hex(c)].join('\n')).toString('hex');
    };
    if (u.searchParams.has('X-Amz-Signature')) {
      const [id, ...scope] = u.searchParams.get('X-Amz-Credential')!.split('/');
      if (id !== ACCESS) return 'who';
      if (s.now() > at + Number(u.searchParams.get('X-Amz-Expires')) * 1000) return 'expired';
      if (Number(u.searchParams.get('X-Amz-Expires')) > 7 * 86_400) return 'too long';
      return canon(u.searchParams.get('X-Amz-SignedHeaders')!.split(';'), q.filter(([k]) => k !== 'X-Amz-Signature'), 'UNSIGNED-PAYLOAD', scope.join('/')) === u.searchParams.get('X-Amz-Signature') ? null : 'signature';
    }
    const m = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/([^,]+), ?SignedHeaders=([^,]+), ?Signature=([0-9a-f]{64})$/.exec(req.headers.authorization ?? '');
    if (!m || m[1] !== ACCESS) return 'who';
    if (Math.abs(s.now() - at) > 15 * 60_000) return 'skewed';
    return canon(m[3]!.split(';'), q, String(req.headers['x-amz-content-sha256']), m[2]!) === m[4] ? null : 'signature';
  };
  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    if (s.down) { req.socket.destroy(); return; }
    const u = new URL(req.url!, `http://${req.headers.host}`);
    const path = decodeURIComponent(u.pathname);
    const virtual = (req.headers.host ?? '').startsWith(`${s.bucket}.`);
    const key = virtual ? path.slice(1) : path.startsWith(`/${s.bucket}/`) ? path.slice(s.bucket.length + 2) : '';
    const q = u.searchParams;
    const m = req.method!;
    const what: Seen['what'] = !key ? 'other' : m === 'POST' && q.has('uploads') ? 'create' : m === 'PUT' && q.has('partNumber') && q.has('uploadId') ? 'part' : m === 'POST' && q.has('uploadId') ? 'complete'
      : m === 'DELETE' ? (q.has('uploadId') ? 'abort' : 'delete') : m === 'HEAD' ? 'head' : m === 'GET' ? 'get' : 'other';
    const r: Seen = { method: m, key, what, bytes: 0, presigned: q.has('X-Amz-Signature'), ...(q.has('partNumber') ? { n: Number(q.get('partNumber')) } : {}), ...(req.headers.range ? { range: req.headers.range } : {}) };
    s.seen.push(r);
    const say = (status: number, xml = '', headers: Record<string, string> = {}) => { res.writeHead(status, { 'content-type': 'application/xml', ...headers }); res.end(m === 'HEAD' ? undefined : xml); };
    const no = (status: number, code: string) => say(status, `<?xml version="1.0"?><Error><Code>${code}</Code><Message>${code}</Message></Error>`);
    const why = signed(req, u);
    if (why) { s.bad.push(`${what}: ${why}`); no(403, why === 'expired' ? 'AccessDenied' : 'SignatureDoesNotMatch'); return; }
    if (what === 'other') { no(501, 'NotImplemented'); return; }
    const fault = await s.fault?.(r);
    if (fault === 'hang') return;
    if (typeof fault === 'number') { for await (const b of req) void b; no(fault, 'Injected'); return; }
    const body: Buffer[] = [];
    for await (const b of req) { body.push(b as Buffer); r.bytes += (b as Buffer).length; if (fault === 'cut' && what === 'part') { req.socket.destroy(); return; } }
    const all = Buffer.concat(body);
    const up = uploads.get(q.get('uploadId') ?? '');
    if (what === 'create') {
      const id = `${randomBytes(9).toString('base64')}/+=`; // stores' ids have such characters
      uploads.set(id, { key, parts: new Map() });
      say(200, `<?xml version="1.0"?><InitiateMultipartUploadResult><Bucket>${s.bucket}</Bucket><Key>${key}</Key><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`);
    } else if (what === 'part') {
      if (!up || up.key !== key) { no(404, 'NoSuchUpload'); return; }
      if (Number(req.headers['content-length']) !== all.length) { no(400, 'IncompleteBody'); return; }
      const etag = `"${createHash('md5').update(all).digest('hex')}"`;
      up.parts.set(r.n!, { etag, body: all });
      say(200, '', { etag });
    } else if (what === 'complete') {
      if (!up || up.key !== key) { no(404, 'NoSuchUpload'); return; }
      if (fault === 'error200') { say(200, '<?xml version="1.0"?><Error><Code>InternalError</Code></Error>'); return; }
      const want = [...all.toString().matchAll(/<PartNumber>(\d+)<\/PartNumber><ETag>([^<]+)<\/ETag>/g)].map((x) => [Number(x[1]), x[2]!.replace(/&quot;/g, '"')] as const);
      if (!want.length || want.some(([n, e]) => up.parts.get(n)?.etag !== e)) { no(400, 'InvalidPart'); return; }
      objects.set(key, Buffer.concat(want.map(([n]) => up.parts.get(n)!.body)));
      uploads.delete(q.get('uploadId')!);
      say(200, `<?xml version="1.0"?><CompleteMultipartUploadResult><Key>${key}</Key></CompleteMultipartUploadResult>`);
    } else if (what === 'abort') { if (up) { uploads.delete(q.get('uploadId')!); say(204); } else no(404, 'NoSuchUpload'); }
    else if (what === 'delete') { objects.delete(key); say(204); }
    else {
      const x = objects.get(key);
      if (!x) { no(404, 'NoSuchKey'); return; }
      const range = /^bytes=(\d+)-(\d+)?$/.exec(req.headers.range ?? '');
      const from = range ? Number(range[1]) : 0;
      const part = x.subarray(from, range?.[2] ? Number(range[2]) + 1 : undefined);
      res.writeHead(range ? 206 : 200, { 'content-length': String(part.length), ...(range ? { 'content-range': `bytes ${from}-${from + part.length - 1}/${x.length}` } : {}) });
      if (m === 'HEAD') { res.end(); return; }
      if (fault === 'cut') { res.write(part.subarray(0, Math.floor(part.length / 2)), () => setTimeout(() => res.destroy(), 20)); return; }
      r.bytes = part.length;
      res.end(part);
    }
  };
  const srv = createServer((req, res) => { handle(req, res).catch(() => { res.destroy(); }); });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  s.url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  return s;
}
export type FakeS3 = Awaited<ReturnType<typeof fakeS3>>;

/** a presigned address, by the fake's own arithmetic (the server's own signer is tested in labib/server) */
export function presigned(s: FakeS3, method: string, key: string, query: Record<string, string> = {}, seconds = 3600): string {
  const date = new Date(s.now()).toISOString().replace(/[-:]|\.\d{3}/g, '');
  const scope = `${date.slice(0, 8)}/riyadh-1/s3/aws4_request`;
  const u = new URL(`/${s.bucket}/${key}`, s.url);
  const q = Object.entries({ ...query, 'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': `${ACCESS}/${scope}`, 'X-Amz-Date': date, 'X-Amz-Expires': String(seconds), 'X-Amz-SignedHeaders': 'host' })
    .map(([k, v]) => `${enc(k)}=${enc(v)}`).sort().join('&');
  const c = [method, u.pathname, q, `host:${u.host}`, '', 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const k = hmac(hmac(hmac(hmac(`AWS4${SECRET}`, date.slice(0, 8)), 'riyadh-1'), 's3'), 'aws4_request');
  return `${u.origin}${u.pathname}?${q}&X-Amz-Signature=${hmac(k, ['AWS4-HMAC-SHA256', date, scope, hex(c)].join('\n')).toString('hex')}`;
}
