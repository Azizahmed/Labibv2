/**
 * LABIB: the photos an agent makes with a tool of its own, shown in the reply itself.
 *
 * Two ways they arrive. Codex sends the picture in the tool call's result, where only the step's details showed it:
 * `isPhotoTool` tells such a step from one that merely looked at a picture (a screenshot, a file it read), and
 * `withoutData` drops the copies of the picture left in the step. Antigravity sends nothing at all: its picture is a
 * file in a folder of its own, which `PhotoFolder` reads (`AgentQuirks.photoFolder`).
 */
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';

const PICTURE = '(?:image|picture|photo|illustration)s?';
const MAKES = new RegExp(
  // "Image generation", image_gen, imageGenerate, photo-edit
  `(?:^|[^a-z])${PICTURE}[ _-]?(?:gen(?:erat(?:ion|e|or))?|creat(?:ion|e|or)|edit(?:ing|or)?)(?![a-z])`
  // generate_image, create a picture, text_to_image, edit-photos
  + `|(?:^|[^a-z])(?:generat(?:e|ing)|creat(?:e|ing)|mak(?:e|ing)|draw(?:ing)?|edit(?:ing)?|text[ _-]?(?:to|2))[ _-]?(?:an?[ _-])?${PICTURE}(?![a-z])`,
  'i',
);
/** steps that only look at pictures, whatever their title says (a title often holds a file's name) */
const LOOKS: ReadonlySet<string> = new Set(['computer', 'read', 'search', 'delete', 'move', 'think']);

/** Whether a tool call makes pictures, from its names (the raw one and its title) and its kind. */
export function isPhotoTool(names: readonly (string | null | undefined)[], kind: string): boolean {
  if (LOOKS.has(kind)) return false;
  // generateImage → generate Image
  return names.some((n) => !!n && MAKES.test(n.replace(/([a-z])([A-Z])/g, '$1 $2')));
}

/** `raw` with every copy of these pictures' base64 taken out: they are in the reply, and each is megabytes. */
export function withoutData(raw: unknown, data: readonly string[]): unknown {
  const long = data.filter((d) => d.length > 64);
  if (!long.length) return raw;
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return long.reduce((s, d) => (s.length >= d.length ? s.split(d).join('[picture]') : s), v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(raw);
}

/** A picture's type from its first bytes, and whether its end is there too (a file still being written has none). */
export function pictureOf(b: Buffer): { mimeType: string; whole: boolean } | undefined {
  if (b.length < 16) return undefined;
  if (b.readUInt32BE(0) === 0x89504e47) return { mimeType: 'image/png', whole: b.subarray(-12).includes('IEND') };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mimeType: 'image/jpeg', whole: b.subarray(-64).includes(Buffer.from([0xff, 0xd9])) };
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return { mimeType: 'image/webp', whole: b.length >= b.readUInt32LE(4) + 8 };
  return undefined;
}

export interface MadePhoto { mimeType: string; data: string }

const PHOTO_FILE = /\.(?:png|jpe?g|webp)$/i;
const MAX_PHOTO_BYTES = 40 * 1024 * 1024;
/** pictures taken from the folder at once: a turn makes a few, never a gallery */
const MAX_AT_ONCE = 20;

/**
 * The folder an agent saves the photos of one conversation in. `fresh` gives each new one once; what was there before
 * (`skip`, a conversation taken up again) is never given.
 *
 * On a cloud computer the folder is the agents' own while Labib reads with more rights than they have, so nothing in it
 * is followed elsewhere: a link is passed over, the folder must really be where it says, and only pictures are read.
 */
export class PhotoFolder {
  private seen = new Set<string>();

  constructor(private dir: string, private root: string) {}

  /** what is there now is old */
  skip(): void {
    for (const f of this.list()) this.seen.add(f.key);
  }

  /** The new photos, oldest first. `settled`: the turn is over, so a file with no proper end is taken as it is. */
  fresh(settled: boolean): MadePhoto[] {
    const out: MadePhoto[] = [];
    for (const f of this.list()) {
      if (out.length >= MAX_AT_ONCE) break;
      if (this.seen.has(f.key)) continue;
      const bytes = this.read(f.path);
      const picture = bytes && pictureOf(bytes);
      if (!bytes || !picture || (!picture.whole && !settled)) continue;
      this.seen.add(f.key);
      out.push({ mimeType: picture.mimeType, data: bytes.toString('base64') });
    }
    return out;
  }

  private list(): { path: string; key: string; at: number }[] {
    try {
      const real = realpathSync(this.dir);
      const root = realpathSync(this.root);
      if (real !== join(root, this.dir.slice(this.root.length)) || !real.startsWith(root + sep)) return [];
      return readdirSync(real).filter((n) => PHOTO_FILE.test(n) && !n.startsWith('.')).flatMap((n) => {
        const path = join(real, n);
        const s = lstatSync(path, { throwIfNoEntry: false });
        return s?.isFile() && s.size > 0 && s.size <= MAX_PHOTO_BYTES ? [{ path, key: `${n}|${s.mtimeMs}|${s.size}`, at: s.mtimeMs }] : [];
      }).sort((a, b) => a.at - b.at);
    } catch {
      return []; // none made yet
    }
  }

  private read(path: string): Buffer | undefined {
    let fd: number | undefined;
    try {
      fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      const s = fstatSync(fd);
      return s.isFile() && s.size <= MAX_PHOTO_BYTES ? readFileSync(fd) : undefined;
    } catch {
      return undefined;
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  }
}
