/**
 * What the wizard reads from files the person picks, all in the window (nothing is sent until the wizard's last step):
 *  - instructions: one text file (.md, .markdown, .txt);
 *  - skills: text files (each one a skill: a SKILL.md, or any Markdown playbook), a skill folder (picked as a folder),
 *    or a .zip of one or more skill folders. In a folder or a zip, each SKILL.md is a skill, named by its frontmatter's
 *    `name`, else by its folder. A skill here is its SKILL.md alone (`skills.save` writes that one file), so any other
 *    file beside it is counted (`leftOut`) and the person is told it is not kept.
 */
import { SKILL_DESCRIPTION_MAX, suggestSkillName, type SkillDraft } from './model';
import { NotAZip, zipEntries } from './zip';

/** a text file read whole: an instructions file or a skill */
export const TEXT_FILE_MAX = 512 * 1024;
/** a zip read whole */
export const ZIP_FILE_MAX = 20 * 1024 * 1024;
export const TEXT_ACCEPT = '.md,.markdown,.txt,text/markdown,text/plain';
export const SKILL_ACCEPT = '.md,.markdown,.txt,.zip,text/markdown,text/plain,application/zip';

/** A picked file, as the wizard reads it: its path (a folder's files carry theirs, `webkitRelativePath`). */
export interface PickedFile {
  path: string;
  size: number;
  bytes(): Promise<Uint8Array>;
}

/** A picked browser `File` as a `PickedFile`. */
export const pickedFile = (f: File): PickedFile => ({
  path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name,
  size: f.size,
  bytes: async () => new Uint8Array(await f.arrayBuffer()),
});

export type UploadReason = 'tooBig' | 'notText' | 'empty' | 'noSkill' | 'notZip' | 'kind';
export interface UploadProblem { file: string; reason: UploadReason }

export type ReadSkill = Omit<SkillDraft, 'key' | 'origin'>;

const baseName = (p: string): string => p.split('/').filter(Boolean).pop() ?? p;
const dirOf = (p: string): string => p.split('/').slice(0, -1).join('/');
const isText = (p: string): boolean => /\.(md|markdown|txt)$/i.test(p);
const isZip = (p: string): boolean => /\.zip$/i.test(p);
const isSkillMd = (p: string): boolean => baseName(p).toLowerCase() === 'skill.md';

/** A SKILL.md's frontmatter (name, description) and its text (the same reading as the computer's `parseSkillMd`). */
export function parseSkillMd(raw: string): { name?: string; description: string; body: string } {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
  if (!m) return { description: '', body: raw.replace(/^﻿/, '') };
  const fm: Record<string, string> = {};
  for (const line of m[1]!.split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    let v = kv[2]!.trim();
    if (v.startsWith('"') && v.endsWith('"')) { try { v = JSON.parse(v) as string; } catch { v = v.slice(1, -1); } }
    else if (v.startsWith("'") && v.endsWith("'")) v = v.slice(1, -1).replace(/''/g, "'");
    fm[kv[1]!] = v;
  }
  return { ...(fm.name ? { name: fm.name } : {}), description: fm.description ?? '', body: m[2] ?? '' };
}

class Unreadable extends Error {
  constructor(readonly reason: UploadReason) { super(reason); }
}

/** Bytes as text, refusing what isn't (a NUL byte: an image or a document renamed .md). */
function asText(bytes: Uint8Array): string {
  if (bytes.includes(0)) throw new Unreadable('notText');
  return new TextDecoder().decode(bytes).replace(/^﻿/, '').replace(/\r\n/g, '\n');
}

async function readText(f: PickedFile): Promise<string> {
  if (f.size > TEXT_FILE_MAX) throw new Unreadable('tooBig');
  return asText(await f.bytes());
}

/** An instructions file's text, or the reason it can't be used. */
export async function readInstructionsFile(f: PickedFile): Promise<{ text: string } | { problem: UploadProblem }> {
  const file = baseName(f.path);
  if (!isText(f.path)) return { problem: { file, reason: 'kind' } };
  try {
    const text = await readText(f);
    return text.trim() ? { text } : { problem: { file, reason: 'empty' } };
  } catch (e) {
    return { problem: { file, reason: e instanceof Unreadable ? e.reason : 'notText' } };
  }
}

