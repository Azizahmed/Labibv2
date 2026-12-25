import { afterEach, describe, expect, it } from 'vitest';
import { parseStore, S3Store, StoreError } from '../src/adapters/store/s3';
import { loadConfig } from '../src/config';
import { parts, storedSize } from '../src/services/offsite';
import { storedSize as hostdSize } from '../../hostd/src/offsite';
import { ACCESS, fakeS3, SECRET, type FakeS3 } from '../../hostd/test/fakeS3';

/** the store for copies off the servers, as S3 is spoken (adapters/store/s3.ts) */
describe('Signature Version 4', () => {
  // the examples AWS publishes, with the keys it publishes for them
  const aws = new S3Store({ endpoint: 'https://s3.amazonaws.com', region: 'us-east-1', bucket: 'examplebucket', accessKey: 'AKIAIOSFODNN7EXAMPLE', secretKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', pathStyle: false }, () => Date.UTC(2013, 4, 24));
  it('signs an address as AWS’s own example does', () => {
    expect(aws.presign('GET', 'test.txt', 86_400)).toBe('https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404');
  });
  it('signs a request as AWS’s own example does', () => {
    expect(aws.headers('GET', 'test.txt', {}, '', { range: 'bytes=0-9' }).authorization).toBe('AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
  });
  it('puts the bucket in the path or before the host, also behind a path of the store’s own', () => {
    const at = (pathStyle: boolean, endpoint = 'https://s.example') => new URL(new S3Store({ endpoint, region: 'r', bucket: 'b-1', accessKey: 'a', secretKey: 's', pathStyle }, Date.now).presign('PUT', 'computers/cmp_1/x y', 60));
    expect(at(true).href.split('?')[0]).toBe('https://s.example/b-1/computers/cmp_1/x%20y');
    expect(at(false).href.split('?')[0]).toBe('https://b-1.s.example/computers/cmp_1/x%20y');
    expect(at(true, 'https://s.example/s3/').href.split('?')[0]).toBe('https://s.example/s3/b-1/computers/cmp_1/x%20y');
  });
});

describe('a store', () => {
  let s3: FakeS3 | null = null;
  afterEach(async () => { await s3?.close(); s3 = null; });
  const open = async (over: object = {}) => { s3 = await fakeS3(); return new S3Store({ endpoint: s3.url, region: 'riyadh-1', bucket: s3.bucket, accessKey: ACCESS, secretKey: SECRET, pathStyle: true, ...over }, Date.now); };

  it('takes parts, puts them together, says a size, deletes, and doesn’t mind what is gone already', async () => {
    const s = await open();
    const id = await s.create('computers/c/1');
    const etags: string[] = [];
    for (const n of [1, 2]) etags.push((await fetch(s.presign('PUT', 'computers/c/1', 60, { partNumber: String(n), uploadId: id }), { method: 'PUT', body: `part ${n};` })).headers.get('etag')!);
    await s.complete('computers/c/1', id, etags);
    expect(s3!.objects.get('computers/c/1')!.toString()).toBe('part 1;part 2;');
    expect(await s.size('computers/c/1')).toBe(14);
    expect(await (await fetch(s.presign('GET', 'computers/c/1', 60))).text()).toBe('part 1;part 2;');
    await s.delete('computers/c/1'); await s.delete('computers/c/1');
    expect(await s.size('computers/c/1')).toBeNull();
    const other = await s.create('computers/c/2');
    await s.abort('computers/c/2', other); await s.abort('computers/c/2', other);
    expect(s3!.uploads.size).toBe(0);
    expect(s3!.bad).toEqual([]);
  });
  it('says what went wrong without an address or a key, also when the store says it inside a 200', async () => {
    const s = await open();
    const id = await s.create('x');
    const tag = (await fetch(s.presign('PUT', 'x', 60, { partNumber: '1', uploadId: id }), { method: 'PUT', body: 'a' })).headers.get('etag')!;
    s3!.fault = () => 'error200';
    const e = await s.complete('x', id, [tag]).catch((x) => x as StoreError);
    expect(e).toBeInstanceOf(StoreError);
    expect((e as StoreError).message).toMatch(/answered 200 InternalError$/);
    s3!.fault = undefined;
    await expect(s.complete('x', id, ['"wrong"'])).rejects.toMatchObject({ status: 400, code: 'InvalidPart' });
    const wrong = new S3Store({ endpoint: s3!.url, region: 'riyadh-1', bucket: s3!.bucket, accessKey: ACCESS, secretKey: 'other', pathStyle: true }, Date.now);
    await expect(wrong.create('x')).rejects.toMatchObject({ status: 403, code: 'SignatureDoesNotMatch' });
    s3!.down = true;
    const down = (await s.size('x').catch((x) => x as StoreError)) as StoreError;
    expect(down.message).toMatch(/can't be reached/);
    for (const m of [(e as StoreError).message, down.message]) expect(m).not.toMatch(/X-Amz|uploadId|AKID/);
  });
});

describe('the settings', () => {
  const all = { OFFSITE_S3_ENDPOINT: 'https://s.example/', OFFSITE_S3_BUCKET: 'labib-copies', OFFSITE_S3_ACCESS_KEY: 'a', OFFSITE_S3_SECRET_KEY: 's' };
  it('are all there or none, and off by default', () => {
    expect(loadConfig({ MEMORY_DB: '1' }).offsite).toBeNull();
    expect(loadConfig({ MEMORY_DB: '1', OFFSITE_S3_ENDPOINT: '', OFFSITE_S3_PATH_STYLE: '1' }).offsite).toBeNull();
    expect(loadConfig({ MEMORY_DB: '1', ...all }).offsite).toEqual({ endpoint: 'https://s.example', region: 'us-east-1', bucket: 'labib-copies', accessKey: 'a', secretKey: 's', pathStyle: true });
    expect(loadConfig({ MEMORY_DB: '1', ...all, OFFSITE_S3_PATH_STYLE: 'off', OFFSITE_S3_REGION: 'me-riyadh-1' }).offsite).toMatchObject({ region: 'me-riyadh-1', pathStyle: false });
    expect(() => loadConfig({ MEMORY_DB: '1', ...all, OFFSITE_S3_SECRET_KEY: '' })).toThrow(/OFFSITE_S3_SECRET_KEY: missing/);
  });
  it('refuse an address that isn’t https, or has something in it that doesn’t belong', () => {
    for (const bad of ['http://s.example', 'ftp://s.example', 'nonsense', 'https://u:p@s.example', 'https://s.example/?x=1']) {
      const p: string[] = [];
      parseStore({ ...all, OFFSITE_S3_ENDPOINT: bad }, p);
      expect(p.join(), bad).toContain('OFFSITE_S3_ENDPOINT');
      expect(p.join()).not.toContain('u:p');
    }
    const p: string[] = [];
    parseStore({ ...all, OFFSITE_S3_ENDPOINT: 'http://127.0.0.1:9000', OFFSITE_S3_BUCKET: 'a/b', OFFSITE_S3_PATH_STYLE: 'maybe' }, p);
    expect(p).toHaveLength(2);
  });
});

describe('the parts of a copy', () => {
  it('are counted as the server that sends them counts, and never more than 500', () => {
    for (const n of [0, 1, 1 << 20, (1 << 20) + 1, 5e9]) expect(storedSize(n)).toBe(hostdSize(n));
    expect(parts(1000)).toEqual({ partBytes: 64 << 20, count: 1 });
    for (const gb of [1, 12, 31, 32, 80, 200]) {
      const p = parts(gb * 1024 ** 3);
      expect(p.count).toBeLessThanOrEqual(500);
      expect(p.count * p.partBytes).toBeGreaterThanOrEqual(storedSize(gb * 1024 ** 3));
      expect((p.count - 1) * p.partBytes).toBeLessThan(storedSize(gb * 1024 ** 3));
    }
  });
});
