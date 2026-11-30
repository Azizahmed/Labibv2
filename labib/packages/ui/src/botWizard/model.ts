/**
 * The bot wizard's state, with no React and no gateway: five steps (the look and name, the instructions, the skills,
 * the folder it works in, a review), what each step needs before Next lets the person on, and what changed since the bot was opened (an edit
 * sends only that). The same wizard makes a new bot and edits one (`mode`); nothing reaches the computer until its
 * last step's button (`save.ts`), so Cancel at any step leaves everything as it was.
 *
 * Where it all lands is AppuBot's own: the name, the look (`avatarStyle`) and the instructions are the bot's fields
 * (`bots.create` / `bots.update`; the instructions go into its CLAUDE.md / AGENTS.md as "Instructions from the user"),
 * and each skill is a SKILL.md in the bot's folder (`skills.save`: `<workspace>/.claude/skills/<name>/SKILL.md`), which
 * the bot's agent reads as its own skills. The folder it works in is the bot's `folder` (its chats run there; the
 * owner's ask, 2026-11-30: a solo agent has a working folder like a team's room, `~/Labib Agents/<name>` unless the
 * person picks another, and it can be changed later from Edit bot).
 */
import type { AvatarStyle } from '@labib/avatar';
import { folderName, isFullPath } from '../teamWizard';

export const WIZARD_STEPS = ['look', 'instructions', 'skills', 'folder', 'review'] as const;
export type WizardStep = (typeof WIZARD_STEPS)[number];
export type WizardMode = 'create' | 'edit';

/** the name field's own limit (the new-bot dialog's, before the wizard) */
export const BOT_NAME_MAX = 60;
/** the instructions are a CLAUDE.md section: generous, but not a book */
export const INSTRUCTIONS_MAX = 50_000;
export const SKILL_BODY_MAX = 100_000;
export const SKILL_DESCRIPTION_MAX = 300;
/** one bot's skills made at once */
export const SKILLS_MAX = 40;
/** a skill's name, as the skill editor takes it (features/skills/SkillDialog.tsx `SKILL_NAME_RE`): its folder's name */
export const SKILL_NAME_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;
export const SKILL_NAME_MAX = 41;

/** Where a skill in the wizard came from. */
export type SkillOrigin = 'written' | 'uploaded' | 'saved';

export interface SkillDraft {
  /** the wizard's own handle (a rename keeps it) */
  key: string;
  name: string;
  description: string;
  body: string;
  origin: SkillOrigin;
  /** the file, folder or archive it was read from */
  fileName?: string;
  /** other files beside its SKILL.md that are not kept (a skill here is its SKILL.md alone) */
  leftOut?: number;
  /** an edit: the name, description and text it has on the computer now */
  saved?: { name: string; description: string; body: string };
  /** taught by recording (a badge only) */
  taught?: boolean;
}

export interface BotDraft {
  name: string;
  face: AvatarStyle;
  instructions: string;
  skills: SkillDraft[];
  /** the folder it works in, absolute; '' is its own folder (a bot made before folders, or put back there) */
  folder: string;
}

/** Where a new bot's default folder goes: the computer's home folder, and the folders other bots already work in. */
export interface FolderPlace {
  home?: string;
  taken?: readonly string[];
}

export interface WizardState extends BotDraft {
  mode: WizardMode;
  step: WizardStep;
  /** the furthest step reached: the progress line lets the person jump back to any step up to it */
  reached: WizardStep;
  /** the skill open in its editor (its key), or none: the list */
  open: string | null;
  /** problems are shown once the person tried to go on (or left a field), not while they first type */
  checked: boolean;
  /** the bot as it was opened (an edit), to send only what changed */
  before?: BotDraft;
  /** a new bot: the person chose or typed its folder; until then it is the default one and follows the name */
  folderSet: boolean;
  /** where a new bot's default folder goes */
  place: FolderPlace;
}

let seq = 0;
export const newSkillKey = (): string => `skill-${Date.now().toString(36)}-${(seq++).toString(36)}`;

