/**
 * Learning from conversations in the window (the core's side is `@labib/learning`):
 *  - `LearnedNotice`: the chat's quiet line about what the bot just learned, with Undo (a `system` part with `learned`;
 *    AppuBot's `Notices.tsx` hands such a part here); a lesson that waits for the person is a `Suggestion` there
 *  - `Suggestion`: a lesson or a skill nothing was written of yet, with the person's own words it comes from (a skill:
 *    its text, and the text it would replace), and Keep, Edit and Discard
 *  - `LearnedList`: how often the bot is corrected, what waits, what it learned on its own, each removable, and its
 *    "Learn from conversations" switch, under its memory (AppuBot's `MemoryPanel.tsx`)
 *  - `LearningSwitch`: the one switch for every bot (Settings › Instructions)
 * Each takes the window's gateway call (`call`, which shows its own error and answers undefined). Plain CSS on AppuBot's
 * tokens with logical properties (ui.css), so it reads right to left in Arabic.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '@appubot/chat-core';
import type { LearnedItem, LearningState, MethodParams, MethodResult, Part } from '@appubot/protocol';
import { useLang } from './lang';
import './ui.css';

type LearningMethod = 'learning.get' | 'learning.update' | 'learning.undo' | 'learning.keep' | 'learning.discard';
/** one call of the window's gateway (lib/actions `call`): undefined when it failed (it said so itself) */
export type LearningCall = <M extends LearningMethod>(method: M, params: MethodParams<M>) => Promise<MethodResult<M> | undefined>;

// a lesson learned or undone anywhere in the window: the lists read again
const listeners = new Set<() => void>();
let pendingChange: ReturnType<typeof setTimeout> | undefined;
/** told once for a burst (a chat's history full of lines mounts at once) */
const changed = (): void => {
  clearTimeout(pendingChange);
  pendingChange = setTimeout(() => { for (const l of listeners) l(); }, 150);
};
function useChanged(fn: () => void): void {
  useEffect(() => {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }, [fn]);
}

type Learned = NonNullable<Extract<Part, { type: 'system' }>['learned']>;
type LearnedPart = Extract<Part, { type: 'system' }> & { learned: Learned };

/** The chat's line: "Learned: …" and Undo; once undone, it says so. One that waits is a `Suggestion`. */
export function LearnedNotice({ part, call, icon }: { part: LearnedPart; call: LearningCall; icon?: ReactNode }) {
  useLang();
  const [busy, setBusy] = useState(false);
  // what the person just did here, until the chat's own line says so
  const [done, setDone] = useState<Pick<LearnedItem, 'text' | 'status' | 'undoneAt'> | null>(null);
  useEffect(() => { setDone(null); }, [part]);
  const undone = done ? !!done.undoneAt : !!part.learned.undone;
  const status = done ? done.status : part.learned.status;
  // a new line in a chat, or one that changed: the lists under the memory read again
  useEffect(() => { changed(); }, [part.learned.id, part.learned.status, part.learned.undone]);
  // the lesson's own words are after "Learned: ", "Suggested skill: "… in the part's text (the core writes them so)
  const skill = /^(?:Learned a|Suggested) skill: /.test(part.text);
  const lesson = done?.text ?? part.text.replace(/^(?:Learned(?: a skill)?|Suggested (?:lesson|skill)): /, '').replace(/ \((?:undone|discarded)\)$/, '');
  const undo = async () => {
    setBusy(true);
    const r = await call('learning.undo', { id: part.learned.id });
    setBusy(false);
    if (r) { setDone(r.item); changed(); }
  };
  if (status === 'waiting') {
    return <Suggestion id={part.learned.id} skill={skill} lesson={lesson} quote={part.learned.quote} call={call} icon={icon} onDone={setDone} />;
  }
  return (
    <p className="lb-learned" data-undone={undone || undefined} role="status">
      {icon ? <span className="lb-learned-icon" aria-hidden>{icon}</span> : null}
      <span className="lb-learned-text selectable" dir="auto">
        {t(skill ? 'labib.learn.skillLine' : 'labib.learn.line', { lesson })}
      </span>
      {undone
        ? <span className="lb-learned-state">{t(status === 'discarded' ? 'labib.learn.discarded' : 'labib.learn.undone')}</span>
        : <button type="button" className="lb-link" disabled={busy} onClick={() => void undo()}>{t('labib.learn.undo')}</button>}
    </p>
  );
}

