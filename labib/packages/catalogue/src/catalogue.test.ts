import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadCatalogue, titleOf, descriptionOf } from './catalogue';
import { CatalogueFormatError } from './errors';
import { checkFace, isPortrait, DEFAULT_FACE, parseFaceLine, writeFaceLine, FaceLineError } from './face';
import { parseEntry, parseIndex } from './parse';
import { BUILTIN_DIR, loadCatalogueFromDir, readCatalogueFiles } from './node';
import { composeSoul, sectionsIn } from './soul';
import { planStarter, planTeam } from './mapping';
import { looksSecret, sha256Hex } from './text';
import { LANGS, isSkill, isStarter, isTeam } from './types';

const catalogue = loadCatalogueFromDir();

/** every .md under skills/, starters/ and teams/ of the data folder */
function dataFiles(): string[] {
  return ['skills', 'starters', 'teams'].flatMap((d) => readdirSync(join(BUILTIN_DIR, d)).filter((f) => f.endsWith('.md')).sort().map((f) => `${d}/${f}`));
}

const entryHead = (kind: string, extra = '') => `@@@ labib-catalogue-entry 1\nkind: ${kind}\nid: x\nversion: 1\n${extra}languages: en\n\n`;

describe('the data', () => {
  it('has 95 entry files, all listed by the index, and every one parses', () => {
    const files = dataFiles();
    expect(files).toHaveLength(95);
    const index = parseIndex(readFileSync(join(BUILTIN_DIR, 'index.md'), 'utf8'));
    expect([...index.entries].sort()).toEqual(files);
    for (const f of files) {
      expect(() => parseEntry(readFileSync(join(BUILTIN_DIR, f), 'utf8')), f).not.toThrow();
    }
  });

  it('is 56 skills, 24 starters and 15 teams', () => {
    expect([catalogue.skills.length, catalogue.starters.length, catalogue.teams.length]).toEqual([56, 24, 15]);
    expect(catalogue.entries).toHaveLength(95);
  });

  it('has unique ids, and a file is named after its id', () => {
    const ids = catalogue.entries.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    catalogue.entries.forEach((e, i) => expect(catalogue.index.entries[i]!.endsWith(`/${e.id}.md`), e.id).toBe(true));
  });

  it('only names skills it has', () => {
    const skills = new Set(catalogue.skills.map((s) => s.id));
    for (const e of catalogue.entries) {
      const plans = isTeam(e) ? e.body.team.agents : isStarter(e) ? [e.body.starter.agent] : [];
      for (const p of plans) for (const id of p.skills) expect(skills.has(id), `${e.id} -> ${id}`).toBe(true);
    }
  });

  it('has English and Arabic text in every entry', () => {
    const arabic = /[؀-ۿ]/;
    for (const e of catalogue.entries) {
      expect(e.languages, e.id).toEqual(['en', 'ar']);
      for (const lang of LANGS) {
        expect(titleOf(e, lang), `${e.id} ${lang} title`).not.toBe('');
        expect(descriptionOf(e, lang), `${e.id} ${lang} description`).not.toBe('');
      }
      expect(arabic.test(titleOf(e, 'ar')), `${e.id} ar title is Arabic`).toBe(true);
      expect(arabic.test(descriptionOf(e, 'ar')), `${e.id} ar description is Arabic`).toBe(true);
      expect(arabic.test(titleOf(e, 'en')), `${e.id} en title is not Arabic`).toBe(false);
      if (isSkill(e)) {
        for (const lang of LANGS) {
          const f = e.body.faces[lang]!;
          expect(f.content.instructions.trim(), `${e.id} ${lang}`).not.toBe('');
        }
        expect(Object.keys(e.body.faces['en']!.content.files).length, e.id).toBe(Object.keys(e.body.faces['ar']!.content.files).length);
        // AppuBot names a skill folder by a-z, 0-9 and -: the English name is the id
        expect(e.body.faces['en']!.content.name).toBe(e.id);
      } else if (isTeam(e)) {
        const t = e.body.team;
        for (const lang of LANGS) {
          const f = t.faces[lang]!;
          expect(f.agents, `${e.id} ${lang}`).toHaveLength(t.agents.length);
          if (t.room) expect(f.room, `${e.id} ${lang} room`).toBeTruthy();
          for (const a of f.agents) expect([a.name, a.role, a.soul].every((x) => x.trim() !== ''), `${e.id} ${lang}`).toBe(true);
        }
      } else if (isStarter(e)) {
        for (const lang of LANGS) {
          const f = e.body.starter.faces[lang]!;
          expect([f.name, f.role, f.work, f.firstWords].every((x) => x.trim() !== ''), `${e.id} ${lang}`).toBe(true);
          expect(f.question, `${e.id} ${lang} question`).toBeDefined();
        }
      }
    }
  });

  it('gives every agent a role line of at most five words in English and Arabic, which its hire carries', () => {
    const arabic = /[؀-ۿ]/;
    const good = (line: string, what: string) => {
      expect(line.trim(), what).not.toBe('');
      expect(line.split(' ').length, what).toBeLessThanOrEqual(5);
      expect(line.length, what).toBeLessThanOrEqual(40);
    };
    let seen = 0;
    for (const e of catalogue.entries) {
      if (isStarter(e)) {
        for (const lang of LANGS) {
          const f = e.body.starter.faces[lang]!;
          good(f.roleLine, `${e.id} ${lang}`);
          expect(arabic.test(f.roleLine), `${e.id} ${lang}`).toBe(lang === 'ar');
          expect(planStarter(catalogue, e, lang).create.role, `${e.id} ${lang} hire`).toBe(f.roleLine);
          seen++;
        }
      } else if (isTeam(e)) {
        for (const lang of LANGS) {
          const plan = planTeam(catalogue, e, lang);
          e.body.team.faces[lang]!.agents.forEach((a, i) => {
            good(a.roleLine, `${e.id} ${lang} ${i + 1}`);
            expect(arabic.test(a.roleLine), `${e.id} ${lang} ${i + 1}`).toBe(lang === 'ar');
            expect(plan.bots[i]!.create.role, `${e.id} ${lang} ${i + 1} hire`).toBe(a.roleLine);
            seen++;
          });
        }
      }
    }
    expect(seen).toBe(2 * 94);
  });

  it('reads the same from folder contents as from the loader', () => {
    const { indexText, files } = readCatalogueFiles();
    expect(loadCatalogue(indexText, files).entries.map((e) => e.sha256)).toEqual(catalogue.entries.map((e) => e.sha256));
  });

  it('computes the same SHA-256 as Node', () => {
    for (const e of catalogue.entries.slice(0, 5)) {
      const text = readFileSync(join(BUILTIN_DIR, catalogue.index.entries[catalogue.entries.indexOf(e)]!), 'utf8');
      expect(e.sha256).toBe(createHash('sha256').update(text).digest('hex'));
    }
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('لبيب'.repeat(100))).toBe(createHash('sha256').update('لبيب'.repeat(100)).digest('hex'));
  });
});

