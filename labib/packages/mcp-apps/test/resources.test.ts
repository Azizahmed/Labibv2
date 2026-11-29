import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HTML_MAX_BYTES, ResourceCache, pickContent } from '../src/resources';

const HTML = '<!doctype html><html><body>hi</body></html>';
const read = (html = HTML, meta?: unknown) => ({ contents: [{ uri: 'ui://w/view', mimeType: 'text/html;profile=mcp-app', text: html, ...(meta ? { _meta: meta } : {}) }] });

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'mcp-apps-res-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('a resources/read result', () => {
  it('gives the HTML of the matching content and its _meta.ui', () => {
    expect(pickContent(read(HTML, { ui: { prefersBorder: true, csp: { connectDomains: ['https://api.x.com'] } } }), 'ui://w/view'))
      .toEqual({ html: HTML, ui: { prefersBorder: true, csp: { connectDomains: ['https://api.x.com'] } } });
  });

  it('reads base64 blobs, and a content type written with a space', () => {
    const r = { contents: [{ uri: 'ui://w/view', mimeType: 'text/html; profile=mcp-app', blob: Buffer.from(HTML).toString('base64') }] };
    expect(pickContent(r, 'ui://w/view').html).toBe(HTML);
  });

  it('says plainly when there is nothing to show', () => {
    expect(() => pickContent({ contents: [{ uri: 'ui://w/view', mimeType: 'text/html', text: HTML }] }, 'ui://w/view')).toThrow(/no text\/html;profile=mcp-app content/);
    expect(() => pickContent({}, 'ui://w/view')).toThrow();
    expect(() => pickContent(read('   '), 'ui://w/view')).toThrow(/empty/);
    expect(() => pickContent(read('x'.repeat(HTML_MAX_BYTES + 1)), 'ui://w/view')).toThrow(/larger than/);
  });
});

describe('the resource cache', () => {
  it('reads a resource once per server and address while it is fresh, and keeps one file per content', async () => {
    let now = 0;
    const reads: string[] = [];
    const cache = new ResourceCache({ dir, now: () => now, ttlMs: 1000, read: async (id, uri) => { reads.push(`${id} ${uri}`); return read(); } });
    const [a, b] = await Promise.all([cache.get('c1', 'ui://w/view'), cache.get('c1', 'ui://w/view')]);
    expect(reads).toEqual(['c1 ui://w/view']);
    expect(a).toEqual(b);
    expect(a.sha).toMatch(/^[0-9a-f]{64}$/);
    expect(cache.html(a.sha)).toBe(HTML);
    // another server with the same address is its own resource; the same HTML is the same file
    await cache.get('c2', 'ui://w/view');
    expect(reads).toHaveLength(2);
    expect(readdirSync(dir)).toEqual([`${a.sha}.html`]);
    now = 1500;
    await cache.get('c1', 'ui://w/view');
    expect(reads).toHaveLength(3);
    cache.forget('c1');
    await cache.get('c1', 'ui://w/view');
    expect(reads).toHaveLength(4);
  });

  it('tries a failed read again next time', async () => {
    let fail = true;
    const cache = new ResourceCache({ dir, read: async () => { if (fail) throw new Error('down'); return read(); } });
    await expect(cache.get('c1', 'ui://w/view')).rejects.toThrow('down');
    fail = false;
    await expect(cache.get('c1', 'ui://w/view')).resolves.toMatchObject({ size: HTML.length });
  });

  it('reads no file by a name that isn’t a hash', () => {
    const cache = new ResourceCache({ dir, read: async () => read() });
    expect(cache.html('../../etc/passwd')).toBeNull();
    expect(cache.html('0'.repeat(64))).toBeNull();
  });
});
