/**
 * Labib's design skills (owner feedback 2026-12-21 #6): every agent gets them, they say they are the default unless the
 * user names another skill, the bundled text is the SKILL.md files', and the person's own changes are never undone.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DESIGN_SKILLS, DESIGN_SKILLS_INSTRUCTION, DESIGN_SKILLS_RECORD, builtInSkillFile, installDesignSkills } from '../src/designSkills';
import { DESIGN_SKILL_NAMES, designSkillsSource } from '../scripts/designSkillsSource';

const SKILLS = join(__dirname, '..', 'skills');
const front = (text: string) => /^---\nname: ([a-z0-9-]+)\ndescription: "([^"\n]+)"\n---\n/.exec(text);

describe('the design skills', () => {
  it('carry the SKILL.md files as they are (run `pnpm --filter @labib/doc-output design-skills` after editing one)', () => {
    expect(readFileSync(join(__dirname, '..', 'src', 'designSkillsText.ts'), 'utf8').replace(/\r\n/g, '\n')).toBe(designSkillsSource());
    expect(DESIGN_SKILLS.map((s) => s.name)).toEqual([...DESIGN_SKILL_NAMES]);
  });

  it('each have a name matching its folder, a description saying it is the default unless the user names another, and credit', () => {
    for (const s of DESIGN_SKILLS) {
      const m = front(s.text);
      expect(m?.[1], s.name).toBe(s.name);
      expect(m?.[2], s.name).toMatch(/^Labib's default for /);
      expect(m?.[2], s.name).toMatch(/unless the user names another skill or style\.$/);
      expect(s.text, s.name).toMatch(/\nAdapted for Labib from .+ See NOTICE\.\n$/);
      expect(s.text, s.name).not.toContain('\r');
    }
  });

  it('cover Arabic right to left, and write Arabic without tanween', () => {
    for (const s of DESIGN_SKILLS) {
      expect(s.text, s.name).toMatch(/right to left/i);
      expect(s.text, s.name).toMatch(/no tanween/);
      expect(s.text, s.name).not.toMatch(/[\u064B-\u064D]/); // no tanween marks in the Arabic examples either
    }
  });

  it('are credited in NOTICE, with the Apache licence beside it', () => {
    const notice = readFileSync(join(SKILLS, 'NOTICE'), 'utf8');
    for (const name of DESIGN_SKILL_NAMES) expect(notice).toContain(name);
    for (const source of ['anthropics/skills', 'pbakaus/impeccable', 'hugohe3/ppt-master', 'Copyright (c) 2025-2026 Hugo He']) expect(notice).toContain(source);
    expect(readFileSync(join(SKILLS, 'LICENSE-APACHE-2.0.txt'), 'utf8')).toMatch(/Apache License\s+Version 2\.0/);
  });

  it('are named in the instructions as the default, the user’s choice winning, in one English line', () => {
    for (const name of DESIGN_SKILL_NAMES) expect(DESIGN_SKILLS_INSTRUCTION).toContain(`\`${name}\``);
    expect(DESIGN_SKILLS_INSTRUCTION).toMatch(/when the user names another skill, a template or a style, theirs wins/);
    expect(DESIGN_SKILLS_INSTRUCTION).not.toContain('\n');
    expect(DESIGN_SKILLS_INSTRUCTION).not.toMatch(/[\u0600-\u06FF]/);
  });
});

describe('installDesignSkills', () => {
  const dirs: string[] = [];
  const fresh = () => { const d = mkdtempSync(join(tmpdir(), 'labib-skills-')); dirs.push(d); return d; };
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const one = (text: string) => [{ name: 'labib-page-design', text }];
  const skillFile = (d: string) => join(d, 'labib-page-design', 'SKILL.md');

  it('puts every skill in an empty folder, once', () => {
    const d = fresh();
    expect(installDesignSkills(d)).toEqual([...DESIGN_SKILL_NAMES]);
    for (const s of DESIGN_SKILLS) expect(readFileSync(join(d, s.name, 'SKILL.md'), 'utf8')).toBe(s.text);
    expect(Object.keys(JSON.parse(readFileSync(join(d, DESIGN_SKILLS_RECORD), 'utf8')))).toEqual([...DESIGN_SKILL_NAMES]);
    expect(installDesignSkills(d)).toEqual([]);
  });

  it('brings a skill Labib wrote up to date', () => {
    const d = fresh();
    installDesignSkills(d, { skills: one('v1\n') });
    expect(installDesignSkills(d, { skills: one('v2\n') })).toEqual(['labib-page-design']);
    expect(readFileSync(skillFile(d), 'utf8')).toBe('v2\n');
  });

  it('leaves a skill the person changed as they left it', () => {
    const d = fresh();
    installDesignSkills(d, { skills: one('v1\n') });
    writeFileSync(skillFile(d), 'mine\n');
    expect(installDesignSkills(d, { skills: one('v2\n') })).toEqual([]);
    expect(readFileSync(skillFile(d), 'utf8')).toBe('mine\n');
  });

  it('does not bring back a skill the person deleted', () => {
    const d = fresh();
    installDesignSkills(d, { skills: one('v1\n') });
    rmSync(join(d, 'labib-page-design'), { recursive: true });
    expect(installDesignSkills(d, { skills: one('v2\n') })).toEqual([]);
    expect(existsSync(skillFile(d))).toBe(false);
  });

  it('never touches the person’s own skill of the same name', () => {
    const d = fresh();
    installDesignSkills(d, { skills: [] });
    writeFileSync(join(d, DESIGN_SKILLS_RECORD), '{}');
    const own = join(d, 'labib-page-design');
    rmSync(own, { recursive: true, force: true });
    mkdirSync(own, { recursive: true });
    writeFileSync(skillFile(d), 'their own\n');
    expect(installDesignSkills(d, { skills: one('ours\n') })).toEqual([]);
    expect(readFileSync(skillFile(d), 'utf8')).toBe('their own\n');
  });

  it('takes a skill saved again with CRLF as unchanged, and starts over from a broken record', () => {
    const d = fresh();
    installDesignSkills(d, { skills: one('a\nb\n') });
    writeFileSync(skillFile(d), 'a\r\nb\r\n');
    expect(installDesignSkills(d, { skills: one('a\nb2\n') })).toEqual(['labib-page-design']);
    writeFileSync(join(d, DESIGN_SKILLS_RECORD), 'not json');
    rmSync(join(d, 'labib-page-design'), { recursive: true });
    expect(installDesignSkills(d, { skills: one('a\nb2\n') })).toEqual(['labib-page-design']);
  });

  it('marks Labib’s unchanged copies and the record as Labib’s own, so a share or a transfer leaves them behind, and a changed one as the person’s', () => {
    const d = fresh();
    installDesignSkills(d);
    writeFileSync(join(d, 'labib-deck-design', 'SKILL.md'), 'my own deck rules\n');
    const builtIn = builtInSkillFile(d);
    expect(builtIn(DESIGN_SKILLS_RECORD)).toBe(true);
    expect(builtIn('labib-page-design/SKILL.md')).toBe(true);
    expect(builtIn('labib-deck-design/SKILL.md')).toBe(false);
    expect(builtIn('file-invoices/SKILL.md')).toBe(false);
  });

  it('writes nothing through a skills folder that leads out of the agent’s folder, or through a skill folder that is a link', () => {
    const agent = fresh();
    const elsewhere = fresh();
    const skills = join(agent, '.claude', 'skills');
    mkdirSync(join(agent, '.claude'), { recursive: true });
    let linked = true;
    try { symlinkSync(elsewhere, skills, 'junction'); } catch { linked = false; }
    if (linked) {
      expect(installDesignSkills(skills, { within: agent })).toEqual([]);
      expect(readdirSync(elsewhere)).toEqual([]);
      rmSync(skills, { force: true, recursive: false });
    }
    mkdirSync(skills, { recursive: true });
    const out = fresh();
    try { symlinkSync(out, join(skills, 'labib-page-design'), 'junction'); } catch { return; }
    expect(installDesignSkills(skills, { within: agent })).not.toContain('labib-page-design');
    expect(readdirSync(out)).toEqual([]);
  });
});
