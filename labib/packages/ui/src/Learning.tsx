/**
 * Learning from conversations in the window (the core's side is `@labib/learning`):
 *  - `LearnedNotice`: the chat's quiet line about what the bot just learned, with Undo (a `system` part with `learned`;
 *    AppuBot's `Notices.tsx` hands such a part here)
 *  - `LearnedList`: what the bot learned on its own, each removable, and its "Learn from conversations" switch, under its
 *    memory (AppuBot's `MemoryPanel.tsx`)
 *  - `LearningSwitch`: the one switch for every bot (Settings › Instructions)
 * Each takes the window's gateway call (`call`, which shows its own error and answers undefined). Plain CSS on AppuBot's
 * tokens with logical properties (ui.css), so it reads right to left in Arabic.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '@appubot/chat-core';
import type { LearnedItem, LearningState, MethodParams, MethodResult, Part } from '@appubot/protocol';
import { useLang } from './lang';
import './ui.css';

type LearningMethod = 'learning.get' | 'learning.update' | 'learning.undo';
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

type LearnedPart = Extract<Part, { type: 'system' }> & { learned: { id: string; undone?: boolean } };

/** The chat's line: "Learned: …" and Undo; once undone, it says so. */
export function LearnedNotice({ part, call, icon }: { part: LearnedPart; call: LearningCall; icon?: ReactNode }) {
  useLang();
  const [busy, setBusy] = useState(false);
  const [undone, setUndone] = useState(!!part.learned.undone);
  useEffect(() => { setUndone(!!part.learned.undone); }, [part.learned.undone]);
  // a new line in a chat: the lists under the memory read again
  useEffect(() => { changed(); }, [part.learned.id]);
  // the lesson's own words are after "Learned: " / "Learned a skill: " in the part's text (the core writes them so)
  const skill = /^Learned a skill: /.test(part.text);
  const lesson = part.text.replace(/^Learned(?: a skill)?: /, '').replace(/ \(undone\)$/, '');
  const undo = async () => {
    setBusy(true);
    const r = await call('learning.undo', { id: part.learned.id });
    setBusy(false);
    if (r) { setUndone(true); changed(); }
  };
  return (
    <p className="lb-learned" data-undone={undone || undefined} role="status">
      {icon ? <span className="lb-learned-icon" aria-hidden>{icon}</span> : null}
      <span className="lb-learned-text selectable" dir="auto">
        {t(skill ? 'labib.learn.skillLine' : 'labib.learn.line', { lesson })}
      </span>
      {undone
        ? <span className="lb-learned-state">{t('labib.learn.undone')}</span>
        : <button type="button" className="lb-link" disabled={busy} onClick={() => void undo()}>{t('labib.learn.undo')}</button>}
    </p>
  );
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

/** What the bot learned on its own (newest first), each removable, and its switch. `onChanged`: its memory changed. */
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
  const kept = state.items.filter((i) => !i.undoneAt);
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
