/**
 * Labib's design skills (owner feedback 2026-12-21 #6): five skills every agent has by default and follows for the
 * pages, apps, decks, spreadsheets and Word documents it makes, unless the user names another skill or style. Their text is
 * in ../skills/<name>/SKILL.md (adapted from Anthropic's skills, Impeccable and PPT Master: ../skills/NOTICE), carried
 * here through designSkillsText.ts, which scripts/make-design-skills.ts writes from them.
 *
 * apps/desktop's bots.ts puts them in each agent's skills folder whenever it writes the agent's instructions
 * (`installDesignSkills`), and the instructions name them (`DESIGN_SKILLS_INSTRUCTION`). A record beside them says
 * which ones Labib put there and what it wrote, so a skill the person deleted stays deleted, one they changed stays
 * theirs, and one of their own with the same name is never touched; an unchanged one follows Labib's newer text.
 */
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import { DESIGN_SKILL_TEXTS } from './designSkillsText';

export interface DesignSkill { name: string; text: string }

/** a file the person saved on Windows may have CRLF: compared as the same text */
const lf = (s: string): string => s.replace(/\r\n/g, '\n');

export const DESIGN_SKILLS: readonly DesignSkill[] = DESIGN_SKILL_TEXTS;

/** what the agent's instructions say of them (in their Skills section) */
export const DESIGN_SKILLS_INSTRUCTION =
  "Labib's design skills are there too: `labib-page-design` (any web page, `show_page` included), `labib-app-design` (an app in Jadawel), `labib-deck-design` (PowerPoint), `labib-sheet-design` (Excel) and `labib-word-design` (Word). Before you make or change one of those, read the skill that fits and follow it. They are the default: when the user names another skill, a template or a style, theirs wins.";

/** the record, in the skills folder: each skill Labib put there, with the hash of what it wrote */
export const DESIGN_SKILLS_RECORD = '.labib-design-skills.json';

const hash = (s: string): string => createHash('sha256').update(lf(s)).digest('hex');

function readRecord(path: string): Record<string, string> {
  try {
    const r = JSON.parse(readFileSync(path, 'utf8')) as unknown;
    if (!r || typeof r !== 'object' || Array.isArray(r)) return {};
    return Object.fromEntries(Object.entries(r).filter((e): e is [string, string] => typeof e[1] === 'string'));
  } catch { return {}; }
}

function writeAtomic(path: string, text: string): void {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

/** the design skills in this skills folder that are still as Labib wrote them */
export function builtInDesignSkillNames(skillsDir: string): Set<string> {
  const record = readRecord(join(skillsDir, DESIGN_SKILLS_RECORD));
  const out = new Set<string>();
  for (const [name, want] of Object.entries(record)) {
    try { if (hash(readFileSync(join(skillsDir, name, 'SKILL.md'), 'utf8')) === want) out.add(name); } catch { /* deleted */ }
  }
  return out;
}

/**
 * Whether a file of this skills folder (its path inside it, `/`-separated) is Labib's own: a design skill as Labib wrote
 * it, or the record. A share or a transfer leaves those out, since every Labib puts its own in place; one the person
 * changed is theirs and goes with the agent.
 */
export function builtInSkillFile(skillsDir: string): (rel: string) => boolean {
  const names = builtInDesignSkillNames(skillsDir);
  return (rel) => rel === DESIGN_SKILLS_RECORD || names.has(rel.split('/')[0]!);
}

/** `p` is strictly inside `root` */
const inside = (root: string, p: string): boolean => {
  const r = relative(root, p);
  return r !== '' && r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r);
};

const isLink = (p: string): boolean => { try { return lstatSync(p).isSymbolicLink(); } catch { return false; } };

/**
 * Put Labib's design skills in an agent's skills folder (`<workspace>/.claude/skills`). For each skill:
 *  - not there and never put there: written;
 *  - put there before, then deleted: left deleted;
 *  - there as Labib wrote it: brought up to date;
 *  - changed by the person since, or theirs from the start: left alone.
 * `within`: the agent's own folder. Nothing is written when the skills folder leads out of it, and a skill's folder
 * that is a link is left alone (an agent can make links in its folder; Labib never writes through one, as
 * `skills.install` doesn't). Returns the skills it wrote.
 */
export function installDesignSkills(skillsDir: string, o: { within?: string; skills?: readonly DesignSkill[] } = {}): string[] {
  const skills = o.skills ?? DESIGN_SKILLS;
  mkdirSync(skillsDir, { recursive: true });
  if (o.within && !inside(realpathSync(o.within), realpathSync(skillsDir))) return [];
  const recordPath = join(skillsDir, DESIGN_SKILLS_RECORD);
  const record = readRecord(recordPath);
  const next = { ...record };
  const written: string[] = [];
  for (const s of skills) {
    const dir = join(skillsDir, s.name);
    const file = join(dir, 'SKILL.md');
    if (isLink(dir) || isLink(file)) continue;
    const want = hash(s.text);
    if (!existsSync(file)) {
      if (record[s.name]) continue; // the person deleted it
      mkdirSync(dir, { recursive: true });
      writeAtomic(file, s.text);
      next[s.name] = want;
      written.push(s.name);
      continue;
    }
    const have = hash(readFileSync(file, 'utf8'));
    if (have === want) { next[s.name] = want; continue; } // as it should be (perhaps from before the record)
    if (record[s.name] !== have) continue; // the person's own, or changed by them
    writeAtomic(file, s.text);
    next[s.name] = want;
    written.push(s.name);
  }
  if (JSON.stringify(next) !== JSON.stringify(record)) writeAtomic(recordPath, `${JSON.stringify(next, null, 2)}\n`);
  return written;
}