/** One skill from a file's text: its name from the frontmatter, else from `nameFrom` (its folder or file), else its title. */
export function skillFromText(raw: string, nameFrom: string, fileName: string, leftOut = 0): ReadSkill {
  const p = parseSkillMd(raw);
  const heading = /^#{1,3}\s+(.+)$/m.exec(p.body)?.[1] ?? '';
  const name = suggestSkillName(p.name ?? '') || suggestSkillName(nameFrom) || suggestSkillName(heading);
  return {
    name, description: p.description.replace(/\s+/g, ' ').trim().slice(0, SKILL_DESCRIPTION_MAX), body: p.body.trim(), fileName,
    ...(leftOut ? { leftOut } : {}),
  };
}

/**
 * The skills in a set of files that came together (a folder, or a zip's insides): each SKILL.md is one, named by its
 * folder; the other files under a skill's folder are counted. None: `noSkill`.
 */
async function skillsInTree(files: readonly PickedFile[], label: string, out: ReadSkill[], problems: UploadProblem[]): Promise<void> {
  const mds = files.filter((f) => isSkillMd(f.path));
  if (!mds.length) { problems.push({ file: label, reason: 'noSkill' }); return; }
  // the deepest folders first, so a file counts for its nearest skill only
  const dirs = mds.map((f) => dirOf(f.path)).sort((a, b) => b.length - a.length);
  const owner = (p: string): string | undefined => dirs.find((d) => !d || p.startsWith(`${d}/`));
  for (const md of mds) {
    const dir = dirOf(md.path);
    const leftOut = files.filter((f) => f !== md && owner(f.path) === dir).length;
    try {
      const text = await readText(md);
      if (!text.trim()) { problems.push({ file: md.path, reason: 'empty' }); continue; }
      out.push(skillFromText(text, baseName(dir) || label, md.path, leftOut));
    } catch (e) {
      problems.push({ file: md.path, reason: e instanceof Unreadable ? e.reason : 'notText' });
    }
  }
}

/** Everything picked at once, as skills, with what couldn't be read and why. */
export async function readSkillUploads(picked: readonly PickedFile[]): Promise<{ skills: ReadSkill[]; problems: UploadProblem[] }> {
  const skills: ReadSkill[] = [];
  const problems: UploadProblem[] = [];
  // a folder's files carry its name as the first part of their path
  const folders = new Map<string, PickedFile[]>();
  for (const f of picked) {
    if (f.path.includes('/')) {
      const top = f.path.split('/')[0]!;
      folders.set(top, [...(folders.get(top) ?? []), f]);
      continue;
    }
    if (isZip(f.path)) {
      if (f.size > ZIP_FILE_MAX) { problems.push({ file: f.path, reason: 'tooBig' }); continue; }
      let entries;
      try { entries = zipEntries(await f.bytes()); } catch (e) {
        problems.push({ file: f.path, reason: e instanceof NotAZip ? 'notZip' : 'notText' });
        continue;
      }
      const inside = entries.map((e) => ({ path: e.path, size: e.size, bytes: () => e.bytes() }));
      // a zip of a single SKILL.md at its root is named after the zip
      await skillsInTree(inside, f.path.replace(/\.zip$/i, ''), skills, problems);
      continue;
    }
    if (!isText(f.path)) { problems.push({ file: f.path, reason: 'kind' }); continue; }
    try {
      const text = await readText(f);
      if (!text.trim()) { problems.push({ file: f.path, reason: 'empty' }); continue; }
      skills.push(skillFromText(text, isSkillMd(f.path) ? '' : f.path, f.path));
    } catch (e) {
      problems.push({ file: f.path, reason: e instanceof Unreadable ? e.reason : 'notText' });
    }
  }
  for (const [top, files] of folders) await skillsInTree(files, top, skills, problems);
  return { skills, problems };
}