export function initialWizard(mode: WizardMode, draft: BotDraft, step: WizardStep = 'look', place: FolderPlace = {}): WizardState {
  const copy: BotDraft = { ...draft, skills: draft.skills.map((s) => ({ ...s })) };
  return {
    mode, step, reached: mode === 'edit' ? 'review' : step, open: null, checked: false, ...copy, folderSet: mode === 'edit' || !!draft.folder, place,
    ...(mode === 'edit' ? { before: { ...draft, skills: draft.skills.map((s) => ({ ...s })) } } : {}),
  };
}

export const stepIndex = (s: WizardStep): number => WIZARD_STEPS.indexOf(s);
export const isLast = (s: WizardStep): boolean => stepIndex(s) === WIZARD_STEPS.length - 1;
const later = (a: WizardStep, b: WizardStep): WizardStep => (stepIndex(a) >= stepIndex(b) ? a : b);

/* ------------------------------------------------------------------ problems */

export type NameProblem = 'required' | 'tooLong';
export type SkillProblem = 'nameMissing' | 'nameFormat' | 'nameTaken' | 'bodyMissing' | 'bodyTooLong' | 'descriptionTooLong';

/** A new bot may go without a name (it is "New Bot" and asks what to call it in its first chat); an edit may not. */
export function nameProblem(name: string, mode: WizardMode): NameProblem | null {
  if (name.trim().length > BOT_NAME_MAX) return 'tooLong';
  if (mode === 'edit' && !name.trim()) return 'required';
  return null;
}

export const instructionsProblem = (text: string): 'tooLong' | null => (text.length > INSTRUCTIONS_MAX ? 'tooLong' : null);

/** A folder must be a full path ('' is the bot's own folder). */
export const folderProblem = (folder: string): 'notFull' | null => (folder.trim() && !isFullPath(folder.trim()) ? 'notFull' : null);

/** What is wrong with one skill, among the bot's others (two skills can't share a folder). */
export function skillProblems(skill: SkillDraft, all: readonly SkillDraft[]): SkillProblem[] {
  const out: SkillProblem[] = [];
  const name = skill.name.trim();
  if (!name) out.push('nameMissing');
  else if (!SKILL_NAME_RE.test(name)) out.push('nameFormat');
  else if (all.some((o) => o.key !== skill.key && o.name.trim() === name)) out.push('nameTaken');
  if (skill.description.length > SKILL_DESCRIPTION_MAX) out.push('descriptionTooLong');
  if (!skill.body.trim()) out.push('bodyMissing');
  else if (skill.body.length > SKILL_BODY_MAX) out.push('bodyTooLong');
  return out;
}

/** Whether a step lets the person go on. */
export function stepOk(s: WizardState, step: WizardStep): boolean {
  switch (step) {
    case 'look': return !nameProblem(s.name, s.mode);
    case 'instructions': return !instructionsProblem(s.instructions);
    case 'skills': return s.skills.length <= SKILLS_MAX && s.skills.every((k) => skillProblems(k, s.skills).length === 0);
    case 'folder': return !folderProblem(folderOf(s));
    case 'review': return WIZARD_STEPS.slice(0, -1).every((x) => stepOk(s, x));
  }
}

/** The first step that isn't right yet, if any (the review's button and a jump ahead stop there). */
export const firstProblemStep = (s: WizardState): WizardStep | undefined => WIZARD_STEPS.slice(0, -1).find((x) => !stepOk(s, x));

/* ------------------------------------------------------------------ moving between steps */

/** Next: on to the following step when this one is right; otherwise stay and show what is wrong (a bad skill opens). */
export function goNext(s: WizardState): WizardState {
  if (!stepOk(s, s.step)) {
    const bad = s.step === 'skills' ? s.skills.find((k) => skillProblems(k, s.skills).length) : undefined;
    return { ...s, checked: true, ...(bad ? { open: bad.key } : {}) };
  }
  if (isLast(s.step)) return s;
  const step = WIZARD_STEPS[stepIndex(s.step) + 1]!;
  return { ...s, step, reached: later(s.reached, step), open: null, checked: false };
}

