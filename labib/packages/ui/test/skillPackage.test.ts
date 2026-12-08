import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { SKILL_UPLOAD } from '@appubot/protocol';
import { checkSkillMd, readSkillPackage, safeEntryPath, skillPackageReason, SkillPackageError, type SkillPackageReason, type SkillUploadLimits } from '../src/botWizard/skillPackage';
import { readSkillUploads } from '../src/botWizard/files';

const enc = new TextEncoder();
const dec = new TextDecoder();

interface Entry { path: string; data: string | Uint8Array; deflate?: boolean; mode?: number; size?: number }

/** A .zip built here (a Unix one: made-by 3, each entry's mode in its external attributes). `size` lies about its size. */
export function makeZip(entries: Entry[]): Uint8Array {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.path);
    const raw = typeof e.data === 'string' ? enc.encode(e.data) : e.data;
    const data = e.deflate ? new Uint8Array(deflateRawSync(raw)) : raw;
    const size = e.size ?? raw.length;
    const local = new Uint8Array(30 + name.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(8, e.deflate ? 8 : 0, true);
    lv.setUint32(18, data.length, true); lv.setUint32(22, size, true); lv.setUint16(26, name.length, true);
    local.set(name, 30); local.set(data, 30 + name.length);
    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, (3 << 8) | 20, true); cv.setUint16(10, e.deflate ? 8 : 0, true);
    cv.setUint32(20, data.length, true); cv.setUint32(24, size, true); cv.setUint16(28, name.length, true);
    cv.setUint32(38, ((e.mode ?? 0o100644) << 16) >>> 0, true); cv.setUint32(42, offset, true);
    central.set(name, 46);
    locals.push(local); centrals.push(central); offset += local.length;
  }
  const dirSize = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true);
  ev.setUint32(12, dirSize, true); ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + dirSize + 22);
  let at = 0;
  for (const part of [...locals, ...centrals, end]) { out.set(part, at); at += part.length; }
  return out;
}

const SKILL = '---\nname: Tidy Downloads\ndescription: Sorts the Downloads folder by kind.\n---\n\n# Tidy\n\nRun scripts/tidy.sh.\n';

async function refused(name: string, bytes: Uint8Array, limits: SkillUploadLimits = SKILL_UPLOAD): Promise<SkillPackageReason | 'accepted'> {
  try { await readSkillPackage(name, bytes, limits); return 'accepted'; } catch (e) {
    if (e instanceof SkillPackageError) return e.reason;
    throw e;
  }
}

describe('a SKILL.md upload', () => {
  it('is installed as the skill named by its frontmatter, the file kept as it is', async () => {
    const pkg = await readSkillPackage('tidy.md', enc.encode(SKILL));
    expect(pkg.name).toBe('tidy-downloads');
    expect(pkg.description).toBe('Sorts the Downloads folder by kind.');
    expect(pkg.files.map((f) => f.path)).toEqual(['SKILL.md']);
    expect(dec.decode(pkg.files[0]!.bytes)).toBe(SKILL);
  });

  it('needs frontmatter, a name and a description', async () => {
    expect(await refused('a.md', enc.encode('# Just a heading\n\nSteps.\n'))).toBe('noFrontmatter');
    expect(await refused('a.md', enc.encode('---\ndescription: Does it.\n---\nSteps.\n'))).toBe('noName');
    expect(await refused('a.md', enc.encode('---\nname: tidy\n---\nSteps.\n'))).toBe('noDescription');
    expect(await refused('a.md', enc.encode('---\nname: tidy\ndescription: "  "\n---\nSteps.\n'))).toBe('noDescription');
    // a name with no English letter or digit can't be a folder's name
    expect(await refused('a.md', enc.encode('---\nname: مهارة\ndescription: ترتيب\n---\nخطوات\n'))).toBe('badName');
    expect(() => checkSkillMd('---\nname: ok-name\ndescription: x\n---')).not.toThrow();
  });

  it('refuses what is not text, too big, or another kind of file', async () => {
    expect(await refused('a.md', new Uint8Array([45, 45, 45, 0, 1]))).toBe('notText');
    expect(await refused('a.md', enc.encode(SKILL), { ...SKILL_UPLOAD, skillMdMax: 10 })).toBe('tooBig');
    expect(await refused('a.pdf', enc.encode(SKILL))).toBe('kind');
    expect(await refused('a.skill', enc.encode(SKILL), { ...SKILL_UPLOAD, packageMax: 10 })).toBe('tooBig');
  });
});