/**
 * A lesson, or a skill, that waits for the person: nothing of it is written before Keep. `item`: what the list has of
 * it already (else a skill's text is read, as the chat's line carries only its name).
 */
export function Suggestion({ id, skill, lesson, quote, item, call, icon, onDone }: {
  id: string; skill: boolean; lesson: string; quote?: string | undefined; item?: LearnedItem; call: LearningCall; icon?: ReactNode;
  onDone?: (item: LearnedItem) => void;
}) {
  useLang();
  const [busy, setBusy] = useState(false);
  const [proposal, setProposal] = useState(item?.proposal);
  const [draft, setDraft] = useState<string | null>(null);
  const read = skill && !item?.proposal;
  useEffect(() => { if (item?.proposal) setProposal(item.proposal); }, [item?.proposal]);
  useEffect(() => {
    let gone = false;
    if (read) void call('learning.get', { id }).then((r) => { if (!gone && r) setProposal(r.items[0]?.proposal); });
    return () => { gone = true; };
  }, [read, id, lesson, call]);
  const answer = async (method: 'learning.keep' | 'learning.discard', text?: string) => {
    setBusy(true);
    const r = method === 'learning.keep' ? await call(method, { id, ...(text !== undefined ? { text } : {}) }) : await call(method, { id });
    setBusy(false);
    if (r) { setDraft(null); onDone?.(r.item); changed(); }
  };
  const change = !!proposal?.before;
  const title = t(!skill ? 'labib.learn.suggested' : change ? 'labib.learn.suggestedChange' : 'labib.learn.suggestedSkill');
  return (
    <div className="lb-suggest" role="group" aria-label={`${title}: ${lesson}`}>
      <div className="lb-suggest-head">
        {icon ? <span className="lb-learned-icon" aria-hidden>{icon}</span> : null}
        <span className="lb-suggest-title">{title}</span>
      </div>
      {draft === null || skill ? <p className="lb-suggest-lesson selectable" dir="auto">{lesson}</p> : null}
      {quote && draft === null ? <p className="lb-suggest-quote selectable" dir="auto">{t('labib.learn.quote', { quote })}</p> : null}
      {draft !== null ? (
        <textarea
          className="lb-field lb-suggest-edit" dir="auto" placeholder=" " autoFocus rows={skill ? 8 : 2} value={draft} aria-label={t('labib.learn.editLabel')}
          onChange={(e) => setDraft(e.target.value)}
        />
      ) : proposal ? (
        <>
          {proposal.before ? <SkillText label={t('labib.learn.skillNow')} text={proposal.before.body} /> : null}
          <SkillText {...(proposal.before ? { label: t('labib.learn.skillAfter') } : {})} text={proposal.body} />
        </>
      ) : null}
      <div className="lb-suggest-actions">
        <button
          type="button" className="lb-btn" data-variant="primary" disabled={busy || (draft !== null && !draft.trim())}
          onClick={() => void answer('learning.keep', draft ?? undefined)}
        >
          {t('labib.learn.keep')}
        </button>
        {draft !== null ? <button type="button" className="lb-btn" data-variant="ghost" disabled={busy} onClick={() => setDraft(null)}>{t('common.cancel')}</button> : (
          <>
            <button type="button" className="lb-btn" disabled={busy || (skill && !proposal)} onClick={() => setDraft(skill ? proposal?.body ?? '' : lesson)}>{t('labib.learn.edit')}</button>
            <button type="button" className="lb-btn" data-variant="ghost" disabled={busy} onClick={() => void answer('learning.discard')}>{t('labib.learn.discard')}</button>
          </>
        )}
      </div>
    </div>
  );
}

function SkillText({ label, text }: { label?: string; text: string }) {
  return (
    <div className="lb-suggest-skill">
      {label ? <span className="lb-suggest-label">{label}</span> : null}
      <pre className="selectable" dir="auto" tabIndex={0}>{text}</pre>
    </div>
  );
}

/** the fewest requests on each side that say anything about a change */
const ENOUGH = 20;
/** How often the bot was corrected: the last seven days against the 28 before; undefined with nothing to count. */
export function correctionsLine(weeks: LearningState['corrections']): string | undefined {
  const sum = (l: NonNullable<LearningState['corrections']>) => l.reduce((a, w) => ({ requests: a.requests + w.requests, corrected: a.corrected + w.corrected }), { requests: 0, corrected: 0 });
  const now = sum((weeks ?? []).slice(-1));
  const before = sum((weeks ?? []).slice(-5, -1));
  if (!now.requests && !before.requests) return undefined;
  if (now.requests < ENOUGH || before.requests < ENOUGH) {
    return t('labib.learn.correctedFew', { corrected: now.corrected + before.corrected, requests: now.requests + before.requests });
  }
  const per100 = (s: { requests: number; corrected: number }) => Math.round((100 * s.corrected) / s.requests);
  return t('labib.learn.corrected', { now: per100(now), before: per100(before) });
}

