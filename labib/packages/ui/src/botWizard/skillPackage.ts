/**
 * A skill the person uploads whole (Marketplace › Skills › Upload skill): a SKILL.md (`.md`), or a `.skill` package (a
 * zip, `.zip` too) with SKILL.md at its root or in its one top folder, beside the skill's other files (references,
 * scripts, assets). Read the same way in the window (to say at once what is wrong) and on the computer that installs it
 * (`skills.install`, which trusts nothing the window checked): the wizard's own zip reader (`zip.ts`) and SKILL.md
 * reading (`parseSkillMd`), held to the rules a skill must meet to be installed:
 *  - frontmatter with a `name` (English letters, digits, hyphens once made a folder name) and a `description`;
 *  - within `SKILL_UPLOAD`'s sizes and file count (the unpacked size checked as it unpacks: a zip bomb stops early);
 *  - no path that leaves the skill's folder (`..`, an absolute path, a drive letter), and no symbolic link.
 * Pure: no file system, so the window and the core share it.
 */
import { SKILL_UPLOAD } from '@appubot/protocol';
import { parseSkillMd } from './skillMd';
import { NotAZip, zipEntries } from './zip';

export type SkillPackageReason =
  | 'tooBig' | 'kind' | 'notZip' | 'noSkill' | 'manySkills' | 'noFrontmatter' | 'noName' | 'noDescription' | 'badName'
  | 'notText' | 'unsafePath' | 'symlink' | 'tooManyFiles';

export class SkillPackageError extends Error {
  constructor(readonly reason: SkillPackageReason) {
    super(`skill:${reason}`);
    this.name = 'SkillPackageError';
  }
}

/** The reason a `skills.install` refusal carries (`skill:<reason>`), or null for another error. */
export function skillPackageReason(message: string | undefined): SkillPackageReason | null {
  const m = /skill:([a-zA-Z]+)/.exec(message ?? '');
  return m && (REASONS as readonly string[]).includes(m[1]!) ? (m[1] as SkillPackageReason) : null;
}
const REASONS: readonly SkillPackageReason[] = [
  'tooBig', 'kind', 'notZip', 'noSkill', 'manySkills', 'noFrontmatter', 'noName', 'noDescription', 'badName', 'notText', 'unsafePath', 'symlink', 'tooManyFiles',
];

export interface SkillPackageFile {
  /** inside the skill's folder, with `/`; the skill's own file is always `SKILL.md` */
  path: string;
  bytes: Uint8Array;
  /** a script that keeps its execute bit */
  executable: boolean;
}

export interface SkillPackage {
  /** its folder's name: the frontmatter's `name` made a folder name */
  name: string;
  description: string;
  files: SkillPackageFile[];
}

export type SkillUploadLimits = { readonly [K in keyof typeof SKILL_UPLOAD]: number };

/** What the Upload skill dialog offers. */
export const SKILL_UPLOAD_ACCEPT = '.md,.skill,.zip,text/markdown,application/zip';

/** A skill's folder name from its frontmatter's name: lower case, a-z 0-9 and hyphens, at most 64; '' when none is left. */
export function skillFolderName(name: string): string {
  return name.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64).replace(/-+$/, '');
}

const FRONTMATTER = /^﻿?---\r?\n[\s\S]*?\r?\n---(\r?\n|$)/;

/** A SKILL.md's name and description, or why it can't be a skill (no frontmatter, no name, no description, a bad name). */
export function checkSkillMd(raw: string): { name: string; description: string } {
  const text = raw.replace(/^﻿/, '');
  if (!FRONTMATTER.test(text)) throw new SkillPackageError('noFrontmatter');
  const p = parseSkillMd(text.endsWith('\n') ? text : `${text}\n`);
  if (!p.name?.trim()) throw new SkillPackageError('noName');
  if (!p.description.trim()) throw new SkillPackageError('noDescription');
  const name = skillFolderName(p.name);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new SkillPackageError('badName');
  return { name, description: p.description.replace(/\s+/g, ' ').trim() };
}

/**
 * A path inside a package as a safe relative path (`a/b.txt`), or null: absolute (`/x`, `\x`, `C:`), with `..`, a NUL
 * or another control character. `./` and empty segments are dropped.
 */