describe('what the parser reads', () => {
  const team = catalogue.byId.get('operations-office')!;

  it('reads a team whole', () => {
    expect(isTeam(team)).toBe(true);
    if (!isTeam(team)) return;
    const t = team.body.team;
    expect(team.tags).toEqual(['hire', 'operations', 'admin', 'saudi']);
    expect(t.room).toEqual({ answers: 'lead', hops: 4, lead: 0 });
    expect(t.agents).toHaveLength(5);
    // the lead's apps and routine (2026-12-04); a member with none of them reads with none
    expect(t.agents[0]).toEqual({ engine: 'any', skills: ['decision-memo', 'day-ahead'], asks: ['write'], face: { character: 'woman-4', expression: 'own', eyes: 1 }, apps: ['googlecalendar', 'gmail'], routines: [{ kind: 'workdays', time: '08:00' }] });
    expect(t.agents[4]!.routines).toEqual([]);
    expect(t.faces['en']!.agents[4]!.knowledge).toEqual([]);
    expect(t.agents[4]!.asks).toEqual(['write', 'edit']);
    expect(t.agents[1]!.face).toEqual({ character: 'man-6', expression: 'own', eyes: 1 });
    expect(t.faces['ar']!.room).toBe('مكتب العمليات');
    expect(t.faces['ar']!.agents.map((a) => a.name)).toEqual(['لمياء', 'مراد', 'أسماء', 'حمزة', 'ندى']);
  });

  it('reads a starter whole', () => {
    const e = catalogue.byId.get('code-reviewer')!;
    expect(isStarter(e)).toBe(true);
    if (!isStarter(e)) return;
    const s = e.body.starter;
    expect(s.temperament).toBe('brisk');
    expect(s.agent.engine).toBe('claude-code');
    expect(s.agent.asks).toEqual(['write', 'edit', 'command']);
    expect(s.faces['en']!.question!.choices).toHaveLength(3);
    expect(s.faces['ar']!.name).toBe('زيد');
  });

  it('reads a skill with its supporting file', () => {
    const e = catalogue.byId.get('sheet-check')!;
    if (!isSkill(e)) throw new Error('not a skill');
    expect(Object.keys(e.body.faces['en']!.content.files)).toEqual(['checklists/sheet-audit.md']);
    expect(Object.keys(e.body.faces['ar']!.content.files)).toEqual(['قوائم/تدقيق-الجدول.md']);
  });

  it('reads a team of one agent without a room, and the old `instructions` section as a soul', () => {
    const text = entryHead('team') + '@@@ agent 1\nengine: codex\n\n@@@ en\ntitle: T\ndescription: D\n\n@@@ en agent 1\nname: Solo\n\n@@@ en agent 1 instructions\nWork alone.\n';
    const e = parseEntry(text);
    if (!isTeam(e)) throw new Error('not a team');
    expect(e.body.team.room).toBeUndefined();
    expect(e.body.team.faces['en']!.agents[0]).toEqual({ name: 'Solo', role: '', roleLine: '', soul: 'Work alone.', knowledge: [], routines: [] });
    expect(e.body.team.agents[0]!.engine).toBe('codex');
  });

  it('accepts CRLF line endings and a byte-order mark', () => {
    // LF first: a Windows checkout (core.autocrlf) already has CRLF on disk, which would double the \r below
    const original = readFileSync(join(BUILTIN_DIR, 'teams/operations-office.md'), 'utf8').replace(/\r\n/g, '\n');
    const crlf = `﻿${original.replace(/\n/g, '\r\n')}`;
    const a = parseEntry(original);
    const b = parseEntry(crlf);
    expect(b.body).toEqual(a.body);
  });
});