/** Whether a chat part is a learned line (for `Notices.tsx`). */
export const isLearnedPart = (part: Part): part is LearnedPart => part.type === 'system' && !!(part as { learned?: unknown }).learned;

function Switch({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (on: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <label className="lb-switch-row">
      <span className="lb-switch-words">
        <span className="lb-switch-label">{label}</span>
        {hint ? <span className="lb-switch-hint">{hint}</span> : null}
      </span>
      <button type="button" role="switch" aria-checked={checked} aria-label={label} className="lb-switch" disabled={disabled} onClick={() => onChange(!checked)}>
        <span className="lb-switch-knob" />
      </button>
    </label>
  );
}

/** What waits for the person, what the bot learned on its own (newest first), each removable, and its switch. `onChanged`: its memory changed. */
export function LearnedList({ botId, botName, call, onChanged }: { botId: string; botName: string; call: LearningCall; onChanged?: () => void }) {
  useLang();
  const [state, setState] = useState<LearningState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await call('learning.get', { botId });
    if (r) setState(r);
  }, [botId, call]);
  useEffect(() => { setState(null); void load(); }, [load]);
  const told = useRef(onChanged);
  told.current = onChanged;
  const reload = useCallback(() => { void load(); told.current?.(); }, [load]);
  useChanged(reload);

  if (!state) return null;
  const learn = state.bot?.learn ?? true;
  const kept = state.items.filter((i) => !i.undoneAt && !i.status);
  const waiting = state.items.filter((i) => i.status === 'waiting');
  const corrected = correctionsLine(state.corrections);
  const toggle = async (on: boolean) => {
    const r = await call('learning.update', { botId, learn: on });
    if (r) setState(r);
  };
  const remove = async (item: LearnedItem) => {
    setBusy(item.id);
    const r = await call('learning.undo', { id: item.id });
    setBusy(null);
    if (r) changed();
  };
  return (
    <section className="lb-learned-list" aria-label={t('labib.learn.listTitle')}>
      <Switch
        checked={learn && state.enabled} disabled={!state.enabled} onChange={(on) => void toggle(on)}
        label={t('labib.learn.botSwitch')}
        hint={state.enabled ? t('labib.learn.botHint', { name: botName }) : t('labib.learn.offEverywhere')}
      />
      {corrected ? <p className="lb-learned-rate" title={t('labib.learn.correctedHint')}>{corrected}</p> : null}
      {waiting.length ? (
        <>
          <h4 className="lb-label">{t('labib.learn.waitingTitle')}</h4>
          <div className="lb-learned-waiting">
            {waiting.map((item) => <Suggestion key={item.id} id={item.id} skill={item.kind === 'skill'} lesson={item.text} quote={item.quote} item={item} call={call} />)}
          </div>
        </>
      ) : null}
      {kept.length ? (
        <>
          <h4 className="lb-label">{t('labib.learn.listTitle')}</h4>
          <ul className="lb-learned-items">
            {kept.slice(0, 30).map((item) => (
              <li key={item.id}>
                <span className="lb-learned-item-text" dir="auto">{item.kind === 'skill' ? t('labib.learn.skillItem', { lesson: item.text }) : item.text}</span>
                <button type="button" className="lb-link" disabled={busy === item.id} onClick={() => void remove(item)} aria-label={t('labib.learn.removeItem', { lesson: item.text })}>
                  {t('labib.learn.remove')}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

/** The one switch: no bot learns on its own while it is off. */
export function LearningSwitch({ call }: { call: LearningCall }) {
  useLang();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => { void call('learning.get', {}).then((r) => { if (r) setEnabled(r.enabled); }); }, [call]);
  if (enabled === null) return null;
  return (
    <div className="lb-learning-switch">
      <Switch
        checked={enabled}
        onChange={(on) => void call('learning.update', { enabled: on }).then((r) => { if (r) { setEnabled(r.enabled); changed(); } })}
        label={t('labib.learn.globalSwitch')}
        hint={t('labib.learn.globalHint')}
      />
    </div>
  );
}