export function goBack(s: WizardState): WizardState {
  const i = stepIndex(s.step);
  return i === 0 ? s : { ...s, step: WIZARD_STEPS[i - 1]!, open: null, checked: false };
}

/** A step on the progress line: any step up to the furthest reached, but never past one that isn't right. */
export function canGoTo(s: WizardState, step: WizardStep): boolean {
  if (step === s.step) return true;
  if (stepIndex(step) > stepIndex(s.reached)) return false;
  return WIZARD_STEPS.slice(0, stepIndex(step)).every((x) => stepOk(s, x));
}

export function goTo(s: WizardState, step: WizardStep): WizardState {
  if (!canGoTo(s, step) || step === s.step) return s;
  return { ...s, step, open: null, checked: false };
}

/* ------------------------------------------------------------------ edits */

export const setName = (s: WizardState, name: string): WizardState => ({ ...s, name });
export const setFace = (s: WizardState, face: AvatarStyle): WizardState => ({ ...s, face });
export const setInstructions = (s: WizardState, instructions: string): WizardState => ({ ...s, instructions });

/** A file's text into the instructions: in place of none, else after what is there (nothing typed is lost). */
export function addInstructionsText(s: WizardState, text: string): WizardState {
  const add = text.replace(/\r\n/g, '\n').trim();
  if (!add) return s;
  const now = s.instructions.trimEnd();
  return { ...s, instructions: now ? `${now}\n\n${add}\n` : `${add}\n` };
}

/** As a skill's name is typed: lower case, spaces as dashes (the skill editor's own rule). */
export const skillNameInput = (raw: string): string => raw.toLowerCase().replace(/\s+/g, '-').slice(0, SKILL_NAME_MAX);

/**
 * A name a skill could have, from a file's or folder's name or a heading: lower case, letters and digits joined by
 * dashes. Empty when nothing of it fits (an Arabic name, say): the person names it.
 */
export function suggestSkillName(from: string): string {
  const s = from
    .replace(/\.(md|markdown|txt|zip)$/i, '')
    .toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, SKILL_NAME_MAX).replace(/-+$/, '');
  return SKILL_NAME_RE.test(s) && s !== 'skill' ? s : '';
}

/** A name not taken yet by the bot's other skills: `name`, else `name-2`, `name-3`… */
export function freeSkillName(name: string, all: readonly SkillDraft[], except?: string): string {
  if (!name) return name;
  const taken = new Set(all.filter((k) => k.key !== except).map((k) => k.name.trim()));
  if (!taken.has(name)) return name;
  for (let i = 2; i < 100; i++) {
    const tail = `-${i}`;
    const next = `${name.slice(0, SKILL_NAME_MAX - tail.length)}${tail}`;
    if (!taken.has(next)) return next;
  }
  return name;
}

/** Write a new skill: it opens in its editor with a template to fill. */
export function addWrittenSkill(s: WizardState, template: string): WizardState {
  if (s.skills.length >= SKILLS_MAX) return s;
  const skill: SkillDraft = { key: newSkillKey(), name: '', description: '', body: template, origin: 'written' };
  return { ...s, skills: [...s.skills, skill], open: skill.key, checked: false };
}

/** Skills read from files: added to the list, each under a name not taken yet (the list stays on screen). */
export function addUploadedSkills(s: WizardState, read: readonly Omit<SkillDraft, 'key' | 'origin'>[]): WizardState {
  const skills = [...s.skills];
  for (const r of read) {
    if (skills.length >= SKILLS_MAX) break;
    const key = newSkillKey();
    skills.push({ ...r, key, origin: 'uploaded', name: freeSkillName(r.name, skills) });
  }
  return { ...s, skills, open: null };
}

export function updateSkill(s: WizardState, key: string, patch: Partial<Pick<SkillDraft, 'name' | 'description' | 'body'>>): WizardState {
  return { ...s, skills: s.skills.map((k) => (k.key === key ? { ...k, ...patch } : k)) };
}

