/**
 * The little of ZIP an Office file needs, with Node's own zlib: list an archive's entries and inflate the ones asked
 * for. Not a general ZIP library (no ZIP64, no encryption). Every entry is capped (`ENTRY_MAX`) and so is what one
 * archive may inflate in all (`TOTAL_MAX`), so a crafted file can't fill the memory.
 */
import { inflateRawSync } from 'node:zlib';

const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const LOCAL = 0x04034b50;
/** one entry, inflated */
const ENTRY_MAX = 64 * 1024 * 1024;
/** every entry one archive gives, inflated */
const TOTAL_MAX = 256 * 1024 * 1024;

export interface ZipEntry { name: string; method: number; compressed: number; size: number; offset: number }

export class Zip {
  readonly entries = new Map<string, ZipEntry>();
  private inflated = 0;

  constructor(private buf: Buffer) {
    let end = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
      if (buf.readUInt32LE(i) === END) { end = i; break; }
    }
    if (end < 0) throw new Error('not a ZIP file');
    const count = buf.readUInt16LE(end + 10);
    let at = buf.readUInt32LE(end + 16);
    for (let n = 0; n < count; n++) {
      if (at + 46 > buf.length || buf.readUInt32LE(at) !== CENTRAL) throw new Error('a damaged ZIP file');
      const method = buf.readUInt16LE(at + 10);
      const compressed = buf.readUInt32LE(at + 20);
      const size = buf.readUInt32LE(at + 24);
      const nameLen = buf.readUInt16LE(at + 28);
      const extraLen = buf.readUInt16LE(at + 30);
      const commentLen = buf.readUInt16LE(at + 32);
      const offset = buf.readUInt32LE(at + 42);
      const name = buf.toString('utf8', at + 46, at + 46 + nameLen);
      this.entries.set(name, { name, method, compressed, size, offset });
      at += 46 + nameLen + extraLen + commentLen;
    }
  }

  has(name: string): boolean { return this.entries.has(name); }
  names(): string[] { return [...this.entries.keys()]; }

  /** an entry's bytes, or null when the archive has none by that name */
  read(name: string): Buffer | null {
    const e = this.entries.get(name);
    if (!e) return null;
    if (e.size > ENTRY_MAX || this.inflated + e.size > TOTAL_MAX) throw new Error('the file unpacks to more than Labib reads');
    const at = e.offset;
    if (at + 30 > this.buf.length || this.buf.readUInt32LE(at) !== LOCAL) throw new Error('a damaged ZIP file');
    const start = at + 30 + this.buf.readUInt16LE(at + 26) + this.buf.readUInt16LE(at + 28);
    const raw = this.buf.subarray(start, start + e.compressed);
    let out: Buffer;
    if (e.method === 0) out = Buffer.from(raw);
    else if (e.method === 8) out = inflateRawSync(raw, { maxOutputLength: Math.max(e.size, 1) + 1024 });
    else throw new Error(`a ZIP entry packed a way Labib doesn't read (${e.method})`);
    this.inflated += out.length;
    return out;
  }

  text(name: string): string | null {
    const b = this.read(name);
    return b ? b.toString('utf8') : null;
  }
}