describe('what the parser refuses', () => {
  const refuses = (text: string, line: number | RegExp, what: RegExp) => {
    try {
      parseEntry(text);
    } catch (e) {
      expect(e).toBeInstanceOf(CatalogueFormatError);
      const err = e as CatalogueFormatError;
      if (typeof line === 'number') expect(err.line).toBe(line);
      expect(err.what).toMatch(what);
      expect(err.message).toContain(`line ${err.line}`);
      return;
    }
    throw new Error(`parsed, but should refuse: ${what}`);
  };
  const solo = (agent: string) => `${entryHead('team')}@@@ agent 1\n${agent}\n\n@@@ en\ntitle: T\ndescription: D\n\n@@@ en agent 1\nname: A\n\n@@@ en agent 1 soul\nWork.\n`;

  it('refuses a file that does not start with its header', () => {
    refuses('hello', 1, /must start with/);
    refuses('', 0, /must start with/);
    refuses('@@@ labib-catalogue-index 1\nid: x\n', 1, /must start with "@@@ labib-catalogue-entry 1"/);
    expect(() => parseIndex('@@@ labib-catalogue-entry 1\n')).toThrow(/must start with/);
  });

  it('refuses a role line longer than five words or 40 characters', () => {
    const head = `${entryHead('team')}@@@ agent 1\n\n\n@@@ en\ntitle: T\ndescription: D\n\n@@@ en agent 1\nname: A\n`;
    refuses(`${head}role line: one two three four five six\n\n@@@ en agent 1 soul\nWork.\n`, 16, /at most 5 words/);
    refuses(`${head}role line: ${'x'.repeat(41)}\n\n@@@ en agent 1 soul\nWork.\n`, 16, /role line/);
    expect(parseEntry(`${head}role line: Note   taker\n\n@@@ en agent 1 soul\nWork.\n`).body).toMatchObject({ team: { faces: { en: { agents: [{ roleLine: 'Note taker' }] } } } });
  });

  it('refuses stray @@@ lines and unnamed sections', () => {
    refuses(`${entryHead('skill')}@@@en\n`, 7, /only a section line/);
    refuses(`${entryHead('skill')}@@@ \n`, 7, /without a name/);
  });

  it('refuses controls and bidi overrides', () => {
    refuses(`${entryHead('skill')}@@@ en\nname: a\u0007\n`, 8, /never holds \(U\+0007\)/);
    refuses(`${entryHead('skill')}@@@ en\nname: a${String.fromCharCode(0x202e)}b\n`, 8, /U\+202E/);
  });

  it('refuses bad header fields', () => {
    refuses('@@@ labib-catalogue-entry 1\nkind: skill\nid: Bad_Id\nversion: 1\nlanguages: en\n', 3, /a-z, 0-9 and -/);
    refuses('@@@ labib-catalogue-entry 1\nkind: skill\nid: x\nversion: 0\nlanguages: en\n', 4, /version/);
    refuses('@@@ labib-catalogue-entry 1\nkind: skill\nid: x\nversion: 1\nlanguages: fr\n', 5, /not a language/);
    refuses('@@@ labib-catalogue-entry 1\nkind: skill\nid: x\nversion: 1\nlanguages: en, en\n', 5, /twice/);
    refuses('@@@ labib-catalogue-entry 1\nkind: poem\nid: x\nversion: 1\nlanguages: en\n', 2, /not a kind/);
    refuses('@@@ labib-catalogue-entry 1\nkind: skill\nid: x\nversion: 1\nlanguages: en\nmood: sad\n', 6, /unknown key "mood"/);
    refuses('@@@ labib-catalogue-entry 1\nkind: skill\nkind: team\nid: x\nversion: 1\nlanguages: en\n', 3, /given twice/);
    refuses('@@@ labib-catalogue-entry 1\nkind skill\n', 2, /key: value/);
    refuses('@@@ labib-catalogue-entry 1\nkind: skill\nid: x\nversion: 1\n', 1, /needs "languages"/);
  });

  it('refuses a team with a broken agent', () => {
    refuses(solo('engine: gpt'), 8, /not an engine/);
    refuses(solo('asks: fly'), 7, /not an action/);
    refuses(solo('skills: Bad Skill'), 7, /skills are at most/);
    refuses(solo('face: shape=blob'), 8, /the face: no shape "blob"/);
    refuses(solo('face: character=fred shape=cloud'), 8, /Choose a character or a shape/);
    refuses(solo('colour: 3'), 8, /unknown key/);
  });

  it('refuses a team whose parts do not fit', () => {
    refuses(entryHead('team') + '@@@ agent 2\nengine: any\n\n@@@ en\ntitle: T\ndescription: D\n', 1, /without gaps/);
    refuses(entryHead('team') + '@@@ agent 1\n\n@@@ agent 2\n\n@@@ en\ntitle: T\ndescription: D\n', 1, /has a \[room\]/);
    refuses(entryHead('team') + '@@@ room\n\n@@@ agent 1\n\n', 1, /has no room/);
    refuses(entryHead('team') + '@@@ room\nlead: 3\n\n@@@ agent 1\n\n@@@ agent 2\n\n', 1, /lead is not one of the agents/);
    refuses(entryHead('team') + '@@@ room\nhops: 11\n\n@@@ agent 1\n\n@@@ agent 2\n', 8, /hops is 1 to 10/);
    refuses(entryHead('team') + '@@@ room\nanswers: loud\n\n@@@ agent 1\n\n@@@ agent 2\n', 7, /not a way to answer/);
    refuses(entryHead('team') + '@@@ agent 1\n\n@@@ agent 1\n', 9, /given twice/);
    refuses(entryHead('team') + '@@@ agent 9\n', 7, /agent's number is 1 to 8/);
    refuses(entryHead('team') + '@@@ agent 1\n\n', 1, /has no \[en\] section/);
    refuses(entryHead('team') + '@@@ agent 1\n\n@@@ en\ntitle: T\ndescription: D\n', 1, /agent 1 has no \[en agent 1\]/);
    refuses(entryHead('team') + '@@@ agent 1\n\n@@@ en\ntitle: T\ndescription: D\n\n@@@ ar\ntitle: T\ndescription: D\n', 13, /header does not list/);
    refuses(entryHead('team') + '@@@ agent 1\n\n@@@ en\ntitle: T\ndescription: D\n\n@@@ en agent 1\nname: Labib\n', 14, /keeps for itself/);
    refuses(entryHead('team') + '@@@ agent 1\n\n@@@ en\ntitle: T\ndescription: D\n\n@@@ en agent 1\nname: لبيب\n', 14, /keeps for itself/);
    refuses(entryHead('team') + '@@@ cast\n', 7, /not a section of this kind/);
    refuses(entryHead('team') + '@@@ en cast\n', 7, /not a section of a team/);
  });

  it('refuses a team whose agents share a name, or whose text holds a key', () => {
    const two = (n2: string, soul: string) =>
      `${entryHead('team')}@@@ room\nlead: 1\n\n@@@ agent 1\n\n@@@ agent 2\n\n@@@ en\ntitle: T\ndescription: D\nroom: R\n\n@@@ en agent 1\nname: Sam\n\n@@@ en agent 1 soul\nWork.\n\n@@@ en agent 2\nname: ${n2}\n\n@@@ en agent 2 soul\n${soul}\n`;
    refuses(two('sam', 'Work.'), 14, /same name/);
    expect(() => parseEntry(two('Kim', 'Work.'))).not.toThrow();
    refuses(two('Kim', 'Use sk-abcdefghijklmnopqrstuvwxyz0123'), 14, /looks like a key/);
  });

  it('refuses a skill with a missing or broken part', () => {
    refuses(`${entryHead('skill')}@@@ en\nname: a\ntitle: A\ndescription: D\n`, 1, /no \[en instructions\]/);
    refuses(`${entryHead('skill')}@@@ en instructions\nDo it.\n`, 1, /no \[en\] section/);
    refuses(`${entryHead('skill')}@@@ en\nname: a b\ntitle: A\ndescription: D\n\n@@@ en instructions\nDo it.\n`, 7, /not a skill name/);
    refuses(`${entryHead('skill')}@@@ en\nname: a\ntitle: A\ndescription: D\n\n@@@ en instructions\n\n`, 7, /no instructions/);
    refuses(`${entryHead('skill')}@@@ en\nname: a\ntitle: A\ndescription: ${'d'.repeat(201)}\n\n@@@ en instructions\nx\n`, 7, /description is one line/);
    refuses(`${entryHead('skill')}@@@ en\nname: a\ntitle: A\ndescription: D\n\n@@@ en instructions\nx\n\n@@@ en file ../up.md\nx\n`, 7, /not a file path/);
    refuses(`${entryHead('skill')}@@@ en\nname: a\ntitle: A\ndescription: D\n\n@@@ en instructions\nx\n\n@@@ en instructions\ny\n`, 15, /given twice/);
    refuses(`${entryHead('skill')}@@@ en\nname: a\ntitle: A\ndescription: D\n\n@@@ en instructions\nghp_${'a'.repeat(30)}\n`, 7, /looks like a key/);
    refuses(`${entryHead('skill')}@@@ en\nname: a\ntitle: A\ndescription: D\n\n@@@ en notes\nx\n`, 12, /not a section of a skill/);
  });

  it('refuses a starter with a missing or broken part', () => {
    const base = (more: string) => `${entryHead('starter')}@@@ agent\ntemperament: calm\n\n@@@ en\nname: Sam\nrole: Helps\n\n${more}`;
    const whole = base('@@@ en work\nHelp.\n\n@@@ en first words\nHi.\n');
    expect(() => parseEntry(whole)).not.toThrow();
    refuses(base('@@@ en first words\nHi.\n'), 1, /no \[en work\]/);
    refuses(base('@@@ en work\nHelp.\n'), 1, /no \[en first words\]/);
    refuses(whole.replace('temperament: calm', 'temperament: loud'), 8, /not a temperament/);
    refuses(`${entryHead('starter')}@@@ en\nname: Sam\nrole: R\n`, 1, /has an \[agent\] section/);
    refuses(`${whole}\n@@@ en question\ntext: Q?\n`, 20, /needs \[en question choices\]/);
    refuses(`${whole}\n@@@ en question choices\nA\nB\n`, 20, /needs \[en question\]/);
    refuses(`${whole}\n@@@ en question\ntext: Q?\n\n@@@ en question choices\nonly one\n`, 20, /2 to 5 choices/);
    refuses(`${whole}\n@@@ en mood\nx\n`, 20, /not a section of a starter/);
  });

  it('refuses a bad index', () => {
    const idx = (more: string) => `@@@ labib-catalogue-index 1\nid: x\nversion: 1\ntitle: T\n\n${more}`;
    expect(parseIndex(idx('@@@ entries\nskills/a.md\n\n')).entries).toEqual(['skills/a.md']);
    expect(() => parseIndex(idx('@@@ entries\n../a.md\n'))).toThrow(/not a path an index may list/);
    expect(() => parseIndex(idx('@@@ entries\na.txt\n'))).toThrow(/not a path/);
    expect(() => parseIndex(idx('@@@ entries\na.md\na.md\n'))).toThrow(/listed twice/);
    expect(() => parseIndex(idx('@@@ entries\na.md\n\n@@@ entries\n'))).toThrow(/one \[entries\] section/);
    expect(() => parseIndex(idx('@@@ other\n'))).toThrow(/one \[entries\] section/);
    expect(() => parseIndex('@@@ labib-catalogue-index 1\nid: x\nversion: 1\n')).toThrow(/needs "title"/);
  });

  it('refuses a catalogue with a missing file, a repeated id or an unknown skill, naming the file', () => {
    const index = '@@@ labib-catalogue-index 1\nid: x\nversion: 1\ntitle: T\n\n@@@ entries\nskills/a.md\nteams/t.md\n';
    const skill = `${entryHead('skill').replace('id: x', 'id: a')}@@@ en\nname: a\ntitle: A\ndescription: D\n\n@@@ en instructions\nDo.\n`;
    const team = (skills: string, id = 't') =>
      `${entryHead('team').replace('id: x', `id: ${id}`)}@@@ agent 1\nskills: ${skills}\n\n@@@ en\ntitle: T\ndescription: D\n\n@@@ en agent 1\nname: A\n\n@@@ en agent 1 soul\nWork.\n`;
    expect(loadCatalogue(index, { 'skills/a.md': skill, 'teams/t.md': team('a') }).teams).toHaveLength(1);
    expect(() => loadCatalogue(index, { 'skills/a.md': skill })).toThrow(/teams\/t\.md: line 0: .*not there/);
    expect(() => loadCatalogue(index, { 'skills/a.md': skill, 'teams/t.md': team('nope') })).toThrow(/teams\/t\.md.*does not have/);
    expect(() => loadCatalogue(index, { 'skills/a.md': skill, 'teams/t.md': team('a', 'a') })).toThrow(/used by two entries/);
    expect(() => loadCatalogue(index, { 'skills/a.md': 'nope', 'teams/t.md': team('a') })).toThrow(/skills\/a\.md: line 1/);
    expect(() => loadCatalogue('nope', {})).toThrow(/index\.md: line 1/);
  });
});

describe('face lines', () => {
  it('reads and writes the kit’s cases', () => {
    expect(parseFaceLine('character=fred expression=happy')).toEqual({ character: 'fred', expression: 'happy', eyes: 1 });
    expect(parseFaceLine('shape=cloud colour=7 expression=curious eyes=1.1')).toEqual({ shape: 'cloud', colour: 7, expression: 'curious', eyes: 1.1 });
    expect(parseFaceLine('character=woman-3 colour=14')).toEqual({ character: 'woman-3', colour: 14, expression: 'own', eyes: 1 });
    expect(() => parseFaceLine('character=woman-3 colour=3')).toThrow(/background/);
    expect(parseFaceLine('shape=square')).toEqual({ shape: 'square', expression: 'own', eyes: 1 });
    for (const line of ['character=fred expression=happy', 'shape=cloud colour=7 expression=curious eyes=1.1', 'shape=square']) {
      expect(writeFaceLine(parseFaceLine(line))).toBe(line);
    }
  });

  it('reads a retired owl as the circle in its colour, and no agent of the data ships with it (wave 2 item 9)', () => {
    expect(parseFaceLine('shape=owl colour=4 expression=happy')).toEqual({ shape: 'circle', colour: 4, expression: 'happy', eyes: 1 });
    expect(DEFAULT_FACE).toEqual({ character: 'man-1', expression: 'own', eyes: 1 });
    for (const e of catalogue.entries) {
      const plans = isTeam(e) ? e.body.team.agents : isStarter(e) ? [e.body.starter.agent] : [];
      // LABIB: every ready agent wears one of the owner's twenty characters, and no two in a team are the same person
      for (const a of plans) expect(isPortrait(a.face?.character), e.id).toBe(true);
      expect(new Set(plans.map((a) => a.face?.character)).size, e.id).toBe(plans.length);
    }
  });

  it('refuses what the kit refuses', () => {
    for (const bad of [
      '', 'character=fred shape=cloud', 'character=fred colour=3', 'shape=cloud colour=13', 'shape=blob', 'shape=cloud mood=happy',
      'shape=cloud shape=circle', 'shape=cloud eyes=2', 'shape=cloud expression', 'shape=cloud colour=-1', 'shape=cloud eyes=abc',
    ]) {
      expect(() => parseFaceLine(bad), bad).toThrow(FaceLineError);
    }
    expect(() => checkFace({ shape: 'cloud', expression: 'own', eyes: 1.7 })).toThrow(FaceLineError);
  });

  it('is on every agent of the data, valid', () => {
    for (const e of catalogue.entries) {
      const plans = isTeam(e) ? e.body.team.agents : isStarter(e) ? [e.body.starter.agent] : [];
      for (const p of plans) expect(p.face, e.id).toBeDefined();
      for (const p of plans) expect(() => checkFace(p.face!), e.id).not.toThrow();
    }
  });
});

describe('secrets', () => {
  it('spots keys and tokens, and leaves plain words alone', () => {
    expect(looksSecret('sk-abcdefghijklmnopqrstuvwxyz')).toBe(true);
    expect(looksSecret('token ghp_abcdefghijklmnopqrstuv')).toBe(true);
    expect(looksSecret('AKIAABCDEFGHIJKLMNOP')).toBe(true);
    expect(looksSecret('-----BEGIN RSA PRIVATE KEY-----')).toBe(true);
    expect(looksSecret('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop')).toBe(true);
    expect(looksSecret('sk-abcdefghij klmnopqrst uvwxyz0123')).toBe(true);
    expect(looksSecret('Ask the person; never keep a password in notes. مرحبا')).toBe(false);
  });
});

describe('the soul', () => {
  it('keeps a soul that already has its sections, and composes one otherwise', () => {
    const own = '## Who you are\nA.\n\n## How you work\nB.\n';
    expect(sectionsIn(own)).toEqual(['who', 'work']);
    expect(composeSoul({ name: 'Sam', role: 'Helper', temperament: 'calm', work: own, arabic: false })).toBe(own);
    const en = composeSoul({ name: 'Sam', role: 'Chief of staff.', temperament: 'warm', work: 'Do the thing.', arabic: false });
    expect(en.startsWith('# Sam\n\n## Who you are\n\nYou are Sam, chief of staff. You work for the person who keeps you, in Labib.')).toBe(true);
    expect(en).toContain('## How you work\n\n- Start from what they are trying to get done');
    expect(en).toContain('\nDo the thing.\n');
    expect(sectionsIn(en)).toHaveLength(6);
    const ar = composeSoul({ name: 'سلمى', role: 'مساعدة', temperament: 'careful', arabic: true });
    expect(ar.startsWith('# سلمى\n\n## من أنت\n\nأنت سلمى، مساعدة. تعمل لدى الشخص الذي أنشأك في لبيب.')).toBe(true);
    expect(sectionsIn(ar)).toHaveLength(6);
  });
});