describe('a .skill package', () => {
  it('takes SKILL.md at the root with its other files, scripts keeping their execute bit', async () => {
    const zip = makeZip([
      { path: 'SKILL.md', data: SKILL, deflate: true },
      { path: 'scripts/tidy.sh', data: '#!/bin/sh\necho tidy\n', mode: 0o100755 },
      { path: 'references/kinds.md', data: 'pdf, docx', deflate: true },
    ]);
    const pkg = await readSkillPackage('tidy.skill', zip);
    expect(pkg.name).toBe('tidy-downloads');
    expect(pkg.files.map((f) => [f.path, f.executable])).toEqual([['SKILL.md', false], ['scripts/tidy.sh', true], ['references/kinds.md', false]]);
    expect(dec.decode(pkg.files[2]!.bytes)).toBe('pdf, docx');
  });

  it('takes SKILL.md in one top folder (as a zipped folder), and a .zip too', async () => {
    const zip = makeZip([{ path: 'tidy/SKILL.md', data: SKILL }, { path: 'tidy/notes.txt', data: 'n' }, { path: 'README.md', data: 'beside it' }]);
    const pkg = await readSkillPackage('Tidy.zip', zip);
    expect(pkg.files.map((f) => f.path)).toEqual(['SKILL.md', 'notes.txt']);
  });

  it('refuses a path that leaves the skill folder: .., an absolute path, a drive letter', async () => {
    for (const bad of ['../evil.sh', 'scripts/../../evil.sh', '/etc/passwd', '\\windows\\evil', 'C:/evil.txt', 'a\u0000b']) {
      expect(await refused('x.skill', makeZip([{ path: 'SKILL.md', data: SKILL }, { path: bad, data: 'x' }])), bad).toBe('unsafePath');
    }
    expect(safeEntryPath('./a//b.txt')).toBe('a/b.txt');
    expect(safeEntryPath('a/../b')).toBeNull();
  });

  it('refuses a symbolic link', async () => {
    const zip = makeZip([{ path: 'SKILL.md', data: SKILL }, { path: 'secrets', data: '/home/sara/.ssh/id_rsa', mode: 0o120777 }]);
    expect(await refused('x.skill', zip)).toBe('symlink');
  });

  it('refuses the same file twice', async () => {
    expect(await refused('x.skill', makeZip([{ path: 'SKILL.md', data: SKILL }, { path: 'a.txt', data: '1' }, { path: 'A.TXT', data: '2' }]))).toBe('unsafePath');
  });

  it('refuses a zip bomb: too big declared, or bigger than it says once unpacked', async () => {
    expect(await refused('x.skill', makeZip([{ path: 'SKILL.md', data: SKILL }, { path: 'big.bin', data: 'x', size: SKILL_UPLOAD.unpackedMax + 1 }]))).toBe('tooBig');
    const bomb = makeZip([{ path: 'SKILL.md', data: SKILL }, { path: 'bomb.txt', data: 'a'.repeat(1_000_000), deflate: true, size: 10 }]);
    expect(await refused('x.skill', bomb)).toBe('notZip');
    expect(await refused('x.skill', makeZip([{ path: 'SKILL.md', data: SKILL }, { path: 'a', data: '1' }, { path: 'b', data: '2' }]), { ...SKILL_UPLOAD, filesMax: 2 })).toBe('tooManyFiles');
  });

  it('needs exactly one skill, with valid frontmatter', async () => {
    expect(await refused('x.skill', makeZip([{ path: 'notes.txt', data: 'n' }]))).toBe('noSkill');
    expect(await refused('x.skill', makeZip([{ path: 'a/SKILL.md', data: SKILL }, { path: 'b/SKILL.md', data: SKILL }]))).toBe('manySkills');
    expect(await refused('x.skill', makeZip([{ path: 'SKILL.md', data: '# no frontmatter' }]))).toBe('noFrontmatter');
    expect(await refused('x.skill', enc.encode('not a zip at all'))).toBe('notZip');
  });

  it('carries its reason through the computer’s refusal', () => {
    expect(skillPackageReason('skill:symlink')).toBe('symlink');
    expect(skillPackageReason('Invalid params: skill:noName')).toBe('noName');
    expect(skillPackageReason('skill:whatever')).toBeNull();
    expect(skillPackageReason(undefined)).toBeNull();
  });
});

describe('the wizard reads a .skill like a .zip', () => {
  it('finds the skill inside', async () => {
    const zip = makeZip([{ path: 'SKILL.md', data: SKILL }]);
    const r = await readSkillUploads([{ path: 'tidy.skill', size: zip.length, bytes: async () => zip }]);
    expect(r.problems).toEqual([]);
    expect(r.skills.map((k) => k.name)).toEqual(['tidy-downloads']);
  });
});
