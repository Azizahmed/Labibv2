/**
 * A ready agent's four parts on the page: a summary on its library card (skills, knowledge, routines, apps), and the
 * editors on the "How it works" step, where every part stays open to change before hiring.
 */
import { useState } from 'react';
import { t, tn } from '@appubot/chat-core';
import {
  ROUTINE_KINDS, WEEKDAYS, addApp, addRoutine, knowledgeFromText, limits, removeApp, removeRoutine, setRoutine, whenOfKind,
  type Draft, type RoutineDraft, type RoutineWhen, type StarterCard,
} from '@labib/catalogue';
import { appLabel, whenText } from './words';
import './library.css';

/** The card's four parts, one line each, so a card reads the same whichever agent it is. */
export function PartsSummary({ card }: { card: StarterCard }) {
  const none = t('labib.library.none');
  const rows: [string, string, string][] = [
    ['skills', t('labib.library.part.skills'), card.skills.map((s) => s.title).join(' · ') || none],
    ['knowledge', t('labib.library.part.knowledge'), card.knowledge.length ? tn('labib.library.lines', card.knowledge.length) : none],
    ['routines', t('labib.library.part.routines'), card.routines.map((r) => `${r.name || r.what} · ${whenText(r.when)}`).join('\n') || none],
    ['apps', t('labib.library.part.apps'), card.apps.map(appLabel).join(' · ') || none],
  ];
  return (
    <dl className="lb-parts">
      {rows.map(([key, label, value]) => (
        <div key={key} data-part={key}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

type Edit = (f: (d: Draft) => Draft) => void;

/** What it starts knowing: one line each, kept as typed until it leaves the box. */
export function KnowledgeEditor({ draft, edit }: { draft: Draft; edit: Edit }) {
  const [text, setText] = useState(() => draft.knowledge.join('\n'));
  return (
    <div>
      <label className="lb-label" htmlFor="lb-knowledge">{t('labib.agent.parts.knowledge')}</label>
      <textarea
        id="lb-knowledge" className="lb-field lb-area" dir="auto" placeholder=" " rows={Math.min(8, Math.max(3, draft.knowledge.length + 1))} value={text}
        onChange={(e) => { setText(e.target.value); edit((d) => ({ ...d, knowledge: knowledgeFromText(e.target.value) })); }}
      />
      <p className="lb-hint">{t('labib.agent.parts.knowledgeHint')}</p>
    </div>
  );
}

function WhenPicker({ when, onChange, idx }: { when: RoutineWhen; onChange: (w: RoutineWhen) => void; idx: number }) {
  return (
    <div className="lb-when">
      <select className="lb-field lb-select" aria-label={t('labib.agent.parts.routineWhen')} value={when.kind} onChange={(e) => onChange(whenOfKind(when, e.target.value as RoutineWhen['kind']))}>
        {ROUTINE_KINDS.map((k) => <option key={k} value={k}>{t(`labib.when.kind.${k}`)}</option>)}
      </select>
      {when.kind === 'weekly' ? (
        <select className="lb-field lb-select" aria-label={t('labib.agent.parts.routineDay')} value={when.day} onChange={(e) => onChange({ ...when, day: e.target.value as typeof when.day })}>
          {WEEKDAYS.map((d) => <option key={d} value={d}>{t(`labib.when.day.${d}`)}</option>)}
        </select>
      ) : null}
      {when.kind === 'monthly' ? (
        <select className="lb-field lb-select" aria-label={t('labib.agent.parts.routineDay')} value={when.day} onChange={(e) => onChange({ ...when, day: Number(e.target.value) })}>
          {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
      ) : null}
      {when.kind === 'every' ? (
        <select className="lb-field lb-select" aria-label={t('labib.agent.parts.routineHours')} value={when.hours} onChange={(e) => onChange({ ...when, hours: Number(e.target.value) })}>
          {Array.from({ length: limits.EVERY_HOURS_MAX }, (_, i) => i + 1).map((h) => <option key={h} value={h}>{tn('labib.when.every', h)}</option>)}
        </select>
      ) : null}
      {'time' in when ? (
        // a time is read left to right in both languages
        <input
          id={`lb-routine-time-${idx}`} className="lb-field lb-time" type="time" dir="ltr" aria-label={t('labib.agent.parts.routineTime')} value={when.time}
          onChange={(e) => { if (/^\d\d:\d\d$/.test(e.target.value)) onChange({ ...when, time: e.target.value }); }}
        />
      ) : null}
    </div>
  );
}

/** Its routines: when each runs, its name and what it does each time; added, changed or removed before hiring. */
export function RoutinesEditor({ draft, edit }: { draft: Draft; edit: Edit }) {
  const change = (i: number, patch: Partial<RoutineDraft>) => edit((d) => setRoutine(d, i, patch));
  return (
    <div>
      <span className="lb-label">{t('labib.agent.parts.routines')}</span>
      {draft.routines.length === 0 ? <p className="lb-hint" style={{ marginBlockStart: 0 }}>{t('labib.agent.parts.noRoutines')}</p> : null}
      <div className="lb-routines">
        {draft.routines.map((r, i) => (
          <fieldset key={i} className="lb-routine" data-routine={i}>
            <legend className="lb-visually-hidden">{r.name || t('labib.agent.parts.routines')}</legend>
            <div className="lb-routine-top">
              <input
                className="lb-field" dir="auto" maxLength={limits.ROUTINE_NAME_MAX} value={r.name} placeholder={t('labib.agent.parts.routineName')}
                aria-label={t('labib.agent.parts.routineName')} onChange={(e) => change(i, { name: e.target.value })}
              />
              <button type="button" className="lb-btn" data-variant="ghost" aria-label={t('labib.agent.parts.removeRoutine')} title={t('labib.agent.parts.removeRoutine')} onClick={() => edit((d) => removeRoutine(d, i))}>×</button>
            </div>
            <WhenPicker idx={i} when={r.when} onChange={(when) => change(i, { when })} />
            <p className="lb-hint" style={{ margin: 0 }}>{whenText(r.when)}</p>
            <textarea
              className="lb-field lb-area" dir="auto" rows={2} maxLength={limits.ROUTINE_WHAT_MAX} value={r.what} placeholder={t('labib.agent.parts.routineWhat')}
              aria-label={t('labib.agent.parts.routineWhat')} onChange={(e) => change(i, { what: e.target.value })}
            />
          </fieldset>
        ))}
      </div>
      {draft.routines.length < limits.ROUTINES_MAX ? (
        <button type="button" className="lb-btn" style={{ marginBlockStart: 8 }} onClick={() => edit((d) => addRoutine(d))}>{t('labib.agent.parts.addRoutine')}</button>
      ) : null}
    </div>
  );
}

/** The apps and sites it needs: removed with ×, added by name or by a site's address. */
export function AppsEditor({ draft, edit }: { draft: Draft; edit: Edit }) {
  const [typed, setTyped] = useState('');
  const add = () => { edit((d) => addApp(d, typed)); setTyped(''); };
  return (
    <div>
      <span className="lb-label">{t('labib.agent.parts.apps')}</span>
      {draft.apps.length === 0 ? <p className="lb-hint" style={{ marginBlockStart: 0 }}>{t('labib.agent.parts.noApps')}</p> : (
        <div className="lb-chips">
          {draft.apps.map((a) => (
            <button key={a} type="button" className="lb-chip" aria-pressed data-app={a} aria-label={t('labib.agent.parts.removeApp', { name: appLabel(a) })} onClick={() => edit((d) => removeApp(d, a))}>
              <span>{appLabel(a)}</span>
              <span aria-hidden>×</span>
            </button>
          ))}
        </div>
      )}
      {draft.apps.length < limits.APPS_MAX ? (
        <div className="lb-add-app">
          <input
            className="lb-field" dir={typed ? 'ltr' : 'auto'} value={typed} placeholder={t('labib.agent.parts.addAppPlaceholder')} aria-label={t('labib.agent.parts.addApp')}
            onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
          />
          <button type="button" className="lb-btn" disabled={!typed.trim()} onClick={add}>{t('labib.agent.parts.addApp')}</button>
        </div>
      ) : null}
      <p className="lb-hint">{t('labib.agent.parts.appsNote')}</p>
    </div>
  );
}
