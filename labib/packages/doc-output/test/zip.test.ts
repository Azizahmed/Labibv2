import { describe, expect, it } from 'vitest';
import { readZip, writeZip } from '../src/zip.mjs';

describe('zip', () => {
  const entries: Array<[string, string]> = [['[Content_Types].xml', '<Types/>'], ['word/document.xml', `<w:document>${'نص عربي '.repeat(500)}</w:document>`]];

  it('reads back what it wrote, deflated or stored', () => {
    for (const store of [false, true]) {
      const back = readZip(writeZip(entries, { store }));
      expect([...back.keys()]).toEqual(entries.map(e => e[0]));
      expect(back.get('word/document.xml')!.toString('utf8')).toBe(entries[1]![1]);
    }
  });

  it('deflates unless told to store, and stores the same bytes every time', () => {
    expect(writeZip(entries).length).toBeLessThan(writeZip(entries, { store: true }).length);
    expect(writeZip(entries, { store: true }).equals(writeZip(entries, { store: true }))).toBe(true);
  });

  it('refuses what is not a ZIP file', () => {
    expect(() => readZip(Buffer.from('not a zip at all, just some text that is long enough'))).toThrow(/not a ZIP file/);
  });
});
