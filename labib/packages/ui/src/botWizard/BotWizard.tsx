/**
 * The bot wizard (the owner's ask, 2026-11-30: "creating a new agent needs, as well, bot instructions and skills. They
 * can be uploaded or written. For each agent. It's going to be like a wizard"): one dialog, five steps.
 *
 *  1. Name and look: the face picker and the name under the bot, as the old new-bot dialog had them.
 *  2. Instructions: its persona and how it works, written in the editor or read from a .md / .txt file.
 *  3. Skills: any number, each written in place (name, when to use it, its steps) or read from files: a SKILL.md, a
 *     skill folder or a .zip of skill folders (`files.ts`).
 *  4. Folder: where it works (its chats run there), chosen with the system's folder picker (`FolderField`), or typed;
 *     `~/Labib Agents/<name>` for a new bot unless another is chosen; an edited bot may go back to its own folder.
 *  5. Review, then Create (or Save, for a bot being edited).
 *
 * The window's dialog frames it (apps/desktop NewBotDialog: its title and ✕, and Back / Next / Create in its footer,
 * as `wizardFooter` says). Its text fields are its own (each line starts at its own side, in the interface's font: AppuBot's
 * Markdown editor sets Arabic in a monospace face, its letters apart), or the host's (`renderEditor`). Nothing is sent
 * before the last button (`save.ts`). Plain CSS with logical properties only (wizard.css), so it reads right to left in Arabic.
 */