export function safeEntryPath(p: string): string | null {
  if (!p || /[\u0000-\u001f]/.test(p)) return null;
  const slashed = p.replace(/\\/g, '/');
  if (slashed.startsWith('/') || /^[a-zA-Z]:/.test(slashed)) return null;
  const parts = slashed.split('/').filter((s) => s && s !== '.');
  if (!parts.length || parts.some((s) => s === '..')) return null;
  return parts.join('/');
}

function asText(bytes: Uint8Array): string {
  if (bytes.includes(0)) throw new SkillPackageError('notText');
  return new TextDecoder().decode(bytes);
}

const isSkillMd = (p: string): boolean => (p.split('/').pop() ?? '').toLowerCase() === 'skill.md';

/** The skill in a picked file (`.md`, `.skill` or `.zip`), checked; throws `SkillPackageError`. */
export async function readSkillPackage(fileName: string, bytes: Uint8Array, limits: SkillUploadLimits = SKILL_UPLOAD): Promise<SkillPackage> {
  const lower = fileName.toLowerCase();
  if (bytes.length > limits.packageMax) throw new SkillPackageError('tooBig');
  if (/\.(md|markdown)$/.test(lower)) {
    if (bytes.length > limits.skillMdMax) throw new SkillPackageError('tooBig');
    const text = asText(bytes);
    const { name, description } = checkSkillMd(text);
    return { name, description, files: [{ path: 'SKILL.md', bytes, executable: false }] };
  }
  if (!/\.(skill|zip)$/.test(lower)) throw new SkillPackageError('kind');
  let entries;
  try { entries = zipEntries(bytes); } catch (e) {
    if (e instanceof NotAZip) throw new SkillPackageError('notZip');
    throw e;
  }
  if (entries.length > limits.filesMax) throw new SkillPackageError('tooManyFiles');
  const listed: { path: string; entry: (typeof entries)[number] }[] = [];
  let declared = 0;
  for (const e of entries) {
    if (e.symlink) throw new SkillPackageError('symlink');
    const path = safeEntryPath(e.path);
    if (!path) throw new SkillPackageError('unsafePath');
    declared += e.size;
    listed.push({ path, entry: e });
  }
  if (declared > limits.unpackedMax) throw new SkillPackageError('tooBig');
  // SKILL.md at the root, or in the one top folder everything is in
  const atRoot = listed.filter((f) => !f.path.includes('/') && isSkillMd(f.path));
  let root = '';
  if (atRoot.length > 1) throw new SkillPackageError('manySkills');
  if (!atRoot.length) {
    const inTop = listed.filter((f) => f.path.split('/').length === 2 && isSkillMd(f.path));
    if (inTop.length > 1) throw new SkillPackageError('manySkills');
    if (!inTop.length) throw new SkillPackageError('noSkill');
    root = `${inTop[0]!.path.split('/')[0]}/`;
  }
  const files: SkillPackageFile[] = [];
  let unpacked = 0;
  let skill: { name: string; description: string } | null = null;
  const seen = new Set<string>();
  for (const f of listed) {
    // a file beside the skill's folder (a README next to it in the zip) is not part of the skill
    if (!f.path.startsWith(root)) continue;
    const rel = f.path.slice(root.length);
    const main = !rel.includes('/') && isSkillMd(rel);
    const path = main ? 'SKILL.md' : rel;
    // the same file twice (listed twice, or `a.txt` and `A.TXT`, one file on a Mac or Windows): refused, not one dropped
    if (seen.has(path.toLowerCase())) throw new SkillPackageError('unsafePath');
    seen.add(path.toLowerCase());
    if (main && f.entry.size > limits.skillMdMax) throw new SkillPackageError('tooBig');
    let data: Uint8Array;
    try { data = await f.entry.bytes(); } catch (e) {
      if (e instanceof NotAZip) throw new SkillPackageError('notZip');
      throw e;
    }
    unpacked += data.length;
    if (unpacked > limits.unpackedMax) throw new SkillPackageError('tooBig');
    if (main) skill = checkSkillMd(asText(data));
    files.push({ path, bytes: data, executable: f.entry.executable });
  }
  if (!skill) throw new SkillPackageError('noSkill');
  return { ...skill, files };
}
