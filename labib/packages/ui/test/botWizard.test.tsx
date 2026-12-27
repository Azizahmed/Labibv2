import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { deflateRawSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { DEFAULT_FACE, shapeStyle } from '@labib/avatar';
import type { MethodName, Skill } from '@appubot/protocol';
import { installTranslations } from '../src/i18n';
import {
  SKILLS_MAX, WizardBody, addInstructionsText, defaultBotFolder, folderOf, resetFolder, setFolder, stepOk, addUploadedSkills, addWrittenSkill, canGoTo, changesOf, createFromWizard, firstProblemStep,
  freeSkillName, goBack, goNext, goTo, hasChanges, initialWizard, loadBotSkills, nameProblem, parseSkillMd, readInstructionsFile,
  readSkillUploads, removeSkill, saveWizardEdits, setInstructions, setName, skillProblems, suggestSkillName, updateSkill, wizardFooter,
  type PickedFile, type SkillDraft, type WizardCall, type WizardState,
} from '../src/botWizard';
import { zipEntries } from '../src/botWizard/zip';

beforeAll(() => installTranslations());

const fresh = (): WizardState => initialWizard('create', { name: 'Cosmo', face: DEFAULT_FACE, instructions: '', skills: [], folder: '' }, 'look', { home: '/home/sara' });
const skill = (name: string, body = 'Do it.', extra: Partial<SkillDraft> = {}): SkillDraft => ({ key: `k-${name}`, name, description: '', body, origin: 'written', ...extra });
const file = (path: string, text: string | Uint8Array): PickedFile => {
  const bytes = typeof text === 'string' ? new TextEncoder().encode(text) : text;
  return { path, size: bytes.length, bytes: async () => bytes };
};

/** A .zip built here: stored or deflated entries, a central directory and its end record. */
function makeZip(entries: { path: string; text: string; deflate?: boolean }[]): Uint8Array {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.path);
    const raw = enc.encode(e.text);
    const data = e.deflate ? new Uint8Array(deflateRawSync(raw)) : raw;
    const local = new Uint8Array(30 + name.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(8, e.deflate ? 8 : 0, true);
    lv.setUint32(18, data.length, true); lv.setUint32(22, raw.length, true); lv.setUint16(26, name.length, true);
    local.set(name, 30); local.set(data, 30 + name.length);
    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(10, e.deflate ? 8 : 0, true);
    cv.setUint32(20, data.length, true); cv.setUint32(24, raw.length, true); cv.setUint16(28, name.length, true); cv.setUint32(42, offset, true);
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

describe('the wizard’s steps', () => {
  it('go name and look, instructions, skills, folder, review, and back', () => {
    let s = fresh();
    expect(s.step).toBe('look');
    s = goNext(s); expect(s.step).toBe('instructions');
    s = goNext(s); expect(s.step).toBe('skills');
    s = goNext(s); expect(s.step).toBe('folder');
    s = goNext(s); expect(s.step).toBe('review');
    expect(goNext(s)).toBe(s); // the last step's button is Create, not Next
    s = goBack(goBack(goBack(s))); expect(s.step).toBe('instructions');
    expect(goBack(goBack(s)).step).toBe('look');
  });

  it('let a new bot go without a name (it asks in its first chat), but not an edit', () => {
    expect(nameProblem('', 'create')).toBeNull();
    expect(nameProblem('  ', 'edit')).toBe('required');
    expect(nameProblem('x'.repeat(61), 'create')).toBe('tooLong');
    const edit = initialWizard('edit', { name: '', face: DEFAULT_FACE, instructions: '', skills: [], folder: '' });
    const stuck = goNext(edit);
    expect(stuck.step).toBe('look');
    expect(stuck.checked).toBe(true);
  });

  it('jump on the progress line only back, or forward as far as reached, and never past a step that isn’t right', () => {
    let s = fresh();
    expect(canGoTo(s, 'skills')).toBe(false);
    s = goNext(goNext(s)); // on skills
    expect(canGoTo(s, 'look')).toBe(true);
    s = goTo(s, 'look');
    expect(s.step).toBe('look');
    expect(canGoTo(s, 'skills')).toBe(true);
    expect(canGoTo(s, 'review')).toBe(false); // never reached
    s = setName(s, 'x'.repeat(70));
    expect(canGoTo(s, 'skills')).toBe(false);
    // an edit has every step open from the start
    const edit = initialWizard('edit', { name: 'Ada', face: DEFAULT_FACE, instructions: '', skills: [], folder: '' });
    expect(canGoTo(edit, 'review')).toBe(true);
  });

  it('hold on skills until every one is right, opening the first that isn’t', () => {
    let s = goNext(goNext(fresh()));
    s = addWrittenSkill(s, '## Steps');
    const key = s.open!;
    expect(s.skills[0]!.name).toBe('');
    s = updateSkill(s, key, { name: '' });
    s = goNext({ ...s, open: null });
    expect(s.step).toBe('skills');
    expect(s.open).toBe(key);
    expect(firstProblemStep(s)).toBe('skills');
    s = updateSkill(s, key, { name: 'weekly-report' });
    expect(goNext(s).step).toBe('folder');
  });

  it('check a skill’s name, its uniqueness and its text', () => {
    const a = skill('weekly-report');
    expect(skillProblems(a, [a])).toEqual([]);
    expect(skillProblems(skill(''), [])).toEqual(['nameMissing']);
    expect(skillProblems(skill('تقرير'), [])).toEqual(['nameFormat']);
    expect(skillProblems(skill('Weekly'), [])).toEqual(['nameFormat']);
    expect(skillProblems(skill('a'), [])).toEqual(['nameFormat']);
    const b = { ...skill('weekly-report'), key: 'other' };
    expect(skillProblems(b, [a, b])).toEqual(['nameTaken']);
    expect(skillProblems(skill('ok-name', '   '), [])).toEqual(['bodyMissing']);
    expect(skillProblems(skill('ok-name', 'x', { description: 'd'.repeat(301) }), [])).toEqual(['descriptionTooLong']);
  });

  it('add an uploaded file’s text after what was typed, and stop at the skills’ limit', () => {
    let s = setInstructions(fresh(), 'Be brief.');
    s = addInstructionsText(s, '\r\nYou are Cosmo.\r\n');
    expect(s.instructions).toBe('Be brief.\n\nYou are Cosmo.\n');
    expect(addInstructionsText(fresh(), 'Hi').instructions).toBe('Hi\n');
    let many = fresh();
    for (let i = 0; i < SKILLS_MAX + 3; i++) many = addWrittenSkill(many, 'x');
    expect(many.skills.length).toBe(SKILLS_MAX);
  });

  it('give uploaded skills names that are free', () => {
    let s = addUploadedSkills(fresh(), [{ name: 'report', description: '', body: 'a' }, { name: 'report', description: '', body: 'b' }]);
    expect(s.skills.map((k) => k.name)).toEqual(['report', 'report-2']);
    expect(s.skills.every((k) => k.origin === 'uploaded')).toBe(true);
    s = removeSkill(s, s.skills[0]!.key);
    expect(s.skills.map((k) => k.name)).toEqual(['report-2']);
    expect(freeSkillName('', s.skills)).toBe('');
    expect(suggestSkillName('Weekly Report.md')).toBe('weekly-report');
    expect(suggestSkillName('تقرير.md')).toBe('');
    expect(suggestSkillName('Café notes')).toBe('cafe-notes');
  });
});

describe('what an edit sends', () => {
  const saved = (name: string, body: string): SkillDraft => ({ ...skill(name, body), origin: 'saved', saved: { name, description: '', body } });
  const opened = () => initialWizard('edit', { name: 'Ada', face: DEFAULT_FACE, instructions: 'Old.', skills: [saved('one', 'A'), saved('two', 'B'), saved('three', 'C')], folder: '' });

  it('is nothing until something changes', () => {
    const s = opened();
    expect(hasChanges(s)).toBe(false);
    expect(wizardFooter(goTo(s, 'review'), false)).toEqual({ back: true, finish: true, primary: 'Save' });
  });

  it('is only what changed: fields, a changed skill, a renamed one (written, then the old taken off), a removed one', () => {
    let s = opened();
    s = setInstructions(setName(s, 'Ada Lovelace'), 'New.');
    s = updateSkill(s, 'k-one', { body: 'A2' });
    s = updateSkill(s, 'k-two', { name: 'second' });
    s = removeSkill(s, 'k-three');
    s = addWrittenSkill(s, 'D');
    s = updateSkill(s, s.open!, { name: 'four' });
    const c = changesOf(s);
    expect(c.patch).toEqual({ name: 'Ada Lovelace', instructions: 'New.' });
    expect(c.save.map((k) => k.name)).toEqual(['one', 'second', 'four']);
    expect(c.remove.sort()).toEqual(['three', 'two']);
  });

  it('doesn’t take off a folder another skill is now written into', () => {
    let s = opened();
    s = removeSkill(s, 'k-one');
    s = updateSkill(s, 'k-two', { name: 'one' });
    const c = changesOf(s);
    expect(c.save.map((k) => k.name)).toEqual(['one']);
    expect(c.remove).toEqual(['two']);
  });

  it('sends a new face', () => {
    const s = { ...opened(), face: shapeStyle('cloud', 3) };
    expect(Object.keys(changesOf(s).patch)).toEqual(['avatarStyle']);
  });
});

describe('reading files', () => {
  it('reads a SKILL.md’s frontmatter and text', () => {
    expect(parseSkillMd('---\nname: weekly-report\ndescription: "Each Monday"\n---\n\n## Steps\n1. Go')).toEqual({ name: 'weekly-report', description: 'Each Monday', body: '\n## Steps\n1. Go' });
    expect(parseSkillMd('Just steps')).toEqual({ description: '', body: 'Just steps' });
  });

  it('takes an instructions file, and refuses what isn’t text', async () => {
    expect(await readInstructionsFile(file('persona.md', '﻿You are Cosmo.\r\n'))).toEqual({ text: 'You are Cosmo.\n' });
    expect(await readInstructionsFile(file('a.pdf', 'x'))).toEqual({ problem: { file: 'a.pdf', reason: 'kind' } });
    expect(await readInstructionsFile(file('a.md', new Uint8Array([1, 0, 2])))).toEqual({ problem: { file: 'a.md', reason: 'notText' } });
    expect(await readInstructionsFile(file('a.txt', '  \n'))).toEqual({ problem: { file: 'a.txt', reason: 'empty' } });
    expect(await readInstructionsFile({ path: 'big.md', size: 600 * 1024, bytes: async () => new Uint8Array() })).toEqual({ problem: { file: 'big.md', reason: 'tooBig' } });
  });

  it('makes a skill of each text file: named by its frontmatter, its file name or its title', async () => {
    const { skills, problems } = await readSkillUploads([
      file('SKILL.md', '---\nname: invoices\ndescription: File invoices.\n---\n## Steps\n1. Go'),
      file('Weekly Report.md', '1. Collect'),
      file('SKILL.md', '# Morning Brief\nRead the news'),
      file('تقرير.md', 'خطوات'),
      file('photo.png', 'x'),
    ]);
    expect(skills.map((k) => k.name)).toEqual(['invoices', 'weekly-report', 'morning-brief', '']);
    expect(skills[0]).toMatchObject({ description: 'File invoices.', body: '## Steps\n1. Go', fileName: 'SKILL.md' });
    expect(problems).toEqual([{ file: 'photo.png', reason: 'kind' }]);
  });

  it('makes a skill of each SKILL.md in a folder, counting the files beside it that aren’t kept', async () => {
    const { skills, problems } = await readSkillUploads([
      file('pack/report/SKILL.md', '---\ndescription: Weekly\n---\nSteps'),
      file('pack/report/scripts/run.py', 'print()'),
      file('pack/report/notes.md', 'n'),
      file('pack/brief/SKILL.md', 'Brief steps'),
      file('empty-folder/readme.txt', 'no skill'),
    ]);
    expect(skills.map((k) => [k.name, k.leftOut ?? 0])).toEqual([['report', 2], ['brief', 0]]);
    expect(problems).toEqual([{ file: 'empty-folder', reason: 'noSkill' }]);
  });

  it('reads a .zip of skill folders, stored or deflated, and one with SKILL.md at its root', async () => {
    const zip = makeZip([
      { path: 'skills/', text: '' },
      { path: 'skills/report/SKILL.md', text: '---\nname: report\n---\nDo the report.', deflate: true },
      { path: 'skills/report/template.docx', text: 'xx' },
      { path: '__MACOSX/skills/report/._SKILL.md', text: 'junk' },
      { path: 'skills/brief/SKILL.md', text: 'Brief.' },
    ]);
    expect(zipEntries(zip).map((e) => e.path)).toEqual(['skills/report/SKILL.md', 'skills/report/template.docx', 'skills/brief/SKILL.md']);
    const { skills, problems } = await readSkillUploads([file('my-skills.zip', zip)]);
    expect(problems).toEqual([]);
    expect(skills.map((k) => [k.name, k.body, k.leftOut ?? 0])).toEqual([['report', 'Do the report.', 1], ['brief', 'Brief.', 0]]);
    const root = await readSkillUploads([file('Daily Digest.zip', makeZip([{ path: 'SKILL.md', text: 'Digest.', deflate: true }]))]);
    expect(root.skills.map((k) => k.name)).toEqual(['daily-digest']);
  });

  it('says so when a .zip can’t be read or has no SKILL.md', async () => {
    expect((await readSkillUploads([file('bad.zip', 'not a zip at all, really not')])).problems).toEqual([{ file: 'bad.zip', reason: 'notZip' }]);
    expect((await readSkillUploads([file('none.zip', makeZip([{ path: 'a.txt', text: 'x' }]))])).problems).toEqual([{ file: 'none', reason: 'noSkill' }]);
  });
});

/** A gateway that keeps what it was asked, and fails where told. */
function fakeGateway(failAt?: string) {
  const calls: [MethodName, unknown][] = [];
  const skills = new Map<string, Skill>();
  const call = (async (method: MethodName, params: never) => {
    const p = params as Record<string, unknown>;
    calls.push([method, p]);
    if (failAt && `${method} ${(p.name as string) ?? ''}`.trim() === failAt) throw Object.assign(new Error('disk full'), { code: 'internal' });
    switch (method) {
      case 'bots.create': return { id: 'bot_1', name: p.name, instructions: p.instructions ?? '' };
      case 'bots.update': return { id: p.id, ...(p.patch as object) };
      case 'bots.delete': return { ok: true };
      case 'skills.save': { const k = { name: p.name, description: p.description, body: p.body, botId: p.botId, source: 'user', path: '', updatedAt: 1 } as Skill; skills.set(k.name, k); return k; }
      case 'skills.delete': if (p.name === 'gone') throw Object.assign(new Error('Skill not found: gone'), { code: 'not_found' }); return { ok: true };
      case 'skills.list': return [{ name: 'beta', description: 'B', source: 'user', botId: 'bot_1', path: '', updatedAt: 1 }, { name: 'alpha', description: '', source: 'taught', botId: 'bot_1', path: '', updatedAt: 1 }, { name: 'builtin', description: '', source: 'bundled', path: '', updatedAt: 1 }];
      case 'skills.get': return { name: p.name, description: p.name === 'beta' ? 'B' : '', body: `\n${String(p.name)} body\n`, source: p.name === 'alpha' ? 'taught' : 'user', path: '', updatedAt: 1 };
      case 'threads.start': return { id: 'thr_1' };
      default: throw new Error(`unexpected ${method}`);
    }
  }) as unknown as WizardCall;
  return { call, calls };
}

describe('the finish button', () => {
  const ready = (): WizardState => {
    let s = setInstructions(fresh(), 'You are Cosmo.');
    s = addUploadedSkills(s, [{ name: 'report', description: '  Weekly\n report ', body: 'Steps' }]);
    return s;
  };

  it('makes the bot with its instructions and face, then its skills, then lets it say hello', async () => {
    const g = fakeGateway();
    const made = await createFromWizard(g.call, ready(), { providerId: 'claude-code', computerUse: true } as never);
    expect(made.bot.id).toBe('bot_1');
    expect(g.calls.map(([m]) => m)).toEqual(['bots.create', 'skills.save', 'threads.start']);
    expect(g.calls[0]![1]).toMatchObject({ name: 'Cosmo', instructions: 'You are Cosmo.', avatarStyle: DEFAULT_FACE, greet: false, providerId: 'claude-code' });
    expect(g.calls[1]![1]).toEqual({ botId: 'bot_1', name: 'report', description: 'Weekly report', body: 'Steps' });
  });

  it('greets as before when there are no skills', async () => {
    const g = fakeGateway();
    await createFromWizard(g.call, fresh(), { providerId: 'claude-code' } as never);
    expect(g.calls.map(([m]) => m)).toEqual(['bots.create']);
    expect(g.calls[0]![1]).toMatchObject({ greet: true });
    expect(g.calls[0]![1]).not.toHaveProperty('instructions');
  });

  it('takes the new bot back when a skill can’t be saved (all or nothing)', async () => {
    const g = fakeGateway('skills.save report');
    await expect(createFromWizard(g.call, ready(), { providerId: 'claude-code' } as never)).rejects.toMatchObject({ step: 'skills.save report', leftover: false });
    expect(g.calls.map(([m]) => m)).toEqual(['bots.create', 'skills.save', 'bots.delete']);
    expect(g.calls[2]![1]).toEqual({ id: 'bot_1', deleteWorkspace: true });
  });

  it('reads a bot’s own skills for an edit (not the built-in ones), then saves only what changed', async () => {
    const g = fakeGateway();
    const skills = await loadBotSkills(g.call, 'bot_1');
    expect(skills.map((k) => [k.name, k.body, !!k.taught])).toEqual([['alpha', 'alpha body', true], ['beta', 'beta body', false]]);
    let s = initialWizard('edit', { name: 'Ada', face: DEFAULT_FACE, instructions: '', skills, folder: '' });
    s = updateSkill(s, s.skills[1]!.key, { body: 'new body' });
    s = removeSkill(s, s.skills[0]!.key);
    g.calls.length = 0;
    const done = await saveWizardEdits(g.call, 'bot_1', s);
    expect(g.calls.map(([m]) => m)).toEqual(['skills.save', 'skills.delete']);
    expect(done.removed).toEqual(['alpha']);
  });

  it('counts a skill already gone as removed (a retry)', async () => {
    const g = fakeGateway();
    const gone: SkillDraft = { ...skill('gone'), origin: 'saved', saved: { name: 'gone', description: '', body: 'Do it.' } };
    const s = removeSkill(initialWizard('edit', { name: 'Ada', face: DEFAULT_FACE, instructions: '', skills: [gone], folder: '' }), gone.key);
    expect((await saveWizardEdits(g.call, 'bot_1', s)).removed).toEqual(['gone']);
  });
});

describe('the wizard on screen', () => {
  const html = (s: WizardState) => renderToStaticMarkup(createElement(WizardBody, { state: s, update: () => undefined, rerollName: () => 'Zed' }));

  it('shows the progress line and each step, in English', () => {
    setLocale('en');
    let s = fresh();
    const look = html(s);
    expect(look).toContain('Name and look');
    expect(look).toContain('aria-current="step"');
    expect(look).toContain('Surprise me');
    expect(look).toContain('value="Cosmo"');
    s = goNext(s);
    expect(html(s)).toContain('How should it work?');
    expect(html(s)).toContain('Upload a file');
    s = goNext(s);
    expect(html(s)).toContain('Write a skill');
    expect(html(s)).toContain('Upload a folder');
    expect(html(s)).toContain('webkitdirectory');
    expect(html(s)).toContain('No skills yet');
    s = addUploadedSkills(s, [{ name: 'report', description: 'Weekly', body: 'x', fileName: 'report.zip', leftOut: 2 }]);
    expect(html(s)).toContain('From report.zip · 2 other files beside its SKILL.md aren’t kept.');
    s = goNext(s);
    expect(html(s)).toContain('Where should it work?');
    expect(html(s)).toContain('/home/sara/Labib Agents/Cosmo');
    s = goNext(s);
    const review = html(s);
    expect(review).toContain('Ready to create');
    expect(review).toContain('1 skill');
    expect(review).toContain('None. It asks you a few questions in its first chat.');
    expect(review).toContain('Works in');
    expect(review).toContain('/home/sara/Labib Agents/Cosmo');
    expect(wizardFooter(s, false).primary).toBe('Create');
    expect(wizardFooter(s, true).primary).toBe('Creating…');
  });

  it('reads in Arabic', async () => {
    addTranslations(TRANSLATIONS);
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    let s = fresh();
    expect(html(s)).toContain('الاسم والشكل');
    s = goNext(goNext(s));
    expect(html(s)).toContain('كتابة مهارة');
    s = goNext(s);
    expect(html(s)).toContain('مكان العمل');
    expect(html(s)).toContain('مجلد العمل');
    s = goNext(s);
    expect(html(s)).toContain('جاهز للإنشاء');
    expect(html(s)).toContain('يعمل في');
    expect(wizardFooter(s, false).primary).toBe('إنشاء');
    setLocale('en');
  });

  it('uses logical properties only (it reads right to left in Arabic)', () => {
    const css = readFileSync(new URL('../src/botWizard/wizard.css', import.meta.url), 'utf8').split('\n').filter((l) => !l.includes('/* physical')).join('\n');
    expect(css).not.toMatch(/(^|[\s;{])(margin|padding)-(left|right)\s*:/m);
    expect(css).not.toMatch(/(^|[\s;{])(left|right)\s*:/m);
    expect(css).not.toMatch(/text-align\s*:\s*(left|right)/);
    expect(css).not.toMatch(/border-(left|right)/);
  });
});

describe('the folder it works in', () => {
  const edit = (folder = '') => initialWizard('edit', { name: 'Ada', face: DEFAULT_FACE, instructions: '', skills: [], folder });
  const onFolder = (s: WizardState) => goTo({ ...s, reached: 'review' }, 'folder');
  const html = (s: WizardState, extra: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(WizardBody, { state: s, update: () => undefined, ...extra }));

  it('is "Labib Agents/<name>" in the home folder for a new bot, follows its name until one is chosen, and is its own when taken', () => {
    let s = fresh();
    expect(folderOf(s)).toBe('/home/sara/Labib Agents/Cosmo');
    s = setName(s, 'Nour: reports');
    expect(folderOf(s)).toBe('/home/sara/Labib Agents/Nour reports');
    expect(defaultBotFolder('/home/sara', 'Cosmo', ['/home/sara/Labib Agents/cosmo'])).toBe('/home/sara/Labib Agents/Cosmo 2');
    expect(defaultBotFolder('C:\\Users\\sara', 'Cosmo')).toBe('C:\\Users\\sara\\Labib Agents\\Cosmo');
    expect(defaultBotFolder(undefined, 'Cosmo')).toBe('');
    s = setFolder(s, '/srv/site');
    expect(folderOf(setName(s, 'Other'))).toBe('/srv/site');
    expect(folderOf(resetFolder(s))).toBe('/home/sara/Labib Agents/Nour reports');
  });

  it('holds on a path that isn’t full', () => {
    const s = setFolder(onFolder(fresh()), 'Projects/site');
    expect(stepOk(s, 'folder')).toBe(false);
    const stuck = goNext(s);
    expect(stuck.step).toBe('folder');
    expect(stuck.checked).toBe(true);
    expect(html(stuck, { pickFolder: async () => null })).toContain('Write the folder’s full path');
    expect(goNext(setFolder(s, '/home/sara/Projects/site')).step).toBe('review');
  });

  it('goes with a new bot (none when the home folder isn’t known: it works in its own)', async () => {
    const g = fakeGateway();
    await createFromWizard(g.call, fresh(), { providerId: 'claude-code' } as never);
    expect(g.calls[0]![1]).toMatchObject({ folder: '/home/sara/Labib Agents/Cosmo' });
    const h = fakeGateway();
    await createFromWizard(h.call, initialWizard('create', { name: 'Cosmo', face: DEFAULT_FACE, instructions: '', skills: [], folder: '' }), { providerId: 'claude-code' } as never);
    expect(h.calls[0]![1]).not.toHaveProperty('folder');
  });

  it('is sent by an edit only when it changed; back to its own folder is an empty one', async () => {
    expect(hasChanges(edit())).toBe(false);
    expect(hasChanges(edit('/srv/a'))).toBe(false);
    expect(changesOf(setFolder(edit(), '/srv/a')).patch).toEqual({ folder: '/srv/a' });
    expect(changesOf(resetFolder(edit('/srv/a'))).patch).toEqual({ folder: '' });
    const g = fakeGateway();
    await saveWizardEdits(g.call, 'bot_1', setFolder(edit('/srv/a'), '/srv/b'));
    expect(g.calls).toEqual([['bots.update', { id: 'bot_1', patch: { folder: '/srv/b' } }]]);
  });

  it('is chosen with this computer’s folder picker, typing it being the second way', () => {
    setLocale('en');
    const out = html(onFolder(fresh()), { pickFolder: async () => null });
    expect(out).toContain('Choose folder…');
    expect(out).toContain('Type a path instead');
    expect(out).toContain('/home/sara/Labib Agents/Cosmo');
    expect(out).not.toContain('<input');
    expect(out).not.toContain('computer in the cloud');
  });

  it('is typed, saying why, when the computer on screen is a cloud one', () => {
    setLocale('en');
    const out = html(onFolder(fresh()));
    expect(out).not.toContain('Choose folder…');
    expect(out).toContain('value="/home/sara/Labib Agents/Cosmo"');
    expect(out).toContain('your computer in the cloud');
  });

  it('shows an edited bot’s own folder when it has none, and offers to go back to it when it has one', () => {
    setLocale('en');
    const own = html(onFolder(edit()), { pickFolder: async () => null, ownFolder: '/home/sara/Labib/ada' });
    expect(own).toContain('/home/sara/Labib/ada');
    expect(own).toContain('as it always has');
    expect(own).not.toContain('Work in its own folder again');
    const moved = setFolder(onFolder(edit('/srv/a')), '/srv/b');
    const out = html(moved, { pickFolder: async () => null, ownFolder: '/home/sara/Labib/ada' });
    expect(out).toContain('Work in its own folder again');
    expect(out).toContain('Its chats move there');
    expect(html(goTo(resetFolder(moved), 'review'), { ownFolder: '/home/sara/Labib/ada' })).toContain('Its own folder');
  });

  it('reads in Arabic', async () => {
    addTranslations(TRANSLATIONS);
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    expect(html(onFolder(fresh()), { pickFolder: async () => null })).toContain('اختيار مجلد…');
    expect(html(onFolder(fresh()))).toContain('الكمبيوتر السحابي');
    setLocale('en');
  });
});