import { useId, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { t, tn } from '@appubot/chat-core';
import { LabibAvatar, type AvatarStyle } from '@labib/avatar';
import { LabibAgentBadge } from '../labibAgent';
import { FacePicker } from '../FacePicker';
import { FolderField, PathText, type BrowseFolder } from '../FolderField';
import { useFaceForName } from '../faceForName';
import { useLang } from '../lang';
import { SKILL_ACCEPT, TEXT_ACCEPT, pickedFile, readInstructionsFile, readSkillUploads, type UploadProblem } from './files';
import {
  BOT_NAME_MAX, INSTRUCTIONS_MAX, SKILL_DESCRIPTION_MAX, SKILLS_MAX, SKILL_NAME_MAX, WIZARD_STEPS,
  addInstructionsText, addUploadedSkills, addWrittenSkill, canGoTo, changesOf, defaultBotFolder, folderOf, goTo, instructionsProblem, nameProblem,
  openSkill, removeSkill, resetFolder, setFace, setFolder, setInstructions, setName, skillNameInput, skillProblems, stepIndex, updateSkill,
  type SkillDraft, type SkillProblem, type WizardState, type WizardStep,
} from './model';
import '../ui.css';
import './wizard.css';

export type WizardUpdate = (f: (s: WizardState) => WizardState) => void;

/** The window's Markdown editor (the side panel's and the skill dialog's), or a plain field where there is none. */
export interface EditorProps {
  value: string;
  onChange: (value: string) => void;
  label: string;
  ariaLabel: string;
  placeholder?: string;
  className?: string;
  /** the bot's colour */
  accent?: string;
}
export type RenderEditor = (p: EditorProps) => ReactNode;

const plainEditor: RenderEditor = (p) => (
  <textarea
    className={`lb-wz-textarea ${p.className ?? ''}`} dir="auto" value={p.value} placeholder={p.placeholder}
    aria-label={p.ariaLabel} onChange={(e) => p.onChange(e.target.value)} spellCheck
  />
);

const STEP_KEY: Record<WizardStep, string> = {
  look: 'labib.wizard.step.look', instructions: 'labib.wizard.step.instructions', skills: 'labib.wizard.step.skills', folder: 'labib.wizard.step.folder', review: 'labib.wizard.step.review',
};
export const stepLabel = (s: WizardStep): string => t(STEP_KEY[s]);

/** The dialog's footer, in words: what Back and the main button do on this step. */
export function wizardFooter(s: WizardState, busy: boolean): { back: boolean; primary: string; finish: boolean } {
  const finish = s.step === 'review';
  const create = s.mode === 'create';
  return {
    back: stepIndex(s.step) > 0,
    finish,
    primary: finish
      ? (busy ? t(create ? 'labib.wizard.creating' : 'labib.wizard.saving') : t(create ? 'labib.wizard.create' : 'labib.wizard.save'))
      : t('labib.wizard.next'),
  };
}

/* ------------------------------------------------------------------ the progress line */

export function WizardProgress({ state, update }: { state: WizardState; update: WizardUpdate }) {
  const now = stepIndex(state.step);
  return (
    <nav className="lb-wz-progress" aria-label={t('labib.wizard.steps')}>
      <ol>
        {WIZARD_STEPS.map((step, i) => {
          const status = i < now ? 'done' : i === now ? 'current' : 'todo';
          const reachable = canGoTo(state, step);
          return (
            <li key={step} data-status={status}>
              <button
                type="button" disabled={!reachable} aria-current={i === now ? 'step' : undefined}
                aria-label={`${stepLabel(step)}, ${t('labib.wizard.stepOf', { n: i + 1, total: WIZARD_STEPS.length })}`}
                onClick={() => update((s) => goTo(s, step))}
              >
                <span className="lb-wz-dot" aria-hidden>{status === 'done' ? <Check /> : i + 1}</span>
                <span className="lb-wz-step-label">{stepLabel(step)}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

const Check = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden><path d="M2.5 6.2 5 8.6l4.5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
const DiceIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
    <rect x="2" y="2" width="12" height="12" rx="3" fill="none" stroke="currentColor" strokeWidth="1.4" />
    <circle cx="5.5" cy="5.5" r="1" fill="currentColor" /><circle cx="10.5" cy="10.5" r="1" fill="currentColor" /><circle cx="8" cy="8" r="1" fill="currentColor" />
  </svg>
);

/* ------------------------------------------------------------------ the steps */

export interface WizardBodyProps {
  state: WizardState;
  update: WizardUpdate;
  /** another random name for the dice (a new bot) */
  rerollName?: () => string;
  renderEditor?: RenderEditor;
  /** the bot's skills are still being read (an edit) */
  loading?: boolean;
  /** the finish button's failure, shown above the footer */
  error?: string | null;
  /** the bot's colour, for the editors */
  accent?: string;
  /** the system's folder picker; absent when the computer on screen is another one (its folders are listed: `browseFolder`) */
  pickFolder?: () => Promise<string | null>;
  browseFolder?: BrowseFolder;
  /** an edited bot's own folder (where it works with no folder of its own) */
  ownFolder?: string;
  /** Labib's own agent (item 49): its name is shown, not edited, with the badge and a line saying why */
  nameLocked?: boolean;
}

export function WizardBody(p: WizardBodyProps) {
  const lang = useLang(); // draws again in the other language
  const { state } = p;
  // a man's name wears a man's face, a woman's a woman's
  useFaceForName(state.name, state.face, (face) => p.update((s) => setFace(s, face)));
  return (
    <div className="lb-wz" data-step={state.step} data-lang={lang}>
      <WizardProgress state={state} update={p.update} />
      <div className="lb-wz-page">
        {state.step === 'look' ? <LookStep {...p} /> : null}
        {state.step === 'instructions' ? <InstructionsStep {...p} /> : null}
        {state.step === 'skills' ? <SkillsStep {...p} /> : null}
        {state.step === 'folder' ? <FolderStep {...p} /> : null}
        {state.step === 'review' ? <ReviewStep {...p} /> : null}
      </div>
      {p.error ? <p className="lb-error lb-wz-error" role="alert">{p.error}</p> : null}
    </div>
  );
}

function LookStep({ state, update, rerollName, nameLocked }: WizardBodyProps) {
  const problem = state.checked && !nameLocked ? nameProblem(state.name, state.mode) : null;
  const errId = useId();
  return (
    <div className="lb-wz-look">
      <div className="lb-wz-hero">
        <LabibAvatar style={state.face} size={88} animate />
      </div>
      {nameLocked ? (
        // Labib's own agent: its name as text with the badge, and why under it (item 49); the core refuses a new one too
        <div className="lb-wz-name lb-wz-name-fixed">
          <span dir="auto">{state.name}</span>
          <LabibAgentBadge size={16} />
        </div>
      ) : (
        <div className="lb-wz-name">
          <input
            autoFocus data-autofocus value={state.name} maxLength={BOT_NAME_MAX}
            onChange={(e) => update((s) => setName(s, e.target.value))}
            onFocus={(e) => e.currentTarget.select()}
            placeholder={t('labib.wizard.name.placeholder')} aria-label={t('labib.wizard.name.label')}
            aria-invalid={!!problem} aria-describedby={problem ? errId : undefined} dir="auto"
          />
          {rerollName ? (
            <button type="button" className="lb-wz-icon" aria-label={t('labib.wizard.name.reroll')} title={t('labib.wizard.name.reroll')}
              onClick={() => update((s) => setName(s, rerollName()))}>
              <DiceIcon />
            </button>
          ) : null}
        </div>
      )}
      {problem ? <p id={errId} className="lb-error lb-wz-center">{t(`labib.wizard.name.${problem}`, { max: BOT_NAME_MAX })}</p> : null}
      {nameLocked ? <p id={`${errId}-fixed`} className="lb-muted lb-wz-center">{t('labib.labibAgent.nameFixed')}</p> : null}
      {/* the face picker scrolls inside the page, so the dialog keeps its size */}
      <div className="lb-wz-faces">
        <FacePicker value={state.face} name={state.name} onChange={(face: AvatarStyle) => update((s) => setFace(s, face))} />
      </div>
    </div>
  );
}

/** A hidden file field and the button that opens it. */
function UploadButton({ label, accept, multiple, folder, onFiles }: { label: string; accept?: string; multiple?: boolean; folder?: boolean; onFiles: (files: File[]) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ''; // the same file again is a new pick
    if (files.length) onFiles(files);
  };
  return (
    <>
      <button type="button" className="lb-btn" onClick={() => ref.current?.click()}>
        <UploadIcon />
        {label}
      </button>
      <input
        ref={ref} type="file" hidden tabIndex={-1} aria-hidden accept={accept} multiple={multiple} onChange={pick}
        {...(folder ? { webkitdirectory: '', directory: '' } as Record<string, string> : {})}
      />
    </>
  );
}

const UploadIcon = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden><path d="M8 11V3M4.5 6.5 8 3l3.5 3.5M3 13h10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
const PlusIcon = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden><path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
);

const problemText = (p: UploadProblem, textOnly = false): string =>
  t(`labib.wizard.upload.${p.reason === 'kind' && textOnly ? 'kindText' : p.reason}`, { file: p.file });

function InstructionsStep({ state, update, renderEditor = plainEditor, accent }: WizardBodyProps) {
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const tooLong = instructionsProblem(state.instructions);
  const upload = async (files: File[]) => {
    const f = files[0]!;
    const r = await readInstructionsFile(pickedFile(f));
    if ('problem' in r) { setNote({ ok: false, text: problemText(r.problem, true) }); return; }
    update((s) => addInstructionsText(s, r.text));
    setNote({ ok: true, text: t('labib.wizard.instructions.loaded', { file: f.name }) });
  };
  return (
    <div className="lb-wz-fill">
      <div className="lb-wz-head">
        <div>
          <h3 className="lb-title">{t('labib.wizard.instructions.heading')}</h3>
          <p className="lb-muted">{t('labib.wizard.instructions.hint')}</p>
        </div>
        <UploadButton label={t('labib.wizard.instructions.upload')} accept={TEXT_ACCEPT} onFiles={(f) => void upload(f)} />
      </div>
      {renderEditor({
        value: state.instructions,
        onChange: (v) => update((s) => setInstructions(s, v)),
        label: 'Markdown',
        ariaLabel: t('labib.wizard.instructions.label'),
        placeholder: t('labib.wizard.instructions.placeholder'),
        className: 'lb-wz-editor',
        ...(accent ? { accent } : {}),
      })}
      {tooLong
        ? <p className="lb-error" role="alert">{t('labib.wizard.instructions.tooLong', { max: INSTRUCTIONS_MAX.toLocaleString() })}</p>
        : note ? <p className={note.ok ? 'lb-muted lb-wz-note' : 'lb-error'} role="status">{note.text}</p>
          : <p className="lb-muted lb-wz-note">{t('labib.wizard.instructions.optional')}</p>}
    </div>
  );
}

const originText = (k: SkillDraft): string =>
  k.taught ? t('labib.wizard.skills.taught')
    : k.origin === 'saved' ? t('labib.wizard.skills.saved')
      : k.origin === 'uploaded' && k.fileName ? t('labib.wizard.skills.from', { file: k.fileName })
        : t('labib.wizard.skills.written');

const PROBLEM_KEY: Record<SkillProblem, string> = {
  nameMissing: 'labib.wizard.problem.nameMissing', nameFormat: 'labib.wizard.problem.nameFormat', nameTaken: 'labib.wizard.problem.nameTaken',
  bodyMissing: 'labib.wizard.problem.bodyMissing', bodyTooLong: 'labib.wizard.problem.bodyTooLong', descriptionTooLong: 'labib.wizard.problem.descriptionTooLong',
};

function SkillsStep(p: WizardBodyProps) {
  const { state, update, loading } = p;
  const [notes, setNotes] = useState<string[]>([]);
  const open = state.skills.find((k) => k.key === state.open);
  if (open) return <SkillEditor {...p} skill={open} />;
  const full = state.skills.length >= SKILLS_MAX;
  const upload = async (files: File[]) => {
    const { skills, problems } = await readSkillUploads(files.map(pickedFile));
    update((s) => addUploadedSkills(s, skills));
    setNotes(problems.map((x) => problemText(x)));
  };
  return (
    <div className="lb-wz-fill">
      <div className="lb-wz-head">
        <div>
          <h3 className="lb-title">{t('labib.wizard.skills.heading')}</h3>
          <p className="lb-muted">{t('labib.wizard.skills.hint')}</p>
        </div>
      </div>
      <div className="lb-wz-actions">
        <button type="button" className="lb-btn" disabled={full || loading} onClick={() => update((s) => addWrittenSkill(s, t('labib.wizard.skills.template')))}>
          <PlusIcon />
          {t('labib.wizard.skills.write')}
        </button>
        {!full && !loading ? (
          <>
            <UploadButton label={t('labib.wizard.skills.uploadFiles')} accept={SKILL_ACCEPT} multiple onFiles={(f) => void upload(f)} />
            <UploadButton label={t('labib.wizard.skills.uploadFolder')} folder onFiles={(f) => void upload(f)} />
          </>
        ) : null}
      </div>
      {notes.length ? <ul className="lb-wz-notes" role="alert">{notes.map((n) => <li key={n} className="lb-error">{n}</li>)}</ul> : null}
      {full ? <p className="lb-muted lb-wz-note">{t('labib.wizard.skills.max', { max: SKILLS_MAX })}</p> : null}
      <div className="lb-wz-list">
        {loading ? <p className="lb-muted lb-wz-empty" role="status">{t('labib.wizard.loading')}</p>
          : !state.skills.length ? <p className="lb-muted lb-wz-empty">{t('labib.wizard.skills.empty')}</p>
            : state.skills.map((k) => {
              const problems = skillProblems(k, state.skills);
              const name = k.name.trim() || t('labib.wizard.skills.untitled');
              return (
                <div key={k.key} className="lb-wz-skill" data-invalid={state.checked && problems.length ? 'true' : undefined}>
                  <div className="lb-wz-skill-text">
                    <span className="lb-wz-skill-name" dir="ltr">{name}</span>
                    {k.description.trim() ? <span className="lb-wz-skill-desc" dir="auto">{k.description.trim()}</span> : null}
                    <span className="lb-wz-skill-meta">
                      {originText(k)}
                      {k.leftOut ? ` · ${tn('labib.wizard.skills.leftOut', k.leftOut)}` : ''}
                    </span>
                    {problems.length ? <span className="lb-error">{problems.map((x) => t(PROBLEM_KEY[x])).join(' ')}</span> : null}
                  </div>
                  <button type="button" className="lb-btn" data-variant="ghost" aria-label={t('labib.wizard.skills.editNamed', { name })} onClick={() => update((s) => openSkill(s, k.key))}>
                    {t('labib.wizard.skills.edit')}
                  </button>
                  <button type="button" className="lb-btn" data-variant="ghost" aria-label={t('labib.wizard.skills.removeNamed', { name })} onClick={() => update((s) => removeSkill(s, k.key))}>
                    {t('labib.wizard.skills.remove')}
                  </button>
                </div>
              );
            })}
      </div>
    </div>
  );
}

function SkillEditor({ state, update, skill, renderEditor = plainEditor, accent }: WizardBodyProps & { skill: SkillDraft }) {
  const [left, setLeft] = useState(false); // the name field was left: its problem shows
  const problems = skillProblems(skill, state.skills);
  const show = (x: SkillProblem) => (state.checked || left) && problems.includes(x);
  const nameProblem = (['nameMissing', 'nameFormat', 'nameTaken'] as const).find(show);
  const id = useId();
  const set = (patch: Partial<Pick<SkillDraft, 'name' | 'description' | 'body'>>) => update((s) => updateSkill(s, skill.key, patch));
  return (
    <div className="lb-wz-fill lb-wz-editing">
      <div className="lb-wz-row">
        <label className="lb-wz-field">
          <span className="lb-label">{t('labib.wizard.skills.name')}</span>
          <input
            className="lb-field lb-wz-mono" dir="ltr" autoFocus value={skill.name} maxLength={SKILL_NAME_MAX} placeholder="file-monthly-invoices"
            onChange={(e) => set({ name: skillNameInput(e.target.value) })} onBlur={() => setLeft(true)}
            aria-invalid={!!nameProblem} aria-describedby={`${id}-name`}
          />
          <span id={`${id}-name`} className={nameProblem ? 'lb-error lb-wz-hint' : 'lb-muted lb-wz-hint'}>
            {nameProblem ? t(PROBLEM_KEY[nameProblem]) : t('labib.wizard.skills.nameHint')}
          </span>
        </label>
        <label className="lb-wz-field">
          <span className="lb-label">{t('labib.wizard.skills.description')}</span>
          <input
            className="lb-field" dir="auto" value={skill.description} maxLength={SKILL_DESCRIPTION_MAX + 40}
            placeholder={t('labib.wizard.skills.descriptionPlaceholder')} onChange={(e) => set({ description: e.target.value })}
            aria-describedby={`${id}-desc`}
          />
          <span id={`${id}-desc`} className={show('descriptionTooLong') ? 'lb-error lb-wz-hint' : 'lb-muted lb-wz-hint'}>
            {show('descriptionTooLong') ? t(PROBLEM_KEY.descriptionTooLong) : t('labib.wizard.skills.descriptionHint')}
          </span>
        </label>
      </div>
      {renderEditor({
        value: skill.body, onChange: (body) => set({ body }), label: 'SKILL.md', ariaLabel: t('labib.wizard.skills.body'),
        className: 'lb-wz-editor', ...(accent ? { accent } : {}),
      })}
      <div className="lb-wz-row lb-wz-end">
        {show('bodyMissing') || show('bodyTooLong')
          ? <span className="lb-error" role="alert">{t(PROBLEM_KEY[show('bodyMissing') ? 'bodyMissing' : 'bodyTooLong'])}</span>
          : skill.leftOut ? <span className="lb-muted lb-wz-note">{tn('labib.wizard.skills.leftOut', skill.leftOut)}</span> : null}
        <span className="lb-spacer" />
        <button type="button" className="lb-btn" data-variant="ghost" onClick={() => update((s) => removeSkill(s, skill.key))}>{t('labib.wizard.skills.remove')}</button>
        <button
          type="button" className="lb-btn"
          onClick={() => { if (problems.length) { setLeft(true); update((s) => ({ ...s, checked: true })); } else update((s) => openSkill(s, null)); }}
        >
          {t('labib.wizard.skills.done')}
        </button>
      </div>
    </div>
  );
}

function FolderStep({ state, update, pickFolder, browseFolder, ownFolder }: WizardBodyProps) {
  const create = state.mode === 'create';
  const folder = folderOf(state);
  const fallback = create ? defaultBotFolder(state.place.home, state.name, state.place.taken) : '';
  const moved = !create && state.before && folder !== state.before.folder.trim();
  return (
    <div className="lb-wz-fill lb-wz-folder">
      <div className="lb-wz-head">
        <div>
          <h3 className="lb-title">{t('labib.wizard.folder.heading')}</h3>
          <p className="lb-muted">{t('labib.wizard.folder.hint')}</p>
        </div>
      </div>
      <FolderField
        value={folder} label={t('labib.wizard.folder.label')} checked={state.checked}
        onChange={(v) => update((s) => setFolder(s, v))}
        {...(pickFolder ? { pick: pickFolder } : {})} {...(browseFolder ? { browse: browseFolder } : {})}
        {...(ownFolder ? { emptyPath: ownFolder } : {})}
      />
      {/* back to the default: a new bot's own folder under "Labib Agents", an edited bot's own folder */}
      {create && fallback && folder !== fallback ? (
        <button type="button" className="lb-link lb-wz-reset" onClick={() => update(resetFolder)}>{t('labib.wizard.folder.useDefault')}</button>
      ) : !create && folder ? (
        <button type="button" className="lb-link lb-wz-reset" onClick={() => update(resetFolder)}>{t('labib.wizard.folder.useOwn')}</button>
      ) : null}
      <p className="lb-muted lb-wz-note">
        {!folder ? t('labib.wizard.folder.ownNote') : `${t('labib.wizard.folder.new')} ${t('labib.wizard.folder.keeps')}`}
        {moved ? ` ${t('labib.wizard.folder.moves')}` : ''}
      </p>
    </div>
  );
}

/** The first lines of the instructions, for the review. */
const preview = (text: string, lines = 4): string => {
  const all = text.trim().split('\n').filter((l) => l.trim());
  return all.slice(0, lines).join('\n') + (all.length > lines ? '\n…' : '');
};

function ReviewStep({ state, update, ownFolder }: WizardBodyProps) {
  const folder = folderOf(state);
  const create = state.mode === 'create';
  const changes = create ? null : changesOf(state);
  const nothing = changes && !Object.keys(changes.patch).length && !changes.save.length && !changes.remove.length;
  const change = (step: WizardStep) => (
    <button type="button" className="lb-btn lb-wz-change" data-variant="ghost" aria-label={t('labib.wizard.review.changeNamed', { step: stepLabel(step) })} onClick={() => update((s) => goTo(s, step))}>
      {t('labib.wizard.review.change')}
    </button>
  );
  return (
    <div className="lb-wz-fill lb-wz-review">
      <h3 className="lb-title">{t(create ? 'labib.wizard.review.heading.create' : 'labib.wizard.review.heading.edit')}</h3>
      <section className="lb-wz-card lb-wz-who">
        <LabibAvatar style={state.face} size={56} animate />
        <div className="lb-wz-who-text">
          {state.name.trim() ? <strong dir="auto">{state.name.trim()}</strong> : <span className="lb-muted">{t('labib.wizard.review.unnamed')}</span>}
        </div>
        {change('look')}
      </section>
      <section className="lb-wz-card">
        <div className="lb-wz-card-head">
          <span className="lb-label">{t('labib.wizard.review.instructions')}</span>
          {change('instructions')}
        </div>
        {state.instructions.trim()
          ? <pre className="lb-wz-quote" dir="auto">{preview(state.instructions)}</pre>
          : <p className="lb-muted">{t(create ? 'labib.wizard.review.noInstructions' : 'labib.wizard.review.noInstructionsEdit')}</p>}
      </section>
      <section className="lb-wz-card">
        <div className="lb-wz-card-head">
          <span className="lb-label">{t('labib.wizard.review.skills')}{state.skills.length ? ` · ${tn('labib.wizard.skills.count', state.skills.length)}` : ''}</span>
          {change('skills')}
        </div>
        {state.skills.length ? (
          <ul className="lb-wz-chips">
            {state.skills.map((k) => <li key={k.key} dir="ltr">{k.name.trim()}</li>)}
          </ul>
        ) : <p className="lb-muted">{t('labib.wizard.review.noSkills')}</p>}
        {changes?.remove.length ? <p className="lb-muted lb-wz-note">{tn('labib.wizard.review.removed', changes.remove.length)}</p> : null}
      </section>
      <section className="lb-wz-card">
        <div className="lb-wz-card-head">
          <span className="lb-label">{t('labib.wizard.review.folder')}</span>
          {change('folder')}
        </div>
        {folder ? <PathText path={folder} /> : (
          <>
            <p className="lb-muted">{t('labib.wizard.review.ownFolder')}</p>
            {ownFolder ? <PathText path={ownFolder} /> : null}
          </>
        )}
      </section>
      <p className="lb-muted lb-wz-note">{create ? t('labib.wizard.review.greets') : nothing ? t('labib.wizard.review.noChanges') : ''}</p>
    </div>
  );
}