export const removeSkill = (s: WizardState, key: string): WizardState =>
  ({ ...s, skills: s.skills.filter((k) => k.key !== key), open: s.open === key ? null : s.open });

/** Open a skill's editor, or close it (back to the list): closing shows its problems, if it has any. */
export const openSkill = (s: WizardState, key: string | null): WizardState => ({ ...s, open: key });

/* ------------------------------------------------------------------ the folder */

/**
 * Where a new bot works unless the person picks another folder: "Labib Agents/<name>" in the computer's home folder,
 * with " 2", " 3"… when another bot already works in that one. '' when the home folder isn't known (it works in its own).
 */
export function defaultBotFolder(home: string | undefined, name: string, taken: readonly string[] = []): string {
  if (!home) return '';
  const sep = home.includes('\\') && !home.includes('/') ? '\\' : '/';
  const top = home.endsWith(sep) ? home.slice(0, -1) : home;
  const base = [top, 'Labib Agents', folderName(name.trim() || 'Agent')].join(sep);
  const used = new Set(taken.map((f) => f.toLowerCase()));
  let path = base;
  for (let n = 2; used.has(path.toLowerCase()); n++) path = `${base} ${n}`;
  return path;
}

/** The folder the bot will work in: the one chosen, else (a new bot) the default one for its name. */
export const folderOf = (s: WizardState): string =>
  s.folderSet ? s.folder.trim() : defaultBotFolder(s.place.home, s.name, s.place.taken);

/** A folder picked or typed: it no longer follows the name. */
export const setFolder = (s: WizardState, folder: string): WizardState => ({ ...s, folder, folderSet: true });

/** Back to the default: a new bot's own "Labib Agents" folder; an edited bot's own folder (''). */
export const resetFolder = (s: WizardState): WizardState =>
  (s.mode === 'create' ? { ...s, folder: '', folderSet: false } : { ...s, folder: '', folderSet: true });

/* ------------------------------------------------------------------ what changed (an edit) */

const sameFace = (a: AvatarStyle, b: AvatarStyle): boolean => JSON.stringify(a) === JSON.stringify(b);

export interface WizardChanges {
  /** the bot's own fields that changed (`bots.update`) */
  patch: { name?: string; avatarStyle?: AvatarStyle; instructions?: string; folder?: string };
  /** skills to write: new ones and ones changed (a renamed one is written under its new name) */
  save: SkillDraft[];
  /** skills to take off, by the name they have on the computer: removed, or renamed */
  remove: string[];
}

/** Everything the finish button sends: a new bot's whole draft is "changed"; an edit sends only what differs. */
export function changesOf(s: WizardState): WizardChanges {
  const before = s.before;
  const name = s.name.trim();
  const patch: WizardChanges['patch'] = {};
  if (!before || name !== before.name.trim()) patch.name = name;
  if (!before || !sameFace(s.face, before.face)) patch.avatarStyle = s.face;
  if (!before || s.instructions !== before.instructions) patch.instructions = s.instructions;
  // a new bot sends its folder when it has one; an edit sends a change ('' puts it back in its own folder)
  const folder = folderOf(s);
  if (before ? folder !== before.folder.trim() : folder) patch.folder = folder;
  const save = s.skills.filter((k) => !k.saved || k.saved.name !== k.name.trim() || k.saved.description !== k.description.trim() || k.saved.body !== k.body);
  const kept = new Set(s.skills.filter((k) => k.saved && k.saved.name === k.name.trim()).map((k) => k.saved!.name));
  // (a folder another skill is now written into is overwritten, not taken off after it)
  const writing = new Set(save.map((k) => k.name.trim()));
  const remove = (before?.skills ?? []).filter((k) => k.saved && !kept.has(k.saved.name) && !writing.has(k.saved.name)).map((k) => k.saved!.name);
  return { patch, save, remove };
}

export const hasChanges = (s: WizardState): boolean => {
  const c = changesOf(s);
  return Object.keys(c.patch).length > 0 || c.save.length > 0 || c.remove.length > 0;
};
