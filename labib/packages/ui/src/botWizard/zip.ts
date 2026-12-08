/**
 * Just enough of a .zip reader for a skill folder someone zipped: the archive's list of files (its central directory),
 * and one file's bytes on demand, stored or deflated (the window's own `DecompressionStream`, so no library). No ZIP64,
 * no encryption: such an archive reads as not a zip, and the person is told so.
 */

export interface ZipEntry {
  /** its path inside the archive, with `/` */
  path: string;
  /** its size once read */
  size: number;
  /** a symbolic link (a Unix zip's file mode): never followed, never written */
  symlink: boolean;
  /** a Unix file with an execute bit (a script) */
  executable: boolean;
  /** its bytes; more than `size` (a lying header: a zip bomb) throws `NotAZip` */
  bytes(): Promise<Uint8Array>;
}

export class NotAZip extends Error {
  constructor(why: string) { super(why); this.name = 'NotAZip'; }
}

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

/** Inflated, stopping as soon as it passes `max` bytes (the size its header declares). */
async function inflateRaw(data: Uint8Array, max: number): Promise<Uint8Array> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) { await reader.cancel().catch(() => undefined); throw new NotAZip('bigger than it says'); }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** The files in a .zip (folders and the Mac's `__MACOSX` copies left out). Throws `NotAZip` for anything else. */
export function zipEntries(buf: Uint8Array): ZipEntry[] {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  // the end record sits in the last 22 bytes plus a comment of up to 64 KB
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === EOCD) { end = i; break; }
  }
  if (end < 0) throw new NotAZip('no end record');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  if (count === 0xffff || at === 0xffffffff) throw new NotAZip('zip64');
  const decode = new TextDecoder();
  const out: ZipEntry[] = [];
  for (let n = 0; n < count; n++) {
    if (at + 46 > buf.length || view.getUint32(at, true) !== CENTRAL) throw new NotAZip('bad central directory');
    const madeBy = view.getUint16(at + 4, true) >> 8;
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const packed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const external = view.getUint32(at + 38, true);
    const local = view.getUint32(at + 42, true);
    const path = decode.decode(buf.subarray(at + 46, at + 46 + nameLen)).replace(/\\/g, '/');
    at += 46 + nameLen + extraLen + commentLen;
    if (path.endsWith('/') || path.startsWith('__MACOSX/') || /(^|\/)\.DS_Store$/.test(path)) continue;
    if (flags & 1) throw new NotAZip('encrypted');
    if (method !== 0 && method !== 8) throw new NotAZip(`method ${method}`);
    // a Unix zip (made by 3) keeps the file's mode in the high half of its external attributes
    const mode = madeBy === 3 ? external >>> 16 : 0;
    out.push({
      path, size, symlink: (mode & 0o170000) === 0o120000, executable: (mode & 0o170000) === 0o100000 && (mode & 0o111) !== 0,
      bytes: async () => {
        if (local + 30 > buf.length || view.getUint32(local, true) !== LOCAL) throw new NotAZip('bad local header');
        const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
        const data = buf.subarray(start, start + packed);
        if (method === 0 && data.length !== size) throw new NotAZip('stored size differs');
        return method === 0 ? data : inflateRaw(data, size);
      },
    });
  }
  return out;
}
