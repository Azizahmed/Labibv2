/**
 * LABIB: `skills.install` — a skill the person uploads in the Marketplace (a SKILL.md, or a `.skill` package with its
 * scripts and references), or one agent's skill folder copied whole to another, into each agent named: its folder in
 * `<workspace>/.claude/skills/<name>/`, where the wizard's and the editor's skills (`skills.save`) live, so it is listed,
 * given and taken back like them. The bytes come in the call itself (over the end-to-end channel from a remote window),
 * never as a path on the sender's disk.
 *
 * Nothing the window checked is trusted: the package is read again here (`@labib/ui/skillPackage`: frontmatter, sizes,
 * no `..`, no absolute path, no symbolic link), each file is written under a fresh folder that is checked to stay inside
 * the agent's own, and only then moved into place, so a refused or failed install leaves nothing behind. A skill of
 * that name already there is refused with `conflict` unless the person said to replace it. Nothing of the file's
 * contents reaches the log.
 */
import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { SKILL_UPLOAD, type Bot, type MethodParams, type Skill } from '@appubot/protocol';
import { readSkillPackage, SkillPackageError, type SkillPackage, type SkillPackageFile } from '@labib/ui/skillPackage';
import type { CoreCtx } from '../context';
import { RpcError, notFound } from '../util';
import { skillSlug } from './skills';

const skillsDir = (bot: Bot): string => join(bot.workspace, '.claude', 'skills');

/** `p` is strictly inside `root` */
const inside = (root: string, p: string): boolean => {
  const r = relative(root, p);
  return r !== '' && r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r);
};

/** The agent's skills folder, made if missing, refused when it leads out of the agent's own folder (a link an agent made). */
function ownSkillsDir(bot: Bot): string {
  const dir = skillsDir(bot);
  mkdirSync(dir, { recursive: true });
  const ws = realpathSync(bot.workspace);
  const real = realpathSync(dir);
  if (!inside(ws, real)) throw new RpcError('forbidden', `${bot.name}'s skills folder leads outside its own folder`);
  return real;
}

/** One agent's skill folder, read whole (as a package): no link followed, held to the upload's limits. */
function readSkillFolder(bot: Bot, name: string): SkillPackage {
  const slug = skillSlug(name);
  const root = join(skillsDir(bot), slug);
  if (!existsSync(join(root, 'SKILL.md'))) throw notFound('Skill', name);
  const files: SkillPackageFile[] = [];
  let total = 0;
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const p = join(dir, entry);
      const st = lstatSync(p);
      if (st.isSymbolicLink()) throw new RpcError('invalid_params', 'skill:symlink');
      if (st.isDirectory()) { walk(p); continue; }
      if (!st.isFile()) continue;
      total += st.size;
      if (files.length >= SKILL_UPLOAD.filesMax) throw new RpcError('invalid_params', 'skill:tooManyFiles');
      if (total > SKILL_UPLOAD.unpackedMax) throw new RpcError('invalid_params', 'skill:tooBig');
      files.push({ path: relative(root, p).split(sep).join('/'), bytes: readFileSync(p), executable: (st.mode & 0o111) !== 0 });
    }
  };
  walk(root);
  return { name: slug, description: '', files };
}

/** Writes a package into a fresh folder beside the skills (same disk), checked path by path; returns that folder. */
function stage(bot: Bot, pkg: SkillPackage, agentOwn: ((p: string) => void) | undefined): string {
  const base = join(bot.workspace, '.claude');
  const tmp = join(base, `.skill-incoming-${randomBytes(6).toString('hex')}`);
  mkdirSync(tmp, { recursive: false });
  agentOwn?.(tmp);
  try {
    for (const f of pkg.files) {
      const dest = resolve(tmp, ...f.path.split('/'));
      // the package was read safely already; this is the last word, on the real path
      if (!inside(tmp, dest)) throw new RpcError('invalid_params', 'skill:unsafePath');
      const parent = dirname(dest);
      if (parent !== tmp) {
        mkdirSync(parent, { recursive: true });
        for (let d = parent; d !== tmp && inside(tmp, d); d = dirname(d)) agentOwn?.(d);
      }
      writeFileSync(dest, f.bytes, { flag: 'wx', mode: f.executable ? 0o755 : 0o644 });
      agentOwn?.(dest);
    }
  } catch (e) {
    rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
  return tmp;
}

/** `skills.install`: the skill into each agent named; refused whole (nothing written) on any problem found before writing. */
export async function installSkill(ctx: CoreCtx, p: MethodParams<'skills.install'>): Promise<Skill[]> {
  if (!!p.package === !!p.from) throw new RpcError('invalid_params', 'Give either a package or a skill to copy');
  const bots = [...new Set(p.botIds)].map((id) => ctx.s.bots.require(id));
  let pkg: SkillPackage;
  if (p.package) {
    const bytes = Buffer.from(p.package.data, 'base64');
    try {
      pkg = await readSkillPackage(p.package.fileName, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    } catch (e) {
      if (e instanceof SkillPackageError) throw new RpcError('invalid_params', e.message);
      throw e;
    }
  } else {
    pkg = readSkillFolder(ctx.s.bots.require(p.from!.botId), p.from!.name);
  }
  const name = skillSlug(pkg.name);
  // the agent it is copied from keeps its own
  const targets = p.from ? bots.filter((b) => b.id !== p.from!.botId) : bots;
  const dirs = new Map(targets.map((b) => [b.id, ownSkillsDir(b)]));
  const taken = targets.filter((b) => existsSync(join(dirs.get(b.id)!, name)));
  if (taken.length && !p.replace) {
    throw new RpcError('conflict', `skill:exists ${name} is already a skill of ${taken.map((b) => b.name).join(', ')}`, { name, botIds: taken.map((b) => b.id) });
  }
  const out: Skill[] = [];
  for (const bot of targets) {
    const tmp = stage(bot, pkg, ctx.deps.agentOwn);
    const final = join(dirs.get(bot.id)!, name);
    try {
      rmSync(final, { recursive: true, force: true });
      renameSync(tmp, final);
    } catch (e) {
      rmSync(tmp, { recursive: true, force: true });
      throw e;
    }
    const skill = ctx.s.skills.get(bot.id, name);
    ctx.bus.emit('skill.updated', skill);
    out.push(skill);
  }
  ctx.log.info(`skill ${name} installed for ${targets.length} agent(s) (${pkg.files.length} file(s))`);
  return out;
}
